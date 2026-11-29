// P395 단위 시험: Claude Code 자체 예약(ScheduleWakeup·CronCreate)을 판이 읽어(rt.sched) 잠재우지 않고(까닭 scheduled, /exit·Esc 없음),
// /exit 확인 창의 "scheduled task ·" 줄을 세고, 세션 맵에 Monitor를 monitor로 보이며, 루프가 OS 절전 틈 뒤 때가 된 차례를 버리지 않는다(p390 실측 2).
// hook 꼴은 p389 실측(Claude Code 2.1.332)의 글을 일반화했다. claude·터미널 없이 돈다(가짜 어댑터).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { applySchedHook, schedOf, schedList, schedHolds, schedView, cronNext, parseCron, SCHED_NEAR_MS, SCHED_STALE_MS, SCHED_CARRY } from '../src/cc-sched.mjs';
import { sessionActivity, sessionSleepPlan, parseExitBackground, backgroundList, harnessWork, HARNESS_SETTLE_MS, agyTasksOf, Sleeper, SLEEP_REASONS, isActivity } from '../src/sleep.mjs';
import { newRuntime, deriveState, applyTermStatus, applyAgentDetected, applyAgentReleased, applyHook } from '../src/state.mjs';
import { transcriptPathFor } from '../src/launch.mjs';
import { LoopEngine } from '../src/loops.mjs';

const MIN = 60000;
const at = (y, mo, d, h, mi) => new Date(y, mo - 1, d, h, mi, 0, 0).getTime(); // 지역 시각
const wake = (now, sec, prompt = 'say WOKE') => ({ hook_event_name: 'PostToolUse', tool_name: 'ScheduleWakeup', tool_input: { delaySeconds: sec, reason: 'p395 test', prompt, noop: false }, tool_response: { scheduledFor: now + sec * 1000, clampedDelaySeconds: sec, wasClamped: false } });
const cronCreate = (now, id, cron, recurring, prompt, next) => ({ hook_event_name: 'PostToolUse', tool_name: 'CronCreate', tool_input: { cron, prompt, recurring }, tool_response: { id, humanSchedule: cron, recurring, durable: false, nextFireAt: next, ...(recurring ? { maxAgeMs: 30 * 86400000 } : {}) } });
const stop = (crons, bg = []) => ({ hook_event_name: 'Stop', last_assistant_message: 'ok', background_tasks: bg, session_crons: crons });

test('P395 cron: 5칸 cron의 다음 차례(지역 시각)', () => {
  const base = at(2026, 11, 29, 11, 30);
  assert.equal(cronNext('45 11 * * *', base), at(2026, 11, 29, 11, 45));
  assert.equal(cronNext('45 11 * * *', at(2026, 11, 29, 11, 50)), at(2026, 11, 30, 11, 45), '지났으면 다음 날');
  assert.equal(cronNext('*/20 * * * *', base), at(2026, 11, 29, 11, 40));
  assert.equal(cronNext('44 11 29 11 *', base), at(2026, 11, 29, 11, 44));
  assert.equal(cronNext('0 9 * * 1-5', at(2026, 11, 28, 10, 0)), at(2026, 11, 30, 9, 0), '토요일 뒤 첫 평일(월) 9시');
  assert.equal(cronNext('0 0 1 1 *', base), at(2027, 1, 1, 0, 0));
  for (const bad of ['', '* * * *', '61 * * * *', 'a b c d e', '*/0 * * * *']) assert.equal(parseCron(bad), null, bad);
});

