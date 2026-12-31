// AGY 백엔드 핵심 수정 4건 단위 시험:
// 1. sleep.mjs: statusLine으로 화면 아래 줄('N task(s)')이 숨어도 SQLite 기록(agyItems)과 서브에이전트 진행으로 자동 절전(bgAny·schedOn)을 막는다.
// 2. unit-stops.mjs: AGY 워커가 비동기 invoke_subagent·뒤 작업을 띄운 채 ready가 되어도 idle_no_done 헛 멈춤을 내지 않는다.
// 3. delivery.mjs: AGY 로컬 슬래시 명령(/clear·/model·/tasks·/compact)은 _slashTick으로 빨리 확인하고, 일하는 중 스티어링은 화면 확인(_screenConfirms)으로 받되 초안 비키기(ASIDE_NOW_KINDS)는 제외한다(Ctrl+C가 턴을 중단함).
// 4. state.mjs: hooked: false인 AGY도 시작 직후(phase === 'starting') 종료 시 화면 오류 줄(exit.error·exit.screen)을 수집한다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Sleeper, agyTasksOf } from '../src/sleep.mjs';
import { pollAgy, agyItems } from '../src/agy-tasks.mjs';
import { UnitStops, BG_STALL_MS } from '../src/unit-stops.mjs';
import { registerProgressReader, registerKindProgress, PROGRESS_READERS, KIND_PROGRESS } from '../src/inner-progress.mjs';
import { DeliveryQueue, canTypeNow, steerBlock, ASIDE_NOW_KINDS } from '../src/delivery.mjs';
import { promptOnScreen } from '../src/screen.mjs';
import { newRuntime, applyTermStatus, applyAgentReleased, applyExitText, applyHook, deriveState } from '../src/state.mjs';
import { agyHome } from './agy-home.mjs';

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const flush = async (n = 4) => { for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)); };
const fakeStore = () => ({ rows: new Map(), activeDeliveries: () => [], insertDelivery(d) { this.rows.set(d.deliveryId, { ...d }); }, updateDelivery(id, p) { const r = this.rows.get(id) || {}; Object.assign(r, { status: p.status, reason: p.reason ?? null }); this.rows.set(id, r); }, getDelivery(id) { return this.rows.get(id) || null; } });

// ---------- 1. sleep.mjs: SQLite 기반 AGY 자동 절전 판정 ----------

test('AGY 절전: statusLine으로 아래 줄이 숨어도 SQLite timer·cron은 schedOn, shell·서브에이전트는 bgAny로 막는다', () => {
  const now = Date.now();
  let prog = null;
  const b = {
    sessions: new Map(),
    store: { saveRuntime() {}, addEvent() {} },
    cfg: {},
    log() {},
    hooked: () => false,
    features: null,
    progress: { view: () => prog },
  };
  const sl = new Sleeper(b, { timers: false });
  const s = { sessionId: 'g1', name: 'agy1', kind: 'agy', paneId: 'w:p', rt: { sleep: null, launchedAt: now - 60000 } };

  // statusLine이 아래 줄을 가린 화면: agyTasksOf는 null
  assert.equal(agyTasksOf('> done\n────\nMY-CUSTOM-STATUS-LINE'), null);

  // timer·cron만 있으면 schedOn=true, bgAny=null(예약은 뒤 일로 세지 않는다)
  s._agyNow = { rest: false, at: now - 1000, items: [{ kind: 'timer', label: 'check', startedAt: now - 5000 }] };
  assert.equal(sl.schedOn(s, now), true);
  assert.equal(sl.bgAny(s, now), null);

  s._agyNow = { rest: false, at: now - 1000, items: [{ kind: 'cron', label: 'poll', startedAt: now - 5000 }] };
  assert.equal(sl.schedOn(s, now), true);
  assert.equal(sl.bgAny(s, now), null);

  // shell 데몬만 있으면 bgAny non-null, schedOn=false
  s._agyNow = { rest: false, at: now - 1000, items: [{ kind: 'shell', label: 'npm run dev', startedAt: now - 5000 }] };
  assert.equal(sl.schedOn(s, now), false);
  assert.deepEqual(sl.bgAny(s, now), { n: 1, via: 'record' });

  // 비동기 invoke_subagent가 도는 중(_agyNow.items는 비어도, 심지어 _agyNow가 null이어도)
  prog = { kind: 'subagents', finished: false, running: 1, items: [{ name: 'researcher', state: 'running', startedAt: now - 3000 }] };
  s._agyNow = { rest: false, at: now - 1000, items: [] };
  assert.deepEqual(sl.bgAny(s, now), { n: 1, via: 'record' });
  s._agyNow = null;
  assert.deepEqual(agyItems(s, prog), [{ kind: 'agent', label: 'researcher', startedAt: now - 3000 }]);
  assert.deepEqual(sl.bgAny(s, now), { n: 1, via: 'record' });

  // 혼합(cron 1 + shell 1 + agent 1): schedOn=true, bgAny는 예약 뺀 2개
  s._agyNow = { rest: false, at: now - 1000, items: [{ kind: 'cron', label: 'c', startedAt: now - 5000 }, { kind: 'shell', label: 'sh', startedAt: now - 5000 }] };
  assert.equal(sl.schedOn(s, now), true);
  assert.deepEqual(sl.bgAny(s, now), { n: 2, via: 'record' });

  // 이전 실행(launchedAt 전)에 잰 _agyNow는 버린다
  prog = null;
  s._agyNow = { rest: false, at: now - 120000, items: [{ kind: 'timer', label: 'old', startedAt: now - 130000 }] };
  assert.equal(sl.schedOn(s, now), false);
  assert.equal(sl.bgAny(s, now), null);

  // 기록이 없는 원격 AGY(_agyNow=null)는 기존처럼 screenWork로 떨어져 동작한다
  s._agyNow = null;
  sl.screenWork.set('g1', { at: now - 1000, n: 1, sched: 1 });
  assert.equal(sl.schedOn(s, now), true);
});

