// P396(p390 설계 10절): 판 예약(schedules.mjs·schedule-board.mjs·store-schedules.mjs).
//   순수 함수(시계 흉내): --in/--at 풀기, --every 다음 때(벽시계, --at 09:00 --every 1d는 지역 9시), cron, 놓침 계획, 글 머리.
//   엔진(진짜 저장소 + 흉내 시계·대기열): 재시작 뒤 원래 때 기준 늦음 처리, 절전 틈, 되풀이 묶음, skip·ask, 닫힌 대상, 대기열 실패 알림, dedupeKey.
//   불변식(옛 버그 고정): (1) 예약은 꺼진 시간만큼 밀리지 않는다(p390 실측 1: 루프는 14:00 → 17:00으로 밀렸다). (2) 절전 틈 뒤 때가 된 예약은 버려지지 않는다
//   (실측 2: 루프는 max_time으로 한 번도 보내지 않고 끝났다). (3) 같은 차례를 두 번 넣지 않는다(재시작·시계 뒤로·대기열 거부 뒤). (4) 예약은 잠재우기를 막지 않는다
//   (sessionActivity가 그대로 null). (5) 루프 시험 p6b와 할 일 나중에 시험 p292는 바꾸지 않는다(전체 시험이 지킨다).
//   권한·CLI(진짜 저장소·대기열·Branch, atrium-child.mjs): 자기·일 하위(자손)는 되고 동료·상위·독립은 not_yours, 자체 오케스트레이션 세션은 자기만, 지우기는 건 쪽·걸린 쪽만, 사람 API는 모두.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { fileURLToPath } from 'node:url';
import { Store } from '../src/store.mjs';
import { newRuntime, applyHook, applyTermStatus, deriveState } from '../src/state.mjs';
import { workspaceOf } from '../src/git.mjs';
import { DeliveryQueue } from '../src/delivery.mjs';
import { Branch, ATRIUM_ALLOW, boardSkill } from '../src/branch.mjs';
import { CONTRACT_VERSION, VERB_NAMES, VERBS, SCHEDULE_RULE, SCHEDULE_RULE_PLAIN } from '../src/cli-contract.mjs';
import { VERB_OP, ORCH_SUB_VERBS } from '../src/orchestration.mjs';
import { BOARD_SYSTEM_PROMPT } from '../src/launch.mjs';
import { HARNESS_PROMPT } from '../src/harness.mjs';
import { sessionActivity } from '../src/sleep.mjs';
import { SOURCES } from '../src/thread.mjs';
import { parseWhen, parseAt, nextDue, nextCron, parseCron, missedPlan, decideFire, fireText, advance, ScheduleEngine, SCHED, fmtShort } from '../src/schedules.mjs';
import { attachSchedules } from '../src/schedule-board.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-p396-'));
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 4000) { const t0 = Date.now(); while (!fn()) { if (Date.now() - t0 > ms) throw new Error('until: 시간 초과'); await tick(10); } }
const L = (y, mo, d, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi, 0, 0).getTime();
const H = 3600_000, M = 60_000;

// ---------- 순수 함수 ----------
test('P396 시각 풀기: --in·--at(HH:MM은 오늘·지났으면 내일, 날짜만은 9시), 30일·지난 시각·짧은 --in 거절, 되풀이 경계', () => {
  const now = L(2026, 11, 29, 12, 0);
  assert.equal(parseWhen({ in: '2h' }, now).dueAt, now + 2 * H);
  assert.equal(parseWhen({ in: '90m' }, now).dueAt, now + 90 * M);
  assert.equal(parseWhen({ at: '14:30' }, now).dueAt, L(2026, 11, 29, 14, 30));
  assert.equal(parseWhen({ at: '09:00' }, now).dueAt, L(2026, 11, 30, 9, 0), '지난 HH:MM은 내일');
  assert.equal(parseWhen({ at: '2026-12-01' }, now).dueAt, L(2026, 12, 1, 9, 0), '날짜만은 그날 9시(parseLater와 같다)');
  assert.equal(parseWhen({ at: '2026-12-01 18:05' }, now).dueAt, L(2026, 12, 1, 18, 5));
  assert.equal(parseWhen({ at: '2026-12-01T18:05' }, now).dueAt, L(2026, 12, 1, 18, 5));
  for (const [w, re] of [[{ in: '30s' }, /1분~30일/], [{ in: '31d' }, /1분~30일/], [{ at: '2026-11-29 11:00' }, /이미 지난/], [{ at: '2027-01-30 10:00' }, /너무 멀다|30일/],
    [{ at: '25:00' }, /틀렸다/], [{ at: 'tomorrow' }, /읽지 못했다/], [{}, /언제 보낼지/], [{ in: '1h', at: '14:00' }, /함께 쓰지 않는다/],
    [{ in: '1h', every: '5m' }, /10분~7일/], [{ in: '1h', every: '8d' }, /10분~7일/], [{ in: '1h', times: 3 }, /--every와 함께/], [{ in: '1h', every: '1h', times: 0 }, /--times/], [{ in: '2h', every: '1h', until: '13:00' }, /첫 때/]]) {
    assert.throws(() => parseWhen(w, now), (e) => e.code === 'bad_request' && re.test(e.message), JSON.stringify(w));
  }
  const r = parseWhen({ every: '6h' }, now);
  assert.equal(r.dueAt, now + 6 * H, '--every만이면 지금 + every');
  assert.equal(parseWhen({ at: '09:00', every: '1d', times: 3 }, now).spec.clock, '09:00');
  assert.equal(parseAt('7:05', now).clock, '07:05');
});

