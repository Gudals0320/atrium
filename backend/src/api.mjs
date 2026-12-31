// API 서버(ARCH 6절): 127.0.0.1의 WebSocket. 요청 {id, method, params} → 응답 {id, result} 또는 {id, error: {code, message}}.
// 백엔드가 먼저 보내는 것은 {event, data}다(events.subscribe를 부른 클라이언트에게, 터미널 프레임은 붙은 클라이언트에게만).
import { WebSocketServer } from 'ws';
import { parseClientHello, bindAuth } from './multiclient.mjs';
import { isWebKitBrowser, WsStats, parsePrevClose } from './remote-ws.mjs'; // P82
import { localizeError, localizeResult } from './board-msg.mjs'; // P422
import { runJob } from './loop-watch.mjs';

// P49(R3): 원격 연결(tailscale serve를 거친 기기)에만 WebSocket 압축(permessage-deflate)을 켠다. 이 PC 안 연결은 압축하지 않는다(CPU만 든다)
// 판 API 오류의 꼴. P16: 화면 글 열쇠(msg.mjs). P503: criteria_open만 detail { open: [남은 기준] }(다른 오류의 detail은 싣지 않는다)
export function errorPayload(e) {
  return { code: e.code || 'internal', message: e.message, ...(e.key ? { key: e.key, vars: e.vars || {} } : {}), ...(e.code === 'criteria_open' && e.detail && typeof e.detail === 'object' && !Array.isArray(e.detail) ? { detail: e.detail } : {}) };
}
export const REMOTE_DEFLATE = { threshold: 512, zlibDeflateOptions: { level: 1 }, serverNoContextTakeover: false, clientNoContextTakeover: false };

