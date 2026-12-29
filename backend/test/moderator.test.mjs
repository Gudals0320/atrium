// 모더레이터와 묶음 브랜치(bundle.mjs, land.mjs). 진짜 git 저장소와 진짜 Store·Branch, 가짜 터미널·대기열.
// 불변식:
// - 모더레이터의 워커는 묶음 브랜치에서 시작해 거기에 착지하고(올리지 않는다), 대상은 맡길 때 일에 남아 부모가 닫히거나 판이 다시 떠도 그대로다
// - 묶음 브랜치가 없어졌으면 merge.json 대상으로 판정한다. 묶음에만 있던 커밋은 지우지 않는다. git이 답하지 않는 것은 없음이 아니다
// - 워커에게 열린 일·묶음에 없는 커밋이 있으면 모더레이터는 착지도 done ok도 하지 못한다. done failed는 늘 통과한다
// - 헤드가 받는 글은 묶음의 done 하나다
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { Store } from '../src/store.mjs';
import { newRuntime, applyTermStatus } from '../src/state.mjs';
import { workspaceOf, branchExists } from '../src/git.mjs';
import { Branch } from '../src/branch.mjs';
import { landGit } from '../src/land-git.mjs';
import { attachWorktrees } from '../src/worktrees.mjs';
import { WorktreeSessions } from '../src/worktree-session.mjs';
import { makeChildWorktree } from '../src/child-worktree.mjs';
import { unitLaneState } from '../src/lane-work.mjs';
import { branchOnDisk } from '../src/bundle.mjs';
import { rowOf } from '../src/phone.mjs';
import { until } from './wait.mjs';

