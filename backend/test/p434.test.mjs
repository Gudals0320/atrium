// P434 단위 시험: 기록을 읽는 OmO(recordOnly)에 넣은 글은 세션 기록의 user 메시지(보낸 글 전문)로만 확인한다.
//   실제 판 12-02: OmO가 쉬자마자 스스로 연 턴(ulw-execute 이어가기·goal)의 터미널 working을 판이 확인으로 써서, 그 순간 넣은 글 셋이 confirmed로 적혔지만
//   하나는 OmO가 3.5시간 쥐었다 냈고 둘은 기록에 끝내 없었다. 워커는 atrium me의 80자 앞부분만 보고 "잘렸다"고 했다.
// 불변식: 어느 글이든(길이·여러 줄·한글) 전문이 기록에 들어갈 때만 confirmed, OmO 자체 턴의 working은 확인이 아니다, OmO가 쥔 앞 글이 있으면 뒤 글은 판 대기열에서 기다린다,
//   OmO가 끝내 내지 않은 글은 확인 기한 뒤 까닭과 함께 unconfirmed로 끝나 대기열이 풀리고 보낸 세션에 알린다, 한 글은 한 번만 넣는다(다시 치기 없음).
// 진짜 전달 대기열과 진짜 omo 기록 읽개(지어 만든 JSONL, 키 이름만 실제와 같다). hc와 omo 없이 돈다
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import { Store } from '../src/store.mjs';
import { DeliveryQueue, RECORD_LOST } from '../src/delivery.mjs';
import { readOmoRecord, promptInRecord, inputAcceptedSince } from '../src/omo-record.mjs';
import { newRuntime, applyTermStatus, deriveState } from '../src/state.mjs';
import { workspaceOf } from '../src/git.mjs';
import { Branch } from '../src/branch.mjs';
import { isBoardNotice } from '../src/text.mjs';
import { until } from './wait.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-p434-'));
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const SID = 'omo-sess-434';
const iso = (t) => new Date(t).toISOString();

// 지어 만든 omo 기록: 머리 줄, 생명 주기(입력 번호), user 메시지
function recordFile() {
  const dir = tmp();
  const file = path.join(dir, '2026-12-02T00-00-00-000Z_' + SID + '.jsonl');
  let rev = 1;
  const put = (o) => fs.appendFileSync(file, JSON.stringify(o) + '\n');
  put({ type: 'session', version: 3, id: SID, timestamp: iso(Date.now() - 60000), cwd: 'C:\\x' });
  put({ type: 'custom', customType: 'session-lifecycle', timestamp: iso(Date.now() - 59000), data: { state: 'running', humanInputRevision: rev, sessionId: SID } });
  return {
    file,
    accept: (at = Date.now()) => { rev++; put({ type: 'custom', customType: 'session-lifecycle', timestamp: iso(at), data: { state: 'running', humanInputRevision: rev, sessionId: SID } }); },
    user: (text, at = Date.now()) => put({ type: 'message', timestamp: iso(at), message: { role: 'user', content: [{ type: 'text', text }], timestamp: at } }),
  };
}

// OmO 하나(처음엔 쉼). recordOnly는 판(backend.omoRecordConfirms)처럼 기록이 읽히면 true
function omoQueue({ box = 'empty', cfg = {}, pull = undefined, recordOnly = true } = {}) {
  const dir = tmp();
  const store = new Store(path.join(dir, 'board.db'));
  const rec = recordFile();
  const st = { state: 'ready', box, sent: [], lastUserInputAt: 0, rec: null, enter: 0, pulls: [] };
  const view = () => ({ state: st.state, agentPresent: true, termConnected: true, closed: false, lastUserInputAt: st.lastUserInputAt, kind: 'omo', hooked: false, bgOnly: false, orch: { on: true, kind: 'omo' } });
  const recordSeen = (sid, text, since) => { st.rec = readOmoRecord(rec.file, st.rec); if (promptInRecord(st.rec, text, since)) return true; return inputAcceptedSince(st.rec, since) ? 'accepted' : false; };
  const q = new DeliveryQueue({
    store, cfg: { inputQuietMs: 3000, submitConfirmMs: 400, deliveryMaxWaitMs: 60000, submitRetries: 2, submitEnterMs: 100, submitRetryMs: 150, typeCheckMs: 50, recordCheckMs: 30, heldGraceMs: 200, ...cfg },
    view, send: async (sid, text) => { st.sent.push(text); },
    inspect: async () => ({ box: st.box, seen: false, noResend: true }),
    pressEnter: async () => { st.enter++; },
    recordSeen,
    pullHeld: pull === undefined ? null : async (sid, text) => { st.pulls.push(text); return typeof pull === 'function' ? pull(sid, text, st) : pull; },
    recordOnly: recordOnly ? () => true : null,
  });
  const evs = [];
  for (const k of ['record_held', 'record_lost', 'late_confirm', 'steer_pull', 'recover']) q.on(k, (e) => evs.push({ k, ...e }));
  q.start();
  // OmO가 스스로 턴을 연다(쉼 → working). 판의 hc는 이것을 working 신호로 준다
  const selfTurn = () => { st.state = 'working'; q.onAgentWorking('o1'); };
  return { q, st, rec, store, evs, selfTurn, stop: () => { q.stop(); store.close(); } };
}
const status = (store, d) => store.getDelivery(d.deliveryId);

