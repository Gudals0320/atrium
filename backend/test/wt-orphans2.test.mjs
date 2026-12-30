// 남은 워크트리 2(2026-12-13 사람 "야 아직도 짜투리 워크트리가 남아도는데요", 일 ue91905).
// 경위: wt-orphans(uc3d492)는 돌았지만 (1) 워커가 atrium done --record로 붙인 워크트리 뿌리의 기록 파일 하나 때문에 거의 모든 워커 워크트리가
//   "고친 파일 1 · 커밋은 모두 합쳐짐" 카드로 올라 사람이 매번 지우기를 눌렀고, (2) git 목록만 봐서 git 연결이 끊긴 옛 폴더(.git 없음, gitdir 사라짐)를 놓쳤다.
// 불변식:
//   1. 추적 안 한 파일 가운데 옛 주인 워커의 일 기록 폴더(.atrium/records/<워커>-<일>/)에 같은 내용으로 있는 것은 더러움에서 뺀다(판정·카드 모두).
//      그것뿐인 합쳐진 워크트리는 판이 지운다(브랜치는 남긴다). 이름이 같아도 내용이 다르면 센다. 기록 사본 말고 다른 파일이 있으면 그것만 센다.
//   2. 판 워크트리 자리(<리포>/.claude/worktrees/, <위치>/<리포 ID>/) 아래 git 목록에 없고 살아 있는 .git이 없으며 세션이 돌지 않는 폴더:
//      빈 것(링크만 포함)은 유예 뒤 판이 지운다(링크는 링크만, 링크 대상은 그대로). 파일이 든 것은 같은 리포 카드에 "git 연결이 끊긴 폴더 n개: 이름 · 파일 m개".
//      지우기는 사람이 고를 때만(링크 대상은 그대로), 두기는 다시 묻지 않는다.
//   3. 살아 있는 .git이 있는 폴더, 세션이 도는 폴더, 판 워크트리 자리 밖 폴더, 판이 다시 치우는 자리(goneWorktrees left)는 건드리지 않는다.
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
import { repoIdOf } from '../src/worktree-names.mjs';
import { WT_SID, countFiles, deadFolders, wtBasesOf, copyCheck, recordHashes, measureLoss } from '../src/wt-orphans.mjs';

const G = (dir, ...a) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...a], { encoding: 'utf8', windowsHide: true }).trim();
const hasRef = (dir, ref) => { try { G(dir, 'rev-parse', '--verify', '--quiet', ref); return true; } catch { return false; } };
const real = (p) => fs.realpathSync.native(p).split('\\').join('/');
const tmp = (p) => real(fs.mkdtempSync(path.join(os.tmpdir(), p)));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 20000, what = '') { const end = Date.now() + ms; while (Date.now() < end) { if (fn()) return; await sleep(50); } assert.fail('기다림 넘김: ' + what); }
const write = (p, s) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, s); };
const link = (target, at) => { fs.mkdirSync(path.dirname(at), { recursive: true }); fs.symlinkSync(target, at, process.platform === 'win32' ? 'junction' : 'dir'); };

function repo() {
  const dir = tmp('mtask-orph2-');
  G(dir, 'init', '-q', '-b', 'dev');
  write(path.join(dir, 'a.txt'), 'a\n'); write(path.join(dir, '.gitignore'), '.atrium/\nnode_modules/\n');
  G(dir, 'add', '.'); G(dir, 'commit', '-q', '-m', 'init');
  const wts = tmp('mtask-orph2-wt-');
  const add = (name, { branch = 'worktree-' + name, commits = 0, merged = false } = {}) => {
    const wt = wts + '/' + name;
    G(dir, 'worktree', 'add', '-q', '-b', branch, wt, 'dev');
    for (let i = 0; i < commits; i++) { write(path.join(wt, name + i + '.txt'), 'x\n'); G(wt, 'add', '.'); G(wt, 'commit', '-q', '-m', name + i); }
    if (merged) G(dir, 'merge', '-q', '--ff-only', branch);
    return wt;
  };
  return { dir, wts, add };
}

