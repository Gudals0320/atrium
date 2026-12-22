// card-replies 단위 시험 2: 자동 카드 줄이기(사용자 2026-12-22 "자동으로 만드는 카드를 줄입니다").
// 자동 "나중에" 카드는 만들지 않는다. 나머지는 턴이 끝나고 3분 뒤, 그 사이 사람이 글을 쓰지 않고 새 턴도 없고 손 카드도 없을 때만. 할 일 정리 봇도 그때만 부른다.
// 틀은 card-replies-send 시험과 같다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import { Store } from '../src/store.mjs';
import { newRuntime, applyHook, applyTermStatus, deriveState } from '../src/state.mjs';
import { workspaceOf } from '../src/git.mjs';
import { DeliveryQueue } from '../src/delivery.mjs';
import { Branch } from '../src/branch.mjs';
import { Decisions, AUTO_CARD_DELAY_MS } from '../src/decisions.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-cardauto-'));
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 3000) { const t0 = Date.now(); while (!fn()) { if (Date.now() - t0 > ms) throw new Error('until: 시간 초과'); await tick(10); } }

// ---------- 가짜 판: 진짜 저장소·전달 대기열·Branch, 가짜 에이전트 ----------
async function board({ dir = tmp(), autoDelayMs = 200 } = {}) {
  const store = new Store(path.join(dir, 'board.db'));
  const ws = await workspaceOf(dir);
  if (!store.getWorkspace || !store.getWorkspace(ws.key)) try { store.insertWorkspace({ ...ws, createdAt: 1 }); } catch {}
  const cfg = { profile: 'dev', terminalSession: 'atrium-dev-cardautotest', port: 0, dataDir: dir, sessionsDir: path.join(dir, 'sessions'), inputQuietMs: 3000, submitConfirmMs: 3000, deliveryMaxWaitMs: 60000, submitRetries: 0 };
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
    // 상태가 바뀌면 판처럼 bus로 알린다(Branch.onSession → WorkUnits.onSession)
    broadcastSession(s) { if (b.sessions.has(s.sessionId)) b.bus.emit('session', s, b.summary(s)); },
    async spawn(p) {
      const s = add(p.name, { parentSessionId: p.parentSessionId || null });
      if (p.branch) b.branch.noteChild(s.sessionId, p.branch);
      b.spawned.push(p);
      return { sessionId: s.sessionId, trust: { needsTrust: false } };
    },
    closeSession(s, reason) { b.sessions.delete(s.sessionId); store.updateSession(s.sessionId, { closedAt: Date.now() }); b.bus.emit('closed', s, reason); },
  };
  b.queue = new DeliveryQueue({
    store, cfg,
    view: (sid) => { const s = b.sessions.get(sid); if (!s) return { closed: true }; return { state: deriveState(s.rt).state, agentPresent: s.rt.term.present, termConnected: true, lastUserInputAt: 0, closed: false, kind: s.kind, hooked: b.hooked(s) }; },
    send: async (sid, text) => { if (b.stopped) return; b.sent.push({ sid, text }); const s = b.sessions.get(sid); if (s && s.agent) setTimeout(() => s.agent(text), 5); },
  });
  b.queue.start();
  b.branch = new Branch(b, { readyWaitMs: 30, submitWaitMs: 10, noticeBatchMs: 20, verbs: { pollMs: 15, settleMs: 800, turnGraceMs: 300, answerGraceMs: 200 }, decisions: { answerGraceMs: 150, autoDelayMs, now: () => b.clock || Date.now() } });
  b.decisions.autoSetting = () => b.autoOn !== false;
  b.queue.on('delivery', (d) => { if (['confirmed', 'unconfirmed', 'failed', 'cancelled'].includes(d.status)) b.branch.onDeliveryEnd(d); });
  // 가짜 에이전트: 글을 받으면 일하고(workMs) 쉰다. onText(text, s)는 일하는 중에 부른다(done을 치는 워커 등)
  const add = (name, { kind = 'claude', hooked = kind === 'claude', workMs = 80, onText = null, ...extra } = {}) => {
    const s = { sessionId: crypto.randomUUID(), name, cwd: dir, paneId: `${name}:p1`, agentName: name, permissionMode: 'manual', kind, origin: 'board', parentSessionId: null, workspaceKey: ws.key, rt: newRuntime({ kind, hooked }), createdAt: Date.now(), ...extra };
    idle(s);
    store.insertSession({ ...s, settingsPath: '', hookToken: '', runtime: s.rt });
    b.sessions.set(s.sessionId, s);
    s.texts = [];
    s.agent = (text) => {
      s.texts.push(text);
      if (hooked) { applyHook(s.rt, { hook_event_name: 'UserPromptSubmit', prompt: text }); b.queue.onUserPromptSubmit(s.sessionId, text); applyTermStatus(s.rt, 'working'); }
      else { applyTermStatus(s.rt, 'working'); b.queue.onAgentWorking(s.sessionId); }
      b.broadcastSession(s);
      const h = s.onText || onText;
      setTimeout(async () => {
        if (b.stopped) return;
        if (h) try { await h(text, s); } catch (e) { s.err = e; }
        if (b.stopped) return;
        if (hooked) applyHook(s.rt, { hook_event_name: 'Stop', last_assistant_message: '했습니다.' });
        applyTermStatus(s.rt, 'idle');
        b.broadcastSession(s);
      }, workMs);
    };
    b.broadcastSession(s);
    return s;
  };
  const busy = (s) => { applyHook(s.rt, { hook_event_name: 'UserPromptSubmit', prompt: '사람의 일' }); applyTermStatus(s.rt, 'working'); b.broadcastSession(s); };
  const rest = (s) => { applyHook(s.rt, { hook_event_name: 'Stop', last_assistant_message: '끝' }); applyTermStatus(s.rt, 'idle'); b.broadcastSession(s); };
  return { b, dir, ws, add, busy, rest, stop: async () => { b.stopped = true; b.queue.stop(); b.branch.notices.stop(); await tick(400); store.close(); } };
}
function idle(s) { s.rt.term.present = true; s.rt.phase = 'running'; applyTermStatus(s.rt, 'idle'); }
const events = (b, kind) => b.store.db.prepare('SELECT * FROM events WHERE kind = ? ORDER BY id').all(kind).map((e) => ({ ...e, data: JSON.parse(e.data || 'null') }));
const ask = (b, s, o) => b.branch.dispatch('ask', s, o);
const todo = (b, s, o) => b.branch.dispatch('todo', s, o);
const dl = (b, s) => b.store.db.prepare('SELECT * FROM deliveries WHERE session_id = ? ORDER BY created_at').all(s.sessionId);
const cardOf = (b, id) => b.branch.handlers['decision.list']().cards.find((d) => d.id === id);
const err = (fn) => { try { fn(); } catch (e) { return e; } return null; };

