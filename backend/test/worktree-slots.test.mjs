// 비-Claude 하네스(AGY 등) 고정 워크트리 슬롯 풀(.atrium/worktrees/wt-<n> 또는 <worktreeRoot>/<리포 ID>/wt-<n>) 단위 시험.
//   - 슬롯 선택·재사용(checkout -B <기준 커밋>)·병렬 점유(wt-1..wt-4)
//   - 착지·child-kill 뒤 detached HEAD + git clean -fd 보존과 완료 브랜치 삭제(안전장치 dirty/not_merged/head_moved 유지)
//   - .atrium/.gitignore worktrees/ 포함 및 doc-check · know · check-public 스캔 제외
//   - wt-orphans가 대기 중인 detached 슬롯을 주인 없음으로 오인하지 않음
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { Store } from '../src/store.mjs';
import { newRuntime, deriveState, applyTermStatus } from '../src/state.mjs';
import { workspaceOf, worktreeList, gitProbe } from '../src/git.mjs';
import { DeliveryQueue } from '../src/delivery.mjs';
import { Branch } from '../src/branch.mjs';
import { Lander } from '../src/land.mjs';
import { landGit } from '../src/land-git.mjs';
import { childWtPlan, makeChildWorktree, undoChildWorktree, occupiedWorktrees, withRepoLock } from '../src/child-worktree.mjs';
import { slotName, isSlotName, slotWtBase, slotWtPath, isSlotWorktree } from '../src/worktree-names.mjs';
import { ensureAtriumDir, checkDocs, RUNTIME_DIRS } from '../src/doc-check.mjs';
import { kindOf, listFiles } from '../src/know-sources.mjs';
import { attachWtOrphans } from '../src/wt-orphans.mjs';
import { WorktreeSessions } from '../src/worktree-session.mjs';
import { spawnPlanOf } from '../src/backend.mjs';
import { DEFAULTS } from '../src/settings.mjs';
import { blockedPath } from '../../scripts/check-public.mjs';

const tmp = (p = 'mtask-slots-') => fs.mkdtempSync(path.join(os.tmpdir(), p));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const G = (dir, ...a) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...a], { encoding: 'utf8', windowsHide: true }).trim();
const slash = (p) => String(p).split(path.sep).join('/');
const same = (a, b) => slash(path.resolve(a)).toLowerCase() === slash(path.resolve(b)).toLowerCase();
const commit = (dir, file, text, msg = file) => { fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true }); fs.writeFileSync(path.join(dir, file), text); G(dir, 'add', '.'); G(dir, 'commit', '-q', '-m', msg); return G(dir, 'rev-parse', 'HEAD'); };
const hasRef = (dir, ref) => { try { G(dir, 'rev-parse', '--verify', '--quiet', ref); return true; } catch { return false; } };

function repo() {
  const dir = tmp();
  G(dir, 'init', '-q', '-b', 'dev');
  commit(dir, 'a.txt', 'a\n', 'init');
  return dir;
}

function memStore() {
  const meta = new Map(); const events = [];
  return { events, getMeta: (k) => (meta.has(k) ? JSON.parse(meta.get(k)) : null), setMeta: (k, v) => meta.set(k, JSON.stringify(v)), addEvent: (sid, type, data) => events.push({ sid, type, data }) };
}

