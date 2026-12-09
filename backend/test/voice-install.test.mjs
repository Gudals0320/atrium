// 음성 입력 로컬 엔진 설치와 자리(voice-install.mjs). 내려받기·uv·파이썬은 가짜로 바꿔 시험한다
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import { VoiceInstall, VOICE_PINS, installedModels, pickModel, plannedBytes, ENGINE_PY, VOICE_MODELS, VOICE_LANGUAGES } from '../src/voice-install.mjs';
import { SETTINGS } from '../src/settings.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'voice-inst-'));
const snap = (hf, k) => fs.mkdirSync(path.join(hf, 'hub', 'models--' + VOICE_PINS.models[k].repo.replace('/', '--'), 'snapshots', VOICE_PINS.models[k].revision), { recursive: true });
// 가짜 spawn: 명령마다 handler(cmd, args, opts) → { code, out }
function fakeSpawn(handler, calls) {
  return (cmd, args, opts) => {
    calls.push({ cmd, args, opts });
    const p = new EventEmitter(); p.stdout = new EventEmitter(); p.stderr = new EventEmitter(); p.kill = () => { setTimeout(() => p.emit('exit', null), 1); };
    setTimeout(() => { const r = handler(cmd, args, opts) || { code: 0 }; if (r.error) { p.emit('error', Object.assign(new Error('x'), { code: r.error })); return; } if (r.out) p.stdout.emit('data', r.out); if (!r.hang) p.emit('exit', r.code ?? 0); }, 1);
    return p;
  };
}

test('고정 판: uv 해시, transformers 릴리즈(휠), 가중치 리비전(공개 저장소), 설정 선택지', () => {
  assert.match(VOICE_PINS.uv.sha256, /^[0-9a-f]{64}$/);
  assert.equal(VOICE_PINS.packages[0], 'transformers==5.27.0'); // 빌드 없는 휠(커밋 zip 빌드는 Windows 경로 260자 제한에 걸린다)
  for (const p of VOICE_PINS.packages) assert.match(p, /^[a-z0-9-]+==\d/); // 모두 고정 버전
  for (const m of Object.values(VOICE_PINS.models)) assert.match(m.revision, /^[0-9a-f]{40}$/);
  assert.ok(VOICE_PINS.packages.some((p) => p.startsWith('webrtcvad-wheels==')));
  assert.deepEqual(VOICE_MODELS, ['auto', '2b', 'nano']);
  assert.equal(SETTINGS.voiceModel.default, 'auto');
  assert.equal(SETTINGS.voiceLanguage.default, 'auto');
  assert.ok(VOICE_LANGUAGES.includes('ko') && VOICE_LANGUAGES.includes('en'));
  assert.ok(fs.existsSync(ENGINE_PY), '엔진 파일이 백엔드 소스와 함께 간다');
});

test('pickModel: 받아 둔 것 안에서 고른다', () => {
  assert.equal(pickModel('auto', []), null);
  assert.equal(pickModel('auto', ['nano']), 'nano');
  assert.equal(pickModel('2b', ['nano']), 'nano');
  assert.equal(pickModel('2b', ['2b', 'nano']), '2b');
  assert.equal(pickModel('auto', ['2b', 'nano']), 'auto');
  const p = plannedBytes({ cuda: true, model: '2b' });
  assert.ok(p.total > p.weights && p.weights >= 4 * 1024 ** 3);
  assert.ok(plannedBytes({ cuda: false, model: 'nano' }).total < 2 * 1024 ** 3);
});

