// 감사 결함 고치기 B(fix-delivery) 불변식: 전달 대기열과 결정 답.
// - B10 바깥 입구 글(origin entry)은 모아 둔 결정 답·레인 알림을 싣지 않는다(api-entry). 다음 사람·판 전달에 실린다
// - B11 --raw 글은 판을 다시 켠 뒤에도 맨 앞 그대로(앞글·늦은 글 머리·자동 스티어링 예외가 남는다)
// - B12 지금 턴에만 넣는 답(rideOnly)은 판을 다시 켠 뒤 같은 턴인지 모르므로 새 턴으로 보내지 않고 취소해 다시 붙잡는다
// - B13 답을 실은 전달과 답 ID의 관계는 판 DB에 남는다: 다시 켠 뒤 그 전달이 취소·실패하면 답이 다시 붙잡힌다
// - B14 같은 밀리초에 들어온 글도 차례가 갈리고 순서 바꾸기가 먹힌다
// - B19 화면으로 확인한 슬래시 명령의 늦은 hook 기다림(cmdSeen)은 기한이 지나면 지운다
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { Store } from '../src/store.mjs';
import { DeliveryQueue } from '../src/delivery.mjs';
import { Decisions } from '../src/decisions.mjs';
import { newRuntime } from '../src/state.mjs';

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const tmpDb = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-fixdel-')), 'board.db');
const SID = 'S1';
const VIEW = { ready: { state: 'ready', agentPresent: true, termConnected: true, lastUserInputAt: 0, closed: false, kind: 'claude', hooked: true } };
VIEW.waiting = { ...VIEW.ready, state: 'waiting' };
VIEW.working = { ...VIEW.ready, state: 'working' };

// 진짜 저장소·대기열·결정 카드. state: 받는 세션의 상태(바꿀 수 있다)
function rig(file = tmpDb(), { cfg: extra = {}, inspect = null } = {}) {
  const store = new Store(file);
  const sent = [];
  const st = { state: 'ready' };
  const cfg = { inputQuietMs: 3000, submitConfirmMs: 3000, deliveryMaxWaitMs: 60000, submitRetries: 0, ...extra };
  const q = new DeliveryQueue({ store, cfg, inspect, view: (sid) => (sid === SID || st.all ? VIEW[st.state] : { closed: true }), send: async (sid, text) => { sent.push({ sid, text }); } });
  const s = { sessionId: SID, name: 'w1', kind: 'claude', cwd: 'C:/x', rt: newRuntime({ kind: 'claude', hooked: true }) };
  const b = { store, sessions: new Map([[SID, s]]), bus: new EventEmitter(), api: { broadcast: () => {} }, log: () => {}, hooked: () => true, queue: q };
  const D = new Decisions(b, null, {});
  D.autoSetting = () => false;
  const close = async () => { await tick(10); try { D.stop(); } catch {} q.stop(); store.close(); }; // 넣은 뒤 setImmediate pump가 끝나기를 기다린다
  return { store, q, D, b, sent, st, file, close };
}
// 사람이 답했고 보내기를 기다리는(held) 카드 하나 → 카드 ID
function heldAnswer(store, { q = 'Ship it?', a = 'yes', timing = 'next' } = {}) {
  const d = store.addDecision({ sessionId: SID, question: q, createdAt: Date.now(), timing });
  store.endDecision(d.id, { state: 'answered', answer: a, via: 'card' });
  store.setHeld(d.id, true);
  return d.id;
}
const heldN = (store) => store.heldAnswers(SID).length;

test('B10 바깥 입구 글에는 모아 둔 결정 답·레인 알림을 싣지 않고, 다음 판 전달에 싣는다(진짜 대기열)', async () => {
  const x = rig();
  try {
    x.b.planNotes = { attach: () => 'LANE NOTE' };
    heldAnswer(x.store);
    const e = x.q.enqueue(SID, '[bot] hello', { origin: { kind: 'entry', via: 'en1', ref: 'R' } });
    assert.equal(e.origin, 'entry');
    await tick(20);
    assert.equal(x.sent.length, 1);
    assert.equal(x.sent[0].text, '[bot] hello', '입구 글은 그대로 들어간다');
    assert.equal(heldN(x.store), 1, '답은 붙잡힌 채');
    x.q.onUserPromptSubmit(SID, '[bot] hello');
    x.q.enqueue(SID, 'agent note', { origin: { kind: 'agent', session: 'S2' } });
    await tick(20);
    assert.equal(x.sent.length, 2);
    assert.match(x.sent[1].text, /Ship it\? → yes/, '다음 에이전트 글에 답이 실린다');
    assert.match(x.sent[1].text, /LANE NOTE/);
    assert.equal(heldN(x.store), 0);
  } finally { await x.close(); }
});

