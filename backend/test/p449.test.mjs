// P449: 원격 기계 세션이 판과 말한다(원격 앞문 + ssh -R + 원격 node·atrium). 불변식:
//   앞문은 그 기계의 판 세션·원격 세션 토큰·허용 동사만 받는다(prompt·read는 이어진 세션에만), 주 포트 토큰은 앞문에서, 원격 토큰은 주 포트에서 맞지 않는다,
//   원격 요청은 판 주 포트의 isLocalProcess·onHttp를 지나지 않는다(따로 선 리스너), 원격 env에 판 API 토큰·세션 토큰·키·이 PC 경로가 없다,
//   스위치를 끄면 -R 통로와 앞문이 닫힌다, 스위치가 꺼져 있으면 ssh·앞문이 없고 원격 띄울 값은 P447 그대로다, 한국어 판이면 원격 안내문이 한국어로 답하라고 한다
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { EventEmitter } from 'node:events';
import { Branch } from '../src/branch.mjs';
import { RemoteFront, RevTunnel, revTunnelArgs, remoteToken, REMOTE_OPS, REMOTE_VERBS, LINKED_OPS } from '../src/remote/front.mjs';
import { NODE_LINUX_PIN, cliLayout, cliFiles, filesStamp, safeRel, remoteBoardEnv, remoteBoardEnvOnly, REMOTE_BOARD_ENV_KEYS, writeRemoteToken, installRemoteNode, remoteStatusLine } from '../src/remote/cli-remote.mjs';
import { remoteHarnessLaunch, remoteGuideText, remoteCliBundle } from '../src/remote/board.mjs';
import { RemoteMachines } from '../src/remote/manager.mjs';
import { MachineRouter } from '../src/remote/router.mjs';
import { RemoteHcAdapter } from '../src/remote/adapter.mjs';
import { PROBE_MARK } from '../src/remote/ssh.mjs';
import { HC_LINUX_PIN } from '../src/remote/hc-remote.mjs';
import { VERB_OP } from '../src/orchestration.mjs';
import { harnessPrompt } from '../src/harness.mjs';
import { startFakeHc } from './fake-hc.mjs';
import { WorkUnits } from '../src/work-units.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BACKEND = path.join(HERE, '..');
const HOME = '/home/u';
const SESSION = 'atrium-dev-p449';
const API = 'api-token-for-test';
const SID = { remote: '11111111-1111-4111-8111-111111111111', parent: '22222222-2222-4222-8222-222222222222', other: '33333333-3333-4333-8333-333333333333', local: '44444444-4444-4444-8444-444444444444', peer: '55555555-5555-4555-8555-555555555555', otherBox: '66666666-6666-4666-8666-666666666666' };

// 흉내 판: Branch의 인증·거절·HTTP 길만 쓴다(dispatch는 요청 이름을 돌려준다)
function fakeBranch() {
  const sess = (id, name, extra = {}) => ({ sessionId: id, name, agentName: name, kind: 'agy', origin: 'board', lang: 'ko', paneId: 't1', workspaceKey: 'C:/w', ...extra });
  const sessions = new Map([
    [SID.remote, sess(SID.remote, 'ra', { paneId: 'box-1/t3', workspaceKey: 'box-1:/home/u/x' })],
    [SID.otherBox, sess(SID.otherBox, 'rb', { paneId: 'box-2/t3', workspaceKey: 'box-2:/home/u/x' })],
    [SID.parent, sess(SID.parent, 'lead', { kind: 'claude' })],
    [SID.peer, sess(SID.peer, 'mate', { kind: 'claude' })],
    [SID.other, sess(SID.other, 'stranger', { kind: 'claude' })],
    [SID.local, sess(SID.local, 'worker', { kind: 'claude' })],
  ]);
  const events = [];
  const br = Object.create(Branch.prototype);
  br.b = { apiToken: API, sessions, cfg: { terminalSession: SESSION, port: 48147 }, store: { addEvent: (...a) => events.push(a), links: () => [] }, log: () => {}, features: null };
  br.relIndex = () => ({ workParentOf: (id) => (id === SID.remote ? SID.parent : null), peersOf: (id) => (id === SID.remote ? [{ id: SID.peer }] : []) });
  br.verbs = { target: (s, name) => { const n = String(name || '').replace(/^@/, ''); const x = [...sessions.values()].find((v) => v.name === n); if (!x) throw Object.assign(new Error('no such'), { code: 'not_found' }); return x; } };
  br.dispatched = [];
  br.dispatch = async (op, s, body) => { br.dispatched.push({ op, sid: s.sessionId, body }); return { op }; };
  br.refusalOf = () => null;
  br.permFor = () => ({ allowed: null });
  return { br, sessions, events };
}
const remoteHeaders = (sid, token) => ({ 'x-mt-session': sid, authorization: `Bearer ${token}` });

