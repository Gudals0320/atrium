// k19 시험(#22 M4·M5): know.json 선언 점검과 코드 주석의 옛 docs/ 인용.
// - M4: bad_know_json(끝 쉼표), know_entry_dropped(now 없는 항목 등), now_pointer_stale(줄 범위 밖·없는 파일), now_pointer_private(git이 무시하는 경로).
//   비공개 문서 저장소(.atrium/.git)에서는 private 경고가 없다. know.json이 깨지면 atrium know 출력 끝에도 한 줄.
// - M5: 추적 파일 backend/src·backend/bin·app/src·app/test의 docs/(log|research|decisions) 인용은 허용 목록뿐이고, 고친 파일에 드라이브 절대 경로가 없다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { checkDocs, ensureAtriumDir } from '../src/doc-check.mjs';
import { normalizeRetired, normalizeSuperseded } from '../src/know-text.mjs';
import { configOf, runOp } from '../src/know-core.mjs';
import { TEXTS as DOC_TEXTS } from '../src/texts/docs.mjs';
import { TEXTS as KNOW_TEXTS } from '../src/texts/know.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const HANGUL = /[\uAC00-\uD7A3\u3131-\u318E]/;
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-k19-'));
const g = (cwd, ...args) => execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', '-c', 'core.autocrlf=false', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const put = (root, rel, text) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); };
const BRIEF = '# 개요\n\n| 정한 것 | 까닭 |\n|---|---|\n| 짧은 행 | 짧다 |\n';
const PLAN = '# 계획\n\n## 지금\n- a\n\n## 다음\n- b\n\n## 열린 결정\n- c\n';
const KNOW_CODES = ['bad_know_json', 'know_entry_dropped', 'now_pointer_private', 'now_pointer_stale'];
const knowProbs = (res) => res.problems.filter((p) => KNOW_CODES.includes(p.code));
const sup = (id, nowPointer, extra = {}) => ({ id, old: 'backend/src/a.mjs:1', now: 'now sentence', nowPointer, since: '2026-12-01', ...extra });
// git 저장소 하나(.atrium/ 정본 + know.json). privateDocs면 .atrium/이 따로 받은 git 저장소
function repo(know, { privateDocs = false } = {}) {
  const root = tmp();
  g(root, 'init', '-q');
  put(root, 'backend/src/a.mjs', '// a\n// b\n');
  put(root, '.atrium/BRIEF.md', BRIEF); put(root, '.atrium/PLAN.md', PLAN); put(root, '.atrium/ARCH.md', '# 구조\n');
  if (know != null) put(root, '.atrium/know.json', typeof know === 'string' ? know : JSON.stringify(know, null, 2));
  put(root, '.atrium/private/decisions.md', '# 옛 결정\n- 하나\n- 둘\n');
  ensureAtriumDir(root);
  if (privateDocs) { g(path.join(root, '.atrium'), 'init', '-q'); g(path.join(root, '.atrium'), 'add', '-A'); g(path.join(root, '.atrium'), 'commit', '-q', '-m', 'docs'); }
  g(root, 'add', '-A'); g(root, 'commit', '-q', '-m', 'x');
  return root;
}

// ---------- M4 ----------
test('M4: 끝 쉼표가 있는 know.json은 bad_know_json 하나만 낸다(선언이 통째로 꺼졌다는 신호)', async () => {
  const root = repo('{\n  "superseded": [\n    { "id": "A1", "old": "backend/src/a.mjs:1", "now": "x" },\n  ]\n}\n');
  const res = await checkDocs(root, { lang: 'en' });
  const ps = knowProbs(res);
  assert.deepEqual(ps.map((p) => p.code), ['bad_know_json']);
  assert.equal(ps[0].file, '.atrium/know.json');
  assert.match(ps[0].vars.err, /^(line \d+ column \d+|position \d+|unreadable)$/);
  assert.ok(!HANGUL.test(ps[0].text) && !HANGUL.test(ps[0].short));
  assert.equal(configOf(root).bad, ps[0].vars.err, 'know-core도 같은 깨짐을 본다');
});

