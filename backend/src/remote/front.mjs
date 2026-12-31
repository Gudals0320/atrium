// P449: 원격 기계 세션이 판과 말하는 앞문(remote front door)과 원격 → 이 PC 통로(ssh -R).
// - 앞문은 판 주 포트와 다른 리스너다. 기계마다 하나(127.0.0.1:<빈 포트>)를 열고, 그 기계에 `ssh -N -R 127.0.0.1:<원격 포트>:127.0.0.1:<앞문 포트>`를 따로 띄운다
//   (hc로 가는 -L 통로와 다른 ssh라 -R이 묶이지 못해도 hc 연결은 그대로다).
// - 앞문은 판 주 포트의 onHttp·isLocalProcess·hook·판 API·웹 화면으로 잇지 않는다. POST /branch/<op>만 받아 Branch.handleHttp(…, { machine })로 넘기고,
//   거기서 (1) 그 기계의 판 세션인가 (2) 원격 세션 토큰(HMAC(판 API 토큰, "remote:<세션 ID>"), 주 포트의 세션 토큰과 다르다)이 맞는가
//   (3) 허용 동사인가(REMOTE_OPS) (4) prompt·read는 부모·동료·역할로 이어진 세션에만 가는가를 본다.
//   원격 요청이 isLocalProcess를 지나지 않게 하는 것이 요점이다(P446 기록 "보안상 막을 것": 같은 포트 번호로 당기면 원격의 모든 프로세스가 이 PC 것으로 보인다)
// - 판 API 토큰·키 보관함 키는 원격으로 보내지 않는다. 원격 세션 토큰은 원격 판 폴더의 sessions/<ID>.token(600)에 둔다(env에는 없다)
// - 개발자 스위치(remoteMachines)를 끄면 앞문과 -R 통로를 함께 닫는다(manager.mjs _detach)
import http from 'node:http';
import crypto from 'node:crypto';
import { Tunnel } from './tunnel.mjs';
import { SSH_OPTS, sshProcs, sshFailureOf } from './ssh.mjs';

// 원격 세션이 쓰는 atrium 동사(help는 CLI가 답한다)와 그 /branch 요청 이름. perm(help가 묻는다)·usage-report(상태 줄 명령)는 늘 받는다
export const REMOTE_VERBS = Object.freeze(['help', 'me', 'done', 'item', 'ask', 'prompt', 'inbox', 'cancel', 'read', 'know', 'guide']);
export const REMOTE_OPS = Object.freeze(['me', 'done', 'item', 'ask', 'prompt', 'inbox', 'cancel', 'read', 'know', 'guide', 'perm', 'usage-report']);
// 받는 세션을 고르는 요청: 부모·동료·역할로 이어진 세션에만
export const LINKED_OPS = Object.freeze(['prompt', 'read']);
export const remoteOpAllowed = (op) => REMOTE_OPS.includes(String(op));
// 원격 세션 토큰. 주 포트의 세션 토큰(branch:<ID>)과 다른 HMAC이라 서로의 문에서 맞지 않는다
export const remoteToken = (secret, sessionId) => crypto.createHmac('sha256', String(secret)).update(`remote:${sessionId}`).digest('hex'); // secret: 판 API 토큰(이 PC 안에서만 쓴다)
export function tokenMatches(given, want) {
  const a = Buffer.from(String(given || '')), b = Buffer.from(String(want || ''));
  return a.length === b.length && a.length > 0 && crypto.timingSafeEqual(a, b);
}

// 앞문 하나(기계 하나). handle(req, res) → true면 받았다(그 밖은 404)
export class RemoteFront {
  constructor({ machine, handle, host = '127.0.0.1', log = () => {} }) {
    this.machine = machine; this.handle = handle; this.host = host; this.log = log;
    this.server = null; this.port = null; this.state = 'idle'; // idle | listening | closed
  }
  view() { return { state: this.state, port: this.port }; }
  listen() {
    if (this.server) return Promise.resolve(this.port);
    const srv = http.createServer((req, res) => this._serve(req, res));
    srv.on('upgrade', (req, sock) => { try { sock.destroy(); } catch {} }); // WebSocket(판 API)은 받지 않는다
    srv.on('clientError', (e, sock) => { try { sock.destroy(); } catch {} });
    this.server = srv;
    return new Promise((resolve, reject) => {
      srv.once('error', (e) => { this.server = null; this.state = 'closed'; reject(e); });
      srv.listen(0, this.host, () => { this.port = srv.address().port; this.state = 'listening'; this.log(`remote front ${this.machine} on ${this.host}:${this.port}`); resolve(this.port); });
    });
  }
  _serve(req, res) {
    const url = String(req.url || '').split('?')[0];
    // 브라우저가 보낸 요청(Origin·Sec-Fetch-*)과 /branch/ 밖은 받지 않는다
    if (req.method !== 'POST' || !url.startsWith('/branch/') || req.headers.origin != null || req.headers['sec-fetch-site'] != null) { res.writeHead(url.startsWith('/branch/') ? 403 : 404); res.end(); return; }
    let took = false;
    try { took = !!this.handle(req, res); } catch (e) { this.log(`remote front ${this.machine}: ${e.message}`); }
    if (!took && !res.headersSent) { res.writeHead(404); res.end(); }
  }
  close() {
    const s = this.server; this.server = null; this.state = 'closed';
    if (s) { try { s.close(); } catch {} try { s.closeAllConnections && s.closeAllConnections(); } catch {} }
  }
}