async function board({ dir = repo(), worktreeRoot = '', spawnFail = false } = {}) {
  const store = new Store(path.join(tmp('mtask-slots-db-'), 'board.db'));
  const ws = await workspaceOf(dir);
  try { store.insertWorkspace({ ...ws, createdAt: 1 }); } catch {}
  const cfg = { profile: 'dev', terminalSession: 'atrium-dev-slots', port: 0, dataDir: dir, sessionsDir: path.join(dir, 'sessions'), inputQuietMs: 3000, submitConfirmMs: 3000, deliveryMaxWaitMs: 60000, submitRetries: 0 };
  const b = {
    cfg, apiToken: 't', store, sessions: new Map(), bus: new EventEmitter(), killing: new Set(), spawned: [], fail: spawnFail,
    api: { broadcast: () => {} }, log: () => {}, requireTerminal: () => {},
    adapter: { backend: 'hc', connected: true, readScreen: async () => '' },
    features: { settings: { get: () => ({ ...DEFAULTS, worktreeRoot }) } },
    hooked: (s) => s.rt.hooked !== false,
    summary: (s) => { const d = deriveState(s.rt); return { state: d.state, ask: d.ask || null, error: d.error || null }; },
    ensureLink(from, to, patch = {}) { let l = store.linkByPair(from, to); if (!l) { l = { linkId: 'l' + crypto.randomBytes(4).toString('hex'), from, to, role: patch.role ?? null, spawned: !!patch.spawned, observed: false, createdAt: Date.now() }; store.insertLink(l); } return store.getLink(l.linkId); },
    linkEvent(l, kind, text = null, data = null) { return store.addLinkEvent(l.linkId, kind, text, data); },
    broadcastSession(s) { if (b.sessions.has(s.sessionId)) b.bus.emit('session', s, b.summary(s)); },
    async spawn(p) {
      b.spawned.push(p);
      if (b.fail) throw Object.assign(new Error('spawn failed'), { code: 'spawn_failed' });
      const s = add(p.name, { kind: p.kind || (p.launcherDef && p.launcherDef.harness) || 'claude', parentSessionId: p.parentSessionId || null, cwd: p.cwd, worker: p.worker || null });
      if (p.branch) b.branch.noteChild(s.sessionId, p.branch);
      return { sessionId: s.sessionId, trust: { needsTrust: false } };
    },
    async kill(p) {
      const s = b.sessions.get(p.session);
      if (!s) return { closed: false };
      s.closedAt = Date.now();
      b.sessions.delete(s.sessionId);
      store.updateSession(s.sessionId, { closedAt: s.closedAt });
      b.bus.emit('closed', s, 'killed');
      return { closed: true, name: s.name };
    },
    closeSession(s) { s.closedAt = Date.now(); b.sessions.delete(s.sessionId); },
  };
  b.queue = new DeliveryQueue({ store, cfg, view: (sid) => { const s = b.sessions.get(sid); if (!s) return { closed: true }; return { state: deriveState(s.rt).state, agentPresent: true, termConnected: true, lastUserInputAt: 0, closed: false, kind: s.kind, hooked: b.hooked(s) }; }, send: async () => {} });
  b.branch = new Branch(b, { readyWaitMs: 30, submitWaitMs: 10, noticeBatchMs: 20, land: { cleanDelayMs: 10, closeDelayMs: 10, leftoverDelaysMs: [] } });
  const add = (name, { kind = 'claude', ...extra } = {}) => {
    const s = { sessionId: crypto.randomUUID(), name, cwd: dir, paneId: name + ':p1', agentName: name, permissionMode: 'manual', kind, origin: 'board', parentSessionId: null, workspaceKey: ws.key, rt: newRuntime({ kind, hooked: kind === 'claude' }), createdAt: Date.now(), ...extra };
    s.rt.term.present = true; s.rt.phase = 'running'; applyTermStatus(s.rt, 'idle');
    store.insertSession({ ...s, settingsPath: '', hookToken: '', runtime: s.rt });
    b.sessions.set(s.sessionId, s);
    return s;
  };
  return { b, dir, ws, add, stop: async () => { b.queue.stop(); b.branch.notices.stop(); await sleep(40); store.close(); } };
}

test('슬롯 이름·경로 판별: .atrium/worktrees/wt-<n> 및 <worktreeRoot>/<리포 ID>/wt-<n>만 슬롯으로 본다', () => {
  assert.equal(slotName(1), 'wt-1');
  assert.equal(isSlotName('wt-1'), true);
  assert.equal(isSlotName('wt-12'), true);
  assert.equal(isSlotName('wt-0'), false);
  assert.equal(isSlotName('wt-1230-a'), false, '자동 이름(wt-MMDD-a)은 슬롯이 아니다');
  const root = 'C:/Work/app';
  assert.equal(slotWtBase(root, ''), 'C:/Work/app/.atrium/worktrees/');
  assert.equal(slotWtPath(root, 2, ''), 'C:/Work/app/.atrium/worktrees/wt-2');
  assert.equal(slotWtPath(root, 2, 'E:/wt'), 'E:/wt/C_Work_app/wt-2');
  assert.equal(isSlotWorktree('C:/Work/app/.atrium/worktrees/wt-1', root, ''), true);
  assert.equal(isSlotWorktree('C:\\Work\\app\\.atrium\\worktrees\\wt-3\\', root, ''), true);
  assert.equal(isSlotWorktree('E:/wt/C_Work_app/wt-4', root, 'E:/wt'), true);
  assert.equal(isSlotWorktree('C:/Work/app/.claude/worktrees/wt-1', root, ''), false, 'Claude Code 경로는 슬롯이 아니다');
  assert.equal(isSlotWorktree('C:/Work/app/.atrium/worktrees/feat', root, ''), false);
  assert.equal(isSlotWorktree('C:/Work/app/.atrium/worktrees/wt-1/sub', root, ''), false);
});

