// reply-steer 시험: 받는 쪽(R)이 지금 도는 턴 안에 보낸 쪽(S)에게 물었고(그 글이 S에게 들어감) 그 턴이 아직 돌면,
// S가 R에게 보내는 보통 atrium prompt 글은 답장으로 보고 판이 지금 턴에 넣는다(스티어링, 사람 결정 2026-12-21).
// 불변식: 턴 전 질문·S가 아직 못 본 질문·사람 글·done 보고·새 일·--raw·--ttl·턴이 끝난 뒤는 대기열 그대로, 스티어링을 받지 못하는 종류는 대기열과 까닭.
// 오래 기다린 S의 대기 글은 올리지 않는다(P440). 진짜 저장소·전달 대기열·Branch, 가짜 에이전트(p248 시험의 틀)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import { fileURLToPath } from 'node:url';
import http from 'node:http';
import { execFile } from 'node:child_process';
import { Store } from '../src/store.mjs';
import { newRuntime, applyHook, applyTermStatus, deriveState } from '../src/state.mjs';
import { workspaceOf } from '../src/git.mjs';
import { DeliveryQueue } from '../src/delivery.mjs';
import { Branch } from '../src/branch.mjs';
import { Backend } from '../src/backend.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-reply-steer-'));
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 3000) { const t0 = Date.now(); while (!fn()) { if (Date.now() - t0 > ms) throw new Error('until: 시간 초과'); await tick(10); } }

