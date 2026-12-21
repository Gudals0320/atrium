// canon-drift 시험(일 u55e207): 정본 밀림을 판이 잡게 하기.
// A. 관할 줄의 백틱 없는 경로 항목(라우터 parseJurisdiction은 백틱 항목만 글로브로 읽는다): 점검 bare_scope_path, uncovered_paths 꼬리, 안내 글의 꼴 문장.
//   logos topics 다섯이 `관할: app/core/src/bot/**, …`처럼 백틱 없이 써서 소스 16개가 관할 밖이 되고 done 정본 줄이 "관할 없음"으로 나갔다.
// B. BRIEF 밀림: 사람이 답한 결정 카드와 결정 원천 커밋을 마지막 BRIEF 커밋 뒤로 센다. 문턱에서 한 번, 그 뒤 3개 더 쌓일 때마다 다시,
//   워크스페이스마다 한 번(지휘 세션 둘이어도), BRIEF 커밋이 바뀌면 다시 센다. 하위 가지가 결정 원천을 바꾸면 done 정본 줄에 한 줄.
// C. docs.json decisionSources: 꼴 점검, 추적 파일에 맞지 않는 항목 알림.
// 진짜 Store와 임시 git 저장소(커밋 시각 고정), 가짜 대기열·세션(에이전트·터미널 없음).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { Store } from '../src/store.mjs';
import * as git from '../src/git.mjs';
import { checkDocs, ensureAtriumDir, bareScopeGlob, reportLines, docRules, DOC_TEMPLATES, loadDocConfig } from '../src/doc-check.mjs';
import { TEXTS } from '../src/texts/docs.mjs';
import { DocWatch } from '../src/doc-watch.mjs';
import { driftOf, shouldNotify, humanCards, DRIFT_MIN, DRIFT_STEP, DRIFT_AGE_MS, DRIFT_ITEM_CHARS } from '../src/doc-drift.mjs';
import { canonOfChange, canonDoneLines } from '../src/land-plan.mjs';
import { parseTopic } from '../src/know-text.mjs';

const tmp = (p = 'mtask-cdrift-') => fs.mkdtempSync(path.join(os.tmpdir(), p));
const T0 = Date.parse('2026-01-01T00:00:00Z');
const H = 3600 * 1000;
// at(ms)에 커밋한다(작성·커밋 시각 고정)
const G = (dir, at, ...a) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...a], { encoding: 'utf8', windowsHide: true, env: { ...process.env, GIT_AUTHOR_DATE: new Date(at).toISOString(), GIT_COMMITTER_DATE: new Date(at).toISOString() } }).trim();
const commit = (dir, at, msg) => { G(dir, at, 'add', '-A'); G(dir, at, 'commit', '-q', '-m', msg); };
const put = (root, rel, text) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); };
const PLAN_OK = '# 계획\n\n## 지금\n- a\n\n## 다음\n- b\n\n## 열린 결정\n- c\n';
const BRIEF_OK = '# 개요\n\n| 정한 것 | 까닭 |\n|---|---|\n| 짧은 행 | 짧다 |\n';
const arch = (rows) => '# 구조\n\n## 주제 라우팅\n\n| 주제 | 파일 | 관할 |\n|---|---|---|\n' + rows.map(([f, s]) => `| ${f} | [${f}](${f}) | ${s} |\n`).join('');
const topic = (name, scope, head = '관할') => `# ${name}\n${head}: ${scope}\n\n## 지금 기준\n- 지금.\n\n## 불변식과 함정\n- 함정.\n\n## 원문 입구\n- 없음.\n`;
const topicEn = (name, scope) => `# ${name}\nScope: ${scope}\n\n## Current baseline\n- now.\n\n## Invariants and pitfalls\n- none.\n\n## Source entry points\n- none.\n`;
const CODE = 'export const a = 1;\n';
function repo({ scope = '`backend/**`', archScope = null, files = ['backend/a.mjs'], topics = null, extra = {} } = {}) {
  const root = tmp();
  G(root, T0, 'init', '-q', '-b', 'dev');
  for (const f of files) put(root, f, CODE);
  put(root, '.atrium/BRIEF.md', BRIEF_OK); put(root, '.atrium/PLAN.md', PLAN_OK);
  const ts = topics || { 'topics/a.md': topic('가', scope) };
  for (const [f, tx] of Object.entries(ts)) put(root, '.atrium/' + f, tx);
  put(root, '.atrium/ARCH.md', arch(Object.keys(ts).map((f) => [f, archScope || '주제어'])));
  for (const [f, tx] of Object.entries(extra)) put(root, f, tx);
  ensureAtriumDir(root);
  commit(root, T0, 'init');
  return root;
}
const prob = (res, code) => res.problems.find((p) => p.code === code);

