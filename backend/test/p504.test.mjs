// P504 단위 시험: 레인 안내와 깨우기(레인 개편 M2.3). 진행 깨우기를 막는 카드 좁히기, 깨우는 글, 깨운 흔적, atrium guide lane,
// 스킬 글·장부, 휴대폰 레인 카드(C10). 진짜 저장소·전달 대기열·Branch, 가짜 에이전트(p501 시험의 틀). 시간은 laneDrive 옵션으로 줄인다.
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
import { DatabaseSync } from 'node:sqlite';
import { Store } from '../src/store.mjs';
import { newRuntime, applyHook, applyTermStatus, deriveState } from '../src/state.mjs';
import { workspaceOf } from '../src/git.mjs';
import { DeliveryQueue } from '../src/delivery.mjs';
import { Branch } from '../src/branch.mjs';
import { parsePlanArgs, writeLines, showLines } from '../src/plan-cli.mjs';
import { LaneDrive, LANE_SID, isLaneCard, wakeText } from '../src/lane-drive.mjs';
import { ResourceGuard } from '../src/resource-guard.mjs';
import { cardOf, phoneRoute, phoneHandlers, PhoneFeed } from '../src/phone.mjs';
import { clip } from '../src/text.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-p504-'));
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 3000) { const t0 = Date.now(); while (!fn()) { if (Date.now() - t0 > ms) throw new Error('until: 시간 초과'); await tick(10); } }

