// P506 단위 시험: 검증 봇(checker.mjs, 레인 개편 M3.6, 지시 lane-rework p506-checker.md).
// 진짜 저장소·전달 대기열·Branch와 진짜 git 저장소(합칠 브랜치 dev, 워커 워크트리), 가짜 에이전트·잠재우기·끄기·띄우기(p267 시험의 틀). herdr·hc와 claude 없이 돈다.
// C4는 고치기 전 코드(dev 5d456c4f)에서 같은 시나리오로 뽑은 결과(test/fixtures/p506-before.json)와 견준다. 다시 뽑기: P506_GEN=<옛 backend/src 폴더> node --test test/p506.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { until } from './wait.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const NEW_SRC = new URL('../src/', import.meta.url);
const tmp = (p = 'mtask-p506-') => fs.mkdtempSync(path.join(os.tmpdir(), p));
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const G = (dir, ...a) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...a], { encoding: 'utf8', windowsHide: true }).trim();

async function mods(base = NEW_SRC) {
  const m = (f) => import(new URL(f, base).href);
  const [st, sta, gi, dq, br] = await Promise.all([m('store.mjs'), m('state.mjs'), m('git.mjs'), m('delivery.mjs'), m('branch.mjs')]);
  return { Store: st.Store, newRuntime: sta.newRuntime, applyHook: sta.applyHook, applyTermStatus: sta.applyTermStatus, deriveState: sta.deriveState, workspaceOf: gi.workspaceOf, DeliveryQueue: dq.DeliveryQueue, Branch: br.Branch };
}
const M = await mods();
const C = await import(new URL('checker.mjs', NEW_SRC).href);
const LW = await import(new URL('lane-work.mjs', NEW_SRC).href);

