// 스스로 이어 갈 세션(session-hold.mjs) 시험: 까닭마다, 차례, 30분·60분, 한도가 풀리는 때, 까닭이 끝나면 저절로 작업 완료, 대기열 → 다음 턴 → 끝이 표시 하나
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Store } from '../src/store.mjs';
import { newRuntime, applyHook, applyTermStatus, deriveState } from '../src/state.mjs';
import { Backend } from '../src/backend.mjs';
import { rowOf } from '../src/phone.mjs';
import { endFace, dealt } from '../src/session-done.mjs';
import { holdOf, limitStay, limitResetOf, SHELL_HOLD_MS, WAKE_HOLD_MS, LIMIT_LATE_MS } from '../src/session-hold.mjs';

const MIN = 60000, tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-hold-'));
// 진짜 Backend의 요약·알림·hook과 판 기록. 대기열·잠재우기·예약은 값만 돌려준다
function board() {
  const b = new Backend({ quietMs: 600000, port: 0, logDir: tmp(), claudeProjects: tmp() });
  b.store = new Store(path.join(tmp(), 'board.db')); b.sessions = new Map(); b.casts = [];
  b.api = { broadcast: (ev, d) => { if (ev === 'session.updated') b.casts.push(d); } };
  b.log = () => {}; b.probeGit = () => {}; b.ended = false; b.peers = null; b.adapter = { connected: true, readScreen: async () => '' };
  const q = {}, stuck = new Set(), bg = {}, inner = new Set(), rows = []; let match = true;
  b.queue = { pending: (id) => q[id] || 0, stuckOf: (id) => (stuck.has(id) ? { reason: 'x' } : null), pump() {}, poke() {}, onUserPromptSubmit: (id) => { if (match) q[id] = Math.max(0, (q[id] || 0) - 1); return match; } };
  b.sleeper = { wakes: new Map(), going: new Set(), innerBusy: (s) => inner.has(s.sessionId), bgView: (s) => bg[s.sessionId] || null, workParentFn: () => (id) => (b.sessions.get(id) || {}).parentSessionId || null, schedOn: () => false, summaryExtra: () => ({}) };
  b.decisions = { onHuman() {} }; b.features = { schedules: { engine: { activeFor: (id) => rows.filter((r) => r.target === id) } }, summaryExtra: () => ({}) };
  const add = (name, x = {}) => {
    const kind = x.kind || 'claude', rt = newRuntime({ kind, hooked: kind === 'claude', now: 1 }); rt.term.present = true; applyTermStatus(rt, 'idle', 2);
    const s = { sessionId: name, name, cwd: 'C:/t/a', paneId: name + ':p1', kind, origin: 'board', agentName: name, workspaceKey: null, rt, createdAt: 1, permissionMode: 'manual', hookToken: 'tok', channel: false, lastState: null, ...x };
    b.sessions.set(name, s); b.store.insertSession({ ...s, runtime: rt }); return s;
  };
  return { b, q, stuck, bg, inner, rows, add };
}
const start = (s, at) => { applyHook(s.rt, { hook_event_name: 'UserPromptSubmit', prompt: '일' }, at); applyTermStatus(s.rt, 'working', at + 1); };
const stop = (s, at, x = {}) => { applyHook(s.rt, { hook_event_name: 'Stop', last_assistant_message: '끝', ...x }, at); applyTermStatus(s.rt, 'idle', at + 1); };
const ended = (t, name = 'lead', x = {}, at = Date.now()) => { const s = t.add(name, { channel: true, ...x }); start(s, at - 1000); stop(s, at); return s; };
const face = (t, s, now) => { const { failedAt, ...f } = endFace(t.b, s, now); assert.ok([f.hold, f.doneAt, failedAt].filter(Boolean).length <= 1, '함께 실리지 않는다'); return f; };