test('B11 --raw 슬래시 명령은 판을 다시 켠 뒤에도 앞에 아무것도 붙지 않는다', async () => {
  const file = tmpDb();
  const a = rig(file);
  a.st.state = 'waiting';
  heldAnswer(a.store);
  const d = a.q.enqueue(SID, '/status', { raw: true, origin: { kind: 'agent', session: 'S2' } });
  await tick(20);
  assert.equal(a.sent.length, 0);
  await a.close();
  const x = rig(file);
  try {
    const back = x.q.items.get(d.deliveryId);
    assert.equal(back.raw, true, '--raw 표시가 남는다');
    assert.equal(back.frontDone, true);
    x.q.pump();
    await tick(20);
    assert.equal(x.sent.length, 1);
    assert.equal(x.sent[0].text, '/status', '슬래시 명령이 맨 앞');
    assert.equal(heldN(x.store), 1, '답은 다음 글을 기다린다');
    assert.equal(x.q.lateSteerDue({ ...back, createdAt: 0 }, Date.now(), { ...VIEW.working, kind: 'omo', omoRunning: true }), false, '자동 스티어링에서 빠진다');
  } finally { await x.close(); }
});

test('B12 지금 턴에만 넣는 답은 판을 다시 켠 뒤 새 턴으로 보내지 않고 다시 붙잡는다', async () => {
  const file = tmpDb();
  const a = rig(file);
  a.st.state = 'working';
  heldAnswer(a.store);
  const f = a.D.rideSteer(SID);
  assert.ok(f && f.deliveryId);
  a.q.pump(); await tick(20);
  assert.equal(a.q.items.get(f.deliveryId).rideOnly, true);
  assert.equal(heldN(a.store), 0, '실려 가는 중');
  await a.close();
  const x = rig(file);
  try {
    x.q.pump(); await tick(20);
    assert.equal(x.sent.length, 0, '새 턴을 만들지 않는다');
    assert.equal(x.store.getDelivery(f.deliveryId).status, 'cancelled');
    assert.equal(heldN(x.store), 1, '답이 다시 붙잡힌다');
  } finally { await x.close(); }
});

test('B13 판을 다시 켠 뒤 답을 실은 전달을 취소하면 답이 다시 붙잡힌다', async () => {
  const file = tmpDb();
  const a = rig(file);
  a.st.state = 'waiting';
  heldAnswer(a.store);
  const f = a.D.flush(SID);
  assert.ok(f && f.deliveryId);
  assert.equal(heldN(a.store), 0);
  await tick(20);
  await a.close();
  const x = rig(file);
  try {
    x.st.state = 'waiting';
    x.q.cancel(f.deliveryId);
    assert.equal(x.store.getDelivery(f.deliveryId).status, 'cancelled');
    assert.equal(heldN(x.store), 1, '취소된 전달의 답은 보관함으로 돌아온다');
    // 확인된 전달은 다시 붙잡지 않는다(한 번만 정리)
    const g = x.D.flush(SID);
    x.st.state = 'ready'; x.q.pump(); await tick(20);
    x.q.onUserPromptSubmit(SID, x.sent[0].text);
    assert.equal(x.store.getDelivery(g.deliveryId).status, 'confirmed');
    assert.equal(heldN(x.store), 0);
  } finally { await x.close(); }
});

