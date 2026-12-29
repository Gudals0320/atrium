// 작업 완료(session-done.mjs) 시험: ★ 세션의 끝난 턴이 사람이 처리할 때까지 남는다. 무엇이 처리이고 무엇이 아닌가, 멈춘 턴·오류, 다시 켜기·잠재우기, 옛 판 기록 옮기기, ★ 켜기, 휴대폰 줄.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Store } from '../src/store.mjs';
import { newRuntime, applyHook, applyTermStatus, applyTermDisconnected } from '../src/state.mjs';
import { Backend } from '../src/backend.mjs';
import { setChannel } from '../src/session-channel.mjs';
import { judgeEnd, doneAtOf, dealt, withCardDealt, noteStopKey, STOP_KEY_MS } from '../src/session-done.mjs';
import { applyStreamEvent } from '../src/sdk-session.mjs';
import { rowOf, phoneHandlers } from '../src/phone.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-done-'));
const fresh = (kind = 'claude', hooked = kind === 'claude') => { const rt = newRuntime({ kind, hooked, now: 1 }); rt.term.present = true; applyTermStatus(rt, 'idle', 2); return rt; };
const star = (rt, extra = {}) => ({ sessionId: 'x', channel: true, rt, ...extra });
const ask = (rt, at) => { applyHook(rt, { hook_event_name: 'UserPromptSubmit', prompt: '일' }, at); applyTermStatus(rt, 'working', at + 1); };
const claudeTurn = (rt, at = 100) => { ask(rt, at); applyHook(rt, { hook_event_name: 'Stop', last_assistant_message: '끝' }, at + 50); applyTermStatus(rt, 'idle', at + 51); return at + 50; };
const plainTurn = (rt, at, end) => { applyTermStatus(rt, 'working', at); applyTermStatus(rt, 'idle', end); return end; };

// 진짜 판 기록과 Backend(요약·알림·hook·보내기·API), 가짜 터미널
function board(dir = tmp()) {
  const b = new Backend({ quietMs: 600000, port: 0, logDir: tmp(), claudeProjects: tmp() });
  b.store = new Store(path.join(dir, 'board.db'));
  b.sessions = new Map(); b.casts = []; b.human = [];
  b.api = { broadcast: (ev, d) => { if (ev === 'session.updated') b.casts.push(d); } };
  b.log = () => {}; b.probeGit = () => {}; b.requireTerminal = () => {}; b.ended = false;
  b.relay = { input: () => {}, noteInput: () => {} }; b.peers = null;
  b.adapter = { connected: true, readScreen: async () => '', paneKeys: async () => {}, sendText: async () => {}, sendKeys: async () => {}, getAgent: async () => ({ status: 'blocked' }) };
  b.keyChain = (_id, fn) => fn();
  b.queue = { n: 0, match: false, enqueue(sid) { return { deliveryId: 'd' + ++this.n, sessionId: sid, status: 'queued' }; }, pending: () => 0, pump: () => {}, poke: () => {}, onUserPromptSubmit() { return this.match; } };
  b.decisions = { takeHeld: () => null, onHuman: (_sid, where) => b.human.push(where), ride: () => {}, askSoon: () => true };
  b.features = null;
  const add = (name, extra = {}) => {
    const kind = extra.kind || 'claude';
    const s = { sessionId: 'id-' + name, name, cwd: 'C:/t/a', paneId: name + ':p1', kind, origin: 'board', agentName: name, workspaceKey: null, rt: fresh(kind), createdAt: 1, permissionMode: 'manual', hookToken: 'tok', channel: false, lastState: null, ...extra };
    b.sessions.set(s.sessionId, s); b.store.insertSession({ ...s, runtime: s.rt });
    return s;
  };
  // 다시 켜기: 판 기록에서 읽은 줄로 세션을 만든다(backend.mjs start와 같은 꼴)
  const again = () => { b.store.close(); const c = board(dir); for (const row of c.b.store.openSessions()) c.b.sessions.set(row.sessionId, { ...row, rt: row.runtime, lastState: null }); return c; };
  return { b, add, again, api: b.handlers(), last: () => b.casts.at(-1) };
}
const hook = (b, s, body) => b.processHook({ 'x-mt-session': s.sessionId, authorization: 'Bearer tok' }, JSON.stringify({ session_id: s.sessionId, ...body }));
const doneStar = ({ b, add }, name = 'head', extra = {}) => {
  const s = add(name, extra); setChannel(b, { session: name, on: true });
  if (s.rt.hooked) claudeTurn(s.rt); else plainTurn(s.rt, 100, 20000);
  b.broadcastSession(s, { cause: 'test' }); assert.ok(b.summary(s).doneAt, '시작은 작업 완료');
  return s;
};

