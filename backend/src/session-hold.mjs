// 스스로 이어 갈 세션인가. ★ 세션의 턴이 끝났어도 아래 가운데 하나면 "작업 완료"(session-done.mjs)가 아니다. 요약과 휴대폰 줄의 hold로 퍼지고, 화면은 이것만 읽는다(app lib/my-talks.js talkState).
//   work  작업 중: 그 세션에 갈 글이 대기열에 있거나 가는 중(하위의 보고·판 알림·붙잡아 둔 카드 답도), 제 뒤 하위 에이전트
//   crew  하위 작업 중: 자손 가운데 도는 중이거나 위 work인 세션이 있다. 맡긴 일이 열려 있어도 하위가 쉬기만 하면 아니다(잊힌 일이라 표시가 필요하다)
//   limit 한도 대기 중: 턴이 구독 한도로 끝났다. Claude Code(2.1.234부터)는 켜 둔 창에서 한도가 풀리면 스스로 이어 간다. 풀리는 때 뒤 LIMIT_LATE_MS가 지나도 그대로면 전처럼 오류(내 차례)다. 때를 모르거나 스스로 이어 가지 않으면(SDK·API 키, 기다리기를 끔) 처음부터 오류다. 기다리다 잠든 세션(6시간보다 먼 한도, 손으로 잠재움)은 스스로 이어 가지 못하지만 풀리기 전에는 사람이 할 일도 없어, 풀릴 때까지 한도 대기 중이고 그 뒤 내 차례다(session-done.mjs failedAt)
//   sched 예약 대기 중: 제 예약(ScheduleWakeup·cron)이나 판 예약(atrium schedule, --when)이 WAKE_HOLD_MS 안에 온다. 조건 예약(--when)은 언제 맞을지 몰라 턴이 끝난 뒤 WAKE_HOLD_MS까지만
//   bg    백그라운드 작업 중: 위 어느 것도 아니고 뒤 셸이나 감시만 돈다(제 것이나 하위의 것). 맨 끝이다. 그 셸의 주인이 턴을 끝낸 지 SHELL_HOLD_MS가 지나면 작업 완료가 먼저고(켜 둔 개발 서버가 표시를 영영 가리지 않게),
//         사람이 처리한 뒤에는 도는 동안 계속 bg다. 내 차례(오류로 끝난 턴)는 가리지 않는다. 그래서 holdOf가 아니라 bgHold가 셈하고 session-done.mjs endFace가 견준다
// 뒤 일·예약·일 관계는 잠재우기가 읽는 것을 그대로 쓴다(sleep.mjs bgView·innerBusy·schedOn·workParentFn, cc-sched.mjs schedOf). 시각으로 끝나는 것은 backend의 10초 살피기가 알린다
import { deriveState } from './state.mjs';
import { bgOnlyOf } from './delivery.mjs';
import { backgroundList } from './sleep.mjs';
import { agyResting, turnEndOf } from './agy-tasks.mjs';
import { isSdk } from './sdk-session.mjs';
import { bgView as sdkBgView } from './sdk-face.mjs';
import { schedOf } from './cc-sched.mjs';
import { isWatch, needsOk } from './schedules.mjs';
import { parseResetText } from './usage-probe.mjs';

export const SHELL_HOLD_MS = 30 * 60000, WAKE_HOLD_MS = 60 * 60000, LIMIT_LATE_MS = 3 * 60000, LIMIT_FRESH_MS = 15 * 60000, LIMIT_AWAKE_MS = 6 * 3600000;
const LONG = new Set(['shell', 'monitor']), TIMED = new Set(['timer', 'cron']); // TIMED: AGY의 예약. 도는 일이 아니라 때를 기다린다
const endOf = (s) => turnEndOf(s.rt);

// 지금 도는 뒤 일 { n, kinds, … } | null. 전달(deliveryView)과 요약도 이것을 쓴다. P367: 패널 없는 SDK 세션은 stream·hook으로 안다
export const bgOf = (b, s) => (isSdk(s) ? sdkBgView(s.rt) : b.sleeper ? b.sleeper.bgView(s) : (s.kind || 'claude') === 'claude' && s.paneId && !s.rt.sleep ? backgroundList(s.rt.bg, null) : null);

