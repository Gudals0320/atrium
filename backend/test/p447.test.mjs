// P447: 원격 기계(ssh -L 통로 + 원격 판 전용 hc + AGY) 불변식. 실제 기계·ssh 없이 흉내 hc(fake-hc.mjs)와 흉내 ssh(run)로 본다.
//   posix 경로는 Windows 경로로 바뀌지 않는다, 원격으로 Windows env를 보내지 않는다, 원격은 AGY만, 통로가 끊겨도 원격 세션을 "패널 없음"으로 닫지 않고 다시 서면 다시 맞춘다,
//   판은 신뢰 질문에 키를 보내지 않는다, 기계가 없거나 스위치가 꺼져 있으면 이 PC 동작은 그대로(패널 ID·워크스페이스 키를 건드리지 않는다), 이름 규칙,
//   원격 hc 버전이 고정 버전과 달라도 끄지 않는다, 지우기·올리기는 산 세션이 있으면 거절하고 원격 폴더는 지우지 않는다
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { EventEmitter } from 'node:events';
import { remotePath, remoteDisplay, remoteWorkspace, remoteWorkspaceKey, machineOfKey, machineOfPane, isRemoteKey, remotePaneId, splitRemote, machineNameError, sshTargetError, remoteKindError, remoteTermEnv, REMOTE_KINDS } from '../src/remote/machines.mjs';
import { MachineRouter, tagIds } from '../src/remote/router.mjs';
import { RemoteHcAdapter } from '../src/remote/adapter.mjs';
import { RemoteMachines } from '../src/remote/manager.mjs';
import { tunnelArgs } from '../src/remote/tunnel.mjs';
import { SSH_OPTS, PROBE_MARK, sshFailureOf } from '../src/remote/ssh.mjs';
import { HC_LINUX_PIN } from '../src/remote/hc-remote.mjs';
import { machineOf, machineSummary } from '../src/remote/board.mjs';
import { rowOf } from '../src/phone.mjs';
import { startFakeHc } from './fake-hc.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const HOME = '/home/u';

test('P447 원격 경로: posix 그대로, ~는 원격 홈, Windows 경로와 ..는 받지 않는다', () => {
  assert.equal(remotePath('~', HOME), HOME);
  assert.equal(remotePath('~/p/a', HOME), '/home/u/p/a');
  assert.equal(remotePath('/srv/x/', HOME), '/srv/x');
  for (const bad of ['C:\\Users\\x', 'C:/Users/x', 'x/y', '/a/../b', '~/../etc', '', '\\\\srv\\share']) assert.equal(remotePath(bad, HOME), null, bad);
  assert.equal(remoteDisplay('box-1', '/home/u/p/a', HOME), 'box-1:~/p/a');
  assert.equal(remoteDisplay('box-1', '/srv/x', HOME), 'box-1:/srv/x');
  const ws = remoteWorkspace('box-1', '/home/u/p/a');
  assert.equal(ws.key, 'box-1:/home/u/p/a');
  assert.equal(ws.root, ws.key);
  assert.ok(!/[\\]|^[A-Za-z]:/.test(ws.key), '워크스페이스 키에 Windows 경로 모양이 없다');
  assert.equal(machineOfKey(ws.key), 'box-1');
  assert.equal(remoteWorkspaceKey('box-1', '/srv/x'), 'box-1:/srv/x');
});

test('P447 이 PC 키·패널은 원격으로 읽히지 않는다(기계가 없을 때 그대로)', () => {
  for (const k of ['C:/Workspace/a', 'c:/x', 'E:\\w\\p', '/tmp/x', 'folder:C:/x']) { assert.equal(isRemoteKey(k), false, k); assert.equal(machineOfKey(k), null, k); }
  for (const p of ['t1', 't42', 'hw-abc123', 'w1:p2', '1']) assert.equal(machineOfPane(p), null, p); // hc 주소(t…·hw-…)와 옛 herdr 패널(w…:p…)
  assert.equal(machineOf({ paneId: 't3', workspaceKey: 'C:/Workspace/a', cwd: 'C:/Workspace/a' }), null);
  assert.equal(remotePaneId('box-1', 't7'), 'box-1/t7');
  assert.deepEqual(splitRemote('box-1/t7'), { machine: 'box-1', id: 't7' });
  assert.equal(machineOf({ paneId: 'box-1/t7' }), 'box-1');
  // 휴대폰 줄: 이 PC 세션에는 machine 칸이 생기지 않는다
  const local = rowOf({ sessionId: 's1', name: 'a', kind: 'claude', state: 'ready', machine: null });
  assert.ok(!('machine' in local));
  const remote = rowOf({ sessionId: 's2', name: 'b', kind: 'agy', state: 'ready', machine: { name: 'box-1', state: 'connected', cwd: 'box-1:~/p' } });
  assert.deepEqual(remote.machine, { name: 'box-1', state: 'connected', cwd: 'box-1:~/p' });
  // 판 요약: 기계 관리가 없거나 이 PC 세션이면 null
  assert.deepEqual(machineSummary({ machines: null }, { paneId: 't1' }), { machine: null });
});