// 원격 → 이 PC 통로. 원격 쪽도 127.0.0.1에만 묶는다(sshd 기본 GatewayPorts no에서도 주소를 적어 둔다). 판 주 포트가 아니라 앞문 포트로만 간다
// -v: ssh가 "remote forward success"를 알려야 통로가 섰다고 본다(원격 포트가 묶였는지는 이 줄로만 안다)
export const revTunnelArgs = (target, remotePort, localPort) => ['-N', '-v', ...SSH_OPTS, '-o', 'ExitOnForwardFailure=yes', '-R', `127.0.0.1:${remotePort}:127.0.0.1:${localPort}`, '--', target];
export const REMOTE_PORT_MIN = 20000;
export const REMOTE_PORT_MAX = 59999;
export const pickRemotePort = (rand = Math.random) => REMOTE_PORT_MIN + Math.floor(rand() * (REMOTE_PORT_MAX - REMOTE_PORT_MIN + 1));
const BIND_FAILED = /remote port forwarding failed|Error: remote port forwarding/i;
const notDebug = (t) => String(t).split('\n').filter((l) => !/^debug\d?:/.test(l.trim())).join('\n');

// Tunnel(-L)과 같은 물러서기·PID 쥐기·끄기. 원격 포트는 늘 같은 것을 쓰고(돌던 세션의 env가 그 포트를 안다), 두 번 넘게 묶지 못하면
// pickPort(옛 포트)가 새 포트를 정해 원격 판 폴더의 port 파일을 고친다(원격 atrium은 ATRIUM_PORT_FILE을 먼저 읽는다)
export class RevTunnel extends Tunnel {
  constructor({ target, remotePort, localPort, pickPort = null, ...o }) {
    super({ target, socket: null, ...o });
    this.remotePort = remotePort; this.localPort = localPort; this.pickPort = pickPort; this.bindFails = 0;
  }
  view() { return { ...super.view(), port: null, remotePort: this.remotePort, localPort: this.localPort }; }
  async _open() {
    this.timer = null;
    if (this.state === 'stopped') return;
    const gen = ++this._gen; // stop과 엇갈린 비동기 포트 고르기를 걸러내는 세대 번호
    this._set('connecting');
    const err = [];
    let child;
    try { child = this.spawnImpl(this.ssh, revTunnelArgs(this.target, this.remotePort, this.localPort), { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] }); }
    catch (e) { return this._again(e.message); }
    this.child = child;
    if (child.pid) sshProcs.set(child.pid, { child, what: `back tunnel ${this.target}` });
    let tail = '';
    child.stderr && child.stderr.on('data', (d) => {
      const s = d.toString('utf8');
      err.push(s); if (err.length > 80) err.shift();
      tail = (tail + s).slice(-4000);
      if (this.child === child && this.state !== 'up' && this.state !== 'stopped' && gen === this._gen && /remote forward success/i.test(tail)) { this.bindFails = 0; this._set('up'); this.log(`back tunnel ${this.target} up: remote 127.0.0.1:${this.remotePort} -> 127.0.0.1:${this.localPort} (pid ${child.pid})`); }
    });
    child.on('error', (e) => err.push(String(e.message)));
    child.on('exit', async (code) => {
      if (child.pid) sshProcs.delete(child.pid);
      if (this.child !== child) return;
      this.child = null;
      const text = err.join('').trim();
      if (this.state === 'stopped' || gen !== this._gen) return;
      if (BIND_FAILED.test(text)) {
        this.bindFails++;
        this.log(`back tunnel ${this.target}: remote port ${this.remotePort} busy (${this.bindFails})`);
        if (this.bindFails >= 2 && this.pickPort) {
          this._opening = true; // 포트 고르는 동안 겹치는 start()를 막는다
          try {
            const p = await this.pickPort(this.remotePort);
            if (this.state === 'stopped' || gen !== this._gen) return;
            if (p) { this.remotePort = p; this.bindFails = 0; }
          } catch (e) {
            if (this.state === 'stopped' || gen !== this._gen) return;
            this.log(`back tunnel ${this.target}: new port failed ${e.message}`);
          } finally {
            if (gen === this._gen) this._opening = false;
          }
        }
        if (this.state === 'stopped' || gen !== this._gen) return;
        return this._again('remotePortBusy');
      }
      const why = notDebug(text);
      this.log(`back tunnel ${this.target} ended (code ${code}) ${why.slice(-200)}`);
      this._again(sshFailureOf(why, code));
    });
  }
}
