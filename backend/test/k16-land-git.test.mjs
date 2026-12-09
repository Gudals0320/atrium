// k16 단위 시험: 워커 착지의 git 일(land-git.mjs landGit). 진짜 임시 git 저장소(dev가 주 체크아웃에 걸림, 워커 워크트리).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { landGit, landErrorCode } from '../src/land-git.mjs';

const tmp = (p = 'mtask-k16-') => fs.mkdtempSync(path.join(os.tmpdir(), p));
const G = (dir, ...a) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...a], { encoding: 'utf8', windowsHide: true }).trim();
const commit = (dir, file, text, msg = file) => { fs.writeFileSync(path.join(dir, file), text); G(dir, 'add', '.'); G(dir, 'commit', '-q', '-m', msg); return G(dir, 'rev-parse', 'HEAD'); };

function repo() {
  const main = tmp();
  G(main, 'init', '-q', '-b', 'dev');
  commit(main, 'a.txt', 'a\n', 'init');
  return main;
}
function worker(main, name) {
  const wt = path.join(tmp('mtask-k16-wt-'), name);
  G(main, 'worktree', 'add', '-q', '-b', 'worktree-' + name, wt, 'dev');
  return { wt, branch: 'worktree-' + name };
}

test('land: ff-only into the checkout that holds the target', () => {
  const main = repo(); const w = worker(main, 'a');
  const tip = commit(w.wt, 'b.txt', 'b\n');
  const r = landGit({ cwd: w.wt, branch: w.branch, target: 'dev', holder: main });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.moved, true);
  assert.equal(G(main, 'rev-parse', 'dev'), tip);
  assert.equal(fs.readFileSync(path.join(main, 'b.txt'), 'utf8').trim(), 'b'); // 주 체크아웃의 파일도 따라왔다
  assert.equal(G(main, 'rev-list', '--merges', '--count', 'dev'), '0'); // 병합 커밋 없음: 시험한 트리 그대로
});

test('land: target moved ahead is refused (behind), nothing moves', () => {
  const main = repo(); const a = worker(main, 'a'); const b = worker(main, 'b');
  commit(a.wt, 'a2.txt', 'x\n');
  assert.equal(landGit({ cwd: a.wt, branch: a.branch, target: 'dev', holder: main }).ok, true);
  const devNow = G(main, 'rev-parse', 'dev');
  commit(b.wt, 'b2.txt', 'y\n');
  const r = landGit({ cwd: b.wt, branch: b.branch, target: 'dev', holder: main });
  assert.equal(r.ok, false); assert.equal(r.code, 'behind');
  assert.equal(G(main, 'rev-parse', 'dev'), devNow);
  // 다시 합치고 착지하면 된다
  G(b.wt, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'merge', '-q', '--no-edit', 'dev');
  const r2 = landGit({ cwd: b.wt, branch: b.branch, target: 'dev', holder: main });
  assert.equal(r2.ok, true, JSON.stringify(r2));
  assert.equal(G(main, 'rev-parse', 'dev'), G(b.wt, 'rev-parse', 'HEAD'));
});

test('land: uncommitted changes in the worker tree are refused (dirty)', () => {
  const main = repo(); const w = worker(main, 'a');
  commit(w.wt, 'b.txt', 'b\n');
  fs.writeFileSync(path.join(w.wt, 'loose.txt'), 'x');
  const r = landGit({ cwd: w.wt, branch: w.branch, target: 'dev', holder: main });
  assert.equal(r.code, 'dirty'); assert.deepEqual(r.files, ['loose.txt']);
});

test('land: overlapping uncommitted file in the holder is refused (holder_dirty), unrelated ones are fine', () => {
  const main = repo(); const w = worker(main, 'a');
  commit(w.wt, 'a.txt', 'changed\n');
  fs.writeFileSync(path.join(main, 'a.txt'), 'local edit\n');
  const r = landGit({ cwd: w.wt, branch: w.branch, target: 'dev', holder: main });
  assert.equal(r.ok, false); assert.equal(r.code, 'holder_dirty'); assert.ok(r.files.includes('a.txt'), JSON.stringify(r));
  assert.equal(fs.readFileSync(path.join(main, 'a.txt'), 'utf8'), 'local edit\n'); // 사람의 변경을 건드리지 않는다
  fs.writeFileSync(path.join(main, 'a.txt'), 'a\n');
  fs.writeFileSync(path.join(main, 'other.txt'), 'unrelated\n');
  assert.equal(landGit({ cwd: w.wt, branch: w.branch, target: 'dev', holder: main }).ok, true);
});

test('land: index.lock in the holder reads as locked', () => {
  const main = repo(); const w = worker(main, 'a');
  commit(w.wt, 'b.txt', 'b\n');
  fs.writeFileSync(path.join(main, '.git', 'index.lock'), '');
  const r = landGit({ cwd: w.wt, branch: w.branch, target: 'dev', holder: main });
  fs.rmSync(path.join(main, '.git', 'index.lock'));
  assert.equal(r.ok, false); assert.equal(r.code, 'locked', JSON.stringify(r));
  assert.equal(landErrorCode("fatal: Unable to create 'x/.git/index.lock': File exists."), 'locked');
});

