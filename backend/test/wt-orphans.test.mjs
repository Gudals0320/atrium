// 워크트리 상자 찌꺼기(2026-12-13 사람 "가끔 워크트리 같은거 찌꺼기남는데 뭐냐", 일 uc3d492).
// 경위: 판의 워크트리 치우기는 착지 길(atrium land → done ok)에서만 돌아, 걷은 병합 봇이 만든 <저장소>/.atrium/merge/<대상> 체크아웃이 노란 상자로 계속 그려졌고,
//   사람이 닫았거나 그 리포의 자체 병합으로 합친 워커의 워크트리는 아무도 알리지 않은 채 영원히 남았다.
// 불변식:
//   1. .atrium/merge/* 워크트리는 상자로 그리지 않는다. 주인이 없고 깨끗하며 대상에 든 것은 판이 뜰 때(첫 목록 읽기) 지운다.
//   2. 판이 저절로 지우는 것은 "워커 워크트리 + 주인 없음 + 유예 지남 + 깨끗함 + 대상에 합쳐짐"뿐이다. 브랜치는 남기고, 옛 주인의 일 부모에게 판 알림 한 줄.
//   3. 다른 세션(어느 워크스페이스든)이 그 안에서 돌면 주인이 있다: 건드리지 않는다. 판 세션 기록이 없는 사람의 워크트리(worktree-* 아닌 브랜치)도 건드리지 않는다.
//   4. 더럽거나 안 합쳐진 것은 지우지 않고 상자에 "주인 없음", 리포마다 사람 카드 하나. 카드는 워크트리마다 잃을 것(고친 파일 수, 안 합친 커밋 수)과
//      브랜치는 남는다는 것을 적는다. 지우기는 사람이 고를 때만(--force, 브랜치 남김). 두기는 다시 묻지 않는다. 판이 다시 떠도 카드 답을 받는다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { Store } from '../src/store.mjs';
import { newRuntime } from '../src/state.mjs';
import { Decisions } from '../src/decisions.mjs';
import { Lander } from '../src/land.mjs';
import { attachWorktrees } from '../src/worktrees.mjs';
import { pathKey } from '../src/workspaces.mjs';
import { WT_SID, isMergeBotWt } from '../src/wt-orphans.mjs';

const G = (dir, ...a) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...a], { encoding: 'utf8', windowsHide: true }).trim();
const hasRef = (dir, ref) => { try { G(dir, 'rev-parse', '--verify', '--quiet', ref); return true; } catch { return false; } };
const real = (p) => fs.realpathSync.native(p).split('\\').join('/');
const tmp = (p) => real(fs.mkdtempSync(path.join(os.tmpdir(), p)));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 20000, what = '') { const end = Date.now() + ms; while (Date.now() < end) { if (fn()) return; await sleep(50); } assert.fail('기다림 넘김: ' + what); }

function repo() {
  const dir = tmp('mtask-orph-');
  G(dir, 'init', '-q', '-b', 'dev');
  fs.writeFileSync(path.join(dir, 'a.txt'), 'a\n'); fs.writeFileSync(path.join(dir, '.gitignore'), '.atrium/\nnode_modules/\n');
  G(dir, 'add', '.'); G(dir, 'commit', '-q', '-m', 'init');
  const wts = tmp('mtask-orph-wt-');
  // 워크트리 하나 만들기: commits 개 커밋, merged면 dev에 ff로 합친다
  const add = (name, { branch = 'worktree-' + name, commits = 0, merged = false } = {}) => {
    const wt = wts + '/' + name;
    G(dir, 'worktree', 'add', '-q', '-b', branch, wt, 'dev');
    for (let i = 0; i < commits; i++) { fs.writeFileSync(path.join(wt, name + i + '.txt'), 'x\n'); G(wt, 'add', '.'); G(wt, 'commit', '-q', '-m', name + i); }
    if (merged) G(dir, 'merge', '-q', '--ff-only', branch);
    return wt;
  };
  return { dir, wts, add };
}