test('P434 OmO가 스스로 연 턴의 working은 제출 확인이 아니다(실제 판 12-02: confirmed(term working)로 적혔지만 기록에 없었다)', async () => {
  const { q, st, store, selfTurn, stop } = omoQueue({ cfg: { submitConfirmMs: 60000 } });
  try {
    const d = q.enqueue('o1', 'head 결정(m6 실행 3): (1) A. 작은 src 고침', { origin: { kind: 'agent' } });
    await until(() => st.sent.length === 1);
    selfTurn();
    await tick(250);
    assert.equal(status(store, d).status, 'sent', 'working만으로 confirmed가 되지 않는다');
    assert.notEqual(status(store, d).reason, 'term working');
  } finally { stop(); }
});

test('P434 보낸 글 전문이 기록 user 메시지로 들어갈 때만 confirmed(record). 앞부분만 같은 글이나 다른 글은 확인이 아니다(긴 글·여러 줄·한글)', async () => {
  const { q, st, rec, store, selfTurn, stop } = omoQueue({ cfg: { submitConfirmMs: 60000 } });
  try {
    const body = 'head 승인: m6 실행 3(b7581cd). S6-2 GAA·FinFET 통과.\n\n기본 묶음은 교차 측정 값(NEW 평균 56.6 s)으로 판정한다.\n' + '긴 줄 '.repeat(400) + '\n끝: 실행 4(할 일 14–16)를 시작한다.';
    const d = q.enqueue('o1', body, { origin: { kind: 'agent' } });
    await until(() => st.sent.length === 1);
    selfTurn();
    rec.user('다른 글: goal 이어가기');
    rec.user(body.slice(0, 80) + '…'); // 앞 80자만(판의 미리 보기 꼴)
    await tick(200);
    assert.equal(status(store, d).status, 'sent');
    rec.user(body + '\n\n<omo-senpi-ulw-execute>\nAn active ulw-execute work plan is present\n</omo-senpi-ulw-execute>'); // OmO가 뒤에 붙이는 꼬리
    await until(() => status(store, d).status === 'confirmed');
    assert.equal(status(store, d).reason, 'record');
    assert.equal(st.sent.length, 1);
  } finally { stop(); }
});

test('P434 OmO가 받아 쥔 앞 글(입력 번호만 오름)이 있으면 뒤 글은 판 대기열에서 기다리고, 앞 글이 기록에 들어가면 뒤 글이 간다', async () => {
  const { q, st, rec, store, evs, selfTurn, stop } = omoQueue({ cfg: { submitConfirmMs: 300 } });
  try {
    const d1 = q.enqueue('o1', 'first: head decision', { origin: { kind: 'agent' } });
    await until(() => st.sent.length === 1);
    selfTurn();
    rec.accept(); // OmO가 받았다(아직 user 메시지가 아니다)
    const d2 = q.enqueue('o1', 'second: resend part 1', { origin: { kind: 'agent' } });
    await until(() => evs.some((e) => e.k === 'record_held'));
    await tick(900); // 확인 기한(0.3초)보다 오래: 일하는 동안 OmO가 쥔 글은 끝내지 않는다
    assert.equal(status(store, d1).status, 'sent');
    assert.equal(status(store, d2).status, 'queued');
    assert.equal(st.sent.length, 1, '뒤 글을 OmO에 치지 않았다');
    st.state = 'ready'; // 쉼(턴 사이)
    rec.user('first: head decision'); // OmO가 냈다
    await until(() => status(store, d1).status === 'confirmed');
    await until(() => st.sent.length === 2);
    assert.equal(st.sent[1], 'second: resend part 1');
  } finally { stop(); }
});

