// P396(p390 설계 U1·U2, ARCH 4절 I8): 판 예약. 정한 벽시계 시각(--in·--at, 되풀이 --every)에 대상 세션에 글을 전달 대기열로 넣는다.
// - 시간은 늘 벽시계 epoch(due_at)다. 백엔드·PC가 꺼져 있던 동안 밀리지 않는다(루프 I5는 꺼진 시간만큼 미룬다. p390 실측 1과 반대).
// - 꺼진 동안 지난 차례(늦음 = 지금 − due_at)는 graceMs(10분) 안이면 그냥 보내고, 넘으면 예약의 missed대로: send(글 머리에 "원래 14:30, 16:05에 늦게 보냄"을 붙여 한 번),
//   skip(보내지 않고 건 쪽에 알림), ask(사람에게 결정 카드 "지금 보낼까요?"). 되풀이는 놓친 차례를 하나로 묶어 한 번만 처리하고 다음 때를 지금 뒤 첫 차례로 옮긴다.
// - tick 사이 틈이 gapMs(30초)를 넘으면 OS 절전·멈춤에서 깨어난 것으로 보고 사건 schedule_resume을 남긴다(틈 뒤 때가 된 예약은 버리지 않고 위 규칙으로 보낸다. p390 실측 2).
// - 시계가 뒤로 가면 다음 때까지 기다린다(보낸 차례는 due_at을 옮겨 두었으므로 다시 보내지 않는다).
// - 보내기는 전달 대기열(B1)에 맡긴다: 잠든 대상은 대기열이 깨운 뒤 넣고(먼저 wake도 부른다), 일하는 중·사람 답 대기면 끝난 뒤 넣는다(루프처럼 건너뛰지 않는다).
//   닫힘·사람이 끝냄은 failed(target_closed), 셸은 failed(not_agent)로 건 쪽에 알린다. 대기열이 실패로 끝내면 그 까닭을 예약에 붙이고 한 번 알린다(엔진은 다시 보내지 않는다).
// - 예약 글은 일을 만들지 않는다(판 알림 머리 한 줄 + 글). 예약은 잠재우기를 막지 않는다(sleep.mjs sessionActivity에 넣지 않는다: 그때 깨우는 것이 요점).
// - 옮겨 실은 Claude Code 자체 예약(source carried, p389 설계 5절): 한 번(at)이나 5칸 cron(지역 시각) 되풀이, maxAgeMs(되풀이 30일 끝), dedupeKey로 겹치지 않게, cancelByKey.
// 순수 함수(parseWhen·nextDue·missedPlan·decideFire·nextCron, 글 머리)와 시계를 받는 ScheduleEngine이 있다. 시험은 시계를 흉내 낸다(backend/test/p396.test.mjs).
// - P407(사람 API만): get(전체 글), fireNow(지금 보내기: 한 번은 끝, 되풀이는 다음 때를 두고 횟수에 세지 않는 덤 한 번), pause·resume(되풀이만, status paused,
//   이어 가면 놓친 차례는 보내지 않고 지금 뒤 첫 차례로), restore(지운 예약을 새 번호로 다시 만듦, 되돌리기), dismiss(끝난 문제 줄을 패널에서 치움),
//   list({ panel }): 열린 것·멈춘 것 + 끝난 문제 줄(실패, 늦게 보냄)을 끝난 뒤 24시간(PANEL_KEEP_MS) 또는 치울 때까지. 창 lib/schedules.js panelKeep과 같은 기준
import { parseDuration } from './loops.mjs';
import { parseLater } from './decisions.mjs';

export const SCHED = {
  minInMs: 60_000, maxAheadMs: 30 * 86400_000, minEveryMs: 10 * 60_000, maxEveryMs: 7 * 86400_000, maxTimes: 1000,
  openMax: 20, graceMs: 10 * 60_000, gapMs: 30_000, tickMs: 1000, saveMs: 5000, historyKeep: 20, listChars: 120, textMax: 100000,
  keepEndedMs: 30 * 86400_000, carriedMaxAgeMs: 30 * 86400_000, askCheckMs: 5000, panelKeepMs: 86400_000, restoreSoonMs: 60_000,
};
const OPEN = (r) => r.status === 'active' || r.status === 'paused';
// 가장 최근에 늦게(graceMs 넘게) 보낸 때(history fired). 없으면 null
export const lateFiredAt = (r, graceMs = SCHED.graceMs) => { const h = [...(r.history || [])].reverse().find((x) => x.kind === 'fired' && (x.lateMs || 0) > graceMs); return h ? h.t : null; };
// 패널에 남길 줄인가(P407): 열린·멈춘 것, 끝난 것은 실패나 늦게 보낸 것만 끝난 뒤 24시간·치우기 전까지
export function panelKeep(r, now, graceMs = SCHED.graceMs) {
  if (OPEN(r)) return true;
  if (r.dismissed || r.status === 'cancelled') return false;
  const ended = r.endedAt || r.updatedAt || 0;
  if (now - ended > SCHED.panelKeepMs) return false;
  if (r.status === 'failed') return true;
  const late = lateFiredAt(r, graceMs);
  return late != null && now - late <= SCHED.panelKeepMs;
}
export const MISSED = ['send', 'skip', 'ask'];
const DAY = 86400_000;
const bad = (message, extra = {}) => Object.assign(new Error(message), { code: 'bad_request' }, extra);
const pad = (n) => String(n).padStart(2, '0');
const clip = (s, n) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };

