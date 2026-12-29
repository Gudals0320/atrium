// 스스로 이어 갈 세션인가. ★ 세션의 턴이 끝났어도 아래 가운데 하나면 "작업 완료"(session-done.mjs)가 아니다. 요약과 휴대폰 줄의 hold로 퍼지고, 화면은 이것만 읽는다(app lib/my-talks.js talkState).
//   work  작업 중: 그 세션에 갈 글이 대기열에 있거나 가는 중(하위의 보고·판 알림·붙잡아 둔 카드 답도), 제 뒤 하위 에이전트, 뒤 셸·감시. 셸과 감시는 턴이 끝난 뒤 SHELL_HOLD_MS까지만(켜 둔 개발 서버가 표시를 영영 가리지 않게)
//   crew  하위 작업 중: 자손 가운데 도는 중이거나 위 work인 세션이 있다. 맡긴 일이 열려 있어도 하위가 쉬기만 하면 아니다(잊힌 일이라 표시가 필요하다)
//   limit 한도 대기 중: 턴이 구독 한도로 끝났다. Claude Code(2.1.234부터)는 켜 둔 창에서 한도가 풀리면 스스로 이어 간다. 풀리는 때 뒤 LIMIT_LATE_MS가 지나도 그대로면 전처럼 오류(내 차례)다. 때를 모르거나 스스로 이어 가지 않으면(SDK, 기다리기를 끔) 처음부터 오류다
//   sched 예약 대기 중: 제 예약(ScheduleWakeup·cron)이나 판 예약(atrium schedule, --when)이 WAKE_HOLD_MS 안에 온다. 조건 예약(--when)은 언제 맞을지 몰라 턴이 끝난 뒤 WAKE_HOLD_MS까지만
// 뒤 일·예약·일 관계는 잠재우기가 읽는 것을 그대로 쓴다(sleep.mjs bgView·innerBusy·schedOn·workParentFn, cc-sched.mjs schedOf). 시각으로 끝나는 것은 backend의 10초 살피기가 알린다
import { deriveState } from './state.mjs';
import { schedOf } from './cc-sched.mjs';
import { isWatch, needsOk } from './schedules.mjs';
import { parseResetText } from './usage-probe.mjs';

export const SHELL_HOLD_MS = 30 * 60000, WAKE_HOLD_MS = 60 * 60000, LIMIT_LATE_MS = 3 * 60000;
const LONG = new Set(['shell', 'monitor']);
const endOf = (s) => (s.rt.turn && s.rt.turn.endedAt) || 0;

// 제 일이 남았는가 → 'waking' | 'queue' | 'agent' | 'shell' | null
export function ownWork(b, s, now = Date.now()) {
  if (!s || !s.rt || s.rt.exit) return null;
  const sid = s.sessionId, q = b.queue, z = b.sleeper, n = b.branch && b.branch.notices;
  if (s.waking || (z && z.wakes && z.wakes.has(sid))) return 'waking';
  if (q && q.pending(sid) > 0 && !(q.stuckOf && q.stuckOf(sid, now))) return 'queue'; // 터미널이 오래 받지 않는 글은 사람이 볼 일이다
  if (n && n.pending && n.pending.has(sid)) return 'queue';
  if (b.decisions && typeof b.decisions.canGo === 'function' && b.decisions.canGo(sid)) return 'queue';
  if (z && z.innerBusy && !s.rt.sleep && z.innerBusy(s)) return 'agent';
  const bg = b.bgViewOf ? b.bgViewOf(s) : null, kinds = (bg && bg.kinds) || [];
  if (kinds.some((k) => !LONG.has(k))) return 'agent';
  return kinds.length && now - endOf(s) < SHELL_HOLD_MS ? 'shell' : null;
}
export const busyNow = (b, s, now = Date.now()) => !!s && !!s.rt && (deriveState(s.rt).state === 'working' || !!ownWork(b, s, now));

const parentFn = (b) => (b.sleeper && b.sleeper.workParentFn ? b.sleeper.workParentFn() : (id) => (b.workParentOf ? b.workParentOf(id) : (b.sessions.get(id) || {}).parentSessionId || null));
// 일 부모를 따라 위로 → [세션 ID]
export function above(b, sid, wp = parentFn(b)) {
  const out = [], seen = new Set([sid]);
  for (let p = wp(sid); p && !seen.has(p); p = wp(p)) { seen.add(p); out.push(p); }
  return out;
}
function crewOf(b, s, now) {
  let n = 0; const wp = parentFn(b);
  for (const x of b.sessions.values()) if (x !== s && above(b, x.sessionId, wp).includes(s.sessionId) && busyNow(b, x, now)) n++;
  return n;
}

