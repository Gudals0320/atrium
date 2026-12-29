// "내 대화"의 판 쪽 신호 시험: ★ 스물넷까지·다시 열기, 시킨 일, 자동 카드를 기다리는 중, 질문 바로 아래 입력 칸 글로 카드 닫기, 휴대폰 줄.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import { Store } from '../src/store.mjs';
import { newRuntime, applyHook, applyTermStatus, deriveState } from '../src/state.mjs';
import { workspaceOf } from '../src/git.mjs';
import { DeliveryQueue } from '../src/delivery.mjs';
import { Branch } from '../src/branch.mjs';
import { Backend } from '../src/backend.mjs';
import { AUTO_FRESH_MS } from '../src/decisions.mjs';
import { setChannel, keepChannel, channelCount, CHANNEL_MAX } from '../src/session-channel.mjs';
import { doneAtOf, withCardDealt } from '../src/session-done.mjs';
import { bareAgree, pickTold, doingOf, toldOf, forgetTold, noteTyped } from '../src/human-told.mjs';
import { rowOf, saidOf, SAID_MAX, PhoneFeed, phoneRoute } from '../src/phone.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-talks-'));
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 3000) { const t0 = Date.now(); while (!fn()) { if (Date.now() - t0 > ms) throw new Error('until: 시간 초과'); await tick(10); } }

// 진짜 저장소·전달 대기열·Branch(결정 카드)와 Backend.prototype.send, 가짜 에이전트
async function board({ dir = tmp(), autoDelayMs = 150 } = {}) {
  const store = new Store(path.join(dir, 'board.db'));
  const ws = await workspaceOf(dir);
  try { store.insertWorkspace({ ...ws, createdAt: 1 }); } catch {}
  const cfg = { profile: 'dev', terminalSession: 'atrium-dev-talkstest', port: 0, dataDir: dir, sessionsDir: path.join(dir, 'sessions'), inputQuietMs: 3000, submitConfirmMs: 3000, deliveryMaxWaitMs: 60000, submitRetries: 0 };
  const b = {
    cfg, apiToken: 't', store, sessions: new Map(), bus: new EventEmitter(), killing: new Set(), casts: [],
    api: { broadcast: () => {} }, log: () => {}, requireTerminal: () => {}, touch: () => {},
    adapter: { backend: 'hc', connected: true, readScreen: async () => '' },
    hooked: (s) => s.rt.hooked !== false,
    resolve: (id) => { const s = b.sessions.get(id); if (!s) throw new Error('not_found'); return s; },
    summary: (s) => { const d = deriveState(s.rt); return { state: d.state, ask: d.ask || null, error: d.error || null }; },
    ensureLink: () => null, linkEvent: () => {},
    broadcastSession(s, o = {}) { if (!b.sessions.has(s.sessionId)) return; b.casts.push({ id: s.sessionId, cause: o.cause || null, soon: b.decisions ? b.decisions.askSoon(s.sessionId) : false, cards: b.decisions ? store.openDecisions(s.sessionId).length : 0 }); b.bus.emit('session', s, b.summary(s)); },
  };
  b.queue = new DeliveryQueue({ store, cfg, view: (sid) => { const s = b.sessions.get(sid); if (!s) return { closed: true }; return { state: deriveState(s.rt).state, agentPresent: true, termConnected: true, lastUserInputAt: 0, closed: false, kind: s.kind, hooked: true }; }, send: async () => {} });
  b.branch = new Branch(b, { decisions: { answerGraceMs: 50, autoDelayMs, now: () => b.clock || Date.now() } });
  b.decisions.autoSetting = () => true;
  b.features = { thread: { add: (it) => { const itemId = crypto.randomUUID(); store.insertThreadItem({ itemId, t: it.t || Date.now(), source: it.source, text: it.text, targets: it.targets }); for (const d of it.deliveries) store.insertThreadResult({ deliveryId: d.deliveryId, itemId, sessionId: d.sessionId, name: d.name, status: d.status }); return { itemId }; } } };
  b.queue.on('delivery', (d) => { try { store.updateThreadResult(d.deliveryId, { status: d.status }); } catch {} forgetTold(b.sessions.get(d.sessionId)); });
  let born = 1;
  const add = (name, extra = {}) => {
    const s = { sessionId: 'id-' + name, name, cwd: dir, paneId: name + ':p1', agentName: name, permissionMode: 'manual', kind: 'claude', origin: 'board', parentSessionId: null, workspaceKey: ws.key, rt: newRuntime({}), createdAt: born++, channel: false, ...extra };
    s.rt.term.present = true; s.rt.phase = 'running'; applyTermStatus(s.rt, 'idle');
    store.insertSession({ ...s, settingsPath: '', hookToken: '', runtime: s.rt });
    b.sessions.set(s.sessionId, s); return s;
  };
  const send = (s, text, o = {}) => Backend.prototype.send.call(b, { target: [s.name], text, ...o });
  return { b, dir, store, add, send, stop: async () => { b.queue.stop(); b.decisions.stop(); b.branch.notices.stop(); await tick(30); store.close(); } };
}
const turn = (b, s, answer) => { applyHook(s.rt, { hook_event_name: 'UserPromptSubmit', prompt: '일' }); applyTermStatus(s.rt, 'working'); b.broadcastSession(s); applyHook(s.rt, { hook_event_name: 'Stop', last_assistant_message: answer }); applyTermStatus(s.rt, 'idle'); b.broadcastSession(s); };

