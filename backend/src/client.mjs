// 판 API 클라이언트 도우미: 백엔드 찾기(backend.json + /health), 띄우기, 끄기, WebSocket 요청.
// atrium CLI와 Electron 창(main 프로세스)이 같이 쓴다. 창도 CLI와 같은 방법으로 프로필을 고르고 백엔드를 띄운다.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import WebSocket from 'ws';
import { profileEnv, BACKEND_ROOT } from './config.mjs';
import { cliLang } from './cli-lang.mjs';
import { makeT } from './texts/index.mjs';
import { TEXTS } from './texts/human-cli.mjs';

// P422: 오류 글은 언어별(기본 cliLang(cfg)). 창(Electron main)이 제 사전으로 옮길 수 있게 열쇠(key: 'p422.<이름>')와 vars도 붙인다
const t = makeT(TEXTS, 'human-cli');
const keyedError = (lang, name, vars) => Object.assign(new Error(t(lang, name, vars)), { key: `p422.${name}`, vars });
// 백엔드(main.mjs)가 시작에 실패하며 남기는 줄의 머리(옛 한국어 두 꼴과 영어)
export const START_FAILED_LINE = /^(?:백엔드를 시작하지 못(?:했다|했습니다)|Backend failed to start):\s*/;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function backendInfo(cfg) { try { return JSON.parse(fs.readFileSync(cfg.backendFile, 'utf8')); } catch { return null; } }

export function health(port) {
  return new Promise((res) => { const r = http.get({ host: '127.0.0.1', port, path: '/health', timeout: 1000 }, (x) => { let b = ''; x.on('data', (d) => (b += d)); x.on('end', () => { try { res(JSON.parse(b)); } catch { res(null); } }); }); r.on('error', () => res(null)); r.on('timeout', () => { r.destroy(); res(null); }); });
}

// P400: hook 앞문은 판 본체가 뜨는 동안에도 /health에 { ready: false }로 답한다(살아 있으니 하나 더 띄우지 않는다). API를 쓰기 전에는 ready까지 기다린다.
// ready 칸이 없는 답(옛 백엔드, 앞문을 끈 판)은 준비된 것으로 본다. ms가 지나면 마지막 답을 돌려준다
export async function waitReady(port, ms = START_WAIT_MS) {
  const end = Date.now() + ms;
  for (;;) {
    const h = await health(port);
    if (h && h.ready !== false) return h;
    if (Date.now() > end) return h;
    await sleep(300);
  }
}
// 새 백엔드가 다 뜨기를 기다리는 한도. 큰 판은 뜨는 데 40초를 넘겼다(2026-11-29 실제 판 41초, 그 전 한도 60초)
export const START_WAIT_MS = 120000;

export class ApiClient {
  constructor(info) { this.info = info; this.n = 0; this.wait = new Map(); this.handlers = []; }
  // handshakeTimeoutMs: 받기만 하고 답하지 않는 서버에 끝없이 매달리지 않게 연결 수립에 기한을 둔다(이슈 #1-13)
  open({ handshakeTimeoutMs = 10000 } = {}) {
    return new Promise((res, rej) => {
      this.ws = new WebSocket(`ws://127.0.0.1:${this.info.port}/api?token=${this.info.token}`, { handshakeTimeout: handshakeTimeoutMs });
      this.ws.on('open', res);
      this.ws.on('error', rej);
      this.ws.on('message', (raw) => {
        const m = JSON.parse(String(raw));
        if (m.event) { for (const h of this.handlers) h(m.event, m.data); return; }
        const w = this.wait.get(m.id); if (!w) return; this.wait.delete(m.id);
        if (m.error) w.rej(Object.assign(new Error(`${m.error.code}: ${m.error.message}`), { code: m.error.code })); else w.res(m.result);
      });
      this.ws.on('close', () => { for (const w of this.wait.values()) w.rej(new Error('connection closed')); this.closed = true; });
    });
  }
  call(method, params = {}) { const id = ++this.n; return new Promise((res, rej) => { this.wait.set(id, { res, rej }); this.ws.send(JSON.stringify({ id, method, params })); }); }
  on(h) { this.handlers.push(h); }
  close() { this.ws.close(); }
}

export async function connect(cfg, { lang } = {}) {
  const info = backendInfo(cfg);
  const h = info ? await health(info.port) : null;
  if (h && h.ready === false) await waitReady(info.port); // P400: 뜨는 중이면 다 뜰 때까지
  if (!info || !h) throw keyedError(lang || cliLang(cfg), 'backendNotRunning', { profile: cfg.profile, dataDir: cfg.dataDir, cmd: `atrium${cfg.profile === 'dev' ? ' --dev' : ''} backend start` });
  const c = new ApiClient(info); await c.open(); return c;
}

