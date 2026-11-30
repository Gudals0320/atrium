// P306: 목표·마일스톤 레인의 창 쪽 셈(판 쪽 backend/src/plan-board.mjs, API plan.list | plan.get | plan.op | plan.owner | plan.status | plan.log, 이벤트 plan.changed).
// - 레인: { planId, wsKey, workspace, no, name, status(active|paused|done|archived), rev, summary, owner: { sessionId, name, open } | null, updatedAt, updatedBy, userItems, doc? }.
//   plan.list는 문서 없이 요약과 userItems(진행 중 레인의 focus 사용자 항목)를, plan.changed·plan.get은 문서까지 준다(문서가 있으면 요약·항목을 여기서 다시 센다).
// - 영역 머리 칩: 레인마다 "수집 M2 3/7"(사용자 항목이 남으면 청록 점, focus 마일스톤이 모두 체크면 녹색 테두리). 보관 레인은 칩에 없고 판의 탭에만,
//   멈춤·끝 레인은 흐리게. 칩이 CHIPS_MAX보다 많으면 "레인 n" 하나로 접고 누르면 목록.
// - 할 일 목록의 가상 "실행" 카드: 진행 중 레인마다 focus 마일스톤의 사용자 항목(체크 안 됨, 미루지 않음)을 레인당 CARDS_PER_LANE장, 넘치면 "n개 더" 한 줄.
//   판의 decisions 표에 줄이 없다(체크 상태의 원본은 레인 하나). 했음 = plan.op check(via foryou), 미루기 = plan.op snooze.
// - P502: 레인 보기의 일 칸(P500 work·reopened: 항목마다 맡긴 일의 상태)과 깨우기 칸(P501 drive: 판이 관리자를 깨우나, stalled: { since, why } 판이 본 멈춤)을 잇는다.
//   칸이 없는 줄(plan.list brief는 work를 세지 않는다)은 같은 레인의 앞 값을 이어 두고, 그것도 없으면 칸이 없다(undefined: 옛 판이면 화면이 그대로).
import { planSummary, focusUserItems } from '../../../../backend/src/plan.mjs';

export const CHIPS_MAX = 3;
export const CARDS_PER_LANE = 2;
export const LANE_STATUSES = ['active', 'paused', 'done', 'archived'];

