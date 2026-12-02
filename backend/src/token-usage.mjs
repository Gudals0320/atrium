// P415: 토큰 사용량 대시보드(설정 › 토큰 사용량)의 판 쪽. 이 PC의 하네스 기록에서 하네스 → 모델마다 쓴 토큰을 센다.
// 위 막대의 구독 사용량(usage.mjs: 한도 창 %)과 다른 것이다(쓴 양). 네트워크는 부르지 않고 하네스 기록은 읽기만 한다.
// - 무겁지 않게: 읽기·집계는 worker thread(token-usage-worker.mjs)가 하고 주 스레드는 결과만 받는다. 파일마다 읽은 끝을 캐시
//   (<데이터 폴더>/token-usage.json)에 두어 늘어난 만큼만 읽는다. 창이 쪽을 열 때(tokens.get)와 열려 있는 동안 그 간격으로만 고친다(판이 스스로 돌지 않는다).
//   쪽을 닫으면(tokens.close), 쪽을 연 창이 사라지면(tokens.get이 TOKENS_LEASE_MS 동안 없음), 판이 끝나면 worker를 파일 사이에서 멈춘다.
// - 이 PC 실측(2026-12-01, 기록 약 5,000개·약 20GB, 개발용 판): 처음 약 70초(worker CPU 약 53초), 그동안 주 스레드 지연 p99 33ms·최대 60ms, 캐시 6MB.
// - 시험 판(ATRIUM_CLAUDE_PROJECTS로 대화 기록을 따로 준 판)과 단위 시험은 ATRIUM_TOKENS_ROOT(가짜 홈)를 주지 않으면 아무 기록도 읽지 않는다(실제 기록을 읽지 않게).
//   ATRIUM_TOKENS=none이면 끄고, real이면 시험 판에서도 실제 기록을 읽는다(실측). 개발용 판은 ATRIUM_TOKENS_PACE=<일 ms>,<쉼 ms>로 읽기 빠르기를 바꾼다(시험)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { codexHomeOf } from './codex-models.mjs';
import { hermesHomeOf } from './hermes.mjs';
import { dshHomeOf } from './dsh.mjs';
import { agyHomeOf } from './harness.mjs';

export const TOKENS_MIN_AGE_MS = 50 * 1000; // 이보다 새 값이면 다시 읽지 않는다(창은 열려 있는 동안 60초마다 묻는다)
export const TOKENS_TIMEOUT_MS = 10 * 60 * 1000;
export const TOKENS_LEASE_MS = 150 * 1000; // 이만큼 tokens.get이 없으면(쪽을 연 창이 닫혔거나 끊김) 고치던 것을 멈춘다
// P435: ChatGPT 계정 합계(codex app-server account/usage/read)는 쪽을 열 때 값이 이보다 낡았으면 한 번 묻는다(실패해도 같은 간격 뒤에 다시)
export const TOKENS_ACCOUNT_MAX_AGE_MS = 10 * 60 * 1000;

// P435: 계정 합계를 물을 Codex 명령 | null(묻지 않음). ATRIUM_TOKENS_ACCOUNT=none이면 끄고, 다른 값이면 그 명령(시험용 가짜).
//   그 밖에는 실제 기록을 읽는 판(가짜 홈·시험 판이 아님)에서 사용량 탐침(usageProbe)이 켜져 있을 때만 Codex 명령(usageCodexCommand 또는 codex)
export function tokenAccountOf(cfg = {}, env = process.env, homes = undefined) {
  const v = env.ATRIUM_TOKENS_ACCOUNT;
  if (v === 'none') return null;
  if (v) return v;
  const h = homes === undefined ? tokenHomesOf(cfg, env) : homes;
  if (!h || env.ATRIUM_TOKENS_ROOT || cfg.usageProbe === false) return null;
  return cfg.usageCodexCommand || 'codex';
}