test('a. 그 세션에 갈 글이 있으면 작업 중. 터미널이 오래 받지 않는 글은 아니다. 모으는 중인 판 알림과 붙잡아 둔 답도', () => {
  const t = board(), s = ended(t), end = s.rt.turn.endedAt;
  assert.deepEqual(face(t, s), { hold: null, doneAt: end });
  t.q.lead = 1; assert.deepEqual(face(t, s), { hold: { k: 'work', why: 'queue' }, doneAt: null });
  t.stuck.add('lead'); assert.equal(face(t, s).doneAt, end); t.stuck.clear(); t.q.lead = 0;
  t.b.branch = { notices: { pending: new Map([['lead', {}]]) } }; assert.equal(face(t, s).hold.why, 'queue'); t.b.branch = null;
  t.b.decisions.canGo = () => true; assert.equal(face(t, s).hold.why, 'queue'); t.b.decisions.canGo = () => false; assert.equal(face(t, s).doneAt, end);
  t.b.decisions.canGo = () => true; s.rt.sleep = { at: end }; assert.equal(face(t, s).doneAt, end, '잠든 세션의 묵은 답'); t.b.decisions.soon = new Map([['lead', 1]]); assert.equal(face(t, s).hold.why, 'queue', '보낼 때가 걸렸다'); t.b.decisions.soon = null; t.b.decisions.canGo = () => false; s.rt.sleep = null;
  t.b.sleeper.wakes.set('lead', {}); assert.equal(face(t, s).hold.why, 'waking');
  t.b.store.close();
});

test('b. 뒤 하위 에이전트와 안 일은 끝날 때까지, 뒤 셸과 감시는 턴이 끝난 뒤 30분까지', () => {
  const t = board(), s = ended(t), end = s.rt.turn.endedAt;
  t.bg.lead = { n: 1, kinds: ['agent'] }; assert.deepEqual(face(t, s, end + 5 * SHELL_HOLD_MS).hold, { k: 'work', why: 'agent' });
  for (const kinds of [['shell'], ['monitor'], ['shell', 'monitor']]) { t.bg.lead = { n: 1, kinds }; assert.deepEqual(face(t, s, end + SHELL_HOLD_MS - 1).hold, { k: 'work', why: 'shell' }); assert.equal(face(t, s, end + SHELL_HOLD_MS).doneAt, end, '켜 둔 개발 서버'); }
  t.bg.lead = { n: 2, kinds: ['shell', 'agent'] }; assert.equal(face(t, s, end + SHELL_HOLD_MS).hold.why, 'agent');
  // 뒤 일이 도는 동안 터미널은 working에 머문다. 뒤 일이 보이지 않는 working은 스스로 연 턴일 수 있다
  t.bg.lead = { n: 1, kinds: ['shell'] }; applyTermStatus(s.rt, 'working', end + 2); assert.equal(deriveState(s.rt).state, 'working'); assert.equal(face(t, s, end + MIN).hold.why, 'shell'); assert.equal(face(t, s, end + SHELL_HOLD_MS).doneAt, end);
  delete t.bg.lead; assert.deepEqual(face(t, s, end + SHELL_HOLD_MS), { hold: null, doneAt: null }); applyTermStatus(s.rt, 'idle', end + 3);
  t.inner.add('lead'); assert.equal(face(t, s).hold.why, 'agent');
  t.b.store.close();
});

test('c. 자손이 돌거나 자손에게 남은 일이 있으면 하위 작업 중. 쉬거나 묻는 하위는 아니다', () => {
  const t = board(), s = ended(t), end = s.rt.turn.endedAt, mid = t.add('mid', { parentSessionId: 'lead' }), deep = t.add('deep', { parentSessionId: 'mid' }); t.add('other');
  assert.equal(face(t, s).doneAt, end, '하위가 쉬기만 한다');
  start(deep, end); assert.deepEqual(face(t, s).hold, { k: 'crew', n: 1 }, '몇 단계 아래든');
  t.q.mid = 1; assert.deepEqual(face(t, s).hold, { k: 'crew', n: 2 }, '대기열'); stop(deep, end + 5); t.q.mid = 0; assert.equal(face(t, s).doneAt, end);
  const now = Date.now(); start(deep, now - 10); stop(deep, now); t.bg.deep = { n: 1, kinds: ['shell'] }; assert.equal(face(t, s, now + 1).hold.k, 'crew'); assert.equal(face(t, s, now + SHELL_HOLD_MS).doneAt, end, '하위의 셸도 30분'); delete t.bg.deep;
  applyHook(mid.rt, { hook_event_name: 'PermissionRequest', tool_name: 'Bash', tool_input: {}, tool_use_id: 'x' }, now); assert.equal(deriveState(mid.rt).state, 'waiting'); assert.equal(face(t, s).doneAt, end);
  t.q.other = 1; assert.equal(face(t, s).doneAt, end, '남의 세션');
  start(deep, now); t.q.lead = 1; assert.equal(face(t, s).hold.k, 'work', '제 일이 먼저');
  t.b.store.close();
});

