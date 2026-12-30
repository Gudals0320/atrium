// P398 단위 시험(p389 설계 U3·U4, P395가 남긴 빈틈 둘): Claude Code 자체 예약의 옮겨 싣기·재시작 뒤 다시 걸기, AGY 바로 넣기, dsh 초기 뒤 job.
// - 옮겨 싣기: /exit 확인 창 줄 읽기·맞추기(불변식: 창의 scheduled task 줄 ⊆ 옮겨 실은 것일 때만 1번, 아니면 Esc로 막음), 판 예약 값(한 번·되풀이 30일 끝·/loop 표지).
// - 불변식(p389 설계 8절): (1) 실은 예약 없이 끝내지 않는다 (2) 예약이 걸린 세션의 빈 입력 칸에 Esc를 보내지 않는다 (3) 뒤 셸·Monitor·뒤 하위 에이전트가 있으면 잠재우지 않는다 (4) 1번은 줄이 모두 실은 것일 때만.
// - 재시작 뒤: 판이 끄라고 하지 않은 끝(released·relaunch)만 ScheduleWakeup을 다시 건다. CronCreate는 걸지 않고 다음 Stop 목록으로 맞춘다.
// - AGY: 작업만 돌 때(아래 줄 "? for shortcuts", 입력 칸 빔)만 바로 넣는다. 턴이 돌면("esc to cancel", 돌개 줄) 넣지 않는다(AGY 1.5.20 실측 화면을 일반화).
// - dsh: 기록의 job/registered·job/settled로 뜬 뒤 30초 안에 띄운 job도 센다. 이번 실행 전에 시작한 job은 세지 않는다.
// 화면·hook 글은 p389·p398 실측 꼴을 일반화해 새로 썼다(실제 대화 없음). claude·터미널 없이 돈다(가짜 어댑터, 진짜 판 예약 엔진과 저장소).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { EventEmitter } from 'node:events';
import { Store } from '../src/store.mjs';
import { ScheduleEngine } from '../src/schedules.mjs';
import { parseExitTasks, carryMatch, carrySpec, carryKey, cronEvery, isLoopSentinel, rearmPlan, rearmCheck, schedList, SCHED_STALE_MS } from '../src/cc-sched.mjs';
import { rearmAfterLaunch, rearmOnStop } from '../src/cc-carry.mjs';
import { sessionActivity, Sleeper, agyIdleOf, backgroundOf } from '../src/sleep.mjs';
import { newRuntime, deriveState, applyTermStatus, applyAgentDetected, applyAgentReleased, applyHook } from '../src/state.mjs';
import { transcriptPathFor } from '../src/launch.mjs';
import { dshJobsOf } from '../src/dsh.mjs';
import { DeliveryQueue, blockReason } from '../src/delivery.mjs';

const MIN = 60000;
const wake = (now, sec, prompt = 'reply WOKE') => ({ hook_event_name: 'PostToolUse', tool_name: 'ScheduleWakeup', tool_input: { delaySeconds: sec, reason: 'p398 test', prompt, noop: false }, tool_response: { scheduledFor: now + sec * 1000, clampedDelaySeconds: sec, wasClamped: false } });
const cronCreate = (id, cron, recurring, prompt, next) => ({ hook_event_name: 'PostToolUse', tool_name: 'CronCreate', tool_input: { cron, prompt, recurring }, tool_response: { id, humanSchedule: cron, recurring, durable: false, nextFireAt: next, ...(recurring ? { maxAgeMs: 30 * 86400000 } : {}) } });
const stop = (crons, bg = []) => ({ hook_event_name: 'Stop', last_assistant_message: 'ok', background_tasks: bg, session_crons: crons });
const dialog = (rows) => ['', '  Background work is running', '  The following will stop when you exit:', '', ...rows.map((r) => '  ' + r), '', '  ❯ 1. Exit and stop tasks', '    2. Stay', '', '  Enter to confirm · Esc to cancel'].join('\n');

test('P398 확인 창 읽기: 예약 줄(언제·글·되풀이), 다른 종류 줄, 모르는 줄, 1번 선택', () => {
  const p = parseExitTasks(dialog(['scheduled task · runs once in 7m · say CRONFIRED', 'scheduled task · every 20 minutes · say TICK', 'scheduled task · wakes in 20m · say · DIALOG']));
  assert.deepEqual(p.tasks.map((t) => [t.when, t.text, t.recurring]), [['runs once in 7m', 'say CRONFIRED', false], ['every 20 minutes', 'say TICK', true], ['wakes in 20m', 'say · DIALOG', false]]);
  assert.equal(p.one, true); assert.deepEqual(p.other, []);
  const m = parseExitTasks(dialog(['scheduled task · wakes in 20m · x', 'shell · ping -n 900 localhost', '+2 more']));
  assert.deepEqual(m.tasks.map((t) => t.type), ['scheduled task', 'shell']); assert.deepEqual(m.other, ['+2 more']);
  assert.equal(parseExitTasks('❯ hello'), null, '창이 아니면 null');
  assert.equal(parseExitTasks(dialog(['scheduled task · wakes in 20m · x']).replace('❯ 1.', '  1.').replace('    2. Stay', '  ❯ 2. Stay')).one, false, '커서가 1번에 없으면 고르지 않는다');
  assert.equal(parseExitTasks(dialog(['│ scheduled task · wakes in 20m · x │'])).tasks[0].text, 'x', '상자 테두리');
});