// ---------- 시각 글 ----------
export const fmtFull = (t) => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
// 오늘이면 HH:MM, 아니면 MM-DD HH:MM
export function fmtShort(t, now = Date.now()) {
  const d = new Date(t); const n = new Date(now);
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate() ? hm : `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${hm}`;
}
export function durText(ms) {
  if (ms % DAY === 0) return ms / DAY + '일';
  if (ms % 3600_000 === 0) return ms / 3600_000 + '시간';
  if (ms >= 3600_000) return Math.floor(ms / 3600_000) + '시간 ' + Math.round((ms % 3600_000) / 60_000) + '분';
  return Math.max(1, Math.round(ms / 60_000)) + '분';
}
export function relText(ms) {
  if (ms <= 30_000) return '곧';
  if (ms < 2 * DAY) return durText(Math.round(ms / 60_000) * 60_000) + ' 뒤';
  return Math.round(ms / DAY) + '일 뒤';
}

// ---------- 풀기 ----------
// --at 글 → { dueAt, clock: 'HH:MM' | null }. "YYYY-MM-DD HH:MM"(또는 T), "YYYY-MM-DD"(그날 9시, parseLater와 같은 뜻), "HH:MM"(오늘, 지났으면 내일). 이 PC 시간대
export function parseAt(text, now = Date.now()) {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!s) throw bad('--at에 시각을 준다: "YYYY-MM-DD HH:MM", "HH:MM"(오늘, 지났으면 내일) 또는 "YYYY-MM-DD"(그날 9시)');
  const hm = s.match(/^(\d{1,2}):(\d{2})$/);
  if (hm) {
    const h = Number(hm[1]), mi = Number(hm[2]);
    if (h > 23 || mi > 59) throw bad(`시각이 틀렸다: ${s}`);
    const d = new Date(now); d.setHours(h, mi, 0, 0);
    if (d.getTime() <= now) d.setDate(d.getDate() + 1);
    return { dueAt: d.getTime(), clock: `${pad(h)}:${pad(mi)}` };
  }
  const r = /^\d{4}-\d{1,2}-\d{1,2}(?:[ T]\d{1,2}:\d{2})?$/.test(s) ? parseLater(s.replace('T', ' '), now) : null;
  if (!r || r.cond) throw bad(`시각을 읽지 못했다: ${s}. "YYYY-MM-DD HH:MM", "HH:MM" 또는 "YYYY-MM-DD"로 준다`);
  if (r.bad) throw bad(`없는 날짜·시각이다: ${s}`);
  if (r.far) throw bad(`${s}는 너무 멀다(30일 앞까지)`);
  const d = new Date(r.wakeAt);
  return { dueAt: r.wakeAt, clock: `${pad(d.getHours())}:${pad(d.getMinutes())}` };
}
// 언제(spec) → { dueAt, spec }. w: { in, at, every, times, until }
export function parseWhen(w = {}, now = Date.now()) {
  const has = (v) => v != null && v !== '' && v !== false;
  if (has(w.in) && has(w.at)) throw bad('--in과 --at은 함께 쓰지 않는다(하나만 준다)');
  const spec = {};
  let dueAt = null;
  if (has(w.in)) {
    const ms = parseDuration(w.in);
    if (!ms || ms < SCHED.minInMs || ms > SCHED.maxAheadMs) throw bad(`--in은 1분~30일이다(예: 10m, 2h, 1.5h, 1d): ${w.in}`);
    spec.in = String(w.in); dueAt = now + ms;
  } else if (has(w.at)) {
    const a = parseAt(w.at, now);
    if (a.dueAt <= now) throw bad(`이미 지난 시각이다: ${w.at}`);
    spec.at = String(w.at); dueAt = a.dueAt; if (/:/.test(String(w.at))) spec.clock = a.clock;
  }
  if (has(w.every)) {
    const ms = parseDuration(w.every);
    if (!ms || ms < SCHED.minEveryMs || ms > SCHED.maxEveryMs) throw bad(`--every는 10분~7일이다(예: 30m, 6h, 1d): ${w.every}`);
    spec.every = String(w.every); spec.everyMs = ms;
    if (dueAt == null) dueAt = now + ms;
  } else if (has(w.times) || has(w.until)) throw bad('--times와 --until은 --every와 함께 쓴다');
  if (dueAt == null) throw bad('언제 보낼지 준다: --in 2h 또는 --at "YYYY-MM-DD HH:MM"(되풀이는 --every 1d)');
  if (dueAt - now > SCHED.maxAheadMs) throw bad('첫 때는 30일 앞까지다');
  if (has(w.times)) {
    const n = Math.trunc(Number(w.times));
    if (!(n >= 1 && n <= SCHED.maxTimes) || String(n) !== String(w.times).trim()) throw bad(`--times는 1~${SCHED.maxTimes}이다: ${w.times}`);
    spec.times = n;
  }
  if (has(w.until)) {
    const u = parseAt(w.until, now);
    if (u.dueAt <= dueAt) throw bad(`--until(${w.until})은 첫 때(${fmtFull(dueAt)}) 뒤여야 한다`);
    spec.until = String(w.until); spec.untilAt = u.dueAt;
  }
  return { dueAt, spec };
}
export function normalizeMissed(v) {
  if (v == null || v === '') return 'send';
  const s = String(v).trim();
  if (!MISSED.includes(s)) throw bad(`--missed는 send(늦게라도 한 번 보냄), skip(건너뛰고 알림), ask(사람에게 묻기) 가운데 하나다: ${s}`);
  return s;
}