test('M4: 깨진 know.json은 atrium know 출력 끝에 경고 한 줄을 붙이고, 멀쩡하면 붙이지 않는다', () => {
  const bad = repo('{ "retired": [1,], }');
  const good = repo({ retired: [], superseded: [sup('A1', '.atrium/BRIEF.md:3')] });
  for (const lang of ['en', 'ko']) {
    const r = runOp('route', { ctx: { root: bad }, targets: ['backend/src/a.mjs'], lang });
    const want = KNOW_TEXTS[lang].knowJsonBad({ err: configOf(bad).bad });
    assert.equal(r.out.trimEnd().split('\n').pop(), want);
    assert.deepEqual(r.result.lines, [want]);
    const ok = runOp('route', { ctx: { root: good }, targets: ['backend/src/a.mjs'], lang });
    assert.ok(!ok.out.includes(want));
    assert.equal(ok.result.lines, undefined);
  }
  assert.ok(!HANGUL.test(KNOW_TEXTS.en.knowJsonBad({ err: 'position 3' })));
});

test('M4: now 없는 항목은 know_entry_dropped(색인과 까닭), 걷어냄의 이름·날짜가 틀려도 같다', async () => {
  const root = repo({ retired: [{ name: 'herdr', date: '2026-11-01' }, { date: '2026-11-01' }], superseded: [sup('A1', '.atrium/BRIEF.md:3'), { id: 'A2', old: 'backend/src/a.mjs:1' }] });
  const ps = knowProbs(await checkDocs(root, { lang: 'en' }));
  assert.deepEqual(ps.map((p) => p.code), ['know_entry_dropped']);
  assert.equal(ps[0].vars.n, 2);
  assert.equal(ps[0].vars.sample, 'retired[1]');
  assert.equal(ps[0].vars.why, 'no_name');
  const only = knowProbs(await checkDocs(repo({ superseded: [sup('A1', '.atrium/BRIEF.md:3'), { id: 'A2', old: 'backend/src/a.mjs:1' }] }), { lang: 'en' }));
  assert.deepEqual(only.map((p) => [p.code, p.vars.sample, p.vars.why]), [['know_entry_dropped', 'A2', 'no_now']]);
  assert.ok(!HANGUL.test(only[0].text) && !HANGUL.test(only[0].short));
});

test('M4: normalize*의 onDrop은 버린 항목마다 까닭을 받고, 주지 않으면 결과가 같다', () => {
  const list = [sup('A1', null), { id: 'A2', now: 'x', old: [] }, null, { id: 'A4', old: 'x' }];
  const seen = [];
  const a = normalizeSuperseded(list, (d) => seen.push(d));
  assert.deepEqual(a, normalizeSuperseded(list));
  assert.deepEqual(seen, [{ index: 1, id: 'A2', why: 'no_old' }, { index: 2, id: null, why: 'no_now' }, { index: 3, id: 'A4', why: 'no_now' }]);
  const r = [];
  normalizeRetired([{ name: 'x', date: 'soon' }], (d) => r.push(d));
  normalizeRetired({ name: 'x' }, (d) => r.push(d));
  assert.deepEqual(r, [{ index: 0, id: 'x', why: 'bad_date' }, { index: null, id: null, why: 'not_list' }]);
});

test('M4: nowPointer가 .atrium/BRIEF.md:999거나 없는 파일이면 now_pointer_stale(pointerProblem 까닭)', async () => {
  const root = repo({ superseded: [sup('A1', '.atrium/BRIEF.md:999'), sup('A2', 'backend/src/gone.mjs:1'), sup('A3', '.atrium/BRIEF.md:3'), sup('A4', 'BRIEF 행 제목')] });
  const ps = knowProbs(await checkDocs(root, { lang: 'en' }));
  assert.deepEqual(ps.map((p) => p.code), ['now_pointer_stale']);
  assert.deepEqual([ps[0].vars.n, ps[0].vars.sample, ps[0].vars.ptr, ps[0].vars.why], [2, 'A1', '.atrium/BRIEF.md:999', 'range']);
  assert.ok(!HANGUL.test(ps[0].text) && !HANGUL.test(ps[0].short));
});

