// K1 시험: .atrium/topics/ 주제 정본 점검(doc-check.mjs checkTopics). 파일당 상한(합계 밖), 공통 꼴(# 제목, 관할: 줄, 세 절),
// ARCH.md 링크가 없는 주제(orphan_topic), 깨졌거나 know.json이 걷은·대체한 것을 가리키는 포인터(stale_pointer, git이 무시하는 경로는 따지지 않음),
// HEAD에 있던 포인터가 선언 없이 사라짐(lost_evidence). 글은 받는 쪽 언어(en에 한글 없음).
// k27(#22 M21): 상한의 90% 이상 topic은 알림 topic_near(notices, 문제 아님), 공개 클론에서 열리지 않는 근거 포인터 수(localOnly)는 결과 줄 하나.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { checkDocs, topicPointers, topicShape, localizeDocs, warnLine, reportLines, ensureAtriumDir, problemSig, countChars, TOPIC_NEAR } from '../src/doc-check.mjs';

const HANGUL = /[\uAC00-\uD7A3]/;
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-k1-'));
const g = (cwd, ...args) => execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', '-c', 'core.autocrlf=false', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const put = (root, rel, text) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); };
const PLAN_OK = '# 계획\n\n## 지금\n- a\n\n## 다음\n- b\n\n## 열린 결정\n- c\n';
const BRIEF_OK = '# 개요\n\n| 정한 것 | 까닭 |\n|---|---|\n| 짧은 행 | 짧다 |\n';
const arch = (rows) => '# 구조\n\n## 주제 라우팅\n\n| 주제 | 파일 | 관할 |\n|---|---|---|\n' + rows.map(([n, f, s]) => `| ${n} | [${f}](${f}) | ${s} |\n`).join('');
const topic = (name, scope, body = {}) => `# ${name}\n관할: ${scope}\n\n## 지금 기준\n${body.now || '- 지금.'}\n\n## 불변식과 함정\n${body.inv || '- 함정.'}\n\n## 원문 입구\n${body.src || '- 없음.'}\n`;
const CODE = Array.from({ length: 40 }, (_, i) => '// 줄 ' + (i + 1)).join('\n') + '\n';
// 맞는 저장소: 코드 파일(40줄), 정본 문서, 주제 하나(ARCH에 링크), 커밋 하나
function repo({ topics = null, archRows = null, commit = true } = {}) {
  const root = tmp();
  g(root, 'init', '-q');
  put(root, 'backend/src/a.mjs', CODE); put(root, 'backend/src/b.mjs', CODE);
  put(root, '.gitignore', '/experiments/\n'); put(root, 'experiments/keep.txt', 'x'); // 로컬 전용(git 밖) 폴더
  put(root, '.atrium/BRIEF.md', BRIEF_OK); put(root, '.atrium/PLAN.md', PLAN_OK);
  const ts = topics || { 'topics/a.md': topic('가', '`backend/src/a.mjs`, 가', { now: '- 가는 이렇다 `backend/src/a.mjs:3-5`.', src: '- `backend/src/b.mjs:40`\n- 실험 `experiments/p1/r.md`' }) };
  for (const [f, t] of Object.entries(ts)) put(root, '.atrium/' + f, t);
  put(root, '.atrium/ARCH.md', arch(archRows || Object.keys(ts).map((f) => [f, f, '`backend/src/**`'])));
  ensureAtriumDir(root);
  if (commit) { g(root, 'add', '-A'); g(root, 'commit', '-q', '-m', 'x'); }
  return root;
}
const probs = (res, code) => res.problems.filter((p) => !code || p.code === code);
const codes = (res) => res.problems.map((p) => p.code + ':' + p.file).sort();

test('K1 topics: 맞는 주제는 어긴 것이 없다(무시된 경로 포인터는 따지지 않고, 주제는 합계에 넣지 않는다)', async () => {
  const root = repo();
  const res = await checkDocs(root);
  assert.equal(res.on, true);
  assert.deepEqual(res.problems, []);
  assert.deepEqual(res.topics.map((t) => t.file), ['.atrium/topics/a.md']);
  const sum = ['BRIEF.md', 'ARCH.md', 'PLAN.md'].reduce((n, f) => n + [...fs.readFileSync(path.join(root, '.atrium', f), 'utf8')].length, 0);
  assert.equal(res.total.chars, sum, '주제 문서는 합계 밖');
});

