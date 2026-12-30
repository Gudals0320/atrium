// P321 단위 시험: 빠른 워크트리 세션(worktree-session.mjs, worktree-names.mjs)과 착지 맡기기(land.request → 그 세션이 atrium land → work-units done).
// 2026-12-10: 병합 봇을 걷어 "병합 맡기기"(merger에게)는 "착지 맡기기"(세션 스스로)가 됐다. 세션이 받을 수 없으면 그 리포 head에게 결정 카드.
// p267 시험의 가짜 판(진짜 저장소·전달 대기열·Branch·진짜 git)을 쓴다. herdr·hc와 claude 없이 돈다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { Store } from '../src/store.mjs';
import { newRuntime, applyHook, applyTermStatus, deriveState } from '../src/state.mjs';
import { workspaceOf } from '../src/git.mjs';
import { DeliveryQueue } from '../src/delivery.mjs';
import { Branch } from '../src/branch.mjs';
import { promptTask } from '../src/text.mjs';
import { WorktreeSessions, autoName, nameFromPrompt, launchPlan, quickHeader, mergeRequestHeader, mergeRequestSpec, wtBranch, wtDir, WT_NAME_RE, humanCardQuestion, whyText } from '../src/worktree-session.mjs';
import { landGit } from '../src/land-git.mjs';
import { until } from './wait.mjs'; // P405: 공통 상한(부하에 견디는 기다림)

const tmp = (p = 'mtask-p321-') => fs.mkdtempSync(path.join(os.tmpdir(), p));
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const G = (dir, ...a) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...a], { encoding: 'utf8', windowsHide: true }).trim();

// ---------- 시험 저장소: 합칠 브랜치 dev가 본 체크아웃에 걸려 있다. 하위마다 워크트리와 커밋 ----------
function repo() {
  const dir = tmp();
  G(dir, 'init', '-q', '-b', 'dev');
  fs.writeFileSync(path.join(dir, 'a.txt'), 'a\n');
  G(dir, 'add', '.'); G(dir, 'commit', '-q', '-m', 'init');
  return dir;
}
function worktree(dir, name, { commit = true, file = name + '.txt', text = name + '\n' } = {}) {
  const wt = path.join(dir, '.claude', 'worktrees', name);
  G(dir, 'worktree', 'add', '-q', '-b', 'worktree-' + name, wt, 'dev');
  if (commit) { fs.writeFileSync(path.join(wt, file), text); G(wt, 'add', '.'); G(wt, 'commit', '-q', '-m', 'work ' + name); }
  return wt;
}