// ---------- A. 백틱 없는 경로 관할 ----------
test('canon-drift A: bareScopeGlob은 공백 없는 경로 꼴만 글로브로 본다', () => {
  assert.equal(bareScopeGlob('app/core/src/bot/**'), 'app/core/src/bot/**');
  assert.equal(bareScopeGlob('./app/x/'), 'app/x', '끝 / 와 ./는 뗀다');
  assert.equal(bareScopeGlob('app\\x\\*.ts'), 'app/x/*.ts');
  assert.equal(bareScopeGlob('*.mjs'), '*.mjs');
  for (const w of ['AI 패널', 'app/core의 모델 층(model/)', 'claude-agent-acp', 'README.md', 'https://x.io/a', '']) assert.equal(bareScopeGlob(w), null, w);
});

test('canon-drift A: 관할 줄의 백틱 없는 경로 항목(추적 파일에 맞는 것만)을 bare_scope_path로 잡고, uncovered_paths가 까닭을 말한다', async () => {
  // logos bot.md 꼴: 경로가 백틱 없이 주제어 사이에 섞였다
  const root = repo({ scope: 'app/core/src/bot/**, AI 패널, app/core의 모델 층(model/), no/such/**, ACP', files: ['app/core/src/bot/a.ts', 'app/core/src/bot/b.ts', 'app/core/src/model/m.ts'] });
  assert.deepEqual(parseTopic(fs.readFileSync(path.join(root, '.atrium/topics/a.md'), 'utf8')).jurisdiction.filter((j) => j.type === 'glob'), [], '라우터는 백틱 없는 항목을 글로브로 읽지 않는다(관대한 읽기 없음)');
  const res = await checkDocs(root);
  const p = prob(res, 'bare_scope_path');
  assert.ok(p, JSON.stringify(res.problems.map((x) => x.code)));
  assert.deepEqual([p.file, p.vars.n, p.vars.item], ['.atrium/topics/a.md', 1, 'app/core/src/bot/**'], '공백 든 글과 맞는 파일이 없는 경로는 잡지 않는다');
  assert.equal(p.text, '관할에 백틱 없는 경로 항목 1개(예: .atrium/topics/a.md의 app/core/src/bot/**). 백틱 없는 항목은 주제어로 읽혀 경로 관할이 되지 않는다. 경로·글로브는 백틱으로 감싼다');
  const u = prob(res, 'uncovered_paths');
  assert.deepEqual(u.vars.bare, { m: 2, item: 'app/core/src/bot/**' });
  assert.match(u.text, /\. 그중 2개는 백틱 없는 관할 항목\(예: app\/core\/src\/bot\/\*\*\)에 맞는다: 백틱이 없어 주제어로 읽혔다\(백틱으로 감싼다\)$/);
  assert.match(TEXTS.en['p.uncoveredPaths'](u.vars), /2 of them match a scope item without backticks \(e\.g\. app\/core\/src\/bot\/\*\*\), which was read as a topic word: wrap it in backticks$/);
  // 백틱으로 감싸면 둘 다 조용하다(model/은 따로 관할 밖으로 남는다)
  put(root, '.atrium/topics/a.md', topic('가', '`app/core/src/bot/**`, AI 패널, app/core의 모델 층(model/), no/such/**, ACP'));
  const fixed = await checkDocs(root);
  assert.equal(prob(fixed, 'bare_scope_path'), undefined);
  assert.equal(prob(fixed, 'uncovered_paths').vars.bare, null, '백틱 없는 항목에 맞지 않는 관할 밖 파일은 옛 글 그대로');
  assert.ok(!prob(fixed, 'uncovered_paths').text.includes('백틱'));
});

