// P413 단위 시험: 링크 워크트리의 신뢰 예측(주 저장소의 신뢰를 본다)과 신뢰 관문(P36). 예측이 틀려 신뢰 화면이 떠도 판은 글·키를 넣지 않는다.
// 실측(Claude Code 2.1.333, experiments/p413): 신뢰된 주 저장소의 링크 워크트리·그 하위 폴더·저장소 안 워크트리는 묻지 않았고,
//   신뢰 없는 주 저장소의 워크트리는(신뢰된 폴더 아래에 있어도) 물었다. herdr·claude 없이 돈다(git은 진짜).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { Store } from '../src/store.mjs';
import { newRuntime, deriveState } from '../src/state.mjs';
import { DeliveryQueue } from '../src/delivery.mjs';
import { predictTrust, predictTrustFrom } from '../src/launch.mjs';
import { Branch } from '../src/branch.mjs';
import { workspaceOf } from '../src/git.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-p413-'));
const slash = (p) => path.resolve(p).split(path.sep).join('/');
const git = (...a) => execFileSync('git', a, { stdio: ['ignore', 'pipe', 'ignore'] });
// 주 저장소(커밋 하나)와 링크 워크트리 둘(밖, 저장소 안 .claude/worktrees), 워크트리 하위 폴더
function repos() {
  const top = tmp();
  const main = path.join(top, 'main'); const wt = path.join(top, 'wts', 'w1'); const inner = path.join(main, '.claude', 'worktrees', 'n1');
  git('init', '-q', main);
  git('-C', main, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'init');
  fs.appendFileSync(path.join(main, '.git', 'info', 'exclude'), '/.claude/\n');
  git('-C', main, 'worktree', 'add', '-q', '--detach', wt);
  git('-C', main, 'worktree', 'add', '-q', '--detach', inner);
  const sub = path.join(wt, 'sub'); fs.mkdirSync(sub);
  return { top, main, wt, inner, sub, cj: path.join(top, 'claude.json') };
}
const trustFile = (cj, keys) => fs.writeFileSync(cj, JSON.stringify({ projects: Object.fromEntries(keys.map((k) => [slash(k), { hasTrustDialogAccepted: true }])) }));

test('P413: predictTrustFrom — 워크트리에서 못 찾으면 주 저장소 루트 하나만 본다(루트 위의 신뢰는 물려받지 않음)', () => {
  const projects = { 'C:/Workspace': { hasTrustDialogAccepted: true }, 'C:/Workspace/main': { hasTrustDialogAccepted: true }, 'C:/Workspace/other': { hasTrustDialogAccepted: false } };
  // 신뢰된 주 저장소의 링크 워크트리(신뢰 기록 없는 E: 자리)와 그 하위 폴더
  assert.deepEqual(predictTrustFrom('E:/wt/w1', projects, 'E:/wt/w1', 'C:/Workspace/main'), { needsTrust: false, trustedBy: 'C:/Workspace/main', via: 'main' });
  assert.deepEqual(predictTrustFrom('E:/wt/w1/sub', projects, 'E:/wt/w1', 'C:/Workspace/main'), { needsTrust: false, trustedBy: 'C:/Workspace/main', via: 'main' });
  // 주 저장소가 신뢰되지 않음(상위 C:/Workspace만 신뢰): 워크트리가 신뢰된 폴더 아래에 있어도 묻는다(실측)
  assert.equal(predictTrustFrom('E:/wt/w2', projects, 'E:/wt/w2', 'C:/Workspace/other').needsTrust, true);
  assert.equal(predictTrustFrom('C:/Workspace/other-wt', projects, 'C:/Workspace/other-wt', 'C:/Workspace/other').needsTrust, true);
  assert.equal(predictTrustFrom('E:/wt/w3', projects, 'E:/wt/w3', 'C:/Workspace/nowhere').needsTrust, true);
  // 워크트리 자신의 기록이 있으면 그것(전과 같음, via 없음)
  assert.deepEqual(predictTrustFrom('E:/wt/w4', { 'E:/wt/w4': { hasTrustDialogAccepted: true } }, 'E:/wt/w4', 'C:/Workspace/other'), { needsTrust: false, trustedBy: 'E:/wt/w4' });
  // 주 저장소를 모르거나 워크트리가 아니면 전과 같다
  assert.equal(predictTrustFrom('E:/wt/w1', projects, 'E:/wt/w1', null).needsTrust, true);
  assert.equal(predictTrustFrom('E:/wt/w1', projects, 'E:/wt/w1').needsTrust, true);
  assert.deepEqual(predictTrustFrom('C:/Workspace/main/backend', projects, 'C:/Workspace/main'), { needsTrust: false, trustedBy: 'C:/Workspace/main' });
  assert.equal(predictTrustFrom('C:/Workspace/plain', projects).needsTrust, false); // git 아닌 폴더는 상위 신뢰
});

