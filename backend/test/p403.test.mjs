// P403 단위 시험(백엔드): 옛 버전 폴더가 반쯤 지워진 채 남지 않게 한다.
// - 원인 재현: 옛 버전 폴더 안을 작업 폴더로 쥔 프로세스(업데이트 뒤에도 도는 터미널 서버 꼴)가 있으면 pruneVersions가 반만 지운다(Windows)
// - hc CLI와 코어는 판의 hc 폴더(<데이터 폴더>\hc)를 작업 폴더로 뜬다(설치 버전 폴더 밖)
// - 판이 뜰 때 반쯤 남은 옛 버전 폴더를 다시 지운다(지금 버전·current.json·바꾸기 중의 옛 버전·준비 폴더는 남긴다)
// - 반쯤 남은 폴더는 온전한 버전이 아니다(되돌릴 곳으로 쓰지 않는다)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import * as U from '../src/update.mjs';
import { Updater } from '../src/updater.mjs';
import { startCore, upgradeCore, coreCwd, hcConfigHome } from '../src/hc/core.mjs';
import { hcRoot } from '../src/hc/pin.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'p403-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// 온전한 버전 폴더(창과 백엔드를 띄울 파일)
function makeVersion(dir, tag) {
  const root = path.join(dir, tag);
  for (const f of U.INTACT_FILES) { fs.mkdirSync(path.join(root, ...f.slice(0, -1)), { recursive: true }); fs.writeFileSync(path.join(root, ...f), '{}'); }
  fs.mkdirSync(path.join(root, 'app', 'assets'), { recursive: true }); fs.writeFileSync(path.join(root, 'app', 'assets', 'icon.ico'), 'x');
  return root;
}
// cwd를 쥐고 도는 프로세스(업데이트 뒤에도 도는 터미널 서버 꼴)
function holdCwd(cwd) {
  const p = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { cwd, stdio: 'ignore', windowsHide: true });
  return p;
}
const kill = async (p) => { try { p.kill(); } catch {} for (let i = 0; i < 50 && p.exitCode === null && p.signalCode === null; i++) await sleep(50); await sleep(200); };

test('원인 재현: 옛 버전의 app 폴더를 작업 폴더로 쥔 프로세스가 있으면 반만 지워지고(app 비고 backend 남음), 놓이면 다음에 다 지운다', { skip: process.platform !== 'win32' && 'Windows에서만(작업 폴더는 지우지 못한다)' }, async () => {
  const d = tmp();
  makeVersion(d, 'v9.9.1'); makeVersion(d, 'v9.9.2');
  U.writeCurrent(d, { current: 'v9.9.2', switchedAt: 1 });
  const p = holdCwd(path.join(d, 'v9.9.1', 'app'));
  try {
    await sleep(300);
    const r = U.pruneVersions(d);
    assert.deepEqual(r.removed, []);
    assert.equal(r.failed.length, 1); assert.equal(r.failed[0].name, 'v9.9.1');
    // 반만 지워지는 정도는 Windows 환경(삭제 순서·검사 도구)마다 달라 병합 환경에서는 하나도 안 지워지기도 한다: 반만 지워졌다면 온전하지 않다고 봐야 한다
    assert.equal(r.failed[0].partial, !U.isIntactVersion(path.join(d, 'v9.9.1')));
    if (r.failed[0].partial) {
      assert.equal(fs.existsSync(path.join(d, 'v9.9.1', 'app', 'assets')), false); // 사용자 설치 폴더의 v0.2.4-dev.36 꼴
      assert.equal(fs.existsSync(path.join(d, 'v9.9.1', 'backend', 'package.json')), true);
    }
  } finally { await kill(p); }
  const r2 = U.pruneOnStart(d, { running: 'v9.9.2' });
  assert.deepEqual(r2.removed, ['v9.9.1']);
  assert.deepEqual(fs.readdirSync(d).sort(), ['current.json', 'v9.9.2']);
});

