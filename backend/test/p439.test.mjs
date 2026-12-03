// P439 단위 시험: 붙잡힌 답 하나하나(heldCards, 할 일 목록 위 붙잡힌 답 줄의 되돌리기)를 판이 창·휴대폰에 싣는다. 되돌린 답은 빠지고, 보내면 비고, 한 번만 넣는다.
// 틀(가짜 판)은 p438 시험과 같다(진짜 저장소·전달 대기열·Branch, 가짜 에이전트).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { fileURLToPath } from 'node:url';
import { Store } from '../src/store.mjs';
import { newRuntime, applyHook, applyTermStatus, deriveState } from '../src/state.mjs';
import { workspaceOf } from '../src/git.mjs';
import { DeliveryQueue } from '../src/delivery.mjs';
import { Branch, boardSkill, ATRIUM_ALLOW } from '../src/branch.mjs';
import { CONTRACT_VERSION, VERB_NAMES, VERBS, shortHelp, ASK_OPEN_MAX, ASK_QUESTION_MAX, ASK_OPTIONS_MAX } from '../src/cli-contract.mjs';
import { BOARD_SYSTEM_PROMPT } from '../src/launch.mjs';
import { HARNESS_PROMPT } from '../src/harness.mjs';
import { timingArg } from '../src/decisions.mjs';
import { TEXTS } from '../src/texts/decisions.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-p439-'));
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 3000) { const t0 = Date.now(); while (!fn()) { if (Date.now() - t0 > ms) throw new Error('until: 시간 초과'); await tick(10); } }

// ---------- 가짜 판: 진짜 저장소·전달 대기열·Branch, 가짜 에이전트 ----------
async function board({ dir = tmp() } = {}) {
  const store = new Store(path.join(dir, 'board.db'));
  const ws = await workspaceOf(dir);
  if (!store.getWorkspace || !store.getWorkspace(ws.key)) try { store.insertWorkspace({ ...ws, createdAt: 1 }); } catch {}
  const cfg = { profile: 'dev', terminalSession: 'atrium-dev-p439test', port: 0, dataDir: dir, sessionsDir: path.join(dir, 'sessions'), inputQuietMs: 3000, submitConfirmMs: 3000, deliveryMaxWaitMs: 60000, submitRetries: 0 };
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
  b.branch = new Branch(b, { readyWaitMs: 30, submitWaitMs: 10, noticeBatchMs: 20, verbs: { pollMs: 15, settleMs: 800, turnGraceMs: 300, answerGraceMs: 200 }, decisions: { answerGraceMs: 150, now: () => b.clock || Date.now() } });
  b.decisions.autoSetting = () => false; // 가짜 에이전트의 답("답: …?")으로 자동 카드가 생기지 않게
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
const U = (b) => b.branch.units;
const units = (b) => b.store.db.prepare('SELECT * FROM work_units').all();
const tries = (b) => b.store.db.prepare('SELECT * FROM unit_tries').all();
const toParent = (b, p) => b.store.db.prepare('SELECT * FROM deliveries WHERE session_id = ?').all(p.sessionId);
function serve(b) {
  const srv = http.createServer((req, res) => { if (!b.branch.handleHttp(req, res)) { res.writeHead(404); res.end(); } });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => { b.cfg.port = srv.address().port; r(srv); }));
}
function runCli(args, env) {
  return new Promise((resolve) => {
    const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(MTASK_|ATRIUM_|HERDR_|HC_)/.test(k)));
    execFile(process.execPath, [path.join(HERE, '..', 'bin', 'atrium-child.mjs'), ...args], { env: { ...clean, ...env }, timeout: 30000 }, (err, stdout, stderr) => resolve({ code: err ? err.code : 0, stdout, stderr }));
  });
}
const envOf = (b, s) => ({ ATRIUM_PORT: String(b.cfg.port), ATRIUM_SESSION_ID: s.sessionId, ATRIUM_SESSION_TOKEN: b.branch.token(s.sessionId), ATRIUM_TERMINAL_SESSION: b.cfg.terminalSession });


// ---------- P295 ----------
const events = (b, kind) => b.store.db.prepare('SELECT * FROM events WHERE kind = ? ORDER BY id').all(kind).map((e) => ({ ...e, data: JSON.parse(e.data || 'null') }));
const ask = (b, s, o) => b.branch.dispatch('ask', s, o);
const todo = (b, s, o) => b.branch.dispatch('todo', s, o);
const dl = (b, s) => b.store.db.prepare('SELECT * FROM deliveries WHERE session_id = ? ORDER BY created_at').all(s.sessionId);
const cardOf = (b, id) => b.branch.handlers['decision.list']().cards.find((d) => d.id === id);
const err = (fn) => { try { fn(); } catch (e) { return e; } return null; };

import { phoneRoute, PhoneFeed } from '../src/phone.mjs';
const decided = (b, s, text) => dl(b, s).filter((x) => x.text.includes(text));


