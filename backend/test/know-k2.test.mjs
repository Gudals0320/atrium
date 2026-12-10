// k2 시험: atrium know 라우팅 보강. .atrium/ 원천과 종류(canon·log·record, progress·merge·json 빼기, private는 log), 루트 .ignore와
// know.json "ignore", 정본이 기록 파편에 밀리지 않음(가중치 + 한 자리 보장), --for 정본 라우터(관할 줄 + ARCH.md 라우팅 표, 글로브·폴더·주제어·절대 경로),
// topiclink("→ 정본 반영"), 대체 결과 접기, 연구 저장소(git 아님·legacy/ 막음)에서도 같은 규칙, CLI --for 몸. 실제 기록은 넣지 않는다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { execFile, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { refresh, search, route, format, runOp, closeAll } from '../src/know-core.mjs';
import { kindOf, listFiles } from '../src/know-sources.mjs';
import { ignoreRules, ignoreMatcher, parseJurisdiction, parseTopic, parseRouteTable, globMatch, topicPointers, KNOW_KINDS } from '../src/know-text.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-k2-'));
const write = (root, rel, text) => { const f = path.join(root, ...rel.split('/')); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); return f; };
const git = (root, args) => execFileSync('git', ['-C', root, '-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], { encoding: 'utf8' });
const ctxOf = (root) => ({ root, key: root, dbFile: null, indexFile: path.join(tmp(), 'know', 'i.sqlite'), freshMs: 0 });
const TOPIC = (title, jur, now, extra = '') => `# ${title}\n관할: ${jur}\n\n## 지금 기준\n- ${now}\n${extra}\n## 불변식과 함정\n- 없음\n\n## 원문 입구\n`;

test('k2 종류: .atrium 정본은 canon, log·private는 log, briefs는 record, progress·merge·json은 뺀다. --kind canon', () => {
  assert.ok(KNOW_KINDS.includes('canon'));
  assert.equal(kindOf('.atrium/BRIEF.md'), 'canon');
  assert.equal(kindOf('.atrium/ARCH.md'), 'canon');
  assert.equal(kindOf('.atrium/testing.md'), 'canon');
  assert.equal(kindOf('.atrium/topics/know.md'), 'canon');
  assert.equal(kindOf('.atrium/topics/sub/know-route.md'), 'canon');
  assert.equal(kindOf('.atrium/PLAN.md'), 'doc', 'PLAN은 doc 그대로');
  assert.equal(kindOf('.atrium/README.md'), 'doc');
  assert.equal(kindOf('.atrium/log/p12-x.md'), 'log');
  assert.equal(kindOf('.atrium/private/old/decisions.md'), 'log', '사람 결정: private는 log 등급');
  assert.equal(kindOf('.atrium/briefs/p12.md'), 'record');
  assert.equal(kindOf('.atrium/records/p12-u1/report.md'), 'record');
  assert.equal(kindOf('.atrium/records/p12-u1/review.md'), 'review');
  for (const p of ['.atrium/progress/p12.md', '.atrium/merge/a.md', '.atrium/know.json', '.atrium/docs.json', '.atrium/topics/x.json']) assert.equal(kindOf(p), null, p);
  assert.equal(kindOf('docs/log/p1.md'), 'log', '옛 docs/ 원천 처리는 남는다');
});

test('k2 무시 규칙: gitignore 문법(폴더, 이름, 뿌리 기준, **, 다시 넣기)', () => {
  const f = ignoreMatcher(ignoreRules(['# 주석', 'legacy/', '*.bak', '!keep.bak', '/top.md', 'notes/**/draft*']));
  assert.ok(f('legacy/a.md') && f('x/legacy/b.md') && f('legacy', true));
  assert.ok(!f('legacy.md'), '폴더 규칙은 같은 이름 파일에 맞지 않는다');
  assert.ok(f('a.bak') && !f('keep.bak'));
  assert.ok(f('top.md') && !f('x/top.md'));
  assert.ok(f('notes/a/b/draft1.md') && f('notes/draft.md') && !f('notes/final.md'));
  assert.ok(!ignoreMatcher([])('anything'));
});

test('k2 원천: .atrium 전체(git이 무시해도), 루트 .ignore와 know.json "ignore"의 경로는 색인에 들지 않는다', () => {
  const root = tmp();
  execFileSync('git', ['init', '-q', '-b', 'dev', root]);
  write(root, '.gitignore', '.atrium/records/\n.atrium/private/\n.atrium/progress/\nexperiments/\n');
  write(root, '.ignore', 'legacy/\n');
  write(root, '.atrium/know.json', JSON.stringify({ ignore: ['old-sim/**', '*.scratch.md'] }));
  write(root, 'src/a.mjs', '// 코드 주석 zebraword\n');
  write(root, 'legacy/old.md', 'zebraword 옛 모형\n');
  write(root, 'old-sim/run.md', 'zebraword 옛 시뮬레이션\n');
  write(root, 'notes/x.scratch.md', 'zebraword\n');
  write(root, '.atrium/BRIEF.md', '# BRIEF\n\nzebraword 정한 것\n');
  write(root, '.atrium/private/p3-old.md', '# 옛 기록\n\nzebraword 비공개 보관\n');
  write(root, '.atrium/records/p4-u1/report.md', '# 보고\n\nzebraword\n');
  write(root, '.atrium/progress/p5.md', 'zebraword 진행\n');
  git(root, ['add', '-A']); git(root, ['commit', '-q', '-m', 'init']);
  const { files } = listFiles(root);
  const rels = new Map(files.map((f) => [f.rel, f.kind]));
  assert.equal(rels.get('.atrium/BRIEF.md'), 'canon');
  assert.equal(rels.get('.atrium/private/p3-old.md'), 'log');
  assert.equal(rels.get('.atrium/records/p4-u1/report.md'), 'record');
  for (const p of ['legacy/old.md', 'old-sim/run.md', 'notes/x.scratch.md', '.atrium/progress/p5.md', '.atrium/know.json']) assert.ok(!rels.has(p), p);
  assert.equal(files[0].kind, 'canon', '정본을 먼저 짓는다');
  const ctx = ctxOf(root);
  try {
    const r = search(ctx, { q: 'zebraword', k: 30 });
    const ps = r.results.map((x) => x.pointer.replace(/:.*$/, ''));
    assert.ok(ps.includes('.atrium/BRIEF.md') && ps.includes('.atrium/private/p3-old.md'));
    assert.ok(!ps.some((p) => /legacy|old-sim|scratch|progress/.test(p)), ps.join(','));
    // 무시 규칙을 더하면 다음 고침에서 빠진다
    write(root, '.ignore', 'legacy/\n.atrium/private/\n');
    const r2 = search(ctx, { q: 'zebraword', k: 30 });
    assert.ok(!r2.results.some((x) => x.pointer.startsWith('.atrium/private/')));
  } finally { closeAll(); }
});

test('k2 정본 우대: 같은 낱말이 기록 파편 수십 곳에 있어도 정본이 상위 k 안에 든다(가중치), 덜 맞는 정본도 한 자리는 보장', () => {
  const root = tmp();
  for (let i = 0; i < 40; i++) write(root, `.atrium/log/p${100 + i}-run.md`, `# P${100 + i} 실험\n\n세션 잠재우기 판정 리포 단위 측정 ${i}회. 잠재우기 판정 잠재우기 판정\n`);
  write(root, '.atrium/topics/sleep.md', TOPIC('잠재우기', '`backend/src/sleep*.mjs`, 잠재우기', '잠재우기 판정은 리포 단위다'));
  write(root, '.atrium/testing.md', '# testing\n\n## 측정\n\n판정 측정은 개발용 판에서 한다\n');
  const ctx = ctxOf(root);
  try {
    const base = search(ctx, { q: '잠재우기 판정 리포 단위', canonPolicy: 'none' });
    const now = search(ctx, { q: '잠재우기 판정 리포 단위' });
    assert.ok(now.results.slice(0, 2).some((x) => x.pointer.startsWith('.atrium/topics/sleep.md')), now.results.map((x) => x.pointer).join(' '));
    assert.equal(now.results.length, 5);
    assert.ok(now.results.findIndex((x) => x.kind === 'canon') <= Math.max(0, base.results.findIndex((x) => x.kind === 'canon')) || base.results.findIndex((x) => x.kind === 'canon') < 0);
    // 맞은 낱말이 적은 정본(testing: 판정·측정)은 가중치로는 안 올라와도 정본이 하나도 없을 때만 한 자리
    const only = search(ctx, { q: '판정 측정 실험', canonPolicy: 'slot' });
    assert.ok(only.results.some((x) => x.kind === 'canon'));
    assert.ok(search(ctx, { q: '실험', kind: 'log' }).results.every((x) => x.kind === 'log'), '--kind면 섞지 않는다');
  } finally { closeAll(); }
});

test('k2 라우터 파싱: 관할 줄·라우팅 표·글로브·포인터', () => {
  assert.deepEqual(parseJurisdiction('`backend/src/know-*.mjs`, 검색, 색인, `app/{a,b}/**`'), [
    { type: 'glob', value: 'backend/src/know-*.mjs' }, { type: 'word', value: '검색' }, { type: 'word', value: '색인' }, { type: 'glob', value: 'app/{a,b}/**' }]);
  const t = parseTopic(TOPIC('지식 검색', '`a/**`, 검색', '첫 줄 `a/b.mjs:3`'));
  assert.equal(t.title, '지식 검색'); assert.equal(t.jurisdictionLine, 2); assert.equal(t.now, '첫 줄 `a/b.mjs:3`'); assert.equal(t.nowLine, 5);
  assert.equal(parseTopic('# Model\nScope: `sim/**`\n\n## Current\n- k = 3\n').jurisdiction[0].value, 'sim/**', '영어 저장소 별칭');
  const rows = parseRouteTable('# ARCH\n\n## 주제 라우팅\n\n| 주제 | 파일 | 관할 |\n|---|---|---|\n| 지식 검색(know) | [topics/know.md](topics/know.md) | `backend/src/know-*.mjs`, 검색 |\n| 판 | `topics/board.md` | 판 |\n\n| 다른 | 표 | x |\n## 다음\n');
  assert.deepEqual(rows.map((r) => [r.topic, r.file, r.jurisdiction.length]), [['지식 검색(know)', 'topics/know.md', 2], ['판', 'topics/board.md', 1]]);
  assert.ok(globMatch('backend/src/know-*.mjs', 'backend/src/know-core.mjs'));
  assert.ok(!globMatch('backend/src/know-*.mjs', 'backend/src/sub/know-core.mjs'), '* 는 폴더를 건너지 않는다');
  assert.ok(globMatch('app/src/canvas/**', 'app/src/canvas/a/b.jsx'));
  assert.ok(globMatch('backend/src/know-*.mjs', 'backend/src', true), '폴더 대상은 그 아래를 가리키는 글로브에 맞는다');
  assert.ok(globMatch('legacy', 'legacy/x.md'));
  assert.deepEqual(topicPointers('관할: `a/*.md`\n- 값 [.atrium/log/x.md:L12] `backend/src/k.mjs:40-50` `P364` `db:work_units/u1` `npm test` [문헌 12쪽] `https://x.y/z`').map((p) => [p.target, p.a, p.b]),
    [['backend/src/k.mjs', 40, 50], ['unit:P364', null, null], ['db:work_units/u1', null, null], ['.atrium/log/x.md', 12, 12]]);
});

function routedRepo() {
  const root = tmp();
  execFileSync('git', ['init', '-q', '-b', 'dev', root]);
  write(root, 'backend/src/know-core.mjs', '// 본체\n');
  write(root, '.atrium/topics/know.md', TOPIC('지식 검색(know)', '`backend/src/know-*.mjs`, 검색, 색인', '찾기는 FTS5 trigram BM25다 `backend/src/know-core.mjs:1`'));
  write(root, '.atrium/topics/canvas.md', TOPIC('캔버스', '`app/src/canvas/**`', '캔버스는 한 장이다'));
  write(root, '.atrium/topics/orphan.md', TOPIC('고아', '잠재우기', '표에 없다'));
  write(root, '.atrium/ARCH.md', '# ARCH\n\n## 주제 라우팅\n\n| 주제 | 파일 | 관할 |\n|---|---|---|\n| 지식 검색(know) | [topics/know.md](topics/know.md) | 지식 |\n| 캔버스 | [topics/canvas.md](topics/canvas.md) | 화면 |\n| 병합 | [topics/merge.md](topics/merge.md) | `backend/src/merge*.mjs`, 병합 |\n');
  return root;
}
test('k2 --for: 경로는 글로브, 주제어는 부분 일치, 표와 관할 줄을 합치고, 없는 파일·표에 없는 파일·맞지 않는 대상을 알린다', () => {
  const root = routedRepo();
  const o = { root };
  const r1 = route(o, { targets: ['backend/src/know-core.mjs'] });
  assert.deepEqual(r1.results.map((x) => x.pointer), ['.atrium/topics/know.md']);
  assert.equal(r1.results[0].now, '찾기는 FTS5 trigram BM25다 `backend/src/know-core.mjs:1`'); assert.equal(r1.results[0].line, 5);
  assert.deepEqual(r1.results[0].matched, [{ target: 'backend/src/know-core.mjs', item: '`backend/src/know-*.mjs`' }]);
  assert.deepEqual(route(o, { targets: ['backend/src'] }).results.map((x) => x.pointer), ['.atrium/topics/know.md', '.atrium/topics/merge.md'], '폴더는 그 아래를 가리키는 관할 모두');
  assert.deepEqual(route(o, { targets: [path.join(root, 'app', 'src', 'canvas', 'Node.jsx')] }).results.map((x) => x.pointer), ['.atrium/topics/canvas.md'], '절대 경로');
  const r2 = route(o, { targets: ['색인', '화면', '병합', '잠재우기', '없는말'] });
  const by = Object.fromEntries(r2.results.map((x) => [x.pointer, x]));
  assert.ok(by['.atrium/topics/know.md'] && by['.atrium/topics/canvas.md'], '관할 줄 + 표 관할');
  assert.ok(by['.atrium/topics/merge.md'].missing, '표에만 있고 파일이 없다');
  assert.ok(by['.atrium/topics/orphan.md'].unrouted, '파일에만 있고 표에 없다');
  assert.deepEqual(r2.unmatched, ['없는말']);
  assert.equal(r2.topics, 4);
  assert.deepEqual(route(o, { targets: ['캔버'] }).results.map((x) => x.pointer), ['.atrium/topics/canvas.md'], '주제 이름도 부분 일치');
  // 같은 입력은 늘 같은 출력(결정적), 글과 JSON
  const t = runOp('route', { ctx: o, targets: ['backend/src/know-core.mjs', '화면'] });
  assert.equal(t.out, runOp('route', { ctx: o, targets: ['backend/src/know-core.mjs', '화면'] }).out);
  assert.match(t.out, /^총 \d+자 · 정본 라우팅 · 대상 2개 → 정본 2곳\n/);
  assert.match(t.out, /\.atrium\/topics\/know\.md  § 지식 검색\(know\)\n  맞은 관할: `backend\/src\/know-\*\.mjs` ← backend\/src\/know-core\.mjs\n  지금 기준 L5 /);
  assert.match(t.out, /이 정본을 먼저 읽고/);
  assert.equal(Number(/^총 (\d+)자/.exec(t.out)[1]), t.out.length);
  const j = JSON.parse(runOp('route', { ctx: o, targets: ['x/y.mjs'], json: true }).out);
  assert.equal(j.command, 'route'); assert.deepEqual(j.unmatched, ['x/y.mjs']); assert.equal(j.total_chars > 0, true);
  assert.match(runOp('route', { ctx: o, targets: ['x/y.mjs'], lang: 'en' }).out, /No canon file to read/);
  assert.throws(() => route(o, { targets: [] }), /경로나 주제어/);
  assert.match(runOp('route', { ctx: { root: tmp() }, targets: ['a/b.mjs'] }).out, /읽을 정본이 없다/, '.atrium 없는 저장소');
});

test('k2 topiclink: topic이 인용한 원천(경로·줄 범위, 단위, db)이 결과에 나오면 "→ 정본 반영: topic:L<줄>", topic을 고치면 따라간다', () => {
  const root = tmp();
  write(root, '.atrium/log/p12-sleep.md', '# P12 잠재우기\n\n첫 줄\n측정: quokka 판정 0.1초\n\n## 다른 절\n\nquokka 다른 이야기\n');
  write(root, '.atrium/log/p30-x.md', '# P30\n\nquokka 판정 단위로 걸림\n');
  write(root, '.atrium/records/p31-u1/report.md', '# 보고\n\nquokka 판정 관계없음\n');
  write(root, '.atrium/topics/sleep.md', TOPIC('잠재우기', '잠재우기', '판정은 리포 단위다 [.atrium/log/p12-sleep.md:L4]', '- 근거 `P30`\n'));
  const ctx = ctxOf(root);
  try {
    const r = search(ctx, { q: 'quokka 판정', k: 10 });
    const of = (p) => r.results.find((x) => x.pointer.startsWith(p));
    assert.deepEqual(of('.atrium/log/p12-sleep.md').topics, ['.atrium/topics/sleep.md:L5']);
    assert.deepEqual(of('.atrium/log/p30-x.md').topics, ['.atrium/topics/sleep.md:L6'], '단위 포인터');
    assert.equal(of('.atrium/records/p31-u1/report.md').topics, undefined);
    assert.ok(search(ctx, { q: '판정 리포 단위' }).results.filter((x) => x.kind === 'canon').every((x) => !x.topics), '정본 자신에는 붙이지 않는다');
    assert.match(format(r).out, /\n  → 정본 반영: \.atrium\/topics\/sleep\.md:L5/);
    write(root, '.atrium/topics/sleep.md', TOPIC('잠재우기', '잠재우기', '판정은 리포 단위다'));
    const r2 = search(ctx, { q: 'quokka 판정', k: 10 });
    assert.ok(r2.results.every((x) => !x.topics), '인용을 지우면 꼬리표도 빠진다');
  } finally { closeAll(); }
});

test('k2 접기: 같은 지금 자리로 대체된 결과는 하나로 접혀(folded) 뒤로 가고 k를 다 쓰지 않는다', () => {
  const root = tmp();
  for (let i = 1; i <= 6; i++) write(root, `.atrium/log/p${i}-old.md`, `# 옛 결정 ${i}\n\nherdr 터미널 붙이기 결정 ${i}. herdr 터미널 herdr 터미널\n`);
  for (let i = 1; i <= 6; i++) write(root, `.atrium/records/p${50 + i}-u/report.md`, `# 보고 ${i}\n\n터미널 붙이기 hc 결과 ${i}\n`);
  write(root, '.atrium/know.json', JSON.stringify({ superseded: [{ id: 'hc', old: [1, 2, 3, 4, 5, 6].map((i) => `.atrium/log/p${i}-old.md:1-3`), now: '터미널은 hc가 쥔다', nowPointer: '.atrium/BRIEF.md:3', since: '2020-01-01' }] }));
  const ctx = ctxOf(root);
  try {
    const r = search(ctx, { q: 'herdr 터미널 붙이기' });
    assert.equal(r.results.length, 5);
    const stale = r.results.filter((x) => x.status);
    assert.equal(stale.length, 1, r.results.map((x) => x.pointer).join(' '));
    assert.equal(stale[0].folded.length, 5);
    assert.equal(r.results[4], stale[0], '뒤로 미룬다');
    assert.match(format(r).out, /같은 대체로 접음 5곳/);
    assert.match(format(r).out, /대체됨 → 지금: 터미널은 hc가 쥔다/);
    const only = search(ctx, { q: 'herdr', k: 5 });
    assert.equal(only.results.length, 1, '신선한 결과가 없으면 묶음 하나');
  } finally { closeAll(); }
});

test('k2 범용성: 연구 저장소(git 아님, 문헌·시뮬레이션 기록, legacy/를 .ignore로 막음)에서도 같은 규칙이 돈다', () => {
  const root = tmp();
  write(root, '.ignore', 'legacy/\n');
  write(root, 'sim/solver.py', '# 확산 계수 D = 2.1e-5 를 쓴다\nD = 2.1e-5\n');
  write(root, 'legacy/solver_v1.py', '# 기각된 모형: 확산 계수 D = 9e-3 가정\n');
  write(root, 'legacy/notes.md', '# 옛 노트\n\n확산 계수 9e-3이 맞다고 보았다\n');
  write(root, 'literature/smith2019.md', '# Smith 2019\n\n확산 계수 측정 12쪽\n');
  write(root, '.atrium/topics/diffusion.md', TOPIC('확산 모형', '`sim/**`, 확산, 플라즈마', '확산 계수 D = 2.1e-5 [literature/smith2019.md:3] `sim/solver.py:2`', '- 기각: D = 9e-3(측정과 맞지 않음)\n'));
  write(root, '.atrium/ARCH.md', '# ARCH\n\n## 주제 라우팅\n\n| 주제 | 파일 | 관할 |\n|---|---|---|\n| 확산 모형 | [topics/diffusion.md](topics/diffusion.md) | `sim/**` |\n');
  write(root, '.atrium/log/run-07.md', '# 시뮬레이션 7회\n\n확산 계수 바꿔 돌림\n');
  const ctx = ctxOf(root);
  try {
    assert.deepEqual(route(ctx, { targets: ['sim/solver.py'] }).results.map((x) => x.pointer), ['.atrium/topics/diffusion.md']);
    assert.deepEqual(route(ctx, { targets: ['플라즈마'] }).results.map((x) => x.pointer), ['.atrium/topics/diffusion.md']);
    const r = search(ctx, { q: '확산 계수' });
    const ps = r.results.map((x) => x.pointer);
    assert.ok(ps[0].startsWith('.atrium/topics/diffusion.md'), ps.join(' '));
    assert.ok(!ps.some((p) => p.startsWith('legacy/')), 'legacy/는 색인에 없다');
    const lit = r.results.find((x) => x.pointer.startsWith('literature/smith2019.md'));
    assert.deepEqual(lit && lit.topics, ['.atrium/topics/diffusion.md:L5'], '문헌 → 정본 반영');
    const code = r.results.find((x) => x.pointer.startsWith('sim/solver.py'));
    assert.deepEqual(code && code.topics, ['.atrium/topics/diffusion.md:L5'], '코드 줄 포인터는 바로 위 주석 덩어리에 맞는다');
  } finally { closeAll(); }
});

test('k2 CLI: atrium know --for <대상> [...] → /branch/know 몸 { action: route, targets }(k7: git이 아닌 폴더면 원문 그대로)', async () => {
  const bodies = [];
  const srv = http.createServer((req, res) => {
    let b = ''; req.on('data', (d) => (b += d));
    req.on('end', () => { bodies.push(JSON.parse(b)); res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ result: { out: '총 9자 · ok\n' } })); });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const env = { ATRIUM_PORT: String(srv.address().port), ATRIUM_SESSION_ID: 's1', ATRIUM_SESSION_TOKEN: 'tok' };
  const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('MTASK_') && !k.startsWith('ATRIUM_')));
  const cwd = tmp(); write(cwd, 'src/a.mjs', '');
  const run = (args) => new Promise((resolve) => execFile(process.execPath, [path.join(HERE, '..', 'bin', 'atrium-child.mjs'), 'know', ...args], { cwd, env: { ...clean, ...env }, timeout: 20000 }, (err, stdout, stderr) => resolve({ code: err ? err.code : 0, stdout, stderr })));
  try {
    const r = await run(['--for', 'src/a.mjs', '검색', 'no/such.mjs']);
    assert.equal(r.code, 0); assert.equal(r.stdout, '총 9자 · ok\n');
    assert.deepEqual(bodies[0], { action: 'route', targets: ['src/a.mjs', '검색', 'no/such.mjs'] }); // k7: 절대 경로로 부풀리지 않는다(git 뿌리 기준 상대는 k7 시험)
    await run(['--for', '검색', '--for', '색인', '--json']);
    assert.deepEqual(bodies[1], { action: 'route', targets: ['검색', '색인'], json: true });
  } finally { srv.close(); }
});
