// card-replies 단위 시험 1: 쉬는 세션에 한 답은 저절로 곧 간다(사용자 2026-12-22 "세션이 쉬고 있으면 답을 곧바로 보냅니다").
// 짧은 모음(마지막 답 뒤 GROUP_MS, 답할 카드가 더 열려 있으면 LIST_MS), 되돌리기·지금 보내기·다른 글과 겹침, 일하는 중·잠듦·오류, 사람이 고른 "다음 메시지와",
// 실패한 전달은 저절로 다시 보내지 않음, 다시 뜬 판. 옛 버그(답이 두 번 감·되돌린 답이 감·판이 다시 뜨면 잃음)를 불변식으로 묶는다.
// 틀은 p439 시험과 같다(진짜 저장소·전달 대기열·Branch, 가짜 에이전트).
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
import { Decisions, GROUP_MS, LIST_MS, HOLD } from '../src/decisions.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-cardreply-'));
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 3000) { const t0 = Date.now(); while (!fn()) { if (Date.now() - t0 > ms) throw new Error('until: 시간 초과'); await tick(10); } }

// ---------- 가짜 판: 진짜 저장소·전달 대기열·Branch, 가짜 에이전트 ----------
async function board({ dir = tmp(), groupMs = 150, listMs = 500 } = {}) {
  const store = new Store(path.join(dir, 'board.db'));
  const ws = await workspaceOf(dir);
  if (!store.getWorkspace || !store.getWorkspace(ws.key)) try { store.insertWorkspace({ ...ws, createdAt: 1 }); } catch {}
  const cfg = { profile: 'dev', terminalSession: 'atrium-dev-cardreplytest', port: 0, dataDir: dir, sessionsDir: path.join(dir, 'sessions'), inputQuietMs: 3000, submitConfirmMs: 3000, deliveryMaxWaitMs: 60000, submitRetries: 0 };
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

const D_ = (b) => b.branch.handlers;
const texts = (b, s) => dl(b, s).map((x) => x.text);

test('쉬는 세션: --no-wait 질문의 답도 잇따라 답한 것과 한 글로 저절로 간다(지금 보내기 없이)', async () => {
  const { b, add, stop } = await board();
  const h = D_(b);
  try {
    assert.equal(GROUP_MS, 5000); assert.equal(LIST_MS, 30000);
    const s = add('lead');
    const a = ask(b, s, { question: '하나?', noWait: true }); const c = ask(b, s, { question: '둘?', noWait: true });
    assert.equal(cardOf(b, a.id).goes, 'now', '카드가 "바로 감"으로 보인다');
    const r1 = h['decision.answer']({ id: a.id, answer: '예' });
    assert.equal(r1.held, true); assert.equal(r1.when, 'soon'); assert.equal(r1.undo, true, '모으는 동안은 되돌릴 수 있다');
    await tick(60);
    h['decision.answer']({ id: c.id, answer: '아니오' });
    assert.equal(h['decision.list']().heldCards[s.sessionId][0].when, 'soon');
    await tick(100);
    assert.equal(dl(b, s).length, 0, '마지막 답 뒤로 다시 잰다');
    await until(() => dl(b, s).length === 1);
    assert.deepEqual(texts(b, s), ['[결정] 하나? → 예\n[결정] 둘? → 아니오']);
    assert.equal(events(b, 'decision_flush').at(-1).data.why, 'idle');
    await until(() => s.texts.length === 1); await tick(400);
    assert.equal(dl(b, s).length, 1, '한 번만');
  } finally { await stop(); }
});

test('답할 카드가 더 열려 있으면 더 오래 기다리고(LIST_MS), 마지막 카드를 치우면 짧은 기다림으로 돌아온다', async () => {
  const { b, add, stop } = await board({ groupMs: 100, listMs: 700 });
  const h = D_(b);
  try {
    const s = add('lead');
    const a = ask(b, s, { question: '하나?' }); ask(b, s, { question: '둘?' });
    h['decision.answer']({ id: a.id, answer: '예' });
    await tick(350);
    assert.equal(dl(b, s).length, 0, '카드가 남아 있으니 짧은 기다림에는 보내지 않는다');
    await until(() => dl(b, s).length === 1);
    assert.equal(texts(b, s)[0], '[결정] 하나? → 예', '남은 카드가 답을 가두지 않는다');
    await until(() => deriveState(s.rt).state === 'ready' && s.texts.length === 1);
    const c = ask(b, s, { question: '셋?', noWait: true });
    h['decision.answer']({ id: c.id, answer: '예' }); // 둘?이 아직 열려 있다
    const two = b.store.openDecisions(s.sessionId)[0];
    const t0 = Date.now();
    h['decision.ignore']({ id: two.id });
    await until(() => dl(b, s).length === 2);
    assert.ok(Date.now() - t0 < 500, '마지막 카드가 끝나면 짧은 기다림');
    // 기다리는(now) 답은 마지막 카드가 끝나는 그 자리에서 간다(P286 그대로)
    await until(() => deriveState(s.rt).state === 'ready' && s.texts.length === 2);
    const x = ask(b, s, { question: '넷?', wait: true });
    assert.ok(h['decision.answer']({ id: x.id, answer: '예' }).deliveryId);
  } finally { await stop(); }
});

test('불변식: 되돌리기는 기다림을 거두고, 되돌렸다 다시 한 답은 한 번만 간다. 지금 보내기·다른 글과 겹쳐도 한 번만', async () => {
  const { b, add, stop } = await board({ groupMs: 80, listMs: 80 });
  const h = D_(b);
  try {
    const s = add('lead'); const other = add('other');
    const a = ask(b, s, { question: '되돌림?', noWait: true });
    h['decision.answer']({ id: a.id, answer: '처음' });
    h['decision.undo']({ id: a.id });
    assert.equal(b.decisions.soon.size, 0, '되돌리면 타이머가 없다');
    await tick(200);
    assert.equal(dl(b, s).length, 0, '되돌린 답은 가지 않는다');
    h['decision.answer']({ id: a.id, answer: '다시' });
    await until(() => s.texts.length === 1); await tick(300);
    assert.deepEqual(texts(b, s), ['[결정] 되돌림? → 다시']);
    // 지금 보내기 바로 뒤에 타이머가 불릴 때
    await until(() => deriveState(s.rt).state === 'ready');
    const c = ask(b, s, { question: '지금?', noWait: true }); h['decision.answer']({ id: c.id, answer: '예' });
    await tick(70); h['decision.flush']({ sessionId: s.sessionId });
    assert.equal(b.decisions.soon.size, 0);
    await tick(300);
    assert.equal(texts(b, s).filter((t) => t.includes('지금?')).length, 1);
    // 다른 글이 먼저 집어 가면 그 글에만 실린다
    await until(() => deriveState(s.rt).state === 'ready');
    const e = ask(b, s, { question: '실림?', noWait: true }); h['decision.answer']({ id: e.id, answer: '예' });
    await tick(60); await b.branch.dispatch('prompt', other, { name: 'lead', text: '다른 일' });
    await until(() => s.texts.some((t) => t.includes('다른 일'))); await tick(400);
    assert.equal(texts(b, s).filter((t) => t.includes('실림?')).length, 1, '한 번만');
  } finally { await stop(); }
});

test('일하는 중: 전처럼 붙잡고, 다른 글이 없으면 턴이 끝난 뒤 저절로 간다. 카드 표시는 이번 턴 뒤', async () => {
  const { b, add, busy, rest, stop } = await board({ groupMs: 80 });
  const h = D_(b);
  const seen = []; b.api.broadcast = (ev, d) => { if (ev === 'decision.changed') seen.push(d); };
  try {
    const s = add('lead');
    const a = ask(b, s, { question: '일하는 중?', noWait: true });
    busy(s);
    assert.equal(seen.at(-1).cards.find((c) => c.id === a.id).goes, 'turn', '턴이 열리면 창에 다시 알린다');
    const r = h['decision.answer']({ id: a.id, answer: '예' });
    assert.equal(r.held, true); assert.equal(r.when, 'turn');
    await tick(250);
    assert.equal(dl(b, s).length, 0, '일하는 동안에는 보내지 않는다');
    rest(s);
    assert.equal(seen.at(-1).heldCards[s.sessionId][0].when, 'soon');
    await until(() => dl(b, s).length === 1);
    assert.equal(texts(b, s)[0], '[결정] 일하는 중? → 예');
  } finally { await stop(); }
});

test('기다리는 동안 다른 글로 턴이 열리면 타이머는 그 턴에 끼어들지 않는다', async () => {
  const { b, add, busy, rest, stop } = await board({ groupMs: 100 });
  const h = D_(b);
  try {
    const s = add('lead');
    const a = ask(b, s, { question: 'q?', noWait: true }); h['decision.answer']({ id: a.id, answer: '예' });
    busy(s);
    assert.equal(b.decisions.soon.size, 0);
    assert.equal(h['decision.list']().heldCards[s.sessionId][0].when, 'turn');
    await tick(250); assert.equal(dl(b, s).length, 0);
    rest(s); await until(() => dl(b, s).length === 1);
  } finally { await stop(); }
});

test('사람이 "다음 메시지와"를 고른 답은 쉬어도 저절로 가지 않고 다음 글에 실린다', async () => {
  const { b, add, busy, rest, stop } = await board({ groupMs: 60 });
  const h = D_(b);
  try {
    const s = add('lead'); const other = add('other');
    const a = ask(b, s, { question: '미룸?' });
    const r = h['decision.answer']({ id: a.id, answer: '예', timing: 'next' });
    assert.equal(r.when, 'next'); assert.equal(r.timing, 'next');
    assert.equal(b.store.getDecision(a.id).timing, HOLD); assert.equal(h['decision.list']().heldCards[s.sessionId][0].when, 'next');
    await tick(200); busy(s); rest(s); await tick(200);
    assert.equal(dl(b, s).length, 0);
    await b.branch.dispatch('prompt', other, { name: 'lead', text: '이 일' });
    await until(() => s.texts.length === 1);
    assert.equal(s.texts[0], '[결정] 미룸? → 예\n\n이 일');
    // 되돌리면 보통 카드로 열린다(저장 값 hold가 밖에 보이지 않는다)
    await until(() => deriveState(s.rt).state === 'ready');
    const c = ask(b, s, { question: '또?' }); h['decision.answer']({ id: c.id, answer: '예', timing: 'next' }); h['decision.undo']({ id: c.id });
    assert.equal(cardOf(b, c.id).timing, 'next'); assert.equal(cardOf(b, c.id).goes, 'now');
  } finally { await stop(); }
});

test('잠든 세션: 답은 곧 대기열로 가서(지금 "곧바로" 답과 같다) 판이 깨워 넣는다. 오류로 멈춘 세션도 곧 가고, 실패한 전달은 저절로 다시 보내지 않는다', async () => {
  const { b, add, stop } = await board({ groupMs: 60 });
  const h = D_(b);
  try {
    const s = add('sleepy');
    const a = ask(b, s, { question: '잠?', noWait: true });
    s.rt.sleep = { at: 1 }; b.broadcastSession(s);
    assert.equal(cardOf(b, a.id).goes, 'now');
    assert.equal(h['decision.answer']({ id: a.id, answer: '예' }).when, 'soon');
    await until(() => dl(b, s).length === 1);
    // 오류 세션
    const e = add('err');
    const send = b.queue.send; b.queue.send = async (sid, t) => { if (sid === e.sessionId) throw Object.assign(new Error('boom'), { code: 'boom' }); return send(sid, t); };
    const c = ask(b, e, { question: '실패?', noWait: true });
    applyHook(e.rt, { hook_event_name: 'UserPromptSubmit', prompt: 'x' }); applyHook(e.rt, { hook_event_name: 'StopFailure', error: 'rate_limit' }); applyTermStatus(e.rt, 'idle'); b.broadcastSession(e);
    assert.equal(deriveState(e.rt).state, 'error');
    assert.equal(h['decision.answer']({ id: c.id, answer: '예' }).when, 'soon');
    await until(() => dl(b, e).some((d) => d.status === 'failed'));
    await tick(300);
    assert.equal(dl(b, e).length, 1, '거듭 보내지 않는다');
    assert.equal(b.store.heldAnswers(e.sessionId).length, 1, '답은 잃지 않고 붙잡아 둔다');
    assert.equal(h['decision.list']().heldCards[e.sessionId][0].when, 'next');
    b.queue.send = send;
  } finally { await stop(); }
});

test('불변식: 판이 다시 떠도 모으던 답을 잃지 않고 한 번만 보낸다. 오래된 답으로 잠든 세션을 깨우지는 않는다', async () => {
  const { b, add, stop } = await board({ groupMs: 60 });
  const h = D_(b);
  try {
    const s = add('lead'); const z = add('old');
    for (const x of [s, z]) { const a = ask(b, x, { question: '다시 뜸?', noWait: true }); h['decision.answer']({ id: a.id, answer: '예' }); }
    b.decisions.stop(); // 판이 꺼짐: 타이머를 잃는다
    b.store.db.prepare('UPDATE decisions SET answered_at = 1000 WHERE session_id = ?').run(z.sessionId);
    z.rt.sleep = { at: 1 };
    const next = new Decisions(b, b.branch, { groupMs: 60, listMs: 60 }); next.autoSetting = () => false;
    b.branch.decisions = next; b.decisions = next;
    b.broadcastSession(s); b.broadcastSession(z);
    await until(() => dl(b, s).length === 1); await tick(200);
    assert.equal(dl(b, s).length, 1); assert.equal(dl(b, z).length, 0);
    next.stop();
  } finally { await stop(); }
});

test('그대로: 기록만 하는 했음과 무시는 쉬는 세션에도 보내지 않는다', async () => {
  const { b, add, stop } = await board({ groupMs: 40 });
  const h = D_(b);
  try {
    const s = add('lead');
    const a = todo(b, s, { text: '키 넣기' }); const c = ask(b, s, { question: '무시?' });
    const r = h['decision.done']({ id: a.id }); assert.equal(r.sent, false); assert.equal(r.when, null);
    h['decision.ignore']({ id: c.id });
    await tick(200); assert.equal(dl(b, s).length, 0);
  } finally { await stop(); }
});
