// K12: AGY가 질문 없이 끝나도 터미널 상태 blocked를 내 "응답 필요"로 떠서 뒤 글이 대기열에 묶이던 문제.
// 판은 blocked인 AGY 화면에 사람이 답할 창(권한·질문·신뢰)이 없고 입력 칸이 보이면 두 번 읽어 확인한 뒤 끝남(ready)으로 보고, 대기열 글을 force로 넣는다.
// 화면 글은 AGY 1.5.x 실측 꼴(신뢰 질문, 쉬는 화면)과 실행 파일의 창 글을 일반화해 새로 썼다(실제 대화 없음). hc·agy 없이 돈다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { Store } from '../src/store.mjs';
import { workspaceOf } from '../src/git.mjs';
import { agyDialogOf, agyRestingBlocked } from '../src/screen.mjs';
import { newRuntime, deriveState, applyTermStatus, applyAgyRest, needKey } from '../src/state.mjs';
import { DeliveryQueue } from '../src/delivery.mjs';
import { Backend } from '../src/backend.mjs';
import { HcAdapter } from '../src/hc/adapter.mjs';

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 3000) { const t0 = Date.now(); while (!fn()) { if (Date.now() - t0 > ms) throw new Error('until: 시간 초과'); await tick(10); } }

const RULE = '─'.repeat(80);
const HEAD = ['      ▄▀▀▄        Antigravity CLI 1.5.25', '     ▀▀▀▀▀▀       user (plan)', '', RULE.slice(0, 60)];
// 질문 없이 끝난 턴(아래 줄에 산출물 줄)
const REST = [...HEAD, '> Write a short plan file', '', '  Wrote plan.md with three steps.', '', RULE, '>', RULE, '1 artifact · /artifact to review                                    auto · Gemini · low'].join('\n');
// 글로 묻고 멈춘 턴(창 없음)
const TEXT_ASK = [...HEAD, '> Fix the bug', '', '  Which file should I change, a.js or b.js?', '', RULE, '>', RULE, '? for shortcuts                                    auto · Gemini · low'].join('\n');
const PERMISSION = [...HEAD, '> Run the shell command: mkdir perm-test', '', 'Command', RULE, '', 'Requesting permission for:', '  mkdir perm-test', '', 'Run this command?', '> Yes, allow tool call', "  Yes, and always allow 'mkdir' in this conversation", '  No, deny tool call', '  No, and tell Antigravity what to do differently', '', '↑/↓ Navigate · enter Confirm'].join('\n');
const QUESTION = [...HEAD, '> Pick a color', '', 'Which color do you want?', '> 1. red', '  2. blue', '  3. green', '', '↑/↓ navigate · 1-3 select · enter confirm · esc dismiss'].join('\n');
const TRUST = ['Accessing workspace:', '', '/home/u/exp/b', '', 'Do you trust the contents of this project?', '', 'Antigravity CLI requires permission to read, edit, and execute files here.', '', '> Yes, I trust this folder', '  No, exit', '', '  ↑/↓ Navigate · enter Confirm'].join('\n');
const FILE = [...HEAD, 'Allow access to this file?', '  ../outside.txt', '> Yes, allow access', '  No, deny access'].join('\n');
const DRAWING = [...HEAD, '> Run it', '', '  ⣾ Running command…'].join('\n'); // 입력 칸이 아직 그려지지 않은 화면

test('K12 화면: AGY 창(권한·질문·신뢰·파일 접근)은 창, 창 없이 입력 칸만 보이는 끝은 쉼', () => {
  assert.equal(agyDialogOf(REST), null); assert.equal(agyRestingBlocked(REST), true);
  assert.equal(agyDialogOf(TEXT_ASK), null); assert.equal(agyRestingBlocked(TEXT_ASK), true);
  for (const [name, scr] of [['permission', PERMISSION], ['question', QUESTION], ['trust', TRUST], ['file', FILE]]) {
    assert.ok(agyDialogOf(scr), name); assert.equal(agyRestingBlocked(scr), false, name);
  }
  assert.equal(agyRestingBlocked(DRAWING), false, '입력 칸을 못 읽은 화면은 쉼이 아니다');
  assert.equal(agyRestingBlocked(''), false);
});

function agyRt() {
  const rt = newRuntime({ kind: 'agy', hooked: false });
  rt.term.present = true; rt.phase = 'running'; rt.term.launchPending = false;
  applyTermStatus(rt, 'idle', 1000); applyTermStatus(rt, 'working', 2000); applyTermStatus(rt, 'blocked', 3000);
  return rt;
}

