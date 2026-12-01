// P417 단위 시험: 일하는 OmO에 넣은 스티어링. OmO가 입력을 받았다는 기록(생명 주기 humanInputRevision 오름)으로 확인해 그 세션의 뒤 글이 막히지 않고,
//   턴이 끝난 뒤에도 기록에 들어가지 않은 스티어링은 다시 넣지 않고 까닭(steer_held)만 남기며, 미확인으로 끝난 글이 늦게 기록에 들어가면 늦은 확인(late)이 된다.
//   불변식: 입력 칸에 사람이 쓰던 글이 있으면 넣지 않는다(P90·P383), 넣지 못하면 대기열로 가고 까닭을 돌려준다(P248·P289), 한 글은 한 번만 넣는다.
// 진짜 전달 대기열과 진짜 omo 기록 읽개(지어 만든 JSONL, 키 이름만 실제와 같다). hc와 omo 없이 돈다
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Store } from '../src/store.mjs';
import { DeliveryQueue } from '../src/delivery.mjs';
import { readOmoRecord, promptInRecord, inputAcceptedSince } from '../src/omo-record.mjs';
import { Backend } from '../src/backend.mjs';
import { omoInputBox } from '../src/screen.mjs';
import { keyBytes } from '../src/hc/model.mjs';
import { until } from './wait.mjs';
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-p417-'));
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const ORCH_OMO = { on: true, kind: 'omo' };
const SID = 'omo-sess-1';
const iso = (t) => new Date(t).toISOString();

// 지어 만든 omo 기록: 머리 줄, 생명 주기(입력 번호), user 메시지
function recordFile() {
  const dir = tmp();
  const file = path.join(dir, '2026-12-01T00-00-00-000Z_' + SID + '.jsonl');
  let rev = 1;
  const put = (o) => fs.appendFileSync(file, JSON.stringify(o) + '\n');
  put({ type: 'session', version: 3, id: SID, timestamp: iso(Date.now() - 60000), cwd: 'C:\\x' });
  put({ type: 'custom', customType: 'session-lifecycle', timestamp: iso(Date.now() - 59000), data: { state: 'running', humanInputRevision: rev, sessionId: SID } });
  return {
    file,
    accept: (at = Date.now()) => { rev++; put({ type: 'custom', customType: 'session-lifecycle', timestamp: iso(at), data: { state: 'running', humanInputRevision: rev, sessionId: SID } }); },
    child: (at = Date.now()) => put({ type: 'custom', customType: 'session-lifecycle', timestamp: iso(at), data: { state: 'running', humanInputRevision: 99, sessionId: 'other-child' } }),
    user: (text, at = Date.now()) => put({ type: 'message', timestamp: iso(at), message: { role: 'user', content: [{ type: 'text', text }], timestamp: at } }),
  };
}

test('P417 omo 기록: 보낸 뒤 humanInputRevision이 오르면 OmO가 입력을 받은 것이다(user 메시지 전). 하위 세션의 생명 주기는 세지 않는다', () => {
  const r = recordFile();
  const t0 = Date.now();
  r.accept(t0 - 30000); // 보내기 전의 입력
  let st = readOmoRecord(r.file);
  assert.equal(inputAcceptedSince(st, t0), false);
  r.child(t0 + 200);
  st = readOmoRecord(r.file, st);
  assert.equal(inputAcceptedSince(st, t0), false, '하위 세션(다른 sessionId)의 번호는 무시');
  r.accept(t0 + 300);
  st = readOmoRecord(r.file, st);
  assert.equal(inputAcceptedSince(st, t0), true);
  assert.equal(promptInRecord(st, 'Extra instruction: include PINEAPPLE.', t0), false, '아직 user 메시지는 없다');
  r.user('Extra instruction: include PINEAPPLE.', t0 + 9000);
  st = readOmoRecord(r.file, st);
  assert.equal(promptInRecord(st, 'Extra instruction: include PINEAPPLE.', t0), true);
  // 처음부터 다시 읽어도 같다(덧붙은 줄만 접는 길과 통째로 읽는 길)
  assert.equal(inputAcceptedSince(readOmoRecord(r.file), t0), true);
});