test('온전한 버전: INTACT_FILES가 다 있어야 한다', () => {
  const d = tmp();
  const root = makeVersion(d, 'v1.0.0');
  assert.equal(U.isIntactVersion(root), true);
  for (const f of U.INTACT_FILES) {
    const r = makeVersion(d, 'v1.0.1');
    fs.rmSync(path.join(r, ...f));
    assert.equal(U.isIntactVersion(r), false, f.join('/'));
    fs.rmSync(r, { recursive: true, force: true });
  }
  assert.equal(U.isIntactVersion(path.join(d, 'v9.9.9')), false);
});

test('판이 뜰 때 지우기: 지금 버전보다 낮은 옛 버전만 지우고 지금 버전 이상·current.json·준비 폴더는 남기며, 바꾸기 작업 파일이 새것이면 하지 않는다', () => {
  const d = tmp();
  for (const t of ['v0.1.0', 'v0.2.0', 'v0.3.0', 'v0.4.0', 'v0.3.1-dev.2']) makeVersion(d, t);
  makeVersion(d, 'v0.0.9'); // current.json이 가리키는 버전(지금 버전보다 낮아도 남긴다)
  fs.mkdirSync(path.join(d, 'v0.2.0', 'backend'), { recursive: true }); fs.rmSync(path.join(d, 'v0.2.0', 'app'), { recursive: true }); // 반쯤 남은 폴더
  fs.mkdirSync(path.join(d, `v0.5.0${U.STAGING_SUFFIX}`));
  fs.mkdirSync(path.join(d, 'not-a-version'));
  U.writeCurrent(d, { current: 'v0.0.9', switchedAt: 1 });
  // 바꾸기가 도는 중(작업 파일이 방금 쓰임): 옛 버전(되돌릴 곳)을 지우지 않는다
  fs.writeFileSync(path.join(d, U.JOB_FILE), '{}');
  assert.deepEqual(U.pruneOnStart(d, { running: 'v0.3.0' }), { skipped: 'swap_job' });
  assert.equal(fs.existsSync(path.join(d, 'v0.1.0')), true);
  // 오래된 작업 파일(바꾸기가 죽고 남음)은 막지 않는다
  const r = U.pruneOnStart(d, { running: 'v0.3.0', now: Date.now() + U.STARTUP_PRUNE_JOB_MS + 1000 });
  assert.deepEqual(r.removed.sort(), ['v0.1.0', 'v0.2.0']);
  assert.deepEqual(fs.readdirSync(d).filter((n) => n.startsWith('v')).sort(), ['v0.0.9', 'v0.3.0', 'v0.3.1-dev.2', 'v0.4.0', `v0.5.0${U.STAGING_SUFFIX}`]); // 막 준비한 새 버전(v0.3.1-dev.2, v0.4.0)은 남는다
  assert.equal(fs.existsSync(path.join(d, 'not-a-version')), true);
});

