// 화면의 움직임이 판 설정 workLight를 따른다(lib/motion.js). 사용자의 PC는 늘 prefers-reduced-motion: reduce라 그것만 보고 멈추면 안 된다
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { isStill } from '../src/renderer/lib/motion.js';
import { settleMs, settleEase, easeOut, glideMs, NAMES_HOLD_MS, NAMES_OUT_MS } from '../src/renderer/lib/my-talks.js';

const doc = (mode) => ({ documentElement: { dataset: mode ? { workLight: mode } : {} } }), media = (on) => () => ({ matches: on });
const read = (f) => fs.readFileSync(new URL('../src/renderer/' + f, import.meta.url), 'utf8');

test('켬(값이 없을 때도)은 운영체제가 줄여도 움직이고, 따름은 운영체제를 따르고, 끔은 늘 멈춘다', () => {
  for (const reduce of [true, false]) {
    assert.equal(isStill(doc('on'), media(reduce)), false); assert.equal(isStill(doc(null), media(reduce)), false);
    assert.equal(isStill(doc('system'), media(reduce)), reduce); assert.equal(isStill(doc('off'), media(reduce)), true);
  }
  assert.equal(isStill(null, null), false); assert.equal(isStill(doc('system'), null), false);
});

test('내 대화의 화면은 운영체제의 움직임 줄이기만 보고 멈추지 않는다', () => {
  for (const f of ['MyTalks.jsx', 'MobileTalks.jsx']) assert.ok(!/prefers-reduced-motion/.test(read(f)), f);
  for (const f of ['my-talks.css', 'mobile-talks.css', 'talk-common.css']) for (const m of read(f).matchAll(/@media \(prefers-reduced-motion: reduce\) \{\s*(\S+)/g)) assert.equal(m[1], 'html[data-work-light="system"]', f);
});

test('휴대폰은 읽기 전과 못 읽을 때 기기의 움직임 줄이기를 따르고, 열 때 판 설정을 한 번 읽는다', () => {
  const s = read('mobile-store.js'); assert.match(s, /applyWorkLight\(\{ workLight: 'system' \}\)/); assert.match(s, /api\.call\('settings\.get'\)/); assert.match(s, /putSync\(r\); readLight\(\);/);
});

test('놓은 뒤: 반 칸에서 한 칸까지 300~380ms, 멀면 더 길게. 이름은 선 뒤 머물다 옅어진다', () => {
  assert.equal(settleMs(0.5), 340); assert.equal(settleMs(1), 380); assert.ok(settleMs(0.05) >= 300); assert.equal(settleMs(-0.5), 340); assert.equal(settleMs(4), glideMs(4)); assert.equal(settleMs(99), 520);
  let last = 0; for (let k = 0; k <= 1.0001; k += 0.05) { const v = settleEase(Math.min(1, k)); assert.ok(v >= last && v <= 1, '되튀지 않는다'); assert.ok(v <= easeOut(Math.min(1, k)) + 1e-9, '처음이 덜 급하다'); last = v; }
  assert.equal(settleEase(1), 1); assert.equal(NAMES_HOLD_MS, 450);
  const css = read('my-talks.css'), s = Number((/data-names="out"\] \.mt-tk-big \{ opacity: 0; transition: opacity ([\d.]+)s/.exec(css) || [])[1]) * 1000; assert.ok(NAMES_OUT_MS >= s && NAMES_OUT_MS <= s + 40, '표시는 다 옅어진 뒤에 뗀다');
});