test('AGY 절전: scanBackground가 쉬는 로컬 AGY의 SQLite를 강제 새로고침해 statusLine 아래 데몬 타이머를 잡는다', async (t) => {
  const now = Date.now();
  const h = agyHome();
  t.after(() => h.done());
  h.task('schedule', { DurationSeconds: 600, Prompt: 'ping' }, { at: now - 5000, status: 2 });
  h.row('IDLE', true, now - 1000);

  const rt = newRuntime({ kind: 'agy', hooked: false, now: now - 60000 });
  applyTermStatus(rt, 'idle', now - 20000);
  const s = { sessionId: 'g2', name: 'agy2', kind: 'agy', paneId: 'w:p', rt, _agyNow: null };

  let forced = 0;
  const b = {
    sessions: new Map([['g2', s]]),
    store: { saveRuntime() {}, addEvent() {} },
    cfg: {},
    log() {},
    hooked: () => false,
    features: null,
    adapter: {
      processInfo: async () => ({ shell_pid: 100, foreground_processes: [{ pid: 101, name: 'agy.exe' }] }),
      readScreen: async () => '> done\n────\nMY-STATUS-LINE',
    },
    pollAgyRecord: (sess, opts = {}) => {
      if (opts.force) forced++;
      return pollAgy(sess, { ...opts, recordOf: () => h.file, now });
    },
  };
  const sl = new Sleeper(b, { timers: false, readTable: async () => ({ procs: new Map() }) });

  // 쉬는 중이라 일반 pollAgy는 건너뛰지만, scanBackground가 force로 읽어 타이머를 잡는다
  assert.equal(pollAgy(s, { recordOf: () => h.file, now }), false);
  await sl.scanBackground([s]);
  assert.equal(forced, 1);
  assert.equal(sl.schedOn(s, now), true);
  assert.equal(sl.bgAny(s, now), null);
});

// ---------- 2. unit-stops.mjs: AGY 비동기 서브에이전트·뒤 작업 헛 멈춤 방지 ----------

function stopRig({ kind = 'agy', hooked = false } = {}) {
  const rt = newRuntime({ kind, hooked });
  applyTermStatus(rt, 'working');
  const sent = [], events = [], stops = [];
  const tries = { t1: { id: 't1', sessionId: 'kid', unitId: 'u1', header: true, deliveryId: 'd1', result: null, endedAt: null } };
  const store = {
    getTry: (id) => tries[id],
    openTryOf: (sid) => (sid === 'kid' ? tries.t1 : null),
    getUnit: () => ({ id: 'u1', from: 'lead', to: 'kid', status: 'open', spec: 'fix it' }),
    getDelivery: () => ({ status: 'confirmed' }),
    addEvent: (sid, k, data) => events.push({ sid, kind: k, data }),
    updateTry() {},
    openUnitsFromCount: () => 0,
    lastDeliveryFrom: () => null,
  };
  const kid = { sessionId: 'kid', name: 'kid', kind, rt, paneId: 'w:p' };
  const b = {
    store,
    sessions: new Map([['kid', kid], ['lead', { sessionId: 'lead', rt: newRuntime({ kind: 'claude' }) }]]),
    killing: new Set(),
    log() {},
    queue: { enqueue: (sid, text) => { sent.push({ sid, text }); return { deliveryId: 'x' + sent.length }; } },
    progress: { view: () => null },
  };
  const units = { prev: new Map([['kid', 'working']]), waiters: new Map(), nameOf: (s) => s, recordStop: (s, tr, why) => stops.push(why) };
  const us = new UnitStops(b, units, { batchMs: 25 });
  const step = (status) => {
    const prev = units.prev.get('kid');
    applyTermStatus(rt, status);
    const sum = deriveState(rt);
    units.prev.set('kid', sum.state);
    const why = us.onState(kid, sum, prev, prev !== sum.state ? tries.t1 : null);
    if (why) units.recordStop(kid, tries.t1, why);
    return why;
  };
  return { rt, us, units, sent, events, stops, step, kid, b, tries };
}

