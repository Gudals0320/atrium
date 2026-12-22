// P400: 판 업데이트 동안의 hook 실패. 판 포트는 hook 앞문(worker thread)이 받아, 주 스레드가 막혀도 hook과 /health에 곧바로 답한다.
// 2026-11-29 실제 판: 새 백엔드가 포트를 연 뒤 41초 동안 초기화에 묶여 PreToolUse hook이 "did not finish"(도구 호출이 막힘)였고,
// /health도 답하지 않아 다시 뜬 창이 백엔드를 하나 더 띄우려 했다("이미 실행 중"으로 실패).
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { spawn } from 'node:child_process';
import WebSocket, { WebSocketServer } from 'ws';
import { HookFront } from '../src/hook-front.mjs';
import { watchLoop, phaseClock } from '../src/loop-watch.mjs';
import { isLocalProcess as webLocal } from '../src/web.mjs';
import { isLocalProcess } from '../src/local-req.mjs';
import { Backend } from '../src/backend.mjs';
import { waitReady, connect } from '../src/client.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const block = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); // 주 스레드를 막는다
const freePort = () => new Promise((r) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
function req(port, { method = 'GET', path = '/', body = null, headers = {}, agent = undefined, timeout = 3000 } = {}) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const r = http.request({ host: '127.0.0.1', port, path, method, agent, headers: { ...(body ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) } : {}), ...headers } }, (res) => {
      let s = ''; res.on('data', (d) => { s += d; }); res.on('end', () => resolve({ status: res.statusCode, body: s, headers: res.headers, ms: Date.now() - t0 }));
    });
    r.setTimeout(timeout, () => { r.destroy(); resolve({ error: 'timeout', ms: Date.now() - t0 }); });
    r.on('error', (e) => resolve({ error: e.code || e.message, ms: Date.now() - t0 }));
    r.end(body || undefined);
  });
}
const pre = (cmd = 'echo hi') => JSON.stringify({ hook_event_name: 'PreToolUse', session_id: 's1', tool_name: 'Bash', tool_input: { command: cmd }, tool_use_id: 't1' });
const post = () => JSON.stringify({ hook_event_name: 'PostToolUse', session_id: 's1', tool_name: 'Bash' });
async function front(opts = {}) {
  const port = await freePort();
  const got = [];
  const f = new HookFront({ port, deadlineMs: 300, onHook: (m) => { got.push(m); if (opts.onHook) opts.onHook(m, f); }, ...opts.front });
  await f.start();
  return { f, port, got };
}
function innerServer(handler) {
  const s = http.createServer(handler);
  return new Promise((r) => s.listen(0, '127.0.0.1', () => r(s)));
}

test('앞문: hook에는 곧바로 빈 200, 본문·머리글은 주 스레드로 간다. PreToolUse는 주 스레드의 결정을 싣는다', async () => {
  const { f, port, got } = await front({ onHook: (m, fr) => { if (m.wait) fr.answer(m.id, m.raw.includes('atrium') ? { hookSpecificOutput: { permissionDecision: 'allow' } } : null); } });
  try {
    const a = await req(port, { method: 'POST', path: '/hooks/claude', body: post(), headers: { authorization: 'Bearer x', 'x-mt-session': 'sid1' } });
    assert.equal(a.status, 200); assert.equal(a.body, '');
    const b = await req(port, { method: 'POST', path: '/hooks/claude', body: pre('atrium me') });
    assert.equal(b.status, 200); assert.deepEqual(JSON.parse(b.body), { hookSpecificOutput: { permissionDecision: 'allow' } });
    assert.match(b.headers['content-type'], /json/);
    const c = await req(port, { method: 'POST', path: '/hooks/claude?x=1', body: pre('ls') });
    assert.equal(c.status, 200); assert.equal(c.body, '');
    await sleep(50);
    assert.equal(got.length, 3);
    assert.equal(got[0].headers.authorization, 'Bearer x'); assert.equal(got[0].headers['x-mt-session'], 'sid1');
    assert.equal(got[0].wait, false); assert.equal(got[1].wait, true);
    assert.equal(JSON.parse(got[1].raw).tool_input.command, 'atrium me');
  } finally { await f.close(); }
});

