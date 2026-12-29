// 전달 후속(delivery-fu) 불변식: fix-delivery가 남긴 같은 꼴 세 건.
// - 1 레인 알림(plan-notify)·동사 알림(verbs-notice)·레인 깨우기(lane-drive)·문서 시작 알림(doc-watch)이 실은 전달의 몫은 판 DB(deliveries.ride_notes)에도 남는다:
//   판을 다시 켠 뒤 그 전달이 취소·실패해도 되돌린다(B13 결정 카드와 같은 길)
// - 3 늦은 확인 목록(queue.late)은 그 세션을 다시 맞춰 보지 않아도 기한이 지나면 지운다(닫힌 세션 것도)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { Store } from '../src/store.mjs';
import { DeliveryQueue } from '../src/delivery.mjs';
import { PlanNotes } from '../src/plan-notify.mjs';
import { BriefNotices } from '../src/verbs-notice.mjs';
import { LaneDrive } from '../src/lane-drive.mjs';
import { DocWatch } from '../src/doc-watch.mjs';
import { newRuntime } from '../src/state.mjs';
import { headerMaybeSeen, LATE_DONE_SENT_MS } from '../src/work-units.mjs';

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const tmpDb = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-delfu-')), 'board.db');
const SID = 'S1';
const VIEW = { ready: { state: 'ready', agentPresent: true, termConnected: true, lastUserInputAt: 0, closed: false, kind: 'claude', hooked: true } };
VIEW.waiting = { ...VIEW.ready, state: 'waiting' };

// 진짜 저장소·대기열. 받는 세션은 기다리는 중(보내지 않는다)
function rig(file = tmpDb(), { cfg: extra = {}, state = 'waiting' } = {}) {
  const store = new Store(file);
  const sent = [];
  const st = { state };
  const cfg = { inputQuietMs: 3000, submitConfirmMs: 3000, deliveryMaxWaitMs: 60000, submitRetries: 0, ...extra };
  const q = new DeliveryQueue({ store, cfg, view: () => VIEW[st.state], send: async (sid, text) => { sent.push({ sid, text }); } });
  const s = { sessionId: SID, name: 'w1', kind: 'claude', origin: 'board', cwd: 'C:/x', rt: newRuntime({ kind: 'claude', hooked: true }) };
  const b = { store, sessions: new Map([[SID, s]]), bus: new EventEmitter(), api: { broadcast: () => {} }, log: () => {}, queue: q };
  const stops = [];
  // 닫은 뒤에 늦게 도는 대기열(setImmediate로 예약된 pump)은 닫힌 DB를 건드리지 않는다. PC가 바쁘면 예약이 10ms 뒤로 밀린다
  let closed = false; const pump = q.pump.bind(q); q.pump = () => { if (!closed) pump(); };
  const close = async () => { await tick(10); for (const f of stops) try { f(); } catch {} q.stop(); closed = true; store.close(); };
  return { store, q, b, s, st, sent, file, stops, close };
}
const evs = (store, kind) => store.eventsOf ? store.eventsOf(SID).filter((e) => e.kind === kind) : [];

test('1 레인 알림: 판을 다시 켠 뒤 실은 전달이 취소되면 모인 줄(끈 레인·켠 레인)이 되돌아온다', async () => {
  const file = tmpDb();
  const a = rig(file);
  a.store.getPlan = (id) => ({ planId: id, owner: SID, name: 'L1', doc: null, deletedAt: null });
  a.b.laneDrive = { takeFor: () => ({ lines: ['[목표] drive'], back: [{ planId: 7, pending: { human: [['k', 'v']], work: [] } }] }) };
  const pn = new PlanNotes(a.b);
  pn.pending.set(SID, new Map([[3, { bits: new Map([['chk:a', 'A 체크']]) }]]));
  const d = a.q.enqueue(SID, 'hello', { origin: { kind: 'human' } });
  const text = pn.attach(SID, d.deliveryId);
  assert.match(text, /A 체크/);
  assert.equal(pn.pendingCount(SID), 0, '실려 가는 중');
  await a.close();
  const x = rig(file);
  try {
    const restored = [];
    x.b.laneDrive = { restore: (back) => restored.push(back) };
    const pn2 = new PlanNotes(x.b);
    pn2.wireQueue(x.q); // 판은 대기열을 만든 뒤 잇는다(backend.mjs)
    x.q.cancel(d.deliveryId);
    assert.equal(pn2.pendingCount(SID), 1, '끈 레인의 모인 줄이 돌아온다');
    assert.deepEqual([...pn2.pending.get(SID).get(3).bits], [['chk:a', 'A 체크']]);
    assert.deepEqual(restored, [[{ planId: 7, pending: { human: [['k', 'v']], work: [] } }]], '켠 레인의 줄은 레인 기록으로 되돌린다');
  } finally { await x.close(); }
});

