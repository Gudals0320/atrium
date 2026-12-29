// 바깥 입구(/entry)의 불변식: 입구 없음·꺼짐·틀린 토큰·지운 토큰·새 토큰 뒤 옛 토큰은 열리지 않는다, 판 API 토큰으로 /entry·입구 토큰으로 /api·/branch는 열리지 않는다,
// Origin·전달 머리글·원격(tailscale) 머리글은 막는다, 범위 밖 세션은 out_of_scope·범위 밖 동사는 verb_not_allowed, 답하기는 질문 창에만(권한·계획·신뢰는 not_question),
// 분당 보내기 상한(rate_limited), 입구 글은 사람 글로 세지 않는다(손댐·결정 카드 닫기 없음, Thread source entry), 버전 불일치, 끄기·지우기·새 토큰은 열린 연결을 곧바로 끊는다,
// 이벤트는 범위·구독·자기 입구 것만, 턴 끝에 한 번(그 턴에 실린 자기 전달 refs), since 다시 받기
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import WebSocket from 'ws';
import { Entries, normScope, writeEntryFile, LOG_KEEP } from '../src/entries.mjs';
import { EntryServer, isEntryPath, inScope, pageMessages, rodeTurn, CLOSE } from '../src/entry-server.mjs';
import { entryHost } from '../src/entry-host.mjs';
import { ENTRY_VERSION, VERBS, verbsOf, waitingFor, sessionRow, entryState, LIMITS } from '../src/entry-contract.mjs';
import { Backend } from '../src/backend.mjs';
import { WebServer } from '../src/web.mjs';
import { Branch } from '../src/branch.mjs';
import { DeliveryQueue } from '../src/delivery.mjs';
import { Store } from '../src/store.mjs';
import { ThreadLog } from '../src/thread.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const memStore = () => { const meta = {}; return { meta, getMeta: (k) => (k in meta ? JSON.parse(JSON.stringify(meta[k])) : null), setMeta: (k, v) => { meta[k] = JSON.parse(JSON.stringify(v)); } }; };

// 가짜 판: 세션 넷. a1·a2는 워크스페이스 wa, b1은 wb, c1은 wb에 있지만 일 부모가 a1(하위). sh는 wa의 셸
function fakeBoard() {
  const S = new Map();
  const add = (id, o) => S.set(id, { sessionId: id, name: id, ws: o.ws, parent: o.parent || null, kind: o.kind || 'claude', answer: null, size: 0, sum: { sessionId: id, name: id, workspaceKey: o.ws, state: o.state || 'ready', ask: null, turn: { startedAt: null, endedAt: null }, lastAnswerAt: null, delivering: 0, kind: o.kind || 'claude', parentSessionId: o.parent || null } });
  add('a1', { ws: 'wa' }); add('a2', { ws: 'wa', state: 'sleeping' }); add('b1', { ws: 'wb' }); add('c1', { ws: 'wb', parent: 'a1' }); add('sh', { ws: 'wa', kind: 'shell', state: 'shell_idle' });
  const sends = [], cancels = [], answers = [], wakes = [];
  let n = 0;
  const host = {
    all: () => [...S.values()], find: (r) => S.get(r) || [...S.values()].find((s) => s.name === r) || null, summary: (s) => s.sum,
    nameOf: (s) => s.name, nameOfId: (id) => (S.get(id) || {}).name || null, workspaceOf: (id) => (S.get(id) || {}).ws || null, parentId: (id) => (S.get(id) || {}).parent || null,
    workspaceKey: (r) => (['wa', 'wb'].includes(r) ? r : null), index: () => null, rowCtx: () => ({}),
    lastAnswer: (s) => ({ text: s.answer, source: s.answer ? 'hook' : null }), lastPrompt: () => null, errorOf: () => null, isAgent: (s) => s.kind !== 'shell',
    messages: (s) => ({ exists: true, messages: [{ seq: 0, role: 'user', text: 'hi' }, { seq: 1, role: 'assistant', text: 'yo' }, { seq: 2, role: 'tool_use', tool: 'Bash', toolUseId: 't1', input: { command: 'x'.repeat(5000) } }], lastSeq: 2 }),
    messagesSize: (s) => s.size,
    send: (s, body, o) => { const d = { deliveryId: 'd' + ++n, status: 'queued', steer: o.steer ? { ok: true } : null }; sends.push({ sessionId: s.sessionId, body, o, d }); return d; },
    deliveryView: (id) => ({ name: 'a1', status: 'queued', reason: null }), storedDelivery: () => null,
    cancel: async (id) => { cancels.push(id); return { cancelled: true, status: 'cancelled' }; },
    answer: async (s, p, e) => { answers.push({ s: s.sessionId, p, e: e.name }); return { sent: true, label: '1. yes' }; },
    wake: async (s) => { wakes.push(s.sessionId); return { awake: false, waking: true }; },
  };
  return { S, host, sends, cancels, answers, wakes };
}