test('P396 다음 때: 벽시계 + every, --at HH:MM 하루 단위는 지역 시각, cron 5칸(일·요일 OR, */n, 범위), advance의 묶음과 끝', () => {
  assert.equal(nextDue({ everyMs: 2 * H }, L(2026, 11, 29, 14)), L(2026, 11, 29, 16));
  assert.equal(nextDue({ everyMs: 86400_000, clock: '09:00' }, L(2026, 11, 29, 9)), L(2026, 11, 30, 9));
  assert.equal(nextDue({ everyMs: 7 * 86400_000, clock: '09:00' }, L(2026, 11, 29, 9)), L(2026, 12, 6, 9));
  assert.equal(nextDue({}, 1), null);
  const now = L(2026, 11, 29, 12, 0); // 일요일
  assert.equal(nextCron('45 11 * * *', now), L(2026, 11, 30, 11, 45));
  assert.equal(nextCron('*/20 * * * *', now), L(2026, 11, 29, 12, 20));
  assert.equal(nextCron('0 9 * * 1', now), L(2026, 11, 30, 9, 0));
  assert.equal(nextCron('0 9 1 * *', now), L(2026, 12, 1, 9, 0));
  assert.equal(nextCron('0 9-17/4 * * *', now), L(2026, 11, 29, 13, 0));
  assert.equal(nextCron('0 0 31 2 *', now), null, '없는 날은 1년 안에 없다');
  assert.throws(() => parseCron('* * *'), /5칸/);
  assert.throws(() => parseCron('61 * * * *'), /분/);
  const r = { spec: { everyMs: H }, dueAt: L(2026, 11, 29, 13), turns: 0 };
  assert.deepEqual(advance(r, L(2026, 11, 29, 15, 30)), { next: L(2026, 11, 29, 16), extra: 2, end: null });
  assert.equal(advance({ ...r, spec: { everyMs: H, times: 3 } }, L(2026, 11, 29, 15, 30)).end, 'times');
  assert.equal(advance({ ...r, spec: { everyMs: H, untilAt: L(2026, 11, 29, 15, 45) } }, L(2026, 11, 29, 15, 30)).end, 'until');
  assert.equal(advance({ ...r, spec: {} }, 0).end, 'once');
});

test('P396 놓침 계획·보낼 수 있는가·글 머리(자기·하위·사람·옮겨 실음·늦음·묶음·되풀이·슬래시 명령)', () => {
  const due = L(2026, 11, 29, 14, 30);
  assert.deepEqual(missedPlan({ dueAt: due, missed: 'skip' }, due + 9 * M), { lateMs: 9 * M, late: false, action: 'send' }, '10분 안 늦음은 늘 그냥 보낸다');
  assert.equal(missedPlan({ dueAt: due, missed: 'skip' }, due + 11 * M).action, 'skip');
  assert.equal(missedPlan({ dueAt: due, missed: 'ask' }, due + H).action, 'ask');
  assert.equal(missedPlan({ dueAt: due }, due + H).action, 'send');
  assert.deepEqual(decideFire(null), { ok: false, reason: 'target_closed' });
  assert.deepEqual(decideFire({ exists: true, userClosed: true }), { ok: false, reason: 'target_closed' });
  assert.deepEqual(decideFire({ exists: true, kind: 'shell' }), { ok: false, reason: 'not_agent' });
  assert.deepEqual(decideFire({ exists: true, kind: 'codex' }), { ok: true });
  const made = L(2026, 11, 29, 12, 30);
  const r = { id: 12, text: 'VPS 일 확인', target: 'w', by: { kind: 'agent', sessionId: 'h', name: 'head' }, spec: {}, createdAt: made, dueAt: due };
  assert.equal(fireText(r, { now: due }), '[Atrium] 예약 #12(@head가 12:30에 건 것, 14:30): VPS 일 확인');
  assert.equal(fireText({ ...r, by: { kind: 'agent', sessionId: 'w', name: 'w' } }, { now: due }), '[Atrium] 예약 #12(네가 12:30에 건 것, 14:30): VPS 일 확인');
  assert.equal(fireText({ ...r, by: { kind: 'human' } }, { now: due }), '[Atrium] 예약 #12(사람이 12:30에 건 것, 14:30): VPS 일 확인');
  assert.equal(fireText({ ...r, source: 'carried', origin: { tool: 'ScheduleWakeup' } }, { now: due }), '[Atrium] 예약 #12(잠들기 전 ScheduleWakeup, 14:30): VPS 일 확인');
  const late = due + 95 * M;
  assert.equal(fireText(r, { now: late, lateMs: 95 * M }), '[Atrium] 예약 #12(@head가 12:30에 건 것, 원래 14:30, 16:05에 늦게 보냄): VPS 일 확인');
  assert.equal(fireText({ ...r, spec: { everyMs: H } }, { now: late, lateMs: 95 * M, merged: 2 }), '[Atrium] 예약 #12(@head가 12:30에 건 것, 원래 14:30, 16:05에 늦게 보냄, 놓친 2번을 한 번으로, 1시간마다): VPS 일 확인');
  assert.equal(fireText({ ...r, raw: true, text: '/loop' }, { now: late, lateMs: 95 * M }), '/loop', '슬래시 명령은 맨 앞이어야 한다');
  assert.ok(!fireText(r, { now: due }).includes('\n'), '머리는 한 줄');
  assert.equal(fmtShort(L(2026, 11, 30, 9), due), '11-30 09:00');
});

