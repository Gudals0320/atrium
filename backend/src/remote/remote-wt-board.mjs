// P450: 판(backend·branch·work-units·merger)과 원격 워크트리(remote-wt.mjs)를 잇는 곳. b.remoteWt로 단다.
//   prepare(parent, …)  atrium child --machine <기계> --worktree <이름>: 원격 클론·기준 push·워크트리·신원·데이터 링크 → 원격 폴더와 판 기록(branch info.remoteWt)
//   land(child)         원격 워커의 done ok: 원격 상태를 읽고 브랜치를 fetch해 이 PC 착지 워크트리를 맞춘다(merger.planFor 전에)
//   landingOf(child)    merger.planFor가 보는 착지 { dir, ws, remote } | null(원격 워크트리 하위가 아니거나 아직 착지 전)
//   cleanup(meta)       merger가 합친 것을 판이 확인한 뒤: 원격 워크트리·브랜치·기준 ref와 이 PC 임시 ref를 지운다
//   stageBody(s, body)  원격 세션의 done --record·prompt/child --brief 경로를 ssh로 읽어 판 데이터 폴더에 두고 이 PC 경로로 바꾼다
//   recordPlaces(s)     원격 세션의 기록 받는 곳(주 체크아웃은 그 워크트리의 이 PC 저장소, 아니면 부모의 것)
// 개발자 스위치(remoteMachines)가 꺼져 있으면 prepare·land·stageBody는 거절하고, 원격 세션이 아닌 세션에는 아무것도 하지 않는다
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { prepareRemoteWt, landRemoteWt, removeRemoteWt, remoteWtStatus, readRemoteFile, dropFetchedRef, repoMapOf, slash, gitLocal } from './remote-wt.mjs';
import { remoteDisplay, machineOfPane, machineOfKey } from './machines.mjs';
import { gitProbe, workspaceOf } from '../git.mjs';
import { childWtDir, boardWtRoot } from '../child-worktree.mjs';
import { mainCheckoutOf, secretName, RECORD_FILE_MAX } from '../records.mjs';
import { makeT } from '../texts/index.mjs';
import { TEXTS } from '../texts/remote-wt.mjs';

const tr = makeT(TEXTS, 'remote-wt');
const apiError = (code, message, extra = {}) => Object.assign(new Error(message), { code, ...extra });
const machineOf = (s) => (s ? machineOfPane(s.paneId) || machineOfKey(s.workspaceKey) || s.machine || null : null);
export const STAGE_DIR = 'remote-in';

export class RemoteWorktrees {
  constructor(b, { git = gitLocal, ssh = 'ssh' } = {}) { this.b = b; this.git = git; this.ssh = ssh; }
  get mg() { return this.b.machines || null; }
  on() { return !!(this.mg && this.mg.on_); }
  infoOf(s) { const br = this.b.branch; return s && br && br.info ? br.info.get(s.sessionId) || null : null; }
  recOf(s) { const i = this.infoOf(s); return i && i.remoteWt ? i.remoteWt : null; }
  saveRec(s, rec) { const br = this.b.branch; const i = this.infoOf(s); if (br && i) br.noteChild(s.sessionId, { ...i, remoteWt: rec }); }
  isRemoteWt(s) { return !!(machineOf(s) && this.recOf(s)); }
  _machine(name) {
    const mg = this.mg;
    if (!mg || !mg.on_) throw apiError('unavailable', 'remote machines are off: turn them on in Settings > Developer');
    const m = mg.get(name);
    if (!m) throw apiError('bad_request', `unknown machine: ${name}`);
    const home = mg.homeOf(name);
    if (!home || !(this.b.adapter && this.b.adapter.machineConnected && this.b.adapter.machineConnected(name))) throw apiError('unreachable', `${name} is not connected`);
    return { m, home };
  }