function board(dir, { wtRoot = '' } = {}) {
  const dataDir = tmp('mtask-orph2-db-');
  const st = new Store(path.join(dataDir, 'board.db'));
  const sent = [];
  const b = { store: st, sessions: new Map(), bus: new EventEmitter(), api: { broadcast: () => {} }, log: () => {}, hooked: () => true, boardLang: () => 'ko',
    queue: { enqueue: (sid, text) => { sent.push({ sid, text }); return { deliveryId: 'd' + sent.length }; } },
    docs: { isLead: (s) => s.name === 'lead' },
    features: { settings: { get: () => ({ worktreeRoot: wtRoot }) } } };
  b.decisions = new Decisions(b, { relIndex: () => ({ workParentOf: () => null }) }, {});
  b.lander = new Lander(b, { nameOf: () => null }, { cleanDelayMs: 10, leftoverDelaysMs: [] });
  const wsKey = pathKey(dir);
  st.insertWorkspace({ key: wsKey, kind: 'repo', root: dir, createdAt: Date.now() });
  const open = (name, cwd) => { const s = { sessionId: crypto.randomUUID(), name, cwd, kind: 'claude', workspaceKey: wsKey, createdAt: Date.now(), rt: newRuntime({ kind: 'claude', hooked: true }) }; b.sessions.set(s.sessionId, s); return s; };
  // 닫힌 워커 기록 + done --record 사본(주 체크아웃 .atrium/records/<워커>-<일>/)
  const closedWorker = (name, cwd, parent, records = []) => {
    const sid = crypto.randomUUID();
    st.insertSession({ sessionId: sid, name, cwd, permissionMode: 'default', createdAt: Date.now(), runtime: { cwd }, workspaceKey: wsKey });
    st.updateSession(sid, { closedAt: Date.now() });
    const uid = 'u' + sid.slice(0, 6);
    st.insertUnit({ id: uid, from: parent, to: sid, origin: 'child', spec: 'x', status: 'done', createdAt: Date.now() });
    if (records.length) {
      const rd = dir + '/.atrium/records/' + name + '-' + uid;
      for (const r of records) write(path.join(rd, r.name), r.text);
      st.updateUnit(uid, { records: { dir: rd, files: records.map((r) => ({ name: r.name, bytes: Buffer.byteLength(r.text) })), at: Date.now() } });
    }
    return sid;
  };
  return { b, st, sent, wsKey, open, closedWorker };
}
const cardsOf = (st) => st.openDecisions().filter((d) => d.sessionId === WT_SID);
const eventsOf = (st, type) => { try { return st.db.prepare('SELECT data FROM events WHERE type = ?').all(type).map((r) => JSON.parse(r.data)); } catch { return null; } };

test('기록 사본 판정: 내용 해시로(이름 같고 내용 다르면 사본 아님), 세기는 사본만 뺀다', async () => {
  const r = repo();
  const wt = r.add('rec', { commits: 1, merged: true });
  const rd = r.dir + '/.atrium/records/rec-u1';
  write(rd + '/rec-record.md', '# 기록\n결과\n');
  write(wt + '/rec-record.md', '# 기록\n결과\n');
  write(wt + '/other.md', '# 기록\n결과\n다름\n');
  write(wt + '/sub/copy-renamed.md', '# 기록\n결과\n'); // 이름이 달라도 내용이 같으면 사본
  const skip = copyCheck(wt, recordHashes([rd]));
  assert.equal(skip('rec-record.md'), true);
  assert.equal(skip('sub/copy-renamed.md'), true);
  assert.equal(skip('other.md'), false);
  assert.equal(copyCheck(wt, recordHashes([])), null, '기록이 없으면 판정 없음');
  const loss = await measureLoss(wt, 'dev', skip);
  assert.equal(loss.dirty, 1); assert.equal(loss.copies, 2); assert.equal(loss.ahead, 0);
  const plain = await measureLoss(wt, 'dev');
  assert.equal(plain.dirty, 3, '판정이 없으면 파일마다 센다(-uall)');
});

