// 읽기 화면 LaTeX 수식 파싱·렌더링 단위 시험(lib/math.js, lib/markdown.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseLatex } from '../src/renderer/lib/math.js';
import { parseMarkdown, inline, toggleTask, boldHead, plainText } from '../src/renderer/lib/markdown.js';

const flat = (node) => (!node ? '' : node.text != null ? node.text : (node.children || []).map(flat).join(''));
const tags = (node) => (!node ? [] : [node.tag, ...(node.children || []).flatMap(tags)]);

test('parseLatex: 그리스 문자·연산자·관계·화살표', () => {
  const m = parseLatex('\\Delta + \\alpha \\le \\beta \\to \\infty');
  assert.equal(m.tag, 'math');
  assert.equal(m.attrs.display, 'inline');
  assert.equal(flat(m), 'Δ+α≤β→∞');
  assert.equal(flat(parseLatex('a \\times b \\cdot c \\neq d \\approx e \\ge 0')), 'a×b·c≠d≈e≥0');
});

test('parseLatex: 첨자·분수·제곱근·큰 연산자', () => {
  const sup = parseLatex('x^2 + x_i + a_{i+1}^{n-1}');
  assert.ok(tags(sup).includes('msup'));
  assert.ok(tags(sup).includes('msub'));
  assert.ok(tags(sup).includes('msubsup'));

  const frac = parseLatex('\\frac{a+b}{c}');
  assert.ok(tags(frac).includes('mfrac'));
  assert.equal(flat(frac), 'a+bc');

  const rt = parseLatex('\\sqrt{x} + \\sqrt[3]{y}');
  assert.ok(tags(rt).includes('msqrt'));
  assert.ok(tags(rt).includes('mroot'));

  const sumBlock = parseLatex('\\sum_{i=1}^{n} i', true);
  assert.equal(sumBlock.attrs.display, 'block');
  assert.ok(tags(sumBlock).includes('munderover'));
  assert.equal(flat(sumBlock), '∑i=1ni');

  const sumInline = parseLatex('\\sum_{i=1}^{n} i', false);
  assert.ok(tags(sumInline).includes('msubsup'));

  const sumLimits = parseLatex('\\sum\\limits_{i=1}^{n} i', false);
  assert.ok(tags(sumLimits).includes('munderover'));

  const intNode = parseLatex('\\int_0^1 f(x)\\,dx', true);
  assert.ok(tags(intNode).includes('msubsup'));
  assert.ok(flat(intNode).includes('∫'));
});

test('parseLatex: text·mathbf·mathcal·mathbb·행렬·잘못된 입력 안전성', () => {
  const tx = parseLatex('\\text{if } x > 0');
  assert.ok(tags(tx).includes('mtext'));
  assert.ok(flat(tx).includes('if '));

  const bf = parseLatex('\\mathbf{v} \\in \\mathbb{R}^n, \\mathcal{L}');
  assert.ok(flat(bf).includes('ℝ'));
  assert.ok(flat(bf).includes('ℒ'));

  const mat = parseLatex('\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}', true);
  assert.ok(tags(mat).includes('mtable'));
  assert.equal(flat(mat), '(abcd)');

  // 닫히지 않은 괄호·알 수 없는 명령에서도 예외를 던지지 않는다
  assert.doesNotThrow(() => parseLatex('\\frac{1}{'));
  assert.doesNotThrow(() => parseLatex('\\unknowncmd{x}'));
  assert.ok(flat(parseLatex('\\unknowncmd')).includes('\\unknowncmd'));
});

test('markdown: 인라인 수식($...$)과 블록 수식($$...$$) 파싱', () => {
  const inl = inline('변화량 $\\Delta x = x_2 - x_1$ 이다');
  assert.deepEqual(inl, ['변화량 ', { t: 'math', text: '\\Delta x = x_2 - x_1', display: false }, ' 이다']);

  // 수식 안의 _와 *는 기울임·굵게로 망가지지 않는다
  const sub = inline('$a_1 + a_2 * b_3$');
  assert.deepEqual(sub, [{ t: 'math', text: 'a_1 + a_2 * b_3', display: false }]);

  // 한 줄 블록 수식과 여러 줄 블록 수식
  const blocks = parseMarkdown('앞 문단\n\n$$E = mc^2$$\n\n$$\n\\sum_{i=1}^n i\n$$\n\n뒤 문단');
  assert.deepEqual(blocks.map((b) => b.t), ['p', 'math', 'math', 'p']);
  assert.equal(blocks[1].text, 'E = mc^2');
  assert.equal(blocks[1].display, true);
  assert.equal(blocks[2].text, '\\sum_{i=1}^n i');

  // plainText는 수식 원문을 돌려준다
  assert.equal(plainText(inl), '변화량 \n\\Delta x = x_2 - x_1\n 이다');
});

