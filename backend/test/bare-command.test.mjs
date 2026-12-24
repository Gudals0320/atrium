// 사람이 보낸 슬래시·셸 명령은 글 그대로(send-when 1). 하네스는 "/명령"과 "!명령"이 입력 맨 앞일 때만 명령으로 받는다. 판이 모아 둔 답·알림을 앞이나 뒤에 붙이면
// 보통 글이 되어 모델에게 간다(사람 보고 2026-12-24: 휴대폰의 /autocompact 400k). 불변식:
// - 사람 글이 명령이면 앞(모은 답·레인 알림·판 명령 알림·문서 시작 알림)에도 뒤(문서 점검·지휘 한 줄)에도 아무것도 붙지 않는다. 스티어링·판 다시 켬도 같다
// - 붙었을 것은 남아 다음 보통 글에 실리거나, 쉬는 세션이면 명령이 끝난 뒤 답끼리 저절로 간다("다음 메시지와"를 고른 답은 기다린다)
// - --raw 글(에이전트·예약)에는 뒤에도 붙지 않는다
// - 보통 글에 붙는 모양은 그대로다
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { Store } from '../src/store.mjs';
import { DeliveryQueue } from '../src/delivery.mjs';
import { Decisions } from '../src/decisions.mjs';
import { DocWatch } from '../src/doc-watch.mjs';
import { Lander } from '../src/land.mjs';
import { Backend } from '../src/backend.mjs';
import { newRuntime, applyTermStatus } from '../src/state.mjs';

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 3000) { const t0 = Date.now(); while (!fn()) { if (Date.now() - t0 > ms) throw new Error('until: 시간 초과'); await tick(10); } }
const tmpDb = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-barecmd-')), 'board.db');
const SID = 'S1';

// 진짜 저장소·대기열·결정 카드·문서 점검. 화면(inspect)은 늘 빈 입력 칸이라 명령은 화면으로 확인된다
function rig({ file = tmpDb(), kind = 'claude' } = {}) {
  const store = new Store(file);
  const sent = [];
  const st = { state: 'ready' };
  const cfg = { inputQuietMs: 0, submitConfirmMs: 60000, deliveryMaxWaitMs: 60000, submitRetries: 0, slashLookMs: 20, slashEveryMs: 20, typeCheckMs: 0 };
  const q = new DeliveryQueue({
    store, cfg, inspect: async () => ({ box: 'empty', seen: false }),
    view: () => ({ state: st.state, agentPresent: true, termConnected: true, lastUserInputAt: 0, closed: false, kind, hooked: kind === 'claude' }),
    send: async (sid, text) => { sent.push(text); },
  });
  const s = { sessionId: SID, name: 'w1', kind, cwd: 'C:/x', rt: newRuntime({ kind, hooked: kind === 'claude' }) };
  s.rt.term.present = true; s.rt.phase = 'running'; applyTermStatus(s.rt, 'idle');
  const b = { store, sessions: new Map([[SID, s]]), bus: new EventEmitter(), api: { broadcast: () => {} }, log: () => {}, hooked: () => kind === 'claude', touch: () => {}, queue: q };
  const D = new Decisions(b, null, { groupMs: 30, listMs: 30 });
  D.autoSetting = () => false;
  D.groupMs = 30; D.listMs = 30;
  b.decisions = D;
  const lanes = { lines: ['LANE'] };
  b.planNotes = { take: () => { const t = lanes.lines.splice(0).join('\n'); return t ? { text: t, lanes: 1, pend: new Map() } : null; }, keepRide: () => {}, attach: () => lanes.lines.splice(0).join('\n') || null };
  const verbs = ['VERBS'];
  b.briefNotices = { attach: () => verbs.shift() || null };
  const docs = new DocWatch(b, null, {});
  docs.pending.set(SID, 'DOC-WARN');
  b.docs = docs;
  q.beforeDeliver = (d) => docs.beforeDeliver(d);
  q.start();
  const pump = setInterval(() => q.pump(), 10);
  const close = async () => { clearInterval(pump); await tick(10); try { D.stop(); } catch {} q.stop(); store.close(); };
  return { store, q, D, b, s, sent, st, file, docs, lanes, verbs, close, human: (text, o = {}) => Backend.prototype.send.call(b, { target: 'w1', text, ...o }) };
}
function heldAnswer(store, timing = 'next') {
  const d = store.addDecision({ sessionId: SID, question: 'Ship it?', createdAt: Date.now(), timing });
  store.endDecision(d.id, { state: 'answered', answer: 'yes', via: 'card' });
  store.setHeld(d.id, true);
  return d.id;
}

for (const cmd of ['/autocompact 400k', '!git status']) {
  test(`사람이 보낸 ${cmd}: 앞뒤에 아무것도 붙지 않고, 붙었을 것은 다음 보통 글에 실린다`, async () => {
    const x = rig();
    try {
      heldAnswer(x.store, 'hold');
      await x.human(cmd);
      await until(() => x.sent.length === 1);
      assert.equal(x.sent[0], cmd, '글 그대로');
      assert.equal(x.store.heldAnswers(SID).length, 1, '답은 붙잡힌 채');
      assert.deepEqual([x.lanes.lines.length, x.verbs.length, x.docs.pending.size], [1, 1, 1], '알림도 남는다');
      await until(() => x.q.pending(SID) === 0);
      await tick(80);
      assert.equal(x.sent.length, 1, '"다음 메시지와"를 고른 답은 저절로 가지 않는다');
      await x.human('이어서 해');
      await until(() => x.sent.length === 2);
      assert.match(x.sent[1], /^VERBS\n\nLANE\n\n[^\n]*Ship it\? → yes\n\n이어서 해\n\n/, '보통 글에 붙는 모양은 그대로');
      assert.match(x.sent[1], /\n\n(?:[^\n]+\n)*DOC-WARN$/);
      assert.equal(x.store.heldAnswers(SID).length, 0);
    } finally { await x.close(); }
  });
}

