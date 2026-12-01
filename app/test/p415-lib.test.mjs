// P415 단위 시험: 토큰 사용량 쪽(lib/tokens-view.js)의 셈과 설정 목록의 새 쪽(lib/settings-nav.js), 사전 두 벌
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fmtTok, hitRate, fmtRate, perResponse, progressOf, missingKinds, idleKinds, dailyBars, shortDay, shareOf, minutesAgo, kindLabel, TOKEN_PERIODS, DEFAULT_PERIOD } from '../src/renderer/lib/tokens-view.js';
import { navOf, pagesOf, pageLabel, pageDesc, searchItems, PAGE_ICON } from '../src/renderer/lib/settings-nav.js';
import ko from '../src/renderer/locales/ko.js';
import en from '../src/renderer/locales/en.js';

const lookup = (dict) => (k, v = {}) => { const s = k.split('.').reduce((o, p) => (o && typeof o === 'object' ? o[p] : undefined), dict); return typeof s === 'string' ? s.replace(/\{(\w+)\}/g, (m, n) => (n in v ? v[n] : m)) : k; };
const row = (o) => ({ n: 0, in: 0, out: 0, cr: 0, cw: 0, sum: 0, s: 0, ...o });

test('P415 캐시 히트율: 캐시 읽기 / (입력 + 캐시 읽기 + 캐시 쓰기), 캐시 수가 없으면 —', () => {
  assert.equal(hitRate(row({ in: 10, cr: 80, cw: 10 })), 0.8);
  assert.equal(hitRate(row({ in: 0, cr: 0, cw: 100 })), 0, '쓰기만 있으면 0%');
  assert.equal(hitRate(row({ in: 500, out: 60 })), null, 'dsh처럼 캐시 칸이 없는 기록');
  assert.equal(hitRate(null), null);
  assert.equal(fmtRate(null), '—');
  assert.equal(fmtRate(0.8), '80%');
  assert.equal(fmtRate(0.996), '99%', '100%가 아니면 100%로 올리지 않는다');
  assert.equal(fmtRate(1), '100%');
  assert.equal(fmtRate(0.004), '<1%');
  assert.equal(fmtRate(0), '0%');
  // 합 줄은 응답마다 평균이 아니라 합으로 센다
  const a = row({ in: 100, cr: 0, cw: 0 }), b = row({ in: 0, cr: 900, cw: 0 });
  const tot = row({ in: a.in + b.in, cr: a.cr + b.cr, cw: 0 });
  assert.equal(hitRate(tot), 0.9);
});

test('P415 숫자 꼴·진행·응답당 평균·몫', () => {
  assert.deepEqual([0, 999, 1234, 12345, 3456789, 45e6, 1.23e9, 4.5e12].map(fmtTok), ['0', '999', '1.2K', '12K', '3.5M', '45M', '1.2B', '4.5T']);
  assert.equal(perResponse(row({ n: 4, sum: 1000 })), 250);
  assert.equal(perResponse(row({ n: 0 })), null);
  assert.deepEqual(progressOf({ scanning: true, progress: { done: 50, total: 200 } }), { done: 50, total: 200, pct: 25 });
  assert.equal(progressOf({ scanning: false, progress: { done: 1, total: 2 } }), null);
  assert.equal(shareOf(row({ sum: 25 }), row({ sum: 100 })), 25);
  assert.equal(shareOf(row({ sum: 1 }), row({ sum: 0 })), 0);
  assert.equal(minutesAgo(1000, 1000 + 125000), 2);
  assert.equal(minutesAgo(null), null);
  assert.equal(shortDay('2026-12-01'), '12/1');
  assert.deepEqual(TOKEN_PERIODS, ['today', 'd7', 'd30', 'all']);
  assert.equal(DEFAULT_PERIOD, 'all', 'P426: 사람 원문 "전체를 기본값"');
  assert.equal(kindLabel('opencode'), 'opencode');
  assert.equal(kindLabel('agy'), 'Antigravity');
});