test('P434 받았다는 기록도 user 메시지도 없는 글(잃음)은 확인 기한 뒤 unconfirmed(record_missing)로 끝나고 대기열이 풀린다. 다시 치지 않는다', async () => {
  const { q, st, store, evs, selfTurn, stop } = omoQueue();
  try {
    const d1 = q.enqueue('o1', 'lost: resend 1/2', { origin: { kind: 'agent' } });
    const d2 = q.enqueue('o1', 'next: resend 2/2', { origin: { kind: 'agent' } });
    await until(() => st.sent.length === 1);
    selfTurn(); // 그 순간 OmO가 스스로 턴을 열었다. 글은 어디에도 없다
    await until(() => status(store, d1).status === 'unconfirmed', 4000);
    assert.equal(status(store, d1).reason, 'record_missing');
    assert.ok(RECORD_LOST.has('record_missing'));
    assert.ok(evs.some((e) => e.k === 'record_lost' && e.reason === 'record_missing' && !e.accepted));
    assert.equal(status(store, d2).status, 'queued', 'OmO 턴이 도는 동안은 보통 대기열(working)');
    st.state = 'ready'; // 그 턴이 끝났다
    await until(() => st.sent.length === 2, 4000);
    assert.deepEqual(st.sent, ['lost: resend 1/2', 'next: resend 2/2'], '앞 글을 다시 치지 않았다');
    assert.equal(status(store, d2).status, 'sent');
  } finally { stop(); }
});

test('P434 잃은 줄 안 글이 늦게 기록에 들어가면 늦은 확인(late)으로 바뀐다', async () => {
  const { q, st, rec, store, selfTurn, stop } = omoQueue();
  try {
    const d1 = q.enqueue('o1', 'late one', { origin: { kind: 'agent' } });
    await until(() => st.sent.length === 1);
    selfTurn();
    await until(() => status(store, d1).status === 'unconfirmed', 4000);
    rec.user('late one');
    await until(() => status(store, d1).status === 'confirmed', 4000);
    assert.equal(status(store, d1).reason, 'late');
  } finally { stop(); }
});

test('P434 입력 칸에 보낸 글이 그대로 남았으면 Enter만 누른다(다시 치기 아님)', async () => {
  const { q, st, rec, store, selfTurn, stop } = omoQueue({ box: 'ours', cfg: { submitConfirmMs: 60000 } });
  try {
    const d1 = q.enqueue('o1', 'still in the box', { origin: { kind: 'agent' } });
    await until(() => st.sent.length === 1);
    selfTurn();
    await until(() => st.enter >= 1, 3000);
    assert.equal(st.sent.length, 1);
    st.box = 'empty'; rec.user('still in the box');
    await until(() => status(store, d1).status === 'confirmed');
  } finally { stop(); }
});

test('P434 OmO가 쥔 글이 쉼에서도 안 나오면 한 번 꺼낸다(P417 꺼내기). 못 꺼내면 unconfirmed(omo_held)·까닭, 대기열이 풀리고 두 번 치지 않는다', async () => {
  const { q, st, rec, store, evs, selfTurn, stop } = omoQueue({ pull: { why: 'held_mismatch', pulled: true } });
  try {
    const d1 = q.enqueue('o1', 'held text', { origin: { kind: 'agent' } });
    const d2 = q.enqueue('o1', 'after held', { origin: { kind: 'agent' } });
    await until(() => st.sent.length === 1);
    selfTurn(); rec.accept();
    await until(() => evs.some((e) => e.k === 'record_held'));
    st.state = 'ready';
    await until(() => status(store, d1).status === 'unconfirmed', 4000);
    assert.equal(status(store, d1).reason, 'omo_held');
    assert.deepEqual(st.pulls, ['held text'], '한 번만 꺼냈다');
    await until(() => st.sent.length === 2, 4000);
    assert.deepEqual(st.sent, ['held text', 'after held']);
    assert.equal(status(store, d2).status, 'sent');
  } finally { stop(); }
});

test('P434 꺼내기가 들어가면(기록에 user 메시지) confirmed(record)', async () => {
  const { q, st, rec, store, selfTurn, stop } = omoQueue({ pull: (sid, text) => { setTimeout(() => rec.user(text), 20); return { sent: true }; } });
  try {
    const d1 = q.enqueue('o1', 'pulled back', { origin: { kind: 'agent' } });
    await until(() => st.sent.length === 1);
    selfTurn(); rec.accept();
    await tick(150); st.state = 'ready';
    await until(() => status(store, d1).status === 'confirmed', 4000);
    assert.equal(status(store, d1).reason, 'record');
    assert.equal(st.sent.length, 1);
  } finally { stop(); }
});

