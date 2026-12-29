// 시험 폴더 자리(app/test/e2e/lib/lab.mjs)의 단위 시험: 자리 정하기, 옛 자리를 쓰는 코드가 없는지, 판 막기, 주인 표식과 치우기.
// 치우기는 임시 폴더의 atrium-lab으로만 한다(진짜 C:\Workspace\atrium-lab은 건드리지 않는다)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LAB, OLD_TRUSTED, SAFE_MS, TRUST_ROOT, labPlace, makeLab, oldPlace, relOf } from './e2e/lib/lab.mjs';
import { devBoardEnv, isolationProblems } from './e2e/lib/dev-board.mjs';
import { assertTestBoard } from './e2e/p9-guard.mjs';
import { boardAgent } from './e2e/lib/board-agent.mjs';

const E2E = path.join(path.dirname(fileURLToPath(import.meta.url)), 'e2e');
const win = process.platform === 'win32';
const has = (p) => { try { fs.lstatSync(p); return true; } catch { return false; } };
const DEAD = 999999; // 없는 PID
function box(t) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'lab-')), dir = path.join(base, 'atrium-lab');
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  let at = Date.now(); const alive = new Set([process.pid]);
  const lab = (o = {}) => makeLab({ dir, root: 'W1', script: 'x.mjs', now: () => at, alive: (p) => alive.has(p), startOf: () => null, uptime: () => 1e9, waitMs: 0, say: () => {}, ...o });
  const put = (L, name) => { const d = L.labDir(name); fs.mkdirSync(path.join(d, 'sub'), { recursive: true }); fs.writeFileSync(path.join(d, 'sub', 'f.txt'), 'x'); return d; };
  const board = (name, pid, startedAt = at) => { const d = path.join(base, name); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'backend.json'), JSON.stringify({ pid, startedAt })); return d; };
  return { base, dir, lab, put, board, alive, later: (ms) => { at += ms; } };
}

test('자리: 기본, 환경 변수, 틀린 값', () => {
  assert.equal(labPlace(undefined), 'C:\\Workspace\\atrium-lab');
  const o = path.join(os.tmpdir(), 'atrium-lab-x'); assert.equal(labPlace(o), o);
  for (const bad of ['atrium-lab', os.tmpdir(), path.parse(os.tmpdir()).root]) assert.throws(() => labPlace(bad), /MT_E2E_LAB/);
  if (win) { assert.equal(relOf(LAB + '\\mtask-a\\b'), 'mtask-a\\b'); assert.equal(relOf(TRUST_ROOT + '\\mtask-a'), null); assert.equal(relOf(LAB), null); for (const n of OLD_TRUSTED) assert.equal(relOf(TRUST_ROOT + '\\' + n), n); }
});