async function startServer({ entries, host }) {
  const es = new EntryServer({ entries, host, port: 0, log: () => {} });
  const srv = http.createServer((q, r) => { r.writeHead(404); r.end(); });
  const apiUpgrades = [];
  srv.on('upgrade', (req, sock, head) => (isEntryPath(req.url) ? es.handleUpgrade(req, sock, head) : (apiUpgrades.push(req.url), sock.destroy())));
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  es.port = srv.address().port;
  return { es, srv, port: es.port, apiUpgrades, close: async () => { es.close(); await new Promise((r) => srv.close(r)); } };
}
// 붙기. 거절되면 { status, code }로 끝난다
function connect(port, token, { headers = {}, path: p = '/entry', host } = {}) {
  return new Promise((resolve) => {
    const h = { ...(token != null ? { Authorization: `Bearer ${token}` } : {}), ...headers };
    const ws = new WebSocket(`ws://127.0.0.1:${port}${p}`, { headers: h, ...(host ? { host } : {}) });
    const events = [], waiters = new Map(); let id = 0;
    const closed = new Promise((r) => ws.on('close', (code, why) => r({ code, why: String(why) })));
    ws.on('unexpected-response', (req, res) => { resolve({ refused: true, status: res.statusCode, code: res.headers['x-atrium-entry-error'] || null }); ws.terminate(); });
    ws.on('error', () => {});
    ws.on('message', (raw) => { const m = JSON.parse(String(raw)); if (m.event) events.push(m); else if (waiters.has(m.id)) { waiters.get(m.id)(m); waiters.delete(m.id); } });
    ws.on('open', () => resolve({ ws, events, closed, call: (verb, params) => new Promise((r) => { const i = ++id; waiters.set(i, r); ws.send(JSON.stringify({ id: i, verb, params })); }), raw: (o) => new Promise((r) => { waiters.set(o.id, r); ws.send(JSON.stringify(o)); }) }));
  });
}
const mkEntries = (store = memStore(), extra = {}) => { const changes = []; let server = null; const en = new Entries({ store, dataDir: extra.dataDir || os.tmpdir(), onChange: (k, e) => { changes.push([k, e.name]); if (server) server.onEntryChange(k, e); } }); return { en, changes, bind: (s) => { server = s; } }; };

test('입구 계약: 동사 묶음, 상태 낱말, 기다리는 것의 고정 꼴, 한 줄 꼴(판 요약을 그대로 흘리지 않는다)', () => {
  assert.equal(ENTRY_VERSION, 1);
  assert.deepEqual(verbsOf([]), ['entry.hello']);
  assert.deepEqual(verbsOf(['answer']), ['entry.hello', 'session.answer']);
  assert.ok(!VERBS.some((v) => /spawn|kill|settings|terminal|keys|board|canvas/.test(v)), 'v1에 띄우기·끄기·설정·터미널·키·캔버스 동사는 없다');
  assert.equal(entryState('trust_wait'), 'waiting'); assert.equal(entryState('shell_running'), 'working'); assert.equal(entryState('sleeping'), 'sleeping');
  const q = waitingFor({ state: 'waiting', ask: { kind: 'question', toolUseId: 'tu', since: 5, questions: [{ question: 'Color?', multiSelect: false, options: ['red', 'blue'] }] } });
  assert.deepEqual(q, { kind: 'question', toolUseId: 'tu', since: 5, question: 'Color?', choices: [{ n: 1, label: 'red' }, { n: 2, label: 'blue' }], typeChoice: 3 });
  assert.equal(waitingFor({ state: 'waiting', ask: { kind: 'permission', summary: 'Bash: ls', input: { secret: 1 } } }).kind, 'permission');
  assert.equal(waitingFor({ state: 'trust_wait' }).kind, 'trust');
  const row = sessionRow({ sessionId: 's', name: 'n', workspaceKey: 'w', state: 'working', cwd: 'C:/secret', paneId: 'p', hooks: {}, git: {}, lastAnswer: 'clip', turn: { startedAt: 1, endedAt: 2 }, delivering: 2 });
  assert.deepEqual(Object.keys(row).sort(), ['address', 'agent', 'asleep', 'children', 'kind', 'lastAnswerAt', 'name', 'parent', 'queued', 'sessionId', 'state', 'turn', 'waitingFor', 'workspace'].sort());
});