test('휴대폰 줄의 일 부모: 계보 부모와 다를 때만 싣는다', () => {
  const row = (x) => rowOf({ sessionId: 'c', name: 'c', state: 'working', ...x });
  assert.equal('up' in row({ parentSessionId: 'a', branch: { child: true, parentSessionId: 'a' } }), false); assert.equal(row({ parentSessionId: 'a', branch: { child: false, parentSessionId: null } }).up, null);
  assert.equal(row({ branch: { child: true, parentSessionId: 'x' } }).up, 'x'); assert.equal('up' in row({ branch: { child: false, parentSessionId: null } }), false);
});

test('★는 열린 세션에 스물넷까지: 넘으면 까닭과 함께 거절하고, 하나를 끄면 다시 켜진다. 이미 켠 ★는 그대로', async () => {
  const { b, dir, add, stop } = await board();
  for (let i = 0; i <= CHANNEL_MAX; i++) add('s' + i);
  for (let i = 0; i < CHANNEL_MAX; i++) assert.equal(setChannel(b, { session: 'id-s' + i, on: true }).changed, true);
  const last = 'id-s' + CHANNEL_MAX;
  assert.throws(() => setChannel(b, { session: last, on: true }), (e) => e.code === 'channel_full' && e.key === 'channelFull' && e.vars.max === CHANNEL_MAX);
  assert.throws(() => setChannel(b, { session: last }), /24/); assert.equal(b.sessions.get(last).channel, false);
  assert.equal(setChannel(b, { session: 'id-s0', on: true }).changed, false, '이미 켠 것은 그대로');
  setChannel(b, { session: 'id-s3', on: false }); assert.equal(setChannel(b, { session: last }).channel, true);
  assert.equal(channelCount(b.sessions.values()), CHANNEL_MAX);
  await stop();
  const again = new Store(path.join(dir, 'board.db')); assert.equal(channelCount(again.openSessions()), CHANNEL_MAX); again.close();
});

