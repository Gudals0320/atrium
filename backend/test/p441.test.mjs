// P441 단위 시험: 메시지 전달 개선 D·C.
// C: 부모의 atrium prompt를 받는 하위가 지금 그 부모를 --wait로 기다리면 대기열 대신 그 기다림의 답에 싣는다(wait_reply, 한 번만).
//    질문 창 알림에 "이 하위가 너에게 따로 보낸 글·--wait", no_question 오류에 마지막 질문 창이 언제·어떻게 닫혔는지.
//    기다림이 받은 done ok가 merger에게 간 것(merge)은 "보고했고 병합 대기열"로 읽힌다(합친 것이 아니다).
// D: 화면에서만 읽은 막힘(ask kind screen·unknown_dialog)의 needs_human은 screenAskNoticeSec(기본 30초) 이어질 때만 적고 알린다.
//    OmO를 되살린 직후 시작·고르기 화면이 12~17초 blocked로 읽혀 "사람의 답을 기다린다" 헛 멈춤 알림이 갔다(11-29·12-01 실제 판).
//    hook·기록의 질문(권한 창·질문 창), 화면에서 읽은 권한 창, 신뢰 질문은 지금 그대로 바로 본다(불변식).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import { newRuntime, applyTermStatus, deriveState, applyHook } from '../src/state.mjs';
import { Store } from '../src/store.mjs';
import { workspaceOf } from '../src/git.mjs';
import { DeliveryQueue } from '../src/delivery.mjs';
import { Branch } from '../src/branch.mjs';
import { ChildAsks, askNoticeText, PAIR_MS } from '../src/child-asks.mjs';
import { TEXTS as CHILD_TEXTS } from '../src/texts/child.mjs';
import { orchPromptLines } from '../src/orchestration.mjs';
import { UnitStops, screenHoldMsOf, screenOnlyAsk, SCREEN_ASK_HOLD_SEC } from '../src/unit-stops.mjs';
import { SETTINGS } from '../src/settings.mjs';

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

// 가짜 판(UnitStops만): 하위 kid가 lead의 일 u1을 머리로 받아 일하는 중
function rig({ kind = 'omo', hooked = false, holdMs = 80 } = {}) {
  const rt = newRuntime({ kind, hooked }); applyTermStatus(rt, 'working');
  const sent = [], events = [], stops = [];
  const tries = { t1: { id: 't1', sessionId: 'kid', unitId: 'u1', header: true, deliveryId: 'd1', result: null, endedAt: null } };
  const store = { getTry: (id) => tries[id], getUnit: () => ({ id: 'u1', from: 'lead', to: 'kid', status: 'open', spec: 'do it' }), getDelivery: () => ({ status: 'confirmed' }),
    addEvent: (sid, k, data) => events.push({ sid, kind: k, data }), updateTry() {}, openUnitsFromCount: () => 0 };
  const kid = { sessionId: 'kid', name: 'kid', kind, rt };
  const b = { store, sessions: new Map([['kid', kid], ['lead', { sessionId: 'lead', rt: newRuntime({ kind: 'claude' }) }]]), killing: new Set(), log() {},
    queue: { enqueue: (sid, text) => { sent.push({ sid, text }); return { deliveryId: 'x' + sent.length }; } } };
  const units = { prev: new Map([['kid', 'working']]), waiters: new Map(), nameOf: (s) => s, recordStop: (s, tr, why) => stops.push(why) };
  const us = new UnitStops(b, units, { batchMs: 20 }); us.holdMs = holdMs;
  // 판처럼: 터미널 상태가 바뀌면 요약을 다시 짓고 onState(WorkUnits.onSession과 같은 순서: prev를 고친 뒤 부른다)
  const step = (status) => {
    const prev = units.prev.get('kid');
    applyTermStatus(rt, status); const sum = deriveState(rt); units.prev.set('kid', sum.state);
    const why = us.onState(kid, sum, prev, prev !== sum.state ? tries.t1 : null);
    if (why) units.recordStop(kid, tries.t1, why);
    return why;
  };
  // 지어 낸 요약으로 바로 부르기(hook·기록의 질문)
  const direct = (sum) => { units.prev.set('kid', sum.state); const why = us.onState(kid, sum, 'working', tries.t1); if (why) units.recordStop(kid, tries.t1, why); return why; };
  return { rt, us, units, sent, events, stops, step, direct, kid, b, tries };
}