test('입구 기록: 토큰은 한 번만 돌려주고 해시만 남는다, 이름·범위 검사, 새 토큰 뒤 옛 토큰은 못 찾는다, 토큰 파일', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'entry-'));
  try {
    const store = memStore();
    const { en } = mkEntries(store, { dataDir: dir });
    const r = en.create({ name: 'bot-1', scope: { workspaces: ['wa'], verbs: ['read', 'send'] }, tokenFile: true }, { known: (k) => k === 'wa' });
    assert.match(r.token, /^ate_/);
    assert.ok(!JSON.stringify(store.meta).includes(r.token), '판 기록에 토큰 평문이 없다');
    assert.ok(!JSON.stringify(en.views()).includes(r.token));
    assert.equal(fs.readFileSync(path.join(dir, 'entries', 'bot-1.token'), 'utf8').trim(), r.token);
    assert.equal(en.byToken(r.token).name, 'bot-1');
    assert.throws(() => en.create({ name: 'BOT-1' }), (e) => e.code === 'bad_request', '이름은 대소문자 없이 하나');
    assert.throws(() => en.create({ name: '../x' }), (e) => e.code === 'bad_request');
    assert.throws(() => en.create({ name: 'x', scope: { verbs: ['kill'] } }), (e) => e.code === 'bad_request');
    assert.throws(() => en.create({ name: 'x', scope: { workspaces: ['nope'] } }, { known: () => false }), (e) => e.code === 'bad_request');
    assert.deepEqual(normScope({}), { workspaces: 'all', verbs: ['read'] });
    const r2 = en.rotate('bot-1');
    assert.equal(en.byToken(r.token), null, '옛 토큰은 못 찾는다');
    assert.equal(en.byToken(r2.token).name, 'bot-1');
    assert.equal(fs.readFileSync(path.join(dir, 'entries', 'bot-1.token'), 'utf8').trim(), r2.token, '토큰 파일도 새 토큰');
    en.remove('bot-1');
    assert.equal(en.byToken(r2.token), null);
    assert.equal(fs.existsSync(path.join(dir, 'entries', 'bot-1.token')), false, '지우면 토큰 파일도 지운다');
    // 다시 읽어도 같다(판을 다시 켬)
    const e3 = en.create({ name: 'b3' });
    const again = new Entries({ store, dataDir: dir });
    assert.equal(again.byToken(e3.token).name, 'b3');
    for (let i = 0; i < LOG_KEEP + 10; i++) again.note(again.get('b3'), 'sessions.list');
    assert.equal(again.views()[0].log.length, LOG_KEEP);
    again.stop();
    // 떠 있음 파일: 토큰 없음
    writeEntryFile(dir, { port: 1, ready: true, version: 1, pid: 2 });
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'entry.json'), 'utf8')), { port: 1, ready: true, version: 1, pid: 2 });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('/entry 열기: 입구 없음·틀린 토큰·꺼짐·Origin·전달 머리글·원격 머리글·다른 Host는 막는다. 판 API 토큰으로도 못 연다', async () => {
  const { host } = fakeBoard();
  const { en, bind } = mkEntries();
  const sv = await startServer({ entries: en, host }); bind(sv.es);
  try {
    assert.deepEqual(await connect(sv.port, 'ate_whatever'), { refused: true, status: 401, code: 'bad_token' }, '입구가 하나도 없으면 아무 토큰도 안 열린다');
    assert.deepEqual(await connect(sv.port, null), { refused: true, status: 401, code: 'no_token' });
    const apiToken = 'a'.repeat(48); // 판 API 토큰 꼴(backend.json)
    assert.equal((await connect(sv.port, apiToken)).code, 'bad_token', '판 API 토큰으로 /entry 불가');
    assert.equal((await connect(sv.port, null, { path: `/entry?token=${apiToken}` })).code, 'no_token', '주소의 토큰은 보지 않는다');
    const { token } = en.create({ name: 'e1' });
    assert.equal((await connect(sv.port, token, { headers: { Origin: 'http://evil.example' } })).code, 'not_local');
    assert.equal((await connect(sv.port, token, { headers: { Origin: 'file://' } })).code, 'not_local', '창의 file:// 출처도 받지 않는다(입구는 브라우저·창 길이 아니다)');
    assert.equal((await connect(sv.port, token, { headers: { 'X-Forwarded-For': '100.1.2.3' } })).code, 'not_local');
    assert.equal((await connect(sv.port, token, { headers: { 'Tailscale-User-Login': 'x@y' } })).code, 'not_local', '원격(tailscale serve) 길로는 열지 않는다');
    assert.equal((await connect(sv.port, token, { headers: { Host: `example.com:${sv.port}` } })).code, 'not_local');
    const ok = await connect(sv.port, token);
    assert.ok(ok.ws, '로컬 프로세스 + 맞는 토큰이면 열린다');
    ok.ws.close();
    en.update('e1', { enabled: false });
    assert.deepEqual(await connect(sv.port, token), { refused: true, status: 403, code: 'disabled' });
  } finally { await sv.close(); }
});

test('입구 토큰으로 /api·/branch는 못 연다(판 API 허락은 ?token=의 판 API 토큰·기기 세션만, branch는 세션 토큰만)', async () => {
  const { en } = mkEntries();
  const { token } = en.create({ name: 'e1', scope: { verbs: ['read', 'send', 'answer', 'wake'] } });
  const refused = [];
  const fake = { cfg: { port: 47999 }, refuse: (req, why) => { refused.push(why); return null; }, accepting: () => true, hosts: [] };
  const req = (url, headers = {}) => ({ url, headers: { host: '127.0.0.1:47999', authorization: `Bearer ${token}`, ...headers }, socket: { remoteAddress: '127.0.0.1' } });
  assert.equal(WebServer.prototype.authorize.call(fake, req('/api'), 'board-api-token'), null);
  assert.equal(WebServer.prototype.authorize.call(fake, req(`/api?token=${token}`), 'board-api-token'), null);
  assert.deepEqual(refused, ['no_credentials', 'api_token']);
  assert.equal(WebServer.prototype.authorize.call(fake, req('/entry'), 'board-api-token'), null, '판 API 허락은 /entry를 모른다');
  const events = [];
  const s = { sessionId: 'S1', kind: 'claude' };
  const br = { b: { sessions: new Map([['S1', s]]), store: { addEvent: (...a) => events.push(a) }, cfg: { terminalSession: 'x' } }, token: () => 'session-token-' + 'z'.repeat(30), callerLang: () => 'en' };
  const r = Branch.prototype.auth.call(br, { 'x-mt-session': 'S1', authorization: `Bearer ${token}` }, 'me');
  assert.equal(r.status, 401);
  assert.equal(r.error.code, 'bad_token');
  // 백엔드 길 나누기: /entry만 입구 서버로, 나머지는 판 API로
  const seen = [];
  const b = { entryServer: { handleUpgrade: () => seen.push('entry') }, api: { handleUpgrade: () => seen.push('api') } };
  for (const u of ['/entry', '/entry?x=1', '/api', '/api?token=x', '/entryx', '/']) Backend.prototype.onUpgrade.call(b, { url: u }, { destroy() {} }, null);
  assert.deepEqual(seen, ['entry', 'entry', 'api', 'api', 'api', 'api']);
});

