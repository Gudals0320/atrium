// P427 단위 시험: (가) 끊긴 omo(생명 주기 paused)는 터미널이 working이어도 쉼이다(백그라운드 일이 남은 OmO는 7501 working을 낸다),
//   일하는 omo 기록은 판 주기마다 덧붙은 줄만 읽는다. (나) 입력 칸에 사람이 쓰던 글이 있을 때: 판은 그 글과 붙여 제출하지 않는다(어느 종류든),
//   정확히 아는 글만 건드린다(OmO는 모르면 기다린다), 사람이 3초 안에 쳤으면 손대지 않는다, 되돌리기를 화면으로 확인하고 못 하면 글을 판 기록에 남긴다.
// 진짜 전달 대기열·비키기(draftMover)·omo 기록 읽개와 가짜 하네스 화면(입력 칸 꼴만 실제와 같다). hc와 하네스 없이 돈다
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DeliveryQueue, ASIDE_NOW_KINDS } from '../src/delivery.mjs';
import { draftMover, draftKinds, readDraftBox } from '../src/draft-aside.mjs';
import { readOmoRecord, omoPausedOf } from '../src/omo-record.mjs';
import { deriveState, newRuntime, applyTermStatus } from '../src/state.mjs';
import { Backend } from '../src/backend.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-p427-'));
const iso = (t) => new Date(t).toISOString();
const tick = async (n = 6) => { for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)); };

// ---------- (가) 끊긴 omo ----------
function omoRecord() {
  const file = path.join(tmp(), '2026-12-02T00-00-00-000Z_s1.jsonl');
  const put = (o) => fs.appendFileSync(file, JSON.stringify(o) + '\n');
  put({ type: 'session', version: 3, id: 's1', timestamp: iso(Date.now() - 60000), cwd: 'C:\\x' });
  return { file, put, life: (state, at = Date.now()) => put({ type: 'custom', customType: 'session-lifecycle', timestamp: iso(at), data: { state, humanInputRevision: 1, sessionId: 's1' } }) };
}
const omoRt = () => { const rt = newRuntime(); rt.hooked = false; rt.kind = 'omo'; rt.phase = 'running'; rt.term.present = true; return rt; };

test('P427 omo 기록: 생명 주기의 마지막 상태가 paused면 멈춤이다. running·waiting_background·못 읽는 기록은 아니다', () => {
  const r = omoRecord();
  const t0 = Date.now();
  r.life('running', t0 - 5000);
  let st = readOmoRecord(r.file);
  assert.equal(omoPausedOf(st), null);
  r.life('waiting_background', t0 - 4000);
  st = readOmoRecord(r.file, st);
  assert.equal(omoPausedOf(st), null, '떼어 낸 일만 기다리는 중(턴 없음)은 OmO가 스스로 턴을 연다: 멈춤이 아니다');
  r.life('paused', t0 - 1000);
  st = readOmoRecord(r.file, st);
  assert.deepEqual(omoPausedOf(st), { at: t0 - 1000 });
  r.life('running', t0);
  st = readOmoRecord(r.file, st);
  assert.equal(omoPausedOf(st), null, '다시 이어 갔다');
  assert.equal(omoPausedOf({ ...st, ok: false, lifecycle: { state: 'paused', at: 1 } }), null, '꼴을 모르는 기록은 쓰지 않는다');
});

