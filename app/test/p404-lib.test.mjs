// P404: 창의 다시 띄우기 명령은 설치 폴더의 창 실행기("<설치>\\runtime\\electron.exe" "<설치>\\launcher", 콘솔 없음)이고,
// 연결이 끊겼거나 실행기가 없으면 Atrium.cmd다. launcher가 띄울 창 고르기(pick.cjs)와 main의 자기 고치기도 본다
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { windowAppDetails, guiRelaunchCommand, RUNTIME_LINK, LAUNCHER_APP } from '../src/main/app-id.mjs';
import * as U from '../../backend/src/update.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP = path.join(HERE, '..');
const require = createRequire(import.meta.url);
const { pick, errorText, textOf, langOfLocale, TAG_RE } = require('../scripts/launcher/pick.cjs');
const EXE = 'C:\\x\\electron.exe';
const details = (appRoot) => windowAppDetails({ appId: 'atrium', appName: 'Atrium', profile: 'real', iconPath: path.join(appRoot, 'assets', 'icon.ico'), appRoot, execPath: EXE });

test('이름·규칙이 update.mjs와 같고 launcher 파일이 다 있다', () => {
  assert.equal(RUNTIME_LINK, U.RUNTIME_LINK); assert.equal(LAUNCHER_APP, U.LAUNCHER_APP);
  for (const f of U.LAUNCHER_FILES) assert.ok(fs.existsSync(path.join(APP, 'scripts', 'launcher', f)), f);
  assert.equal(JSON.parse(fs.readFileSync(path.join(APP, 'scripts', 'launcher', 'package.json'), 'utf8')).main, 'main.cjs');
  assert.equal(String(TAG_RE), String(/^v?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/));
  assert.equal(guiRelaunchCommand('C:\\inst'), '"C:\\inst\\runtime\\electron.exe" "C:\\inst\\launcher"');
});

test('다시 띄우기 명령: 창 실행기가 있으면 그것, 없으면 Atrium.cmd, 저장소 창은 그 Electron', () => {
  const root = 'C:\\inst\\v1.0.0\\app';
  const base = ['C:\\inst\\Atrium.cmd', 'C:\\inst\\current.json'].map((f) => path.normalize(f));
  const gui = [path.join('C:\\inst', 'runtime', 'electron.exe'), path.join('C:\\inst', 'launcher', 'main.cjs')];
  const d = (have) => windowAppDetails({ appId: 'atrium', appName: 'Atrium', profile: 'real', iconPath: path.join(root, 'assets', 'icon.ico'), appRoot: root, execPath: EXE, exists: (f) => have.includes(f), ensureIcon: () => 'C:\\inst\\atrium-0123456789ab.ico', readIcon: () => Buffer.from('ico') });
  assert.equal(d([...base, ...gui]).relaunchCommand, guiRelaunchCommand('C:\\inst'));
  assert.equal(d([...base, gui[1]]).relaunchCommand, '"C:\\inst\\Atrium.cmd"'); // 연결이 끊김(electron.exe가 안 보임)
  assert.equal(d([...base, gui[0]]).relaunchCommand, '"C:\\inst\\Atrium.cmd"'); // 옛 설치(launcher 없음)
  assert.equal(d(gui).relaunchCommand, `"${EXE}" "${root}"`); // 설치 폴더가 아님
  // AUMID는 명령과 상관없다(P401 그대로)
  assert.equal(d([...base, ...gui]).appId, d(base).appId);
});

// 불변식: 빈칸·한글이 든 설치 폴더에서도 업데이트(A → B, A 지움) 뒤 같은 명령이 남아 있는 B의 Electron을 가리킨다
test('업데이트 뒤에도 명령은 같고 연결 너머 electron.exe가 새 버전이다(빈칸·한글 경로)', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'p404 설치 폴더 '));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const mk = (tag) => {
    const root = path.join(dir, tag);
    fs.mkdirSync(path.join(root, 'app', 'assets'), { recursive: true });
    fs.writeFileSync(path.join(root, 'app', 'assets', 'icon.ico'), 'ico');
    // fs.cpSync(recursive)는 비ASCII 경로에서 Node 22(Windows)가 죽는 일이 있어(0xC0000005) 파일을 하나씩 복사한다
    fs.mkdirSync(path.join(root, 'app', 'scripts', 'launcher'), { recursive: true });
    for (const n of fs.readdirSync(path.join(APP, 'scripts', 'launcher'))) fs.copyFileSync(path.join(APP, 'scripts', 'launcher', n), path.join(root, 'app', 'scripts', 'launcher', n));
    fs.writeFileSync(path.join(root, 'app', 'scripts', 'launch.mjs'), '');
    fs.mkdirSync(path.join(root, 'app', 'node_modules', 'electron', 'dist'), { recursive: true });
    fs.writeFileSync(path.join(root, 'app', 'node_modules', 'electron', 'dist', 'electron.exe'), tag);
    return root;
  };
  const a = mk('v1.0.0'), b = mk('v1.0.1');
  U.writeLauncher(dir, a); U.writeCurrent(dir, { current: 'v1.0.0' });
  const before = details(path.join(a, 'app'));
  assert.equal(before.relaunchCommand, guiRelaunchCommand(dir));
  U.writeLauncher(dir, b); U.writeCurrent(dir, { current: 'v1.0.1' });
  assert.deepEqual(U.pruneVersions(dir).removed, ['v1.0.0']);
  const after = details(path.join(b, 'app'));
  assert.equal(after.relaunchCommand, before.relaunchCommand);
  assert.equal(fs.readFileSync(path.join(dir, 'runtime', 'electron.exe'), 'utf8'), 'v1.0.1');
  assert.ok(!/v1\.0\.[01]/.test(after.relaunchCommand));
});

