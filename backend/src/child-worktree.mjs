// P382: 다른 하네스(agy, omo, codex 등)의 atrium child --worktree. Claude Code는 claude -w가 워크트리를 만들지만(사용자 WorktreeCreate hook도 거기에만 걸린다),
//   다른 하네스는 판이 워크트리를 만들어 그 폴더(--cwd)에서 띄운다.
// - 고정 슬롯 풀: 비-Claude 하네스는 매번 <이름> 폴더를 새로 만들지 않고 wt-1, wt-2, wt-3…(모두 사용 중이면 wt-4…) 고정 경로를 재사용한다.
//   자리는 worktreeRoot가 비면 <리포>/.atrium/worktrees/wt-<n>, 있으면 <위치>/<리포 ID>/wt-<n>.
//   이미 존재하는 빈 슬롯(살아 있는 세션이 점유하지 않고 작업 트리가 깨끗한 슬롯)을 고르면 git worktree add 대신
//   git -C <slotDir> checkout -B worktree-<이름> <기준 커밋>으로 브랜치만 갈아 끼워 기존 폴더 경로를 재사용한다(최초 1회 AGY 신뢰 후 trust_wait 없음).
//   함정 1: 슬롯 재사용 때 checkout -B의 기준에 문자열 'HEAD'를 그대로 넘기면 부모 폴더의 HEAD가 아니라 슬롯에 남아 있던 옛 커밋에서 갈라진다.
//     반드시 부모 폴더(cwd)의 rev-parse HEAD 커밋 해시(또는 명시한 refs/heads/<from>)를 풀어 넘긴다.
//   함정 2: 병렬 spawnChild가 b.spawn()에 세션을 등록하기 전 동시에 makeChildWorktree를 부르면 같은 빈 슬롯을 고를 수 있다.
//     claimedSlots로 슬롯을 즉시 점유하고, 호출부가 세션 등록(또는 실패 되돌리기) 뒤에 release()로 푼다.
//   같은 이름의 브랜치(worktree-<이름>)가 이미 살아 있는 워크트리에 체크아웃돼 있으면 기존처럼 reuse한다.
//   띄우기가 실패하면 새 슬롯은 폴더·새 브랜치를 지우고, 재사용한 슬롯은 폴더를 남긴 채 detached HEAD로 되돌리고 새 브랜치만 지운다.
// - OMO(/ulw-execute)는 체크아웃된 브랜치를 통합 브랜치로 보고 파동 워크트리를 그 브랜치에 직접 합친다. 그래서
//   · omo 하위를 주 체크아웃(연결 워크트리가 아닌 폴더)에서 띄우면 띄우기 응답과 판 알림에 경고 한 줄(막지는 않는다, omoMainWarning)
//   · omo 하위를 --worktree로 띄우면 그 브랜치를 OMO가 쓰는 동안 부모가 커밋·병합하지 말라는 한 줄(omoBranchNote. 새 잠금은 없다)
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { wtBranch, findClaudeWt, cleanWtRoot, slotName, slotWtPath, isSlotWorktree } from './worktree-names.mjs';
import { parseWorktreeList } from './worktree-areas.mjs';
import { STATUS_ARGS, parseStatusZ, dirtyEntries } from './land-git.mjs';
import { ensureAtriumDir } from './doc-check.mjs';
import { sessionMachine } from './remote/machines.mjs';
import { GIT_TIMEOUT_MS } from './git.mjs';

import { textError, textOf } from './text-error.mjs'; // P423: 글은 texts/board-cli.mjs(오류는 글 열쇠: 판 API·/branch가 받는 쪽 언어로 짓는다)
const B = (lang, k, v) => textOf(lang, 'board.' + k, v);
const slash = (p) => (p ? String(p).split(path.sep).join('/') : p);
const normKey = (p) => (p ? String(p).replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase() : '');
const clip = (s, n) => { const t = String(s || '').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };
function gitRun(args, timeout = GIT_TIMEOUT_MS, raw = false) {
  return new Promise((res) => execFile('git', args, { encoding: 'utf8', windowsHide: true, timeout }, (err, out, errOut) => res({ ok: !err, out: raw ? String(out || '') : String(out || ''), err: String(errOut || (err && err.message) || '') })));
}

