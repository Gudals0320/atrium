// omo-slash 단위 시험: OmO에 보낸 슬래시 명령("/이름 인자")의 제출 확인과, 확인하지 못한 글이 뒤 글을 막지 않게 하는 안전망.
//   OmO는 명령을 스킬 본문(<skill-instruction>, 수만 자)으로 펼쳐 적고 인자는 맨 끝 <user-request>에 둔다. 기록 읽개가 앞 4,000자만 남겨 명령이 늘 확인되지 않았고,
//   하위 작업이 도는 동안 OmO가 working을 내 그 세션의 뒤 글이 모두 묶였다.
// 불변식: 이름과 인자가 모두 같고 보낸 뒤에 적힌 기록만 확인이다. 턴이 끝나고 뒤 일만 남으면(bgOnly) 꺼내기(Alt+Q) 없이 omo_held로 끝나 대기열이 풀린다.
// 진짜 전달 대기열과 진짜 omo 기록 읽개(지어 만든 JSONL). hc와 omo 없이 돈다
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Store } from '../src/store.mjs';
import { DeliveryQueue } from '../src/delivery.mjs';
import { readOmoRecord, promptInRecord, inputAcceptedSince, omoSkillOf, slashSkillOf } from '../src/omo-record.mjs';
import { Branch } from '../src/branch.mjs';
import { until, flush } from './wait.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-omoslash-'));
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const SID = 'omo-sess-slash';
const iso = (t) => new Date(t).toISOString();
const LONG = '지어낸 스킬 본문 한 줄.\n'.repeat(600); // USER_TEXT_MAX(4,000자)보다 길다
const TAIL = '<omo-sample-pointer>\n지어낸 꼬리\n</omo-sample-pointer>';

// OmO가 펼친 꼴(omo 5.1.188 formatSkillInvocationPrompt와 같은 틀). args가 없으면 <user-request>가 없다
const block = (name, body = LONG) => `The user explicitly invoked the "${name}" skill. Follow the instructions in <skill-instruction> as binding for this request.\n\n<skill-instruction name="${name}" location="C:\\x\\${name}\\SKILL.md">\nReferences are relative to C:\\x\\${name}.\n\n${body}\n</skill-instruction>`;
const expanded = (names, args = '', body = LONG) => [].concat(names).map((n) => block(n, body)).join('\n\n') + (args ? `\n\n<user-request>\n${args}\n</user-request>` : '');

function recordFile() {
  const file = path.join(tmp(), '2026-12-24T00-00-00-000Z_' + SID + '.jsonl');
  let rev = 1;
  const put = (o) => fs.appendFileSync(file, JSON.stringify(o) + '\n');
  const life = (at) => put({ type: 'custom', customType: 'session-lifecycle', timestamp: iso(at), data: { state: 'running', humanInputRevision: rev, sessionId: SID } });
  put({ type: 'session', version: 3, id: SID, timestamp: iso(Date.now() - 60000), cwd: 'C:\\x' });
  life(Date.now() - 59000);
  return {
    file,
    accept: (at = Date.now()) => { rev++; life(at); },
    user: (text, at = Date.now()) => put({ type: 'message', timestamp: iso(at), message: { role: 'user', content: [{ type: 'text', text }], timestamp: at } }),
  };
}
// 기록에 user 메시지 하나만 있을 때 보낸 글이 확인되는가
function seen(sent, recorded, { at = Date.now(), since = Date.now() } = {}) {
  const rec = recordFile();
  rec.user(recorded, at);
  return promptInRecord(readOmoRecord(rec.file), sent, since);
}

test('omo-slash 본문이 4,000자를 넘어도 이름과 인자가 같으면 확인한다(빈칸·여러 줄 인자는 하나로 본다)', () => {
  assert.ok(expanded('plan-x', 'docs/a.md 2단계').length > 4000);
  assert.equal(seen('/plan-x docs/a.md 2단계', expanded('plan-x', 'docs/a.md 2단계')), true);
  assert.equal(seen('/plan-x docs/a.md\n  2단계', expanded('plan-x', 'docs/a.md\n2단계')), true);
  assert.equal(seen('/skill:plan-x docs/a.md', expanded('plan-x', 'docs/a.md')), true, '/skill:이름은 같은 스킬');
  const args = '긴 인자 '.repeat(2000);
  assert.equal(seen('/plan-x ' + args + '끝 A', expanded('plan-x', args + '끝 A')), true);
  assert.equal(seen('/plan-x ' + args + '끝 A', expanded('plan-x', args + '끝 B')), false, '긴 인자도 끝까지 견준다');
});

