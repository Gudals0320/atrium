// 공용 음성 서버(voice-hub.mjs): 계약대로 말하고, 녹음은 한 번만 끝나고, 판 전용 엔진과 함께 돌지 않는다. 가짜 허브로 시험한다(48710은 쓰지 않는다)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { fileURLToPath } from 'node:url';
import { VoiceRelay } from '../src/voice.mjs';
import { VoiceEngine } from '../src/voice-engine.mjs';
import { VoiceHub, VoiceRouter, hubPlace, HUB_PORT, HUB_HOST } from '../src/voice-hub.mjs';
import { SETTINGS } from '../src/settings.mjs';
import { startFakeHub, installFakeHub, FAKE_TOKEN } from './fixtures/fake-voice-hub.mjs';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 5000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { const v = fn(); if (v) return v; await wait(10); } throw new Error('timeout: ' + fn); }
const FAKE_ENGINE = fileURLToPath(new URL('./fixtures/fake-voice-engine.mjs', import.meta.url));
const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'voice-hub-')), 'asr-hub');
function fakeClient() { const events = []; return { kind: 'desktop', events, sendEvent: (e, d) => events.push({ e, d }) }; }
const ends = (c) => c.events.filter((x) => x.e === 'voice.end').map((x) => x.d);
const texts = (c) => c.events.filter((x) => x.e === 'voice.text').map((x) => x.d);
const noSpawn = () => { throw new Error('must not start the hub'); };
// 돌고 있는 가짜 허브 + 클라이언트 + 중계
async function setup(hubOpt = {}, { hub: h = {}, relay = {} } = {}) {
  const dir = tmp(), logs = [];
  const fake = await startFakeHub({ dir, ...hubOpt });
  const hub = new VoiceHub({ dir, port: fake.port, spawn: noSpawn, log: (m) => logs.push(m), ...h });
  const v = new VoiceRelay({ engine: hub, log: (m) => logs.push(m), ...relay });
  return { dir, logs, fake, hub, v, end: async () => { v.closeAll(); await fake.close(); } };
}
const freePort = async () => { const f = await startFakeHub(); const p = f.port; await f.close(); return p; };
function ownEngine(env = {}) {
  const spawned = [];
  const e = new VoiceEngine({ resolve: async () => ({ command: process.execPath, args: [FAKE_ENGINE], env: { ...process.env, ...env } }), spawn: (c, a, o) => { const p = spawn(c, a, o); spawned.push(p); return p; } });
  e.spawned = spawned;
  return e;
}

test('자리: 주소는 127.0.0.1:48710 고정, 포트·폴더는 개발용 판만 바꾼다. 설정은 고르기(own 기본)다', () => {
  const env = { LOCALAPPDATA: 'L', ATRIUM_VOICE_HUB_PORT: '5000', ATRIUM_VOICE_HUB_DIR: 'D' };
  assert.deepEqual([HUB_HOST, HUB_PORT], ['127.0.0.1', 48710]);
  assert.deepEqual(hubPlace({ env, profile: 'real' }), { dir: path.join('L', 'asr-hub'), port: 48710 });
  assert.deepEqual(hubPlace({ env, profile: 'dev' }), { dir: 'D', port: 5000 });
  assert.deepEqual(hubPlace({ env: {}, profile: 'dev' }), { dir: null, port: 48710 });
  assert.deepEqual([SETTINGS.voiceServer.type, SETTINGS.voiceServer.default, SETTINGS.voiceServer.options], ['choice', 'own', ['own', 'shared']]);
  assert.equal(new VoiceHub({ dir: null }).installed(), false);
});

