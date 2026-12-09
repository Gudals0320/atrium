// P500 단위 시험: 레인 항목 ↔ 일 단위 이음(lane-work.mjs, --item). 레인 개편 M1.1(지시 lane-rework p500-lane-link.md).
// C6: --item 없는 일의 머리·전달 글·done 알림(붙잡아 둔 일·깨우며 맡긴 일 포함)은 고치기 전 코드(dev b2c4d7bc)에서 같은 시나리오로 뽑은 바이트와 같다.
// C7: 붙잡아 둔 일에 이음이 있어도 시도는 한 번(P369), 레인 갈고리는 pump·세션 방송·대기열을 부르지 않는다, 사람 알림(P306)은 그대로.
// C2~C5: 합침은 판이 확인한 ok만, 거절, 항목 여럿·일 여럿·다시 엶, 실패·끊김. 지시 3·6·7: 항목 ID 바뀜·고아 이음, 워크트리 done은 곧바로 병합 중, 다른 워크스페이스 하위.
// 진짜 저장소·전달 대기열·Branch, 가짜 에이전트(p304 시험의 틀). herdr·hc와 claude 없이 돈다.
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
import { Branch, boardSkill, ATRIUM_ALLOW } from '../src/branch.mjs';
import { CONTRACT_VERSION, VERB_NAMES, VERBS, shortHelp } from '../src/cli-contract.mjs';
import { BOARD_SYSTEM_PROMPT } from '../src/launch.mjs';
import { VERB_OP, ORCH_SUB_VERBS, permOf, opRefusal } from '../src/orchestration.mjs';
import { PLAN, HUMAN_OPS, emptyPlan, applyPlanOp, applyPlanOps, planSummary, validatePlanDoc, importCounts, planMarkdown, focusUserItems, docBytes } from '../src/plan.mjs';
import { parsePlanArgs, showLines, writeLines, importLines, meLines, PLAN_HELP } from '../src/plan-cli.mjs';
import { laneName } from '../src/plan-board.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-p304-'));
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 3000) { const t0 = Date.now(); while (!fn()) { if (Date.now() - t0 > ms) throw new Error('until: 시간 초과'); await tick(10); } }