test('pick: current.json의 버전 창을 "."으로, 정리한 환경으로. 없거나 준비 안 됐으면 error', () => {
  const dir = 'C:\\i 설치';
  const ok = new Set([path.join(dir, 'v1.2.3', 'app', 'node_modules', 'electron', 'dist', 'electron.exe'), path.join(dir, 'v1.2.3', 'app', 'dist', 'index.html')]);
  const read = (cur) => () => (cur === null ? (() => { throw new Error('ENOENT'); })() : JSON.stringify(cur));
  const r = pick(dir, ['--dev', '--x'], { PATH: 'p', CLAUDECODE: '1', CLAUDE_CODE_ENTRYPOINT: 'cli', ELECTRON_RUN_AS_NODE: '1', ATRIUM_PORT: '1' }, (f) => ok.has(f), read({ current: 'v1.2.3' }));
  assert.equal(r.error, undefined);
  assert.equal(r.exe, [...ok][0]);
  assert.deepEqual(r.args, ['.', '--x']);
  assert.equal(r.cwd, path.join(dir, 'v1.2.3', 'app'));
  assert.deepEqual(r.env, { PATH: 'p', ATRIUM_PORT: '1' });
  assert.match(pick(dir, [], {}, () => true, read(null)).error, /No installed version/);
  assert.match(pick(dir, [], {}, () => true, read({ current: '../evil' })).error, /Bad version name/);
  assert.match(pick(dir, [], {}, () => false, read({ current: 'v1.2.3' })).error, /not ready/);
  // P422: 오류 상자 글은 OS 언어로 고른다(ko로 시작하면 한국어, 그 밖은 영어). 한국어는 P422 전 한국어 반쪽 그대로
  const none = pick(dir, [], {}, () => true, read(null));
  assert.equal(none.code, 'no_install');
  assert.equal(errorText(none, 'en'), `No installed version: ${path.join(dir, 'current.json')}`);
  assert.equal(errorText(none, 'ko'), `설치된 버전이 없습니다: ${path.join(dir, 'current.json')}`);
  assert.equal(errorText(pick(dir, [], {}, () => true, read({ current: '../evil' })), 'ko'), 'current.json의 버전 이름이 맞지 않습니다: ../evil');
  assert.equal(errorText(pick(dir, [], {}, () => false, read({ current: 'v1.2.3' })), 'ko'), `버전 폴더가 준비되지 않았습니다: ${path.join(dir, 'v1.2.3')}`);
  assert.equal(errorText(pick(dir, [], {}, () => false, read({ current: 'v1.2.3' })), 'en'), `Version folder not ready: ${path.join(dir, 'v1.2.3')}`);
  assert.equal(errorText('spawn failed', 'ko'), 'spawn failed');
  assert.deepEqual([langOfLocale('ko-KR'), langOfLocale('ko'), langOfLocale('en-US'), langOfLocale(''), langOfLocale('kok-IN')], ['ko', 'ko', 'en', 'en', 'en']);
  assert.equal(textOf('ko').failed, 'Atrium을 띄우지 못했습니다');
  assert.equal(textOf('en').failed, 'Could not start Atrium');
  for (const s of Object.values(textOf('en'))) assert.doesNotMatch(String(typeof s === 'function' ? s('x') : s), /[\uAC00-\uD7A3]/);
});

test('launcher main: 잠금을 잡지 않고, 사용자 데이터는 임시 폴더, 띄우지 못해도 끝난다', () => {
  const src = fs.readFileSync(path.join(APP, 'scripts', 'launcher', 'main.cjs'), 'utf8');
  assert.doesNotMatch(src, /requestSingleInstanceLock|BrowserWindow|whenReady/);
  assert.match(src, /setPath\('userData', path\.join\(app\.getPath\('temp'\)/);
  assert.match(src, /detached: true/);
  assert.match(src, /\napp\.exit\(problem \? 1 : 0\);\s*$/); // 맨 끝에서 늘 끝낸다(오류여도)
  // P422: 한 언어만 보인다(옛 'ko / en' 병기 없음). ready 전에는 getLocale()이 빈 글이라 선호 언어로 잇는다
  assert.doesNotMatch(src, / \/ Could not start/);
  assert.match(src, /getPreferredSystemLanguages/);
});

test('main: 설치 판의 지금 버전이면 창 실행기를 고친다(창보다 먼저, 개발용 판은 실제 설치 폴더 제외)', () => {
  const main = fs.readFileSync(path.join(APP, 'src', 'main', 'main.mjs'), 'utf8');
  const i = main.indexOf('writeGuiLauncher(INSTALL.dir');
  assert.ok(i > 0 && i < main.indexOf('w.setAppDetails('));
  assert.match(main, /INSTALL\.current === INSTALL\.tag && !\(cfg\.profile === 'dev' && isDefaultInstallDir\(INSTALL\.dir\)\)/);
});
