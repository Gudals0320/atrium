// P400 hook 앞문(worker thread). 판 포트(127.0.0.1:<port>)는 이 스레드가 받는다. 판 본체(주 스레드)가 바쁘거나(뜨는 중 초기화, 업데이트 준비, 멈추는 중)
// 막혀도 Claude Code의 hook(POST /hooks/claude)과 살아 있음 확인(GET /health)에는 곧바로 답한다(hook 시간 초과가 도구 호출을 막지 않게).
// - 첫 줄이 그 둘이면 이 스레드가 HTTP/1.1을 직접 읽고 답한다. hook 본문은 주 스레드로 보낸다(processHook). PreToolUse는 판의 허용 결정(P308)을
//   deadlineMs까지 기다리고, 그 안에 주 스레드가 답하지 못하면 빈 200(판 결정 없음 = 보통 권한 규칙)으로 답한다.
//   /health는 { ok, pid, ready }: 뜨는 동안은 ready false(client.mjs가 API를 쓰기 전에 ready를 기다린다. 옛 길은 답이 없어 창이 백엔드를 하나 더 띄웠다)
// - 그 밖의 연결(판 API WebSocket, 웹 화면, /branch/*)은 바이트 그대로 주 스레드의 안쪽 서버(127.0.0.1:<임의 포트>)에 잇는다.
//   안쪽 서버가 아직 없으면(뜨는 중) holdMs까지 붙잡아 두었다가 잇는다. 이어 붙인 연결의 Host 머리글·보낸 주소(루프백)는 바뀌지 않는다.
// - 이 모듈은 판 본체 모듈을 불러오지 않는다(local-req.mjs만).
import net from 'node:net';
import { parentPort, workerData } from 'node:worker_threads';
import { isLocalProcess } from './local-req.mjs';

const { port, host = '127.0.0.1', deadlineMs = 800, holdMs = 60000, maxBody = 8 * 1024 * 1024, idleMs = 5000 } = workerData || {};
const FRONT = /^(?:POST \/hooks\/claude|GET \/health)[ ?]/;
const STATUS = { 200: 'OK', 400: 'Bad Request', 403: 'Forbidden', 431: 'Request Header Fields Too Large' };
let inner = null; // 주 스레드 안쪽 서버의 포트
let publicPort = port;
let closing = false;
let ready = false; // 판 본체가 다 떴는가(/health의 ready). 뜨는 동안에도 살아 있음은 답하되 API는 아직 아니다
let nextId = 1;
const held = []; // 안쪽 서버가 뜨기 전의 다른 연결 { socket, buf }
const waits = new Map(); // hook id → finish(body)
const ctxs = new Map(); // lead-canon: 판 세션 ID → { auth, text } 다음 사람 턴 UserPromptSubmit에 실을 글(주 스레드가 미리 쥐어 준다)
const conns = new Set();
const stats = { hooks: 0, health: 0, late: 0, piped: 0, held: 0, big: 0 };

const server = net.createServer({ allowHalfOpen: true }, (socket) => {
  conns.add(socket);
  socket.on('close', () => conns.delete(socket));
  socket.on('error', () => {});
  first(socket);
});
server.on('error', (e) => parentPort.postMessage({ t: 'error', code: e.code || null, message: e.message }));
server.listen(port, host, () => { publicPort = server.address().port; parentPort.postMessage({ t: 'listening', port: publicPort }); });

// 첫 줄(요청 줄)을 보고 가른다
function first(socket) {
  let buf = Buffer.alloc(0);
  const onData = (d) => {
    buf = buf.length ? Buffer.concat([buf, d]) : d;
    const nl = buf.indexOf('\r\n');
    if (nl < 0 && buf.length < 8192) return;
    socket.off('data', onData); socket.off('end', onEnd);
    socket.pause();
    if (nl >= 0 && FRONT.test(buf.subarray(0, nl).toString('latin1') + ' ')) front(socket, buf); else pipe(socket, buf);
  };
  const onEnd = () => socket.destroy();
  socket.on('data', onData);
  socket.on('end', onEnd);
}