test('hello 먼저, 버전 불일치, 모르는 동사·허락하지 않은 동사, 범위 밖 세션(out_of_scope)과 하위 세션은 범위 안', async () => {
  const { host } = fakeBoard();
  const { en, bind } = mkEntries();
  const sv = await startServer({ entries: en, host }); bind(sv.es);
  try {
    const { token } = en.create({ name: 'e1', scope: { workspaces: ['wa'], verbs: ['read'] } });
    const c = await connect(sv.port, token);
    assert.equal((await c.call('sessions.list')).error.code, 'hello_required');
    assert.equal((await c.call('entry.hello', { want: 2 })).error.code, 'version_mismatch');
    const h = (await c.call('entry.hello', { want: 1 })).result;
    assert.equal(h.version, 1);
    assert.deepEqual(h.verbs, verbsOf(['read']));
    assert.deepEqual(h.scope.workspaces, ['wa']);
    assert.equal(h.limits.ringSurvivesRestart, false);
    assert.equal((await c.call('session.kill', { session: 'a1' })).error.code, 'unknown_verb');
    assert.equal((await c.call('session.send', { session: 'a1', text: 'x' })).error.code, 'verb_not_allowed');
    assert.equal((await c.raw({ id: 9, method: 'session.list' })).error.code, 'bad_request', '판 API 꼴(method)은 받지 않는다');
    const list = (await c.call('sessions.list')).result.sessions.map((s) => s.sessionId).sort();
    assert.deepEqual(list, ['a1', 'a2', 'c1', 'sh'], 'wa의 세션과 그 하위(c1은 wb지만 일 부모가 a1)');
    assert.equal((await c.call('session.get', { session: 'b1' })).error.code, 'out_of_scope');
    assert.equal((await c.call('session.get', { session: 'nope' })).error.code, 'not_found');
    assert.equal((await c.call('session.get', { session: 'c1' })).result.sessionId, 'c1');
    const g = (await c.call('session.get', { session: 'a1' })).result;
    assert.ok('lastAnswer' in g && 'lastPrompt' in g && g.name === 'a1' && g.sessionId === 'a1', '응답엔 늘 sessionId와 이름');
    // 기록: 줄 나누기, 도구 입력 상한
    const m = (await c.call('session.messages', { session: 'a1', afterSeq: 0, limit: 1 })).result;
    assert.deepEqual(m.messages.map((x) => x.seq), [1]);
    assert.equal(m.more, true); assert.equal(m.lastSeq, 1);
    const m2 = (await c.call('session.messages', { session: 'a1', afterSeq: 1 })).result;
    assert.equal(m2.messages[0].role, 'tool_use'); assert.equal(m2.messages[0].text.length, LIMITS.toolTextMax); assert.equal(m2.messages[0].clipped, true);
    // 범위를 좁히면 열린 연결에도 바로 먹는다
    en.update('e1', { scope: { workspaces: ['wb'], verbs: ['read'] } });
    assert.equal((await c.call('session.get', { session: 'a1' })).error.code, 'out_of_scope');
    c.ws.close();
  } finally { await sv.close(); }
});