test('P395 schedOf: 만듦 → Stop 목록 → 지움 → 목록에서 빠짐의 순서에서 다음 차례를 맞게 낸다', () => {
  const rt = newRuntime({ kind: 'claude', hooked: true });
  const t0 = at(2026, 11, 29, 11, 30);
  assert.equal(schedOf(rt, t0), null);
  applyHook(rt, wake(t0, 300), t0);
  assert.equal(schedOf(rt, t0), t0 + 300000, 'ScheduleWakeup의 scheduledFor');
  assert.equal(rt.sched.items[0].ccId, null, 'PostToolUse에는 id가 없다');
  // 같은 턴 끝의 Stop 목록: 한 번짜리 cron(날짜 없음)으로 든다 → 글로 맞춰 id를 붙이고 정확한 시각은 둔다
  applyHook(rt, stop([{ id: 'w1', schedule: '35 11 * * *', recurring: false, prompt: 'say WOKE' }]), t0 + 1000);
  assert.deepEqual(rt.sched.items.map((x) => [x.kind, x.ccId, x.at]), [['wakeup', 'w1', t0 + 300000]]);
  // 되풀이 cron을 더 건다
  applyHook(rt, cronCreate(t0, 'c1', '*/20 * * * *', true, 'say TICK', at(2026, 11, 29, 11, 40)), t0 + 2000);
  assert.equal(schedOf(rt, t0 + 2000), t0 + 300000, '깨우기(11:35)가 cron(11:40)보다 먼저');
  assert.deepEqual(schedView(rt, t0 + 2000), { n: 2, nextAt: t0 + 300000, kinds: ['wakeup', 'cron'] });
  // ScheduleWakeup stop: 깨우기를 지운다
  applyHook(rt, { hook_event_name: 'PostToolUse', tool_name: 'ScheduleWakeup', tool_input: { stop: true, prompt: '' }, tool_response: {} }, t0 + 3000);
  assert.equal(schedOf(rt, t0 + 3000), at(2026, 11, 29, 11, 40));
  // CronDelete
  applyHook(rt, { hook_event_name: 'PostToolUse', tool_name: 'CronDelete', tool_input: { id: 'c1' }, tool_response: {} }, t0 + 4000);
  assert.equal(rt.sched, null, '모두 지우면 비운다');
  // 다시 걸고, Stop 목록에서 빠지면(돌았거나 빈 입력 칸 Esc로 취소된 뒤 다음 Stop) 뺀다
  applyHook(rt, wake(t0, 600, 'say AGAIN'), t0 + 5000);
  applyHook(rt, stop([]), t0 + 6000);
  assert.equal(schedOf(rt, t0 + 6000), null);
  // session_crons가 없는 Stop(옛 Claude Code)은 전 값을 둔다
  applyHook(rt, wake(t0, 600, 'say AGAIN'), t0 + 7000);
  applyHook(rt, { hook_event_name: 'Stop', last_assistant_message: 'x' }, t0 + 8000);
  assert.equal(schedOf(rt, t0 + 8000), t0 + 600000);
});

test('P395 schedOf: 낡은 한 번짜리(Esc 취소 뒤 Stop이 없음)는 시각이 지나면 막지 않는다. 되풀이는 30일까지', () => {
  const rt = newRuntime({ kind: 'claude', hooked: true });
  const t0 = at(2026, 11, 29, 11, 30);
  applyHook(rt, wake(t0, 300), t0);
  assert.equal(schedOf(rt, t0 + 300000 + SCHED_STALE_MS - 1000), t0 + 300000, '시각 직후에는 아직(턴이 막 돌 때)');
  assert.equal(schedOf(rt, t0 + 300000 + SCHED_STALE_MS + 1000), null);
  applyHook(rt, cronCreate(t0, 'c1', '0 * * * *', true, 'say HOURLY', at(2026, 11, 29, 12, 0)), t0);
  assert.equal(schedOf(rt, at(2026, 11, 30, 3, 10)), at(2026, 11, 30, 4, 0), '되풀이는 cron으로 다음 차례를 다시 잰다');
  assert.equal(schedOf(rt, t0 + 31 * 86400000), null, 'Claude Code 되풀이 예약은 30일에 끝난다');
  // Stop 목록에만 있는 것(판이 PostToolUse를 못 받음)도 cron으로 안다
  const rt2 = newRuntime({ kind: 'claude', hooked: true });
  applyHook(rt2, stop([{ id: 'x', schedule: '44 11 29 11 *', recurring: false, prompt: 'say CRONFIRED' }]), t0);
  assert.equal(schedOf(rt2, t0), at(2026, 11, 29, 11, 44));
});

