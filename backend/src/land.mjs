// k16: 워커 착지(2026-12-09 사용자 결정). 브랜치를 만든 워커가 스스로 합친다:
//   최신 대상 브랜치를 자기 브랜치에 합치고(git merge), 시험하고, atrium land로 대상 브랜치에 ff-only로 올리고, atrium done ok로 닫는다.
// 2026-12-10: 병합 봇(merger.mjs)을 걷어 합치기 길은 이것 하나다. 판정(planFor)과 하위 닫기(closeChild)는 merger.mjs에서 여기로 옮겼다(공용 판정은 land-plan.mjs).
// 판 쪽 일(이 파일):
//   - planFor: 그 세션의 워크트리·브랜치·대상·대상을 쥔 체크아웃을 git으로 읽어 착지할 것이 있는지 본다(land-plan.mjs landVerdict).
//   - plan: atrium land가 물으면 착지할 브랜치·대상·대상을 쥔 체크아웃·push를 알려 준다. git 일은 CLI(land-git.mjs)가 그 셸에서 한다.
//     일 단위가 없는 세션(사람이 띄운 워크트리 세션 등)도 착지할 수 있다(착지는 이벤트로만 남는다).
//   - landed: CLI가 착지한 뒤 판이 git으로 대상이 끝 커밋을 품는지 보고 일 meta.landed에 남긴다(정본 줄도 그때 센다).
//   - doneCheck: 워커 착지 저장소의 브랜치 워커가 done ok를 치면 품었는지 본다. 품었으면 닫고(턴 끝) 보관하고 워크트리를 지우며 부모에게 "착지함" 줄,
//     아니면 거절(not_landed, 종료 코드 1). --review로 맡은 일과 원격 워커는 착지하지 않고 부모에게 "착지 대기" 줄(meta.landWait): 부모가 atrium land <워커>.
//     부모의 착지는 done ok에 적힌 끝 커밋(landWait.tip)까지만이다. 그 뒤 새 일이 붙었으면 CLI가 거절하고(tip_changed), 부모가 글을 보내 워커가 다시 done ok로 닫으면 그 끝이 검토할 끝이 된다.
//     그 이어지는 일은 --review를 다시 주지 않아도 검토할 일이다(reviewPending → work-units create): 아니면 워커가 검토하지 않은 커밋을 스스로 착지한다.
//   - 닫은 뒤 치우기: 워커 프로세스가 닫히고, 작업 트리가 깨끗하고, 브랜치가 대상에 들어갔을 때만 git worktree remove와 branch -D(끝 커밋이 대상의 조상임을 판이 확인한 뒤. -d는 upstream을 보아 거절한다. 판의 git 쓰기 예외 셋째, BRIEF).
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { dropLinks, removeLeftover, markGoneWorktree, halfRemoved, finishRemove, retryLeftovers, markLeftoverTold, procsUnder, closeGoneWorkspaces, leftoverInventory } from './wt-leftovers.mjs';
import { isAncestor, branchExists, revOf, worktreeList, branchProbe, branchOf, worktreeRootOf, countAhead } from './git.mjs';
import { STATUS_ARGS, parseStatusZ, isBoardRuntime } from './land-git.mjs';
import { keepIgnored, IGNORED_MAX_BYTES, IGNORED_MAX_FILES } from './wt-ignored.mjs'; // 지우기 전에 git이 무시하는 파일을 옮긴다
import { readMergeConfig, logIgnored, canonOfChange, short, workCwd, awayFromHome, homeNoteOf, landVerdict } from './land-plan.mjs';
import { sessionMachine } from './remote/machines.mjs';
import { shownName, findSession } from './session-label.mjs';
import { DEFAULT_LANG, boardLangOf, sessionLangOf } from './lang.mjs';
import { makeT } from './texts/index.mjs';
import { TEXTS } from './texts/land.mjs';
import { isKeep } from './keep-worker.mjs'; // lean-workers: --keep 워커는 착지 뒤에도 닫지 않는다
import { Bundles } from './bundle.mjs'; // 모더레이터의 묶음 브랜치: 대상 풀기와 끝낼 수 있나
import { isSlotWorktree } from './worktree-names.mjs'; // 고정 슬롯 워크트리 판별
import { boardWtRoot, withRepoLock, isSlotBusy } from './child-worktree.mjs';
const t = makeT(TEXTS, 'land');

function apiError(code, message, extra = {}) { return Object.assign(new Error(message), { code }, extra); }
const slash = (p) => (p ? String(p).split('\\').join('/') : p);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const dirExists = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
// raw: 출력을 다듬지 않는다(status -z)
function gitRun(cwd, args, timeout = 60_000, raw = false) {
  return new Promise((res) => execFile('git', ['-C', cwd, ...args], { encoding: 'utf8', windowsHide: true, timeout }, (err, out, errOut) => res({ ok: !err, out: raw ? String(out || '') : String(out || '').trim(), err: String(errOut || (err && err.message) || '').trim() })));
}
const sameBytes = (p, body) => { try { return fs.readFileSync(p).equals(body); } catch { return false; } };
// 워크트리의 진행 메모(.atrium/progress/*.md, git 밖)를 지우기 전에 주 체크아웃 .atrium/progress/로 옮겨 둔다 → { ok, copied: [이름], same, failed: [{ file, error }] }
//   감사 B15: 같은 이름이 있으면 내용이 같을 때만 건너뛰고, 다르면 <이름>.<워크트리 폴더>.md(차면 -2, -3 …)로 따로 남긴다(주 체크아웃의 것은 덮지 않는다).
//   쓴 뒤 내용을 다시 읽어 맞춰 본다. 하나라도 못 옮기면 ok=false: 부르는 쪽(clean)은 워크트리를 지우지 않는다
export function keepMemos(worktree, root) {
  const out = { ok: true, copied: [], same: 0, failed: [] };
  const from = path.join(worktree, '.atrium', 'progress');
  let names = [];
  try { if (!fs.existsSync(from)) return out; names = fs.readdirSync(from); } catch (e) { return { ...out, ok: false, failed: [{ file: '.', error: String(e.code || e.message) }] }; }
  const to = path.join(root, '.atrium', 'progress');
  const tag = path.basename(worktree).replace(/[^\w.-]+/g, '_') || 'worktree';
  for (const f of names) {
    if (!f.endsWith('.md')) continue;
    try {
      const src = path.join(from, f);
      if (!fs.statSync(src).isFile()) continue;
      const body = fs.readFileSync(src);
      const stem = f.slice(0, -3);
      let done = false;
      for (let i = 1; i <= 50 && !done; i++) {
        const name = i === 1 ? f : stem + '.' + tag + (i > 2 ? '-' + (i - 1) : '') + '.md';
        const d = path.join(to, name);
        if (fs.existsSync(d)) { if (sameBytes(d, body)) { out.same++; done = true; } continue; }
        fs.mkdirSync(to, { recursive: true });
        fs.writeFileSync(d, body, { flag: 'wx' });
        if (!sameBytes(d, body)) throw new Error('copy differs');
        out.copied.push(name); done = true;
      }
      if (!done) throw new Error('no free name');
    } catch (e) { out.ok = false; out.failed.push({ file: f, error: String(e.code || e.message) }); }
  }
  return out;
}
export const CLEAN_TRIES = 5; // 워크트리 지우기를 해 보는 수(Windows에서 닫힌 프로세스의 잠금이 풀리기를 기다린다)
// 다 못 지운 워크트리 자리를 다시 지워 보는 때(처음 치우기 뒤). 마지막에도 남으면 부모에게 한 번 알린다. 판이 뜰 때도 한 번 다시 지운다(알림은 다시 하지 않는다)
export const LEFTOVER_DELAYS_MS = [60_000, 5 * 60_000, 30 * 60_000];