// 판이 준 레인(목록 줄·이벤트) → 창이 쓰는 꼴. old: 같은 레인의 앞 값(문서를 이어 둔다)
// P502: fresh(다시 붙음)면 문서는 지금처럼 같은 rev일 때 잇고(열린 목표 판의 몸통이 내려가지 않게), 일 칸(work·reopened)만 잇지 않는다
//   (목록 줄에는 일 칸이 없고 다시 붙기 전 값은 낡았을 수 있다. drive·stalled는 목록 줄이 준다). 열린 판은 plan.get으로 다시 읽는다(store.js loadPlans)
export function laneOf(raw, old = null, now = Date.now(), { fresh = false } = {}) {
  if (!raw || raw.planId == null) return null;
  if (fresh && old) old = { ...old, work: undefined, reopened: undefined };
  const doc = raw.doc || (old && old.rev === raw.rev ? old.doc : null) || null;
  const status = LANE_STATUSES.includes(raw.status) ? raw.status : 'active';
  const summary = doc ? planSummary(doc, now) : raw.summary || null;
  const userItems = doc ? (status === 'active' ? focusUserItems(doc, now) : []) : Array.isArray(raw.userItems) ? raw.userItems : old && old.rev === raw.rev ? old.userItems : [];
  return { planId: raw.planId, wsKey: raw.wsKey, workspace: raw.workspace || raw.wsKey, no: Number(raw.no) || 0, name: String(raw.name || '?'), status, rev: Number(raw.rev) || 0,
    summary, owner: raw.owner || null, updatedAt: raw.updatedAt || raw.at || null, updatedBy: raw.updatedBy || raw.by || null, userItems, doc,
    work: keepOf(raw, old, 'work'), reopened: keepOf(raw, old, 'reopened'), drive: keepOf(raw, old, 'drive'), stalled: keepOf(raw, old, 'stalled') };
}
// P502: 줄에 칸이 있으면 그 값(null 포함), 없으면 같은 레인의 앞 값
const keepOf = (raw, old, k) => (raw[k] !== undefined ? raw[k] : old && old.planId === raw.planId ? old[k] : undefined);
export const byNo = (a, b) => a.no - b.no;
// 워크스페이스의 레인(번호 차례). all이면 보관도
export function wsLanes(lanes, wsKey, { all = false } = {}) {
  return [...(lanes || [])].filter((l) => l && l.wsKey === wsKey && (all || l.status !== 'archived')).sort(byNo);
}
// 칩 하나의 셈
export function chipOf(l) {
  const f = l.summary && l.summary.focus;
  const c = { planId: l.planId, name: l.name, status: l.status, code: f ? f.code : null, done: f ? f.done : 0, total: f ? f.total : 0, userLeft: f ? f.userLeft : 0,
    allChecked: !!(f && f.allChecked), dim: l.status !== 'active' };
  const s = stallOf(l); if (s) c.stall = s; // P502: 멈춘 레인만 칸이 붙는다(옛 판·멈추지 않은 레인의 칩은 그대로)
  if (l.drive === true && ownerGone(l)) c.gone = true; // P502: 깨우기를 켰는데 열린 관리자가 없는 레인(아무것도 움직이지 못한다)
  return c;
}
export const chipText = (c) => (c.code ? `${c.name} ${c.code} ${c.done}/${c.total}` : c.name);
// 영역 머리 칩들 → { chips, folded, n, userLeft, allChecked }
export function regionChips(lanes, wsKey, max = CHIPS_MAX) {
  const ls = wsLanes(lanes, wsKey).sort((a, b) => (a.status === 'active' ? 0 : 1) - (b.status === 'active' ? 0 : 1) || byNo(a, b));
  const chips = ls.map(chipOf);
  const userLeft = chips.filter((c) => !c.dim).reduce((s, c) => s + c.userLeft, 0);
  const r = { chips, folded: chips.length > max, n: chips.length, userLeft, allChecked: chips.some((c) => !c.dim && c.allChecked) };
  const stalled = chips.filter((c) => c.stall).length; if (stalled) r.stalled = stalled; // P502: 접힌 칩의 멈춤 수
  const gone = chips.filter((c) => c.gone).length; if (gone) r.gone = gone; // P502: 접힌 칩의 관리자 없음 수(멈춤과 따로 센다)
  return r;
}
// 세션이 관리하는 레인(보관 아닌 것)
export function managerLanes(lanes, sessionId) {
  if (!sessionId) return [];
  return [...(lanes || [])].filter((l) => l && l.owner && l.owner.sessionId === sessionId && l.status !== 'archived').sort(byNo);
}
// 할 일 목록의 가상 카드 → { cards, more, total }. total은 알약에 세는 수(미루지 않은 사용자 항목 모두)
export function planCards(lanes, now = Date.now(), per = CARDS_PER_LANE) {
  const cards = [], more = [];
  let total = 0;
  const ls = [...(lanes || [])].filter((l) => l && l.status === 'active').sort((a, b) => String(a.workspace).localeCompare(String(b.workspace)) || byNo(a, b));
  for (const l of ls) {
    const items = (l.userItems || []).filter((x) => !x.done && !(x.snoozeUntil && x.snoozeUntil > now));
    total += items.length;
    items.slice(0, per).forEach((x) => cards.push({ key: `plan:${l.planId}:${x.id}`, source: 'plan', planId: l.planId, lane: l.name, wsKey: l.wsKey, workspace: l.workspace,
      ownerId: l.owner ? l.owner.sessionId : null, ownerName: l.owner ? l.owner.name : null, itemId: x.id, text: x.text, note: x.note || null, ms: x.ms, msTitle: x.msTitle || '' }));
    if (items.length > per) more.push({ planId: l.planId, lane: l.name, wsKey: l.wsKey, workspace: l.workspace, ms: items[0].ms, n: items.length - per });
  }
  return { cards, more, total };
}
// 세션 카드 표식에 더할 수(그 세션이 관리하는 레인의 카드 수)
export function planCountFor(lanes, sessionId, now = Date.now()) {
  let n = 0;
  for (const l of managerLanes(lanes, sessionId)) if (l.status === 'active') n += (l.userItems || []).filter((x) => !x.done && !(x.snoozeUntil && x.snoozeUntil > now)).length;
  return n;
}
// 판의 체크 = 할 일 목록의 했음: 같은 항목 하나(어느 쪽에서 체크해도 같은 plan.op)
export const checkOp = (itemId, on = true) => ({ op: on ? 'check' : 'uncheck', ids: [itemId] });
export const snoozeOp = (itemId, until) => ({ op: 'snooze', id: itemId, until });
// 측정값 막대(둘 다 숫자일 때만): 지금이 목표 쪽으로 얼마나 왔나(0~1). 목표가 더 작으면(줄이기) 목표/지금
export function metricPct(m) {
  const n = parseFloat(String(m && m.now != null ? m.now : '').replace(/[^0-9.\-]/g, ''));
  const t = parseFloat(String(m && m.target != null ? m.target : '').replace(/[^0-9.\-]/g, ''));
  if (!Number.isFinite(n) || !Number.isFinite(t)) return null;
  if (t === n) return 1;
  if (t > n) return t > 0 ? Math.max(0, Math.min(1, n / t)) : null;
  return n > 0 ? Math.max(0, Math.min(1, (t + 1) / (n + 1))) : null;
}
// 판의 마일스톤 계단: 지금 펼칠 마일스톤(고른 것이 없거나 사라졌으면 focus, 그것도 없으면 첫 열린 것)
export function openMs(doc, picked) {
  if (!doc || !doc.milestones || !doc.milestones.length) return null;
  return doc.milestones.find((m) => m.code === picked) || doc.milestones.find((m) => m.code === doc.focus) || doc.milestones.find((m) => m.state !== 'done') || doc.milestones[0];
}

