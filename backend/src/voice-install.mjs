// 음성 입력 로컬 엔진 설치와 자리(voice-engine.mjs의 resolve). 모든 것이 판 데이터 폴더 <data>/voice/ 안에 있다(git 밖, 지우면 다 사라진다).
// - 설치는 사람이 설정 › 음성에서 누를 때만(이 PC의 창만). 크기를 먼저 보인다. 고정한 판(버전·리비전·해시)만 받는다
//   1 uv(PATH에 있으면 그것, 없으면 고정 릴리즈 zip을 받아 SHA-256 확인) 2 venv(Python 3.12, uv가 받아 dir 안에 둠)
//   3 torch(NVIDIA GPU가 있으면 CUDA 12.8 휠, 없으면 CPU 휠) 4 transformers 5.27.0(Cohere Transcribe 2가 들어간 첫 릴리즈, 휠) 등
//   5 가중치(Hugging Face 공개 저장소, 고정 리비전, 토큰 없음) 6 확인. 끝나면 install.json
// - 뒤로는 오프라인으로 불러온다(HF_HUB_OFFLINE). API 키가 없다
// - ATRIUM_VOICE_PYTHON(+ATRIUM_VOICE_HF_HOME): 이미 있는 파이썬 환경·가중치 캐시를 쓴다(개발·고급). 개발용 판만 ATRIUM_VOICE_ENGINE=<가짜 엔진 .mjs>
import { spawn as nodeSpawn, execFile } from 'node:child_process';
import { EventEmitter } from 'node:events';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanEnv } from './proc-env.mjs';

export const ENGINE_PY = fileURLToPath(new URL('./voice-engine.py', import.meta.url));
const GB = 1024 ** 3;
export const VOICE_PINS = {
  uv: { version: '0.12.3', url: 'https://github.com/astral-sh/uv/releases/download/0.12.3/uv-x86_64-pc-windows-msvc.zip', sha256: 'b23350c79e8ad0192b8124af13a0f17e8d4e4549524785e1aef389ae5a06990e' },
  python: '3.12',
  torch: ['torch==2.11.0', 'torchaudio==2.11.0'],
  torchIndex: { cuda: 'https://download.pytorch.org/whl/cu128', cpu: 'https://download.pytorch.org/whl/cpu' },
  // Cohere Transcribe 2(cohere_asr_v2)는 transformers 5.27.0부터 들어 있다. 휠로 받는다: 커밋 zip을 빌드하면 Windows 경로 260자 제한에 걸린다
  packages: [
    'transformers==5.27.0',
    'accelerate==1.16.0', 'numpy==2.5.5', 'soundfile==0.14.0', 'soxr==1.2.0', 'webrtcvad-wheels==2.0.14.post1',
    'huggingface-hub==2.6.0', 'safetensors==0.8.0', 'tokenizers==0.23.3',
  ],
  models: {
    '2b': { repo: 'CohereLabs/cohere-transcribe-2.0', revision: '48365bd792a8542f8a833ee468c261106a9dc80d', bytes: 4.1 * GB },
    nano: { repo: 'CohereLabs/cohere-transcribe-2.0-nano', revision: '5c711e69110b7a9759876fe2e1ad4d831ab7bdc8', bytes: 0.9 * GB },
  },
};
// 받는 크기(대략, 화면에 먼저 보인다). venv는 풀면 더 크다
export const VOICE_SIZES = { torch: { cuda: 2.9 * GB, cpu: 0.3 * GB }, packages: 0.15 * GB, python: 0.03 * GB, uv: 0.02 * GB };
export const VOICE_MODELS = ['auto', '2b', 'nano'];
export const VOICE_LANGUAGES = ['auto', 'ko', 'en', 'ja', 'zh', 'de', 'fr', 'es', 'it', 'pt', 'nl', 'pl', 'vi', 'ar', 'el'];
const STEPS = ['uv', 'venv', 'torch', 'packages', 'weights', 'check'];

