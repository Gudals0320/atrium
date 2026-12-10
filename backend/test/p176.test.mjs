// P176: 음성 입력이 사람 모르게 이어지지 않게. 말 없음 자동 멈춤, 창이 보낸 멈춘 까닭, 끝 줄의 까닭(voice.mjs). 가짜 로컬 엔진으로 시험한다
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { VoiceRelay, voiceEndReason, VOICE_IDLE_MS, VOICE_STOP_REASONS } from '../src/voice.mjs';
import { VoiceEngine } from '../src/voice-engine.mjs';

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


test('말 없음 상한은 30초, 창이 보내는 까닭과 창에 알리는 끝 까닭', () => {
  assert.equal(VOICE_IDLE_MS, 30000);
  assert.deepEqual(VOICE_STOP_REASONS, ['user', 'send', 'hidden', 'unmount']);
  for (const r of ['user', 'send', 'hidden', 'unmount', 'replaced']) assert.equal(voiceEndReason(r), 'done');
  for (const r of ['silence', 'limit', 'error', 'dropped']) assert.equal(voiceEndReason(r), r);
});

test('말 없음: 말이 idleMs 동안 들리지 않으면 저절로 멈추고 silence로 알린다', async () => {
  const e = fakeEngine();
  const logs = [];
  const v = new VoiceRelay({ engine: e, log: (m) => logs.push(m), idleMs: 300 });
  const c = fakeClient();
  const r = await v.start({}, c);
  await until(() => e.phase === 'ready');
  const t0 = Date.now();
  await until(() => endOf(c), 3000);
  assert.ok(Date.now() - t0 >= 250, '상한 전에는 멈추지 않는다');
  assert.deepEqual(endOf(c).d, { id: r.id, reason: 'silence' });
  assert.equal(v.streams.size, 0);
  assert.match(logs.find((l) => / end /.test(l)), /^voice v1 end silence /);
  await stopEngine(e);
});

test('말 없음: 말(엔진의 speech)이 들리는 동안에는 다시 재고, 모델을 불러오는 동안은 재지 않는다', async () => {
  const e = fakeEngine({ FAKE_LOAD_MS: '600' });
  const v = new VoiceRelay({ engine: e, idleMs: 300 });
  const c = fakeClient();
  await v.start({}, c);
  await wait(500);
  assert.equal(endOf(c), undefined, '불러오는 동안은 멈추지 않는다');
  await until(() => e.phase === 'ready');
  const talk = setInterval(() => v.onBinary(c, Buffer.alloc(320)), 100); // 가짜 엔진은 소리마다 speech
  await wait(700);
  clearInterval(talk);
  assert.equal(endOf(c), undefined, '말하는 동안은 멈추지 않는다');
  await until(() => endOf(c), 3000);
  assert.equal(endOf(c).d.reason, 'silence');
  await stopEngine(e);
});

test('창이 보낸 까닭: 창에는 done, 끝 줄에는 그 까닭(hidden·send·user), 모르는 값은 user. unmount는 알리지 않고 버린다', async () => {
  const e = fakeEngine();
  const logs = [];
  const v = new VoiceRelay({ engine: e, log: (m) => logs.push(m), idleMs: 0 });
  for (const [sent, want] of [['hidden', 'hidden'], ['send', 'send'], [undefined, 'user'], ['bogus', 'user']]) {
    const c = fakeClient();
    const r = await v.start({}, c);
    assert.deepEqual(v.stop({ id: r.id, reason: sent }, c), { ok: true });
    await until(() => endOf(c));
    assert.deepEqual(endOf(c).d, { id: r.id, reason: 'done' });
    assert.match(logs.filter((l) => l.startsWith('voice ' + r.id + ' end '))[0], new RegExp('^voice ' + r.id + ' end ' + want + ' '));
  }
  const c = fakeClient();
  const r = await v.start({}, c);
  v.stop({ id: r.id, reason: 'unmount' }, c);
  assert.equal(v.streams.size, 0);
  assert.equal(endOf(c), undefined);
  assert.ok(logs.some((l) => /^voice v1 start /.test(l)));
  await stopEngine(e);
});

test('idleMs 0이면 말 없음으로 멈추지 않는다(10분 상한은 그대로)', async () => {
  const e = fakeEngine();
  const v = new VoiceRelay({ engine: e, idleMs: 0, maxMs: 400 });
  const c = fakeClient();
  await v.start({}, c);
  await until(() => endOf(c), 3000);
  assert.equal(endOf(c).d.reason, 'limit');
  await stopEngine(e);
});
