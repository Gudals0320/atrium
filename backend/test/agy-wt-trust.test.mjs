// AGY 워크트리 신뢰 상속(주 Git 저장소가 이미 trustedWorkspaces에 있을 때만 세션 --settings에 워크트리 경로 상속) 단위 시험
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ADAPTERS, agySettingsArgs, agyTrustedWorkspaces, agyWorktreeTrust, AGY_BOARD_SETTINGS } from '../src/harness.mjs';
import { Backend } from '../src/backend.mjs';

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

  // agySettingsArgs의 readFile(v)도 UTF-8 BOM을 제거하고 병합한다
  const bomMerged = settingsOf(agySettingsArgs(['--settings', 'C:/bom.json'], undefined, () => '\uFEFF{"verbosity":"low"}'));
  assert.equal(bomMerged.verbosity, 'low');
  assert.deepEqual(bomMerged.permissions, AGY_BOARD_SETTINGS.permissions);
});

test('ADAPTERS.agy.build: filesDir·sessionId·trustedWorkspaces가 있으면 settings-<sid>.json 파일로 --settings를 전달한다', () => {
  const dir = tmp();
  const filesDir = path.join(dir, 'harness');
  const wt = path.resolve('C:/repo/.atrium/worktrees/wt-9');
  const built = ADAPTERS.agy.build({
    sessionId: 'sid-42',
    model: 'm',
    launcherArgs: ['--effort', 'medium'],
    filesDir,
    trustedWorkspaces: ['C:/repo', wt],
  });
  const i = built.args.indexOf('--settings');
  assert.ok(i >= 0);
  const expectedFile = `${path.join(filesDir, 'agy').split('\\').join('/')}/settings-sid-42.json`;
  assert.equal(built.args[i + 1], expectedFile);
  const entry = built.files.find((f) => f.file === expectedFile);
  assert.ok(entry, 'files[]에 settings-<sid>.json이 포함된다');
  const parsed = JSON.parse(entry.text);
  assert.deepEqual(parsed.permissions, AGY_BOARD_SETTINGS.permissions);
  assert.deepEqual(parsed.trustedWorkspaces, ['C:/repo', wt]);

  // trustedWorkspaces가 없으면 filesDir·sessionId가 있어도 기존 인라인 JSON을 유지한다(p192/p203/p211 호환)
  const inline = ADAPTERS.agy.build({ sessionId: 'sid-42', model: 'm', launcherArgs: [], filesDir });
  assert.equal(inline.files.length, 0);
  assert.deepEqual(settingsOf(inline.args), AGY_BOARD_SETTINGS);

  // sessionId에 경로 탈출 문자가 있어도 정제해 filesDir/agy 안에만 쓴다
  const sanitized = ADAPTERS.agy.build({ sessionId: '../evil/id', model: 'm', launcherArgs: [], filesDir, trustedWorkspaces: ['C:/repo', wt] });
  const sanFile = `${path.join(filesDir, 'agy').split('\\').join('/')}/settings-evilid.json`;
  assert.equal(sanitized.args[sanitized.args.indexOf('--settings') + 1], sanFile);

  // 사용자 --settings 파싱 실패 시 파일을 쓰지 않고 원본 인자를 유지한다
  const bad = ADAPTERS.agy.build({
    sessionId: 'sid-bad',
    model: 'm',
    launcherArgs: ['--settings', 'C:/nonexistent-atrium-test.json', '--settings', '{"verbosity":"low"}'],
    filesDir,
    trustedWorkspaces: ['C:/repo', wt],
  });
  assert.equal(bad.files.length, 0);
  assert.deepEqual(bad.args.slice(-4), ['--settings', 'C:/nonexistent-atrium-test.json', '--settings', '{"verbosity":"low"}']);

  fs.rmSync(dir, { recursive: true, force: true });
});

test('Backend.prototype.harnessLaunchOf: 주 저장소 신뢰 시 AGY 워크트리 세션에 파일 기반 --settings-<sid>.json을 생성한다', () => {
  const dir = tmp();
  const mainRoot = path.join(dir, 'repo');
  const wtDir = path.join(mainRoot, '.atrium', 'worktrees', 'wt-3');
  const agyHome = path.join(dir, 'agy-home');
  const dataDir = path.join(dir, 'data');
  for (const d of [mainRoot, wtDir, agyHome, dataDir]) fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(agyHome, 'settings.json'), JSON.stringify({ trustedWorkspaces: [mainRoot] }));

  const fake = {
    cfg: { dataDir, sessionsDir: path.join(dataDir, 'sessions'), agyHome },
    store: { getWorkspace: (k) => (k === 'ws-repo' ? { key: 'ws-repo', kind: 'repo', root: mainRoot } : null) },
    harnessFiles: {},
    sessionLang: () => 'ko',
    harnessSessionIdOf: () => null,
    modelNowFor: () => null,
    orchPrompt: () => null,
  };

  // 워크트리 세션: 파일 기반 settings-<sid>.json 전달
  const hl = Backend.prototype.harnessLaunchOf.call(fake, {
    sessionId: 'agy-wt-1',
    kind: 'agy',
    cwd: wtDir,
    workspaceKey: 'ws-repo',
    startCommand: '',
    harnessPlan: { model: 'gemini-4-neon-medium', args: [] },
    rt: { term: {} },
  });
  const idx = hl.args.indexOf('--settings');
  assert.ok(idx >= 0);
  const expectedFile = `${path.join(dataDir, 'harness', 'agy').split('\\').join('/')}/settings-agy-wt-1.json`;
  assert.equal(hl.args[idx + 1], expectedFile);
  const fileEntry = hl.files.find((f) => f.file === expectedFile);
  assert.ok(fileEntry);
  const parsed = JSON.parse(fileEntry.text);
  assert.ok(parsed.trustedWorkspaces.includes(path.resolve(wtDir)));
  assert.ok(parsed.trustedWorkspaces.includes(mainRoot));

  // 주 저장소 본인 세션: trustedWorkspaces 주입 없이 기존 인라인 유지
  const hlMain = Backend.prototype.harnessLaunchOf.call(fake, {
    sessionId: 'agy-main-1',
    kind: 'agy',
    cwd: mainRoot,
    workspaceKey: 'ws-repo',
    startCommand: '',
    harnessPlan: { model: 'gemini-4-neon-medium', args: [] },
    rt: { term: {} },
  });
  assert.equal(hlMain.files.some((f) => f.file.includes('settings-')), false);
  assert.deepEqual(settingsOf(hlMain.args), AGY_BOARD_SETTINGS);

  fs.rmSync(dir, { recursive: true, force: true });
});