test('d. 60분 안의 예약이면 예약 대기 중: 세션 안 깨우기, 판 예약. 더 먼 것과 승인을 기다리는 것은 아니다', () => {
  const t = board(), s = ended(t), end = s.rt.turn.endedAt, now = end + 1000;
  const wake = (at) => applyHook(s.rt, { hook_event_name: 'PostToolUse', tool_name: 'ScheduleWakeup', tool_input: { prompt: 'x' }, tool_response: { scheduledFor: at } }, now);
  wake(now + WAKE_HOLD_MS); assert.deepEqual(face(t, s, now), { hold: { k: 'sched', until: now + WAKE_HOLD_MS }, doneAt: null });
  wake(now + WAKE_HOLD_MS + MIN); assert.equal(face(t, s, now).doneAt, end); assert.equal(face(t, s, now + 2 * MIN).hold.k, 'sched', '60분 안으로 들어오면'); s.rt.sched = null;
  t.rows.push({ target: 'lead', dueAt: now + 90 * MIN, spec: {} }); assert.equal(face(t, s, now).doneAt, end);
  t.rows.push({ target: 'lead', dueAt: now + 20 * MIN, spec: {} }); assert.equal(face(t, s, now).hold.until, now + 20 * MIN);
  s.rt.sleep = { at: now }; applyTermStatus(s.rt, 'idle', now); assert.equal(face(t, s, now).hold.k, 'sched', '잠든 세션도 판이 깨운다'); s.rt.sleep = null;
  t.rows.length = 0; const watch = { target: 'lead', dueAt: now + MIN, spec: { when: { cmd: 'x' } } }; t.rows.push(watch);
  assert.deepEqual(face(t, s, now).hold, { k: 'sched', until: null }, '--when은 언제 맞을지 모른다'); assert.equal(face(t, s, end + WAKE_HOLD_MS).doneAt, end, '턴이 끝난 뒤 60분까지');
  watch.spec.when.ask = true; assert.equal(face(t, s, now).doneAt, end); assert.equal(holdOf(t.b, t.add('none', { channel: true }), now), null);
  t.b.store.close();
});

