// P41 단위 시험: 모델 이름 풀기(한 종류 안의 정확한 이름·별칭, 다른 종류, 없음), 호출자로 띄울 때의 인자와 env,
// 게이트웨이 주소를 둔 호출자의 확인 실패, 부모의 게이트웨이 물려받기, atrium models, 승인 규칙, 스킬 글, 모델 오류 알아채기
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Store } from '../src/store.mjs';
import { Backend } from '../src/backend.mjs';
import { Launchers, initialLaunchers } from '../src/launchers.mjs';
import { migrateLaunchers } from '../src/launcher-migrate.mjs';
import { DEFAULTS } from '../src/settings.mjs';
import { Branch, ATRIUM_ALLOW, boardSkill } from '../src/branch.mjs';
import { buildCatalog, resolveModel } from '../src/models.mjs';
import { newRuntime, applyHook, deriveState, isModelError } from '../src/state.mjs';
import { BOARD_SYSTEM_PROMPT } from '../src/launch.mjs';
import { limitOf } from './text-limits.mjs'; // P387: 글 크기 상한의 한 원본(npm run check:skill도 같은 값)

const HERE = path.dirname(fileURLToPath(import.meta.url));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-p41-'));

const BASE = 'http://127.0.0.1:10100';
const PI = ['anthropic/claude-fable-5-2', 'zai/glm-flash', 'deepseek/deepseek-flash'];
const AGY = ['gemini-4-argon-high'];
function catalogOf() {
  // 옛 판(P33 전)의 DeepSeek 호출자(env의 ANTHROPIC_BASE_URL)
  const m = migrateLaunchers(initialLaunchers({ oldBoard: true, gateway: { healthUrl: `${BASE}/healthz` } }));
  return buildCatalog({ launchers: m.list.items, harnessModels: { codex: ['gpt-6.1-sol', 'gpt-6-astra'], pi: PI, agy: AGY } });
}

test('P41 이름 풀기: 종류를 주지 않으면 Claude Code의 정확한 이름과 별칭, 그 종류의 호출자 이름', () => {
  const cat = catalogOf();
  const r = (q, o) => resolveModel(q, cat, o);
  assert.deepEqual([r('haiku').how, r('haiku').entry.source, r('haiku').entry.model], ['exact', 'harness', 'haiku']);
  assert.equal(r('Opus').entry.model, 'opus', '대소문자는 가리지 않는다');
  assert.equal(r('claude-opus-5-6').entry.source, 'harness');
  assert.deepEqual([r('fable').how, r('fable').entry.model], ['alias', 'claude-fable-5-2']);
  assert.deepEqual([r('DeepSeek').how, r('DeepSeek').entry.source, r('DeepSeek').entry.launcher], ['exact', 'launcher', 'DeepSeek']);
  // 실제 판에서 실패한 이름: 런처 DeepSeek의 모델과 같으면 그 호출자(게이트웨이 env)로
  assert.equal(r('ocx-claude-deepseek--deepseek-flash[1m]').entry.launcher, 'DeepSeek');
  for (const o of [{}, { kind: 'claude' }]) assert.equal(r('claude-opus-5-9', o).how, 'as-is', '목록 밖 온전한 ID는 그대로');
});

test('이름 풀기: 비슷한 이름은 맞지 않는다(띄어쓰기·하이픈, 낱말 일부, 제공자를 뗀 이름, 변형 말). 가까운 후보만 돌려준다', () => {
  const cat = catalogOf();
  for (const [q, o, near] of [['opus 5.6', {}, 'claude-opus-5-6'], ['claude opus 5 6', {}, 'claude-opus-5-6'], ['opus 5', {}, 'opus'], ['opus[1m]', {}, 'opus'], ['glm flash', {}, 'zai/glm-flash'], ['glm-flash', { kind: 'pi' }, 'zai/glm-flash'],
    ['GPT 6.1 sol', { kind: 'codex' }, 'gpt-6.1-sol'], ['gemini 4 argon high', { kind: 'agy' }, 'gemini-4-argon-high']]) {
    const x = resolveModel(q, cat, o);
    assert.equal(x.ok, false, q); assert.equal(x.code, 'model_unknown', q);
    assert.ok(x.candidates.length >= 1 && x.candidates.length <= 5, q); assert.ok(x.candidates.some((e) => e.model === near), q + ': ' + x.candidates.map((e) => e.model).join());
    if (o.kind) assert.ok(x.candidates.every((e) => e.kind === o.kind), q + ': 말한 종류 안에서만');
  }
  assert.equal(resolveModel('zzzz-qqqq', cat).candidates.length, 0);
});