test('앞문: 주 스레드가 막혀도 hook과 /health는 기한 안에 답한다(PreToolUse는 기한 뒤 빈 200)', async () => {
  const { f, port } = await front();
  const child = spawn(process.execPath, ['-e', `
    const http = require('http'); const port = ${port}; const out = [];
    const one = (path, method, body) => new Promise((res) => { const t0 = Date.now(); const r = http.request({ host: '127.0.0.1', port, path, method, headers: body ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) } : {} }, (x) => { x.resume(); x.on('end', () => res({ path, s: x.statusCode, ms: Date.now() - t0 })); }); r.setTimeout(2000, () => { r.destroy(); res({ path, s: 'timeout', ms: 2000 }); }); r.on('error', (e) => res({ path, s: e.code })); r.end(body); });
    process.stdout.write('ready\\n');
    setTimeout(async () => { const all = []; for (let i = 0; i < 8; i++) { all.push(one('/hooks/claude', 'POST', ${JSON.stringify(pre())})), all.push(one('/hooks/claude', 'POST', ${JSON.stringify(post())})), all.push(one('/health', 'GET')); await new Promise((r) => setTimeout(r, 100)); } process.stdout.write(JSON.stringify(await Promise.all(all))); }, 200);
  `], { stdio: ['ignore', 'pipe', 'inherit'] });
  try {
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    while (!out.includes('ready')) await sleep(10);
    block(2500); // 주 스레드가 2.5초 막힌다(뜨는 중 초기화·업데이트 준비 흉내). hook 시간 제한은 2초
    await new Promise((r) => child.on('exit', r));
    const rows = JSON.parse(out.slice(out.indexOf('ready') + 6));
    assert.equal(rows.length, 24);
    for (const r of rows) { assert.equal(r.s, 200, JSON.stringify(r)); assert.ok(r.ms < 1000, JSON.stringify(r)); }
  } finally { child.kill(); await f.close(); }
});

test('앞문: 다른 연결은 바이트 그대로 안쪽 서버로 잇고(Host·루프백 그대로), 안쪽 서버가 뜨기 전 연결은 붙잡았다 잇는다', async () => {
  const { f, port } = await front();
  let seen = null;
  const inner = await innerServer((rq, rs) => { seen = { host: rq.headers.host, addr: rq.socket.remoteAddress, local: isLocalProcess(rq, port) }; rs.writeHead(201, { 'x-y': 'z' }); rs.end('inner ' + rq.url); });
  try {
    const early = req(port, { path: '/web/x' }); // 안쪽 서버를 알리기 전
    await sleep(200);
    f.setInner(inner.address().port);
    const a = await early;
    assert.equal(a.status, 201); assert.equal(a.body, 'inner /web/x'); assert.equal(a.headers['x-y'], 'z');
    assert.deepEqual(seen, { host: `127.0.0.1:${port}`, addr: '127.0.0.1', local: true });
    const big = 'x'.repeat(300000);
    const b = await req(port, { method: 'POST', path: '/branch/child', body: JSON.stringify({ big }) });
    assert.equal(b.status, 201); assert.equal(b.body, 'inner /branch/child');
    // keep-alive: 같은 연결로 /health 다음에 다른 요청이 오면 그 요청부터 안쪽 서버로
    const agent = new http.Agent({ keepAlive: true, maxSockets: 1 });
    const h = await req(port, { path: '/health', agent });
    assert.equal(h.status, 200); assert.equal(JSON.parse(h.body).pid, process.pid);
    const n = await req(port, { path: '/after', agent });
    assert.equal(n.body, 'inner /after');
    agent.destroy();
  } finally { await f.close(); inner.close(); }
});