// 주 스레드 안쪽 서버로 잇는다
function pipe(socket, buf) {
  if (closing) return socket.destroy();
  if (inner == null) { held.push({ socket, buf }); stats.held++; socket.setTimeout(holdMs, () => socket.destroy()); return; }
  socket.setTimeout(0);
  stats.piped++;
  const up = net.connect({ port: inner, host: '127.0.0.1', allowHalfOpen: true });
  up.on('error', () => socket.destroy());
  socket.on('error', () => up.destroy());
  socket.on('close', () => up.destroy());
  up.on('close', () => { if (!socket.writableEnded) socket.end(); setTimeout(() => socket.destroy(), 1000).unref(); });
  socket.setNoDelay(true); up.setNoDelay(true);
  if (buf.length) up.write(buf);
  socket.pipe(up);
  up.pipe(socket);
  socket.resume();
}
function setInner(p) {
  inner = p;
  for (const h of held.splice(0)) if (!h.socket.destroyed) pipe(h.socket, h.buf);
}

// ---------- hook·health 연결: HTTP/1.1 요청을 읽고 답한다(keep-alive, 차례대로) ----------
function front(socket, buf) {
  const st = { socket, chunks: buf.length ? [buf] : [], len: buf.length, need: 0, busy: false, ended: false, idle: null, drop: false };
  socket._front = st;
  socket.on('data', (d) => { if (st.drop) return; st.chunks.push(d); st.len += d.length; pump(st); });
  socket.on('end', () => { st.ended = true; if (!st.busy) socket.end(); });
  socket.resume();
  pump(st);
}
const joined = (st) => { if (st.chunks.length > 1) st.chunks = [Buffer.concat(st.chunks)]; return st.chunks[0] || Buffer.alloc(0); };
function pump(st) {
  const s = st.socket;
  if (st.busy || st.drop || s.destroyed) return;
  clearTimeout(st.idle);
  if (st.need && st.len < st.need) { st.idle = setTimeout(() => s.destroy(), 30000); return; } // 본문이 덜 왔다
  const buf = joined(st);
  const r = parse(buf);
  if (r == null || r.need) {
    st.need = r ? r.need : 0;
    st.idle = setTimeout(() => s.destroy(), st.len ? 30000 : idleMs);
    return;
  }
  st.need = 0;
  if (r.error) { st.drop = true; return reply(st, r.error, null, true); }
  if (r.big) { st.drop = true; stats.big++; parentPort.postMessage({ t: 'big', size: r.big }); return reply(st, 200, null, true); } // 옛 길과 같다(빈 200, 판 로그)
  if (!FRONT.test(r.method + ' ' + r.path + ' ')) { // 같은 연결로 다른 요청이 왔다: 그 요청부터 판 본체로 잇는다
    s.removeAllListeners('data'); s.removeAllListeners('end'); s.pause();
    s._front = null;
    return pipe(s, buf);
  }
  const rest = buf.subarray(r.size);
  st.chunks = rest.length ? [rest] : []; st.len = rest.length;
  st.busy = true;
  handle(st, r);
}
// 요청 하나. 덜 왔으면 null 또는 { need: 바이트 수 }
function parse(buf) {
  const he = buf.indexOf('\r\n\r\n');
  if (he < 0) return buf.length > 65536 ? { error: 431 } : null;
  const lines = buf.subarray(0, he).toString('latin1').split('\r\n');
  const [method, url, ver] = lines[0].split(' ');
  if (!method || !url || !/^HTTP\/1\.[01]$/.test(ver || '')) return { error: 400 };
  const headers = {};
  for (const l of lines.slice(1)) {
    const i = l.indexOf(':'); if (i <= 0) continue;
    const k = l.slice(0, i).trim().toLowerCase(), v = l.slice(i + 1).trim();
    headers[k] = headers[k] != null ? headers[k] + ', ' + v : v;
  }
  let off = he + 4, body;
  if (/chunked/i.test(headers['transfer-encoding'] || '')) {
    const parts = []; let n = 0;
    for (;;) {
      const le = buf.indexOf('\r\n', off); if (le < 0) return null;
      const size = parseInt(buf.subarray(off, le).toString('latin1'), 16);
      if (!(size >= 0)) return { error: 400 };
      off = le + 2;
      if (size === 0) { for (;;) { const e = buf.indexOf('\r\n', off); if (e < 0) return null; const empty = e === off; off = e + 2; if (empty) break; } break; }
      n += size; if (n > maxBody) return { big: n };
      if (buf.length < off + size + 2) return null;
      parts.push(buf.subarray(off, off + size)); off += size + 2;
    }
    body = Buffer.concat(parts);
  } else {
    const len = Number(headers['content-length'] || 0);
    if (!Number.isInteger(len) || len < 0) return { error: 400 };
    if (len > maxBody) return { big: len };
    if (buf.length < off + len) return { need: off + len };
    body = buf.subarray(off, off + len); off += len;
  }
  return { method, path: url, ver, headers, body, size: off };
}
function handle(st, r) {
  const close = r.ver === 'HTTP/1.0' || /\bclose\b/i.test(r.headers.connection || '');
  if (r.method === 'GET') { stats.health++; return reply(st, 200, JSON.stringify({ ok: true, pid: process.pid, ready }), close, 'application/json'); }
  if (!isLocalProcess({ headers: r.headers, socket: { remoteAddress: st.socket.remoteAddress } }, publicPort)) return reply(st, 403, null, close);
  stats.hooks++;
  const raw = r.body.toString('utf8');
  const ctx = ctxs.size && raw.includes('UserPromptSubmit') ? takeCtx(r.headers, raw) : null; // lead-canon
  const wait = !ctx && !closing && raw.includes('PreToolUse'); // 판의 허용 결정(P308)은 PreToolUse만 싣는다
  const id = nextId++;
  parentPort.postMessage({ t: 'hook', id, at: Date.now(), headers: r.headers, raw, wait, ...(ctx ? { ctx: true } : {}) });
  if (ctx) return reply(st, 200, JSON.stringify({ hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: ctx } }), close, 'application/json');
  if (!wait) return reply(st, 200, null, close);
  let done = false, timer = null;
  const finish = (body) => { if (done) return; done = true; waits.delete(id); clearTimeout(timer); reply(st, 200, body, close, body ? 'application/json' : null); };
  timer = setTimeout(() => { stats.late++; finish(null); }, deadlineMs);
  waits.set(id, finish);
}
// lead-canon: 그 세션(머리글 X-MT-Session, 토큰이 맞을 때)의 UserPromptSubmit이면 쥐어 둔 글을 꺼낸다(한 번)
function takeCtx(headers, raw) {
  const sid = headers['x-mt-session'];
  const c = sid ? ctxs.get(sid) : null;
  if (!c || headers.authorization !== c.auth) return null;
  let ev = null; try { ev = JSON.parse(raw).hook_event_name; } catch {}
  if (ev !== 'UserPromptSubmit') return null;
  ctxs.delete(sid);
  return c.text;
}
function reply(st, code, body, close, type = null) {
  const s = st.socket;
  st.busy = false;
  if (s.destroyed) return;
  const b = body == null ? Buffer.alloc(0) : Buffer.from(body, 'utf8');
  const end = close || closing || st.ended;
  const head = 'HTTP/1.1 ' + code + ' ' + (STATUS[code] || 'OK') + '\r\n' + (type ? 'Content-Type: ' + type + '\r\n' : '') + 'Content-Length: ' + b.length + '\r\nDate: ' + new Date().toUTCString() + '\r\nConnection: ' + (end ? 'close' : 'keep-alive') + '\r\n' + (end ? '' : 'Keep-Alive: timeout=' + Math.round(idleMs / 1000) + '\r\n') + '\r\n';
  s.write(b.length ? Buffer.concat([Buffer.from(head, 'latin1'), b]) : Buffer.from(head, 'latin1'));
  if (end) { s.end(); return; }
  setImmediate(() => pump(st));
}