test('canon-drift A: ARCH 라우팅 표 관할 칸과 영어 꼴(Scope:)도 같은 점검을 받는다', async () => {
  const root = repo({ topics: { 'topics/a.md': topicEn('A', '`backend/**`') }, archScope: 'tools/*.py, 도구', files: ['backend/a.mjs', 'tools/z.py'] });
  let p = prob(await checkDocs(root), 'bare_scope_path');
  assert.deepEqual([p.file, p.vars.item], ['.atrium/ARCH.md', 'tools/*.py']);
  put(root, '.atrium/topics/a.md', topicEn('A', 'backend/**'));
  put(root, '.atrium/ARCH.md', arch([['topics/a.md', '도구']]));
  p = prob(await checkDocs(root, { lang: 'en' }), 'bare_scope_path');
  assert.deepEqual([p.file, p.vars.n, p.vars.item], ['.atrium/topics/a.md', 1, 'backend/**']);
  assert.equal(p.text, '1 scope item(s) look like paths but have no backticks (e.g. backend/** in .atrium/topics/a.md); items without backticks are read as topic words, not path scopes. Wrap paths and globs in backticks');
});

test('canon-drift A: 에이전트가 읽는 글(문서 규칙·topic 꼴 문제·ARCH 틀, ko/en)에 "경로·글로브는 백틱" 꼴 문장이 있다', () => {
  assert.ok(docRules('.atrium', 'ko').includes('관할 줄: 경로·글로브는 백틱으로 감싼다, 백틱 없는 항목은 주제어'));
  assert.ok(docRules('.atrium', 'en').includes('scope line: wrap paths and globs in backticks, items without them are topic words'));
  assert.ok(docRules('.atrium', 'ko').length <= 2000, 'p257 상한');
  const v = { shown: 'x.md', miss: ['scope'], heads: null };
  assert.ok(TEXTS.ko['p.topicShape'](v).includes('"관할: <항목>"(경로·글로브는 백틱, 백틱 없는 항목은 주제어)'));
  assert.ok(TEXTS.en['p.topicShape'](v).includes('(paths and globs in backticks; items without them are words)'));
  assert.ok(DOC_TEMPLATES.ko['ARCH.md'].includes('경로·글로브는 `app/**`처럼 백틱으로 감싸고, 백틱 없는 항목은 주제어'));
  assert.ok(DOC_TEMPLATES.en['ARCH.md'].includes('wrap paths and globs in backticks like `app/**`; items without them are topic words'));
});

