// bg-queue 단위 시험: 뒤 일(셸·하위 에이전트·MCP)이 도는 동안 전달 대기열이 끝없이 기다리던 일.
// 실제 판에서 본 순서: 턴 안에서 PreCompact(Claude Code가 압축을 뒤에서 돌린다) → Stop(뒤 하위 에이전트 남음) → 압축 하위 에이전트의 SubagentStop
// → 뒤 하위 에이전트의 도구 hook(agent_id) → 터미널은 working 그대로, PostCompact는 다음 턴이 열릴 때에야 온다.
// 고치기 전에는 estimate compacting이 남아 bgOnly가 꺼졌고 전달이 reason working으로 3시간 기다렸다(백엔드가 다시 뜰 때까지).
// 불변식: 턴 중(주 에이전트의 도구 hook, 새 UserPromptSubmit)과 턴 끝 뒤에 시작한 압축은 기다리고, 턴 끝 신호가 없는 종류(Codex)는 그대로 기다린다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newRuntime, applyHook, applyTermStatus, deriveState } from '../src/state.mjs';
import { DeliveryQueue, bgOnlyOf, blockReason, compactBlocks } from '../src/delivery.mjs';
import { backgroundList } from '../src/sleep.mjs';
import { Backend } from '../src/backend.mjs';

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 5000) { const t0 = Date.now(); while (!fn()) { if (Date.now() - t0 > ms) throw new Error('until: 시간 초과'); await tick(10); } }
const AGENT_BG = [{ id: 'a1', type: 'subagent', status: 'running', agent_type: 'general-purpose' }];

// 판이 띄운 Claude Code 세션 하나와 deliveryView만 쓰는 가짜 판(p240.test.mjs와 같은 꼴). 시각은 t0부터 손으로 민다
function fakeBoard({ kind = 'claude', hooked = kind === 'claude', sdk = false } = {}) {
  const rt = newRuntime({ kind, hooked });
  rt.term.present = true; rt.phase = 'running';
  let now = Date.now() - 60 * 60000;
  applyTermStatus(rt, 'idle', now);
  const s = { sessionId: 's1', name: 'head', kind, paneId: sdk ? null : 'main:p1', rt, lastUserInputAt: 0, ...(sdk ? { billing: 'sdk' } : {}) };
  const b = {
    sessions: new Map([[s.sessionId, s]]), adapter: { connected: true }, branch: null,
    hooked: (x) => x.rt.hooked !== false,
    sleeper: { going: new Set(), bgView: (x) => (x.kind !== 'claude' || !x.paneId || x.rt.sleep ? null : backgroundList(x.rt.bg, null, now)) },
  };
  const at = (ms = 1000) => (now += ms);
  const hook = (body, ms) => applyHook(rt, body, at(ms));
  const term = (st, ms) => applyTermStatus(rt, st, at(ms));
  const view = () => Backend.prototype.deliveryView.call(b, s.sessionId);
  return { b, s, rt, view, hook, term, at };
}

// 실제 판(library-temp-head)의 순서를 그대로 민다
function realSequence(f) {
  f.hook({ hook_event_name: 'UserPromptSubmit', prompt: '<task-notification>…</task-notification>' });
  f.term('working', 10);
  f.hook({ hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_input: { run_in_background: true } }, 5000);
  f.hook({ hook_event_name: 'PreCompact', trigger: 'auto' }, 40000); // 턴 안에서 시작한 뒤 압축
  f.hook({ hook_event_name: 'Stop', last_assistant_message: '판정 결과…', background_tasks: AGENT_BG }, 12000);
  f.hook({ hook_event_name: 'SubagentStop', agent_id: 'compact-1', agent_type: '', background_tasks: [] }, 48000); // 압축 하위 에이전트가 끝남(목록이 빈 경우까지)
  f.hook({ hook_event_name: 'PreToolUse', tool_name: 'Read', tool_input: { file_path: 'x' }, agent_id: 'a1', agent_type: 'general-purpose' }, 6000); // 뒤 하위 에이전트
  f.term('working', 10); // hc는 뒤 일 때문에 working 그대로
}

test('bg-queue 재현: 턴 안의 뒤 압축 + 뒤 하위 에이전트 — 턴이 끝났으면 bgOnly, 카드 상태(working·compacting)는 그대로', () => {
  const f = fakeBoard();
  realSequence(f);
  const d = deriveState(f.rt);
  assert.equal(d.state, 'working'); assert.equal(d.estimate, 'compacting', '표시는 바꾸지 않는다');
  assert.equal(compactBlocks(f.rt), false, '턴 안에서 시작한 압축은 막지 않는다');
  const v = f.view();
  assert.equal(v.bgOnly, true);
  assert.equal(blockReason(v, Date.now(), { inputQuietMs: 3000 }), null, '쉬는 세션처럼 보낸다');
  // 몇 시간이 지나도(PostCompact 없음) 그대로 보낸다
  f.at(3 * 60 * 60000);
  assert.equal(f.view().bgOnly, true);
});