// 일하는 OmO 하나, 진짜 기록 읽개로 recordSeen(backend.omoPromptSeen과 같은 판단)
function omoQueue({ box = 'empty', cfg = {}, pull = undefined } = {}) {
  const dir = tmp();
  const store = new Store(path.join(dir, 'board.db'));
  const rec = recordFile();
  const st = { state: 'working', box, sent: [], typedAt: [], lastUserInputAt: 0, rec: null };
  const view = () => ({ state: st.state, agentPresent: true, termConnected: true, closed: false, lastUserInputAt: st.lastUserInputAt, kind: 'omo', hooked: false, bgOnly: false, orch: ORCH_OMO });
  const recordSeen = (sid, text, since) => { st.rec = readOmoRecord(rec.file, st.rec); if (promptInRecord(st.rec, text, since)) return true; return inputAcceptedSince(st.rec, since) ? 'accepted' : false; };
  const q = new DeliveryQueue({
    store, cfg: { inputQuietMs: 3000, submitConfirmMs: 1500, deliveryMaxWaitMs: 60000, submitRetries: 2, submitEnterMs: 100, submitRetryMs: 200, typeCheckMs: 50, recordCheckMs: 50, heldGraceMs: 300, ...cfg },
    view, send: async (sid, text) => { st.sent.push(text); st.typedAt.push(Date.now()); },
    inspect: async () => ({ box: st.box, seen: false, noResend: true }),
    pressEnter: async () => { st.enter = (st.enter || 0) + 1; },
    recordSeen,
    pullHeld: pull === undefined ? null : async (sid, text) => { st.pulls = [...(st.pulls || []), text]; return typeof pull === 'function' ? pull(sid, text, st) : pull; },
  });
  const evs = [];
  for (const k of ['steer_held', 'late_confirm', 'steer_blocked', 'steer_pull', 'steer_pulled']) q.on(k, (e) => evs.push({ k, ...e }));
  q.start();
  return { q, st, rec, store, evs, stop: () => { q.stop(); store.close(); } };
}

test('P417 전달: OmO가 받은 스티어링(대기열, 도구 호출이 아직 돎)은 확인되고 그 세션의 다음 스티어링도 곧바로 들어간다(실제 판 11-29: 41분 막힘)', async () => {
  const { q, st, rec, store, stop } = omoQueue();
  try {
    const d1 = q.enqueue('o1', 'head correction: use --jobs 2', { typeNow: true, aside: true, origin: { kind: 'agent' } });
    await until(() => st.sent.length === 1);
    rec.accept(); // OmO가 입력을 받았다. user 메시지는 도는 도구 호출이 끝난 뒤
    await until(() => store.getDelivery(d1.deliveryId).status === 'confirmed');
    assert.equal(store.getDelivery(d1.deliveryId).reason, 'record');
    const d2 = q.enqueue('o1', 'head supplement: the running batch keeps --jobs 1', { typeNow: true, aside: true, origin: { kind: 'agent' } });
    await until(() => st.sent.length === 2);
    assert.equal(store.getDelivery(d2.deliveryId).reason === 'typed' || store.getDelivery(d2.deliveryId).status === 'confirmed', true);
    assert.equal(st.state, 'working', '턴이 끝나기를 기다리지 않았다');
  } finally { stop(); }
});

test('P417 전달(비교): 받았다는 기록이 없으면 앞 스티어링은 sent로 남고 뒤 스티어링은 그 뒤에 선다(고치기 전과 같은 차례)', async () => {
  const { q, st, store, stop } = omoQueue({ cfg: { submitConfirmMs: 60000 } });
  try {
    const d1 = q.enqueue('o1', 'first', { typeNow: true, aside: true });
    await until(() => st.sent.length === 1);
    q.enqueue('o1', 'second', { typeNow: true, aside: true });
    await tick(600);
    assert.equal(store.getDelivery(d1.deliveryId).status, 'sent');
    assert.equal(st.sent.length, 1, '앞 글이 확인되기 전에는 넣지 않는다');
  } finally { stop(); }
});

test('P417 전달: 쉬는 OmO에 보통 보내기는 받았다는 기록만으로 확인하지 않는다(user 메시지·터미널 working으로)', async () => {
  const { q, st, rec, store, stop } = omoQueue({ cfg: { submitConfirmMs: 60000 } });
  try {
    st.state = 'ready';
    const d = q.enqueue('o1', 'plain task', {});
    await until(() => st.sent.length === 1);
    rec.accept();
    await tick(400);
    assert.notEqual(store.getDelivery(d.deliveryId).status, 'confirmed');
    rec.user('plain task');
    await until(() => store.getDelivery(d.deliveryId).status === 'confirmed');
    assert.equal(store.getDelivery(d.deliveryId).reason, 'record');
  } finally { stop(); }
});