test('P427 불변식: 끊긴 omo는 터미널이 working이어도 쉼(ready)이고, 그 턴 뒤에 다시 이어 가면 working이다. 다른 종류·멈춤 없음은 그대로', () => {
  const rt = omoRt();
  applyTermStatus(rt, 'working', 10_000);
  assert.equal(deriveState(rt).state, 'working');
  rt.omoPaused = { at: 20_000 }; // 그 턴 안에서 Esc(백그라운드 일이 남아 7501은 working 그대로)
  assert.deepEqual(deriveState(rt), { state: 'ready', estimate: 'record paused, term working' });
  applyTermStatus(rt, 'idle', 30_000); applyTermStatus(rt, 'working', 40_000); // 새 턴: 터미널이 먼저 working, 기록의 running은 조금 늦게
  assert.equal(deriveState(rt).state, 'working', '옛 멈춤(새 턴 전)으로 쉼이라 하지 않는다');
  rt.omoPaused = { at: 41_000 };
  assert.equal(deriveState(rt).state, 'ready');
  rt.omoPaused = null;
  assert.equal(deriveState(rt).state, 'working');
  const claude = newRuntime(); claude.hooked = true; applyTermStatus(claude, 'working', 10_000); claude.omoPaused = { at: 20_000 };
  assert.equal(deriveState(claude).state, 'working', 'hook 있는 Claude Code는 보지 않는다');
  rt.omoPaused = { at: null };
  assert.equal(deriveState(rt).state, 'working', '시각을 모르는 멈춤은 쓰지 않는다');
});

// backend 메서드만 가짜 self로 부른다
function omoSelf(file, termStatus = 'working') {
  const s = { sessionId: 's1', name: 'o1', kind: 'omo', paneId: 'p1', rt: omoRt() };
  applyTermStatus(s.rt, termStatus, Date.now() - 60000);
  const events = [], casts = [];
  const self = {
    sessions: new Map([['s1', s]]), cfg: {}, events, casts,
    store: { addEvent: (sid, kind, data) => events.push({ kind, data }), saveRuntime: () => {} },
    log: () => {}, modelFileOf: () => file,
    broadcastSession: (x, o) => casts.push(o.cause),
    noteOmoTurnFailure: () => false,
  };
  for (const m of ['refreshOmoRecord', 'noteOmoPaused', 'pollOmoRecord', 'omoEscLater']) self[m] = Backend.prototype[m].bind(self);
  return { s, self };
}

test('P427 일하는 omo의 주기 읽기: 덧붙은 줄만 접고(통째로 다시 읽지 않음), 멈춤이 생기면 쉼으로 알리고 판 기록은 바뀔 때 한 번', () => {
  const r = omoRecord();
  r.life('running', Date.now() - 30000);
  const { s, self } = omoSelf(r.file);
  assert.equal(self.pollOmoRecord(s), false);
  const st0 = s._omoRec;
  assert.equal(st0.lines, 2);
  assert.equal(self.pollOmoRecord(s), false);
  assert.equal(s._omoRec.lines, 2, '바뀐 것 없으면 줄을 다시 세지 않는다');
  r.life('paused');
  assert.equal(self.pollOmoRecord(s), true);
  assert.equal(s._omoRec.lines, 3, '덧붙은 한 줄만 접었다');
  assert.ok(s._omoRec.pos > st0.pos);
  assert.equal(deriveState(s.rt).state, 'ready');
  assert.deepEqual(self.casts, ['record:poll']);
  r.life('paused'); // 백그라운드 일이 끝나 같은 멈춤을 다시 적는다
  self.pollOmoRecord(s);
  assert.equal(self.events.filter((e) => e.kind === 'omo_paused').length, 1, '같은 멈춤은 판 기록을 더 남기지 않는다');
  r.life('running');
  self.pollOmoRecord(s);
  assert.equal(deriveState(s.rt).state, 'working');
  assert.deepEqual(self.events.filter((e) => e.kind === 'omo_paused').map((e) => !!e.data.cleared), [false, true]);
  assert.ok(self.omoPollCost.n >= 5 && self.omoPollCost.max >= 0, '걸린 시간을 센다');
  const idle = omoSelf(r.file, 'idle');
  assert.equal(idle.self.pollOmoRecord(idle.s), false);
  assert.equal(idle.s._omoRec, undefined, '쉬는 omo는 주기마다 읽지 않는다(터미널 상태 알림이 읽는다)');
});

