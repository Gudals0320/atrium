// P95 단위 시험: 세션 맵 공용 모델(nodeTier·modelText·ageText·missionSummary), 두 사전
import test from 'node:test';
import assert from 'node:assert/strict';
import { nodeTier, modelText, ageText, missionSummary } from '../src/renderer/lib/mission-model.js';
import en from '../src/renderer/locales/en.js';
import ko from '../src/renderer/locales/ko.js';

const T = (d) => (k, p = {}) => { const v = k.split('.').reduce((o, x) => o && o[x], d); return String(v).replace(/\{(\w+)\}/g, (_, n) => p[n]); };

test('공용 모델: 상태 없는 노드는 분류로 등급, 모델 글, 지난 시간 글', () => {
  assert.equal(nodeTier({ category: 'working' }), 'work'); assert.equal(nodeTier({ category: 'needs_you' }), 'turn');
  assert.equal(nodeTier({ category: 'done' }), 'review'); assert.equal(nodeTier({ category: 'exited' }), 'done'); assert.equal(nodeTier({}), 'rest');
  assert.equal(nodeTier({ state: 'error' }), 'alert'); assert.equal(nodeTier({ state: 'sleeping' }), 'sleep');
  assert.equal(modelText('claude-opus-5-5', 'high'), 'opus 5.5·high');
  assert.equal(modelText('claude-haiku-4-5', null), 'haiku 4.5');
  assert.equal(modelText('haiku', 'xhigh'), 'haiku·xhigh');
  assert.equal(modelText('claude-sonnet-5-5[1m]'), 'sonnet 5.5');
  assert.equal(modelText('Sonnet 5.5', null), 'sonnet 5.5', '/model이 보인 이름도 다음 답의 ID와 같은 글(P137)');
  assert.equal(modelText('gpt-6.1-sol', 'xhigh'), 'gpt-6.1-sol·xhigh');
  assert.equal(modelText(null, null), null);
  const t = T(ko);
  assert.equal(ageText(20e3, t), '방금'); assert.equal(ageText(4 * 60e3, t), '4분'); assert.equal(ageText(2 * 3600e3, t), '2시간'); assert.equal(ageText(3 * 86400e3, t), '3일');
  assert.equal(ageText(NaN, t), null); assert.equal(ageText(-5, t), null);
  assert.equal(ageText(2 * 3600e3, T(en)), '2h');
});

test('요약 열: 응답 필요(오류 포함)·작업 중·결과·쉼으로 나누고, 차례는 지도 차례, 거르기 칸의 수', () => {
  const tiers = { a: 'work', b: 'turn', c: 'alert', d: 'review', e: 'rest', f: 'sleep', g: 'done' };
  const s = missionSummary(['b', 'a', 'c', 'd', 'e', 'f', 'g'], (id) => tiers[id]);
  assert.deepEqual([s.turn, s.work, s.review, s.rest], [['b', 'c'], ['a'], ['d'], ['e', 'f', 'g']]);
  assert.deepEqual(s.counts, { all: 7, turn: 2, work: 1, review: 1, rest: 3, idle: 1, gone: 2 });
});

test('사전: mmMap 열쇠가 두 언어에 모두 있다', () => {
  assert.deepEqual(Object.keys(ko.mmMap).sort(), Object.keys(en.mmMap).sort());
  for (const k of ['ageNow', 'ageM', 'ageH', 'ageD', 'sumTurn', 'sumWork', 'sumReview', 'sumNow']) assert.ok(en.mmMap[k] && ko.mmMap[k], k); // P145: you는 걷었다. P141: sumFoot은 mmFoot(수마다 복수형)으로 옮겼다
});
