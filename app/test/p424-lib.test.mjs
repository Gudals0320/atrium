// P424 단위 시험: 터미널 글 속 경로 링크가 안 되던 경우(lib/paths.js).
// - 사람 원문(2026-12-02 이슈 노트)의 글 그대로: 괄호 안 따옴표 없는 빈칸 경로, 앞줄에서 말한 폴더에 기댄 상대 경로·맨 파일 이름, 보통 상대 경로
// - 진짜 줄바꿈으로 나뉜 경로(Claude Code는 줄을 끊어 감싼다), 맥락 폴더의 범위(답 머리·입력 줄에서 멈춤), 두 단계(폴더 안의 폴더)
// - 불변식: 없는 경로에는 링크가 없다, 세션 폴더가 맥락 폴더보다 먼저 이긴다, 겹치면 긴 경로 하나만, 이어 붙이지 않은 후보는 P393 그대로
import test from 'node:test';
import assert from 'node:assert/strict';
import { findPaths, breakJoins, linePathHits, contextDirs } from '../src/renderer/lib/paths.js';

// 가짜 터미널: 글 줄들 → 논리 줄(한 줄 = 한 논리 줄, 넓은 글자는 두 칸)
const wide = (ch) => /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\uff00-\uff60]/.test(ch);
function screen(text) {
  const rows = text.split('\n');
  const lines = rows.map((s, i) => {
    const cells = [];
    let x = 1;
    for (const ch of s) { cells.push({ ch, x, y: i + 1 }); x += wide(ch) ? 2 : 1; }
    return { cells, top: i + 1, bottom: i + 1 };
  });
  return { lineAt: (n) => lines[n - 1] || null, rows };
}
// 가짜 파일 목록(창 main이 보는 것): 절대 경로 → 'dir'|'file'. 물은 경로를 기록한다
function fakeFs(entries) {
  const map = new Map(Object.entries(entries));
  const asked = [];
  return { asked, stat: async (list) => { asked.push(...list); return (p) => map.get(p) || null; } };
}
const B = 'C:\\proj';
const D = B + '\\실습자료\\2차 실습';
const FS = {
  [B]: 'dir', [B + '\\docs']: 'dir', [B + '\\docs\\ARCH.md']: 'file', [B + '\\실습자료']: 'dir', [D]: 'dir',
  [D + '\\2차_실습_결과보고서.pptx']: 'file', [D + '\\2차_실습_결과보고서.pdf']: 'file', [D + '\\fig']: 'dir', [D + '\\code']: 'dir',
  [D + '\\code\\figs.py']: 'file', [D + '\\code\\build_report.py']: 'file',
};
async function linksOf(text, fsEntries = FS, bases = [B]) {
  const sc = screen(text), f = fakeFs(fsEntries);
  const out = [];
  for (let y = 1; y <= sc.rows.length; y++) {
    const hits = await linePathHits({ y, line: sc.lineAt(y), lineAt: sc.lineAt, bases, stat: f.stat });
    out.push(hits.map((h) => h.abs).sort());
  }
  return { out, asked: f.asked, sc };
}

// 사람 원문 글 그대로(앞 두 칸 들여쓰기는 Claude Code 답 본문)
const HUMAN = [
  '  파일 (실습자료/2차 실습/)',
  '  - 2차_실습_결과보고서.pptx, 2차_실습_결과보고서.pdf: 원래 실습지 양식에 답을 채운 것입니다.',
  '  - fig/: 그래프 5종과 측정 화면 사진을 잘라 돌린 것입니다.',
  '  - code/figs.py, code/build_report.py: 다시 돌리면 그림과 보고서가 새로 만들어집니다.',
  '  - 녹취 정리본과 사진 23장도 이 폴더에 복사했고, docs/ARCH.md 폴더 표에 한 줄 추가했습니다. 커밋은 하지 않았습니다.',
].join('\n');

test('사람 원문 예: 괄호 속 빈칸 경로, 앞줄 폴더에 기댄 이름·상대 경로, 보통 상대 경로가 모두 링크', async () => {
  const { out } = await linksOf(HUMAN);
  assert.deepEqual(out, [
    [D],
    [D + '\\2차_실습_결과보고서.pptx', D + '\\2차_실습_결과보고서.pdf'],
    [D + '\\fig'],
    [D + '\\code\\build_report.py', D + '\\code\\figs.py'],
    [B + '\\docs\\ARCH.md'],
  ].map((l) => l.slice().sort()));
});

