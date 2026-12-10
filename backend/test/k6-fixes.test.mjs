// k6 시험: QA 지적 중 코드로 남은 것. 포인터 꼴 하나(경로:12·경로:L12·[경로:L12]·줄 없는 경로)를 know-text·doc-check·topiclink가 같게 읽고,
// know.json의 줄 없는 옛 파일 포인터가 글로 잘못 분류되지 않고(QA 2-2), lost_evidence가 주제 나누기·정본으로 옮기기를 사라짐으로 보지 않고(QA 2-5),
// .atrium/log 작업 파일과 .ignore가 추적 파일에도 듣는다(QA 2-3).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { checkDocs, topicPointers as docPointers, ensureAtriumDir, RUNTIME_DIRS } from '../src/doc-check.mjs';
import { parsePointer, isPointerShape, normalizeSuperseded, supersededOf, topicPointers as knowPointers, selfUnitOf, taskFileOf } from '../src/know-text.mjs';
import { listFiles } from '../src/know-sources.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-k6-'));
const g = (cwd, ...args) => execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', '-c', 'core.autocrlf=false', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const put = (root, rel, text) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); };
const PLAN_OK = '# 계획\n\n## 지금\n- a\n\n## 다음\n- b\n\n## 열린 결정\n- c\n';
const BRIEF_OK = '# 개요\n\n| 정한 것 | 까닭 |\n|---|---|\n| 짧은 행 | 짧다 |\n';
const arch = (files, extra = '') => '# 구조\n\n## 주제 라우팅\n\n| 주제 | 파일 | 관할 |\n|---|---|---|\n' + files.map((f) => `| ${f} | [${f}](${f}) | \`backend/src/**\` |\n`).join('') + extra;
const topic = (name, body = {}) => `# ${name}\n관할: x\n\n## 지금 기준\n${body.now || '- 지금.'}\n\n## 불변식과 함정\n- 함정.\n\n## 원문 입구\n${body.src || '- 없음.'}\n`;
const CODE = Array.from({ length: 40 }, (_, i) => '// 줄 ' + (i + 1)).join('\n') + '\n';
function repo(topics, { git = true, archExtra = '' } = {}) {
  const root = tmp();
  if (git) g(root, 'init', '-q');
  put(root, 'backend/src/a.mjs', CODE); put(root, 'backend/src/b.mjs', CODE);
  put(root, '.atrium/BRIEF.md', BRIEF_OK); put(root, '.atrium/PLAN.md', PLAN_OK);
  for (const [f, t] of Object.entries(topics)) put(root, '.atrium/' + f, t);
  put(root, '.atrium/ARCH.md', arch(Object.keys(topics), archExtra));
  if (git) { ensureAtriumDir(root); g(root, 'add', '-A'); g(root, 'commit', '-q', '-m', 'x'); }
  return root;
}
const codes = (res) => res.problems.map((p) => p.code + ':' + p.file).sort();

test('K6 포인터 꼴 하나: 경로:12 · 경로:L12 · 경로:L12-L20 · [경로:L12] · `경로:12`는 같은 값', () => {
  const want = { type: 'file', path: 'backend/src/a.mjs', a: 12, b: 12 };
  for (const s of ['backend/src/a.mjs:12', 'backend/src/a.mjs:L12', '[backend/src/a.mjs:L12]', '`backend/src/a.mjs:12`', '[`backend/src/a.mjs:L12`]']) assert.deepEqual(parsePointer(s), want, s);
  for (const s of ['backend/src/a.mjs:12-20', 'backend/src/a.mjs:L12-L20', 'backend/src/a.mjs:L12-20']) assert.deepEqual(parsePointer(s), { ...want, b: 20 }, s);
  assert.deepEqual(parsePointer('backend/src/a.mjs'), { type: 'file', path: 'backend/src/a.mjs', a: null, b: null });
  assert.equal(parsePointer('db:work_units/u1').type, 'db');
});

