// P394: 설치 판 창의 작업 표시줄 아이콘. 다시 띄우기 아이콘은 버전 폴더(업데이트 뒤 지워진다) 밖, 설치 폴더의 바뀌지 않는 atrium.ico다
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { windowAppDetails, INSTALL_ICON } from '../src/main/app-id.mjs';
import { INSTALL_ICON as BACKEND_INSTALL_ICON, writeLauncher, writeCurrent, pruneVersions } from '../../backend/src/update.mjs';

const EXE = 'C:\\A\\app\\node_modules\\electron\\dist\\electron.exe';
const details = (appRoot, exists) => windowAppDetails({ appId: 'atrium', appName: 'Atrium', profile: 'real', iconPath: path.join(appRoot, 'assets', 'icon.ico'), appRoot, execPath: EXE, exists });

test('설치 폴더의 아이콘 이름은 업데이트가 복사하는 이름과 같다', () => {
  assert.equal(INSTALL_ICON, BACKEND_INSTALL_ICON);
});

test('설치 꼴: 다시 띄우기 아이콘은 설치 폴더의 atrium.ico, 사본이 없으면 복사해 쓰고, 복사도 못 하면 버전 폴더의 ico', () => {
  const root = path.join('C:\\inst', 'v1.0.0', 'app');
  const base = [path.join('C:\\inst', 'Atrium.cmd'), path.join('C:\\inst', 'current.json')];
  const withIcon = new Set([...base, path.join('C:\\inst', 'atrium.ico')]);
  assert.equal(details(root, (f) => withIcon.has(f)).appIconPath, path.join('C:\\inst', 'atrium.ico'));
  // 사본이 없으면 setAppDetails 전에 복사해 쓰고, 복사도 못 하면 버전 폴더의 ico
  const have = new Set(base), copied = [];
  const d = windowAppDetails({ appId: 'atrium', appName: 'Atrium', profile: 'real', iconPath: path.join(root, 'assets', 'icon.ico'), appRoot: root, execPath: EXE, exists: (f) => have.has(f), copy: (a, b) => { copied.push([a, b]); have.add(b); } });
  assert.deepEqual(copied, [[path.join(root, 'assets', 'icon.ico'), path.join('C:\\inst', 'atrium.ico')]]);
  assert.equal(d.appIconPath, path.join('C:\\inst', 'atrium.ico'));
  const failed = windowAppDetails({ appId: 'atrium', appName: 'Atrium', profile: 'real', iconPath: path.join(root, 'assets', 'icon.ico'), appRoot: root, execPath: EXE, exists: (f) => base.includes(f), copy: () => { throw new Error('EPERM'); } });
  assert.equal(failed.appIconPath, path.join(root, 'assets', 'icon.ico'));
  // 설치 꼴이 아니면(저장소에서 돈 창) 뿌리에 atrium.ico가 있어도 app의 ico
  const none = [];
  assert.equal(windowAppDetails({ appId: 'atrium', appName: 'Atrium', profile: 'real', iconPath: path.join(root, 'assets', 'icon.ico'), appRoot: root, execPath: EXE, exists: (f) => f.endsWith('atrium.ico'), copy: (a, b) => none.push(b) }).appIconPath, path.join(root, 'assets', 'icon.ico'));
  assert.deepEqual(none, []);
});

// 불변식: 버전을 바꾸고 옛 버전 폴더를 지워도 창이 주는 아이콘 경로는 그대로이고 그 파일이 있다
test('업데이트(A → B, A 지움) 뒤에도 다시 띄우기 아이콘 경로는 같고 파일이 있다', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'p394-inst-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const mk = (tag) => {
    const root = path.join(dir, tag);
    fs.mkdirSync(path.join(root, 'app', 'assets'), { recursive: true });
    fs.mkdirSync(path.join(root, 'app', 'scripts'), { recursive: true });
    fs.writeFileSync(path.join(root, 'app', 'assets', 'icon.ico'), 'ico ' + tag);
    fs.writeFileSync(path.join(root, 'app', 'scripts', 'launch.mjs'), '');
    return root;
  };
  const a = mk('v1.0.0'), b = mk('v1.0.1');
  writeLauncher(dir, a); writeCurrent(dir, { current: 'v1.0.0' });
  fs.rmSync(path.join(dir, 'atrium.ico')); // 옛 설치처럼 사본이 없어도 창이 만든다
  const before = details(path.join(a, 'app'));
  writeLauncher(dir, b); writeCurrent(dir, { current: 'v1.0.1' });
  assert.deepEqual(pruneVersions(dir).removed, ['v1.0.0']);
  const after = details(path.join(b, 'app'));
  assert.equal(before.appIconPath, path.join(dir, 'atrium.ico'));
  assert.equal(after.appIconPath, before.appIconPath);
  assert.ok(fs.existsSync(after.appIconPath));
  assert.ok(!after.appIconPath.startsWith(path.join(dir, 'v1.0.1') + path.sep));
});