// ---------- 가짜 판: 진짜 저장소·전달 대기열·Branch, 가짜 에이전트 ----------
async function board({ dir = tmp(), batchMs = 40 } = {}) {
  const store = new Store(path.join(dir, 'board.db'));
  const ws = await workspaceOf(dir);
  if (!store.getWorkspace || !store.getWorkspace(ws.key)) try { store.insertWorkspace({ ...ws, createdAt: 1 }); } catch {}
  const cfg = { profile: 'dev', terminalSession: 'atrium-dev-replysteertest', port: 0, dataDir: dir, sessionsDir: path.join(dir, 'sessions'), inputQuietMs: 3000, submitConfirmMs: 3000, deliveryMaxWaitMs: 60000, submitRetries: 0 };
  const b = {
    cfg, apiToken: 'board-api-token', store, sessions: new Map(), bus: new EventEmitter(), killing: new Set(), sent: [], spawned: [], boxes: new Map(), rig: null, features: null, touch: () => {},
    api: { broadcast: () => {} }, log: () => {}, requireTerminal: () => {},
    adapter: { backend: 'hc', connected: true, readScreen: async () => '' },
    hooked: (s) => s.rt.hooked !== false,
    summary: (s) => { const d = deriveState(s.rt); return { state: d.state, ask: d.ask || null, error: d.error || null }; },
    ensureLink(from, to, patch = {}) {
      let l = store.linkByPair(from, to);
      if (!l) { l = { linkId: 'l' + crypto.randomBytes(4).toString('hex'), from, to, role: patch.role ?? null, spawned: !!patch.spawned, observed: !!patch.observed, createdAt: Date.now() }; store.insertLink(l); }
      return store.getLink(l.linkId);
    },
    linkEvent(l, kind, text = null, data = null) { return store.addLinkEvent(l.linkId, kind, text, data); },
    // 상태가 바뀌면 판처럼 bus로 알린다(Branch.onSession → WorkUnits.onSession)
    broadcastSession(s) { if (b.sessions.has(s.sessionId)) b.bus.emit('session', s, b.summary(s)); },
    async spawn(p) {
      const s = add(p.name, { parentSessionId: p.parentSessionId || null });
      if (p.branch) b.branch.noteChild(s.sessionId, p.branch);
      b.spawned.push(p);
      return { sessionId: s.sessionId, trust: { needsTrust: false } };
    },
    // backend.pushTree와 같은 꼴(P92·P159): 나무의 부모는 일 부모
    pushTree() { const idx = b.branch.relIndex(); return [...b.sessions.values()].map((s) => ({ sessionId: s.sessionId, parentSessionId: idx.workParentOf(s.sessionId), kind: s.kind || 'claude', state: deriveState(s.rt).state, delivering: b.queue.pending(s.sessionId), loops: 0, bg: null })); },
    closeSession(s, reason) { b.sessions.delete(s.sessionId); store.updateSession(s.sessionId, { closedAt: Date.now() }); b.bus.emit('closed', s, reason); },
  };
  b.queue = new DeliveryQueue({
    store, cfg,
    view: (sid) => { const s = b.sessions.get(sid); if (!s) return { closed: true }; return { state: deriveState(s.rt).state, agentPresent: s.rt.term.present, termConnected: true, lastUserInputAt: 0, closed: false, kind: s.kind, hooked: b.hooked(s) }; },
    inspect: async (sid) => ({ box: b.boxes.get(sid) || 'empty', seen: false }), // P90·P143: 입력 칸 읽기(스티어링 길)
    send: async (sid, text) => { if (b.stopped) return; b.sent.push({ sid, text }); const s = b.sessions.get(sid); if (s && s.agent) setTimeout(() => s.agent(text), 5); },
  });
  b.queue.start();
  b.branch = new Branch(b, { readyWaitMs: 30, submitWaitMs: 10, noticeBatchMs: batchMs, verbs: { pollMs: 15, settleMs: 800, turnGraceMs: 300, answerGraceMs: 200 } });
  b.queue.on('delivery', (d) => { if (['confirmed', 'unconfirmed', 'failed', 'cancelled'].includes(d.status)) b.branch.onDeliveryEnd(d); });
  // 가짜 에이전트: 글을 받으면 일하고(workMs) 쉰다. onText(text, s)는 일하는 중에 부른다(done을 치는 워커 등)
  const add = (name, { kind = 'claude', hooked = kind === 'claude', workMs = 80, onText = null, ...extra } = {}) => {
    const s = { sessionId: crypto.randomUUID(), name, cwd: dir, paneId: `${name}:p1`, agentName: name, permissionMode: 'manual', kind, origin: 'board', parentSessionId: null, workspaceKey: ws.key, rt: newRuntime({ kind, hooked }), createdAt: Date.now(), ...extra };
    idle(s);
    store.insertSession({ ...s, settingsPath: '', hookToken: '', runtime: s.rt });
    b.sessions.set(s.sessionId, s);
    s.texts = [];
    s.agent = (text) => {
      s.texts.push(text);
      const wasBusy = deriveState(s.rt).state === 'working'; // P248: 일하는 중에 받은 글(Claude Code 대기 메시지)은 확인(hook)만 오고 턴은 그대로다(p143의 가짜 에이전트)
      if (hooked) { applyHook(s.rt, { hook_event_name: 'UserPromptSubmit', prompt: text }); b.queue.onUserPromptSubmit(s.sessionId, text); applyTermStatus(s.rt, 'working'); }
      else { applyTermStatus(s.rt, 'working'); b.queue.onAgentWorking(s.sessionId); }
      b.broadcastSession(s);
      if (wasBusy) return;
      const h = s.onText || onText;
      setTimeout(async () => {
        if (b.stopped) return;
        if (h) try { await h(text, s); } catch (e) { s.err = e; }
        if (b.stopped) return;
        if (hooked) applyHook(s.rt, { hook_event_name: 'Stop', last_assistant_message: `답: ${text.slice(-20)}` });
        applyTermStatus(s.rt, 'idle');
        b.broadcastSession(s);
      }, workMs);
    };
    b.broadcastSession(s);
    return s;
  };
  const busy = (s) => { applyHook(s.rt, { hook_event_name: 'UserPromptSubmit', prompt: '사람의 일' }); applyTermStatus(s.rt, 'working'); b.broadcastSession(s); };
  const rest = (s) => { applyHook(s.rt, { hook_event_name: 'Stop', last_assistant_message: '끝' }); applyTermStatus(s.rt, 'idle'); b.broadcastSession(s); };
  return { b, dir, ws, add, busy, rest, stop: async () => { b.stopped = true; b.queue.stop(); b.branch.notices.stop(); b.branch.units.stops.stop(); await tick(400); store.close(); } };
}
function idle(s) { s.rt.term.present = true; s.rt.phase = 'running'; applyTermStatus(s.rt, 'idle'); }
const U = (b) => b.branch.units;
const units = (b) => b.store.db.prepare('SELECT * FROM work_units').all();
const tries = (b) => b.store.db.prepare('SELECT * FROM unit_tries').all();
const toParent = (b, p) => b.store.db.prepare('SELECT * FROM deliveries WHERE session_id = ? ORDER BY created_at').all(p.sessionId);
const stopNotices = (b, p) => toParent(b, p).filter((d) => d.text.startsWith('[Atrium 보드] 맡긴 일이 멈췄다'));
const doneNotices = (b, p) => toParent(b, p).filter((d) => /^\[Atrium\] @\S+가 일 u/.test(d.text)); // P513: done 알림 머리 [Atrium]
const working = (s) => deriveState(s.rt).state === 'working';
const ready = (s) => deriveState(s.rt).state === 'ready';

