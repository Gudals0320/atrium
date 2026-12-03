// P441 단위 시험: 메시지 전달 개선 D·C.
// D: 화면에서만 읽은 막힘(ask kind screen·unknown_dialog)의 needs_human은 screenAskNoticeSec(기본 30초) 이어질 때만 적고 알린다.
//    OmO를 되살린 직후 시작·고르기 화면이 12~17초 blocked로 읽혀 "사람의 답을 기다린다" 헛 멈춤 알림이 갔다(11-29·12-01 실제 판).
//    hook·기록의 질문(권한 창·질문 창), 화면에서 읽은 권한 창, 신뢰 질문은 지금 그대로 바로 본다(불변식).
import test from 'node:test';
import assert from 'node:assert/strict';
import { newRuntime, applyTermStatus, deriveState } from '../src/state.mjs';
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