export class Lander {
  // b: 백엔드(sessions, store, remoteWt, queue, kill, sleeper, api, log). units: WorkUnits
  constructor(b, units, { cleanDelayMs = 1500, closeDelayMs = 300, leftoverDelaysMs = LEFTOVER_DELAYS_MS, ignoredMaxBytes = IGNORED_MAX_BYTES, ignoredMaxFiles = IGNORED_MAX_FILES, worktreeList: wtList = worktreeList } = {}) {
    this.b = b; this.units = units; this.cleanDelayMs = cleanDelayMs; this.closeDelayMs = closeDelayMs; this.leftoverDelaysMs = leftoverDelaysMs;
    this._worktreeList = wtList;
    this.ignoredMax = { maxBytes: ignoredMaxBytes, maxFiles: ignoredMaxFiles };
    this.noteRides = new Map(); // 전달 ID → { sid, lines }(실어 보낸 landNotes. 실패·취소되면 되돌린다)
    this.leftoverTimers = new Set();
    this.pendingClose = new Map(); // 세션 ID → 치우기 일({ root, worktree, branch, target, holder, remote }). 턴이 끝나면 닫고 치운다
    this.closing = new Set();
    this.commonDirs = new Map(); // 워크스페이스 뿌리 → git 공통 폴더
    this.bundles = new Bundles(b, units);
  }
  store() { return this.b.store; }
  log(m) { if (this.b.log) this.b.log(m); }
  boardLang() { try { return boardLangOf(this.b.features && this.b.features.settings ? this.b.features.settings.get() : {}); } catch { return DEFAULT_LANG; } }
  langOf(x) { const s = typeof x === 'string' ? this.b.sessions.get(x) : x; return sessionLangOf(s || null, this.boardLang()); }
  nameOf(id) { return this.units.nameOf(id); }
  wsRoot(ws) { const w = this.store().getWorkspace ? this.store().getWorkspace(ws) : null; return w && w.root ? w.root : null; }
  // merge.json 읽기(걷은 병합 봇 칸은 판 로그에 한 줄)
  config(root) { const r = readMergeConfig(root, { lang: this.boardLang() }); logIgnored(root, r, (m) => this.log(m)); return r; }

  // ---------- 판정 ----------
  async repoCommonDir(root) {
    if (this.commonDirs.has(root)) return this.commonDirs.get(root);
    const p = await branchProbe(root).catch(() => null);
    const c = p ? p.commonDir : null;
    if (c) this.commonDirs.set(root, c);
    return c;
  }
  // 그 세션의 저장소 → { cfg(readMergeConfig 결과), root } | null(판정할 저장소가 없다). 원격 워크트리 하위는 판이 받아 둔 착지 워크트리의 저장소
  landInfo(child) {
    if (!child) return null;
    const rw = this.b.remoteWt ? this.b.remoteWt.landingOf(child) : null;
    if (!rw && sessionMachine(child)) return null;
    const ws = rw ? rw.ws : child.workspaceKey; const root = ws ? this.wsRoot(ws) : null;
    if (!root) return null;
    return { cfg: this.config(root), root };
  }
  // 대상 브랜치: 일에 남긴 묶음 브랜치(meta.landTarget, bundle.mjs)가 있으면 그것, 아니면 baseTarget
  async targetOf(root, unit, cfg) { return (await this.landTarget(root, unit, cfg)).target; }
  // → { target, bundle, gone? }. 일 단위 없이 착지하는 세션은 그 세션이 든 묶음을 본다
  async landTarget(root, unit, cfg) {
    const stored = !unit ? null : unit.id ? (unit.meta && unit.meta.landTarget) || null : this.bundles.storedOf(unit.to);
    return this.bundles.resolve(root, stored, await this.baseTarget(root, unit, cfg));
  }
  // merge.json target, 맡긴 세션 작업 트리의 브랜치, 워크스페이스 뿌리의 브랜치 순
  //   P321: 사람이 맡긴 일(from = 그 세션 자신)은 리포의 브랜치. 모더레이터가 맡긴 일도(모더레이터 폴더의 브랜치는 묶음 브랜치다)
  async baseTarget(root, unit, cfg) {
    const parent = unit && unit.from !== unit.to && !this.bundles.isModerator(unit.from) ? this.b.sessions.get(unit.from) || null : null;
    return cfg.config.target || (parent && parent.cwd ? await branchOf(parent.cwd).catch(() => null) : null) || (await branchOf(root).catch(() => null));
  }
  // → null(판정할 저장소 없음) | { route, why, unitId, ws, root, target, bundle, probe, cfg, holder?, remote?, homeNote? }
  async planFor(child, unit, opts = {}) {
    if (!child || !unit) return null;
    const rw = this.b.remoteWt ? this.b.remoteWt.landingOf(child) : null; // P450: 원격 워크트리 하위는 판이 이 PC로 받아 둔 착지 워크트리로 판정한다
    if (!rw && sessionMachine(child)) return null; // P454: 착지한 원격 워크트리가 아닌 원격 하위는 상관없다(원격 posix 폴더로 이 PC git을 재지 않는다)
    const ws = rw ? rw.ws : child.workspaceKey; const root = ws ? this.wsRoot(ws) : null;
    if (!root) return null;
    const cfg = opts.cfg && opts.root === root ? opts.cfg : this.config(root);
    const { target, bundle } = await this.landTarget(root, unit, cfg);
    const cwd = rw ? rw.dir : workCwd(child);
    // P412: 지금 폴더가 워크트리가 아니라 판이 아는 제 워크트리로 판정한다. 그 폴더가 지워졌으면 까닭(worktree_gone)과 한 줄을 붙인다
    const home = !rw && child.rt && child.rt.home && awayFromHome(child) && cwd === child.rt.home.path ? child.rt.home : null;
    const childName = shownName(child) || child.name;
    if (home) {
      const gone = !dirExists(home.path);
      this.store().addEvent(child.sessionId, 'land_home', { unitId: unit.id, path: home.path, branch: home.branch || null, gone, now: (child.git && child.git.cwd) || (child.rt && child.rt.cwd) || null });
      this.log('land plan @' + childName + ' by home worktree ' + home.path + (gone ? ' (gone)' : ''));
      if (gone) return { route: false, why: 'worktree_gone', unitId: unit.id, ws, root, target, bundle, probe: null, cfg, homeNote: homeNoteOf(child, childName, { gone: true, lang: this.langOf(unit.from) }) };
    }
    const parent = unit.from !== unit.to ? this.b.sessions.get(unit.from) || null : null;
    const pcwd = workCwd(parent); // P320: 부모의 작업 트리 뿌리(같으면 같은 워크트리 보조 하위)
    const [probe, repoCommonDir, parentRoot] = await Promise.all([cwd ? branchProbe(cwd, target).catch(() => null) : null, this.repoCommonDir(root), pcwd ? worktreeRootOf(pcwd).catch(() => null) : null]);
    const v = landVerdict({ probe, repoCommonDir, target, parentRoot });
    const out = { ...v, unitId: unit.id, ws, root, target, bundle, probe, cfg, ...(rw ? { remote: rw.remote } : {}), ...(home ? { homeNote: homeNoteOf(child, childName, { lang: this.langOf(unit.from) }) } : {}) };
    if (!v.route) return out;
    const list = await this._worktreeList(root).catch(() => null);
    if (!list) throw apiError('git_failed', 'git worktree list failed');
    const h = list.find((w) => w.branch === target);
    return { ...out, holder: h ? h.path : null };
  }
  // 하위 일 머리 셋째 줄 끝 한 마디: 브랜치(워크트리)에서 일하는 하위면 착지 순서. unit = 그 일(--review면 meta.landReview)
  //   orch: 자체 오케스트레이션 하네스는 제 방식대로 나눈다(orchHead). 서브에이전트 문장을 뺀다
  //   synced: 같은 머리의 --keep 한 줄이 이미 대상에 맞추라고 했다(시작 문장을 뺀다)
  childTail(t0, unit = null, { synced = false } = {}) {
    if (!t0) return null;
    const info = this.units.branch && this.units.branch.info ? this.units.branch.info.get(t0.sessionId) : null;
    const remote = !!(this.b.remoteWt && this.b.remoteWt.isRemoteWt && this.b.remoteWt.isRemoteWt(t0));
    const wt = (t0.git && t0.git.isWorktree) || (info && info.worktree) || remote;
    if (!wt) return null;
    const rec = remote && this.b.remoteWt.recOf ? this.b.remoteWt.recOf(t0) : null;
    const ws = rec && rec.ws ? rec.ws : t0.workspaceKey; const root = ws ? this.wsRoot(ws) : null;
    const r = root ? this.config(root) : null;
    const par = unit && unit.from && this.b.sessions ? this.b.sessions.get(unit.from) : null; // 대상이 비면 planFor처럼 맡긴 세션의 브랜치
    const mod = this.bundles.tailBranch(t0.sessionId, root); // 모더레이터면 제 묶음 브랜치(되살렸는데 이미 치워졌으면 보통 하위의 머리)
    const { target, bundle } = this.bundles.resolveNow(root, unit && unit.meta && unit.meta.landTarget, (r && r.config.target) || (par && !this.bundles.isModerator(par.sessionId) && par.git && par.git.branch) || null);
    return t(this.langOf(t0), 'child.landTail', { target, bundle, moderator: mod, review: !!(unit && unit.meta && unit.meta.landReview), remote, keep: isKeep(t0), orch: !!(t0.orch && (t0.orch.on ?? true)), synced });
  }
  // lean-workers: --keep 워크트리 워커가 새 일 앞에 맞출 대상(올리기를 켰으면 origin/대상, 묶음 브랜치는 올리지 않아 로컬 이름) → 이름 | null(워크트리 아님·원격)
  syncRef(t0, unit = null) {
    if (!t0) return null;
    const info = this.units.branch && this.units.branch.info ? this.units.branch.info.get(t0.sessionId) : null;
    if (!((t0.git && t0.git.isWorktree) || (info && info.worktree))) return null;
    if (this.b.remoteWt && this.b.remoteWt.isRemoteWt && this.b.remoteWt.isRemoteWt(t0)) return null;
    const root = t0.workspaceKey ? this.wsRoot(t0.workspaceKey) : null;
    const r = root ? this.config(root) : null;
    const par = unit && unit.from && this.b.sessions ? this.b.sessions.get(unit.from) : null;
    const { target, bundle } = this.bundles.resolveNow(root, unit && unit.meta && unit.meta.landTarget, (r && r.config.target) || (par && !this.bundles.isModerator(par.sessionId) && par.git && par.git.branch) || null);
    if (!target) return null;
    return r && r.config.push && !bundle ? 'origin/' + target : target;
  }
  // 하위를 닫고 보관한다(부모에게 닫힘 알림을 보내지 않는다) → kill 결과 | null. 끝난 워커 닫기(done-close.mjs)도 이 길이다(event로 기록을 가른다)
  async closeChild(sid, { event = 'land_closed', data = null } = {}) {
    const b = this.b; const br = this.units.branch;
    if (b.sleeper && b.sleeper.going && b.sleeper.going.has(sid)) await b.sleeper.going.get(sid).catch(() => {});
    const s = b.sessions.get(sid);
    if (!s) return null;
    if (br && br.byParentKill) br.byParentKill.add(sid);
    try {
      const r = await b.kill({ session: sid, confirm: true, after: 'archive' });
      this.store().addEvent(sid, event, { ...(data || {}), archived: !!(r && r.after && r.after.archived) });
      this.log(event.replace('_', ' ') + ' child ' + s.name);
      return r;
    } catch (e) { if (br && br.byParentKill) br.byParentKill.delete(sid); this.log('land close child ' + s.name + ' failed: ' + (e.code || e.message)); return null; }
  }

