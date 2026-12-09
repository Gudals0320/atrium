// k16: 워커 착지(2026-12-09 사용자 결정). 병합 봇(merger.mjs) 대신 브랜치를 만든 워커가 스스로 합친다:
//   최신 대상 브랜치를 자기 브랜치에 합치고(git merge), 시험하고, atrium land로 대상 브랜치에 ff-only로 올리고, atrium done ok로 닫는다.
// 저장소마다 .atrium/merge.json land(self 기본 | merger 옛 병합 봇). 판 쪽 일(이 파일):
//   - plan: atrium land가 물으면 착지할 브랜치·대상·대상을 쥔 체크아웃·push를 알려 준다(판정은 merger.planFor와 같은 git 읽기). git 일은 CLI(land-git.mjs)가 그 셸에서 한다.
//   - landed: CLI가 착지한 뒤 판이 git으로 대상이 끝 커밋을 품는지 보고 일 meta.landed에 남긴다(정본 줄도 그때 센다).
//   - doneCheck: 워커 착지 저장소의 브랜치 워커가 done ok를 치면 품었는지 본다. 품었으면 닫고(턴 끝) 보관하고 워크트리를 지우며 부모에게 "착지함" 줄,
//     아니면 거절(not_landed, 종료 코드 1). --review로 맡은 일과 원격 워커는 착지하지 않고 부모에게 "착지 대기" 줄(meta.landWait): 부모가 atrium land <워커>.
//   - 닫은 뒤 치우기: 워커 프로세스가 닫히고, 작업 트리가 깨끗하고, 브랜치가 대상에 들어갔을 때만 git worktree remove와 branch -d(판의 git 쓰기 예외 셋째, BRIEF).
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { isAncestor, revOf, worktreeList } from './git.mjs';
import { BOARD_RUNTIME, dirtyLines } from './land-git.mjs';
import { readMergeConfig, MERGE_CONFIG, canonOfChange, short } from './merger.mjs';
import { sessionMachine } from './remote/machines.mjs';
import { shownName, findSession } from './session-label.mjs';
import { DEFAULT_LANG, boardLangOf, sessionLangOf } from './lang.mjs';
import { makeT } from './texts/index.mjs';
import { TEXTS } from './texts/land.mjs';
const t = makeT(TEXTS, 'land');

function apiError(code, message, extra = {}) { return Object.assign(new Error(message), { code }, extra); }
const slash = (p) => (p ? String(p).split('\\').join('/') : p);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function gitRun(cwd, args, timeout = 60_000) {
  return new Promise((res) => execFile('git', ['-C', cwd, ...args], { encoding: 'utf8', windowsHide: true, timeout }, (err, out, errOut) => res({ ok: !err, out: String(out || '').trim(), err: String(errOut || (err && err.message) || '').trim() })));
}
// 워크트리의 진행 메모(.atrium/progress/*.md, git 밖)를 지우기 전에 주 체크아웃 .atrium/progress/로 옮겨 둔다(같은 이름이 있으면 두지 않는다)
export function keepMemos(worktree, root) {
  try {
    const from = path.join(worktree, '.atrium', 'progress'); if (!fs.existsSync(from)) return 0;
    const to = path.join(root, '.atrium', 'progress'); let n = 0;
    for (const f of fs.readdirSync(from)) { if (!f.endsWith('.md')) continue; const d = path.join(to, f); if (fs.existsSync(d)) continue; fs.mkdirSync(to, { recursive: true }); fs.copyFileSync(path.join(from, f), d); n++; }
    return n;
  } catch { return 0; }
}
export const CLEAN_TRIES = 5; // 워크트리 지우기를 해 보는 수(Windows에서 닫힌 프로세스의 잠금이 풀리기를 기다린다)

export class Lander {
  // b: 백엔드(sessions, store, merger, remoteWt, queue, log). units: WorkUnits
  constructor(b, units, { cleanDelayMs = 1500, closeDelayMs = 300 } = {}) {
    this.b = b; this.units = units; this.cleanDelayMs = cleanDelayMs; this.closeDelayMs = closeDelayMs;
    this.pendingClose = new Map(); // 세션 ID → 치우기 일({ root, worktree, branch, target, holder, remote }). 턴이 끝나면 닫고 치운다
    this.closing = new Set();
  }
  store() { return this.b.store; }
  log(m) { if (this.b.log) this.b.log(m); }
  boardLang() { try { return boardLangOf(this.b.features && this.b.features.settings ? this.b.features.settings.get() : {}); } catch { return DEFAULT_LANG; } }
  langOf(x) { const s = typeof x === 'string' ? this.b.sessions.get(x) : x; return sessionLangOf(s || null, this.boardLang()); }
  nameOf(id) { return this.units.nameOf(id); }
  merger() { return this.b.merger; }

