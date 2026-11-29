// P406: 터미널에서 고른 표를 Markdown 표로 복사(lib/term-table.js tableCopy·copyPayload·wantsRaw, lib/term-select.js rangeLines).
// 시험 자료는 개발용 판에서 네 종류(Claude Code, Codex, AGY, dsh-tui)가 실제로 그린 꼴을 본떠 글만 바꿨다(experiments/p406/forms).
import test from 'node:test';
import assert from 'node:assert/strict';
import { tableCopy, copyPayload, wantsRaw, cellsOf, RAW_COPY } from '../src/renderer/lib/term-table.js';
import { rangeLines, rangeText } from '../src/renderer/lib/term-select.js';
import { copyText, copyOnRelease } from '../src/renderer/lib/term-input.js';

const line = (s, wrapped = false) => ({ cells: cellsOf(s), text: s.replace(/\s+$/, ''), wrapped });
const lines = (block) => block.split('\n').map((s) => line(s));
const md = (block) => { const r = tableCopy(lines(block)); return r && r.text.split('\r\n'); };
const WANT = ['| Worker | Task | Status |', '| --- | --- | --- |'];

// Claude Code: 가는 상자, 위 테두리 앞 "● ", 칸 안 줄바꿈(같은 행의 둘째 물리 줄), 한글 두 칸 글자, 칸 안 |
const CLAUDE = [
  '● ┌──────────┬────────────────────────────────┬────────┐',
  '  │  Worker  │              Task              │ Status │',
  '  ├──────────┼────────────────────────────────┼────────┤',
  '  │ 검토자   │ 로그인 모듈의 세션 만료 처리를 │ 대기   │',
  '  │          │  점검하고 재현 시험을 쓴다     │        │',
  '  ├──────────┼────────────────────────────────┼────────┤',
  '  │ worker-2 │ 빌드 스크립트 정리             │ 완료   │',
  '  ├──────────┼────────────────────────────────┼────────┤',
  '  │ worker-3 │ 릴리스 노트 초안               │ a|b    │',
  '  └──────────┴────────────────────────────────┴────────┘',
].join('\n');
const CLAUDE_MD = [...WANT, '| 검토자 | 로그인 모듈의 세션 만료 처리를 점검하고 재현 시험을 쓴다 | 대기 |', '| worker-2 | 빌드 스크립트 정리 | 완료 |', '| worker-3 | 릴리스 노트 초안 | a\\|b |'];

// dsh-tui: Claude Code와 같은 상자, "  ● " 머리와 네 칸 들여쓰기
const DSH = CLAUDE.split('\n').map((s) => '  ' + s).join('\n');

// Codex: 세로 테두리 없음. 머리 아래 ━ 토막, 행 사이 ─ 토막, 칸 안 줄바꿈은 다음 줄의 그 열, "•  " 머리
const CODEX = [
  '•  Worker      Task                                  Status',
  '  ━━━━━━━━━━  ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━  ━━━━━━━━━━━━━',
  '   민수        문서 구조를 검토하고 정리함           완료',
  '  ──────────  ────────────────────────────────────  ─────────────',
  '   Worker 2    Analyze the details, verify edge      In progress',
  '               cases and write a handoff.',
  '  ──────────  ────────────────────────────────────  ─────────────',
  '   Worker 3    Final verification                    a|b',
].join('\n');
const CODEX_MD = [...WANT, '| 민수 | 문서 구조를 검토하고 정리함 | 완료 |', '| Worker 2 | Analyze the details, verify edge cases and write a handoff. | In progress |', '| Worker 3 | Final verification | a\\|b |'];

// AGY: 바깥 테두리 없음, 열 사이 │, 머리 아래 ──┼──, 행 사이 줄 없음
const AGY = [
  '   Worker           │ Task                              │ Status',
  '  ──────────────────┼───────────────────────────────────┼─────────────────',
  '   작업자           │ Initialize the database schema.   │ Done',
  '   Agent-2          │ Run the regression evaluation.    │ In Progress',
  '   Agent-3          │ Flush expired session tokens.     │ a|b',
].join('\n');
const AGY_MD = [...WANT, '| 작업자 | Initialize the database schema. | Done |', '| Agent-2 | Run the regression evaluation. | In Progress |', '| Agent-3 | Flush expired session tokens. | a\\|b |'];