test('이름 풀기: 다른 종류의 정확한 이름은 띄우지 않고 그 종류로 띄우는 명령을 준다. 종류를 주면 그 안에서 맞는다', () => {
  const cat = catalogOf();
  const cmd = (q, o) => { const x = resolveModel(q, cat, o); assert.deepEqual([x.ok, x.code], [false, 'model_other_kind'], q); return x.candidates.map((e) => e.command); };
  assert.deepEqual(cmd('gpt-6.1-sol'), ['atrium child <이름> --kind codex --model gpt-6.1-sol']);
  assert.deepEqual(cmd('zai/glm-flash'), ['atrium child <이름> --kind pi --model "zai/glm-flash"']);
  assert.deepEqual(cmd('codex'), ['atrium child <이름> --launcher Codex'], '다른 종류의 런처 이름');
  assert.deepEqual(cmd('gpt-6-astra', { kind: 'pi' }), ['atrium child <이름> --kind codex --model gpt-6-astra']);
  assert.deepEqual(cmd('fable', { kind: 'codex' }), ['atrium child <이름> --model claude-fable-5-2']);
  // 말한 종류에 제공자가 붙은 같은 이름이 있으면 그 후보도 준다(K10: 종류를 바꾸라고만 하지 않는다)
  assert.deepEqual(resolveModel('claude-fable-5-2', cat, { kind: 'pi' }).near.map((e) => e.model).slice(0, 1), ['anthropic/claude-fable-5-2']);
  assert.deepEqual([resolveModel('gpt-6-astra', cat, { kind: 'codex' }).entry.harness, resolveModel('zai/glm-flash', cat, { kind: 'pi' }).entry.model], ['codex', 'zai/glm-flash']);
});

// ---------- 판에서: Backend.spawn(가짜 herdr)과 Branch ----------
function server(handler) {
  const srv = http.createServer(handler);
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r({ url: `http://127.0.0.1:${srv.address().port}`, close: () => new Promise((c) => srv.close(c)) })));
}
const gatewayServer = () => server((req, res) => {
  if (req.url.startsWith('/healthz')) { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ status: 'ok' })); }
  if (req.url.startsWith('/v1/models')) { res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ data: req.headers['anthropic-version'] ? GW_MODELS : [] })); }
  res.statusCode = 404; res.end();
});
async function board({ gatewayUrl }) {
  const dir = tmp();
  const b = new Backend({ quietMs: 600000, port: 0, logDir: dir, sessionsDir: path.join(dir, 'sessions'), claudeJson: path.join(dir, 'none.json'), claudeCommand: 'claude', hookTimeoutSec: 2, terminalSession: 'atrium-dev-p41test', profile: 'dev', dataDir: dir });
  b.store = new Store(path.join(dir, 'board.db'));
  b.sessions = new Map(); b.termOk = true; b.hookUrl = 'http://127.0.0.1:1/hook'; b.plugin = {}; b.apiToken = 'board-api-token';
  b.features = { settings: { get: () => ({ ...DEFAULTS, language: 'ko' }) }, launchers: null }; // P419: 옛 한국어 글을 보는 시험은 한국어 판으로
  b.store.setMeta('settings', {}); // DeepSeek 호출자가 있는 옛 판. P115: 그 호출자는 연결(게이트웨이 주소)을 쓰는 claude 런처로 옮겨진다
  b.features.launchers = new Launchers({ store: b.store, gateway: { healthUrl: `${gatewayUrl}/healthz` } });
  b.queue = { enqueue: () => ({ deliveryId: 'd1', status: 'queued' }), pending: () => 0 };
  b.api = { broadcast() {} };
  b.broadcastSession = () => {}; b.broadcastWorkspaces = () => {}; b.probeGit = () => {};
  b.ensureLink = (from, to, patch) => ({ linkId: 'l1', from, to, ...patch }); b.linkEvent = () => ({});
  b.summary = (s) => ({ state: deriveState(s.rt).state, ask: null, error: deriveState(s.rt).error || s.rt.lastError || null });
  b.branch = new Branch(b, { readyWaitMs: 30, submitWaitMs: 10 });
  const calls = []; let n = 0;
  b.adapter = {
    connected: true,
    agentKinds: async () => [{ kind: 'claude', installed: true }, { kind: 'codex', installed: true }],
    createWorkspace: async (o) => { calls.push(['createWorkspace', o]); n++; return { paneId: `w${n}:p1`, workspaceId: `w${n}` }; },
    refreshSubscription: async () => {}, waitShellReady: async () => true,
    startAgent: async (o) => { calls.push(['startAgent', o]); return { agent: null, argv: [o.kind, ...o.args] }; },
    sendText: async () => {}, paneKeys: async () => {},
  };
  b.requireTerminal = () => {};
  // 판이 띄운 부모 세션(haiku, 노력 low, acceptEdits)
  const lead = await b.spawn({ cwd: dir, name: 'lead', kind: 'claude', model: 'haiku', effort: 'low', permissionMode: 'acceptEdits' });
  const startOf = (name) => calls.filter((c) => c[0] === 'startAgent' && c[1].name === name).at(-1)[1].args;
  const arg = (args, k) => (args.includes(k) ? args[args.indexOf(k) + 1] : null);
  const settingsOf = (r) => JSON.parse(fs.readFileSync(b.sessions.get(r.sessionId).settingsPath, 'utf8'));
  return { b, dir, lead: b.sessions.get(lead.sessionId), calls, startOf, arg, settingsOf };
}