test('P417 전달: 턴이 끝난 뒤에도 기록에 들어가지 않은 스티어링은 다시 넣지 않고 steer_held를 한 번 남긴다', async () => {
  const { q, st, rec, store, evs, stop } = omoQueue();
  try {
    const d = q.enqueue('o1', 'held steer', { typeNow: true, aside: true });
    await until(() => st.sent.length === 1);
    rec.accept();
    await until(() => store.getDelivery(d.deliveryId).status === 'confirmed');
    st.state = 'ready'; // 턴이 중단됐다(마감·제공자 오류). 글은 OmO 대기열에 남았다
    await until(() => evs.some((e) => e.k === 'steer_held'));
    await tick(400);
    const h = evs.filter((e) => e.k === 'steer_held');
    assert.equal(h.length, 1, '한 번만');
    assert.equal(h[0].deliveryId, d.deliveryId); assert.equal(h[0].accepted, true); assert.equal(h[0].state, 'ready');
    assert.equal(st.sent.length, 1, '두 번 넣지 않는다'); assert.ok(!st.enter, 'Enter도 치지 않는다');
  } finally { stop(); }
});

test('P417 전달: 턴 안에서 기록에 들어간 스티어링은 steer_held가 없다', async () => {
  const { q, st, rec, store, evs, stop } = omoQueue();
  try {
    const d = q.enqueue('o1', 'good steer', { typeNow: true, aside: true });
    await until(() => st.sent.length === 1);
    rec.accept();
    await until(() => store.getDelivery(d.deliveryId).status === 'confirmed');
    rec.user('good steer');
    await tick(300);
    st.state = 'ready';
    await tick(900);
    assert.equal(evs.filter((e) => e.k === 'steer_held').length, 0);
  } finally { stop(); }
});

test('P417 전달: 미확인으로 끝난 OmO 글이 늦게 기록에 들어가면 늦은 확인(late, via record)', async () => {
  const { q, st, rec, store, evs, stop } = omoQueue({ cfg: { submitConfirmMs: 300 } });
  try {
    const d = q.enqueue('o1', 'late steer', { typeNow: true, aside: true });
    await until(() => st.sent.length === 1);
    st.state = 'ready';
    await until(() => store.getDelivery(d.deliveryId).status === 'unconfirmed');
    rec.user('late steer'); // 다음 입력이 OmO 대기열을 비웠다
    await until(() => store.getDelivery(d.deliveryId).status === 'confirmed');
    assert.equal(store.getDelivery(d.deliveryId).reason, 'late');
    assert.ok(evs.some((e) => e.k === 'late_confirm' && e.via === 'record'));
    assert.equal(st.sent.length, 1);
  } finally { stop(); }
});

// ---------- 불변식(P90·P383, P248·P289) ----------
test('P417 불변식: 일하는 OmO 입력 칸에 사람이 쓰던 글이 있으면 넣지 않고(까닭 draft_in_box) 기다리다가 비면 한 번 넣는다', async () => {
  const { q, st, store, evs, stop } = omoQueue({ box: 'other' });
  try {
    const d = q.enqueue('o1', 'steer me', { typeNow: true, aside: true });
    await until(() => evs.some((e) => e.k === 'steer_blocked'));
    await tick(300);
    assert.equal(st.sent.length, 0);
    assert.equal(store.getDelivery(d.deliveryId).status, 'queued');
    assert.equal(evs.find((e) => e.k === 'steer_blocked').why, 'draft_in_box');
    st.box = 'empty';
    await until(() => st.sent.length === 1);
    await tick(300);
    assert.equal(st.sent.length, 1);
  } finally { stop(); }
});

test('P417 불변식: 지금 넣을 수 없는 스티어링(질문 중)은 대기열로 가고 까닭(steerWhy)을 돌려주며, 턴이 끝나면 한 번 들어간다', async () => {
  const { q, st, store, stop } = omoQueue();
  try {
    st.state = 'waiting';
    const d = q.enqueue('o1', 'steer while asking', { typeNow: true, aside: true });
    await until(() => store.getDelivery(d.deliveryId).status === 'queued' && q.items.get(d.deliveryId) && q.items.get(d.deliveryId).steerWhy === 'waiting');
    assert.equal(st.sent.length, 0);
    st.state = 'ready';
    await until(() => st.sent.length === 1);
    await tick(300);
    assert.equal(st.sent.length, 1);
  } finally { stop(); }
});

