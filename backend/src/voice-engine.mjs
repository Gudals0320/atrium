// 음성 입력 로컬 엔진 관리. 판 백엔드가 파이썬 sidecar(voice-engine.py, Cohere Transcribe 2)를 띄우고 stdio로 말한다(포트를 열지 않는다).
// - 판에 하나. 모든 녹음이 모델 하나를 같이 쓴다. 판이 뜰 때는 띄우지 않고 첫 voice.start나 voice.warm(입력칸이 보임)에 띄운다
// - 녹음이 없고 idleUnloadMs(15분) 동안 쓰지 않으면 끈다(GPU 메모리를 돌려준다). 죽으면 그 녹음들은 오류로 끝나고 다음 시작이 다시 띄운다
// - 틀(stdin): 종류 1바이트 + 녹음 번호 uint32LE + 길이 uint32LE + 몸. 답(stdout): JSON 한 줄씩(voice-engine.py 머리)
// - 엔진 자리는 resolve()가 정한다(voice-install.mjs: 설치한 venv, 또는 ATRIUM_VOICE_PYTHON). 없으면 null = 설치 안 됨
import { spawn as nodeSpawn, execFile } from 'node:child_process';
import { EventEmitter } from 'node:events';

export const ENGINE_IDLE_UNLOAD_MS = 15 * 60 * 1000;
// 엔진 트리를 끈다. venv의 python.exe는 실행기라 진짜 python을 자식으로 띄운다: 실행기만 끄면 자식이 GPU 메모리를 쥔 채 남는다
function killTree(p) {
  if (process.platform === 'win32' && p.pid) { try { execFile('taskkill', ['/T', '/F', '/PID', String(p.pid)], { windowsHide: true }, () => {}); } catch {} return; }
  try { p.kill('SIGKILL'); } catch {}
}
const KIND = { open: 1, audio: 2, close: 3, abort: 4, load: 5, quit: 6 };

export function frame(kind, n, body) {
  const b = body == null ? Buffer.alloc(0) : Buffer.isBuffer(body) ? body : typeof body === 'string' ? Buffer.from(body, 'utf8') : Buffer.from(body.buffer ? new Uint8Array(body.buffer, body.byteOffset || 0, body.byteLength) : new Uint8Array(body));
  const h = Buffer.alloc(9);
  h.writeUInt8(KIND[kind], 0); h.writeUInt32LE(n >>> 0, 1); h.writeUInt32LE(b.length, 5);
  return Buffer.concat([h, b]);
}

// phase: off(안 뜸) | starting(띄움) | loading(모델 불러옴) | ready | error(불러오기 실패, 다음 시작에 다시)
export class VoiceEngine extends EventEmitter {
  // killFn·stopKillMs는 시험이 바꿔 끼운다(강제 종료 대신 기록, 기다림 줄이기)
  constructor({ resolve = async () => null, spawn = nodeSpawn, log = () => {}, idleUnloadMs = ENGINE_IDLE_UNLOAD_MS, killFn = killTree, stopKillMs = 3000 } = {}) {
    super();
    Object.assign(this, { resolve, spawnFn: spawn, log, idleUnloadMs, killFn, stopKillMs });
    this.proc = null; this.phase = 'off'; this.info = null; this.open = new Set(); this.idleTimer = null; this.lastError = null;
    this.goneOf = new WeakMap(); // 자식 → { done, promise }: 끝남(exit·close·띄우기 실패)을 한 번만 처리한다
  }
  // 설치돼 있는가(엔진 자리가 있는가)
  async available() { try { return !!(await this.resolve()); } catch { return false; } }
  status() { return { phase: this.phase, ...(this.info ? { model: this.info.model, device: this.info.device } : {}), ...(this.lastError ? { error: this.lastError } : {}), streams: this.open.size }; }