// ---------- (나) 입력 칸에 쓰던 글 ----------
const RULE = '─'.repeat(40);
// 가짜 하네스: 종류마다 입력 칸 꼴과 비우기 키. 제출은 입력 칸 글 + 보낸 글(판이 비우지 않고 보내면 붙어서 제출된다)
function fakeHarness(kind, draft = '', { rows = null } = {}) {
  const h = { kind, box: draft, stash: null, keys: [], pastes: [], submitted: [], showPaste: true, rows };
  const lines = () => (h.rows && h.box ? h.rows : [h.box]);
  h.screen = () => {
    if (kind === 'claude') return ['Claude Code', '', RULE, '❯ ' + lines().join('\n  '), RULE, '  Haiku'].join('\n');
    if (kind === 'codex') return ['answer', '', '› ' + lines().join('\n  '), '', '  gpt · ~/x'].join('\n');
    const body = lines().map((l, i) => (kind === 'omo' && i === 0 ? '❯ ' + l : l));
    return ['answer', '', RULE, ...(h.box ? body : [kind === 'omo' ? '❯' : '']), RULE, 'C:\\x • task'].join('\n');
  };
  h.type = (raw) => {
    h.keys.push(raw);
    if (raw === '\x13' && kind === 'claude') { if (h.box) { h.stash = h.box; h.box = ''; h.rows = null; } else if (h.stash != null) { h.box = h.stash; h.stash = null; } return; }
    if (raw === '\x03' && kind !== 'claude') { h.box = ''; h.rows = null; return; }
    if (raw.startsWith('\x1b[F') && kind !== 'omo') { const n = raw.length - 3; h.box = [...h.box].slice(0, Math.max(0, [...h.box].length - n)).join(''); if (!h.box) h.rows = null; } // OmO 전체 화면에서 End는 입력 칸이 아니다
  };
  h.paste = (t) => { h.pastes.push(t); if (h.showPaste) h.box += t; };
  h.submit = (t) => { h.submitted.push(h.box + t); h.box = ''; h.rows = null; if (kind === 'claude' && h.stash != null) { h.box = h.stash; h.stash = null; } };
  return h;
}
const cfg = { submitConfirmMs: 30000, deliveryMaxWaitMs: 900000, inputQuietMs: 3000, submitRetryMs: 6000, submitRetries: 2, draftLookMs: 0, typeCheckMs: 0, recordCheckMs: 0 };
function rig(h, { view = {}, edit = null, typedSince = () => false } = {}) {
  const log = { sent: [], drafts: [], steer: [] };
  const v = { state: 'ready', agentPresent: true, termConnected: true, closed: false, lastUserInputAt: 0, kind: h.kind, hooked: h.kind === 'claude', orch: h.kind === 'omo' ? { on: true, kind: 'omo' } : null, ...view };
  const mover = draftMover({
    pending: () => false, read: async () => h.screen(), type: async (sid, raw) => h.type(raw), paste: async (sid, text) => h.paste(text),
    kindOf: () => h.kind, edit: () => edit, userStash: () => false, stashKey: true, clearKey: () => true, typedSince,
  }, { pollMs: 0, polls: 4, pastePolls: 4, sleep: async () => {} });
  const q = new DeliveryQueue({
    store: { rows: new Map(), activeDeliveries: () => [], insertDelivery(d) { this.rows.set(d.deliveryId, { ...d }); }, updateDelivery(id, p) { Object.assign(this.rows.get(id) || {}, p); }, getDelivery(id) { return this.rows.get(id) || null; } },
    cfg, view: () => v,
    send: async (sid, text) => { log.sent.push(text); h.submit(text); },
    inspect: async () => ({ box: readDraftBox(h.screen(), h.kind).text ? 'other' : 'empty', seen: false, noResend: true }), pressEnter: async () => {},
    drafts: { aside: (sid, d) => mover.aside(sid, d), back: (sid, held, d) => mover.back(sid, held, d) },
    recordSeen: (sid, text) => h.submitted.includes(text), // 제출된 글이 그대로 들어갔을 때만 확인(붙은 글은 확인되지 않는다)
  });
  q.on('draft', (r) => log.drafts.push(r));
  q.on('steer_blocked', (r) => log.steer.push(r.why));
  return { q, log, v };
}
async function settle(q, n = 12) { for (let i = 0; i < n; i++) { q.pump(); await tick(); } }
const ASK = 'Reply with the single word ok.';
const DRAFT = 'keep this draft 42';

