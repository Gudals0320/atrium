// P69 앱 안 업데이트(백엔드 쪽): 새 릴리즈 확인(뜰 때와 몇 시간마다, 판 설정 updateCheck), 받기·준비(update.mjs), 바꾸기 시작(update-swap.mjs).
// - 확인 결과와 마지막 확인 시각, 마지막 바꾸기 결과는 판 기록(meta 'update')에 둔다. 바뀌면 update.state 이벤트로 창·트레이·웹 화면에 알린다.
// - 업데이트는 사람이 누를 때만 한다(창의 설정 › 일반 › 업데이트, 트레이 메뉴, atrium update). 원격 기기(웹 화면)는 보기만 한다.
// - 바꾸기: update.restart 이벤트를 보내 창(Electron main)이 update.leaving으로 PID를 알리고 끝나게 한 뒤, 바꾸기 프로세스를 떼어 띄우고 이 백엔드만 끝난다.
//   터미널 서버는 끄지 않는다. 바꾸기 프로세스가 새 백엔드를 띄우고, 건강 확인을 통과하지 못하면 옛 버전으로 돌린다.
// - P70 채널(판 설정 updateChannel, stable|dev): 확인 결과에 채널을 남기고, 지금 채널과 다른 채널의 결과는 보이지도 알리지도 않는다. 채널을 바꾸면 곧바로 다시 확인한다.
//   알림은 지금 버전보다 높을 때만이라 dev 빌드에서 stable로 돌리면 더 높은 정식 릴리즈가 나올 때까지 조용하다(내려가지 않는다).
//   update.check·update.apply의 { channel }은 그 한 번만 다른 채널로 본다(atrium update --channel). 그 결과는 판 기록에 두지 않는다.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { BACKEND_ROOT, envVar } from './config.mjs';
import * as U from './update.mjs';
import { boardLangOfBackend, langOf } from './lang.mjs';
import { makeT } from './texts/index.mjs';
import { TEXTS } from './texts/update.mjs';

const t = makeT(TEXTS, 'update');

export const CHECK_EVERY_MS = 6 * 3600 * 1000; // 몇 시간마다
export const FIRST_CHECK_MS = 20000; // 뜬 뒤 이만큼 기다렸다가 처음 확인한다(창을 켤 때)
export const LEAVE_WAIT_MS = 1500; // update.restart 뒤 창들이 PID를 알릴 시간
export const PRUNE_START_MS = 30000; // P403: 뜬 뒤 이만큼 기다렸다가 반쯤 남은 옛 버전 폴더를 지운다(바꾸기 프로세스가 끝날 틈)
export const HEALTH_MS = 120000; // 새 백엔드가 이 안에 건강 확인을 통과해야 한다. P400: 큰 판은 뜨는 데 40초를 넘겼다(60초에서 늘림, 그동안 hook은 앞문이 받는다)
const apiError = (code, message) => Object.assign(new Error(message), { code });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function attachUpdater(b, opts) { return new Updater(b, opts); }

// 다시 띄울 창에 넘길 인자: 개발용 판의 --dev와 시험의 --remote-debugging-port만
export function relaunchArgsOf(args, profile) {
  if (!Array.isArray(args)) return [];
  return args.map(String).filter((a) => a === '--dev' || (profile === 'dev' && /^--remote-debugging-port=\d{2,5}$/.test(a))).slice(0, 4);
}

