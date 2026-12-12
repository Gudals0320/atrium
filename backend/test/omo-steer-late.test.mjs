// omo-steer-late 단위 시험: OmO 긴 턴(생명 주기 running)에 15분(stallNoticeMs) 넘게 묶인 대기열 글을 스티어링으로 한 번 넣는다(사람 결정 2026-12-12).
//   앞 일 omo-queue가 남긴 경우: OmO가 한 턴 안에서 eval로 DAG를 25~53분씩 기다리거나 goal·ulw 이어 가기로 몇 시간 한 턴이면 대기열 글이 턴 끝까지(2~3.5시간) 안 들어갔다.
// 불변식: 15분 전에는 대기열 의미(턴 끝 뒤) 그대로, 사람·에이전트 글만(판 글·--raw는 늘 대기열), 차례(seq)대로 하나씩, 받음은 기록(입력 번호·user 메시지)으로만 확인하고 다시 치지 않는다,
//   질문 중(waiting_human·열린 질문)·사람이 치는 중·입력 칸에 다른 글·뒤 일만 남음(bgOnly)·다른 종류(Codex)는 올리지 않는다, 늦은 글 머리가 붙는다,
//   보낸 쪽 15분 알림은 올린 글에는 없고 못 넣은 글에는 있다.
// 진짜 전달 대기열·deliveryView·omo 기록 읽개·QueueNotice와 지어 만든 JSONL(키 이름만 실제와 같다). hc와 omo 없이 돈다
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DeliveryQueue, LATE_STEER_KINDS } from '../src/delivery.mjs';
import { readOmoRecord, omoRunningOf, promptInRecord, inputAcceptedSince } from '../src/omo-record.mjs';
import { newRuntime, applyTermStatus } from '../src/state.mjs';
import { Backend } from '../src/backend.mjs';
import { QueueNotice, STALL_NOTICE_MS } from '../src/queue-notice.mjs';

const SID = 'omo-sess-late';
const FROM = 'lead-sess';
const iso = (t) => new Date(t).toISOString();
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 5000) { const t0 = Date.now(); while (!fn()) { if (Date.now() - t0 > ms) throw new Error('until: 시간 초과'); await tick(10); } }

// 지어 만든 omo 기록: 머리 줄, 생명 주기(입력 번호), assistant, user
function recordFile() {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-omosl-')), '2026-12-12T00-00-00-000Z_' + SID + '.jsonl');
  let rev = 2;
  const put = (o) => fs.appendFileSync(file, JSON.stringify(o) + '\n');
  put({ type: 'session', version: 3, id: SID, timestamp: iso(Date.now() - 3600000), cwd: 'C:\\x' });
  const life = (state, at = Date.now(), extra = {}) => put({ type: 'custom', customType: 'session-lifecycle', timestamp: iso(at), data: { state, humanInputRevision: rev, sessionId: SID, waitingOn: { children: 0, human: [], childSources: [] }, ...extra } });
  const user = (text, at = Date.now()) => put({ type: 'message', timestamp: iso(at), message: { role: 'user', content: [{ type: 'text', text }], timestamp: at } });
  return {
    file, put, life, user,
    running: (at = Date.now(), ch = 0) => life('running', at, { waitingOn: { children: ch, human: [], childSources: ch ? [{ source: 'omo-dag', activeCount: ch }] : [] } }),
    background: (at = Date.now()) => life('waiting_background', at, { waitingOn: { children: 0, human: [], background: [{ source: 'terminal-monitors', activeCount: 1 }] } }),
    asst: (stopReason, tools = [], at = Date.now()) => put({ type: 'message', timestamp: iso(at), message: { role: 'assistant', stopReason, content: tools.map((name, i) => ({ type: 'toolCall', id: 'c' + at + i, name, arguments: {} })), timestamp: at } }),
    // 일하는 OmO가 스티어링을 받는다: 입력 번호가 오르고(받음), 도는 도구 호출이 끝난 뒤 user 메시지가 된다
    accept: (at = Date.now()) => { rev++; life('running', at); },
    ask: (at = Date.now()) => { put({ type: 'message', timestamp: iso(at), message: { role: 'assistant', stopReason: 'toolUse', content: [{ type: 'toolCall', id: 'q1', name: 'ask_user_question', arguments: { questions: [{ question: '고를까요?', options: ['A', 'B'] }] } }] } }); life('waiting_human', at, { waitingOn: { children: 1, human: [{ requestId: 'q1', kind: 'question', since: iso(at) }], childSources: [{ source: 'omo-dag', activeCount: 1 }] } }); },
  };
}

