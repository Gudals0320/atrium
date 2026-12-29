// 시험 폴더 자리(app/test/e2e/lib/lab.mjs)의 단위 시험: 자리 정하기, 옛 자리를 쓰는 코드가 없는지, 판 막기, 주인 표식과 치우기.
// 치우기는 임시 폴더의 atrium-lab으로만 한다(진짜 C:\Workspace\atrium-lab은 건드리지 않는다)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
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
  let at = Date.now(); const started = at - 1000, alive = new Set([process.pid]);
  const lab = (o = {}) => makeLab({ dir, root: 'W1', started, script: 'x.mjs', now: () => at, alive: (p) => alive.has(p), startOf: () => null, waitMs: 0, say: () => {}, ...o });
  const put = (L, name) => { const d = L.labDir(name); fs.mkdirSync(path.join(d, 'sub'), { recursive: true }); fs.writeFileSync(path.join(d, 'sub', 'f.txt'), 'x'); return d; };
  const board = (name, pid, startedAt = at) => { const d = path.join(base, name); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'backend.json'), JSON.stringify({ pid, startedAt })); return d; };
  return { base, dir, lab, put, board, alive, later: (ms) => { at += ms; } };
}

test('자리: 기본, 환경 변수, 틀린 값', () => {
  assert.equal(labPlace(undefined), 'C:\\Workspace\\atrium-lab');
  const o = path.join(os.tmpdir(), 'atrium-lab-x'); assert.equal(labPlace(o), o);
  for (const bad of ['atrium-lab', os.tmpdir(), path.parse(os.tmpdir()).root, path.join(os.tmpdir(), 'atrium-laboratory'), ...(win ? ['\\atrium-lab', 'C:\\x\\atrium-lab.'] : [])]) assert.throws(() => labPlace(bad), /MT_E2E_LAB/);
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

test('주인이 죽은 것을 보고 12시간이 지난 폴더는 다음 실행이 지운다. 최근 것은 둔다', (t) => {
  const b = box(t), d = b.put(b.lab({ pid: DEAD }), 'mtask-a');
  b.later(SAFE_MS * 5); b.lab({ root: 'W2' }).sweep(); assert.ok(has(d), '죽은 것을 처음 보았다');
  b.later(SAFE_MS - 1000); b.lab({ root: 'W2' }).sweep(); assert.ok(has(d), '아직 최근');
  b.later(2000); const L = b.lab({ root: 'W2' }); L.labDir('mtask-b'); assert.equal(has(d), false); assert.ok(has(b.dir), '새 주인이 있다');
  L.atExit({ argv: ['stop'], env: {} }); assert.equal(has(b.dir), false, '비면 atrium-lab도');
});

test('살아 있는 주인의 폴더는 오래돼도 지우지 않는다: 프로세스, 그 판', (t) => {
  const b = box(t); b.alive.add(501); b.alive.add(502);
  const d1 = b.put(b.lab({ pid: 501 }), 'mtask-a'), L2 = b.lab({ pid: DEAD }), d2 = b.put(L2, 'mtask-b'); L2.board({ ATRIUM_DATA_DIR: b.board('data', 502) });
  L2.board({ ATRIUM_DATA_DIR: path.join(b.base, 'second') }); // 판을 둘 쓰는 시험
  const twice = () => { b.lab({ root: 'W2' }).sweep(); b.later(SAFE_MS * 3); b.lab({ root: 'W2' }).sweep(); };
  twice(); assert.ok(has(d1) && has(d2));
  b.alive.clear(); b.lab({ root: 'W2' }).sweep(); b.alive.add(501); b.alive.add(502); b.later(SAFE_MS * 3); b.lab({ root: 'W2' }).sweep(); assert.ok(has(d1) && has(d2), '판이 다시 켜지는 틈');
  b.alive.clear(); twice(); assert.equal(has(d1) || has(d2), false);
});

test('다시 쓰인 PID는 죽은 주인이다', (t) => {
  const b = box(t); b.alive.add(501); const d = b.put(b.lab({ pid: 501, started: Date.now() }), 'mtask-a'); const go = (startOf) => { for (let i = 0; i < 2; i++) { b.later(SAFE_MS + 1000); b.lab({ root: 'W2', startOf }).sweep(); } };
  go(() => null); assert.ok(has(d), '언제 시작했는지 모르면 살아 있다고 본다'); go(() => Date.now() + 3600000); assert.equal(has(d), false);
});

test('표식이 없는 폴더와 표식보다 먼저 있던 폴더는 지우지 않는다', (t) => {
  const b = box(t), mine = path.join(b.dir, 'mtask-hand'), other = path.join(b.dir, 'mtask-x'); for (const d of [mine, other]) { fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'keep'), '1'); }
  const L = b.lab({ pid: DEAD }); L.labDir('mtask-x'); b.later(SAFE_MS * 2); L.atExit({ argv: ['stop'], env: {} }); b.later(SAFE_MS * 2); b.lab().sweep();
  assert.ok(has(path.join(mine, 'keep')) && has(path.join(other, 'keep')));
  // 틀린 표식은 아무것도 지우지 않고, 뒤의 이름을 치우는 것도 막지 않는다
  const D = b.lab({ pid: DEAD, root: 'W3' }), z = b.put(D, 'mtask-z'), raw = (name, data) => { const db = new DatabaseSync(path.join(b.dir, '.lab', 'lab.db')); db.prepare('INSERT OR REPLACE INTO owners VALUES (?, ?)').run(name, data); db.close(); };
  raw('mtask-hand', '{깨짐'); raw('mtask-b1', JSON.stringify({ name: 'mtask-x', runs: [] })); raw('mtask-b2', JSON.stringify({ name: 'mtask-b2', runs: [null] })); raw('probe', JSON.stringify({ name: 'probe', runs: [] }));
  for (let i = 0; i < 2; i++) { b.later(SAFE_MS * 2); b.lab().sweep(); } assert.ok(has(path.join(mine, 'keep')) && has(path.join(other, 'keep'))); assert.equal(has(z), false);
});