  // ---------- 걷은 병합 봇의 옛 기록(판이 뜰 때 한 번) ----------
  // 열린 채 남은 옛 합치기·고칠 것·치우기 일(origin merge, merge_fix)을 조용히 닫고(취소, 까닭 meta.retired) 병합 봇 판 기록(meta)을 지운다.
  //   닫힌 일 줄과 merger 세션 줄은 기록으로 둔다(일 목록·레인 보기는 옛 상태를 그대로 읽는다)
  retireOldMerges() {
    const st = this.store(); const now = Date.now(); let n = 0;
    const open = [...(st.openMergeUnits ? st.openMergeUnits() : []), ...(st.openMergeFixUnits ? st.openMergeFixUnits() : [])];
    for (const u of open) {
      try {
        for (const tr of st.triesOfUnit(u.id)) if (!tr.endedAt) st.updateTry(tr.id, { endedAt: now, stopReason: 'retired' });
        st.updateUnit(u.id, { status: 'cancelled', closedAt: now, meta: { ...(u.meta || {}), retired: 'merge bot removed: landing is atrium land' } });
        st.addEvent(u.to || null, 'merge_retired', { unitId: u.id, origin: u.origin });
        n++;
      } catch (e) { this.log('retire merge unit ' + u.id + ' ' + e.message); }
    }
    for (const k of ['mergers', 'mergerAnswers', 'mergerAsks', 'mergerProblem']) try { if (st.getMeta(k) != null) st.deleteMeta(k); } catch {}
    if (n) this.log('merge bot removed: closed ' + n + ' open merge task(s) left from the old board (landing is atrium land)');
    return n;
  }