test('P447 기계 이름·ssh 대상 규칙(ID에 들어가므로 짧은 [a-z0-9-])', () => {
  assert.equal(machineNameError('box-1', []), null);
  for (const bad of ['Box', 'a', '-x', 'x_y', 'x.y', 'x/y', 'x:y', 'a'.repeat(25), '']) assert.ok(machineNameError(bad, []), bad);
  for (const r of ['local', 'this', 'pc']) assert.ok(machineNameError(r, []), r);
  assert.ok(machineNameError('box-1', ['box-1']));
  assert.equal(sshTargetError('box'), null);
  assert.equal(sshTargetError('me@box.example'), null);
  for (const bad of ['-oProxyCommand=x', 'a b', 'a;b', '', 'a\nb']) assert.ok(sshTargetError(bad), bad);
});

test('P447 원격은 AGY만: 셸·명령·다른 하네스는 거절', () => {
  assert.deepEqual([...REMOTE_KINDS], ['agy']);
  assert.equal(remoteKindError('agy', {}), null);
  assert.equal(remoteKindError('shell', { shell: true }), 'machineShellOnly');
  assert.equal(remoteKindError('agy', { command: ['bash'] }), 'machineNoCommand');
  for (const k of ['claude', 'codex', 'omo', 'hermes']) assert.equal(remoteKindError(k, {}), 'machineAgyOnly', k);
});

test('P447 원격 env: 로그인 env만, 판·hc·ssh 변수와 Windows env는 넘기지 않는다', () => {
  const login = { PATH: '/home/u/.local/bin:/usr/bin', HOME, LANG: 'ko_KR.UTF-8', SHELL: '/bin/bash', USER: 'u', HC_SESSION: 'x', ATRIUM_PORT: '1', HERDR_SESSION: 'y', MTASK_X: '1', SSH_CONNECTION: '1 2 3 4', SSH_AUTH_SOCK: '/tmp/a', XDG_SESSION_ID: '9', _: '/usr/bin/env', SHLVL: '1', OLDPWD: '/', PWD: '/home/u' };
  const env = remoteTermEnv(login);
  assert.equal(env.PATH, login.PATH);
  assert.equal(env.HOME, HOME);
  assert.equal(env.LANG, 'ko_KR.UTF-8');
  assert.equal(env.TERM, 'xterm-256color');
  for (const k of ['HC_SESSION', 'ATRIUM_PORT', 'HERDR_SESSION', 'MTASK_X', 'SSH_CONNECTION', 'SSH_AUTH_SOCK', 'XDG_SESSION_ID', '_', 'SHLVL', 'OLDPWD', 'PWD']) assert.ok(!(k in env), k);
  assert.ok(remoteTermEnv({}).LANG, 'LANG이 없으면 UTF-8 기본');
});

test('P447 원격 어댑터: terminal.run의 cwd는 posix 그대로, env는 로그인 env만(이 PC env·키 없음), agy 절대 경로', async () => {
  const fake = await startFakeHc();
  const login = { PATH: '/home/u/.local/bin:/usr/bin', HOME, LANG: 'en_US.UTF-8', SHELL: '/bin/bash' };
  const a = new RemoteHcAdapter({ machine: 'box-1', session: 'p447-unit', endpoint: fake.pipe, loginEnv: login, agyPath: '/home/u/.local/bin/agy' });
  const winOnly = ['SystemRoot', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'ComSpec', 'PATHEXT', 'ATRIUM_PORT', 'ATRIUM_SESSION_ID', 'HC_SESSION'];
  try {
    await a.probe();
    const ws = await a.createWorkspace({ cwd: '/home/u/p/a', label: 'r1', env: { ATRIUM_PORT: '48000', SystemRoot: 'C:\\Windows' }, keys: ['DEMO_KEY'] });
    const t = fake.terms.get(ws.paneId);
    assert.equal(t.cwd, '/home/u/p/a', 'cwd는 Windows 경로로 바뀌지 않는다');
    for (const k of winOnly) assert.ok(!(k in t.env), k);
    assert.equal(t.env.PATH, login.PATH);
    assert.equal(t.env.TERM, 'xterm-256color');
    assert.ok(!JSON.stringify(t.argv).includes('keys-run'), '키 감싸개 없음');
    assert.deepEqual((await a.agentKinds()).map((k) => k.kind), ['agy']);
    const run = await a.runAgent({ name: 'r2', argv: ['/home/u/.local/bin/agy', '--model', 'm'], cwd: '/home/u/p/b', env: { ATRIUM_SESSION_ID: 'x', USERPROFILE: 'C:\\Users\\x' }, kind: 'agy', keys: ['DEMO_KEY'] });
    const t2 = fake.terms.get(run.address);
    assert.equal(t2.cwd, '/home/u/p/b');
    for (const k of winOnly) assert.ok(!(k in t2.env), k);
    assert.deepEqual(t2.argv, ['/home/u/.local/bin/agy', '--model', 'm']);
    // 원격 hc 수명은 기계 관리가 쥔다(판의 터미널 끄기·올리기가 원격 hc를 건드리지 않는다)
    assert.equal((await a.stopServer()).stopped, false);
    assert.equal((await a.upgrade()).upgraded, false);
  } finally { await fake.close(); }
});