// ---------- P417 B: 턴이 끝난 뒤 OmO 대기열에 갇힌 스티어링 꺼내기(리드 결정의 조건마다) ----------
async function heldSetup(opts) {
  const x = omoQueue(opts);
  const d = x.q.enqueue('o1', 'held steer text', { typeNow: true, aside: true, origin: { kind: 'agent' } });
  await until(() => x.st.sent.length === 1);
  x.rec.accept();
  await until(() => x.store.getDelivery(d.deliveryId).status === 'confirmed');
  return { ...x, d };
}

test('P417 꺼내기: 쉼(ready)이 된 뒤에만 한 번 꺼내고, 기록에 들어가면 확인 그대로(steer_pulled). 글은 한 번만 보낸다', async () => {
  const { st, rec, store, evs, d, stop } = await heldSetup({ pull: { sent: true } });
  try {
    await tick(500);
    assert.equal((st.pulls || []).length, 0, '일하는 중에는 꺼내지 않는다');
    st.state = 'ready';
    await until(() => (st.pulls || []).length === 1);
    assert.equal(st.pulls[0], 'held steer text');
    rec.user('held steer text');
    await until(() => evs.some((e) => e.k === 'steer_pulled'));
    await tick(500);
    assert.equal(st.pulls.length, 1, '전달마다 한 번');
    assert.equal(store.getDelivery(d.deliveryId).status, 'confirmed');
    assert.equal(st.sent.length, 1, '두 번 보내지 않는다(꺼내기는 send가 아니다)');
  } finally { stop(); }
});

test('P417 꺼내기: 질문 중(waiting)에는 꺼내지 않고 기다렸다가 쉼이 되면 꺼낸다', async () => {
  const { st, stop } = await heldSetup({ pull: { sent: true } });
  try {
    st.state = 'waiting';
    await tick(900);
    assert.equal((st.pulls || []).length, 0);
    st.state = 'ready';
    await until(() => (st.pulls || []).length === 1);
  } finally { stop(); }
});

test('P417 꺼내기: 못 꺼내면(입력 칸에 다른 글) 더 치지 않고 까닭과 함께 확인 못 함(steer_held), 한 번만. 늦게 기록에 들어가면 늦은 확인', async () => {
  const { st, rec, store, evs, d, q, stop } = await heldSetup({ pull: { why: 'held_box' } });
  try {
    st.state = 'ready';
    await until(() => store.getDelivery(d.deliveryId).status === 'unconfirmed');
    assert.equal(store.getDelivery(d.deliveryId).reason, 'steer_held');
    const h = evs.filter((e) => e.k === 'steer_held');
    assert.equal(h.length, 1); assert.equal(h[0].why, 'held_box');
    await tick(600);
    assert.equal(st.pulls.length, 1, '다시 꺼내지 않는다');
    assert.equal(st.sent.length, 1);
    rec.user('held steer text'); // 사람이 다음 글을 보내 OmO가 대기열을 비웠다
    await until(() => store.getDelivery(d.deliveryId).status === 'confirmed');
    assert.equal(store.getDelivery(d.deliveryId).reason, 'late');
    assert.equal(q.held.size, 0);
  } finally { stop(); }
});

test('P417 꺼내기: 턴이 끝난 뒤 사람이 그 터미널에 쳤으면 손대지 않는다(꺼내지 않음, 까닭 user_typing)', async () => {
  const { st, store, evs, d, q, stop } = await heldSetup({ pull: { sent: true }, cfg: { heldGraceMs: 1500 } });
  try {
    st.state = 'ready';
    await until(() => [...q.held.values()].some((h) => h.idleAt > 0)); // 판이 턴 끝(쉼)을 본 뒤
    st.lastUserInputAt = Date.now();
    await until(() => store.getDelivery(d.deliveryId).status === 'unconfirmed');
    assert.equal((st.pulls || []).length, 0);
    assert.equal(evs.find((e) => e.k === 'steer_held').why, 'user_typing');
  } finally { stop(); }
});

