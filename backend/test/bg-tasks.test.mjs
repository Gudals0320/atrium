// 지금 도는 뒤 일(rt.bg): 턴이 도는 동안 띄우고 멈춘 것, 시작한 때, 기록으로 안 끝남. 턴은 끝났고 뒤 일만 도는 세션의 표시(rest)와 휴대폰 줄
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyHook, deriveState, newRuntime } from '../src/state.mjs';
import { endedIn } from '../src/bg-tasks.mjs';
import { backgroundList } from '../src/sleep.mjs';
import { atRest } from '../src/session-hold.mjs';
import { rowOf } from '../src/phone.mjs';
import { applyBgEvent, bgView } from '../src/sdk-face.mjs';

const T = 1_000_000_000_000;
const post = (tool, input, res, more = {}) => ({ hook_event_name: 'PostToolUse', tool_name: tool, tool_use_id: 'u', tool_input: input, tool_response: res, ...more });
const stop = (list) => ({ hook_event_name: 'Stop', last_assistant_message: 'ok', background_tasks: list });

test('턴이 도는 동안 띄운 셸과 감시가 바로 목록에 든다. 시작한 때는 턴 끝의 목록에서도 이어진다', () => {
  const rt = newRuntime();
  applyHook(rt, { hook_event_name: 'UserPromptSubmit', prompt: 'x' }, T);
  applyHook(rt, post('Bash', { command: 'npm run dev', run_in_background: true }, { stdout: '', backgroundTaskId: 'b1' }), T + 1000);
  applyHook(rt, post('Monitor', { command: 'tail -f log', description: '오류 줄' }, { taskId: 'm1', persistent: false }), T + 2000);
  applyHook(rt, post('Bash', { command: 'ls' }, { stdout: 'a' }), T + 3000);
  assert.deepEqual(rt.bg.tasks, [{ id: 'b1', type: 'shell', label: 'npm run dev', startedAt: T + 1000 }, { id: 'm1', type: 'monitor', label: '오류 줄', startedAt: T + 2000 }]);
  applyHook(rt, stop([{ id: 'b1', type: 'shell', status: 'running', command: 'npm run dev' }, { id: 'b9', type: 'shell', status: 'running', command: 'old' }]), T + 9000);
  assert.deepEqual(rt.bg.tasks, [{ id: 'b1', type: 'shell', label: 'npm run dev', startedAt: T + 1000 }, { id: 'b9', type: 'shell', label: 'old' }], '언제 시작했는지 모르면 싣지 않는다');
  assert.deepEqual(backgroundList(rt.bg, null, T + 9000).items[0], { kind: 'shell', label: 'npm run dev', id: 'b1', startedAt: T + 1000 });
});

test('멈춘 것은 바로 빠지고, 하위 에이전트가 띄운 셸과 SDK 세션은 더하지 않는다', () => {
  const rt = newRuntime(), run = (id, more) => applyHook(rt, post('Bash', { command: 'sleep 9' }, { backgroundTaskId: id }, more), T);
  run('b1'); run('b2', { agent_id: 'a1' }); run('b1');
  assert.deepEqual(rt.bg.tasks.map((x) => x.id), ['b1']);
  applyHook(rt, post('TaskStop', { task_id: 'b1' }, {}), T + 1); assert.deepEqual(rt.bg.tasks, []);
  const sdk = newRuntime(); applyBgEvent(sdk, { kind: 'bg', tasks: [{ id: 'z', type: 'shell', label: 'z' }] }, T);
  applyHook(sdk, post('Bash', { command: 'z' }, { backgroundTaskId: 'z' }), T + 5); assert.equal(sdk.bg ?? null, null);
  applyBgEvent(sdk, { kind: 'bg', tasks: [{ id: 'z', type: 'shell', label: 'z' }, { id: 'm', type: 'monitor', label: 'w' }] }, T + 9000);
  assert.deepEqual(bgView(sdk, T + 9000).items, [{ kind: 'shell', label: 'z', id: 'z', startedAt: T }, { kind: 'monitor', label: 'w', id: 'm', startedAt: T + 9000 }]);
});

test('하위 에이전트가 제 안에서 돌리는 명령은 이 세션의 셸이 아니다', () => {
  const rt = newRuntime(), dev = { id: 'b1', type: 'shell', status: 'running', description: 'Dev server' }, inner = { id: 'x1', type: 'shell', status: 'running', description: 'npm test' }, agent = { id: 'a1', type: 'subagent', status: 'running', description: '조사' };
  applyHook(rt, post('Bash', { command: 'npm run dev', description: 'Dev server' }, { backgroundTaskId: 'b1', timedOutAfterMs: 3000 }), T);
  applyHook(rt, stop([inner, dev, agent]), T + 9);
  const l = backgroundList(rt.bg, null, T + 9); assert.deepEqual(l.items.map((x) => [x.label, !!x.sub]), [['npm test', true], ['Dev server', false], ['조사', false]]);
  assert.deepEqual(rowOf({ sessionId: 's', name: 'a', state: 'working', background: l }).background.items.map((x) => x.label), ['Dev server']);
  applyHook(rt, stop([inner, dev]), T + 20); assert.ok(!backgroundList(rt.bg, null, T + 20).items.some((x) => x.sub), '하위 에이전트가 끝난 뒤에도 도는 셸은 보인다');
});

