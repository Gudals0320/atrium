// 바깥 입구 기록(설정 › 연결 › 바깥 입구). 입구마다 이름, 켬, 범위(워크스페이스·동사 묶음), 받는 세션의 머리 붙이기, 토큰 해시를 판 DB meta에 둔다.
// 토큰은 만들 때·새로 받을 때 한 번만 돌려주고 판에는 sha256 해시만 남긴다. 고르면 <데이터 폴더>/entries/<이름>.token에도 쓴다(바깥 프로그램이 경로만 쥐게).
// 입구별 최근 동사·오류 기록(log)은 메모리 고리에 두고 잠깐 뒤 meta에 쓴다(창이 보인다). 보내기 상한(분당)도 여기서 센다.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { GROUPS, LIMITS, entryError } from './entry-contract.mjs';

export const ENTRIES_META = 'entries';
export const ENTRY_LOG_META = 'entryLog';
export const ENTRY_VIA_META = 'entryVia'; // sessionId → { id: 입구 ID, at }: 바깥 입구가 마지막으로 글을 넣은 세션(카드 표식, 자동 카드 빼기)
export const VIA_KEEP = 2000;
export const LOG_KEEP = 50;
export const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/;
export const TOKEN_PREFIX = 'ate_';
const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const newToken = () => TOKEN_PREFIX + crypto.randomBytes(32).toString('base64url');
export const tokenHash = sha256;

// 범위 다듬기: workspaces는 'all' 또는 워크스페이스 키 목록, verbs는 묶음 이름 목록(빈 목록이면 hello만)
export function normScope(sc = {}, { known = null } = {}) {
  const w = sc.workspaces;
  let workspaces;
  if (w === 'all' || w == null) workspaces = 'all';
  else if (Array.isArray(w)) workspaces = [...new Set(w.map((x) => String(x || '').trim()).filter(Boolean))];
  else throw entryError('bad_request', 'scope.workspaces must be "all" or a list of workspace keys');
  if (Array.isArray(workspaces) && known) { const bad = workspaces.filter((k) => !known(k)); if (bad.length) throw entryError('bad_request', `unknown workspace: ${bad.join(', ')}`); }
  const v = sc.verbs == null ? ['read'] : sc.verbs;
  if (!Array.isArray(v)) throw entryError('bad_request', 'scope.verbs must be a list');
  const bad = v.filter((g) => !GROUPS.includes(g));
  if (bad.length) throw entryError('bad_request', `unknown verb group: ${bad.join(', ')} (use ${GROUPS.join(', ')})`);
  return { workspaces, verbs: GROUPS.filter((g) => v.includes(g)) };
}

// 창에 보일 꼴(토큰·해시 없음)
export const entryView = (e, extra = {}) => ({ id: e.id, name: e.name, enabled: !!e.enabled, scope: { workspaces: e.scope.workspaces === 'all' ? 'all' : [...e.scope.workspaces], verbs: [...e.scope.verbs] }, header: !!e.header, tokenFile: !!e.tokenFile, createdAt: e.createdAt, tokenAt: e.tokenAt, ...extra });

