// 바깥 입구 서버(WebSocket /entry). 이 PC의 프로세스만(isLocalProcess: 루프백, Host 127.0.0.1·localhost, Origin·전달 머리글 없음),
// Authorization: Bearer <입구 토큰>으로만 연다. 판 API 토큰·세션 토큰·원격 웹 쿠키로는 열리지 않고, 입구 토큰은 /api·/branch/*를 열지 못한다(그쪽은 토큰을 이 길로 보지 않는다).
// 요청 {id, verb, params} → {id, result} | {id, error: {code, message}}. 이벤트는 {event, seq, data}. 첫 요청은 entry.hello여야 한다.
// 세션을 읽고 쓰는 일은 host(entry-host.mjs, 판 백엔드에 붙는 얇은 겹)에게 맡긴다. 시험은 가짜 host로 돈다.
import crypto from 'node:crypto';
import { WebSocketServer } from 'ws';
import { isLocalProcess } from './local-req.mjs';
import { ENTRY_VERSION, ENTRY_PATH, VERBS, EVENTS, LIMITS, verbsOf, entryError, entryState, waitingFor, sessionRow, helloOf, DELIVERY_STATUSES } from './entry-contract.mjs';

// 판 안 오류 중 그대로 내보내는 낱말. 나머지는 internal
const PASS_CODES = new Set(['bad_request', 'not_found', 'not_agent', 'answer_in_terminal', 'busy', 'needs_confirm']);
export const CLOSE = { revoked: 4401, disabled: 4403, shutdown: 1001 };

export const isEntryPath = (url) => { try { return new URL(url || '/', 'http://127.0.0.1').pathname === ENTRY_PATH; } catch { return false; } };

// 입구 범위 안의 세션인가: 고른 워크스페이스의 세션과 그 하위(일 부모를 따라 올라가 고른 워크스페이스를 만나면). host.parentId(id), host.workspaceOf(id)
export function inScope(entry, sessionId, host) {
  if (!entry || !sessionId) return false;
  if (entry.scope.workspaces === 'all') return true;
  const keys = new Set(entry.scope.workspaces);
  const seen = new Set();
  let id = sessionId;
  while (id && !seen.has(id) && seen.size < 64) {
    seen.add(id);
    if (keys.has(host.workspaceOf(id))) return true;
    id = host.parentId(id);
  }
  return false;
}

// 기록 줄 나누기: afterSeq 뒤 줄을 limit개까지(같은 줄의 조각은 자르지 않는다). 도구 입력·결과는 길이 상한
export function pageMessages(read, { afterSeq = -1, limit = 200 } = {}) {
  const n = Math.max(1, Math.min(Number.isInteger(limit) ? limit : 200, LIMITS.messagesMax));
  const msgs = (read.messages || []).filter((m) => m.seq > afterSeq);
  const out = [];
  let lastSeq = read.lastSeq ?? -1, more = false;
  for (const m of msgs) {
    if (out.length >= n && m.seq !== out[out.length - 1].seq) { more = true; lastSeq = out[out.length - 1].seq; break; }
    out.push(msgRow(m));
  }
  return { exists: read.exists !== false, messages: out, lastSeq, more };
}
const cut = (s, n) => { const t = String(s ?? ''); return t.length > n ? { text: t.slice(0, n), clipped: true } : { text: t }; };
function msgRow(m) {
  if (m.role === 'tool_use') { let raw; try { raw = JSON.stringify(m.input ?? null); } catch { raw = ''; } return { seq: m.seq, at: m.at ?? null, role: 'tool_use', tool: m.tool || null, toolUseId: m.toolUseId || null, ...cut(raw, LIMITS.toolTextMax) }; }
  if (m.role === 'tool_result') return { seq: m.seq, at: m.at ?? null, role: 'tool_result', toolUseId: m.toolUseId || null, isError: !!m.isError, ...cut(m.text, LIMITS.toolTextMax) };
  return { seq: m.seq, at: m.at ?? null, role: m.role === 'assistant' ? 'assistant' : 'user', ...cut(m.text, LIMITS.textMax) };
}

// 이 턴에 들어간 전달인가: 넣은 때(확인, 없으면 보낸 때)가 턴 시작 2초 전 뒤이고 턴 끝 전이다(thread.mjs turnAnswers와 같은 셈 + 스티어링으로 턴 중간에 든 것)
export function rodeTurn(d, turn) {
  const from = d.confirmedAt || d.sentAt;
  if (!from || !turn || !turn.endedAt) return false;
  if (from > turn.endedAt) return false;
  return !turn.startedAt || from >= turn.startedAt - 2000;
}

