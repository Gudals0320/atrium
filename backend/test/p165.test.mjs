// P165 음성 입력 중계(voice.mjs) → 로컬 엔진(voice-engine.mjs)과 판 API 웹소켓의 바이너리 프레임(api.mjs).
// 파이썬·모델 대신 같은 stdio 틀을 말하는 가짜 엔진(fixtures/fake-voice-engine.mjs)으로 시험한다
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { WebSocket } from 'ws';
import { VoiceRelay, joinFinal, NO_ENGINE_MESSAGE } from '../src/voice.mjs';
import * as voiceMod from '../src/voice.mjs';
import { VoiceEngine, frame } from '../src/voice-engine.mjs';
import { ApiServer } from '../src/api.mjs';
import fs from 'node:fs';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 4000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { const v = fn(); if (v) return v; await wait(10); } throw new Error('timeout: ' + fn); }
const FAKE = fileURLToPath(new URL('./fixtures/fake-voice-engine.mjs', import.meta.url));
// 가짜 엔진(같은 stdio 틀을 말하는 node 스크립트)을 띄우는 VoiceEngine. env로 가짜의 동작을 고른다
function fakeEngine(env = {}, opts = {}) {
  const spawned = [];
  const e = new VoiceEngine({ resolve: async () => (opts.missing ? null : { command: process.execPath, args: [FAKE], env: { ...process.env, ...env } }), spawn: (c, a, o) => { const p = spawn(c, a, o); spawned.push(p); return p; }, ...opts });
  e.spawned = spawned;
  return e;
}
function fakeClient(extra = {}) { const events = []; return { kind: 'desktop', events, sendEvent: (e, d) => events.push({ e, d }), ...extra }; }
const endOf = (c) => c.events.find((x) => x.e === 'voice.end');
const texts = (c) => c.events.filter((x) => x.e === 'voice.text').map((x) => x.d);
async function stopEngine(e) { const p = e.proc; e.stop('test'); if (p && p.exitCode == null) await new Promise((r) => p.once('exit', r)); }


test('바깥 전사 서비스의 흔적이 없다: 키 읽기·주소·모델 상수가 없다', () => {
  for (const k of ['SONIOX_URL', 'SONIOX_MODEL', 'sonioxConfig', 'sonioxTokens', 'makeKeyReader', 'NO_KEY_MESSAGE']) assert.equal(k in voiceMod, false, k);
  assert.match(NO_ENGINE_MESSAGE, /Settings › Voice/);
});

test('틀: 종류 1바이트 + 녹음 번호 + 길이 + 몸', () => {
  const f = frame('audio', 7, Buffer.from([1, 2, 3]));
  assert.deepEqual([f.readUInt8(0), f.readUInt32LE(1), f.readUInt32LE(5), [...f.subarray(9)]], [2, 7, 3, [1, 2, 3]]);
  const g = frame('open', 1, JSON.stringify({ language: 'ko' }));
  assert.deepEqual(JSON.parse(String(g.subarray(9))), { language: 'ko' });
  const h = frame('audio', 1, new Int16Array([1, -1]).buffer);
  assert.equal(h.readUInt32LE(5), 4);
});

test('joinFinal: 앞 확정 글이 있으면 빈칸 하나로 잇고, 빈 글은 버린다', () => {
  assert.equal(joinFinal('', ' 안녕 '), '안녕');
  assert.equal(joinFinal('안녕', 'hello'), ' hello');
  assert.equal(joinFinal('안녕', '  '), '');
});

test('엔진이 설치되지 않았으면 voice_no_engine으로 거절하고 아무것도 띄우지 않는다. warm도 아무것도 안 한다', async () => {
  const e = fakeEngine({}, { missing: true });
  const v = new VoiceRelay({ engine: e });
  await assert.rejects(v.start({}, fakeClient()), (x) => x.code === 'voice_no_engine' && /Settings › Voice/.test(x.message));
  assert.deepEqual(await v.warm(), { ok: false, phase: 'off' });
  assert.equal(e.spawned.length, 0);
  assert.equal(v.streams.size, 0);
});

