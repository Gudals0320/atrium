// P444: 판 키 보관함·판 기능 키 읽기·런처 넣을 키의 불변식
//   값은 API 답·방송·판 기록·argv·터미널 env 어디에도 없다, 넣기·지우기는 이 PC만, 하네스로 막는 이름은 없다(#1070, 안내 표만), 옛 SDK 키 옮기기(옛 파일을 남기고 두 번 해도 같다),
//   보관함에 없으면 판 환경 변수, 키를 안 고른 세션은 argv·env가 그대로, 키를 넣은 claude도 claude로 읽힌다, 없는 키 알림은 한 번
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { KeyVault, BOARD_KEYS, keyFileOf } from '../src/key-vault.mjs';
import { keysHandlers, keysView, boardKeyValue } from '../src/keys-api.mjs';
import { KEY_HINTS, keyHintFor, reservedKeyName } from '../src/key-policy.mjs';
import { wrapKeyedArgv, unwrapKeyedArgv, unwrapProc, isKeyedArgv, KEYS_RUN_PATH, fileExists, resolveCommand } from '../src/key-run.mjs';
import { normalizeLauncher, resolveLauncher, keysOpt, paneKeysOpt } from '../src/launchers.mjs';
import { HcAdapter } from '../src/hc/adapter.mjs';
import { Backend } from '../src/backend.mjs';
import { SdkHost } from '../src/sdk-session.mjs';
import { protect } from '../src/dpapi.mjs';
import { startFakeHc } from './fake-hc.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'p444-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// 가짜 보호(되돌릴 수 있는 base64). 실제 DPAPI는 감싸개 시험에서만
const fakeProtect = async (v) => 'F' + Buffer.from(v, 'utf8').toString('base64');
const fakeUnprotect = async (b) => { if (!b.startsWith('F')) throw Object.assign(new Error('x'), { code: 'unprotect_failed' }); return Buffer.from(b.slice(1), 'base64').toString('utf8'); };
const VAL = 'DEMO_value_' + 'q'.repeat(24);
const mkVault = (dir, extra = {}) => { const logs = [], changes = []; const v = new KeyVault({ dataDir: dir, protect: fakeProtect, unprotect: fakeUnprotect, log: (m) => logs.push(m), onChange: (c) => changes.push(c), ...extra }); return { v, logs, changes }; };
// backend.mjs의 pcOnly와 같다(아래에서 backend.mjs가 이것을 keysHandlers에 넘기는지도 본다)
const pcOnly = (fn) => (p, c) => { if (c && c.auth && c.auth.kind !== 'local') throw Object.assign(new Error('only the board on this PC can do this'), { code: 'forbidden' }); return fn(p || {}, c); };

