// P6c 창 쪽 순수 규칙의 단위 시험: 마크다운 읽기(출력 보기, 메모), 할 일 상자 바꾸기, 놓은 자리의 워크스페이스
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMarkdown, inline, toggleTask, plainText } from '../src/renderer/lib/markdown.js';
import { wsAt } from '../src/renderer/lib/items.js';

test('I1·I3: 마크다운 블록 — 제목, 문단, 코드 블록, 인용, 목록과 할 일, 표, 가로줄', () => {
  const md = '# 결과\n\n첫 줄\n둘째 줄\n\n```js\nconst a = 1;\n- 목록 아님\n```\n\n> 인용\n\n- 하나\n- [x] 끝낸 일\n  - 하위\n1. 첫째\n2. 둘째\n\n| 이름 | 값 |\n|---|--:|\n| a | 1 |\n\n---';
  const b = parseMarkdown(md);
  assert.deepEqual(b.map((x) => x.t), ['h', 'p', 'code', 'quote', 'ul', 'ol', 'table', 'hr']);
  assert.equal(b[0].level, 1);
  assert.equal(plainText(b[1].c), '첫 줄\n둘째 줄');
  assert.deepEqual([b[2].lang, b[2].text], ['js', 'const a = 1;\n- 목록 아님'], '코드 블록 안은 그대로');
  assert.equal(b[4].items[1].checked, true);
  assert.equal(b[4].items[1].sub[0].t, 'ul', '들여 쓴 하위 목록');
  assert.equal(b[5].start, 1);
  assert.deepEqual(b[6].align, [null, 'right']);
  assert.equal(plainText(b[6].rows[0][1]), '1');
  // 닫지 않은 코드 블록은 끝까지
  assert.equal(parseMarkdown('```\nx\ny').at(0).text, 'x\ny');
});

test('I1·I3: 줄 안 꾸밈 — 코드, 굵게, 기울임, 지움, 링크. 낱말 안의 _와 HTML은 글자 그대로', () => {
  const n = inline('a `b*c*` **굵게** *기울임* ~~지움~~ [링크](https://x.y/z) snake_case_name <b>html</b>');
  const kinds = n.filter((x) => typeof x !== 'string').map((x) => x.t);
  assert.deepEqual(kinds, ['code', 'b', 'i', 's', 'a']);
  assert.equal(n.find((x) => x.t === 'code').text, 'b*c*');
  assert.equal(n.find((x) => x.t === 'a').href, 'https://x.y/z');
  assert.ok(plainText(n).includes('snake_case_name'));
  assert.ok(plainText(n).includes('<b>html</b>'));
});

test('I3: 할 일 상자 n번째 바꾸기(코드 블록 안은 세지 않는다)', () => {
  const src = '- [ ] a\n```\n- [ ] 코드\n```\n> - [ ] 인용 안\n1. [x] b';
  assert.equal(toggleTask(src, 0, true), src.replace('- [ ] a', '- [x] a'));
  assert.equal(toggleTask(src, 1, true), src.replace('> - [ ] 인용 안', '> - [x] 인용 안'));
  assert.equal(toggleTask(src, 2, false), src.replace('1. [x] b', '1. [ ] b'));
  assert.equal(toggleTask(src, 9, true), src, '없는 차례는 그대로');
});

test('I3·I4: 놓은 메모·칸반의 소속 — 가운데가 든 영역, 없으면 null', () => {
  const regs = new Map([['a', { x: 0, y: 0, w: 1000, h: 800 }], ['b', { x: 2000, y: 0, w: 500, h: 500 }]]);
  assert.equal(wsAt({ x: 700, y: 600, w: 360, h: 240 }, regs), 'a', '가운데(880, 720)가 a 안이면 노드가 조금 삐져나가도 a');
  assert.equal(wsAt({ x: 900, y: 700, w: 360, h: 240 }, regs), 'a', '가운데는 밖이어도 영역에 걸치면 그 영역');
  assert.equal(wsAt({ x: 1010, y: 700, w: 360, h: 240 }, regs), null, '떨어져 있으면(margin 0) 소속 없음');
  assert.equal(wsAt({ x: 2100, y: 100, w: 100, h: 100 }, regs), 'b');
  assert.equal(wsAt({ x: 1300, y: 100, w: 100, h: 100 }, regs), null);
  // 영역 바로 옆(margin 안)이면 가까운 영역
  assert.equal(wsAt({ x: 1080, y: 100, w: 360, h: 240 }, regs, 120), 'a', '오른쪽 80 떨어짐');
  assert.equal(wsAt({ x: 1200, y: 100, w: 360, h: 240 }, regs, 120), null, '200 떨어짐');
  assert.equal(wsAt({ x: 1500, y: 100, w: 360, h: 240 }, regs, 120), null, 'b까지 140: margin 밖');
  assert.equal(wsAt({ x: 1560, y: 100, w: 360, h: 240 }, regs, 120), 'b', 'b까지 80');
});

test('표: 구분 줄의 줄표는 하나여도 된다(|:-:|). 글 다음의 줄표 한 줄은 표가 아니다', () => {
  const t = parseMarkdown('앞 글\n| 파일 | Windows PC | Linux PC |\n|---|:-:|:-:|\n| a.db | O | **X** |\n\n뒤 글');
  assert.deepEqual(t.map((x) => x.t), ['p', 'table', 'p']);
  assert.deepEqual(t[1].align, [null, 'center', 'center']);
  assert.equal(t[1].rows.length, 1);
  assert.equal(parseMarkdown('| a | b |\n|-|-:|\n| 1 | 2 |')[0].t, 'table');
  assert.notEqual(parseMarkdown('a | b\n-')[0].t, 'table');
  assert.notEqual(parseMarkdown('a | b | c\n|-|-|\n1 | 2 | 3')[0].t, 'table');
});