  // 띄우기 전: 원격 워크트리를 판다 → { cwd(원격 posix), rec, lines }
  async prepare(parent, { machine, name, cwd, lang = 'en' }) {
    const { m, home } = this._machine(machine);
    const probe = await gitProbe(cwd);
    if (!probe.isRepo) throw apiError('bad_request', tr(lang, 'needsWt'));
    const root = probe.mainRoot || probe.root || cwd;
    const branch = 'worktree-' + name;
    const has = await this.git(['-C', root, 'rev-parse', '--verify', '--quiet', 'refs/heads/' + branch], { timeout: 10000 });
    if (has.ok && has.out.trim()) throw apiError('name_taken', tr(lang, 'branchTaken', { branch }));
    const map = repoMapOf(this.mg.reposOf ? this.mg.reposOf(machine) : [], root);
    const r = await prepareRemoteWt({ target: m.target, machine, home, session: this.mg.session, map, name, root, cwd, run: this.mg.run, git: this.git, ssh: this.ssh });
    const ws = await workspaceOf(root);
    this.ensureWs(ws, name);
    const rec = { machine, name, root: slash(root), ws: ws.key, places: r.places, base: r.base.sha, baseBranch: r.base.branch, links: r.add.links, at: Date.now() };
    const lines = [tr(lang, 'pushed', { machine, base: r.base.sha.slice(0, 8), branch: r.base.branch, clone: remoteDisplay(machine, r.places.clone, home).replace(/^[^:]+:/, ''), secs: (r.pushMs / 1000).toFixed(1) })];
    const tg = Object.fromEntries(r.places.links.map((l) => [l.path, l.target]));
    for (const l of r.add.links) lines.push(l.ok ? tr(lang, l.dangling ? 'linkDangling' : 'linkOk', { path: l.path, target: tg[l.path] || '?' }) : tr(lang, 'linkSkip', { path: l.path, why: l.why }));
    this.b.log(`remote worktree ${machine}:${r.places.wt} for ${name} base ${r.base.sha.slice(0, 8)} push ${r.pushMs}ms links ${r.add.links.map((l) => l.path + (l.ok ? '' : ':' + l.why)).join(',') || '-'}`);
    return { cwd: r.places.wt, rec, lines, display: remoteDisplay(machine, r.places.wt, home) };
  }
  // merger 판정(merger.planFor wsRoot)과 착지 상자는 이 PC 저장소가 판의 워크스페이스여야 한다. 없으면 연다(부모가 다른 폴더에서 맡긴 때)
  ensureWs(ws, name) {
    try { if (this.b.store.getWorkspace && !this.b.store.getWorkspace(ws.key) && this.b.ensureWorkspace) this.b.ensureWorkspace(ws, `remote worktree ${name}`); } catch (e) { this.b.log(`remote worktree ${name}: workspace ${ws.key} not opened: ${e.message}`); }
  }
  // 띄우기가 실패했으면 판 것만 지운다(원격 워크트리·브랜치·기준 ref)
  async undo(rec) { try { const m = this.mg && this.mg.get(rec.machine); if (m) await removeRemoteWt({ target: m.target, places: rec.places, run: this.mg.run }); } catch (e) { this.b.log(`remote worktree undo ${rec.name}: ${e.message}`); } }

  landingOf(child) {
    const rec = this.recOf(child);
    if (!rec || !rec.landing || !rec.landing.dir) return null;
    return { dir: rec.landing.dir, ws: rec.ws, root: rec.root, remote: this.remoteMeta(child, rec) };
  }
  remoteMeta(child, rec) {
    const home = this.mg ? this.mg.homeOf(rec.machine) : null;
    return { machine: rec.machine, name: rec.name, root: rec.root, places: rec.places, path: remoteDisplay(rec.machine, rec.places.wt, home), dirty: rec.landing ? rec.landing.dirty : null, childName: child ? child.name : null };
  }
  // 원격 워커의 done ok → { ok: true, dirty, tip } | { ok: false, why, note }
  async land(child, lang = 'en') {
    const rec = this.recOf(child);
    if (!rec) return null;
    try {
      const { m } = this._machine(rec.machine);
      const st = await remoteWtStatus({ target: m.target, wt: rec.places.wt, run: this.mg.run });
      const dir = childWtDir(rec.root, rec.name, boardWtRoot(this.b));
      this.ensureWs(await workspaceOf(rec.root), rec.name);
      const landing = await landRemoteWt({ target: m.target, machine: rec.machine, name: rec.name, root: rec.root, places: rec.places, dir, last: rec.landing || null, git: this.git, ssh: this.ssh });
      const next = { ...rec, landing: { dir: landing.dir, tip: landing.tip, dirty: st.dirty || 0, remoteTip: st.tip, at: Date.now() } };
      this.saveRec(child, next);
      try { this.b.store.addEvent(child.sessionId, 'remote_wt_landed', { machine: rec.machine, branch: landing.branch, tip: landing.tip, dir: landing.dir, made: landing.made, dirty: st.dirty }); } catch {}
      this.b.log(`remote worktree ${rec.machine}:${rec.name} landed ${landing.tip.slice(0, 8)} at ${landing.dir}${st.dirty ? ` (remote uncommitted ${st.dirty})` : ''}`);
      if (this.b.worktrees && this.b.worktrees.kick) this.b.worktrees.kick('remote landing');
      return { ok: true, dirty: st.dirty || 0, tip: landing.tip };
    } catch (e) {
      const why = e.code || 'failed';
      try { this.b.store.addEvent(child.sessionId, 'remote_wt_land_failed', { machine: rec.machine, why, message: String(e.message).slice(0, 300) }); } catch {}
      this.b.log(`remote worktree ${rec.machine}:${rec.name} land failed (${why}) ${e.message}`);
      return { ok: false, why, note: tr(lang, 'landFailed', { child: child.name, why, message: String(e.message).slice(0, 300) }) };
    }
  }
  dirtyNote(meta, lang = 'en') { return meta && meta.dirty > 0 ? tr(lang, 'dirtyNote', { child: meta.childName || meta.name, n: meta.dirty, machine: meta.machine, path: meta.path.replace(/^[^:]+:/, '') }) : null; }
  // merger가 합친 것을 판이 확인한 뒤(merger.finishOk). 원격이 닿지 않으면 로그만(사람이 설정에서 다시 이을 때 남는다)
  async cleanup(meta) {
    if (!meta || !meta.places) return null;
    const out = { remote: null, ref: null };
    try { const m = this.mg && this.mg.get(meta.machine); if (m && this.on()) out.remote = await removeRemoteWt({ target: m.target, places: meta.places, run: this.mg.run }); } catch (e) { out.remote = { ok: false, err: e.message }; }
    try { out.ref = await dropFetchedRef({ root: meta.root, machine: meta.machine, name: meta.name, git: this.git }); } catch { out.ref = false; }
    this.b.log(`remote worktree cleanup ${meta.machine}:${meta.places.wt} remote=${out.remote ? out.remote.ok : 'skipped'} ref=${out.ref}`);
    return out;
  }

