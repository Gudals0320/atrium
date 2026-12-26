// 공용 음성 서버(asr-hub) 클라이언트와 두 엔진의 갈림길. 설정 voiceServer가 'shared'일 때만 쓴다(기본 'own'이면 이 파일은 아무 요청도 하지 않는다).
// 받아쓰기 프로그램마다 모델을 따로 올리면 8GB GPU에 둘이 들어가지 않아, 이 PC의 여러 프로그램이 허브 하나의 모델을 같이 쓴다.
// - 주소는 127.0.0.1:48710으로 고정이고 설정으로 바꾸지 않는다: 허브의 토큰을 다른 주소로 보내지 않는다. 토큰은 연결할 때마다 파일에서 읽고 로그에 남기지 않는다
// - 녹음 하나에 웹소켓 하나. 모델 상태(phase)는 녹음마다 따로다: 허브는 쉬면 모델을 내렸다가 다음 녹음에 다시 불러온다
// - 연결이 열리기 전에 온 소리와 멈춤은 차례대로 쌓아 두었다가 보낸다(PENDING_MAX까지)
// - 허브가 꺼져 있고 설치돼 있으면 띄운다. 다른 프로그램도 쓰므로 판은 허브를 끄지도 모델을 내리지도 않는다
// - 못 쓰면 오류로 끝낸다. 판 전용 엔진으로 몰래 넘어가지 않는다(GPU 메모리를 또 쥐게 된다)
import { spawn as nodeSpawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { WebSocket } from 'ws';
import { cleanEnv } from './proc-env.mjs';

export const HUB_HOST = '127.0.0.1';
export const HUB_PORT = 48710;
export const VOICE_SERVERS = ['own', 'shared'];
export const NO_HUB_MESSAGE = 'The shared speech server is not installed on this PC. Install it, or choose this board\'s own engine in Settings › Voice.';
export const HUB_DOWN_MESSAGE = 'The shared speech server did not answer. Try again, or choose this board\'s own engine in Settings › Voice.';
const PENDING_MAX = 2 * 1024 * 1024; // 연결 전에 쌓는 소리의 상한(65초쯤). 연결 기다림(CONNECT_MS)이 먼저 끝난다
const CONNECT_MS = 20 * 1000; // 허브를 띄우고 연결될 때까지
const OPEN_WAIT_MS = 1000; // 녹음 시작 답을 허브의 첫 답까지 미루는 시간. 창은 시작 답을 받기 전 소리를 3초쯤만 쌓으므로 더 기다리지 않는다
const RESTART_MS = 10 * 1000; // 허브를 다시 띄워 보는 간격(녹음 여럿과 미리 불러오기가 함께 띄우지 않게)
const DOWN = new Set(['ECONNREFUSED', 'ECONNRESET', 'no_token']); // 아직 안 떴다: 띄우고 다시 해 본다
// 허브의 오류 → 판의 오류(창 lib/voice-text.js voiceErrorKey). 나머지와 모르는 것은 engine_exit(계약: engine_crash처럼)
const ERRORS = { busy: 'voice_busy', not_installed: 'hub_no_model', out_of_memory: 'hub_memory', engine_load: 'engine_load' };

const fail = (code, message) => Object.assign(new Error(message || code), { code });
const word = (v) => (typeof v === 'string' && /^[\w.-]{1,40}$/.test(v) ? v : null);

// 허브 폴더와 포트. 개발용 판만 환경 변수로 바꾼다(가짜 허브 시험)
export function hubPlace({ env = process.env, profile = 'real' } = {}) {
  const dev = profile === 'dev';
  const port = dev ? Number(env.ATRIUM_VOICE_HUB_PORT) : 0;
  return {
    dir: (dev && env.ATRIUM_VOICE_HUB_DIR) || (env.LOCALAPPDATA ? path.join(env.LOCALAPPDATA, 'asr-hub') : null),
    port: Number.isInteger(port) && port > 0 && port < 65536 ? port : HUB_PORT,
  };
}

// VoiceRelay가 쓰는 겉모습은 VoiceEngine과 같다. 사건: msg(m), phase(ph, 녹음 번호)
export class VoiceHub extends EventEmitter {
  constructor({ dir = null, port = HUB_PORT, spawn = nodeSpawn, log = () => {}, connectMs = CONNECT_MS, openWaitMs = OPEN_WAIT_MS, retryMs = 250 } = {}) {
    super();
    Object.assign(this, { dir, port, spawnFn: spawn, log, connectMs, openWaitMs, retryMs });
    this.open = new Map(); // 녹음 번호 → rec
    this.phase = 'off'; this.lastError = null; this.startedAt = 0;
    this.agent = new http.Agent(); // 전역 agent는 환경 변수(NODE_USE_ENV_PROXY)로 프록시를 탈 수 있다: 토큰은 이 PC 밖으로 가지 않는다
  }
  installed() { return !!this.dir && fs.existsSync(path.join(this.dir, 'install.json')); }
  async available() { return this.installed(); }
  get missing() { return { code: 'voice_no_hub', message: NO_HUB_MESSAGE }; }
  phaseOf(n) { const r = this.open.get(n); return r ? r.phase : this.phase; }
  status() { return { phase: this.phase, ...(this.lastError ? { error: this.lastError } : {}), streams: this.open.size }; }

  token() {
    let t = '';
    try { t = fs.readFileSync(path.join(this.dir, 'token'), 'latin1').trim(); } catch {}
    if (!/^[\x21-\x7e]{1,512}$/.test(t)) throw fail('no_token'); // 허브가 처음 뜰 때 만든다
    return t;
  }
  headers() { return { Authorization: 'Bearer ' + this.token() }; }

  // 허브 띄우기: 떼어서 띄우고 잊는다. 이미 돌고 있으면 새것이 스스로 끝난다.
  // cwd는 허브 폴더: 판의 폴더를 쥔 채 오래 살면 그 폴더를 지우거나 바꾸지 못한다
  startHub() {
    if (Date.now() - this.startedAt < RESTART_MS) return;
    this.startedAt = Date.now();
    this.log('voice hub start');
    try {
      const p = this.spawnFn(path.join(this.dir, 'venv', 'Scripts', 'pythonw.exe'), ['-I', path.join(this.dir, 'app', 'run.py'), 'serve'],
        { cwd: this.dir, env: cleanEnv(process.env), detached: true, stdio: 'ignore', windowsHide: true });
      p.on('error', (e) => this.log('voice hub start failed ' + (e.code || 'error')));
      p.unref();
    } catch (e) { this.log('voice hub start failed ' + (e.code || 'error')); }
  }
  // 허브에 닿을 때까지 fn을 되풀이한다(꺼져 있으면 띄운다). wanted가 거짓이 되면 그만둔다
  async reach(fn, wanted = () => true) {
    const until = Date.now() + this.connectMs;
    for (;;) {
      if (!this.installed()) throw fail(this.missing.code, this.missing.message);
      try { return await fn(); } catch (e) {
        if (!wanted()) throw e;
        if (!DOWN.has(e.code) || Date.now() >= until) { this.log('voice hub unreachable ' + (e.code || e.message)); throw fail('voice_hub_down', HUB_DOWN_MESSAGE); }
        this.startHub();
        await new Promise((r) => setTimeout(r, this.retryMs));
        if (!wanted()) throw e;
      }
    }
  }
  request(method, p, timeoutMs = 5000) {
    return new Promise((res, rej) => {
      const q = http.request({ host: HUB_HOST, port: this.port, method, path: p, headers: this.headers(), agent: this.agent, timeout: timeoutMs }, (r) => {
        let buf = '';
        r.setEncoding('utf8');
        r.on('data', (d) => { buf += d; if (buf.length > 256 * 1024) q.destroy(fail('too_big')); });
        r.on('error', rej);
        r.on('end', () => {
          if (r.statusCode < 200 || r.statusCode > 299) return rej(fail('http_' + r.statusCode));
          try { res(JSON.parse(buf)); } catch { rej(fail('bad_answer')); }
        });
      });
      q.on('timeout', () => q.destroy(fail('ETIMEDOUT')));
      q.on('error', rej);
      q.end();
    });
  }

  // 미리 불러오기: 곧바로 답이 오고 모델은 허브가 뒤에서 올린다. 쉬면 내리기도 허브가 한다
  async warm() {
    if (!this.installed()) return false;
    try { this.take(await this.reach(() => this.request('POST', '/v1/load'))); return true; } catch { return false; }
  }
  // 설정 › 음성에 보일 허브 상태. 보기만 하고 허브를 띄우지 않는다. 다른 프로그램의 이름은 넘기지 않는다
  async info() {
    const installed = this.installed();
    if (!installed) return { installed, running: false };
    try {
      const s = this.take(await this.request('GET', '/v1/status', 1500));
      return { installed, running: true, phase: this.phase, model: word(s.model), device: word(s.device), reason: word(s.reason), error: s.error ? word(s.error.code) || 'error' : null };
    } catch { return { installed, running: false }; }
  }
  take(s) {
    this.phase = word(s && s.phase) || 'off';
    this.lastError = s && s.error ? word(s.error.code) || 'error' : null;
    return s || {};
  }

  // opts.after: 이것이 끝난 뒤에 연결한다(그동안의 소리는 쌓아 둔다)
  // 녹음 열기. 허브의 첫 답이 openWaitMs 안에 오면 그 답으로(실패면 던진다), 아니면 먼저 true로 답하고 뒤의 실패는 msg error로 알린다
  async openStream(n, opts = {}) {
    const rec = { n, ws: null, phase: 'loading', over: false, stopping: false, pending: [], pendingBytes: 0, first: null };
    this.open.set(n, rec);
    const first = new Promise((res, rej) => { rec.first = { res, rej }; });
    const timer = setTimeout(() => this.answered(rec), this.openWaitMs);
    Promise.resolve(opts.after).then(() => this.reach(() => this.dial(rec, opts), () => !rec.over)).catch((e) => this.lose(rec, e.code || 'engine_exit', e.message));
    try { await first; } finally { clearTimeout(timer); }
    return true;
  }
  answered(rec) { const f = rec.first; rec.first = null; if (f) f.res(); }
  dial(rec, opts) {
    return new Promise((res, rej) => {
      if (rec.over) return rej(fail('over'));
      const ws = new WebSocket('ws://' + HUB_HOST + ':' + this.port + '/v1/stream', { headers: this.headers(), agent: this.agent, handshakeTimeout: 5000, perMessageDeflate: false });
      rec.ws = ws;
      let opened = false;
      ws.on('open', () => {
        opened = true;
        ws.send(JSON.stringify({ type: 'start', client: 'atrium', language: opts.language || null, partials: true }));
        for (const d of rec.pending) ws.send(d);
        rec.pending = []; rec.pendingBytes = 0;
        res();
      });
      ws.on('message', (data, binary) => { if (!binary) this.onMessage(rec, data); });
      ws.on('error', (e) => { if (!opened) rej(e); }); // 열린 뒤의 오류는 close가 뒤따른다
      ws.on('close', () => { if (opened) this.lose(rec, 'engine_exit', 'the shared speech server closed the connection'); else rej(fail('ECONNRESET')); });
    });
  }
  onMessage(rec, data) {
    if (rec.over) return;
    let m; try { m = JSON.parse(String(data)); } catch { return; }
    if (!m || typeof m !== 'object') return;
    if (m.type === 'state' && (m.phase === 'loading' || m.phase === 'ready')) {
      const changed = rec.phase !== m.phase;
      rec.phase = this.phase = m.phase;
      if (m.phase === 'ready') this.lastError = null;
      this.answered(rec);
      if (changed) this.emit('phase', m.phase, rec.n);
    } else if (m.type === 'speech') this.emit('msg', { ev: 'speech', s: rec.n });
    else if (m.type === 'partial' || m.type === 'final') this.emit('msg', { ev: m.type, s: rec.n, text: typeof m.text === 'string' ? m.text : '' });
    else if (m.type === 'done') { this.drop(rec); this.emit('msg', { ev: 'done', s: rec.n }); }
    else if (m.type === 'aborted') this.lose(rec, 'engine_exit', 'aborted by the shared speech server');
    else if (m.type === 'error') {
      this.log('voice hub error ' + (word(m.code) || 'unknown'));
      this.lose(rec, Object.hasOwn(ERRORS, m.code) ? ERRORS[m.code] : 'engine_exit', 'shared speech server: ' + (word(m.code) || 'error'));
    }
  }
  // 녹음을 끝낸다(한 번만). 연결을 끊는 것이 허브에는 abort다
  drop(rec) {
    if (rec.over) return false;
    rec.over = true; rec.pending = [];
    if (this.open.get(rec.n) === rec) this.open.delete(rec.n);
    if (rec.ws) rec.ws.close();
    return true;
  }
  lose(rec, code, message) {
    const first = rec.first; rec.first = null;
    if (!this.drop(rec)) return;
    if (first) first.rej(fail(code, message)); // 시작 답을 아직 안 했다: 시작이 실패한다
    else this.emit('msg', { ev: 'error', s: rec.n, type: code });
  }
  send(rec, data) {
    if (rec.ws && rec.ws.readyState === WebSocket.OPEN) { rec.ws.send(data); return true; }
    const size = typeof data === 'string' ? 0 : data.length;
    if (rec.pendingBytes + size > PENDING_MAX) return false;
    rec.pending.push(data); rec.pendingBytes += size;
    return true;
  }
  audio(n, data) {
    const rec = this.open.get(n);
    if (!rec || rec.stopping) return false;
    return this.send(rec, Buffer.isBuffer(data) ? data : ArrayBuffer.isView(data) ? Buffer.from(data.buffer, data.byteOffset, data.byteLength) : Buffer.from(data));
  }
  close(n) { const rec = this.open.get(n); if (rec && !rec.stopping) { rec.stopping = true; this.send(rec, JSON.stringify({ type: 'stop' })); } }
  abort(n) { const rec = this.open.get(n); if (rec) { this.drop(rec); this.answered(rec); } }
  // 판 끝: 이 판의 녹음만 버린다. 허브와 그 모델은 그대로 둔다
  stop() { for (const n of [...this.open.keys()]) this.abort(n); return Promise.resolve(); }
}

// 두 엔진의 갈림길(VoiceRelay의 engine). 새 녹음은 지금 설정의 엔진으로, 열린 녹음은 시작한 엔진에서 끝까지 간다.
// 'shared'면 판 전용 엔진은 띄우지 않고, 떠 있으면 그 엔진의 녹음이 없을 때 끈다
export class VoiceRouter extends EventEmitter {
  constructor({ own, hub, mode = () => 'own' }) {
    super();
    Object.assign(this, { own, hub, mode });
    this.routes = new Map(); // 녹음 번호 → own | hub
    this.ownStop = null; // 끄는 중인 판 전용 엔진(끝난 뒤에 다시 띄운다)
    for (const e of [own, hub]) e.on('msg', (m) => this.emit('msg', m));
    // 설정을 바꾸는 사이 막 떴을 수 있어 다시 본다. 띄우는 함수가 자식을 다 등록한 뒤에(곧바로 끄면 끝남을 놓친다)
    own.on('phase', (ph) => { this.emit('phase', ph, this.onOwn()); queueMicrotask(() => this.settle()); });
    own.on('exit', (x) => this.emit('exit', x.streams)); // 그 엔진에 열려 있던 녹음만. 끄기를 기다렸다 새 엔진에서 시작할 녹음은 끝내지 않는다
    hub.on('phase', (ph, n) => this.emit('phase', ph, [n]));
  }
  get shared() { return this.mode() === 'shared'; }
  get active() { return this.shared ? this.hub : this.own; }
  get phase() { return this.active.phase; }
  get missing() { return this.active.missing; }
  phaseOf(n) { const e = this.routes.get(n) || this.active; return e.phaseOf ? e.phaseOf(n) : e.phase; }
  status() { return { server: this.shared ? 'shared' : 'own', ...this.active.status() }; }
  available() { return this.active.available(); }
  onOwn() { return [...this.routes].filter(([, e]) => e === this.own).map(([n]) => n); }

  async warm() {
    this.settle();
    const shared = this.shared;
    await this.ownStop; // 끄는 중인 판 전용 엔진이 GPU 메모리를 돌려준 뒤에(허브는 남은 메모리로 모델을 고른다)
    if (this.shared !== shared) return false; // 기다리는 사이 바꿨다: 다음 미리 불러오기나 녹음이 한다
    return shared ? this.hub.warm() : this.own.warm();
  }
  async openStream(n, opts) {
    const e = this.active;
    this.routes.set(n, e);
    this.settle();
    let ok = false;
    try {
      if (e === this.own) {
        await this.ownStop;
        if (this.routes.get(n) !== e) return false; // 기다리는 사이 버린 녹음: 엔진을 띄우지 않는다
      }
      ok = await e.openStream(n, e === this.hub ? { ...opts, after: this.ownStop } : opts);
      if (ok && this.routes.get(n) !== e) { e.abort(n); ok = false; } // 여는 사이 버린 녹음을 엔진에 남기지 않는다(남으면 쉬어도 모델이 내려가지 않는다)
      return ok;
    } finally { if (!ok) { this.routes.delete(n); this.settle(); } }
  }
  audio(n, data) { const e = this.routes.get(n); return e ? e.audio(n, data) : false; }
  close(n) { const e = this.routes.get(n); if (e) e.close(n); }
  abort(n) { const e = this.routes.get(n); if (e) { this.routes.delete(n); e.abort(n); this.settle(); } }
  // 설정을 바꿨거나 녹음이 끝났다: 공용이면 쉬는 판 전용 엔진을 끈다
  settle() { if (this.shared && this.own.proc && !this.ownStop && !this.onOwn().length) this.stopOwn('shared'); }
  stopOwn(why) {
    const p = this.own.stop(why).finally(() => { if (this.ownStop === p) this.ownStop = null; });
    return (this.ownStop = p);
  }
  stop(why) { return Promise.all([this.stopOwn(why), this.hub.stop()]); }
}
