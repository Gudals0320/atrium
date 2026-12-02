// P436: 받는 이 없이 보낸 글은 거절하지 않고 판 가운데에 가장 가까운 세션으로 간다(lib/gaze-pick.js sendPick, lib/cmd-input.js sendLine)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { sendPick, gazePick, canReceive } from '../src/renderer/lib/gaze-pick.js';
import { sendLine } from '../src/renderer/lib/cmd-input.js';
import { steerTargets, steerParam } from '../src/renderer/lib/steer.js';
import { recipients } from '../src/renderer/lib/cmd-input.js';
import en from '../src/renderer/locales/en.js';
import ko from '../src/renderer/locales/ko.js';

const screen = { width: 1600, height: 1000 };
const N = (id, x, y, w = 800, h = 500) => ({ id, name: id, x, y, w, h });
const at = (cx, cy, zoom = 1) => ({ x: screen.width / 2 - cx * zoom, y: screen.height / 2 - cy * zoom, zoom });

test('태그 없음 → 가운데 세션', () => {
  const nodes = [N('a', 0, 0), N('b', 2000, 0)];
  assert.deepEqual(sendPick({ nodes, view: at(400, 250), screen }), { id: 'a', name: 'a', by: 'centre' });
  const r = sendLine('run the tests', { pick: () => sendPick({ nodes, view: at(2400, 250), screen }) });
  assert.deepEqual(r, { line: '@b run the tests', picked: { name: 'b', by: 'centre' } });
});

test('@태그·@all은 그대로(고르지 않는다)', () => {
  let asked = 0;
  const pick = () => { asked++; return { name: 'a' }; };
  assert.deepEqual(sendLine('  @b hi ', { pick }), { line: '@b hi', picked: null });
  assert.deepEqual(sendLine('@all hi', { pick }), { line: '@all hi', picked: null });
  assert.deepEqual(sendLine('@b @c hi', { pick }), { line: '@b @c hi', picked: null });
  assert.equal(asked, 0);
});

test('고를 세션 없음 → 보내지 않는다(빈 판, 화면 밖, 셸만)', () => {
  assert.equal(sendPick({ nodes: [], view: at(0, 0), screen }), null);
  assert.equal(sendPick({ nodes: [N('a', 5000, 5000)], view: at(0, 0), screen }), null, '화면 밖');
  assert.deepEqual(sendLine('hi', { pick: () => null }), { error: 'none' });
  assert.deepEqual(sendLine('   ', { pick: () => ({ name: 'a' }) }), { error: 'empty' });
  // 셸·끝난 세션은 후보로 넘기지 않는다(GazeTag.jsx receivers가 canReceive로 거른다)
  assert.equal(canReceive({ kind: 'shell', state: 'idle' }), false);
  assert.equal(canReceive({ kind: 'claude', state: 'exited' }), false);
  assert.equal(canReceive({ kind: 'claude', state: 'sleeping' }), true, '잠든 세션은 판이 깨워 넣는다');
});

test('세션 맵이 열린 동안은 지금처럼 거절(판 화면이 없다)', () => {
  let asked = 0;
  assert.deepEqual(sendLine('hi', { missionOpen: true, pick: () => { asked++; return { name: 'a' }; } }), { error: 'map' });
  assert.equal(asked, 0);
  assert.deepEqual(sendLine('@a hi', { missionOpen: true }), { line: '@a hi', picked: null });
});

test('미리 채우기와 달리 비우지 않는다: 둘이 비슷, 멀리 축소, 짧은 변 35% 밖', () => {
  const two = [N('a', 0, 0), N('b', 900, 0)];
  const gap = at(850, 250, 0.8);
  assert.equal(gazePick({ nodes: two, view: gap, screen }), null);
  const p = sendPick({ nodes: two, view: gap, screen });
  assert.ok(p && ['a', 'b'].includes(p.id));
  // 정확히 같은 거리·크기면 노드 가운데가 화면 가운데에 가까운 쪽, 그래도 같으면 늘 같은 답
  assert.deepEqual(sendPick({ nodes: two, view: gap, screen }), p);
  const far = at(2000, 2000, 0.1);
  assert.equal(gazePick({ nodes: two, view: far, screen }), null);
  assert.ok(sendPick({ nodes: two, view: far, screen }), '멀리 축소여도 보이면 고른다');
  const lone = [N('a', 0, 0, 400, 300)];
  assert.equal(gazePick({ nodes: lone, view: at(-400, 150), screen }), null);
  assert.equal(sendPick({ nodes: lone, view: at(-400, 150), screen }).id, 'a', '가까운 것이 멀어도 보이면 그것');
});

