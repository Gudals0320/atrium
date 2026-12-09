// k16: 설정 › 봇 › 병합 봇 저장소별 표의 착지 방식(land) 칸
import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeFieldOf, mergeHasLand, MERGE_LANDS } from '../src/renderer/lib/bots.js';
import { mergerLines } from '../src/renderer/lib/merger.js';
import ko from '../src/renderer/locales/ko.js';
import en from '../src/renderer/locales/en.js';

test('k16 land 칸: self|merger만, 옛 판(land 칸 없음)은 칸을 그리지 않는다', () => {
  assert.deepEqual(MERGE_LANDS, ['self', 'merger']);
  assert.deepEqual(mergeFieldOf('land', 'self'), { value: 'self' });
  assert.deepEqual(mergeFieldOf('land', 'merger'), { value: 'merger' });
  assert.ok(mergeFieldOf('land', 'bot').error);
  assert.equal(mergeHasLand({ workspaces: [{ workspace: 'a', target: 'dev' }] }), false);
  assert.equal(mergeHasLand({ workspaces: [{ workspace: 'a', land: 'self' }] }), true);
  assert.equal(mergeHasLand(null), false);
  for (const L of [ko, en]) { assert.ok(L.bots.col.land && L.bots.land.self && L.bots.land.merger && L.bots.landHint); }
  assert.doesNotMatch(JSON.stringify([en.bots.col.land, en.bots.land, en.bots.landHint]), /[가-힣]/);
});

test('k16 워커 착지 저장소: 병합 일이 없으니 하위 → merger 선도 없다', () => {
  assert.deepEqual(mergerLines({ jobs: [], mergers: [] }), []);
});
