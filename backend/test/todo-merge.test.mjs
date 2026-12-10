// 할 일 카드 합치기(2026-12-10 사람 요청) 백엔드 단위 시험: 할 일 정리 봇·규칙이 답 끝의 추천안·선택지를 보기로 뽑고 추천 보기에 판 언어의 꼬리 하나를 단다.
// (자유 답이 실행·확인 카드에도 가는 것과 [결정] 머리는 p292.test.mjs "할 일 카드 합치기" 시험)
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTidy, tidyPrompt, REC_TAIL } from '../src/todo-tidy.mjs';
import { findAsk } from '../src/auto-ask.mjs';

const card = (options, question = '어느 쪽으로 갈까요?') => JSON.stringify({ cards: [{ kind: 'decide', question, options }] });

test('할 일 정리: 추천 꼬리(권장·추천·recommended)는 판 언어의 꼬리 하나로, 한 보기에만, 줄여도 잘리지 않는다', () => {
  assert.deepEqual(parseTidy(card(['A안: 빠르게 고치기 (추천)', 'B안 (권장)', 'C안']), '', 'ko').cards[0].options, ['A안: 빠르게 고치기 (권장)', 'B안', 'C안']);
  const en = parseTidy(card(['A very long option label that keeps going and going (recommended)', 'B'], 'Which way?'), '', 'en').cards[0].options;
  assert.ok(en[0].endsWith('… (recommended)') && en[0].length <= 40, en[0]);
  assert.deepEqual(parseTidy(card(['X (suggested)', 'Y'], 'Which?'), '', 'en').cards[0].options, ['X (recommended)', 'Y']);
  assert.ok(REC_TAIL.test('B안 (권장)') && !REC_TAIL.test('(권장)안'));
});

test('할 일 정리 프롬프트: 답이 내놓은 선택지·제안·추천을 보기로(두 언어, 판 언어의 추천 꼬리)', () => {
  const ko = tidyPrompt('x', 'ko'); const en = tidyPrompt('x', 'en');
  assert.match(ko, /- options: decide only[^\n]*proposals[^\n]*" \(권장\)" on the recommended one/);
  assert.match(en, /- options: decide only[^\n]*proposals[^\n]*" \(recommended\)" on the recommended one/);
});

test('규칙 폴백: 질문 앞 번호 목록에서 추천이라 적힌 줄 하나에 추천 꼬리, 둘 이상이면 달지 않음', () => {
  const r = findAsk('두 가지 길이 있습니다.\n\n1. 빠르게 고치기 (추천)\n2. 다시 짜기\n\n어느 쪽으로 할까요?');
  assert.equal(r.kind, 'decide'); assert.equal(r.options.length, 2);
  assert.ok(r.options[0].endsWith(' (권장)') && !r.options[1].includes('권장'), JSON.stringify(r.options));
  const two = findAsk('두 가지 길이 있습니다.\n\n1. 빠르게 고치기 (추천)\n2. 다시 짜기 (추천)\n\n어느 쪽으로 할까요?');
  assert.ok(two.options.every((o) => !/권장|추천/.test(o)), JSON.stringify(two.options));
  const en = findAsk('Two ways.\n\n1. Patch it (recommended)\n2. Rewrite\n\nWhich one should I take?');
  assert.ok(en.options[0].endsWith(' (recommended)'), JSON.stringify(en.options));
});