export class Updater {
  constructor(b, { fetchJson = U.httpGetJson, prepare = U.prepareRelease, verify = U.verifyRoot, spawnSwap = null, exit = (code) => process.exit(code), codeRoot = path.resolve(BACKEND_ROOT, '..'), env = process.env, checkMs, firstCheckMs, leaveWaitMs = LEAVE_WAIT_MS, timers = true, lang = null } = {}) {
    this.b = b;
    // P422: 오류·확인 글의 언어. lang(값 또는 함수)을 주지 않으면 판 설정 language(en 기본)
    this.langOpt = lang; this.fetchJson = fetchJson; this.prepare = prepare; this.verify = verify; this.exit = exit; this.leaveWaitMs = leaveWaitMs;
    this.spawnSwap = spawnSwap || ((file, job) => this.defaultSpawnSwap(file, job));
    this.codeRoot = codeRoot;
    this.dir = U.installDirOf(env);
    this.apiUrl = U.updateApiOf(env);
    this.running = U.runningVersion(codeRoot, this.dir);
    this.healthMs = Number(envVar('UPDATE_HEALTH_MS', env) || HEALTH_MS);
    this.checkMs = checkMs ?? Number(envVar('UPDATE_CHECK_MS', env) || CHECK_EVERY_MS);
    this.logFile = path.join(b.cfg.logDir, 'update.log');
    this.job = null; // { kind, phase: prepare|restarting|failed, step, to, error, startedAt, bytes }
    this.leaving = [];
    this.checking = null;
    this.noteResult();
    this.handlers = {
      'update.status': () => this.view(),
      'update.check': (p) => (p && p.channel ? this.checkOnce(p.channel) : this.check('manual')),
      'update.apply': (p, c) => this.apply(p || {}, c),
      'update.leaving': (p, c) => this.leave(p || {}, c),
    };
    if (timers) {
      this.firstTimer = setTimeout(() => this.autoCheck('start'), firstCheckMs ?? Number(envVar('UPDATE_FIRST_CHECK_MS', env) || FIRST_CHECK_MS));
      this.timer = setInterval(() => this.autoCheck('timer'), this.checkMs);
      this.pruneTimer = setTimeout(() => this.pruneLeftovers(), Number(envVar('UPDATE_PRUNE_START_MS', env) || PRUNE_START_MS));
      if (this.pruneTimer.unref) this.pruneTimer.unref();
      // 뜬 직후 바꾸기 결과가 생기면 알린다(이 백엔드가 바꾸기 프로세스가 띄운 것일 때)
      this.resultTimers = [1000, 3000, 8000, 20000].map((ms) => setTimeout(() => { if (this.noteResult()) this.broadcast(); }, ms));
    }
  }
  // P403: 설치 판이면 지난 업데이트가 지우지 못한 옛 버전 폴더를 지운다(update.mjs pruneOnStart). 개발용 판이 실제 설치 폴더를 보면 하지 않는다
  pruneLeftovers() {
    if (!this.running.installed || this.job || !U.installAllowed(this.b.cfg, this.dir).ok) return null;
    try {
      const r = U.pruneOnStart(this.dir, { running: this.running.tag });
      if (r.skipped || r.removed.length || r.failed.length) this.log(`prune on start ${JSON.stringify(r)}`);
      return r;
    } catch (e) { this.log(`prune on start failed ${e.message}`); return { error: e.message }; }
  }
  lang() { try { const v = typeof this.langOpt === 'function' ? this.langOpt() : this.langOpt; return v ? langOf(v) : boardLangOfBackend(this.b); } catch { return 'en'; } }
  stop() { clearTimeout(this.firstTimer); clearTimeout(this.pruneTimer); clearInterval(this.timer); for (const t of this.resultTimers || []) clearTimeout(t); }
  log(...a) { const line = `${new Date().toISOString()} ${a.join(' ')}`; try { fs.mkdirSync(path.dirname(this.logFile), { recursive: true }); fs.appendFileSync(this.logFile, line + '\n'); } catch {} }