export class EntryServer {
  // entries: Entries(entries.mjs). host: entry-host.mjs. port: 판 포트(Host 머리글 확인)
  constructor({ entries, host, port, log = () => {}, ready = null, now = () => Date.now() }) {
    this.entries = entries; this.host = host; this.port = port; this.log = log; this.ready = ready; this.now = now;
    this.wss = new WebSocketServer({ noServer: true, maxPayload: 1024 * 1024 });
    this.conns = new Set();
    this.boot = crypto.randomBytes(6).toString('hex'); // since는 같은 boot 안에서만 뜻이 있다
    this.seq = 0; this.ring = [];
    this.track = new Map(); // sessionId → { state, wait, turnKey, msgSize }
    this.sent = new Map(); // deliveryId → { entryId, ref, sessionId, status, sentAt, confirmedAt, rode }
    this.msgTimers = new Map();
    this.via = new Map(); // sessionId → { name, at }: 마지막으로 글을 넣은 입구(판 카드 표식)
    this.wss.on('connection', (ws, req, entry) => this.open(ws, entry));
  }

  // ---------- 연결 ----------
  handleUpgrade(req, socket, head) {
    const refuse = (status, code) => {
      try { socket.write(`HTTP/1.1 ${status} ${status === 401 ? 'Unauthorized' : 'Forbidden'}\r\nContent-Type: application/json\r\nX-Atrium-Entry-Error: ${code}\r\nConnection: close\r\n\r\n${JSON.stringify({ error: code })}`); } catch {}
      socket.destroy();
      this.log(`entry connect refused: ${code}`);
    };
    if (!isLocalProcess(req, this.port)) return refuse(403, 'not_local');
    const m = /^Bearer\s+(\S+)\s*$/i.exec(String(req.headers.authorization || ''));
    if (!m) return refuse(401, 'no_token');
    const e = this.entries.byToken(m[1]);
    if (!e) return refuse(401, 'bad_token');
    if (!e.enabled) { this.entries.note(e, 'connect', null, 'disabled'); return refuse(403, 'disabled'); }
    this.wss.handleUpgrade(req, socket, head, (ws) => this.wss.emit('connection', ws, req, e));
  }
  open(ws, e) {
    const c = { ws, entryId: e.id, hello: false, sub: null, at: this.now() };
    this.conns.add(c);
    this.entries.note(e, 'connect');
    ws.on('message', (raw, bin) => { if (!bin) this.onMessage(c, raw).catch((err) => this.log(`entry message failed: ${err.stack}`)); });
    ws.on('close', () => this.conns.delete(c));
    ws.on('error', () => {});
  }
  send(c, o) { if (c.ws.readyState === c.ws.OPEN) c.ws.send(JSON.stringify(o)); }
  entryOf(c) { const e = this.entries.get(c.entryId); return e && e.enabled ? e : null; }
  viaOf(sessionId) { return this.via.get(sessionId) || null; }
  connected(entryId) { let n = 0; for (const c of this.conns) if (c.entryId === entryId) n++; return n; }
  // 입구를 끄거나 지우거나 새 토큰을 받으면 그 입구의 열린 연결을 곧바로 닫는다
  onEntryChange(kind, e) {
    const code = kind === 'disabled' ? CLOSE.disabled : kind === 'deleted' || kind === 'rotated' ? CLOSE.revoked : null;
    if (!code) return 0;
    let n = 0;
    for (const c of [...this.conns]) if (c.entryId === e.id) { try { c.ws.close(code, kind); n++; } catch {} this.conns.delete(c); }
    if (kind === 'deleted') for (const [id, d] of this.sent) if (d.entryId === e.id) this.sent.delete(id);
    return n;
  }
  close() { for (const c of this.conns) { try { c.ws.close(CLOSE.shutdown, 'board stopping'); } catch {} } this.conns.clear(); this.wss.close(); for (const t of this.msgTimers.values()) clearTimeout(t); this.msgTimers.clear(); }