test('AGY 헛 멈춤 방지: 비동기 서브에이전트나 뒤 작업이 돌 때 ready가 되어도 idle_no_done을 보내지 않는다', async (t) => {
  const r = stopRig({ kind: 'agy', hooked: false });
  t.after(() => r.us.stop());
  // 1) progress 캐시에 도는 서브에이전트가 있으면 inner_work로 조용히 넘긴다
  r.b.progress = { view: () => ({ kind: 'subagents', finished: false, running: 1, items: [{ name: 'sub1', state: 'running' }] }) };
  assert.equal(r.us.innerNow(r.kid), true);
  r.step('idle');
  await tick(50);
  assert.equal(r.sent.length, 0);
  assert.ok(r.events.some((e) => e.kind === 'unit_stop_quiet' && e.data.because === 'inner_work'));

  // 2) 서브에이전트는 끝났지만 뒤 작업(_agyNow.items)이 남아 있으면 onInnerQuiet도 아직 보내지 않는다
  r.b.progress = { view: () => ({ kind: 'subagents', finished: true, running: 0, items: [{ name: 'sub1', state: 'done' }] }) };
  r.kid._agyNow = { rest: false, items: [{ kind: 'shell', label: 'npm test', startedAt: Date.now() }] };
  assert.equal(r.us.innerNow(r.kid), true);
  assert.equal(r.us.onInnerQuiet(r.kid), null);

  // 3) 뒤 작업까지 끝나고 새 턴이 열리지 않으면 onInnerQuiet가 idle_no_done을 한 번 보낸다
  r.kid._agyNow = { rest: false, items: [] };
  assert.equal(r.us.innerNow(r.kid), false);
  assert.equal(r.us.onInnerQuiet(r.kid), 'idle_no_done');
  await tick(50);
  assert.equal(r.sent.length, 1);
  assert.equal(r.sent[0].sid, 'lead');
});

test('AGY 헛 멈춤 방지: progress 폴링 전 막 띄운 서브에이전트도 읽개를 즉시 읽어 막고, 아무 일도 없으면 idle_no_done을 보낸다', async (t) => {
  const prevReader = PROGRESS_READERS.get('agy-subagents');
  const prevKind = KIND_PROGRESS.get('agy');
  let liveRunning = true;
  const unregR = registerProgressReader('agy-subagents', ({ session }) => (session.sessionId === 'kid' && liveRunning ? { kind: 'subagents', key: 'k', label: 'sub', done: 0, total: 1, running: 1, failed: 0, finished: false, items: [{ name: 'r1', state: 'running' }] } : null));
  const unregK = registerKindProgress('agy', 'agy-subagents');
  t.after(() => {
    unregR(); unregK();
    if (prevReader) registerProgressReader('agy-subagents', prevReader);
    if (prevKind) registerKindProgress('agy', prevKind);
  });

  // progress.view는 null이지만 live reader가 running을 돌려준다(observe로 ProgressWatcher에 심는 것도 확인)
  const r = stopRig({ kind: 'agy', hooked: false });
  let observed = null;
  r.b.progress = { view: () => null, observe: (_s, live) => { observed = live; } };
  t.after(() => r.us.stop());
  assert.equal(r.us.innerNow(r.kid), true);
  assert.equal(observed && observed.running, 1);
  r.step('idle');
  await tick(50);
  assert.equal(r.sent.length, 0);

  // live reader도 없고 뒤 작업도 없는 일반 AGY 턴 끝은 정상적으로 idle_no_done을 보낸다
  liveRunning = false;
  r.step('working');
  r.step('idle');
  await tick(50);
  assert.equal(r.sent.length, 1);
});

