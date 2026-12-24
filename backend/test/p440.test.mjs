// P440 단위 시험(A): 보낸 글 거두기·바꾸기·--ttl·묵은 글 머리(사람 결정 2026-12-03 카드 #1040, 리드 go)와 peer 조건(2026-12-03).
//   실제 판 12-03: OmO goal 워커에게 간 head 승인(d6891c7e059)이 몇 시간 판 대기열에 묶였고, 같은 승인이 --wait 답으로 먼저 갔다. 보낸 쪽은 거둘 길이 없었다.
// 불변식: 에이전트는 자기가 보낸 아직 대기 중인 글만 거두거나 바꾼다(판 글·사람 글·남의 글·일의 첫 지시는 거절, 들어간 글은 already_sent),
//   일의 첫 지시는 거두지도 바꾸지도 --ttl을 걸지도 않는다(일이 빈 채 열려 남지 않는다), 바꿔도 차례는 그대로, 거둔 글은 보낸 쪽 잃음 알림이 없다,
//   --ttl이 지나면 맨 앞이 아니어도 cancelled(ttl)과 보낸 쪽 알림, 10분(설정) 넘게 기다린 에이전트 글만 넣을 때 머리 한 줄(한 번, --raw·판·사람 글은 아님),
//   덧붙인 지시를 거두거나·만료되거나·바꾸면 그 일의 followups.md에 한 줄, 병합 일의 덧붙임 목록은 들어가지 않은 글을 뺀다
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import { Store } from '../src/store.mjs';
import { DeliveryQueue } from '../src/delivery.mjs';
import { newRuntime, applyTermStatus, deriveState } from '../src/state.mjs';
import { workspaceOf } from '../src/git.mjs';
import { Branch } from '../src/branch.mjs';
import { isBoardNotice } from '../src/text.mjs';
import { parseTtl } from '../src/agent-verbs.mjs';
import { QueueNotice, staleHeadText } from '../src/queue-notice.mjs';
import { ORCH_SUB_VERBS, VERB_OP } from '../src/orchestration.mjs';
import { VERB_NAMES, CONTRACT_VERSION } from '../src/cli-contract.mjs';
import { until } from './wait.mjs';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const CHILD = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'atrium-child.mjs');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-p440-'));
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

