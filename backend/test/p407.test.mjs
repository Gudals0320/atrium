// P407: 반복·예약 패널의 사람 API(schedules.mjs ScheduleEngine get·fireNow·pause·resume·restore·dismiss·list panel, schedule-board.mjs 손잡이).
//   불변식: (1) 지금 보내기는 되풀이의 다음 때를 옮기지 않고 횟수(times)에 세지 않는다. (2) 멈춘 동안 지난 차례는 이어 갈 때 보내지 않는다.
//   (3) 되돌리기는 원본 글(120자로 자르지 않은 것)·되풀이·놓쳤을 때·건 쪽을 그대로 새 번호에 만든다. 한 번 되살린 것은 다시 되살리지 않는다.
//   (4) 패널 목록은 끝난 실패·늦게 보낸 줄을 24시간 남기고, 치우면(dismiss) 빼며, 지운(cancelled) 줄은 넣지 않는다. (5) 멈춘 예약은 노드 배지 수(activeFor)에 들지 않고 prune되지 않는다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Store } from '../src/store.mjs';
import { ScheduleEngine, SCHED, panelKeep, lateFiredAt, fireText } from '../src/schedules.mjs';
import { LoopEngine } from '../src/loops.mjs';

const L = (y, mo, d, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi, 0, 0).getTime();
const H = 3600_000, M = 60_000;
function rig() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-p407-'));
  const store = new Store(path.join(dir, 'board.db'));
  const clock = { t: L(2026, 11, 30, 12, 0) };
  const targets = new Map([['w', { exists: true, kind: 'claude', name: 'w' }], ['h', { exists: true, kind: 'claude', name: 'head' }]]);
  const sent = [], ups = [], cards = new Map(), claims = new Map();
  const ctx = {
    store, now: () => clock.t, log() {}, broadcast: (ev, d) => ups.push([ev, d]),
    targetOf: (id) => targets.get(id) || null,
    enqueue: (sid, text, o) => { const d = { deliveryId: 'd' + (sent.length + 1), status: 'queued' }; sent.push({ sid, text, ...o, ...d }); return d; },
    wake() {}, notify() {}, thread() {}, link() {},
    askCard: (r, info) => { const id = cards.size + 1; cards.set(id, { open: true, r: r.id, info }); return id; },
    cardOpen: (id) => !!(cards.get(id) || {}).open, closeCard: (id) => { cards.get(id).open = false; }, claimCard: (id, fn) => claims.set(id, fn), canRun: () => true,
  };
  const engine = () => { const e = new ScheduleEngine(ctx, {}); e.start({ timers: false }); return e; };
  return { store, clock, targets, sent, ups, engine, stop: () => { store.close(); fs.rmSync(dir, { recursive: true, force: true }); } };
}
const W = { sessionId: 'w', name: 'w', workspaceKey: 'ws1' };
const HUMAN = { kind: 'human', via: 'ui' };
const AGENT = { kind: 'agent', sessionId: 'h', name: 'head', via: 'cli' };

test('P407 get: 전체 글(목록 view는 120자), 리포 키·끝난 때·늦게 보낸 때가 실린다', () => {
  const x = rig();
  try {
    const e = x.engine();
    const long = '[긴 글] ' + 'ㄱ'.repeat(300);
    const v = e.create({ target: W, text: long, when: { in: '1h' }, by: HUMAN, source: 'human' });
    assert.ok(v.text.length <= SCHED.listChars);
    assert.equal(v.fullText, undefined);
    const g = e.get(v.id);
    assert.equal(g.fullText, long);
    assert.equal(g.workspaceKey, 'ws1');
    assert.equal(g.lateFiredAt, null);
  } finally { x.stop(); }
});

test('P407 불변식 (1) 지금 보내기: 한 번짜리는 보내고 끝, 되풀이는 다음 때·횟수 그대로(덤 한 번), 닫힌 대상은 거절하고 예약은 그대로', () => {
  const x = rig();
  try {
    const e = x.engine();
    const a = e.create({ target: W, text: '한 번', when: { in: '2h' }, by: HUMAN, source: 'human' });
    const r1 = e.fireNow(a.id);
    assert.equal(r1.status, 'done'); assert.equal(r1.reason, 'sent');
    assert.equal(x.sent.length, 1);
    assert.match(x.sent[0].text, /사람이 지금 보냄/);
    const b = e.create({ target: W, text: '되풀이', when: { in: '30m', every: '30m', times: 3 }, by: HUMAN, source: 'human' });
    const due = e.find(b.id).dueAt;
    const r2 = e.fireNow(b.id);
    assert.equal(r2.status, 'active');
    assert.equal(r2.dueAt, due, '다음 때를 옮기지 않는다');
    assert.equal(r2.turns, 0, '횟수에 세지 않는다');
    assert.equal(r2.runs, 1);
    x.clock.t = due; e.tick(); x.clock.t += 30 * M; e.tick(); x.clock.t += 30 * M; e.tick();
    assert.equal(e.find(b.id).status, 'done', '정한 3번은 그대로 3번');
    assert.equal(x.sent.length, 1 + 1 + 3);
    const c = e.create({ target: W, text: '닫힘', when: { in: '1h' }, by: HUMAN, source: 'human' });
    x.targets.set('w', { exists: false });
    assert.throws(() => e.fireNow(c.id), (er) => er.code === 'target_closed');
    assert.equal(e.find(c.id).status, 'active');
    assert.throws(() => e.fireNow(a.id), (er) => er.code === 'not_active');
  } finally { x.stop(); }
});

