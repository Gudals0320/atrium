// 세션 맵 연결 표지 단위 시험(사람 결정 2026-12-12: 늘 그리는 선은 같은 워크스페이스 안 하위 나무 선뿐, 나머지는 카드 표지 + 고르거나 올릴 때만 선).
// 불변식: 기본으로 그리는 선은 같은 워크스페이스 하위(일 부모) 선뿐이고, 숨은 선은 모두 양 끝 카드의 표지 목록에 있다. 숨은 선의 길도 다른 카드를 지나지 않는다(P266 불변식, 보일 때 같은 길).
import test from 'node:test';
import assert from 'node:assert/strict';
import { lineageLayout, linkHot, linkBadges, linkBadge, linkKind, ptsHitBox } from '../src/renderer/lib/mission-lineage.js';

const A = 'd:/w/core/.git', B = 'd:/w/api/.git', C = 'd:/w/notes';
// [이름, 워크스페이스, 일 부모, 동료들, 계보 부모]
const S = [
  ['lead', A], ['w1', A, 'lead'], ['w2', A, 'lead'], ['pa', A, null, ['lead']], ['pb', A, null, ['pa']],
  ['rv', A], ['rq', A], ['ind', A, null, [], 'lead'],
  ['bx', B, 'lead'], ['b1', B], ['bk', B, 'b1'], ['bp', B, null, ['w1']],
  ['hal', C, null, ['b1', 'lead']],
];
function graph() {
  const peers = new Map(S.map((x) => [x[0], new Set(x[3] || [])]));
  for (const [n, ps] of [...peers]) for (const p of ps) peers.get(p).add(n);
  const nodes = S.map(([name, ws, parent, , lp], i) => ({ id: 's:' + name, kind: 'session', sessionId: 'x-' + name, name, workspaceKey: ws, state: 'sleeping', parentId: parent ? 's:' + parent : null, lineageParent: lp ? 's:' + lp : parent ? 's:' + parent : null, createdAt: i + 1, peers: [...peers.get(name)].map((p) => 's:' + p) }));
  const edges = [
    ...S.filter((x) => x[2]).map(([name, , parent]) => ({ from: 's:' + parent, to: 's:' + name, kind: 'spawn', count: 1 })),
    { from: 's:lead', to: 's:rv', kind: 'role', label: 'Reviewer', count: 1 }, // 역할 연결(자동 하위, 일 부모 아님)
    { from: 's:w1', to: 's:rq', kind: 'prompt', label: 'check this', count: 2 }, // 알아챈 지시
  ];
  return { nodes, edges };
}
const lay = (o = {}) => lineageLayout(graph(), { noFolder: 'No folder', routing: true, ...o });
const T = (k, v = {}) => `${k}${Object.keys(v).length ? JSON.stringify(v) : ''}`;
const wsOf = (l, id) => (l.tree.byId.get(id) || {}).workspaceKey || '';

for (const phone of [false, true]) {
  test(`연결 표지(${phone ? '휴대폰' : 'PC'}): 기본으로 그리는 선은 같은 워크스페이스 하위 선뿐`, () => {
    const l = lay({ phone });
    const drawn = l.edges.filter((e) => !e.hidden);
    for (const e of drawn) {
      assert.ok(e.tree && e.rel === 'spawn' && !e.cross && wsOf(l, e.from) === wsOf(l, e.to), `${e.id}는 늘 그리면 안 된다`);
      assert.equal(l.tree.byId.get(e.to).parentId, e.from, `${e.id}의 아래 끝은 일 하위`);
    }
    assert.deepEqual(drawn.map((e) => `${e.from}>${e.to}`).sort(), ['s:b1>s:bk', 's:lead>s:w1', 's:lead>s:w2']);
    // 숨은 것: 동료(lead-pa, pa-pb, w1-bp, hal-b1, hal-lead) · 역할 lead→rv · 요청 w1→rq · 독립 lead→ind · 다른 워크스페이스 하위 lead→bx
    const kinds = Object.fromEntries(l.edges.filter((e) => e.hidden).map((e) => [[e.from, e.to].sort().join('|'), linkKind(e)]));
    assert.equal(kinds['s:lead|s:rv'], 'role');
    assert.equal(kinds['s:rq|s:w1'], 'prompt');
    assert.equal(kinds['s:ind|s:lead'], 'lineage');
    assert.equal(kinds['s:bx|s:lead'], 'spawn');
    for (const k of ['s:lead|s:pa', 's:pa|s:pb', 's:bp|s:w1', 's:b1|s:hal', 's:hal|s:lead']) assert.equal(kinds[k], 'peer', k);
  });

  test(`연결 표지(${phone ? '휴대폰' : 'PC'}): 숨은 선은 모두 양 끝 카드의 표지 목록에 있고, 길이 있으며 다른 카드를 지나지 않는다`, () => {
    const l = lay({ phone });
    for (const e of l.edges.filter((x) => x.hidden)) {
      for (const [me, other] of [[e.from, e.to], [e.to, e.from]]) {
        const hit = (l.links.get(me) || []).find((x) => x.edge === e.id);
        assert.ok(hit && hit.id === other, `${e.id}가 ${me} 표지에 없다`);
        assert.equal(hit.far, wsOf(l, me) !== wsOf(l, other));
        assert.equal(hit.ws, hit.far ? wsOf(l, other) : null);
      }
      assert.ok(e.pts && e.pts.length >= 2 && e.d, `${e.id} 길`);
      if (!phone) for (const [id, c] of l.cards) if (id !== e.from && id !== e.to) assert.ok(!ptsHitBox(e.pts, c), `${e.id} 선이 ${id} 카드를 지난다`);
    }
    // 표지 목록에는 숨은 선만(늘 그리는 하위 선은 표지가 아니다)
    const hiddenIds = new Set(l.edges.filter((e) => e.hidden).map((e) => e.id));
    for (const list of l.links.values()) for (const x of list) assert.ok(hiddenIds.has(x.edge));
    assert.ok(!l.links.has('s:w2') && !l.links.has('s:bk'), '숨은 연결이 없는 카드는 표지가 없다');
  });
}