test('앞문: WebSocket(판 API)도 안쪽 서버로 이어진다', async () => {
  const { f, port } = await front();
  const inner = await innerServer((rq, rs) => { rs.writeHead(404); rs.end(); });
  const wss = new WebSocketServer({ server: inner });
  wss.on('connection', (ws, rq) => ws.on('message', (d) => ws.send('echo ' + d + ' ' + rq.url)));
  f.setInner(inner.address().port);
  try {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/api?token=t`);
    await new Promise((r, j) => { ws.on('open', r); ws.on('error', j); });
    const got = new Promise((r) => ws.once('message', (d) => r(String(d))));
    ws.send('hi');
    assert.equal(await got, 'echo hi /api?token=t');
    ws.close();
  } finally { wss.close(); await f.close(); inner.close(); }
});

test('앞문: 브라우저·앞단 프록시를 거친 hook은 403(isLocalProcess), 깨진 요청은 400, 큰 본문은 옛 길처럼 빈 200', async () => {
  const { f, port, got } = await front();
  try {
    assert.equal((await req(port, { method: 'POST', path: '/hooks/claude', body: post(), headers: { origin: 'http://evil.example' } })).status, 403);
    assert.equal((await req(port, { method: 'POST', path: '/hooks/claude', body: post(), headers: { 'x-forwarded-for': '1.2.3.4' } })).status, 403);
    assert.equal((await req(port, { method: 'POST', path: '/hooks/claude', body: post(), headers: { host: 'evil:1' } })).status, 403);
    const raw = await new Promise((r) => { const s = net.connect(port, '127.0.0.1', () => s.write('POST /hooks/claude HTTP/9\r\n\r\n')); let b = ''; s.on('data', (d) => { b += d; }); s.on('close', () => r(b)); });
    assert.match(raw, /^HTTP\/1\.1 400/);
    const big = await req(port, { method: 'POST', path: '/hooks/claude', headers: { 'content-type': 'application/json', 'content-length': String(9 * 1024 * 1024) }, body: null, timeout: 2000 });
    assert.equal(big.status, 200);
    await sleep(50);
    assert.equal(got.length, 0, '막은 hook은 주 스레드로 가지 않는다');
  } finally { await f.close(); }
});

test('앞문: chunked 본문과 한 연결의 여러 hook(차례대로)', async () => {
  const { f, port, got } = await front({ onHook: (m, fr) => { if (m.wait) setTimeout(() => fr.answer(m.id, { n: got.length }), 30); } });
  try {
    const out = await new Promise((r) => {
      const s = net.connect(port, '127.0.0.1', () => {
        const b1 = post(), b2 = pre();
        s.write(`POST /hooks/claude HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nTransfer-Encoding: chunked\r\n\r\n${b1.length.toString(16)}\r\n${b1}\r\n0\r\n\r\n`);
        s.write(`POST /hooks/claude HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nContent-Length: ${b2.length}\r\nConnection: close\r\n\r\n${b2}`);
      });
      let b = ''; s.on('data', (d) => { b += d; }); s.on('close', () => r(b));
    });
    const replies = out.split('HTTP/1.1 ').filter(Boolean);
    assert.equal(replies.length, 2);
    assert.match(replies[0], /^200 OK[\s\S]*Content-Length: 0/);
    assert.match(replies[1], /^200 OK[\s\S]*Connection: close[\s\S]*\{"n":2\}$/);
    assert.equal(got.length, 2); assert.equal(JSON.parse(got[0].raw).hook_event_name, 'PostToolUse');
  } finally { await f.close(); }
});

test('앞문: 같은 포트를 둘이 열면 늦은 쪽은 EADDRINUSE로 실패하고, 닫으면 포트가 비고 기다리던 PreToolUse는 빈 200을 받는다', async () => {
  const { f, port } = await front({ front: { deadlineMs: 5000 } });
  const g = new HookFront({ port });
  await assert.rejects(() => g.start(), (e) => e.code === 'EADDRINUSE');
  const waiting = req(port, { method: 'POST', path: '/hooks/claude', body: pre() });
  await sleep(100);
  await f.close();
  const w = await waiting;
  assert.equal(w.status, 200); assert.equal(w.body, '');
  assert.equal((await req(port, { path: '/health' })).error, 'ECONNREFUSED');
});

test('isLocalProcess는 local-req.mjs 한 곳(web.mjs는 같은 함수를 내보낸다)', () => {
  assert.equal(webLocal, isLocalProcess);
});

test('주 스레드 막힘 진단: 막힌 시간을 한 줄로, 자주면 수와 가장 긴 값으로. 뜰 때 단계 시계', async () => {
  const lines = [];
  const stop = watchLoop({ log: (m) => lines.push(m), everyMs: 20, warnMs: 150, minGapMs: 0 });
  await sleep(60); block(300); await sleep(80);
  stop();
  assert.equal(lines.length, 1); assert.match(lines[0], /^event loop blocked \d+ms, cpu \d+ms/);
  let t = 0; const clock = phaseClock(() => t);
  t = 100; clock.mark('front'); t = 5100; clock.mark('store'); t = 5200; clock.mark('rest');
  assert.equal(clock.line(300), 'start phases (ms, total 5200): store 5000');
  assert.deepEqual(clock.phases(), [['front', 100], ['store', 5000], ['rest', 100]]);
});

test('/health: 판 본체가 다 뜨기 전에는 ready false, setReady 뒤 true. client.waitReady는 ready까지 기다리고 connect도 기다린다', async () => {
  const { f, port } = await front();
  try {
    assert.deepEqual(JSON.parse((await req(port, { path: '/health' })).body), { ok: true, pid: process.pid, ready: false });
    const t0 = Date.now();
    const waiting = waitReady(port, 5000);
    setTimeout(() => f.setReady(), 600);
    const h = await waiting;
    assert.equal(h.ready, true); assert.ok(Date.now() - t0 >= 500, '준비될 때까지 기다렸다');
    // ready 칸이 없는 옛 답은 곧바로 준비된 것으로 본다
    const old = await innerServer((rq, rs) => { rs.writeHead(200, { 'content-type': 'application/json' }); rs.end(JSON.stringify({ ok: true, pid: 1 })); });
    const t1 = Date.now(); assert.equal((await waitReady(old.address().port, 5000)).pid, 1); assert.ok(Date.now() - t1 < 500);
    old.close();
  } finally { await f.close(); }
});

test('client.connect: 뜨는 중(ready false)이면 다 뜰 때까지 기다린 뒤 API를 연다', async () => {
  const { f, port } = await front();
  const inner = await innerServer((rq, rs) => { rs.writeHead(404); rs.end(); });
  const wss = new WebSocketServer({ server: inner });
  wss.on('connection', (ws) => ws.on('message', (d) => { const m = JSON.parse(String(d)); ws.send(JSON.stringify({ id: m.id, result: { ok: m.method } })); }));
  f.setInner(inner.address().port);
  const dir = (await import('node:fs')).mkdtempSync((await import('node:path')).join((await import('node:os')).tmpdir(), 'p400-'));
  const fs = await import('node:fs'); const path = await import('node:path');
  const cfg = { profile: 'dev', dataDir: dir, backendFile: path.join(dir, 'backend.json') };
  fs.writeFileSync(cfg.backendFile, JSON.stringify({ pid: process.pid, port, token: 't' }));
  try {
    setTimeout(() => f.setReady(), 700);
    const t0 = Date.now();
    const c = await connect(cfg);
    assert.ok(Date.now() - t0 >= 600, 'ready까지 기다렸다');
    assert.deepEqual(await c.call('backend.status'), { ok: 'backend.status' });
    c.close();
  } finally { wss.close(); inner.close(); await f.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

// 판 본체 쪽(onFrontHook·openHooks): 뜨는 동안 받은 hook은 다 뜬 뒤 차례대로 처리하고, 멈추기 시작한 뒤의 hook은 처리하지 않는다
function stubBoard() {
  const b = Object.create(Backend.prototype);
  b.cfg = { port: 1 }; b.hookBox = []; b.hooksOpen = false; b.hooksClosed = false; b.logs = [];
  b.log = (...m) => b.logs.push(m.join(' '));
  b.answers = []; b.done = [];
  b.front = { deadlineMs: 800, answer: (id, body) => b.answers.push([id, body]), setReady: () => { b.ready = true; } };
  b.preToolAllow = (h, raw) => (raw.includes('atrium') ? { allow: true } : null);
  b.processHook = (h, raw, given) => b.done.push([JSON.parse(raw).n, given]);
  return b;
}
test('판 본체: 뜨는 동안 받은 hook은 openHooks 때 받은 차례로, PreToolUse 결정은 곧바로 앞문에. 멈추기 시작한 뒤의 hook은 버린다', async () => {
  const b = stubBoard();
  const now = Date.now();
  b.onFrontHook({ id: 1, at: now, headers: {}, raw: JSON.stringify({ n: 1, e: 'PostToolUse' }), wait: false });
  b.onFrontHook({ id: 2, at: now, headers: {}, raw: JSON.stringify({ n: 2, e: 'PreToolUse', c: 'atrium me' }), wait: true });
  b.onFrontHook({ id: 3, at: now - 5000, headers: {}, raw: JSON.stringify({ n: 3, e: 'PreToolUse', c: 'atrium me' }), wait: true }); // 앞문이 이미 빈 200으로 답한 늦은 결정
  assert.deepEqual(b.answers, [[2, { allow: true }], [3, { allow: true }]]);
  assert.deepEqual(b.done, [], '다 뜨기 전에는 처리하지 않는다');
  b.openHooks();
  assert.equal(b.ready, true, '/health ready');
  assert.deepEqual(b.done, [[1, false], [2, true], [3, false]], '받은 차례로, Claude Code가 받은 결정만 boardAllow');
  assert.match(b.logs.join('\n'), /hooks received while starting: 3/);
  b.onFrontHook({ id: 4, at: Date.now(), headers: {}, raw: JSON.stringify({ n: 4 }), wait: false });
  await sleep(20);
  assert.deepEqual(b.done.map((x) => x[0]), [1, 2, 3, 4], '다 뜬 뒤에는 곧바로');
  b.hooksClosed = true;
  b.onFrontHook({ id: 5, at: Date.now(), headers: {}, raw: JSON.stringify({ n: 5 }), wait: false });
  await sleep(20);
  assert.equal(b.done.length, 4, '멈추기 시작한 뒤의 hook은 처리하지 않는다');
});
