// k16 단위 시험: 워커 착지(land.mjs, land-git.mjs, work-units doneVerb). 가짜 판(p510 시험의 틀)과 진짜 git 저장소(dev가 주 체크아웃, 워커 워크트리).
// - done ok는 착지 전이면 거절, atrium land 뒤면 닫고 보관하고 워크트리·브랜치를 지운다(부모에게 착지함 줄, 레인 병합됨)
// - 두 워커가 차례로 착지: 둘째는 대상이 앞서 가 거절, 다시 합쳐 착지
// - --review 일: done ok가 착지 대기로 부모에게, 부모가 atrium land <워커>
// - 2026-12-10 병합 봇을 걷음: merge.json land merger·병합 봇 칸은 무시하고(판 로그 한 줄) 착지로, 옛 판 호환
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { fileURLToPath } from 'node:url';
import { until } from './wait.mjs';
import { landGit } from '../src/land-git.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const NEW_SRC = new URL('../src/', import.meta.url);
const tmp = (p = 'mtask-k16-') => fs.mkdtempSync(path.join(os.tmpdir(), p));
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const G = (dir, ...a) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...a], { encoding: 'utf8', windowsHide: true }).trim();
const m = (f) => import(new URL(f, NEW_SRC).href);
const [st, sta, gi, dq, br, MG] = await Promise.all([m('store.mjs'), m('state.mjs'), m('git.mjs'), m('delivery.mjs'), m('branch.mjs'), m('land-plan.mjs')]);
const M = { Store: st.Store, newRuntime: sta.newRuntime, applyHook: sta.applyHook, applyTermStatus: sta.applyTermStatus, deriveState: sta.deriveState, workspaceOf: gi.workspaceOf, DeliveryQueue: dq.DeliveryQueue, Branch: br.Branch };