const ASK = '두 길이 있습니다.\n\n이대로 배포할까요?';
const LATER = { kind: 'later', question: '빌드가 나오면 열어 보기', when: '빌드가 나오면' };
const opens = (b, s) => b.store.openDecisions(s.sessionId);
const skips = (b) => events(b, 'decision_skip').map((e) => e.data.why);
function turn(b, s, answer, { mid = null } = {}) {
  applyHook(s.rt, { hook_event_name: 'UserPromptSubmit', prompt: '일' }); applyTermStatus(s.rt, 'working'); b.broadcastSession(s);
  if (mid) mid();
  applyHook(s.rt, { hook_event_name: 'Stop', last_assistant_message: answer }); applyTermStatus(s.rt, 'idle'); b.broadcastSession(s);
}

test('자동 카드는 턴이 끝나고 기다린 뒤에 생기고, 휴대폰 알림은 카드를 따라간다', async () => {
  const { b, add, stop } = await board();
  const pushed = []; b.web = { push: { decision: (x) => pushed.push(x) } };
  try {
    assert.equal(AUTO_CARD_DELAY_MS, 180000);
    const s = add('lead'); await tick(5);
    turn(b, s, ASK);
    await tick(100);
    assert.equal(opens(b, s).length, 0, '턴 끝에 곧바로 만들지 않는다'); assert.equal(pushed.length, 0);
    await until(() => opens(b, s).length === 1);
    assert.equal(opens(b, s)[0].auto, true); assert.equal(opens(b, s)[0].question, '이대로 배포할까요?');
    assert.equal(pushed.length, 1, '알림은 카드와 함께 한 번');
  } finally { await stop(); }
});

test('기다리는 동안 사람이 글을 쓰거나 새 턴이 열리거나 세션이 닫히면 만들지 않는다', async () => {
  const { b, add, stop } = await board({ autoDelayMs: 120 });
  try {
    for (const where of ['bar', 'terminal']) {
      const s = add('h-' + where); await tick(5); turn(b, s, ASK);
      b.decisions.onHuman(s.sessionId, where);
      await tick(250); assert.equal(opens(b, s).length, 0, where); assert.equal(skips(b).at(-1), 'human');
    }
    const t = add('t'); await tick(5); turn(b, t, ASK); turn(b, t, '다 했습니다.');
    await tick(250); assert.equal(opens(b, t).length, 0); assert.ok(skips(b).includes('turn'));
    const c = add('c'); await tick(5); turn(b, c, ASK); b.closeSession(c, 'test');
    await tick(250); assert.equal(b.decisions.autoWait.size, 0);
    // 새 턴도 묻는 글로 끝나면 그 턴 끝부터 다시 잰다(카드는 한 장)
    const r = add('r'); await tick(5); turn(b, r, ASK); await tick(80); turn(b, r, '정리했습니다.\n\n이름을 바꿀까요?');
    await tick(80); assert.equal(opens(b, r).length, 0);
    await until(() => opens(b, r).length === 1); assert.equal(opens(b, r)[0].question, '이름을 바꿀까요?');
  } finally { await stop(); }
});

