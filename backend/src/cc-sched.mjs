// P395(p389 설계 U1): Claude Code 자체 예약(ScheduleWakeup·CronCreate)을 판이 읽는다. 순수 함수.
// 세션 안 예약은 claude 프로세스 안에만 산다. 판은 hook으로 셋을 받는다(새 hook 없음, p389 설계 4절):
// - PostToolUse ScheduleWakeup: 입력 { prompt, reason, stop? } + 응답 { scheduledFor(ms), clampedDelaySeconds } → 정확한 깨울 시각(id는 없다)
// - PostToolUse CronCreate: 입력 { cron, prompt, recurring } + 응답 { id, recurring, nextFireAt, maxAgeMs }. CronDelete: 입력 { id }
// - Stop·SubagentStop의 session_crons [{ id, schedule(5칸 cron, 지역 시각), recurring, prompt }]: 턴 끝의 목록 전체. ScheduleWakeup도 날짜 없는
//   한 번짜리 cron("45 11 * * *")으로 든다. 목록에 없는 것은 돌았거나 지워졌다. 필드가 없으면(옛 Claude Code) 전 값을 둔다
// 빈 입력 칸의 Esc가 ScheduleWakeup을 지워도 hook이 없다(다음 Stop까지 늦다). 그래서 한 번짜리는 시각이 SCHED_STALE_MS 넘게 지나면 없는 것으로 본다.
// rt.sched = { items: [{ kind: 'wakeup'|'cron', ccId, prompt, at, cron, recurring, reason, maxAgeMs, seenAt }], listAt } | null
// claude가 끝나면 비우고 끝난 때의 목록을 rt.schedLast로 남긴다(P398: 판·PC 재시작 뒤 사라진 ScheduleWakeup을 판 예약으로 다시 건다, rearmPlan).
// P398(p389 U3·U4): 잠재울 때 다음 차례가 문턱 밖이면 /exit 확인 창의 scheduled task 줄과 맞춘 것만 판 예약(source carried)으로 옮겨 싣고
//   1번(Exit and stop tasks)으로 끝낸다(parseExitTasks·carryMatch·carrySpec, 판 쪽은 cc-carry.mjs). 창에 다른 줄이 있거나 맞지 않는 줄이 있으면 막는다.

// 다음 차례가 이 안이면 잠재우지 않는다(p389 D1 (c)의 문턱). 멀면 판 예약으로 옮겨 싣고 잠재운다(P398에 켬. false면 예약이 있으면 늘 막는다)
export const SCHED_NEAR_MS = 10 * 60000;
export const SCHED_CARRY = true;
export const SCHED_STALE_MS = 2 * 60000; // 한 번짜리 예약 시각이 이만큼 지나도 목록이 그대로면 낡은 것(Esc 취소, 놓친 Stop)
export const SCHED_MAX_AGE_MS = 30 * 86400000; // Claude Code 되풀이 예약의 끝(응답 maxAgeMs가 없을 때)
const MAX_ITEMS = 50;
const clipText = (s, n = 2000) => { const t = String(s ?? ''); return t.length > n ? t.slice(0, n) : t; };