test('링크 범위: 괄호 안 경로만(괄호 빼고), 줄 끝 쌍점·쉼표 빼고', async () => {
  const sc = screen(HUMAN), f = fakeFs(FS);
  const [h1] = await linePathHits({ y: 1, line: sc.lineAt(1), lineAt: sc.lineAt, bases: [B], stat: f.stat });
  const L1 = sc.lineAt(1).cells;
  const col = (i) => L1[i].x;
  const open = HUMAN.split('\n')[0].indexOf('(');
  assert.deepEqual(h1.tr.range, { start: { x: col(open + 1), y: 1 }, end: { x: col(open + '실습자료/2차 실습/'.length), y: 1 } });
  const [h3] = await linePathHits({ y: 3, line: sc.lineAt(3), lineAt: sc.lineAt, bases: [B], stat: f.stat });
  assert.equal(h3.tr.path, 'fig/');
});

test('불변식: 없는 경로에는 링크가 없다(맥락 폴더가 있어도, 빈칸으로 이어도)', async () => {
  const text = HUMAN + '\n  - 없는/폴더 이름/ 과 missing.txt, code/none.py 그리고 실습자료/2차 실습/none.md';
  const { out } = await linksOf(text);
  assert.deepEqual(out[5], []);
  // 맥락 폴더(앞줄)가 없으면 이름만으로는 링크가 안 된다(세션 폴더에 없으니)
  const lone = await linksOf(HUMAN.split('\n').slice(1).join('\n'));
  assert.deepEqual(lone.out.map((l) => l.length), [0, 0, 0, 1]);
  // 파일 목록이 비면 아무것도 없다
  assert.deepEqual((await linksOf(HUMAN, {})).out, [[], [], [], [], []]);
});

test('세션 폴더가 맥락 폴더보다 먼저 이긴다', async () => {
  const { out } = await linksOf(HUMAN, { ...FS, [B + '\\fig']: 'dir' });
  assert.deepEqual(out[2], [B + '\\fig']);
});

test('맥락 폴더의 범위: 입력 줄·가로줄을 넘지 않고, 답 머리 줄은 넣고 멈춘다', async () => {
  const pre = ['  파일 (실습자료/2차 실습/)'];
  const ask = '> fig/ 는 어디?';
  // 입력 줄 위의 폴더는 쓰지 않는다
  assert.deepEqual((await linksOf([...pre, ask, '  - fig/: 그림'].join('\n'))).out[2], []);
  assert.deepEqual((await linksOf([...pre, '─'.repeat(20), '  - fig/: 그림'].join('\n'))).out[2], []);
  // 답 머리(●) 줄 자체의 폴더는 쓰고, 그 위로는 가지 않는다
  assert.deepEqual((await linksOf(['● 파일 (실습자료/2차 실습/)', '  - fig/: 그림'].join('\n'))).out[1], [D + '\\fig']);
  assert.deepEqual((await linksOf([...pre, '● 정리했습니다.', '  - fig/: 그림'].join('\n'))).out[2], []);
  // 40줄 넘게 위의 폴더는 쓰지 않는다
  const far = [...pre, ...Array.from({ length: 41 }, (_, i) => '  줄 ' + i), '  - fig/: 그림'].join('\n');
  assert.deepEqual((await linksOf(far)).out.at(-1), []);
});

test('두 단계: 앞에서 말한 폴더 안의 폴더에 기댄 이름', async () => {
  const text = ['  파일 (실습자료/2차 실습/)', '  - code/', '    - figs.py, build_report.py'].join('\n');
  const { out } = await linksOf(text);
  assert.deepEqual(out[2], [D + '\\code\\build_report.py', D + '\\code\\figs.py']);
  const sc = screen(text), f = fakeFs(FS);
  assert.deepEqual(await contextDirs({ line: sc.lineAt(3), lineAt: sc.lineAt, bases: [B], stat: f.stat }), [D + '\\code', D]);
});