test('K6 topic 인용: doc-check와 know topiclink가 같은 파일 포인터를 본다(백틱·대괄호·:L, 펜스·관할 줄은 빼고)', () => {
  const text = [
    '# 가', '관할: `backend/src/*.mjs`, 가', '',
    '- 값 3 [backend/src/a.mjs:L12] `backend/src/b.mjs:L3-L5` [backend/src/a.mjs:7, .atrium/log/p1.md:L2] `backend/src/`',
    '- 링크 [topics/b.md](topics/b.md) 상자 [x] 문헌 [문헌 12쪽] `P12` `db:work_units/u1`',
    '```', '`backend/src/in-fence.mjs:1`', '```',
  ].join('\n');
  const d = docPointers(text).map((p) => [p.path.replace(/\/$/, ''), p.a, p.b]);
  const k = knowPointers(text).filter((p) => !/^(?:db|unit):/.test(p.target)).map((p) => [p.target, p.a, p.b]);
  const want = [['backend/src/b.mjs', 3, 5], ['backend/src', null, null], ['backend/src/a.mjs', 12, 12], ['backend/src/a.mjs', 7, 7], ['.atrium/log/p1.md', 2, 2]];
  assert.deepEqual(d, want);
  assert.deepEqual(k, want);
});

test('K6 stale_pointer: [경로:L12] 꼴도 없는 파일·줄 범위 밖을 잡는다', async () => {
  const root = repo({ 'topics/a.md': topic('가', { now: '- 없는 것 [backend/src/gone.mjs:L3]', src: '- 범위 밖 [backend/src/a.mjs:L39-L41] 맞는 것 [backend/src/b.mjs:L40]' }) });
  const res = await checkDocs(root);
  assert.deepEqual(codes(res), ['stale_pointer:.atrium/topics/a.md']);
  const p = res.problems[0];
  assert.equal(p.vars.n, 2); assert.equal(p.vars.sample, 'backend/src/gone.mjs:L3');
});

test('K6 QA 2-2: know.json old의 줄 없는 파일 경로는 포인터다(전에는 글로 분류돼 맞지 않았다). nowPointer는 포인터 꼴일 때만 자리로 본다', () => {
  assert.ok(isPointerShape('experiments/p357/p357-record.md'));
  assert.ok(isPointerShape('docs/log/p357-todo-push.md'));
  assert.ok(isPointerShape('backend/src/a.mjs:L12-L20'));
  assert.ok(isPointerShape('[.atrium/BRIEF.md:L49]'));
  assert.ok(isPointerShape('README.md:4'));
  assert.ok(!isPointerShape('docs/BRIEF.md (할 일 목록 행)'), '설명이 붙은 글은 자리가 아니다');
  assert.ok(!isPointerShape('app/src/renderer/lib/mission-lineage.js FOLD'));
  assert.ok(!isPointerShape('README.md'), '/ 없는 줄 없는 이름은 낱말일 수 있다');
  assert.ok(!isPointerShape('https://x.y/a.md'));
  const list = normalizeSuperseded([
    { id: 's1', old: ['experiments/p357/p357-record.md', 'app/src/renderer/lib/mission-lineage.js FOLD'], now: '지금은 이렇다', nowPointer: 'docs/BRIEF.md (할 일 목록 행)' },
  ]);
  assert.equal(list[0].old[0].type, 'pointer');
  assert.equal(list[0].old[1].type, 'text');
  const hit = { path: 'experiments/p357/p357-record.md', a: 3, b: 9, heading: '', body: '아무 글' };
  assert.deepEqual(supersededOf(list, hit).map((s) => s.id), ['s1'], '줄 없는 옛 파일 포인터가 그 파일의 결과를 대체됨으로 표시');
  // 설명 붙은 nowPointer는 자리 맞추기에 쓰지 않는다(BRIEF.md 전체를 빼 버리지 않는다)
  const brief = normalizeSuperseded([{ id: 's2', old: ['docs/BRIEF.md:10'], now: 'x', nowPointer: 'docs/BRIEF.md (할 일 목록 행)' }]);
  assert.deepEqual(supersededOf(brief, { path: 'docs/BRIEF.md', a: 10, b: 12, heading: '', body: '' }).map((s) => s.id), ['s2']);
  const now = normalizeSuperseded([{ id: 's3', old: ['docs/BRIEF.md:10'], now: 'x', nowPointer: '[docs/BRIEF.md:L10]' }]);
  assert.deepEqual(supersededOf(now, { path: 'docs/BRIEF.md', a: 10, b: 12, heading: '', body: '' }), [], '지금 문장의 자리 자체는 뺀다(:L 꼴도)');
});

