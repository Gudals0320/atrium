// P439 단위 시험: 답한 카드는 칸째 사라지고(P429·P438 자리표 걷음) 붙잡힌 답은 목록 위 붙잡힌 답 줄로(lib/decisions.js heldGroups·heldCardsOf·heldWhat),
// 목록 모양이 바뀐 직후의 누름 보호(guardBlocks·shapeKey, #964), 세션 맵 미니 창의 보는 카드(lib/map-todo.js popKey), 두 사전.
import test from 'node:test';
import assert from 'node:assert/strict';
import { decisionsOf, activeCards, withoutCard, heldGroups, heldCardsOf, heldWhat, shapeKey, guardBlocks, GUARD_MS } from '../src/renderer/lib/decisions.js';
import * as lib from '../src/renderer/lib/decisions.js';
import { todoItems, popKey } from '../src/renderer/lib/map-todo.js';
import ko from '../src/renderer/locales/ko.js';
import en from '../src/renderer/locales/en.js';
import fs from 'node:fs';

const T = (L) => (k, v = {}) => { const s = k.split('.').reduce((o, x) => (o ? o[x] : undefined), L); return String(s).replace(/\{(\w+)\}/g, (_, n) => String(v[n] ?? '')); };
// #964 때의 지금 목록(오래 기다린 것 먼저): #959, #960, #964
const cards = () => activeCards(decisionsOf([
  { id: 964, sessionId: 'head', question: '그래프 안?', options: ['A안 유지', '다른 안 선택'], createdAt: 300, auto: true },
  { id: 959, sessionId: 'peer', question: '@p504를 닫을까요?', options: ['닫는다', '그대로 둔다'], createdAt: 100 },
  { id: 960, sessionId: 'ind', question: '오타를 고칠지?', options: ['고치기', '그대로 두기'], createdAt: 200, auto: true },
]));
const keysOf = (groups, list) => [...groups.map((g) => `h:${g.sessionId}:${g.cards.map((c) => c.id).join(',')}`), ...list.map((d) => `d:${d.id}`)];

test('P439 불변식(#964): 모양이 바뀐 직후의 누름은 카드에 닿지 않는다', () => {
  const before = cards();
  const after = withoutCard(before, 959); // 답한 카드는 칸째 사라지고 #964가 둘째 자리로 올라온다(자리표 없음)
  assert.equal(after.findIndex((d) => d.id === 964), 1);
  const k1 = shapeKey(keysOf([], before));
  const k2 = shapeKey(keysOf(heldGroups({ peer: 1 }, { peer: [{ id: 959, kind: 'decide', act: 'answer', question: 'q', answer: '닫는다' }] }), after));
  assert.notEqual(k1, k2, '카드가 빠지고 붙잡힌 답 줄이 생기면 모양이 바뀐다');
  const changedAt = 10_000;
  assert.equal(GUARD_MS, 500);
  assert.equal(guardBlocks(changedAt + 0, changedAt), true);
  assert.equal(guardBlocks(changedAt + 4 * 1000 / 9 | 0, changedAt), true, '#964는 앞 답 뒤 몇백 ms 안의 누름이었다');
  assert.equal(guardBlocks(changedAt + GUARD_MS - 1, changedAt), true);
  assert.equal(guardBlocks(changedAt + GUARD_MS, changedAt), false, '보호가 끝나면 누른다');
  assert.equal(guardBlocks(changedAt - 1, changedAt), false, '모양이 바뀌기 전의 누름은 그대로');
  assert.equal(guardBlocks(changedAt, null), false, '처음 그린 목록(바뀐 적 없음)은 막지 않는다');
  assert.equal(shapeKey(keysOf([], after)), shapeKey(keysOf([], withoutCard(cards(), 959))), '같은 모양이면 같은 열쇠(다시 그려도 보호를 걸지 않는다)');
});