test('P427 불변식: 쓰던 글(한 줄, 정확히 앎)이 있어도 판은 그 글과 붙여 제출하지 않는다. 지시만 제출하고 글은 입력 칸에 그대로 돌아온다(비키는 모든 종류)', async () => {
  for (const kind of ['claude', 'codex', 'pi', 'omo']) {
    assert.ok(draftKinds.includes(kind));
    const h = fakeHarness(kind, DRAFT);
    const { q, log } = rig(h);
    const d = q.enqueue('s', ASK);
    await settle(q);
    assert.deepEqual(h.submitted, [ASK], kind + ': 붙지 않은 지시만');
    assert.equal(d.status, 'confirmed', kind);
    await settle(q);
    assert.equal(readDraftBox(h.screen(), kind).text, DRAFT, kind + ': 쓰던 글이 돌아왔다');
    assert.ok(['draft_restored'].includes(d.reason), kind + ' ' + d.reason);
    if (kind === 'omo') assert.deepEqual(h.keys, ['\x03'], 'OmO: Ctrl+C(app.clear) 한 번, End·Backspace 없음');
    assert.ok(log.drafts.some((r) => r.phase === 'back' && r.result === 'restored'));
  }
});

test('P427 불변식: OmO 입력 칸의 글을 판이 정확히 모르면(꺾인 여러 줄, 받은 사람 입력 없음) 건드리지 않고 기다린다(까닭 inexact). 사람이 지우면 넣는다', async () => {
  const h = fakeHarness('omo', 'first line of a long draft second line', { rows: ['first line of a long draft', 'second line'] });
  const { q, log } = rig(h);
  const d = q.enqueue('s', ASK);
  await settle(q);
  assert.deepEqual(h.keys, [], '아무 키도 치지 않는다');
  assert.deepEqual(h.submitted, [], '붙여 제출하지 않는다');
  assert.equal(d.status, 'queued'); assert.equal(d.reason, 'draft'); assert.equal(d.draftWhy, 'inexact');
  assert.deepEqual(log.drafts.map((r) => r.phase + ':' + r.why), ['keep:inexact'], '판 기록은 까닭이 바뀔 때 한 번');
  h.box = ''; h.rows = null; // 사람이 보냈거나 지웠다
  await settle(q);
  assert.deepEqual(h.submitted, [ASK]);
  // 판이 받은 사람 입력(draftEdit)이 화면과 같으면 여러 줄도 정확히 안다
  const h2 = fakeHarness('omo', 'line one line two', { rows: ['line one', 'line two'] });
  const r2 = rig(h2, { edit: { text: 'line one\nline two', exact: true } });
  r2.q.enqueue('s', ASK);
  await settle(r2.q);
  assert.deepEqual(h2.submitted, [ASK]);
  assert.deepEqual(h2.pastes, ['line one\nline two'], '받은 글 그대로 되돌린다');
});

test('P427 불변식: 사람이 3초 안에 그 터미널에 쳤으면 비키지도 보내지도 않는다(어느 종류든)', async () => {
  for (const kind of ['claude', 'codex', 'pi', 'omo']) {
    const h = fakeHarness(kind, DRAFT);
    const { q, v } = rig(h, { view: { lastUserInputAt: Date.now() } });
    const d = q.enqueue('s', ASK);
    await settle(q);
    assert.deepEqual(h.keys, [], kind); assert.deepEqual(h.submitted, [], kind);
    assert.equal(d.reason, 'user_typing', kind);
    v.lastUserInputAt = 0;
  }
  // OmO: 판이 비우기 키를 치기 직전에 사람이 쳤다(다시 보기) → 키를 치지 않고 기다린다
  const h = fakeHarness('omo', DRAFT);
  const { q, log } = rig(h, { typedSince: () => true });
  q.enqueue('s', ASK);
  await settle(q, 3);
  assert.deepEqual(h.keys, []); assert.deepEqual(h.submitted, []);
  assert.equal(log.drafts[0].why, 'box_changed');
});