test('childWtPlan 순수 함수: detached 빈 슬롯은 checkout -B로 재사용, 점유·브랜치 걸림·더러운 슬롯은 건너뛰어 wt-4까지 확장', () => {
  const root = 'C:/Work/app';
  const s1 = path.normalize(slotWtPath(root, 1));
  const s2 = path.normalize(slotWtPath(root, 2));
  const s3 = path.normalize(slotWtPath(root, 3));
  const s4 = path.normalize(slotWtPath(root, 4));
  const live = [
    { path: root, branch: 'dev', main: true },
    { path: slash(s1), branch: null, detached: true, head: '1111111' },
    { path: slash(s2), branch: 'worktree-old', detached: false, head: '2222222' },
    { path: slash(s3), branch: null, detached: true, head: '3333333' },
  ];
  // wt-1 점유, wt-2 브랜치 걸림(미주차) → wt-3 재사용(checkout -B + startRef)
  const p = childWtPlan({ root, name: 'task-c', live, occupied: [s1], startRef: 'abcdef1234' });
  assert.equal(p.via, 'slot');
  assert.equal(p.slot, 'wt-3');
  assert.equal(p.dir, s3);
  assert.deepEqual(p.git, ['-C', s3, 'checkout', '-B', 'worktree-task-c', 'abcdef1234']);
  // wt-1 점유, wt-2 미주차, wt-3 더러움 → wt-4 새로 생성
  const pDirty = childWtPlan({ root, name: 'task-d', live, occupied: [s1], dirty: [s3] });
  assert.equal(pDirty.via, 'add');
  assert.equal(pDirty.slot, 'wt-4');
  assert.equal(pDirty.dir, s4);
  // wt-1..3 모두 점유 → wt-4 새로 생성
  const p4 = childWtPlan({ root, name: 'task-d', live, occupied: [s1, s2, s3] });
  assert.equal(p4.via, 'add');
  assert.equal(p4.slot, 'wt-4');
  assert.equal(p4.dir, s4);
  // 브랜치 worktree-task-c가 이미 있고 wt-1이 detached로 비어 있으면 checkout <branch>(기존 커밋 보존)
  const pb = childWtPlan({ root, name: 'task-c', live, branchExists: true });
  assert.equal(pb.via, 'slot');
  assert.equal(pb.newBranch, false);
  assert.deepEqual(pb.git, ['-C', s1, 'checkout', 'worktree-task-c']);
});

test('병렬 점유: AGY 워커 4개를 동시에 띄우면 wt-1, wt-2, wt-3, wt-4를 겹치지 않게 잡는다', async () => {
  const { b, dir, add, stop } = await board();
  try {
    const lead = add('lead', { kind: 'agy' });
    const rs = await Promise.all([
      b.branch.spawnChild(lead, { name: 'w1', kind: 'agy', worktree: 'feat-1', wait: false }),
      b.branch.spawnChild(lead, { name: 'w2', kind: 'agy', worktree: 'feat-2', wait: false }),
      b.branch.spawnChild(lead, { name: 'w3', kind: 'agy', worktree: 'feat-3', wait: false }),
      b.branch.spawnChild(lead, { name: 'w4', kind: 'agy', worktree: 'feat-4', wait: false }),
    ]);
    const folders = rs.map((r) => path.basename(r.worktreePath)).sort();
    assert.deepEqual(folders, ['wt-1', 'wt-2', 'wt-3', 'wt-4']);
    for (const r of rs) {
      assert.ok(isSlotWorktree(r.worktreePath, dir, ''), r.worktreePath);
      assert.equal(G(r.worktreePath, 'rev-parse', '--abbrev-ref', 'HEAD'), r.worktreeBranch);
    }
    // 주 체크아웃의 .atrium/.gitignore에 /worktrees/가 들어가 git status에 worktrees가 안 보인다
    const ig = fs.readFileSync(path.join(dir, '.atrium', '.gitignore'), 'utf8');
    assert.match(ig, /^\/worktrees\/$/m);
    assert.doesNotMatch(G(dir, 'status', '--porcelain'), /worktrees/);
  } finally { await stop(); }
});

