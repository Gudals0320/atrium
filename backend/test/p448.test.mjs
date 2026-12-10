// P448 시험: 셸 노드에서 띄운 에이전트가 상태(7501)를 지우지 않고 끝났을 때(agy는 끝나며 idle을 남기고, ssh 너머 원격 에이전트가 끊기거나
// PID로 끈 에이전트는 마지막 상태를 남긴다) 노드가 그 에이전트·응답 필요로 남던 것. hc는 셸이 끝날 때까지 상태를 들고 있다.
// 고침: 판이 셸 프롬프트(방아쇠)와 자식 프로세스 없음(기준)으로 끝남을 확인하고 어댑터가 남은 상태를 낡은 것으로 지운다 → 놓임 → 셸로 되돌림.
// 불변식: 셸에 자식 프로세스가 있으면 절대 놓지 않는다. 표를 못 읽거나 이 PC 표에 없는 셸이면 아무것도 하지 않는다.
//   판이 띄운 에이전트 세션은 건드리지 않는다. 놓임 뒤 300ms 안 다시 나타남(P378) 차례는 그대로. 낡은 상태는 다시 붙어도 되살아나지 않고, 다시 말하면 되살아난다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { HcAdapter } from '../src/hc/adapter.mjs';
import { startFakeHc } from './fake-hc.mjs';
import { Store } from '../src/store.mjs';
import { Backend } from '../src/backend.mjs';
import { newRuntime, applyTermStatus, applyAgentDetected, deriveState } from '../src/state.mjs';
import { checkShellReturns, promptBack, shellFamily, shellChildren, SHELL_RETURN_SLOW_MS } from '../src/shell-return.mjs';
import { until } from './wait.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-p448-'));
const AGY_ASK = { app: 'antigravity', state: 'blocked', kind: 'permission', msg: 'Approve Bash: mkdir x' };

async function rig() {
  const fake = await startFakeHc();
  const a = new HcAdapter({ session: 'p448-unit', dataDir: null, pipe: fake.pipe, env: {}, moveWaitMs: 500, trustPollMs: 30 });
  const ev = [];
  a.on('event', (e) => ev.push(e));
  a.startEvents();
  await until(() => a.connected);
  const ws = await a.createWorkspace({ cwd: 'C:/w' }); // 셸 터미널
  return { fake, a, ev, addr: ws.paneId };
}

test('P448 hc: 남은 상태를 놓으면 놓임이 (들고 있다가) 나가고, 목록·다시 붙음은 그 낡은 상태를 에이전트로 보지 않는다. 다시 말하면 되살아난다', async () => {
  const { fake, a, ev, addr } = await rig();
  try {
    assert.equal(a.releaseStaleStatus(addr), false, '상태가 없는 셸은 놓을 것이 없다');
    fake.setStatus(addr, AGY_ASK); // 셸에서 띄운 agy가 묻는 중
    await until(() => ev.find((e) => e.type === 'status' && e.paneId === addr && e.status === 'blocked'));
    const t0 = Date.now();
    assert.equal(a.releaseStaleStatus(addr), true);
    const rel = await until(() => ev.find((e) => e.type === 'agent_released' && e.paneId === addr));
    assert.equal(rel.agent, 'agy'); assert.equal(rel.finalStatus, 'blocked');
    assert.ok(Date.now() - t0 >= 250, '상태 지움과 같은 길(300ms 들고 있음)');
    assert.equal((await a.listAgents()).filter((x) => x.paneId === addr).length, 0, 'hc는 아직 상태를 들고 있지만 판 목록에는 없다');
    // 다시 붙음(코어 연결 끊김 → 스냅숏 diff): 같은 낡은 상태로 다시 나타나지 않는다
    ev.length = 0;
    const hellos = fake.calls.filter((c) => c.method === 'hello').length;
    fake.dropAll();
    await until(() => fake.calls.filter((c) => c.method === 'hello').length > hellos, 5000);
    await sleep(400);
    assert.equal(ev.filter((e) => e.paneId === addr && e.type === 'agent_detected').length, 0);
    // 그 터미널이 다시 말하면(같은 낱말이어도 hc는 말할 때마다 알린다) 에이전트로 되살아난다
    fake.setStatus(addr, { app: 'antigravity', state: 'idle' });
    const det = await until(() => ev.find((e) => e.type === 'agent_detected' && e.paneId === addr));
    assert.equal(det.agent, 'agy');
    assert.equal((await a.listAgents()).filter((x) => x.paneId === addr).length, 1);
  } finally { a.stopEvents(); await fake.close(); }
});

test('P448 hc 불변식(P378 차례): 놓은 뒤 300ms 안에 같은 에이전트가 다시 말하면 놓임을 내지 않는다', async () => {
  const { fake, a, ev, addr } = await rig();
  try {
    fake.setStatus(addr, { app: 'antigravity', state: 'idle' });
    await until(() => ev.find((e) => e.type === 'status' && e.paneId === addr && e.status === 'idle'));
    ev.length = 0;
    a.releaseStaleStatus(addr);
    await sleep(30);
    fake.setStatus(addr, { app: 'antigravity', state: 'working' });
    await until(() => ev.find((e) => e.type === 'status' && e.paneId === addr && e.status === 'working'));
    await sleep(500);
    assert.equal(ev.filter((e) => e.paneId === addr && e.type === 'agent_released').length, 0);
  } finally { a.stopEvents(); await fake.close(); }
});