// ---------- C. decisionSources ----------
test('canon-drift C: docs.json decisionSources는 문자열 목록(기본 빈 목록), 꼴이 틀리면 문제, 맞는 추적 파일이 없는 항목은 알림 줄', async () => {
  const root = repo({ extra: { '.grill-board/SPEC.md': '# spec\n' } });
  assert.deepEqual(loadDocConfig(root).config.decisionSources, []);
  put(root, '.atrium/docs.json', JSON.stringify({ decisionSources: ['.grill-board/SPEC.md', './.grill-board/'] }));
  assert.deepEqual(loadDocConfig(root).config.decisionSources, ['.grill-board/SPEC.md', '.grill-board']);
  let res = await checkDocs(root);
  assert.equal(prob(res, 'decision_sources'), undefined); assert.deepEqual(res.notices, []);
  put(root, '.atrium/docs.json', JSON.stringify({ decisionSources: ['.grill-board/SPEC.md', 'docs/MILESTONE.md'] }));
  res = await checkDocs(root);
  assert.deepEqual(res.notices, [{ code: 'decision_nomatch', file: '.atrium/docs.json', n: 1, sample: 'docs/MILESTONE.md' }]);
  assert.ok(reportLines(res).includes('결정 원천(어긴 것 아님): .atrium/docs.json decisionSources의 1개 항목이 추적 파일에 맞지 않는다(예: docs/MILESTONE.md)'));
  assert.ok(!res.problems.length, '알림은 문제가 아니다');
  for (const bad of ['.grill-board/SPEC.md', [1], ['']]) {
    put(root, '.atrium/docs.json', JSON.stringify({ decisionSources: bad }));
    assert.equal(loadDocConfig(root).config.decisionSources.length, 0);
    assert.equal(prob(await checkDocs(root), 'decision_sources').text, '.atrium/docs.json: decisionSources는 저장소 상대 경로·글로브 목록이어야 한다. 고칠 때까지 쓰지 않는다');
  }
});

// ---------- B. BRIEF 밀림 ----------
test('canon-drift B: 문턱과 다시 알림(순수): 3개 또는 1개+6시간, 그 뒤 3개 더, BRIEF 커밋이 바뀌면 처음부터', () => {
  const d = (n, sha = 'b1', oldest = T0) => ({ sha, n, oldest });
  assert.deepEqual([DRIFT_MIN, DRIFT_STEP, DRIFT_AGE_MS], [3, 3, 6 * H]);
  assert.equal(shouldNotify(null, null, T0), false);
  assert.equal(shouldNotify(d(0), null, T0), false);
  assert.equal(shouldNotify(d(2), null, T0 + H), false);
  assert.equal(shouldNotify(d(3), null, T0), true);
  assert.equal(shouldNotify(d(1), null, T0 + 6 * H), true, '1개라도 6시간 넘으면');
  const prev = { brief: 'b1', n: 3 };
  assert.equal(shouldNotify(d(5), prev, T0 + 99 * H), false, '알린 뒤에는 나이로 다시 알리지 않는다');
  assert.equal(shouldNotify(d(6), prev, T0), true, '3개 더 쌓이면 다시');
  assert.equal(shouldNotify(d(2, 'b2'), prev, T0 + H), false, 'BRIEF가 바뀌면 처음 문턱부터');
  assert.equal(shouldNotify(d(3, 'b2'), prev, T0), true);
});

// 판: 진짜 Store, 지휘 세션 lead1·lead2(일 하위가 있다), 다른 워크스페이스 세션
async function board(root, { leads = null } = {}) {
  const store = new Store(path.join(tmp('mtask-cdriftdb-'), 'board.db'));
  const ws = await git.workspaceOf(root);
  store.insertWorkspace({ ...ws, createdAt: 1 });
  const sessions = new Map();
  const add = (name, workspaceKey = ws.key) => { const s = { sessionId: 's-' + name, name, workspaceKey, kind: 'claude', origin: 'board', lang: 'ko' }; sessions.set(s.sessionId, s); return s; };
  const lead1 = add('lead1'); const lead2 = add('lead2'); const other = add('other', 'elsewhere');
  if (leads) put(root, '.atrium/docs.json', JSON.stringify({ leads }));
  let now = T0 + 2 * H;
  const b = { store, sessions, log: () => {}, features: { settings: { get: () => ({ language: 'ko' }) } } };
  const branch = { relIndex: () => ({ workParentOf: () => null }), workChildren: (sid) => (sid === lead1.sessionId || sid === lead2.sessionId ? [{}] : []) };
  const w = new DocWatch(b, branch, { checker: async () => ({ problems: [] }), now: () => now });
  let q = 0;
  // 사람이 답한 카드 하나(질문, 답한 때 at, via, kind, 세션)
  const card = (question, { at = now, via = 'pc', kind = 'decide', s = lead1, state = 'answered' } = {}) => { const d = store.addDecision({ sessionId: s.sessionId, name: s.name, question, createdAt: at - 1000, kind }); store.endDecision(d.id, { state, answer: state === 'answered' && via !== 'terminal' && via !== 'session' ? '진행' : null, via, at }); q++; return d; };
  // 턴 끝(일하는 중 → 쉼)
  const turnEnd = async (s) => { w.onSession(s, { state: 'working' }); await w.onSession(s, { state: 'ready' }); };
  const deliver = (s) => { const d = { sessionId: s.sessionId, deliveryId: 'd' + ++q, text: '글' }; w.beforeDeliver(d); return d.text === '글' ? null : d.text.slice('글\n\n'.length); };
  return { store, w, ws, lead1, lead2, other, card, turnEnd, deliver, setNow: (t) => { now = t; }, close: () => store.close() };
}

