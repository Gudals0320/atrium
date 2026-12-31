// 감사 P1 #6, #11, #12, #13, #14 회귀 시험(read-view.mjs, sleep.mjs)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { Sleeper, terminalReportsOnly } from '../src/sleep.mjs';
import { ReadView } from '../src/read-view.mjs';
import { newRuntime, applyTermStatus, applyAgentDetected, applyAgentReleased } from '../src/state.mjs';
import { transcriptPathFor } from '../src/launch.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'atrium-audit-rs-'));
const ID = (n) => `${String(n).padStart(8, '0')}-0000-4000-8000-00000000a0d1`;
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const MIN = 60000;

// ---------- P1 #6: terminalReportsOnly ----------
test('P1 #6 terminalReportsOnly: DECRPM·DSR·확장 CPR·Kitty 조회·XTWINOPS 답을 터미널 보고로 본다', () => {
  const reports = [
    '\x1b[?2026;2$y',
    '\x1b[20;2$y',
    '\x1b[0n',
    '\x1b[?0n',
    '\x1b[1;1R',
    '\x1b[?1;1;1R',
    '\x1b[?0u',
    '\x1b[?1u',
    '\x1b[8;24;80t',
    '\x1b[4;600;800t',
    '\x1b[6;16;8t',
    '\x1b[?2026;2$y\x1b[0n\x1b[?1;1;1R\x1b[?1u\x1b[8;24;80t\x1b[I',
  ];
  for (const r of reports) assert.equal(terminalReportsOnly(r), true, JSON.stringify(r));

  const human = [
    '',
    'a',
    'a\x1b[?2026;2$y',
    '\x1b[?0u' + 'x',
    '\x1b[A',
    '\x1b[B',
    '\x1b[1;5C',
    '\r',
    '\n',
    '\x7f',
    '\x03',
    '\x1b[97u',
  ];
  for (const h of human) assert.equal(terminalReportsOnly(h), false, JSON.stringify(h));
});

// ---------- P1 #11: ReadView.tail / older / back ----------
test('P1 #11 ReadView.tail·older·back: 0바이트·줄바꿈 없는 미완성 Claude .jsonl에서 예외 없이 빈 결과를 돌려준다', async () => {
  const dir = tmp();
  const cases = [
    ['empty.jsonl', ''],
    ['incomplete.jsonl', '{"type":"user","uuid":"u1","message":{"role":"user","content":"hi"}}'],
  ];
  for (const [name, content] of cases) {
    const file = path.join(dir, name);
    fs.writeFileSync(file, content, 'utf8');
    const b = {
      cfg: {},
      sessions: new Map(),
      store: { deliveriesBefore: () => [], deliveriesOpen: () => [], deliveriesFrom: () => [], getDelivery: () => null },
      modelFileOf: () => file,
    };
    const rv = new ReadView(b);
    const s = { sessionId: ID(1), name: 'a1', cwd: dir, kind: 'claude', rt: newRuntime({ kind: 'claude', hooked: true }) };

    const t = await rv.tail(s, 0);
    assert.ok(t, name);
    assert.equal(t.kind, 'claude', name);
    assert.equal(t.older, null, name);
    assert.equal(t.tip, null, name);
    assert.equal(t.mine, null, name);
    assert.equal(t.br, null, name);

    const bk = t.back(0, () => false);
    assert.deepEqual(bk.texts, [], name);
    assert.equal(bk.at, -1, name);
  }
});

