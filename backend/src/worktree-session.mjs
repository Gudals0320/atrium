// P321: 빠른 워크트리 세션과 착지 맡기기(설계 P318 4절, 조각 S4·S5). 사람이 판에서 워크트리 세션을 띄우고, 다 되면 카드 메뉴로 그 세션에게 착지를 맡긴다.
//   2026-12-10: 병합 봇(merger)을 걷었다. 예전 "병합 맡기기"는 merger에게 넘겼고, 지금 "착지 맡기기"는 그 세션이 스스로 atrium land로 착지한다.
// - 띄우기(판 API session.worktree { workspace, name, launcher, peerOf?, prompt? }): 리포 워크스페이스에서만. 부모 세션이 없는 사람의 띄우기라
//   atrium child가 아니라 Backend.spawn에 worktree 값을 더한 꼴이다.
//   · Claude Code: claude -w <이름>(지금처럼. 브랜치는 Claude Code가 worktree-<이름>으로 만든다. 자리는 기본 .claude/worktrees/<이름>이고
//     사용자의 WorktreeCreate hook이 다른 곳(다른 드라이브)에 만들 수 있다. P337: 판은 자리를 짐작하지 않고 git 워크트리 목록의 브랜치로 찾는다).
//     신뢰를 받지 않은 리포면 리포 뿌리에서 먼저 띄워 신뢰 질문을 카드에 보이고, 사람이 답해 ready가 되면 같은 패널에서 claude -w로 다시 띄운다
//     (하위의 신뢰 관문과 같은 길, branch.mjs relaunchInWorktree. 첫 지시는 다시 띄운 뒤에 넣는다). 신뢰는 대신 답하지 않는다.
//   · 다른 하네스: 판이 git worktree add -b worktree-<이름> <리포>/.claude/worktrees/<이름> <리포의 지금 브랜치>로 만든 뒤 그 폴더(--cwd)에서 띄운다.
//     브랜치 이름이 Claude Code와 같아 워크트리 상자(worktrees.mjs)·착지 판정(land-plan.mjs)·치우기가 하네스와 상관없이 같은 길을 쓴다(사용자 hook은 Claude Code에만 걸린다).
//     이것이 판의 첫 git 쓰기다(사람이 띄울 때만). 띄우기가 실패하면 만든 워크트리와 브랜치를 지운다.
//     P386: 판 설정 워크트리 위치(worktreeRoot)가 있으면 자리는 <위치>/<리포 ID>/<이름>(child-worktree.mjs childWtDir, 드라이브가 없으면 bad_worktree_root로 거절).
//   · 관계: peerOf(리포의 head, 창이 판정해 보낸다)가 있으면 사람이 정한 동료(relation peer, 출처 user)로 잇는다. 없으면 독립. 일 상위는 없다.
//   · 첫 지시를 주면 앞에 판 알림 두 줄(관계, 끝내는 법)을 붙인다. 비우면 띄우기만 한다.
// - 착지 맡기기(판 API land.request { session, dryRun? }, 옛 이름 merge.request): 워크트리 브랜치에서 일하는 세션에게 일 하나(origin merge_request, 옛 이름 그대로)를 연다.
//   from = 그 세션의 동료 head(열린, 같은 워크스페이스 동료)면 head, 없으면 그 세션 자신(사람이 맡김: meta.human).
//   일 머리는 착지 순서(커밋, git merge <대상>, 저장소 시험, atrium land, atrium done ok)이고, 그 뒤는 하위 워커의 착지와 같다(land.mjs):
//   착지 전 done ok는 거절되고, 착지한 done ok 뒤 판이 그 세션을 닫고 보관하며 워크트리를 지운다.
//   · head가 받는 쪽이면 done 글(착지함 줄)이 head로 간다.
//   · 사람이 받는 쪽이면: 착지하지 않고 닫은 done(failed, 착지할 것 없음)은 그 세션의 결정 카드(P284)로 사람에게. 착지하면 소식 한 줄만.
//   · 그 세션이 에이전트가 아니거나 닫혔으면(넣을 곳이 없다) 그 리포 head에게 결정 카드를 남긴다(head도 없으면 거절 no_head).
// - P325 치우기(판 API worktree.discard { session, keepBranch = true, force = false, dryRun? }, 설계 4.5, 조각 S6): 합치지 않고 버린다.
//   확인 값(dryRun)은 착지 맡기기 값(mergeView)에 워크트리 자리(path)와 길(via: board)을 더한 것이다.
//   먼저 판이 세션을 닫고 보관한다(claude -w의 나가기 질문은 남기기로 답한다: P71 kill worktree keep). 그 뒤 판이 직접 지운다:
//   git worktree remove [--force] → git branch -D(남기기 끔일 때만). 사람이 누른 때만 하는 판의 git 쓰기다.
//   · 커밋 안 한 변경이 있으면 force 없이는 거절(dirty). 결과는 소식 한 줄과 창 알림(worktree.discarded).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { dropLinks, removeLeftover, markGoneWorktree, halfRemoved, finishRemove, closeGoneWorkspaces, leftoverInventory } from './wt-leftovers.mjs';
import { branchProbe, branchOf, revOf, worktreeList } from './git.mjs';
import { predictTrust, repoHasCommit } from './launch.mjs';
import { shownName } from './session-label.mjs';
import { deriveState } from './state.mjs';
import { relationHeader } from './branch-relations.mjs';
import { psDoneTail } from './work-units.mjs';
import { readMergeConfig, workCwd, short } from './land-plan.mjs';
import { relaunchInWorktree } from './branch.mjs';
import { clip, dropBoardHead, BOARD_PREFIX } from './text.mjs';
import { langFor, boardLang } from './notice-lang.mjs'; // P420: 세션에게 가는 머리·할 일은 그 세션의 언어, 카드·소식·창 오류는 판 언어
import { langOf } from './lang.mjs';
import { makeT } from './texts/index.mjs';
import { TEXTS } from './texts/worktree.mjs';
import { resolveLauncher } from './launchers.mjs';
import { WT_NAME_RE, wtBranch, autoName, findClaudeWt, wtFolderTaken, boardWtBase, isSlotWorktree } from './worktree-names.mjs';
import { STATUS_ARGS, parseStatusZ, dirtyEntries } from './land-git.mjs';
import { keepMemos } from './land.mjs';
import { childWtDir, boardWtRoot, checkWtRoot, makeChildWorktree, undoChildWorktree, occupiedWorktrees, withRepoLock, isSlotBusy } from './child-worktree.mjs'; // P386: 워크트리 위치·슬롯 풀
import { parseWorktreeList } from './worktree-areas.mjs'; // P337