test('규칙: ★, 끝난 턴, 처리보다 뒤에 끝남', () => {
  const rt = fresh(); assert.equal(doneAtOf(star(rt)), null, '턴이 없다');
  ask(rt, 100); assert.equal(doneAtOf(star(rt)), null, '도는 중');
  applyHook(rt, { hook_event_name: 'Stop', last_assistant_message: '끝' }, 150); applyTermStatus(rt, 'idle', 151);
  assert.equal(doneAtOf(star(rt)), 150);
  assert.equal(doneAtOf(star(rt, { channel: false })), null, '★가 아니다');
  assert.equal(doneAtOf(star(rt, { seenAt: 999 })), 150, '보기만 한 것은 처리가 아니다');
  assert.equal(doneAtOf(star(rt, { dealtAt: 149 })), 150); assert.equal(doneAtOf(star(rt, { dealtAt: 150 })), null);
  ask(rt, 200); assert.equal(doneAtOf(star(rt)), null, '새 턴이 돈다');
  assert.equal(doneAtOf(star({ ...rt, kind: 'shell', turn: { startedAt: 1, endedAt: 2 } })), null); assert.equal(doneAtOf(null), null); assert.equal(judgeEnd({}), null);
});

test('사람이 멈춘 턴은 작업 완료가 아니다: Claude Code는 Stop hook이 없다. 늦게 온 Stop은 작업 완료', () => {
  const rt = fresh(); claudeTurn(rt, 100); assert.equal(doneAtOf(star(rt)), 150);
  ask(rt, 200); applyTermStatus(rt, 'idle', 260);
  assert.equal(rt.turn.endedAt, 260); assert.equal(doneAtOf(star(rt)), null); assert.equal(rt.turnEnd.why, 'stopped');
  rt.lastAnswerAt = 255; assert.equal(doneAtOf(star(rt)), null, '다시 켠 뒤 쓰다 만 답을 읽어 와도 그대로');
  const late = fresh(); ask(late, 200); applyTermStatus(late, 'idle', 260); assert.equal(doneAtOf(star(late)), null);
  applyHook(late, { hook_event_name: 'Stop', last_assistant_message: '끝' }, 262); assert.equal(doneAtOf(star(late)), 262);
});

test('사람이 멈춘 턴: omo는 기록의 멈춤, 다른 종류는 판이 받은 Esc·Ctrl+C 바로 뒤의 끝', () => {
  const omo = fresh('omo'); plainTurn(omo, 100, 200); assert.equal(doneAtOf(star(omo)), 200);
  omo.omoPaused = { at: 190 }; assert.equal(doneAtOf(star(omo)), null, '늦게 읽은 기록도'); omo.omoPaused = null; assert.equal(doneAtOf(star(omo)), null, '가린 것은 남는다');
  const run = (keys, at, end) => { const rt = fresh('codex'); applyTermStatus(rt, 'working', 100); const n = noteStopKey({ rt }, keys, at); applyTermStatus(rt, 'idle', end); return [n, doneAtOf(star(rt))]; };
  assert.deepEqual(run('\x1b', 300, 900), [true, null]); assert.deepEqual(run('\x03', 300, 900), [true, null]); assert.deepEqual(run(['esc'], 300, 900), [true, null]); assert.deepEqual(run(['ctrl+c'], 300, 900), [true, null]);
  assert.deepEqual(run('\x1b[A', 300, 900), [false, 900], '화살표'); assert.deepEqual(run(['up', 'enter'], 300, 900), [false, 900]);
  assert.deepEqual(run('\x1b', 300, 301 + STOP_KEY_MS), [true, 301 + STOP_KEY_MS], 'Esc 뒤로도 오래 일했다(메뉴를 닫은 Esc)');
  const idle = fresh('codex'); assert.equal(noteStopKey({ rt: idle }, '\x1b'), false, '쉬는 중');
  assert.equal(noteStopKey({ rt: fresh() }, '\x1b'), false, 'hook이 있는 세션은 Stop hook으로 안다');
});

