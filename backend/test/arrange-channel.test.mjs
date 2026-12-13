// 내 채널(★) 자동 정렬 시험: 정리(board.arrange — 워크스페이스 하나, 판 전체)에서 사람이 고른 '내 채널' 세션은
// 워크스페이스 영역 왼쪽 위 가장 왼쪽 한 열에 위에서 아래로 선다. 나머지는 그 열 오른쪽에서 지금 규칙대로. 내 채널이 없으면 지금과 똑같다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { arrangeTree, overlaps, GAP } from '../src/canvas.mjs';
import { Store } from '../src/store.mjs';
import { newRuntime } from '../src/state.mjs';
import { Backend } from '../src/backend.mjs';
import * as ops from '../src/canvas-ops.mjs';
import { setChannel } from '../src/session-channel.mjs';
import { pathKey, normPath } from '../src/workspaces.mjs';
import { attachWorktrees } from '../src/worktrees.mjs';
import { areaKey } from '../src/worktree-areas.mjs';

const GAP_Y = GAP * 2;
const B = (id, y = 0, x = 0, w = 1040, h = 585) => ({ id, x, y, w, h, members: [id], resizable: true });
const noOverlap = (out) => { const l = [...out]; for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) assert.ok(!overlaps(l[i][1], l[j][1], -1), `${l[i][0]}와 ${l[j][0]}가 겹친다`); };
const right = (r) => r.x + r.w;

// ---------- arrangeTree(순수) ----------
// 여러 모양이 섞인 판: 나무(L → W1 → G, L → W2), 동료(L ~ P), 연결 없는 블록 X·Y, 손 크기 H
const mixed = () => [B('L', 0, 0, 1440, 810), B('W1', 900), B('G', 1800), B('W2', 2700), B('P', 3600), B('X', 4500), B('Y', 4600, 3000), { ...B('H', 5000), hand: true, handStep: 'wide-small' }];
const mixedEdges = [['L', 'W1'], ['W1', 'G'], ['L', 'W2']];
const opt = (o = {}) => ({ origin: { x: 100, y: 200 }, peers: [['L', 'P']], rank: new Map(mixed().map((b, i) => [b.id, i])), ...o });

test('내 채널 arrangeTree: 내 채널이 없으면(빈 목록, null) 지금 배치와 똑같다', () => {
  const base = arrangeTree(mixed(), mixedEdges, opt());
  assert.deepEqual([...arrangeTree(mixed(), mixedEdges, opt({ column: [] }))], [...base]);
  assert.deepEqual([...arrangeTree(mixed(), mixedEdges, opt({ column: null }))], [...base]);
  assert.deepEqual([...arrangeTree(mixed(), mixedEdges, opt({ column: ['없는-블록'] }))], [...base], '없는 블록 ID는 무시');
});

test('내 채널 arrangeTree: 하나면 영역 왼쪽 위(origin)에 크기 그대로, 나머지는 그 오른쪽에서 지금 모양 그대로', () => {
  const blocks = mixed();
  const out = arrangeTree(blocks, mixedEdges, opt({ column: ['X'] }));
  const x = out.get('X');
  assert.deepEqual([x.x, x.y, x.w, x.h, x.size], [100, 200, 1040, 585, null], '왼쪽 위, 하위 없는 채널은 크기 그대로');
  for (const [id, r] of out) if (id !== 'X') assert.ok(r.x >= right(x) + 200, `${id}는 열 오른쪽 ${JSON.stringify(r)}`);
  noOverlap(out);
  // 나머지의 모양은 X를 뺀 정리를 오른쪽으로 민 것과 같다
  const rest = arrangeTree(blocks.filter((b) => b.id !== 'X'), mixedEdges, opt());
  const dx = out.get('L').x - rest.get('L').x;
  assert.equal(dx, right(x) + 200 - 100);
  for (const [id, r] of rest) assert.deepEqual([out.get(id).x - dx, out.get(id).y, out.get(id).w, out.get(id).h, out.get(id).size], [r.x, r.y, r.w, r.h, r.size], id);
});