test('기록 파일 하나만 남은 합쳐진 워커 워크트리는 판이 지운다, 내용이 다른 같은 이름 파일·다른 파일은 카드에 그것만 센다', async () => {
  const r = repo();
  const only = r.add('w-aside', { commits: 1, merged: true });
  const changed = r.add('w-side', { commits: 1, merged: true });
  const mixed = r.add('w-mix', { commits: 1, merged: true });
  const t = board(r.dir);
  const lead = t.open('lead', r.dir);
  // 워커가 done --record로 붙인 파일: 워크트리 뿌리에 추적 안 한 채 남고, 판이 기록 폴더로 복사했다
  write(only + '/w-aside-record.md', '조사 결과\n');
  t.closedWorker('w-aside', only, lead.sessionId, [{ name: 'w-aside-record.md', text: '조사 결과\n' }]);
  write(changed + '/w-side-record.md', '조사 결과(복사 뒤에 고침)\n');
  t.closedWorker('w-side', changed, lead.sessionId, [{ name: 'w-side-record.md', text: '조사 결과\n' }]);
  write(mixed + '/w-mix-record.md', '기록\n'); write(mixed + '/forgot.txt', '커밋 안 한 새 파일\n');
  t.closedWorker('w-mix', mixed, lead.sessionId, [{ name: 'w-mix-record.md', text: '기록\n' }]);
  let clock = 1_000_000;
  const wt = attachWorktrees(t.b, { tickMs: 0, now: () => clock, orphanGraceMs: 60_000 });
  try {
    await wt.sync('start');
    clock += 61_000;
    await wt.sync('tick');
    // 판정은 워커마다 따로 끝난다(wt-orphans.mjs): 카드가 한 장 떠도 두 항목이 다 오를 때까지 기다린다(감사: 첫 카드에 w-side만 있던 흔들림)
    const both = () => { const c = cardsOf(t.st); return c.length === 1 && c[0].question.includes('worktree-w-side') && c[0].question.includes('worktree-w-mix'); };
    const toldLead = () => t.sent.some((m) => m.sid === lead.sessionId && m.text.includes('worktree-w-aside')); // 지운 뒤 부모 알림도 따로 끝난다
    await until(() => !fs.existsSync(only) && both() && toldLead(), 30000, '기록 파일만 남은 워크트리 지움 + 부모 알림 + 두 항목이 다 오른 카드');
    assert.equal(hasRef(r.dir, 'refs/heads/worktree-w-aside'), true, '브랜치는 남긴다');
    assert.ok(fs.existsSync(r.dir + '/.atrium/records'), '기록 폴더는 그대로');
    const told = t.sent.filter((m) => m.sid === lead.sessionId && m.text.includes('worktree-w-aside'));
    assert.equal(told.length, 1, JSON.stringify(t.sent));
    const [card] = cardsOf(t.st);
    assert.ok(card.question.includes('worktree-w-side: 고친 파일 1 · 커밋은 모두 합쳐짐'), card.question);
    assert.ok(card.question.includes('worktree-w-mix: 고친 파일 1 · 커밋은 모두 합쳐짐'), card.question);
    assert.ok(!card.question.includes('w-aside'), card.question);
    assert.ok(!card.question.includes('git 연결이 끊긴'), card.question);
    assert.ok(fs.existsSync(changed) && fs.existsSync(mixed));
  } finally { wt.stop(); try { t.st.close(); } catch {} }
});