// 가짜 홈(root) 아래 하네스 기록 자리. 실제 홈과 같은 꼴(Hermes는 .hermes)
export function tokenHomesUnder(root) {
  return {
    claude: [path.join(root, '.claude', 'projects')], claudeStats: path.join(root, '.claude', 'stats-cache.json'), codex: path.join(root, '.codex'), agy: path.join(root, '.gemini', 'antigravity-cli'),
    omo: path.join(root, '.omo', 'agent', 'sessions'), pi: path.join(root, '.pi', 'agent', 'sessions'),
    opencode: path.join(root, '.local', 'share', 'opencode', 'opencode.db'), hermes: path.join(root, '.hermes'), dsh: path.join(root, '.dsh'),
  };
}
// 판 설정·env → 읽을 자리 | null(읽지 않음)
export function tokenHomesOf(cfg = {}, env = process.env) {
  const E = (n) => env['ATRIUM_' + n];
  if (E('TOKENS') === 'none') return null;
  if (E('TOKENS_ROOT')) return tokenHomesUnder(path.resolve(E('TOKENS_ROOT')));
  if ((E('CLAUDE_PROJECTS') || env.NODE_TEST_CONTEXT) && E('TOKENS') !== 'real') return null; // real: 시험 판에서도 실제 기록을 읽는다(실측용, 읽기만)
  const home = os.homedir();
  const xdg = env.XDG_DATA_HOME ? path.resolve(env.XDG_DATA_HOME) : path.join(home, '.local', 'share');
  return {
    claude: [path.join(env.CLAUDE_CONFIG_DIR || path.join(home, '.claude'), 'projects')],
    claudeStats: path.join(env.CLAUDE_CONFIG_DIR || path.join(home, '.claude'), 'stats-cache.json'), // P432: Claude Code /stats의 집계 파일(합계 안내 한 줄에만 쓴다)
    codex: codexHomeOf(env), agy: cfg.agyHome || agyHomeOf(env),
    omo: cfg.omoSessionsDir || path.join(home, '.omo', 'agent', 'sessions'),
    pi: path.join(env.PI_CODING_AGENT_DIR ? path.resolve(env.PI_CODING_AGENT_DIR) : path.join(home, '.pi', 'agent'), 'sessions'),
    opencode: path.join(xdg, 'opencode', 'opencode.db'), hermes: hermesHomeOf(env), dsh: dshHomeOf(env),
  };
}

// P432: Claude Code /stats 집계 파일(stats-cache.json) → { sum, in, out, cr, cw, first, upTo } | null(없거나 읽지 못함).
//   /stats는 대화 기록의 assistant 줄마다 usage를 더한다(claude.exe 2.1.333 실측: message.id로 겹침을 빼지 않는다). Claude Code는 응답 하나를
//   내용 조각마다 한 줄씩(같은 usage로) 쓰므로 응답마다 한 번 세는 판 합(token-usage-read.mjs foldClaude)보다 크다(이 PC 2026-12-02 약 2.8배).
//   판 합에 섞지 않고 쪽의 안내 한 줄에만 보인다. modelUsage의 네 토큰 칸 합, firstSessionDate·lastComputedDate의 날짜만 읽는다
export function readClaudeStats(file, readFile = (f) => fs.readFileSync(f, 'utf8')) {
  if (!file) return null;
  let o; try { o = JSON.parse(readFile(file)); } catch { return null; }
  if (!o || typeof o !== 'object' || !o.modelUsage || typeof o.modelUsage !== 'object' || Array.isArray(o.modelUsage)) return null;
  const n = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);
  const r = { sum: 0, in: 0, out: 0, cr: 0, cw: 0 };
  for (const [model, u] of Object.entries(o.modelUsage)) {
    if (!u || typeof u !== 'object' || model in Object.prototype) continue;
    r.in += n(u.inputTokens); r.out += n(u.outputTokens); r.cr += n(u.cacheReadInputTokens); r.cw += n(u.cacheCreationInputTokens);
  }
  r.sum = r.in + r.out + r.cr + r.cw;
  if (!r.sum) return null;
  const day = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);
  return { ...r, first: day(o.firstSessionDate), upTo: day(o.lastComputedDate) };
}