// 5칸 cron(분 시 날 달 요일, 지역 시각)의 칸 하나를 수 집합으로. *, 수, a-b, 목록(,), 걸음(/n). 못 풀면 null
function cronField(f, lo, hi) {
  const out = new Set();
  for (const part of String(f).split(',')) {
    const m = part.match(/^(\*|\d+(?:-\d+)?)(?:\/(\d+))?$/);
    if (!m) return null;
    let a = lo, b = hi;
    if (m[1] !== '*') { const [x, y] = m[1].split('-').map(Number); a = x; b = y ?? (m[2] ? hi : x); }
    const step = m[2] ? Number(m[2]) : 1;
    if (!(a >= lo && b <= hi && a <= b && step >= 1)) return null;
    for (let v = a; v <= b; v += step) out.add(v);
  }
  return out;
}
export function parseCron(expr) {
  const f = String(expr || '').trim().split(/\s+/);
  if (f.length !== 5) return null;
  const [mi, h, dom, mon, dow] = [cronField(f[0], 0, 59), cronField(f[1], 0, 23), cronField(f[2], 1, 31), cronField(f[3], 1, 12), cronField(f[4], 0, 7)];
  if (!mi || !h || !dom || !mon || !dow) return null;
  if (dow.has(7)) dow.add(0);
  return { mi, h, dom, mon, dow, domAny: f[2] === '*', dowAny: f[4] === '*' };
}
// after(ms) 뒤 첫 차례(지역 시각, 분 단위). 1년 안에 없으면 null
export function cronNext(expr, after) {
  const c = typeof expr === 'string' ? parseCron(expr) : expr;
  if (!c) return null;
  const d = new Date(after); d.setSeconds(0, 0); d.setMinutes(d.getMinutes() + 1);
  const end = after + 366 * 86400000;
  while (d.getTime() <= end) {
    if (!c.mon.has(d.getMonth() + 1)) { d.setMonth(d.getMonth() + 1, 1); d.setHours(0, 0, 0, 0); continue; }
    const domOk = c.dom.has(d.getDate()), dowOk = c.dow.has(d.getDay());
    const dayOk = c.domAny && c.dowAny ? true : c.domAny ? dowOk : c.dowAny ? domOk : domOk || dowOk; // 둘 다 정하면 어느 하나(cron 관례)
    if (!dayOk) { d.setDate(d.getDate() + 1); d.setHours(0, 0, 0, 0); continue; }
    if (!c.h.has(d.getHours())) { d.setHours(d.getHours() + 1, 0, 0, 0); continue; }
    if (!c.mi.has(d.getMinutes())) { d.setMinutes(d.getMinutes() + 1, 0, 0); continue; }
    return d.getTime();
  }
  return null;
}

const num = (v) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : null);
const okBody = (x) => x && typeof x === 'object';

// hook 하나를 rt.sched에 반영한다(state.mjs applyHook이 부른다). 바뀌었으면 true
export function applySchedHook(rt, body, now = Date.now()) {
  if (!rt || !okBody(body)) return false;
  const ev = body.hook_event_name;
  if (ev === 'PostToolUse') return applyPost(rt, body, now);
  if (ev === 'Stop' || ev === 'SubagentStop') return applyList(rt, body.session_crons, now);
  return false;
}
function items(rt) { return (rt.sched && Array.isArray(rt.sched.items)) ? rt.sched.items : []; }
function put(rt, list, now, listAt = null) {
  const keep = list.slice(-MAX_ITEMS);
  rt.sched = keep.length ? { items: keep, listAt: listAt ?? (rt.sched && rt.sched.listAt) ?? null, at: now } : null;
  return true;
}
function applyPost(rt, body, now) {
  const tool = body.tool_name, inp = okBody(body.tool_input) ? body.tool_input : {}, res = okBody(body.tool_response) ? body.tool_response : {};
  if (tool === 'ScheduleWakeup') {
    const rest = items(rt).filter((x) => x.kind !== 'wakeup'); // 걸린 깨우기는 하나다(새로 걸면 바뀐다, stop이면 지운다)
    if (inp.stop === true) return put(rt, rest, now);
    const at = num(res.scheduledFor) ?? (num(res.clampedDelaySeconds) != null ? now + num(res.clampedDelaySeconds) * 1000 : num(inp.delaySeconds) != null ? now + num(inp.delaySeconds) * 1000 : null);
    if (at == null) return false;
    return put(rt, [...rest, { kind: 'wakeup', ccId: null, prompt: clipText(inp.prompt), at, cron: null, recurring: false, reason: inp.reason ? clipText(inp.reason, 300) : null, maxAgeMs: null, seenAt: now }], now);
  }
  if (tool === 'CronCreate') {
    const id = res.id != null ? String(res.id) : null;
    const recurring = res.recurring != null ? !!res.recurring : !!inp.recurring;
    const cron = inp.cron ? String(inp.cron) : null;
    const rest = items(rt).filter((x) => !(id && x.ccId === id));
    return put(rt, [...rest, { kind: 'cron', ccId: id, prompt: clipText(inp.prompt), at: recurring ? null : num(res.nextFireAt) ?? (cron ? cronNext(cron, now) : null), next: recurring ? num(res.nextFireAt) : null, cron, recurring, reason: null, maxAgeMs: recurring ? num(res.maxAgeMs) ?? SCHED_MAX_AGE_MS : null, seenAt: now }], now);
  }
  if (tool === 'CronDelete') {
    const id = inp.id != null ? String(inp.id) : null;
    if (!id) return false;
    const list = items(rt);
    const rest = list.filter((x) => x.ccId !== id);
    return rest.length !== list.length ? put(rt, rest, now) : false;
  }
  return false;
}
// Stop 목록으로 맞춘다: 목록에 있는 것만 남긴다. ccId로 맞추고, 없으면 글(과 되풀이)로 맞춘다(ScheduleWakeup은 PostToolUse에 id가 없다)
function applyList(rt, list, now) {
  if (!Array.isArray(list)) return false;
  const old = items(rt).slice();
  const out = [];
  for (const c of list.slice(0, MAX_ITEMS)) {
    if (!okBody(c)) continue;
    const id = c.id != null ? String(c.id) : null;
    const prompt = clipText(c.prompt), recurring = !!c.recurring, cron = c.schedule ? String(c.schedule) : null;
    let i = id ? old.findIndex((x) => x.ccId === id) : -1;
    if (i < 0) i = old.findIndex((x) => !x.ccId && x.prompt === prompt && !!x.recurring === recurring);
    if (i >= 0) { const x = old.splice(i, 1)[0]; out.push({ ...x, ccId: id || x.ccId, cron: x.cron || cron }); continue; }
    out.push({ kind: 'cron', ccId: id, prompt, at: recurring ? null : cron ? cronNext(cron, now - 60000) : null, cron, recurring, reason: null, maxAgeMs: recurring ? SCHED_MAX_AGE_MS : null, seenAt: now });
  }
  return put(rt, out, now, now);
}