test('손으로 만든 카드가 있으면(턴 안에서든 기다리는 동안이든) 자동 카드를 만들지 않는다', async () => {
  const { b, add, stop } = await board({ autoDelayMs: 120 });
  try {
    const s = add('a'); await tick(5);
    turn(b, s, ASK, { mid: () => ask(b, s, { question: '배포할까요?' }) });
    assert.equal(b.decisions.autoWait.size, 0, '이미 막혔으면 기다리지 않는다'); assert.equal(skips(b).at(-1), 'hand_open');
    const u = add('b'); await tick(5); turn(b, u, ASK); ask(b, u, { question: '늦게 남긴 손 카드?' });
    await tick(250);
    assert.deepEqual(opens(b, u).map((d) => d.auto), [false]); assert.equal(skips(b).at(-1), 'hand_open');
  } finally { await stop(); }
});

test('할 일 정리 봇은 기다린 뒤에만 부르고, 봇이 "나중에"로 가른 것은 버린다', async () => {
  const { b, add, stop } = await board({ autoDelayMs: 120 });
  let asked = 0;
  b.todoTidy = { on: () => true, ask: async () => { asked++; return { cards: [LATER, { kind: 'decide', question: '이대로 배포할까요?', options: ['진행', '보류'] }] }; } };
  try {
    const s = add('a'); await tick(5); turn(b, s, ASK);
    await tick(50); assert.equal(asked, 0); b.decisions.onHuman(s.sessionId, 'bar');
    await tick(200); assert.equal(asked, 0, '사람이 답한 턴에는 부르지 않는다');
    turn(b, s, ASK);
    await until(() => opens(b, s).length === 1); assert.equal(asked, 1);
    assert.equal(opens(b, s)[0].kind, 'decide');
    b.todoTidy.ask = async () => ({ cards: [LATER] });
    const u = add('b'); await tick(5); turn(b, u, ASK);
    await until(() => skips(b).includes('later')); assert.equal(opens(b, u).length, 0);
  } finally { await stop(); }
});

test('에이전트가 --later로 남긴 카드와 이미 있던 자동 나중에 카드는 그대로다', async () => {
  const { b, add, stop } = await board({ autoDelayMs: 40 });
  try {
    const s = add('a');
    todo(b, s, { text: '키 넣기', later: '키를 받으면' });
    b.store.addDecision({ sessionId: s.sessionId, name: 'a', question: '옛 자동 나중에', createdAt: 1, auto: true, kind: 'later', cond: '나오면', later: '나오면' });
    await tick(5); turn(b, s, ASK);
    await until(() => opens(b, s).length === 3);
    assert.deepEqual(opens(b, s).map((d) => [d.kind, d.auto]), [['later', false], ['later', true], ['decide', true]]);
  } finally { await stop(); }
});

test('묻는 말이 없는 턴 끝은 기다리지 않고, 판이 다시 뜨면 기다림을 버린다', async () => {
  const { b, add, stop } = await board({ autoDelayMs: 100 });
  try {
    const s = add('a'); await tick(5); turn(b, s, '다 했습니다.');
    assert.equal(b.decisions.autoWait.size, 0); assert.equal(skips(b).at(-1), 'no_ask');
    turn(b, s, ASK); assert.equal(b.decisions.autoWait.size, 1);
    b.decisions.stop();
    const next = new Decisions(b, b.branch, { autoDelayMs: 100 }); next.autoSetting = () => true; b.branch.decisions = next; b.decisions = next;
    b.broadcastSession(s); await tick(250);
    assert.equal(opens(b, s).length, 0, '다시 뜬 판은 만들지 않는다(안전한 쪽)');
    next.stop();
  } finally { await stop(); }
});

test('레인: 기다리는 3분은 재촉·멈춤 판정만 미루고, 모인 진행으로 깨우는 것은 막지 않는다', async () => {
  const { b, add, stop } = await board({ autoDelayMs: 5000 });
  try {
    const s = add('a'); await tick(5); turn(b, s, ASK);
    assert.equal(b.decisions.settling(s.sessionId), true); assert.equal(b.decisions.settling(s.sessionId, { wake: true }), false);
    assert.equal(b.laneDrive.blockedWhy(s.sessionId), 'settling'); assert.equal(b.laneDrive.blockedWhy(s.sessionId, { wake: true }), null);
  } finally { await stop(); }
});