function board(dir, { store = null } = {}) {
  const dataDir = tmp('mtask-orph-db-');
  const st = store || new Store(path.join(dataDir, 'board.db'));
  const sent = [];
  const b = { store: st, sessions: new Map(), bus: new EventEmitter(), api: { broadcast: () => {} }, log: () => {}, hooked: () => true, boardLang: () => 'ko',
    queue: { enqueue: (sid, text) => { sent.push({ sid, text }); return { deliveryId: 'd' + sent.length }; } },
    docs: { isLead: (s) => s.name === 'lead' } };
  b.decisions = new Decisions(b, { relIndex: () => ({ workParentOf: () => null }) }, {});
  b.lander = new Lander(b, { nameOf: () => null }, { cleanDelayMs: 10, leftoverDelaysMs: [] });
  const wsKey = pathKey(dir);
  st.insertWorkspace({ key: wsKey, kind: 'repo', root: dir, createdAt: Date.now() });
  const open = (name, cwd, ws = wsKey) => { const s = { sessionId: crypto.randomUUID(), name, cwd, kind: 'claude', workspaceKey: ws, createdAt: Date.now(), rt: newRuntime({ kind: 'claude', hooked: true }) }; b.sessions.set(s.sessionId, s); return s; };
  const closedRec = (name, cwd, parent = null) => {
    const sid = crypto.randomUUID();
    st.insertSession({ sessionId: sid, name, cwd, permissionMode: 'default', createdAt: Date.now(), runtime: { cwd }, workspaceKey: wsKey });
    st.updateSession(sid, { closedAt: Date.now() });
    if (parent) st.insertUnit({ id: 'u' + sid.slice(0, 6), from: parent, to: sid, origin: 'child', spec: 'x', status: 'done', createdAt: Date.now() });
    return sid;
  };
  return { b, st, sent, wsKey, open, closedRec, dataDir };
}
const listed = (dir) => G(dir, 'worktree', 'list', '--porcelain').split(/\r?\n/).filter((l) => l.startsWith('worktree ')).map((l) => pathKey(l.slice(9)));
const cardsOf = (st) => st.openDecisions().filter((d) => d.sessionId === WT_SID);

test('isMergeBotWt: 저장소 안 .atrium/merge/* 만', () => {
  assert.equal(isMergeBotWt('D:/w/core/.atrium/merge/main', 'D:/w/core'), true);
  assert.equal(isMergeBotWt('D:\\w\\core\\.atrium\\merge\\main', 'd:/w/core'), true);
  assert.equal(isMergeBotWt('D:/w/core/.claude/worktrees/x', 'D:/w/core'), false);
  assert.equal(isMergeBotWt('D:/w/other/.atrium/merge/main', 'D:/w/core'), false);
});

