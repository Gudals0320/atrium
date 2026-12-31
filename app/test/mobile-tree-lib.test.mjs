// 모바일 세션 탭 '트리(전체)' 보기 순수 로직 단위 시험(lib/mobile-tree.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SESSIONS_VIEW_KEY,
  MAX_TREE_DEPTH,
  readSessionsView,
  treeBucketOf,
  treeCounts,
  buildMobileTree,
} from '../src/renderer/lib/mobile-tree.js';

const row = (id, o = {}) => ({
  sessionId: id,
  name: id,
  workspaceKey: 'w1',
  kind: 'claude',
  state: 'ready',
  createdAt: Number(id.replace(/\D/g, '')) || 0,
  lastActivityAt: Number(id.replace(/\D/g, '')) || 0,
  line: { kind: 'answer', text: '' },
  ...o,
});

test('readSessionsView: 기본은 list, 저장값이 tree일 때만 tree, 깨진 storage는 list', () => {
  assert.equal(readSessionsView(null), 'list');
  assert.equal(readSessionsView({ getItem: () => null }), 'list');
  assert.equal(readSessionsView({ getItem: () => 'list' }), 'list');
  assert.equal(readSessionsView({ getItem: () => 'unknown' }), 'list');
  assert.equal(readSessionsView({ getItem: (k) => (k === SESSIONS_VIEW_KEY ? 'tree' : null) }), 'tree');
  assert.equal(readSessionsView({ getItem: () => { throw new Error('boom'); } }), 'list');
});

test('treeCounts: 응답 필요 / 일하는 중 / 대기 / 잠듦 4분류 합이 전체 수와 같다', () => {
  const rows = new Map([
    ['n1', row('n1', { state: 'waiting' })],
    ['n2', row('n2', { state: 'trust_wait' })],
    ['nh', row('nh', { state: 'waiting', held: { parent: 'p1' } })], // 부모 처리 중은 응답 필요 수에서 제외(대기)
    ['w1', row('w1', { state: 'working' })],
    ['w2', row('w2', { state: 'starting' })],
    ['r1', row('r1', { state: 'ready' })],
    ['d1', row('d1', { state: 'sleeping', channel: true, doneAt: 10 })], // 작업 완료인 잠든 ★ 세션은 잠듦이 아니라 대기
    ['s1', row('s1', { state: 'sleeping' })],
    ['e1', row('e1', { state: 'exited' })],
  ]);
  const c = treeCounts(rows);
  assert.deepEqual(c, { need: 2, work: 2, idle: 3, sleep: 2, total: 9 });
  assert.equal(c.need + c.work + c.idle + c.sleep, c.total);
  assert.equal(treeBucketOf(rows.get('nh')), 'idle');
  assert.equal(treeBucketOf(rows.get('d1')), 'idle');
});

test('buildMobileTree: 워크스페이스 순서, 부모→모더레이터→워커 계층과 연결선(guides), 다른 워크스페이스/닫힌 부모는 루트', () => {
  const rows = new Map([
    ['p1', row('p1', { createdAt: 1 })],
    ['m2', row('m2', { parentSessionId: 'p1', role: 'moderator', createdAt: 2 })],
    ['w3', row('w3', { parentSessionId: 'm2', role: 'worker', createdAt: 3 })],
    ['w4', row('w4', { parentSessionId: 'm2', role: 'worker', createdAt: 4 })],
    ['c5', row('c5', { parentSessionId: 'p1', role: 'worker', createdAt: 5 })],
    ['orphan', row('orphan', { parentSessionId: 'closed-parent', createdAt: 6 })],
    ['otherWs', row('otherWs', { workspaceKey: 'w2', parentSessionId: 'p1', createdAt: 1 })],
    ['noWs', row('noWs', { workspaceKey: null, createdAt: 1 })],
  ]);
  const ws = [{ key: 'w2', name: 'beta' }, { key: 'w1', name: 'alpha' }];
  const tree = buildMobileTree(rows, ws);

  assert.deepEqual(tree.groups.map((g) => g.name), ['beta', 'alpha', null], '보드 워크스페이스 순, 워크스페이스 없음은 끝');
  assert.deepEqual(tree.groups[0].items.map((x) => [x.s.sessionId, x.depth, x.guides]), [
    ['otherWs', 0, []],
  ], '다른 워크스페이스 부모는 루트');

  assert.deepEqual(
    tree.groups[1].items.map((x) => [x.s.sessionId, x.depth, x.guides.join('|')]),
    [
      ['p1', 0, ''],
      ['m2', 1, 'elbow'],
      ['w3', 2, 'line|elbow'],
      ['w4', 2, 'line|elbow-end'],
      ['c5', 1, 'elbow-end'],
      ['orphan', 0, ''],
    ],
  );
  assert.equal(tree.groups[2].items[0].s.sessionId, 'noWs');
});

test('buildMobileTree: 고리(서로 부모)와 자기 자신 부모도 누락 없이 루트로 처리', () => {
  const rows = new Map([
    ['a1', row('a1', { parentSessionId: 'b2', createdAt: 1 })],
    ['b2', row('b2', { parentSessionId: 'a1', createdAt: 2 })],
    ['self3', row('self3', { parentSessionId: 'self3', createdAt: 3 })],
  ]);
  const tree = buildMobileTree(rows, [{ key: 'w1', name: 'one' }]);
  assert.equal(tree.groups[0].items.length, 3);
  assert.deepEqual(tree.groups[0].items.map((x) => x.s.sessionId), ['a1', 'b2', 'self3']);
  assert.equal(tree.groups[0].items[0].depth, 0);
  assert.equal(tree.groups[0].items[1].depth, 1);
  assert.equal(tree.groups[0].items[2].depth, 0);
});

