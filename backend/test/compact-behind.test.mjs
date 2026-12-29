// 압축 중 표시(estimate compacting)는 세션이 정말 압축을 기다릴 때만: 사람의 /compact, 쉬는 동안의 압축, 도는 도구 없이 멈춰 선 턴. 턴이 도는 동안 뒤에서 도는 압축은 아니다(state.mjs trackTools)
// 재현(사람 보고 2026-12-30): 8분째 도는 명령 앞에서 읽기 화면이 "대화를 압축하는 중"이라고 했다
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyHook, applyTermStatus, compactOpen, deriveState, newRuntime, wentOn } from '../src/state.mjs';
import { bgOnlyOf, compactBlocks } from '../src/delivery.mjs';

function session() {
  const rt = newRuntime({ now: 1000 }); let t = 1000; rt.term.present = true; applyTermStatus(rt, 'idle', t);
  const h = (ev, x = {}) => applyHook(rt, { hook_event_name: ev, ...x }, (t += 100)), pre = (id, x = {}) => h('PreToolUse', { tool_name: 'Bash', tool_use_id: id, tool_input: { command: 'pytest' }, ...x }), post = (id, x = {}) => h('PostToolUse', { tool_name: 'Bash', tool_use_id: id, tool_input: {}, tool_response: {}, ...x });
  return { rt, h, pre, post, term: (s) => applyTermStatus(rt, s, (t += 100)), est: () => deriveState(rt).estimate || null, at: () => t, begin() { h('UserPromptSubmit', { prompt: '일' }); this.term('working'); } };
}

test('도구가 도는 중에 온 PreCompact는 뒤 압축이다. 도구가 끝나고 새 턴이 열릴 때까지 한 번도 압축 중이 아니다', () => {
  const s = session(); s.begin(); s.pre('a'); s.h('PreCompact', { trigger: 'auto' }); assert.equal(s.est(), null); assert.equal(deriveState(s.rt).state, 'working');
  s.post('a'); assert.equal(s.est(), null); s.pre('b'); s.post('b'); s.h('Stop', { last_assistant_message: '끝' }); assert.equal(s.est(), null);
  s.h('UserPromptSubmit', { prompt: '다음' }); assert.equal(s.est(), null); s.h('PostCompact', { trigger: 'auto' }); assert.equal(s.est(), null);
});

test('도는 도구 없이 턴이 멈춰 선 압축은 압축 중이고, 끝나거나 턴이 움직이면 아니다', () => {
  const wait = () => { const s = session(); s.begin(); s.pre('a'); s.post('a'); s.h('PreCompact', { trigger: 'auto' }); assert.equal(s.est(), 'compacting'); return s; };
  let s = wait(); s.h('PostCompact'); assert.equal(s.est(), null);
  s = wait(); s.pre('b'); assert.equal(s.est(), null, '새 도구'); s = wait(); s.h('Stop'); assert.equal(s.est(), null, '턴 끝');
  s = wait(); s.pre('g', { agent_id: 'x' }); s.post('g', { agent_id: 'x' }); assert.equal(s.est(), 'compacting', '하위 에이전트의 도구는 이 턴의 움직임이 아니다');
  assert.equal(wentOn(s.rt, s.rt.compact.at), false, '압축 전에 적힌 글'); assert.equal(s.est(), 'compacting'); assert.equal(wentOn(s.rt, s.at() + 1), true); assert.equal(s.est(), null, '그 뒤에 적힌 글'); assert.equal(wentOn(s.rt, s.at() + 2), false, '한 번만 알린다');
});

test('사람의 /compact와 쉬는 동안의 압축은 압축 중이다. 앞 턴에서 끝나지 않은 도구가 남아 있어도', () => {
  for (const trigger of ['manual', 'auto']) {
    const s = session(); s.begin(); s.h('Stop'); s.term('idle'); s.term('working'); s.h('PreCompact', { trigger }); assert.equal(s.est(), 'compacting', trigger); assert.equal(compactBlocks(s.rt), true); s.h('PostCompact', { trigger }); assert.equal(s.est(), null);
    const x = session(); x.begin(); x.pre('cut'); x.term('idle'); /* 사람이 끊은 턴: 끝 hook이 없다 */ x.term('working'); x.h('PreCompact', { trigger }); assert.equal(x.est(), 'compacting', trigger + ' 끊은 턴 뒤');
  }
});

test('전달의 판정은 그대로다: 턴 끝 뒤에 시작한 압축은 보이는 말과 상관없이 막고, 턴 안의 뒤 압축은 막지 않는다', () => {
  const s = session(); s.begin(); s.h('Stop'); s.h('PreCompact', { trigger: 'auto' }); s.rt.compact.behind = true;
  assert.equal(s.est(), null); assert.equal(compactOpen(s.rt), true); assert.equal(bgOnlyOf(s.rt, deriveState(s.rt), null), false);
  const b = session(); b.begin(); b.pre('a'); b.h('PreCompact', { trigger: 'auto' }); b.post('a'); b.h('Stop'); assert.equal(bgOnlyOf(b.rt, deriveState(b.rt), null), true);
});
