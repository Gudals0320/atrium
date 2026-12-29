// "내 대화"의 손님 칸(lib/talk-guests.js): 끼는 자리, 바꾸기와 닫기, 두 줄에서 부모와 갈리지 않기
import test from 'node:test';
import assert from 'node:assert/strict';
import { withGuests, guestChain, setGuest, hostOf, guestLayout } from '../src/renderer/lib/talk-guests.js';
import { talkLayout } from '../src/renderer/lib/my-talks.js';

const S = (id, x) => ({ sessionId: id, name: id, state: 'ready', ...x }), row = (id, g = null) => ({ s: S(id, { channel: true }), group: g });
const map = (...l) => new Map(l.map((s) => [s.sessionId, s])), names = (r) => r.map((x) => x.s.sessionId).join();

test('손님은 부모 바로 오른쪽에, 손님의 손님은 그 오른쪽에. 그룹은 부모의 것', () => {
  const g = { id: 'g' }, rows = [row('a', g), row('b'), row('c')], ses = map(S('m'), S('w'), S('x'));
  assert.equal(withGuests(rows, new Map(), ses), rows, '없으면 그대로'); const r = withGuests(rows, new Map([['a', { id: 'm' }], ['m', { id: 'w' }], ['c', { id: 'x' }]]), ses);
  assert.equal(names(r), 'a,m,w,b,c,x'); assert.deepEqual(r.map((x) => (x.host ? x.host.sessionId : null)), [null, 'a', 'm', null, null, 'c']); assert.equal(r[2].group, g);
});
test('★가 된 손님은 끼지 않고, 끝난 손님은 마지막 요약으로 남는다', () => {
  assert.equal(names(withGuests([row('a'), row('b')], new Map([['a', { id: 'b' }]]), map())), 'a,b');
  const r = withGuests([row('a')], new Map([['a', { id: 'x', last: S('x', { name: '옛 이름', state: 'working' }) }]]), map())[1]; assert.deepEqual([r.gone, r.s.state, r.s.name], [true, 'exited', '옛 이름']);
  assert.equal(withGuests([row('a')], new Map([['a', { id: 'x', last: S('x') }]]), map(S('x', { state: 'exited' })))[1].gone, true);
  assert.equal(names(withGuests([row('a')], new Map([['a', { id: 'x' }], ['x', { id: 'y' }], ['y', { id: 'x' }]]), map(S('x'), S('y')))), 'a,x,y', '맴돌지 않는다');
});
test('부모마다 하나: 바꾸면 그 손님이 연 것도 닫히고, 다른 부모의 손님은 그대로', () => {
  const g = new Map([['a', { id: 'm' }], ['m', { id: 'w' }], ['c', { id: 'x' }]]); assert.deepEqual(guestChain(g, 'a'), ['m', 'w']); assert.equal(hostOf(g, 'w'), 'm'); assert.equal(hostOf(g, 'a'), null);
  assert.deepEqual([...setGuest(g, 'a', { id: 'n' })], [['c', { id: 'x' }], ['a', { id: 'n' }]]); assert.deepEqual([...setGuest(g, 'a').keys()], ['c']); assert.deepEqual([...setGuest(g, 'm').keys()], ['a', 'c']); assert.equal(g.size, 3, '옛 Map은 그대로');
});
test('칸 나누기: 손님이 없으면 그대로이고, 있으면 어느 수에서도 부모와 같은 줄이며 마지막 줄에도 올가미가 들어간다', () => {
  for (const W of [600, 1180, 1440, 1920]) for (let n = 1; n <= 30; n++) {
    const L = talkLayout(n, W); assert.deepEqual(guestLayout(n, W), L);
    for (let i = 1; i < n; i++) for (const ties of [[i], i + 1 < n ? [i, i + 1] : [i], i + 5 < n ? [i, i + 5] : [i]]) { const G = guestLayout(n, W, ties), last = n - (G.rows - 1) * G.cols; assert.ok(ties.every((k) => k % G.cols !== 0) && G.per === L.per && last >= Math.min(G.per, n) && last <= G.cols, JSON.stringify({ n, W, ties, G })); }
  }
});