// 지금 살아 있는 예약과 그 다음 차례(시각 순). 낡은 한 번짜리, 30일 지난 되풀이는 뺀다
export function schedList(rt, now = Date.now()) {
  const out = [];
  for (const x of items(rt)) {
    let next = null;
    if (x.recurring) {
      if (x.maxAgeMs && now - (x.seenAt || 0) > x.maxAgeMs) continue;
      next = x.next && x.next > now - SCHED_STALE_MS ? x.next : x.cron ? cronNext(x.cron, now - 60000) : null;
      if (next == null) continue;
    } else {
      if (x.at == null || now - x.at > SCHED_STALE_MS) continue;
      next = x.at;
    }
    out.push({ ...x, nextAt: next });
  }
  return out.sort((a, b) => a.nextAt - b.nextAt);
}
// 다음 차례 시각(ms) | null
export function schedOf(rt, now = Date.now()) {
  const l = schedList(rt, now);
  return l.length ? l[0].nextAt : null;
}
// 잠재우기를 막는가. carry(옮겨 싣기)가 켜지면 문턱 안만 막는다
export function schedHolds(rt, now = Date.now(), { carry = SCHED_CARRY, nearMs = SCHED_NEAR_MS } = {}) {
  const next = schedOf(rt, now);
  if (next == null) return false;
  return carry ? next - now <= nearMs : true;
}
// 세션 맵·요약에 보일 꼴 { n, nextAt } | null
export function schedView(rt, now = Date.now()) {
  const l = schedList(rt, now);
  return l.length ? { n: l.length, nextAt: l[0].nextAt, kinds: [...new Set(l.map((x) => x.kind))] } : null;
}
// claude가 끝났다: 목록을 비우고 끝난 때의 것을 남긴다(다음 단위의 재시작 뒤 다시 걸기)
export function endSched(rt, now = Date.now(), why = 'ended') {
  if (!rt) return;
  if (rt.sched && items(rt).length) rt.schedLast = { items: items(rt).slice(), at: now, why };
  rt.sched = null;
}

