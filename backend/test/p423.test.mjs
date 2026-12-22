// P423 영어 전환 U7(마무리): 다섯 단위가 남긴 한국어 글을 옮긴 것의 불변식.
// 한국어(ko)는 옮기기 전 글과 같고, 영어(en)는 한글이 없다. 에이전트 글이 판 알림 머리로 시작하면 거절하는 모든 자리는 부른 세션의 언어를 넘긴다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { textProblems } from '../src/texts/index.mjs';
import { TEXTS as ITEMS } from '../src/texts/items.mjs';
import { TEXTS as KNOW } from '../src/texts/know.mjs';
import { TEXTS as BOARD_CLI } from '../src/texts/board-cli.mjs';
import { TEXTS as CONTRACT } from '../src/texts/contract.mjs';
import { checkAgentText, psDoneTail, PS_DONE_TAIL } from '../src/work-units.mjs';
import { maskLine, maskText, retiredFlags, normalizeRetired, supersededLine, SPEECH_MASK } from '../src/know-text.mjs';
import { decisionText, dbLabels } from '../src/know-sources.mjs';
import { renderMarkdown } from '../src/outputs.mjs';
import { newColumns, applyKanbanOp, DEFAULT_COLUMNS, Kanbans } from '../src/kanban.mjs';
import { geometry, Memos } from '../src/memos.mjs';
import { searchItems, searchBoard, FIELD_LABEL } from '../src/search.mjs';
import { textOf } from '../src/text-error.mjs';
import { recordLines, checkRecordFiles } from '../src/records.mjs';
import { badArgsText } from '../src/unit-stops.mjs';
import { mergeRequestHeader } from '../src/worktree-session.mjs';
import { REVIVE_RULE, shortHelp } from '../src/cli-contract.mjs';

const HANGUL = /[\uAC00-\uD7A3]/;
const noHangul = (s, what) => assert.ok(!HANGUL.test(String(s)), `${what}: 한글이 있다: ${s}`);
const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src');

test('P423 사전: en에 한글 없음, ko 열쇠는 모두 en에도', () => {
  assert.deepEqual(textProblems(ITEMS, 'items'), []);
  assert.deepEqual(textProblems(KNOW, 'know'), []);
  assert.deepEqual(textProblems(BOARD_CLI, 'board-cli'), []);
  assert.deepEqual(textProblems(CONTRACT, 'contract'), []);
});

test('P423 판 알림 머리 거절: 모든 부르는 자리가 lang을 넘기고, 영어 세션은 영어로 거절한다', () => {
  // 불변식(옛 버그: P513 뒤에도 lang 없이 불러 영어 세션에 한국어 거절 글이 갔다): src의 checkAgentText 부름은 모두 인자 셋
  const calls = [];
  for (const f of fs.readdirSync(SRC).filter((x) => x.endsWith('.mjs'))) {
    const s = fs.readFileSync(path.join(SRC, f), 'utf8');
    for (const m of s.matchAll(/checkAgentText\(([^;]*?)\);/g)) if (!/^export function/.test(s.slice(Math.max(0, m.index - 16), m.index))) calls.push([f, m[1]]);
  }
  assert.ok(calls.length >= 8, '부르는 자리 ' + calls.length);
  for (const [f, args] of calls) assert.ok(/,\s*'[a-zA-Z]+',\s*\w+\s*$/.test(args), `${f}: checkAgentText(${args})는 열쇠와 lang을 넘긴다`);
  for (const what of ['message', 'firstRequest', 'instruction', 'question', 'todo', 'condition', 'note', 'schedule']) {
    assert.throws(() => checkAgentText('[Atrium] hi', what, 'en'), (e) => { noHangul(e.message, what); return e.code === 'board_prefix'; });
  }
  // ko는 옮기기 전 글(지금의 한국어 낱말을 넘기던 자리와 같은 글)
  assert.throws(() => checkAgentText('[Atrium 보드] x', 'firstRequest', 'ko'), { message: '첫 요청은 보드 알림 머리("[Atrium]" 등)로 시작할 수 없다. 그 머리는 보드만 붙인다. 머리를 빼고 다시 보낸다.' });
  assert.throws(() => checkAgentText('[Atrium] x', 'note', 'ko'), { message: '남길 글은 보드 알림 머리("[Atrium]" 등)로 시작할 수 없다. 그 머리는 보드만 붙인다. 머리를 빼고 다시 보낸다.' });
  assert.throws(() => checkAgentText('[Atrium] x', 'schedule', 'ko'), /^Error: 예약 글은/);
});

