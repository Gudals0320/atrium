// lean-workers 1단계: 하위 워커 가볍게 띄우기(worker-tools.mjs). 사용자 플러그인은 세션 설정 enabledPlugins false, MCP는 --strict-mcp-config(켤 것만 --mcp-config),
// Workflow는 --disallowed-tools. 불변식: 사용자 ~/.claude/settings.json(hook 포함)은 읽기만 하고, 세션 설정의 판 hook·env·승인 규칙은 그대로, --setting-sources를 쓰지 않아 사용자 hook(WorktreeCreate 등)이 산다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { nameList, badNames, userPluginKeys, mcpDefs, workerSpec, leanPlan, leanArgs, applyLean, leanArgsOf, mcpFileOf } from '../src/worker-tools.mjs';
import { writeSessionSettings, buildStartArgs, buildResumeArgs } from '../src/launch.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-lean-'));
function rig() {
  const d = tmp();
  const userSettings = path.join(d, 'settings.json');
  const user = { enabledPlugins: { 'insane-search@gptaku-plugins': true, 'gudals@gudals': true, 'off-already@x': false }, hooks: { WorktreeCreate: [{ hooks: [{ type: 'command', command: 'wt-create' }] }] } };
  fs.writeFileSync(userSettings, JSON.stringify(user));
  const cwd = path.join(d, 'repo'); fs.mkdirSync(path.join(cwd, '.claude'), { recursive: true });
  fs.writeFileSync(path.join(cwd, '.claude', 'settings.json'), JSON.stringify({ enabledPlugins: { 'proj-plugin@m': true } }));
  fs.writeFileSync(path.join(cwd, '.mcp.json'), JSON.stringify({ mcpServers: { projsrv: { command: 'p' } } }));
  const claudeJson = path.join(d, 'claude.json');
  fs.writeFileSync(claudeJson, JSON.stringify({ mcpServers: { aside: { command: 'a' }, 'cua-driver': { command: 'c' } }, projects: { [cwd.split(path.sep).join('/')]: { mcpServers: { localsrv: { command: 'l' } } } } }));
  const sessionsDir = path.join(d, 'sessions');
  const settingsPath = writeSessionSettings({ file: path.join(sessionsDir, 's1.json'), hookUrl: 'http://127.0.0.1:1/hook', token: 't', sessionId: 's1', env: { ATRIUM_X: '1' }, allow: ['Bash(atrium:*)'] });
  return { d, userSettings, user, cwd, claudeJson, sessionsDir, settingsPath };
}

test('이름 목록: 쉼표·공백·배열, 겹침 없음, 나쁜 이름', () => {
  assert.deepEqual(nameList('a, b c'), ['a', 'b', 'c']);
  assert.deepEqual(nameList(['a,b', 'a']), ['a', 'b']);
  assert.deepEqual(nameList(undefined), []);
  assert.deepEqual(badNames(['ok@m', 'bad name;rm']), ['bad name;rm']);
});

test('켠 플러그인 키는 사용자 설정과 그 폴더 프로젝트 설정의 true만, MCP 정의는 사용자·로컬·.mcp.json', () => {
  const r = rig();
  assert.deepEqual(userPluginKeys({ userSettings: r.userSettings, cwd: r.cwd }).sort(), ['gudals@gudals', 'insane-search@gptaku-plugins', 'proj-plugin@m']);
  assert.deepEqual(Object.keys(mcpDefs({ claudeJson: r.claudeJson, cwd: r.cwd })).sort(), ['aside', 'cua-driver', 'localsrv', 'projsrv']);
});

test('workerSpec: 기본은 가볍게, --full이나 설정 끔이면 원래대로, 설정의 늘 켤 것은 더한다, --keep', () => {
  assert.deepEqual(workerSpec({}, {}), { lean: { mcp: [], plugins: [] } });
  assert.deepEqual(workerSpec({ full: true, keep: true }, {}), { keep: true, lean: null });
  assert.deepEqual(workerSpec({}, { workerLean: false }), { lean: null });
  assert.deepEqual(workerSpec({ mcp: ['aside'], plugin: 'gudals' }, { workerMcp: 'cua-driver', workerPlugins: '' }), { lean: { mcp: ['cua-driver', 'aside'], plugins: ['gudals'] } });
});