function repo({ merge = null } = {}) {
  const dir = tmp();
  G(dir, 'init', '-q', '-b', 'dev');
  fs.writeFileSync(path.join(dir, 'a.txt'), 'a\n');
  G(dir, 'add', '.'); G(dir, 'commit', '-q', '-m', 'init');
  fs.mkdirSync(path.join(dir, '.atrium'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.atrium', 'docs.json'), '{ "off": true }\n');
  fs.appendFileSync(path.join(dir, '.git', 'info', 'exclude'), '\n/.atrium/\n/.claude/\n');
  if (merge) fs.writeFileSync(path.join(dir, '.atrium', 'merge.json'), JSON.stringify(merge));
  return dir;
}
function worktree(dir, name) {
  const wt = path.join(dir, '.claude', 'worktrees', name);
  G(dir, 'worktree', 'add', '-q', '-b', 'worktree-' + name, wt, 'dev');
  fs.writeFileSync(path.join(wt, name + '.txt'), name + '\n'); G(wt, 'add', '.'); G(wt, 'commit', '-q', '-m', 'work ' + name);
  return wt;
}
const slashP = (p) => path.resolve(p).split(path.sep).join('/');

// ---------- 가짜 판 ----------
// bot(cu, s, text) → { result, text, to?, records? } | null(닫지 않음): 검증 봇이 확인 일을 받으면 하는 일. merge: 병합 봇이 합칠 때 진짜 git merge
async function board({ m = M, dir = repo(), settings = { language: 'ko' }, // P421: 옛 한국어 글(7f5e33e4 바이트 비교 포함)은 한국어 판
   spawnFail = null, kinds = null, realOrder = false, store: store0 = null } = {}) {
  const store = store0 || new m.Store(path.join(tmp('mtask-k16db-'), 'board.db'));
  const ws = await m.workspaceOf(dir);
  try { store.insertWorkspace({ ...ws, createdAt: 1 }); } catch {}
  const cfg = { profile: 'dev', terminalSession: 'atrium-dev-k16test', port: 0, dataDir: dir, sessionsDir: path.join(dir, 'sessions'), inputQuietMs: 3000, submitConfirmMs: 3000, deliveryMaxWaitMs: 60000, submitRetries: 0 };
  const events = []; const logs = [];
  const adapter = Object.assign(new EventEmitter(), { backend: 'hc', connected: true, readScreen: async () => '', agentKinds: async () => kinds || [{ kind: 'claude' }, { kind: 'codex' }] });
  const b = {
    features: { settings: { get: () => ({ language: 'ko' }) } }, // P513: 옛 한국어 단언은 ko 판으로(en 단언은 p513 시험)
    cfg, apiToken: 'board-api-token', store, sessions: new Map(), bus: new EventEmitter(), killing: new Set(), spawned: [], killed: [], slept: [], events,
    api: { broadcast: (e, v) => events.push([e, v]) }, log: (...a) => logs.push(a.join(' ')), requireTerminal: () => {}, adapter,
    hooked: (s) => s.rt.hooked !== false,
    summary: (s) => { const d = m.deriveState(s.rt); return { state: s.rt.sleep ? 'sleeping' : s.rt.exit ? 'exited' : d.state, ask: d.ask || null, error: d.error || null, ...(s.rt.exit ? { exit: s.rt.exit } : {}) }; },
    ensureLink(from, to, patch = {}) {
      let l = store.linkByPair(from, to);
      if (!l) { l = { linkId: 'l' + crypto.randomBytes(4).toString('hex'), from, to, role: patch.role ?? null, spawned: !!patch.spawned, observed: !!patch.observed, createdAt: Date.now() }; store.insertLink(l); }
      return store.getLink(l.linkId);
    },
    linkEvent(l, kind, text = null, data = null) { return store.addLinkEvent(l.linkId, kind, text, data); },
    broadcastSession(s) { if (b.sessions.has(s.sessionId)) b.bus.emit('session', s, b.summary(s)); },
    async resolveWorkspace(ref) { return { key: ref || ws.key }; },
    async spawn(p) {
      if (spawnFail && spawnFail(p)) throw Object.assign(new Error('띄우지 못함'), { code: 'terminal_down' });
      const s = add(p.name, { cwd: p.cwd, kind: p.kind || 'claude', model: p.model || null, effort: p.effort || null, permissionMode: p.permissionMode || 'manual' });
      b.spawned.push(p);
      if (b.onSpawn) b.onSpawn(s, p);
      return { sessionId: s.sessionId, trust: { needsTrust: false } };
    },
    async kill(p) {
      const s = b.sessions.get(p.session);
      if (!s) throw Object.assign(new Error('없음'), { code: 'not_found' });
      b.killed.push({ name: s.name, after: p.after || null });
      b.closeSession(s, 'killed');
      return { closed: true, name: s.name, ...(p.after === 'archive' ? { after: { archived: true } } : {}) };
    },
    sleeper: { going: new Map(), wakes: new Map(), async wakeFor(s) { s.rt.sleep = null; b.broadcastSession(s); return { awake: true }; }, async sleep(s, o) { b.slept.push({ name: s.name, ...o }); s.rt.sleep = { at: Date.now(), by: o.by }; b.broadcastSession(s); return { slept: true }; } },
    closeSession(s, reason) { b.sessions.delete(s.sessionId); store.updateSession(s.sessionId, { closedAt: Date.now() }); b.bus.emit('closed', s, reason); },
  };
  const mkQueue = () => {
    b.queue = new m.DeliveryQueue({
      store, cfg,
      // 잠든 세션에 넣을 글이 오면 판(backend.mjs)처럼 깨운 뒤 넣는다: 대기열은 sleeping으로 기다리고, 판이 깨운다
      view: (sid) => { const s = b.sessions.get(sid); if (!s) return { closed: true }; if (s.rt.sleep) { if (!s.waking) { s.waking = true; setTimeout(() => { s.waking = false; s.rt.sleep = null; s.woke = (s.woke || 0) + 1; b.broadcastSession(s); }, 20); } return { state: 'sleeping', agentPresent: true, termConnected: true, lastUserInputAt: 0, closed: false, kind: s.kind, hooked: b.hooked(s) }; } return { state: m.deriveState(s.rt).state, agentPresent: s.rt.term.present, termConnected: true, lastUserInputAt: 0, closed: false, kind: s.kind, hooked: b.hooked(s) }; },
      send: async (sid, text) => { if (b.stopped) return; const s = b.sessions.get(sid); if (s && s.agent) setTimeout(() => s.agent(text), 5); },
    });
    b.queue.start();
  };
  const opts = { readyWaitMs: 30, submitWaitMs: 10, noticeBatchMs: 20, verbs: { pollMs: 15, settleMs: 800, turnGraceMs: 300, answerGraceMs: 200 }, land: { cleanDelayMs: 50, closeDelayMs: 20 } };
  if (realOrder) { b.branch = new m.Branch(b, opts); mkQueue(); } // 판(backend.mjs)의 차례: Branch(곧 Checker) → 대기열
  else { mkQueue(); b.branch = new m.Branch(b, opts); }
  b.queue.on('delivery', (d) => { if (['confirmed', 'unconfirmed', 'failed', 'cancelled'].includes(d.status)) b.branch.onDeliveryEnd(d); });
  const add = (name, { kind = 'claude', hooked = kind === 'claude', workMs = 40, onText = null, cwd = dir, sessionId = crypto.randomUUID(), ...extra } = {}) => {
    const s = { sessionId, name, cwd, paneId: name + ':p1', agentName: name, permissionMode: 'manual', kind, origin: 'board', parentSessionId: null, workspaceKey: ws.key, rt: m.newRuntime({ kind, hooked }), createdAt: Date.now(), ...extra };
    s.rt.term.present = true; s.rt.phase = 'running'; m.applyTermStatus(s.rt, 'idle');
    try { store.insertSession({ ...s, settingsPath: '', hookToken: '', runtime: s.rt }); } catch {}
    b.sessions.set(s.sessionId, s);
    s.texts = [];
    s.agent = (text) => {
      s.texts.push(text);
      if (hooked) { m.applyHook(s.rt, { hook_event_name: 'UserPromptSubmit', prompt: text }); b.queue.onUserPromptSubmit(s.sessionId, text); m.applyTermStatus(s.rt, 'working'); }
      else { m.applyTermStatus(s.rt, 'working'); b.queue.onAgentWorking(s.sessionId); }
      b.broadcastSession(s);
      const h = s.onText || onText;
      setTimeout(async () => {
        if (b.stopped) return;
        if (h) try { await h(text, s); } catch (e) { s.err = e; }
        if (b.stopped || s.hold) return;
        if (hooked) m.applyHook(s.rt, { hook_event_name: 'Stop', last_assistant_message: '답' });
        m.applyTermStatus(s.rt, 'idle');
        b.broadcastSession(s);
      }, s.workMs ?? workMs);
    };
    b.broadcastSession(s);
    return s;
  };
  const U = () => b.branch.units;
  const acts = {};
  // 워커: 일 머리를 받으면 done ok(fix: 고칠 것 일이면 커밋하고 닫는다)
  const worker = (name, wt, { parent, text = null, fix = null, ...extra } = {}) => add(name, { cwd: wt, parentSessionId: parent.sessionId, ...extra, onText: async (t, s) => {
    if (!t.includes('맡긴 일 u')) return;
    if (s.noDone) return;
    s.dones = s.dones || []; s.dones.push(await U().doneVerb(s, { result: 'ok', text: text || name + ': 브랜치 worktree-' + name + ' 끝냄; 시험 통과; 사용자가 얻는 것 한 줄' }));
  } });
  const plan = (s, body) => b.branch.dispatch('plan', s, body);
  const lane = async (lead, name = '개편') => {
    const n = await plan(lead, { action: 'new', name });
    await plan(lead, { action: 'op', plan: name, ops: [{ op: 'ms', code: 'M1', title: '이음' }, { op: 'itemAdd', ms: 'M1', text: '백엔드' }, { op: 'itemAdd', ms: 'M1', text: '창' }, { op: 'crit', ms: 'M1', text: '지시서가 남는다', check: '단위 시험' }] });
    return n.plan.planId;
  };
  const toS = (s) => store.db.prepare('SELECT * FROM deliveries WHERE session_id = ? ORDER BY created_at').all(s.sessionId);
  const units = (origin) => store.db.prepare('SELECT * FROM work_units' + (origin ? ' WHERE origin = ?' : '') + ' ORDER BY created_at').all(...(origin ? [origin] : [])).map((r) => store.getUnit(r.id));
  const workLog = (planId) => store.planLog(planId, { limit: 200 }).filter((l) => l.op === 'work').reverse().map((l) => l.summary);
  const evs = (kind) => store.db.prepare('SELECT * FROM events WHERE kind = ? ORDER BY id').all(kind).map((e) => ({ ...e, data: JSON.parse(e.data || 'null') }));
  const stop = async () => { b.stopped = true; b.queue.stop(); b.branch.notices.stop(); U().stops.stop(); if (b.laneDrive) b.laneDrive.stop(); await tick(200); if (!store0) store.close(); };
  return { b, m, dir, ws, store, add, worker, plan, lane, toS, units, workLog, evs, acts, U, logs, stop, settings, mkQueue };
}

// 워커 세션의 atrium land(CLI와 같은 차례: 판에 계획을 묻고 → 이 셸의 git → 판에 알림). name이면 부모가 그 하위를 착지
async function land(x, s, name = null) {
  const p = await x.b.lander.verb(s, { action: 'plan', ...(name ? { name } : {}) });
  const r = landGit({ cwd: p.worktree, branch: p.branch, target: p.target, holder: p.holder, push: !!p.push, ...(name ? { expect: p.tip, ownMerges: !!p.remote } : {}) });
  if (!r.ok) return { git: r };
  const d = await x.b.lander.verb(s, { action: 'done', ...(name ? { name } : {}), tip: r.tip, from: r.from, pushed: r.pushed || null, pushError: r.pushError || null });
  return { git: r, board: d };
}
async function setup(o = {}) {
  const x = await board({ dir: repo(o.repo || {}) });
  const lead = x.add('lead'); lead.git = { branch: 'dev' }; // 일 머리의 대상 브랜치(맡긴 세션의 브랜치)
  const planId = await x.lane(lead);
  const ws = {};
  for (const n of o.workers || ['w1']) {
    const wt = worktree(x.dir, n);
    const w = x.add(n, { cwd: wt, parentSessionId: lead.sessionId });
    w.git = { isWorktree: true, cwd: slashP(wt), root: slashP(wt) };
    x.b.branch.setRelation(lead, w, 'sub', { quiet: true });
    ws[n] = { w, wt };
  }
  return { ...x, lead, planId, ws };
}
const assign = (x, lead, w, extra = {}) => x.b.branch.verbs.prompt(lead, { name: w.name, text: w.name + '의 일: 고쳐라', items: ['M1.1'], ...extra });
const leadTexts = (x, lead) => x.toS(lead).map((d) => d.text);
const openUnit = (x, w) => { const t = x.store.openTryOf(w.sessionId); return t ? x.store.getUnit(t.unitId) : null; };

test('k16 done ok before land is refused and the task stays open; after atrium land it closes, archives and removes the worktree', async () => {
  const x = await setup();
  const { lead, planId } = x; const { w, wt } = x.ws.w1;
  try {
    await assign(x, lead, w);
    await until(() => w.texts.length === 1 && x.store.openTryOf(w.sessionId));
    assert.match(w.texts[0], /스스로 착지한다: 시작할 때 `git merge --ff-only dev`\(착지 안 한 커밋이 있으면 그냥 `git merge`\), 끝에 커밋, `git merge dev`, 저장소 시험, `atrium land`, 그다음 atrium done ok/, '일 머리 꼬리에 착지 순서');
    assert.doesNotMatch(w.texts[0], /merger/);
    const e = await x.U().doneVerb(w, { result: 'ok', text: 'w1 끝냄' }).catch((e) => e);
    assert.equal(e.code, 'not_landed', String(e && e.message));
    assert.match(e.message, /아직 착지하지 않았다: 브랜치 worktree-w1가 dev보다 커밋 1개 앞서/);
    assert.match(e.message, /atrium land/);
    assert.ok(openUnit(x, w), '거절이면 일은 열린 채');
    // failed는 착지 없이 닫힌다(못 했다)는 그대로: 여기서는 착지한다
    const r = await land(x, w);
    assert.equal(r.git.ok, true, JSON.stringify(r.git));
    assert.equal(G(x.dir, 'rev-parse', 'dev'), G(wt, 'rev-parse', 'HEAD'), '주 체크아웃 dev가 ff로 워커 끝 커밋');
    assert.equal(openUnit(x, w).meta.landed.tip, r.git.tip);
    const out = await x.U().doneVerb(w, { result: 'ok', text: 'w1 끝냄; 시험 통과' });
    assert.equal(out.result, 'ok'); assert.equal(out.land, 'landed'); assert.equal(out.claimedBy, 'queue');
    await until(() => leadTexts(x, lead).some((t) => t.includes('w1 끝냄; 시험 통과')));
    const note = leadTexts(x, lead).find((t) => t.includes('w1 끝냄; 시험 통과'));
    assert.match(note, /착지함 [0-9a-f]{9} worktree-w1 → dev/); assert.match(note, /판이 워커를 닫고 워크트리를 지운다/);
    // 턴이 끝나면 닫고 보관, 그 뒤 워크트리와 브랜치를 지운다
    await until(() => x.b.killed.some((k) => k.name === 'w1' && k.after === 'archive'), { timeoutMs: 10000 });
    await until(() => !fs.existsSync(wt), { timeoutMs: 15000 });
    await until(() => x.evs('land_cleanup').length === 1, { timeoutMs: 15000 });
    const { path: cleaned, ...cleanup } = x.evs('land_cleanup')[0].data; // 치운 자리도 이벤트에 남긴다(wt-leftover)
    assert.deepEqual(cleanup, { ok: true, worktree: true, branch: true });
    assert.equal(cleaned.toLowerCase(), wt.split(path.sep).join('/').toLowerCase());
    assert.equal(G(x.dir, 'branch', '--list', 'worktree-w1'), '', 'branch -d');
    // 레인: 병합됨(판이 git으로 확인한 착지)
    const items = x.store.planUnitLanes(planId);
    assert.equal(items[0].state, 'merged');
    assert.equal(x.units('merge').length, 0, '병합 봇 일은 없다');
  } finally { await x.stop(); }
});

test('k16 two workers land in turn: the second is refused (target moved), merges dev again and lands', async () => {
  const x = await setup({ workers: ['w1', 'w2'] });
  const { lead } = x; const a = x.ws.w1; const b = x.ws.w2;
  try {
    await assign(x, lead, a.w); await assign(x, lead, b.w, { items: ['M1.2'] });
    await until(() => x.store.openTryOf(a.w.sessionId) && x.store.openTryOf(b.w.sessionId));
    assert.equal((await land(x, a.w)).git.ok, true);
    const r2 = await land(x, b.w);
    assert.equal(r2.git.ok, false); assert.equal(r2.git.code, 'behind');
    const e = await x.U().doneVerb(b.w, { result: 'ok', text: 'w2' }).catch((e) => e);
    assert.equal(e.code, 'not_landed');
    G(b.wt, 'merge', '-q', '--no-edit', 'dev');
    const r3 = await land(x, b.w);
    assert.equal(r3.git.ok, true, JSON.stringify(r3.git));
    assert.equal(G(x.dir, 'rev-parse', 'dev'), G(b.wt, 'rev-parse', 'HEAD'));
    assert.ok(fs.existsSync(path.join(x.dir, 'w1.txt')) && fs.existsSync(path.join(x.dir, 'w2.txt')));
    assert.equal((await x.U().doneVerb(b.w, { result: 'ok', text: 'w2 끝' })).land, 'landed');
    assert.equal((await x.U().doneVerb(a.w, { result: 'ok', text: 'w1 끝' })).land, 'landed');
  } finally { await x.stop(); }
});

test('k16 new commits after land: done ok is refused again until the next land', async () => {
  const x = await setup();
  const { lead } = x; const { w, wt } = x.ws.w1;
  try {
    await assign(x, lead, w); await until(() => x.store.openTryOf(w.sessionId));
    await land(x, w);
    fs.writeFileSync(path.join(wt, 'more.txt'), 'm\n'); G(wt, 'add', '.'); G(wt, 'commit', '-q', '-m', 'more');
    assert.equal((await x.U().doneVerb(w, { result: 'ok', text: 'x' }).catch((e) => e)).code, 'not_landed');
    await land(x, w);
    assert.equal((await x.U().doneVerb(w, { result: 'ok', text: 'x' })).land, 'landed');
  } finally { await x.stop(); }
});

test('k16 --review task: the worker may not land, done ok goes to the parent as waiting to land, the parent lands it', async () => {
  const x = await setup();
  const { lead, planId } = x; const { w, wt } = x.ws.w1;
  try {
    await assign(x, lead, w, { landReview: true });
    await until(() => x.store.openTryOf(w.sessionId));
    assert.equal(openUnit(x, w).meta.landReview, true);
    await until(() => w.texts.length === 1);
    assert.match(w.texts[0], /--review로 맡은 일이라 착지하지 않는다/, '--review 일 머리 꼬리');
    const e = await x.b.lander.verb(w, { action: 'plan' }).catch((e) => e);
    assert.equal(e.code, 'review'); assert.match(e.message, /--review로 맡았다/);
    const out = await x.U().doneVerb(w, { result: 'ok', text: 'w1 검토 바람' });
    assert.equal(out.land, 'wait'); assert.equal(out.result, 'ok');
    await until(() => leadTexts(x, lead).some((t) => t.includes('w1 검토 바람')));
    const note = leadTexts(x, lead).find((t) => t.includes('w1 검토 바람'));
    assert.match(note, /착지 대기\(검토\): @w1/); assert.match(note, /atrium land w1/);
    assert.equal(x.store.planUnitLanes(planId)[0].state, 'reported');
    await tick(300);
    assert.ok(!x.b.killed.some((k) => k.name === 'w1'), '착지 대기 워커는 닫지 않는다');
    // 남의 하위·없는 대기는 거절
    const other = x.add('other');
    assert.equal((await x.b.lander.verb(other, { action: 'plan', name: 'w1' }).catch((e) => e)).code, 'not_waiting');
    const r = await land(x, lead, 'w1');
    assert.equal(r.git.ok, true, JSON.stringify(r.git)); assert.equal(r.board.landed, true);
    assert.equal(G(x.dir, 'rev-parse', 'dev'), G(wt, 'rev-parse', 'HEAD'));
    await until(() => x.b.killed.some((k) => k.name === 'w1' && k.after === 'archive'), { timeoutMs: 10000 });
    await until(() => !fs.existsSync(wt), { timeoutMs: 15000 });
    assert.equal(x.store.planUnitLanes(planId)[0].state, 'merged');
    assert.equal((await x.b.lander.verb(lead, { action: 'plan', name: 'w1' }).catch((e) => e)).code, 'not_waiting', '두 번은 없다');
  } finally { await x.stop(); }
});
test('검토 착지: 보고 뒤에 붙은 커밋은 거절 → 보통 글(--review 없이)로 다시 맡기면 검토할 일 → 다시 done ok → 그 끝이 착지한다', async () => {
  const x = await setup();
  const { lead } = x; const { w, wt } = x.ws.w1;
  try {
    w.noDone = true;
    await assign(x, lead, w, { landReview: true });
    await until(() => x.store.openTryOf(w.sessionId));
    await x.U().doneVerb(w, { result: 'ok', text: 'w1 첫 보고' });
    fs.writeFileSync(path.join(wt, 'late.txt'), 'late\n'); G(wt, 'add', '.'); G(wt, 'commit', '-q', '-m', 'late fix');
    const dev = G(x.dir, 'rev-parse', 'dev');
    const no = await land(x, lead, 'w1');
    assert.equal(no.git.code, 'tip_changed'); assert.deepEqual(no.git.since.commits.map((c) => c.subject), ['late fix']); assert.equal(G(x.dir, 'rev-parse', 'dev'), dev);
    assert.equal((await x.b.lander.verb(w, { action: 'plan' }).catch((e) => e)).code, 'review', '워커가 스스로 올리지 못한다');
    // 거절 글이 시키는 대로
    await x.b.branch.verbs.prompt(lead, { name: 'w1', text: '지금 브랜치를 atrium done ok로 다시 보고해 줘' });
    await until(() => x.store.openTryOf(w.sessionId));
    assert.equal(openUnit(x, w).meta.landReview, true);
    const again = await x.U().doneVerb(w, { result: 'ok', text: 'w1 둘째 보고' });
    assert.equal(again.land, 'wait');
    const r = await land(x, lead, 'w1');
    assert.equal(r.git.ok, true, JSON.stringify(r.git)); assert.equal(r.board.landed, true); assert.equal(G(x.dir, 'log', '-1', '--format=%s', 'dev'), 'late fix');
  } finally { await x.stop(); }
});

test('k16 cleanup keeps a dirty worktree and an unmerged branch', async () => {
  const x = await setup();
  const { lead } = x; const { w, wt } = x.ws.w1;
  try {
    await assign(x, lead, w); await until(() => x.store.openTryOf(w.sessionId));
    await land(x, w);
    await x.U().doneVerb(w, { result: 'ok', text: 'x' });
    fs.writeFileSync(path.join(wt, 'left.txt'), 'x'); // 닫히기 전에 남은 파일(무시 목록 밖)
    await until(() => x.evs('land_cleanup').length === 1, { timeoutMs: 15000 });
    assert.equal(x.evs('land_cleanup')[0].data.why, 'dirty');
    assert.ok(fs.existsSync(wt), '커밋 안 한 변경이 있으면 지우지 않는다');
    const r = await x.b.lander.clean({ root: slashP(x.dir), worktree: slashP(wt), branch: 'worktree-w1', target: 'dev' });
    assert.equal(r.why, 'dirty');
    fs.rmSync(path.join(wt, 'left.txt'));
    fs.writeFileSync(path.join(wt, 'b.txt'), 'b\n'); G(wt, 'add', '.'); G(wt, 'commit', '-q', '-m', 'unlanded');
    const r2 = await x.b.lander.clean({ root: slashP(x.dir), worktree: slashP(wt), branch: 'worktree-w1', target: 'dev' });
    assert.equal(r2.why, 'not_merged'); assert.ok(fs.existsSync(wt));
    assert.equal((await x.b.lander.clean({ root: slashP(x.dir), worktree: slashP(x.dir), branch: 'dev', target: 'dev' })).why, 'main_checkout');
  } finally { await x.stop(); }
});

test('k16 2026-12-10 land merger·병합 봇 칸은 막지 않고 무시한다(판 로그 한 줄): 워커는 그대로 스스로 착지한다', async () => {
  const x = await setup({ repo: { merge: { target: 'dev', land: 'merger', review: true, model: 'claude-sonnet-5-5', guide: '.atrium/log/merger.md' } } });
  const { lead } = x; const { w, wt } = x.ws.w1;
  try {
    await assign(x, lead, w); await until(() => x.store.openTryOf(w.sessionId));
    assert.doesNotMatch(w.texts[0], /merger/);
    const e = await x.U().doneVerb(w, { result: 'ok', text: 'w1' }).catch((e) => e);
    assert.equal(e.code, 'not_landed', '착지 전 done ok는 land self처럼 거절');
    const r = await land(x, w);
    assert.equal(r.git.ok, true, JSON.stringify(r.git));
    assert.equal(G(x.dir, 'rev-parse', 'dev'), G(wt, 'rev-parse', 'HEAD'));
    const out = await x.U().doneVerb(w, { result: 'ok', text: 'w1' });
    assert.equal(out.land, 'landed'); assert.notEqual(out.claimedBy, 'merger');
    assert.equal(x.units('merge').length, 0, '합치기 일을 만들지 않는다');
    const lines = x.logs.filter((l) => /ignored removed merge-bot fields/.test(l));
    assert.equal(lines.length, 1, '판 로그 한 줄(여러 번 읽어도 한 번): ' + JSON.stringify(x.logs));
    assert.match(lines[0], /land:merger/); assert.match(lines[0], /review/); assert.match(lines[0], /model/);
    assert.equal(x.store.db.prepare('SELECT COUNT(*) AS n FROM decisions').get().n, 0, '사람 카드는 없다');
  } finally { await x.stop(); }
});

test('k16 merge.json: target·push·land만 읽는다. land merger·병합 봇 칸은 ignored, 모르는 칸·잘못된 land는 문제 줄', () => {
  const d = repo({ merge: { target: 'dev', push: true, land: 'merger', where: 'worktree', guide: 'g.md', review: true, model: 'm', effort: 'xhigh' } });
  const r = MG.readMergeConfig(d, { lang: 'en' });
  assert.deepEqual(r.config, { target: 'dev', push: true });
  assert.deepEqual(r.problems, []);
  assert.deepEqual(r.ignored.sort(), ['effort', 'guide', 'land:merger', 'model', 'review', 'where']);
  assert.deepEqual(MG.readMergeConfig(repo({ merge: { target: 'dev', push: true, land: 'self' } })).ignored, []);
  assert.deepEqual(MG.readMergeConfig(repo()).config, { target: null, push: false });
  const bad = MG.readMergeConfig(repo({ merge: { land: 'bot', extra: 1 } }), { lang: 'en' });
  assert.deepEqual(bad.problems, ['unknown field: extra', 'land must be self: "bot"']);
  // 이 저장소의 merge.json은 세 칸뿐이다(옛 판이 merger로 가지 않게 land self는 남긴다)
  const own = JSON.parse(fs.readFileSync(path.resolve(HERE, '..', '..', '.atrium', 'merge.json'), 'utf8'));
  assert.deepEqual(Object.keys(own).sort(), ['land', 'push', 'target']); assert.equal(own.land, 'self');
});

test('k16 an older board (v0.3.0) reads the new land field as one problem line and keeps the other fields', async (t) => {
  const root = path.resolve(HERE, '..', '..');
  const out = tmp('mtask-k16old-');
  try { execFileSync('git', ['-C', root, 'cat-file', '-e', '5d996751^{commit}'], { windowsHide: true }); } catch { return t.skip('no v0.3.0 commit in this clone'); }
  const tar = execFileSync('git', ['-C', root, 'archive', '5d996751', 'backend/src'], { windowsHide: true, maxBuffer: 64 * 1024 * 1024 });
  fs.writeFileSync(path.join(out, 'src.tar'), tar);
  execFileSync('tar', ['-xf', 'src.tar'], { cwd: out, windowsHide: true }); // Windows tar는 C: 경로를 원격 주소로 읽는다
  const old = await import(new URL('file:///' + slashP(path.join(out, 'backend', 'src', 'merger.mjs'))).href);
  const d = repo({ merge: { target: 'dev', push: true, review: true, land: 'self' } });
  const r = old.readMergeConfig(d, { lang: 'en' });
  assert.deepEqual(r.problems, ['unknown field: land']);
  assert.equal(r.config.target, 'dev'); assert.equal(r.config.push, true); assert.equal(r.config.review, true);
});

test('k16 atrium land는 판이 띄운 세션의 허용 동사다(승인 질문 없이)', async () => {
  const { ALLOW_VERBS } = await import('../src/atrium-allow.mjs');
  const { ORCH_SUB_VERBS, VERB_OP } = await import('../src/orchestration.mjs');
  assert.ok(ALLOW_VERBS.has('land')); assert.ok(ORCH_SUB_VERBS.includes('land')); assert.equal(VERB_OP.land, 'land');
});

// ---------- atrium을 못 돌리는 하네스(OmO·Hermes)의 착지하지 않은 턴 끝(2026-12-24) ----------
// 경위: 판이 마지막 답으로 done을 대신 치는데(P296 fallbackDone) 착지 안 한 브랜치면 not_landed로 거절되고, 그 오류는 로그에만 남아 부모가 아무것도 몰랐다.
// 불변식: 대신 닫기가 거절되면 일은 열어 두고 멈춤을 적고 부모에게 한 번 알린다(까닭, 브랜치, 앞선 커밋 수, 할 수 있는 것). 다시 일해 착지하면 보통대로 닫힌다.
async function omo(name = 'om1') {
  const x = await setup({ workers: [] }); x.U().fallbackMs = 600;
  const wt = worktree(x.dir, name);
  const w = x.add(name, { cwd: wt, parentSessionId: x.lead.sessionId, kind: 'omo', hooked: false, orch: { on: true, via: 'kind', reportFallback: 'last_answer', busy: [] } });
  w.git = { isWorktree: true, cwd: slashP(wt), root: slashP(wt) }; x.b.branch.setRelation(x.lead, w, 'sub', { quiet: true });
  w.onText = async (text, s) => { if (w.act) await w.act(text); s.rt.lastAnswer = name + ' 답'; s.rt.lastAnswerAt = Date.now(); };
  return { ...x, w, wt, stopped: () => leadTexts(x, x.lead).filter((t) => t.includes('맡긴 일이 멈췄다')), status: () => x.units('prompt').map((u) => u.status) };
}
test('OmO 워커가 착지하지 않고 턴을 끝내면 부모에게 까닭과 함께 한 번 알리고, 일은 열린 채 두며, 착지한 다음 턴 끝에 닫힌다', async () => {
  const x = await omo(); const { lead, w } = x;
  try {
    await assign(x, lead, w);
    await until(() => x.stopped().length === 1);
    const [n] = x.stopped();
    assert.match(n, /@om1의 일 u\w+/); assert.match(n, /착지하지 않았다: 브랜치 worktree-om1가 dev보다 커밋 1개 앞섬/); assert.match(n, /atrium prompt om1 "<할 일>" --review/); assert.match(n, /atrium land om1/);
    assert.deepEqual(x.status(), ['open']); assert.equal(x.store.openTryOf(w.sessionId).stopReason, 'idle_no_done');
    assert.equal(x.evs('unit_done_fallback_refused')[0].data.why, 'not_landed');
    // 같은 턴 끝을 다시 봐도(안의 일이 조용해짐) 두 번 알리지 않는다
    x.U().stops.onInnerQuiet(w); await tick(300);
    assert.equal(x.stopped().length, 1);
    // 사람이 깨워 다시 멈춘 것도 부모가 새로 보낸 글이 없으면 되풀이하지 않는다(P281)
    w.agent('사람의 글'); await until(() => x.evs('unit_done_fallback_refused').length >= 3); await tick(100);
    assert.equal(x.stopped().length, 1);
    // 부모가 다시 시켰는데 또 착지하지 않았으면 다시 알린다
    await assign(x, lead, w, { items: undefined }); await until(() => x.stopped().length === 2);
    // 착지하면 보통대로 닫힌다. 안의 일이 끝나 조용해진 때 닫는 길(onInnerQuiet)도 앞서 알렸다고 막히지 않는다
    let busy = true; x.b.sleeper.innerBusyNow = () => busy;
    w.act = () => land(x, w);
    await assign(x, lead, w, { items: undefined });
    await until(() => x.evs('unit_stop_quiet').some((e) => e.data.because === 'inner_work'));
    busy = false; assert.equal(x.U().stops.onInnerQuiet(w), 'fallback');
    await until(() => x.status()[0] === 'done');
    await until(() => leadTexts(x, lead).some((t) => t.includes('om1 답') && t.includes('착지함')));
    await until(() => !fs.existsSync(x.wt), { timeoutMs: 15000 });
  } finally { await x.stop(); }
});
test('OmO 워커의 대신 닫기가 다른 까닭으로 거절돼도 부모에게 알린다. 알림이 말한 --review 길로 착지 대기가 된다', async () => {
  const x = await omo('om2'); const { lead, w } = x;
  try {
    const real = x.b.lander.doneCheck; x.b.lander.doneCheck = async () => { throw new Error('git이 답하지 않았다'); };
    await assign(x, lead, w);
    await until(() => x.stopped().length === 1); assert.match(x.stopped()[0], /git이 답하지 않았다/); assert.deepEqual(x.status(), ['open']);
    x.b.lander.doneCheck = real;
    await assign(x, lead, w, { items: undefined, landReview: true });
    await until(() => x.status()[0] === 'done');
    await until(() => leadTexts(x, lead).some((t) => t.includes('착지 대기(검토): @om2')));
    assert.equal(x.stopped().length, 1);
    assert.equal((await land(x, lead, 'om2')).board.landed, true);
  } finally { await x.stop(); }
});

test('child-kill한 --keep 워커의 무시 파일: 옮긴 자리를 child-kill 답에 적고 워크트리를 지운다', async () => {
  const x = await setup(); const { lead } = x; const { w, wt } = x.ws.w1; w.worker = { keep: true, lean: { mcp: [], plugins: [] } };
  try {
    await assign(x, lead, w); await until(() => x.store.openTryOf(w.sessionId));
    fs.appendFileSync(path.join(x.dir, '.git', 'info', 'exclude'), '/experiments/\n');
    fs.mkdirSync(path.join(wt, 'experiments')); fs.writeFileSync(path.join(wt, 'experiments', 'r.md'), 'r');
    assert.equal((await land(x, w)).git.ok, true);
    assert.equal((await x.U().doneVerb(w, { result: 'ok', text: '끝' })).land, 'landed'); assert.ok(fs.existsSync(wt));
    const r = await x.b.branch.killChild(lead, { name: 'w1' });
    assert.equal(r.killed[0].worktree, 'removed', JSON.stringify(r)); assert.equal(fs.existsSync(wt), false);
    assert.match(r.killed[0].note, /무시하는 파일 1개.*\/\.atrium\/records\/wt-w1로 옮겨 두었다/);
    assert.equal(fs.readFileSync(path.join(x.dir, '.atrium', 'records', 'wt-w1', 'experiments', 'r.md'), 'utf8'), 'r');
  } finally { await x.stop(); }
});