// 동시에 띄우는 비-Claude 워크트리 세션이 b.spawn 등록 전에 같은 빈 슬롯을 잡지 않도록 임시 점유하고 리포별로 직렬화한다.
// 슬롯 주차(land.mjs · worktree-session.mjs · branch.mjs)도 같은 잠금을 공유해 주차 중 신규 워커 할당과의 경합을 막는다.
const claimedSlots = new Set();
const repoLocks = new Map();
export const isSlotClaimed = (dir) => claimedSlots.has(normKey(dir));
// 슬롯이 임시 점유(claimedSlots) 중이거나 살아 있는 로컬 세션에 의해 점유(occupiedWorktrees) 중인지 확인한다
export function isSlotBusy(b, dir) {
  const k = normKey(dir);
  if (!k) return false;
  if (claimedSlots.has(k)) return true;
  return occupiedWorktrees(b).some((p) => { const o = normKey(p); return o === k || o.startsWith(k + '/'); });
}
export function withRepoLock(root, fn) {
  const key = normKey(root);
  const prev = repoLocks.get(key) || Promise.resolve();
  const next = prev.catch(() => {}).then(fn);
  const tail = next.then(() => { if (repoLocks.get(key) === tail) repoLocks.delete(key); }, () => { if (repoLocks.get(key) === tail) repoLocks.delete(key); });
  repoLocks.set(key, tail);
  return next;
}

// 판이 워크트리를 만드는 하네스인가(Claude Code는 claude -w)
export const boardMakesWorktree = (kind) => !!kind && kind !== 'claude';
// 슬롯(또는 이름) 워크트리 자리. wtRoot가 비면 <리포>/.atrium/worktrees/<slot>, 채우면 <위치>/<리포 ID>/<slot>(root는 주 체크아웃)
export const childWtDir = (root, name, wtRoot = '') => path.normalize(slotWtPath(root, name, wtRoot));
// P386: 판 설정의 워크트리 위치(다듬은 값, 없으면 ''). b: 백엔드(features.settings)
export function boardWtRoot(b) {
  try { const f = b && b.features; return cleanWtRoot(f && f.settings ? f.settings.get().worktreeRoot : ''); } catch { return ''; }
}
// P386: 위치의 드라이브가 없으면 띄우지 않고 까닭을 돌려준다(조용히 저장소 안으로 돌아가지 않는다). 폴더는 git worktree add가 만든다
export function checkWtRoot(wtRoot, exists = fs.existsSync) {
  const r = cleanWtRoot(wtRoot);
  if (!r) return;
  if (!exists(r.slice(0, 3))) throw Object.assign(textError('bad_worktree_root', 'board.cwRootNoDrive', { r }), { worktreeRoot: r });
  if (exists(r) && !fs.statSync(r).isDirectory()) throw Object.assign(textError('bad_worktree_root', 'board.cwRootNotDir', { r }), { worktreeRoot: r });
}
// 살아 있는(닫히지 않은) 로컬 세션들이 점유 중인 폴더 경로 목록(슬롯 점유 판정용)
export function occupiedWorktrees(b) {
  const out = [];
  if (!b || !b.sessions) return out;
  for (const s of b.sessions.values()) {
    if (!s || s.closedAt || sessionMachine(s)) continue;
    const rt = s.rt || {};
    for (const p of [rt.cwd, s.cwd, rt.home && rt.home.path]) if (p) out.push(p);
  }
  return out;
}

