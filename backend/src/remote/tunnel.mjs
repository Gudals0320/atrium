// P447: 원격 hc 소켓으로 가는 통로. 판이 `ssh -N -L 127.0.0.1:<빈 포트>:<원격 소켓> <대상>`을 띄우고 지킨다.
// - 127.0.0.1에만 묶는다. 그 포트는 이 PC의 다른 프로세스(다른 사용자 포함)도 닿을 수 있고 hc API에는 인증이 없다(이 PC hc의 이름 있는 파이프는
//   사용자 단위 ACL이 막는다). 이 통로는 원격 hc의 소켓만 당긴다. P449: 원격 → 이 PC 통로(-R)는 따로 띄우는 RevTunnel(front.mjs)이고 판 주 포트로는 가지 않는다
// - 끊기면 물러서며(1·2·5·10·20·30초) 다시 잇는다. 다시 이을 때마다 빈 포트를 새로 고르고 같은 끝점 객체의 port를 바꾼다
//   (어댑터·화면 스트림이 같은 객체를 쥐므로 다음 연결부터 새 포트로 간다. 화면 스트림은 stream.mjs의 다시 붙기가 잇는다)
import net from 'node:net';
import { EventEmitter } from 'node:events';
import { spawn } from 'node:child_process';
import { SSH_OPTS, sshProcs, sshFailureOf } from './ssh.mjs';

export const BACKOFF_MS = [1000, 2000, 5000, 10000, 20000, 30000];
export function freePort(host = '127.0.0.1') {
  return new Promise((resolve, reject) => { const s = net.createServer(); s.unref(); s.on('error', reject); s.listen(0, host, () => { const { port } = s.address(); s.close(() => resolve(port)); }); });
}
// 포트가 받는가(통로가 섰는가). ssh -L은 포트를 연 뒤 원격 소켓 연결은 요청마다 한다
export function portOpen(port, host = '127.0.0.1', timeoutMs = 1000) {
  return new Promise((resolve) => { const s = net.connect({ host, port }); const t = setTimeout(() => { s.destroy(); resolve(false); }, timeoutMs); s.on('connect', () => { clearTimeout(t); s.destroy(); resolve(true); }); s.on('error', () => { clearTimeout(t); resolve(false); }); });
}
export const tunnelArgs = (target, port, socket) => ['-N', ...SSH_OPTS, '-o', 'ExitOnForwardFailure=yes', '-L', `127.0.0.1:${port}:${socket}`, '--', target];

export class Tunnel extends EventEmitter {
  constructor({ target, socket, endpoint = { host: '127.0.0.1', port: 0 }, ssh = 'ssh', spawnImpl = spawn, backoff = BACKOFF_MS, log = () => {} }) {
    super();
    this.target = target; this.socket = socket; this.endpoint = endpoint; this.ssh = ssh; this.spawnImpl = spawnImpl; this.backoff = backoff; this.log = log;
    this.state = 'idle'; // idle | connecting | up | down | stopped
    this.child = null; this.tries = 0; this.timer = null; this.lastError = null; this.upAt = null; this.downAt = null;
    this._gen = 0; this._opening = false; // stop·중복 start와 엇갈린 비동기 열기를 걸러내는 세대·진행 표시
  }
  get pid() { return this.child ? this.child.pid : null; }
  view() { return { state: this.state, port: this.endpoint.port || null, pid: this.pid, tries: this.tries, error: this.lastError, upAt: this.upAt, downAt: this.downAt }; }
  _set(state, extra = {}) { if (this.state === state && !extra.force) return; this.state = state; if (state === 'up') { this.upAt = Date.now(); this.tries = 0; this.lastError = null; } if (state === 'down') this.downAt = Date.now(); this.emit('state', this.view()); }
  async start() { if (this.state === 'stopped') this.state = 'idle'; if (this.child || this.timer || this._opening) return; await this._open(); }
  async _open() {
    this.timer = null;
    if (this.state === 'stopped') return;
    const gen = ++this._gen;
    this._opening = true;
    let child;
    let port;
    try {
      this._set('connecting');
      port = await freePort().catch(() => 0);
      if (this.state === 'stopped' || gen !== this._gen) return;
      if (!port) return this._again('no free port');
      this.endpoint.port = port;
      const err = [];
      try { child = this.spawnImpl(this.ssh, tunnelArgs(this.target, port, this.socket), { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] }); }
      catch (e) { return this._again(e.message); }
      this.child = child;
      if (child.pid) sshProcs.set(child.pid, { child, what: `tunnel ${this.target}` });
      child.stderr && child.stderr.on('data', (d) => { err.push(d); if (err.length > 50) err.shift(); });
      child.on('error', (e) => err.push(Buffer.from(String(e.message))));
      child.on('exit', (code) => {
        if (child.pid) sshProcs.delete(child.pid);
        if (this.child !== child) return;
        this.child = null;
        const text = Buffer.concat(err).toString('utf8').trim();
        this.log(`tunnel ${this.target} ended (code ${code}) ${text.slice(-200)}`);
        if (this.state === 'stopped' || gen !== this._gen) return;
        this._again(sshFailureOf(text, code));
      });
    } finally {
      if (gen === this._gen) this._opening = false;
    }
    // 포트가 받을 때까지(최대 15초)
    const t0 = Date.now();
    while (this.child === child && this.state !== 'stopped' && gen === this._gen && Date.now() - t0 < 15000) {
      if (await portOpen(port)) {
        if (this.child !== child || this.state === 'stopped' || gen !== this._gen) return;
        this._set('up');
        this.log(`tunnel ${this.target} up on 127.0.0.1:${port} (pid ${child.pid})`);
        return;
      }
      await new Promise((r) => setTimeout(r, 200));
    }
    if (this.child === child && gen === this._gen) { try { child.kill(); } catch {} }
  }
  _again(why) {
    if (this.state === 'stopped') return;
    this.lastError = why || null;
    this._set('down', { force: true });
    if (this.state === 'stopped' || this.timer) return;
    const ms = this.backoff[Math.min(this.tries, this.backoff.length - 1)];
    this.tries++;
    this.timer = setTimeout(() => this._open().catch((e) => this._again(e.message)), ms);
    if (this.timer.unref) this.timer.unref();
  }
  // 지금 끊고 곧 다시 잇는다(시험·사람이 고른 다시 잇기)
  kick() { if (this.child) { try { this.child.kill(); } catch {} } else if (this.timer) { clearTimeout(this.timer); this.timer = null; this._open().catch((e) => this._again(e.message)); } }
  stop() {
    this.state = 'stopped';
    this._gen++;
    this._opening = false;
    clearTimeout(this.timer); this.timer = null;
    const c = this.child; this.child = null;
    if (c) { try { c.kill(); } catch {} if (c.pid) sshProcs.delete(c.pid); }
    this.emit('state', this.view());
  }
}