// 흉내 어댑터(라우터 시험)
class FakeAdapter extends EventEmitter {
  constructor(tag) { super(); this.tag = tag; this.connected = true; this.calls = []; }
  async snapshot() { return { workspaces: [{ workspaceId: 'hw-1' }], panes: [{ paneId: 't1', workspaceId: 'hw-1' }] }; }
  async listAgents() { return [{ paneId: 't1', workspaceId: 'hw-1' }]; }
  async createWorkspace(o) { this.calls.push(['createWorkspace', o]); return { paneId: 't2', workspaceId: 'hw-2' }; }
  async getPane(id) { this.calls.push(['getPane', id]); return { paneId: id }; }
  async readScreen(id) { this.calls.push(['readScreen', id]); return 'x'; }
  async paneKeys(id, k) { this.calls.push(['paneKeys', id, k]); return true; }
  startEvents() { this.calls.push(['startEvents']); }
  stopEvents() {}
}

test('P447 라우터: 기계가 없으면 이 PC 어댑터에 그대로 넘긴다(ID·인자를 바꾸지 않는다)', async () => {
  const local = new FakeAdapter('local');
  const r = new MachineRouter(local);
  assert.deepEqual(await r.snapshot(), await local.snapshot());
  assert.deepEqual(await r.listAgents(), await local.listAgents());
  const o = { cwd: 'C:/Workspace/a', label: 'x', env: { A: '1' } };
  const w = await r.createWorkspace(o);
  assert.deepEqual(w, { paneId: 't2', workspaceId: 'hw-2' });
  assert.deepEqual(local.calls.at(-1), ['createWorkspace', o]);
  await r.getPane('t9');
  assert.deepEqual(local.calls.at(-1), ['getPane', 't9']);
  assert.equal(r.paneOffline('t9'), false);
  assert.equal(r.tag, 'local', '모르는 속성도 이 PC 어댑터로');
});

test('P447 라우터: 원격 ID에 기계를 붙이고, 통로가 끊기면 그 패널은 오프라인(닫지 않음), 다시 서면 다시 맞춘다', async () => {
  const local = new FakeAdapter('local');
  const remote = new FakeAdapter('remote');
  const r = new MachineRouter(local);
  let link = true;
  const seen = [];
  r.on('machine', (e) => seen.push(e));
  r.addMachine('box-1', remote, { link: () => link });
  const w = await r.createWorkspace({ machine: 'box-1', cwd: '/home/u/p', label: 'r1' });
  assert.deepEqual(w, { paneId: 'box-1/t2', workspaceId: 'box-1/hw-2' });
  assert.ok(!('machine' in remote.calls.find((c) => c[0] === 'createWorkspace')[1]), '원격 어댑터에는 기계 이름을 넘기지 않는다');
  await r.readScreen('box-1/t2');
  assert.deepEqual(remote.calls.at(-1), ['readScreen', 't2']);
  const snap = await r.snapshot();
  assert.ok(JSON.stringify(snap).includes('"box-1/t1"'));
  assert.deepEqual(tagIds('box-1', { paneId: 't1', raw: { paneId: 't1' } }), { paneId: 'box-1/t1', raw: { paneId: 't1' } });
  assert.equal(r.paneOffline('box-1/t2'), false);
  link = false; r.linkChanged('box-1', false);
  assert.equal(r.paneOffline('box-1/t2'), true, '통로가 끊기면 오프라인');
  assert.equal(r.machineConnected('box-1'), false);
  assert.equal(r.paneOffline('t1'), false, '이 PC 패널은 상관없다');
  link = true; r.linkChanged('box-1', true);
  assert.deepEqual(seen, [{ name: 'box-1', connected: false }, { name: 'box-1', connected: true }]);
  r.removeMachine('box-1');
  assert.equal(r.paneOffline('box-1/t2'), true, '떼어 낸 기계의 패널도 오프라인(닫지 않음)');
  await assert.rejects(() => r.readScreen('box-1/t2'), (e) => e.code === 'unreachable');
});