// ---------- 엔진(진짜 저장소, 흉내 시계·대기열) ----------
function rig({ graceMs = SCHED.graceMs } = {}) {
  const dir = tmp();
  const store = new Store(path.join(dir, 'board.db'));
  const clock = { t: L(2026, 11, 29, 12, 0) };
  const targets = new Map([['w', { exists: true, kind: 'claude', name: 'w' }], ['h', { exists: true, kind: 'claude', name: 'head' }]]);
  const sent = [], notes = [], threads = [], links = [], woke = [], cards = new Map(), claims = new Map();
  let canRun = true;
  const ctx = {
    store, now: () => clock.t, log() {}, broadcast() {},
    targetOf: (id) => targets.get(id) || null,
    enqueue: (sid, text, o) => { const d = { deliveryId: 'd' + (sent.length + 1), status: 'queued' }; sent.push({ sid, text, ...o, ...d }); return d; },
    wake: (sid) => woke.push(sid), notify: (sid, text) => notes.push({ sid, text }), thread: (x) => threads.push(x), link: (a, b, x) => links.push({ a, b, ...x }),
    askCard: (r, info) => { const id = cards.size + 1; cards.set(id, { open: true, r: r.id, info }); return id; },
    cardOpen: (id) => !!(cards.get(id) || {}).open, closeCard: (id) => { cards.get(id).open = false; }, claimCard: (id, fn) => claims.set(id, fn),
    canRun: () => canRun,
  };
  const engine = (o = {}) => { const e = new ScheduleEngine(ctx, { graceMs, ...o }); e.start({ timers: false }); return e; };
  const events = (kind) => store.db.prepare('SELECT * FROM events WHERE kind = ? ORDER BY id').all(kind).map((e) => ({ ...e, data: JSON.parse(e.data) }));
  return { store, clock, targets, sent, notes, threads, links, woke, cards, claims, ctx, engine, events, setRun: (v) => { canRun = v; }, stop: () => store.close() };
}
const AGENT = { kind: 'agent', sessionId: 'h', name: 'head', via: 'cli' };
const W = { sessionId: 'w', name: 'w' };

test('P396 불변식 (1): 꺼진 동안 지난 예약은 원래 때 기준으로 한 번(늦음 머리), 꺼진 시간만큼 밀리지 않는다(루프 실측 1과 반대)', () => {
  const x = rig();
  try {
    let e = x.engine();
    const v = e.create({ target: W, text: '원격 작업 확인', when: { in: '2h' }, by: AGENT });
    assert.equal(v.dueText, '2026-11-29 14:00');
    x.clock.t = L(2026, 11, 29, 12, 30); e.tick(); e.stop();
    x.clock.t = L(2026, 11, 29, 15, 30);
    e = x.engine();
    assert.equal(e.view(e.find(v.id)).dueAt, L(2026, 11, 29, 14, 0), '밀리지 않았다');
    e.tick();
    assert.equal(x.sent.length, 1);
    assert.equal(x.sent[0].text, '[Atrium] 예약 #1(@head가 12:00에 건 것, 원래 14:00, 15:30에 늦게 보냄): 원격 작업 확인');
    assert.equal(e.find(v.id).status, 'done');
    assert.ok(x.events('schedule_restart').some((r) => r.data.downMs === 3 * H && r.data.due.includes(v.id)));
    assert.equal(x.events('schedule_fired')[0].data.late, true);
    const v2 = e.create({ target: W, text: 'b', when: { in: '1h' }, by: AGENT });
    x.clock.t += H + 5 * M; e.tick();
    assert.equal(x.sent[1].text, '[Atrium] 예약 #' + v2.id + '(@head가 15:30에 건 것, 16:30): b', '10분 안 늦음은 늦음 머리가 없다');
  } finally { x.stop(); }
});

test('P396 불변식 (2): 절전 틈(tick 사이 2시간) 뒤 때가 된 예약은 버리지 않는다, 사건 schedule_resume(skip이면 건 쪽에 알림)', () => {
  const x = rig();
  try {
    const e = x.engine();
    e.create({ target: W, text: 'ping', when: { in: '1h' }, by: AGENT, missed: 'skip' });
    x.clock.t += 10 * M; e.tick();
    x.clock.t += 2 * H; e.tick();
    assert.equal(x.events('schedule_resume').filter((e) => e.data.gapMs >= 2 * H).length, 1, '2시간 틈 한 번(흉내 시계의 10분 건너뜀도 틈으로 센다)');
    assert.equal(x.sent.length, 0, 'missed skip: 늦게 보내지 않고');
    assert.equal(x.notes.length, 1); assert.match(x.notes[0].text, /건너뛰었다\(--missed skip\)/);
    assert.equal(x.events('schedule_missed')[0].data.action, 'skip');
  } finally { x.stop(); }
});

