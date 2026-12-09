// P510 단위 시험: 지시서 기록·보고 합치기(merger 문턱)·검증 봇 걷기(레인 개편 M4.3, 지시 lane-rework p510-merger-gate.md).
// 진짜 저장소·전달 대기열·Branch와 진짜 git 저장소(합칠 브랜치 dev, 워커 워크트리), 가짜 에이전트·잠재우기·끄기·띄우기(p267·p506 시험의 틀). herdr·hc와 claude 없이 돈다.
// C2는 고치기 전 코드(dev 7f5e33e4 = v0.3.0-dev.4)에서 같은 시나리오로 뽑은 결과(test/fixtures/p510-before.json)와 견준다. 다시 뽑기: P510_GEN=<옛 backend/src 폴더> node --test test/p510.test.mjs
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
const tmp = (p = 'mtask-p510-') => fs.mkdtempSync(path.join(os.tmpdir(), p));
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const G = (dir, ...a) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...a], { encoding: 'utf8', windowsHide: true }).trim();

async function mods(base = NEW_SRC) {
  const m = (f) => import(new URL(f, base).href);
  const [st, sta, gi, dq, br] = await Promise.all([m('store.mjs'), m('state.mjs'), m('git.mjs'), m('delivery.mjs'), m('branch.mjs')]);
  return { Store: st.Store, newRuntime: sta.newRuntime, applyHook: sta.applyHook, applyTermStatus: sta.applyTermStatus, deriveState: sta.deriveState, workspaceOf: gi.workspaceOf, DeliveryQueue: dq.DeliveryQueue, Branch: br.Branch };
}
const M = await mods();
const MG = await import(new URL('merger.mjs', NEW_SRC).href);
const M2 = await import(new URL('work-units.mjs', NEW_SRC).href);
const LW = await import(new URL('lane-work.mjs', NEW_SRC).href);