test('P447 판의 resync는 오프라인 원격 패널을 "패널 없음"으로 닫지 않는다(소스 불변식)', () => {
  const src = fs.readFileSync(path.join(HERE, '..', 'src', 'backend.mjs'), 'utf8');
  assert.match(src, /paneOffline\(s\.paneId\)/);
  assert.match(src, /machine offline/);
});

test('P447 빈 원격 워크스페이스를 이 PC 폴더가 없다고 치우지 않는다, 통로가 끊겨 온 소켓 오류가 판을 흔들지 않는다(소스 불변식)', () => {
  const wt = fs.readFileSync(path.join(HERE, '..', 'src', 'worktrees.mjs'), 'utf8');
  assert.match(wt, /workspaces\(\)\.filter\(\(w\) => !isRemoteKey\(w\.key\)\)/);
  const rpc = fs.readFileSync(path.join(HERE, '..', 'src', 'hc', 'rpc.mjs'), 'utf8');
  assert.match(rpc, /if \(this\.listenerCount\('error'\)\) this\.emit\('error', e\)/);
});

test('P447 판은 원격 신뢰 질문에 키를 보내지 않는다(원격 모듈에 키 보내기가 없다)', () => {
  const dir = path.join(HERE, '..', 'src', 'remote');
  for (const f of fs.readdirSync(dir)) {
    const src = fs.readFileSync(path.join(dir, f), 'utf8').replace(/\/\/[^\n]*/g, '');
    for (const bad of ['paneKeys(', 'sendKeys(', 'sendText(', 'pastePrompt(', 'prompt(']) {
      if (f === 'router.mjs') continue; // 라우터는 이름만 넘긴다(PANE_METHODS·TARGET_METHODS)
      assert.ok(!src.includes(bad), `${f}: ${bad}`);
    }
  }
  // spawnRemote는 신뢰를 예측하지 않고(needsTrust null) 첫 지시만 대기열에 넣는다(대기열은 ready 뒤에 보낸다)
  const board = fs.readFileSync(path.join(dir, 'board.mjs'), 'utf8');
  assert.match(board, /needsTrust: null, reason: 'remote'/);
});

test('P447 통로: 127.0.0.1에만 묶고 -R 없음, 포워딩 실패면 끝, BatchMode', () => {
  const a = tunnelArgs('box', 51234, '/home/u/.atrium-remote/b/run/herdr-core/b.sock');
  assert.ok(a.includes('-N'));
  const i = a.indexOf('-L');
  assert.equal(a[i + 1], '127.0.0.1:51234:/home/u/.atrium-remote/b/run/herdr-core/b.sock');
  assert.ok(!a.includes('-R') && !a.includes('-D'));
  assert.ok(a.join(' ').includes('ExitOnForwardFailure=yes'));
  assert.ok(SSH_OPTS.join(' ').includes('BatchMode=yes'));
  assert.equal(a.at(-1), 'box');
  assert.equal(a.at(-2), '--', '대상 앞에 --');
  assert.equal(sshFailureOf('Host key verification failed.', 255), 'hostKey');
  assert.equal(sshFailureOf('Permission denied (publickey,password).', 255), 'auth');
});