// 진짜 저장소·대기열·Branch, 가짜 터미널(send만 센다). 받는 세션은 working이면 판 대기열에 남는다
async function board(cfgExtra = {}) {
  const dir = tmp();
  const store = new Store(path.join(dir, 'board.db'));
  const ws = await workspaceOf(dir);
  try { store.insertWorkspace({ ...ws, createdAt: 1 }); } catch {}
  const cfg = { profile: 'dev', terminalSession: 'atrium-dev-p440test', port: 0, dataDir: dir, sessionsDir: path.join(dir, 'sessions'), inputQuietMs: 3000, submitConfirmMs: 300, deliveryMaxWaitMs: 600000, submitRetries: 0, language: 'ko', ...cfgExtra };
  const sent = [];
  const b = {
    cfg, apiToken: 'board-api-token', store, sessions: new Map(), bus: new EventEmitter(), killing: new Set(),
    api: { broadcast: () => {} }, log: () => {}, requireTerminal: () => {}, boardLang: () => 'ko',
    adapter: { backend: 'hc', connected: true, readScreen: async () => '' },
    hooked: (s) => s.rt.hooked !== false,
    summary: (s) => { const d = deriveState(s.rt); return { state: d.state, ask: d.ask || null, error: d.error || null }; },
    ensureLink(from, to, patch = {}) { let l = store.linkByPair(from, to); if (!l) { l = { linkId: 'l' + crypto.randomBytes(4).toString('hex'), from, to, role: patch.role ?? null, spawned: !!patch.spawned, observed: !!patch.observed, createdAt: Date.now() }; store.insertLink(l); } return store.getLink(l.linkId); },
    linkEvent(l, kind, text = null, data = null) { return store.addLinkEvent(l.linkId, kind, text, data); },
    broadcastSession(s) { if (b.sessions.has(s.sessionId)) b.bus.emit('session', s, b.summary(s)); },
    closeSession(s) { b.sessions.delete(s.sessionId); },
  };
  const add = (name, { kind = 'claude', parent = null, state = 'idle' } = {}) => {
    const s = { sessionId: crypto.randomUUID(), name, cwd: dir, paneId: name + ':p1', agentName: name, permissionMode: 'manual', kind, origin: 'board', parentSessionId: parent, workspaceKey: ws.key, rt: newRuntime({ kind, hooked: false }), createdAt: Date.now() };
    s.rt.term.present = true; s.rt.phase = 'running'; applyTermStatus(s.rt, state);
    store.insertSession({ ...s, settingsPath: '', hookToken: '', runtime: s.rt });
    b.sessions.set(s.sessionId, s);
    return s;
  };
  b.queue = new DeliveryQueue({
    store, cfg,
    view: (sid) => { const s = b.sessions.get(sid); if (!s) return { closed: true }; return { state: deriveState(s.rt).state, agentPresent: true, termConnected: true, lastUserInputAt: 0, closed: false, kind: s.kind, hooked: false }; },
    send: async (sid, text) => { sent.push({ sid, text }); const s = b.sessions.get(sid); if (s) { applyTermStatus(s.rt, 'working'); b.queue.onAgentWorking(sid); } },
  });
  b.queue.on('delivery', (d) => { if (['confirmed', 'unconfirmed', 'failed', 'cancelled'].includes(d.status)) b.branch.onDeliveryEnd(d); });
  b.branch = new Branch(b, { readyWaitMs: 30, submitWaitMs: 10, noticeBatchMs: 20, lostBatchMs: 20, verbs: { pollMs: 15, settleMs: 200, turnGraceMs: 100, answerGraceMs: 100 } });
  b.queueNotice = new QueueNotice(b).wire(b.queue);
  b.queue.start();
  const notices = (sid) => store.db.prepare('SELECT * FROM deliveries WHERE session_id = ? ORDER BY created_at').all(sid).filter((r) => isBoardNotice(r.text));
  const stop = async () => { b.queue.stop(); await tick(60); store.close(); };
  return { b, store, add, sent, notices, stop, dir };
}
const codeOf = async (p) => { try { await p; return 'ok'; } catch (e) { return e.code || e.message; } };

test('P440 parseTtl: 1분~7일(s·m·h·d), 밖이나 꼴이 틀리면 null', () => {
  assert.equal(parseTtl('30m'), 30 * 60000);
  assert.equal(parseTtl('2h'), 7200000);
  assert.equal(parseTtl('1d'), 86400000);
  assert.equal(parseTtl('90s'), 90000);
  assert.equal(parseTtl('30s'), null);
  assert.equal(parseTtl('8d'), null);
  assert.equal(parseTtl('soon'), null);
});

test('P440 계약: cancel 동사가 계약 17·VERB_OP·자체 오케스트레이션 하위 허용 동사에 있다', () => {
  assert.equal(CONTRACT_VERSION, 20); // 모델 이름을 정확히 받아 20. 병합 봇을 걷어 19.
  assert.ok(VERB_NAMES.includes('cancel'));
  assert.equal(VERB_OP.cancel, 'cancel');
  assert.ok(ORCH_SUB_VERBS.includes('cancel'));
});

