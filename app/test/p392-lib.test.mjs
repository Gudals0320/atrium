// P392 창 단위 시험: PC 전체 CPU 100% 판 카드(판 세션이 아님, 보기 값, 우선순위 글), 걷은 CPU 설정 칸, 사전 열쇠.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { isPcCard, pcView, prioKey, PC_SID, badgeParts, whyParts } from '../src/renderer/lib/guard.js';
import { navOf, pagesOf } from '../src/renderer/lib/settings-nav.js';
import ko from '../src/renderer/locales/ko.js';
import en from '../src/renderer/locales/en.js';

const get = (dict, k) => k.split('.').reduce((o, p) => (o && typeof o === 'object' ? o[p] : undefined), dict);

test('PC 카드 가리기: 세션 ID @pc 또는 guard.scope pc, 폭주 카드는 아니다', () => {
  assert.equal(PC_SID, '@pc');
  assert.equal(isPcCard({ kind: 'guard', sessionId: '@pc' }), true);
  assert.equal(isPcCard({ kind: 'guard', sessionId: 's1', guard: { scope: 'pc' } }), true);
  assert.equal(isPcCard({ kind: 'guard', sessionId: 's1', guard: { kind: 'suspect' } }), false);
  assert.equal(isPcCard({ kind: 'decide', sessionId: '@pc' }), false);
  assert.equal(isPcCard(null), false);
});

test('PC 카드 보기 값: 이어지는 동안은 지금 값, 풀리는 중이면 eased, 가기는 판 세션일 때만', () => {
  const card = { guard: { scope: 'pc', pct: 100, ms: 60_000, top: [{ pid: 7, name: 'x.exe', cpuPct: 50, prio: 8, sessionId: null, session: null }] } };
  const live = { since: 1, ms: 180_000, pct: 99.6, top: [{ pid: 30, name: 'node.exe', cpuPct: 61, prio: 13, sessionId: 's1', session: 'w1' }] };
  const v = pcView(card, live, 99.6);
  assert.equal(v.min, 3); assert.equal(v.pct, 100); assert.equal(v.eased, false);
  assert.deepEqual(v.go, { sessionId: 's1', name: 'w1' });
  const e = pcView(card, { since: null, ms: null, pct: 70, top: [] }, 70);
  assert.equal(e.eased, true); assert.equal(e.pct, 70); assert.equal(e.top[0].pid, 7); assert.equal(e.go, null); // 판 밖만 → 가기 없음
  const old = pcView(card, null, null);
  assert.equal(old.min, 1); assert.equal(old.pct, 100); assert.equal(old.eased, false);
});

test('우선순위 글: Windows 기본 우선순위 → 사전 열쇠, 두 사전에 있다', () => {
  const m = { 4: 'low', 6: 'below', 8: 'normal', 10: 'above', 13: 'high', 24: 'realtime' };
  for (const [p, w] of Object.entries(m)) assert.equal(prioKey(Number(p)), 'p392.prio.' + w);
  assert.equal(prioKey(null), 'p392.prio.unknown');
  for (const d of [en, ko]) for (const w of [...Object.values(m), 'unknown']) assert.equal(typeof get(d, 'p392.prio.' + w), 'string', w);
});

test('P392 불변식: 세션 CPU 까닭은 배지·카드 글에 없고, CPU 설정 칸과 CPU 사전 열쇠가 없다', () => {
  assert.deepEqual(badgeParts({ kind: 'suspect', reasons: [{ type: 'cpu', pct: 300, ms: 1e6 }, { type: 'cpu', pct: 300, instant: true }] }), []);
  assert.deepEqual(whyParts({ reasons: [{ type: 'cpu', pct: 300, ms: 1e6 }, { type: 'mem', memMB: 4096 }] }).map((p) => p.key), ['guard.why.mem']);
  assert.ok(pagesOf(navOf({ sleepAfterMin: 30, guardDetect: true }, { launchers: [] }, false)).includes('resources'));
  const nav = fs.readFileSync(new URL('../src/renderer/lib/settings-nav.js', import.meta.url), 'utf8');
  const jsx = fs.readFileSync(new URL('../src/renderer/Guard.jsx', import.meta.url), 'utf8');
  for (const k of ['guardCpuPct', 'guardCpuMin', 'guardBgCpuMin']) { assert.doesNotMatch(nav, new RegExp(k)); assert.doesNotMatch(jsx, new RegExp(k)); }
  for (const d of [en, ko]) {
    for (const k of ['guard.badge.cpu', 'guard.why.cpu', 'guard.set.cpuPct', 'guard.set.cpuMin', 'guard.set.bgCpuMin', 'p348.badgeCpuNow', 'p348.whyCpuNow']) assert.equal(get(d, k), undefined, k);
    assert.doesNotMatch(get(d, 'guard.cardQ'), /CPU/);
    assert.doesNotMatch(get(d, 'p348.instantXHint'), /CPU/);
  }
});

test('사전: p392 열쇠가 en·ko 같다', () => {
  const keys = (o, p = '') => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? keys(v, p + k + '.') : [p + k])).sort();
  assert.deepEqual(keys(en.p392), keys(ko.p392));
  assert.match(ko.p392.reason, /처리량/);
  assert.match(en.p392.reason, /throughput/);
});