test('P434 기록을 읽지 못하는 OmO(recordOnly 없음)는 지금처럼 터미널 working으로 확인한다', async () => {
  const { q, st, store, selfTurn, stop } = omoQueue({ recordOnly: false });
  try {
    const d = q.enqueue('o1', 'old path', { origin: { kind: 'agent' } });
    await until(() => st.sent.length === 1);
    selfTurn();
    await until(() => status(store, d).status === 'confirmed');
    assert.equal(status(store, d).reason, 'term working');
  } finally { stop(); }
});

test('P434 일하는 OmO에 넣은 스티어링은 P417 그대로: 받으면 confirmed(record)', async () => {
  const { q, st, rec, store, stop } = omoQueue({ cfg: { submitConfirmMs: 60000 } });
  try {
    st.state = 'working';
    const d = q.enqueue('o1', 'steer now', { typeNow: true, aside: true, origin: { kind: 'agent' } });
    await until(() => st.sent.length === 1);
    rec.accept();
    await until(() => status(store, d).status === 'confirmed');
    assert.equal(status(store, d).reason, 'record');
  } finally { stop(); }
});

// ---------- 보낸 세션 알림(진짜 저장소·대기열·Branch, 가짜 OmO) ----------
test('P434 OmO 기록에 끝내 없는 글(record_missing)은 보낸 세션에 판 알림 한 줄(까닭과 함께)', async () => {
  const dir = tmp();
  const store = new Store(path.join(dir, 'board.db'));
  const ws = await workspaceOf(dir);
  try { store.insertWorkspace({ ...ws, createdAt: 1 }); } catch {}
  const cfg = { profile: 'dev', terminalSession: 'atrium-dev-p434test', port: 0, dataDir: dir, sessionsDir: path.join(dir, 'sessions'), inputQuietMs: 3000, submitConfirmMs: 300, deliveryMaxWaitMs: 60000, submitRetries: 0, recordCheckMs: 30, language: 'ko' };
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
  const add = (name, kind) => {
    const s = { sessionId: crypto.randomUUID(), name, cwd: dir, paneId: name + ':p1', agentName: name, permissionMode: 'manual', kind, origin: 'board', parentSessionId: null, workspaceKey: ws.key, rt: newRuntime({ kind, hooked: kind === 'claude' }), createdAt: Date.now() };
    s.rt.term.present = true; s.rt.phase = 'running'; applyTermStatus(s.rt, 'idle');
    store.insertSession({ ...s, settingsPath: '', hookToken: '', runtime: s.rt });
    b.sessions.set(s.sessionId, s);
    return s;
  };
  b.queue = new DeliveryQueue({
    store, cfg,
    view: (sid) => { const s = b.sessions.get(sid); if (!s) return { closed: true }; return { state: deriveState(s.rt).state, agentPresent: true, termConnected: true, lastUserInputAt: 0, closed: false, kind: s.kind, hooked: b.hooked(s) }; },
    // 가짜 OmO: 글을 받는 순간 스스로 턴을 열고(working) 글은 어디에도 남기지 않는다
    send: async (sid) => { const s = b.sessions.get(sid); if (s && s.kind === 'omo') { applyTermStatus(s.rt, 'working'); b.queue.onAgentWorking(sid); } },
    recordSeen: (sid) => (b.sessions.get(sid) && b.sessions.get(sid).kind === 'omo' ? false : null),
    recordOnly: (sid) => !!(b.sessions.get(sid) && b.sessions.get(sid).kind === 'omo'),
  });
  b.queue.on('delivery', (d) => { if (['confirmed', 'unconfirmed', 'failed', 'cancelled'].includes(d.status)) b.branch.onDeliveryEnd(d); });
  b.queue.start();
  b.branch = new Branch(b, { readyWaitMs: 30, submitWaitMs: 10, noticeBatchMs: 20, lostBatchMs: 20, verbs: { pollMs: 15, settleMs: 300, turnGraceMs: 100, answerGraceMs: 100 } });
  try {
    const lead = add('lead', 'claude'); const w = add('w', 'omo');
    b.queue.enqueue(w.sessionId, 'head 결정 전문 1/2: 음의 시작은 gate 스윕에만', { origin: { kind: 'agent', session: lead.sessionId } });
    const notices = () => store.db.prepare('SELECT * FROM deliveries WHERE session_id = ? ORDER BY created_at').all(lead.sessionId).filter((r) => isBoardNotice(r.text));
    await until(() => notices().length === 1, 4000);
    const n = notices()[0].text;
    assert.match(n, /@w/); assert.match(n, /head 결정 전문 1\/2/); assert.match(n, /unconfirmed: record_missing/);
  } finally { b.queue.stop(); await tick(100); store.close(); }
});

