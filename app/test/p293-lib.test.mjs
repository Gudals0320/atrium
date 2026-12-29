// P293: 휴대폰 화면의 빠른 죽음 → 가볍게 열림, 살아남으면 보통, 죽음 보고
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCrumbs, bootDecide, crumbAlive, crumbLeave, crumbStep, reportOf, LITE_FAST_MS } from '../src/renderer/lib/crumbs.js';
import { crashInfo, crashLabel, CRASH_VIEWS } from '../../backend/src/web-crash.mjs';

const json = (s) => parseCrumbs(JSON.stringify(s));
// 휴대폰 페이지가 upMs 살다가 정상으로 떠나지 못함(iOS WebContent를 잃음)
function die(state, t, upMs, view = 'talks') { const s = crumbStep(state, 'paint', {}, t + 100); return json(crumbAlive(s, { view }, t + upMs)); }
const boot = (s, t) => bootDecide(s, t, { touch: true, phone: true });

test('휴대폰: 열린 지 몇 초 만에 죽으면 다음 열기는 가볍게, 살아남으면 다시 보통', () => {
  let t = 1e6;
  let d = boot(null, t);
  assert.equal(d.lite, false); assert.equal(d.state.cur.phone, true);
  // 3초 만에 죽음 → 가볍게
  let s = die(d.state, t, 3000); t += 8000;
  d = boot(s, t);
  assert.equal(d.crashed, true); assert.equal(d.lite, true, '빠른 죽음 → 가볍게'); assert.equal(d.state.cur.lite, true);
  // 가볍게 연 페이지도 빨리 죽으면 또 가볍게(보고에 lite)
  s = die(d.state, t, 2000); t += 8000;
  d = boot(s, t);
  assert.equal(d.lite, true); assert.equal(d.report.lite, true);
  // 가볍게 연 페이지가 정상으로 떠나면 다음은 보통
  s = json(crumbLeave(json(crumbAlive(d.state, { view: 'talks' }, t + 4000)), t + 5000)); t += 9000;
  d = boot(s, t);
  assert.equal(d.crashed, false); assert.equal(d.lite, false, '살아남음 → 보통');
});

test('휴대폰: 오래 쓰다 죽음(세션 화면 터미널 등)은 가볍게 열지 않는다, 가려진 채 죽음은 가벼운 보기를 잇지 않는다(P352)', () => {
  let t = 2e6;
  let d = boot(null, t);
  let s = die(d.state, t, LITE_FAST_MS + 60_000, 'session'); t += 200_000;
  d = boot(s, t);
  assert.equal(d.crashed, true); assert.equal(d.lite, false, '오래 산 뒤 죽음 → 보통');
  // 빠른 죽음 → 가볍게, 그 다음 페이지가 가려진 채 죽음 → 보통(P352: 예전에는 가볍게를 이어 가 풀리지 않았다)
  s = die(d.state, t, 1500); t += 5000;
  d = boot(s, t); assert.equal(d.lite, true);
  s = json({ ...d.state, cur: { ...d.state.cur, alive: t + 60_000, hidden: true } }); t += 120_000;
  d = boot(s, t);
  assert.equal(d.hidden, true); assert.equal(d.lite, false, '가려진 채 죽음은 가벼운 보기를 잇지 않는다'); assert.equal(d.why, 'hidden');
});

test('휴대폰: 보드 단계를 올리지 않고(목록에 끄는 것이 없다), 가벼운 화면 표시가 걸려 있으면 살아남을 때 푼다', () => {
  let t = 3e6;
  // 옛 기록: 단계 2, 가벼운 화면 표시(P87 뒤 휴대폰에는 "보드로 다시 열기"가 없어 풀리지 않던 것)
  let s = json({ v: 1, cur: { boot: t - 9000, alive: t - 7000, clean: false, light: true, mode: 'light', level: 2, phone: true }, crashes: [], light: true, retry: null, level: 2, ok: false, by: 'touch' });
  let d = boot(s, t);
  assert.equal(d.level, 2, '휴대폰 페이지의 죽음으로 단계를 올리지 않는다');
  assert.equal(d.lite, true, '빠른 죽음(2초) → 가볍게');
  s = die(d.state, t, 90_000); t += 100_000;
  d = boot(s, t);
  assert.equal(d.lite, false); assert.equal(d.light, false, '살아남은 휴대폰 페이지 → 가벼운 화면 표시를 푼다');
  assert.equal(d.level, 2);
  // 휴대폰이 아닌 페이지(태블릿 보드)는 지금 규칙(한 단계 가볍게)
  const tab = bootDecide(die(bootDecide(null, t, { touch: true }).state, t, 3000, 'board'), t + 9000, { touch: true });
  assert.equal(tab.lite, false); assert.equal(tab.level, 1);
});

test('PC 브라우저는 가볍게 열지 않는다', () => {
  const s = json({ v: 1, cur: { boot: 1000, alive: 3000, clean: false, mode: 'board', level: 0, phone: true }, crashes: [], light: false, retry: null, level: 0, ok: false, by: 'touch' });
  const d = bootDecide(s, 10_000, { touch: false });
  assert.equal(d.lite, false);
});

test('옛 창이 남긴 기록(phone 없음)은 휴대폰 화면 이름으로 알아본다: map·list', () => {
  const old = (view) => json({ v: 1, cur: { boot: 1000, alive: 3000, clean: false, mode: 'board', level: 0, view }, crashes: [], light: false, retry: null, level: 0, ok: false, by: 'touch' });
  for (const view of ['map', 'list']) { const d = boot(old(view), 10_000); assert.equal(d.lite, true, view); assert.equal(d.level, 0, view); }
});

test('죽음 보고: 첫 화면(talks)과 옛 창의 map, lite를 받는다', () => {
  for (const view of ['talks', 'map']) {
    assert.ok(CRASH_VIEWS.includes(view));
    const r = reportOf({ boot: 1000, alive: 4000, view, lite: true, dpr: 3 }, 9000);
    const c = crashInfo(r);
    assert.equal(c.view, view); assert.equal(c.lite, true); assert.equal(c.up, 3000);
    assert.match(crashLabel(c), new RegExp(view + ' .* lite'));
  }
});