test('네 종류의 실제 꼴이 모두 Markdown 표가 된다', () => {
  assert.deepEqual(md(CLAUDE), CLAUDE_MD, 'Claude Code');
  assert.deepEqual(md(DSH), CLAUDE_MD, 'dsh-tui');
  // dsh-tui는 위 테두리 끝에 접기 표시를 붙인다("┐   ▾", 창 폭 144칸에서 봄)
  assert.deepEqual(md(DSH.replace(/┐$/m, '┐   ▾')), CLAUDE_MD, 'dsh-tui 접기 표시');
  assert.deepEqual(md(DSH.replace(/Status │$/m, 'Status │   ▾')), CLAUDE_MD, 'dsh-tui 접기 표시(머리 줄)');
  assert.deepEqual(md(CODEX), CODEX_MD, 'Codex');
  assert.deepEqual(md(AGY), AGY_MD, 'AGY');
});

// Claude Code 좁은 폭(창 63칸, 휴대폰): 표를 "키: 값" 묶음과 ──── 구분선으로 그린다
const CLAUDE_NARROW = [
  '● Worker: 검토자',
  '  Task: 기존 로그인 모듈의 세션 만료 처리 로직을 점검하고,',
  '    재현 테스트를 작성한다.',
  '  Status: 대기',
  '  ────────────────────────────────────────',
  '  Worker: worker-2',
  '  Task: 빌드 스크립트 정리',
  '  Status: 완료',
  '  ────────────────────────────────────────',
  '  Worker: worker-3',
  '  Task: 릴리스 노트 초안 작성',
  '  Status: a|b',
].join('\n');
test('Claude Code 좁은 폭의 "키: 값" 묶음도 Markdown 표가 된다', () => {
  assert.deepEqual(md(CLAUDE_NARROW), [...WANT, '| 검토자 | 기존 로그인 모듈의 세션 만료 처리 로직을 점검하고, 재현 테스트를 작성한다. | 대기 |', '| worker-2 | 빌드 스크립트 정리 | 완료 |', '| worker-3 | 릴리스 노트 초안 작성 | a\\|b |']);
  // 앞뒤 글은 그대로, 묶음 하나뿐이거나 키가 다르면 바꾸지 않는다
  const r = tableCopy(lines('✻ done\n\n' + CLAUDE_NARROW + '\n\n❯'));
  assert.deepEqual(r.text.split('\r\n').slice(0, 2), ['✻ done', '']);
  assert.equal(tableCopy(lines('  Worker: a\n  Task: b')), null);
  assert.equal(tableCopy(lines('  Name: a\n  Task: b\n  ────────\n  Name: c\n  Note: d')), null);
  assert.equal(tableCopy(lines('Error: not found\nat foo (x.js:1)')), null);
});

test('굵은·이중·둥근 상자, ASCII +---+, 칸을 채운 Markdown 표', () => {
  const two = ['| A | B |', '| --- | --- |', '| 1 | 2 |'];
  assert.deepEqual(md('┏━━━┳━━━┓\n┃ A ┃ B ┃\n┣━━━╋━━━┫\n┃ 1 ┃ 2 ┃\n┗━━━┻━━━┛'), two, '굵은');
  assert.deepEqual(md('╔═══╦═══╗\n║ A ║ B ║\n╠═══╬═══╣\n║ 1 ║ 2 ║\n╚═══╩═══╝'), two, '이중');
  assert.deepEqual(md('╭───┬───╮\n│ A │ B │\n├───┼───┤\n│ 1 │ 2 │\n╰───┴───╯'), two, '둥근');
  assert.deepEqual(md('+---+---+\n| A | B |\n+---+---+\n| 1 | 2 |\n+---+---+'), two, 'ASCII');
  assert.deepEqual(md('| A    | B    |\n|------|:----:|\n| 1    | 2    |'), two, '칸 채운 Markdown(가운데 맞춤 : 은 열 경계가 아니다)');
  // 이미 \| 로 적힌 칸은 두 번 막지 않는다
  assert.deepEqual(md('| A    | B    |\n|------|------|\n| x\\|y | 2    |'), ['| A | B |', '| --- | --- |', '| x\\|y | 2 |']);
});