function fakeBoard(d, profile = 'real') {
  const meta = new Map();
  return { cfg: { profile, logDir: path.join(d, 'logs') }, features: null, store: { getMeta: (k) => meta.get(k) || null, setMeta: (k, v) => meta.set(k, v), addEvent() {} }, api: { broadcast() {} } };
}
test('업데이터 pruneLeftovers: 설치 판이면 반쯤 남은 옛 버전을 지우고, 저장소에서 돈 판·개발용 판의 실제 설치 폴더는 건드리지 않는다', () => {
  const d = tmp(), inst = path.join(d, 'versions');
  makeVersion(inst, 'v0.1.0'); makeVersion(inst, 'v0.2.0');
  fs.rmSync(path.join(inst, 'v0.1.0', 'app'), { recursive: true });
  U.writeCurrent(inst, { current: 'v0.2.0', switchedAt: 1 });
  // 저장소에서 돈 판(설치 폴더 밖): 하지 않는다
  const repo = new Updater(fakeBoard(d), { env: { ATRIUM_INSTALL_DIR: inst }, codeRoot: path.join(d, 'repo'), timers: false });
  assert.equal(repo.pruneLeftovers(), null);
  assert.equal(fs.existsSync(path.join(inst, 'v0.1.0')), true);
  // 개발용 판이 실제(기본) 설치 폴더를 보면 하지 않는다(실제 설치 폴더는 읽지도 않게 만든 뒤 dir만 바꾼다)
  const dev = new Updater(fakeBoard(d, 'dev'), { env: { ATRIUM_INSTALL_DIR: inst }, codeRoot: path.join(inst, 'v0.2.0'), timers: false });
  dev.dir = U.defaultInstallDir();
  assert.equal(dev.running.installed, true);
  assert.equal(dev.pruneLeftovers(), null);
  // 설치 판: 지운다
  const up = new Updater(fakeBoard(d), { env: { ATRIUM_INSTALL_DIR: inst }, codeRoot: path.join(inst, 'v0.2.0'), timers: false });
  assert.deepEqual(up.pruneLeftovers().removed, ['v0.1.0']);
  assert.match(fs.readFileSync(path.join(d, 'logs', 'update.log'), 'utf8'), /prune on start .*v0\.1\.0/);
  // 판이 뜬 뒤 정해진 때에 돈다(timers)
  makeVersion(inst, 'v0.0.9');
  const t = new Updater(fakeBoard(d), { env: { ATRIUM_INSTALL_DIR: inst, ATRIUM_UPDATE_PRUNE_START_MS: '30', ATRIUM_UPDATE_FIRST_CHECK_MS: '600000' }, codeRoot: path.join(inst, 'v0.2.0'), fetchJson: async () => null });
  return sleep(300).then(() => { t.stop(); assert.equal(fs.existsSync(path.join(inst, 'v0.0.9')), false); });
});

test('hc CLI·코어의 작업 폴더는 판의 hc 폴더다(설치 버전 폴더 밖): server start와 update 모두', async () => {
  const d = tmp(), data = path.join(d, 'data');
  const configHome = hcConfigHome(data);
  assert.equal(coreCwd({ configHome }), hcRoot(data));
  assert.equal(coreCwd({ dataDir: data }), hcRoot(data));
  assert.equal(coreCwd({}), undefined);
  // 가짜 hc: node가 먼저 불러오는 파일이 작업 폴더를 JSON으로 찍고 끝난다
  const fake = path.join(d, 'fake-hc.mjs');
  fs.writeFileSync(fake, 'process.stdout.write(JSON.stringify({ pid: process.pid, cwd: process.cwd(), argv: process.argv.slice(1) }) + "\\n"); process.exit(0);\n');
  const base = { PATH: process.env.PATH || '', SystemRoot: process.env.SystemRoot || '', NODE_OPTIONS: `--import=${pathToFileURL(fake).href}` };
  const ver = path.join(d, 'versions', 'v9.9.1', 'app'); fs.mkdirSync(ver, { recursive: true });
  const was = process.cwd();
  process.chdir(ver); // 설치 판의 백엔드는 창이 뜬 버전 폴더(<태그>\app)를 작업 폴더로 물려받는다
  try {
    const st = await startCore({ exe: process.execPath, session: 'p403-test', configHome, base });
    assert.equal(path.resolve(st.cwd).toLowerCase(), hcRoot(data).toLowerCase());
    const up = await upgradeCore({ exe: process.execPath, from: 'x', session: 'p403-test', configHome, base });
    assert.equal(path.resolve(up.cwd).toLowerCase(), hcRoot(data).toLowerCase());
  } finally { process.chdir(was); }
});

test('바꾸기의 되돌리기는 온전하지 않은 옛 버전 폴더로 띄우지 않는다(소스)', () => {
  const src = fs.readFileSync(new URL('../src/update-swap.mjs', import.meta.url), 'utf8');
  const i = src.indexOf('isIntactVersion(job.fromRoot)'), j = src.indexOf('startAt(job.fromRoot');
  assert.ok(i > 0 && j > i, '되돌리기 전에 isIntactVersion으로 본다');
});
