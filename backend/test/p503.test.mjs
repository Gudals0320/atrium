// P503 단위 시험: 레인 계약(plan.mjs 칸·연산, lane-contract.mjs 근거·카드, plan-board 연결). 고치기 전 plan.mjs·plan-cli.mjs(test/fixtures/p503-before, d921f18a)와 견준다.
// 진짜 저장소·전달 대기열·Branch, 가짜 에이전트(p501 시험의 틀). herdr·hc와 claude 없이 돈다.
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

const HERE = path.dirname(fileURLToPath(import.meta.url));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-p503-'));
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 3000) { const t0 = Date.now(); while (!fn()) { if (Date.now() - t0 > ms) throw new Error('until: 시간 초과'); await tick(10); } }

// ---------- 가짜 판: 진짜 저장소·전달 대기열·Branch, 가짜 에이전트 ----------
async function board({ dir = tmp(), drive = {} } = {}) {
  const store = new Store(path.join(dir, 'board.db'));
  const ws = await workspaceOf(dir);
  if (!store.getWorkspace || !store.getWorkspace(ws.key)) try { store.insertWorkspace({ ...ws, createdAt: 1 }); } catch {}
  const cfg = { profile: 'dev', terminalSession: 'atrium-dev-p503test', port: 0, dataDir: dir, sessionsDir: path.join(dir, 'sessions'), inputQuietMs: 3000, submitConfirmMs: 3000, deliveryMaxWaitMs: 60000, submitRetries: 0 };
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

import { PLAN, applyPlanOp, applyPlanOps, validatePlanDoc, planMarkdown, planSummary, userCriteria, findCrit, findBound } from '../src/plan.mjs';
import { parsePlanArgs, showLines, writeLines, LANE_GUIDE_HINT } from '../src/plan-cli.mjs';
import { progressSig, isLaneCard, LANE_SID } from '../src/lane-drive.mjs';
import { isWeakCard, proposeText, weakCardText, contractSig, underOtherTree, AGREE, AGREE_FIX } from '../src/lane-contract.mjs';
import * as OLD from './fixtures/p503-before/plan.mjs';
import * as OLDCLI from './fixtures/p503-before/plan-cli.mjs';

// ---------- P503 ----------
const H = (b) => b.plans.handlers();
const evs = (b, kind) => b.store.db.prepare('SELECT * FROM events WHERE kind = ?').all(kind).map((e) => JSON.parse(e.data));
const WAKE = (t) => t.startsWith('[Atrium 보드]') && t.includes('쉬는 동안 레인이 바뀌었다');
const wakes = (s) => s.texts.filter(WAKE);
const AG = { by: 'lead', via: 'agent', sessionId: 'S-lead' };
const HU = { by: 'user', via: 'pc' };
const codeOf = (f) => { try { f(); } catch (e) { return e.code; } return null; };
const errOf = (f) => { try { f(); } catch (e) { return e; } return null; };
// 관리자와 레인 하나(M1: 항목 둘, head)
async function lane(B, { name = '수집', lead = null, items = ['첫째', '둘째'] } = {}) {
  const l = lead || B.add('lead');
  const v = B.b.plans.verb(l, { action: 'new', name });
  B.b.plans.verb(l, { action: 'op', plan: v.plan.no, ops: [{ op: 'goal', text: '수집을 끝낸다' }, { op: 'ms', code: 'M1', title: '하나' }, ...items.map((t) => ({ op: 'itemAdd', ms: 'M1', text: t }))] });
  return { lead: l, planId: v.plan.planId, no: v.plan.no };
}
const op = (B, s, ops, extra = {}) => B.b.plans.verb(s, { action: 'op', plan: 1, ...extra, ops: Array.isArray(ops) ? ops : [ops] }); // 관리자가 아닌 세션도 고르게 --plan 1
const hop = (B, planId, o) => H(B.b)['plan.op']({ planId, op: o }, null);
const docOf = (B, planId) => B.b.store.getPlan(planId).doc;
// 일 단위를 레인 항목에 잇는다(맡긴 일). status: done | open | failed
function unitFor(B, { id, from, to, planId, item, status = 'done', legacy = false }) {
  const u = { id, from: from.sessionId, to: to.sessionId, origin: 'child', spec: 'x', status, createdAt: Date.now(), closedAt: status === 'open' ? null : Date.now() };
  B.b.store.insertUnit(u);
  if (legacy) B.b.store.addUnitLane({ unitId: id, planId, item }); // 만든 쪽 기록 없이(옛 판의 이음)
  else B.b.laneWork.addLinks(u, { planId, items: [item], reopen: {} }, from); // 판이 이을 때와 같은 길(만든 쪽 기록도)
}
const ev = (p) => ({ ref: p, abs: p });

// 옛 문서 표본(새 칸 없음): 빈 것, 목표만, 측정값·여러 마일스톤·항목·체크·메모·미루기·끝남
const D = (s) => structuredClone(s);
const OLD_DOCS = [
  { version: 1, goal: null, metrics: [], focus: null, milestones: [], nextItem: {} },
  { goal: '하나' },
  { version: 1, name: '수집', goal: '수집을 끝낸다', metrics: [{ id: 'm1', name: '건수', target: '100', now: '40', unit: '건' }], focus: 'M2',
    milestones: [
      { code: 'M1', title: '시작', purpose: '틀', doneWhen: '모두 됨\n두 줄', state: 'done', doneAt: 1700000000000, items: [{ id: 'M1.1', text: '가', note: null, who: 'head', done: { at: 1, by: 'lead', via: 'agent' }, snoozeUntil: null }] },
      { code: 'M2', title: '둘', purpose: null, doneWhen: null, state: 'open', doneAt: null, items: [{ id: 'M2.1', text: '나', note: '메모\n둘', who: 'user', done: null, snoozeUntil: 1900000000000 }, { id: 'M2.3', text: '다', who: 'head', done: true }] },
    ], nextItem: { M1: 2, M2: 5 } },
];

test('P503 C1 순수: 계약 줄·끝내는 때·기준을 쓰고 읽는다. 기준 번호는 다시 쓰지 않고, 코드를 바꾸면 기준 ID·from도 따라간다', () => {
  let d = OLD.emptyPlan();
  ({ doc: d } = applyPlanOps(d, [{ op: 'ms', code: 'M1', title: '하나' }, { op: 'itemAdd', ms: 'M1', text: '가' }, { op: 'itemAdd', ms: 'M1', text: '나', from: 'M1.1' },
    { op: 'bound', text: '결제는 하지 않는다', kind: 'out', why: '범위' }, { op: 'bound', text: 'API 1.0 그대로', kind: 'must' }, { op: 'bound', text: '사용자 100명', kind: 'assumed', why: '추정' },
    { op: 'stop', text: '데이터가 지워지면 바로 멈춘다' },
    { op: 'crit', code: 'M1', text: '가져오기가 된다', check: '시험 p1' }, { op: 'crit', code: 'M1', text: '화면이 맞다', check: '사람이 본다', who: 'user' }, { op: 'crit', code: 'M1', text: '셋째', check: 'x' }], { actor: AG }));
  assert.deepEqual(d.bounds.map((b) => [b.id, b.kind, b.why]), [['b1', 'out', '범위'], ['b2', 'must', null], ['b3', 'assumed', '추정']]);
  assert.equal(d.stop, '데이터가 지워지면 바로 멈춘다');
  assert.deepEqual(d.milestones[0].criteria.map((c) => [c.id, c.who, c.state]), [['M1.c1', 'head', 'open'], ['M1.c2', 'user', 'open'], ['M1.c3', 'head', 'open']]);
  assert.equal(d.milestones[0].items[1].from, 'M1.1');
  assert.equal('from' in d.milestones[0].items[0], false, '--from이 없으면 칸도 없다');
  // 지운 번호는 다시 쓰지 않는다(M1.c3을 지워도 다음은 c4)
  ({ doc: d } = applyPlanOps(d, [{ op: 'critRm', id: 'M1.c3' }, { op: 'crit', code: 'M1', text: '넷째', check: 'y' }], { actor: AG }));
  assert.deepEqual(d.milestones[0].criteria.map((c) => c.id), ['M1.c1', 'M1.c2', 'M1.c4']);
  // 코드를 바꾸면 기준 ID, nextCrit, from이 따라간다
  ({ doc: d } = applyPlanOps(d, [{ op: 'ms', code: 'M1', newCode: 'A1' }], { actor: AG }));
  assert.deepEqual(d.milestones[0].criteria.map((c) => c.id), ['A1.c1', 'A1.c2', 'A1.c4']);
  assert.deepEqual(d.nextCrit, { A1: 5 });
  assert.equal(d.milestones[0].items[1].from, 'A1.1');
  ({ doc: d } = applyPlanOps(d, [{ op: 'crit', code: 'A1', text: '다섯', check: 'z' }], { actor: AG }));
  assert.equal(d.milestones[0].criteria[3].id, 'A1.c5');
  // 항목을 옮기면 그 항목을 가리키는 from도 바뀐다
  ({ doc: d } = applyPlanOps(d, [{ op: 'ms', code: 'M2', title: '둘' }, { op: 'itemEdit', id: 'A1.1', move: 'M2' }], { actor: AG }));
  assert.equal(d.milestones[0].items[0].from, 'M2.1');
  // --from은 있는 항목이나 이 레인에 이어진 일이어야 한다(거절과 허용 짝)
  assert.equal(codeOf(() => applyPlanOp(d, { op: 'itemAdd', ms: 'M2', text: 'x', from: 'u-none' }, { actor: AG, lane: { unitLinked: () => false } })), 'not_found');
  assert.equal(applyPlanOp(d, { op: 'itemAdd', ms: 'M2', text: 'x', from: 'u-1' }, { actor: AG, lane: { unitLinked: (id) => id === 'u-1' } }).doc.milestones[1].items.at(-1).from, 'u-1');
  // 상한
  let many = OLD.emptyPlan();
  ({ doc: many } = applyPlanOp(many, { op: 'ms', code: 'M1', title: 'x' }));
  for (let i = 0; i < PLAN.critsMax; i++) many = applyPlanOp(many, { op: 'crit', code: 'M1', text: 't' + i, check: 'c' }).doc;
  assert.equal(codeOf(() => applyPlanOp(many, { op: 'crit', code: 'M1', text: 'over', check: 'c' })), 'too_many');
  for (let i = 0; i < PLAN.boundsMax; i++) many = applyPlanOp(many, { op: 'bound', text: 'b' + i, kind: 'out' }).doc;
  assert.equal(codeOf(() => applyPlanOp(many, { op: 'bound', text: 'over', kind: 'out' })), 'too_many');
  assert.equal(codeOf(() => applyPlanOp(applyPlanOp(OLD.emptyPlan(), { op: 'ms', code: 'M1', title: 'x' }).doc, { op: 'crit', code: 'M1', text: 'x'.repeat(301), check: 'c' })), 'too_long');
  assert.equal(codeOf(() => applyPlanOp(many, { op: 'stop', text: 'x'.repeat(201) })), 'too_long');
  assert.equal(codeOf(() => applyPlanOp(OLD.emptyPlan(), { op: 'bound', text: 'x', kind: 'maybe' })), 'bad_request');
  // 요약과 사람 기준(미룬 것은 snoozed, 사람의 미루기)
  const s = planSummary(d);
  assert.deepEqual(s.milestones[0].crit, { total: 4, pass: 0, fail: 0, blocked: 0, open: 4 });
  assert.deepEqual(s.milestones[1].crit, { total: 0, pass: 0, fail: 0, blocked: 0, open: 0 });
  assert.deepEqual(userCriteria(d), [], 'P507: 확인 요청 전 사람 기준은 싣지 않는다');
  d = applyPlanOp(d, { op: 'ready', id: 'A1.c2' }, { actor: AG }).doc; // P507
  assert.deepEqual(userCriteria(d).map((c) => [c.id, c.ms, c.snoozed]), [['A1.c2', 'A1', false]]);
  const later = Date.now() + 3600_000;
  const sn = applyPlanOp(d, { op: 'snooze', id: 'A1.c2', until: later }, { actor: HU });
  assert.equal(findCrit(sn.doc, 'A1.c2').crit.snoozeUntil, later);
  assert.equal(userCriteria(sn.doc)[0].snoozed, true);
  assert.equal(sn.log[0].op, 'snooze', '미루기 연산이라 관리자에게 모이지 않는다(plan-notify QUIET_OPS)');
});

test('P503 C4 끝내기: 통과 안 된 기준이 있으면 에이전트는 --why, 사람은 confirm이 있어야 닫히고 closedWhy가 남는다. 기준 없는 마일스톤은 그대로', () => {
  let d = applyPlanOps(OLD.emptyPlan(), [{ op: 'ms', code: 'M1', title: '하나' }, { op: 'crit', code: 'M1', text: '가', check: 'x' }, { op: 'crit', code: 'M1', text: '나', check: 'y' }, { op: 'ms', code: 'M2', title: '둘' }], { actor: AG }).doc;
  d = applyPlanOp(d, { op: 'pass', id: 'M1.c1', evidence: [{ kind: 'unit', ref: 'u1' }] }, { actor: AG }).doc;
  const e = errOf(() => applyPlanOp(d, { op: 'msDone', code: 'M1' }, { actor: AG }));
  assert.equal(e.code, 'criteria_open');
  assert.deepEqual(e.open.map((c) => c.id), ['M1.c2'], '남은 기준을 보여 준다');
  assert.match(e.message, /--why/);
  const r = applyPlanOp(d, { op: 'msDone', code: 'M1', why: '다음 단계로 옮김' }, { actor: AG });
  assert.equal(r.doc.milestones[0].state, 'done');
  assert.deepEqual({ ...r.doc.milestones[0].closedWhy, at: 0 }, { why: '다음 단계로 옮김', open: ['M1.c2'], by: 'lead', at: 0 });
  assert.match(r.log[0].summary, /M1 끝냄\(통과 안 된 기준 M1\.c2, 까닭: 다음 단계로 옮김\)/);
  assert.deepEqual(r.result.forced.open, ['M1.c2']);
  const back = applyPlanOp(r.doc, { op: 'msReopen', code: 'M1' }, { actor: AG });
  assert.equal('closedWhy' in back.doc.milestones[0], false, '다시 열면 지운다');
  // 사람: confirm 없이는 criteria_open, confirm이면 까닭 없이 닫힌다
  assert.equal(codeOf(() => applyPlanOp(d, { op: 'msDone', code: 'M1' }, { actor: HU })), 'criteria_open');
  const h = applyPlanOp(d, { op: 'msDone', code: 'M1', confirm: true }, { actor: HU });
  assert.equal(h.doc.milestones[0].closedWhy.why, '');
  // 모두 통과면 까닭 없이 닫힌다
  const all = applyPlanOp(d, { op: 'pass', id: 'M1.c2', evidence: [{ kind: 'unit', ref: 'u2' }] }, { actor: AG });
  assert.equal(all.log.at(-1).op, 'critAll', '모두 통과: 닫을 차례 한 줄');
  const ok = applyPlanOp(all.doc, { op: 'msDone', code: 'M1' }, { actor: AG });
  assert.equal('closedWhy' in ok.doc.milestones[0], false);
  // 기준 없는 마일스톤은 고치기 전과 같다
  const plain = applyPlanOp(d, { op: 'msDone', code: 'M2' }, { actor: AG });
  const old = OLD.applyPlanOp(OLD.emptyPlan(), { op: 'ms', code: 'M2', title: '둘' }).doc;
  assert.deepEqual(OLD.applyPlanOp(old, { op: 'msDone', code: 'M2' }, { now: 5 }).doc.milestones[0], applyPlanOp(old, { op: 'msDone', code: 'M2' }, { now: 5 }).doc.milestones[0]);
  assert.equal('closedWhy' in plain.doc.milestones[1], false);
});

test('P503 C5 순수: 약하게 하는 변경은 종류마다 합의한 레인의 에이전트에게 --why를 요구하고 weak를 단다. 사람·합의 전·더하는 변경은 자유', () => {
  const base = applyPlanOps(OLD.emptyPlan(), [{ op: 'goal', text: '목표' }, { op: 'ms', code: 'M1', title: '하나' }, { op: 'ms', code: 'M2', title: '둘' }, { op: 'crit', code: 'M1', text: '가', check: 'x' }, { op: 'crit', code: 'M1', text: '나', check: 'y' },
    { op: 'bound', text: '안 함', kind: 'out' }, { op: 'bound', text: '지킴', kind: 'must' }, { op: 'bound', text: '가정', kind: 'assumed' }, { op: 'stop', text: '멈춤' }], { actor: AG }).doc;
  const agreed = { ...D(base), agreed: { at: 1, by: 'user', rev: 3 } };
  const weakOps = [
    ['crit', { op: 'critRm', id: 'M1.c1' }], ['crit', { op: 'critEdit', id: 'M1.c1', text: '다른 글' }], ['crit', { op: 'critEdit', id: 'M1.c1', check: '다른 확인' }],
    ['out', { op: 'boundRm', id: 'b1' }], ['must', { op: 'boundEdit', id: 'b2', text: '고침' }], ['stop', { op: 'stop', text: null }], ['stop', { op: 'stop', text: '다른 멈춤' }],
    ['ms', { op: 'msRm', code: 'M1' }], ['close', { op: 'msDone', code: 'M1' }], ['goal', { op: 'goal', text: '다른 목표' }],
  ];
  for (const [what, o] of weakOps) {
    assert.equal(codeOf(() => applyPlanOp(agreed, o, { actor: AG })), what === 'close' ? 'criteria_open' : 'why_needed', what + ': 까닭 없이 거절');
    const r = applyPlanOp(agreed, { ...o, why: '까닭 ' + what }, { actor: AG });
    const w = r.log.find((l) => l.weak);
    assert.ok(w, what + ': weak 표시');
    assert.equal(w.weak.what, what); assert.equal(w.weak.why, '까닭 ' + what);
    // 사람이 하면 까닭도 표시도 없다
    const hr = applyPlanOp(agreed, { ...o, ...(what === 'close' ? { confirm: true } : {}) }, { actor: HU });
    assert.ok(!hr.log.some((l) => l.weak), what + ': 사람은 표시 없음');
    // 합의 전: 까닭은 선택(닫기만 늘 까닭), 표시는 남는다(판이 카드를 띄우지 않는다)
    if (what !== 'close' && what !== 'goal') assert.ok(applyPlanOp(base, o, { actor: AG }).log.some((l) => l.weak), what + ': 합의 전도 거절하지 않는다');
  }
  assert.ok(!applyPlanOp(base, { op: 'goal', text: '초안 고침' }, { actor: AG }).log.some((l) => l.weak), '합의 전 목표 고침은 약하게 하는 것이 아니다');
  // 약하게 하지 않는 짝: 더하기, 가정 고침·지움, 누가만 바꿈, 통과된 마일스톤 지움, 처음 끝내는 때
  const free = [{ op: 'crit', code: 'M1', text: '다', check: 'z' }, { op: 'bound', text: '새', kind: 'out' }, { op: 'boundEdit', id: 'b3', text: '가정 고침' }, { op: 'boundRm', id: 'b3' },
    { op: 'critEdit', id: 'M1.c1', who: 'user' }, { op: 'msRm', code: 'M2' }, { op: 'itemAdd', ms: 'M1', text: '새 항목' }, { op: 'ms', code: 'M3', title: '셋' }, { op: 'critReopen', id: 'M1.c1' }];
  for (const o of free) { const r = applyPlanOp(agreed, o, { actor: AG }); assert.ok(!r.log.some((l) => l.weak), o.op + ': 표시 없음'); }
  const noStop = D(agreed); delete noStop.stop;
  assert.ok(!applyPlanOp(noStop, { op: 'stop', text: '처음' }, { actor: AG }).log.some((l) => l.weak), '처음 끝내는 때는 더하기');
});

test('P503 C2·C3 순수: pass는 근거, block은 메모, who=user는 사람만, 만든 쪽(세션 ID)은 pass 못 함, self는 관리자가 워커 없이 한 일', () => {
  let d = applyPlanOps(OLD.emptyPlan(), [{ op: 'ms', code: 'M1', title: '하나' }, { op: 'itemAdd', ms: 'M1', text: '가' }, { op: 'crit', code: 'M1', text: '가', check: 'x' }, { op: 'crit', code: 'M1', text: '사람', check: 'y', who: 'user' }], { actor: AG }).doc;
  const EV = [{ kind: 'file', ref: 'docs/a.md' }];
  assert.equal(codeOf(() => applyPlanOp(d, { op: 'pass', id: 'M1.c1' }, { actor: AG })), 'evidence_needed');
  assert.equal(applyPlanOp(d, { op: 'pass', id: 'M1.c1', evidence: EV }, { actor: AG }).doc.milestones[0].criteria[0].state, 'pass');
  assert.equal(applyPlanOp(d, { op: 'fail', id: 'M1.c1' }, { actor: AG }).doc.milestones[0].criteria[0].state, 'fail', 'fail은 근거 없이도');
  assert.equal(codeOf(() => applyPlanOp(d, { op: 'block', id: 'M1.c1' }, { actor: AG })), 'bad_request');
  assert.equal(applyPlanOp(d, { op: 'block', id: 'M1.c1', note: '서버가 없다' }, { actor: AG }).doc.milestones[0].criteria[0].state, 'blocked');
  assert.equal(codeOf(() => applyPlanOp(d, { op: 'pass', id: 'M1.c2', evidence: EV }, { actor: AG })), 'not_permitted', 'who=user pass는 사람만');
  assert.equal(codeOf(() => applyPlanOp(d, { op: 'fail', id: 'M1.c2' }, { actor: AG })), 'not_permitted');
  assert.equal(applyPlanOp(d, { op: 'block', id: 'M1.c2', note: '사람이 없다' }, { actor: AG }).doc.milestones[0].criteria[1].state, 'blocked', '에이전트는 block만');
  assert.equal(codeOf(() => applyPlanOp(d, { op: 'critCheck', id: 'M1.c2', ok: true }, { actor: AG })), 'not_permitted', 'critCheck는 사람 연산');
  const hc = applyPlanOp(applyPlanOp(d, { op: 'ready', id: 'M1.c2' }, { actor: AG }).doc, { op: 'critCheck', id: 'M1.c2', ok: false, note: '버튼이 없다' }, { actor: HU }); // P507: 요청 뒤
  assert.deepEqual([hc.doc.milestones[0].criteria[1].state, hc.doc.milestones[0].criteria[1].by, hc.doc.milestones[0].criteria[1].note], ['fail', 'user', '버튼이 없다']);
  assert.equal(codeOf(() => applyPlanOp(d, { op: 'critCheck', id: 'M1.c1', ok: true }, { actor: HU })), 'not_permitted', '사람 확인은 who=user 기준만');
  // 만든 쪽: 세션 ID로 가린다(이름은 보지 않는다)
  const lane = (makers, linked = makers.length > 0) => ({ owner: 'S-lead', ownerName: 'lead', makers: () => new Set(makers), linked: () => linked });
  const W1 = { by: 'w1', via: 'agent', sessionId: 'S-w1' };
  const e = errOf(() => applyPlanOp(d, { op: 'pass', id: 'M1.c1', evidence: EV }, { actor: W1, lane: lane(['S-w1']) }));
  assert.equal(e.code, 'maker');
  assert.match(e.message, /관리자\(@lead\)/, '누가 찍어야 하는지 말한다');
  assert.equal(codeOf(() => applyPlanOp(d, { op: 'pass', id: 'M1.c1', evidence: EV }, { actor: { ...W1, by: '다른이름' }, lane: lane(['S-w1']) })), 'maker', '이름을 바꿔도 같다');
  assert.equal(applyPlanOp(d, { op: 'fail', id: 'M1.c1' }, { actor: W1, lane: lane(['S-w1']) }).doc.milestones[0].criteria[0].state, 'fail', '만든 쪽도 fail은 된다');
  assert.equal(applyPlanOp(d, { op: 'pass', id: 'M1.c1', evidence: EV }, { actor: { ...W1, by: 'w1' }, lane: lane(['S-other']) }).doc.milestones[0].criteria[0].state, 'pass', '같은 이름이어도 다른 세션 ID면 된다');
  // self: 관리자 + 이어진 일 없음 + 체크된 항목
  const checked = applyPlanOp(d, { op: 'check', ids: ['M1.1'] }).doc;
  assert.equal(applyPlanOp(checked, { op: 'pass', id: 'M1.c1', evidence: EV }, { actor: AG, lane: lane([], false) }).doc.milestones[0].criteria[0].self, true);
  assert.equal(applyPlanOp(checked, { op: 'pass', id: 'M1.c1', evidence: EV }, { actor: AG, lane: lane(['S-w1'], true) }).doc.milestones[0].criteria[0].self, false, '워커가 한 일이면 self 아님');
  assert.equal(applyPlanOp(d, { op: 'pass', id: 'M1.c1', evidence: EV }, { actor: AG, lane: lane([], false) }).doc.milestones[0].criteria[0].self, false, '체크된 항목이 없으면 self 아님');
  assert.equal(applyPlanOp(checked, { op: 'pass', id: 'M1.c1', evidence: EV }, { actor: { by: 'v', via: 'agent', sessionId: 'S-v' }, lane: lane([], false) }).doc.milestones[0].criteria[0].self, false, '다른 세션(확인 워커)은 self 아님');
  assert.equal(codeOf(() => applyPlanOp(d, { op: 'pass', id: 'M1.c1', evidence: Array(6).fill(EV[0]) }, { actor: AG })), 'too_many');
});

test('P503 C8 옛 문서(새 칸 없음): 가져오기·내보내기(JSON·Markdown)·보기 글이 고치기 전 코드와 바이트로 같다', () => {
  for (const raw of OLD_DOCS) {
    const a = OLD.validatePlanDoc(JSON.stringify(raw)), b = validatePlanDoc(JSON.stringify(raw));
    assert.equal(JSON.stringify(b), JSON.stringify(a), '가져온 문서');
    assert.equal(planMarkdown(b, { name: 'w · 수집' }), OLD.planMarkdown(a, { name: 'w · 수집' }), 'Markdown');
    const x = (S, doc) => ({ no: 1, name: '수집', owner: { name: 'lead', open: true }, status: 'active', drive: true, stalled: null, rev: 4, doc, summary: S.planSummary(doc, 5), manager: true, at: 10, updatedAt: 5, updatedBy: 'lead', otherChanges: [], work: {}, reopened: 0 });
    const noHint = (L) => { assert.equal(L[L.length - 1], LANE_GUIDE_HINT, 'P504: 관리자의 보기 끝 줄은 레인 안내'); return L.slice(0, -1); }; // P504가 일부러 더한 줄(관리자만)을 빼고 견준다
    for (const all of [false, true]) assert.deepEqual(noHint(showLines({ ...x({ planSummary }, b), all })), OLDCLI.showLines({ ...x(OLD, a), all }), '보기 글 all=' + all);
    // 옛 연산들도 같은 문서를 만든다
    const ops = [{ op: 'ms', code: 'M9', title: '새' }, { op: 'itemAdd', ms: 'M9', text: '가' }, { op: 'check', ids: ['M9.1'] }, { op: 'ms', code: 'M9', newCode: 'M8' }, { op: 'msDone', code: 'M8' }, { op: 'msReopen', code: 'M8' }, { op: 'goal', text: '새 목표' }, { op: 'msRm', code: 'M8' }];
    const ctx = { now: 7, actor: { by: 'lead', via: 'agent' } };
    assert.equal(JSON.stringify(applyPlanOps(b, ops, ctx).doc), JSON.stringify(OLD.applyPlanOps(a, ops, ctx).doc), '옛 연산 결과');
    assert.deepEqual(writeLines({ ok: true, rev: 5, changed: applyPlanOps(b, ops, ctx).results, log: ['x'], manager: true, plan: { doc: b } }, { action: 'op', ops }), OLDCLI.writeLines({ ok: true, rev: 5, changed: OLD.applyPlanOps(a, ops, ctx).results, log: ['x'], manager: true, plan: { doc: a } }, { action: 'op', ops }));
  }
});

test('P503 C8 새 칸이 든 문서는 내보냈다 가져와도 잃는 것이 없다(--md에도 계약과 기준이 실린다)', () => {
  let d = applyPlanOps(OLD.emptyPlan(), [{ op: 'goal', text: '목표' }, { op: 'ms', code: 'M1', title: '하나' }, { op: 'itemAdd', ms: 'M1', text: '가' }, { op: 'itemAdd', ms: 'M1', text: '나', from: 'M1.1' },
    { op: 'bound', text: '안 함', kind: 'out', why: '범위' }, { op: 'bound', text: '가정', kind: 'assumed' }, { op: 'stop', text: '멈춤' },
    { op: 'crit', code: 'M1', text: '가', check: 'x' }, { op: 'crit', code: 'M1', text: '나', check: 'y', who: 'user' }, { op: 'crit', code: 'M1', text: '다', check: 'z' }, { op: 'critRm', id: 'M1.c3' },
    { op: 'pass', id: 'M1.c1', evidence: [{ kind: 'file', ref: '.atrium/records/lane-1/M1.c1/a.md', note: '본 것' }], note: '확인' }, { op: 'msDone', code: 'M1', why: '까닭' }], { actor: AG }).doc;
  d = applyPlanOps(d, [{ op: 'boundVeto', id: 'b2', note: '아니다' }, { op: 'agree', rev: 9 }, { op: 'snooze', id: 'M1.c2', until: 1900000000000 }], { actor: HU, now: 3 }).doc;
  const back = validatePlanDoc(JSON.stringify({ name: '수집', ...d }));
  assert.deepEqual(back, d);
  assert.deepEqual(back.nextCrit, { M1: 4 }, '지운 기준 번호도 이어진다');
  const md = planMarkdown(d);
  assert.match(md, /## 계약/); assert.match(md, /- 하지 않는 것 b1: 안 함 — 까닭: 범위/); assert.match(md, /- 가정 b2: 가정 \(사람이 거부: 아니다\)/); assert.match(md, /- 끝내는 때: 멈춤/); assert.match(md, /- 합의: .* \(rev 9\)/);
  assert.match(md, /- \[통과\] M1\.c1 \(head\) 가 — 확인: x — 근거: \.atrium\/records\/lane-1\/M1\.c1\/a\.md — 메모: 확인$/m); assert.match(md, /닫은 까닭\(통과 안 된 기준 M1\.c2\): 까닭/); assert.match(md, /M1\.2 \(head\) 나 \(← M1\.1\)/);
  // 가져오기 검사: 잘못된 꼴은 문제로 모은다
  const bad = errOf(() => validatePlanDoc({ milestones: [{ code: 'M1', title: 'x', criteria: [{ text: 'a', state: 'done', evidence: [{ kind: 'web', ref: 'x' }] }] }], bounds: [{ kind: 'nope', text: 't' }] }));
  assert.equal(bad.code, 'bad_plan');
  assert.ok(bad.problems.some((p) => /criteria\[0\]\.state/.test(p)) && bad.problems.some((p) => /evidence\[0\]/.test(p)) && bad.problems.some((p) => /bounds\[0\]\.kind/.test(p)));
});

test('P503 C9 옛 코드가 새 문서를 열어도 깨지지 않는다: 연산은 새 칸을 남기고(코드 바꾸기는 기준 ID를 따라 바꾸지 않음), 옛 가져오기는 새 칸을 버린다', () => {
  const d = applyPlanOps(OLD.emptyPlan(), [{ op: 'ms', code: 'M1', title: '하나' }, { op: 'itemAdd', ms: 'M1', text: '가', from: null }, { op: 'bound', text: '안 함', kind: 'out' }, { op: 'stop', text: '멈춤' },
    { op: 'crit', code: 'M1', text: '가', check: 'x' }], { actor: AG }).doc;
  const nd = { ...d, agreed: { at: 1, by: 'user', rev: 2 } };
  const o1 = OLD.applyPlanOp(nd, { op: 'check', ids: ['M1.1'] });
  assert.deepEqual([o1.doc.bounds, o1.doc.stop, o1.doc.agreed, o1.doc.nextCrit, o1.doc.milestones[0].criteria], [nd.bounds, nd.stop, nd.agreed, nd.nextCrit, nd.milestones[0].criteria], '옛 연산은 모르는 칸을 그대로 둔다');
  assert.deepEqual(OLD.planSummary(nd).milestones[0].total, 1);
  assert.ok(OLD.planMarkdown(nd).includes('M1 하나'), '옛 Markdown도 깨지지 않는다(계약은 안 보인다)');
  const o2 = OLD.applyPlanOp(nd, { op: 'ms', code: 'M1', newCode: 'A1' });
  assert.equal(o2.doc.milestones[0].criteria[0].id, 'M1.c1', '사실: 옛 코드로 코드를 바꾸면 기준 ID는 옛 코드에 남는다');
  const o3 = OLD.validatePlanDoc(JSON.stringify(nd));
  assert.equal('bounds' in o3 || 'criteria' in o3.milestones[0], false, '사실: 옛 가져오기는 새 칸을 버린다(문서는 깨지지 않는다)');
  // 새 코드는 옛 코드가 남긴 어긋난 기준 ID를 가져올 때 고쳐 매긴다
  assert.equal(validatePlanDoc(JSON.stringify(o2.doc)).milestones[0].criteria[0].id, 'A1.c1');
});

test('P503 서명: 기준이 없는 레인은 고치기 전 서명과 같고, 기준 상태가 바뀌면 서명이 바뀐다', () => {
  const old = (r, work = {}) => { const doc = r.doc; const v = [r.status, doc.milestones.map((m) => [m.code, m.state, m.items.map((it) => { const w = work[it.id]; return [it.id, !!it.done, w ? w.state : null, w && w.units ? w.units.length : 0]; })])]; return crypto.createHash('sha1').update(JSON.stringify(v)).digest('hex').slice(0, 16); };
  for (const raw of OLD_DOCS) { const doc = validatePlanDoc(JSON.stringify(raw)); assert.equal(progressSig({ status: 'active', doc }), old({ status: 'active', doc })); }
  const d = applyPlanOps(OLD.emptyPlan(), [{ op: 'ms', code: 'M1', title: '하나' }, { op: 'crit', code: 'M1', text: '가', check: 'x' }], { actor: AG }).doc;
  const s0 = progressSig({ status: 'active', doc: d });
  const d2 = applyPlanOp(d, { op: 'pass', id: 'M1.c1', evidence: [{ kind: 'unit', ref: 'u' }] }, { actor: AG }).doc;
  assert.notEqual(progressSig({ status: 'active', doc: d2 }), s0, '기준이 통과하면 진행');
});

test('P503 C1 실판 길: CLI로 계약·기준을 쓰고 plan show·--json·export --md로 읽는다', async () => {
  const B = await board();
  const srv = await serve(B.b);
  try {
    const { lead } = await lane(B);
    const env = envOf(B.b, lead);
    const run = async (...a) => { const r = await runCli(['plan', ...a], env); assert.equal(r.code, 0, a.join(' ') + ': ' + r.stderr); return r.stdout; };
    await run('bound', '결제는 하지 않는다', '--kind', 'out', '--why', '범위 밖');
    await run('bound', '사용자는 100명', '--kind', 'assumed');
    await run('stop', '데이터가 지워지면 멈춘다');
    assert.match(await run('crit', 'M1', '가져오기가 된다', '--check', '시험 p1이 통과'), /M1\.c1 기준 더함\(head\)/);
    assert.match(await run('crit', 'M1', '화면이 맞다', '--check', '사람이 본다', '--who', 'user'), /M1\.c2은 사람이 확인한다/);
    const show = await run('show');
    assert.match(show, /하지 않는 것  b1 결제는 하지 않는다\(까닭: 범위 밖\)/); assert.match(show, /가정  b2 사용자는 100명/); assert.match(show, /끝내는 때  데이터가 지워지면 멈춘다/); assert.match(show, /합의  전/);
    assert.match(show, /기준 M1\.c1 +\[열림\] 가져오기가 된다  — 확인: 시험 p1이 통과/); assert.match(show, /기준 M1\.c2 +\[열림·요청 전\] \(사람\) 화면이 맞다/); // P507
    assert.match(show, /0\/2 · 기준 0\/2/);
    const j = JSON.parse(await run('show', '--json'));
    assert.equal(j.doc.bounds.length, 2); assert.equal(j.doc.milestones[0].criteria.length, 2); assert.deepEqual(j.summary.milestones[0].crit, { total: 2, pass: 0, fail: 0, blocked: 0, open: 2 });
    assert.match(await run('export', '--md'), /## 계약/);
    const e = await runCli(['plan', 'crit', 'M1', '글만'], env);
    assert.equal(e.code, 2); assert.match(e.stderr, /--check/);
    const bad = await runCli(['plan', 'pass', 'M1.c1'], env);
    assert.equal(bad.code, 1); assert.match(bad.stderr, /evidence_needed/);
    // plan.list 줄의 userCriteria(사람 기준, 진행 레인의 focus 마일스톤, 열림)
    assert.deepEqual((await H(B.b)['plan.list']({})).plans[0].userCriteria, [], 'P507: 요청 전에는 없다');
    assert.match(await run('ready', 'M1.c2', '--note', '설정 화면을 본다'), /M1\.c2 확인을 사람에게 요청했다/); // P507
    const list = await H(B.b)['plan.list']({});
    assert.deepEqual(list.plans[0].userCriteria.map((c) => [c.id, c.ms, c.text, c.check, c.snoozed, c.note]), [['M1.c2', 'M1', '화면이 맞다', '사람이 본다', false, '설정 화면을 본다']]);
  } finally { srv.close(); await B.stop(); }
});

test('P503 C2 근거 규칙: 없는 파일·작업 폴더 밖·비밀 꼴 이름·안 이어진 일·안 끝난 일은 거절, 있는 파일·이어진 끝난 일은 통과(거절마다 허용 짝)', async () => {
  const B = await board();
  try {
    const { lead, planId } = await lane(B);
    const wt = tmp(); const out = tmp(); // wt = 워커 워크트리(워크스페이스 뿌리 밖), out = 어느 작업 폴더도 아님
    const v = B.add('v', { cwd: wt });
    const w1 = B.add('w1');
    op(B, lead, [{ op: 'crit', code: 'M1', text: '가', check: 'x' }, { op: 'crit', code: 'M1', text: '나', check: 'y' }]);
    const pass = (s, e, id = 'M1.c1') => op(B, s, { op: 'pass', id, evidence: e });
    const state = (id = 'M1.c1') => findCrit(docOf(B, planId), id).crit;
    // 없는 파일 ↔ 있는 파일
    assert.match(errOf(() => pass(v, [ev(path.join(wt, 'none.md'))])).message, /근거 파일을 받지 않았다.*없다/);
    fs.writeFileSync(path.join(wt, 'report.md'), '보고');
    pass(v, [ev(path.join(wt, 'report.md'))]);
    const c = state();
    assert.equal(c.state, 'pass'); assert.equal(c.evidence[0].kind, 'file');
    assert.equal(c.evidence[0].ref, '.atrium/records/lane-1/M1.c1/report.md', '워크트리 파일은 .atrium/records로 복사한 것을 남긴다');
    fs.rmSync(path.join(wt, 'report.md'));
    assert.equal(fs.readFileSync(path.join(B.dir, c.evidence[0].ref), 'utf8'), '보고', '원본을 지워도 근거가 열린다');
    // 워크스페이스 안 파일은 복사하지 않고 상대 경로
    fs.mkdirSync(path.join(B.dir, 'docs'), { recursive: true }); fs.writeFileSync(path.join(B.dir, 'docs', 'in.md'), 'x');
    op(B, v, { op: 'critReopen', id: 'M1.c1' });
    pass(v, [ev(path.join(B.dir, 'docs', 'in.md'))]);
    assert.equal(state().evidence[0].ref, 'docs/in.md');
    assert.equal(fs.existsSync(path.join(B.dir, '.atrium', 'records', 'lane-1', 'M1.c1', 'in.md')), false);
    // 작업 폴더 밖 ↔ 작업 폴더 안
    fs.writeFileSync(path.join(out, 'x.md'), 'x');
    assert.match(errOf(() => pass(v, [ev(path.join(out, 'x.md'))], 'M1.c2')).message, /밖 파일/);
    // 비밀 꼴 이름 ↔ 보통 이름
    fs.writeFileSync(path.join(wt, 'api-token.txt'), 'x'); fs.writeFileSync(path.join(wt, 'notes.txt'), 'x');
    assert.match(errOf(() => pass(v, [ev(path.join(wt, 'api-token.txt'))], 'M1.c2')).message, /비밀/);
    assert.equal(state('M1.c2').state, 'open', '거절되면 바뀌지 않는다');
    // 안 이어진 일 ↔ 이어진 끝난 일, 안 끝난 일
    B.b.store.insertUnit({ id: 'u-free', from: lead.sessionId, to: w1.sessionId, origin: 'child', spec: 'x', status: 'done', createdAt: Date.now(), closedAt: Date.now() });
    assert.equal(codeOf(() => pass(v, ['u-free'], 'M1.c2')), 'evidence_unit');
    unitFor(B, { id: 'u-open', from: lead, to: w1, planId, item: 'M1.2', status: 'open' });
    assert.equal(codeOf(() => pass(v, ['u-open'], 'M1.c2')), 'evidence_unit');
    unitFor(B, { id: 'u-done', from: lead, to: w1, planId, item: 'M1.2' });
    pass(v, ['u-done', ev(path.join(wt, 'notes.txt'))], 'M1.c2');
    assert.deepEqual(state('M1.c2').evidence.map((e) => [e.kind, e.ref]), [['unit', 'u-done'], ['file', '.atrium/records/lane-1/M1.c2/notes.txt']]);
    // 받은 kind를 믿지 않는다(에이전트가 일 꼴을 꾸며도 다시 가린다)
    assert.equal(codeOf(() => op(B, v, { op: 'pass', id: 'M1.c1', evidence: [{ kind: 'unit', ref: path.join(out, 'x.md') }] })), 'bad_request');
    const e = evs(B.b, 'lane_crit');
    assert.deepEqual(e.at(-1), { planId, id: 'M1.c2', state: 'pass', self: false, evidence: 2 });
  } finally { await B.stop(); }
});

test('P503 C2 복사가 실패하면 찍지 않고, 규칙에 걸린 pass는 파일을 복사하지 않는다', async () => {
  const B = await board();
  try {
    const { lead, planId } = await lane(B);
    const wt = tmp();
    const w1 = B.add('w1', { cwd: wt });
    op(B, lead, [{ op: 'crit', code: 'M1', text: '가', check: 'x' }]);
    unitFor(B, { id: 'u1', from: lead, to: w1, planId, item: 'M1.1' });
    fs.writeFileSync(path.join(wt, 'r.md'), 'x');
    assert.equal(codeOf(() => op(B, w1, { op: 'pass', id: 'M1.c1', evidence: [ev(path.join(wt, 'r.md'))] })), 'maker');
    assert.equal(fs.existsSync(path.join(B.dir, '.atrium', 'records', 'lane-1')), false, '거절된 pass는 복사하지 않는다');
    const v = B.add('v', { cwd: wt });
    fs.mkdirSync(path.join(B.dir, '.atrium', 'records'), { recursive: true });
    fs.writeFileSync(path.join(B.dir, '.atrium', 'records', 'lane-1'), '폴더 자리에 파일'); // 복사 폴더를 만들 수 없다
    assert.equal(codeOf(() => op(B, v, { op: 'pass', id: 'M1.c1', evidence: [ev(path.join(wt, 'r.md'))] })), 'record_failed');
    assert.equal(findCrit(docOf(B, planId), 'M1.c1').crit.state, 'open');
    fs.rmSync(path.join(B.dir, '.atrium', 'records', 'lane-1'));
    op(B, v, { op: 'pass', id: 'M1.c1', evidence: [ev(path.join(wt, 'r.md'))] });
    assert.equal(findCrit(docOf(B, planId), 'M1.c1').crit.state, 'pass', '허용 짝');
  } finally { await B.stop(); }
});

test('P503 C3 만든 쪽은 pass를 못 찍고(세션 ID, 이름을 바꿔도), fail·block은 되고, 다른 세션은 찍는다. 관리자가 워커 없이 한 일은 self', async () => {
  const B = await board();
  try {
    const { lead, planId } = await lane(B);
    const w1 = B.add('w1'); const v = B.add('v');
    op(B, lead, [{ op: 'ms', code: 'M2', title: '둘' }, { op: 'itemAdd', ms: 'M2', text: '혼자 한 일' }, { op: 'crit', code: 'M1', text: '가', check: 'x' }, { op: 'crit', code: 'M2', text: '나', check: 'y' }]);
    unitFor(B, { id: 'u1', from: lead, to: w1, planId, item: 'M1.1' });
    const e = errOf(() => op(B, w1, { op: 'pass', id: 'M1.c1', evidence: ['u1'] }));
    assert.equal(e.code, 'maker'); assert.match(e.message, /관리자\(@lead\)/);
    w1.name = '새이름'; w1.agentName = '새이름';
    assert.equal(codeOf(() => op(B, w1, { op: 'pass', id: 'M1.c1', evidence: ['u1'] })), 'maker', '이름을 바꿔도 세션 ID로 가린다');
    op(B, w1, { op: 'fail', id: 'M1.c1', note: '아직' });
    op(B, w1, { op: 'block', id: 'M1.c1', note: '서버' });
    op(B, v, { op: 'pass', id: 'M1.c1', evidence: ['u1'] });
    let c = findCrit(docOf(B, planId), 'M1.c1').crit;
    assert.deepEqual([c.state, c.self, c.by], ['pass', false, 'v']);
    // 관리자도 M1에는 일이 이어져 있어 self 아님, M2는 이어진 일이 없고 체크됨 → self
    op(B, lead, { op: 'critReopen', id: 'M1.c1' }); op(B, lead, { op: 'pass', id: 'M1.c1', evidence: ['u1'] });
    assert.equal(findCrit(docOf(B, planId), 'M1.c1').crit.self, false);
    op(B, lead, { op: 'check', ids: ['M2.1'] });
    fs.writeFileSync(path.join(B.dir, 'note.md'), 'x');
    op(B, lead, { op: 'pass', id: 'M2.c1', evidence: [ev(path.join(B.dir, 'note.md'))] });
    assert.equal(findCrit(docOf(B, planId), 'M2.c1').crit.self, true);
    assert.match(B.b.plans.showFor(lead, B.b.store.getPlan(planId), { all: true }) && showLines(B.b.plans.showFor(lead, B.b.store.getPlan(planId), { all: true })).join('\n'), /M2\.c1 +\[통과\].*스스로 확인/);
    assert.equal(evs(B.b, 'lane_crit').filter((x) => x.self).length, 1);
  } finally { await B.stop(); }
});

test('P503 C5 약해진 계약 카드: 합의한 레인에서 에이전트가 약하게 하면 까닭 필수 + 카드 한 장(한 턴 묶음), 사람·합의 전은 없음, 깨우기를 막지 않음, 에이전트 가져오기는 거절', async () => {
  const B = await board();
  try {
    const { lead, planId } = await lane(B);
    op(B, lead, [{ op: 'crit', code: 'M1', text: '가', check: 'x' }, { op: 'crit', code: 'M1', text: '나', check: 'y' }, { op: 'crit', code: 'M1', text: '다', check: 'z' }, { op: 'bound', text: '안 함', kind: 'out' }]);
    const weak = () => B.b.decisions.openAll().filter(isWeakCard);
    op(B, lead, { op: 'critRm', id: 'M1.c3' }); // 합의 전: 카드 없음
    assert.equal(weak().length, 0);
    await hop(B, planId, { op: 'agree' });
    assert.ok(docOf(B, planId).agreed, '창의 합의(카드 없음)');
    assert.equal(codeOf(() => op(B, lead, { op: 'critRm', id: 'M1.c2' })), 'why_needed');
    const r1 = op(B, lead, { op: 'critRm', id: 'M1.c2', why: '중복' });
    assert.equal(r1.weakened.merged, false);
    op(B, lead, { op: 'boundRm', id: 'b1', why: '범위 넓힘' }); // 같은 턴
    let cs = weak();
    assert.equal(cs.length, 1, '같은 턴은 한 장');
    assert.deepEqual(cs[0].guard.changes.map((c) => [c.what, c.why]), [['crit', '중복'], ['out', '범위 넓힘']]);
    assert.deepEqual(Object.keys(cs[0].guard).filter((k) => ['scope', 'planId', 'no', 'name', 'why', 'changes', 'open', 'at'].includes(k)).sort(), ['at', 'changes', 'name', 'no', 'open', 'planId', 'scope', 'why']);
    assert.equal(cs[0].sessionId, LANE_SID); assert.equal(cs[0].kind, 'guard'); assert.equal(typeof cs[0].question, 'string');
    assert.equal(B.b.laneDrive.blockedWhy(lead.sessionId), null, '약해진 계약 카드는 깨우기를 막지 않는다');
    // 턴이 끝나면 새 카드
    B.busy(lead); await tick(20); B.rest(lead); await tick(20);
    op(B, lead, { op: 'goal', text: '다른 목표', why: '사람과 이야기함' });
    assert.equal(weak().length, 2);
    // 사람이 한 약하게 하는 변경: 까닭도 카드도 없다
    await hop(B, planId, { op: 'msDone', code: 'M1', confirm: true });
    assert.equal(weak().length, 2);
    // 합의한 레인에는 에이전트가 가져오기로 덮어쓰지 못한다(계약이 있다)
    const doc = JSON.stringify({ goal: '새', milestones: [{ code: 'M1', title: '하나' }] });
    assert.equal(codeOf(() => B.b.plans.verb(lead, { action: 'import', doc, replace: true, why: '다시 짬' })), 'lane_contract');
    assert.ok(docOf(B, planId).agreed);
    assert.deepEqual(evs(B.b, 'lane_weakened').map((x) => x.ops.join()), ['crit', 'crit', 'out', 'goal']);
    // 더하는 변경은 자유(카드 없음)
    const n = weak().length;
    op(B, lead, [{ op: 'crit', code: 'M1', text: '새 기준', check: 'x' }, { op: 'itemAdd', ms: 'M1', text: '가' }, { op: 'itemAdd', ms: 'M1', text: '발견', from: 'M1.1' }]);
    assert.equal(weak().length, n);
    assert.equal(weakCardText({ no: 1, name: '수집', by: 'lead', changes: [{ what: 'crit', text: 'M1.c2 나', why: '중복' }, { what: 'must', text: 'b2 가 → 나', why: null }, { what: 'close', text: 'M1 M1.c3', why: 'x' }] }, 'ko'), '레인 #1 수집: 계약이 약해졌습니다(@lead, 3건). 기준 지움: M1.c2 나 (까닭: 중복); 지킬 것 고침: b2 가 → 나; 통과 안 된 기준을 두고 닫음: M1 M1.c3 (까닭: x)');
    assert.equal(weakCardText({ no: 1, name: '수집', by: 'lead', changes: [{ what: 'crit', text: 'M1.c2 나', why: null }] }, 'en'), 'Lane #1 수집: the contract was weakened (@lead, 1 change). criterion removed: M1.c2 나');
    assert.ok(weak().flatMap((c) => c.guard.changes).every((c) => ['crit', 'out', 'must', 'stop', 'ms', 'close', 'import', 'goal'].includes(c.what)), 'what은 창과 같은 값만');
  } finally { await B.stop(); }
});

test('P503 C6 합의: propose → 관리자 결정 카드(합의 | 고칠 것이 있다, lane) → "합의"면 agreed가 적히고 관리자에게 답이 간다', async () => {
  const B = await board();
  try {
    const { lead, planId } = await lane(B);
    op(B, lead, [{ op: 'bound', text: '결제는 안 한다', kind: 'out' }, { op: 'bound', text: '100명', kind: 'assumed' }, { op: 'crit', code: 'M1', text: '가져오기', check: '시험' }]);
    const p1 = B.b.plans.verb(lead, { action: 'propose' });
    const card = B.b.store.getDecision(p1.card);
    assert.equal(card.sessionId, lead.sessionId); assert.deepEqual(card.options, ['Agree', 'Needs changes'], '판 언어(시험 판은 영어)'); assert.deepEqual(card.lane, { planId, kind: 'agree', rev: card.lane.rev, sig: contractSig(docOf(B, planId)) });
    assert.equal(card.question, 'Lane #1 수집: agree to the contract? 1 out of scope, 0 constraints, 1 assumption, 1 criterion for the first milestone', '판 언어(시험 판은 영어), 쌍점 꼴');
    assert.equal(proposeText(B.b.store.getPlan(planId), 'ko').text, '레인 #1 수집: 계약에 합의할까요? 하지 않는 것 1, 제약 0, 가정 1, 첫 마일스톤 기준 1');
    assert.equal(B.b.store.planLog(planId, { limit: 1 })[0].summary, '합의 카드 남김(rev ' + card.lane.rev + ')');
    // 다시 propose하면 앞 카드는 닫힌다
    const p2 = B.b.plans.verb(lead, { action: 'propose' });
    assert.deepEqual(p2.replaced, [p1.card]); assert.equal(B.b.store.getDecision(p1.card).state, 'closed');
    // 고칠 것이 있다 → 합의 아님
    B.b.decisions.answer({ id: p2.card, answer: 'Needs changes' });
    assert.equal(docOf(B, planId).agreed ?? null, null);
    const p3 = B.b.plans.verb(lead, { action: 'propose' });
    const before = lead.texts.length;
    B.b.decisions.answer({ id: p3.card, answer: 'Agree' });
    const a = docOf(B, planId).agreed;
    assert.deepEqual([a.by, a.rev], ['user', B.b.store.getDecision(p3.card).lane.rev]);
    await until(() => lead.texts.slice(before).some((t) => t.includes('[결정]') && t.includes('Agree')));
    assert.equal(evs(B.b, 'lane_agreed').length, 1);
    // 창의 합의는 열린 카드가 있으면 그 카드에 답한다
    const p4 = B.b.plans.verb(lead, { action: 'propose' });
    await hop(B, planId, { op: 'agree' });
    assert.equal(B.b.store.getDecision(p4.card).state, 'answered');
    // 긴 계약은 줄이고 레인 열기로 본다
    const long = proposeText({ no: 1, name: 'x'.repeat(290), doc: { bounds: [], milestones: [], focus: null } }, 'ko');
    assert.equal(long.clipped, true); assert.ok(long.text.length <= 300); assert.match(long.text, /레인 열기\)$/);
    // 관리자 없음 → 거절
    const n2 = B.b.plans.verb(lead, { action: 'new', name: '둘째' });
    B.b.plans.verb(lead, { action: 'owner', plan: n2.plan.no, owner: 'none' });
    assert.equal(codeOf(() => B.b.plans.verb(lead, { action: 'propose', plan: n2.plan.no })), 'no_owner');
  } finally { await B.stop(); }
});

test('P503 C7 사람 연산과 관리자 소식: 가정 거부·되돌리기, critCheck(됐다/안 됐다 + 메모), 남이 한 fail, 남이 마지막을 찍은 "모두 통과"가 모이고, 관리자 자신의 것·미루기는 모이지 않는다', async () => {
  const B = await board();
  try {
    const { lead, planId } = await lane(B);
    const v = B.add('v');
    op(B, lead, [{ op: 'bound', text: '100명', kind: 'assumed' }, { op: 'crit', code: 'M1', text: '가', check: 'x' }, { op: 'crit', code: 'M1', text: '사람', check: 'y', who: 'user' }]);
    await hop(B, planId, { op: 'boundVeto', id: 'b1', note: '1000명이다' });
    op(B, lead, { op: 'ready', id: 'M1.c2' }); // P507: 요청 뒤에 사람이 찍는다
    await hop(B, planId, { op: 'critCheck', id: 'M1.c2', ok: false, note: '버튼이 없다' });
    await until(() => wakes(lead).length === 1);
    assert.match(wakes(lead)[0], /b1 가정 거부: 100명 — 1000명이다\(사용자\)/);
    assert.match(wakes(lead)[0], /M1\.c2 사람 확인: 안 됐다: 버튼이 없다\(사용자\)/);
    assert.equal(findBound(docOf(B, planId), 'b1').vetoed.note, '1000명이다');
    await hop(B, planId, { op: 'boundUnveto', id: 'b1' });
    assert.equal(findBound(docOf(B, planId), 'b1').vetoed, null);
    await until(() => wakes(lead).length === 2);
    // 관리자 자신의 fail은 모이지 않는다
    op(B, lead, { op: 'fail', id: 'M1.c1' });
    await tick(500);
    assert.equal(wakes(lead).length, 2);
    // 다른 세션의 fail은 모인다
    op(B, v, { op: 'fail', id: 'M1.c1', note: '시험이 빨갛다' });
    await until(() => wakes(lead).length === 3);
    assert.match(wakes(lead)[2], /M1\.c1 실패: 시험이 빨갛다/);
    // 미루기는 모이지 않는다
    await hop(B, planId, { op: 'snooze', id: 'M1.c2', until: Date.now() + 3600_000 });
    await tick(500);
    assert.equal(wakes(lead).length, 3);
    // 마지막을 남(사람)이 찍어 모두 통과 → "닫을 차례"
    fs.writeFileSync(path.join(B.dir, 'r.md'), 'x');
    op(B, v, { op: 'pass', id: 'M1.c1', evidence: [ev(path.join(B.dir, 'r.md'))] });
    op(B, lead, [{ op: 'critReopen', id: 'M1.c2' }, { op: 'ready', id: 'M1.c2' }]); // P507: 안 됐다 뒤에 다시 물으려면 reopen → ready
    await hop(B, planId, { op: 'critCheck', id: 'M1.c2', ok: true });
    await until(() => wakes(lead).length === 4);
    assert.match(wakes(lead)[3], /M1 기준 모두 통과, 닫을 차례/);
    // 관리자가 마지막을 찍은 모두 통과는 모이지 않는다
    op(B, lead, [{ op: 'crit', code: 'M1', text: '셋', check: 'z' }]);
    op(B, lead, { op: 'pass', id: 'M1.c3', evidence: [ev(path.join(B.dir, 'r.md'))] });
    await tick(500);
    assert.equal(wakes(lead).length, 4);
  } finally { await B.stop(); }
});

test('P503 C10 비용: 레인 보기·목록·plan.changed의 조회 수는 기준 수와 상관없다', async () => {
  const B = await board();
  try {
    const st = B.b.store;
    const count = async (fn) => { let n = 0; const orig = st.st; st.st = function (...a) { n++; return orig.apply(this, a); }; try { await fn(); } finally { st.st = orig; } return n; };
    const one = await lane(B, { name: '하나' });
    const eight = await lane(B, { name: '여덟', lead: one.lead });
    op(B, one.lead, [{ op: 'crit', code: 'M1', text: '가', check: 'x', who: 'user' }, { op: 'ready', id: 'M1.c1' }], { plan: one.no }); // P507: 요청한 것
    op(B, one.lead, [...Array.from({ length: 8 }, (_, i) => ({ op: 'crit', code: 'M1', text: 't' + i, check: 'c', who: i % 2 ? 'user' : 'head' })), ...[2, 4, 6, 8].map((n) => ({ op: 'ready', id: 'M1.c' + n }))], { plan: eight.no });
    const view = (id) => count(() => B.b.plans.view(st.getPlan(id)));
    const brief = (id) => count(() => B.b.plans.brief(st.getPlan(id)));
    assert.equal(await view(eight.planId), await view(one.planId), 'plan.get·plan.changed의 보기');
    assert.equal(await brief(eight.planId), await brief(one.planId), 'plan.list 줄');
    assert.equal(B.b.plans.brief(st.getPlan(eight.planId)).userCriteria.length, 4);
  } finally { await B.stop(); }
});

test('P503 CLI 인자와 출력: 새 낱말, --evidence 여럿, 사용법', () => {
  assert.deepEqual(parsePlanArgs(['pass', 'M1.c1', '--evidence', 'a.md', '--evidence', 'u1', '--note', 'n']).ops, [{ op: 'pass', id: 'M1.c1', evidence: ['a.md', 'u1'], note: 'n' }]);
  assert.deepEqual(parsePlanArgs(['bound', '안 함', '--kind', 'out', '--why', 'w']).ops, [{ op: 'bound', text: '안 함', kind: 'out', why: 'w' }]);
  assert.deepEqual(parsePlanArgs(['bound', 'b2', '--rm', '--why', 'w']).ops, [{ op: 'boundRm', id: 'b2', why: 'w' }]);
  assert.deepEqual(parsePlanArgs(['bound', 'b2', '--text', '새']).ops, [{ op: 'boundEdit', id: 'b2', text: '새' }]);
  assert.deepEqual(parsePlanArgs(['crit', 'M1.c2', '--check', '새 확인', '--why', 'w']).ops, [{ op: 'critEdit', id: 'M1.c2', check: '새 확인', why: 'w' }]);
  assert.deepEqual(parsePlanArgs(['ms', 'M1', '--done', '--why', '까닭']).ops, [{ op: 'msDone', code: 'M1', why: '까닭' }]);
  assert.deepEqual(parsePlanArgs(['ms', 'M1', '--done']).ops, [{ op: 'msDone', code: 'M1' }], '옛 꼴 그대로');
  assert.deepEqual(parsePlanArgs(['item', 'M1', '새 일', '--from', 'M1.2']).ops, [{ op: 'itemAdd', ms: 'M1', text: '새 일', from: 'M1.2' }]);
  assert.deepEqual(parsePlanArgs(['reopen', 'M1.c1']).ops, [{ op: 'critReopen', id: 'M1.c1' }]);
  assert.equal(parsePlanArgs(['propose']).action, 'propose');
  assert.equal(parsePlanArgs(['import', 'f.json', '--replace']).why, undefined, '가져오기에는 --why가 없다(에이전트는 계약 있는 레인을 덮어쓰지 못한다)');
  assert.equal(parsePlanArgs(['status', '1', 'done', '--why', 'w']).why, 'w');
  assert.throws(() => parsePlanArgs(['bound', '글만']), /--kind/);
});


// ---------- P503 검토 고침(ready 2): 우회마다 거절과 허용 짝 ----------
test('P503 검토 1·A 만든 쪽은 레인 단위: 이 레인의 일을 맡았던 세션은 지우기·옮기기·코드 바꾸기·지우고 다시 만들기 뒤에도 이 레인의 어떤 기준에도 pass 못 함. 일하지 않은 세션·관리자는 됨', async () => {
  const B = await board();
  try {
    const { lead, planId } = await lane(B);
    const w1 = B.add('w1'); const v = B.add('v');
    op(B, lead, [{ op: 'ms', code: 'M2', title: '둘' }, { op: 'crit', code: 'M1', text: '가', check: 'x' }, { op: 'crit', code: 'M2', text: '나', check: 'y' }]);
    unitFor(B, { id: 'u1', from: lead, to: w1, planId, item: 'M1.1' });
    assert.deepEqual(B.b.store.laneMakers(planId), [w1.sessionId], '이을 때 만든 쪽 기록(레인 단위)');
    assert.equal(codeOf(() => op(B, w1, { op: 'pass', id: 'M2.c1', evidence: ['u1'] })), 'maker', '다른 마일스톤의 기준도');
    assert.match(errOf(() => op(B, w1, { op: 'pass', id: 'M1.c1', evidence: ['u1'] })).message, /이 레인의 일을 맡았던 세션\(만든 쪽\)이라 이 레인의 기준에는 통과를 찍지 못한다\. 관리자\(@lead\)나 이 레인에서 일하지 않은 세션\(새 확인 워커\)/);
    // 옮기기·지우기·코드 바꾸기(각각 다른 묶음, 만든 쪽이 스스로 해도)
    op(B, w1, { op: 'itemEdit', id: 'M1.1', move: 'M2' });
    assert.equal(codeOf(() => op(B, w1, { op: 'pass', id: 'M1.c1', evidence: ['u1'] })), 'maker');
    op(B, w1, { op: 'itemRm', id: 'M2.1' });
    op(B, w1, { op: 'ms', code: 'M1', newCode: 'X1' });
    assert.equal(codeOf(() => op(B, w1, { op: 'pass', id: 'X1.c1', evidence: ['u1'] })), 'maker');
    // 한 묶음에 섞어도(묶음 거절은 없앴다: 레인 단위라 필요 없다)
    assert.equal(codeOf(() => op(B, w1, [{ op: 'ms', code: 'X1', newCode: 'M1' }, { op: 'pass', id: 'M1.c1', evidence: ['u1'] }, { op: 'ms', code: 'M1', newCode: 'X1' }])), 'maker');
    // R1 둘째 꼴: 마일스톤을 지우고 새 코드로 다시 만들어 pass
    op(B, w1, { op: 'msRm', code: 'X1' });
    op(B, w1, [{ op: 'ms', code: 'Z9', title: '다시' }, { op: 'crit', code: 'Z9', text: '가', check: 'x' }]);
    assert.equal(codeOf(() => op(B, w1, { op: 'pass', id: 'Z9.c1', evidence: ['u1'] })), 'maker');
    // R4: 옛 판의 이음(기록 없이) → 항목 지움 → 코드 바꿈 → pass
    const w2 = B.add('w2');
    op(B, lead, [{ op: 'ms', code: 'M5', title: '오' }, { op: 'itemAdd', ms: 'M5', text: 't' }, { op: 'crit', code: 'M5', text: '가', check: 'x' }]);
    unitFor(B, { id: 'u2', from: lead, to: w2, planId, item: 'M5.1', legacy: true });
    op(B, lead, { op: 'itemRm', id: 'M5.1' }); op(B, lead, { op: 'ms', code: 'M5', newCode: 'M6' });
    assert.equal(codeOf(() => op(B, w2, { op: 'pass', id: 'M6.c1', evidence: ['u1'] })), 'maker', '옛 이음도 이음 줄로');
    // 허용 짝: 이 레인에서 일하지 않은 세션, 섞인 묶음도 만든 쪽이 아니면 됨, 만든 쪽도 fail은 됨
    op(B, v, [{ op: 'ms', code: 'M6', newCode: 'M7' }, { op: 'pass', id: 'M7.c1', evidence: ['u2'] }]);
    assert.equal(findCrit(docOf(B, planId), 'M7.c1').crit.state, 'pass');
    op(B, w1, { op: 'fail', id: 'Z9.c1', note: '만든 쪽도 fail은 된다' });
    // 다른 레인에는 만든 쪽이 아니다
    const other = await lane(B, { name: '다른', lead });
    op(B, lead, [{ op: 'crit', code: 'M1', text: '가', check: 'x' }], { plan: other.no });
    fs.writeFileSync(path.join(B.dir, 'o.md'), 'x');
    op(B, w1, { op: 'pass', id: 'M1.c1', evidence: [ev(path.join(B.dir, 'o.md'))] }, { plan: other.no });
    assert.equal(findCrit(docOf(B, other.planId), 'M1.c1').crit.state, 'pass', '만든 쪽은 그 레인에서만');
  } finally { await B.stop(); }
});

test('P503 검토 2 사람 기준: 누가를 바꾸면 판정이 처음으로(user → head는 약하게 하는 것), 다시 열어도 사람의 마지막 판정은 남고, 기준 미루기는 사람만', async () => {
  const B = await board();
  try {
    const { lead, planId } = await lane(B);
    op(B, lead, [{ op: 'crit', code: 'M1', text: '사람', check: 'y', who: 'user' }]);
    fs.writeFileSync(path.join(B.dir, 'r.md'), 'x');
    const E = [ev(path.join(B.dir, 'r.md'))];
    // (a) 합의 전: [who head, pass, who user]는 열림으로 끝난다
    op(B, lead, [{ op: 'critEdit', id: 'M1.c1', who: 'head' }, { op: 'pass', id: 'M1.c1', evidence: E }, { op: 'critEdit', id: 'M1.c1', who: 'user' }]);
    let c = findCrit(docOf(B, planId), 'M1.c1').crit;
    assert.deepEqual([c.who, c.state, c.evidence.length, c.by], ['user', 'open', 0, null]);
    // 합의 뒤: user → head는 까닭 + 카드, head → user는 자유
    await hop(B, planId, { op: 'agree' });
    assert.equal(codeOf(() => op(B, lead, { op: 'critEdit', id: 'M1.c1', who: 'head' })), 'why_needed');
    const r = op(B, lead, { op: 'critEdit', id: 'M1.c1', who: 'head', why: '사람이 볼 필요 없음' });
    assert.ok(r.weakened);
    const g = B.b.decisions.openAll().filter(isWeakCard).at(-1).guard.changes.at(-1);
    assert.deepEqual([g.what, g.field, g.text], ['crit', 'who', 'M1.c1 user → head']);
    const r2 = op(B, lead, { op: 'critEdit', id: 'M1.c1', who: 'user' });
    assert.equal(r2.weakened, undefined, 'head → user는 조이는 쪽');
    // (b) 사람의 "안 됐다"는 에이전트가 다시 열어도 남는다
    op(B, lead, { op: 'ready', id: 'M1.c1' }); // P507
    await hop(B, planId, { op: 'critCheck', id: 'M1.c1', ok: false, note: '버튼이 없다' });
    const back = op(B, lead, { op: 'critReopen', id: 'M1.c1' });
    c = findCrit(docOf(B, planId), 'M1.c1').crit;
    assert.equal(c.state, 'open', '에이전트도 다시 열 수 있다(사람에게 다시 봐 달라고)');
    assert.deepEqual([c.last.state, c.last.note], ['fail', '버튼이 없다']);
    assert.match(back.log[0], /다시 엶\(전: 실패\(사람\): 버튼이 없다\)/);
    // (c) 미루기는 사람만
    assert.equal(codeOf(() => op(B, lead, { op: 'snooze', id: 'M1.c1', until: Date.now() + 3600_000 })), 'not_permitted');
    await hop(B, planId, { op: 'snooze', id: 'M1.c1', until: Date.now() + 3600_000 });
    assert.ok(findCrit(docOf(B, planId), 'M1.c1').crit.snoozeUntil, '사람은 된다');
  } finally { await B.stop(); }
});

test('P503 검토 3·B 에이전트는 계약·사람 표시·맡긴 일이 있는 레인 위에 가져오지 못한다. --new와 빈 레인은 되고 판정·합의·사람 표시·닫은 까닭을 파일에서 받지 않는다. 사람의 가져오기는 파일 그대로. 근거 ref 검사', async () => {
  const B = await board();
  try {
    const { lead, planId } = await lane(B);
    const forged = { goal: 'g', agreed: { at: 5, by: 'user', rev: 1 }, bounds: [{ id: 'b1', kind: 'assumed', text: '가정', vetoed: { at: 1, note: '거부' } }],
      milestones: [{ code: 'M1', title: '하나', state: 'done', closedWhy: { why: '꾸민 까닭', open: [] }, criteria: [{ id: 'M1.c1', text: '가', check: 'x', who: 'user', state: 'pass', by: 'user', at: 3, evidence: [{ kind: 'file', ref: 'docs/a.md' }], last: { state: 'pass', note: 'n', at: 3 } }] }, { code: 'M2', title: '둘', state: 'done', closedWhy: { why: '꾸밈', open: [] } }] };
    const look = (d) => [d.agreed ?? null, d.bounds[0].vetoed, d.milestones[0].criteria[0].state, d.milestones[0].criteria[0].evidence.length, d.milestones[0].criteria[0].by, 'last' in d.milestones[0].criteria[0], d.milestones[0].closedWhy && d.milestones[0].closedWhy.why, 'closedWhy' in d.milestones[1]];
    const n = B.b.plans.verb(lead, { action: 'import', new: '새 레인', doc: JSON.stringify(forged) });
    assert.deepEqual(look(docOf(B, n.plan.planId)), [null, null, 'open', 0, null, false, 'import', false], '--new: 파일의 닫은 까닭도 받지 않고 판이 만든다');
    const e = B.b.plans.verb(lead, { action: 'new', name: '빈' });
    B.b.plans.verb(lead, { action: 'import', plan: e.plan.no, doc: JSON.stringify(forged) });
    assert.deepEqual(look(docOf(B, e.plan.planId)), [null, null, 'open', 0, null, false, 'import', false], '빈 레인');
    assert.equal(evs(B.b, 'lane_ms_forced').filter((x) => x.via === 'import').length, 2);
    // 계약이 없는 레인은 --replace로 덮어쓸 수 있다(허용 짝)
    B.b.plans.verb(lead, { action: 'import', plan: 1, doc: JSON.stringify({ goal: 'g2', milestones: [{ code: 'M1', title: '하나' }] }), replace: true });
    assert.equal(docOf(B, planId).goal, 'g2');
    // 거절: 기준, 계약 줄만, 끝내는 때만, 합의, 사람 표시, 맡긴 일의 기록
    const refuse = async (setup, what) => {
      const l = B.b.plans.verb(lead, { action: 'new', name: '거절 ' + what });
      await setup(l.plan.no, l.plan.planId);
      assert.equal(codeOf(() => B.b.plans.verb(lead, { action: 'import', plan: l.plan.no, doc: JSON.stringify({ goal: 'x', milestones: [{ code: 'M1', title: 'x' }] }), replace: true, why: 'w' })), 'lane_contract', what);
      assert.equal(codeOf(() => B.b.plans.verb(lead, { action: 'import', plan: l.plan.no, doc: JSON.stringify({ goal: 'x' }) })), 'lane_contract', what + '(--replace 없이)');
    };
    await refuse((no) => op(B, lead, [{ op: 'ms', code: 'M1', title: 'x' }, { op: 'crit', code: 'M1', text: 'a', check: 'c' }], { plan: no }), '기준');
    await refuse((no) => op(B, lead, [{ op: 'bound', text: 'a', kind: 'out' }], { plan: no }), '계약 줄');
    await refuse((no) => op(B, lead, [{ op: 'stop', text: '끝' }], { plan: no }), '끝내는 때');
    await refuse((no, pid) => { op(B, lead, [{ op: 'goal', text: 'g' }], { plan: no }); return hop(B, pid, { op: 'agree' }); }, '합의');
    await refuse((no) => { op(B, lead, [{ op: 'ms', code: 'M1', title: 'x' }, { op: 'itemAdd', ms: 'M1', text: 't' }], { plan: no }); const w = B.add('wx' + no); B.b.store.insertUnit({ id: 'ux' + no, from: lead.sessionId, to: w.sessionId, origin: 'child', spec: 'x', status: 'done', createdAt: 1, closedAt: 2 }); B.b.store.addUnitLane({ unitId: 'ux' + no, planId: B.b.plans.findLane(B.ws.key, String(no)).planId, item: 'M1.1' }); }, '맡긴 일');
    // 사람의 가져오기(창): 계약이 있는 레인도, 파일 그대로
    const h = await H(B.b)['plan.import']({ workspace: B.ws.key, new: '사람', doc: JSON.stringify(forged) }, null);
    assert.deepEqual(look(docOf(B, h.plan.planId)), [forged.agreed, forged.bounds[0].vetoed, 'pass', 1, 'user', true, '꾸민 까닭', true]);
    await H(B.b)['plan.import']({ planId: h.plan.planId, doc: JSON.stringify(forged), replace: true }, null);
    // 근거 ref 검사(누가 가져오든)
    for (const ref of ['../../outside/id_rsa', 'C:/x/a.md', '/etc/passwd', 'docs/.ssh/k', 'docs/api-token.txt']) {
      const bad = { milestones: [{ code: 'M1', title: 'x', criteria: [{ text: 'a', evidence: [{ kind: 'file', ref }] }] }] };
      assert.equal(codeOf(() => validatePlanDoc(JSON.stringify(bad))), 'bad_plan', ref);
    }
    assert.ok(validatePlanDoc(JSON.stringify({ milestones: [{ code: 'M1', title: 'x', criteria: [{ text: 'a', evidence: [{ kind: 'file', ref: '.atrium/records/lane-1/M1.c1/a.md' }] }] }] })), '허용 짝');
    assert.equal(codeOf(() => applyPlanOp(validatePlanDoc({ milestones: [{ code: 'M1', title: 'x', criteria: [{ text: 'a' }] }] }), { op: 'pass', id: 'M1.c1', evidence: [{ kind: 'file', ref: '../x.md' }] }, { actor: AG })), 'bad_request', '연산에서도');
  } finally { await B.stop(); }
});

test('P503 검토 4 주 체크아웃 안의 다른 작업 트리(.claude/worktrees, .git 파일이 있는 폴더)의 근거는 복사한다', async () => {
  const B = await board();
  try {
    const { lead, planId } = await lane(B);
    const wt = path.join(B.dir, '.claude', 'worktrees', 'w1'); fs.mkdirSync(wt, { recursive: true });
    const sub = path.join(B.dir, 'sub'); fs.mkdirSync(sub); fs.writeFileSync(path.join(sub, '.git'), 'gitdir: x');
    const v = B.add('v', { cwd: wt });
    op(B, lead, [{ op: 'crit', code: 'M1', text: '가', check: 'x' }, { op: 'crit', code: 'M1', text: '나', check: 'y' }, { op: 'crit', code: 'M1', text: '다', check: 'z' }]);
    fs.writeFileSync(path.join(wt, 'report.md'), '보고'); fs.writeFileSync(path.join(sub, 's.md'), '하위'); fs.mkdirSync(path.join(B.dir, 'docs')); fs.writeFileSync(path.join(B.dir, 'docs', 'in.md'), '안');
    op(B, v, { op: 'pass', id: 'M1.c1', evidence: [ev(path.join(wt, 'report.md'))] });
    op(B, v, { op: 'pass', id: 'M1.c2', evidence: [ev(path.join(sub, 's.md'))] });
    op(B, v, { op: 'pass', id: 'M1.c3', evidence: [ev(path.join(B.dir, 'docs', 'in.md'))] });
    const refs = docOf(B, planId).milestones[0].criteria.map((c) => c.evidence[0].ref);
    assert.deepEqual(refs, ['.atrium/records/lane-1/M1.c1/report.md', '.atrium/records/lane-1/M1.c2/s.md', 'docs/in.md'], '연결 워크트리·하위 저장소는 복사, 보통 폴더는 상대 경로');
    fs.rmSync(wt, { recursive: true });
    assert.equal(fs.readFileSync(path.join(B.dir, refs[0]), 'utf8'), '보고', '워크트리를 치워도 열린다');
    assert.equal(underOtherTree(path.join(B.dir, 'docs', 'in.md'), B.dir), false);
  } finally { await B.stop(); }
});

test('P503 검토 5 합의 카드가 열린 동안 계약이 바뀌면 카드를 닫고 다시 propose하라고 말한다. 지난 계약의 카드의 "합의"는 적용하지 않는다', async () => {
  const B = await board();
  try {
    const { lead, planId } = await lane(B);
    op(B, lead, [{ op: 'crit', code: 'M1', text: '가', check: 'x' }, { op: 'crit', code: 'M1', text: '나', check: 'y' }]);
    const p = B.b.plans.verb(lead, { action: 'propose' });
    const snap = B.b.store.getDecision(p.card);
    // 허용 짝: 계약이 아닌 바뀜(체크)은 카드를 그대로 둔다
    op(B, lead, { op: 'check', ids: ['M1.1'] });
    assert.equal(B.b.store.getDecision(p.card).state, 'open');
    const r = op(B, lead, { op: 'critRm', id: 'M1.c2' });
    assert.deepEqual(r.staleAgree, [p.card]);
    assert.match(writeLines(r, { action: 'op', ops: [{ op: 'critRm' }] }).join('\n'), /합의 카드 #\d+을 닫았다\. 사람에게 다시 묻으려면 atrium plan propose/);
    assert.equal(B.b.store.getDecision(p.card).state, 'closed');
    assert.equal(codeOf(() => B.b.decisions.answer({ id: p.card, answer: 'Agree' })), 'already_closed');
    // 닫히기 전에 온 답(지난 서명)도 적용하지 않는다
    assert.equal(B.b.plans.contract.agreeByCard(snap, 'Agree', 'pc'), null);
    assert.equal(docOf(B, planId).agreed ?? null, null);
    for (const o of [{ op: 'goal', text: '새 목표' }, { op: 'bound', text: 'b', kind: 'out' }, { op: 'stop', text: '끝' }, { op: 'critEdit', id: 'M1.c1', check: '다른 확인' }]) {
      const q = B.b.plans.verb(lead, { action: 'propose' });
      assert.deepEqual(op(B, lead, o).staleAgree, [q.card], o.op);
    }
    const q = B.b.plans.verb(lead, { action: 'propose' });
    B.b.decisions.answer({ id: q.card, answer: 'Agree' });
    assert.ok(docOf(B, planId).agreed, '지금 계약의 카드는 적용된다');
  } finally { await B.stop(); }
});

test('P503 검토 6·10·11 합의한 레인을 에이전트가 남은 것이 있는 채 끝내면 까닭 + 카드(close). 마일스톤을 까닭으로 닫으면 lane_ms_forced. criteria_open은 남은 목록을 detail로', async () => {
  const B = await board();
  try {
    const { lead, planId, no } = await lane(B);
    op(B, lead, [{ op: 'crit', code: 'M1', text: '가', check: 'x' }]);
    // 허용 짝: 합의 전은 자유
    B.b.plans.verb(lead, { action: 'status', plan: no, status: 'done' });
    B.b.plans.verb(lead, { action: 'status', plan: no, status: 'active' });
    await hop(B, planId, { op: 'agree' });
    assert.equal(codeOf(() => B.b.plans.verb(lead, { action: 'status', plan: no, status: 'done' })), 'why_needed');
    const r = B.b.plans.verb(lead, { action: 'status', plan: no, status: 'done', why: '다른 레인으로 옮김' });
    assert.ok(r.weakened);
    const g = B.b.decisions.openAll().filter(isWeakCard).at(-1).guard.changes.at(-1);
    assert.deepEqual([g.what, g.text, g.why], ['close', 'lane done, left M1, M1.c1', '다른 레인으로 옮김']);
    await H(B.b)['plan.status']({ planId, status: 'active' }, null);
    await H(B.b)['plan.status']({ planId, status: 'done' }, null); // 사람은 자유
    await H(B.b)['plan.status']({ planId, status: 'active' }, null);
    const e = await H(B.b)['plan.op']({ planId, op: { op: 'msDone', code: 'M1' } }, null).catch((x) => x);
    assert.equal(e.code, 'criteria_open'); assert.deepEqual(e.detail.open.map((c) => c.id), ['M1.c1'], '판 API 오류에 남은 목록');
    op(B, lead, { op: 'msDone', code: 'M1', why: '범위 줄임' });
    assert.deepEqual(evs(B.b, 'lane_ms_forced').at(-1), { planId, code: 'M1' });
  } finally { await B.stop(); }
});

test('P503 검토 7·8 실패한 일은 통과의 근거가 아니고(실패의 근거는 됨), 빈 파일은 거절. 같은 파일을 다시 근거로 주면 복사본을 다시 쓰지 않는다', async () => {
  const B = await board();
  try {
    const { lead, planId } = await lane(B);
    const w1 = B.add('w1'); const wt = tmp(); const v = B.add('v', { cwd: wt });
    op(B, lead, [{ op: 'crit', code: 'M1', text: '가', check: 'x' }]);
    unitFor(B, { id: 'uf', from: lead, to: w1, planId, item: 'M1.1', status: 'failed' });
    unitFor(B, { id: 'uc', from: lead, to: w1, planId, item: 'M1.1', status: 'cancelled' });
    unitFor(B, { id: 'uo', from: lead, to: w1, planId, item: 'M1.1' });
    assert.equal(codeOf(() => op(B, v, { op: 'pass', id: 'M1.c1', evidence: ['uf'] })), 'evidence_unit');
    assert.equal(codeOf(() => op(B, v, { op: 'pass', id: 'M1.c1', evidence: ['uc'] })), 'evidence_unit');
    op(B, v, { op: 'fail', id: 'M1.c1', evidence: ['uf', 'uc'] });
    op(B, v, { op: 'pass', id: 'M1.c1', evidence: ['uo'] });
    fs.writeFileSync(path.join(wt, 'empty.md'), '');
    op(B, v, { op: 'critReopen', id: 'M1.c1' });
    assert.match(errOf(() => op(B, v, { op: 'pass', id: 'M1.c1', evidence: [ev(path.join(wt, 'empty.md'))] })).message, /비었다/);
    fs.writeFileSync(path.join(wt, 'ok.md'), '내용');
    for (let i = 0; i < 3; i++) { op(B, v, { op: 'critReopen', id: 'M1.c1' }); op(B, v, { op: 'pass', id: 'M1.c1', evidence: [ev(path.join(wt, 'ok.md'))] }); }
    const dir = path.join(B.dir, '.atrium', 'records', 'lane-1', 'M1.c1');
    assert.deepEqual(fs.readdirSync(dir), ['ok.md'], '같은 파일은 한 번만');
    fs.writeFileSync(path.join(wt, 'ok.md'), '바뀐 내용');
    op(B, v, { op: 'critReopen', id: 'M1.c1' }); op(B, v, { op: 'pass', id: 'M1.c1', evidence: [ev(path.join(wt, 'ok.md'))] });
    assert.deepEqual(fs.readdirSync(dir).sort(), ['ok-2.md', 'ok.md'], '내용이 다르면 새로');
    assert.equal(findCrit(docOf(B, planId), 'M1.c1').crit.evidence[0].ref, '.atrium/records/lane-1/M1.c1/ok-2.md');
  } finally { await B.stop(); }
});

test('P503 검토 9 판 언어: 영어 판의 합의 보기와 약해진 카드 글에 한국어 조각이 없다, 한국어 판은 한국어', async () => {
  const B = await board();
  try {
    const { lead, planId } = await lane(B);
    op(B, lead, [{ op: 'crit', code: 'M1', text: 'a', check: 'x' }]);
    await hop(B, planId, { op: 'agree' });
    op(B, lead, { op: 'critRm', id: 'M1.c1', why: 'redo' });
    const card = B.b.decisions.openAll().filter(isWeakCard).at(-1);
    assert.equal(card.guard.changes[0].text, 'M1.c1 a');
    assert.ok(!/[가-힣]/.test(card.question.replace(/#1 수집/, '')), card.question);
    const p = B.b.plans.verb(lead, { action: 'propose' });
    assert.deepEqual(B.b.store.getDecision(p.card).options, ['Agree', 'Needs changes']);
    assert.match(weakCardText({ no: 1, name: 'x', by: 'l', changes: [{ what: 'crit', field: 'check', text: 'M1.c1 a → b' }] }, 'ko'), /기준 확인 방법 고침: M1\.c1 a → b/);
    assert.match(weakCardText({ no: 1, name: 'x', by: 'l', changes: [{ what: 'crit', field: 'check', text: 'M1.c1 a → b' }] }, 'en'), /criterion check changed: M1\.c1 a → b/);
  } finally { await B.stop(); }
});


test('P503 C 판정하는 것(글·확인 방법)을 고치면 판정이 처음으로, 사람 기준은 사람의 판정이 last로 남는다', async () => {
  const B = await board();
  try {
    const { lead, planId } = await lane(B);
    const v = B.add('v');
    op(B, lead, [{ op: 'crit', code: 'M1', text: '화면 A가 맞다', check: '사람이 본다', who: 'user' }, { op: 'crit', code: 'M1', text: '가', check: 'x' }]);
    // R3: 사람이 통과시킨 뒤 에이전트가 글을 바꿈
    op(B, lead, { op: 'ready', id: 'M1.c1' }); // P507
    await hop(B, planId, { op: 'critCheck', id: 'M1.c1', ok: true, note: '맞다' });
    op(B, lead, { op: 'critEdit', id: 'M1.c1', text: '화면 B가 맞다' });
    let c = findCrit(docOf(B, planId), 'M1.c1').crit;
    assert.deepEqual([c.text, c.state, c.by, c.last.state, c.last.note], ['화면 B가 맞다', 'open', null, 'pass', '맞다']);
    // 관리자 기준: 다른 세션이 통과시킨 뒤 확인 방법을 바꾸면 열림
    fs.writeFileSync(path.join(B.dir, 'r.md'), 'x');
    op(B, v, { op: 'pass', id: 'M1.c2', evidence: [ev(path.join(B.dir, 'r.md'))] });
    op(B, lead, { op: 'critEdit', id: 'M1.c2', check: '다른 확인' });
    c = findCrit(docOf(B, planId), 'M1.c2').crit;
    assert.deepEqual([c.state, c.evidence.length, c.by, 'last' in c], ['open', 0, null, false]);
    // 허용 짝: 열린 기준의 글 고침, 같은 글로 고침은 판정 그대로
    op(B, v, { op: 'pass', id: 'M1.c2', evidence: [ev(path.join(B.dir, 'r.md'))] });
    op(B, lead, { op: 'critEdit', id: 'M1.c2', check: '다른 확인' });
    assert.equal(findCrit(docOf(B, planId), 'M1.c2').crit.state, 'pass', '바뀐 것이 없으면 그대로');
    // plan show에 사람의 마지막 판정
    const show = showLines(B.b.plans.showFor(lead, B.b.store.getPlan(planId), { all: true })).join('\n');
    assert.match(show, /M1\.c1 +\[열림·요청 전\] \(사람\) 화면 B가 맞다.*사람의 마지막 판정: 통과\(맞다\)/); // P507
  } finally { await B.stop(); }
});

test('P503 D 합의 카드는 레인으로 찾는다: 관리자가 바뀌면 닫고 새 관리자에게 다시 propose하라고 알리며, 지난 계약의 카드에 온 "합의"는 거절 글로 막는다', async () => {
  const B = await board();
  try {
    const { lead, planId, no } = await lane(B);
    const lead2 = B.add('lead2');
    op(B, lead, [{ op: 'crit', code: 'M1', text: '가', check: 'x' }]);
    // 관리자가 바뀌면 닫힌다(R6)
    const p1 = B.b.plans.verb(lead, { action: 'propose' });
    const h = B.b.plans.verb(lead, { action: 'owner', plan: no, owner: 'lead2' });
    assert.deepEqual(h.staleAgree, [p1.card]);
    assert.equal(B.b.store.getDecision(p1.card).state, 'closed');
    await until(() => lead2.texts.some((t) => t.includes('합의 카드(#' + p1.card + ')는 닫았다') && t.includes('atrium plan propose')));
    // 관리자가 바뀐 뒤의 계약 바뀜도 그 레인의 카드를 닫는다(앞 관리자의 카드)
    B.b.plans.verb(lead2, { action: 'owner', plan: no, owner: 'lead' });
    const p2 = B.b.plans.verb(lead, { action: 'propose' });
    await H(B.b)['plan.owner']({ planId, session: null }, null); // 사람이 관리자를 비움: 카드 닫힘
    assert.equal(B.b.store.getDecision(p2.card).state, 'closed');
    B.b.plans.verb(lead, { action: 'owner', plan: no, owner: 'me' });
    const p3 = B.b.plans.verb(lead, { action: 'propose' });
    B.b.store.savePlan({ planId, rev: B.b.store.getPlan(planId).rev + 1, at: Date.now(), doc: { ...docOf(B, planId), goal: '판 밖에서 바뀜' } }); // 카드를 닫는 길을 거치지 않은 바뀜
    const e = errOf(() => B.b.decisions.answer({ id: p3.card, answer: 'Agree' }));
    assert.equal(e.code, 'stale_agree'); assert.match(e.message, /contract changed after this card/);
    assert.equal(B.b.store.getDecision(p3.card).state, 'closed');
    assert.equal(docOf(B, planId).agreed ?? null, null, '받아들인 것처럼 보이지 않는다');
    // 허용 짝: 지금 계약의 카드
    const p4 = B.b.plans.verb(lead, { action: 'propose' });
    B.b.decisions.answer({ id: p4.card, answer: 'Agree' });
    assert.ok(docOf(B, planId).agreed);
  } finally { await B.stop(); }
});

test('P503 E 빈칸뿐인 근거 파일 거절, 합의한 레인의 archived도 done처럼, criteria_open만 detail 객체를 싣는다', async () => {
  const { errorPayload } = await import('../src/api.mjs');
  assert.deepEqual(errorPayload(Object.assign(new Error('m'), { code: 'criteria_open', detail: { open: [{ id: 'M1.c1' }] } })), { code: 'criteria_open', message: 'm', detail: { open: [{ id: 'M1.c1' }] } });
  assert.deepEqual(errorPayload(Object.assign(new Error('t'), { code: 'terminal', detail: 'stderr text' })), { code: 'terminal', message: 't' }, '다른 오류의 detail은 싣지 않는다');
  assert.deepEqual(errorPayload(Object.assign(new Error('x'), { code: 'other', detail: { a: 1 } })), { code: 'other', message: 'x' });
  assert.deepEqual(errorPayload(new Error('boom')), { code: 'internal', message: 'boom' });
  const B = await board();
  try {
    const { lead, planId, no } = await lane(B);
    const wt = tmp(); const v = B.add('v', { cwd: wt });
    op(B, lead, [{ op: 'crit', code: 'M1', text: '가', check: 'x' }]);
    fs.writeFileSync(path.join(wt, 'blank.md'), '  \n\t\r\n');
    assert.match(errOf(() => op(B, v, { op: 'pass', id: 'M1.c1', evidence: [ev(path.join(wt, 'blank.md'))] })).message, /비었다/);
    fs.writeFileSync(path.join(wt, 'ok.md'), ' x ');
    op(B, v, { op: 'pass', id: 'M1.c1', evidence: [ev(path.join(wt, 'ok.md'))] });
    B.b.plans.verb(lead, { action: 'status', plan: no, status: 'archived' }); // 합의 전: 자유
    B.b.plans.verb(lead, { action: 'status', plan: no, status: 'active' });
    await hop(B, planId, { op: 'agree' });
    assert.equal(codeOf(() => B.b.plans.verb(lead, { action: 'status', plan: no, status: 'archived' })), 'why_needed');
    const r = B.b.plans.verb(lead, { action: 'status', plan: no, status: 'archived', why: '그만둠' });
    assert.equal(B.b.decisions.openAll().filter(isWeakCard).at(-1).guard.changes[0].text, 'lane archived, left M1');
    assert.ok(r.weakened);
  } finally { await B.stop(); }
});


test('P503 거부 기록: 사람이 거부한 계약 줄은 에이전트가 지우거나 고치지 못하고, 계약 줄 번호는 다시 쓰지 않는다', async () => {
  // 순수: 번호
  let d = applyPlanOps(OLD.emptyPlan(), [{ op: 'bound', text: '가정', kind: 'assumed' }, { op: 'bound', text: '둘', kind: 'out' }], { actor: AG }).doc;
  assert.equal(d.nextBound, 3);
  d = applyPlanOps(d, [{ op: 'boundRm', id: 'b2' }, { op: 'bound', text: '셋', kind: 'out' }], { actor: AG }).doc;
  assert.deepEqual(d.bounds.map((b) => b.id), ['b1', 'b3'], '지운 b2를 다시 쓰지 않는다');
  assert.equal(validatePlanDoc(JSON.stringify(d)).nextBound, 4, '가져와도 이어진다');
  assert.equal('nextBound' in validatePlanDoc(JSON.stringify({ goal: 'g' })), false, '계약 줄이 없는 문서에는 생기지 않는다');
  const B = await board();
  try {
    const { lead, planId } = await lane(B);
    op(B, lead, [{ op: 'bound', text: '사용자는 100명', kind: 'assumed' }, { op: 'bound', text: '다른 가정', kind: 'assumed' }]);
    await hop(B, planId, { op: 'boundVeto', id: 'b1', note: '1000명이다' });
    // 두 명령으로 거부를 지우던 길(지우고 같은 글로 다시 더하기)
    assert.match(errOf(() => op(B, lead, { op: 'boundRm', id: 'b1' })).message, /사람이 거부한 가정이라 에이전트가 지우거나 고치지 못한다/);
    assert.equal(codeOf(() => op(B, lead, { op: 'boundEdit', id: 'b1', text: '고친 글' })), 'vetoed');
    const add = op(B, lead, { op: 'bound', text: '사용자는 100명', kind: 'assumed' });
    assert.equal(add.changed[0].id, 'b3', '같은 글을 더해도 새 번호');
    assert.deepEqual(findBound(docOf(B, planId), 'b1').vetoed.note, '1000명이다', '거부는 그대로');
    // 합의한 레인에서도
    await hop(B, planId, { op: 'agree' });
    assert.equal(codeOf(() => op(B, lead, { op: 'boundRm', id: 'b1', why: '까닭' })), 'vetoed');
    // 허용 짝: 거부되지 않은 가정은 지운다, 사람이 거부를 되돌리면 지운다
    op(B, lead, { op: 'boundRm', id: 'b2' });
    await hop(B, planId, { op: 'boundUnveto', id: 'b1' });
    op(B, lead, { op: 'boundRm', id: 'b1' });
    assert.deepEqual(docOf(B, planId).bounds.map((b) => b.id), ['b3']);
    assert.equal(op(B, lead, { op: 'bound', text: '넷', kind: 'out' }).changed[0].id, 'b4');
    // 관리자 넘김 출력은 관리자가 바뀌었다고 말한다
    const lead2 = B.add('lead2');
    const p = B.b.plans.verb(lead, { action: 'propose' });
    const h = B.b.plans.verb(lead, { action: 'owner', plan: 1, owner: 'lead2' });
    assert.match(writeLines(h, { action: 'owner' }).join('\n'), new RegExp('관리자가 바뀌어 열린 합의 카드 #' + p.card + '을 닫았다'));
    assert.ok(!/계약이 바뀌어/.test(writeLines(h, { action: 'owner' }).join('\n')));
    void lead2;
  } finally { await B.stop(); }
});