// 판이 띄운 OmO 세션과 보낸 세션, deliveryView·omoBgOnly만 진짜인 가짜 판
function fakeBoard() {
  const rec = recordFile();
  const rt = newRuntime({ kind: 'omo', hooked: false });
  rt.hooked = false; rt.kind = 'omo'; rt.phase = 'running'; rt.term.present = true;
  const s = { sessionId: SID, name: 'omo-goal', kind: 'omo', paneId: 'main:p1', rt, lastUserInputAt: 0, _omoRec: null };
  const lead = { sessionId: FROM, name: 'lead', kind: 'claude', paneId: 'main:p2', rt: newRuntime({ kind: 'claude' }) };
  const b = {
    sessions: new Map([[SID, s], [FROM, lead]]), adapter: { connected: true }, branch: null, sleeper: null,
    hooked: () => false,
    pollOmoRecord: (x) => { if (x.rt.term.status !== 'working') return false; const was = x._omoRec; x._omoRec = readOmoRecord(rec.file, x._omoRec); return was !== x._omoRec; },
    omoBgOnly: Backend.prototype.omoBgOnly,
  };
  const view = () => Backend.prototype.deliveryView.call(b, SID);
  return { b, s, rt, rec, view };
}

// 진짜 대기열 + 가짜 터미널. typed(일하는 중 넣음)면 OmO는 받아 두었다가(입력 번호) acceptMs 뒤 user 메시지로 낸다. 쉬면 곧 새 턴
function queueOn(f, { box = 'empty', cfg = {} } = {}) {
  const sent = [], evs = [];
  const rows = new Map();
  const store = { activeDeliveries: () => [], insertDelivery(d) { rows.set(d.deliveryId, { ...d }); }, updateDelivery(id, p) { Object.assign(rows.get(id) || {}, p); }, updateDeliveryText(id, t) { Object.assign(rows.get(id) || {}, { text: t }); }, getDelivery(id) { return rows.get(id) || null; } };
  const recordSeen = (sid, text, since) => { const st = readOmoRecord(f.rec.file, null); if (promptInRecord(st, text, since)) return true; return inputAcceptedSince(st, since) ? 'accepted' : false; };
  const q = new DeliveryQueue({
    store, cfg: { inputQuietMs: 3000, submitConfirmMs: 2000, deliveryMaxWaitMs: 3600000, submitRetries: 2, submitEnterMs: 100, submitRetryMs: 150, typeCheckMs: 30, recordCheckMs: 30, heldGraceMs: 200, stallNoticeMs: 400, staleHeaderMs: 300, ...cfg },
    view: () => f.view(),
    send: async (sid, text) => {
      const v = f.view();
      sent.push({ text, working: v.state === 'working' && !v.bgOnly });
      if (v.state === 'working' && !v.bgOnly) { setTimeout(() => f.rec.accept(), 40); setTimeout(() => f.rec.user(text), 250); } // 도는 도구 호출 뒤에 읽는다
      else setTimeout(() => { f.rec.accept(); f.rec.user(text); }, 60);
    },
    inspect: async () => (typeof box === 'function' ? box() : { box, seen: false, noResend: true }), pressEnter: async () => {},
    recordSeen, recordOnly: () => true,
  });
  q.staleFront = (d, waited) => `[Atrium] ${Math.round(waited)}ms 전에 보낸 @lead의 글`; // 늦은 글 머리(queue-notice staleFront 자리)
  for (const k of ['late_steer', 'recover', 'record_lost', 'steer_held', 'steer_blocked']) q.on(k, (e) => evs.push({ k, ...e }));
  return { q, sent, evs };
}
const agent = { origin: { kind: 'agent', session: FROM } };
const human = { origin: { kind: 'human' } };

test('omo-steer-late 순수: 생명 주기 running(질문 없음)만 긴 턴이다', () => {
  const r = recordFile();
  const t0 = Date.now() - 600000;
  r.running(t0, 1); r.asst('toolUse', ['eval'], t0 + 1000);
  let st = readOmoRecord(r.file);
  assert.equal(omoRunningOf(st), true, '한 턴 안의 긴 도구 호출(DAG를 기다리는 eval)');
  assert.equal(omoRunningOf({ ...st, ok: false }), false, '꼴을 모르는 기록');
  assert.equal(omoRunningOf(null), false);
  r.background(t0 + 2000); st = readOmoRecord(r.file, st);
  assert.equal(omoRunningOf(st), false, '턴 끝, 뒤 일만(omo-queue bgOnly 길)');
  r.running(t0 + 3000); r.ask(t0 + 4000); st = readOmoRecord(r.file, st);
  assert.equal(omoRunningOf(st), false, '질문 중(waiting_human)');
  r.life('paused', t0 + 5000); st = readOmoRecord(r.file, st);
  assert.equal(omoRunningOf(st), false, '사람이 끊어 멈춤');
  assert.deepEqual([...LATE_STEER_KINDS], ['omo']);
  assert.equal(STALL_NOTICE_MS, 15 * 60000, '늦은 글 기준은 15분 알림과 같은 값');
});