// ---------- P398: 옮겨 싣기(p389 U3) ----------
// /exit 확인 창(Background work is running · The following will stop when you exit: · 목록 줄 · ❯ 1. Exit and stop tasks · 2. Stay)을 읽는다. 순수 함수.
// 목록 줄은 "<종류> · <설명>"이고 예약은 "scheduled task · <언제> · <글>"(언제: "runs once in 7m", "every 20 minutes", "wakes in 20m", Claude Code 2.1.332).
// → { tasks: [{ type, when, text, recurring }], other: [알 수 없는 줄], one: 1번이 골라져 있는가 } | null(창이 아님)
const OPT_RE = /^\s*(?:❯\s*)?\d+\.\s/;
const bare = (l) => String(l).replace(/^[\s│|]+/, '').replace(/[\s│|]+$/, '');
export function parseExitTasks(screen) {
  const lines = String(screen || '').split('\n');
  const at = lines.findIndex((l) => /will stop when you exit/i.test(l));
  if (at < 0) return null;
  const tasks = [], other = [];
  let i = at + 1;
  for (; i < lines.length; i++) {
    const l = bare(lines[i]);
    if (!l) continue;
    if (OPT_RE.test(l)) break;
    const m = l.match(/^([a-z][a-z-]*(?: [a-z-]+)?) · (.*)$/);
    if (!m) { other.push(l); continue; }
    if (m[1] !== 'scheduled task') { tasks.push({ type: m[1], when: null, text: m[2], recurring: false }); continue; }
    const k = m[2].indexOf(' · ');
    const when = k >= 0 ? m[2].slice(0, k) : m[2], text = k >= 0 ? m[2].slice(k + 3) : '';
    tasks.push({ type: 'scheduled task', when, text, recurring: /^every\b/i.test(when) });
  }
  const one = lines.slice(i, i + 4).some((l) => /❯\s*1\.\s*Exit and stop tasks/i.test(bare(l)));
  return { tasks, other, one };
}
const flat = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
// 판이 풀 수 없는 /loop 표지 글(<<autonomous-loop>>, <<autonomous-loop-dynamic>>, loop.md의 표지). 깨울 때 그 글 대신 /loop을 다시 보낸다
export const isLoopSentinel = (p) => /^<<[a-z0-9._-]+>>$/i.test(flat(p));
// 확인 창 줄 글이 예약 글과 같은가(창은 한 줄로 줄이고 끝을 "…"로 자른다)
function lineMatches(line, item) {
  const t = flat(line.text).replace(/(…|\.\.\.)$/, '').trim();
  if (!!line.recurring !== !!item.recurring) return false;
  const p = flat(item.prompt);
  if (isLoopSentinel(p)) return !!t && (t === p || /loop/i.test(t));
  return !!t && (p === t || p.startsWith(t));
}
// 창의 줄 ⊆ 판이 아는 예약인가(p389 설계 8절 불변식 1·4). 다른 종류 줄(shell·agent·monitor …)이나 읽지 못한 줄이 하나라도 있으면 ok false.
// items: schedList 값(nextAt 있음). → { ok, matched: [{ item, line }], why }
export function carryMatch(items, parsed) {
  if (!parsed) return { ok: false, matched: [], why: 'no_dialog' };
  if (parsed.other.length) return { ok: false, matched: [], why: 'unknown_line' };
  if (parsed.tasks.some((t) => t.type !== 'scheduled task')) return { ok: false, matched: [], why: 'background' };
  if (!parsed.tasks.length) return { ok: false, matched: [], why: 'no_lines' };
  if (!parsed.one) return { ok: false, matched: [], why: 'no_option' };
  const left = items.slice(), matched = [];
  for (const line of parsed.tasks) {
    const i = left.findIndex((x) => lineMatches(line, x));
    if (i < 0) return { ok: false, matched: [], why: 'unmatched' };
    matched.push({ item: left.splice(i, 1)[0], line });
  }
  return { ok: true, matched, why: null };
}
const hash = (s) => { let h = 5381; for (const ch of String(s)) h = ((h * 33) ^ ch.codePointAt(0)) >>> 0; return h.toString(16); };
// 같은 예약을 두 번 싣지 않게 하는 열쇠. 깨우기는 분 단위 시각 + 글(Stop 목록의 cron에서 잰 시각과 PostToolUse의 ms가 같은 분이다), cron은 Claude Code id
export function carryKey(sessionId, x) {
  if (x.kind === 'wakeup' || !x.recurring) return `cc:${sessionId}:once:${Math.floor((x.nextAt ?? x.at ?? 0) / 60000)}:${hash(flat(x.prompt))}`;
  return `cc:${sessionId}:cron:${x.ccId || hash(`${x.cron}|${flat(x.prompt)}`)}`;
}
// 5칸 cron → /loop 간격 글("*/20 * * * *" → 20m, "0 */2 * * *" → 2h). 못 바꾸면 null
export function cronEvery(cron) {
  const f = String(cron || '').trim().split(/\s+/);
  if (f.length !== 5 || f.slice(2).some((x) => x !== '*')) return null;
  let m = f[0].match(/^\*\/(\d+)$/);
  if (m && f[1] === '*') return `${m[1]}m`;
  if (f[0] === '*' && f[1] === '*') return '1m';
  m = f[1].match(/^\*\/(\d+)$/);
  if (/^\d+$/.test(f[0]) && m) return `${m[1]}h`;
  if (/^\d+$/.test(f[0]) && f[1] === '*') return '1h';
  return null;
}
// 예약 하나 → 판 예약 create 값(대상·건 쪽은 판이 붙인다). 한 번짜리는 그 시각(dueAt), 되풀이는 cron(원래 30일 끝까지 남은 maxAgeMs).
// /loop 표지 글은 판이 풀 수 없어 /loop을 그대로(raw) 보낸다. 되풀이 표지(고정 간격 /loop)는 다음 차례에 "/loop <간격>"을 한 번 보내 Claude Code가 다시 걸게 한다
export function carrySpec(sessionId, x, now = Date.now()) {
  const tool = x.kind === 'wakeup' ? 'ScheduleWakeup' : 'CronCreate';
  const origin = { tool, ccId: x.ccId || null, reason: x.reason || null, cron: x.cron || null };
  const base = { dedupeKey: carryKey(sessionId, x), origin, missed: 'send' };
  if (isLoopSentinel(x.prompt)) {
    const every = x.recurring ? cronEvery(x.cron) : null;
    return { ...base, text: every ? `/loop ${every}` : '/loop', raw: true, dueAt: x.nextAt ?? x.at, recurring: false };
  }
  if (x.recurring && x.cron) {
    const end = (x.seenAt || now) + (x.maxAgeMs || SCHED_MAX_AGE_MS);
    return { ...base, text: x.prompt, cron: x.cron, recurring: true, maxAgeMs: Math.max(60000, end - now) };
  }
  return { ...base, text: x.prompt, dueAt: x.nextAt ?? x.at, recurring: false };
}