// ---------- 5칸 cron(옮겨 실은 Claude Code 되풀이 예약만, 지역 시각) ----------
function cronField(src, lo, hi, name) {
  const out = new Set();
  for (const part of String(src).split(',')) {
    const [range, stepS] = part.split('/');
    const step = stepS == null ? 1 : Number(stepS);
    let a, b;
    if (range === '*') { a = lo; b = hi; }
    else if (range.includes('-')) [a, b] = range.split('-').map(Number);
    else { a = Number(range); b = stepS != null ? hi : a; }
    if (!Number.isInteger(a) || !Number.isInteger(b) || !Number.isInteger(step) || step < 1 || a < lo || b > hi || a > b) throw bad(`cron의 ${name} 칸을 읽지 못했다: ${src}`);
    for (let v = a; v <= b; v += step) out.add(v);
  }
  return out;
}
export function parseCron(expr) {
  const f = String(expr ?? '').trim().split(/\s+/);
  if (f.length !== 5) throw bad(`cron은 5칸이다(분 시 일 월 요일): ${expr}`);
  const dow = cronField(f[4], 0, 7, '요일'); if (dow.has(7)) { dow.delete(7); dow.add(0); }
  return { min: cronField(f[0], 0, 59, '분'), hour: cronField(f[1], 0, 23, '시'), dom: cronField(f[2], 1, 31, '일'), mon: cronField(f[3], 1, 12, '월'), dow, domStar: f[2] === '*', dowStar: f[4] === '*' };
}
// after보다 뒤의 첫 때(분 단위, 지역 시각). 1년 안에 없으면 null
export function nextCron(expr, after) {
  const c = typeof expr === 'string' ? parseCron(expr) : expr;
  const d = new Date(after); d.setSeconds(0, 0); d.setMinutes(d.getMinutes() + 1);
  const end = after + 366 * DAY;
  const dayOk = () => (c.domStar && c.dowStar) || (c.domStar ? c.dow.has(d.getDay()) : c.dowStar ? c.dom.has(d.getDate()) : c.dom.has(d.getDate()) || c.dow.has(d.getDay()));
  while (d.getTime() <= end) {
    if (!c.mon.has(d.getMonth() + 1)) { d.setMonth(d.getMonth() + 1, 1); d.setHours(0, 0, 0, 0); continue; }
    if (!dayOk()) { d.setDate(d.getDate() + 1); d.setHours(0, 0, 0, 0); continue; }
    if (!c.hour.has(d.getHours())) { d.setHours(d.getHours() + 1, 0, 0, 0); continue; }
    if (!c.min.has(d.getMinutes())) { d.setMinutes(d.getMinutes() + 1, 0, 0); continue; }
    return d.getTime();
  }
  return null;
}

// ---------- 다음 때 ----------
// 앞 때(prev) 다음의 한 차례. every는 벽시계(앞 때 + every). --at HH:MM과 하루 단위 every는 지역 시각을 지킨다(일광 절약 시간에도 9시는 9시). cron은 nextCron
export function nextDue(spec, prev) {
  if (spec.cron) return nextCron(spec.cron, prev);
  if (!spec.everyMs) return null;
  if (spec.clock && spec.everyMs % DAY === 0) {
    const d = new Date(prev); const [h, mi] = spec.clock.split(':').map(Number);
    d.setDate(d.getDate() + spec.everyMs / DAY); d.setHours(h, mi, 0, 0);
    return d.getTime();
  }
  return prev + spec.everyMs;
}
export const repeats = (spec) => !!(spec && (spec.everyMs || spec.cron));
// 지금 처리할 차례(r.dueAt ≤ now)를 넘어 now까지 더 지난 차례 수(merged − 1)와 그 뒤 첫 때. 끝(times·until·expiresAt)에 닿으면 next null
export function advance(r, now) {
  if (!repeats(r.spec)) return { next: null, extra: 0, end: 'once' };
  let next = nextDue(r.spec, r.dueAt), extra = 0;
  while (next != null && next <= now && extra < 100000) { extra++; next = nextDue(r.spec, next); }
  const turns = (r.turns || 0) + 1 + extra;
  if (next == null) return { next: null, extra, end: 'cron_end' };
  if (r.spec.times && turns >= r.spec.times) return { next: null, extra, end: 'times' };
  if (r.spec.untilAt && next > r.spec.untilAt) return { next: null, extra, end: 'until' };
  if (r.expiresAt && next > r.expiresAt) return { next: null, extra, end: 'expired' };
  return { next, extra, end: null };
}
// 놓침 계획. → { lateMs, late, action: send | skip | ask }(10분 안 늦음은 늘 그냥 보낸다)
export function missedPlan(r, now, graceMs = SCHED.graceMs) {
  const lateMs = Math.max(0, now - r.dueAt);
  const late = lateMs > graceMs;
  return { lateMs, late, action: late ? r.missed || 'send' : 'send' };
}
// 때가 된 순간 대상에 넣을 수 있는가. t: { exists, kind, userClosed } | null → { ok } | { ok: false, reason }
export function decideFire(t) {
  if (!t || !t.exists || t.userClosed) return { ok: false, reason: 'target_closed' };
  if ((t.kind || 'claude') === 'shell') return { ok: false, reason: 'not_agent' };
  return { ok: true };
}
// 판이 넣는 글: 판 알림 머리 한 줄 + 글. raw(옮겨 실은 슬래시 명령)는 글 그대로(입력 맨 앞이어야 하네스가 명령으로 받는다)
export function fireText(r, { now = Date.now(), lateMs = 0, merged = 1, dueAt = r.dueAt, graceMs = SCHED.graceMs, manual = false } = {}) {
  if (r.raw) return r.text;
  const by = r.by || {};
  const who = r.source === 'carried' ? `잠들기 전 ${(r.origin && r.origin.tool) || '세션 안 예약'}`
    : by.kind === 'human' ? `사람이 ${fmtShort(r.createdAt, now)}에 건 것`
      : by.sessionId && by.sessionId === r.target ? `네가 ${fmtShort(r.createdAt, now)}에 건 것`
        : `@${by.name || '?'}가 ${fmtShort(r.createdAt, now)}에 건 것`;
  const parts = [who, lateMs > graceMs ? `원래 ${fmtShort(dueAt, now)}, ${fmtShort(now, now)}에 늦게 보냄` : fmtShort(dueAt, now)];
  if (manual) parts.push('사람이 지금 보냄'); // P407: 지금 보내기
  if (merged > 1) parts.push(`놓친 ${merged}번을 한 번으로`);
  if (r.spec && r.spec.everyMs) parts.push(`${durText(r.spec.everyMs)}마다`); else if (r.spec && r.spec.cron) parts.push('되풀이');
  return `[Atrium 보드] 예약 #${r.id}(${parts.join(', ')}): ${r.text}`;
}