test('P441 D 설정: screenAskNoticeSec 기본 30초, 0이면 바로, 잘못된 값은 기본', () => {
  assert.equal(SCREEN_ASK_HOLD_SEC, 30);
  assert.equal(SETTINGS.screenAskNoticeSec.default, 30);
  assert.equal(SETTINGS.screenAskNoticeSec.min, 0);
  assert.equal(screenHoldMsOf({}), 30000);
  assert.equal(screenHoldMsOf({ screenAskNoticeSec: 0 }), 0);
  assert.equal(screenHoldMsOf({ screenAskNoticeSec: 45 }), 45000);
  assert.equal(screenHoldMsOf({ screenAskNoticeSec: 'x' }), 30000);
  assert.equal(screenHoldMsOf({ screenAskNoticeSec: -1 }), 30000);
  // 판 설정을 읽는다(시험 값을 주지 않으면)
  const r = rig(); r.us.holdMs = null; r.b.features = { settings: { get: () => ({ screenAskNoticeSec: 7 }) } };
  assert.equal(r.us.screenHoldMs(), 7000);
  r.us.stop();
});

test('P441 D 화면 막힘 가르기: screen·unknown_dialog만, 기록·hook·화면 권한 창·신뢰 질문은 아니다', () => {
  assert.equal(screenOnlyAsk('waiting', { kind: 'screen', tail: 'Tip' }), true);
  assert.equal(screenOnlyAsk('waiting', { kind: 'unknown_dialog' }), true);
  assert.equal(screenOnlyAsk('waiting', { kind: 'question', source: 'record', questions: [{ question: 'q' }] }), false);
  assert.equal(screenOnlyAsk('waiting', { kind: 'permission', tool: 'Bash', toolUseId: 'tu1' }), false);
  assert.equal(screenOnlyAsk('waiting', { kind: 'permission', tool: 'Bash', fromScreen: true }), false);
  assert.equal(screenOnlyAsk('trust_wait', null), false);
  // 실제 상태 판정: hook 없는 OmO의 blocked(기록 질문 없음) = screen, hook 있는 Claude의 hook 없는 blocked = unknown_dialog
  const o = newRuntime({ kind: 'omo', hooked: false }); applyTermStatus(o, 'working'); applyTermStatus(o, 'blocked');
  const d = deriveState(o); assert.equal(screenOnlyAsk(d.state, d.ask), true);
  const c = newRuntime({ kind: 'claude', hooked: true }); c.phase = 'running'; c.hooksSinceLaunch = 1; c.term.launchPending = false; applyTermStatus(c, 'working'); applyTermStatus(c, 'blocked');
  const e = deriveState(c); assert.equal(e.ask && e.ask.kind, 'unknown_dialog'); assert.equal(screenOnlyAsk(e.state, e.ask), true);
});

test('P441 D 되살린 OmO의 짧은 화면 막힘(시작·고르기 화면): 멈춤 알림도 stop_reason도 없고 screen_brief 이벤트만', async () => {
  const r = rig({ holdMs: 120 });
  try {
    assert.equal(r.step('blocked'), null, '막힘을 바로 적지 않는다');
    await tick(60);
    assert.equal(r.step('working'), null);
    await tick(200);
    assert.equal(r.sent.length, 0, '헛 멈춤 알림 없음');
    assert.deepEqual(r.stops, [], 'stop_reason을 적지 않는다');
    const q = r.events.filter((e) => e.kind === 'unit_stop_quiet');
    assert.equal(q.length, 1); assert.equal(q[0].data.because, 'screen_brief'); assert.equal(q[0].data.why, 'needs_human'); assert.ok(q[0].data.ms >= 40);
    assert.equal(r.us.screenHolds.size, 0);
  } finally { r.us.stop(); }
});