// ---------- 가짜 판(p180 시험의 틀 + 잠재우기·끄기·띄우기) ----------
async function board({ dir = repo(), settings = {}, spawnFail = false, trust = true, lang = 'ko' } = {}) { // P420 lang: 판 언어(옛 시험은 한국어 판)
  const trustDirs = trust ? [dir] : [];
  const store = new Store(path.join(tmp('mtask-p321db-'), 'board.db'));
  const ws = await workspaceOf(dir);
  try { store.insertWorkspace({ ...ws, createdAt: 1 }); } catch {}
  const cfg = { profile: 'dev', terminalSession: 'atrium-dev-p321test', port: 0, dataDir: dir, sessionsDir: path.join(dir, 'sessions'), inputQuietMs: 3000, submitConfirmMs: 3000, deliveryMaxWaitMs: 60000, submitRetries: 0 };
  const events = [];
  const b = {
    cfg, boardLang: () => lang, apiToken: 'board-api-token', store, sessions: new Map(), bus: new EventEmitter(), killing: new Set(), spawned: [], killed: [], slept: [], events,
    api: { broadcast: (e, v) => events.push([e, v]) }, log: () => {}, requireTerminal: () => {},
    adapter: { backend: 'hc', connected: true, readScreen: async () => '', agentKinds: async () => [{ kind: 'claude' }, { kind: 'codex' }] },
    hooked: (s) => s.rt.hooked !== false,
    summary: (s) => { const d = deriveState(s.rt); return { state: s.rt.sleep ? 'sleeping' : d.state, ask: d.ask || null, error: d.error || null }; },
    ensureLink(from, to, patch = {}) {
      let l = store.linkByPair(from, to);
      if (!l) { l = { linkId: 'l' + crypto.randomBytes(4).toString('hex'), from, to, role: patch.role ?? null, spawned: !!patch.spawned, observed: !!patch.observed, createdAt: Date.now() }; store.insertLink(l); }
      return store.getLink(l.linkId);
    },
    linkEvent(l, kind, text = null, data = null) { return store.addLinkEvent(l.linkId, kind, text, data); },
    broadcastSession(s) { if (b.sessions.has(s.sessionId)) b.bus.emit('session', s, b.summary(s)); },
    async resolveWorkspace(ref) { return { key: ref || ws.key }; },
    async spawn(p) {
      if (spawnFail) throw Object.assign(new Error('터미널 없음'), { code: 'terminal_down' });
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
  b.queue = new DeliveryQueue({
    store, cfg,
    view: (sid) => { const s = b.sessions.get(sid); if (!s) return { closed: true }; return { state: deriveState(s.rt).state, agentPresent: s.rt.term.present, termConnected: true, lastUserInputAt: 0, closed: false, kind: s.kind, hooked: b.hooked(s) }; },
    send: async (sid, text) => { if (b.stopped) return; const s = b.sessions.get(sid); if (s && s.rt.sleep) { s.rt.sleep = null; } if (s && s.agent) setTimeout(() => s.agent(text), 5); },
  });
  b.queue.start();
  b.resolve = (ref) => { const s = [...b.sessions.values()].find((x) => x.sessionId === ref || x.name === ref); if (!s) throw Object.assign(new Error('없음'), { code: 'not_found' }); return s; };
  b.cfg.claudeJson = path.join(tmp('mtask-p321cj-'), 'claude.json');
  fs.writeFileSync(b.cfg.claudeJson, JSON.stringify({ projects: trustDirs.reduce((o, d) => ({ ...o, [path.resolve(d).split(path.sep).join('/')]: { hasTrustDialogAccepted: true } }), {}) }));
  b.branch = new Branch(b, { readyWaitMs: 30, submitWaitMs: 10, noticeBatchMs: 20, verbs: { pollMs: 15, settleMs: 800, turnGraceMs: 300, answerGraceMs: 200 }, land: { cleanDelayMs: 50, closeDelayMs: 20 } });
  b.wtSessions = new WorktreeSessions(b, { trustWaitMs: 50 });
  b.queue.on('delivery', (d) => { if (['confirmed', 'unconfirmed', 'failed', 'cancelled'].includes(d.status)) b.branch.onDeliveryEnd(d); });
  const add = (name, { kind = 'claude', hooked = kind === 'claude', workMs = 40, onText = null, cwd = dir, ...extra } = {}) => {
    const s = { sessionId: crypto.randomUUID(), name, cwd, paneId: name + ':p1', agentName: name, permissionMode: 'manual', kind, origin: 'board', parentSessionId: null, workspaceKey: ws.key, rt: newRuntime({ kind, hooked }), createdAt: Date.now(), ...extra };
    s.rt.term.present = true; s.rt.phase = 'running'; applyTermStatus(s.rt, 'idle');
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
        if (hooked) applyHook(s.rt, { hook_event_name: 'Stop', last_assistant_message: '답' });
        applyTermStatus(s.rt, 'idle');
        b.broadcastSession(s);
      }, s.workMs ?? workMs);
    };
    b.broadcastSession(s);
    return s;
  };
  const U = () => b.branch.units;
  const worker = (name, wt, { parent, result = 'ok', text = null, kind = 'claude' } = {}) => add(name, { cwd: wt, kind, parentSessionId: parent.sessionId, onText: async (t, s) => { if (t.includes('맡긴 일 u')) s.doneOut = await U().doneVerb(s, { result, text: text || name + ': 브랜치 worktree-' + name + ' 끝냄; 시험 통과' }); } });
  const toS = (s) => store.db.prepare('SELECT * FROM deliveries WHERE session_id = ?').all(s.sessionId);
  const stop = async () => { b.stopped = true; b.queue.stop(); b.branch.notices.stop(); U().stops.stop(); await tick(200); store.close(); };
  return { b, dir, ws, add, worker, U, toS, stop, events };
}
const assign = async (b, lead, name) => { await b.branch.verbs.prompt(lead, { name, text: name + '의 일: 고쳐라' }); };