test('canon-drift B: 사람이 답한 결정 카드만 센다(에이전트가 닫은 카드·할 일·다른 워크스페이스·BRIEF 앞은 빼고), 원천 커밋도 센다', async () => {
  const root = repo({ extra: { '.grill-board/SPEC.md': '# spec\n' } });
  put(root, '.atrium/docs.json', JSON.stringify({ decisionSources: ['.grill-board/*.md'] }));
  commit(root, T0 + 30 * 60000, 'docs.json');
  const B = await board(root);
  try {
    B.card('BRIEF 앞에 답한 것', { at: T0 - H });
    B.card('카드 답', { via: 'pc' });
    B.card('휴대폰 답', { via: 'remote', at: T0 + 2 * H + 1 });
    B.card('터미널 답', { via: 'terminal', at: T0 + 2 * H + 2 });
    B.card('직접 글이 닫은 자동 카드', { via: 'session', at: T0 + 2 * H + 3 });
    B.card('에이전트가 --done으로 닫음', { via: 'agent', state: 'closed' });
    B.card('할 일 했음', { kind: 'do' });
    B.card('다른 워크스페이스', { s: B.other });
    const names = humanCards(B.store, new Map([[B.lead1.sessionId, B.lead1], [B.other.sessionId, B.other]]), B.ws.key, T0).map((d) => d.question);
    assert.deepEqual(names, ['카드 답', '휴대폰 답', '터미널 답', '직접 글이 닫은 자동 카드']);
    put(root, '.grill-board/SPEC.md', '# spec\n- G42\n'); commit(root, T0 + H, 'grill: G42 노트 저장 위치');
    put(root, 'backend/a.mjs', 'export const a = 2;\n'); commit(root, T0 + H + 1, '코드만');
    const d = await driftOf({ root, store: B.store, sessions: new Map([[B.lead1.sessionId, B.lead1]]), wsKey: B.ws.key, sources: ['.grill-board/*.md'] });
    assert.equal(d.n, 5); assert.equal(d.commits.length, 1); assert.equal(d.commits[0].subject, 'grill: G42 노트 저장 위치');
    assert.equal(d.briefAt, T0, '기준점은 BRIEF를 바꾼 마지막 커밋');
    assert.deepEqual(d.items, ['grill: G42 노트 저장 위치', '카드 답', '휴대폰 답'], '오래된 것부터 셋');
    assert.equal(d.more, 2);
  } finally { B.close(); }
});

