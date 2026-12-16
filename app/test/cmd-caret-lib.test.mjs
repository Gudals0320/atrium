// 감사 PC 1: 커서를 옮긴 뒤 Tab을 누르면 한 명에게 쓰던 초안의 받는 이가 @all로 바뀌었다(lib/cmd-input.js caretOf·caretWordAt·completeAt).
// 실제 전체 전송 없이 글만 본다
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { caretOf, caretWordAt, completeAt } from '../src/renderer/lib/cmd-input.js';

test('완전한 @auditcc 바로 뒤에서 낡은 후보 @all로 확정하지 않는다', () => {
  const s = '@auditcc PC-ONE';
  assert.deepEqual(caretWordAt(s, 2), { start: 0, q: 'a' }); // 옛 커서 자리의 낱말(@a) → 후보 첫째가 all
  assert.deepEqual(caretWordAt(s, 8), { start: 0, q: 'auditcc' });
  assert.equal(completeAt(s, 8, 'all'), null); // 지금 낱말(auditcc)에 맞지 않는 후보는 넣지 않는다
  assert.deepEqual(completeAt(s, 8, 'auditcc'), { text: '@auditcc PC-ONE', caret: 9 }); // 뒤가 빈칸이면 빈칸을 더 넣지 않는다
});

test('후보 확정은 고른 범위를 바꾸고 옛 주소(P66)로도 맞춘다', () => {
  assert.deepEqual(completeAt('@au hi', 3, 'auditcc'), { text: '@auditcc hi', caret: 9 });
  assert.deepEqual(completeAt('@a', 2, 'auditcc'), { text: '@auditcc ', caret: 9 });
  assert.deepEqual(completeAt('@auXX rest', 3, 'auditcc', { end: 5 }), { text: '@auditcc rest', caret: 9 });
  assert.deepEqual(completeAt('@old', 4, 'newname', { addr: 'oldname' }), { text: '@newname ', caret: 9 });
  assert.equal(completeAt('hello', 5, 'all'), null);
});

test('↑/↓로 글이 바뀌면 커서는 그 글과 함께 기억한 자리(없으면 끝)로 본다', () => {
  const recalled = '@auditcc PC-HISTORY-268';
  assert.equal(caretOf({ text: 'abcd', pos: 4 }, recalled), recalled.length); // 옛 글의 커서(4)를 쓰지 않는다
  assert.equal(caretWordAt(recalled, caretOf({ text: 'abcd', pos: 4 }, recalled)), null); // 후보가 뜨지 않아 ↓가 쓰던 글로 돌아간다
  assert.equal(caretOf({ text: recalled, pos: 4 }, recalled), 4);
  assert.equal(caretOf(null, 'ab'), 2);
});

test('CommandBar.jsx가 기억한 커서와 확정 직전 확인을 쓴다', () => {
  const s = fs.readFileSync(new URL('../src/renderer/CommandBar.jsx', import.meta.url), 'utf8');
  assert.match(s, /caretWordAt\(text, caretOf\(sel, text\)\)/);
  assert.match(s, /completeAt\(el\.value, el\.selectionStart, name/);
  assert.match(s, /onSelect=\{/);
  assert.doesNotMatch(s, /const pos = el \? el\.selectionStart : text\.length;/);
});
