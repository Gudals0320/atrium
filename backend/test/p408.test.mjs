// P408 시험: 새 리포의 첫 atrium know가 빈 결과를 돌려주던 버그.
// 판의 "Git 저장소로 시작"은 빈 첫 커밋만 만들어, 그 뒤 몇 분 동안 리포 파일이 모두 추적되지 않았고 색인은 docs/·experiments/만 넣었다.
// 불변식: (1) git이 무시하지 않는 파일은 추적 여부와 상관없이 색인에 든다(무시된 것은 빠진다). (2) 처음 짓기는 상한(deadlineAt)까지만 하고
// 지은 만큼에서 찾으며 "짓는 중" 줄을 붙인다. 덜 지은 색인은 지운 원천을 빼지 않고, 이어 지으면 한 번에 지은 것과 같다.
// (3) 미리 짓기는 worker에서 나눠 지어 판의 이벤트 고리를 막지 않는다. (4) 결과가 없으면 색인에 든 원천 수를 보인다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { refresh, search, runOp, closeAll, indexOf, isBuilt } from '../src/know-core.mjs';
import { listFiles } from '../src/know-sources.mjs';
import { KnowService } from '../src/know.mjs';
import { until } from './wait.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-p408-'));
const write = (root, rel, text) => { const f = path.join(root, ...rel.split('/')); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); return f; };
const git = (root, args) => execFileSync('git', ['-C', root, '-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], { encoding: 'utf8' });
// 판이 새로 만든 리포 흉내: git init과 빈 첫 커밋, 그 뒤 에이전트가 만든(아직 커밋 안 한) 파일들
function newRepo() {
  const root = tmp();
  execFileSync('git', ['init', '-q', '-b', 'main', root]);
  git(root, ['commit', '-q', '--allow-empty', '-m', 'init']);
  write(root, '.gitignore', 'secret-notes/\n*.log\n');
  write(root, 'CLAUDE.md', '# 프로젝트\n\n시뮬레이터 구조: src는 코드, docs는 문서다. 현재 상태는 docs/BRIEF.md를 본다.\n');
  write(root, 'README.md', '# Simulator\n\nThe simulator structure is described in docs/ARCH.md.\n');
  write(root, 'src/solver.mjs', '// solver: 시뮬레이터의 풀이기. 격자를 받아 퍼텐셜을 푼다\nexport const s = 1;\n');
  write(root, 'secret-notes/plan.md', '# 무시됨\n\nignoredword 시뮬레이터\n');
  write(root, 'run.log', 'ignoredword\n');
  return root;
}
const ctxOf = (root, data) => ({ root, key: root, dbFile: null, indexFile: path.join(data, 'idx.sqlite') });

test('P408 새 리포: 빈 첫 커밋 뒤 추적 안 된 글·코드 주석이 첫 물음에 나온다. git이 무시하는 것은 빠진다', () => {
  const root = newRepo(); const data = tmp();
  try {
    const ctx = ctxOf(root, data);
    const r = search(ctx, { q: '시뮬레이터 구조와 현재 상태' });
    assert.ok(r.built, '첫 물음에 지었다');
    const ps = r.results.map((x) => x.pointer.replace(/:.*$/, ''));
    assert.ok(ps.includes('CLAUDE.md'), `추적 안 된 CLAUDE.md가 나온다: ${ps}`);
    assert.ok(search(ctx, { q: '퍼텐셜 풀이기' }).results.some((x) => x.pointer.startsWith('src/solver.mjs')), '추적 안 된 코드의 주석도');
    assert.ok(search(ctx, { q: 'simulator structure' }).results.some((x) => x.pointer.startsWith('README.md')));
    assert.equal(search(ctx, { q: 'ignoredword' }).results.length, 0, '.gitignore에 든 것은 넣지 않는다');
    // 짓는 차례: 방향 잡기 문서(README·CLAUDE) → 코드
    const order = listFiles(root).files.map((f) => f.rel);
    assert.ok(order.indexOf('CLAUDE.md') < order.indexOf('src/solver.mjs') && order.indexOf('README.md') < order.indexOf('src/solver.mjs'), order.join(','));
    assert.equal(listFiles(root).files.find((f) => f.rel === 'CLAUDE.md').tracked, false, '추적 여부는 그대로 적는다(날짜는 파일 시각)');
  } finally { closeAll(); }
});

test('P408 git이 아닌 폴더: 첫 물음에 폴더 전체(글·코드 주석)가 나온다', () => {
  const root = tmp(); const data = tmp();
  try {
    write(root, 'notes/network.md', '# Network diagnostics\n\nInternet speed check with ping and traceroute.\n');
    write(root, 'tools/speed.ps1', '# internet speed: 다운로드 속도를 잰다\nWrite-Host 1\n');
    const r = search(ctxOf(root, data), { q: 'network diagnostics internet speed' });
    assert.ok(r.built);
    assert.deepEqual(r.results.map((x) => x.pointer.replace(/:.*$/, '')).sort(), ['notes/network.md', 'tools/speed.ps1']);
  } finally { closeAll(); }
});

test('P408 처음 짓기 상한: 넘기면 지은 만큼에서 찾고 짓는 중 줄을 붙인다. 이어 지으면 한 번에 지은 것과 같고, 덜 지은 동안 지운 원천을 빼지 않는다', () => {
  const root = newRepo(); const data = tmp(); const data2 = tmp();
  for (let i = 0; i < 30; i++) write(root, `docs/log/p${i}-note.md`, `# P${i}\n\nnote ${i} quokkaword\n`);
  try {
    const ctx = ctxOf(root, data);
    // 상한이 이미 지났다: 새 파일 하나만 짓고 찾는다(git 이력은 읽는다). 하나는 늘 지어 이어 짓기가 앞으로 간다
    const r = runOp('search', { ctx, q: '시뮬레이터 구조', deadlineAt: Date.now() - 1 });
    assert.ok(r.result.building, 'building 칸');
    assert.equal(r.result.building.done, 1); assert.ok(r.result.building.total >= 33, String(r.result.building.total));
    assert.ok(r.result.building.eta >= 5);
    const lines = r.out.split('\n');
    assert.match(lines[1], /^색인을 아직 짓는 중이다\(파일 1\/\d+곳\)\. 지금까지 지은 만큼에서 찾았다\. 판이 뒤에서 이어 지으니 \d+초쯤 뒤 다시 묻는다$/);
    assert.match(lines[0], /^총 \d+자 · /); assert.equal(r.total, r.out.length);
    assert.equal(isBuilt(ctx), false, '덜 지었으면 builtAt이 없다');
    // 나눠 짓기(미리 짓기와 같은 길): 조각마다 커밋하고 이어 짓는다
    let slices = 0;
    for (;;) { const p = runOp('prebuild', { ctx, sliceMs: 1 }); if (p.built || !p.partial) break; if (++slices > 100) assert.fail('끝나지 않는다'); }
    assert.equal(isBuilt(ctx), true);
    const full = refresh(ctxOf(root, data2));
    assert.equal(indexOf(ctx.indexFile).stats().sources, full.sources, '이어 지은 색인 = 한 번에 지은 색인');
    const after = runOp('search', { ctx, q: '시뮬레이터 구조', deadlineAt: Date.now() - 1 });
    assert.equal(after.result.building, undefined, '다 지은 색인은 상한과 상관없이 바뀐 것만 고친다');
    assert.ok(after.result.results.some((x) => x.pointer.startsWith('CLAUDE.md')));
    // 덜 지은 색인(builtAt 없음)에서 파일을 지워도 상한에 닿은 고침은 원천을 빼지 않는다. 끝까지 지으면 뺀다
    indexOf(ctx.indexFile).setMeta('builtAt', null);
    fs.rmSync(path.join(root, 'docs', 'log', 'p0-note.md'));
    write(root, 'docs/new-a.md', '# A\n\nnew a\n'); write(root, 'docs/new-b.md', '# B\n\nnew b\n'); // 새 파일 둘: 상한이 첫 파일 뒤에 끊는다
    const part = refresh({ ...ctx, deadlineAt: Date.now() - 1 });
    assert.ok(part.partial); assert.equal(part.removed, 0);
    assert.ok(indexOf(ctx.indexFile).source('docs/log/p0-note.md'), '덜 지은 동안은 남는다');
    const fin = refresh(ctx);
    assert.ok(!fin.partial); assert.equal(fin.removed, 1); assert.equal(indexOf(ctx.indexFile).source('docs/log/p0-note.md'), null);
  } finally { closeAll(); }
});

test('P408 결과가 없으면 색인에 든 원천 수를 보이고, 원천이 없으면 무엇을 넣는지 말한다', () => {
  const root = newRepo(); const data = tmp();
  const empty = tmp(); execFileSync('git', ['init', '-q', empty]); write(empty, '.gitignore', '*\n'); write(empty, 'a.md', 'x\n');
  try {
    const r = runOp('search', { ctx: ctxOf(root, data), q: 'zzzqqq nothing' });
    assert.equal(r.result.results.length, 0);
    assert.match(r.out, /\n없다\(색인에 든 원천 \d+곳\)\. 낱말을 바꾸거나 --kind를 뺀다\n$/);
    const e = runOp('search', { ctx: ctxOf(empty, tmp()), q: 'anything here' });
    assert.equal(e.result.sources, 0);
    assert.match(e.out, /없다\. 이 워크스페이스의 색인에 든 원천이 없다\(git이 무시하지 않는/);
  } finally { closeAll(); }
});

test('P408 서비스: 첫 물음이 상한에 닿으면 판이 뒤에서 이어 짓고(worker), 미리 짓기는 이벤트 고리를 막지 않으며 다 지은 색인은 다시 짓지 않는다', async () => {
  const root = newRepo(); const data = tmp();
  // 짓기에 시간이 좀 드는 크기(파일 1,500곳)
  for (let i = 0; i < 1500; i++) write(root, `src/m${i}.mjs`, `// 모듈 ${i}: 격자 조각 ${i}을 푼다. walrusword${i % 7}\nexport const v${i} = ${i};\n`);
  const key = 'k-p408';
  const logs = [];
  const board = { store: { getWorkspace: (k) => (k === key ? { root } : null), openTryOf: () => null }, log: (m) => logs.push(m) };
  const know = new KnowService(board, { dataDir: data, firstWaitMs: 0 });
  try {
    const ws = { key, root };
    const r = await know.handle({ action: 'search', q: '시뮬레이터 구조' }, { workspace: ws });
    assert.ok(r.result.building, '상한 0: 지은 만큼에서 찾았다');
    assert.match(r.out, /색인을 아직 짓는 중이다/);
    const rec = JSON.parse(fs.readFileSync(know.usageFile, 'utf8').trim().split('\n').pop());
    assert.ok(rec.building && rec.building.total > 1500, '사용 기록에 덜 지은 것을 남긴다');
    // 이어 짓기가 돌고 있다(같은 키로 다시 시작하지 않는다)
    const p = know.prebuilds.get(key);
    assert.ok(p, '판이 뒤에서 이어 짓는다');
    assert.equal(know.prebuild(key, 'again'), p, '겹쳐 시작하지 않는다');
    // 이벤트 고리: 짓는 동안 10ms 시계의 가장 긴 틈
    let last = Date.now(); let gap = 0;
    const iv = setInterval(() => { const n = Date.now(); gap = Math.max(gap, n - last); last = n; }, 10);
    const done = await p;
    clearInterval(iv);
    assert.ok(done.built && done.slices >= 1, JSON.stringify(done));
    assert.ok(gap < 1000, `판의 이벤트 고리가 ${gap}ms 막혔다`);
    assert.ok(logs.some((m) => /know prebuild k-p408 \(partial\)/.test(m)));
    const r2 = await know.handle({ action: 'search', q: 'walrusword3' }, { workspace: ws });
    assert.equal(r2.result.building, undefined); assert.ok(r2.result.results.length > 0);
    // 다 지은 색인의 미리 짓기는 조각 없이 돌아온다
    const again = await know.prebuild(key, 'spawn');
    assert.deepEqual([again.built, again.slices], [true, 0]);
    // prebuildSoon: 늦춰 시작(타이머), 닫으면 타이머도 지운다
    assert.equal(know.prebuildSoon(key, 'spawn'), null);
    assert.ok(know.prebuildTimers.has(key));
  } finally { await know.close(); }
  assert.equal(know.prebuildTimers.size, 0); assert.equal(know.worker, null);
  assert.equal(know.prebuild(key, 'closed'), null, '닫은 뒤에는 시작하지 않는다');
});

test('P408 서비스: 리포를 열면 첫 물음 전에 뒤에서 다 지어 둔다(첫 물음에 짓는 중 줄이 없다)', async () => {
  const root = newRepo(); const data = tmp();
  const key = 'k-open';
  const board = { store: { getWorkspace: (k) => (k === key ? { root } : null), openTryOf: () => null }, log: () => {} };
  const know = new KnowService(board, { dataDir: data });
  try {
    const p = know.prebuild(key, 'open');
    await p;
    await until(() => !know.prebuilds.has(key));
    const r = await know.handle({ action: 'search', q: '시뮬레이터 구조와 현재 상태' }, { workspace: { key, root } });
    assert.equal(r.result.built, undefined, '이미 지었으니 묻기 전 고침도 짧다(3초 안이면 건너뜀)');
    assert.ok(r.result.results.some((x) => x.pointer.startsWith('CLAUDE.md')));
  } finally { await know.close(); }
});