test('1 레인 알림: 확인된 전달의 몫은 다시 켠 뒤 읽지 않는다', async () => {
  const file = tmpDb();
  const a = rig(file);
  a.store.getPlan = (id) => ({ planId: id, owner: SID, name: 'L1', doc: null, deletedAt: null });
  const pn = new PlanNotes(a.b);
  pn.pending.set(SID, new Map([[3, { bits: new Map([['chk:a', 'A 체크']]) }]]));
  const f = pn.flush(SID);
  assert.ok(f && f.deliveryId);
  a.q._set(a.q.items.get(f.deliveryId), 'confirmed', null, { confirmedAt: Date.now() });
  assert.equal(pn.rides.size, 0, '확인되면 메모리 몫도 지운다');
  await a.close();
  const x = rig(file);
  try { assert.equal(new PlanNotes(x.b).rides.size, 0); } finally { await x.close(); }
});

test('1 동사 알림: 판을 다시 켠 뒤 실은 전달이 실패하면 안내문 판이 되돌아간다(같은 값이면 다시 읽은 것이라도)', async () => {
  const file = tmpDb();
  const a = rig(file);
  const old = { contract: 1, verbs: ['prompt'], hash: 'old', at: 1, why: 'start' };
  a.s.briefStamp = old;
  const bn = new BriefNotices(a.b, { promptOf: () => 'new board prompt' });
  const d = a.q.enqueue(SID, 'hello', { origin: { kind: 'human' } });
  const line = bn.attach(SID, d.deliveryId);
  assert.ok(line, '새 동사 알림');
  const cur = a.s.briefStamp;
  assert.notDeepEqual(cur, old);
  await a.close();
  const x = rig(file);
  try {
    x.s.briefStamp = JSON.parse(JSON.stringify(cur)); // 판 DB에서 다시 읽은 값(다른 객체)
    const bn2 = new BriefNotices(x.b, { promptOf: () => 'new board prompt' });
    bn2.wireQueue(x.q);
    x.q.cancel(d.deliveryId);
    assert.deepEqual(x.s.briefStamp, old, '알림을 못 받았으니 다음 전달에 다시 알린다');
  } finally { await x.close(); }
});

test('1 레인 깨우기: 판을 다시 켠 뒤 깨운 전달이 취소되면 모인 것·깨운 횟수가 되돌아간다', async () => {
  const file = tmpDb();
  const a = rig(file);
  const ld = new LaneDrive(a.b, { firstMs: 1e9 }); a.stops.push(() => ld.stop());
  const d = a.q.enqueue(SID, 'wake', { origin: { kind: 'board' } });
  ld.keepRide(d.deliveryId, { owner: SID, back: [{ planId: 7, pending: { human: [['k', 'v']], work: [] } }], nudge: [], counted: true, trace: [] });
  ld.setWakes(SID, 1);
  await a.close();
  const x = rig(file);
  try {
    x.store.getPlan = (id) => ({ planId: id, owner: SID, name: 'L1', doc: null, deletedAt: null, drive: true, status: 'active' });
    const ld2 = new LaneDrive(x.b, { firstMs: 1e9 }); x.stops.push(() => ld2.stop());
    ld2.wireQueue(x.q);
    x.q.cancel(d.deliveryId);
    assert.deepEqual(ld2.row(7).pending.human, [['k', 'v']], '모인 바뀜이 돌아온다');
    assert.equal(ld2.wakesOf(SID), 0, '들어가지 않은 깨움은 세지 않는다');
  } finally { await x.close(); }
});

