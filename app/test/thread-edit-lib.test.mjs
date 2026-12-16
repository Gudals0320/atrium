// 감사 PC 3: 같은 창에서 대기 글을 고쳐도 기록의 '수정 후 보내기'가 고치기 전 글을 불러왔다(lib/thread.js itemText·resendLine·resultLine)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { itemText, itemMixed, resendLine, resultLine, resultText } from '../src/renderer/lib/thread.js';

const one = { text: 'ORIGINAL-PC-808', targets: ['@auditcc'], results: [{ name: 'auditcc', text: 'REVISED-PC-909' }] };
const two = { text: 'ORIGINAL', targets: ['@a', '@b'], results: [{ name: 'a', text: 'REVISED' }, { name: 'b' }] };

test('한 명에게 보낸 줄을 고쳤으면 마지막 저장 글을 보이고 다시 쓴다', () => {
  assert.equal(itemText(one), 'REVISED-PC-909');
  assert.equal(resendLine(one), '@auditcc REVISED-PC-909');
  assert.equal(itemMixed(one), false);
});

test('여러 명 중 일부만 고쳤으면 줄은 원문, 고친 받는 이는 따로 고친 글로', () => {
  assert.equal(itemText(two), 'ORIGINAL');
  assert.equal(resendLine(two), '@a @b ORIGINAL');
  assert.equal(itemMixed(two), true);
  assert.equal(resultText(two, two.results[0]), 'REVISED');
  assert.equal(resultText(two, two.results[1]), 'ORIGINAL');
  assert.equal(resultLine(two, two.results[0]), '@a REVISED');
});

test('모두 같은 글로 고쳤으면 그 글, 고친 것이 없으면 원문(옛 줄)', () => {
  assert.equal(itemText({ text: 'O', results: [{ name: 'a', text: 'N' }, { name: 'b', text: 'N' }] }), 'N');
  assert.equal(resendLine({ text: 'O', targets: ['@all'], results: [{ name: 'a' }, { name: 'b' }] }), '@all O');
  assert.equal(resendLine({ text: 'O', targets: ['@a'], results: [] }), '@a O');
});

test('Thread.jsx가 고친 글을 보이고 그 받는 이에게만 수정 후 보내기를 둔다', () => {
  const s = fs.readFileSync(new URL('../src/renderer/Thread.jsx', import.meta.url), 'utf8');
  assert.match(s, /const text = itemText\(it\)/);
  assert.match(s, /data-action="thread-edit-one"/);
  assert.doesNotMatch(s, /\{it\.text\}<\/div>/);
});