test('링크는 따라가지 않는다: 폴더 안의 정션, 폴더 자체가 정션, atrium-lab이 정션', (t) => {
  const b = box(t), out = path.join(b.base, 'out'); fs.mkdirSync(path.join(out, 'deep'), { recursive: true }); fs.writeFileSync(path.join(out, 'deep', 'keep'), '1');
  const L = b.lab(), d = b.put(L, 'mtask-a'); fs.symlinkSync(out, path.join(d, 'node_modules'), 'junction'); fs.symlinkSync(out, L.labDir('mtask-b'), 'junction');
  L.atExit({ argv: ['stop'], env: {} }); assert.equal(has(b.dir), false); assert.ok(has(path.join(out, 'deep', 'keep')));
  const real = path.join(b.base, 'real'); fs.mkdirSync(real); fs.symlinkSync(real, b.dir, 'junction'); const M = b.lab({ pid: DEAD }), e = b.put(M, 'mtask-c'); M.atExit({ argv: ['stop'], env: {} }); for (let i = 0; i < 2; i++) { b.later(SAFE_MS * 2); b.lab().sweep(); } assert.ok(has(e), 'atrium-lab이 링크면 아무것도 지우지 않는다');
});

test('누가 쓰는 폴더는 두고, 손을 놓으면 지운다', { skip: !win }, async (t) => {
  const b = box(t), L = b.lab(), d = b.put(L, 'mtask-a'), c = spawn(process.execPath, ['-e', 'console.log(1);setTimeout(()=>{},60000)'], { cwd: path.join(d, 'sub'), stdio: ['ignore', 'pipe', 'ignore'] });
  await new Promise((r) => c.stdout.once('data', r)); assert.equal(L.release()[0].why, '누가 쓰고 있다'); assert.ok(has(path.join(d, 'sub', 'f.txt')), '하나도 지우지 않았다');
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
  assert.equal(L.release()[0].gone, false); b.alive.delete(501); b.later(SAFE_MS * 3); L.claim('mtask-a'); assert.equal(L.release()[0].gone, false, '죽은 것을 처음 보았다'); assert.ok(has(d));
  b.later(SAFE_MS + 1000); L.claim('mtask-a'); assert.equal(L.release()[0].gone, true); assert.equal(has(b.dir), false);
});