test('canon-drift B: 지휘 세션에게 문턱에서 한 줄(결정 이름 셋까지), 워크스페이스마다 한 번, 3개 더 쌓이면 다시, BRIEF가 바뀌면 다시 센다', async () => {
  const root = repo();
  const B = await board(root);
  try {
    const long = '노트를 서재 폴더 안에 둘까 밖에 둘까, 아니면 사용자가 고르게 할까요? 기본값도 정해야 합니다';
    B.card(long); B.card('두 번째 결정');
    await B.turnEnd(B.lead1);
    assert.equal(B.deliver(B.lead1), null, '2개는 문턱 아래');
    B.card('세 번째 결정');
    await B.turnEnd(B.lead1);
    const line = B.deliver(B.lead1);
    const short = [...long].slice(0, DRIFT_ITEM_CHARS - 1).join('') + '…';
    assert.equal(line, `[Atrium] BRIEF 밀림: 마지막 BRIEF 커밋 ${G(root, T0, 'rev-parse', '--short=7', 'HEAD')}(2시간 전) 뒤 결정 3개(답한 결정 카드 3, 결정 원천 커밋 0)·사람 턴 0: "${short}" · "두 번째 결정" · "세 번째 결정". BRIEF 정한 것 행을 고치거나 그 원천 항목을 가리키고, PLAN 열린 결정에서 지운다. BRIEF감이 없으면 atrium docs ack --note "<까닭>"(자세히: atrium docs)`); // lead-canon: 사람 턴·ack
    assert.equal(B.store.getMeta('docsDrift:' + B.ws.key).n, 3);
    // 같은 밀림은 되풀이하지 않는다: 같은 세션의 다음 턴, 다른 지휘 세션의 턴
    await B.turnEnd(B.lead1); await B.turnEnd(B.lead2);
    assert.equal(B.deliver(B.lead1), null); assert.equal(B.deliver(B.lead2), null, '워크스페이스마다 한 번');
    B.card('넷'); B.card('다섯');
    await B.turnEnd(B.lead2); assert.equal(B.deliver(B.lead2), null, '2개 더는 아직');
    B.card('여섯');
    await B.turnEnd(B.lead2);
    const again = B.deliver(B.lead2);
    assert.ok(again.startsWith('[Atrium] BRIEF 밀림: ') && again.includes('뒤 결정 6개') && again.includes(' 외 3개. '), again);
    assert.equal(B.deliver(B.lead1), null, '다시 알림도 한 세션에게만');
    // atrium docs 줄: 결정이 있으면 늘(문턱과 상관없이). verb는 진짜 점검 결과(켜짐)를 쓴다
    B.w.checker = checkDocs;
    const v = await B.w.verb(B.lead1, {});
    assert.ok(v.lines.some((l) => l.startsWith('BRIEF 밀림(어긴 것 아님): 마지막 BRIEF 커밋 ') && l.includes('결정 6개(카드 6, 결정 원천 커밋 0)·사람 턴 0: "') && l.endsWith(' 외 3개. BRIEF 정한 것 행을 고치거나 그 원천 항목을 가리킨다(BRIEF감이 없으면 atrium docs ack)')), v.lines.join('\n'));
    // BRIEF를 고쳐 커밋하면 다시 센다(앞의 카드는 기준점 앞)
    B.setNow(T0 + 5 * H);
    put(root, '.atrium/BRIEF.md', BRIEF_OK + '| 노트 자리 | 서재 안 |\n'); commit(root, T0 + 4 * H, 'BRIEF');
    B.card('새 결정 하나');
    await B.turnEnd(B.lead1); assert.equal(B.deliver(B.lead1), null, '새 기준점 뒤 1개, 1시간');
    assert.deepEqual((await B.w.verb(B.lead1, {})).lines.filter((l) => l.startsWith('BRIEF 밀림')).length, 1);
    B.setNow(T0 + 11 * H + 1);
    await B.turnEnd(B.lead1);
    assert.match(B.deliver(B.lead1), /^\[Atrium\] BRIEF 밀림: .*\(7시간 전\) 뒤 결정 1개.*"새 결정 하나"/, '1개라도 6시간 넘으면');
  } finally { B.close(); }
});