test('P396 불변식 (2) 기본 send·(3) 같은 차례를 두 번 넣지 않는다(재시작·시계 뒤로·tick 되풀이), 되풀이 묶음', () => {
  const x = rig();
  try {
    let e = x.engine();
    const once = e.create({ target: W, text: 'one', when: { in: '30m' }, by: AGENT });
    const rep = e.create({ target: W, text: 'rep', when: { in: '1h', every: '1h' }, by: AGENT });
    x.clock.t += 10 * M; e.tick();
    x.clock.t += 2 * H; e.tick(); e.tick(); e.tick();
    assert.deepEqual(x.sent.map((s) => s.text.replace(/\(.*\)/, '()')), ['[Atrium] 예약 #1(): one', '[Atrium] 예약 #2(): rep']);
    assert.match(x.sent[1].text, /놓친 2번을 한 번으로/);
    const next = e.find(rep.id).dueAt;
    assert.ok(next > x.clock.t && next - x.clock.t <= H, '다음 때는 지금 뒤 첫 차례');
    e.stop(); e = x.engine(); e.tick();
    assert.equal(x.sent.length, 2);
    x.clock.t -= H; e.tick(); e.tick();
    assert.equal(x.sent.length, 2);
    assert.equal(x.events('schedule_clock_back').length, 1);
    x.clock.t += H; e.tick();
    assert.equal(x.sent.length, 2, '다음 때 전');
    x.clock.t = next; e.tick(); e.tick();
    assert.equal(x.sent.length, 3);
    assert.equal(e.find(once.id).status, 'done');
    x.setRun(false); x.clock.t += H; e.tick(); assert.equal(x.sent.length, 3, '터미널 서버에 붙지 않았으면 기다린다');
    x.setRun(true); e.tick(); e.tick(); assert.equal(x.sent.length, 4);
  } finally { x.stop(); }
});

