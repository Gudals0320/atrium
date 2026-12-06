// k8 시험: 검수(llm-wiki) 결함 4와 위험 2·4·6의 장치.
// - lost_evidence는 살아 있는 1·2층(BRIEF·ARCH·PLAN·testing·README + topics/**) 사이의 이동만 인정한다(.atrium/log/ 기록에 남은 것은 사라진 것).
// - uncovered_paths: 어느 주제 관할에도 들지 않는 추적 소스 파일 수와 견본(know-core route 판정, .ignore 존중, 주제가 없으면 조용).
// - check-public: .atrium/ 아래 추적 파일의 사람 발화 인용 꼴(사용자: "…", 사람 원문: … 등)을 막는다(--staged·--tree).
// - merger 정리 알림: 이번 변경 파일을 route에 태운 관할 정본 한 줄.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { checkDocs, ensureAtriumDir, uncoveredPaths } from '../src/doc-check.mjs';
import { scanText, speechPath, SPEECH_KIND } from '../../scripts/check-public.mjs';
import { canonOfChange, canonLine, mergeSummaryText } from '../src/merger.mjs';

const SCRIPT = fileURLToPath(new URL('../../scripts/check-public.mjs', import.meta.url));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-k8-'));
const g = (cwd, ...args) => execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', '-c', 'core.autocrlf=false', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const put = (root, rel, text) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); };
const PLAN_OK = '# 계획\n\n## 지금\n- a\n\n## 다음\n- b\n\n## 열린 결정\n- c\n';
const BRIEF_OK = '# 개요\n\n| 정한 것 | 까닭 |\n|---|---|\n| 짧은 행 | 짧다 |\n';
const arch = (rows) => '# 구조\n\n## 주제 라우팅\n\n| 주제 | 파일 | 관할 |\n|---|---|---|\n' + rows.map(([f, s]) => `| ${f} | [${f}](${f}) | ${s} |\n`).join('');
const topic = (name, scope, now = '- 지금.') => `# ${name}\n관할: ${scope}\n\n## 지금 기준\n${now}\n\n## 불변식과 함정\n- 함정.\n\n## 원문 입구\n- 없음.\n`;
const CODE = Array.from({ length: 40 }, (_, i) => '// 줄 ' + (i + 1)).join('\n') + '\n';
const codes = (res) => res.problems.map((p) => p.code + ':' + p.file).sort();
function repo({ git = true, topics = null, rows = null, files = ['backend/src/a.mjs', 'backend/src/b.mjs'] } = {}) {
  const root = tmp();
  if (git) g(root, 'init', '-q');
  for (const f of files) put(root, f, CODE);
  put(root, '.atrium/BRIEF.md', BRIEF_OK); put(root, '.atrium/PLAN.md', PLAN_OK);
  const ts = topics || { 'topics/a.md': topic('가', '`backend/src/**`') };
  for (const [f, t] of Object.entries(ts)) put(root, '.atrium/' + f, t);
  put(root, '.atrium/ARCH.md', arch(rows || Object.keys(ts).map((f) => [f, '`backend/src/**`'])));
  if (git) { ensureAtriumDir(root); g(root, 'add', '-A'); g(root, 'commit', '-q', '-m', 'x'); }
  return root;
}

// ---------- 결함 4 ----------
test('K8 결함 4: topic에서 지운 근거가 .atrium/log/ 기록에만 남아 있으면 lost_evidence가 울린다', async () => {
  const root = repo({ topics: { 'topics/a.md': topic('가', '`backend/src/**`', '- 근거 `backend/src/b.mjs:40`') } });
  put(root, '.atrium/log/p1-old.md', '# 옛 기록\n- 그때 본 `backend/src/b.mjs:40`\n');
  g(root, 'add', '-A'); g(root, 'commit', '-q', '-m', 'log');
  assert.deepEqual((await checkDocs(root)).problems, []);
  put(root, '.atrium/topics/a.md', topic('가', '`backend/src/**`'));
  assert.deepEqual(codes(await checkDocs(root)), ['lost_evidence:.atrium/topics/a.md'], 'log/는 정본이 아니다');
  // 살아 있는 1층(testing.md)으로 옮기면 사라진 것이 아니다
  put(root, '.atrium/testing.md', '# 시험\n- `backend/src/b.mjs:40`\n');
  assert.deepEqual((await checkDocs(root)).problems, []);
});

