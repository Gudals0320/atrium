// P359: 판 중계기(auth relay) 관리. 구독 한도가 바닥날 때 새 워커만 API 키 과금으로 띄우는 런처 "Claude Code (API)"를 받친다.
// - 키: P444부터 판 키 보관함(key-vault.mjs)의 ANTHROPIC_API_KEY(<데이터 폴더>/keys/ANTHROPIC_API_KEY.bin, DPAPI 암호문)다. 보관함이 없을 때(시험)만 옛 자리 auth-relay/key.bin.
//   판은 키를 돌려주지 않는다(있음/없음만). 푸는 것은 중계기 자식 프로세스뿐이다(auth-relay-child.mjs). 중계기는 판 환경 변수의 키를 읽지 않는다(보관함만).
// - 중계기: 판이 node로 띄우는 자식. 127.0.0.1의 포트 하나, 경로 앞머리 비밀(같은 PC의 다른 프로그램이 마음대로 쓰지 못하게).
//   처음 API 런처를 띄울 때 뜨고, 판이 꺼지면 함께 끈다. 갑자기 죽으면 다시 띄우고 알린다(1분에 3번까지).
//   포트·비밀은 relay.json에 두어 판을 다시 켜도 세션 설정 파일의 주소가 그대로 맞는다. 포트가 막히면 새 포트로 띄우고 onMoved로 알린다.
// - 요청 기록: requests.jsonl(시각, 경로, 상태, 모델, 입력·출력·캐시 토큰(P361: 1시간 캐시 쓰기 cacheW1h), 세션). 머리글·본문·키는 남기지 않는다.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { RELAY_PLACEHOLDER, relayUrl, newSecret, SECRET_RE, keyOk } from './auth-relay-core.mjs';
import { protect as dpapiProtect } from './dpapi.mjs';
import { keyFileOf, RELAY_KEY } from './key-vault.mjs';
export { RELAY_PLACEHOLDER };

const CHILD = path.join(path.dirname(fileURLToPath(import.meta.url)), 'auth-relay-child.mjs');
const READY_MS = 20000;
const LOG_MAX = 4 * 1024 * 1024;
const err = (code, message, key, vars = {}) => Object.assign(new Error(message), { code, key, vars });

// 세션 env에 자리표시가 있는가(그 세션은 API 과금)
export const usesRelay = (env) => !!env && Object.values(env).some((v) => String(v).includes(RELAY_PLACEHOLDER));
// 자식에게 줄 env: 판·Claude Code·Anthropic 값을 뺀다
const childEnv = (env = process.env) => Object.fromEntries(Object.entries(env).filter(([k]) => !/^(ATRIUM_|MTASK_|HC_|HERDR_|ANTHROPIC_|CLAUDE|ELECTRON_RUN_AS_NODE$)/i.test(k)));

const protectErr = (e) => err('protect_failed', `키를 OS 보호 저장소로 암호화하지 못했습니다 (${e.code || 'error'})`, 'authRelay.err.protect');

export class AuthRelay {
  // P444: vault(KeyVault)를 주면 키는 판의 키 보관함 ANTHROPIC_API_KEY(<data>/keys/ANTHROPIC_API_KEY.bin)다. 옛 key.bin은 옮긴 뒤에도 남긴다(key-vault.mjs migrateRelayKey)
  constructor({ dataDir, log = () => {}, onChange = () => {}, onNotice = () => {}, onMoved = () => {}, upstream = null, node = process.execPath, protect = dpapiProtect, now = () => Date.now(), vault = null }) {
    this.dir = path.join(dataDir, 'auth-relay');
    this.vault = vault;
    this.keyFile = vault ? keyFileOf(vault.dir, RELAY_KEY) : path.join(this.dir, 'key.bin');
    this.stateFile = path.join(this.dir, 'relay.json');
    this.logFile = path.join(this.dir, 'requests.jsonl');
    Object.assign(this, { log, onChange, onNotice, onMoved, upstream, node, protect, now });
    this.child = null; this.port = null; this.starting = null; this.stopping = false;
    this.requests = 0; this.refused = 0; this.lastError = null; this.startedAt = null; this.deaths = [];
    this.state = this.readState();
  }
  readState() {
    try { const s = JSON.parse(fs.readFileSync(this.stateFile, 'utf8')); if (SECRET_RE.test(s.secret)) return { port: Number(s.port) || 0, secret: s.secret }; } catch {}
    return { port: 0, secret: newSecret() };
  }
  saveState() { fs.mkdirSync(this.dir, { recursive: true }); fs.writeFileSync(this.stateFile, JSON.stringify(this.state)); }
  keyPresent() { try { return fs.statSync(this.keyFile).size > 0; } catch { return false; } }
  status() {
    return { keyPresent: this.keyPresent(), running: !!(this.child && this.port), starting: !!this.starting, port: this.child ? this.port : null, requests: this.requests, refused: this.refused, lastError: this.lastError, startedAt: this.startedAt, pid: this.child ? this.child.pid : null };
  }
  changed() { try { this.onChange(this.status()); } catch {} }
  fail(kind) { this.lastError = { kind, at: this.now() }; }