test('P440 --ttl: 지나면 맨 앞이 아니어도 cancelled(ttl), 저장소에 expires_at, 보낸 세션에 잃음 알림 한 줄', async () => {
  const k = await board();
  try {
    const lead = k.add('lead'); const w = k.add('w', { state: 'working' });
    const v = k.b.branch.verbs;
    const a = await v.prompt(lead, { name: 'w', text: '앞 글: 그대로 둔다' });
    const x = await v.prompt(lead, { name: 'w', text: 'ttl 글: 늦으면 버린다', ttl: '1m' });
    assert.ok(x.expiresAt > Date.now());
    assert.ok(k.store.getDelivery(x.deliveryId).expiresAt, 'expires_at 저장');
    assert.equal(x.earlier.length, 1); assert.equal(x.earlier[0].deliveryId, a.deliveryId); // 앞서 보낸 대기 글을 알린다(대체하지 않는다)
    k.b.queue.items.get(x.deliveryId).expiresAt = Date.now() - 1; // 시간이 지났다
    await until(() => k.store.getDelivery(x.deliveryId).status === 'cancelled', 3000);
    assert.equal(k.store.getDelivery(x.deliveryId).reason, 'ttl');
    assert.equal(k.store.getDelivery(a.deliveryId).status, 'queued', '앞 글(맨 앞)은 그대로');
    await until(() => k.notices(lead.sessionId).length === 1, 3000);
    assert.match(k.notices(lead.sessionId)[0].text, /cancelled: ttl/);
  } finally { await k.stop(); }
});

test('P440 --ttl은 새 일의 첫 지시·--steer·--wait에는 거절(보내지 않는다)', async () => {
  const k = await board();
  try {
    const lead = k.add('lead'); k.add('w', { parent: null, state: 'working' });
    const v = k.b.branch.verbs;
    assert.equal(await codeOf(v.prompt(lead, { name: 'w', text: 'x', ttl: '10m', steer: true })), 'bad_request');
    assert.equal(await codeOf(v.prompt(lead, { name: 'w', text: 'x', ttl: '1x' })), 'bad_request');
    const sub = k.add('sub', { parent: lead.sessionId, state: 'idle' });
    const before = k.store.db.prepare('SELECT COUNT(*) n FROM deliveries WHERE session_id = ?').get(sub.sessionId).n;
    assert.equal(await codeOf(v.prompt(lead, { name: 'sub', text: '새 일', ttl: '10m' })), 'bad_request');
    assert.equal(k.store.db.prepare('SELECT COUNT(*) n FROM deliveries WHERE session_id = ?').get(sub.sessionId).n, before, '거절하면 넣지 않는다');
    assert.equal(k.store.db.prepare('SELECT COUNT(*) n FROM work_units WHERE to_session = ?').get(sub.sessionId).n, 0, '일도 만들지 않는다');
  } finally { await k.stop(); }
});

test('P440 atrium cancel: 내 대기 글만 거둔다(cancelled user, 보낸 쪽 알림 없음). 남의 글·판 글·들어간 글은 거절', async () => {
  const k = await board();
  try {
    const lead = k.add('lead'); const other = k.add('other'); const w = k.add('w', { state: 'working' });
    const v = k.b.branch.verbs;
    const a = await v.prompt(lead, { name: 'w', text: '거둘 글' });
    const o = await v.prompt(other, { name: 'w', text: '남의 글' });
    const n = k.b.queue.enqueue(w.sessionId, '[Atrium] 판 알림'); // 판 글(origin board)
    assert.equal(await codeOf(v.cancel(lead, { id: o.deliveryId })), 'not_yours');
    assert.equal(await codeOf(v.cancel(lead, { id: n.deliveryId })), 'not_yours');
    assert.equal(await codeOf(v.cancel(lead, { id: 'dnope' })), 'not_found');
    const r = await v.cancel(lead, { id: a.deliveryId });
    assert.equal(r.status, 'cancelled'); assert.equal(r.name, 'w');
    assert.equal(k.store.getDelivery(a.deliveryId).reason, 'user');
    assert.equal(await codeOf(v.cancel(lead, { id: a.deliveryId })), 'already_sent'); // 이미 끝남
    await tick(150);
    assert.equal(k.notices(lead.sessionId).length, 0, '거둔 글은 보낸 쪽 잃음 알림이 없다');
    // 들어간 글
    applyTermStatus(w.rt, 'idle'); k.b.queue.poke(w.sessionId);
    await until(() => k.store.getDelivery(o.deliveryId).status === 'confirmed', 3000);
    const o2 = k.store.getDelivery(o.deliveryId);
    assert.equal(await codeOf(v.cancel(other, { id: o2.deliveryId })), 'already_sent');
  } finally { await k.stop(); }
});

