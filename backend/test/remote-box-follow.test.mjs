// remote-box: 원격 세션의 상자는 위 세션을 따른다(2026-12-17 사람 결정). 불변식:
//   띄울 때 이 PC 부모의 하위는 부모 상자(--peer여도, P454 그대로), 부모가 원격이면 위로 올라가 처음 만나는 이 PC 세션의 상자,
//   손으로 연 원격 세션도 나중에 역할 연결·relate sub로 위가 생기면 그 상자로 한 번 옮긴다, 끊어도 그 자리에 남는다,
//   동료·일시 연결은 옮기지 않는다, 같은 상자 안에서 끈 핀은 막지 않고 사람이 고른 상자는 이긴다("건너뜀"),
//   옮긴 뒤에도 원격 판정(sessionMachine·잠재우기)은 그대로(패널 없이 잠들어도 판 기록의 기계)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { EventEmitter } from 'node:events';
import { Store } from '../src/store.mjs';
import { newRuntime } from '../src/state.mjs';
import { Branch } from '../src/branch.mjs';
import { Backend } from '../src/backend.mjs';
import { Sleeper } from '../src/sleep.mjs';
import * as ops from '../src/canvas-ops.mjs';
import { pathKey, normPath } from '../src/workspaces.mjs';
import { remoteBoxOf, machineSummary } from '../src/remote/board.mjs';
import { sessionMachine } from '../src/remote/machines.mjs';
import { followAll, followOf, markBoxChoice, noteSpawnFollow, FOLLOW_META } from '../src/remote/box-follow.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = (f) => fs.readFileSync(path.join(HERE, '..', 'src', f), 'utf8');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-rbox-'));
const tick = () => new Promise((r) => setImmediate(r));
const RBOX = 'box-1:/home/u';

function board() {
  const b = new Backend({ quietMs: 600000, port: 0, logDir: tmp() });
  b.store = new Store(path.join(tmp(), 'board.db'));
  b.sessions = new Map(); b.api = { broadcast: () => {} }; b.log = () => {}; b.touch = () => {}; b.broadcastWorkspaces = () => {}; b.broadcastSession = () => {}; b.bus ??= new EventEmitter();
  b.machines = { pathsOf: () => [], homeOf: () => '/home/u', stateOf: () => 'connected' };
  const keyA = pathKey('C:/repo-a/.git'), keyB = pathKey('C:/repo-b/.git');
  b.store.insertWorkspace({ key: keyA, kind: 'repo', root: normPath('C:/repo-a'), createdAt: 1 }); b.store.setWorkspaceAnchor(keyA, 0, 0);
  b.store.insertWorkspace({ key: keyB, kind: 'repo', root: normPath('C:/repo-b'), createdAt: 2 }); b.store.setWorkspaceAnchor(keyB, 0, 20000);
  b.store.insertWorkspace({ key: RBOX, kind: 'folder', root: RBOX, createdAt: 3 }); b.store.setWorkspaceAnchor(RBOX, 20000, 0);
  b.branch = new Branch(b);
  let clock = 1000, pane = 1;
  const add = (name, { key = keyA, remote = false, parent = null, branch = null } = {}) => {
    const s = { sessionId: 'id-' + name, name, kind: remote ? 'agy' : 'claude', workspaceKey: key, cwd: remote ? '/home/u/work' : 'C:/repo-a', paneId: remote ? 'box-1/t' + pane++ : 'p-' + name, rt: newRuntime({ kind: 'claude' }), origin: 'board', createdAt: clock++, parentSessionId: parent ? parent.sessionId : null, ...(remote ? { harnessPlan: { model: null, args: [] } } : {}) };
    b.sessions.set(s.sessionId, s); b.store.insertSession({ ...s, permissionMode: 'manual', runtime: s.rt });
    if (branch) b.branch.noteChild(s.sessionId, { role: 'worker', depth: 2, by: parent.sessionId, at: clock, order: b.branch.nextOrder(parent.sessionId), ...branch });
    ops.placeSpawn(b, s, { branch: branch ? { ...branch, worktree: null } : null, worktree: null, area: '' });
    ops.settleRegions(b, 'spawn');
    return s;
  };
  return { b, keyA, keyB, add };
}
const ev = (b, s, kind) => b.store.eventsFor ? b.store.eventsFor(s.sessionId).filter((e) => e.kind === kind) : null;
const nodeOf = (b, s) => b.store.nodes().find((n) => n.session_id === s.sessionId);