test('보내기: 셸은 not_agent, 머리 [입구 이름], 분당 상한 rate_limited, 자기 전달만 보고·취소, 답하기·깨우기', async () => {
  const { host, sends, cancels, answers, wakes } = fakeBoard();
  const { en, bind } = mkEntries();
  const sv = await startServer({ entries: en, host }); bind(sv.es);
  try {
    const e1 = en.create({ name: 'e1', scope: { verbs: ['read', 'send', 'answer', 'wake'] } });
    const e2 = en.create({ name: 'e2', scope: { verbs: ['read', 'send'] }, header: false });
    const c = await connect(sv.port, e1.token); await c.call('entry.hello');
    const c2 = await connect(sv.port, e2.token); await c2.call('entry.hello');
    assert.equal((await c.call('session.send', { session: 'sh', text: 'ls' })).error.code, 'not_agent');
    assert.equal((await c.call('session.send', { session: 'a1', text: '  ' })).error.code, 'bad_request');
    assert.equal((await c.call('session.send', { session: 'a1', text: 'x', mode: 'now' })).error.code, 'bad_request');
    const r = (await c.call('session.send', { session: 'a2', text: 'hello', ref: 'r-1' })).result;
    assert.deepEqual([r.sessionId, r.name, r.ref, r.mode, r.status], ['a2', 'a2', 'r-1', 'queue', 'queued']);
    assert.equal(sends[0].body, '[e1] hello');
    assert.deepEqual([sv.es.viaOf('a2').name, sv.es.viaOf('a2').id], ['e1', en.get('e1').id], '카드 표식·자동 카드 빼기가 쓰는 입구 기록(판 DB)');
    assert.deepEqual([sends[0].o.via, sends[0].o.entryId, sends[0].o.ref, sends[0].o.shown, sends[0].o.steer], ['e1', en.get('e1').id, 'r-1', 'hello', false]);
    await c2.call('session.send', { session: 'a1', text: 'plain', mode: 'steer' });
    assert.equal(sends[1].body, 'plain', '머리 끔이면 글 그대로');
    assert.equal(sends[1].o.steer, true);
    // 자기 전달만
    assert.equal((await c2.call('delivery.get', { deliveryId: r.deliveryId })).error.code, 'not_found', '다른 입구의 전달은 없는 것');
    assert.equal((await c.call('delivery.get', { deliveryId: r.deliveryId })).result.ref, 'r-1');
    assert.equal((await c2.call('delivery.cancel', { deliveryId: r.deliveryId })).error.code, 'not_found');
    assert.equal((await c.call('delivery.cancel', { deliveryId: r.deliveryId })).result.cancelled, true);
    assert.deepEqual(cancels, [r.deliveryId]);
    // 답하기·깨우기 묶음
    assert.equal((await c2.call('session.answer', { session: 'a1', choice: 1 })).error.code, 'verb_not_allowed');
    assert.equal((await c.call('session.answer', { session: 'a1', choice: 1 })).result.sent, true);
    assert.equal(answers[0].e, 'e1');
    assert.equal((await c.call('session.wake', { session: 'a2' })).result.waking, true);
    assert.deepEqual(wakes, ['a2']);
    // 분당 상한: 이미 1개 보냈다
    let last;
    for (let i = 0; i < LIMITS.sendPerMin; i++) last = await c.call('session.send', { session: 'a1', text: 't' + i });
    assert.equal(last.error.code, 'rate_limited');
    assert.ok(last.error.retryAfterSec >= 1);
    assert.equal(sends.filter((x) => x.o.via === 'e1').length, LIMITS.sendPerMin, '상한을 넘은 글은 판에 넣지 않는다');
    assert.ok((await c2.call('session.send', { session: 'a1', text: 'other' })).result, '상한은 입구마다');
    const log = en.views().find((x) => x.name === 'e1').log;
    assert.ok(log.some((x) => x.error === 'rate_limited') && log.some((x) => x.what === 'session.send'), '입구별 최근 동사·오류 기록');
  } finally { await sv.close(); }
});

test('끄기·지우기·새 토큰은 열린 연결을 곧바로 끊는다(4403·4401)', async () => {
  const { host } = fakeBoard();
  const { en, bind } = mkEntries();
  const sv = await startServer({ entries: en, host }); bind(sv.es);
  try {
    const a = en.create({ name: 'a' }), b = en.create({ name: 'b' }), d = en.create({ name: 'd' });
    const ca = await connect(sv.port, a.token), cb = await connect(sv.port, b.token), cd = await connect(sv.port, d.token);
    en.update('a', { enabled: false });
    assert.equal((await ca.closed).code, CLOSE.disabled);
    en.rotate('b');
    assert.equal((await cb.closed).code, CLOSE.revoked);
    assert.equal((await connect(sv.port, b.token)).code, 'bad_token', '새 토큰 뒤 옛 토큰');
    en.remove('d');
    assert.equal((await cd.closed).code, CLOSE.revoked);
    assert.equal((await connect(sv.port, d.token)).code, 'bad_token', '지운 입구의 토큰');
  } finally { await sv.close(); }
});

