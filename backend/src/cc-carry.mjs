// P398(p389 설계 U3·U4): Claude Code 자체 예약(rt.sched, cc-sched.mjs)을 판 예약(I8, schedules.mjs)으로 옮겨 싣고 다시 건다. 판 쪽 연결만 둔다(판정은 cc-sched.mjs 순수 함수).
// - 옮겨 싣기(sleep.mjs가 부른다): 잠재우기 /exit 앞에 살아 있는 예약을 판 예약(source carried, dedupeKey)으로 먼저 만들고, 확인 창의 줄과 맞춘 것만 남긴다.
//   창이 맞지 않으면(다른 줄, 모르는 줄) 만든 것을 지우고 막는다. 창 없이 claude가 끝나면 만든 것을 그대로 둔다(예약을 잃지 않는다).
// - 다시 걸기: 판이 끄라고 하지 않았는데 끝난 claude가 다시 뜨면(터미널 에이전트 알아봄) rt.schedLast의 ScheduleWakeup을 다시 건다.
//   CronCreate는 Claude Code가 되살리므로 걸지 않고 다음 Stop 목록으로 맞춘다(되살아난 깨우기는 판 예약을 지우고, 빠진 cron은 싣는다).
import { carrySpec, rearmPlan, rearmCheck } from './cc-sched.mjs';
import { shownName } from './session-label.mjs';

const engineOf = (b) => (b.features && b.features.schedules && b.features.schedules.engine) || null;
const err = (code, message) => Object.assign(new Error(message), { code });

// 예약들(schedList 값) → 판 예약. → [{ id, key, existing, item }]
export function carryCreate(b, s, items, { why = 'sleep', now = Date.now() } = {}) {
  const E = engineOf(b);
  if (!E) throw err('no_schedules', 'board schedules are not attached');
  const target = { sessionId: s.sessionId, name: shownName(s) || s.name, workspaceKey: s.workspaceKey || null };
  const made = [];
  try {
    for (const x of items) {
      const sp = carrySpec(s.sessionId, x, now);
      const v = E.create({ target, text: sp.text, raw: !!sp.raw, dueAt: sp.dueAt, cron: sp.cron, recurring: sp.recurring, maxAgeMs: sp.maxAgeMs, missed: sp.missed,
        by: { kind: 'board', reason: why }, source: 'carried', origin: sp.origin, dedupeKey: sp.dedupeKey });
      made.push({ id: v.id, key: sp.dedupeKey, existing: !!v.existing, item: x });
    }
  } catch (e) { carryDrop(b, made); throw e; }
  return made;
}
// 이번에 만든 판 예약을 지운다(keep: 남길 열쇠). 앞서 실어 둔 것(existing)은 그대로
export function carryDrop(b, made, keep = new Set(), reason = 'carry_aborted') {
  const E = engineOf(b);
  let n = 0;
  for (const m of made || []) {
    if (m.existing || keep.has(m.key)) continue;
    try { E.cancel(m.id, { kind: 'board', reason }); n++; } catch {}
  }
  return n;
}

// 다시 뜬 claude(터미널이 에이전트를 알아봄, backend agent_detected). → 건 수 | null
export function rearmAfterLaunch(b, s, now = Date.now()) {
  if ((s.kind || 'claude') !== 'claude' || !b.hooked(s) || !engineOf(b)) return null;
  const p = rearmPlan(s.rt, now);
  if (!p) return null;
  s.rt.schedLast = { ...s.rt.schedLast, rearmedAt: now };
  let made = [];
  try { made = p.wakeups.length ? carryCreate(b, s, p.wakeups, { why: 'rearm', now }) : []; }
  catch (e) { b.store.addEvent(s.sessionId, 'sched_rearm_failed', { error: e.code || e.message }); }
  if (made.length || p.crons.length) s.rt.schedRearm = { at: now, wakeups: made.map((m) => ({ id: m.id, key: m.key, prompt: m.item.prompt, at: m.item.at })), crons: p.crons };
  b.store.addEvent(s.sessionId, 'sched_rearmed', { why: s.rt.schedLast.why, wakeups: made.map((m) => ({ id: m.id, at: m.item.at, existing: m.existing })), crons: p.crons.length });
  b.log(`schedule rearm ${s.name}: wakeups=${made.length} crons=${p.crons.length} (${s.rt.schedLast.why})`);
  b.store.saveRuntime(s.sessionId, s.rt);
  return made.length;
}
// 다시 건 뒤 첫 Stop(목록 session_crons가 있는 것). backend가 hook을 받은 뒤 부른다
export function rearmOnStop(b, s, body, now = Date.now()) {
  const pend = s.rt && s.rt.schedRearm;
  if (!pend || !body || (body.hook_event_name !== 'Stop' && body.hook_event_name !== 'SubagentStop')) return null;
  const r = rearmCheck(pend, body.session_crons);
  if (!r) return null;
  const E = engineOf(b);
  for (const w of r.revived) try { E.cancel(w.id, { kind: 'board', reason: 'revived' }); } catch {}
  let lost = [];
  if (r.lost.length) try { lost = carryCreate(b, s, r.lost.map((x) => ({ ...x, nextAt: x.recurring ? null : x.at })), { why: 'rearm', now }); } catch (e) { b.store.addEvent(s.sessionId, 'sched_rearm_failed', { error: e.code || e.message }); }
  delete s.rt.schedRearm;
  b.store.addEvent(s.sessionId, 'sched_rearm_check', { revived: r.revived.map((w) => w.id), lost: lost.map((m) => m.id) });
  return r;
}