  // ---------- done ok(work-units doneVerb) ----------
  // → null(상관없음: 부모에게 그대로) | { state: 'landed' | 'wait', lines, canon, ... }. 거절이면 던진다(not_landed)
  //   k17(M3): canon = 이번 변경의 관할 정본(canonOfChange 값 | null). done이 다른 길의 merge.canon처럼 알림·기다림 값·단위 meta에 싣는다
  //   착지와 상관없는 done(워크트리 아님 등)은 { state: 'none', why, note } (note: P412 제 워크트리 한 줄)
  async doneCheck(child, unit) {
    if (this.bundles.isModerator(child.sessionId)) await this.bundleGate(child, this.langOf(child)); // 묶음에 남은 것이 있으면 커밋이 없어도 닫지 않는다
    const plan = await this.planFor(child, unit);
    if (!plan) return null;
    if (!plan.probe) return { state: 'none', why: plan.why, note: plan.homeNote || null };
    const p = plan.probe; const plang = this.langOf(unit.from);
    const name = shownName(child) || child.name;
    const meta = unit.meta || {};
    if (plan.route) {
      const wait = plan.remote ? 'remote' : meta.landReview ? 'review' : null;
      if (!wait) throw apiError('not_landed', t(this.langOf(child), 'notLanded', { branch: p.branch, ahead: p.ahead, target: plan.target }), { branch: p.branch, target: plan.target, ahead: p.ahead });
      const landWait = { why: wait, at: Date.now(), ws: plan.ws, root: slash(plan.root), target: plan.target, ...(plan.bundle ? { bundle: true } : {}), worktree: slash(p.root), branch: p.branch, tip: p.tip, ahead: p.ahead, ...(plan.remote ? { remote: plan.remote } : {}) };
      const canon = await canonOfChange(plan.root, p.root, plan.target, p.tip).catch((e) => { this.log('land wait canon ' + e.message); return null; }); // k17: 아직 착지하지 않은 가지(대상과의 병합 기준부터). 주제 정본이 없으면 git을 부르지 않는다
      return { state: 'wait', landWait, lines: [t(plang, wait === 'remote' ? 'waitRemote' : 'waitReview', { child: name, branch: p.branch, target: plan.target, ahead: p.ahead })], canon };
    }
    if (plan.why === 'ahead_unknown') throw apiError('land_unknown', t(this.langOf(child), 'notComparable', { branch: p.branch, target: plan.target }), { branch: p.branch, target: plan.target }); // 감사 B07: 모르면 닫지 않는다
    const none = { state: 'none', why: plan.why, note: plan.homeNote || null };
    if (plan.why !== 'no_commits') return none; // 워크트리 아님·부모 워크트리 등: 보통 done
    const landed = meta.landed;
    if (!landed || landed.tip !== p.tip || (landed.target !== plan.target && !landed.bundle)) return none; // 커밋이 없던 일(착지 기록 없음). 묶음 브랜치에 착지했는데 그 브랜치가 없어졌으면 지금 대상으로 다시 본다(아래 isAncestor)
    const contains = await isAncestor(plan.root, p.tip, 'refs/heads/' + plan.target);
    if (contains !== true) return none;
    const job = { root: slash(plan.root), worktree: slash(p.root), branch: p.branch, target: plan.target, holder: plan.holder ? slash(plan.holder) : null, parent: unit.from !== unit.to ? unit.from : null, name };
    return { state: 'landed', job, lines: isKeep(child) ? this.landedLines(landed, plang, name) : this.landedLines(landed, plang), canon: landed.canon || null }; // k17: 착지 때(landed) 착지 범위 from..tip으로 센 값. git을 다시 부르지 않는다
  }
  // ---------- 모더레이터의 묶음(bundle.mjs) ----------
  // 묶음 브랜치가 이미 치워진 모더레이터(착지한 뒤 되살림)가 워크트리 워커에게 새로 맡기면 던진다: 조각이 묶음을 거치지 않고 대상에 바로 착지한다
  refuseGone(caller, lang) {
    if (!caller || !this.bundles.goneNow(caller.sessionId, caller.workspaceKey ? this.wsRoot(caller.workspaceKey) : null)) return;
    throw apiError('bundle_gone', t(lang, 'bundle.gone', { branch: this.bundles.branchOf(caller.sessionId) }));
  }
  itemsText(lang, xs) { return xs.map((x) => t(lang, 'bundle.item.' + x.why, x)).join(', '); }
  leftText(lang, left) { return left.length ? t(lang, 'bundle.left', { list: left.map((x) => t(lang, 'bundle.leftItem', x)).join(', ') }) : null; }
  // 묶음에 열린 일·착지 안 한 커밋이 남았으면 던진다(bundle_open, 이름을 댄다). 아니면 닫힌 워커가 남긴 커밋의 목록
  async bundleGate(mod, lang) {
    const root = mod.workspaceKey ? this.wsRoot(mod.workspaceKey) : null;
    if (!root) return { left: [] };
    const base = await this.baseTarget(root, null, this.config(root));
    const h = await this.bundles.hold(mod, root, base);
    // 모더레이터의 체크아웃이 묶음 브랜치에 있지 않은데(분리된 HEAD, 다른 브랜치, 폴더 없음) 묶음에 대상에 없는 커밋이 있으면, 그것을 빼놓고 끝나지 않게 막는다
    const mp = await branchProbe(workCwd(mod)).catch(() => null);
    if (!(mp && mp.branch === h.branch) && (await branchExists(root, h.branch)) !== false) {
      const n = base ? await countAhead(root, 'refs/heads/' + base, 'refs/heads/' + h.branch) : null;
      if (n !== 0) throw apiError('bundle_open', t(lang, 'bundle.offBranch', { branch: h.branch, target: base, n }), { branch: h.branch, target: base, ahead: n });
    }
    if (h.open.length) throw apiError('bundle_open', t(lang, 'bundle.hold', { branch: h.branch, name: shownName(mod) || mod.name, list: this.itemsText(lang, h.open) }), { workers: h.open });
    return h;
  }
  // 모더레이터의 done 글에 붙는 줄(받는 부모의 언어). ok: 닫힌 워커가 남긴 커밋, failed: 아직 열린 워커. 실패해도 done을 막지 않는다
  async bundleLines(child, unit, result) {
    if (!child || !this.bundles.isModerator(child.sessionId)) return [];
    const lang = this.langOf(unit.from);
    try {
      const names = result === 'ok' ? [] : this.bundles.stillOpen(child);
      const root = child.workspaceKey ? this.wsRoot(child.workspaceKey) : null;
      const left = root ? this.leftText(lang, (await this.bundles.hold(child, root, await this.baseTarget(root, null, this.config(root)))).left) : null;
      return [names.length ? t(lang, 'bundle.stillOpen', { list: names.map((n) => '@' + n).join(', ') }) : null, left].filter(Boolean);
    } catch (e) { this.log('bundle lines ' + (e.stack || e.message)); return []; }
  }
  landedLines(landed, lang, keepName = null) { // lean-workers: keepName(--keep 워커면 닫지 않는다는 줄)
    const push = landed.pushError ? String(landed.pushError).split('\n').pop().slice(0, 160) : landed.pushed ? 'ok' : 'off';
    if (keepName) return [t(lang, 'landedKeep', { hash: short(landed.tip), branch: landed.branch, target: landed.target, push, child: keepName })];
    return [t(lang, 'landedLine', { hash: short(landed.tip), branch: landed.branch, target: landed.target, push })]; // k17: 정본 줄은 done이 canon으로 싣는다(정본을 고친 줄과 함께, 이 줄 바로 뒤)
  }
  // done()이 일을 닫은 뒤: 착지했으면 턴 끝에 닫고 치운다, 착지 대기면 meta에 남긴다
  afterDone(child, unit, sl) {
    if (!sl) return;
    const st = this.store();
    const u = st.getUnit(unit.id) || unit;
    if (sl.state === 'wait') {
      st.updateUnit(u.id, { meta: { ...(u.meta || {}), landWait: sl.landWait } });
      st.addEvent(child.sessionId, 'land_wait', { unitId: u.id, why: sl.landWait.why, branch: sl.landWait.branch, tip: sl.landWait.tip, target: sl.landWait.target });
      this.log('land wait ' + u.id + ' @' + child.name + ' (' + sl.landWait.why + ') ' + sl.landWait.branch + ' -> ' + sl.landWait.target);
      return;
    }
    if (sl.state === 'landed') this.closeSoon(child, sl.job);
  }

