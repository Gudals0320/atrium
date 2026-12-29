// 모더레이터와 묶음 브랜치(2026-12-29 사람 결정). 헤드와 워커 사이의 세션이 제 워크트리의 브랜치(묶음 브랜치 worktree-<이름>)를 갖고,
//   그 워커들은 묶음 브랜치에서 갈라져 나와 거기에 착지한다. 묶음이 끝나면 모더레이터가 그 브랜치를 merge.json 대상에 착지한다.
// - 표시: 세션 기록 branch(JSON)의 moderator: true(역할 글은 보이기용이다). 다시 떠도, 자도, 되살려도 남는다.
// - 대상: 일을 맡길 때 정해 그 일의 meta.landTarget에 남긴다(targetFor). 부모가 닫히거나 바뀌어도 그 일의 대상은 그대로다.
//   같은 워커에게 다른 세션이 이어 맡긴 일은 앞 일의 대상을 물려받는다(그 브랜치에는 아직 dev에 없는 묶음의 커밋이 들어 있다).
//   meta.landMod는 그 묶음의 모더레이터 세션이다: 같은 이름으로 새로 띄운 묶음과 헷갈리지 않게 한다.
// - "대상에 들었나"를 묻는 곳은 모두 resolve를 거친다: 묶음 브랜치가 없다고 git이 답했을 때만 merge.json 대상으로 판정하고,
//   git이 답하지 않으면(모름) 묶음 브랜치를 그대로 대상으로 둔다(비교하지 못해 거절되고 아무것도 지워지지 않는다).
// - 올리기(push)는 merge.json 대상에 착지할 때만 한다(bundle이면 끈다).
// - hold: 묶음에 열린 일·착지 안 한 커밋이 남았으면 모더레이터의 착지와 done ok를 거절한다. 이미 닫힌 워커가 남긴 커밋은 막지 않고 이름만 댄다.
import fs from 'node:fs';
import path from 'node:path';
import { branchExists, branchProbe, countAhead, isAncestor } from './git.mjs';
import { wtBranch } from './worktree-names.mjs';
import { workCwd } from './land-plan.mjs';
import { shownName } from './session-label.mjs';
import { sessionMachine } from './remote/machines.mjs';

export const MODERATOR_ROLE = 'moderator'; // 역할 코드(relations.mjs ROLE_CODES)
export const isModeratorInfo = (info) => !!(info && info.moderator && info.worktree);
const pathKey = (p) => (p ? path.resolve(String(p)).split(path.sep).join('/').toLowerCase() : null);

// 브랜치가 있나를 파일로 본다(일 머리는 기다리지 않고 만든다) → true | false | null(모름: 워크트리인 뿌리, reftable, 읽기 실패)
export function branchOnDisk(root, branch) {
  try {
    const dir = path.join(root, '.git');
    if (!fs.statSync(dir).isDirectory() || fs.existsSync(path.join(dir, 'reftable'))) return null;
    if (fs.existsSync(path.join(dir, 'refs', 'heads', ...branch.split('/')))) return true;
    const packed = path.join(dir, 'packed-refs');
    return fs.existsSync(packed) && fs.readFileSync(packed, 'utf8').split(/\r?\n/).some((l) => l.endsWith(' refs/heads/' + branch));
  } catch { return null; }
}

export class Bundles {
  // b: 백엔드(sessions, store). units: WorkUnits(branch.info = 세션마다의 branch 기록, 닫힌 세션도 든다)
  constructor(b, units) { this.b = b; this.units = units; }
  store() { return this.b.store; }
  info(sid) { const br = this.units && this.units.branch; return (br && br.info && br.info.get(sid)) || null; }
  isModerator(sid) { return isModeratorInfo(this.info(sid)); }
  // 모더레이터의 묶음 브랜치 | null
  branchOf(sid) { const i = this.info(sid); return isModeratorInfo(i) ? wtBranch(i.worktree) : null; }
  unitsTo(sid, n) { const st = this.store(); return st && st.unitsTo ? st.unitsTo(sid, n) : []; }
  wsOf(sid) { const s = this.b.sessions.get(sid); if (s) return s.workspaceKey || null; const st = this.store(); const r = st.getSession ? st.getSession(sid) : null; return r ? r.workspaceKey || null : null; }