test('닫은 ★ 세션을 다시 열면 ★가 남고, 자리가 없으면 ★ 없이 돌아온다(열린 세션의 ★는 건드리지 않는다)', async () => {
  const { b, store, add, stop } = await board();
  for (const n of ['shut', 'plain']) add(n);
  setChannel(b, { session: 'id-shut', on: true }); store.updateSession('id-shut', { closedAt: 5 }); b.sessions.delete('id-shut');
  assert.equal(keepChannel(b, store.getSession('id-shut')), true); assert.equal(keepChannel(b, store.getSession('id-plain')), false); assert.equal(keepChannel(b, null), false);
  for (let i = 0; i < CHANNEL_MAX; i++) { add('s' + i); setChannel(b, { session: 'id-s' + i, on: true }); }
  assert.equal(keepChannel(b, store.getSession('id-shut')), false); assert.equal(store.getSession('id-shut').channel, false, '기록에서도 꺼진다'); assert.equal(channelCount(b.sessions.values()), CHANNEL_MAX);
  await stop();
});

test('휴대폰: 워크스페이스 이름과 그룹이 바뀔 때만 알린다(세션 수만 바뀐 알림은 보내지 않는다)', () => {
  const feed = new PhoneFeed(), ev = (n, members) => phoneRoute(feed, {}, 'workspace.updated', { workspaces: [{ key: 'w', name: 'web', root: 'C:/w', counts: { n }, x: n }], groups: [{ id: 'g1', name: '묶음', members, auto: true }] });
  const [name, v] = ev(1, ['w'])(); assert.equal(name, 'phone.workspaces'); assert.deepEqual(v, { workspaces: [{ key: 'w', name: 'web', root: 'C:/w' }], groups: [{ id: 'g1', name: '묶음', members: ['w'] }] });
  assert.equal(ev(2, ['w']), null); assert.ok(ev(2, []));
});

test('동의만 한 말: 짧은 맞장구와 인자 없는 명령만 건너뛴다', () => {
  for (const x of ['네', '응.', '진행해', '네, 진행해주세요', '그대로 진행해줘', 'ok', 'OK!', 'go ahead', 'yes please', '/compact', '좋아요 계속해', '  ']) assert.equal(bareAgree(x), true, x);
  for (const x of ['네, 그리고 로그인 화면도 고쳐줘', '진행 상황 알려줘', '2번', '진행해?', '왜?', 'A안으로', '이대로 만든다', '/review 결제 쪽', '확인 버튼을 키워줘', '아니요', '멈춰']) assert.equal(bareAgree(x), false, x);
  assert.deepEqual(pickTold([{ text: '로그인 고쳐줘', at: 1 }, { text: '네', at: 2 }]), { text: '로그인 고쳐줘', at: 1 });
  assert.deepEqual(pickTold([{ text: '네', at: 1 }, { text: '진행해', at: 2 }]), { text: '진행해', at: 2 }, '모두 동의면 가장 나중 것');
  assert.equal(pickTold([]), null);
});

test('시킨 일: 사람 글만, 취소한 글은 빼고, 고친 글로, 첫 요청과 터미널에 친 글도', async () => {
  const { b, store, add, send, stop } = await board();
  const s = add('head', { channel: true });
  assert.equal(toldOf(b, s), null); forgetTold(s);
  b.queue.enqueue(s.sessionId, '첫 요청: 가게 목록을 만들어줘', { origin: { kind: 'human' } }); forgetTold(s);
  assert.equal(toldOf(b, s).text, '첫 요청: 가게 목록을 만들어줘');
  await tick(3); b.queue.enqueue(s.sessionId, '[Decision] 배포할까요? → 네', { origin: { kind: 'human' } }); forgetTold(s);
  b.queue.enqueue(s.sessionId, '다른 에이전트가 보낸 긴 지시입니다', { origin: { kind: 'agent' } }); forgetTold(s);
  assert.equal(toldOf(b, s).text, '첫 요청: 가게 목록을 만들어줘', '카드 답과 에이전트 글은 아니다');
  await tick(3); const r = await send(s, '결제 화면을\n고쳐줘');
  assert.equal(toldOf(b, s).text, '결제 화면을 고쳐줘');
  await tick(3); await send(s, '응 진행해');
  assert.equal(toldOf(b, s).text, '결제 화면을 고쳐줘');
  store.setThreadResultText(r.deliveries[0].deliveryId, '결제 화면만 고쳐줘'); forgetTold(s);
  assert.equal(toldOf(b, s).text, '결제 화면만 고쳐줘');
  store.updateThreadResult(r.deliveries[0].deliveryId, { status: 'cancelled' }); forgetTold(s);
  assert.equal(toldOf(b, s).text, '첫 요청: 가게 목록을 만들어줘');
  await tick(3); assert.equal(noteTyped(s, '터미널에서 시킨 일'), true); assert.equal(noteTyped(s, '네'), false);
  assert.equal(toldOf(b, s).text, '터미널에서 시킨 일');
  assert.ok(b.casts.some((c) => c.cause === 'told'), '★ 세션은 보낸 뒤 다시 알린다');
  await stop();
});