test('P41 atrium child --launcher: 호출자의 하네스·모델·옵션·게이트웨이 env를 그대로 쓴다(레일과 같다)', async () => {
  const gw = await gatewayServer();
  try {
    const { b, lead, startOf, arg, settingsOf } = await board({ gatewayUrl: gw.url });
    const r = await b.branch.spawnChild(lead, { name: 'ds1', launcher: 'DeepSeek', wait: false });
    const a = startOf('ds1');
    assert.equal(arg(a, '--model'), 'ocx-claude-deepseek--deepseek-flash[1m]');
    assert.equal(arg(a, '--permission-mode'), 'manual', '권한 모드는 호출자의 것');
    assert.equal(arg(a, '--effort'), null, '호출자에 노력 수준이 없으면 넣지 않는다');
    const env = settingsOf(r).env;
    assert.equal(env.ANTHROPIC_BASE_URL, gw.url); assert.equal(env.CLAUDE_CODE_ENABLE_GATEWAY_MODEL_DISCOVERY, '1');
    assert.equal(env.ATRIUM_SESSION_ID, r.sessionId, '판의 env도 함께');
    assert.equal(r.launcher, 'DeepSeek'); assert.equal(r.gateway, gw.url);
    assert.equal(b.sessions.get(r.sessionId).flavor, 'deepseek');
    assert.equal(b.store.spawnInfo(r.sessionId).launcher, 'DeepSeek');
    assert.equal(b.sessions.get(r.sessionId).parentSessionId, lead.sessionId);
    // --effort는 덮는다. 없는 호출자, 셸 호출자, --model과 함께는 거부
    await b.branch.spawnChild(lead, { name: 'ds2', launcher: 'deepseek', effort: 'high', wait: false });
    assert.equal(arg(startOf('ds2'), '--effort'), 'high');
    await assert.rejects(b.branch.spawnChild(lead, { name: 'x1', launcher: 'nope', wait: false }), (e) => e.code === 'no_launcher' && /atrium models/.test(e.message));
    await assert.rejects(b.branch.spawnChild(lead, { name: 'x1', launcher: 'shell', wait: false }), /에이전트를 실행하는 런처/);
    await assert.rejects(b.branch.spawnChild(lead, { name: 'x1', launcher: 'DeepSeek', model: 'opus', wait: false }), /함께 지정할 수 없습니다/);
    // codex 호출자: 하네스 codex, -m 모델
    b.features.launchers.update({ id: 'codex', patch: { model: 'gpt-6-astra' } });
    const cx = await b.branch.spawnChild(lead, { name: 'cx1', launcher: 'Codex', wait: false });
    // P96: 부모(acceptEdits)의 권한을 Codex 승인 인자로 옮긴다
    assert.equal(cx.kind, 'codex'); assert.deepEqual(startOf('cx1'), ['-c', 'check_for_update_on_startup=false', '-m', 'gpt-6-astra', '--sandbox', 'workspace-write', '--ask-for-approval', 'on-request']);
    b.store.close();
  } finally { await gw.close(); }
});

