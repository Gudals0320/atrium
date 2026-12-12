// omo-queue 단위 시험: OmO의 턴이 끝나고 뒤 일(하위 작업·DAG·뒤 터미널·모니터)만 남은 동안 전달 대기열이 기다리던 일.
//   실제 판 12-03 omo-fu-exec: 턴이 마감(deadline-stop, max_runtime)으로 끝난 뒤 생명 주기가 waiting_children(DAG 하나)였는데
//   OmO가 그동안 7501 working을 내 head의 글이 25분 더 기다렸다(DAG가 끝나 OmO가 스스로 턴을 열 때 들어갔다). 30일 동안 같은 꼴 5건(8~25분).
//   그 상태에서 받은 입력은 0.4초 안에 user 메시지(새 턴)가 됐다(19건) = 쉬는 세션과 같다.
// 불변식: 생명 주기 running(한 턴 안의 긴 도구 호출, goal·ulw 이어 가기)·waiting_human·열린 질문·옛 상태(지금 터미널 턴 전)·꼴을 모르는 기록은 기다린다.
//   넣은 글은 기록의 user 메시지로만 확인하고(P434) 다시 치지 않는다. 넣은 뒤 OmO가 턴을 열면 뒤 글은 다시 기다린다.
// 진짜 전달 대기열·deliveryView·omo 기록 읽개와 지어 만든 JSONL(키 이름만 실제와 같다). hc와 omo 없이 돈다
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DeliveryQueue, blockReason } from '../src/delivery.mjs';
import { readOmoRecord, omoBgOnlyOf, promptInRecord, inputAcceptedSince } from '../src/omo-record.mjs';
import { newRuntime, applyTermStatus, deriveState } from '../src/state.mjs';
import { Backend } from '../src/backend.mjs';

const SID = 'omo-sess-q';
const iso = (t) => new Date(t).toISOString();
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 5000) { const t0 = Date.now(); while (!fn()) { if (Date.now() - t0 > ms) throw new Error('until: 시간 초과'); await tick(10); } }

// 지어 만든 omo 기록(실제 판 omo-fu-exec 12-03 꼴): 머리 줄, 생명 주기(입력 번호·하위 작업·뒤 일), assistant, user
function recordFile() {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-omoq-')), '2026-12-03T00-00-00-000Z_' + SID + '.jsonl');
  let rev = 2;
  const put = (o) => fs.appendFileSync(file, JSON.stringify(o) + '\n');
  put({ type: 'session', version: 3, id: SID, timestamp: iso(Date.now() - 3600000), cwd: 'C:\\x' });
  const life = (state, at = Date.now(), extra = {}) => put({ type: 'custom', customType: 'session-lifecycle', timestamp: iso(at), data: { state, humanInputRevision: rev, sessionId: SID, waitingOn: { children: 0, human: [], childSources: [] }, ...extra } });
  return {
    file, put, life,
    running: (at, ch = 0) => life('running', at, { waitingOn: { children: ch, human: [], childSources: ch ? [{ source: 'omo-dag', activeCount: ch }] : [] } }),
    // 턴이 마감으로 끝남 → 하위 작업(DAG)을 기다린다
    deadlineStop: (at) => { put({ type: 'custom', customType: 'deadline-stop', timestamp: iso(at), data: { kind: 'max_runtime' } }); put({ type: 'message', timestamp: iso(at), message: { role: 'toolResult', toolName: 'eval', isError: true, content: [] } }); },
    children: (at) => life('waiting_children', at, { waitingOn: { children: 1, human: [], childSources: [{ source: 'omo-dag', activeCount: 1 }], background: [{ source: 'terminal-monitors', activeCount: 1 }] }, lastStop: { cause: 'deadline' } }),
    background: (at) => life('waiting_background', at, { waitingOn: { children: 0, human: [], background: [{ source: 'terminal-monitors', activeCount: 1 }] } }),
    asst: (stopReason, tools = [], at = Date.now()) => put({ type: 'message', timestamp: iso(at), message: { role: 'assistant', stopReason, content: tools.map((name, i) => ({ type: 'toolCall', id: 'c' + at + i, name, arguments: {} })), timestamp: at } }),
    // OmO가 입력을 받는다: 입력 번호가 오르고 곧 running + user 메시지(실측 0.15~0.4초)
    take: (text, at = Date.now()) => { rev++; life('running', at); put({ type: 'message', timestamp: iso(at), message: { role: 'user', content: [{ type: 'text', text }], timestamp: at } }); },
    ask: (at = Date.now()) => { put({ type: 'message', timestamp: iso(at), message: { role: 'assistant', stopReason: 'toolUse', content: [{ type: 'toolCall', id: 'q1', name: 'ask_user_question', arguments: { questions: [{ question: '고를까요?', options: ['A', 'B'] }] } }] } }); life('waiting_human', at, { waitingOn: { children: 1, human: [{ requestId: 'q1', kind: 'question', since: iso(at) }], childSources: [{ source: 'omo-dag', activeCount: 1 }] } }); },
  };
}