test('leanPlan·leanArgs: 고른 플러그인만 남기고 끔, 고른 MCP만 정의, 모르는 이름은 따로', () => {
  const p = leanPlan({ mcp: ['aside', 'nope'], plugins: ['gudals', 'ghost'] }, { pluginKeys: ['gudals@gudals', 'insane-search@gptaku-plugins'], defs: { aside: { command: 'a' } } });
  assert.deepEqual(p.enabledPlugins, { 'insane-search@gptaku-plugins': false });
  assert.deepEqual(p.mcpConfig, { mcpServers: { aside: { command: 'a' } } });
  assert.deepEqual(p.unknown, { mcp: ['nope'], plugins: ['ghost'] });
  assert.deepEqual(leanArgs({ mcp: [], plugins: [] }), ['--strict-mcp-config', '--disallowed-tools', 'Workflow']);
  assert.deepEqual(leanArgs({ mcp: ['aside'], plugins: [] }, 'C:/s/x.mcp.json'), ['--strict-mcp-config', '--mcp-config', 'C:/s/x.mcp.json', '--disallowed-tools', 'Workflow']);
  assert.deepEqual(leanArgs(null), []);
  assert.equal(leanPlan(null), null);
});

test('불변식: applyLean은 세션 설정의 enabledPlugins만 바꾸고 판 hook·env·승인 규칙과 사용자 설정(hook)은 그대로', () => {
  const r = rig();
  const userBefore = fs.readFileSync(r.userSettings, 'utf8');
  const sessBefore = JSON.parse(fs.readFileSync(r.settingsPath, 'utf8'));
  const out = applyLean({ lean: { mcp: ['aside'], plugins: [] }, settingsPath: r.settingsPath, sessionsDir: r.sessionsDir, sessionId: 's1', userSettings: r.userSettings, claudeJson: r.claudeJson, cwd: r.cwd });
  const sess = JSON.parse(fs.readFileSync(r.settingsPath, 'utf8'));
  assert.equal(fs.readFileSync(r.userSettings, 'utf8'), userBefore, '사용자 설정은 읽기만');
  assert.deepEqual(sess.hooks, sessBefore.hooks, '판 hook 그대로');
  assert.deepEqual(sess.env, sessBefore.env);
  assert.deepEqual(sess.permissions, sessBefore.permissions);
  assert.equal(sess.hooks.WorktreeCreate, undefined, '세션 설정은 사용자 hook 이벤트를 덮지 않는다(설정 병합으로 사용자 것이 산다)');
  assert.deepEqual(sess.enabledPlugins, { 'insane-search@gptaku-plugins': false, 'gudals@gudals': false, 'proj-plugin@m': false });
  assert.equal(out.mcpFile, mcpFileOf(r.sessionsDir, 's1'));
  assert.deepEqual(JSON.parse(fs.readFileSync(out.mcpFile, 'utf8')), { mcpServers: { aside: { command: 'a' } } });
  // 원래대로(--full, child-tools): enabledPlugins와 MCP 파일을 걷는다
  applyLean({ lean: null, settingsPath: r.settingsPath, sessionsDir: r.sessionsDir, sessionId: 's1', userSettings: r.userSettings, claudeJson: r.claudeJson, cwd: r.cwd });
  const full = JSON.parse(fs.readFileSync(r.settingsPath, 'utf8'));
  assert.equal(full.enabledPlugins, undefined);
  assert.equal(fs.existsSync(out.mcpFile), false);
  assert.deepEqual(full.hooks, sessBefore.hooks);
});

test('불변식: 처음 띄우기·이어 가기 인자 모두 lean 인자를 싣고 --setting-sources·--disable-slash-commands·--bare는 쓰지 않는다', () => {
  const r = rig();
  const s = { sessionId: 's1', worker: { lean: { mcp: ['aside'], plugins: [] } } };
  applyLean({ lean: s.worker.lean, settingsPath: r.settingsPath, sessionsDir: r.sessionsDir, sessionId: 's1', userSettings: r.userSettings, claudeJson: r.claudeJson, cwd: r.cwd });
  const la = leanArgsOf(s, r.sessionsDir);
  const base = { sessionId: 's1', settingsPath: r.settingsPath, permissionMode: 'manual', pluginDir: 'C:/p/atrium', leanArgs: la, extraArgs: ['--foo'] };
  for (const args of [buildStartArgs(base), buildResumeArgs(base)]) {
    assert.ok(args.includes('--strict-mcp-config') && args.includes('--mcp-config') && args.includes('Workflow'));
    assert.ok(args.includes('--plugin-dir'), '판 atrium 플러그인은 그대로');
    assert.ok(args.indexOf('--strict-mcp-config') < args.indexOf('--foo'), '호출자 인자는 뒤');
    for (const no of ['--setting-sources', '--disable-slash-commands', '--bare']) assert.ok(!args.includes(no), no);
  }
  assert.deepEqual(leanArgsOf({ sessionId: 's2', worker: null }, r.sessionsDir), [], '맨 위 세션·--full은 그대로');
  assert.deepEqual(leanArgsOf({ sessionId: 's3', worker: { keep: true, lean: null } }, r.sessionsDir), []);
});