// store: { getMeta, setMeta }. dataDir: 토큰 파일 자리. onChange(kind, entry): 끄기·지우기·새 토큰이면 서버가 열린 연결을 끊는다
export class Entries {
  constructor({ store, dataDir, onChange = () => {}, now = () => Date.now(), log = () => {} }) {
    this.store = store; this.dataDir = dataDir; this.onChange = onChange; this.now = now; this.log = log;
    this.list = (store.getMeta(ENTRIES_META) || []).filter((e) => e && e.id && e.name && e.tokenHash).map((e) => ({ ...e, scope: safeScope(e.scope) }));
    const saved = store.getMeta(ENTRY_LOG_META) || {};
    this.logs = new Map(this.list.map((e) => [e.id, Array.isArray(saved[e.id]) ? saved[e.id].slice(-LOG_KEEP) : []]));
    this.sends = new Map(); // id → [보낸 시각…] 지난 1분
    const via = store.getMeta(ENTRY_VIA_META);
    this.via = new Map(via && typeof via === 'object' ? Object.entries(via).filter(([, v]) => v && v.id) : []); // 판 DB meta에 남겨 백엔드를 다시 켜도 잇는다
    this.logTimer = null;
  }
  save() { this.store.setMeta(ENTRIES_META, this.list); }
  dir() { return path.join(this.dataDir, 'entries'); }
  tokenFileOf(name) { return path.join(this.dir(), `${name}.token`); }
  get(ref) {
    const r = String(ref || '');
    return this.list.find((e) => e.id === r) || this.list.find((e) => e.name === r) || null;
  }
  need(ref) { const e = this.get(ref); if (!e) throw entryError('not_found', `no entry: ${ref}`); return e; }
  // 토큰으로 찾기(해시 비교). 꺼진 입구도 돌려준다(까닭을 disabled로 알리려고)
  byToken(token) {
    if (typeof token !== 'string' || !token.startsWith(TOKEN_PREFIX) || token.length > 200) return null;
    const h = sha256(token);
    const hb = Buffer.from(h);
    return this.list.find((e) => { const b = Buffer.from(e.tokenHash); return b.length === hb.length && crypto.timingSafeEqual(b, hb); }) || null;
  }
  views(extra = () => ({})) { return this.list.map((e) => entryView(e, { log: (this.logs.get(e.id) || []).slice(-LOG_KEEP), ...extra(e) })); }

  create({ name, scope, header = true, tokenFile = false } = {}, opts = {}) {
    const n = String(name || '').trim();
    if (!NAME_RE.test(n)) throw entryError('bad_request', 'name: letters, digits, dot, dash or underscore, up to 40 (starts with a letter or digit)');
    if (this.list.some((e) => e.name.toLowerCase() === n.toLowerCase())) throw entryError('bad_request', `an entry named ${n} already exists`);
    const token = newToken();
    const e = { id: 'en' + crypto.randomBytes(5).toString('hex'), name: n, enabled: true, scope: normScope(scope || {}, opts), header: header !== false, tokenFile: !!tokenFile, tokenHash: sha256(token), createdAt: this.now(), tokenAt: this.now() };
    this.list.push(e); this.logs.set(e.id, []);
    this.save();
    if (e.tokenFile) this.writeTokenFile(e, token);
    this.note(e, 'admin', 'created');
    this.onChange('created', e);
    return { entry: entryView(e), token, ...(e.tokenFile ? { tokenPath: this.tokenFileOf(e.name) } : {}) };
  }
  update(ref, p = {}, opts = {}) {
    const e = this.need(ref);
    const was = { enabled: e.enabled, scope: JSON.stringify(e.scope), header: e.header };
    if (p.enabled != null) e.enabled = !!p.enabled;
    if (p.scope != null) e.scope = normScope(p.scope, opts);
    if (p.header != null) e.header = !!p.header;
    if (p.tokenFile != null && !!p.tokenFile !== !!e.tokenFile) { e.tokenFile = !!p.tokenFile; if (!e.tokenFile) this.removeTokenFile(e); }
    this.save();
    const off = was.enabled && !e.enabled;
    const narrowed = was.scope !== JSON.stringify(e.scope) || was.header !== e.header;
    this.note(e, 'admin', off ? 'disabled' : !was.enabled && e.enabled ? 'enabled' : 'updated');
    this.onChange(off ? 'disabled' : narrowed ? 'scope' : 'updated', e);
    return { entry: entryView(e), ...(p.tokenFile && !was.tokenFile ? { note: 'token file is written on the next new token' } : {}) };
  }
  rotate(ref) {
    const e = this.need(ref);
    const token = newToken();
    e.tokenHash = sha256(token); e.tokenAt = this.now();
    this.save();
    if (e.tokenFile) this.writeTokenFile(e, token);
    this.note(e, 'admin', 'new token');
    this.onChange('rotated', e);
    return { entry: entryView(e), token, ...(e.tokenFile ? { tokenPath: this.tokenFileOf(e.name) } : {}) };
  }
  remove(ref) {
    const e = this.need(ref);
    this.list = this.list.filter((x) => x !== e);
    this.logs.delete(e.id); this.sends.delete(e.id);
    let dropped = false; for (const [sid, v] of this.via) if (v.id === e.id) { this.via.delete(sid); dropped = true; } // 입구를 지우면 그 세션들은 다시 자동 카드 대상이다
    this.save(); this.saveLogs(); if (dropped) this.saveVia();
    this.removeTokenFile(e);
    this.onChange('deleted', e);
    return { deleted: e.name };
  }
  writeTokenFile(e, token) {
    try { fs.mkdirSync(this.dir(), { recursive: true }); fs.writeFileSync(this.tokenFileOf(e.name), token + '\n', { mode: 0o600 }); }
    catch (err) { this.log(`entry ${e.name}: token file not written (${err.code || 'error'})`); throw entryError('internal', 'token file could not be written'); }
  }
  removeTokenFile(e) { try { fs.rmSync(this.tokenFileOf(e.name), { force: true }); } catch {} }