test('AGY 백그라운드 hang 감시: 15분(BG_STALL_MS) 이상 매달린 shell만 작업당 1회 부모에게 알리고, 완료·새 턴·예약은 취소·제외한다', async (t) => {
  assert.equal(BG_STALL_MS, 15 * 60 * 1000);
  const now = Date.now() + 30 * 60 * 1000;
  const r = stopRig({ kind: 'agy', hooked: false });
  r.us.bgStallMs = BG_STALL_MS;
  r.us.now = () => now;
  r.b.sessions.get('lead').lang = 'ko';
  t.after(() => r.us.stop());

  // 턴이 끝나고 shell 작업이 10분 경과(기준 미만) → 알림 없음
  r.kid._agyNow = { rest: true, at: now, items: [{ kind: 'shell', id: 'task-1', label: 'npm run build', startedAt: now - 10 * 60 * 1000 }] };
  r.kid.rt.taskRest = { at: now, from: r.kid.rt.turn.startedAt, last: 5 };
  assert.equal(r.us.checkBgStall(r.kid, now), 0);
  await tick(40);
  assert.equal(r.sent.length, 0);

  // timer·cron은 20분 지나도 hang 알림 대상이 아니다
  r.kid._agyNow = { rest: true, at: now, items: [{ kind: 'timer', id: 'task-t', label: 'remind', startedAt: now - 20 * 60 * 1000 }, { kind: 'cron', id: 'task-c', label: 'poll', startedAt: now - 30 * 60 * 1000 }] };
  assert.equal(r.us.checkBgStall(r.kid, now), 0);

  // shell이 16분 경과 → 부모에게 1회 알림(recordStop은 부르지 않는다)
  r.kid._agyNow = { rest: true, at: now, items: [{ kind: 'shell', id: 'task-1', label: 'npm run build', startedAt: now - 16 * 60 * 1000 }] };
  assert.equal(r.us.checkBgStall(r.kid, now), 1);
  // 같은 작업으로 다시 폴링해도 중복 알림 없음
  assert.equal(r.us.checkBgStall(r.kid, now + 10_000), 0);
  await tick(45);
  assert.equal(r.sent.length, 1);
  assert.equal(r.sent[0].sid, 'lead');
  assert.match(r.sent[0].text, /워커 @kid의 백그라운드 작업이 16분째 실행 중\(hang 의심, atrium read로 확인\)/);
  assert.match(r.sent[0].text, /npm run build/);
  assert.equal(r.stops.length, 0, '워커가 살아 있으므로 stopReason은 적지 않는다');

  // 배치 전송 전에 작업이 끝나면 취소된다
  r.kid._agyNow = { rest: true, at: now, items: [{ kind: 'shell', id: 'task-2', label: 'sleep 999', startedAt: now - 15 * 60 * 1000 }] };
  assert.equal(r.us.checkBgStall(r.kid, now), 1);
  r.kid._agyNow = { rest: true, at: now, items: [] };
  await tick(45);
  assert.equal(r.sent.length, 1, '끝난 작업의 알림은 전송 전에 버린다');

  // 배치 전송 전에 새 턴이 열리면(rest=false, working) 취소되고, 그 턴이 다시 끝났을 때 같은 작업이 계속 매달려 있으면 다시 알린다
  r.kid._agyNow = { rest: true, at: now, items: [{ kind: 'shell', id: 'task-3', label: 'vitest', startedAt: now - 18 * 60 * 1000 }] };
  assert.equal(r.us.checkBgStall(r.kid, now), 1);
  r.kid._agyNow = { rest: false, at: now, items: [{ kind: 'shell', id: 'task-3', label: 'vitest', startedAt: now - 18 * 60 * 1000 }] };
  r.kid.rt.taskRest = null;
  await tick(45);
  assert.equal(r.sent.length, 1, '새 턴이 열리면 hang 알림을 버린다');
  r.kid._agyNow = { rest: true, at: now, items: [{ kind: 'shell', id: 'task-3', label: 'vitest', startedAt: now - 18 * 60 * 1000 }] };
  r.kid.rt.taskRest = { at: now, from: r.kid.rt.turn.startedAt, last: 6 };
  assert.equal(r.us.checkBgStall(r.kid, now), 1, '버려진 알림은 다음 쉼에서 다시 알릴 수 있다');
  await tick(45);
  assert.equal(r.sent.length, 2);

  // 영어 부모 세션은 한글 없는 영어 알림
  r.b.sessions.get('lead').lang = 'en';
  r.kid._agyNow = { rest: true, at: now, items: [{ kind: 'shell', id: 'task-4', label: 'cargo test', startedAt: now - 20 * 60 * 1000 }] };
  assert.equal(r.us.checkBgStall(r.kid, now), 1);
  await tick(45);
  assert.equal(r.sent.length, 3);
  assert.match(r.sent[2].text, /Worker @kid's background task has been running for 20 min/);
  assert.ok(!/[\uAC00-\uD7A3]/.test(r.sent[2].text));
});

// ---------- 3. delivery.mjs: AGY 로컬 슬래시 명령 빠른 확인 및 스티어링 제외 불변식 ----------

function agyQueue(t, { inspect, bgOnly = false } = {}) {
  const sends = [], enters = [];
  const q = new DeliveryQueue({
    store: fakeStore(),
    cfg: {
      submitConfirmMs: 30000, deliveryMaxWaitMs: 900000, inputQuietMs: 0,
      submitEnterMs: 3000, submitRetryMs: 6000, submitRetries: 2,
      screenCheckMs: 500, slashLookMs: 1000, slashEveryMs: 1000, slashConfirmMs: 8000,
    },
    view: () => ({ state: bgOnly ? 'working' : 'ready', bgOnly, kind: 'agy', hooked: false, termConnected: true, agentPresent: true, closed: false, held: false }),
    send: async (_sid, text) => { sends.push(text); },
    inspect,
    pressEnter: async () => { enters.push(1); },
  });
  const run = async (ms, every = 250) => { for (let x = 0; x < ms; x += every) { t.mock.timers.tick(every); q.pump(); await flush(); } };
  return { q, sends, enters, run };
}

test('AGY 로컬 슬래시 명령: /clear·/model·/tasks·/compact은 _slashTick으로 빨리 확인하고 bgOnly에서도 우선한다', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });

  // 1) 빈 입력 칸이면 command로 빠르게 확인(다시 보내지 않음)
  const r1 = agyQueue(t, { inspect: async () => ({ box: 'empty', seen: false, noResend: true }) });
  const d1 = r1.q.enqueue('s1', '/clear');
  await r1.run(1500);
  assert.equal(d1.slash, true);
  assert.equal(d1.bang, false);
  assert.equal(d1.status, 'confirmed');
  assert.equal(d1.reason, 'command');
  assert.equal(r1.sends.length, 1);

  // 2) /model이 선택 창을 열면 command_dialog로 확인
  const r2 = agyQueue(t, { inspect: async () => ({ box: 'unknown', seen: false, dialog: 'select_hint', noResend: true }) });
  const d2 = r2.q.enqueue('s2', '/model');
  await r2.run(1500);
  assert.equal(d2.status, 'confirmed');
  assert.equal(d2.reason, 'command_dialog');

  // 3) 입력 칸에 명령이 남았으면 Enter 한 번만 치고 빈 칸이 되면 확인(재전송 없음)
  let lookN = 0;
  const r3 = agyQueue(t, { inspect: async () => (++lookN === 1 ? { box: 'ours', seen: false, noResend: true } : { box: 'empty', seen: false, noResend: true }) });
  const d3 = r3.q.enqueue('s3', '/compact');
  await r3.run(2500);
  assert.equal(r3.enters.length, 1);
  assert.equal(r3.sends.length, 1);
  assert.equal(d3.status, 'confirmed');
  assert.equal(d3.reason, 'command');

  // 4) bgOnly=true인 AGY에서도 /tasks가 _screenConfirms(seen=true 요구)보다 _slashTick을 먼저 탄다
  const r4 = agyQueue(t, { bgOnly: true, inspect: async () => ({ box: 'empty', seen: false, noResend: true }) });
  const d4 = r4.q.enqueue('s4', '/tasks');
  await r4.run(1500);
  assert.equal(d4.bgOnly, true);
  assert.equal(d4.slash, true);
  assert.equal(d4.status, 'confirmed');
  assert.equal(d4.reason, 'command');

  // 5) AGY의 "!" 명령은 Claude Code 전용 d.bang 길로 가지 않는다
  const r5 = agyQueue(t, { inspect: async () => ({ box: 'empty', seen: false, noResend: true }) });
  const d5 = r5.q.enqueue('s5', '!ls');
  await r5.run(500);
  assert.equal(d5.slash, false);
  assert.equal(d5.bang, false);
});