test('K6 QA 2-5 lost_evidence: 주제를 둘로 나누거나 근거를 ARCH·BRIEF로 옮기면 사라진 것이 아니다', async () => {
  const foo = topic('푸', { now: '- `backend/src/a.mjs:3` [backend/src/b.mjs:L40]', src: '- `backend/src/b.mjs:1-2`' });
  const root = repo({ 'topics/foo.md': foo });
  assert.deepEqual((await checkDocs(root)).problems, []);
  // 나누기: foo.md → foo-a.md + foo-b.md(줄 번호도 밀림)
  fs.rmSync(path.join(root, '.atrium/topics/foo.md'));
  put(root, '.atrium/topics/foo-a.md', topic('푸 가', { now: '- `backend/src/a.mjs:5`' }));
  put(root, '.atrium/topics/foo-b.md', topic('푸 나', { now: '- [backend/src/b.mjs:L39-L40]' }));
  put(root, '.atrium/ARCH.md', arch(['topics/foo-a.md', 'topics/foo-b.md']));
  assert.deepEqual((await checkDocs(root)).problems, []);
  // 한 근거를 topic 밖 정본(ARCH.md)으로 옮김
  put(root, '.atrium/topics/foo-b.md', topic('푸 나'));
  put(root, '.atrium/ARCH.md', arch(['topics/foo-a.md', 'topics/foo-b.md'], '\n## 지형\n- 근거 `backend/src/b.mjs:40`\n'));
  assert.deepEqual((await checkDocs(root)).problems, []);
  // 정말 지우면 잡는다
  put(root, '.atrium/ARCH.md', arch(['topics/foo-a.md', 'topics/foo-b.md']));
  assert.deepEqual(codes(await checkDocs(root)), ['lost_evidence:.atrium/topics/foo.md']);
  // 런타임 폴더(records/)에 남은 것은 정본이 아니다
  put(root, '.atrium/records/w1/a.md', '- `backend/src/b.mjs:40`');
  assert.deepEqual(codes(await checkDocs(root)), ['lost_evidence:.atrium/topics/foo.md']);
});

test('K6 QA 2-5: git이 아닌 폴더에서는 lost_evidence를 조용히 건너뛴다', async () => {
  const root = repo({ 'topics/a.md': topic('가', { now: '- `backend/src/a.mjs:3`' }) }, { git: false });
  const res = await checkDocs(root);
  assert.ok(!res.problems.some((p) => p.code === 'lost_evidence'), JSON.stringify(res.problems));
});

test('K6 QA 2-3: .atrium/log 작업 파일도 단위·작업 파일로 읽는다', () => {
  assert.equal(selfUnitOf(null, '작업 파일 D:/w/.atrium/log/p512-know.md 를 읽고'), 'P512');
  assert.equal(taskFileOf('지시: .atrium/log/p512-know.md'), '.atrium/log/p512-know.md');
  assert.equal(taskFileOf('지시: docs/log/p12-x.md'), 'docs/log/p12-x.md');
});

test('K6 QA 2-3: 루트 .ignore와 know.json ignore는 git이 추적하는 파일에도 듣는다', () => {
  const root = tmp();
  g(root, 'init', '-q');
  put(root, 'legacy/old.md', '# 옛\n'); put(root, 'archive/x.md', '# 보관\n'); put(root, 'notes/keep.md', '# 둔다\n');
  put(root, '.ignore', 'legacy/\n'); put(root, '.atrium/know.json', JSON.stringify({ ignore: ['archive/'] }));
  g(root, 'add', '-A'); g(root, 'commit', '-q', '-m', 'x');
  const rels = listFiles(root).files.map((f) => f.rel);
  assert.ok(rels.includes('notes/keep.md'));
  assert.ok(!rels.includes('legacy/old.md'), '.ignore');
  assert.ok(!rels.includes('archive/x.md'), 'know.json ignore');
});

test('K6 k1 지적: 저장소의 .atrium/.gitignore는 ensureAtriumDir가 쓰는 /records/ 꼴과 같다', () => {
  const real = fs.readFileSync(path.join(HERE, '..', '..', '.atrium', '.gitignore'), 'utf8').replace(/\r/g, '').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
  assert.deepEqual(real, RUNTIME_DIRS.map((d) => '/' + d + '/'));
  const root = tmp(); g(root, 'init', '-q');
  ensureAtriumDir(root);
  const made = fs.readFileSync(path.join(root, '.atrium', '.gitignore'), 'utf8').split('\n').filter((l) => l && !l.startsWith('#'));
  assert.deepEqual(made, real);
});