test('P449 원격 세션 토큰: 주 포트 토큰과 다르고, 앞문은 그 기계의 판 세션·원격 토큰만 받는다', () => {
  const { br, sessions } = fakeBranch();
  const rt = br.remoteToken(SID.remote), mt = br.token(SID.remote);
  assert.equal(rt, remoteToken(API, SID.remote));
  assert.notEqual(rt, mt, '원격 토큰과 주 포트 토큰은 다른 HMAC');
  assert.ok(!rt.includes(API) && !mt.includes(API));
  assert.ok(br.remoteAuth(remoteHeaders(SID.remote, rt), 'me', 'box-1').s, '맞는 원격 토큰·기계');
  assert.equal(br.remoteAuth(remoteHeaders(SID.remote, mt), 'me', 'box-1').status, 401, '주 포트 토큰은 앞문에서 맞지 않는다');
  assert.equal(br.remoteAuth(remoteHeaders(SID.remote, rt), 'me', 'box-2').error.code, 'wrong_machine', '다른 기계의 앞문');
  assert.equal(br.remoteAuth(remoteHeaders(SID.local, br.remoteToken(SID.local)), 'me', 'box-1').error.code, 'wrong_machine', '이 PC 세션은 앞문으로 못 온다');
  assert.equal(br.remoteAuth(remoteHeaders('nope', rt), 'me', 'box-1').status, 404);
  sessions.get(SID.remote).closedAt = Date.now();
  assert.equal(br.remoteAuth(remoteHeaders(SID.remote, rt), 'me', 'box-1').status, 404, '닫힌 세션');
});

test('P449 주 포트는 원격 기계 세션을 받지 않는다(맞는 주 포트 토큰이어도), 이 PC 세션은 그대로', () => {
  const { br } = fakeBranch();
  const r = br.auth(remoteHeaders(SID.remote, br.token(SID.remote)), 'me');
  assert.equal(r.status, 403);
  assert.equal(r.error.code, 'remote_session');
  assert.equal(br.auth(remoteHeaders(SID.remote, br.remoteToken(SID.remote)), 'me').status, 401, '원격 토큰은 주 포트에서 맞지 않는다');
  assert.ok(br.auth(remoteHeaders(SID.local, br.token(SID.local)), 'me').s, '이 PC 세션은 지금과 같다');
});

test('P449 허용 동사: me·done·item·ask·prompt·inbox·cancel·read·know·guide(+perm·usage-report)만, 나머지는 거절 글과 함께', () => {
  const { br, sessions } = fakeBranch();
  const s = sessions.get(SID.remote);
  for (const op of REMOTE_OPS) if (!LINKED_OPS.includes(op)) assert.equal(br.remoteRefusalOf(s, op, {}, 'box-1'), null, op);
  const refused = ['child', 'children', 'kill', 'wait', 'wake', 'revive', 'fork', 'relate', 'models', 'plan', 'schedule', 'docs', 'todo', 'answer', 'merge', 'log', 'news', 'turn', 'usage'];
  for (const op of refused) {
    const r = br.remoteRefusalOf(s, op, {}, 'box-1');
    assert.ok(r, op);
    assert.equal(r.code, 'not_permitted');
    assert.equal(r.scope, 'remote');
    assert.match(r.message, /원격 기계 box-1/);
  }
  // 모든 판 동사 가운데 원격 허용 목록 밖은 모두 거절(새 동사가 생겨도 기본 거절)
  for (const [verb, op] of Object.entries(VERB_OP)) if (!REMOTE_VERBS.includes(verb)) assert.ok(br.remoteRefusalOf(s, op, {}, 'box-1'), verb);
  assert.ok(!REMOTE_OPS.some((op) => ['child', 'kill', 'wake', 'revive', 'fork'].includes(op)), '세션 띄우기·끄기·깨우기 없음');
});