test('녹음 한 번: 불러오는 동안 소리를 받아 두고, 미리보기는 interim, 확정은 final, 멈추면 남은 소리를 확정하고 끝', async () => {
  const logs = [];
  const e = fakeEngine({ FAKE_LOAD_MS: '150' });
  const v = new VoiceRelay({ engine: e, log: (m) => logs.push(m) });
  const c = fakeClient();
  const r = await v.start({}, c);
  assert.equal(r.sampleRate, 16000);
  assert.equal(r.phase, 'loading');
  // 불러오는 중에 보낸 소리(첫 음절)도 버리지 않는다
  for (let i = 0; i < 5; i++) assert.equal(v.onBinary(c, Buffer.alloc(16000)), true); // 80000바이트 = 확정 하나 + 남은 16000
  assert.equal(v.onBinary(c, Buffer.alloc(0)), false);
  assert.equal(v.onBinary(c, Buffer.alloc(v.maxFrame + 1)), false, '너무 큰 프레임은 버린다');
  assert.equal(v.onBinary(fakeClient(), Buffer.alloc(10)), false, '녹음이 없는 클라이언트의 소리는 버린다');
  await until(() => c.events.some((x) => x.e === 'voice.state' && x.d.phase === 'ready'));
  await until(() => texts(c).some((t) => t.final === 'seg0'));
  const tx = texts(c);
  assert.deepEqual(tx[0], { id: r.id, final: '', interim: 'seg0…' }, '미리보기가 먼저');
  assert.deepEqual(v.stop({ id: r.id }, c), { ok: true });
  assert.equal(v.onBinary(c, Buffer.alloc(10)), false, '멈추는 중에는 소리를 받지 않는다');
  await until(() => endOf(c));
  const last = texts(c).pop();
  assert.deepEqual(last, { id: r.id, final: ' seg1end', interim: '', seq: 2 }, '멈출 때 남은 소리도 확정해 잇는다(seq: 확정 토막 번호, 다듬기 voice.fix가 가리킨다)');
  assert.deepEqual(endOf(c).d, { id: r.id, reason: 'done' });
  assert.equal(v.streams.size, 0);
  assert.equal(logs.join('\n').includes('seg0'), false, '로그에 전사 글이 없다');
  assert.ok(logs.some((l) => /^voice v1 start \(desktop, 1\/3, engine /.test(l)));
  // 같은 엔진(모델)을 다시 쓴다: 두 번째 녹음은 곧 ready
  const c2 = fakeClient();
  const r2 = await v.start({}, c2);
  assert.equal(r2.phase, 'ready');
  assert.equal(e.spawned.length, 1);
  v.stop({ id: r2.id }, c2);
  await until(() => endOf(c2));
  await stopEngine(e);
});

test('언어 설정: auto가 아니면 엔진에 language를 넘긴다', async () => {
  const e = fakeEngine();
  const v = new VoiceRelay({ engine: e, language: () => 'ko' });
  const c = fakeClient();
  await v.start({}, c);
  v.onBinary(c, Buffer.alloc(64000));
  await until(() => texts(c).some((t) => t.final === 'seg0:ko'));
  v.closeAll();
  await stopEngine(e);
});

test('동시 상한: 판 전체 maxStreams, 한 클라이언트는 하나(다시 시작하면 옛 것을 닫는다). 모델 하나를 같이 쓴다', async () => {
  const e = fakeEngine();
  const v = new VoiceRelay({ engine: e, maxStreams: 2 });
  const a = fakeClient(), b = fakeClient(), c = fakeClient();
  const ra = await v.start({}, a);
  await v.start({}, b);
  await assert.rejects(v.start({}, c), (x) => x.code === 'voice_busy');
  const ra2 = await v.start({}, a);
  assert.notEqual(ra2.id, ra.id);
  assert.equal(v.streams.size, 2);
  assert.ok(a.events.some((x) => x.e === 'voice.end' && x.d.id === ra.id));
  v.onBinary(a, Buffer.alloc(64000)); v.onBinary(b, Buffer.alloc(64000));
  await until(() => texts(a).some((t) => t.final === 'seg0') && texts(b).some((t) => t.final === 'seg0'));
  assert.equal(e.spawned.length, 1);
  v.closeAll();
  assert.equal(v.streams.size, 0);
  await stopEngine(e);
});

test('길이 상한: maxMs가 지나면 멈추고 남은 소리를 확정한 뒤 limit으로 끝', async () => {
  const e = fakeEngine();
  const v = new VoiceRelay({ engine: e, maxMs: 150 });
  const c = fakeClient();
  await v.start({}, c);
  v.onBinary(c, Buffer.alloc(3200));
  await until(() => endOf(c));
  assert.equal(endOf(c).d.reason, 'limit');
  assert.ok(texts(c).some((t) => t.final === 'seg0end'));
  await stopEngine(e);
});

test('끊김·실패: 클라이언트가 끊기면 버리고, 엔진이 죽으면 error(engine_exit), 불러오기 실패는 error(engine_load), 확정을 못 받으면 error(timeout)', async () => {
  const e = fakeEngine();
  const v = new VoiceRelay({ engine: e });
  const a = fakeClient();
  await v.start({}, a);
  v.dropClient(a);
  assert.equal(v.streams.size, 0);
  assert.equal(a.events.length, 0, '끊긴 클라이언트에는 보내지 않는다');
  await stopEngine(e);

  const e2 = fakeEngine({ FAKE_CRASH_ON_AUDIO: '1' });
  const v2 = new VoiceRelay({ engine: e2 });
  const b = fakeClient();
  await v2.start({}, b);
  v2.onBinary(b, Buffer.alloc(320));
  await until(() => endOf(b));
  assert.deepEqual(endOf(b).d, { id: endOf(b).d.id, reason: 'error', error: 'engine_exit' });
  assert.equal(v2.streams.size, 0);
  // 죽은 뒤 다음 시작은 다시 띄운다(재시도)
  const b2 = fakeClient();
  await v2.start({}, b2);
  assert.equal(e2.spawned.length, 2);
  v2.closeAll(); await stopEngine(e2);

  const e3 = fakeEngine({ FAKE_FAIL_LOAD: '1' });
  const v3 = new VoiceRelay({ engine: e3 });
  const c = fakeClient();
  await v3.start({}, c);
  await until(() => endOf(c));
  assert.equal(endOf(c).d.error, 'engine_load');
  assert.equal(e3.status().error, 'OSError');
  await stopEngine(e3);

  const e4 = fakeEngine({ FAKE_NO_DONE: '1' });
  const v4 = new VoiceRelay({ engine: e4, finishWaitMs: 200 });
  const d = fakeClient();
  const r = await v4.start({}, d);
  await until(() => e4.phase === 'ready');
  v4.stop({ id: r.id, reason: 'send' }, d);
  await until(() => endOf(d));
  assert.deepEqual(endOf(d).d, { id: r.id, reason: 'error', error: 'timeout' }, '마지막 확정을 못 받으면 성공으로 알리지 않는다');
  await stopEngine(e4);
});

test('멈춘 때 아직 불러오는 중이면 시간 재기는 준비된 뒤부터(긴 냉시작에도 마지막 소리를 잃지 않는다)', async () => {
  const e = fakeEngine({ FAKE_LOAD_MS: '400' });
  const v = new VoiceRelay({ engine: e, finishWaitMs: 200 });
  const c = fakeClient();
  const r = await v.start({}, c);
  v.onBinary(c, Buffer.alloc(8000));
  v.stop({ id: r.id }, c);
  await until(() => endOf(c), 3000);
  assert.deepEqual(endOf(c).d, { id: r.id, reason: 'done' });
  assert.ok(texts(c).some((t) => t.final === 'seg0end'));
  await stopEngine(e);
});

test('미리 불러오기(voice.warm)와 쉬면 내리기: 녹음이 없고 idleUnloadMs가 지나면 엔진을 끈다', async () => {
  const logs = [];
  const e = fakeEngine({}, { idleUnloadMs: 200, log: (m) => logs.push(m) });
  const v = new VoiceRelay({ engine: e });
  const w = await v.handlers['voice.warm']({}, fakeClient());
  assert.equal(w.ok, true);
  await until(() => e.phase === 'ready');
  await until(() => e.phase === 'off', 3000);
  assert.ok(logs.some((l) => /voice engine stop idle/.test(l)));
  // 녹음 중에는 내리지 않는다
  const c = fakeClient();
  await v.start({}, c);
  await wait(400);
  assert.equal(e.phase, 'ready');
  v.closeAll();
  await stopEngine(e);
});

test('판 API 웹소켓: 인증된 연결만, 바이너리 프레임은 그 연결의 녹음으로(이 PC·짝 맺은 기기 같은 길)', async () => {
  const e = fakeEngine();
  const voice = new VoiceRelay({ engine: e });
  const api = new ApiServer({ token: 'tok', handlers: { ...voice.handlers }, authorize: (req) => { const u = new URL(req.url, 'http://x'); const k = u.searchParams.get('k'); return k === 'tok' ? { kind: 'local' } : k === 'dev' ? { kind: 'device', device: { id: 'd1', name: 'phone' }, remote: true } : null; }, onBinary: (c, d) => voice.onBinary(c, d), onClose: (c) => voice.dropClient(c) });
  const server = http.createServer();
  server.on('upgrade', (req, sock, head) => api.handleUpgrade(req, sock, head));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const bad = new WebSocket('ws://127.0.0.1:' + port + '/api');
  const badErr = await new Promise((r) => { bad.on('unexpected-response', (_q, res) => r(res.statusCode)); bad.on('error', () => r('error')); });
  assert.equal(badErr, 401);
  for (const k of ['tok', 'dev']) {
    const ws = new WebSocket('ws://127.0.0.1:' + port + '/api?k=' + k);
    await new Promise((r) => ws.on('open', r));
    const msgs = [];
    ws.on('message', (d) => msgs.push(JSON.parse(String(d))));
    ws.send(Buffer.alloc(100)); // 녹음 전 소리는 버린다
    ws.send(JSON.stringify({ id: 1, method: 'voice.warm', params: {} }));
    ws.send(JSON.stringify({ id: 2, method: 'voice.start', params: {} }));
    const res = await until(() => msgs.find((m) => m.id === 2));
    assert.ok(res.result && res.result.id);
    ws.send(Buffer.alloc(64000));
    await until(() => msgs.find((m) => m.event === 'voice.text' && m.data.final === 'seg0'));
    ws.send(JSON.stringify({ id: 3, method: 'voice.stop', params: { id: res.result.id } }));
    await until(() => msgs.find((m) => m.event === 'voice.end'));
    assert.equal(msgs.find((m) => m.event === 'voice.end').data.reason, 'done');
    ws.close();
  }
  const ws = new WebSocket('ws://127.0.0.1:' + port + '/api?k=dev');
  await new Promise((r) => ws.on('open', r));
  ws.send(JSON.stringify({ id: 1, method: 'voice.start', params: {} }));
  await until(() => voice.streams.size === 1);
  ws.terminate();
  await until(() => voice.streams.size === 0);
  api.close();
  await new Promise((r) => server.close(r));
  await stopEngine(e);
});

test('불변식: 엔진은 stdin을 읽기 전에 메인 스레드에서 모델을 불러오고, 끌 때는 프로세스 트리째 끈다', () => {
  // Windows: 한 스레드가 파이프 stdin을 읽으며 막혀 있는 동안 다른 스레드가 torch·numpy를 import하면 멈춘다(옛 버그: 소리가 안 들어오면 불러오기가 끝나지 않음, 판에서 냉시작 30초+)
  const py = fs.readFileSync(new URL('../src/voice-engine.py', import.meta.url), 'utf8');
  const main = py.slice(py.indexOf('def main():'));
  assert.ok(main.indexOf('engine.load()') > 0 && main.indexOf('engine.load()') < main.indexOf('engine.run('), 'main: load() 다음 run()');
  assert.match(py, /self\.transcribe\(b"\\0\\0" \* \(RATE \/\/ 2\)\)/, '불러올 때 한 번 돌려 늦게 부르는 라이브러리를 미리 불러 둔다');
  // venv의 python.exe는 실행기라 진짜 python을 자식으로 띄운다: 실행기만 끄면 자식이 GPU 메모리를 쥔 채 남는다
  const mjs = fs.readFileSync(new URL('../src/voice-engine.mjs', import.meta.url), 'utf8');
  assert.match(mjs, /execFile\('taskkill', \['\/T', '\/F', '\/PID'/);
  assert.match(mjs, /killFn = killTree, stopKillMs = 3000/, '끄기 3초 뒤 강제 종료는 기본으로 트리째(감사 P01: 시험만 바꿔 끼운다)');
  assert.match(mjs, /this\.killFn\(p\)/);
  assert.equal(/p\.kill\(\)/.test(mjs), false, '실행기만 끄는 kill()이 없다');
});
