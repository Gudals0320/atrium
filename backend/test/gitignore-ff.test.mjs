// 워커 워크트리의 추적 안 된 .atrium/.gitignore가 첫 ff 병합(git merge --ff-only origin/dev)을 막던 버그(know 코호트의 가장 흔한 함정).
// 워크트리가 .atrium/.gitignore를 아직 추적하지 않는 옛 기준(예: origin/main)에서 만들어지고, 판이 진행 메모 자리를 만들 때(progressOf → ensureAtriumDir)
// 그 파일을 새로 써서 "untracked working tree files would be overwritten by merge"로 ff가 멈췄다. 그래서 워크트리에 .atrium/topics가 없어 정본이 안 보였다.
// 불변식: HEAD·인덱스가 추적하지 않고 다른 브랜치·원격이 추적하는 .atrium/.gitignore는 판이 워크 트리에 쓰지 않는다(런타임 폴더는 공통 info/exclude로 git 밖).
//   이미 추적하는 저장소, 어디에도 없는 새 저장소의 동작은 그대로다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { ensureAtriumDir, excludeFileOf, RUNTIME_DIRS } from '../src/doc-check.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-gff-'));
const g = (cwd, ...args) => execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', '-c', 'core.autocrlf=false', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const put = (root, rel, text) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); };
const has = (p) => fs.existsSync(p);
const BOARD_IGNORE = '# Atrium: runtime folders the board writes (kept out of git). Docs and settings in .atrium/ are tracked.\n' + RUNTIME_DIRS.map((d) => '/' + d + '/').join('\n') + '\n';

// origin: main(옛 기준, .atrium 없음) → dev(.atrium/.gitignore와 정본 주제를 추적). 클론은 main만 받고 origin/dev는 원격 추적 브랜치로만 있다.
// 워커 워크트리는 main에서 연다(claude -w가 기본 브랜치에서 여는 꼴)
function setup() {
  const base = tmp();
  const origin = path.join(base, 'origin');
  fs.mkdirSync(origin);
  g(origin, 'init', '-q', '-b', 'main');
  put(origin, 'a.txt', 'a\n');
  g(origin, 'add', '-A'); g(origin, 'commit', '-q', '-m', 'base');
  g(origin, 'checkout', '-q', '-b', 'dev');
  ensureAtriumDir(origin);
  put(origin, '.atrium/topics/t.md', '# 주제\n');
  g(origin, 'add', '-A'); g(origin, 'commit', '-q', '-m', 'atrium');
  g(origin, 'checkout', '-q', 'main');
  const clone = path.join(base, 'clone');
  g(base, 'clone', '-q', origin, clone);
  const wt = path.join(base, 'wt');
  g(clone, 'worktree', 'add', '-q', '-b', 'w', wt, 'main');
  return { base, clone, wt };
}
// 판이 진행 메모 자리를 만들 때 하는 일(work-units progressOf)과 워커가 메모를 쓰는 일
function boardMakesProgress(wt) {
  ensureAtriumDir(wt);
  fs.mkdirSync(path.join(wt, '.atrium', 'progress'), { recursive: true });
  put(wt, '.atrium/progress/w-u1.md', '# 진행\n');
}
const ffOk = (wt) => { try { g(wt, 'merge', '--ff-only', 'origin/dev'); return null; } catch (e) { return String(e.stderr || e.message); } };

test('gitignore-ff: 옛 기준 워크트리에서 판이 진행 메모 자리를 만들어도 첫 ff 병합이 된다(정본이 보이고 메모는 git 밖)', () => {
  const { wt } = setup();
  boardMakesProgress(wt);
  assert.equal(has(path.join(wt, '.atrium/.gitignore')), false, '판이 추적 안 된 .atrium/.gitignore를 쓰지 않는다');
  assert.equal(g(wt, 'status', '--porcelain'), '', '진행 메모는 git 밖(공통 info/exclude)');
  assert.equal(ffOk(wt), null);
  assert.ok(has(path.join(wt, '.atrium/topics/t.md')), 'ff 뒤 정본 주제가 보인다');
  assert.ok(has(path.join(wt, '.atrium/progress/w-u1.md')), '메모는 남는다');
  assert.equal(g(wt, 'status', '--porcelain'), '');
  // ff 뒤에는 추적하는 파일이 있으니 예전처럼 그 파일을 쓴다(빠진 줄만 더함: 다 있으니 그대로)
  const before = fs.readFileSync(path.join(wt, '.atrium/.gitignore'), 'utf8');
  const r = ensureAtriumDir(wt);
  assert.deepEqual(r.ignoreAdded, []);
  assert.deepEqual(r.excludeAdded, []);
  assert.equal(fs.readFileSync(path.join(wt, '.atrium/.gitignore'), 'utf8'), before);
});