// ---------- Sleeper 가짜 판 ----------
function makeBoard({ fails = 0, retryMs = [60000, 60000], readyMs = 20, settleMs = 20, onCreateWorkspace = null } = {}) {
  const root = tmp(), cwd = tmp();
  const events = [], log = [], calls = [];
  const sessions = new Map();
  const store = { saveRuntime: () => {}, updateSession: () => {}, addEvent: (sid, kind, data) => events.push({ sid, kind, data }) };
  const queue = new EventEmitter(); queue.items = [];
  queue.pending = (sid) => queue.items.filter((d) => d.sessionId === sid && d.status === 'queued').length;
  queue.cancelSession = (sid, reason) => { for (const d of queue.items) if (d.sessionId === sid && d.status === 'queued') { d.status = 'cancelled'; d.reason = reason; queue.emit('delivery', d); } };
  let starts = 0, wsSeq = 0;
  const b = {
    cfg: { claudeProjects: root, killWaitMs: 2000 }, sessions, store, queue, killing: new Set(), log: (...a) => log.push(a.join(' ')), startedAt: Date.now() - 10 * MIN,
    hooked: (s) => s.rt.hooked !== false, relay: { stats: () => [], detach: () => {} },
    features: { settings: { get: () => ({ sleepAfterMin: 30 }) } },
    requireTerminal: () => {},
    resolve: (ref) => sessions.get(ref) || [...sessions.values()].find((s) => s.name === ref),
    broadcastSession: (s, o) => calls.push(['broadcast', s.name, s.waking ? { ...s.waking } : null, o && o.cause]),
    withNewPane: async (create, register) => { const r = await create(); await register(r); return r; },
    launchOf: (s) => ({ sessionId: s.sessionId, settingsPath: 'C:/d/s.json', permissionMode: 'manual', model: 'haiku', effort: null, pluginDir: 'C:/p', systemPromptFile: 'C:/p.md' }),
    adapter: {
      connected: true,
      processInfo: async () => ({ shell_pid: 1, foreground_processes: [] }),
      sendText: async () => {}, paneKeys: async () => {},
      workspacePanes: async () => [],
      closeWorkspace: async (id) => { calls.push(['closeWorkspace', id]); },
      closePane: async () => {},
      refreshSubscription: async () => {},
      createWorkspace: async () => {
        const n = ++wsSeq;
        calls.push(['createWorkspace', `w${n}`]);
        const res = { paneId: `w${n}:p1`, workspaceId: `w${n}` };
        if (onCreateWorkspace) await onCreateWorkspace(res, b);
        return res;
      },
      waitShellReady: async () => true,
      startAgent: async ({ paneId }) => {
        starts++;
        calls.push(['startAgent', paneId]);
        const s = [...sessions.values()].find((x) => x.paneId === paneId);
        const fail = starts <= fails;
        setTimeout(() => {
          if (!s) return;
          applyAgentDetected(s.rt);
          if (!fail) { applyTermStatus(s.rt, 'idle'); return; }
          applyAgentReleased(s.rt, Date.now(), { exitCode: 1 });
        }, readyMs);
        return { agent: { launchPending: true } };
      },
    },
  };
  const rt = newRuntime({ kind: 'claude', hooked: true });
  rt.sleep = { at: Date.now() - 30 * MIN, by: 'auto', scope: 'repo', convId: ID(1) };
  rt.term = { status: null, launchPending: false, agentSessionId: null, present: false, at: Date.now() };
  const s = { sessionId: ID(1), name: 'a1', cwd, kind: 'claude', origin: 'board', paneId: null, termWorkspaceId: null, agentName: 'a1', workspaceKey: 'ws', rt };
  sessions.set(s.sessionId, s);
  const f = transcriptPathFor(root, cwd, s.sessionId); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, '{}\n');
  const sl = new Sleeper(b, { timers: false, readTable: async () => ({ procs: new Map() }), readChildren: async () => [], wakeReadyMs: 2000, settleMs, staggerMs: 10, wakeRetryMs: retryMs, exitSettleMs: 100 });
  b.sleeper = sl;
  return { b, s, sl, events, log, calls, queue, starts: () => starts };
}

