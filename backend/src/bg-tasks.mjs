// 지금 도는 뒤 일(뒤 셸·감시·뒤 하위 에이전트)의 목록 rt.bg = { tasks: [{ id, type, label, startedAt? }], at }를 hook으로 고친다. state.mjs applyHook이 부른다.
// - Stop·SubagentStop의 background_tasks가 목록 전체다(push-cycle.mjs bgTasksOf). 시작한 때는 거기 없어, 띄울 때 적어 둔 것을 id로 잇는다
// - 턴이 도는 동안에는 그 목록이 오지 않는다. 그래서 띄운 도구의 결과(PostToolUse의 backgroundTaskId·taskId)로 바로 더하고, 멈춘 도구(TaskStop·KillShell)로 뺀다
// - 턴이 도는 동안 스스로 끝난 것은 hook이 없다. 대화 기록의 알림(<task-notification>)으로 알고, 읽기 화면만 그것을 뺀다(endedIn, read-view.mjs)
// 하위 에이전트가 띄운 셸(agent_id)은 더하지 않는다: 그 하위 에이전트의 줄이 있다. Stop의 목록에는 하위 에이전트가 제 안에서 돌리는 명령도 주인 없이 섞여 온다(Claude Code 2.1.358).
//   그래서 하위 에이전트가 도는 동안 처음 나타난 셸은 그쪽 것으로 표시한다(sub. 이 세션이 띄운 것은 띄울 때 이미 목록에 들었다). 읽기 화면은 그것을 그리지 않는다
import { bgTasksOf, bgLabel } from './push-cycle.mjs';

const STARTS = { Bash: 'shell', PowerShell: 'shell', Monitor: 'monitor' }, ENDS = new Set(['TaskStop', 'KillShell', 'KillBash']);
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const idOf = (v) => (v == null || v === '' ? null : String(v).slice(0, 40)); // bgTasksOf와 같은 길이

export function applyBgHook(rt, body, now = Date.now()) {
  const ev = body.hook_event_name, had = (rt.bg && Array.isArray(rt.bg.tasks) && rt.bg.tasks) || [];
  if (ev === 'Stop' || ev === 'SubagentStop') {
    const tasks = bgTasksOf(body); if (!tasks) return; // 옛 Claude Code: 전 값을 둔다
    const sdk = rt.sdkBg, old = new Map([...((sdk && sdk.list) || []), ...Object.values((sdk && sdk.pending) || {}).map((p) => ({ id: p.id, startedAt: p.at })), ...had].filter((x) => x.id).map((x) => [x.id, x]));
    const sub = !sdk && tasks.some((x) => x.type === 'subagent'); // SDK 세션은 띄우는 것을 여기서 보지 않는다
    rt.bg = { tasks: tasks.map((x) => { const o = old.get(x.id); return { ...x, ...(o && o.startedAt ? { startedAt: o.startedAt } : {}), ...(sub && x.type === 'shell' && (!o || o.sub) ? { sub: true } : {}) }; }), at: now };
    return;
  }
  if (ev !== 'PostToolUse' || body.agent_id || rt.sdkBg) return; // SDK 세션은 stream이 목록을 바로 준다(sdk-face.mjs)
  const i = isObj(body.tool_input) ? body.tool_input : {}, r = isObj(body.tool_response) ? body.tool_response : {};
  if (ENDS.has(body.tool_name)) {
    const id = idOf(i.task_id ?? i.shell_id ?? r.task_id);
    if (id && had.some((x) => x.id === id)) rt.bg = { tasks: had.filter((x) => x.id !== id), at: now };
    return;
  }
  const type = STARTS[body.tool_name], id = type && idOf(r.backgroundTaskId ?? (type === 'monitor' ? r.taskId : null));
  if (id && !had.some((x) => x.id === id)) rt.bg = { tasks: [...had, { id, type, label: bgLabel(i.description || i.command), startedAt: now }], at: now };
}

// 대화 기록에 끝났다고 적힌 뒤 일의 id들. 감시(Monitor)의 중간 알림에는 status가 없다
export function endedIn(msgs, tasks) {
  const ids = new Set((tasks || []).map((x) => x.id).filter(Boolean)), out = [];
  if (!ids.size) return out;
  for (let i = msgs.length - 1; i >= 0 && ids.size; i--) {
    const m = msgs[i]; if (m.role !== 'user' || !/^\s*<task-notification>/.test(m.text || '')) continue;
    for (const part of m.text.split('<task-notification>')) {
      const id = (/<task-id>([^<]+)<\/task-id>/.exec(part) || [])[1];
      if (id && ids.has(id) && /<status>[^<]+<\/status>/.test(part)) { out.push(id); ids.delete(id); }
    }
  }
  return out;
}
