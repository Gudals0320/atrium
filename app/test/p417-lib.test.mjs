// P417: OmO 스티어링의 창 쪽 글(받은 스티어링은 도는 도구 호출 뒤에 읽는다, 턴이 끝난 뒤 OmO 대기열에 남은 스티어링의 까닭)과 사전 두 벌
import test from 'node:test';
import assert from 'node:assert/strict';
import { deliveryText, HELD_WHYS } from '../src/renderer/lib/labels.js';
import { HELD_WHYS as BACK_HELD } from '../../backend/src/delivery.mjs';
import ko from '../src/renderer/locales/ko.js';
import en from '../src/renderer/locales/en.js';
const inAny = (s, k) => s.includes(k(ko)) || s.includes(k(en));

test('P417 전달 줄: OmO에 지금 턴으로 넣은 글은 "도는 도구 호출 뒤에 읽음", 다른 종류는 그대로', () => {
  const omo = deliveryText({ status: 'confirmed', reason: 'typed', kind: 'omo' });
  assert.ok(inAny(omo, (d) => d.p417.typedOmo), omo);
  const cc = deliveryText({ status: 'confirmed', reason: 'typed', kind: 'claude' });
  assert.ok(inAny(cc, (d) => d.typeNow.typed) && !inAny(cc, (d) => d.p417.typedOmo), cc);
  const now = deliveryText({ status: 'confirmed', reason: 'now_typed', kind: 'omo' });
  assert.ok(inAny(now, (d) => d.p417.sentNowTypedOmo), now);
  assert.ok(inAny(deliveryText({ status: 'confirmed', reason: 'now_typed' }), (d) => d.deliveryQueue.sentNowTyped), '종류가 없으면 옛 글');
  for (const reason of ['record', 'term working']) assert.ok(inAny(deliveryText({ status: 'confirmed', reason, kind: 'omo', typed: true }), (d) => d.p417.typedOmo), reason);
  assert.ok(!inAny(deliveryText({ status: 'confirmed', reason: 'record', kind: 'omo' }), (d) => d.p417.typedOmo), '쉬는 OmO에 보통 보낸 글은 그대로');
});

test('P417 전달 줄: 턴이 끝난 뒤 OmO 대기열에 남은 스티어링(unconfirmed steer_held)은 까닭과 함께 보인다', () => {
  for (const w of HELD_WHYS) {
    const s = deliveryText({ status: 'unconfirmed', reason: 'steer_held', steerWhy: w, kind: 'omo' });
    assert.ok(inAny(s, (d) => d.p417.why[w]), w + ': ' + s);
  }
  const plain = deliveryText({ status: 'unconfirmed', reason: 'steer_held' });
  assert.ok(inAny(plain, (d) => d.p417.heldPlain), plain);
});

test('P417 사전·까닭 목록: ko·en 열쇠가 같고 창 까닭 목록 = 백엔드 HELD_WHYS, 스티어링 단추 설명에 OmO', () => {
  assert.deepEqual(HELD_WHYS, BACK_HELD);
  assert.deepEqual(Object.keys(ko.p417).sort(), Object.keys(en.p417).sort());
  assert.deepEqual(Object.keys(ko.p417.why).sort(), Object.keys(en.p417.why).sort());
  for (const w of HELD_WHYS) { assert.ok(ko.p417.why[w], w); assert.ok(en.p417.why[w], w); }
  assert.ok(ko.p417.held.includes('{why}') && en.p417.held.includes('{why}'));
  for (const d of [ko, en]) { assert.ok(d.cmdSteer.title.includes('OmO'), 'title'); assert.ok(d.cmdSteer.phoneTitle.includes('OmO'), 'phoneTitle'); }
});