test('이벤트: 상태가 바뀔 때만 entry.session, 턴 끝에 entry.turn 한 번(자기 전달 refs만), entry.delivery는 보낸 입구에만, 범위·구독 거르기, since 다시 받기', async () => {
  const { S, host } = fakeBoard();
  const { en, bind } = mkEntries();
  const sv = await startServer({ entries: en, host }); bind(sv.es);
  const es = sv.es;
  const bump = (id, f) => { const s = S.get(id); f(s.sum, s); es.onSession(s, s.sum); };
  try {
    const e1 = en.create({ name: 'e1', scope: { workspaces: ['wa'], verbs: ['read', 'send'] } });
    const e2 = en.create({ name: 'e2', scope: { verbs: ['read', 'send'] } });
    for (const id of S.keys()) es.onSession(S.get(id), S.get(id).sum); // 기준 잡기(처음 본 세션은 쏟아내지 않는다)
    const c1 = await connect(sv.port, e1.token); await c1.call('entry.hello');
    const c2 = await connect(sv.port, e2.token); await c2.call('entry.hello');
    assert.equal((await c1.call('events.subscribe', { kinds: ['nope'] })).error.code, 'bad_request');
    assert.equal((await c1.call('events.subscribe', { sessions: ['b1'] })).error.code, 'out_of_scope');
    const sub = (await c1.call('events.subscribe', {})).result;
    assert.equal(sub.subscribed, true);
    await c2.call('events.subscribe', { sessions: ['a1'], kinds: ['entry.turn', 'entry.delivery'] });
    // 두 입구가 a1에 보냄
    const d1 = (await c1.call('session.send', { session: 'a1', text: 'one', ref: 'R1' })).result.deliveryId;
    const d2 = (await c2.call('session.send', { session: 'a1', text: 'two', ref: 'R2' })).result.deliveryId;
    es.onDelivery({ deliveryId: d1, sessionId: 'a1', status: 'confirmed', confirmedAt: 1000 });
    es.onDelivery({ deliveryId: d2, sessionId: 'a1', status: 'confirmed', confirmedAt: 1500 }); // 스티어링: 같은 턴 중간에 들어감
    es.onDelivery({ deliveryId: 'dx', sessionId: 'a1', status: 'confirmed' }); // 입구 글이 아님
    bump('a1', (m) => { m.state = 'working'; m.turn = { startedAt: 1000, endedAt: null }; });
    bump('a1', (m) => { m.state = 'working'; }); // 바뀐 것 없음
    bump('b1', (m) => { m.state = 'working'; }); // e1 범위 밖
    bump('a1', (m, s) => { m.turn = { startedAt: 1000, endedAt: 2000 }; m.lastAnswerAt = 2000; s.answer = 'FULL ' + 'x'.repeat(5000); }); // 아직 working(hook이 먼저)
    bump('a1', (m) => { m.state = 'ready'; });
    bump('a1', (m) => { m.state = 'ready'; }); // 같은 턴 다시 알림
    await sleep(80);
    const k1 = c1.events.map((e) => e.event);
    assert.deepEqual(k1, ['entry.delivery', 'entry.session', 'entry.session', 'entry.turn'], JSON.stringify(c1.events).slice(0, 400));
    const t1 = c1.events.find((e) => e.event === 'entry.turn').data;
    assert.equal(t1.answer.length, 5005, '답 전문');
    assert.deepEqual(t1.refs, ['R1'], 'e1에게는 자기 전달 ref만');
    assert.deepEqual(t1.turn, { startedAt: 1000, endedAt: 2000 });
    const k2 = c2.events.map((e) => e.event);
    assert.deepEqual(k2, ['entry.delivery', 'entry.turn'], '구독한 종류·세션만');
    assert.deepEqual(c2.events[1].data.refs, ['R2']);
    assert.equal(c2.events[0].data.deliveryId, d2, '다른 입구의 전달 사건은 받지 않는다');
    // 다음 턴: 이미 실린 전달은 다시 실리지 않는다
    bump('a1', (m) => { m.state = 'working'; m.turn = { startedAt: 3000, endedAt: null }; });
    bump('a1', (m) => { m.state = 'ready'; m.turn = { startedAt: 3000, endedAt: 4000 }; });
    await sleep(50);
    assert.deepEqual(c1.events.filter((e) => e.event === 'entry.turn').at(-1).data.refs, []);
    // since: 끊었다 다시 붙어 놓친 것
    const last = c1.events.at(-1).seq;
    c1.ws.close();
    bump('a1', (m) => { m.state = 'waiting'; m.ask = { kind: 'question', toolUseId: 'q1', questions: [{ question: 'Q?', options: ['a', 'b'] }] }; });
    const c3 = await connect(sv.port, e1.token); await c3.call('entry.hello');
    const r = (await c3.call('events.subscribe', { since: last, boot: sub.boot })).result;
    assert.equal(r.replayed, 1); assert.equal(r.gap, false);
    await sleep(50);
    assert.equal(c3.events[0].event, 'entry.session');
    assert.equal(c3.events[0].data.waitingFor.kind, 'question');
    const r2 = (await c3.call('events.subscribe', { since: 0, boot: 'other-boot' })).result;
    assert.equal(r2.gap, true, '백엔드를 다시 켰으면(boot 다름) 고리가 비어 gap');
    assert.equal(r2.replayed, 0);
  } finally { await sv.close(); }
});

test('entry.message: 구독한 세션의 기록 파일이 커지면 한 번(잠깐 모아서)', async () => {
  const { S, host } = fakeBoard();
  const { en, bind } = mkEntries();
  const sv = await startServer({ entries: en, host }); bind(sv.es);
  try {
    const { token } = en.create({ name: 'e1' });
    for (const id of S.keys()) sv.es.onSession(S.get(id), S.get(id).sum);
    const c = await connect(sv.port, token); await c.call('entry.hello');
    await c.call('events.subscribe', { sessions: ['a1'], kinds: ['entry.message'] });
    const s = S.get('a1');
    s.size = 10; sv.es.onSession(s, s.sum); await sleep(400); // 첫 크기는 기준
    s.size = 20; sv.es.onSession(s, s.sum); sv.es.onSession(s, s.sum); await sleep(400);
    s.size = 20; sv.es.onSession(s, s.sum); await sleep(400);
    assert.deepEqual(c.events.map((e) => [e.event, e.data.sessionId]), [['entry.message', 'a1']]);
  } finally { await sv.close(); }
});