test('녹음 한 번: 글과 언어가 오가고, done 하나로 한 번만 끝나고, 연결을 닫는다. 토큰·글은 로그에 없다', async () => {
  const x = await setup({}, { relay: { language: () => 'ko' } });
  const c = fakeClient();
  const r = await x.v.start({}, c);
  for (let i = 0; i < 5; i++) assert.equal(x.v.onBinary(c, Buffer.alloc(16000)), true);
  await until(() => texts(c).some((t) => t.final === 'seg0:ko'));
  assert.equal(texts(c)[0].interim, 'seg0:ko…');
  x.v.stop({ id: r.id }, c);
  await until(() => ends(c).length);
  assert.equal(texts(c).pop().final, ' seg1end');
  await until(() => !x.fake.sockets.size);
  await wait(30);
  assert.deepEqual(ends(c), [{ id: r.id, reason: 'done' }], '허브가 done을 두 번 보내도 끝은 한 번');
  assert.deepEqual(x.fake.starts, [{ type: 'start', client: 'atrium', language: 'ko', partials: true }]);
  assert.equal(x.hub.open.size, 0); assert.equal(x.v.streams.size, 0);
  assert.equal(x.logs.join('\n').includes(FAKE_TOKEN), false); assert.equal(/seg\d/.test(x.logs.join('\n')), false);
  await x.end();
});

test('연결이 열리기 전에 온 소리와 멈춤은 쌓아 두었다가 차례대로 보낸다', async () => {
  const x = await setup({ acceptMs: 300 }, { hub: { openWaitMs: 20 } });
  const c = fakeClient();
  const r = await x.v.start({}, c);
  assert.equal(r.phase, 'loading');
  assert.equal(x.v.onBinary(c, Buffer.alloc(16000)), true);
  assert.equal(x.v.onBinary(c, new Int16Array(4000).buffer), true);
  x.v.stop({ id: r.id }, c);
  assert.equal(x.fake.audioBytes, 0, '아직 연결 전');
  await until(() => ends(c).length);
  assert.equal(x.fake.audioBytes, 24000);
  assert.deepEqual(texts(c).pop().final, 'seg0end');
  assert.equal(ends(c)[0].reason, 'done');
  await x.end();
});

test('모델 상태는 녹음마다: 허브가 모델을 내렸다 다시 불러오면 뒤 녹음의 말 없음·마지막 확정 시간은 준비된 뒤부터 잰다', async () => {
  const x = await setup({}, { relay: { idleMs: 250, finishWaitMs: 200 } });
  const a = fakeClient();
  await x.v.start({}, a);
  x.v.onBinary(a, Buffer.alloc(16000));
  await until(() => ends(a).length); // 말이 없어 저절로 끝난다
  assert.equal(ends(a)[0].reason, 'silence');
  // 허브가 쉬는 동안 모델을 내렸다. 다음 녹음은 다시 불러온다(말 없음 상한보다 오래)
  x.fake.unload(); x.fake.opt.loadMs = 700;
  const b = fakeClient();
  const r = await x.v.start({}, b);
  assert.equal(r.phase, 'loading', '앞 녹음의 준비됨을 물려받지 않는다');
  x.v.onBinary(b, Buffer.alloc(16000));
  await wait(450);
  assert.equal(ends(b).length, 0, '불러오는 동안은 말 없음을 재지 않는다');
  x.v.stop({ id: r.id }, b); // 불러오는 중에 멈춤: finishWaitMs(200)가 지나도 기다린다
  await until(() => ends(b).length);
  assert.equal(ends(b)[0].reason, 'done');
  assert.ok(b.events.some((e) => e.e === 'voice.state' && e.d.phase === 'ready'));
  // 두 녹음이 겹쳐도 상태 알림은 그 녹음에만 간다
  const d = fakeClient(), e = fakeClient();
  await x.v.start({}, d); await x.v.start({}, e);
  d.events.length = 0;
  x.hub.emit('phase', 'ready', x.v.streams.get(e).n);
  const router = new VoiceRouter({ own: ownEngine(), hub: x.hub, mode: () => 'shared' });
  const got = []; router.on('phase', (...p) => got.push(p));
  x.hub.emit('phase', 'ready', 7);
  assert.deepEqual(got, [['ready', [7]]]);
  await x.end();
});