test('자리: 설치 안 됨 → null, 설치 표시+venv → 그 파이썬, ATRIUM_VOICE_PYTHON → 그것, 가짜 엔진은 개발용 판만. 비밀·판 변수는 넘기지 않는다', async () => {
  const dir = tmp();
  try {
    const env = { PATH: 'p', SONIOX_API_KEY: 'old-secret', ATRIUM_TOKEN: 't', HC_SESSION: 'x' };
    const vi = new VoiceInstall({ dataDir: dir, env, settings: () => ({ voiceModel: 'auto', voiceLanguage: 'ko' }), spawn: fakeSpawn(() => ({ code: 1 }), []), platform: 'win32' });
    assert.equal(await vi.resolve(), null);
    // 설치 표시만 있고 가중치가 없으면 아직 아니다
    fs.mkdirSync(path.dirname(vi.venvPy), { recursive: true }); fs.writeFileSync(vi.venvPy, '');
    fs.writeFileSync(path.join(vi.dir, 'install.json'), '{"models":["nano"]}');
    assert.equal(await vi.resolve(), null);
    snap(vi.hf, 'nano');
    const r = await vi.resolve();
    assert.equal(r.command, vi.venvPy);
    assert.deepEqual(r.args, ['-I', '-u', ENGINE_PY]);
    assert.equal(r.env.HF_HOME, vi.hf);
    assert.equal(r.env.HF_HUB_OFFLINE, '1');
    assert.equal(r.env.ATRIUM_VOICE_MODEL, 'nano');
    assert.equal(r.env.ATRIUM_VOICE_LANGUAGE, 'ko');
    assert.equal(r.env.ATRIUM_VOICE_REVISION_NANO, VOICE_PINS.models.nano.revision);
    for (const k of ['SONIOX_API_KEY', 'ATRIUM_TOKEN']) assert.equal(k in r.env, false, k);
    assert.equal(r.env.PATH, 'p');
    const st = await vi.status();
    assert.equal(st.installed, true); assert.deepEqual(st.models, ['nano']); assert.equal(st.device, 'cpu'); assert.equal(st.recommended, 'nano');

    const vi2 = new VoiceInstall({ dataDir: dir, env: { ATRIUM_VOICE_PYTHON: 'C:/py/python.exe', ATRIUM_VOICE_HF_HOME: vi.hf }, settings: () => ({}) });
    assert.equal((await vi2.resolve()).command, 'C:/py/python.exe');
    assert.equal((await vi2.resolve()).env.ATRIUM_VOICE_LANGUAGE, '');
    const fake = { ATRIUM_VOICE_ENGINE: 'fake.mjs' };
    assert.equal((await new VoiceInstall({ dataDir: tmp(), env: fake, profile: 'real' }).resolve()), null, '실제 판은 가짜 엔진을 받지 않는다');
    assert.deepEqual((await new VoiceInstall({ dataDir: tmp(), env: fake, profile: 'dev' }).resolve()).args, ['fake.mjs']);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('설치: uv가 없으면 고정 zip을 받아 해시를 확인하고, venv·torch(GPU면 CUDA)·묶음·가중치(고정 리비전)·확인 차례로, 끝나면 표시를 쓴다', async () => {
  const dir = tmp();
  try {
    const zip = Buffer.from('zip-bytes');
    const calls = [];
    let fetched = 0;
    const events = [];
    const sysTar = path.join(dir, 'win', 'System32', 'tar.exe'); // Windows 기본 tar(bsdtar)를 쓴다: PATH의 GNU tar는 'E:\…'를 원격 호스트로 읽는다
    fs.mkdirSync(path.dirname(sysTar), { recursive: true }); fs.writeFileSync(sysTar, '');
    const vi = new VoiceInstall({ dataDir: dir, env: { PATH: 'p', SONIOX_API_KEY: 's', SystemRoot: path.join(dir, 'win') }, platform: 'win32',
      fetchFn: async (url) => { fetched++; assert.equal(url, VOICE_PINS.uv.url); return { ok: true, status: 200, arrayBuffer: async () => zip }; },
      spawn: fakeSpawn((cmd, args) => {
        if (cmd === 'nvidia-smi') return { out: 'NVIDIA GeForce RTX 4060, 8188\n' };
        if (cmd === 'uv') return { error: 'ENOENT' };
        if (cmd === sysTar) { fs.writeFileSync(path.join(args[3], 'uv.exe'), ''); return {}; }
        if (/uv\.exe$/.test(cmd) && args[0] === 'venv') { fs.mkdirSync(path.join(args.at(-1), 'Scripts'), { recursive: true }); fs.writeFileSync(path.join(args.at(-1), 'Scripts', 'python.exe'), ''); return {}; }
        if (/python\.exe$/.test(cmd) && args.includes(VOICE_PINS.models['2b'].repo)) { snap(path.join(dir, 'voice', 'hf'), '2b'); return {}; }
        if (/python\.exe$/.test(cmd)) return { out: 'cuda\n' };
        return {};
      }, calls) });
    vi.on('change', (j) => events.push(j.step || j.state));
    // 해시가 틀리면 멈춘다
    const bad = new VoiceInstall({ dataDir: dir, platform: 'win32', fetchFn: async () => ({ ok: true, arrayBuffer: async () => zip }), spawn: fakeSpawn((c) => (c === 'uv' ? { error: 'ENOENT' } : c === 'nvidia-smi' ? { code: 1 } : {}), []) });
    await assert.rejects(bad.install({ model: 'nano' }), /sha256 mismatch/);
    assert.equal(bad.job.state, 'failed');
    VOICE_PINS.uv.sha256 = crypto.createHash('sha256').update(zip).digest('hex');
    const st = await vi.install({ model: 'auto' });
    assert.equal(fetched, 1);
    assert.equal(st.installed, true);
    assert.deepEqual(st.models, ['2b'], 'GPU 8GB면 auto는 2B');
    assert.equal(vi.job.state, 'done');
    const uvCalls = calls.filter((c) => /uv\.exe$/.test(c.cmd));
    assert.ok(uvCalls[1].args.includes(VOICE_PINS.torchIndex.cuda));
    assert.ok(uvCalls[2].args.includes(VOICE_PINS.packages[0]));
    for (const c of calls) if (c.opts && c.opts.env) assert.equal('SONIOX_API_KEY' in c.opts.env, false, '설치 명령에 비밀을 넘기지 않는다');
    const w = calls.find((c) => c.args.includes(VOICE_PINS.models['2b'].repo));
    assert.ok(w.args.includes(VOICE_PINS.models['2b'].revision));
    assert.equal(w.opts.env.HF_HOME, path.join(dir, 'voice', 'hf'));
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'voice', 'install.json'), 'utf8')).device, 'cuda');
    assert.ok(['venv', 'torch', 'packages', 'weights', 'check'].every((s) => events.includes(s)));
    // 지우기는 폴더째
    vi.remove();
    assert.equal(fs.existsSync(path.join(dir, 'voice')), false);
    assert.equal((await vi.status()).installed, false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('설치 취소: 도는 명령을 끄고 cancelled로 둔다', async () => {
  const dir = tmp();
  try {
    const vi = new VoiceInstall({ dataDir: dir, platform: 'win32', spawn: fakeSpawn((c, a) => (c === 'nvidia-smi' ? { code: 1 } : c === 'uv' && a[0] === 'venv' ? { hang: true } : {}), []) });
    const p = vi.install({ model: 'nano' });
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(vi.cancel(), true);
    const st = await p;
    assert.equal(st.job.state, 'cancelled');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