test('P439 heldCards: 붙잡힌 답 하나하나(카드 번호·종류·한 일·질문·답·메모·이름)를 답한 차례대로 싣는다', async () => {
  const { b, add, stop } = await board();
  const h = b.branch.handlers;
  const seen = [];
  b.api.broadcast = (ev, data) => { if (ev === 'decision.changed') seen.push(data); };
  try {
    const lead = add('lead');
    const a = ask(b, lead, { question: '창을 닫을까?', options: ['닫는다', '둔다'], noWait: true });
    const k = todo(b, lead, { text: '화면 확인', check: true });
    const tl = todo(b, lead, { text: '키 등록', tell: true });
    ask(b, lead, { question: '남는 카드?', noWait: true });
    h['decision.answer']({ id: a.id, answer: '닫는다' });
    h['decision.check']({ id: k.id, ok: false, note: '단추가 안 보임' });
    h['decision.done']({ id: tl.id });
    const hc = h['decision.list']().heldCards[lead.sessionId];
    assert.deepEqual(hc.map((x) => [x.id, x.kind, x.act, x.answer, x.note]), [[a.id, 'decide', 'answer', '닫는다', null], [k.id, 'check', 'fail', null, '단추가 안 보임'], [tl.id, 'do', 'did', null, null]]);
    assert.equal(hc[0].question, '창을 닫을까?');
    assert.equal(hc[0].name, 'lead');
    assert.equal(h['decision.list']().held[lead.sessionId], 3, '수(held)는 그대로');
    assert.deepEqual(seen.at(-1).heldCards[lead.sessionId].map((x) => x.id), [a.id, k.id, tl.id], '창 이벤트 decision.changed에도 싣는다');
    // 되돌린 답은 줄에서 빠지고 카드가 다시 열린다
    h['decision.undo']({ id: k.id });
    assert.deepEqual(h['decision.list']().heldCards[lead.sessionId].map((x) => x.id), [a.id, tl.id]);
    assert.equal(b.store.getDecision(k.id).state, 'open');
    // 지금 보내기: 한 번만 넣고 줄이 빈다. 되돌린 답(확인)은 넣지 않는다
    const f = h['decision.flush']({ sessionId: lead.sessionId });
    assert.deepEqual(f.ids, [a.id, tl.id]);
    assert.equal(h['decision.list']().heldCards[lead.sessionId], undefined);
    assert.equal(err(() => h['decision.flush']({ sessionId: lead.sessionId })).code, 'nothing_held');
    assert.equal(err(() => h['decision.undo']({ id: a.id })).code, 'not_held');
    await until(() => lead.texts.some((t) => t.includes('닫는다')));
    await tick(150);
    assert.equal(dl(b, lead).filter((x) => x.text.includes('닫는다')).length, 1, '전달은 하나');
    assert.equal(dl(b, lead).filter((x) => x.text.includes('단추가 안 보임')).length, 0, '되돌린 답은 넣지 않는다');
  } finally { await stop(); }
});

test('P439 곧바로 보낸 답과 무시는 붙잡힌 답 줄에 없다', async () => {
  const { b, add, stop } = await board();
  const h = b.branch.handlers;
  try {
    const lead = add('lead');
    const a = ask(b, lead, { question: '하나뿐인 질문?', options: ['예'] });
    const r = h['decision.answer']({ id: a.id, answer: '예' });
    assert.equal(r.held, false);
    assert.deepEqual(h['decision.list']().heldCards, {});
    const c = ask(b, lead, { question: '무시할 질문?', noWait: true });
    h['decision.ignore']({ id: c.id });
    assert.deepEqual(h['decision.list']().heldCards, {});
  } finally { await stop(); }
});

test('P439 휴대폰: 할 일 이벤트와 처음 보기에 붙잡힌 답 하나하나(heldCards)를 싣는다', async () => {
  const f = new PhoneFeed({ boot: 'b' });
  const x = { S1: [{ id: 3, kind: 'decide', act: 'answer', question: 'q', answer: 'a' }] };
  assert.deepEqual(phoneRoute(f, { sessions: new Map() }, 'decision.changed', { cards: [], held: { S1: 1 }, heldCards: x })(), ['phone.cards', { cards: [], held: { S1: 1 }, heldCards: x }]);
  assert.deepEqual(phoneRoute(f, { sessions: new Map() }, 'decision.changed', { cards: [] })()[1].heldCards, {}, '옛 이벤트는 빈 줄');
  const { b, add, stop } = await board();
  try {
    const lead = add('lead');
    const a = ask(b, lead, { question: '붙잡힐 답?', noWait: true });
    ask(b, lead, { question: '남는 카드?', noWait: true });
    b.branch.handlers['decision.answer']({ id: a.id, answer: '예' });
    b.phoneFeed = b.phoneFeed || new PhoneFeed({ boot: 'b' });
    b.workspaceList = () => []; b.currentWorkspace = () => null;
    const { phoneHandlers } = await import('../src/phone.mjs');
    const r = phoneHandlers(b)['phone.subscribe']({}, null);
    assert.deepEqual(r.heldCards[lead.sessionId].map((y) => [y.id, y.answer]), [[a.id, '예']]);
  } finally { await stop(); }
});
