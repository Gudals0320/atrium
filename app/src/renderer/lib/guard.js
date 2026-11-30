// P341: 폭주 감시의 창 쪽 순수 함수(배지 글, 카드 보기 고르기). 값은 자원 표본(resources)의 줄 guard와 폭주 카드(kind guard)의 guard 칸에서 온다(백엔드 resource-guard.mjs).
// 단위 시험 app/test/p341-lib.test.mjs
export const fmtMem = (mb) => (mb == null ? '?' : mb >= 1024 ? `${(mb / 1024).toFixed(1)}GB` : `${Math.round(mb)}MB`);
export const fmtMin = (ms) => Math.max(1, Math.round((ms || 0) / 60000));

// 자원 표본에서 그 세션의 guard | null
export function guardOf(resources, sessionId) {
  const r = resources && resources.sessions ? resources.sessions.find((x) => x.sessionId === sessionId) : null;
  return r && r.guard ? r.guard : null;
}
export function rowOf(resources, sessionId) { return resources && resources.sessions ? resources.sessions.find((x) => x.sessionId === sessionId) || null : null; }

// 배지 조각: [{ key, vars }] (사전 열쇠 guard.badge.*). 멈춘 세션은 paused 하나
export function badgeParts(g) {
  if (!g) return [];
  if (g.paused) return [{ key: 'guard.badge.paused', vars: {} }];
  const out = [];
  for (const r of g.reasons || []) {
    if (r.type === 'mem' && !(g.reasons || []).some((x) => x.type === 'grow')) out.push({ key: 'guard.badge.mem', vars: { mem: fmtMem(r.memMB) } });
    else if (r.type === 'grow') out.push({ key: 'guard.badge.grow', vars: { mem: fmtMem(r.toMB) } });
  }
  return out;
}
// 카드의 보기. card: 폭주 카드, o: { canPause, paused, sleepable, top(지금 값이 있으면) } → ['kill' | 'pause' | 'resume' | 'sleep' | 'mute']
// 가장 무거운 것이 에이전트 본체·패널 뿌리면 끄기를 빼고 재우기를 권한다(recommend)
// 턴은 끝났고 뒤 일만 도는 세션(bgOnly)은 판의 절전 규칙이 막는다(잠재우면 뒤 일이 함께 끝난다): 재우기를 빼고 끄기를 권한다(bgBlock)
export function guardActions(card, o = {}) {
  const g = (card && card.guard) || {};
  const top = o.top || g.top || null;
  const paused = !!(o.paused ?? g.paused);
  const bgOnly = !!(o.bgOnly ?? g.bgOnly);
  const sleepable = o.sleepable !== false && !bgOnly;
  const acts = [];
  if (top && !top.agent && !paused) acts.push('kill');
  if (paused) acts.push('resume'); else if (o.canPause) acts.push('pause');
  if (sleepable) acts.push('sleep');
  if (!paused) acts.push('mute');
  return { acts, recommend: top && top.agent && sleepable ? 'sleep' : bgOnly && top && !top.agent && !paused ? 'kill' : null, bgBlock: bgOnly && o.sleepable !== false };
}
// 카드 머리 글 조각(사전 열쇠 guard.why.*)
export function whyParts(g) {
  return (g && g.reasons ? g.reasons : []).filter((r) => r.type === 'mem' || r.type === 'grow').map((r) => (r.type === 'mem' ? { key: 'guard.why.mem', vars: { mem: fmtMem(r.memMB) } } : { key: 'guard.why.grow', vars: { from: fmtMem(r.fromMB), to: fmtMem(r.toMB), min: fmtMin(r.ms) } }));
}
// P392: PC 전체 CPU 100% 판 카드인가(세션 ID '@pc', backend resource-guard.mjs PC_SID)
export const PC_SID = '@pc';
export const isPcCard = (d) => !!d && d.kind === 'guard' && !isLaneCard(d) && (d.sessionId === PC_SID || (d.guard && d.guard.scope === 'pc'));
// P502: 목표 레인 카드(backend P501: 레인이 멈췄거나 관리자를 잃음, 세션 ID '@lane', guard { scope: 'lane', planId, no, name, why, open, at }).
//   세션·자원 카드도 PC 카드도 아니다: 머리는 레인 이름(가기 단추 없음), 몸통은 "레인 열기"와 무시뿐(guard.act를 부르지 않는다). 카드를 그리는 곳은 이것부터 가른다
export const isLaneCard = (d) => !!d && d.kind === 'guard' && !!d.guard && d.guard.scope === 'lane';
export const LANE_WHYS = ['no_progress', 'cap', 'orphan', 'weakened']; // P505: weakened = 관리자가 계약을 약하게 바꿈(바뀐 것과 까닭 목록)
// 레인 카드에 보일 값 → { planId, no, name, why, changes }. changes(P505 약해진 계약): [{ what, text, why }](모르는 꼴은 뺀다, 없으면 빈 배열)
export function laneCardView(d) {
  const g = (d && d.guard) || {};
  const changes = Array.isArray(g.changes) ? g.changes.filter((c) => c && (c.text || c.what)).map((c) => ({ what: String(c.what || ''), text: c.text ? String(c.text) : '', why: c.why ? String(c.why) : '' })) : [];
  return { planId: g.planId ?? null, no: g.no ?? '?', name: g.name || '?', why: LANE_WHYS.includes(g.why) ? g.why : 'no_progress', changes, n: changes.length };
}
// P505: 합의 카드(관리자 세션의 결정 카드에 lane { planId, kind: 'agree' }가 붙은 것) → planId | null
export const agreeLaneOf = (d) => (d && d.lane && d.lane.kind === 'agree' && d.lane.planId != null ? d.lane.planId : null);
// P392: 기본 우선순위(Windows base priority) → 사전 열쇠 p392.prio.*
export function prioKey(p) { const n = Number(p); return `p392.prio.${p == null || !Number.isFinite(n) ? 'unknown' : n <= 4 ? 'low' : n <= 7 ? 'below' : n <= 9 ? 'normal' : n <= 12 ? 'above' : n <= 15 ? 'high' : 'realtime'}`; }
// P392: PC 카드에 보일 값. card: PC 카드, live: 자원 표본의 pcCpu(지금 이어지는 중이면) | null, sysPct: 지금 PC 전체 CPU → { min, pct, top, eased, go(가장 많이 쓰는 판 세션) }. 순수 함수
export function pcView(card, live = null, sysPct = null) {
  const g = (card && card.guard) || {};
  const on = live && live.since != null;
  const top = (live && live.top && live.top.length ? live.top : g.top) || [];
  const ms = on ? live.ms : g.ms;
  const pct = sysPct != null ? sysPct : live && live.pct != null ? live.pct : g.pct;
  const go = top.find((t) => t && t.sessionId) || null;
  return { min: fmtMin(ms), pct: pct == null ? '?' : Math.round(pct), top, eased: !on && sysPct != null, go: go ? { sessionId: go.sessionId, name: go.session } : null };
}
// 지금 값의 가장 무거운 프로세스(같은 PID면 지금 표본의 값, 아니면 카드의 값)
export function liveTop(card, row) {
  const g = (card && card.guard) || {};
  const t = g.top || null;
  if (!t || !row) return t;
  const cpu = row.topCpu && Number(row.topCpu.pid) === Number(t.pid) ? row.topCpu : null;
  const mem = row.topMem && Number(row.topMem.pid) === Number(t.pid) ? row.topMem : null;
  const now = cpu || mem;
  return now ? { ...t, cpuPct: now.cpuPct, memMB: now.memMB } : t;
}

// P348: 메모리 알약 펼침의 세션 목록 차례. 폭주 의심 → 무거움 → 나머지, 그 안에서 CPU 큰 순, 메모리 큰 순, 이름.
//   잰 메모리가 없거나 잠든 세션은 뺀다(잠든 세션은 리포 묶음의 잠든 줄로). rows: 자원 표본 줄, sessions: Map(판의 세션). 순수 함수
const RANK = { suspect: 0, heavy: 1 };
export function resOrder(rows, sessions = new Map()) {
  const live = (rows || []).filter((x) => x && x.memMB > 0 && !((sessions.get(x.sessionId) || {}).state === 'sleeping'));
  const rank = (x) => (x.guard ? RANK[x.guard.kind] ?? 1 : 2);
  const n = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : -1);
  return live.slice().sort((a, b) => rank(a) - rank(b) || n(b.cpuPct) - n(a.cpuPct) || n(b.memMB) - n(a.memMB) || String(a.name).localeCompare(String(b.name)));
}