test('표식을 쥔 채 죽은 실행은 남을 막지 않고, 여럿이 함께 적어도 표식이 깨지지 않는다', async (t) => {
  const b = box(t), meta = path.join(b.dir, '.lab'); fs.mkdirSync(meta, { recursive: true });
  const h = spawn(process.execPath, ['--input-type=module', '-e', 'import { DatabaseSync } from "node:sqlite"; const d = new DatabaseSync(process.argv[1]); d.exec("BEGIN EXCLUSIVE; CREATE TABLE x (a)"); console.log(1); setInterval(() => {}, 1000);', path.join(meta, 'lab.db')], { stdio: ['ignore', 'pipe', 'ignore'] }); await new Promise((r) => h.stdout.once('data', r)); setTimeout(() => h.kill(), 300);
  const code = 'import { makeLab } from ' + JSON.stringify(pathToFileURL(path.join(E2E, 'lib', 'lab.mjs')).href) + '; import fs from "node:fs"; const L = makeLab({ dir: process.argv[1] }); for (let i = 0; i < 6; i++) fs.mkdirSync(L.labDir("mtask-s" + i), { recursive: true }); L.atExit({ argv: ["stop"], env: {} });';
  const run = () => new Promise((r) => { const c = spawn(process.execPath, ['--input-type=module', '-e', code, b.dir], { stdio: ['ignore', 'ignore', 'pipe'] }); let err = ''; c.stderr.on('data', (x) => { err += x; }); c.on('exit', (x) => r({ x, err })); });
  const r = await Promise.all([run(), run(), run(), run()]); assert.deepEqual(r.map((x) => x.x), [0, 0, 0, 0], r.map((x) => x.err).join('\n'));
  for (const n of has(b.dir) ? fs.readdirSync(b.dir) : []) assert.match(n, /^(\.lab|mtask-s\d)$/);
});

test('앞 단계의 폴더는 오래돼도 같은 스크립트가 스스로 치우지 않는다', (t) => {
  const b = box(t), d = b.put(b.lab({ pid: DEAD }), 'mtask-a'); b.lab({ root: 'W2' }).sweep(); b.later(SAFE_MS * 2);
  const L = b.lab(); L.labDir('mtask-b'); assert.ok(has(d)); L.labDir('mtask-a'); L.atExit({ argv: ['phone'], env: {} }); assert.ok(has(d));
});

test('폴더 안의 실행 파일이 돌면 두고, 멈추면 지운다', { skip: !win }, async (t) => {
  const b = box(t), L = b.lab(), d = b.put(L, 'mtask-a'), exe = path.join(d, 'sub', 'ping.exe'); fs.copyFileSync(path.join(process.env.SystemRoot, 'System32', 'PING.EXE'), exe);
  const c = spawn(exe, ['-n', '60', '127.0.0.1'], { cwd: os.tmpdir(), stdio: 'ignore' }); await new Promise((r, j) => { c.once('spawn', r); c.once('error', j); }); assert.equal(c.exitCode, null);
  L.release(); assert.ok(has(exe) && has(path.join(d, 'sub', 'f.txt'))); const gone = new Promise((r) => c.once('exit', r)); c.kill(); await gone; const M = b.lab({ waitMs: 5000 }); M.claim('mtask-a'); M.release(); assert.equal(has(b.dir), false);
});

test('실제 판은 주인으로 적지 않는다', { skip: !win }, (t) => {
  const L = box(t).lab(); L.board({ ATRIUM_DATA_DIR: path.join(process.env.LOCALAPPDATA, 'atrium') }); assert.deepEqual(L.me.boards, []);
});

test('표식 파일이 망가져도 시험은 자리를 받고, 아무것도 지우지 않는다', (t) => {
  const b = box(t), meta = path.join(b.dir, '.lab'); fs.mkdirSync(meta, { recursive: true }); fs.writeFileSync(path.join(meta, 'lab.db'), 'x'.repeat(4096)); const said = [], L = b.lab({ lockMs: 100, say: (s) => said.push(s) });
  const d = b.put(L, 'mtask-a'); b.put(L, 'mtask-b'); L.atExit({ argv: ['stop'], env: {} }); assert.ok(has(d)); assert.equal(said.filter((s) => /주인을 적지 못했다/.test(s)).length, 1);
});

