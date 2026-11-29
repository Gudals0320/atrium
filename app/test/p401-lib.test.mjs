// P401: 설치 판 작업 표시줄 단추가 P394·P399 뒤에도 빈 문서 아이콘이던 버그.
// 탐색기는 창 AUMID로 "암시적 앱 바로 가기"(User Pinned\ImplicitAppShortcuts)를 만들어 그때의 다시 띄우기 아이콘 경로를 적고 고치지 않는다.
// 같은 AUMID의 창은 그 바로 가기의 아이콘을 쓰므로, 사람 PC의 atrium.real.board는 지워진 버전 폴더의 ico(빈 아이콘)에 묶여 있었다.
// 창 AUMID는 다시 띄우기 아이콘(경로와 내용)의 해시를 달아, 아이콘 경로가 다른 창이 같은 AUMID를 갖지 않게 한다
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { processAppId, windowAppId, windowAppDetails, iconTag } from '../src/main/app-id.mjs';
import { writeLauncher, writeCurrent, pruneVersions } from '../../backend/src/update.mjs';

const EXE = 'C:\\A\\app\\node_modules\\electron\\dist\\electron.exe';
const tmpDir = (t) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'p401-')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d; };
const details = (appRoot, profile = 'real') => windowAppDetails({ appId: 'atrium', appName: 'Atrium', profile, iconPath: path.join(appRoot, 'assets', 'icon.ico'), appRoot, execPath: EXE });
const mkVersion = (dir, tag, ico) => {
  const root = path.join(dir, tag);
  fs.mkdirSync(path.join(root, 'app', 'assets'), { recursive: true });
  fs.mkdirSync(path.join(root, 'app', 'scripts'), { recursive: true });
  fs.writeFileSync(path.join(root, 'app', 'assets', 'icon.ico'), ico);
  fs.writeFileSync(path.join(root, 'app', 'scripts', 'launch.mjs'), '');
  return root;
};
// 사람 PC에 옛 암시적 바로 가기가 묶여 있는 값들(P277~P399의 창 AUMID)
const LEGACY = ['atrium.real.board', 'atrium.dev.board'];

test('창 AUMID는 옛 값(atrium.<프로필>.board)도 알림 AUMID도 아니다', () => {
  for (const p of ['real', 'dev']) {
    const d = windowAppDetails({ appId: 'atrium', appName: 'Atrium', profile: p, iconPath: 'C:\\nope\\icon.ico', appRoot: 'C:\\nope\\app', execPath: EXE, exists: () => false });
    assert.match(d.appId, new RegExp(`^atrium\\.${p}\\.board\\.[0-9a-f]{12}$`), '아이콘을 못 읽어도 경로로 해시한다');
    assert.ok(!LEGACY.includes(d.appId));
    assert.notEqual(d.appId, processAppId('atrium', p));
    assert.ok(d.appId.length <= 128, 'AUMID 길이 한도');
  }
  assert.equal(windowAppId('atrium', 'real', 'abc'), 'atrium.real.board.abc');
});

test('iconTag: 경로나 내용이 다르면 다르고, 같으면 같다', () => {
  const a = iconTag('C:\\i\\a.ico', Buffer.from('x'));
  assert.equal(iconTag('C:\\i\\a.ico', Buffer.from('x')), a);
  assert.notEqual(iconTag('C:\\i\\b.ico', Buffer.from('x')), a);
  assert.notEqual(iconTag('C:\\i\\a.ico', Buffer.from('y')), a);
  assert.match(a, /^[0-9a-f]{12}$/);
});

// 불변식: 한 창 AUMID는 한 다시 띄우기 아이콘 경로에만 묶인다(옛 경로를 적은 암시적 바로 가기가 새 경로의 창과 묶이지 않는다).
// 같은 아이콘이면 업데이트·옛 버전 지움 뒤에도 같은 AUMID(고정·묶음이 유지된다)
test('업데이트를 거듭해도 같은 아이콘이면 같은 AUMID, 아이콘·설치 폴더·체크아웃이 다르면 다른 AUMID이고 AUMID→경로는 하나다', (t) => {
  const seen = new Map(); // appId → appIconPath
  const note = (d) => { const prev = seen.get(d.appId); assert.ok(prev === undefined || prev === d.appIconPath, `${d.appId}가 두 경로에 묶였다: ${prev} / ${d.appIconPath}`); seen.set(d.appId, d.appIconPath); return d; };
  const dir = tmpDir(t);
  const a = mkVersion(dir, 'v1.0.0', 'ICON');
  writeLauncher(dir, a); writeCurrent(dir, { current: 'v1.0.0' });
  const ra = note(details(path.join(a, 'app')));
  const b = mkVersion(dir, 'v1.0.1', 'ICON');
  writeLauncher(dir, b); writeCurrent(dir, { current: 'v1.0.1' });
  pruneVersions(dir);
  const rb = note(details(path.join(b, 'app')));
  assert.equal(rb.appId, ra.appId, '아이콘이 같은 업데이트는 AUMID가 같다');
  const c = mkVersion(dir, 'v1.0.2', 'ICON2');
  writeLauncher(dir, c); writeCurrent(dir, { current: 'v1.0.2' });
  pruneVersions(dir);
  const rc = note(details(path.join(c, 'app')));
  assert.notEqual(rc.appId, rb.appId, '아이콘이 바뀌면 새 AUMID');
  // 다른 설치 폴더(같은 아이콘)
  const dir2 = tmpDir(t);
  const a2 = mkVersion(dir2, 'v1.0.0', 'ICON');
  writeLauncher(dir2, a2); writeCurrent(dir2, { current: 'v1.0.0' });
  assert.notEqual(note(details(path.join(a2, 'app'))).appId, ra.appId);
  // 저장소·워크트리에서 돈 창: 체크아웃마다 다른 경로 → 다른 AUMID(지운 워크트리의 ico에 묶이지 않는다)
  const w1 = mkVersion(tmpDir(t), 'checkout', 'ICON'), w2 = mkVersion(tmpDir(t), 'checkout', 'ICON');
  const d1 = note(details(path.join(w1, 'app'), 'dev')), d2 = note(details(path.join(w2, 'app'), 'dev'));
  assert.notEqual(d1.appId, d2.appId);
  // 설치 사본을 못 만들어 버전 폴더 ico로 물러난 창도 그 경로만의 AUMID
  const fb = note(windowAppDetails({ appId: 'atrium', appName: 'Atrium', profile: 'real', iconPath: path.join(c, 'app', 'assets', 'icon.ico'), appRoot: path.join(c, 'app'), execPath: EXE, ensureIcon: () => { throw new Error('EPERM'); } }));
  assert.equal(fb.appIconPath, path.join(c, 'app', 'assets', 'icon.ico'));
  assert.notEqual(fb.appId, rc.appId);
  for (const id of seen.keys()) assert.ok(!LEGACY.includes(id));
});