test('P441 D 이어진 화면 막힘: 지켜본 시간 뒤 stop_reason needs_human과 멈춤 알림 한 번', async () => {
  const r = rig({ holdMs: 80 });
  try {
    assert.equal(r.step('blocked'), null);
    await tick(40);
    assert.equal(r.sent.length, 0); assert.deepEqual(r.stops, []);
    await tick(150);
    assert.deepEqual(r.stops, ['needs_human']);
    assert.equal(r.sent.length, 1, '한 번');
    assert.equal(r.sent[0].sid, 'lead');
    assert.match(r.sent[0].text, /@kid의 일 u1\("do it"\): 사람의 답/);
    await tick(150);
    assert.equal(r.sent.length, 1, '다시 보내지 않는다');
  } finally { r.us.stop(); }
});

test('P441 D hook 있는 Claude의 hook 없는 막힘(unknown_dialog)도 이어질 때만. 지켜보는 중 닫히면 needs_human 없음', async () => {
  const r = rig({ kind: 'claude', hooked: true, holdMs: 80 });
  r.rt.phase = 'running'; r.rt.hooksSinceLaunch = 1; r.rt.term.launchPending = false; // 신뢰 질문 판정(띄운 뒤 hook 없음)이 아니다
  try {
    assert.equal(r.step('blocked'), null);
    r.us.onClosed(r.kid, r.tries.t1, null, 'killed', { byParent: true }); r.b.sessions.delete('kid');
    await tick(200);
    assert.equal(r.sent.length, 0); assert.deepEqual(r.stops, []);
  } finally { r.us.stop(); }
});

test('P441 D 확실한 질문(불변식): hook 권한 창·기록 질문 창·화면 권한 창·신뢰 질문은 지켜보지 않고 바로', () => {
  const cases = [
    { state: 'waiting', ask: { kind: 'permission', tool: 'Bash', toolUseId: 'tu1', summary: 'Bash: ls' } },
    { state: 'waiting', ask: { kind: 'question', tool: 'ask_user_question', toolUseId: 'tq1', source: 'record', questions: [{ question: 'Which?', options: ['A', 'B'] }] } },
    { state: 'waiting', ask: { kind: 'permission', tool: 'Bash', fromScreen: true, summary: 'Bash: rm' } },
    { state: 'trust_wait' },
  ];
  for (const sum of cases) {
    const r = rig({ holdMs: 60000 });
    try {
      assert.equal(r.direct(sum), 'needs_human', JSON.stringify(sum.ask || sum.state));
      assert.deepEqual(r.stops, ['needs_human']);
      assert.equal(r.us.screenHolds.size, 0);
      assert.equal(r.us.batch.pending.get('lead').lines.length, 1, '바로 묶음에 든다');
    } finally { r.us.stop(); }
  }
});

test('P441 D 설정 0이면 화면 막힘도 옛 그대로 바로', () => {
  const r = rig({ holdMs: 0 });
  try {
    assert.equal(r.step('blocked'), 'needs_human');
    assert.deepEqual(r.stops, ['needs_human']);
    r.us.batch.flush('lead');
    assert.equal(r.sent.length, 1);
  } finally { r.us.stop(); }
});

