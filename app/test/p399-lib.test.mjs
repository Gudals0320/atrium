// P399: 설치 판 작업 표시줄 단추가 P394 뒤에도 빈 문서 아이콘이던 버그.
// 탐색기는 다시 띄우기 아이콘 경로를 한 번 없거나 깨진(0바이트·쓰는 중) 채 읽으면 그 경로를 빈 아이콘으로 계속 기억한다(AUMID와는 상관없다).
// P394의 <설치 폴더>\atrium.ico는 업데이트가 제자리에 덮어써 그 사이에 망가졌다. 창은 내용 해시 이름의 사본을 쓰고, 아이콘 사본은 제자리에 덮어쓰지 않는다
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { windowAppDetails, iconCopyName, writeIconAtomic, INSTALL_ICON } from '../src/main/app-id.mjs';
import { iconCopyName as backendIconCopyName, writeIconAtomic as backendWriteIconAtomic, writeLauncher, writeCurrent, pruneVersions } from '../../backend/src/update.mjs';

const EXE = 'C:\\A\\app\\node_modules\\electron\\dist\\electron.exe';
const tmpDir = (t) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'p399-')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d; };
const details = (appRoot) => windowAppDetails({ appId: 'atrium', appName: 'Atrium', profile: 'real', iconPath: path.join(appRoot, 'assets', 'icon.ico'), appRoot, execPath: EXE });
const mkVersion = (dir, tag, ico) => {
  const root = path.join(dir, tag);
  fs.mkdirSync(path.join(root, 'app', 'assets'), { recursive: true });
  fs.mkdirSync(path.join(root, 'app', 'scripts'), { recursive: true });
  fs.writeFileSync(path.join(root, 'app', 'assets', 'icon.ico'), ico);
  fs.writeFileSync(path.join(root, 'app', 'scripts', 'launch.mjs'), '');
  return root;
};
const id = (f) => { const s = fs.statSync(f); return [s.ino, s.mtimeMs, s.size]; };

test('창과 업데이트가 같은 해시 이름 규칙을 쓴다', () => {
  for (const buf of [Buffer.from('a'), fs.readFileSync(new URL('../assets/icon.ico', import.meta.url))]) {
    assert.equal(iconCopyName(buf), backendIconCopyName(buf));
    assert.match(iconCopyName(buf), /^atrium-[0-9a-f]{12}\.ico$/);
    assert.notEqual(iconCopyName(buf), INSTALL_ICON);
  }
  assert.notEqual(iconCopyName(Buffer.from('a')), iconCopyName(Buffer.from('b')));
});

// 불변식: 아이콘 사본은 제자리에 덮어쓰지 않는다(탐색기가 쓰는 중에 읽으면 그 경로가 망가진다)
for (const [name, write] of [['app', writeIconAtomic], ['backend', backendWriteIconAtomic]]) {
  test(`writeIconAtomic(${name}): 같은 내용이면 건드리지 않고, 다르면 옆에 써서 이름을 바꾼다`, (t) => {
    const dir = tmpDir(t), f = path.join(dir, 'x.ico');
    write(f, Buffer.from('one'));
    const first = id(f);
    write(f, Buffer.from('one'));
    assert.deepEqual(id(f), first, '같은 내용이면 파일이 그대로다');
    write(f, Buffer.from('two!'));
    assert.equal(fs.readFileSync(f, 'utf8'), 'two!');
    assert.notEqual(id(f)[0], first[0], '다른 내용은 새 파일로 바꿔 들인다(같은 파일을 잘라 다시 쓰지 않는다)');
    assert.deepEqual(fs.readdirSync(dir), ['x.ico'], '옆 파일이 남지 않는다');
  });
}

test('설치 꼴 창: 다시 띄우기 아이콘은 설치 폴더의 atrium-<해시>.ico(atrium.ico가 아님), 없으면 만들고 있으면 건드리지 않는다', (t) => {
  const dir = tmpDir(t);
  const a = mkVersion(dir, 'v1.0.0', 'ICON');
  fs.writeFileSync(path.join(dir, 'Atrium.cmd'), ''); writeCurrent(dir, { current: 'v1.0.0' });
  const d = details(path.join(a, 'app'));
  assert.equal(d.appIconPath, path.join(dir, iconCopyName(Buffer.from('ICON'))));
  assert.equal(fs.readFileSync(d.appIconPath, 'utf8'), 'ICON');
  const before = id(d.appIconPath);
  assert.equal(details(path.join(a, 'app')).appIconPath, d.appIconPath);
  assert.deepEqual(id(d.appIconPath), before);
  assert.ok(!fs.readdirSync(dir).some((f) => f.endsWith('.tmp')));
  // 저장소에서 돈 창은 사본을 만들지 않는다
  const repo = tmpDir(t), r = mkVersion(repo, 'checkout', 'ICON');
  assert.equal(details(path.join(r, 'app')).appIconPath, path.join(r, 'app', 'assets', 'icon.ico'));
  assert.ok(!fs.readdirSync(repo).some((f) => f.endsWith('.ico')));
});

// 불변식(사람이 겪은 순서): 업데이트가 거듭돼도 창이 주는 아이콘 경로는 같고, 그 파일은 한 번 쓴 뒤 다시 쓰이지 않으며, 버전 폴더 밖이다
test('업데이트(A → B → C, 옛 버전 지움)를 거듭해도 창 아이콘 파일은 다시 쓰이지 않고, 아이콘이 바뀌면 새 경로다', (t) => {
  const dir = tmpDir(t);
  const a = mkVersion(dir, 'v1.0.0', 'ICON');
  writeLauncher(dir, a); writeCurrent(dir, { current: 'v1.0.0' });
  const ra = details(path.join(a, 'app'));
  const stamp = id(ra.appIconPath);
  const b = mkVersion(dir, 'v1.0.1', 'ICON');
  writeLauncher(dir, b); writeCurrent(dir, { current: 'v1.0.1' });
  assert.deepEqual(pruneVersions(dir).removed, ['v1.0.0']);
  const rb = details(path.join(b, 'app'));
  assert.equal(rb.appIconPath, ra.appIconPath);
  assert.deepEqual(id(rb.appIconPath), stamp, '업데이트가 창 아이콘 파일을 다시 쓰지 않는다');
  assert.ok(!rb.appIconPath.startsWith(path.join(dir, 'v1.0.1') + path.sep));
  assert.notEqual(path.basename(rb.appIconPath), INSTALL_ICON, '업데이트가 덮어쓰는 바로 가기용 사본과 다른 경로');
  // 아이콘 내용이 바뀐 버전: 새 이름(탐색기가 본 적 없는 경로), 옛 사본은 남는다
  const c = mkVersion(dir, 'v1.0.2', 'ICON2');
  writeLauncher(dir, c); writeCurrent(dir, { current: 'v1.0.2' });
  pruneVersions(dir);
  const rc = details(path.join(c, 'app'));
  assert.notEqual(rc.appIconPath, rb.appIconPath);
  assert.equal(fs.readFileSync(rc.appIconPath, 'utf8'), 'ICON2');
  assert.ok(fs.existsSync(rb.appIconPath));
  assert.equal(fs.readFileSync(path.join(dir, INSTALL_ICON), 'utf8'), 'ICON2', '바로 가기용 사본은 새 아이콘');
  assert.ok(!fs.readdirSync(dir).some((f) => f.endsWith('.tmp')));
});