  // 그 묶음이 이미 끝났나: 모더레이터가 닫혔고 착지했다. 묶음의 커밋은 모두 merge.json 대상에 있으니 남은 워커의 다음 일은 거기로 간다
  //   mod: 그 묶음의 모더레이터 세션(모르면 그 브랜치의 가장 늦은 모더레이터). 착지한 뒤 커밋 없이 done ok로 닫은 일이 더 있어도 끝난 것이다
  ended(branch, ws, mod = null) {
    const br = this.units && this.units.branch; if (!br || !br.info) return false;
    let last = mod && br.info.has(mod) ? { sid: mod, at: 0 } : null;
    if (!last) for (const [sid, i] of br.info) if (isModeratorInfo(i) && wtBranch(i.worktree) === branch && this.wsOf(sid) === ws && (!last || (i.at || 0) > (last.at || 0))) last = { sid, at: i.at };
    if (!last || this.b.sessions.has(last.sid)) return false;
    const us = this.unitsTo(last.sid, 50); const m = (us[0] && us[0].meta) || {};
    return !!(us[0] && us[0].status === 'done' && (m.landed || (!m.landWait && us.some((u) => u.meta && u.meta.landed))));
  }
  // 그 세션의 브랜치가 갈 묶음 브랜치: 마지막 일의 것, 없으면 띄울 때 정한 것 → 이름 | null(merge.json 대상)
  storedOf(sid) { const r = this.storedRef(sid); return r ? r.branch : null; }
  // → { branch, mod(모더레이터 세션 | null) } | null
  storedRef(sid) {
    if (!sid || this.isModerator(sid)) return null;
    const u = this.unitsTo(sid, 1)[0]; const i = this.info(sid);
    const from = u && u.meta && u.meta.landTarget ? u.meta : i && i.landTarget ? i : null;
    return from && !this.ended(from.landTarget, this.wsOf(sid), from.landMod) ? { branch: from.landTarget, mod: from.landMod || null } : null;
  }
  // 어느 모더레이터의 묶음 브랜치인가(닫힌 것도)
  isBundle(branch) { const br = this.units && this.units.branch; if (br && br.info) for (const i of br.info.values()) if (isModeratorInfo(i) && wtBranch(i.worktree) === branch) return true; return false; }
  ownRef(sid) { const branch = this.branchOf(sid); return branch ? { branch, mod: sid } : null; }
  // caller가 t에게 맡기는 새 일의 묶음 { branch, mod } | null. 모더레이터 자신의 일은 늘 merge.json 대상이다
  //   모더레이터가 맡기면 그 묶음, 아니면 t가 이미 든 묶음, 그것도 없으면 맡긴 워커가 든 묶음(워커의 하위도 묶음 밖으로 새지 않는다)
  targetFor(caller, t) {
    if (!t || this.isModerator(t.sessionId)) return null;
    return this.fromCaller(caller, t, true) || this.storedRef(t.sessionId) || this.fromCaller(caller, t, false);
  }
  fromCaller(caller, t, own) {
    if (!caller || caller.sessionId === t.sessionId || !caller.workspaceKey || caller.workspaceKey !== t.workspaceKey) return null;
    return own ? this.ownRef(caller.sessionId) : this.storedRef(caller.sessionId);
  }
  // 되살린 모더레이터처럼 묶음 브랜치가 이미 치워졌나(파일로 본다. 모르면 false)
  goneNow(sid, root) { const branch = this.branchOf(sid); return !!(branch && root && branchOnDisk(root, branch) === false); }
  // 일 머리에 적을 모더레이터의 묶음 브랜치 | null. 갓 띄운 모더레이터는 claude -w가 아직 브랜치를 만들기 전이라, 닫힌 일이 있을 때만 치워진 것으로 본다
  tailBranch(sid, root) { return this.goneNow(sid, root) && this.unitsTo(sid, 50).some((u) => u.status !== 'open') ? null : this.branchOf(sid); }