test('P395 끝남: claude가 끝나면 rt.sched를 비우고 끝난 때의 목록을 rt.schedLast로 남긴다. /clear는 이어 간다', () => {
  const now = Date.now();
  const rt = newRuntime({ kind: 'claude', hooked: true });
  applyAgentDetected(rt, now); applyTermStatus(rt, 'idle', now);
  applyHook(rt, wake(now, 900), now);
  applyHook(rt, { hook_event_name: 'SessionEnd', reason: 'clear' }, now + 1);
  assert.ok(rt.sched, '/clear는 예약을 지우지 않는다(다음 Stop이 맞춘다)');
  applyHook(rt, { hook_event_name: 'SessionEnd', reason: 'prompt_input_exit' }, now + 2);
  assert.equal(rt.sched, null);
  assert.equal(rt.schedLast.items[0].kind, 'wakeup'); assert.match(rt.schedLast.why, /session_end/);
  applyHook(rt, wake(now, 900), now + 3);
  applyAgentReleased(rt, now + 4);
  assert.equal(rt.sched, null); assert.equal(rt.schedLast.why, 'released');
});

test('P395 판정: 예약은 잠재우지 않는 일(scheduled)이다. P398: 옮겨 싣기를 켜 Claude Code는 문턱(10분) 안만 막고, 손으로 잠재울 때는 옮겨 실을 것이 있으면 막지 않는다', () => {
  assert.ok(SLEEP_REASONS.includes('scheduled')); assert.equal(isActivity('scheduled'), true);
  const x = { kind: 'claude', state: 'ready', sched: true };
  assert.equal(sessionActivity(x), 'scheduled');
  assert.equal(sessionActivity(x, { mode: 'hand' }), 'scheduled', '옮겨 실을 수 없는 예약(AGY)은 손으로도 막는다');
  assert.equal(sessionActivity({ ...x, schedCarry: true }, { mode: 'hand' }), null, 'P398: 손으로 잠재우면 옮겨 싣는다(D3 (a))');
  assert.equal(sessionActivity({ ...x, schedCarry: true }), 'scheduled', '저절로는 문턱 안이면 막는다');
  assert.equal(sessionActivity({ ...x, bg: true }), 'background', '뒤 일이 먼저(P105 그대로)');
  assert.equal(sessionSleepPlan({ name: 'a', kind: 'claude', hooked: true, convKnown: true, state: 'ready', sched: true, idleSince: 0 }, { now: 100 * MIN, afterMs: MIN }).why, 'scheduled');
  // 문턱은 한 곳의 상수. P398: 옮겨 싣기(SCHED_CARRY)를 켰다 → 10분 밖은 막지 않는다(잠재울 때 판 예약으로 옮겨 싣는다)
  const rt = newRuntime({ kind: 'claude', hooked: true }); const now = Date.now();
  applyHook(rt, wake(now, 3600), now);
  assert.equal(SCHED_NEAR_MS, 10 * MIN); assert.equal(SCHED_CARRY, true);
  assert.equal(schedHolds(rt, now), false);
  assert.equal(schedHolds(rt, now, { carry: false }), true, '끄면 먼 예약도 막는다');
  assert.equal(schedHolds(rt, now + 55 * MIN), true, '10분 안이 되면 막는다');
});

test('P395 확인 창: /exit 확인 창의 scheduled task 줄을 센다(안내 줄은 세지 않음)', () => {
  const scr = [
    '  Background work is running', '  The following will stop when you exit:',
    '  scheduled task · runs once in 7m · say CRONFIRED', '  scheduled task · every 20 minutes · say TICK', '  scheduled task · wakes in 20m · say DIALOGWAKE',
    '  ❯ 1. Exit and stop tasks', '    2. Stay', '  Enter to confirm · Esc to cancel',
  ].join('\n');
  assert.deepEqual(parseExitBackground(scr), { tasks: 3 });
  const mixed = scr.replace('  ❯ 1.', '  shell · ping -n 900 localhost\n  monitor · p395 tick\n  ❯ 1.');
  assert.deepEqual(parseExitBackground(mixed), { tasks: 5 });
});