const hubDir = (hf, repo) => path.join(hf, 'hub', 'models--' + repo.replace('/', '--'));
// 받아 둔 가중치(고정 리비전의 스냅숏이 있는가)
export function installedModels(hf) {
  return Object.entries(VOICE_PINS.models).filter(([, m]) => { try { return fs.statSync(path.join(hubDir(hf, m.repo), 'snapshots', m.revision)).isDirectory(); } catch { return false; } }).map(([k]) => k);
}
// 설정한 모델 → 엔진에 넘길 값. 받은 것 안에서 고른다(auto: 둘 다 있으면 엔진이 GPU 메모리로 고른다)
export function pickModel(setting, have) {
  if (!have.length) return null;
  if ((setting === '2b' || setting === 'nano') && have.includes(setting)) return setting;
  return have.length === 1 ? have[0] : 'auto';
}
export function plannedBytes({ cuda, model }) {
  const m = model === 'nano' ? ['nano'] : ['2b'];
  const w = m.reduce((a, k) => a + VOICE_PINS.models[k].bytes, 0);
  return { torch: cuda ? VOICE_SIZES.torch.cuda : VOICE_SIZES.torch.cpu, weights: w, other: VOICE_SIZES.packages + VOICE_SIZES.python + VOICE_SIZES.uv, total: (cuda ? VOICE_SIZES.torch.cuda : VOICE_SIZES.torch.cpu) + w + VOICE_SIZES.packages + VOICE_SIZES.python + VOICE_SIZES.uv };
}
function dirBytes(d) {
  let n = 0;
  const walk = (p) => { let es; try { es = fs.readdirSync(p, { withFileTypes: true }); } catch { return; } for (const e of es) { const f = path.join(p, e.name); if (e.isDirectory()) walk(f); else if (e.isFile()) { try { n += fs.statSync(f).size; } catch {} } } };
  walk(d);
  return n;
}