test('P41 atrium child --model: 풀어서 띄우고 무엇으로 풀었는지 돌려준다. 풀지 못한 이름은 띄우지 않고 사건으로 남긴다', async () => {
  const gw = await gatewayServer();
  try {
    const { b, lead, calls, startOf, arg, settingsOf } = await board({ gatewayUrl: gw.url });
    // "haiku" → 하네스 모델(게이트웨이 env 없음), 부모의 노력 수준·권한 모드
    const hk = await b.branch.spawnChild(lead, { name: 'hk1', model: 'haiku', wait: false });
    assert.equal(hk.resolved.how, 'exact');
    assert.equal(arg(startOf('hk1'), '--model'), 'haiku'); assert.equal(arg(startOf('hk1'), '--effort'), 'low'); assert.equal(arg(startOf('hk1'), '--permission-mode'), 'acceptEdits');
    assert.equal(settingsOf(hk).env.ANTHROPIC_BASE_URL, undefined);
    // 런처 DeepSeek의 모델 이름 → 그 런처(env의 게이트웨이 주소)로
    const ds = await b.branch.spawnChild(lead, { name: 'ds1', model: 'ocx-claude-deepseek--deepseek-flash[1m]', wait: false });
    assert.equal(ds.resolved.source, 'launcher'); assert.equal(settingsOf(ds).env.ANTHROPIC_BASE_URL, gw.url);
    const n0 = calls.length;
    await assert.rejects(b.branch.spawnChild(lead, { name: 'gpt', model: 'gpt-6.1-sol', wait: false }), (e) => e.code === 'model_unknown' && /atrium models/.test(e.message));
    await assert.rejects(b.branch.spawnChild(lead, { name: 'g9', model: 'gpt-99', wait: false }), (e) => e.code === 'model_unknown' && /가까운 것/.test(e.message) && /atrium models/.test(e.message));
    await assert.rejects(b.branch.spawnChild(lead, { name: 'cx', model: 'gpt-6-astra', wait: false }), (e) => e.code === 'model_other_kind' && /--kind codex --model gpt-6-astra/.test(e.message));
    assert.equal(calls.length, n0, '패널을 만들지 않았다');
    const ev = b.store.events({ sessionId: lead.sessionId }).filter((e) => e.kind === 'model_unresolved').map((e) => [e.data.model, e.data.kind, e.data.why]).sort();
    assert.deepEqual(ev, [['gpt-6-astra', null, 'model_other_kind'], ['gpt-6.1-sol', null, 'model_unknown'], ['gpt-99', null, 'model_unknown']]);
    b.store.close();
  } finally { await gw.close(); }
});

test('P41 게이트웨이가 닿지 않으면: env에 게이트웨이 주소를 둔 호출자는 패널 전에 gateway_down', async () => {
  const gw = await gatewayServer();
  const down = gw.url; await gw.close(); // 닫힌 주소
  const { b, lead, calls } = await board({ gatewayUrl: down });
  const n0 = calls.length;
  await assert.rejects(b.branch.spawnChild(lead, { name: 'ds2', launcher: 'DeepSeek', wait: false }), (e) => ['deepseek_proxy_down', 'gateway_down'].includes(e.code) && e.message.includes(down));
  assert.equal(calls.length, n0, '패널을 만들지 않았다');
  b.store.close();
});