test('AGY 스티어링과 초안 보호 불변식: canTypeNow·steerBlock은 허용하되 ASIDE_NOW_KINDS는 제외한다', () => {
  const base = { kind: 'agy', hooked: false, state: 'working', termConnected: true, agentPresent: true, closed: false, held: false };
  assert.equal(canTypeNow(base), true);
  assert.equal(canTypeNow({ ...base, state: 'ready' }), false, '쉬는 중이면 보통 보내기');
  assert.equal(canTypeNow({ ...base, state: 'waiting' }), false, '질문·권한 창에는 넣지 않는다');
  assert.equal(canTypeNow({ ...base, orch: { on: true } }), false, '자체 오케스트레이션 AGY는 대기열만');
  assert.equal(steerBlock({ kind: 'agy' }, false), null);
  assert.equal(steerBlock({ kind: 'agy', orch: { on: true } }, false), 'orchestrates');
  assert.equal(ASIDE_NOW_KINDS.has('agy'), false, '일하는 AGY의 Ctrl+C는 턴을 중단하므로 초안 비키기에서 뺀다');
});

test('AGY 일하는 중 스티어링: 빈 입력 칸이면 넣고 화면(▸ 줄)으로 확인, 쓰던 글·창이 있으면 비키지 않고 기다린다', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 2_000_000 });
  const sends = [];
  let asideCalls = 0;
  let look = { box: 'other', seen: false, noResend: true };
  const q = new DeliveryQueue({
    store: fakeStore(),
    cfg: {
      submitConfirmMs: 30000, deliveryMaxWaitMs: 900000, inputQuietMs: 0,
      submitEnterMs: 3000, submitRetryMs: 6000, submitRetries: 2,
      screenCheckMs: 500, typeCheckMs: 500,
    },
    view: () => ({ state: 'working', bgOnly: false, kind: 'agy', hooked: false, termConnected: true, agentPresent: true, closed: false, held: false }),
    send: async (_sid, text) => { sends.push(text); look = { box: 'empty', seen: true, noResend: true }; },
    inspect: async () => look,
    drafts: { aside: async () => { asideCalls++; return { state: 'moved', held: { kind: 'agy', how: 'clear', text: 'x' } }; }, back: async () => ({ result: 'restored' }) },
  });
  const run = async (ms, every = 250) => { for (let x = 0; x < ms; x += every) { t.mock.timers.tick(every); q.pump(); await flush(); } };

  // 1) 입력 칸에 쓰던 글(other)이 있으면 비키기(aside)를 부르지 않고 draft / draft_in_box로 기다린다
  const d = q.enqueue('g1', 'steer msg', { typeNow: true, aside: true });
  await run(1000);
  assert.equal(sends.length, 0);
  assert.equal(asideCalls, 0);
  assert.equal(d.status, 'queued');
  assert.equal(d.reason, 'draft');
  assert.equal(d.steerWhy, 'draft_in_box');

  // 2) 권한·선택 창이 떠 입력 칸을 못 찾으면(unknown) 넣지 않고 no_box로 기다린다
  look = { box: 'unknown', seen: false, noResend: true };
  await run(1000);
  assert.equal(sends.length, 0);
  assert.equal(d.steerWhy, 'no_box');

  // 3) 입력 칸이 비면 바로 넣고, onAgentWorking 없이도 _screenConfirms로 확인된다
  look = { box: 'empty', seen: false, noResend: true };
  await run(1500);
  assert.deepEqual(sends, ['steer msg']);
  assert.equal(d.typed, true);
  assert.equal(d.status, 'confirmed');
  assert.equal(d.reason, 'screen');
  assert.equal(asideCalls, 0);

  // 4) 대기열에 쌓인 일반 글을 sendNow로 바로 보내도 일하는 AGY에 즉시 들어가 확인된다
  look = { box: 'empty', seen: false, noResend: true };
  const d2 = q.enqueue('g1', 'queued then steer');
  await run(500);
  assert.equal(d2.status, 'queued');
  const res = q.sendNow(d2.deliveryId);
  assert.equal(res.how, 'type');
  await run(1500);
  assert.deepEqual(sends, ['steer msg', 'queued then steer']);
  assert.equal(d2.status, 'confirmed');
  assert.equal(d2.reason, 'now_typed');
});

