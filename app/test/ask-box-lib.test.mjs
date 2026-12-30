// "내 대화"의 질문 상자(lib/ask-box.js, TalkAsk.jsx): 접은 질문 기억, 직접 쓰는 칸을 둘 질문, 보내는 꼴이 판의 답하기와 맞는가
import test from 'node:test';
import assert from 'node:assert/strict';
import { cardKey, askKey, readFolds, putFold, FOLDS_MAX, canType, typedAnswer } from '../src/renderer/lib/ask-box.js';
import { askNow } from '../src/renderer/lib/mobile.js';
import { planAnswer, sameAsk } from '../../backend/src/answer.mjs';
import { askOf } from '../../backend/src/phone.mjs';

const ASK = { kind: 'question', toolUseId: 'tu1', since: 5, questions: [{ question: '색?', multiSelect: false, options: ['빨강', '파랑'] }] };
const S = { sessionId: 's', kind: 'claude', state: 'waiting' };
test('열쇠: 질문마다 다르고 카드와 섞이지 않는다', () => {
  assert.notEqual(cardKey({ id: 1 }), cardKey({ id: 2 })); assert.notEqual(askKey('s', ASK), askKey('s', { ...ASK, toolUseId: 'tu2' }));
  assert.notEqual(askKey('s', { since: 5 }), askKey('s', { since: 6 }), '도구 번호가 없는 권한 질문은 때로'); assert.notEqual(askKey('s', { since: 5 }), askKey('z', { since: 5 }));
});
test('접힘: 켜고 끄고, 틀린 값은 버리고, 오래된 것부터 버린다', () => {
  let f = putFold({}, 'a', true, 10); assert.deepEqual(f, { a: 10 }); assert.deepEqual(putFold(f, 'a', false), {});
  assert.deepEqual(readFolds(JSON.stringify(f)), f); for (const x of [null, 'x', '[]', '{"a":"b"}', '3']) assert.deepEqual(readFolds(x), {});
  for (let i = 0; i < FOLDS_MAX + 5; i++) f = putFold(f, 'k' + i, true, 100 + i); assert.equal(Object.keys(f).length, FOLDS_MAX); assert.ok(!f.a && !f.k0 && f['k' + (FOLDS_MAX + 4)]);
});
test('직접 쓰는 칸: 하나 고르는 질문 하나일 때만', () => {
  assert.ok(canType(S, ASK)); assert.ok(canType({ ...S, kind: undefined }, ASK), '종류가 없으면 Claude Code');
  const q = (x) => ({ ...ASK, questions: x }), one = ASK.questions[0];
  for (const [why, s, a] of [['여러 개 고르기', S, q([{ ...one, multiSelect: true }])], ['질문 여럿', S, q([one, one])], ['보기 없음', S, q([{ question: '?', options: [] }])], ['번호가 한 자리를 넘음', S, q([{ question: '?', options: Array(9).fill('x') }])],
    ['권한', S, { ...ASK, kind: 'permission' }], ['계획', S, { ...ASK, kind: 'plan' }], ['hook 없음', { ...S, hooked: false }, ASK], ['다른 종류', { ...S, kind: 'omo' }, ASK], ['SDK', { ...S, billing: 'sdk' }, ASK], ['신뢰', { ...S, state: 'trust_wait' }, ASK], ['질문 없음', S, null]]) assert.equal(canType(s, a), false, why);
});
test('온 글이 오기 전(줄의 짧은 글)과 앞 질문의 온 글로는 칸을 두지 않는다', () => {
  const row = { ...S, ask: askOf(ASK) }; assert.equal(canType(row, askNow(row, null)), false);
  const full = { row, ask: { ...askOf(ASK, { full: true }), questions: [{ question: '색?', options: ['빨강', '파랑'] }] } }; assert.ok(canType(row, askNow(row, full)));
  const next = { ...S, ask: askOf({ ...ASK, toolUseId: 'tu2', questions: [{ ...ASK.questions[0], multiSelect: true }] }) }; assert.equal(canType(next, askNow(next, full)), false);
});
test('보내는 꼴: 판이 "직접 쓰기" 번호와 글로 풀고, 질문이 바뀌었으면 거절한다', () => {
  const p = typedAnswer('s', ASK, '초록'); assert.deepEqual(planAnswer(ASK, p).steps, [{ keys: ['3'] }, { text: '초록' }, { keys: ['enter'] }]);
  assert.ok(sameAsk(ASK, p)); assert.equal(sameAsk({ ...ASK, toolUseId: 'tu2' }, p), false); assert.equal(sameAsk({ ...ASK, toolUseId: null, since: 9 }, { ...p, toolUseId: null }), false);
});