export class TokenUsage {
  // o: { dataDir, homes(null이면 읽지 않음), broadcast(사건, 값), log, minAgeMs, leaseMs, worker: false면 같은 스레드(시험), sliceMs·pauseMs(시험),
  //      account: () => Promise<계정 합계 | null>(P435, 없으면 묻지 않음), accountMaxAgeMs }
  constructor(o = {}) {
    this.cacheFile = path.join(o.dataDir || '.', 'token-usage.json');
    this.homes = o.homes || null;
    this.broadcast = o.broadcast || (() => {});
    this.log = o.log || (() => {});
    this.minAgeMs = o.minAgeMs ?? TOKENS_MIN_AGE_MS;
    this.leaseMs = o.leaseMs ?? TOKENS_LEASE_MS;
    this.useWorker = o.worker !== false;
    this.pace = { sliceMs: o.sliceMs, pauseMs: o.pauseMs };
    this.claudeStats = null; this.claudeStatsSig = null; // P432: Claude Code /stats 합(쪽을 열 때와 열려 있는 동안 tokens.get마다 파일이 바뀌었으면 다시 읽는다)
    this.view = null; this.at = 0; this.ms = null; this.files = 0; this.error = null; this.partial = false; this.stats = null;
    this.scanning = null; this.progress = null; this.worker = null; this.lastProgressAt = 0; this.wantedAt = 0; this.leaseTimer = null; this.stopFlag = false;
    this.accountFn = o.account || null; this.accountMaxAgeMs = o.accountMaxAgeMs ?? TOKENS_ACCOUNT_MAX_AGE_MS;
    this.account = null; this.accountTriedAt = 0; this.accountBusy = null;
  }
  // P435: 계정 합계를 낡았을 때만 묻는다. 실패는 조용히(값이 없으면 창이 줄을 숨긴다, 있던 값은 둔다). 끝나면 tokens.updated
  askAccount(force = false) {
    if (!this.accountFn || this.accountBusy) return this.accountBusy;
    if (!force && Date.now() - this.accountTriedAt < this.accountMaxAgeMs) return null;
    this.accountTriedAt = Date.now();
    this.accountBusy = Promise.resolve().then(() => this.accountFn()).then((v) => {
      if (v && Array.isArray(v.daily)) { this.account = v; this.broadcast('tokens.updated', this.status()); }
    }, () => {}).finally(() => { this.accountBusy = null; });
    return this.accountBusy;
  }
  // 창에 줄 값. partial: 고치는 중의 중간 합(최근 파일부터 읽은 데까지)
  status() {
    return { on: !!this.homes, claudeStats: this.claudeStats, at: this.at || null, ms: this.ms, files: this.files, scanning: !!this.scanning, progress: this.scanning ? this.progress : null, partial: this.partial, error: this.error, stats: this.stats, view: this.view, account: this.account };
  }
  // tokens.get: 창이 쪽을 열 때와 열려 있는 동안 60초마다. 값이 낡았으면 고치기를 시작하고 지금 값을 곧바로 준다(끝나면 tokens.updated). p.refresh면 낡지 않아도
  get(p = {}) {
    this.wantedAt = Date.now();
    this.askAccount(!!p.refresh && Date.now() - this.accountTriedAt > 60000); // P435: 새로 고침은 1분에 한 번까지 계정도 다시
    this.readStats();
    if (this.homes && !this.scanning && (p.refresh || !this.at || this.partial || Date.now() - this.at > this.minAgeMs)) this.scan().catch(() => {});
    return this.status();
  }
  // P432: stats-cache.json을 읽는다(크기·시각이 그대로면 다시 읽지 않는다). 파일이 없어지면 null(안내 줄이 사라진다)
  readStats() {
    const f = this.homes && this.homes.claudeStats;
    let st = null; if (f) { try { st = fs.statSync(f); } catch { st = null; } }
    if (!st) { this.claudeStats = null; this.claudeStatsSig = null; return null; }
    const sig = st.size + ':' + st.mtimeMs;
    if (sig !== this.claudeStatsSig) { this.claudeStats = readClaudeStats(f); this.claudeStatsSig = sig; }
    return this.claudeStats;
  }
  // tokens.close: 창이 쪽을 닫았다. 고치는 중이면 깔끔하게 멈춘다(읽은 데까지는 캐시에 남아 다음에 이어 읽는다)
  close() { return this.halt('closed'); }
  scan() {
    if (!this.homes) return Promise.resolve(this.status());
    if (this.scanning) return this.scanning;
    const t0 = Date.now();
    this.progress = { done: 0, total: 0 }; this.stopFlag = false;
    // 고치는 동안 판 주 스레드가 막힌 정도(event loop delay)를 잰다(로그와 stats)
    let loop = null; try { loop = monitorEventLoopDelay({ resolution: 20 }); loop.enable(); } catch { loop = null; }
    if (!this.wantedAt) this.wantedAt = t0;
    // 쪽을 연 창이 사라졌으면(창을 닫음·끊김: tokens.get이 leaseMs 동안 없음) 멈춘다
    this.leaseTimer = setInterval(() => { if (Date.now() - this.wantedAt > this.leaseMs) this.halt('no viewer'); }, Math.min(30000, Math.max(1000, this.leaseMs / 3)));
    if (this.leaseTimer.unref) this.leaseTimer.unref();
    const finish = (m) => {
      clearInterval(this.leaseTimer); this.leaseTimer = null;
      let lag = null; if (loop) { loop.disable(); lag = { p99Ms: Math.round(loop.percentile(99) / 1e5) / 10, maxMs: Math.round(loop.max / 1e5) / 10 }; }
      this.scanning = null; this.worker = null; this.progress = null;
      if (m && m.type === 'done') {
        this.view = m.view; this.ms = m.ms; this.files = m.files; this.error = null; this.partial = !!m.stopped;
        if (!m.stopped) this.at = Date.now();
        this.stats = { wallMs: Date.now() - t0, cpuMs: m.cpuMs ?? null, heapPeakMB: m.heapPeakMB ?? null, rssPeakMB: m.rssPeakMB ?? null, done: m.done, files: m.files, stopped: !!m.stopped, loop: lag };
        if (Date.now() - t0 > 5000 || m.stopped) this.log('token usage: ' + (m.stopped ? 'stopped after ' + m.done + '/' : 'scanned ') + m.files + ' files in ' + (Date.now() - t0) + 'ms, worker cpu ' + m.cpuMs + 'ms, heap peak ' + m.heapPeakMB + 'MB, main loop delay p99 ' + (lag && lag.p99Ms) + 'ms max ' + (lag && lag.maxMs) + 'ms');
      } else { this.error = (m && m.error) || 'failed'; this.at = Date.now(); this.log('token usage failed: ' + this.error); }
      this.broadcast('tokens.updated', this.status());
    };
    const onProgress = (p) => {
      this.progress = { done: p.done, total: p.total };
      if (Date.now() - this.lastProgressAt < 500 && p.done !== p.total) return;
      this.lastProgressAt = Date.now();
      this.broadcast('tokens.progress', { done: p.done, total: p.total });
    };
    const onPartial = (view, p) => { this.view = view; this.partial = true; this.progress = { done: p.done, total: p.total }; this.broadcast('tokens.updated', this.status()); };
    if (!this.useWorker) {
      this.scanning = (async () => {
        const { scanAll, viewOf } = await import('./token-usage-read.mjs');
        const fs = await import('node:fs');
        let cache = null; try { cache = JSON.parse(fs.readFileSync(this.cacheFile, 'utf8')); } catch {}
        try {
          const r = await scanAll(cache, this.homes, { onProgress, onPartial: (c, p) => onPartial(viewOf(c), p), shouldStop: () => this.stopFlag, sliceMs: this.pace.sliceMs ?? 200, pauseMs: this.pace.pauseMs ?? 0 });
          fs.mkdirSync(path.dirname(this.cacheFile), { recursive: true }); fs.writeFileSync(this.cacheFile, JSON.stringify(r.cache));
          finish({ type: 'done', view: viewOf(r.cache), files: r.files, done: r.done, ms: r.ms, stopped: r.stopped });
        } catch (e) { finish({ type: 'error', error: String((e && e.message) || e) }); }
        return this.status();
      })();
      return this.scanning;
    }
    this.scanning = new Promise((resolve) => {
      let ended = false;
      const w = new Worker(new URL('./token-usage-worker.mjs', import.meta.url), { workerData: { homes: this.homes, cacheFile: this.cacheFile, now: Date.now(), ...(this.pace.sliceMs != null ? { sliceMs: this.pace.sliceMs } : {}), ...(this.pace.pauseMs != null ? { pauseMs: this.pace.pauseMs } : {}) } });
      this.worker = w;
      const timer = setTimeout(() => { if (!ended) { ended = true; w.terminate().catch(() => {}); finish({ type: 'error', error: 'timeout' }); resolve(this.status()); } }, TOKENS_TIMEOUT_MS);
      if (timer.unref) timer.unref();
      const end = (m) => { if (ended) return; ended = true; clearTimeout(timer); finish(m); resolve(this.status()); };
      w.on('message', (m) => {
        if (m.type === 'progress') onProgress(m);
        else if (m.type === 'partial') { if (!ended) onPartial(m.view, m); }
        else { end(m); w.terminate().catch(() => {}); }
      });
      w.on('error', (e) => end({ type: 'error', error: String((e && e.message) || e) }));
      w.on('exit', (code) => end({ type: 'error', error: 'worker exit ' + code }));
    });
    return this.scanning;
  }
  // 고치는 중이면 다음 파일 사이에서 멈추게 하고(캐시를 쓰고 끝남) 끝나기를 기다린다. waitMs 안에 끝나지 않으면 끊는다
  async halt(why = 'stop', waitMs = 5000) {
    if (!this.scanning) return this.status();
    this.stopFlag = true;
    const w = this.worker;
    if (w) { try { w.postMessage({ type: 'stop' }); } catch {} }
    const p = this.scanning;
    let to = null;
    const timeout = new Promise((r) => { to = setTimeout(r, waitMs); if (to.unref) to.unref(); });
    await Promise.race([p, timeout]);
    clearTimeout(to);
    if (this.scanning && w) { this.log('token usage: worker did not stop (' + why + '), terminating'); await w.terminate().catch(() => {}); }
    return this.status();
  }
  stop() { return this.halt('board stop', 3000); }
}
