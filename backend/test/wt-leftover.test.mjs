// 착지 뒤 워크트리 폴더가 반쯤 남아 별도 워크스페이스로 뜨던 버그(2026-12-12 실제 판 map-links, 2026-12-10 keys-ux).
// 경위: 워커가 띄운 개발용 판의 herdr-core.exe가 워크트리 안 exe로 계속 돌아 git worktree remove가 그 파일에서 멈췄다. git은 작업 트리를 지우다 멈춰도
//   관리 폴더는 지워 다시 해 보면 "is not a working tree"뿐이었고, 판은 remove_failed로 끝내 goneWorktrees에 남기지 않았다. 남은 폴더는 리포 스스로 찾기가 독립 워크스페이스로 열었다.
// 불변식:
//   1. 반쯤 지워진 워크트리는 remove_failed가 아니다: 판이 지우기를 마치고, 잠긴 것만 남긴 채 goneWorktrees에 left로 남긴다(스스로 열지 않는다). 브랜치는 지운다.
//   2. 잠금이 풀리면 다시 치우기가 폴더를 지운다. 끝내 남으면 부모에게 한 번만 알린다(그 폴더에서 도는 프로세스를 적고, 끄지 않는다).
//   3. 치울 때 링크(junction)는 링크만 지우고 그 대상은 건드리지 않는다.
//   4. 살아 있는 .git 표시(폴더, 있는 gitdir을 가리키는 파일)가 있으면 지우지 않는다. gitdir이 사라진 .git 파일은 반쯤 지워진 자리다.
//   5. 지운 워크트리 자리에 저절로 열린 빈 워크스페이스는 닫는다. 사람이 연 것·세션이 든 것은 두지 않고 남긴다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { Lander } from '../src/land.mjs';
import { inGoneWorktree, liveGitMark, finishRemove, halfRemoved, closeGoneWorkspaces, markGoneWorktree, retryLeftovers } from '../src/wt-leftovers.mjs';