// ---------- 가짜 판: 진짜 저장소·전달 대기열·Branch, 가짜 에이전트 ----------
// realOrder: 판(backend.mjs)처럼 Branch를 대기열보다 먼저 만들고, 대기열을 만든 뒤 decisions만 다시 단다(P504)
async function board({ dir = tmp(), drive = {}, realOrder = false } = {}) {
  const store = new Store(path.join(dir, 'board.db'));
  const ws = await workspaceOf(dir);
  if (!store.getWorkspace || !store.getWorkspace(ws.key)) try { store.insertWorkspace({ ...ws, createdAt: 1 }); } catch {}
  const cfg = { profile: 'dev', terminalSession: 'atrium-dev-p504test', port: 0, dataDir: dir, sessionsDir: path.join(dir, 'sessions'), inputQuietMs: 3000, submitConfirmMs: 3000, deliveryMaxWaitMs: 60000, submitRetries: 0 };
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
  const makeBranch = () => new Branch(b, { readyWaitMs: 30, submitWaitMs: 10, noticeBatchMs: 20, verbs: { pollMs: 15, settleMs: 800, turnGraceMs: 300, answerGraceMs: 200 }, laneDrive: { wakeMs: 150, nudgeMs: 60_000, tickMs: 100, pokeMs: 10, cap: 8, stallGraceMs: 30, ...drive } });
  if (realOrder) b.branch = makeBranch();
  b.queue = new DeliveryQueue({
    store, cfg,
    view: (sid) => { const s = b.sessions.get(sid); if (!s) return { closed: true }; return { state: deriveState(s.rt).state, agentPresent: s.rt.term.present, termConnected: true, lastUserInputAt: 0, closed: false, kind: s.kind, hooked: b.hooked(s) }; },
    send: async (sid, text) => { if (b.stopped) return; if (b.failSend && b.failSend(sid, text)) throw Object.assign(new Error('시험이 막은 보내기'), { code: 'test_fail' }); b.sent.push({ sid, text }); const s = b.sessions.get(sid); if (s && s.agent) setTimeout(() => s.agent(text), 5); },
  });
  b.queue.start();
  if (realOrder) b.decisions.wireQueue(b.queue); // backend.mjs 375행과 같다
  else b.branch = makeBranch();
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





// ---------- P504 공통 ----------
const WAKE = (t) => t.startsWith('[Atrium 보드]') && (t.includes('쉬는 동안 레인이 바뀌었다') || t.includes('진행 없이 쉬는 레인'));
const wakes = (s) => s.texts.filter(WAKE);
const H = (b) => b.plans.handlers();
const evs = (b, kind) => b.store.db.prepare('SELECT * FROM events WHERE kind = ?').all(kind).map((e) => JSON.parse(e.data));
async function lane(B, { name = '수집', lead = null, items = ['첫째', '둘째'] } = {}) {
  const l = lead || B.add('lead');
  const v = B.b.plans.verb(l, { action: 'new', name });
  B.b.plans.verb(l, { action: 'op', plan: v.plan.no, ops: [{ op: 'ms', code: 'M1', title: '하나' }, ...items.map((t) => ({ op: 'itemAdd', ms: 'M1', text: t }))] });
  return { lead: l, planId: v.plan.planId, no: v.plan.no };
}
const check = (B, planId, ids, undo = false) => H(B.b)['plan.op']({ planId, op: { op: undo ? 'uncheck' : 'check', ids } }, null);
const laneCards = (B) => B.b.decisions.openAll().filter(isLaneCard);
// 휴대폰 길: 판이 내보낸 decision.changed를 phoneRoute로, 처음 붙기는 phone.subscribe로
function phoneTap(B) {
  const sent = [];
  const prev = B.b.api.broadcast;
  B.b.api.broadcast = (ev, data) => { sent.push([ev, data]); try { prev(ev, data); } catch {} };
  const feed = new PhoneFeed({ boot: 'p504' });
  return {
    lastCards() { const x = [...sent].reverse().find(([ev]) => ev === 'decision.changed'); if (!x) return null; const f = phoneRoute(feed, B.b, x[0], x[1]); const out = f({}); assert.equal(out[0], 'phone.cards'); return out[1].cards; },
    subscribe() {
      const b = B.b;
      Object.assign(b, { phoneFeed: b.phoneFeed || feed, workspaceList: b.workspaceList || (() => []), currentWorkspace: b.currentWorkspace || (() => null), decisions: b.decisions });
      return phoneHandlers(b)['phone.subscribe']({}, null).cards;
    },
  };
}
// 고치기 전(dev d921f18a) phone.mjs cardOf 그대로(바이트 견줌의 기준)
function cardOfBefore(d) {
  return { id: d.id, kind: d.kind, sessionId: d.sessionId, name: d.name, question: d.question, options: d.options || [], why: d.why ? clip(String(d.why), 300) : null, createdAt: d.createdAt, deferred: !!d.deferred, wakeAt: d.wakeAt || null, ...(d.auto ? { auto: true } : {}), ...(d.cond ? { cond: clip(String(d.cond), 120) } : {}) };
}

// ---------- C10 휴대폰 카드 ----------
test('P504 C10 진짜 레인 카드(관리자 없음·멈춤)가 휴대폰 길(decision.changed → phoneRoute, phone.subscribe)에 guard 레인 칸을 싣고 간다', async () => {
  const B = await board({ drive: { nudgeMs: 250 } });
  try {
    const tap = phoneTap(B);
    // 관리자 없음: 관리자를 닫으면 판이 레인 카드를 만든다
    const { lead, planId, no } = await lane(B, { name: '배송' });
    B.b.closeSession(lead, 'user');
    await until(() => laneCards(B).length === 1);
    const card = laneCards(B)[0];
    let phone = tap.lastCards().find((c) => c.id === card.id);
    assert.ok(phone, '휴대폰 카드 목록에 레인 카드');
    assert.deepEqual(phone.guard, { scope: 'lane', planId, no, name: '배송', why: 'orphan', open: 2, at: card.guard.at });
    assert.equal(phone.kind, 'guard'); assert.equal(phone.sessionId, LANE_SID);
    assert.equal(phone.question, card.question);
    const sub = tap.subscribe().find((c) => c.id === card.id);
    assert.deepEqual(sub, phone, '처음 붙을 때(phone.subscribe)도 같은 꼴');
    // 멈춤(no_progress): 재촉 뒤 서명이 그대로인 턴 끝
    const lead2 = B.add('lead2');
    const l2 = await lane(B, { name: '결제', lead: lead2 });
    await until(() => wakes(lead2).length === 1, 4000);
    await until(() => laneCards(B).some((c) => c.guard.planId === l2.planId), 4000);
    const stall = laneCards(B).find((c) => c.guard.planId === l2.planId);
    phone = tap.lastCards().find((c) => c.id === stall.id);
    assert.deepEqual(phone.guard, { scope: 'lane', planId: l2.planId, no: l2.no, name: '결제', why: 'no_progress', open: 2, at: stall.guard.at });
    assert.equal(JSON.stringify(phone), JSON.stringify(cardOf(B.b.decisions.view ? B.b.decisions.view(stall) : stall)));
  } finally { await B.stop(); }
});

test('P504 C10 레인에 달린 결정 카드는 lane { planId, kind }를, 약해진 계약 레인 카드는 changes를 싣는다(P503 칸)', () => {
  const agree = { id: 7, kind: 'decide', sessionId: 's1', name: 'lead', question: '합의할까요?', options: ['합의', '고칠 것이 있다'], why: null, createdAt: 5, lane: { planId: 3, kind: 'agree' } };
  assert.deepEqual(cardOf(agree).lane, { planId: 3, kind: 'agree' });
  const weak = { id: 8, kind: 'guard', sessionId: LANE_SID, name: '#1 배송', question: 'q', options: [], createdAt: 6, guard: { scope: 'lane', planId: 3, no: 1, name: '배송', why: 'weakened', changes: [{ what: 'crit M1.c1', text: '지움', why: '범위 줄임' }], open: true, at: 6, owner: 'lead' } };
  assert.deepEqual(cardOf(weak).guard, { scope: 'lane', planId: 3, no: 1, name: '배송', why: 'weakened', changes: [{ what: 'crit M1.c1', text: '지움', why: '범위 줄임' }], open: true, at: 6 });
  assert.equal('owner' in cardOf(weak).guard, false, '정해 둔 칸만');
});

test('P504 C10 자원·PC 카드와 그 밖의 카드는 휴대폰 꼴이 고치기 전과 바이트까지 같다(자원 카드는 판의 ResourceGuard가 만든 진짜 카드)', async () => {
  const B = await board();
  try {
    const w = B.add('w1');
    const G = new ResourceGuard(B.b, { monitor: null });
    const now = Date.now();
    const pc = G.makePcCard({ pct: 97, since: now - 60_000, ms: 60_000, top: [{ name: 'node', pid: 4, cpuPct: 90, prio: 8, session: null }] }, now);
    const run = G.makeCard(w, { kind: 'runaway', reasons: [{ type: 'cpu', pct: 99 }], top: { name: 'node', pid: 5, cpuPct: 99, memMB: 300, agent: true }, state: 'working' });
    const open = B.b.decisions.openAll();
    const real = [pc, run].map((c) => open.find((d) => d.id === c.id));
    assert.ok(real.every(Boolean) && real.every((d) => d.kind === 'guard' && d.guard && !isLaneCard(d)));
    for (const d of real) { assert.equal(JSON.stringify(cardOf(d)), JSON.stringify(cardOfBefore(d)), 'card ' + d.id); assert.equal('guard' in cardOf(d), false); }
    const tap = phoneTap(B);
    B.b.decisions.changed();
    for (const d of real) assert.equal(JSON.stringify(tap.lastCards().find((c) => c.id === d.id)), JSON.stringify(cardOfBefore(d)), '휴대폰 길 card ' + d.id);
  } finally { await B.stop(); }
  const list = [
    { id: 3, kind: 'decide', sessionId: 's1', name: 'w1', question: 'q?', options: ['a'], why: '길게 '.repeat(200), createdAt: 3, auto: true, deferred: true },
    { id: 4, kind: 'later', sessionId: 's1', name: 'w1', question: 'l', options: null, createdAt: 4, cond: '조건', wakeAt: 9 },
    { id: 5, kind: 'check', sessionId: 's1', name: 'w1', question: 'c', options: [], createdAt: 5, tell: true, timing: 'next' },
  ];
  for (const d of list) assert.equal(JSON.stringify(cardOf(d)), JSON.stringify(cardOfBefore(d)), 'card ' + d.id);
});

// ---------- C1·C2 막는 카드 두 갈래 ----------
const card = (B, s, extra) => B.b.decisions.store().addDecision({ sessionId: s.sessionId, name: s.name, question: '물음 ' + (extra.kind || 'decide'), options: [], createdAt: Date.now(), ...extra });
const endCard = (B, d) => B.b.decisions.store().endDecision(d.id, { state: 'ignored', via: 'pc' });
// [카드 칸, 모인 것 깨우기를 막나]. 손 카드는 auto 없음, --wait = timing now, --no-wait = timing next(decisions.mjs timingArg)
const CASES = [
  ['자동 결정(할 일 정리·규칙)', { kind: 'decide', auto: true }, false],
  ['자동 확인', { kind: 'check', auto: true }, false],
  ['자동 --tell 실행', { kind: 'do', tell: true, auto: true }, false],
  ['손 결정 atrium ask', { kind: 'decide' }, true],
  ['손 결정 atrium ask --wait', { kind: 'decide', timing: 'now' }, true],
  ['손 결정 atrium ask --no-wait', { kind: 'decide', timing: 'next' }, false],
  ['손 확인 atrium todo --check', { kind: 'check' }, true],
  ['손 확인 --no-wait', { kind: 'check', timing: 'next' }, false],
  ['손 실행 atrium todo --tell', { kind: 'do', tell: true }, true],
  ['손 실행 --tell --no-wait', { kind: 'do', tell: true, timing: 'next' }, false],
];
test('P504 C1 모인 것 깨우기를 막는 카드: 손으로 만든 --no-wait 아닌 답 기다리는 카드만. 재촉·멈춤 갈래는 모두 막는다(카드 종류마다 짝)', async () => {
  const B = await board();
  try {
    const { lead } = await lane(B);
    const LD = B.b.laneDrive;
    for (const [what, extra, blocks] of CASES) {
      const d = card(B, lead, extra);
      assert.equal(LD.blockedWhy(lead.sessionId, { wake: true }), blocks ? 'card' : null, what + ': 모인 것 깨우기');
      assert.equal(LD.blockedWhy(lead.sessionId), 'card', what + ': 재촉·멈춤 갈래는 그대로 막는다');
      endCard(B, d);
    }
    const later = card(B, lead, { kind: 'later', cond: '언젠가' });
    const doNo = card(B, lead, { kind: 'do' });
    assert.equal(LD.blockedWhy(lead.sessionId, { wake: true }), null); assert.equal(LD.blockedWhy(lead.sessionId), null, '나중에·tell 없는 실행은 두 갈래 모두 막지 않는다');
    endCard(B, later); endCard(B, doNo);
  } finally { await B.stop(); }
});

for (const [what, extra, blocks] of CASES) {
  test('P504 C1 사람 체크 뒤 깨움: ' + what + ' 카드가 열려 있으면 ' + (blocks ? '깨우지 않는다(카드를 닫으면 깨운다)' : '깨우고 답 없는 수를 적는다'), async () => {
    const B = await board();
    try {
      const { lead, planId } = await lane(B);
      const d = card(B, lead, extra);
      await check(B, planId, ['M1.1']);
      if (blocks) {
        await tick(500);
        assert.equal(wakes(lead).length, 0);
        endCard(B, d); B.b.laneDrive.poke();
        await until(() => wakes(lead).length === 1);
        assert.doesNotMatch(wakes(lead)[0], /아직 답이 없다/);
      } else {
        await until(() => wakes(lead).length === 1);
        assert.match(wakes(lead)[0], /M1\.1 체크\(사용자\)/);
        assert.match(wakes(lead)[0], /\n사람에게 물은 것 1개는 아직 답이 없다\(그 답이 필요한 일은 기다린다\)\.\n/);
      }
    } finally { await B.stop(); }
  });
}

test('P504 C1 조건이 풀린 때는 갈래마다: 손 카드가 풀린 때부터 wakeMs, 자동 카드는 시계를 멈추지 않는다', async () => {
  const B = await board({ drive: { wakeMs: 300 } });
  try {
    const { lead, planId } = await lane(B);
    const hand = card(B, lead, { kind: 'decide' });
    await check(B, planId, ['M1.1']);
    await tick(450);
    assert.equal(wakes(lead).length, 0);
    const auto = card(B, lead, { kind: 'decide', auto: true });
    endCard(B, hand); B.b.laneDrive.poke();
    const t0 = Date.now();
    await until(() => wakes(lead).length === 1);
    assert.ok(Date.now() - t0 >= 250, '손 카드가 풀린 때부터 다시 잰다');
    endCard(B, auto);
  } finally { await B.stop(); }
});

test('P504 C2 자동 카드가 열려 있으면 재촉하지 않고, 재촉 뒤 턴 끝에도 멈춤으로 판정하지 않는다(P501 그대로)', async () => {
  const B = await board({ drive: { nudgeMs: 250 } });
  try {
    const { lead, planId } = await lane(B);
    const auto = card(B, lead, { kind: 'decide', auto: true });
    await tick(700);
    assert.equal(wakes(lead).length, 0, '모인 것 없이 쉬어도 자동 카드가 열려 있으면 재촉하지 않는다');
    endCard(B, auto); B.b.laneDrive.poke();
    await until(() => wakes(lead).length === 1, 3000);
    assert.match(wakes(lead)[0], /진행 없이 쉬는 레인/);
    // 재촉에 답한 턴 끝에 자동 카드가 생겼다: 멈춤이 아니다(사람을 기다린다)
    await until(() => B.b.store.getPlanDrive(planId) && B.b.store.getPlanDrive(planId).nudgeAt);
    const auto2 = card(B, lead, { kind: 'decide', auto: true });
    await tick(900);
    assert.equal(laneCards(B).length, 0, '멈춤 카드 없음');
    assert.equal(B.b.laneDrive.row(planId).stalled, null);
    endCard(B, auto2); B.b.laneDrive.poke();
    await until(() => laneCards(B).length === 1, 3000);
    assert.equal(laneCards(B)[0].guard.why, 'no_progress', '카드가 닫히면 그때 판정');
  } finally { await B.stop(); }
});

// ---------- C4 깨운 흔적 ----------
const wakeRows = (B, planId) => B.b.store.planLog(planId, { limit: 50 }).filter((l) => l.op === 'wake');
function changedTap(B) { const out = []; const prev = B.b.api.broadcast; B.b.api.broadcast = (ev, data) => { if (ev === 'plan.changed') out.push(data); try { prev(ev, data); } catch {} }; return out; }
test('P504 C4 깨운 흔적: 들어간 깨우는 글마다 레인 바뀜 기록에 한 줄(rev 그대로)과 plan.changed 한 번. 서명·모으기에 들어가지 않아 다시 깨우지 않는다', async () => {
  const B = await board();
  try {
    const { lead, planId } = await lane(B);
    const ch = changedTap(B);
    await check(B, planId, ['M1.1']);
    await check(B, planId, ['M1.2']);
    const rev = B.b.store.getPlan(planId).rev;
    const sig0 = (await import('../src/lane-drive.mjs')).progressSig(B.b.store.getPlan(planId), {});
    await until(() => wakeRows(B, planId).length === 1);
    const row = wakeRows(B, planId)[0];
    assert.equal(row.summary, '보드가 깨움: @lead, 바뀜 2');
    assert.equal(row.by, 'board'); assert.equal(row.via, 'agent'); assert.equal(row.manager, null); assert.equal(row.ref, null);
    assert.equal(B.b.store.getPlan(planId).rev, rev, 'rev 그대로');
    assert.equal((await import('../src/lane-drive.mjs')).progressSig(B.b.store.getPlan(planId), {}), sig0, '서명 그대로');
    const wakeCh = ch.filter((c) => (c.changes || []).some((x) => x.op === 'wake'));
    assert.equal(wakeCh.length, 1, 'plan.changed 한 번');
    assert.deepEqual(wakeCh[0].changes, [{ op: 'wake', ref: null, summary: '보드가 깨움: @lead, 바뀜 2' }]);
    assert.equal(wakeCh[0].rev, rev); assert.equal(wakeCh[0].by, 'board');
    assert.equal(B.b.laneDrive.row(planId).pending.human.length, 0, '흔적은 모이지 않는다');
    await tick(800);
    assert.equal(wakes(lead).length, 1, '흔적이 또 깨우지 않는다');
    assert.equal(evs(B.b, 'lane_wake').length, 1);
    assert.equal(wakeRows(B, planId).length, 1);
  } finally { await B.stop(); }
});

test('P504 C4 재촉 흔적은 서명마다 한 번(같은 서명으로 두 번 재촉하지 않는 것 그대로)', async () => {
  const B = await board({ drive: { nudgeMs: 250 } });
  try {
    const { lead, planId } = await lane(B);
    lead.onText = () => {}; // 재촉에 아무것도 바꾸지 않는다
    await until(() => wakeRows(B, planId).length === 1, 3000);
    assert.equal(wakeRows(B, planId)[0].summary, '보드가 재촉함: @lead');
    await until(() => laneCards(B).length === 1, 3000);
    await tick(800);
    assert.equal(wakes(lead).length, 1); assert.equal(wakeRows(B, planId).length, 1);
  } finally { await B.stop(); }
});

test('P504 C4 들어가지 않은(취소된) 깨우는 글은 흔적을 쓰지 않고, 모인 것은 되돌아가 다음에 한 번 쓴다', async () => {
  const B = await board();
  try {
    const { lead, planId } = await lane(B);
    const q = B.b.queue; const orig = q.enqueue.bind(q); let cancelled = null;
    q.enqueue = (sid, text, o) => { const d = orig(sid, text, o); if (!cancelled && WAKE(text)) { cancelled = d.deliveryId; queueMicrotask(() => q.cancel(d.deliveryId)); /* 판이 ride를 단 뒤, 보내기(setImmediate) 전 */ } return d; };
    await check(B, planId, ['M1.1']);
    await until(() => cancelled && evs(B.b, 'lane_wake_back').length === 1);
    assert.equal(wakeRows(B, planId).length, 0, '취소된 글은 흔적 없음');
    q.enqueue = orig;
    await until(() => wakes(lead).length === 1);
    await until(() => wakeRows(B, planId).length === 1);
    assert.equal(wakeRows(B, planId)[0].summary, '보드가 깨움: @lead, 바뀜 1');
  } finally { await B.stop(); }
});

// ---------- C3 깨우는 글 ----------
test('P504 C3 깨우는 글: 답 없는 카드 한 줄, 짧은 "할 수 있는 것"(이어 맡기기·체크) + atrium guide lane', () => {
  const w = wakeText([{ no: 1, name: '수집', why: 'progress', bits: ['M1.1 체크(사용자)'], open: 1, focus: { code: 'M1', done: 1, total: 2 } }], { unanswered: 2 });
  assert.equal(w, [
    '[Atrium 보드] 네가 쉬는 동안 레인이 바뀌었다.',
    '- 레인 #1 수집: M1.1 체크(사용자) · 열린 항목 1 · focus M1 1/2',
    '사람에게 물은 것 2개는 아직 답이 없다(그 답이 필요한 일은 기다린다).',
    '할 수 있는 것: 이어 맡기기 `atrium child|prompt … --item <ID>`, 확인한 항목 `atrium plan check <ID>`. 그 밖(기준 통과·바꾸기·닫기·할 것이 없을 때)은 `atrium guide lane`.',
  ].join('\n'));
  assert.doesNotMatch(wakeText([{ no: 1, name: '수집', why: 'nudge', items: ['M1.1'], open: 1, focus: null, pick: true }]), /아직 답이 없다/);
  assert.match(wakeText([{ no: 1, name: '수집', why: 'nudge', items: ['M1.1'], open: 1, focus: null, pick: true }]), /--item <ID> --plan <번호>`, 확인한 항목 `atrium plan check <ID> --plan <번호>`/);
});

// ---------- C5 atrium guide lane ----------
// P503(레인 계약)이 더하는 것. P503이 dev에 합쳐지면 이 목록에 있는 것이 풀리므로 시험이 지우라고 말한다(그때 안내와 다시 맞춘다)
const P503_PENDING_WORDS = []; // P503이 dev에 들어왔다(ac4ed24f): 모든 명령을 실제로 풀어 본다
const P503_PENDING_FLAGS = [];
function guideCommands(text) {
  return [...text.matchAll(/`(atrium [^`]+)`/g)].map((m) => m[1]);
}
function argv(cmd) { return [...cmd.matchAll(/"[^"]*"|\S+/g)].map((m) => m[0].replace(/^"|"$/g, '')); }
test('P504 C5 atrium guide lane: 판이 안내 글을 내주고, 그 안의 명령·플래그가 모두 실제로 있다(P503 명령까지 실제로 풀어 본다)', async () => {
  const { readLaneGuide, LANE_GUIDE_CMD } = await import('../src/lane-guide.mjs');
  const { VERBS, VERB_NAMES } = await import('../src/cli-contract.mjs');
  const text = readLaneGuide();
  assert.match(text, /^# 레인 안내/);
  const B = await board();
  try {
    const lead = B.add('lead');
    assert.equal(B.b.branch.guideVerb(lead, { topic: 'lane' }).lane.text, text);
    const srv = await serve(B.b);
    try {
    const r = await runCli(['guide', 'lane'], envOf(B.b, lead));
    assert.equal(r.code, 0, r.stderr);
    assert.equal(r.stdout.trim(), text.trim());
    const j = await runCli(['guide', 'lane', '--json'], envOf(B.b, lead));
    assert.equal(JSON.parse(j.stdout).lane.text, text);
    } finally { srv.close(); }
  } finally { await B.stop(); }
  assert.deepEqual(VERBS.find((v) => v.name === 'guide').args, ['[merger | lane | checker]', '[--json]']); // P506: checker(더하기만)
  const cmds = guideCommands(text);
  assert.ok(cmds.length >= 15, '명령 예가 ' + cmds.length + '개');
  const pendingSeen = new Set();
  for (const c of cmds) {
    const a = argv(c); assert.equal(a[0], 'atrium', c);
    const verb = a[1];
    if (verb === 'help') { assert.ok(VERB_NAMES.includes(a[2]), c + ': help의 동사 ' + a[2]); continue; } // atrium help <동사>는 CLI가 늘 받는다
    assert.ok(VERB_NAMES.includes(verb), c + ': 동사 ' + verb);
    if (verb === 'plan') {
      const pending = P503_PENDING_WORDS.includes(a[2]) || a.some((x) => P503_PENDING_FLAGS.includes(x));
      let ok = true; try { parsePlanArgs(a.slice(2).map((x) => x.replace(/^<([^|>]+)[^>]*>$/, (m, v) => (v === '번호' ? '1' : 'M1')))); } catch { ok = false; }
      if (pending) { pendingSeen.add(c); assert.equal(ok, false, c + ': 이제 풀린다(P503 합쳐짐?). P503_PENDING에서 지우고 안내를 다시 맞춘다'); }
      else assert.equal(ok, true, c + ': atrium plan이 풀지 못한다');
    } else {
      const spec = VERBS.find((v) => v.name === verb).args.join(' ');
      for (const f of a.filter((x) => x.startsWith('--'))) assert.ok(spec.includes(f), c + ': ' + verb + '에 ' + f + '가 없다');
      if (verb === 'guide') assert.equal(c, LANE_GUIDE_CMD);
    }
  }
  assert.equal(pendingSeen.size, 0);
  for (const w of ['bound', 'stop', 'crit', 'pass', 'fail', 'block', 'reopen', 'propose']) assert.ok(cmds.some((c) => argv(c)[2] === w), '안내에 P503 명령 ' + w);
});

// ---------- C6·C7 스킬 글과 안내 가리키기 ----------
test('P504 C6·C7 스킬 글의 레인 절은 두 줄이고 atrium guide lane을 가리킨다', async () => {
  const { boardSkill } = await import('../src/branch.mjs');
  const skill = boardSkill();
  const sec = skill.slice(skill.indexOf('## 리포의 목표·마일스톤(레인)'));
  const body = sec.split('\n').slice(1).filter((l) => l.startsWith('- '));
  assert.ok(body.length >= 2 && body.length <= 3);
  assert.match(body[0], /atrium plan list/); assert.match(body[0], /atrium guide lane/);
  assert.match(body[1], /읽기만 한다/); assert.match(body[1], /--item/);
  assert.ok(Buffer.byteLength(skill) < 13849, '스킬 글이 줄었다(고치기 전 13849B)');
});

test('P504 C7 관리자가 안내를 본다: plan new·넘겨받은 plan owner·관리자의 plan show 응답 끝 한 줄. 남의 레인·넘겨준 쪽에는 없다', async () => {
  const B = await board();
  try {
    const lead = B.add('lead'); const w = B.add('w2');
    const req = (a) => ({ action: a });
    assert.equal((await import('../src/plan-cli.mjs')).LANE_GUIDE_HINT, (await import('../src/lane-guide.mjs')).LANE_GUIDE_HINT, '두 곳의 글이 같다');
    const v = B.b.plans.verb(lead, { action: 'new', name: '수집' });
    const nl = writeLines(v, req('new'));
    assert.equal(nl[nl.length - 1], '굴리는 법: atrium guide lane');
    const showEmpty = showLines(B.b.plans.verb(lead, { action: 'show', plan: v.plan.no }));
    assert.equal(showEmpty[showEmpty.length - 1], '굴리는 법: atrium guide lane', '빈 레인');
    B.b.plans.verb(lead, { action: 'op', plan: v.plan.no, ops: [{ op: 'goal', text: '수집이 1초 안에 끝난다' }, { op: 'ms', code: 'M1', title: '하나' }] });
    const showMine = showLines(B.b.plans.verb(lead, { action: 'show', plan: v.plan.no }));
    assert.equal(showMine[showMine.length - 1], '굴리는 법: atrium guide lane', '찬 레인');
    const showOther = showLines(B.b.plans.verb(w, { action: 'show', plan: v.plan.no }));
    assert.ok(!showOther.includes('굴리는 법: atrium guide lane'), '관리자가 아니면 없다');
    const give = B.b.plans.verb(lead, { action: 'owner', plan: String(v.plan.no), owner: 'w2' });
    assert.ok(!writeLines(give, req('owner')).includes('굴리는 법: atrium guide lane'), '넘겨준 쪽');
    const take = B.b.plans.verb(lead, { action: 'owner', plan: String(v.plan.no), owner: 'me' });
    const tl = writeLines(take, req('owner'));
    assert.equal(tl[tl.length - 1], '굴리는 법: atrium guide lane', '넘겨받은 쪽');
  } finally { await B.stop(); }
});

// ---------- C8 끈 레인·레인 없는 판 ----------
test('P504 C8 끈 레인은 자동 카드가 열려도 깨우지 않고 흔적도 없으며 P306 줄은 그대로, 레인 없는 판의 전달에는 흔적·레인 글이 없다', async () => {
  const B = await board();
  try {
    const { lead, planId } = await lane(B);
    await H(B.b)['plan.drive']({ planId, on: false }, null);
    card(B, lead, { kind: 'decide', auto: true });
    await check(B, planId, ['M1.1']);
    await tick(600);
    assert.equal(wakes(lead).length, 0);
    assert.equal(wakeRows(B, planId).length, 0);
    const other = B.add('other');
    B.b.queue.enqueue(other.sessionId, '안녕', { origin: { kind: 'human' } });
    B.b.queue.enqueue(lead.sessionId, '다음 일', { origin: { kind: 'human' } });
    await until(() => other.texts.length === 1 && lead.texts.length === 1);
    assert.equal(other.texts[0], '안녕');
    assert.equal(lead.texts[0], '[목표] 수집 M1.1 체크(사용자) · M1 1/2\n\n다음 일', 'P306 줄 그대로(고치기 전 글과 같은 바이트)');
  } finally { await B.stop(); }
});

test('P504 C4 판처럼 대기열이 LaneDrive보다 나중에 생겨도(backend.mjs: Branch가 먼저) 깨우는 글이 들어가면 흔적을 쓰고, 취소되면 되돌린다', async () => {
  const B = await board();
  try {
    const { lead, planId } = await lane(B);
    B.b.laneDrive.stop();
    const late = { ...B.b }; delete late.queue; // 생성자 때는 대기열이 없다
    const ld = new LaneDrive(late, { wakeMs: 150, nudgeMs: 60_000, tickMs: 100, pokeMs: 10, cap: 8, stallGraceMs: 30 });
    late.queue = B.b.queue; B.b.laneDrive = ld;
    await check(B, planId, ['M1.1']);
    await until(() => wakes(lead).length === 1);
    await until(() => wakeRows(B, planId).length === 1);
    assert.equal(wakeRows(B, planId)[0].summary, '보드가 깨움: @lead, 바뀜 1');
    // 취소된 깨우는 글은 모인 것을 되돌린다(P501 restore가 실제 판에서도 돈다)
    const q = B.b.queue; const orig = q.enqueue.bind(q); let cancelled = null;
    q.enqueue = (sid, text, o) => { const d = orig(sid, text, o); if (!cancelled && WAKE(text)) { cancelled = d.deliveryId; queueMicrotask(() => q.cancel(d.deliveryId)); } return d; };
    await check(B, planId, ['M1.2']);
    await until(() => cancelled && evs(B.b, 'lane_wake_back').length === 1);
    q.enqueue = orig;
    await until(() => wakes(lead).length === 2);
    assert.match(wakes(lead)[1], /M1\.2 체크\(사용자\)/, '되돌린 바뀜이 다음 글로 간다');
    ld.stop();
  } finally { await B.stop(); }
});

// ---------- 대기열 손(판의 만드는 차례) ----------
test('P504 판의 만드는 차례(Branch가 대기열보다 먼저)에서 끈 레인(P306) 줄을 실은 전달이 실패하면 모인 줄이 되돌아와 다음 글에 실린다', async () => {
  const B = await board({ realOrder: true });
  try {
    const { lead, planId } = await lane(B);
    await H(B.b)['plan.drive']({ planId, on: false }, null);
    await check(B, planId, ['M1.1']);
    assert.equal(B.b.planNotes.pendingCount(lead.sessionId), 1);
    B.b.failSend = (sid, text) => sid === lead.sessionId && text.includes('[목표]') && text.includes('첫 글');
    B.b.queue.enqueue(lead.sessionId, '첫 글', { origin: { kind: 'human' } });
    await until(() => evs(B.b, 'plan_note_back').length === 1);
    assert.equal(B.b.planNotes.pendingCount(lead.sessionId), 1, '실패한 전달의 줄이 되돌아왔다');
    B.b.failSend = null;
    B.b.queue.enqueue(lead.sessionId, '둘째 글', { origin: { kind: 'human' } });
    await until(() => lead.texts.length === 1);
    assert.equal(lead.texts[0], '[목표] 수집 M1.1 체크(사용자) · M1 1/2\n\n둘째 글');
  } finally { await B.stop(); }
});

test('P504 판의 만드는 차례에서 켠 레인 줄을 실은 전달이 실패하면 레인 기록으로 되돌아가 다음 글에 실린다', async () => {
  const B = await board({ realOrder: true, drive: { wakeMs: 60_000 } });
  try {
    const { lead, planId } = await lane(B);
    await check(B, planId, ['M1.1']);
    assert.equal(B.b.laneDrive.row(planId).pending.human.length, 1);
    B.b.failSend = (sid, text) => sid === lead.sessionId && text.includes('첫 글');
    B.b.queue.enqueue(lead.sessionId, '첫 글', { origin: { kind: 'human' } });
    await until(() => evs(B.b, 'plan_note_back').length === 1);
    assert.equal(B.b.laneDrive.row(planId).pending.human.length, 1, '켠 레인의 줄이 레인 기록으로 되돌아왔다');
    B.b.failSend = null;
    B.b.queue.enqueue(lead.sessionId, '둘째 글', { origin: { kind: 'human' } });
    await until(() => lead.texts.length === 1);
    assert.match(lead.texts[0], /^\[목표\] 수집 M1\.1 체크\(사용자\)/);
  } finally { await B.stop(); }
});

test('P504 판의 만드는 차례에서 깨우는 글이 들어가면 흔적을 쓴다(LaneDrive 대기열 손)', async () => {
  const B = await board({ realOrder: true });
  try {
    const { lead, planId } = await lane(B);
    await check(B, planId, ['M1.1']);
    await until(() => wakes(lead).length === 1);
    await until(() => wakeRows(B, planId).length === 1);
    assert.equal(wakeRows(B, planId)[0].summary, '보드가 깨움: @lead, 바뀜 1');
  } finally { await B.stop(); }
});

// ---------- 리드 확인 1: 자동 카드가 다른 막는 조건을 건너뛰지 않는다 ----------
const BLOCKS = [
  ['맡긴 일이 돎', 'units', (B, lead) => { const w = B.add('w9'); B.b.store.insertUnit({ id: 'ux9', from: lead.sessionId, to: w.sessionId, origin: 'child', spec: 'x', status: 'open', createdAt: Date.now() }); return () => B.b.store.updateUnit('ux9', { status: 'done', closedAt: Date.now() }); }],
  ['줄 선 전달', 'queued', (B, lead) => { const q = B.b.queue; const pend = q.pending.bind(q); q.pending = (sid) => (sid === lead.sessionId ? 1 : pend(sid)); return () => { q.pending = pend; }; }],
  ['하위의 질문 창', 'child_ask', (B, lead) => { const w = B.add('w8'); w.rt.askRoute = { key: 'k', parentId: lead.sessionId, since: Date.now(), escalated: null }; return () => { w.rt.askRoute = null; }; }],
  ['할 일 정리가 도는 중', 'settling', (B, lead) => { const t = B.b.decisions.tidying; t.set(lead.sessionId, (t.get(lead.sessionId) || 0) + 1); return () => t.set(lead.sessionId, t.get(lead.sessionId) - 1); }],
];
for (const [what, why, make] of BLOCKS) {
  test('P504 리드 확인 1: 자동 카드가 열려 있어도 ' + what + '이면 모인 것 깨우기를 막는다(풀리면 깨운다)', async () => {
    const B = await board();
    try {
      const { lead, planId } = await lane(B);
      const auto = card(B, lead, { kind: 'decide', auto: true });
      const undo = make(B, lead);
      assert.equal(B.b.laneDrive.blockedWhy(lead.sessionId, { wake: true }), why);
      assert.equal(B.b.laneDrive.blockedWhy(lead.sessionId), 'card', '재촉 갈래는 카드가 먼저 막는다');
      await check(B, planId, ['M1.1']);
      await tick(500);
      assert.equal(wakes(lead).length, 0);
      undo(); B.b.laneDrive.poke();
      await until(() => wakes(lead).length === 1);
      endCard(B, auto);
    } finally { await B.stop(); }
  });
}

// ---------- 리드 확인 2: 카드에 답하는 것도 사람 입력(연속 깨운 수 0) ----------
test('P504 리드 확인 2: 사람이 그 관리자의 카드에 답하면(결정·했음·확인) 연속 깨운 수가 0이 된다. 무시·미루기는 아니다', async () => {
  const B = await board();
  try {
    const { lead } = await lane(B);
    const LD = B.b.laneDrive; const D = B.b.decisions;
    const runs = [
      ['결정 답', { kind: 'decide' }, (d) => D.answer({ id: d.id, answer: '예' }, null), true],
      ['했음', { kind: 'do', tell: true }, (d) => D.did({ id: d.id }, null), true],
      ['확인', { kind: 'check' }, (d) => D.checked({ id: d.id, ok: true }, null), true],
      ['무시', { kind: 'decide' }, (d) => D.ignore({ id: d.id }, null), false],
      ['미루기', { kind: 'decide' }, (d) => D.snooze({ id: d.id, until: Date.now() + 3_600_000 }, null), false],
    ];
    for (const [what, extra, act, resets] of runs) {
      LD.setWakes(lead.sessionId, 5);
      const d = card(B, lead, extra);
      act(d);
      assert.equal(LD.wakesOf(lead.sessionId), resets ? 0 : 5, what);
    }
  } finally { await B.stop(); }
});

test('P504 리드 확인 2: 자동 카드에 답이 늦어도 사람이 카드에 답하면 상한 카드까지 가지 않는다(확인된 합침으로 거듭 깨움)', async () => {
  const B = await board({ drive: { cap: 2 } });
  try {
    const { lead, planId } = await lane(B);
    const LD = B.b.laneDrive;
    const r = () => B.b.store.getPlan(planId);
    const wakeEvs = () => evs(B.b, 'lane_wake').length;
    card(B, lead, { kind: 'decide', auto: true }); // 사람이 늦게 답하는 자동 카드(깨우기를 막지 않는다)
    LD.gatherWork(r(), [['work:M1.1', 'M1.1 @w1 병합됨']]);
    await until(() => wakeEvs() === 1 && lead.texts.length === 1);
    const hand = card(B, lead, { kind: 'check', timing: 'next' }); // --no-wait 확인 카드(깨우기를 막지 않는다)에 사람이 답한다
    B.b.decisions.checked({ id: hand.id, ok: true }, null);
    assert.equal(LD.wakesOf(lead.sessionId), 0, '답이 수를 0으로');
    await tick(300);
    LD.gatherWork(r(), [['work:M1.2', 'M1.2 @w1 병합됨']]);
    await until(() => wakeEvs() === 2 && lead.texts.length === 2);
    LD.gatherWork(r(), [['work:M1.3', 'M1.3 @w2 병합됨']]);
    await until(() => wakeEvs() === 3 && lead.texts.length === 3);
    assert.equal(laneCards(B).length, 0, '상한 카드 없음(답이 수를 0으로)');
  } finally { await B.stop(); }
});

// ---------- 리드 확인 3: 사람이 미룬 손 카드 ----------
test('P504 리드 확인 3: 사람이 미룬 손 카드는 모인 것 깨우기를 막지 않고, 재촉·멈춤 갈래는 그대로 막는다', async () => {
  const B = await board({ drive: { nudgeMs: 250 } });
  try {
    const { lead, planId } = await lane(B);
    const LD = B.b.laneDrive;
    const d = card(B, lead, { kind: 'decide' });
    assert.equal(LD.blockedWhy(lead.sessionId, { wake: true }), 'card', '미루기 전에는 막는다');
    B.b.decisions.snooze({ id: d.id, until: Date.now() + 3_600_000 }, null);
    assert.equal(LD.blockedWhy(lead.sessionId, { wake: true }), null, '미룬 카드는 깨우기를 막지 않는다');
    assert.equal(LD.blockedWhy(lead.sessionId), 'card', '재촉·멈춤 갈래는 막는다');
    await tick(700);
    assert.equal(wakes(lead).length, 0, '모인 것 없이는 재촉하지 않는다(미룬 카드가 막음)');
    await check(B, planId, ['M1.1']);
    await until(() => wakes(lead).length === 1);
    assert.match(wakes(lead)[0], /쉬는 동안 레인이 바뀌었다/);
    assert.match(wakes(lead)[0], /사람에게 물은 것 1개는 아직 답이 없다/);
  } finally { await B.stop(); }
});

test('P504 관리자의 plan show "남이 바꾼 것"에 깨운 흔적(op wake)은 없고, 같은 때의 사람 바뀜은 있다', async () => {
  const B = await board();
  try {
    const { lead, planId, no } = await lane(B);
    B.b.plans.verb(lead, { action: 'show', plan: no }); // 지난번 본 때
    await check(B, planId, ['M1.1']);
    await until(() => wakeRows(B, planId).length === 1);
    const x = B.b.plans.verb(lead, { action: 'show', plan: no });
    assert.ok(x.otherChanges.some((l) => l.op === 'check'), '사람의 체크는 보인다');
    assert.ok(!x.otherChanges.some((l) => l.op === 'wake'), '깨운 흔적은 남이 바꾼 것이 아니다');
    assert.doesNotMatch(showLines(x).join('\n'), /보드가 깨움/);
  } finally { await B.stop(); }
});

// ---------- 리드 확인(ready 2) 1: 판이 둔 카드(합의 카드·예약 놓침 카드)는 모인 것 깨우기를 막지 않는다 ----------
test('P504 합의 카드(atrium plan propose)가 열려 있어도 사람 체크·확인된 합침이 관리자를 깨운다. 재촉·멈춤 갈래는 막는다', async () => {
  const B = await board();
  try {
    const { lead, planId, no } = await lane(B);
    B.b.plans.verb(lead, { action: 'op', plan: no, ops: [{ op: 'goal', text: '수집이 1초 안에 끝난다' }] });
    const p = B.b.plans.verb(lead, { action: 'propose', plan: no });
    const agree = B.b.decisions.store().openDecisions(lead.sessionId).find((d) => d.lane && d.lane.kind === 'agree');
    assert.ok(agree, '합의 카드가 열렸다: ' + JSON.stringify(p).slice(0, 200));
    assert.equal(agree.auto, false); assert.equal(agree.timing, null);
    assert.equal(B.b.laneDrive.blockedWhy(lead.sessionId, { wake: true }), null, '깨우기 갈래는 막지 않는다');
    assert.equal(B.b.laneDrive.blockedWhy(lead.sessionId), 'card', '재촉·멈춤 갈래는 막는다');
    await check(B, planId, ['M1.1']);
    await until(() => wakes(lead).length === 1);
    B.b.laneDrive.gatherWork(B.b.store.getPlan(planId), [['work:M1.2', 'M1.2 @w1 병합됨']]);
    await until(() => wakes(lead).length === 2);
    assert.equal(B.b.decisions.store().getDecision(agree.id).state, 'open', '합의 카드는 열린 채');
  } finally { await B.stop(); }
});

test('P504 판이 관리자 세션에 둔 카드(예약 놓침 "지금 보낼까요?", 판이 받는 카드)는 깨우기를 막지 않고, 같은 꼴의 손 카드(atrium ask)는 막는다', async () => {
  const B = await board();
  try {
    const { lead, planId } = await lane(B);
    const D = B.b.decisions;
    const bc = D.boardCard(lead.sessionId, { question: '예약 #1이 지났다. 지금 보낼까요?', options: ['지금 보냄', '버림'] });
    D.claim(bc.id, () => {});
    assert.equal(B.b.laneDrive.blockedWhy(lead.sessionId, { wake: true }), null, '판이 받는 카드');
    const hand = card(B, lead, { kind: 'decide' }); // 대조: 손으로 만든 atrium ask
    assert.equal(B.b.laneDrive.blockedWhy(lead.sessionId, { wake: true }), 'card', '손 카드는 막는다');
    await check(B, planId, ['M1.1']);
    await tick(500);
    assert.equal(wakes(lead).length, 0);
    endCard(B, hand); B.b.laneDrive.poke();
    await until(() => wakes(lead).length === 1);
    assert.equal(D.store().getDecision(bc.id).state, 'open');
  } finally { await B.stop(); }
});