test('P440 --replace: 글만 바꾸고 차례는 그대로, 들어간 글은 already_sent, 남의 글은 거절, --steer면 지금 턴 길', async () => {
  const k = await board();
  try {
    const lead = k.add('lead'); const other = k.add('other'); const w = k.add('w', { state: 'working' });
    const v = k.b.branch.verbs;
    const a = await v.prompt(lead, { name: 'w', text: '첫 글 옛 판' });
    const c = await v.prompt(other, { name: 'w', text: '둘째 글' });
    const seq0 = k.b.queue.items.get(a.deliveryId).seq;
    const r = await v.prompt(lead, { name: 'w', text: '첫 글 새 판', replace: a.deliveryId });
    assert.equal(r.replaced, true); assert.equal(r.deliveryId, a.deliveryId);
    assert.equal(k.store.getDelivery(a.deliveryId).text, '첫 글 새 판');
    assert.equal(k.b.queue.items.get(a.deliveryId).seq, seq0, '차례 그대로');
    assert.equal(await codeOf(v.prompt(lead, { name: 'w', text: 'x', replace: c.deliveryId })), 'not_yours');
    assert.equal(await codeOf(v.prompt(lead, { name: 'w', text: 'x', replace: a.deliveryId, wait: true })), 'bad_request');
    assert.equal(await codeOf(v.prompt(lead, { name: 'w', text: '', replace: a.deliveryId })), 'bad_request');
    assert.equal(await codeOf(v.prompt(lead, { name: 'w', text: '', replace: a.deliveryId, steer: true })), 'cannot_steer', '일하는 중 입력을 받지 않는 세션: 대기열 그대로');
    assert.equal(k.store.getDelivery(a.deliveryId).status, 'queued');
    applyTermStatus(w.rt, 'idle'); k.b.queue.poke(w.sessionId);
    await until(() => k.sent.some((x) => x.text.includes('첫 글 새 판') && x.text.includes('둘째 글')), 3000); // 밀린 두 글은 한 번에 들어간다(queue-pack)
    assert.ok(!k.sent.some((x) => x.text.includes('옛 판')), '옛 글은 들어가지 않는다');
    assert.equal(await codeOf(v.prompt(lead, { name: 'w', text: 'y', replace: a.deliveryId })), 'already_sent');
  } finally { await k.stop(); }
});

test('P440 일의 첫 지시(일 머리)는 거두지도 바꾸지도 못한다(unit_head), 일은 열린 그대로 머리 전달도 그대로', async () => {
  const k = await board();
  try {
    const lead = k.add('lead');
    const busy = k.add('busy'); // sub가 일하는 중이라 머리가 대기열에 남게
    const sub = k.add('sub', { parent: lead.sessionId, state: 'working' });
    const v = k.b.branch.verbs;
    const x = await v.prompt(lead, { name: 'sub', text: '새 일: 시험 고치기' });
    assert.ok(x.unit && x.unit.kind === 'new', '새 일');
    const id = x.deliveryId;
    assert.ok(k.store.tryByDelivery(id), '머리 전달');
    assert.equal(await codeOf(v.cancel(lead, { id })), 'unit_head');
    assert.equal(await codeOf(v.prompt(lead, { name: 'sub', text: '바꿈', replace: id })), 'unit_head');
    assert.equal(k.store.getDelivery(id).status, 'queued');
    assert.equal(k.store.getUnit(x.unit.id).status, 'open');
    void busy;
  } finally { await k.stop(); }
});