  // ---------- atrium land (/branch/land) ----------
  // o = { action: 'plan' | 'done', name?, cwd?, tip?, from?, branch?, target?, pushed?, pushError? }
  async verb(caller, o = {}) {
    const action = String(o.action || 'plan');
    if (action === 'plan') return this.plan(caller, { name: o.name || null });
    if (action === 'done') return this.landed(caller, o);
    throw apiError('bad_request', 'action must be plan or done');
  }
  // 맡긴 세션 from의 검토를 기다리는 브랜치가 아직 착지하지 않았는가(그 하위에게 이어 맡기는 일도 검토할 일이다)
  reviewPending(from, to) {
    const u = (this.store().unitsTo ? this.store().unitsTo(to) : []).find((x) => x.from === from && x.meta && (x.meta.landWait || x.meta.landed));
    return !!(u && !u.meta.landed && u.meta.landWait.why === 'review');
  }
  // 이름으로 찾은 하위(부른 세션이 맡긴 일이 착지 대기인 것) → { t, unit }
  waitingOf(caller, name) {
    const lang = this.langOf(caller);
    const r = String(name || '').trim().replace(/^@/, '');
    const t0 = findSession([...this.b.sessions.values()], r);
    const units = t0 && this.store().unitsTo ? this.store().unitsTo(t0.sessionId) : [];
    const unit = units.find((u) => u.from === caller.sessionId && u.status === 'done' && u.meta && u.meta.landWait && !u.meta.landed) || null;
    if (!t0 || !unit) throw apiError('not_waiting', t(lang, 'no.waiting', { name: r }));
    return { t: t0, unit };
  }
  async plan(caller, o) {
    const lang = this.langOf(caller);
    if (o.name) {
      const { t: w, unit } = this.waitingOf(caller, o.name);
      const m = unit.meta.landWait;
      const root = this.wsRoot(m.ws) || m.root;
      const cfg = this.config(root);
      const { left } = !o.after && this.bundles.isModerator(w.sessionId) ? await this.bundleGate(w, lang) : { left: [] };
      const { target, bundle } = m.bundle ? await this.bundles.resolve(root, m.target, await this.baseTarget(root, unit, cfg)) : { target: m.target, bundle: false };
      const list = await this._worktreeList(root).catch(() => null);
      if (!list) throw apiError('git_failed', 'git worktree list failed');
      const h = list.find((x) => x.branch === target);
      return { mode: 'self', ...(left.length ? { warn: [this.leftText(lang, left)] } : {}), bundle, name: shownName(w) || w.name, unit: unit.id, worktree: m.worktree, branch: m.branch, tip: m.tip /* 검토한 끝: CLI가 브랜치의 지금 끝과 견준다(land-git.mjs expect) */, remote: !!m.remote, target, holder: h ? h.path : null, push: !!cfg.config.push && !bundle, root };
    }
    if (sessionMachine(caller)) throw apiError('remote', t(lang, 'no.remote'));
    const tr = this.store().openTryOf(caller.sessionId);
    const unit = tr ? this.store().getUnit(tr.unitId) : null;
    if (unit && unit.meta && unit.meta.landReview) throw apiError('review', t(lang, 'no.review', { parent: this.nameOf(unit.from) }));
    if (!unit) { const w = (this.store().unitsTo ? this.store().unitsTo(caller.sessionId) : []).find((u) => u.from !== caller.sessionId && this.reviewPending(u.from, caller.sessionId)); if (w) throw apiError('review', t(lang, 'no.review', { parent: this.nameOf(w.from) })); } // done ok로 닫은 뒤에도 검토를 기다리는 브랜치는 스스로 착지하지 않는다
    const { left } = !o.after && this.bundles.isModerator(caller.sessionId) ? await this.bundleGate(caller, lang) : { left: [] };
    const plan = await this.planFor(caller, unit || { id: null, origin: 'land', from: caller.sessionId, to: caller.sessionId }); // 일 단위 없이도 된다
    if (!plan || !plan.probe) throw apiError('not_worktree', t(lang, 'no.repo'));
    if (plan.why === 'parent_worktree') throw apiError('parent_worktree', t(lang, 'no.parentWt'));
    if (plan.why === 'ahead_unknown') throw apiError('land_unknown', t(lang, 'notComparable', { branch: plan.probe.branch, target: plan.target }));
    if (!plan.route && plan.why !== 'no_commits') throw apiError(plan.why || 'no_land', t(lang, 'no.why', { why: plan.why }));
    let holder = plan.holder;
    if (!plan.route) {
      const list = await this._worktreeList(plan.root).catch(() => null);
      if (!list) throw apiError('git_failed', 'git worktree list failed');
      const h = list.find((x) => x.branch === plan.target);
      holder = h ? h.path : null;
    }
    return { mode: 'self', ...(left.length ? { warn: [this.leftText(lang, left)] } : {}) /* CLI가 착지하기 전에 보인다 */, bundle: !!plan.bundle, unit: unit ? unit.id : null, worktree: plan.probe.root, branch: plan.probe.branch, tip: plan.probe.tip, target: plan.target, holder: holder || null, push: !!plan.cfg.config.push && !plan.bundle, root: plan.root, ahead: plan.probe.ahead };
  }
  // CLI가 착지한 뒤. 판이 git으로 대상이 끝 커밋을 품는지 보고 남긴다
  async landed(caller, o) {
    const lang = this.langOf(caller);
    const p = await this.plan(caller, { name: o.name || null, after: true }); // after: git은 이미 착지했다. 묶음의 막음은 다시 보지 않는다(기록을 잃지 않게)
    const childId = o.name ? this.waitingOf(caller, o.name).t.sessionId : caller.sessionId; // meta.landed를 쓰기 전에(쓴 뒤에는 착지 대기가 아니다)
    const tip = String(o.tip || '');
    if (!/^[0-9a-f]{7,64}$/i.test(tip)) throw apiError('bad_request', 'tip must be a commit hash');
    const contains = await isAncestor(p.root, tip, 'refs/heads/' + p.target);
    if (contains !== true) throw apiError('not_verified', t(lang, 'no.verified', { tip: short(tip), target: p.target }));
    const from = o.from && /^[0-9a-f]{7,64}$/i.test(String(o.from)) ? String(o.from) : null;
    const canon = from ? await canonOfChange(p.root, p.worktree, from, tip).catch(() => null) : null;
    const landed = { at: Date.now(), tip, ...(p.bundle ? { bundle: true } : {}) /* 묶음 브랜치에 착지: 묶음이 착지하기 전에는 레인에서 병합됨이 아니다 */, ...(o.name && p.tip && p.tip !== tip ? { reviewed: p.tip } : {}) /* 검토한 끝 뒤에 대상을 합친 커밋까지 올렸다 */, from, target: p.target, branch: p.branch, by: shownName(caller) || caller.name, pushed: o.pushed ? String(o.pushed) : null, pushError: o.pushError ? String(o.pushError).slice(0, 600) : null, ...(canon ? { canon } : {}) };
    const st = this.store();
    const u = p.unit ? st.getUnit(p.unit) : null;
    if (u) st.updateUnit(u.id, { meta: { ...(u.meta || {}), landed } });
    st.addEvent(childId, 'unit_landed', { unitId: u ? u.id : null, tip, from, target: p.target, branch: p.branch, by: landed.by, pushed: landed.pushed, pushError: !!landed.pushError, ...(landed.reviewed ? { reviewed: landed.reviewed } : {}) });
    this.log('landed ' + p.branch + ' ' + short(tip) + ' -> ' + p.target + ' by ' + caller.name + (u ? ' (' + u.id + ')' : ''));
    const mb = this.bundles.branchOf(childId);
    if (mb) await this.bundleLanded(mb, p, tip).catch((e) => this.log('bundle landed ' + (e.stack || e.message)));
    if (o.name && u) {
      // 부모가 착지 대기 워커를 착지했다: 소식 한 줄, 레인 병합됨, 워커를 닫고 치운다(원격은 원격 워크트리도)
      const child = this.b.sessions.get(childId);
      const cname = child ? shownName(child) || child.name : this.nameOf(childId);
      try { st.addNews({ sessionId: childId, name: cname, at: Date.now(), kind: 'merge', task: t(lang, 'newsTask', { child: cname }), text: t(lang, 'newsLanded', { child: cname, hash: short(tip), target: p.target }), result: 'ok' }); } catch (e) { this.log('land news ' + e.message); }
      try { this.units.laneTouch(u.id, { landedBy: caller.sessionId }); } catch {}
      const m = u.meta.landWait || {};
      this.closeSoon(child || { sessionId: childId, name: cname }, { root: p.root, worktree: p.worktree, branch: p.branch, target: p.target, holder: p.holder, parent: caller.sessionId, name: cname, ...(m.remote ? { remote: m.remote } : {}) });
      this.changed(m.ws);
    }
    const kc = o.name ? this.b.sessions.get(childId) : null;
    return { landed: true, unit: u ? u.id : null, tip, target: p.target, branch: p.branch, ...(!o.name && canon && canon.topics.length ? { canon: canon.topics } : {}), ...(o.name ? { name: o.name } : {}), ...(kc && isKeep(kc) ? { kept: true } : {}) }; // lean-workers: kept
  }
  // 묶음 브랜치가 대상에 들어갔다: 그 묶음에 착지한 일들에 적는다(레인은 이때 병합됨. 관리자를 따로 깨우지 않는다: 묶음의 done이 간다)
  async bundleLanded(branch, p, tip) {
    const st = this.store();
    const root = String(p.root).split('\\').join('/').toLowerCase();
    for (const u of st.unitsLandingIn ? st.unitsLandingIn(branch, 0) : []) {
      const l = u.meta.landed; const w = this.wsRoot(this.bundles.wsOf(u.to));
      if (!l || !l.bundle || l.into || !w || slash(w).toLowerCase() !== root) continue;
      if ((await isAncestor(p.root, l.tip, tip)) !== true) continue;
      const now = st.getUnit(u.id);
      st.updateUnit(u.id, { meta: { ...(now.meta || {}), landed: { ...now.meta.landed, into: { target: p.target, tip, at: Date.now() } } } });
      try { this.units.laneTouch(u.id, { quiet: true }); } catch {}
    }
  }
  // 창에 착지가 바뀌었다고 알린다(워크트리 상자·카드가 다시 읽는다)
  changed(ws) { try { if (this.b.api && this.b.api.broadcast) this.b.api.broadcast('land.updated', { workspace: ws || null }); } catch {} }