test('허브 오류는 판의 오류로, 한 번만. 넘어가지 않는다', async () => {
  for (const [code, want] of [['busy', 'voice_busy'], ['not_installed', 'hub_no_model'], ['out_of_memory', 'hub_memory'], ['engine_load', 'engine_load'], ['overloaded', 'engine_exit'], ['whatever_new', 'engine_exit'], ['constructor', 'engine_exit']]) {
    const x = await setup({ startError: code });
    const c = fakeClient();
    await assert.rejects(x.v.start({}, c), (e) => e.code === want, code);
    assert.equal(ends(c).length, 0, '시작이 실패로 답했으면 voice.end는 없다');
    assert.equal(x.v.streams.size + x.v.byN.size + x.hub.open.size, 0);
    await x.end();
  }
  const x = await setup();
  // 시작한 뒤의 오류 → voice.end 하나
  const c = fakeClient();
  await x.v.start({}, c);
  x.fake.say({ type: 'error', code: 'out_of_memory' }); x.fake.say({ type: 'done' });
  await until(() => ends(c).length); await wait(30);
  assert.deepEqual(ends(c).map((e) => e.error), ['hub_memory']);
  // 연결이 끊김
  const d = fakeClient();
  await x.v.start({}, d);
  x.fake.cut();
  await until(() => ends(d).length);
  assert.deepEqual(ends(d).map((e) => e.error), ['engine_exit']);
  // done을 안 줌
  x.fake.opt.noDone = true; x.v.finishWaitMs = 100;
  const f = fakeClient();
  const r = await x.v.start({}, f);
  await until(() => x.hub.phaseOf(x.v.streams.get(f).n) === 'ready');
  x.v.stop({ id: r.id }, f);
  await until(() => ends(f).length);
  assert.equal(ends(f)[0].error, 'timeout');
  await until(() => !x.fake.sockets.size);
  await x.end();
});

test('버리기: 창이 끊기거나 판이 끝나면 그 연결만 닫고, 허브의 모델은 내리지 않는다', async () => {
  const x = await setup();
  const a = fakeClient(), b = fakeClient();
  await x.v.start({}, a); await x.v.start({}, b);
  assert.equal(x.fake.sockets.size, 2);
  x.v.dropClient(a);
  await until(() => x.fake.sockets.size === 1);
  x.v.closeAll();
  await until(() => x.fake.sockets.size === 0);
  assert.equal(a.events.filter((e) => e.e === 'voice.end').length, 0);
  assert.deepEqual(x.fake.requests.filter((q) => !q.startsWith('WS ')), [], '내리기·끄기 요청이 없다');
  assert.equal(x.fake.phase, 'ready');
  // 연결을 기다리는 사이 끊김
  x.fake.opt.acceptMs = 200;
  const c = fakeClient();
  const p = x.v.start({}, c);
  await wait(50); x.v.dropClient(c);
  await assert.rejects(p);
  await wait(300);
  assert.equal(x.hub.open.size, 0); assert.equal(x.fake.sockets.size, 0); assert.equal(x.fake.starts.length, 2);
  await x.end();
});