test('표 앞뒤의 보통 글은 지금 복사 글 그대로다', () => {
  const r = tableCopy(lines('앞 글 a | b\n\n' + CLAUDE + '\n\n✻ done 6:51\n뒤 글'));
  assert.equal(r.tables, 1);
  assert.deepEqual(r.text.split('\r\n'), ['앞 글 a | b', '', ...CLAUDE_MD, '', '✻ done 6:51', '뒤 글']);
  // 표 바로 위에 붙은 | 든 보통 글(빈 줄 없이)은 표에 끼지 않는다
  const r2 = tableCopy(lines('  text a|b (a pipe) in the Status cell of row 3.\n' + AGY));
  assert.deepEqual(r2.text.split('\r\n'), ['  text a|b (a pipe) in the Status cell of row 3.', ...AGY_MD]);
});

test('일부만 고름: 고른 줄까지만, 머리 줄이 없으면 첫 행이 머리', () => {
  const c = CLAUDE.split('\n');
  assert.deepEqual(md(c.slice(6, 10).join('\n')), ['| worker-2 | 빌드 스크립트 정리 | 완료 |', '| --- | --- | --- |', '| worker-3 | 릴리스 노트 초안 | a\\|b |']);
  const a = AGY.split('\n');
  assert.deepEqual(md(a.slice(2).join('\n')), ['| 작업자 | Initialize the database schema. | Done |', '| --- | --- | --- |', '| Agent-2 | Run the regression evaluation. | In Progress |', '| Agent-3 | Flush expired session tokens. | a\\|b |']);
  const x = CODEX.split('\n');
  assert.deepEqual(md(x.slice(3).join('\n')), ['| Worker 2 | Analyze the details, verify edge cases and write a handoff. | In progress |', '| --- | --- | --- |', '| Worker 3 | Final verification | a\\|b |']);
});

test('셸 버퍼의 감긴 줄(isWrapped)은 이어 붙인 뒤 본다', () => {
  // 폭 7칸 터미널에 그린 13칸 표: 줄마다 둘로 감겼다
  const rows = ['+-----+-----+', '| A   | B   |', '+-----+-----+', '| 1   | 2   |', '+-----+-----+'];
  const L = [];
  for (const r of rows) { L.push(line(r.slice(0, 7))); L.push(line(r.slice(7), true)); }
  assert.deepEqual(tableCopy(L).text.split('\r\n'), ['| A | B |', '| --- | --- |', '| 1 | 2 |']);
  // 터미널 서버가 다시 그린 셸 화면은 isWrapped를 잃는다(soft: 감김을 모름). 감긴 꼬리("-----+", "      |")를 앞 줄에 잇는다(창 폭 143칸에서 봄)
  const S = [];
  for (const r of rows) { S.push({ ...line(r.slice(0, 7)), soft: S.length > 0 }); S.push({ ...line(r.slice(7)), soft: true }); }
  assert.deepEqual(tableCopy(S).text.split('\r\n'), ['| A | B |', '| --- | --- |', '| 1 | 2 |']);
  // 칸 채움 빈칸으로 끝나는 행이 감긴 꼴(꼬리가 빈칸 뒤 |)
  const pad = ['+--------+--------+', '| Name   | Note   |', '+--------+--------+', '| beta   | a|b    |', '+--------+--------+'];
  const P2 = [];
  for (const r of pad) { P2.push({ ...line(r.slice(0, 14)), soft: P2.length > 0 }); P2.push({ ...line(r.slice(14)), soft: true }); } // 꼬리는 다음 줄 0칸부터("    |")
  assert.deepEqual(tableCopy(P2).text.split('\r\n'), ['| Name | Note |', '| --- | --- |', '| beta | a\\|b |']);
  // 폭에 꼭 맞는 표(줄마다 마지막 칸까지 참)는 soft여도 잇지 않는다
  const fit = ['+---+---+', '| A | B |', '+---+---+', '| 1 | 2 |', '+---+---+'].map((r, k) => ({ ...line(r), soft: k > 0 }));
  assert.deepEqual(tableCopy(fit).text.split('\r\n'), ['| A | B |', '| --- | --- |', '| 1 | 2 |']);
  // rangeLines: 셸 버퍼(soft)면 둘째 줄부터 soft, 아니면 없음
  const docW = ['+-----+', '-----+', 'short'].map(cellsOf);
  assert.deepEqual(rangeLines((i) => docW[i], { line: 0, col: 0 }, { line: 2, col: 7 }, 7, () => false, { soft: true }).map((l) => l.soft), [false, true, true]);
  assert.deepEqual(rangeLines((i) => docW[i], { line: 0, col: 0 }, { line: 2, col: 7 }, 7).map((l) => l.soft), [false, false, false]);
  // 보통 셸 글(soft)은 이어도 표가 아니라 그대로
  assert.equal(tableCopy(['ls | grep a', '  x | y'].map((s, k) => ({ ...line(s), soft: k > 0 }))), null);
  // 감긴 줄이 표가 아니면 바꾸지 않는다(지금 복사 글)
  assert.equal(tableCopy([line('hello wor'), line('ld', true)]), null);
});