test('오류로 끝난 턴과 터미널 서버가 꺼져 끊긴 턴은 작업 완료가 아니다. 오류 표시가 지워져도(깨우기) 그대로', () => {
  const rt = fresh(); ask(rt, 100); applyHook(rt, { hook_event_name: 'StopFailure', error: 'rate_limit' }, 150); applyTermStatus(rt, 'idle', 151);
  assert.equal(doneAtOf(star(rt)), null); rt.lastError = null; assert.equal(doneAtOf(star(rt)), null);
  const omo = fresh('omo'); plainTurn(omo, 100, 200); assert.equal(doneAtOf(star(omo)), 200); omo.turnError = { type: 'provider_error' }; assert.equal(doneAtOf(star(omo)), null); omo.turnError = null; assert.equal(doneAtOf(star(omo)), null);
  const sdk = fresh(); ask(sdk, 100); applyStreamEvent(sdk, { kind: 'result', text: 'x', error: { type: 'sdk_error', message: 'x' } }, 150); assert.equal(doneAtOf(star(sdk)), null);
  const ok = fresh(); ask(ok, 100); applyStreamEvent(ok, { kind: 'result', text: '끝' }, 150); assert.equal(doneAtOf(star(ok)), 150, 'SDK 세션');
  const cut = fresh(); ask(cut, 100); applyTermDisconnected(cut, 150); cut.turn.endedAt = 140; cut.lastAnswerAt = 140; assert.equal(doneAtOf(star(cut)), null);
  const kept = fresh(); claudeTurn(kept, 100); assert.equal(doneAtOf(star(kept)), 150); applyTermStatus(kept, 'working', 160); applyTermDisconnected(kept, 170); assert.equal(doneAtOf(star(kept)), 150, '끝난 뒤 뒤 일만 돌다 끊겼다');
});

test('사람이 보내면 꺼진다: 명령 바·대화 칸·스티어링·명령. 판 기록에 남고 모든 화면에 곧 알린다', async () => {
  for (const o of [{}, { from: 'pane' }, { steer: true }, { text: '/compact' }]) {
    const t = board(), s = doneStar(t); t.b.casts.length = 0;
    await t.api['session.send']({ target: ['head'], text: '다음 일', ...o });
    assert.equal(t.b.summary(s).doneAt, null, JSON.stringify(o)); assert.equal(t.last().doneAt, null, '알림');
    const row = t.b.store.getSession(s.sessionId); assert.ok(row.dealtAt >= 150); assert.equal(row.seenAt, row.dealtAt);
    t.b.store.close();
  }
});

test('사람이 터미널에 친 글이면 꺼진다: hook의 지시, hook 없는 종류의 Enter, 휴대폰의 한 줄 치기', async () => {
  const t = board(), s = doneStar(t);
  hook(t.b, s, { hook_event_name: 'UserPromptSubmit', prompt: '터미널에 친 글' }); assert.ok(s.dealtAt >= 150);
  assert.deepEqual(t.b.human, ['terminal']);
  const c = doneStar(t, 'cx', { kind: 'codex' });
  t.api['terminal.input']({ session: 'cx', data: '글' }); assert.ok(t.b.summary(c).doneAt, 'Enter 전');
  t.api['terminal.input']({ session: 'cx', data: '\r' }); assert.equal(t.b.summary(c).doneAt, null); assert.equal(t.last().doneAt, null);
  const p = doneStar(t, 'ph', { kind: 'codex' });
  await phoneHandlers(t.b)['phone.type']({ session: 'ph', text: '글' }); assert.equal(t.b.summary(p).doneAt, null);
  t.b.store.close();
});