test('P396 되풀이 끝(--times·--until), 대기열 실패는 예약에 까닭을 붙이고 건 쪽에 한 번 알림(다시 보내지 않음)', () => {
  const x = rig();
  try {
    const e = x.engine();
    const v = e.create({ target: W, text: 'three', when: { in: '10m', every: '10m', times: 3 }, by: AGENT });
    for (let i = 0; i < 5; i++) { x.clock.t += 10 * M; e.tick(); }
    assert.equal(x.sent.length, 3);
    assert.equal(e.find(v.id).status, 'done'); assert.equal(e.find(v.id).reason, 'times');
    const u = e.create({ target: W, text: 'until', when: { in: '10m', every: '10m', until: '13:15' }, by: AGENT });
    for (let i = 0; i < 5; i++) { x.clock.t += 10 * M; e.tick(); }
    assert.equal(x.sent.filter((s) => s.text.endsWith('until')).length, 2);
    assert.equal(e.find(u.id).reason, 'until');
    const f = e.create({ target: W, text: 'will fail', when: { in: '5m' }, by: AGENT });
    x.clock.t += 5 * M; e.tick();
    const d = x.sent.at(-1);
    e.onDelivery({ deliveryId: d.deliveryId, status: 'failed', reason: 'timeout (15m)' });
    e.onDelivery({ deliveryId: d.deliveryId, status: 'failed', reason: 'again' });
    assert.equal(e.find(f.id).status, 'failed'); assert.equal(e.find(f.id).reason, 'delivery_failed');
    assert.equal(x.notes.length, 1); assert.equal(x.notes[0].sid, 'h');
    assert.match(x.notes[0].text, /^\[Atrium\] 예약 #\d+\(@w에게\): 글이 들어가지 못했다\(timeout \(15m\)\)/);
    x.clock.t += H; e.tick();
    assert.equal(x.sent.at(-1), d, '엔진은 다시 보내지 않는다');
    const ok = e.create({ target: W, text: 'ok', when: { in: '5m' }, by: AGENT }); x.clock.t += 5 * M; e.tick();
    e.onDelivery({ deliveryId: x.sent.at(-1).deliveryId, status: 'confirmed' });
    assert.equal(e.find(ok.id).history.at(-1).kind, 'confirmed');
  } finally { x.stop(); }
});

test('P396 닫힌 대상·셸·잠든 대상: failed(target_closed·not_agent)로 건 쪽에 알림, 잠든 대상은 깨운 뒤 넣는다', () => {
  const x = rig();
  try {
    const e = x.engine();
    const a = e.create({ target: W, text: 'closed', when: { in: '10m', every: '1h' }, by: AGENT });
    x.targets.set('w', { exists: false, name: 'w' });
    x.clock.t += 10 * M; e.tick();
    assert.equal(e.find(a.id).status, 'failed'); assert.equal(e.find(a.id).reason, 'target_closed');
    assert.match(x.notes[0].text, /@w이 닫혀 있어 보내지 않았다\(되풀이를 멈췄다\)/);
    x.targets.set('w', { exists: true, kind: 'shell', name: 'w' });
    const b2 = e.create({ target: W, text: 'shell', when: { in: '10m' }, by: AGENT }); x.clock.t += 10 * M; e.tick();
    assert.equal(e.find(b2.id).reason, 'not_agent');
    x.targets.set('w', { exists: true, kind: 'claude', name: 'w', sleeping: true });
    e.create({ target: W, text: 'wake', when: { in: '10m' }, by: AGENT }); x.clock.t += 10 * M; e.tick();
    assert.deepEqual(x.woke, ['w']); assert.equal(x.sent.at(-1).text.endsWith('wake'), true);
    assert.equal(x.events('schedule_fired').at(-1).data.woke, true);
    x.targets.set('w', { exists: false });
    e.create({ target: W, text: 'self', when: { in: '10m' }, by: { kind: 'agent', sessionId: 'w', name: 'w' } }); x.clock.t += 10 * M; e.tick();
    assert.equal(x.notes.length, 2, '자기에게 건 것이 실패하면 알릴 곳이 없다(사건만)');
  } finally { x.stop(); }
});

test('P396 --missed ask: 사람 카드 → 지금 보냄이면 늦음 머리로, 버림·닫힘이면 건너뜀. 백엔드를 다시 켜도 카드를 다시 잡는다', () => {
  const x = rig();
  try {
    let e = x.engine();
    const a = e.create({ target: W, text: 'ask me', when: { in: '10m' }, by: AGENT, missed: 'ask' });
    x.clock.t += 3 * H; e.tick();
    assert.equal(x.sent.length, 0); assert.equal(x.cards.size, 1);
    assert.equal(e.find(a.id).status, 'active'); assert.ok(e.find(a.id).ask);
    e.stop(); x.claims.clear(); e = x.engine();
    assert.ok(x.claims.has(1));
    x.clock.t += 5 * M; x.claims.get(1)('지금 보냄');
    assert.equal(x.sent.length, 1); assert.match(x.sent[0].text, /원래 12:10, 15:05에 늦게 보냄\): ask me$/);
    assert.equal(e.find(a.id).status, 'done');
    const b2 = e.create({ target: W, text: 'drop', when: { in: '10m' }, by: AGENT, missed: 'ask' });
    x.clock.t += H; e.tick(); x.claims.get(2)('버림');
    assert.equal(x.sent.length, 1); assert.equal(e.find(b2.id).reason, 'skipped');
    const c = e.create({ target: W, text: 'closed card', when: { in: '10m' }, by: AGENT, missed: 'ask' });
    x.clock.t += H; e.tick(); x.cards.get(3).open = false; x.clock.t += SCHED.askCheckMs; e.tick();
    assert.equal(e.find(c.id).status, 'done'); assert.equal(e.find(c.id).reason, 'skipped');
    const d = e.create({ target: W, text: 'cancel', when: { in: '10m' }, by: AGENT, missed: 'ask' });
    x.clock.t += H; e.tick(); e.cancel(d.id, { kind: 'human' });
    assert.equal(x.cards.get(4).open, false, '지우면 카드도 닫는다');
  } finally { x.stop(); }
});

test('P396 p389 접점: 옮겨 실은 예약(cron 되풀이·maxAgeMs·raw), dedupeKey는 겹치지 않음, cancelByKey, 상한 20', () => {
  const x = rig();
  try {
    const e = x.engine();
    const v = e.create({ target: W, text: 'say TICK', cron: '*/20 * * * *', recurring: true, by: { kind: 'board', reason: 'sleep_handover', sessionId: 'w' }, source: 'carried', origin: { tool: 'CronCreate', ccId: 'c1' }, dedupeKey: 'handover:w:c1', maxAgeMs: H });
    assert.equal(v.dueAt, L(2026, 11, 29, 12, 20)); assert.equal(v.cron, '*/20 * * * *');
    assert.equal(e.create({ target: W, text: 'say TICK', cron: '*/20 * * * *', by: { kind: 'board' }, source: 'carried', dedupeKey: 'handover:w:c1' }).existing, true);
    for (let i = 0; i < 4; i++) { x.clock.t += 20 * M; e.tick(); }
    assert.equal(x.sent.length, 3, '1시간 maxAge 안의 세 차례(12:20, 12:40, 13:00)');
    assert.equal(x.sent[0].text, '[Atrium] 예약 #1(잠들기 전 CronCreate, 12:20, 되풀이): say TICK');
    assert.equal(e.find(v.id).reason, 'expired');
    const w = e.create({ target: W, text: '/loop', inMs: 5 * M, by: { kind: 'board' }, source: 'carried', raw: true, dedupeKey: 'k2' });
    assert.equal(e.cancelByKey('k2'), 1); assert.equal(e.find(w.id).status, 'cancelled');
    const raw = e.create({ target: W, text: '/loop', inMs: 5 * M, by: { kind: 'board' }, source: 'carried', raw: true });
    x.clock.t += 5 * M; e.tick();
    assert.equal(x.sent.at(-1).text, '/loop'); assert.equal(x.sent.at(-1).raw, true);
    assert.equal(e.find(raw.id).status, 'done');
    for (let i = 0; i < SCHED.openMax; i++) e.create({ target: W, text: 'n' + i, when: { in: '1h' }, by: AGENT });
    assert.throws(() => e.create({ target: W, text: 'too many', when: { in: '1h' }, by: AGENT }), (er) => er.code === 'too_many');
    e.create({ target: W, text: 'human ok', when: { in: '1h' }, by: { kind: 'human' } });
  } finally { x.stop(); }
});