// 만드는 길(순수).
//   from: 새 브랜치의 시작(기본 부모 폴더의 HEAD. 모더레이터의 워커면 묶음 브랜치).
//   startRef: 슬롯 재사용(checkout -B)에 쓸 풀린 기준 커밋 해시 또는 refs/heads/<from>(없으면 from).
//   live: 그 리포의 git 워크트리 목록(parseWorktreeList), branchExists: 브랜치 worktree-<이름>이 있나,
//   occupied: 살아 있는 세션이 점유 중인 경로들, dirty: 작업 트리가 더러운 슬롯 경로들,
//   existingDirs: git 목록에 없지만 디스크에 이미 있는 폴더 경로들(또는 dirExists(dir) 함수).
// → { via: 'reuse', dir, branch }
// | { via: 'slot', dir, branch, slot, newBranch, prevHead, git }
// | { via: 'add', dir, branch, slot, newBranch, git }
// | { via: 'blocked', why, dir, branch }
export function childWtPlan({ root, cwd = root, name, live = [], branchExists = false, occupied = [], dirty = [], existingDirs = [], dirExists = null, wtRoot = '', from = 'HEAD', startRef = null, maxSlots = 100 }) {
  const branch = wtBranch(name);
  const nonMain = (live || []).filter((w) => w && !w.main && !w.prunable);
  const hit = findClaudeWt(nonMain, name);
  if (hit) return { via: 'reuse', dir: hit.path, branch: hit.branch || branch };
  const liveByKey = new Map(nonMain.map((w) => [normKey(w.path), w]));
  const occKeys = (occupied || []).map(normKey).filter(Boolean);
  const isOccupied = (k) => occKeys.some((o) => o === k || o.startsWith(k + '/'));
  const dirtySet = new Set((dirty || []).map(normKey).filter(Boolean));
  const dirSet = new Set((existingDirs || []).map(normKey).filter(Boolean));
  const hasDir = (dir, key) => dirSet.has(key) || (typeof dirExists === 'function' && !!dirExists(dir));
  const ref = startRef || from || 'HEAD';
  for (let n = 1; n <= maxSlots; n++) {
    const slot = slotName(n);
    const dir = childWtDir(root, slot, wtRoot);
    const key = normKey(dir);
    if (isOccupied(key)) continue;
    const row = liveByKey.get(key);
    if (row) {
      // 대기 중인 빈 슬롯(detached HEAD, 브랜치 없음)이고 작업 트리가 깨끗할 때만 재사용한다.
      // 다른 브랜치가 걸린 슬롯(미합병 커밋·사람이 두기를 고른 자리 등)은 가로채지 않고 다음 슬롯으로 넘어간다.
      if (!row.detached || row.branch || dirtySet.has(key)) continue;
      if (branchExists) return { via: 'slot', dir, branch, slot, newBranch: false, prevHead: row.head || null, git: ['-C', dir, 'checkout', branch] };
      return { via: 'slot', dir, branch, slot, newBranch: true, prevHead: row.head || null, git: ['-C', dir, 'checkout', '-B', branch, ref] };
    }
    if (hasDir(dir, key)) continue; // git 목록에 없는 알 수 없는 폴더가 있으면 건너뛴다
    if (branchExists) return { via: 'add', dir, branch, slot, newBranch: false, git: ['-C', cwd, 'worktree', 'add', dir, branch] };
    return { via: 'add', dir, branch, slot, newBranch: true, git: ['-C', cwd, 'worktree', 'add', '-b', branch, dir, from || 'HEAD'] };
  }
  return { via: 'blocked', why: 'no_free_slot', dir: null, branch };
}