test('P398 불변식 1·4: 창의 줄이 모두 판이 아는 예약과 맞을 때만 옮겨 싣는다(다른 줄·모르는 줄·맞지 않는 글·1번 없음은 막음)', () => {
  const now = Date.now();
  const rt = newRuntime({ kind: 'claude', hooked: true });
  applyHook(rt, wake(now, 1500, 'reply with exactly WOKE-C2 and nothing else, this is a long prompt that the dialog cuts'), now);
  applyHook(rt, cronCreate('c9', '*/15 * * * *', true, 'say TICK', now + 15 * MIN), now);
  const items = schedList(rt, now);
  const ok = carryMatch(items, parseExitTasks(dialog(['scheduled task · wakes in 25m · reply with exactly WOKE-C2 and nothing else, this is a long…', 'scheduled task · every 15 minutes · say TICK'])));
  assert.equal(ok.ok, true); assert.deepEqual(ok.matched.map((x) => x.item.kind), ['wakeup', 'cron']);
  assert.equal(carryMatch(items, parseExitTasks(dialog(['scheduled task · wakes in 25m · reply with exactly WOKE-C2', 'shell · ping -n 900 localhost']))).why, 'background', '뒤 셸 섞임');
  assert.equal(carryMatch(items, parseExitTasks(dialog(['scheduled task · wakes in 25m · reply with exactly WOKE-C2', 'monitor · tail log']))).why, 'background', 'Monitor 섞임');
  assert.equal(carryMatch(items, parseExitTasks(dialog(['scheduled task · wakes in 25m · something else']))).why, 'unmatched', '판이 모르는 예약');
  assert.equal(carryMatch(items, parseExitTasks(dialog(['scheduled task · every 25m · reply with exactly WOKE-C2']))).why, 'unmatched', '되풀이 여부가 다르면 다른 예약');
  assert.equal(carryMatch(items, parseExitTasks(dialog(['scheduled task · wakes in 25m · reply with exactly WOKE-C2', 'scheduled task · wakes in 25m · reply with exactly WOKE-C2']))).why, 'unmatched', '한 예약에 두 줄은 맞추지 않는다');
  assert.equal(carryMatch(items, parseExitTasks(dialog(['scheduled task · wakes in 25m · reply with exactly WOKE-C2', 'scheduled task …']))).why, 'unknown_line');
  assert.equal(carryMatch(items, null).why, 'no_dialog');
  const one = carryMatch(items, parseExitTasks(dialog(['scheduled task · every 15 minutes · say TICK'])));
  assert.equal(one.ok, true); assert.deepEqual(one.matched.map((x) => x.item.kind), ['cron'], '판이 알지만 창에 없는 예약(그새 지워짐)은 맞춘 것에 들지 않는다');
});

test('P398 판 예약 값: 한 번은 그 시각, 되풀이는 cron과 원래 30일 끝, /loop 표지는 /loop을 그대로, 열쇠는 PostToolUse·Stop 목록에서 같다', () => {
  const now = Date.now();
  const rt = newRuntime({ kind: 'claude', hooked: true });
  applyHook(rt, wake(now, 1500, 'reply WOKE'), now);
  const k1 = carryKey('s1', schedList(rt, now)[0]);
  applyHook(rt, stop([{ id: 'w7', schedule: '0 0 * * *', recurring: false, prompt: 'reply WOKE' }]), now + 1000);
  assert.equal(carryKey('s1', schedList(rt, now + 1000)[0]), k1, 'Stop 목록이 id를 붙여도 열쇠는 그대로');
  const w = carrySpec('s1', schedList(rt, now)[0], now);
  assert.equal(w.dueAt, now + 1500000); assert.equal(w.recurring, false); assert.equal(w.text, 'reply WOKE'); assert.equal(w.origin.tool, 'ScheduleWakeup');
  const seen = now - 10 * 86400000;
  const c = carrySpec('s1', { kind: 'cron', ccId: 'c1', prompt: 'say TICK', cron: '*/20 * * * *', recurring: true, maxAgeMs: 30 * 86400000, seenAt: seen, nextAt: now + 5 * MIN }, now);
  assert.equal(c.cron, '*/20 * * * *'); assert.equal(c.recurring, true); assert.equal(c.maxAgeMs, 20 * 86400000, 'Claude Code가 건 때부터 30일');
  assert.equal(c.dedupeKey, 'cc:s1:cron:c1');
  assert.ok(isLoopSentinel('<<autonomous-loop-dynamic>>')); assert.ok(!isLoopSentinel('say <<x>> now'));
  const d = carrySpec('s1', { kind: 'wakeup', prompt: '<<autonomous-loop-dynamic>>', at: now + 30 * MIN, nextAt: now + 30 * MIN }, now);
  assert.deepEqual([d.text, d.raw, d.recurring, d.dueAt], ['/loop', true, false, now + 30 * MIN]);
  const f = carrySpec('s1', { kind: 'cron', ccId: 'c2', prompt: '<<autonomous-loop>>', cron: '*/20 * * * *', recurring: true, seenAt: now, nextAt: now + 12 * MIN }, now);
  assert.deepEqual([f.text, f.raw, f.recurring, f.dueAt], ['/loop 20m', true, false, now + 12 * MIN], '고정 간격 /loop은 다음 차례에 한 번 다시 건다');
  assert.equal(cronEvery('0 */2 * * *'), '2h'); assert.equal(cronEvery('30 9 * * 1'), null);
});

