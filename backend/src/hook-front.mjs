// P400 hook 앞문(주 스레드 쪽). 판 포트를 worker thread(hook-front-worker.mjs)가 받게 하고, 주 스레드는 안쪽 서버(127.0.0.1:임의 포트)로 받는다.
// 판 업데이트(준비 동안의 무거운 일, 멈추기, 새 백엔드의 수십 초 초기화) 동안 주 스레드가 막혀도 hook과 /health에는 앞문이 곧바로 답한다
// (2026-11-29 실제 판: 새 백엔드가 포트를 연 뒤 41초 동안 hook에 답하지 못해 PreToolUse가 "did not finish"로 도구 호출을 막았고,
//  /health도 답하지 않아 다시 뜬 창이 백엔드를 하나 더 띄웠다).
// - onHook({ id, at, headers, raw, wait }): hook 하나. wait면 deadlineMs 안에 answer(id, 결정 또는 null)를 불러야 그 결정이 Claude Code에 간다
// - 앞문이 예기치 않게 끝나면 onExit(code)를 부른다(백엔드가 판 포트를 직접 다시 연다)
import { Worker } from 'node:worker_threads';

export const HOOK_DEADLINE_MS = 800; // PreToolUse가 판의 허용 결정을 기다리는 한도. 판 hook 시간 제한(launch.mjs timeoutSec 2초)보다 넉넉히 짧다
const sleep = (ms) => new Promise((r) => { const t = setTimeout(r, ms); if (t.unref) t.unref(); });

export class HookFront {
  constructor({ port, host = '127.0.0.1', deadlineMs = HOOK_DEADLINE_MS, holdMs, log = () => {}, onHook = () => {}, onExit = () => {} }) {
    Object.assign(this, { port, host, deadlineMs, holdMs, log, onHook, onExit });
    this.worker = null; this.up = false; this.closing = false; this.exited = false;
    this._closed = null; this._stats = [];
  }
  start() {
    return new Promise((res, rej) => {
      const w = new Worker(new URL('./hook-front-worker.mjs', import.meta.url), { workerData: { port: this.port, host: this.host, deadlineMs: this.deadlineMs, ...(this.holdMs ? { holdMs: this.holdMs } : {}) } });
      this.worker = w;
      w.unref(); // 판 본체(안쪽 서버 등)가 프로세스를 붙잡는다. 시험 판이 멈추지 않고 끝나도 앞문이 프로세스를 붙잡지 않게
      w.on('message', (m) => {
        if (!m) return;
        if (m.t === 'listening') { this.up = true; this.port = m.port; res(m.port); }
        else if (m.t === 'error') {
          const e = Object.assign(new Error(m.message), { code: m.code });
          if (!this.up) { rej(e); w.terminate().catch(() => {}); } else this.log(`hook front error ${m.code || ''} ${m.message}`);
        } else if (m.t === 'hook') { try { this.onHook(m); } catch (e) { this.log(`hook front handler error ${e.stack}`); } }
        else if (m.t === 'big') this.log('hook body too large', m.size);
        else if (m.t === 'stats') { for (const f of this._stats.splice(0)) f(m.stats); }
        else if (m.t === 'closed') { if (this._closed) this._closed(); }
      });
      w.on('error', (e) => { if (!this.up) rej(e); else this.log(`hook front crashed: ${e.stack || e.message}`); });
      w.on('exit', (code) => {
        this.exited = true;
        if (this._closed) this._closed();
        if (!this.up) rej(new Error(`hook front exited (${code})`));
        else if (!this.closing) { this.log(`hook front exited unexpectedly (${code})`); try { this.onExit(code); } catch {} }
      });
    });
  }
  setReady() { if (this.worker && !this.exited) this.worker.postMessage({ t: 'ready' }); }
  setInner(port) { if (this.worker && !this.exited) this.worker.postMessage({ t: 'inner', port }); }
  answer(id, body) { if (this.worker && !this.exited) this.worker.postMessage({ t: 'answer', id, body: body || null }); }
  // lead-canon: 그 세션의 다음 UserPromptSubmit에 additionalContext로 실을 글(text null이면 거둔다). auth = 그 세션 hook의 Authorization 값
  setContext(sid, auth, text) { if (this.worker && !this.exited) this.worker.postMessage({ t: 'ctx', sid, auth: auth || null, text: text || null }); }
  stats() {
    if (!this.worker || this.exited) return Promise.resolve(null);
    return Promise.race([new Promise((r) => { this._stats.push(r); this.worker.postMessage({ t: 'stats' }); }), sleep(1000).then(() => null)]);
  }
  // 받기를 그친다(기다리는 hook에는 빈 200, 붙은 연결은 forceMs 뒤 끊는다)
  async close(forceMs = 1000) {
    this.closing = true;
    if (!this.worker || this.exited) return;
    const closed = new Promise((r) => { this._closed = r; });
    this.worker.postMessage({ t: 'close', forceMs });
    await Promise.race([closed, sleep(forceMs + 2000)]);
    await this.worker.terminate().catch(() => {});
  }
}