test('착지 치우기 → detached HEAD + git clean -fd로 슬롯 보존·브랜치 삭제 → 부모 새 커밋 뒤 같은 슬롯(wt-1) 재사용', async () => {
  const { b, dir, add, stop } = await board();
  try {
    const lead = add('lead', { kind: 'agy' });
    const r1 = await b.branch.spawnChild(lead, { name: 'w1', kind: 'agy', worktree: 'alpha', wait: false });
    const slot1 = r1.worktreePath;
    assert.ok(same(slot1, path.join(dir, '.atrium', 'worktrees', 'wt-1')));

    // 작업 후 커밋 + 착지
    const tip1 = commit(slot1, 'alpha.txt', 'alpha\n', 'alpha work');
    // 진행 메모도 남긴다
    fs.mkdirSync(path.join(slot1, '.atrium', 'progress'), { recursive: true });
    fs.writeFileSync(path.join(slot1, '.atrium', 'progress', 'w1-u1.md'), '# memo\n');
    const landed = landGit({ cwd: slot1, branch: 'worktree-alpha', target: 'dev', holder: dir });
    assert.equal(landed.ok, true, JSON.stringify(landed));
    assert.equal(G(dir, 'rev-parse', 'dev'), tip1);

    // 세션을 닫고 Lander.clean 실행
    const s1 = [...b.sessions.values()].find((x) => x.name === 'w1');
    b.closeSession(s1);
    const cleaned = await b.branch.lander.clean({ root: dir, worktree: slot1, branch: 'worktree-alpha', target: 'dev', holder: dir });
    assert.equal(cleaned.ok, true, JSON.stringify(cleaned));
    assert.equal(cleaned.slot, true);
    assert.equal(cleaned.parked, true);
    assert.equal(cleaned.worktree, true);
    assert.equal(cleaned.branch, true);
    // 슬롯 폴더는 삭제되지 않고 detached HEAD로 남아 있어야 한다
    assert.ok(fs.existsSync(slot1), '슬롯 폴더가 보존된다');
    assert.equal(G(slot1, 'rev-parse', '--abbrev-ref', 'HEAD'), 'HEAD', 'detached HEAD 상태');
    assert.equal(G(slot1, 'rev-parse', 'HEAD'), tip1);
    assert.equal(hasRef(dir, 'refs/heads/worktree-alpha'), false, '완료된 브랜치는 삭제된다');
    // 진행 메모는 주 체크아웃으로 옮겨지고 슬롯 안에서는 비워진다
    assert.ok(fs.existsSync(path.join(dir, '.atrium', 'progress', 'w1-u1.md')));
    assert.equal(fs.existsSync(path.join(slot1, '.atrium', 'progress', 'w1-u1.md')), false);

    // 부모(주 체크아웃)에서 새 커밋을 하나 더 올린 뒤 다음 AGY 워커를 띄운다
    const newer = commit(dir, 'main-next.txt', 'next\n', 'main next');
    const r2 = await b.branch.spawnChild(lead, { name: 'w2', kind: 'agy', worktree: 'beta', wait: false });
    assert.ok(same(r2.worktreePath, slot1), '같은 wt-1 경로를 재사용한다');
    assert.equal(G(slot1, 'rev-parse', '--abbrev-ref', 'HEAD'), 'worktree-beta');
    assert.equal(G(slot1, 'rev-parse', 'HEAD'), newer, '슬롯의 옛 커밋이 아니라 부모의 최신 HEAD에서 갈라진다');
    assert.ok(fs.existsSync(path.join(slot1, 'main-next.txt')));
  } finally { await stop(); }
});

test('슬롯 치우기 안전장치: dirty·미합병 커밋·head_moved는 기존처럼 거절하고 슬롯을 건드리지 않는다', async () => {
  const dir = repo();
  const probe = await gitProbe(dir);
  const gw = await makeChildWorktree({ cwd: dir, name: 'safe1', probe });
  gw.release();
  const slot1 = gw.dir;
  const L = new Lander({ store: memStore(), sessions: new Map(), log: () => {} }, { nameOf: () => null }, { cleanDelayMs: 10, leftoverDelaysMs: [] });

  // 1) 미합병 커밋 → not_merged
  commit(slot1, 'unmerged.txt', 'u\n', 'unmerged');
  const rUnmerged = await L.clean({ root: dir, worktree: slot1, branch: 'worktree-safe1', target: 'dev', holder: dir });
  assert.equal(rUnmerged.ok, false); assert.equal(rUnmerged.why, 'not_merged');
  assert.equal(G(slot1, 'rev-parse', '--abbrev-ref', 'HEAD'), 'worktree-safe1');

  // 2) 착지 후 추적 안 한 파일 → dirty
  assert.equal(landGit({ cwd: slot1, branch: 'worktree-safe1', target: 'dev', holder: dir }).ok, true);
  fs.writeFileSync(path.join(slot1, 'draft.txt'), 'draft\n');
  const rDirty = await L.clean({ root: dir, worktree: slot1, branch: 'worktree-safe1', target: 'dev', holder: dir });
  assert.equal(rDirty.ok, false); assert.equal(rDirty.why, 'dirty');
  assert.ok(fs.existsSync(path.join(slot1, 'draft.txt')));
  fs.unlinkSync(path.join(slot1, 'draft.txt'));

  // 3) 브랜치가 바뀜 → head_moved
  G(slot1, 'checkout', '-q', '-b', 'side');
  const rMoved = await L.clean({ root: dir, worktree: slot1, branch: 'worktree-safe1', target: 'dev', holder: dir });
  assert.equal(rMoved.ok, false); assert.equal(rMoved.why, 'head_moved');
  G(slot1, 'checkout', '-q', 'worktree-safe1');

  // 4) 깨끗하고 합쳐짐 → detached로 정리
  const rOk = await L.clean({ root: dir, worktree: slot1, branch: 'worktree-safe1', target: 'dev', holder: dir });
  assert.equal(rOk.ok, true, JSON.stringify(rOk));
  assert.equal(rOk.parked, true);
  assert.equal(G(slot1, 'rev-parse', '--abbrev-ref', 'HEAD'), 'HEAD');
});

