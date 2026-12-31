// P203: AGY 세션 설정(--settings)에 판의 대체 화면(altScreenMode always)과 기본 permissions.allow(atrium·자주 쓰는 명령, mtask 제외)를 넣고 사용자 --settings와 합친다
import test from 'node:test';
import assert from 'node:assert/strict';
import { ADAPTERS, agySettingsArgs, AGY_BOARD_SETTINGS, AGY_BOARD_ALLOW, HARNESS_PROMPT } from '../src/harness.mjs';

const INSTR = { file: 'C:/d/plugin/harness-system-prompt.md', text: HARNESS_PROMPT };
const settingsOf = (args) => { const i = args.indexOf('--settings'); return i < 0 ? null : JSON.parse(args[i + 1]); };

test('P203 띄우기: agy 인자에 --settings(altScreenMode + permissions.allow, mtask 제외)가 붙는다(처음과 이어 가기 모두)', () => {
  assert.deepEqual(AGY_BOARD_SETTINGS, { altScreenMode: 'always', permissions: { allow: AGY_BOARD_ALLOW } });
  assert.ok(AGY_BOARD_ALLOW.includes('command(atrium)') && AGY_BOARD_ALLOW.includes('command(git)'));
  assert.ok(!AGY_BOARD_ALLOW.some((x) => /mtask/i.test(x)), '구버전 mtask는 포함하지 않는다');
  const a = ADAPTERS.agy.build({ model: 'm', launcherArgs: ['--effort', 'low'], instructions: INSTR, filesDir: 'C:/d/harness' });
  assert.deepEqual(a.args, ['--model', 'm', '--add-dir', 'C:/d/harness/agy', '--effort', 'low', '--settings', JSON.stringify(AGY_BOARD_SETTINGS)]);
  const r = ADAPTERS.agy.build({ resume: true, harnessSessionId: '0dbe3f48-b939-4307-9a8b-7f1c5485032b', model: 'm', launcherArgs: [], instructions: INSTR, filesDir: 'C:/d/harness' });
  assert.deepEqual(settingsOf(r.args), AGY_BOARD_SETTINGS);
  assert.equal(r.args.filter((x) => x === '--settings').length, 1);
});

test('P203 합치기: 사용자 --settings(글 JSON)와 합쳐 하나로 준다. 같은 키는 사용자 값이 이기고 permissions.allow는 합집합 병합한다', () => {
  const out = agySettingsArgs(['--effort', 'high', '--settings', '{"enableTerminalSandbox":false}', '--mode', 'auto']);
  assert.deepEqual(out.slice(0, 4), ['--effort', 'high', '--mode', 'auto']);
  assert.deepEqual(settingsOf(out), { ...AGY_BOARD_SETTINGS, enableTerminalSandbox: false });
  assert.equal(out.filter((x) => x === '--settings').length, 1);
  assert.deepEqual(settingsOf(agySettingsArgs(['--settings={"altScreenMode":"never","verbosity":"low"}'])), { ...AGY_BOARD_SETTINGS, altScreenMode: 'never', verbosity: 'low' });
  // 사용자 permissions.allow는 판 목록과 중복 없이 합치고 ask·deny는 그대로 보존한다
  const perm = settingsOf(agySettingsArgs(['--settings', '{"permissions":{"allow":["command(git)","command(cargo)"],"ask":["command(git push)"]}}']));
  assert.deepEqual(perm.permissions.allow, [...AGY_BOARD_ALLOW, 'command(cargo)']);
  assert.deepEqual(perm.permissions.ask, ['command(git push)']);
  // 사용자 permissions가 null·비객체여도 판의 permissions.allow를 잃지 않는다
  assert.deepEqual(settingsOf(agySettingsArgs(['--settings', '{"permissions":null}'])).permissions, AGY_BOARD_SETTINGS.permissions);
  // 둘 이상이면 뒤의 것이 이긴다
  assert.deepEqual(settingsOf(agySettingsArgs(['--settings', '{"a":1,"b":1}', '--settings', '{"b":2}'])), { ...AGY_BOARD_SETTINGS, a: 1, b: 2 });
});

test('P203 합치기: 파일 경로 --settings는 그 파일 JSON을 읽어 합친다. 못 읽거나 객체가 아니면 사용자 인자를 그대로 둔다', () => {
  const files = { 'C:/s.json': '{"allowNonWorkspaceAccess":true}' };
  const read = (f) => { if (!(f in files)) throw new Error('ENOENT'); return files[f]; };
  assert.deepEqual(settingsOf(agySettingsArgs(['--settings', 'C:/s.json'], undefined, read)), { ...AGY_BOARD_SETTINGS, allowNonWorkspaceAccess: true });
  assert.deepEqual(agySettingsArgs(['--settings', 'C:/none.json'], undefined, read), ['--settings', 'C:/none.json']);
  assert.deepEqual(agySettingsArgs(['--settings', '{bad'], undefined, read), ['--settings', '{bad']);
  assert.deepEqual(agySettingsArgs(['--settings', '[1]'], undefined, read), ['--settings', '[1]']);
  // 값 없는 --settings(마지막 인자)는 빼고 판의 것만 준다
  assert.deepEqual(agySettingsArgs(['--settings']), ['--settings', JSON.stringify(AGY_BOARD_SETTINGS)]);
});