test('git 연결이 끊긴 폴더: 빈 것(링크만)은 판이 지우고 링크 대상은 그대로, 파일 든 것·gitdir 죽은 것은 카드, 세션·살아 있는 .git·자리 밖은 그대로', async () => {
  const r = repo();
  const loc = tmp('mtask-orph2-loc-');
  const base = loc + '/' + repoIdOf(r.dir);
  const inRepo = r.dir + '/.claude/worktrees';
  const target = tmp('mtask-orph2-target-'); write(target + '/keep.txt', '링크 대상\n');
  // 빈 것: 빈 하위 폴더와 링크(주 체크아웃 node_modules junction 꼴)만
  const empty = base + '/k4-migrate'; fs.mkdirSync(empty + '/app/sub', { recursive: true }); link(target, empty + '/node_modules');
  const emptyIn = inRepo + '/voice-local'; fs.mkdirSync(emptyIn, { recursive: true });
  // 파일 든 것
  const files = base + '/h10a-rooms'; write(files + '/shot.png', 'png'); write(files + '/notes/a.md', 'a'); link(target, files + '/node_modules');
  // .git 파일이 있는데 gitdir이 없다
  const deadGit = base + '/kakao-todo-m2'; write(deadGit + '/.git', 'gitdir: ' + r.dir + '/.git/worktrees/kakao-todo-m2\n'); write(deadGit + '/x.txt', 'x');
  // 세션이 도는 폴더
  const busy = base + '/busy-one'; write(busy + '/y.txt', 'y');
  // 살아 있는 .git(따로 만든 클론)
  const clone = base + '/my-clone'; fs.mkdirSync(clone, { recursive: true }); G(clone, 'init', '-q'); write(clone + '/z.txt', 'z');
  // 판 워크트리 자리 밖(사람이 만든 곳)
  const outside = loc + '/elsewhere/old'; fs.mkdirSync(outside, { recursive: true });
  // 판이 다 못 지워 다시 치우는 자리
  const retry = base + '/retrying'; write(retry + '/locked.exe', 'x');
  // 살아 있는 워크트리(판 자리 안)
  G(r.dir, 'worktree', 'add', '-q', '-b', 'feature-alive', base + '/alive', 'dev'); // 사람 브랜치(워커 워크트리가 아니다)
  const t = board(r.dir, { wtRoot: loc });
  t.st.setMeta('goneWorktrees', [{ path: retry.toLowerCase(), at: Date.now(), left: true, root: r.dir, tries: 1, files: [] }]);
  t.open('lead', r.dir);
  t.open('in-dead', busy);
  let clock = 2_000_000;
  const wt = attachWorktrees(t.b, { tickMs: 0, now: () => clock, orphanGraceMs: 60_000 });
  try {
    await wt.sync('start');
    await sleep(300);
    assert.ok(fs.existsSync(empty) && fs.existsSync(emptyIn), '유예 중에는 그대로');
    assert.equal(cardsOf(t.st).length, 0);
    clock += 61_000;
    await wt.sync('tick');
    await until(() => !fs.existsSync(empty) && !fs.existsSync(emptyIn) && cardsOf(t.st).length === 1, 30000, '빈 폴더 지움 + 카드');
    assert.ok(fs.existsSync(target + '/keep.txt'), '링크 대상은 그대로');
    const [card] = cardsOf(t.st);
    assert.ok(card.question.includes('git 연결이 끊긴 폴더 2개: h10a-rooms · 파일 2개; kakao-todo-m2 · 파일 2개'), card.question);
    assert.ok(!card.question.includes('세션 없이 남은 워크트리'), card.question);
    for (const n of ['busy-one', 'my-clone', 'elsewhere', 'retrying', 'alive', 'voice-local', 'k4-migrate']) assert.ok(!card.question.includes(n), n + ': ' + card.question);
    assert.deepEqual(card.options, ['지우기', '두기']);
    assert.ok(fs.existsSync(busy) && fs.existsSync(clone + '/z.txt') && fs.existsSync(outside) && fs.existsSync(retry + '/locked.exe') && fs.existsSync(base + '/alive/a.txt'));
    // 다시 읽어도 같은 카드
    await wt.sync('tick'); await sleep(300);
    assert.deepEqual(cardsOf(t.st).map((d) => d.id), [card.id]);
    // 사람이 지우기: 파일째 지우고 링크 대상은 그대로
    t.b.decisions.answer({ id: card.id, answer: '지우기' });
    await until(() => !fs.existsSync(files) && !fs.existsSync(deadGit), 30000, '사람이 고른 끊긴 폴더 지우기');
    assert.ok(fs.existsSync(target + '/keep.txt'), '링크 대상은 그대로(사람이 지울 때도)');
    assert.ok(fs.existsSync(busy) && fs.existsSync(clone + '/z.txt') && fs.existsSync(base + '/alive/a.txt'));
    await wt.sync('tick'); await sleep(200);
    assert.equal(cardsOf(t.st).length, 0);
  } finally { wt.stop(); try { t.st.close(); } catch {} }
});