  settings() { return (this.b.features && this.b.features.settings.get()) || this.b.store.getMeta('settings') || {}; }
  enabled() { return this.settings().updateCheck !== false; }
  channel() { return U.channelOf(this.settings().updateChannel); }
  meta() { return this.b.store.getMeta('update') || {}; }
  putMeta(patch) { const m = { ...this.meta(), ...patch }; this.b.store.setMeta('update', m); return m; }
  broadcast() { this.b.api.broadcast('update.state', this.view()); }
  // 확인 결과(채널, latest, checkedAt, error)가 지금 채널의 것인가. P69의 결과(채널 없음)는 stable로 본다
  fresh(rec, ch = this.channel()) { return !!rec && (rec.channel || 'stable') === ch; }
  view(rec = null, ch = null) {
    this.noteResult(); // 바꾸기 프로세스는 새 백엔드가 뜬 뒤에 결과를 쓴다. 창이 붙어 물을 때 읽는다
    const m = this.meta();
    const channel = ch || this.channel();
    const r = rec || (this.fresh(m, channel) ? m : {}); // 다른 채널의 결과는 보이지 않는다(아직 확인하지 않은 것으로)
    const cur = U.readCurrent(this.dir);
    const latest = r.latest ? { tag: r.latest.tag, version: r.latest.version, name: r.latest.name, url: r.latest.url, notes: r.latest.notes, publishedAt: r.latest.publishedAt, prerelease: !!r.latest.prerelease } : null;
    const available = !!(latest && this.running.version && U.compareVersions(latest.version, this.running.version) > 0);
    const allowed = U.installAllowed(this.b.cfg, this.dir);
    return {
      current: { version: this.running.version, tag: this.running.tag, installed: this.running.installed, prerelease: !!(U.parseVersion(this.running.version) || { pre: [] }).pre.length },
      channel, latest, available, checkedAt: r.checkedAt || null, error: r.error || null, enabled: this.enabled(),
      installDir: this.dir,
      allowed: allowed.ok, job: this.job, lastResult: m.lastResult || null,
    };
  }
  // 바꾸기 프로세스가 남긴 결과(last-update.json)를 판 기록에 옮긴다. 창은 처음 보는 결과를 한 번 알린다
  noteResult() {
    const r = U.readResult(this.dir);
    if (!r || !r.at) return false;
    const m = this.meta();
    if (m.lastResult && m.lastResult.at === r.at) return false;
    this.putMeta({ lastResult: r });
    try { this.b.store.addEvent(null, 'update_result', r); } catch {}
    this.log(`swap result ${JSON.stringify(r)}`);
    return true;
  }

  async autoCheck(reason) {
    if (!this.enabled() || this.job) return;
    await this.check(reason).catch(() => {});
  }
  // 채널 하나를 확인한 결과(판 기록에 둘 꼴). 던지지 않는다
  async fetchRecord(channel) {
    const rec = { channel, checkedAt: null, latest: null, error: null };
    try {
      rec.latest = await U.fetchLatest(this.fetchJson, this.apiUrl, channel, this.lang());
      if (!rec.latest) rec.error = 'no_release';
    } catch (e) { rec.error = e.code === 'no_release' ? 'no_release' : String(e.message || e).slice(0, 300); }
    rec.checkedAt = Date.now();
    return rec;
  }
  // 지금 채널을 확인해 판 기록에 둔다. 같은 채널의 확인이 돌고 있으면 그것을 기다리고, 다른 채널의 것이 돌고 있으면 끝난 뒤 다시 확인한다
  check(reason = 'manual') {
    const channel = this.channel();
    if (this.checking && this.checkingChannel === channel) return this.checking;
    const before = this.checking || Promise.resolve();
    const run = before.catch(() => {}).then(async () => {
      const ch = this.channel(); // 기다리는 동안 또 바뀌었으면 마지막 채널로
      const rec = await this.fetchRecord(ch);
      if (ch === this.channel()) this.putMeta({ channel: rec.channel, checkedAt: rec.checkedAt, latest: rec.latest, error: rec.error }); // 그사이 채널이 바뀌었으면 결과를 버린다
      const v = this.view();
      this.log(`check ${reason} channel=${ch} current=${v.current.version} latest=${v.latest && v.latest.tag} available=${v.available}${v.error ? ` error=${v.error}` : ''}`);
      this.broadcast();
      return v;
    });
    this.checking = run; this.checkingChannel = channel;
    run.finally(() => { if (this.checking === run) { this.checking = null; this.checkingChannel = null; } }).catch(() => {});
    return run;
  }
  // 그 한 번만 다른 채널로 확인한다(atrium update --check --channel). 판 기록에 두지 않는다
  async checkOnce(channel) {
    const ch = U.channelOf(channel);
    if (ch === this.channel()) return this.check('manual');
    const rec = await this.fetchRecord(ch);
    this.log(`check once channel=${ch} latest=${rec.latest && rec.latest.tag}${rec.error ? ` error=${rec.error}` : ''}`);
    return { ...this.view(rec, ch), once: true };
  }
  // 판 설정의 채널이 바뀌었다(backend.mjs settings.set). 앞 채널의 결과는 view가 이미 감춘다. 지금 상태를 알리고 다시 확인한다
  channelChanged() {
    this.log(`channel → ${this.channel()}`);
    this.broadcast();
    return this.check('channel').catch(() => {});
  }