test('P41 물려받기: 게이트웨이 세션(env의 ANTHROPIC_BASE_URL)의 하위 세션은 --model 없이도 그 env와 모델로 뜬다', async () => {
  const gw = await gatewayServer();
  try {
    const { b, lead, startOf, arg, settingsOf } = await board({ gatewayUrl: gw.url });
    const ds = await b.branch.spawnChild(lead, { name: 'ds1', launcher: 'DeepSeek', wait: false });
    const dsS = b.sessions.get(ds.sessionId);
    const kid = await b.branch.spawnChild(dsS, { name: 'ds1-w1', wait: false });
    assert.equal(kid.inheritedGateway, gw.url);
    assert.equal(arg(startOf('ds1-w1'), '--model'), 'ocx-claude-deepseek--deepseek-flash[1m]');
    assert.equal(settingsOf(kid).env.ANTHROPIC_BASE_URL, gw.url);
    // 게이트웨이 아닌 부모는 지금처럼(env 없음)
    const plain = await b.branch.spawnChild(lead, { name: 'p1', wait: false });
    assert.equal(plain.inheritedGateway, null); assert.equal(settingsOf(plain).env.ANTHROPIC_BASE_URL, undefined);
    b.store.close();
  } finally { await gw.close(); }
});

test('물려받기: 부모가 /model·/effort로 바꾼 뒤에는 지금 쓰는 값을 물려받고 atrium models도 그 값을 보인다', async () => {
  const gw = await gatewayServer();
  try {
    const { b, lead, startOf, arg } = await board({ gatewayUrl: gw.url });
    lead.model = 'claude-opus-5-5'; lead.effort = 'high';
    await b.branch.spawnChild(lead, { name: 'm1', wait: false });
    assert.deepEqual([arg(startOf('m1'), '--model'), arg(startOf('m1'), '--effort')], ['claude-opus-5-5', 'high'], '바꾸지 않았으면 띄운 값');
    lead.rt.modelNow = { model: 'Opus 9.1', effort: 'xhigh' };
    await b.branch.spawnChild(lead, { name: 'm2', wait: false });
    assert.deepEqual([arg(startOf('m2'), '--model'), arg(startOf('m2'), '--effort')], ['claude-opus-9-1', 'xhigh']);
    const m = await b.branch.listModels(lead);
    assert.deepEqual([m.parent.model, m.parent.effort], ['claude-opus-9-1', 'xhigh']);
    assert.ok(m.entries.some((e) => e.harness === 'claude' && e.model === 'claude-opus-9-1'), '지금 쓰는 모델도 목록에');
    lead.rt.modelNow = { model: 'claude-opus-5-5', effort: 'nope' };
    await b.branch.spawnChild(lead, { name: 'm3', wait: false });
    assert.equal(arg(startOf('m3'), '--effort'), 'high', '판이 모르는 노력 수준은 띄운 값');
    b.store.close();
  } finally { await gw.close(); }
});

test('P41 atrium models: 호출자, 하네스 모델·별칭과 각 줄의 정확한 명령(CLI)', async () => {
  const gw = await gatewayServer();
  const srv = { s: null };
  try {
    const { b, lead } = await board({ gatewayUrl: gw.url });
    const m = await b.branch.listModels(lead);
    const find = (f) => m.entries.find(f);
    assert.equal(find((e) => e.launcher === 'DeepSeek').command, 'atrium child <이름> --launcher DeepSeek');
    assert.equal(find((e) => e.launcher === 'Claude Code').command, 'atrium child <이름> --launcher claude', '빈칸 든 이름은 ID');
    assert.equal(find((e) => e.launcher === 'DeepSeek').gateway, gw.url);
    assert.equal(find((e) => e.source === 'harness' && e.model === 'claude-fable-5-2').aliases[0], 'fable');
    assert.equal(find((e) => e.source === 'harness' && e.harness === 'codex').command, 'atrium child <이름> --kind codex --model gpt-6-astra');
    assert.equal('gateways' in m, false);
    assert.ok(!m.entries.some((e) => e.launcher === 'Shell'), '셸은 하위 세션이 아니다');
    // CLI 출력
    srv.s = http.createServer((req, res) => { if (!b.branch.handleHttp(req, res)) { res.writeHead(404); res.end(); } });
    await new Promise((r) => srv.s.listen(0, '127.0.0.1', r));
    b.cfg.port = srv.s.address().port;
    b.hooked = (s) => s.kind === 'claude' && s.origin === 'board';
    const env = b.branch.envFor(lead.sessionId);
    const out = await runChild(['models'], env);
    assert.equal(out.code, 0, out.stderr);
    assert.match(out.stdout, /런처 DeepSeek .*게이트웨이 경유\(http/); assert.match(out.stdout, /atrium child <이름> --model haiku/);
    assert.match(out.stdout, /--model은 이 목록의 정확한 이름이나 별칭만 받는다/);
    const bad = await runChild(['child', 'x9', '--model', 'gpt-99', '--no-wait'], env);
    assert.notEqual(bad.code, 0); assert.match(bad.stderr, /model_unknown/); assert.match(bad.stderr, /atrium models/);
    const words = await runChild(['child', 'x9', '--model', 'deepseek', 'flash'], env);
    assert.equal(words.code, 2); assert.match(words.stderr, /정확한 이름 하나만 준다/);
    b.store.close();
  } finally { if (srv.s) srv.s.close(); await gw.close(); }
});
function runChild(args, env) {
  return new Promise((resolve) => {
    const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('MTASK_') && !k.startsWith('ATRIUM_')));
    execFile(process.execPath, [path.join(HERE, '..', 'bin', 'atrium-child.mjs'), ...args], { env: { ...clean, ...env }, timeout: 20000 }, (err, stdout, stderr) => resolve({ code: err ? err.code : 0, stdout, stderr }));
  });
}

