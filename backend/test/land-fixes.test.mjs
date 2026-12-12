// 착지 뒤처리 버그 둘(2026-12-10 실제 판에서 봄):
// 1. 착지 뒤 브랜치가 안 지워졌다: claude -w 브랜치는 upstream이 origin/main이라 branch -d가 "not yet merged to refs/remotes/origin/main"으로 거절(branch_kept).
//    불변식: 대상에 들어간 브랜치는 upstream과 상관없이 지운다. 대상에 안 들어간 브랜치는 남긴다(not_merged).
// 2. atrium land <워커> 첫 호출이 "socket hang up"으로 끝났다: plan과 done 사이에 git(push의 pre-push hook)을 동기로 돌리는 동안 판이 쉬는 keep-alive 연결을 닫고,
//    CLI가 닫힌 소켓에 done을 실었다(done은 판에 닿지 않음). 불변식: 판의 keep-alive가 plan과 done 사이에 끝나도 done이 판에 닿고 land는 종료 코드 0.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { execFile, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Lander } from '../src/land.mjs';
import { inGoneWorktree, removeLeftover, markGoneWorktree } from '../src/wt-leftovers.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const tmp = (p) => fs.mkdtempSync(path.join(os.tmpdir(), p));
const G = (dir, ...a) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...a], { encoding: 'utf8', windowsHide: true }).trim();
const hasRef = (dir, ref) => { try { G(dir, 'rev-parse', '--verify', '--quiet', ref); return true; } catch { return false; } };

// dev가 주 체크아웃, main은 dev보다 뒤. 워커 브랜치의 upstream은 claude -w처럼 origin/main(여기서는 로컬 원격 저장소)
function repo() {
  const dir = tmp('mtask-landfix-');
  G(dir, 'init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(dir, 'a.txt'), 'a\n'); G(dir, 'add', '.'); G(dir, 'commit', '-q', '-m', 'init');
  const bare = tmp('mtask-landfix-origin-');
  G(bare, 'init', '-q', '--bare');
  G(dir, 'remote', 'add', 'origin', bare); G(dir, 'push', '-q', 'origin', 'main');
  G(dir, 'checkout', '-q', '-b', 'dev');
  return dir;
}
function worker(dir, name) {
  const wt = path.join(tmp('mtask-landfix-wt-'), name);
  G(dir, 'worktree', 'add', '-q', '-b', 'worktree-' + name, wt, 'dev');
  G(dir, 'branch', '--set-upstream-to=origin/main', 'worktree-' + name);
  fs.writeFileSync(path.join(wt, name + '.txt'), name + '\n'); G(wt, 'add', '.'); G(wt, 'commit', '-q', '-m', 'work ' + name);
  return wt;
}
const memStore = () => { const meta = new Map(); return { getMeta: (k) => (meta.has(k) ? JSON.parse(meta.get(k)) : null), setMeta: (k, v) => meta.set(k, JSON.stringify(v)) }; };
const lander = (store = memStore()) => new Lander({ store, sessions: new Map(), log: () => {} }, {}, { cleanDelayMs: 10 });
// 주 체크아웃 node_modules를 가리키는 junction(사람·에이전트가 워크트리에 두곤 한다)
function linkModules(wt, target) {
  fs.mkdirSync(path.join(target, 'pkg'), { recursive: true });
  fs.writeFileSync(path.join(target, 'pkg', 'index.js'), 'keep\n');
  for (const sub of ['app', 'backend']) { fs.mkdirSync(path.join(wt, sub), { recursive: true }); fs.symlinkSync(target, path.join(wt, sub, 'node_modules'), 'junction'); }
}

test('착지 뒤 치우기: upstream이 origin/main인 브랜치도 대상(dev)에 들어갔으면 지운다', async () => {
  const dir = repo();
  const wt = worker(dir, 'w1');
  G(dir, 'merge', '-q', '--ff-only', 'worktree-w1');
  // 옛 길(branch -d)은 이 브랜치를 거절한다: 같은 끝·같은 upstream의 쌍둥이 브랜치로 시험이 옛 버그 조건을 재현하는지 먼저 본다
  G(dir, 'branch', 'twin', 'worktree-w1'); G(dir, 'branch', '--set-upstream-to=origin/main', 'twin');
  assert.throws(() => execFileSync('git', ['-C', dir, 'branch', '-d', 'twin'], { stdio: 'pipe', windowsHide: true }), /not yet merged|not fully merged/);
  const r = await lander().clean({ root: dir, worktree: wt, branch: 'worktree-w1', target: 'dev', holder: dir });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.worktree, true);
  assert.equal(r.branch, true);
  assert.equal(hasRef(dir, 'refs/heads/worktree-w1'), false);
  assert.equal(fs.existsSync(wt), false);
});

test('착지 뒤 치우기: 대상에 안 들어간 브랜치는 지우지 않는다(not_merged)', async () => {
  const dir = repo();
  const wt = worker(dir, 'w2');
  const r = await lander().clean({ root: dir, worktree: wt, branch: 'worktree-w2', target: 'dev', holder: dir });
  assert.equal(r.ok, false);
  assert.equal(r.why, 'not_merged');
  assert.equal(hasRef(dir, 'refs/heads/worktree-w2'), true);
  assert.equal(fs.existsSync(wt), true);
});

test('착지 뒤 치우기: 워크트리를 먼저 지운 뒤 브랜치가 대상에 안 들어갔으면 남긴다', async () => {
  const dir = repo();
  const wt = worker(dir, 'w3');
  G(dir, 'worktree', 'remove', wt);
  const r = await lander().clean({ root: dir, worktree: wt, branch: 'worktree-w3', target: 'dev', holder: dir });
  assert.equal(r.ok, false);
  assert.equal(r.why, 'not_merged');
  assert.equal(hasRef(dir, 'refs/heads/worktree-w3'), true);
});

