// P438 단위 시험: 할 일 카드 자리표의 [되돌리기][지금 보내기](lib/decisions.js stubState·keepsStub·heldStubSessions, lib/map-todo.js withHeldStubs)와 두 사전.
import test from 'node:test';
import assert from 'node:assert/strict';
import { stubState, keepsStub, heldStubSessions, withGone, canUndo } from '../src/renderer/lib/decisions.js';
import { todoItems, todoAfter, withHeldStubs } from '../src/renderer/lib/map-todo.js';
import ko from '../src/renderer/locales/ko.js';
import en from '../src/renderer/locales/en.js';

const card = (id, sid = 'S', at = id) => ({ id, sessionId: sid, kind: 'decide', question: 'q' + id, options: ['a'], createdAt: at });
const stub = (d, o = {}) => ({ d, act: 'answer', answer: 'a', undo: true, sends: true, h: 120, ...o });

test('두 단추는 붙잡힌 답에만: 판이 붙잡았다고 했고 그 세션에 붙잡힌 수가 남아 있을 때', () => {
  assert.equal(stubState(stub(card(1)), { S: 1 }), 'held');
  assert.equal(stubState(stub(card(1)), null), 'held', '수를 모르는 옛 판이면 판의 답(undo)만 본다');
  assert.equal(stubState(stub(card(1), { undo: false }), { S: 1 }), 'sent', '곧바로 보낸 답은 단추 없이 보냄');
  assert.equal(stubState(stub(card(1), { undo: false, sends: false, act: 'ignore' }), {}), null, '무시는 아무것도 없다');
  assert.equal(stubState(stub(card(1), { undo: false, sends: false, act: 'did' }), {}), null, '기록만 하는 했음');
});

test('넣은 뒤 되돌리기 없음: 판의 붙잡힌 수가 0이면(지금 보내기·실려 감) 보냄', () => {
  assert.equal(stubState(stub(card(1)), {}), 'sent');
  assert.equal(stubState(stub(card(1)), { S: 0 }), 'sent');
  assert.equal(canUndo(stub(card(1)), {}), false);
  assert.equal(stubState(stub(card(1), { undo: false }), { S: 3 }), 'sent', '지금 보내기가 끝나면(undo false) 다른 답이 붙잡혀도 이 자리표는 보냄');
});

test('보내는 중에는 단추를 잠근 상태(sending), 되돌리는 중은 undoing이 먼저', () => {
  assert.equal(stubState(stub(card(1), { sending: true }), { S: 1 }), 'sending');
  assert.equal(stubState(stub(card(1), { sending: true }), {}), 'sending', '판의 수가 먼저 0이 되어도 보내기가 끝날 때까지 잠근다');
  assert.equal(stubState(stub(card(1), { undone: true }), { S: 1 }), 'undoing');
});

test('접힘: 단추가 있는 자리표만 남기고, 보내거나 되돌리면 접힌다', () => {
  assert.equal(keepsStub(stub(card(1)), { S: 1 }), true);
  assert.equal(keepsStub(stub(card(1), { sending: true }), { S: 1 }), true);
  assert.equal(keepsStub(stub(card(1)), {}), false);
  assert.equal(keepsStub(stub(card(1), { undone: true }), { S: 1 }), false);
  assert.equal(keepsStub(stub(card(1), { undo: false }), { S: 1 }), false);
});

test('단추가 있는 자리표의 세션만 모은 답 줄을 감춘다(아래 카드가 밀리지 않게)', () => {
  const gone = [stub(card(1, 'A')), stub(card(2, 'B'), { undo: false }), stub(card(3, 'C'), { act: 'ignore', undo: false, sends: false })];
  assert.deepEqual([...heldStubSessions(gone, { A: 1, B: 1, C: 2 })], ['A']);
});

test('아래 카드 자리 그대로: 자리표는 끝낸 카드 자리(오래 기다린 것 먼저)에 남는다', () => {
  const cards = [card(2), card(3)];
  const m = withGone(cards, [stub(card(1))]);
  assert.deepEqual(m.map((x) => [x.d.id, !!x.gone]), [[1, true], [2, false], [3, false]]);
});

test('세션 맵 미니 창: 붙잡힌 답의 자리표가 카드 자리에 남아 창이 닫히지 않고, 보내면 빠진다', () => {
  const left = [card(2, 'S', 20)];
  const items = todoItems(left, [{ key: 'plan:1', ownerId: 'S' }], 'S');
  const g1 = stub(card(1, 'S', 10));
  const w = withHeldStubs(items, [g1], { S: 1 }, 'S');
  assert.deepEqual(w.map((x) => x.key), ['d:1', 'd:2', 'plan:1'], '오래 기다린 것 먼저, 레인 카드는 뒤');
  assert.equal(todoAfter(w, 'd:1'), 'd:1', '답한 카드 key가 남아 창이 열린 채');
  assert.equal(w[0].gone, g1);
  assert.deepEqual(withHeldStubs(items, [g1], {}, 'S').map((x) => x.key), ['d:2', 'plan:1'], '보낸 뒤에는 빠진다');
  assert.equal(todoAfter(withHeldStubs([], [g1], {}, 'S'), 'd:1'), null, '남은 카드가 없으면 지금처럼 닫힌다');
  assert.deepEqual(withHeldStubs([], [stub(card(5, 'T'))], { T: 1 }, 'S'), [], '다른 세션의 자리표는 넣지 않는다');
  assert.deepEqual(withHeldStubs([], [stub(card(1), { act: 'ignore', undo: false, sends: false })], { S: 1 }, 'S'), [], '단추 없는 자리표는 넣지 않는다');
  assert.deepEqual(withHeldStubs([{ key: 'd:1', d: card(1) }], [g1], { S: 1 }, 'S').map((x) => x.key), ['d:1'], '되돌려 카드가 돌아오면 카드만');
  assert.equal(withHeldStubs([{ key: 'd:1', d: card(1) }], [g1], { S: 1 }, 'S')[0].gone, undefined);
});

test('두 사전: 지금 보내기·되돌리기·보내는 중 글이 있다', () => {
  for (const L of [ko, en]) {
    assert.ok(L.p438 && L.p438.sending && L.p438.sendTitle);
    assert.ok(L.autoDecisions.sendNow && L.p429.undo && L.p429.waiting && L.p429.sent);
  }
  assert.equal(ko.autoDecisions.sendNow, '지금 보내기');
  assert.equal(ko.p429.undo, '되돌리기');
});