export class VoiceInstall extends EventEmitter {
  // settings: () => { voiceModel, voiceLanguage }. profile: 'dev'이면 ATRIUM_VOICE_ENGINE(가짜)를 받는다
  constructor({ dataDir, env = process.env, profile = 'real', settings = () => ({}), log = () => {}, spawn = nodeSpawn, fetchFn = globalThis.fetch, platform = process.platform } = {}) {
    super();
    Object.assign(this, { env, profile, settings, log, spawnFn: spawn, fetchFn, platform });
    this.dir = path.join(dataDir, 'voice');
    this.job = { state: 'idle' };
    this.gpuInfo = undefined;
  }
  get venvPy() { return path.join(this.dir, 'venv', this.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python'); }
  get hf() { return path.join(this.dir, 'hf'); }
  marker() { try { return JSON.parse(fs.readFileSync(path.join(this.dir, 'install.json'), 'utf8')); } catch { return null; } }

  // 쓸 환경: { source, python, hf } | null
  source() {
    const E = this.env;
    if (this.profile === 'dev' && E.ATRIUM_VOICE_ENGINE) return { source: 'fake', script: E.ATRIUM_VOICE_ENGINE };
    if (E.ATRIUM_VOICE_PYTHON) return { source: 'env', python: E.ATRIUM_VOICE_PYTHON, hf: E.ATRIUM_VOICE_HF_HOME || this.hf };
    if (this.marker() && fs.existsSync(this.venvPy)) return { source: 'install', python: this.venvPy, hf: this.hf };
    return null;
  }
  // VoiceEngine.resolve: 띄울 명령 | null(설치 안 됨)
  async resolve() {
    const src = this.source();
    if (!src) return null;
    const st = this.settings() || {};
    const lang = VOICE_LANGUAGES.includes(st.voiceLanguage) && st.voiceLanguage !== 'auto' ? st.voiceLanguage : '';
    if (src.source === 'fake') return { command: process.execPath, args: [src.script], env: { ...this.childEnv(), ATRIUM_VOICE_LANGUAGE: lang } };
    const model = pickModel(st.voiceModel || 'auto', installedModels(src.hf));
    if (!model) return null;
    return {
      command: src.python, args: ['-I', '-u', ENGINE_PY], cwd: this.dirOr(src),
      env: { ...this.childEnv(), HF_HOME: src.hf, HF_HUB_OFFLINE: '1', HF_HUB_DISABLE_TELEMETRY: '1', HF_HUB_DISABLE_PROGRESS_BARS: '1', TRANSFORMERS_VERBOSITY: 'error', TRANSFORMERS_OFFLINE: '1',
        ATRIUM_VOICE_MODEL: model, ATRIUM_VOICE_LANGUAGE: lang, ATRIUM_VOICE_REVISION_2B: VOICE_PINS.models['2b'].revision, ATRIUM_VOICE_REVISION_NANO: VOICE_PINS.models.nano.revision },
    };
  }
  dirOr(src) { return src.source === 'install' ? this.dir : path.dirname(ENGINE_PY); }
  // 엔진·설치 명령에 넘기는 환경: 판의 비밀 변수는 빼고 판 자신의 ATRIUM_*·HC_*도 뺀다
  childEnv() { return cleanEnv(this.env); }

  async gpu() {
    if (this.gpuInfo !== undefined) return this.gpuInfo;
    this.gpuInfo = await new Promise((res) => {
      let out = '';
      let p; try { p = this.spawnFn('nvidia-smi', ['--query-gpu=name,memory.total', '--format=csv,noheader,nounits'], { windowsHide: true }); } catch { res(null); return; }
      p.on('error', () => res(null));
      p.stdout && p.stdout.on('data', (d) => { out += d; });
      p.on('exit', (code) => { if (code !== 0) return res(null); const [name, mem] = out.trim().split(/\r?\n/)[0].split(',').map((s) => s.trim()); res(name ? { name, memMiB: Number(mem) || 0 } : null); });
    });
    return this.gpuInfo;
  }

  async status() {
    const src = this.source();
    const gpu = await this.gpu();
    const cuda = !!gpu;
    const have = src && src.hf ? installedModels(src.hf) : src ? ['fake'] : [];
    const autoModel = cuda && gpu.memMiB >= 7000 ? '2b' : 'nano';
    return {
      installed: !!(src && have.length), source: src ? src.source : null, models: have,
      device: cuda ? 'cuda' : 'cpu', gpu: gpu ? gpu.name : null, recommended: autoModel,
      plan: { '2b': plannedBytes({ cuda, model: '2b' }), nano: plannedBytes({ cuda, model: 'nano' }) },
      job: { ...this.job },
      platformOk: this.platform === 'win32',
    };
  }
  setJob(j) { this.job = { ...this.job, ...j }; this.emit('change', { ...this.job }); }

  run(cmd, args, { env, cwd, label } = {}) {
    return new Promise((res, rej) => {
      let tail = '';
      const p = this.spawnFn(cmd, args, { env: env || this.childEnv(), cwd: cwd || this.dir, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      this.child = p;
      const take = (d) => { tail = (tail + d).slice(-4000); };
      p.stdout && p.stdout.on('data', take); p.stderr && p.stderr.on('data', take);
      p.on('error', (e) => rej(Object.assign(new Error((label || cmd) + ': ' + (e.code || e.message)), { code: 'voice_install_failed' })));
      p.on('exit', (code) => { this.child = null; if (this.cancelled) return rej(Object.assign(new Error('cancelled'), { code: 'cancelled' })); code === 0 ? res(tail) : rej(Object.assign(new Error((label || cmd) + ' exit ' + code + ': ' + tail.trim().split(/\r?\n/).slice(-3).join(' | ').slice(0, 400)), { code: 'voice_install_failed' })); });
    });
  }

  async findUv() {
    const own = path.join(this.dir, 'uv', this.platform === 'win32' ? 'uv.exe' : 'uv');
    if (fs.existsSync(own)) return own;
    try { await this.run('uv', ['--version'], { label: 'uv' }); return 'uv'; } catch (e) { if (e.code === 'cancelled') throw e; }
    if (this.platform !== 'win32') throw Object.assign(new Error('uv not found on PATH'), { code: 'voice_install_failed' });
    const pin = VOICE_PINS.uv;
    const r = await this.fetchFn(pin.url, { redirect: 'follow' });
    if (!r.ok) throw Object.assign(new Error('uv download ' + r.status), { code: 'voice_install_failed' });
    const buf = Buffer.from(await r.arrayBuffer());
    const sha = crypto.createHash('sha256').update(buf).digest('hex');
    if (sha !== pin.sha256) throw Object.assign(new Error('uv sha256 mismatch'), { code: 'voice_install_failed' });
    fs.mkdirSync(path.dirname(own), { recursive: true });
    const zip = path.join(path.dirname(own), 'uv.zip');
    fs.writeFileSync(zip, buf);
    // Windows 기본 tar(bsdtar, System32)로 푼다. PATH 앞에 Git의 GNU tar가 있으면 'E:\…'를 원격 호스트로 읽어 실패한다
    const sysTar = path.join(this.env.SystemRoot || this.env.SYSTEMROOT || 'C:\\Windows', 'System32', 'tar.exe');
    await this.run(fs.existsSync(sysTar) ? sysTar : 'tar', ['-xf', zip, '-C', path.dirname(own)], { label: 'unzip uv' });
    fs.rmSync(zip, { force: true });
    if (!fs.existsSync(own)) throw Object.assign(new Error('uv.exe missing after unzip'), { code: 'voice_install_failed' });
    return own;
  }

  // 설치(이 PC의 창에서만 부른다). model: '2b'|'nano'|'auto'(GPU 메모리로 고름)
  async install({ model = 'auto' } = {}) {
    if (this.job.state === 'running') throw Object.assign(new Error('already installing'), { code: 'voice_installing' });
    if (this.source() && this.source().source !== 'install') throw Object.assign(new Error('the engine comes from ATRIUM_VOICE_PYTHON'), { code: 'voice_install_env' });
    const gpu = await this.gpu();
    const cuda = !!gpu;
    const want = model === '2b' || model === 'nano' ? model : cuda && gpu.memMiB >= 7000 ? '2b' : 'nano';
    this.cancelled = false;
    const t0 = Date.now();
    this.setJob({ state: 'running', model: want, step: STEPS[0], stepN: 1, steps: STEPS.length, pct: 0, error: null, startedAt: t0 });
    this.log('voice install start ' + want + ' ' + (cuda ? 'cuda' : 'cpu'));
    fs.mkdirSync(this.dir, { recursive: true });
    const uvEnv = () => ({ ...this.childEnv(), UV_PYTHON_INSTALL_DIR: path.join(this.dir, 'python'), UV_CACHE_DIR: path.join(this.dir, 'cache'), UV_NO_PROGRESS: '1' });
    const step = (name) => this.setJob({ step: name, stepN: STEPS.indexOf(name) + 1, pct: Math.round((STEPS.indexOf(name) / STEPS.length) * 100) });
    let poll = null;
    try {
      const uv = await this.findUv();
      step('venv');
      if (!fs.existsSync(this.venvPy)) await this.run(uv, ['venv', '--python', VOICE_PINS.python, '--managed-python', path.join(this.dir, 'venv')], { env: uvEnv(), label: 'uv venv' });
      step('torch');
      await this.run(uv, ['pip', 'install', '--python', this.venvPy, ...VOICE_PINS.torch, '--index-url', cuda ? VOICE_PINS.torchIndex.cuda : VOICE_PINS.torchIndex.cpu], { env: uvEnv(), label: 'torch' });
      step('packages');
      await this.run(uv, ['pip', 'install', '--python', this.venvPy, ...VOICE_PINS.packages], { env: uvEnv(), label: 'packages' });
      step('weights');
      const m = VOICE_PINS.models[want];
      const base = dirBytes(hubDir(this.hf, m.repo));
      poll = setInterval(() => { const got = dirBytes(hubDir(this.hf, m.repo)) - base; this.setJob({ weightsPct: Math.max(0, Math.min(99, Math.round((got / m.bytes) * 100))) }); }, 2000);
      const code = 'import sys; from huggingface_hub import snapshot_download; snapshot_download(sys.argv[1], revision=sys.argv[2])';
      await this.run(this.venvPy, ['-I', '-c', code, m.repo, m.revision], { env: { ...this.childEnv(), HF_HOME: this.hf, HF_HUB_DISABLE_IMPLICIT_TOKEN: '1', HF_HUB_DISABLE_TELEMETRY: '1', HF_HUB_DISABLE_PROGRESS_BARS: '1' }, label: 'weights' });
      clearInterval(poll); poll = null;
      step('check');
      const out = await this.run(this.venvPy, ['-I', '-c', 'import torch, transformers, webrtcvad, numpy; from transformers import AutoModelForSpeechSeq2Seq; print("cuda" if torch.cuda.is_available() else "cpu")'], { label: 'check' });
      const device = /cuda/.test(out) ? 'cuda' : 'cpu';
      const prev = this.marker();
      const models = [...new Set([...(prev && prev.models) || [], want])];
      fs.writeFileSync(path.join(this.dir, 'install.json'), JSON.stringify({ models, device, at: new Date().toISOString(), uv: VOICE_PINS.uv.version, torch: VOICE_PINS.torch, transformers: VOICE_PINS.packages[0] }, null, 2));
      this.setJob({ state: 'done', step: null, pct: 100, ms: Date.now() - t0 });
      this.log('voice install done ' + want + ' ' + device + ' ' + ((Date.now() - t0) / 1000).toFixed(0) + 's');
      return this.status();
    } catch (e) {
      if (poll) clearInterval(poll);
      const cancelled = e.code === 'cancelled';
      this.setJob({ state: cancelled ? 'cancelled' : 'failed', error: cancelled ? null : String(e.message || e).slice(0, 500) });
      this.log('voice install ' + (cancelled ? 'cancelled' : 'failed: ' + String(e.message || e).slice(0, 300)));
      if (cancelled) return this.status();
      throw Object.assign(new Error(String(e.message || e)), { code: e.code || 'voice_install_failed' });
    }
  }
  cancel() {
    if (this.job.state !== 'running') return false;
    this.cancelled = true;
    const c = this.child;
    // uv·python은 자식을 또 띄운다: Windows에서는 트리째 끈다
    if (c && c.pid && this.platform === 'win32') { try { execFile('taskkill', ['/T', '/F', '/PID', String(c.pid)], { windowsHide: true }, () => {}); } catch {} }
    else { try { c && c.kill(); } catch {} }
    return true;
  }
  // 지우기: 엔진을 먼저 끄고(부르는 쪽) 폴더째 지운다
  remove() {
    if (this.job.state === 'running') throw Object.assign(new Error('installing'), { code: 'voice_installing' });
    fs.rmSync(this.dir, { recursive: true, force: true, maxRetries: 3 });
    this.job = { state: 'idle' };
    this.emit('change', { ...this.job });
    this.log('voice engine removed');
    return true;
  }
}