// 워크트리를 만든다(또는 있는 같은 브랜치 워크트리·빈 슬롯을 다시 쓴다). probe: git.mjs gitProbe(cwd)
//   occupied: 살아 있는 세션이 점유 중인 경로 배열 또는 () => 배열(잠금 안에서 최신 스냅샷을 읽는다)
//   → { dir, branch, base, slot?, via, reused, slotReused, prevHead?, made: { dir, branch }, release }
export async function makeChildWorktree({ cwd, name, probe, wtRoot = '', from = null, occupied = [], _git = gitRun }) {
  const root = (probe && (probe.mainRoot || probe.root)) || cwd;
  return withRepoLock(root, async () => {
    const [list, br, headRev] = await Promise.all([
      _git(['-C', root, 'worktree', 'list', '--porcelain'], GIT_TIMEOUT_MS),
      _git(['-C', root, 'rev-parse', '--verify', '--quiet', 'refs/heads/' + wtBranch(name)], GIT_TIMEOUT_MS),
      from ? Promise.resolve({ ok: true, out: 'refs/heads/' + from }) : _git(['-C', cwd, 'rev-parse', '--verify', '--quiet', 'HEAD'], GIT_TIMEOUT_MS),
    ]);
    if (!list.ok) throw textError('git_failed', 'board.cwGitFailed', { err: clip(list.err || 'git worktree list failed', 300) });
    if (!from && (!headRev.ok || !headRev.out.trim())) throw textError('git_failed', 'board.cwGitFailed', { err: clip(headRev.err || 'git rev-parse HEAD failed', 300) });
    const live = parseWorktreeList(list.out);
    const liveOcc = typeof occupied === 'function' ? occupied() : (occupied || []);
    const allOccupied = [...liveOcc, ...claimedSlots];
    const occKeys = allOccupied.map(normKey).filter(Boolean);
    const isOccupied = (k) => occKeys.some((o) => o === k || o.startsWith(k + '/'));
    // 비점유·detached 슬롯 워크트리의 작업 트리가 깨끗한지 확인(판 런타임 .atrium/.gitignore·진행 메모는 빼고 본다)
    const dirty = [];
    const nonMain = live.filter((w) => w && !w.main && !w.prunable);
    const candidates = nonMain.filter((w) => w.detached && !w.branch && isSlotWorktree(w.path, root, wtRoot) && !isOccupied(normKey(w.path)));
    await Promise.all(candidates.map(async (w) => {
      const st = await _git(['-C', w.path, ...STATUS_ARGS], GIT_TIMEOUT_MS, true);
      if (!st.ok || dirtyEntries(parseStatusZ(st.out), w.path).length > 0) dirty.push(w.path);
    }));
    const freshOcc = typeof occupied === 'function' ? occupied() : (occupied || []);
    const startRef = from ? 'refs/heads/' + from : headRev.out.trim();
    const plan = childWtPlan({
      root, cwd, name, live, branchExists: br.ok && !!br.out.trim(),
      occupied: [...freshOcc, ...claimedSlots], dirty, dirExists: fs.existsSync, wtRoot,
      ...(from ? { from: 'refs/heads/' + from } : {}), startRef,
    });
    const base = from || (probe && probe.branch) || null;
    if (plan.via === 'reuse') return { dir: plan.dir, branch: plan.branch, base, via: 'reuse', reused: true, slotReused: false, made: { dir: false, branch: false }, release: () => {} };
    checkWtRoot(wtRoot); // P386: 새로 만들거나 슬롯을 잡을 때(같은 브랜치 reuse는 자리를 묻지 않는다)
    if (plan.via === 'blocked') throw Object.assign(textError('name_taken', 'board.cwNameTaken', { dir: slash(plan.dir || '') }), { why: plan.why });
    const claimKey = normKey(plan.dir);
    claimedSlots.add(claimKey);
    const release = () => claimedSlots.delete(claimKey);
    try {
      if (plan.via === 'add' && !cleanWtRoot(wtRoot)) ensureAtriumDir(root); // .atrium/worktrees/가 git 밖에 놓이도록 보장
      const r = await gitRun(plan.git);
      if (!r.ok) { release(); throw textError('git_failed', 'board.cwGitFailed', { err: clip(r.err, 300) }); }
    } catch (e) { release(); throw e; }
    return { dir: plan.dir, branch: plan.branch, base, slot: plan.slot, via: plan.via, reused: false, slotReused: plan.via === 'slot', prevHead: plan.prevHead || null, made: { dir: plan.via === 'add', branch: plan.newBranch }, release };
  });
}

// 띄우기가 실패하면 판이 만든 것만 되돌린다(재사용 슬롯은 폴더를 남기고 detached HEAD로 복귀)
export async function undoChildWorktree(wt, root) {
  if (!wt || wt.reused) return;
  try {
    if (wt.via === 'slot') {
      await gitRun(['-C', wt.dir, 'checkout', '--detach', wt.prevHead || 'HEAD']);
      if (wt.made && wt.made.branch) await gitRun(['-C', root, 'branch', '-D', wt.branch]);
      return;
    }
    if (wt.made && wt.made.dir) await gitRun(['-C', root, 'worktree', 'remove', '--force', wt.dir]);
    if (wt.made && wt.made.branch) await gitRun(['-C', root, 'branch', '-D', wt.branch]);
  } finally {
    if (typeof wt.release === 'function') wt.release();
  }
}

// 주 체크아웃 경고(순수). probe: gitProbe(cwd). omo가 아니거나 --worktree면, 또는 git이 아니거나 이미 연결 워크트리면 null
// P423: lang = 받는 부모의 언어(주지 않으면 ko: 옛 글 그대로)
export function omoMainWarning({ kind, worktree = null, probe = null, lang = 'ko' }) {
  if (kind !== 'omo' || worktree || !probe || !probe.isRepo || probe.isWorktree) return null;
  return B(lang, 'omoMainWarn', { branch: probe.branch || 'HEAD', into: probe.branch || B(lang, 'omoThatBranch') });
}
// --worktree omo 하위의 브랜치 표시(순수)
export function omoBranchNote({ kind, branch, name = null, lang = 'ko' }) {
  if (kind !== 'omo' || !branch) return null;
  return B(lang, 'omoBranchNote', { branch, who: name ? '@' + name : B(lang, 'omoThatSub') });
}