test('P440 덧붙인 지시를 거두면·바꾸면·만료되면 followups.md에 한 줄, 병합 일의 덧붙임 목록은 들어가지 않은 글을 뺀다', async () => {
  const k = await board();
  try {
    const lead = k.add('lead');
    const sub = k.add('sub', { parent: lead.sessionId, state: 'idle' });
    const v = k.b.branch.verbs;
    const x = await v.prompt(lead, { name: 'sub', text: '새 일: 문서 고치기' });
    await until(() => k.store.getDelivery(x.deliveryId).status === 'confirmed', 3000);
    applyTermStatus(sub.rt, 'working');
    const dir = path.join(k.dir, 'briefs', 'sub-' + x.unit.id);
    const u = k.store.getUnit(x.unit.id);
    k.store.updateUnit(u.id, { meta: { ...(u.meta || {}), brief: { dir, files: [], followups: 0 } } });
    const f1 = await v.prompt(lead, { name: 'sub', text: '덧붙임 하나: 거둘 것' });
    const f2 = await v.prompt(lead, { name: 'sub', text: '덧붙임 둘: 옛 글' });
    const f3 = await v.prompt(lead, { name: 'sub', text: '덧붙임 셋: 만료될 것', ttl: '1m' });
    assert.equal(f1.unit.kind, 'followup');
    await v.cancel(lead, { id: f1.deliveryId });
    await v.prompt(lead, { name: 'sub', text: '덧붙임 둘: 새 글', replace: f2.deliveryId });
    k.b.queue.items.get(f3.deliveryId).expiresAt = Date.now() - 1;
    await until(() => k.store.getDelivery(f3.deliveryId).status === 'cancelled', 3000);
    const md = fs.readFileSync(path.join(dir, 'followups.md'), 'utf8');
    assert.match(md, new RegExp('취소됨: 전달 ' + f1.deliveryId));
    assert.match(md, new RegExp('바뀜: 전달 ' + f2.deliveryId + '\\n\\n덧붙임 둘: 새 글'));
    assert.match(md, new RegExp('만료: 전달 ' + f3.deliveryId));
    const list = k.store.unitFollowups(sub.sessionId, x.unit.id).map((y) => y.text);
    assert.ok(!list.some((t) => t.includes('거둘 것')), '거둔 글은 빠진다');
    assert.ok(!list.some((t) => t.includes('만료될 것')), '만료된 글은 빠진다');
    assert.ok(list.some((t) => t.includes('새 글')), '바꾼 글은 새 글로');
  } finally { await k.stop(); }
});

test('P440 묵은 글 머리: 기다린 에이전트 글만 한 번, --raw·판 글·짧게 기다린 글은 아님', async () => {
  const k = await board({ staleHeaderMs: 150 });
  try {
    const lead = k.add('lead'); const w = k.add('w', { state: 'working' });
    const v = k.b.branch.verbs;
    const a = await v.prompt(lead, { name: 'w', text: '오래 기다린 승인' });
    const r = await v.prompt(lead, { name: 'w', text: '/ulw-plan go', raw: true });
    k.b.queue.enqueue(w.sessionId, '[Atrium] 판 알림 글');
    await tick(250);
    applyTermStatus(w.rt, 'idle'); k.b.queue.poke(w.sessionId);
    await until(() => k.sent.length >= 1, 3000);
    const first = k.sent[0].text;
    assert.match(first, /^\[Atrium\] 늦게 들어간 글: @lead의 \d\d:\d\d\(1분 전\) 글이고/);
    assert.ok(first.endsWith('오래 기다린 승인'));
    assert.equal(k.store.getDelivery(a.deliveryId).text, first, '저장된 글도 머리 포함(기록 확인이 같은 글을 본다)');
    for (let i = 0; i < 2; i++) { applyTermStatus(w.rt, 'idle'); k.b.queue.poke(w.sessionId); await until(() => k.sent.length >= i + 2, 3000); }
    assert.equal(k.sent[1].text, '/ulw-plan go', '--raw는 머리 없이 맨 앞');
    assert.equal(k.sent[2].text, '[Atrium] 판 알림 글', '판 글에는 붙이지 않는다');
    void r;
    // 짧게 기다린 글
    const k2 = staleHeadText({ at: Date.now(), waitedMs: 90 * 60000, from: 'head', lang: 'en' });
    assert.match(k2, /^\[Atrium\] Delayed message: @head sent this at \d\d:\d\d \(90 min ago\)/);
  } finally { await k.stop(); }
});

