// AGY 워크트리 신뢰 상속(주 Git 저장소가 이미 trustedWorkspaces에 있을 때만 세션 --settings에 워크트리 경로 상속) 단위 시험
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ADAPTERS, agySettingsArgs, agyTrustedWorkspaces, agyWorktreeTrust, AGY_BOARD_SETTINGS } from '../src/harness.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'agy-wt-trust-'));
const settingsOf = (args) => { const i = args.indexOf('--settings'); return i < 0 ? null : JSON.parse(args[i + 1]); };

test('agyWorktreeTrust: 주 저장소가 이미 신뢰돼 있으면 워크트리 경로를 기존 목록과 합쳐 반환한다(UTF-8 BOM·슬래시/대소문자 대응)', () => {
  const dir = tmp();
  const mainRoot = path.join(dir, 'repo');
  const wtDir = path.join(mainRoot, '.atrium', 'worktrees', 'wt-1');
  const other = path.join(dir, 'other');
  const home = path.join(dir, 'agy-home');
  fs.mkdirSync(home, { recursive: true });
  // UTF-8 BOM + 슬래시 형태
  fs.writeFileSync(path.join(home, 'settings.json'), '\uFEFF' + JSON.stringify({ trustedWorkspaces: [mainRoot.replace(/\\/g, '/'), other] }));

  assert.equal(agyTrustedWorkspaces(home).length, 2);
  const res = agyWorktreeTrust(wtDir, mainRoot, { home });
  assert.equal(res.length, 3);
  assert.ok(res.includes(path.resolve(wtDir)));
  assert.ok(res.includes(other), '기존 trustedWorkspaces 항목을 유지한다');

  // 주 저장소 본인(cwd === mainRoot)이면 빈 배열(주입 안 함)
  assert.deepEqual(agyWorktreeTrust(mainRoot, mainRoot, { home }), []);

  // 주 저장소가 미신뢰면 빈 배열(절대 주입 안 함)
  const untrusted = path.join(dir, 'untrusted');
  assert.deepEqual(agyWorktreeTrust(path.join(untrusted, '.atrium', 'worktrees', 'wt-1'), untrusted, { home }), []);

  // settings.json이 없어도 안전하게 빈 배열
  assert.deepEqual(agyWorktreeTrust(wtDir, mainRoot, { home: path.join(dir, 'missing') }), []);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('ADAPTERS.agy.build & agySettingsArgs: trustedWorkspaces를 사용자 --settings와 합집합 병합하고 null을 방어한다', () => {
  const wt = path.resolve('C:/repo/.atrium/worktrees/wt-1');
  const userDir = path.resolve('C:/extra');
  const built = ADAPTERS.agy.build({ model: 'm', launcherArgs: ['--settings', JSON.stringify({ trustedWorkspaces: [userDir, wt] })], trustedWorkspaces: ['C:/repo', wt] });
  const s = settingsOf(built.args);
  assert.deepEqual(s.permissions, AGY_BOARD_SETTINGS.permissions);
  assert.equal(s.trustedWorkspaces.length, 3);
  assert.ok(s.trustedWorkspaces.includes(wt));
  assert.ok(s.trustedWorkspaces.includes(userDir));

  // 사용자 trustedWorkspaces가 null이어도 판이 준 trustedWorkspaces를 잃지 않는다
  const guard = settingsOf(agySettingsArgs(['--settings', '{"trustedWorkspaces":null}'], { ...AGY_BOARD_SETTINGS, trustedWorkspaces: ['C:/repo', wt] }));
  assert.deepEqual(guard.trustedWorkspaces, ['C:/repo', wt]);

  // trustedWorkspaces가 비어 있으면 --settings에 키를 넣지 않는다
  const plain = settingsOf(ADAPTERS.agy.build({ model: 'm', launcherArgs: [] }).args);
  assert.equal('trustedWorkspaces' in plain, false);
});