// ---------- P502: 항목의 일 칩, 멈춤, 깨우기 ----------
// 항목의 일 상태(backend lane-work.mjs LANE_STATES) → 칩의 색 갈래: 일하는 중 run(주황), 체크를 기다림 turn(노랑), 문제 bad, 끝남 dim
export const WORK_STATES = ['assigned', 'reported', 'merging', 'merged', 'failed', 'cancelled'];
//   보고됨은 관리자(에이전트)의 체크를 기다리므로 보통 글색(plain). 사용자 항목(who user)이면 체크가 사람 몫이라 내 차례(turn)
const WORK_TONE = { assigned: 'run', merging: 'run', reported: 'plain', failed: 'bad', merged: 'dim', cancelled: 'dim' };
// 항목 줄의 일 칩 → { state, to, more, reopened, tone } | null(일이 없거나 모르는 상태면 칩 없음). x: 레인 문서의 항목
//   일이 여럿이면 가장 나중 일(판이 고른 state·to)과 나머지 수(more). 체크된 항목의 보고됨·합침은 끝난 것으로 흐리게
export function workChip(lane, x) {
  const w = lane && lane.work && x ? lane.work[x.id] : null;
  if (!w || !WORK_STATES.includes(w.state)) return null;
  const n = Array.isArray(w.units) && w.units.length ? w.units.length : 1;
  const tone = x.done && (w.state === 'reported' || w.state === 'merged') ? 'dim' : w.state === 'reported' && x.who === 'user' ? 'turn' : WORK_TONE[w.state];
  const units = (Array.isArray(w.units) && w.units.length ? [...w.units] : [{ unitId: w.unitId, to: w.to, state: w.state, at: w.at }]).sort((a, b) => (b.at || 0) - (a.at || 0)); // 최근 것부터(칩 title)
  return { state: w.state, to: w.to || '?', more: n - 1, reopened: Number(w.reopened) || 0, tone, units, sessionId: w.sessionId || null };
}
// 칩을 누르면 갈 세션 ID: 일 칸에 세션 ID가 있으면 그것(판에 있을 때만), 없으면 이름으로 찾고 둘 이상이거나 없으면 null(짐작하지 않는다)
//   sessions: 판의 세션들(창 state.sessions의 값). 이름은 판이 보이는 이름(label, 없으면 name)과 주소 name 둘 다 본다
export function sessionFor(sessions, wc) {
  const list = [...(sessions || [])];
  if (wc && wc.sessionId) return list.some((s) => s.sessionId === wc.sessionId) ? wc.sessionId : null;
  if (!wc || !wc.to || wc.to === '?') return null;
  const hit = list.filter((s) => (s.label || s.name) === wc.to || s.name === wc.to);
  return hit.length === 1 ? hit[0].sessionId : null;
}
// 판이 본 멈춤 → { since, why: 'no_progress' | 'cap' } | null
export function stallOf(l) {
  const s = l && l.stalled;
  if (!s || typeof s !== 'object') return null;
  return { since: Number(s.since) || null, why: s.why === 'cap' ? 'cap' : 'no_progress' };
}
// 관리자 없음(owner가 없거나 닫힘). 깨우기를 켠 레인에서만 눈에 띄게 한다
export const ownerGone = (l) => !l || !l.owner || l.owner.open === false;
// 깨우기 스위치를 그리나(판이 drive 칸을 줄 때만)
export const hasDrive = (l) => !!l && typeof l.drive === 'boolean';
// (다시) 붙을 때 plan.list 줄들 → 새 레인 지도(planId → 레인). old: 지금 지도. 같은 rev의 문서는 잇고 일 칸은 버린다(laneOf fresh)
export function reconnectLanes(rows, old = new Map(), now = Date.now()) {
  const m = new Map();
  for (const raw of rows || []) { const l = laneOf(raw, old.get(raw && raw.planId) || null, now, { fresh: true }); if (l) m.set(l.planId, l); }
  return m;
}
// 일 상태 서명(목표 판이 기록을 다시 읽을 때): 항목마다 일 수와 상태. 같은 상태면 같은 문자열
export function workSigOf(work) {
  if (!work || typeof work !== 'object') return '';
  return Object.keys(work).sort().map((k) => { const w = work[k] || {}; return k + ':' + (Array.isArray(w.units) ? w.units.map((u) => u.unitId + '=' + u.state).join(',') : w.state); }).join('|');
}