// 제 일이 남았는가 → 'waking' | 'queue' | 'agent' | null
export function ownWork(b, s, now = Date.now()) {
  if (!s || !s.rt || s.rt.exit) return null;
  const sid = s.sessionId, q = b.queue, z = b.sleeper, n = b.branch && b.branch.notices;
  if (s.waking || (z && z.wakes && z.wakes.has(sid))) return 'waking';
  if (q && q.pending(sid) > 0 && !(q.stuckOf && q.stuckOf(sid, now))) return 'queue'; // 터미널이 오래 받지 않는 글은 사람이 볼 일이다
  if (n && n.pending && n.pending.has(sid)) return 'queue';
  if (b.decisions && ((b.decisions.soon && b.decisions.soon.has(sid)) || (!s.rt.sleep && typeof b.decisions.canGo === 'function' && b.decisions.canGo(sid)))) return 'queue'; // 잠든 세션의 오래 묵은 답은 보낼 때가 걸려 있을 때만
  if (z && z.innerBusy && !s.rt.sleep && z.innerBusy(s)) return 'agent';
  const bg = bgOf(b, s), kinds = (bg && bg.kinds) || [];
  return kinds.some((k) => !LONG.has(k) && !TIMED.has(k)) ? 'agent' : null;
}
// 도는 뒤 셸·감시 [종류]
function longOf(b, s) {
  if (!s || !s.rt || s.rt.exit) return [];
  const bg = bgOf(b, s);
  return bg ? (bg.items || bg.kinds.map((kind) => ({ kind }))).map((x) => x.kind).filter((k) => LONG.has(k)) : [];
}
const REST = new Set(['ready', 'shell_idle', 'sleeping']);
// 턴이 끝나 쉬는가. 뒤 일이 도는 동안 터미널이 working이어도 턴이 끝났으면 쉬는 것이다(전달의 bgOnlyOf와 같은 판정). 뒤 일이 보이지 않는 working은 Claude Code가 스스로 연 턴일 수 있어 도는 중으로 본다. AGY는 대화 기록이 턴 끝을 말한다(agy-tasks.mjs)
export function atRest(b, s, ds = deriveState(s.rt)) {
  return REST.has(ds.state) || (ds.state === 'working' && s.kind === 'agy' && agyResting(s) && !!bgOf(b, s)) || (ds.state === 'working' && bgOnlyOf(s.rt, ds, bgOf(b, s), { kind: s.kind || 'claude', hooked: b.hooked ? b.hooked(s) : true, needBg: true }));
}
export const busyNow = (b, s, now = Date.now()) => { if (!s || !s.rt) return false; const ds = deriveState(s.rt); return (ds.state === 'working' && !atRest(b, s, ds)) || !!ownWork(b, s, now); };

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
  const hour = (x) => Number(new Intl.DateTimeFormat('en-US', { hour: 'numeric', hourCycle: 'h23', timeZone }).format(x)), out = t + ((DAYS.indexOf(m[2].toLowerCase()) - day(t) + 7) % 7) * 86400000;
  return out + ((hour(t) - hour(out) + 36) % 24 - 12) * 3600000; // 사이에 서머타임이 바뀌면 벽시계의 때를 지킨다
}
// 구독 한도로 멈춘 세션이 스스로 이어 갈 때 | null. 글에 없으면 그 무렵(LIMIT_FRESH_MS) 다 쓴 구독 창의 리셋(usage.mjs, 모델별 주간은 어느 모델인지 몰라 뺀다). 한 번 알면 오류에 적어 둔다(창 값은 리셋 뒤 바뀐다)
function limitUntil(b, s, now) {
  const e = s.rt.lastError;
  if (!e || e.type !== 'rate_limit' || e.autoOff || s.billing === 'sdk' || s.billing === 'api' || (s.kind || 'claude') !== 'claude') return null;
  if (!e.resetsAt) {
    const u = b.usage && b.usage.data && b.usage.data.claude, full = (now - e.at < LIMIT_FRESH_MS && u && u.windows || []).filter((w) => !/^week:/.test(w.id) && w.usedPct >= 100 && w.resetsAt > e.at);
    const at = limitResetOf(`${e.said || ''}\n${e.message || ''}`, e.at) || (full.length ? Math.max(...full.map((w) => w.resetsAt)) : null);
    if (!at) return null;
    e.resetsAt = at;
  }
  return now < e.resetsAt + LIMIT_LATE_MS ? e.resetsAt : null;
}

