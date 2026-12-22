// done-autoclose A: done --record가 받는 자리. 세션의 제 워크트리(rt.home)와 OS 임시 폴더(사람 결정 2026-12-22 "제한 풀기").
//   옛 버그: claude -w 하위는 잠재우기 뒤 rt.cwd가 주 체크아웃으로 바뀌는데(home-wt.mjs) 받는 자리가 rt.home을 보지 않아 제 워크트리 파일이 거절됐다.
//   지시서(--brief)는 제 워크트리만 더하고 임시 폴더는 받지 않는다. 비밀 이름·.git·링크 검사는 임시 폴더에서도 그대로다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { Store } from '../src/store.mjs';
import { newRuntime } from '../src/state.mjs';
import { workspaceOf } from '../src/git.mjs';
import { WorkUnits } from '../src/work-units.mjs';
import { LaneContract } from '../src/lane-contract.mjs';
import { checkRecordFiles, tempRoot, inside } from '../src/records.mjs';

const slash = (p) => String(p).split(path.sep).join('/');
const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', windowsHide: true, env: Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_'))) });
// 시험은 OS 임시 폴더 안에서 돈다. "밖"을 만들려면 판이 보는 임시 폴더를 그 안의 한 자리(<밑>/temp)로 좁힌다(tempDir 주입)
function base() {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-recroots-')));
  const mk = (n) => { const p = path.join(dir, n); fs.mkdirSync(p, { recursive: true }); return p; };
  const root = mk('repo'), temp = mk('temp'), out = mk('out');
  git(root, 'init', '-q', '-b', 'main'); git(root, 'config', 'user.email', 't@example.invalid'); git(root, 'config', 'user.name', 't');
  fs.writeFileSync(path.join(root, 'README.md'), '# t\n'); git(root, 'add', '.'); git(root, 'commit', '-q', '-m', 'init');
  const wt = path.join(dir, 'wt', 'w1');
  git(root, 'worktree', 'add', '-q', '-b', 'worktree-w1', wt);
  return { dir, root, temp, out, wt };
}
const put = (dir, name, body = '# 결과\n') => { const p = path.join(dir, name); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, body); return p; };
async function board() {
  const p = base();
  const store = new Store(path.join(p.dir, 'board.db'));
  const ws = await workspaceOf(p.root);
  store.insertWorkspace({ ...ws, createdAt: 1 });
  const sent = [];
  const b = { store, sessions: new Map(), log: () => {}, linkEvent: () => {}, tempDir: p.temp,
    queue: { enqueue: (sid, text) => { sent.push({ sid, text }); return { deliveryId: 'd' + sent.length }; } }, broadcastSession: () => {} };
  const units = new WorkUnits(b, { relIndex: () => ({ workParentOf: () => null }), rowOf: () => null });
  b.branch = { units };
  const add = (name) => { const s = { sessionId: crypto.randomUUID(), name, cwd: p.root, workspaceKey: ws.key, kind: 'claude', origin: 'board', rt: newRuntime({ kind: 'claude', hooked: true }), createdAt: Date.now() }; b.sessions.set(s.sessionId, s); return s; };
  const lead = add('lead'), w = add('w1');
  // claude -w 하위가 자다 깬 뒤: 띄운 폴더도 지금 폴더도 주 체크아웃, 제 워크트리는 rt.home에만
  w.rt.cwd = p.root; w.rt.home = { path: slash(p.wt), branch: 'worktree-w1', commonDir: slash(path.join(p.root, '.git')) };
  const unit = { id: 'u' + crypto.randomBytes(3).toString('hex'), from: lead.sessionId, to: w.sessionId, origin: 'child', spec: '감사', status: 'open', createdAt: Date.now() };
  store.insertUnit(unit);
  store.insertTry({ id: 't1', unitId: unit.id, sessionId: w.sessionId, header: true, deliveryId: null, startedAt: Date.now() });
  return { ...p, store, b, units, lead, w, unit, sent };
}
const link = (target, at) => fs.symlinkSync(target, at, process.platform === 'win32' ? 'junction' : 'dir');

