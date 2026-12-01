// P412 시험: 워크트리에서 일하던 세션은 잠재웠다 깨우거나(sleep.mjs) 판이 다시 뜬 뒤(J1 recoverSession·relaunchIfEmpty) 다시 열어도(user-close·recall) 그 워크트리에서 잇는다.
// - 제 워크트리(rt.home) 기록: 띄운 뒤 첫 hook의 cwd가 띄운 폴더 밖의 링크 워크트리일 때만(진짜 git, SessionStart는 http hook이 없다). 옛 세션은 띄운 뒤 2분 안의 첫 워크트리 git 이벤트로 채운다
// - 워크트리가 지워졌으면: 저절로 깨우기·복구는 잇지 않고(보낼 글 취소) 부모에게 브랜치와 두 경로를 적어 알리고, 사람이 깨우기·다시 열기는 주 체크아웃에서 잇되 첫 글로 알린다
// - 불변식: 어느 이어 가기 길도 제 워크트리를 아는 세션을 주 체크아웃에서 조용히 띄우지 않는다
// - merger 판정(workCwd·planFor): 지금 폴더가 워크트리가 아니면 제 워크트리로 판정하고, 없으면 worktree_gone과 부모 글 한 줄
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { homeFrom, homeFromEvents, resumeCwdOf, humanWake, goneParentText, goneSessionText, inside, HOME_EARLY_MS } from '../src/home-wt.mjs';
import { Sleeper } from '../src/sleep.mjs';
import { newRuntime, applyAgentDetected, applyTermStatus, deriveState } from '../src/state.mjs';
import { transcriptPathFor } from '../src/launch.mjs';
import { Backend } from '../src/backend.mjs';
import { Store } from '../src/store.mjs';
import { reopenSession } from '../src/user-close.mjs';
import { workCwd, homeNoteOf, Merger } from '../src/merger.mjs';
import { until } from './wait.mjs';
import { Recall } from '../src/recall.mjs';
import { pathKey, normPath } from '../src/workspaces.mjs';