// ---------- C: 가짜 판(진짜 저장소·전달 대기열·Branch, 가짜 에이전트. p181 시험의 틀) ----------
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-p441-'));
async function until(fn, ms = 4000) { const t0 = Date.now(); while (!fn()) { if (Date.now() - t0 > ms) throw new Error('until: 시간 초과'); await tick(10); } }
async function board({ dir = tmp() } = {}) {
  const store = new Store(path.join(dir, 'board.db'));
  const ws = await workspaceOf(dir);
  if (!store.getWorkspace || !store.getWorkspace(ws.key)) try { store.insertWorkspace({ ...ws, createdAt: 1 }); } catch {}
  const cfg = { profile: 'dev', terminalSession: 'atrium-dev-p441test', port: 0, dataDir: dir, sessionsDir: path.join(dir, 'sessions'), inputQuietMs: 3000, submitConfirmMs: 3000, deliveryMaxWaitMs: 60000, submitRetries: 0 };
  const b = {
    cfg, apiToken: 'board-api-token', store, sessions: new Map(), bus: new EventEmitter(), killing: new Set(), sent: [], spawned: [],
    api: { broadcast: () => {} }, log: () => {}, requireTerminal: () => {},
    adapter: { backend: 'hc', connected: true, readScreen: async () => '' },
    hooked: (s) => s.rt.hooked !== false,
    summary: (s) => { const d = deriveState(s.rt); return { state: d.state, ask: d.ask || null, error: d.error || null }; },
    ensureLink(from, to, patch = {}) {
      let l = store.linkByPair(from, to);
      if (!l) { l = { linkId: 'l' + crypto.randomBytes(4).toString('hex'), from, to, role: patch.role ?? null, spawned: !!patch.spawned, observed: !!patch.observed, createdAt: Date.now() }; store.insertLink(l); }
      return store.getLink(l.linkId);
    },
    linkEvent(l, kind, text = null, data = null) { return store.addLinkEvent(l.linkId, kind, text, data); },
    broadcastSession(s) { if (b.sessions.has(s.sessionId)) b.bus.emit('session', s, b.summary(s)); },
    pushTree() { const idx = b.branch.relIndex(); return [...b.sessions.values()].map((s) => ({ sessionId: s.sessionId, parentSessionId: idx.workParentOf(s.sessionId), kind: s.kind || 'claude', state: deriveState(s.rt).state, delivering: b.queue.pending(s.sessionId), loops: 0, bg: null })); },
    closeSession(s, reason) { b.sessions.delete(s.sessionId); store.updateSession(s.sessionId, { closedAt: Date.now() }); b.bus.emit('closed', s, reason); },
  };
  b.queue = new DeliveryQueue({
    store, cfg,
    view: (sid) => { const s = b.sessions.get(sid); if (!s) return { closed: true }; return { state: deriveState(s.rt).state, agentPresent: s.rt.term.present, termConnected: true, lastUserInputAt: 0, closed: false, kind: s.kind, hooked: b.hooked(s) }; },
    send: async (sid, text) => { if (b.stopped) return; b.sent.push({ sid, text }); const s = b.sessions.get(sid); if (s && s.agent) setTimeout(() => s.agent(text), 5); },
  });
  b.queue.start();
  b.branch = new Branch(b, { readyWaitMs: 30, submitWaitMs: 10, noticeBatchMs: 40, verbs: { pollMs: 15, settleMs: 3000, turnGraceMs: 300, answerGraceMs: 200 } });
  b.branch.verbs.waitReplyMs = 150;
  b.queue.on('delivery', (d) => { if (['confirmed', 'unconfirmed', 'failed', 'cancelled'].includes(d.status)) b.branch.onDeliveryEnd(d); });
  // 가짜 에이전트: 글을 받으면 일하고(workMs) 쉰다. onText(text, s)는 일하는 중에 부른다
  const add = (name, { kind = 'claude', hooked = kind === 'claude', workMs = 80, onText = null, ...extra } = {}) => {
    const s = { sessionId: crypto.randomUUID(), name, cwd: dir, paneId: `${name}:p1`, agentName: name, permissionMode: 'manual', kind, origin: 'board', parentSessionId: null, workspaceKey: ws.key, rt: newRuntime({ kind, hooked }), createdAt: Date.now(), ...extra };
    s.rt.term.present = true; s.rt.phase = 'running'; applyTermStatus(s.rt, 'idle');
    store.insertSession({ ...s, settingsPath: '', hookToken: '', runtime: s.rt });
    b.sessions.set(s.sessionId, s);
    s.texts = []; s.workMs = workMs;
    s.agent = (text) => {
      s.texts.push(text);
      if (hooked) { applyHook(s.rt, { hook_event_name: 'UserPromptSubmit', prompt: text }); b.queue.onUserPromptSubmit(s.sessionId, text); applyTermStatus(s.rt, 'working'); }
      else { applyTermStatus(s.rt, 'working'); b.queue.onAgentWorking(s.sessionId); }
      b.broadcastSession(s);
      const h = s.onText || onText;
      (async () => {
        if (h) try { await h(text, s); } catch (e) { s.err = e; }
        await tick(s.workMs);
        if (b.stopped) return;
        if (hooked) applyHook(s.rt, { hook_event_name: 'Stop', last_assistant_message: `답: ${text.slice(-20)}` });
        applyTermStatus(s.rt, 'idle');
        b.broadcastSession(s);
      })();
    };
    b.broadcastSession(s);
    return s;
  };
  return { b, add, stop: async () => { b.stopped = true; b.queue.stop(); b.branch.notices.stop(); b.branch.units.stops.stop(); await tick(300); store.close(); } };
}
const rowOf = (b, id) => b.store.getDelivery(id);