test('P415 기록 없음·쓴 것 없음·일별 막대', () => {
  const days = Array.from({ length: 30 }, (_, i) => '2026-11-' + String(i + 1).padStart(2, '0'));
  const st = { view: {
    periods: { d7: { total: row({}), kinds: [{ kind: 'claude', total: row({ sum: 9 }), models: [] }] } },
    daily: { days, kinds: { claude: days.map((_, i) => (i === 29 ? 30 : i === 25 ? 10 : 0)), codex: days.map((_, i) => (i === 29 ? 10 : 0)) } },
    src: { claude: { status: 'ok' }, codex: { status: 'ok' }, pi: { status: 'none' }, opencode: { status: 'error', error: 'bad db' }, hermes: { status: 'off' } },
  } };
  assert.deepEqual(missingKinds(st, 'd7').map((m) => [m.kind, m.status]), [['pi', 'none'], ['opencode', 'error']]);
  assert.deepEqual(idleKinds(st, 'd7'), ['codex'], '기록은 있는데 이 기간에 없음');
  const b7 = dailyBars(st, 'd7');
  assert.equal(b7.days.length, 7);
  assert.equal(b7.max, 40);
  assert.deepEqual(b7.days[6].parts.map((p) => p.kind), ['claude', 'codex'], '큰 것부터 쌓는다');
  assert.equal(dailyBars(st, 'd30').days.length, 30);
  assert.equal(dailyBars(st, 'all').days.length, 7, 'P426: 전체는 기록이 있는 첫날부터(적어도 7칸)');
  assert.equal(dailyBars(st, 'today'), null);
});

test('P415 설정 목록: 판이 토큰 사용량을 알 때만 기본 묶음에 쪽이 생기고 찾기로 간다', () => {
  const FULL = { sleepAfterMin: 30, archiveDays: 14, usageAlerts: true, usageProbe: true, planNotify: 'next', perfTrace: false };
  assert.ok(!pagesOf(navOf(FULL, { launchers: [] }, true)).includes('tokens'), '옛 판(tokens 없음)');
  const nav = navOf(FULL, { launchers: [] }, true, { tokens: true });
  assert.deepEqual(nav[0], { group: 'basics', pages: ['general', 'alerts', 'tokens'] });
  assert.ok(!pagesOf(navOf(null, null, false, { tokens: true })).includes('tokens'), '설정을 받기 전');
  assert.equal(PAGE_ICON.tokens, 'barChart');
  const ICONS = fs.readFileSync(new URL('../src/renderer/lib/icons.jsx', import.meta.url), 'utf8');
  assert.match(ICONS, /\n  barChart: '/);
  for (const d of [ko, en]) {
    const t = lookup(d);
    assert.notEqual(t(pageLabel('tokens')), pageLabel('tokens'));
    assert.notEqual(t(pageDesc('tokens')), pageDesc('tokens'));
    assert.equal(searchItems(t('p415.page'), t, pagesOf(nav))[0].page, 'tokens');
  }
  assert.equal(searchItems('token', lookup(en), pagesOf(nav))[0].id, 'tokens');
});

test('P415 사전: 영어·한국어 열쇠가 같다', () => {
  const keys = (o, p = '') => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? keys(v, p + k + '.') : [p + k]));
  assert.deepEqual(keys(ko.p415).sort(), keys(en.p415).sort());
  // 쓰는 열쇠가 모두 있다
  const src = fs.readFileSync(new URL('../src/renderer/Tokens.jsx', import.meta.url), 'utf8');
  const used = [...src.matchAll(/t\('(p415\.[\w.]+)'/g)].map((m) => m[1]).filter((k) => !k.endsWith('.'));
  const t = lookup(en);
  for (const k of used) assert.notEqual(t(k), k, k);
  for (const p of TOKEN_PERIODS) assert.notEqual(t('p415.periods.' + p), 'p415.periods.' + p);
  for (const c of ['model', 'n', 'in', 'out', 'cr', 'cw', 'sum', 'hit', 's', 'share']) assert.notEqual(t('p415.col.' + c), 'p415.col.' + c);
});