function apiError(code, message, extra = {}) { return Object.assign(new Error(message), { code }, extra); }
const newId = (p, n = 3) => p + crypto.randomBytes(n).toString('hex');
const slash = (p) => (p ? String(p).split(path.sep).join('/') : p);
const t = makeT(TEXTS, 'worktree');
const H = (s) => BOARD_PREFIX + ' ' + s; // 판 알림 줄
const psTail = (lang) => psDoneTail(langOf(lang)); // P423: 두 언어 모두 work-units.mjs 한 원본(texts/work.mjs psDoneTail)

export { WT_NAME_RE, wtBranch, autoName, nameFromPrompt } from './worktree-names.mjs';
export const WT_ORIGIN = 'merge_request';
export const wtDir = (root, name) => path.join(root, '.claude', 'worktrees', name);
// 띄우는 길(순수). kind: 하네스 종류 → { via: 'claude-w', cwd, worktree } | { via: 'git', cwd, git: [git 인자] }
// P386: wtRoot(판 설정 워크트리 위치)가 있으면 다른 하네스의 자리는 <위치>/<리포 ID>/<이름>. claude -w는 그대로(Claude Code·사용자 hook이 정한다)
export function launchPlan({ kind, root, name, base = 'HEAD', wtRoot = '' }) {
  if (!kind || kind === 'claude') return { via: 'claude-w', cwd: root, worktree: name };
  const dir = childWtDir(root, name, wtRoot);
  return { via: 'git', cwd: dir, git: ['-C', root, 'worktree', 'add', '-b', wtBranch(name), dir, base || 'HEAD'] };
}
// 첫 지시 앞의 판 알림 줄(관계, 끝내는 법). 첫 줄은 text.mjs RELATION_LINE 꼴이라 카드에는 사람의 지시만 보인다
// P420 lang: 띄울 세션의 언어(띄우기 전이라 판 언어). 주지 않으면 ko
export function quickHeader({ head = null, name, lang = 'ko' }) {
  const rel = head ? relationHeader({ relation: 'peer', parent: head, lang }) : H(t(lang, 'quick.rel'));
  const how = H(t(lang, 'quick.how', { branch: wtBranch(name) }));
  return rel + '\n' + how;
}
// 착지 맡기기 일 머리(세 줄). 첫 줄은 RELATION_LINE 꼴. P420 lang: 받는 세션의 언어
export function mergeRequestHeader({ unitId, head = null, kind = null, target = null, lang = 'ko' }) {
  return [
    H(t(lang, 'mr.rel', { unitId, head })),
    H(t(lang, 'mr.do', { target, tail: kind === 'codex' ? psTail(lang) : null })),
    H(t(lang, 'mr.after')),
  ].join('\n');
}
// 착지 맡기기 일의 할 일(첫 줄이 카드와 알림의 일 이름). P420 lang: 받는 세션의 언어
export function mergeRequestSpec({ branch, tip, ahead, dirty, target, lang = 'ko' }) {
  return t(lang, 'mr.spec', { branch, target, tip: short(tip), ahead, dirty });
}
// 착지하지 않은 까닭(land-plan.mjs landVerdict why) → 사람이 읽을 말(사전 why.<까닭>). P420 lang: 판 언어
const WHY_CODES = ['not_git', 'not_worktree', 'other_repo', 'detached', 'no_target', 'same_branch', 'ahead_unknown', 'no_commits', 'worktree_gone'];
export const whyText = (why, lang = 'ko') => (WHY_CODES.includes(why) ? t(lang, 'why.' + why) : String(why || t(lang, 'why.unknown')));
// 사람에게 남길 결정 카드 질문(한 줄, decisions ASK_QUESTION_MAX 안쪽). P420 lang: 판 언어
export function humanCardQuestion({ name, kind, line, lang = 'ko' }) {
  const head = t(lang, kind === 'merge_failed' ? 'card.merge_failed' : kind === 'handoff' ? 'card.handoff' : 'card.unrouted', { name });
  return clip(head + ': ' + String(line || '').replace(/\s+/g, ' ').trim(), 190);
}