// ---------- CLI: --file -(stdin), --replace·--ttl 인자, atrium cancel, 앞서 보낸 대기 글 줄 ----------
async function fakeBoard(reply) {
  const got = [];
  const srv = http.createServer((req, res) => { let s = ''; req.on('data', (d) => (s += d)); req.on('end', () => { const body = s ? JSON.parse(s) : {}; const op = req.url.replace('/branch/', ''); got.push({ op, body }); res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(op === 'perm' ? { result: null } : { result: reply(op, body), lang: 'ko' })); }); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  return { got, port: srv.address().port, close: () => new Promise((r) => srv.close(r)) };
}
function runCli(port, args, stdin = null) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(ATRIUM|MTASK|HC|HERDR)_/.test(k)));
  Object.assign(env, { ATRIUM_PORT: String(port), ATRIUM_SESSION_ID: 'sess-p440', ATRIUM_SESSION_TOKEN: 'tok', ATRIUM_LANG: 'ko' });
  return new Promise((resolve) => {
    const p = spawn(process.execPath, [CHILD, ...args], { env });
    let out = ''; p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (out += d));
    p.on('close', (code) => resolve({ code, out }));
    if (stdin != null) p.stdin.end(stdin); else p.stdin.end();
  });
}
test('P440 CLI: prompt --file -는 stdin 글을 그대로(백틱·$() 그대로), --replace·--ttl을 보내고 앞서 보낸 대기 글을 적는다. atrium cancel', async () => {
  const fb = await fakeBoard((op, body) => op === 'prompt'
    ? { name: 'w', kind: 'claude', deliveryId: body.replace || 'dnew', replaced: !!body.replace, ...(body.ttl ? { expiresAt: Date.now() + 600000 } : {}), state: 'working', delivery: { status: 'queued', reason: 'working' }, next: { wait: 'atrium wait w', read: 'atrium read w', prompt: 'x' }, earlier: [{ deliveryId: 'dold', ageMs: 30 * 60000, reason: 'working', text: '앞 승인' }] }
    : op === 'cancel' ? { deliveryId: body.id, name: 'w', status: 'cancelled', reason: 'user' } : {});
  try {
    const text = '고침: `npm test`와 $(date)는 그대로 둔다\n둘째 줄';
    const a = await runCli(fb.port, ['prompt', 'w', '--file', '-', '--ttl', '30m'], text);
    assert.equal(a.code, 0, a.out);
    const p = fb.got.find((g) => g.op === 'prompt');
    assert.equal(p.body.text, text);
    assert.equal(p.body.ttl, '30m');
    assert.match(a.out, /앞서 보낸 글 1개가 아직 판 대기열에 있다/);
    assert.match(a.out, /dold · 30분 · working: 앞 승인/);
    assert.match(a.out, /--ttl/);
    const b2 = await runCli(fb.port, ['prompt', 'w', '새 글', '--replace', 'dold']);
    assert.equal(b2.code, 0, b2.out);
    assert.equal(fb.got.filter((g) => g.op === 'prompt')[1].body.replace, 'dold');
    assert.match(b2.out, /dold를 바꿨다/);
    const c = await runCli(fb.port, ['prompt', 'w', '--replace']);
    assert.equal(c.code, 2);
    const d = await runCli(fb.port, ['cancel', 'dold']);
    assert.equal(d.code, 0, d.out);
    assert.match(d.out, /dold를 거뒀다/);
    assert.equal((await runCli(fb.port, ['cancel'])).code, 2);
  } finally { await fb.close(); }
});