test('P449 prompt·read는 부모·동료·역할 연결에만', () => {
  const { br, sessions } = fakeBranch();
  const s = sessions.get(SID.remote);
  for (const op of LINKED_OPS) {
    assert.equal(br.remoteRefusalOf(s, op, { name: 'lead' }, 'box-1'), null, `${op} 부모`);
    assert.equal(br.remoteRefusalOf(s, op, { name: '@mate' }, 'box-1'), null, `${op} 동료`);
    const r = br.remoteRefusalOf(s, op, { name: 'stranger' }, 'box-1');
    assert.equal(r && r.reason, 'target', `${op} 이어지지 않은 세션`);
    assert.equal(br.remoteRefusalOf(s, op, { name: 'nobody' }, 'box-1'), null, '없는 이름은 그 동사가 답한다');
  }
  br.b.store.links = () => [{ from: SID.other, to: SID.remote, role: 'reviewer', removedAt: null }];
  assert.equal(br.remoteRefusalOf(s, 'prompt', { name: 'stranger' }, 'box-1'), null, '역할 연결');
});

const post = (port, p, headers = {}, body = '{}', method = 'POST') => new Promise((resolve, reject) => {
  const req = http.request({ host: '127.0.0.1', port, path: p, method, headers: { 'content-type': 'application/json', ...headers } }, (res) => { let b = ''; res.on('data', (d) => (b += d)); res.on('end', () => resolve({ status: res.statusCode, body: b ? (() => { try { return JSON.parse(b); } catch { return b; } })() : null })); });
  req.on('error', reject); req.end(method === 'POST' ? body : undefined);
});

test('P449 앞문(따로 선 리스너): 맞는 원격 요청만 dispatch, 판 API·웹·WebSocket·브라우저 요청은 없다', async () => {
  const { br } = fakeBranch();
  const front = new RemoteFront({ machine: 'box-1', handle: (req, res) => br.handleHttp(req, res, { machine: 'box-1' }) });
  const port = await front.listen();
  try {
    assert.notEqual(port, br.b.cfg.port, '판 주 포트가 아니다');
    const rt = br.remoteToken(SID.remote);
    const ok = await post(port, '/branch/me', remoteHeaders(SID.remote, rt));
    assert.equal(ok.status, 200);
    assert.deepEqual(ok.body.result, { op: 'me' });
    // Host가 이 앞문 포트라 isLocalProcess(주 포트 번호)는 지나지 못하는 요청인데 받았다 = 앞문은 isLocalProcess를 부르지 않는다
    const child = await post(port, '/branch/child', remoteHeaders(SID.remote, rt), JSON.stringify({ name: 'x' }));
    assert.equal(child.status, 403);
    assert.equal(child.body.error.code, 'not_permitted');
    assert.equal((await post(port, '/branch/me', remoteHeaders(SID.remote, br.token(SID.remote)))).status, 401, '주 포트 토큰');
    assert.equal((await post(port, '/branch/me', { ...remoteHeaders(SID.remote, rt), origin: 'http://evil' })).status, 403, '브라우저(Origin)');
    for (const p of ['/api', '/hooks/claude', '/web/pair', '/health', '/']) assert.equal((await post(port, p, remoteHeaders(SID.remote, rt))).status, 404, p);
    assert.equal((await post(port, '/branch/me', remoteHeaders(SID.remote, rt), '', 'GET')).status, 403, 'GET');
    assert.deepEqual(br.dispatched.map((d) => d.op), ['me'], '거절된 것은 dispatch에 닿지 않는다');
  } finally { front.close(); }
  assert.equal(front.view().state, 'closed');
  // 소스 불변식: 앞문은 판 주 포트의 길(isLocalProcess·onHttp·판 API·웹)을 부르지 않는다
  const src = fs.readFileSync(path.join(BACKEND, 'src', 'remote', 'front.mjs'), 'utf8').split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');
  for (const bad of ['isLocalProcess', 'local-req', 'onHttp', 'web.mjs', 'handleUpgrade', 'apiToken']) assert.ok(!src.includes(bad), bad);
});