  // 띄우기(없으면). → true | false(설치 안 됨). 띄우기 자체가 실패하면(실행 파일 없음 등) code engine_exit로 던진다.
  // 감사 B16: 자식이 실제로 떴는지(spawn 사건) 본 뒤에만 true. 실패한 자식은 정리돼 다음 시도가 새로 띄운다
  async ensure() {
    if (this.proc) return true;
    if (this.starting) return this.starting;
    this.starting = (async () => {
      const spec = await this.resolve().catch(() => null);
      if (!spec) return false;
      if (this.proc) return true;
      const ok = await this.spawnProc(spec);
      if (!ok) throw Object.assign(new Error('voice engine failed to start: ' + (this.lastError || 'spawn')), { code: 'engine_exit', detail: this.lastError || 'spawn' });
      return true;
    })();
    try { return await this.starting; } finally { this.starting = null; }
  }
  // → Promise<bool>: 자식이 떴다(spawn) | 띄우지 못했다(error가 먼저)
  spawnProc(spec) {
    const p = this.spawnFn(spec.command, spec.args || [], { env: spec.env || process.env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, cwd: spec.cwd });
    this.proc = p; this.setPhase('starting'); this.info = null; this.lastError = null;
    const t0 = Date.now();
    let spawned = false, resolveGone;
    const g = { done: false, promise: new Promise((r) => { resolveGone = r; }) };
    this.goneOf.set(p, g);
    const started = new Promise((res) => { p.once('spawn', () => { spawned = true; res(true); }); p.once('error', () => res(spawned)); });
    let buf = '';
    p.stdout.setEncoding('utf8');
    p.stdout.on('data', (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        if (!line.trim()) continue;
        let m; try { m = JSON.parse(line); } catch { continue; }
        this.onMsg(m);
      }
    });
    let errTail = '';
    p.stderr.setEncoding('utf8');
    p.stderr.on('data', (d) => { errTail = (errTail + d).slice(-2000); });
    p.stdin.on('error', () => {});
    // 띄우기에 실패한 자식은 exit 없이 error·close만 온다(Node). exit·close·띄우기 실패를 한 번만 처리한다
    const gone = (code, failed = false) => {
      if (g.done) return;
      g.done = true; resolveGone(code);
      if (this.proc !== p) return;
      this.proc = null; this.clearIdle();
      const was = this.phase;
      this.setPhase(failed || was === 'error' ? 'error' : 'off');
      this.log('voice engine exit ' + (code ?? '') + (this.quitting ? ' (unload)' : '') + ' ' + ((Date.now() - t0) / 1000).toFixed(1) + 's');
      if (!this.quitting && errTail.trim()) this.log('voice engine stderr: ' + errTail.trim().split(/\r?\n/).slice(-3).join(' | ').slice(0, 400));
      this.quitting = false;
      const streams = [...this.open]; this.open.clear();
      this.emit('exit', { streams });
    };
    p.on('error', (e) => { this.lastError = e && e.code ? String(e.code) : 'spawn'; if (!spawned) gone(null, true); });
    p.on('exit', (code) => gone(code));
    p.on('close', (code) => gone(code));
    this.log('voice engine start pid ' + p.pid);
    return started;
  }
  onMsg(m) {
    if (m.ev === 'state') {
      if (m.phase === 'ready') { this.info = { model: m.model, device: m.device }; this.lastError = null; this.log('voice engine ready ' + m.model + ' ' + m.device + ' ' + ((m.ms || 0) / 1000).toFixed(1) + 's'); }
      if (m.phase === 'error') { this.lastError = m.error || 'error'; this.log('voice engine load failed ' + (m.error || '') + (m.detail ? ': ' + String(m.detail).slice(0, 200) : '')); }
      this.setPhase(m.phase);
      return;
    }
    if (m.ev === 'done' || (m.ev === 'error' && m.s != null)) { this.open.delete(m.s); this.armIdle(); }
    this.emit('msg', m);
  }
  setPhase(ph) { if (this.phase === ph) return; this.phase = ph; if (ph === 'ready' && this.idleTimer) this.armIdle(); this.emit('phase', ph); }
  write(kind, n, body) { const p = this.proc; if (!p || !p.stdin.writable) return false; try { p.stdin.write(frame(kind, n, body)); return true; } catch { return false; } }

  // 미리 불러오기(입력칸이 보일 때). 설치 안 됐으면 아무것도 안 한다
  async warm() {
    if (!(await this.ensure().catch(() => false))) return false;
    if (this.phase === 'ready' || this.phase === 'loading') { this.armIdle(); return true; }
    this.write('load', 0);
    this.armIdle();
    return true;
  }
  async openStream(n, opts = {}) {
    if (!(await this.ensure())) return false;
    this.open.add(n); this.clearIdle();
    this.write('open', n, JSON.stringify(opts));
    return true;
  }
  audio(n, data) { return this.open.has(n) && this.write('audio', n, data); }
  close(n) { if (this.open.has(n)) this.write('close', n); }
  abort(n) { if (this.open.delete(n)) { this.write('abort', n); this.armIdle(); } }

  clearIdle() { if (this.idleTimer) { clearTimeout(this.idleTimer); this.idleTimer = null; } }
  armIdle() {
    this.clearIdle();
    if (!this.proc || this.open.size || !(this.idleUnloadMs > 0)) return;
    // 띄우는 중·모델을 불러오는 중에는 내리지 않는다(준비된 뒤부터 다시 잰다: setPhase ready가 다시 건다)
    this.idleTimer = setTimeout(() => { if (this.open.size) return; if (this.phase === 'starting' || this.phase === 'loading') this.armIdle(); else this.stop('idle'); }, this.idleUnloadMs);
    if (this.idleTimer.unref) this.idleTimer.unref();
  }
  // 끄기(쉼·판 끝). stopKillMs(3초) 안에 안 끝나면 죽인다.
  // 감사 P01: 그 전에 끝나면 타이머를 거둔다. 끝난 자식의 옛 PID로 강제 종료를 보내지 않는다(그새 다른 프로세스가 그 PID를 받을 수 있다)
  stop(why = 'stop') {
    const p = this.proc;
    this.clearIdle();
    if (!p) return Promise.resolve();
    const g = this.goneOf.get(p);
    const exited = g ? g.promise : new Promise((r) => p.once('exit', r));
    this.quitting = true;
    this.log('voice engine stop ' + why);
    this.write('quit', 0);
    try { p.stdin.end(); } catch {}
    const t = setTimeout(() => { if (g && g.done) return; if (p.exitCode != null || p.signalCode != null) return; this.killFn(p); }, this.stopKillMs);
    if (t.unref) t.unref();
    exited.then(() => clearTimeout(t), () => clearTimeout(t));
    return exited;
  }
}
