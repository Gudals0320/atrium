// P440: 보낸 세션이 건 기한(atrium prompt --ttl)이 지나 판이 거둔 전달(cancelled ttl)의 창 쪽 글과 사전 두 벌
import test from 'node:test';
import assert from 'node:assert/strict';
import { deliveryText } from '../src/renderer/lib/labels.js';
import ko from '../src/renderer/locales/ko.js';
import en from '../src/renderer/locales/en.js';

test('P440 전달 줄: --ttl이 지나 거둔 글은 사전 글로 보인다(원문 까닭 이름이 아니다), 사람이 거둔 글은 그대로', () => {
  const s = deliveryText({ status: 'cancelled', reason: 'ttl' });
  assert.ok(s.includes(ko.p440.ttl) || s.includes(en.p440.ttl), s);
  assert.ok(!/\bttl\b/.test(s.replace(/--ttl/g, '')), s);
  assert.ok(!deliveryText({ status: 'cancelled', reason: 'user' }).includes('ttl'));
});

test('P440 사전: ko·en 열쇠가 같다', () => {
  assert.deepEqual(Object.keys(ko.p440).sort(), Object.keys(en.p440).sort());
});
