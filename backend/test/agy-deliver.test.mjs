// 턴은 끝났고 작업(뒤 명령·타이머·cron·서브에이전트)만 남은 AGY에 보낸 글(전달) 시험.
// 사용자 상태 줄을 쓰면 AGY의 아래 줄("? for shortcuts", "N task(s)")이 없어, 고치기 전에는 작업이 끝날 때까지 대기열에 남았다(실측 69.5초).
// 불변식: 턴이 도는 중, 창이 떴을 때, 사람이 쓰던 글이 있을 때는 넣지 않고, 한 글은 한 번만 넣는다. 기록으로 모르면(원격, 읽지 못함) 화면의 아래 줄로 정한다.
// 화면은 1.6.5 실측 꼴을 일반화해 새로 썼다. agy·hc 없이 돈다(가짜 어댑터, 진짜 대기열·Sleeper·Backend 메서드).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { newRuntime, applyTermStatus } from '../src/state.mjs';
import { agyTurnOver, agySaid } from '../src/agy-tasks.mjs';
import { Sleeper, agyLookOf } from '../src/sleep.mjs';
import { promptOnScreen } from '../src/screen.mjs';
import { DeliveryQueue } from '../src/delivery.mjs';
import { Store } from '../src/store.mjs';
import { workspaceOf } from '../src/git.mjs';
import { Backend } from '../src/backend.mjs';
import { agyHome, CID } from './agy-home.mjs';
import { until } from './wait.mjs';

const SEC = 1000, tick = (ms) => new Promise((r) => setTimeout(r, ms));
const RULE = '─'.repeat(80);
// foot: 맨 아래 줄(사용자 상태 줄이면 AGY의 표지가 없다), spin: 턴이 도는 화면
const screen = ({ foot = 'MY-STATUS-LINE', box = '> Auto mode: edits & safe commands auto-approved (shift+tab to cycle)', spin = false, tasks = 1, said = [] } = {}) => ['  ▄▀▀▄        Antigravity CLI 1.6.5', RULE.slice(0, 60), '> start a ping', '', '● Running (ping -n 75 127.0.0.1) (ctrl+o to expand)', '', '  STARTED', ...said, '', '',
  ...(spin ? ['⣻ Generating...'] : []), RULE, box, RULE, ...(tasks ? [...Array(tasks)].map((_, i) => '  ● [10:56:0' + (i % 10) + '] ping -n 75 127.0.0.1 running').concat(RULE) : []), foot].join('\n');
const DEFAULT = '? for shortcuts                                    auto · Gemini · low · 1 task(s) · /tasks';
const PERMISSION = ['> Run it', '', 'Requesting permission for:', '  mkdir x', '', 'Run this command?', '> Yes, allow tool call', '  No, deny tool call', '', '↑/↓ Navigate · enter Confirm'].join('\n');

test('화면: 사용자 상태 줄이 있어도 입력 칸을 알아본다. 돌개 줄, 창, 쓰던 글이 있으면 넣을 수 없다', () => {
  assert.deepEqual(agyLookOf(screen()), { n: null, sched: null, idle: false, box: 'empty', clear: true });
  assert.equal(agyLookOf(screen({ spin: true })).clear, false);
  assert.equal(agyLookOf(screen({ spin: true, tasks: 14 })).clear, false, '작업 줄이 많아도 입력 칸 바로 위의 돌개 줄을 본다');
  assert.equal(agyLookOf(screen({ foot: 'esc to cancel' })).clear, false);
  assert.deepEqual([agyLookOf(screen({ box: '> half typed' })).box, agyLookOf(screen({ box: '> half typed' })).clear], ['text', false]);
  assert.equal(agyLookOf(PERMISSION).clear, false); assert.equal(agyLookOf('').clear, false);
  for (const t of ['  Yes, the build passed.', '  No, nothing is left.', '  1. Yes, it works']) assert.equal(agyLookOf(screen({ said: [t] })).clear, true, '흔한 답은 창이 아니다: ' + t);
  const quoted = { said: ['  Requesting permission for:'] };
  assert.equal(agyLookOf(screen(quoted)).clear, false, '창의 머리·안내 줄이 보이면 기다린다'); assert.equal(agyLookOf(screen({ ...quoted, foot: DEFAULT })).clear, true, '쉬는 아래 줄이 보이면 전처럼 넣는다');
  assert.deepEqual(promptOnScreen(screen(), 'word is ZEBRA', 'agy'), { box: 'empty', seen: false }, '모드 안내 줄은 사람의 글이 아니다');
});