test('P395 세션 맵: Monitor 감시는 monitor 종류로 보인다', () => {
  const now = Date.now();
  const g = backgroundList({ tasks: [{ id: 'm1', type: 'monitor', label: 'p395 tick' }, { id: 'a1', type: 'subagent', label: 'ping' }], at: now }, null, now);
  assert.deepEqual(g.items, [{ kind: 'monitor', label: 'p395 tick' }, { kind: 'agent', label: 'ping' }]);
  assert.deepEqual(g.kinds, ['monitor', 'agent']);
});

// ---------- 가짜 판(p105.test.mjs와 같은 꼴) ----------
const PROMPT = ['● ok', '', '────────', '❯ ', '────────', '  ⏸ manual mode on'].join('\n');
function fakeBoard() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-p395-')), cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-p395-'));
  const events = [], calls = [], sessions = new Map();
  const store = { saveRuntime: () => {}, updateSession: () => {}, addEvent: (sid, kind, data) => events.push({ sid, kind, data }) };
  const queue = new EventEmitter(); queue.items = []; queue.pending = () => 0; queue.cancelSession = () => {};
  const b = {
    cfg: { claudeProjects: root, killWaitMs: 600 }, sessions, store, queue, killing: new Set(), log: () => {},
    hooked: (s) => s.rt.hooked !== false, relay: { stats: () => [], detach: () => {} },
    features: { loops: { activeCount: () => 0 }, settings: { get: () => ({ sleepAfterMin: 30, sessionSleepAfterMin: 0 }) } },
    requireTerminal: () => {}, resolve: (ref) => sessions.get(ref) || [...sessions.values()].find((s) => s.name === ref),
    broadcastSession: () => {},
    adapter: {
      connected: true,
      processInfo: async () => ({ shell_pid: 9001, foreground_processes: [{ pid: 9002, name: 'claude.exe' }] }),
      readScreen: async () => PROMPT,
      sendText: async (pane, t) => { calls.push(['sendText', pane, t]); },
      paneKeys: async (pane, k) => { calls.push(['paneKeys', pane, k.join('+')]); const s = [...sessions.values()].find((x) => x.paneId === pane); if (k[0] === 'enter') setTimeout(() => applyAgentReleased(s.rt), 30); },
      workspacePanes: async () => [], closeWorkspace: async (id) => { calls.push(['closeWorkspace', id]); }, closePane: async () => {}, refreshSubscription: async () => {},
    },
  };
  const rt = newRuntime({ kind: 'claude', hooked: true });
  applyAgentDetected(rt); applyTermStatus(rt, 'idle');
  rt.lastActivityAt = Date.now() - 40 * MIN; rt.lastHookAt = Date.now() - 40 * MIN; rt.launchedAt = Date.now() - 60 * MIN;
  const s = { sessionId: '00000001-0000-4000-8000-00000000a395', name: 'a1', cwd, kind: 'claude', origin: 'board', paneId: 'w1:p1', termWorkspaceId: 'w1', agentName: 'a1', rt, touchedAt: Date.now() - 40 * MIN };
  sessions.set(s.sessionId, s);
  const f = transcriptPathFor(root, cwd, s.sessionId); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, '{}\n');
  const readTable = async () => ({ procs: new Map([[9001, { pid: 9001, ppid: 1, ws: 50 * 1048576, name: 'powershell.exe' }], [9002, { pid: 9002, ppid: 9001, ws: 300 * 1048576, name: 'claude.exe' }]]) });
  const sl = new Sleeper(b, { timers: false, readTable, readChildren: async () => [] });
  b.sleeper = sl;
  return { b, s, sl, events, calls };
}
const exits = (calls) => calls.filter((c) => c[0] === 'sendText' && c[2] === '/exit').length;
const escs = (calls) => calls.filter((c) => c[0] === 'paneKeys' && /esc/.test(c[2])).length;