test('land: target not checked out anywhere moves only the ref', () => {
  const main = repo();
  G(main, 'branch', 'rel');
  const w = worker(main, 'a');
  const tip = commit(w.wt, 'b.txt', 'b\n');
  G(w.wt, 'branch', '-f', 'rel', 'dev'); // rel = dev 시작점
  const r = landGit({ cwd: w.wt, branch: w.branch, target: 'rel', holder: null });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(G(main, 'rev-parse', 'rel'), tip);
  assert.equal(G(main, 'rev-parse', 'dev'), G(main, 'rev-parse', 'HEAD')); // 주 체크아웃은 그대로
});

test('land: push on pushes the target; push failure still reports the local land', () => {
  const main = repo();
  const bare = tmp('mtask-k16-bare-');
  G(bare, 'init', '-q', '--bare');
  G(main, 'remote', 'add', 'origin', bare);
  G(main, 'push', '-q', '-u', 'origin', 'dev');
  const w = worker(main, 'a');
  const tip = commit(w.wt, 'b.txt', 'b\n');
  const r = landGit({ cwd: w.wt, branch: w.branch, target: 'dev', holder: main, push: true });
  assert.equal(r.ok, true, JSON.stringify(r)); assert.equal(r.pushed, 'origin');
  assert.equal(G(bare, 'rev-parse', 'dev'), tip);
  // push 끔: 원격은 그대로
  const tip2 = commit(w.wt, 'c.txt', 'c\n');
  assert.equal(landGit({ cwd: w.wt, branch: w.branch, target: 'dev', holder: main, push: false }).pushed, false);
  assert.equal(G(bare, 'rev-parse', 'dev'), tip);
  // push 실패(pre-push hook이 거절): 로컬 착지는 됐다
  const hook = path.join(main, '.git', 'hooks', 'pre-push');
  fs.writeFileSync(hook, '#!/bin/sh\necho blocked by hook >&2\nexit 1\n'); try { fs.chmodSync(hook, 0o755); } catch {}
  const tip3 = commit(w.wt, 'd.txt', 'd\n');
  const r3 = landGit({ cwd: w.wt, branch: w.branch, target: 'dev', holder: main, push: true });
  assert.equal(r3.ok, true); assert.equal(r3.pushed, false); assert.match(r3.pushError, /blocked by hook/);
  assert.equal(G(main, 'rev-parse', 'dev'), tip3);
  assert.notEqual(tip2, tip3);
});

test('land: already on the target is ok without moving', () => {
  const main = repo(); const w = worker(main, 'a');
  commit(w.wt, 'b.txt', 'b\n');
  landGit({ cwd: w.wt, branch: w.branch, target: 'dev', holder: main });
  const r = landGit({ cwd: w.wt, branch: w.branch, target: 'dev', holder: main });
  assert.equal(r.ok, true); assert.equal(r.moved, false);
});

test('land: 판 런타임(.atrium/ 아래 추적 안 한 것)은 깨끗함에서 빼고, 그 밖의 추적 안 한 파일은 막는다(k16 실시험)', () => {
  const main = repo(); const w = worker(main, 'rt');
  const tip = commit(w.wt, 'n.txt', 'n\n');
  fs.mkdirSync(path.join(w.wt, '.atrium', 'progress'), { recursive: true });
  fs.writeFileSync(path.join(w.wt, '.atrium', '.gitignore'), '/progress/\n');
  fs.writeFileSync(path.join(w.wt, '.atrium', 'progress', 'rt-u1.md'), 'memo\n');
  fs.writeFileSync(path.join(w.wt, 'forgot.txt'), 'x\n');
  const r = landGit({ cwd: w.wt, branch: w.branch, target: 'dev', holder: main });
  assert.equal(r.ok, false); assert.equal(r.code, 'dirty'); assert.deepEqual(r.files, ['forgot.txt']);
  fs.rmSync(path.join(w.wt, 'forgot.txt'));
  const r2 = landGit({ cwd: w.wt, branch: w.branch, target: 'dev', holder: main });
  assert.equal(r2.ok, true, JSON.stringify(r2)); assert.equal(G(main, 'rev-parse', 'dev'), tip);
});

test('치우기: 판 런타임만 남은 워크트리는 진행 메모를 주 체크아웃으로 옮기고 지운다. 다른 파일이 있으면 남긴다', async () => {
  const { Lander } = await import('../src/land.mjs');
  const L = new Lander({}, {}, { cleanDelayMs: 50 });
  const main = repo(); const w = worker(main, 'cl');
  commit(w.wt, 'c.txt', 'c\n');
  assert.equal(landGit({ cwd: w.wt, branch: w.branch, target: 'dev', holder: main }).ok, true);
  fs.mkdirSync(path.join(w.wt, '.atrium', 'progress'), { recursive: true });
  fs.writeFileSync(path.join(w.wt, '.atrium', '.gitignore'), '/progress/\n');
  fs.writeFileSync(path.join(w.wt, '.atrium', 'progress', 'cl-u1.md'), 'memo\n');
  fs.writeFileSync(path.join(w.wt, 'left.txt'), 'x\n');
  const job = { root: main, worktree: w.wt, branch: w.branch, target: 'dev', holder: main };
  assert.equal((await L.clean(job)).why, 'dirty'); assert.ok(fs.existsSync(w.wt));
  fs.rmSync(path.join(w.wt, 'left.txt'));
  const r = await L.clean(job);
  assert.deepEqual(r, { ok: true, worktree: true, branch: true });
  assert.ok(!fs.existsSync(w.wt));
  assert.equal(fs.readFileSync(path.join(main, '.atrium', 'progress', 'cl-u1.md'), 'utf8'), 'memo\n');
  assert.equal(G(main, 'branch', '--list', w.branch), '');
});