test('카드 답, 질문 답, "확인"으로 꺼진다. 판이 받는 카드와 기록만 하는 했음은 아니다', async () => {
  const t = board();
  const h = withCardDealt(t.b, { 'decision.answer': (p) => p.r, 'decision.check': (p) => p.r, 'decision.done': (p) => p.r, 'decision.flush': (p) => p.r, 'decision.ignore': (p) => p.r });
  let n = 0; const run = (name, r) => { const s = doneStar(t, 'c' + ++n); const back = h[name]({ r: r(s.sessionId) }); assert.ok(back); return t.b.summary(s).doneAt; };
  assert.equal(run('decision.answer', (sessionId) => ({ card: { sessionId } })), null); assert.equal(run('decision.check', (sessionId) => ({ sent: true, card: { sessionId } })), null);
  assert.equal(run('decision.done', (sessionId) => ({ sent: true, card: { sessionId } })), null); assert.equal(run('decision.flush', (sessionId) => ({ sessionId })), null);
  assert.ok(run('decision.done', (sessionId) => ({ sent: false, card: { sessionId } }))); assert.ok(run('decision.answer', (sessionId) => ({ claimed: true, card: { sessionId } }))); assert.ok(run('decision.ignore', (sessionId) => ({ card: { sessionId } })));
  const q = doneStar(t, 'q'); t.b.answer = async () => ({ sent: false }); await t.api['session.answer']({ session: 'q' }); assert.ok(t.b.summary(q).doneAt, '들어가지 않은 답');
  t.b.answer = async () => ({ sent: true }); await t.api['session.answer']({ sessionId: 'id-q' }); assert.equal(t.b.summary(q).doneAt, null);
  const s = doneStar(t, 'ok'); t.b.casts.length = 0;
  const r = t.api['session.dealt']({ session: 'ok' }); assert.equal(r.sessionId, 'id-ok'); assert.equal(r.dealtAt, s.dealtAt); assert.equal(t.last().doneAt, null); assert.equal(t.last().unseen, false);
  t.api['session.dealt']({ session: 'ok' }); assert.equal(t.b.casts.length, 1, '이미 꺼졌으면 다시 알리지 않는다');
  t.b.store.close();
});

test('보기, 에이전트 글·판 전달이 들어간 지시, 판 알림, 이름은 끄지 않는다. 그 턴이 끝나면 새로 작업 완료', () => {
  const t = board(), s = doneStar(t);
  t.api['session.markSeen']({ session: 'head' }); assert.ok(t.b.summary(s).doneAt); assert.equal(t.b.summary(s).unseen, false, '안 본 답은 전처럼 꺼진다');
  t.api['session.touch']({ session: 'head' }); assert.ok(t.b.summary(s).doneAt);
  const was = s.dealtAt; t.b.queue.match = true;
  hook(t.b, s, { hook_event_name: 'UserPromptSubmit', prompt: '에이전트가 보낸 글' }); assert.equal(s.dealtAt, was); assert.equal(t.b.summary(s).doneAt, null, '도는 중');
  hook(t.b, s, { hook_event_name: 'Stop', last_assistant_message: '끝' }); assert.equal(t.b.summary(s).doneAt, s.rt.turn.endedAt);
  t.b.queue.match = false; hook(t.b, s, { hook_event_name: 'UserPromptSubmit', prompt: '<task-notification>\n<task-id>a</task-id>\n</task-notification>' }); assert.equal(s.dealtAt, was, '뒤 일 알림');
  t.b.store.close();
});

test('★가 아니면 아무것도 쓰지 않는다: 안 본 답은 보내도 그대로, 요약에 칸이 없다', async () => {
  const t = board(), s = t.add('plain'); claudeTurn(s.rt); t.b.broadcastSession(s); t.b.casts.length = 0;
  assert.equal('doneAt' in t.b.summary(s), false); assert.equal(t.b.summary(s).unseen, true);
  assert.equal(dealt(t.b, s, 'send'), false); await t.api['session.send']({ target: ['plain'], text: '글' });
  assert.equal(t.b.summary(s).unseen, true); assert.equal(t.b.casts.length, 0); assert.equal(t.b.store.getSession(s.sessionId).dealtAt, null);
  t.api['session.dealt']({ session: 'plain' }); assert.equal(t.b.summary(s).unseen, false, '"확인"은 봤음까지');
  t.b.store.close();
});

