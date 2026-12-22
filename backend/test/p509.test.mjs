// P509 단위 시험: 레인 계약 덩이 걷기(레인 개편 M4.2). 계약 낱말·연산·카드·규칙이 없고, 옛 문서의 계약 칸은 읽을 때 버리며, 칸이 없는 문서의 글은
// 고치기 전(test/fixtures/p509-before = 7f5e33e4의 plan.mjs·plan-cli.mjs)과 바이트로 같다. 판이 뜰 때 옛 합의 카드·약해진 계약 카드를 닫는다. 판 틀은 p507 시험과 같다.
import './lang-ko.mjs'; // P513: 옛 한국어 단언은 ko 세션 env로(맨 먼저)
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
import { Branch } from '../src/branch.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-p509-'));
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 3000) { const t0 = Date.now(); while (!fn()) { if (Date.now() - t0 > ms) throw new Error('until: 시간 초과'); await tick(10); } }

// ---------- 가짜 판: 진짜 저장소·전달 대기열·Branch, 가짜 에이전트 ----------
async function board({ dir = tmp(), drive = {} } = {}) {
  const store = new Store(path.join(dir, 'board.db'));
  const ws = await workspaceOf(dir);
  if (!store.getWorkspace || !store.getWorkspace(ws.key)) try { store.insertWorkspace({ ...ws, createdAt: 1 }); } catch {}
  const cfg = { profile: 'dev', terminalSession: 'atrium-dev-p509test', port: 0, dataDir: dir, sessionsDir: path.join(dir, 'sessions'), inputQuietMs: 3000, submitConfirmMs: 3000, deliveryMaxWaitMs: 60000, submitRetries: 0 };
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
const envOf = (b, s) => ({ ATRIUM_LANG: 'ko' /* P513: 판이 세션 env에 넣는 세션 언어(이 시험의 세션은 ko) */, ATRIUM_PORT: String(b.cfg.port), ATRIUM_SESSION_ID: s.sessionId, ATRIUM_SESSION_TOKEN: b.branch.token(s.sessionId), ATRIUM_TERMINAL_SESSION: b.cfg.terminalSession });

import { PLAN, OPS, HUMAN_OPS, RETIRED_KEYS, applyPlanOp, applyPlanOps, validatePlanDoc, planMarkdown, planSummary, emptyPlan } from '../src/plan.mjs';
import { parsePlanArgs, showLines, writeLines, PLAN_HELP, PLAN_WORDS } from '../src/plan-cli.mjs';
import { retireContractCards } from '../src/plan-board.mjs';
import { cardOf } from '../src/phone.mjs';
import { LANE_SID } from '../src/lane-drive.mjs';
import { readLaneGuide } from '../src/lane-guide.mjs';
import { VERBS, CONTRACT_VERSION } from '../src/cli-contract.mjs';
import * as OLD from './fixtures/p509-before/plan.mjs';
import * as OLDCLI from './fixtures/p509-before/plan-cli.mjs';

// ---------- P509 ----------
const H = (b) => b.plans.handlers();
const AG = { by: 'lead', via: 'agent', sessionId: 'S-lead' };
const HU = { by: 'user', via: 'pc' };
const codeOf = (f) => { try { f(); } catch (e) { return e.code || (e.usage ? 'usage' : 'x'); } return null; };
const errOf = (f) => { try { f(); } catch (e) { return e; } return null; };
const acode = async (p) => { try { await p; } catch (e) { return e.code; } return null; };
const evs = (b, kind) => b.store.db.prepare('SELECT * FROM events WHERE kind = ?').all(kind).map((e) => JSON.parse(e.data));
async function lane(B, { name = '수집', lead = null } = {}) {
  const l = lead || B.add('lead');
  const v = B.b.plans.verb(l, { action: 'new', name });
  B.b.plans.verb(l, { action: 'op', plan: v.plan.no, ops: [{ op: 'goal', text: '수집을 끝낸다' }, { op: 'ms', code: 'M1', title: '하나' }, { op: 'itemAdd', ms: 'M1', text: '첫째' }] });
  return { lead: l, planId: v.plan.planId, no: v.plan.no };
}
const CONTRACT = { bounds: [{ id: 'b1', kind: 'out', text: '결제는 안 한다', why: '범위', vetoed: null }, { id: 'b2', kind: 'assumed', text: '100명', why: null, vetoed: { at: 1, note: '1000명' } }], nextBound: 3, stop: '데이터가 지워지면 끝낸다', agreed: { at: 2, by: 'user', rev: 4 } };
// 칸이 없는 문서 표본(고치기 전 코드와 바이트로 견준다): 빈 것, 목표만, 여러 마일스톤·항목, 기준(근거·닫은 까닭·확인 요청·사람의 마지막 판정·from)
const PLAIN = [
  { version: 1, goal: null, metrics: [], focus: null, milestones: [], nextItem: {} },
  { goal: '하나' },
  { version: 1, name: '수집', goal: '수집을 끝낸다', metrics: [{ id: 'm1', name: '건수', target: '100', now: '40', unit: '건' }], focus: 'M2',
    milestones: [
      { code: 'M1', title: '시작', purpose: '틀', doneWhen: '모두 됨\n두 줄', state: 'done', doneAt: 1700000000000, items: [{ id: 'M1.1', text: '가', note: null, who: 'head', done: { at: 1, by: 'lead', via: 'agent' }, snoozeUntil: null }] },
      { code: 'M2', title: '둘', purpose: null, doneWhen: null, state: 'open', doneAt: null, items: [{ id: 'M2.1', text: '나', note: '메모\n둘', who: 'user', done: null, snoozeUntil: 1900000000000 }, { id: 'M2.3', text: '다', who: 'head', done: true }] },
    ], nextItem: { M1: 2, M2: 5 } },
  { version: 1, goal: '기준', metrics: [], focus: 'M2',
    milestones: [
      { code: 'M1', title: '하나', state: 'done', doneAt: 5, closedWhy: { why: '옮김', open: ['M1.c2'], by: 'lead', at: 4 }, items: [{ id: 'M1.1', text: '가', who: 'head', done: null, from: 'M1.c1' }],
        criteria: [{ id: 'M1.c1', text: '가', check: 'x', who: 'head', state: 'pass', evidence: [{ kind: 'file', ref: 'a.md', note: null }], by: 'v', at: 2, self: false, note: null }, { id: 'M1.c2', text: '나', check: 'y', who: 'head', state: 'open', evidence: [], by: null, at: null, self: false, note: null }] },
      { code: 'M2', title: '둘', state: 'open', items: [],
        criteria: [{ id: 'M2.c1', text: '화면', check: '본다', who: 'user', state: 'open', evidence: [{ kind: 'file', ref: 'shot.png', note: null }], by: null, at: null, self: false, note: null, ready: { at: 3, by: 'lead', note: '설정 화면' }, last: { state: 'fail', note: '버튼', at: 1 } }] }],
    nextItem: { M1: 2, M2: 1 }, nextCrit: { M1: 3, M2: 2 } },
];
const hasCrit = (d) => (d.milestones || []).some((m) => m.criteria && m.criteria.length);
const X = (S, doc, all) => ({ no: 1, name: '수집', owner: { name: 'lead', open: true }, status: 'active', drive: true, stalled: null, rev: 4, doc, summary: S.planSummary(doc, 5), manager: true, all, at: 10, updatedAt: 5, updatedBy: 'lead', otherChanges: [], work: {}, reopened: 0 });

test('P509 C1 계약 낱말·연산·플래그는 없다(거절마다 허용 짝)', () => {
  for (const w of ['bound', 'stop', 'propose']) {
    const e = errOf(() => parsePlanArgs([w, 'x']));
    assert.ok(e && e.usage, w); assert.match(e.message, new RegExp('하위 낱말은 .*이다: ' + w));
    assert.ok(!PLAN_WORDS.includes(w));
  }
  assert.deepEqual(parsePlanArgs(['crit', 'M1', '가', '--check', 'x']).ops, [{ op: 'crit', code: 'M1', text: '가', check: 'x' }], '허용 짝: 기준 낱말');
  assert.match(errOf(() => parsePlanArgs(['crit', 'M1', '가', '--check', 'x', '--kind', 'out'])).message, /모르는 인자다: --kind/);
  assert.equal(parsePlanArgs(['ms', 'M1', '--done', '--why', 'w']).ops[0].why, 'w', '허용 짝: ms --done --why는 남는다');
  for (const k of ['goal', 'critRm', 'msRm']) {
    const o = k === 'goal' ? ['goal', 'g', '--why', 'w'] : k === 'critRm' ? ['crit', 'M1.c1', '--rm', '--why', 'w'] : ['ms', 'M1', '--rm', '--why', 'w'];
    assert.equal('why' in parsePlanArgs(o).ops[0], false, k + ': --why는 읽지 않는다(무시)');
  }
  const d = applyPlanOps(emptyPlan(), [{ op: 'ms', code: 'M1', title: '하나' }, { op: 'crit', code: 'M1', text: '가', check: 'x', who: 'user' }], { actor: AG }).doc;
  for (const o of [{ op: 'bound', text: 'x', kind: 'out' }, { op: 'boundEdit', id: 'b1', text: 'x' }, { op: 'boundRm', id: 'b1' }, { op: 'stop', text: 'x' }, { op: 'agree' }, { op: 'boundVeto', id: 'b1' }, { op: 'boundUnveto', id: 'b1' }]) {
    assert.ok(!OPS.includes(o.op) && !HUMAN_OPS.includes(o.op), o.op);
    for (const actor of [AG, HU]) assert.match(errOf(() => applyPlanOp(d, o, { actor })).message, /알 수 없는 계획 연산이다/, o.op);
  }
  assert.equal(applyPlanOp(d, { op: 'ready', id: 'M1.c1' }, { actor: AG }).doc.milestones[0].criteria[0].ready.by, 'lead', '허용 짝: ready');
  // 약하게 하는 변경 규칙이 없다: 옛 합의 칸이 남아 있어도(가져오기 전 문서) 까닭 없이 되고 weak 표시가 없다
  const agreed = { ...structuredClone(d), agreed: { at: 1, by: 'user', rev: 2 } };
  for (const o of [{ op: 'critRm', id: 'M1.c1' }, { op: 'critEdit', id: 'M1.c1', who: 'head' }, { op: 'msRm', code: 'M1' }, { op: 'goal', text: '다른 목표' }]) {
    const r = applyPlanOp(agreed, o, { actor: AG });
    assert.ok(!r.log.some((l) => 'weak' in l), o.op);
    assert.ok(!/까닭/.test(r.log.map((l) => l.summary).join()), o.op + ': 까닭 꼬리 없음');
  }
  const e = errOf(() => applyPlanOp(agreed, { op: 'msDone', code: 'M1' }, { actor: AG }));
  assert.equal(e.code, 'criteria_open'); assert.ok(!/카드/.test(e.message), '닫기 거절 글에 카드 말이 없다');
  assert.equal(applyPlanOp(agreed, { op: 'msDone', code: 'M1', why: '옮김' }, { actor: AG }).doc.milestones[0].closedWhy.why, '옮김', '허용 짝: 까닭으로 닫음(closedWhy)');
});

test('P509 C1 판 길: propose·status --why·창의 합의·가정 거부는 없고, 기준 쪽은 된다. CLI도 깨끗한 거절', async () => {
  const B = await board();
  const srv = await serve(B.b);
  try {
    const { lead, planId, no } = await lane(B);
    assert.match(errOf(() => B.b.plans.verb(lead, { action: 'propose', plan: no })).message, /알 수 없는 atrium plan 동작이다: propose/);
    for (const o of [{ op: 'agree' }, { op: 'boundVeto', id: 'b1' }, { op: 'boundUnveto', id: 'b1' }]) {
      const e = await H(B.b)['plan.op']({ planId, op: o }, null).catch((x) => x);
      assert.equal(e.code, 'not_permitted', o.op); assert.doesNotMatch(e.message, /합의|가정 거부/);
    }
    B.b.plans.verb(lead, { action: 'op', plan: no, ops: [{ op: 'crit', code: 'M1', text: '화면', check: '본다', who: 'user' }, { op: 'ready', id: 'M1.c1' }] });
    await H(B.b)['plan.op']({ planId, op: { op: 'critCheck', id: 'M1.c1', ok: true } }, null);
    assert.equal(B.b.store.getPlan(planId).doc.milestones[0].criteria[0].state, 'pass', '허용 짝: 사람 기준 확인');
    const st = B.b.plans.verb(lead, { action: 'status', plan: no, status: 'done', why: '무시된다' });
    assert.deepEqual([st.status, st.log, 'weakened' in st], ['done', ['상태 active → done'], false]);
    const env = envOf(B.b, lead);
    for (const a of [['bound', '안 함'], ['stop', '끝'], ['propose']]) {
      const r = await runCli(['plan', ...a], env);
      assert.equal(r.code, 2, a.join(' ')); assert.match(r.stderr, new RegExp('하위 낱말은 .*: ' + a[0]));
    }
    const k = await runCli(['plan', 'bound', '안 함', '--kind', 'out'], env);
    assert.equal(k.code, 2); assert.match(k.stderr, /모르는 인자다: --kind/);
    const ok = await runCli(['plan', 'show'], env);
    assert.equal(ok.code, 0, ok.stderr); assert.doesNotMatch(ok.stdout, /합의|계약/);
    assert.equal(evs(B.b, 'lane_weakened').length + evs(B.b, 'lane_agreed').length + evs(B.b, 'lane_propose').length, 0);
  } finally { srv.close(); await B.stop(); }
});

test('P509 C3 옛 문서: 계약 칸은 가져오기·판 기록 읽기에서 버려지고 깨지지 않는다. 다음 문서 저장에서 사라진다', async () => {
  const base = PLAIN[3];
  for (const actor of [null, 'agent']) {
    const raw = JSON.stringify({ ...base, ...CONTRACT });
    const d = validatePlanDoc(raw);
    for (const k of RETIRED_KEYS) assert.equal(k in d, false, k);
    assert.equal(JSON.stringify(d), JSON.stringify(validatePlanDoc(JSON.stringify(base))), '칸 없는 문서와 같다' + (actor ? '' : ''));
  }
  const B = await board();
  try {
    const { lead, planId } = await lane(B);
    // 사람·에이전트 가져오기(새 레인)
    const h = await H(B.b)['plan.import']({ workspace: B.ws.key, new: '사람', doc: JSON.stringify({ ...base, ...CONTRACT }) }, null);
    const a = B.b.plans.verb(lead, { action: 'import', new: '에이전트', doc: JSON.stringify({ goal: 'g', ...CONTRACT }) });
    for (const id of [h.plan.planId, a.plan.planId]) for (const k of RETIRED_KEYS) assert.equal(k in B.b.store.getPlan(id).doc, false);
    // 판 기록에 칸이 남은 레인(dev.2~dev.4에서 쓴 것): 읽을 때 버린다
    const old = { ...B.b.store.getPlan(planId).doc, ...CONTRACT };
    B.b.store.db.prepare('UPDATE plans SET doc = ? WHERE plan_id = ?').run(JSON.stringify(old), planId);
    const rawDoc = () => JSON.parse(B.b.store.db.prepare('SELECT doc FROM plans WHERE plan_id = ?').get(planId).doc);
    assert.ok('bounds' in rawDoc(), '판 기록에는 아직 있다');
    const v = B.b.plans.view(B.b.store.getPlan(planId));
    for (const k of RETIRED_KEYS) assert.equal(k in v.doc, false, '보기: ' + k);
    assert.doesNotMatch(showLines({ ...B.b.plans.showFor(lead, B.b.store.getPlan(planId)), all: true }).join('\n'), /합의|하지 않는 것|끝내는 때/);
    assert.doesNotMatch(B.b.plans.exportDoc(B.b.store.getPlan(planId), 'md').text, /## 계약/);
    assert.equal('bounds' in B.b.plans.exportDoc(B.b.store.getPlan(planId)).doc, false);
    // 옛 합의 칸이 남아 있어도 기준 지움·고침은 까닭 없이 된다(합의 문턱 없음)
    B.b.plans.verb(lead, { action: 'op', plan: 1, ops: [{ op: 'crit', code: 'M1', text: '가', check: 'x' }] });
    const raw2 = rawDoc();
    for (const k of RETIRED_KEYS) assert.equal(k in raw2, false, '다음 문서 저장에서 사라진다: ' + k);
    B.b.plans.verb(lead, { action: 'op', plan: 1, ops: [{ op: 'critRm', id: 'M1.c1' }] });
    assert.equal(B.b.decisions.store().openDecisions().length, 0, '카드가 생기지 않는다');
  } finally { await B.stop(); }
});

test('P509 C3 칸이 없는 문서의 가져오기·보기·내보내기·연산 글이 고치기 전(7f5e33e4)과 바이트로 같다. 기준만 있는 레인의 보기는 "합의  전" 한 줄만 다르다', () => {
  for (const raw of PLAIN) {
    const a = OLD.validatePlanDoc(JSON.stringify(raw)), b = validatePlanDoc(JSON.stringify(raw));
    assert.equal(JSON.stringify(b), JSON.stringify(a), '가져온 문서');
    assert.equal(planMarkdown(b, { name: 'w · 수집' }), OLD.planMarkdown(a, { name: 'w · 수집' }), 'Markdown');
    for (const all of [false, true]) {
      const now = showLines(X({ planSummary }, b, all)), was = OLDCLI.showLines(X(OLD, a, all));
      if (!hasCrit(b)) { assert.deepEqual(now, was, '보기 글 all=' + all); continue; }
      const gone = was.filter((l) => !now.includes(l));
      assert.deepEqual(gone, ['합의  전(atrium plan propose로 사람에게 묻는다)'], '빠진 줄은 그 한 줄뿐 all=' + all);
      assert.deepEqual(now, was.filter((l) => l !== gone[0]), '나머지는 바이트까지 같다 all=' + all);
    }
    const ops = [{ op: 'ms', code: 'M9', title: '새' }, { op: 'itemAdd', ms: 'M9', text: '가' }, { op: 'check', ids: ['M9.1'] }, { op: 'crit', code: 'M9', text: '가', check: 'x' }, { op: 'block', id: 'M9.c1', note: 'n' },
      { op: 'critReopen', id: 'M9.c1' }, { op: 'critEdit', id: 'M9.c1', text: '고침' }, { op: 'ms', code: 'M9', newCode: 'M8' }, { op: 'msDone', code: 'M8', why: '까닭' }, { op: 'msReopen', code: 'M8' }, { op: 'goal', text: '새 목표' }, { op: 'critRm', id: 'M8.c1' }, { op: 'msRm', code: 'M8' }];
    const ctx = { now: 7, actor: AG };
    const rn = applyPlanOps(b, ops, ctx), ro = OLD.applyPlanOps(a, ops, ctx);
    assert.equal(JSON.stringify(rn.doc), JSON.stringify(ro.doc), '연산 결과 문서');
    assert.deepEqual(rn.log.map((l) => [l.op, l.ref, l.summary]), ro.log.map((l) => [l.op, l.ref, l.summary]), '바뀜 기록 글');
    assert.deepEqual(writeLines({ ok: true, rev: 5, changed: rn.results, log: ['x'], manager: true, plan: { doc: b } }, { action: 'op', ops }), OLDCLI.writeLines({ ok: true, rev: 5, changed: ro.results, log: ['x'], manager: true, plan: { doc: a } }, { action: 'op', ops }));
  }
});

test('P509 C4 판이 뜰 때 열린 합의 카드·약해진 계약 카드를 닫는다(다른 카드는 그대로, 두 번 떠도 같다): 실제 조립(Store → Branch → Plans)', async () => {
  const dir = tmp();
  const B0 = await board({ dir });
  let ids;
  try {
    const { lead, planId } = await lane(B0);
    const st = B0.b.store;
    const mk = (d) => st.addDecision({ sessionId: lead.sessionId, name: 'lead', question: 'q', options: [], createdAt: Date.now(), ...d });
    const agree = mk({ question: '레인 #1 수집: 계약에 합의할까요?', options: ['합의', '고칠 것이 있다'] });
    st.db.prepare('UPDATE decisions SET lane = ? WHERE id = ?').run(JSON.stringify({ planId, kind: 'agree', rev: 3, sig: 'x' }), agree.id); // 쓰는 길은 걷었다: 옛 판이 남긴 카드처럼 직접 넣는다
    const answered = mk({ question: '지난 합의' });
    st.db.prepare('UPDATE decisions SET lane = ? WHERE id = ?').run(JSON.stringify({ planId, kind: 'agree', rev: 1 }), answered.id);
    st.endDecision(answered.id, { state: 'answered', answer: '합의', via: 'pc', at: Date.now() });
    const weak = st.addDecision({ sessionId: LANE_SID, name: '#1 수집', question: '계약이 약해졌습니다', options: [], createdAt: Date.now(), kind: 'guard', guard: { scope: 'lane', planId, no: 1, name: '수집', why: 'weakened', changes: [{ what: 'crit', text: 'M1.c1', why: null }], open: 1, at: 1 } });
    const stall = st.addDecision({ sessionId: LANE_SID, name: '#1 수집', question: '멈춤', options: [], createdAt: Date.now(), kind: 'guard', guard: { scope: 'lane', planId, no: 1, name: '수집', why: 'stalled', open: 1, at: 1 } });
    const hand = mk({ question: '손 카드' });
    ids = { agree: agree.id, answered: answered.id, weak: weak.id, stall: stall.id, hand: hand.id, lead: lead.sessionId };
    // 고치기 전이면 이 합의 카드는 깨우기 예외였다: 이제는 손 카드처럼 막는다(그래서 판이 뜰 때 닫는다)
    st.endDecision(hand.id, { state: 'closed', via: 'agent', at: Date.now() });
    assert.equal(B0.b.laneDrive.blockedWhy(lead.sessionId, { wake: true }), 'card');
    st.reopenDecision(hand.id);
  } finally { await B0.stop(); }
  const state = (st) => Object.fromEntries(Object.entries(ids).filter(([k]) => k !== 'lead').map(([k, id]) => [k, [st.getDecision(id).state, st.getDecision(id).via]]));
  const B1 = await board({ dir });
  let first;
  try {
    first = state(B1.b.store);
    assert.deepEqual(first, { agree: ['closed', 'retired'], answered: ['answered', 'pc'], weak: ['closed', 'retired'], stall: ['open', null], hand: ['open', null] });
    assert.deepEqual(evs(B1.b, 'decision_end').filter((e) => e.via === 'retired').map((e) => e.id).sort(), [ids.agree, ids.weak].sort());
    assert.deepEqual(retireContractCards(B1.b), [], '되풀이해도 닫을 것이 없다');
  } finally { await B1.stop(); }
  const B2 = await board({ dir });
  try {
    assert.deepEqual(state(B2.b.store), first, '두 번 떠도 같다');
    assert.equal(evs(B2.b, 'decision_end').filter((e) => e.via === 'retired').length, 2, '두 번째 뜰 때 더 닫지 않는다');
  } finally { await B2.stop(); }
});

test('P509 C5 휴대폰·깨우기: 옛 카드에 lane·changes 칸이 있어도 휴대폰 꼴에 싣지 않고, 판이 둔 카드 예외는 그대로', () => {
  const agree = { id: 7, kind: 'decide', sessionId: 's1', name: 'lead', question: 'q', options: ['합의'], why: null, createdAt: 5, lane: { planId: 3, kind: 'agree' } };
  assert.equal('lane' in cardOf(agree), false);
  const weak = { id: 8, kind: 'guard', sessionId: LANE_SID, name: '#1', question: 'q', options: [], createdAt: 6, guard: { scope: 'lane', planId: 3, no: 1, name: '배송', why: 'weakened', changes: [{ what: 'crit' }], open: 1, at: 6 } };
  assert.deepEqual(cardOf(weak).guard, { scope: 'lane', planId: 3, no: 1, name: '배송', why: 'weakened', open: 1, at: 6 });
  const stall = { ...weak, id: 9, guard: { scope: 'lane', planId: 3, no: 1, name: '배송', why: 'stalled', open: 1, at: 6, owner: 'lead' } };
  assert.deepEqual(cardOf(stall).guard, { scope: 'lane', planId: 3, no: 1, name: '배송', why: 'stalled', open: 1, at: 6 }, '허용 짝: P501 레인 카드는 그대로');
});

test('P509 C6 안내·도움말·계약: 계약 쓰기 절과 낱말이 없고 두 문장이 있다. 계약 버전 16', () => {
  const g = readLaneGuide('ko'); // P513: 한국어 안내(영어는 p513 시험)
  assert.doesNotMatch(g, /atrium plan (bound|stop|propose)|합의|계약|--kind|가정/);
  assert.match(g, /범위와 끝내는 때는 목표 문장에 쓴다\./);
  assert.match(g, /항목 글은 한 줄로 쓰고 근거와 사람 원문은 지시서에 둔다\./);
  assert.match(g, /atrium plan crit M1/, '허용 짝: 기준 쓰기는 남는다');
  assert.doesNotMatch(PLAN_HELP, /plan (bound|stop|propose)|합의|계약|status .*--why/);
  assert.match(PLAN_HELP, /ms <코드> --done --why/);
  const args = VERBS.find((v) => v.name === 'plan').args[0];
  assert.doesNotMatch(args, /bound|stop|propose/); assert.match(args, /crit \| pass/);
  assert.equal(CONTRACT_VERSION, 20); // 모델 이름을 정확히 받아 20. 병합 봇을 걷어 19. // P440: cancel로 17.
});