// ---------- P398: 재시작 뒤 다시 걸기(p389 U4, D4 (a)) ----------
// 판이 끄라고 하지 않았는데 claude가 끝난(PID가 꺼짐, 터미널 서버·PC가 꺼짐) 뒤 같은 대화로 다시 뜨면, 끝난 때 목록(rt.schedLast)의 ScheduleWakeup을 판 예약으로 다시 건다.
// CronCreate는 Claude Code가 기록에서 되살리므로(2.1.332 실측) 걸지 않고, 다음 Stop 목록에서 빠졌으면 그때 싣는다(rearmCheck). 깨끗한 끝(SessionEnd, 판의 /exit, 옮겨 싣기)은 다시 걸지 않는다
export const REARM_WHY = new Set(['released', 'relaunch', 'session_end:other']); // session_end:other = 판도 사람도 끄지 않았는데 끝남(창 닫힘 등). 판이 끈 것은 ':requested'가 붙는다
export function rearmPlan(rt, now = Date.now()) {
  const last = rt && rt.schedLast;
  if (!last || last.rearmedAt || !REARM_WHY.has(last.why) || !Array.isArray(last.items)) return null;
  const live = (x) => (x.recurring ? !(x.maxAgeMs && now - (x.seenAt || 0) > x.maxAgeMs) : x.at != null);
  const wakeups = last.items.filter((x) => live(x) && x.kind === 'wakeup' && x.at >= (last.at || 0) - SCHED_STALE_MS).map((x) => ({ ...x, nextAt: x.at })); // 끝날 때 아직 돌지 않은 깨우기
  const crons = last.items.filter((x) => live(x) && x.kind === 'cron');
  return { wakeups, crons };
}
// 다시 건 뒤 첫 Stop 목록(session_crons)으로 맞춘다. → { revived: 목록에 다시 있는 깨우기(판 예약을 지운다), lost: 목록에 없는 cron(판에 싣는다) } | null(목록 없음)
export function rearmCheck(pending, list) {
  if (!pending || !Array.isArray(list)) return null;
  const has = (pred) => list.some((c) => c && typeof c === 'object' && pred(c));
  const revived = (pending.wakeups || []).filter((w) => has((c) => !c.recurring && flat(c.prompt) === flat(w.prompt)));
  const lost = (pending.crons || []).filter((x) => !has((c) => (x.ccId && String(c.id) === x.ccId) || (flat(c.prompt) === flat(x.prompt) && !!c.recurring === !!x.recurring)));
  return { revived, lost };
}
