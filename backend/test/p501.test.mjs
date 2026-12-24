// P501 단위 시험: 판이 레인 관리자를 깨운다(lane-drive.mjs). 진행 깨우기(사람의 바뀜·확인된 합침), 깨우지 않는 때, 멈춤 재촉·멈춤 알림, 안전망,
// 판이 깨운 것은 진행이 아님, 관리자 없음 카드, 끈 레인·옛 DB 그대로, 다시 켜도 같음, 옛 사고(P369·P306) 불변식, 레인 카드(openAll·guard.act).
// 진짜 저장소·전달 대기열·Branch, 가짜 에이전트(p306 시험의 틀). herdr·hc와 claude 없이 돈다. 시간은 laneDrive 옵션으로 줄인다.
import './lang-ko.mjs'; // P513: 옛 한국어 단언은 ko 세션 env로(맨 먼저)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { execFile, execFileSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { Store } from '../src/store.mjs';
import { newRuntime, applyHook, applyTermStatus, deriveState } from '../src/state.mjs';
import { workspaceOf } from '../src/git.mjs';
import { DeliveryQueue } from '../src/delivery.mjs';
import { Branch } from '../src/branch.mjs';
import { parsePlanArgs, writeLines, showLines } from '../src/plan-cli.mjs';
import { LaneDrive, LANE_SID, isLaneCard, progressSig, openWork, driveLine, wakeText, laneCardText } from '../src/lane-drive.mjs';
import { ResourceGuard } from '../src/resource-guard.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-p501-'));
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 3000) { const t0 = Date.now(); while (!fn()) { if (Date.now() - t0 > ms) throw new Error('until: 시간 초과'); await tick(10); } }