test('P441 C 하위가 --wait로 부모를 기다릴 때 부모의 atrium prompt는 그 기다림의 답으로 한 번만(대기열로 다시 들어가지 않는다)', async () => {
  const { b, add, stop } = await board();
  try {
    const lead = add('lead', { workMs: 60 });
    const w = add('w', { parentSessionId: lead.sessionId, workMs: 60 });
    let waitOut = null, replyOut = null;
    // 부모: 하위의 물음을 받으면 atrium prompt로 답하고 턴을 끝낸다
    lead.onText = async (text) => { if (text.includes('질문')) replyOut = await b.branch.verbs.prompt(lead, { name: 'w', text: '답: A로 간다' }); };
    // 하위: 맡은 일을 받으면 부모에게 --wait로 묻는다
    w.onText = async (text) => { if (text.includes('일을 해라')) waitOut = await b.branch.verbs.prompt(w, { name: 'lead', text: '질문: A와 B 가운데?', wait: true }); };
    await b.branch.verbs.prompt(lead, { name: 'w', text: '일을 해라' });
    await until(() => waitOut && replyOut);
    const t = waitOut.turn;
    assert.ok(t.also && t.also.length === 1, JSON.stringify(t));
    assert.equal(t.also[0].text, '답: A로 간다');
    assert.equal(t.also[0].from, 'lead');
    assert.equal(replyOut.delivery.status, 'confirmed');
    assert.equal(replyOut.delivery.reason, 'wait_reply', '보낸 쪽 응답: 기다림의 답으로 들어감');
    const row = rowOf(b, replyOut.deliveryId);
    assert.equal(row.status, 'confirmed'); assert.equal(row.reason, 'wait_reply');
    await until(() => deriveState(w.rt).state === 'ready');
    await tick(300);
    assert.ok(!w.texts.some((x) => x.includes('답: A로 간다')), '하위 터미널에 다시 들어가지 않는다(한 번만)');
    assert.ok(b.store.db.prepare("SELECT COUNT(*) AS n FROM events WHERE kind = 'wait_reply'").get().n === 1);
  } finally { await stop(); }
});

test('P441 C 부모의 턴이 길게 이어지면 기다림은 글만 들고 status message로 돌아온다', async () => {
  const { b, add, stop } = await board();
  try {
    const lead = add('lead', { workMs: 3000 });
    const w = add('w', { parentSessionId: lead.sessionId, workMs: 60 });
    let waitOut = null;
    lead.onText = async (text) => { if (text.includes('질문')) await b.branch.verbs.prompt(lead, { name: 'w', text: '먼저 B로' }); };
    w.onText = async (text) => { if (text.includes('일을 해라')) waitOut = await b.branch.verbs.prompt(w, { name: 'lead', text: '질문: 어느 쪽?', wait: true }); };
    await b.branch.verbs.prompt(lead, { name: 'w', text: '일을 해라' });
    await until(() => waitOut, 2500);
    assert.equal(waitOut.turn.status, 'message');
    assert.equal(waitOut.turn.also[0].text, '먼저 B로');
    assert.ok(waitOut.turn.ms < 2500, '부모 턴 끝(3초)까지 기다리지 않는다');
  } finally { await stop(); }
});

