// 밀린 글 묶어 넣기(2026-12-24 사용자: "대기열이 한 세션에 몰리면 병목이 된다. 쌓이면 한 번에 읽게"). 실제 판 12-24: 한 관리자에게 done 보고 10개가 하나마다 턴을 따로 돌았다.
// 불변식: 풀린 순간 이어서 기다리는 판·에이전트 글이 한 글(턴 하나)로 들어간다, 차례를 건너뛰지 않는다(사람 글·명령·일 머리·기다리는 글에서 끊는다),
//   글마다 기록은 그대로고 저마다 confirmed로 끝난다, 거절·취소·다시 켜기에도 잃거나 두 번 넣지 않는다
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Store } from '../src/store.mjs';
import { DeliveryQueue } from '../src/delivery.mjs';
import { QueueNotice, packHeadText } from '../src/queue-notice.mjs';
import { promptTask, isBoardNotice, packText, packPieces } from '../src/text.mjs';
import { AgentVerbs } from '../src/agent-verbs.mjs';
import { newRuntime } from '../src/state.mjs';

const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
const SID = 'S1', A = 'A1', B = 'B1';
const err = (code) => Object.assign(new Error(code), { code });

// 진짜 저장소·대기열·QueueNotice, 가짜 터미널. 받는 세션 S1은 일하는 중(working)으로 시작한다
function rig(t, { file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-pack-')), 'board.db'), cfg = {}, state = 'working', send = null } = {}) {
  const store = new Store(file);
  const v = { state, agentPresent: true, termConnected: true, lastUserInputAt: 0, closed: false, kind: 'claude', hooked: true };
  const x = { file, store, v, sent: [], events: [], solo: new Set(), refuse: null };
  const c = { inputQuietMs: 3000, submitConfirmMs: 60000, deliveryMaxWaitMs: 900000, submitRetries: 0, deliveryBackoffMs: 1, deliveryBackoffMaxMs: 1, ...cfg };
  const q = x.q = new DeliveryQueue({ store, cfg: c, view: () => v, send: send ? (sid, text) => send(x, text) : async (sid, text) => { if (x.refuse) throw err(x.refuse); x.sent.push(text); } });
  const ses = (id, name) => [id, { sessionId: id, name, kind: 'claude', rt: newRuntime({ kind: 'claude', hooked: true }) }];
  x.b = { cfg: c, store, queue: q, sessions: new Map([ses(SID, 'head'), ses(A, 'wa'), ses(B, 'wb')]), log: () => {}, branch: { firstOf: new Map(), units: { waiters: new Map() } } };
  x.notice = new QueueNotice(x.b).wire(q, { start: false });
  q.on('delivery', (d) => x.events.push([d.deliveryId, d.status, d.reason]));
  x.say = (text, from = A) => q.enqueue(SID, text, { origin: { kind: 'agent', session: from } });
  x.board = (text) => q.enqueue(SID, '[Atrium] ' + text);
  x.human = (text) => q.enqueue(SID, text, { origin: { kind: 'human' } });
  x.free = async () => { v.state = 'ready'; q.pump(); await tick(); };
  x.st = (d) => store.getDelivery(d.deliveryId).status;
  let closed = false;
  x.close = () => { if (closed) return; closed = true; q.stop(); store.close(); };
  t.after(x.close);
  return x;
}

test('밀린 글 열 개가 한 글로 한 번에 들어가고, 제출 확인 하나로 저마다 confirmed가 된다. 기록의 글은 저마다 그대로다', async (t) => {
  const x = rig(t);
  const ds = Array.from({ length: 10 }, (_, i) => (i % 2 ? x.say(`report ${i}`, i % 4 === 1 ? A : B) : x.board(`done ${i}`)));
  await tick();
  assert.equal(x.sent.length, 0, '일하는 중에는 기다린다');
  await x.free();
  assert.equal(x.sent.length, 1, '한 번에');
  assert.ok(x.sent[0].startsWith(packHeadText(10, 'ko') + '\n\n--- 1/10 ---\n[Atrium] done 0\n\n--- 2/10 ---\nreport 1\n\n'));
  assert.deepEqual(packPieces(x.sent[0]), ds.map((d) => d.text), '차례대로 모두');
  assert.ok(ds.every((d) => x.st(d) === 'sent'));
  assert.equal(x.q.onUserPromptSubmit(SID, x.sent[0]).deliveryId, ds[0].deliveryId);
  await tick();
  assert.ok(ds.every((d) => x.st(d) === 'confirmed'));
  assert.deepEqual(ds.slice(1).map((d) => x.store.getDelivery(d.deliveryId).reason), Array(9).fill('packed'));
  assert.equal(x.store.getDelivery(ds[1].deliveryId).text, 'report 1');
  assert.equal(x.q.pending(SID), 0);
  for (const d of ds) assert.equal(x.events.filter((e) => e[0] === d.deliveryId && e[1] === 'confirmed').length, 1, '끝 이벤트는 한 번');
  await x.free();
  assert.equal(x.sent.length, 1, '다시 넣지 않는다');
});

test('하나만 기다리면 지금처럼 그 글만 그대로 넣는다', async (t) => {
  const x = rig(t);
  const d = x.say('only one');
  await x.free();
  assert.deepEqual(x.sent, ['only one']);
  x.q.onUserPromptSubmit(SID, 'only one');
  assert.equal(x.st(d), 'confirmed');
  assert.equal(x.store.getDelivery(d.deliveryId).reason, null);
});

test('사람 글·--raw 명령·일 머리·첫 요청·보낸 쪽이 기다리는 글·고치는 중인 글은 묶지 않고, 차례도 건너뛰지 않는다', async (t) => {
  const x = rig(t);
  const head = new Set(); x.store.tryByDelivery = (id) => (head.has(id) ? { unitId: 'u1' } : null);
  const ds = [x.say('a1'), x.say('a2'), x.human('사람 글'), x.say('b1'), x.q.enqueue(SID, '/clear', { raw: true }), x.say('unit head'), x.say('c1'), x.say('c2'), x.say('first'), x.say('waited', B), x.say('e1'), x.say('e2')];
  head.add(ds[5].deliveryId); x.b.branch.firstOf.set(ds[8].deliveryId, SID); x.b.branch.units.waiters.set(`${B}>${SID}`, new Set([1]));
  const order = [];
  for (let i = 0; i < 20 && x.q.pending(SID); i++) {
    const n = x.sent.length;
    await x.free();
    if (x.sent.length === n) break;
    const text = x.sent.at(-1);
    order.push(packPieces(text) || [text]);
    for (const d of [...x.q.items.values()]) if (d.status === 'sent' && !d.carried) x.q._set(d, 'confirmed', null, { confirmedAt: Date.now() });
  }
  assert.deepEqual(order, [['a1', 'a2'], ['사람 글'], ['b1'], ['/clear'], ['unit head'], ['c1', 'c2'], ['first'], ['waited'], ['e1', 'e2']]);
  // 고치는 중인 글에서 끊고 기다린다
  x.v.state = 'working';
  const e = [x.say('f1'), x.say('f2'), x.say('f3')];
  x.q.hold(e[1].deliveryId);
  await x.free();
  assert.equal(x.sent.at(-1), 'f1');
  x.q.onUserPromptSubmit(SID, 'f1'); await x.free();
  assert.equal(x.sent.at(-1), 'f1', '고치는 동안 뒤 글도 기다린다');
  x.q.update(e[1].deliveryId, 'f2 fixed'); await x.free();
  assert.deepEqual(packPieces(x.sent.at(-1)), ['f2 fixed', 'f3']);
});

test('상한(개수·글자)을 넘는 몫은 다음 턴에 묶는다', async (t) => {
  const x = rig(t, { cfg: { packMax: 3, packChars: 100 } });
  for (let i = 0; i < 5; i++) x.say('m' + i);
  x.say('L'.repeat(99)); x.say('tail');
  const got = [];
  for (let i = 0; i < 6 && x.q.pending(SID); i++) { await x.free(); got.push((packPieces(x.sent.at(-1)) || [x.sent.at(-1)]).map((s) => s.slice(0, 4))); x.q.onUserPromptSubmit(SID, x.sent.at(-1)); }
  assert.deepEqual(got, [['m0', 'm1', 'm2'], ['m3', 'm4'], ['LLLL'], ['tail']]);
});

test('터미널이 묶음을 받지 않으면 모두 대기열로 돌아가고, 다음에 다시 한 번에 들어간다(잃지도 두 번 넣지도 않는다)', async (t) => {
  const x = rig(t);
  const ds = ['a', 'b', 'c'].map((s) => x.say(s));
  x.refuse = 'agent_not_ready';
  await x.free();
  assert.deepEqual(ds.map(x.st), ['queued', 'queued', 'queued']);
  assert.ok(ds.every((d) => !d.carried && !d.packOf && !d.wire && !d.inflight));
  x.refuse = null;
  await tick(10); await x.free();
  assert.equal(x.sent.length, 1);
  assert.deepEqual(packPieces(x.sent[0]), ['a', 'b', 'c']);
  x.q.onUserPromptSubmit(SID, x.sent[0]);
  assert.deepEqual(ds.map(x.st), ['confirmed', 'confirmed', 'confirmed']);
});

test('제출 확인이 없으면 모두 확인 못 함이 되고, 늦은 확인 하나로 모두 들어간 것이 된다', async (t) => {
  const x = rig(t, { cfg: { submitConfirmMs: 1 } });
  const ds = ['a', 'b', 'c'].map((s) => x.say(s));
  const late = []; x.q.on('late_confirm', (r) => late.push(r.deliveryId));
  await x.free(); await tick(10); x.q.pump(); await tick();
  assert.deepEqual(ds.map(x.st), ['unconfirmed', 'unconfirmed', 'unconfirmed']);
  assert.equal(x.sent.length, 1, '다시 보내지 않는다');
  x.q.onUserPromptSubmit(SID, x.sent[0]);
  assert.deepEqual(ds.map((d) => [x.st(d), x.store.getDelivery(d.deliveryId).reason]), Array(3).fill(['confirmed', 'late']));
  assert.deepEqual(late.sort(), ds.map((d) => d.deliveryId).sort(), '글마다 한 번');
  assert.equal(x.q.late.size, 0);
});

test('보낸 뒤 판이 다시 떠도 같은 묶음으로 확인한다(대화 기록·hook 모두). 다시 넣지 않는다', async (t) => {
  for (const by of ['transcript', 'hook']) {
    const x = rig(t);
    const ds = [x.board('done 1'), x.say('b'), x.say('c')];
    await x.free();
    const wire = x.sent[0];
    const after = x.q.enqueue(SID, '/later', { raw: true });
    x.close();
    const y = rig(t, { file: x.file, state: 'ready' });
    if (by === 'transcript') y.q.reconcile(SID, ['something else', wire]); else y.q.onUserPromptSubmit(SID, wire);
    assert.deepEqual(ds.map(y.st), ['confirmed', 'confirmed', 'confirmed'], by);
    await y.free();
    assert.deepEqual(y.sent, ['/later'], '뒤 글만 이어서');
    assert.equal(y.st(after), 'sent');
    y.close();
  }
});

test('보내는 중의 취소: 실린 글은 취소할 수 없고, 맨 앞 글을 거두면 나머지는 줄로 돌아가거나(안 들어감) 들어간 것이 된다(들어감)', async (t) => {
  for (const goes of [false, true]) {
    let release; const gate = new Promise((r) => { release = r; });
    const x = rig(t, { cfg: { cancelWaitMs: 5 }, send: async (y, text) => { if (y.sent.length || y.tried) { y.sent.push(text); return; } y.tried = true; await gate; if (!goes) throw err('agent_not_ready'); y.sent.push(text); } });
    const ds = ['a', 'b', 'c'].map((s) => x.say(s));
    ds[0].refusals = 1; ds[1].refusals = 1; // 앞서 막힌 적이 있다(취소를 받는 글)
    await x.free();
    assert.equal(ds[1].status, 'sending');
    await assert.rejects(x.q.cancelWait(ds[1].deliveryId), { code: 'not_cancellable' });
    await x.q.cancelWait(ds[0].deliveryId);
    assert.equal(x.st(ds[0]), 'cancelled');
    release(); await tick(20);
    if (goes) assert.deepEqual(ds.map(x.st), ['cancelled', 'confirmed', 'confirmed']);
    else { await x.free(); assert.deepEqual(packPieces(x.sent[0]), ['b', 'c'], '거둔 글은 빠지고 나머지만 다시'); }
    x.close();
  }
});

test('세션이 닫히면 실린 글까지 모두 끝난다', async (t) => {
  const x = rig(t, { cfg: { submitConfirmMs: 1, submitRetries: 1 } });
  const ds = ['a', 'b', 'c'].map((s) => x.say(s));
  await x.free();
  x.q._set(ds[0], 'failed', 'session closed'); x.v.closed = true;
  x.q.pump();
  assert.deepEqual(ds.map(x.st), ['failed', 'failed', 'failed']);
});

test('오래 기다린 글의 머리는 묶음 안에서도 그 글 앞에 붙는다', async (t) => {
  const x = rig(t, { cfg: { staleHeaderMs: 60000 } });
  x.board('new'); const old = x.say('old one', B); x.say('fresh');
  old.createdAt -= 5 * 60000;
  await x.free();
  const p = packPieces(x.sent[0]);
  assert.match(p[1], /^\[Atrium\] 늦게 들어간 글: @wb[^\n]*\nold one$/);
  assert.equal(p[2], 'fresh');
});

test('마지막 지시: 묶음 안의 지시만 보인다. 알림뿐인 묶음은 알림이다', () => {
  const pack = (l) => packText(packHeadText(l.length, 'ko'), l);
  assert.equal(promptTask(pack(['[Atrium] done', '고쳐 줘', '[Atrium] x', 'then test'])), '고쳐 줘\n\nthen test');
  assert.equal(isBoardNotice(pack(['[Atrium] a', '[Atrium] b'])), true);
  assert.equal(packPieces('[Atrium] a\n\n--- 1/3 ---\nx'), null, '묶음 꼴이 아니면 그냥 글');
  assert.match(packHeadText(3, 'en'), /^\[Atrium\] 3 messages/);
});

test('연결 기록: 한 턴에 함께 들어간 글의 연결을 모두 그 턴에 잇는다', async (t) => {
  const x = rig(t);
  const links = new Map(['la', 'lb'].map((id) => [id, { linkId: id }])); x.store.getLink = (id) => links.get(id) || null;
  const ev = []; x.b.linkEvent = (l, kind) => ev.push([l.linkId, kind]); x.b.hooked = () => true;
  const verbs = new AgentVerbs(x.b, null);
  x.q.on('delivery', (d) => { if (d.status === 'confirmed') verbs.onDeliveryEnd(d); });
  const a = x.say('a', A), b1 = x.say('b', B), a2 = x.say('a again', A);
  for (const [d, l] of [[a, 'la'], [b1, 'lb'], [a2, 'la']]) verbs.pendingLinks.set(d.deliveryId, { linkId: l, to: SID, text: d.text });
  await x.free();
  x.q.onUserPromptSubmit(SID, x.sent[0]);
  const op = x.b.sessions.get(SID).openPromptFrom;
  assert.deepEqual([op.linkId, op.also], ['la', ['lb']]);
  assert.equal(ev.filter((e) => e[1] === 'target_submitted').length, 3);
});