  // 설정 탭에서 받은 키를 암호화해 둔다. 값은 돌려주지 않는다
  async setKey(key) {
    const k = typeof key === 'string' ? key.trim() : '';
    if (!keyOk(k)) throw err('bad_request', 'API 키 모양이 아닙니다(보이는 글자 20~400자)', 'authRelay.err.keyShape');
    if (this.vault) { // P444: 보관함에 넣는다(보관함 onChange → keyChanged가 중계기를 다시 띄운다)
      try { await this.vault.set(RELAY_KEY, k); } catch (e) { throw e.code === 'bad_key_value' ? e : protectErr(e); }
      return { keyPresent: true };
    }
    let ct;
    try { ct = await this.protect(k); } catch (e) { throw protectErr(e); }
    fs.mkdirSync(this.dir, { recursive: true });
    const tmp = this.keyFile + '.tmp';
    fs.writeFileSync(tmp, ct); fs.renameSync(tmp, this.keyFile);
    this.log('auth relay: key saved (encrypted)');
    await this.keyChanged();
    return { keyPresent: true };
  }
  // P444: 키가 바뀌었다(설정 › 키, SDK 키 칸). 떠 있으면 새 키로 다시 띄운다. 지웠으면 멈춘다
  async keyChanged() {
    if (!this.keyPresent()) { await this.stop(); this.changed(); return; }
    if (this.child) { await this.stop(); await this.ensure().catch(() => {}); }
    this.lastError = null;
    this.changed();
  }
  // P366: API 크레딧 장부(P361)가 두던 Admin 키 암호문을 지운다(옛 판에 있으면 한 번). 지웠으면 true
  dropAdminKey() {
    const f = path.join(this.dir, 'admin.bin');
    try { if (!fs.existsSync(f)) return false; fs.rmSync(f, { force: true }); fs.rmSync(f + '.tmp', { force: true }); this.log('auth relay: old admin key removed (credit ledger gone)'); return true; } catch { return false; }
  }
  async removeKey() {
    if (this.vault) { this.vault.remove(RELAY_KEY); await this.stop(); this.changed(); return { keyPresent: false }; } // P444
    try { fs.rmSync(this.keyFile, { force: true }); } catch {}
    await this.stop();
    this.log('auth relay: key removed');
    this.changed();
    return { keyPresent: false };
  }

  // P361: 요청 기록 모두(돌려 쓴 .1 먼저) → 줄 목록. P366: SDK 세션 금액(sdk-cost.mjs)을 셈할 때 쓴다(파일이 그대로면 담아 둔 것)
  allRequests() {
    const files = [this.logFile + '.1', this.logFile];
    const sig = files.map((f) => { try { const s = fs.statSync(f); return `${s.size}:${s.mtimeMs}`; } catch { return '-'; } }).join('|');
    if (this.allCache && this.allCache.sig === sig) return this.allCache.recs;
    const recs = [];
    for (const f of files) { let text = ''; try { text = fs.readFileSync(f, 'utf8'); } catch { continue; } for (const l of text.split('\n')) { if (!l) continue; try { recs.push(JSON.parse(l)); } catch {} } }
    this.allCache = { sig, recs };
    return recs;
  }

  url(sessionId) {
    if (!this.child || !this.port) throw err('auth_relay_down', 'API 중계기가 떠 있지 않습니다', 'authRelay.err.down', { why: (this.lastError && this.lastError.kind) || 'stopped' });
    return relayUrl({ port: this.port, secret: this.state.secret, sessionId });
  }
  // 세션 env의 자리표시를 그 세션의 중계기 주소로. 자리표시가 없으면 그대로. 중계기가 안 떠 있으면 띄우고, 못 띄우면 던진다
  async fillEnv(env, sessionId) {
    if (!usesRelay(env)) return env;
    await this.ensure();
    const u = this.url(sessionId);
    return Object.fromEntries(Object.entries(env).map(([k, v]) => [k, String(v).split(RELAY_PLACEHOLDER).join(u)]));
  }