test('gitignore-ff: 옛 판이 이미 써 둔 추적 안 된 .atrium/.gitignore(판이 쓴 줄만)는 걷고 exclude로 옮겨 ff가 된다', () => {
  const { wt } = setup();
  put(wt, '.atrium/.gitignore', BOARD_IGNORE);
  put(wt, '.atrium/progress/w-u1.md', '# 진행\n');
  assert.match(ffOk(wt) || '', /untracked working tree files would be overwritten/, '고치기 전 증상 재현');
  const r = ensureAtriumDir(wt);
  assert.equal(r.healed, true);
  assert.equal(has(path.join(wt, '.atrium/.gitignore')), false);
  assert.equal(g(wt, 'status', '--porcelain'), '');
  assert.equal(ffOk(wt), null);
  assert.ok(has(path.join(wt, '.atrium/topics/t.md')));
  assert.ok(has(path.join(wt, '.atrium/progress/w-u1.md')));
});

test('gitignore-ff: 사람이 줄을 더한 추적 안 된 .atrium/.gitignore는 지우지 않는다', () => {
  const { wt } = setup();
  const mine = BOARD_IGNORE + '/scratch/\n';
  put(wt, '.atrium/.gitignore', mine);
  const r = ensureAtriumDir(wt);
  assert.equal(r.healed, false);
  assert.equal(fs.readFileSync(path.join(wt, '.atrium/.gitignore'), 'utf8'), mine);
});

test('gitignore-ff: 어디에도 추적되지 않는 새 저장소는 예전처럼 .atrium/.gitignore를 쓰고 exclude는 건드리지 않는다', () => {
  const root = tmp();
  g(root, 'init', '-q', '-b', 'main');
  put(root, 'a.txt', 'a\n');
  g(root, 'add', '-A'); g(root, 'commit', '-q', '-m', 'base');
  const exBefore = fs.readFileSync(excludeFileOf(root), 'utf8');
  const r = ensureAtriumDir(root);
  assert.equal(fs.readFileSync(path.join(root, '.atrium/.gitignore'), 'utf8'), BOARD_IGNORE);
  assert.deepEqual(r.excludeAdded, []);
  assert.equal(fs.readFileSync(excludeFileOf(root), 'utf8'), exBefore);
  // 아직 커밋 없는 저장소(HEAD 없음)도 같다
  const fresh = tmp();
  g(fresh, 'init', '-q', '-b', 'main');
  ensureAtriumDir(fresh);
  assert.equal(fs.readFileSync(path.join(fresh, '.atrium/.gitignore'), 'utf8'), BOARD_IGNORE);
});

test('gitignore-ff: 이미 추적하는 저장소(주 체크아웃)는 그대로이고, 옛 /.atrium/ exclude 줄은 걷되 런타임 줄 묶음은 남긴다', () => {
  const { clone, wt } = setup();
  const ex = excludeFileOf(wt);
  assert.equal(ex, excludeFileOf(clone), '워크트리 exclude는 공통 git 폴더의 것');
  fs.appendFileSync(ex, '# Atrium: board folder (outside git)\n/.atrium/\n');
  ensureAtriumDir(wt);
  const txt = fs.readFileSync(ex, 'utf8');
  assert.doesNotMatch(txt, /^\/\.atrium\/$/m, '옛 /.atrium/ 줄은 걷는다');
  for (const d of RUNTIME_DIRS) assert.match(txt, new RegExp('^/\\.atrium/' + d + '/$', 'm'));
  // 두 번 불러도 줄이 겹치지 않는다
  ensureAtriumDir(wt);
  assert.equal(fs.readFileSync(ex, 'utf8'), txt);
  // origin/dev를 받은 주 체크아웃: 추적하는 파일이 있으니 예전 동작(빠진 줄만 더함)
  g(clone, 'checkout', '-q', '-b', 'dev', 'origin/dev');
  const ig = path.join(clone, '.atrium/.gitignore');
  fs.writeFileSync(ig, '/records/\n');
  const r = ensureAtriumDir(clone);
  assert.deepEqual(r.excludeAdded, []);
  assert.equal(r.healed, false);
  assert.deepEqual(r.ignoreAdded, RUNTIME_DIRS.filter((d) => d !== 'records').map((d) => '/' + d + '/'));
});