test('canon-drift B: docs.json leads가 있으면 그 지휘 세션만 받고, 없으면 턴을 먼저 끝낸 지휘 세션이 받는다. done 알림에도 실린다', async () => {
  const root = repo();
  const B = await board(root, { leads: ['lead2'] });
  try {
    B.card('하나'); B.card('둘'); B.card('셋');
    await B.turnEnd(B.lead1);
    assert.equal(B.deliver(B.lead1), null, 'leads 밖 세션은 지휘 세션이 아니다');
    assert.equal(B.store.getMeta('docsDrift:' + B.ws.key), null);
    B.w.doneLines(B.lead2); // done 알림을 받을 때 점검·밀림이 돈다(전달은 그 점검을 기다린다: waiting)
    for (let i = 0; i < 500 && B.w.waiting.size; i++) await new Promise((r) => setTimeout(r, 10));
    assert.ok(B.deliver(B.lead2).startsWith('[Atrium] BRIEF 밀림: '));
  } finally { B.close(); }
  const root2 = repo();
  const C = await board(root2);
  try {
    C.card('하나'); C.card('둘'); C.card('셋');
    await C.turnEnd(C.lead2);
    await C.turnEnd(C.lead1);
    assert.ok(C.deliver(C.lead2).startsWith('[Atrium] BRIEF 밀림: '), '먼저 턴을 끝낸 지휘 세션');
    assert.equal(C.deliver(C.lead1), null);
    assert.equal(C.store.getMeta('docsDrift:' + C.ws.key).session, 'lead2');
  } finally { C.close(); }
});

test('canon-drift B: 문서 점검 경고와 밀림 줄이 같은 전달에 함께 실린다(경고 먼저)', async () => {
  const root = repo();
  const B = await board(root);
  try {
    B.w.checker = async () => ({ problems: [{ code: 'budget', file: 'x', text: '길다', short: '길다' }] });
    B.card('하나'); B.card('둘'); B.card('셋');
    await B.turnEnd(B.lead1);
    const lines = B.deliver(B.lead1).split('\n');
    assert.equal(lines.length, 2);
    assert.ok(lines[0].startsWith('[Atrium] 문서 점검(막지 않는다): ')); assert.ok(lines[1].startsWith('[Atrium] BRIEF 밀림: '));
  } finally { B.close(); }
});

// ---------- B2. done 관할 정본 줄 ----------
test('canon-drift B2: 하위 가지가 결정 원천을 바꾸면 canon.decisions와 done 정본 줄 한 줄, decisionSources가 없으면 전과 같다', async () => {
  const root = repo({ extra: { '.grill-board/SPEC.md': '# spec\n' } });
  const wt = path.join(tmp('mtask-cdriftwt-'), 'c1');
  G(root, T0, 'worktree', 'add', '-q', '-b', 'worktree-c1', wt, 'dev');
  put(wt, '.grill-board/SPEC.md', '# spec\n- G43\n'); put(wt, 'backend/a.mjs', 'export const a = 3;\n');
  commit(wt, T0 + H, 'work');
  const tip = G(wt, T0, 'rev-parse', 'HEAD');
  const plain = await canonOfChange(root, wt, 'dev', tip);
  assert.ok(!('decisions' in plain));
  assert.equal(canonDoneLines(plain, 'ko').length, 1);
  put(wt, '.atrium/docs.json', JSON.stringify({ decisionSources: ['.grill-board/**'] }));
  const c = await canonOfChange(root, wt, 'dev', tip);
  assert.deepEqual(c.decisions, ['.grill-board/SPEC.md']);
  const lines = canonDoneLines(c, 'ko');
  assert.equal(lines.at(-1), '하위가 결정 원천을 바꿨다: .grill-board/SPEC.md. BRIEF 정한 것 행을 고치거나 그 원천 항목을 가리킨다');
  assert.equal(canonDoneLines(c, 'en').at(-1), 'The child changed decision sources: .grill-board/SPEC.md. Rewrite the BRIEF decision rows or point them at the source entry');
});
