// P426 단위 시험: 토큰 사용량 그래프(lib/tokens-view.js chartOf·bucketBars·niceTicks·unitFor)와 기본 기간, 사전 두 벌, CSS 불변식
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { DEFAULT_PERIOD, TOKEN_PERIODS, dailyBars, chartOf, bucketBars, niceTicks, unitFor, weekOf, labelEvery, monthLabel, weekdayOf } from '../src/renderer/lib/tokens-view.js';
import ko from '../src/renderer/locales/ko.js';
import en from '../src/renderer/locales/en.js';

const lookup = (dict) => (k, v = {}) => { const s = k.split('.').reduce((o, p) => (o && typeof o === 'object' ? o[p] : undefined), dict); return typeof s === 'string' ? s.replace(/\{(\w+)\}/g, (m, n) => (n in v ? v[n] : m)) : k; };
// 오늘(끝)부터 거꾸로 n일, 날마다 값을 fn(i: 옛날부터 몇째)으로
function stOf(n, fn, end = '2026-12-02') {
  const e = new Date(end + 'T00:00:00Z');
  const days = Array.from({ length: n }, (_, i) => { const d = new Date(e); d.setUTCDate(d.getUTCDate() - (n - 1 - i)); return d.toISOString().slice(0, 10); });
  const claude = days.map((_, i) => fn(i)), codex = days.map((_, i) => (fn(i) ? Math.round(fn(i) / 10) : 0));
  return { view: { daily: { days, kinds: { claude, codex } } } };
}
const sum = (a) => a.reduce((x, y) => x + y, 0);

test('P426 기본 기간은 전체(사람 원문 "전체를 기본값")', () => {
  assert.equal(DEFAULT_PERIOD, 'all');
  assert.ok(TOKEN_PERIODS.includes(DEFAULT_PERIOD));
});

test('P426 단위: 31일 이하 날, 182일 이하 주, 그 위 달', () => {
  assert.deepEqual([1, 7, 30, 31, 32, 182, 183, 800].map(unitFor), ['day', 'day', 'day', 'day', 'week', 'week', 'month', 'month']);
  assert.equal(weekOf('2026-12-02'), '2026-11-30', '수요일 → 그 주 월요일');
  assert.equal(weekOf('2026-11-30'), '2026-11-30');
  assert.equal(weekOf('2026-12-06'), '2026-11-30', '일요일은 앞 월요일의 주');
  assert.equal(weekOf('2026-01-01'), '2025-12-29', '해를 넘는 주');
});

test('P426 불변식: 어느 단위로 묶어도 합·하네스별 합이 같고 칸은 때 차례', () => {
  for (const n of [7, 30, 45, 120, 400]) {
    const st = stOf(n, (i) => (i % 5 === 3 ? 0 : 1000 + i * 37));
    const days = dailyBars(st, 'all').days;
    for (const unit of ['day', 'week', 'month']) {
      const b = bucketBars(days, unit);
      assert.equal(sum(b.map((x) => x.total)), sum(days.map((x) => x.total)), n + ' ' + unit);
      for (const k of ['claude', 'codex']) assert.equal(sum(b.map((x) => (x.parts.find((p) => p.kind === k) || { v: 0 }).v)), sum(days.map((x) => (x.parts.find((p) => p.kind === k) || { v: 0 }).v)), n + ' ' + unit + ' ' + k);
      assert.equal(sum(b.map((x) => x.days)), days.length, '날 수');
      for (let i = 1; i < b.length; i++) assert.ok(b[i - 1].to < b[i].from, '겹치지 않고 차례');
      for (const x of b) assert.ok(x.parts.every((p, j) => !j || x.parts[j - 1].v >= p.v), '큰 것부터 쌓는다');
    }
  }
});

test('P426 눈금: 0부터 깔끔한 수, 맨 위 눈금이 가장 큰 칸 이상이고 너무 크지 않다', () => {
  for (const max of [1, 7, 95, 1234, 35251816, 136e6, 4.2e9]) {
    const t = niceTicks(max);
    assert.equal(t[0], 0);
    assert.ok(t[t.length - 1] >= max, String(max));
    assert.ok(t.length >= 2 && t.length <= 6, max + ' ' + t);
    const step = t[1];
    assert.ok(t[t.length - 1] - step < max, '빈 눈금 칸이 위에 남지 않는다 ' + max + ' ' + t);
    const m = step / Math.pow(10, Math.floor(Math.log10(step)));
    assert.ok([1, 2, 2.5, 5].some((x) => Math.abs(x - m) < 1e-9), '1·2·2.5·5 × 10ⁿ ' + step);
  }
  assert.deepEqual(niceTicks(0), [0]);
});