// ---------- 시험 저장소: dev가 본 체크아웃에 걸려 있다. 워커마다 워크트리와 커밋 ----------
function repo({ merge = null, check = null } = {}) {
  const dir = tmp();
  G(dir, 'init', '-q', '-b', 'dev');
  fs.writeFileSync(path.join(dir, 'a.txt'), 'a\n');
  G(dir, 'add', '.'); G(dir, 'commit', '-q', '-m', 'init');
  fs.mkdirSync(path.join(dir, '.atrium'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.atrium', 'docs.json'), '{ "off": true }\n');
  fs.appendFileSync(path.join(dir, '.git', 'info', 'exclude'), '\n/.atrium/\n');
  if (merge) fs.writeFileSync(path.join(dir, '.atrium', 'merge.json'), JSON.stringify(merge));
  if (check) fs.writeFileSync(path.join(dir, '.atrium', 'check.json'), JSON.stringify(check)); // 걷은 검증 봇의 옛 파일(읽지 않는다)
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
async function board({ m = M, dir = repo(), settings = { mergerMode: 'on', language: 'ko' }, // P421: 옛 한국어 글(7f5e33e4 바이트 비교 포함)은 한국어 판
   spawnFail = null, kinds = null, realOrder = false, store: store0 = null } = {}) {
  const store = store0 || new m.Store(path.join(tmp('mtask-p510db-'), 'board.db'));
  const ws = await m.workspaceOf(dir);
  try { store.insertWorkspace({ ...ws, createdAt: 1 }); } catch {}
  const cfg = { profile: 'dev', terminalSession: 'atrium-dev-p510test', port: 0, dataDir: dir, sessionsDir: path.join(dir, 'sessions'), inputQuietMs: 3000, submitConfirmMs: 3000, deliveryMaxWaitMs: 60000, submitRetries: 0 };
  const events = [];
  const adapter = Object.assign(new EventEmitter(), { backend: 'hc', connected: true, readScreen: async () => '', agentKinds: async () => kinds || [{ kind: 'claude' }, { kind: 'codex' }] });
  const b = {
    features: { settings: { get: () => ({ language: 'ko' }) } }, // P513: 옛 한국어 단언은 ko 판으로(en 단언은 p513 시험)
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
  const opts = { readyWaitMs: 30, submitWaitMs: 10, noticeBatchMs: 20, verbs: { pollMs: 15, settleMs: 800, turnGraceMs: 300, answerGraceMs: 200 }, merger: { landDefault: 'merger', settings: () => settings, sleepDelayMs: 10 } };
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
  // merger 행동: 병합 일을 받으면 acts.merger(u, x, t) → [result, text, to?]. 기본은 진짜 git merge
  const acts = { merger: async (u) => { G(dir, 'merge', '--no-ff', '-q', '-m', 'merge ' + u.meta.branch, u.meta.branch); return ['ok', '합침 ' + G(dir, 'rev-parse', 'HEAD')]; } };
  b.onSpawn = (s) => {
    if (s.name.startsWith('merger')) s.onText = async (t, x) => {
      const mm = /합치는 일 (u[0-9a-f]+)/.exec(t); if (!mm) return;
      const u = store.getUnit(mm[1]); x.jobs = x.jobs || []; x.jobs.push(t);
      const r = await acts.merger(u, x, t); if (!r) return;
      x.mergeOut = x.mergeOut || []; try { x.mergeOut.push(await U().doneVerb(x, { result: r[0], text: r[1], ...(r[2] ? { to: r[2] } : {}) })); } catch (e) { x.err = e; }
    };
  };
  // 워커: 일 머리를 받으면 done ok(fix: 고칠 것 일이면 커밋하고 닫는다)
  const worker = (name, wt, { parent, text = null, fix = null, ...extra } = {}) => add(name, { cwd: wt, parentSessionId: parent.sessionId, ...extra, onText: async (t, s) => {
    if (!t.includes('맡긴 일 u')) return;
    if (t.includes('merger가 고칠 것을 보냈다')) { s.fixes = (s.fixes || 0) + 1; if (fix) await fix(t, s); else commit(wt, name + '-fix' + s.fixes + '.txt', 'fix\n'); }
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
  const merger = () => [...b.sessions.values()].find((s) => s.name.startsWith('merger'));
  const stop = async () => { b.stopped = true; b.queue.stop(); b.branch.notices.stop(); U().stops.stop(); if (b.laneDrive) b.laneDrive.stop(); await tick(200); if (!store0) store.close(); };
  return { b, m, dir, ws, store, add, worker, plan, lane, toS, units, workLog, evs, merger, acts, U, stop, settings, mkQueue };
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
const REVIEW = { review: true };

const slashP = (p) => path.resolve(p).split(path.sep).join('/');


const doneTexts = (x, lead) => x.toS(lead).filter((d) => d.text.includes('을 닫았다')).map((d) => d.text);
const mergeDone = (x, n = 1) => until(() => x.units('merge').filter((u) => u.status === 'done').length >= n, { timeoutMs: 15000 });

// ---------- C1 지시서 기록 ----------
test('P510 C1 --brief: 주 체크아웃 .atrium/briefs/<워커>-<일>/로 복사, 원본을 고치거나 워크트리를 지워도 사본은 그대로, 덧붙인 지시는 followups.md에 차례로, 다시 준 지시서는 -2', async () => {
  const x = await setup({ dir: repo() });
  const { lead, w, wt } = x;
  w.noDone = true;
  try {
    const src = path.join(wt, 'brief.md'); fs.writeFileSync(src, '# 지시\n가를 한다\n'); // 워커 워크트리 안(주 체크아웃 아래)
    await assign(x, lead, w, { brief: src });
    await until(() => w.texts.length === 1);
    const u = x.units('prompt')[0];
    const b = u.meta.brief;
    assert.equal(b.dir.toLowerCase(), slashP(path.join(x.dir, '.atrium', 'briefs', 'w1-' + u.id)).toLowerCase());
    assert.deepEqual(b.files.map((f) => f.name), ['brief.md']); assert.equal(b.followups, 0); assert.ok(!b.files[0].auto);
    fs.writeFileSync(src, '고친 원본\n');
    assert.equal(fs.readFileSync(path.join(b.dir, 'brief.md'), 'utf8'), '# 지시\n가를 한다\n', '원본을 고쳐도 사본은 맡긴 때 것');
    await x.b.branch.verbs.prompt(lead, { name: 'w1', text: 'go: 그대로 해라' });
    await x.b.branch.verbs.prompt(lead, { name: 'w1', text: '하나 더: 시험도', brief: src });
    const b2 = x.store.getUnit(u.id).meta.brief;
    assert.deepEqual(b2.files.map((f) => f.name), ['brief.md', 'brief-2.md']); assert.equal(b2.followups, 2);
    const fu = fs.readFileSync(path.join(b2.dir, 'followups.md'), 'utf8');
    assert.ok(fu.indexOf('go: 그대로 해라') < fu.indexOf('하나 더: 시험도') && fu.includes('· @lead'), fu);
    G(x.dir, 'worktree', 'remove', '--force', wt);
    assert.equal(fs.readFileSync(path.join(b2.dir, 'brief.md'), 'utf8'), '# 지시\n가를 한다\n', '워크트리를 지워도 남는다');
    const items = x.U().items(lead).items[0];
    assert.equal(items.brief.path, b2.dir + '/brief-2.md'); assert.equal(items.brief.followups, 2);
    assert.equal(x.U().item(w).item.brief.path, b2.dir + '/brief-2.md');
  } finally { await x.stop(); }
});
test('P510 C1 받을 수 없는 지시서는 거절(보내지 않음)하고 허용 짝은 받는다. 자동은 짧은 글의 .md 하나만, 받을 수 없으면 조용히 건너뛴다', async () => {
  const x = await setup({ dir: repo() });
  const { lead, w } = x;
  w.noDone = true;
  const out = tmp('mtask-p510out-'); const outside = path.join(out, 'brief.md'); fs.writeFileSync(outside, 'x\n');
  const inside = path.join(x.dir, 'docs-brief.md'); fs.writeFileSync(inside, '지시\n');
  const secret = path.join(x.dir, 'token-brief.md'); fs.writeFileSync(secret, 'x\n');
  try {
    for (const [p, re] of [[outside, /밖 파일/], [secret, /비밀/], [path.join(x.dir, 'none.md'), /없다/]]) {
      const e = await assign(x, lead, w, { brief: p }).catch((e) => e);
      assert.equal(e.code, 'bad_request', p); assert.match(e.message, re); assert.match(e.message, /--brief: .*보내지 않았다/);
    }
    assert.equal(x.units('prompt').length, 0, '거절이면 일도 글도 없다'); assert.equal(w.texts.length, 0);
    const peer = x.add('peer'); x.b.branch.setRelation(lead, peer, 'peer', { quiet: true });
    assert.equal((await x.b.branch.verbs.prompt(lead, { name: 'peer', text: 'x', brief: inside }).catch((e) => e)).code, 'not_unit', '동료에게는 일이 없어 거절');
    await assign(x, lead, w, { brief: inside }); // 허용 짝: 저장소 안
    assert.deepEqual(x.units('prompt')[0].meta.brief.files.map((f) => f.name), ['docs-brief.md']);
    // 자동: 짧은 글이 .md 절대 경로 하나를 가리킨다
    const w2 = x.worker('w2', worktree(x.dir, 'w2'), { parent: lead }); w2.noDone = true; x.b.branch.setRelation(lead, w2, 'sub', { quiet: true });
    await x.b.branch.verbs.prompt(lead, { name: 'w2', text: '지시서는 ' + inside + ' 다. 처음부터 끝까지 읽는다.' });
    const a = x.units('prompt')[1].meta.brief; assert.equal(a.files[0].name, 'docs-brief.md'); assert.equal(a.files[0].auto, true);
    const w3 = x.worker('w3', worktree(x.dir, 'w3'), { parent: lead }); w3.noDone = true; x.b.branch.setRelation(lead, w3, 'sub', { quiet: true });
    await x.b.branch.verbs.prompt(lead, { name: 'w3', text: '지시서는 ' + outside + ' 다.' }); // 밖: 조용히 건너뛴다(맡기기는 된다)
    await x.b.branch.verbs.prompt(lead, { name: 'w3', text: '두 파일 ' + inside + ' 와 ' + secret });
    await x.b.branch.verbs.prompt(lead, { name: 'w3', text: 'x'.repeat(1500) + ' ' + inside });
    assert.equal(x.units('prompt').length, 3, '자동을 건너뛰어도 맡기기는 된다(덧붙인 두 글은 같은 일)');
    assert.equal(x.units('prompt')[2].meta, null, '밖·둘·긴 글은 복사하지 않는다');
    assert.equal(fs.readdirSync(path.join(x.dir, '.atrium', 'briefs')).length, 2);
  } finally { await x.stop(); }
});
test('P510 C1 경로가 없는 맡기기는 파일을 보지 않는다(mdPathsOf)', () => {
  assert.deepEqual(M2.mdPathsOf('그냥 하라'), []);
  assert.deepEqual(M2.mdPathsOf('C:/a/b.md 와 https://x.org/y.md 와 ./rel.md'), ['C:/a/b.md']);
  assert.deepEqual(M2.mdPathsOf('"E:\\w\\p\\x.md" /e/w/y.md'), ['E:\\w\\p\\x.md', '/e/w/y.md']);
});

// ---------- C2 보고 합치기를 끈 저장소: 고치기 전(7f5e33e4)과 바이트로 같다 ----------
const C2_FIXTURE = path.join(HERE, 'fixtures', 'p510-before.json');
const C2_KINDS = ['off-item', 'off-noitem']; // 고치기 전 코드에서 뽑는 것
function normC2(s, dir, names) {
  let t = String(s);
  for (const d of [dir, slashP(dir), dir.split(path.sep).join('\\\\')]) t = t.split(d).join('<DIR>').split(d.toLowerCase()).join('<DIR>');
  for (const [id, n] of names) t = t.split(id).join(n);
  return t.replace(/\bu[0-9a-f]{6}\b/g, 'uX').replace(/\bt[0-9a-f]{8}\b/g, 'tX').replace(/\b[0-9a-f]{7,40}\b/g, 'H').replace(/\b1\d{12}\b/g, 'T').replace(/("ms":)\d+/g, '$10').replace(/merger-[a-z0-9_-]+/g, 'merger-X').replace(/("chars":)\d+/g, '$1C');
}
// kind: off-item(레인 항목 일) | off-noitem | checkjson-item(옛 .atrium/check.json on이 남은 저장소: 읽지 않는다) | review-off(merge.json에 review false와 다른 칸)
async function c2Scenario(m, kind) {
  const dir = repo({ ...(kind === 'checkjson-item' ? { check: { on: true } } : {}), ...(kind === 'review-off' ? { merge: { review: false } } : {}) });
  const x = await board({ m, dir });
  try {
    const lead = x.add('lead'); const planId = await x.lane(lead);
    const wt = worktree(dir, 'w1'); const w = x.worker('w1', wt, { parent: lead });
    x.b.branch.setRelation(lead, w, 'sub', { quiet: true });
    await x.b.branch.verbs.prompt(lead, { name: 'w1', text: 'w1의 일: 고쳐라', ...(kind !== 'off-noitem' ? { items: ['M1.1'] } : {}) });
    await until(() => x.units('merge').length === 1 && x.units('merge')[0].status === 'done', { timeoutMs: 15000 });
    await until(() => x.evs('merger_retire').length && x.toS(lead).some((d) => d.text.includes('병합 정리')), { timeoutMs: 15000 });
    await tick(300);
    const names = new Map(x.store.db.prepare('SELECT session_id, name FROM sessions').all().map((r) => [r.session_id, '@' + r.name]));
    const N0 = (v) => normC2(typeof v === 'string' ? v : JSON.stringify(v), dir, names);
    const N = kind === 'review-off' ? (v) => N0(v).split('(.atrium/merge.json)').join('(기본값, .atrium/merge.json 없음)') : N0; // 파일이 있으면 출처 표시만 다르다(고치기 전부터 같은 동작)
    const units = x.units().map((u) => N({ origin: u.origin, status: u.status, from: u.from, to: u.to, spec: u.spec, meta: u.meta, source: u.source ? 'S' : null })).sort();
    const tries = x.store.db.prepare('SELECT t.*, u.origin FROM unit_tries t JOIN work_units u ON u.id = t.unit_id').all().map((r) => N({ origin: r.origin, header: r.header, result: r.result, claimedBy: r.claimed_by, stop: r.stop_reason, doneText: r.done_text, notice: r.notice_delivery_id ? 'D' : null })).sort();
    const events = x.store.db.prepare('SELECT kind, data FROM events').all().filter((e) => /^(unit_|merge|lane_|check|discard)/.test(e.kind)).map((e) => N(e.kind + ' ' + e.data)).sort();
    const mg = x.merger() || null;
    return { header: N(w.texts[0]), lead: x.toS(lead).map((d) => N(d.text)).sort(), merger: N((x.store.db.prepare("SELECT text FROM deliveries WHERE text LIKE '%합치는 일%'").all().map((r) => r.text))), units, tries, events, log: x.workLog(planId).map(N), _mg: !!mg };
  } finally { await x.stop(); }
}
// P416: 판 알림 머리만 [Atrium]으로 바뀌었다(옛 [Atrium 보드]). 양쪽 머리를 맞춘 뒤 견준다(머리 밖은 고치기 전과 바이트로 같다). 정렬해 둔 칸은 맞춘 뒤 다시 정렬
const C2_SORTED = new Set(['lead', 'units', 'tries', 'events']);
function headSame(v, f) {
  const t = JSON.parse(JSON.stringify(v ?? null).split('[Atrium 보드]').join('[Atrium]'));
  return C2_SORTED.has(f) && Array.isArray(t) ? [...t].sort() : t;
}
test('P510 C2 보고 합치기를 끈 저장소: 워커 머리·병합 일 글·merger 안내·닫는 값·정리 알림·이벤트·레인 기록이 7f5e33e4(검증 봇 꺼짐)와 바이트로 같다. 옛 check.json·review false도 같다', async () => {
  if (process.env.P510_GEN) {
    const old = await mods(pathToFileURL(path.resolve(process.env.P510_GEN) + path.sep));
    const out = {}; for (const k of C2_KINDS) { const r = await c2Scenario(old, k); delete r._mg; out[k] = r; }
    fs.mkdirSync(path.dirname(C2_FIXTURE), { recursive: true }); fs.writeFileSync(C2_FIXTURE, JSON.stringify(out, null, 1) + '\n');
    return;
  }
  const before = JSON.parse(fs.readFileSync(C2_FIXTURE, 'utf8'));
  for (const [k, base] of [['off-item', 'off-item'], ['off-noitem', 'off-noitem'], ['checkjson-item', 'off-item'], ['review-off', 'off-item']]) {
    const now = await c2Scenario(M, k);
    assert.ok(now.merger.includes('# merger 안내') && !now.merger.includes('## 보고 합치기'), k + ': 안내는 그대로');
    for (const f of Object.keys(before[base])) assert.deepEqual(headSame(now[f], f), headSame(before[base][f], f), k + ' ' + f);
  }
});

// ---------- C3 보고 합치기 ----------
test('P510 C3 켠 저장소(실제 조립 차례): 병합 일 글에 맡긴 글·변경 명령·기준 줄, --to worker는 워커에게 고칠 것 일(레인 고치는 중), 다시 done ok면 같은 merger 세션이 두 번째로 본다', async () => {
  const x = await setup({ dir: repo({ merge: REVIEW }), realOrder: true });
  const { b, lead, w, planId } = x;
  const seen = [];
  x.acts.merger = async (u, s, t) => {
    seen.push({ u, s, t });
    if (seen.length === 1) return ['failed', '고칠 것: w1.txt에 시험이 없다. 시험을 더한다.', 'worker'];
    G(x.dir, 'merge', '--no-ff', '-q', '-m', 'm', u.meta.branch); return ['ok', '합침 ' + G(x.dir, 'rev-parse', 'HEAD')];
  };
  try {
    await assign(x, lead, w);
    await mergeDone(x);
    assert.equal(seen.length, 2);
    const [r1, r2] = seen; const src = x.units('prompt')[0];
    const base = G(x.dir, 'rev-list', '--max-parents=0', 'dev'); // 맡길 때의 갈라진 곳(init)
    assert.equal(r1.u.meta.review.base, base);
    for (const want of ['[Atrium] 관계: 너는 이 워크스페이스의 merger다', 'atrium done failed --to worker "<고칠 것>"', '## 보고 합치기(1번째로 본다, 고칠 것은 2번까지)', 'diff --stat ' + base + '..' + r1.u.meta.tip, '지시서 파일이 없다: 맡긴 글을 아래에 실었다.', '## 마일스톤 M1 이음의 기준', 'M1.c1 [open] 지시서가 남는다', '## 맡긴 글(@lead → @w1)', 'w1의 일: 고쳐라', '# merger 안내', '## 보고 합치기\n\n이 저장소는 보고 합치기를 켰다']) assert.ok(r1.t.includes(want), want);
    assert.deepEqual(r1.u.meta.review.lane.items, ['M1.1']);
    const fx = x.units('merge_fix')[0];
    assert.equal(fx.to, w.sessionId); assert.equal(fx.from, lead.sessionId); assert.equal(fx.spec, '고칠 것: w1.txt에 시험이 없다. 시험을 더한다.');
    assert.deepEqual(x.store.unitLanes(fx.id).map((l) => l.item), ['M1.1'], '같은 레인 항목에 잇는다');
    assert.ok(w.texts.some((t) => t.includes('merger가 고칠 것을 보냈다(1/2)')));
    assert.equal(r2.s.sessionId, r1.s.sessionId, '같은 merger 세션이 두 번째로 본다');
    for (const want of ['## 보고 합치기(2번째로 본다, 고칠 것은 2번까지)', '- 두 번째로 본다:', '## 앞에 보낸 고칠 것(@' + r1.s.name, '고칠 것: w1.txt에 시험이 없다']) assert.ok(r2.t.includes(want), want);
    assert.ok(!r2.t.includes('# merger 안내'), '안내는 처음 일에만');
    assert.equal(r2.u.source, fx.id); assert.equal(r2.u.meta.review.round, 2); assert.equal(r2.u.meta.review.prev, r1.u.id);
    assert.equal(x.store.getUnit(r1.u.id).meta.review.verdict, 'fix'); assert.equal(x.store.getUnit(r1.u.id).meta.summary, undefined, '고칠 것은 정리 알림에 넣지 않는다');
    assert.ok(!x.toS(lead).some((d) => /merger가 고칠 것|합치지 못했거나/.test(d.text)), '맡긴 세션을 깨우지 않는다');
    await until(() => x.workLog(planId).includes('M1.1 @w1 병합됨'));
    const log = x.workLog(planId);
    for (const l of ['M1.1 @w1 병합 중', 'M1.1 고칠 것 → @w1(1/2)', 'M1.1 @w1 병합됨']) assert.ok(log.includes(l), l + ' / ' + log.join(' | '));
    assert.ok(G(x.dir, 'log', '--oneline', 'dev').includes('fix w1-fix1.txt'), '고친 커밋까지 합쳤다');
    const it = x.U().items(lead).items.find((r) => r.id === src.id);
    assert.equal(it.merge.state, 'fixing'); assert.deepEqual(it.merge.check, { round: 1, rounds: 2 });
    const v = b.plans.view(b.store.getPlan(planId), { log: 0 });
    assert.equal(v.work['M1.1'].state, 'merged'); assert.deepEqual(v.work['M1.1'].check, { round: 2, rounds: 2 });
  } finally { await x.stop(); }
});

// ---------- C4 상한과 merge go ----------
const go = (x, s, o) => x.b.branch.dispatch('merge', s, { action: 'go', ...o });
test('P510 C4 같은 고리의 두 번째 고칠 것은 워커에게 보내지 않고 붙잡아 맡긴 세션에게. merge go는 맡긴 세션·레인 관리자만·붙잡힌 일만·까닭과 함께(거절마다 허용 짝)', async () => {
  const x = await setup({ dir: repo({ merge: REVIEW }) });
  const { lead, w, planId } = x;
  let n = 0;
  x.acts.merger = async (u) => { n++; if (n <= 2) return ['failed', '고칠 것 ' + n + ': 지시와 다르다', 'worker']; G(x.dir, 'merge', '--no-ff', '-q', '-m', 'm', u.meta.branch); return ['ok', '합침 ' + G(x.dir, 'rev-parse', 'HEAD')]; };
  try {
    await assign(x, lead, w);
    await until(() => x.toS(lead).some((d) => d.text.startsWith('[Atrium] 병합에서 남은 것')), { timeoutMs: 15000 });
    const [mu1, mu2] = x.units('merge');
    assert.equal(x.units('merge_fix').length, 1, '두 번째 고칠 것은 워커에게 가지 않는다');
    assert.deepEqual([mu2.meta.review.verdict, mu2.meta.review.held, mu2.meta.review.round, mu2.status], ['held', 'cap', 2, 'failed']);
    const held = x.toS(lead).find((d) => d.text.startsWith('[Atrium] 병합에서 남은 것')).text;
    for (const want of ['상한(2번)', 'atrium merge go ' + mu2.id + ' --why', '## merger의 글', '고칠 것 2: 지시와 다르다', '--item M1.1']) assert.ok(held.includes(want), want);
    await until(() => x.workLog(planId).includes('M1.1 @w1 결정 기다림(병합 상한)'));
    assert.equal(x.U().items(lead).items.find((r) => r.id === x.units('prompt')[0].id).merge.state, 'fixing', '처음 일은 고칠 것으로 닫힌 병합');
    assert.equal(x.U().items(lead).items.find((r) => r.id === x.units('merge_fix')[0].id).merge.state, 'held');
    assert.equal(x.b.branch.merger.heldOfLane(planId), 1);
    const other = x.add('other');
    const bad = [[{ id: mu2.id }, 'bad_request'], [{ id: 'u000000', why: 'x' }, 'not_found'], [{ id: mu1.id, why: 'x' }, 'not_held']];
    for (const [o, code] of bad) assert.equal((await go(x, lead, o).catch((e) => e)).code, code, code);
    assert.equal((await go(x, other, { id: mu2.id, why: 'x' }).catch((e) => e)).code, 'not_yours');
    const g = await go(x, lead, { id: x.units('prompt')[0].id, why: '사람이 괜찮다 함.' }); // 처음 일 ID로도 그 고리의 마지막 붙잡힌 병합을 찾는다
    assert.equal(g.path, 'merge'); assert.equal(g.unit, mu2.id);
    await mergeDone(x);
    const mu3 = x.units('merge')[2];
    assert.ok(mu3.spec.includes('- 보지 말고 합친다(맡긴 세션이 넘김: 사람이 괜찮다 함)'), '보지 말고 합친다 한 줄');
    assert.ok(!mu3.spec.includes('## 보고 합치기') && !mu3.meta.review, '넘긴 일은 보지 않는다');
    assert.ok(!x.store.db.prepare('SELECT text FROM deliveries WHERE text LIKE ?').get('%합치는 일 ' + mu3.id + '%').text.includes('--to worker'), '머리에 고칠 것 길이 없다');
    assert.equal((await go(x, lead, { id: mu2.id, why: 'x' }).catch((e) => e)).code, 'not_held', '이미 넘겼다');
    assert.equal(x.b.branch.merger.heldOfLane(planId), 0);
    assert.equal(x.evs('merge_go').length, 1);
  } finally { await x.stop(); }
});
test('P510 C4 레인 관리자도 넘길 수 있고, 받을 워커가 판에 없으면 붙잡힌다(held invalid)', async () => {
  const x = await setup({ dir: repo({ merge: REVIEW }) });
  const { lead, w, planId } = x;
  x.acts.merger = async (u) => { x.b.closeSession(w, 'killed'); return ['failed', '고칠 것: 하나', 'worker']; };
  try {
    await assign(x, lead, w);
    await until(() => x.units('merge')[0] && x.units('merge')[0].status === 'failed');
    const mu = x.units('merge')[0];
    assert.deepEqual([mu.meta.review.verdict, mu.meta.review.held], ['held', 'invalid']);
    assert.equal(x.units('merge_fix').length, 0);
    const owner = x.add('owner'); x.store.db.prepare('UPDATE plans SET owner_session = ? WHERE plan_id = ?').run(owner.sessionId, planId);
    const g = await go(x, owner, { id: mu.id, why: '관리자가 넘김' }); // 워커가 닫혀도 기록된 브랜치·끝 커밋으로 합친다(다시 판정하지 않는다)
    assert.equal(g.path, 'merge');
    assert.equal(x.units('merge')[1].meta.branch, 'worktree-w1'); assert.equal(x.units('merge')[1].meta.tip, mu.meta.tip);
  } finally { await x.stop(); }
});

// ---------- C5 건너뛰기와 저장소별 모델·노력, 세 건마다 새 merger ----------
test('P510 C5 --no-review와 스스로 검증하는 종류(omo, hermes+omh)는 보지 않고 합친다(첫머리 한 줄), 보통 hermes는 본다', async () => {
  assert.equal(MG.selfReviewOf({ kind: 'omo' }), 'omo'); assert.equal(MG.selfReviewOf({ kind: 'hermes', flavor: 'omh' }), 'omh');
  assert.equal(MG.selfReviewOf({ kind: 'hermes' }), null); assert.equal(MG.selfReviewOf({ kind: 'claude' }), null);
  const x = await board({ dir: repo({ merge: REVIEW }) });
  try {
    const lead = x.add('lead'); await x.lane(lead);
    const mk = (n, extra = {}) => { const w = x.worker(n, worktree(x.dir, n), { parent: lead, ...extra }); x.b.branch.setRelation(lead, w, 'sub', { quiet: true }); return w; };
    const w1 = mk('w1'); const w2 = mk('w2', { kind: 'omo', hooked: true }); const w3 = mk('w3', { kind: 'hermes', hooked: true });
    await x.b.branch.verbs.prompt(lead, { name: 'w1', text: 'w1 일', noReview: true });
    await x.b.branch.verbs.prompt(lead, { name: 'w2', text: 'w2 일' });
    await x.b.branch.verbs.prompt(lead, { name: 'w3', text: 'w3 일' });
    await mergeDone(x, 3);
    const by = (n) => x.units('merge').find((u) => u.meta.child === n);
    assert.equal(by('w1').meta.reviewSkip, '이 일은 보지 않고 합친다: 맡길 때 --no-review');
    assert.ok(by('w1').spec.split('\n')[2] === '- 이 일은 보지 않고 합친다: 맡길 때 --no-review', '첫머리 한 줄');
    assert.ok(!by('w1').spec.includes('## 보고 합치기'));
    assert.equal(x.units('prompt').find((u) => u.to === w1.sessionId).meta.noReview, true);
    assert.equal(by('w2').meta.reviewSkip, '이 일은 보지 않고 합친다: 스스로 검증하는 종류(omo)');
    assert.equal(by('w3').meta.review.round, 1, '보통 hermes는 본다');
  } finally { await x.stop(); }
});
test('P510 C5 merge.json model·effort는 그 저장소 merger에만, review 켠 저장소 merger는 병합 일 세 건마다 새로(꺼진 곳은 다섯)', async () => {
  const x = await board({ dir: repo({ merge: { review: true, model: 'claude-opus-5-5', effort: 'xhigh' } }) });
  try {
    const lead = x.add('lead'); await x.lane(lead);
    for (const n of ['w1', 'w2', 'w3', 'w4']) { const w = x.worker(n, worktree(x.dir, n), { parent: lead }); x.b.branch.setRelation(lead, w, 'sub', { quiet: true }); await x.b.branch.verbs.prompt(lead, { name: n, text: n + ' 일' }); }
    await mergeDone(x, 4);
    const sp = x.b.spawned.filter((p) => p.name.startsWith('merger'));
    assert.deepEqual([sp[0].model, sp[0].effort], ['claude-opus-5-5', 'xhigh']);
    assert.equal(sp.length, 2, '세 건 뒤 새 merger');
    assert.equal(x.evs('merger_retire')[0].data.why, 'jobs'); assert.equal(x.evs('merger_retire')[0].data.jobs, 3);
    assert.equal(x.evs('merger_spawn')[0].data.override, '.atrium/merge.json');
    assert.equal(x.b.branch.merger.status().mergers[0].jobsMax, 3);
  } finally { await x.stop(); }
  const y = await board({ dir: repo() }); // 꺼진 저장소: 판 설정 그대로(기본 Sonnet 5.5 medium), 다섯
  try {
    const lead = y.add('lead');
    const w = y.worker('w1', worktree(y.dir, 'w1'), { parent: lead }); y.b.branch.setRelation(lead, w, 'sub', { quiet: true });
    await y.b.branch.verbs.prompt(lead, { name: 'w1', text: 'w1 일' });
    await mergeDone(y);
    const sp = y.b.spawned.find((p) => p.name.startsWith('merger'));
    assert.deepEqual([sp.model, sp.effort], ['claude-sonnet-5-5', 'medium']);
    assert.equal(y.evs('merger_spawn')[0].data.override, undefined);
    assert.equal(y.b.branch.merger.status().mergers[0].jobsMax, 5);
  } finally { await y.stop(); }
});
test('P510 C5 merge.json 칸: review·model·effort 읽기·고치기·쓰기(기본값은 파일에서 뺀다), 잘못된 값은 문제 줄', async () => {
  const B = await import(new URL('bots.mjs', NEW_SRC).href);
  const d = tmp(); fs.mkdirSync(path.join(d, '.atrium'));
  fs.writeFileSync(path.join(d, '.atrium', 'merge.json'), JSON.stringify({ review: 'yes', model: '', effort: 'huge' }));
  const r = MG.readMergeConfig(d); assert.deepEqual([r.config.review, r.config.model, r.config.effort, r.problems.length], [false, null, null, 3]);
  B.writeMergeConfig(d, { review: true, model: 'claude-sonnet-5-5', effort: 'xhigh' });
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(d, '.atrium', 'merge.json'), 'utf8')), { review: true, model: 'claude-sonnet-5-5', effort: 'xhigh' });
  B.writeMergeConfig(d, { review: false, model: null, effort: '' });
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(d, '.atrium', 'merge.json'), 'utf8')), {});
  assert.throws(() => B.patchMergeConfig({}, { review: 1 }), /review/); assert.throws(() => B.patchMergeConfig({}, { effort: 'x' }), /effort/); assert.throws(() => B.patchMergeConfig({}, { model: 'a b' }), /model/);
});

// ---------- C6 워커의 done ok가 조용히 사라지지 않는다 ----------
test('P510 C6 --to worker 지킴: 머리가 들어가기 전(두 번 친 done)은 not_delivered, 보고 합치기 병합 일 밖·ok·parent는 거절(허용 짝: review 병합 일의 failed --to worker)', async () => {
  const x = await board({ dir: repo({ merge: REVIEW }) });
  try {
    const lead = x.add('lead'); await x.lane(lead);
    const ws = ['w1', 'w2'].map((n) => { const w = x.worker(n, worktree(x.dir, n), { parent: lead }); x.b.branch.setRelation(lead, w, 'sub', { quiet: true }); return w; });
    let first = true; let second = null;
    x.acts.merger = async (u, s) => {
      if (first) {
        first = false;
        await until(() => x.units('merge').length === 2);
        for (const o of [{ result: 'ok', to: 'worker' }, { result: 'failed', to: 'parent' }]) assert.equal((await x.U().doneVerb(s, { ...o, text: 'x' }).catch((e) => e)).code, 'bad_request', JSON.stringify(o));
        await x.U().doneVerb(s, { result: 'failed', to: 'worker', text: '고칠 것: A' });
        second = await x.U().doneVerb(s, { result: 'failed', to: 'worker', text: '고칠 것: A(다시)' }).catch((e) => e);
        return null;
      }
      G(x.dir, 'merge', '--no-ff', '-q', '-m', 'm', u.meta.branch); return ['ok', '합침 ' + G(x.dir, 'rev-parse', 'HEAD')];
    };
    await Promise.all(ws.map((w) => x.b.branch.verbs.prompt(lead, { name: w.name, text: w.name + ' 일' })));
    await until(() => second);
    assert.equal(second.code, 'not_delivered'); assert.match(second.message, /글이 아직 너에게 들어가지 않았다/);
    assert.equal(x.units('merge_fix').length, 1, '두 번째 done은 줄 선 병합 일을 돌려보내지 않았다');
    await mergeDone(x, 2); // 줄 선 일은 들어간 뒤 합친다, 고친 w1도 합친다
    assert.equal((await x.U().doneVerb(ws[0], { result: 'failed', to: 'worker', text: 'x' }).catch((e) => e)).code, 'no_unit');
  } finally { await x.stop(); }
  const y = await setup({ dir: repo() }); // 꺼진 저장소: 병합 일에 --to worker는 거절
  y.acts.merger = async (u, s) => { y.rej = await y.U().doneVerb(s, { result: 'failed', to: 'worker', text: 'x' }).catch((e) => e); G(y.dir, 'merge', '--no-ff', '-q', '-m', 'm', u.meta.branch); return ['ok', '합침 ' + G(y.dir, 'rev-parse', 'HEAD')]; };
  try {
    y.w.noDone = true;
    await assign(y, y.lead, y.w);
    await until(() => y.w.texts.length);
    assert.equal((await y.U().doneVerb(y.w, { result: 'failed', to: 'worker', text: 'x' }).catch((e) => e)).code, 'bad_request', '보통 일에는 --to가 없다');
    await y.U().doneVerb(y.w, { result: 'ok', text: '끝' });
    await mergeDone(y);
    assert.equal(y.rej.code, 'bad_request'); assert.match(y.rej.message, /보고 합치기를 켠 저장소/);
  } finally { await y.stop(); }
});
test('P510 C6 고칠 것 일이 실패로 닫히면 맡긴 세션에게 실패 알림이 가고 merger는 기다리지 않고 닫힌다. 고치는 동안 review를 끄면 다시 done ok는 보통 병합으로', async () => {
  const x = await setup({ dir: repo({ merge: REVIEW }) });
  const { lead, w } = x;
  x.acts.merger = async () => ['failed', '고칠 것: 하나', 'worker'];
  w.onText = async (t, s) => { if (t.includes('merger가 고칠 것을 보냈다')) { s.fixT = t; return; } if (t.includes('맡긴 일 u')) await x.U().doneVerb(s, { result: 'ok', text: 'w1 끝' }); };
  try {
    await assign(x, lead, w);
    await until(() => w.fixT);
    await until(() => x.b.summary(w).state === 'ready');
    await x.U().doneVerb(w, { result: 'failed', text: '못 고침: 까닭' });
    assert.ok(doneTexts(x, lead).some((t) => t.includes('못 고침: 까닭')), '맡긴 세션이 받는다');
    await until(() => x.evs('merger_retire').length, { timeoutMs: 8000 });
    assert.equal(x.evs('merger_retire')[0].data.why, 'idle');
  } finally { await x.stop(); }
  const y = await setup({ dir: repo({ merge: REVIEW }) });
  y.acts.merger = async (u) => { if (u.meta.review) { fs.writeFileSync(path.join(y.dir, '.atrium', 'merge.json'), '{}'); return ['failed', '고칠 것: 하나', 'worker']; } G(y.dir, 'merge', '--no-ff', '-q', '-m', 'm', u.meta.branch); return ['ok', '합침 ' + G(y.dir, 'rev-parse', 'HEAD')]; };
  try {
    await assign(y, y.lead, y.w);
    await mergeDone(y);
    const mu2 = y.units('merge')[1];
    assert.equal(mu2.source, y.units('merge_fix')[0].id); assert.ok(!mu2.meta.review && !mu2.spec.includes('## 보고 합치기'), '꺼진 뒤에는 보지 않고 합친다');
  } finally { await y.stop(); }
});
test('P510 C6 고치는 동안 워커가 닫히면 고칠 것 일은 끊기고 merger는 닫힌다(돌아올 것이 없다)', async () => {
  const x = await setup({ dir: repo({ merge: REVIEW }) });
  const { lead, w } = x;
  x.acts.merger = async () => ['failed', '고칠 것: 하나', 'worker'];
  w.onText = async (t, s) => { if (t.includes('merger가 고칠 것을 보냈다')) { s.fixT = t; return; } if (t.includes('맡긴 일 u')) await x.U().doneVerb(s, { result: 'ok', text: 'w1 끝' }); };
  try {
    await assign(x, lead, w);
    await until(() => w.fixT);
    x.b.closeSession(w, 'killed');
    assert.equal(x.units('merge_fix')[0].status, 'cancelled');
    await until(() => x.evs('merger_retire').length, { timeoutMs: 8000 });
  } finally { await x.stop(); }
});
test('P510 C6 한 고리에 열린 것 하나: 고칠 것 일이 열린 브랜치의 다른 일 done ok는 병합을 따로 맡기지 않고(한 줄과 함께 맡긴 세션에게), 고칠 것이 닫힐 때 함께 합친다', async () => {
  const x = await setup({ dir: repo({ merge: REVIEW }) });
  const { lead, w, wt } = x;
  const lead2 = x.add('lead2');
  let n = 0;
  x.acts.merger = async (u) => {
    n++;
    if (n === 1) { const made = x.U().create(lead2, w, 'B 일: 문서를 더한다', 'prompt'); x.bUnit = made.unit.id; await until(() => x.store.openTryOf(w.sessionId)); return ['failed', '고칠 것: 하나', 'worker']; }
    G(x.dir, 'merge', '--no-ff', '-q', '-m', 'm', u.meta.branch); return ['ok', '합침 ' + G(x.dir, 'rev-parse', 'HEAD')];
  };
  w.onText = async (t, s) => {
    if (!t.includes('맡긴 일 u')) return;
    if (t.includes('B 일')) { await until(() => x.units('merge_fix').length); commit(wt, 'b.txt', 'b\n'); x.bDone = await x.U().doneVerb(s, { result: 'ok', text: 'B 끝' }); return; }
    if (t.includes('merger가 고칠 것을 보냈다')) commit(wt, 'fix.txt', 'f\n');
    await x.U().doneVerb(s, { result: 'ok', text: 'w1 끝' });
  };
  try {
    await assign(x, lead, w);
    await mergeDone(x);
    assert.equal(x.bDone.claimedBy, 'queue', 'B의 done은 맡긴 세션에게 간다');
    assert.ok(x.toS(lead2).some((d) => d.text.includes('고칠 것 일 ' + x.units('merge_fix')[0].id + '이 열려 있어 병합을 따로 맡기지 않았다')));
    assert.equal(x.units('merge').length, 2, '병합 일은 고리에 하나씩');
    assert.equal(x.units('merge')[1].source, x.units('merge_fix')[0].id);
    const log = G(x.dir, 'log', '--oneline', 'dev');
    assert.ok(log.includes('fix b.txt') && log.includes('fix fix.txt'), 'B 커밋까지 함께 합쳤다');
  } finally { await x.stop(); }
});
test('P510 C6 붙잡힌 병합이 있는 브랜치에 다시 맡긴 일이 done ok면 붙잡힌 것을 갈음하고 새 병합(1번째로 본다) 하나만', async () => {
  const x = await setup({ dir: repo({ merge: REVIEW }) });
  const { lead, w, planId } = x;
  let n = 0;
  x.acts.merger = async (u) => { n++; if (n <= 2) return ['failed', '고칠 것 ' + n, 'worker']; G(x.dir, 'merge', '--no-ff', '-q', '-m', 'm', u.meta.branch); return ['ok', '합침 ' + G(x.dir, 'rev-parse', 'HEAD')]; };
  try {
    await assign(x, lead, w);
    await until(() => x.b.branch.merger.heldOfLane(planId) === 1, { timeoutMs: 15000 });
    w.fixDone = true;
    await until(() => x.b.summary(w).state === 'ready' || w.rt.sleep);
    w.onText = async (t, s) => { if (t.includes('맡긴 일 u')) { commit(x.wt, 'again.txt', 'a\n'); await x.U().doneVerb(s, { result: 'ok', text: '다시 함' }); } };
    await x.b.branch.verbs.prompt(lead, { name: 'w1', text: '다시: 이렇게 하라', items: ['M1.1'] });
    await mergeDone(x);
    const [, mu2, mu3] = x.units('merge');
    assert.equal(x.units('merge').length, 3);
    assert.equal(x.store.getUnit(mu2.id).meta.review.superseded.by, mu3.id);
    assert.equal(mu3.meta.review.round, 1);
    assert.equal(x.b.branch.merger.heldOfLane(planId), 0);
    assert.equal((await go(x, lead, { id: mu2.id, why: 'x' }).catch((e) => e)).code, 'not_held');
  } finally { await x.stop(); }
});
test('P510 C6 판을 다시 켜도 줄 선 병합·돌려보낸 고칠 것·붙잡힌 병합이 이어진다(되풀이 배정 없음)', async () => {
  const dir = repo({ merge: REVIEW });
  const store = new M.Store(path.join(tmp('mtask-p510db-'), 'board.db'));
  const wt = worktree(dir, 'w1');
  const again = async (ids) => {
    const x = await board({ dir, store });
    const lead = x.add('lead', ids ? { sessionId: ids.lead } : {});
    const w = x.worker('w1', wt, { parent: lead, ...(ids ? { sessionId: ids.w } : {}), fix: async () => { await new Promise(() => {}); } });
    x.b.branch.setRelation(lead, w, 'sub', { quiet: true });
    return { x, lead, w };
  };
  try {
    let { x, lead, w } = await again(null);
    x.b.adapter.connected = false; x.b.adapter.once = () => {}; x.b.branch.merger.termWaitMs = 30;
    const planId = await x.lane(lead);
    await assign(x, lead, w);
    await until(() => x.evs('merger_wait_terminal').length);
    const mu1 = x.units('merge')[0]; assert.equal(mu1.to, '');
    const ids = { lead: lead.sessionId, w: w.sessionId };
    await x.stop();
    ({ x, lead, w } = await again(ids));
    const seen = [];
    x.acts.merger = async (u) => { seen.push(u.id); return ['failed', '고칠 것: c', 'worker']; };
    await Promise.all([x.b.branch.merger.recover('t1'), x.b.branch.merger.recover('t2')]);
    await until(() => x.units('merge_fix').length);
    await tick(300);
    assert.deepEqual(seen, [mu1.id]); assert.equal(x.store.triesOfUnit(mu1.id).length, 1, '되풀이 배정 없음');
    await until(() => w.texts.some((t) => t.includes('merger가 고칠 것을 보냈다')));
    await x.stop();
    ({ x, lead, w } = await again(ids));
    x.acts.merger = async () => ['failed', '고칠 것: 또', 'worker'];
    commit(wt, 'c.txt', 'c\n');
    const r = await x.U().doneVerb(w, { result: 'ok', text: '고쳤다' });
    assert.equal(r.claimedBy, 'merger');
    await x.b.branch.merger.recover('t3');
    await until(() => x.toS(lead).some((d) => d.text.startsWith('[Atrium] 병합에서 남은 것')), { timeoutMs: 10000 });
    const mu2 = x.units('merge')[1]; assert.equal(mu2.meta.review.prev, mu1.id);
    await x.stop();
    ({ x, lead, w } = await again(ids));
    const g = await go(x, lead, { id: mu2.id, why: '다시 켠 뒤 넘김' });
    assert.equal(g.path, 'merge');
    assert.equal(x.units('merge').length, 3); assert.equal(x.b.branch.merger.heldOfLane(planId), 0);
    await x.stop();
  } finally { store.close(); }
});

// ---------- C7 검증 봇이 없다 ----------
test('P510 C7 검증 봇 이름이 없다: 설정 키·봇 표·판 API·명령·안내·허용 규칙', async () => {
  const S = await import(new URL('settings.mjs', NEW_SRC).href);
  const CC = await import(new URL('cli-contract.mjs', NEW_SRC).href);
  const BR = await import(new URL('branch.mjs', NEW_SRC).href);
  const O = await import(new URL('orchestration.mjs', NEW_SRC).href);
  assert.deepEqual(Object.keys(S.SETTINGS).filter((k) => /^checker/.test(k)), []);
  assert.deepEqual(S.HELPER_AGENTS.map((a) => a.id), ['merge', 'todoTidy']);
  assert.ok(!S.BOT_LAUNCHER_KEYS.some((k) => /checker/.test(k.launcher)));
  assert.ok(!CC.VERB_NAMES.includes('check') && CC.VERB_NAMES.includes('merge'));
  assert.ok(!CC.WAIT_STATUS.includes('checking'));
  assert.ok(!JSON.stringify(CC.VERBS).includes('--no-check') && !JSON.stringify(CC.VERBS).includes('checker'));
  assert.ok(!BR.ATRIUM_ALLOW.some((r) => /\b(atrium|mtask) check\b/.test(r)) && BR.ATRIUM_ALLOW.includes('Bash(atrium merge *)'));
  assert.ok(!('check' in O.VERB_OP) && O.VERB_OP.merge === 'merge');
  for (const f of ['checker.mjs', 'checker-guide.md']) assert.ok(!fs.existsSync(new URL(f, NEW_SRC)), f);
  const x = await board({ dir: repo() });
  try {
    const lead = x.add('lead');
    const handlers = (await import(new URL('bots.mjs', NEW_SRC).href)).botsHandlers(x.b);
    assert.deepEqual(Object.keys(handlers).sort(), ['bots.status', 'merger.config.set', 'merger.configs']);
    assert.equal(handlers['bots.status']().check, undefined);
    assert.deepEqual(x.b.branch.guideVerb(lead, { topic: 'checker' }), {});
    assert.equal(x.b.branch.checker, undefined); assert.equal(x.b.checker, undefined);
    assert.throws(() => x.b.branch.dispatch('check', lead, { action: 'go', id: 'u1', why: 'x' }), (e) => e.code === 'unknown_op', 'check 동사는 없다');
  } finally { await x.stop(); }
});
test('P510 C7 옛 검증 봇 기록이 남은 판: 뜰 때 한 번 치운다(열린 확인 일 취소, 열린·붙잡힌 확인의 원래 일은 원래 길로, 닫힌 통과·고칠 것은 그대로, 봇 세션 닫고 보관, 봇 기록 지움)', async () => {
  const x = await board({ dir: repo() });
  try {
    const lead = x.add('lead');
    const wt1 = worktree(x.dir, 'w1'); const w1 = x.worker('w1', wt1, { parent: lead });
    const w2 = x.worker('w2', x.dir, { parent: lead });
    const bot = x.add('checker-x');
    const now = Date.now(); let i = 0;
    const src = (w, claimed) => { const id = 'u' + crypto.randomBytes(3).toString('hex'); x.store.insertUnit({ id, from: lead.sessionId, to: w.sessionId, origin: 'prompt', spec: '옛 일 ' + (++i), status: 'done', createdAt: now + i, closedAt: now + i }); const t = 't' + crypto.randomBytes(4).toString('hex'); x.store.insertTry({ id: t, unitId: id, sessionId: w.sessionId, header: true, startedAt: now }); x.store.updateTry(t, { result: 'ok', doneText: '옛 보고 ' + i, endedAt: now + i, claimedBy: claimed }); return id; };
    const cu = (s, check, status = 'done', to = bot.sessionId) => { const id = 'u' + crypto.randomBytes(3).toString('hex'); x.store.insertUnit({ id, from: lead.sessionId, to, origin: 'check', spec: '확인', status, createdAt: now + (++i), closedAt: status === 'open' ? null : now + i, source: s, meta: { check } }); if (status === 'open') x.store.insertTry({ id: 't' + crypto.randomBytes(4).toString('hex'), unitId: id, sessionId: to, header: true, startedAt: now }); return id; };
    const a = src(w1, 'checker'); const b2 = src(w2, 'checker'); const c = src(w1, 'merger'); const d = src(w2, 'queue');
    const cOpen = cu(a, { childId: w1.sessionId, child: 'w1', round: 1, verdict: null, merge: true, ws: x.ws.key, root: slashP(x.dir), target: 'dev', worktree: slashP(wt1), branch: 'worktree-w1', tip: G(wt1, 'rev-parse', 'HEAD') }, 'open'); // 확인을 맡길 때 기록한 병합 판정·브랜치·끝 커밋
    const cHeld = cu(b2, { childId: w2.sessionId, round: 1, verdict: 'decision', held: 'decision' });
    const cPass = cu(c, { childId: w1.sessionId, round: 1, verdict: 'pass' });
    const cFix = cu(d, { childId: w2.sessionId, round: 1, verdict: 'fix' });
    x.store.setMeta('checkers', { [x.ws.key]: { ws: x.ws.key, sessionId: bot.sessionId, name: 'checker-x', jobs: 1 } });
    x.store.setMeta('checkerProblem', { at: 1, why: 'x' });
    await x.b.branch.merger.recover('boot');
    await x.b.branch.merger.recover('boot2');
    assert.equal(x.store.getUnit(cOpen).status, 'cancelled');
    assert.equal(x.units('merge').length, 1, '열린 확인의 원래 일은 merger에게(한 번만)');
    assert.equal(x.units('merge')[0].source, a); assert.equal(x.store.lastTryOfUnit(a).claimedBy, 'merger');
    assert.equal(x.store.lastTryOfUnit(b2).claimedBy, 'queue');
    assert.ok(x.toS(lead).some((m) => m.text.includes('옛 보고 2') && m.text.includes('검증 봇을 걷어 붙잡혀 있던 이 보고를 그대로 보낸다')));
    assert.equal(x.toS(lead).filter((m) => m.text.includes('검증 봇을 걷어')).length, 1);
    assert.deepEqual([x.store.getUnit(cPass).meta.check.retired, x.store.getUnit(cFix).meta.check.retired], [undefined, undefined], '닫힌 통과·고칠 것은 그대로');
    assert.equal(x.store.lastTryOfUnit(c).claimedBy, 'merger');
    assert.ok(x.b.killed.some((k) => k.name === 'checker-x' && k.after === 'archive'));
    assert.equal(x.store.getMeta('checkers'), null); assert.equal(x.store.getMeta('checkerProblem'), null);
    assert.deepEqual([x.store.getMeta('checkerRetired').cancelled, x.store.getMeta('checkerRetired').released, x.store.getMeta('checkerRetired').bots], [1, 2, 1]);
    assert.equal(x.evs('checker_retired').length, 1);
    void cHeld;
  } finally { await x.stop(); }
});

// ---------- C8 비용 ----------
test('P510 C8 맡기기·done 길: 새 조회는 모두 색인을 탄다, 꺼진 저장소의 done은 파일 읽기가 merge.json 한 번 그대로, 경로 없는 맡기기는 파일을 보지 않는다', async () => {
  const x = await setup({ dir: repo() });
  const { lead, w } = x;
  w.noDone = true;
  const sqls = []; const st0 = x.store.st.bind(x.store); x.store.st = (q) => { sqls.push(q); return st0(q); };
  const reads = []; const r0 = fs.readFileSync; const s0 = fs.statSync;
  fs.readFileSync = function (p, ...a) { reads.push(String(p)); return r0.call(this, p, ...a); };
  try {
    reads.length = 0;
    await assign(x, lead, w);
    assert.ok(!reads.some((p) => /briefs|\.md$/.test(p)), '경로 없는 맡기기는 지시서를 읽지 않는다: ' + reads.join(', '));
    await until(() => w.texts.length);
    reads.length = 0; sqls.length = 0;
    await x.U().doneVerb(w, { result: 'ok', text: '끝' });
    await until(() => x.b.spawned.some((p) => p.name.startsWith('merger'))); await tick(100); // merger 띄우기까지
    const inRepo = (p) => slashP(p).toLowerCase().startsWith(slashP(x.dir).toLowerCase());
    const names = reads.filter(inRepo).map((p) => path.basename(p));
    assert.equal(names.filter((n) => n === 'merge.json').length, 1, 'merge.json은 판정 때 한 번(merger 띄우기는 그 값을 쓴다): ' + names.join(', '));
    assert.deepEqual([...new Set(names)].filter((n) => !['merge.json', 'docs.json', 'exclude', '.gitignore'].includes(n)), [], '그 밖의 저장소 파일을 읽지 않는다(docs.json·.git/info/exclude는 고치기 전부터: 문서 점검, merger 띄울 때 .atrium을 git 밖에. K1: .atrium/.gitignore는 런타임 폴더를 git 밖에 둘 때)');
    const plan = (q) => x.store.db.prepare('EXPLAIN QUERY PLAN ' + q).all(...Array((q.match(/\?/g) || []).length).fill('x')).map((r) => r.detail).join(' | ');
    for (const q of [...new Set(sqls)].filter((q) => /work_units/.test(q) && /merge_fix|origin = \?/.test(q))) assert.match(plan(q), /USING (COVERING )?INDEX/, q);
    assert.match(plan("SELECT * FROM work_units WHERE origin = 'merge_fix' AND status = 'open' ORDER BY created_at"), /work_units_origin/);
    assert.match(plan('SELECT * FROM work_units WHERE origin = ? ORDER BY created_at'), /work_units_origin/);
    assert.match(plan("SELECT t, data FROM events WHERE session_id = ? AND kind = 'unit_followup' ORDER BY id"), /events_session/);
  } finally { fs.readFileSync = r0; void s0; await x.stop(); }
});

test('P510 C3 병합 일 글의 지시: 지시서가 있으면 경로 한 줄(꺼진 저장소도), 없으면 맡긴 글·덧붙인 지시를 상한까지만 싣는다', async () => {
  const x = await setup({ dir: repo({ merge: REVIEW }) });
  const { lead, w } = x;
  w.noDone = true;
  try {
    await assign(x, lead, w, { text: '가'.repeat(9000) });
    await until(() => w.texts.length);
    await x.b.branch.verbs.prompt(lead, { name: 'w1', text: '나'.repeat(5000) });
    await x.U().doneVerb(w, { result: 'ok', text: '끝' });
    await mergeDone(x);
    const s = x.units('merge')[0].spec;
    assert.ok(s.includes('…(5000자 더: atrium items)'), '맡긴 글은 4000자까지');
    assert.ok(s.includes('## 덧붙인 지시(1개)') && s.includes('…(3000자 더: atrium items)'), '덧붙인 지시는 하나에 2000자까지');
    assert.ok(s.length < 9000, '병합 일 글이 맡긴 글 크기를 따라 늘지 않는다: ' + s.length);
  } finally { await x.stop(); }
  for (const merge of [null, REVIEW]) {
    const y = await setup({ dir: repo(merge ? { merge } : {}) });
    try {
      const f = path.join(y.dir, 'brief-y.md'); fs.writeFileSync(f, '지시서\n');
      await assign(y, y.lead, y.w, { brief: f });
      await mergeDone(y);
      const s = y.units('merge')[0].spec; const b = y.units('prompt')[0].meta.brief;
      assert.ok(s.includes('- 지시서: ' + b.dir + '/brief-y.md'), '지시서 한 줄');
      assert.ok(!s.includes('## 맡긴 글'), '지시서가 있으면 맡긴 글을 싣지 않는다');
      assert.equal(s.includes('## 보고 합치기'), !!merge);
    } finally { await y.stop(); }
  }
});

// ---------- 다시 맡긴 일(리드 확인): 잠든 하위를 다시 판정하지 않는다 ----------
test('P510 부모가 제 워크트리에 있고 하위가 잠들었다(지금 폴더 = 부모의 워크트리): 판정은 하위의 제 워크트리, merge go는 하위 브랜치의 병합 일(부모 알림이 아님)', async () => {
  const x = await setup({ dir: repo({ merge: { review: true, target: 'dev' } }) }); // multitask처럼 합칠 브랜치를 적은 저장소(없으면 부모 워크트리의 브랜치가 합칠 브랜치다)
  const { lead, w, wt } = x;
  const pwt = path.join(x.dir, '.claude', 'worktrees', 'lead'); G(x.dir, 'worktree', 'add', '-q', '-b', 'worktree-lead', pwt, 'dev');
  const pgit = { isRepo: true, isWorktree: true, cwd: slashP(pwt), root: slashP(pwt), branch: 'worktree-lead' };
  Object.assign(lead, { cwd: pwt, git: pgit }); lead.rt.home = { path: slashP(pwt), branch: 'worktree-lead' };
  let n = 0;
  x.acts.merger = async (u) => { n++; if (n <= 2) return ['failed', '고칠 것 ' + n, 'worker']; G(x.dir, 'merge', '--no-ff', '-q', '-m', 'm', u.meta.branch); return ['ok', '합침 ' + G(x.dir, 'rev-parse', 'HEAD')]; };
  try {
    await assign(x, lead, w);
    await until(() => x.toS(lead).some((d) => d.text.startsWith('[Atrium] 병합에서 남은 것')), { timeoutMs: 15000 });
    // 잠든 하위: 띄운 폴더가 부모의 워크트리라 /exit 뒤 hook·git 기록이 그 폴더(링크 워크트리)다. 제 워크트리는 P412 rt.home
    Object.assign(w, { cwd: pwt, git: { ...pgit } }); w.rt.cwd = slashP(pwt); w.rt.home = { path: slashP(wt), branch: 'worktree-w1' }; w.rt.sleep = { at: Date.now(), by: 'merge' };
    assert.equal(MG.workCwd(w), slashP(wt), '잠든 하위의 판정 폴더는 제 워크트리');
    const p = await x.b.branch.merger.planFor(w, x.units('merge_fix')[0]);
    assert.equal(p.why, 'ok', '부모의 워크트리로 판정하지 않는다(parent_worktree가 아님)'); assert.equal(p.probe.branch, 'worktree-w1');
    const held = x.units('merge')[1];
    const g = await go(x, lead, { id: held.id, why: '그대로 합친다' });
    assert.equal(g.path, 'merge', '부모 알림이 아니라 병합 일');
    await mergeDone(x);
    const mu = x.units('merge')[2];
    assert.deepEqual([mu.meta.branch, mu.meta.tip, mu.meta.worktree.toLowerCase()], ['worktree-w1', held.meta.tip, slashP(wt).toLowerCase()]);
    assert.ok(!x.toS(lead).some((d) => d.text.includes('붙잡힌 병합을 넘겼지만')));
    assert.ok(G(x.dir, 'log', '--oneline', 'dev').includes('work w1'));
  } finally { await x.stop(); }
});
test('P510 살아남은 변이 막기: 붙잡힘 글은 맡긴 세션이 열려 있어도 레인 관리자가 따로 있으면 관리자에게', async () => {
  const x = await setup({ dir: repo({ merge: REVIEW }) });
  const { lead, w, planId } = x;
  const owner = x.add('owner'); x.store.db.prepare('UPDATE plans SET owner_session = ? WHERE plan_id = ?').run(owner.sessionId, planId);
  x.acts.merger = async () => ['failed', '고칠 것', 'worker'];
  try {
    await assign(x, lead, w, { plan: '개편' });
    await until(() => x.toS(owner).some((d) => d.text.startsWith('[Atrium] 병합에서 남은 것')), { timeoutMs: 15000 });
    assert.ok(!x.toS(lead).some((d) => d.text.startsWith('[Atrium] 병합에서 남은 것')));
    assert.equal(x.units('merge')[1].meta.review.heldTo, owner.sessionId);
  } finally { await x.stop(); }
});
test('P510 살아남은 변이 막기: 워크트리 밖으로 보이는 워커라도 돌아올 고칠 것이 있으면 merger는 idle로 닫지 않는다, 고칠 것을 받은 워커는 재우지 않는다', async () => {
  const x = await setup({ dir: repo({ merge: REVIEW }) });
  const { lead, w } = x;
  x.acts.merger = async () => { x.b.branch.merger.pendingSleep.set(w.sessionId, 0); x.sleptBefore = x.b.slept.filter((z) => z.name === 'w1').length; return ['failed', '고칠 것', 'worker']; };
  w.onText = async (t, s) => { if (t.includes('merger가 고칠 것을 보냈다')) { s.fixT = t; return; } if (t.includes('맡긴 일 u')) await x.U().doneVerb(s, { result: 'ok', text: '끝' }); };
  try {
    await assign(x, lead, w);
    await until(() => w.fixT);
    await until(() => x.b.summary(w).state === 'ready'); await tick(300);
    assert.equal(x.b.slept.filter((z) => z.name === 'w1').length, x.sleptBefore, '고칠 것을 받은 워커는 재우지 않는다(병합 때 걸어 둔 재우기를 지운다)');
    w.cwd = x.dir; // 워크트리 밖으로 보인다(openBranchWork가 세지 않는다)
    const ms = x.merger();
    assert.equal(x.b.branch.merger.openBranchWork(x.ws.key, ms), 0);
    await until(() => x.b.summary(ms).state === 'ready');
    assert.equal(await x.b.branch.merger.lifecycle(ms), null, '돌아올 고칠 것이 있다');
    assert.ok(x.b.sessions.has(ms.sessionId) && !x.evs('merger_retire').length);
  } finally { await x.stop(); }
});
test('P510 살아남은 변이 막기: 고칠 것으로 닫힌 병합의 원래 일은 고치는 중(held는 넘기거나 갈음되면 아님)', () => {
  const u = { status: 'done' };
  assert.equal(LW.unitLaneState(u, { status: 'failed', meta: { review: { verdict: 'fix' } } }), 'fixing');
  assert.equal(LW.unitLaneState(u, { status: 'failed', meta: { review: { verdict: 'held', held: 'cap' } } }), 'held');
  assert.equal(LW.unitLaneState(u, { status: 'failed', meta: { review: { verdict: 'held', held: 'cap', go: { at: 1 } } } }), 'failed');
  assert.equal(LW.unitLaneState(u, { status: 'failed', meta: {} }), 'failed');
  assert.equal(LW.unitLaneState({ status: 'open', origin: 'merge_fix' }, null), 'fixing');
});