  // ---------- done ok(work-units doneVerb) ----------
  // → null(상관없음: 부모에게 그대로) | { state: 'landed' | 'wait', lines, canon, ... }. 거절이면 던진다(not_landed)
  //   k17(M3): canon = 이번 변경의 관할 정본(canonOfChange 값 | null). done이 다른 길의 merge.canon처럼 알림·기다림 값·단위 meta에 싣는다
  async doneCheck(child, unit, li = null) {
    const mg = this.merger(); if (!mg) return null;
    const plan = await mg.planFor(child, unit, { land: 'self', ...(li ? { cfg: li.cfg, root: li.root } : {}) });
    if (!plan || !plan.probe) return null;
    const p = plan.probe; const plang = this.langOf(unit.from);
    const name = shownName(child) || child.name;
    const meta = unit.meta || {};
    if (plan.route) {
      const wait = plan.remote ? 'remote' : meta.landReview ? 'review' : null;
      if (!wait) throw apiError('not_landed', t(this.langOf(child), 'notLanded', { branch: p.branch, ahead: p.ahead, target: plan.target }), { branch: p.branch, target: plan.target, ahead: p.ahead });
      const landWait = { why: wait, at: Date.now(), ws: plan.ws, root: slash(plan.root), target: plan.target, worktree: slash(p.root), branch: p.branch, tip: p.tip, ahead: p.ahead, ...(plan.remote ? { remote: plan.remote } : {}) };
      const canon = await canonOfChange(plan.root, p.root, plan.target, p.tip).catch((e) => { this.log('land wait canon ' + e.message); return null; }); // k17: 아직 착지하지 않은 가지(대상과의 병합 기준부터). 주제 정본이 없으면 git을 부르지 않는다
      return { state: 'wait', landWait, lines: [t(plang, wait === 'remote' ? 'waitRemote' : 'waitReview', { child: name, branch: p.branch, target: plan.target, ahead: p.ahead })], canon };
    }
    if (plan.why !== 'no_commits') return null; // 워크트리 아님·부모 워크트리 등: 보통 done
    const landed = meta.landed;
    if (!landed || landed.tip !== p.tip || landed.target !== plan.target) return null; // 커밋이 없던 일(착지 기록 없음)
    const contains = await isAncestor(plan.root, p.tip, 'refs/heads/' + plan.target);
    if (contains !== true) return null;
    const job = { root: slash(plan.root), worktree: slash(p.root), branch: p.branch, target: plan.target, holder: plan.holder ? slash(plan.holder) : null };
    return { state: 'landed', job, lines: this.landedLines(landed, plang), canon: landed.canon || null }; // k17: 착지 때(landed) 착지 범위 from..tip으로 센 값. git을 다시 부르지 않는다
  }
  landedLines(landed, lang) {
    const push = landed.pushError ? String(landed.pushError).split('\n').pop().slice(0, 160) : landed.pushed ? 'ok' : 'off';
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
    if (action === 'plan') return this.plan(caller, o);
    if (action === 'done') return this.landed(caller, o);
    throw apiError('bad_request', 'action must be plan or done');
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
    const lang = this.langOf(caller); const mg = this.merger();
    if (!mg) throw apiError('unavailable', 'merger module is off');
    if (o.name) {
      const { t: w, unit } = this.waitingOf(caller, o.name);
      const m = unit.meta.landWait;
      const root = mg.wsRoot(m.ws) || m.root;
      const cfg = readMergeConfig(root).config;
      const list = await worktreeList(root).catch(() => null);
      const h = list ? list.find((x) => x.branch === m.target) : null;
      return { mode: cfg.land, name: shownName(w) || w.name, unit: unit.id, worktree: m.worktree, branch: m.branch, tip: m.tip, target: m.target, holder: h ? h.path : null, push: !!cfg.push, root };
    }
    if (sessionMachine(caller)) throw apiError('remote', t(lang, 'no.remote'));
    const tr = this.store().openTryOf(caller.sessionId);
    const unit = tr ? this.store().getUnit(tr.unitId) : null;
    if (unit && unit.meta && unit.meta.landReview) throw apiError('review', t(lang, 'no.review', { parent: this.nameOf(unit.from) }));
    const mode = mg.landOf(caller);
    if (mode === 'merger') throw apiError('merger_mode', t(lang, 'no.mode', { file: MERGE_CONFIG }));
    const plan = await mg.planFor(caller, unit || { id: null, origin: 'land', from: caller.sessionId, to: caller.sessionId }, { land: 'self' });
    if (!plan || !plan.probe) throw apiError('not_worktree', t(lang, 'no.repo'));
    if (plan.why === 'parent_worktree') throw apiError('parent_worktree', t(lang, 'no.parentWt'));
    if (!plan.route && plan.why !== 'no_commits') throw apiError(plan.why || 'no_land', t(lang, 'no.why', { why: plan.why }));
    let holder = plan.holder;
    if (!plan.route) { const list = await worktreeList(plan.root).catch(() => null); const h = list ? list.find((x) => x.branch === plan.target) : null; holder = h ? h.path : null; }
    return { mode: 'self', unit: unit ? unit.id : null, worktree: plan.probe.root, branch: plan.probe.branch, tip: plan.probe.tip, target: plan.target, holder: holder || null, push: !!plan.cfg.config.push, root: plan.root, ahead: plan.probe.ahead };
  }
  // CLI가 착지한 뒤. 판이 git으로 대상이 끝 커밋을 품는지 보고 남긴다
  async landed(caller, o) {
    const lang = this.langOf(caller);
    const p = await this.plan(caller, { name: o.name || null });
    const childId = o.name ? this.waitingOf(caller, o.name).t.sessionId : caller.sessionId; // meta.landed를 쓰기 전에(쓴 뒤에는 착지 대기가 아니다)
    const tip = String(o.tip || '');
    if (!/^[0-9a-f]{7,64}$/i.test(tip)) throw apiError('bad_request', 'tip must be a commit hash');
    const contains = await isAncestor(p.root, tip, 'refs/heads/' + p.target);
    if (contains !== true) throw apiError('not_verified', t(lang, 'no.verified', { tip: short(tip), target: p.target }));
    const from = o.from && /^[0-9a-f]{7,64}$/i.test(String(o.from)) ? String(o.from) : null;
    const canon = from ? await canonOfChange(p.root, p.worktree, from, tip).catch(() => null) : null;
    const landed = { at: Date.now(), tip, from, target: p.target, branch: p.branch, by: shownName(caller) || caller.name, pushed: o.pushed ? String(o.pushed) : null, pushError: o.pushError ? String(o.pushError).slice(0, 600) : null, ...(canon ? { canon } : {}) };
    const st = this.store();
    const u = p.unit ? st.getUnit(p.unit) : null;
    if (u) st.updateUnit(u.id, { meta: { ...(u.meta || {}), landed } });
    st.addEvent(childId, 'unit_landed', { unitId: u ? u.id : null, tip, from, target: p.target, branch: p.branch, by: landed.by, pushed: landed.pushed, pushError: !!landed.pushError });
    this.log('landed ' + p.branch + ' ' + short(tip) + ' -> ' + p.target + ' by ' + caller.name + (u ? ' (' + u.id + ')' : ''));
    if (o.name && u) {
      // 부모가 착지 대기 워커를 착지했다: 소식 한 줄, 레인 병합됨, 워커를 닫고 치운다(원격은 원격 워크트리도)
      const child = this.b.sessions.get(childId);
      const cname = child ? shownName(child) || child.name : this.nameOf(childId);
      try { st.addNews({ sessionId: childId, name: cname, at: Date.now(), kind: 'merge', task: t(lang, 'newsTask', { child: cname }), text: t(lang, 'newsLanded', { child: cname, hash: short(tip), target: p.target }), result: 'ok' }); } catch (e) { this.log('land news ' + e.message); }
      try { this.units.laneTouch(u.id); } catch {}
      const m = u.meta.landWait || {};
      this.closeSoon(child || { sessionId: childId, name: cname }, { root: p.root, worktree: p.worktree, branch: p.branch, target: p.target, holder: p.holder, ...(m.remote ? { remote: m.remote } : {}) });
      this.changed(m.ws);
    }
    return { landed: true, unit: u ? u.id : null, tip, target: p.target, branch: p.branch, ...(o.name ? { name: o.name } : {}) };
  }
  changed(ws) { try { if (this.b.merger && this.b.merger.changed) this.b.merger.changed(ws); } catch {} }