const humanSend = (b, p) => Backend.prototype.send.call(b, p); // 사람의 보내기 칸·휴대폰 입력 줄(session.send)
const row = (b, id) => b.store.getDelivery(id) || {};
function serve(b) {
  const srv = http.createServer((req, res) => { if (!b.branch.handleHttp(req, res)) { res.writeHead(404); res.end(); } });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => { b.cfg.port = srv.address().port; r(srv); }));
}
function runCli(args, env) {
  return new Promise((resolve) => {
    const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(MTASK_|ATRIUM_|HERDR_)/.test(k)));
    execFile(process.execPath, [path.join(HERE, '..', 'bin', 'atrium-child.mjs'), ...args], { env: { ...clean, ...env }, timeout: 30000 }, (err, stdout, stderr) => resolve({ code: err ? err.code : 0, stdout, stderr }));
  });
}
// 판(enqueue)이 받은 넣기 선택을 모은다
function spyQueue(b) { const seen = []; const orig = b.queue.enqueue.bind(b.queue); b.queue.enqueue = (sid, text, opts = {}) => { seen.push({ sid, text, opts }); return orig(sid, text, opts); }; return seen; }


const P = (b, from, o) => b.branch.verbs.prompt(from, o);

test('reply-steer: R이 이번 턴에 S에게 물었다(들어감) → S의 답장은 R의 지금 턴에(스티어링, typed). 결과에 reply, 기록에 reply', async () => {
  const { b, add, busy, stop } = await board();
  try {
    const seen = spyQueue(b);
    const r = add('r'); const s = add('s');
    busy(r);
    const q = await P(b, r, { name: 's', text: '질문: A와 B 가운데?' });
    assert.equal(q.delivery.status, 'confirmed', '물음이 S에게 들어갔다');
    assert.equal(q.reply, undefined, 'S는 이번 턴에 R에게 묻지 않았다');
    await until(() => ready(s));
    const a = await P(b, s, { name: 'r', text: '답: A' });
    assert.deepEqual(a.reply, { asked: true, steer: true });
    assert.equal(a.delivery.how, 'typed'); assert.equal(a.delivery.reason, 'typed');
    const last = seen[seen.length - 1];
    assert.equal(last.opts.typeNow, true); assert.equal(last.opts.aside, true, '--steer와 같은 길');
    assert.equal(working(r), true, 'R의 턴은 그대로 돈다');
    const ev = b.store.db.prepare("SELECT * FROM link_events WHERE kind = 'prompt' ORDER BY id").all();
    const data = JSON.parse(ev[ev.length - 1].data);
    assert.equal(data.reply, true); assert.equal(data.now, true);
  } finally { await stop(); }
});

test('reply-steer: 하위가 일하는 턴에 부모에게 물었다 → 부모의 이어지는 지시(답)는 하위의 지금 턴에', async () => {
  const { b, add, stop } = await board();
  try {
    const lead = add('lead');
    const w1 = add('w1', { parentSessionId: lead.sessionId, workMs: 4000 });
    const r = await P(b, lead, { name: 'w1', text: '일을 해라' });
    assert.equal(r.unit.kind, 'new');
    await until(() => working(w1) && b.sent.length >= 1);
    const asked = await P(b, w1, { name: 'lead', text: '질문: D1?' }); // 하위가 일하는 턴 안에 부모에게 묻는다
    await until(() => ready(lead));
    assert.equal(asked.delivery.status, 'confirmed');
    assert.equal(working(w1), true);
    const a = await P(b, lead, { name: 'w1', text: 'Answers: D1 yes' });
    assert.equal(a.unit.kind, 'followup');
    assert.deepEqual(a.reply, { asked: true, steer: true });
    assert.equal(a.delivery.how, 'typed');
    assert.equal(b.sent[b.sent.length - 1].text.endsWith('Answers: D1 yes'), true);
  } finally { await stop(); }
});