test('P449 -R 통로: 양쪽 127.0.0.1, 앞문 포트로만(판 주 포트로 가지 않는다), 포워딩 실패면 끝', () => {
  const a = revTunnelArgs('box', 41234, 50555);
  const i = a.indexOf('-R');
  assert.equal(a[i + 1], '127.0.0.1:41234:127.0.0.1:50555');
  assert.ok(!a.includes('-L') && !a.includes('-D'));
  assert.ok(a.join(' ').includes('ExitOnForwardFailure=yes'));
  assert.ok(a.join(' ').includes('BatchMode=yes'));
  assert.deepEqual(a.slice(-2), ['--', 'box']);
});

// 흉내 ssh(원격 셸 대신 줄을 보고 답한다)
function fakeRun() {
  const calls = [];
  const run = async (target, line, o = {}) => {
    calls.push({ line, input: o.input ? Buffer.from(o.input).toString('utf8').slice(0, 2000) : null });
    if (line.includes(PROBE_MARK)) return { code: 0, out: `os=Linux\narch=x86_64\ncpus=4\ncpu=x\nhome=${HOME}\nagy=${HOME}/.local/bin/agy\nhc=herdr-core ${HC_LINUX_PIN.version}\n${PROBE_MARK}\nPATH=/usr/bin\0HOME=${HOME}\0`, err: '' };
    if (line.includes('cli.stamp') && line.includes('node=')) return { code: 0, out: `node=v${NODE_LINUX_PIN.version}\n`, err: '' };
    return { code: 0, out: '{"running":true}\n', err: '' };
  };
  return { run, calls };
}
const memStore = () => { const m = new Map(); return { getMeta: (k) => m.get(k), setMeta: (k, v) => m.set(k, v) }; };
class FakeTunnel extends EventEmitter { constructor(o = {}) { super(); this.o = o; this.state = 'idle'; } start() { this.state = 'up'; this.emit('state', this.view()); } stop() { this.state = 'stopped'; this.emit('state', this.view()); } kick() {} view() { return { state: this.state, port: 1, pid: 2, remotePort: this.o.remotePort, localPort: this.o.localPort }; } }
class FakeAdapter extends EventEmitter { constructor() { super(); this.connected = true; } startEvents() {} stopEvents() {} async snapshot() { return { workspaces: [], panes: [] }; } async listAgents() { return []; } }
function machinesFor({ enabled = true } = {}) {
  const fr = fakeRun();
  const router = new MachineRouter(new FakeAdapter());
  const fronts = [], backs = [];
  const mg = new RemoteMachines({
    store: memStore(), router, session: SESSION, dataDir: null, enabled: () => enabled, run: fr.run,
    makeTunnel: () => new FakeTunnel(), makeAdapter: () => new FakeAdapter(),
    cli: { bundle: () => ({ 'bin/atrium-child.mjs': '// x' }), guides: (m) => ({ en: 'g ' + m, ko: 'g ' + m }), makeFront: (m) => { const f = new RemoteFront({ machine: m, handle: () => false }); fronts.push(f); return f; } },
    makeBackTunnel: (o) => { const t = new FakeTunnel(o); backs.push(t); return t; },
  });
  mg.store.setMeta('remoteMachines', [{ name: 'box-1', target: 'box', addedAt: 1 }]);
  return { mg, fr, fronts, backs, router };
}
const until = async (fn, ms = 2000) => { const t0 = Date.now(); while (!fn()) { if (Date.now() - t0 > ms) throw new Error('timeout'); await new Promise((r) => setTimeout(r, 10)); } };