function allowed(rules, tool, cmd) {
  return rules.some((r) => {
    const m = /^(\w+)\((.*)\)$/.exec(r); if (!m || m[1] !== tool) return false;
    const p = m[2];
    if (p.endsWith(':*')) return cmd === p.slice(0, -2) || cmd.startsWith(p.slice(0, -2) + ' ');
    if (p.endsWith(' *')) return cmd.startsWith(p.slice(0, -1));
    return cmd === p;
  });
}
test('P41 승인 규칙: atrium models는 묻지 않는다(옛 이름 mtask도)', () => {
  for (const c of ['atrium models', 'atrium models --json', 'mtask models']) assert.ok(allowed(ATRIUM_ALLOW, 'Bash', c), c);
  assert.ok(allowed(ATRIUM_ALLOW, 'PowerShell', 'atrium models'));
  assert.ok(allowed(ATRIUM_ALLOW, 'Bash', 'atrium child ds1 --model "deepseek flash"'));
  assert.ok(!allowed(ATRIUM_ALLOW, 'Bash', 'atrium launchers'), '판 CLI의 다른 명령은 그대로 묻는다');
});

test('P41 스킬 글과 짧은 안내: 말로 한 모델은 atrium models로 골라 띄우고, ID를 묻지 않고, 서브에이전트로 갈음하지 않는다', () => {
  const s = boardSkill();
  assert.match(s, /`atrium models`로 목록을 보고 가장 맞는 줄의 명령으로 띄운다/);
  assert.match(s, /정확한 ID를 사용자에게 묻지 않고, 여러 줄이 똑같이 맞을 때만 묻는다/);
  assert.match(s, /사용자가 말한 모델·워커를 서브에이전트로 갈음하지 않는다/); // P320: 뜻을 좁혔다
  assert.match(s, /모델 오류로 답하지 못하면/);
  assert.ok(Buffer.byteLength(s) < limitOf('p41'), `스킬 글 ${Buffer.byteLength(s)}바이트`); // P387: 상한과 늘린 까닭은 text-limits.mjs의 p41 줄(cd backend && npm run check:skill)
  assert.match(BOARD_SYSTEM_PROMPT, /`atrium models`에서 고른다/);
});

// P55: 같은 밀리초에 끝난 두 모델 오류도 둘 다 알린다(시각이 아니라 오류마다). 시계를 멈춰 같은 밀리초를 늘 만든다
test('P41 모델 오류: 같은 밀리초에 연달아 난 두 오류도 각각 판 이벤트로 남고, 같은 오류는 한 번', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  const added = [];
  const b = { store: { branchRows: () => [], addEvent: (sid, kind, data) => added.push([sid, kind, data]) }, bus: { on() {} }, log() {} };
  const br = new Branch(b);
  const rt = newRuntime({ kind: 'claude', hooked: true });
  rt.term.status = 'idle'; rt.term.present = true; rt.phase = 'running';
  const s = { sessionId: 'k1', name: 'w1', model: 'haiku', rt };
  applyHook(rt, { hook_event_name: 'UserPromptSubmit', prompt: '1+1' });
  applyHook(rt, { hook_event_name: 'StopFailure', error: 'model_not_found', message: 'first' });
  br.noteModelError(s); br.noteModelError(s);
  applyHook(rt, { hook_event_name: 'UserPromptSubmit', prompt: '2+2' });
  applyHook(rt, { hook_event_name: 'StopFailure', error: 'model_not_found', message: 'second' });
  assert.equal(rt.lastError.at, 1_000_000);
  br.noteModelError(s); br.noteModelError(s);
  assert.deepEqual(added.filter((e) => e[1] === 'model_error').map((e) => e[2].message), ['first', 'second']);
});