test('AGY 스티어링 회귀(P1): 일하는 중 Enter 누락(_recover 재시도)·30초 미확인 unconfirmed 탈출·일하는 중 슬래시 명령 데드락 방지', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 3_000_000 });

  // 1) 일하는 중 AGY 스티어링에서 Enter 누락(box === 'ours') → submitEnterMs 뒤 _recover가 Enter를 누르고 확인된다
  let look1 = { box: 'empty', seen: false, noResend: true };
  let enters1 = 0;
  const q1 = new DeliveryQueue({
    store: fakeStore(),
    cfg: {
      submitConfirmMs: 30000, deliveryMaxWaitMs: 900000, inputQuietMs: 0,
      submitEnterMs: 3000, submitRetryMs: 6000, submitRetries: 2,
      screenCheckMs: 500, typeCheckMs: 500,
    },
    view: () => ({ state: 'working', bgOnly: false, kind: 'agy', hooked: false, termConnected: true, agentPresent: true, closed: false, held: false }),
    send: async () => { look1 = { box: 'ours', seen: false, noResend: true }; },
    inspect: async () => look1,
    pressEnter: async () => { enters1++; look1 = { box: 'empty', seen: true, steerSeen: true, noResend: true }; },
  });
  const run1 = async (ms, every = 500) => { for (let x = 0; x < ms; x += every) { t.mock.timers.tick(every); q1.pump(); await flush(); } };
  const d1 = q1.enqueue('g1', 'retry enter steer', { typeNow: true, aside: true });
  await run1(5000);
  assert.equal(enters1, 1, '일하는 중 AGY 스티어링에서 box=ours면 _recover가 Enter를 재시도해야 한다');
  assert.equal(d1.status, 'confirmed');
  assert.equal(d1.reason, 'screen');

  // 2) 일하는 중 AGY 스티어링이 끝내 화면에 안 보이면(box=empty, seen=false) 데드락 없이 30초 뒤 unconfirmed로 탈출한다
  let look2 = { box: 'empty', seen: false, noResend: true };
  const q2 = new DeliveryQueue({
    store: fakeStore(),
    cfg: {
      submitConfirmMs: 30000, deliveryMaxWaitMs: 900000, inputQuietMs: 0,
      submitEnterMs: 3000, submitRetryMs: 6000, submitRetries: 2,
      screenCheckMs: 500, typeCheckMs: 500,
    },
    view: () => ({ state: 'working', bgOnly: false, kind: 'agy', hooked: false, termConnected: true, agentPresent: true, closed: false, held: false }),
    send: async () => { look2 = { box: 'empty', seen: false, noResend: true }; },
    inspect: async () => look2,
    pressEnter: async () => {},
  });
  const run2 = async (ms, every = 500) => { for (let x = 0; x < ms; x += every) { t.mock.timers.tick(every); q2.pump(); await flush(); } };
  const d2 = q2.enqueue('g2', 'lost steer msg', { typeNow: true, aside: true });
  await run2(36000);
  assert.equal(d2.status, 'unconfirmed', '30초 submitConfirmMs 뒤 unconfirmed로 탈출해야 한다');

  // 3) 일하는 중 AGY 슬래시 명령(/tasks)도 _slashTick으로 빠르게 확인되고 미확인 시 slashConfirmMs로 탈출한다
  let look3 = { box: 'empty', seen: false, noResend: true };
  const q3 = new DeliveryQueue({
    store: fakeStore(),
    cfg: {
      submitConfirmMs: 30000, deliveryMaxWaitMs: 900000, inputQuietMs: 0,
      submitEnterMs: 3000, submitRetryMs: 6000, submitRetries: 2,
      screenCheckMs: 500, typeCheckMs: 500, slashLookMs: 1000, slashEveryMs: 1000, slashConfirmMs: 8000,
    },
    view: () => ({ state: 'working', bgOnly: false, kind: 'agy', hooked: false, termConnected: true, agentPresent: true, closed: false, held: false }),
    send: async () => {},
    inspect: async () => look3,
  });
  const run3 = async (ms, every = 500) => { for (let x = 0; x < ms; x += every) { t.mock.timers.tick(every); q3.pump(); await flush(); } };
  const d3 = q3.enqueue('g3', '/tasks', { typeNow: true, aside: true });
  await run3(2000);
  assert.equal(d3.slash, true);
  assert.equal(d3.status, 'confirmed');
  assert.equal(d3.reason, 'command');

  look3 = { box: 'unknown', seen: false, noResend: true };
  const q4 = new DeliveryQueue({
    store: fakeStore(),
    cfg: {
      submitConfirmMs: 30000, deliveryMaxWaitMs: 900000, inputQuietMs: 0,
      submitEnterMs: 3000, submitRetryMs: 6000, submitRetries: 2,
      screenCheckMs: 500, typeCheckMs: 500, slashLookMs: 1000, slashEveryMs: 1000, slashConfirmMs: 8000,
    },
    view: () => ({ state: 'working', bgOnly: false, kind: 'agy', hooked: false, termConnected: true, agentPresent: true, closed: false, held: false }),
    send: async () => { look3 = { box: 'unknown', seen: false, noResend: true }; },
    inspect: async () => look3,
  });
  const run4 = async (ms, every = 500) => { for (let x = 0; x < ms; x += every) { t.mock.timers.tick(every); q4.pump(); await flush(); } };
  // 시작 전에는 빈 입력 칸으로 통과시켜 send 후 unknown으로 전환
  look3 = { box: 'empty', seen: false, noResend: true };
  const d4 = q4.enqueue('g4', '/tasks', { typeNow: true, aside: true });
  await run4(10000);
  assert.equal(d4.status, 'unconfirmed');
  assert.equal(d4.reason, 'command_unseen');
});