parentPort.on('message', (m) => {
  if (!m || typeof m !== 'object') return;
  if (m.t === 'inner') setInner(m.port);
  else if (m.t === 'ready') ready = true;
  else if (m.t === 'answer') { const f = waits.get(m.id); if (f) f(m.body ? JSON.stringify(m.body) : null); }
  else if (m.t === 'ctx') { if (m.text && m.auth) ctxs.set(m.sid, { auth: m.auth, text: m.text }); else ctxs.delete(m.sid); } // lead-canon
  else if (m.t === 'stats') parentPort.postMessage({ t: 'stats', stats: { ...stats, held: held.length, waiting: waits.size, conns: conns.size } });
  else if (m.t === 'close') {
    // 멈추기: 받기를 그치고, 기다리는 hook에는 빈 200, 쉬는 hook 연결은 바로, 나머지(이어 붙인 연결)는 forceMs 뒤 끊는다
    closing = true;
    for (const h of held.splice(0)) h.socket.destroy();
    for (const f of [...waits.values()]) f(null);
    server.close(() => parentPort.postMessage({ t: 'closed' }));
    for (const s of conns) if (s._front && !s._front.busy) s.end();
    setTimeout(() => { for (const s of conns) s.destroy(); }, m.forceMs ?? 1000).unref();
  }
});
