// P510 단위 시험: 지시서 기록·검증 봇 걷기(레인 개편 M4.3). 2026-12-10: 병합 봇(merger)을 걷어 보고 합치기(C2~C6)와 C2 고정값(fixtures/p510-before.json)도 걷었다.
// 걷은 병합 봇의 동사·깃발이 한 줄로 거절되는 것을 함께 본다.
// 진짜 저장소·전달 대기열·Branch와 진짜 git 저장소(합칠 브랜치 dev, 워커 워크트리), 가짜 에이전트·잠재우기·끄기·띄우기(p267·p506 시험의 틀). herdr·hc와 claude 없이 돈다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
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
async function board({ m = M, dir = repo(), settings = { language: 'ko' }, // P421: 옛 한국어 글은 한국어 판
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
  return { b, m, dir, ws, store, add, worker, plan, lane, toS, units, workLog, evs, acts, U, stop, settings, mkQueue };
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

const slashP = (p) => path.resolve(p).split(path.sep).join('/');


const doneTexts = (x, lead) => x.toS(lead).filter((d) => d.text.includes('을 닫았다')).map((d) => d.text);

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

// ---------- C7 검증 봇과 병합 봇이 없다 ----------
test('P510 C7 검증 봇·병합 봇 이름이 없다: 설정 키·봇 표·판 API·명령·안내·허용 규칙', async () => {
  const S = await import(new URL('settings.mjs', NEW_SRC).href);
  const CC = await import(new URL('cli-contract.mjs', NEW_SRC).href);
  const BR = await import(new URL('branch.mjs', NEW_SRC).href);
  const O = await import(new URL('orchestration.mjs', NEW_SRC).href);
  assert.deepEqual(Object.keys(S.SETTINGS).filter((k) => /^(checker|merger)/.test(k)), []);
  assert.deepEqual(S.HELPER_AGENTS.map((a) => a.id), ['todoTidy']);
  assert.ok(!S.BOT_LAUNCHER_KEYS.some((k) => /checker|merger/.test(k.launcher)));
  assert.ok(!CC.VERB_NAMES.includes('check') && !CC.VERB_NAMES.includes('merge'));
  assert.ok(!CC.WAIT_STATUS.includes('checking'));
  for (const w of ['--no-check', 'checker', '--no-review', 'merger']) assert.ok(!JSON.stringify(CC.VERBS).includes(w), w);
  assert.ok(!BR.ATRIUM_ALLOW.some((r) => /\b(atrium|mtask) (check|merge)\b/.test(r)));
  assert.ok(!('check' in O.VERB_OP) && !('merge' in O.VERB_OP));
  for (const f of ['checker.mjs', 'checker-guide.md', 'merger.mjs', 'merger-guide.md', 'merger-guide.ko.md', 'merger-review.md', 'merger-review.ko.md', 'texts/merger.mjs']) assert.ok(!fs.existsSync(new URL(f, NEW_SRC)), f);
  const x = await board({ dir: repo() });
  try {
    const lead = x.add('lead');
    const handlers = (await import(new URL('bots.mjs', NEW_SRC).href)).botsHandlers(x.b);
    assert.deepEqual(Object.keys(handlers).sort(), ['bots.status']);
    assert.equal(handlers['bots.status']().check, undefined); assert.equal(handlers['bots.status']().merge, undefined);
    assert.deepEqual(x.b.branch.guideVerb(lead, { topic: 'checker' }), {});
    assert.equal(x.b.branch.checker, undefined); assert.equal(x.b.checker, undefined);
    assert.equal(x.b.branch.merger, undefined); assert.equal(x.b.merger, undefined);
    assert.throws(() => x.b.branch.dispatch('check', lead, { action: 'go', id: 'u1', why: 'x' }), (e) => e.code === 'unknown_op', 'check 동사는 없다');
  } finally { await x.stop(); }
});

test('P510 C7 걷은 병합 봇의 동사·깃발: 판은 merger_removed 한 줄로 거절하고(착지는 atrium land), 하네스 CLI는 보드에 닿기 전에 종료 코드 2', async () => {
  const x = await setup({ dir: repo() });
  const { lead, w } = x;
  w.noDone = true;
  try {
    const go = await Promise.resolve().then(() => x.b.branch.dispatch('merge', lead, { action: 'go', id: 'u1', why: 'x' })).catch((e) => e);
    assert.equal(go.code, 'merger_removed'); assert.match(go.message, /병합 봇은 걷었다: atrium merge go은 이제 없다\. 착지는 atrium land/);
    const g = await Promise.resolve().then(() => x.b.branch.guideVerb(lead, { topic: 'merger' })).catch((e) => e);
    assert.equal(g.code, 'merger_removed');
    await assign(x, lead, w); await until(() => w.texts.length);
    const d = await x.U().doneVerb(w, { result: 'failed', to: 'worker', text: 'x' }).catch((e) => e);
    assert.equal(d.code, 'merger_removed'); assert.match(d.message, /done --to worker/);
    assert.ok(x.store.openTryOf(w.sessionId), '거절이면 일은 열린 채');
  } finally { await x.stop(); }
  const BIN = fileURLToPath(new URL('../bin/atrium-child.mjs', import.meta.url));
  const env = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot || '', ATRIUM_LANG: 'ko', ATRIUM_PORT: '1', ATRIUM_SESSION_ID: 's', ATRIUM_SESSION_TOKEN: 't' };
  for (const [args, what] of [[['merge', 'go', 'u1', '--why', 'x'], 'atrium merge go'], [['guide', 'merger'], 'atrium guide merger'], [['prompt', 'w1', 'x', '--no-review'], '--no-review'], [['child', 'w1', '--no-review'], '--no-review'], [['done', 'failed', 'x', '--to', 'worker'], 'done --to worker']]) {
    const r = spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8', env, windowsHide: true, timeout: 20000 });
    assert.equal(r.status, 2, args.join(' ') + ': ' + r.stdout + r.stderr);
    assert.ok((r.stdout + r.stderr).includes('병합 봇은 걷었다: ' + what), args.join(' ') + ': ' + r.stdout + r.stderr);
  }
});

// ---------- C8 비용 ----------
test('P510 C8 맡기기·done 길: 새 조회는 모두 색인을 탄다, --review 워커의 done은 저장소 파일을 merge.json 한 번만 읽는다, 경로 없는 맡기기는 파일을 보지 않는다', async () => {
  const x = await setup({ dir: repo() });
  const { lead, w } = x;
  w.noDone = true;
  const sqls = []; const st0 = x.store.st.bind(x.store); x.store.st = (q) => { sqls.push(q); return st0(q); };
  const reads = []; const r0 = fs.readFileSync;
  fs.readFileSync = function (p, ...a) { reads.push(String(p)); return r0.call(this, p, ...a); };
  try {
    reads.length = 0;
    await assign(x, lead, w, { landReview: true });
    assert.ok(!reads.some((p) => /briefs|\.md$/.test(p)), '경로 없는 맡기기는 지시서를 읽지 않는다: ' + reads.join(', '));
    await until(() => w.texts.length);
    reads.length = 0; sqls.length = 0;
    const out = await x.U().doneVerb(w, { result: 'ok', text: '끝' });
    assert.equal(out.land, 'wait', '--review 일은 착지 대기로 부모에게');
    const inRepo = (p) => slashP(p).toLowerCase().startsWith(slashP(x.dir).toLowerCase());
    const names = reads.filter(inRepo).map((p) => path.basename(p));
    assert.ok(names.filter((n) => n === 'merge.json').length <= 1, 'merge.json은 판정 때 한 번까지: ' + names.join(', '));
    assert.deepEqual([...new Set(names)].filter((n) => !['merge.json', 'docs.json', 'exclude', '.gitignore'].includes(n)), [], '그 밖의 저장소 파일을 읽지 않는다');
    const plan = (q) => x.store.db.prepare('EXPLAIN QUERY PLAN ' + q).all(...Array((q.match(/\?/g) || []).length).fill('x')).map((r) => r.detail).join(' | ');
    for (const q of [...new Set(sqls)].filter((q) => /work_units/.test(q) && /origin = \?/.test(q))) assert.match(plan(q), /USING (COVERING )?INDEX/, q);
    assert.match(plan("SELECT * FROM work_units WHERE origin = 'merge' AND status = 'open' ORDER BY created_at"), /work_units_origin/, '판이 뜰 때 옛 합치기 일 찾기');
    assert.match(plan('SELECT * FROM work_units WHERE origin = ? ORDER BY created_at'), /work_units_origin/);
    assert.match(plan("SELECT t, data FROM events WHERE session_id = ? AND kind = 'unit_followup' ORDER BY id"), /events_session/);
  } finally { fs.readFileSync = r0; await x.stop(); }
});