// P325: 치우기 git 인자(순수). remove: 워크트리 지우기, branch: 브랜치 지우기(남기기 끔이고 브랜치가 있을 때만, 아니면 null)
export function discardGitArgs({ root, path: dir, branch, keepBranch = true, force = false }) {
  return { remove: ['-C', root, 'worktree', 'remove', ...(force ? ['--force'] : []), dir], branch: !keepBranch && branch ? ['-C', root, 'branch', '-D', branch] : null };
}
// 치운 결과 한 줄(소식·로그). P420 lang: 판 언어
export function discardResultText(job, r, lang = 'ko') {
  if (!r.removed) return t(lang, 'discard.failed', { error: r.error || t(lang, 'why.unknown') });
  const v = { branch: job.branch, error: r.error };
  const b = job.branch ? t(lang, job.keepBranch ? 'discard.kept' : r.branchDeleted ? 'discard.deleted' : 'discard.notDeleted', v) : t(lang, 'discard.noBranch');
  return t(lang, 'discard.done', { via: t(lang, 'discard.byBoard'), path: job.path, branch: b });
}
const same = (a, b) => !!a && !!b && slash(path.resolve(a)).toLowerCase() === slash(path.resolve(b)).toLowerCase();

function gitRun(args, timeout = 30000) {
  return new Promise((res) => execFile('git', args, { encoding: 'utf8', windowsHide: true, timeout }, (err, out, errOut) => res({ ok: !err, out: String(out || ''), err: String(errOut || (err && err.message) || '') })));
}

export class WorktreeSessions {
  // b: 백엔드(sessions, store, spawn, resolve, resolveWorkspace, branch, decisions, worktrees, queue, bus, cfg, log)
  constructor(b, { trustWaitMs } = {}) {
    this.b = b; this.trustWaitMs = trustWaitMs;
    this.gates = new Map(); // 세션 ID → { worktree, at, prompt }(신뢰 관문: 사람이 신뢰에 답하면 claude -w로 다시 띄운다)
    this.passing = new Set();
    if (b.bus && typeof b.bus.on === 'function') {
      b.bus.on('session', (s, sum) => { try { this.onSession(s, sum); } catch (e) { b.log('worktree session gate error', e.stack); } });
      b.bus.on('closed', (s) => { this.gates.delete(s.sessionId); });
    }
  }
  store() { return this.b.store; }
  // 워크스페이스(판 기록의 줄: key, kind, root)
  async wsOf(ref) { const w = await this.b.resolveWorkspace(ref); const row = this.b.store.getWorkspace ? this.b.store.getWorkspace(w.key) : null; return { ...w, ...(row || {}) }; }
  // 그 세션의 동료 head(열린, 셸 아닌 같은 워크스페이스 동료 가운데 하나. 사람이 판에서 이은 것이 먼저)
  headOf(s) {
    const br = this.b.branch; if (!br || !br.relIndex) return null;
    const peers = br.relIndex().peersOf(s.sessionId).map((p) => ({ p, x: this.b.sessions.get(p.id) })).filter(({ x }) => x && !x.closedAt && x.kind !== 'shell' && x.workspaceKey === s.workspaceKey);
    peers.sort((a, b) => (b.p.source === 'user') - (a.p.source === 'user'));
    return peers.length ? peers[0].x : null;
  }
  // 그 리포의 살아 있는 워크트리 목록(판이 읽어 둔 것, 없으면 git으로 읽는다). P337: hook이 저장소 밖에 만든 워크트리도 든다
  async liveOf(root, wsKey = null) {
    const have = wsKey && this.b.worktrees && this.b.worktrees.live ? this.b.worktrees.live(wsKey) : null;
    if (have) return have;
    const r = await gitRun(['-C', root, 'worktree', 'list', '--porcelain'], 5000);
    return r.ok ? parseWorktreeList(r.out).filter((w) => !w.main) : [];
  }
  // 이름이 그 리포에서 비었는가 → null | 까닭. dir_exists: 기본 자리의 폴더, 또는 같은 폴더 이름의 워크트리(P337: hook이 다른 곳에 만든 것. 같은 이름이면 hook이 그것을 다시 연다)
  async nameProblem(root, name, wsKey = null, wtRoot = boardWtRoot(this.b)) {
    if (!WT_NAME_RE.test(name)) return 'bad_name';
    const lower = name.toLowerCase();
    if ([...this.b.sessions.values()].some((x) => !x.closedAt && [x.name, x.label, x.agentName].some((n) => n && String(n).toLowerCase() === lower))) return 'name_taken';
    if (fs.existsSync(wtDir(root, name))) return 'dir_exists';
    if (wtRoot && fs.existsSync(childWtDir(root, name, wtRoot))) return 'dir_exists'; // P386: 워크트리 위치의 같은 이름 폴더
    if (wtFolderTaken(await this.liveOf(root, wsKey), name)) return 'dir_exists';
    if (await revOf(root, 'refs/heads/' + wtBranch(name))) return 'branch_exists';
    return null;
  }
  // 창의 빠른 창이 띄우기 전에 보는 값: 자동 이름, 브랜치·자리, head 후보 검사는 창이 한다
  async preview(p = {}) {
    const ws = await this.wsOf(p.workspace);
    if (ws.kind !== 'repo') return { workspace: ws.key, repo: false };
    const root = ws.root;
    const taken = [...this.b.sessions.values()].filter((x) => !x.closedAt).flatMap((x) => [x.name, x.label].filter(Boolean));
    try { for (const d of fs.readdirSync(path.join(root, '.claude', 'worktrees'))) taken.push(d); } catch {}
    const wtRoot = boardWtRoot(this.b);
    if (wtRoot) { try { for (const d of fs.readdirSync(boardWtBase(root, wtRoot))) taken.push(d); } catch {} } // P386
    for (const w of await this.liveOf(root, ws.key)) { const n = String(w.path || '').split('/').filter(Boolean).pop(); if (n) taken.push(n); } // P337: 다른 자리의 워크트리 폴더 이름
    let name = p.name ? String(p.name) : autoName(new Date(), taken);
    for (let i = 0; i < 30 && !p.name && (await this.nameProblem(root, name, ws.key)); i++) { taken.push(name); name = autoName(new Date(), taken); }
    const problem = await this.nameProblem(root, name, ws.key);
    return { workspace: ws.key, repo: true, root: slash(root), name, problem, branch: wtBranch(name), path: '.claude/worktrees/' + name, boardBase: wtRoot ? boardWtBase(root, wtRoot) : null, base: await branchOf(root).catch(() => null), hasCommit: repoHasCommit(root) }; // P386: boardBase = 다른 하네스 워크트리가 들 폴더(위치를 정했을 때만)
  }

