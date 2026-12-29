// P155 단위 시험: 명령줄 태그 칩 한 번에 지우기(Backspace·Delete, 글 사이 칩, 여러 줄, 한글 조합 중은 기본 동작)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mentionTokens, tagDeleteRange } from '../src/renderer/lib/cmd-input.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const src = (f) => fs.readFileSync(path.join(HERE, '..', 'src', 'renderer', f), 'utf8');
const SESS = [{ name: 'alpha', kind: 'claude' }, { name: 'beta', kind: 'codex' }, { name: 'sh1', kind: 'shell' }];

// 지운 뒤의 글
function del(text, caret, key, end = caret) {
  const r = tagDeleteRange(text, caret, end, key, mentionTokens(text, SESS));
  return r ? text.slice(0, r.start) + text.slice(r.end) : null;
}

test('Backspace: 칩 바로 뒤면 칩과 뒤 빈칸 하나를 통째로 지운다', () => {
  assert.equal(del('@alpha', 6, 'Backspace'), '');
  assert.equal(del('@alpha hello', 6, 'Backspace'), 'hello');
  assert.equal(del('@alpha @beta hello', 12, 'Backspace'), '@alpha hello');
  // 저절로 넣은 태그는 "@alpha " 뒤에 커서가 남는다. 거기서 Backspace 한 번에 태그가 사라진다
  assert.equal(del('@alpha ', 7, 'Backspace'), '');
  assert.equal(del('@alpha @beta ', 13, 'Backspace'), '@alpha ');
  assert.equal(del('@all hi', 5, 'Backspace'), 'hi');
});

test('Delete: 칩 바로 앞이면 칩을 통째로 지운다', () => {
  assert.equal(del('@alpha hello', 0, 'Delete'), 'hello');
  assert.equal(del('@alpha @beta hello', 7, 'Delete'), '@alpha hello');
  assert.equal(del('@alpha @beta', 7, 'Delete'), '@alpha ');
});

test('칩이 아닌 자리·글자는 기본 동작(null)', () => {
  assert.equal(del('@alpha hello', 12, 'Backspace'), null); // 글 끝
  assert.equal(del('@alpha hello', 3, 'Backspace'), null); // 칩 안
  assert.equal(del('@alpha hello', 6, 'Delete'), null); // 칩 뒤의 Delete
  assert.equal(del('@alpha  hello', 8, 'Backspace'), null); // 빈칸 둘 뒤
  assert.equal(del('@alpha hello', 6, 'Enter'), null);
  assert.equal(del('@alpha hello', 0, 'Backspace', 6), null); // 고른 글이 있으면 기본 동작
  assert.equal(del('hello', 5, 'Backspace'), null);
});

test('판에 없는 이름(치는 중인 @al, 오타)은 한 글자씩', () => {
  assert.equal(del('@al', 3, 'Backspace'), null);
  assert.equal(del('@alpah hi', 6, 'Backspace'), null);
  assert.equal(del('@alpha @zz hi', 10, 'Backspace'), null);
  assert.equal(del('@alpha @zz hi', 6, 'Backspace'), '@zz hi');
});

test('글 사이 칩(판에 있는 이름)도 지우고, 메일 주소의 @는 칩이 아니다', () => {
  assert.equal(del('@beta ask @alpha now', 16, 'Backspace'), '@beta ask now');
  assert.equal(del('@beta ask @alpha now', 10, 'Delete'), '@beta ask now');
  assert.equal(del('@beta mail me@alpha', 19, 'Backspace'), null);
  assert.equal(del('@beta mail @nobody', 18, 'Backspace'), null); // 글 중간의 없는 이름은 칩이 아니다
});

test('여러 줄: 줄바꿈은 함께 지우지 않는다', () => {
  assert.equal(del('@alpha\nhello', 6, 'Backspace'), '\nhello');
  assert.equal(del('first\n@alpha hi', 12, 'Backspace'), 'first\nhi');
  assert.equal(del('@beta line1\n@alpha', 18, 'Backspace'), '@beta line1\n');
  assert.equal(del('@alpha\nhello', 7, 'Backspace'), null); // 줄 첫머리(줄바꿈 뒤)는 기본 동작
});

test('명령줄: 한글 조합 중·Ctrl/Alt 조합은 칩 지우기를 하지 않고, 되돌리기에 남게 execCommand로 지운다', () => {
  const s = src('CommandBar.jsx');
  const i = s.indexOf('tagDeleteRange(el.value');
  assert.ok(i > 0);
  assert.match(s, /if \(e\.nativeEvent\.isComposing\) return;/);
  const block = s.slice(s.lastIndexOf("(e.key === 'Backspace'", i), i + 400);
  assert.match(block, /e\.keyCode !== 229/);
  assert.match(block, /!e\.ctrlKey && !e\.altKey && !e\.metaKey/);
  assert.match(block, /execCommand\('delete'\)/);
});