test('기록 나누기·턴 실림 셈(순수)', () => {
  const read = { exists: true, lastSeq: 5, messages: [{ seq: 1, role: 'user', text: 'a' }, { seq: 3, role: 'assistant', text: 'b' }, { seq: 3, role: 'tool_use', tool: 'X', input: {} }, { seq: 5, role: 'tool_result', text: 'r', isError: true }] };
  const p = pageMessages(read, { afterSeq: 1, limit: 1 });
  assert.deepEqual(p.messages.map((m) => [m.seq, m.role]), [[3, 'assistant'], [3, 'tool_use']], '한 줄의 조각은 자르지 않는다');
  assert.equal(p.lastSeq, 3); assert.equal(p.more, true);
  const p2 = pageMessages(read, { afterSeq: 3 });
  assert.equal(p2.lastSeq, 5); assert.equal(p2.more, false); assert.equal(p2.messages[0].isError, true);
  assert.equal(rodeTurn({ confirmedAt: 990 }, { startedAt: 1000, endedAt: 2000 }), true);
  assert.equal(rodeTurn({ confirmedAt: 1500 }, { startedAt: 1000, endedAt: 2000 }), true, '스티어링');
  assert.equal(rodeTurn({ confirmedAt: 2500 }, { startedAt: 1000, endedAt: 2000 }), false);
  assert.equal(rodeTurn({ sentAt: null }, { startedAt: 1000, endedAt: 2000 }), false);
  assert.equal(inScope({ scope: { workspaces: 'all' } }, 'x', {}), true);
});

// 판 백엔드 쪽 겹(entry-host.mjs): 가짜 백엔드로 길만 본다
function fakeBackend(extra = {}) {
  const calls = { enqueue: [], thread: [], touch: 0, onHuman: 0, held: 0, events: [], answer: [], checkBlocked: 0 };
  const s = { sessionId: 'S1', name: 'w1', kind: 'claude', cwd: 'C:/x', workspaceKey: 'wa', rt: { term: { status: 'blocked' }, pendingAsk: null, lastAnswer: 'ans', answerSource: 'hook' } };
  const b = {
    sessions: new Map([['S1', s]]), cfg: { claudeProjects: 'C:/none' },
    hooked: () => true, workParentOf: () => null, summary: () => ({}),
    queue: { enqueue: (sid, text, o) => { calls.enqueue.push({ sid, text, o }); return { deliveryId: 'dd1', status: 'queued' }; }, items: new Map() },
    features: { thread: { add: (it) => { calls.thread.push(it); return { itemId: 't1' }; } } },
    decisions: { onHuman: () => calls.onHuman++, takeHeld: () => { calls.held++; return null; } },
    touch: () => calls.touch++, store: { addEvent: (...a) => calls.events.push(a), getDelivery: () => null, workspaces: () => [] },
    checkBlocked: async () => { calls.checkBlocked++; }, answer: async (p) => { calls.answer.push(p); return { sent: true, label: '1. red' }; },
    log: () => {}, ...extra,
  };
  return { b, s, calls };
}

test('입구 글은 사람 글이 아니다: 판 대기열 origin entry, Thread source entry + 입구 이름, 손댐·결정 카드 닫기·모아 둔 답 싣기 없음', () => {
  const { b, s, calls } = fakeBackend();
  const { en } = mkEntries();
  const h = entryHost(b, { entries: en });
  const r = h.send(s, '[bot] hi', { steer: false, via: 'bot', entryId: 'en1', ref: 'R', shown: 'hi' });
  assert.equal(r.deliveryId, 'dd1');
  assert.deepEqual(calls.enqueue[0].o.origin, { kind: 'entry', via: 'en1', ref: 'R' });
  assert.equal(calls.enqueue[0].text, '[bot] hi');
  assert.equal(calls.thread[0].source, 'entry'); assert.equal(calls.thread[0].via, 'bot'); assert.equal(calls.thread[0].text, 'hi');
  assert.deepEqual([calls.touch, calls.onHuman, calls.held], [0, 0, 0], '사람 글이 하는 일을 하지 않는다');
  // 판 send(사람 글)는 하는 일: 비교로 같은 가짜에서 확인
  assert.ok(Backend.prototype.send.toString().includes('this.decisions.onHuman(s.sessionId'), '사람 글 길은 결정 카드의 답인지 본다(입구 길과 다르다)');
});