const norm = (p) => path.resolve(p).toLowerCase();

test('P321 이름: 자동 이름 wt-<월일>-<a…z>, 겹치면 다음 글자, 첫 지시의 영문 낱말로 짓기', () => {
  const d = new Date(2026, 10, 23);
  assert.equal(autoName(d, []), 'wt-1123-a');
  assert.equal(autoName(d, ['wt-1123-a', 'WT-1123-B']), 'wt-1123-c');
  const all = 'abcdefghijklmnopqrstuvwxyz'.split('').map((c) => 'wt-1123-' + c);
  assert.equal(autoName(d, all), 'wt-1123-27');
  assert.equal(nameFromPrompt('Login bug 고치기'), 'login-bug');
  assert.equal(nameFromPrompt('fix the search results page now'), 'fix-the-search');
  assert.equal(nameFromPrompt('로그인 버그'), null);
  assert.equal(nameFromPrompt('2 bugs'), 'wt-2-bugs');
  assert.equal(nameFromPrompt(''), null);
  for (const n of ['wt-1123-a', 'login-bug', 'a']) assert.ok(WT_NAME_RE.test(n), n);
  for (const n of ['Login', '1abc', 'a_b', 'a'.repeat(33), '']) assert.ok(!WT_NAME_RE.test(n), n);
});

test('P321 띄우는 길: Claude Code는 claude -w, 다른 하네스는 git worktree add -b worktree-<이름> <리포>/.atrium/worktrees/<이름> <기준>', () => {
  const root = path.resolve('/repo/x');
  assert.deepEqual(launchPlan({ kind: 'claude', root, name: 'a1' }), { via: 'claude-w', cwd: root, worktree: 'a1' });
  const p = launchPlan({ kind: 'codex', root, name: 'a1', base: 'dev' });
  assert.equal(p.via, 'git');
  assert.equal(p.cwd, path.join(root, '.atrium', 'worktrees', 'a1'));
  assert.deepEqual(p.git, ['-C', root, 'worktree', 'add', '-b', 'worktree-a1', path.join(root, '.atrium', 'worktrees', 'a1'), 'dev']);
  assert.equal(launchPlan({ kind: 'pi', root, name: 'b' }).git[7], 'HEAD');
  assert.equal(wtBranch('a1'), 'worktree-a1');
});