// ---------- B: 오래 묶인 글 알림(15분, 사람 결정 카드 #1040), atrium inbox ----------
test('P440 오래 묶인 글: 받는 쪽 턴 때문에 기다린 에이전트 글은 보낸 세션에 글마다 한 번 알림(까닭·--steer --replace·cancel·inbox), 보낸 쪽이 기다리면·판 글이면 알리지 않는다', async () => {
  const k = await board({ stallNoticeMs: 100 });
  try {
    const lead = k.add('lead'); const lead2 = k.add('lead2'); const w = k.add('w', { kind: 'omo', state: 'working' });
    const v = k.b.branch.verbs;
    const a = await v.prompt(lead, { name: 'w', text: 'head 승인: 실행 2 시작' });
    const b2 = await v.prompt(lead, { name: 'w', text: 'head 덧붙임: 메모리 확인' });
    k.b.queue.enqueue(w.sessionId, '[Atrium] 판 알림');
    const c = await v.prompt(lead2, { name: 'w', text: '기다리는 쪽의 글' });
    const U = k.b.branch.units; const waiter = U.addWaiter(lead2.sessionId, w.sessionId); // lead2는 w를 기다린다
    await tick(150);
    const sent1 = k.b.queueNotice.check();
    assert.equal(sent1.length, 1, '보낸 세션마다 한 알림(lead만)');
    const n = k.store.getDelivery(sent1[0].deliveryId).text;
    assert.match(n, /^\[Atrium\] 보낸 글 2개가 오래 묶여 있다:/);
    assert.ok(n.includes(a.deliveryId) && n.includes(b2.deliveryId));
    assert.match(n, /까닭 working/);
    assert.match(n, new RegExp('atrium prompt w --steer --replace ' + a.deliveryId));
    assert.match(n, new RegExp('atrium cancel ' + a.deliveryId));
    assert.match(n, /OmO는 도는 도구 호출 뒤에 읽는다/);
    assert.match(n, /atrium inbox/);
    assert.equal(k.b.queueNotice.check().length, 0, '글마다 한 번');
    U.removeWaiter(lead2.sessionId, w.sessionId, waiter);
    assert.equal(k.b.queueNotice.check().length, 1, '기다림이 끝나면 그 글도 알린다');
    void c;
  } finally { await k.stop(); }
});

test('P440 오래 묶인 글: OmO가 받아 쥔 글(sent)·받은 스티어링(기록에 아직 없음)도 알리되 거둘 수 없다고 말한다. 쥔 글 뒤에 줄 선 글도(12-03 d6891c7e059 꼴)', async () => {
  const k = await board({ stallNoticeMs: 100, submitConfirmMs: 60000 });
  try {
    const lead = k.add('lead'); const w = k.add('w', { kind: 'omo', state: 'working' });
    const v = k.b.branch.verbs;
    const a = await v.prompt(lead, { name: 'w', text: '쥘 글' });
    const d = k.b.queue.items.get(a.deliveryId);
    d.status = 'sent'; d.sentAt = Date.now() - 200; d.acceptedAt = Date.now() - 150; // OmO가 받아 쥠(P434)
    const s2 = await v.prompt(lead, { name: 'w', text: '스티어링 글' });
    const d2 = k.b.queue.items.get(s2.deliveryId) || k.store.getDelivery(s2.deliveryId);
    k.b.queue.held.set(s2.deliveryId, { d: { ...d2, origin: 'agent', fromSession: lead.sessionId }, at: Date.now() - 200, idleAt: 0 });
    await tick(120);
    const sent = k.b.queueNotice.check();
    assert.equal(sent.length, 1);
    const n = k.store.getDelivery(sent[0].deliveryId).text;
    assert.match(n, /받아 쥐었지만 \d+분째 대화에 넣지 않았다/);
    assert.match(n, /스티어링 .*를 받았지만/);
    assert.match(n, /바꾸거나 거둘 수 없/);
    // 쥔 글 뒤에 줄 선 글
    const c = await v.prompt(lead, { name: 'w', text: '뒤 승인' });
    await tick(120);
    const sent2 = k.b.queueNotice.check();
    assert.equal(sent2.length, 1);
    const n2 = k.store.getDelivery(sent2[0].deliveryId).text;
    assert.ok(n2.includes(c.deliveryId)); assert.match(n2, new RegExp('앞 글 ' + a.deliveryId + ' 뒤, 까닭 omo_held'));
  } finally { await k.stop(); }
});