  // ---------- 닫고 치우기 ----------
  closeSoon(child, job) {
    const sid = child.sessionId;
    const ks = this.b.sessions.get(sid);
    if (ks && isKeep(ks)) return this.keepOpen(ks, job); // lean-workers: --keep 워커는 열어 둔다(child-kill이 치운다)
    this.pendingClose.set(sid, job);
    const s = this.b.sessions.get(sid);
    if (!s) { this.run(sid); return; }
    const state = this.b.summary ? this.b.summary(s).state : null;
    if (state === 'ready' || state === 'error' || state === 'sleeping' || (s.rt && s.rt.sleep)) this.later(sid);
  }
  // lean-workers: --keep 워커의 착지. 닫지 않고 마지막 치우기 일을 남긴다(child-kill 때 깨끗하고 대상에 들었으면 워크트리를 지운다)
  keepOpen(s, job) {
    s.worker = { ...(s.worker || {}), keptJob: job };
    this.store().updateSession(s.sessionId, { worker: s.worker });
    this.store().addEvent(s.sessionId, 'land_kept', { path: job.worktree, branch: job.branch, target: job.target });
    this.log('land kept @' + s.name + ' (--keep): ' + job.worktree);
    this.changed(null);
    return 'kept';
  }
  later(sid) { const tm = setTimeout(() => this.run(sid), this.closeDelayMs); if (tm.unref) tm.unref(); }
  onSession(s, sum) {
    if (this.pendingClose.has(s.sessionId) && (sum.state === 'ready' || sum.state === 'error' || sum.state === 'exited')) this.later(s.sessionId);
  }
  async run(sid) {
    if (this.closing.has(sid) || !this.pendingClose.has(sid)) return;
    const s = this.b.sessions.get(sid);
    if (s && !(s.rt && s.rt.sleep)) { const state = this.b.summary ? this.b.summary(s).state : null; if (state && !['ready', 'error', 'exited', 'sleeping'].includes(state)) return; }
    if (s && this.store().openTryOf(sid)) { this.pendingClose.delete(sid); this.log('land close skipped @' + s.name + ': a new task is open'); return; } // 그새 새 일을 받았다
    const users = s && this.bundles.isModerator(sid) ? await this.bundles.usersOf(this.bundles.branchOf(sid), this.pendingClose.get(sid).root) : [];
    if (this.closing.has(sid) || !this.pendingClose.has(sid)) return; // git을 기다리는 동안 다른 run이 맡았다
    if (s && this.store().openTryOf(sid)) { this.pendingClose.delete(sid); this.log('land close skipped @' + s.name + ': a new task is open'); return; }
    if (users.length) { this.pendingClose.delete(sid); this.store().addEvent(sid, 'land_cleanup', { ok: false, why: 'bundle_open', workers: users }); this.log('land close skipped @' + s.name + ': bundle workers still open ' + users.join(', ')); return; } // 착지한 뒤 워커가 새 일을 받았다
    const job = this.pendingClose.get(sid); this.pendingClose.delete(sid); this.closing.add(sid);
    try {
      let closed = !s;
      if (s) { const r = await this.closeChild(sid); closed = !!r || !this.b.sessions.get(sid) || !!(this.b.sessions.get(sid) || {}).closedAt; }
      if (!closed) { this.log('land close failed @' + (s ? s.name : sid) + ': worktree left'); this.store().addEvent(sid, 'land_cleanup', { ok: false, why: 'not_closed' }); return; }
      if (job.remote && this.b.remoteWt) await this.b.remoteWt.cleanup(job.remote).catch((e) => this.log('remote cleanup ' + e.message));
      const r = await this.clean(job);
      this.store().addEvent(sid, 'land_cleanup', { path: job.worktree, ...r });
      this.tellIgnored(job.parent, job, r);
      this.log('land cleanup ' + job.worktree + ' ' + JSON.stringify(r));
      this.changed(null);
    } catch (e) { this.log('land close error ' + (e.stack || e.message)); }
    finally { this.closing.delete(sid); }
  }
  // ---------- 치우기 전에 옮긴 무시 파일 알리기(wt-ignored.mjs) ----------
  // r: clean 결과. 옮겼으면 받는 세션의 다음 글 앞에 한 줄(할 일이 없는 소식이라 턴을 만들지 않는다), 못 옮겨 워크트리를 남겼으면 곧바로 한 번
  tellIgnored(to, job, r) {
    const ig = r && r.ignored; const p = ig && to && this.b.sessions ? this.b.sessions.get(to) : null;
    if (!p || p.closedAt) return false;
    if (r.why === 'ignored_failed') { if (this.b.queue && typeof this.b.queue.enqueue === 'function') this.b.queue.enqueue(p.sessionId, this.ignoredText(this.langOf(p), job, r)); return true; }
    if (!ig.dir || !r.worktree) return false;
    const st = this.store(); const all = st.getMeta('landNotes') || {};
    st.setMeta('landNotes', { ...all, [p.sessionId]: [...(all[p.sessionId] || []), this.ignoredText(this.langOf(p), job, r)].slice(-20) });
    return true;
  }
  ignoredText(lang, job, r) {
    const ig = r.ignored; const v = { name: job.name || null, path: job.worktree, files: ig.files, mb: (ig.bytes / 1048576).toFixed(1) };
    return r.why === 'ignored_failed' ? t(lang, 'ignoredFailed', { ...v, why: ig.why, error: ig.error || null, sample: (ig.sample || []).join(', '), capMb: Math.round(this.ignoredMax.maxBytes / 1048576), capFiles: this.ignoredMax.maxFiles }) : t(lang, 'ignoredKept', { ...v, dir: ig.dir });
  }
  // 전달 대기열이 그 세션에 글을 처음 보내기 직전(decisions.mjs attachFront) → 앞에 붙일 줄 | null
  attachFront(sid, deliveryId = null) {
    const st = this.store(); const all = (st && st.getMeta ? st.getMeta('landNotes') : null) || {};
    const lines = all[sid]; if (!lines || !lines.length) return null;
    const q = this.b.queue;
    if (q && typeof q.on === 'function' && this.wiredQueue !== q) { this.wiredQueue = q; q.on('delivery', (e) => { try { this.onDelivery(e); } catch (err) { this.log('land note ride ' + err.message); } }); }
    const { [sid]: _, ...rest } = all; st.setMeta('landNotes', rest); // eslint-disable-line no-unused-vars
    if (deliveryId) this.noteRides.set(deliveryId, { sid, lines });
    return lines.join('\n');
  }
  onDelivery(e) {
    const r = e && this.noteRides.get(e.deliveryId);
    if (!r || !['confirmed', 'unconfirmed', 'failed', 'cancelled'].includes(e.status)) return;
    this.noteRides.delete(e.deliveryId);
    if (e.status !== 'failed' && e.status !== 'cancelled') return;
    const all = this.store().getMeta('landNotes') || {};
    this.store().setMeta('landNotes', { ...all, [r.sid]: [...r.lines, ...(all[r.sid] || [])] });
  }
  // 워크트리와 브랜치 지우기: 작업 트리가 깨끗하고 브랜치가 대상에 들어갔을 때만(판이 대상의 조상임을 확인한 뒤 branch -D. 런타임만 남은 워크트리 말고는 --force 없음) → { ok, worktree, branch, why? }
  //   주인 없는 워크트리 치우기(wt-orphans.mjs)도 이 길을 쓴다: keepBranch(브랜치는 남긴다. 브랜치가 없는 분리된 HEAD면 그 HEAD로 합쳐졌는지 본다),
  //   force(사람이 카드에서 "지우기"를 고른 것만: 깨끗함·합쳐짐을 보지 않고 --force로 지운다. 브랜치는 남긴다)
  //   skipUntracked(rel) → bool: 추적 안 한 파일 가운데 더러움에서 뺄 것(wt-orphans: 주인 워커의 일 기록 폴더에 같은 내용으로 이미 복사된 done --record 원본).
  //     뺀 것이 있으면 --force로 지운다(그 파일은 기록 폴더에 남아 있다)
  //   깨끗함은 늘 git status -uall -z(파일마다, 사용자 설정과 무관, 감사 B01)로 보고, 판 런타임은 판이 쓴 .atrium/.gitignore와 진행 메모만 뺀다(B02).
  //   force가 아니면 지금 워크트리가 가리키는 브랜치·HEAD가 계획과 같고 대상에 들었는지 다시 본다(B04, head_moved). 진행 메모를 옮기지 못하면 지우지 않는다(B15, memo_failed)
  //   git이 무시하는 파일은 status에 나오지 않지만 함께 지워진다: 지우기 전에 주 체크아웃의 git 밖 자리로 옮기고(wt-ignored.mjs, 결과 ignored: { dir, files, bytes }),
  //   못 옮기면 지우지 않는다(ignored_failed). force도 같다. dropIgnored(사람이 그 파일을 적은 카드에서 지우기를 고름)면 못 옮겨도 지운다
  // 치울 때의 대상: 착지했던 묶음 브랜치가 없어졌으면 merge.json 대상으로 다시 본다(묶음에만 있던 커밋을 합쳐진 것으로 세지 않는다). 모르면 그대로 둔다(확인되지 않아 지우지 않는다)
  async liveTarget(root, target) {
    if (!target || (await branchExists(root, target)) !== false) return target;
    return (await this.baseTarget(root, null, this.config(root))) || target;
  }
  async clean(job, { locked = false } = {}) {
    const { root, worktree, branch } = job;
    const keep = !!(job.keepBranch || job.force);
    if (!root || !worktree || (!branch && !keep) || (!job.target && !job.force)) return { ok: false, why: 'no_job' };
    const slot = isSlotWorktree(worktree, root, job.wtRoot != null ? job.wtRoot : boardWtRoot(this.b));
    const run = async () => {
      if (slot && isSlotBusy(this.b, worktree)) return { ok: false, why: 'slot_claimed', worktree: false, branch: false };
      if (!job.force && branch && (await this.bundles.usersOf(branch, root)).length) return { ok: false, why: 'bundle_open', worktree: false, branch: false }; // 살아 있는 워커가 아직 이 묶음 브랜치에 착지하려 한다
      const target = job.force ? job.target : await this.liveTarget(root, job.target);
      if (!job.force && branch && target === branch && this.bundles.isBundle(branch)) return { ok: false, why: 'not_merged', worktree: false, branch: false }; // 제 브랜치와 견주면 늘 들어 있다(묶음 브랜치의 워크트리를 묶음 브랜치로 판정하지 않는다)
      const list = await this._worktreeList(root).catch(() => null);
      if (!list) return { ok: false, why: 'git_failed', worktree: false, branch: false };
      const row = list.find((w) => slash(w.path).toLowerCase() === slash(worktree).toLowerCase()) || null;
      if (list.length && slash(list[0].path).toLowerCase() === slash(worktree).toLowerCase()) return { ok: false, why: 'main_checkout' }; // 주 체크아웃은 지우지 않는다
      let removed = !row, parked = false, leftover = null, copies = 0, ignored = null;
      if (row) {
        // 깨끗한지: 판 런타임(.atrium/ 아래 추적 안 한 것)은 빼고 본다. 런타임만 남았으면 진행 메모를 주 체크아웃으로 옮겨 두고 --force로 지운다
        const skip = typeof job.skipUntracked === 'function' ? job.skipUntracked : null;
        const st = await gitRun(worktree, STATUS_ARGS, 60_000, true);
        const entries = st.ok ? parseStatusZ(st.out) : null;
        let runtime = !!job.force;
        const dirty = entries ? entries.filter((e) => {
          if (isBoardRuntime(e, worktree)) { runtime = true; return false; }
          if (skip && e.xy === '??' && skip(e.path)) { copies++; return false; }
          return true;
        }) : null;
        if (!job.force && (!entries || dirty.length)) return { ok: false, why: 'dirty', worktree: false, branch: false };
        if (copies > 0) runtime = true;
        if (!job.force) {
          // 감사 B04: 목록의 경로만 맞추지 않는다. 지금 그 워크트리의 브랜치가 계획과 같고(브랜치 없는 계획이면 떼어 둔 HEAD) HEAD 커밋이 대상에 들었는가
          if (branch ? row.branch !== branch : !!row.branch) return { ok: false, why: 'head_moved', worktree: false, branch: false, now: row.branch || row.head || null };
          const head = row.head || (await revOf(worktree, 'HEAD').catch(() => null));
          const tip = branch ? await revOf(root, 'refs/heads/' + branch).catch(() => null) : head;
          if (!head || !tip) return { ok: false, why: 'not_merged', worktree: false, branch: false };
          if (head !== tip) return { ok: false, why: 'head_moved', worktree: false, branch: false, now: head };
          if ((await isAncestor(root, tip, 'refs/heads/' + target)) !== true) return { ok: false, why: 'not_merged', worktree: false, branch: false };
        }
        const memo = keepMemos(worktree, root);
        if (!memo.ok && !job.force) return { ok: false, why: 'memo_failed', worktree: false, branch: false, failed: memo.failed.slice(0, 5) };
        if (memo.copied.length) this.log('land cleanup kept progress memos ' + JSON.stringify(memo.copied) + ' from ' + worktree);
        const ig = slot ? { ok: true } : await keepIgnored(worktree, root, { skip, ...this.ignoredMax }); // 슬롯 파킹은 git clean -fd(-x 없음)로 .gitignore 파일을 지우지 않으므로 백업을 건너뛴다
        if (!ig.ok) {
          const { ok: _, ...info } = ig; // eslint-disable-line no-unused-vars
          this.log('land cleanup could not keep ignored files of ' + worktree + ' ' + JSON.stringify(info) + (job.dropIgnored ? ': removing them (chosen by a person)' : ': worktree left'));
          if (!job.dropIgnored) return { ok: false, why: 'ignored_failed', worktree: false, branch: false, ignored: info };
        } else if (ig.dir) { ignored = { dir: ig.dir, files: ig.files, bytes: ig.bytes }; this.log('land cleanup kept ' + ig.files + ' ignored file(s) of ' + worktree + ' in ' + ig.dir); }
        if (slot) {
          // 고정 슬롯 워크트리(.atrium/worktrees/wt-<n> 또는 <worktreeRoot>/<리포 ID>/wt-<n>):
          // 폴더를 git worktree remove로 지우지 않고 detached HEAD + git clean -fd로 작업 트리만 비워 다음 비-Claude 워커가 신뢰 질문 없이 재사용하게 둔다.
          // git clean -fd는 -x를 쓰지 않으므로 .gitignore 대상(node_modules junction 등)은 건드리지 않는다.
          const baseRef = target ? 'refs/heads/' + target : 'HEAD';
          let first = null, last = null;
          for (let i = 0; i < CLEAN_TRIES && !parked; i++) {
            if (i) await sleep(this.cleanDelayMs);
            const r = await gitRun(worktree, ['checkout', '--detach', ...((job.force || runtime) ? ['--force'] : []), baseRef]);
            parked = r.ok; last = r.err; if (!r.ok && first == null) first = r.err;
          }
          if (!parked) return { ok: false, why: 'detach_failed', error: String(first || last || '').slice(0, 300), worktree: false, branch: false, ...(ignored ? { ignored } : {}) };
          let cleaned = false, clErr = '';
          for (let i = 0; i < CLEAN_TRIES && !cleaned; i++) {
            if (i) await sleep(this.cleanDelayMs);
            const cl = await gitRun(worktree, ['clean', '-fd']);
            cleaned = cl.ok; if (!cl.ok) clErr = cl.err;
          }
          if (!cleaned) return { ok: false, why: 'clean_failed', error: String(clErr || '').slice(0, 300), worktree: false, branch: false, ...(ignored ? { ignored } : {}) };
          // 주 체크아웃으로 옮긴 진행 메모 사본을 슬롯에서 비워 다음 워커에 남지 않게 한다
          if (memo.ok) {
            const pdir = path.join(worktree, '.atrium', 'progress');
            try { for (const f of fs.readdirSync(pdir)) if (f.endsWith('.md')) try { fs.unlinkSync(path.join(pdir, f)); } catch {} } catch {}
          }
          removed = true;
        } else {
          dropLinks(worktree); // 링크(주 체크아웃 node_modules junction 등)를 먼저 링크만 지운다: git이 못 지워 폴더가 남았다(wt-leftovers.mjs)
          let first = null, last = null, half = false;
          for (let i = 0; i < CLEAN_TRIES && !removed; i++) {
            if (i) await sleep(this.cleanDelayMs);
            const r = await gitRun(root, ['worktree', 'remove', ...(runtime ? ['--force'] : []), worktree]);
            removed = r.ok; last = r.err; if (!r.ok && first == null) first = r.err;
            // git은 작업 트리를 지우다 잠긴 파일에서 멈춰도 관리 폴더는 지운다: 다시 해 보면 "is not a working tree"뿐이다(2026-12-12 map-links)
            if (!removed) { const now = await worktreeList(root).catch(() => null); if (now && halfRemoved(worktree, now.some((w) => slash(w.path).toLowerCase() === slash(worktree).toLowerCase()))) { half = true; break; } }
          }
          if (!removed && !half) return { ok: false, why: 'remove_failed', error: String(first || last || '').slice(0, 300), worktree: false, branch: false, ...(ignored ? { ignored } : {}) };
          if (half) {
            // git이 시작한 지우기를 판이 마친다(링크 안으로는 들어가지 않는다). 잠긴 것은 남겨 두고 나중에 다시 지운다. 프로세스는 끄지 않는다
            const fin = finishRemove(worktree);
            const err = String(first || '').slice(0, 200);
            if (fin.gone) { removed = true; markGoneWorktree(this.store(), worktree); this.log('land cleanup finished a half-removed worktree ' + worktree + ' (' + err + ')'); }
            else {
              leftover = fin.left.map((x) => x.path);
              markGoneWorktree(this.store(), worktree, { left: true, root: slash(root), parent: job.parent || null, name: job.name || null, tries: 1, files: fin.left, error: err, inv: leftoverInventory(worktree, undefined, ig.seen) }); // inv: 다시 치우기가 지울 수 있는 것(B03)
              this.log('land cleanup leftover (locked) ' + worktree + ' ' + JSON.stringify(fin.left) + ' (' + err + ')');
              this.scheduleLeftovers();
            }
            try { closeGoneWorkspaces(this.b); } catch (e) { this.log('close gone workspaces ' + e.message); }
          } else {
            const lo = removeLeftover(worktree);
            markGoneWorktree(this.store(), worktree); // 남은 것이 있어도 리포 스스로 찾기가 이 자리를 다시 열지 않게
            if (!lo.gone) { leftover = lo.left; this.log('land cleanup leftover ' + worktree + ' ' + JSON.stringify(lo.left)); }
          }
          if (half) leftover = leftover || [];
        }
      }
      const lo = { ...(leftover && leftover.length ? { leftover } : {}), ...(copies ? { copies } : {}), ...(ignored ? { ignored } : {}), ...(parked ? { slot: true, parked: true } : {}) };
      if (keep) return { ok: true, worktree: removed, branch: branch ? 'kept' : null, ...lo }; // 주인 없는 워크트리 치우기: 브랜치는 남긴다
      const tip = await revOf(root, 'refs/heads/' + branch).catch(() => null);
      if (!tip) return { ok: true, worktree: removed, branch: 'gone', ...lo };
      if ((await isAncestor(root, tip, 'refs/heads/' + target)) !== true) return { ok: false, why: 'not_merged', worktree: removed, branch: false };
      // branch -d는 upstream이 있으면 거기에 합쳐졌는지를 본다. claude -w가 만든 브랜치는 upstream이 origin/main이라 대상(dev)에 들어갔어도 거절했다
      // (branch_kept, 2026-12-10 실제 판). 바로 위에서 끝 커밋이 대상의 조상임을 확인했으니 -D로 지운다(다른 체크아웃이 쥔 브랜치는 git이 여전히 거절한다)
      const b = await gitRun(job.holder || root, ['branch', '-D', branch]);
      return { ok: b.ok, worktree: removed, branch: b.ok, ...lo, ...(b.ok ? {} : { why: 'branch_kept', error: b.err.slice(0, 300) }) };
    };
    return slot && !locked ? withRepoLock(root, run) : run();
  }