test('P395 불변식: 예약이 걸린 쉬는 세션에 판은 /exit도 Esc도 보내지 않는다(Esc는 걸린 깨우기를 지운다). 예약이 지나면 지금처럼 잠든다', async () => {
  const { s, sl, calls } = fakeBoard();
  const now = Date.now();
  applyHook(s.rt, wake(now, 300), now - 40 * MIN + 1); // 40분 전 턴에서 건 것처럼(hook 시각만 옛것)
  s.rt.sched.items[0].at = now + 300000; // 깨울 시각은 5분 뒤
  s.rt.lastHookAt = now - 40 * MIN;
  await sl.tick(); await sl.tick();
  assert.equal(exits(calls), 0, '/exit를 치지 않는다(대화에 /exit 줄이 남지 않는다)');
  assert.equal(escs(calls), 0, '빈 입력 칸에 Esc를 보내지 않는다');
  const st = sl.status().repos[0];
  assert.equal(st.why, 'scheduled'); assert.equal(st.who, 'a1');
  await assert.rejects(sl.sleep(s, { by: 'auto' }), (e) => e.code === 'sleep_scheduled' && e.key === 'sleepRefused' && e.vars.reason.key === 'sleepWhy_scheduled');
  // P398: 손으로 잠재우면 옮겨 싣는다. 판 예약이 없는(실을 수 없는) 판이면 키를 보내기 전에 거절한다(옮겨 싣기 흐름은 p398.test.mjs)
  const hand = await sl.sleepRepoHand({ session: 'a1' });
  assert.equal(hand.slept, 0); assert.equal(hand.skipped[0].reason, 'sleep_scheduled');
  assert.equal(exits(calls) + escs(calls), 0, '손으로 잠재워도 실을 수 없으면 키를 보내지 않는다');
  assert.equal(deriveState(s.rt).state, 'ready');
  // 깨우기가 지나 낡으면(Stop 없이 Esc로 지워진 경우와 같다) 지금처럼 잠든다
  s.rt.sched.items[0].at = now - SCHED_STALE_MS - 1000;
  sl.busyAt.set('', 0);
  await sl.tick();
  assert.equal(exits(calls), 1); assert.equal(deriveState(s.rt).state, 'sleeping');
  assert.equal(s.rt.sched, null, '잠들며 claude가 끝나 예약 기록을 비운다');
});

test('P395 예약 없는 세션은 지금처럼 쉰 시간 뒤 잠든다', async () => {
  const { s, sl, calls } = fakeBoard();
  sl.busyAt.set('', 0);
  await sl.tick();
  assert.equal(exits(calls), 1); assert.equal(deriveState(s.rt).state, 'sleeping');
});

// ---------- 루프: OS 절전 틈(p390 실측 2) ----------
function loopRig() {
  const clock = { t: at(2026, 11, 29, 12, 0) };
  const rows = new Map(), meta = new Map();
  const store = { loops: () => [...rows.values()].map((l) => structuredClone(l)), insertLoop: (l) => rows.set(l.loopId, structuredClone(l)), saveLoop: (l) => rows.set(l.loopId, structuredClone(l)), deleteLoop: (id) => rows.delete(id), getMeta: (k) => meta.get(k), setMeta: (k, v) => meta.set(k, v) };
  const sent = [], deliveries = new Map();
  const sess = { sessionId: 's1', name: 'w1', kind: 'claude', state: 'ready', turnEndedAt: 0 };
  const ctx = { store, now: () => clock.t, broadcast() {}, log() {}, targetsOf: () => [{ ...sess, delivery: null }], enqueue: (sid, text) => { const d = { deliveryId: 'd' + (sent.length + 1), status: 'queued' }; deliveries.set(d.deliveryId, d); sent.push({ at: clock.t, text }); return d; }, deliveryOf: (id) => deliveries.get(id) || null, cancel: (id) => { deliveries.get(id).status = 'cancelled'; }, readScreen: async () => null, thread() {} };
  return { clock, sent, deliveries, ctx, rows };
}