test('remote-box 띄울 때: 이 PC 부모의 하위는 --peer여도 부모 상자(P454), 원격 부모면 위로 올라가 이 PC 세션의 상자, 위가 없으면 원격 상자', async () => {
  const { b, keyA, add } = board();
  const head = add('head');
  for (const branch of [{ role: 'w' }, { role: 'peer', relation: 'peer' }]) {
    assert.equal((await remoteBoxOf(b, { parentSessionId: head.sessionId, branch }, { machine: 'box-1', cwd: '/home/u' })).key, keyA, JSON.stringify(branch));
  }
  const r = add('r', { key: RBOX, remote: true });
  assert.equal((await remoteBoxOf(b, { parentSessionId: r.sessionId, branch: {} }, { machine: 'box-1', cwd: '/home/u' })).key, RBOX, '위가 없는 원격 부모');
  b.branch.setRelation(head, r, 'sub', { source: 'user', quiet: true });
  assert.equal((await remoteBoxOf(b, { parentSessionId: r.sessionId, branch: {} }, { machine: 'box-1', cwd: '/home/u' })).key, keyA, '원격 부모의 위(이 PC)까지 한 칸 더');
  assert.equal((await remoteBoxOf(b, {}, { machine: 'box-1', cwd: '/home/u' })).key, RBOX, '새 세션 창(부모 없음)은 지금처럼');
  // 띄울 때 기록: 나중 잇기가 같은 위로 다시 옮기지 않는다
  const c = add('c', { key: keyA, remote: true, parent: head, branch: { role: 'peer', relation: 'peer' } });
  assert.ok(noteSpawnFollow(b, c, { parentSessionId: head.sessionId }, { key: keyA }));
  assert.equal(followOf(b, c.sessionId).up, head.sessionId);
  const src = SRC('remote/board.mjs');
  assert.match(src, /noteSpawnFollow\(b, s, p, ws\)/);
});

test('remote-box 나중에 위가 생김(손으로 연 원격 세션 + 역할 연결·relate sub): 그 상자의 위 줄로 한 번, 출처 한 줄, 판 기록의 기계를 채운다', async () => {
  const { b, keyA, add } = board();
  const head = add('head');
  const r = add('r', { key: RBOX, remote: true });
  b.ensureLink(head.sessionId, r.sessionId, { role: 'moderator' });
  b.branch.setRelation(head, r, 'sub', { source: 'user', quiet: true });
  assert.equal(r.workspaceKey, RBOX, '같은 차례에는 아직(묶어서 한 번)');
  await tick();
  assert.equal(r.workspaceKey, keyA);
  assert.equal(b.store.getSession(r.sessionId).workspaceKey, keyA, '판 기록도');
  assert.equal(r.harnessPlan.machine, 'box-1');
  const n = nodeOf(b, r), hn = nodeOf(b, head);
  assert.ok(n.x > hn.x, '위 세션의 하위 열(오른쪽)');
  const sum = machineSummary(b, r).machine;
  assert.equal(sum.follow.up, 'head');
  assert.equal(sum.follow.folder, 'work');
  assert.equal(sum.cwd, 'box-1:~/work', '원격 폴더 표시는 그대로');
  // 역할 연결만(명시한 관계 없이)도 위다
  const head2 = add('head2');
  const r2 = add('r2', { key: RBOX, remote: true });
  b.ensureLink(head2.sessionId, r2.sessionId, { role: 'researcher' });
  await tick();
  assert.equal(r2.workspaceKey, keyA);
});

test('remote-box 끊어도 남는다·같은 위는 한 번만·새 위(다른 상자)면 한 번 더', async () => {
  const { b, keyA, keyB, add } = board();
  const head = add('head');
  const other = add('other', { key: keyB });
  const r = add('r', { key: RBOX, remote: true });
  b.branch.setRelation(head, r, 'sub', { source: 'user', quiet: true });
  await tick();
  assert.equal(r.workspaceKey, keyA);
  b.branch.setRelation(head, r, 'none', { source: 'user', quiet: true });
  await tick();
  assert.equal(r.workspaceKey, keyA, '독립으로 둬도 그 자리');
  const l = b.store.linkByPair(head.sessionId, r.sessionId);
  if (l) b.store.updateLink(l.linkId, { role: null, removedAt: Date.now() });
  followAll(b, 'test');
  assert.equal(r.workspaceKey, keyA, '선을 끊어도 그 자리');
  b.branch.setRelation(head, r, 'sub', { source: 'user', quiet: true });
  await tick();
  const moved = followAll(b, 'again');
  assert.deepEqual(moved, [], '같은 위는 다시 옮기지 않는다');
  await new Promise((res) => setTimeout(res, 5)); // 관계 줄은 at이 늦은 것이 일 부모다(같은 밀리초면 앞 것)
  b.branch.setRelation(other, r, 'sub', { source: 'user', quiet: true });
  await tick();
  assert.equal(r.workspaceKey, keyB, '새 위');
});

