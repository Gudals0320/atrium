// P414 단위 시험: Claude 요금제·Fable 주간의 보임(사람 결정 2026-12-01 "알약은 지금처럼, Fable은 펼침과 atrium usage에만"),
// 휴대폰 간소 페이지(P353 MobileApp)의 위쪽 줄 사용량 알약(값이 있으면 보인다: mobile-store가 받고 머리줄이 그린다)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { pillLine, pillOf, remainingOf, repPart, shownWindows, windowLabel } from '../src/renderer/lib/usage.js';
import ko from '../src/renderer/locales/ko.js';
import en from '../src/renderer/locales/en.js';

const NOW = Date.parse('2026-12-01T04:20:00Z');
const H = 3600000;
const claude = { provider: 'claude', source: 'statusline', at: NOW, plan: 'Max 20x', windows: [{ id: 'week', usedPct: 70, resetsAt: NOW + 40 * H }, { id: 'week:Fable', usedPct: 95, resetsAt: NOW + 40 * H }] };
const view = { providers: { claude, codex: null, agy: null } };
const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');

test('P414 알약은 지금처럼(5h·주간만): Fable 주간은 알약 칸·알약 값·색·남은 양·휴대폰 대표 값에 들지 않는다', () => {
  assert.deepEqual(pillLine(view, NOW).parts[0].wins.map((w) => w.id), ['week']);
  assert.equal(pillLine(view, NOW).level, 'warn', 'Fable 95%여도 알약 색은 주간 70% 것');
  assert.equal(pillOf(view, NOW).parts[0].pct, 70);
  assert.equal(remainingOf(view, 'claude', NOW).pct, 30);
  assert.equal(repPart(view, 'claude', NOW).pct, 70);
});

test('P414 펼침(PC·휴대폰 같은 ProviderBlock)에는 Fable 주간이 늘 보이고 이름은 주간 (Fable)', () => {
  assert.deepEqual(shownWindows('claude', claude, { all: true }).map((w) => w.id), ['week', 'week:Fable']);
  assert.equal(windowLabel('week:Fable', (k) => k.split('.').reduce((o, x) => o[x], ko)), '주간 (Fable)');
  assert.equal(windowLabel('week:Fable', (k) => k.split('.').reduce((o, x) => o[x], en)), en.usage.win.week + ' (Fable)');
  const src = read('../src/renderer/Usage.jsx');
  assert.match(src, /shownWindows\(k, e, \{ all: true \}\)/, '펼침은 모든 창');
  assert.match(src, /e\.plan && <span className="mt-usage-plan">\{e\.plan\}<\/span>/, '펼침 머리에 요금제');
});

test('P414 불변식: 휴대폰 간소 페이지 머리줄에 사용량 알약이 있고, 값은 phone.subscribe·usage.updated로 mobile-store에 온다', () => {
  const app = read('../src/renderer/MobileApp.jsx');
  assert.match(app, /<UsagePill compact view=\{usage\} \/>/);
  assert.match(app, /useMobile\(\(m\) => m\.usage\)/);
  assert.equal((read('../src/renderer/MobileTalks.jsx').match(/<UsagePill compact view=\{usage\} \/>/g) || []).length, 2, '"내 대화"의 대화 화면과 하위의 쪽 머리에도');
  const ms = read('../src/renderer/mobile-store.js');
  assert.match(ms, /api\.on\('usage\.updated'/);
  assert.match(ms, /if \(r\.usage !== undefined\) state\.usage/);
  const u = read('../src/renderer/Usage.jsx');
  assert.match(u, /const v = view !== undefined \? view : boardV;/);
  const css = read('../src/renderer/mobile.css');
  for (const sel of ['.mt-mp-head .mt-cp.usage', '.mt-mp .mt-usage-list', '.mt-mp .mt-usage-plan', '.mt-mp .mt-usage-win']) assert.ok(css.includes(sel), sel);
});

test('P414 사용량 직접 묻기 안내(두 사전): 세션이 없어도, Claude는 6시간마다도·펼칠 때, 요금제는 뜰 때와 6시간마다', () => {
  assert.match(ko.usageProbe.hint, /세션이 없어도/); assert.match(ko.usageProbe.hint, /Claude는 6시간마다도/); // usage-rework
  assert.match(ko.usageProbe.hint, /요금제/);
  assert.match(en.usageProbe.hint, /even with no session open/); assert.match(en.usageProbe.hint, /Claude also every 6 hours/); // usage-rework
  assert.match(en.usageProbe.hint, /plan/);
});