test('P321 머리: 첫 지시 앞 판 줄 둘(관계 동료/독립, 끝내는 법)은 카드의 지시에서 떨어지고 착지 맡기기 머리도 같다', () => {
  const h = quickHeader({ head: 'lead', name: 'a1' });
  const lines = h.split('\n');
  assert.equal(lines.length, 2);
  assert.match(lines[0], /^\[Atrium\] 관계: 너는 @lead의 동료다/);
  assert.match(lines[1], /브랜치 worktree-a1/);
  assert.match(lines[1], /착지 맡기기/); assert.doesNotMatch(lines[1], /merger/);
  assert.equal(promptTask(h + '\n\n고쳐라'), '고쳐라');
  assert.match(quickHeader({ name: 'a1' }), /^\[Atrium\] 관계: 너는 사람이 판에서 띄운 워크트리 세션이다/);
  const m = mergeRequestHeader({ unitId: 'u1', head: null, kind: 'codex', target: 'dev' });
  assert.equal(m.split('\n').length, 3);
  assert.match(m, /착지를 맡겼다\(일 u1, 보고는 사람/); assert.match(m, /`git merge dev`/); assert.match(m, /`atrium land`/); assert.doesNotMatch(m, /merger/);
  assert.match(mergeRequestHeader({ unitId: 'u1', head: 'lead' }), /보고는 @lead/);
  assert.equal(promptTask(m + '\n\n' + mergeRequestSpec({ branch: 'worktree-a1', tip: 'abcdef1234', ahead: 2, dirty: 0, target: 'dev' })).split('\n')[0], '착지 맡기기: worktree-a1 → dev');
  assert.match(humanCardQuestion({ name: 'a1', kind: 'merge_failed', line: '충돌' }), /^@a1 착지 실패: 충돌$/);
  assert.equal(whyText('no_commits'), '대상보다 앞선 커밋이 없다(착지한 것이 없다)');
});

test('P321 session.worktree: 다른 하네스는 판이 git worktree add 뒤 그 폴더에서, Claude Code는 리포 뿌리에서 -w로, 동료 잇기, 이름 겹침·커밋 없음 거절', async () => {
  const { b, dir, ws, add, stop } = await board();
  try {
    const lead = add('lead');
    const r = await b.wtSessions.create({ workspace: ws.key, name: 'cx1', kind: 'codex', peerOf: lead.sessionId, prompt: 'fix it' });
    const sp = b.spawned.at(-1);
    const slot1 = path.join(dir, '.atrium', 'worktrees', 'wt-1');
    assert.equal(norm(sp.cwd), norm(slot1));
    assert.equal(sp.kind, 'codex'); assert.equal(sp.worktree, undefined);
    assert.match(sp.prompt, /^\[Atrium\] 관계: 너는 @lead의 동료다[\s\S]*\n\nfix it$/);
    assert.ok(fs.existsSync(slot1));
    assert.equal(G(slot1, 'rev-parse', '--abbrev-ref', 'HEAD'), 'worktree-cx1');
    assert.equal(r.worktree.via, 'git'); assert.equal(r.worktree.base, 'dev'); assert.equal(r.peer, 'lead');
    const s = b.sessions.get(r.sessionId);
    assert.deepEqual(b.branch.relIndex().peersOf(s.sessionId).map((p) => p.id), [lead.sessionId]);
    assert.equal(b.branch.relIndex().workParentOf(s.sessionId), null, '일 상위 없음');
    const r2 = await b.wtSessions.create({ workspace: ws.key, name: 'cl1', kind: 'claude' });
    const sp2 = b.spawned.at(-1);
    assert.equal(norm(sp2.cwd), norm(dir)); assert.equal(sp2.worktree, 'cl1'); assert.equal(sp2.prompt, undefined, '첫 지시를 비우면 띄우기만');
    assert.equal(r2.worktree.gate, false); assert.equal(r2.peer, null);
    // claude -w가 워크트리를 만들면 hook 전에도 그 폴더를 세션의 폴더로 본다
    const s2 = b.sessions.get(r2.sessionId);
    fs.mkdirSync(wtDir(dir, 'cl1'), { recursive: true }); fs.writeFileSync(path.join(wtDir(dir, 'cl1'), '.git'), 'gitdir: x\n');
    await until(() => s2.rt.cwd && norm(s2.rt.cwd) === norm(wtDir(dir, 'cl1')));
    await assert.rejects(b.wtSessions.create({ workspace: ws.key, name: 'cx1', kind: 'codex' }), (e) => e.code === 'name_taken');
    await assert.rejects(b.wtSessions.create({ workspace: ws.key, name: 'Bad_Name', kind: 'codex' }), (e) => e.code === 'bad_request');
    G(dir, 'branch', 'worktree-taken');
    await assert.rejects(b.wtSessions.create({ workspace: ws.key, name: 'taken', kind: 'codex' }), (e) => e.code === 'name_taken' && e.why === 'branch_exists');
    const pv = await b.wtSessions.preview({ workspace: ws.key });
    assert.equal(pv.repo, true); assert.match(pv.name, /^wt-\d{4}-[a-z]$/); assert.equal(pv.problem, null); assert.equal(pv.branch, 'worktree-' + pv.name); assert.equal(pv.base, 'dev');
  } finally { await stop(); }
});

test('P321 session.worktree: 띄우기가 실패하면 판이 만든 워크트리와 브랜치를 지운다, 커밋 없는 리포는 needs_commit', async () => {
  const { b, dir, ws, stop } = await board({ spawnFail: true });
  try {
    await assert.rejects(b.wtSessions.create({ workspace: ws.key, name: 'gone', kind: 'codex' }), (e) => e.code === 'terminal_down');
    assert.ok(!fs.existsSync(wtDir(dir, 'gone')));
    assert.equal(G(dir, 'branch', '--list', 'worktree-gone'), '');
  } finally { await stop(); }
  const empty = tmp(); G(empty, 'init', '-q', '-b', 'dev');
  const x = await board({ dir: empty });
  try { await assert.rejects(x.b.wtSessions.create({ workspace: x.ws.key, name: 'n1', kind: 'codex' }), (e) => e.code === 'needs_commit'); } finally { await x.stop(); }
});

test('P321 신뢰 관문: 신뢰 안 받은 리포의 Claude Code는 리포 뿌리에서 -w 없이 띄우고 첫 지시를 붙잡는다', async () => {
  const { b, ws, stop } = await board({ trust: false });
  try {
    const r = await b.wtSessions.create({ workspace: ws.key, name: 'g1', kind: 'claude', prompt: 'go' });
    const sp = b.spawned.at(-1);
    assert.equal(sp.worktree, undefined); assert.equal(sp.prompt, undefined);
    assert.equal(r.worktree.gate, true);
    assert.ok(b.wtSessions.gates.has(r.sessionId));
    assert.match(b.wtSessions.gates.get(r.sessionId).prompt, /\n\ngo$/);
  } finally { await stop(); }
});

// 워크트리 세션: 판이 만든 워크트리 폴더에서 일하고 커밋한다. onText: 병합 맡기기 일 머리를 받으면 done

// 착지 맡기기를 받은 세션: 일 머리를 받으면 land(true면 atrium land와 같은 차례: 판에 계획 → 이 셸의 git → 판에 알림) 뒤 done
async function selfLand(x, s) {
  const p = await x.b.lander.verb(s, { action: 'plan' });
  const r = landGit({ cwd: p.worktree, branch: p.branch, target: p.target, holder: p.holder, push: !!p.push });
  if (!r.ok) throw new Error('land git: ' + JSON.stringify(r));
  return x.b.lander.verb(s, { action: 'done', tip: r.tip, from: r.from, pushed: null, pushError: null });
}
const wtWorker = (x, name, { result = 'ok', commit = true, hold = null, land = true } = {}) => {
  const wt = worktree(x.dir, name, { commit });
  const s = x.add(name, { cwd: wt, onText: async (t, s) => {
    if (hold) await hold;
    if (!t.includes('착지를 맡겼다(일 u')) return;
    if (result === 'ok' && land) s.landOut = await selfLand(x, s);
    try { s.doneOut = await x.U().doneVerb(s, { result, text: name + ': 브랜치 worktree-' + name + ' 착지함; 시험 통과; 사용자가 얻는 것 빠름' }); } catch (e) { s.doneErr = e; }
  } });
  s.git = { isWorktree: true, cwd: wt };
  s.wt = wt;
  return s;
};

test('P321 착지 맡기기(사람): 일을 열고 그 세션이 스스로 atrium land, done ok면 판이 닫고 보관하고 워크트리를 지운다. 카드·봇 세션 없음', async () => {
  const x = await board();
  const { b, dir, toS, stop } = x;
  try {
    const w = wtWorker(x, 'h1');
    const dry = await b.wtSessions.request({ session: w.sessionId, dryRun: true });
    assert.equal(dry.branch, 'worktree-h1'); assert.equal(dry.target, 'dev'); assert.equal(dry.ahead, 1); assert.equal(dry.head, null);
    assert.ok(!('enabled' in dry) && !('mode' in dry) && !('answer' in dry), '병합 봇 칸이 없다');
    const r = await b.wtSessions.request({ session: w.sessionId });
    assert.equal(r.via, 'session');
    const u = b.store.getUnit(r.unit);
    assert.equal(u.origin, 'merge_request'); assert.equal(u.from, w.sessionId); assert.equal(u.meta.human, true); assert.equal(u.meta.target, 'dev');
    await until(() => w.doneOut || w.doneErr);
    assert.ok(!w.doneErr, String(w.doneErr && w.doneErr.message));
    assert.match(w.texts[0], /^\[Atrium\] 관계: 사람이 판에서 이 세션의 착지를 맡겼다\(일 u[0-9a-f]+, 보고는 사람/);
    assert.match(w.texts[0], /`git merge dev`/);
    assert.equal(w.doneOut.land, 'landed'); assert.equal(w.doneOut.claimedBy, 'record');
    assert.equal(G(dir, 'rev-parse', 'dev'), w.landOut.tip || G(w.wt, 'rev-parse', 'HEAD'), '주 체크아웃 dev가 그 세션의 끝 커밋');
    await until(() => b.killed.some((k) => k.name === 'h1'));
    assert.equal(b.killed.find((k) => k.name === 'h1').after, 'archive');
    await until(() => !fs.existsSync(w.wt));
    assert.equal(b.store.getUnit(u.id).status, 'done');
    assert.equal(b.store.openDecisions(w.sessionId).length, 0, '착지했으면 카드 없음');
    assert.equal(b.spawned.length, 0, '병합 봇 세션을 띄우지 않는다');
    assert.equal(b.store.db.prepare("SELECT COUNT(*) AS n FROM work_units WHERE origin IN ('merge', 'merge_fix')").get().n, 0);
    await tick(200);
    assert.equal(toS(w).length, 1, '그 세션에게는 머리 하나뿐');
  } finally { await stop(); }
});

test('P321 착지 맡기기: 착지 전 done ok는 거절(일은 열린 채), done failed는 그 세션의 결정 카드로 사람에게', async () => {
  const x = await board();
  try {
    const w = wtWorker(x, 'n1', { land: false });
    const r = await x.b.wtSessions.request({ session: w.sessionId });
    await until(() => w.doneOut || w.doneErr);
    assert.equal(w.doneErr && w.doneErr.code, 'not_landed');
    assert.equal(x.b.store.getUnit(r.unit).status, 'open');
  } finally { await x.stop(); }
  const y = await board();
  try {
    const w = wtWorker(y, 'f1', { result: 'failed' });
    await y.b.wtSessions.request({ session: w.sessionId });
    await until(() => w.doneOut);
    assert.equal(w.doneOut.claimedBy, 'record');
    await until(() => y.b.store.openDecisions(w.sessionId).length === 1);
    assert.match(y.b.store.openDecisions(w.sessionId)[0].question, /^@f1 착지 실패: f1: 브랜치/);
  } finally { await y.stop(); }
});

test('P321 착지 맡기기(head 동료): from = head, done은 head에게 보통 done 글로, 사람 결정 카드는 없다', async () => {
  const x = await board();
  const { b, add, toS, stop } = x;
  try {
    const lead = add('lead');
    const w = wtWorker(x, 'p1');
    b.branch.setRelation(lead, w, 'peer', { source: 'user', by: 'user', quiet: true });
    const r = await b.wtSessions.request({ session: w.sessionId });
    assert.equal(r.head, 'lead'); assert.equal(r.via, 'session');
    assert.equal(b.store.getUnit(r.unit).from, lead.sessionId);
    await until(() => w.doneOut);
    assert.match(w.texts[0], /보고는 @lead/);
    assert.equal(w.doneOut.land, 'landed');
    await until(() => toS(lead).some((d) => /@p1가 일 u[0-9a-f]+\("착지 맡기기: worktree-p1 → dev"\)을 닫았다: ok/.test(d.text)));
    assert.equal(b.store.openDecisions(w.sessionId).length, 0);
  } finally { await stop(); }
});

test('P321 착지 맡기기: 받을 수 없는 세션(에이전트 아님)이면 head에게 결정 카드, head가 없으면 no_head. 워크트리 아님·커밋 없음·바쁨 거절', async () => {
  const x = await board();
  try {
    const wt = worktree(x.dir, 'sh1');
    const sh = x.add('sh1', { cwd: wt, kind: 'shell' }); sh.git = { isWorktree: true, cwd: wt };
    assert.equal((await x.b.wtSessions.request({ session: sh.sessionId, dryRun: true })).via, 'head');
    await assert.rejects(x.b.wtSessions.request({ session: sh.sessionId }), (e) => e.code === 'no_head');
    const lead = x.add('lead');
    x.b.branch.setRelation(lead, sh, 'peer', { source: 'user', by: 'user', quiet: true });
    const r = await x.b.wtSessions.request({ session: sh.sessionId });
    assert.equal(r.via, 'head'); assert.equal(r.unit, undefined);
    const cards = x.b.store.openDecisions(lead.sessionId);
    assert.equal(cards.length, 1); assert.match(cards[0].question, /^@sh1의 브랜치 착지/);
    assert.equal(x.b.store.db.prepare('SELECT COUNT(*) AS n FROM work_units').get().n, 0, '일을 만들지 않는다');
    const e0 = wtWorker(x, 'e0', { commit: false });
    await assert.rejects(x.b.wtSessions.request({ session: e0.sessionId }), (e) => e.code === 'no_commits');
    const root = x.add('root');
    await assert.rejects(x.b.wtSessions.request({ session: root.sessionId }), (e) => e.code === 'not_worktree');
  } finally { await x.stop(); }
  const z = await board();
  try {
    // P430: 거절을 본 뒤에 done을 푼다(바쁨 창이 짧아 두 번째 요청이 열리던 것)
    let release; const hold = new Promise((r) => { release = r; });
    const w = wtWorker(z, 'b1', { hold });
    await z.b.wtSessions.request({ session: w.sessionId });
    await assert.rejects(z.b.wtSessions.request({ session: w.sessionId }), (e) => e.code === 'busy');
    release();
    await until(() => w.doneOut);
    assert.equal(w.doneOut.land, 'landed');
  } finally { await z.stop(); }
});

test('P321 착지 맡기기: 판 API는 land.request, 옛 merge.request는 같은 처리기(옛 창 호환)', async () => {
  const x = await board();
  try {
    const h = x.b.wtSessions.handlers ? x.b.wtSessions.handlers() : null;
    if (!h) return;
    assert.equal(typeof h['land.request'], 'function'); assert.equal(typeof h['merge.request'], 'function');
  } finally { await x.stop(); }
});

test('P420 en 판: 빠른 워크트리 세션의 첫 머리와 창 오류는 판 언어(영어)', async () => {
  const { b, ws, add, stop } = await board({ lang: 'en' });
  try {
    add('lead');
    await b.wtSessions.create({ workspace: ws.key, name: 'en1', kind: 'codex', prompt: 'fix it' });
    const sp = b.spawned.at(-1);
    assert.match(sp.prompt, /^\[Atrium\] Relationship: you are a worktree session a person started on the board[\s\S]*"Hand off landing"[\s\S]*\n\nfix it$/);
    assert.ok(!/[\uAC00-\uD7A3]/.test(sp.prompt), sp.prompt);
    assert.equal(promptTask(sp.prompt), 'fix it');
    await assert.rejects(b.wtSessions.create({ workspace: ws.key, name: 'Bad_Name', kind: 'codex' }), (e) => e.code === 'bad_request' && /^The name must start/.test(e.message));
    await assert.rejects(b.wtSessions.request({ session: 'lead' }), (e) => e.code === 'not_worktree' && /^@lead is not working on a worktree branch/.test(e.message));
  } finally { await stop(); }
});