test('P395 루프 불변식: OS 절전 틈은 돈 시간에 넣지 않고, 깨어난 뒤 때가 된 차례를 버리지 않는다(p390 실측 2)', () => {
  const r = loopRig();
  const e = new LoopEngine(r.ctx);
  e.start({ timers: false, gapMs: 30000 }); // 타이머로 돌 때와 같은 틈 판정
  const v = e.create({ target: { kind: 'session', id: 's1', name: 'w1' }, prompt: 'p', trigger: { type: 'interval', every: '1h', immediate: false }, stop: { maxMs: '90m' } });
  for (let i = 0; i < 600; i++) { r.clock.t += 1000; e.tick(r.clock.t); } // 10분 동안 1초마다
  r.clock.t += 2 * 3600000; e.tick(r.clock.t); // 2시간 절전 뒤 깨어남
  const l = e.loops.get(v.loopId);
  assert.equal(r.sent.length, 1, '때가 된 차례(원래 13:00)를 깨어난 뒤 한 번 보낸다');
  assert.equal(l.status, 'active', '절전 시간은 돈 시간이 아니라 90분 멈춤에 닿지 않았다');
  assert.ok(l.elapsedMs < 11 * MIN, String(l.elapsedMs));
  assert.ok(l.history.some((h) => h.kind === 'suspend_gap' && h.gapMs >= 2 * 3600000));
});

test('P395 루프: 때가 된 주기 차례는 시간 멈춤 판정보다 먼저 보고, 보낸 뒤 멈춘다(보낸 전달은 취소하지 않는다)', () => {
  const r = loopRig();
  const e = new LoopEngine(r.ctx);
  e.start({ timers: false }); // 틈 판정 없음(시계를 크게 건너뛴다)
  const v = e.create({ target: { kind: 'session', id: 's1', name: 'w1' }, prompt: 'p', trigger: { type: 'interval', every: '1h', immediate: false }, stop: { maxMs: '90m' } });
  r.clock.t += 10 * MIN; e.tick(r.clock.t);
  r.clock.t += 2 * 3600000; e.tick(r.clock.t); // 깨어난 tick: 돈 시간 130분(멈춤 90분 넘음) + 때가 된 차례
  const l = e.loops.get(v.loopId);
  assert.equal(r.sent.length, 1, '멈추기 전에 때가 된 차례를 보냈다');
  assert.deepEqual([l.status, l.stopReason], ['done', 'max_time']);
  assert.equal(r.deliveries.get('d1').status, 'queued', '방금 보낸 차례는 취소하지 않는다');
  // 때가 되지 않은 tick에서 시간이 다 되면 지금처럼 보내지 않고 멈춘다
  const r2 = loopRig(); const e2 = new LoopEngine(r2.ctx); e2.start({ timers: false });
  const v2 = e2.create({ target: { kind: 'session', id: 's1', name: 'w1' }, prompt: 'p', trigger: { type: 'interval', every: '1h', immediate: false }, stop: { maxMs: '30m' } });
  r2.clock.t += 31 * MIN; e2.tick(r2.clock.t);
  assert.deepEqual([r2.sent.length, e2.loops.get(v2.loopId).stopReason], [0, 'max_time']);
});