test('표가 없으면 바꾸지 않는다(셸의 | , 상자 하나, 가로줄)', () => {
  for (const s of ['ls | grep foo\ncat a | wc -l', '╭──────────╮\n│ 안내 상자 │\n╰──────────╯', '╭───────────╮\n│ 안내 상자 │\n╰───────────╯', '────────────\n❯ \n────────────', 'a  b  c\n━━  ━━  ━━', '']) assert.equal(tableCopy(lines(s)), null, s);
  assert.deepEqual(copyPayload(lines('ls | grep foo   \nok'), {}), { text: 'ls | grep foo\r\nok', table: false });
});

test('원래 글 몸짓: A(사람 결정) = 고른 글이 있을 때 Ctrl+Shift+C만 원래 글, 놓기·Ctrl+C·휴대폰은 바꾼다', () => {
  assert.equal(RAW_COPY, 'ctrl-shift-c');
  assert.equal(wantsRaw({ how: 'select', shiftKey: false }), false);
  assert.equal(wantsRaw({ how: 'select', shiftKey: true }), false, 'Shift를 누른 채 놓아도(Shift+누르기로 늘림) 바꾼다');
  assert.equal(wantsRaw({ how: 'key', shiftKey: false }), false, 'Ctrl+C');
  assert.equal(wantsRaw({ how: 'key', shiftKey: true }), true, 'Ctrl+Shift+C');
  assert.equal(wantsRaw({ how: 'touch' }), false, '휴대폰 복사 막대');
  // B로 바꾸면 Shift를 누른 채 놓을 때만 원래 글
  assert.equal(wantsRaw({ how: 'select', shiftKey: true }, 'shift-release'), true);
  assert.equal(wantsRaw({ how: 'key', shiftKey: true }, 'shift-release'), false);
  const L = lines(CLAUDE);
  assert.deepEqual(copyPayload(L, { raw: true }), { text: copyText(L.map((l) => l.text).join('\r\n')), table: false });
  assert.deepEqual(copyPayload(L, {}), { text: CLAUDE_MD.join('\r\n'), table: true });
});

test('불변식: rangeLines 글은 rangeText와 같고, 칸은 화면 열 자리를 지킨다(P42·P125 복사 규칙 그대로)', () => {
  const doc = CLAUDE.split('\n').map(cellsOf);
  const lineAt = (i) => doc[i] || null;
  const cols = Math.max(...doc.map((d) => d.length));
  for (const [a, b] of [[{ line: 0, col: 0 }, { line: 9, col: cols }], [{ line: 3, col: 5 }, { line: 6, col: 20 }], [{ line: 9, col: 3 }, { line: 1, col: 7 }]]) {
    const ls = rangeLines(lineAt, a, b, cols);
    assert.equal(ls.map((l) => l.text).join('\r\n'), rangeText(lineAt, a, b, cols));
    for (const l of ls) assert.ok(l.cells.length <= cols);
  }
  // 첫 줄을 가운데에서 골라도 앞쪽 칸은 빈칸으로 남아 열 자리가 같다
  const ls = rangeLines(lineAt, { line: 1, col: 12 }, { line: 1, col: 20 }, cols);
  assert.equal(ls[0].cells.length, 20);
  assert.ok(ls[0].cells.slice(0, 12).every((c) => c === ' '));
  // P125: 빈칸만 고르면 클립보드를 덮지 않는다(바뀌지 않음)
  assert.equal(copyOnRelease({ hasSelection: true, text: '   \r\n  ' }), false);
  assert.equal(copyOnRelease({ hasSelection: true, text: '│ a │' }), true);
});