test('P441 C 불변식: 기다리지 않는 하위, 다른 세션을 기다리는 하위, --steer, 끊긴 기다림은 대기열 길 그대로', async () => {
  const { b, add, stop } = await board();
  try {
    const lead = add('lead', { workMs: 60 });
    const other = add('other', { workMs: 600 });
    const w = add('w', { parentSessionId: lead.sessionId, workMs: 400 });
    // 1) 하위가 일하는 중이지만 아무도 기다리지 않는다 → 대기열
    w.onText = null;
    await b.branch.verbs.prompt(lead, { name: 'w', text: '일을 해라' });
    await until(() => deriveState(w.rt).state === 'working');
    const r1 = await b.branch.verbs.prompt(lead, { name: 'w', text: '덧붙임 1' });
    assert.notEqual(r1.delivery.reason, 'wait_reply');
    await until(() => w.texts.includes('덧붙임 1'));
    assert.equal(rowOf(b, r1.deliveryId).reason === 'wait_reply', false);
    // 2) 하위가 다른 세션(other)을 기다린다 → lead의 글은 대기열
    await until(() => deriveState(w.rt).state === 'ready');
    let waitOther = null;
    w.onText = async (text) => { if (text.includes('둘째')) waitOther = await b.branch.verbs.prompt(w, { name: 'other', text: '물음', wait: true }); };
    await b.branch.verbs.prompt(lead, { name: 'w', text: '둘째 일' });
    await until(() => U(b).waiters.has(`${w.sessionId}>${other.sessionId}`));
    const r2 = await b.branch.verbs.prompt(lead, { name: 'w', text: '덧붙임 2' });
    assert.equal(r2.delivery.status, 'queued');
    await until(() => waitOther);
    assert.ok(!(waitOther.turn.also || []).length, '다른 세션을 기다린 답에 싣지 않는다');
    await until(() => w.texts.includes('덧붙임 2'));
    // 3) --steer는 걸지 않는다
    await until(() => deriveState(w.rt).state === 'ready');
    const res = new EventEmitter(); res.writableFinished = false;
    let waitLead = null;
    w.onText = async (text) => { if (text.includes('셋째')) waitLead = b.branch.verbs.prompt(w, { name: 'lead', text: '셋째 물음', wait: true, timeoutMs: 4000 }, res); };
    lead.workMs = 1500;
    await b.branch.verbs.prompt(lead, { name: 'w', text: '셋째 일' });
    await until(() => U(b).waiters.has(`${w.sessionId}>${lead.sessionId}`));
    const r3 = await b.branch.verbs.prompt(lead, { name: 'w', text: '지금 바꿔', steer: true });
    assert.notEqual(rowOf(b, r3.deliveryId).reason, 'wait_reply');
    // 4) 기다림의 명령이 끊겼다(셸 시간 제한 등) → 건 글은 가져가지 않고 대기열에 남아 나중에 들어간다
    const p4 = b.branch.verbs.prompt(lead, { name: 'w', text: '덧붙임 4' });
    res.emit('close'); // 글이 걸린 바로 뒤, 기다림이 돌아가기(150ms) 전에 끊긴다
    const r4 = await p4;
    await waitLead;
    assert.notEqual(rowOf(b, r4.deliveryId).reason, 'wait_reply');
    await until(() => w.texts.includes('덧붙임 4'), 6000);
  } finally { await stop(); }
});
const U = (b) => b.branch.units;