test('e. 구독 한도로 끝난 턴은 풀리는 때까지 한도 대기 중, 그 뒤에도 그대로면 오류. 때를 모르거나 스스로 이어 가지 않으면 처음부터 오류', () => {
  const t = board(), at = Date.UTC(2026, 10, 25, 19, 51), text = "You've hit your weekly limit · resets 6am (Asia/Seoul)", reset = Date.UTC(2026, 10, 25, 21, 0);
  const hit = (s, x = {}) => { start(s, at - 1000); applyHook(s.rt, { hook_event_name: 'StopFailure', error: 'rate_limit', error_details: '429', ...x }, at); applyTermStatus(s.rt, 'idle', at + 1); return s; };
  const s = hit(t.add('lead', { channel: true }), { last_assistant_message: text });
  assert.deepEqual(face(t, s, at + 5), { hold: { k: 'limit', until: reset }, doneAt: null }); assert.equal(face(t, s, reset + LIMIT_LATE_MS - 1).hold.k, 'limit'); assert.deepEqual(face(t, s, reset + LIMIT_LATE_MS), { hold: null, doneAt: null });
  assert.equal(t.b.summary(s).state, 'error');
  // 저절로 잠재우지 않는 동안: 풀리기 6시간 전부터 풀린 뒤 3분까지, ★이고 스스로 이어 갈 때만
  assert.deepEqual([reset - 6 * 60 * MIN - 1, reset - 6 * 60 * MIN, reset + LIMIT_LATE_MS - 1, reset + LIMIT_LATE_MS].map((now) => limitStay(t.b, s, now)), [false, true, true, false]);
  s.channel = false; assert.equal(limitStay(t.b, s, at + 5), false); s.channel = true; s.rt.lastError.autoOff = true; assert.equal(limitStay(t.b, s, at + 5), false); s.rt.lastError.autoOff = false;
  applyHook(s.rt, { hook_event_name: 'Notification', notification_type: 'quota_auto_resume_disabled' }, at + 9); assert.equal(face(t, s, at + 10).hold, null, '기다리기를 껐다');
  s.rt.lastError.autoOff = false; applyHook(s.rt, { hook_event_name: 'Notification', notification_type: 'quota_auto_resume_fired' }, reset + 5); applyTermStatus(s.rt, 'working', reset + 6); assert.equal(deriveState(s.rt).state, 'working'); stop(s, reset + 900); assert.deepEqual(face(t, s, reset + 901), { hold: null, doneAt: reset + 900 }, '이어 간 턴이 끝나면 작업 완료');
  const u = hit(t.add('u', { channel: true })); assert.equal(face(t, u, at + 5).hold, null, '글에 때가 없다');
  t.b.usage = { data: { claude: { windows: [{ id: '5h', usedPct: 40, resetsAt: at + MIN }, { id: 'week:opus', usedPct: 100, resetsAt: at + 9 * MIN }] } } }; assert.equal(face(t, u, at + 5).hold, null);
  t.b.usage.data.claude.windows[0].usedPct = 100; assert.equal(face(t, u, at + 5).hold.until, at + MIN); t.b.usage = null; assert.equal(face(t, u, at + 6).hold.until, at + MIN, '창이 바뀌어도 한 번 안 때를 지킨다');
  assert.equal(face(t, hit(t.add('sdk', { channel: true, billing: 'sdk' }), { last_assistant_message: text }), at + 5).hold, null, 'claude -p는 스스로 이어 가지 않는다');
  assert.equal(face(t, hit(t.add('api', { channel: true, billing: 'api' }), { last_assistant_message: text }), at + 5).hold, null, 'API 키');
  const late = hit(t.add('late', { channel: true })); t.b.usage = { data: { claude: { windows: [{ id: '5h', usedPct: 100, resetsAt: at + 90 * MIN }] } } }; assert.equal(face(t, late, at + 40 * MIN).hold, null, '나중에 찬 창은 그 오류의 까닭이 아니다'); t.b.usage = null;
  // 기다리다 잠들면 풀릴 때까지 그대로, 그 뒤 내 차례(failedAt). 깨워도 사람이 처리할 때까지 남는다
  const z = hit(t.add('z', { channel: true }), { last_assistant_message: text }), end = z.rt.turn.endedAt; t.b.summary(z); z.rt.sleep = { at: at + 30 * MIN }; assert.equal(face(t, z, reset - 1).hold.k, 'limit'); assert.equal(endFace(t.b, z, reset + LIMIT_LATE_MS).failedAt, end);
  z.rt.sleep = null; z.rt.lastError = null; assert.deepEqual(endFace(t.b, z, reset + LIMIT_LATE_MS), { hold: null, doneAt: null, failedAt: end }); assert.equal(rowOf(t.b.summary(z)).failedAt, end); dealt(t.b, z, 'send'); assert.equal(endFace(t.b, z).failedAt, null);
  const o = t.add('o', { channel: true }); start(o, at); applyHook(o.rt, { hook_event_name: 'StopFailure', error: 'server_error', last_assistant_message: text }, at + 5); applyTermStatus(o.rt, 'idle', at + 6); assert.equal(face(t, o, at + 7).hold, null, '다른 오류');
  t.b.store.close();
});