test('1 문서 시작 알림: 판을 다시 켠 뒤 실은 전달이 취소되면 다음 전달에 다시 붙는다', async () => {
  const file = tmpDb();
  const a = rig(file);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-delfu-ws-')); // 문서 없는 폴더(needsDocStart)
  fs.mkdirSync(path.join(root, '.git'));
  const dw = new DocWatch(a.b, null);
  dw.startPending.set(SID, { root, line: 'DOC START' });
  const d = a.q.enqueue(SID, 'hello', { origin: { kind: 'human' } });
  const line = dw.attachFront(SID, d.deliveryId);
  if (line == null) return; // 이 PC에서 문서 시작 조건이 다르면 건너뛴다
  await a.close();
  const x = rig(file);
  try {
    const dw2 = new DocWatch(x.b, null);
    dw2.wireQueue(x.q);
    x.q.cancel(d.deliveryId);
    assert.deepEqual(dw2.startPending.get(SID), { root, line: 'DOC START' });
  } finally { await x.close(); }
});

test('3 늦은 확인 목록은 그 세션을 다시 맞춰 보지 않아도 기한이 지나면 지우고, 세션을 닫으면 그 세션 것을 지운다', async () => {
  const x = rig(tmpDb(), { cfg: { submitConfirmMs: 10, lateConfirmMs: 30 }, state: 'ready' });
  try {
    const d = x.q.enqueue(SID, 'hello', { origin: { kind: 'human' } });
    for (let i = 0; i < 8 && x.store.getDelivery(d.deliveryId).status !== 'unconfirmed'; i++) { x.q.pump(); await tick(15); }
    assert.equal(x.store.getDelivery(d.deliveryId).status, 'unconfirmed');
    assert.equal(x.q.late.size, 1, '늦은 확인을 기다린다');
    await tick(50);
    x.q.pump();
    assert.equal(x.q.late.size, 0, '기한 지난 것은 남지 않는다');
    // 기한 안이면 남고, 세션을 닫으면 지운다
    const y = rig(tmpDb(), { cfg: { submitConfirmMs: 10, lateConfirmMs: 60000 }, state: 'ready' });
    try {
      const e = y.q.enqueue(SID, 'again', { origin: { kind: 'human' } });
      for (let i = 0; i < 8 && y.store.getDelivery(e.deliveryId).status !== 'unconfirmed'; i++) { y.q.pump(); await tick(15); }
      y.q.pump();
      assert.equal(y.q.late.size, 1, '기한 안은 남는다');
      y.q.cancelSession(SID, 'session closed');
      assert.equal(y.q.late.size, 0, '닫힌 세션 것은 지운다');
    } finally { await y.close(); }
  } finally { await x.close(); }
});

test('2 늦은 done 가르기: 다음 일 머리가 t0에 들어갔을 수 있는가(상수 LATE_DONE_SENT_MS 양쪽)', () => {
  const t0 = 1_000_000;
  assert.equal(LATE_DONE_SENT_MS, 60000);
  assert.equal(headerMaybeSeen({ status: 'queued' }, t0), false, '대기 중: 못 봤다');
  assert.equal(headerMaybeSeen({ status: 'sending' }, t0), false);
  assert.equal(headerMaybeSeen({ status: 'cancelled' }, t0), false);
  assert.equal(headerMaybeSeen({ status: 'sent', sentAt: t0 - LATE_DONE_SENT_MS }, t0), false, '친 지 60초 안: 못 봤다');
  assert.equal(headerMaybeSeen({ status: 'sent', sentAt: t0 - LATE_DONE_SENT_MS - 1 }, t0), true, '60초 넘음: 애매');
  assert.equal(headerMaybeSeen({ status: 'confirmed', confirmedAt: t0 - 1, sentAt: t0 - 5 }, t0), true, 't0 전에 확인: 애매');
  assert.equal(headerMaybeSeen({ status: 'confirmed', confirmedAt: t0 + 10, sentAt: t0 - 5 }, t0), false, 't0 뒤에 확인(착지 판정을 기다리는 사이): t0에는 친 지 얼마 안 됨');
  assert.equal(headerMaybeSeen({ status: 'unconfirmed' }, t0), true, '확인 못 함으로 끝남: 애매');
  assert.equal(headerMaybeSeen(null, t0), true, '전달을 모른다: 애매');
});