test('K1 topics: 파일당 상한(기본 8,000자, topicBudget·파일별 budgets로 바꾼다), 넘으면 나누라는 안내', async () => {
  const big = topic('큰', '가', { now: '- ' + '가'.repeat(8100) });
  const root = repo({ topics: { 'topics/big.md': big, 'topics/x/small.md': topic('작은', '나') } });
  let res = await checkDocs(root);
  assert.deepEqual(codes(res), ['topic_budget:.atrium/topics/big.md']);
  const p = probs(res, 'topic_budget')[0];
  assert.match(p.text, /주제 문서 상한 8,000자.*하위 주제 두 파일로 나눠 ARCH\.md 주제 라우팅 표에 올린다/);
  assert.equal(res.total.over, false);
  put(root, '.atrium/docs.json', JSON.stringify({ topicBudget: 9000, budgets: { 'topics/x/small.md': 10 } }));
  res = await checkDocs(root);
  assert.deepEqual(codes(res), ['topic_budget:.atrium/topics/x/small.md'], '하위 폴더도, 파일별 상한도');
  assert.ok(!res.rows.some((r) => r.file.includes('topics/')), '정본 행에는 넣지 않는다');
});

test('K1 topics: 공통 꼴(# 제목, 바로 다음 관할:, 세 절이 이 순서로), 영어 꼴(Scope:, 영어 세 절)도 받는다', async () => {
  assert.deepEqual(topicShape(topic('가', 'x')), { miss: [], heads: null });
  assert.deepEqual(topicShape('# 가\n\n관할: x\n\n## 지금 기준\n### 하위\n## 불변식과 함정\n## 원문 입구\n'), { miss: [], heads: null }, '빈 줄·하위 절은 괜찮다');
  assert.deepEqual(topicShape('# Know\nScope: `a/*.mjs`, search\n## Current baseline\n## Invariants and pitfalls\n## Source entry points\n'), { miss: [], heads: null });
  assert.deepEqual(topicShape('가\n관할: x\n## 지금 기준\n## 불변식과 함정\n## 원문 입구\n').miss, ['title']);
  assert.deepEqual(topicShape('# 가\n설명 한 줄\n관할: x\n## 지금 기준\n## 불변식과 함정\n## 원문 입구\n').miss, ['scope'], '관할은 제목 바로 다음 줄');
  assert.deepEqual(topicShape('# 가\n관할:   \n## 지금 기준\n## 불변식과 함정\n## 원문 입구\n').miss, ['scope'], '빈 관할');
  assert.deepEqual(topicShape('# 가\n관할: x\n## 지금 기준\n## 원문 입구\n## 불변식과 함정\n').heads, ['지금 기준', '원문 입구', '불변식과 함정'], '순서');
  assert.deepEqual(topicShape('# 가\n관할: x\n## 지금 기준\n## 불변식과 함정\n## 원문 입구\n## 메모\n').heads.length, 4);
  const root = repo({ topics: { 'topics/bad.md': '가\n## 메모\n' } });
  const res = await checkDocs(root);
  assert.deepEqual(codes(res), ['topic_shape:.atrium/topics/bad.md']);
  const p = probs(res)[0];
  assert.match(p.text, /첫 줄 # 제목 없음; 관할: 줄 없음; 절: 메모/);
  const en = localizeDocs(res, 'en').problems[0];
  assert.ok(!HANGUL.test(en.text.replace('메모', '')), en.text);
  assert.match(en.text, /no "# title" first line; no Scope: line; sections: /);
});

test('K1 topics: orphan_topic(ARCH.md 어디든 링크가 없는 주제), ./·.atrium/·#앵커 꼴 링크도 받는다', async () => {
  const ts = { 'topics/a.md': topic('가', 'x'), 'topics/b.md': topic('나', 'y'), 'topics/sub/c.md': topic('다', 'z'), 'topics/d e.md': topic('라', 'w') };
  const root = repo({ topics: ts, archRows: [['가', 'topics/a.md', '`backend/src/**`']] });
  let res = await checkDocs(root);
  assert.deepEqual(codes(res), ['orphan_topic:.atrium/topics/b.md', 'orphan_topic:.atrium/topics/d e.md', 'orphan_topic:.atrium/topics/sub/c.md']);
  assert.match(probs(res)[0].text, /ARCH\.md\(주제 라우팅 표\)에 링크되어 있지 않다/);
  put(root, '.atrium/ARCH.md', arch([['가', 'topics/a.md', '`backend/src/**`']]) + '\n다른 곳: [나](./topics/b.md#지금-기준), [다](.atrium/topics/sub/c.md), [라](topics/d%20e.md)\n');
  res = await checkDocs(root);
  assert.deepEqual(res.problems, []);
  // ARCH.md가 없으면 모든 주제가 고아
  fs.rmSync(path.join(root, '.atrium', 'ARCH.md'));
  assert.equal(probs(await checkDocs(root), 'orphan_topic').length, 4);
});

test('K1 포인터 읽기: 백틱 안의 저장소 상대 경로만(코드 펜스·글로브·주소·db·단위·저장소 밖·확장자 없는 낱말은 아니다)', () => {
  const text = [
    '- `backend/src/a.mjs:12` `backend/src/a.mjs:3-5` `app/src/canvas/` `.atrium/log/p1.md:L12` `docs.json` `README.md:4`',
    '- `backend/src/*.mjs` `db:units/u1` `git:abcdef1` `P123` `https://x.y/a.md` `C:/x/a.md` `../a.md` `ko/en` `atrium know --for x` `fn(a/b.js)`',
    '```js',
    'const x = `backend/src/in-fence.mjs`;',
    '```',
  ].join('\n');
  assert.deepEqual(topicPointers(text).map((p) => [p.path, p.a, p.b]), [
    ['backend/src/a.mjs', 12, 12], ['backend/src/a.mjs', 3, 5], ['app/src/canvas/', null, null], ['.atrium/log/p1.md', 12, 12], ['README.md', 4, 4],
  ]);
});

test('K1 topics: stale_pointer(없는 파일, 줄 범위 밖, know.json의 superseded·retired), 무시된 경로·런타임 폴더는 따지지 않는다', async () => {
  const body = { now: '- 없는 파일 `backend/src/gone.mjs:3`, 줄임 표기 `lib/plans.js`·`hc/core.mjs:3`(뿌리에 없는 폴더: 포인터가 아니다)', inv: '- 범위 밖 `backend/src/a.mjs:39-41` 폴더 줄 `backend/src/:3`', src: '- `experiments/none/x.md` `.atrium/records/w1-u1/a.md` `.atrium/private/old.md` `backend/src/b.mjs:40`' };
  const root = repo({ topics: { 'topics/a.md': topic('가', 'x', body) } });
  let res = await checkDocs(root);
  assert.deepEqual(codes(res), ['stale_pointer:.atrium/topics/a.md']);
  let p = probs(res)[0];
  assert.equal(p.vars.n, 3); assert.equal(p.vars.sample, 'backend/src/gone.mjs:3'); assert.equal(p.vars.why, 'missing');
  assert.match(p.text, /깨진 근거 포인터 3개\(예: 5행 `backend\/src\/gone\.mjs:3`: 없는 파일\)/);
  // know.json 선언: 대체된 자리를 가리키면(지금 자리는 아니다), 걷은 기능의 파일을 가리키면
  put(root, '.atrium/topics/a.md', topic('가', 'x', { now: '- 옛 결정 `backend/src/b.mjs:10`, 지금 `backend/src/b.mjs:30`', src: '- `backend/src/rig.mjs`' }));
  put(root, 'backend/src/rig.mjs', 'x\n');
  put(root, '.atrium/know.json', JSON.stringify({
    superseded: [{ old: ['backend/src/b.mjs:8-12'], now: '새 결정', nowPointer: 'backend/src/b.mjs:30', since: '2026-12-01' }],
    retired: [{ name: 'rig', date: '2026-11-20' }],
  }));
  res = await checkDocs(root);
  p = probs(res, 'stale_pointer')[0];
  assert.equal(p.vars.n, 2); assert.equal(p.vars.why, 'superseded');
  assert.match(p.text, /know\.json이 대체됨으로 선언/);
  const en = localizeDocs(res, 'en').problems.find((x) => x.code === 'stale_pointer');
  assert.ok(!HANGUL.test(en.text) && !HANGUL.test(en.short), en.text);
  assert.match(en.text, /2 broken evidence pointer\(s\) \(e\.g\. line 5 `backend\/src\/b\.mjs:10`: declared superseded in know\.json\)/);
});

test('K1 topics: lost_evidence(HEAD의 포인터가 지금 어느 주제에도 없고 선언도 없다), 다른 주제로 옮기면·줄만 바뀌면 괜찮다', async () => {
  const a0 = topic('가', 'x', { now: '- `backend/src/a.mjs:3`', src: '- `backend/src/b.mjs:40`\n- `experiments/p1/r.md`' });
  const root = repo({ topics: { 'topics/a.md': a0, 'topics/b.md': topic('나', 'y') } });
  assert.deepEqual((await checkDocs(root)).problems, []);
  // 줄만 바뀌고, 하나는 다른 주제로 옮겼다(나누기) → 괜찮다
  put(root, '.atrium/topics/a.md', topic('가', 'x', { now: '- `backend/src/a.mjs:7`', src: '- `experiments/p1/r.md`' }));
  put(root, '.atrium/topics/b.md', topic('나', 'y', { src: '- `backend/src/b.mjs:40`' }));
  assert.deepEqual((await checkDocs(root)).problems, []);
  // 지웠다 → 사라짐(무시된 경로의 포인터도 근거다)
  put(root, '.atrium/topics/a.md', topic('가', 'x'));
  let res = await checkDocs(root);
  assert.deepEqual(codes(res), ['lost_evidence:.atrium/topics/a.md']);
  const p = probs(res)[0];
  assert.equal(p.vars.n, 2); assert.equal(p.vars.sample, 'backend/src/a.mjs:3');
  assert.match(p.text, /HEAD에 있던 근거 포인터 2개가 \.atrium\/know\.json 선언\(superseded·retired\) 없이 사라졌다/);
  assert.ok(!HANGUL.test(localizeDocs(res, 'en').problems[0].text));
  // 선언하면 괜찮다(대체 선언, 걷은 기능)
  put(root, '.atrium/know.json', JSON.stringify({ superseded: [{ old: ['backend/src/a.mjs:1-10'], now: '바뀜' }], retired: [{ name: 'p1', date: '2026-11-20' }] }));
  res = await checkDocs(root);
  assert.deepEqual(res.problems, []);
  // 주제 파일을 통째로 지우면 그 포인터도 사라짐(orphan이 아니라 lost)
  fs.rmSync(path.join(root, '.atrium', 'know.json'));
  put(root, '.atrium/topics/a.md', a0);
  fs.rmSync(path.join(root, '.atrium', 'topics', 'b.md'));
  res = await checkDocs(root);
  assert.deepEqual(res.problems, [], 'HEAD의 b.md에는 포인터가 없었다');
  put(root, '.atrium/topics/b.md', topic('나', 'y', { src: '- `backend/src/b.mjs:40`' }));
  g(root, 'add', '-A'); g(root, 'commit', '-q', '-m', 'y');
  fs.rmSync(path.join(root, '.atrium', 'topics', 'b.md'));
  put(root, '.atrium/topics/a.md', topic('가', 'x'));
  res = await checkDocs(root);
  assert.ok(codes(res).includes('lost_evidence:.atrium/topics/b.md'), codes(res).join(' '));
});

test('K1 topics: 경고 한 줄·결과 줄(받는 쪽 언어)', async () => {
  const root = repo({ topics: { 'topics/a.md': topic('가', 'x'), 'topics/z.md': '# z\n' }, archRows: [['가', 'topics/a.md', '`backend/src/**`']] });
  const res = await checkDocs(root);
  assert.deepEqual(codes(res), ['orphan_topic:.atrium/topics/z.md', 'topic_shape:.atrium/topics/z.md']);
  assert.match(warnLine(res), /^\[Atrium\] 문서 점검\(막지 않는다\): 주제 z\.md 꼴 밖; 주제 z\.md 라우팅 표 밖\. 자세히: atrium docs$/);
  const en = warnLine(localizeDocs(res, 'en'), 'en');
  assert.ok(!HANGUL.test(en), en);
  assert.ok(reportLines(res).some((l) => l.includes('topics/z.md')));
});

// k27: 글자 수를 정확히 맞춘 주제 문서(본문 채움)
const sized = (name, n) => { const base = topic(name, 'x', { now: '- ' }); const t = topic(name, 'x', { now: '- ' + 'a'.repeat(n - countChars(base)) }); assert.equal(countChars(t), n); return t; };
const near = (res) => res.notices.filter((x) => x.code === 'topic_near');

test('k27 topic_near: 상한의 90% 이상이면 알림 하나(7,300자), 7,100자는 없다. 문제·경고·서명은 그대로', async () => {
  assert.equal(TOPIC_NEAR, 0.9);
  const root = repo({ topics: { 'topics/near.md': sized('near', 7300), 'topics/far.md': sized('far', 7100) } });
  let res = await checkDocs(root);
  assert.deepEqual(near(res), [{ code: 'topic_near', file: '.atrium/topics/near.md', chars: 7300, budget: 8000 }]);
  assert.deepEqual(res.problems, [], '비차단: 문제에 넣지 않는다');
  assert.equal(warnLine(res), null); assert.equal(problemSig(res), '');
  const en = reportLines(res, 'en');
  assert.equal(en.filter((l) => l.includes('.atrium/topics/near.md')).length, 1);
  assert.ok(!en.some((l) => l.includes('.atrium/topics/far.md')));
  assert.ok(!HANGUL.test(en.join('\n')), en.join('\n'));
  // 지난 결과를 다시 쓰지 않는다: 크기를 바꾸면 다음 점검이 따라간다
  put(root, '.atrium/topics/near.md', sized('near', 7100)); put(root, '.atrium/topics/far.md', sized('far', 7300));
  res = await checkDocs(root);
  assert.deepEqual(near(res).map((x) => x.file), ['.atrium/topics/far.md']);
  // 상한을 넘으면 topic_budget(문제)만, topic_near는 내지 않는다. 문제 결과는 알림과 무관하다
  put(root, '.atrium/topics/far.md', sized('far', 8100));
  res = await checkDocs(root);
  assert.deepEqual(codes(res), ['topic_budget:.atrium/topics/far.md']);
  assert.deepEqual(near(res), []);
  // 파일별 상한을 따른다(9,000자 상한이면 8,100자 = 90%)
  put(root, '.atrium/docs.json', JSON.stringify({ budgets: { 'topics/far.md': 9000 } }));
  res = await checkDocs(root);
  assert.deepEqual(res.problems, []);
  assert.deepEqual(near(res), [{ code: 'topic_near', file: '.atrium/topics/far.md', chars: 8100, budget: 9000 }]);
});

test('k27 로컬 전용 근거 수: git이 무시하는 경로·런타임 폴더를 가리키는 포인터를 세어 결과 줄 하나(문제 아님)', async () => {
  const body = { now: '- `backend/src/a.mjs:3`', src: '- `experiments/p1/r.md` `experiments/p2/s.md` `.atrium/records/w1-u1/a.md`' };
  const root = repo({ topics: { 'topics/a.md': topic('가', 'x', body) } });
  let res = await checkDocs(root);
  assert.equal(res.localOnly, 3);
  assert.deepEqual(res.problems, []);
  const lines = reportLines(res, 'en');
  assert.equal(lines.length, reportLines({ ...res, localOnly: 0 }, 'en').length + 1, '줄 하나');
  assert.equal(lines.filter((l) => /\b3\b/.test(l)).length, 1);
  assert.ok(!HANGUL.test(lines.join('\n')));
  assert.equal(reportLines(res, 'ko').length, lines.length);
  // git 밖 폴더가 이 PC에 없어도(공개 클론처럼) 같은 수
  fs.rmSync(path.join(root, 'experiments'), { recursive: true, force: true });
  assert.equal((await checkDocs(root)).localOnly, 3);
  // 무시된 경로를 가리키지 않으면 0이고 줄도 없다
  put(root, '.atrium/topics/a.md', topic('가', 'x', { now: '- `backend/src/a.mjs:3`' }));
  res = await checkDocs(root);
  assert.equal(res.localOnly, 0);
  assert.equal(reportLines(res, 'en').length, reportLines({ ...res, localOnly: 2 }, 'en').length - 1);
});