test('P427 되돌리기 확인 실패: 지시만 제출한 뒤 입력 칸이 그 글과 같지 않으면 다시 치지 않고 글을 판 기록에 남긴다(draft_held, 사람에게 보임)', async () => {
  const h = fakeHarness('omo', DRAFT);
  h.showPaste = false; // 붙여 넣은 글이 화면에 보이지 않는다
  const { q, log } = rig(h);
  const d = q.enqueue('s', ASK);
  await settle(q);
  await settle(q);
  assert.deepEqual(h.submitted, [ASK]);
  assert.equal(d.status, 'confirmed'); assert.equal(d.reason, 'draft_held');
  const back = log.drafts.find((r) => r.phase === 'back');
  assert.equal(back.result, 'held'); assert.equal(back.text, DRAFT, '원래 글은 판 기록(delivery_draft)에 남는다');
  assert.equal(h.pastes.length, 1, '되돌리기는 한 번만(눈먼 다시 치기 없음)');
  // 입력 칸에 다른 글이 생겼으면(그새 사람이 쳤다) 덮지 않는다
  const h2 = fakeHarness('omo', DRAFT);
  const r2 = rig(h2);
  const send0 = h2.submit; h2.submit = (t) => { send0(t); h2.box = 'typed meanwhile'; };
  const d2 = r2.q.enqueue('s', ASK);
  await settle(r2.q); await settle(r2.q);
  assert.deepEqual(h2.pastes, [], '다른 글 위에 붙여 넣지 않는다');
  assert.equal(h2.box, 'typed meanwhile');
  assert.equal(d2.reason, 'draft_held');
  assert.equal(r2.log.drafts.find((r) => r.phase === 'back').why, 'box_other');
});

test('P427 일하는 OmO 스티어링: 쓰던 글을 비키고 지금 턴에 넣은 뒤 되돌린다. Codex는 지금처럼 기다린다(Ctrl+C가 턴을 멈춘다)', async () => {
  assert.ok(ASIDE_NOW_KINDS.has('omo') && ASIDE_NOW_KINDS.has('claude') && !ASIDE_NOW_KINDS.has('codex'));
  const h = fakeHarness('omo', DRAFT);
  const { q, log } = rig(h, { view: { state: 'working' } });
  const d = q.enqueue('s', 'Extra instruction.', { typeNow: true, aside: true });
  await settle(q);
  assert.deepEqual(h.submitted, ['Extra instruction.']);
  assert.equal(d.typed, true);
  await settle(q);
  assert.equal(readDraftBox(h.screen(), 'omo').text, DRAFT);
  assert.deepEqual(log.steer, []);
  // 정확히 모르는 글이면 넣지 않고 까닭(draft_in_box)을 보인다
  const hx = fakeHarness('omo', 'a b', { rows: ['a', 'b'] });
  const rx = rig(hx, { view: { state: 'working' } });
  const dx = rx.q.enqueue('s', 'Extra instruction.', { typeNow: true, aside: true });
  await settle(rx.q);
  assert.deepEqual(hx.submitted, []); assert.deepEqual(hx.keys, []);
  assert.equal(dx.reason, 'draft'); assert.equal(dx.steerWhy, 'draft_in_box');
  // Codex
  const hc = fakeHarness('codex', DRAFT);
  const rc = rig(hc, { view: { state: 'working', hooked: false } });
  const dc = rc.q.enqueue('s', 'Extra instruction.', { typeNow: true, aside: true });
  await settle(rc.q);
  assert.deepEqual(hc.keys, [], 'Codex 일하는 중에는 Ctrl+C를 치지 않는다');
  assert.deepEqual(hc.submitted, []);
  assert.equal(dc.steerWhy, 'draft_in_box');
});