test('M4: 공개 문서 자리에서 git이 무시하는 nowPointer는 now_pointer_private, 비공개 문서 저장소에서는 조용', async () => {
  const know = { superseded: [sup('D1', '.atrium/private/decisions.md:2'), sup('D2', '.atrium/private/decisions.md:3'), sup('A3', '.atrium/BRIEF.md:3')] };
  const ps = knowProbs(await checkDocs(repo(know), { lang: 'en' }));
  assert.deepEqual(ps.map((p) => [p.code, p.vars.n, p.vars.sample, p.vars.ptr]), [['now_pointer_private', 2, 'D1', '.atrium/private/decisions.md:2']]);
  assert.ok(!HANGUL.test(ps[0].text) && !HANGUL.test(ps[0].short));
  assert.deepEqual(knowProbs(await checkDocs(repo(know, { privateDocs: true }), { lang: 'en' })), []);
});

test('M4: 멀쩡한 선언과 know.json 없음은 새 코드를 내지 않는다. 새 글 열쇠는 en·ko에 다 있다', async () => {
  assert.deepEqual(knowProbs(await checkDocs(repo({ retired: [{ name: 'herdr', date: '2026-11-01' }], superseded: [sup('A1', '.atrium/BRIEF.md:3')] }))), []);
  assert.deepEqual(knowProbs(await checkDocs(repo(null))), []);
  for (const k of ['badKnowJson', 'knowEntryDropped', 'nowPointerPrivate', 'nowPointerStale']) for (const s of ['', '.short']) {
    for (const lang of ['en', 'ko']) assert.equal(typeof DOC_TEXTS[lang]['p.' + k + s], 'function', `${lang} p.${k}${s}`);
  }
  assert.equal(typeof KNOW_TEXTS.ko.knowJsonBad, 'function');
});

// ---------- M5 ----------
const M5_FILES = ['app/src/renderer/lib/attention.js', 'app/src/renderer/lib/crumbs.js', 'app/src/renderer/lib/faces.js', 'app/src/renderer/lib/term-input.js', 'app/src/renderer/lib/term-sharp.js',
  'app/test/e2e/e5.mjs', 'backend/src/convos.mjs', 'backend/src/desktop-import.mjs', 'backend/src/harness.mjs', 'backend/src/launch.mjs', 'backend/src/remote-ws.mjs'];
const OLD_DOCS_ALLOW = ['backend/src/know-sources.mjs', 'backend/src/know-text.mjs', 'backend/src/texts/contract.mjs'];

test('M5: 추적 파일의 docs/(log|research|decisions) 인용은 허용 목록(옛 배치 설명·사용자 글)뿐이다', () => {
  const files = g(REPO, 'ls-files', '--', 'backend/src', 'backend/bin', 'app/src', 'app/test').split('\n').filter((f) => /\.(mjs|cjs|js|jsx|md)$/.test(f));
  assert.ok(files.length > 100);
  const hit = files.filter((f) => /docs\/(log|research|decisions)/.test(fs.readFileSync(path.join(REPO, f), 'utf8')));
  assert.deepEqual(hit.sort(), OLD_DOCS_ALLOW);
});

test('M5: 고친 파일들에 드라이브 문자로 시작하는 절대 경로가 없다(file:/// 주소 예시는 뺀다)', () => {
  for (const f of M5_FILES) {
    const bad = fs.readFileSync(path.join(REPO, f), 'utf8').split('\n').filter((l) => /(?<![\w/])[A-Za-z]:[\\/]/.test(l));
    assert.deepEqual(bad, [], f);
  }
});