test('P423 atrium know: 가림 표시·걷어냄·대체됨·카드 칸 이름은 부른 세션의 말(ko는 옛 글)', () => {
  assert.equal(SPEECH_MASK, '[대화 인용 생략]');
  assert.equal(maskLine('사용자: 이렇게 해'), '[대화 인용 생략]');
  assert.equal(maskLine('user: do it', 'en'), '[conversation quote hidden]');
  const long = '그는 "이건 사람이 한 말이라 길게 옮기면 안 되는 문장이다 하나 둘 셋 넷 다섯 여섯 일곱 여덟 아홉"이라고 했다';
  assert.match(maskLine(long), /\[인용 생략\]/);
  assert.match(maskLine(long, 'en'), /\[quote hidden\]/);
  assert.equal(maskText('a\nuser: b', 'en'), 'a\n[conversation quote hidden]');
  const r = normalizeRetired([{ name: 'oldthing', date: '2026-11-01', pointer: 'docs/BRIEF.md:3' }]);
  const flag = (lang) => retiredFlags(r, { path: 'docs/oldthing.md', changed: 0 }, { heading: '', body: '' }, Infinity, lang);
  assert.deepEqual(flag(), ['걷어냄(2026-11-01, docs/BRIEF.md:3)']);
  assert.deepEqual(flag('en'), ['retired (2026-11-01, docs/BRIEF.md:3)']);
  const sup = { now: 'X', pointer: 'docs/BRIEF.md:9', scope: 's' };
  assert.equal(supersededLine(sup), '대체됨 → 지금: X (docs/BRIEF.md:9) [s]');
  assert.equal(supersededLine(sup, 'en'), 'superseded → now: X (docs/BRIEF.md:9) [s]');
  // map에 그대로 넘겨도(둘째 인자가 번호) 옛 글이 깨지지 않게 부르는 쪽은 (s) => supersededLine(s, lang)으로 부른다
  const card = { question: 'Q?', options: JSON.stringify(['a', 'b']), why: 'w', cmds: JSON.stringify(['npm test']), answer: 'yes' };
  assert.equal(decisionText(card), 'Q?\n보기: a | b\n맥락: w\n명령: npm test\n사용자: yes');
  const en2 = decisionText(card, 'en'); noHangul(en2, 'decisionText en');
  assert.equal(en2, 'Q?\nOptions: a | b\nContext: w\nCommand: npm test\nUser: yes');
  assert.equal(maskLine('User: yes', 'en'), '[conversation quote hidden]', '열기에서 사람의 답 줄은 영어 칸 이름이어도 가린다');
  assert.equal(dbLabels('보기: a | b ⏎ 맥락: w', 'en'), 'Options: a | b ⏎ Context: w');
  assert.equal(dbLabels('…명령: npm test', 'en'), '…Command: npm test');
  assert.equal(dbLabels('보기: a', 'ko'), '보기: a');
});