test('omo-steer-late 재현: 긴 턴 OmO에 묶인 에이전트·사람 글은 15분(설정)에 차례대로 한 번 스티어링으로, 판 글은 턴 끝까지, 늦은 글 머리, 다시 치지 않음', async () => {
  const f = fakeBoard();
  applyTermStatus(f.rt, 'working', Date.now() - 3 * 3600000);
  f.rec.running(Date.now() - 3 * 3600000 + 100, 1); f.rec.asst('toolUse', ['eval'], Date.now() - 1500000); // eval이 DAG를 25분째 기다린다
  assert.equal(f.view().omoRunning, true);
  const { q, sent, evs } = queueOn(f);
  q.start();
  try {
    const d1 = q.enqueue(SID, 'head 결정: A로 간다', agent);
    const d2 = q.enqueue(SID, '사람: 진행 상황 알려 줘', human);
    const d3 = q.enqueue(SID, '[Atrium] 판 알림', {});
    await tick(250);
    assert.equal(sent.length, 0, '15분 전에는 대기열(턴 끝 뒤) 그대로');
    assert.equal(d1.reason, 'working'); assert.ok(!d1.typeNow);
    await until(() => d1.status === 'confirmed');
    assert.equal(sent.length >= 1, true);
    assert.equal(sent[0].working, true, '도는 턴에 넣었다(스티어링)');
    assert.equal(d1.typed, true); assert.ok(d1.lateSteer);
    assert.match(sent[0].text, /^\[Atrium\] \d+ms 전에 보낸 @lead의 글\nhead 결정: A로 간다$/, '늦은 글 머리가 붙는다');
    await until(() => d2.status === 'confirmed');
    assert.equal(sent[1].working, true); assert.equal(sent[1].text, '사람: 진행 상황 알려 줘', '사람 글에는 머리를 붙이지 않는다');
    assert.ok(d2.lateSteer);
    assert.ok(d2.sentAt >= d1.sentAt, '차례대로');
    await tick(500);
    assert.equal(sent.length, 2, '판 글은 늘 대기열');
    assert.equal(d3.status, 'queued'); assert.equal(d3.reason, 'working'); assert.ok(!d3.lateSteer);
    await until(() => q.held.size === 0, 3000); // 기록에 user 메시지가 생겨 지켜보기가 끝난다
    // 턴이 끝나면 판 글이 보통 보내기로
    f.rec.life('done'); applyTermStatus(f.rt, 'idle');
    await until(() => d3.status === 'confirmed');
    assert.equal(sent.length, 3); assert.equal(sent[2].working, false);
    const st = readOmoRecord(f.rec.file, null);
    for (const t of ['head 결정: A로 간다', '사람: 진행 상황 알려 줘']) assert.equal(st.users.filter((u) => u.text.includes(t)).length, 1, '한 번만 들어갔다: ' + t);
    assert.equal(evs.filter((e) => e.k === 'late_steer').length, 2);
    assert.equal(evs.filter((e) => ['recover', 'record_lost', 'steer_held'].includes(e.k)).length, 0, '다시 치거나 잃지 않는다');
  } finally { q.stop(); }
});