test('P407 불변식 (2) 멈춤·이어 가기: 되풀이만, 멈춘 동안 보내지 않고 이어 가면 놓친 차례는 건너뛴다. 배지 수(activeFor)에 들지 않는다', () => {
  const x = rig();
  try {
    const e = x.engine();
    const once = e.create({ target: W, text: '한 번', when: { in: '1h' }, by: HUMAN, source: 'human' });
    assert.throws(() => e.pause(once.id), (er) => er.code === 'bad_request');
    const v = e.create({ target: W, text: '30분마다', when: { in: '30m', every: '30m' }, by: HUMAN, source: 'human' });
    const p = e.pause(v.id);
    assert.equal(p.status, 'paused');
    assert.deepEqual(e.activeFor('w').map((r) => r.id), [once.id]);
    x.clock.t += 2 * H; e.tick();
    assert.equal(x.sent.filter((s) => /30분마다/.test(s.text)).length, 0, '멈춘 동안 보내지 않는다');
    const r = e.resume(v.id);
    assert.equal(r.status, 'active');
    assert.ok(r.dueAt > x.clock.t, '다음 때는 지금 뒤');
    e.tick();
    assert.equal(x.sent.filter((s) => /30분마다/.test(s.text)).length, 0, '놓친 차례를 이어 가며 보내지 않는다');
    assert.throws(() => e.resume(v.id), (er) => er.code === 'not_paused');
    // 멈춘 것도 지울 수 있고, 되돌리면 멈춘 채로
    e.pause(v.id);
    e.cancel(v.id, { kind: 'human' });
    const back = e.restore(v.id);
    assert.equal(back.status, 'paused');
  } finally { x.stop(); }
});

test('P407 불변식 (5) 멈춘 예약은 재시작 뒤에도 멈춘 채, prune되지 않는다', () => {
  const x = rig();
  try {
    let e = x.engine();
    const v = e.create({ target: W, text: '오래 멈춤', when: { in: '30m', every: '1d' }, by: HUMAN, source: 'human' });
    e.pause(v.id); e.stop();
    x.clock.t += 40 * 86400_000;
    e = x.engine();
    assert.equal(e.find(v.id).status, 'paused');
  } finally { x.stop(); }
});

test('P407 불변식 (3) 되돌리기: 새 번호에 원본 글·되풀이·놓쳤을 때·건 쪽, 지난 때는 다음 차례·한 번은 1분 뒤, 두 번 되살리지 않는다', () => {
  const x = rig();
  try {
    const e = x.engine();
    const long = '[확인] ' + 'x'.repeat(500);
    const v = e.create({ target: W, text: long, when: { in: '1h', every: '1h', times: 5 }, missed: 'ask', by: AGENT });
    e.cancel(v.id, { kind: 'human' });
    const r = e.restore(v.id);
    assert.notEqual(r.id, v.id);
    assert.equal(r.restoredFrom, v.id);
    assert.equal(e.get(r.id).fullText, long);
    assert.equal(r.everyMs, H); assert.equal(r.times, 5); assert.equal(r.missed, 'ask');
    assert.deepEqual(r.by, v.by);
    assert.equal(r.dueAt, v.dueAt);
    assert.equal(r.createdAt, v.createdAt, '만든 때는 원래 때');
    assert.throws(() => e.restore(v.id), (er) => er.code === 'already');
    assert.throws(() => e.restore(r.id), (er) => er.code === 'not_cancelled');
    // 때가 지난 뒤 되살림
    const o = e.create({ target: W, text: '한 번', when: { in: '10m' }, by: HUMAN, source: 'human' });
    e.cancel(o.id, { kind: 'human' });
    x.clock.t += 20 * M;
    const o2 = e.restore(o.id);
    assert.equal(o2.dueAt, x.clock.t + SCHED.restoreSoonMs);
    e.cancel(r.id, { kind: 'human' });
    x.clock.t += 3 * H + 1;
    const r3 = e.restore(r.id);
    assert.ok(r3.dueAt > x.clock.t && r3.dueAt - x.clock.t <= H, '되풀이는 지금 뒤 첫 차례');
    // 다시 열어도 남는다(저장소)
    e.stop();
    const e2 = x.engine();
    assert.equal(e2.find(r3.id).restoredFrom, r.id);
    assert.equal(e2.find(r.id).restoredTo, r3.id);
  } finally { x.stop(); }
});