test('reply-steer: 열린 일의 머리가 아직 R 대기열이면 이어지는 지시는 답장이 아니다(그 일을 시작하지 않았다)', async () => {
  const { b, add, busy, stop } = await board();
  try {
    const lead = add('lead');
    const w1 = add('w1', { parentSessionId: lead.sessionId });
    busy(w1); // 사람이 준 일로 도는 턴
    const head = await P(b, lead, { name: 'w1', text: '일을 해라' });
    assert.equal(head.unit.kind, 'new'); assert.equal(row(b, head.deliveryId).status, 'queued');
    const q = await P(b, w1, { name: 'lead', text: '질문: 지금 일에 대해' });
    assert.equal(q.delivery.status, 'confirmed');
    await until(() => ready(lead));
    const a = await P(b, lead, { name: 'w1', text: '덧붙임' });
    assert.equal(a.unit.kind, 'followup');
    assert.equal(a.reply, undefined);
    assert.equal(row(b, head.deliveryId).status, 'queued', '머리 전달은 그대로 차례를 기다린다');
  } finally { await stop(); }
});

test('reply-steer: 턴이 시작되기 전에 물은 것의 답은 대기열', async () => {
  const { b, add, busy, stop } = await board();
  try {
    const r = add('r'); const s = add('s');
    await P(b, r, { name: 's', text: '쉬는 동안 물음' });
    await until(() => ready(s));
    await tick(5);
    busy(r);
    const a = await P(b, s, { name: 'r', text: '답' });
    assert.equal(a.reply, undefined);
    assert.equal(a.delivery.status, 'queued'); assert.equal(a.delivery.reason, 'working');
  } finally { await stop(); }
});

test('reply-steer: R의 물음이 아직 S 대기열이면(S가 못 봤다) S의 글은 답장이 아니다', async () => {
  const { b, add, busy, stop } = await board();
  try {
    const r = add('r'); const s = add('s');
    busy(r); busy(s);
    const q = await P(b, r, { name: 's', text: '물음' });
    assert.equal(q.delivery.status, 'queued');
    const a = await P(b, s, { name: 'r', text: '따로 할 말' });
    assert.equal(a.reply, undefined);
    assert.equal(a.delivery.status, 'queued'); assert.equal(a.delivery.reason, 'working');
  } finally { await stop(); }
});

test('reply-steer: R의 턴이 끝났으면 답장 길이 아니다(보통 보내기)', async () => {
  const { b, add, busy, rest, stop } = await board();
  try {
    const r = add('r'); const s = add('s');
    busy(r);
    await P(b, r, { name: 's', text: '물음' });
    await until(() => ready(s));
    rest(r);
    const a = await P(b, s, { name: 'r', text: '답' });
    assert.equal(a.reply, undefined);
    assert.equal(a.delivery.status, 'confirmed'); assert.notEqual(a.delivery.reason, 'typed');
  } finally { await stop(); }
});

test('reply-steer: 사람 글·done 보고는 그대로 대기열(R이 이번 턴에 물었어도)', async () => {
  const { b, add, busy, stop } = await board();
  try {
    const seen = spyQueue(b);
    const lead = add('lead');
    const w1 = add('w1', { parentSessionId: lead.sessionId, workMs: 30 });
    await P(b, lead, { name: 'w1', text: '로그를 정리해라' });
    await until(() => ready(w1) && b.sent.length >= 1);
    busy(lead);
    await P(b, lead, { name: 'w1', text: '하나 더 묻자' });
    await until(() => ready(w1));
    const h = await humanSend(b, { target: ['lead'], text: '사람의 글' });
    await tick(80);
    assert.equal(row(b, h.deliveries[0].deliveryId).status, 'queued', '사람 글은 대기열');
    U(b).done(w1, { result: 'ok', text: '정리했다' });
    await until(() => doneNotices(b, lead).length === 1);
    await tick(150);
    const n = doneNotices(b, lead)[0];
    assert.equal(row(b, n.delivery_id).status, 'queued', 'done 보고는 대기열(사람 글 뒤에서 차례를 기다린다)');
    assert.ok(seen.filter((x) => x.sid === lead.sessionId).every((x) => !x.opts.typeNow), 'R에게 간 글 가운데 스티어링 없음');
  } finally { await stop(); }
});

test('reply-steer: 새 일(일 머리)은 답장이 아니다', async () => {
  const { b, add, busy, stop } = await board();
  try {
    const lead = add('lead');
    const w1 = add('w1', { parentSessionId: lead.sessionId });
    busy(w1);
    const q = await P(b, w1, { name: 'lead', text: '질문: 다음 일은?' });
    assert.equal(q.delivery.status, 'confirmed');
    await until(() => ready(lead));
    const a = await P(b, lead, { name: 'w1', text: '새 일: 문서를 써라' });
    assert.equal(a.unit.kind, 'new');
    assert.equal(a.reply, undefined);
    assert.equal(row(b, a.deliveryId).status, 'queued');
  } finally { await stop(); }
});