test('omo-slash 이름이나 인자가 다르면 확인이 아니다(앞부분만 같은 인자도)', () => {
  assert.equal(seen('/plan-x foo', expanded('plan-x', 'bar')), false);
  assert.equal(seen('/plan-x foo', expanded('plan-y', 'foo')), false);
  assert.equal(seen('/plan-x foo', expanded('plan-x', 'foo bar')), false);
  assert.equal(seen('/plan-x foo bar', expanded('plan-x', 'foo')), false);
  assert.equal(seen('/plan-x foo', expanded('plan-x', 'foobar')), false);
  assert.equal(seen('/plan foo', expanded('plan-x', 'foo')), false);
});

test('omo-slash 보내기 전에 적힌 같은 명령은 확인이 아니다', () => {
  const now = Date.now();
  assert.equal(seen('/plan-x foo', expanded('plan-x', 'foo'), { at: now - 30000, since: now }), false);
  assert.equal(seen('/plan-x foo', expanded('plan-x', 'foo'), { at: now + 300, since: now }), true);
});

test('omo-slash 인자 없는 명령: <user-request>가 없거나 OmO 꼬리만 있으면 같다. 인자가 있으면 다르다', () => {
  assert.equal(seen('/plan-x', expanded('plan-x')), true);
  assert.equal(seen('/plan-x', expanded('plan-x', TAIL)), true);
  assert.equal(seen('/plan-x', expanded('plan-x', 'foo')), false);
  assert.equal(seen('/plan-x foo', expanded('plan-x')), false);
  assert.equal(seen('/plan-x foo', expanded('plan-x', TAIL)), false);
});

test('omo-slash 인자 뒤에 OmO가 붙인 꼬리(<omo-…>, <ultrawork-…>)만 봐준다', () => {
  assert.equal(seen('/plan-x foo', expanded('plan-x', 'foo\n\n' + TAIL)), true);
  assert.equal(seen('/plan-x foo', expanded('plan-x', 'foo\n<ultrawork-mode>\nx\n</ultrawork-mode>')), true);
  assert.equal(seen('/plan-x foo', expanded('plan-x', 'foo bar\n\n' + TAIL)), false);
  assert.equal(seen('/plan-x foo', expanded('plan-x', 'foo\n<note>사람이 쓴 꼬리</note>')), false);
});

test('omo-slash 스킬 본문의 글은 확인으로 읽지 않는다(본문 속 <user-request>·다른 명령·보통 글)', () => {
  const body = '예:\n<user-request>\nfoo\n</user-request>\n그다음 /other-y foo 를 부르고 계속한다.\n' + LONG;
  assert.equal(seen('/plan-x foo', expanded('plan-x', 'bar', body)), false);
  assert.equal(seen('/plan-x bar', expanded('plan-x', 'bar', body)), true);
  assert.equal(seen('/plan-x foo', expanded('plan-x', '', body)), false);
  assert.equal(seen('/other-y foo', expanded('plan-x', 'bar', body)), false);
  assert.equal(seen('계속한다.', expanded('plan-x', 'bar', body)), false, '보통 글도 본문에서 찾지 않는다');
});

test('omo-slash 스킬 꼴이 아닌 기록은 전처럼 글로 견준다. 글 가운데에 나온 스킬 꼴과 모르는 꼬리는 명령으로 읽지 않는다', () => {
  assert.equal(seen('/no-such foo', '/no-such foo'), true, 'OmO가 모르는 명령을 보통 글로 냈다');
  assert.equal(seen('/plan-x foo', '이 기록을 봐 주세요: ' + expanded('plan-x', 'foo', '짧은 본문')), false);
  assert.equal(omoSkillOf('보통 글'), null);
  assert.equal(omoSkillOf(expanded('plan-x') + '\n\n모르는 꼬리').args, null);
  assert.equal(slashSkillOf('/c/work/a.txt를 읽어 주세요'), null, '경로는 명령이 아니다');
});