test('AGY 스티어링 거짓 확인 방지(P1): box.above 기존 대화 부분 일치로는 confirmed 되지 않고 ▸ 큐잉 줄만 인정한다', async (t) => {
  const RULE = '─'.repeat(40);
  const agyScr = (above) => [...above, RULE, '> ', RULE, '  gemini-4-neon-medium'].join('\n');

  // 1) 기존 대화 줄에 우연히 같은 구문이 포함돼 있어도 steerSeen은 false
  const falsePosScr = agyScr(['  ● 이전에 계속 진행해 보겠습니다.']);
  const rFalse = promptOnScreen(falsePosScr, '계속 진행해', 'agy');
  assert.equal(rFalse.box, 'empty');
  assert.equal(rFalse.seen, true, '일반 턴/bgOnly 호환용 seen은 유지');
  assert.equal(rFalse.steerSeen, false, '▸ 표식이 없으므로 스티어링 확인은 거짓');
  assert.equal(promptOnScreen(falsePosScr, '계속 진행해', 'agy', { steer: true }).seen, false);

  // 2) 다른 큐잉 줄 안에 부분 문자열로만 들어 있어도 steerSeen은 false
  const otherQueuedScr = agyScr(['  ▸ 다른 지시 계속 진행해']);
  assert.equal(promptOnScreen(otherQueuedScr, '계속 진행해', 'agy').steerSeen, false);

  // 3) AGY 큐잉 표식('▸ ') 줄의 시작이 일치하면 steerSeen은 true(좁은 터미널 말줄임표 포함)
  const queuedScr = agyScr(['  ▸ 계속 진행해']);
  assert.equal(promptOnScreen(queuedScr, '계속 진행해', 'agy').steerSeen, true);
  const truncScr = agyScr(['  ▸ 백엔드 런타임 경합 4건을 전부…']);
  assert.equal(promptOnScreen(truncScr, '백엔드 런타임 경합 4건을 전부 수정해 주세요', 'agy').steerSeen, true);

  // 4) DeliveryQueue 종단 확인: 일하는 중 스티어링은 기존 대화 부분 일치로 거짓 confirmed 되지 않고 ▸ 줄이 떠야 confirmed
  t.mock.timers.enable({ apis: ['Date'], now: 4_000_000 });
  let scr = falsePosScr;
  const q = new DeliveryQueue({
    store: fakeStore(),
    cfg: {
      submitConfirmMs: 30000, deliveryMaxWaitMs: 900000, inputQuietMs: 0,
      submitEnterMs: 3000, submitRetryMs: 6000, submitRetries: 2,
      screenCheckMs: 500, typeCheckMs: 500,
    },
    view: () => ({ state: 'working', bgOnly: false, kind: 'agy', hooked: false, termConnected: true, agentPresent: true, closed: false, held: false }),
    send: async () => {},
    inspect: async (_sid, text) => ({ ...promptOnScreen(scr, text, 'agy'), noResend: true }),
  });
  const run = async (ms, every = 250) => { for (let x = 0; x < ms; x += every) { t.mock.timers.tick(every); q.pump(); await flush(); } };
  const d = q.enqueue('g1', '계속 진행해', { typeNow: true, aside: true });
  await run(2000);
  assert.equal(d.status, 'sent', '기존 대화 부분 일치만으로는 confirmed 되면 안 된다');

  scr = queuedScr;
  await run(1000);
  assert.equal(d.status, 'confirmed', '▸ 큐잉 줄이 뜨면 정상적으로 confirmed 된다');
  assert.equal(d.reason, 'screen');

  // 5) bgOnly 일반 턴 전달(d.typed=false)은 기존처럼 일반 대화 줄 일치로도 정상 확인된다(회귀 없음)
  const qBg = new DeliveryQueue({
    store: fakeStore(),
    cfg: { submitConfirmMs: 30000, deliveryMaxWaitMs: 900000, inputQuietMs: 0, screenCheckMs: 500 },
    view: () => ({ state: 'working', bgOnly: true, kind: 'agy', hooked: false, termConnected: true, agentPresent: true, closed: false, held: false }),
    send: async () => {},
    inspect: async (_sid, text) => ({ ...promptOnScreen(falsePosScr, text, 'agy'), noResend: true }),
  });
  const dBg = qBg.enqueue('g2', '계속 진행해');
  for (let x = 0; x < 1500; x += 250) { t.mock.timers.tick(250); qBg.pump(); await flush(); }
  assert.equal(dBg.typed, false);
  assert.equal(dBg.status, 'confirmed');
  assert.equal(dBg.reason, 'screen');
});