test('입구 답하기: 질문 창(AskUserQuestion)만. 권한·계획·신뢰·워크트리 나가기는 not_question, hook 없으면 answer_in_terminal, 다른 질문이면 stale', async () => {
  const { en } = mkEntries();
  const ent = { name: 'bot' };
  const run = async (rt, p = { choice: 1 }, extra) => { const { b, s, calls } = fakeBackend(extra); Object.assign(s.rt, rt); try { return { r: await entryHost(b, { entries: en }).answer(s, p, ent), calls }; } catch (e) { return { err: e.code, calls }; } };
  assert.equal((await run({ pendingAsk: { kind: 'permission', toolUseId: 'p1' } })).err, 'not_question');
  assert.equal((await run({ pendingAsk: { kind: 'plan', toolUseId: 'p1' } })).err, 'not_question');
  assert.equal((await run({ trustScreen: true })).err, 'not_question');
  assert.equal((await run({ worktreeExit: { at: 1 } })).err, 'not_question');
  assert.equal((await run({ pendingAsk: { kind: 'question', toolUseId: 'q' } }, { choice: 1 }, { hooked: () => false })).err, 'answer_in_terminal');
  const none = await run({});
  assert.deepEqual(none.r, { sent: false, reason: 'no_pending_ask' });
  assert.equal(none.calls.checkBlocked, 1, '막힌 화면을 한 번 더 읽는다(판 규칙)');
  assert.deepEqual((await run({ pendingAsk: { kind: 'question', toolUseId: 'q' } }, { toolUseId: 'other', choice: 1 })).r, { sent: false, reason: 'stale' });
  const ok = await run({ pendingAsk: { kind: 'question', toolUseId: 'q' } }, { choice: 2 });
  assert.deepEqual(ok.r, { sent: true, label: '1. red' });
  assert.deepEqual([ok.calls.answer[0].toolUseId, ok.calls.answer[0].by, ok.calls.answer[0].via, ok.calls.answer[0].choice], ['q', 'entry', 'bot', 2]);
  // 실측: 질문 hook이 터미널 막힘보다 10ms 먼저 온다. not_blocked면 잠깐 다시 해 보고, 끝내 안 막히면 not_blocked 그대로
  { let n = 0; const { b, s, calls } = fakeBackend({ answer: async (p) => { calls.answer.push(p); return ++n < 3 ? { sent: false, reason: 'not_blocked' } : { sent: true, label: '2. Blue' }; } });
    s.rt.pendingAsk = { kind: 'question', toolUseId: 'q' };
    assert.deepEqual(await entryHost(b, { entries: en, answerRetryMs: 1 }).answer(s, { choice: 2 }, ent), { sent: true, label: '2. Blue' });
    assert.equal(calls.answer.length, 3); }
  { const { b, s, calls } = fakeBackend({ answer: async (p) => { calls.answer.push(p); return { sent: false, reason: 'not_blocked' }; } });
    s.rt.pendingAsk = { kind: 'question', toolUseId: 'q' };
    assert.deepEqual(await entryHost(b, { entries: en, answerRetryMs: 1 }).answer(s, { choice: 2 }, ent), { sent: false, reason: 'not_blocked' });
    assert.equal(calls.answer.length, 13, '처음 한 번 + 12번'); }
});

test('판 기록: 입구 전달은 origin entry·via(입구 ID)·via_ref로, Thread 줄은 via(입구 이름)로 남는다', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'entry-db-'));
  const st = new Store(path.join(dir, 'board.db'));
  try {
    const q = new DeliveryQueue({ store: st, adapter: {}, view: () => ({ closed: true }), cfg: {} });
    const d = q.enqueue('S1', 'hi', { origin: { kind: 'entry', via: 'en1', ref: 'R9' } });
    const row = st.getDelivery(d.deliveryId);
    assert.deepEqual([row.origin, row.via, row.viaRef, row.fromSession], ['entry', 'en1', 'R9', null]);
    const h = q.enqueue('S1', 'human', { origin: { kind: 'human' } });
    assert.equal(st.getDelivery(h.deliveryId).via, undefined);
    const th = new ThreadLog({ store: st, broadcast: () => {}, runtimeOf: () => null });
    const it = th.add({ source: 'entry', via: 'bot', text: 'hi', targets: ['@w1'], deliveries: [] });
    assert.deepEqual([it.source, it.via], ['entry', 'bot']);
    const it2 = th.add({ source: 'bar', via: 'bot', text: 'x' });
    assert.equal(it2.via, undefined, '사람 글에는 via가 없다');
    q.stop(); await sleep(50);
  } finally { st.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('덤: 판 API session.answer·session.kill·session.messages는 정본대로 sessionId도 받는다(코드는 session만 받았다). 판 API 길의 답에는 입구 표시(by entry)를 달 수 없다', async () => {
  const seen = [];
  const b = Object.create(Backend.prototype);
  Object.assign(b, { answer: async (p) => { seen.push(['answer', p]); return {}; }, kill: async (p) => { seen.push(['kill', p]); return {}; }, resolve: (r) => { seen.push(['resolve', r]); throw Object.assign(new Error('x'), { code: 'not_found' }); } });
  const h = Backend.prototype.handlers.call(Object.assign(b, { features: null, branch: null, sleeper: null, web: null }));
  await h['session.answer']({ sessionId: 'S1', choice: 1, by: 'entry', via: 'x' });
  await h['session.kill']({ sessionId: 'S1', confirm: true });
  assert.throws(() => h['session.messages']({ sessionId: 'S1' }));
  assert.equal(seen[0][1].session, 'S1'); assert.equal(seen[0][1].by, undefined); assert.equal(seen[0][1].via, undefined);
  assert.equal(seen[1][1].session, 'S1');
  assert.deepEqual(seen[2], ['resolve', 'S1']);
});