  // ---------- 닫고 치우기 ----------
  closeSoon(child, job) {
    const sid = child.sessionId;
    this.pendingClose.set(sid, job);
    const s = this.b.sessions.get(sid);
    if (!s) { this.run(sid); return; }
    const state = this.b.summary ? this.b.summary(s).state : null;
    if (state === 'ready' || state === 'error' || state === 'sleeping' || (s.rt && s.rt.sleep)) this.later(sid);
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
    const job = this.pendingClose.get(sid); this.pendingClose.delete(sid); this.closing.add(sid);
    try {
      let closed = !s;
      if (s) { const r = this.merger() ? await this.merger().closeChild(sid) : null; closed = !!r || !this.b.sessions.get(sid) || !!(this.b.sessions.get(sid) || {}).closedAt; }
      if (!closed) { this.log('land close failed @' + (s ? s.name : sid) + ': worktree left'); this.store().addEvent(sid, 'land_cleanup', { ok: false, why: 'not_closed' }); return; }
      if (job.remote && this.b.remoteWt) await this.b.remoteWt.cleanup(job.remote).catch((e) => this.log('remote cleanup ' + e.message));
      const r = await this.clean(job);
      this.store().addEvent(sid, 'land_cleanup', r);
      this.log('land cleanup ' + job.worktree + ' ' + JSON.stringify(r));
      this.changed(null);
    } catch (e) { this.log('land close error ' + (e.stack || e.message)); }
    finally { this.closing.delete(sid); }
  }
  // 워크트리와 브랜치 지우기: 작업 트리가 깨끗하고 브랜치가 대상에 들어갔을 때만(--force·-D 없음) → { ok, worktree, branch, why? }
  async clean(job) {
    const { root, worktree, branch, target } = job;
    if (!root || !worktree || !branch || !target) return { ok: false, why: 'no_job' };
    const list = await worktreeList(root).catch(() => null);
    const row = list ? list.find((w) => slash(w.path).toLowerCase() === slash(worktree).toLowerCase()) : null;
    if (list && list.length && slash(list[0].path).toLowerCase() === slash(worktree).toLowerCase()) return { ok: false, why: 'main_checkout' }; // 주 체크아웃은 지우지 않는다
    let removed = !row;
    if (row) {
      // 깨끗한지: 판 런타임(.atrium/ 아래 추적 안 한 것)은 빼고 본다. 런타임만 남았으면 진행 메모를 주 체크아웃으로 옮겨 두고 --force로 지운다
      const st = await gitRun(worktree, ['status', '--porcelain']);
      if (!st.ok || dirtyLines(st.out).length) return { ok: false, why: 'dirty', worktree: false, branch: false };
      const runtime = st.out.split(/\r?\n/).some((l) => BOARD_RUNTIME.test(l));
      keepMemos(worktree, root);
      const tip = await revOf(root, 'refs/heads/' + branch).catch(() => null);
      if (!tip || (await isAncestor(root, tip, 'refs/heads/' + target)) !== true) return { ok: false, why: 'not_merged', worktree: false, branch: false };
      let last = null;
      for (let i = 0; i < CLEAN_TRIES && !removed; i++) {
        if (i) await sleep(this.cleanDelayMs);
        const r = await gitRun(root, ['worktree', 'remove', ...(runtime ? ['--force'] : []), worktree]);
        removed = r.ok; last = r.err;
      }
      if (!removed) return { ok: false, why: 'remove_failed', error: String(last || '').slice(0, 300), worktree: false, branch: false };
    }
    const tip = await revOf(root, 'refs/heads/' + branch).catch(() => null);
    if (!tip) return { ok: true, worktree: removed, branch: 'gone' };
    if ((await isAncestor(root, tip, 'refs/heads/' + target)) !== true) return { ok: false, why: 'not_merged', worktree: removed, branch: false };
    const b = await gitRun(job.holder || root, ['branch', '-d', branch]);
    return { ok: b.ok, worktree: removed, branch: b.ok, ...(b.ok ? {} : { why: 'branch_kept', error: b.err.slice(0, 300) }) };
  }
}