// ---------- 가짜 판: 진짜 저장소·전달 대기열·Branch, 가짜 에이전트 ----------
async function board({ dir = tmp() } = {}) {
  const store = new Store(path.join(dir, 'board.db'));
  const ws = await workspaceOf(dir);
  if (!store.getWorkspace || !store.getWorkspace(ws.key)) try { store.insertWorkspace({ ...ws, createdAt: 1 }); } catch {}
  const cfg = { profile: 'dev', terminalSession: 'atrium-dev-p304test', port: 0, dataDir: dir, sessionsDir: path.join(dir, 'sessions'), inputQuietMs: 3000, submitConfirmMs: 3000, deliveryMaxWaitMs: 60000, submitRetries: 0 };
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
  b.branch = new Branch(b, { readyWaitMs: 30, submitWaitMs: 10, noticeBatchMs: 20, verbs: { pollMs: 15, settleMs: 800, turnGraceMs: 300, answerGraceMs: 200 }, merger: { landDefault: 'merger' } }); // k16: 병합 봇 흐름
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
const envOf = (b, s) => ({ ATRIUM_LANG: 'ko' /* P513: 판이 세션 env에 넣는 세션 언어(이 시험의 세션은 ko) */, ATRIUM_PORT: String(b.cfg.port), ATRIUM_SESSION_ID: s.sessionId, ATRIUM_SESSION_TOKEN: b.branch.token(s.sessionId), ATRIUM_TERMINAL_SESSION: b.cfg.terminalSession });



import { LaneWork, unitLaneState, itemIds } from '../src/lane-work.mjs';
import { logLines } from '../src/plan-cli.mjs';

// ---------- C6: --item 없는 일의 머리·전달 글·done 알림(고치기 전 코드에서 뽑은 바이트) ----------
const norm = (s) => String(s).replace(/\bu[0-9a-f]{6}\b/g, 'uX').replace(/\bt[0-9a-f]{8}\b/g, 'tX');
const normD = (s) => norm(s).replace(/\bd[0-9a-f]{8,}\b/g, 'dX');
const lastTo = (b, s) => { const rows = b.store.db.prepare('SELECT * FROM deliveries WHERE session_id = ? ORDER BY created_at').all(s.sessionId); return rows.length ? rows[rows.length - 1].text : null; };
async function c6Scenario() {
  const { b, add, stop } = await board();
  const out = {};
  try {
    const lead = add('lead');
    const r = await b.branch.spawnChild(lead, { name: 'w1', prompt: '첫 일: 파일 하나를 고친다', wait: false });
    const w1 = b.sessions.get(r.sessionId);
    await until(() => w1.texts.length >= 1);
    out.childText = norm(w1.texts[0]);
    const { progress, ...itemRest } = U(b).item(w1).item; // P443: 진행 메모 자리(progress)는 새 칸이라 빼고 견준다(그 칸은 p443 시험이 지킨다)
    assert.ok(progress && progress.path.endsWith('/.atrium/progress/w1-' + U(b).item(w1).item.id + '.md'));
    out.item = norm(JSON.stringify({ ...itemRest, createdAt: 0, startedAt: 0 }));
    await until(() => w1.rt.state !== 'working' && b.summary(w1).state === 'ready');
    const d1 = await U(b).doneVerb(w1, { result: 'ok', text: '고쳤다. 시험 통과' });
    out.doneOk = norm(JSON.stringify(d1));
    await until(() => !!lastTo(b, lead));
    out.doneOkNotice = norm(lastTo(b, lead));
    await b.branch.verbs.prompt(lead, { name: 'w1', text: '둘째 일: 다른 파일' });
    await until(() => w1.texts.length >= 2);
    out.promptText = norm(w1.texts[1]);
    await until(() => b.summary(w1).state === 'ready');
    await U(b).doneVerb(w1, { result: 'failed', text: '못 했다: 파일이 없다' });
    await until(() => (lastTo(b, lead) || '').includes('failed'));
    out.doneFailNotice = norm(lastTo(b, lead));
    const cx = add('cx', { kind: 'codex' });
    b.branch.setRelation(lead, cx, 'sub', { quiet: true });
    await b.branch.verbs.prompt(lead, { name: 'cx', text: '셋째 일' });
    await until(() => cx.texts.length >= 1);
    out.codexText = norm(cx.texts[0]);
    // 붙잡아 둔 일(다른 위 세션의 열린 시도가 끝난 뒤 판이 넣는다)
    const H = add('head'); const w = add('w', { workMs: 60 });
    b.branch.setRelation(H, w, 'sub', { quiet: true });
    await b.branch.verbs.prompt(H, { name: 'w', text: '먼저 일' });
    b.branch.setRelation(H, w, 'none', { quiet: true });
    b.branch.setRelation(lead, w, 'sub', { quiet: true });
    const hr = await b.branch.verbs.prompt(lead, { name: 'w', text: '붙잡아 둘 일' });
    out.heldResp = normD(JSON.stringify({ unit: hr.unit, delivery: hr.delivery, deliveryId: hr.deliveryId }));
    await until(() => w.texts.length >= 1);
    await U(b).doneVerb(w, { result: 'ok', text: '먼저 끝' });
    await until(() => w.texts.length >= 2);
    out.heldText = norm(w.texts[1]);
    // 깨우며 맡긴 일(atrium child <잠든 하위 이름> --prompt의 길, wakeAgent)
    const z = add('z');
    b.branch.setRelation(lead, z, 'sub', { quiet: true });
    const wk = await b.branch.wakeAgent(lead, { name: 'z', prompt: '깨우며 맡긴 일' });
    out.wakeResp = JSON.stringify({ keys: Object.keys(wk.firstPrompt), woke: wk.woke }); // 상태(queued 등)는 때에 따라 다르다
    await until(() => z.texts.length >= 1);
    out.wakeText = norm(z.texts[0]);
  } finally { await stop(); }
  return out;
}

const GOLDEN = {
  "childText": "[Atrium 보드] 관계: 너는 @lead의 하위 워커다. 아래 일은 @lead가 맡긴 일 uX이다(지금 일 보기: `atrium item`).\n[Atrium 보드] 끝나면 `atrium done ok \"<보고>\"`(못 했으면 `atrium done failed \"<까닭>\"`)로 닫고 쉰다. 일이 보고하라는 것은 done 글에 넣고 다른 길로 따로 보내지 않는다. 조사·감사·제안·측정·인계 결과 파일은 커밋하지 않고 `--record <파일>`로 붙인다.\n[Atrium 보드] 사람이 직접 다르게 시키면 그것을 따른다.\n\n첫 일: 파일 하나를 고친다",
  "item": "{\"id\":\"uX\",\"from\":\"lead\",\"origin\":\"child\",\"spec\":\"첫 일: 파일 하나를 고친다\",\"createdAt\":0,\"startedAt\":0,\"tries\":1,\"stopReason\":null}",
  "doneOk": "{\"unit\":\"uX\",\"result\":\"ok\",\"parent\":\"lead\",\"parentOpen\":true,\"claimedBy\":\"queue\",\"next\":null,\"queued\":0}",
  "doneOkNotice": "[Atrium 보드] @w1가 일 uX(\"첫 일: 파일 하나를 고친다\")을 닫았다: ok\n고쳤다. 시험 통과",
  "promptText": "[Atrium 보드] 관계: 너는 @lead의 하위 워커다. 아래 일은 @lead가 맡긴 일 uX이다(지금 일 보기: `atrium item`).\n[Atrium 보드] 끝나면 `atrium done ok \"<보고>\"`(못 했으면 `atrium done failed \"<까닭>\"`)로 닫고 쉰다. 일이 보고하라는 것은 done 글에 넣고 다른 길로 따로 보내지 않는다. 조사·감사·제안·측정·인계 결과 파일은 커밋하지 않고 `--record <파일>`로 붙인다.\n[Atrium 보드] 사람이 직접 다르게 시키면 그것을 따른다.\n\n둘째 일: 다른 파일",
  "doneFailNotice": "[Atrium 보드] @w1가 일 uX(\"둘째 일: 다른 파일\")을 닫았다: failed\n못 했다: 파일이 없다",
  "codexText": "[Atrium 보드] 관계: 너는 @lead의 하위 워커다. 아래 일은 @lead가 맡긴 일 uX이다(지금 일 보기: `atrium item`).\n[Atrium 보드] 끝나면 `atrium done ok \"<보고>\"`(못 했으면 `atrium done failed \"<까닭>\"`)로 닫고 쉰다. 일이 보고하라는 것은 done 글에 넣고 다른 길로 따로 보내지 않는다. 조사·감사·제안·측정·인계 결과 파일은 커밋하지 않고 `--record <파일>`로 붙인다. 여러 줄이나 큰따옴표가 든 보고는 파일에 쓰고 `atrium done ok --file <경로>`로 준다.\n[Atrium 보드] 사람이 직접 다르게 시키면 그것을 따른다.\n\n셋째 일",
  "heldResp": "{\"unit\":{\"id\":\"uX\",\"kind\":\"new\",\"held\":true,\"ahead\":1},\"delivery\":{\"status\":\"queued\",\"reason\":\"unit_wait\"},\"deliveryId\":null}",
  "heldText": "[Atrium 보드] 관계: 너는 @lead의 하위 워커다. 아래 일은 @lead가 맡긴 일 uX이다(지금 일 보기: `atrium item`).\n[Atrium 보드] 끝나면 `atrium done ok \"<보고>\"`(못 했으면 `atrium done failed \"<까닭>\"`)로 닫고 쉰다. 일이 보고하라는 것은 done 글에 넣고 다른 길로 따로 보내지 않는다. 조사·감사·제안·측정·인계 결과 파일은 커밋하지 않고 `--record <파일>`로 붙인다.\n[Atrium 보드] 사람이 직접 다르게 시키면 그것을 따른다.\n\n붙잡아 둘 일",
  "wakeResp": "{\"keys\":[\"deliveryId\",\"status\",\"unit\"],\"woke\":false}",
  "wakeText": "[Atrium 보드] 관계: 너는 @lead의 하위 워커다. 아래 일은 @lead가 맡긴 일 uX이다(지금 일 보기: `atrium item`).\n[Atrium 보드] 끝나면 `atrium done ok \"<보고>\"`(못 했으면 `atrium done failed \"<까닭>\"`)로 닫고 쉰다. 일이 보고하라는 것은 done 글에 넣고 다른 길로 따로 보내지 않는다. 조사·감사·제안·측정·인계 결과 파일은 커밋하지 않고 `--record <파일>`로 붙인다.\n[Atrium 보드] 사람이 직접 다르게 시키면 그것을 따른다.\n\n깨우며 맡긴 일"
};

test('P500 C6 --item 없는 일: 머리·전달 글·done 알림·item·done 응답·붙잡아 둔 일·깨우며 맡긴 일이 고치기 전과 바이트로 같다', async () => {
  const now = await c6Scenario();
  for (const k of Object.keys(GOLDEN)) assert.equal(now[k], GOLDEN[k].split('[Atrium 보드]').join('[Atrium]'), k); // P513: 옛 출력은 그대로 두고 판 알림 머리만 맞춰 견준다(p510 headSame과 같은 꼴)
});

// ---------- 공통: 레인 하나와 항목 ----------
const plan = async (b, s, body) => b.branch.dispatch('plan', s, body);
async function laneSetup(b, lead, name = '개편') {
  const n = await plan(b, lead, { action: 'new', name });
  await plan(b, lead, { action: 'op', plan: name, ops: [{ op: 'ms', code: 'M1', title: '이음' }, { op: 'itemAdd', ms: 'M1', text: '백엔드 이음' }, { op: 'itemAdd', ms: 'M1', text: '창' }, { op: 'ms', code: 'M2', title: '깨우기' }, { op: 'itemAdd', ms: 'M2', text: '서명' }] });
  return n.plan.planId;
}
const view = (b, planId) => b.plans.view(b.store.getPlan(planId), { log: 0 });
const workLog = (b, planId) => b.store.planLog(planId, { limit: 100 }).filter((l) => l.op === 'work').reverse();
const unitsCount = (b) => b.store.db.prepare('SELECT COUNT(*) AS n FROM work_units').get().n;

test('P500 C1(단위) 맡김 → 보고됨: 머리 첫 줄, item, 기록 줄, done 알림 끝 줄, plan show, rev 그대로, plan.changed의 work', async () => {
  const { b, add, stop } = await board();
  const changed = [];
  b.api.broadcast = (ev, d) => { if (ev === 'plan.changed') changed.push(d); };
  try {
    const lead = add('lead');
    const pid = await laneSetup(b, lead);
    const rev0 = b.store.getPlan(pid).rev;
    const r = await b.branch.spawnChild(lead, { name: 'w1', prompt: '이음을 만든다', items: ['m1.1'], wait: false });
    assert.deepEqual(r.firstPrompt.lane, { no: 1, name: '개편', items: ['M1.1'] }, '대소문자를 맞춘 ID');
    const w1 = b.sessions.get(r.sessionId);
    await until(() => w1.texts.length >= 1);
    const first = w1.texts[0].split('\n')[0];
    assert.ok(first.endsWith('(지금 일 보기: `atrium item`). (레인 항목 M1.1)'), first);
    assert.equal(w1.texts[0].split('\n\n')[0].split('\n').length, 3, '판 줄은 세 줄 그대로');
    const it = U(b).item(w1).item;
    assert.deepEqual(it.lane, [{ planId: pid, no: 1, name: '개편', items: [{ id: 'M1.1', text: '백엔드 이음', done: false, gone: false }] }]);
    let v = view(b, pid);
    assert.equal(v.work['M1.1'].state, 'assigned'); assert.equal(v.work['M1.1'].to, 'w1'); assert.equal(v.rev, rev0, 'rev 그대로');
    assert.ok(!v.work['M1.2']);
    assert.deepEqual(workLog(b, pid).map((l) => [l.summary, l.by, l.via, l.manager]), [['M1.1 @w1 맡김(@lead)', 'lead', 'agent', true]]);
    assert.ok(changed.some((c) => c.work && c.work['M1.1'] && c.work['M1.1'].state === 'assigned' && c.changes[0].op === 'work'));
    const ev = b.store.db.prepare("SELECT data FROM events WHERE kind = 'lane_work'").all().map((x) => JSON.parse(x.data));
    assert.deepEqual(ev[0], { planId: pid, item: 'M1.1', unitId: it.id, state: 'assigned' });
    await plan(b, lead, { action: 'show' }); // 관리자가 한 번 본 자리
    await U(b).doneVerb(w1, { result: 'ok', text: '만들었다' });
    await until(() => !!lastTo(b, lead));
    const note = lastTo(b, lead);
    assert.ok(note.endsWith('만들었다\n\n레인 #1 개편 M1.1 보고됨. 확인하면 atrium plan check M1.1'), note);
    v = view(b, pid);
    assert.equal(v.work['M1.1'].state, 'reported'); assert.equal(v.rev, rev0);
    assert.deepEqual(workLog(b, pid).map((l) => l.summary), ['M1.1 @w1 맡김(@lead)', 'M1.1 @w1 보고됨']);
    const sh = await plan(b, lead, { action: 'show' });
    assert.equal(sh.work['M1.1'].state, 'reported');
    assert.ok(showLines(sh).some((l) => /M1\.1 .*백엔드 이음  · @w1 보고됨$/.test(l)), showLines(sh).join('\n'));
    assert.ok(showLines(sh).some((l) => /남이 바꾼 것.*M1\.1 @w1 보고됨\(@w1/.test(l)), '관리자의 남이 바꾼 것에 보인다');
    assert.ok(logLines({ rows: b.store.planLog(pid, { limit: 3 }) }).some((l) => /@w1\(에이전트\) M1\.1 @w1 보고됨/.test(l)));
  } finally { await stop(); }
});

test('P500 C1(단위) 관리자 둘 이상이면 done 알림의 체크 명령에 --plan, 관리자 아닌 세션이 이으면 관리자 아님', async () => {
  const { b, add, stop } = await board();
  try {
    const lead = add('lead'); const other = add('other');
    const pid = await laneSetup(b, lead);
    await laneSetup(b, lead, '둘째');
    const r = await b.branch.spawnChild(lead, { name: 'w1', prompt: '일', items: ['M1.1'], plan: '개편', wait: false });
    const w1 = b.sessions.get(r.sessionId);
    await U(b).doneVerb(w1, { result: 'ok', text: '끝' });
    await until(() => !!lastTo(b, lead));
    assert.ok(lastTo(b, lead).endsWith('레인 #1 개편 M1.1 보고됨. 확인하면 atrium plan check M1.1 --plan 1'));
    const r2 = await b.branch.spawnChild(other, { name: 'w2', prompt: '일', items: ['M1.2'], plan: '1', wait: false });
    const w2 = b.sessions.get(r2.sessionId);
    const l = workLog(b, pid).find((x) => x.ref === 'M1.2');
    assert.equal(l.summary, 'M1.2 @w2 맡김(@other)'); assert.equal(l.manager, false, '관리자 아님(막지 않는다)');
    await U(b).doneVerb(w2, { result: 'failed', text: '못 했다' });
    await until(() => !!lastTo(b, other));
    assert.ok(lastTo(b, other).endsWith('못 했다\n\n레인 #1 개편 M1.2 실패'), lastTo(b, other));
  } finally { await stop(); }
});

test('P500 C3 거절: 없는 항목·고를 수 없는 레인·보관 레인·동료·--steer·--peer·--prompt 없음은 일도 세션도 만들지 않는다', async () => {
  const { b, add, stop } = await board();
  try {
    const lead = add('lead');
    const pid = await laneSetup(b, lead);
    const n0 = unitsCount(b); const s0 = b.spawned.length;
    const e1 = await b.branch.spawnChild(lead, { name: 'w1', prompt: '일', items: ['M9.9'], wait: false }).catch((x) => x);
    assert.equal(e1.code, 'no_item'); assert.match(e1.message, /없는 항목이다: M9\.9\. 있는 항목: M1\.1 백엔드 이음 · M1\.2 창 · M2\.1 서명\. 일은 만들지 않았다/);
    const e2 = await b.branch.spawnChild(lead, { name: 'w1', prompt: '일', items: ['M1.1'], peer: true, wait: false }).catch((x) => x);
    assert.equal(e2.code, 'bad_request'); assert.match(e2.message, /--peer/);
    const e3 = await b.branch.spawnChild(lead, { name: 'w1', items: ['M1.1'], wait: false }).catch((x) => x);
    assert.equal(e3.code, 'bad_request'); assert.match(e3.message, /--prompt/);
    const e3b = await b.branch.spawnChild(lead, { name: 'w1', prompt: '일', items: [], wait: false }).catch((x) => x);
    assert.equal(e3b.code, 'bad_request');
    assert.equal(b.spawned.length, s0, '세션을 띄우지 않았다'); assert.equal(unitsCount(b), n0);
    await laneSetup(b, lead, '둘째');
    const e4 = await b.branch.spawnChild(lead, { name: 'w1', prompt: '일', items: ['M1.1'], wait: false }).catch((x) => x);
    assert.equal(e4.code, 'pick_plan', '관리하는 레인이 둘');
    await plan(b, lead, { action: 'status', plan: '둘째', status: 'archived' });
    const e5 = await b.branch.spawnChild(lead, { name: 'w1', prompt: '일', items: ['M1.1'], plan: '둘째', wait: false }).catch((x) => x);
    assert.equal(e5.code, 'lane_archived');
    await plan(b, lead, { action: 'status', plan: '개편', status: 'paused' });
    assert.equal(b.spawned.length, s0); assert.equal(unitsCount(b), n0);
    // 동료·독립에게, --steer
    const r = await b.branch.spawnChild(lead, { name: 'w1', prompt: '일', wait: false });
    const peer = add('peer');
    const n1 = unitsCount(b);
    const e6 = await b.branch.verbs.prompt(lead, { name: 'peer', text: '일', items: ['M1.1'] }).catch((x) => x);
    assert.equal(e6.code, 'not_unit');
    const e7 = await b.branch.verbs.prompt(lead, { name: 'w1', text: '정정', items: ['M1.1'], steer: true }).catch((x) => x);
    assert.equal(e7.code, 'bad_request'); assert.match(e7.message, /--steer/);
    const e8 = await b.branch.verbs.prompt(lead, { name: 'w1', text: '일', items: ['M7.1'] }).catch((x) => x);
    assert.equal(e8.code, 'no_item');
    assert.equal(unitsCount(b), n1, '일을 만들지 않았다');
    assert.equal(peer.texts.length, 0);
    assert.equal(b.store.unitLanes(U(b).item(b.sessions.get(r.sessionId)).item.id).length, 0, '열린 일에도 잇지 않았다');
    // 멈춘 레인(paused)은 된다
    const ok = await b.branch.verbs.prompt(lead, { name: 'w1', text: '더', items: ['M1.2'], plan: '개편' });
    assert.equal(ok.unit.kind, 'followup'); assert.deepEqual(ok.unit.lane.items, ['M1.2']);
    assert.equal(view(b, pid).work['M1.2'].state, 'assigned');
  } finally { await stop(); }
});

test('P500 C4 항목 여럿·일 여럿·다시 엶, 이어지는 지시로 항목 더하기', async () => {
  const { b, add, stop } = await board();
  try {
    const lead = add('lead');
    const pid = await laneSetup(b, lead);
    const r = await b.branch.spawnChild(lead, { name: 'w1', prompt: '둘', items: ['M1.1,M1.2'], wait: false });
    const w1 = b.sessions.get(r.sessionId);
    await until(() => w1.texts.length >= 1);
    assert.ok(w1.texts[0].split('\n')[0].endsWith('(레인 항목 M1.1, M1.2)'));
    let v = view(b, pid);
    assert.equal(v.work['M1.1'].unitId, v.work['M1.2'].unitId, '한 일에 항목 둘');
    await U(b).doneVerb(w1, { result: 'ok', text: '둘 끝' });
    await until(() => !!lastTo(b, lead));
    assert.ok(lastTo(b, lead).endsWith('레인 #1 개편 M1.1, M1.2 보고됨. 확인하면 atrium plan check M1.1 M1.2'));
    await plan(b, lead, { action: 'op', ops: [{ op: 'check', ids: ['M1.1'] }] });
    const r2 = await b.branch.spawnChild(lead, { name: 'w2', prompt: '다시', items: ['M1.1'], wait: false });
    v = view(b, pid);
    assert.equal(v.work['M1.1'].units.length, 2, '한 항목에 일 둘'); assert.equal(v.work['M1.1'].state, 'assigned', '가장 나중 일'); assert.equal(v.work['M1.1'].to, 'w2');
    assert.equal(v.work['M1.1'].reopened, 1); assert.equal(v.reopened, 1); assert.equal(v.work['M1.2'].state, 'reported');
    const sh = await plan(b, lead, { action: 'show' });
    assert.ok(showLines(sh).some((l) => /M1\.1 .*@w2 맡김\(일 2개\) · 다시 엶 1/.test(l)));
    assert.ok(showLines(sh).includes('다시 연 항목: 1번(체크된 항목에 새 일을 맡김)'));
    // 이어지는 지시로 항목을 더한다(새 일이 아니다)
    const w2 = b.sessions.get(r2.sessionId);
    const f = await b.branch.verbs.prompt(lead, { name: 'w2', text: '이것도', items: ['M2.1'] });
    assert.equal(f.unit.kind, 'followup');
    assert.equal(view(b, pid).work['M2.1'].unitId, U(b).item(w2).item.id);
    assert.deepEqual(itemIds(['M1.1, M1.2', 'M1.1', ' M2.1 ']), ['M1.1', 'M1.2', 'M2.1']);
  } finally { await stop(); }
});

test('P500 C5 done failed는 실패, 세션이 닫히면 끊김(줄 선 일도), 끝난 일의 상태는 그대로', async () => {
  const { b, add, stop } = await board();
  try {
    const lead = add('lead');
    const pid = await laneSetup(b, lead);
    const r = await b.branch.spawnChild(lead, { name: 'w1', prompt: '하나', items: ['M1.1'], wait: false });
    const w1 = b.sessions.get(r.sessionId);
    await U(b).doneVerb(w1, { result: 'failed', text: '안 된다' });
    assert.equal(view(b, pid).work['M1.1'].state, 'failed');
    const r2 = await b.branch.spawnChild(lead, { name: 'w2', prompt: '둘', items: ['M1.2'], wait: false });
    const w2 = b.sessions.get(r2.sessionId);
    b.closeSession(w2, 'test');
    await until(() => view(b, pid).work['M1.2'].state === 'cancelled');
    assert.deepEqual(workLog(b, pid).map((l) => l.summary), ['M1.1 @w1 맡김(@lead)', 'M1.1 @w1 실패', 'M1.2 @w2 맡김(@lead)', 'M1.2 @w2 끊김']);
    assert.equal(unitLaneState({ status: 'open' }), 'assigned');
    // 줄 선 일(다른 위 세션의 열린 시도 뒤에 붙잡아 둔 일)도 세션이 닫히면 끊김
    const H = add('head'); const w3 = add('w3');
    b.branch.setRelation(H, w3, 'sub', { quiet: true });
    await b.branch.verbs.prompt(H, { name: 'w3', text: '먼저 일' });
    b.branch.setRelation(H, w3, 'none', { quiet: true });
    b.branch.setRelation(lead, w3, 'sub', { quiet: true });
    const q = await b.branch.verbs.prompt(lead, { name: 'w3', text: '줄 설 일', items: ['M2.1'] });
    assert.equal(q.unit.held, true);
    assert.equal(view(b, pid).work['M2.1'].state, 'assigned');
    b.closeSession(w3, 'test');
    await until(() => view(b, pid).work['M2.1'].state === 'cancelled');
    assert.equal(b.store.triesOfUnit(q.unit.id).length, 0, '한 번도 넣지 않은 줄 선 일');
    b.closeSession(w1, 'test');
    await tick(50);
    assert.equal(view(b, pid).work['M1.1'].state, 'failed', '닫힌 일은 끊김이 되지 않는다');
  } finally { await stop(); }
});

// 합치기 일을 merger 세션에 맡긴 꼴(판의 merger.take가 만드는 것): 원래 일 u는 done, 합치기 일 mu는 열림
function mergeJob(b, add, lead, u) {
  const m = add('merger-1');
  const mu = { id: 'u' + crypto.randomBytes(3).toString('hex'), from: lead.sessionId, to: m.sessionId, origin: 'merge', spec: '합치기: @w1 (worktree-w1 → dev)', status: 'open', createdAt: Date.now(), source: u.id, meta: { ws: null, target: 'dev', branch: 'worktree-w1', tip: 'abc1234', child: 'w1', childId: null, parentId: lead.sessionId } };
  b.store.insertUnit(mu);
  b.store.insertTry({ id: 't' + crypto.randomBytes(4).toString('hex'), unitId: mu.id, sessionId: m.sessionId, header: true, deliveryId: null, startedAt: Date.now() });
  return { m, mu };
}
for (const [name, said, check, want] of [
  ['확인된 ok → 합침', 'ok', { hash: 'def5678', contains: true }, 'merged'],
  ['확인 안 된 ok(커밋 없음) → 실패', 'ok', { hash: 'def5678', contains: false }, 'failed'],
  ['확인 못 한 ok → 실패', 'ok', null, 'failed'],
  ['merger failed → 실패', 'failed', null, 'failed'],
]) {
  test('P500 C2 병합 중 → ' + name, async () => {
    const { b, add, stop } = await board();
    try {
      const lead = add('lead');
      const pid = await laneSetup(b, lead);
      const r = await b.branch.spawnChild(lead, { name: 'w1', prompt: '브랜치 일', items: ['M1.1'], wait: false });
      const w1 = b.sessions.get(r.sessionId);
      const uid = U(b).item(w1).item.id;
      // 워크트리 하위의 done ok: 판이 merger에게 맡긴다(take를 대신해 합치기 일을 만든다) → 보고됨 없이 곧바로 병합 중
      let job = null;
      b.merger.planFor = async () => ({ route: true, unitId: uid });
      b.merger.take = (plan, child, unit) => { job = mergeJob(b, add, lead, unit); return { unit: job.mu.id, merger: 'merger-1' }; };
      const d = await U(b).doneVerb(w1, { result: 'ok', text: '커밋 abc1234' });
      assert.equal(d.claimedBy, 'merger');
      assert.equal(view(b, pid).work['M1.1'].state, 'merging');
      assert.deepEqual(workLog(b, pid).map((l) => l.summary), ['M1.1 @w1 맡김(@lead)', 'M1.1 @w1 병합 중'], '보고됨 단계 없이');
      assert.equal(lastTo(b, lead), null, '부모에게 가지 않는다(merger로)');
      // merger가 닫는다
      U(b).done(job.m, { result: said, text: said === 'ok' ? '합쳤다' : '충돌' }, { mergeCheck: said === 'ok' && check ? { unitId: job.mu.id, ...check } : null });
      const v = view(b, pid);
      assert.equal(v.work['M1.1'].state, want);
      assert.equal(workLog(b, pid).slice(-1)[0].summary, 'M1.1 @w1 ' + (want === 'merged' ? '병합됨' : '실패'));
      if (want !== 'merged') assert.ok(!workLog(b, pid).some((l) => /병합됨/.test(l.summary)), '합치지 않고 ok면 병합됨이 붙지 않는다'); // P501: merged 말은 창 사전과 같은 "병합됨"
    } finally { await stop(); }
  });
}

test('P500 C2 merger를 띄우지 못해 부모에게 그대로 보냄(합치기 일 취소) → 보고됨, 알림 끝에 레인 줄', async () => {
  const { b, add, stop } = await board();
  try {
    const lead = add('lead');
    const pid = await laneSetup(b, lead);
    const r = await b.branch.spawnChild(lead, { name: 'w1', prompt: '브랜치 일', items: ['M1.1'], wait: false });
    const w1 = b.sessions.get(r.sessionId);
    const uid = U(b).item(w1).item.id;
    let job = null;
    b.merger.planFor = async () => ({ route: true, unitId: uid });
    b.merger.take = (plan, child, unit) => { job = mergeJob(b, add, lead, unit); return { unit: job.mu.id, merger: 'merger-1' }; };
    await U(b).doneVerb(w1, { result: 'ok', text: '커밋' });
    b.merger.fallback(b.store.getUnit(job.mu.id), '시험');
    assert.equal(view(b, pid).work['M1.1'].state, 'reported');
    await until(() => !!lastTo(b, lead));
    assert.ok(lastTo(b, lead).endsWith('레인 #1 개편 M1.1 보고됨. 확인하면 atrium plan check M1.1'), lastTo(b, lead));
  } finally { await stop(); }
});

test('P500 지시 3: ms --code·item --move는 이음을 새 ID로, itemRm·msRm·import --replace는 고아(보기는 건너뛰고 기록 줄 없음, 일은 그대로)', async () => {
  const { b, add, stop } = await board();
  try {
    const lead = add('lead');
    const pid = await laneSetup(b, lead);
    const a = await b.branch.spawnChild(lead, { name: 'w1', prompt: '1', items: ['M1.1'], wait: false });
    const c = await b.branch.spawnChild(lead, { name: 'w2', prompt: '2', items: ['M1.2'], wait: false });
    await plan(b, lead, { action: 'op', ops: [{ op: 'ms', code: 'M1', newCode: 'A1' }] });
    let v = view(b, pid);
    assert.equal(v.work['A1.1'].to, 'w1'); assert.equal(v.work['A1.2'].to, 'w2'); assert.ok(!v.work['M1.1']);
    await plan(b, lead, { action: 'op', ops: [{ op: 'itemEdit', id: 'A1.2', move: 'M2' }] });
    v = view(b, pid);
    assert.equal(v.work['M2.2'].to, 'w2', '옮긴 항목의 새 ID');
    const w1 = b.sessions.get(a.sessionId); const w2 = b.sessions.get(c.sessionId);
    // 고아: 항목 지움
    await plan(b, lead, { action: 'op', ops: [{ op: 'itemRm', id: 'A1.1' }] });
    const before = workLog(b, pid).length;
    await U(b).doneVerb(w1, { result: 'ok', text: '끝' });
    assert.ok(!view(b, pid).work['A1.1']); assert.equal(workLog(b, pid).length, before, '없는 항목에 기록 줄을 쓰지 않는다');
    assert.equal(b.store.getUnit(U(b).items(lead).items.find((x) => x.to === 'w1').id).status, 'done', '일은 그대로');
    await until(() => (lastTo(b, lead) || '').includes('끝'));
    assert.ok(lastTo(b, lead).endsWith('끝'), '없는 항목은 done 알림에 줄이 없다');
    // 고아: 마일스톤 지움
    await plan(b, lead, { action: 'op', ops: [{ op: 'msRm', code: 'M2' }] });
    await U(b).doneVerb(w2, { result: 'ok', text: '끝2' });
    assert.deepEqual(view(b, pid).work, {}); assert.equal(workLog(b, pid).length, before);
    // 고아: 가져오기 --replace
    await plan(b, lead, { action: 'op', ops: [{ op: 'itemAdd', ms: 'A1', text: '셋' }] });
    const r3 = await b.branch.spawnChild(lead, { name: 'w3', prompt: '3', items: ['A1.3'], wait: false });
    const doc = applyPlanOps(emptyPlan(), [{ op: 'ms', code: 'Z1', title: '새' }, { op: 'itemAdd', ms: 'Z1', text: 'z' }]).doc;
    await b.plans.handlers()['plan.import']({ planId: pid, doc: JSON.stringify(doc), replace: true }, null); // P503: 맡긴 일이 있는 레인은 에이전트가 덮어쓰지 못해 사람이 창에서 가져온다
    const n = workLog(b, pid).length;
    await U(b).doneVerb(b.sessions.get(r3.sessionId), { result: 'ok', text: '끝3' });
    assert.deepEqual(view(b, pid).work, {}); assert.equal(workLog(b, pid).length, n);
  } finally { await stop(); }
});

test('P500 지시 7: 레인은 부른 세션의 워크스페이스에서, 하위는 다른 워크스페이스여도 된다', async () => {
  const { b, add, stop } = await board();
  try {
    const lead = add('lead');
    const pid = await laneSetup(b, lead);
    const far = add('far', { workspaceKey: 'other-ws' });
    b.branch.setRelation(lead, far, 'sub', { quiet: true });
    const r = await b.branch.verbs.prompt(lead, { name: 'far', text: '다른 리포 일', items: ['M1.1'] });
    assert.equal(r.unit.kind, 'new');
    await until(() => far.texts.length >= 1);
    assert.ok(far.texts[0].split('\n')[0].endsWith('(레인 항목 M1.1)'));
    await U(b).doneVerb(far, { result: 'ok', text: '끝' });
    assert.equal(view(b, pid).work['M1.1'].state, 'reported');
    // 하위가 레인을 고를 수 없는 워크스페이스여도 done 줄은 부모 기준
    await until(() => !!lastTo(b, lead));
    assert.ok(lastTo(b, lead).endsWith('레인 #1 개편 M1.1 보고됨. 확인하면 atrium plan check M1.1'));
    const lone = add('lone', { workspaceKey: null });
    b.branch.setRelation(lone, far, 'sub', { quiet: true });
    assert.equal((await b.branch.verbs.prompt(lone, { name: 'far', text: 'x', items: ['M1.1'] }).catch((x) => x)).code, 'no_workspace');
  } finally { await stop(); }
});

test('P500 C7 붙잡아 둔 일에 이음이 있어도 시도는 한 번(P369), 줄 선 일은 맡김', async () => {
  const { b, add, stop } = await board();
  try {
    const H = add('head'); const L = add('lead');
    const pid = await laneSetup(b, L);
    const w = add('w', { workMs: 60 });
    b.branch.setRelation(H, w, 'sub', { quiet: true });
    await b.branch.verbs.prompt(H, { name: 'w', text: '먼저 일' });
    b.branch.setRelation(H, w, 'none', { quiet: true });
    b.branch.setRelation(L, w, 'sub', { quiet: true });
    const r = await b.branch.verbs.prompt(L, { name: 'w', text: '레인 일', items: ['M1.1'] });
    assert.equal(r.unit.held, true); assert.deepEqual(r.unit.lane.items, ['M1.1']);
    assert.equal(view(b, pid).work['M1.1'].state, 'assigned', '줄 선 일도 맡김');
    await until(() => w.texts.length >= 1);
    await U(b).doneVerb(w, { result: 'ok', text: '먼저 끝' });
    await until(() => w.texts.length >= 2);
    await tick(300);
    const tries = b.store.triesOfUnit(r.unit.id);
    assert.equal(tries.length, 1, '시도 한 번');
    assert.equal(w.texts.filter((t) => t.includes('레인 일')).length, 1, '한 번만 들어간다');
    assert.ok(w.texts[1].split('\n')[0].endsWith('(레인 항목 M1.1)'));
  } finally { await stop(); }
});

test('P500 C7 레인 갈고리는 pump·세션 방송·대기열을 부르지 않고, 사람 알림(P306)은 사람의 바뀜에만', async () => {
  const { b, add, stop } = await board();
  try {
    const lead = add('lead');
    const pid = await laneSetup(b, lead);
    const r = await b.branch.spawnChild(lead, { name: 'w1', prompt: '일', items: ['M1.1'], wait: false });
    const w1 = b.sessions.get(r.sessionId);
    await until(() => w1.texts.length >= 1);
    await tick(200);
    const calls = { pump: 0, bs: 0, enq: 0, human: 0 };
    const pump = U(b).pump.bind(U(b)); U(b).pump = (...a) => { calls.pump++; return pump(...a); };
    const bs = b.broadcastSession; b.broadcastSession = (...a) => { calls.bs++; return bs(...a); };
    const enq = b.queue.enqueue.bind(b.queue); b.queue.enqueue = (...a) => { calls.enq++; return enq(...a); };
    const oh = b.planNotes.onHuman.bind(b.planNotes); b.planNotes.onHuman = (...a) => { calls.human++; return oh(...a); };
    const uid = U(b).item(w1).item.id;
    b.store.updateUnit(uid, { status: 'done', closedAt: Date.now() });
    assert.equal(U(b).lanes.touch(uid), 1, '한 줄');
    assert.equal(U(b).lanes.touch(uid), 0, '상태가 그대로면 다시 쓰지 않는다');
    assert.deepEqual(calls, { pump: 0, bs: 0, enq: 0, human: 0 });
    // 사람이 체크하면 알림 길은 그대로 불린다
    await b.branch.handlers['plan.op']({ planId: pid, op: { op: 'check', ids: ['M1.1'] } }, {});
    assert.equal(calls.human, 1);
    // 갈고리가 깨져도 done은 닫힌다
    b.store.addPlanWorkLog = () => { throw new Error('boom'); };
    b.store.updateUnit(uid, { status: 'open', closedAt: null });
    const d = await U(b).doneVerb(w1, { result: 'ok', text: '끝' });
    assert.equal(d.result, 'ok');
  } finally { await stop(); }
});

test('P500 CLI: --item 되풀이·쉼표가 요청 몸으로, 응답에 레인 줄', async () => {
  const { b, add, stop } = await board();
  const srv = await serve(b);
  try {
    const lead = add('lead');
    await laneSetup(b, lead);
    const r = await runCli(['child', 'w1', '--item', 'M1.1,M1.2', '--item', 'M2.1', '--prompt', '일', '--no-wait'], envOf(b, lead));
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /레인 #1 개편의 항목 M1\.1, M1\.2, M2\.1에 이었다/);
    const w1 = [...b.sessions.values()].find((s) => s.name === 'w1');
    const it = await runCli(['item'], envOf(b, w1));
    assert.match(it.stdout, /레인 #1 개편의 항목: M1\.1 "백엔드 이음" · M1\.2 "창" · M2\.1 "서명"/);
    const bad = await runCli(['prompt', 'w1', '더', '--item', 'X1.1'], envOf(b, lead));
    assert.equal(bad.code, 1); assert.match(bad.stderr, /no_item/);
    const sh = await runCli(['plan', '--all'], envOf(b, lead));
    assert.match(sh.stdout, /M1\.1 .*· @w1 맡김/);
    const js = JSON.parse((await runCli(['plan', '--json'], envOf(b, lead))).stdout);
    assert.equal(js.work['M1.1'].state, 'assigned');
  } finally { srv.close(); await stop(); }
});

test('P500 지시 MUST1 레인 보기는 이음 수와 상관없이 같은 수의 질의, 합치기 일 찾기는 source_unit 색인', async () => {
  const { b, add, stop } = await board();
  try {
    const lead = add('lead');
    const pid = await laneSetup(b, lead);
    const st = b.store; const big = 'x'.repeat(2048);
    const mk = (i, item, status) => {
      const u = { id: 'ua' + i, from: lead.sessionId, to: 'sess-' + (i % 3), origin: 'child', spec: big, status, createdAt: 1000 + i, closedAt: status === 'open' ? null : 2000 + i };
      st.insertUnit(u); st.addUnitLane({ unitId: u.id, planId: pid, item, at: 1000 + i });
      if (status === 'done' && i % 2) st.insertUnit({ id: 'um' + i, from: lead.sessionId, to: 'm', origin: 'merge', spec: 's', status: i % 4 === 1 ? 'done' : 'open', createdAt: 3000 + i, source: u.id, meta: i % 4 === 1 ? { merged: { contains: true } } : {} });
    };
    for (let i = 0; i < 2000; i++) st.insertUnit({ id: 'uo' + i, from: 'x', to: 'y', origin: 'child', spec: big, status: 'done', createdAt: i }); // 이음 없는 일
    const count = () => { let n = 0; const orig = st.st; st.st = function (sql) { n++; return orig.call(this, sql); }; try { b.plans.view(st.getPlan(pid), { log: 0 }); } finally { delete st.st; } return n; };
    for (let i = 0; i < 3; i++) mk(i, 'M1.1', 'done');
    const few = count();
    for (let i = 3; i < 300; i++) mk(i, ['M1.1', 'M1.2', 'M2.1'][i % 3], i % 5 ? 'done' : 'open');
    const many = count();
    assert.equal(many, few, '이음 300개도 3개와 같은 수의 질의(' + few + ')');
    const t0 = Date.now(); const v = b.plans.view(st.getPlan(pid), { log: 0 }); const ms = Date.now() - t0;
    assert.equal(v.work['M1.1'].units.length, 102); assert.ok(ms < 1000, ms + 'ms');
    assert.equal(v.work['M1.1'].units.find((x) => x.unitId === 'ua3').state, 'merging', '열린 합치기 일');
    assert.equal(v.work['M1.1'].units.find((x) => x.unitId === 'ua9').state, 'merged', '확인된 합치기 일');
    assert.equal(v.work['M1.1'].units.find((x) => x.unitId === 'ua6').state, 'reported', '합치기 일 없음');
    const qp = st.db.prepare("EXPLAIN QUERY PLAN SELECT * FROM work_units WHERE source_unit = ? AND origin = 'merge' ORDER BY created_at DESC LIMIT 1").all('ua1').map((r) => r.detail).join(' | ');
    assert.match(qp, /work_units_source/);
    assert.equal(b.plans.brief(st.getPlan(pid)).work, undefined, '목록(brief)에는 붙이지 않는다');
  } finally { await stop(); }
});

test('P500 지시 MUST1 옛 DB(source_unit 열이 없던 표)에도 열을 더한 뒤 색인이 생기고, 다시 열어도 된다', () => {
  const dir = tmp(); const f = path.join(dir, 'old.db');
  { const s = new Store(f); s.db.exec('DROP INDEX IF EXISTS work_units_source'); s.db.exec('ALTER TABLE work_units DROP COLUMN source_unit'); s.close(); }
  const s2 = new Store(f);
  try { assert.ok(s2.db.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'work_units_source'").get()); } finally { s2.close(); }
  const s3 = new Store(f); s3.close();
});

test('P500 지시 MUST2 레인 칸이 던져도 머리·done 알림·item은 그대로(레인 줄 없이), 이음 쓰기가 실패하면 일도 없다', async () => {
  const { b, add, stop } = await board();
  try {
    const lead = add('lead');
    const pid = await laneSetup(b, lead);
    const L = U(b).lanes;
    const boom = () => { throw new Error('lane boom'); };
    L.headerTail = boom; L.doneLines = boom; L.itemView = boom; L.touch = boom;
    const r = await b.branch.spawnChild(lead, { name: 'w1', prompt: '일', items: ['M1.1'], wait: false });
    const w1 = b.sessions.get(r.sessionId);
    await until(() => w1.texts.length >= 1);
    assert.ok(w1.texts[0].split('\n')[0].endsWith('(지금 일 보기: `atrium item`).'), '꼬리 없이 머리');
    assert.equal(U(b).item(w1).item.lane, undefined);
    const d = await U(b).doneVerb(w1, { result: 'ok', text: '끝' });
    assert.equal(d.claimedBy, 'queue');
    await until(() => !!lastTo(b, lead));
    assert.ok(lastTo(b, lead).endsWith('을 닫았다: ok\n끝'), '레인 줄 없이 알림은 간다');
    assert.equal(b.store.unitLanes(d.unit).length, 1, '이음은 남았다');
    b.store.addUnitLane = boom;
    const n0 = unitsCount(b); const t0 = w1.texts.length;
    const e = await b.branch.verbs.prompt(lead, { name: 'w1', text: '새 일', items: ['M1.2'] }).catch((x) => x);
    assert.match(String(e && e.message), /lane boom/);
    assert.equal(unitsCount(b), n0, '일이 없다'); await tick(100); assert.equal(w1.texts.length, t0, '아무것도 넣지 않았다');
    assert.ok(!view(b, pid).work['M1.2']);
  } finally { await stop(); }
});

test('P500 지시 SHOULD3 맡김 줄은 판의 이름(shownName)으로: 이름을 붙인 관리자의 "남이 바꾼 것"에 자기 줄이 없다', async () => {
  const { b, add, stop } = await board();
  try {
    const lead = add('lead', { label: '리드' });
    const pid = await laneSetup(b, lead);
    await plan(b, lead, { action: 'show' });
    await b.branch.spawnChild(lead, { name: 'w1', prompt: '일', items: ['M1.1'], wait: false });
    const l = workLog(b, pid)[0];
    assert.equal(l.summary, 'M1.1 @w1 맡김(@리드)'); assert.equal(l.by, '리드');
    const sh = await plan(b, lead, { action: 'show' });
    assert.ok(!sh.otherChanges.some((x) => x.op === 'work' && /맡김/.test(x.summary)), '자기 맡김 줄은 남이 바꾼 것이 아니다');
  } finally { await stop(); }
});

test('P500 지시 SHOULD4 이음 옮기기는 레인 저장과 같은 트랜잭션: 저장이 실패하면 이음도 문서도 그대로', async () => {
  const { b, add, stop } = await board();
  try {
    const lead = add('lead');
    const pid = await laneSetup(b, lead);
    await b.branch.spawnChild(lead, { name: 'w1', prompt: '일', items: ['M1.1'], wait: false });
    const orig = b.store.renameUnitLanes;
    b.store.renameUnitLanes = function (...a) { orig.apply(this, a); throw new Error('save boom'); };
    const e = await plan(b, lead, { action: 'op', ops: [{ op: 'ms', code: 'M1', newCode: 'A1' }] }).catch((x) => x);
    assert.match(String(e && e.message), /save boom/);
    assert.deepEqual(b.store.planUnitLanes(pid).map((l) => l.item), ['M1.1'], '이음이 옮겨지지 않았다');
    assert.ok(b.store.getPlan(pid).doc.milestones.some((m) => m.code === 'M1'), '레인 문서도 그대로');
    delete b.store.renameUnitLanes;
    await plan(b, lead, { action: 'op', ops: [{ op: 'ms', code: 'M1', newCode: 'A1' }] });
    assert.deepEqual(b.store.planUnitLanes(pid).map((l) => l.item), ['A1.1']);
  } finally { await stop(); }
});

test('P500 지시 SHOULD5 합치기 일이 done이어도 meta.merged(contains true)가 없으면 합침이 아니다', async () => {
  assert.equal(unitLaneState({ status: 'done' }, { status: 'done', meta: {} }), 'reported');
  assert.equal(unitLaneState({ status: 'done' }, { status: 'done', meta: { merged: { contains: false } } }), 'reported');
  assert.equal(unitLaneState({ status: 'done' }, { status: 'done', meta: null }), 'reported');
  assert.equal(unitLaneState({ status: 'done' }, { status: 'done', meta: { merged: { contains: true } } }), 'merged');
  const { b, add, stop } = await board();
  try {
    const lead = add('lead');
    const pid = await laneSetup(b, lead);
    const r = await b.branch.spawnChild(lead, { name: 'w1', prompt: '일', items: ['M1.1'], wait: false });
    const uid = U(b).item(b.sessions.get(r.sessionId)).item.id;
    b.store.updateUnit(uid, { status: 'done', closedAt: Date.now() });
    b.store.insertUnit({ id: 'umx', from: lead.sessionId, to: 'm', origin: 'merge', spec: 's', status: 'done', createdAt: Date.now(), source: uid, meta: { target: 'dev' } });
    U(b).lanes.touch(uid);
    assert.equal(view(b, pid).work['M1.1'].state, 'reported');
    assert.ok(!workLog(b, pid).some((l) => /병합됨/.test(l.summary)));
  } finally { await stop(); }
});