  // 정한 대상 stored와 merge.json 대상 base → { target, bundle(묶음 브랜치에 착지하나), gone? }
  async resolve(root, stored, base) {
    if (!stored || stored === base) return { target: base, bundle: false };
    if ((await branchExists(root, stored)) === false) return { target: base, bundle: false, gone: stored };
    return { target: stored, bundle: true };
  }
  // 일 머리에 적을 대상(기다리지 않는다)
  resolveNow(root, stored, base) {
    if (!stored || stored === base || (root && branchOnDisk(root, stored) === false)) return { target: base, bundle: false };
    return { target: stored, bundle: true };
  }

  // ---------- 묶음에 남은 것 ----------
  // 그 모더레이터의 묶음에 일을 맡은 세션들 → [{ sid, live, units }](모더레이터를 띄운 뒤의 일만: 같은 이름의 옛 묶음은 빼고 본다. 살아 있는 세션의 열린 일은 언제 것이든 든다)
  members(mod) {
    const branch = this.branchOf(mod.sessionId); if (!branch) return [];
    const ws = mod.workspaceKey || null; const since = (this.info(mod.sessionId) || {}).at || 0;
    const by = new Map();
    const add = (sid, u) => { if (!sid || sid === mod.sessionId || this.isModerator(sid) || this.wsOf(sid) !== ws) return; if (!by.has(sid)) by.set(sid, { sid, live: this.b.sessions.has(sid), units: [] }); if (u) by.get(sid).units.push(u); };
    const st = this.store();
    for (const u of st.unitsLandingIn ? st.unitsLandingIn(branch, 0) : []) if (u.createdAt >= since || (u.status === 'open' && this.b.sessions.has(u.to))) add(u.to, u);
    for (const s of this.b.sessions.values()) if (!by.has(s.sessionId) && this.storedOf(s.sessionId) === branch) add(s.sessionId, null);
    return [...by.values()];
  }
  // 살아 있는 워커가 아직 그 묶음 브랜치로 일하는가(열린 일, 검토를 기다리는 착지) → 이름들. 묶음 워크트리와 브랜치를 지우기 전에 본다
  //   검토를 기다리던 끝이 이미 묶음에 들었으면(뒤 일과 함께 착지했거나 손으로 합침) 세지 않는다
  async usersOf(branch, root) {
    const st = this.store(); if (!branch || !st || !st.unitsLandingIn) return [];
    const k = pathKey(root); const out = new Set();
    for (const u of st.unitsLandingIn(branch, 0)) {
      const s = this.b.sessions.get(u.to); if (!s || this.isModerator(s.sessionId)) continue;
      const w = s.workspaceKey && st.getWorkspace ? st.getWorkspace(s.workspaceKey) : null;
      if (w && w.root && k && pathKey(w.root) !== k) continue; // 같은 이름의 브랜치를 가진 다른 저장소
      if (u.status !== 'open' && !(await this.waits(u, branch, root))) continue;
      out.add(shownName(s) || s.name);
    }
    return [...out];
  }
  // 착지를 기다리는 일인가(그 끝이 이미 묶음 브랜치에 들었으면 아니다. git이 모르면 기다리는 것으로 본다)
  //   같은 워커의 뒤 일이 그 묶음에 착지했으면(기다리던 끝을 고쳐 다시 커밋했다) 그 착지가 앞 일의 것까지 덮는다
  async waits(u, branch, root) { return u.status === 'done' && !!u.meta.landWait && !u.meta.landed && !this.unitsTo(u.to, 50).some((x) => x.createdAt > u.createdAt && x.meta && x.meta.landed && x.meta.landed.target === branch) && !(u.meta.landWait.tip && (await isAncestor(root, u.meta.landWait.tip, 'refs/heads/' + branch).catch(() => null)) === true); }
  // 그 묶음에 든 살아 있는 세션(쉬는 워커도) → 이름들. 사람이 묶음 워크트리를 치울 때 브랜치를 남길지 본다
  inBundle(branch, ws) { return branch ? [...this.b.sessions.values()].filter((s) => (s.workspaceKey || null) === (ws || null) && this.storedOf(s.sessionId) === branch).map((s) => shownName(s) || s.name) : []; }
  // 묶음을 끝낼 수 있나 → { open: [{ name, why, unit?, n? }], left: [{ name, branch, n }] }
  //   open(막는다): 살아 있는 워커의 열린 일(open), 검토를 기다리는 착지(review), 묶음 브랜치에 없는 커밋(commits), git이 답하지 않음(unknown)
  //   left(막지 않고 이름만): 이미 닫힌 워커의 브랜치에 남은 커밋(n이 없으면 git이 답하지 않아 세지 못함)
  //   base: merge.json 대상. 묶음 브랜치가 없어졌으면 이것과 견준다(워커도 거기에 착지한다)
  async hold(mod, root, base = null) {
    const branch = this.branchOf(mod.sessionId); const open = [], left = [];
    if (!branch) return { branch, open, left };
    const mp = await branchProbe(workCwd(mod)).catch(() => null);
    const to = 'refs/heads/' + (base && (await branchExists(root, branch)) === false ? base : branch);
    for (const m of this.members(mod)) {
      const s = this.b.sessions.get(m.sid);
      const name = s ? shownName(s) || s.name : this.units.nameOf(m.sid);
      const i = this.info(m.sid);
      if (!s) {
        const own = (m.units.find((u) => u.meta && u.meta.landWait) || { meta: { landWait: {} } }).meta.landWait.branch || (i && i.worktree ? wtBranch(i.worktree) : null);
        const e = own && own !== branch ? await branchExists(root, own) : false;
        const n = e === false ? 0 : e ? await countAhead(root, to, 'refs/heads/' + own) : null;
        if (n !== 0) left.push({ name, branch: own, n });
        continue;
      }
      const u = m.units.find((x) => x.status === 'open');
      if (u) { open.push({ name, why: 'open', unit: u.id }); continue; }
      let wait = false; for (const x of m.units) if (await this.waits(x, branch, root)) { wait = true; break; }
      if (sessionMachine(s)) { if (wait) open.push({ name, why: 'review' }); continue; }
      const cwd = workCwd(s); const p = cwd ? await branchProbe(cwd, to).catch(() => null) : null;
      if (!p) {
        // 폴더가 없으면 그 브랜치로 본다. 폴더가 있는데 git이 답하지 않으면 모름
        const own = i && i.worktree ? wtBranch(i.worktree) : null;
        const e = own ? await branchExists(root, own) : false;
        const n = e ? await countAhead(root, to, 'refs/heads/' + own) : e === false ? 0 : null;
        if (n == null || (cwd && fs.existsSync(cwd))) open.push({ name, why: 'unknown' }); else if (n > 0) open.push({ name, why: wait ? 'review' : 'commits', n });
        continue;
      }
      if (!p.isWorktree || (mp && (pathKey(p.root) === pathKey(mp.root) || pathKey(p.commonDir) !== pathKey(mp.commonDir))) || p.branch === branch) continue; // 모더레이터와 같은 트리, 다른 저장소
      if (p.ahead == null) open.push({ name, why: 'unknown' });
      else if (p.ahead > 0) open.push({ name, why: wait ? 'review' : 'commits', n: p.ahead });
    }
    return { branch, open, left };
  }
  // done failed의 글에 댈 이름: 아직 열린 일이 있는 살아 있는 워커(git을 부르지 않는다)
  stillOpen(mod) { return this.members(mod).filter((m) => m.live && m.units.some((u) => u.status === 'open')).map((m) => { const s = this.b.sessions.get(m.sid); return shownName(s) || s.name; }); }
}