test('P449 기계 잇기: 원격 atrium을 올리고 앞문을 연 뒤 -R이 그 앞문 포트로, 스위치를 끄면 앞문과 -R이 닫힌다', async () => {
  const { mg, fr, fronts, backs } = machinesFor();
  mg.start();
  await mg.connect('box-1');
  await until(() => backs.length === 1);
  const front = fronts[0], back = backs[0];
  assert.equal(front.view().state, 'listening');
  assert.equal(back.o.localPort, front.port, '-R은 앞문 포트로');
  assert.notEqual(back.o.localPort, 48147);
  assert.equal(back.state, 'up');
  const row = mg.view()[0];
  assert.equal(row.cli.state, 'ready');
  assert.equal(row.cli.node, NODE_LINUX_PIN.version);
  assert.equal(row.cli.port, back.o.remotePort);
  assert.equal(row.front.port, front.port);
  const ctx = mg.launchCtx('box-1');
  assert.equal(ctx.port, back.o.remotePort);
  assert.equal(ctx.layout.dir, `${HOME}/.atrium-remote/${SESSION}`);
  // 원격 포트는 판 기록에 남아 다시 이어도 같다
  assert.equal(mg.store.getMeta('remoteMachinePorts')['box-1'], back.o.remotePort);
  // 올린 것: 원격 판 폴더 안, 포트 파일. 시스템·dotfile·~/.local/bin은 건드리지 않는다
  const all = fr.calls.map((c) => c.line).join('\n');
  assert.ok(all.includes('cli.stamp') && all.includes('/port'));
  assert.ok(!/\.bashrc|\.profile|\.local\/bin\/|sudo|apt|systemctl/.test(all.replace(/\$HOME\/\.local\/bin\/agy|command -v agy/g, '')), '시스템·dotfile을 건드리지 않는다');
  mg.setEnabled(false);
  assert.equal(front.view().state, 'closed', '스위치를 끄면 앞문을 닫는다');
  assert.equal(back.state, 'stopped', '스위치를 끄면 -R을 닫는다');
  assert.equal(mg.launchCtx('box-1'), null);
  mg.stop();
});

test('P449 스위치 꺼짐: ssh·앞문·-R이 없고 원격 띄울 값은 P447 그대로(판 env·안내 폴더·상태 줄 없음)', async () => {
  const { mg, fr, fronts, backs } = machinesFor({ enabled: false });
  mg.start();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(fr.calls.length, 0);
  assert.equal(fronts.length + backs.length, 0);
  assert.equal(mg.launchCtx('box-1'), null);
  const s = { sessionId: SID.remote, kind: 'agy', paneId: 'box-1/t3', workspaceKey: 'box-1:/home/u/x', harnessPlan: { model: null, args: [] } };
  const off = remoteHarnessLaunch(s, { machines: mg, cfg: { terminalSession: SESSION }, boardLang: () => 'ko' });
  const p447 = remoteHarnessLaunch(s);
  assert.deepEqual(off, p447);
  assert.deepEqual(off.env, (process.env.FORCE_HYPERLINK != null ? {} : { FORCE_HYPERLINK: '0' })); // k13: AGY 하네스 env만
  assert.deepEqual(off.pathFirst, []);
  assert.ok(!off.args.includes('--add-dir'));
  assert.ok(!off.args.join(' ').includes('statusLine'));
});