// 한도 글의 풀리는 때: "resets 6am (Asia/Seoul)", "resets Nov 26, 6am", "resets Mon 12:00am" → ms | null. at: 그 글이 온 때
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
export function limitResetOf(text, at = Date.now()) {
  const m = /\bresets?\s+(?:at\s+)?((?:(sun|mon|tue|wed|thu|fri|sat)[a-z]*,?\s+(?:at\s+)?)?((?:[a-z]{3,9}\.?\s+\d{1,2}(?:,|\s+at)?\s+)?\d{1,2}(?::\d{2})?\s*(?:am|pm)?(?:\s*\([^)\n]+\))?))/i.exec(String(text || ''));
  if (!m) return null;
  const t = parseResetText(m[3], at);
  if (t == null || !m[2]) return t;
  let timeZone = (/\(([^)]+)\)/.exec(m[3]) || [])[1];
  try { new Intl.DateTimeFormat('en-US', { timeZone }); } catch { timeZone = undefined; }
  const day = (x) => DAYS.indexOf(new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone }).format(x).toLowerCase());
  return t + ((DAYS.indexOf(m[2].toLowerCase()) - day(t) + 7) % 7) * 86400000;
}
// 구독 한도로 멈춘 세션이 스스로 이어 갈 때 | null. 글에 없으면 다 쓴 구독 창의 리셋(usage.mjs, 모델별 주간은 어느 모델인지 몰라 뺀다). 한 번 알면 오류에 적어 둔다(창 값은 리셋 뒤 바뀐다)
function limitUntil(b, s, now) {
  const e = s.rt.lastError;
  if (!e || e.type !== 'rate_limit' || e.autoOff || s.billing === 'sdk' || (s.kind || 'claude') !== 'claude' || s.rt.sleep) return null;
  if (!e.resetsAt) {
    const u = b.usage && b.usage.data && b.usage.data.claude, full = ((u && u.windows) || []).filter((w) => !/^week:/.test(w.id) && w.usedPct >= 100 && w.resetsAt > e.at);
    const at = limitResetOf(`${e.said || ''}\n${e.message || ''}`, e.at) || (full.length ? Math.max(...full.map((w) => w.resetsAt)) : null);
    if (!at) return null;
    e.resetsAt = at;
  }
  return now < e.resetsAt + LIMIT_LATE_MS ? e.resetsAt : null;
}

// WAKE_HOLD_MS 안에 오는 예약 → { until: 때 | null(모름) } | null
function wakeOf(b, s, now) {
  const at = [], z = b.sleeper, eng = b.features && b.features.schedules && b.features.schedules.engine, fresh = now - endOf(s) < WAKE_HOLD_MS; let some = false;
  const own = schedOf(s.rt, now); if (own != null) at.push(own);
  else if ((s.kind || 'claude') !== 'claude' && fresh && z && z.schedOn && z.schedOn(s, now)) some = true; // AGY 화면의 예약은 때를 모른다
  for (const r of eng && eng.activeFor ? eng.activeFor(s.sessionId) : []) {
    if (r.dueAt == null || r.ask || needsOk(r)) continue;
    if (!isWatch(r)) at.push(r.dueAt); else if (fresh) some = true;
  }
  const until = at.length ? Math.min(...at) : null;
  return until != null && until - now <= WAKE_HOLD_MS ? { until } : some ? { until: null } : null;
}

const REST = new Set(['ready', 'shell_idle', 'sleeping']);
export const atRest = (state) => REST.has(state);
// 쉬는 세션이 스스로 이어 갈 까닭 → { k: 'work', why } | { k: 'crew', n } | { k: 'limit' | 'sched', until } | null. 도는 중·묻는 중·끝난 세션과 다른 오류는 상태가 말한다
export function holdOf(b, s, now = Date.now()) {
  const state = deriveState(s.rt).state, limit = state === 'error' ? limitUntil(b, s, now) : null;
  if (!atRest(state) && limit == null) return null;
  const why = ownWork(b, s, now); if (why) return { k: 'work', why };
  const n = crewOf(b, s, now); if (n) return { k: 'crew', n };
  if (limit != null) return { k: 'limit', until: limit };
  const w = wakeOf(b, s, now); return w ? { k: 'sched', until: w.until } : null;
}
export const holdKey = (h) => (h ? `${h.k}|${h.why || h.n || ''}|${h.until || ''}` : '');

// 세션이 바빠지거나 쉬게 되면 위의 ★ 세션이 바로 다시 알린다(하위 작업 중 ↔ 작업 완료). 그 세션의 알림(broadcastSession)이 부른다
export function tellAbove(b, s) {
  const busy = busyNow(b, s);
  if (busy === !!s.holdBusy) return;
  s.holdBusy = busy;
  for (const id of above(b, s.sessionId)) { const p = b.sessions.get(id); if (p && p.channel) setImmediate(() => { try { b.broadcastSession(p, { onlyIfFlagsChanged: true }); } catch (e) { b.log('hold tell error', e && e.stack); } }); }
}