test('P441 C 기다림이 받은 done ok가 merger에게 간 것(merge)은 unit.merge로 돌아오고 "병합 대기열·아직 합치지 않음"으로 읽힌다', async () => {
  const { b, add, stop } = await board();
  try {
    const lead = add('lead');
    const w = add('w', { parentSessionId: lead.sessionId, workMs: 2000 });
    const r = await b.branch.verbs.prompt(lead, { name: 'w', text: '브랜치 일' });
    await until(() => deriveState(w.rt).state === 'working');
    const waiting = b.branch.verbs.wait(lead, { name: 'w', timeoutMs: 4000 });
    await until(() => U(b).waiters.has(`${lead.sessionId}>${w.sessionId}`));
    const tr = b.store.lastTryOfUnit(r.unit.id);
    for (const x of U(b).waiters.get(`${lead.sessionId}>${w.sessionId}`)) x.got = { result: 'ok', text: '고쳤다', tryId: tr.id, merge: { unit: 'u9merge', merger: 'merger-x' } };
    const out = await waiting;
    assert.equal(out.status, 'done');
    assert.deepEqual(out.unit.merge, { unit: 'u9merge', merger: 'merger-x' });
    const en = CHILD_TEXTS.en.turnMerge({ n: 'w', merge: 'u9merge', merger: 'merger-x' });
    const ko = CHILD_TEXTS.ko.turnMerge({ n: 'w', merge: 'u9merge', merger: 'merger-x' });
    assert.match(en, /queued its branch for merge/); assert.match(en, /not merged yet/); assert.doesNotMatch(en, /\bmerged\b(?! yet)/);
    assert.match(ko, /병합 대기열/); assert.match(ko, /아직 합친 것이 아니다/);
  } finally { await stop(); }
});

// ---------- C: 질문 창 두 길 ----------
function askRig({ now = 1_000_000_000_000 } = {}) {
  const clock = { t: now };
  const T = { sessionId: 'kid', name: 'kid', kind: 'omo', rt: newRuntime({ kind: 'omo', hooked: false }) };
  applyTermStatus(T.rt, 'working');
  const lead = { sessionId: 'lead', name: 'lead', rt: newRuntime({ kind: 'claude' }) };
  const waiters = new Map(); let lastFrom = null;
  const b = { sessions: new Map([['kid', T], ['lead', lead]]), branch: { verbs: { target: () => T }, units: { waiters } }, workParentOf: () => 'lead',
    store: { addEvent() {}, saveRuntime() {}, lastDeliveryFrom: (to, from) => (to === 'lead' && from === 'kid' ? lastFrom : null), openTryOf: () => null }, log() {}, queue: { enqueue: () => ({ deliveryId: 'dx' }) } };
  const ca = new ChildAsks(b, { now: () => clock.t });
  return { ca, b, T, lead, waiters, clock, setLast: (v) => { lastFrom = v; } };
}
const noQ = async (r) => { try { await r.ca.answerVerb(r.lead, { name: 'kid', answers: ['1'] }); } catch (e) { return e; } throw new Error('no_question이 아니다'); };