test('판이 다시 켜졌던 자취가 있으면 그때부터 12시간을 센다', (t) => {
  const b = box(t), L = b.lab({ pid: DEAD }), d = b.put(L, 'mtask-a'), bd = path.join(b.base, 'bd'), log = path.join(bd, 'logs', 'backend.log'); L.board({ ATRIUM_DATA_DIR: bd });
  const sweep = () => b.lab({ root: 'W2' }).sweep(); sweep(); b.later(SAFE_MS + 1000);
  fs.mkdirSync(path.dirname(log), { recursive: true }); fs.writeFileSync(log, 'x'); const on = new Date(Date.now() + SAFE_MS / 2); fs.utimesSync(log, on, on);
  sweep(); assert.ok(has(d)); b.later(SAFE_MS); sweep(); assert.equal(has(d), false);
});

test('이름을 나눠 쓰는 다른 스크립트도 자기 워크트리의 앞 폴더를 처음에 지우지 않는다', (t) => {
  const b = box(t), d = b.put(b.lab({ pid: DEAD, script: 'h1.mjs' }), 'mtask-a'), e = b.put(b.lab({ pid: DEAD, script: 'h1.mjs' }), 'mtask-old'); b.lab({ root: 'W2' }).sweep(); b.later(SAFE_MS * 2);
  const L = b.lab({ script: 'h2.mjs' }); L.labDir('mtask-b'); assert.ok(has(d)); L.labDir('mtask-a'); L.atExit({ argv: ['run'], env: {} }); assert.ok(has(d)); assert.equal(has(e), false, '쓰지 않은 것은 끝날 때 지운다');
});

test('표식 파일을 걷는 틈에 적힌 주인을 잃지 않는다', (t) => {
  const b = box(t), A = b.lab({ pid: 501, root: 'W2' }), d = b.put(A, 'mtask-a'); b.alive.add(501); b.board('bd', 502); b.alive.add(502);
  const move = () => fs.renameSync(path.join(b.dir, '.lab', 'lab.db'), path.join(b.dir, '.lab', 'old-x.db'));
  move(); A.board({ ATRIUM_DATA_DIR: path.join(b.base, 'bd') }); b.alive.delete(501);
  move(); b.alive.add(503); const C = b.lab({ pid: 503 }); C.labDir('mtask-a'); assert.equal(C.release()[0].why, '다른 주인이 살아 있다'); assert.ok(has(d));
  assert.deepEqual(fs.readdirSync(path.join(b.dir, '.lab')).filter((n) => n.startsWith('old-')), []);
  b.alive.clear(); b.alive.add(process.pid); const S = () => b.lab({ root: 'W3' }).sweep(); S(); b.later(SAFE_MS * 2); S(); assert.equal(has(b.dir), false);
});

test('적지 못한 주인은 다음에 함께 적고, 표식이 잠겨 있으면 이름마다 기다리지 않는다', (t) => {
  const b = box(t), names = ['mtask-a', 'mtask-b', 'mtask-c', 'mtask-d'], O = b.lab({ pid: DEAD, root: 'W2' }); for (const n of names) b.put(O, n); b.lab({ root: 'W3' }).sweep(); b.later(SAFE_MS * 2);
  const h = new DatabaseSync(path.join(b.dir, '.lab', 'lab.db')); h.exec('BEGIN EXCLUSIVE');
  const L = b.lab({ lockMs: 100 }), t0 = Date.now(); for (const n of names) L.labDir(n); assert.throws(() => L.release(names), /표식을 열지 못했다/); assert.ok(Date.now() - t0 < 5000); h.exec('ROLLBACK'); h.close();
  L.board({ ATRIUM_DATA_DIR: path.join(b.base, 'bd') }); b.lab({ root: 'W3' }).sweep(); for (const n of names) assert.ok(has(path.join(b.dir, n)));
});

test('명령줄: new, list, rm', (t) => {
  const b = box(t), run = (...a) => spawnSync(process.execPath, [path.join(E2E, 'lib', 'lab.mjs'), ...a], { encoding: 'utf8', env: { ...process.env, MT_E2E_LAB: b.dir, ATRIUM_DATA_DIR: '' } });
  assert.equal(run('new', 'mtask-h').stdout.trim(), b.dir + path.sep + 'mtask-h'); assert.match(run('list').stdout, /mtask-h {2}주인: 없음/); assert.equal(run('rm', 'mtask-h').status, 0); assert.equal(has(b.dir), false); assert.equal(run('rm').status, 2);
});