test('설치 안 됨·뜨지 않음: 분명한 오류로 끝나고, 뜨지 않으면 계약대로 띄운 뒤 연결한다', async () => {
  const dir = tmp(), port = await freePort(), logs = [], spawned = [];
  let onSpawn = () => {};
  const hub = new VoiceHub({ dir, port, connectMs: 600, retryMs: 30, log: (m) => logs.push(m), spawn: (c, a, o) => { const p = Object.assign(new EventEmitter(), { unref: () => { p.unrefed = true; }, kill: () => assert.fail('허브를 끄지 않는다') }); spawned.push({ c, a, o, p }); onSpawn(); return p; } });
  const v = new VoiceRelay({ engine: hub });
  await assert.rejects(v.start({}, fakeClient()), (e) => e.code === 'voice_no_hub' && /not installed/.test(e.message));
  assert.equal(await hub.warm(), false);
  assert.deepEqual(await hub.info(), { installed: false, running: false });
  assert.equal(spawned.length, 0);

  installFakeHub(dir, { token: false }); // 설치만 하고 한 번도 안 떴다(토큰 없음)
  const c0 = fakeClient();
  const s0 = v.start({}, c0).catch((e) => ({ code: e.code }));
  const r0 = await s0;
  if (!r0.code) await until(() => ends(c0).length);
  assert.equal(r0.code || ends(c0)[0].error, 'voice_hub_down');
  assert.equal(spawned.length, 1, '되풀이해 띄우지 않는다');
  const { c, a, o, p } = spawned[0];
  assert.equal(c, path.join(dir, 'venv', 'Scripts', 'pythonw.exe'));
  assert.deepEqual(a, ['-I', path.join(dir, 'app', 'run.py'), 'serve']);
  assert.deepEqual([o.detached, o.stdio, o.cwd, o.windowsHide, p.unrefed], [true, 'ignore', dir, true, true]);
  assert.equal(Object.keys(o.env).some((k) => /^ATRIUM_/.test(k)), false);
  p.emit('error', Object.assign(new Error('x'), { code: 'ENOENT' })); // 띄우기 실패가 판을 죽이지 않는다

  // 이번에는 뜬다: 그동안의 소리도 간다
  hub.startedAt = 0; hub.connectMs = 5000; hub.openWaitMs = 20;
  let fake = null;
  onSpawn = () => setTimeout(async () => { fake = await startFakeHub({ dir, port }); }, 200);
  const d = fakeClient();
  const r = await v.start({}, d);
  v.onBinary(d, Buffer.alloc(16000));
  v.stop({ id: r.id }, d);
  await until(() => ends(d).length, 8000);
  assert.equal(ends(d)[0].reason, 'done');
  assert.equal(fake.audioBytes, 16000);
  assert.equal(spawned.length, 2);
  // 토큰이 틀리면 되풀이하지 않고 실패한다
  fs.writeFileSync(path.join(dir, 'token'), 'wrong-secret');
  await assert.rejects(v.start({}, fakeClient()), (e) => e.code === 'voice_hub_down');
  assert.equal(spawned.length, 2);
  assert.equal(/wrong-secret|fake-hub-dev/.test(logs.join('\n')), false);
  await fake.close();
});

test('미리 불러오기와 상태: warm은 /v1/load, 상태는 보기만 하고 다른 프로그램의 이름을 넘기지 않는다', async () => {
  const x = await setup();
  assert.deepEqual(await x.v.warm(), { ok: true, phase: 'loading' });
  await until(() => x.fake.phase === 'ready');
  const s = await x.hub.info();
  assert.deepEqual(s, { installed: true, running: true, phase: 'ready', model: 'nano', device: 'cuda', reason: 'low_vram', error: null });
  assert.deepEqual(x.fake.requests, ['POST /v1/load', 'GET /v1/status']);
  await x.fake.close();
  assert.deepEqual(await x.hub.info(), { installed: true, running: false }, '꺼져 있어도 띄우지 않는다(spawn이 불리면 실패한다)');
});