  // ---------- 띄우기 ----------
  async create(p = {}) {
    const b = this.b;
    const L0 = boardLang(b); const e = (k, v) => t(L0, k, v); // P420: 창의 빠른 워크트리 대화상자 오류는 판 언어
    const ws = await this.wsOf(p.workspace);
    if (ws.kind !== 'repo') throw apiError('not_repo', e('err.notRepo', { root: slash(ws.root) }));
    const root = ws.root;
    const name = String(p.name || '').trim();
    const bad = await this.nameProblem(root, name, ws.key);
    if (bad === 'bad_name') throw apiError('bad_request', e('err.badName', { name }));
    if (bad) throw apiError('name_taken', bad === 'name_taken' ? e('err.nameTaken', { name }) : bad === 'dir_exists' ? e('err.dirExists', { name }) : e('err.branchExists', { branch: wtBranch(name) }), { why: bad });
    if (!repoHasCommit(root)) throw apiError('needs_commit', e('err.needsCommit', { root: slash(root) }));
    const head = p.peerOf ? b.resolve(p.peerOf) : null;
    if (head && head.workspaceKey !== ws.key) throw apiError('bad_request', e('err.peerElsewhere', { name: shownName(head) }));
    // 종류: 런처를 풀어 본다(spawn이 다시 푼다)
    const L = b.features && b.features.launchers;
    const launcher = p.launcher ? (L ? L.get(p.launcher) : null) : null;
    if (p.launcher && !launcher) throw apiError('no_launcher', e('err.noLauncher', { id: p.launcher }));
    const kind = launcher ? resolveLauncher(launcher).kind : String(p.kind || 'claude');
    if (kind === 'shell' || kind === 'command') throw apiError('bad_request', e('err.notAgent'));
    const base = (await branchOf(root).catch(() => null)) || 'HEAD';
    const wtRoot = boardWtRoot(b); // P386
    const plan = launchPlan({ kind, root, name, base, wtRoot });
    if (plan.via === 'git') checkWtRoot(wtRoot);
    const prompt = p.prompt && String(p.prompt).trim() ? quickHeader({ head: head ? shownName(head) : null, name, lang: L0 }) + '\n\n' + String(p.prompt).trim() : null;
    const gate = plan.via === 'claude-w' && predictTrust(root, b.cfg.claudeJson).needsTrust;
    let gw = null;
    if (plan.via === 'git') {
      try { gw = await makeChildWorktree({ cwd: root, name, probe: { mainRoot: root, root, branch: base }, wtRoot, from: base && base !== 'HEAD' ? base : null, occupied: () => occupiedWorktrees(b) }); }
      catch (err) { if (err && err.textKey) throw err; throw apiError(err.code || 'git_failed', err.message || e('err.gitFailed', { error: clip(String(err), 300) })); }
      if (b.worktrees) await b.worktrees.sync('worktree session').catch(() => {}); // 상자를 먼저 세워 노드가 그 안에 서게
    }
    const wtCwd = gw ? gw.dir : plan.cwd;
    const sp = { cwd: wtCwd, name, ...(p.launcher ? { launcher: p.launcher } : { kind }), ...(p.model ? { model: p.model } : {}), ...(plan.via === 'claude-w' && !gate ? { worktree: name } : {}), ...(prompt && !gate ? { prompt } : {}) };
    let r;
    try { r = await b.spawn(sp); }
    catch (err) {
      if (gw) { await undoChildWorktree(gw, root); b.log('worktree session ' + name + ' spawn failed, rolled back its worktree'); }
      throw err;
    } finally {
      if (gw && typeof gw.release === 'function') gw.release();
    }
    const s = b.sessions.get(r.sessionId);
    if (s) s.quickWorktree = { name, via: plan.via };
    if (gate && s) this.gates.set(s.sessionId, { worktree: name, at: Date.now(), prompt });
    if (head && s && b.branch) b.branch.setRelation(head, s, 'peer', { source: 'user', by: 'user', quiet: true });
    if (plan.via === 'claude-w' && s && !gate) this.watchWorktree(s, root, name);
    this.store().addEvent(r.sessionId, 'worktree_session', { name, via: plan.via, kind, branch: wtBranch(name), base: plan.via === 'git' ? base : null, peerOf: head ? head.sessionId : null, gate: !!gate, prompt: !!prompt });
    b.log('worktree session ' + name + ' (' + plan.via + ', ' + kind + (head ? ', peer of ' + head.name : '') + (gate ? ', trust gate' : '') + ')');
    return { ...r, worktree: { name, branch: wtBranch(name), path: slash(plan.via === 'git' ? wtCwd : wtDir(root, name)), via: plan.via, base: plan.via === 'git' ? base : null, gate: !!gate }, peer: head ? shownName(head) : null };
  }
  // claude -w는 첫 요청(hook) 전까지 판에 리포 뿌리에서 도는 것으로 보인다. 워크트리 폴더가 생기면 hook을 기다리지 않고 그 폴더를 세션의 폴더로 보고
  //   git을 다시 읽는다(카드가 노란 상자에 들고 병합 맡기기가 보인다. 하위의 --worktree 워커는 worktrees.mjs expectedWt가 같은 일을 한다). hook이 오면 hook을 따른다
  // P337: 폴더는 기본 자리(<리포>/.claude/worktrees/<이름>)에 생기거나, 사용자 hook이 다른 곳에 만든다. 기본 자리에 없으면 git 워크트리 목록에서 브랜치 worktree-<이름>을 찾는다
  async findWorktreeDir(root, name) {
    const dir = wtDir(root, name);
    if (fs.existsSync(path.join(dir, '.git'))) return dir;
    const r = await gitRun(['-C', root, 'worktree', 'list', '--porcelain'], 5000);
    const hit = r.ok ? findClaudeWt(parseWorktreeList(r.out).filter((w) => !w.main && !w.prunable), name) : null;
    return hit && fs.existsSync(hit.path) ? hit.path : null;
  }
  watchWorktree(s, root, name, { everyMs = 1000, maxMs = 90000 } = {}) {
    const b = this.b; const t0 = Date.now();
    const tick = async () => {
      if (!b.sessions.has(s.sessionId)) return;
      if (s.rt && s.rt.cwd && path.resolve(s.rt.cwd).toLowerCase() !== path.resolve(s.cwd).toLowerCase()) { if (b.worktrees) b.worktrees.kick('worktree session'); return; } // hook이 이미 알렸다
      const dir = await this.findWorktreeDir(root, name).catch(() => null);
      if (!b.sessions.has(s.sessionId)) return;
      if (dir) {
        if (s.rt) s.rt.cwd = slash(dir);
        if (b.probeGit) b.probeGit(s, dir);
        if (b.worktrees) b.worktrees.kick('worktree session');
        this.store().addEvent(s.sessionId, 'worktree_session_in', { dir: slash(dir), ms: Date.now() - t0 });
        return;
      }
      if (Date.now() - t0 < maxMs) { const t = setTimeout(() => tick().catch(() => {}), everyMs); if (t.unref) t.unref(); }
    };
    tick().catch(() => {});
  }
  // 신뢰 관문: 사람이 신뢰에 답해 ready(또는 그 사이 들어간 지시로 working·waiting)가 되면 claude -w로 다시 띄운다
  onSession(s, sum) {
    const g = this.gates.get(s.sessionId);
    if (!g || this.passing.has(s.sessionId)) return;
    if (!['ready', 'working', 'waiting'].includes(sum.state)) return;
    this.passing.add(s.sessionId);
    relaunchInWorktree(this.b, s, g.worktree, { since: g.at, ...(this.trustWaitMs != null ? { trustWaitMs: this.trustWaitMs } : {}) })
      .then((r) => {
        this.gates.delete(s.sessionId);
        if (!r) return;
        this.store().addEvent(s.sessionId, 'trust_gate_passed', { worktree: g.worktree, trusted: r.trusted, slipped: !!r.slipped, args: r.args, quick: true });
        this.b.log('worktree session trust gate passed ' + s.name + ': relaunch with -w ' + g.worktree);
        this.b.broadcastSession(s, { cause: 'trust_gate' });
        this.watchWorktree(s, s.cwd, g.worktree);
        const text = [g.prompt, r.slipped].filter(Boolean).join('\n\n');
        if (text) this.b.queue.enqueue(s.sessionId, text, { origin: { kind: 'human' } });
      })
      .catch((e) => { this.b.log('worktree session trust gate failed ' + s.name + ': ' + (e.stack || e.message)); this.store().addEvent(s.sessionId, 'trust_gate_failed', { error: e.code || e.message, quick: true }); })
      .finally(() => this.passing.delete(s.sessionId));
  }