test('자동 카드를 기다리는 중(decisions.askSoon): 기다리는 동안만, 카드가 먼저 나가고 꺼진다. 사람이 쓰면 꺼진다', async () => {
  const { b, add, stop } = await board();
  const s = add('head', { channel: true });
  b.decisions.onSession(s, b.summary(s));
  turn(b, s, '다 됐습니다.\n\n이대로 배포할까요?');
  assert.equal(b.decisions.askSoon(s.sessionId), true);
  await until(() => b.casts.some((c) => c.cause === 'ask_soon' && c.soon));
  await until(() => b.store.openDecisions(s.sessionId).length === 1); await tick(5);
  const off = b.casts.filter((c) => c.cause === 'ask_soon' && !c.soon).at(-1);
  assert.ok(off && off.cards === 1, '표시가 꺼질 때 카드는 이미 있다');
  const u = add('u', { channel: true }); b.decisions.onSession(u, b.summary(u));
  turn(b, u, '이름을 바꿀까요?'); assert.equal(b.decisions.askSoon(u.sessionId), true);
  b.decisions.onHuman(u.sessionId, 'pane'); assert.equal(b.decisions.askSoon(u.sessionId), false);
  await tick(5); assert.equal(b.casts.filter((c) => c.id === u.sessionId && c.cause === 'ask_soon').at(-1).soon, false);
  await tick(200); assert.equal(b.store.openDecisions(u.sessionId).length, 0);
  await stop();
});

test('카드 답은 그 세션의 작업 완료를 끄고, 무시와 미루기는 끄지 않는다', async () => {
  const { b, store, add, stop } = await board();
  const h = withCardDealt(b, b.branch.handlers);
  const mk = (s, kind) => store.addDecision({ sessionId: s.sessionId, name: s.name, question: kind + '?', options: [], createdAt: Date.now(), kind }).id;
  for (const [name, kind, call, off] of [['a', 'decide', (id) => h['decision.answer']({ id, answer: 'A안' }), true], ['c', 'check', (id) => h['decision.check']({ id, ok: true }), true], ['d', 'do', (id) => h['decision.done']({ id }), false], ['i', 'decide', (id) => h['decision.ignore']({ id }), false], ['z', 'do', (id) => h['decision.snooze']({ id, until: Date.now() + 60000 }), false]]) {
    const s = add(name, { channel: true }); turn(b, s, '끝'); const at = doneAtOf(s); assert.ok(at);
    s.rt.turn.endedAt = at - 5; s.rt.turn.startedAt = s.rt.lastAnswerAt = at - 9; // 답이 턴 끝과 같은 때가 되지 않게
    call(mk(s, kind)); assert.equal(doneAtOf(s) == null, off, name);
  }
  await stop();
});