// ---------- 판에 붙여(진짜 저장소·대기열·Branch, CLI) ----------
async function board() {
  const dir = tmp();
  const store = new Store(path.join(dir, 'board.db'));
  const ws = await workspaceOf(dir);
  store.insertWorkspace({ ...ws, createdAt: 1 });
  const cfg = { profile: 'dev', terminalSession: 'atrium-dev-p396test', port: 0, dataDir: dir, sessionsDir: path.join(dir, 'sessions'), inputQuietMs: 3000, submitConfirmMs: 3000, deliveryMaxWaitMs: 60000, submitRetries: 0 };
  const b = {
    cfg, apiToken: 'board-api-token', store, sessions: new Map(), bus: new EventEmitter(), killing: new Set(), sent: [], woke: [],
    api: { broadcast: () => {} }, log: () => {}, requireTerminal: () => {}, termOk: true,
    adapter: { backend: 'hc', connected: true, readScreen: async () => '' },
    hooked: (s) => s.rt.hooked !== false,
    summary: (s) => { const d = deriveState(s.rt); return { state: d.state, ask: d.ask || null, error: d.error || null }; },
    resolve: (ref) => { const s = [...b.sessions.values()].find((x) => x.name === ref || x.sessionId === ref); if (!s) throw Object.assign(new Error('not found ' + ref), { code: 'not_found' }); return s; },
    ensureLink(from, to, patch = {}) { let l = store.linkByPair(from, to); if (!l) { l = { linkId: 'l' + crypto.randomBytes(4).toString('hex'), from, to, role: null, spawned: false, observed: !!patch.observed, createdAt: Date.now() }; store.insertLink(l); } return store.getLink(l.linkId); },
    linkEvent(l, kind, text = null, data = null) { return store.addLinkEvent(l.linkId, kind, text, data); },
    sleeper: { isAsleep: (s) => !!s.rt.sleep, wakeFor: async (s, why) => { b.woke.push([s.name, why]); await tick(30); s.rt.sleep = null; idle(s); return { awake: true }; } },
  };
  b.queue = new DeliveryQueue({
    store, cfg,
    view: (sid) => { const s = b.sessions.get(sid); if (!s) return { closed: true }; return { state: deriveState(s.rt).state, agentPresent: s.rt.term.present, termConnected: true, lastUserInputAt: 0, closed: false, kind: s.kind, hooked: b.hooked(s) }; },
    send: async (sid, text) => { b.sent.push({ sid, text }); const s = b.sessions.get(sid); if (s && s.agent) setTimeout(() => s.agent(text), 5); },
  });
  b.queue.start();
  b.branch = new Branch(b, { readyWaitMs: 30, submitWaitMs: 10, verbs: { pollMs: 15, settleMs: 1500, turnGraceMs: 300, answerGraceMs: 300 } });
  b.queue.on('delivery', (d) => { if (['confirmed', 'unconfirmed', 'failed', 'cancelled'].includes(d.status)) b.branch.onDeliveryEnd(d); });
  const threads = [];
  b.features = { schedules: attachSchedules(b, { thread: { add: (x) => { threads.push(x); return x; } } }, { timers: false }) };
  const add = (name, { kind = 'claude', ...extra } = {}) => {
    const hooked = kind === 'claude';
    const s = { sessionId: crypto.randomUUID(), name, cwd: dir, paneId: name + ':p1', agentName: name, permissionMode: 'manual', kind, origin: 'board', parentSessionId: null, workspaceKey: ws.key, rt: newRuntime({ kind, hooked }), createdAt: Date.now(), ...extra };
    idle(s);
    store.insertSession({ ...s, settingsPath: '', hookToken: '', runtime: s.rt });
    b.sessions.set(s.sessionId, s);
    if (s.parentSessionId) b.branch.noteChild(s.sessionId, { parentSessionId: s.parentSessionId });
    s.agent = (text) => { if (hooked) { applyHook(s.rt, { hook_event_name: 'UserPromptSubmit', prompt: text }); b.queue.onUserPromptSubmit(s.sessionId, text); } applyTermStatus(s.rt, 'working'); if (!hooked) b.queue.onAgentWorking(s.sessionId); setTimeout(() => { if (hooked) applyHook(s.rt, { hook_event_name: 'Stop', last_assistant_message: 'ok' }); applyTermStatus(s.rt, 'idle'); }, 30); };
    return s;
  };
  return { b, add, threads, engine: b.features.schedules.engine, stop: () => { b.features.schedules.stop(); b.queue.stop(); b.branch.notices.stop(); store.close(); } };
}
function idle(s) { s.rt.term.present = true; s.rt.phase = 'running'; applyTermStatus(s.rt, 'idle'); }
function serve(b) { const srv = http.createServer((req, res) => { if (!b.branch.handleHttp(req, res)) { res.writeHead(404); res.end(); } }); return new Promise((r) => srv.listen(0, '127.0.0.1', () => { b.cfg.port = srv.address().port; r(srv); })); }
function runCli(args, env) {
  return new Promise((resolve) => {
    const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(MTASK_|ATRIUM_|HERDR_)/.test(k)));
    execFile(process.execPath, [path.join(HERE, '..', 'bin', 'atrium-child.mjs'), ...args], { env: { ...clean, ...env }, timeout: 30000 }, (err, stdout, stderr) => resolve({ code: err ? err.code : 0, stdout, stderr }));
  });
}