// ---------- 가짜 판: 진짜 저장소·전달 대기열·Branch, 가짜 에이전트 ----------
async function board({ dir = tmp(), drive = {} } = {}) {
  const store = new Store(path.join(dir, 'board.db'));
  const ws = await workspaceOf(dir);
  if (!store.getWorkspace || !store.getWorkspace(ws.key)) try { store.insertWorkspace({ ...ws, createdAt: 1 }); } catch {}
  const cfg = { profile: 'dev', terminalSession: 'atrium-dev-p501test', port: 0, dataDir: dir, sessionsDir: path.join(dir, 'sessions'), inputQuietMs: 3000, submitConfirmMs: 3000, deliveryMaxWaitMs: 60000, submitRetries: 0 };
  const b = {
    features: { settings: { get: () => ({ language: 'ko' }) } }, // P513: 옛 한국어 단언은 ko 판으로(en 단언은 p513 시험)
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
  b.branch = new Branch(b, { readyWaitMs: 30, submitWaitMs: 10, noticeBatchMs: 20, verbs: { pollMs: 15, settleMs: 800, turnGraceMs: 300, answerGraceMs: 200 }, laneDrive: { wakeMs: 150, nudgeMs: 60_000, tickMs: 100, pokeMs: 10, cap: 8, stallGraceMs: 30, ...drive } });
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
  return { b, dir, ws, add, busy, rest, stop: async () => { b.stopped = true; b.laneDrive.stop(); b.queue.stop(); b.branch.notices.stop(); await tick(400); store.close(); } };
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




// ---------- P501 ----------
const WAKE = (t) => t.startsWith('[Atrium]') && (t.includes('쉬는 동안 레인이 바뀌었다') || t.includes('진행 없이 쉬는 레인'));
const wakes = (s) => s.texts.filter(WAKE);
const H = (b) => b.plans.handlers();
const evs = (b, kind) => b.store.db.prepare('SELECT * FROM events WHERE kind = ?').all(kind).map((e) => JSON.parse(e.data));
// 관리자와 레인 하나(M1: 항목 둘, head)
async function lane(B, { name = '수집', lead = null, items = ['첫째', '둘째'] } = {}) {
  const l = lead || B.add('lead');
  const v = B.b.plans.verb(l, { action: 'new', name });
  B.b.plans.verb(l, { action: 'op', plan: v.plan.no, ops: [{ op: 'ms', code: 'M1', title: '하나' }, ...items.map((t) => ({ op: 'itemAdd', ms: 'M1', text: t }))] });
  return { lead: l, planId: v.plan.planId, no: v.plan.no };
}
const check = (B, planId, ids, undo = false) => H(B.b)['plan.op']({ planId, op: { op: undo ? 'uncheck' : 'check', ids } }, null);
const cards = (B) => B.b.decisions.openAll().filter(isLaneCard);

test('P501 순수: 서명은 판의 값(rev·바뀜 기록·깨운 수)을 넣지 않고, 체크·일 상태·일 수·마일스톤·레인 상태로 바뀐다', () => {
  const doc = { focus: 'M1', milestones: [{ code: 'M1', state: 'open', items: [{ id: 'M1.1', who: 'head', done: false }, { id: 'M1.2', who: 'user', done: false }] }], metrics: [] };
  const r = { status: 'active', rev: 3, doc };
  const s0 = progressSig(r, {});
  assert.equal(progressSig({ ...r, rev: 9, updatedAt: 5 }, {}), s0);
  assert.notEqual(progressSig({ ...r, status: 'paused' }, {}), s0);
  assert.notEqual(progressSig(r, { 'M1.1': { state: 'assigned', units: [1] } }), s0);
  assert.notEqual(progressSig(r, { 'M1.1': { state: 'assigned', units: [1, 2] } }), progressSig(r, { 'M1.1': { state: 'assigned', units: [1] } }));
  const d2 = structuredClone(doc); d2.milestones[0].items[0].done = true;
  assert.notEqual(progressSig({ ...r, doc: d2 }, {}), s0);
  assert.deepEqual(openWork(doc).head, ['M1.1'], 'user 항목은 재촉 대상이 아니다');
  assert.equal(openWork(d2).any, false);
  const d3 = structuredClone(d2); d3.milestones[0].items[1].done = true;
  assert.equal(openWork(d3).focusDone, true, 'focus가 모두 체크됐는데 닫히지 않음');
  assert.equal(driveLine({ name: '수집', human: ['M2.4 체크'], focus: { code: 'M2', done: 4, total: 7 } }), '[목표] 수집 M2.4 체크(사용자) · M2 4/7', '사람의 바뀜만이면 P306 줄과 같은 꼴');
  assert.equal(driveLine({ name: '수집', human: ['M2.4 체크'], work: ['M2.3 @w1 병합됨'], focus: null }), '[목표] 수집 M2.4 체크(사용자), M2.3 @w1 병합됨');
  assert.equal(laneCardText({ no: 2, name: '결제', why: 'no_progress', open: 2, owner: 'lead', idleMin: 25 }, 'ko'), '레인 #2 결제: 25분째 진행 없이 멈췄습니다. 관리자(@lead)를 한 번 재촉했지만 바뀐 것이 없습니다. 열린 항목 2개');
  assert.match(laneCardText({ no: 1, name: '문서', why: 'cap', open: 2, owner: 'lead', cap: 8 }, 'ko'), /^레인 #1 문서: 깨우기 상한에 닿았습니다\./);
  assert.match(laneCardText({ no: 3, name: '배송', why: 'orphan', open: 2, owner: 'lead' }, 'ko'), /^레인 #3 배송: 관리자 세션이 닫혔습니다\(@lead\)\./);
  assert.match(laneCardText({ no: 2, name: '수집', why: 'orphan', open: 3, owner: 'lead' }, 'en'), /^Lane #2 수집: the manager session was closed \(@lead\)/);
  assert.match(laneCardText({ no: 2, name: '수집', why: 'no_progress', open: 3, owner: 'lead', idleMin: 12 }, 'en'), /^Lane #2 수집: no progress for 12 min\./);
  assert.match(laneCardText({ no: 2, name: '수집', why: 'cap', open: 3, owner: 'lead', cap: 8 }, 'en'), /8 times in a row/);
  const w = wakeText([{ no: 1, name: '수집', why: 'progress', bits: ['M1.1 체크(사용자)'], open: 1, focus: { code: 'M1', done: 1, total: 2 } }]);
  assert.ok(w.startsWith('[Atrium] 네가 쉬는 동안 레인이 바뀌었다.'));
  assert.match(w, /--item <ID>/); assert.match(w, /atrium plan check <ID>/); assert.match(w, /atrium guide lane/); // P504: "할 수 있는 것"은 가장 흔한 둘만 두고 나머지(ms --done·ask·paused)는 안내로
});

test('P501 C1 진행 깨우기(사람 체크): 관리자가 쉬면 1분(시험 150ms) 뒤 한 글, 한 번만, 이벤트 lane_wake progress', async () => {
  const B = await board();
  try {
    const { lead, planId } = await lane(B);
    assert.equal(B.b.store.getPlan(planId).drive, true, '새 레인은 깨우기 켬');
    await tick(400); // 관리자가 오래 쉬었어도
    const t0 = Date.now();
    await check(B, planId, ['M1.1']);
    await tick(40); await check(B, planId, ['M1.2']); await check(B, planId, ['M1.2'], true); // 잇단 바뀜은 한 글로
    await until(() => wakes(lead).length === 1);
    assert.ok(Date.now() - t0 >= 150, '첫 바뀜에서 wakeMs 뒤에 깨운다: ' + (Date.now() - t0));
    const t = wakes(lead)[0];
    assert.match(t, /레인 #1 수집: M1\.1 체크\(사용자\), M1\.2 체크 풂\(사용자\) · 열린 항목 1 · focus M1 1\/2/);
    await tick(600);
    assert.equal(wakes(lead).length, 1, '같은 바뀜으로 두 번 깨우지 않는다');
    const e = evs(B.b, 'lane_wake'); assert.equal(e.length, 1); assert.equal(e[0].why, 'progress'); assert.equal(e[0].wakes, 1);
  } finally { await B.stop(); }
});

test('P501 C1 진행 깨우기(확인된 합침): merged만 모으고 보고됨은 모으지 않는다', async () => {
  const B = await board();
  try {
    const { lead, planId } = await lane(B);
    const w = B.add('w1');
    const st = B.b.store;
    const mk = (id, extra = {}) => st.insertUnit({ id, from: lead.sessionId, to: w.sessionId, origin: 'child', spec: 'x', status: 'done', createdAt: Date.now(), closedAt: Date.now(), ...extra });
    mk('u1'); st.addUnitLane({ unitId: 'u1', planId, item: 'M1.1' });
    B.b.laneWork.touch('u1'); // 보고됨(done ok, 합치기 일 없음)
    await tick(500);
    assert.equal(wakes(lead).length, 0, '보고됨은 done 알림으로 이미 간다');
    mk('u2'); st.addUnitLane({ unitId: 'u2', planId, item: 'M1.2' });
    st.insertUnit({ id: 'm2', from: lead.sessionId, to: '', origin: 'merge', spec: 'merge', status: 'done', createdAt: Date.now(), closedAt: Date.now(), source: 'u2', meta: { merged: { contains: true } } });
    B.b.laneWork.touch('u2');
    await until(() => wakes(lead).length === 1);
    assert.match(wakes(lead)[0], /M1\.2 @w1 병합됨/);
    assert.ok(!wakes(lead)[0].includes('M1.1 @w1 보고됨'));
  } finally { await B.stop(); }
});

test('P501 C1 관리자 하나에 레인 둘: 레인마다 한 줄인 한 글, --plan 힌트', async () => {
  const B = await board();
  try {
    const { lead, planId } = await lane(B);
    const b2 = await lane(B, { name: '정리', lead });
    await check(B, planId, ['M1.1']); await check(B, b2.planId, ['M1.2']);
    await until(() => wakes(lead).length >= 1);
    await tick(400);
    assert.equal(wakes(lead).length, 1);
    assert.match(wakes(lead)[0], /레인 #1 수집: M1\.1 체크/); assert.match(wakes(lead)[0], /레인 #2 정리: M1\.2 체크/);
    assert.match(wakes(lead)[0], /--plan <번호>/);
  } finally { await B.stop(); }
});

test('P501 C2 깨우지 않는 때 1: 레인이 진행이 아님(멈춤이면 모인 것도 버린다)', async () => {
  const B = await board();
  try {
    const { lead, planId } = await lane(B);
    await H(B.b)['plan.status']({ planId, status: 'paused' }, null);
    await check(B, planId, ['M1.1']);
    await tick(600);
    assert.equal(wakes(lead).length, 0);
    await H(B.b)['plan.status']({ planId, status: 'active' }, null);
    await until(() => wakes(lead).length === 1);
    assert.match(wakes(lead)[0], /상태 paused → active/, '사람이 다시 켠 것은 알린다');
    assert.ok(!wakes(lead)[0].includes('M1.1 체크'), '멈춘 동안의 바뀜은 버렸다');
  } finally { await B.stop(); }
});

test('P501 C2 깨우지 않는 때 2: 깨우기를 끈 레인(지금의 P306 메모리 길 그대로)', async () => {
  const B = await board();
  try {
    const { lead, planId } = await lane(B);
    const r = await H(B.b)['plan.drive']({ planId, on: false }, null);
    assert.equal(r.plan.drive, false);
    await check(B, planId, ['M1.1']);
    await tick(600);
    assert.equal(wakes(lead).length, 0);
    assert.equal(B.b.planNotes.pendingCount(lead.sessionId), 1, '끈 레인은 P306 메모리에 모인다');
    assert.equal(B.b.planNotes.attach(lead.sessionId, 'dz'), '[목표] 수집 M1.1 체크(사용자) · M1 1/2');
  } finally { await B.stop(); }
});

test('P501 C2 깨우지 않는 때 3: 관리자가 일하는 중(끝나면 깨운다)', async () => {
  const B = await board();
  try {
    const { lead, planId } = await lane(B);
    B.busy(lead);
    await check(B, planId, ['M1.1']);
    await tick(500);
    assert.equal(wakes(lead).length, 0);
    B.rest(lead);
    await until(() => wakes(lead).length === 1);
  } finally { await B.stop(); }
});

test('P501 C2 깨우지 않는 때 4: 사람을 기다림(응답 필요, 답을 기다리는 카드·자동 카드, 하위 질문 창). 나중에 카드는 막지 않는다', async () => {
  const B = await board();
  try {
    const { lead, planId } = await lane(B);
    const D = B.b.decisions.store();
    const LD = B.b.laneDrive;
    lead.rt.pendingAsk = { kind: 'question', questions: [{ question: 'q?', options: ['a', 'b'] }] }; B.b.broadcastSession(lead);
    assert.equal(LD.blockedWhy(lead.sessionId), 'human');
    lead.rt.pendingAsk = null; B.b.broadcastSession(lead);
    const auto = D.addDecision({ sessionId: lead.sessionId, name: 'lead', question: '이대로 갈까요?', options: [], createdAt: Date.now(), auto: true });
    assert.equal(LD.blockedWhy(lead.sessionId), 'card', '자동 결정 카드도 사람의 답을 기다린다');
    D.endDecision(auto.id, { state: 'ignored', via: 'pc' });
    const chk = D.addDecision({ sessionId: lead.sessionId, name: 'lead', question: '확인', options: [], createdAt: Date.now(), kind: 'check' });
    assert.equal(LD.blockedWhy(lead.sessionId), 'card');
    D.endDecision(chk.id, { state: 'ignored', via: 'pc' });
    D.addDecision({ sessionId: lead.sessionId, name: 'lead', question: '나중', options: [], createdAt: Date.now(), kind: 'later', cond: '언젠가' });
    D.addDecision({ sessionId: lead.sessionId, name: 'lead', question: '실행', options: [], createdAt: Date.now(), kind: 'do' });
    assert.equal(LD.blockedWhy(lead.sessionId), null, '나중에·--tell 없는 실행 카드는 막지 않는다');
    const w = B.add('w1');
    w.rt.askRoute = { key: 'k', parentId: lead.sessionId, since: Date.now(), escalated: null };
    assert.equal(LD.blockedWhy(lead.sessionId), 'child_ask');
    await check(B, planId, ['M1.1']);
    await tick(500);
    assert.equal(wakes(lead).length, 0);
    w.rt.askRoute = null; LD.poke();
    await until(() => wakes(lead).length === 1);
  } finally { await B.stop(); }
});

test('P501 C2 깨우지 않는 때 5: 관리자가 맡긴 일이 돎(레인과 이어지지 않은 일·병합 일도)', async () => {
  const B = await board();
  try {
    const { lead, planId } = await lane(B);
    const w = B.add('w1');
    B.b.store.insertUnit({ id: 'ux', from: lead.sessionId, to: w.sessionId, origin: 'child', spec: 'x', status: 'open', createdAt: Date.now() });
    assert.equal(B.b.laneDrive.blockedWhy(lead.sessionId), 'units');
    await check(B, planId, ['M1.1']);
    await tick(500);
    assert.equal(wakes(lead).length, 0);
    B.b.store.updateUnit('ux', { status: 'done', closedAt: Date.now() });
    B.b.store.insertUnit({ id: 'mx', from: lead.sessionId, to: '', origin: 'merge', spec: 'm', status: 'open', createdAt: Date.now(), source: 'ux' });
    B.b.laneDrive.poke(); await tick(400);
    assert.equal(wakes(lead).length, 0, '열린 병합 일');
    B.b.store.updateUnit('mx', { status: 'done', closedAt: Date.now() });
    B.b.laneDrive.poke();
    await until(() => wakes(lead).length === 1);
  } finally { await B.stop(); }
});

test('P501 C2 깨우지 않는 때 6: 관리자에게 줄 선 전달이 있음', async () => {
  const B = await board();
  try {
    const { lead, planId } = await lane(B);
    const pend = B.b.queue.pending.bind(B.b.queue);
    B.b.queue.pending = (sid) => (sid === lead.sessionId ? 1 : pend(sid));
    assert.equal(B.b.laneDrive.blockedWhy(lead.sessionId), 'queued');
    await check(B, planId, ['M1.1']);
    await tick(500);
    assert.equal(wakes(lead).length, 0);
    B.b.queue.pending = pend; B.b.laneDrive.poke();
    await until(() => wakes(lead).length === 1);
  } finally { await B.stop(); }
});

test('P501 C2 깨우지 않는 때 7: 관리자가 닫힘(깨우지 않고 관리자 없음 카드)', async () => {
  const B = await board();
  try {
    const { lead, planId } = await lane(B);
    await check(B, planId, ['M1.1']);
    B.b.closeSession(lead, 'user');
    await tick(600);
    assert.equal(wakes(lead).length, 0);
    assert.equal(cards(B).length, 1); assert.equal(cards(B)[0].guard.why, 'orphan');
  } finally { await B.stop(); }
});

test('P501 C3·C5 멈춤 재촉은 서명마다 한 번, 그 뒤 턴 끝에 서명이 그대로면 카드 한 장과 stalled, 더 깨우지 않는다. 서명이 바뀌면 풀린다', async () => {
  const B = await board({ drive: { nudgeMs: 250 } });
  try {
    const { lead, planId } = await lane(B);
    await until(() => wakes(lead).length === 1, 4000);
    assert.match(wakes(lead)[0], /진행 없이 쉬는 레인이 있다/); assert.match(wakes(lead)[0], /남은 항목 M1\.1, M1\.2/);
    await until(() => !!B.b.plans.view(B.b.store.getPlan(planId)).stalled, 3000);
    const v = B.b.plans.view(B.b.store.getPlan(planId));
    assert.equal(v.stalled.why, 'no_progress');
    assert.equal(cards(B).length, 1); assert.equal(cards(B)[0].guard.why, 'no_progress'); assert.equal(cards(B)[0].sessionId, LANE_SID);
    // C5: 관리자가 아무것도 바꾸지 않고 턴을 끝내는 것을 되풀이해도 다시 깨우지 않는다
    for (let i = 0; i < 3; i++) { B.busy(lead); await tick(30); B.rest(lead); await tick(300); }
    assert.equal(wakes(lead).length, 1, '판이 깨운 것은 진행이 아니다');
    assert.equal(cards(B).length, 1, '카드는 한 장');
    assert.equal(evs(B.b, 'lane_stall').length, 1);
    // 서명이 바뀐다(사람이 체크) → 풀리고 카드는 닫힌다. 모인 바뀜으로 진행 깨우기
    await check(B, planId, ['M1.1']);
    await until(() => !B.b.plans.view(B.b.store.getPlan(planId)).stalled);
    assert.equal(cards(B).length, 0);
    await until(() => wakes(lead).length === 2);
    assert.match(wakes(lead)[1], /M1\.1 체크\(사용자\)/);
  } finally { await B.stop(); }
});

test('P501 C3 사람이 관리자에게 글을 보내면 멈춤이 풀리고 다음 멈춤 때 다시 한 번 재촉할 수 있다', async () => {
  const B = await board({ drive: { nudgeMs: 250 } });
  try {
    const { lead, planId } = await lane(B);
    await until(() => !!B.b.plans.view(B.b.store.getPlan(planId)).stalled, 4000);
    B.b.decisions.onHuman(lead.sessionId, 'bar');
    assert.equal(B.b.plans.view(B.b.store.getPlan(planId)).stalled, null);
    assert.equal(cards(B).length, 0);
    await until(() => wakes(lead).length === 2, 4000);
  } finally { await B.stop(); }
});

// 확인된 합침 하나(관리자가 맡긴 일 → 합치기 일 done, merged). 사람 입력이 아니다
function merged(B, lead, planId, item, k) {
  const st = B.b.store; const w = B.b.sessions.get(B.wId) || (B.wId = B.add('w' + k).sessionId, B.b.sessions.get(B.wId));
  st.insertUnit({ id: 'u' + k, from: lead.sessionId, to: w.sessionId, origin: 'child', spec: 'x', status: 'done', createdAt: Date.now(), closedAt: Date.now() });
  st.addUnitLane({ unitId: 'u' + k, planId, item });
  st.insertUnit({ id: 'mu' + k, from: lead.sessionId, to: '', origin: 'merge', spec: 'm', status: 'done', createdAt: Date.now(), closedAt: Date.now(), source: 'u' + k, meta: { merged: { contains: true } } });
  B.b.laneWork.touch('u' + k);
}
test('P501 C4 안전망: 사람 입력 없이 연속 cap번 깨웠으면 stalled cap과 카드, 사람 글이 오면 0으로', async () => {
  const B = await board({ drive: { cap: 3, wakeMs: 60 } });
  try {
    const { lead, planId } = await lane(B, { items: ['a', 'b', 'c', 'd', 'e'] });
    const idle = () => until(() => deriveState(lead.rt).state === 'ready' && B.b.queue.pending(lead.sessionId) === 0);
    for (let i = 1; i <= 3; i++) { merged(B, lead, planId, 'M1.' + i, i); await until(() => wakes(lead).length === i); await idle(); await tick(50); }
    merged(B, lead, planId, 'M1.4', 4);
    await until(() => !!B.b.plans.view(B.b.store.getPlan(planId)).stalled);
    assert.equal(B.b.plans.view(B.b.store.getPlan(planId)).stalled.why, 'cap');
    await tick(300);
    assert.equal(wakes(lead).length, 3);
    assert.equal(cards(B).length, 1); assert.equal(cards(B)[0].guard.why, 'cap');
    assert.equal(B.b.store.getMeta('laneWakes')[lead.sessionId], 3);
    B.b.decisions.onHuman(lead.sessionId, 'terminal');
    assert.equal((B.b.store.getMeta('laneWakes') || {})[lead.sessionId], undefined);
    assert.equal(cards(B).length, 0);
    await until(() => wakes(lead).length === 4, 3000);
    assert.match(wakes(lead)[3], /M1\.4 @w\d 병합됨/);
  } finally { await B.stop(); }
});

test('P501 지시 6: 사람이 레인을 고친 것도 사람 입력이다(연속 깨운 수 0): 사람 체크 다섯 번은 cap 3에 닿지 않는다', async () => {
  const B = await board({ drive: { cap: 3, wakeMs: 60 } });
  try {
    const { lead, planId } = await lane(B, { items: ['a', 'b', 'c', 'd', 'e'] });
    for (let i = 1; i <= 5; i++) { await check(B, planId, ['M1.' + i]); await until(() => wakes(lead).length === i); await until(() => deriveState(lead.rt).state === 'ready' && B.b.queue.pending(lead.sessionId) === 0); await tick(50); }
    assert.equal(B.b.plans.view(B.b.store.getPlan(planId)).stalled, null);
    assert.equal(cards(B).length, 0);
    assert.ok(((B.b.store.getMeta('laneWakes') || {})[lead.sessionId] || 0) <= 1);
  } finally { await B.stop(); }
});

test('P501 C6 관리자 없음 카드는 레인마다 한 번, 같은 세션이 돌아오거나 관리자가 바뀌면 닫힌다', async () => {
  const B = await board();
  try {
    const { lead, planId } = await lane(B);
    B.b.sessions.delete(lead.sessionId); B.b.store.updateSession(lead.sessionId, { closedAt: Date.now() }); B.b.laneDrive.poke();
    await until(() => cards(B).length === 1);
    for (let i = 0; i < 3; i++) { B.b.laneDrive.poke(); await tick(80); }
    assert.equal(cards(B).length, 1); assert.equal(evs(B.b, 'lane_orphan').length, 1);
    B.b.sessions.set(lead.sessionId, lead); B.b.store.updateSession(lead.sessionId, { closedAt: null }); B.b.laneDrive.poke(); // 되살림(같은 세션 ID)
    await until(() => cards(B).length === 0);
    B.b.closeSession(lead, 'user');
    await until(() => cards(B).length === 1);
    const l2 = B.add('lead2');
    await H(B.b)['plan.owner']({ planId, session: 'lead2' }, null);
    await until(() => cards(B).length === 0);
    // owner null(사람이 관리자를 뺌)은 카드를 띄우지 않는다
    await H(B.b)['plan.owner']({ planId, session: null }, null);
    await tick(300);
    assert.equal(cards(B).length, 0);
    assert.ok(l2);
  } finally { await B.stop(); }
});

test('P501 C7 옛 판 DB의 레인은 깨우기 끔(drive 열 NULL), 새 레인은 켬', async () => {
  const dir = tmp(); const file = path.join(dir, 'board.db');
  const db = new DatabaseSync(file);
  db.exec("CREATE TABLE plans (plan_id INTEGER PRIMARY KEY AUTOINCREMENT, ws_key TEXT NOT NULL, no INTEGER NOT NULL, name TEXT NOT NULL, status TEXT NOT NULL, doc TEXT NOT NULL, rev INTEGER NOT NULL, owner_session TEXT, created_by TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, updated_by TEXT, deleted_at INTEGER) STRICT;");
  db.prepare('INSERT INTO plans (ws_key, no, name, status, doc, rev, created_at, updated_at) VALUES (?, 1, ?, ?, ?, 1, 1, 1)').run('w', '옛 레인', 'active', JSON.stringify({ goal: null, metrics: [], milestones: [], focus: null }));
  db.close();
  const st = new Store(file);
  try {
    assert.equal(st.getPlan(1).drive, false);
    const n = st.createPlan({ wsKey: 'w', name: '새 레인', doc: { goal: null, metrics: [], milestones: [], focus: null }, at: 2 });
    assert.equal(n.drive, true);
  } finally { st.close(); }
});

test('P501 C7 끈 레인은 알림 글·때가 고치기 전(P306)과 같다: 다음 메시지에 실리는 줄 바이트, 마일스톤 모두 체크면 곧바로, 판 기록에 아무것도 없음', async () => {
  const B = await board();
  try {
    const { lead, planId } = await lane(B);
    await H(B.b)['plan.drive']({ planId, on: false }, null);
    const r = await check(B, planId, ['M1.1']);
    assert.deepEqual(r.note, { sent: false, queued: true, why: 'next' });
    await check(B, planId, ['M1.2']);
    await until(() => lead.texts.some((x) => x.startsWith('[목표]')));
    assert.equal(lead.texts.find((x) => x.startsWith('[목표]')), '[목표] 수집 M1.1 체크, M1.2 체크(사용자) · M1 2/2');
    assert.equal(((B.b.store.getPlanDrive(planId) || { pending: { human: [] } }).pending.human || []).length, 0, '끈 레인의 줄은 판 기록에 모이지 않는다');
    await tick(400);
    assert.equal(wakes(lead).length, 0);
  } finally { await B.stop(); }
});

test('P501 C8 판을 다시 켜도 모인 바뀜·서명·세기·멈춤 표시가 같다', async () => {
  const dir = tmp();
  const B = await board({ dir, drive: { wakeMs: 60_000 } });
  let planId, leadId;
  try {
    const x = await lane(B); planId = x.planId; leadId = x.lead.sessionId;
    await check(B, planId, ['M1.1']);
    const LD = B.b.laneDrive;
    const row = LD.row(planId); row.nudgeSig = 'abc'; row.nudgeAt = 5; row.stalled = { since: 7, why: 'no_progress', sig: 'abc', card: null }; LD.save(planId, row);
    LD.setWakes(leadId, 4);
  } finally { await B.stop(); }
  const st = new Store(path.join(dir, 'board.db'));
  try {
    const row = st.getPlanDrive(planId);
    assert.deepEqual(row.pending.human, [['chk:M1.1', 'M1.1 체크']]);
    assert.equal(row.nudgeSig, 'abc'); assert.equal(row.nudgeAt, 5); assert.equal(row.stalled.why, 'no_progress');
    assert.equal(st.getMeta('laneWakes')[leadId], 4);
    const LD2 = new LaneDrive({ store: st, sessions: new Map(), log: () => {} }, { tickMs: 60_000 });
    assert.deepEqual(LD2.viewOf(st.getPlan(planId)), { drive: true, stalled: { since: 7, why: 'no_progress' } });
    LD2.stop();
  } finally { st.close(); }
});

test('P501 C9 판정은 전달 → 세션 방송 → 판정으로 되돌아 들어가지 않는다(P369): 같은 때의 이벤트 수백 개에 글은 한 번', async () => {
  const B = await board();
  try {
    const { lead, planId } = await lane(B);
    const LD = B.b.laneDrive;
    let n = 0; const ev = LD.evaluate.bind(LD); LD.evaluate = () => { n++; return ev(); };
    await check(B, planId, ['M1.1']);
    const n0 = n;
    for (let i = 0; i < 300; i++) { B.b.broadcastSession(lead); B.b.queue.emit('delivery', { deliveryId: 'dfake' + i, sessionId: lead.sessionId, status: 'confirmed' }); LD.poke(); }
    assert.equal(n, n0, '이벤트 안에서 판정을 부르지 않는다');
    await until(() => wakes(lead).length === 1);
    await tick(500);
    assert.equal(wakes(lead).length, 1);
    assert.ok(n - n0 < 40, '판정 수는 이벤트 수가 아니라 시계로 정해진다: ' + (n - n0));
  } finally { await B.stop(); }
});

test('P501 C9 모인 줄은 한 번만 가고 실린 전달이 실패·취소되면 되돌린다(P306), 깨우는 글이 실패해도 되돌린다', async () => {
  const B = await board({ drive: { wakeMs: 60_000 } });
  try {
    const { lead, planId } = await lane(B);
    await check(B, planId, ['M1.1']);
    const PN = B.b.planNotes;
    assert.equal(PN.attach(lead.sessionId, 'dx1'), '[목표] 수집 M1.1 체크(사용자) · M1 1/2');
    assert.equal(PN.attach(lead.sessionId, 'dx2'), null, '한 번만 간다');
    PN.onDelivery({ deliveryId: 'dx1', sessionId: lead.sessionId, status: 'cancelled' });
    assert.equal(PN.attach(lead.sessionId, 'dx3'), '[목표] 수집 M1.1 체크(사용자) · M1 1/2', '취소되면 되돌린다');
    PN.onDelivery({ deliveryId: 'dx3', sessionId: lead.sessionId, status: 'confirmed' });
    assert.equal(PN.attach(lead.sessionId, 'dx4'), null);
    // 깨우는 글이 실패하면 모인 것과 재촉 서명을 되돌린다
    await check(B, planId, ['M1.2']);
    const LD = B.b.laneDrive;
    const want = [{ r: B.b.store.getPlan(planId), row: LD.row(planId), sig: 's', why: 'progress' }];
    const d = LD.wake(lead.sessionId, want);
    assert.equal(LD.row(planId).pending.human.length, 0);
    LD.onDelivery({ deliveryId: d.deliveryId, sessionId: lead.sessionId, status: 'failed' });
    assert.equal(LD.row(planId).pending.human.length, 1);
  } finally { await B.stop(); }
});

test('P501 관리자가 바뀌면 모인 바뀜이 레인을 따라가고, 멈춤·끝·보관이면 버린다', async () => {
  const B = await board({ drive: { wakeMs: 60_000 } });
  try {
    const { lead, planId } = await lane(B);
    const l2 = B.add('lead2');
    await check(B, planId, ['M1.1']);
    await H(B.b)['plan.owner']({ planId, session: 'lead2' }, null);
    assert.equal(B.b.planNotes.attach(lead.sessionId, 'q1'), null, '옛 관리자에게는 없다');
    assert.equal(B.b.planNotes.attach(l2.sessionId, 'q2'), '[목표] 수집 M1.1 체크, 관리자 @lead → @lead2(사용자) · M1 1/2');
    await check(B, planId, ['M1.2']);
    await H(B.b)['plan.status']({ planId, status: 'done' }, null);
    assert.equal(((B.b.store.getPlanDrive(planId) || { pending: { human: [] } }).pending.human || []).length, 0);
  } finally { await B.stop(); }
});

test('P501 잠든 관리자도 깨우는 글을 받고(대기열이 깨운다), 멈춤은 잠들고 깨어나도 그대로다', async () => {
  const B = await board({ drive: { nudgeMs: 250 } });
  try {
    const { lead, planId } = await lane(B);
    await until(() => !!B.b.plans.view(B.b.store.getPlan(planId)).stalled, 4000);
    lead.rt.sleep = { at: Date.now(), by: 'board', scope: 'session' }; B.b.broadcastSession(lead);
    assert.equal(B.b.laneDrive.blockedWhy(lead.sessionId), null, '잠듦은 막는 조건이 아니다');
    await tick(300);
    lead.rt.sleep = null; B.b.broadcastSession(lead); await tick(300);
    assert.equal(B.b.plans.view(B.b.store.getPlan(planId)).stalled.why, 'no_progress', '잠들고 깨어나도 멈춤 그대로');
    assert.equal(wakes(lead).length, 1);
  } finally { await B.stop(); }
});

test('P501 레인 카드: openAll은 세션이 아닌 레인 카드를 남기고, guard.act는 레인 카드를 bad_request로 거절한다', async () => {
  const B = await board();
  try {
    const { lead, planId } = await lane(B);
    const r = B.b.store.getPlan(planId);
    const card = B.b.laneDrive.makeCard(r, 'no_progress');
    assert.ok(B.b.decisions.openAll().some((d) => d.id === card.id), 'openAll이 레인 카드를 남긴다');
    assert.equal(card.guard.scope, 'lane'); assert.equal(card.guard.planId, planId); assert.equal(card.guard.no, 1); assert.equal(card.guard.name, '수집'); assert.equal(card.guard.open, 2);
    const G = new ResourceGuard(B.b, { monitor: null });
    await assert.rejects(() => G.act({ id: card.id, action: 'mute' }), (e) => e.code === 'bad_request');
    G.closeOrphans();
    assert.equal(B.b.decisions.store().getDecision(card.id).state, 'open', '자원 감시의 고아 정리가 레인 카드를 닫지 않는다');
    assert.ok(lead);
  } finally { await B.stop(); }
});

test('P501 CLI: atrium plan drive on|off 인자와 줄, 레인 보기·목록의 drive·stalled 칸', async () => {
  assert.deepEqual(parsePlanArgs(['drive', 'off', '--plan', '2']), { json: false, help: false, plan: '2', action: 'drive', on: false });
  assert.throws(() => parsePlanArgs(['drive']), /drive on\|off/);
  const B = await board();
  try {
    const { lead, planId } = await lane(B);
    const x = B.b.plans.verb(lead, { action: 'drive', on: false });
    assert.deepEqual(writeLines(x, { action: 'drive' }), ['#1 수집 깨우기 끔']);
    const list = await H(B.b)['plan.list']({});
    assert.equal(list.plans[0].drive, false); assert.equal(list.plans[0].stalled, null);
    const g = await H(B.b)['plan.get']({ planId });
    assert.equal(g.drive, false);
    assert.match(showLines(B.b.plans.verb(lead, { action: 'show' }))[0], /깨우기 끔/);
    assert.equal(B.b.store.planLog(planId, { limit: 1 })[0].summary, '깨우기 끔');
  } finally { await B.stop(); }
});

test('P501 지시 MUST1 재촉과 턴 끝 사이에 판이 다시 켜져도(턴 끝을 못 봄) 조용히 nudgeMs가 지나면 멈춤과 카드', async () => {
  const B = await board({ drive: { nudgeMs: 300 } });
  try {
    const lead = B.add('lead', { workMs: 700 });
    const { planId } = await lane(B, { lead });
    await until(() => wakes(lead).length === 1, 4000);
    B.b.laneDrive.stop(); // 판이 꺼진다(재촉의 턴은 아직 도는 중)
    await until(() => deriveState(lead.rt).state === 'ready');
    await tick(100);
    const LD = new LaneDrive(B.b, { wakeMs: 150, nudgeMs: 300, tickMs: 100, pokeMs: 10, stallGraceMs: 30 }); // 다시 켠 판(턴 시각은 메모리라 없다)
    B.b.laneDrive = LD; B.b.branch.laneDrive = LD;
    await until(() => !!B.b.plans.view(B.b.store.getPlan(planId)).stalled, 4000);
    assert.equal(B.b.plans.view(B.b.store.getPlan(planId)).stalled.why, 'no_progress');
    assert.equal(cards(B).length, 1);
    await tick(600);
    assert.equal(wakes(lead).length, 1, '다시 재촉하지 않는다');
  } finally { await B.stop(); }
});

test('P501 지시 MUST2 재촉에 물음으로 답한 턴: 할 일 정리가 그 답을 카드로 만드는 동안은 멈춤을 판정하지 않는다', async () => {
  const B = await board({ drive: { nudgeMs: 250 } });
  try {
    let asked = 0;
    B.b.todoTidy = { on: () => true, ask: () => { asked++; return new Promise((r) => setTimeout(() => r({ cards: [{ kind: 'decide', question: '레인을 멈출까요, 이어 갈까요?', options: ['멈춤', '이어 감'] }] }), 400)); } };
    const lead = B.add('lead');
    lead.agent = (text) => { // 재촉에 사람에게 묻는 글로 답하는 관리자
      lead.texts.push(text);
      applyHook(lead.rt, { hook_event_name: 'UserPromptSubmit', prompt: text }); B.b.queue.onUserPromptSubmit(lead.sessionId, text); applyTermStatus(lead.rt, 'working'); B.b.broadcastSession(lead);
      setTimeout(() => { applyHook(lead.rt, { hook_event_name: 'Stop', last_assistant_message: '항목을 어떻게 할지 정해 주세요. 레인을 멈출까요, 이어 갈까요?' }); applyTermStatus(lead.rt, 'idle'); B.b.broadcastSession(lead); }, 60);
    };
    const { planId } = await lane(B, { lead });
    await until(() => wakes(lead).length === 1, 4000);
    await until(() => asked === 1);
    await until(() => B.b.decisions.store().openDecisions(lead.sessionId).some((d) => d.auto), 3000);
    await tick(400);
    assert.equal(B.b.plans.view(B.b.store.getPlan(planId)).stalled, null, '관리자의 답이 사람에게 묻는 카드가 됐다: 사람을 기다린다');
    assert.equal(cards(B).length, 0);
  } finally { await B.stop(); }
});

test('P501 지시 MUST3 켠 레인을 관리하지 않는 세션으로 가는 전달은 레인 표를 읽지 않는다', async () => {
  const B = await board();
  try {
    await lane(B);
    const other = B.add('other');
    await tick(300);
    B.b.laneDrive.stop(); // 판정 시계의 질의는 빼고 전달 길만 센다
    const st = B.b.store; const st0 = st.st.bind(st); let n = 0;
    st.st = (sql) => { if (/\bplans\b|plan_drive/.test(sql)) n++; return st0(sql); };
    try {
      for (let i = 0; i < 5; i++) assert.equal(B.b.planNotes.attach(other.sessionId, 'dz' + i), null);
      B.b.queue.enqueue(other.sessionId, '보통 글', { origin: { kind: 'human' } });
      await until(() => other.texts.length === 1);
      assert.equal(B.b.laneDrive.takeFor(other.sessionId), null);
    } finally { st.st = st0; }
    assert.equal(n, 0, '켠 레인이 없는 세션은 표를 읽지 않는다');
  } finally { await B.stop(); }
});

test('P501 지시 MUST4 멈춤·끝·보관·끈 레인은 거둘 것이 없으면 판정마다 쓰지 않는다', async () => {
  const B = await board();
  try {
    const { planId } = await lane(B);
    await check(B, planId, ['M1.1']); // 모인 것 하나
    await H(B.b)['plan.status']({ planId, status: 'paused' }, null);
    const st = B.b.store; const put0 = st.putPlanDrive.bind(st); let w = 0;
    st.putPlanDrive = (id, ...a) => { if (id === planId) w++; return put0(id, ...a); };
    try { for (let i = 0; i < 20; i++) B.b.laneDrive.evaluate(); } finally { st.putPlanDrive = put0; }
    assert.equal(w, 0);
  } finally { await B.stop(); }
});

test('P501 지시 MUST5 멈춘 레인 깨우기는 판정도 넣기도 하지 않는다, backend.stop이 laneDrive.stop을 부른다', async () => {
  const B = await board();
  try {
    const { lead, planId } = await lane(B);
    B.b.laneDrive.stop();
    await check(B, planId, ['M1.1']);
    B.b.laneDrive.poke(); B.b.laneDrive.run();
    await tick(500);
    assert.equal(wakes(lead).length, 0);
    assert.equal(B.b.laneDrive.wake(lead.sessionId, [{ r: B.b.store.getPlan(planId), row: B.b.laneDrive.row(planId), sig: 's', why: 'progress' }]), null);
    const src = fs.readFileSync(path.join(HERE, '..', 'src', 'backend.mjs'), 'utf8');
    const s0 = src.indexOf('  async stop(');
    const stop = src.slice(s0, src.indexOf('await ', s0));
    assert.match(stop, /this\.laneDrive\.stop\(\)/, 'stop()의 첫 await 전에(그 사이 시계가 넣지 않게) 레인 깨우기를 멈춘다');
  } finally { await B.stop(); }
});

test('P501 지시 7: 깨우는 글이 들어가지 않으면 연속 깨운 수를 되돌린다', async () => {
  const B = await board({ drive: { wakeMs: 60_000 } });
  try {
    const { lead, planId } = await lane(B);
    await check(B, planId, ['M1.1']);
    const LD = B.b.laneDrive;
    LD.setWakes(lead.sessionId, 2);
    const d = LD.wake(lead.sessionId, [{ r: B.b.store.getPlan(planId), row: LD.row(planId), sig: 's', why: 'progress' }]);
    assert.equal(LD.wakesOf(lead.sessionId), 3);
    LD.onDelivery({ deliveryId: d.deliveryId, sessionId: lead.sessionId, status: 'cancelled' });
    assert.equal(LD.wakesOf(lead.sessionId), 2);
  } finally { await B.stop(); }
});

test('P501 지시 8·9a·10: 레인 보기의 drive(참거짓)·stalled(멈춤 아니면 null)는 plan.get·plan.changed·plan.list에 늘 있고, 일 칸에 맡은 세션 ID, 카드 질문은 글, 영어 단수', async () => {
  const B = await board();
  try {
    const seen = []; B.b.api.broadcast = (ev, x) => { if (ev === 'plan.changed') seen.push(x); };
    const { lead, planId } = await lane(B);
    await check(B, planId, ['M1.1']);
    const g = await H(B.b)['plan.get']({ planId });
    assert.equal(g.drive, true); assert.ok('stalled' in g); assert.equal(g.stalled, null);
    const l = (await H(B.b)['plan.list']({})).plans[0];
    assert.equal(l.drive, true); assert.ok('stalled' in l); assert.equal(l.stalled, null);
    assert.ok(seen.length && seen.every((x) => typeof x.drive === 'boolean' && 'stalled' in x && x.stalled === null));
    const w = B.add('w9');
    B.b.store.insertUnit({ id: 'u9', from: lead.sessionId, to: w.sessionId, origin: 'child', spec: 'x', status: 'open', createdAt: Date.now() });
    B.b.store.addUnitLane({ unitId: 'u9', planId, item: 'M1.2' });
    const v = B.b.plans.view(B.b.store.getPlan(planId));
    assert.equal(v.work['M1.2'].sessionId, w.sessionId); assert.equal(v.work['M1.2'].units[0].sessionId, w.sessionId); assert.equal(v.work['M1.2'].to, 'w9');
    const card = B.b.laneDrive.makeCard(B.b.store.getPlan(planId), 'orphan');
    assert.equal(typeof card.question, 'string');
    assert.match(laneCardText({ no: 1, name: '수집', why: 'no_progress', open: 1, owner: 'lead' }, 'en'), /\. 1 open item\.$/);
    assert.match(laneCardText({ no: 1, name: '수집', why: 'no_progress', open: 2, owner: 'lead' }, 'en'), /\. 2 open items\.$/);
  } finally { await B.stop(); }
});

test('P501 지시 ready3-2 같은 세션의 할 일 정리가 겹치면 마지막 것이 끝날 때까지 settling', async () => {
  const B = await board();
  try {
    const lead = B.add('lead');
    const waits = [];
    B.b.todoTidy = { on: () => true, ask: () => new Promise((r) => waits.push(r)) };
    const D = B.b.decisions;
    lead.rt.lastAnswerAt = Date.now();
    D.autoTurn(lead, '두 갈래가 있습니다. 이대로 갈까요, 멈출까요?', 0);
    D.autoTurn(lead, '두 갈래가 있습니다. 이대로 갈까요, 멈출까요?', 0);
    assert.equal(waits.length, 2);
    assert.equal(D.settling(lead.sessionId), true);
    waits[0]({ cards: [] }); await tick(20);
    assert.equal(D.settling(lead.sessionId), true, '첫 정리가 끝나도 둘째가 남았다');
    assert.equal(B.b.laneDrive.blockedWhy(lead.sessionId), 'settling');
    waits[1]({ cards: [] }); await tick(20);
    assert.equal(D.settling(lead.sessionId), false);
  } finally { await B.stop(); }
});

test('P501 지시 ready3-3 재촉의 턴이 사람의 답(working → waiting → ready)을 거쳐 끝나도 턴 끝으로 보고 멈춤을 판정한다', async () => {
  const B = await board({ drive: { nudgeMs: 250 } });
  try {
    const lead = B.add('lead');
    lead.agent = (text) => { // 재촉을 받아 일하다 권한 질문에서 사람의 답을 기다렸다가 끝내는 관리자(레인은 바꾸지 않음)
      lead.texts.push(text);
      applyHook(lead.rt, { hook_event_name: 'UserPromptSubmit', prompt: text }); B.b.queue.onUserPromptSubmit(lead.sessionId, text); applyTermStatus(lead.rt, 'working'); B.b.broadcastSession(lead);
      setTimeout(() => { lead.rt.pendingAsk = { kind: 'permission', tool: 'Bash' }; B.b.broadcastSession(lead); }, 60);
      setTimeout(() => { lead.rt.pendingAsk = null; applyHook(lead.rt, { hook_event_name: 'Stop', last_assistant_message: '확인' }); applyTermStatus(lead.rt, 'idle'); B.b.broadcastSession(lead); }, 160);
    };
    const { planId } = await lane(B, { lead });
    await until(() => wakes(lead).length === 1, 4000);
    await until(() => deriveState(lead.rt).state === 'waiting');
    await until(() => !!B.b.plans.view(B.b.store.getPlan(planId)).stalled, 1500);
    assert.equal(B.b.plans.view(B.b.store.getPlan(planId)).stalled.why, 'no_progress');
    assert.equal(cards(B).length, 1);
  } finally { await B.stop(); }
});

// ---------- 착지 보고를 이미 받은 관리자(2026-12-24) ----------
// 경위: 워커 착지(k16) 뒤 done 보고가 관리자에게 가고, 이어 lane-work touch가 같은 합침을 모아 약 1분 뒤 또 깨웠다(판 기록에서 레인 깨우기 24번 중 11번).
//   병합 봇 때는 합침이 조용히 일어나 필요했던 길이다. 불변식: 그 일의 보고를 받았거나(대기열·기다림) 스스로 착지한 관리자에게는 모으지 않는다. 다른 세션이 받았거나 아무도 못 받았으면 모은다.
const quiet = async (b, lead) => { await until(() => deriveState(lead.rt).state === 'ready' && b.queue.pending(lead.sessionId) === 0); };
// from이 worker에게 맡긴 레인 항목 일 → 착지하고 done ok(판이 확인한 착지 meta.landed)
function landDone(b, from, worker, planId, item) {
  const id = 'uL' + item.replace('.', ''); const st = b.store;
  st.insertUnit({ id, from: from.sessionId, to: worker.sessionId, origin: 'child', spec: '일', status: 'open', createdAt: Date.now(), meta: { landed: { tip: 'abc1234', target: 'dev', branch: 'w' } } });
  st.insertTry({ id: 't' + id, unitId: id, sessionId: worker.sessionId, header: true, deliveryId: null, startedAt: Date.now() });
  st.addUnitLane({ unitId: id, planId, item, reopen: false, by: 'lead', at: Date.now() });
  b.lander.afterDone = () => {}; // 닫기·치우기는 이 시험의 몫이 아니다
  U(b).done(worker, { result: 'ok', text: '착지했다' }, { selfLand: { state: 'landed', lines: ['착지함'], canon: null } });
  return id;
}
const state = (b, id) => b.store.unitLanes(id)[0].state;

test('착지 보고를 받은 관리자(대기열·기다림)는 같은 합침으로 깨우지 않는다: 기록 줄과 lane_work는 그대로, 연속 깨운 수 0', async () => {
  const B = await board();
  try {
    const { lead, planId } = await lane(B); const w = B.add('w1');
    const id = landDone(B.b, lead, w, planId, 'M1.1');
    assert.equal(tries(B.b)[0].claimed_by, 'queue');
    await until(() => lead.texts.some((t) => t.includes('착지했다'))); await quiet(B.b, lead);
    const waiter = U(B.b).addWaiter(lead.sessionId, w.sessionId);
    const id2 = landDone(B.b, lead, w, planId, 'M1.2'); assert.ok(waiter.got);
    await tick(600);
    assert.deepEqual(wakes(lead), []); assert.equal(evs(B.b, 'lane_wake').length, 0); assert.equal(B.b.laneDrive.wakesOf(lead.sessionId), 0);
    assert.equal(state(B.b, id), 'merged'); assert.equal(state(B.b, id2), 'merged');
    assert.equal(evs(B.b, 'lane_work').filter((e) => e.state === 'merged').length, 2, '레인 이벤트는 그대로');
    assert.equal(B.b.store.db.prepare("SELECT count(*) n FROM plan_log WHERE plan_id = ? AND summary LIKE '%병합됨%'").get(planId).n, 2, '바뀜 줄은 그대로');
  } finally { await B.stop(); }
});

test('착지 보고가 다른 세션에게 갔거나 맡긴 세션이 닫혔으면 관리자를 깨운다', async () => {
  const B = await board();
  try {
    const { lead, planId } = await lane(B); const other = B.add('other'), w = B.add('w1');
    landDone(B.b, other, w, planId, 'M1.1');
    await until(() => wakes(lead).length === 1); assert.match(wakes(lead)[0], /M1\.1 @w1 병합됨/);
    await quiet(B.b, lead); B.b.closeSession(other, 'killed');
    landDone(B.b, other, w, planId, 'M1.2'); // 받은 세션 없음(claimed_by record)
    await until(() => wakes(lead).length === 2); assert.match(wakes(lead)[1], /M1\.2 @w1 병합됨/);
  } finally { await B.stop(); }
});

test('관리자가 atrium land <워커>로 스스로 착지했으면 모으지 않고, 할 일이 남은 채 멈춘 재촉은 그대로 온다', async () => {
  const dir = tmp(); const git = (...a) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...a], { encoding: 'utf8', windowsHide: true }).trim();
  git('init', '-q', '-b', 'dev'); git('commit', '-q', '--allow-empty', '-m', 'init'); const tip = git('rev-parse', 'HEAD');
  const B = await board({ dir, drive: { nudgeMs: 700 } });
  try {
    const { lead, planId } = await lane(B); const w = B.add('w1'); const st = B.b.store;
    // 보고는 아무에게도 가지 않았다(claimed_by record): 스스로 착지한 것만으로 안다
    st.insertUnit({ id: 'uR', from: lead.sessionId, to: w.sessionId, origin: 'child', spec: '일', status: 'done', createdAt: Date.now(), closedAt: Date.now(), meta: { landWait: { why: 'review', ws: B.ws.key, root: dir, target: 'dev', worktree: dir, branch: 'dev', tip } } });
    st.addUnitLane({ unitId: 'uR', planId, item: 'M1.1', reopen: false, by: 'lead', at: Date.now() });
    B.b.lander.closeSoon = () => {};
    const r = await B.b.lander.landed(lead, { name: 'w1', tip });
    assert.equal(r.landed, true); assert.equal(state(B.b, 'uR'), 'merged');
    await until(() => wakes(lead).length === 1);
    assert.match(wakes(lead)[0], /진행 없이 쉬는 레인/); assert.doesNotMatch(wakes(lead)[0], /병합됨/);
    assert.deepEqual(evs(B.b, 'lane_wake').map((e) => e.why), ['nudge']);
  } finally { await B.stop(); }
});