  // ---------- 다 못 지운 워크트리 자리 다시 치우기 ----------
  // 치우기가 잠긴 파일(워커가 띄운 개발용 판 등)로 반쯤 멈춘 자리를 LEFTOVER_DELAYS_MS 뒤마다 다시 지운다
  scheduleLeftovers() {
    if (this.leftoverTimers.size) return; // 이미 걸려 있다(자리 여럿을 한 번에 본다)
    for (const ms of this.leftoverDelaysMs) {
      const tm = setTimeout(() => { this.leftoverTimers.delete(tm); this.sweepLeftovers({ last: !this.leftoverTimers.size }).catch((e) => this.log('leftover sweep ' + (e.stack || e.message))); }, ms);
      if (tm.unref) tm.unref();
      this.leftoverTimers.add(tm);
    }
  }
  // 판이 뜬 뒤 한 번: 남은 자리를 다시 지우고(알림은 하지 않는다. 알린 적 없으면 마지막 다시 지우기처럼 알린다), 지운 워크트리 자리에 열린 워크스페이스를 닫는다
  startSweep(delayMs = 20_000) {
    const tm = setTimeout(() => {
      this.sweepLeftovers({ last: true }).then(() => { try { if (closeGoneWorkspaces(this.b).length) this.changed(null); } catch (e) { this.log('close gone workspaces ' + e.message); } })
        .catch((e) => this.log('leftover start sweep ' + (e.stack || e.message)));
    }, delayMs);
    if (tm.unref) tm.unref();
    return tm;
  }
  stopLeftovers() { for (const tm of this.leftoverTimers) clearTimeout(tm); this.leftoverTimers.clear(); }
  // 남은 자리를 다시 지운다. last: 마지막 다시 지우기였다(그래도 남은 자리는 부모에게 한 번 알린다) → retryLeftovers 결과
  async sweepLeftovers({ last = false } = {}) {
    const st = this.store();
    const out = retryLeftovers(st);
    for (const r of out) {
      if (r.revived) { this.log('leftover ' + r.path + ' is a git worktree again: left alone'); continue; }
      if (r.kept) { // 감사 B03: 남긴 뒤 새로 쓰였거나 확인할 수 없다: 지우지 않는다(끊긴 폴더 카드가 묻는다)
        st.addEvent(null, 'worktree_leftover', { path: r.path, gone: false, kept: r.kept, changed: r.changed || [] });
        this.log('leftover worktree folder kept ' + r.path + ' (' + r.kept + (r.changed && r.changed.length ? ': ' + r.changed.slice(0, 5).join(', ') : '') + '): not removed by the board');
        continue;
      }
      if (r.gone) { st.addEvent(null, 'worktree_leftover', { path: r.path, gone: true, tries: r.entry.tries || 0 }); this.log('leftover worktree folder removed ' + r.path); continue; }
      if (!last || r.entry.told) continue;
      await this.tellLeftover(r.entry);
    }
    if (out.length) { try { closeGoneWorkspaces(this.b); } catch (e) { this.log('close gone workspaces ' + e.message); } this.changed(null); }
    return out;
  }
  // 다 못 지운 자리를 부모에게(없거나 닫혔으면 이벤트·로그만) 한 번 알린다. 그 폴더에서 도는 프로세스를 읽어 함께 적는다(끄지 않는다)
  async tellLeftover(entry) {
    const st = this.store();
    markLeftoverTold(st, entry.path);
    const procs = await procsUnder(entry.path).catch(() => []);
    const p = entry.parent && this.b.sessions ? this.b.sessions.get(entry.parent) : null;
    const files = (entry.files || []).map((f) => (String(f.path).toLowerCase().startsWith(entry.path + '/') ? f.path.slice(entry.path.length + 1) : f.path) + (f.code ? ' (' + f.code + ')' : ''));
    const v = { name: entry.name || null, path: entry.path, files: files.join(', '), procs: procs.map((x) => x.name + ' PID ' + x.pid).join(', ') };
    const d = p && !p.closedAt && this.b.queue && typeof this.b.queue.enqueue === 'function' ? this.b.queue.enqueue(p.sessionId, t(this.langOf(p), 'leftover', v)) : null;
    st.addEvent(p ? p.sessionId : null, 'worktree_leftover', { path: entry.path, gone: false, tries: entry.tries || 0, files: entry.files || [], procs, parent: p ? p.name : null, deliveryId: d ? d.deliveryId : null });
    this.log('leftover worktree folder kept ' + entry.path + ' files=' + JSON.stringify(entry.files || []) + ' procs=' + JSON.stringify(procs) + (d ? ' told @' + p.name : ''));
  }
}