test('B13 옛 DB(전달 표에 새 열이 없다)도 열리고 새 열이 더해진다', () => {
  const file = tmpDb();
  const s0 = new Store(file);
  s0.db.exec('ALTER TABLE deliveries DROP COLUMN flags');
  s0.db.exec('ALTER TABLE deliveries DROP COLUMN rides');
  s0.db.prepare("INSERT INTO deliveries (delivery_id, session_id, text, status, created_at, updated_at) VALUES ('dold', 'S1', 'old', 'queued', 1, 1)").run();
  s0.close();
  const s1 = new Store(file);
  try {
    const cols = new Set(s1.db.prepare('PRAGMA table_info(deliveries)').all().map((c) => c.name));
    assert.ok(cols.has('flags') && cols.has('rides'));
    const d = s1.getDelivery('dold');
    assert.equal(d.text, 'old'); assert.equal(d.raw, undefined); assert.equal(d.rides, undefined);
    assert.equal(s1.activeDeliveries().length, 1);
  } finally { s1.close(); }
});

test('B14 같은 밀리초에 들어온 글도 순서를 바꿀 수 있다', async () => {
  const x = rig();
  try {
    x.st.state = 'waiting';
    const real = Date.now;
    let a, b, c;
    try { Date.now = () => 1_000_000; a = x.q.enqueue(SID, 'a'); b = x.q.enqueue(SID, 'b'); c = x.q.enqueue(SID, 'c'); } finally { Date.now = real; }
    assert.ok(a.seq < b.seq && b.seq < c.seq, '세션 안 차례가 갈린다');
    x.q.reorder([c.deliveryId, a.deliveryId, b.deliveryId]);
    assert.deepEqual(x.q.list(SID).map((d) => d.text), ['c', 'a', 'b']);
    // 옛 판에서 이미 같은 차례인 글끼리도
    const d1 = x.q.items.get(a.deliveryId), d2 = x.q.items.get(b.deliveryId);
    d1.seq = d2.seq = 5;
    x.q.reorder([b.deliveryId, a.deliveryId, c.deliveryId]);
    assert.deepEqual(x.q.list(SID).map((d) => d.text), ['b', 'a', 'c']);
    const seqs = x.q.list(SID).map((d) => d.seq);
    assert.equal(new Set(seqs).size, 3, '다시 매긴 차례가 겹치지 않는다');
    assert.deepEqual(seqs, [...seqs].sort((p, q) => p - q));
  } finally { await x.close(); }
});

test('B19 화면으로 확인한 슬래시 명령의 늦은 hook 기다림은 기한이 지나면 지운다(기한 안 hook은 확인으로 올린다)', async () => {
  const inspect = async () => ({ box: 'empty', seen: false });
  const x = rig(tmpDb(), { cfg: { slashLookMs: 0, slashEveryMs: 0, slashHookMs: 10, slashConfirmMs: 60000 }, inspect });
  try {
    x.st.all = true;
    const ids = [];
    for (let i = 0; i < 8; i++) ids.push(x.q.enqueue('S' + (i + 10), '/status').deliveryId);
    for (let i = 0; i < 6; i++) { x.q.pump(); await tick(10); }
    assert.ok(ids.every((id) => x.store.getDelivery(id).status === 'confirmed'), '화면으로 확인');
    await tick(40);
    x.q.pump();
    assert.equal(x.q.cmdSeen.size, 0, '기한 지난 기다림은 남지 않는다');
    // 기한 안에 온 같은 명령 hook은 hook 확인으로 올린다
    const y = rig(tmpDb(), { cfg: { slashLookMs: 0, slashEveryMs: 0, slashHookMs: 5000, slashConfirmMs: 60000 }, inspect });
    try {
      const d = y.q.enqueue(SID, '/status');
      for (let i = 0; i < 6; i++) { y.q.pump(); await tick(10); }
      assert.equal(y.store.getDelivery(d.deliveryId).reason, 'command');
      assert.equal(y.q.cmdSeen.size, 1);
      assert.equal(y.q.onUserPromptSubmit(SID, '/status').deliveryId, d.deliveryId);
      assert.equal(y.store.getDelivery(d.deliveryId).reason, null);
      assert.equal(y.q.cmdSeen.size, 0);
      // 세션이 닫히면 그 세션의 기다림도 지운다
      const e = y.q.enqueue(SID, '/cost');
      for (let i = 0; i < 6; i++) { y.q.pump(); await tick(10); }
      assert.equal(y.q.cmdSeen.size, 1);
      y.q.cancelSession(SID, 'session closed');
      assert.equal(y.q.cmdSeen.size, 0);
      assert.ok(e);
    } finally { await y.close(); }
  } finally { await x.close(); }
});