test('P41 모델 오류: StopFailure model_not_found나 Claude Code의 오류 글로 끝난 턴은 error, 인용한 답은 아니다. 판 이벤트와 atrium children', async () => {
  const rt = newRuntime({ kind: 'claude', hooked: true });
  rt.term.status = 'idle'; rt.term.present = true; rt.phase = 'running';
  applyHook(rt, { hook_event_name: 'UserPromptSubmit', prompt: '1+1' });
  applyHook(rt, { hook_event_name: 'Stop', last_assistant_message: "There's an issue with the selected model (deepseek-flash). It may not exist or you may not have access to it. Run /model to pick a different model." });
  assert.equal(deriveState(rt).state, 'error'); assert.equal(deriveState(rt).error.type, 'model_not_found');
  applyHook(rt, { hook_event_name: 'UserPromptSubmit', prompt: 'why' });
  applyHook(rt, { hook_event_name: 'Stop', last_assistant_message: "@ds1 failed with: There's an issue with the selected model (x)." });
  assert.equal(deriveState(rt).state, 'ready', '오류 글을 인용한 답은 오류가 아니다');
  applyHook(rt, { hook_event_name: 'UserPromptSubmit', prompt: 'again' });
  applyHook(rt, { hook_event_name: 'StopFailure', error: 'model_not_found', message: 'model: nope' });
  assert.equal(deriveState(rt).state, 'error');
  assert.ok(isModelError({ type: 'model_not_found' })); assert.ok(!isModelError({ type: 'rate_limit', message: 'slow down' }));

  const gw = await gatewayServer();
  try {
    const { b, lead } = await board({ gatewayUrl: gw.url });
    const k = await b.branch.spawnChild(lead, { name: 'w1', model: 'haiku', wait: false });
    const ks = b.sessions.get(k.sessionId);
    ks.rt.term.status = 'idle'; ks.rt.term.present = true; ks.rt.phase = 'running';
    applyHook(ks.rt, { hook_event_name: 'UserPromptSubmit', prompt: '1+1' });
    applyHook(ks.rt, { hook_event_name: 'StopFailure', error: 'model_not_found', message: "There's an issue with the selected model (haiku)." });
    b.bus.emit('session', ks, b.summary(ks)); b.bus.emit('session', ks, b.summary(ks));
    assert.equal(b.store.events({ sessionId: k.sessionId }).filter((e) => e.kind === 'model_error').length, 1, '같은 오류는 한 번');
    const pe = b.store.events({ sessionId: lead.sessionId }).filter((e) => e.kind === 'branch_child_error');
    assert.equal(pe.length, 1); assert.equal(pe[0].data.child, 'w1'); assert.equal(pe[0].data.type, 'model_not_found');
    const v = b.branch.listChildren(lead).children.find((c) => c.name === 'w1');
    assert.equal(v.state, 'error'); assert.equal(v.error.type, 'model_not_found'); assert.equal(v.model, 'haiku');
    // 실제 Claude Code의 StopFailure는 글 없이 온다: 판이 모델 이름으로 까닭을 채운다
    applyHook(ks.rt, { hook_event_name: 'UserPromptSubmit', prompt: '2+2' });
    applyHook(ks.rt, { hook_event_name: 'StopFailure', error: 'model_not_found' });
    b.bus.emit('session', ks, b.summary(ks));
    assert.match(b.branch.listChildren(lead).children.find((c) => c.name === 'w1').error.message, /사용할 수 없는 모델입니다: haiku/);
    assert.match(b.store.events({ sessionId: lead.sessionId }).filter((e) => e.kind === 'branch_child_error').at(-1).data.message, /사용할 수 없는 모델입니다: haiku/);
    b.store.close();
  } finally { await gw.close(); }
});
