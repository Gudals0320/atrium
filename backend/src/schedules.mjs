// P396(p390 설계 U1·U2, ARCH 4절 I8): 판 예약. 정한 벽시계 시각(--in·--at, 되풀이 --every)에 대상 세션에 글을 전달 대기열로 넣는다.
// - 시간은 늘 벽시계 epoch(due_at)다. 백엔드·PC가 꺼져 있던 동안 밀리지 않는다(p390 실측 1).
// - 꺼진 동안 지난 차례(늦음 = 지금 − due_at)는 graceMs(10분) 안이면 그냥 보내고, 넘으면 예약의 missed대로: send(글 머리에 "원래 14:30, 16:05에 늦게 보냄"을 붙여 한 번),
//   skip(보내지 않고 건 쪽에 알림), ask(사람에게 결정 카드 "지금 보낼까요?"). 되풀이는 놓친 차례를 하나로 묶어 한 번만 처리하고 다음 때를 지금 뒤 첫 차례로 옮긴다.
// - tick 사이 틈이 gapMs(30초)를 넘으면 OS 절전·멈춤에서 깨어난 것으로 보고 사건 schedule_resume을 남긴다(틈 뒤 때가 된 예약은 버리지 않고 위 규칙으로 보낸다. p390 실측 2).
// - 시계가 뒤로 가면 다음 때까지 기다린다(보낸 차례는 due_at을 옮겨 두었으므로 다시 보내지 않는다).
// - 보내기는 전달 대기열(B1)에 맡긴다: 잠든 대상은 대기열이 깨운 뒤 넣고(먼저 wake도 부른다), 일하는 중·사람 답 대기면 끝난 뒤 넣는다(건너뛰지 않는다).
//   닫힘·사람이 끝냄은 failed(target_closed), 셸은 failed(not_agent)로 건 쪽에 알린다. 대기열이 실패로 끝내면 그 까닭을 예약에 붙이고 한 번 알린다(엔진은 다시 보내지 않는다).
// - 예약 글은 일을 만들지 않는다(판 알림 머리 한 줄 + 글). 예약은 잠재우기를 막지 않는다(sleep.mjs sessionActivity에 넣지 않는다: 그때 깨우는 것이 요점).
// - 옮겨 실은 Claude Code 자체 예약(source carried, p389 설계 5절): 한 번(at)이나 5칸 cron(지역 시각) 되풀이, maxAgeMs(되풀이 30일 끝), dedupeKey로 겹치지 않게, cancelByKey.
// - send-when 3: 승인을 묻는 세션이 건 조건 예약은 사람이 결정 카드에서 확인 명령을 보고 승인한 뒤에만 돈다(needsOk·hold·approve·refuse)
// - P433 조건 예약(spec.when): 정한 간격마다 판이 확인 명령(ctx.runCheck, 백엔드 자식 프로세스, 비밀을 거른 env·대상 세션 폴더·시간 상한)을 돌리고,
//   종료 코드 0이면 글과 출력 끝을 한 번 보내고 끝(matched). 확인 중에는 세션에 아무것도 넣지 않는다(턴·토큰 0). 끝(--until·--times, 기본 24시간)까지 안 맞으면
//   대상에 한 줄 알리고 끝(watch_until·watch_times). 확인마다 history·사건을 쌓지 않고 결과 갈래가 바뀔 때만 남긴다. 판이 꺼진 동안은 확인하지 않는다
// 순수 함수(parseWhen·nextDue·missedPlan·decideFire·nextCron, 글 머리)와 시계를 받는 ScheduleEngine이 있다. 시험은 시계를 흉내 낸다(backend/test/p396.test.mjs).
// - P407(사람 API만): get(전체 글), fireNow(지금 보내기: 한 번은 끝, 되풀이는 다음 때를 두고 횟수에 세지 않는 덤 한 번), pause·resume(되풀이만, status paused,
//   이어 가면 놓친 차례는 보내지 않고 지금 뒤 첫 차례로), restore(지운 예약을 새 번호로 다시 만듦, 되돌리기), dismiss(끝난 문제 줄을 패널에서 치움),
//   list({ panel }): 열린 것·멈춘 것 + 끝난 문제 줄(실패, 늦게 보냄)을 끝난 뒤 24시간(PANEL_KEEP_MS) 또는 치울 때까지. 창 lib/schedules.js panelKeep과 같은 기준
import { parseLater } from './decisions.mjs';
import { BOARD_PREFIX } from './text.mjs';
import { makeT } from './texts/index.mjs';
import { TEXTS } from './texts/schedules.mjs';
import { runJob } from './loop-watch.mjs';
import { TODO_CMD_MAX } from './cli-contract.mjs';

// P420: 글은 언어별 사전(texts/schedules.mjs). 순수 함수는 끝 인자 lang(부르는 쪽이 준다. 주지 않으면 옛 한국어), 엔진은 ctx.langOf(세션)·ctx.boardLang()
const T = makeT(TEXTS, 'schedules');

export const SCHED = {
  minInMs: 60_000, maxAheadMs: 30 * 86400_000, minEveryMs: 10 * 60_000, maxEveryMs: 7 * 86400_000, maxTimes: 1000,
  openMax: 20, graceMs: 10 * 60_000, gapMs: 30_000, tickMs: 1000, saveMs: 5000, historyKeep: 20, listChars: 120, textMax: 100000,
  keepEndedMs: 30 * 86400_000, carriedMaxAgeMs: 30 * 86400_000, askCheckMs: 5000, panelKeepMs: 86400_000, restoreSoonMs: 60_000,
  // P433 조건 예약(--when): 확인 간격 30초~1시간(기본 1분), 끝을 주지 않으면 24시간 뒤 끝(최대 7일), 명령 시간 상한 기본 30초(1초~5분),
  // 판 전체 동시 확인 4개, 명령 글 2000자, 글에 붙이는 출력 끝 20줄·2000자
  watchMinEveryMs: 30_000, watchEveryMs: 60_000, watchMaxEveryMs: 3600_000, watchLifeMs: 86400_000, watchMaxLifeMs: 7 * 86400_000,
  watchTimeoutMs: 30_000, watchMinTimeoutMs: 1000, watchMaxTimeoutMs: 300_000, watchConcurrent: 4, watchCmdMax: 2000, watchTailLines: 20, watchTailChars: 2000,
};
export const WATCH_SHELLS = ['bash', 'powershell', 'cmd'];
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
// '90s', '1m', '1.5h', '1d', 숫자(ms)
export function parseDuration(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? Math.round(v) : null;
  const m = String(v).trim().match(/^(\d+(?:\.\d+)?)\s*(ms|s|sec|m|min|h|d)?$/i);
  if (!m) return null;
  const unit = (m[2] || 'ms').toLowerCase();
  const mul = { ms: 1, s: 1000, sec: 1000, m: 60_000, min: 60_000, h: 3600_000, d: 86400_000 }[unit];
  return Math.round(Number(m[1]) * mul);
}
const clip = (s, n) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };

// ---------- 시각 글 ----------
export const fmtFull = (t) => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
// 오늘이면 HH:MM, 아니면 MM-DD HH:MM
export function fmtShort(t, now = Date.now()) {
  const d = new Date(t); const n = new Date(now);
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate() ? hm : `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${hm}`;
}
export function durText(ms, lang = 'ko') {
  if (ms < 60_000 || (ms < 600_000 && ms % 60_000)) return T(lang, 'dur.s', { n: Math.max(1, Math.round(ms / 1000)) }); // P433: 조건 예약 간격 30초·90초
  if (ms % DAY === 0) return T(lang, 'dur.d', { n: ms / DAY });
  if (ms % 3600_000 === 0) return T(lang, 'dur.h', { n: ms / 3600_000 });
  if (ms >= 3600_000) return T(lang, 'dur.hm', { h: Math.floor(ms / 3600_000), m: Math.round((ms % 3600_000) / 60_000) });
  return T(lang, 'dur.m', { n: Math.max(1, Math.round(ms / 60_000)) });
}
export function relText(ms, lang = 'ko') {
  if (ms <= 30_000) return T(lang, 'rel.soon');
  if (ms < 2 * DAY) return T(lang, 'rel.in', { dur: durText(Math.round(ms / 60_000) * 60_000, lang) });
  return T(lang, 'rel.days', { n: Math.round(ms / DAY) });
}