  // ---------- 원격 파일(기록·지시서) ----------
  stageDir(s) { return path.join(this.b.cfg.dataDir || '.', STAGE_DIR, s.sessionId); }
  async stageBody(s, body, lang = 'en') {
    const rec = Array.isArray(body.records) ? body.records : body.records != null ? [body.records] : [];
    const want = [...rec.map((p) => ['records', p]), ...(body.brief != null ? [['brief', body.brief]] : [])];
    if (!want.length) return body;
    const machine = machineOf(s);
    const { m } = this._machine(machine);
    const cwd = (s.rt && s.rt.cwd && String(s.rt.cwd).startsWith('/') ? s.rt.cwd : null) || s.cwd;
    const dir = path.join(this.stageDir(s), crypto.randomBytes(4).toString('hex'));
    fs.mkdirSync(dir, { recursive: true });
    const out = { ...body, ...(rec.length ? { records: [] } : {}) };
    let i = 0;
    for (const [k, p] of want) {
      const file = String(p);
      const base = file.split('/').pop() || 'file';
      if (!file.startsWith('/')) throw apiError('bad_request', tr(lang, 'readRefused', { file, why: 'missing' }));
      if (secretName(base) || /[\\:]/.test(base)) throw apiError('bad_request', tr(lang, 'readRefused', { file, why: 'secret' }));
      let got;
      try { got = await readRemoteFile({ target: m.target, cwd, file, max: RECORD_FILE_MAX, run: this.mg.run }); }
      catch (e) { throw apiError(e.code === 'bad_request' ? 'bad_request' : 'unreachable', tr(lang, 'readRefused', { file, why: e.why || 'failed' })); }
      const realBase = got.real.split('/').pop() || base;
      if (secretName(realBase) || got.real.split('/').some((x) => x === '.git' || x === '.ssh')) throw apiError('bad_request', tr(lang, 'readRefused', { file, why: 'secret' }));
      const sub = path.join(dir, String(i++)); // 같은 이름 파일도 따로
      fs.mkdirSync(sub, { recursive: true });
      const local = path.join(sub, base.replace(/[<>:"|?*\\]/g, '_'));
      fs.writeFileSync(local, got.data);
      if (k === 'records') out.records.push(local); else out.brief = local;
    }
    this.b.log(`remote files from ${s.name} on ${machine}: ${want.length} staged in ${slash(dir)}`);
    return out;
  }
  // 원격 세션의 기록 받는 곳 → { roots, main }
  recordPlaces(s, placesOf) {
    const rec = this.recOf(s);
    let main = rec ? mainCheckoutOf(rec.root) : null;
    if (!main) { const p = s.parentSessionId ? this.b.sessions.get(s.parentSessionId) : null; main = p && placesOf ? placesOf(p).main : null; }
    return { roots: [this.stageDir(s)], main };
  }
}