// ---------- 위험 4 ----------
test('K8 위험 4: 관할 밖 소스 파일 수와 견본(시험 자리는 기본으로 빼고, route 판정 그대로)', async () => {
  const root = repo({ files: ['backend/src/a.mjs', 'app/src/x.jsx', 'app/src/y.js', 'backend/test/a.test.mjs', 'tools/z.py', 'README.md'] });
  const res = await checkDocs(root);
  const p = res.problems.find((x) => x.code === 'uncovered_paths');
  assert.ok(p, JSON.stringify(res.problems));
  assert.equal(p.vars.total, 4, '코드 파일만, 시험 파일은 빼고');
  assert.equal(p.vars.n, 3);
  assert.deepEqual(p.vars.sample, ['app/src/x.jsx', 'app/src/y.js', 'tools/z.py']);
  assert.match(p.text, /소스 파일 4개 중 3개가 어느 주제 정본의 관할에도 없다/);
  // 관할을 넓히면 조용
  put(root, '.atrium/ARCH.md', arch([['topics/a.md', '`backend/src/**`, `app/src/**`, `tools/**`']]));
  assert.deepEqual((await checkDocs(root)).problems, []);
});

test('K8 위험 4: coverage.dirs로 좁히고 coverage.off로 끈다, .ignore를 따른다, 주제가 없으면 조용', async () => {
  const root = repo({ files: ['backend/src/a.mjs', 'app/src/x.jsx', 'scripts/s.mjs'] });
  assert.equal((await uncoveredPaths(root)).uncovered.length, 2);
  put(root, '.atrium/docs.json', JSON.stringify({ coverage: { dirs: ['app/src/'] } }));
  let res = await checkDocs(root);
  assert.deepEqual(res.problems.find((x) => x.code === 'uncovered_paths').vars.sample, ['app/src/x.jsx']);
  put(root, '.atrium/docs.json', JSON.stringify({ coverage: { off: true } }));
  assert.deepEqual((await checkDocs(root)).problems, []);
  fs.rmSync(path.join(root, '.atrium/docs.json'));
  put(root, '.ignore', 'app/\nscripts/\n');
  assert.deepEqual((await uncoveredPaths(root)).uncovered, [], '.ignore에 든 것은 보지 않는다(know 색인과 같은 길)');
  const bare = repo({ topics: {}, rows: [] });
  assert.ok(!(await checkDocs(bare)).problems.some((x) => x.code === 'uncovered_paths'), '주제가 없으면 조용');
});

test('K8 위험 4: git이 아닌 연구 폴더도 본다', async () => {
  const root = repo({ git: false, files: ['src/model.py', 'analysis/fit.py'], topics: { 'topics/m.md': topic('모형', '`src/**`') }, rows: [['topics/m.md', '`src/**`']] });
  const res = await checkDocs(root);
  const p = res.problems.find((x) => x.code === 'uncovered_paths');
  assert.deepEqual(p && p.vars.sample, ['analysis/fit.py']);
});

// ---------- 위험 6 ----------
test('K8 위험 6: 사람 발화 인용 꼴(사용자: " · 사용자(날짜): " · 사용자의 말: " · 사람 원문: · User: ")을 speech일 때만 잡는다', () => {
  const lines = ['- 사용자: "이렇게 해 줘"', '사용자(12-06): “그건 빼자”', '- 사용자의 말: "다시 해"', '사람 원문: 이건 그대로 둔다', 'User: "please do it"', 'user said: "x"', '사람: 「그만」'];
  for (const l of lines) {
    const f = scanText(l, [], { speech: true });
    assert.equal(f.length, 1, l);
    assert.equal(f[0].kind, SPEECH_KIND);
    assert.deepEqual(scanText(l, []), [], '코드·시험 자료(speech 아님)는 보지 않는다: ' + l);
  }
  for (const ok of ['- 사용자가 정한 것: 상한 8,000자', '자동 점검은 `사용자: "` 꼴만으로는 다 잡지 못한다', 'the user: clicks', '사용자 경로는 쓰지 않는다']) assert.deepEqual(scanText(ok, [], { speech: true }), [], ok);
  assert.deepEqual(scanText('```\n사용자: "펜스 안 예시"\n```\n', [], { speech: true }), [], '코드 펜스 안은 예시');
  assert.equal(scanText('a\n```\nx\n```\n사용자: "밖"', [], { speech: true })[0].line, 5);
  assert.ok(speechPath('.atrium/topics/a.md') && speechPath('.atrium/log/p1.md'));
  assert.ok(!speechPath('backend/src/know-text.mjs') && !speechPath('backend/test/fixtures/a.md'));
});