test('진짜 줄바꿈으로 나뉜 경로: 빈칸에서 끊긴 것, 긴 조각이 끊긴 것. 두 줄 다 같은 곳', async () => {
  const a = await linksOf(['  파일 (실습자료/2차', '  실습/) 에 넣었습니다.'].join('\n'));
  assert.deepEqual(a.out, [[D], [D]]);
  const b = await linksOf(['  만든 것: C:\\proj\\실습자료\\2차 실습\\code\\bui', '    ld_report.py 입니다'].join('\n'));
  assert.deepEqual(b.out, [[D + '\\code\\build_report.py'], [D + '\\code\\build_report.py']]);
  // 아랫줄 머리가 목록 표시나 새 경로면 잇지 않는다
  assert.deepEqual(breakJoins(screen('a/b').lineAt(1).cells, screen('  - c').lineAt(1).cells), []);
  assert.deepEqual(breakJoins(screen('a/b').lineAt(1).cells, screen('  ./c').lineAt(1).cells), []);
  assert.deepEqual(breakJoins(screen('a/b,').lineAt(1).cells, screen('  c').lineAt(1).cells), []);
  assert.deepEqual(breakJoins(screen('끝났습니다').lineAt(1).cells, screen('  c/d').lineAt(1).cells), []);
  const j = breakJoins(screen('x a/b').lineAt(1).cells, screen('  c.txt.').lineAt(1).cells);
  assert.deepEqual(j.map((t) => t.path), ['a/bc.txt', 'a/b c.txt']);
  assert.deepEqual(j[0].up, { start: { x: 3, y: 1 }, end: { x: 5, y: 1 } });
  assert.deepEqual(j[0].down, { start: { x: 3, y: 1 }, end: { x: 7, y: 1 } });
});

test('빈칸을 끼고 이은 후보: 빗금 든 첫 조각에서만, 확장자·쉼표·새 경로 머리에서 멈춘다', () => {
  const all = (s) => findPaths(s).map((c) => c.tries.map((t) => t.path));
  assert.deepEqual(all('파일 (실습자료/2차 실습/)'), [['실습자료/2차 실습/', '실습자료/2차', '실습자료/2'], ['실습/']]);
  assert.deepEqual(all('C:\\Program Files\\My App\\x.txt end')[0], ['C:\\Program Files\\My App\\x.txt end', 'C:\\Program Files\\My App\\x.txt', 'C:\\Program Files\\My', 'C:\\Program']);
  assert.deepEqual(all('docs/ARCH.md 폴더 표'), [['docs/ARCH.md']]); // 확장자로 끝나면 잇지 않는다
  assert.deepEqual(all('a/b, c/d'), [['a/b'], ['c/d']]); // 쉼표
  assert.deepEqual(all('a/b ./c'), [['a/b'], ['./c']]); // 새 경로 머리
  assert.deepEqual(all('a/b (12,3)'), [['a/b']]); // 꼬리뿐인 조각
  assert.deepEqual(all('say hello world'), []); // 빗금 없는 첫 조각은 잇지 않는다
  assert.ok(findPaths('a/b c').every((c) => c.tries.filter((t) => /\s/.test(t.path)).every((t) => t.joined)));
});

test('겹치면 긴 경로 하나만, 물을 경로 수는 상한 안', async () => {
  // "실습자료/2차"도 있고 "실습자료/2차 실습/"도 있으면 긴 것 하나
  const { out, asked } = await linksOf('  파일 (실습자료/2차 실습/)', { ...FS, [B + '\\실습자료\\2차']: 'dir', [B + '\\실습']: 'dir' });
  assert.deepEqual(out, [[D]]);
  assert.ok(asked.length <= 48 * 3 + 64 * 2);
  const long = await linksOf('  ' + Array.from({ length: 60 }, (_, i) => 'd' + i + '/x' + i).join(' '));
  assert.ok(new Set(long.asked).size <= 48 + 64 * 2 + 48, long.asked.length);
});

