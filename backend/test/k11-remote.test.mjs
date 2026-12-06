// k11-remote: 사람 명령 atrium spawn --machine(child --machine과 같은 검사·판 언어 오류, 종류 기본 agy)과
//   원격 AGY 상태 줄의 원격 사용자 설정(--user-settings ~/.gemini/antigravity-cli/settings.json, 이 PC usage.mjs agyStatusLine과 같은 규칙)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { EventEmitter } from 'node:events';
import { Store } from '../src/store.mjs';
import { deriveState } from '../src/state.mjs';
import { DeliveryQueue } from '../src/delivery.mjs';
import { Branch } from '../src/branch.mjs';
import { Backend } from '../src/backend.mjs';
import { cliLayout, remoteStatusLine, remoteAgySettings, agyStatusLineOf } from '../src/remote/cli-remote.mjs';
import { remoteHarnessLaunch } from '../src/remote/board.mjs';
import { probeLine, parseProbe, PROBE_MARK } from '../src/remote/ssh.mjs';
import { TEXTS as HUMAN } from '../src/texts/human-cli.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const tmp = (p) => fs.mkdtempSync(path.join(os.tmpdir(), p));
const HOME = '/home/u';
const SESSION = 'atrium-dev-k11test';
const layout = cliLayout(HOME, SESSION);
const FILE = '/home/u/.gemini/antigravity-cli/settings.json';

test('k11 원격 상태 줄: 사용자 설정이 없으면 --user-settings를 붙이고 전처럼 AGY 기본 줄 위에 쌓는다(판 줄 없음)', () => {
  assert.equal(remoteAgySettings(HOME), FILE);
  assert.equal(remoteAgySettings('/home/u/'), FILE);
  assert.equal(remoteAgySettings(null), null);
  const sl = remoteStatusLine(layout, { home: HOME });
  assert.equal(sl.command, `${layout.node} ${layout.statusline} agy --user-settings ${FILE} --default none`);
  assert.equal(sl.stack_with_default, true);
  // 원격 홈을 모르면 예전 그대로
  assert.deepEqual(remoteStatusLine(layout), { type: 'command', enabled: true, command: `${layout.node} ${layout.statusline} agy --default none`, stack_with_default: true });
});

test('k11 원격 상태 줄: 원격 사용자 설정에 명령이 있으면 그 줄만(쌓지 않음, --default 없음), 다른 칸은 둔다. 끈 상태 줄은 띄우지 않는다', () => {
  const sl = remoteStatusLine(layout, { home: HOME, settingsLine: { type: 'command', command: '~/bin/my-line.sh', padding: 1 } });
  assert.equal(sl.command, `${layout.node} ${layout.statusline} agy --user-settings ${FILE}`);
  assert.equal(sl.stack_with_default, undefined);
  assert.equal(sl.padding, 1);
  assert.equal(remoteStatusLine(layout, { home: HOME, settingsLine: { enabled: false, command: 'x' } }), null);
  // 판의 상태 줄 명령이 사용자 설정에 들어 있으면 사용자 명령으로 보지 않는다(다시 부르지 않는다)
  const self = remoteStatusLine(layout, { home: HOME, settingsLine: { command: 'node /x/atrium-statusline.mjs agy' } });
  assert.equal(self.stack_with_default, true);
  assert.match(self.command, /--default none$/);
});

test('k11 원격 상태 줄: 호출자 --settings의 사용자 명령은 --user-cmd-b64로(원격 설정보다 먼저)', () => {
  const sl = remoteStatusLine(layout, { home: HOME, userLine: { command: 'echo hi' }, settingsLine: { command: 'other' } });
  assert.equal(sl.command, `${layout.node} ${layout.statusline} agy --user-cmd-b64 ${Buffer.from('echo hi').toString('base64')}`);
  assert.equal(sl.stack_with_default, undefined);
  assert.equal(remoteStatusLine(layout, { home: HOME, userLine: { enabled: false } }), null);
});

test('k11 원격 상태 줄: 홈에 공백·작은따옴표·$가 있어도 원격 sh가 한 인자로 읽는다(작은따옴표)', { skip: !shPath() && 'sh 없음' }, () => {
  const home = "/home/a b/it's $x";
  const L = cliLayout(home, SESSION);
  const sl = remoteStatusLine(L, { home });
  const out = execFileSync(shPath(), ['-c', `printf '%s\\n' ${sl.command.replace(/ agy /, ' ')}`], { encoding: 'utf8' }).trim().split('\n');
  assert.deepEqual(out, [L.node, L.statusline, '--user-settings', `${home}/.gemini/antigravity-cli/settings.json`, '--default', 'none']);
});

