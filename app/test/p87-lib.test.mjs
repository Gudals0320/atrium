// P87 단위 시험: 휴대폰이면 늘 목록, 태블릿·데스크톱은 보드(lib/phone.js isPhoneDevice·firstView),
// 죽음 기록을 한 번만 알림(lib/crumbs.js reportId·crumbSent, 같은 기록을 두 번 세지 않음)
import test from 'node:test';
import assert from 'node:assert/strict';
import { isPhoneDevice, firstView, PHONE_MAX_WIDTH } from '../src/renderer/lib/phone.js';
import { parseCrumbs, bootDecide, crumbAlive, crumbLeave, crumbSent, chooseBoard, CRASH_WINDOW_MS } from '../src/renderer/lib/crumbs.js';

const json = (x) => JSON.parse(JSON.stringify(x)); // localStorage를 거친 것처럼

test('휴대폰이면 늘 목록, 태블릿·데스크톱 웹·PC 창은 보드', () => {
  assert.equal(firstView({ width: 393, height: 852, coarse: true }), 'list', 'iPhone 세로');
  assert.equal(firstView({ width: 852, height: 393, coarse: true }), 'list', 'iPhone 가로도 목록(가로 보드도 죽는다)');
  assert.equal(firstView({ width: PHONE_MAX_WIDTH, height: 932, coarse: true }), 'list', '큰 iPhone(경계)');
  assert.equal(firstView({ width: 412, height: 915, coarse: true }), 'list', 'Android 휴대폰');
  assert.equal(firstView({ width: 820, height: 1180, coarse: true }), 'board', 'iPad 세로');
  assert.equal(firstView({ width: 1180, height: 820, coarse: true }), 'board', 'iPad 가로');
  assert.equal(firstView({ width: 744, height: 1133, coarse: true }), 'board', 'iPad mini');
  assert.equal(firstView({ width: 1440, height: 900, coarse: false }), 'board', '데스크톱 웹');
  assert.equal(firstView({ width: 390, height: 844, coarse: false }), 'board', '마우스 창을 좁힌 것');
  assert.equal(firstView({ width: 0, height: 0, coarse: true }), 'board');
  assert.equal(isPhoneDevice(), false);
});

// ---- 죽음 기록은 한 번만 ----
test('죽음 기록: reportId(죽은 페이지의 부팅 시각), 알린 뒤에는 같은 기록을 다시 알리지도 세지도 않는다', () => {
  const t0 = 1_000_000;
  const a = bootDecide(parseCrumbs(null), t0); // 보드 부팅
  let s = json(crumbAlive(a.state, { view: 'board' }, t0 + 14000)); // 14초 살고 죽음(떠남 없음)
  const b = bootDecide(s, t0 + 20000);
  assert.equal(b.crashed, true); assert.equal(b.reportId, t0); assert.equal(b.report.up, 14000);
  // 알림이 받아들여짐 → sent. 이 기록(sent)은 다음 상태에도 남는다
  let s2 = json(crumbSent(b.state, b.reportId));
  assert.equal(parseCrumbs(JSON.stringify(s2)).sent, t0);
  s2 = json(crumbLeave(crumbAlive(s2, { view: 'list' }, t0 + 22000), t0 + 23000));
  assert.equal(s2.sent, t0, '살아 있음·떠남이 지우지 않는다');
  const c = bootDecide(s2, t0 + 30000);
  assert.equal(c.crashed, false); assert.equal(c.reportId, null);
  // 새 부팅 기록이 남지 못해(쓰기 실패 등) 죽은 페이지의 기록이 그대로 다시 읽혀도: 알렸으면 다시 알리지 않고 세지 않는다
  const stale = json({ ...s, sent: t0 });
  const d = bootDecide(stale, t0 + 40000);
  assert.equal(d.crashed, false); assert.equal(d.report, null); assert.equal(d.light, false);
  // 알리지 못한 채 같은 기록이 두 번 읽혀도 한 번만 센다(같은 시각을 두 번 넣지 않는다 → 1분 안에 두 번 죽음으로 가벼운 화면이 되지 않는다)
  const twice = bootDecide(json({ ...s, crashes: [t0 + 14000] }), t0 + 40000);
  assert.equal(twice.crashed, true); assert.equal(twice.light, false); assert.deepEqual(twice.state.crashes, [t0 + 14000]);
  // 진짜로 1분 안에 두 번 죽으면 그대로 가벼운 화면
  let x = json(crumbAlive(b.state, { view: 'board' }, t0 + 24000));
  const e = bootDecide(x, t0 + 26000);
  assert.ok(t0 + 24000 - (t0 + 14000) <= CRASH_WINDOW_MS);
  assert.equal(e.crashed, true); assert.equal(e.light, true); assert.equal(e.reportId, t0 + 20000);
  // 보드로 다시 열기(chooseBoard)도 sent를 지우지 않는다
  assert.equal(chooseBoard(json(crumbSent(e.state, e.reportId)), t0 + 30000).sent, t0 + 20000);
});
