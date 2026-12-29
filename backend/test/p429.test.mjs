// P429 단위 시험: 결정 카드 답 되돌리기(붙잡힌 답만, 되돌린 답은 어느 길로도 보내지지 않는다), 터미널 글로 연 턴에 실려 가는 답(ride_steer)의 먼저 고른 답 표시,
// 사람이 친 글은 어느 보기로도 바뀌지 않는다(#964). 틀은 p295 시험과 같다(진짜 저장소·전달 대기열·Branch, 가짜 에이전트).
import test from 'node:test';
import { fakeJudge } from './card-judge-fake.mjs';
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
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-p429-'));
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 3000) { const t0 = Date.now(); while (!fn()) { if (Date.now() - t0 > ms) throw new Error('until: 시간 초과'); await tick(10); } }

// ---------- 가짜 판: 진짜 저장소·전달 대기열·Branch, 가짜 에이전트 ----------
async function board({ dir = tmp() } = {}) {
  const store = new Store(path.join(dir, 'board.db'));
  const ws = await workspaceOf(dir);
  if (!store.getWorkspace || !store.getWorkspace(ws.key)) try { store.insertWorkspace({ ...ws, createdAt: 1 }); } catch {}
  const cfg = { profile: 'dev', terminalSession: 'atrium-dev-p429test', port: 0, dataDir: dir, sessionsDir: path.join(dir, 'sessions'), inputQuietMs: 3000, submitConfirmMs: 3000, deliveryMaxWaitMs: 60000, submitRetries: 0 };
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

const TAIL_KO = ' (카드에서 먼저 고른 답, 방금 친 글이 더 나중)';

test('P429 되돌리기: 붙잡힌 답만 카드를 다시 열고, 되돌린 답은 다음 전달·터미널 턴 어디에도 실리지 않는다', async () => {
  const { b, add, busy, stop } = await board();
  const h = b.branch.handlers;
  try {
    const lead = add('lead'); const other = add('other');
    const c = ask(b, lead, { question: '그래프 안?', options: ['A안 유지', '다른 안 선택'], noWait: true });
    const r = h['decision.answer']({ id: c.id, answer: 'A안 유지' });
    assert.equal(r.held, true); assert.equal(r.undo, true, '붙잡힌 답은 되돌릴 수 있다고 알린다');
    const u = h['decision.undo']({ id: c.id });
    assert.equal(u.state, 'open');
    const d = b.store.getDecision(c.id);
    assert.equal(d.state, 'open'); assert.equal(d.answer, null); assert.equal(d.held, false);
    assert.equal(b.store.heldAnswers(lead.sessionId).length, 0);
    assert.ok(cardOf(b, c.id), '다시 열린 카드는 목록에 있다');
    assert.ok(events(b, 'decision_undo').some((e) => e.data.id === c.id && e.data.via === 'pc'));
    // 되돌린 답은 다음 전달(다른 세션의 atrium prompt)에 실리지 않는다
    await b.branch.dispatch('prompt', other, { name: 'lead', text: '다음 일' });
    await until(() => lead.texts.some((t) => t.endsWith('다음 일')));
    assert.ok(!lead.texts.some((t) => t.includes('A안 유지')), '되돌린 답은 보내지 않는다');
    // 터미널 글로 연 턴에도 실리지 않는다(ride_steer 없음)
    const nf = events(b, 'decision_flush').length;
    busy(lead);
    b.decisions.onHuman(lead.sessionId, 'terminal');
    assert.equal(events(b, 'decision_flush').length, nf);
    assert.ok(!dl(b, lead).some((x) => x.text.includes('A안 유지')));
  } finally { await stop(); }
});

test('P429 되돌리기는 세션에 아직 가지 않은 답만: 실려 간 답·곧바로 보낸 답·무시·열린 카드는 not_held, 없는 카드는 not_found', async () => {
  const { b, add, stop } = await board();
  const h = b.branch.handlers;
  try {
    const lead = add('lead'); const other = add('other');
    // 붙잡혔다가 다음 전달에 실려 감 → 되돌릴 수 없다
    const a = ask(b, lead, { question: '실려 갈 답?', noWait: true });
    assert.equal(h['decision.answer']({ id: a.id, answer: '예' }).undo, true);
    await b.branch.dispatch('prompt', other, { name: 'lead', text: '실어 갈 글' });
    await until(() => lead.texts.at(-1) === '[결정] 실려 갈 답? → 예\n\n실어 갈 글');
    assert.equal(err(() => h['decision.undo']({ id: a.id })).code, 'not_held');
    assert.equal(b.store.getDecision(a.id).state, 'answered', '보낸 답은 그대로');
    // 곧바로 보낸 답(now) → undo false, not_held
    const n = ask(b, lead, { question: '곧바로?', wait: true });
    const rn = h['decision.answer']({ id: n.id, answer: '예' });
    assert.ok(rn.deliveryId); assert.equal(rn.undo, false);
    assert.equal(err(() => h['decision.undo']({ id: n.id })).code, 'not_held');
    await until(() => dl(b, lead).every((x) => ['confirmed', 'unconfirmed'].includes(x.status)), 10000); // 곧바로 보낸 글이 다 간 뒤(뒤 답이 그 글에 실리지 않게)
    // 무시한 카드, 열린 카드, 없는 카드
    const g = ask(b, lead, { question: '무시?' });
    const o = ask(b, lead, { question: '열림?' });
    h['decision.ignore']({ id: g.id });
    assert.equal(err(() => h['decision.undo']({ id: g.id })).code, 'not_held');
    assert.equal(err(() => h['decision.undo']({ id: o.id })).code, 'not_held');
    assert.equal(err(() => h['decision.undo']({ id: 999999 })).code, 'not_found');
    // 확인 카드의 붙잡힌 결과도 되돌린다(같은 규칙)
    h['decision.ignore']({ id: o.id });
    const k = todo(b, lead, { text: '화면 확인', check: true });
    const rk = h['decision.check']({ id: k.id, ok: true });
    assert.equal(rk.held, true); assert.equal(rk.undo, true);
    h['decision.undo']({ id: k.id });
    assert.equal(b.store.getDecision(k.id).state, 'open'); assert.equal(b.store.heldAnswers(lead.sessionId).length, 0);
    // 기록만 하는 할 일(했음, --tell 없음)은 보낼 것이 없어 되돌리기가 없다
    const t = todo(b, lead, { text: '키 넣기' });
    assert.equal(h['decision.done']({ id: t.id }).undo, false);
    assert.equal(err(() => h['decision.undo']({ id: t.id })).code, 'not_held');
    // 실려 가는 중(전달이 실패해 다시 붙잡힘)이면 다시 되돌릴 수 있고, 되돌린 뒤 실패가 와도 다시 붙잡지 않는다
    const f = ask(b, lead, { question: '실패?', noWait: true }); h['decision.answer']({ id: f.id, answer: '예' });
    const send = b.queue.send;
    let release; const gate = new Promise((r) => { release = r; });
    b.queue.send = async () => { await gate; throw Object.assign(new Error('boom'), { code: 'boom' }); };
    const q = b.queue.enqueue(lead.sessionId, '실패할 글', { origin: { kind: 'agent' } });
    await until(() => events(b, 'decision_flush').some((e) => e.data.deliveryId === q.deliveryId), 10000);
    assert.equal(err(() => h['decision.undo']({ id: f.id })).code, 'not_held', '실려 가는 중에는 되돌릴 수 없다');
    release();
    await until(() => b.store.getDelivery(q.deliveryId).status === 'failed', 10000);
    b.queue.send = send;
    await until(() => b.store.heldAnswers(lead.sessionId).length === 1);
    h['decision.undo']({ id: f.id });
    assert.equal(b.store.heldAnswers(lead.sessionId).length, 0);
    const n1 = dl(b, lead).length;
    b.queue.enqueue(lead.sessionId, '그다음 글', { origin: { kind: 'agent' } });
    await until(() => lead.texts.at(-1) === '그다음 글', 10000);
    assert.equal(dl(b, lead).length, n1 + 1);
  } finally { await stop(); }
});

test('P429 터미널 글로 연 턴에 실려 가는 답(ride_steer)은 먼저 고른 답이라고 적고, 다음 전달 앞에 붙는 답은 그대로', async () => {
  const { b, add, busy, stop } = await board();
  const h = b.branch.handlers;
  try {
    const lead = add('lead'); const other = add('other');
    const c = ask(b, lead, { question: '그래프 안?', options: ['A안 유지', '다른 안 선택'], noWait: true });
    h['decision.answer']({ id: c.id, answer: 'A안 유지' });
    b.queue.inspect = async () => ({ box: 'empty' });
    busy(lead);
    const n0 = b.sent.length;
    b.decisions.onHuman(lead.sessionId, 'terminal');
    assert.equal(events(b, 'decision_flush').at(-1).data.why, 'ride_steer');
    await until(() => b.sent.length > n0);
    assert.equal(b.sent.at(-1).text, '[결정] 그래프 안? → A안 유지' + TAIL_KO);
    b.queue.inspect = null;
    await until(() => deriveState(lead.rt).state === 'ready', 4000);
    // 다음 전달 앞(attachFront)은 사람 글보다 먼저 들어가니 표시가 없다
    const d = ask(b, lead, { question: '둘째?', noWait: true }); h['decision.answer']({ id: d.id, answer: '예' });
    await b.branch.dispatch('prompt', other, { name: 'lead', text: '이 일' });
    await until(() => lead.texts.at(-1) === '[결정] 둘째? → 예\n\n이 일');
    // 영어 세션의 표시
    assert.equal(TEXTS.en['ride.earlier'], ' (chosen on a card before the text just typed)');
    assert.equal(TEXTS.ko['ride.earlier'], TAIL_KO);
  } finally { await stop(); }
});

test('P429 불변식: 사람이 터미널에 친 글은 어느 보기의 답으로도 바뀌지 않는다(열린 자동 카드는 답 없이 닫히고, 이미 고른 답은 고른 그대로)', async () => {
  const { b, add, busy, stop } = await board();
  const h = b.branch.handlers;
  try {
    const lead = add('lead');
    b.clock = Date.now();
    const [open] = b.decisions.autoCards(lead, [{ kind: 'decide', question: '그래프 안을 정하기', options: ['A안 유지', '다른 안 선택'] }]);
    assert.ok(open && open.auto);
    b.clock += 60_000;
    const n0 = dl(b, lead).length;
    assert.equal(b.decisions.onHuman(lead.sessionId, 'terminal', { text: 'A안 유지' }), 1, '보기 글 그대로면 규칙으로 닫는다');
    const x = b.store.getDecision(open.id);
    assert.equal(x.state, 'answered'); assert.equal(x.via, 'session'); assert.equal(x.answer, null, '보기를 고르지 않는다');
    assert.equal(x.held, false);
    assert.equal(dl(b, lead).length, n0, '에이전트에게 아무것도 보내지 않는다');
    // 손 결정 카드(터미널 글이 닫음)도 답이 없다
    const hand = ask(b, lead, { question: '손 카드?', options: ['예', '아니오'] });
    b.clock += 60_000;
    const judge = fakeJudge(b); b.decisions.onHuman(lead.sessionId, 'terminal', { text: '응 그 카드대로 해' });
    await until(() => b.store.getDecision(hand.id).state !== 'open'); judge.off();
    const y = b.store.getDecision(hand.id);
    assert.equal(y.via, 'terminal'); assert.equal(y.answer, null);
    // 이미 카드에서 고른 답은 사람 글로 바뀌지 않고 고른 그대로 간다
    const [auto2] = b.decisions.autoCards(lead, [{ kind: 'decide', question: '다시 정하기', options: ['A안 유지', '다른 안 선택'] }]);
    h['decision.answer']({ id: auto2.id, answer: '다른 안 선택', timing: 'next' });
    b.clock += 60_000;
    b.queue.inspect = async () => ({ box: 'empty' });
    busy(lead);
    const n1 = b.sent.length;
    b.decisions.onHuman(lead.sessionId, 'terminal');
    await until(() => b.sent.length > n1);
    assert.equal(b.sent.at(-1).text, '[결정] 다시 정하기 → 다른 안 선택' + TAIL_KO);
    assert.equal(b.store.getDecision(auto2.id).answer, '다른 안 선택');
    b.queue.inspect = null;
  } finally { await stop(); }
});