test('P448 프롬프트 꼴: pwsh·cmd·bash류의 빈 프롬프트만, 모르는 셸은 없음', () => {
  assert.equal(shellFamily('pwsh.exe'), 'pwsh'); assert.equal(shellFamily('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'), 'pwsh');
  assert.equal(shellFamily('cmd.exe'), 'cmd'); assert.equal(shellFamily('bash.exe'), 'posix'); assert.equal(shellFamily('C:/Program Files/Git/usr/bin/bash.exe'), 'posix');
  assert.equal(shellFamily('nu.exe'), null); assert.equal(shellFamily(''), null);
  assert.equal(promptBack('PS C:\\w> agy\nPS C:\\w>\n\n', 'pwsh'), true);
  assert.equal(promptBack('PS C:\\w> ssh -t box agy', 'pwsh'), false, '명령을 친 줄은 빈 프롬프트가 아니다');
  assert.equal(promptBack('C:\\w>agy\nC:\\w>', 'cmd'), true);
  assert.equal(promptBack('user@pc MINGW64 /c/w\n$ ', 'posix'), true);
  // 끈 TUI가 남긴 줄이 프롬프트 아래에 있으면 빠른 길은 아니다(느린 길이 본다)
  assert.equal(promptBack('PS C:\\w> ─────\n  Haiku 5.5 | Cost $0.000\n  auto mode on', 'pwsh'), false);
  assert.equal(promptBack('PS C:\\w>', 'nu'), false);
  const table = { procs: new Map([[10, { pid: 10, ppid: 1, name: 'pwsh.exe', created: 100 }], [11, { pid: 11, ppid: 10, name: 'conhost.exe', created: 101 }], [12, { pid: 12, ppid: 10, name: 'ssh.exe', created: 50 }]]) };
  assert.deepEqual(shellChildren(table, 10), [], 'conhost와 셸보다 먼저 생긴 PID(재사용)는 자식이 아니다');
  assert.equal(shellChildren(table, 99), null, '표에 없는 셸은 모른다');
});

// 가짜 판(p378 꼴). 셸에서 바뀐 agy 노드 하나와 판이 띄운 claude 하나
function board({ screen = 'PS C:\\w> agy\nPS C:\\w>', shell = 'pwsh.exe', kids = [], table = 'ok' } = {}) {
  const b = new Backend({ quietMs: 600000, port: 0, logDir: tmp() });
  b.store = new Store(path.join(tmp(), 'board.db'));
  b.sessions = new Map();
  b.api = { broadcast() {} };
  b.log = () => {}; b.touch = () => {};
  b.broadcastWorkspaces = () => {};
  b.bus ??= new EventEmitter();
  const released = [];
  const scr = new Map();
  b.adapter = {
    on() {}, connected: true,
    processInfo: async (pane) => ({ shell_pid: pane === 'p-agy' ? 10 : 20, foreground_processes: [{ pid: pane === 'p-agy' ? 10 : 20, name: shell }] }),
    readScreen: async (pane) => scr.get(pane) ?? screen,
    releaseStaleStatus: (pane) => { released.push(pane); setTimeout(() => b.onTermEvent({ type: 'agent_released', paneId: pane, agent: 'agy', finalStatus: 'blocked' }), 0); return true; },
  };
  b.resources = { readTable: async () => { if (table === 'error') throw new Error('no table'); if (table === 'none') return null; return { procs: new Map([[10, { pid: 10, ppid: 1, name: shell, created: 100 }], [20, { pid: 20, ppid: 1, name: 'pwsh.exe', created: 100 }], ...kids.map((k, i) => [30 + i, { pid: 30 + i, ppid: 10, name: k, created: 200 }])]) }; } };
  b.queue = { poke() {}, cancelSession() {}, onAgentWorking() {}, unsubmitted: () => false, list: () => [], pending: () => 0, stuckOf: () => null, pump() {} };
  b.refreshModelNow = () => {}; b.probeGit = () => {}; b.refreshAgent = () => {};
  const add = (name, kind, extra = {}) => {
    const rt = newRuntime({ kind, hooked: false });
    applyAgentDetected(rt); applyTermStatus(rt, 'blocked', Date.now(), { launchPending: false });
    rt.pendingAsk = { kind: 'screen', tail: 'Approve Bash', since: Date.now() };
    Object.assign(rt, extra.rt || {});
    const s = { sessionId: 'id-' + name, name, kind, workspaceKey: null, cwd: 'C:/w', rt, origin: extra.origin || 'board', createdAt: 1, paneId: 'p-' + name, hookToken: extra.hooked ? 'tok' : null };
    b.sessions.set(s.sessionId, s);
    b.store.insertSession({ ...s, permissionMode: 'manual', runtime: rt });
    return s;
  };
  // 셸에서 띄운 agy(rt.shellBase), 판이 띄운 claude(셸 아님)
  const agy = add('agy', 'agy', { rt: { shellBase: true } });
  const lead = add('lead', 'claude', { hooked: true });
  b.hooked = (s) => !!s.hookToken;
  return { b, agy, lead, released, scr };
}