test('시작한 때를 모르는 제 셸(판이 꺼진 사이 띄움)은 하위 에이전트가 돌아도 남고, SDK 세션의 셸은 턴 끝에도 시간이 이어진다', () => {
  const dev = { id: 'b1', type: 'shell', status: 'running', description: 'Dev server' }, agent = { id: 'a1', type: 'subagent', status: 'running', description: '조사' };
  const rt = newRuntime(); applyHook(rt, stop([dev]), T); applyHook(rt, stop([dev, agent]), T + 9); assert.ok(!backgroundList(rt.bg, null, T + 9).items.some((x) => x.sub));
  const sdk = newRuntime(); sdk.sdkBg = { list: [{ id: 'b1', type: 'shell', label: 'Dev server', startedAt: T }], listAt: T, pending: {}, at: T };
  applyHook(sdk, stop([dev, agent]), T + 9); assert.deepEqual(sdk.bg.tasks.map((x) => [x.id, x.startedAt || null, !!x.sub]), [['b1', T, false], ['a1', null, false]]);
});

test('기록의 알림으로 끝남을 안다: 끝난 상태가 적힌 것만, 묶인 알림도', () => {
  const note = (id, st) => `<task-notification>\n<task-id>${id}</task-id>\n${st ? `<status>${st}</status>\n` : '<event>한 줄</event>\n'}</task-notification>`;
  const msgs = [{ role: 'user', text: note('b1', 'completed') + note('b2', 'failed') }, { role: 'assistant', text: note('b3', 'completed') }, { role: 'user', text: note('m1') }, { role: 'user', text: '<task-id>b4</task-id><status>completed</status>' }];
  assert.deepEqual(endedIn(msgs, ['b1', 'b2', 'b3', 'b4', 'm1'].map((id) => ({ id }))).sort(), ['b1', 'b2']);
  assert.deepEqual(endedIn(msgs, null), []);
});

test('턴이 끝났고 뒤 일만 돌면 쉬는 것이다. 뒤 일이 보이지 않거나 새 턴이 열리면 아니다', () => {
  const rt = newRuntime({ now: T }), s = { sessionId: 's', kind: 'claude', paneId: 'p', rt }, b = { hooked: () => true };
  rt.phase = 'running'; rt.term.present = true; rt.term.status = 'working';
  const now = Date.now(), rest = () => atRest(b, s, deriveState(rt));
  applyHook(rt, { hook_event_name: 'UserPromptSubmit', prompt: 'x' }, now - 9000);
  applyHook(rt, post('Bash', { command: 'sleep 60' }, { backgroundTaskId: 'b1' }), now - 8000);
  assert.equal(rest(), false, '턴이 도는 중');
  applyHook(rt, stop([{ id: 'b1', type: 'shell', status: 'running', command: 'sleep 60' }]), now - 7000);
  assert.equal(deriveState(rt).state, 'working'); assert.equal(rest(), true);
  applyHook(rt, { hook_event_name: 'UserPromptSubmit', prompt: '<task-notification>\n<task-id>b1</task-id>' }, now - 5000); assert.equal(rest(), false, '스스로 새 턴을 열었다');
  applyHook(rt, stop([]), now - 3000); assert.equal(rest(), false, '보이는 뒤 일이 없는 working');
});

test('휴대폰 줄: 셸과 감시만 짧게, 다시 센 때는 싣지 않는다', () => {
  const s = { sessionId: 's', name: 'a', state: 'working', rest: true, background: { n: 3, kinds: ['shell', 'agent'], at: 5, via: 'both', items: [{ kind: 'shell', label: 'x'.repeat(90), id: 'b1', startedAt: 7 }, { kind: 'agent', label: 'g', id: 'a1' }, { kind: 'shell', label: null, old: true }] } };
  const r = rowOf(s); assert.equal(r.rest, true); assert.equal(r.background.n, 1);
  assert.equal(r.background.items[0].id, 'b1'); assert.equal(r.background.items[0].startedAt, 7); assert.ok(r.background.items[0].label.length <= 61);
  assert.equal(JSON.stringify(rowOf({ ...s, background: { ...s.background, at: 99 } })), JSON.stringify(r));
  const none = rowOf({ sessionId: 's', name: 'a', state: 'ready', background: null }); assert.ok(!('background' in none) && !('rest' in none));
});
