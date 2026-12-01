// P426 단위 시험: 토큰 사용량 일별(viewOf daily)이 기록 첫날부터(적어도 30칸, 많아야 DAILY_MAX칸) 오늘까지 온다
import test from 'node:test';
import assert from 'node:assert/strict';
import { viewOf, dayOf, lastDays, DAILY_MAX } from '../src/token-usage-read.mjs';

const NOW = new Date(2026, 11, 2, 15, 0, 0).getTime();
// 오늘부터 ago일 전의 하루 몫(모델 하나: [응답, 입력, 출력, 캐시 읽기, 캐시 쓰기])
function cacheOf(agos, k = 'claude') {
  const days = lastDays(NOW, Math.max(...agos) + 1);
  const d = {};
  for (const a of agos) d[days[a]] = { m1: [1, 10, 20, 30, 40] };
  return { files: { f1: { k, sid: 's1', d } }, src: {} };
}

test('P426 일별: 기록이 30일 안이면 30칸', () => {
  const v = viewOf(cacheOf([0, 3, 29]), NOW);
  assert.equal(v.daily.days.length, 30);
  assert.equal(v.daily.days[29], dayOf(NOW));
});

test('P426 일별: 기록이 더 오래면 첫날부터 오늘까지, 합은 전체 기간과 같다', () => {
  const v = viewOf(cacheOf([0, 40, 119]), NOW);
  assert.equal(v.daily.days.length, 120);
  assert.equal(v.daily.days[119], dayOf(NOW));
  assert.equal(v.daily.days[0], lastDays(NOW, 120)[119]);
  const s = v.daily.kinds.claude.reduce((a, x) => a + x, 0);
  assert.equal(s, v.periods.all.total.sum, '일별 합 = 전체 합(불변식)');
  assert.equal(v.daily.kinds.claude[0], 100);
});

test('P426 일별: 아주 옛 기록은 DAILY_MAX칸에서 자른다', () => {
  const v = viewOf(cacheOf([0, DAILY_MAX + 300]), NOW);
  assert.equal(v.daily.days.length, DAILY_MAX);
  assert.equal(v.periods.all.total.n, 2, '전체 합에는 남는다');
});

test('P426 일별: 빈 캐시·이상한 날 열쇠', () => {
  assert.equal(viewOf({ files: {} }, NOW).daily.days.length, 30);
  const c = cacheOf([0]); c.files.f1.d['bad'] = { m1: [1, 1, 1, 1, 1] };
  assert.equal(viewOf(c, NOW).daily.days.length, 30);
});
