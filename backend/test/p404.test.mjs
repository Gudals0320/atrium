// P404: 콘솔 없는 창 실행기(설치 폴더의 runtime 연결 + launcher 앱). writeLauncher가 연결을 새 버전으로 옮긴 뒤 옛 버전을 지우고,
// 끊긴 연결을 남기지 않으며, listVersions·pruneVersions·자동 되돌리기가 runtime·launcher를 건드리지 않는다. 설치 폴더 경로에 빈칸·한글이 있어도 된다
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as U from '../src/update.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SWAP = path.join(HERE, '..', 'src', 'update-swap.mjs');
const LAUNCHER_SRC = path.join(HERE, '..', '..', 'app', 'scripts', 'launcher');
const tmp = (p) => fs.mkdtempSync(path.join(os.tmpdir(), `mtask-p404 ${p} 설치 `)); // 빈칸·한글
const rm = (d) => fs.rmSync(d, { recursive: true, force: true });
const write = (f, s) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, s); };
const linkOf = (inst) => path.join(inst, U.RUNTIME_LINK);
const target = (inst) => fs.readlinkSync(linkOf(inst)).replace(/^\\\\\?\\/, '');
const dist = (root) => path.join(root, 'app', 'node_modules', 'electron', 'dist');

function fakeRoot(inst, tag, { bad = false, electron = true } = {}) {
  const root = path.join(inst, tag);
  write(path.join(root, 'app', 'package.json'), JSON.stringify({ version: tag.slice(1) }));
  write(path.join(root, 'app', 'scripts', 'launch.mjs'), `// launcher ${tag}\n`);
  for (const f of U.LAUNCHER_FILES) write(path.join(root, 'app', 'scripts', U.LAUNCHER_APP, f), fs.readFileSync(path.join(LAUNCHER_SRC, f)));
  if (electron) write(path.join(dist(root), 'electron.exe'), `exe ${tag}`);
  write(path.join(root, 'backend', 'src', 'config.mjs'), 'export const loadConfig = ({ argv }) => ({ profile: argv.includes("--dev") ? "dev" : "real" });\n');
  write(path.join(root, 'backend', 'src', 'client.mjs'), `
export async function startBackend() { if (${bad}) throw new Error('백엔드가 시작되지 않았습니다'); return { started: true }; }
export const backendInfo = () => (${bad} ? null : { pid: 999999, port: 1, token: 't' });
export const health = async () => !${bad};
export const stopBackend = async () => ({});
export class ApiClient { async open() {} close() {} async call() { return { pid: 999999, port: 1, terminal: { connected: true } }; } }
`);
  return root;
}
function runSwap(inst, job) {
  const file = path.join(inst, U.JOB_FILE);
  fs.writeFileSync(file, JSON.stringify({ installDir: inst, waitPids: [], oldBackendPid: 1, relaunch: false, healthMs: 5000, nodePath: process.execPath, profileArgv: [], logFile: path.join(inst, 'swap.log'), ...job }));
  const r = spawnSync(process.execPath, [SWAP, file], { encoding: 'utf8', timeout: 60000 });
  assert.equal(r.status, 0, r.stderr);
  return U.readResult(inst);
}

test('writeLauncher: runtime 연결은 지금 버전의 Electron dist를 가리키고 launcher 앱을 복사한다(빈칸·한글 경로)', (t) => {
  const d = tmp('write'); t.after(() => rm(d));
  const inst = path.join(d, 'versions');
  const a = fakeRoot(inst, 'v1.0.0');
  const r = U.writeLauncher(inst, a);
  assert.deepEqual(r.gui, U.guiLauncherOf(inst));
  assert.equal(r.gui.exe, path.join(inst, 'runtime', 'electron.exe'));
  assert.ok(fs.lstatSync(linkOf(inst)).isSymbolicLink());
  assert.equal(path.resolve(target(inst)), path.resolve(dist(a)));
  assert.equal(fs.readFileSync(r.gui.exe, 'utf8'), 'exe v1.0.0');
  for (const f of U.LAUNCHER_FILES) assert.deepEqual(fs.readFileSync(path.join(r.gui.app, f)), fs.readFileSync(path.join(LAUNCHER_SRC, f)));
  assert.equal(JSON.parse(fs.readFileSync(path.join(r.gui.app, 'package.json'), 'utf8')).main, 'main.cjs');
  // 같은 버전으로 다시 불러도 그대로(연결을 다시 만들지 않는다)
  const ino = fs.lstatSync(linkOf(inst)).ino;
  U.writeLauncher(inst, a);
  assert.equal(fs.lstatSync(linkOf(inst)).ino, ino);
});

