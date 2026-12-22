// usage-rework 창 단위 시험: 리셋이 지난 창은 0%가 아니라 모름("—"), 없는 창(state none)은 알약에 없음, 한 시간 넘은 값은 흐림, 직접 묻기 까닭 열쇠
import test from 'node:test';
import assert from 'node:assert/strict';
import { livePct, resetPassed, staleWin, whyKey, pillLine, pillOf, remainingOf, sourceKey, STALE_MS, shownAt } from '../src/renderer/lib/usage.js';

const NOW = Date.parse('2026-12-21T13:00:00Z');
const H = 3600000;

test('usage-rework 리셋 지난 창: livePct null(전: 0), 알약 줄에는 "—"(pct null, unknown), 남은 양·대표 값에는 세지 않는다', () => {
  const view = { providers: { claude: { provider: 'claude', at: NOW - 10 * 60000, windows: [{ id: 'week', usedPct: 74, resetsAt: NOW - 1 }, { id: '5h', usedPct: null, resetsAt: null, state: 'none' }] }, codex: null, agy: null } };
  const w = view.providers.claude.windows[0];
  assert.equal(livePct(w, NOW), null);
  assert.equal(resetPassed(w, NOW), true);
  const line = pillLine(view, NOW);
  assert.deepEqual(line.parts[0].wins.map((x) => [x.id, x.pct, !!x.unknown]), [['week', null, true]], '없는 5시간 창은 알약에 없다');
  assert.equal(line.level, 'none');
  assert.equal(pillOf(view, NOW).parts.length, 0);
  assert.equal(remainingOf(view, 'claude', NOW), null, '남은 양을 지어내지 않는다');
});

test('usage-rework 없는 창(state none)·모르는 값은 livePct null, 아는 값은 그대로', () => {
  assert.equal(livePct({ id: '5h', state: 'none', usedPct: null }, NOW), null);
  assert.equal(resetPassed({ id: '5h', state: 'none', usedPct: null, resetsAt: NOW - 1 }, NOW), false);
  assert.equal(livePct({ id: 'week', usedPct: 75, resetsAt: NOW + H }, NOW), 75);
});

test('usage-rework 한 시간 넘은 값은 흐림(창의 받은 때, 없으면 구독의 받은 때), 알약 칸에 stale', () => {
  assert.equal(STALE_MS, H);
  assert.equal(staleWin({ at: NOW - H - 1 }, null, NOW), true);
  assert.equal(staleWin({ at: NOW - 10 * 60000 }, { at: NOW - 5 * H }, NOW), false, '창의 받은 때가 먼저');
  assert.equal(staleWin({}, { at: NOW - 2 * H }, NOW), true);
  assert.equal(staleWin({}, null, NOW), false);
  const v = { providers: { agy: { provider: 'agy', at: NOW - 2 * H, windows: [{ id: 'gemini-5h', usedPct: 30.4, resetsAt: NOW + H, at: NOW - 2 * H }] } } };
  assert.equal(pillLine(v, NOW).parts[0].wins[0].stale, true);
});

test('usage-rework 직접 묻기 까닭 열쇠와 AGY 탐침 출처', () => {
  for (const w of ['missing', 'login', 'fail', 'format', 'turn']) assert.equal(whyKey(w), `usageProbe.why.${w}`);
  assert.equal(whyKey('other'), null); assert.equal(whyKey(null), null);
  assert.equal(sourceKey('probe:agy'), 'usageProbe.source.probe:agy');
});

test('구독 머리의 받은 때는 보이는 창의 것이다(전: 보이지 않는 AGY 3p 창이 새로 오면 "0분 전")', () => {
  assert.equal(shownAt([{ at: NOW - 3 * H }, { at: NOW - 2 * H }], { at: NOW }), NOW - 2 * H);
  assert.equal(shownAt([{}], { at: NOW - H }), NOW - H);
  assert.equal(shownAt([], null), null);
});