test('P398 재시작 뒤: 판이 끄라고 하지 않은 끝만 ScheduleWakeup을 다시 걸고, CronCreate는 다음 Stop 목록으로 맞춘다', () => {
  const now = Date.now();
  const mk = (why, extra = {}) => ({ schedLast: { at: now, why, items: [{ kind: 'wakeup', ccId: 'w1', prompt: 'reply WOKE', at: now + 20 * MIN, recurring: false, seenAt: now }, { kind: 'cron', ccId: 'c1', prompt: 'say TICK', cron: '*/20 * * * *', recurring: true, maxAgeMs: 30 * 86400000, seenAt: now }, { kind: 'wakeup', prompt: 'old', at: now - SCHED_STALE_MS - 1000, recurring: false }], ...extra } });
  const p = rearmPlan(mk('released'), now + MIN);
  assert.deepEqual(p.wakeups.map((x) => x.prompt), ['reply WOKE'], '끝날 때 이미 지난 깨우기는 뺀다');
  assert.deepEqual(p.crons.map((x) => x.ccId), ['c1']);
  assert.ok(rearmPlan(mk('relaunch'), now));
  assert.ok(rearmPlan(mk('session_end:other'), now));
  for (const why of ['carried', 'released_requested', 'session_end:prompt_input_exit', 'session_end:other:requested', 'session_end:logout']) assert.equal(rearmPlan(mk(why), now), null, why);
  assert.equal(rearmPlan({ schedLast: { ...mk('released').schedLast, rearmedAt: now } }, now), null, '한 번만');
  const r = rearmCheck({ wakeups: [{ id: 3, prompt: 'reply WOKE' }], crons: p.crons }, [{ id: 'zz', schedule: '1 1 * * *', recurring: false, prompt: 'reply WOKE' }]);
  assert.deepEqual(r.revived.map((x) => x.id), [3], 'Claude Code가 되살린 깨우기 → 판 예약을 지운다(두 번 깨우지 않는다)');
  assert.deepEqual(r.lost.map((x) => x.ccId), ['c1'], '되살아나지 않은 cron → 싣는다');
  assert.deepEqual(rearmCheck({ wakeups: [], crons: p.crons }, [{ id: 'c1', schedule: '*/20 * * * *', recurring: true, prompt: 'say TICK' }]).lost, []);
  assert.equal(rearmCheck({ wakeups: [], crons: [] }, undefined), null, '목록이 없는 Stop은 기다린다');
});

test('P398 끝난 까닭: 판이 끈 끝은 requested가 붙고, 판이 꺼진 동안 패널째 잃고 다시 띄운 claude의 옛 예약은 relaunch로 끝난다', () => {
  const now = Date.now();
  const a = newRuntime({ kind: 'claude', hooked: true }); applyAgentDetected(a, now); a.launchedAt = now - 10 * MIN;
  applyHook(a, wake(now, 1500), now); applyAgentReleased(a, now + 1);
  assert.equal(a.schedLast.why, 'released');
  const b = newRuntime({ kind: 'claude', hooked: true }); applyAgentDetected(b, now); applyHook(b, wake(now, 1500), now);
  b.exitRequested = true; applyAgentReleased(b, now + 1);
  assert.equal(b.schedLast.why, 'released_requested');
  const c = newRuntime({ kind: 'claude', hooked: true }); applyAgentDetected(c, now); applyHook(c, wake(now, 1500), now);
  c.boardExit = { by: 'sleep', at: now }; applyHook(c, { hook_event_name: 'SessionEnd', reason: 'prompt_input_exit' }, now + 1);
  assert.equal(c.schedLast.why, 'session_end:prompt_input_exit:requested');
  const d = newRuntime({ kind: 'claude', hooked: true }); applyAgentDetected(d, now); d.launchedAt = now - MIN; applyHook(d, wake(now, 1500), now);
  applyAgentDetected(d, now + 2000); assert.ok(d.sched, '백엔드만 다시 켬(살아 있는 claude): 예약 그대로');
  d.launchedAt = now + 5000; applyAgentDetected(d, now + 6000);
  assert.equal(d.sched, null); assert.equal(d.schedLast.why, 'relaunch');
});