test('K12 상태: 창 없이 blocked인 AGY는 끝남(ready, 턴 끝), 다시 일하면 풀린다', () => {
  const rt = agyRt();
  assert.equal(deriveState(rt).state, 'waiting'); // 확인 전에는 지금처럼 응답 필요
  assert.equal(applyAgyRest(rt, 4000), true);
  const d = deriveState(rt);
  assert.equal(d.state, 'ready'); assert.equal(d.ask, undefined); assert.equal(needKey(d), null);
  assert.equal(rt.turn.endedAt, 4000); assert.equal(rt.workSince, null); assert.equal(rt.lastWork.endedAt, 4000);
  assert.equal(applyAgyRest(rt, 4100), false, '한 번만');
  applyTermStatus(rt, 'working', 5000);
  assert.equal(rt.agyRest, null); assert.equal(deriveState(rt).state, 'working');
  assert.equal(rt.turn.startedAt, 5000); assert.equal(rt.turn.endedAt, null); assert.equal(rt.workSince, 5000);
  applyTermStatus(rt, 'blocked', 6000);
  assert.equal(deriveState(rt).state, 'waiting', '새 막힘은 다시 확인할 때까지 응답 필요');
});

test('K12 불변식: 신뢰 질문(trust_wait)과 다른 종류의 blocked는 그대로', () => {
  const rt = agyRt(); rt.trustScreen = { at: 1 };
  assert.equal(applyAgyRest(rt), false);
  assert.equal(deriveState(rt).state, 'trust_wait');
  rt.agyRest = { at: 2 }; // 어떤 길로든 붙어 있어도 신뢰 질문이 이긴다
  assert.equal(deriveState(rt).state, 'trust_wait');
  for (const kind of ['codex', 'claude', 'omo', 'dsh', 'hermes']) {
    const o = newRuntime({ kind, hooked: false }); o.term.present = true; o.phase = 'running';
    applyTermStatus(o, 'working', 1); applyTermStatus(o, 'blocked', 2);
    assert.equal(applyAgyRest(o), false, kind);
    o.agyRest = { at: 3 };
    assert.equal(deriveState(o).state, 'waiting', kind);
  }
  // hook이 붙은 Claude Code: 신뢰 질문(launch_pending, hook 없음)은 trust_wait 그대로
  const c = newRuntime({ kind: 'claude', hooked: true }); c.term.present = true; c.phase = 'running';
  applyTermStatus(c, 'blocked', 1);
  assert.equal(applyAgyRest(c), false);
  assert.equal(deriveState(c).state, 'trust_wait');
});

// 가짜 판: Backend의 checkBlocked·noteAgyRest·sendPrompt를 그대로 부르고, 화면은 차례로 바꿀 수 있다
function fakeB(screens) {
  const s = { sessionId: 'a1', name: 'ag1', kind: 'agy', paneId: 'p1', agentName: 'ag1', rt: agyRt() };
  const seq = [...screens];
  const ev = [], prompts = [], pokes = [], answers = [];
  const b = {
    cfg: { agyRestConfirmMs: 20 }, sessions: new Map([['a1', s]]),
    store: { addEvent: (sid, kind, data) => ev.push([kind, data]) },
    hooked: () => false,
    refreshAgent: async () => {},
    adapter: {
      readScreen: async () => (seq.length > 1 ? seq.shift() : seq[0]),
      prompt: async (target, text, opts) => { prompts.push([text, opts || null]); },
    },
    queue: { unsubmitted: () => false, poke: (sid) => pokes.push(sid) },
    readScreenAnswer: async () => answers.push(1),
    broadcastSession: () => {},
    noteWorktreeExit: () => false, noteScreenPermission: () => false,
  };
  for (const k of ['checkBlocked', 'noteAgyRest', 'sendPrompt']) b[k] = Backend.prototype[k].bind(b);
  return { b, s, ev, prompts, pokes, answers, show: (x) => { seq.length = 0; seq.push(x); } };
}

test('K12 판: 두 번 읽어 창이 없으면 끝남, 답 읽기와 대기열 찌르기', async () => {
  const { b, s, ev, pokes, answers } = fakeB([REST, REST]);
  await b.checkBlocked(s);
  assert.equal(deriveState(s.rt).state, 'waiting', '확인 전');
  await until(() => s.rt.agyRest);
  assert.equal(deriveState(s.rt).state, 'ready');
  assert.deepEqual(pokes, ['a1']); assert.equal(answers.length, 1);
  assert.ok(ev.some(([k]) => k === 'agy_rest'));
});