test('기록의 턴 끝: 새 턴의 줄이 늘었는데 요약 행이 앞 턴의 IDLE이면 턴 중. 넣은 글보다 앞선 IDLE은 잠시 믿지 않는다. 설명하지 못하는 기록은 모름', () => {
  const T = Math.floor(Date.now() / 1000) * 1000 - 600 * SEC, h = agyHome(), over = (now, o = {}) => agyTurnOver({ file: h.file, from: T, now: T + now * SEC, ...o });
  h.step(14); h.row('RUNNING', 1, T + SEC); assert.equal(over(2), false, '턴이 돈다');
  h.task('run_command', { CommandLine: 'ping' }, { at: T + 2 * SEC }); h.step(15); h.row('IDLE', 1, T + 5 * SEC); assert.equal(over(6), true, '턴 끝, 작업 남음');
  h.step(101); assert.equal(over(60), false, 'AGY가 스스로 연 턴: 줄이 먼저 늘고 행은 아직 앞 턴의 IDLE');
  h.row('RUNNING', 1, T + 60 * SEC); assert.equal(over(61), false); h.step(15); h.row('IDLE', 1, T + 63 * SEC); assert.equal(over(64), true, '그 턴도 끝났다');
  assert.equal(over(71, { sentAt: T + 70 * SEC }), false, '방금 넣은 글의 턴이 아직 기록에 없다'); assert.equal(over(90, { sentAt: T + 70 * SEC }), true, '턴을 열지 않는 글(명령)이었다');
  h.row('IDLE', 0, T + 63 * SEC); assert.equal(over(64), null, '남은 것이 없는데 터미널은 일한다');
  h.row('IDLE', 1, T - 30 * SEC); assert.equal(over(1), false, '앞 턴의 행: 막 시작했다'); assert.equal(over(60), null, '오래 그대로면 이 턴의 기록이 아닐 수 있다');
  assert.equal(over(1, { from: 0 }), null); assert.equal(over(1, { file: null }), null); assert.equal(over(1, { file: path.join(h.home, 'conversations', 'none.db') }), null); h.done();
});