// ---------- atrium me: 마지막 지시의 상태와 전문 ----------
test('P434 atrium me: 마지막 지시에 그 글의 전달 ID·상태와 전문(full)을 싣고, 앞부분만 보이면 cut. 대기열 글은 "아직 들어가지 않음"으로 보인다', async () => {
  const dir = tmp();
  const store = new Store(path.join(dir, 'board.db'));
  const ws = await workspaceOf(dir);
  try { store.insertWorkspace({ ...ws, createdAt: 1 }); } catch {}
  const b = {
    cfg: { profile: 'dev', terminalSession: 'atrium-dev-p434me', port: 0, dataDir: dir, claudeProjects: path.join(dir, 'projects'), language: 'ko' }, apiToken: 'board-api-token', store, sessions: new Map(), bus: new EventEmitter(), killing: new Set(),
    api: { broadcast: () => {} }, log: () => {}, requireTerminal: () => {}, boardLang: () => 'ko', relay: { stats: () => [] },
    hooked: () => true, summary: () => ({ state: 'working', ask: null }), broadcastSession: () => {},
    ensureLink(from, to, patch = {}) { let l = store.linkByPair(from, to); if (!l) { l = { linkId: 'l' + crypto.randomBytes(4).toString('hex'), from, to, role: patch.role ?? null, spawned: !!patch.spawned, observed: !!patch.observed, createdAt: Date.now() }; store.insertLink(l); } return store.getLink(l.linkId); },
    linkEvent(l, kind, text = null, data = null) { return store.addLinkEvent(l.linkId, kind, text, data); },
  };
  b.branch = new Branch(b, {});
  const add = (name, extra = {}) => { const s = { sessionId: crypto.randomUUID(), name, cwd: dir, paneId: name + ':p1', agentName: name, permissionMode: 'manual', kind: 'claude', origin: 'board', parentSessionId: null, workspaceKey: ws.key, rt: newRuntime({ kind: 'claude' }), createdAt: Date.now(), ...extra }; store.insertSession({ ...s, settingsPath: '', hookToken: '', runtime: s.rt }); b.sessions.set(s.sessionId, s); return s; };
  try {
    const lead = add('head');
    const w = add('worker', { kind: 'omo', parentSessionId: lead.sessionId });
    const body = 'head 승인: m6 실행 3(b7581cd). S6-2 GAA·FinFET 통과, H-10 고침과 R3-2를 받는다. 기본 묶음은 교차 측정 값(NEW 평균 56.6 s)으로 판정한다.\n같은 세션에서 실행 4를 시작한다.';
    const l = b.ensureLink(lead.sessionId, w.sessionId, { spawned: true });
    store.updateLink(l.linkId, { lastText: body, lastKind: 'prompt', lastAt: Date.now(), count: 1 });
    const d = { deliveryId: 'd' + crypto.randomBytes(5).toString('hex'), sessionId: w.sessionId, text: body, status: 'queued', reason: 'working', createdAt: Date.now(), seq: Date.now(), origin: 'agent', fromSession: lead.sessionId };
    store.insertDelivery(d);
    let me = b.branch.me(w);
    const last = me.parent.last;
    assert.ok(last, JSON.stringify(me.parent));
    assert.equal(last.full, body, '--json에 전문');
    assert.equal(last.deliveryId, d.deliveryId);
    assert.equal(last.status, 'queued');
    assert.equal(last.cut, true);
    assert.ok(last.text.length <= 81 && last.text.endsWith('…'), last.text);
    store.updateDelivery(d.deliveryId, { status: 'confirmed', reason: 'record' });
    me = b.branch.me(w);
    assert.equal(me.parent.last.status, 'confirmed');
  } finally { store.close(); }
});

test('P434 atrium me 글: 대기열 글은 "아직 들어가지 않음", 들어간 글의 앞부분은 "앞부분만 보임·전문은 대화에", 확인 못 한 글은 --json을 가리킨다(ko·en)', async () => {
  const { TEXTS } = await import('../src/texts/child.mjs');
  for (const lang of ['ko', 'en']) {
    const t = TEXTS[lang] || TEXTS;
    for (const k of ['queued', 'sent', 'cut', 'unconfirmed', 'failed', 'cancelled']) assert.equal(typeof (t['meLastNote.' + k] ?? (TEXTS.ko && TEXTS.ko['meLastNote.' + k])), 'string', lang + ' ' + k);
  }
  const src = fs.readFileSync(new URL('../bin/atrium-child.mjs', import.meta.url), 'utf8');
  assert.match(src, /meLastNote\./, 'printMe가 상태 글을 붙인다');
});