test('P407 불변식 (4) 패널 목록: 열린·멈춘 것 + 끝난 실패·늦게 보낸 것 24시간, 치우면 빠지고 되돌리면 돌아온다, 지운 것·제때 보낸 것은 없다', () => {
  const x = rig();
  try {
    const e = x.engine();
    const ok = e.create({ target: W, text: '제때', when: { in: '10m' }, by: HUMAN, source: 'human' });
    const fail = e.create({ target: { sessionId: 'gone', name: 'gone' }, text: '닫힘', when: { in: '10m' }, by: HUMAN, source: 'human' });
    const gone = e.create({ target: W, text: '지움', when: { in: '10m' }, by: HUMAN, source: 'human' });
    e.cancel(gone.id, { kind: 'human' });
    const open = e.create({ target: W, text: '열림', when: { in: '5h' }, by: HUMAN, source: 'human' });
    x.clock.t += 10 * M; e.tick();
    const late = e.create({ target: W, text: '늦게', when: { in: '1h' }, by: HUMAN, source: 'human' });
    e.stop(); x.clock.t += 2 * H; // 판이 꺼져 있는 동안 지남
    const e2 = x.engine(); e2.tick();
    assert.ok(lateFiredAt(e2.find(late.id)) != null);
    const ids = () => e2.list({ panel: true }).map((v) => v.id).sort((a, b) => a - b);
    assert.deepEqual(ids(), [fail.id, open.id, late.id].sort((a, b) => a - b));
    assert.equal(e2.list({ panel: true }).find((v) => v.id === fail.id).reason, 'target_closed');
    e2.dismiss(fail.id);
    assert.ok(!ids().includes(fail.id));
    e2.dismiss(fail.id, { undo: true });
    assert.ok(ids().includes(fail.id));
    assert.throws(() => e2.dismiss(open.id), (er) => er.code === 'not_ended');
    x.clock.t += SCHED.panelKeepMs + M;
    assert.deepEqual(ids(), [open.id], '24시간 뒤에는 열린 것만');
    assert.ok(!ids().includes(ok.id));
    assert.equal(panelKeep({ status: 'active' }, 0), true);
    assert.equal(panelKeep({ status: 'cancelled', endedAt: 0 }, 0), false);
  } finally { x.stop(); }
});

test('P407 불변식 (6) 루프 view: 저장되지 않는 대상 이름·리포를 세션 기록(닫힌 세션도)에서 채운다(다시 띄운 뒤 "@?"·"워크스페이스 없음" 묶음이 되지 않게)', () => {
  const rows = new Map([['b2', { name: 'b2', label: null, workspaceKey: 'B' }]]);
  const self = { ctx: { targetsOf: () => [], store: { getSession: (id) => rows.get(id) || null } }, now: () => 0 };
  const mk = (o = {}) => ({ loopId: 'r1', target: { kind: 'session', id: 'b2' }, targetName: null, status: 'stopped', stopReason: 'session_closed', history: [], ...o });
  const v = LoopEngine.prototype.view.call(self, mk());
  assert.equal(v.targetName, 'b2'); assert.equal(v.workspaceKey, 'B');
  const gone = LoopEngine.prototype.view.call(self, mk({ loopId: 'r2', target: { kind: 'session', id: 'zz' } }));
  assert.equal(gone.targetName, null); assert.equal(gone.workspaceKey, null);
  const named = LoopEngine.prototype.view.call(self, mk({ targetName: '이름', workspaceKey: 'A' }));
  assert.equal(named.targetName, '이름'); assert.equal(named.workspaceKey, 'A', '있는 값은 그대로');
});

test('P407 지금 보내기 머리 글: 사람이 지금 보냄', () => {
  const r = { id: 3, text: 'hi', by: { kind: 'human' }, createdAt: L(2026, 11, 30, 9), dueAt: L(2026, 11, 30, 15), spec: {} };
  assert.equal(fireText(r, { now: L(2026, 11, 30, 12), dueAt: L(2026, 11, 30, 12), manual: true }), '[Atrium 보드] 예약 #3(사람이 09:00에 건 것, 12:00, 사람이 지금 보냄): hi');
});