test('연결 표지: 표지 숨기기는 배치를 바꾸지 않는다(카드 자리·선 길이 선 종류와 상관없이 같다)', () => {
  const l1 = lay(), l2 = lay();
  for (const [id, c] of l1.cards) assert.deepEqual([c.x, c.y, c.w, c.h], [l2.cards.get(id).x, l2.cards.get(id).y, l2.cards.get(id).w, l2.cards.get(id).h]);
  assert.deepEqual(l1.edges.map((e) => e.d), l2.edges.map((e) => e.d));
});

test('linkHot: 고른·올린 카드의 숨은 선과 상대 카드만(자기는 상대가 아니다)', () => {
  const l = lay();
  const h = linkHot(l, ['s:w1']);
  assert.deepEqual([...h.partners].sort(), ['s:bp', 's:rq']);
  for (const id of h.edges) { const e = l.edges.find((x) => x.id === id); assert.ok(e.hidden && (e.from === 's:w1' || e.to === 's:w1')); }
  assert.equal(h.edges.size, 2);
  const two = linkHot(l, ['s:lead', 's:pa']);
  assert.ok(!two.partners.has('s:lead') && !two.partners.has('s:pa'), '고른 카드끼리는 상대 빛을 받지 않는다');
  assert.ok(two.partners.has('s:pb') && two.partners.has('s:hal') && two.partners.has('s:bx'));
  assert.equal(linkHot(l, []).edges.size, 0);
  assert.equal(linkHot(null, ['s:lead']).edges.size, 0);
  assert.equal(linkHot(l, ['s:w2']).edges.size, 0, '하위 선만 있는 카드는 그릴 숨은 선이 없다');
});

test('linkBadges: 하나면 @상대(+ 다른 워크스페이스 이름), 여럿이면 수와 목록', () => {
  const l = lay();
  const b = linkBadges(l, T, (k) => (k ? 'WS(' + k.split('/')[2] + ')' : 'none'));
  const bp = b.get('s:bp');
  assert.ok(bp.one && bp.one.id === 's:w1' && bp.one.name === 'w1' && bp.one.ws === 'WS(core)' && bp.n === 1);
  const rq = b.get('s:rq');
  assert.ok(rq.one && rq.one.ws === null, '같은 워크스페이스면 이름을 붙이지 않는다');
  assert.equal(rq.items[0].kindText, 'mmLink.kind.promptIn');
  const lead = b.get('s:lead');
  assert.equal(lead.one, null);
  assert.equal(lead.n, 5); // 동료 pa·hal, 다른 워크스페이스 하위 bx, 역할 rv, 독립 ind(같은 워크스페이스 하위 w1·w2는 선으로 보인다)
  assert.deepEqual(lead.items.map((x) => x.name).sort(), ['bx', 'hal', 'ind', 'pa', 'rv']);
  assert.deepEqual(lead.items.find((x) => x.name === 'bx'), { id: 's:bx', name: 'bx', kind: 'spawn', kindText: 'mmLink.kind.spawnOut', ws: 'WS(api)' });
  assert.equal(lead.items[0].kind, 'peer', '동료가 먼저');
  assert.ok(lead.label.startsWith('mmLink.many'));
  assert.equal(b.has('s:w2'), false);
});

test('linkBadge: 같은 상대로 가는 선이 둘이어도 하나로 센다', () => {
  const nameOf = (id) => id.slice(2), wsN = () => 'X';
  assert.deepEqual(linkBadge([{ id: 's:a', kind: 'peer', far: false }, { id: 's:a', kind: 'lineage', far: false }], nameOf, wsN), { one: { id: 's:a', name: 'a', ws: null }, n: 1 });
  assert.deepEqual(linkBadge([{ id: 's:a', kind: 'peer', far: true, ws: 'k' }, { id: 's:b', kind: 'role', far: false }], nameOf, wsN), { one: null, n: 2 });
  assert.equal(linkBadge([], nameOf, wsN), null);
});