// ---------- P1 #12: Sleeper._wake ----------
test('P1 #12 Sleeper._wake: createWorkspace 도중 세션이 지워지면 startAgent를 부르지 않고 작업 공간을 닫는다', async () => {
  const x = makeBoard({
    onCreateWorkspace: async (_res, b) => {
      b.sessions.delete(ID(1));
    },
  });
  await assert.rejects(x.sl.wake(x.s, 'hand'), (er) => er.code === 'wake_failed');
  assert.equal(x.starts(), 0, '지워진 세션에 에이전트를 띄우지 않는다');
  assert.ok(x.calls.some((c) => c[0] === 'closeWorkspace' && c[1] === 'w1'), '만든 작업 공간을 닫아 고아를 남기지 않는다');
});

test('P1 #12 Sleeper._wake: settleMs 대기 도중 세션이 지워지면 성공으로 돌려주지 않고 작업 공간을 닫는다', async () => {
  const x = makeBoard({ fails: 0, readyMs: 10, settleMs: 120 });
  const job = x.sl.wake(x.s, 'hand');
  for (let i = 0; i < 100 && !x.s.rt.term.present; i++) await tick(5);
  x.b.sessions.delete(x.s.sessionId);
  await assert.rejects(job, (er) => er.code === 'wake_failed');
  assert.ok(x.calls.some((c) => c[0] === 'closeWorkspace' && c[1] === 'w1'), 'settleMs 중 지워진 세션의 작업 공간을 닫는다');
});

// ---------- P1 #13: Sleeper.stop ----------
test('P1 #13 Sleeper.stop: 대기 중인 다시 깨우기 타이머를 즉시 취소하고 이후 _wake를 다시 부르지 않는다', async () => {
  const x = makeBoard({ fails: 99, retryMs: [60000, 60000] });
  x.queue.items.push({ deliveryId: 'd1', sessionId: x.s.sessionId, status: 'queued', reason: 'sleeping' });
  const job = x.sl.wake(x.s, 'delivery');
  for (let i = 0; i < 200 && !(x.s.waking && x.s.waking.retry); i++) await tick(10);
  assert.ok(x.s.waking && x.s.waking.retry, '다시 깨우기 대기 진입');
  assert.equal(x.starts(), 1);

  const t0 = Date.now();
  x.sl.stop();
  const res = await job;
  assert.deepEqual(res, { stopped: true });
  assert.ok(Date.now() - t0 < 2000, '긴 재시도 간격을 기다리지 않고 즉시 종료');
  assert.equal(x.starts(), 1, 'stop 뒤 _wake를 다시 부르지 않는다');
  assert.equal(x.sl.retryKick.size, 0);
  assert.equal(x.sl.wakes.size, 0);
});

// ---------- P1 #14: Sleeper.wake 사유 끌어올림 ----------
test('P1 #14 Sleeper.wake: delivery 재시도 대기 중 hand로 깨우면 사유가 hand로 올라가 일시 실패 시 바로 실패한다', async () => {
  const x = makeBoard({ fails: 99, retryMs: [60000, 60000, 60000] });
  x.queue.items.push({ deliveryId: 'd1', sessionId: x.s.sessionId, status: 'queued', reason: 'sleeping' });
  const seenWhy = [];
  const origWake = x.sl._wake.bind(x.sl);
  x.sl._wake = (s, why, attempt) => { seenWhy.push(why); return origWake(s, why, attempt); };

  const job = x.sl.wake(x.s, 'delivery');
  for (let i = 0; i < 200 && !(x.s.waking && x.s.waking.retry); i++) await tick(10);
  assert.ok(x.s.waking && x.s.waking.retry, 'delivery 재시도 대기 진입');

  const t0 = Date.now();
  await assert.rejects(x.sl.wake(x.s, 'hand'), (er) => er.code === 'wake_failed');
  await assert.rejects(job, (er) => er.code === 'wake_failed');
  assert.ok(Date.now() - t0 < 5000, 'hand로 끌어올려져 두 번째 재시도 대기에 빠지지 않고 바로 실패');
  assert.deepEqual(seenWhy, ['delivery', 'hand']);
  assert.equal(x.starts(), 2, '처음 1회 + hand로 깨운 1회만 시도');
  assert.equal(x.queue.items[0].status, 'cancelled');
});