test('markdown 경계 조건: 코드 블록·인라인 코드·일반 달러 금액·이스케이프는 수식으로 오인하지 않는다', () => {
  // 코드 블록 안의 $$와 $
  const code = parseMarkdown('```\n$$\\Delta$$\n$x$\n```');
  assert.equal(code.length, 1);
  assert.equal(code[0].t, 'code');
  assert.match(code[0].text, /\$\$\\Delta\$\$/);

  // 인라인 코드 안의 $...$
  const ic = inline('`$\\Delta$` 와 `$HOME`');
  assert.deepEqual(ic, [{ t: 'code', text: '$\\Delta$' }, ' 와 ', { t: 'code', text: '$HOME' }]);

  // 일반 달러 금액($5, $10~20, $100 and $200, $5-$10, $10, $20)
  for (const s of ['가격은 $5 입니다', '비용 $10~20 정도', 'between $100 and $200 total', 'range $5-$10', '$10, $20', '$ 5 + 5 $']) {
    const out = inline(s);
    assert.ok(!out.some((n) => typeof n === 'object' && n.t === 'math'), `금액을 수식으로 오인함: ${s}`);
  }

  // 이스케이프 \$
  const esc = inline('\\$x\\$');
  assert.deepEqual(esc, ['$x$']);

  // 닫히지 않은 블록 $$는 문단으로 둔다
  const unclosed = parseMarkdown('$$\nx + y');
  assert.equal(unclosed[0].t, 'p');

  // toggleTask는 $$ 블록 안의 체크박스를 건드리지 않는다
  const src = '$$\n- [ ] not a task\n$$\n\n- [ ] real task';
  assert.equal(toggleTask(src, 0, true), '$$\n- [ ] not a task\n$$\n\n- [x] real task');

  // boldHead는 수식 블록 앞의 문장형 굵은 줄도 제목으로 본다
  const bh = boldHead({ t: 'p', c: [{ t: 'b', c: ['공식은 아래와 같습니다.'] }] }, true, { t: 'math', text: 'x=1', display: true });
  assert.ok(bh);
});

test('parseLatex: MAX_DEPTH 초과 중첩 입력에서도 스택 오버플로우 없이 깊이를 제한한다', () => {
  const treeDepth = (node) => (!node || !node.children || !node.children.length ? 1 : 1 + Math.max(...node.children.map(treeDepth)));

  // 깊은 중괄호·분수·제곱근 중첩에서 예외 없이 유한 깊이로 마무리된다
  const deepBraces = '{'.repeat(200) + 'x' + '}'.repeat(200);
  const deepFrac = '\\frac{1}{'.repeat(120) + 'x' + '}'.repeat(120);
  const deepSqrt = '\\sqrt{'.repeat(120) + 'x' + '}'.repeat(120);
  for (const src of [deepBraces, deepFrac, deepSqrt]) {
    let m;
    assert.doesNotThrow(() => { m = parseLatex(src); });
    assert.equal(m.tag, 'math');
    assert.ok(treeDepth(m) <= 80, `트리 깊이가 제한을 넘김: ${treeDepth(m)}`);
    assert.ok(tags(m).includes('mtext'), '깊이 제한 이후 토큰은 mtext로 안전하게 떨어뜨린다');
  }

  // 일반 중첩 분수는 정상적으로 mfrac 3단계를 만든다
  const normal = parseLatex('\\frac{1}{1+\\frac{1}{1+\\frac{1}{x}}}');
  assert.equal(tags(normal).filter((t) => t === 'mfrac').length, 3);
});