test('시험 폴더 자리를 코드에 바로 적은 창 시험이 없다', () => {
  const files = [], walk = (d) => { for (const x of fs.readdirSync(d, { withFileTypes: true })) { if (x.isDirectory()) walk(path.join(d, x.name)); else if (/\.(mjs|cjs|js|ps1|sh)$/.test(x.name)) files.push(path.join(d, x.name)); } }; walk(E2E);
  assert.ok(files.length > 200);
  const old = new RegExp('workspace(\\\\+|/+)(mtask-|atrium-demo)(?!(' + OLD_TRUSTED.map((n) => n.slice(6)).join('|') + ')\\b)', 'i'), any = new RegExp('[\'"\\x60][a-z]:(\\\\+|/+)workspace(\\\\+|/+)(mtask-|atrium-demo|atrium-lab)', 'i'), bad = [];
  for (const f of files) { if (path.basename(f) === 'lab.mjs') continue; fs.readFileSync(f, 'utf8').split('\n').forEach((l, i) => { if (old.test(l) || (any.test(l) && !/^\s*\/\//.test(l))) bad.push(path.relative(E2E, f) + ':' + (i + 1)); }); }
  assert.deepEqual(bad, [], "labDir('mtask-…')(lib/lab.mjs)를 쓴다");
});

test('판 막기는 새 자리를 받고 옛 자리를 거절한다', { skip: !win }, async () => {
  const root = path.join(E2E, '.dev'), env = (convos) => devBoardEnv({ name: 'labt', port: 48199, root, convos });
  const now = env(LAB + '\\mtask-labt-projects'), old = env(TRUST_ROOT + '\\mtask-labt-projects');
  assert.deepEqual(isolationProblems(now, { window: true }), []); assert.equal(assertTestBoard(now, { root }), true);
  assert.deepEqual(isolationProblems(old, { window: true }).map((x) => x.key), ['ATRIUM_CLAUDE_PROJECTS']); assert.throws(() => assertTestBoard(old, { root }), /옛 자리/);
  assert.equal(oldPlace(TRUST_ROOT + '\\mtask-p229-a'), false); assert.equal(oldPlace(TRUST_ROOT + '\\atrium'), false); assert.equal(oldPlace(TRUST_ROOT + '\\atrium-demo\\x'), true);
  const ag = boardAgent({ env: now, call: async () => [], procEnv: {}, tokenOf: () => 't' });
  await assert.rejects(ag.lead('x', { cwd: TRUST_ROOT + '\\mtask-labt-a' }), (e) => e.code === 'old_place');
});

test('이름: mtask-로 시작하는 바로 아래 폴더만', (t) => {
  const L = box(t).lab();
  for (const bad of ['probe', '..\\atrium', 'mtask-a\\..\\..\\x', '', 'mtask-', '.lab', 'C:\\x', 'mtask-a.']) assert.throws(() => L.labDir(bad), /시험 폴더 이름/, bad);
});

test('자리를 묻기만 하면 atrium-lab이 남지 않는다', (t) => {
  const b = box(t), L = b.lab(); assert.equal(L.labDir('mtask-a\\demo'), b.dir + path.sep + 'mtask-a\\demo'); assert.ok(has(b.dir));
  L.atExit({ argv: ['stop'], env: {} }); assert.equal(has(b.dir), false);
});

test('주인이 죽었고 오래된 폴더는 다음 실행이 지운다. 최근 것은 둔다', (t) => {
  const b = box(t), d = b.put(b.lab({ pid: DEAD }), 'mtask-a');
  b.later(SAFE_MS - 1000); b.lab({ root: 'W2' }).sweep(); assert.ok(has(d), '아직 최근');
  b.later(2000); const L = b.lab({ root: 'W2' }); L.labDir('mtask-b'); assert.equal(has(d), false); assert.ok(has(b.dir), '새 주인이 있다');
  L.atExit({ argv: ['stop'], env: {} }); assert.equal(has(b.dir), false, '비면 atrium-lab도');
});

test('살아 있는 주인의 폴더는 오래돼도 지우지 않는다: 프로세스, 그 판', (t) => {
  const b = box(t); b.alive.add(501); b.alive.add(502);
  const d1 = b.put(b.lab({ pid: 501 }), 'mtask-a'), L2 = b.lab({ pid: DEAD }), d2 = b.put(L2, 'mtask-b'); L2.board({ ATRIUM_DATA_DIR: b.board('data', 502) });
  b.later(SAFE_MS * 3); b.lab({ root: 'W2' }).sweep(); assert.ok(has(d1) && has(d2));
  b.alive.clear(); b.lab({ root: 'W2' }).sweep(); assert.equal(has(d1) || has(d2), false);
});

test('다시 쓰인 PID는 죽은 주인이다', (t) => {
  const b = box(t); b.alive.add(501); const d = b.put(b.lab({ pid: 501, started: Date.now() }), 'mtask-a'); b.later(SAFE_MS + 1000);
  b.lab({ root: 'W2' }).sweep(); assert.ok(has(d), '언제 시작했는지 모르면 살아 있다고 본다');
  b.lab({ root: 'W2', startOf: () => Date.now() + 3600000 }).sweep(); assert.equal(has(d), false);
  const e = b.put(b.lab({ pid: 501, started: Date.now() }), 'mtask-b'); b.later(SAFE_MS + 1000); b.lab({ root: 'W2', uptime: () => 60 }).sweep(); assert.equal(has(e), false, '그 뒤에 PC를 다시 켰다');
});

test('표식이 없는 폴더와 표식보다 먼저 있던 폴더는 지우지 않는다', (t) => {
  const b = box(t), mine = path.join(b.dir, 'mtask-hand'), other = path.join(b.dir, 'mtask-x'); for (const d of [mine, other]) { fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'keep'), '1'); }
  const L = b.lab({ pid: DEAD }); L.labDir('mtask-x'); b.later(SAFE_MS * 2); L.atExit({ argv: ['stop'], env: {} }); b.later(SAFE_MS * 2); b.lab().sweep();
  assert.ok(has(path.join(mine, 'keep')) && has(path.join(other, 'keep')));
  fs.mkdirSync(path.join(b.dir, '.lab', 'owners'), { recursive: true }); fs.writeFileSync(path.join(b.dir, '.lab', 'owners', 'mtask-hand.json'), '{깨짐'); b.lab().sweep(); assert.ok(has(path.join(mine, 'keep')), '읽지 못하는 표식');
  fs.writeFileSync(path.join(b.dir, '.lab', 'owners', 'mtask-hand.json'), JSON.stringify({ name: 'mtask-x', runs: [] })); b.lab().sweep(); assert.ok(has(path.join(mine, 'keep')) && has(path.join(other, 'keep')), '다른 폴더를 가리키는 표식');
});

test('링크는 따라가지 않는다: 폴더 안의 정션, 폴더 자체가 정션, atrium-lab이 정션', (t) => {
  const b = box(t), out = path.join(b.base, 'out'); fs.mkdirSync(path.join(out, 'deep'), { recursive: true }); fs.writeFileSync(path.join(out, 'deep', 'keep'), '1');
  const L = b.lab(), d = b.put(L, 'mtask-a'); fs.symlinkSync(out, path.join(d, 'node_modules'), 'junction'); fs.symlinkSync(out, L.labDir('mtask-b'), 'junction');
  L.atExit({ argv: ['stop'], env: {} }); assert.equal(has(b.dir), false); assert.ok(has(path.join(out, 'deep', 'keep')));
  const real = path.join(b.base, 'real'); fs.mkdirSync(real); fs.symlinkSync(real, b.dir, 'junction'); const M = b.lab({ pid: DEAD }), e = b.put(M, 'mtask-c'); M.atExit({ argv: ['stop'], env: {} }); b.later(SAFE_MS * 2); b.lab().sweep(); assert.ok(has(e), 'atrium-lab이 링크면 아무것도 지우지 않는다');
});

test('누가 쓰는 폴더는 두고, 손을 놓으면 지운다', { skip: !win }, async (t) => {
  const b = box(t), L = b.lab(), d = b.put(L, 'mtask-a'), c = spawn(process.execPath, ['-e', 'console.log(1);setTimeout(()=>{},60000)'], { cwd: path.join(d, 'sub'), stdio: ['ignore', 'pipe', 'ignore'] });
  await new Promise((r) => c.stdout.once('data', r)); assert.equal(L.release()[0].why, 'busy'); assert.ok(has(path.join(d, 'sub', 'f.txt')), '하나도 지우지 않았다');
  const gone = new Promise((r) => c.once('exit', r)); c.kill(); await gone; const L2 = b.lab({ waitMs: 5000 }); L2.claim('mtask-a'); L2.release(); assert.equal(has(b.dir), false);
});

test('끝날 때: 판이 살아 있거나 다음 단계가 있으면 두고, 끝내는 단계와 단계 없는 시험은 지운다', (t) => {
  const b = box(t); b.alive.add(502); const data = b.board('data', 502), env = { ATRIUM_DATA_DIR: data };
  const L = b.lab(), d = b.put(L, 'mtask-a'); L.board(env); L.atExit({ argv: ['setup'], env: {} }); assert.ok(has(d));
  const S = b.lab({ started: 1e12 + 1 }); S.labDir('mtask-a'); S.board(env); S.atExit({ argv: ['stop'], env: {} }); assert.ok(has(d), '판이 아직 살아 있다');
  fs.rmSync(path.join(data, 'backend.json')); const P = b.lab({ started: 1e12 + 2 }); P.labDir('mtask-a'); P.atExit({ argv: ['pc'], env: {} }); assert.ok(has(d), '다음 단계가 쓴다');
  b.alive.delete(502); const Q = b.lab({ started: 1e12 + 3 }); Q.labDir('mtask-a'); Q.atExit({ argv: [], env: { P9_STAGE: 'clean' } }); assert.ok(has(b.dir), '같은 워크트리의 산 실행이 쓴다');
  b.alive.clear(); Q.claim('mtask-a'); Q.atExit({ argv: [], env: { P9_STAGE: 'clean' } }); assert.equal(has(b.dir), false);
  const N = b.lab(), n = b.put(N, 'mtask-a'); N.atExit({ argv: [], env: {} }); assert.ok(has(n), '판을 띄운 적이 없으면 준비만 한 것'); N.claim('mtask-a'); N.up(); N.atExit({ argv: [], env: {} }); assert.equal(has(b.dir), false);
});

test('다른 워크트리의 산 주인이나 최근 주인이 있으면 내 stop도 두고 간다', (t) => {
  const b = box(t); b.alive.add(501); const A = b.lab({ pid: 501, root: 'W2' }), d = b.put(A, 'mtask-a'), L = b.lab(); L.labDir('mtask-a');
  assert.equal(L.release()[0].gone, false); b.alive.delete(501); L.claim('mtask-a'); assert.equal(L.release()[0].gone, false); assert.ok(has(d));
  b.later(SAFE_MS + 1000); L.claim('mtask-a'); assert.equal(L.release()[0].gone, true); assert.equal(has(b.dir), false);
});

test('쥔 채 죽은 잠금은 걷고, 여럿이 함께 적어도 표식이 깨지지 않는다', async (t) => {
  const b = box(t), meta = path.join(b.dir, '.lab'); fs.mkdirSync(meta, { recursive: true }); fs.writeFileSync(path.join(meta, 'lock'), String(DEAD));
  const code = 'import { makeLab } from ' + JSON.stringify(pathToFileURL(path.join(E2E, 'lib', 'lab.mjs')).href) + '; import fs from "node:fs"; const L = makeLab({ dir: process.argv[1] }); for (let i = 0; i < 6; i++) fs.mkdirSync(L.labDir("mtask-s" + i), { recursive: true }); L.atExit({ argv: ["stop"], env: {} });';
  const run = () => new Promise((r) => { const c = spawn(process.execPath, ['--input-type=module', '-e', code, b.dir], { stdio: ['ignore', 'ignore', 'pipe'] }); let err = ''; c.stderr.on('data', (x) => { err += x; }); c.on('exit', (x) => r({ x, err })); });
  const r = await Promise.all([run(), run(), run(), run()]); assert.deepEqual(r.map((x) => x.x), [0, 0, 0, 0], r.map((x) => x.err).join('\n'));
  assert.equal(has(path.join(meta, 'lock')), false); for (const n of has(b.dir) ? fs.readdirSync(b.dir) : []) assert.match(n, /^(\.lab|mtask-s\d)$/);
});

test('명령줄: new, list, rm', (t) => {
  const b = box(t), run = (...a) => spawnSync(process.execPath, [path.join(E2E, 'lib', 'lab.mjs'), ...a], { encoding: 'utf8', env: { ...process.env, MT_E2E_LAB: b.dir, ATRIUM_DATA_DIR: '' } });
  assert.equal(run('new', 'mtask-h').stdout.trim(), b.dir + path.sep + 'mtask-h'); assert.match(run('list').stdout, /mtask-h {2}주인: 없음/); assert.equal(run('rm', 'mtask-h').status, 0); assert.equal(has(b.dir), false); assert.equal(run('rm').status, 2);
});