test('P439 답한 카드는 칸째 사라진다: 자리표 셈은 없다', () => {
  for (const k of ['withGone', 'addGone', 'canUndo', 'stubState', 'keepsStub', 'heldStubSessions', 'goneSessions', 'GONE_MS', 'GONE_ACTS']) assert.equal(k in lib, false, k);
  assert.equal(fs.existsSync(new URL('../src/renderer/lib/use-gone.js', import.meta.url)), false);
  const src = fs.readFileSync(new URL('../src/renderer/Decisions.jsx', import.meta.url), 'utf8') + fs.readFileSync(new URL('../src/renderer/MobileApp.jsx', import.meta.url), 'utf8') + fs.readFileSync(new URL('../src/renderer/MapTodo.jsx', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /decision-gone|mp-todo-gone|GoneRow|MpGone/);
});

test('P439 붙잡힌 답 줄: 세션마다 하나, 먼저 답한 세션 먼저, 옛 판(카드 모름)은 지금 보내기만', () => {
  const hc = heldCardsOf({ B: [{ id: 7, kind: 'check', act: 'fail', question: '보이나?', note: '안 보임', name: 'b' }], A: [{ id: 9, kind: 'decide', act: 'answer', question: 'q9', answer: '예' }, { id: 12, kind: 'do', act: 'did', question: 'q12' }], X: [{ bad: 1 }], Y: 'no' });
  assert.deepEqual(Object.keys(hc).sort(), ['A', 'B'], '틀린 줄은 버린다');
  const gs = heldGroups({ A: 2, B: 1, C: 3 }, hc, { B: 1 });
  assert.deepEqual(gs.map((g) => [g.sessionId, g.n, g.riding, g.cards.map((c) => c.id)]), [['B', 1, true, [7]], ['A', 2, false, [9, 12]], ['C', 3, false, []]]);
  assert.deepEqual(heldGroups({}, {}), [], '붙잡힌 답이 없으면 줄도 없다');
  assert.deepEqual(heldGroups({ A: 0 }, {}), []);
  assert.deepEqual(heldCardsOf(null), {});
  const t = T(ko);
  assert.equal(heldWhat(hc.A[0], t), '답함: 예');
  assert.equal(heldWhat(hc.A[1], t), '했음');
  assert.equal(heldWhat(hc.B[0], t), '안 됐다: 안 보임');
  assert.equal(heldWhat(hc.B[0], T(en)), "Doesn't work: 안 보임");
});

test('P439 세션 맵 미니 창: 붙잡힌 답 줄이 있으면 보던 카드가 빠져도 남은 카드를 보이고, 없으면 지금처럼 닫힌다', () => {
  const d = (id) => ({ id, sessionId: 'S', kind: 'decide', question: 'q' + id, options: [], createdAt: id });
  const items = todoItems([d(2)], [{ key: 'plan:1', ownerId: 'S' }], 'S');
  assert.equal(popKey(items, 'd:2', false), 'd:2', '보던 카드가 남아 있으면 그것');
  assert.equal(popKey(items, 'd:1', true), 'd:2', '답한 카드가 빠지고 붙잡힌 답이 있으면 남은 첫 카드');
  assert.equal(popKey(items, 'd:1', false), null, '붙잡힌 답이 없으면(곧바로 보냄·무시·미루기) 닫는다');
  assert.equal(popKey([], 'd:1', true), null, '카드가 없으면 붙잡힌 답 줄만');
  assert.equal(popKey(todoItems([d(1), d(2)], [], 'S'), 'd:1', true), 'd:1', '되돌려 카드가 돌아오면 그 카드');
});

test('P439 두 사전', () => {
  for (const L of [ko, en]) {
    assert.match(L.p439.waitingN, /\{n\}/);
    for (const k of ['waiting', 'undo', 'undoTitle', 'undoing', 'undone', 'undoneShort', 'undoFail']) assert.equal(typeof L.p429[k], 'string', k);
    for (const a of ['answer', 'did', 'ok', 'fail']) assert.equal(typeof L.p429.act[a], 'string', a);
    assert.ok(L.p438.sending && L.p438.sendTitle && L.autoDecisions.sendNow);
  }
  assert.equal(ko.p439.waitingN.replace('{n}', '2'), '아직 세션에 가지 않은 답 2개');
});
