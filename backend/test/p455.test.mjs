// P455 단위 시험: 원격 기계 AGY 세션의 잠재우기·깨우기·다시 열기(이 PC 세션과 같은 규칙). 가짜 판·가짜 원격(ssh 없이)으로 돈다.
// 불변식: 원격 세션은 이 PC 세션과 같은 막는 까닭으로만 잠들지 않는다 / 잴 수 없으면 잠재우지 않는다 / 깨우기는 같은 기계·폴더·대화 ID /
//   끊김·스위치 꺼짐이면 깨우기가 실패하고 글은 남는다 / 스위치 꺼짐에서 이 PC 잠재우기는 그대로다
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { EventEmitter } from 'node:events';
import { sleepTarget, sessionActivity, repoSleepPlan, sessionSleepPlan, SLEEP_REASONS, isActivity, Sleeper } from '../src/sleep.mjs';
import { newRuntime, deriveState, applyTermStatus, applyAgentDetected, applyAgentReleased } from '../src/state.mjs';
import { sessionMachine } from '../src/remote/machines.mjs';
import { agyLookupLine, parseAgyLookup, pickAgyConversation, agyRemoteUris, parsePs, ereEscape } from '../src/remote/remote-agy.mjs';
import { remoteHarnessLaunch } from '../src/remote/board.mjs';
import { machineBack } from '../src/remote/remote-wake.mjs';

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src');
const read = (f) => fs.readFileSync(path.join(SRC, f), 'utf8').replace(/\r\n/g, '\n');
const MIN = 60000;
const CID = '1234ba2a-46e8-4c8b-b88a-840f7004f03b';
const X = (x = {}) => ({ name: 'r', kind: 'agy', hooked: false, harness: true, convKnown: true, state: 'ready', sleeping: false, waking: false, closing: false, delivering: 0, loops: 0, childBusy: false, descBusy: false, parentBusy: false, viewed: false, draft: false, bg: false, blocked: null, idleSince: 0, offline: false, remoteUnknown: false, ...x });

test('P455 판정: 원격 세션은 이 PC 세션과 같은 막는 까닭으로만 깨어 있다. 새 까닭 둘은 일이 아니라 대상에서만 빠진다', () => {
  const local = X({ name: 'l', kind: 'codex' });
  for (const [patch, why] of [[{ state: 'working' }, 'working'], [{ state: 'waiting' }, 'needs_you'], [{ draft: true }, 'draft'], [{ delivering: 1 }, 'delivering'], [{ loops: 1 }, 'loop'], [{ bg: true }, 'background'], [{ sched: true }, 'scheduled'], [{ childBusy: true }, 'child_busy'], [{ parentBusy: true }, 'parent_busy'], [{ viewed: true }, 'viewing']]) {
    assert.equal(sessionActivity(X({ machine: 'box', ...patch })), why, `원격 ${why}`);
    assert.equal(sessionActivity({ ...local, ...patch }), why, `이 PC ${why}`);
  }
  assert.equal(sleepTarget(X({ machine: 'box' })), null, '닿는 원격 세션은 대상');
  assert.equal(sleepTarget(X({ convKnown: false })), 'no_convo');
  assert.equal(sleepTarget(X({ offline: true })), 'machine_offline');
  assert.equal(sleepTarget(X({ remoteUnknown: true })), 'remote_unknown', '잴 수 없으면 잠재우지 않는다');
  for (const w of ['remote_unknown', 'machine_offline']) { assert.ok(SLEEP_REASONS.includes(w)); assert.equal(isActivity(w), false, `${w}는 일이 아니다`); }
  // 끊긴 원격 세션의 낡은 상태(working)는 리포를 깨워 두지 않는다 → 같은 리포의 이 PC 세션은 그대로 잠든다
  const now = 100 * MIN, o = { now, afterMs: 30 * MIN };
  const loc = X({ name: 'l', kind: 'codex', idleSince: now - 40 * MIN });
  const p1 = repoSleepPlan([loc, X({ name: 'r', offline: true, state: 'working', idleSince: now - 40 * MIN })], o);
  assert.equal(p1.why, null); assert.deepEqual(p1.targets, ['l']);
  const p2 = repoSleepPlan([loc, X({ name: 'r', remoteUnknown: true, idleSince: now - 40 * MIN })], o);
  assert.equal(p2.why, null); assert.deepEqual(p2.targets, ['l']);
  // 닿는 원격 세션이 일하면 이 PC 세션과 같이 리포를 깨워 둔다
  assert.equal(repoSleepPlan([loc, X({ name: 'r', state: 'working' })], o).why, 'working');
  assert.equal(sessionSleepPlan(X({ remoteUnknown: true, idleSince: 0 }), { now, afterMs: 30 * MIN }).target, 'remote_unknown');
});