// 가짜 판: 진짜 대기열·Sleeper와 Backend의 deliveryView·agyTurnOver·agyBusyNow·sendPrompt. 글을 넣으면 화면의 대화에 보인다(onSend가 기록을 바꾼다)
async function board({ machine = null, noRecord = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-agy-deliver-')), store = new Store(path.join(dir, 'board.db')), h = agyHome(), T = Date.now() - 60 * SEC;
  const ws = await workspaceOf(dir); store.insertWorkspace({ ...ws, createdAt: 1 });
  const rt = newRuntime({ kind: 'agy', hooked: false, now: T - 60 * SEC }); rt.term.present = true; rt.phase = 'running'; rt.term.launchPending = false; rt.launchedAt = T - 60 * SEC; applyTermStatus(rt, 'idle', T - 50 * SEC); applyTermStatus(rt, 'working', T);
  const s = { sessionId: 'g1', name: 'g1', kind: 'agy', paneId: 'main:p1', agentName: 'g1', rt, harnessPlan: { harnessSessionId: noRecord ? 'none' : CID }, ...(machine ? { machine } : {}) };
  store.insertSession({ ...s, cwd: dir, workspaceKey: ws.key, origin: 'board', permissionMode: 'manual', createdAt: Date.now(), settingsPath: '', hookToken: '', runtime: rt });
  const x = { h, s, T, sent: [], reads: 0, scr: screen(), onSend: () => {}, onRead: () => {} };
  const b = { cfg: { agyHome: h.home, inputQuietMs: 3000, submitConfirmMs: 30000, deliveryMaxWaitMs: 60000, submitRetries: 0, screenCheckMs: 20, dialogLookMs: 20 }, sessions: new Map([['g1', s]]), store, branch: null, log() {}, hooked: () => false, harnessSessionIdOf: (y) => y.harnessPlan.harnessSessionId,
    adapter: { connected: true, readScreen: async () => { x.reads++; const v = x.scr; x.onRead(); return v; }, prompt: async (_, text) => { x.sent.push(text); x.scr = screen({ said: ['> ' + text], spin: true }); x.onSend(text); } } };
  for (const k of ['deliveryView', 'agyFileOf', 'agyTurnOver', 'agyBusyNow', 'sendPrompt', 'modelFileOf']) b[k] = Backend.prototype[k].bind(b);
  const sl = b.sleeper = new Sleeper(b, { timers: false }); sl.bgView = () => null;
  const q = b.queue = new DeliveryQueue({ store, cfg: b.cfg, view: b.deliveryView, send: b.sendPrompt, inspect: async (_, text) => { const r = promptOnScreen(x.scr, text, 'agy'); return !r.seen && (r.box === 'empty' || r.box === 'other') && s._agySent && agySaid({ ...s._agySent, text }) ? { ...r, seen: true, noResend: true } : { ...r, noResend: true }; }, dialogOpen: async () => b.agyBusyNow(s) });
  // 대기열 주기(500ms)를 기다리지 않게 손으로 돌린다
  const pump = async (n = 12) => { for (let i = 0; i < n; i++) { q.pump(); await tick(5); } };
  const stale = () => { sl.agyLook.delete('g1'); };
  return Object.assign(x, { b, q, sl, pump, stale, rest(open = 1) { h.step(14); h.task('run_command', { CommandLine: 'ping' }, { at: T + SEC }); h.step(15); h.row('IDLE', open, T + 3 * SEC); }, done() { q.stop(); store.close(); h.done(); fs.rmSync(dir, { recursive: true, force: true }); } });
}
const status = (x, d) => x.b.store.getDelivery(d.deliveryId).status;

test('전달: 상태 줄이 있어도 턴이 끝났으면 바로 넣고 한 번 확인한다. 뒤 글은 그 턴이 끝난 뒤에 넣는다', async () => {
  const x = await board(); x.rest();
  x.onSend = () => { x.h.step(14); }; // 줄이 먼저 늘고 행은 아직 IDLE이다
  const a = x.q.enqueue('g1', 'word one is ZEBRA'), c = x.q.enqueue('g1', 'word two is MANGO');
  await until(async () => { await x.pump(1); return status(x, a) === 'confirmed'; });
  assert.deepEqual(x.sent, ['word one is ZEBRA']); assert.equal(x.b.store.getDelivery(a.deliveryId).reason, 'screen');
  x.scr = screen({ said: ['> word one is ZEBRA'] }); // 돌개 줄이 잠깐 보이지 않아도 기록이 막는다
  x.stale(); await x.pump(); assert.equal(x.sent.length, 1, '줄 수가 요약 행과 다르다'); x.h.row('RUNNING', 1, Date.now()); x.stale(); await x.pump(); assert.equal(x.sent.length, 1); assert.equal(status(x, c), 'queued');
  x.h.step(15); x.h.row('IDLE', 1, Date.now() + 5); x.stale();
  await until(async () => { await x.pump(1); return status(x, c) === 'confirmed'; });
  assert.deepEqual(x.sent, ['word one is ZEBRA', 'word two is MANGO']); x.done();
});

test('전달: AGY가 스스로 연 턴, 쓰던 글, 열린 창에는 넣지 않고 풀리면 넣는다', async () => {
  const x = await board(); x.rest(); const d = x.q.enqueue('g1', 'word is ZEBRA'), hold = async (why) => { x.stale(); await x.pump(); assert.equal(x.sent.length, 0, why); assert.equal(status(x, d), 'queued', why); };
  x.h.step(101); await hold('작업이 끝나 스스로 턴을 열었다(행은 옛 IDLE)'); x.h.row('RUNNING', 1, x.T + 40 * SEC); await hold('도는 턴'); x.h.step(15); x.h.row('IDLE', 1, x.T + 42 * SEC);
  x.scr = screen({ box: '> half typed' }); await hold('사람이 쓰던 글'); x.scr = PERMISSION; await hold('권한 창'); x.scr = screen({ spin: true }); await hold('돌개 줄');
  x.scr = screen(); x.stale(); await until(async () => { await x.pump(1); return x.sent.length === 1; }); x.done();
});

test('전달: 넣기 직전에 다시 본다. 앞서 본 화면이 새것이어도 그새 뜬 창·쓰던 글·새 턴에는 넣지 않는다', async () => {
  for (const [why, change, at = 1] of [['창', (x) => { x.scr = PERMISSION; }], ['쓰던 글', (x) => { x.scr = screen({ box: '> hi' }); }], ['새 턴', (x) => { x.h.step(101); }, 2]]) {
    const x = await board(); x.rest(); x.s.rt.launchedAt = 0;
    x.onRead = () => { if (x.reads === at) at === 1 ? setTimeout(() => change(x), 0) : change(x); }; // 첫 읽기는 넣을 수 있는 화면이고, 그 뒤(새 턴은 넣기 직전의 둘째 읽기 때) 바뀐다
    const d = x.q.enqueue('g1', 'word is ZEBRA'); await tick(10); assert.equal(x.sl.agyLook.get('g1').clear, true, why); await x.pump();
    assert.equal(x.sent.length, 0, why); assert.equal(status(x, d), 'queued', why); x.done();
  }
});

test('전달: 기록이 없거나 원격 기계면 전처럼 화면의 아래 줄로 정한다', async () => {
  for (const o of [{ noRecord: true }, { machine: 'box' }]) {
    const x = await board(o); x.rest(); assert.equal(x.b.agyTurnOver(x.s), null);
    x.q.enqueue('g1', 'word is ZEBRA'); await x.pump(); assert.equal(x.sent.length, 0, '아래 줄이 없으면 기다린다');
    x.scr = screen({ foot: DEFAULT }); x.stale(); await until(async () => { await x.pump(1); return x.sent.length === 1; }); x.done();
  }
});

test('전달: 첫머리가 화면 밖으로 밀린 긴 글도 대화 기록의 사용자 줄로 확인한다. 넣기 앞의 같은 글과 다른 글은 세지 않는다', async () => {
  const x = await board(); x.rest(); const long = 'word is ZEBRA, 첫 줄\n' + 'line of a long message\n'.repeat(60), d = x.q.enqueue('g1', long);
  x.onSend = () => { x.scr = screen({ said: ['  line of a long message'], spin: true }); };
  await until(async () => { await x.pump(1); return x.sent.length === 1; }); await tick(60); await x.pump(); assert.equal(status(x, d), 'sent', '화면에도 기록에도 없다');
  const say = (t) => x.h.step(14, 3, null, Buffer.from(t)), said = () => agySaid({ ...x.s._agySent, text: long }), { after } = x.s._agySent;
  say('another text'); assert.equal(said(), false); say(long); assert.equal(said(), true); assert.equal(agySaid({ ...x.s._agySent, after: after + 2, text: long }), false, '넣기 앞의 줄');
  await until(async () => { await x.pump(1); return status(x, d) === 'confirmed'; }); assert.equal(x.sent.length, 1); x.done();
});

test('전달: 기다리는 글이 없으면 화면도 기록도 읽지 않는다', async () => {
  const x = await board(); x.rest(); for (let i = 0; i < 5; i++) { assert.equal(x.b.deliveryView('g1').bgOnly, false); await tick(2); } assert.equal(x.reads, 0); x.done();
});

test('전달: 앞선 같은 글의 _agySent 기록이 남아 있어도 입력 칸에 쓰던 글(other)이 있으면 box를 빈 칸으로 덮지 않는다', async () => {
  const x = await board();
  x.s._agySent = { at: Date.now() - 1000, file: x.h.file, after: -1 };
  x.h.step(14, 3, null, Buffer.from('repeat steer'));
  x.scr = screen({ box: '> half typed', spin: true });
  const look = await x.q.inspect('g1', 'repeat steer');
  assert.equal(look.box, 'other');
  assert.equal(look.seen, true);
  x.done();
});
