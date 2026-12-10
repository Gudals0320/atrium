// P454: 원격 하위가 부모 폴더와 맞물린다. 불변식:
//   이 PC 부모가 띄운 원격 하위는 부모의 상자(워크스페이스)에 놓이고, 워크스페이스 키가 이 PC 것이어도 원격 세션은 패널 ID로 알아본다
//   (잠재우기 제외·세션 git/진행 메모 건너뛰기·앞문 기계 판정·주 포트 거절·사용량 기계 칸·착지 판정 그대로), 워크트리 상자 맞추기가 원격 노드를 옮기지 않는다,
//   --cwd 없는 기본 자리 세 갈래(경로 대응 → 저장소면 원격 워크트리 → 원격 홈 + 경고), 스위치 꺼짐이면 이 PC 동작은 그대로
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { EventEmitter } from 'node:events';
import { Store } from '../src/store.mjs';
import { deriveState, newRuntime } from '../src/state.mjs';
import { workspaceOf } from '../src/git.mjs';
import { DeliveryQueue } from '../src/delivery.mjs';
import { Branch } from '../src/branch.mjs';
import { Lander } from '../src/land.mjs';
import { Sleeper } from '../src/sleep.mjs';
import { Backend } from '../src/backend.mjs';
import * as ops from '../src/canvas-ops.mjs';
import { pathKey, normPath } from '../src/workspaces.mjs';
import { attachWorktrees } from '../src/worktrees.mjs';
import { overlaps } from '../src/canvas.mjs';
import { remoteBoxOf, machineOf, remoteGuideText } from '../src/remote/board.mjs';
import { sessionMachine, normPaths, mapToRemote, mapToLocal, parseMounts, matchShares, localPathOf } from '../src/remote/machines.mjs';
import { parseShares } from '../src/remote/shares.mjs';
import { RemoteMachines } from '../src/remote/manager.mjs';
import { MachineRouter } from '../src/remote/router.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = (f) => fs.readFileSync(path.join(HERE, '..', 'src', f), 'utf8');
const tmp = (p = 'mtask-p454-') => fs.mkdtempSync(path.join(os.tmpdir(), p));
const G = (dir, ...a) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...a], { encoding: 'utf8', windowsHide: true }).trim();
const slash = (p) => String(p).split(path.sep).join('/');
function repo() {
  const dir = tmp();
  G(dir, 'init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(dir, 'a.txt'), 'a\n');
  G(dir, 'add', '.'); G(dir, 'commit', '-q', '-m', 'init');
  return dir;
}

// ---------- 순수 ----------
test('P454 경로 대응: 이 PC 폴더는 드라이브 절대 경로(대소문자 무시), 원격은 절대 posix(~ 없음), 가장 긴 뿌리가 이긴다, 아래 경로를 옮긴다', () => {
  const P = normPaths([
    { local: 'D:\\w\\share\\', remote: '/mnt/desk/share/', ro: true },
    { local: 'd:/W/share/deep', remote: '/srv/deep' },
    { local: 'relative', remote: '/x' }, { local: 'C:/a/../b', remote: '/x' }, { local: 'C:/c', remote: '~/c' }, { local: 'C:/c', remote: 'rel' },
  ]);
  assert.deepEqual(P, [{ local: 'D:/w/share', remote: '/mnt/desk/share', ro: true }, { local: 'D:/W/share/deep', remote: '/srv/deep', ro: false }]);
  assert.deepEqual(mapToRemote(P, 'd:\\W\\SHARE\\proj\\x'), { row: P[0], remote: '/mnt/desk/share/proj/x', ro: true });
  assert.equal(mapToRemote(P, 'D:/w/share/deep/q').remote, '/srv/deep/q', '가장 긴 뿌리');
  assert.equal(mapToRemote(P, 'D:/w/share').remote, '/mnt/desk/share');
  assert.equal(mapToRemote(P, 'D:/w/sharex'), null, '이름이 같게 시작할 뿐인 폴더는 아니다');
  assert.equal(mapToRemote([], 'D:/w/share'), null);
  assert.equal(mapToLocal(P, '/mnt/desk/share/proj').local, 'D:/w/share/proj');
  assert.equal(mapToLocal(P, '/mnt/Desk/share/proj'), null, '리눅스 쪽은 대소문자를 가린다');
  assert.equal(localPathOf('/home/u'), null);
});

test('P454 찾은 대응: 서버가 이 PC(주소·이름·addr=)이고 공유 이름이 같은 SMB 마운트만, 관리 공유($)는 빼고, 하위 경로를 옮긴다', () => {
  const mounts = parseMounts([
    '//10.0.0.5/data /mnt/d cifs ro,relatime,addr=10.0.0.5 0 0',
    '//pc-a/Proj/sub /mnt/my\\040proj smb3 rw,addr=10.0.0.5 0 0',
    '//10.0.0.9/data /mnt/other cifs ro 0 0',
    '//10.0.0.5/C$ /mnt/c cifs ro 0 0',
    '/dev/sda1 / ext4 rw 0 0',
  ].join('\n'));
  assert.equal(mounts.length, 4);
  assert.equal(mounts[1].mount, '/mnt/my proj');
  const shares = parseShares(JSON.stringify([{ Name: 'data', Path: 'E:\\data' }, { Name: 'proj', Path: 'E:\\p' }, { Name: 'C$', Path: 'C:\\' }, { Name: 'IPC$', Path: '' }]));
  assert.deepEqual(parseShares(JSON.stringify({ Name: 'one', Path: 'C:\\one' })), [{ name: 'one', path: 'C:\\one' }], '공유가 하나면 PowerShell이 객체 하나를 낸다');
  assert.deepEqual(parseShares('not json'), []);
  const found = matchShares({ mounts, shares, hosts: ['10.0.0.5', 'pc-a'] });
  assert.deepEqual(found.map((f) => [f.local, f.remote, f.ro]), [['E:/data', '/mnt/d', true], ['E:/p/sub', '/mnt/my proj', false]]);
  assert.deepEqual(matchShares({ mounts, shares, hosts: ['10.0.0.77'] }), [], '서버가 이 PC가 아니면 없다');
});

test('P454 찾기·저장: 스위치 켜짐·연결됨에서만, 원격 /proc/mounts만 읽고 더하지 않는다(사람이 행마다 더한다), 기계를 지우면 대응도 지운다', async () => {
  const m = new Map();
  const store = { getMeta: (k) => m.get(k), setMeta: (k, v) => m.set(k, v) };
  const router = new MachineRouter({ on() {} });
  let connected = true;
  router.machineConnected = () => connected;
  const lines = [];
  const mg = new RemoteMachines({ store, router, session: 'p454-unit', dataDir: null, enabled: () => true, run: async (t, line) => { lines.push(line); return { code: 0, out: '//10.0.0.5/data /mnt/d cifs ro 0 0\n', err: '' }; }, shares: async () => [{ name: 'data', path: 'E:\\data' }], hosts: () => ['10.0.0.5'] });
  mg.on_ = true;
  store.setMeta('remoteMachines', [{ name: 'box', target: 'box', addedAt: 1 }]);
  const r = await mg.findPaths('box');
  assert.deepEqual(lines, ['cat /proc/mounts']);
  assert.deepEqual(r.found.map((f) => [f.local, f.remote, f.ro, f.added]), [['E:/data', '/mnt/d', true, false]]);
  assert.deepEqual(mg.pathsOf('box'), [], '찾기는 더하지 않는다');
  mg.setPaths('box', [{ local: r.found[0].local, remote: r.found[0].remote, ro: true }]);
  assert.equal((await mg.findPaths('box')).found[0].added, true);
  assert.deepEqual(mg.view()[0].paths, [{ local: 'E:/data', remote: '/mnt/d', ro: true }]);
  connected = false;
  await assert.rejects(() => mg.findPaths('box'), (e) => e.key === 'machineOffline');
  mg.on_ = false;
  await assert.rejects(() => mg.findPaths('box'), (e) => e.key === 'machinesOff');
  mg.on_ = true;
  await mg.remove('box');
  assert.deepEqual((m.get('remoteMachinePaths') || {}).box, undefined);
});

// ---------- 키가 이 PC 것이어도 원격 세션은 원격이다 ----------
const REMOTE = { sessionId: 'r1', name: 'rk', kind: 'agy', paneId: 'box-1/t3', workspaceKey: 'c:/repo/.git', cwd: '/mnt/desk/repo', rt: { hooked: false, term: {}, agent: {} } };
const LOCAL = { sessionId: 'l1', name: 'lead', kind: 'claude', paneId: 't2', workspaceKey: 'c:/repo/.git', cwd: 'C:/repo', rt: { hooked: true, term: {}, agent: {} } };

test('P454 원격 세션 알아보기: 패널 ID가 먼저(이 PC 키여도 원격), 이 PC 세션은 키·패널 모두 이 PC', () => {
  assert.equal(sessionMachine(REMOTE), 'box-1');
  assert.equal(machineOf(REMOTE), 'box-1');
  assert.equal(sessionMachine(LOCAL), null);
  assert.equal(sessionMachine({ paneId: null, workspaceKey: 'box-1:/home/u/x' }), 'box-1', '부모 없이 띄운 원격 세션(원격 상자)');
  assert.equal(sessionMachine({ paneId: '1:2', workspaceKey: 'c:/x' }), null, '옛 herdr 패널');
  for (const f of ['remote/board.mjs', 'remote/remote-wt-board.mjs', 'branch.mjs', 'work-units.mjs', 'land.mjs', 'worktrees.mjs']) assert.match(SRC(f), /sessionMachine/, f + ': 한 도우미');
  assert.ok(!/machineOfKey\(s\.workspaceKey\) \|\| machineOfPane/.test(SRC('work-units.mjs')), '키를 먼저 보는 옛 판정이 남지 않았다');
});

test('P454 잠재우기: 원격 세션은 키가 이 PC 것이어도 원격으로 알아본다(P455가 원격 잠재우기를 그 기계로 한다), 이 PC 세션은 그대로', () => {
  assert.equal(Sleeper.prototype.machineOf.call({}, REMOTE), 'box-1');
  assert.equal(Sleeper.prototype.machineOf.call({}, { ...REMOTE, machine: undefined }), 'box-1', 'machine 칸이 없어도(판을 다시 띄운 뒤) 패널로');
  assert.equal(Sleeper.prototype.machineOf.call({}, LOCAL), null);
});

test('P454 세션 git·대화 기록·진행 메모: 원격 세션은 키가 이 PC 것이어도 이 PC에서 재지 않는다(소스 불변식)', () => {
  const be = SRC('backend.mjs');
  assert.match(be, /if \(!cwd \|\| machineOf\(s\)\) return; \/\/ P447/);
  assert.match(be, /transcriptPath: machineOf\(s\) \? null/);
  assert.match(be, /!out\.git && !machineOf\(s\)/);
  const wu = SRC('work-units.mjs');
  assert.match(wu, /if \(sessionMachine\(s\)\) return \{ path:/);
});

test('P454 앞문 기계 판정·주 포트 거절: 원격 세션은 키가 이 PC 것이어도 그 기계 앞문으로만', () => {
  const br = Object.create(Branch.prototype);
  const sessions = new Map([[REMOTE.sessionId, { ...REMOTE, origin: 'board', lang: 'en' }], [LOCAL.sessionId, { ...LOCAL, origin: 'board', lang: 'en' }]]);
  br.b = { apiToken: 'api', sessions, cfg: { terminalSession: 's', port: 1 }, store: { addEvent: () => {}, links: () => [] }, log: () => {}, features: null };
  const h = (sid, tok) => ({ 'x-mt-session': sid, authorization: `Bearer ${tok}` });
  assert.ok(br.remoteAuth(h('r1', br.remoteToken('r1')), 'me', 'box-1').s);
  assert.equal(br.remoteAuth(h('r1', br.remoteToken('r1')), 'me', 'box-2').error.code, 'wrong_machine');
  assert.equal(br.remoteAuth(h('l1', br.remoteToken('l1')), 'me', 'box-1').error.code, 'wrong_machine');
  assert.equal(br.auth(h('r1', br.token('r1')), 'me').error.code, 'remote_session', '주 포트는 원격 세션을 받지 않는다');
});

test('P454 사용량 기계 칸: 원격 세션의 usage-report는 키가 이 PC 것이어도 그 기계 칸으로', () => {
  const calls = [];
  const fake = { units: { stops: { noteCommand() {} } }, b: { sessions: new Map(), usage: { report: (...a) => { calls.push(a); return { ok: true }; } } } };
  const body = { kind: 'agy', input: {} };
  Branch.prototype.dispatch.call(fake, 'usage-report', REMOTE, body);
  Branch.prototype.dispatch.call(fake, 'usage-report', LOCAL, body);
  assert.equal(calls[0][3].machine, 'box-1');
  assert.equal(calls[1][3].machine, null);
});

test('P454 착지 판정: 착지하지 않은 원격 하위는 키가 부모 것이어도 판정하지 않는다(부모에게), 착지한 원격 워크트리와 이 PC 하위는 그대로 판정한다', async () => {
  const seen = [];
  const m = new Lander({ remoteWt: { landingOf: (c) => (c.landed ? { dir: 'C:/land', ws: 'c:/repo/.git', root: 'C:/repo', remote: {} } : null) }, sessions: new Map(), store: { addEvent: () => {} }, log: () => {} }, { nameOf: () => 'lead' });
  m.wsRoot = (ws) => { seen.push(ws); return 'C:/repo'; };
  m.config = () => ({ config: { target: 'dev', push: false }, problems: [], ignored: [] });
  const unit = { id: 'u1', origin: 'child', from: 'l1', to: 'r1' };
  assert.equal(await m.planFor(REMOTE, unit), null);
  assert.deepEqual(seen, [], '원격 posix 폴더로 이 PC 저장소를 재지 않는다');
  assert.notEqual(await m.planFor({ ...REMOTE, landed: true }, unit), null, 'P450 착지');
  assert.notEqual(await m.planFor(LOCAL, unit), null, '이 PC 하위');
});

// ---------- 상자 ----------
function boxBoard() {
  const store = new Map();
  const b = { sessions: new Map(), store: { getWorkspace: (k) => store.get(k) || null }, machines: { pathsOf: () => b.paths }, paths: [] };
  return { b, store };
}
test('P454 원격 하위의 상자: 이 PC 부모면 부모의 워크스페이스(--cwd·--worktree를 줘도), 부모 없는 원격 세션은 경로 대응 안이면 그 이 PC 폴더, 아니면 원격 상자', async () => {
  const { b, store } = boxBoard();
  store.set('c:/repo/.git', { key: 'c:/repo/.git', kind: 'repo', root: 'C:/repo' });
  b.sessions.set('l1', LOCAL);
  for (const cwd of ['/home/u', '/mnt/desk/x', '/home/u/.atrium-remote/s/repos/repo-wt/w']) {
    assert.deepEqual(await remoteBoxOf(b, { parentSessionId: 'l1', branch: { role: 'w' } }, { machine: 'box-1', cwd }), { key: 'c:/repo/.git', kind: 'repo', root: 'C:/repo' });
  }
  const local = tmp('mtask-p454-mapped-');
  b.paths = [{ local: slash(local), remote: '/mnt/desk/m', ro: true }];
  const ws = await workspaceOf(local);
  assert.equal((await remoteBoxOf(b, {}, { machine: 'box-1', cwd: '/mnt/desk/m' })).key, ws.key, '새 세션 창: 대응 안 폴더');
  assert.equal((await remoteBoxOf(b, {}, { machine: 'box-1', cwd: '/mnt/desk/m/only/remote' })).key, ws.key, '원격에만 있는 하위 폴더도 대응 행의 이 PC 폴더 상자로(실시험에서 찾음)');
  assert.equal((await remoteBoxOf(b, {}, { machine: 'box-1', cwd: '/home/u/p' })).key, 'box-1:/home/u/p', '대응 밖은 원격 상자 그대로');
  b.paths = [{ local: 'Q:/no/such/folder', remote: '/mnt/desk/m', ro: true }];
  assert.equal((await remoteBoxOf(b, {}, { machine: 'box-1', cwd: '/mnt/desk/m' })).key, 'box-1:/mnt/desk/m', '이 PC에 없는 폴더면 원격 상자');
  b.sessions.set('r1', REMOTE);
  assert.equal((await remoteBoxOf(b, { parentSessionId: 'r1', branch: {} }, { machine: 'box-1', cwd: '/home/u' })).key, 'box-1:/home/u', '원격 부모(P449: 띄울 수 없다)는 부모 상자로 넣지 않는다');
  const src = SRC('remote/board.mjs');
  assert.match(src, /const ws = await remoteBoxOf\(b, p, \{ machine, cwd \}\)/);
  assert.match(src, /placeSpawn\(b, s, \{ branch: p\.branch \? \{ \.\.\.p\.branch, worktree: null \} : null/, '원격 워크트리 하위도 워크트리 없는 하위처럼 놓는다');
});

// 자리(P8·P350·P362): 가짜 판은 p350.test.mjs와 같은 꼴
function canvasBoard() {
  const tmpd = () => tmp('mtask-p454c-');
  const b = new Backend({ quietMs: 600000, port: 0, logDir: tmpd() });
  b.store = new Store(path.join(tmpd(), 'board.db'));
  b.sessions = new Map(); b.api = { broadcast: () => {} }; b.log = () => {}; b.touch = () => {}; b.broadcastWorkspaces = () => {}; b.bus ??= new EventEmitter();
  const REPO = 'C:/repo';
  const key = pathKey(REPO + '/.git');
  b.store.insertWorkspace({ key, kind: 'repo', root: normPath(REPO), createdAt: 1 });
  b.store.setWorkspaceAnchor(key, 0, 0);
  const wts = [];
  const OUT = (n) => 'E:/worktrees/C_repo/' + n;
  const porcelain = () => ['worktree ' + REPO, 'HEAD 1', 'branch refs/heads/main', '', ...wts.flatMap((n) => ['worktree ' + OUT(n), 'HEAD 2', 'branch refs/heads/worktree-' + n, ''])].join('\n');
  b.worktrees = attachWorktrees(b, { tickMs: 0, list: async (root) => (normPath(root) === normPath(REPO) ? porcelain() : null), exists: () => true });
  b.branch = new Branch(b);
  let clock = 1000;
  const spawn = (name, { parent = null, cwd = REPO, paneId = 'p-' + name, worktree = null, kind = 'claude', remote = false } = {}) => {
    const branch = parent ? { role: 'w', depth: 2, by: parent.sessionId, at: clock, order: b.branch.nextOrder(parent.sessionId), worktree, ...(worktree ? { wtHome: 1 } : {}) } : null;
    const s = { sessionId: 'id-' + name, name, kind, workspaceKey: key, cwd, paneId, rt: newRuntime({ kind }), origin: 'board', createdAt: clock++, parentSessionId: parent ? parent.sessionId : null };
    b.sessions.set(s.sessionId, s); b.store.insertSession({ ...s, permissionMode: 'manual', runtime: s.rt });
    if (branch) b.branch.noteChild(s.sessionId, branch);
    // spawnRemote 순서 그대로(원격이면 worktree 없는 하위처럼, 영역 없음)
    ops.placeSpawn(b, s, { branch: remote && branch ? { ...branch, worktree: null } : branch, worktree: remote ? null : worktree, area: remote ? '' : b.worktrees.areaOf(key, cwd) });
    ops.settleRegions(b, 'spawn');
    return s;
  };
  return { b, key, wts, OUT, spawn };
}
const nodeOf = (b, s) => b.store.nodes().find((n) => n.session_id === s.sessionId);
const clashes = (b) => { const ns = b.store.nodes(); const out = []; for (let i = 0; i < ns.length; i++) for (let j = i + 1; j < ns.length; j++) if (overlaps(ns[i], ns[j], -1)) out.push(ns[i].session_id + '|' + ns[j].session_id); return out; };

test('P454 자리: 원격 하위는 이 PC 하위와 같은 자리(부모 오른쪽 열)에 서고, 형제와 겹치지 않고, 워크트리 상자 맞추기가 옮기지 않는다', async () => {
  const pc = canvasBoard();
  const lead = pc.spawn('lead');
  const a = pc.spawn('a', { parent: lead });
  const rc = canvasBoard();
  const lead2 = rc.spawn('lead');
  const ra = rc.spawn('ra', { parent: lead2, cwd: '/mnt/desk/repo', paneId: 'box-1/t3', kind: 'agy', remote: true });
  const pn = nodeOf(pc.b, a), rn = nodeOf(rc.b, ra);
  assert.deepEqual([rn.x, rn.y, rn.w, rn.h, rn.area || ''], [pn.x, pn.y, pn.w, pn.h, pn.area || ''], '이 PC 하위와 같은 자리');
  const rb = rc.spawn('rb', { parent: lead2, cwd: '/home/u', paneId: 'box-1/t4', kind: 'agy', remote: true });
  const rw = rc.spawn('rw', { parent: lead2, cwd: '/home/u/.atrium-remote/s/repos/repo-wt/rw', paneId: 'box-1/t5', kind: 'agy', remote: true, worktree: 'rw' });
  assert.deepEqual(clashes(rc.b), []);
  const before = rc.b.store.nodes().map((n) => [n.session_id, n.x, n.y, n.area || '']);
  rc.wts.push('rw'); // P450 착지 워크트리(브랜치 worktree-rw)가 이 PC에 생겼다
  await rc.b.worktrees.sync('t');
  const after = rc.b.store.nodes().filter((n) => [ra, rb, rw].some((s) => s.sessionId === n.session_id)).map((n) => [n.session_id, n.x, n.y, n.area || '']);
  assert.deepEqual(after, before.filter((r) => [ra, rb, rw].some((s) => s.sessionId === r[0])), '원격 노드는 그대로(착지 워크트리 상자로 끌려가지 않는다)');
});

test('P454 자리: 부모가 이 PC 워크트리 상자에 있으면 원격 하위도 그 상자 안에 서고, 상자 맞추기가 밖으로 빼지 않는다', async () => {
  const { b, wts, OUT, spawn } = canvasBoard();
  wts.push('w1');
  await b.worktrees.sync('t');
  const lead = spawn('lead', { cwd: OUT('w1') });
  await b.worktrees.sync('t');
  const box = nodeOf(b, lead).area;
  assert.ok(box && box.endsWith('w1'), '부모는 워크트리 상자 안');
  const ra = spawn('ra', { parent: lead, cwd: '/mnt/desk/repo', paneId: 'box-1/t3', kind: 'agy', remote: true });
  assert.equal(nodeOf(b, ra).area, box, '부모 상자 안');
  await b.worktrees.sync('t');
  assert.equal(nodeOf(b, ra).area, box, '원격 폴더라고 본 저장소 영역으로 옮기지 않는다');
  assert.deepEqual(clashes(b), []);
});

// ---------- 기본 자리 세 갈래(atrium child --machine, --cwd 없음) ----------
async function board({ dir = repo(), on = true, paths = [] } = {}) {
  const store = new Store(path.join(tmp('mtask-p454db-'), 'board.db'));
  const ws = await workspaceOf(dir);
  try { store.insertWorkspace({ ...ws, createdAt: 1 }); } catch {}
  const home = '/home/u';
  const cfg = { profile: 'dev', terminalSession: 'atrium-dev-p454test', port: 0, dataDir: tmp('mtask-p454data-'), sessionsDir: path.join(dir, 'sessions'), inputQuietMs: 3000, submitConfirmMs: 3000, deliveryMaxWaitMs: 60000, submitRetries: 0 };
  let pane = 1;
  const lookups = [];
  const prepared = [];
  const b = {
    cfg, apiToken: 't', store, sessions: new Map(), bus: new EventEmitter(), killing: new Set(), spawned: [],
    api: { broadcast: () => {} }, log: () => {}, requireTerminal: () => {},
    adapter: { backend: 'hc', connected: true, readScreen: async () => '', machineConnected: () => true },
    machines: { on_: on, session: cfg.terminalSession, get: (n) => (n === 'box' ? { name: 'box', target: 'box' } : null), homeOf: () => home, reposOf: () => [], pathsOf: (n) => { lookups.push(n); return normPaths(paths); } },
    hooked: () => true,
    summary: (s) => { const d = deriveState(s.rt); return { state: d.state, ask: null, error: null }; },
    ensureLink(from, to, patch = {}) { let l = store.linkByPair(from, to); if (!l) { l = { linkId: 'l' + crypto.randomBytes(4).toString('hex'), from, to, role: patch.role ?? null, spawned: !!patch.spawned, observed: false, createdAt: Date.now() }; store.insertLink(l); } return store.getLink(l.linkId); },
    linkEvent(l, kind, text = null, data = null) { return store.addLinkEvent(l.linkId, kind, text, data); },
    broadcastSession() {},
    async spawn(p) {
      b.spawned.push(p);
      const box = p.machine ? await remoteBoxOf(b, p, { machine: p.machine, cwd: p.cwd }) : ws;
      const s = add(p.name, { kind: p.kind || 'agy', parentSessionId: p.parentSessionId || null, cwd: p.cwd, machine: p.machine || null, workspaceKey: box.key, paneId: p.machine ? `${p.machine}/t${pane++}` : 'p-' + p.name });
      if (p.branch) b.branch.noteChild(s.sessionId, p.branch);
      return { sessionId: s.sessionId, trust: { needsTrust: false }, workspaceKey: box.key, workspaceRoot: box.root };
    },
    closeSession(s) { b.sessions.delete(s.sessionId); },
  };
  b.queue = new DeliveryQueue({ store, cfg, view: (sid) => { const s = b.sessions.get(sid); if (!s) return { closed: true }; return { state: deriveState(s.rt).state, agentPresent: true, termConnected: true, lastUserInputAt: 0, closed: false, kind: s.kind, hooked: true }; }, send: async () => {} });
  b.branch = new Branch(b, { readyWaitMs: 30, submitWaitMs: 10, noticeBatchMs: 20 });
  // 원격 워크트리 파기(P450 prepare)는 흉내: 받은 값만 모은다
  b.remoteWt = { prepare: async (parent, o) => { prepared.push(o); return { cwd: `${home}/.atrium-remote/s/repos/x-wt/${o.name}`, rec: { machine: o.machine, name: o.name, root: slash(o.cwd), places: { branch: 'worktree-' + o.name, wt: `${home}/.atrium-remote/s/repos/x-wt/${o.name}` }, base: 'abcdef12', baseBranch: 'main', links: [] }, lines: ['pushed base abcdef12'], display: `box:~/.atrium-remote/s/repos/x-wt/${o.name}` }; }, undo: async () => {}, recOf: (s) => { const i = b.branch.info.get(s.sessionId); return i && i.remoteWt ? i.remoteWt : null; } };
  const add = (name, { kind = 'claude', ...extra } = {}) => {
    const s = { sessionId: crypto.randomUUID(), name, cwd: dir, kind, workspaceKey: ws.key, rt: { hooked: true, term: { status: 'idle' }, agent: {} }, createdAt: Date.now(), closedAt: null, permissionMode: 'manual', paneId: 'p-' + name, lang: 'en', ...extra };
    b.sessions.set(s.sessionId, s);
    store.insertSession({ ...s, agentName: name, settingsPath: '', hookToken: '', runtime: s.rt, origin: 'board' });
    return s;
  };
  return { b, dir, ws, add, lookups, prepared };
}

test('P454 기본 자리 1: 부모 폴더가 경로 대응에 걸리면 그 원격 폴더(아래 경로 그대로)에서, 부모 상자에, 응답에 대응 줄', async () => {
  const dir = repo();
  fs.mkdirSync(path.join(dir, 'sub'));
  const { b, ws, add, prepared } = await board({ dir, paths: [{ local: slash(dir), remote: '/mnt/desk/proj', ro: true }] });
  const lead = add('lead', { cwd: path.join(dir, 'sub') });
  const r = await b.branch.spawnChild(lead, { name: 'rm', machine: 'box', wait: false });
  assert.equal(b.spawned[0].cwd, '/mnt/desk/proj/sub');
  assert.equal(b.spawned[0].machine, 'box');
  assert.equal(prepared.length, 0, '원격 워크트리를 파지 않는다');
  assert.equal(r.workspaceKey, ws.key, '부모 상자');
  assert.equal(r.remotePlace.via, 'map');
  assert.match(r.branchNote, /mapped from the parent folder/);
  assert.equal(r.warning, null);
  const me = b.branch.me(b.sessions.get(r.sessionId)).me;
  assert.equal(me.parentFolder.remote, '/mnt/desk/proj/sub');
  assert.equal(me.parentFolder.readOnly, true);
  assert.match(me.parentFolder.text, /^Parent folder: .*\(this PC\) → box:\/mnt\/desk\/proj\/sub \(read-only\)$/);
});

test('P454 기본 자리 2: 대응이 없고 부모 폴더가 커밋 있는 저장소면 원격 워크트리(이름 = 하위 이름), 커밋 안 한 변경 수를 응답과 me에', async () => {
  const dir = repo();
  fs.writeFileSync(path.join(dir, 'a.txt'), 'changed\n'); fs.writeFileSync(path.join(dir, 'new.txt'), 'n\n');
  const { b, ws, add, prepared } = await board({ dir });
  const lead = add('lead');
  const r = await b.branch.spawnChild(lead, { name: 'rw2', machine: 'box', wait: false });
  assert.equal(prepared.length, 1);
  assert.equal(prepared[0].name, 'rw2', '워크트리 이름은 하위 이름');
  assert.equal(slash(prepared[0].cwd).toLowerCase(), slash(dir).toLowerCase());
  assert.equal(r.worktreeVia, 'remote'); assert.equal(r.worktreeBranch, 'worktree-rw2');
  assert.equal(r.workspaceKey, ws.key);
  assert.equal(r.remotePlace.via, 'worktree'); assert.equal(r.remotePlace.dirty, 2);
  assert.match(r.branchNote, /not visible on box, so this child works in a remote worktree \(branch worktree-rw2\)/);
  assert.match(r.branchNote, /2 uncommitted change\(s\) in the parent folder are not in the remote worktree/);
  const pf = b.branch.me(b.sessions.get(r.sessionId)).me.parentFolder;
  assert.deepEqual(pf.worktree, { root: slash(dir), branch: 'worktree-rw2' });
  assert.match(pf.text, /remote worktree of the parent repo .*branch worktree-rw2 · 2 uncommitted/, '브랜치 이름과 커밋 안 한 변경 줄 사이에 구분(실시험)');
});

test('P454 기본 자리 3: 대응도 저장소(커밋 있는)도 아니면 원격 홈 + 경고 줄, --cwd를 주면 지금과 같다', async () => {
  for (const kind of ['plain', 'nocommit']) {
    const dir = tmp('mtask-p454plain-');
    if (kind === 'nocommit') G(dir, 'init', '-q', '-b', 'main');
    const { b, add, prepared } = await board({ dir });
    const lead = add('lead');
    const r = await b.branch.spawnChild(lead, { name: 'rh' + (kind === 'plain' ? '1' : '2'), machine: 'box', wait: false });
    assert.equal(b.spawned[0].cwd, '/home/u', kind);
    assert.equal(prepared.length, 0);
    assert.equal(r.remotePlace.via, 'home');
    assert.match(r.warning, /is not visible on box \(add a path mapping in Settings > Remote machines, or use --worktree\); started in the remote home/);
    assert.match(b.branch.me(b.sessions.get(r.sessionId)).me.parentFolder.text, /\(this PC\) · not visible on box$/);
  }
  const { b, add, lookups } = await board({ paths: [{ local: 'C:/', remote: '/mnt/c' }] });
  const lead = add('lead');
  const r = await b.branch.spawnChild(lead, { name: 'rc', machine: 'box', cwd: '~/x', wait: false });
  assert.equal(b.spawned[0].cwd, '/home/u/x', '--cwd는 그대로');
  assert.equal(r.remotePlace, undefined);
  assert.deepEqual(lookups, [], '--cwd를 주면 대응 표를 보지 않는다');
});

test('P454 한국어: 응답·me·안내문 줄', async () => {
  const { b, add } = await board({ dir: tmp('mtask-p454ko-') });
  const lead = add('lead', { lang: 'ko' });
  const r = await b.branch.spawnChild(lead, { name: 'rk', machine: 'box', wait: false });
  assert.match(r.warning, /부모 폴더 .*는 box에서 볼 수 없습니다\(설정 › 원격에서 경로 대응을 더하거나 --worktree\)\. 원격 홈에서 띄웠습니다\./);
  const child = b.sessions.get(r.sessionId); child.lang = 'ko';
  assert.match(b.branch.me(child).me.parentFolder.text, /^부모 폴더: .*\(이 PC\) · box에서 볼 수 없음$/);
  assert.match(remoteGuideText('ko', 'box'), /부모\(판 PC 세션\)의 폴더와 이 기계의 대응 경로는 atrium me로 본다\./);
  assert.match(remoteGuideText('en', 'box'), /atrium me shows your parent's folder/);
});

test('P454 스위치 꺼짐·이 PC 하위: 이 PC 동작은 그대로(대응 표를 보지 않고, 부모 폴더에서 띄우고, me에 부모 폴더 칸이 없다)', async () => {
  const { b, add, lookups } = await board({ on: false, paths: [{ local: 'C:/', remote: '/mnt/c' }] });
  const lead = add('lead');
  await assert.rejects(() => b.branch.spawnChild(lead, { name: 'rx', machine: 'box', wait: false }), (e) => e.code === 'unavailable');
  assert.equal(b.spawned.length, 0);
  const r = await b.branch.spawnChild(lead, { name: 'px', kind: 'claude', wait: false });
  assert.equal(slash(b.spawned[0].cwd).toLowerCase(), slash(lead.cwd).toLowerCase());
  assert.equal(b.spawned[0].machine, undefined);
  assert.equal(r.remotePlace, undefined);
  assert.deepEqual(lookups, []);
  assert.equal(b.branch.me(b.sessions.get(r.sessionId)).me.parentFolder, undefined);
});