test('가장 가까운 세션: 가운데를 품은 노드 > 가까운 노드 > 먼 노드', () => {
  const nodes = [N('far', 1400, 0, 300, 300), N('near', 600, 0, 300, 300), N('mid', 0, 0, 400, 300)];
  assert.equal(sendPick({ nodes, view: at(200, 150), screen }).id, 'mid');
  assert.equal(sendPick({ nodes, view: at(540, 150), screen }).id, 'near'); // 가운데 540: near까지 60, mid까지 140
  // 둘 다 짧은 변 35% 밖이면 가까운 쪽
  const out = [N('x', 0, 0, 100, 100), N('y', 1300, 0, 100, 100)];
  assert.equal(sendPick({ nodes: out, view: at(800, 50), screen }).id, 'y'); // y까지 500, x까지 700
  assert.equal(sendPick({ nodes: out, view: at(600, 50), screen }).id, 'x'); // x까지 500, y까지 700
});

test('불변식: 미리 채우기(시선 태그)가 고르는 장면에서는 보낼 때도 같은 세션', () => {
  const nodes = [N('a', 0, 0), N('b', 900, 0), N('c', 0, 700), N('d', 2000, 1500, 600, 400)];
  let same = 0;
  for (let cx = -400; cx <= 2800; cx += 160) for (let cy = -300; cy <= 2100; cy += 160) for (const z of [0.3, 0.6, 1, 1.5]) {
    const view = at(cx, cy, z);
    const g = gazePick({ nodes, view, screen });
    if (!g) continue;
    assert.equal(sendPick({ nodes, view, screen }).id, g.id, JSON.stringify({ cx, cy, z }));
    same++;
  }
  assert.ok(same > 50, String(same));
});

test('누른 세션이 화면에 보이면 그것, 화면 밖이면 가운데 세션', () => {
  const nodes = [N('a', 0, 0), N('b', 900, 0)];
  assert.deepEqual(sendPick({ nodes, view: at(1300, 250, 0.8), screen, clicked: 'a' }), { id: 'a', name: 'a', by: 'click' });
  assert.deepEqual(sendPick({ nodes, view: at(5000, 250, 1), screen, clicked: 'a' }), null, '둘 다 화면 밖');
  const wide = [N('a', -3000, 0), N('b', 900, 0)];
  assert.deepEqual(sendPick({ nodes: wide, view: at(1300, 250), screen, clicked: 'a' }), { id: 'b', name: 'b', by: 'centre' });
  // 누른 세션이 받을 수 없는 세션(목록에 없음)이면 가운데 세션
  assert.equal(sendPick({ nodes, view: at(1300, 250), screen, clicked: 'shell-1' }).id, 'b');
});

test('Ctrl+Enter는 스티어링 그대로: 고른 세션을 붙인 글로 스티어링 받는 세션을 센다', () => {
  const sessions = [{ name: 'a', kind: 'claude', hooked: true, sessionId: 'a' }, { name: 's', kind: 'shell', sessionId: 's' }];
  const r = sendLine('look again', { pick: () => ({ name: 'a', by: 'centre' }) });
  const to = steerTargets(recipients(r.line, sessions), sessions);
  assert.deepEqual(steerParam(true, to), { steer: true });
  assert.deepEqual(steerParam(false, to), {});
  // 태그 없는 글로 세면 아무도 없다(예전에 쓰던 계산을 그대로 쓰면 스티어링이 빠진다)
  assert.deepEqual(steerParam(true, steerTargets(recipients('look again', sessions), sessions)), {});
});

test('CommandBar: 보내기가 sendLine을 거치고 고른 세션으로 스티어링을 센다(글자 확인)', () => {
  const src = fs.readFileSync(new URL('../src/renderer/CommandBar.jsx', import.meta.url), 'utf8');
  assert.ok(!src.includes("if (!/^@\\S/.test(line)) { toast(t('cmd.needTarget')"), '예전 거절 줄이 없다');
  assert.ok(/sendLine\(cur, \{ missionOpen: getState\(\)\.missionOpen, pick: pickNow \}\)/.test(src));
  assert.ok(/steerParam\(steerRef\.current\.on \|\| !!opts\.steer, to\)/.test(src));
  assert.ok(/send\(\{ steer: e\.ctrlKey \|\| e\.metaKey \}\)/.test(src), 'Ctrl+Enter = 스티어링 그대로');
  const gz = fs.readFileSync(new URL('../src/renderer/GazeTag.jsx', import.meta.url), 'utf8');
  const i = gz.indexOf("addEventListener('sendpick'"), j = gz.indexOf('isCoarse()) return undefined');
  assert.ok(i > 0 && j > 0 && i < j, 'sendpick은 손가락 화면 확인 앞의 따로 된 효과에서 답한다');
});

test('두 사전: 보낸 곳·고를 세션 없음 글', () => {
  for (const d of [en, ko]) {
    for (const k of ['sentCentre', 'sentClicked', 'noneInView']) assert.ok(d.cmdPick && typeof d.cmdPick[k] === 'string' && d.cmdPick[k].length > 5, k);
    assert.ok(d.cmdPick.sentCentre.includes('@{name}') && d.cmdPick.sentClicked.includes('@{name}'));
  }
});