// 흉내 ssh: 원격 셸 대신 줄 종류만 보고 답한다
function fakeRun({ hcVersion = HC_LINUX_PIN.version } = {}) {
  const lines = [];
  const run = async (target, line) => {
    lines.push(line);
    if (line.includes(PROBE_MARK)) return { code: 0, out: `os=Linux\narch=x86_64\ncpus=4\ncpu=x\nhome=${HOME}\nagy=${HOME}/.local/bin/agy\nhc=herdr-core ${hcVersion}\n${PROBE_MARK}\nPATH=/usr/bin\0HOME=${HOME}\0`, err: '' };
    return { code: 0, out: '{"running":true}\n', err: '' };
  };
  return { run, lines };
}
const memStore = () => { const m = new Map(); return { getMeta: (k) => m.get(k), setMeta: (k, v) => m.set(k, v) }; };
class FakeTunnel extends EventEmitter { constructor() { super(); this.state = 'idle'; } start() { this.state = 'up'; this.emit('state', this.view()); } stop() { this.state = 'stopped'; } kick() {} view() { return { state: this.state, port: 1, pid: 2 }; } }
function machinesFor({ enabled = true, hcVersion, live = 0, sessions = 0 } = {}) {
  const fr = fakeRun({ hcVersion });
  const local = new FakeAdapter('local');
  const router = new MachineRouter(local);
  const made = [];
  const mg = new RemoteMachines({
    store: memStore(), router, session: 'p447-unit', dataDir: null, sessionsOn: () => Array.from({ length: sessions }), enabled: () => enabled, run: fr.run,
    makeTunnel: () => new FakeTunnel(),
    makeAdapter: () => { const a = new FakeAdapter('remote'); a.call = async (m) => (m === 'terminal.list' ? { terminals: Array.from({ length: live }, () => ({ state: 'live' })) } : {}); made.push(a); return a; },
  });
  return { mg, fr, router, made };
}

test('P447 스위치 꺼짐(기본): 판이 뜰 때 ssh를 하나도 부르지 않고, 기계 API·띄우기는 안내로 거절', async () => {
  const { mg, fr } = machinesFor({ enabled: false });
  mg.store.setMeta('remoteMachines', [{ name: 'box-1', target: 'box', addedAt: 1 }]);
  mg.start();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(fr.lines.length, 0);
  assert.deepEqual(mg.view(), []);
  assert.equal(mg.stateOf('box-1'), 'off');
  await assert.rejects(() => mg.test('box'), (e) => e.key === 'machinesOff');
  await assert.rejects(() => mg.add({ name: 'box-2', target: 'box' }), (e) => e.key === 'machinesOff');
  mg.stop();
});

test('P447 고정 버전과 다른 원격 hc는 끄지 않고 행에 보인다, 스위치를 끄면 통로만 닫고 다시 켜면 다시 잇는다', async () => {
  const { mg, fr, router } = machinesFor({ hcVersion: '0.1.19' });
  mg.store.setMeta('remoteMachines', [{ name: 'box-1', target: 'box', addedAt: 1 }]);
  mg.start();
  await mg.connect('box-1');
  const row = mg.view()[0];
  assert.equal(row.hcVersion, '0.1.19');
  assert.equal(row.versionMismatch, true);
  assert.ok(!fr.lines.some((l) => l.includes('server stop')), '버전이 달라도 원격 hc를 끄지 않는다');
  assert.ok(!fr.lines.some((l) => /\brm -rf?\b/.test(l)), '원격 폴더를 지우지 않는다');
  assert.equal(router.machineConnected('box-1'), true);
  mg.setEnabled(false);
  assert.equal(router.machineConnected('box-1'), false);
  assert.equal(mg.stateOf('box-1'), 'off');
  assert.ok(!fr.lines.some((l) => l.includes('server stop')), '끄기도 원격 hc·agy를 끄지 않는다');
  mg.setEnabled(true);
  await mg.connect('box-1');
  assert.equal(router.machineConnected('box-1'), true);
  mg.stop();
});

test('P447 지우기·올리기: 판 세션이 있으면 지우기 거절, 산 터미널이 있으면 확인 없이 올리기·hc 끄기 거절, 원격 폴더는 남긴다', async () => {
  const a = machinesFor({ sessions: 1 });
  a.mg.store.setMeta('remoteMachines', [{ name: 'box-1', target: 'box', addedAt: 1 }]);
  a.mg.start(); await a.mg.connect('box-1');
  await assert.rejects(() => a.mg.remove('box-1'), (e) => e.key === 'machineHasSessions');
  a.mg.stop();
  const b = machinesFor({ live: 2 });
  b.mg.store.setMeta('remoteMachines', [{ name: 'box-1', target: 'box', addedAt: 1 }]);
  b.mg.start(); await b.mg.connect('box-1');
  await assert.rejects(() => b.mg.upgrade('box-1'), (e) => e.key === 'machineBusy' && e.live === 2);
  await assert.rejects(() => b.mg.remove('box-1', { stopHc: true }), (e) => e.key === 'machineBusy');
  const r = await b.mg.remove('box-1');
  assert.equal(r.keptDir, true);
  assert.equal(r.stopped, null);
  assert.ok(!b.fr.lines.some((l) => l.includes('server stop') || /\brm -rf?\b/.test(l)));
  b.mg.stop();
});
