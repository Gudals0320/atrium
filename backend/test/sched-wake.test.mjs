// 예약 깨우기 실패(sched-wake): 판이 막 켜진 직후 예약이 잠든 세션을 깨우다 claude가 hook 하나 없이 곧 끝나(종료 코드 1) 대기 글이 취소되고 예약이 failed로 닫혔다.
//   불변식: (1) 예약·대기 글 때문에 깨우다 시작 직후 끝나면(hook 0개, 짐작한 신뢰 거부·까닭 모름) 글을 바로 취소하지 않고 잠깐 뒤 다시 깨운다.
//   두 번째에 깨면 글이 들어가고 예약은 done 그대로. 모두 실패하면 그때 지금처럼 글 취소·예약 failed.
//   (2) 사람이 신뢰 질문에서 거절한 것(trust_wait에서 끝남)과 사람이 끝낸 것(종료 코드 0), 사람이 깨운 것은 다시 깨우지 않는다.
//   (3) 짐작한 신뢰 거부를 사람 글에 "폴더 신뢰 거부"로 쓰지 않는다(시작 직후 종료, 코드). (4) 시작 직후 끝난 화면의 오류 줄(몇 줄, 길이 제한)을 깨우기 실패 사건·로그에 남긴다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { Sleeper } from '../src/sleep.mjs';
import { newRuntime, deriveState, applyTermStatus, applyAgentDetected, applyAgentReleased, applyExitText, launchErrorLines } from '../src/state.mjs';
import { transcriptPathFor } from '../src/launch.mjs';
import { Store } from '../src/store.mjs';
import { ScheduleEngine } from '../src/schedules.mjs';
import { summarizeChanges } from '../src/changes.mjs';
import { TEXTS } from '../src/texts/sessions.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-schedwake-'));
const ID = (n) => `${String(n).padStart(8, '0')}-0000-4000-8000-00000000c0de`;
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const MIN = 60000;