// 판이 띄운 OmO 세션 하나와 deliveryView만 쓰는 가짜 판. 기록은 omoBgOnly가 pollOmoRecord로 다시 읽는다
function fakeBoard() {
  const rec = recordFile();
  const rt = newRuntime({ kind: 'omo', hooked: false });
  rt.hooked = false; rt.kind = 'omo'; rt.phase = 'running'; rt.term.present = true;
  const s = { sessionId: SID, name: 'omo-exec', kind: 'omo', paneId: 'main:p1', rt, lastUserInputAt: 0, _omoRec: null };
  const b = {
    sessions: new Map([[SID, s]]), adapter: { connected: true }, branch: null, sleeper: null,
    hooked: () => false,
    pollOmoRecord: (x) => { if (x.rt.term.status !== 'working') return false; const was = x._omoRec; x._omoRec = readOmoRecord(rec.file, x._omoRec); return was !== x._omoRec; },
    omoBgOnly: Backend.prototype.omoBgOnly,
  };
  const view = () => Backend.prototype.deliveryView.call(b, SID);
  return { b, s, rt, rec, view };
}
const cfg = { inputQuietMs: 3000 };

test('omo-queue 순수: waiting_children·waiting_background는 턴 끝(뒤 일만), running·waiting_human·열린 질문·옛 상태·꼴 모름은 아니다', () => {
  const r = recordFile();
  const t0 = Date.now() - 600000;
  r.running(t0, 1); r.asst('toolUse', ['eval'], t0 + 1000);
  let st = readOmoRecord(r.file);
  assert.equal(omoBgOnlyOf(st, t0 - 10), false, '한 턴 안의 긴 도구 호출(DAG를 기다리는 eval)');
  r.deadlineStop(t0 + 60000); r.children(t0 + 64000);
  st = readOmoRecord(r.file, st);
  assert.equal(omoBgOnlyOf(st, t0 - 10), true, '마감으로 턴이 끝나고 하위 작업만');
  assert.equal(omoBgOnlyOf(st, t0 + 70000), false, '지금 터미널 턴보다 먼저 적힌 상태는 옛것');
  assert.equal(omoBgOnlyOf({ ...st, ok: false }, t0 - 10), false, '꼴을 모르는 기록');
  assert.equal(omoBgOnlyOf(null), false);
  r.background(t0 + 70000);
  st = readOmoRecord(r.file, st);
  assert.equal(omoBgOnlyOf(st, t0 - 10), true, '뒤 터미널·모니터만');
  r.running(t0 + 80000);
  st = readOmoRecord(r.file, st);
  assert.equal(omoBgOnlyOf(st, t0 - 10), false, '뒤 일이 끝나 OmO가 스스로 턴을 열었다');
  r.ask(t0 + 90000);
  st = readOmoRecord(r.file, st);
  assert.equal(omoBgOnlyOf(st, t0 - 10), false, '질문 중(waiting_human)');
  r.life('done', t0 + 95000);
  st = readOmoRecord(r.file, st);
  assert.equal(omoBgOnlyOf(st, t0 - 10), false, 'done은 터미널이 idle을 낸다(여기 들지 않는다)');
});

test('omo-queue 재현(실제 판 omo-fu-exec): 터미널 working + 기록 waiting_children이면 bgOnly, 카드 상태는 working 그대로', () => {
  const f = fakeBoard();
  const t0 = Date.now() - 3 * 3600000;
  applyTermStatus(f.rt, 'idle', t0 - 1000);
  applyTermStatus(f.rt, 'working', t0);
  f.rec.running(t0 + 100, 1); f.rec.asst('toolUse', ['eval'], t0 + 2000);
  assert.equal(f.view().bgOnly, false, '턴 중(한 턴 안의 긴 eval)');
  assert.equal(blockReason(f.view(), Date.now(), cfg), 'working');
  f.rec.deadlineStop(Date.now() - 25 * 60000); f.rec.children(Date.now() - 25 * 60000 + 4000);
  applyTermStatus(f.rt, 'working', Date.now() - 60000); // hc는 working 그대로(뒤 일)
  const v = f.view();
  assert.equal(deriveState(f.rt).state, 'working', '표시는 바꾸지 않는다');
  assert.equal(v.bgOnly, true);
  assert.equal(blockReason(v, Date.now(), cfg), null, '쉬는 세션처럼 보낸다');
});