test('omo-slash 이어 부른 스킬은 이름이 차례까지 모두 같아야 한다', () => {
  assert.deepEqual(slashSkillOf('/skill:a-x /skill:b-y foo'), { names: ['a-x', 'b-y'], args: 'foo' });
  assert.equal(seen('/skill:a-x /skill:b-y foo', expanded(['a-x', 'b-y'], 'foo')), true);
  assert.equal(seen('/skill:a-x foo', expanded(['a-x', 'b-y'], 'foo')), false);
  assert.equal(seen('/skill:b-y /skill:a-x foo', expanded(['a-x', 'b-y'], 'foo')), false);
});

// ---------- 전달 대기열 ----------
// OmO 하나(처음엔 쉼). st.bgOnly: 턴은 끝났고 뒤 일만 돈다(backend.deliveryView)
function omoQueue({ cfg = {} } = {}) {
  const store = new Store(path.join(tmp(), 'board.db'));
  const rec = recordFile();
  const st = { state: 'ready', bgOnly: false, sent: [], rec: null, pulls: [] };
  const q = new DeliveryQueue({
    store, cfg: { inputQuietMs: 3000, submitConfirmMs: 60000, deliveryMaxWaitMs: 60000, submitRetries: 0, recordCheckMs: 30, heldGraceMs: 200, ...cfg },
    view: () => ({ state: st.state, agentPresent: true, termConnected: true, closed: false, lastUserInputAt: 0, kind: 'omo', hooked: false, bgOnly: st.bgOnly, orch: { on: true, kind: 'omo' } }),
    send: async (sid, text) => { st.sent.push(text); },
    recordSeen: (sid, text, since) => { st.rec = readOmoRecord(rec.file, st.rec); if (promptInRecord(st.rec, text, since)) return true; return inputAcceptedSince(st.rec, since) ? 'accepted' : false; },
    pullHeld: async (sid, text) => { st.pulls.push(text); return { sent: true }; },
    recordOnly: () => true,
  });
  const evs = [];
  for (const k of ['record_held', 'record_lost']) q.on(k, (e) => evs.push({ k, ...e }));
  q.start();
  return { q, st, rec, store, evs, row: (d) => store.getDelivery(d.deliveryId), stop: () => { q.stop(); store.close(); } };
}

test('omo-slash 대기열: 펼쳐진 명령이 기록에 들어가면 confirmed(record)이고 뒤 글이 간다', async () => {
  const { q, st, rec, row, stop } = omoQueue();
  try {
    const d1 = q.enqueue('o1', '/plan-x docs/a.md', { raw: true, origin: { kind: 'agent' } });
    q.enqueue('o1', '뒤 글', { origin: { kind: 'human' } });
    await until(() => st.sent.length === 1);
    rec.accept(); rec.user(expanded('plan-x', 'docs/a.md\n\n' + TAIL));
    await until(() => row(d1).status === 'confirmed');
    assert.equal(row(d1).reason, 'record');
    await until(() => st.sent.length === 2);
    assert.equal(st.sent[1], '뒤 글');
  } finally { stop(); }
});

