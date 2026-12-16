// 감사(정적 백엔드, 84d52439) B16·B17·P01과 흔들리던 P165 쉬면 내리기 시험: 음성 엔진 띄우기 실패·같은 클라이언트의 겹친 시작·끄기 타이머·불러오는 중 내리기.
// 불변식:
//   1. 엔진 실행 파일을 띄우지 못하면(spawn error, exit 없음) 시작은 실패로 끝나고 실패한 자식은 남지 않는다. 다음 시작은 새 자식을 띄운다(B16)
//   2. 같은 클라이언트의 voice.start 둘이 겹쳐도 녹음은 하나만 남는다(앞 녹음은 replaced). 시작을 기다리는 사이 연결이 끊기면 녹음이 남지 않는다(B17)
//   3. 정상 종료한 엔진에는 강제 종료를 보내지 않는다. quit에 끝나지 않으면 강제 종료한다(P01)
//   4. 모델을 불러오는 동안에는 쉬면 내리기를 하지 않는다. 준비된 뒤부터 잰다(P165 흔들림)
// 파이썬·모델·마이크 없이 돈다(가짜 엔진 fixtures/fake-voice-engine.mjs, 가짜 엔진 객체).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { EventEmitter } from 'node:events';
import { VoiceRelay } from '../src/voice.mjs';
import { VoiceEngine } from '../src/voice-engine.mjs';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 5000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { const v = fn(); if (v) return v; await wait(10); } throw new Error('timeout: ' + fn); }
const FAKE = fileURLToPath(new URL('./fixtures/fake-voice-engine.mjs', import.meta.url));
function fakeClient() { const events = []; return { kind: 'desktop', events, sendEvent: (e, d) => events.push({ e, d }) }; }
function realEngine(env = {}, opts = {}) {
  const spawned = [];
  const e = new VoiceEngine({ resolve: async () => ({ command: process.execPath, args: [FAKE], env: { ...process.env, ...env } }), spawn: (c, a, o) => { const p = spawn(c, a, o); spawned.push(p); return p; }, ...opts });
  e.spawned = spawned;
  return e;
}

test('B16 엔진 실행 파일을 띄우지 못하면 시작은 엔진 실패로 끝나고, 실패한 자식을 버린 뒤 다음 시작은 새로 띄운다', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-voice-b16-'));
  const missing = path.join(dir, 'no-such-python.exe');
  const spawned = [];
  const e = new VoiceEngine({ resolve: async () => ({ command: missing, args: [] }), spawn: (c, a, o) => { const p = spawn(c, a, o); spawned.push(p); return p; } });
  const v = new VoiceRelay({ engine: e });
  const c = fakeClient();
  await assert.rejects(v.start({}, c), (x) => x.code === 'engine_exit');
  assert.equal(e.proc, null, '띄우지 못한 자식을 쥐고 있지 않는다');
  assert.equal(e.phase, 'error');
  assert.equal(e.status().error, 'ENOENT');
  assert.equal(e.open.size, 0);
  assert.equal(v.streams.size, 0); assert.equal(v.byN.size, 0);
  await assert.rejects(v.start({}, c), (x) => x.code === 'engine_exit');
  assert.equal(spawned.length, 2, '다음 시작은 같은 실패 객체를 다시 쓰지 않고 새로 띄운다');
  assert.notEqual(spawned[0], spawned[1]);
  assert.deepEqual(await v.warm(), { ok: false, phase: 'error' });
  assert.equal(v.streams.size, 0);
});

// 가짜 엔진 객체: available·openStream이 한 틱씩 기다린다(겹친 시작의 사이)
function lazyEngine() {
  const e = new EventEmitter();
  Object.assign(e, { phase: 'ready', open: new Set(),
    available: async () => { await wait(5); return true; },
    openStream: async (n) => { await wait(5); e.open.add(n); return true; },
    audio: () => true, close: () => {}, abort: (n) => { e.open.delete(n); },
    warm: async () => true, stop: async () => {}, status: () => ({ phase: e.phase, streams: e.open.size }) });
  return e;
}

test('B17 같은 클라이언트의 시작 둘이 겹쳐도 녹음은 하나만 남고(앞 녹음은 replaced), 연결이 끊기면 모두 정리된다', async () => {
  const e = lazyEngine();
  const v = new VoiceRelay({ engine: e, idleMs: 0 });
  const c = fakeClient();
  const [r1, r2] = await Promise.all([v.start({}, c), v.start({}, c)]);
  assert.notEqual(r1.id, r2.id);
  assert.equal(v.streams.size, 1); assert.equal(v.byN.size, 1); assert.equal(e.open.size, 1, '엔진에 열린 녹음도 하나');
  assert.equal(v.streams.get(c).id, r2.id, '뒤 시작이 남는다');
  assert.deepEqual(c.events.find((x) => x.e === 'voice.end').d, { id: r1.id, reason: 'done' }, '앞 녹음은 replaced로 끝났다고 알린다');
  v.dropClient(c);
  assert.equal(v.streams.size, 0); assert.equal(v.byN.size, 0); assert.equal(e.open.size, 0);
});

test('B17 시작을 기다리는 사이 연결이 끊기면 녹음이 남지 않는다(엔진에도)', async () => {
  for (const at of [0, 7]) { // 0: available을 기다리는 중, 7: openStream을 기다리는 중
    const e = lazyEngine();
    const v = new VoiceRelay({ engine: e, idleMs: 0 });
    const c = fakeClient();
    const p = v.start({}, c);
    if (at) await wait(at);
    v.dropClient(c);
    await assert.rejects(p);
    await wait(20);
    assert.equal(v.streams.size, 0, 'at ' + at); assert.equal(v.byN.size, 0, 'at ' + at); assert.equal(e.open.size, 0, 'at ' + at);
  }
});

test('P01 quit에 정상 종료한 엔진에는 강제 종료를 보내지 않고, 끝나지 않는 엔진만 강제 종료한다', async () => {
  const kills = [];
  const e = realEngine({}, { killFn: (p) => kills.push(p.pid), stopKillMs: 150 });
  assert.equal(await e.warm(), true);
  await until(() => e.phase === 'ready');
  await e.stop('test');
  assert.equal(e.proc, null);
  await wait(400);
  assert.deepEqual(kills, [], '끝난 자식의 옛 PID로 강제 종료를 보내지 않는다');

  const e2 = realEngine({ FAKE_IGNORE_QUIT: '1' }, { killFn: (p) => { kills.push(p.pid); p.kill(); }, stopKillMs: 150 });
  assert.equal(await e2.warm(), true);
  const pid = e2.proc.pid;
  await e2.stop('test');
  assert.deepEqual(kills, [pid], 'quit을 무시하면 강제 종료한다');
});

test('P165 쉬면 내리기: 모델을 불러오는 동안은 내리지 않고, 준비된 뒤 idleUnloadMs가 지나면 내린다', async () => {
  const logs = [];
  const e = realEngine({ FAKE_LOAD_MS: '500' }, { idleUnloadMs: 100, log: (m) => logs.push(m) });
  const v = new VoiceRelay({ engine: e });
  assert.equal((await v.warm()).ok, true);
  await until(() => e.phase === 'ready', 8000);
  const readyAt = Date.now();
  await until(() => e.phase === 'off', 8000);
  assert.ok(Date.now() - readyAt >= 60, '준비된 뒤부터 잰다');
  assert.ok(logs.some((l) => /voice engine stop idle/.test(l)));
  assert.equal(e.spawned.length, 1);
});