  async ensure() {
    if (this.child && this.port) return this.status();
    if (!this.keyPresent()) { this.fail('no_key'); throw err('auth_relay_no_key', 'API 키가 없습니다. 설정 › 키에 ANTHROPIC_API_KEY를 넣으세요.', 'authRelay.err.noKey'); }
    if (!this.starting) this.starting = this.start().finally(() => { this.starting = null; this.changed(); });
    await this.starting;
    return this.status();
  }
  async start() {
    this.stopping = false;
    let r = await this.spawnOnce(this.state.port);
    if (!r.ok && r.why === 'port_in_use' && this.state.port) { this.log(`auth relay: port ${this.state.port} in use, picking a new one`); r = await this.spawnOnce(0); }
    if (!r.ok) { this.fail(r.why); throw err('auth_relay_down', `API 중계기를 띄우지 못했습니다 (${r.why})`, 'authRelay.err.start', { why: r.why }); }
    const moved = this.state.port && this.state.port !== r.port;
    this.state.port = r.port; this.saveState();
    this.startedAt = this.now(); this.lastError = null;
    this.log(`auth relay: listening on 127.0.0.1:${r.port} pid=${this.child.pid}`);
    if (moved) try { this.onMoved((sid) => relayUrl({ port: this.port, secret: this.state.secret, sessionId: sid })); } catch (e) { this.log(`auth relay: moved hook failed: ${e.message}`); }
  }
  spawnOnce(port) {
    return new Promise((resolve) => {
      let p;
      try { p = spawn(this.node, [CHILD], { env: childEnv(), stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true }); }
      catch (e) { return resolve({ ok: false, why: 'spawn_failed' }); }
      let done = false; let buf = '';
      const finish = (x) => { if (done) return; done = true; clearTimeout(t); resolve(x); };
      const t = setTimeout(() => { try { p.kill(); } catch {} finish({ ok: false, why: 'timeout' }); }, READY_MS);
      p.stdout.setEncoding('utf8');
      p.stdout.on('data', (c) => {
        buf += c; let i;
        while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i); buf = buf.slice(i + 1);
          let m; try { m = JSON.parse(line); } catch { continue; }
          if (m.t === 'ready') { this.child = p; this.port = m.port; finish({ ok: true, port: m.port }); }
          else if (m.t === 'fatal') finish({ ok: false, why: String(m.why || 'fatal').slice(0, 40) });
          else if (m.t === 'req') this.record(m);
        }
      });
      p.stderr.on('data', () => {}); // 자식 오류 글은 읽지 않는다(값이 섞일 일은 없지만 남기지 않는다)
      p.on('error', () => finish({ ok: false, why: 'spawn_failed' }));
      p.on('exit', (code) => { finish({ ok: false, why: `exit_${code}` }); if (this.child === p) this.died(code); });
      p.stdin.write(JSON.stringify({ keyFile: this.keyFile, port, secret: this.state.secret, ...(this.upstream ? { upstream: this.upstream } : {}) }) + '\n');
    });
  }
  record(m) {
    const { t, ...rec } = m; // eslint-disable-line no-unused-vars
    if (rec.refused) this.refused++; else this.requests++;
    if (rec.status >= 400 || rec.err) this.fail(rec.err || rec.refused || `http_${rec.status}${rec.errType ? `:${rec.errType}` : ''}`);
    try {
      fs.mkdirSync(this.dir, { recursive: true });
      try { if (fs.statSync(this.logFile).size > LOG_MAX) fs.renameSync(this.logFile, this.logFile + '.1'); } catch {}
      fs.appendFileSync(this.logFile, JSON.stringify(rec) + '\n');
    } catch {}
    this.changed();
  }
  recent(limit = 20) {
    try { return fs.readFileSync(this.logFile, 'utf8').trim().split('\n').filter(Boolean).slice(-limit).map((l) => JSON.parse(l)); } catch { return []; }
  }
  died(code) {
    this.child = null; this.port = null;
    if (this.stopping) return;
    this.fail(`exit_${code}`);
    const now = this.now();
    this.deaths = [...this.deaths.filter((x) => now - x < 60000), now];
    const again = this.deaths.length <= 3 && this.keyPresent();
    this.log(`auth relay: exited (code ${code})${again ? ', restarting' : ''}`);
    try { this.onNotice({ kind: again ? 'restarted' : 'down', code }); } catch {}
    this.changed();
    if (again) { const tm = setTimeout(() => this.ensure().catch((e) => this.log(`auth relay: restart failed: ${e.message}`)), 1000); if (tm.unref) tm.unref(); }
  }
  async stop() {
    this.stopping = true;
    const p = this.child; this.child = null; this.port = null;
    if (!p) return;
    await new Promise((r) => { const t = setTimeout(r, 2000); p.once('exit', () => { clearTimeout(t); r(); }); try { p.stdin.end(); } catch {} try { p.kill(); } catch {} });
    this.changed();
  }
}