test('atrium land: 판이 plan과 done 사이(느린 push)에 쉬는 연결을 닫아도 done이 판에 닿는다', async () => {
  const dir = repo();
  const wt = worker(dir, 'w4');
  // push를 느리게: pre-push hook이 판의 keep-alive보다 오래 잔다
  const hooks = path.join(dir, '.git', 'hooks');
  fs.writeFileSync(path.join(hooks, 'pre-push'), '#!/bin/sh\nsleep 2\n');
  try { fs.chmodSync(path.join(hooks, 'pre-push'), 0o755); } catch {}
  const seen = [];
  const srv = http.createServer((req, res) => {
    let b = ''; req.setEncoding('utf8'); req.on('data', (d) => (b += d));
    req.on('end', () => {
      const body = b ? JSON.parse(b) : {};
      seen.push(req.url + ' ' + (body.action || ''));
      const send = (o) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
      if (req.url !== '/branch/land') return send({ error: { code: 'unknown', message: 'unknown' } });
      // 판(keepAliveTimeout 5초)이 쉬는 연결을 닫는 것을 앞당겨 흉내 낸다: plan 답 뒤 0.2초에 그 연결을 닫는다(머리글은 그대로 keep-alive)
      if (body.action === 'plan') { res.on('finish', () => setTimeout(() => req.socket.destroy(), 200)); return send({ result: { mode: 'self', worktree: wt, branch: 'worktree-w4', target: 'dev', holder: dir, push: true, root: dir } }); }
      return send({ result: { landed: true, tip: body.tip, target: 'dev', branch: 'worktree-w4' } });
    });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  try {
    const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('ATRIUM_')));
    const env = { ...clean, ATRIUM_PORT: String(srv.address().port), ATRIUM_SESSION_ID: 's1', ATRIUM_SESSION_TOKEN: 'tok', ATRIUM_LANG: 'ko' };
    const r = await new Promise((resolve) => execFile(process.execPath, [path.join(HERE, '..', 'bin', 'atrium-child.mjs'), 'land'], { cwd: wt, env, timeout: 60000 }, (err, stdout, stderr) => resolve({ code: err ? err.code : 0, stdout, stderr })));
    assert.equal(r.code, 0, r.stdout + r.stderr);
    assert.doesNotMatch(r.stdout + r.stderr, /hang up|ECONNRESET/);
    assert.ok(seen.includes('/branch/land done'), seen.join(', '));
    assert.equal(G(dir, 'rev-parse', 'dev'), G(dir, 'rev-parse', 'worktree-w4'));
  } finally { srv.close(); srv.closeAllConnections(); }
});

test('착지 뒤 치우기: node_modules junction이 있어도 워크트리 폴더를 남기지 않고, junction 대상은 건드리지 않는다', async () => {
  const dir = repo();
  const wt = worker(dir, 'w5');
  const target = tmp('mtask-landfix-modules-');
  linkModules(wt, target);
  fs.appendFileSync(path.join(dir, '.git', 'info', 'exclude'), '\nnode_modules\n');
  G(dir, 'merge', '-q', '--ff-only', 'worktree-w5');
  const store = memStore();
  const r = await lander(store).clean({ root: dir, worktree: wt, branch: 'worktree-w5', target: 'dev', holder: dir });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(fs.existsSync(wt), false, 'worktree folder left: ' + (fs.existsSync(wt) ? fs.readdirSync(wt).join(',') : ''));
  assert.equal(fs.readFileSync(path.join(target, 'pkg', 'index.js'), 'utf8'), 'keep\n'); // 링크를 따라 지우지 않았다
  assert.equal(inGoneWorktree(store, wt), true);
  assert.equal(inGoneWorktree(store, path.join(wt, 'backend')), true);
});

test('남은 폴더 치우기: 링크는 링크만, 링크 아닌 파일은 남긴다', () => {
  const wt = tmp('mtask-landfix-left-');
  const target = tmp('mtask-landfix-modules-');
  linkModules(wt, target);
  fs.writeFileSync(path.join(wt, 'app', 'note.txt'), 'x\n');
  const r = removeLeftover(wt);
  assert.equal(r.gone, false);
  assert.equal(r.links, 2);
  assert.deepEqual(r.left.map((p) => path.basename(p)), ['note.txt', 'app']);
  assert.equal(fs.existsSync(path.join(wt, 'backend')), false);
  assert.equal(fs.readFileSync(path.join(target, 'pkg', 'index.js'), 'utf8'), 'keep\n');
});

test('리포 스스로 찾기 막기: 판이 지운 워크트리 자리는 다시 git 워크트리가 되기 전까지 막는다', () => {
  const store = memStore();
  const wt = tmp('mtask-landfix-gone-');
  assert.equal(inGoneWorktree(store, wt), false);
  markGoneWorktree(store, wt.split(path.sep).join('\\')); // 역슬래시 경로로 남겨도 같은 자리
  assert.equal(inGoneWorktree(store, wt), true);
  assert.equal(inGoneWorktree(store, path.join(wt, 'app')), true);
  assert.equal(inGoneWorktree(store, wt + '-other'), false);
  fs.writeFileSync(path.join(wt, '.git'), 'gitdir: x\n'); // gitdir이 없는 .git 파일은 반쯤 지워진 자리다(wt-leftover): 여전히 막는다
  assert.equal(inGoneWorktree(store, wt), true);
  fs.mkdirSync(path.join(wt, 'x')); // 같은 이름으로 다시 만든 워크트리(gitdir이 있다)
  assert.equal(inGoneWorktree(store, wt), false);
});