// 가짜 판: 잠든 세션 하나(a1). startAgent는 앞의 fails번은 hook 없이 곧 끝난다(종료 코드 code). how: 'early'(시작 직후, 짐작한 신뢰 거부) | 'trust'(신뢰 질문에서 거절) | 'user'(종료 코드 0)
function board({ fails = 0, how = 'early', code = 1, exitText = null, retryMs = [40, 40, 40], startedAt = Date.now() - 10 * MIN } = {}) {
  const root = tmp(), cwd = tmp();
  const events = [], log = [], calls = [];
  const sessions = new Map();
  const store = { saveRuntime: () => {}, updateSession: () => {}, addEvent: (sid, kind, data) => events.push({ sid, kind, data }) };
  const queue = new EventEmitter(); queue.items = [];
  queue.pending = (sid) => queue.items.filter((d) => d.sessionId === sid && d.status === 'queued').length;
  queue.cancelSession = (sid, reason) => { for (const d of queue.items) if (d.sessionId === sid && d.status === 'queued') { d.status = 'cancelled'; d.reason = reason; queue.emit('delivery', d); } };
  let starts = 0;
  const b = {
    cfg: { claudeProjects: root, killWaitMs: 2000 }, sessions, store, queue, killing: new Set(), log: (...a) => log.push(a.join(' ')), startedAt,
    hooked: (s) => s.rt.hooked !== false, relay: { stats: () => [], detach: () => {} },
    features: { loops: { activeCount: () => 0 }, settings: { get: () => ({ sleepAfterMin: 30 }) } },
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
      createWorkspace: async () => { const n = calls.filter((c) => c[0] === 'createWorkspace').length + 1; calls.push(['createWorkspace']); return { paneId: `w${n}:p1`, workspaceId: `w${n}` }; },
      waitShellReady: async () => true,
      startAgent: async ({ paneId }) => {
        starts++;
        const s = [...sessions.values()].find((x) => x.paneId === paneId);
        const fail = starts <= fails;
        setTimeout(() => {
          applyAgentDetected(s.rt);
          if (!fail) { applyTermStatus(s.rt, 'idle'); return; }
          if (how === 'trust') { s.rt.term.status = 'blocked'; s.rt.trustScreen = true; } // 신뢰 질문이 화면에 보였고 사람이 거절했다
          applyAgentReleased(s.rt, Date.now(), { exitCode: how === 'user' ? 0 : code });
          if (exitText) setTimeout(() => applyExitText(s.rt, exitText), 10); // hc의 pane_moved(끝 화면)가 조금 늦게 온다
        }, 20);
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
  const sl = new Sleeper(b, { timers: false, readTable: async () => ({ procs: new Map() }), readChildren: async () => [], wakeReadyMs: 2000, settleMs: 20, staggerMs: 10, wakeRetryMs: retryMs, exitSettleMs: 150 });
  b.sleeper = sl;
  return { b, s, sl, events, log, calls, queue, starts: () => starts };
}

// 예약 엔진을 가짜 판에 붙인다(schedule-board.mjs와 같은 ctx: 깨우기는 wakeFor(s, 'schedule'), 대기열의 취소·확인은 onDelivery로)
function withSchedules(x) {
  const store = new Store(path.join(tmp(), 'board.db'));
  const clock = { t: Date.now() };
  const ctx = {
    store, now: () => clock.t, log() {}, broadcast() {},
    targetOf: (id) => { const s = x.b.sessions.get(id); return s ? { exists: true, kind: 'claude', sleeping: !!s.rt.sleep, state: deriveState(s.rt).state, name: s.name } : { exists: false }; },
    enqueue: (sid, text) => { const d = { deliveryId: 'd' + (x.queue.items.length + 1), sessionId: sid, status: 'queued', reason: 'sleeping', text }; x.queue.items.push(d); return d; },
    wake: (sid) => { const s = x.b.sessions.get(sid); if (s) x.sl.wakeFor(s, 'schedule').catch(() => {}); },
    notify() {}, thread() {}, link() {},
  };
  const e = new ScheduleEngine(ctx);
  e.start({ timers: false });
  x.queue.on('delivery', (d) => e.onDelivery(d));
  return { e, store, clock };
}
const settle = async (x) => { for (let i = 0; i < 400 && x.sl.wakes.has(x.s.sessionId); i++) await tick(10); };

test('예약 깨우기: 시작 직후 끝나(hook 0, 코드 1) 실패해도 글을 취소하지 않고 다시 깨운다. 두 번째에 깨면 글이 남고 예약은 done', async () => {
  const x = board({ fails: 1 });
  const { e, store, clock } = withSchedules(x);
  try {
    const v = e.create({ target: { sessionId: x.s.sessionId, name: 'a1' }, text: '원격 일 확인', when: { in: '10m' }, by: { kind: 'human' } });
    clock.t += 66 * MIN; // 판이 꺼진 동안 지난 예약(늦게 보냄)
    e.tick();
    assert.equal(x.queue.items.length, 1);
    await settle(x);
    assert.equal(x.starts(), 2, '한 번 다시 깨웠다');
    assert.equal(x.queue.items[0].status, 'queued', '글은 취소되지 않고 깬 세션에 들어갈 차례를 기다린다');
    assert.equal(x.s.rt.sleep, null, '깨어 있다');
    assert.equal(deriveState(x.s.rt).state, 'ready');
    const row = e.rows.get(v.id);
    assert.equal(row.status, 'done', '예약은 failed가 아니다');
    assert.ok(x.events.some((ev) => ev.kind === 'wake_retry' && ev.data.n === 1), '다시 깨우기를 사건으로 남긴다');
    assert.ok(x.events.some((ev) => ev.kind === 'woke'));
    // 다시 깨우기를 기다리는 동안 사람에게 "깨우기 다시 시도 n/3"이 보인다(waking.retry)
    const shown = x.calls.find((c) => c[0] === 'broadcast' && c[2] && c[2].retry);
    assert.ok(shown, '다시 시도 표시');
    assert.deepEqual({ n: shown[2].retry.n, of: shown[2].retry.of }, { n: 1, of: 3 });
    assert.equal(x.sl.summaryExtra(x.s).waking, null);
    e.onDelivery({ deliveryId: x.queue.items[0].deliveryId, status: 'confirmed' });
    assert.equal(e.rows.get(v.id).status, 'done');
  } finally { store.close(); }
});

test('예약 깨우기: 다시 깨우기가 모두 실패하면 그때 지금처럼 글을 취소하고 예약은 failed(delivery_cancelled)', async () => {
  const x = board({ fails: 99 });
  const { e, store, clock } = withSchedules(x);
  try {
    const v = e.create({ target: { sessionId: x.s.sessionId, name: 'a1' }, text: '원격 일 확인', when: { in: '10m' }, by: { kind: 'human' } });
    clock.t += 66 * MIN;
    e.tick();
    await settle(x);
    assert.equal(x.starts(), 4, '처음 한 번과 다시 세 번');
    assert.equal(x.queue.items[0].status, 'cancelled');
    assert.match(x.queue.items[0].reason, /wake failed: resume_failed/);
    assert.equal(e.rows.get(v.id).status, 'failed');
    assert.equal(e.rows.get(v.id).reason, 'delivery_cancelled');
    assert.equal(x.s.rt.sleep.error.code, 'resume_failed');
    assert.equal(x.s.rt.sleep.error.tries, 4, '몇 번 시도했는지 남긴다');
    assert.equal(x.events.filter((ev) => ev.kind === 'wake_retry').length, 3);
    assert.equal(x.events.filter((ev) => ev.kind === 'wake_failed').length, 1, '깨우기 실패 사건은 마지막에 한 번');
    assert.equal(x.s.waking, null);
  } finally { store.close(); }
});

test('예약 깨우기: 사람이 신뢰 질문에서 거절한 것, 사람이 끝낸 것(코드 0), 사람이 깨운 것은 다시 깨우지 않는다', async () => {
  for (const [how, why] of [['trust', 'delivery'], ['user', 'delivery'], ['early', 'hand']]) {
    const x = board({ fails: 1, how });
    x.queue.items.push({ deliveryId: 'd1', sessionId: x.s.sessionId, status: 'queued', reason: 'sleeping' });
    await assert.rejects(x.sl.wake(x.s, why), (er) => er.code === 'wake_failed', how);
    assert.equal(x.starts(), 1, `${how}/${why}: 다시 깨우지 않는다`);
    assert.equal(x.queue.items[0].status, 'cancelled', `${how}/${why}`);
  }
});

test('예약 깨우기: 보낼 글이 없는 리포 동료는 다시 깨우지 않는다(실패로 잠듦 그대로)', async () => {
  const x = board({ fails: 1 });
  await assert.rejects(x.sl.wake(x.s, 'repo:schedule'), (er) => er.code === 'wake_failed');
  assert.equal(x.starts(), 1);
});

test('예약 깨우기: 사람이 깨우면 기다리던 다시 깨우기를 바로 한다', async () => {
  const x = board({ fails: 1, retryMs: [60000, 60000, 60000] });
  x.queue.items.push({ deliveryId: 'd1', sessionId: x.s.sessionId, status: 'queued', reason: 'sleeping' });
  const job = x.sl.wake(x.s, 'delivery');
  for (let i = 0; i < 200 && !(x.s.waking && x.s.waking.retry); i++) await tick(10);
  assert.ok(x.s.waking && x.s.waking.retry, '다시 깨우기를 기다린다');
  const t0 = Date.now();
  const r = await x.sl.wake(x.s, 'hand');
  assert.equal(r.woke, true);
  assert.ok(Date.now() - t0 < 5000, '1분을 기다리지 않았다');
  assert.equal((await job).woke, true);
  assert.equal(x.queue.items[0].status, 'queued');
});

test('예약 깨우기: 판이 막 켜진 직후의 실패는 더 넉넉히 기다렸다 다시 깨운다', async () => {
  const x = board({ fails: 1, retryMs: [40, 40, 40], startedAt: Date.now() });
  x.queue.items.push({ deliveryId: 'd1', sessionId: x.s.sessionId, status: 'queued', reason: 'sleeping' });
  await x.sl.wake(x.s, 'delivery');
  const ev = x.events.find((e) => e.kind === 'wake_retry');
  assert.ok(ev.data.inMs >= 80, `판 시작 직후는 간격을 늘린다 (${ev.data.inMs})`);
  assert.equal(ev.data.boot, true);
});

test('예약 깨우기 표시: 짐작한 신뢰 거부는 "폴더 신뢰 거부"가 아니라 시작 직후 종료(코드)로 쓴다. 오류 줄을 사건·로그에 남긴다', async () => {
  const text = ['❯ 이전 대화 줄', 'API Error: Connection error (ECONNREFUSED)', 'PS C:\\w>'].join('\n');
  const x = board({ fails: 99, exitText: text, retryMs: [] });
  x.queue.items.push({ deliveryId: 'd1', sessionId: x.s.sessionId, status: 'queued', reason: 'sleeping' });
  await assert.rejects(x.sl.wake(x.s, 'delivery'), (er) => er.code === 'wake_failed' && !/trust|신뢰/i.test(er.message));
  const err = x.s.rt.sleep.error;
  assert.ok(!/trust|신뢰/i.test(err.message), err.message);
  assert.match(err.message, /1/, '종료 코드');
  const ev = x.events.find((e) => e.kind === 'wake_failed');
  assert.deepEqual(ev.data.error.screen, ['API Error: Connection error (ECONNREFUSED)'], '오류 줄만(대화 줄은 남기지 않는다)');
  assert.ok(x.log.some((l) => /ECONNREFUSED/.test(l)));
  // 사전: 짐작한 신뢰 거부(코드 1)
  for (const lang of ['ko', 'en']) {
    const t = TEXTS[lang]['wake.resumeExited']({ kind: 'claude', exit: 'trust_declined', guessed: true, code: 1 });
    assert.ok(!/trust|신뢰/i.test(t), t); assert.match(t, /1/);
    const real = TEXTS[lang]['wake.resumeExited']({ kind: 'claude', exit: 'trust_declined' });
    assert.match(real, /trust|신뢰/i, '사람이 정말 거절한 것은 그대로');
  }
});

test('표시: 바뀜 목록은 짐작한 신뢰 거부를 시작 직후 종료(코드)로 쓴다', () => {
  const ev = (exit) => ({ t: 1, sessionId: 's1', kind: 'state', data: { from: 'starting', to: 'exited', exit } });
  const one = (exit) => summarizeChanges([ev(exit)], { nameOf: () => 'a1' })[0];
  const g = one({ kind: 'trust_declined', guessed: true, code: 1 });
  assert.ok(g && !/신뢰/.test(g.text), g && g.text);
  assert.match(g.text, /시작 직후 종료\(코드 1\)/);
  assert.equal(g.msg.key, 'chgExitEarlyCode');
  assert.equal(one({ kind: 'trust_declined', guessed: true }).msg.key, 'chgExitEarly');
  const real = one({ kind: 'trust_declined' });
  assert.match(real.text, /신뢰/);
});

test('오류 줄: 끝 화면에서 오류 낱말이 든 줄만 마지막 몇 줄, 줄마다 길이 제한', () => {
  const long = 'Error: ' + 'x'.repeat(500);
  const lines = launchErrorLines(['hello', 'Error: a', 'normal line', 'fatal: b', 'c failed', long, 'PS C:\\>'].join('\n'), 3);
  assert.equal(lines.length, 3);
  assert.deepEqual(lines.slice(0, 2), ['fatal: b', 'c failed']);
  assert.ok(lines[2].length <= 200);
});