test('git 연결이 끊긴 폴더: 두기는 다시 묻지 않는다, 같은 카드에 남은 워크트리와 함께 묻는다', async () => {
  const r = repo();
  const inRepo = r.dir + '/.claude/worktrees';
  const old = inRepo + '/m3-newtab'; write(old + '/left.txt', 'l');
  const hal = r.add('hal-x', { commits: 1 });
  const t = board(r.dir);
  let clock = 3_000_000;
  const wt = attachWorktrees(t.b, { tickMs: 0, now: () => clock, orphanGraceMs: 1000 });
  try {
    await wt.sync('start'); clock += 2000; await wt.sync('tick');
    await until(() => cardsOf(t.st).length === 1 && cardsOf(t.st)[0].question.includes('m3-newtab') && cardsOf(t.st)[0].question.includes('worktree-hal-x'), 30000, '한 카드');
    const [card] = cardsOf(t.st);
    assert.ok(card.question.includes('세션 없이 남은 워크트리 1개: worktree-hal-x: 고친 파일 없음 · 안 합친 커밋 1.'), card.question);
    assert.ok(card.question.includes('git 연결이 끊긴 폴더 1개: m3-newtab · 파일 1개.'), card.question);
    t.b.decisions.answer({ id: card.id, answer: '두기' });
    await sleep(200);
    clock += 2000; await wt.sync('tick'); clock += 31 * 60_000; await wt.sync('tick'); await sleep(1500);
    assert.equal(cardsOf(t.st).length, 0, '두기는 다시 묻지 않는다');
    assert.ok(fs.existsSync(old + '/left.txt') && fs.existsSync(hal));
  } finally { wt.stop(); try { t.st.close(); } catch {} }
});

test('끊긴 폴더 찾기·파일 세기 단위', async () => {
  const root = tmp('mtask-orph2-u-');
  G(root, 'init', '-q');
  assert.deepEqual(wtBasesOf(root, '').map(pathKey), [pathKey(root + '/.claude/worktrees'), pathKey(root + '/.atrium/worktrees')]);
  assert.deepEqual(wtBasesOf(root, 'E:/wt').map(pathKey), [pathKey(root + '/.claude/worktrees'), pathKey(root + '/.atrium/worktrees'), pathKey('E:/wt/' + repoIdOf(root))]);
  // 워크트리 워크스페이스(주 체크아웃이 아닌 뿌리)는 보지 않는다
  G(root, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-q', '--allow-empty', '-m', 'i');
  const w2 = tmp('mtask-orph2-u2-') + '/w'; G(root, 'worktree', 'add', '-q', '--detach', w2);
  assert.deepEqual(wtBasesOf(w2, ''), []);
  const base = root + '/.claude/worktrees';
  const target = tmp('mtask-orph2-ut-'); for (let i = 0; i < 5; i++) write(target + '/f' + i, 'x');
  write(base + '/a/one.txt', '1'); link(target, base + '/a/nm');
  fs.mkdirSync(base + '/b', { recursive: true });
  link(target, base + '/c'); // 자리 바로 아래 링크는 폴더로 보지 않는다
  const found = deadFolders([base], new Set(), () => false).map((x) => x.key.split('/').pop()).sort();
  assert.deepEqual(found, ['a', 'b']);
  assert.deepEqual(deadFolders([base], new Set([pathKey(base + '/a')]), () => false).map((x) => x.key.split('/').pop()), ['b']);
  assert.deepEqual(await countFiles(base + '/a'), { files: 1, more: false }, '링크 안은 세지 않는다');
  write(base + '/d/1', '1'); write(base + '/d/2', '2'); write(base + '/d/3', '3');
  assert.deepEqual(await countFiles(base + '/d', 2), { files: 2, more: true });
});