// 불변식: 업데이트(A → B) 뒤 옛 버전을 지워도 연결이 끊기지 않는다. 연결을 먼저 B로 옮기고 지운다
test('업데이트 A → B: 연결을 B로 옮긴 뒤 A를 지운다. prune·listVersions는 runtime·launcher를 건드리지 않는다', (t) => {
  const d = tmp('update'); t.after(() => rm(d));
  const inst = path.join(d, 'versions');
  const a = fakeRoot(inst, 'v1.0.0'), b = fakeRoot(inst, 'v1.0.1');
  U.writeLauncher(inst, a); U.writeCurrent(inst, { current: 'v1.0.0' });
  U.writeLauncher(inst, b); U.writeCurrent(inst, { current: 'v1.0.1' });
  assert.equal(path.resolve(target(inst)), path.resolve(dist(b)));
  assert.deepEqual(U.listVersions(inst), ['v1.0.0', 'v1.0.1']);
  const p = U.pruneVersions(inst);
  assert.deepEqual(p.removed, ['v1.0.0']); assert.deepEqual(p.failed, []);
  assert.ok(!fs.existsSync(a));
  assert.equal(fs.readFileSync(path.join(inst, 'runtime', 'electron.exe'), 'utf8'), 'exe v1.0.1');
  assert.ok(fs.existsSync(path.join(inst, U.LAUNCHER_APP, 'main.cjs')));
  // 옛 버전을 지울 때 연결 너머(지금 버전의 dist)를 지우지 않았다
  assert.ok(fs.existsSync(path.join(dist(b), 'electron.exe')));
  assert.deepEqual(U.listVersions(inst), ['v1.0.1']);
});

test('끊긴 연결을 남기지 않는다: 새 버전에 Electron이 없으면 연결을 지우고, 끊긴 연결은 다시 만든다. 연결이 아닌 runtime 폴더는 건드리지 않는다', (t) => {
  const d = tmp('dangling'); t.after(() => rm(d));
  const inst = path.join(d, 'versions');
  const a = fakeRoot(inst, 'v1.0.0'), b = fakeRoot(inst, 'v1.0.1', { electron: false });
  U.writeLauncher(inst, a);
  assert.equal(U.writeLauncher(inst, b).gui, null);
  assert.throws(() => fs.lstatSync(linkOf(inst)), { code: 'ENOENT' });
  // 끊긴 연결(가리키던 버전이 지워짐) → 다시 부르면 고친다
  U.writeLauncher(inst, a);
  const c = fakeRoot(inst, 'v1.0.2');
  rm(a);
  assert.ok(!fs.existsSync(path.join(inst, 'runtime', 'electron.exe')));
  const r = U.writeLauncher(inst, c);
  assert.equal(fs.readFileSync(r.gui.exe, 'utf8'), 'exe v1.0.2');
  // 사람이 둔 진짜 폴더면 그대로 두고 창 실행기는 없음
  const d2 = tmp('realdir'); t.after(() => rm(d2));
  const inst2 = path.join(d2, 'versions');
  const x = fakeRoot(inst2, 'v1.0.0');
  write(path.join(inst2, 'runtime', 'mine.txt'), 'keep');
  assert.equal(U.writeLauncher(inst2, x).gui, null);
  assert.equal(fs.readFileSync(path.join(inst2, 'runtime', 'mine.txt'), 'utf8'), 'keep');
});

test('바꾸기 프로세스: 성공하면 연결이 새 버전으로 옮겨지고 옛 버전이 지워진다', (t) => {
  const d = tmp('swapok'); t.after(() => rm(d));
  const inst = path.join(d, 'versions');
  const from = fakeRoot(inst, 'v0.1.0'), to = fakeRoot(inst, 'v0.2.0');
  U.writeLauncher(inst, from); U.writeCurrent(inst, { current: 'v0.1.0' });
  const res = runSwap(inst, { kind: 'update', fromRoot: from, toRoot: to, toInstalled: true, from: { tag: 'v0.1.0' }, to: { tag: 'v0.2.0' }, currentBefore: U.readCurrent(inst), currentAfter: { current: 'v0.2.0' } });
  assert.equal(res.ok, true, res.error);
  assert.deepEqual(res.pruned, ['v0.1.0']);
  assert.equal(fs.readFileSync(path.join(inst, 'runtime', 'electron.exe'), 'utf8'), 'exe v0.2.0');
});

test('바꾸기 프로세스: 자동 되돌리기는 연결을 옛 버전에 두고, 뜨지 못한 버전만 지운다(runtime·launcher는 그대로)', (t) => {
  const d = tmp('swapbad'); t.after(() => rm(d));
  const inst = path.join(d, 'versions');
  const from = fakeRoot(inst, 'v0.2.0'), to = fakeRoot(inst, 'v0.3.0', { bad: true });
  U.writeLauncher(inst, from); U.writeCurrent(inst, { current: 'v0.2.0' });
  const res = runSwap(inst, { kind: 'update', fromRoot: from, toRoot: to, toInstalled: true, from: { tag: 'v0.2.0' }, to: { tag: 'v0.3.0' }, currentBefore: U.readCurrent(inst), currentAfter: { current: 'v0.3.0' } });
  assert.equal(res.ok, false); assert.equal(res.rolledBack, true);
  assert.deepEqual(res.pruned, ['v0.3.0']);
  assert.equal(path.resolve(target(inst)), path.resolve(dist(from)));
  assert.equal(fs.readFileSync(path.join(inst, 'runtime', 'electron.exe'), 'utf8'), 'exe v0.2.0');
  assert.ok(fs.existsSync(path.join(inst, U.LAUNCHER_APP, 'main.cjs')));
  assert.deepEqual(U.listVersions(inst), ['v0.2.0']);
});