  // ---------- 착지 맡기기 ----------
  // closedOk: 닫힌 세션도 값을 낸다(head에게 넘길 때)
  async mergeView(s, { closedOk = false } = {}) {
    const b = this.b;
    const L0 = boardLang(b); // P420: 창의 착지 맡기기·치우기 오류는 판 언어
    if (!s) throw apiError('not_found', t(L0, 'merge.notFound'));
    if (s.kind === 'shell' && !closedOk) throw apiError('not_agent', t(L0, 'merge.shell'));
    const ws = s.workspaceKey; const w = ws && b.store.getWorkspace ? b.store.getWorkspace(ws) : null; const root = w && w.root;
    if (!root) throw apiError('not_repo', t(L0, 'merge.noRepo'));
    const cfg = readMergeConfig(root);
    const base = cfg.config.target || (await branchOf(root).catch(() => null));
    const bs = b.lander && b.lander.bundles ? b.lander.bundles : null; // 모더레이터의 워커면 묶음 브랜치(bundle.mjs)
    const ref = bs ? bs.storedRef(s.sessionId) : null;
    let { target, bundle } = bs ? await bs.resolve(root, ref && ref.branch, base) : { target: base, bundle: false };
    const cwd = workCwd(s);
    let probe = cwd ? await branchProbe(cwd, target).catch(() => null) : null;
    if (bundle && probe && probe.branch === target) { target = base; bundle = false; probe = await branchProbe(cwd, target).catch(() => null); } // 모더레이터의 트리를 함께 쓰는 하위: 묶음 브랜치를 제 자신과 견주지 않는다
    const head = this.headOf(s);
    return { session: s.sessionId, name: shownName(s) || s.name, workspace: ws, root: slash(root), worktree: !!(probe && probe.isWorktree), branch: probe ? probe.branch : null, tip: probe ? probe.tip : null, ahead: probe ? probe.ahead : null, dirty: probe ? probe.dirty : null,
      path: probe && probe.isWorktree ? slash(probe.root) : null, target, ...(bundle ? { bundle: true, ...(ref.mod ? { landMod: ref.mod } : {}) } : {}), head: head ? shownName(head) : null, headId: head ? head.sessionId : null, busy: !!this.store().openTryOf(s.sessionId) };
  }
  // 넣을 곳이 없는 세션(셸, 닫힘)인가
  cannotTake(s) { return !s || s.kind === 'shell' || s.kind === 'command' || !!s.closedAt || !this.b.sessions.has(s.sessionId); }
  async request(p = {}) {
    const b = this.b; const st = this.store();
    const s = b.resolve(p.session);
    const away = this.cannotTake(s);
    const v = await this.mergeView(s, { closedOk: away });
    if (p.dryRun) return { ...v, ...(away ? { via: 'head' } : {}) };
    const e = (k, x = {}) => t(boardLang(b), k, { name: v.name, target: v.target, ...x }); // P420: 판 언어
    if (!v.worktree || !v.branch) throw apiError('not_worktree', e('merge.notWorktree'));
    if (v.branch === v.target) throw apiError('same_branch', e('merge.same'));
    if (v.ahead === 0 && v.dirty === 0) throw apiError('no_commits', e('merge.none'));
    if (away) { // 세션이 받을 수 없다: 그 리포 head에게 결정 카드
      const head = v.headId ? b.sessions.get(v.headId) : null;
      if (!head) throw apiError('no_head', e('merge.noHead'));
      const card = this.tellHuman(head, { kind: 'handoff', about: s, line: v.branch + ' → ' + v.target + ' (' + v.path + ', ' + (v.ahead ?? '?') + ')' });
      st.addEvent(s.sessionId, 'land_request', { branch: v.branch, tip: v.tip, target: v.target, via: 'head', head: v.head, card });
      b.log('land request @' + v.name + ' ' + v.branch + ' -> ' + v.target + ' (session cannot take it: card on head ' + v.head + ')');
      return { via: 'head', card, ...v };
    }
    if (v.busy) throw apiError('busy', e('merge.busy'));
    const human = !v.headId;
    const unit = { id: newId('u'), from: human ? s.sessionId : v.headId, to: s.sessionId, origin: WT_ORIGIN, spec: mergeRequestSpec({ ...v, lang: langFor(b, s) }), status: 'open', createdAt: Date.now(), meta: { human, by: 'human', branch: v.branch, tip: v.tip, target: v.target, ...(v.bundle ? { landTarget: v.target, ...(v.landMod ? { landMod: v.landMod } : {}) } : {}) } };
    st.insertUnit(unit);
    const hold = st.queuedUnitsOf(s.sessionId).some((u) => u.id !== unit.id);
    st.addEvent(s.sessionId, 'unit_open', { unitId: unit.id, from: human ? '(human)' : v.head, origin: WT_ORIGIN, held: hold, chars: unit.spec.length });
    st.addEvent(s.sessionId, 'land_request', { unitId: unit.id, branch: v.branch, tip: v.tip, target: v.target, ahead: v.ahead, head: v.head, human, via: 'session' });
    b.log('land request ' + unit.id + ' @' + v.name + ' ' + v.branch + ' -> ' + v.target + (human ? ' (human)' : ' (head ' + v.head + ')'));
    if (hold) b.branch.units.queued.add(s.sessionId);
    else b.branch.units.dispatch(st.getUnit(unit.id));
    return { unit: unit.id, held: hold, via: 'session', ...v };
  }
  headerFor(unit) {
    const x = this.b.sessions.get(unit.to);
    const m = unit.meta || {};
    return mergeRequestHeader({ unitId: unit.id, head: m.human ? null : this.b.branch.units.nameOf(unit.from), kind: x ? x.kind || 'claude' : null, target: m.target || null, lang: langFor(this.b, unit.to) });
  }
  // 사람에게 남길 결정 카드. kind: 'unrouted'(착지하지 않은 done) | 'merge_failed'(done failed) | 'handoff'(head에게 넘김)
  //   about: 카드가 말하는 세션(head에게 넘길 때는 받을 수 없는 그 워크트리 세션. 빼면 카드를 받는 세션)
  tellHuman(s, { kind, line, why = null, about = null }) {
    const d = this.b.decisions;
    if (!s || !d) return null;
    try {
      const r = d.create(s, { kind: 'decide', question: humanCardQuestion({ name: shownName(about || s) || (about || s).name, kind, line, lang: boardLang(this.b) }), options: [], why: why ? clip(why, 190) : null }, 'ask');
      this.store().addEvent(s.sessionId, 'merge_request_told', { kind, card: r.id });
      return r.id;
    } catch (e) { this.b.log('land request card ' + s.name + ' ' + (e.code || e.message)); return null; }
  }
  // work-units done이 부른다: 사람이 맡긴 착지 일이 닫혔다. 착지했으면 카드 없이(소식은 done이 남긴다), 아니면 사람에게 결정 카드
  //   o = { landed, why(착지와 상관없는 까닭: land-plan.mjs landVerdict why) }
  onLandEnd(caller, unit, result, text, o = {}) {
    if (result === 'ok' && o.landed) return null;
    const first = String(text || '').split('\n').map((l) => l.trim()).find(Boolean) || '';
    if (result === 'failed') return this.tellHuman(caller, { kind: 'merge_failed', line: first });
    return this.tellHuman(caller, { kind: 'unrouted', line: whyText(o.why, boardLang(this.b)) + (unit.meta && unit.meta.branch ? ' (' + unit.meta.branch + ')' : '') });
  }
  // ---------- P325 치우기 ----------
  async discardView(s) {
    const v = await this.mergeView(s);
    return { ...v, via: 'board' };
  }
  async discard(p = {}) {
    const b = this.b; const st = this.store();
    const s = b.resolve(p.session);
    const v = await this.discardView(s);
    if (p.dryRun) return v;
    const e = (k, x = {}) => t(boardLang(b), k, { name: v.name, target: v.target, root: v.root, ...x }); // P420: 판 언어
    if (!v.worktree || !v.path) throw apiError('not_worktree', e('discard.err.notWorktree'));
    if (v.branch && v.branch === v.target) throw apiError('same_branch', e('discard.err.same'));
    if (same(v.path, v.root)) throw apiError('not_worktree', e('discard.err.root'));
    const users = v.branch && b.lander && b.lander.bundles ? b.lander.bundles.inBundle(v.branch, v.workspace) : []; // 이 브랜치에 착지하는 워커가 살아 있으면 브랜치는 남긴다(그들의 커밋이 갈 곳이다)
    if (users.length) b.log('worktree discard @' + v.name + ': branch ' + v.branch + ' kept, workers land into it: ' + users.join(', '));
    const force = !!p.force; const keepBranch = p.keepBranch !== false || !v.branch || users.length > 0;
    if (v.dirty > 0 && !force) throw apiError('dirty', e('discard.err.dirty', { n: v.dirty }), { dirty: v.dirty });
    const job = { name: v.name, sessionId: s.sessionId, kind: s.kind || 'claude', workspace: v.workspace, root: v.root, path: v.path, branch: v.branch, tip: v.tip, ahead: v.ahead, dirty: v.dirty, target: v.target, keepBranch, force };
    st.addEvent(s.sessionId, 'worktree_discard', { via: v.via, path: v.path, branch: v.branch, ahead: v.ahead, dirty: v.dirty, keepBranch, force });
    b.log('worktree discard @' + v.name + ' ' + v.path + ' (' + v.via + (keepBranch ? ', keep branch' : ', delete branch') + (force ? ', force' : '') + ')');
    // 세션 닫기(워크트리는 남긴다: claude -w의 나가기 질문에 남기기로 답한다). 지우기는 그 뒤 판이 한다
    const br = b.branch;
    if (br && br.byParentKill) br.byParentKill.add(s.sessionId); // 위 세션에게 닫힘 알림을 보내지 않는다
    let kr;
    try { kr = await b.kill({ session: s.sessionId, confirm: true, worktree: 'keep', after: 'archive' }); }
    catch (e) { if (br && br.byParentKill) br.byParentKill.delete(s.sessionId); throw e; }
    if (!kr || !kr.closed) {
      if (br && br.byParentKill) br.byParentKill.delete(s.sessionId);
      throw apiError('not_closed', `session did not close: ${v.name}`);
    }
    const r = await this.removeDirect(job);
    this.discarded(job, { via: 'board', ...r });
    return { ...v, closed: true, via: 'board', keepBranch, force, ...r };
  }
  // 판이 직접 지운다. 막 끝난 세션이 폴더를 쥐고 있을 수 있어(Windows) 몇 번 다시 해 본다
  // 고정 슬롯 워크트리(.atrium/worktrees/wt-<n> 등)는 폴더를 지우지 않고 detached HEAD + git clean -fd로 주차해 다음 세션이 신뢰 질문 없이 재사용하게 둔다
  //   → { removed, branchDeleted, parked?, error }
  async removeDirect(job, { tries = 5, waitMs = 1000 } = {}) {
    const args = discardGitArgs(job);
    const slot = job.root && job.path && isSlotWorktree(job.path, job.root, boardWtRoot(this.b));
    if (slot) {
      return withRepoLock(job.root, async () => {
        if (isSlotBusy(this.b, job.path)) return { removed: false, branchDeleted: false, error: 'slot_claimed' };
        // force가 아니면 미추적·수정 파일 유실을 막기 위해 작업 트리가 깨끗한지(판 런타임 제외) 먼저 확인한다
        if (!job.force) {
          const st = await gitRun(['-C', job.path, ...STATUS_ARGS]);
          if (!st.ok || dirtyEntries(parseStatusZ(st.out), job.path).length > 0) return { removed: false, branchDeleted: false, error: 'dirty' };
        }
        const memo = keepMemos(job.path, job.root);
        if (!memo.ok && !job.force) return { removed: false, branchDeleted: false, error: 'memo_failed' };
        const hasTarget = job.target ? !!(await revOf(job.root, 'refs/heads/' + job.target).catch(() => null)) : false;
        const baseRef = hasTarget ? 'refs/heads/' + job.target : 'HEAD';
        let parked = false, first = null, last = null;
        for (let i = 0; i < tries && !parked; i++) {
          if (i) await new Promise((res) => setTimeout(res, waitMs));
          const r = await gitRun(['-C', job.path, 'checkout', '--detach', ...(job.force ? ['--force'] : []), baseRef]);
          parked = r.ok; last = r.err; if (!r.ok && first == null) first = r.err;
        }
        if (!parked) return { removed: false, branchDeleted: false, error: clip('git checkout --detach: ' + String(first || last || '').trim(), 300) };
        let cleaned = false, clErr = '';
        for (let i = 0; i < tries && !cleaned; i++) {
          if (i) await new Promise((res) => setTimeout(res, waitMs));
          const cl = await gitRun(['-C', job.path, 'clean', '-fd']);
          cleaned = cl.ok; if (!cl.ok) clErr = cl.err;
        }
        if (!cleaned) return { removed: false, branchDeleted: false, error: clip('git clean -fd: ' + String(clErr).trim(), 300) };
        if (memo.ok) {
          const pdir = path.join(job.path, '.atrium', 'progress');
          try { for (const f of fs.readdirSync(pdir)) if (f.endsWith('.md')) try { fs.unlinkSync(path.join(pdir, f)); } catch {} } catch {}
        }
        if (this.b.worktrees) this.b.worktrees.kick('worktree discard');
        if (!args.branch) return { removed: true, parked: true, branchDeleted: false, error: null };
        const d = await gitRun(args.branch);
        return { removed: true, parked: true, branchDeleted: d.ok, error: d.ok ? null : clip('git branch -D: ' + d.err.trim(), 300) };
      });
    }
    if (job.path) dropLinks(job.path); // 링크(junction)는 링크만 먼저 지운다(wt-leftovers.mjs)
    let r = null, first = null, half = false, leftover = null;
    for (let i = 0; i < tries; i++) {
      r = await gitRun(args.remove);
      if (r.ok) break;
      if (first == null) first = r.err;
      // git은 잠긴 파일에서 멈춰도 관리 폴더는 지운다: 반쯤 지워졌으면 다시 해 봐야 "is not a working tree"뿐이다(wt-leftovers.mjs)
      if (job.root && job.path) { const list = await worktreeList(job.root).catch(() => null); if (list && halfRemoved(job.path, list.some((w) => same(w.path, job.path)))) { half = true; break; } }
      if (i < tries - 1) await new Promise((res) => setTimeout(res, waitMs));
    }
    if (!r.ok && !half) return { removed: false, branchDeleted: false, error: clip('git worktree remove: ' + String(first || r.err).trim(), 300) };
    if (half) {
      // git이 시작한 지우기를 판이 마친다. 잠긴 것은 남겨 두고 판이 나중에 다시 지운다(프로세스는 끄지 않는다)
      const fin = finishRemove(job.path);
      const err = String(first || '').trim().slice(0, 200);
      if (fin.gone) markGoneWorktree(this.store(), job.path);
      else {
        leftover = fin.left.map((x) => x.path);
        markGoneWorktree(this.store(), job.path, { left: true, root: slash(job.root), parent: null, name: job.name || null, tries: 1, files: fin.left, error: err, inv: leftoverInventory(job.path) }); // inv: 다시 치우기가 지울 수 있는 것(감사 B03)
        if (this.b.lander && this.b.lander.scheduleLeftovers) this.b.lander.scheduleLeftovers();
      }
      this.b.log('worktree discard half-removed ' + job.path + ' (' + err + ')' + (leftover ? ' left ' + JSON.stringify(fin.left) : ' finished'));
      try { closeGoneWorkspaces(this.b); } catch {}
    } else if (job.path) { const lo = removeLeftover(job.path); markGoneWorktree(this.store(), job.path); if (!lo.gone) this.b.log('worktree discard leftover ' + job.path + ' ' + JSON.stringify(lo.left)); }
    if (this.b.worktrees) this.b.worktrees.kick('worktree discard');
    if (!args.branch) return { removed: true, branchDeleted: false, error: null };
    const d = await gitRun(args.branch);
    return { removed: true, branchDeleted: d.ok, error: d.ok ? null : clip('git branch -D: ' + d.err.trim(), 300) };
  }
  // 치운 결과를 사람에게(소식 한 줄, 창 알림)
  discarded(job, r) {
    const st = this.store();
    const ok = !!r.removed && !r.error;
    const lang = boardLang(this.b); // P420: 소식은 판 언어
    const text = '@' + job.name + ' ' + discardResultText(job, r, lang);
    try { st.addNews({ sessionId: job.sessionId, name: job.name, at: Date.now(), kind: 'discard', task: t(lang, 'discard.task', { name: job.name }), text, result: ok ? 'ok' : 'failed' }); } catch (e) { this.b.log('discard news ' + e.message); }
    try { st.addEvent(job.sessionId, 'worktree_discarded', { via: r.via, removed: !!r.removed, branchDeleted: !!r.branchDeleted, error: r.error || null }); } catch {}
    try { if (this.b.api && this.b.api.broadcast) this.b.api.broadcast('worktree.discarded', { name: job.name, workspace: job.workspace, branch: job.branch, path: job.path, via: r.via, removed: !!r.removed, branchDeleted: !!r.branchDeleted, keepBranch: job.keepBranch, error: r.error || null }); } catch {}
    this.b.log('worktree discarded @' + job.name + ' via ' + r.via + ': ' + text);
  }
  handlers() {
    return {
      'worktree.discard': (p) => this.discard(p),
      'session.worktree': (p) => this.create(p),
      'session.worktreePreview': (p) => this.preview(p),
      'land.request': (p) => this.request(p),
      'merge.request': (p) => this.request(p), // 옛 이름(옛 창)
    };
  }
}