// ---------- 다른 하네스의 뒤 셸(P246 harnessWork) ----------
test('P395 Codex: 명령 도우미(codex-command-runner) 아래 셸은 뜬 직후(첫 지시)에 띄운 뒤 터미널이라도 센다. 뜰 때 함께 뜬 MCP 셸은 그대로 뺀다', () => {
  const t = 1_000_000;
  // 개발용 판 실측(Codex 0.171) 나무를 일반화: 셸 → node(codex 실행 껍데기) → codex.exe → codex-command-runner → powershell → ping
  const procs = new Map([
    [10, { pid: 10, ppid: 1, name: 'cmd.exe', created: t - 500 }],
    [11, { pid: 11, ppid: 10, name: 'node.exe', created: t }],
    [12, { pid: 12, ppid: 11, name: 'codex.exe', created: t + 50 }],
    [13, { pid: 13, ppid: 12, name: 'cmd.exe', created: t + 900 }], // 뜰 때의 MCP 서버(cmd /c npx)
    [14, { pid: 14, ppid: 13, name: 'node.exe', created: t + 950 }],
    [15, { pid: 15, ppid: 12, name: 'codex-command-runner-0.171.0.exe', created: t + 18_600 }],
    [16, { pid: 16, ppid: 15, name: 'powershell.exe', created: t + 18_630 }],
    [17, { pid: 17, ppid: 16, name: 'PING.EXE', created: t + 18_800 }],
  ]);
  assert.equal(harnessWork(procs, 11, { harness: true }), 1, '뒤 터미널 하나');
  procs.delete(16); procs.delete(17);
  assert.equal(harnessWork(procs, 11, { harness: true }), 0, '명령이 끝나면 0(MCP 셸은 세지 않는다)');
  // 도우미 없이 뜬 직후의 셸은 지금처럼 빼고, 30초 뒤의 셸은 센다
  procs.set(20, { pid: 20, ppid: 12, name: 'powershell.exe', created: t + 5_000 });
  assert.equal(harnessWork(procs, 11, { harness: true }), 0);
  procs.set(21, { pid: 21, ppid: 12, name: 'bash.exe', created: t + HARNESS_SETTLE_MS + 1 });
  assert.equal(harnessWork(procs, 11, { harness: true }), 1);
});

// ---------- AGY: 화면의 작업 줄(타이머·cron·데몬) ----------
test('P395 AGY: 화면 아래 줄의 작업 수와 타이머·cron 줄을 읽는다(실측 화면을 일반화)', () => {
  const foot = (n) => `? for shortcuts                                       auto · Gemini Flash · medium · ${n} task(s) · /tasks`;
  const timer = ['> do it', '○ Scheduling 1 timer (600s: say TIMER)', '  scheduled', '────', '  ● [12:26:02] 10m timer running', '────', foot(1)].join('\n');
  const cron = ['● Scheduling 1 cron (*/30 * * * *: say TICK)', '────', '  ● [12:27:00] cron (every 30 minutes) running', '────', foot(1)].join('\n');
  const cmd = ['● Running ping', '────', '  ● [12:28:00] ping -n 400 127.0.0.1 running', '────', foot(1)].join('\n');
  assert.deepEqual(agyTasksOf(timer), { n: 1, sched: 1 });
  assert.deepEqual(agyTasksOf(cron), { n: 1, sched: 1 });
  assert.deepEqual(agyTasksOf(cmd), { n: 1, sched: 0 }, '뒤 명령은 예약이 아니다(background)');
  assert.deepEqual(agyTasksOf(['> hi', '  hello', '────', '? for shortcuts   auto · Gemini Flash · medium'].join('\n')), { n: 0, sched: 0 });
  assert.equal(agyTasksOf('loading…'), null, '아래 줄이 없으면 모른다');
});

test('P395 AGY: 데몬 cron이 보이는 쉬는 AGY 세션은 scheduled로 막고, 뒤 명령만 보이면 background. 이번 실행 전에 잰 값은 버린다', () => {
  const b = { sessions: new Map(), store: { saveRuntime() {}, addEvent() {} }, cfg: {}, log() {}, hooked: () => false, features: null };
  const sl = new Sleeper(b, { timers: false });
  const now = Date.now();
  const s = { sessionId: 'g', name: 'g3', kind: 'agy', paneId: 'w:p', rt: { sleep: null, launchedAt: now - 60000 } };
  sl.screenWork.set('g', { at: now - 1000, n: 1, sched: 1 });
  assert.equal(sl.schedOn(s), true);
  assert.equal(sl.bgAny(s), null, '예약은 뒤 일로 세지 않는다');
  sl.screenWork.set('g', { at: now - 1000, n: 2, sched: 1 });
  assert.deepEqual(sl.bgAny(s), { n: 1, via: 'process' });
  sl.screenWork.set('g', { at: now - 120000, n: 1, sched: 1 });
  assert.equal(sl.schedOn(s), false, '깨우기 전(이번 실행 전)에 잰 값은 버린다');
  assert.equal(sl.schedOn({ ...s, kind: 'codex' }), false, 'Codex는 판이 읽을 예약이 없다');
});