const tmp = (p = 'mtask-mod-') => fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), p)));
const G = (dir, ...a) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...a], { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const put = (dir, f, text, msg = f) => { fs.writeFileSync(path.join(dir, f), text); G(dir, 'add', '.'); G(dir, 'commit', '-q', '-m', msg); return G(dir, 'rev-parse', 'HEAD'); };
const has = (dir, b) => { try { G(dir, 'show-ref', '--verify', '--quiet', 'refs/heads/' + b); return true; } catch { return false; } };
const inside = (dir, a, b) => { try { G(dir, 'merge-base', '--is-ancestor', a, b); return true; } catch { return false; } };
const slash = (p) => String(p).split(path.sep).join('/');

// 주 체크아웃 dev. main은 첫 커밋에 머문다(claude -w는 원격 기본 브랜치에서 갈라진다: 묶음이 앞서 있다)
function repo(merge = { target: 'dev' }) {
  const dir = tmp(); G(dir, 'init', '-q', '-b', 'main'); G(dir, 'config', 'core.autocrlf', 'false'); put(dir, 'a.txt', 'a\n', 'init');
  fs.mkdirSync(path.join(dir, '.atrium')); fs.writeFileSync(path.join(dir, '.atrium', 'docs.json'), '{ "off": true }\n');
  fs.appendFileSync(path.join(dir, '.git', 'info', 'exclude'), '\n/.atrium/\n/.claude/\n');
  G(dir, 'checkout', '-q', '-b', 'dev'); put(dir, 'd.txt', 'd\n', 'dev one');
  if (merge) fs.writeFileSync(path.join(dir, '.atrium', 'merge.json'), JSON.stringify(merge));
  return dir;
}
async function board(dir, { store = null, from = null, lang = 'ko' } = {}) {
  const st = store || new Store(path.join(tmp('mtask-moddb-'), 'board.db'));
  const ws = await workspaceOf(dir);
  try { st.insertWorkspace({ ...ws, createdAt: 1 }); } catch {}
  const sent = from ? from.sent : [], logs = [];
  const b = {
    features: { settings: { get: () => ({ language: lang }) } }, cfg: { dataDir: dir, sessionsDir: path.join(dir, 'sessions') }, store: st, sessions: new Map(), bus: new EventEmitter(), killing: new Set(), killed: [],
    api: { broadcast: () => {} }, log: (...a) => logs.push(a.join(' ')), requireTerminal: () => {}, hooked: () => true, adapter: { connected: true, backend: 'hc' },
    queue: { enqueue: (sid, text, o = {}) => { const d = { deliveryId: 'd' + crypto.randomBytes(4).toString('hex'), status: 'confirmed' }; sent.push({ to: (b.sessions.get(sid) || {}).name || sid, text, o }); return d; }, on: () => {}, items: new Map(), list: () => [] },
    summary: (s) => ({ state: s.busy ? 'working' : 'ready' }), broadcastSession: () => {},
    ensureLink(a, z, p = {}) { let l = st.linkByPair(a, z); if (!l) { l = { linkId: 'l' + crypto.randomBytes(4).toString('hex'), from: a, to: z, role: p.role ?? null, spawned: !!p.spawned, createdAt: Date.now() }; st.insertLink(l); } return st.getLink(l.linkId); },
    linkEvent: (l, kind, text = null, data = null) => st.addLinkEvent(l.linkId, kind, text, data),
    async spawn(p) {
      b.spawnedFrom = p.cwd;
      // claude -w: 원격 기본 브랜치(여기서는 main)에서 갈라진 워크트리. 판이 만든 워크트리(codex 등)면 그 폴더
      let cwd = p.cwd; const n = p.branch && p.branch.worktree;
      if (n && (p.kind || 'claude') === 'claude') { cwd = path.join(dir, '.claude', 'worktrees', n); if (!fs.existsSync(cwd)) G(dir, 'worktree', 'add', '-q', '-b', 'worktree-' + n, cwd, 'main'); }
      const s = add(p.name, { cwd, kind: p.kind || 'claude', parentSessionId: p.parentSessionId, worker: p.worker || null });
      b.branch.noteChild(s.sessionId, p.branch);
      if (b.late) { G(dir, 'worktree', 'remove', '--force', cwd); G(dir, 'branch', '-D', 'worktree-' + n); } // 진짜 claude -w는 띄우기가 돌아온 뒤에 브랜치를 만든다
      return { sessionId: s.sessionId, trust: { needsTrust: false } };
    },
    async kill(p) { const s = b.sessions.get(p.session); b.sessions.delete(s.sessionId); st.updateSession(s.sessionId, { closedAt: Date.now() }); b.killed.push(s.name); b.bus.emit('closed', s, 'killed'); return { closed: true, name: s.name }; },
    resolve: (id) => b.sessions.get(id),
  };
  const reg = (s) => { s.rt = newRuntime({ kind: s.kind, hooked: true }); s.rt.term.present = true; s.rt.phase = 'running'; applyTermStatus(s.rt, 'idle'); s.git = { cwd: slash(s.cwd), root: slash(s.cwd), isWorktree: s.cwd !== dir, branch: G(s.cwd, 'rev-parse', '--abbrev-ref', 'HEAD') }; b.sessions.set(s.sessionId, s); return s; };
  const add = (name, o = {}) => {
    const s = { sessionId: crypto.randomUUID(), name, agentName: name, cwd: dir, kind: 'claude', permissionMode: 'manual', origin: 'board', parentSessionId: null, workspaceKey: ws.key, createdAt: Date.now(), ...o };
    reg(s); st.insertSession({ ...s, settingsPath: '', hookToken: '', runtime: s.rt }); return s;
  };
  if (from) for (const s of from.b.sessions.values()) reg({ ...s }); // 판이 다시 떴다: 같은 기록, 새 객체
  b.branch = new Branch(b, { readyWaitMs: 5, submitWaitMs: 5, land: { cleanDelayMs: 20, closeDelayMs: 5, noStartSweep: true } });
  const x = { b, st, dir, ws, sent, logs, add, L: b.lander, U: b.branch.units,
    s: (n) => [...b.sessions.values()].find((s) => s.name === n),
    child: (p, name, o = {}) => b.branch.spawnChild(p, { name, worktree: name, prompt: name + '의 일', kind: 'claude', wait: false, ...o }),
    done: (s, text = s.name + ' 끝', result = 'ok') => x.U.doneVerb(s, { result, text }),
    async land(s, name = null) {
      const p = await x.L.verb(s, { action: 'plan', ...(name ? { name } : {}) });
      const r = landGit({ cwd: p.worktree, branch: p.branch, target: p.target, holder: p.holder, push: !!p.push, ...(name ? { expect: p.tip } : {}) });
      return { p, r, d: r.ok ? await x.L.verb(s, { action: 'done', ...(name ? { name } : {}), tip: r.tip, from: r.from, pushed: r.pushed || null, pushError: r.pushError || null }) : null };
    },
    to: (n) => sent.filter((m) => m.to === n).map((m) => m.text),
    unit: (s) => { const t = st.openTryOf(s.sessionId); return t ? st.getUnit(t.unitId) : st.unitsTo(s.sessionId, 1)[0]; },
    idle: () => until(() => !x.L.closing.size && !x.L.pendingClose.size, { timeoutMs: 15000 }),
    stop: ({ keep = false } = {}) => { x.L.stopLeftovers(); b.branch.notices.stop(); x.U.stops.stop(); b.laneDrive.stop(); if (!keep) st.close(); } };
  return x;
}
// 헤드 → 모더레이터 → 워커들. 워커는 머리의 시작 줄대로 묶음에 맞춘다
async function setup(o = {}) {
  const x = await board(repo(o.merge), o);
  x.head = x.add('head');
  await x.child(x.head, 'mod', { moderator: true, ...(o.mod || {}) });
  x.mod = x.s('mod'); G(x.mod.cwd, 'merge', '-q', '--ff-only', 'dev');
  for (const n of o.workers || []) { await x.child(x.mod, n); G(x.s(n).cwd, 'merge', '-q', '--ff-only', 'worktree-mod'); }
  return x;
}
const code = (p) => p.then(() => 'ok', (e) => e.code);

test('모더레이터 만들기: 표시가 기록에 남고, 워크트리 없음·함께 못 쓰는 깃발·맨 위가 아닌 세션·하위를 못 띄우는 종류는 거절한다', async () => {
  const x = await setup();
  try {
    assert.equal(x.st.branchRows().find((r) => r.name === 'mod').branch.moderator, true);
    assert.equal(x.b.branch.summaryExtra(x.mod).branch.role, 'moderator');
    assert.equal(rowOf({ ...x.mod, state: 'ready', branch: x.b.branch.summaryExtra(x.mod).branch }).role, 'moderator', '휴대폰 줄');
    assert.equal(x.L.bundles.branchOf(x.mod.sessionId), 'worktree-mod');
    const no = (p, o) => x.child(p, 'm2', { moderator: true, ...o }).then(() => null, (e) => e);
    for (const o of [{ worktree: null }, { head: true, worktree: 'm2' }, { peer: true }, { machine: 'box' }, { role: 'lead' }]) { const e = await no(x.head, o); assert.equal(e.code, 'bad_request', JSON.stringify(o)); }
    assert.match((await no(x.head, { worktree: null })).message, /제 워크트리가 있어야 한다: atrium child/);
    assert.match((await no(x.head, { kind: 'omo' })).message, /omo은 여기서 하위 세션을 띄우지 못한다/);
    assert.equal((await no(x.mod, {})).code, 'not_top', '모더레이터 아래');
    const wt = x.mod.cwd; x.mod.rt.cwd = wt; x.mod.cwd = x.dir; // 진짜 세션: cwd는 띄운 폴더, rt.cwd는 지금 폴더
    await x.child(x.mod, 'k1'); assert.equal(slash(x.b.spawnedFrom), slash(x.dir), '워크트리 안이 아니라 모더레이터를 띄운 폴더에서'); x.mod.cwd = wt;
    await x.child(x.mod, 'k2'); assert.equal(slash(x.b.spawnedFrom), slash(x.dir), '띄운 폴더가 워크트리면(codex 등) 주 체크아웃에서');
    await x.child(x.head, 'w0'); assert.equal((await no(x.s('w0'), {})).code, 'not_top', '워커 아래');
    assert.equal(x.L.bundles.isModerator(x.s('w0').sessionId), false, '말하지 않으면 보통 워커');
    x.s('w0').rt.sleep = { at: 1 };
    const e = await x.child(x.head, 'w0', { moderator: true }).catch((e) => e); assert.match(e.message, /모더레이터로 바꾸지 않는다/);
    x.stop({ keep: true });
    const y = await board(x.dir, { store: x.st, from: x }); // 다시 뜬 판
    assert.equal(y.L.bundles.branchOf(x.mod.sessionId), 'worktree-mod');
    y.stop({ keep: true });
  } finally { x.st.close(); }
});

test('일 머리: 모더레이터는 merge.json 대상과 나누기 규칙, 워커는 묶음 브랜치에서 시작하고 바꾼 부분 시험만. 보통 워커의 머리는 그대로', async () => {
  const x = await setup({ workers: ['w1'], merge: { target: 'dev', push: true } });
  try {
    const m = x.to('mod')[0], w = x.to('w1')[0];
    assert.match(m, /git merge --ff-only dev/); assert.match(m, /너는 이 묶음의 모더레이터다: 네 브랜치 .worktree-mod./); assert.match(m, /한 번에 3명까지/); assert.match(m, /데이터·권한·세션 사이 전달·착지 코드/); assert.doesNotMatch(m, /서브에이전트가 있으면/);
    assert.match(w, /git merge --ff-only worktree-mod/); assert.match(w, /부모\(모더레이터\)가 묶음 끝에 한 번 돌리니/); assert.doesNotMatch(w, /너는 이 묶음의 모더레이터/);
    assert.equal(x.unit(x.s('w1')).meta.landTarget, 'worktree-mod'); assert.equal((x.unit(x.mod).meta || {}).landTarget, undefined);
    await x.child(x.head, 'w0'); const o = x.to('w0')[0];
    assert.match(o, /git merge --ff-only dev/); assert.match(o, /전체 시험은 착지 전 한 번/); assert.equal((x.unit(x.s('w0')).meta || {}).landTarget, undefined);
    await x.child(x.head, 'mr', { moderator: true, landReview: true }); // --review로 맡긴 묶음은 헤드가 착지한다: 먼저 물으라는 말이 없다
    x.b.late = true; await x.child(x.head, 'ml', { moderator: true }); x.b.late = false; assert.match(x.to('ml')[0], /너는 이 묶음의 모더레이터다/, '브랜치가 아직 없어도 갓 띄운 모더레이터의 머리다');
    assert.match(x.to('mr')[0], /너는 이 묶음의 모더레이터다/); assert.doesNotMatch(x.to('mr')[0], /전에 부모에게 묻는다/);
    // --keep 워커의 다음 일도 로컬 묶음 브랜치에 맞춘다(올리지 않아 origin에는 없다)
    assert.equal(x.L.syncRef(x.s('w1'), x.unit(x.s('w1'))), 'worktree-mod'); assert.equal(x.L.syncRef(x.s('w0'), x.unit(x.s('w0'))), 'origin/dev');
  } finally { await x.idle().catch(() => {}); x.stop(); }
});

test('두 워커가 차례로 묶음에 착지(둘째는 충돌을 풀고), 그사이 dev가 나아가고 판이 다시 뜬다. 끝에 묶음이 dev에 착지하고 헤드는 done 하나만 받는다', async () => {
  const x = await setup({ workers: ['w1', 'w2'], merge: { target: 'dev', push: true } });
  const bare = tmp('mtask-modo-'); G(bare, 'init', '-q', '--bare'); G(x.dir, 'remote', 'add', 'origin', bare); G(x.dir, 'push', '-q', '-u', 'origin', 'dev');
  let y = null;
  try {
    const w1 = x.s('w1'), w2 = x.s('w2'); const w1wt = w1.cwd;
    put(w1.cwd, 'a.txt', 'one\n', 'w1'); put(w2.cwd, 'a.txt', 'two\n', 'w2');
    const devTip = put(x.dir, 'd2.txt', 'd2\n', 'dev moves on');
    assert.equal(await code(x.done(w1)), 'not_landed');
    const a = await x.land(w1);
    assert.deepEqual([a.r.ok, a.p.target, a.p.push, slash(a.p.holder)], [true, 'worktree-mod', false, slash(x.mod.cwd)]);
    assert.equal(G(x.dir, 'rev-parse', 'dev'), devTip, 'dev는 그대로'); assert.equal(G(x.mod.cwd, 'rev-parse', 'HEAD'), a.r.tip, '쥔 체크아웃이 ff로');
    assert.equal(unitLaneState({ ...x.unit(w1), status: 'done' }), 'reported', '묶음에만 있으면 병합됨이 아니다');
    assert.equal((await x.done(w1)).land, 'landed');
    await until(() => !fs.existsSync(w1wt) && !has(x.dir, 'worktree-w1'), { timeoutMs: 15000 });
    assert.ok(inside(x.dir, a.r.tip, 'worktree-mod'), '지운 워커의 커밋은 묶음에 있다');
    assert.equal((await x.land(w2)).r.code, 'behind');
    assert.throws(() => G(w2.cwd, 'merge', '-q', '--no-edit', 'worktree-mod')); put(w2.cwd, 'a.txt', 'one two\n', 'merge the bundle');

    x.stop({ keep: true }); y = await board(x.dir, { store: x.st, from: x });
    const mod = y.s('mod'), v2 = y.s('w2');
    const e = await y.land(mod).catch((e) => e); assert.equal(e.code, 'bundle_open'); assert.match(e.message, /@w2에 열린 일 u/); assert.doesNotMatch(e.message, /@w1/);
    assert.equal(await code(y.done(mod)), 'bundle_open');
    const b2 = await y.land(v2); assert.deepEqual([b2.r.ok, b2.p.target], [true, 'worktree-mod']);
    await y.done(v2); await until(() => !y.s('w2') && !has(x.dir, 'worktree-w2'), { timeoutMs: 15000 });
    assert.equal(await code(y.done(mod)), 'not_landed');
    assert.equal((await y.land(mod)).r.code, 'behind'); G(mod.cwd, 'merge', '-q', '--no-edit', 'dev');
    const c = await y.land(mod);
    assert.deepEqual([c.r.ok, c.p.target, c.p.push, c.r.pushed], [true, 'dev', true, 'origin']);
    assert.equal(fs.readFileSync(path.join(x.dir, 'a.txt'), 'utf8').trim(), 'one two');
    assert.deepEqual(G(bare, 'branch', '--format=%(refname:short)').split('\n'), ['dev'], '묶음 브랜치는 올리지 않는다');
    for (const u of x.st.unitsLandingIn('worktree-mod')) { assert.equal(u.meta.landed.into.target, 'dev'); assert.equal(unitLaneState(u), 'merged'); }
    assert.equal((await y.done(mod, '묶음 끝')).land, 'landed');
    await until(() => !fs.existsSync(x.mod.cwd) && !has(x.dir, 'worktree-mod'), { timeoutMs: 15000 });
    assert.equal(x.sent.filter((m) => m.to === 'head').length, 1, JSON.stringify(x.to('head'))); assert.match(x.to('head')[0], /묶음 끝/);
    assert.equal(x.to('mod').filter((t) => /닫았다: ok/.test(t)).length, 2, '워커의 보고는 모더레이터에게');
  } finally { await (y || x).idle().catch(() => {}); (y || x).stop(); }
});

test('묶음을 막는 것과 막지 않는 것: 묶음에 없는 커밋·검토 대기는 막고, 닫힌 워커가 남긴 커밋은 착지 전 경고와 done 글에 이름만. 헤드의 착지도 같다', async () => {
  const x = await setup({ workers: ['w1', 'w2'], mod: { landReview: true } });
  try {
    const w1 = x.s('w1'), w2 = x.s('w2');
    put(w1.cwd, 'x.txt', 'x\n'); put(w2.cwd, 'y.txt', 'y\n');
    await x.done(w1, '못 했다', 'failed'); // 일은 닫혔지만 커밋이 남았다
    x.st.updateUnit(x.unit(w2).id, { meta: { ...x.unit(w2).meta, landReview: true } }); assert.equal((await x.done(w2)).land, 'wait');
    let e = await x.done(x.mod).catch((e) => e);
    assert.equal(e.code, 'bundle_open'); assert.match(e.message, /@w1에 묶음에 없는 커밋 1개/); assert.match(e.message, /@w2은 네 검토를 기다림\(커밋 1개\): .atrium land w2./);
    const r = await x.land(x.mod, 'w2'); assert.deepEqual([r.r.ok, r.p.target], [true, 'worktree-mod'], '모더레이터가 검토한 워커를 묶음에 착지한다');
    await until(() => !x.s('w2'), { timeoutMs: 15000 });
    await x.b.branch.killChild(x.mod, { name: 'w1' });
    assert.equal((await x.done(x.mod, '묶음 보고')).land, 'wait');
    assert.match(x.to('head').at(-1), /묶음에 들어오지 않은 것: 닫힌 워커의 브랜치에 커밋이 남았다: @w1 worktree-w1\(1개\)/);
    // 헤드가 착지하기 전에 새 일이 생기면 헤드의 착지도 막는다. 끝나면 착지하고, 경고가 git보다 먼저 온다
    await x.child(x.mod, 'w3');
    e = await x.land(x.head, 'mod').catch((e) => e); assert.equal(e.code, 'bundle_open'); assert.match(e.message, /@w3에 열린 일/);
    await x.b.branch.killChild(x.mod, { name: 'w3' });
    const p = await x.L.verb(x.head, { action: 'plan', name: 'mod' });
    assert.deepEqual([p.target, p.warn.length], ['dev', 1]); assert.match(p.warn[0], /@w1 worktree-w1/);
    assert.equal((await x.land(x.head, 'mod')).r.ok, true);
    await until(() => !has(x.dir, 'worktree-mod') && x.logs.some((l) => /land cleanup .*mod /.test(l)), { timeoutMs: 15000 }); // 치우기까지 끝난 뒤 표를 닫는다
    assert.ok(has(x.dir, 'worktree-w1'), '남은 커밋의 브랜치는 그대로');
  } finally { await x.idle().catch(() => {}); x.stop(); }
});

test('done failed는 워커가 일하는 중이어도 통과하고, 글에 아직 열린 워커를 댄다', async () => {
  const x = await setup({ workers: ['w1'] });
  try {
    put(x.s('w1').cwd, 'x.txt', 'x\n');
    const r = await x.done(x.mod, '막혔다', 'failed'); assert.equal(r.result, 'failed');
    assert.match(x.to('head').at(-1), /아직 열린 일이 있는 워커: @w1/);
  } finally { await x.idle().catch(() => {}); x.stop(); }
});

test('대상은 일에 남는다: 모더레이터가 닫혀도 워커와 이어 맡긴 일은 묶음으로, 묶음이 착지한 뒤의 다음 일은 merge.json 대상으로', async () => {
  const x = await setup({ workers: ['w1'] });
  try {
    const w1 = x.s('w1'); w1.worker = { keep: true };
    put(w1.cwd, 'x.txt', 'x\n');
    await x.b.kill({ session: x.mod.sessionId });
    assert.equal((await x.L.verb(w1, { action: 'plan' })).target, 'worktree-mod', '부모가 닫혔다');
    assert.equal((await x.land(w1)).r.ok, true); await x.done(w1);
    const u = x.U.create(x.head, w1, '다음 일', 'prompt').unit; assert.equal(u.meta.landTarget, 'worktree-mod', '묶음이 아직 착지하지 않았다');
    x.st.updateTry(x.st.openTryOf(w1.sessionId).id, { endedAt: Date.now() }); x.st.updateUnit(u.id, { status: 'cancelled' });
    const mu = x.st.unitsTo(x.mod.sessionId, 1)[0]; x.st.updateUnit(mu.id, { status: 'done', meta: { landed: { tip: 'x', target: 'dev' } } });
    assert.equal((x.U.create(x.head, w1, '그다음 일', 'prompt').unit.meta || {}).landTarget, undefined);
    // 옛 일(대상이 없다)은 merge.json 대상
    const old = { id: 'uold', from: x.head.sessionId, to: w1.sessionId, status: 'open' };
    assert.deepEqual(await x.L.landTarget(x.dir, old, x.L.config(x.dir)), { target: 'dev', bundle: false });
  } finally { await x.idle().catch(() => {}); x.stop(); }
});

test('묶음 브랜치가 없어졌다: merge.json 대상으로 판정하고 묶음에만 있던 커밋은 지우지 않는다. git이 답하지 않으면 없는 것으로 보지 않는다', async () => {
  const x = await setup({ workers: ['w1', 'w2'] });
  try {
    const w1 = x.s('w1'), w2 = x.s('w2'); w1.worker = { keep: true };
    put(w1.cwd, 'x.txt', 'x\n'); assert.equal((await x.land(w1)).r.ok, true); await x.done(w1); assert.ok(w1.worker.keptJob, '--keep 워커의 치우기 일');
    await x.b.kill({ session: x.mod.sessionId });
    G(x.dir, 'worktree', 'remove', '--force', x.mod.cwd); G(x.dir, 'branch', '-D', 'worktree-mod');
    const k = await x.b.branch.killChild(x.head, { name: 'w1' }).catch((e) => e);
    if (k instanceof Error) { const r = await x.L.clean(w1.worker.keptJob); assert.equal(r.why, 'not_merged'); } else assert.equal(k.killed[0].worktree, 'kept:not_merged');
    assert.ok(fs.existsSync(w1.cwd) && has(x.dir, 'worktree-w1'));
    put(w2.cwd, 'y.txt', 'y\n'); G(w2.cwd, 'merge', '-q', '--no-edit', 'dev');
    const p = await x.L.verb(w2, { action: 'plan' }); assert.deepEqual([p.target, p.bundle], ['dev', false]);
    assert.equal((await x.land(w2)).r.ok, true); assert.equal((await x.done(w2)).land, 'landed');
    // 모름
    const none = tmp('mtask-modn-');
    assert.equal(await branchExists(none, 'x'), null); assert.equal(await branchExists(x.dir, 'worktree-mod'), false); assert.equal(await branchExists(x.dir, 'dev'), true);
    assert.deepEqual(await x.L.bundles.resolve(none, 'worktree-mod', 'dev'), { target: 'worktree-mod', bundle: true });
    assert.equal(branchOnDisk(none, 'x'), null); assert.equal(branchOnDisk(x.dir, 'worktree-mod'), false); assert.equal(branchOnDisk(x.dir, 'dev'), true);
    G(x.dir, 'pack-refs', '--all'); assert.equal(branchOnDisk(x.dir, 'dev'), true); assert.equal(branchOnDisk(x.dir, 'worktree-mod'), false);
  } finally { await x.idle().catch(() => {}); x.stop(); }
});

test('치우기: 살아 있는 워커가 그 묶음에 착지하려 하면 묶음 워크트리와 브랜치를 지우지 않는다. 사람이 치워도 브랜치는 남는다', async () => {
  const x = await setup({ workers: ['w1'] });
  try {
    const job = { root: slash(x.dir), worktree: slash(x.mod.cwd), branch: 'worktree-mod', target: 'dev' };
    assert.equal((await x.L.clean(job)).why, 'bundle_open'); assert.ok(has(x.dir, 'worktree-mod'));
    const W = new WorktreeSessions(x.b);
    const v = await W.mergeView(x.s('w1')); assert.deepEqual([v.target, v.bundle, v.ahead], ['worktree-mod', true, 0]);
    assert.equal((await W.mergeView(x.mod)).target, 'dev');
    const d = await W.discard({ session: x.mod.sessionId, keepBranch: false }); assert.equal(d.keepBranch, true);
    assert.ok(!fs.existsSync(x.mod.cwd) && has(x.dir, 'worktree-mod'));
    // 쥔 체크아웃이 없어도 ref로 착지한다
    put(x.s('w1').cwd, 'x.txt', 'x\n'); assert.equal((await x.land(x.s('w1'))).r.ok, true);
  } finally { await x.idle().catch(() => {}); x.stop(); }
});

test('착지 맡기기: 모더레이터의 워커에게 사람이 맡긴 착지도 묶음 브랜치로 간다', async () => {
  const x = await setup({ workers: ['w1'] });
  try {
    const w1 = x.s('w1'); put(w1.cwd, 'x.txt', 'x\n'); await x.done(w1, '못 함', 'failed');
    const W = new WorktreeSessions(x.b); x.b.wtSessions = W;
    const r = await W.request({ session: w1.sessionId }); const u = x.st.getUnit(r.unit);
    assert.deepEqual([u.meta.target, u.meta.landTarget], ['worktree-mod', 'worktree-mod']);
    assert.equal((await x.L.verb(w1, { action: 'plan' })).target, 'worktree-mod');
  } finally { await x.idle().catch(() => {}); x.stop(); }
});

test('주인 없는 워크트리: 닫힌 워커의 것은 묶음 브랜치로 판정한다. 묶음에 든 것은 폴더만 지우고, 묶음 브랜치가 없어졌으면 남기고 사람에게 묻는다', async () => {
  for (const gone of [false, true]) {
    const x = await setup({ workers: ['w1'] });
    let clock = 1_000_000; let wt = null;
    try {
      const w1 = x.s('w1'); put(w1.cwd, 'x.txt', 'x\n'); assert.equal((await x.land(w1)).r.ok, true);
      await x.b.kill({ session: w1.sessionId });
      if (gone) { G(x.mod.cwd, 'checkout', '-q', '--detach'); G(x.dir, 'branch', '-D', 'worktree-mod'); }
      const before = x.sent.length;
      wt = attachWorktrees(x.b, { tickMs: 0, now: () => clock, orphanGraceMs: 1000 });
      await wt.sync('start'); clock += 2000; await wt.sync('tick');
      const card = () => x.st.openDecisions().find((d) => d.question.includes('worktree-w1'));
      if (gone) { await until(() => card(), { timeoutMs: 15000 }); assert.match(card().question, /안 합친 커밋 1/); assert.ok(fs.existsSync(w1.cwd)); }
      else {
        await until(() => !fs.existsSync(w1.cwd) && x.sent.length > before, { timeoutMs: 15000 });
        assert.equal(x.sent.at(-1).to, 'mod', '알림은 모더레이터에게'); assert.match(x.sent.at(-1).text, /worktree-mod/); assert.ok(has(x.dir, 'worktree-w1')); assert.equal(card(), undefined);
      }
    } finally { if (wt) wt.stop(); await x.idle().catch(() => {}); x.stop(); }
  }
});

test('판이 만드는 워크트리(codex 등)는 부모의 HEAD가 아니라 묶음 브랜치에서 갈라진다', async () => {
  const x = await setup();
  try { put(x.mod.cwd, 'm.txt', 'm\n'); await x.child(x.mod, 'cx', { kind: 'codex' }); assert.equal(G(x.dir, 'rev-parse', 'worktree-cx'), G(x.mod.cwd, 'rev-parse', 'HEAD')); assert.equal(x.unit(x.s('cx')).meta.landTarget, 'worktree-mod'); } finally { await x.idle().catch(() => {}); x.stop(); }
  const dir = repo(); G(dir, 'branch', 'worktree-mod', 'dev'); G(dir, 'checkout', '-q', 'main');
  const w = await makeChildWorktree({ cwd: dir, name: 'c1', probe: { root: dir, branch: 'main' }, from: 'worktree-mod' });
  assert.equal(G(w.dir, 'rev-parse', 'HEAD'), G(dir, 'rev-parse', 'dev')); assert.equal(w.base, 'worktree-mod');
  const o = await makeChildWorktree({ cwd: dir, name: 'c2', probe: { root: dir, branch: 'main' } }); assert.equal(G(o.dir, 'rev-parse', 'HEAD'), G(dir, 'rev-parse', 'main'));
});

// ---------- 검토에서 나온 경우 ----------
test('묶음 브랜치를 제 자신과 견주지 않는다: 모더레이터의 트리를 함께 쓴 하위가 마지막 주인이어도 착지 안 한 묶음 워크트리는 남는다', async () => {
  const x = await setup(); let wt = null, clock = 1_000_000;
  try {
    put(x.mod.cwd, 'x.txt', 'x\n'); await x.child(x.mod, 'rv', { worktree: null }); const rv = x.s('rv'); rv.cwd = x.mod.cwd; x.st.updateSession(rv.sessionId, { cwd: x.mod.cwd });
    assert.equal(x.unit(rv).meta.landTarget, 'worktree-mod');
    const v = await new WorktreeSessions(x.b).mergeView(rv); assert.deepEqual([v.target, v.bundle, v.ahead], ['dev', undefined, 1]);
    await x.b.kill({ session: x.mod.sessionId }); await new Promise((r) => setTimeout(r, 5)); await x.b.kill({ session: rv.sessionId });
    assert.equal((await x.L.clean({ root: slash(x.dir), worktree: slash(x.mod.cwd), branch: 'worktree-mod', target: 'worktree-mod', keepBranch: true })).why, 'not_merged');
    wt = attachWorktrees(x.b, { tickMs: 0, now: () => clock, orphanGraceMs: 1000 }); await wt.sync('start'); clock += 2000; await wt.sync('tick');
    await until(() => x.st.openDecisions().some((d) => d.question.includes('worktree-mod')), { timeoutMs: 15000 }); assert.ok(fs.existsSync(x.mod.cwd));
  } finally { if (wt) wt.stop(); await x.idle().catch(() => {}); x.stop(); }
});

test('착지해 치워진 모더레이터를 되살리면 새 워크트리 워커를 거절한다(조각이 대상에 바로 착지하지 않게). 남은 워커는 merge.json 대상으로 견준다', async () => {
  const x = await setup({ workers: ['w1'] });
  try {
    const w1 = x.s('w1'); w1.worker = { keep: true }; put(w1.cwd, 'x.txt', 'x\n'); await x.land(w1); await x.done(w1);
    G(x.dir, 'merge', '-q', '--ff-only', 'worktree-mod'); G(x.dir, 'worktree', 'remove', '--force', x.mod.cwd); G(x.dir, 'branch', '-D', 'worktree-mod'); x.mod.cwd = x.dir; // 되살린 자리: 주 체크아웃
    const e = await x.child(x.mod, 'w2').catch((e) => e); assert.equal(e.code, 'bundle_gone'); assert.match(e.message, /새 모더레이터/); assert.equal(x.s('w2'), undefined);
    assert.throws(() => x.U.create(x.mod, w1, '더', 'prompt'), (e) => e.code === 'bundle_gone');
    const mu = x.unit(x.mod); assert.match(x.L.childTail(x.mod, mu), /너는 이 묶음의 모더레이터/, '닫힌 일이 없으면 아직 만들기 전일 수 있다');
    x.st.updateUnit(mu.id, { status: 'done', closedAt: Date.now() }); assert.doesNotMatch(x.L.childTail(x.mod, mu), /너는 이 묶음의 모더레이터/);
    assert.deepEqual((await x.L.bundles.hold(x.mod, x.dir, 'dev')).open, [], 'git이 답하지 않은 것으로 적지 않는다');
    put(w1.cwd, 'y.txt', 'y\n'); assert.deepEqual((await x.L.bundles.hold(x.mod, x.dir, 'dev')).open.map((o) => [o.name, o.why, o.n]), [['w1', 'commits', 1]]);
  } finally { await x.idle().catch(() => {}); x.stop(); }
});

test('모더레이터가 묶음 브랜치에 있지 않으면 그 브랜치에 남은 커밋을 두고 끝내지 못한다. 다른 이유로 닫지 못하던 일도 없다', async () => {
  const x = await setup({ workers: ['w1'] });
  try {
    const w1 = x.s('w1'); put(w1.cwd, 'x.txt', 'x\n'); await x.land(w1); await x.done(w1); await until(() => !x.s('w1'), { timeoutMs: 15000 });
    G(x.mod.cwd, 'checkout', '-q', '--detach', 'dev');
    const e = await x.done(x.mod).catch((e) => e); assert.equal(e.code, 'bundle_open'); assert.match(e.message, /git switch worktree-mod/); assert.match(e.message, /커밋 1개/);
    assert.equal(await code(x.L.verb(x.mod, { action: 'plan' })), 'bundle_open');
    G(x.mod.cwd, 'switch', '-q', 'worktree-mod'); assert.equal((await x.land(x.mod)).r.ok, true); assert.equal((await x.done(x.mod)).land, 'landed');
  } finally { await x.idle().catch(() => {}); x.stop(); }
});

test('검토를 기다리던 일이 뒤 일과 함께 묶음에 들었으면 모더레이터를 닫는 데 걸리지 않는다', async () => {
  const x = await setup({ workers: ['w1'] });
  try {
    const w1 = x.s('w1'); w1.worker = { keep: true }; x.st.updateUnit(x.unit(w1).id, { meta: { ...x.unit(w1).meta, landReview: true } });
    put(w1.cwd, 'x.txt', 'x\n'); assert.equal((await x.done(w1)).land, 'wait'); assert.deepEqual(await x.L.bundles.usersOf('worktree-mod', x.dir), ['w1']);
    G(x.mod.cwd, 'merge', '-q', '--ff-only', 'worktree-w1'); // 손으로 합쳤다
    assert.deepEqual(await x.L.bundles.usersOf('worktree-mod', x.dir), []);
    const u1 = x.unit(w1), tip = { ...u1.meta.landWait, tip: '0'.repeat(40) }; x.st.updateUnit(u1.id, { meta: { ...u1.meta, landWait: tip } }); assert.deepEqual(await x.L.bundles.usersOf('worktree-mod', x.dir), ['w1']); // 기다리던 끝을 고쳐 다시 커밋했다
    x.st.insertUnit({ ...x.st.getUnit(u1.id), id: 'u-later', createdAt: u1.createdAt + 1, meta: { landTarget: 'worktree-mod', landed: { target: 'worktree-mod', tip: G(w1.cwd, 'rev-parse', 'HEAD') } } }); assert.deepEqual(await x.L.bundles.usersOf('worktree-mod', x.dir), [], '뒤 일의 착지가 덮는다');
    assert.equal((await x.land(x.mod)).r.ok, true); assert.equal((await x.done(x.mod)).land, 'landed'); await until(() => !x.s('mod'), { timeoutMs: 15000 });
  } finally { await x.idle().catch(() => {}); x.stop(); }
});

test('같은 이름으로 다시 띄운 모더레이터: 앞 모더레이터 때 열린 일도 막고, 앞 묶음이 끝난 워커의 다음 일은 새 묶음으로 새지 않는다. 자는 워커와 워커의 하위도 센다', async () => {
  const x = await setup({ workers: ['w1', 'w2'] });
  try {
    const w1 = x.s('w1'), w2 = x.s('w2'), m1 = x.mod; w2.worker = { keep: true };
    await x.child(w1, 'n1'); assert.equal(x.unit(x.s('n1')).meta.landTarget, 'worktree-mod', '워커의 하위도 묶음으로');
    x.s('n1').rt.sleep = { at: 1 };
    const e = await x.done(m1).catch((e) => e); assert.match(e.message, /@n1에 열린 일/); // 자는 세션
    await x.b.branch.killChild(w1, { name: 'n1' }); await x.done(w2, '없음', 'ok');
    await x.b.kill({ session: m1.sessionId });
    x.st.updateUnit(x.st.unitsTo(m1.sessionId, 1)[0].id, { status: 'done', meta: { landed: { tip: 'x', target: 'dev' } } });
    x.st.insertUnit({ id: 'ulast', from: x.head.sessionId, to: m1.sessionId, origin: 'prompt', spec: '커밋 없는 끝', status: 'done', createdAt: Date.now() + 5 });
    await new Promise((r) => setTimeout(r, 10));
    await x.child(x.head, 'mod2', { moderator: true, worktree: 'mod' }); const m2 = x.s('mod2');
    assert.equal((x.U.create(x.head, w2, '다음', 'prompt').unit.meta || {}).landTarget, undefined, 'm1의 묶음은 끝났다');
    assert.equal(x.U.create(m2, x.s('w2'), '새 묶음', 'prompt').unit.meta.landMod, m2.sessionId);
    const h = await x.L.bundles.hold(m2, x.dir, 'dev'); assert.ok(h.open.some((o) => o.name === 'w1' && o.why === 'open'), JSON.stringify(h));
  } finally { await x.idle().catch(() => {}); x.stop(); }
});

test('관계가 바뀌어도 대상은 그대로고, 묶음에 착지할 때 레인 관리자를 깨우지 않는다', async () => {
  const x = await setup({ workers: ['w1'] });
  try {
    const w1 = x.s('w1'); x.b.branch.setRelation(x.mod, w1, 'none', { quiet: true });
    put(w1.cwd, 'x.txt', 'x\n'); assert.equal((await x.L.verb(w1, { action: 'plan' })).target, 'worktree-mod'); await x.land(w1); await x.done(w1);
    const seen = []; const touch0 = x.U.laneTouch.bind(x.U); x.U.laneTouch = (id, o) => { seen.push([id, !!(o && o.quiet)]); return touch0(id, o); };
    const u = x.st.unitsLandingIn('worktree-mod')[0]; assert.equal((await x.land(x.mod)).r.ok, true);
    assert.ok(seen.some(([id, q]) => id === u.id && q), JSON.stringify(seen)); assert.equal(seen.some(([id, q]) => id === u.id && !q), false);
  } finally { await x.idle().catch(() => {}); x.stop(); }
});