const tmp = (p = 'mtask-p412-') => fs.mkdtempSync(path.join(os.tmpdir(), p));
const slash = (p) => path.resolve(p).split(path.sep).join('/');
const ID = (n) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000412`;
const git = (cwd, ...a) => execFileSync('git', ['-C', cwd, ...a], { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }).trim();

// 시험 리포와 링크 워크트리(진짜 git)
function repoWithWorktree() {
  const main = tmp(), wt = path.join(tmp(), 'w1');
  git(main, 'init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(main, 'a.txt'), 'a\n');
  git(main, 'add', '-A'); git(main, '-c', 'user.email=t@example.com', '-c', 'user.name=t', 'commit', '-qm', 'init');
  git(main, 'worktree', 'add', '-q', '-b', 'worktree-w1', wt);
  return { main: slash(main), wt: slash(wt) };
}

test('P412 제 워크트리: 띄운 폴더 밖의 링크 워크트리만, 띄운 폴더가 그 안이면 기록하지 않는다', () => {
  const s = { cwd: 'C:/r/main' };
  assert.equal(homeFrom(s, { isRepo: true, isWorktree: false, root: 'C:/r/main' }), null, '주 체크아웃');
  assert.equal(homeFrom(s, { isRepo: false }), null);
  assert.deepEqual(homeFrom(s, { isRepo: true, isWorktree: true, root: 'E:/wt/r/w1', branch: 'worktree-w1', commonDir: 'C:/r/main/.git' }), { path: 'E:/wt/r/w1', branch: 'worktree-w1', commonDir: 'C:/r/main/.git' });
  assert.equal(homeFrom({ cwd: 'E:/wt/r/w1/sub' }, { isRepo: true, isWorktree: true, root: 'E:/wt/r/w1' }), null, '띄운 폴더가 워크트리 안(다른 하네스의 --worktree)');
  assert.ok(inside('E:/WT/r/w1/x', 'e:/wt/r/w1') && !inside('E:/wt/r/w10', 'E:/wt/r/w1'), '대소문자 무시, 접두어만 같은 폴더는 아니다');
  // 옛 세션 채우기: 띄운 뒤 2분 안의 첫 워크트리 git 이벤트
  const t0 = 1000000;
  const ev = (dt, d) => ({ kind: 'git', t: t0 + dt, data: d });
  assert.equal(homeFromEvents({ cwd: 'C:/r/main', createdAt: t0 }, [ev(100, { isWorktree: false, root: 'C:/r/main' }), ev(3000, { isWorktree: true, root: 'E:/wt/r/w1', branch: 'worktree-w1' })]).path, 'E:/wt/r/w1');
  assert.equal(homeFromEvents({ cwd: 'C:/r/main', createdAt: t0 }, [ev(HOME_EARLY_MS + 1, { isWorktree: true, root: 'E:/wt/r/w1' })]), null, '늦게 들어간 워크트리(cd)는 제 워크트리가 아니다');
});

test('P412 이어 갈 폴더: 제 워크트리가 있으면 그 폴더, 지워졌으면 gone, 사람 깨우기만 human', () => {
  const home = { path: 'E:/wt/r/w1', branch: 'worktree-w1' };
  const s = { cwd: 'C:/r/main', rt: { home } };
  assert.deepEqual(resumeCwdOf(s, { exists: () => true }), { cwd: 'E:/wt/r/w1', home, gone: false });
  assert.deepEqual(resumeCwdOf(s, { exists: () => false }), { cwd: 'C:/r/main', home, gone: true });
  assert.deepEqual(resumeCwdOf({ cwd: 'C:/r/main', rt: {} }), { cwd: 'C:/r/main', home: null, gone: false });
  assert.ok(humanWake('hand') && humanWake('revive:user'));
  for (const w of ['delivery', 'schedule', 'atrium:lead', 'repo:hand', 'revive:agent:lead', 'recover']) assert.equal(humanWake(w), false, w);
  // 글: 브랜치와 두 경로
  for (const t of [goneParentText({ name: 'w1', home, main: 'C:/r/main', why: 'delivery' }), goneSessionText({ home, main: 'C:/r/main' })]) {
    assert.ok(t.includes('worktree-w1') && t.includes('E:/wt/r/w1') && t.includes('C:/r/main'), t);
  }
});

test('P412 기록: 띄운 뒤 첫 hook의 cwd가 링크 워크트리면 rt.home, 주 체크아웃에서 시작한 세션의 cd는 기록하지 않는다(진짜 git)', async () => {
  const { main, wt } = repoWithWorktree();
  const { b, s } = board({ cwd: main });
  const hook = (ev, cwd) => b.processHook({ 'x-mt-session': s.sessionId, authorization: 'Bearer t' }, JSON.stringify({ hook_event_name: ev, session_id: s.sessionId, cwd }));
  hook('UserPromptSubmit', main); // 띄운 뒤 첫 hook: 주 체크아웃
  hook('PostToolUse', wt); // 리드가 cd로 워크트리에 들어감(첫 hook이 아님)
  await new Promise((r) => setTimeout(r, 1500));
  assert.equal(s.rt.home, undefined, '주 체크아웃에서 시작한 세션의 cd는 제 워크트리가 아니다');
  s.rt.hooksSinceLaunch = 0; // 다시 띄움
  hook('UserPromptSubmit', wt); // claude -w: 첫 hook이 워크트리
  await until(() => s.rt.home);
  assert.equal(s.rt.home.path.toLowerCase(), wt.toLowerCase());
  assert.equal(s.rt.home.branch, 'worktree-w1');
  assert.equal(b.store.getSession(s.sessionId).runtime.home.branch, 'worktree-w1', '판 DB(runtime)에 남는다');
  assert.ok(b.store.events({ sessionId: s.sessionId }).some((e) => e.kind === 'home_worktree'));
  hook('SessionEnd', main); // 잠재우는 /exit 뒤 hook은 주 체크아웃
  s.rt.hooksSinceLaunch = 0; hook('UserPromptSubmit', main); // 주 체크아웃에서 다시 띄워져도(옛 판) 지우지 않는다
  await new Promise((r) => setTimeout(r, 800));
  assert.equal(s.rt.home.path.toLowerCase(), wt.toLowerCase(), '주 체크아웃으로 돌아가도 지우지 않는다');
  // 옛 세션 채우기(판 DB의 git 이벤트)
  const s2 = addSession(b, { n: 2, cwd: main });
  b.store.addEvent(s2.sessionId, 'git', { cwd: main, root: main, branch: 'main', isWorktree: false }, s2.createdAt + 10);
  b.store.addEvent(s2.sessionId, 'git', { cwd: wt, root: wt, branch: 'worktree-w1', isWorktree: true }, s2.createdAt + 2000);
  assert.equal(b.fillHomes(), 1);
  assert.equal(s2.rt.home.path, wt); assert.equal(s2.rt.home.via, 'git_event');
  assert.equal(b.fillHomes(), 0, '한 번만');
  b.store.close();
});

// 진짜 판(Backend)과 판 DB, 가짜 터미널(p227 꼴). calls: 패널을 만든 폴더·띄운 폴더
function board({ cwd = tmp() } = {}) {
  const dir = tmp(), projects = tmp();
  const b = new Backend({ quietMs: 600000, port: 0, logDir: dir, sessionsDir: path.join(dir, 'sessions'), claudeJson: path.join(dir, 'none.json'), claudeCommand: 'claude', hookTimeoutSec: 2 });
  b.cfg.claudeProjects = projects;
  b.store = new Store(path.join(dir, 'board.db'));
  b.sessions = new Map();
  const calls = [], sent = [];
  b.adapter = {
    connected: true,
    waitShellReady: async () => true,
    startAgent: async (o) => { calls.push(['start', o.cwd || null, o.args]); return { agent: { launchPending: true }, argv: ['claude', ...(o.args || [])] }; },
    createWorkspace: async (o) => { calls.push(['workspace', o.cwd]); return { paneId: 'w9:p1', workspaceId: 'w9' }; },
    refreshSubscription: async () => {},
    getPane: async () => null,
    sendText: async () => {}, paneKeys: async () => {},
  };
  b.queue = { enqueue: (sid, text) => { const d = { deliveryId: 'd' + sent.length, sessionId: sid, text }; sent.push(d); return d; }, cancelSession: () => {}, pending: () => 0, onUserPromptSubmit: () => true };
  b.broadcastSession = () => {};
  b.api = { broadcast: () => {} };
  b.requireTerminal = () => {};
  const s = addSession(b, { n: 1, cwd });
  return { b, s, calls, sent, dir, projects };
}
function addSession(b, { n, cwd, parent = null }) {
  const rt = newRuntime({ kind: 'claude', hooked: true });
  const s = { sessionId: ID(n), name: 'w' + n, cwd, paneId: null, termWorkspaceId: null, agentName: 'w' + n, model: 'haiku', effort: null, permissionMode: 'manual', settingsPath: 'C:/d/s.json', hookToken: 't', resumeArgv: ['claude', '--resume', ID(n)], resumeVerified: false, createdAt: Date.now() - 60000, closedAt: null, seenAt: null, touchedAt: null, rt, lastState: null, kind: 'claude', origin: 'board', parentSessionId: parent, workspaceKey: 'k', flavor: null, extraArgs: [], startCommand: '' };
  b.store.insertSession({ ...s, runtime: rt });
  b.sessions.set(s.sessionId, s);
  const tx = transcriptPathFor(b.cfg.claudeProjects, cwd, s.sessionId);
  fs.mkdirSync(path.dirname(tx), { recursive: true }); fs.writeFileSync(tx, '{}\n');
  return s;
}

// 가짜 판으로 잠재우기·깨우기(p21 꼴)
function sleepBoard({ cwd, home, parent = true }) {
  const events = [], calls = [], sent = [];
  const sessions = new Map();
  const store = { saveRuntime: () => {}, updateSession: () => {}, addEvent: (sid, kind, data) => events.push({ sid, kind, data }) };
  const queue = new EventEmitter(); queue.items = []; queue.pending = (sid) => queue.items.filter((d) => d.sessionId === sid).length;
  queue.cancelSession = (sid, reason) => { queue.items = queue.items.filter((d) => { if (d.sessionId !== sid) return true; d.status = 'cancelled'; d.reason = reason; return false; }); };
  queue.enqueue = (sid, text) => { const d = { deliveryId: 'd' + sent.length, sessionId: sid, text }; sent.push(d); return d; };
  const b = {
    cfg: { claudeProjects: tmp(), killWaitMs: 2000 }, sessions, store, queue, killing: new Set(), log: () => {},
    hooked: () => true, relay: { stats: () => [] }, features: { loops: { activeCount: () => 0 }, settings: { get: () => ({ sleepAfterMin: 30 }) } },
    requireTerminal: () => {}, resolve: (ref) => sessions.get(ref) || [...sessions.values()].find((s) => s.name === ref),
    broadcastSession: () => {}, withNewPane: async (create, register) => { const r = await create(); await register(r); return r; },
    launchOf: (s) => ({ sessionId: s.sessionId, settingsPath: s.settingsPath, permissionMode: 'manual', model: 'haiku', effort: null }),
    adapter: {
      connected: true, refreshSubscription: async () => {}, waitShellReady: async () => true, closeWorkspace: async () => {}, sendText: async () => {}, paneKeys: async () => {},
      createWorkspace: async ({ cwd: c }) => { calls.push(['workspace', c]); return { paneId: 'w9:p1', workspaceId: 'w9' }; },
      startAgent: async ({ paneId, args, cwd: c }) => { calls.push(['start', c || null, args]); const s = [...sessions.values()].find((x) => x.paneId === paneId); setTimeout(() => { applyAgentDetected(s.rt); applyTermStatus(s.rt, 'idle'); }, 20); return { agent: { launchPending: true }, argv: ['claude', ...args] }; },
    },
  };
  const prt = newRuntime({ kind: 'claude', hooked: true });
  const p = { sessionId: ID(90), name: 'lead', cwd, kind: 'claude', rt: prt, closedAt: null };
  if (parent) sessions.set(p.sessionId, p);
  const rt = newRuntime({ kind: 'claude', hooked: true });
  rt.sleep = { at: Date.now() - 1000, by: 'auto', scope: 'repo', convId: ID(5) };
  rt.home = { ...home };
  const s = { sessionId: ID(5), name: 'w1', cwd, kind: 'claude', origin: 'board', paneId: null, termWorkspaceId: null, agentName: 'w1', settingsPath: 'C:/d/s.json', rt, parentSessionId: p.sessionId };
  sessions.set(s.sessionId, s);
  const f = transcriptPathFor(b.cfg.claudeProjects, cwd, s.sessionId); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, '{}\n');
  const sl = new Sleeper(b, { timers: false, readTable: async () => ({ procs: new Map() }), readChildren: async () => [], wakeReadyMs: 3000, settleMs: 10 });
  b.sleeper = sl;
  return { b, s, p, sl, events, calls, sent, queue };
}

test('P412 깨우기: 제 워크트리가 있으면 패널을 그 폴더에 만들고 그 폴더에서 claude --resume', async () => {
  const main = slash(tmp()), wt = slash(tmp());
  const { s, sl, calls, sent } = sleepBoard({ cwd: main, home: { path: wt, branch: 'worktree-w1' } });
  const r = await sl.wake(s, 'delivery');
  assert.equal(r.woke, true); assert.equal(r.cwd, wt);
  assert.deepEqual(calls.filter((c) => c[0] === 'workspace').map((c) => c[1]), [wt]);
  const st = calls.find((c) => c[0] === 'start');
  assert.equal(st[1], wt); assert.equal(st[2][0], '--resume');
  assert.equal(sent.length, 0, '알릴 것 없음');
});

test('P412 깨우기: 워크트리가 지워졌으면 저절로 깨울 때 잇지 않고 보낼 글을 취소하며 부모에게 브랜치와 두 경로를 알린다', async () => {
  const main = slash(tmp()), wt = slash(path.join(tmp(), 'gone'));
  const { s, p, sl, calls, sent, queue, events } = sleepBoard({ cwd: main, home: { path: wt, branch: 'worktree-w1' } });
  queue.items.push({ sessionId: s.sessionId, status: 'queued', reason: 'sleeping' });
  await assert.rejects(sl.wake(s, 'delivery'), (e) => e.code === 'wake_failed' && e.key === 'wakeFailed' && e.vars.error.key === 'worktreeGone');
  assert.equal(calls.length, 0, '패널도 claude도 띄우지 않는다');
  assert.equal(deriveState(s.rt).state, 'sleeping');
  assert.equal(s.rt.sleep.error.code, 'worktree_gone');
  assert.equal(queue.items.length, 0, '보낼 글은 취소');
  assert.equal(sent.length, 1); assert.equal(sent[0].sessionId, p.sessionId);
  for (const w of ['worktree-w1', wt, main]) assert.ok(sent[0].text.includes(w), w);
  assert.ok(events.some((e) => e.kind === 'worktree_gone_told'));
  await assert.rejects(sl.wake(s, 'atrium:lead'));
  assert.equal(sent.length, 1, '부모에게는 한 번만');
  // 사람이 깨우면 주 체크아웃에서 잇되 세션의 첫 글로 알린다
  const r = await sl.wake(s, 'hand');
  assert.equal(r.woke, true); assert.equal(r.cwd, main); assert.equal(r.worktreeGone, wt);
  assert.deepEqual(calls.filter((c) => c[0] === 'workspace').map((c) => c[1]), [main]);
  assert.equal(sent.length, 2); assert.equal(sent[1].sessionId, s.sessionId);
  for (const w of ['worktree-w1', wt, main]) assert.ok(sent[1].text.includes(w), w);
  assert.ok(events.some((e) => e.kind === 'resumed_main_checkout'));
});

test('P412 J1 복구·relaunchIfEmpty·같은 자리 다시 열기: 제 워크트리에서 띄운다, 지워졌으면 저절로는 띄우지 않는다', async () => {
  const main = slash(tmp()), wt = slash(tmp());
  const { b, s, calls, sent } = board({ cwd: main });
  s.rt.home = { path: wt, branch: 'worktree-w1' };
  for (const plan of ['recreate_resume', 'recreate_fresh', 'start_resume', 'start_fresh']) {
    calls.length = 0;
    await b.recoverSession(s, plan);
    const ws = calls.filter((c) => c[0] === 'workspace'), st = calls.filter((c) => c[0] === 'start');
    assert.equal(st.length, 1, plan);
    assert.equal(st[0][1], wt, plan + ': claude는 워크트리에서');
    for (const w of ws) assert.equal(w[1], wt, plan + ': 패널도 워크트리에');
  }
  // relaunchIfEmpty(대화 기록이 없을 때 같은 패널에서 새로)
  s.rt.term.present = false; s.rt.transcriptPath = path.join(tmp(), 'none.jsonl'); calls.length = 0;
  await b.relaunchIfEmpty(s);
  assert.deepEqual(calls.map((c) => [c[0], c[1]]), [['start', wt]]);
  // 지워짐: 저절로는 띄우지 않고 까닭을 단 잠듦 + 부모 알림(부모가 있을 때)
  const lead = addSession(b, { n: 3, cwd: main });
  s.parentSessionId = lead.sessionId;
  s.rt.home = { path: slash(path.join(tmp(), 'gone')), branch: 'worktree-w1' }; calls.length = 0;
  await b.recoverSession(s, 'recreate_resume');
  assert.equal(calls.length, 0);
  assert.equal(s.rt.sleep.error.code, 'worktree_gone'); assert.equal(s.rt.sleep.scope, 'session');
  assert.equal(deriveState(s.rt).state, 'sleeping');
  assert.equal(sent.length, 1); assert.equal(sent[0].sessionId, lead.sessionId);
  await b.relaunchIfEmpty(s);
  assert.equal(calls.length, 0);
  b.store.close();
});

test('P412 같은 자리 다시 열기(사람): 워크트리에서, 지워졌으면 주 체크아웃 + 첫 글', async () => {
  const main = slash(tmp()), wt = slash(tmp());
  const { b, s, calls, sent } = board({ cwd: main });
  b.launchOf = (x) => ({ sessionId: x.sessionId, settingsPath: x.settingsPath, permissionMode: 'manual', model: 'haiku', effort: null });
  s.rt.home = { path: wt, branch: 'worktree-w1' };
  s.rt.exit = { kind: 'user', at: Date.now() };
  let r = await reopenSession(b, { session: s.name });
  assert.equal(r.cwd, wt);
  assert.deepEqual(calls.map((c) => [c[0], c[1]]), [['workspace', wt], ['start', wt]]);
  s.rt.exit = { kind: 'user', at: Date.now() }; s.paneId = null; calls.length = 0;
  s.rt.home = { path: slash(path.join(tmp(), 'gone')), branch: 'worktree-w1' };
  r = await reopenSession(b, { session: s.name });
  assert.equal(r.cwd, main); assert.ok(r.worktreeGone);
  assert.equal(sent.length, 1); assert.equal(sent[0].sessionId, s.sessionId);
  for (const w of ['worktree-w1', s.rt.home.path, main]) assert.ok(sent[0].text.includes(w), w);
  b.store.close();
});

// 닫힌 세션 다시 열기(recall.reopen, 사람이 누름. p7 꼴의 가짜 판, 진짜 Recall·판 DB)
async function closedReopen({ cwd, home }) {
  const dataDir = tmp(), root = tmp();
  const store = new Store(path.join(dataDir, 'board.db'));
  const W = { key: pathKey(cwd), kind: 'folder', root: normPath(cwd) };
  store.insertWorkspace({ ...W, createdAt: Date.now() });
  const calls = [], sent = [];
  const b = {
    cfg: { convoRoots: [root], claudeSessionsDir: tmp(), desktopSessionsDir: null, convoScanMs: 60000, claudeProjects: root, sessionsDir: path.join(dataDir, 'sessions'), hookTimeoutSec: 2, claudeJson: path.join(dataDir, 'none.json'), claudeCommand: 'claude', recoverGraceMs: 50 },
    store, bus: new EventEmitter(), sessions: new Map(), calls, killing: new Set(), api: { broadcast: () => {} },
    adapter: { connected: true, createWorkspace: async ({ cwd: c }) => { calls.push(['workspace', slash(c)]); return { workspaceId: 'w1', paneId: 'w1:p1' }; }, waitShellReady: async () => true, startAgent: async (a) => { calls.push(['start', a.cwd ? slash(a.cwd) : null, a.args]); return { agent: { launchPending: true }, argv: ['claude', ...a.args] }; }, refreshSubscription: async () => {}, workspacePanes: async () => [] },
    plugin: { pluginDir: 'P', systemPromptFile: 'S' }, hookUrl: 'http://127.0.0.1:1/hooks/claude', log: () => {}, hooked: (s) => s.rt.hooked !== false, requireTerminal: () => {},
    resolveWorkspace: async (r) => store.getWorkspace(r), ensureWorkspace: (ws) => { if (!store.getWorkspace(ws.key)) store.insertWorkspace({ ...ws, createdAt: Date.now() }); },
    withNewPane: async (create, register) => { const r = await create(); await register(r); return r; }, broadcastSession: () => {}, probeGit: () => {},
    queue: { enqueue: (sid, text) => { const d = { deliveryId: 'd' + sent.length, sessionId: sid, text }; sent.push(d); return d; } },
  };
  const rt = newRuntime({ kind: 'claude', hooked: true });
  rt.home = { ...home };
  const id = ID(7);
  store.insertSession({ sessionId: id, name: 'w7', cwd, permissionMode: 'manual', createdAt: 1, runtime: rt, kind: 'claude', origin: 'board', workspaceKey: W.key });
  store.updateSession(id, { closedAt: Date.now(), closeReason: 'killed' });
  const r = new Recall(b, { resolveCwd: async (c) => ({ key: pathKey(c), kind: 'folder', root: normPath(c) }), readProcs: async () => [] });
  const out = await r.reopen({ session: 'w7' });
  const s = b.sessions.get(id);
  store.close();
  return { calls, sent, s, out };
}

test('P412 닫힌 세션 다시 열기: 패널은 제 워크트리, 지워졌으면 주 체크아웃 + 첫 글, 다시 연 세션도 제 워크트리를 기억한다', async () => {
  const main = slash(tmp()), wt = slash(tmp());
  let x = await closedReopen({ cwd: main, home: { path: wt, branch: 'worktree-w1' } });
  assert.deepEqual(x.calls.filter((c) => c[0] === 'workspace').map((c) => c[1]), [wt]);
  assert.equal(x.s.rt.home.path, wt);
  assert.equal(slash(x.s.cwd), main, '띄운 폴더는 그대로');
  assert.equal(x.sent.length, 0);
  const gone = slash(path.join(tmp(), 'gone'));
  x = await closedReopen({ cwd: main, home: { path: gone, branch: 'worktree-w1' } });
  assert.deepEqual(x.calls.filter((c) => c[0] === 'workspace').map((c) => c[1]), [main]);
  assert.equal(x.sent.length, 1);
  for (const w of ['worktree-w1', gone, main]) assert.ok(x.sent[0].text.includes(w), w);
});

// 불변식: 어느 이어 가기 길도 제 워크트리를 아는 세션을 주 체크아웃에서 조용히 띄우지 않는다
// (띄웠다면 워크트리가 지워졌고 그 세션에 브랜치·두 경로를 적은 첫 글이 갔어야 한다)
test('P412 불변식: 이어 가는 모든 길 × 워크트리 있음·없음 → 주 체크아웃에서 조용히 띄우지 않는다', async () => {
  const paths = [
    ['wake:delivery', async (k) => { const x = sleepBoard(k); await x.sl.wake(x.s, 'delivery').catch(() => {}); return x; }],
    ['wake:schedule', async (k) => { const x = sleepBoard(k); await x.sl.wake(x.s, 'schedule').catch(() => {}); return x; }],
    ['wake:hand', async (k) => { const x = sleepBoard(k); await x.sl.wake(x.s, 'hand').catch(() => {}); return x; }],
    ['wake:revive', async (k) => { const x = sleepBoard(k); await x.sl.wake(x.s, 'revive:user').catch(() => {}); return x; }],
    ...['recreate_resume', 'recreate_fresh', 'start_resume', 'start_fresh'].map((plan) => ['recover:' + plan, async (k) => { const x = board({ cwd: k.cwd }); x.s.rt.home = { ...k.home }; await x.b.recoverSession(x.s, plan).catch(() => {}); return x; }]),
    ['relaunchIfEmpty', async (k) => { const x = board({ cwd: k.cwd }); x.s.rt.home = { ...k.home }; x.s.rt.transcriptPath = path.join(tmp(), 'none.jsonl'); await x.b.relaunchIfEmpty(x.s); return x; }],
    ['reopen:closed', async (k) => closedReopen(k)],
    ['reopen:in_place', async (k) => { const x = board({ cwd: k.cwd }); x.s.rt.home = { ...k.home }; x.s.rt.exit = { kind: 'user', at: 1 }; await reopenSession(x.b, { session: x.s.name }).catch(() => {}); return x; }],
  ];
  for (const gone of [false, true]) {
    for (const [name, run] of paths) {
      const main = slash(tmp()), wt = slash(gone ? path.join(tmp(), 'gone') : tmp());
      const x = await run({ cwd: main, home: { path: wt, branch: 'worktree-w1' } });
      const s = x.s;
      const used = x.calls.filter((c) => c[0] === 'workspace' || c[0] === 'start').map((c) => c[1] || '(pane)');
      const inMain = used.filter((c) => c !== wt);
      if (!gone) { assert.ok(used.length > 0, name + ': 띄웠다'); assert.deepEqual(inMain, [], name + ': 워크트리에서만'); continue; }
      if (!inMain.length) continue; // 띄우지 않았다(저절로)
      const told = x.sent.find((d) => d.sessionId === s.sessionId && d.text.includes('worktree-w1') && d.text.includes(wt) && d.text.includes(main));
      assert.ok(told, name + ': 주 체크아웃에서 띄웠으면 세션에 브랜치와 두 경로를 알렸다');
      assert.ok(humanWake(name.split(':')[1] === 'revive' ? 'revive:user' : name.split(':')[1]) || name.startsWith('reopen:'), name + ': 주 체크아웃에서 잇는 것은 사람이 누른 길뿐');
    }
  }
});

test('P412 merger 판정: 지금 폴더가 워크트리가 아니면 제 워크트리로, 지워졌으면 worktree_gone과 부모 글 한 줄(진짜 git)', async () => {
  const { main, wt } = repoWithWorktree();
  fs.writeFileSync(path.join(wt, 'b.txt'), 'b\n'); git(wt, 'add', '-A'); git(wt, '-c', 'user.email=t@example.com', '-c', 'user.name=t', 'commit', '-qm', 'work');
  const home = { path: wt, branch: 'worktree-w1' };
  const child = { sessionId: 'c1', name: 'w1', cwd: main, workspaceKey: 'k', rt: { cwd: main, home }, git: { isWorktree: false, cwd: main } };
  assert.equal(workCwd(child), wt, '주 체크아웃에서 돌아도 제 워크트리');
  assert.equal(workCwd({ ...child, git: { isWorktree: true, cwd: path.join(wt, 'sub'), root: wt } }), path.join(wt, 'sub'), '지금 제 워크트리에 있으면 그 폴더');
  assert.equal(workCwd({ ...child, git: { isWorktree: true, cwd: 'E:/other', root: 'E:/other' } }), wt, 'P510: 남의 워크트리(부모가 제 워크트리에서 띄워 잠든 뒤의 띄운 폴더)에 있으면 제 워크트리');
  assert.equal(workCwd({ ...child, rt: { cwd: main } }), main, '제 워크트리가 없으면 예전대로');
  const parent = { sessionId: 'p1', name: 'lead', cwd: main, rt: { cwd: main }, git: { isWorktree: false, cwd: main } };
  const evs = [];
  const fake = Object.create(Merger.prototype);
  Object.assign(fake, { b: { sessions: new Map([['p1', parent], ['c1', child]]), store: { addEvent: (sid, kind, data) => evs.push({ kind, data }), getWorkspace: () => ({ root: main }) } }, commonDirs: new Map(), log: () => {}, settings: () => ({ mergerMode: 'on' }), meta: () => ({}), isMerger: () => false, ask: () => {} });
  const unit = { id: 'u1', from: 'p1', to: 'c1', origin: null };
  let v = await fake.planFor(child, unit);
  assert.equal(v.route, true, JSON.stringify({ why: v.why }));
  assert.equal(v.probe.branch, 'worktree-w1');
  assert.ok(v.homeNote.includes(wt) && v.homeNote.includes('worktree-w1') && v.homeNote.includes(main));
  assert.ok(evs.some((e) => e.kind === 'merge_home' && e.data.gone === false));
  // 워크트리가 지워짐
  git(main, 'worktree', 'remove', '--force', wt);
  v = await fake.planFor(child, unit);
  assert.equal(v.route, false); assert.equal(v.why, 'worktree_gone');
  for (const w of [wt, 'worktree-w1', main]) assert.ok(v.homeNote.includes(w), w);
  assert.equal(homeNoteOf({ rt: {} }, 'x'), null);
  // 지금 워크트리에 있는 세션(제 워크트리를 알아도): 예전 판정, 한 줄 없음
  const inWt = { ...child, git: { isWorktree: true, cwd: wt, root: wt } }; // P510: 지금 "제" 워크트리에 있는 세션(남의 워크트리에 있으면 제 워크트리로 판정한다)
  v = await fake.planFor(inWt, unit);
  assert.equal(v.homeNote, undefined); assert.notEqual(v.why, 'worktree_gone');
});