// ---------- 엔진 ----------
// ctx: {
//   store(insertSchedule·saveSchedule·schedules·pruneSchedules·getMeta·setMeta·addEvent), now(), log(m), broadcast(ev, data),
//   targetOf(sessionId) → { exists, kind, userClosed, sleeping, name } | null, enqueue(sessionId, text, { raw, origin }) → { deliveryId, status },
//   wake(sessionId), notify(sessionId, text)(판 알림을 그 세션 대기열에), thread({ text, targets, deliveries }), link(fromId, toId, { text, deliveryId, scheduleId }),
//   askCard(r, info) → 카드 번호 | null, cardOpen(id) → bool, closeCard(id), claimCard(id, fn(answer|null)), canRun() → 보낼 수 있는가(터미널 서버에 붙음)
// }
export class ScheduleEngine {
  constructor(ctx, { graceMs = SCHED.graceMs } = {}) {
    this.ctx = ctx; this.graceMs = graceMs;
    this.rows = new Map();
    this.byDelivery = new Map();
    const now = this.now();
    try { if (ctx.store.pruneSchedules) ctx.store.pruneSchedules(now - SCHED.keepEndedMs); } catch {}
    for (const r of ctx.store.schedules()) {
      this.rows.set(r.id, r);
      if (r.lastDeliveryId && (r.status === 'active' || r.status === 'done')) this.byDelivery.set(r.lastDeliveryId, r.id);
    }
  }
  now() { return this.ctx.now ? this.ctx.now() : Date.now(); }
  event(r, kind, data = {}) { try { this.ctx.store.addEvent(r.target, kind, { scheduleId: r.id, ...data }); } catch {} }
  record(r, kind, data = {}) { r.history = [...(r.history || []), { t: this.now(), kind, ...data }].slice(-SCHED.historyKeep); }
  save(r) { r.updatedAt = this.now(); if (!OPEN(r) && !r.endedAt) r.endedAt = r.updatedAt; this.ctx.store.saveSchedule(r); this.emit(r); }
  emit(r) { try { this.ctx.broadcast && this.ctx.broadcast('schedule.updated', this.view(r)); } catch {} }

  start({ timers = true } = {}) {
    const now = this.now();
    const aliveAt = this.ctx.store.getMeta('schedulesAliveAt');
    const active = [...this.rows.values()].filter((r) => r.status === 'active');
    if (aliveAt && active.length) try { this.ctx.store.addEvent(null, 'schedule_restart', { downMs: Math.max(0, now - aliveAt), active: active.length, due: active.filter((r) => r.dueAt != null && r.dueAt <= now).map((r) => r.id) }); } catch {}
    for (const r of active) if (r.ask && r.ask.cardId != null && this.ctx.claimCard) this.ctx.claimCard(r.ask.cardId, (a) => this.answerAsk(r.id, a));
    this.lastTick = now;
    this.ctx.store.setMeta('schedulesAliveAt', now);
    if (timers) {
      this.timer = setInterval(() => { try { this.tick(); } catch (e) { this.ctx.log && this.ctx.log('schedule tick error ' + e.stack); } }, SCHED.tickMs);
      setImmediate(() => { try { this.tick(); } catch {} });
    }
  }
  stop() { clearInterval(this.timer); this.timer = null; try { this.ctx.store.setMeta('schedulesAliveAt', this.now()); } catch {} }

