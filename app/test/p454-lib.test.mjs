// P454: 경로 대응 칸 도우미(원격 폴더 검사, 목록 바꾸기), 두 사전의 같은 열쇠, 설정 행에 경로 대응 칸
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { remoteAbsOk, nextPaths, samePath, localRootOk } from '../src/renderer/lib/machines.js';
import en from '../src/renderer/locales/en.js';
import ko from '../src/renderer/locales/ko.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = (f) => fs.readFileSync(path.join(HERE, '..', 'src', 'renderer', f), 'utf8');

test('P454 원격 폴더는 절대 posix만(~·상대·..·역슬래시 없음), 이 PC 폴더는 드라이브 절대 경로', () => {
  assert.equal(remoteAbsOk('/mnt/desk/x'), true);
  for (const bad of ['~/x', 'x/y', '/a/../b', 'C:\\x', '']) assert.equal(remoteAbsOk(bad), false, bad);
  assert.equal(localRootOk('D:/w'), true);
  assert.equal(localRootOk('/home/u'), false);
});

test('P454 목록 바꾸기: 같은 이 PC 폴더(대소문자·슬래시 무시)는 갈음, drop은 뺀다, 읽기 전용 여부를 남긴다', () => {
  const list = [{ local: 'D:/w/a', remote: '/mnt/a', ro: true }, { local: 'D:/w/b', remote: '/mnt/b', ro: false }];
  assert.deepEqual(nextPaths(list, { local: 'd:\\w\\a\\', remote: '/srv/a', ro: false }), [{ local: 'D:/w/b', remote: '/mnt/b', ro: false }, { local: 'd:/w/a/', remote: '/srv/a', ro: false }]);
  assert.deepEqual(nextPaths(list, { local: 'D:/W/B' }, { drop: true }), [{ local: 'D:/w/a', remote: '/mnt/a', ro: true }]);
  assert.equal(samePath('D:\\w\\a\\', 'd:/w/a'), true);
});

test('P454 두 사전: p454 열쇠가 같고, 영어에 한글이 없고, 한국어는 "원격" 설정 이름을 쓴다', () => {
  assert.deepEqual(Object.keys(ko.p454).sort(), Object.keys(en.p454).sort());
  for (const [k, v] of Object.entries(en.p454)) assert.ok(!/[\uAC00-\uD7A3]/.test(v), k);
  assert.equal(ko.p454.title, '경로 대응');
});

test('P454 설정 › 원격 기계 행: 저장소 대응 위에 경로 대응 칸, 찾기는 더하지 않고 행마다 더하기, 바꾸기는 이 PC 창에서만', () => {
  const m = SRC('Machines.jsx');
  assert.ok(m.indexOf('<MachinePaths') > 0 && m.indexOf('<MachinePaths') < m.indexOf('<MachineRepos'));
  const p = SRC('MachinePaths.jsx');
  assert.match(p, /api\.call\('machines\.findPaths'/);
  assert.match(p, /data-action="machine-path-found-add"/);
  assert.ok(!/findPaths[^\n]*machines\.paths/.test(p), '찾기가 곧바로 저장하지 않는다');
  assert.match(p, /\{!isWeb && /);
});