test('P440 atrium inbox: 받는 쪽이 대기 글을 전문으로 꺼내 받고(confirmed inbox) 다시 넣지 않는다. --raw·일 머리·고치는 중·넣은 글은 빼고, --peek은 세기만', async () => {
  const k = await board();
  try {
    const lead = k.add('lead'); const w = k.add('w', { kind: 'omo', state: 'working' });
    const v = k.b.branch.verbs;
    const a = await v.prompt(lead, { name: 'w', text: '승인: 실행 2를 시작한다' });
    const r = await v.prompt(lead, { name: 'w', text: '/ulw-plan go', raw: true });
    const h = k.b.queue.enqueue(w.sessionId, '사람이 고치는 글', { origin: { kind: 'human' } }); k.b.queue.hold(h.deliveryId);
    const n = k.b.queue.enqueue(w.sessionId, '[Atrium] 판 알림: 하위가 질문했다');
    const peek = v.inbox(w, { peek: true });
    assert.equal(peek.n, 2); assert.equal(peek.items.length, 0);
    assert.equal(k.store.getDelivery(a.deliveryId).status, 'queued', 'peek은 꺼내지 않는다');
    const got = v.inbox(w, {});
    assert.deepEqual(got.items.map((x) => x.deliveryId).sort(), [a.deliveryId, n.deliveryId].sort());
    const it = got.items.find((x) => x.deliveryId === a.deliveryId);
    assert.equal(it.text, '승인: 실행 2를 시작한다'); assert.equal(it.from, 'lead'); assert.equal(it.origin, 'agent');
    assert.equal(k.store.getDelivery(a.deliveryId).status, 'confirmed'); assert.equal(k.store.getDelivery(a.deliveryId).reason, 'inbox');
    assert.equal(k.store.getDelivery(r.deliveryId).status, 'queued', '--raw는 남는다');
    assert.equal(k.store.getDelivery(h.deliveryId).status, 'queued', '고치는 중은 남는다');
    assert.equal(v.inbox(w, {}).n, 0, '두 번 꺼내지 않는다');
    k.b.queue.release(h.deliveryId);
    applyTermStatus(w.rt, 'idle'); k.b.queue.poke(w.sessionId);
    await until(() => k.sent.length >= 1, 3000);
    await tick(100);
    assert.ok(!k.sent.some((x) => x.text.includes('실행 2를 시작한다')), '꺼낸 글은 입력 칸에 다시 넣지 않는다');
    // 일 머리는 꺼내지 않는다
    const sub = k.add('sub', { parent: lead.sessionId, state: 'working' });
    const x = await v.prompt(lead, { name: 'sub', text: '새 일: 시험' });
    assert.equal(v.inbox(sub, { peek: true }).n, 0);
    assert.equal(k.store.getDelivery(x.deliveryId).status, 'queued');
  } finally { await k.stop(); }
});

test('P440 계약: inbox 동사(계약 17)·자체 오케스트레이션 하위 허용 동사', () => {
  assert.ok(VERB_NAMES.includes('inbox'));
  assert.equal(VERB_OP.inbox, 'inbox');
  assert.ok(ORCH_SUB_VERBS.includes('inbox'));
});

test('P440 CLI: atrium inbox는 꺼낸 글을 전문으로, --peek은 수만', async () => {
  const fb = await fakeBoard((op, body) => op === 'inbox' ? (body.peek ? { n: 2, oldestMs: 3 * 3600000, items: [] } : { n: 1, items: [{ deliveryId: 'dq1', origin: 'agent', from: 'head', ageMs: 600000, text: 'head 승인: \`7dad846\`\n둘째 줄' }] }) : {});
  try {
    const a = await runCli(fb.port, ['inbox']);
    assert.equal(a.code, 0, a.out);
    assert.match(a.out, /글 1개를 꺼냈다/); assert.match(a.out, /dq1 · @head · 10분 전/); assert.match(a.out, /head 승인: `7dad846`\n둘째 줄/);
    const p = await runCli(fb.port, ['inbox', '--peek']);
    assert.match(p.out, /너에게 온 글 2개가 있다\(가장 오래 180분\)/);
    assert.equal(fb.got.filter((g) => g.op === 'inbox')[1].body.peek, true);
  } finally { await fb.close(); }
});