// ---------- 풀기 ----------
// --at 글 → { dueAt, clock: 'HH:MM' | null }. "YYYY-MM-DD HH:MM"(또는 T), "YYYY-MM-DD"(그날 9시, parseLater와 같은 뜻), "HH:MM"(오늘, 지났으면 내일). 이 PC 시간대
export function parseAt(text, now = Date.now(), lang = 'ko') {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!s) throw bad(T(lang, 'at.empty'));
  const hm = s.match(/^(\d{1,2}):(\d{2})$/);
  if (hm) {
    const h = Number(hm[1]), mi = Number(hm[2]);
    if (h > 23 || mi > 59) throw bad(T(lang, 'at.badClock', { s }));
    const d = new Date(now); d.setHours(h, mi, 0, 0);
    if (d.getTime() <= now) d.setDate(d.getDate() + 1);
    return { dueAt: d.getTime(), clock: `${pad(h)}:${pad(mi)}` };
  }
  const r = /^\d{4}-\d{1,2}-\d{1,2}(?:[ T]\d{1,2}:\d{2})?$/.test(s) ? parseLater(s.replace('T', ' '), now) : null;
  if (!r || r.cond) throw bad(T(lang, 'at.unreadable', { s }));
  if (r.bad) throw bad(T(lang, 'at.noSuch', { s }));
  if (r.far) throw bad(T(lang, 'at.far', { s }));
  const d = new Date(r.wakeAt);
  return { dueAt: r.wakeAt, clock: `${pad(d.getHours())}:${pad(d.getMinutes())}` };
}
// P433 조건 예약. w: { cmd, shell, timeout, in, at, every, times, until } → { dueAt, spec }. spec.when = { cmd, shell, timeoutMs }, spec.everyMs = 확인 간격,
// spec.times = 확인 횟수 상한, spec.untilAt = 끝(주지 않으면 24시간 뒤, 최대 7일). 첫 확인은 --in·--at이 없으면 곧(다음 tick)
export function parseWatch(w = {}, now = Date.now(), lang = 'ko') {
  const has = (v) => v != null && v !== '' && v !== false;
  const cmd = String(w.cmd ?? '').replace(/\r\n?/g, '\n').trim();
  if (!cmd) throw bad(T(lang, 'watch.noCmd'));
  if (cmd.length > SCHED.watchCmdMax) throw bad(T(lang, 'watch.cmdLong', { n: cmd.length, max: SCHED.watchCmdMax }));
  const shell = has(w.shell) ? String(w.shell).trim().toLowerCase() : 'bash';
  if (!WATCH_SHELLS.includes(shell)) throw bad(T(lang, 'watch.shell', { s: w.shell }));
  let timeoutMs = SCHED.watchTimeoutMs;
  if (has(w.timeout)) {
    timeoutMs = parseDuration(/^\d+(\.\d+)?$/.test(String(w.timeout).trim()) ? String(w.timeout).trim() + 's' : w.timeout);
    if (!timeoutMs || timeoutMs < SCHED.watchMinTimeoutMs || timeoutMs > SCHED.watchMaxTimeoutMs) throw bad(T(lang, 'watch.timeout', { v: w.timeout }));
  }
  let everyMs = SCHED.watchEveryMs, every = '1m';
  if (has(w.every)) {
    everyMs = parseDuration(w.every);
    if (!everyMs || everyMs < SCHED.watchMinEveryMs || everyMs > SCHED.watchMaxEveryMs) throw bad(T(lang, 'watch.every', { v: w.every }));
    every = String(w.every);
  }
  if (has(w.in) && has(w.at)) throw bad(T(lang, 'when.inAndAt'));
  const spec = { when: { cmd, shell, timeoutMs }, every, everyMs };
  let dueAt = now;
  if (has(w.in)) {
    const ms = parseDuration(w.in);
    if (!ms || ms < SCHED.minInMs || ms > SCHED.watchMaxLifeMs) throw bad(T(lang, 'watch.in', { v: w.in }));
    spec.in = String(w.in); dueAt = now + ms;
  } else if (has(w.at)) {
    const a = parseAt(w.at, now, lang);
    if (a.dueAt <= now) throw bad(T(lang, 'when.past', { v: w.at }));
    if (a.dueAt - now > SCHED.watchMaxLifeMs) throw bad(T(lang, 'watch.far'));
    spec.at = String(w.at); dueAt = a.dueAt;
  }
  if (has(w.times)) {
    const n = Math.trunc(Number(w.times));
    if (!(n >= 1 && n <= SCHED.maxTimes) || String(n) !== String(w.times).trim()) throw bad(T(lang, 'when.times', { max: SCHED.maxTimes, v: w.times }));
    spec.times = n;
  }
  const cap = now + SCHED.watchMaxLifeMs;
  if (has(w.until)) {
    const u = parseAt(w.until, now, lang);
    if (u.dueAt <= dueAt) throw bad(T(lang, 'when.until', { v: w.until, first: fmtFull(dueAt) }));
    if (u.dueAt > cap) throw bad(T(lang, 'watch.far'));
    spec.until = String(w.until); spec.untilAt = u.dueAt;
  } else spec.untilAt = spec.times ? cap : Math.min(cap, dueAt + SCHED.watchLifeMs);
  return { dueAt, spec };
}
// 확인 결과의 갈래(바뀔 때만 history에 남긴다): ok | timeout | error | exit:N
export function checkKey(res) {
  if (!res) return 'error';
  if (res.timedOut) return 'timeout';
  if (res.error) return 'error';
  return res.code === 0 ? 'ok' : 'exit:' + res.code;
}
// 출력 끝 lines줄·chars자(앞을 자른다)
export function tailOf(out, lines = SCHED.watchTailLines, chars = SCHED.watchTailChars) {
  let s = String(out ?? '').replace(/\r\n?/g, '\n').replace(/\s+$/, '');
  s = s.split('\n').slice(-lines).join('\n');
  return s.length > chars ? '…' + s.slice(-(chars - 1)) : s;
}
export const isWatch = (r) => !!(r && r.spec && r.spec.when);
// send-when 3: 사람의 승인을 받아야 하는데 아직 받지 않은 조건 예약인가. 참이면 확인 명령을 어떤 길로도 돌리지 않는다(check가 막는다)
//   spec.when.ask는 만들 때 정하고 바뀌지 않는다. 되살린 예약은 옛 승인을 물려받는다(승인받은 적이 없으면 다시 묻는다)
export const needsOk = (r) => isWatch(r) && !!r.spec.when.ask && !r.approvedAt;
// 카드에 그대로 보일 수 있는 명령인가: 카드 명령 칸(TODO_CMD_MAX)에 다 들어가고, 보이지 않거나 글 방향을 뒤집는 글자가 없다
const HIDDEN_CHARS = /[^\P{C}\n\t]/u;
export const showable = (cmd) => cmd.length <= TODO_CMD_MAX && !HIDDEN_CHARS.test(cmd);
// 승인은 카드의 "승인" 보기를 고른 것뿐이다(판 언어가 그새 바뀌어도 되게 두 언어 모두). 직접 쓴 글은 승인이 아니다
const isApproval = (a) => typeof a === 'string' && ['ko', 'en'].some((l) => T(l, 'watch.card.yes') === a.trim());
// 결과 한 마디(글·패널 공용 값): 종료 코드 n | 시간 넘김 | 못 돌림
export function checkWord(c, lang = 'ko') {
  if (!c) return '';
  if (c.timedOut) return T(lang, 'watch.r.timeout');
  if (c.error) return T(lang, 'watch.r.error', { e: clip(c.error, 80) });
  return T(lang, 'watch.r.exit', { code: c.code });
}

// 언제(spec) → { dueAt, spec }. w: { in, at, every, times, until }
export function parseWhen(w = {}, now = Date.now(), lang = 'ko') {
  const has = (v) => v != null && v !== '' && v !== false;
  if (has(w.cmd)) return parseWatch(w, now, lang); // P433
  if (has(w.in) && has(w.at)) throw bad(T(lang, 'when.inAndAt'));
  const spec = {};
  let dueAt = null;
  if (has(w.in)) {
    const ms = parseDuration(w.in);
    if (!ms || ms < SCHED.minInMs || ms > SCHED.maxAheadMs) throw bad(T(lang, 'when.inRange', { v: w.in }));
    spec.in = String(w.in); dueAt = now + ms;
  } else if (has(w.at)) {
    const a = parseAt(w.at, now, lang);
    if (a.dueAt <= now) throw bad(T(lang, 'when.past', { v: w.at }));
    spec.at = String(w.at); dueAt = a.dueAt; if (/:/.test(String(w.at))) spec.clock = a.clock;
  }
  if (has(w.every)) {
    const ms = parseDuration(w.every);
    if (!ms || ms < SCHED.minEveryMs || ms > SCHED.maxEveryMs) throw bad(T(lang, 'when.everyRange', { v: w.every }));
    spec.every = String(w.every); spec.everyMs = ms;
    if (dueAt == null) dueAt = now + ms;
  } else if (has(w.times) || has(w.until)) throw bad(T(lang, 'when.needEvery'));
  if (dueAt == null) throw bad(T(lang, 'when.none'));
  if (dueAt - now > SCHED.maxAheadMs) throw bad(T(lang, 'when.firstFar'));
  if (has(w.times)) {
    const n = Math.trunc(Number(w.times));
    if (!(n >= 1 && n <= SCHED.maxTimes) || String(n) !== String(w.times).trim()) throw bad(T(lang, 'when.times', { max: SCHED.maxTimes, v: w.times }));
    spec.times = n;
  }
  if (has(w.until)) {
    const u = parseAt(w.until, now, lang);
    if (u.dueAt <= dueAt) throw bad(T(lang, 'when.until', { v: w.until, first: fmtFull(dueAt) }));
    spec.until = String(w.until); spec.untilAt = u.dueAt;
  }
  return { dueAt, spec };
}
export function normalizeMissed(v, lang = 'ko') {
  if (v == null || v === '') return 'send';
  const s = String(v).trim();
  if (!MISSED.includes(s)) throw bad(T(lang, 'missed.bad', { s }));
  return s;
}

