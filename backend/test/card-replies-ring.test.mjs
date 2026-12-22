// card-replies 단위 시험 3: 카드의 알릴 때(ringAt). 창·트레이가 이 값이 있는 카드만 카드마다 한 번 Windows 알림으로 띄운다(app/src/renderer/lib/attention.js cardKey).
// 에이전트가 남긴 결정·실행·확인 = 만든 때, 나중에·미룬 카드 = 때가 된 때, 자동·판 카드 = 없음. 되돌리기·다시 열기는 새로 알리지 않는다.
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
import { SETTINGS, DEFAULTS } from '../src/settings.mjs';
import { noticeRetiredLoops, isLoopsCard } from '../src/loops-retired.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-cardring-'));
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 3000) { const t0 = Date.now(); while (!fn()) { if (Date.now() - t0 > ms) throw new Error('until: 시간 초과'); await tick(10); } }

// ---------- 가짜 판: 진짜 저장소·전달 대기열·Branch, 가짜 에이전트 ----------
async function board({ dir = tmp(), groupMs = 150, listMs = 500 } = {}) {
  const store = new Store(path.join(dir, 'board.db'));
  const ws = await workspaceOf(dir);
  if (!store.getWorkspace || !store.getWorkspace(ws.key)) try { store.insertWorkspace({ ...ws, createdAt: 1 }); } catch {}
  const cfg = { profile: 'dev', terminalSession: 'atrium-dev-cardringtest', port: 0, dataDir: dir, sessionsDir: path.join(dir, 'sessions'), inputQuietMs: 3000, submitConfirmMs: 3000, deliveryMaxWaitMs: 60000, submitRetries: 0 };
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
  b.branch = new Branch(b, { readyWaitMs: 30, submitWaitMs: 10, noticeBatchMs: 20, verbs: { pollMs: 15, settleMs: 800, turnGraceMs: 300, answerGraceMs: 200 }, decisions: { answerGraceMs: 150, groupMs, listMs, now: () => b.clock || Date.now() } });
  b.decisions.autoSetting = () => false;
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
        if (hooked) applyHook(s.rt, { hook_event_name: 'Stop', last_assistant_message: `답: ${text.slice(-20)}` });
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

test('에이전트가 남긴 카드는 만든 때를 알릴 때로 갖고, 나중에·자동·판 카드는 없다', async () => {
  const { b, add, stop } = await board();
  try {
    b.clock = 1_000_000;
    const s = add('lead');
    const ids = [ask(b, s, { question: '결정?' }), todo(b, s, { text: '실행' }), todo(b, s, { text: '확인', check: true })].map((x) => x.id);
    for (const id of ids) assert.equal(cardOf(b, id).ringAt, 1_000_000);
    assert.equal(cardOf(b, todo(b, s, { text: '조건', later: '키를 받으면' }).id).ringAt, null);
    const [auto] = b.decisions.autoCards(add('auto'), [{ kind: 'decide', question: '자동?', options: [] }]);
    assert.equal(cardOf(b, auto.id).ringAt, null);
    const bc = b.decisions.boardCard(s.sessionId, { question: '판 카드?', options: ['예'] });
    assert.equal(cardOf(b, bc.id).ringAt, null);
    // 걷은 루프 알림 카드('@loops')도 판 카드다: 목록에는 보이고, 미뤘다 때가 되어도 Windows 알림은 없다
    b.store.loops = () => [{ loopId: 'r1', status: 'active', target: { id: s.sessionId }, trigger: { type: 'interval', everyMs: 600_000 }, prompt: '시험' }];
    const lc = noticeRetiredLoops(b, { now: () => b.clock });
    const loopsNow = () => b.decisions.openAll().find(isLoopsCard);
    assert.equal(loopsNow().id, lc.id); assert.equal(loopsNow().ringAt, null);
    b.branch.handlers['decision.snooze']({ id: lc.id, until: b.clock + 3600_000 }); b.clock += 3700_000; b.decisions.wakeDue();
    assert.equal(loopsNow().deferred, false); assert.equal(loopsNow().ringAt, null);
    assert.equal(SETTINGS.cardNotify.type, 'boolean'); assert.equal(DEFAULTS.cardNotify, true);
  } finally { await stop(); }
});

test('날짜 나중에와 미룬 카드는 때가 되면 한 번 알리고, 미룬 자동 카드는 알리지 않는다', async () => {
  const { b, add, stop } = await board();
  const h = b.branch.handlers;
  try {
    b.clock = Date.now();
    const s = add('lead');
    const far = new Date(b.clock + 30 * 86400_000); const day = `${far.getFullYear()}-${String(far.getMonth() + 1).padStart(2, '0')}-${String(far.getDate()).padStart(2, '0')}`;
    const later = todo(b, s, { text: '다음 달 일', later: day }); const a = ask(b, s, { question: '미룰 결정?' });
    const first = cardOf(b, a.id).ringAt;
    const [auto] = b.decisions.autoCards(add('auto'), [{ kind: 'decide', question: '자동?', options: [] }]);
    for (const id of [a.id, auto.id]) h['decision.snooze']({ id, until: b.clock + 3600_000 });
    assert.equal(cardOf(b, a.id).ringAt, first); assert.equal(cardOf(b, a.id).deferred, true);
    b.clock += 3700_000; b.decisions.wakeDue();
    assert.equal(cardOf(b, a.id).ringAt, b.clock); assert.equal(cardOf(b, auto.id).ringAt, null);
    assert.equal(cardOf(b, later.id).ringAt, null);
    b.clock = far.getTime() + 2 * 86400_000; b.decisions.wakeDue();
    assert.equal(cardOf(b, later.id).ringAt, b.clock);
  } finally { await stop(); }
});

test('답을 되돌리거나 다시 열어도 알릴 때는 그대로다(또 알리지 않는다)', async () => {
  const { b, add, stop } = await board({ groupMs: 5000 });
  const h = b.branch.handlers;
  try {
    b.clock = 5_000_000; const s = add('lead');
    const a = ask(b, s, { question: 'q?', noWait: true });
    b.clock += 1000; h['decision.answer']({ id: a.id, answer: '예' }); h['decision.undo']({ id: a.id });
    assert.equal(cardOf(b, a.id).ringAt, 5_000_000);
    ask(b, s, { done: String(a.id) }); ask(b, s, { reopen: String(a.id) });
    assert.equal(cardOf(b, a.id).ringAt, 5_000_000);
  } finally { await stop(); }
});