test('P417 꺼내기: Enter를 쳤는데도 기록에 들어가지 않으면 pull_unseen으로 확인 못 함, 다시 꺼내지 않는다', async () => {
  const { st, store, evs, d, stop } = await heldSetup({ pull: { sent: true } });
  try {
    st.state = 'ready';
    await until(() => store.getDelivery(d.deliveryId).status === 'unconfirmed');
    assert.equal(evs.find((e) => e.k === 'steer_held').why, 'pull_unseen');
    await tick(500);
    assert.equal(st.pulls.length, 1); assert.equal(st.sent.length, 1);
  } finally { stop(); }
});

test('P417 꺼내기: OmO가 받았다는 기록이 없으면(옛 OmO·기록 없음) 꺼내지 않고 지금처럼 둔다(확인 그대로, 기록만)', async () => {
  const x = omoQueue({ pull: { sent: true } });
  try {
    const d = x.q.enqueue('o1', 'old omo steer', { typeNow: true, aside: true });
    await until(() => x.st.sent.length === 1);
    x.q._set(x.q.items.get(d.deliveryId), 'confirmed', 'term working', { confirmedAt: Date.now() }); // 터미널 working으로 확인(지금 길)
    x.st.state = 'ready';
    await until(() => x.evs.some((e) => e.k === 'steer_held'));
    await tick(300);
    assert.equal((x.st.pulls || []).length, 0);
    assert.equal(x.store.getDelivery(d.deliveryId).status, 'confirmed');
    assert.equal(x.evs.find((e) => e.k === 'steer_held').accepted, false);
  } finally { x.stop(); }
});

// ---------- backend.omoPullSteer: 입력 칸 조건과 키 ----------
const RULE = '─'.repeat(60);
const omoScreen = (box) => ['answer text', '', RULE, '❯' + (box ? ' ' + box : ''), RULE, 'C:\\x • task', '(OmO Native) done'].join('\n');
function pullRig({ before = '', after = 'held steer text', typedAgo = null } = {}) {
  const keys = [];
  let pulled = false;
  const s = { sessionId: 's1', name: 'o1', kind: 'omo', paneId: 'p1', lastUserInputAt: typedAgo == null ? 0 : Date.now() - typedAgo };
  const self = {
    sessions: new Map([['s1', s]]), cfg: { inputQuietMs: 3000 },
    adapter: { readScreen: async () => (before === null ? (() => { throw new Error('no screen'); })() : omoScreen(pulled ? after : before)), paneKeys: async (p, k) => { keys.push(...k); if (k.includes('alt+q')) pulled = true; } },
    keyChain: async (sid, fn) => fn(),
  };
  return { run: (text = 'held steer text') => Backend.prototype.omoPullSteer.call(self, 's1', text), keys };
}

test('P417 omoPullSteer: 빈 입력 칸에서 Alt+Q, 되돌아온 글이 보낸 글과 꼭 같을 때만 Enter', async () => {
  assert.equal(omoInputBox(omoScreen('')).text, '');
  assert.equal(omoInputBox(omoScreen('held steer text')).text, 'held steer text');
  assert.equal(keyBytes('alt+q'), '\x1bq', 'Windows OmO 대기열 되돌리기 키(Alt+Up은 열린 질문 창 키)');
  const ok = pullRig();
  assert.deepEqual(await ok.run(), { sent: true });
  assert.deepEqual(ok.keys, ['alt+q', 'enter']);
  const diff = pullRig({ after: 'held steer text\nsecond queued message' });
  assert.deepEqual(await diff.run(), { why: 'held_mismatch', pulled: true });
  assert.deepEqual(diff.keys, ['alt+q'], '다르면 Enter를 치지 않는다');
});

test('P417 omoPullSteer: 꺼내기 전 입력 칸에 글이 있거나 화면을 못 읽으면 아무 키도 치지 않는다. 사람이 방금 쳤으면 Enter를 치지 않는다', async () => {
  const busy = pullRig({ before: 'someone is typing' });
  assert.deepEqual(await busy.run(), { why: 'held_box' });
  assert.deepEqual(busy.keys, []);
  const blind = pullRig({ before: null });
  assert.deepEqual(await blind.run(), { why: 'held_box' });
  assert.deepEqual(blind.keys, []);
  const typed = pullRig({ typedAgo: 500 });
  assert.deepEqual(await typed.run(), { why: 'user_typing', pulled: true });
  assert.deepEqual(typed.keys, ['alt+q']);
});