test('P423 출력 저장 문서: 판 언어 머리(ko는 옛 글)', () => {
  const p = { session: 's1', workspace: 'multitask', cwd: 'C:/x', turn: 2, prompt: '줄1', answer: '# 답', answerAt: null, source: 'transcript' };
  const ko = renderMarkdown(p);
  assert.equal(ko, '# @s1 턴 2\n\n- 프로젝트: multitask\n- 폴더: C:/x\n- 완료 시각: -\n- 출처: 대화 기록\n\n## 요청\n\n> 줄1\n\n## 응답\n\n# 답\n');
  const en = renderMarkdown({ ...p, prompt: 'line', answer: '', source: 'screen', lang: 'en' });
  noHangul(en, 'renderMarkdown en');
  assert.match(en, /^# @s1 turn 2\n/);
  assert.match(en, /## Request\n\n> line\n\n## Answer\n\n\(no answer\)\n$/);
});

test('P423 메모·칸반: 오류는 글 열쇠(ko 글 그대로, 판 API가 판 언어로), 새 칸반 기본값은 판 언어', async () => {
  assert.deepEqual(DEFAULT_COLUMNS, ['할 일', '진행 중', '완료']);
  assert.deepEqual(newColumns().map((c) => c.name), DEFAULT_COLUMNS);
  assert.deepEqual(newColumns(null, 1, 'en').map((c) => c.name), ['To do', 'In progress', 'Done']);
  const cols = newColumns(['a']);
  for (const [op, ko] of [[{ op: 'moveCard', card: 'x' }, '카드를 찾을 수 없습니다: x'], [{ op: 'renameColumn', column: 'zz', name: 'b' }, '열을 찾을 수 없습니다: zz'], [{ op: 'removeColumn', column: cols[0].columnId }, '마지막 열은 삭제할 수 없습니다. 칸반 전체를 삭제하세요.'], [{ op: 'nope' }, '알 수 없는 칸반 작업입니다: nope']]) {
    assert.throws(() => applyKanbanOp(cols, op), (e) => { assert.equal(e.message, ko); assert.ok(e.textKey && e.textKey.startsWith('items.')); noHangul(textOf('en', e.textKey, e.textVars), e.textKey); return true; });
  }
  assert.throws(() => geometry({ x: 'a' }, {}), (e) => e.message === 'x는 숫자' && textOf('en', e.textKey, e.textVars) === 'x must be a number');
  const store = { k: new Map(), insertKanban(k) { this.k.set(k.kanbanId, k); }, getKanban(id) { return this.k.get(id); }, memos: () => [], getMemo: () => null };
  const mk = (lang) => new Kanbans({ store, broadcast() {}, resolveWorkspace: async () => ({ key: null }), occupied: () => [], apiError: () => new Error('x'), sessionCard: () => null, ...(lang ? { lang: () => lang } : {}) });
  const en = await mk('en').create({ x: 0, y: 0 });
  assert.equal(en.title, 'Kanban'); assert.deepEqual(en.columns.map((c) => c.name), ['To do', 'In progress', 'Done']);
  assert.equal((await mk('en').create({ x: 0, y: 0, columns: ['only'] })).title, 'Checklist');
  const ko = await mk(null).create({ x: 0, y: 0 });
  assert.equal(ko.title, '칸반'); assert.deepEqual(ko.columns.map((c) => c.name), DEFAULT_COLUMNS);
  const memos = new Memos({ store, apiError: () => new Error('x') });
  assert.throws(() => memos.find('m1'), (e) => e.message === '메모를 찾을 수 없습니다: m1' && textOf('en', e.textKey, e.textVars) === 'Memo not found: m1');
});

test('P423 검색: 칸 이름과 빈 메모 이름은 판 언어(ko는 옛 글)', () => {
  assert.equal(FIELD_LABEL.memo, '메모 카드');
  const memos = [{ memoId: 'm1', text: '\nhello world', workspaceKey: null }];
  const ko = searchItems({ q: 'hello', memos });
  const en = searchItems({ q: 'hello', memos, lang: 'en' });
  assert.equal(ko[0].label, '메모 카드');
  assert.equal(en[0].label, 'memo card');
  const empty = searchItems({ q: 'hello', memos: [{ memoId: 'm2', text: '   \n  hello', workspaceKey: null }], lang: 'en' });
  noHangul(JSON.stringify(empty), 'searchItems en');
  const b = searchBoard({ q: 'proj', workspaces: [{ key: 'w', name: 'proj', root: 'C:/p' }], lang: 'en' });
  assert.equal(b[0].label, 'project');
});

test('P423 레인 길에 붙는 우리 글: 기록 줄·기록 검사·멈춤 꼬리·codex 꼬리는 받는 세션의 말', () => {
  const rec = { dir: '.atrium/records/w-u1', files: [{ name: 'a.md' }] };
  assert.equal(recordLines(rec)[0], recordLines(rec, 'ko')[0]);
  noHangul(recordLines(rec, 'en').join('\n'), 'recordLines en');
  assert.throws(() => checkRecordFiles(['rel.md'], ['C:/'], { lang: 'en' }), (e) => { noHangul(e.message, 'checkRecordFiles en'); return true; });
  noHangul(badArgsText({ ms: 900, code: 2, line: 'claude --bad' }, 'en'), 'badArgsText en');
  assert.equal(psDoneTail('ko'), PS_DONE_TAIL);
  const en = mergeRequestHeader({ unitId: 'u1', kind: 'codex', lang: 'en' });
  assert.ok(en.includes(psDoneTail('en')), 'codex 꼬리는 work-units 한 원본(en)');
  noHangul(en, 'mergeRequestHeader en');
  assert.ok(mergeRequestHeader({ unitId: 'u1', kind: 'codex' }).includes(PS_DONE_TAIL));
});

test('P423 떼기·독립 오류와 REVIVE_RULE: 사전 한 곳(ko 옛 글)', () => {
  const T = (l, k, v) => { const x = BOARD_CLI[l][k]; return typeof x === 'function' ? x(v) : x; };
  assert.equal(T('ko', 'detachNoParent', { name: 'w1' }), '@w1에게는 부모가 없습니다.');
  assert.equal(T('ko', 'indepGated', { name: 'w1' }), '@w1은 신뢰 질문을 지나 워크트리로 다시 뜨는 중입니다. 다 뜬 뒤에 독립으로 두세요.');
  for (const k of ['detachNoParent', 'detachGated', 'indepNoParent', 'indepGated']) noHangul(T('en', k, { name: 'w1' }), k);
  assert.equal(REVIVE_RULE, '사람이 세션 이름이나 ID를 말하며 되살리거나 SDK(API 크레딧)로 갈라 열라고 하면 `atrium revive <이름|ID>`·`atrium fork <이름|ID> --launcher claude-sdk`를 쓴다(사람이 시킬 때만). 보드가 닫은 네 끝난 워커는 이어 시킬 일이 있으면 스스로 되살려도 된다.');
  assert.equal(CONTRACT.ko.reviveRule, REVIVE_RULE);
  assert.ok(shortHelp(null, 'en').includes(CONTRACT.en.reviveRule));
  assert.ok(shortHelp(null, 'ko').includes(REVIVE_RULE));
});

test('P423 설정 language 이름표: 창·트레이에 더해 atrium 명령과 뒤에 띄우는 세션에도 적용된다고 말한다', () => {
  const en = textOf('en', 'settings.label.language'); const ko = textOf('ko', 'settings.label.language');
  noHangul(en, 'language en');
  assert.match(en, /atrium command/); assert.match(en, /sessions started after/);
  assert.match(ko, /atrium 명령/); assert.match(ko, /바꾼 뒤 띄우는 세션/);
});

test('P423 트레이 옛 판 옮기기 문제: 창 사전 두 벌에 열쇠가 있다', async () => {
  const APP = path.join(SRC, '..', '..', 'app', 'src', 'renderer', 'locales');
  const { default: EN } = await import('file://' + path.join(APP, 'en.js').split(path.sep).join('/'));
  const { default: KO } = await import('file://' + path.join(APP, 'ko.js').split(path.sep).join('/'));
  noHangul(EN.p423.migrationMoveFailed, 'en p423');
  assert.equal(KO.p423.migrationMoveFailed, '옮기지 못한 파일 {n}개 (이전 폴더에 유지): {names}');
});

test('P423 사람 atrium usage: 판 언어로 찍는다(LANG을 넘긴다, 빠져서 영어 판에도 한국어였다)', () => {
  const src = fs.readFileSync(path.join(SRC, '..', 'bin', 'atrium.mjs'), 'utf8');
  const calls = [...src.matchAll(/usageLines\(([^)]*\))?[^)]*\)/g)].map((m) => m[0]);
  assert.ok(calls.length >= 1);
  for (const c of calls) assert.match(c, /,\s*LANG\)$/, c);
});