test('k11 연결 시험: 원격 AGY 사용자 설정을 읽어 statusLine을 판에 둔다(없으면 null)', { skip: !shPath() && 'sh 없음' }, () => {
  const home = tmp('mtask-k11home-');
  const run = () => spawnSync(shPath(), ['-c', probeLine('.atrium-remote/' + SESSION)], { encoding: 'utf8', env: { ...process.env, HOME: home, SHELL: shPath() } }).stdout;
  let p = parseProbe(run());
  assert.equal(p.agySettings, null, '파일이 없으면 줄이 없다');
  assert.equal(agyStatusLineOf(p.agySettings), null);
  fs.mkdirSync(path.join(home, '.gemini', 'antigravity-cli'), { recursive: true });
  fs.writeFileSync(path.join(home, '.gemini', 'antigravity-cli', 'settings.json'), JSON.stringify({ statusLine: { type: 'command', command: "sh -c 'echo 한글 $X'" }, other: 1 }, null, 2));
  const out = run();
  assert.ok(out.includes(PROBE_MARK));
  p = parseProbe(out);
  assert.deepEqual(agyStatusLineOf(p.agySettings), { type: 'command', command: "sh -c 'echo 한글 $X'" });
  assert.equal(agyStatusLineOf('not base64 json'), null);
});

test('k11 원격 띄울 값: 원격 판이 준비된 기계면 --settings statusLine에 원격 사용자 설정이 붙는다', () => {
  const sid = crypto.randomUUID();
  const s = { sessionId: sid, kind: 'agy', lang: 'en', paneId: 'box-1/t3', workspaceKey: 'box-1:/home/u/x', harnessPlan: { model: null, args: [] } };
  const mk = (extra) => ({ machines: { launchCtx: () => ({ layout, port: 41234, home: HOME, ...extra }) }, cfg: { terminalSession: SESSION }, boardLang: () => 'en' });
  let hl = remoteHarnessLaunch(s, mk({ agyStatusLine: null }));
  let st = JSON.parse(hl.args[hl.args.indexOf('--settings') + 1]).statusLine;
  assert.equal(st.command, `${layout.node} ${layout.statusline} agy --user-settings ${FILE} --default none`);
  assert.equal(st.stack_with_default, true);
  hl = remoteHarnessLaunch(s, mk({ agyStatusLine: { command: '~/line.sh' } }));
  st = JSON.parse(hl.args[hl.args.indexOf('--settings') + 1]).statusLine;
  assert.equal(st.command, `${layout.node} ${layout.statusline} agy --user-settings ${FILE}`);
  assert.equal(st.stack_with_default, undefined);
});

test('k11 상태 줄 명령: --user-settings 파일의 사용자 명령을 돌려 그 출력을 낸다(파일이 없으면 --default none으로 아무것도 쓰지 않는다)', () => {
  const dir = tmp('mtask-k11sl-');
  const f = path.join(dir, 'settings.json');
  const script = path.join(HERE, '..', 'bin', 'atrium-statusline.mjs');
  const env = { ...process.env, ATRIUM_PORT: '', ATRIUM_PORT_FILE: '', ATRIUM_SESSION_ID: '', ATRIUM_SESSION_TOKEN: '', ATRIUM_DATA_DIR: '' };
  const call = () => spawnSync(process.execPath, [script, 'agy', '--user-settings', f, '--default', 'none'], { input: '{}', encoding: 'utf8', env }).stdout;
  assert.equal(call(), '');
  fs.writeFileSync(f, JSON.stringify({ statusLine: { type: 'command', command: `"${process.execPath}" -e "process.stdout.write('MYLINE')"` } }));
  assert.equal(call(), 'MYLINE');
});

test('k11 사람 명령 도움말: spawn --machine 줄이 두 언어 모두 있다', () => {
  for (const lang of ['en', 'ko']) {
    const help = typeof HUMAN[lang].help === 'function' ? HUMAN[lang].help({ features: '' }) : HUMAN[lang].help;
    assert.match(help, /spawn --machine <[^>]+> \[--cwd '<[^>]+>'\]/, lang);
    assert.match(HUMAN[lang].spawned({ name: 'a', kind: 'agy', sessionId: 'x', paneId: 'box/t1', argv: 'agy', needsTrust: null, machine: 'box' }), /box/);
  }
});

function shPath() {
  for (const p of ['/bin/sh', 'C:/Program Files/Git/usr/bin/sh.exe']) if (fs.existsSync(p)) return p;
  return null;
}