// ---------- 5칸 cron(옮겨 실은 Claude Code 되풀이 예약만, 지역 시각) ----------
// name: 칸 코드(min·hour·dom·mon·dow)
function cronField(src, lo, hi, name, lang = 'ko') {
  const out = new Set();
  for (const part of String(src).split(',')) {
    const [range, stepS] = part.split('/');
    const step = stepS == null ? 1 : Number(stepS);
    let a, b;
    if (range === '*') { a = lo; b = hi; }
    else if (range.includes('-')) [a, b] = range.split('-').map(Number);
    else { a = Number(range); b = stepS != null ? hi : a; }
    if (!Number.isInteger(a) || !Number.isInteger(b) || !Number.isInteger(step) || step < 1 || a < lo || b > hi || a > b) throw bad(T(lang, 'cron.badField', { name: T(lang, 'cron.f.' + name), src }));
    for (let v = a; v <= b; v += step) out.add(v);
  }
  return out;
}
export function parseCron(expr, lang = 'ko') {
  const f = String(expr ?? '').trim().split(/\s+/);
  if (f.length !== 5) throw bad(T(lang, 'cron.fields', { expr }));
  const dow = cronField(f[4], 0, 7, 'dow', lang); if (dow.has(7)) { dow.delete(7); dow.add(0); }
  return { min: cronField(f[0], 0, 59, 'min', lang), hour: cronField(f[1], 0, 23, 'hour', lang), dom: cronField(f[2], 1, 31, 'dom', lang), mon: cronField(f[3], 1, 12, 'mon', lang), dow, domStar: f[2] === '*', dowStar: f[4] === '*' };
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
// 판이 넣는 글: 판 알림 머리 한 줄 + 글. raw(옮겨 실은 슬래시 명령)는 글 그대로(입력 맨 앞이어야 하네스가 명령으로 받는다). lang: 대상 세션의 언어
export function fireText(r, { now = Date.now(), lateMs = 0, merged = 1, dueAt = r.dueAt, graceMs = SCHED.graceMs, manual = false, lang = 'ko' } = {}) {
  if (r.raw) return r.text;
  const by = r.by || {};
  const at = fmtShort(r.createdAt, now);
  const who = r.source === 'carried' ? T(lang, 'head.carried', { tool: (r.origin && r.origin.tool) || T(lang, 'head.carriedTool') })
    : by.kind === 'human' ? T(lang, 'head.human', { at })
      : by.sessionId && by.sessionId === r.target ? T(lang, 'head.self', { at })
        : T(lang, 'head.agent', { name: by.name || '?', at });
  const parts = [who, lateMs > graceMs ? T(lang, 'head.late', { due: fmtShort(dueAt, now), now: fmtShort(now, now) }) : fmtShort(dueAt, now)];
  if (manual) parts.push(T(lang, 'head.manual')); // P407: 지금 보내기
  if (merged > 1) parts.push(T(lang, 'head.merged', { n: merged }));
  if (isWatch(r)) { // P433: 조건이 맞아 한 번 보낸다. 확인 명령과 출력 끝을 붙인다
    const c = r.check || {};
    parts.push(T(lang, 'head.watch', { n: c.n || 1 }));
    const tail = c.tail ? T(lang, 'head.watchOut', { tail: c.tail }) : '';
    return T(lang, 'head', { prefix: BOARD_PREFIX, id: r.id, parts: parts.join(', '), text: r.text }) + T(lang, 'head.watchCmd', { cmd: r.spec.when.cmd }) + tail;
  }
  if (r.spec && r.spec.everyMs) parts.push(T(lang, 'head.every', { dur: durText(r.spec.everyMs, lang) })); else if (r.spec && r.spec.cron) parts.push(T(lang, 'head.repeat'));
  return T(lang, 'head', { prefix: BOARD_PREFIX, id: r.id, parts: parts.join(', '), text: r.text });
}

// ---------- 엔진 ----------
// ctx: {
//   store(insertSchedule·saveSchedule·schedules·pruneSchedules·getMeta·setMeta·addEvent), now(), log(m), broadcast(ev, data),
//   targetOf(sessionId) → { exists, kind, userClosed, sleeping, name } | null, enqueue(sessionId, text, { raw, origin }) → { deliveryId, status },
//   wake(sessionId), notify(sessionId, text)(판 알림을 그 세션 대기열에), thread({ text, targets, deliveries }), link(fromId, toId, { text, deliveryId, scheduleId }),
//   askCard(r, info) → 카드 번호 | null, cardOpen(id) → bool, closeCard(id), claimCard(id, fn(answer|null)), canRun() → 보낼 수 있는가(터미널 서버에 붙음),
//   P420: langOf(sessionId) → 그 세션의 언어(예약 글 머리·건 쪽 알림), boardLang() → 판 언어(lang을 주지 않은 사람 API 오류). 없으면 ko(옛 글)
// }
export class ScheduleEngine {
  constructor(ctx, { graceMs = SCHED.graceMs } = {}) {
    this.ctx = ctx; this.graceMs = graceMs;
    this.rows = new Map();
    this.byDelivery = new Map();
    this.checking = new Map(); // P433: 지금 도는 조건 확인(예약 번호 → 약속)
    const now = this.now();
    try { if (ctx.store.pruneSchedules) ctx.store.pruneSchedules(now - SCHED.keepEndedMs); } catch {}
    for (const r of ctx.store.schedules()) {
      this.rows.set(r.id, r);
      if (r.lastDeliveryId && (r.status === 'active' || r.status === 'done')) this.byDelivery.set(r.lastDeliveryId, r.id);
    }
  }
  now() { return this.ctx.now ? this.ctx.now() : Date.now(); }
  // P420: 오류 글의 언어. 부르는 쪽이 준 lang(atrium schedule은 부르는 세션 언어), 없으면 판 언어(창·휴대폰), 판을 모르면 ko
  langIn(o) { return (o && o.lang) || (this.ctx.boardLang ? this.ctx.boardLang() : 'ko'); }
  sessionLang(sid) { try { return this.ctx.langOf ? this.ctx.langOf(sid) : 'ko'; } catch { return 'ko'; } }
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
    for (const r of active) if (needsOk(r) && (!r.ask || r.ask.cardId == null)) this.refuse(r, null); // send-when 3: 카드를 만들기 전에 꺼졌다
    this.lastTick = now;
    this.ctx.store.setMeta('schedulesAliveAt', now);
    if (timers) {
      this.timer = setInterval(() => { try { runJob('timer schedules', () => this.tick()); } catch (e) { this.ctx.log && this.ctx.log('schedule tick error ' + e.stack); } }, SCHED.tickMs);
      setImmediate(() => { try { this.tick(); } catch {} });
    }
  }
  stop() { clearInterval(this.timer); this.timer = null; try { this.ctx.store.setMeta('schedulesAliveAt', this.now()); } catch {} }

  find(id, lang = this.langIn()) {
    const r = this.rows.get(Number(String(id ?? '').replace(/^#/, '')));
    if (!r) throw Object.assign(new Error(T(lang, 'err.notFound', { id })), { code: 'not_found' });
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
      // P433 조건 예약: 확인 명령·셸·시간 상한, 마지막 확인({ at, code, timedOut, error, ms, tail, n }), 지금 도는 중, 끝 때
      watch: isWatch(r) ? { cmd: r.spec.when.cmd, shell: r.spec.when.shell, timeoutMs: r.spec.when.timeoutMs } : null,
      check: r.check || null, checking: this.checking.has(r.id), untilAt: r.spec.untilAt || null,
    };
  }

  // 만들기. o: { target: { sessionId, name, workspaceKey }, text, when: { in, at, every, times, until } | dueAt·inMs·cron(옮겨 실은 것), missed, by: { kind, sessionId, name, via },
  //   source: agent | human | carried, origin, dedupeKey, raw, maxAgeMs, recurring }
  create(o) {
    const now = this.now();
    const lang = this.langIn(o);
    const text = String(o.text ?? '').replace(/\r\n?/g, '\n');
    if (!text.trim()) throw bad(T(lang, 'err.noText'));
    if (text.length > SCHED.textMax) throw bad(T(lang, 'err.tooLong', { n: text.length, max: SCHED.textMax }));
    if (o.dedupeKey) {
      const same = [...this.rows.values()].find((r) => r.status === 'active' && r.dedupeKey === o.dedupeKey);
      if (same) return { ...this.view(same, now), existing: true };
    }
    const by = { kind: (o.by && o.by.kind) || 'board', sessionId: (o.by && o.by.sessionId) || null, name: (o.by && o.by.name) || null, via: (o.by && o.by.via) || null, ...(o.by && o.by.reason ? { reason: o.by.reason } : {}) };
    if (by.kind === 'agent' && by.sessionId) {
      const open = [...this.rows.values()].filter((r) => r.status === 'active' && r.by.kind === 'agent' && r.by.sessionId === by.sessionId).length;
      if (open >= SCHED.openMax) throw Object.assign(new Error(T(lang, 'err.tooMany', { n: open, max: SCHED.openMax })), { code: 'too_many', limit: SCHED.openMax, now: open });
    }
    let dueAt, spec;
    if (o.when) ({ dueAt, spec } = parseWhen(o.when, now, lang));
    else {
      spec = {};
      if (o.cron) { parseCron(o.cron, lang); spec.cron = String(o.cron).trim(); }
      dueAt = o.dueAt != null ? Number(o.dueAt) : o.inMs != null ? now + Number(o.inMs) : spec.cron ? nextCron(spec.cron, now) : null;
      if (!Number.isFinite(dueAt)) throw bad(T(lang, 'err.noDue'));
      if (o.recurring === false) delete spec.cron;
    }
    if (spec.when && o.needOk) { // send-when 3
      if (!showable(spec.when.cmd)) throw bad(T(lang, 'watch.notShowable', { n: spec.when.cmd.length, max: TODO_CMD_MAX }));
      spec.when.ask = true;
    }
    if (spec.when && o.missed != null && o.missed !== '') throw bad(T(lang, 'watch.noMissed')); // P433: 판이 꺼진 동안은 확인하지 않고 켜지면 곧 확인한다
    const recurring = repeats(spec);
    const r = {
      id: null, target: o.target.sessionId, targetName: o.target.name || null, workspaceKey: o.target.workspaceKey || null, by, text, spec, dueAt,
      missed: normalizeMissed(o.missed, lang), status: 'active', reason: null, runs: 0, turns: 0, lastFiredAt: null, lastDeliveryId: null, history: [],
      dedupeKey: o.dedupeKey || null, source: o.source || by.kind, origin: o.origin || null, raw: !!o.raw, ask: null,
      expiresAt: recurring && (o.maxAgeMs || o.source === 'carried') ? now + Number(o.maxAgeMs || SCHED.carriedMaxAgeMs) : null,
      createdAt: now, updatedAt: now,
    };
    this.record(r, 'created');
    r.id = this.ctx.store.insertSchedule(r);
    this.rows.set(r.id, r);
    this.event(r, 'schedule_created', { by: by.kind, bySession: by.sessionId, source: r.source, dueAt, spec, missed: r.missed });
    this.hold(r, lang);
    this.emit(r);
    if (this.timer) setImmediate(() => { try { this.tick(); } catch {} });
    return this.view(r, now);
  }
  // ---------- send-when 3: 조건 예약의 확인 명령 승인 ----------
  // 승인받아야 하는 예약이면 명령을 보인 결정 카드를 띄우고 붙잡는다(r.ask: tick·멈춤·지금 확인이 건너뛴다). 카드를 띄우지 못하면 예약을 지우고 던진다
  hold(r, lang) {
    if (!needsOk(r)) return;
    const cardId = this.ctx.approveCard ? this.ctx.approveCard(r) : null;
    if (cardId == null) {
      r.status = 'cancelled'; r.reason = 'refused'; this.save(r);
      throw Object.assign(new Error(T(lang, 'watch.noCard')), { code: 'needs_approval' });
    }
    r.ask = { cardId, approve: true, at: this.now() };
    if (this.ctx.claimCard) this.ctx.claimCard(cardId, (a) => this.answerAsk(r.id, a));
    this.record(r, 'approval_ask', { cardId });
    this.event(r, 'schedule_approval', { action: 'ask', cardId });
    this.save(r);
  }
  // 사람이 승인했다. 붙잡힌 시간은 수명에서 빼지 않는다: 저절로 정한 끝(24시간·--times의 7일)은 그만큼 미루고, 사람이 읽을 시각으로 준 --until은 그대로 둔다
  //   (지났으면 한 번 확인한 뒤 끝나고 한 줄 알린다). 첫 확인은 승인 뒤 곧, --in·--at의 때가 남았으면 그때
  approve(r) {
    const now = this.now();
    const heldMs = Math.max(0, now - r.ask.at);
    if (!r.spec.until && r.spec.untilAt) r.spec.untilAt += heldMs;
    r.ask = null; r.approvedAt = now; r.dueAt = Math.max(r.dueAt ?? now, now);
    this.record(r, 'approved', { heldMs });
    this.event(r, 'schedule_approval', { action: 'approved', heldMs });
    this.save(r);
    return this.view(r);
  }
  // 거절·무시·답 없이 닫힌 카드: 예약을 지우고 건 세션에 한 줄(자기에게 건 것이어도. 기다리던 에이전트가 영영 기다리지 않게)
  refuse(r, answer) {
    r.ask = null; r.status = 'cancelled'; r.reason = 'refused';
    this.record(r, 'refused', { answer: answer == null ? null : clip(answer, 80) });
    this.event(r, 'schedule_approval', { action: 'refused' });
    this.save(r);
    this.tellRefused(r, answer);
    return this.view(r);
  }
  tellRefused(r, answer = null) {
    const sid = r.by && r.by.sessionId;
    if (!sid || !this.ctx.notify) return;
    try { this.ctx.notify(sid, T(this.sessionLang(sid), 'watch.refused', { prefix: BOARD_PREFIX, id: r.id, answer: answer ? clip(answer, 200) : null, cmd: clip(r.spec.when.cmd, 200) })); } catch {}
  }
  cancel(id, who = {}) {
    const lang = this.langIn(who);
    const r = this.find(id, lang);
    if (!OPEN(r)) throw Object.assign(new Error(T(lang, 'err.ended', { id: r.id, status: r.status })), { code: 'not_active', state: r.status });
    const held = !!(r.ask && r.ask.approve);
    r.was = r.status; // P407: 되돌리기(restore)가 멈춘 것은 멈춘 채로
    r.status = 'cancelled'; r.reason = who.reason || 'cancelled'; r.dueAt = r.dueAt ?? null;
    if (r.ask && r.ask.cardId != null && this.ctx.closeCard) try { this.ctx.closeCard(r.ask.cardId); } catch {}
    r.ask = null;
    this.record(r, 'cancelled', { by: who.name || who.kind || null });
    this.event(r, 'schedule_cancelled', { by: who.kind || null, bySession: who.sessionId || null });
    this.save(r);
    if (held && who.kind === 'human') this.tellRefused(r); // send-when 3: 사람이 목록에서 지운 것도 거절이다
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
  get(id, { lang } = {}) { return this.view(this.find(id, this.langIn({ lang })), this.now(), { full: true }); }
  // 지금 보내기. 묻는 카드가 떠 있으면 "보냄"으로 답한 것과 같다. 닫힌·셸 대상은 거절(예약은 그대로)
  fireNow(id, who = { kind: 'human' }) {
    const lang = this.langIn(who);
    const r = this.find(id, lang);
    if (r.status !== 'active') throw Object.assign(new Error(T(lang, 'err.fireOpenOnly', { id: r.id, status: r.status })), { code: 'not_active', state: r.status });
    if (needsOk(r)) throw Object.assign(new Error(T(lang, 'err.asking', { id: r.id })), { code: 'busy' }); // send-when 3: 승인은 명령이 보이는 카드에서만
    if (r.ask) return this.answerAsk(r.id, 'send'); // 카드 답 감지(answerAsk)가 보냄으로 읽는 언어와 상관없는 값
    const now = this.now();
    if (isWatch(r)) { // P433: 조건 예약은 조건을 건너뛰고 보내지 않는다. 지금 한 번 확인한다(맞으면 그때 보낸다)
      r.dueAt = now;
      this.event(r, 'schedule_check_now', { by: who.kind || null });
      this.check(r, now);
      return this.view(r);
    }
    const t = this.ctx.targetOf ? this.ctx.targetOf(r.target) : null;
    const dec = decideFire(t);
    if (!dec.ok) throw Object.assign(new Error(dec.reason === 'not_agent' ? T(lang, 'err.notAgent') : T(lang, 'err.closed', { name: r.targetName || '?' })), { code: dec.reason });
    this.send(r, now, { dueAt: now, target: t, manual: true });
    this.event(r, 'schedule_fire_now', { by: who.kind || null });
    if (!repeats(r.spec)) { r.dueAt = null; r.status = 'done'; r.reason = 'sent'; }
    this.save(r);
    return this.view(r);
  }
  pause(id, { lang: l } = {}) {
    const lang = this.langIn({ lang: l });
    const r = this.find(id, lang);
    if (!repeats(r.spec)) throw Object.assign(new Error(T(lang, 'err.pauseRepeatOnly', { id: r.id })), { code: 'bad_request' });
    if (r.status !== 'active') throw Object.assign(new Error(T(lang, 'err.pauseOpenOnly', { id: r.id, status: r.status })), { code: 'not_active', state: r.status });
    if (r.ask) throw Object.assign(new Error(T(lang, 'err.asking', { id: r.id })), { code: 'busy' });
    r.status = 'paused'; r.pausedAt = this.now();
    this.record(r, 'paused');
    this.event(r, 'schedule_paused', {});
    this.save(r);
    return this.view(r);
  }
  // 이어 가기. 멈춘 동안 지난 차례는 보내지 않고(세지도 않는다) 지금 뒤 첫 차례로. 끝(until·만료)을 넘으면 끝낸다
  resume(id, { lang: l } = {}) {
    const lang = this.langIn({ lang: l });
    const r = this.find(id, lang);
    if (r.status !== 'paused') throw Object.assign(new Error(T(lang, 'err.notPaused', { id: r.id, status: r.status })), { code: 'not_paused', state: r.status });
    const now = this.now();
    let next = r.dueAt, n = 0;
    if (isWatch(r)) next = now; // P433: 조건 예약은 이어 가면 곧 한 번 확인한다(끝 때가 지났으면 그 확인 뒤 끝)
    while (next != null && next <= now && n < 100000 && !isWatch(r)) { next = nextDue(r.spec, next); n++; }
    r.status = 'active'; r.pausedAt = null; r.dueAt = next;
    this.record(r, 'resumed', n ? { skipped: n } : {});
    const end = next == null ? 'cron_end' : !isWatch(r) && r.spec.untilAt && next > r.spec.untilAt ? 'until' : r.expiresAt && next > r.expiresAt ? 'expired' : null;
    if (end) { r.status = 'done'; r.reason = end; r.dueAt = null; }
    this.event(r, 'schedule_resumed', { skipped: n });
    this.save(r);
    return this.view(r);
  }
  // 되돌리기: 지운 예약을 같은 글·때·되풀이·놓쳤을 때·건 쪽으로 새 번호에 다시 만든다. 때가 지났으면 되풀이는 지금 뒤 첫 차례, 한 번짜리는 1분 뒤
  restore(id, { lang: l } = {}) {
    const lang = this.langIn({ lang: l });
    const o = this.find(id, lang);
    if (o.status !== 'cancelled') throw Object.assign(new Error(T(lang, 'err.restoreCancelledOnly', { id: o.id, status: o.status })), { code: 'not_cancelled', state: o.status });
    if (o.restoredTo) throw Object.assign(new Error(T(lang, 'err.restored', { to: o.restoredTo })), { code: 'already', id: o.restoredTo });
    const now = this.now();
    let dueAt = o.dueAt;
    if (dueAt == null || dueAt <= now) {
      if (repeats(o.spec) && dueAt != null) { while (dueAt != null && dueAt <= now) dueAt = nextDue(o.spec, dueAt); }
      else dueAt = now + SCHED.restoreSoonMs;
    }
    const r = {
      ...o, spec: { ...o.spec }, id: null, status: o.was === 'paused' ? 'paused' : 'active', reason: null, dueAt, ask: null, history: [], lastDeliveryId: null,
      restoredFrom: o.id, restoredTo: null, endedAt: null, dismissed: false, was: null, pausedAt: o.was === 'paused' ? now : null, updatedAt: now,
    };
    this.record(r, 'restored', { from: o.id });
    r.id = this.ctx.store.insertSchedule(r);
    this.rows.set(r.id, r);
    o.restoredTo = r.id; this.save(o);
    this.event(r, 'schedule_restored', { from: o.id });
    this.hold(r, lang); // send-when 3: 승인받은 적 없는 예약을 되살리면 다시 묻는다
    this.emit(r);
    return this.view(r, now);
  }
  // 끝난 문제 줄(실패·늦게 보냄)을 패널에서 치운다. undo면 다시 보인다
  dismiss(id, { undo = false, lang: l } = {}) {
    const lang = this.langIn({ lang: l });
    const r = this.find(id, lang);
    if (OPEN(r)) throw Object.assign(new Error(T(lang, 'err.dismissOpen', { id: r.id })), { code: 'not_ended', state: r.status });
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
    for (const r of [...this.rows.values()]) if (r.status === 'active' && r.dueAt != null && r.dueAt <= now && !r.ask) { if (isWatch(r)) this.check(r, now); else this.fire(r, now); }
    if (!this.lastSave || now - this.lastSave >= SCHED.saveMs || now < this.lastSave) { this.lastSave = now; try { this.ctx.store.setMeta('schedulesAliveAt', now); } catch {} }
  }
  // ---------- P433 조건 예약 ----------
  // 확인 명령을 한 번 돌린다(ctx.runCheck: 판 백엔드 자식 프로세스, 갈아 끼울 수 있다). 앞 확인이 아직 돌면 건너뛰고, 판 전체 동시 확인이 차면 다음 tick에.
  // 확인 중에는 턴·토큰을 쓰지 않는다(세션에 아무것도 넣지 않는다). → 약속(시험이 기다린다) | null
  check(r, now = this.now()) {
    if (this.checking.has(r.id)) return this.checking.get(r.id);
    if (needsOk(r)) return null; // send-when 3: 승인 전에는 어떤 길로 와도 명령을 돌리지 않는다
    if (this.checking.size >= SCHED.watchConcurrent) return null;
    const w = r.spec.when;
    let cwd = null;
    try { cwd = (this.ctx.cwdOf && (this.ctx.cwdOf(r.target) || (r.by && r.by.sessionId ? this.ctx.cwdOf(r.by.sessionId) : null))) || null; } catch {}
    const started = now;
    const run = this.ctx.runCheck ? Promise.resolve().then(() => this.ctx.runCheck({ cmd: w.cmd, shell: w.shell, timeoutMs: w.timeoutMs, cwd, scheduleId: r.id })) : Promise.resolve({ error: 'no runner' });
    const p = run.then((res) => res || { error: 'no result' }, (e) => ({ error: (e && e.message) || String(e) }))
      .then((res) => { this.checking.delete(r.id); try { this.onCheck(r.id, res, started); } catch (e) { this.ctx.log && this.ctx.log('schedule check error ' + e.stack); } });
    this.checking.set(r.id, p);
    this.emit(r);
    return p;
  }
  onCheck(id, res, started = this.now()) {
    const r = this.rows.get(Number(id));
    if (!r) return;
    const now = this.now();
    const key = checkKey(res);
    const prev = r.check || null;
    const n = ((prev && prev.n) || 0) + 1;
    r.check = { at: now, ms: res.ms != null ? res.ms : Math.max(0, now - started), code: res.code ?? null, timedOut: !!res.timedOut, error: res.error ? clip(res.error, 200) : null, key, tail: tailOf(res.out), n, ...(res.shell && res.shell !== r.spec.when.shell ? { shell: res.shell } : {}) };
    r.turns = n;
    if (r.status !== 'active') { this.save(r); return; } // 확인 중에 멈춤·지움: 결과만 남긴다
    if (!prev || prev.key !== key) this.record(r, 'checked', { key, code: r.check.code, n });
    if (key === 'ok') {
      const t = this.ctx.targetOf ? this.ctx.targetOf(r.target) : null;
      const dec = decideFire(t);
      r.dueAt = null;
      if (!dec.ok) {
        r.status = 'failed'; r.reason = dec.reason;
        this.record(r, 'failed', { reason: dec.reason });
        this.event(r, 'schedule_failed', { reason: dec.reason, watch: true });
        this.save(r);
        this.tellBy(r, (lang) => (dec.reason === 'not_agent' ? T(lang, 'tell.notAgent') : T(lang, 'tell.closed', { name: r.targetName || '?', rep: false })));
        return;
      }
      this.send(r, now, { dueAt: started, target: t });
      r.status = 'done'; r.reason = 'matched';
      this.event(r, 'schedule_matched', { checks: n, ms: r.check.ms });
      this.save(r);
      return;
    }
    let next = Math.max(r.dueAt != null ? r.dueAt : started, started) + r.spec.everyMs;
    while (next <= now) next += r.spec.everyMs;
    const end = r.spec.times && n >= r.spec.times ? 'times' : r.spec.untilAt && next > r.spec.untilAt ? 'until' : null;
    if (end) { r.dueAt = null; r.status = 'done'; r.reason = 'watch_' + end; this.endWatch(r, now); }
    else r.dueAt = next;
    this.save(r);
  }
  // 조건이 끝내 맞지 않고 끝났다: 대상 세션에 한 줄 한 번(기다리던 에이전트가 영영 기다리지 않게. 리드 결정 기본 켬). 건 쪽이 다른 에이전트면 그쪽에도 알린다
  endWatch(r, now) {
    const c = r.check || {};
    this.record(r, 'watch_end', { reason: r.reason, n: c.n || 0 });
    this.event(r, 'schedule_watch_end', { reason: r.reason, checks: c.n || 0, last: c.key || null });
    const t = this.ctx.targetOf ? this.ctx.targetOf(r.target) : null;
    if (decideFire(t).ok) {
      const lang = this.sessionLang(r.target);
      const text = T(lang, 'watch.endText', { prefix: BOARD_PREFIX, id: r.id, n: c.n || 0, last: checkWord(c, lang), cmd: clip(r.spec.when.cmd, 200), text: clip(r.text, 200), tail: c.tail ? clip(c.tail.split('\n').slice(-5).join('\n'), 500) : '' });
      if (t.sleeping && this.ctx.wake) try { this.ctx.wake(r.target); } catch {}
      try { const d = this.ctx.enqueue(r.target, text, { origin: { kind: 'board', session: r.by.sessionId || null } }); r.lastDeliveryId = d.deliveryId; } catch (e) { this.ctx.log && this.ctx.log('schedule watch end error ' + e.message); }
    }
    this.tellBy(r, (lang) => T(lang, 'tell.watchEnd', { n: c.n || 0, last: checkWord(c, lang) }));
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
      this.tellBy(r, (lang) => (dec.reason === 'not_agent' ? T(lang, 'tell.notAgent') : T(lang, 'tell.closed', { name: r.targetName || '?', rep: repeats(r.spec) })));
      return;
    }
    if (plan.action === 'send') this.send(r, now, { lateMs: plan.lateMs, merged, dueAt: dueWas, target: t });
    else if (plan.action === 'skip') {
      this.record(r, 'missed_skip', { dueAt: dueWas, lateMs: plan.lateMs, merged });
      this.event(r, 'schedule_missed', { action: 'skip', dueAt: dueWas, lateMs: plan.lateMs, merged });
      this.tellBy(r, (lang) => T(lang, 'tell.skipped', { due: fmtShort(dueWas, now), merged }));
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
    const text = fireText(r, { now, lateMs, merged, dueAt, graceMs: this.graceMs, manual, lang: this.sessionLang(r.target) });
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
    if (r.ask.approve) return isApproval(answer) ? this.approve(r) : this.refuse(r, answer); // send-when 3
    const a = r.ask; r.ask = null;
    const now = this.now();
    // 카드 보기(ko 지금 보냄·버림, en Send now·Discard)와 fireNow의 'send'. no는 낱말로만 본다(en 'Send now'의 now에 걸리지 않게)
    const send = typeof answer === 'string' && /보냄|보내|send|yes|예/i.test(answer) && !/버림|버려|skip|discard|\bno\b/i.test(answer);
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
    if (e.status === 'failed') this.tellBy(r, (lang) => T(lang, 'tell.deliveryFailed', { why: e.reason || 'failed' }));
  }
  // 건 쪽에 한 줄(살아 있는 다른 에이전트 세션일 때만. 사람이 건 것은 창의 예약 목록·사건에 남는다). why(lang) → 까닭 글(건 세션의 언어)
  tellBy(r, why) {
    const by = r.by || {};
    if (by.kind !== 'agent' || !by.sessionId || by.sessionId === r.target || !this.ctx.notify) return;
    try { const lang = this.sessionLang(by.sessionId); this.ctx.notify(by.sessionId, T(lang, 'tell', { prefix: BOARD_PREFIX, id: r.id, name: r.targetName || '?', why: why(lang), head: clip(r.text, 80) })); } catch {}
  }
}