// 백엔드가 없으면 띄운다. 백엔드는 터미널 서버가 없으면 띄운다(ARCH 1절 백엔드 수명).
// nodePath: 백엔드를 돌릴 Node(22.x는 22.15 이상, 또는 24.14 이상: node:sqlite·zlib zstd, node-check.mjs). Electron main에서는 process.execPath가 electron.exe라서 따로 준다.
export async function startBackend(cfg, { nodePath = process.execPath, lang } = {}) {
  const info = backendInfo(cfg);
  if (info) { const h = await health(info.port); if (h) { if (h.ready === false) await waitReady(info.port); return { already: true, pid: info.pid, port: info.port }; } } // P400: 뜨는 중이면 다 뜰 때까지
  fs.mkdirSync(cfg.logDir, { recursive: true });
  const log = fs.openSync(path.join(cfg.logDir, 'backend.out'), 'a');
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLAUDECODE|CLAUDE_CODE_|CLAUDE_EFFORT|CLAUDE_PID|CLAUDE_AGENT_SDK|ELECTRON_)/.test(k)));
  const p = spawn(nodePath, ['--disable-warning=ExperimentalWarning', path.join(BACKEND_ROOT, 'src', 'main.mjs')], { env: { ...env, ...profileEnv(cfg) }, detached: true, stdio: ['ignore', log, log], windowsHide: true });
  // 띄우지 못하면(없는 nodePath 등) error 이벤트가 온다. 받지 않으면 uncaught error로 이 프로세스(Electron main 포함)가 죽는다(이슈 #1-12)
  let spawnError = null;
  p.on('error', (e) => { spawnError = e; });
  p.unref();
  fs.closeSync(log);
  const t0 = Date.now();
  while (Date.now() - t0 < START_WAIT_MS) { // P18: 처음 뜰 때 옛 판 옮기기(옛 백엔드 끄기)가 몇십 초 걸릴 수 있다. P400: 큰 판은 뜨는 데 40초를 넘긴다
    await sleep(200);
    if (spawnError) throw keyedError(lang || cliLang(cfg), 'backendSpawnFailed', { nodePath, code: spawnError.code || spawnError.message });
    const b = backendInfo(cfg);
    const bh = b && b.pid === p.pid ? await health(b.port) : null;
    if (bh && bh.ready !== false) { // P400: 앞문은 뜨는 동안에도 답한다(ready false). 다 뜬 뒤에 API를 연다
      const c = new ApiClient(b); await c.open();
      for (let i = 0; i < 50; i++) { const st = await c.call('backend.status'); const t = st.terminal || {}; if (t.connected || (t.compat && !t.compat.ok)) { c.close(); return { started: true, pid: p.pid, port: b.port, ms: Date.now() - t0, terminal: st.terminal }; } await sleep(200); }
      c.close(); return { started: true, pid: p.pid, port: b.port, terminal: 'not connected yet' };
    }
    if (p.exitCode !== null) break;
  }
  // P54: 같은 판을 둘이 함께 띄우면(CLI 둘, 창과 CLI) 늦은 쪽은 포트를 못 열고 끝난다. 먼저 뜬 백엔드가 돌면 그것을 쓴다
  for (let i = 0; i < 15; i++) {
    const other = backendInfo(cfg);
    if (other && other.pid !== p.pid && (await health(other.port))) { await waitReady(other.port); return { already: true, pid: other.pid, port: other.port }; }
    await sleep(200);
  }
  // P18: 백엔드가 까닭을 남기고 끝났으면(예: 옛 판을 옮기지 못함) 그 줄을 함께 알린다
  let why = '';
  try { why = fs.readFileSync(path.join(cfg.logDir, 'backend.out'), 'utf8').split(/\r?\n/).reverse().find((l) => START_FAILED_LINE.test(l)) || ''; } catch {}
  throw keyedError(lang || cliLang(cfg), 'backendNotStarted', { why: why ? why.replace(START_FAILED_LINE, '') : null, log: path.join(cfg.logDir, 'backend.out') });
}

export async function stopBackend(cfg, { lang } = {}) {
  const info = backendInfo(cfg);
  if (!info || !(await health(info.port))) return { running: false };
  const c = await connect(cfg, { lang }); await c.call('backend.shutdown'); c.close();
  const t0 = Date.now();
  while (Date.now() - t0 < 10000) { await sleep(200); if (!(await health(info.port))) return { stopped: true, pid: info.pid, ms: Date.now() - t0 }; }
  return { stopped: false, pid: info.pid };
}