test('갈림길: shared 동안 판 전용 엔진은 뜨지 않고, 바꾸면 쉬는 엔진은 곧, 녹음 중이면 끝난 뒤 끈다. 되돌리면 다시 시작 없이 된다', async () => {
  const x = await setup();
  const own = ownEngine();
  let mode = 'own';
  const router = new VoiceRouter({ own, hub: x.hub, mode: () => mode });
  const v = new VoiceRelay({ engine: router });
  // own: 허브에 아무 요청도 하지 않는다
  await v.warm();
  await until(() => own.phase === 'ready');
  const a = fakeClient();
  const ra = await v.start({}, a);
  assert.equal(ra.phase, 'ready');
  assert.deepEqual(x.fake.requests, []);
  // 녹음 중에 shared로: 이 녹음은 끝까지 가고, 새 녹음은 허브로
  mode = 'shared'; router.settle();
  assert.ok(own.proc, '녹음 중에는 끄지 않는다');
  const b = fakeClient();
  await v.start({}, b);
  assert.equal(x.fake.starts.length, 1);
  v.onBinary(a, Buffer.alloc(64000)); v.onBinary(b, Buffer.alloc(16000));
  await until(() => texts(a).some((t) => t.final === 'seg0'));
  assert.equal(x.fake.audioBytes, 16000, '소리는 시작한 엔진으로만');
  v.stop({ id: ra.id }, a);
  await until(() => ends(a).length);
  assert.equal(ends(a)[0].reason, 'done');
  await until(() => !own.proc);
  assert.equal(ends(b).length, 0, '판 전용 엔진이 끝나도 허브의 녹음은 그대로');
  assert.equal((await v.warm()).ok, true);
  assert.equal(own.spawned.length, 1, 'shared 동안 판 전용 엔진은 뜨지 않는다(미리 불러오기 포함)');
  // 되돌리기: 허브의 녹음은 허브에서 끝나고, 새 녹음은 판 전용 엔진으로
  mode = 'own'; router.settle();
  const c = fakeClient();
  await v.start({}, c);
  assert.equal(own.spawned.length, 2);
  v.closeSome((s) => router.onOwn().includes(s.n)); // 판 전용 엔진 지우기: 그 엔진의 녹음만 버린다
  assert.equal(v.streams.size, 1);
  v.stop({}, b);
  await until(() => ends(b).length);
  assert.equal(ends(b)[0].reason, 'done');
  // 쉬는 엔진은 바꾸자마자 끈다. 끄는 중에 되돌려 시작해도 죽어 가는 엔진에 붙지 않는다
  await until(() => own.phase === 'ready');
  mode = 'shared'; router.settle();
  mode = 'own';
  const d = fakeClient();
  await v.start({}, d);
  assert.equal(own.spawned.length, 3);
  v.onBinary(d, Buffer.alloc(64000));
  await until(() => texts(d).some((t) => t.final === 'seg0'));
  assert.equal(ends(d).length, 0);
  // 뜨는 사이에 shared로 바꿔도 남지 않는다
  v.closeAll(); await until(() => !own.proc);
  const w = v.warm(); mode = 'shared'; await w;
  await until(() => !own.proc && !router.ownStop);
  v.closeAll();
  await x.end();
});

test('갈림길에서도 B17: 엔진이 꺼지기를 기다리거나 뜨는 사이에 버린 녹음은 엔진에 남지 않는다', async () => {
  for (const at of ['stop', 'open']) {
    const own = ownEngine();
    const router = new VoiceRouter({ own, hub: new VoiceHub({ dir: tmp() }), mode: () => 'own' });
    const v = new VoiceRelay({ engine: router });
    if (at === 'stop') { await v.warm(); await until(() => own.phase === 'ready'); router.stopOwn('settings'); }
    const c = fakeClient();
    const p = v.start({}, c);
    while (!router.routes.size) await null; // 시작이 끝나기 전의 틈(시간으로 기다리면 지나친다)
    v.dropClient(c);
    await assert.rejects(p);
    assert.equal(own.open.size, 0, at); assert.equal(router.routes.size, 0, at); assert.equal(v.streams.size, 0, at);
    if (at === 'stop') assert.equal(own.spawned.length, 1, '버린 녹음 때문에 엔진을 다시 띄우지 않는다');
    v.closeAll(); await until(() => !own.proc);
  }
});

