// sched-wake 창 단위 시험: 짐작한 신뢰 거부는 "폴더 신뢰 거부"가 아니라 시작 직후 종료(코드)로, 다시 깨우기를 기다리는 세션은 "다시 시도 n/of"로 보인다(lib/labels.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import { exitLabel, wakingText, EXIT_LABEL } from '../src/renderer/lib/labels.js';
import { setLanguage, tMsg } from '../src/renderer/lib/i18n.js';

test('sched-wake 끝남 글: 짐작한 신뢰 거부는 시작 직후 종료(코드), 사람이 정말 거절한 것은 그대로', () => {
  for (const lang of ['ko', 'en']) {
    setLanguage(lang);
    const g = exitLabel({ kind: 'trust_declined', guessed: true, code: 1 });
    assert.ok(!/신뢰|trust/i.test(g), g);
    assert.match(g, /1/);
    assert.ok(!/신뢰|trust/i.test(exitLabel({ kind: 'trust_declined', guessed: true })));
    assert.equal(exitLabel({ kind: 'trust_declined' }), EXIT_LABEL.trust_declined);
    assert.equal(exitLabel({ kind: 'other' }), EXIT_LABEL.other);
    assert.equal(exitLabel(null), undefined);
    // 바뀜 목록의 글 열쇠(backend.chgExitEarlyCode)
    assert.match(tMsg({ msg: { key: 'chgExitEarlyCode', vars: { code: 1 } } }, '?'), /1/);
  }
  setLanguage('en');
});

test('sched-wake 깨우는 중 글: 다시 깨우기를 기다리면 n/of', () => {
  setLanguage('ko');
  assert.equal(wakingText({ at: 1, why: 'schedule', retry: { n: 1, of: 3, at: 2 } }), '작업 재개 다시 시도 1/3…');
  assert.equal(wakingText({ at: 1, why: 'schedule' }), '작업 재개 중…');
  setLanguage('en');
  assert.equal(wakingText({ retry: { n: 2, of: 3 } }), 'Retrying wake 2/3…');
});