test('K12 판: 다시 읽은 화면에 창이 떴으면(그리는 중이었다) 응답 필요 그대로', async () => {
  const { b, s, pokes } = fakeB([REST, PERMISSION]);
  await b.checkBlocked(s);
  await tick(80);
  assert.equal(s.rt.agyRest, null);
  const d = deriveState(s.rt);
  assert.equal(d.state, 'waiting'); assert.equal(d.ask.kind, 'screen');
  assert.deepEqual(pokes, []);
});

test('K12 판: 처음부터 창이면 확인하지 않고 응답 필요, 신뢰 질문은 trust_wait', async () => {
  const p = fakeB([QUESTION]);
  await p.b.checkBlocked(p.s); await tick(60);
  assert.equal(deriveState(p.s.rt).state, 'waiting');
  const t = fakeB([TRUST]);
  await t.b.checkBlocked(t.s); await tick(60);
  assert.equal(deriveState(t.s.rt).state, 'trust_wait');
  assert.equal(t.s.rt.agyRest, null);
});

test('K12 보내기: 쉬는 AGY에는 화면을 다시 보고 force로 넣고, 그새 창이 떴으면 거부(agent_blocked)하고 응답 필요로 돌린다', async () => {
  const { b, s, prompts, show } = fakeB([REST]);
  applyAgyRest(s.rt);
  await b.sendPrompt('a1', 'next task');
  assert.deepEqual(prompts, [['next task', { force: true }]]);
  show(PERMISSION);
  await assert.rejects(b.sendPrompt('a1', 'again'), (e) => e.code === 'agent_blocked');
  assert.equal(prompts.length, 1);
  assert.equal(s.rt.agyRest, null); assert.equal(deriveState(s.rt).state, 'waiting');
  // 쉬는 AGY가 아니면 force 없이(지금 그대로)
  applyTermStatus(s.rt, 'idle');
  await b.sendPrompt('a1', 'plain');
  assert.deepEqual(prompts[1], ['plain', null]);
});

test('K12 hc 어댑터: force는 판이 준 때만 terminal.send에 실린다', async () => {
  const calls = [];
  const fake = { _target: async () => ({ address: 't1', status: { app: 'antigravity', state: 'blocked' } }), _dshGuard: async () => {}, trace: { note: () => {} }, call: async (m, p) => { calls.push([m, p]); return {}; } };
  await HcAdapter.prototype.prompt.call(fake, 'ag1', 'hi');
  await HcAdapter.prototype.prompt.call(fake, 'ag1', 'go', { force: true });
  assert.deepEqual(calls.map(([m, p]) => [m, p.text, p.force]), [['terminal.send', 'hi', undefined], ['terminal.send', 'go', true]]);
});

test('K12 전달 대기열(B1): 응답 필요로 묶였던 글이 끝남으로 풀리면 들어간다', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-k12-'));
  const store = new Store(path.join(dir, 'board.db'));
  const ws = await workspaceOf(dir);
  store.insertWorkspace({ ...ws, createdAt: 1 });
  const { b, s, prompts } = fakeB([REST, REST]);
  b.cfg = { ...b.cfg, inputQuietMs: 3000, submitConfirmMs: 3000, deliveryMaxWaitMs: 60000, submitRetries: 0 };
  store.insertSession({ ...s, cwd: dir, workspaceKey: ws.key, origin: 'board', permissionMode: 'manual', createdAt: Date.now(), settingsPath: '', hookToken: '', runtime: s.rt });
  const q = new DeliveryQueue({
    store, cfg: b.cfg,
    view: () => ({ state: deriveState(s.rt).state, agentPresent: true, termConnected: true, lastUserInputAt: 0, closed: false, kind: 'agy', hooked: false }),
    send: (sid, text) => b.sendPrompt(sid, text),
  });
  b.queue = q; q.start();
  try {
    const d = q.enqueue('a1', 'follow-up', { origin: 'agent' });
    await tick(100);
    assert.equal(prompts.length, 0, '응답 필요 동안은 넣지 않는다');
    assert.equal(q.items.get(d.deliveryId).reason, 'waiting');
    await b.checkBlocked(s);
    await until(() => prompts.length === 1);
    assert.deepEqual(prompts[0], ['follow-up', { force: true }]);
    // 넣은 글로 AGY가 일하기 시작한다(제출 확인)
    applyTermStatus(s.rt, 'working'); q.onAgentWorking('a1');
    await until(() => { const x = q.items.get(d.deliveryId); return !x || ['sent', 'confirmed'].includes(x.status); });
  } finally { q.stop(); store.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});