test('P444 보관함: 넣기는 값을 다듬어 암호문만 두고, 목록·로그·onChange에는 값이 없다. 바꾸면 메모리 값을 버린다', async () => {
  const dir = tmp();
  try {
    const { v, logs, changes } = mkVault(dir);
    const r = await v.set('DEMO_A_KEY', '  ' + VAL + '\t ');
    assert.deepEqual(Object.keys(r).sort(), ['changedAt', 'name', 'present']);
    const raw = fs.readFileSync(keyFileOf(v.dir, 'DEMO_A_KEY'), 'utf8');
    assert.ok(!raw.includes(VAL), '파일에 평문이 없다');
    assert.equal(await v.get('DEMO_A_KEY'), VAL, '앞뒤 빈칸을 뺀다');
    const all = JSON.stringify([v.list(), logs, changes, fs.readFileSync(v.indexFile(), 'utf8')]);
    assert.ok(!all.includes(VAL));
    assert.deepEqual(v.list().map((x) => [x.name, x.present]), [['DEMO_A_KEY', true]]);
    await v.set('DEMO_A_KEY', 'DEMO_other_value');
    assert.equal(await v.get('DEMO_A_KEY'), 'DEMO_other_value', '바꾼 뒤 옛 값을 쓰지 않는다');
    assert.deepEqual(await v.values(['DEMO_A_KEY', 'DEMO_NONE']), { DEMO_A_KEY: 'DEMO_other_value' });
    v.remove('DEMO_A_KEY');
    assert.equal(await v.get('DEMO_A_KEY'), null);
    assert.equal(v.has('DEMO_A_KEY'), false);
    // 빈 값·줄바꿈·이름 꼴·판과 OS가 정하는 이름
    await assert.rejects(v.set('DEMO_A_KEY', '   '), (e) => e.key === 'p444.err.badValue');
    await assert.rejects(v.set('DEMO_A_KEY', 'a\nb'), (e) => e.key === 'p444.err.badValue');
    for (const n of ['lower', '1A', 'A-B', '', 'A'.repeat(65)]) await assert.rejects(v.set(n, VAL), (e) => e.key === 'p444.err.badName', n);
    for (const n of ['PATH', 'ATRIUM_PORT', 'CLAUDE_CODE_X', 'NODE_OPTIONS', 'HC_SESSION']) { assert.ok(reservedKeyName(n), n); await assert.rejects(v.set(n, VAL), (e) => e.key === 'p444.err.keyReserved', n); }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('P444 옛 SDK 키 옮기기: 보관함 ANTHROPIC_API_KEY로 복사, 옛 파일은 남고, 두 번 해도 같다. 보관함에 이미 있으면 건드리지 않는다', async () => {
  const dir = tmp();
  try {
    const old = path.join(dir, 'auth-relay', 'key.bin');
    fs.mkdirSync(path.dirname(old), { recursive: true });
    const b64 = await fakeProtect(VAL);
    fs.writeFileSync(old, b64);
    const { v } = mkVault(dir);
    assert.deepEqual(v.migrateRelayKey(), { migrated: true, why: 'copied' });
    assert.equal(fs.readFileSync(old, 'utf8'), b64, '옛 파일은 그대로');
    assert.equal(await v.get('ANTHROPIC_API_KEY'), VAL);
    const ix1 = fs.readFileSync(v.indexFile(), 'utf8');
    assert.deepEqual(v.migrateRelayKey(), { migrated: false, why: 'done' });
    assert.equal(fs.readFileSync(v.indexFile(), 'utf8'), ix1, '두 번째는 아무것도 바꾸지 않는다');
    // 사람이 지운 뒤에도 옛 파일로 되살리지 않는다(한 번만)
    v.remove('ANTHROPIC_API_KEY');
    assert.deepEqual(new KeyVault({ dataDir: dir, protect: fakeProtect, unprotect: fakeUnprotect }).migrateRelayKey().why, 'done');
    assert.equal(v.has('ANTHROPIC_API_KEY'), false);
    // 보관함에 이미 다른 값이 있으면 그대로
    const dir2 = tmp();
    try {
      fs.mkdirSync(path.join(dir2, 'auth-relay'), { recursive: true });
      fs.writeFileSync(path.join(dir2, 'auth-relay', 'key.bin'), b64);
      const { v: v2 } = mkVault(dir2);
      await v2.set('ANTHROPIC_API_KEY', 'DEMO_newer');
      assert.equal(v2.migrateRelayKey().why, 'vault_has_it');
      assert.equal(await v2.get('ANTHROPIC_API_KEY'), 'DEMO_newer');
      // 옛 키가 없는 판
      const dir3 = tmp();
      try { assert.equal(mkVault(dir3).v.migrateRelayKey().why, 'no_old_key'); } finally { fs.rmSync(dir3, { recursive: true, force: true }); }
    } finally { fs.rmSync(dir2, { recursive: true, force: true }); }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('P444 판 기능 키: 보관함 먼저, 없으면 판 백엔드 환경 변수, 둘 다 없으면 null. 못 푼 암호문은 null', async () => {
  const dir = tmp();
  try {
    const { v } = mkVault(dir);
    const env = { SONIOX_API_KEY: ' DEMO_from_env ', DEEPSEEK_API_KEY: '' };
    assert.equal(await boardKeyValue(v, 'SONIOX_API_KEY', env), 'DEMO_from_env');
    await v.set('SONIOX_API_KEY', 'DEMO_from_vault');
    assert.equal(await boardKeyValue(v, 'SONIOX_API_KEY', env), 'DEMO_from_vault');
    assert.equal(await boardKeyValue(v, 'DEEPSEEK_API_KEY', env), null);
    assert.equal(await boardKeyValue(null, 'SONIOX_API_KEY', env), 'DEMO_from_env');
    fs.writeFileSync(keyFileOf(v.dir, 'DEMO_BROKEN'), 'not-ours');
    assert.equal(await v.get('DEMO_BROKEN'), null);
    // 목록: 판 기능 이름은 비어 있어도 줄로, env 표시는 보관함에 없을 때만
    const view = keysView(v, [{ id: 'l1', name: 'L1', keys: ['DEMO_BROKEN'] }], env);
    assert.deepEqual(view.keys.slice(0, BOARD_KEYS.length).map((k) => k.name), BOARD_KEYS.map((b) => b.name));
    assert.equal(view.keys.find((k) => k.name === 'SONIOX_API_KEY').env, false);
    // 옛 음성 입력 키는 판 기능이 아니다(음성은 로컬 엔진): 보관함에 남은 값은 그대로 한 줄로 보이고 쓰는 곳이 없다
    assert.deepEqual(view.keys.find((k) => k.name === 'SONIOX_API_KEY').uses, []);
    assert.deepEqual(view.keys.find((k) => k.name === 'ANTHROPIC_API_KEY').uses, ['relay', 'voiceFix']); // keys-ux: 음성 다듬기도 같은 키를 쓴다
    assert.equal(view.keys.filter((k) => k.name === 'ANTHROPIC_API_KEY').length, 1);
    assert.equal(BOARD_KEYS.some((b) => b.name === 'SONIOX_API_KEY' || b.use === 'voice'), false);
    assert.deepEqual(view.keys.find((k) => k.name === 'DEMO_BROKEN').launchers, [{ id: 'l1', name: 'L1' }]);
    assert.ok(!JSON.stringify(view).includes('DEMO_from'), '목록에 값이 없다(보관함·환경 변수 모두)');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('P444 keys API: 넣기·지우기는 이 PC만, 답·판 기록에는 이름뿐, keys.list는 휴대폰도 읽는다', async () => {
  const dir = tmp();
  try {
    const { v } = mkVault(dir);
    const events = [];
    const b = { keys: v, store: { addEvent: (sid, kind, data) => events.push({ sid, kind, data }) }, features: { launchers: { data: () => ({ items: [] }) } } };
    const h = keysHandlers(b, pcOnly);
    const device = { auth: { kind: 'device', device: { id: 'd1' }, remote: true } };
    const local = { auth: { kind: 'local' } };
    await assert.rejects(async () => h['keys.set']({ name: 'DEMO_A', value: VAL }, device), (e) => e.code === 'forbidden');
    assert.throws(() => h['keys.remove']({ name: 'DEMO_A' }, device), (e) => e.code === 'forbidden');
    assert.equal(v.has('DEMO_A'), false);
    const r = await h['keys.set']({ name: ' DEMO_A ', value: VAL }, local);
    assert.deepEqual(Object.keys(r).sort(), ['changedAt', 'name', 'present']);
    const lst = h['keys.list']({}, device);
    assert.ok(lst.keys.some((k) => k.name === 'DEMO_A' && k.present));
    await assert.rejects(async () => h['keys.set']({ name: 'PATH', value: VAL }, local), (e) => e.key === 'p444.err.keyReserved');
    h['keys.remove']({ name: 'DEMO_A' }, local);
    assert.deepEqual(events.map((e) => [e.kind, e.data]), [['key_set', { name: 'DEMO_A' }], ['key_removed', { name: 'DEMO_A' }]]);
    assert.ok(!JSON.stringify([r, lst, events]).includes(VAL));
    // 판에서는 backend.mjs의 pcOnly를 넘긴다
    const src = fs.readFileSync(new URL('../src/backend.mjs', import.meta.url), 'utf8');
    assert.match(src, /keysHandlers\(this, pcOnly\)/);
    // 값을 읽는 atrium 명령이 없다
    const cli = fs.readFileSync(new URL('../bin/atrium.mjs', import.meta.url), 'utf8');
    assert.doesNotMatch(cli, /keys\.(get|value|reveal|export)/);
    assert.equal(h['keys.get'], undefined);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('P444 #1070 막는 이름 없음: 어떤 하네스에서도 고른 이름은 저장·띄우기에서 거절되지 않고, Claude Code의 두 이름에만 안내 표가 있다', () => {
  assert.deepEqual(keyHintFor('claude', 'ANTHROPIC_API_KEY'), { why: 'claudeBilling' });
  assert.deepEqual(keyHintFor('claude', 'ANTHROPIC_AUTH_TOKEN'), { why: 'claudeBilling' });
  assert.equal(keyHintFor('claude-sdk', 'ANTHROPIC_API_KEY'), null);
  assert.equal(keyHintFor('shell', 'ANTHROPIC_API_KEY'), null);
  for (const r of KEY_HINTS) assert.deepEqual(Object.keys(r).sort(), ['harness', 'name', 'why'], '표에 막음 수준이 없다');
  for (const harness of ['claude', 'claude-sdk', 'codex', 'pi', 'agy', 'opencode']) {
    const l = normalizeLauncher({ name: 'k-' + harness, harness, keys: ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'OPENAI_API_KEY', 'DEMO_A', 'DEMO_A'] });
    assert.deepEqual(l.keys, ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'OPENAI_API_KEY', 'DEMO_A'], harness);
  }
  assert.deepEqual(resolveLauncher({ id: 'l9', name: 'c', harness: 'claude', keys: ['ANTHROPIC_API_KEY'] }).keys, ['ANTHROPIC_API_KEY']);
  assert.deepEqual(resolveLauncher({ id: 'l8', name: 's', harness: 'claude-sdk', model: 'haiku', keys: ['ANTHROPIC_AUTH_TOKEN'] }).keys, ['ANTHROPIC_AUTH_TOKEN']);
  // 이름 꼴과 판·OS가 정하는 이름만 거절한다
  assert.throws(() => normalizeLauncher({ name: 'k1', harness: 'claude', keys: ['bad-name'] }), (e) => e.key === 'p444.err.keyName');
  assert.throws(() => normalizeLauncher({ name: 'k1', harness: 'claude', keys: ['PATH'] }), (e) => e.key === 'p444.err.keyReserved');
  // 키를 안 고른 런처는 칸이 없다(옛 모양 그대로)
  assert.equal('keys' in normalizeLauncher({ name: 'k3', harness: 'claude' }), false);
  assert.deepEqual(keysOpt({ injectKeys: ['DEMO_A'] }), { keys: ['DEMO_A'] });
  assert.deepEqual(keysOpt({}), {});
  assert.deepEqual(paneKeysOpt({ kind: 'claude', injectKeys: ['DEMO_A'] }), {});
});

test('P444 감싸개 argv: 키가 없으면 원래 argv 그대로(같은 배열), 감싼 argv에는 이름만, 풀면 원래 argv. 프로세스 이름은 안의 프로그램', () => {
  const kr = { node: 'C:\\node\\node.exe', script: KEYS_RUN_PATH, keysDir: 'C:\\d\\keys' };
  const argv = ['claude', '--model', 'haiku', '--settings', 'C:\\s.json'];
  assert.equal(wrapKeyedArgv(kr, [], argv), argv);
  assert.equal(wrapKeyedArgv(kr, null, argv), argv);
  assert.equal(wrapKeyedArgv(kr, ['bad-name'], argv), argv);
  const w = wrapKeyedArgv(kr, ['DEMO_A', 'DEMO_B', 'DEMO_A'], argv);
  assert.deepEqual(w, [kr.node, KEYS_RUN_PATH, '--keys-dir', kr.keysDir, '--keys', 'DEMO_A,DEMO_B', '--', ...argv]);
  assert.ok(isKeyedArgv(w) && !isKeyedArgv(argv));
  assert.deepEqual(unwrapKeyedArgv(w), { argv, keys: ['DEMO_A', 'DEMO_B'], keysDir: kr.keysDir });
  assert.deepEqual(unwrapProc({ pid: 5, name: 'node.exe', argv: w }), { pid: 5, name: 'claude', argv });
  assert.deepEqual(unwrapProc({ pid: 5, name: 'pwsh.exe', argv: ['pwsh.exe'] }), { pid: 5, name: 'pwsh.exe', argv: ['pwsh.exe'] });
});

test('P444 감싸개 명령 찾기: 파일은 있음, 폴더·없는 것은 없음. Store 앱 실행 별칭(stat이 EACCES)도 찾는다', () => {
  const dir = tmp();
  try {
    fs.writeFileSync(path.join(dir, 'tool.exe'), 'x');
    assert.equal(fileExists(path.join(dir, 'tool.exe')), true);
    assert.equal(fileExists(dir), false);
    assert.equal(fileExists(path.join(dir, 'none.exe')), false);
    assert.equal(resolveCommand('tool', { PATH: dir, PATHEXT: '.EXE' }), path.join(dir, 'tool.EXE'));
    const alias = process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Microsoft', 'WindowsApps', 'pwsh.exe') : '';
    if (alias && (() => { try { fs.lstatSync(alias); return true; } catch { return false; } })()) assert.equal(resolveCommand('pwsh.exe', { PATH: path.dirname(alias), PATHEXT: '.EXE' }), alias);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('P444 어댑터(가짜 hc): 키를 안 고른 세션은 argv·env가 그대로, 고른 세션은 감싼 argv이고 env는 같다. 값은 어디에도 없고 processInfo는 claude', async () => {
  const fake = await startFakeHc();
  const dir = tmp();
  const kr = { node: process.execPath, script: KEYS_RUN_PATH, keysDir: path.join(dir, 'keys') };
  const a = new HcAdapter({ session: 'p444-unit', dataDir: null, pipe: fake.pipe, env: { PATH: 'C:\\Windows', DEMO_A: VAL }, keyRun: kr });
  a.exeDir = 'C:\\board\\hc\\bin';
  const used = [];
  a.onKeys = (i) => used.push(i);
  try {
    await a.probe(); a.startEvents();
    const argv = ['claude', '--model', 'haiku'];
    const r0 = await a.runAgent({ name: 'plain', argv, cwd: 'C:/w', env: { FOO: '1' }, kind: 'claude' });
    const r1 = await a.runAgent({ name: 'nokeys', argv, cwd: 'C:/w', env: { FOO: '1' }, kind: 'claude', keys: [] });
    const r2 = await a.runAgent({ name: 'keyed', argv, cwd: 'C:/w', env: { FOO: '1' }, kind: 'claude', keys: ['DEMO_A'] });
    const t0 = fake.terms.get(r0.address), t1 = fake.terms.get(r1.address), t2 = fake.terms.get(r2.address);
    assert.deepEqual(t0.argv, argv);
    assert.deepEqual(t1.argv, argv, 'keys:[]도 감싸지 않는다');
    assert.equal(JSON.stringify(t1.env), JSON.stringify(t0.env), 'env 바이트까지 같다');
    assert.equal(JSON.stringify(t2.env), JSON.stringify(t0.env), '고른 세션도 terminal.run env는 같다(값을 싣지 않는다)');
    assert.deepEqual(unwrapKeyedArgv(t2.argv).argv, argv);
    assert.ok(!('DEMO_A' in t2.env));
    assert.ok(!JSON.stringify([t0, t1, t2].map((t) => [t.argv, t.env, t.labels])).includes(VAL), 'argv·env·라벨에 값이 없다');
    assert.ok(Object.values(t2.labels).includes('claude'), '에이전트 종류 라벨은 claude(감싸개여도)');
    assert.deepEqual(used.map((u) => [u.keys, u.paneId]), [[['DEMO_A'], r2.address]], '감싼 세션만 알린다');
    // 되살리기·이름 검사(/claude/)가 보는 프로세스는 감싸개 안의 claude
    const info = await a.processInfo(r2.address);
    assert.ok(info.foreground_processes.length >= 1);
    for (const p of info.foreground_processes) { assert.equal(p.name, 'claude'); assert.deepEqual(p.argv.slice(0, 3), argv); }
    const info0 = await a.processInfo(r0.address);
    assert.deepEqual(info0.foreground_processes.map((p) => p.name), info.foreground_processes.map((p) => p.name));
    // 셸 작업 공간(명령 한 줄 런처): 키가 없으면 argv를 주지 않는다(hc 기본 셸)
    const ws0 = await a.createWorkspace({ cwd: 'C:/w', label: 'sh0' });
    assert.deepEqual(fake.terms.get(ws0.paneId).argv, ['pwsh.exe']);
  } finally { a.stopEvents(); await fake.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('P444 띄울 때 보관함에 없는 키: 세션은 그 키 없이 뜨고, 판은 세션과 없는 이름 묶음마다 한 번 알린다(값 없이)', async () => {
  const dir = tmp();
  try {
    const { v } = mkVault(dir);
    await v.set('DEMO_A', VAL);
    const events = [], casts = [], logs = [];
    const b = { keys: v, sessions: new Map([['s1', { sessionId: 's1', name: 'w1', paneId: 'p1' }]]), store: { addEvent: (sid, kind, data) => events.push({ sid, kind, data }) }, api: { broadcast: (k, d) => casts.push([k, d]) }, log: (m) => logs.push(m) };
    const call = (i) => Backend.prototype.keysAtLaunch.call(b, i);
    call({ keys: ['DEMO_A', 'DEMO_GONE'], paneId: 'p1' });
    await sleep(400);
    call({ keys: ['DEMO_A', 'DEMO_GONE'], paneId: 'p1' });
    await sleep(400);
    call({ keys: ['DEMO_A'], paneId: 'p1' });
    await sleep(400);
    assert.deepEqual(casts, [['keys.missing', { sessionId: 's1', name: 'w1', names: ['DEMO_GONE'] }]]);
    assert.deepEqual(events.map((e) => [e.sid, e.kind, e.data]), [['s1', 'keys_injected', { names: ['DEMO_A'], missing: ['DEMO_GONE'] }], ['s1', 'keys_injected', { names: ['DEMO_A'], missing: ['DEMO_GONE'] }], ['s1', 'keys_injected', { names: ['DEMO_A'] }]]);
    assert.ok(!JSON.stringify([events, casts, logs]).includes(VAL));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('P444 SDK 세션: 고른 키는 자식 env에만(ANTHROPIC_API_KEY·ANTHROPIC_AUTH_TOKEN도 #1070), 판의 중계기 주소는 덮지 못한다, argv에 값이 없다', () => {
  const dir = tmp();
  try {
    const host = new SdkHost({ cfg: { claudeProjects: dir }, plugin: {} }, { idleMs: 1000 });
    const s = { sessionId: 's1', name: 'w1', cwd: dir, rt: {}, settingsPath: path.join(dir, 's.json'), model: 'haiku', extraArgs: [] };
    const plan = host.planOf(s, { relayUrl: 'http://127.0.0.1:1/x', keyEnv: { DEMO_A: VAL, ANTHROPIC_API_KEY: 'DEMO_auth', ANTHROPIC_AUTH_TOKEN: 'DEMO_tok', ANTHROPIC_BASE_URL: 'http://elsewhere' } });
    assert.equal(plan.env.DEMO_A, VAL);
    assert.equal(plan.env.ANTHROPIC_API_KEY, 'DEMO_auth');
    assert.equal(plan.env.ANTHROPIC_AUTH_TOKEN, 'DEMO_tok');
    assert.equal(plan.env.ANTHROPIC_BASE_URL, 'http://127.0.0.1:1/x');
    assert.ok(!plan.args.join(' ').includes(VAL), 'argv에 값이 없다');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('P444 감싸개 실행(Windows DPAPI, 가짜 값): 고른 키는 자식 env에만, 없는 키는 빼고 뜬다, 고른 이름이 부모 env 값을 이기고, 종료 코드는 자식 것', { skip: process.platform !== 'win32' }, async () => {
  const dir = tmp();
  try {
    const kd = path.join(dir, 'keys');
    fs.mkdirSync(kd, { recursive: true });
    fs.writeFileSync(path.join(kd, 'DEMO_A.bin'), await protect(VAL));
    const child = "const e=process.env;process.stdout.write(JSON.stringify({len:(e.DEMO_A||'').length,gone:'DEMO_GONE' in e,arg:process.argv.slice(1)}));process.exit(7)";
    const r = spawnSync(process.execPath, [KEYS_RUN_PATH, '--keys-dir', kd, '--keys', 'DEMO_A,DEMO_GONE', '--', process.execPath, '-e', child, 'x y'], { encoding: 'utf8', env: { ...process.env, DEMO_A: 'parent' }, windowsHide: true, timeout: 30000 });
    assert.equal(r.status, 7, r.stderr);
    const o = JSON.parse(r.stdout);
    assert.equal(o.len, VAL.length);
    assert.equal(o.gone, false);
    assert.deepEqual(o.arg, ['x y']);
    assert.ok(!r.stdout.includes(VAL) && !r.stderr.includes(VAL));
    // 없는 명령은 127
    const r2 = spawnSync(process.execPath, [KEYS_RUN_PATH, '--keys-dir', kd, '--keys', 'DEMO_A', '--', 'p444-no-such-command'], { encoding: 'utf8', windowsHide: true, timeout: 30000 });
    assert.equal(r2.status, 127);
    assert.ok(!r2.stderr.includes(VAL));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
