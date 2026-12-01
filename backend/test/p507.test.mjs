// P507 단위 시험: 사람 확인 요청(레인 개편 M3.7). 기준 칸 ready, atrium plan ready, userCriteria·critCheck 조건, 풀리는 때, 가져오기, 보기·소식, --from 기준 ID.
// 고치기 전 plan.mjs·plan-cli.mjs·lane-drive 서명·글(test/fixtures/p507-before, 5d456c4f)과 견준다. 판 틀은 p503 시험과 같다(진짜 저장소·전달 대기열·Branch, 가짜 에이전트).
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
import { DatabaseSync } from 'node:sqlite';
import { Store } from '../src/store.mjs';
import { newRuntime, applyHook, applyTermStatus, deriveState } from '../src/state.mjs';
import { workspaceOf } from '../src/git.mjs';
import { DeliveryQueue } from '../src/delivery.mjs';
import { Branch } from '../src/branch.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-p507-'));
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 3000) { const t0 = Date.now(); while (!fn()) { if (Date.now() - t0 > ms) throw new Error('until: 시간 초과'); await tick(10); } }

// ---------- 가짜 판: 진짜 저장소·전달 대기열·Branch, 가짜 에이전트 ----------
async function board({ dir = tmp(), drive = {} } = {}) {
  const store = new Store(path.join(dir, 'board.db'));
  const ws = await workspaceOf(dir);
  if (!store.getWorkspace || !store.getWorkspace(ws.key)) try { store.insertWorkspace({ ...ws, createdAt: 1 }); } catch {}
  const cfg = { profile: 'dev', terminalSession: 'atrium-dev-p507test', port: 0, dataDir: dir, sessionsDir: path.join(dir, 'sessions'), inputQuietMs: 3000, submitConfirmMs: 3000, deliveryMaxWaitMs: 60000, submitRetries: 0 };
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
const envOf = (b, s) => ({ ATRIUM_LANG: 'ko' /* P513: 판이 세션 env에 넣는 세션 언어(이 시험의 세션은 ko) */, ATRIUM_PORT: String(b.cfg.port), ATRIUM_SESSION_ID: s.sessionId, ATRIUM_SESSION_TOKEN: b.branch.token(s.sessionId), ATRIUM_TERMINAL_SESSION: b.cfg.terminalSession });

import { PLAN, applyPlanOp, applyPlanOps, validatePlanDoc, planMarkdown, planSummary, userCriteria, findCrit, findItem, NOT_READY_TEXT, JUDGED_TEXT, HUMAN_OPS } from '../src/plan.mjs';
import { parsePlanArgs, showLines, writeLines } from '../src/plan-cli.mjs';
import { progressSig, wakeText } from '../src/lane-drive.mjs';
import * as OLD from './fixtures/p507-before/plan.mjs';
import * as OLDCLI from './fixtures/p507-before/plan-cli.mjs';
import * as OLDLD from './fixtures/p507-before/lane-drive.mjs';

// ---------- P507 ----------
const H = (b) => b.plans.handlers();
const evs = (b, kind) => b.store.db.prepare('SELECT * FROM events WHERE kind = ?').all(kind).map((e) => JSON.parse(e.data));
const WAKE = (t) => t.startsWith('[Atrium]') && t.includes('쉬는 동안 레인이 바뀌었다');
const wakes = (s) => s.texts.filter(WAKE);
const AG = { by: 'lead', via: 'agent', sessionId: 'S-lead' };
const HU = { by: 'user', via: 'pc' };
const codeOf = (f) => { try { f(); } catch (e) { return e.code; } return null; };
const errOf = (f) => { try { f(); } catch (e) { return e; } return null; };
const acode = async (p) => { try { await p; } catch (e) { return e.code; } return null; };
async function lane(B, { name = '수집', lead = null, items = ['첫째', '둘째'] } = {}) {
  const l = lead || B.add('lead');
  const v = B.b.plans.verb(l, { action: 'new', name });
  B.b.plans.verb(l, { action: 'op', plan: v.plan.no, ops: [{ op: 'goal', text: '수집을 끝낸다' }, { op: 'ms', code: 'M1', title: '하나' }, ...items.map((t) => ({ op: 'itemAdd', ms: 'M1', text: t }))] });
  return { lead: l, planId: v.plan.planId, no: v.plan.no };
}
const op = (B, s, ops, extra = {}) => B.b.plans.verb(s, { action: 'op', plan: 1, ...extra, ops: Array.isArray(ops) ? ops : [ops] });
const hop = (B, planId, o) => H(B.b)['plan.op']({ planId, op: o }, null);
const docOf = (B, planId) => B.b.store.getPlan(planId).doc;
const listed = async (B, planId) => (await H(B.b)['plan.list']({})).plans.find((p) => p.planId === planId).userCriteria;
function unitFor(B, { id, from, to, planId, item, status = 'done' }) {
  B.b.store.insertUnit({ id, from: from.sessionId, to: to.sessionId, origin: 'child', spec: 'x', status, createdAt: Date.now(), closedAt: status === 'open' ? null : Date.now() });
  B.b.laneWork.addLinks(B.b.store.getUnit(id), { planId, items: [item], reopen: {} }, from);
}
const ev = (p) => ({ ref: p, abs: p });
// 사람 몫 열린 기준 하나(M1.c1)와 관리자 기준 하나(M1.c2)가 든 순수 문서
const base = () => applyPlanOps(OLD.emptyPlan(), [{ op: 'ms', code: 'M1', title: '하나' }, { op: 'itemAdd', ms: 'M1', text: '가' }, { op: 'crit', code: 'M1', text: '화면이 맞다', check: '사람이 본다', who: 'user' }, { op: 'crit', code: 'M1', text: '시험', check: 'p1', who: 'head' }], { actor: AG }).doc;
const PIC = [{ kind: 'file', ref: '.atrium/records/lane-1/M1.c1/shot.png' }];
const ready = (d, extra = {}) => applyPlanOp(d, { op: 'ready', id: 'M1.c1', note: '설정 화면을 본다', evidence: PIC, ...extra }, { actor: AG }).doc;
const C = (d, id = 'M1.c1') => findCrit(d, id).crit;

test('P507 C1 순수: 요청 전 사람 몫 기준은 userCriteria에 없고 critCheck가 not_ready다. 요청 뒤에는 실리고(note·evidence) critCheck가 된다', () => {
  const d = base();
  assert.equal('ready' in C(d), false, '새 기준은 칸을 만들지 않는다');
  assert.deepEqual(userCriteria(d), [], '요청 전: 없다');
  const e = errOf(() => applyPlanOp(d, { op: 'critCheck', id: 'M1.c1', ok: true }, { actor: HU }));
  assert.deepEqual([e.code, e.message], ['not_ready', NOT_READY_TEXT.ko]);
  // 허용 짝: 요청 뒤
  const r = ready(d);
  assert.deepEqual(userCriteria(r).map((c) => [c.id, c.note, c.evidence.map((x) => x.ref)]), [['M1.c1', '설정 화면을 본다', [PIC[0].ref]]]);
  assert.deepEqual(userCriteria(r)[0].ready, { at: C(r).ready.at, by: 'lead', note: '설정 화면을 본다' }, 'P508 약속: 줄마다 ready 객체(창이 새 판의 줄을 가린다)');
  const ok = applyPlanOp(r, { op: 'critCheck', id: 'M1.c1', ok: true }, { actor: HU });
  assert.deepEqual([C(ok.doc).state, C(ok.doc).by, C(ok.doc).ready, C(ok.doc).evidence.map((x) => x.ref)], ['pass', 'user', null, [PIC[0].ref]], '사람의 판정은 요청이 붙인 근거를 남기고 요청을 지운다');
  assert.deepEqual(userCriteria(ok.doc), [], '판정이 나면 카드에서 빠진다');
  // focus가 아니거나 닫힌 마일스톤의 요청은 카드에 없다(ready는 남는다)
  const other = applyPlanOps(r, [{ op: 'ms', code: 'M2', title: '둘' }, { op: 'focus', code: 'M2' }], { actor: AG }).doc;
  assert.deepEqual([userCriteria(other).length, !!C(other).ready], [0, true]);
  assert.equal(userCriteria(applyPlanOp(other, { op: 'focus', code: 'M1' }, { actor: AG }).doc).length, 1);
});

test('P507 리드 c: 고치기 전에 만든 레인(focus 마일스톤의 사람 몫 열린 기준, ready 칸 없음)은 plan.list에 0개이고 critCheck를 거절한다. plan ready 뒤에는 실린다(실제 판 조립)', async () => {
  const B = await board();
  try {
    const lead = B.add('lead');
    const v = B.b.plans.verb(lead, { action: 'new', name: '레인 개편' });
    // 고치기 전 코드가 만든 문서: 아직 만들지도 않은 M3의 사람 몫 기준 둘
    const old = OLD.applyPlanOps(OLD.emptyPlan(), [{ op: 'goal', text: '목표' }, { op: 'ms', code: 'M3', title: '아직 안 만든 것' }, { op: 'itemAdd', ms: 'M3', text: '만든다' },
      { op: 'crit', code: 'M3', text: '검증 봇 표가 맞다', check: '사람이 본다', who: 'user' }, { op: 'crit', code: 'M3', text: '휴대폰에서도 보인다', check: '사람이 본다', who: 'user' }], { actor: AG }).doc;
    assert.equal(OLD.userCriteria(old).length, 2, '고치기 전: 만들자마자 사람에게 둘이 떴다(신고된 경우)');
    assert.equal(old.milestones[0].criteria.some((c) => 'ready' in c), false);
    await H(B.b)['plan.import']({ planId: v.plan.planId, doc: old }, null);
    assert.deepEqual(await listed(B, v.plan.planId), [], '레인 보기 줄(할 일 목록·목표 판의 바탕)에 없다');
    const e = await hop(B, v.plan.planId, { op: 'critCheck', id: 'M3.c1', ok: true }).catch((x) => x);
    assert.deepEqual([e.code, e.message], ['not_ready', NOT_READY_TEXT.en], '사람이 읽는 한 문장(판 언어, 이 판은 en)');
    assert.equal(findCrit(docOf(B, v.plan.planId), 'M3.c1').crit.state, 'open', '거절된 확인은 아무것도 바꾸지 않는다');
    const r = B.b.plans.verb(lead, { action: 'op', plan: v.plan.no, ops: [{ op: 'ready', id: 'M3.c1', note: '설정 › 봇 표를 본다' }] });
    assert.match(r.log[0], /check requested: M3\.c1: 설정 › 봇 표를 본다/); // P513: 바뀜 기록 줄은 쓸 때의 판 언어(이 판은 en)
    assert.deepEqual((await listed(B, v.plan.planId)).map((c) => [c.id, c.note, c.ready.note, c.ready.by]), [['M3.c1', '설정 › 봇 표를 본다', '설정 › 봇 표를 본다', 'lead']], '요청한 것만(ready 객체도 plan.list 줄에)');
    await hop(B, v.plan.planId, { op: 'critCheck', id: 'M3.c1', ok: true });
    assert.equal(findCrit(docOf(B, v.plan.planId), 'M3.c1').crit.state, 'pass');
    assert.equal(await acode(hop(B, v.plan.planId, { op: 'critCheck', id: 'M3.c2', ok: true })), 'not_ready', '요청하지 않은 다른 기준은 그대로 막힌다');
    const ej = await hop(B, v.plan.planId, { op: 'critCheck', id: 'M3.c1', ok: false, note: 'x' }).catch((x) => x);
    assert.deepEqual([ej.code, ej.message], ['not_ready', JUDGED_TEXT.en], '이미 판정한 기준은 그 뜻의 한 문장(코드는 같다)');
    // 판 언어가 ko면 ko 문장
    B.b.features = { settings: { get: () => ({ language: 'ko' }) } };
    const e2 = await hop(B, v.plan.planId, { op: 'critCheck', id: 'M3.c2', ok: false, note: 'x' }).catch((x) => x);
    assert.deepEqual([e2.code, e2.message], ['not_ready', NOT_READY_TEXT.ko]);
  } finally { await B.stop(); }
});

test('P507 C2 plan ready: who=head·열림 아님·없는 기준은 거절(거절마다 허용 짝), 근거 파일은 pass와 같은 규칙, 만든 쪽 규칙 없음, --undo, 이벤트 lane_ready', async () => {
  const B = await board();
  try {
    const { lead, planId } = await lane(B);
    const w1 = B.add('w1');
    op(B, lead, [{ op: 'crit', code: 'M1', text: '화면', check: '사람이 본다', who: 'user' }, { op: 'crit', code: 'M1', text: '시험', check: 'p1' }, { op: 'crit', code: 'M1', text: '둘째 화면', check: '본다', who: 'user' }]);
    const dir = B.dir;
    fs.writeFileSync(path.join(dir, 'shot.png'), 'png');
    // who=head는 거절, who=user는 된다
    assert.equal(codeOf(() => op(B, lead, { op: 'ready', id: 'M1.c2' })), 'not_permitted');
    // 없는 기준
    assert.equal(codeOf(() => op(B, lead, { op: 'ready', id: 'M1.c9' })), 'not_found');
    // 열림 아님: 막힘은 거절, 다시 열면 된다
    op(B, lead, { op: 'block', id: 'M1.c3', note: '서버 없음' });
    assert.equal(codeOf(() => op(B, lead, { op: 'ready', id: 'M1.c3' })), 'not_open');
    op(B, lead, [{ op: 'critReopen', id: 'M1.c3' }, { op: 'ready', id: 'M1.c3' }]);
    assert.ok(findCrit(docOf(B, planId), 'M1.c3').crit.ready);
    // 근거 파일: 없는 파일·비밀 꼴 이름·빈칸뿐인 파일은 거절(요청도 안 된다)
    assert.ok(codeOf(() => op(B, lead, { op: 'ready', id: 'M1.c1', evidence: [ev(path.join(dir, 'none.png'))] })));
    fs.writeFileSync(path.join(dir, '.env'), 'X=1');
    assert.ok(codeOf(() => op(B, lead, { op: 'ready', id: 'M1.c1', evidence: [ev(path.join(dir, '.env'))] })));
    fs.writeFileSync(path.join(dir, 'blank.txt'), '  \n');
    assert.ok(codeOf(() => op(B, lead, { op: 'ready', id: 'M1.c1', evidence: [ev(path.join(dir, 'blank.txt'))] })));
    assert.equal(findCrit(docOf(B, planId), 'M1.c1').crit.ready ?? null, null, '거절된 요청은 남지 않는다');
    // 거절된 요청(who head)은 워크트리 파일을 복사하지 않는다
    const wt = path.join(dir, '.claude', 'worktrees', 'w1'); fs.mkdirSync(wt, { recursive: true });
    fs.writeFileSync(path.join(wt, 'shot2.png'), 'png2');
    assert.equal(codeOf(() => op(B, lead, { op: 'ready', id: 'M1.c2', evidence: [ev(path.join(wt, 'shot2.png'))] })), 'not_permitted');
    assert.equal(fs.existsSync(path.join(dir, '.atrium', 'records', 'lane-1', 'M1.c2')), false);
    // 허용 짝: 주 체크아웃 안은 상대 경로, 워크트리 파일은 .atrium/records/lane-1/M1.c1/로 복사
    op(B, lead, { op: 'ready', id: 'M1.c1', note: '설정 화면', evidence: [ev(path.join(dir, 'shot.png')), ev(path.join(wt, 'shot2.png'))] });
    let c = findCrit(docOf(B, planId), 'M1.c1').crit;
    assert.equal(c.evidence[0].ref, 'shot.png');
    assert.match(c.evidence[1].ref, /^\.atrium\/records\/lane-1\/M1\.c1\//);
    assert.ok(fs.existsSync(path.join(dir, c.evidence[1].ref)));
    // 다시 치면 note를 바꾸고, --evidence를 안 주면 근거는 그대로
    op(B, lead, { op: 'ready', id: 'M1.c1', note: '다시 본다' });
    c = findCrit(docOf(B, planId), 'M1.c1').crit;
    assert.deepEqual([c.ready.note, c.evidence.length], ['다시 본다', 2]);
    // 일 근거: 이 레인에 이어진 일이어야 하고, 열린 일은 거절, done 일은 된다. 만든 쪽(w1)도 요청은 된다
    unitFor(B, { id: 'u-open', from: lead, to: w1, planId, item: 'M1.1', status: 'open' });
    unitFor(B, { id: 'u-done', from: lead, to: w1, planId, item: 'M1.1', status: 'done' });
    assert.equal(codeOf(() => op(B, w1, { op: 'ready', id: 'M1.c1', evidence: ['u-open'] })), 'evidence_unit');
    op(B, w1, { op: 'ready', id: 'M1.c1', evidence: ['u-done'] });
    assert.deepEqual(findCrit(docOf(B, planId), 'M1.c1').crit.evidence, [{ kind: 'unit', ref: 'u-done', note: null }], '만든 쪽 규칙을 걸지 않는다(통과는 사람이 찍는다)');
    assert.equal(codeOf(() => op(B, w1, { op: 'pass', id: 'M1.c2', evidence: ['u-done'] })), 'maker', '대조: 같은 세션의 pass는 만든 쪽이라 막힌다');
    // --undo: 요청과 근거를 지운다. 없는 요청의 --undo는 바뀜 없음
    op(B, lead, { op: 'ready', id: 'M1.c1', undo: true });
    c = findCrit(docOf(B, planId), 'M1.c1').crit;
    assert.deepEqual([c.ready, c.evidence], [null, []]);
    const again = op(B, lead, { op: 'ready', id: 'M1.c1', undo: true });
    assert.deepEqual(again.log, []);
    // 이벤트: 바뀐 요청마다
    assert.deepEqual(evs(B.b, 'lane_ready').map((e) => [e.id, e.evidence, e.undo]), [['M1.c3', 0, false], ['M1.c1', 2, false], ['M1.c1', 2, false], ['M1.c1', 1, false], ['M1.c1', 0, true]]);
    assert.ok(evs(B.b, 'lane_ready').every((e) => e.planId === planId));
    // 사람은 ready를 하지 않는다(HUMAN_OPS 밖)
    assert.equal(HUMAN_OPS.includes('ready'), false);
    assert.equal(await acode(hop(B, planId, { op: 'ready', id: 'M1.c1' })), 'not_permitted');
  } finally { await B.stop(); }
});

test('P507 C3 요청이 풀리는 때: 글·확인·누가 고침, reopen, block, 사람의 판정. 사람의 "안 됐다" 뒤 reopen → ready로 다시 묻는다(허용 짝: 바뀐 것이 없는 고침은 그대로)', () => {
  const r = ready(base());
  for (const [what, o] of [['글', { text: '새 화면이 맞다' }], ['확인', { check: '다르게 본다' }], ['누가', { who: 'head' }]]) {
    const d = applyPlanOp(r, { op: 'critEdit', id: 'M1.c1', ...o }, { actor: AG }).doc;
    assert.deepEqual([C(d).ready, C(d).evidence, userCriteria(d).length], [null, [], 0], what + '을 고치면 요청이 풀린다');
  }
  const same = applyPlanOp(r, { op: 'critEdit', id: 'M1.c1', text: '화면이 맞다' }, { actor: AG }).doc;
  assert.ok(C(same).ready, '허용 짝: 같은 글로 고치면 그대로');
  const back = applyPlanOps(r, [{ op: 'critEdit', id: 'M1.c1', who: 'head' }, { op: 'critEdit', id: 'M1.c1', who: 'user' }], { actor: AG }).doc;
  assert.deepEqual([C(back).ready, userCriteria(back).length], [null, 0], '누가를 돌려놓아도 요청은 다시 해야 한다');
  const ro = applyPlanOp(r, { op: 'critReopen', id: 'M1.c1' }, { actor: AG }).doc;
  assert.deepEqual([C(ro).ready, userCriteria(ro).length], [null, 0], 'reopen');
  const bl = applyPlanOp(r, { op: 'block', id: 'M1.c1', note: '서버 없음' }, { actor: AG }).doc;
  assert.deepEqual([C(bl).state, C(bl).ready], ['blocked', null], 'block');
  // 사람의 "안 됐다" → 다시 묻기
  const no = applyPlanOp(r, { op: 'critCheck', id: 'M1.c1', ok: false, note: '버튼이 없다' }, { actor: HU }).doc;
  assert.deepEqual([C(no).state, C(no).ready, C(no).last.state], ['fail', null, 'fail']);
  const ej = errOf(() => applyPlanOp(no, { op: 'critCheck', id: 'M1.c1', ok: true }, { actor: HU }));
  assert.deepEqual([ej.code, ej.message, ej.judged], ['not_ready', JUDGED_TEXT.ko, true], '답한 뒤에는 다시 요청해야 한다(이미 판정한 기준의 글)');
  assert.equal(codeOf(() => applyPlanOp(no, { op: 'ready', id: 'M1.c1' }, { actor: AG })), 'not_open', '실패인 채로는 요청하지 못한다(먼저 reopen)');
  const re = applyPlanOps(no, [{ op: 'critReopen', id: 'M1.c1' }, { op: 'ready', id: 'M1.c1', note: '고쳤다' }], { actor: AG }).doc;
  assert.deepEqual(userCriteria(re).map((c) => [c.id, c.note]), [['M1.c1', '고쳤다']]);
  const yes = applyPlanOp(re, { op: 'critCheck', id: 'M1.c1', ok: true }, { actor: HU }).doc;
  assert.deepEqual([C(yes).state, C(yes).last.state], ['pass', 'pass']);
});

test('P507 C4 돌아가는 길이 없다: 가져오기·who 바꾸기·지웠다 다시 만들기·에이전트 critCheck로 요청 없이 사람 카드를 띄우거나 사람 판정을 받지 못한다', async () => {
  // 가져오기 검사: ready는 사람 몫 열린 기준에만(그 밖은 버림), null 칸은 그대로
  const r = ready(base());
  const raw = structuredClone(r);
  raw.milestones[0].criteria[1].ready = { at: 1, by: 'x', note: 'head 기준' };
  const passed = structuredClone(raw); passed.milestones[0].criteria[0].state = 'pass';
  assert.equal('ready' in validatePlanDoc(JSON.stringify(raw)).milestones[0].criteria[1], false, 'who head의 ready는 버린다');
  assert.equal('ready' in validatePlanDoc(JSON.stringify(passed)).milestones[0].criteria[0], false, '통과한 기준의 ready는 버린다');
  assert.deepEqual(validatePlanDoc(JSON.stringify({ name: 'x', ...r })), r, '허용 짝: 내보냈다 가져와도 잃지 않는다');
  const nul = applyPlanOp(r, { op: 'ready', id: 'M1.c1', undo: true }, { actor: AG }).doc;
  assert.deepEqual(validatePlanDoc(JSON.stringify(nul)), nul, 'ready: null 칸도 그대로');
  // 지웠다 다시 만들기: 새 ID, 요청 없음
  const rm = applyPlanOps(r, [{ op: 'critRm', id: 'M1.c1' }, { op: 'crit', code: 'M1', text: '화면이 맞다', check: '사람이 본다', who: 'user' }], { actor: AG }).doc;
  assert.deepEqual([userCriteria(rm).length, codeOf(() => applyPlanOp(rm, { op: 'critCheck', id: 'M1.c3', ok: true }, { actor: HU }))], [0, 'not_ready']);
  // 에이전트는 critCheck를 못 한다(요청이 있어도)
  assert.equal(codeOf(() => applyPlanOp(r, { op: 'critCheck', id: 'M1.c1', ok: true }, { actor: AG })), 'not_permitted');
  // 허용 짝: 코드 바꾸기는 요청을 데리고 간다
  const rn = applyPlanOp(r, { op: 'ms', code: 'M1', newCode: 'A1' }, { actor: AG }).doc;
  assert.deepEqual(userCriteria(rn).map((c) => c.id), ['A1.c1']);
  // 판: 에이전트의 가져오기(--new)는 ready를 받지 않는다, 사람의 가져오기는 받는다
  const B = await board();
  try {
    const lead = B.add('lead');
    const a = B.b.plans.verb(lead, { action: 'import', new: '에이전트', doc: JSON.stringify(r) });
    assert.deepEqual(await listed(B, a.plan.planId), [], '에이전트 가져오기: 요청 없음');
    assert.equal(await acode(hop(B, a.plan.planId, { op: 'critCheck', id: 'M1.c1', ok: true })), 'not_ready');
    const h = await H(B.b)['plan.import']({ workspace: B.ws.key, new: '사람', doc: JSON.stringify(r) }, null);
    assert.deepEqual((await listed(B, h.plan.planId)).map((c) => c.id), ['M1.c1'], '사람 가져오기: 파일 그대로');
  } finally { await B.stop(); }
});

// 옛 문서 표본(사람 몫 기준이 없는 것): P503 표본 + 계약·관리자 기준이 든 것
const OLD_DOCS = [
  { version: 1, goal: null, metrics: [], focus: null, milestones: [], nextItem: {} },
  { goal: '하나' },
  { version: 1, name: '수집', goal: '수집을 끝낸다', metrics: [{ id: 'm1', name: '건수', target: '100', now: '40', unit: '건' }], focus: 'M2',
    milestones: [
      { code: 'M1', title: '시작', purpose: '틀', doneWhen: '모두 됨\n두 줄', state: 'done', doneAt: 1700000000000, items: [{ id: 'M1.1', text: '가', note: null, who: 'head', done: { at: 1, by: 'lead', via: 'agent' }, snoozeUntil: null }] },
      { code: 'M2', title: '둘', purpose: null, doneWhen: null, state: 'open', doneAt: null, items: [{ id: 'M2.1', text: '나', note: '메모\n둘', who: 'user', done: null, snoozeUntil: 1900000000000 }, { id: 'M2.3', text: '다', who: 'head', done: true }] },
    ], nextItem: { M1: 2, M2: 5 } },
  { version: 1, goal: '계약', metrics: [], focus: 'M1', // P509: 계약 칸(bounds·nextBound·stop·agreed)은 걷어 표본에서 뺐다(그 칸이 든 문서는 p509 시험이 본다)
    milestones: [{ code: 'M1', title: '하나', purpose: null, doneWhen: null, state: 'open', doneAt: null, items: [{ id: 'M1.1', text: '가', note: null, who: 'head', done: null, snoozeUntil: null, from: 'M1.c1' }],
      criteria: [{ id: 'M1.c1', text: '가', check: 'x', who: 'head', state: 'pass', evidence: [{ kind: 'file', ref: 'a.md', note: null }], by: 'v', at: 2, self: false, note: null }, { id: 'M1.c2', text: '나', check: 'y', who: 'head', state: 'open', evidence: [], by: null, at: null, self: false, note: null }] }],
    nextItem: { M1: 2 }, nextCrit: { M1: 3 } },
];
const X = (S, doc, all) => ({ no: 1, name: '수집', owner: { name: 'lead', open: true }, status: 'active', drive: true, stalled: null, rev: 4, doc, summary: S.planSummary(doc, 5), manager: true, all, at: 10, updatedAt: 5, updatedBy: 'lead', otherChanges: [], work: {}, reopened: 0 });

test('P507 C5 옛 문서: 사람 몫 기준이 없는 문서의 가져오기·보기·내보내기·연산·서명·깨우는 글이 고치기 전(5d456c4f)과 바이트로 같다. 사람 몫 열린 기준이 있던 문서는 요청 전으로 읽힌다', () => {
  for (const raw of OLD_DOCS) {
    const a = OLD.validatePlanDoc(JSON.stringify(raw)), b = validatePlanDoc(JSON.stringify(raw));
    assert.equal(JSON.stringify(b), JSON.stringify(a), '가져온 문서');
    assert.equal(planMarkdown(b, { name: 'w · 수집' }), OLD.planMarkdown(a, { name: 'w · 수집' }), 'Markdown');
    for (const all of [false, true]) assert.deepEqual(showLines(X({ planSummary }, b, all)), OLDCLI.showLines(X(OLD, a, all)).filter((l) => !l.startsWith('합의  ')), '보기 글 all=' + all); // P509: 기준이 있는 레인의 "합의  전" 줄은 걷었다
    assert.equal(progressSig({ status: 'active', doc: b }), OLDLD.progressSig({ status: 'active', doc: a }), '진행 서명');
    const ops = [{ op: 'ms', code: 'M9', title: '새' }, { op: 'itemAdd', ms: 'M9', text: '가' }, { op: 'crit', code: 'M9', text: '관리자 기준', check: 'x' }, { op: 'block', id: 'M9.c1', note: 'n' }, { op: 'critReopen', id: 'M9.c1' }, { op: 'critEdit', id: 'M9.c1', text: '고침', why: 'w' }, { op: 'ms', code: 'M9', newCode: 'M8' }, { op: 'msRm', code: 'M8', why: 'w' }]; // (P509: why는 이제 읽지 않는다. 옛 코드와 같은 결과인지 본다)
    const ctx = { now: 7, actor: AG };
    assert.equal(JSON.stringify(applyPlanOps(b, ops, ctx).doc), JSON.stringify(OLD.applyPlanOps(a, ops, ctx).doc), '옛 연산 결과');
    assert.deepEqual(writeLines({ ok: true, rev: 5, changed: applyPlanOps(b, ops, ctx).results, log: ['x'], manager: true, plan: { doc: b } }, { action: 'op', ops }), OLDCLI.writeLines({ ok: true, rev: 5, changed: OLD.applyPlanOps(a, ops, ctx).results, log: ['x'], manager: true, plan: { doc: a } }, { action: 'op', ops }));
  }
  const lanes = [{ no: 1, name: '수집', why: 'progress', bits: ['M1.1 체크(사용자)'], open: 2, focus: { code: 'M1', done: 1, total: 3 }, unready: 0 }, { no: 2, name: '둘', why: 'nudge', items: ['M1.2'], focusDone: false, open: 1, focus: null, unready: 0, pick: true }];
  assert.equal(wakeText(lanes, { unanswered: 1 }), OLDLD.wakeText(lanes, { unanswered: 1 }).split('[Atrium 보드]').join('[Atrium]'), '요청 전 기준이 없으면 깨우는 글도 같다'); // P513: 옛 코드 사본은 그대로, 견줄 때 판 알림 머리만 맞춘다
  // 사람 몫 열린 기준이 있던 문서: 요청 전
  const old = OLD.applyPlanOps(OLD.emptyPlan(), [{ op: 'ms', code: 'M1', title: '하나' }, { op: 'crit', code: 'M1', text: '화면', check: '본다', who: 'user' }], { actor: AG }).doc;
  const d = validatePlanDoc(JSON.stringify(old));
  assert.deepEqual([OLD.userCriteria(old).length, userCriteria(d).length], [1, 0]);
  assert.match(showLines(X({ planSummary }, d, false)).join('\n'), /기준 M1\.c1 +\[열림·요청 전\] \(사람\) 화면/);
  assert.match(planMarkdown(d), /- \[열림·요청 전\] M1\.c1 \(사용자\) 화면/);
});

test('P507 C6 보기·소식: plan show·--md의 요청 전/확인 요청, 바뀜 기록, 진행 서명, 깨우기·재촉 글의 "요청 전" 구절(실제 판 깨우기 포함)', async () => {
  const r = ready(base());
  const show = showLines(X({ planSummary }, r, false)).join('\n');
  assert.match(show, /기준 M1\.c1 +\[열림·확인 요청\] \(사람\) 화면이 맞다.*근거 \.atrium\/records\/lane-1\/M1\.c1\/shot\.png.*· 요청: 설정 화면을 본다/);
  assert.match(show, /기준 M1\.c2 +\[열림\] 시험/, '관리자 기준은 그대로');
  assert.match(planMarkdown(r), /- \[열림·확인 요청\] M1\.c1 \(사용자\) 화면이 맞다 — 확인: 사람이 본다 — 근거: \.atrium\/records\/lane-1\/M1\.c1\/shot\.png — 요청: 설정 화면을 본다/);
  // 서명: 요청은 진행, 거두면 앞 서명으로
  const d0 = base();
  const s0 = progressSig({ status: 'active', doc: d0 });
  assert.notEqual(progressSig({ status: 'active', doc: r }), s0);
  assert.equal(progressSig({ status: 'active', doc: applyPlanOp(r, { op: 'ready', id: 'M1.c1', undo: true }, { actor: AG }).doc }), s0);
  // 깨우기·재촉 글
  const t = wakeText([{ no: 1, name: '수집', why: 'nudge', items: [], focusDone: true, open: 0, focus: { code: 'M1', done: 1, total: 1 }, unready: 2 }]);
  assert.match(t, /focus M1 항목이 모두 체크됐는데 닫히지 않았다 · 열린 항목 0 · focus M1 1\/1 · 사람 몫 기준 2개 요청 전\(볼 것이 준비되면 atrium plan ready <ID>\)/);
  // CLI 응답 글
  const rr = applyPlanOp(base(), { op: 'ready', id: 'M1.c1' }, { actor: AG });
  assert.match(writeLines({ ok: true, rev: 3, changed: [{ op: 'ready', ...rr.result }], log: rr.log.map((l) => l.summary), plan: { doc: rr.doc } }, { action: 'op', ops: [{ op: 'ready', id: 'M1.c1' }] }).join('\n'), /확인 요청: M1\.c1 · rev 3\nM1\.c1 확인을 사람에게 요청했다\(사람의 할 일 목록과 목표 판에 뜬다\)/);
  assert.deepEqual(parsePlanArgs(['ready', 'M1.c1', '--note', 'n', '--evidence', 'a.png', '--evidence', 'b.png']).ops, [{ op: 'ready', id: 'M1.c1', note: 'n', evidence: ['a.png', 'b.png'] }]);
  assert.deepEqual(parsePlanArgs(['ready', 'M1.c1', '--undo']).ops, [{ op: 'ready', id: 'M1.c1', undo: true }]);
  assert.throws(() => parsePlanArgs(['ready']), /기준 ID/);
  // 실제 판: 사람의 체크로 깨우는 글에 요청 전 구절, 요청한 뒤에는 없다. 바뀜 기록 줄
  const B = await board();
  B.b.features = { settings: { get: () => ({ language: 'ko' }) } }; // P513: 바뀜 기록 줄(판 언어)과 깨우는 글(세션 ko)을 옛 한국어로 견준다
  try {
    const { lead, planId } = await lane(B);
    op(B, lead, [{ op: 'crit', code: 'M1', text: '화면', check: '본다', who: 'user' }]);
    await hop(B, planId, { op: 'check', ids: ['M1.1'] });
    await until(() => wakes(lead).length === 1);
    assert.match(wakes(lead)[0], /레인 #1 수집: M1\.1 체크\(사용자\) · 열린 항목 1 · focus M1 1\/2 · 사람 몫 기준 1개 요청 전\(볼 것이 준비되면 atrium plan ready <ID>\)/);
    op(B, lead, { op: 'ready', id: 'M1.c1', note: '화면을 본다' });
    assert.ok(B.b.store.planLog(planId, { limit: 5 }).some((l) => l.summary === '확인 요청: M1.c1: 화면을 본다'));
    await hop(B, planId, { op: 'check', ids: ['M1.2'] });
    await until(() => wakes(lead).length === 2);
    assert.doesNotMatch(wakes(lead)[1], /요청 전/, '허용 짝: 요청한 뒤에는 없다');
  } finally { await B.stop(); }
});

test('P507 C7 item --from이 기준 ID를 받는다(없는 기준은 거절), 코드를 바꾸면 따라 바뀐다. 판 길(verb)도', async () => {
  const d = base();
  const a = applyPlanOp(d, { op: 'itemAdd', ms: 'M1', text: '발견', from: 'm1.C1' }, { actor: AG });
  assert.equal(findItem(a.doc, a.result.id).item.from, 'M1.c1', '대소문자는 맞춰 둔다');
  assert.equal(codeOf(() => applyPlanOp(d, { op: 'itemAdd', ms: 'M1', text: '발견', from: 'M1.c9' }, { actor: AG })), 'not_found');
  const rn = applyPlanOp(a.doc, { op: 'ms', code: 'M1', newCode: 'A1' }, { actor: AG });
  assert.equal(findItem(rn.doc, 'A1.2').item.from, 'A1.c1');
  assert.equal(Object.keys(rn.result.renamed).some((k) => k.includes('.c')), false, '일 이음(renamed)에는 기준 ID를 넣지 않는다');
  assert.deepEqual(parsePlanArgs(['item', 'M1', '발견', '--from', 'M2.c1']).ops, [{ op: 'itemAdd', ms: 'M1', text: '발견', from: 'M2.c1' }]);
  const B = await board();
  try {
    const { lead, planId } = await lane(B);
    op(B, lead, [{ op: 'crit', code: 'M1', text: '가', check: 'x' }]);
    op(B, lead, { op: 'itemAdd', ms: 'M1', text: '발견', from: 'M1.c1' });
    assert.equal(findItem(docOf(B, planId), 'M1.3').item.from, 'M1.c1');
    assert.equal(codeOf(() => op(B, lead, { op: 'itemAdd', ms: 'M1', text: 'x', from: 'M2.c1' })), 'not_found');
  } finally { await B.stop(); }
});