test('buildMobileTree: 깊은 트리는 MAX_TREE_DEPTH로 guides 길이를 제한해 좁은 화면 깨짐 방지', () => {
  const rows = new Map([
    ['n0', row('n0', { createdAt: 0 })],
    ['n1', row('n1', { parentSessionId: 'n0', createdAt: 1 })],
    ['n2', row('n2', { parentSessionId: 'n1', createdAt: 2 })],
    ['n3', row('n3', { parentSessionId: 'n2', createdAt: 3 })],
    ['n4', row('n4', { parentSessionId: 'n3', createdAt: 4 })],
    ['n5', row('n5', { parentSessionId: 'n4', createdAt: 5 })],
    ['n6', row('n6', { parentSessionId: 'n5', createdAt: 6 })],
  ]);
  const tree = buildMobileTree(rows, [{ key: 'w1', name: 'deep' }]);
  const last = tree.groups[0].items[6];
  assert.equal(last.depth, 6);
  assert.equal(last.guides.length, MAX_TREE_DEPTH);
  assert.equal(last.guides[last.guides.length - 1], 'elbow-end');
});

test('buildMobileTree: 잠든 루트 서브트리는 sleeping으로 분리하고, 활성 부모 아래 잠든 자식과 작업 완료 잠든 ★은 본문에 남김', () => {
  const rows = new Map([
    ['p1', row('p1', { state: 'working', createdAt: 1 })],
    ['w2', row('w2', { parentSessionId: 'p1', state: 'sleeping', createdAt: 2 })],
    ['s3', row('s3', { state: 'sleeping', createdAt: 3, lastActivityAt: 30 })],
    ['s4', row('s4', { parentSessionId: 's3', state: 'exited', createdAt: 4, lastActivityAt: 40 })],
    ['starDone', row('starDone', { state: 'sleeping', channel: true, doneAt: 50, createdAt: 5 })],
    ['sleepParent', row('sleepParent', { state: 'sleeping', createdAt: 6 })],
    ['liveChild', row('liveChild', { parentSessionId: 'sleepParent', state: 'working', createdAt: 7 })],
  ]);
  const tree = buildMobileTree(rows, [{ key: 'w1', name: 'ws' }]);
  const g = tree.groups[0];

  assert.deepEqual(
    g.items.map((x) => [x.s.sessionId, x.asleep]),
    [
      ['p1', false],
      ['w2', true],
      ['starDone', false],
      ['sleepParent', true],
      ['liveChild', false],
    ],
  );
  assert.deepEqual(
    g.sleeping.map((x) => [x.s.sessionId, x.depth, x.guides.join('|'), x.asleep]),
    [
      ['s3', 0, '', true],
      ['s4', 1, 'elbow-end', true],
    ],
  );
  assert.equal(g.sleepingCount, 2);
});

test('buildMobileTree: 검색/필터 시 매칭 노드와 맥락용 조상만 남기고 guides를 보이는 기준으로 재계산', () => {
  const rows = new Map([
    ['p1', row('p1', { name: 'head', createdAt: 1 })],
    ['c2', row('c2', { name: 'mod', parentSessionId: 'p1', createdAt: 2 })],
    ['g3', row('g3', { name: 'worker-auth', parentSessionId: 'c2', state: 'waiting', createdAt: 3 })],
    ['c4', row('c4', { name: 'other', parentSessionId: 'p1', createdAt: 4 })],
    ['s5', row('s5', { name: 'sleep-auth', state: 'sleeping', createdAt: 5 })],
  ]);
  const byQuery = buildMobileTree(rows, [{ key: 'w1', name: 'ws' }], { query: 'auth' });
  assert.equal(byQuery.filtering, true);
  assert.equal(byQuery.counts.total, 5, '요약 카운트는 전체 세션 기준');
  assert.equal(byQuery.matchedTotal, 2);
  assert.equal(byQuery.groups[0].sleeping.length, 0, '검색 중에는 잠든 매칭도 바로 노출');
  assert.deepEqual(
    byQuery.groups[0].items.map((x) => [x.s.sessionId, x.matched, x.context, x.guides.join('|')]),
    [
      ['p1', false, true, ''],
      ['c2', false, true, 'elbow-end'], // c4가 숨겨졌으므로 elbow가 아니라 elbow-end
      ['g3', true, false, 'blank|elbow-end'],
      ['s5', true, false, ''],
    ],
  );

  const byFilter = buildMobileTree(rows, [{ key: 'w1', name: 'ws' }], { filter: 'need' });
  assert.deepEqual(
    byFilter.groups[0].items.map((x) => [x.s.sessionId, x.matched, x.context]),
    [
      ['p1', false, true],
      ['c2', false, true],
      ['g3', true, false],
    ],
  );
  assert.equal(byFilter.groups[0].matchedTotal, 1);
  assert.equal(byFilter.groups[0].need, 1);
  assert.equal(byFilter.groups[0].work, 0);

  // held 세션은 need 필터가 아니라 idle 필터에만 매칭되어 요약 카운트와 일치한다
  const withHeld = new Map([
    ['p1', row('p1', { state: 'working', createdAt: 1 })],
    ['h2', row('h2', { parentSessionId: 'p1', state: 'waiting', held: { parent: 'p1' }, createdAt: 2 })],
  ]);
  assert.equal(buildMobileTree(withHeld, [], { filter: 'need' }).total, 0);
  const idleTree = buildMobileTree(withHeld, [], { filter: 'idle' });
  assert.deepEqual(idleTree.groups[0].items.map((x) => [x.s.sessionId, x.matched, x.context]), [
    ['p1', false, true],
    ['h2', true, false],
  ]);
  assert.equal(idleTree.groups[0].work, 0, '맥락용 조상(working)은 필터링된 그룹의 work 점에 세지 않는다');
});
