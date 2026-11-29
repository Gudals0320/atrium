// P402: 휴대폰 세션 화면 입력칸 최대 높이(lib/mobile.js taRoom). 가로 + 키 줄 펼침 + 입력칸 네 줄이면 입력 줄 아래가 잘리던 버그.
// 입력칸은 세션 칸에서 남은 높이(터미널 칸 최소 높이를 뺀 것)까지만 자라고, 한 줄(42px)보다 작아지지 않으며, 132px을 넘지 않는다
import test from 'node:test';
import assert from 'node:assert/strict';
import { taRoom, TA_MAX, TA_MIN } from '../src/renderer/lib/mobile.js';

test('남은 높이가 넉넉하면 상한 132px(세로 화면은 그대로)', () => {
  assert.equal(TA_MAX, 132); assert.equal(TA_MIN, 42);
  // 세로 홈 화면 앱: 세션 852, 머리줄 122 + 키 줄 145 + 입력 줄 92(입력칸 44), 터미널 최소 80
  assert.equal(taRoom({ page: 852, others: 122 + 145 + 92, floor: 80, ta: 44 }), 132);
});

test('가로 + 키 줄 펼침: 입력 줄이 화면 안에 들어가는 높이로 줄인다(P402 잰 값)', () => {
  // 가로 브라우저: 393, 머리줄 63, 키 줄 145, 입력 줄 120(입력칸 106) → 393−63−145−120−80+106 = 91
  assert.equal(taRoom({ page: 393, others: 63 + 145 + 120, floor: 80, ta: 106 }), 91);
  // 가로 홈 화면 앱(아래 safe area 21): 입력 줄 141(입력칸 106) → 70
  assert.equal(taRoom({ page: 393, others: 63 + 145 + 141, floor: 80, ta: 106 }), 70);
  // 맞춘 뒤 다시 재도 같은 값(입력칸이 줄면 입력 줄도 같이 준다: 되먹임이 없다)
  assert.equal(taRoom({ page: 393, others: 63 + 145 + 105, floor: 80, ta: 91 }), 91);
});

test('녹음 중: 미확정 글 줄(입력 줄 +24.5)은 터미널 최소 80→56에서 빌려 입력칸 높이는 거의 같다', () => {
  const idle = taRoom({ page: 393, others: 63 + 145 + 105, floor: 80, ta: 91 });
  const rec = taRoom({ page: 393, others: 63 + 145 + 129.5, floor: 56, ta: 91 });
  assert.ok(Math.abs(idle - rec) <= 1, idle + ' ' + rec);
});

test('남은 높이가 한 줄보다 작아도 한 줄은 남긴다(가로 + 화면 키보드: 잘림을 받아들인다)', () => {
  assert.equal(taRoom({ page: 200, others: 63 + 145 + 56, floor: 80, ta: 42 }), 42);
  assert.equal(taRoom({ page: 0, others: 0, floor: 0, ta: 0 }), 42);
});

test('값이 없거나 이상해도 한 줄~132px 안', () => {
  for (const v of [{}, { page: NaN }, { page: 'x', others: null, floor: undefined, ta: -5 }, { page: 1e6 }]) {
    const r = taRoom(v);
    assert.ok(r >= 42 && r <= 132, JSON.stringify(v) + ' → ' + r);
  }
});