test('질문 아래 입력 칸 글(from pane)은 터미널 글처럼 결정·확인 카드를 닫는다. 명령줄 글과 명령(/…), 갓 만든 카드, 실행·나중에는 그대로', async () => {
  const { b, store, add, send, stop } = await board();
  const s = add('head', { channel: true });
  const mk = (kind, ago) => store.addDecision({ sessionId: s.sessionId, name: s.name, question: kind + '?', options: [], createdAt: Date.now() - ago, kind });
  const old = AUTO_FRESH_MS + 1000;
  const ids = { decide: mk('decide', old).id, check: mk('check', old).id, do: mk('do', old).id, later: mk('later', old).id, fresh: mk('decide', 10).id };
  const open = () => store.openDecisions(s.sessionId).map((d) => d.id).sort();
  await send(s, '명령줄에서 쓴 글'); assert.equal(open().length, 5, '명령줄 글은 닫지 않는다');
  await send(s, '/compact', { from: 'pane' }); assert.equal(open().length, 5, '명령은 답이 아니다');
  await send(s, 'A안으로 해줘', { from: 'pane' });
  assert.deepEqual(open(), [ids.do, ids.later, ids.fresh].sort());
  const rec = b.decisions.recentTerminal(); assert.deepEqual(rec.map((d) => [d.id, d.via]).sort(), [[ids.decide, 'pane'], [ids.check, 'pane']].sort(), '다시 열 수 있게 목록에 남는다');
  b.branch.handlers['decision.reopen']({ id: ids.decide }); assert.ok(open().includes(ids.decide));
  await stop();
});

test('휴대폰 줄: ★ 세션에만 시킨 일·작업 완료가 실린다. 질문 확인 중은 싣지 않는다', () => {
  const base = { sessionId: 'x', name: 'x', kind: 'claude', state: 'ready', told: { text: '가'.repeat(400), at: 5 }, askSoon: true, doneAt: 7, doing: { tool: 'Bash', input: { command: 'x'.repeat(400), description: '시험', file_path: 'a' } } };
  const on = rowOf({ ...base, channel: true }), off = rowOf({ ...base, channel: false });
  assert.equal('askSoon' in on, false); assert.equal(on.doneAt, 7); assert.equal(on.told.at, 5); assert.ok(on.told.text.length <= 161);
  assert.equal(on.doing.tool, 'Bash'); assert.ok(on.doing.input.command.length <= 91); assert.equal(Object.keys(on.doing.input).length, 2);
  for (const k of ['channel', 'told', 'askSoon', 'doneAt', 'doing']) assert.equal(k in off, false, k);
});

test('휴대폰 줄의 마지막 답 앞부분: 표·코드 울타리·꾸밈 기호 없이 한 문단, 상한', () => {
  assert.equal(saidOf('## 끝났습니다\n\n**쿠폰** 칸을 `a.js`에서 지웠습니다.\n\n| 화면 | 전 |\n|---|---|\n\n```js\nx\n```\n- 시험 통과'), '끝났습니다 쿠폰 칸을 a.js에서 지웠습니다. 시험 통과');
  assert.ok(saidOf('가'.repeat(900)).length <= SAID_MAX + 1);
  assert.equal(rowOf({ sessionId: 'a', name: 'a', state: 'ready', lastAnswer: '답' }).said, undefined, '★가 아닌 줄에는 없다');
  assert.equal(rowOf({ sessionId: 'a', name: 'a', state: 'ready', lastAnswer: '답', channel: true }).said, '답');
});

test('지금 하는 일: 이번 차례에 부른 마지막 도구만, 인자는 짧게', () => {
  const rt = { turn: { startedAt: 100, endedAt: null }, lastPre: { tool: 'Read', input: { file_path: 'a/'.repeat(200), other: 'x' }, at: 150 } };
  const d = doingOf(rt); assert.equal(d.tool, 'Read'); assert.ok(d.input.file_path.length <= 161); assert.equal('other' in d.input, false);
  assert.equal(doingOf({ ...rt, lastPre: { ...rt.lastPre, at: 50 } }), null, '앞 차례의 도구가 아니다');
  assert.equal(doingOf({ ...rt, turn: { startedAt: 100, endedAt: 200 } }), null); assert.equal(doingOf(null), null);
});