test('bg-queue: 뒤 일 목록이 비거나 없어도(MCP·모르는 뒤 일) 턴 끝이면 넣는다', () => {
  const f = fakeBoard();
  f.hook({ hook_event_name: 'UserPromptSubmit', prompt: '일' }); f.term('working', 10);
  f.hook({ hook_event_name: 'Stop', last_assistant_message: '끝' }, 3000); // background_tasks 없음
  f.term('working', 10); // 화면 아래줄 "1 MCP … running" 등으로 hc가 working
  assert.equal(f.view().bgOnly, true);
  f.hook({ hook_event_name: 'SubagentStop', agent_id: 'x', background_tasks: [] }, 100);
  assert.equal(f.view().bgOnly, true, 'SubagentStop이 목록을 비워도');
});

test('bg-queue 불변식: 턴 중은 기다린다(Stop 전, 주 에이전트 도구 hook, 새 UserPromptSubmit)', () => {
  const f = fakeBoard();
  f.hook({ hook_event_name: 'UserPromptSubmit', prompt: '일' }); f.term('working', 10);
  assert.equal(f.view().bgOnly, false, 'Stop 전');
  f.hook({ hook_event_name: 'Stop', background_tasks: AGENT_BG }, 3000);
  f.hook({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'ls' } }, 500); // 주 에이전트가 다시 일한다(UserPromptSubmit 없는 새 턴)
  assert.equal(f.view().bgOnly, false, 'Stop 뒤 주 에이전트의 도구 hook');
  f.hook({ hook_event_name: 'Stop', background_tasks: [] }, 3000);
  assert.equal(f.view().bgOnly, true);
  f.hook({ hook_event_name: 'UserPromptSubmit', prompt: '다음' }, 100);
  assert.equal(f.view().bgOnly, false, '새 턴');
  assert.equal(blockReason(f.view(), Date.now(), { inputQuietMs: 3000 }), 'working');
});

test('bg-queue 불변식: 턴 끝 뒤에 시작한 압축(쉬는 동안·사람의 /compact)은 PostCompact까지 기다리고, 턴 시작의 압축도 턴 중이다', () => {
  const f = fakeBoard();
  f.hook({ hook_event_name: 'UserPromptSubmit', prompt: '일' }); f.term('working', 10);
  f.hook({ hook_event_name: 'Stop', background_tasks: AGENT_BG }, 3000);
  f.term('working', 10);
  f.hook({ hook_event_name: 'PreCompact', trigger: 'auto' }, 2000);
  assert.equal(deriveState(f.rt).estimate, 'compacting');
  assert.equal(compactBlocks(f.rt), true);
  assert.equal(f.view().bgOnly, false, '압축 중');
  f.hook({ hook_event_name: 'PostCompact', trigger: 'auto' }, 30000);
  assert.equal(f.view().bgOnly, true, '압축이 끝나면');
  // 턴을 열자마자 압축(앞 압축) → 턴이 끝나지 않았으니 기다린다
  const g = fakeBoard();
  g.hook({ hook_event_name: 'UserPromptSubmit', prompt: '긴 대화' }); g.term('working', 10);
  g.hook({ hook_event_name: 'PreCompact', trigger: 'auto' }, 100);
  assert.equal(g.view().bgOnly, false);
});

test('bg-queue 불변식: 턴 끝 신호가 없는 종류(Codex, hook 없는 Claude Code)는 working이면 기다린다. SDK 세션은 뒤 일이 보여야 한다', () => {
  const c = fakeBoard({ kind: 'codex' });
  c.term('working', 10);
  assert.equal(c.view().bgOnly, false);
  const h = fakeBoard({ hooked: false });
  h.term('working', 10);
  assert.equal(h.view().bgOnly, false);
  const f = fakeBoard();
  f.hook({ hook_event_name: 'UserPromptSubmit', prompt: '일' }); f.term('working', 10);
  f.hook({ hook_event_name: 'Stop' }, 3000);
  assert.equal(bgOnlyOf(f.rt, deriveState(f.rt), null, { needBg: true }), false, 'needBg(SDK)');
  assert.equal(bgOnlyOf(f.rt, deriveState(f.rt), { n: 1 }, { needBg: true }), true);
});

test('bg-queue 대기열: 실제 판 순서에서 글이 곧바로 들어가고(bg_only) 다시 보내지 않는다', async () => {
  const f = fakeBoard();
  realSequence(f);
  const sent = [], events = [];
  const store = { rows: new Map(), activeDeliveries: () => [], insertDelivery(d) { this.rows.set(d.deliveryId, { ...d }); }, updateDelivery(id, p) { Object.assign(this.rows.get(id) || {}, p); }, getDelivery(id) { return this.rows.get(id) || null; } };
  const q = new DeliveryQueue({
    store, cfg: { inputQuietMs: 3000, submitConfirmMs: 300, deliveryMaxWaitMs: 60000, submitRetries: 2, submitEnterMs: 20, submitRetryMs: 40, submitLooks: 1 },
    view: () => f.view(), send: async (sid, text) => { sent.push(text); },
    inspect: async () => ({ box: 'empty', seen: false }), pressEnter: async () => {},
  });
  q.on('bg_only', (r) => events.push(r));
  q.start();
  try {
    const d = q.enqueue(f.s.sessionId, '일 u542322 닫힘 알림');
    await until(() => sent.length === 1);
    assert.equal(d.bgOnly, true); assert.equal(events.length, 1);
    assert.notEqual(d.reason, 'working');
    await until(() => d.status === 'unconfirmed', 3000);
    assert.equal(sent.length, 1, '빈 입력 칸이어도 다시 보내지 않는다(P240: Claude Code 대기 메시지가 됐을 수 있다)');
  } finally { q.stop(); }
});