test('P441 C no_question: 마지막 질문 창이 언제·어떻게 닫혔는지(답함·기한·스스로)와 그 하위가 보낸 글', async () => {
  const r = askRig();
  // 질문 창이 없던 하위: 옛 글 그대로
  let e = await noQ(r);
  assert.equal(e.code, 'no_question'); assert.match(e.message, /질문 창을 기다리지 않는다/); assert.doesNotMatch(e.message, /마지막 질문 창/);
  // 네가 atrium answer로 답해 닫혔다(3분 전)
  r.ca.end(r.T, { key: 'ask:q1', parentId: 'lead', since: r.clock.t - 60000, answeredBy: 'lead' }, 'gone');
  r.clock.t += 3 * 60000;
  e = await noQ(r);
  assert.match(e.message, /마지막 질문 창은 3분 전 네가 atrium answer로 답해 닫혔다/); assert.equal(e.closed.how, 'answered'); assert.equal(e.closed.byYou, true);
  // 기한이 지나 닫혔다
  r.ca.end(r.T, { key: 'ask:q2', parentId: 'lead', since: r.clock.t - 60000, deadline: r.clock.t - 1000 }, 'gone');
  e = await noQ(r);
  assert.match(e.message, /방금 기한이 지나 닫혔다/); assert.equal(e.closed.how, 'deadline');
  // atrium answer 없이 닫혔다(하위가 스스로·사람에게 올라간 뒤 사람이)
  r.ca.end(r.T, { key: 'ask:q3', parentId: 'lead', since: r.clock.t - 60000, escalated: r.clock.t - 5000 }, 'gone');
  r.clock.t += 60000;
  e = await noQ(r);
  assert.match(e.message, /1분 전 atrium answer 없이 닫혔다\(하위가 스스로 닫았거나 사람에게 올라간 뒤/); assert.equal(e.closed.how, 'gone');
  // 그 하위가 2분 전 너에게 글을 보냈다 / 지금 --wait로 기다린다
  r.setLast(r.clock.t - 2 * 60000);
  e = await noQ(r);
  assert.match(e.message, /@kid는 2분 전 너에게 글을 보냈다: 같은 물음이면 그 글에 atrium prompt로 답한다/);
  r.waiters.set('kid>lead', new Set([{ got: null }]));
  e = await noQ(r);
  assert.match(e.message, /지금 atrium prompt --wait로 너를 기다린다: atrium prompt kid "<답>"은 그 기다림의 답으로 들어간다/); assert.equal(e.pair.waiting, true);
  // 네가 이미 답해 닫힌 질문이면 그 글에 다시 답하라고 하지 않는다(같은 답이 두 번 들어가지 않게)
  r.waiters.clear();
  r.ca.end(r.T, { key: 'ask:q4', parentId: 'lead', since: r.clock.t - 60000, answeredBy: 'lead' }, 'gone');
  e = await noQ(r);
  assert.match(e.message, /같은 물음이면 이미 답했다\. 다시 보내지 않는다/); assert.doesNotMatch(e.message, /그 글에 atrium prompt로 답한다/);
  // 오래된 글(PAIR_MS 밖)은 말하지 않는다
  r.waiters.clear(); r.setLast(r.clock.t - PAIR_MS - 1000);
  e = await noQ(r);
  assert.doesNotMatch(e.message, /너에게 글을 보냈다/);
});

test('P441 C 질문 창 알림: 그 하위가 따로 보낸 글·--wait가 있으면 한 길로만 답하라는 한 줄(en·ko), 없으면 옛 글 그대로', () => {
  const ask = { kind: 'question', questions: [{ question: 'Which?', options: ['A', 'B'] }] };
  const plain = askNoticeText({ child: 'kid', ask, lang: 'ko' });
  assert.doesNotMatch(plain, /한 길로만/);
  const ko = askNoticeText({ child: 'kid', ask, lang: 'ko', pair: { waiting: false, min: 4 } });
  assert.match(ko, /@kid는 4분 전 너에게 글도 보냈다\. 같은 물음이면 한 길로만 답한다/);
  const en = askNoticeText({ child: 'kid', ask, lang: 'en', pair: { waiting: true, min: null } });
  assert.match(en, /is also waiting on you now with atrium prompt --wait\. If it asks the same thing, answer one way only/);
  // 한 줄은 답하는 법 앞(질문 본문 뒤)
  assert.ok(ko.indexOf('한 길로만') < ko.indexOf('atrium answer kid <번호>'));
  // pairOf: 최근 글·지금 기다림
  const r = askRig();
  assert.equal(r.ca.pairOf('kid', 'lead'), null);
  r.setLast(r.clock.t - 90000);
  assert.deepEqual(r.ca.pairOf('kid', 'lead'), { waiting: false, min: 2 });
  r.waiters.set('kid>lead', new Set([{}]));
  assert.equal(r.ca.pairOf('kid', 'lead').waiting, true);
});

test('P441 C OmO 하위 안내문: 같은 물음을 질문 창과 atrium prompt 두 길로 보내지 않는다(en·ko)', () => {
  assert.match(orchPromptLines('sub').join(' '), /질문 창과 atrium prompt 두 길로 보내지 않고 한 길로만 묻는다/);
  assert.match(orchPromptLines('sub', 'en').join(' '), /Ask one way only: never send the same question both as a question prompt and with atrium prompt/);
  assert.doesNotMatch(orchPromptLines('free').join(' '), /한 길로만 묻는다/);
});
