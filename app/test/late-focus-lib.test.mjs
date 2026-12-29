// 늦게 오는 터미널 초점(lib/late-focus.js): 사람이 초점을 옮겼으면 주지 않는다
import test from 'node:test';
import assert from 'node:assert/strict';
import { movedAway } from '../src/renderer/lib/late-focus.js';

test('사람이 초점을 옮겼는지: 다른 요소, 다른 곳 누르기, 있던 입력칸에 이어 치기', () => {
  const body = {}, row = {}, bar = { field: true }, term = { node: true }, base = { since: 100, body, inside: (e) => !!(e && e.node), isField: (e) => !!e.field };
  const m = (x) => movedAway({ ...base, ...x });
  assert.equal(m({ active: body, from: row }), false); assert.equal(m({ active: null, from: null }), false);
  assert.equal(m({ active: row, from: row }), false, '누른 줄에 그대로'); assert.equal(m({ active: term, from: row }), false, '이미 그 터미널');
  assert.equal(m({ active: bar, from: row }), true, '명령 바로 옮겼다'); assert.equal(m({ active: {}, from: row }), true, '다른 단추로 옮겼다');
  assert.equal(m({ active: bar, from: bar, typedAt: 90 }), false, '누르기 전에 치던 칸'); assert.equal(m({ active: bar, from: bar, typedAt: 130 }), true, '그 뒤로도 치고 있다');
  assert.equal(m({ active: body, from: row, down: { at: 150, el: {} } }), true, '빈 곳을 눌렀다'); assert.equal(m({ active: body, from: row, down: { at: 150, el: term } }), false); assert.equal(m({ active: body, from: row, down: { at: 90, el: row } }), false, '그 누름 자체');
});