  async onMessage(c, raw) {
    let msg;
    try { msg = JSON.parse(String(raw)); } catch { return this.send(c, { id: null, error: { code: 'bad_request', message: 'invalid JSON' } }); }
    const id = msg && msg.id != null ? msg.id : null;
    const verb = msg && msg.verb;
    if (this.ready) await this.ready;
    const e = this.entryOf(c);
    if (!e) { try { c.ws.close(CLOSE.disabled, 'entry disabled'); } catch {} return; }
    let after = null;
    try {
      if (typeof verb !== 'string' || !msg || typeof msg !== 'object') throw entryError('bad_request', 'request needs {id, verb, params}');
      if (!VERBS.includes(verb)) throw entryError('unknown_verb', verb);
      if (!c.hello && verb !== 'entry.hello') throw entryError('hello_required', 'send entry.hello first');
      if (!verbsOf(e.scope.verbs).includes(verb)) throw entryError('verb_not_allowed', `this entry may not use ${verb}`);
      const p = msg.params && typeof msg.params === 'object' && !Array.isArray(msg.params) ? msg.params : {};
      const out = await this.verb(c, e, verb, p);
      after = out && out.after;
      this.send(c, { id, result: out && out.after ? out.result : out });
      this.entries.note(e, verb, detailOf(verb, p));
    } catch (err) {
      const code = err.entry ? err.code : PASS_CODES.has(err.code) ? err.code : 'internal';
      if (code === 'internal') this.log(`entry ${verb} failed: ${err.stack || err.message}`);
      const error = { code, message: code === 'internal' ? 'internal error' : String(err.message || code), ...(err.retryAfterSec ? { retryAfterSec: err.retryAfterSec } : {}), ...(err.want != null ? { want: err.want, version: ENTRY_VERSION } : {}) };
      this.send(c, { id, error });
      this.entries.note(e, typeof verb === 'string' ? verb : '?', null, code);
    }
    if (after) after();
  }

  // ---------- 동사 ----------
  session(e, ref) {
    if (ref == null || ref === '') throw entryError('bad_request', 'session required');
    const s = this.host.find(String(ref));
    if (!s || !inScope(e, s.sessionId, this.host)) throw (s ? entryError('out_of_scope', `session ${ref} is outside this entry's scope`) : entryError('not_found', `no session: ${ref}`));
    return s;
  }
  row(s, idx) { return sessionRow(this.host.summary(s), this.host.rowCtx(idx)); }
  own(e, deliveryId) {
    const id = String(deliveryId || '');
    if (!id) throw entryError('bad_request', 'deliveryId required');
    const d = this.sent.get(id) || this.host.storedDelivery(id);
    if (!d || d.entryId !== e.id) throw entryError('not_found', `no delivery of this entry: ${id}`);
    return { id, d };
  }

  async verb(c, e, verb, p) {
    const H = this.host;
    switch (verb) {
      case 'entry.hello': {
        if (p.want != null && Number(p.want) !== ENTRY_VERSION) throw entryError('version_mismatch', `this board speaks entry contract ${ENTRY_VERSION}`, { want: p.want });
        c.hello = true;
        return helloOf(e, { boot: this.boot, seq: this.seq });
      }
      case 'sessions.list': {
        const idx = H.index();
        let list = H.all().filter((s) => inScope(e, s.sessionId, H));
        if (p.workspace != null) { const k = H.workspaceKey(String(p.workspace)); if (!k) throw entryError('not_found', `no workspace: ${p.workspace}`); list = list.filter((s) => H.workspaceOf(s.sessionId) === k); }
        return { sessions: list.map((s) => this.row(s, idx)) };
      }
      case 'session.get': {
        const s = this.session(e, p.session ?? p.sessionId);
        const a = H.lastAnswer(s);
        return { ...this.row(s, H.index()), lastAnswer: a.text, answerSource: a.source, lastPrompt: H.lastPrompt(s), error: H.errorOf(s) };
      }
      case 'session.messages': {
        const s = this.session(e, p.session ?? p.sessionId);
        const afterSeq = p.afterSeq == null ? -1 : Number(p.afterSeq);
        if (!Number.isInteger(afterSeq)) throw entryError('bad_request', 'afterSeq must be an integer');
        return { sessionId: s.sessionId, name: H.nameOf(s), ...pageMessages(H.messages(s), { afterSeq, limit: p.limit == null ? 200 : Number(p.limit) }) };
      }
      case 'events.subscribe': return this.subscribe(c, e, p);
      case 'session.send': {
        const s = this.session(e, p.session ?? p.sessionId);
        const text = typeof p.text === 'string' ? p.text : '';
        if (!text.trim()) throw entryError('bad_request', 'text required');
        if (text.length > LIMITS.textMax) throw entryError('bad_request', `text longer than ${LIMITS.textMax}`);
        const mode = p.mode == null ? 'queue' : String(p.mode);
        if (mode !== 'queue' && mode !== 'steer') throw entryError('bad_request', 'mode must be queue or steer');
        const ref = p.ref == null ? null : String(p.ref);
        if (ref && ref.length > LIMITS.refMax) throw entryError('bad_request', `ref longer than ${LIMITS.refMax}`);
        if (!H.isAgent(s)) throw entryError('not_agent', `${H.nameOf(s)} is a plain shell; entries send only to agents`);
        this.entries.takeSend(e);
        const body = e.header ? `[${e.name}] ${text}` : text;
        const d = H.send(s, body, { steer: mode === 'steer', via: e.name, entryId: e.id, ref, shown: text });
        this.sent.set(d.deliveryId, { entryId: e.id, ref, sessionId: s.sessionId, status: d.status, sentAt: null, confirmedAt: null, rode: false });
        this.via.set(s.sessionId, { name: e.name, at: this.now() });
        return { deliveryId: d.deliveryId, ref, sessionId: s.sessionId, name: H.nameOf(s), status: d.status, mode, ...(d.steer ? { steer: d.steer } : {}) };
      }
      case 'delivery.get': {
        const { id, d } = this.own(e, p.deliveryId);
        const v = H.deliveryView(id);
        return { deliveryId: id, ref: d.ref ?? null, sessionId: d.sessionId, name: v ? v.name : null, status: v ? v.status : d.status, reason: v ? v.reason : null, createdAt: v ? v.createdAt : null, sentAt: v ? v.sentAt : d.sentAt ?? null, confirmedAt: v ? v.confirmedAt : d.confirmedAt ?? null };
      }
      case 'delivery.cancel': {
        const { id } = this.own(e, p.deliveryId);
        const r = await H.cancel(id);
        if (!r || !r.cancelled) throw entryError('not_cancellable', `delivery ${id} is ${(r && r.status) || 'gone'}`);
        return { deliveryId: id, cancelled: true };
      }
      case 'session.answer': {
        const s = this.session(e, p.session ?? p.sessionId);
        return H.answer(s, { toolUseId: p.toolUseId ?? null, choice: p.choice, picks: p.picks, text: p.text }, e);
      }
      case 'session.wake': {
        const s = this.session(e, p.session ?? p.sessionId);
        return { sessionId: s.sessionId, name: H.nameOf(s), ...(await H.wake(s)) };
      }
    }
    throw entryError('unknown_verb', verb);
  }