test('P423 분류에서 찾은 새는 글: OMO 거절·경고·브랜치 줄·멈춤 질문 꼬리·하위 워크트리 오류·이름 규칙·atrium changes', async () => {
  const { refusalText } = await import('../src/orchestration.mjs');
  const { omoMainWarning, omoBranchNote, checkWtRoot } = await import('../src/child-worktree.mjs');
  const { askDetailText } = await import('../src/omo-record.mjs');
  const { summarizeChanges } = await import('../src/changes.mjs');
  const { enText } = await import('../src/board-msg.mjs');
  for (const why of ['spawn', 'target', 'scope']) {
    const r = { verb: 'child', why };
    noHangul(refusalText(r, { parentName: null, allowed: ['prompt', 'done'], lang: 'en' }), 'refusal ' + why);
  }
  assert.equal(refusalText({ verb: 'child', why: 'target' }, { parentName: null, allowed: [] }), '너는 @부모의 하위 오케스트레이션 세션이라 부모에게만 atrium prompt를 보낸다: atrium prompt 부모 "<글>"');
  const probe = { isRepo: true, isWorktree: false, branch: 'dev' };
  assert.match(omoMainWarning({ kind: 'omo', probe }), /^경고: omo 하위가 주 체크아웃\(dev\)에서 뜬다/);
  noHangul(omoMainWarning({ kind: 'omo', probe: { ...probe, branch: null }, lang: 'en' }), 'omoMainWarning en');
  assert.equal(omoBranchNote({ kind: 'omo', branch: 'worktree-x' }), '브랜치 worktree-x는 그 하위가 done으로 닫을 때까지 OMO가 쓴다(파동 워크트리를 이 브랜치에 합친다). 그동안 이 브랜치에 커밋하거나 병합하지 않는다. 닫으면 네가 이 브랜치를 착지한다(커밋, git merge <대상>, 시험, atrium land).'); // 병합 봇을 걷어 merger에게 맡김 → 스스로 착지
  noHangul(omoBranchNote({ kind: 'omo', branch: 'worktree-x', name: 'w1', lang: 'en' }), 'omoBranchNote en');
  const ask = { kind: 'question', deadline: Date.UTC(2026, 11, 1), questions: [{ question: 'Pick one', options: ['a (recommended)', 'b', 'c', 'd', 'e', 'f', 'g'] }, { question: 'x' }] };
  assert.match(askDetailText(ask), /^질문: Pick one; 보기: .* 외 1개; 추천: a \(recommended\); 마감: 2026-12-01T00:00:00.000Z; 질문 2개 중 첫째$/);
  noHangul(askDetailText(ask, { lang: 'en' }), 'askDetailText en');
  assert.throws(() => checkWtRoot('Q:/nowhere', () => false), (e) => e.code === 'bad_worktree_root' && /드라이브가 없습니다/.test(e.message) && !HANGUL.test(textOf('en', e.textKey, e.textVars)) && e.worktreeRoot === 'Q:/nowhere');
  assert.equal(textOf('ko', 'board.nameBad', { name: 'a b' }), '이름에는 영문, 숫자, -, _만 사용할 수 있습니다 (all 제외): a b');
  noHangul(textOf('en', 'board.nameBad', { name: 'a b' }), 'nameBad en');
  // atrium changes: 줄마다 msg 열쇠가 창 영어 사전에 있다(영어 판은 그 글로 바꾼다)
  const t0 = 1000;
  const ev = [
    { kind: 'state', sessionId: 's1', t: t0, data: { from: 'working', to: 'waiting', ask: { kind: 'permission', tool: 'Bash' } } },
    { kind: 'state', sessionId: 's2', t: t0, data: { from: 'working', to: 'trust_wait' } },
    { kind: 'state', sessionId: 's3', t: t0, data: { from: 'working', to: 'error' } },
    { kind: 'state', sessionId: 's4', t: t0, data: { from: 'ready', to: 'exited', exit: { kind: 'user' } } },
    { kind: 'turn_interrupted', sessionId: 's5', t: t0, data: { prompt: 'do x', state: 'working' } },
    { kind: 'closed', sessionId: 's6', t: t0, data: { reason: 'killed' } },
    { kind: 'terminal_disconnected', sessionId: null, t: t0, data: {} },
    { kind: 'backend_started', sessionId: null, t: t0, data: { previousRun: { lastHeartbeatAt: 1, downMs: 3000 } } },
  ];
  for (const l of summarizeChanges(ev, { nameOf: (s) => s })) { assert.ok(l.msg, l.kind + ' msg'); const s = enText(l.msg); assert.ok(s, l.kind + ': ' + JSON.stringify(l.msg)); noHangul(s, l.kind); }
});