test('공용으로 바꾼 직후: 허브는 판 전용 엔진이 메모리를 돌려준 뒤에 부르고, 그동안의 소리는 잃지 않는다', async () => {
  const x = await setup({}, { hub: { openWaitMs: 20 } });
  const own = ownEngine({ FAKE_IGNORE_QUIT: '1' });
  own.stopKillMs = 300; // 늦게 꺼지는 엔진
  let mode = 'own';
  const v = new VoiceRelay({ engine: new VoiceRouter({ own, hub: x.hub, mode: () => mode }) });
  await v.warm(); await until(() => own.phase === 'ready');
  mode = 'shared';
  const warm = v.warm();
  const c = fakeClient();
  const r = await v.start({}, c);
  v.onBinary(c, Buffer.alloc(16000));
  v.stop({ id: r.id }, c);
  assert.ok(own.proc); assert.deepEqual(x.fake.requests, [], '아직 끄는 중이면 허브를 부르지 않는다');
  await until(() => ends(c).length);
  assert.equal(own.proc, null);
  assert.equal(ends(c)[0].reason, 'done'); assert.equal(x.fake.audioBytes, 16000);
  await warm; v.closeAll();
  await x.end();
});

test('shared에서 허브를 못 쓰면 오류로 끝나고 판 전용 엔진으로 넘어가지 않는다', async () => {
  const own = ownEngine();
  const router = new VoiceRouter({ own, hub: new VoiceHub({ dir: tmp() }), mode: () => 'shared' });
  const v = new VoiceRelay({ engine: router });
  await assert.rejects(v.start({}, fakeClient()), (e) => e.code === 'voice_no_hub');
  assert.deepEqual(await v.warm(), { ok: false, phase: 'off' });
  assert.equal(own.spawned.length, 0);
});

test('판 전용 엔진의 자동 고르기: 남은 GPU 메모리는 nvidia-smi에 묻고, 못 물으면 torch의 값', (t) => {
  const py = fileURLToPath(new URL('../src/voice-engine.py', import.meta.url));
  const code = [
    'import importlib.util, subprocess, sys, types',
    's = importlib.util.spec_from_file_location("ve", sys.argv[1]); ve = importlib.util.module_from_spec(s); s.loader.exec_module(ve)',
    'torch = types.SimpleNamespace(cuda=types.SimpleNamespace(mem_get_info=lambda: (7 * 1024 ** 3, 8 * 1024 ** 3), get_device_properties=lambda i: types.SimpleNamespace(uuid="u-1")))',
    'seen = []',
    'def run(cmd, **k): seen.append(cmd); return types.SimpleNamespace(stdout=b"1024\\n")',
    'def boom(cmd, **k): raise FileNotFoundError()',
    've.subprocess.run = run; a = ve.free_memory(torch)',
    've.subprocess.run = boom; b = ve.free_memory(torch)',
    'def pick(mib, cuda=True): ve.subprocess.run = lambda cmd, **k: types.SimpleNamespace(stdout=str(mib).encode()); return ve.auto_variant(torch, cuda)',
    'picks = [pick(0), pick(4915), pick(4916), pick(8000), pick(8000, False)]', // 4.8 GiB = 4915.2 MiB
    'torch.cuda.mem_get_info = boom; ve.subprocess.run = boom; picks.append(ve.auto_variant(torch, True))', // 둘 다 못 물으면 Nano
    'print(a // 1024 ** 2, b // 1024 ** 2, "GPU-u-1" in seen[0], ve.MIN_FREE_2B / 1024 ** 3, *picks)',
  ].join('\n');
  const r = spawnSync('python', ['-B', '-c', code, py], { encoding: 'utf8', windowsHide: true });
  if (r.error || r.status === 9009) return t.skip('python 없음');
  assert.equal(r.stdout.trim(), '1024 7168 True 4.8 nano nano 2b 2b nano nano', r.stderr);
  const src = fs.readFileSync(py, 'utf8');
  assert.match(src, /variant = auto_variant\(torch, cuda\)/);
});
