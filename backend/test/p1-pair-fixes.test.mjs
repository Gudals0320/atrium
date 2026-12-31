// P1 짝 수정 회귀 시험: phone.close 세션 전환 경합 방지 + draftEdit 터미널 보고 제거 보강
import test from 'node:test';
import assert from 'node:assert/strict';
import { PhoneFeed, phoneHandlers } from '../src/phone.mjs';
import { draftEdit } from '../src/draft-aside.mjs';

test('phone.close는 session이 현재 phoneOpen과 다르면 phoneOpen을 지우지 않는다', () => {
  const h = phoneHandlers({ phoneFeed: new PhoneFeed() });
  const c = { phoneOpen: 's-new' };
  const res = h['phone.close']({ session: 's-old' }, c);
  assert.deepEqual(res, { ok: true });
  assert.equal(c.phoneOpen, 's-new');
});

test('phone.close는 session이 현재 phoneOpen과 같으면 phoneOpen을 null로 비운다', () => {
  const h = phoneHandlers({ phoneFeed: new PhoneFeed() });
  const c = { phoneOpen: 's-new' };
  const res = h['phone.close']({ session: 's-new' }, c);
  assert.deepEqual(res, { ok: true });
  assert.equal(c.phoneOpen, null);
});

test('phone.close는 session이 없거나 빈 객체면 하위 호환을 위해 phoneOpen을 비운다', () => {
  const h = phoneHandlers({ phoneFeed: new PhoneFeed() });
  const c1 = { phoneOpen: 's-new' };
  assert.deepEqual(h['phone.close']({}, c1), { ok: true });
  assert.equal(c1.phoneOpen, null);

  const c2 = { phoneOpen: 's-new' };
  assert.deepEqual(h['phone.close'](undefined, c2), { ok: true });
  assert.equal(c2.phoneOpen, null);
});

test('draftEdit는 DECRPM·DSR·CPR·Kitty 조회 답·XTWINOPS·DA 보고가 섞여도 exact와 입력 글을 지킨다', () => {
  const mixed = [
    'hel',
    '\x1b[?2026;2$y', // DECRPM
    'lo',
    '\x1b[0n', // DSR
    '\x1b[?6n', // DSR
    ' ',
    '\x1b[12;34R', // CPR
    '\x1b[?12;34;1R', // 확장 CPR
    'wo',
    '\x1b[?0u', // Kitty 조회 답
    '\x1b[?1u', // Kitty 조회 답
    'rl',
    '\x1b[4;600;800t', // XTWINOPS
    '\x1b[8;40;120t', // XTWINOPS
    'd',
    '\x1b[62;1c', // DA1
  ].join('');
  const r = draftEdit(null, mixed);
  assert.equal(r.exact, true);
  assert.equal(r.text, 'hello world');
});

test('draftEdit는 물음표 없는 Kitty 키 입력(\\x1b[97u)은 보고로 지우지 않고 exact를 false로 바꾼다', () => {
  const r = draftEdit(null, 'abc\x1b[97udef');
  assert.equal(r.exact, false);
  assert.equal(r.text, '');
});