test('다시 켜도, 잠들어도 남고 처리한 것도 남는다', () => {
  const t = board(), a = doneStar(t, 'a'), z = doneStar(t, 'z');
  t.api['session.markSeen']({ session: 'a' }); t.api['session.dealt']({ session: 'z' });
  a.rt.sleep = { at: 500 }; a.paneId = null; t.b.broadcastSession(a); assert.equal(t.b.summary(a).state, 'sleeping'); assert.equal(t.b.summary(a).doneAt, 150);
  const u = t.again(); const sum = (id) => u.b.summary(u.b.sessions.get(id));
  assert.equal(sum(a.sessionId).doneAt, 150, '보기만 한 것은 다시 켜도 처리가 아니다'); assert.equal(sum(z.sessionId).doneAt, null);
  u.b.store.close();
});

test('옛 판 기록: 열을 더할 때 본 답은 처리한 것, 안 본 답은 작업 완료. 한 번만', () => {
  const dir = tmp(), t = board(dir);
  for (const [n, seenAt] of [['seen', 900], ['unseen', null], ['before', 120]]) { const s = t.add(n); claudeTurn(s.rt); t.b.store.saveRuntime(s.sessionId, s.rt); t.b.store.updateSession(s.sessionId, { channel: true, seenAt }); }
  t.b.store.close();
  const db = new DatabaseSync(path.join(dir, 'board.db')); db.exec('ALTER TABLE sessions DROP COLUMN dealt_at'); db.close();
  t.b.store = { close: () => {} };
  const u = t.again(), sum = (n) => u.b.summary(u.b.sessions.get('id-' + n)).doneAt;
  assert.equal(sum('seen'), null); assert.equal(sum('unseen'), 150); assert.equal(sum('before'), 150);
  u.api['session.markSeen']({ session: 'unseen' }); const v = u.again(); assert.equal(v.b.summary(v.b.sessions.get('id-unseen')).doneAt, 150, '다음에 켤 때는 옮기지 않는다');
  v.b.store.close();
});

test('★를 켜면 이미 본 답은 처리한 것, 안 본 답은 작업 완료', () => {
  const t = board(), a = t.add('a'), z = t.add('z'); for (const s of [a, z]) { claudeTurn(s.rt); t.b.broadcastSession(s); }
  t.api['session.markSeen']({ session: 'a' }); for (const s of [a, z]) t.api['session.channel']({ session: s.name, on: true });
  assert.equal(t.b.summary(a).doneAt, null); assert.equal(t.b.store.getSession('id-a').dealtAt, a.seenAt); assert.equal(t.b.summary(z).doneAt, 150);
  t.b.store.close();
});

test('요약과 휴대폰 줄: doneAt만 싣고 질문 확인 중은 없다. 표시만 바뀌어도 알린다', () => {
  const t = board(), s = doneStar(t), sum = t.b.summary(s);
  assert.equal(sum.doneAt, 150); assert.equal('askSoon' in sum, false);
  const row = rowOf(sum); assert.equal(row.doneAt, 150); assert.equal('askSoon' in row, false);
  assert.equal('doneAt' in rowOf({ ...sum, doneAt: null }), false); assert.equal('doneAt' in rowOf({ ...sum, channel: false }), false);
  t.api['session.markSeen']({ session: 'head' }); t.b.casts.length = 0;
  t.b.broadcastSession(s, { onlyIfFlagsChanged: true }); assert.equal(t.b.casts.length, 0);
  s.dealtAt = 1000; t.b.broadcastSession(s, { onlyIfFlagsChanged: true }); assert.equal(t.b.casts.length, 1); assert.equal(t.last().doneAt, null);
  t.b.store.close();
});