  guard(c) {
    if (c && c.auth && c.auth.kind !== 'local') throw apiError('forbidden', 'only the board on this PC can update');
    const lang = this.lang();
    const ok = U.installAllowed(this.b.cfg, this.dir, lang);
    if (!ok.ok) throw apiError(ok.reason, ok.message);
    if (this.job && this.job.phase !== 'failed') throw apiError('update_busy', t(lang, 'busy'));
  }
  setJob(patch) { this.job = { ...(this.job || {}), ...patch, at: Date.now() }; this.broadcast(); }

  async apply(p, c) {
    this.guard(c);
    let rel = null, v;
    if (p.channel && U.channelOf(p.channel) !== this.channel()) {
      // 그 한 번만 다른 채널(atrium update --channel)
      const rec = await this.fetchRecord(U.channelOf(p.channel));
      v = this.view(rec, rec.channel); rel = rec.latest;
    } else {
      v = this.view();
      if (!v.available) v = await this.check('apply');
      const m = this.meta();
      rel = this.fresh(m) ? m.latest : null;
    }
    if (!v.available || !rel) throw apiError('no_update', t(this.lang(), 'noUpdate', { current: v.current.version, channel: v.channel }));
    if (!p.confirm) return { needsConfirm: true, to: v.latest.tag, channel: v.channel, message: t(this.lang(), 'confirm', { tag: v.latest.tag, channel: v.channel }) };
    this.job = null;
    this.setJob({ kind: 'update', phase: 'prepare', step: 'download', to: rel.tag, error: null, startedAt: Date.now() });
    this.runUpdate(rel).catch(() => {});
    return { started: true, to: rel.tag };
  }
  async runUpdate(rel) {
    this.log(`update start ${this.running.version} → ${rel.tag}`);
    try {
      const protocol = this.b.termCompat && this.b.termCompat.ok ? this.b.termCompat.protocol : null;
      const r = await this.prepare({ dir: this.dir, release: rel, apiUrl: this.apiUrl, protocol, lang: this.lang(), step: (step, d) => { this.log(`step ${step}${d ? ` ${JSON.stringify(d)}` : ''}`); this.setJob({ step, part: null, bytes: null, ...(d || {}) }); }, log: (l) => this.log(l) });
      await this.prefetchHc(r.root);
      await this.swap({ kind: 'update', toRoot: r.root, to: { tag: rel.tag, version: rel.version }, currentAfter: { current: rel.tag, switchedAt: Date.now() } });
    } catch (e) {
      this.log(`update failed ${e.stack || e.message}`);
      this.setJob({ phase: 'failed', error: String(e.message || e).slice(0, 500) });
    }
  }