// 한도가 풀리면 Claude Code가 스스로 이어 가도록 저절로 끝내지 않을 ★ 세션인가(sleep.mjs의 저절로 잠재우기, done-close.mjs). 풀리는 때가 LIMIT_AWAKE_MS 안일 때만(주간 한도로 며칠을 메모리에 두지 않는다), 풀린 뒤 LIMIT_LATE_MS까지
export function limitStay(b, s, now = Date.now()) {
  if (!s || !s.channel || !s.rt.lastError || deriveState(s.rt).state !== 'error') return false;
  const at = limitUntil(b, s, now);
  return at != null && at - now <= LIMIT_AWAKE_MS;
}

// WAKE_HOLD_MS 안에 오는 예약 → { until: 때 | null(모름) } | null
function wakeOf(b, s, now) {
  const at = [], z = b.sleeper, eng = b.features && b.features.schedules && b.features.schedules.engine, fresh = now - endOf(s) < WAKE_HOLD_MS; let some = false;
  const own = schedOf(s.rt, now), timed = ((bgOf(b, s) || {}).items || []).filter((x) => TIMED.has(x.kind)); if (own != null) at.push(own);
  if (timed.length) { for (const x of timed) if (x.until) at.push(x.until); else if (fresh) some = true; }
  else if (own == null && (s.kind || 'claude') !== 'claude' && fresh && z && z.schedOn && z.schedOn(s, now)) some = true; // AGY 화면의 예약은 때를 모른다
  for (const r of eng && eng.activeFor ? eng.activeFor(s.sessionId) : []) {
    if (r.dueAt == null || r.ask || needsOk(r)) continue;
    if (!isWatch(r)) at.push(r.dueAt); else if (fresh) some = true;
  }
  const until = at.length ? Math.min(...at) : null;
  return until != null && until - now <= WAKE_HOLD_MS ? { until } : some ? { until: null } : null;
}

// 쉬는 세션이 스스로 이어 갈 까닭 → { k: 'work', why } | { k: 'crew', n } | { k: 'limit' | 'sched', until } | null. 도는 중·묻는 중·끝난 세션과 다른 오류는 상태가 말한다
export function holdOf(b, s, now = Date.now()) {
  const ds = deriveState(s.rt), limit = ds.state === 'error' || ds.state === 'sleeping' ? limitUntil(b, s, now) : null;
  if (!atRest(b, s, ds) && limit == null) return null;
  const why = ownWork(b, s, now); if (why) return { k: 'work', why };
  const n = crewOf(b, s, now); if (n) return { k: 'crew', n };
  if (limit != null) return { k: 'limit', until: limit };
  const w = wakeOf(b, s, now); return w ? { k: 'sched', until: w.until } : null;
}
// 뒤 셸·감시만 도는가 → { hold: { k: 'bg', n, kinds: { shell?, monitor? }(수), own(제 것의 수), who: [하위 이름] }, fresh: 주인이 턴을 끝낸 지 얼마 안 됐다 } | null. 쉬고 다른 까닭이 없는 세션만 묻는다
export function bgHold(b, s, now = Date.now()) {
  const own = longOf(b, s), kinds = {}, who = [], wp = parentFn(b); let n = 0, fresh = false;
  const add = (x, list) => { for (const k of list) { kinds[k] = (kinds[k] || 0) + 1; n++; } if (list.length && now - endOf(x) < SHELL_HOLD_MS) fresh = true; };
  add(s, own);
  for (const x of b.sessions.values()) {
    if (x === s) continue;
    const list = longOf(b, x); if (!list.length || !above(b, x.sessionId, wp).includes(s.sessionId)) continue;
    add(x, list); who.push(x.name);
  }
  return n ? { hold: { k: 'bg', n, kinds, own: own.length, who: who.slice(0, 5) }, fresh } : null;
}
export const holdKey = (h) => (h ? `${h.k}|${h.why || h.n || ''}|${h.until || ''}${h.k === 'bg' ? `|${JSON.stringify([h.kinds, h.own, h.who])}` : ''}` : '');

// 세션이 바빠지거나 쉬게 되거나 뒤 셸이 생기고 끝나면 위의 ★ 세션이 바로 다시 알린다(하위 작업 중 ↔ 백그라운드 작업 중 ↔ 작업 완료). 그 세션의 알림(broadcastSession)이 부른다
export function tellAbove(b, s) {
  const busy = `${busyNow(b, s) ? 1 : ''}${longOf(b, s).join()}`;
  if (busy === (s.holdBusy || '')) return;
  s.holdBusy = busy;
  for (const id of above(b, s.sessionId)) { const p = b.sessions.get(id); if (p && p.channel) setImmediate(() => { try { b.broadcastSession(p, { onlyIfFlagsChanged: true }); } catch (e) { b.log('hold tell error', e && e.stack); } }); }
}