export class ApiServer {
  // authorize(req): P48 연결 허락. { kind: 'local' }(판 API 토큰), { kind: 'device', device, remote? }(기기 토큰), null(막음). 없으면 판 API 토큰만 본다
  // ready: P54 백엔드가 다 뜰 때 풀리는 약속. 그 전에 온 요청은 기다렸다가 처리한다(뜨는 중인 백엔드의 빈 필드나 아직 없는 처리기를 부르지 않게)
  // lang: P422 판 언어를 돌려주는 함수. 열쇠가 있는 오류·확인 message를 그 언어 글로(board-msg.mjs). 없으면 백엔드 글 그대로
  constructor({ token, handlers, onClose, onOpen, log, authorize, ready = null, onBinary = null, lang = null }) {
    this.ready = ready;
    this.lang = lang;
    this.onBinary = onBinary; // P165
    this.token = token; this.handlers = handlers; this.onClose = onClose; this.onOpen = onOpen || (() => {}); this.log = log || (() => {}); this.authorize = authorize || null;
    this.wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 * 1024 });
    this.wssRemote = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 * 1024, perMessageDeflate: REMOTE_DEFLATE }); // P49
    this.wssRemotePlain = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 * 1024 }); // P82: WebKit 브라우저(Safari, iOS)는 압축 없이
    this.clients = new Set();
    this.wss.on('connection', (ws, req, auth) => this._connection(ws, req, auth));
    this.wssRemote.on('connection', (ws, req, auth) => this._connection(ws, req, auth));
    this.wssRemotePlain.on('connection', (ws, req, auth) => this._connection(ws, req, auth));
  }
  langNow() { try { return this.lang(); } catch { return null; } }
  // http 서버의 upgrade 이벤트에서 부른다
  handleUpgrade(req, socket, head) {
    let u;
    try { u = new URL(req.url, 'http://127.0.0.1'); } catch {
      if (!socket.destroyed) { socket.write('HTTP/1.1 400 Bad Request\r\n\r\n'); socket.destroy(); }
      return;
    }
    const auth = this.authorize ? this.authorize(req) : (u.pathname === '/api' && u.searchParams.get('token') === this.token ? { kind: 'local' } : null);
    // P57: 바깥 기기 연결은 authorize가 whois를 기다리는 약속을 돌려준다. 실패하면 막는다
    if (auth && typeof auth.then === 'function') { auth.then((a) => this._upgrade(a, req, socket, head), () => this._upgrade(null, req, socket, head)); return; }
    this._upgrade(auth, req, socket, head);
  }
  _upgrade(auth, req, socket, head) {
    if (socket.destroyed) return;
    if (!auth) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n'); socket.destroy(); return;
    }
    // P82: 원격이어도 WebKit 브라우저는 압축하지 않는다(Safari가 압축 연결을 끊는다는 보고). 프레임 묶기 같은 원격 처리는 그대로
    const wss = !auth.remote ? this.wss : isWebKitBrowser(req.headers['user-agent']) ? this.wssRemotePlain : this.wssRemote;
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req, auth));
  }
  // P47: 연결 주소의 client(오래 가는 ID)·name(기기 이름)·kind(desktop|web|tray|cli)로 클라이언트를 알아본다(multiclient.mjs). 없으면 익명(CLI, 옛 창)
  // P48: auth는 누가 붙었나. 기기면 auth.device = { id, name }
  _connection(ws, req, auth) {
    // P49: 기기 토큰 연결은 늘 web(bindAuth). remote는 tailscale serve 같은 앞단을 거친 연결(프레임 묶기, 압축)
    let q;
    try { q = new URL((req && req.url) || '/api', 'http://127.0.0.1').searchParams; } catch { q = new URLSearchParams(); }
    const hello = bindAuth(parseClientHello(q), auth);
    const client = {
      ws, subscribed: false, ...hello, connectedAt: Date.now(), lastInputAt: null, auth: auth || { kind: 'local' }, remote: !!(auth && auth.remote),
      sendEvent: (event, data) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify({ event, data })); },
    };
    // P82: 원격 연결은 끊김을 잰다(연결 기록). 압축을 협상했는지, 창이 본 직전 닫힘(연결 주소 pc), 주고받은 수·바이트, 마지막으로 보낸 것
    if (client.remote) {
      client.deflate = /permessage-deflate/.test(ws.extensions || '');
      client.prevClose = parsePrevClose(q.get('pc'));
      const stats = client.wsStats = new WsStats();
      const send = ws.send.bind(ws);
      ws.send = (data, ...rest) => { stats.sent(data); return send(data, ...rest); };
      ws.on('message', (d, bin) => stats.received(d, bin));
      ws.on('error', (e) => { client.wsError = e; });
    }
    this.clients.add(client);
    this.onOpen(client);
    ws.on('message', async (raw, isBinary) => {
      // P165: 바이너리 프레임은 음성 입력의 소리다(voice.mjs). 처리기가 없으면 버린다
      if (isBinary) { if (this.onBinary) { try { this.onBinary(client, raw); } catch (e) { this.log(`api binary failed: ${e.message}`); } } return; }
      let msg;
      try { msg = JSON.parse(String(raw)); } catch { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify({ id: null, error: { code: 'bad_json', message: 'invalid JSON' } })); return; }
      if (!msg || typeof msg !== 'object' || Array.isArray(msg) || typeof msg.method !== 'string') {
        if (ws.readyState === ws.OPEN) ws.send(JSON.stringify({ id: msg && typeof msg === 'object' && !Array.isArray(msg) ? msg.id ?? null : null, error: { code: 'bad_request', message: 'invalid request' } }));
        return;
      }
      if (this.ready) await this.ready; // P54: 처리기는 뜨는 동안 더해지므로 기다린 뒤에 찾는다
      const h = Object.hasOwn(this.handlers, msg.method) ? this.handlers[msg.method] : null;
      if (typeof h !== 'function') { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify({ id: msg.id ?? null, error: { code: 'unknown_method', message: msg.method } })); return; }
      try {
        const result = await runJob(`api ${msg.method}`, () => h(msg.params || {}, client));
        if (ws.readyState === ws.OPEN) ws.send(JSON.stringify({ id: msg.id, result: this.lang ? localizeResult(result ?? null, this.langNow()) : result ?? null }));
      } catch (e) {
        if (!e.code) this.log(`api ${msg.method} failed: ${e.stack}`);
        if (ws.readyState === ws.OPEN) ws.send(JSON.stringify({ id: msg.id, error: this.lang ? localizeError(errorPayload(e), this.langNow(), e) : errorPayload(e) }));
      }
    });
    ws.on('close', (code, why) => { client.wsClose = { code, reason: why ? String(why) : '' }; this.clients.delete(client); this.onClose(client); }); // P82: 받은 닫힘 코드와 까닭 글
    ws.on('error', () => {});
  }
  // P353: 휴대폰 연결(c.phone)은 판 이벤트 대신 phoneRoute가 고른 작은 이벤트만 받는다. 판 이벤트도 받는 연결(c.phoneRows: 휴대폰 페이지에서 events.subscribe를 부른 뒤)은 phone.* 이벤트를 더 받는다.
  //   phoneRoute(event, data)는 이벤트마다 한 번만 부른다(연결마다 고르는 함수를 돌려준다)
  broadcast(event, data) {
    let route;
    const routeOf = () => (route === undefined ? (route = this.phoneRoute ? this.phoneRoute(event, data) : null) : route);
    for (const c of this.clients) {
      if (!c.subscribed) continue;
      if (!c.phone) c.sendEvent(event, data);
      if (c.phone || c.phoneRows) { const r = routeOf(); const x = r && r(c); if (x && (c.phone || x[0].startsWith('phone.'))) c.sendEvent(x[0], x[1]); }
    }
  }
  close() { for (const c of this.clients) c.ws.close(); this.wss.close(); this.wssRemote.close(); this.wssRemotePlain.close(); }
}