test('불변식(lead): 세션 폴더에서 찾은 것은 맥락 폴더가 바꾸지 않는다(폴더·파일·빈칸 이은 것 모두)', async () => {
  const both = { ...FS, [B + '\\fig']: 'dir', [B + '\\2차_실습_결과보고서.pdf']: 'file', [B + '\\code']: 'dir', [B + '\\code\\figs.py']: 'file' };
  const { out } = await linksOf(HUMAN, both);
  assert.deepEqual(out[1], [B + '\\2차_실습_결과보고서.pdf', D + '\\2차_실습_결과보고서.pptx']);
  assert.deepEqual(out[2], [B + '\\fig']);
  assert.deepEqual(out[3], [B + '\\code\\figs.py', D + '\\code\\build_report.py']);
  // 세션 폴더 여럿이면 그 차례(지금 폴더 → 작업 폴더 → git 뿌리)가 맥락보다 먼저
  const two = await linksOf(HUMAN, { ...FS, ['C:\\other\\fig']: 'dir' }, ['C:\\other', B]);
  assert.deepEqual(two.out[2], ['C:\\other\\fig']);
});

test('불변식(lead): 빈칸·줄바꿈을 사이에 둔 서로 다른 두 낱말은 이은 경로가 정확히 있을 때만 한 링크', async () => {
  const fsx = { [B]: 'dir', [B + '\\src']: 'dir', [B + '\\b.txt']: 'file', [B + '\\a']: 'dir', [B + '\\a\\b']: 'dir', [B + '\\c.txt']: 'file' };
  // 빈칸: 따로따로
  const sp = screen('  src/ b.txt 끝'), f1 = fakeFs(fsx);
  const h1 = await linePathHits({ y: 1, line: sp.lineAt(1), lineAt: sp.lineAt, bases: [B], stat: f1.stat });
  assert.deepEqual(h1.map((h) => h.abs).sort(), [B + '\\b.txt', B + '\\src']);
  assert.ok(h1.every((h) => !/\s/.test(h.tr.path)));
  // 이은 경로가 정확히 있으면 그것 하나(긴 것이 이김)
  const f2 = fakeFs({ ...fsx, [B + '\\src\\ b.txt']: 'file' });
  const h2 = await linePathHits({ y: 1, line: sp.lineAt(1), lineAt: sp.lineAt, bases: [B], stat: f2.stat });
  assert.deepEqual(h2.map((h) => h.abs), [B + '\\src\\ b.txt']);
  // 줄바꿈: 따로따로
  const wr = screen(['  a/b', '  c.txt 입니다'].join('\n'));
  const out = [];
  for (const y of [1, 2]) out.push((await linePathHits({ y, line: wr.lineAt(y), lineAt: wr.lineAt, bases: [B], stat: fakeFs(fsx).stat })).map((h) => h.abs));
  assert.deepEqual(out, [[B + '\\a\\b'], [B + '\\c.txt']]);
  // 줄바꿈으로 이은 것이 정확히 있으면 두 줄 다 그것
  const out2 = [];
  for (const y of [1, 2]) out2.push((await linePathHits({ y, line: wr.lineAt(y), lineAt: wr.lineAt, bases: [B], stat: fakeFs({ ...fsx, [B + '\\a\\bc.txt']: 'file' }).stat })).map((h) => h.abs));
  assert.deepEqual(out2, [[B + '\\a\\bc.txt'], [B + '\\a\\bc.txt']]);
  // 낱말 둘이 각각 경로가 아니면 이어도 없다
  const plain = screen('  hello world/ foo bar');
  assert.deepEqual(await linePathHits({ y: 1, line: plain.lineAt(1), lineAt: plain.lineAt, bases: [B], stat: fakeFs(fsx).stat }), []);
});

test('Windows 꼴 예: 드라이브·역빗금·빈칸', async () => {
  const text = ['  결과: C:\\proj\\실습자료\\2차 실습\\code\\figs.py 와 C:/proj/실습자료/2차 실습/fig/ 를 보세요', '  - 2차_실습_결과보고서.pdf'].join('\n');
  const { out } = await linksOf(text);
  assert.deepEqual(out[0], [D + '\\code\\figs.py', D + '\\fig']);
  assert.deepEqual(out[1], []); // 절대 경로는 맥락 폴더가 아니다(상대 경로로 말한 폴더만)
});