test('내 채널 arrangeTree: 여럿이면 한 열에 지금 위 → 아래 순서로, 사이는 노드 틈, 같은 높이면 띄운 순서', () => {
  const blocks = [B('A', 3000), B('B', 100, 0, 1440, 810), B('C', 3000, 50), B('D', 50), B('E', 0)];
  const rank = new Map([['A', 5], ['B', 1], ['C', 2], ['D', 3], ['E', 4]]);
  const out = arrangeTree(blocks, [['E', 'D']], { origin: { x: 0, y: 0 }, rank, column: ['A', 'B', 'C'] });
  const seq = ['B', 'C', 'A'].map((id) => out.get(id)); // B(y 100), 그다음 y 3000인 C(띄운 순서 2)·A(5)
  assert.ok(seq.every((r) => r.x === 0), '모두 가장 왼쪽 열');
  assert.equal(seq[0].y, 0, '맨 위는 영역 왼쪽 위');
  for (let i = 1; i < seq.length; i++) assert.equal(seq[i].y, seq[i - 1].y + seq[i - 1].h + GAP_Y, '사이는 노드 틈');
  assert.deepEqual([seq[0].w, seq[0].h], [1440, 810], '크기 그대로');
  const colRight = Math.max(...seq.map(right));
  assert.equal(out.get('E').x, colRight + 200, '나머지는 열 오른쪽에서');
  assert.equal(out.get('E').y, 0, '위는 열과 맞춘다');
  noOverlap(out);
});

test('내 채널 arrangeTree: 사람이 정한 크기(P310)는 열에서도 지킨다, 하위 있는 채널은 뿌리처럼 크게', () => {
  const hand = { ...B('H', 0, 0, 1920, 1080), hand: true, handStep: 'wide-large' };
  const out = arrangeTree([hand, B('K', 10), B('M', 20)], [['K', 'M']], { column: ['H', 'K'], stepOf: null });
  assert.deepEqual([out.get('H').w, out.get('H').h, out.get('H').size], [1920, 1080, 'wide-large']);
  assert.equal(out.get('K').size, 'large', '하위가 있으면 지금처럼 뿌리 크기');
  assert.equal(out.get('M').size, 'small');
});

test('내 채널 arrangeTree: 일 부모인 채널은 나무째 열에 서고(하위는 오른쪽 열), 다음 채널은 그 나무 띠 아래', () => {
  const blocks = [B('C1', 0, 0, 1440, 810), B('k1', 100), B('k2', 200), B('C2', 300), B('R', 400)];
  const out = arrangeTree(blocks, [['C1', 'k1'], ['C1', 'k2']], { column: ['C1', 'C2'], wrapAspect: null });
  const c1 = out.get('C1'), c2 = out.get('C2');
  assert.equal(c1.x, 0); assert.equal(c2.x, 0);
  for (const k of ['k1', 'k2']) assert.ok(out.get(k).x > right(c1), `${k}는 부모 오른쪽 열`);
  const band = Math.max(...['C1', 'k1', 'k2'].map((id) => out.get(id).y + out.get(id).h));
  assert.equal(c2.y, band + GAP_Y, '다음 채널은 첫 채널 나무 띠 아래');
  assert.ok(out.get('R').x >= Math.max(...['C1', 'k1', 'k2', 'C2'].map((id) => right(out.get(id)))) + 200, '나머지는 나무까지 감싼 열 오른쪽');
  noOverlap(out);
});

test('내 채널 arrangeTree: 남의 하위인 채널은 그 줄에서 빠져 열로 온다, 동료 묶음에도 들지 않는다', () => {
  const blocks = [B('L', 0, 0, 1440, 810), B('W', 100), B('Z', 200), B('Q', 300)];
  const out = arrangeTree(blocks, [['L', 'W'], ['L', 'Z']], { column: ['W', 'Q'], peers: [['L', 'Q']] });
  assert.equal(out.get('W').x, 0); assert.equal(out.get('Q').x, 0);
  assert.equal(out.get('W').y, 0, 'W가 위(지금 y 100 < 300)');
  assert.equal(out.get('W').size, null, '하위 없는 채널은 크기 그대로(작게로 바꾸지 않는다)');
  assert.ok(out.get('L').x > right(out.get('W')), '부모 L은 열 오른쪽');
  assert.ok(out.get('Z').x > right(out.get('L')), 'Z는 여전히 L의 하위 열');
  noOverlap(out);
});