test('재사용 슬롯에서 spawn 실패(undoChildWorktree): 슬롯 폴더는 남기고 detached HEAD로 복귀 + 새 브랜치만 삭제', async () => {
  const dir = repo();
  const probe = await gitProbe(dir);
  const gw1 = await makeChildWorktree({ cwd: dir, name: 'first', probe });
  gw1.release();
  const slot1 = gw1.dir;
  // detached로 주차
  G(slot1, 'checkout', '-q', '--detach', 'dev');
  G(dir, 'branch', '-D', 'worktree-first');
  // 슬롯 재사용 후 undo
  const gw2 = await makeChildWorktree({ cwd: dir, name: 'second', probe });
  assert.equal(gw2.via, 'slot');
  assert.equal(gw2.slotReused, true);
  assert.ok(same(gw2.dir, slot1));
  await undoChildWorktree(gw2, dir);
  assert.ok(fs.existsSync(slot1), '재사용 슬롯 폴더는 지우지 않는다');
  assert.equal(G(slot1, 'rev-parse', '--abbrev-ref', 'HEAD'), 'HEAD');
  assert.equal(hasRef(dir, 'refs/heads/worktree-second'), false);
});

test('--keep 워커 child-kill: 슬롯 워크트리를 지우지 않고 detached로 보존 + 브랜치 삭제', async () => {
  const { b, dir, add, stop } = await board();
  try {
    const lead = add('lead', { kind: 'agy' });
    const r = await b.branch.spawnChild(lead, { name: 'kw', kind: 'agy', worktree: 'keep-a', keep: true, wait: false });
    const slot1 = r.worktreePath;
    commit(slot1, 'k.txt', 'k\n', 'keep work');
    assert.equal(landGit({ cwd: slot1, branch: 'worktree-keep-a', target: 'dev', holder: dir }).ok, true);
    const child = [...b.sessions.values()].find((x) => x.name === 'kw');
    b.branch.lander.keepOpen(child, { root: dir, worktree: slot1, branch: 'worktree-keep-a', target: 'dev', holder: dir });
    const killed = await b.branch.killChild(lead, { name: 'kw' });
    assert.equal(killed.killed[0].closed, true);
    assert.equal(killed.killed[0].worktree, 'removed');
    assert.ok(fs.existsSync(slot1), '슬롯 폴더 보존');
    assert.equal(G(slot1, 'rev-parse', '--abbrev-ref', 'HEAD'), 'HEAD');
    assert.equal(hasRef(dir, 'refs/heads/worktree-keep-a'), false);
  } finally { await stop(); }
});

test('wt-orphans: 대기 중인 detached 슬롯은 주인 없음으로 치지 않는다', async () => {
  const dir = repo();
  const probe = await gitProbe(dir);
  const gw = await makeChildWorktree({ cwd: dir, name: 'orph', probe });
  gw.release();
  G(gw.dir, 'checkout', '-q', '--detach', 'dev');
  G(dir, 'branch', '-D', 'worktree-orph');
  const wts = (await worktreeList(dir)).filter((w) => !w.main);
  let cleanCalled = 0;
  const orphans = attachWtOrphans({
    store: memStore(), sessions: new Map(), log: () => {},
    lander: { clean: async () => { cleanCalled++; return { ok: true }; } },
  }, { graceMs: 0 });
  orphans.scan({ key: slash(dir).toLowerCase(), root: dir }, wts, () => 0);
  await sleep(30);
  assert.equal(cleanCalled, 0, '주차된 detached 슬롯은 주인 없음 정리를 타지 않는다');
  assert.equal(orphans.status.size, 0);
  assert.equal(orphans.since.size, 0);
});

