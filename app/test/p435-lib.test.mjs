// P435 단위 시험: 토큰 사용량 쪽의 지워진 Codex 대화 몫(합계만)과 ChatGPT 계정 줄(lib/tokens-view.js), 두 사전
// - 합계만 있는 몫은 히트율·응답당 평균에 들지 않는다. 일별 막대에서는 따로 쌓는 이름(빗금 Codex 색)
// - 계정 합계는 기간마다 이 PC 날짜로 거꾸로 센 합(전체 = 평생), 값이 없으면 null(줄을 숨긴다)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { hitRate, perResponse, dailyBars, chartOf, kindLabelKey, kindColor, accountOf, sourceNotes, DELETED_SERIES } from '../src/renderer/lib/tokens-view.js';
import ko from '../src/renderer/locales/ko.js';
import en from '../src/renderer/locales/en.js';

const row = (o) => ({ n: 0, in: 0, out: 0, cr: 0, cw: 0, only: 0, sum: 0, s: 0, ...o });
const ymd = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const back = (now, n) => { const d = new Date(now); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - n); return ymd(d); };

test('P435 합계만 몫: 히트율·응답당 평균에 들지 않는다', () => {
  // 하네스 합: 입력 100, 캐시 읽기 900, 출력 50(응답 2) + 지워진 대화 10,000(합계만)
  const k = row({ n: 2, in: 100, cr: 900, out: 50, only: 10000, sum: 100 + 900 + 50 + 10000 });
  assert.equal(hitRate(k), 0.9);
  assert.equal(perResponse(k), Math.round(1050 / 2));
  assert.equal(perResponse(row({ n: 0, only: 5, sum: 5 })), null);
});

test('P435 일별 막대: 지워진 대화 몫은 따로 쌓고 이름은 사전에서', () => {
  const days = ['2026-11-30', '2026-12-01'];
  const st = { view: { daily: { days, kinds: { codex: [10, 20], [DELETED_SERIES]: [5, 0] } } } };
  const b = dailyBars(st, 'd7');
  const d0 = b.days.find((x) => x.day === '2026-11-30');
  assert.equal(d0.total, 15);
  assert.deepEqual(d0.parts.map((p) => p.kind).sort(), ['codex', DELETED_SERIES].sort());
  const c = chartOf(st, 'd7');
  assert.ok(c.kinds.includes(DELETED_SERIES));
  assert.equal(kindLabelKey(DELETED_SERIES), 'p435.deletedSeries');
  assert.equal(kindLabelKey('codex'), null);
  assert.match(kindColor(DELETED_SERIES), /kind-codex/);
});

test('P435 계정 합계: 기간 합, 전체 = 평생, 값이 없으면 null', () => {
  const now = Date.now();
  const st = { account: { at: now, lifetime: 1000, peakDaily: 300, daily: [{ day: back(now, 40), tokens: 300 }, { day: back(now, 10), tokens: 200 }, { day: back(now, 3), tokens: 100 }, { day: back(now, 0), tokens: 7 }] } };
  assert.equal(accountOf(st, 'today', now).sum, 7);
  assert.equal(accountOf(st, 'd7', now).sum, 107);
  assert.equal(accountOf(st, 'd30', now).sum, 307);
  assert.equal(accountOf(st, 'all', now).sum, 1000);
  assert.equal(accountOf(st, 'all', now).first, back(now, 40));
  assert.equal(accountOf({ account: null }, 'd7'), null);
  assert.equal(accountOf(null, 'd7'), null);
});

test('P435 출처 줄: Codex 보관·지워진 수, OmO 하위 작업 수', () => {
  const st = { view: { src: { codex: { status: 'ok', archived: 239, deleted: 297 }, omo: { status: 'ok', children: 65 }, agy: { status: 'ok' } } } };
  assert.deepEqual(sourceNotes(st, 'codex'), [{ key: 'archived', n: 239 }, { key: 'deleted', n: 297 }]);
  assert.deepEqual(sourceNotes(st, 'omo'), [{ key: 'children', n: 65 }]);
  assert.deepEqual(sourceNotes(st, 'agy'), []);
  assert.deepEqual(sourceNotes({}, 'codex'), []);
});

test('P435 두 사전: 같은 열쇠, 쪽이 쓰는 열쇠가 모두 있다', () => {
  const keys = (o, p = '') => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? keys(v, p + k + '.') : [p + k]));
  assert.deepEqual(keys(ko.p435).sort(), keys(en.p435).sort());
  const src = fs.readFileSync(new URL('../src/renderer/Tokens.jsx', import.meta.url), 'utf8') + fs.readFileSync(new URL('../src/renderer/lib/tokens-view.js', import.meta.url), 'utf8');
  const used = [...src.matchAll(/'(p435\.[\w.]+)'/g)].map((m) => m[1]).filter((k) => !k.endsWith('.'));
  const has = (d, k) => typeof k.split('.').reduce((o, p) => (o && typeof o === 'object' ? o[p] : undefined), d) === 'string';
  for (const k of used) { assert.ok(has(ko, k), 'ko ' + k); assert.ok(has(en, k), 'en ' + k); }
  for (const p of ['today', 'd7', 'd30', 'all']) { assert.ok(has(ko, 'p435.account.period.' + p)); assert.ok(has(en, 'p435.account.period.' + p)); }
  for (const s of ['archived', 'deleted', 'children']) { assert.ok(has(ko, 'p435.src.' + s)); assert.ok(has(en, 'p435.src.' + s)); }
  assert.match(ko.p435.account.note, /OmO, Hermes/); assert.match(en.p435.account.note, /OmO, Hermes/);
});