test('reply-steer: --raw·--ttl은 답장 길이 아니다(대기열)', async () => {
  const { b, add, busy, stop } = await board();
  try {
    const r = add('r'); const s = add('s');
    busy(r);
    await P(b, r, { name: 's', text: '물음' });
    await until(() => ready(s));
    const a1 = await P(b, s, { name: 'r', text: '/raw 글', raw: true });
    const a2 = await P(b, s, { name: 'r', text: 'ttl 글', ttl: '10m' });
    for (const a of [a1, a2]) { assert.equal(a.reply, undefined); assert.equal(a.delivery.status, 'queued'); }
  } finally { await stop(); }
});

test('reply-steer: 스티어링을 받지 못하는 종류(opencode·hook 없는 Claude Code)는 대기열과 까닭', async () => {
  const { b, add, stop } = await board();
  try {
    const s = add('s');
    const oc = add('oc', { kind: 'opencode' }); const nh = add('nh', { hooked: false });
    applyTermStatus(oc.rt, 'working'); applyTermStatus(nh.rt, 'working');
    for (const r of [oc, nh]) { const q = await P(b, r, { name: 's', text: '물음 ' + r.name }); assert.equal(q.delivery.status, 'confirmed'); await until(() => ready(s)); }
    const a1 = await P(b, s, { name: 'oc', text: '답' });
    const a2 = await P(b, s, { name: 'nh', text: '답' });
    assert.deepEqual(a1.reply, { asked: true, steer: false, why: 'kind' });
    assert.deepEqual(a2.reply, { asked: true, steer: false, why: 'no_hook' });
    for (const a of [a1, a2]) { assert.equal(a.delivery.status, 'queued'); assert.equal(a.delivery.reason, 'working'); }
  } finally { await stop(); }
});

test('reply-steer: S가 앞서 보낸 대기 글은 그대로 두고(올리지 않는다) 답장만 지금 턴에', async () => {
  const { b, add, busy, stop } = await board();
  try {
    const r = add('r'); const s = add('s');
    busy(r);
    const old = await P(b, s, { name: 'r', text: '끝나면 볼 것' });
    assert.equal(old.delivery.status, 'queued');
    await P(b, r, { name: 's', text: '물음' });
    await until(() => ready(s));
    const a = await P(b, s, { name: 'r', text: '답' });
    assert.equal(a.delivery.how, 'typed');
    assert.equal(row(b, old.deliveryId).status, 'queued', '앞 글은 대기열 그대로');
    assert.deepEqual(b.sent.filter((x) => x.sid === r.sessionId).map((x) => x.text), ['답']);
  } finally { await stop(); }
});

test('reply-steer: R이 S를 --wait로 기다리면 P441 wait_reply가 먼저다(스티어링하지 않는다)', async () => {
  const { b, add, busy, stop } = await board();
  try {
    const r = add('r'); const s = add('s', { workMs: 400 });
    busy(r);
    const seen = spyQueue(b);
    const waiting = P(b, r, { name: 's', text: '물음', wait: true, timeoutMs: 3000 });
    await until(() => working(s));
    const a = await P(b, s, { name: 'r', text: '답' });
    assert.equal(a.reply, undefined);
    assert.ok(seen.filter((x) => x.sid === r.sessionId).every((x) => !x.opts.typeNow));
    const w = await waiting;
    assert.ok(w.turn);
  } finally { await stop(); }
});

test('reply-steer: CLI 결과 줄(ko)과 안내 글 한 문장', async () => {
  const { b, add, busy, stop } = await board();
  const srv = await serve(b);
  try {
    const r = add('r'); const s = add('s');
    busy(r);
    await P(b, r, { name: 's', text: '물음' });
    await until(() => ready(s));
    const out = await runCli(['prompt', 'r', '답장'], b.branch.envFor(s.sessionId));
    assert.equal(out.code, 0, out.stderr);
    assert.match(out.stdout, /답장이라 지금 턴에 넣었다\(@r이 이번 턴에 너에게 물었다\)/);
    const ct = fs.readFileSync(path.join(HERE, '..', 'src', 'texts', 'contract.mjs'), 'utf8');
    assert.match(ct, /받는 쪽이 이번 턴에 너에게 물은 것의 답\(그 턴이 아직 돌 때\)은 판이 저절로 지금 턴에 넣는다/);
    assert.match(ct, /A reply to what the receiver asked you in its current turn/);
  } finally { srv.close(); await stop(); }
});