test('.atrium/worktrees/ 무시: ensureAtriumDir · doc-check · know-sources · check-public 모두 스캔/공개에서 제외한다', async () => {
  assert.ok(RUNTIME_DIRS.includes('worktrees'));
  assert.ok(blockedPath('.atrium/worktrees/wt-1/README.md'), 'check-public이 .atrium/worktrees/를 막는다');
  assert.equal(kindOf('.atrium/worktrees/wt-1/README.md'), null, 'know kindOf 제외');
  assert.equal(kindOf('.atrium/worktrees/wt-1/.atrium/BRIEF.md'), null);

  const dir = repo();
  ensureAtriumDir(dir);
  assert.match(fs.readFileSync(path.join(dir, '.atrium', '.gitignore'), 'utf8'), /^\/worktrees\/$/m);
  // 정본 문서 하나를 두어 checkDocs를 켠다
  fs.writeFileSync(path.join(dir, '.atrium', 'BRIEF.md'), '# BRIEF\n\n내용\n');
  fs.mkdirSync(path.join(dir, '.atrium', 'worktrees', 'wt-1'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.atrium', 'worktrees', 'wt-1', 'README.md'), '# slot readme\n');
  fs.writeFileSync(path.join(dir, '.atrium', 'worktrees', 'wt-1', 'notes.md'), 'unique_slot_token_xyz\n');
  G(dir, 'add', '.atrium/.gitignore', '.atrium/BRIEF.md');
  G(dir, 'commit', '-q', '-m', 'docs');

  const docRes = await checkDocs(dir);
  assert.equal(docRes.on, true);
  assert.equal(docRes.problems.some((p) => p.code === 'shape' && String(p.file).includes('worktrees')), false, JSON.stringify(docRes.problems));

  const listed = listFiles(dir).files.map((f) => f.rel);
  assert.equal(listed.some((r) => r.startsWith('.atrium/worktrees/')), false, JSON.stringify(listed));
});

test('병렬 슬롯 재사용·미주차 슬롯 보호·worktreeRoot 슬롯 치우기', async () => {
  const wtRoot = slash(path.join(tmp('mtask-slots-root-'), 'wt'));
  const { b, dir, add, stop } = await board({ worktreeRoot: wtRoot });
  try {
    const lead = add('lead', { kind: 'agy' });
    // 1) wt-1, wt-2 두 슬롯을 만들고 착지·치우기로 detached 주차
    const r1 = await b.branch.spawnChild(lead, { name: 'a1', kind: 'agy', worktree: 'p1', wait: false });
    const r2 = await b.branch.spawnChild(lead, { name: 'a2', kind: 'agy', worktree: 'p2', wait: false });
    assert.deepEqual([path.basename(r1.worktreePath), path.basename(r2.worktreePath)], ['wt-1', 'wt-2']);
    for (const [nm, r] of [['a1', r1], ['a2', r2]]) {
      const s = [...b.sessions.values()].find((x) => x.name === nm);
      b.closeSession(s);
      const c = await b.branch.lander.clean({ root: dir, worktree: r.worktreePath, branch: r.worktreeBranch, target: 'dev', holder: dir });
      assert.equal(c.ok, true, JSON.stringify(c));
      assert.equal(c.parked, true);
      assert.ok(fs.existsSync(r.worktreePath), 'worktreeRoot 슬롯 폴더도 보존된다');
    }
    // 2) 주차된 wt-1, wt-2를 동시에 2개 띄워도 경합 없이 각각 wt-1, wt-2를 재사용한다
    const [b1, b2] = await Promise.all([
      b.branch.spawnChild(lead, { name: 'b1', kind: 'agy', worktree: 'q1', wait: false }),
      b.branch.spawnChild(lead, { name: 'b2', kind: 'agy', worktree: 'q2', wait: false }),
    ]);
    assert.deepEqual([path.basename(b1.worktreePath), path.basename(b2.worktreePath)].sort(), ['wt-1', 'wt-2']);
    // 3) 세션을 닫되 치우지 않아 브랜치가 그대로 걸린(미주차) wt-1은 가로채지 않고 wt-3을 새로 쓴다
    b.closeSession([...b.sessions.values()].find((x) => x.name === 'b1'));
    const b3 = await b.branch.spawnChild(lead, { name: 'b3', kind: 'agy', worktree: 'q3', wait: false });
    assert.equal(path.basename(b3.worktreePath), 'wt-3');
    assert.equal(G(b1.worktreePath, 'rev-parse', '--abbrev-ref', 'HEAD'), b1.worktreeBranch, '미주차 슬롯의 브랜치는 그대로 보존된다');
  } finally { await stop(); }
});

test('일반 슬롯 워커 child-kill 즉시 주차·worktree.discard 슬롯 보존·AGY bare spawn 권한 기본값', async () => {
  // 1) 런처 없이 kind: 'agy'로 띄울 때 기본 권한 모드는 auto다
  const agyPlan = spawnPlanOf({}, { kind: 'agy' });
  assert.equal(agyPlan.permissionMode, 'auto');
  assert.equal(spawnPlanOf({}, { kind: 'agy', permissionMode: 'bypassPermissions' }).permissionMode, 'bypassPermissions');
  assert.equal(spawnPlanOf({}, { kind: 'claude' }).permissionMode, 'manual');

  // 2) 일반(non-keep) AGY 슬롯 워커를 child-kill로 닫으면 30분 유예 없이 즉시 detached 주차돼 다음 워커가 wt-1을 재사용한다
  const { b, dir, add, stop } = await board();
  try {
    const lead = add('lead', { kind: 'agy' });
    const r1 = await b.branch.spawnChild(lead, { name: 'w1', kind: 'agy', worktree: 'quick-a', wait: false });
    const slot1 = r1.worktreePath;
    assert.equal(path.basename(slot1), 'wt-1');
    const killed = await b.branch.killChild(lead, { name: 'w1' });
    assert.equal(killed.killed[0].closed, true);
    assert.equal(killed.killed[0].worktree, 'removed');
    assert.ok(fs.existsSync(slot1), 'child-kill 뒤에도 슬롯 폴더가 보존된다');
    assert.equal(G(slot1, 'rev-parse', '--abbrev-ref', 'HEAD'), 'HEAD', '즉시 detached 주차된다');
    const r2 = await b.branch.spawnChild(lead, { name: 'w2', kind: 'agy', worktree: 'quick-b', wait: false });
    assert.ok(same(r2.worktreePath, slot1), '다음 워커가 wt-2를 만들지 않고 wt-1을 바로 재사용한다');

    // 3) WorktreeSessions.removeDirect(worktree.discard): force:false는 미추적 파일이 있으면 거절하고, 깨끗할 때는 진행 메모 백업·정리 후 detached 주차한다
    b.closeSession([...b.sessions.values()].find((x) => x.name === 'w2'));
    const ws = new WorktreeSessions(b);
    fs.writeFileSync(path.join(slot1, 'unsaved.txt'), 'keep me\n');
    const drDirty = await ws.removeDirect({ root: dir, path: slot1, branch: r2.worktreeBranch, target: 'dev', keepBranch: false, force: false });
    assert.equal(drDirty.removed, false);
    assert.equal(drDirty.error, 'dirty');
    assert.ok(fs.existsSync(path.join(slot1, 'unsaved.txt')), 'force:false일 때 미추적 파일은 지우지 않는다');
    fs.unlinkSync(path.join(slot1, 'unsaved.txt'));
    fs.mkdirSync(path.join(slot1, '.atrium', 'progress'), { recursive: true });
    fs.writeFileSync(path.join(slot1, '.atrium', 'progress', 'w2-note.md'), '# memo\n');
    const dr = await ws.removeDirect({ root: dir, path: slot1, branch: r2.worktreeBranch, target: 'dev', keepBranch: false, force: false });
    assert.equal(dr.removed, true, JSON.stringify(dr));
    assert.equal(dr.parked, true);
    assert.equal(dr.branchDeleted, true);
    assert.ok(fs.existsSync(slot1), 'discard 뒤에도 슬롯 폴더가 남아 신뢰가 유지된다');
    assert.equal(G(slot1, 'rev-parse', '--abbrev-ref', 'HEAD'), 'HEAD');
    assert.ok(fs.existsSync(path.join(dir, '.atrium', 'progress', 'w2-note.md')), '진행 메모가 주 체크아웃으로 백업된다');
    assert.equal(fs.existsSync(path.join(slot1, '.atrium', 'progress', 'w2-note.md')), false, '슬롯 안 진행 메모는 비워 다음 워커 누출을 막는다');
  } finally { await stop(); }
});

test('슬롯 주차↔할당 잠금 직렬화(P1): withRepoLock 공유로 clean·removeDirect·child-kill 주차가 동시 makeChildWorktree와 겹치지 않는다', async () => {
  const { b, dir, add, stop } = await board();
  try {
    const lead = add('lead', { kind: 'agy' });

    // 1) Lander.clean 슬롯 주차가 withRepoLock을 공유해 잠금 보유 중에는 주차가 시작되지 않고 해제 뒤 실행된다
    const r1 = await b.branch.spawnChild(lead, { name: 'lock-w1', kind: 'agy', worktree: 'lock-a', wait: false });
    const slot1 = r1.worktreePath;
    const s1 = [...b.sessions.values()].find((x) => x.name === 'lock-w1');
    b.closeSession(s1);
    fs.mkdirSync(path.join(slot1, '.atrium', 'progress'), { recursive: true });
    fs.writeFileSync(path.join(slot1, '.atrium', 'progress', 'old-memo.md'), '# old\n');

    const order1 = [];
    let releaseHold1;
    const hold1 = withRepoLock(dir, async () => {
      order1.push('hold:start');
      await new Promise((res) => { releaseHold1 = res; });
      order1.push('hold:end');
    });
    const cleanP = b.branch.lander.clean({ root: dir, worktree: slot1, branch: r1.worktreeBranch, target: 'dev', holder: dir }).then((res) => {
      order1.push('clean:done');
      return res;
    });
    await sleep(40);
    assert.deepEqual(order1, ['hold:start'], 'withRepoLock 보유 중에는 Lander.clean 슬롯 주차가 먼저 끝나지 않는다');
    assert.equal(G(slot1, 'rev-parse', '--abbrev-ref', 'HEAD'), r1.worktreeBranch, '잠금 해제 전에는 슬롯이 detached 되지 않는다');
    releaseHold1();
    const [, cleanRes] = await Promise.all([hold1, cleanP]);
    assert.equal(cleanRes.ok, true);
    assert.equal(cleanRes.parked, true);
    assert.deepEqual(order1, ['hold:start', 'hold:end', 'clean:done']);

    // 2) WorktreeSessions.removeDirect 슬롯 주차도 withRepoLock을 공유해 동시 makeChildWorktree와 직렬화된다
    const r2 = await b.branch.spawnChild(lead, { name: 'lock-w2', kind: 'agy', worktree: 'lock-b', wait: false });
    assert.ok(same(r2.worktreePath, slot1));
    b.closeSession([...b.sessions.values()].find((x) => x.name === 'lock-w2'));
    const ws = new WorktreeSessions(b);
    const order2 = [];
    let releaseHold2;
    const hold2 = withRepoLock(dir, async () => {
      order2.push('hold:start');
      await new Promise((res) => { releaseHold2 = res; });
      order2.push('hold:end');
    });
    const rmP = ws.removeDirect({ root: dir, path: slot1, branch: r2.worktreeBranch, target: 'dev', keepBranch: false, force: false }).then((res) => {
      order2.push('removeDirect:done');
      return res;
    });
    await sleep(40);
    assert.deepEqual(order2, ['hold:start'], 'withRepoLock 보유 중에는 removeDirect 슬롯 주차가 대기한다');
    assert.equal(G(slot1, 'rev-parse', '--abbrev-ref', 'HEAD'), r2.worktreeBranch);
    releaseHold2();
    const [, rmRes] = await Promise.all([hold2, rmP]);
    assert.equal(rmRes.removed, true);
    assert.equal(rmRes.parked, true);
    assert.deepEqual(order2, ['hold:start', 'hold:end', 'removeDirect:done']);

    // 3) child-kill 즉시 주차와 동시 makeChildWorktree 경합: 주차 완료 뒤 신규 워커가 안전하게 같은 슬롯을 받고 파일·메모가 지워지지 않는다
    const r3 = await b.branch.spawnChild(lead, { name: 'lock-w3', kind: 'agy', worktree: 'lock-c', wait: false });
    assert.ok(same(r3.worktreePath, slot1));
    fs.mkdirSync(path.join(slot1, '.atrium', 'progress'), { recursive: true });
    fs.writeFileSync(path.join(slot1, '.atrium', 'progress', 'w3-memo.md'), '# w3\n');
    const probe = await gitProbe(dir);
    const [killed, nextWt] = await Promise.all([
      b.branch.killChild(lead, { name: 'lock-w3' }),
      makeChildWorktree({ cwd: dir, name: 'lock-next', probe, occupied: () => occupiedWorktrees(b) }),
    ]);
    try {
      assert.equal(killed.killed[0].closed, true);
      assert.equal(G(nextWt.dir, 'rev-parse', '--abbrev-ref', 'HEAD'), 'worktree-lock-next');
      // 신규 워커 할당 뒤에도 이전 워커의 비동기 주차가 신규 파일을 지우지 않는다
      fs.writeFileSync(path.join(nextWt.dir, 'new-worker.txt'), 'fresh\n');
      await sleep(30);
      assert.ok(fs.existsSync(path.join(nextWt.dir, 'new-worker.txt')));
    } finally { nextWt.release(); }
  } finally { await stop(); }
});