test('P413: predictTrust(진짜 git) — 신뢰된 주 저장소의 워크트리·하위 폴더·저장소 안 워크트리는 신뢰, 주 저장소 신뢰가 없으면 needsTrust', () => {
  const r = repos();
  trustFile(r.cj, [r.main]);
  for (const p of [r.wt, r.sub, r.inner]) assert.deepEqual(predictTrust(p, r.cj), { needsTrust: false, trustedBy: slash(r.main), via: 'main' }, p);
  assert.deepEqual(predictTrust(r.main, r.cj), { needsTrust: false, trustedBy: slash(r.main) }); // 주 체크아웃은 그대로
  // 주 저장소의 상위 폴더만 신뢰: 주 체크아웃도 워크트리도 묻는다(P1 규칙 그대로)
  trustFile(r.cj, [r.top]);
  for (const p of [r.main, r.wt, r.sub, r.inner]) assert.equal(predictTrust(p, r.cj).needsTrust, true, p);
  // 신뢰 기록 없음
  trustFile(r.cj, []);
  for (const p of [r.main, r.wt, r.sub]) assert.equal(predictTrust(p, r.cj).needsTrust, true, p);
  // git이 아닌 폴더는 상위 폴더의 신뢰(전과 같음)
  const plain = path.join(r.top, 'plain'); fs.mkdirSync(plain);
  trustFile(r.cj, [r.top]);
  assert.equal(predictTrust(plain, r.cj).needsTrust, false);
  assert.equal(predictTrust(plain, path.join(r.top, 'none.json')).needsTrust, null); // 읽지 못하면 모름
});

// ---------- 가짜 판(p8.test.mjs의 fakeBoard를 줄인 것) ----------
async function fakeBoard(leadCwd, claudeJson) {
  const dir = tmp();
  const store = new Store(path.join(dir, 'board.db'));
  const ws = await workspaceOf(leadCwd);
  store.insertWorkspace({ ...ws, createdAt: 1 });
  const b = {
    cfg: { profile: 'dev', terminalSession: 'atrium-dev-p413test', port: 0, dataDir: dir, claudeJson, killWaitMs: 300 }, apiToken: 'board-api-token', store, sessions: new Map(), bus: new EventEmitter(),
    broadcasts: [], spawned: [], links: [], queued: [], calls: [],
    api: { broadcast: (e, d) => b.broadcasts.push([e, d]) }, log: () => {}, requireTerminal: () => {},
    hooked: (s) => s.kind === 'claude' && s.origin === 'board',
    summary: () => ({ state: 'ready', ask: null }), broadcastSession: () => {},
    ensureLink: (from, to, patch) => { const l = { linkId: 'l' + b.links.length, from, to, ...patch }; b.links.push(l); return l; },
    linkEvent: () => ({}),
    queue: { enqueue: (sid, text) => { b.queued.push({ sid, text }); return { deliveryId: 'd' + b.queued.length, status: 'queued' }; } },
    launchOf: (s) => ({ sessionId: s.sessionId, settingsPath: 's.json', permissionMode: s.permissionMode, model: s.model, effort: s.effort, extraArgs: [] }),
    // 판이 터미널에 넣는 것은 모두 여기에 남는다(신뢰 화면에는 하나도 없어야 한다)
    adapter: {
      sendKeys: async (n, k) => b.calls.push(['keys', n, k]),
      sendText: async (p, t) => b.calls.push(['text', p, t]),
      paneKeys: async (p, k) => b.calls.push(['paneKeys', p, k]),
      waitShellReady: async () => true,
      startAgent: async (o) => { b.calls.push(['start', o]); return { agent: null }; },
    },
    async spawn(p) {
      const id = crypto.randomUUID();
      const s = { sessionId: id, name: p.name, cwd: p.cwd, paneId: `w${b.spawned.length + 2}:p1`, agentName: p.name, model: p.model, effort: p.effort, permissionMode: p.permissionMode, kind: p.kind, origin: 'board', parentSessionId: p.parentSessionId || null, workspaceKey: (await workspaceOf(p.cwd)).key, rt: newRuntime({ kind: p.kind }), createdAt: Date.now() };
      store.insertSession({ ...s, settingsPath: '', hookToken: '', runtime: s.rt });
      b.sessions.set(id, s);
      if (p.branch) b.branch.noteChild(id, p.branch);
      store.setNode({ session_id: id, x: 0, y: 5000 + b.spawned.length * 600, w: 720, h: 460 });
      b.spawned.push(p);
      return { sessionId: id, trust: { needsTrust: false } };
    },
  };
  b.branch = new Branch(b, { readyWaitMs: 30, submitWaitMs: 10 });
  const lead = { sessionId: crypto.randomUUID(), name: 'lead', cwd: leadCwd, paneId: 'w1:p1', agentName: 'lead', model: 'haiku', effort: 'low', permissionMode: 'acceptEdits', kind: 'claude', origin: 'board', parentSessionId: null, workspaceKey: ws.key, rt: newRuntime({ kind: 'claude' }), createdAt: 1 };
  store.insertSession({ ...lead, settingsPath: '', hookToken: '', runtime: lead.rt });
  store.setNode({ session_id: lead.sessionId, x: 0, y: 0, w: 720, h: 460 });
  b.sessions.set(lead.sessionId, lead);
  return { b, lead };
}