test('omo-steer-late 불변식: 질문 중·사람이 치는 중·입력 칸에 다른 글·뒤 일만·--raw·Codex는 올리지 않거나 넣지 않는다', async () => {
  // 질문 중(waiting_human): 15분이 지나도 넣지 않는다
  {
    const f = fakeBoard();
    applyTermStatus(f.rt, 'working', Date.now() - 3600000);
    f.rec.running(Date.now() - 3600000); f.rec.ask();
    const { q, sent } = queueOn(f);
    q.start();
    try {
      const d = q.enqueue(SID, '질문 중 글', agent);
      await tick(800);
      assert.equal(sent.length, 0); assert.ok(!d.lateSteer, '질문 중에는 올리지 않는다');
      assert.equal(f.view().omoRunning, undefined);
    } finally { q.stop(); }
  }
  // 사람이 그 터미널에 치는 중: 올려도 넣지 않는다(user_typing). 입력 칸에 다른 글: 넣지 않는다(draft_in_box)
  for (const [why, setup, box] of [['user_typing', (f) => { f.s.lastUserInputAt = Date.now() + 60000; }, 'empty'], ['draft_in_box', () => {}, 'other']]) {
    const f = fakeBoard();
    applyTermStatus(f.rt, 'working', Date.now() - 3600000);
    f.rec.running(Date.now() - 3600000);
    setup(f);
    const { q, sent, evs } = queueOn(f, { box });
    q.start();
    try {
      const d = q.enqueue(SID, '못 넣을 글', agent);
      await until(() => evs.some((e) => e.k === 'steer_blocked'), 3000);
      await tick(200);
      assert.equal(sent.length, 0, why); assert.equal(d.status, 'queued');
      assert.equal(d.steerWhy, why);
      assert.equal(q.lateSteerPending(d), false, '못 넣으면 보낸 쪽 알림은 그대로 간다');
    } finally { q.stop(); }
  }
  // 뒤 일만 남음(omo-queue bgOnly): 스티어링이 아니라 보통 보내기
  {
    const f = fakeBoard();
    applyTermStatus(f.rt, 'working', Date.now() - 3600000);
    f.rec.background();
    const { q, sent } = queueOn(f);
    q.start();
    try {
      const d = q.enqueue(SID, '뒤 일만', agent);
      await until(() => d.status === 'confirmed');
      assert.equal(sent[0].working, false); assert.ok(!d.lateSteer); assert.equal(d.typed, false);
    } finally { q.stop(); }
  }
  // --raw 글과 Codex는 올리지 않는다
  {
    const f = fakeBoard();
    applyTermStatus(f.rt, 'working', Date.now() - 3600000);
    f.rec.running(Date.now() - 3600000);
    const { q, sent } = queueOn(f);
    q.start();
    try {
      const d = q.enqueue(SID, '/goal 계속', { ...agent, raw: true });
      await tick(800);
      assert.equal(sent.length, 0); assert.ok(!d.lateSteer, '--raw');
      d.status = 'cancelled'; q.items.delete(d.deliveryId);
      f.s.kind = 'codex'; f.rt.kind = 'codex';
      const d2 = q.enqueue(SID, '코덱스 글', agent);
      await tick(800);
      assert.equal(sent.length, 0); assert.ok(!d2.lateSteer, 'Codex 등 다른 종류는 바꾸지 않는다');
    } finally { q.stop(); }
  }
});

test('omo-steer-late 보낸 쪽 알림: 스티어링으로 올릴(올린) 글은 15분 알림에서 빼고, 질문 중에 묶인 글은 알린다', async () => {
  const f = fakeBoard();
  applyTermStatus(f.rt, 'working', Date.now() - 3600000);
  f.rec.running(Date.now() - 3600000); f.rec.asst('toolUse', ['eval']);
  const { q } = queueOn(f, { cfg: { typeCheckMs: 60000 } }); // 화면 보기를 미뤄 올린 뒤 들어가기 전을 본다
  const qb = { sessions: f.b.sessions, cfg: { stallNoticeMs: 400 }, store: { getSession: () => null, addEvent() {} }, branch: null, log: () => {} };
  const qn = new QueueNotice(qb).wire(q, { start: false });
  const d1 = q.enqueue(SID, '첫 글', agent);
  const d2 = q.enqueue(SID, '둘째 글', agent);
  d1.createdAt -= 1000; d2.createdAt -= 1000; d1.seq = d1.createdAt; d2.seq = d2.createdAt;
  d1.reason = 'working';
  assert.deepEqual(qn.stalls().map((x) => x.d.deliveryId), [], '곧 스티어링으로 들어갈 글(뒤 글도)은 알리지 않는다');
  q.pump();
  assert.ok(d1.lateSteer && d1.typeNow, '맨 앞 글을 올렸다');
  assert.ok(!d2.lateSteer, '뒤 글은 차례를 기다린다');
  assert.deepEqual(qn.stalls().map((x) => x.d.deliveryId), []);
  // 질문이 열리면 스티어링을 못 넣는다: 알린다
  f.rec.ask();
  d1.steerWhy = 'waiting';
  const ids = qn.stalls().map((x) => x.d.deliveryId);
  assert.ok(ids.includes(d1.deliveryId) && ids.includes(d2.deliveryId), '못 넣는 글은 알린다');
  q.stop();
});