test('K8 위험 6: --staged와 --tree가 .atrium/ 파일의 발화 인용을 막고 코드 파일은 지나간다', (t) => {
  const dir = tmp();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const env = { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^GIT_/.test(k) && k !== 'ATRIUM_PRIVATE_WORDS')), GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 't', GIT_COMMITTER_NAME: 't', GIT_AUTHOR_EMAIL: '1+t@users.noreply.github.com', GIT_COMMITTER_EMAIL: '1+t@users.noreply.github.com' };
  const run = (...args) => spawnSync(process.execPath, [SCRIPT, ...args], { cwd: dir, env, encoding: 'utf8' });
  g(dir, 'init', '-q');
  put(dir, 'backend/src/mask.mjs', "const RE = /사용자: \"/; // 발화 가림 규칙\n");
  put(dir, '.atrium/topics/a.md', '# 가\n- 사용자(12-06): "그대로 옮긴 말"\n');
  execFileSync('git', ['add', '-A'], { cwd: dir, env });
  let r = run('--staged');
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stderr, /\.atrium\/topics\/a\.md:2: 사람 발화 인용/);
  assert.ok(!/mask\.mjs/.test(r.stderr), '코드 파일은 보지 않는다');
  put(dir, '.atrium/topics/a.md', '# 가\n- 사람이 정한 것: 그대로 둔다\n');
  execFileSync('git', ['add', '-A'], { cwd: dir, env });
  assert.equal(run('--staged').status, 0);
  execFileSync('git', ['commit', '-q', '-m', 'ok'], { cwd: dir, env });
  assert.equal(run('--tree').status, 0);
  put(dir, '.atrium/log/p1.md', '사람 원문: 옮긴 말\n');
  execFileSync('git', ['add', '-A'], { cwd: dir, env });
  execFileSync('git', ['commit', '-q', '-m', 'bad'], { cwd: dir, env });
  r = run('--tree');
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stderr, /\.atrium\/log\/p1\.md:1: 사람 발화 인용/);
});

// ---------- 위험 2 ----------
test('K8 위험 2: 하위 브랜치가 바꾼 파일 → 관할 정본(route)과 관할 밖 수', async () => {
  const root = repo({ files: ['backend/src/a.mjs', 'app/src/x.jsx'], topics: { 'topics/be.md': topic('백엔드', '`backend/src/**`'), 'topics/ui.md': topic('화면', '`app/src/**`') }, rows: [['topics/be.md', '`backend/src/**`'], ['topics/ui.md', '`app/src/**`']] });
  const main = g(root, 'symbolic-ref', '--short', 'HEAD');
  g(root, 'checkout', '-q', '-b', 'w1');
  put(root, 'backend/src/a.mjs', CODE + '// 더\n'); put(root, 'tools/new.py', 'x = 1\n'); put(root, 'CHANGELOG.md', '- x\n');
  g(root, 'add', '-A'); g(root, 'commit', '-q', '-m', 'w1');
  const tip = g(root, 'rev-parse', 'HEAD');
  g(root, 'checkout', '-q', main);
  put(root, 'app/src/x.jsx', CODE + '// 합칠 브랜치 쪽 변경(이번 변경이 아니다)\n'); g(root, 'commit', '-qam', 'main moved');
  const c = await canonOfChange(root, root, main, tip);
  assert.deepEqual(c, { topics: ['.atrium/topics/be.md'], none: ['CHANGELOG.md', 'tools/new.py'] });
  assert.equal(await canonOfChange(tmp(), root, main, tip), null, '주제 정본이 없는 저장소는 조용');
  assert.equal(await canonOfChange(root, root, main, 'nope'), null, 'git을 못 읽으면 조용');
});

test('K8 위험 2: 정리 알림의 한 줄(합친 일들의 합집합, 실패한 일은 빼고, 받는 쪽 언어)', () => {
  const u = (canon, status = 'done') => ({ status, meta: { child: 'w', merged: { hash: 'abcdef1234' }, target: 'dev', canon } });
  const units = [u({ topics: ['.atrium/topics/a.md'], none: ['x.py'] }), u({ topics: ['.atrium/topics/a.md', '.atrium/topics/b.md'], none: ['x.py', 'y.py'] }), u({ topics: ['.atrium/topics/z.md'], none: [] }, 'failed')];
  assert.equal(canonLine(units, 'ko'), '이번 변경의 관할 정본: .atrium/topics/a.md, .atrium/topics/b.md · 관할 없음: 2개 파일');
  assert.equal(canonLine(units, 'en'), 'Topic docs for this change: .atrium/topics/a.md, .atrium/topics/b.md · no topic: 2 file(s)');
  assert.equal(canonLine([u({ topics: [], none: ['a', 'b', 'c'] })], 'ko'), '관할 없음: 3개 파일');
  assert.equal(canonLine([u(undefined)], 'ko'), null, '실어 둔 것이 없으면 줄도 없다(옛 일·주제 없는 저장소)');
  const many = Array.from({ length: 9 }, (_, i) => '.atrium/topics/t' + i + '.md');
  assert.match(canonLine([u({ topics: many, none: [] })], 'ko'), /t5\.md 외 3개$/);
  const text = mergeSummaryText({ merger: 'm', units: units.slice(0, 2), extra: ['꼬리'], lang: 'ko' });
  const ls = text.split('\n');
  assert.equal(ls[3], '이번 변경의 관할 정본: .atrium/topics/a.md, .atrium/topics/b.md · 관할 없음: 2개 파일', text);
  assert.deepEqual(ls.slice(4), ['', '꼬리'], '문서 규칙 꼬리는 그 뒤');
  assert.ok(!mergeSummaryText({ merger: 'm', units: [u(undefined)], lang: 'ko' }).includes('관할'));
});