  subscribe(c, e, p) {
    let sessions = null;
    if (p.sessions != null) {
      if (!Array.isArray(p.sessions)) throw entryError('bad_request', 'sessions must be a list');
      sessions = new Set(p.sessions.map((r) => this.session(e, r).sessionId));
    }
    let kinds = null;
    if (p.kinds != null) {
      if (!Array.isArray(p.kinds) || p.kinds.some((k) => !EVENTS.includes(k))) throw entryError('bad_request', `kinds: ${EVENTS.join(', ')}`);
      kinds = new Set(p.kinds);
    }
    c.sub = { sessions, kinds };
    let replay = [], gap = false;
    if (p.since != null) {
      const since = Number(p.since);
      if (!Number.isInteger(since) || since < 0) throw entryError('bad_request', 'since must be a non-negative integer');
      if (p.boot != null && String(p.boot) !== this.boot) gap = true; // 백엔드가 다시 켜져 고리가 비었다
      else {
        const oldest = this.ring.length ? this.ring[0].seq : this.seq + 1;
        if (since < oldest - 1) gap = true;
        replay = this.ring.filter((r) => r.seq > since);
      }
    }
    const replayed = replay.filter((r) => this.visible(c, e, r)).length;
    return { result: { subscribed: true, boot: this.boot, seq: this.seq, replayed, gap }, after: () => { for (const r of replay) this.deliver(c, r); } };
  }

  // ---------- 이벤트 ----------
  visible(c, e, r) {
    if (!c.sub) return false;
    if (r.entryId && r.entryId !== e.id) return false;
    if (c.sub.kinds && !c.sub.kinds.has(r.kind)) return false;
    if (r.sessionId) { if (c.sub.sessions && !c.sub.sessions.has(r.sessionId)) return false; if (!inScope(e, r.sessionId, this.host)) return false; }
    return true;
  }
  deliver(c, r) {
    const e = this.entryOf(c);
    if (!e || !this.visible(c, e, r)) return;
    const data = r.kind === 'entry.turn' ? { ...r.data, refs: (r.rides[e.id] || []).map((x) => x.ref).filter((x) => x != null), deliveries: r.rides[e.id] || [] } : r.data;
    this.send(c, { event: r.kind, seq: r.seq, data });
  }
  emit(kind, data, { sessionId = null, entryId = null, rides = null } = {}) {
    const r = { seq: ++this.seq, kind, data, sessionId, entryId, rides: rides || {}, at: this.now() };
    this.ring.push(r);
    if (this.ring.length > LIMITS.ring) this.ring.splice(0, this.ring.length - LIMITS.ring);
    for (const c of this.conns) this.deliver(c, r);
    return r;
  }
  wantsMessages(sessionId) {
    for (const c of this.conns) { const e = this.entryOf(c); if (e && c.sub && (!c.sub.kinds || c.sub.kinds.has('entry.message')) && (!c.sub.sessions || c.sub.sessions.has(sessionId)) && inScope(e, sessionId, this.host)) return true; }
    return false;
  }