  find(id) {
    const r = this.rows.get(Number(String(id ?? '').replace(/^#/, '')));
    if (!r) throw Object.assign(new Error(`예약을 찾을 수 없다: ${id}. 목록: atrium schedule --list`), { code: 'not_found' });
    return r;
  }
  view(r, now = this.now(), { full = false } = {}) {
    const t = this.ctx.targetOf ? this.ctx.targetOf(r.target) : null;
    return {
      workspaceKey: r.workspaceKey || null, endedAt: r.endedAt || null, dismissed: !!r.dismissed, restoredFrom: r.restoredFrom || null, restoredTo: r.restoredTo || null,
      lateFiredAt: lateFiredAt(r, this.graceMs), graceMs: this.graceMs, ...(full ? { fullText: r.text } : {}),
      id: r.id, target: r.target, targetName: (t && t.name) || r.targetName || null, status: r.status, reason: r.reason || null,
      dueAt: r.dueAt, dueText: r.dueAt != null ? fmtFull(r.dueAt) : null, inMs: r.status === 'active' && r.dueAt != null ? r.dueAt - now : null,
      every: r.spec.every || null, everyMs: r.spec.everyMs || null, cron: r.spec.cron || null, times: r.spec.times || null, until: r.spec.until || null,
      missed: r.missed, by: r.by, source: r.source, origin: r.origin || null, runs: r.runs, turns: r.turns || 0, lastFiredAt: r.lastFiredAt || null,
      lastDeliveryId: r.lastDeliveryId || null, text: clip(r.text, SCHED.listChars), chars: r.text.length, ask: r.ask || null, createdAt: r.createdAt,
      history: (r.history || []).slice(-SCHED.historyKeep), next: { cancel: `atrium schedule --cancel ${r.id}` },
    };
  }

  // 만들기. o: { target: { sessionId, name, workspaceKey }, text, when: { in, at, every, times, until } | dueAt·inMs·cron(옮겨 실은 것), missed, by: { kind, sessionId, name, via },
  //   source: agent | human | carried, origin, dedupeKey, raw, maxAgeMs, recurring }
  create(o) {
    const now = this.now();
    const text = String(o.text ?? '').replace(/\r\n?/g, '\n');
    if (!text.trim()) throw bad('보낼 글을 준다: atrium schedule "<글>" --in 2h');
    if (text.length > SCHED.textMax) throw bad(`글이 너무 길다(${text.length}자, ${SCHED.textMax}자까지). 파일에 쓰고 그 경로를 보낸다`);
    if (o.dedupeKey) {
      const same = [...this.rows.values()].find((r) => r.status === 'active' && r.dedupeKey === o.dedupeKey);
      if (same) return { ...this.view(same, now), existing: true };
    }
    const by = { kind: (o.by && o.by.kind) || 'board', sessionId: (o.by && o.by.sessionId) || null, name: (o.by && o.by.name) || null, via: (o.by && o.by.via) || null, ...(o.by && o.by.reason ? { reason: o.by.reason } : {}) };
    if (by.kind === 'agent' && by.sessionId) {
      const open = [...this.rows.values()].filter((r) => r.status === 'active' && r.by.kind === 'agent' && r.by.sessionId === by.sessionId).length;
      if (open >= SCHED.openMax) throw Object.assign(new Error(`열린 예약이 이미 ${open}개다(세션마다 ${SCHED.openMax}개까지). 지울 것: atrium schedule --list`), { code: 'too_many', limit: SCHED.openMax, now: open });
    }
    let dueAt, spec;
    if (o.when) ({ dueAt, spec } = parseWhen(o.when, now));
    else {
      spec = {};
      if (o.cron) { parseCron(o.cron); spec.cron = String(o.cron).trim(); }
      dueAt = o.dueAt != null ? Number(o.dueAt) : o.inMs != null ? now + Number(o.inMs) : spec.cron ? nextCron(spec.cron, now) : null;
      if (!Number.isFinite(dueAt)) throw bad('예약 때가 없다(dueAt·inMs·cron)');
      if (o.recurring === false) delete spec.cron;
    }
    const recurring = repeats(spec);
    const r = {
      id: null, target: o.target.sessionId, targetName: o.target.name || null, workspaceKey: o.target.workspaceKey || null, by, text, spec, dueAt,
      missed: normalizeMissed(o.missed), status: 'active', reason: null, runs: 0, turns: 0, lastFiredAt: null, lastDeliveryId: null, history: [],
      dedupeKey: o.dedupeKey || null, source: o.source || by.kind, origin: o.origin || null, raw: !!o.raw, ask: null,
      expiresAt: recurring && (o.maxAgeMs || o.source === 'carried') ? now + Number(o.maxAgeMs || SCHED.carriedMaxAgeMs) : null,
      createdAt: now, updatedAt: now,
    };
    this.record(r, 'created');
    r.id = this.ctx.store.insertSchedule(r);
    this.rows.set(r.id, r);
    this.event(r, 'schedule_created', { by: by.kind, bySession: by.sessionId, source: r.source, dueAt, spec, missed: r.missed });
    this.emit(r);
    if (this.timer) setImmediate(() => { try { this.tick(); } catch {} });
    return this.view(r, now);
  }
  cancel(id, who = {}) {
    const r = this.find(id);
    if (!OPEN(r)) throw Object.assign(new Error(`이미 끝난 예약이다(#${r.id}, ${r.status})`), { code: 'not_active', state: r.status });
    r.was = r.status; // P407: 되돌리기(restore)가 멈춘 것은 멈춘 채로
    r.status = 'cancelled'; r.reason = who.reason || 'cancelled'; r.dueAt = r.dueAt ?? null;
    if (r.ask && r.ask.cardId != null && this.ctx.closeCard) try { this.ctx.closeCard(r.ask.cardId); } catch {}
    r.ask = null;
    this.record(r, 'cancelled', { by: who.name || who.kind || null });
    this.event(r, 'schedule_cancelled', { by: who.kind || null, bySession: who.sessionId || null });
    this.save(r);
    return this.view(r);
  }
  // p389 접점: 같은 dedupeKey의 열린 예약을 지운다 → 지운 수
  cancelByKey(key, who = { kind: 'board', reason: 'dedupe' }) {
    let n = 0;
    for (const r of [...this.rows.values()]) if (r.status === 'active' && r.dedupeKey === key) { this.cancel(r.id, who); n++; }
    return n;
  }
  // 목록: sessionId를 주면 그 세션이 건 것과 그 세션에 걸린 것. active만(all이면 끝난 것도 최근 것)
  list({ sessionId = null, all = false, panel = false } = {}) {
    const now = this.now();
    return [...this.rows.values()]
      .filter((r) => (all || (panel ? panelKeep(r, now, this.graceMs) : r.status === 'active')) && (!sessionId || r.target === sessionId || r.by.sessionId === sessionId))
      .sort((a, b) => (a.status === 'active') !== (b.status === 'active') ? (a.status === 'active' ? -1 : 1) : (a.dueAt ?? Infinity) - (b.dueAt ?? Infinity) || a.id - b.id)
      .map((r) => this.view(r, now));
  }
  activeFor(sessionId) { return [...this.rows.values()].filter((r) => r.status === 'active' && r.target === sessionId); }

  // ---------- P407: 사람 API(창·휴대폰) ----------
  get(id) { return this.view(this.find(id), this.now(), { full: true }); }
  // 지금 보내기. 묻는 카드가 떠 있으면 "보냄"으로 답한 것과 같다. 닫힌·셸 대상은 거절(예약은 그대로)
  fireNow(id, who = { kind: 'human' }) {
    const r = this.find(id);
    if (r.status !== 'active') throw Object.assign(new Error(`열린 예약만 지금 보낸다(#${r.id}, ${r.status})`), { code: 'not_active', state: r.status });
    if (r.ask) return this.answerAsk(r.id, '지금 보냄');
    const now = this.now();
    const t = this.ctx.targetOf ? this.ctx.targetOf(r.target) : null;
    const dec = decideFire(t);
    if (!dec.ok) throw Object.assign(new Error(dec.reason === 'not_agent' ? '대상이 에이전트 세션이 아니다' : `@${r.targetName || '?'}이 닫혀 있어 보내지 못한다`), { code: dec.reason });
    this.send(r, now, { dueAt: now, target: t, manual: true });
    this.event(r, 'schedule_fire_now', { by: who.kind || null });
    if (!repeats(r.spec)) { r.dueAt = null; r.status = 'done'; r.reason = 'sent'; }
    this.save(r);
    return this.view(r);
  }
  pause(id) {
    const r = this.find(id);
    if (!repeats(r.spec)) throw Object.assign(new Error(`되풀이 예약만 멈춘다(#${r.id})`), { code: 'bad_request' });
    if (r.status !== 'active') throw Object.assign(new Error(`열린 예약만 멈춘다(#${r.id}, ${r.status})`), { code: 'not_active', state: r.status });
    if (r.ask) throw Object.assign(new Error(`예약 #${r.id}은 지금 사람에게 묻는 중이다. 카드에 먼저 답한다`), { code: 'busy' });
    r.status = 'paused'; r.pausedAt = this.now();
    this.record(r, 'paused');
    this.event(r, 'schedule_paused', {});
    this.save(r);
    return this.view(r);
  }
  // 이어 가기. 멈춘 동안 지난 차례는 보내지 않고(세지도 않는다) 지금 뒤 첫 차례로. 끝(until·만료)을 넘으면 끝낸다
  resume(id) {
    const r = this.find(id);
    if (r.status !== 'paused') throw Object.assign(new Error(`멈춘 예약이 아니다(#${r.id}, ${r.status})`), { code: 'not_paused', state: r.status });
    const now = this.now();
    let next = r.dueAt, n = 0;
    while (next != null && next <= now && n < 100000) { next = nextDue(r.spec, next); n++; }
    r.status = 'active'; r.pausedAt = null; r.dueAt = next;
    this.record(r, 'resumed', n ? { skipped: n } : {});
    const end = next == null ? 'cron_end' : r.spec.untilAt && next > r.spec.untilAt ? 'until' : r.expiresAt && next > r.expiresAt ? 'expired' : null;
    if (end) { r.status = 'done'; r.reason = end; r.dueAt = null; }
    this.event(r, 'schedule_resumed', { skipped: n });
    this.save(r);
    return this.view(r);
  }
  // 되돌리기: 지운 예약을 같은 글·때·되풀이·놓쳤을 때·건 쪽으로 새 번호에 다시 만든다. 때가 지났으면 되풀이는 지금 뒤 첫 차례, 한 번짜리는 1분 뒤
  restore(id) {
    const o = this.find(id);
    if (o.status !== 'cancelled') throw Object.assign(new Error(`지운 예약만 되살린다(#${o.id}, ${o.status})`), { code: 'not_cancelled', state: o.status });
    if (o.restoredTo) throw Object.assign(new Error(`이미 #${o.restoredTo}로 되살렸다`), { code: 'already', id: o.restoredTo });
    const now = this.now();
    let dueAt = o.dueAt;
    if (dueAt == null || dueAt <= now) {
      if (repeats(o.spec) && dueAt != null) { while (dueAt != null && dueAt <= now) dueAt = nextDue(o.spec, dueAt); }
      else dueAt = now + SCHED.restoreSoonMs;
    }
    const r = {
      ...o, id: null, status: o.was === 'paused' ? 'paused' : 'active', reason: null, dueAt, ask: null, history: [], lastDeliveryId: null,
      restoredFrom: o.id, restoredTo: null, endedAt: null, dismissed: false, was: null, pausedAt: o.was === 'paused' ? now : null, updatedAt: now,
    };
    this.record(r, 'restored', { from: o.id });
    r.id = this.ctx.store.insertSchedule(r);
    this.rows.set(r.id, r);
    o.restoredTo = r.id; this.save(o);
    this.event(r, 'schedule_restored', { from: o.id });
    this.emit(r);
    return this.view(r, now);
  }
  // 끝난 문제 줄(실패·늦게 보냄)을 패널에서 치운다. undo면 다시 보인다
  dismiss(id, { undo = false } = {}) {
    const r = this.find(id);
    if (OPEN(r)) throw Object.assign(new Error(`열린 예약은 치우지 않고 지운다(#${r.id})`), { code: 'not_ended', state: r.status });
    r.dismissed = !undo; this.save(r);
    return this.view(r);
  }

  // 1초마다. 절전 틈 → 끝난 되풀이 → 묻는 카드 → 때가 된 예약
  tick(now = this.now()) {
    const gap = this.lastTick != null ? now - this.lastTick : 0;
    if (gap > SCHED.gapMs) try { this.ctx.store.addEvent(null, 'schedule_resume', { gapMs: gap, active: [...this.rows.values()].filter((r) => r.status === 'active').length }); } catch {}
    if (gap < 0) try { this.ctx.store.addEvent(null, 'schedule_clock_back', { backMs: -gap }); } catch {}
    this.lastTick = now;
    if (!this.lastAskCheck || now - this.lastAskCheck >= SCHED.askCheckMs || now < this.lastAskCheck) { this.lastAskCheck = now; this.checkAsks(); }
    if (this.ctx.canRun && !this.ctx.canRun()) return; // 터미널 서버에 붙지 않았으면 보내지 않는다(때는 벽시계라 붙은 뒤 늦음으로 다룬다)
    for (const r of [...this.rows.values()]) if (r.status === 'active' && r.dueAt != null && r.dueAt <= now && !r.ask) this.fire(r, now);
    if (!this.lastSave || now - this.lastSave >= SCHED.saveMs || now < this.lastSave) { this.lastSave = now; try { this.ctx.store.setMeta('schedulesAliveAt', now); } catch {} }
  }
  fire(r, now) {
    const plan = missedPlan(r, now, this.graceMs);
    const adv = advance(r, now);
    const merged = 1 + adv.extra;
    const dueWas = r.dueAt;
    const t = this.ctx.targetOf ? this.ctx.targetOf(r.target) : null;
    const dec = decideFire(t);
    if (!dec.ok) {
      r.status = 'failed'; r.reason = dec.reason; r.dueAt = null; r.turns = (r.turns || 0) + merged;
      this.record(r, 'failed', { reason: dec.reason, dueAt: dueWas });
      this.event(r, 'schedule_failed', { reason: dec.reason, dueAt: dueWas });
      this.save(r);
      this.tellBy(r, dec.reason === 'not_agent' ? '대상이 에이전트 세션이 아니라 보내지 않았다' : `@${r.targetName || '?'}이 닫혀 있어 보내지 않았다${repeats(r.spec) ? '(되풀이를 멈췄다)' : ''}`);
      return;
    }
    if (plan.action === 'send') this.send(r, now, { lateMs: plan.lateMs, merged, dueAt: dueWas, target: t });
    else if (plan.action === 'skip') {
      this.record(r, 'missed_skip', { dueAt: dueWas, lateMs: plan.lateMs, merged });
      this.event(r, 'schedule_missed', { action: 'skip', dueAt: dueWas, lateMs: plan.lateMs, merged });
      this.tellBy(r, `원래 ${fmtShort(dueWas, now)}였는데 판이 꺼져 있는 동안 지나 건너뛰었다(--missed skip)${merged > 1 ? `. 놓친 ${merged}번` : ''}`);
    } else {
      const cardId = this.ctx.askCard ? this.ctx.askCard(r, { dueAt: dueWas, lateMs: plan.lateMs, merged, now }) : null;
      if (cardId == null) { this.send(r, now, { lateMs: plan.lateMs, merged, dueAt: dueWas, target: t }); }
      else {
        r.ask = { cardId, dueAt: dueWas, lateMs: plan.lateMs, merged, at: now };
        if (this.ctx.claimCard) this.ctx.claimCard(cardId, (a) => this.answerAsk(r.id, a));
        this.record(r, 'missed_ask', { dueAt: dueWas, lateMs: plan.lateMs, merged, cardId });
        this.event(r, 'schedule_missed', { action: 'ask', dueAt: dueWas, lateMs: plan.lateMs, merged, cardId });
      }
    }
    r.turns = (r.turns || 0) + merged;
    if (adv.next != null) r.dueAt = adv.next;
    else { r.dueAt = null; if (!r.ask) { r.status = 'done'; r.reason = adv.end === 'once' ? (plan.action === 'skip' ? 'skipped' : 'sent') : adv.end; } }
    this.save(r);
  }
  send(r, now, { lateMs = 0, merged = 1, dueAt = r.dueAt, target = null, manual = false } = {}) {
    const text = fireText(r, { now, lateMs, merged, dueAt, graceMs: this.graceMs, manual });
    const t = target || (this.ctx.targetOf ? this.ctx.targetOf(r.target) : null);
    if (t && t.sleeping && this.ctx.wake) try { this.ctx.wake(r.target); } catch {}
    const d = this.ctx.enqueue(r.target, text, { raw: !!r.raw, origin: { kind: 'board', session: r.by.sessionId || null } });
    r.runs++; r.lastFiredAt = now; r.lastDeliveryId = d.deliveryId;
    this.byDelivery.set(d.deliveryId, r.id);
    this.record(r, 'fired', { deliveryId: d.deliveryId, dueAt, lateMs, merged, ...(t && t.sleeping ? { woke: true } : {}), ...(manual ? { manual: true } : {}) });
    this.event(r, 'schedule_fired', { deliveryId: d.deliveryId, dueAt, lateMs, merged, late: lateMs > this.graceMs, woke: !!(t && t.sleeping), by: r.by.kind, bySession: r.by.sessionId });
    try { if (this.ctx.thread) this.ctx.thread({ text, targets: [`@${(t && t.name) || r.targetName || '?'}`], deliveries: [{ deliveryId: d.deliveryId, sessionId: r.target, name: (t && t.name) || r.targetName, status: d.status }], scheduleId: r.id }); } catch (e) { this.ctx.log && this.ctx.log('schedule thread error ' + e.message); }
    try { if (this.ctx.link && r.by.sessionId && r.by.sessionId !== r.target) this.ctx.link(r.by.sessionId, r.target, { text: r.text, deliveryId: d.deliveryId, scheduleId: r.id }); } catch (e) { this.ctx.log && this.ctx.log('schedule link error ' + e.message); }
    this.ctx.log && this.ctx.log(`schedule #${r.id} → ${r.targetName || r.target} (${d.deliveryId}${lateMs > this.graceMs ? `, late ${Math.round(lateMs / 60000)}m` : ''}${merged > 1 ? `, merged ${merged}` : ''})`);
    return d;
  }
  // 사람이 묻는 카드에 답했다(answer: 글 | null = 무시). 보냄이면 늦음 머리로 보내고, 아니면 건너뜀
  answerAsk(id, answer) {
    const r = this.rows.get(Number(id));
    if (!r || !r.ask) return null;
    const a = r.ask; r.ask = null;
    const now = this.now();
    const send = typeof answer === 'string' && /보냄|보내|send|yes|예/i.test(answer) && !/버림|버려|skip|no/i.test(answer);
    if (send) {
      const t = this.ctx.targetOf ? this.ctx.targetOf(r.target) : null;
      const dec = decideFire(t);
      if (dec.ok) this.send(r, now, { lateMs: Math.max(a.lateMs || 0, now - a.dueAt), merged: a.merged || 1, dueAt: a.dueAt, target: t });
      else { this.record(r, 'failed', { reason: dec.reason, dueAt: a.dueAt }); this.event(r, 'schedule_failed', { reason: dec.reason, dueAt: a.dueAt }); if (r.dueAt == null) { r.status = 'failed'; r.reason = dec.reason; } }
    } else {
      this.record(r, 'ask_skip', { cardId: a.cardId, answer: answer == null ? null : clip(answer, 80) });
      this.event(r, 'schedule_missed', { action: 'ask_skip', cardId: a.cardId });
    }
    if (r.dueAt == null && r.status === 'active') { r.status = 'done'; r.reason = send ? 'sent' : 'skipped'; }
    this.save(r);
    return this.view(r);
  }
  // 묻는 카드가 답 없이 닫혔다(세션 닫힘, 터미널 글 등) → 건너뜀
  checkAsks() {
    if (!this.ctx.cardOpen) return;
    for (const r of this.rows.values()) if (r.ask && r.ask.cardId != null && !this.ctx.cardOpen(r.ask.cardId)) this.answerAsk(r.id, null);
  }
  // 전달 대기열의 상태 바뀜. 예약이 넣은 전달이 실패·취소되면 까닭을 붙이고 건 쪽에 한 번 알린다
  onDelivery(e) {
    const id = e && this.byDelivery.get(e.deliveryId);
    if (id == null) return;
    const r = this.rows.get(id);
    if (!r) { this.byDelivery.delete(e.deliveryId); return; }
    if (e.status === 'confirmed' || e.status === 'unconfirmed') {
      this.byDelivery.delete(e.deliveryId);
      this.record(r, e.status, { deliveryId: e.deliveryId });
      this.save(r);
      return;
    }
    if (e.status !== 'failed' && e.status !== 'cancelled') return;
    this.byDelivery.delete(e.deliveryId);
    this.record(r, 'delivery_failed', { deliveryId: e.deliveryId, status: e.status, reason: e.reason || null });
    this.event(r, 'schedule_failed', { reason: 'delivery', deliveryId: e.deliveryId, status: e.status, deliveryReason: e.reason || null });
    if (r.status === 'done') { r.status = 'failed'; r.reason = `delivery_${e.status}`; }
    this.save(r);
    if (e.status === 'failed') this.tellBy(r, `글이 들어가지 못했다(${e.reason || 'failed'})`);
  }
  // 건 쪽에 한 줄(살아 있는 다른 에이전트 세션일 때만. 사람이 건 것은 창의 예약 목록·사건에 남는다)
  tellBy(r, why) {
    const by = r.by || {};
    if (by.kind !== 'agent' || !by.sessionId || by.sessionId === r.target || !this.ctx.notify) return;
    try { this.ctx.notify(by.sessionId, `[Atrium 보드] 예약 #${r.id}(@${r.targetName || '?'}에게): ${why}. 글 앞부분: ${clip(r.text, 80)}`); } catch {}
  }
}