test('P449 원격 env: 원격 판 명령 값만(판 API 토큰·세션 토큰·키·이 PC 경로 없음), PATH 앞 원격 bin, 안내 폴더·원격 node 상태 줄', async () => {
  const layout = cliLayout(HOME, SESSION);
  const b = { machines: { launchCtx: () => ({ layout, port: 41234 }) }, cfg: { terminalSession: SESSION }, boardLang: () => 'en' };
  const s = { sessionId: SID.remote, kind: 'agy', lang: 'ko', paneId: 'box-1/t3', workspaceKey: 'box-1:/home/u/x', harnessPlan: { model: null, args: [] } };
  const hl = remoteHarnessLaunch(s, b);
  assert.deepEqual(Object.keys(hl.env).sort(), [...REMOTE_BOARD_ENV_KEYS, ...Object.keys((process.env.FORCE_HYPERLINK != null ? {} : { FORCE_HYPERLINK: '0' }))].sort()); // k13: AGY 하네스 env(FORCE_HYPERLINK)도 원격으로
  for (const [k, v] of Object.entries(hl.env)) { assert.ok(!/TOKEN|KEY|SECRET/i.test(k), k); assert.ok(!/\\|^[A-Za-z]:/.test(v), `${k}=${v}`); assert.ok(!v.includes(API)); }
  assert.equal(hl.env.ATRIUM_DATA_DIR, layout.dir);
  assert.equal(hl.env.ATRIUM_PORT, '41234');
  assert.equal(hl.env.ATRIUM_PORT_FILE, `${layout.dir}/port`);
  assert.equal(hl.env.ATRIUM_LANG, 'ko');
  assert.deepEqual(hl.pathFirst, [`${layout.dir}/atrium-bin`]);
  assert.deepEqual(hl.files, [], '이 PC에 파일을 쓰지 않는다');
  const i = hl.args.indexOf('--add-dir');
  assert.equal(hl.args[i + 1], `${layout.dir}/harness/agy/ko`, '세션 언어의 원격 안내 폴더');
  const settings = JSON.parse(hl.args[hl.args.indexOf('--settings') + 1]);
  assert.equal(settings.statusLine.command, `${layout.node} ${layout.statusline} agy --default none`);
  assert.equal(settings.statusLine.stack_with_default, true);
  assert.deepEqual(remoteStatusLine(layout), settings.statusLine);
  // 원격 어댑터가 실제로 hc에 넘기는 env: 원격 로그인 env + 원격 판 값 + PATH 앞 원격 bin. 이 PC 판의 env(ATRIUM_DATA_DIR이 Windows 경로)는 통째로 버린다
  const fake = await startFakeHc();
  const a = new RemoteHcAdapter({ machine: 'box-1', session: SESSION, endpoint: fake.pipe, loginEnv: { PATH: '/usr/bin', HOME }, agyPath: `${HOME}/.local/bin/agy` });
  try {
    await a.probe();
    const r = await a.runAgent({ name: 'ra', argv: [`${HOME}/.local/bin/agy`], cwd: '/home/u/x', env: { ...hl.env, ATRIUM_SESSION_TOKEN: 'leak', USERPROFILE: 'C:\\Users\\x' }, pathFirst: [...hl.pathFirst, 'C:\\board\\bin'], kind: 'agy' });
    const t = fake.terms.get(r.address);
    assert.equal(t.env.ATRIUM_SESSION_ID, SID.remote);
    assert.equal(t.env.PATH, `${layout.dir}/atrium-bin:/usr/bin`);
    assert.ok(!('ATRIUM_SESSION_TOKEN' in t.env) && !('USERPROFILE' in t.env));
    const local = await a.runAgent({ name: 'rb', argv: ['x'], cwd: '/home/u/x', env: { ATRIUM_DATA_DIR: 'C:\\Users\\x\\atrium', ATRIUM_PORT: '47800', ATRIUM_SESSION_ID: 'y' }, pathFirst: [], kind: 'agy' });
    const t2 = fake.terms.get(local.address);
    assert.ok(!Object.keys(t2.env).some((k) => k.startsWith('ATRIUM_')), '이 PC 판 env는 원격으로 가지 않는다');
  } finally { await fake.close(); }
  assert.deepEqual(remoteBoardEnvOnly({ ATRIUM_PORT: '1' }), {}, '원격용으로 지은 env가 아니면 버린다');
});

test('P449 원격 세션 토큰은 표준 입력으로(명령 줄에 없다), 600 파일·700 폴더', async () => {
  const fr = fakeRun();
  await writeRemoteToken({ target: 'box', home: HOME, session: SESSION, sessionId: SID.remote, token: 'secret-token-value', run: fr.run });
  const c = fr.calls[0];
  assert.ok(!c.line.includes('secret-token-value'));
  assert.equal(c.input, 'secret-token-value');
  assert.match(c.line, /umask 077/);
  assert.match(c.line, /chmod 700/);
  assert.ok(c.line.includes(`/.atrium-remote/${SESSION}`) && c.line.includes(`/sessions/${SID.remote}.token`));
  await assert.rejects(() => writeRemoteToken({ target: 'box', home: HOME, session: SESSION, sessionId: '../x', token: 't', run: fr.run }));
});

test('P449 원격 node: 고정 버전·SHA-256을 원격에서도 맞추고 판 폴더 안에만 둔다', async () => {
  assert.match(NODE_LINUX_PIN.sha256, /^[0-9a-f]{64}$/);
  assert.ok(NODE_LINUX_PIN.url.startsWith('https://nodejs.org/dist/v'));
  const major = (v) => Number(String(v).replace(/^v/, '').split('.')[0]);
  assert.equal(major(NODE_LINUX_PIN.version), major(process.version) >= 24 ? 24 : major(NODE_LINUX_PIN.version), '판 node와 같은 큰 버전(24)');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'p449-'));
  const tar = path.join(tmp, 'n.tgz'); fs.writeFileSync(tar, 'x');
  const fr = fakeRun();
  try { await installRemoteNode({ target: 'box', home: HOME, session: SESSION, tarball: tar, run: fr.run }); } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  const line = fr.calls[0].line;
  assert.ok(line.includes(NODE_LINUX_PIN.sha256) && line.includes('sha256sum -c'));
  assert.ok(line.includes(`/.atrium-remote/${SESSION}`));
  assert.ok(!/\.local\/bin|\/usr\/local|sudo/.test(line));
});