// ---------- 시험 저장소: dev가 본 체크아웃에 걸려 있다. 워커마다 워크트리와 커밋 ----------
function repo({ check = null } = {}) {
  const dir = tmp();
  G(dir, 'init', '-q', '-b', 'dev');
  fs.writeFileSync(path.join(dir, 'a.txt'), 'a\n');
  G(dir, 'add', '.'); G(dir, 'commit', '-q', '-m', 'init');
  fs.mkdirSync(path.join(dir, '.atrium'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.atrium', 'docs.json'), '{ "off": true }\n');
  fs.appendFileSync(path.join(dir, '.git', 'info', 'exclude'), '\n/.atrium/\n');
  if (check) fs.writeFileSync(path.join(dir, '.atrium', 'check.json'), JSON.stringify(check));
  return dir;
}
function worktree(dir, name) {
  const wt = path.join(dir, '.claude', 'worktrees', name);
  G(dir, 'worktree', 'add', '-q', '-b', 'worktree-' + name, wt, 'dev');
  fs.writeFileSync(path.join(wt, name + '.txt'), name + '\n'); G(wt, 'add', '.'); G(wt, 'commit', '-q', '-m', 'work ' + name);
  return wt;
}
const commit = (wt, file, text) => { fs.writeFileSync(path.join(wt, file), text); G(wt, 'add', '.'); G(wt, 'commit', '-q', '-m', 'fix ' + file); return G(wt, 'rev-parse', 'HEAD'); };

// ---------- 가짜 판 ----------
// bot(cu, s, text) → { result, text, to?, records? } | null(닫지 않음): 검증 봇이 확인 일을 받으면 하는 일. merge: 병합 봇이 합칠 때 진짜 git merge
async function board({ m = M, dir = repo(), settings = { mergerMode: 'on' }, checker = {}, spawnFail = null, kinds = null, realOrder = false, store: store0 = null } = {}) {
  const store = store0 || new m.Store(path.join(tmp('mtask-p506db-'), 'board.db'));
  const ws = await m.workspaceOf(dir);
  try { store.insertWorkspace({ ...ws, createdAt: 1 }); } catch {}
  const cfg = { profile: 'dev', terminalSession: 'atrium-dev-p506test', port: 0, dataDir: dir, sessionsDir: path.join(dir, 'sessions'), inputQuietMs: 3000, submitConfirmMs: 3000, deliveryMaxWaitMs: 60000, submitRetries: 0 };
  const events = [];
  const adapter = Object.assign(new EventEmitter(), { backend: 'hc', connected: true, readScreen: async () => '', agentKinds: async () => kinds || [{ kind: 'claude' }, { kind: 'codex' }] });
  const b = {
    cfg, apiToken: 'board-api-token', store, sessions: new Map(), bus: new EventEmitter(), killing: new Set(), spawned: [], killed: [], slept: [], events,
    api: { broadcast: (e, v) => events.push([e, v]) }, log: () => {}, requireTerminal: () => {}, adapter,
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
  const opts = { readyWaitMs: 30, submitWaitMs: 10, noticeBatchMs: 20, verbs: { pollMs: 15, settleMs: 800, turnGraceMs: 300, answerGraceMs: 200 }, merger: { settings: () => settings, sleepDelayMs: 10 }, checker: { settings: () => settings, recoverDelayMs: 20, termWaitMs: 50, ...checker } };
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
  // 봇 행동: 이름으로 가른다
  const acts = { checker: null, merger: async (u, x) => { G(dir, 'merge', '--no-ff', '-q', '-m', 'merge ' + u.meta.branch, u.meta.branch); return ['ok', '합침 ' + G(dir, 'rev-parse', 'HEAD')]; } };
  b.onSpawn = (s) => {
    if (s.name.startsWith('checker')) s.onText = async (t, x) => {
      const mm = /확인 일 (u[0-9a-f]+)/.exec(t); if (!mm || !acts.checker) return;
      const cu = store.getUnit(mm[1]);
      const r = await acts.checker(cu, x, t);
      if (!r) return;
      x.out = x.out || []; try { x.out.push(await U().doneVerb(x, { result: r.result, text: r.text, ...(r.to ? { to: r.to } : {}), ...(r.records ? { records: r.records } : {}) })); } catch (e) { x.err = e; }
    };
    if (s.name.startsWith('merger')) s.onText = async (t, x) => { const mm = /합치는 일 (u[0-9a-f]+)/.exec(t); if (!mm) return; const u = store.getUnit(mm[1]); const [r, txt] = await acts.merger(u, x); x.mergeOut = x.mergeOut || []; x.mergeOut.push(await U().doneVerb(x, { result: r, text: txt })); };
  };
  // 워커: 일 머리를 받으면 done ok(fix: 고칠 것 일이면 커밋하고 닫는다)
  const worker = (name, wt, { parent, text = null, fix = null, ...extra } = {}) => add(name, { cwd: wt, parentSessionId: parent.sessionId, ...extra, onText: async (t, s) => {
    if (!t.includes('맡긴 일 u')) return;
    if (t.includes('검증 봇이 고칠 것을 보냈다') && fix) await fix(t, s);
    s.dones = s.dones || []; s.dones.push(await U().doneVerb(s, { result: 'ok', text: text || name + ': 브랜치 worktree-' + name + ' 끝냄; 시험 통과; 사용자가 얻는 것 한 줄' }));
  } });
  const plan = (s, body) => b.branch.dispatch('plan', s, body);
  const lane = async (lead, name = '개편') => {
    const n = await plan(lead, { action: 'new', name });
    await plan(lead, { action: 'op', plan: name, ops: [{ op: 'ms', code: 'M1', title: '이음' }, { op: 'itemAdd', ms: 'M1', text: '백엔드' }, { op: 'itemAdd', ms: 'M1', text: '창' }, { op: 'crit', ms: 'M1', text: '확인 일이 생긴다', check: '단위 시험' }, { op: 'bound', kind: 'out', text: '창은 고치지 않는다' }] });
    return n.plan.planId;
  };
  const toS = (s) => store.db.prepare('SELECT * FROM deliveries WHERE session_id = ? ORDER BY created_at').all(s.sessionId);
  const units = (origin) => store.db.prepare('SELECT * FROM work_units' + (origin ? ' WHERE origin = ?' : '') + ' ORDER BY created_at').all(...(origin ? [origin] : [])).map((r) => store.getUnit(r.id));
  const workLog = (planId) => store.planLog(planId, { limit: 200 }).filter((l) => l.op === 'work').reverse().map((l) => l.summary);
  const evs = (kind) => store.db.prepare('SELECT * FROM events WHERE kind = ? ORDER BY id').all(kind).map((e) => ({ ...e, data: JSON.parse(e.data || 'null') }));
  const bot = () => [...b.sessions.values()].find((s) => s.name.startsWith('checker'));
  const stop = async () => { b.stopped = true; b.queue.stop(); b.branch.notices.stop(); U().stops.stop(); if (b.laneDrive) b.laneDrive.stop(); if (b.branch.checker) b.branch.checker.stop(); await tick(200); if (!store0) store.close(); };
  return { b, m, dir, ws, store, add, worker, plan, lane, toS, units, workLog, evs, bot, acts, U, stop, settings, mkQueue };
}
// 리드·워커·레인을 세우고 워커에게 --item 일을 맡긴다
async function setup(o = {}) {
  const x = await board(o);
  const lead = x.add('lead');
  const planId = await x.lane(lead);
  const wt = worktree(x.dir, o.wname || 'w1');
  const w = x.worker(o.wname || 'w1', wt, { parent: lead, ...(o.worker || {}) });
  x.b.branch.setRelation(lead, w, 'sub', { quiet: true });
  return { ...x, lead, planId, wt, w };
}
const assign = (x, lead, w, extra = {}) => x.b.branch.verbs.prompt(lead, { name: w.name, text: w.name + '의 일: 고쳐라', items: ['M1.1'], ...extra });
const ON = { on: true };

const slashP = (p) => path.resolve(p).split(path.sep).join('/');
const report = (x, name, body = '막을 것 없음\n') => { const f = path.join(x.dir, name); fs.writeFileSync(f, body); return [f]; };

test('P506 C1 켠 저장소의 --item 워크트리 일: done ok → 확인 일 → 통과 → 병합 일. 통과 전에는 병합 일도 부모 알림도 없다', async () => {
  const x = await setup({ dir: repo({ check: ON }) });
  const { b, lead, w, planId } = x;
  let seen = null; let release; const gate = new Promise((r) => { release = r; });
  x.acts.checker = async (cu, s, t) => { seen = { cu, t, s }; await gate; return { result: 'ok', text: '통과: 기준 모두 맞음', records: report(x, 'r1.md') }; };
  try {
    await assign(x, lead, w);
    await until(() => w.texts.length);
    assert.ok(w.texts[0].includes(C.CHECK_CHILD_TAIL), '켠 저장소의 --item 일 머리에 검증 봇 한 마디');
    await until(() => seen);
    const src = x.units('prompt')[0];
    assert.equal(x.units('merge').length, 0, '통과 전에는 병합 일이 없다');
    assert.ok(!x.toS(lead).some((d) => d.text.includes('을 닫았다')), '통과 전에는 부모 done 알림이 없다');
    assert.equal(b.store.lastTryOfUnit(src.id).claimedBy, 'checker');
    const cu = seen.cu; const c = cu.meta.check;
    assert.equal(cu.origin, 'check'); assert.equal(cu.from, lead.sessionId); assert.equal(cu.source, src.id); assert.equal(cu.to, seen.s.sessionId);
    assert.deepEqual([c.src, c.first, c.round, c.rounds, c.branch, c.childId], [src.id, src.id, 1, 2, 'worktree-w1', w.sessionId]);
    assert.equal(c.tip, G(x.wt, 'rev-parse', 'HEAD')); assert.equal(c.base, G(x.dir, 'merge-base', 'dev', 'worktree-w1')); assert.equal(c.worktree.toLowerCase(), slashP(x.wt).toLowerCase());
    assert.deepEqual(c.lane.items, ['M1.1']); assert.equal(c.lane.planId, planId); assert.equal(c.merge, true); assert.equal(c.held, null);
    const sp = b.spawned.find((p) => p.name.startsWith('checker'));
    assert.deepEqual([sp.kind, sp.model, sp.effort, slashP(sp.cwd).toLowerCase()], ['claude', 'claude-opus-5-5', 'high', slashP(x.dir).toLowerCase()], '기본 Opus 5.5 high, 워크스페이스 뿌리');
    for (const want of ['너는 이 워크스페이스의 검증 봇이다', '# 검증 봇 안내', '## 마일스톤 M1 이음의 기준', 'M1.c1 [open] 확인 일이 생긴다 (확인: 단위 시험)', '하지 않는 것: 창은 고치지 않는다', '## @w1의 done 글', '## 원래 일의 지시(@lead → @w1)', 'w1의 일: 고쳐라', 'diff ' + c.base + '..' + c.tip]) assert.ok(seen.t.includes(want), want);
    assert.ok(!seen.t.includes('atrium plan check'), '봇은 레인 체크 명령을 받지 않는다');
    const v = b.plans.view(b.store.getPlan(planId), { log: 0 });
    assert.equal(v.work['M1.1'].state, 'checking'); assert.deepEqual(v.work['M1.1'].check, { round: 1, rounds: 2 });
    await until(() => b.slept.some((z) => z.name === 'w1'));
    release();
    await until(() => x.units('merge').length === 1 && x.units('merge')[0].status === 'done');
    const mu = x.units('merge')[0];
    assert.equal(mu.source, src.id); assert.equal(mu.meta.tip, c.tip);
    await until(() => x.workLog(planId).includes('M1.1 @w1 병합됨'));
    const log = x.workLog(planId);
    for (const l of ['M1.1 @w1 확인 중', 'M1.1 @w1 확인 통과 → 병합 중', 'M1.1 @w1 병합됨']) assert.ok(log.includes(l), l + ' / ' + log.join(' | '));
    assert.ok(!x.toS(lead).some((d) => /검증 봇/.test(d.text)), '통과는 관리자를 깨우지 않는다(레인 바뀜 기록만)');
    const cd = x.evs('check_done').find((e) => e.data.unitId === cu.id);
    assert.deepEqual([cd.data.verdict, cd.data.round, cd.data.src], ['pass', 1, src.id]); assert.ok(cd.data.ms >= 0);
    assert.deepEqual(x.evs('check_job').map((e) => e.data), [{ unitId: cu.id, src: src.id, round: 1 }]);
    const done = b.store.getUnit(cu.id).meta.check;
    assert.equal(done.verdict, 'pass'); assert.ok(done.report && done.report.endsWith('r1.md'), '보고서 경로');
  } finally { await x.stop(); }
});

// 봇: 첫 확인은 고칠 것, 다시 확인은 통과. 워커가 잠든 뒤에 닫는다(깨우는 길을 탄다)
const fixThenPass = (x, w, seen) => async (cu, s, t) => {
  seen.push({ cu, s, t });
  if (cu.meta.check.round === 1) { await until(() => w.rt.sleep); return { result: 'failed', to: 'worker', text: '고칠 것: b.txt가 없다', records: report(x, 'r' + seen.length + '.md', '막을 것: b.txt\n') }; }
  return { result: 'ok', text: '통과(확인 2)' };
};
test('P506 C2 고칠 것: 봇의 글이 워커에게(같은 항목, 고치는 중), 잠든 워커를 깨워 같은 세션에, 다시 done ok면 같은 봇 세션이 round 2', async () => {
  const x = await setup({ dir: repo({ check: ON }), worker: { fix: async (t, s) => { commit(s.cwd, 'b.txt', 'b\n'); } } });
  const { b, lead, w, planId } = x; const seen = [];
  x.acts.checker = fixThenPass(x, w, seen);
  try {
    await assign(x, lead, w);
    await until(() => x.units('check_fix').length);
    const fu = x.units('check_fix')[0]; const cu1 = seen[0].cu;
    assert.deepEqual([fu.from, fu.to, fu.status], [lead.sessionId, w.sessionId, 'open'], '맡긴 세션에서 같은 워커 세션으로');
    assert.deepEqual(fu.meta.checkFix, { check: cu1.id, src: cu1.source, first: cu1.source, ws: cu1.meta.check.ws, round: 1, rounds: 2, bot: seen[0].s.name });
    assert.deepEqual(b.store.unitLanes(fu.id).map((l) => l.item), ['M1.1'], '같은 레인 항목에 이음');
    assert.ok(fu.spec.includes('고칠 것: b.txt가 없다') && /기록 \S*\.atrium\/records\//.test(fu.spec));
    await until(() => w.texts.length >= 2);
    assert.ok(w.woke >= 1, '잠든 워커를 깨워 넣었다');
    assert.ok(w.texts[1].includes('검증 봇이 고칠 것을 보냈다(확인 1/2)'), '머리 셋째 줄 끝');
    await until(() => seen.length === 2);
    const cu2 = seen[1].cu;
    assert.equal(cu2.to, cu1.to, '같은 봇 세션');
    assert.deepEqual([cu2.source, cu2.meta.check.round, cu2.meta.check.prev, cu2.meta.check.first], [fu.id, 2, cu1.id, cu1.source]);
    assert.ok(seen[1].t.includes('앞 확인 ' + cu1.id) && seen[1].t.includes('## 앞 확인에서 보낸 고칠 것') && /앞 보고서 \S*\.atrium\/records\//.test(seen[1].t));
    await until(() => x.units('merge').length === 1);
    const mu = x.units('merge')[0];
    assert.equal(mu.source, fu.id, '병합 일은 마지막으로 통과한 일에서'); assert.equal(mu.meta.tip, G(x.wt, 'rev-parse', 'HEAD'));
    await until(() => x.workLog(planId).includes('M1.1 @w1 확인 통과 → 병합 중'));
    const log = x.workLog(planId);
    for (const l of ['M1.1 @w1 확인 중', 'M1.1 고칠 것 → @w1(확인 1/2)', 'M1.1 @w1 확인 중(확인 2/2)']) assert.ok(log.includes(l), l + ' / ' + log.join(' | '));
    assert.ok(!x.toS(lead).some((d) => /검증 봇/.test(d.text)), '고칠 것은 관리자를 깨우지 않는다');
    assert.equal(x.evs('checker_spawn').length, 1, '봇은 하나');
  } finally { await x.stop(); }
});
test('P506 C2 봇이 없어졌으면 다시 확인은 앞 보고서를 받은 새 봇이 본다', async () => {
  let killed; const gate = new Promise((r) => { killed = r; });
  const x = await setup({ dir: repo({ check: ON }), worker: { fix: async (t, s) => { await gate; commit(s.cwd, 'b.txt', 'b\n'); } } });
  const { b, lead, w } = x; const seen = [];
  x.acts.checker = fixThenPass(x, w, seen);
  try {
    await assign(x, lead, w);
    await until(() => x.units('check_fix').length);
    const old = seen[0].s;
    await until(() => !b.store.openTryOf(old.sessionId));
    await b.kill({ session: old.sessionId, after: 'archive' }); // 워커가 고치는 동안 봇이 닫혔다
    killed();
    await until(() => seen.length === 2);
    assert.notEqual(seen[1].s.sessionId, old.sessionId, '새 봇');
    assert.ok(new RegExp('앞 확인 ' + seen[0].cu.id + ', 앞 보고서 \\S*\\.atrium/records/').test(seen[1].t), '앞 보고서 경로를 받는다');
    assert.equal(x.evs('checker_spawn').length, 2);
    await until(() => x.units('merge').length === 1);
  } finally { await x.stop(); }
});
async function U_done(x, w) { await until(() => x.b.summary(w).state === 'ready' || x.b.summary(w).state === 'sleeping'); return x.U().doneVerb(w, { result: 'ok', text: '고쳤다' }); }
test('P506 C2(P412) 잠들었다 주 체크아웃에서 깬 워커: 고칠 것 일이 같은 세션에 들어가고 그 done ok는 제 워크트리로 판정한다', async () => {
  const dir = repo({ check: ON });
  const x = await board({ dir });
  const lead = x.add('lead'); const planId = await x.lane(lead);
  const wt = worktree(dir, 'w1');
  const w = x.worker('w1', dir, { parent: lead, fix: async () => { commit(wt, 'b.txt', 'b\n'); } }); // 지금 폴더는 주 체크아웃(옛 세션이 깨어난 자리)
  w.rt.home = { path: slashP(wt), branch: 'worktree-w1' };
  x.b.branch.setRelation(lead, w, 'sub', { quiet: true });
  const seen = []; x.acts.checker = fixThenPass(x, w, seen);
  try {
    await assign(x, lead, w);
    await until(() => seen.length === 1);
    assert.equal(seen[0].cu.meta.check.worktree.toLowerCase(), slashP(wt).toLowerCase(), '제 워크트리로 판정');
    await until(() => seen.length === 2);
    const fu = x.units('check_fix')[0];
    assert.equal(fu.to, w.sessionId, '같은 세션');
    await until(() => x.units('merge').length === 1);
    const mu = x.units('merge')[0];
    assert.equal(mu.meta.worktree.toLowerCase(), slashP(wt).toLowerCase(), '병합도 제 워크트리');
    assert.equal(mu.meta.tip, G(wt, 'rev-parse', 'HEAD'));
    assert.ok(x.evs('merge_home').length >= 2, '판정마다 제 워크트리 기록');
    void planId;
  } finally { await x.stop(); }
});

const go = (x, s, body) => x.b.branch.dispatch('check', s, { action: 'go', ...body });
const refused = async (p, code) => { await assert.rejects(p, (e) => e.code === code || assert.fail('기대 ' + code + ', 받음 ' + e.code + ': ' + e.message)); };
test('P506 C3 상한: 또 고칠 것이면 워커 대신 맡긴 세션에게 "확인에서 남은 것", 일은 붙잡힘. check go는 맡긴 세션만·붙잡힌 일만·까닭과 함께(거절마다 허용 짝)', async () => {
  const x = await setup({ dir: repo({ check: { on: true, rounds: 1 } }) });
  const { b, lead, w, planId } = x;
  x.acts.checker = async () => ({ result: 'failed', to: 'worker', text: '고칠 것: 시험이 고침을 지키지 못한다', records: report(x, 'cap.md') });
  const other = x.add('other');
  try {
    await assign(x, lead, w);
    await until(() => x.toS(lead).some((d) => d.text.startsWith('[Atrium 보드] 확인에서 남은 것')));
    const cu = x.units('check')[0]; const src = x.units('prompt')[0];
    assert.equal(x.units('check_fix').length, 0, '상한이면 워커에게 보내지 않는다');
    assert.equal(cu.meta.check.held, 'cap'); assert.equal(cu.meta.check.verdict, 'cap');
    const t = x.toS(lead).find((d) => d.text.startsWith('[Atrium 보드] 확인에서 남은 것')).text;
    for (const want of ['확인 상한(1번)', 'atrium check go ' + cu.id + ' --why', 'atrium prompt w1 "<할 일>" --item M1.1', '## 검증 봇의 글', '고칠 것: 시험이 고침을 지키지 못한다', '기록 ']) assert.ok(t.includes(want), want);
    assert.equal(x.units('merge').length, 0, '붙잡힘');
    await until(() => x.workLog(planId).includes('M1.1 @w1 결정 기다림(확인 상한)'));
    assert.equal(b.plans.view(b.store.getPlan(planId), { log: 0 }).work['M1.1'].state, 'held');
    const it = x.U().items(lead).items.find((r) => r.id === src.id);
    assert.deepEqual([it.check.state, it.check.held, it.check.unit, it.check.round, it.check.rounds], ['held', 'cap', cu.id, 1, 1]);
    // 거절과 허용 짝
    await refused(go(x, other, { id: cu.id, why: '넘긴다' }), 'not_yours'); // 짝: 맡긴 세션(lead)은 된다(아래)
    await refused(go(x, lead, { id: cu.id, why: '' }), 'bad_request'); // 짝: 까닭이 있으면 된다
    await refused(go(x, lead, { id: 'u000000', why: '넘긴다' }), 'not_found');
    await refused(go(x, lead, { id: cu.id, why: '넘긴다' }).then(() => { throw Object.assign(new Error('허용'), { code: 'allowed' }); }), 'allowed'); // 허용: src가 아니라 확인 일 ID로
    await until(() => x.units('merge').length === 1);
    assert.equal(x.units('merge')[0].source, src.id);
    await refused(go(x, lead, { id: src.id, why: '또' }), 'not_held'); // 짝: 붙잡힌 동안은 됐다(위)
    const gm = b.store.getUnit(cu.id).meta.check.go;
    assert.deepEqual([gm.by, gm.why], ['lead', '넘긴다']);
    assert.deepEqual(x.evs('check_go').map((e) => e.data.src), [src.id]);
    await until(() => x.workLog(planId).some((l) => l.startsWith('M1.1 @w1 확인 넘김(넘긴다) → ')));
  } finally { await x.stop(); }
});
test('P506 C3 결정 필요: failed --to parent와 --to 없는 failed는 맡긴 세션에게 봇의 글, 일은 붙잡힘. 맡긴 세션이 원래 길로 보낸다(처음 일 ID로도)', async () => {
  for (const to of ['parent', null]) {
    const x = await setup({ dir: repo({ check: ON }) });
    const { lead, w, planId } = x;
    x.acts.checker = async () => ({ result: 'failed', ...(to ? { to } : {}), text: '결정 필요: 범위 밖 변경을 남길지 정해야 한다' });
    try {
      await assign(x, lead, w);
      await until(() => x.toS(lead).some((d) => d.text.includes('정할 것이 있다고 했다')));
      const cu = x.units('check')[0]; const src = x.units('prompt')[0];
      assert.equal(cu.meta.check.held, 'decision', String(to));
      assert.ok(x.toS(lead).find((d) => d.text.includes('정할 것이 있다고 했다')).text.includes('결정 필요: 범위 밖 변경을 남길지 정해야 한다'));
      assert.equal(x.units('merge').length, 0); assert.equal(x.units('check_fix').length, 0);
      await until(() => x.workLog(planId).includes('M1.1 @w1 결정 기다림(결정 필요)'));
      const r = await go(x, lead, { id: src.id, why: '사람이 남기기로 했다' });
      assert.equal(r.path, 'merge');
      await until(() => x.units('merge').length === 1);
    } finally { await x.stop(); }
  }
});
test('P506 C3 무효: 확인하는 동안 끝 커밋이 바뀜·추적 파일이 바뀜·병합 판정이 바뀜이면 통과를 믿지 않고 맡긴 세션에게, 일은 붙잡힘', async () => {
  const cases = [
    ['끝 커밋', (x) => commit(x.wt, 'c.txt', 'c\n'), /확인한 끝 커밋 \S+과 지금 끝 커밋 \S+이 다르다/],
    ['추적 파일', (x) => fs.writeFileSync(path.join(x.wt, 'w1.txt'), 'bot wrote this\n'), /추적 파일이 바뀌었다/],
    ['병합 판정', (x) => G(x.dir, 'merge', '--ff-only', '-q', 'worktree-w1'), /병합할 일이었는데 지금 판정은 no_commits/],
  ];
  for (const [name, act, why] of cases) {
    const x = await setup({ dir: repo({ check: ON }) });
    const { lead, w, planId } = x;
    x.acts.checker = async () => { act(x); return { result: 'ok', text: '통과' }; };
    try {
      await assign(x, lead, w);
      await until(() => x.toS(lead).some((d) => d.text.includes('은 무효다')));
      const cu = x.units('check')[0];
      assert.deepEqual([cu.meta.check.held, cu.meta.check.verdict], ['invalid', 'invalid'], name);
      assert.match(cu.meta.check.why, why, name);
      assert.match(x.toS(lead).find((d) => d.text.includes('은 무효다')).text, why);
      assert.equal(x.units('merge').length, 0, name + ': 병합 일이 없다');
      await until(() => x.workLog(planId).includes('M1.1 @w1 결정 기다림(확인 무효)'));
    } finally { await x.stop(); }
  }
});
test('P506 C3 --to는 검증 봇의 확인 일에서만, failed와만, worker|parent만(허용 짝: 봇의 failed --to worker는 C2)', async () => {
  const x = await setup({ dir: repo({ check: ON }), worker: {} });
  const { lead, w } = x;
  w.onText = async () => {}; // 일을 받기만 한다
  x.acts.checker = async (cu, s) => {
    for (const [o, code] of [[{ result: 'ok', to: 'worker' }, 'bad_request'], [{ result: 'failed', to: 'everyone' }, 'bad_request']]) await assert.rejects(x.U().doneVerb(s, { ...o, text: '글' }), (e) => e.code === code);
    return { result: 'ok', text: '통과' };
  };
  try {
    await assign(x, lead, w);
    await until(() => w.texts.length);
    await until(() => x.b.summary(w).state === 'ready');
    await assert.rejects(x.U().doneVerb(w, { result: 'failed', to: 'worker', text: '못 함' }), (e) => e.code === 'bad_request' && /확인 일에서만/.test(e.message));
    assert.ok(x.b.store.openTryOf(w.sessionId), '거절이면 닫지 않는다');
    await x.U().doneVerb(w, { result: 'ok', text: '끝냄' });
    await until(() => x.units('merge').length === 1);
  } finally { await x.stop(); }
});
test('P506 C1 워크트리 일이 아니면 통과 뒤 부모에게 done 알림 + "확인 통과" 줄과 보고서 경로', async () => {
  const x = await board({ dir: repo({ check: ON }) });
  const lead = x.add('lead'); const planId = await x.lane(lead);
  const w = x.worker('w1', x.dir, { parent: lead });
  x.b.branch.setRelation(lead, w, 'sub', { quiet: true });
  x.acts.checker = async () => ({ result: 'ok', text: '통과', records: report(x, 'p.md') });
  try {
    await assign(x, lead, w);
    await until(() => x.toS(lead).some((d) => d.text.includes('을 닫았다')));
    const t = x.toS(lead).find((d) => d.text.includes('을 닫았다')).text;
    assert.match(t, /\[Atrium 보드\] 검증 봇 @checker-\S+ 확인 통과\(확인 1\/2\)\. 보고서 \S*p\.md\./);
    assert.ok(t.includes('w1: 브랜치 worktree-w1 끝냄'), '워커의 done 글 그대로');
    assert.ok(/atrium plan check M1\.1/.test(t), '레인 줄도 그대로');
    assert.equal(x.units('check')[0].meta.check.worktree, null);
    await until(() => x.workLog(planId).includes('M1.1 @w1 확인 통과 → 보고됨'));
  } finally { await x.stop(); }
});
test('P506 C5 봇을 못 띄움(터미널 거절·하네스 없음)·봇이 확인 중에 닫힘·끝남: 원래 길로 가고 맡긴 세션에게 한 줄', async () => {
  const run = async (o, poke, why) => {
    const x = await setup({ dir: repo({ check: ON }), ...o });
    const { b, lead, w } = x;
    x.acts.checker = async (cu, s) => { s.hold = true; await poke(x, s); return null; };
    try {
      await assign(x, lead, w);
      await until(() => x.toS(lead).some((d) => d.text.includes('검증 봇이 확인하지 못해 그대로 보냈다')));
      const line = x.toS(lead).find((d) => d.text.includes('검증 봇이 확인하지 못해')).text;
      assert.match(line, why);
      const cu = x.units('check')[0];
      assert.deepEqual([cu.status, cu.meta.check.verdict], ['cancelled', 'fallback']);
      return x;
    } catch (e) { await x.stop(); throw e; }
  };
  // 띄우지 못함: 연결된 터미널 서버가 거절 → 병합으로(병합 봇은 뜬다)
  let x = await run({ spawnFail: (p) => p.name.startsWith('checker') }, async () => {}, /검증 봇을 띄우지 못했다: terminal_down/);
  await until(() => x.units('merge').length === 1);
  assert.equal(x.b.branch.checker.status().problem.why, '검증 봇을 띄우지 못했다: terminal_down');
  assert.equal(x.evs('check_done')[0].data.verdict, 'fallback');
  await x.stop();
  // 하네스 없음
  x = await run({ kinds: [{ kind: 'claude', installed: false }, { kind: 'codex', installed: false }] }, async () => {}, /검증 봇을 띄울 하네스가 이 PC에 설치돼 있지 않다/);
  await x.stop();
  // 확인 중에 닫힘(사람이 닫음)
  x = await run({}, async (x, s) => { setTimeout(() => x.b.closeSession(s, 'user'), 20); }, /검증 봇 @checker-\S+이 확인 중에 닫혔다/);
  await until(() => x.units('merge').length === 1);
  await x.stop();
  // 확인 중에 끝남(에이전트 종료, 셸만 남음)
  x = await run({}, async (x, s) => { setTimeout(() => { s.rt.exit = { kind: 'other', code: 1, at: Date.now() }; x.b.broadcastSession(s); }, 20); }, /검증 봇 @checker-\S+이 확인 중에 끝났다/);
  await until(() => x.units('merge').length === 1);
  await until(() => x.evs('checker_retire').some((e) => e.data.why === 'exited'));
  await x.stop();
});
test('P506 C7 봇은 만든 쪽이 되지 않는다(확인 일은 레인에 안 이어짐), 돌려보낸 일을 한 워커는 만든 쪽이다', async () => {
  const x = await setup({ dir: repo({ check: ON }), worker: { fix: async (t, s) => { commit(s.cwd, 'b.txt', 'b\n'); } } });
  const { b, lead, w, planId } = x; const seen = [];
  x.acts.checker = fixThenPass(x, w, seen);
  try {
    await assign(x, lead, w);
    await until(() => x.units('merge').length === 1);
    const makers = b.store.laneMakers(planId);
    assert.ok(makers.includes(w.sessionId), '워커는 만든 쪽');
    assert.ok(!makers.includes(seen[0].s.sessionId), '봇은 만든 쪽이 아니다');
    for (const cu of x.units('check')) assert.equal(b.store.unitLanes(cu.id).length, 0, '확인 일은 레인에 잇지 않는다');
    assert.equal(b.store.unitLanes(x.units('check_fix')[0].id).length, 1, '돌려보낸 일은 잇는다');
    // 만든 쪽 규칙: 워커는 이 레인의 기준에 통과를 못 찍고, 봇은 찍을 수 있다(만든 쪽이 아니다)
    const cuId = x.units('check_fix')[0].id; // 근거는 레인에 이어진 일(돌려보낸 일, done ok)
    await assert.rejects(async () => x.plan(w, { action: 'op', plan: '개편', ops: [{ op: 'pass', id: 'M1.c1', evidence: [cuId] }] }), (e) => /만든 쪽|만들었다|맡았던/.test(e.message) || assert.fail(e.code + ' ' + e.message));
    const bs = b.sessions.get(seen[1].s.sessionId) || x.add('bot-again', { sessionId: seen[1].s.sessionId });
    await x.plan(bs, { action: 'op', plan: '개편', ops: [{ op: 'pass', id: 'M1.c1', evidence: [cuId] }] });
  } finally { await x.stop(); }
});

test('P506 C6 판을 다시 켜도 줄 선 확인 일·횟수·붙잡힌 길이 이어진다. 되풀이 배정이 없다', async () => {
  const dir = repo({ check: ON });
  const store = new M.Store(path.join(tmp('mtask-p506db-'), 'board.db'));
  const wt = worktree(dir, 'w1');
  const again = async (ids) => {
    const x = await board({ dir, store });
    const lead = x.add('lead', ids ? { sessionId: ids.lead } : {});
    const w = x.worker('w1', wt, { parent: lead, ...(ids ? { sessionId: ids.w } : {}), fix: async () => { await new Promise(() => {}); } }); // 고치는 동안 판이 꺼진다
    x.b.branch.setRelation(lead, w, 'sub', { quiet: true });
    return { x, lead, w };
  };
  try {
    // 1판: 터미널 서버가 끊긴 채 done ok → 확인 일은 맡은 봇 없이 남는다
    let { x, lead, w } = await again(null);
    x.b.adapter.connected = false;
    const planId = await x.lane(lead);
    await assign(x, lead, w);
    await until(() => x.evs('checker_wait_terminal').length);
    const cu1 = x.units('check')[0];
    assert.equal(cu1.to, ''); assert.equal(x.units('merge').length, 0);
    const ids = { lead: lead.sessionId, w: w.sessionId };
    await x.stop();
    // 2판: 같은 판 기록으로 새로 조립. recover를 두 번(연결 알림이 겹친 것처럼) 불러도 한 번만 넣는다
    ({ x, lead, w } = await again(ids));
    const seen = [];
    x.acts.checker = async (cu, s) => { seen.push(cu.id); return { result: 'failed', to: 'worker', text: '고칠 것: c' }; };
    await Promise.all([x.b.branch.checker.recover('t1'), x.b.branch.checker.recover('t2')]);
    await until(() => x.units('check_fix').length);
    await tick(300);
    assert.deepEqual(seen, [cu1.id]);
    assert.equal(x.b.store.triesOfUnit(cu1.id).length, 1, '되풀이 배정 없음');
    assert.equal(x.evs('checker_spawn').length, 1);
    await until(() => w.texts.some((t) => t.includes('검증 봇이 고칠 것을 보냈다')));
    await x.stop();
    // 3판: 고친 워커의 done ok → 확인 2/2(앞 확인을 안다). 봇은 또 고칠 것 → 상한이라 붙잡힘
    ({ x, lead, w } = await again(ids));
    x.acts.checker = async (cu) => { seen.push(cu.id); return { result: 'failed', to: 'worker', text: '고칠 것: 또' }; };
    commit(wt, 'c.txt', 'c\n');
    const r = await x.U().doneVerb(w, { result: 'ok', text: '고쳤다' });
    assert.equal(r.claimedBy, 'checker'); assert.deepEqual([r.check.round, r.check.rounds], [2, 2]);
    const cu2 = x.b.store.getUnit(r.check.unit);
    assert.equal(cu2.meta.check.prev, cu1.id);
    await until(() => x.toS(lead).some((d) => d.text.startsWith('[Atrium 보드] 확인에서 남은 것')));
    await x.stop();
    // 4판: 붙잡힌 일을 맡긴 세션이 넘긴다 → 병합 일
    ({ x, lead, w } = await again(ids));
    const g = await go(x, lead, { id: cu2.id, why: '다시 켠 뒤 넘김' });
    assert.equal(g.path, 'merge');
    await until(() => x.units('merge').length === 1);
    await until(() => x.workLog(planId).some((l) => l.includes('확인 넘김(다시 켠 뒤 넘김)')));
    await x.stop();
  } finally { store.close(); }
});
test('P506 C8 봇의 살림: 워크스페이스에 하나, 줄 세움, 일 없으면 닫고 보관, 첫 확인 N건 뒤 닫음(다시 확인은 세지 않는다)', async () => {
  // 워커 둘: 봇 하나, 둘째 확인 일은 줄 선다. 끝나면 idle로 닫고 보관
  let x = await board({ dir: repo({ check: ON }) });
  try {
    const lead = x.add('lead'); await x.lane(lead);
    const ws = ['w1', 'w2'].map((n) => { const w = x.worker(n, worktree(x.dir, n), { parent: lead }); x.b.branch.setRelation(lead, w, 'sub', { quiet: true }); return w; });
    let n = 0; x.acts.checker = async () => { n++; await tick(150); return { result: 'ok', text: '통과' }; };
    await Promise.all(ws.map((w) => assign(x, lead, w)));
    await until(() => x.units('merge').length === 2 && x.units('merge').every((u) => u.status === 'done'));
    assert.equal(x.evs('checker_spawn').length, 1, '워크스페이스에 하나');
    const opens = x.evs('unit_open').filter((e) => e.data.origin === 'check');
    assert.deepEqual(opens.map((e) => e.data.held).sort(), [false, true], '둘째는 줄 선다');
    await until(() => x.evs('checker_retire').length);
    assert.equal(x.evs('checker_retire')[0].data.why, 'idle');
    assert.ok(x.b.killed.some((k) => k.name.startsWith('checker') && k.after === 'archive'), '닫고 보관');
    assert.deepEqual(x.b.branch.checker.status().bots, [], '닫힌 봇은 상태에 없다');
  } finally { await x.stop(); }
  // jobs 2: 고칠 것 → 다시 확인(세지 않음) → idle로 닫힘. jobs 1: 통과 한 건 뒤 jobs로 닫힘
  x = await setup({ dir: repo({ check: ON }), checker: { jobs: 2 }, worker: { fix: async (t, s) => { commit(s.cwd, 'b.txt', 'b\n'); } } });
  try {
    const seen = []; x.acts.checker = fixThenPass(x, x.w, seen);
    await assign(x, x.lead, x.w);
    await until(() => x.evs('checker_retire').length);
    assert.equal(seen.length, 2); assert.equal(seen[0].s.sessionId, seen[1].s.sessionId);
    assert.deepEqual([x.evs('checker_retire')[0].data.why, x.evs('checker_retire')[0].data.jobs], ['idle', 1], '다시 확인은 세지 않는다');
  } finally { await x.stop(); }
  x = await setup({ dir: repo({ check: ON }), checker: { jobs: 1 } });
  try {
    x.acts.checker = async () => ({ result: 'ok', text: '통과' });
    await assign(x, x.lead, x.w);
    await until(() => x.evs('checker_retire').length);
    assert.equal(x.evs('checker_retire')[0].data.why, 'jobs');
  } finally { await x.stop(); }
});
test('P506 C9 레인 상태 셋·보기 칸, items 확인 칸, guide checker, 판 API 넷과 실제 조립(Branch → 대기열 차례)', async () => {
  for (const s of ['checking', 'fixing', 'held']) assert.ok(LW.LANE_STATES.includes(s) && LW.LANE_STATE_TEXT[s]);
  const u = (o) => ({ status: 'done', origin: 'prompt', ...o });
  const cu = (st, c) => ({ status: st, meta: { check: c } });
  assert.equal(LW.unitLaneState(u({ status: 'open', origin: 'check_fix' }), null, null), 'fixing');
  assert.equal(LW.unitLaneState(u({ status: 'open' }), null, null), 'assigned');
  assert.equal(LW.unitLaneState(u(), null, cu('open', {})), 'checking');
  assert.equal(LW.unitLaneState(u(), null, cu('done', { held: 'cap' })), 'held');
  assert.equal(LW.unitLaneState(u(), null, cu('done', { held: 'cap', go: { why: 'x' } })), 'reported');
  assert.equal(LW.unitLaneState(u(), { status: 'open' }, cu('done', { verdict: 'pass' })), 'merging');
  assert.equal(LW.unitLaneState(u(), null, cu('failed', { verdict: 'fix' })), 'fixing');
  assert.equal(LW.unitLaneState(u(), null), 'reported', '확인 없는 일은 그대로');
  // 실제 조립 차례(backend.mjs: Branch(곧 Checker)를 대기열보다 먼저 만든다)로 한 바퀴
  const x = await setup({ dir: repo({ check: ON }), realOrder: true });
  const { b, lead, w, planId } = x;
  x.acts.checker = async () => ({ result: 'ok', text: '통과' });
  try {
    const H = C.checkerHandlers(b);
    assert.deepEqual(Object.keys(H).sort(), ['checker.config.set', 'checker.configs', 'checker.status']);
    const cf = await H['checker.configs']();
    assert.deepEqual(cf.map((c) => [c.workspace, c.config, c.source]), [[x.ws.key, { on: true, rounds: 2, guide: null }, '.atrium/check.json']]);
    await assign(x, lead, w);
    await until(() => x.units('merge').length === 1);
    const st = await H['checker.status']({});
    assert.equal(st.bots.length <= 1, true);
    const set = await H['checker.config.set']({ workspace: x.ws.key, patch: { rounds: 3, guide: 'docs/check.md' } });
    assert.deepEqual(set.config, { on: true, rounds: 3, guide: 'docs/check.md' });
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(x.dir, '.atrium', 'check.json'), 'utf8')), { on: true, rounds: 3, guide: 'docs/check.md' });
    await assert.rejects(H['checker.config.set']({ workspace: x.ws.key, patch: { rounds: 9 } }), (e) => e.code === 'bad_request');
    await assert.rejects(H['checker.config.set']({ workspace: x.ws.key, patch: { on: 'yes' } }), (e) => e.code === 'bad_request');
    assert.ok(b.events.some(([e, v]) => e === 'checker.updated' && v.workspace === x.ws.key), 'checker.updated');
    const g = await b.branch.dispatch('guide', lead, { topic: 'checker' });
    assert.ok(g.checker.text.includes('# 검증 봇 안내') && g.checker.on === true && g.checker.rounds === 3 && g.checker.guide === 'docs/check.md');
    for (const want of ['atrium done ok', 'atrium done failed --to worker', 'atrium done failed --to parent', '막을 것', '알려진 틈', '확인 못 한 것', '커밋하지 않는다', '전체 시험 묶음을 돌리지 않는다']) assert.ok(g.checker.text.includes(want), want);
    const it = x.U().items(lead).items.find((r) => r.origin === 'prompt');
    assert.equal(it.check.state, 'pass');
    assert.ok(!('check' in x.U().items(lead).items.find((r) => r.origin === 'check')), '확인 일 자신의 줄에는 check 칸이 없다');
    const v = b.plans.view(b.store.getPlan(planId), { log: 0 });
    assert.deepEqual(v.work['M1.1'].units[0].check, { round: 1, rounds: 2 });
    const bots = (await import(new URL('bots.mjs', NEW_SRC).href)).botsHandlers(b)['bots.status']();
    assert.equal(bots.check.on, 1); assert.equal(bots.check.today.pass, 1);
    const { VERBS } = await import(new URL('cli-contract.mjs', NEW_SRC).href);
    assert.ok(VERBS.find((v) => v.name === 'check')); assert.ok(VERBS.find((v) => v.name === 'done').args.includes('[--to worker|parent]'));
  } finally { await x.stop(); }
  // 판(backend.mjs) 판 API 표에 넷이 있다
  const { Backend } = await import(new URL('backend.mjs', NEW_SRC).href);
  const d = tmp();
  const bk = new Backend({ quietMs: 600000, port: 0, logDir: d, sessionsDir: path.join(d, 'sessions'), claudeJson: path.join(d, 'none.json'), claudeCommand: 'claude', hookTimeoutSec: 2 });
  const names = Object.keys(bk.handlers());
  for (const n of ['checker.status', 'checker.configs', 'checker.config.set', 'bots.status']) assert.ok(names.includes(n), n);
});
test('P506 C10 비용: --item 없는 done은 check.json을 읽지 않고 확인 일 조회가 없다, 끈 저장소의 --item done은 파일 읽기 한 번, 레인 보기는 색인 있는 조회 하나를 더한다', async () => {
  const spy = (x) => { const sqls = []; const orig = x.store.st.bind(x.store); x.store.st = (q) => { sqls.push(q); return orig(q); }; return sqls; };
  const reads = []; const ofs = fs.readFileSync;
  fs.readFileSync = function (p, ...a) { if (String(p).replace(/\\/g, '/').endsWith('.atrium/check.json')) reads.push(String(p)); return ofs.call(this, p, ...a); };
  try {
    for (const [name, o, item, want] of [['켠 저장소 --item 없음', { check: ON }, false, 0], ['끈 저장소 --item', null, true, 1]]) {
      const x = await setup({ dir: repo({ check: o }) });
      try {
        x.w.onText = async () => {};
        await assign(x, x.lead, x.w, item ? {} : { items: undefined });
        await until(() => x.w.texts.length);
        await until(() => x.b.summary(x.w).state === 'ready');
        const sqls = spy(x); reads.length = 0;
        await x.U().doneVerb(x.w, { result: 'ok', text: '끝' });
        assert.equal(reads.length, want, name + ': check.json 읽기');
        const cq = [...new Set(sqls.filter((q) => /'check'|'check_fix'/.test(q)))];
        if (!item) assert.deepEqual(cq, [], name + ': 확인 일 조회 없음');
        else for (const q of cq) assert.ok(q.includes("WHERE source_unit = ? AND origin = 'check'") || q.includes("origin = 'check' AND source_unit IN (SELECT unit_id FROM unit_lanes WHERE plan_id = ?)"), name + ': 레인 상태를 세는 색인 조회만(아래 EXPLAIN): ' + q);
        assert.equal(x.units('check').length, 0);
      } finally { await x.stop(); }
    }
  } finally { fs.readFileSync = ofs; }
  // 레인 보기: 확인 일 조회 하나(색인)
  const x = await setup({ dir: repo({ check: ON }) });
  try {
    x.acts.checker = async () => ({ result: 'ok', text: '통과' });
    await assign(x, x.lead, x.w);
    await until(() => x.units('merge').length === 1);
    const r = x.b.store.getPlan(x.planId);
    let sqls = spy(x); x.b.branch.units.lanes.viewOf(r); const withC = sqls.length; const q = sqls.filter((s) => /origin = 'check'/.test(s));
    const ck = x.b.checker; x.b.checker = null; sqls.length = 0; x.b.branch.units.lanes.viewOf(r); const without = sqls.length; x.b.checker = ck;
    assert.equal(withC - without, 1, '레인 보기는 조회 하나를 더한다');
    assert.equal(q.length, 1);
    const db = x.b.store.db;
    const plans = [q[0], ...['checkUnitOf', 'openCheckUnits', 'unassignedCheckUnits', 'openFixUnits', 'checkUnitsClosedSince', 'checkUnitsOfChild', 'checkUnitsOfFirst'].map((f) => { sqls = spy(x); try { x.store[f]('x'); } catch {} return sqls.find((s) => /work_units/.test(s)); })];
    for (const s of plans) {
      const p = db.prepare('EXPLAIN QUERY PLAN ' + s).all(...Array((s.match(/\?/g) || []).length).fill('x')).map((r) => r.detail).join(' | ');
      assert.ok(!/SCAN work_units(?! USING)/.test(p) && /USING (COVERING )?INDEX|PRIMARY KEY/.test(p), s + ' → ' + p);
    }
  } finally { await x.stop(); }
});

// ---------- C4: 끈 저장소·--item 없는 일·--no-check·봇 자신의 done(병합 봇)은 고치기 전과 같다 ----------
const C4_KINDS = ['off-item', 'on-noitem', 'on-nocheck'];
const C4_FIXTURE = path.join(HERE, 'fixtures', 'p506-before.json');
function normC4(s, dir, names) {
  let t = String(s);
  for (const d of [dir, slashP(dir), dir.split(path.sep).join('\\\\')]) t = t.split(d).join('<DIR>').split(d.toLowerCase()).join('<DIR>');
  for (const [id, n] of names) t = t.split(id).join(n);
  return t.replace(/\bu[0-9a-f]{6}\b/g, 'uX').replace(/\bt[0-9a-f]{8}\b/g, 'tX').replace(/\b[0-9a-f]{7,40}\b/g, 'H') /* 해시와 전달 ID(d+16진)를 같은 H로: 'd'로 시작하는 해시가 있어 차례가 중요하다 */.replace(/\b1\d{12}\b/g, 'T').replace(/("ms":)\d+/g, '$10').replace(/merger-[a-z0-9_-]+/g, 'merger-X').replace(/("chars":)\d+/g, '$1C'); // 봇 이름에는 시험 폴더 이름이 든다. 글자 수는 임시 폴더 길이를 따른다(글 자체는 일 표에서 견준다)
}
async function c4Scenario(m, kind) {
  const dir = repo({ check: kind === 'off-item' ? null : ON });
  const x = await board({ m, dir });
  try {
    const lead = x.add('lead'); const planId = await x.lane(lead);
    const wt = worktree(dir, 'w1'); const w = x.worker('w1', wt, { parent: lead });
    x.b.branch.setRelation(lead, w, 'sub', { quiet: true });
    await x.b.branch.verbs.prompt(lead, { name: 'w1', text: 'w1의 일: 고쳐라', ...(kind !== 'on-noitem' ? { items: ['M1.1'] } : {}), ...(kind === 'on-nocheck' ? { noCheck: true } : {}) });
    await until(() => x.units('merge').length === 1 && x.units('merge')[0].status === 'done');
    await until(() => x.evs('merger_retire').length && x.toS(lead).some((d) => d.text.includes('병합 정리')));
    await tick(300);
    const names = new Map(x.store.db.prepare('SELECT session_id, name FROM sessions').all().map((r) => [r.session_id, '@' + r.name]));
    const N = (v) => normC4(typeof v === 'string' ? v : JSON.stringify(v), dir, names);
    const strip = (meta) => { if (!meta) return meta; const { noCheck, ...rest } = meta; return Object.keys(rest).length ? rest : null; }; // --no-check는 일 단위 meta에 남는다(지금 코드만)
    const units = x.units().map((u) => N({ origin: u.origin, status: u.status, from: u.from, to: u.to, spec: u.spec, meta: strip(u.meta), source: u.source ? 'S' : null })).sort();
    const tries = x.store.db.prepare('SELECT t.*, u.origin FROM unit_tries t JOIN work_units u ON u.id = t.unit_id').all().map((r) => N({ origin: r.origin, header: r.header, result: r.result, claimedBy: r.claimed_by, stop: r.stop_reason, doneText: r.done_text, notice: r.notice_delivery_id ? 'D' : null })).sort();
    const events = x.store.db.prepare('SELECT kind, data FROM events').all().filter((e) => /^(unit_|merge|lane_|check|discard)/.test(e.kind)).map((e) => N(e.kind + ' ' + e.data)).sort();
    return { header: N(w.texts[0]), lead: x.toS(lead).map((d) => N(d.text)).sort(), units, tries, events, log: x.workLog(planId).map(N) };
  } finally { await x.stop(); }
}
test('P506 C4 끈 저장소·--item 없는 일·--no-check·병합 봇의 done: 머리·전달 글·일 표·시도·이벤트·레인 기록이 고치기 전과 바이트로 같다', async () => {
  if (process.env.P506_GEN) { // 고치기 전 코드로 뽑는다(옛 backend/src 폴더)
    const old = await mods(pathToFileURL(path.resolve(process.env.P506_GEN) + path.sep));
    const out = {}; for (const k of C4_KINDS) out[k] = await c4Scenario(old, k);
    fs.mkdirSync(path.dirname(C4_FIXTURE), { recursive: true }); fs.writeFileSync(C4_FIXTURE, JSON.stringify(out, null, 1) + '\n');
    return;
  }
  const before = JSON.parse(fs.readFileSync(C4_FIXTURE, 'utf8'));
  for (const k of C4_KINDS) {
    const now = await c4Scenario(M, k);
    assert.ok(!now.events.some((e) => /^check/.test(e)), k + ': 확인 이벤트 없음');
    for (const f of Object.keys(before[k])) assert.deepEqual(now[f], before[k][f], k + ' ' + f);
  }
});

// ---------- 리드 확인 2(ready 1): 막을 것 A1~A3과 짧은 목록 ----------
function worktreeBare(dir, name) { const wt = path.join(dir, '.claude', 'worktrees', name); G(dir, 'worktree', 'add', '-q', '-b', 'worktree-' + name, wt, 'dev'); return wt; } // 커밋 없는 워크트리(병합할 것이 없어 부모에게 보고)
const doneTexts = (x, lead) => x.toS(lead).filter((d) => d.text.includes('을 닫았다')).map((d) => d.text);
test('P506 A1(a) 같은 끝 커밋이라도 다른 일(다른 항목)은 따로 확인한다(삼키지도 건너뛰지도 않는다), 봇은 새 커밋이 없다는 줄을 받는다', async () => {
  const x = await board({ dir: repo({ check: ON }) });
  const lead = x.add('lead'); await x.lane(lead);
  const wt = worktreeBare(x.dir, 'w1'); const w = x.worker('w1', wt, { parent: lead });
  x.b.branch.setRelation(lead, w, 'sub', { quiet: true });
  const seen = []; x.acts.checker = async (cu, s, t) => { seen.push(t); return { result: 'ok', text: '통과' }; };
  try {
    await assign(x, lead, w);
    await until(() => doneTexts(x, lead).length === 1);
    await until(() => x.b.summary(w).state === 'ready' || w.rt.sleep);
    await x.b.branch.verbs.prompt(lead, { name: 'w1', text: '둘째 일', items: ['M1.2'] });
    await until(() => doneTexts(x, lead).length === 2);
    const [c1, c2] = x.units('check');
    assert.equal(seen.length, 2, '둘째 일도 봇이 본다'); assert.equal(x.units('check').length, 2);
    assert.equal(c2.meta.check.sameTip, c1.id);
    assert.ok(seen[1].includes('이 끝 커밋은 확인 ' + c1.id + ' 뒤로 새 커밋이 없다'), '봇에게 알린다');
    assert.ok(!doneTexts(x, lead)[1].includes('이미 확인을 통과했다'));
    assert.match(doneTexts(x, lead)[1], /확인 통과\(확인 1\/2\)/);
  } finally { await x.stop(); }
});
test('P506 A1(b) 통과 뒤 병합이 실패해 다시 맡긴 일의 done ok(같은 끝 커밋)는 새 병합 일로 간다', async () => {
  const x = await setup({ dir: repo({ check: ON }) });
  const { lead, w } = x;
  let n = 0; x.acts.checker = async () => { n++; return { result: 'ok', text: '통과' }; };
  x.acts.merger = async () => ['failed', '못 합침: 충돌'];
  try {
    await assign(x, lead, w);
    await until(() => x.units('merge').length === 1 && x.units('merge')[0].status === 'failed');
    await until(() => x.toS(lead).some((d) => d.text.includes('합치지 못했거나')));
    x.acts.merger = async (u) => { G(x.dir, 'merge', '--no-ff', '-q', '-m', 'm', u.meta.branch); return ['ok', '합침 ' + G(x.dir, 'rev-parse', 'HEAD')]; };
    await x.b.branch.verbs.prompt(lead, { name: 'w1', text: '다시 맡김', items: ['M1.1'] });
    await until(() => x.units('merge').length === 2);
    assert.equal(n, 1, '봇은 다시 보지 않는다');
    const mu = x.units('merge')[1];
    assert.equal(mu.source, x.units('prompt')[1].id);
    assert.ok(mu.spec.includes('이 끝 커밋은 이미 확인을 통과했다(확인 일 ' + x.units('check')[0].id + ')'), '병합 일 글에 한 줄');
    await until(() => x.units('merge')[1].status === 'done');
  } finally { await x.stop(); }
});
test('P506 A1 같은 일은 자기 확인이 열린 동안 흡수(dup), 같은 끝 커밋의 다른 일은 열린 확인 뒤에 줄 선다(따로 확인)', async () => {
  const x = await board({ dir: repo({ check: ON }) });
  const lead = x.add('lead'); await x.lane(lead);
  const wt = worktreeBare(x.dir, 'w1'); const w = x.worker('w1', wt, { parent: lead });
  x.b.branch.setRelation(lead, w, 'sub', { quiet: true });
  let release; const gate = new Promise((r) => { release = r; }); let n = 0;
  x.acts.checker = async () => { n++; if (n === 1) await gate; return { result: 'ok', text: '통과' }; };
  try {
    await assign(x, lead, w);
    await until(() => n === 1);
    await until(() => x.b.summary(w).state === 'ready' || w.rt.sleep);
    await x.b.branch.verbs.prompt(lead, { name: 'w1', text: '둘째 일', items: ['M1.2'] });
    await until(() => x.units('check').length === 2);
    const [c1, c2] = x.units('check');
    assert.ok(c2.to, '봇에게 줄 선다'); assert.equal(x.evs('unit_open').filter((e) => e.data.origin === 'check')[1].data.held, true);
    const ck = x.b.branch.checker;
    const again = ck.take({ route: true, ws: x.ws.key, root: x.dir, cfg: C.readCheckConfig(x.dir), round: 1, rounds: 2, links: x.store.unitLanes(c1.source), git: null, merge: null }, w, x.store.getUnit(c1.source), '또');
    assert.deepEqual([again.dup, again.unit], [true, c1.id], '같은 일은 흡수');
    release();
    await until(() => doneTexts(x, lead).length === 2);
    assert.equal(n, 2, '둘 다 봇이 봤다');
  } finally { await x.stop(); }
});
test('P506 A2 봇이 done ok를 두 번 쳐도 들어가지 않은 줄 선 확인은 닫히지 않는다', async () => {
  const x = await board({ dir: repo({ check: ON }) });
  try {
    const lead = x.add('lead'); await x.lane(lead);
    const ws = ['w1', 'w2'].map((n) => { const w = x.worker(n, worktree(x.dir, n), { parent: lead }); x.b.branch.setRelation(lead, w, 'sub', { quiet: true }); return w; });
    let first = true; let second = null;
    x.acts.checker = async (cu, s) => {
      if (!first) return { result: 'ok', text: '통과' };
      first = false;
      await until(() => x.units('check').length === 2);
      await x.U().doneVerb(s, { result: 'ok', text: '통과 A' });
      second = await x.U().doneVerb(s, { result: 'ok', text: '통과 A(다시)' }).catch((e) => e);
      return null;
    };
    await Promise.all(ws.map((w) => assign(x, lead, w)));
    await until(() => second);
    assert.equal(second.code, 'not_delivered'); assert.match(second.message, /글이 아직 너에게 들어가지 않았다/);
    const [a, b2] = x.units('check');
    assert.equal(x.store.getUnit(b2.id).meta.check.verdict, null, '둘째 확인은 닫히지 않았다');
    await until(() => x.store.getUnit(b2.id).status === 'done'); // 들어간 뒤 봇이 보고 닫는다
    assert.equal(x.units('merge').length, 2);
    void a;
  } finally { await x.stop(); }
});
test('P506 A3 기다리는 부모(prompt --wait, atrium wait)는 통과 전에 값을 받지 않는다: checking과 한 줄, 보고는 통과하면 대기열로', async () => {
  const x = await setup({ dir: repo({ check: ON }) });
  const { b, lead, w } = x;
  let release; const gate = new Promise((r) => { release = r; });
  x.acts.checker = async () => { await gate; return { result: 'ok', text: '통과' }; };
  try {
    const r = (await b.branch.verbs.prompt(lead, { name: 'w1', text: 'w1의 일', items: ['M1.1'], wait: true, timeoutMs: 20000 })).turn;
    assert.equal(r.status, 'checking'); assert.equal(r.answer, null);
    assert.equal(r.unit.result, null); assert.equal(r.unit.text, null); assert.equal(r.unit.line, '검증 봇이 확인 중이다: 통과하면 보고가 온다.');
    const r2 = await b.branch.verbs.wait(lead, { name: 'w1', timeoutMs: 2000 });
    assert.equal(r2.status, 'checking'); assert.equal(r2.answer, null); assert.equal(r2.unit.result, null);
    assert.ok(!x.toS(lead).some((d) => d.text.includes('을 닫았다')));
    release();
    await until(() => x.units('merge').length === 1);
    // 붙잡힘: 그 까닭
    const y = await setup({ dir: repo({ check: { on: true, rounds: 1 } }) });
    try {
      y.acts.checker = async () => ({ result: 'failed', text: '결정 필요: 범위' });
      await assign(y, y.lead, y.w);
      await until(() => y.units('check')[0] && y.units('check')[0].meta.check.held);
      const r3 = await y.b.branch.verbs.wait(y.lead, { name: 'w1', timeoutMs: 2000 });
      assert.equal(r3.status, 'checking'); assert.match(r3.unit.line, /검증 봇이 붙잡았다\(결정 필요\)/);
    } finally { await y.stop(); }
  } finally { await x.stop(); }
});
test('P506 짧은 1 맡긴 세션이 닫혔거나 관리자가 아니면 붙잡힘 글은 지금 레인 관리자에게, check go도 관리자가. 관리자도 없으면 관리자 없음 카드에 붙잡힌 일', async () => {
  const x = await board({ dir: repo({ check: ON }) });
  try {
    const lead = x.add('lead'); await x.lane(lead);
    const sub = x.add('sub'); x.b.branch.setRelation(lead, sub, 'sub', { quiet: true });
    const w = x.worker('w1', worktree(x.dir, 'w1'), { parent: sub }); x.b.branch.setRelation(sub, w, 'sub', { quiet: true });
    x.acts.checker = async () => ({ result: 'failed', to: 'parent', text: '결정 필요' });
    await x.b.branch.verbs.prompt(sub, { name: 'w1', text: '일', items: ['M1.1'], plan: '개편' });
    await until(() => x.toS(lead).some((d) => d.text.includes('정할 것이 있다고 했다')));
    assert.ok(!x.toS(sub).some((d) => d.text.includes('정할 것이 있다고 했다')), '맡긴 세션(관리자 아님)은 받지 않는다');
    const cu = x.units('check')[0];
    assert.equal(cu.meta.check.heldTo, lead.sessionId);
    const r = await go(x, lead, { id: cu.id, why: '관리자가 넘김' });
    assert.equal(r.path, 'merge');
    // 관리자가 없으면 카드에
    const card = C.heldText; void card;
    const { laneCardText } = await import(new URL('lane-drive.mjs', NEW_SRC).href);
    assert.match(laneCardText({ why: 'orphan', no: 1, name: '개편', owner: 'lead', open: 2, held: 1 }, 'ko'), /검증 봇이 붙잡은 일 1개가 결정을 기다립니다/);
    assert.doesNotMatch(laneCardText({ why: 'orphan', no: 1, name: '개편', owner: 'lead', open: 2 }, 'ko'), /붙잡은/);
  } finally { await x.stop(); }
});
test('P506 짧은 1 관리자 없음 카드는 레인의 붙잡힌 확인 수를 센다', async () => {
  const x = await setup({ dir: repo({ check: ON }) });
  x.acts.checker = async () => ({ result: 'failed', text: '결정 필요' });
  try {
    await assign(x, x.lead, x.w);
    await until(() => x.units('check')[0] && x.units('check')[0].meta.check.held);
    assert.equal(x.b.branch.checker.heldOfLane(x.planId), 1);
    const card = x.b.laneDrive.makeCard(x.store.getPlan(x.planId), 'orphan');
    assert.equal(card.guard.held, 1);
  } finally { await x.stop(); }
});
test('P506 짧은 2 확인 2/2에서 붙잡혔으면 처음 일 ID로 check go가 그 마지막 확인을 넘긴다', async () => {
  const x = await setup({ dir: repo({ check: ON }), worker: { fix: async (t, s) => { commit(s.cwd, 'b.txt', 'b\n'); } } });
  x.acts.checker = async (cu) => (cu.meta.check.round === 1 ? { result: 'failed', to: 'worker', text: '고칠 것' } : { result: 'failed', to: 'parent', text: '결정 필요' });
  try {
    await assign(x, x.lead, x.w);
    await until(() => x.units('check').length === 2 && x.units('check')[1].meta.check.held);
    const first = x.units('prompt')[0];
    const r = await go(x, x.lead, { id: first.id, why: '넘긴다' });
    assert.equal(r.unit, x.units('check')[1].id);
    await until(() => x.units('merge').length === 1);
  } finally { await x.stop(); }
});
test('P506 짧은 3 고칠 것이 다시 확인 없이 끝나면(실패로 닫음·워커 닫힘·고치는 동안 꺼짐) 봇이 닫히고, 꺼짐이면 부모에게 한 줄', async () => {
  for (const kind of ['failed', 'closed', 'off']) {
    const x = await setup({ dir: repo({ check: ON }) });
    try {
      x.acts.checker = async () => ({ result: 'failed', to: 'worker', text: '고칠 것' });
      x.w.onText = async (t, s) => {
        if (!t.includes('맡긴 일 u')) return;
        if (!t.includes('검증 봇이 고칠 것을 보냈다')) return void (await x.U().doneVerb(s, { result: 'ok', text: '끝' }));
        if (kind === 'failed') await x.U().doneVerb(s, { result: 'failed', text: '못 고침' });
        if (kind === 'closed') setTimeout(() => x.b.closeSession(s, 'user'), 50);
        if (kind === 'off') { fs.writeFileSync(path.join(x.dir, '.atrium', 'check.json'), '{ "on": false }'); commit(s.cwd, 'b.txt', 'b\n'); await x.U().doneVerb(s, { result: 'ok', text: '고쳤다' }); }
      };
      await assign(x, x.lead, x.w);
      await until(() => x.evs('checker_retire').length);
      assert.equal(x.evs('checker_retire')[0].data.why, 'idle', kind);
      if (kind === 'off') {
        await until(() => x.units('merge').length === 1);
        await until(() => x.toS(x.lead).some((d) => d.text.startsWith('[Atrium 보드] 이 저장소에서 검증 봇이 꺼져 다시 확인(확인 1/2 다음)을 건너뛰었다')));
      }
    } finally { await x.stop(); }
  }
});
test('P506 짧은 4·5 PowerShell 규칙, 판이 터미널 서버에 붙으면 저절로 recover, stop()이 터미널 기다림을 끝낸다', async () => {
  const { ATRIUM_ALLOW } = await import(new URL('branch.mjs', NEW_SRC).href);
  assert.ok(ATRIUM_ALLOW.includes('PowerShell(atrium check *)') && ATRIUM_ALLOW.includes('Bash(atrium check *)'));
  // 연결 끊김 → 확인 일은 맡은 봇 없이 남고, 'connected'가 오면 판이 스스로 넣는다(손으로 recover를 부르지 않는다)
  const x = await setup({ dir: repo({ check: ON }) });
  x.acts.checker = async () => ({ result: 'ok', text: '통과' });
  try {
    x.b.adapter.connected = false;
    await assign(x, x.lead, x.w);
    await until(() => x.evs('checker_wait_terminal').length);
    assert.equal(x.units('check')[0].to, '');
    x.b.adapter.connected = true; x.b.adapter.emit('connected');
    await until(() => x.units('merge').length === 1);
  } finally { await x.stop(); }
  // stop(): 120초 기다림이 곧바로 끝나고 타이머가 남지 않는다
  const y = await setup({ dir: repo({ check: ON }), checker: { termWaitMs: 120000 } });
  try {
    y.b.adapter.connected = false;
    await assign(y, y.lead, y.w);
    await until(() => y.b.branch.checker.termWaits.size === 1);
    const t = [...y.b.branch.checker.termWaits.keys()][0];
    assert.equal(t.hasRef(), false, 'unref');
    const t0 = Date.now(); y.b.branch.checker.stop();
    await until(() => y.b.branch.checker.spawning.size === 0);
    assert.ok(Date.now() - t0 < 2000); assert.equal(y.b.branch.checker.termWaits.size, 0);
    y.b.adapter.emit('connected'); await tick(100); assert.equal(y.b.branch.checker._recoverT, null, '멈춘 뒤에는 다시 보지 않는다');
  } finally { await y.stop(); }
});

// ---------- 짧은 5: bin/atrium-child.mjs의 check go·done --to·guide checker ----------
import http from 'node:http';
import { execFile } from 'node:child_process';
function serve(b) { const srv = http.createServer((req, res) => { if (!b.branch.handleHttp(req, res)) { res.writeHead(404); res.end(); } }); return new Promise((r) => srv.listen(0, '127.0.0.1', () => { b.cfg.port = srv.address().port; r(srv); })); }
function runCli(args, env) {
  return new Promise((resolve) => {
    const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(MTASK_|ATRIUM_|HERDR_|HC_)/.test(k)));
    execFile(process.execPath, [path.join(HERE, '..', 'bin', 'atrium-child.mjs'), ...args], { env: { ...clean, ...env }, timeout: 30000 }, (err, stdout, stderr) => resolve({ code: err ? err.code : 0, stdout, stderr }));
  });
}
const envOf = (b, s) => ({ ATRIUM_PORT: String(b.cfg.port), ATRIUM_SESSION_ID: s.sessionId, ATRIUM_SESSION_TOKEN: b.branch.token(s.sessionId), ATRIUM_TERMINAL_SESSION: b.cfg.terminalSession });
test('P506 짧은 5 CLI: atrium guide checker, check go(--why 없음·붙잡히지 않음·넘김), done --to(잘못된 값·보통 일)', async () => {
  const x = await setup({ dir: repo({ check: ON }) });
  const srv = await serve(x.b);
  x.acts.checker = async () => ({ result: 'failed', to: 'parent', text: '결정 필요' });
  try {
    const g = await runCli(['guide', 'checker'], envOf(x.b, x.lead));
    assert.equal(g.code, 0); assert.match(g.stdout, /# 검증 봇 안내/); assert.match(g.stdout, /이 프로젝트의 검증 봇: 켜짐\(\.atrium\/check\.json, 확인 상한 2번\)/);
    assert.equal((await runCli(['check', 'go', 'u000000'], envOf(x.b, x.lead))).code, 2, '--why 없음');
    assert.equal((await runCli(['check', 'stop', 'u1', '--why', 'x'], envOf(x.b, x.lead))).code, 2, 'go 말고는 없다');
    // 보통 일의 done --to는 판이 거절(2), 잘못된 값은 CLI가 거절(2)
    x.w.onText = async () => {};
    await assign(x, x.lead, x.w);
    await until(() => x.w.texts.length && x.b.summary(x.w).state === 'ready');
    const bad = await runCli(['done', 'failed', '못함', '--to', 'everyone'], envOf(x.b, x.w)); assert.equal(bad.code, 2); assert.match(bad.stderr, /--to는 worker 또는 parent다/);
    const nb = await runCli(['done', 'failed', '못함', '--to', 'worker'], envOf(x.b, x.w)); assert.equal(nb.code, 2); assert.match(nb.stderr, /확인 일에서만/);
    const ok = await runCli(['done', 'ok', '끝냄'], envOf(x.b, x.w)); assert.equal(ok.code, 0); assert.match(ok.stdout, /보드가 결과를 검증 봇(?: @checker-\S+)?에게 확인 일로 맡겼다\(일 u[0-9a-f]+, 확인 1\/2\)/); assert.doesNotMatch(ok.stdout, /봇 에게/);
    await until(() => x.units('check')[0] && x.units('check')[0].meta.check.held);
    const cu = x.units('check')[0];
    const it = await runCli(['items'], envOf(x.b, x.lead)); assert.match(it.stdout, /확인: 붙잡힘\(결정 필요, atrium check go /);
    const gone = await runCli(['check', 'go', cu.id, '--why', '넘긴다'], envOf(x.b, x.lead));
    assert.equal(gone.code, 0, gone.stderr); assert.match(gone.stdout, new RegExp('붙잡힌 확인 ' + cu.id + '\\(일 \\S+\\)을 원래 길로 보냈다: 병합을 merger에게 맡겼다'));
    const again = await runCli(['check', 'go', cu.id, '--why', '또'], envOf(x.b, x.lead)); assert.equal(again.code, 1); assert.match(again.stderr, /not_held/);
  } finally { srv.close(); await x.stop(); }
});

test('P506 A2 hook 없는 봇(Codex)이 글을 받자마자 닫아도(전달 sent, 제출 확인 전) not_delivered가 아니다: 실제 대기열의 상태 차례', async () => {
  const x = await setup({ dir: repo({ check: ON }), settings: { mergerMode: 'on', checkerKind: 'codex' } });
  const st = [];
  try {
    const on0 = x.b.onSpawn;
    x.b.onSpawn = (s, p) => {
      on0(s, p);
      if (!s.name.startsWith('checker')) return;
      // 판이 일하는 것을 보기 전에(터미널 working 전) 글을 읽고 곧바로 닫는 봇: 대기열은 sent(제출 확인 전)
      s.agent = async (text) => {
        s.texts.push(text);
        const tr = x.store.openTryOf(s.sessionId);
        st.push(x.store.getDelivery(tr.deliveryId).status);
        s.out = await x.U().doneVerb(s, { result: 'ok', text: '통과' }).catch((e) => e);
        x.m.applyTermStatus(s.rt, 'working'); x.b.queue.onAgentWorking(s.sessionId); x.b.broadcastSession(s);
        setTimeout(() => { x.m.applyTermStatus(s.rt, 'idle'); x.b.broadcastSession(s); }, 20);
      };
    };
    await assign(x, x.lead, x.w);
    await until(() => x.units('merge').length === 1);
    assert.equal(x.b.spawned.find((p) => p.name.startsWith('checker')).kind, 'codex');
    assert.equal(st[0], 'sent', '제출 확인 전에 닫았다');
    assert.equal(x.units('check')[0].meta.check.verdict, 'pass');
  } finally { await x.stop(); }
});
