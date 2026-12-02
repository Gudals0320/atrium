// P432 단위 시험: 토큰 사용량 쪽의 Claude Code /stats 안내 한 줄(lib/tokens-view.js claudeStatsNote)과 사전 두 벌
import test from 'node:test';
import assert from 'node:assert/strict';
import { claudeStatsNote } from '../src/renderer/lib/tokens-view.js';
import ko from '../src/renderer/locales/ko.js';
import en from '../src/renderer/locales/en.js';

const lookup = (dict) => (k, v = {}) => { const s = k.split('.').reduce((o, p) => (o && typeof o === 'object' ? o[p] : undefined), dict); return typeof s === 'string' ? s.replace(/\{(\w+)\}/g, (m, n) => (n in v ? v[n] : m)) : k; };
const kind = (k, sum) => ({ kind: k, total: { n: 1, in: 0, out: 0, cr: 0, cw: 0, sum, s: 1 }, models: [] });
const st = (o = {}) => ({ on: true, scanning: false, partial: false, claudeStats: { sum: 116.7e9, in: 1, out: 1, cr: 1, cw: 1, first: '2026-09-29', upTo: '2026-12-01' }, view: { periods: { all: { kinds: [kind('codex', 5e9), kind('claude', 43.9e9)] }, today: { kinds: [] } } }, ...o });

test('P432 안내: stats-cache가 있으면 /stats 합과 전체 기간 Claude Code 합, 배수(소수 한 자리). 없으면 null(보이지 않음)', () => {
  assert.deepEqual(claudeStatsNote(st()), { stats: 116.7e9, board: 43.9e9, ratio: 2.7, first: '2026-09-29' });
  assert.equal(claudeStatsNote(st({ claudeStats: null })), null);
  assert.equal(claudeStatsNote(st({ claudeStats: { sum: 0 } })), null);
  assert.equal(claudeStatsNote(null), null);
});

test('P432 안내: 고치는 중이면 배수를 내지 않고, 판에 Claude Code 합이 없으면 /stats 합만', () => {
  assert.equal(claudeStatsNote(st({ scanning: true, partial: true })).ratio, null);
  assert.equal(claudeStatsNote(st({ scanning: true, partial: true })).board, 43.9e9);
  const none = claudeStatsNote(st({ view: { periods: { all: { kinds: [kind('codex', 5e9)] } } } }));
  assert.deepEqual([none.board, none.ratio], [null, null]);
});

test('P432 사전 두 벌: 세 꼴과 title, 자리표시자가 같고 두 수와 줄마다·응답마다를 말한다', () => {
  for (const k of ['statsRatio', 'statsBoth', 'statsOnly', 'statsTitle']) {
    assert.equal(typeof ko.p432[k], 'string', k); assert.equal(typeof en.p432[k], 'string', k);
    const ph = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
    assert.equal(ph(ko.p432[k]), ph(en.p432[k]), k);
  }
  const v = { stats: '117B', board: '44B', ratio: '2.7' };
  const k = lookup(ko)('p432.statsRatio', v), e = lookup(en)('p432.statsRatio', v);
  for (const s of [k, e]) { assert.ok(s.includes('117B') && s.includes('44B') && s.includes('2.7'), s); assert.ok(s.includes('/stats')); }
  assert.ok(/줄마다/.test(k) && /응답마다/.test(k));
  assert.ok(/per transcript line/.test(e) && /each response once/.test(e));
});