// ---------- 판 위에서(가짜 백엔드, p31 틀) ----------
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'chcol-'));
function board() {
  const b = new Backend({ quietMs: 600000, port: 0, logDir: tmp() });
  b.store = new Store(path.join(tmp(), 'board.db'));
  b.sessions = new Map();
  b.api = { broadcast: () => {} };
  b.log = () => {}; b.touch = () => {};
  b.broadcastWorkspaces = () => {};
  const mkWs = (key, kind, root, x, y) => { b.store.insertWorkspace({ key, kind, root, createdAt: 1 }); b.store.setWorkspaceAnchor(key, x, y); };
  const repo = 'C:/repo', W1 = 'C:/repo/.claude/worktrees/p1';
  const ws = { key: pathKey(`${repo}/.git`), root: normPath(repo) };
  mkWs(ws.key, 'repo', ws.root, 0, 0);
  mkWs('c:/b', 'folder', 'C:/b', 12000, -4000);
  const porcelain = () => [`worktree ${repo}`, 'HEAD 1', 'branch refs/heads/main', '', `worktree ${W1}`, 'HEAD 2', 'branch refs/heads/worktree-p1', ''].join('\n');
  b.worktrees = attachWorktrees(b, { tickMs: 0, list: async (root) => (normPath(root) === normPath(repo) ? porcelain() : null), exists: () => true });
  let born = 1;
  const add = (name, wsKey, cwd, rect, { parent = null, channel = false } = {}) => {
    const s = { sessionId: 'id-' + name, name, kind: 'shell', workspaceKey: wsKey, cwd, rt: newRuntime({ kind: 'shell', hooked: false }), origin: 'board', createdAt: born++, parentSessionId: parent ? 'id-' + parent : null, channel };
    b.sessions.set(s.sessionId, s);
    b.store.insertSession({ ...s, permissionMode: 'manual', runtime: s.rt });
    b.store.setNode({ session_id: s.sessionId, w: 1040, h: 585, ...rect, z: 0 });
    return s;
  };
  return { b, ws, add, W1 };
}
const nodeOf = (b, name) => b.store.nodes().find((n) => n.session_id === 'id-' + name);
const snapNodes = (b) => b.store.nodes().map((n) => [n.session_id, n.x, n.y, n.w, n.h, n.size || null]).sort();

test('내 채널 정리(워크스페이스 하나): 채널은 영역 왼쪽 위 한 열, 나머지는 오른쪽, 되돌리면 그대로, ★를 켜는 것만으로는 옮기지 않는다', () => {
  const { b, ws, add } = board();
  add('lead', ws.key, 'C:/repo', { x: 300, y: 400 });
  add('w1', ws.key, 'C:/repo', { x: 1600, y: 400 }, { parent: 'lead' });
  add('ch2', ws.key, 'C:/repo', { x: 3000, y: 2600 }, { channel: true });
  add('ch1', ws.key, 'C:/repo', { x: 2000, y: 1500 }, { channel: true });
  add('solo', ws.key, 'C:/repo', { x: 40, y: 3000 });
  const before = snapNodes(b);
  const start = { x: 40, y: 400 }; // 정리 전 블록들의 왼쪽 위
  ops.arrange(b, { workspace: ws.key, apply: true });
  const [c1, c2] = [nodeOf(b, 'ch1'), nodeOf(b, 'ch2')];
  assert.deepEqual([c1.x, c1.y], [start.x, start.y], '첫 채널은 영역 왼쪽 위');
  assert.deepEqual([c2.x, c2.y], [start.x, c1.y + c1.h + GAP_Y], '다음 채널은 바로 아래');
  for (const n of ['lead', 'w1', 'solo']) assert.ok(nodeOf(b, n).x >= right(c1) + 200, `${n}는 채널 열 오른쪽`);
  assert.ok(nodeOf(b, 'w1').x > right(nodeOf(b, 'lead')), '하위 줄은 그대로');
  ops.arrange(b, { workspace: ws.key, undo: true });
  assert.deepEqual(snapNodes(b), before, '되돌리면 정리 전 그대로');
  // ★ 켜고 끄기는 판을 옮기지 않는다(session.channel)
  b.broadcastSession = () => {};
  b.resolve = (ref) => [...b.sessions.values()].find((s) => s.name === ref || s.sessionId === ref);
  const r = setChannel(b, { session: 'solo', on: true });
  assert.equal(r.changed, true);
  setChannel(b, { session: 'ch1', on: false });
  assert.deepEqual(snapNodes(b), before, '★를 켜고 꺼도 노드는 그 자리');
});