test('omo-slash 안전망: 턴 중에는 기다리고, 뒤 일만 남으면(bgOnly) 꺼내지 않고 omo_held로 끝나 뒤 글이 간다. 늦게 기록에 들어가면 late', async () => {
  const { q, st, rec, evs, row, stop } = omoQueue();
  try {
    const d1 = q.enqueue('o1', '/template-z foo', { raw: true, origin: { kind: 'agent' } });
    const d2 = q.enqueue('o1', '뒤 글', { origin: { kind: 'human' } });
    await until(() => st.sent.length === 1);
    st.state = 'working'; rec.accept();
    await until(() => evs.some((e) => e.k === 'record_held'));
    await tick(900); // 유예(0.2초)보다 오래
    assert.equal(row(d1).status, 'sent', '턴이 도는 동안은 끝내지 않는다');
    assert.equal(row(d2).status, 'queued');
    st.bgOnly = true;
    await until(() => row(d1).status === 'unconfirmed');
    assert.equal(row(d1).reason, 'omo_held');
    assert.equal(evs.find((e) => e.k === 'record_lost').why, null);
    await until(() => st.sent.length === 2);
    assert.deepEqual(st.sent, ['/template-z foo', '뒤 글'], '다시 치지 않는다');
    assert.deepEqual(st.pulls, [], 'Alt+Q를 누르지 않는다');
    rec.user(expanded('template-z', 'foo'));
    await until(() => row(d1).status === 'confirmed');
    assert.equal(row(d1).reason, 'late');
  } finally { stop(); }
});

test('omo-slash 보낸 이: delivery 이벤트가 origin을 싣고, 판을 다시 켠 뒤의 이벤트에도 같은 값이 있다', async () => {
  const file = path.join(tmp(), 'board.db');
  const cfg = { inputQuietMs: 3000, submitConfirmMs: 60000, deliveryMaxWaitMs: 60000 };
  const open = () => {
    const store = new Store(file), got = new Map();
    const q = new DeliveryQueue({ store, cfg, view: () => ({ state: 'working', agentPresent: true, termConnected: true, closed: false }), send: async () => {} });
    q.on('delivery', (e) => got.set(e.deliveryId, e.origin));
    return { store, q, got };
  };
  const a = open();
  const want = new Map(['human', 'agent', 'board', 'entry'].map((kind) => [a.q.enqueue('s-' + kind, '글', { origin: { kind } }).deliveryId, kind]));
  want.set(a.q.enqueue('s-none', '글').deliveryId, 'board'); // 보낸 이를 주지 않은 글은 판 글이다
  assert.deepEqual(a.got, want);
  await flush(); // 넣자마자 도는 첫 pump가 닫힌 저장소를 건드리지 않게
  a.q.stop(); a.store.close();
  const b = open();
  try {
    for (const id of want.keys()) b.q.cancel(id);
    assert.deepEqual(b.got, want);
  } finally { b.q.stop(); b.store.close(); }
});

// 확인만 못 한 글을 "들어가지 않았다, 다시 보내라"고 알리면 이미 돈 명령이 두 번 돈다
test('omo-slash 보낸 쪽 알림: OmO가 받은 글(omo_held)은 먼저 확인하라고, 받은 흔적이 없는 글(record_missing)은 다시 보내라고 한다', () => {
  const notice = (reason, lang, n = 1) => {
    const out = [];
    const from = { sessionId: 'lead', name: 'lead', lang }, to = { sessionId: 'w', name: 'w' };
    const b = { sessions: new Map([['lead', from], ['w', to]]), store: { addEvent() {}, linkByPair: () => null }, queue: { enqueue: (sid, text) => { out.push(text); return { deliveryId: 'n1' }; } }, log() {} };
    const items = Array.from({ length: n }, (_, i) => ({ deliveryId: 'd' + i, body: '/plan-x foo' }));
    Branch.prototype.flushLost.call({ b, lostClosed: new Set(), lostGroups: new Map([['k', { key: 'k', from: 'lead', to: 'w', status: 'unconfirmed', reason, items }]]) }, 'k');
    assert.equal(out.length, 1);
    return out[0];
  };
  for (const n of [1, 3]) {
    assert.match(notice('omo_held', 'ko', n), /이미 실행됐을 수 있다.*atrium read w/); assert.doesNotMatch(notice('omo_held', 'ko', n), /들어가지 않았다|atrium prompt/);
    assert.match(notice('omo_held', 'en', n), /may have run already.*atrium read w/); assert.doesNotMatch(notice('omo_held', 'en', n), /not delivered|atrium prompt/);
  }
  assert.match(notice('record_missing', 'ko'), /들어가지 않았다.*다시 보내려면: atrium prompt w/);
});
