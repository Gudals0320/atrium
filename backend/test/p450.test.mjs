// P450: 원격 기계 워크트리 하위 불변식. 실제 기계 없이: 흉내 ssh(run)는 이 PC의 Git Bash로 원격 스크립트를 돌리고, git ssh 주소는 이 PC 경로로 바꿔 진짜 git으로 push·fetch한다.
//   원격은 이 PC에 쓰지 않는다(원격 스크립트에 push·fetch·ssh가 없고, 오가기는 이 PC git이 건다), 신원은 클론 로컬 설정에만(전역 설정·이 PC 저장소 설정을 쓰지 않는다),
//   데이터 링크는 git 밖(추적 안 함·.gitignore·빈 자리)에만, 스위치 꺼짐이면 거절하고 이 PC 동작은 그대로, 원격 세션이 닫히면 토큰 파일을 지운다,
//   원격 기록 읽기는 실제 경로(readlink -f)가 세션 폴더 안의 보통 파일일 때만, 착지 워크트리는 깨끗하고 지난 끝 커밋일 때만 맞춘다
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { EventEmitter } from 'node:events';
import { Store } from '../src/store.mjs';
import { deriveState } from '../src/state.mjs';
import { workspaceOf, branchProbe } from '../src/git.mjs';
import { DeliveryQueue } from '../src/delivery.mjs';
import { Branch } from '../src/branch.mjs';
import { mergeVerdict, mergeJobText } from '../src/merger.mjs';
import { RemoteWorktrees } from '../src/remote/remote-wt-board.mjs';
import { WorkUnits } from '../src/work-units.mjs';
import * as rw from '../src/remote/remote-wt.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = (f) => fs.readFileSync(path.join(HERE, '..', 'src', f), 'utf8');
const tmp = (p = 'mtask-p450-') => fs.mkdtempSync(path.join(os.tmpdir(), p));
const G = (dir, ...a) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...a], { encoding: 'utf8', windowsHide: true }).trim();
const slash = (p) => String(p).split(path.sep).join('/');
const same = (a, b) => slash(path.resolve(a)).toLowerCase() === slash(path.resolve(b)).toLowerCase();
// Git Bash(원격 sh 흉내). 없으면 그 시험은 건너뛴다
const BASH = ['C:/Program Files/Git/bin/bash.exe', 'C:/Program Files (x86)/Git/bin/bash.exe'].find((p) => fs.existsSync(p)) || null;
const posix = (p) => slash(p).replace(/^([A-Za-z]):/, (m, d) => '/' + d.toLowerCase());
const winOf = (p) => String(p).replace(/^\/([a-z])\//, (m, d) => d.toUpperCase() + ':/');

function fakeSsh() {
  const lines = [];
  const run = (target, line, o = {}) => new Promise((res) => {
    lines.push({ target, line, input: o.input ? String(o.input) : null });
    const c = spawn(BASH, ['-c', line], { windowsHide: true });
    let out = '', err = '';
    c.stdout.on('data', (d) => (out += d)); c.stderr.on('data', (d) => (err += d));
    c.on('close', (code) => res({ code, out, err, failure: code === 0 ? null : 'failed' }));
    c.stdin.end(o.input || '');
  });
  return { run, lines };
}
// git: ssh 주소를 이 PC 경로로 바꾼다(실제 ssh 없이 push·fetch). 부른 인자는 모은다
function fakeGit() {
  const calls = [];
  const git = (args, o = {}) => { calls.push({ args: [...args], env: o.env || null }); return rw.gitLocal(args.map((a) => (typeof a === 'string' && a.startsWith('ssh://box') ? winOf(a.slice('ssh://box'.length)) : a)), o); };
  return { git, calls };
}
function repo() {
  const dir = tmp();
  G(dir, 'init', '-q', '-b', 'main');
  G(dir, 'config', 'user.name', 'Repo Person'); G(dir, 'config', 'user.email', 'repo@example.invalid');
  fs.writeFileSync(path.join(dir, '.gitignore'), 'data/\nscratch\n');
  fs.writeFileSync(path.join(dir, 'a.txt'), 'a\n');
  fs.mkdirSync(path.join(dir, 'src')); fs.writeFileSync(path.join(dir, 'src', 'x.js'), 'x\n');
  G(dir, 'add', '.'); G(dir, 'commit', '-q', '-m', 'init');
  return dir;
}

async function board({ dir = repo(), on = true, connected = true, repos = [] } = {}) {
  const store = new Store(path.join(tmp('mtask-p450db-'), 'board.db'));
  const ws = await workspaceOf(dir);
  try { store.insertWorkspace({ ...ws, createdAt: 1 }); } catch {}
  const home = posix(tmp('mtask-p450home-'));
  const ssh = fakeSsh(); const fg = fakeGit();
  const cfg = { profile: 'dev', terminalSession: 'atrium-dev-p450test', port: 0, dataDir: tmp('mtask-p450data-'), sessionsDir: path.join(dir, 'sessions'), inputQuietMs: 3000, submitConfirmMs: 3000, deliveryMaxWaitMs: 60000, submitRetries: 0 };
  const removed = [];
  const b = {
    cfg, apiToken: 't', store, sessions: new Map(), bus: new EventEmitter(), killing: new Set(), spawned: [],
    api: { broadcast: () => {} }, log: () => {}, requireTerminal: () => {},
    adapter: { backend: 'hc', connected: true, readScreen: async () => '', machineConnected: () => connected },
    machines: { on_: on, session: cfg.terminalSession, run: ssh.run, get: (n) => (n === 'box' ? { name: 'box', target: 'box' } : null), homeOf: () => home, reposOf: () => repos, removeToken: async (m, sid) => { removed.push(sid); return true; } },
    hooked: () => true,
    summary: (s) => { const d = deriveState(s.rt); return { state: d.state, ask: null, error: null }; },
    ensureLink(from, to, patch = {}) { let l = store.linkByPair(from, to); if (!l) { l = { linkId: 'l' + crypto.randomBytes(4).toString('hex'), from, to, role: patch.role ?? null, spawned: !!patch.spawned, observed: false, createdAt: Date.now() }; store.insertLink(l); } return store.getLink(l.linkId); },
    linkEvent(l, kind, text = null, data = null) { return store.addLinkEvent(l.linkId, kind, text, data); },
    broadcastSession() {},
    async spawn(p) {
      b.spawned.push(p);
      const s = add(p.name, { kind: p.kind || 'agy', parentSessionId: p.parentSessionId || null, cwd: p.cwd, machine: p.machine || null, workspaceKey: p.machine ? `${p.machine}:${p.cwd}` : ws.key });
      if (p.branch) b.branch.noteChild(s.sessionId, p.branch);
      return { sessionId: s.sessionId, trust: { needsTrust: false } };
    },
    closeSession(s) { b.sessions.delete(s.sessionId); },
  };
  b.queue = new DeliveryQueue({ store, cfg, view: (sid) => { const s = b.sessions.get(sid); if (!s) return { closed: true }; return { state: deriveState(s.rt).state, agentPresent: true, termConnected: true, lastUserInputAt: 0, closed: false, kind: s.kind, hooked: true }; }, send: async () => {} });
  b.branch = new Branch(b, { readyWaitMs: 30, submitWaitMs: 10, noticeBatchMs: 20 });
  b.remoteWt = new RemoteWorktrees(b, { git: fg.git });
  const add = (name, { kind = 'claude', ...extra } = {}) => {
    const s = { sessionId: crypto.randomUUID(), name, cwd: dir, kind, workspaceKey: ws.key, rt: { hooked: true, term: { status: 'idle' }, agent: {} }, createdAt: Date.now(), closedAt: null, permissionMode: 'manual', ...extra };
    b.sessions.set(s.sessionId, s);
    store.insertSession({ ...s, paneId: 'p-' + name, agentName: name, settingsPath: '', hookToken: '', runtime: s.rt, origin: 'board' });
    return s;
  };
  return { b, dir, home, ssh, fg, add, removed, ws };
}

// ---------- 순수 ----------
test('P450 저장소 대응: 이 PC 뿌리는 드라이브 절대 경로, 클론·링크 대상은 원격 posix, 링크 자리는 워크트리 안 상대 경로만', () => {
  const r = rw.normRepos([
    { local: 'C:\\w\\repo\\', clone: '~/clones/repo.git', links: [{ path: 'data', target: '/mnt/desk/repo/data' }, { path: '../x', target: '/a' }, { path: '/abs', target: '/a' }, { path: '.git/hooks', target: '/a' }, { path: 'd2', target: 'C:\\x' }, { path: 'data', target: '/dup' }] },
    { local: 'relative/path', clone: '' }, { local: 'c:/w/repo', clone: '' }, { local: 'D:/r', clone: "~/a'b" },
  ]);
  assert.equal(r.length, 2, '같은 저장소(대소문자 무시)와 상대 경로는 뺀다');
  assert.deepEqual(r[0], { local: 'C:/w/repo', clone: '~/clones/repo.git', links: [{ path: 'data', target: '/mnt/desk/repo/data' }] });
  assert.equal(r[1].clone, '', '따옴표가 든 클론 자리는 버리고 기본 자리로');
  assert.equal(rw.repoMapOf(r, 'c:/W/Repo').clone, '~/clones/repo.git');
  const d = rw.repoMapOf(r, 'E:/other');
  assert.equal(d.auto, true); assert.deepEqual(d.links, []);
  const p = rw.remoteWtPlaces({ home: '/home/u', session: 'atrium-dev-x', map: d, name: 'w1' });
  assert.equal(p.clone, '/home/u/.atrium-remote/atrium-dev-x/repos/other.git', '기본 클론은 원격 판 폴더 안');
  assert.equal(p.wt, '/home/u/.atrium-remote/atrium-dev-x/repos/other-wt/w1');
  assert.equal(p.branch, 'worktree-w1'); assert.equal(p.baseRef, 'refs/atrium/base/w1');
  assert.equal(rw.remoteWtPlaces({ home: '/home/u', session: 's', map: r[0], name: 'w' }).clone, '/home/u/clones/repo.git');
});

test('P450 원격은 이 PC에 쓰지 않는다: 원격 스크립트에 push·fetch·clone·ssh·scp가 없고, git 오가기는 이 PC git이 BatchMode ssh로 건다', () => {
  const places = rw.remoteWtPlaces({ home: '/home/u', session: 's', map: { local: 'C:/r', clone: '', links: [{ path: 'data', target: '/mnt/desk/r/data' }] }, name: 'w' });
  for (const line of [rw.ensureCloneLine(places.clone), rw.wtAddLine(places), rw.wtStatusLine(places.wt), rw.wtRemoveLine(places), rw.readFileLine({ cwd: places.wt, file: places.wt + '/r.md', max: 10 })]) {
    assert.ok(!/\bgit\b[^;\n]*\b(push|fetch|pull|clone|remote add)\b/.test(line), line);
    assert.ok(!/\b(ssh|scp|rsync|curl|wget|smbclient)\b/.test(line), line);
  }
  const env = rw.gitSshEnv('ssh');
  assert.match(env.GIT_SSH_COMMAND, /BatchMode=yes/);
  assert.equal(env.GIT_TERMINAL_PROMPT, '0');
  assert.equal(rw.gitUrl('box', '/home/u/r.git'), 'ssh://box/home/u/r.git');
  const src = SRC('remote/remote-wt.mjs');
  assert.match(src, /git\(\['-C', root, 'push'/, '기준은 이 PC가 push');
  assert.match(src, /git\(\['-C', root, 'fetch'/, '결과는 이 PC가 fetch');
});

test('P450 신원은 원격 클론 로컬 설정에만(표준 입력), 이 PC 저장소·전역 git 설정은 읽기만', () => {
  const line = rw.wtAddLine({ clone: '/c', wt: '/w', branch: 'worktree-w', baseRef: 'refs/atrium/base/w' });
  assert.match(line, /read -r N/); assert.match(line, /git -C "\$C" config user\.name "\$N"/);
  assert.ok(!/--global|--system/.test(line));
  const src = SRC('remote/remote-wt.mjs') + SRC('remote/remote-wt-board.mjs');
  assert.ok(!/'config', '(?!--get)/.test(src), '이 PC에서 git config를 쓰지 않는다(--get만)');
});

test('P450 데이터 링크는 git 밖에만: 추적하는 자리·.gitignore에 안 걸리는 자리·무엇이 있는 자리는 만들지 않는다', () => {
  const line = rw.wtAddLine({ clone: '/c', wt: '/w', branch: 'b', baseRef: 'r', links: [{ path: 'data', target: '/mnt/desk/r/data' }] });
  assert.match(line, /git ls-files -- "\$P"/); assert.match(line, /check-ignore -q --no-index -- "\$P"/); assert.match(line, /\[ -e "\$P" \] \|\| \[ -L "\$P" \]/);
  // 링크(symlink)는 data/ 꼴 규칙에 걸리지 않는다(e2e에서 커밋 안 한 변경으로 잡혔다): 링크 뒤 그 자리가 무시되지 않으면 판 클론의 info/exclude에 더한다
  assert.match(line, /ln -s "\$T" "\$P"; git check-ignore -q -- "\$P" \|\| \{ X=\$\(git rev-parse --path-format=absolute --git-common-dir\)\/info\/exclude;.*grep -qxF "\/\$P" "\$X"/);
  assert.deepEqual(rw.parseWtAdd('wt add new\nlink ok data\nlink skip tracked src\nlink skip notignored x\nlink ok-dangling d2\ntip=' + 'a'.repeat(40)).links.map((l) => [l.path, l.ok, l.why, l.dangling]),
    [['data', true, null, false], ['src', false, 'tracked', false], ['x', false, 'notignored', false], ['d2', true, null, true]]);
});

test('P450 원격 기록 읽기: 실제 경로(readlink -f)가 세션 폴더 안의 보통 파일·크기 안일 때만, 거절 까닭 코드', () => {
  const line = rw.readFileLine({ cwd: '/home/u/w', file: '/home/u/w/r.md', max: 2048 });
  assert.match(line, /readlink -f -- '\/home\/u\/w'/);
  assert.match(line, /R=\$\(readlink -f -- "\$F"\)/);
  assert.match(line, /case "\$R" in "\$C"\/\*\) ;; \*\) exit 3;; esac/);
  assert.match(line, /\[ -f "\$R" \] \|\| exit 4/);
  assert.match(line, /-le 2048 \] \|\| exit 5/);
  assert.deepEqual(rw.READ_REFUSE, { 3: 'outside', 4: 'notFile', 5: 'tooBig', 6: 'missing' });
});

test('P450 merger 일 글: 원격 워크트리 줄(원격 자리·커밋 안 한 변경 수)이 워크트리 줄 아래에', () => {
  const base = { child: 'rw', branch: 'worktree-rw', target: 'main', parent: 'lead', worktree: 'C:/r/.claude/worktrees/rw', tip: 'abc', ahead: 1, dirty: 0, mergerWorktree: 'C:/r/.atrium/merge/main', where: 'worktree', push: false, doneText: 'ok' };
  assert.ok(!/Remote worktree|원격 워크트리/.test(mergeJobText(base)));
  const en = mergeJobText({ ...base, remote: { path: 'box:~/r-wt/rw', dirty: 2 } }).split('\n');
  const i = en.findIndex((l) => l.startsWith("- Child's worktree"));
  assert.match(en[i + 1], /^- Remote worktree: box:~\/r-wt\/rw .*uncommitted changes left on the remote: 2/);
  assert.match(mergeJobText({ ...base, lang: 'ko', remote: { path: 'box:~/r-wt/rw', dirty: 0 } }), /- 원격 워크트리: box:~\/r-wt\/rw\(.*커밋 안 한 변경 0개/);
});

// ---------- 판(흉내 ssh·진짜 git) ----------
test('P450 스위치 꺼짐·기계 끊김: --machine --worktree는 거절하고 원격에도 이 PC에도 아무것도 만들지 않는다', async () => {
  for (const o of [{ on: false }, { connected: false }]) {
    const { b, dir, ssh, fg, add } = await board(o);
    const lead = add('lead');
    await assert.rejects(() => b.branch.spawnChild(lead, { name: 'rw', machine: 'box', worktree: 'rw', wait: false }), (e) => ['unavailable', 'unreachable'].includes(e.code));
    assert.equal(ssh.lines.length, 0); assert.equal(b.spawned.length, 0);
    assert.ok(!fg.calls.some((c) => c.args.includes('push')));
    assert.equal(G(dir, 'branch', '--list', 'worktree-rw'), '');
  }
});

test('P450 이 PC 세션(원격이 아님)은 그대로: 착지·기록 자리를 바꾸지 않는다', async () => {
  const { b, add } = await board();
  const lead = add('lead');
  assert.equal(b.remoteWt.isRemoteWt(lead), false);
  assert.equal(b.remoteWt.landingOf(lead), null);
  assert.equal(await b.remoteWt.land(lead), null);
  assert.deepEqual(await b.remoteWt.stageBody(lead, { result: 'ok', text: 'x' }), { result: 'ok', text: 'x' }, '기록·지시서가 없으면 그대로');
  const src = SRC('merger.mjs');
  assert.match(src, /const rw = this\.b\.remoteWt \? this\.b\.remoteWt\.landingOf\(child\) : null;/);
  assert.match(src, /const cwd = rw \? rw\.dir : workCwd\(child\);/);
});

test('P450 원격 워크트리 하위: 기준 push → 원격 워크트리·신원·링크 → 원격 커밋 → done 착지 → merger 판정 → 다시 착지 → 치우기', { skip: !BASH && 'Git Bash가 없다' }, async () => {
  const { b, dir, home, ssh, fg, add } = await board({ repos: [] });
  const desk = posix(tmp('mtask-p450desk-')); fs.mkdirSync(winOf(desk) + '/data', { recursive: true }); fs.writeFileSync(winOf(desk) + '/data/d.txt', 'DATA\n');
  b.machines.reposOf = () => rw.normRepos([{ local: slash(dir), clone: '', links: [{ path: 'data', target: desk + '/data' }, { path: 'src', target: '/tmp' }, { path: 'a.txt', target: '/tmp' }, { path: 'nope', target: '/tmp' }] }]);
  const lead = add('lead');
  const r = await b.branch.spawnChild(lead, { name: 'rw', machine: 'box', worktree: 'rw', prompt: '고쳐라', wait: false });
  const places = rw.remoteWtPlaces({ home, session: b.cfg.terminalSession, map: rw.repoMapOf(b.machines.reposOf(), dir), name: 'rw' });
  assert.equal(b.spawned[0].cwd, places.wt, '원격 워크트리 폴더에서 띄운다');
  assert.equal(b.spawned[0].machine, 'box'); assert.equal(b.spawned[0].worktree, null, 'claude -w 인자 없음');
  assert.equal(r.worktreeVia, 'remote'); assert.equal(r.worktreeBranch, 'worktree-rw');
  assert.equal(r.remoteWorktree.base, G(dir, 'rev-parse', 'HEAD'), '기준은 부모 폴더의 HEAD 커밋(P382와 같다)');
  assert.match(r.branchNote, /pushed base|기준/);
  assert.deepEqual(r.remoteWorktree.links.map((l) => [l.path, l.ok, l.why]), [['data', true, null], ['src', false, 'tracked'], ['a.txt', false, 'tracked'], ['nope', false, 'notignored']]);
  const W = winOf(places.wt);
  assert.equal(execFileSync('git', ['-C', W, 'config', 'user.name'], { encoding: 'utf8' }).trim(), 'Repo Person', '신원은 이 PC 저장소 값을 클론 로컬 설정에');
  assert.equal(execFileSync('git', ['-C', dir, 'config', '--local', 'user.name'], { encoding: 'utf8' }).trim(), 'Repo Person', '이 PC 저장소 설정은 그대로');
  assert.ok(ssh.lines.every((l) => !/\bpush\b|\bfetch\b/.test(l.line)), '원격 명령에 push·fetch 없음');
  assert.ok(ssh.lines.some((l) => l.input && l.input.includes('repo@example.invalid')), '신원 값은 표준 입력으로');
  assert.ok(!ssh.lines.some((l) => l.line.includes('repo@example.invalid')), '명령 줄에 메일 없음');
  assert.ok(fg.calls.some((c) => c.args[2] === 'push' && /BatchMode=yes/.test((c.env || {}).GIT_SSH_COMMAND || '')), '이 PC가 BatchMode ssh로 push');
  // 원격 워커가 커밋하고 커밋 안 한 변경 하나를 남긴다
  fs.writeFileSync(path.join(W, 'b.txt'), 'b\n');
  G(W, 'add', 'b.txt'); G(W, 'commit', '-q', '-m', 'work');
  fs.writeFileSync(path.join(W, 'left.txt'), 'x\n');
  const child = [...b.sessions.values()].find((s) => s.name === 'rw');
  assert.equal(b.remoteWt.isRemoteWt(child), true);
  assert.equal(b.remoteWt.landingOf(child), null, '착지 전');
  const l1 = await b.remoteWt.land(child, 'en');
  assert.equal(l1.ok, true); assert.equal(l1.dirty, 1);
  const lw = b.remoteWt.landingOf(child);
  assert.ok(same(lw.dir, path.join(dir, '.claude', 'worktrees', 'rw')), '착지는 다른 하네스 --worktree와 같은 자리');
  assert.equal(G(lw.dir, 'rev-parse', 'HEAD'), G(W, 'rev-parse', 'HEAD'));
  assert.equal(lw.remote.dirty, 1);
  assert.match(b.remoteWt.dirtyNote(lw.remote, 'en'), /1 uncommitted change/);
  const probe = await branchProbe(lw.dir, 'main');
  assert.equal(mergeVerdict({ mode: 'on', probe, repoCommonDir: (await branchProbe(dir)).commonDir, target: 'main', parentRoot: dir }).route, true, 'merger가 지금 길로 받는다');
  // 고칠 것 뒤 다시 done: 착지가 깨끗하고 지난 끝 커밋이면 맞춘다
  fs.writeFileSync(path.join(W, 'c.txt'), 'c\n'); G(W, 'add', 'c.txt'); G(W, 'commit', '-q', '-m', 'fix');
  assert.equal((await b.remoteWt.land(child)).ok, true);
  assert.equal(G(lw.dir, 'rev-parse', 'HEAD'), G(W, 'rev-parse', 'HEAD'));
  // 착지에 누가 손대면 맞추지 않는다
  fs.writeFileSync(path.join(lw.dir, 'z.txt'), 'z\n');
  const bad = await b.remoteWt.land(child, 'en');
  assert.equal(bad.ok, false); assert.equal(bad.why, 'landing_dirty'); assert.match(bad.note, /could not bring/);
  fs.rmSync(path.join(lw.dir, 'z.txt'));
  // 치우기: 원격 워크트리·브랜치·기준 ref와 이 PC 임시 ref
  const meta = b.remoteWt.landingOf(child).remote;
  const c = await b.remoteWt.cleanup(meta);
  assert.equal(c.remote.ok, true); assert.equal(c.ref, true);
  assert.ok(!fs.existsSync(W));
  const C = winOf(places.clone);
  assert.equal(execFileSync('git', ['-C', C, 'for-each-ref', 'refs/atrium', 'refs/heads/worktree-rw'], { encoding: 'utf8' }).trim(), '');
  assert.equal(G(dir, 'for-each-ref', 'refs/atrium'), '');
});

test('P450 이 PC에 같은 브랜치가 있으면 원격 워크트리를 파지 않는다', { skip: !BASH && 'Git Bash가 없다' }, async () => {
  const { b, dir, ssh, add } = await board();
  G(dir, 'branch', 'worktree-rw');
  const lead = add('lead');
  await assert.rejects(() => b.branch.spawnChild(lead, { name: 'rw', machine: 'box', worktree: 'rw', wait: false }), (e) => e.code === 'name_taken');
  assert.equal(ssh.lines.length, 0);
});

test('P450 원격 기록·지시서: 비밀 같은 이름은 읽기 전에 거절, 읽은 것은 판 데이터 폴더에, 기록 받는 곳은 그 사본만', { skip: !BASH && 'Git Bash가 없다' }, async () => {
  const { b, dir, ssh, add } = await board();
  const lead = add('lead');
  await b.branch.spawnChild(lead, { name: 'rw', machine: 'box', worktree: 'rw', wait: false });
  const child = [...b.sessions.values()].find((s) => s.name === 'rw');
  const W = winOf(child.cwd);
  fs.writeFileSync(path.join(W, 'rec.md'), '# 기록\n');
  const n = ssh.lines.length;
  await assert.rejects(() => b.remoteWt.stageBody(child, { records: [child.cwd + '/id_rsa'] }, 'en'), (e) => /secret/.test(e.message));
  await assert.rejects(() => b.remoteWt.stageBody(child, { records: [child.cwd + '/.env'] }, 'en'), (e) => /secret/.test(e.message));
  assert.equal(ssh.lines.length, n, '비밀 같은 이름은 원격에서 읽지도 않는다');
  await assert.rejects(() => b.remoteWt.stageBody(child, { records: [child.cwd + '/../outside.md'] }, 'en'), (e) => e.code === 'bad_request');
  const out = await b.remoteWt.stageBody(child, { result: 'ok', records: [child.cwd + '/rec.md'] }, 'en');
  assert.equal(out.records.length, 1);
  assert.ok(same(path.dirname(path.dirname(path.dirname(out.records[0]))), b.remoteWt.stageDir(child)) , '판 데이터 폴더의 사본');
  assert.equal(fs.readFileSync(out.records[0], 'utf8'), '# 기록\n');
  const places = b.remoteWt.recordPlaces(child, () => ({ main: null }));
  assert.deepEqual(places.roots, [b.remoteWt.stageDir(child)]);
  assert.ok(same(places.main, dir), '주 체크아웃은 그 워크트리의 이 PC 저장소');
});

test('P450 원격 세션이 닫히면 원격 토큰 파일을 지운다(소스 불변식: closeSession)', () => {
  const src = SRC('backend.mjs');
  const close = src.slice(src.indexOf('  closeSession(s, reason) {'), src.indexOf('  // ---------- 명령 ----------'));
  assert.match(close, /this\.machines\.removeToken\(mn, s\.sessionId\)/);
  assert.match(close, /const mn = machineOf\(s\); if \(mn &&/, '원격 세션일 때만');
});

test('P450 merger가 합친 것을 판이 확인한 뒤에만 원격을 치운다(finishOk), 실패면 남긴다', () => {
  const src = SRC('merger.mjs');
  const fin = src.slice(src.indexOf('  async finishOk('), src.indexOf('  async closeChild('));
  assert.match(fin, /m\.remote && this\.b\.remoteWt\) await this\.b\.remoteWt\.cleanup\(m\.remote\)/);
  const done = src.slice(src.indexOf('  onMergeDone('), src.indexOf('  async finishOk('));
  assert.ok(!/remoteWt/.test(done.replace(/this\.finishOk[^\n]*/, '')), 'ok 확인 밖에서는 원격을 건드리지 않는다');
});

// e2e에서 찾은 것: 원격에 커밋 안 한 변경이 있으면 merger 판정을 건너뛰어 부모에게만 갔다. 커밋 안 한 변경은 합치기를 막지 않고 한 줄만 더한다
test('P450 done ok: 원격에 커밋 안 한 변경이 있어도 merger 판정을 하고 부모 알림 한 줄을 단다, 착지 실패면 판정하지 않는다', async () => {
  const run = async (land) => {
    const calls = { plan: 0 }; let got = null;
    const unit = { id: 'u1', from: 'p', to: 'c', origin: null };
    const fake = {
      doneCheck: () => ({ result: 'ok', tr: { unitId: 'u1' } }), saveRecords: () => null, store: () => ({ getUnit: () => unit }), langOfId: () => 'en',
      b: { log() {}, merger: { planFor: async () => { calls.plan++; return { route: true, why: 'ok', unitId: 'u1' }; } },
        remoteWt: { isRemoteWt: () => true, land: async () => land, landingOf: () => ({ remote: { dirty: land.dirty, childName: 'c', machine: 'box', path: 'box:~/w' } }), dirtyNote: (m) => (m.dirty > 0 ? 'NOTE ' + m.dirty : null) } },
      done: (caller, o, x) => { got = x; return x; },
    };
    await WorkUnits.prototype.doneVerb.call(fake, { sessionId: 'c' }, {});
    return { calls, got };
  };
  const dirty = await run({ ok: true, dirty: 2 });
  assert.equal(dirty.calls.plan, 1); assert.equal(dirty.got.merge.route, true); assert.equal(dirty.got.remoteNote, 'NOTE 2');
  const clean = await run({ ok: true, dirty: 0 });
  assert.equal(clean.calls.plan, 1); assert.equal(clean.got.remoteNote, null);
  const failed = await run({ ok: false, why: 'landing_dirty', note: 'could not bring' });
  assert.equal(failed.calls.plan, 0); assert.equal(failed.got.merge.route, false); assert.equal(failed.got.merge.why, 'remote_land'); assert.equal(failed.got.merge.note, 'could not bring');
});