test('한도 글의 때: 시각만, 날짜, 요일', () => {
  const at = Date.UTC(2026, 10, 25, 19, 51); // 서울 26일(목) 04:51
  assert.equal(limitResetOf("You've hit your session limit · resets 6:30am (Asia/Seoul)", at), Date.UTC(2026, 10, 25, 21, 30));
  assert.equal(limitResetOf('Your limit will reset at 3pm (UTC).', at), Date.UTC(2026, 10, 26, 15, 0));
  assert.equal(limitResetOf('resets Nov 30, 6am (Asia/Seoul)', at), Date.UTC(2026, 10, 29, 21, 0));
  assert.equal(limitResetOf("You've hit your weekly limit · resets Mon 12:00am (UTC)", at), Date.UTC(2026, 10, 30, 0, 0)); assert.equal(limitResetOf('resets Thu 6am (Asia/Seoul)', at), Date.UTC(2026, 10, 25, 21, 0), '오늘');
  assert.equal(limitResetOf('resets Mon 12:00am (America/New_York)', Date.UTC(2026, 9, 29, 16, 0)), Date.UTC(2026, 10, 2, 5, 0), '사이에 서머타임이 끝난다'); assert.equal(limitResetOf('resets Mon 12:00am (America/New_York)', Date.UTC(2027, 2, 11, 17, 0)), Date.UTC(2027, 2, 15, 4, 0), '시작된다');
  assert.equal(limitResetOf('API Error: Rate limit reached', at), null); assert.equal(limitResetOf(null), null);
});

test('대기열 → 다음 턴 → 끝: 사이에 작업 완료를 알리지 않고, 마지막에 하나만', () => {
  const t = board(), s = t.add('lead', { channel: true }), hook = (x) => t.b.processHook({ 'x-mt-session': 'lead', authorization: 'Bearer tok' }, JSON.stringify({ session_id: 'lead', ...x })), term = (v) => { applyTermStatus(s.rt, v); t.b.broadcastSession(s, { cause: 'term' }); };
  t.q.lead = 1; hook({ hook_event_name: 'UserPromptSubmit', prompt: '일' }); term('working'); t.q.lead = 2;
  for (let i = 0; i < 2; i++) { hook({ hook_event_name: 'Stop', last_assistant_message: '끝' }); term('idle'); hook({ hook_event_name: 'UserPromptSubmit', prompt: '다음' }); term('working'); }
  assert.ok(t.b.casts.some((c) => c.hold && c.hold.why === 'queue')); assert.ok(t.b.casts.every((c) => !c.doneAt), '사이의 연보라');
  hook({ hook_event_name: 'Stop', last_assistant_message: '끝' }); term('idle'); assert.deepEqual([...new Set(t.b.casts.map((c) => c.doneAt).filter(Boolean))], [s.rt.turn.endedAt]);
  t.b.store.close();
});

test('까닭이 끝나면 새 턴이 없어도 알린다: 취소된 글은 살피기에서, 하위의 끝은 곧바로. 휴대폰 줄에도 실린다', async () => {
  const t = board(), s = ended(t), end = s.rt.turn.endedAt, kid = t.add('kid', { parentSessionId: 'lead' }), look = () => t.b.broadcastSession(s, { onlyIfFlagsChanged: true }), last = () => t.b.casts.filter((c) => c.sessionId === 'lead').at(-1), tick = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r)); };
  t.q.lead = 1; look(); assert.equal(last().hold.why, 'queue'); assert.deepEqual(rowOf(last()).hold, { k: 'work', why: 'queue' }); assert.equal('doneAt' in rowOf(last()), false);
  t.q.lead = 0; look(); assert.equal(last().doneAt, end, '턴이 끝난 때로'); assert.equal('hold' in rowOf(last()), false);
  start(kid, end); t.b.broadcastSession(kid); await tick(); assert.deepEqual(last().hold, { k: 'crew', n: 1 });
  stop(kid, end + 9); t.b.broadcastSession(kid); await tick(); assert.equal(last().doneAt, end);
  const n = t.b.casts.length; look(); t.b.broadcastSession(kid); await tick(); assert.equal(t.b.casts.length, n + 1, '바뀐 것이 없으면 위를 다시 알리지 않는다');
  t.b.store.close();
});