  // 보내기 상한: 지난 1분에 sendPerMin개를 넘으면 rate_limited. 통과하면 센다
  takeSend(e, limit = LIMITS.sendPerMin) {
    const t = this.now();
    const xs = (this.sends.get(e.id) || []).filter((x) => t - x < 60_000);
    if (xs.length >= limit) { this.sends.set(e.id, xs); const retry = Math.max(1, Math.ceil((60_000 - (t - xs[0])) / 1000)); throw entryError('rate_limited', `at most ${limit} sends per minute; retry in ${retry}s`, { retryAfterSec: retry }); }
    xs.push(t); this.sends.set(e.id, xs);
  }
  // 최근 동사·오류 한 줄. what: 동사 이름 또는 admin·connect. err: 오류 낱말 또는 null
  note(e, what, detail = null, err = null) {
    if (!e) return;
    const xs = this.logs.get(e.id) || [];
    xs.push({ at: this.now(), what: String(what), ...(detail ? { detail: String(detail).slice(0, 120) } : {}), ...(err ? { error: String(err) } : {}) });
    if (xs.length > LOG_KEEP) xs.splice(0, xs.length - LOG_KEEP);
    this.logs.set(e.id, xs);
    e.lastUsedAt = what === 'admin' ? e.lastUsedAt : this.now();
    if (!this.logTimer) { this.logTimer = setTimeout(() => { this.logTimer = null; this.saveLogs(); }, 2000); if (this.logTimer.unref) this.logTimer.unref(); }
  }
  // 입구가 이 세션에 글을 넣었다(session.send). 끄기만 한 입구는 그대로 남긴다
  markVia(sessionId, e) {
    if (!sessionId || !e) return;
    this.via.delete(sessionId); this.via.set(sessionId, { id: e.id, at: this.now() }); // 넣은 순서 = 오래된 순
    if (this.via.size > VIA_KEEP) for (const k of this.via.keys()) { if (this.via.size <= VIA_KEEP) break; this.via.delete(k); }
    this.saveVia();
  }
  // 이 세션에 마지막으로 글을 넣은, 아직 있는 입구 → { id, name, at } | null(입구를 지웠으면 null)
  viaOf(sessionId) {
    const v = this.via.get(sessionId);
    if (!v) return null;
    const e = this.list.find((x) => x.id === v.id);
    return e ? { id: e.id, name: e.name, at: v.at } : null;
  }
  saveVia() { try { this.store.setMeta(ENTRY_VIA_META, Object.fromEntries(this.via)); } catch {} }
  saveLogs() { try { this.store.setMeta(ENTRY_LOG_META, Object.fromEntries([...this.logs].map(([k, v]) => [k, v.slice(-LOG_KEEP)]))); } catch {} }
  stop() { if (this.logTimer) { clearTimeout(this.logTimer); this.logTimer = null; this.saveLogs(); } }
}
function safeScope(sc) { try { return normScope(sc || {}); } catch { return { workspaces: [], verbs: [] }; } }

// 떠 있음 파일: <데이터 폴더>/entry.json { port, ready, version, pid }(토큰 없음). 백엔드가 꺼지면 ready: false
export function writeEntryFile(dataDir, o) {
  try { fs.writeFileSync(path.join(dataDir, 'entry.json'), JSON.stringify(o, null, 2)); return true; } catch { return false; }
}