// ---------- 4. state.mjs: hooked: false AGY 시작 직후 종료 화면 오류 수집 ----------

test('AGY 시작 직후 종료(applyExitText): phase=starting이면 exit.error·exit.screen을 수집하고, 한 번이라도 돈 뒤에는 긁지 않는다', () => {
  const errScreen = 'agy starting...\nError: authentication failed (401)\nFatal: cannot start session\nPS C:\\work>';

  // 1) 시작 직후(phase === 'starting') 비정상 종료 → 오류 줄 수집, 두 번째 호출은 false
  const rt = newRuntime({ kind: 'agy', hooked: false });
  applyAgentReleased(rt, Date.now(), { exitCode: 1 });
  assert.equal(rt.exit.kind, 'other');
  assert.equal(applyExitText(rt, errScreen), true);
  assert.equal(rt.exit.error, 'Fatal: cannot start session');
  assert.deepEqual(rt.exit.screen, ['Error: authentication failed (401)', 'Fatal: cannot start session']);
  assert.equal(applyExitText(rt, errScreen), false);

  // 2) 이미 정상 상태(idle/working)에 들어간 뒤 종료 → 대화 속 Error 줄을 긁지 않는다
  const ran = newRuntime({ kind: 'agy', hooked: false });
  applyTermStatus(ran, 'idle');
  applyAgentReleased(ran, Date.now(), { exitCode: 1 });
  assert.equal(applyExitText(ran, errScreen), false);
  assert.equal(ran.exit.error, undefined);

  // 3) 사용자 종료(code 0)나 판 요청 종료(requested)는 수집하지 않는다
  const userExit = newRuntime({ kind: 'agy', hooked: false });
  applyAgentReleased(userExit, Date.now(), { exitCode: 0 });
  assert.equal(applyExitText(userExit, errScreen), false);

  const reqExit = newRuntime({ kind: 'agy', hooked: false });
  reqExit.exitRequested = true;
  applyAgentReleased(reqExit, Date.now(), { exitCode: 1 });
  assert.equal(applyExitText(reqExit, errScreen), false);

  // 4) 다른 hooked:false 종류(codex)는 기존대로 수집하지 않고, Claude hook 세션은 hooksSinceLaunch 규칙을 유지한다
  const codex = newRuntime({ kind: 'codex', hooked: false });
  applyAgentReleased(codex, Date.now(), { exitCode: 1 });
  assert.equal(applyExitText(codex, errScreen), false);

  const claude = newRuntime({ kind: 'claude', hooked: true });
  applyHook(claude, { event: 'UserPromptSubmit', prompt: 'hi' });
  applyAgentReleased(claude, Date.now(), { exitCode: 1 });
  assert.equal(applyExitText(claude, errScreen), false);
});