test('omo-queue 불변식: 쉼 뒤 새 터미널 턴에는 옛 waiting 상태로 넣지 않는다. 다른 종류는 기록을 보지 않는다', () => {
  const f = fakeBoard();
  applyTermStatus(f.rt, 'working', Date.now() - 600000);
  f.rec.background(Date.now() - 300000);
  assert.equal(f.view().bgOnly, true);
  applyTermStatus(f.rt, 'idle', Date.now() - 2000);
  assert.equal(f.view().bgOnly, false, '쉼');
  applyTermStatus(f.rt, 'working', Date.now() - 1000); // OmO가 스스로 연 턴: 터미널이 먼저, 기록의 running은 조금 늦게
  assert.equal(f.view().bgOnly, false, '옛 waiting_background(새 턴 전)로 넣지 않는다');
  f.s.kind = 'codex'; f.rt.kind = 'codex';
  f.rec.background(Date.now());
  assert.equal(f.view().bgOnly, false, 'Codex 등 다른 종류');
});

test('omo-queue 대기열: 뒤 일만 남은 OmO에 한 번 보통 보내기로 넣고 기록으로 확인한다. OmO가 턴을 열면 뒤 글은 다시 기다린다', async () => {
  const f = fakeBoard();
  applyTermStatus(f.rt, 'working', Date.now() - 600000);
  f.rec.running(Date.now() - 590000, 1); f.rec.asst('toolUse', ['eval'], Date.now() - 580000);
  const sent = [], evs = [];
  const rows = new Map();
  const store = { activeDeliveries: () => [], insertDelivery(d) { rows.set(d.deliveryId, { ...d }); }, updateDelivery(id, p) { Object.assign(rows.get(id) || {}, p); }, getDelivery(id) { return rows.get(id) || null; } };
  const recordSeen = (sid, text, since) => { const st = readOmoRecord(f.rec.file, null); if (promptInRecord(st, text, since)) return true; return inputAcceptedSince(st, since) ? 'accepted' : false; };
  const q = new DeliveryQueue({
    store, cfg: { inputQuietMs: 3000, submitConfirmMs: 2000, deliveryMaxWaitMs: 60000, submitRetries: 2, submitEnterMs: 100, submitRetryMs: 150, typeCheckMs: 50, recordCheckMs: 30, heldGraceMs: 200 },
    view: () => f.view(),
    send: async (sid, text) => { sent.push(text); setTimeout(() => f.rec.take(text), 150); }, // OmO는 받아 곧 새 턴을 연다(실측 0.15~0.4초)
    inspect: async () => ({ box: 'empty', seen: false, noResend: true }), pressEnter: async () => {},
    recordSeen, recordOnly: () => true,
  });
  for (const k of ['bg_only', 'recover', 'record_lost']) q.on(k, (e) => evs.push({ k, ...e }));
  q.start();
  try {
    const d1 = q.enqueue(SID, 'head 결정: A로 간다');
    const d2 = q.enqueue(SID, 'head 메모: 둘째 글');
    await tick(700);
    assert.equal(sent.length, 0, '턴 중에는 넣지 않는다');
    assert.equal(d1.reason, 'working');
    f.rec.deadlineStop(Date.now()); f.rec.children(Date.now() + 1);
    await until(() => d1.status === 'confirmed');
    assert.equal(d1.reason, 'record', '기록의 user 메시지로 확인');
    assert.equal(d1.bgOnly, true); assert.equal(d1.typed, false);
    assert.equal(evs.filter((e) => e.k === 'bg_only').length, 1);
    await tick(600);
    assert.equal(sent.length, 1, '넣은 뒤 OmO가 턴을 열었다(running): 뒤 글은 기다린다');
    assert.equal(d2.status, 'queued');
    f.rec.background(Date.now());
    await until(() => d2.status === 'confirmed');
    assert.equal(sent.length, 2);
    assert.equal(d2.bgOnly, true);
    // 스티어링(지금 턴에 넣기)으로 보낸 글도 턴이 끝나 뒤 일만 남았으면 보통 보내기로 들어간다(쉬는 세션과 같다)
    f.rec.background(Date.now() + 2);
    const d3 = q.enqueue(SID, 'head 메모: 셋째 글', { typeNow: true });
    await until(() => d3.status === 'confirmed');
    assert.equal(d3.typed, false, '스티어링(지금 턴)이 아니라 보통 보내기');
    assert.equal(sent.length, 3);
    assert.equal(evs.filter((e) => e.k === 'recover' || e.k === 'record_lost').length, 0, '다시 치거나 잃지 않는다');
  } finally { q.stop(); }
});