// --- 사람 명령 spawn --machine의 판 쪽 검사(p453.test.mjs board()를 줄인 것) ---
async function board({ on = true, list = [{ name: 'box', connected: true }] } = {}) {
  const store = new Store(path.join(tmp('mtask-k11db-'), 'board.db'));
  const cfg = { profile: 'dev', terminalSession: SESSION, port: 0, dataDir: tmp('mtask-k11data-'), sessionsDir: tmp('mtask-k11s-'), inputQuietMs: 3000, submitConfirmMs: 3000, deliveryMaxWaitMs: 60000, submitRetries: 0 };
  const byName = (n) => list.find((m) => m.name === n) || null;
  const b = {
    cfg, apiToken: 't', store, sessions: new Map(), bus: new EventEmitter(), killing: new Set(), spawned: [],
    api: { broadcast: () => {} }, log: () => {}, requireTerminal: () => {}, boardLang: () => 'en',
    adapter: { backend: 'hc', connected: true, readScreen: async () => '', machineConnected: (n) => !!(byName(n) && byName(n).connected) },
    machines: { on_: on, session: SESSION, list: () => list.map((m) => ({ name: m.name, target: m.name, addedAt: 1 })), get: (n) => (byName(n) ? { name: n, target: n } : null), stateOf: (n) => (!on ? 'off' : byName(n) && byName(n).connected ? 'connected' : (byName(n) && byName(n).state) || 'offline'), homeOf: () => HOME, reposOf: () => [] },
    summary: (s) => ({ state: deriveState(s.rt).state, ask: null, error: null }),
    broadcastSession() {},
  };
  b.queue = new DeliveryQueue({ store, cfg, view: () => ({ closed: true }), send: async () => {} });
  b.branch = new Branch(b, { readyWaitMs: 30, submitWaitMs: 10, noticeBatchMs: 20 });
  return b;
}
const spawnErr = (b, p) => Backend.prototype.spawnOnMachine.call(b, p).then(() => null, (e) => e);

test('k11 불변식: atrium spawn --machine(via cli)은 child --machine과 같은 판 언어 오류로 막는다(꺼짐·모르는 기계·끊김·원격 경로)', async () => {
  for (const lang of ['ko', 'en']) {
    const off = await board({ on: false });
    const L = (b) => { b.boardLang = () => lang; b.features = { settings: { get: () => ({ language: lang }) } }; return b; };
    let e = await spawnErr(L(off), { machine: 'box', via: 'cli', cwd: '~' });
    assert.equal(e.code, 'unavailable');
    assert.match(e.message, lang === 'ko' ? /^원격이 꺼져 있어 --machine을 쓸 수 없습니다/ : /^Remote machines are off/);
    const on = L(await board({ list: [{ name: 'box', connected: true }, { name: 'nas', connected: false, state: 'reconnecting' }] }));
    e = await spawnErr(on, { machine: 'zzz', via: 'cli', cwd: '~' });
    assert.equal(e.code, 'bad_request');
    assert.match(e.message, lang === 'ko' ? /모르는 원격 기계입니다: zzz\. 등록된 기계: box, nas/ : /Unknown remote machine: zzz\. Registered machines: box, nas/);
    e = await spawnErr(on, { machine: 'nas', via: 'cli', cwd: '~' });
    assert.equal(e.code, 'unreachable');
    e = await spawnErr(on, { machine: 'box', via: 'cli', cwd: 'rel/x' });
    assert.equal(e.code, 'bad_request');
    assert.match(e.message, lang === 'ko' ? /--cwd는 그 기계의 경로여야 합니다/ : /--cwd must be a path on that machine/);
    e = await spawnErr(on, { machine: 'box', via: 'cli', cwd: 'C:\\Users\\x' });
    assert.match(e.message, lang === 'ko' ? /--cwd는 그 기계의 경로여야 합니다/ : /--cwd must be a path on that machine/);
  }
});

test('k11: 종류·런처 없이 원격에 띄우면 AGY(child --machine과 같다). --kind claude는 전처럼 원격 종류 오류', async () => {
  const b = await board();
  b.features = { settings: { get: () => ({ language: 'en' }) } };
  b.ensureWorkspace = () => { throw Object.assign(new Error('stop here'), { code: 'stop_here' }); }; // 종류 검사를 지나 상자를 만들려는 데서 멈춘다
  let e = await spawnErr(b, { machine: 'box', via: 'cli', cwd: '~' });
  assert.equal(e && e.code, 'stop_here', String(e && e.message));
  e = await spawnErr(b, { machine: 'box', via: 'cli', cwd: '~', kind: 'claude' });
  assert.equal(e.code, 'bad_request');
  assert.match(e.message, /only AGY sessions run on remote machines/);
});