test('P455 sessionMachine: 패널·키·판 기록(harnessPlan.machine) 차례로, 이 PC 세션은 null', () => {
  assert.equal(sessionMachine({ paneId: 'box/t3' }), 'box');
  assert.equal(sessionMachine({ paneId: null, workspaceKey: 'box:/home/u/a' }), 'box');
  assert.equal(sessionMachine({ paneId: null, workspaceKey: 'c:/x/repo', harnessPlan: { machine: 'box' } }), 'box', '잠든 원격 하위가 이 PC 키 상자에 있어도');
  assert.equal(sessionMachine({ paneId: 't7', workspaceKey: 'c:/x/repo', harnessPlan: {} }), null);
  assert.equal(sessionMachine({ paneId: null, workspaceKey: 'c:/x', harnessPlan: { machine: 'Bad Name!' } }), null);
});

test('P455 원격 대화 ID(P192 규칙): 폴더 주소(하위 폴더 빼기)·since 뒤·다른 세션 것 빼기·last_conversations 우선', () => {
  const line = agyLookupLine({ cwd: '/home/u/a.b', since: 1000 * 1000 });
  assert.match(line, /file:\/\/\/home\/u\/a\\\.b\(\[\^\/\]\|\$\)/, '점은 글자로, 바로 뒤가 /면 빠진다');
  assert.match(line, /S=995/, 'since 5초 앞까지');
  assert.doesNotMatch(line, /\brm\b|>\s*"\$H|sqlite|mv /, '원격 AGY 폴더는 읽기만');
  assert.deepEqual(agyRemoteUris('/home/u/a b'), ['file:///home/u/a b', 'file:///home/u/a%20b']);
  assert.equal(ereEscape('a.b(c)'), 'a\\.b\\(c\\)');
  const other = 'aaaaaaaa-0000-4000-8000-000000000000';
  const out = `C ${CID} 2000 2100\nC ${other} 0 1999\njunk\nL\n{"/home/u/a/": "${CID}"}`;
  const pr = parseAgyLookup(out);
  assert.deepEqual(pr.found.map((f) => f.id), [CID, other]);
  assert.equal(pr.found[1].at, 1999000, '생긴 때를 모르면 고친 때');
  assert.equal(pickAgyConversation(pr, { cwd: '/home/u/a', since: 1999000 }), CID, 'last_conversations가 그 폴더의 마지막으로 적은 것');
  assert.equal(pickAgyConversation({ found: pr.found, last: {} }, { cwd: '/home/u/a', since: 1999000 }), other, '없으면 since에 가장 가까운 것');
  assert.equal(pickAgyConversation(pr, { cwd: '/home/u/a', since: 1999000, exclude: [CID.toUpperCase()] }), other, '다른 판 세션이 가진 대화는 뺀다');
  assert.equal(pickAgyConversation(pr, { cwd: '/home/u/a', since: 9e9 }), null);
});

test('P455 원격 프로세스 표: ps 줄 → 이 PC 표와 같은 꼴(생긴 때는 지난 초로)', () => {
  const t = parsePs('    1     0 9999 100 systemd\n  100   1  60  2000 bash\n  101 100  50 30000 agy\n bad\n', 1e6);
  assert.equal(t.size, 3);
  assert.deepEqual(t.get(101), { pid: 101, ppid: 100, name: 'agy', created: 1e6 - 50000, ws: 30000 * 1024 });
  assert.equal(parsePs(''), null, '읽지 못함');
});

test('P455 원격 띄우기 값: resume이면 판 기록의 대화 ID로 --conversation, 아니면 없다', () => {
  const s = { sessionId: 'x', kind: 'agy', paneId: 'box/t1', harnessPlan: { model: null, args: ['--dangerously-skip-permissions'], harnessSessionId: CID, machine: 'box' } };
  const r = remoteHarnessLaunch(s, null, { resume: true });
  assert.deepEqual(r.args.slice(0, 2), ['--conversation', CID]);
  assert.equal(r.resumed, true);
  assert.ok(!remoteHarnessLaunch(s, null).args.includes('--conversation'), '처음 띄울 때는 새 대화');
  assert.ok(!remoteHarnessLaunch({ ...s, harnessPlan: { ...s.harnessPlan, harnessSessionId: null } }, null, { resume: true }).args.includes('--conversation'));
});

// ---------- 가짜 판 ----------
function board({ sessMin = 0 } = {}) {
  const events = [], calls = [], ssh = [];
  const sessions = new Map();
  const settings = { sleepAfterMin: 30, sessionSleepAfterMin: sessMin };
  const store = { saveRuntime: () => {}, updateSession: (sid, f) => calls.push(['update', sid, Object.keys(f)]), addEvent: (sid, kind, data) => events.push({ sid, kind, data }), workspaces: () => [] };
  const queue = new EventEmitter(); queue.items = []; queue.pending = (sid) => queue.items.filter((d) => d.sessionId === sid).length;
  queue.cancelSession = (sid, why) => { calls.push(['cancel', sid, why]); queue.items = queue.items.filter((d) => d.sessionId !== sid); };
  queue.enqueue = (sid, text) => { const d = { deliveryId: `d${queue.items.length + 1}`, sessionId: sid, text }; queue.items.push(d); return d; };
  let wsN = 10;
  const paneOf = (pane) => [...sessions.values()].find((x) => x.paneId === pane);
  const remote = { on: true, link: true, ps: 'ok', id: CID };
  const now0 = Date.now();
  const table = () => parsePs(`  100 1 3600 2000 bash\n  101 100 3600 30000 agy\n${remote.ps === 'bg' ? '  102 101 5 1000 bash\n' : ''}`, Date.now());
  const machines = {
    get on_() { return remote.on; },
    reachable: (n) => remote.on && remote.link && n === 'box',
    processTable: async (n) => { ssh.push(['ps', n]); return remote.ps === 'fail' ? null : { procs: table() }; },
    agyConversation: async (n, o) => { ssh.push(['agy', n, o.cwd]); return remote.id; },
  };
  const b = {
    cfg: { claudeProjects: os.tmpdir(), killWaitMs: 1000 }, sessions, store, queue, killing: new Set(), log: () => {}, machines,
    hooked: () => false, relay: { stats: () => [], detach: () => {} },
    features: { loops: { activeCount: () => 0 }, settings: { get: () => settings } },
    requireTerminal: () => {}, boardLang: () => 'en',
    resolve: (ref) => sessions.get(ref) || [...sessions.values()].find((s) => s.name === ref),
    resolveWorkspace: async (ref) => ({ key: ref }),
    broadcastSession: () => {},
    withNewPane: async (create, register) => { const r = await create(); await register(r); return r; },
    stopHarnessAgent: async (s, steps = []) => { calls.push(['stopHarness', s.name]); steps.push('ctrl+c'); applyAgentReleased(s.rt); return true; },
    startHarness: async (s, o) => { calls.push(['startHarness', s.name, o.resume, o.why, (s.harnessPlan || {}).harnessSessionId, s.paneId]); s.rt.exit = null; s.rt.phase = 'starting'; setTimeout(() => { applyAgentDetected(s.rt); applyTermStatus(s.rt, 'idle'); }, 15); return { resumed: true }; },
    adapter: {
      connected: true,
      processInfo: async (pane) => (String(pane).startsWith('box/') ? { shell_pid: 100, foreground_processes: [{ pid: 101, name: 'agy' }] } : null),
      readScreen: async () => '',
      sendText: async () => {}, paneKeys: async () => {},
      workspacePanes: async () => [], closeWorkspace: async (w) => calls.push(['closeWs', w]), closePane: async () => {}, refreshSubscription: async () => {},
      createWorkspace: async (o) => { wsN++; calls.push(['createWs', o.machine || null, o.cwd]); return o.machine ? { paneId: `${o.machine}/t${wsN}`, workspaceId: `${o.machine}/hw-${wsN}` } : { paneId: `w${wsN}:p1`, workspaceId: `w${wsN}` }; },
      waitShellReady: async () => true,
    },
  };
  let n = 0;
  const add = (name, kind, x = {}) => {
    const rt = newRuntime({ kind, hooked: false });
    applyAgentDetected(rt); applyTermStatus(rt, 'idle');
    rt.launchedAt = now0 - 60 * MIN; rt.turn = { ...(rt.turn || {}), endedAt: now0 - 40 * MIN };
    const s = { sessionId: `0000000${++n}-0000-4000-8000-000000000455`, name, cwd: 'C:/x/repo', kind, origin: 'board', paneId: `w${n}:p1`, termWorkspaceId: `w${n}`, agentName: name, rt, touchedAt: now0 - 40 * MIN, workspaceKey: 'c:/x/repo', parentSessionId: null, harnessPlan: { model: null, args: [], harnessSessionId: null, launchedAt: now0 - 60 * MIN, firstLaunchedAt: now0 - 60 * MIN }, ...x };
    sessions.set(s.sessionId, s);
    return s;
  };
  // 이 PC codex와 원격 AGY가 한 리포 상자에(원격 하위를 부모 상자에 넣은 경우: 키가 이 PC 것)
  const cx = add('cx', 'codex'); cx.rt.term.agentSessionId = '019a0000-0000-7000-8000-00000000c0de';
  const ra = add('ra', 'agy', { cwd: '/home/u/p455/a', paneId: 'box/t3', termWorkspaceId: 'box/hw-3' });
  let localReads = 0;
  const sl = new Sleeper(b, { timers: false, wakeReadyMs: 3000, settleMs: 10, staggerMs: 20, readTable: async () => { localReads++; return { procs: new Map() }; } });
  b.sleeper = sl;
  return { b, sl, cx, ra, add, events, calls, ssh, remote, queue, settings, localReads: () => localReads };
}
const st = (s) => deriveState(s.rt).state;

test('P455 잠재우기: 쉬는 원격 AGY는 대화 ID를 ssh로 찾아 판 기록에 두고 같은 리포의 이 PC 세션과 함께 잠든다. 이 PC 메모리에 세지 않는다', async () => {
  const { sl, cx, ra, calls, ssh, events } = board();
  assert.equal(sl.summaryExtra(ra).sleepable, true, 'P447의 뺌을 걷었다');
  await sl.tick();
  assert.equal(ra.harnessPlan.harnessSessionId, CID);
  assert.ok(events.some((e) => e.kind === 'harness_session_learned' && e.data.by === 'remote'));
  assert.deepEqual([st(cx), st(ra)], ['sleeping', 'sleeping']);
  assert.equal(ra.paneId, null);
  assert.equal(ra.rt.sleep.machine, 'box'); assert.equal(ra.harnessPlan.machine, 'box', '잠들어도 같은 기계를 안다');
  assert.equal(ra.rt.sleep.memMB, null, '원격 메모리는 이 PC 아낀 양이 아니다');
  assert.ok(calls.some((c) => c[0] === 'stopHarness' && c[1] === 'ra'));
  assert.ok(calls.some((c) => c[0] === 'closeWs' && c[1] === 'box/hw-3'));
  assert.ok(ssh.some((c) => c[0] === 'ps' && c[1] === 'box'), '뒤 일은 원격 표로 잰다');
  assert.equal(sessionMachine(ra), 'box', '패널이 없고 키가 이 PC 것이어도');
  // 깨우기: 같은 기계·같은 원격 폴더·같은 대화 ID
  const r = await sl.wakeOne({ session: 'ra', why: 'hand' });
  assert.equal(r.woke, true); assert.equal(r.machine, 'box');
  assert.deepEqual(calls.find((c) => c[0] === 'createWs' && c[1] === 'box'), ['createWs', 'box', '/home/u/p455/a']);
  const sh = calls.find((c) => c[0] === 'startHarness' && c[1] === 'ra');
  assert.deepEqual(sh.slice(0, 5), ['startHarness', 'ra', true, 'wake', CID]);
  assert.match(sh[5], /^box\//);
  assert.equal(st(ra), 'ready');
});

test('P455 잴 수 없으면 잠재우지 않는다(원격 ps 실패 → remote_unknown). 같은 리포의 이 PC 세션은 그대로 잠든다', async () => {
  const { sl, cx, ra, remote, ssh } = board();
  remote.ps = 'fail';
  ra.harnessPlan.harnessSessionId = CID;
  await sl.tick();
  assert.equal(st(cx), 'sleeping');
  assert.notEqual(st(ra), 'sleeping');
  assert.equal(sl.info(ra).remoteUnknown, true);
  assert.equal(sl.status().repos[0].each.find((e) => e.name === 'ra').why, 'nothing');
  const n = ssh.filter((c) => c[0] === 'ps').length;
  await sl.tick(); // 잴 수 없던 세션은 다음 tick에 다시 잰다
  assert.ok(ssh.filter((c) => c[0] === 'ps').length > n);
  remote.ps = 'ok';
  await sl.tick();
  assert.equal(st(ra), 'sleeping', '다시 잴 수 있으면 잠든다');
});

test('P455 원격 뒤 일(원격 표의 agy 아래 셸)은 이 PC와 같이 background로 리포를 깨워 둔다', async () => {
  const { sl, cx, ra, remote } = board();
  remote.ps = 'bg'; ra.harnessPlan.harnessSessionId = CID;
  await sl.tick();
  assert.equal(sl.plan(ra.workspaceKey).why, 'background');
  assert.deepEqual([st(cx), st(ra)], ['ready', 'ready']);
});

test('P455 끊김: 원격 세션은 대상도 일도 아니다(ssh 없음). 같은 리포의 이 PC 세션은 그대로 잠든다', async () => {
  const { sl, cx, ra, remote, ssh } = board();
  remote.link = false; ra.harnessPlan.harnessSessionId = CID;
  applyTermStatus(ra.rt, 'working'); // 끊기기 전의 낡은 상태
  await sl.tick();
  assert.equal(st(cx), 'sleeping');
  assert.equal(sl.info(ra).offline, true);
  assert.equal(ssh.length, 0, '닿지 않는 기계에 ssh를 부르지 않는다');
});

test('P455 스위치 꺼짐에서 이 PC 잠재우기는 그대로다(원격 세션이 없는 판과 같은 결과)', async () => {
  const a = board(), c = board();
  a.remote.on = false;
  c.b.sessions.delete(c.ra.sessionId);
  await a.sl.tick(); await c.sl.tick();
  assert.equal(st(a.cx), st(c.cx));
  assert.equal(st(a.cx), 'sleeping');
  assert.equal(a.ssh.length, 0);
});

test('P455 끊김·스위치 꺼짐에서 깨우기는 실패하고 글은 남는다. 부모에게 한 번 알리고, 다시 연결되면 대기열이 다시 깨운다', async () => {
  const { b, sl, ra, add, remote, queue, calls } = board();
  const lead = add('lead', 'codex');
  ra.parentSessionId = lead.sessionId; ra.harnessPlan.harnessSessionId = CID;
  await sl.sleep(ra, { by: 'hand' });
  assert.equal(st(ra), 'sleeping');
  remote.link = false;
  queue.enqueue(ra.sessionId, 'hello');
  await assert.rejects(sl.wakeFor(ra, 'delivery'), (e) => e.code === 'machine_offline');
  assert.equal(queue.pending(ra.sessionId), 1, '보낼 글은 남는다');
  assert.ok(!calls.some((c) => c[0] === 'cancel' && c[1] === ra.sessionId));
  assert.equal(ra.rt.sleep.error.code, 'machine_offline');
  assert.match(ra.rt.sleep.error.message, /box/);
  const told = queue.items.filter((d) => d.sessionId === lead.sessionId);
  assert.equal(told.length, 1); assert.match(told[0].text, /^\[Atrium\] @ra\b.*box/);
  assert.ok(!calls.some((c) => c[0] === 'createWs' && c[1] === 'box'), '닿지 않으면 원격에 아무것도 만들지 않는다');
  await sl.tick(); // 까닭이 남은 동안 다시 깨우지 않는다
  await assert.rejects(sl.wakeFor(ra, 'schedule'), (e) => e.code === 'machine_offline');
  assert.equal(queue.items.filter((d) => d.sessionId === lead.sessionId).length, 1, '부모 알림은 잠든 동안 한 번');
  assert.equal(machineBack(b, 'box'), 0, '아직 닿지 않으면 까닭을 둔다');
  // 다시 연결
  remote.link = true;
  await sl.tick(); // 연결 이벤트를 놓쳐도 tick이 닿는 기계의 까닭을 지우고 깨운다
  assert.equal(machineBack(b, 'box'), 0, 'tick이 이미 지웠다');
  assert.ok(!(ra.rt.sleep && ra.rt.sleep.error));
  await sl.wakes.get(ra.sessionId);
  assert.equal(st(ra), 'ready', '보낼 글이 남은 세션을 tick이 깨운다');
  // 스위치 꺼짐: 까닭 글이 다르고 글은 남는다
  queue.items = []; // 가짜 대기열: 깬 뒤 글이 들어갔다고 본다
  await sl.sleep(ra, { by: 'hand' });
  remote.on = false;
  queue.enqueue(ra.sessionId, 'again');
  await assert.rejects(sl.wakeOne({ session: 'ra', why: 'hand' }), (e) => e.code === 'machine_offline');
  assert.match(ra.rt.sleep.error.message, /Developer/);
  assert.equal(queue.pending(ra.sessionId), 1);
});

test('P455 소스 불변식: P363 SDK 뺌 그대로, 원격 PID로 이 PC 표를 보지 않음, 원격 hc가 잃은 패널은 다시 열고 snapshot을 못 읽은 기계는 닫지도 열지도 않음', () => {
  const s = read('sleep.mjs');
  assert.match(s, /sleepKind\(s\) \{ if \(s && s\.billing === 'sdk'\) return false;/, 'P363');
  assert.doesNotMatch(s, /P447: 원격 기계 세션은 이 PC 메모리를 쓰지 않아 잠재우지 않는다/);
  assert.match(s, /if \(this\.machineOf\(s\)\) \{\n\s+const info = await this\.b\.adapter\.processInfo/, 'measure: 원격은 원격 표');
  assert.match(s, /!this\.machineOf\(s\)\); \/\/ P455: 원격 세션은 이 PC 표로 재지 않는다/, 'scanInner');
  assert.match(s, /if \(!offline\) b\.queue\.cancelSession/, '닿지 않으면 글을 남긴다');
  const be = read('backend.mjs');
  const i = be.indexOf("result: 'machine offline'"), j = be.indexOf("result: 'pane gone on machine, reopening'"), k = be.indexOf("this.closeSession(s, 'pane gone'); continue;");
  assert.ok(i > 0 && j > i && k > j, '끊김 건너뛰기 → 원격 다시 열기 → 닫기 차례');
  assert.match(be, /remoteHarnessLaunch\(s, this, \{ resume \}\)/);
  const rt = read('remote/router.mjs');
  assert.match(rt, /_snapFail\.has\(r\.machine\)/);
  const uc = read('user-close.mjs');
  assert.match(uc, /mach \? createRemotePane\(b, mach, runCwd, s\.name\)/, '끝난 원격 세션 다시 열기');
  const rc = read('recall.mjs');
  assert.match(rc, /machine \? createRemotePane\(b, machine, runCwd, name\)/, '닫힌 원격 세션 되살리기');
});