test('P449 올리는 묶음: atrium 감싸개·코드·상태 줄 명령·안내문, 경로는 판 폴더 안만', () => {
  const bundle = remoteCliBundle();
  assert.ok(bundle['bin/atrium-child.mjs'] && bundle['bin/atrium-statusline.mjs']);
  assert.ok(Object.keys(bundle).some((k) => k.startsWith('src/')));
  const files = cliFiles({ bundle, guides: { en: remoteGuideText('en', 'box-1'), ko: remoteGuideText('ko', 'box-1') } });
  for (const rel of Object.keys(files)) assert.ok(safeRel(rel), rel);
  assert.match(files['atrium-bin/atrium'], /node\/bin\/node" "\$D\/lib\/bin\/atrium-child\.mjs/);
  assert.ok(!Object.keys(files).some((k) => k.startsWith('bin/')), 'hc가 든 bin/에 두지 않는다(세션 PATH에 herdr-core가 오르지 않게)');
  assert.ok(files['harness/agy/ko/AGENTS.md'] && files['harness/agy/en/AGENTS.md']);
  assert.equal(filesStamp(files), filesStamp({ ...files }));
  for (const bad of ['../x', '/etc/passwd', 'a//b', 'a/../b', 'a b']) assert.equal(safeRel(bad), false, bad);
});

test('P449 원격 안내문: 판 AGY 안내문(그 언어) + 원격 줄, 한국어 판은 한국어로 답하라고 한다', () => {
  const ko = remoteGuideText('ko', 'box-1'), en = remoteGuideText('en', 'box-1');
  assert.ok(ko.startsWith(harnessPrompt('ko')));
  assert.ok(en.startsWith(harnessPrompt('en')));
  assert.match(ko, /원격 기계 box-1/);
  assert.match(ko, /한국어로 쓴다/);
  assert.ok(!/[\uAC00-\uD7A3]/.test(en), '영어 안내문에 한글이 없다');
  assert.match(en, /remote machine box-1/);
  assert.match(en, /board PC's index/);
});

test('P449 atrium 명령은 ATRIUM_PORT_FILE의 포트로, 토큰은 판 폴더 sessions/<ID>.token에서(env에 토큰 없음)', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'p449-cli-'));
  const got = [];
  const srv = http.createServer((req, res) => { let b = ''; req.on('data', (d) => (b += d)); req.on('end', () => { got.push({ url: req.url, auth: req.headers.authorization, sid: req.headers['x-mt-session'] }); res.writeHead(403, { 'content-type': 'application/json' }); res.end(JSON.stringify({ lang: 'en', error: { code: 'not_permitted', message: 'atrium child is not available to a session on remote machine box-1.' } })); }); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  try {
    fs.mkdirSync(path.join(tmp, 'sessions'));
    fs.writeFileSync(path.join(tmp, 'sessions', `${SID.remote}.token`), 'tok-1');
    fs.writeFileSync(path.join(tmp, 'port'), `${srv.address().port}\n`);
    const env = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot || '', ATRIUM_PORT: '1', ATRIUM_PORT_FILE: path.join(tmp, 'port'), ATRIUM_DATA_DIR: tmp, ATRIUM_SESSION_ID: SID.remote, ATRIUM_LANG: 'en', ATRIUM_TERMINAL_SESSION: SESSION };
    const out = await new Promise((resolve) => { const c = spawn(process.execPath, [path.join(BACKEND, 'bin', 'atrium-child.mjs'), 'child', 'x'], { env, windowsHide: true }); let o = ''; c.stdout.on('data', (d) => (o += d)); c.stderr.on('data', (d) => (o += d)); c.on('close', (code) => resolve({ code, o })); });
    assert.equal(got.length, 1, '포트 파일의 포트로 갔다');
    assert.equal(got[0].url, '/branch/child');
    assert.equal(got[0].auth, 'Bearer tok-1');
    assert.equal(got[0].sid, SID.remote);
    assert.equal(out.code, 1);
    assert.match(out.o, /not available to a session on remote machine box-1/);
  } finally { srv.close(); fs.rmSync(tmp, { recursive: true, force: true }); }
});