test('주인 없는 워크트리: 병합 봇 체크아웃은 그리지 않고 지운다, 합쳐진 워커는 유예 뒤 지운다, 나머지는 사람 카드(잃을 것과 브랜치 남김)', async () => {
  const r = repo();
  const merge = r.dir + '/.atrium/merge/dev';
  G(r.dir, 'worktree', 'add', '-q', '--detach', merge, 'dev');
  const done = r.add('done', { commits: 1, merged: true });
  const dirty = r.add('dirty');
  fs.writeFileSync(path.join(dirty, 'a.txt'), 'changed\n'); fs.writeFileSync(path.join(dirty, 'n1.txt'), '1\n'); fs.writeFileSync(path.join(dirty, 'n2.txt'), '2\n');
  const hal = r.add('hal-x', { commits: 2 });
  const busy = r.add('busy', { commits: 1, merged: true });
  const human = r.add('mine', { branch: 'feature-y' });
  const t = board(r.dir);
  const lead = t.open('lead', r.dir);
  t.closedRec('w-done', done, lead.sessionId);
  t.open('other', busy + '/sub', 'c:/elsewhere'); // 다른 워크스페이스 세션이 그 안에서 돈다
  let clock = 1_000_000;
  const wt = attachWorktrees(t.b, { tickMs: 0, now: () => clock, orphanGraceMs: 60_000 });
  try {
    await wt.sync('start');
    // 1. 병합 봇 체크아웃: 상자 없음, 판이 뜰 때 지운다(유예 없음)
    assert.ok(!t.st.worktreeAreas().some((a) => /\.atrium\/merge\//.test(a.path)), '병합 봇 체크아웃은 상자로 그리지 않는다');
    await until(() => !listed(r.dir).includes(pathKey(merge)) && !fs.existsSync(merge), 20000, 'merge/dev 지움');
    // 유예 중: 워커 워크트리는 그대로
    assert.ok(fs.existsSync(done));
    assert.equal(cardsOf(t.st).length, 0);
    // 2. 유예 뒤
    clock += 61_000;
    await wt.sync('tick');
    await until(() => !fs.existsSync(done) && cardsOf(t.st).length === 1, 30000, '합쳐진 워커 지움 + 카드');
    await sleep(300);
    assert.equal(listed(r.dir).includes(pathKey(done)), false);
    assert.equal(hasRef(r.dir, 'refs/heads/worktree-done'), true, '브랜치는 남긴다');
    const told = t.sent.filter((m) => m.sid === lead.sessionId);
    assert.equal(told.length, 1, JSON.stringify(t.sent));
    assert.match(told[0].text, /^\[Atrium\] /); assert.ok(told[0].text.includes('worktree-done') && told[0].text.includes('브랜치는 남겼다'), told[0].text);
    // 3. 주인 있는 것·사람의 워크트리는 그대로
    assert.ok(fs.existsSync(busy) && fs.existsSync(human));
    // 4. 카드: 리포마다 하나, 워크트리마다 잃을 것, 브랜치 남김
    const [card] = cardsOf(t.st);
    assert.deepEqual(card.options, ['지우기', '두기']);
    assert.ok(card.question.includes('worktree-dirty: 고친 파일 3 · 커밋은 모두 합쳐짐'), card.question);
    assert.ok(card.question.includes('worktree-hal-x: 고친 파일 없음 · 안 합친 커밋 2'), card.question);
    assert.ok(card.question.includes('브랜치는 남는다'), card.question);
    assert.ok(!card.question.includes('busy') && !card.question.includes('feature-y'), card.question);
    assert.ok(t.b.decisions.openAll().some((d) => d.id === card.id), '판 세션이 아니어도 할 일 목록에 보인다');
    // 상자 "주인 없음"
    const view = wt.view(t.wsKey);
    const flag = (p) => (view.find((a) => a.wt === pathKey(p)) || {}).orphan === true;
    assert.equal(flag(dirty), true); assert.equal(flag(hal), true); assert.equal(flag(busy), false); assert.equal(flag(human), false);
    // 다시 읽어도 같은 카드(새로 만들지 않는다)
    await wt.sync('tick'); await sleep(300);
    assert.deepEqual(cardsOf(t.st).map((d) => d.id), [card.id]);
    // 5. 사람이 지우기: --force로 지우고 브랜치는 남긴다
    t.b.decisions.answer({ id: card.id, answer: '지우기' });
    await until(() => !fs.existsSync(dirty) && !fs.existsSync(hal), 30000, '사람이 고른 지우기');
    assert.equal(hasRef(r.dir, 'refs/heads/worktree-dirty'), true);
    assert.equal(hasRef(r.dir, 'refs/heads/worktree-hal-x'), true);
    assert.ok(fs.existsSync(busy) && fs.existsSync(human));
    await wt.sync('tick'); await sleep(200);
    assert.equal(cardsOf(t.st).length, 0);
  } finally { wt.stop(); try { t.st.close(); } catch {} }
});

test('주인 없는 워크트리: 두기는 다시 묻지 않는다, 판이 다시 떠도 카드 답을 받는다, 세션이 다시 들면 주인 있음', async () => {
  const r = repo();
  const hal = r.add('keep-me', { commits: 1 });
  const back = r.add('back', { commits: 1 });
  const t = board(r.dir);
  let clock = 5_000_000;
  let wt = attachWorktrees(t.b, { tickMs: 0, now: () => clock, orphanGraceMs: 1000 });
  await wt.sync('start'); clock += 2000; await wt.sync('tick');
  await until(() => cardsOf(t.st).length === 1 && cardsOf(t.st)[0].question.includes('worktree-back'), 30000, '카드');
  wt.stop();
  // 판이 다시 뜬다: 같은 기록, 새 판 객체(예전 claim은 사라졌다)
  const t2 = board(r.dir, { store: t.st });
  wt = attachWorktrees(t2.b, { tickMs: 0, now: () => clock, orphanGraceMs: 1000 });
  try {
    await wt.sync('start');
    const [card] = cardsOf(t.st);
    const res = t2.b.decisions.answer({ id: card.id, answer: '두기' });
    assert.equal(res.claimed, true, '판이 받는다(세션에 [결정] 글을 넣지 않는다)');
    await sleep(200);
    assert.ok(fs.existsSync(hal) && fs.existsSync(back));
    // 유예·다시 재기 간격이 지나도 같은 자리는 다시 묻지 않는다
    clock += 2000; await wt.sync('tick'); clock += 31 * 60_000; await wt.sync('tick'); await sleep(1500);
    assert.equal(cardsOf(t.st).length, 0);
    // 세션이 다시 들면 주인 있음(주인 없음 표시가 풀린다)
    t2.open('again', back);
    await wt.sync('tick');
    assert.notEqual((wt.view(t2.wsKey).find((a) => a.wt === pathKey(back)) || {}).orphan, true);
    assert.equal((wt.view(t2.wsKey).find((a) => a.wt === pathKey(hal)) || {}).orphan, true);
  } finally { wt.stop(); try { t.st.close(); } catch {} }
});

test('주인 없는 워크트리의 무시 파일: 저절로 지울 때 먼저 옮기고 알림에 적는다. 못 옮기면 남기고 카드에 적으며, 사람이 그 카드에서 고를 때만 함께 지운다', async () => {
  const r = repo();
  fs.appendFileSync(path.join(r.dir, '.gitignore'), 'experiments/\n'); G(r.dir, 'commit', '-qam', 'ignore experiments');
  const put = (wt, text) => { fs.mkdirSync(path.join(wt, 'experiments')); fs.writeFileSync(path.join(wt, 'experiments', 'r.md'), text); };
  const small = r.add('small', { commits: 1, merged: true }); put(small, 'ok');
  const big = r.add('big'); put(big, 'over the cap');
  const dirty = r.add('dirty2'); put(dirty, 'over the cap too'); fs.writeFileSync(path.join(dirty, 'n.txt'), 'n');
  const t = board(r.dir);
  t.b.lander.ignoredMax.maxBytes = 5;
  const lead = t.open('lead', r.dir); t.closedRec('w-small', small, lead.sessionId);
  let clock = 1_000_000;
  const wt = attachWorktrees(t.b, { tickMs: 0, now: () => clock, orphanGraceMs: 1000 });
  try {
    await wt.sync('start'); clock += 2000; await wt.sync('tick');
    const q = () => (cardsOf(t.st)[0] || { question: '' }).question;
    // 알림은 폴더를 지운 뒤에 넣는다: 폴더와 카드만 기다리면 알림보다 먼저 볼 수 있다
    await until(() => !fs.existsSync(small) && q().includes('worktree-big') && q().includes('worktree-dirty2') && t.sent.some((m) => m.sid === lead.sessionId), 30000, '지움과 카드와 알림');
    assert.equal(fs.readFileSync(path.join(r.dir, '.atrium/records/wt-small/experiments/r.md'), 'utf8'), 'ok');
    assert.ok(t.sent.some((m) => m.sid === lead.sessionId && m.text.includes('/.atrium/records/wt-small')), JSON.stringify(t.sent));
    assert.match(q(), /worktree-big: 고친 파일 없음 · 커밋은 모두 합쳐짐 · 옮기지 못한 무시 파일 적어도 1개\(0\.0MB, 지우면 사라짐\)/);
    assert.match(q(), /worktree-dirty2: 고친 파일 1 · 커밋은 모두 합쳐짐(?! · 옮기지)/, '더러움에서 멈춰 무시 파일은 아직 모른다');
    // 옮긴 자리 한 줄은 판의 실어 보내기(decisions.mjs attachFront)로 부모의 다음 글 앞에 붙는다
    t.b.lander.tellIgnored(lead.sessionId, { worktree: small, name: 'w' }, { worktree: true, ignored: { dir: 'X:/kept', files: 1, bytes: 1 } });
    assert.match(t.b.decisions.attachFront({ sessionId: lead.sessionId, deliveryId: 'dr', origin: 'human' }) || '', /X:\/kept/);
    const first = cardsOf(t.st)[0];
    t.b.decisions.answer({ id: first.id, answer: '지우기' });
    await until(() => !fs.existsSync(big) && cardsOf(t.st).some((c) => c.id !== first.id), 30000, '카드가 적은 것은 지우고 적지 않은 것은 다시 묻는다');
    assert.ok(fs.existsSync(path.join(dirty, 'experiments', 'r.md')));
    assert.match(q(), /worktree-dirty2: 고친 파일 1 .*옮기지 못한 무시 파일/);
    t.b.decisions.answer({ id: cardsOf(t.st)[0].id, answer: '지우기' });
    await until(() => !fs.existsSync(dirty), 30000, '알고 고른 지우기');
  } finally { wt.stop(); try { t.st.close(); } catch {} }
});