test('쉬는 세션에 명령을 보내면 모은 답은 묶이지 않고 명령이 끝난 뒤 따로 간다', async () => {
  const x = rig();
  try {
    heldAnswer(x.store, 'now');
    await x.human('/autocompact 400k');
    await until(() => x.sent.length === 2);
    assert.equal(x.sent[0], '/autocompact 400k');
    assert.match(x.sent[1], /Ship it\? → yes/);
    assert.equal(x.store.heldAnswers(SID).length, 0);
  } finally { await x.close(); }
});

for (const cmd of ['/compact', '!git status']) {
  test(`기다리는 착지 알림(landNotes)은 사람이 보낸 ${cmd}에 붙지 않고 다음 보통 글에 한 번 실린다`, async () => {
    const x = rig();
    try {
      x.b.lander = new Lander(x.b, null);
      x.store.setMeta('landNotes', { [SID]: ['LAND-NOTE'] });
      await x.human(cmd);
      await until(() => x.sent.length === 1 && x.q.pending(SID) === 0);
      assert.equal(x.sent[0], cmd, '글 그대로');
      assert.deepEqual(x.store.getMeta('landNotes'), { [SID]: ['LAND-NOTE'] }, '알림은 꺼내지 않고 남는다');
      await x.human('이어서 해');
      await until(() => x.sent.length === 2);
      assert.match(x.sent[1], /^VERBS\nLAND-NOTE\n\n(?:[^\n]+\n\n)*이어서 해/, '보통 글 앞에 실린다');
      assert.deepEqual(x.store.getMeta('landNotes'), {}, '한 번만');
    } finally { await x.close(); }
  });
}

test('스티어링으로 보낸 명령에도 붙지 않는다(일하는 중 바로 넣기)', async () => {
  const x = rig();
  try {
    x.st.state = 'working'; applyTermStatus(x.s.rt, 'working');
    heldAnswer(x.store);
    await x.human('/btw 지금 어디까지 했어', { steer: true });
    await until(() => x.sent.length === 1);
    assert.equal(x.sent[0], '/btw 지금 어디까지 했어');
    assert.equal(x.store.heldAnswers(SID).length, 1);
    assert.equal(x.verbs.length, 1);
  } finally { await x.close(); }
});

test('판을 다시 켠 뒤 보내는 사람의 명령에도 붙지 않는다', async () => {
  const file = tmpDb();
  const a = rig({ file });
  a.st.state = 'waiting';
  heldAnswer(a.store, 'hold');
  await a.human('/compact');
  await tick(30);
  assert.equal(a.sent.length, 0);
  await a.close();
  const x = rig({ file });
  try {
    await until(() => x.sent.length === 1);
    assert.equal(x.sent[0], '/compact');
    assert.equal(x.store.heldAnswers(SID).length, 1);
  } finally { await x.close(); }
});

test('--raw 글(에이전트·예약)에는 문서 점검 줄도 뒤에 붙지 않는다', async () => {
  const x = rig();
  try {
    x.q.enqueue(SID, '/handoff', { raw: true, origin: { kind: 'agent', session: 'S2' } });
    await until(() => x.sent.length === 1);
    assert.equal(x.sent[0], '/handoff');
    assert.equal(x.docs.pending.size, 1);
  } finally { await x.close(); }
});

test('대기 중인 명령을 보통 글로 고치면 다시 붙는다(보낼 때의 글로 본다)', async () => {
  const x = rig();
  try {
    x.st.state = 'waiting';
    const r = await x.human('/compact');
    x.q.update(r.deliveries[0].deliveryId, '정리해 줘');
    x.st.state = 'ready';
    await until(() => x.sent.length === 1);
    assert.match(x.sent[0], /^VERBS\nLANE\n\n정리해 줘\n\n/);
  } finally { await x.close(); }
});

test('다른 하네스(Codex·OmO)의 명령도 같다', async () => {
  for (const kind of ['codex', 'omo']) {
    const x = rig({ kind });
    try {
      heldAnswer(x.store, 'hold');
      await x.human('/compact');
      await until(() => x.sent.length === 1);
      assert.equal(x.sent[0], '/compact', kind);
    } finally { await x.close(); }
  }
});

test('사람 글이라도 경로·여러 줄은 명령이 아니다(지금처럼 붙는다). 에이전트의 "/" 글(--raw 없음)도 그대로 붙는다', async () => {
  const x = rig();
  try {
    await x.human('/c/Users 폴더를 봐');
    await until(() => x.sent.length === 1);
    assert.match(x.sent[0], /^VERBS\n\nLANE\n\n\/c\/Users 폴더를 봐/);
  } finally { await x.close(); }
  const y = rig();
  try {
    y.q.enqueue(SID, '/compact', { origin: { kind: 'agent', session: 'S2' } });
    await until(() => y.sent.length === 1);
    assert.match(y.sent[0], /^VERBS\nLANE\n\n\/compact/);
  } finally { await y.close(); }
});