test('P449 원격 세션의 atrium help·me: 허용 동사만, 원격 권한 줄', () => {
  const { br, sessions } = fakeBranch();
  const pv = br.permView(sessions.get(SID.remote));
  assert.equal(pv.scope, 'remote');
  assert.equal(pv.machine, 'box-1');
  assert.deepEqual(pv.allowed, [...REMOTE_VERBS]);
  assert.equal(pv.orchestrates, false);
});

test('P449 원격 포트가 묶이지 않으면 두 번째에 새 포트를 고른다(port 파일을 고치는 쪽은 manager)', async () => {
  const kids = [];
  const fakeSpawn = () => { const c = new EventEmitter(); c.stderr = new EventEmitter(); c.pid = 9000 + kids.length; c.kill = () => c.emit('exit', 0); kids.push(c); return c; };
  const picked = [];
  const t = new RevTunnel({ target: 'box', remotePort: 41000, localPort: 50000, spawnImpl: fakeSpawn, backoff: [1], pickPort: async (old) => { picked.push(old); return 42000; } });
  await t.start();
  kids[0].stderr.emit('data', Buffer.from('debug1: remote forward success for: listen 127.0.0.1:41000, connect 127.0.0.1:50000\n'));
  assert.equal(t.state, 'up');
  kids[0].emit('exit', 255); // 끊김
  await until(() => kids.length === 2);
  kids[1].stderr.emit('data', Buffer.from('Error: remote port forwarding failed for listen port 41000\n')); kids[1].emit('exit', 255);
  await until(() => kids.length === 3);
  kids[2].stderr.emit('data', Buffer.from('Error: remote port forwarding failed for listen port 41000\n')); kids[2].emit('exit', 255);
  await until(() => picked.length === 1 && kids.length === 4);
  assert.equal(t.remotePort, 42000);
  t.stop();
  assert.equal(t.state, 'stopped');
});

// 옛 버그(P449 실측): 원격 세션의 atrium item이 진행 메모 자리를 이 PC에서 path.resolve·mkdir해 E:\home\…을 만들었다.
//   원격 세션은 이 PC에 폴더를 만들지 않고 원격 posix 경로를 그대로 돌려준다(폴더는 원격 워커가 만든다)
test('P449 원격 세션은 이 PC에 폴더를 만들지 않는다(진행 메모 자리는 원격 posix 경로 그대로)', () => {
  const root = '/p449-nolocal-' + process.pid + '-' + Date.now();
  const local = path.resolve(root); // Windows면 지금 드라이브의 \p449-nolocal-…
  const ctx = { nameOf: () => 'ra', b: { log() {} } };
  const u = { id: 'u1234567', origin: 'prompt' };
  for (const s of [
    { sessionId: 's1', workspaceKey: 'ghub:' + root + '/a', paneId: 'ghub/t2', cwd: root + '/a' },
    { sessionId: 's2', workspaceKey: 'ghub:' + root + '/b', paneId: 'ghub/t3', rt: { cwd: root + '/b/' } },
  ]) {
    const p = WorkUnits.prototype.progressOf.call(ctx, s, u);
    assert.ok(p && p.path.startsWith(root + '/'), p && p.path);
    assert.match(p.path, /\/\.atrium\/progress\/ra-u1234567\.md$/);
    assert.ok(!p.path.includes('\\') && !/^[A-Za-z]:/.test(p.path), '원격 posix 경로 그대로');
    assert.equal(p.exists, null, '이 PC에서 원격 파일을 찾지 않는다');
  }
  assert.equal(fs.existsSync(local), false, '이 PC에 원격 경로의 폴더가 생기지 않았다');
  // 이 PC 세션은 전처럼 폴더를 만든다(P443)
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'p449-progress-'));
  try {
    const p = WorkUnits.prototype.progressOf.call(ctx, { sessionId: 's3', workspaceKey: dir.toLowerCase(), paneId: 't1', cwd: dir }, u);
    assert.equal(fs.existsSync(path.join(dir, '.atrium', 'progress')), true, p.path);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