test('remote-box 동료·일시 연결은 옮기지 않는다', async () => {
  const { b, add } = board();
  const head = add('head');
  const r = add('r', { key: RBOX, remote: true });
  b.ensureLink(head.sessionId, r.sessionId, { role: 'peer' });
  b.branch.setRelation(head, r, 'peer', { source: 'user', quiet: true });
  await tick();
  assert.equal(r.workspaceKey, RBOX, '동료');
  const r2 = add('r2', { key: RBOX, remote: true });
  b.ensureLink(head.sessionId, r2.sessionId, { transient: true });
  await tick();
  followAll(b, 'test');
  assert.equal(r2.workspaceKey, RBOX, '일시 연결');
});

test('remote-box 같은 상자 안에서 끈 핀은 막지 않고, 사람이 고른 상자는 이긴다(건너뜀 기록, 핀이 풀려도 옮기지 않음)', async () => {
  const { b, keyA, add } = board();
  const head = add('head');
  const r = add('r', { key: RBOX, remote: true });
  ops.markPinned(b, [r.sessionId], true); // 원격 상자 안에서 자리만 끌었다
  b.branch.setRelation(head, r, 'sub', { source: 'user', quiet: true });
  await tick();
  assert.equal(r.workspaceKey, keyA, '핀은 상자 고르기가 아니다');
  const r2 = add('r2', { key: RBOX, remote: true });
  markBoxChoice(b, r2.sessionId, RBOX); // 사람이 고른 상자
  b.branch.setRelation(head, r2, 'sub', { source: 'user', quiet: true });
  await tick();
  assert.equal(r2.workspaceKey, RBOX);
  assert.equal(followOf(b, r2.sessionId).skipped, 'person');
  assert.equal(machineSummary(b, r2).machine.follow, undefined, '건너뛴 노드에는 출처 줄이 없다');
  assert.deepEqual(followAll(b, 'again'), []);
  assert.equal(r2.workspaceKey, RBOX);
});

test('remote-box 위가 원격이면 한 칸 더: 원격 A 아래 원격 C는 A가 이 PC 위를 얻을 때 함께 따라간다', async () => {
  const { b, keyA, add } = board();
  const head = add('head');
  const a = add('a', { key: RBOX, remote: true });
  const c = add('c', { key: RBOX, remote: true });
  b.branch.setRelation(a, c, 'sub', { source: 'user', quiet: true });
  await tick();
  assert.equal(c.workspaceKey, RBOX, '위가 원격뿐이면 그대로');
  b.branch.setRelation(head, a, 'sub', { source: 'user', quiet: true });
  await tick();
  assert.equal(a.workspaceKey, keyA);
  assert.equal(c.workspaceKey, keyA);
  assert.deepEqual(followOf(b, c.sessionId).path.map((x) => x.name), ['a', 'head']);
  assert.equal(followOf(b, c.sessionId).path[0].machine, 'box-1');
});

test('remote-box 원격 판정 그대로: 옮긴 뒤 패널 없이 잠들어도 기계는 판 기록에서, 잠재우기도 원격으로 본다, 이 PC 세션은 그대로', async () => {
  const { b, keyA, add } = board();
  const head = add('head');
  const r = add('r', { key: RBOX, remote: true });
  b.branch.setRelation(head, r, 'sub', { source: 'user', quiet: true });
  await tick();
  assert.equal(r.workspaceKey, keyA);
  const asleep = { ...b.store.getSession(r.sessionId), paneId: null, machine: undefined };
  assert.equal(sessionMachine(asleep), 'box-1', '판 기록(harness)의 기계');
  assert.equal(Sleeper.prototype.machineOf.call({}, asleep), 'box-1');
  assert.equal(sessionMachine(head), null);
  // P454 소스 불변식(git·대화 기록은 원격에서 재지 않는다)도 그대로
  const be = SRC('backend.mjs');
  assert.match(be, /if \(!cwd \|\| machineOf\(s\)\) return; \/\/ P447/);
});

test('remote-box adopt: 원격 패널은 posix 폴더를 이 PC git으로 풀지 않는다(같은 작업 공간 세션의 위 → 경로 대응 → 원격 상자)', () => {
  const be = SRC('backend.mjs');
  assert.match(be, /const pm = machineOf\(\{ paneId \}\);\r?\n\s+const ws = pm && cwd && this\.machines \? await remoteBoxOf\(this/);
  assert.match(be, /if \(\(patch\.role \|\| patch\.spawned\) && !patch\.transient && this\.followRemoteBoxes\) this\.followRemoteBoxes\('link'\)/);
  assert.match(SRC('branch-relations.mjs'), /B\.followRemoteBoxes\('relation'\)/);
  assert.equal(FOLLOW_META, 'remoteBoxFollow');
});
