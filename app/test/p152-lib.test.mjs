// P152·P153 단위 시험: 세션 맵이 같이 쓰는 셈(lib/mission-terr.js): 상태 칩, 확대 단계, 끌기·확대·맞춤, 누르기 뜻, 키, 카드 폭·높이, 사전 두 벌
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ZOOM, levelOf, zoomAt, wheelK, panBy, fitView, centerOn, pressIntent, viewKey, stepCard, chipCounts, cardWidth, cardHeight, CARD_MIN } from '../src/renderer/lib/mission-terr.js';
import en from '../src/renderer/locales/en.js';
import ko from '../src/renderer/locales/ko.js';

const R = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'renderer');
const read = (f) => fs.readFileSync(path.join(R, f), 'utf8');

test('P152: 상태 칩은 정한 차례로 0을 빼고', () => {
  assert.deepEqual(chipCounts(['rest', 'work', 'turn', 'work', 'done']), [{ tier: 'turn', n: 1 }, { tier: 'work', n: 2 }, { tier: 'rest', n: 1 }, { tier: 'done', n: 1 }]);
  assert.deepEqual(chipCounts([]), []);
});

test('P152: 확대 단계(멀리 < 60% ≤ 보통 ≤ 120% < 가까이)', () => {
  assert.equal(levelOf(0.3), 'far'); assert.equal(levelOf(0.59), 'far');
  assert.equal(levelOf(0.6), 'mid'); assert.equal(levelOf(1), 'mid'); assert.equal(levelOf(1.2), 'mid');
  assert.equal(levelOf(1.21), 'near'); assert.equal(levelOf(2.4), 'near');
});

test('P152: 끌기·확대 셈 — 마우스 아래 세계 점이 그대로, 범위 안', () => {
  const v = { k: 0.5, x: 100, y: -40 };
  const world = (vv, mx, my) => [(mx - vv.x) / vv.k, (my - vv.y) / vv.k];
  for (const [mx, my, k2] of [[300, 200, 1], [0, 0, 0.2], [1200, 700, 2]]) {
    const w0 = world(v, mx, my), v2 = zoomAt(v, mx, my, k2), w1 = world(v2, mx, my);
    assert.ok(Math.abs(w0[0] - w1[0]) < 1e-9 && Math.abs(w0[1] - w1[1]) < 1e-9);
  }
  assert.equal(zoomAt(v, 0, 0, 99).k, ZOOM.max);
  assert.equal(zoomAt(v, 0, 0, 0.0001).k, ZOOM.min);
  // 휠: 아래로 굴리면 작게, 위로 굴리면 크게, 줄 단위도
  assert.ok(wheelK(1, 100) < 1 && wheelK(1, -100) > 1);
  assert.ok(Math.abs(wheelK(1, 3, 1) - wheelK(1, 48, 0)) < 1e-12);
  assert.deepEqual(panBy(v, 10, -5), { k: 0.5, x: 110, y: -45 });
});

test('P152: 맞춤과 가운데로', () => {
  const b = { x: -100, y: 0, w: 4000, h: 2000 };
  const f = fitView(b, 1600, 900, { top: 80, pad: 40 });
  // 둘레가 위 줄 아래 칸 안에 들어가고 가운데
  const left = b.x * f.k + f.x, right = (b.x + b.w) * f.k + f.x, top = b.y * f.k + f.y, bot = (b.y + b.h) * f.k + f.y;
  assert.ok(left >= 39.9 && right <= 1560.1 && top >= 80 + 39.9 && bot <= 900 - 39.9);
  assert.ok(Math.abs((left + right) / 2 - 800) < 0.01);
  // 작은 둘레는 100% 위로 키우지 않는다
  assert.equal(fitView({ x: 0, y: 0, w: 100, h: 100 }, 1600, 900).k, 1);
  const c = centerOn(500, 300, 1, 1600, 900, { top: 80 });
  assert.equal(500 * c.k + c.x, 800); assert.equal(300 * c.k + c.y, 80 + 410);
});

test('P152: 빈 곳을 눌러도 닫히지 않는다(누르기 뜻과 덮개 코드)', () => {
  assert.equal(pressIntent({ dx: 0, dy: 0, onCard: false }), 'clear');
  assert.equal(pressIntent({ dx: 1, dy: 2, onCard: true }), 'pick');
  assert.equal(pressIntent({ dx: 4, dy: 3, onCard: true }), 'drag');
  for (const x of [false, true]) assert.notEqual(pressIntent({ onCard: x }), 'close');
  // 옛 "빈 곳 누르면 닫힘"(P32 onBackdrop)은 지웠다
  assert.ok(!/onBackdrop/.test(read('MissionLineage.jsx')));
  // 덮개를 닫는 길은 닫기 단추·Esc·M(main.jsx)만
  const terr = read('MissionLineage.jsx');
  const closes = terr.match(/setMissionOpen\(false\)/g) || [];
  assert.ok(closes.length >= 1);
  assert.ok(/'Escape'/.test(terr));
});

test('P152: 키(+ − 0, 화살표)와 카드 차례', () => {
  assert.deepEqual(viewKey('+'), { zoom: ZOOM.step });
  assert.deepEqual(viewKey('-'), { zoom: 1 / ZOOM.step });
  assert.deepEqual(viewKey('0'), { fit: true });
  assert.deepEqual(viewKey('ArrowLeft'), { pan: [120, 0] });
  assert.deepEqual(viewKey('ArrowDown', { shift: true }), { pan: [0, -360] });
  assert.equal(viewKey('x'), null);
  assert.equal(stepCard(['a', 'b', 'c'], 'c', 1), 'a');
  assert.equal(stepCard(['a', 'b', 'c'], 'a', -1), 'c');
  assert.equal(stepCard(['a', 'b'], null, 1), 'a');
  assert.equal(stepCard([], 'a', 1), null);
});

test('P153 r3·r6: 카드 폭은 이름 글자 수를 따르고(320~600), 높이는 내용을 따른다', () => {
  assert.equal(cardWidth([]), 320); assert.equal(cardWidth(['ab']), 320);
  assert.equal(cardWidth(['x'.repeat(20)]), Math.round(20 * 42 * 0.55 + 28)); assert.equal(cardWidth(['x'.repeat(80)]), 582, '24자까지만 맞춘다');
  assert.equal(cardHeight({ lastPrompt: 'short' }, 'work'), CARD_MIN);
  const long = { lastPrompt: 'a much longer task text that will wrap onto two lines', gitBranch: 'wt/long' };
  assert.ok(cardHeight(long, 'work') > CARD_MIN, '긴 일 글과 브랜치 줄이 있으면 카드가 높다');
  assert.ok(cardHeight({ lastPrompt: 'x' }, 'work', true) >= cardHeight({ lastPrompt: 'x' }, 'work'), '다른 워크스페이스에서 온 줄');
});

test('P152: 사전 두 벌에 같은 키', () => {
  const keys = (o, p = '') => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' && !('one' in v) ? keys(v, `${p}${k}.`) : [`${p}${k}`]));
  const a = keys(en.mmTerr), b = keys(ko.mmTerr);
  assert.ok(a.length > 5);
  assert.deepEqual(a.sort(), b.sort());
});