test('P398 판정: 손으로 잠재우면 옮겨 실을 Claude Code 예약은 막지 않고, 뒤 일은 그대로 막는다(불변식 3)', () => {
  const x = { kind: 'claude', state: 'ready', sched: true, schedCarry: true };
  assert.equal(sessionActivity(x, { mode: 'hand' }), null);
  assert.equal(sessionActivity({ ...x, bg: true }, { mode: 'hand' }), 'background');
  assert.equal(sessionActivity({ ...x, inner: true }, { mode: 'hand' }), 'inner_work');
  assert.equal(sessionActivity({ ...x, schedCarry: false }, { mode: 'hand' }), 'scheduled', 'AGY 예약');
  assert.equal(sessionActivity({ ...x, sched: false }), null, '문턱 밖: 저절로도 막지 않는다(잠재울 때 옮겨 싣는다)');
});

// ---------- 가짜 판 + 진짜 판 예약 엔진 ----------
const PROMPT = ['● ok', '', '────────', '❯ ', '────────', '  ⏸ manual mode on'].join('\n');
function fakeBoard({ dlg = null, exitOnDialogEnter = true } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-p398-')), cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-p398-'));
  const events = [], calls = [], sessions = new Map();
  const store = { saveRuntime: () => {}, updateSession: () => {}, addEvent: (sid, kind, data) => events.push({ sid, kind, data }) };
  const queue = new EventEmitter(); queue.pending = () => 0; queue.cancelSession = () => {};
  const db = new Store(path.join(root, 'board.db'));
  const sent = [];
  const engine = new ScheduleEngine({
    store: db, now: () => Date.now(), log() {}, broadcast() {},
    targetOf: (id) => { const s = sessions.get(id); return s ? { exists: true, kind: 'claude', name: s.name, sleeping: !!s.rt.sleep } : null; },
    enqueue: (sid, text, o) => { const d = { deliveryId: 'd' + (sent.length + 1), status: 'queued' }; sent.push({ sid, text, ...o }); return d; },
    wake() {}, notify() {}, thread() {}, link() {}, canRun: () => true,
  });
  engine.start({ timers: false });
  let screen = PROMPT, pendingExit = false;
  const sess = () => [...sessions.values()][0];
  const release = () => setTimeout(() => { const s = sess(); applyHook(s.rt, { hook_event_name: 'SessionEnd', reason: 'prompt_input_exit' }); applyAgentReleased(s.rt); }, 30);
  const b = {
    cfg: { claudeProjects: root, killWaitMs: 900 }, sessions, store, queue, killing: new Set(), log: () => {},
    hooked: (s) => s.rt.hooked !== false, relay: { stats: () => [], detach: () => {} },
    features: { settings: { get: () => ({ sleepAfterMin: 30, sessionSleepAfterMin: 0 }) }, schedules: { engine } },
    requireTerminal: () => {}, resolve: (ref) => sessions.get(ref) || [...sessions.values()].find((s) => s.name === ref),
    broadcastSession: () => {},
    adapter: {
      connected: true,
      processInfo: async () => ({ shell_pid: 9001, foreground_processes: [{ pid: 9002, name: 'claude.exe' }] }),
      readScreen: async () => screen,
      sendText: async (pane, t) => { calls.push(['sendText', pane, t]); if (t === '/exit') pendingExit = true; },
      paneKeys: async (pane, k) => {
        calls.push(['paneKeys', pane, k.join('+')]);
        if (k[0] === 'enter' && pendingExit) { pendingExit = false; if (dlg) screen = dlg; else release(); }
        else if (k[0] === 'enter' && screen === dlg && exitOnDialogEnter) release();
        else if (k[0] === 'esc' && screen === dlg) screen = PROMPT;
      },
      workspacePanes: async () => [], closeWorkspace: async (id) => { calls.push(['closeWorkspace', id]); }, closePane: async () => {}, refreshSubscription: async () => {},
    },
  };
  const rt = newRuntime({ kind: 'claude', hooked: true });
  applyAgentDetected(rt); applyTermStatus(rt, 'idle');
  rt.lastActivityAt = Date.now() - 40 * MIN; rt.lastHookAt = Date.now() - 40 * MIN; rt.launchedAt = Date.now() - 60 * MIN;
  const s = { sessionId: '00000001-0000-4000-8000-00000000a398', name: 'c2', cwd, kind: 'claude', origin: 'board', paneId: 'w1:p1', termWorkspaceId: 'w1', agentName: 'c2', rt, touchedAt: Date.now() - 40 * MIN };
  sessions.set(s.sessionId, s);
  const f = transcriptPathFor(root, cwd, s.sessionId); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, '{}\n');
  const readTable = async () => ({ procs: new Map([[9001, { pid: 9001, ppid: 1, ws: 50 * 1048576, name: 'powershell.exe' }], [9002, { pid: 9002, ppid: 9001, ws: 300 * 1048576, name: 'claude.exe' }]]) });
  const sl = new Sleeper(b, { timers: false, readTable, readChildren: async () => [] });
  b.sleeper = sl;
  return { b, s, sl, events, calls, engine, active: () => engine.list(), sent, close: () => { engine.stop(); db.close(); } };
}
const exits = (calls) => calls.filter((c) => c[0] === 'sendText' && c[2] === '/exit').length;
const keys = (calls, k) => calls.filter((c) => c[0] === 'paneKeys' && c[2] === k).length;
// 40분 전 턴에서 건 것처럼(hook 시각만 옛것). 깨울 시각은 지금부터 sec 뒤
function arm(s, sec, prompt = 'reply WOKE-C2') { const now = Date.now(); applyHook(s.rt, wake(now, sec, prompt), now - 40 * MIN + 1); s.rt.sched.items[0].at = now + sec * 1000; s.rt.lastHookAt = now - 40 * MIN; }