test('내 채널 정리: 내 채널이 없는 워크스페이스는 지금과 똑같이 놓는다(회귀)', () => {
  const mkb = (withChannel) => {
    const { b, ws, add } = board();
    add('lead', ws.key, 'C:/repo', { x: 300, y: 400 });
    add('w1', ws.key, 'C:/repo', { x: 1600, y: 400 }, { parent: 'lead' });
    add('a', ws.key, 'C:/repo', { x: 2000, y: 1500 });
    add('solo', ws.key, 'C:/repo', { x: 40, y: 3000 });
    add('other', 'c:/b', 'C:/b', { x: 12040, y: -3888 }, { channel: withChannel }); // 다른 워크스페이스의 채널
    return { b, ws };
  };
  const plain = mkb(false), other = mkb(true);
  ops.arrange(plain.b, { workspace: plain.ws.key, apply: true });
  ops.arrange(other.b, { workspace: other.ws.key, apply: true });
  assert.deepEqual(snapNodes(other.b), snapNodes(plain.b), '다른 워크스페이스의 채널은 이 워크스페이스 정리에 끼지 않는다');
  ops.arrange(plain.b, { all: true, apply: true });
  ops.arrange(other.b, { all: true, apply: true });
  const ws = plain.ws.key;
  const pick = (b) => b.store.nodes().filter((n) => n.workspace_key === ws).map((n) => [n.session_id, n.x, n.y, n.w, n.h]).sort();
  assert.deepEqual(pick(other.b), pick(plain.b), '판 전체 정리에서도 채널 없는 워크스페이스 안 배치는 같다');
  const o = nodeOf(other.b, 'other');
  assert.ok(o.workspace_key === 'c:/b', '채널을 다른 워크스페이스로 끌고 가지 않는다');
});

test('내 채널 정리: 채널이 든 덩어리는 덩어리째 열로, 판 전체 정리도 같은 규칙', () => {
  const { b, ws, add } = board();
  add('lead', ws.key, 'C:/repo', { x: 40, y: 112 });
  add('d1', ws.key, 'C:/repo', { x: 2000, y: 2000 }, { channel: true });
  add('d2', ws.key, 'C:/repo', { x: 3040, y: 2000 });
  b.store.insertDock({ dockId: 'dk', workspaceKey: ws.key, dir: 'row', members: ['id-d1', 'id-d2'], createdAt: 1 });
  ops.arrange(b, { all: true, apply: true });
  const [l, d1, d2] = ['lead', 'd1', 'd2'].map((n) => nodeOf(b, n));
  assert.equal(d2.x - d1.x, 1040, '덩어리 안 모양 그대로');
  assert.equal(d2.y, d1.y);
  assert.ok(d1.x < l.x && l.x >= d2.x + d2.w + 200, '덩어리째 왼쪽 열, lead는 그 오른쪽');
  assert.ok(d1.y <= l.y, '열은 영역 왼쪽 위');
});

test('내 채널 정리: 워크트리 상자 안 채널은 상자를 깨지 않는다(상자 안 자리 그대로, 상자는 지금 규칙)', async () => {
  const run = async (channel) => {
    const { b, ws, add, W1 } = board();
    add('a1', ws.key, 'C:/repo', { x: 40, y: 112 });
    add('a2', ws.key, 'C:/repo', { x: 3000, y: 2000 });
    add('w1', ws.key, W1, { x: 40, y: 112 }, { channel });
    await b.worktrees.sync('t');
    ops.arrange(b, { workspace: ws.key, apply: true });
    const box = ops.regions(b).get(areaKey(ws.key, pathKey(W1)));
    return { b, box, w1: nodeOf(b, 'w1') };
  };
  const plain = await run(false), ch = await run(true);
  assert.deepEqual(snapNodes(ch.b), snapNodes(plain.b), '상자 안 채널은 정리 결과를 바꾸지 않는다');
  assert.ok(ch.w1.x >= ch.box.x && right(ch.w1) <= right(ch.box), '채널은 상자 안에 남는다');
});