test('P426 그래프: 7일 7칸·30일 30칸(날), 전체는 기록 첫날부터 날·주·달', () => {
  const long = stOf(120, (i) => (i < 20 ? 0 : 5000 + i));
  assert.equal(chartOf(long, 'd7').bars.length, 7);
  assert.equal(chartOf(long, 'd7').unit, 'day');
  assert.equal(chartOf(long, 'd30').bars.length, 30);
  assert.equal(chartOf(long, 'd30').unit, 'day');
  const all = chartOf(long, 'all');
  assert.equal(all.unit, 'week', '기록 100일 → 주');
  assert.equal(all.bars[0].from, long.view.daily.days[20], '기록이 없는 앞날은 뺀다');
  assert.equal(chartOf(stOf(400, (i) => 10 + i), 'all').unit, 'month');
  assert.equal(chartOf(stOf(30, (i) => (i > 25 ? 9 : 0)), 'all').bars.length, 7, '기록이 짧아도 적어도 7칸');
  assert.equal(chartOf(long, 'today'), null);
  assert.equal(chartOf(stOf(30, () => 0), 'd7'), null, '쓴 것이 없으면 그래프 없음');
  // 옛 백엔드(30칸만)에서도 전체가 그려진다
  assert.equal(chartOf(stOf(30, (i) => i + 1), 'all').unit, 'day');
  const c = chartOf(long, 'd7');
  assert.ok(c.top >= c.peak.total && c.top === c.ticks[c.ticks.length - 1]);
  assert.deepEqual(c.kinds, ['claude', 'codex'], '범례는 합이 큰 차례');
  assert.equal(Math.round(c.avg), Math.round(sum(c.bars.map((b) => b.total)) / 7));
});

test('P426 x축 이름: 날 7칸은 모두, 30칸은 7칸마다, 주·달은 8개 안팎', () => {
  assert.equal(labelEvery(7, 'day'), 1);
  assert.equal(labelEvery(30, 'day'), 7);
  assert.ok(Math.ceil(18 / labelEvery(18, 'week')) <= 9);
  assert.equal(labelEvery(12, 'month'), 1);
  assert.ok(Math.ceil(26 / labelEvery(26, 'month')) <= 9);
  assert.equal(monthLabel('2026-11', 'en-US'), 'Nov');
  assert.match(monthLabel('2026-01', 'ko-KR', true), /2026/);
  assert.equal(weekdayOf('2026-12-02', 'en-US'), 'Wed');
});

test('P426 사전: 영어·한국어 열쇠가 같고 쓰는 열쇠가 모두 있다', () => {
  const keys = (o, p = '') => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? keys(v, p + k + '.') : [p + k]));
  assert.deepEqual(keys(ko.p426).sort(), keys(en.p426).sort());
  const src = fs.readFileSync(new URL('../src/renderer/Tokens.jsx', import.meta.url), 'utf8');
  for (const d of [ko, en]) {
    const t = lookup(d);
    for (const u of ['day', 'week', 'month']) { assert.notEqual(t('p426.title.' + u), 'p426.title.' + u); assert.notEqual(t('p426.avg.' + u), 'p426.avg.' + u); }
    for (const m of src.matchAll(/t\('(p426\.[\w.]+)'/g)) if (!m[1].endsWith('.')) assert.notEqual(t(m[1]), m[1], m[1]);
  }
});

test('P426 CSS 불변식: 붙은 기둥(사람이 고른 N2) — 각진 끝, 칸을 거의 다 채움, 1px 나눔 선, 그래프 높이, 움직임 없음', () => {
  const css = fs.readFileSync(new URL('../src/renderer/styles.css', import.meta.url), 'utf8');
  const a = css.indexOf('/* P426:'), b = css.indexOf('/* P', a + 8);
  assert.ok(a > 0 && b > a);
  const blk = css.slice(a, b);
  const rule = (sel) => { const m = new RegExp('\\n' + sel.replace(/[.*+?^$()|[\]\\]/g, '\\$&') + ' \\{([^}]*)\\}').exec(blk); assert.ok(m, sel); return m[1]; };
  assert.match(rule('.mt-tok-plot'), /height: (\d+)px/);
  assert.ok(Number(/height: (\d+)px/.exec(rule('.mt-tok-plot'))[1]) >= 180, '옛 92px 납작 막대가 돌아오지 않게');
  for (const sel of ['.mt-tok-col', '.mt-tok-stack', '.mt-tok-stack > i', '.mt-tok-slot', '.mt-tok-col.zero']) assert.doesNotMatch(rule(sel), /border-radius/, sel + ': 둥근 끝 없음(사람 원문 "동글동글한 막대가 불편")');
  assert.match(rule('.mt-tok-col'), /width: calc\(100% - 2px\)/, '칸을 거의 다 채운다(1px 틈)');
  assert.match(rule('.mt-tok-chart.few .mt-tok-col'), /width: calc\(100% - 10px\)/);
  assert.match(rule('.mt-tok-stack > i + i'), /border-bottom: 1px solid/, '하네스 사이 1px 어두운 선');
  assert.doesNotMatch(rule('.mt-tok-stack'), /gap/, '쌓은 칸 사이 빈 틈 없음');
  assert.doesNotMatch(blk, /animation|transition/, '움직임 없음(줄이기 설정과 상관없이)');
  assert.doesNotMatch(css, /\.mt-tok-daily \{[^}]*height: 92px/, '옛 납작 막대');
  assert.ok(a < css.indexOf('/* P502:'), 'P502 꼬리 검사 앞');
});

test('P426 그래프 틀: 오른쪽 눈금·평균선·범례·값 상자, 시안 고르개는 남지 않는다', () => {
  const src = fs.readFileSync(new URL('../src/renderer/Tokens.jsx', import.meta.url), 'utf8');
  for (const s of ['mt-tok-yaxis', 'tokens-avg', 'tokens-legend', 'tokens-tip', 'ArrowLeft', 'Escape']) assert.ok(src.includes(s), s);
  assert.ok(src.indexOf('mt-tok-area') < src.indexOf('mt-tok-yaxis'), '눈금은 그래프 오른쪽');
  assert.doesNotMatch(src, /atrium\.p426\.variant|localStorage|VARIANT/);
});
