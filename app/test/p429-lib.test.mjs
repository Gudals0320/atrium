// P429 창 셈 시험: 끝낸 카드의 자리표(같은 자리에 남아 다른 카드의 자리가 바뀌지 않는다), 되돌리기를 보일 때, 판 메서드 → 한 일, 두 사전의 새 말.
import test from 'node:test';
import assert from 'node:assert/strict';
import { decisionsOf, activeCards, withoutCard, withGone, addGone, canUndo, goneSessions, actOf, GONE_MS, GONE_ACTS } from '../src/renderer/lib/decisions.js';
import ko from '../src/renderer/locales/ko.js';
import en from '../src/renderer/locales/en.js';

// #964 때의 지금 목록(오래 기다린 것 먼저): #959, #960, #964
const cards = () => activeCards(decisionsOf([
  { id: 964, sessionId: 'head', question: '그래프 안?', options: ['A안 유지', '다른 안 선택'], createdAt: 300, auto: true },
  { id: 959, sessionId: 'peer', question: '@p504를 닫을까요?', options: ['닫는다', '그대로 둔다'], createdAt: 100 },
  { id: 960, sessionId: 'ind', question: '오타를 고칠지?', options: ['고치기', '그대로 두기'], createdAt: 200, auto: true },
]));

test('P429 불변식: 카드를 끝내도 다른 카드의 자리(차례)는 그대로', () => {
  const before = cards();
  assert.deepEqual(before.map((d) => d.id), [959, 960, 964]);
  // 고치기 전: 바로 빼면 #964가 둘째 자리로 올라온다(#964 잘못 누름의 까닭)
  assert.equal(withoutCard(before, 959).findIndex((d) => d.id === 964), 1);
  // 고친 뒤: 끝낸 카드 자리에 자리표가 남는다
  let gone = addGone([], { d: before[0], act: 'answer', answer: '닫는다', undo: false, sends: true, h: 120 });
  const after = withGone(withoutCard(before, 959), gone);
  assert.deepEqual(after.map((x) => x.d.id), [959, 960, 964]);
  assert.ok(after[0].gone && !after[1].gone && !after[2].gone);
  for (const id of [960, 964]) assert.equal(after.findIndex((x) => x.d.id === id), before.findIndex((d) => d.id === id), '다른 카드의 자리가 같다');
  // 두 장 연달아 끝내도 남은 카드 자리는 같다
  gone = addGone(gone, { d: before[1], act: 'answer', answer: '고치기', undo: true, sends: true, h: 140 });
  const after2 = withGone(withoutCard(withoutCard(before, 959), 960), gone);
  assert.equal(after2.findIndex((x) => x.d.id === 964), 2);
  // 새 카드는 끝에 붙는다(자리표 뒤)
  const more = activeCards(decisionsOf([...withoutCard(withoutCard(before, 959), 960), { id: 970, sessionId: 'x', question: 'q', createdAt: 400 }]));
  assert.deepEqual(withGone(more, gone).map((x) => x.d.id), [959, 960, 964, 970]);
  // 다시 열린 카드가 목록에 돌아오면 그 자리표는 빠진다(같은 카드가 두 번 보이지 않는다)
  const back = withGone(before, gone);
  assert.deepEqual(back.map((x) => x.d.id), [959, 960, 964]);
  assert.ok(back.every((x) => !x.gone));
  // 같은 카드를 다시 끝내면 자리표를 바꾼다
  assert.equal(addGone(gone, { d: before[1], act: 'ignore' }).filter((g) => g.d.id === 960).length, 1);
  assert.deepEqual([...goneSessions(gone)].sort(), ['ind', 'peer']);
  assert.equal(GONE_MS, 2000);
});

test('P429 되돌리기는 아직 세션에 가지 않은 답만', () => {
  const d = cards()[2];
  assert.equal(canUndo({ d, undo: true }), true, '판이 붙잡았다고 답함(휴대폰: 수를 모름)');
  assert.equal(canUndo({ d, undo: true }, { head: 1 }), true);
  assert.equal(canUndo({ d, undo: true }, { head: 0 }), false, '그 세션에 붙잡힌 답이 없다 = 실려 갔다');
  assert.equal(canUndo({ d, undo: true }, {}), false);
  assert.equal(canUndo({ d, undo: false }, { head: 1 }), false, '곧바로 보낸 답');
  assert.equal(canUndo({ d, undo: true, undone: true }, { head: 1 }), false, '되돌리는 중');
  assert.equal(canUndo(null), false);
});

test('P429 판 메서드 → 한 일(미루기·꺼내기는 자리표 없음)', () => {
  assert.equal(actOf('decision.answer', { answer: 'A' }), 'answer');
  assert.equal(actOf('decision.done', {}), 'did');
  assert.equal(actOf('decision.check', { ok: true }), 'ok');
  assert.equal(actOf('decision.check', { ok: false }), 'fail');
  assert.equal(actOf('decision.ignore', {}), 'ignore');
  assert.equal(actOf('decision.snooze', { until: 1 }), null);
  assert.equal(actOf('decision.raise', {}), null);
});

test('P429 두 사전의 새 말', () => {
  for (const L of [ko, en]) {
    for (const a of GONE_ACTS) assert.equal(typeof L.p429.act[a], 'string', a);
    for (const k of ['waiting', 'sent', 'undo', 'undoTitle', 'undoing', 'undone', 'undoneShort', 'undoFail']) assert.equal(typeof L.p429[k], 'string', k);
    assert.match(L.p429.act.answer, /\{answer\}/);
    assert.match(L.p429.undoFail, /\{error\}/);
  }
  assert.equal(ko.p429.undo, '되돌리기'); assert.equal(en.p429.undo, 'Undo');
});