test('P398 옮겨 싣기: 먼 깨우기(25분) → /exit → 창의 줄과 맞춤 → 판 예약 1개 → 1번으로 끝냄. 빈 입력 칸 Esc 없음(불변식 2)', async () => {
  const x = fakeBoard({ dlg: dialog(['scheduled task · wakes in 25m · reply WOKE-C2']) });
  try {
    const t0 = Date.now(); // 시각 비교는 tick 앞뒤로 묶는다(부하로 tick이 몇 초 걸려도 흔들리지 않게)
    arm(x.s, 1500);
    await x.sl.tick();
    const t1 = Date.now();
    assert.equal(deriveState(x.s.rt).state, 'sleeping');
    assert.equal(exits(x.calls), 1); assert.equal(keys(x.calls, 'esc'), 0, 'Esc를 보내지 않는다');
    assert.equal(keys(x.calls, 'enter'), 2, '/exit의 Enter와 1번의 Enter');
    const a = x.active();
    assert.equal(a.length, 1); assert.equal(a[0].source, 'carried'); assert.equal(a[0].origin.tool, 'ScheduleWakeup');
    assert.ok(a[0].dueAt >= t0 + 1500000 - 5000 && a[0].dueAt <= t1 + 1500000 + 5000, `dueAt ${a[0].dueAt - t0}ms after arm`);
    assert.deepEqual(x.s.rt.sleep.carried, [a[0].id]);
    assert.equal(x.s.rt.schedLast.why, 'carried', '다시 뜰 때 두 번 걸지 않게');
    assert.ok(x.events.some((e) => e.kind === 'sched_carried' && e.data.n === 1));
    x.engine.tick(a[0].dueAt + 1000);
    assert.match(x.sent[0].text, /^\[Atrium\] 예약 #\d+\(잠들기 전 ScheduleWakeup, .*\): reply WOKE-C2$/, '그 시각에 머리 붙인 같은 글');
  } finally { x.close(); }
});

test('P398 옮겨 싣기: 창에 뒤 셸 줄이 섞이거나 맞지 않는 줄이 있으면 실은 것을 지우고 Esc로 막는다(1번을 고르지 않음)', async () => {
  for (const [rows, why] of [[['scheduled task · wakes in 25m · reply WOKE-C2', 'shell · ping -n 900 localhost'], 'background'], [['scheduled task · wakes in 25m · something else'], 'scheduled']]) {
    const x = fakeBoard({ dlg: dialog(rows) });
    try {
      arm(x.s, 1500);
      await x.sl.tick();
      assert.equal(deriveState(x.s.rt).state, 'ready', why);
      assert.equal(keys(x.calls, 'enter'), 1, '/exit의 Enter뿐(1번을 고르지 않는다)');
      assert.equal(keys(x.calls, 'esc'), 1, '확인 창 안의 Esc(빈 입력 칸이 아니다)');
      assert.equal(x.active().length, 0, '실은 판 예약을 지웠다');
      assert.equal(x.sl.blocked.get(x.s.sessionId).why, why);
      assert.ok(x.s.rt.sched, '세션 안 예약은 그대로');
    } finally { x.close(); }
  }
});

test('P398 옮겨 싣기: 문턱 안(5분)은 /exit를 치지 않고, 손으로 잠재우면 옮겨 싣는다(D3). 창 없이 끝나도 실은 것을 둔다(불변식 1)', async () => {
  const x = fakeBoard({ dlg: dialog(['scheduled task · wakes in 5m · reply WOKE-C2']) });
  try {
    arm(x.s, 300);
    await x.sl.tick();
    assert.equal(exits(x.calls), 0); assert.equal(x.sl.status().repos[0].why, 'scheduled');
    const r = await x.sl.sleepRepoHand({ session: 'c2' });
    assert.equal(r.slept, 1); assert.equal(x.active().length, 1); assert.equal(keys(x.calls, 'esc'), 0);
  } finally { x.close(); }
  const y = fakeBoard({ dlg: null });
  try {
    arm(y.s, 1500);
    await y.sl.tick();
    assert.equal(deriveState(y.s.rt).state, 'sleeping');
    assert.equal(y.active().length, 1, '창이 뜨지 않고 끝났다(창 글이 바뀐 Claude Code): 실은 것을 둔다');
    assert.ok(y.events.some((e) => e.kind === 'sched_carried' && e.data.nodialog));
  } finally { y.close(); }
});

test('P398 옮겨 싣기: 되풀이 cron은 판 예약도 되풀이(30일 끝), 1번 뒤에도 끝나지 않으면 지운다, 다시 실어도 두 번 싣지 않는다(dedupeKey)', async () => {
  const x = fakeBoard({ dlg: dialog(['scheduled task · every 20 minutes · say TICK']), exitOnDialogEnter: false });
  try {
    const now = Date.now();
    applyHook(x.s.rt, cronCreate('c1', '*/20 * * * *', true, 'say TICK', now + 15 * MIN), now - 40 * MIN + 1);
    x.s.rt.sched.items[0].next = now + 15 * MIN; x.s.rt.lastHookAt = now - 40 * MIN;
    await x.sl.tick();
    assert.equal(deriveState(x.s.rt).state, 'ready'); assert.equal(x.active().length, 0);
  } finally { x.close(); }
  const y = fakeBoard({ dlg: dialog(['scheduled task · every 20 minutes · say TICK']) });
  try {
    const now = Date.now();
    applyHook(y.s.rt, cronCreate('c1', '*/20 * * * *', true, 'say TICK', now + 15 * MIN), now - 40 * MIN + 1);
    y.s.rt.sched.items[0].next = now + 15 * MIN; y.s.rt.lastHookAt = now - 40 * MIN;
    await y.sl.tick();
    const a = y.active();
    assert.equal(a.length, 1); assert.equal(a[0].cron, '*/20 * * * *');
    assert.ok(y.engine.find(a[0].id).expiresAt > now + 29 * 86400000);
    const again = y.engine.create({ target: { sessionId: y.s.sessionId, name: 'c2' }, text: 'say TICK', cron: '*/20 * * * *', recurring: true, source: 'carried', dedupeKey: carryKey(y.s.sessionId, { kind: 'cron', ccId: 'c1', recurring: true }) });
    assert.equal(again.existing, true); assert.equal(y.active().length, 1);
  } finally { y.close(); }
});

test('P398 재시작 뒤 다시 걸기: 판이 끄지 않은 끝 뒤 다시 뜨면 깨우기만 판 예약으로, 다음 Stop에서 되살아난 깨우기는 지우고 빠진 cron은 싣는다', async () => {
  const x = fakeBoard();
  try {
    const now = Date.now();
    const rt = x.s.rt;
    applyHook(rt, wake(now, 1500, 'reply WOKE-C5'), now);
    applyHook(rt, cronCreate('c1', '*/20 * * * *', true, 'say TICK', now + 15 * MIN), now);
    applyAgentReleased(rt, now + 1);
    assert.equal(rt.schedLast.why, 'released');
    applyAgentDetected(rt, now + 2);
    assert.equal(rearmAfterLaunch(x.b, x.s, now + 2), 1);
    assert.equal(x.active().length, 1); assert.equal(x.active()[0].origin.tool, 'ScheduleWakeup');
    assert.equal(rearmAfterLaunch(x.b, x.s, now + 3), null, '한 번만');
    rearmOnStop(x.b, x.s, stop([{ id: 'n1', schedule: '1 1 * * *', recurring: false, prompt: 'reply WOKE-C5' }]), now + 4);
    assert.equal(x.active().length, 1, '깨우기가 되살아났다 → 판 예약을 지움, cron이 빠졌다 → 실음');
    assert.equal(x.active()[0].cron, '*/20 * * * *');
    assert.equal(rt.schedRearm, undefined);
    rt.sched = null; rt.schedLast = { at: now, why: 'carried', items: [{ kind: 'wakeup', prompt: 'p', at: now + 20 * MIN }] };
    assert.equal(rearmAfterLaunch(x.b, x.s, now + 5), null, '판이 끈 끝(옮겨 싣기)은 다시 걸지 않는다');
  } finally { x.close(); }
});

// ---------- AGY 바로 넣기 ----------
const RULE = '─'.repeat(80);
const agy = ({ foot = '? for shortcuts', box = '>', spin = false, tasks = 1 } = {}) => ['  ▄▀▀▄        Antigravity CLI 1.5.20', RULE, '> set a timer', '○ Scheduling 1 timer (600s: say T) (ctrl+o to expand)', '  OK',
  ...(spin ? ['● Ran (ping -n 25 127.0.0.1)', '⣾  Running command... 3s'] : []), RULE, box, RULE, ...(tasks ? ['  ● [13:18:14] 10m timer running', RULE] : []),
  foot + '                                    auto · Gemini 3.8 Flash · low' + (tasks ? ' · ' + tasks + ' task(s) · /tasks' : '')].join('\n');
test('P398 AGY: 작업만 돌고 입력 칸이 비면 쉬는 것, 턴이 돌거나(esc to cancel·돌개) 입력 칸에 글이 있으면 아니다', () => {
  assert.deepEqual(agyIdleOf(agy()), { n: 1, sched: 1, idle: true, box: 'empty' });
  assert.equal(agyIdleOf(agy({ foot: 'esc to cancel', spin: true })).idle, false);
  assert.equal(agyIdleOf(agy({ spin: true })).idle, false, '돌개 줄이 보이면 턴 중');
  assert.equal(agyIdleOf(agy({ box: '> half typed' })).box, 'text');
  assert.deepEqual(agyIdleOf(agy({ tasks: 0 })), { n: 0, sched: 0, idle: true, box: 'empty' });
  assert.equal(agyIdleOf('no footer here'), null);
});
test('P398 AGY: 판의 전달은 화면이 "작업만 돎"일 때만 일하는 중에도 보내고(bgOnly), 그 글은 화면으로 확인한다', async () => {
  let scr = agy();
  const pend = new Map([['g', 1]]);
  const b = { sessions: new Map(), store: { addEvent() {} }, queue: { pending: (id) => pend.get(id) || 0, poke() {} }, adapter: { connected: true, readScreen: async () => scr }, cfg: {}, log() {} };
  const sl = new Sleeper(b, { timers: false });
  const s = { sessionId: 'g', name: 'g1', kind: 'agy', paneId: 'p', rt: { launchedAt: Date.now() - MIN, term: {} } };
  const settle = () => new Promise((r) => setTimeout(r, 10));
  assert.equal(sl.agyIdleNow(s), false, '처음에는 화면을 읽으러 간다');
  await settle();
  assert.equal(sl.agyIdleNow(s), true);
  const v = { state: 'working', agentPresent: true, termConnected: true, closed: false, kind: 'agy', bgOnly: true };
  assert.equal(blockReason(v, Date.now(), { inputQuietMs: 3000 }), null);
  assert.equal(blockReason({ ...v, bgOnly: false }, Date.now(), { inputQuietMs: 3000 }), 'working');
  scr = agy({ foot: 'esc to cancel', spin: true }); sl.agyLook.get('g').at -= 10000;
  assert.equal(sl.agyIdleNow(s), false, '낡은 화면으로는 넣지 않는다');
  await settle();
  assert.equal(sl.agyIdleNow(s), false, '턴이 돌면 넣지 않는다');
  pend.set('g', 0); sl.agyLook.get('g').at -= 10000; scr = agy();
  assert.equal(sl.agyIdleNow(s), false); await settle();
  assert.equal(sl.agyIdleNow(s), false, '보낼 글이 없으면 화면을 읽지 않는다');
  const q = Object.create(DeliveryQueue.prototype);
  q.inspect = () => {}; q.view = () => ({ kind: 'agy' });
  assert.equal(q._screenConfirms({ bgOnly: true }), true); assert.equal(q._screenConfirms({ bgOnly: false }), false);
});

// 2026-12-24 실측(AGY 1.6.4, app/test/e2e/agy-wait-live.mjs): AGY가 invoke_subagent를 띄우고 턴을 끝내면 아래 줄은 쉬는 꼴("? for shortcuts")이지만
//   서브에이전트는 "N task(s)"에 들지 않고 OSC는 working으로 남는다. 그래서 멈춤으로 알리지 않는다. 화면만으로 정할 때(원격, 기록을 읽지 못함)는 대기열 글도 결과를 받아 턴이 끝난 뒤에 들어간다. 이 PC의 AGY는 기록의 턴 끝으로 바로 넣는다(agy-deliver.test.mjs)
test('AGY 서브에이전트를 기다리는 화면: 작업만 도는 것으로 보지 않아 대기열 글이 기다림에 끼어들지 않는다', async () => {
  const scr = ['● Spawned 1 subagent (ctrl+o to expand)', '', '  WAITING', RULE, '> Auto mode: edits & safe commands auto-approved (shift+tab to cycle)', RULE,
    '  ● Agent(self: Ping and Line Counter) · Gemini Hydrogen  Waiting for 1 background task · 16s', RULE, '? for shortcuts                                    auto · Gemini Hydrogen · low'].join('\n');
  assert.deepEqual(agyIdleOf(scr), { n: 0, sched: 0, idle: true, box: 'empty' });
  const b = { sessions: new Map(), store: { addEvent() {} }, queue: { pending: () => 1, poke() {} }, adapter: { connected: true, readScreen: async () => scr }, cfg: {}, log() {} };
  const sl = new Sleeper(b, { timers: false });
  const s = { sessionId: 'g', name: 'g1', kind: 'agy', paneId: 'p', rt: { launchedAt: Date.now() - MIN, term: {} } };
  await sl.lookAgy(s);
  assert.ok(sl.agyLook.get('g'), '화면을 읽었다');
  assert.equal(sl.agyIdleNow(s), false);
});

// ---------- dsh 초기 뒤 job ----------
test('P398 dsh: 기록의 job/registered − job/settled, 이번 실행 전에 시작한 job은 세지 않는다', () => {
  const ev = (type, id, t) => ({ type, time: t, data: { jobId: id, startedAt: t } });
  assert.equal(dshJobsOf([ev('job/registered', 'a', 100), ev('job/registered', 'b', 200), ev('job/settled', 'a', 100)], 0), 1);
  assert.equal(dshJobsOf([ev('job/registered', 'old', 50)], 60), 0, '옛 실행의 끝나지 않은 job');
  assert.equal(dshJobsOf([{ type: 'turn/start' }, null], 0), 0);
});
test('P398 dsh: 뜬 뒤 30초 안에 띄운 job(프로세스 나무로는 못 셈)을 기록으로 세어 background로 막는다', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-p398-dsh-'));
  const prev = process.env.ATRIUM_DSH_HOME; process.env.ATRIUM_DSH_HOME = home;
  try {
    const id = '93903c29-6521-49ea-9980-c9421c7460bf', launched = Date.now() - 20000;
    const dir = path.join(home, 'sessions', '--C-Workspace-mtask-p398-d--', id); fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'session.v4.jsonl.zstd');
    const frame = (o) => zlib.zstdCompressSync(Buffer.from(JSON.stringify(o) + '\n'));
    const head = { type: 'session', version: 4, id, cwd: 'C:\\Workspace\\mtask-p398-d', createdAt: launched, delegationDepth: 0 };
    const job = { type: 'job/registered', seq: 20, time: launched + 14000, data: { jobId: 'pwsh-1', owner: id, kind: 'pwsh', label: 'ping -n 150 127.0.0.1', startedAt: launched + 14000 } };
    fs.writeFileSync(file, Buffer.concat([frame(head), frame(job)]));
    const procs = new Map([[1, { pid: 1, ppid: 0, name: 'cmd.exe', created: launched - 100 }], [2, { pid: 2, ppid: 1, name: 'node.exe', created: launched }], [3, { pid: 3, ppid: 2, name: 'node.exe', created: launched + 500 }], [4, { pid: 4, ppid: 3, name: 'pwsh.exe', created: launched + 14000 }]]);
    const b = { sessions: new Map(), store: { addEvent() {} }, queue: { pending: () => 0 }, adapter: { connected: true, processInfo: async () => ({ shell_pid: 1, foreground_processes: [{ pid: 2, name: 'node.exe' }] }) }, cfg: {}, log() {} };
    const sl = new Sleeper(b, { timers: false, readTable: async () => ({ procs }) });
    const s = { sessionId: 'd', name: 'd1', kind: 'dsh', paneId: 'p', harnessPlan: { harnessSessionId: id }, rt: { launchedAt: launched, term: {} } };
    await sl.scanBackground([s]);
    assert.equal(sl.bgScan.get('d').n, 0, '프로세스 나무로는 30초 안의 job을 세지 못한다(옛 한계)');
    assert.deepEqual(backgroundOf(null, sl.scanOf(s)), { n: 1, via: 'process' }, '기록으로 센다');
    fs.appendFileSync(file, frame({ type: 'job/settled', time: Date.now(), data: { jobId: 'pwsh-1', startedAt: launched + 14000 } }));
    await sl.scanBackground([s]);
    assert.equal(backgroundOf(null, sl.scanOf(s)), null, '끝나면 풀린다');
  } finally { if (prev === undefined) delete process.env.ATRIUM_DSH_HOME; else process.env.ATRIUM_DSH_HOME = prev; }
});