  // 판이 세션을 다시 알릴 때마다(백엔드 bus 'session'). 상태가 바뀌면 entry.session, 턴이 끝나면 entry.turn 한 번, 기록이 늘면 entry.message
  onSession(s, sum) {
    const id = sum.sessionId;
    const state = entryState(sum.state);
    const wf = waitingFor(sum);
    const wait = wf ? `${wf.kind}:${wf.toolUseId || wf.since || ''}` : '';
    const turnKey = (sum.turn && sum.turn.endedAt) || sum.lastAnswerAt || null;
    const t = this.track.get(id);
    if (!t) { this.track.set(id, { state, wait, turnKey }); return; } // 처음 본 세션은 기준만 잡는다(켜질 때 쏟아내지 않는다)
    if (state !== t.state || wait !== t.wait) {
      this.emit('entry.session', { sessionId: id, name: sum.name, state, prev: t.state, waitingFor: wf, at: this.now() }, { sessionId: id });
      t.state = state; t.wait = wait;
    }
    if (turnKey && turnKey !== t.turnKey && state !== 'working' && state !== 'starting') {
      t.turnKey = turnKey;
      const turn = { startedAt: (sum.turn && sum.turn.startedAt) || null, endedAt: (sum.turn && sum.turn.endedAt) || sum.lastAnswerAt || null };
      const rides = {};
      for (const [did, d] of this.sent) {
        if (d.sessionId !== id || d.rode || !rodeTurn(d, turn)) continue;
        d.rode = true;
        (rides[d.entryId] ||= []).push({ deliveryId: did, ref: d.ref ?? null });
      }
      const a = this.host.lastAnswer(s);
      this.emit('entry.turn', { sessionId: id, name: sum.name, turn, state, answer: a.text, answerSource: a.source, ...(state === 'error' ? { error: this.host.errorOf(s) } : {}), at: this.now() }, { sessionId: id, rides });
    }
    if (this.conns.size && this.wantsMessages(id)) this.checkMessages(s, id, sum.name);
  }
  // 기록 파일이 커졌으면 entry.message(잠깐 모아서 한 번)
  checkMessages(s, id, name) {
    if (this.msgTimers.has(id)) return;
    const tm = setTimeout(() => {
      this.msgTimers.delete(id);
      const t = this.track.get(id);
      const size = this.host.messagesSize(s);
      if (!t || size == null) return;
      if (t.msgSize != null && size > t.msgSize) this.emit('entry.message', { sessionId: id, name, at: this.now() }, { sessionId: id });
      t.msgSize = size;
    }, 300);
    if (tm.unref) tm.unref();
    this.msgTimers.set(id, tm);
  }
  // 판 전달 대기열의 상태 바뀜. 입구가 보낸 것만 entry.delivery(그 입구에게만)
  onDelivery(d) {
    const x = this.sent.get(d.deliveryId);
    if (!x) return;
    if (x.status === d.status && !d.reason) return;
    x.status = d.status; x.sentAt = d.sentAt || x.sentAt; x.confirmedAt = d.confirmedAt || x.confirmedAt;
    this.emit('entry.delivery', { deliveryId: d.deliveryId, ref: x.ref ?? null, sessionId: x.sessionId, name: this.host.nameOfId(x.sessionId), status: DELIVERY_STATUSES.includes(d.status) ? d.status : String(d.status), reason: d.reason || null, at: this.now() }, { sessionId: x.sessionId, entryId: x.entryId });
    // 끝난 전달은 턴에 실렸거나(rode) 실패·취소면 오래 쥐지 않는다
    if (this.sent.size > 2000) for (const [k, v] of this.sent) { if (this.sent.size <= 1500) break; if (v.rode || v.status === 'failed' || v.status === 'cancelled') this.sent.delete(k); }
  }
}

function detailOf(verb, p) {
  if (verb === 'session.send' || verb === 'session.answer' || verb === 'session.wake' || verb === 'session.get' || verb === 'session.messages') return p.session ?? p.sessionId ?? null;
  if (verb === 'delivery.get' || verb === 'delivery.cancel') return p.deliveryId ?? null;
  return null;
}