test('P448 판: 셸 노드의 프롬프트가 돌아오고 자식 프로세스가 없으면 종류는 셸이고 대기 상태가 없다(판이 띄운 세션은 그대로)', async () => {
  const { b, agy, lead, released } = board();
  assert.equal(deriveState(agy.rt).state, 'waiting');
  const now = Date.now();
  b._shellReturnAt = now; // 느린 길은 아직
  assert.deepEqual(await checkShellReturns(b, now), [], '한 번 본 프롬프트로는 놓지 않는다');
  assert.deepEqual(await checkShellReturns(b, now + 2000), ['agy']);
  await until(() => agy.kind === 'shell');
  assert.equal(b.summary(agy).state, 'shell_idle');
  assert.equal(agy.rt.pendingAsk, null);
  assert.deepEqual(released, ['p-agy'], '판이 띄운 claude(셸에서 바뀐 노드가 아님)는 화면이 프롬프트여도 건드리지 않는다');
  assert.equal(lead.kind, 'claude'); assert.equal(deriveState(lead.rt).state, 'waiting');
  assert.ok(b.store.events({ sessionId: agy.sessionId, limit: 50 }).some((e) => e.kind === 'shell_return'));
});

test('P448 불변식: 셸에 자식 프로세스가 있으면(ssh, tmux, npm …) 프롬프트가 보여도, 느린 길에서도 절대 놓지 않는다', async () => {
  for (const kid of ['ssh.exe', 'tmux', 'node.exe', 'cmd.exe']) {
    const { b, agy, released } = board({ kids: [kid] });
    let now = Date.now();
    for (let i = 0; i < 6; i++, now += SHELL_RETURN_SLOW_MS) await checkShellReturns(b, now);
    assert.deepEqual(released, [], kid);
    assert.equal(agy.kind, 'agy');
  }
});

test('P448 불변식: 표를 못 읽거나(오류·없음) 이 PC 표에 그 셸이 없으면 아무것도 하지 않는다', async () => {
  for (const table of ['error', 'none']) {
    const { b, released } = board({ table });
    let now = Date.now();
    for (let i = 0; i < 4; i++, now += SHELL_RETURN_SLOW_MS) await checkShellReturns(b, now);
    assert.deepEqual(released, [], table);
  }
  const { b, agy, released } = board();
  b.adapter.processInfo = async () => ({ shell_pid: 777, foreground_processes: [{ pid: 777, name: 'pwsh.exe' }] }); // 다른 기계의 셸 PID처럼 이 PC 표에 없음
  let now = Date.now();
  for (let i = 0; i < 4; i++, now += SHELL_RETURN_SLOW_MS) await checkShellReturns(b, now);
  assert.deepEqual(released, []); assert.equal(agy.kind, 'agy');
});

test('P448: 끝 줄이 프롬프트가 아니면(끈 TUI가 남긴 줄) 느린 길이 자식 없음으로 놓는다. 모르는 셸도 느린 길만', async () => {
  const left = 'PS C:\\w> ─────\n  Haiku 5.5 | Cost $0.000\n  auto mode on';
  const { b, agy, released } = board({ screen: left });
  const now = Date.now();
  b._shellReturnAt = now;
  for (let i = 1; i <= 3; i++) await checkShellReturns(b, now + i * 2000);
  assert.deepEqual(released, [], '빠른 길은 아니다');
  await checkShellReturns(b, now + SHELL_RETURN_SLOW_MS);
  await until(() => agy.kind === 'shell');
  const u = board({ shell: 'nu.exe' });
  u.b._shellReturnAt = now;
  for (let i = 1; i <= 3; i++) await checkShellReturns(u.b, now + i * 2000);
  assert.deepEqual(u.released, [], '모르는 셸: 화면 방아쇠 없음');
  await checkShellReturns(u.b, now + SHELL_RETURN_SLOW_MS);
  assert.deepEqual(u.released, ['p-agy']);
});

test('P448: 자식이 있어 놓지 않은 프롬프트 화면은 화면이 바뀔 때까지 표를 다시 읽지 않는다', async () => {
  const { b, scr } = board({ kids: ['ssh.exe'] });
  let reads = 0;
  const rt = b.resources.readTable; b.resources.readTable = async () => { reads++; return rt(); };
  const now = Date.now();
  b._shellReturnAt = now;
  for (let i = 1; i <= 5; i++) await checkShellReturns(b, now + i * 2000);
  assert.equal(reads, 1);
  scr.set('p-agy', 'PS C:\\w> ls\nPS C:\\w>');
  for (let i = 6; i <= 7; i++) await checkShellReturns(b, now + i * 2000);
  assert.equal(reads, 2);
});