test('done-record: 옛 버그 — rt.cwd가 주 체크아웃인 하위의 제 워크트리(rt.home) 파일을 받는다', async () => {
  const x = await board();
  const f = put(x.wt, 'report.md');
  const r = await x.units.doneVerb(x.w, { result: 'ok', text: '끝', records: [f] });
  assert.deepEqual(r.records.files.map((a) => a.name), ['report.md']);
  assert.ok(fs.existsSync(path.join(x.root, '.atrium', 'records', 'w1-' + x.unit.id, 'report.md')), '사본은 주 체크아웃에');
});

test('done-record: 지시서(--brief)도 제 워크트리는 받고, 임시 폴더는 받지 않는다', async () => {
  const x = await board();
  assert.equal(x.units.briefFiles(x.w, put(x.wt, 'brief.md')).files.length, 1);
  assert.throws(() => x.units.briefFiles(x.w, put(x.temp, 'brief.md')), /밖/);
});

test('done-record: 진행 메모 자리는 제 워크트리(주 체크아웃이 아님), 워크트리가 지워졌으면 지금 폴더', async () => {
  const x = await board();
  const at = x.units.progressOf(x.w, { id: 'u1' }, { make: false });
  assert.ok(inside(at.path, x.wt), at.path);
  x.w.rt.home = { ...x.w.rt.home, path: slash(path.join(x.dir, 'wt', 'gone')) };
  assert.ok(inside(x.units.progressOf(x.w, { id: 'u1' }, { make: false }).path, x.root));
});

test('done-record: 임시 폴더의 파일을 받고, 그 밖은 여전히 거절한다', async () => {
  const x = await board();
  await assert.rejects(x.units.doneVerb(x.w, { result: 'ok', text: '끝', records: [put(x.out, 'leak.md')] }), /밖/);
  assert.equal(x.store.getUnit(x.unit.id).status, 'open', '거절이면 일은 열린 채');
  const r = await x.units.doneVerb(x.w, { result: 'ok', text: '끝', records: [put(x.temp, 'scratch/report.md')] });
  assert.equal(r.records.files[0].name, 'report.md');
});

test('done-record: 임시 폴더에서도 비밀 이름·.git·.ssh·밖을 가리키는 링크는 거절한다', async () => {
  const x = await board();
  const no = (f, re) => assert.rejects(x.units.doneVerb(x.w, { result: 'ok', text: '끝', records: [f] }), re);
  await no(put(x.temp, 'api-token.txt'), /비밀/);
  await no(put(x.temp, '.env'), /비밀/);
  await no(put(x.temp, 'c/.git/config'), /\.git/);
  await no(put(x.temp, 'h/.ssh/config'), /\.ssh/);
  put(x.out, 'private.md'); link(x.out, path.join(x.temp, 'jump'));
  await no(path.join(x.temp, 'jump', 'private.md'), /밖/);
  assert.equal(x.sent.length, 0);
});

test('done-record: 임시 폴더는 진짜 경로로 본다(짧은 이름·링크로 온 TEMP)', () => {
  const p = base();
  const alias = path.join(p.dir, 'temp-alias'); link(p.temp, alias);
  const f = put(p.temp, 'a.md');
  assert.equal(checkRecordFiles([f], [p.root], { temp: tempRoot({ tempDir: alias }) }).length, 1);
  assert.ok(inside(fs.realpathSync.native(os.tmpdir()), fs.realpathSync.native(tempRoot({}))), '주입이 없으면 os.tmpdir()');
});

test('done-record: 레인 근거도 같은 자리(제 워크트리·임시 폴더)를 받는다', async () => {
  const x = await board();
  const { roots, temp } = new LaneContract(x.b, { now: Date.now }).places(x.w);
  assert.equal(checkRecordFiles([put(x.wt, 'e1.md'), put(x.temp, 'e2.md')], roots, { temp }).length, 2);
  assert.throws(() => checkRecordFiles([put(x.out, 'e3.md')], roots, { temp }), /임시 폴더 밖/);
});