test('P396 권한·CLI: 자기·일 하위(자손)는 되고 동료·상위·독립·닫힘은 거절, 지우기는 건 쪽·걸린 쪽만, --list, 사람 API는 모두', async () => {
  const x = await board();
  const srv = await serve(x.b);
  try {
    const lead = x.add('lead'); const w1 = x.add('w1', { parentSessionId: lead.sessionId }); const w2 = x.add('w2', { parentSessionId: w1.sessionId, kind: 'codex' });
    const peer = x.add('peer'); x.add('solo'); x.add('sh', { kind: 'shell' });
    x.b.store.setRelation(lead.sessionId, peer.sessionId, 'peer', 'agent', Date.now());
    const env = (s) => x.b.branch.envFor(s.sessionId);
    const me = await runCli(['schedule', 'VPS 일 끝났는지 확인', '--in', '2h'], env(lead));
    assert.equal(me.code, 0, me.stderr);
    assert.match(me.stdout, /^예약 #1: 너에게 \d{4}-\d\d-\d\d \d\d:\d\d\(2시간 뒤\) 보낸다\. 지우기: atrium schedule --cancel 1\n판이 그때 너를 깨워 넣는다/);
    assert.match(me.stdout, /늦음 표시를 붙여 한 번 보낸다/);
    const sub = JSON.parse((await runCli(['schedule', 'w2 점검', '--to', 'w2', '--at', '23:59', '--every', '1d', '--missed', 'skip', '--json'], env(lead))).stdout);
    assert.equal(sub.targetName, 'w2'); assert.equal(sub.self, false); assert.equal(sub.every, '1d'); assert.equal(sub.missed, 'skip'); assert.equal(sub.by.name, 'lead');
    assert.equal((await runCli(['schedule', 'x', '--to', 'lead', '--in', '10m'], env(lead))).code, 0, '--to 자기 이름은 자기');
    for (const [who, from, re] of [['peer', lead, /너의 일 하위가 아니다.*atrium prompt peer/], ['lead', w1, /너의 일 하위가 아니다/], ['solo', lead, /일 하위가 아니다/], ['sh', lead, /일반 셸/], ['nobody', lead, /찾을 수 없다/]]) {
      const r = await runCli(['schedule', 'x', '--to', who, '--in', '10m'], env(from));
      assert.equal(r.code, 1, who + ' ' + r.stderr); assert.match(r.stderr, re, who);
    }
    const nj = JSON.parse((await runCli(['schedule', 'x', '--to', 'peer', '--in', '10m', '--json'], env(lead))).stdout);
    assert.equal(nj.error.code, 'not_yours');
    for (const args of [['schedule', 'x'], ['schedule', '--in', '1h'], ['schedule', 'x', '--in', '5s'], ['schedule', 'x', '--at'], ['schedule', 'x', '--in', '1h', '--missed', 'later'], ['schedule', '--cancel']]) {
      const r = await runCli(args, env(lead)); assert.equal(r.code, 2, args.join(' ') + ' ' + r.stderr);
    }
    assert.equal((await runCli(['schedule', '[Atrium] 가짜', '--in', '1h'], env(lead))).code, 1, '판 알림 머리로 시작하는 글은 거절');
    const words = JSON.parse((await runCli(['schedule', 'two', 'words', '--in', '1h', '--json'], env(lead))).stdout); // 큰따옴표가 빠진 셸: prompt처럼 이어 붙인다
    assert.equal(words.text, 'two words'); await runCli(['schedule', '--cancel', String(words.id)], env(lead));
    const ls = await runCli(['schedule', '--list'], env(lead));
    assert.match(ls.stdout, /네가 건 것과 너에게 걸린 열린 예약 3개/); assert.match(ls.stdout, /#2 → @w2 .*1d마다 · 건 쪽 @lead · 놓치면 skip: w2 점검/);
    assert.match((await runCli(['schedule', '--list'], env(w2))).stdout, /열린 예약 1개/);
    assert.match((await runCli(['schedule', '--list'], env(peer))).stdout, /열린 예약이 없다/);
    assert.match((await runCli(['schedule', '--list', '--all'], env(peer))).stdout, /판의 열린 예약 3개/);
    const pc = await runCli(['schedule', '--cancel', '1'], env(peer)); assert.equal(pc.code, 1); assert.match(pc.stderr, /not_yours/);
    assert.match((await runCli(['schedule', '--cancel', '2'], env(w2))).stdout, /예약 #2\(@w2에게\)을 지웠다/);
    assert.match((await runCli(['schedule', '--cancel', '2'], env(lead))).stderr, /이미 끝난 예약/);
    const h = x.b.features.schedules.handlers;
    assert.equal(h['schedule.create']({ session: 'solo', text: '사람 리마인드', in: '1h' }).by.kind, 'human');
    assert.throws(() => h['schedule.create']({ session: 'sh', text: 'x', in: '1h' }), (e) => e.code === 'not_agent');
    assert.equal(h['schedule.list']({ session: 'solo' }).schedules.length, 1);
    for (const r of ['Bash(atrium schedule:*)', 'Bash(atrium schedule *)', 'PowerShell(atrium schedule *)', 'Bash(mtask schedule *)']) assert.ok(ATRIUM_ALLOW.includes(r), r);
  } finally { srv.close(); x.stop(); }
});

test('P396 자체 오케스트레이션 하위는 자기에게만(--to 거절), 때가 되면 대기열로 넣고(잠든 대상은 깨움) Thread schedule·연결 tag schedule·일은 만들지 않음', async () => {
  const x = await board();
  const srv = await serve(x.b);
  try {
    const lead = x.add('lead'); const w1 = x.add('w1', { parentSessionId: lead.sessionId }); const w2 = x.add('w2', { parentSessionId: w1.sessionId });
    const orch = x.add('om', { kind: 'hermes', parentSessionId: lead.sessionId, orch: { on: true, via: 'kind', busy: ['proctree'] } });
    const r = await runCli(['schedule', 'x', '--to', 'lead', '--in', '10m'], x.b.branch.envFor(orch.sessionId));
    assert.equal(r.code, 1, r.stderr); assert.match(r.stderr, /너 자신에게만/);
    assert.equal((await runCli(['schedule', '나에게', '--in', '10m'], x.b.branch.envFor(orch.sessionId))).code, 0);
    const v = x.b.features.schedules.verb(lead, { text: '로그 확인해', to: 'w2', in: '1m' });
    w2.rt.sleep = { at: Date.now() };
    x.engine.tick(Date.now() + 61_000);
    await until(() => x.b.sent.some((s) => s.sid === w2.sessionId));
    const got = x.b.sent.find((s) => s.sid === w2.sessionId).text;
    assert.match(got, /^\[Atrium\] 예약 #\d+\(@lead가 \d\d:\d\d에 건 것, \d\d:\d\d\): 로그 확인해$/);
    assert.ok(x.b.woke.some(([n]) => n === 'w2'), '잠든 대상은 깨운 뒤');
    assert.equal(x.threads.at(-1).source, 'schedule'); assert.deepEqual(x.threads.at(-1).targets, ['@w2']);
    const l = x.b.store.linkByPair(lead.sessionId, w2.sessionId);
    const ev = x.b.store.db.prepare('SELECT * FROM link_events WHERE link_id = ? AND kind = ?').all(l.linkId, 'prompt').map((e) => JSON.parse(e.data));
    assert.ok(ev.some((d) => d.tag === 'schedule' && d.scheduleId === v.id));
    assert.equal(x.b.store.openTryOf(w2.sessionId), null, '예약 글은 일을 만들지 않는다');
    const row = x.b.store.getDelivery(x.engine.find(v.id).lastDeliveryId);
    assert.equal(row.origin, 'board'); assert.equal(row.fromSession, lead.sessionId);
    await until(() => deriveState(w2.rt).state === 'ready'); await tick(100); // 가짜 에이전트의 턴이 끝난 뒤 닫는다
  } finally { srv.close(); x.stop(); }
});

test('P396 불변식 (4): 예약은 잠재우기를 막지 않는다(sessionActivity는 예약을 보지 않는다), 계약 15·안내 줄', () => {
  assert.equal(sessionActivity({ state: 'ready', delivering: 0 }), null);
  const src = fs.readFileSync(path.join(HERE, '..', 'src', 'sleep.mjs'), 'utf8');
  assert.ok(!/schedul/i.test(src.match(/  info\(s\) \{[\s\S]*?\n  \}/)[0]), 'Sleeper.info가 예약을 읽지 않는다');
  assert.equal(CONTRACT_VERSION, 20); // 모델 이름을 정확히 받아 20. 병합 봇을 걷어 19. // P440: cancel로 17.
  assert.ok(VERB_NAMES.includes('schedule')); assert.equal(VERB_OP.schedule, 'schedule'); assert.ok(ORCH_SUB_VERBS.includes('schedule'));
  const v = VERBS.find((x) => x.name === 'schedule');
  assert.ok(v.args.includes('[--to <이름>]') && v.args.includes('| --cancel <번호>'));
  assert.ok(BOARD_SYSTEM_PROMPT.includes(SCHEDULE_RULE)); assert.ok(HARNESS_PROMPT.includes(SCHEDULE_RULE_PLAIN));
  assert.ok(!SCHEDULE_RULE_PLAIN.includes('"') && !HARNESS_PROMPT.includes('\n'), '하네스 안내문은 큰따옴표·줄바꿈 없이');
  assert.match(boardSkill(), /바깥 일을 기다리면 끝을 알릴 뒤 셸을 걸거나, 시각만 알면 \x60atrium schedule "<글>" --in 2h\x60로 판에 예약하고 쉰다/);
  assert.ok(SOURCES.has('schedule'));
});