  // P117: 새 버전이 고정한 herdr-core를 바꾸기 전에 미리 받아 둔다(판 데이터의 hc\cache). 새 백엔드는 받지 않고 그것으로 올린다.
  // P1-14: 주 백엔드 프로세스 안에서 새 버전의 pin.mjs를 동적 import하지 않고, childEnv()가 적용된 격리 자식 프로세스에서 실행한다.
  async prefetchHc(root) {
    const dataDir = this.b.cfg && this.b.cfg.dataDir;
    const file = path.join(root, 'backend', 'src', 'hc', 'pin.mjs');
    if (!dataDir || !fs.existsSync(file)) return null;
    try {
      const script = [
        'import fs from "node:fs";',
        'import path from "node:path";',
        'import { pathToFileURL } from "node:url";',
        'const [file, dataDir] = process.argv.slice(1);',
        'const mod = await import(pathToFileURL(file).href);',
        'if (!mod.HC_PIN || typeof mod.prefetchHc !== "function") { console.log(JSON.stringify(null)); process.exit(0); }',
        'let have = null; try { have = fs.readFileSync(path.join(dataDir, "hc", "bin", "VERSION"), "utf8").trim(); } catch {}',
        'if (have === mod.HC_PIN.version) { console.log(JSON.stringify({ skipped: "installed", version: have })); process.exit(0); }',
        'const r = await mod.prefetchHc({ dataDir, pin: mod.HC_PIN, log: (l) => console.error(l) });',
        'console.log(JSON.stringify({ version: mod.HC_PIN.version, ...r }));',
      ].join('\n');
      this.setJob({ step: 'verify', part: 'herdr-core' });
      const res = await U.run(process.execPath, ['--input-type=module', '-e', script, file, dataDir], {
        cwd: path.join(root, 'backend'),
        env: U.childEnv(),
        timeoutMs: 120_000,
        onLine: (l) => this.log(l),
        lang: this.lang(),
      });
      const last = res.out.trim().split(/\r?\n/).pop();
      const r = last ? JSON.parse(last) : null;
      if (r && r.version && !r.skipped) this.log(`hc ${r.version} ready for the new version (${r.cached ? 'cached' : 'downloaded'})`);
      return r;
    } catch (e) { this.log(`hc prefetch failed (update goes on): ${e.code || ''} ${e.message}`); return { error: e.message }; }
  }

  // 창(Electron main)이 끝나기 전에 PID와 다시 띄울 때 쓸 인자를 알린다(이 PC의 로컬 연결만 허용)
  leave(p, c) {
    if (c && c.auth && c.auth.kind !== 'local') throw apiError('forbidden', 'only the board on this PC can update');
    const pid = Number(p.pid);
    this.leaving.push({ pid: Number.isInteger(pid) && pid > 0 ? pid : null, args: relaunchArgsOf(p.args, this.b.cfg.profile) });
    this.log(`window leaving pid=${p.pid}`);
    return { ok: true };
  }

  async swap({ kind, toRoot, to, currentAfter }) {
    this.setJob({ phase: 'restarting', step: null });
    this.leaving = [];
    this.b.api.broadcast('update.restart', { kind, from: { tag: this.running.tag, version: this.running.version }, to });
    await sleep(this.leaveWaitMs);
    const job = {
      kind, installDir: this.dir, fromRoot: this.codeRoot, toRoot, toInstalled: path.dirname(path.resolve(toRoot)).toLowerCase() === this.dir.toLowerCase(),
      from: { tag: this.running.tag, version: this.running.version }, to,
      currentBefore: U.readCurrent(this.dir), currentAfter,
      waitPids: [process.pid, ...this.leaving.map((x) => x.pid).filter(Boolean)], oldBackendPid: process.pid,
      relaunch: this.leaving.length > 0, relaunchArgs: (this.leaving.find((x) => x.args.length) || { args: [] }).args,
      healthMs: this.healthMs, nodePath: process.execPath, lang: this.lang(), profileArgv: this.b.cfg.profile === 'dev' ? ['--dev'] : [], logFile: this.logFile,
    };
    const file = path.join(this.dir, U.JOB_FILE);
    fs.mkdirSync(this.dir, { recursive: true });
    fs.writeFileSync(file, JSON.stringify(job, null, 2));
    this.log(`swap ${kind} → ${to.tag} relaunch=${job.relaunch} wait=${JSON.stringify(job.waitPids)}`);
    this.spawnSwap(file, job);
    try { this.b.store.addEvent(null, 'update_swap', { kind, from: job.from, to }); } catch {}
    // 이 백엔드만 끝낸다(터미널 서버는 그대로). 바꾸기 프로세스가 새 백엔드를 띄운다
    setTimeout(() => this.b.stop('update').catch(() => {}).then(() => this.exit(0)), 50);
    return { swapping: true };
  }
  defaultSpawnSwap(file) {
    const p = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(BACKEND_ROOT, 'src', 'update-swap.mjs'), file], { cwd: this.dir, env: U.cleanEnv(process.env), detached: true, stdio: 'ignore', windowsHide: true });
    p.on('error', (e) => this.log(`swap spawn error ${e.message}`));
    p.unref();
  }
}
