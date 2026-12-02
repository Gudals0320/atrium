// P434: OmO 세션 기록에 끝내 들어가지 않은 전달(unconfirmed record_missing·omo_held)의 창 쪽 글과 사전 두 벌. 까닭 목록은 백엔드 RECORD_LOST와 같다
import test from 'node:test';
import assert from 'node:assert/strict';
import { deliveryText } from '../src/renderer/lib/labels.js';
import { RECORD_LOST } from '../../backend/src/delivery.mjs';
import ko from '../src/renderer/locales/ko.js';
import en from '../src/renderer/locales/en.js';
const inAny = (s, k) => s.includes(k(ko)) || s.includes(k(en));

test('P434 전달 줄: OmO 기록에 들어가지 않은 글은 까닭을 사전 글로 보인다(원문 까닭 이름이 아니다)', () => {
  for (const reason of RECORD_LOST) {
    const s = deliveryText({ status: 'unconfirmed', reason, kind: 'omo' });
    assert.ok(inAny(s, (d) => d.p434[reason]), reason + ': ' + s);
    assert.ok(!s.includes(reason), s);
  }
});

test('P434 사전: ko·en 열쇠가 같고 백엔드 까닭(RECORD_LOST)을 모두 갖는다', () => {
  assert.deepEqual(Object.keys(ko.p434).sort(), Object.keys(en.p434).sort());
  assert.deepEqual(Object.keys(ko.p434).sort(), [...RECORD_LOST].sort());
});