test('P413: 워크트리 부모의 --worktree 하위 — 주 저장소가 신뢰되면 관문 없이 claude -w로 바로, 신뢰가 없으면 지금처럼 관문', async () => {
  const r = repos();
  // 신뢰된 주 저장소: 부모가 링크 워크트리(와 그 하위 폴더)에서 돈다
  trustFile(r.cj, [r.main]);
  for (const cwd of [r.wt, r.sub]) {
    const { b, lead } = await fakeBoard(cwd, r.cj);
    const g = await b.branch.spawnChild(lead, { name: 'c1', worktree: 'c1', prompt: 'first', wait: false });
    assert.equal(b.spawned[0].worktree, 'c1', 'claude -w로 바로 띄운다');
    assert.equal(b.spawned[0].branch.gate, undefined);
    assert.equal(b.branch.gated(g.sessionId), false);
    assert.equal(slash(b.spawned[0].cwd), slash(cwd));
  }
  // 주 체크아웃(신뢰됨): 전과 같이 관문 없음
  { const { b, lead } = await fakeBoard(r.main, r.cj); await b.branch.spawnChild(lead, { name: 'c2', worktree: 'c2', wait: false }); assert.equal(b.spawned[0].worktree, 'c2'); }
  // 주 저장소 신뢰 없음(상위 폴더만 신뢰): 워크트리 부모도 주 체크아웃 부모도 관문(-w 없이 띄우고 신뢰 질문을 사람에게)
  trustFile(r.cj, [r.top]);
  for (const cwd of [r.wt, r.main]) {
    const { b, lead } = await fakeBoard(cwd, r.cj);
    const g = await b.branch.spawnChild(lead, { name: 'c3', worktree: 'c3', wait: false });
    assert.equal(b.spawned[0].worktree, null, cwd);
    assert.equal(b.spawned[0].branch.gate, 'trust');
    assert.equal(b.branch.gated(g.sessionId), true);
  }
});

test('P413 불변식: 예측이 "신뢰됨"인데 신뢰 화면이 떠도 판은 그 화면에 글·키를 넣지 않는다(trust_wait, 첫 지시는 기다린다)', async () => {
  const r = repos();
  trustFile(r.cj, [r.main]);
  const { b, lead } = await fakeBoard(r.wt, r.cj);
  const g = await b.branch.spawnChild(lead, { name: 'c1', worktree: 'c1', prompt: 'first', wait: false });
  const child = b.sessions.get(g.sessionId);
  assert.equal(b.branch.gated(g.sessionId), false); // 관문 없이 띄웠다
  // 실제 claude가 신뢰 질문을 띄웠다(hook 없음, 화면의 "Quick safety check")
  child.rt.term = { ...child.rt.term, status: 'blocked', present: true, launchPending: true, agentSessionId: null };
  child.rt.trustScreen = { at: Date.now() };
  assert.deepEqual(deriveState(child.rt), { state: 'trust_wait', confirmedByScreen: true });
  b.bus.emit('session', child, { state: 'trust_wait' });
  await new Promise((res) => setTimeout(res, 50));
  assert.deepEqual(b.calls, [], '관문도 /exit도 다시 띄우기도 없다');
  // 전달 대기열: trust_wait인 세션에는 첫 지시를 보내지 않는다(사람이 답할 때까지)
  const store = new Store(path.join(tmp(), 'q.db'));
  const sent = [];
  const view = { state: deriveState(child.rt).state, agentPresent: true, termConnected: true, closed: false };
  const q = new DeliveryQueue({ store, cfg: { inputQuietMs: 0, deliveryMaxWaitMs: 60000, submitConfirmMs: 30000 }, view: () => view, send: async (sid, text) => { sent.push([sid, text]); } });
  const d = q.enqueue(child.sessionId, 'first');
  for (let i = 0; i < 3; i++) { q.pump(); await new Promise((res) => setImmediate(res)); }
  assert.deepEqual(sent, []);
  assert.equal(q.list(child.sessionId)[0].status, 'queued');
  assert.equal(store.getDelivery(d.deliveryId).status, 'queued');
  // 사람이 답해 ready가 되면 그때 보낸다
  view.state = 'ready';
  q.pump(); await new Promise((res) => setImmediate(res));
  assert.deepEqual(sent, [[child.sessionId, 'first']]);
});