const WIN = process.platform === 'win32';
const tmp = (p) => fs.mkdtempSync(path.join(os.tmpdir(), p));
const G = (dir, ...a) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...a], { encoding: 'utf8', windowsHide: true }).trim();
const hasRef = (dir, ref) => { try { G(dir, 'rev-parse', '--verify', '--quiet', ref); return true; } catch { return false; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function memStore() {
  const meta = new Map(); const events = [];
  return { events, getMeta: (k) => (meta.has(k) ? JSON.parse(meta.get(k)) : null), setMeta: (k, v) => meta.set(k, JSON.stringify(v)), addEvent: (sid, type, data) => events.push({ sid, type, data }) };
}
function makeLander(store, extra = {}) {
  const sent = [];
  const b = { store, sessions: new Map(), log: () => {}, queue: { enqueue: (sid, text) => { sent.push({ sid, text }); return { deliveryId: 'd' + sent.length }; } }, ...extra };
  return { lander: new Lander(b, { nameOf: () => null }, { cleanDelayMs: 10, leftoverDelaysMs: [] }), sent, b };
}
// 주 체크아웃 dev, 워커 브랜치를 dev에 착지한 상태. 워크트리에는 git 밖(.gitignore) .dev 폴더가 있다(개발용 판 자리)
function landedRepo(name) {
  const dir = tmp('mtask-wtleft-');
  G(dir, 'init', '-q', '-b', 'dev');
  fs.writeFileSync(path.join(dir, 'a.txt'), 'a\n'); fs.mkdirSync(path.join(dir, 'backend')); fs.writeFileSync(path.join(dir, 'backend', 'b.txt'), 'b\n');
  fs.writeFileSync(path.join(dir, 'CHANGELOG.md'), 'c\n'); fs.writeFileSync(path.join(dir, '.gitignore'), '.dev/\nnode_modules/\n');
  G(dir, 'add', '.'); G(dir, 'commit', '-q', '-m', 'init');
  const wt = path.join(tmp('mtask-wtleft-wt-'), name);
  G(dir, 'worktree', 'add', '-q', '-b', 'worktree-' + name, wt, 'dev');
  fs.writeFileSync(path.join(wt, name + '.txt'), name + '\n'); G(wt, 'add', '.'); G(wt, 'commit', '-q', '-m', 'work');
  G(dir, 'merge', '-q', '--ff-only', 'worktree-' + name);
  return { dir, wt };
}
// 워크트리 안 exe를 띄워 그 파일을 잠근다(개발용 판의 herdr-core.exe 꼴). 이 시험이 띄운 것만 PID로 끈다
function lockWithExe(wt) {
  const d = path.join(wt, 'backend', '.dev', 'hc', 'bin'); fs.mkdirSync(d, { recursive: true });
  const exe = path.join(d, 'lockme.exe');
  fs.copyFileSync(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'PING.EXE'), exe);
  const p = spawn(exe, ['-n', '120', '127.0.0.1'], { stdio: 'ignore', windowsHide: true });
  return { p, exe, stop: async () => { try { p.kill(); } catch {} for (let i = 0; i < 50 && p.exitCode == null && p.signalCode == null; i++) await sleep(100); await sleep(200); } };
}

test('반쯤 지워진 워크트리: 판이 지우기를 마치고 잠긴 것만 남긴다. 스스로 열지 않고, 잠금이 풀리면 다시 치우기가 지운다', { skip: !WIN && 'Windows 실행 파일 잠금' }, async () => {
  const { dir, wt } = landedRepo('w1');
  // junction(주 체크아웃 node_modules 꼴): 대상은 남아야 한다
  const target = tmp('mtask-wtleft-mods-'); fs.writeFileSync(path.join(target, 'keep.js'), 'keep\n');
  fs.symlinkSync(target, path.join(wt, 'backend', 'node_modules'), 'junction');
  const lock = await lockWithExe(wt);
  await sleep(500);
  try {
    // 옛 버그 조건 재현: 맨 git은 반쯤 지우고 실패하며, 다시 하면 "is not a working tree"
    const store = memStore();
    const { lander } = makeLander(store);
    const r = await lander.clean({ root: dir, worktree: wt, branch: 'worktree-w1', target: 'dev', holder: dir, parent: 'P', name: 'w1' });
    assert.notEqual(r.why, 'remove_failed', JSON.stringify(r));
    assert.equal(r.branch, true, JSON.stringify(r));
    assert.equal(hasRef(dir, 'refs/heads/worktree-w1'), false);
    assert.ok(Array.isArray(r.leftover) && r.leftover.some((p) => /lockme\.exe$/.test(p)), JSON.stringify(r));
    assert.equal(fs.existsSync(path.join(wt, 'CHANGELOG.md')), false, '잠기지 않은 파일은 지운다');
    assert.equal(fs.existsSync(path.join(wt, 'backend', 'b.txt')), false);
    assert.equal(fs.existsSync(path.join(target, 'keep.js')), true, 'junction 대상은 그대로');
    assert.equal(inGoneWorktree(store, wt), true, '남은 폴더는 리포 스스로 찾기가 열지 않는다');
    assert.equal(inGoneWorktree(store, path.join(wt, 'backend')), true);
    const ent = store.getMeta('goneWorktrees')[0];
    assert.equal(ent.left, true); assert.equal(ent.parent, 'P');
    // 아직 잠겨 있으면 다시 치우기도 남긴다
    const again = await lander.sweepLeftovers();
    assert.equal(again.length, 1); assert.equal(again[0].gone, false);
    await lock.stop();
    const out = await lander.sweepLeftovers();
    assert.equal(out[0].gone, true, JSON.stringify(out));
    assert.equal(fs.existsSync(wt), false);
    assert.equal(store.getMeta('goneWorktrees')[0].left, undefined);
    assert.equal(fs.existsSync(path.join(target, 'keep.js')), true);
  } finally { await lock.stop(); }
});

test('끝내 남은 자리는 부모에게 한 번만 알린다(그 폴더에서 도는 프로세스를 적고 끄지 않는다)', { skip: !WIN && 'Windows 실행 파일 잠금' }, async () => {
  const { dir, wt } = landedRepo('w2');
  const lock = await lockWithExe(wt);
  await sleep(500);
  try {
    const store = memStore();
    const { lander, sent, b } = makeLander(store);
    b.sessions.set('P', { sessionId: 'P', name: 'lead' });
    await lander.clean({ root: dir, worktree: wt, branch: 'worktree-w2', target: 'dev', holder: dir, parent: 'P', name: 'w2' });
    await lander.sweepLeftovers(); // 마지막이 아니면 알리지 않는다
    assert.equal(sent.length, 0);
    await lander.sweepLeftovers({ last: true });
    assert.equal(sent.length, 1);
    assert.equal(sent[0].sid, 'P');
    assert.match(sent[0].text, /^\[Atrium\]/);
    assert.ok(sent[0].text.includes(wt.split(path.sep).join('/').toLowerCase()) || sent[0].text.toLowerCase().includes(wt.split(path.sep).join('/').toLowerCase()), sent[0].text);
    assert.match(sent[0].text, /lockme\.exe PID \d+/);
    assert.equal(lock.p.exitCode, null, '판은 프로세스를 끄지 않는다');
    await lander.sweepLeftovers({ last: true });
    assert.equal(sent.length, 1, '한 번만');
    assert.ok(store.events.some((e) => e.type === 'worktree_leftover' && e.data.gone === false));
  } finally { await lock.stop(); }
});

test('살아 있는 .git 표시가 있으면 지우지 않는다. gitdir이 사라진 .git 파일은 반쯤 지워진 자리다', () => {
  const base = tmp('mtask-wtleft-mark-');
  const live = path.join(base, 'live'); fs.mkdirSync(path.join(live, 'gd'), { recursive: true });
  fs.writeFileSync(path.join(live, '.git'), 'gitdir: ' + path.join(live, 'gd') + '\n'); fs.writeFileSync(path.join(live, 'x.txt'), 'x');
  assert.equal(liveGitMark(live), true);
  assert.equal(finishRemove(live).refused, 'git');
  assert.equal(fs.existsSync(path.join(live, 'x.txt')), true);
  assert.equal(halfRemoved(live, false), false);
  const dang = path.join(base, 'dang'); fs.mkdirSync(path.join(dang, 'sub'), { recursive: true });
  fs.writeFileSync(path.join(dang, '.git'), 'gitdir: ' + path.join(base, 'nope', 'worktrees', 'dang') + '\n'); fs.writeFileSync(path.join(dang, 'sub', 'y.txt'), 'y');
  assert.equal(liveGitMark(dang), false);
  assert.equal(halfRemoved(dang, false), true);
  assert.equal(halfRemoved(dang, true), false, 'git 목록에 있으면 반쯤 지워진 것이 아니다');
  const store = memStore(); markGoneWorktree(store, dang);
  assert.equal(inGoneWorktree(store, dang), true, 'gitdir이 사라진 .git 파일이 있어도 다시 열지 않는다');
  assert.equal(finishRemove(dang).gone, true);
  const dirGit = path.join(base, 'repo'); fs.mkdirSync(path.join(dirGit, '.git'), { recursive: true });
  assert.equal(liveGitMark(dirGit), true);
});

test('다시 치우기: 다시 git 워크트리가 된 자리는 건드리지 않고 표시만 지운다', () => {
  const base = tmp('mtask-wtleft-revive-');
  const wt = path.join(base, 'wt'); fs.mkdirSync(path.join(wt, '.git'), { recursive: true }); fs.writeFileSync(path.join(wt, 'k.txt'), 'k');
  const store = memStore(); markGoneWorktree(store, wt, { left: true, tries: 1 });
  const out = retryLeftovers(store);
  assert.equal(out[0].revived, true);
  assert.equal(fs.existsSync(path.join(wt, 'k.txt')), true);
  assert.equal(store.getMeta('goneWorktrees')[0].left, undefined);
});

test('지운 워크트리 자리에 저절로 열린 빈 워크스페이스는 닫는다(사람이 연 것·세션이 든 것은 남긴다)', () => {
  const base = tmp('mtask-wtleft-ws-');
  const mk = (n) => { const p = path.join(base, n); fs.mkdirSync(p); return p.split(path.sep).join('/'); };
  const a = mk('auto'), h = mk('human'), busy = mk('busy'), other = mk('other');
  const store = memStore();
  for (const p of [a, h, busy]) markGoneWorktree(store, p);
  store.workspaces = () => [{ key: 'ka', root: a, auto: true }, { key: 'kh', root: h, auto: false }, { key: 'kb', root: busy, auto: true }, { key: 'ko', root: other, auto: true }];
  store.closedWorkspaceKeys = () => [];
  const removed = [];
  const b = { store, sessions: new Map([['s1', { sessionId: 's1', workspaceKey: 'kb' }]]), removeWorkspace: (key, o) => removed.push([key, o && o.why]), log: () => {} };
  assert.deepEqual(closeGoneWorkspaces(b), ['ka']);
  assert.deepEqual(removed, [['ka', 'gone']]);
});
