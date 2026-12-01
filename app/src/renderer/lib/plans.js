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
  // P505: 사람 몫 기준(focus 마일스톤의 who=user·state=open). 문서가 있으면 여기서, 없으면 목록 줄의 userCriteria(P503), 그것도 없으면 같은 rev의 앞 값
  const userCriteria = doc ? (status === 'active' ? focusUserCriteria(doc, now) : []) : Array.isArray(raw.userCriteria) ? raw.userCriteria : old && old.rev === raw.rev && old.userCriteria ? old.userCriteria : [];
  return { planId: raw.planId, wsKey: raw.wsKey, workspace: raw.workspace || raw.wsKey, no: Number(raw.no) || 0, name: String(raw.name || '?'), status, rev: Number(raw.rev) || 0,
    summary, owner: raw.owner || null, updatedAt: raw.updatedAt || raw.at || null, updatedBy: raw.updatedBy || raw.by || null, userItems, userCriteria, doc,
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
    const crits = userCritsLeft(l, now); // P505: 사람 몫 기준이 같은 자리·같은 수 규칙으로 앞에 선다(기준이 없는 레인은 지금과 같다)
    const all = [...crits.map((x) => ({ x, crit: true })), ...items.map((x) => ({ x, crit: false }))];
    total += all.length;
    all.slice(0, per).forEach(({ x, crit }) => cards.push(crit
      ? { key: `crit:${l.planId}:${x.id}`, source: 'crit', planId: l.planId, lane: l.name, wsKey: l.wsKey, workspace: l.workspace,
        ownerId: l.owner ? l.owner.sessionId : null, ownerName: l.owner ? l.owner.name : null, critId: x.id, text: x.text, check: x.check || null, ms: x.ms, msTitle: x.msTitle || '',
        note: (x.ready && x.ready.note) || x.note || null, evidence: Array.isArray(x.evidence) ? x.evidence : [] } // P508: 요청 글(ready.note)·근거
      : { key: `plan:${l.planId}:${x.id}`, source: 'plan', planId: l.planId, lane: l.name, wsKey: l.wsKey, workspace: l.workspace,
        ownerId: l.owner ? l.owner.sessionId : null, ownerName: l.owner ? l.owner.name : null, itemId: x.id, text: x.text, note: x.note || null, ms: x.ms, msTitle: x.msTitle || '' }));
    if (all.length > per) { const m = { planId: l.planId, lane: l.name, wsKey: l.wsKey, workspace: l.workspace, ms: all[0].x.ms, n: all.length - per }; if (crits.length) m.crits = true; more.push(m); }
  }
  return { cards, more, total };
}
// 세션 카드 표식에 더할 수(그 세션이 관리하는 레인의 카드 수)
export function planCountFor(lanes, sessionId, now = Date.now()) {
  let n = 0;
  for (const l of managerLanes(lanes, sessionId)) if (l.status === 'active') n += (l.userItems || []).filter((x) => !x.done && !(x.snoozeUntil && x.snoozeUntil > now)).length + userCritsLeft(l, now).length; // P505: 사람 몫 기준도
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
export const WORK_STATES = ['assigned', 'reported', 'merging', 'merged', 'failed', 'cancelled', 'fixing', 'held']; // P508: 고치는 중·결정 기다림. P510: 검증 봇을 걷어 확인 중(checking)은 없다(고치는 중·결정 기다림은 판의 병합 일에서 센다)
//   보고됨은 관리자(에이전트)의 체크를 기다리므로 보통 글색(plain). 사용자 항목(who user)이면 체크가 사람 몫이라 내 차례(turn)
//   P508: 확인 중·고치는 중은 병합 중과 같은 차분한 표시(run), 결정 기다림은 관리자가 움직일 것이라 사람 차례 색이 아닌 held(문제 색 테두리만, 실패보다 한 단계 낮게)
const WORK_TONE = { assigned: 'run', merging: 'run', reported: 'plain', failed: 'bad', merged: 'dim', cancelled: 'dim', checking: 'run', fixing: 'run', held: 'held' };
// 항목 줄의 일 칩 → { state, to, more, reopened, tone } | null(일이 없거나 모르는 상태면 칩 없음). x: 레인 문서의 항목
//   일이 여럿이면 가장 나중 일(판이 고른 state·to)과 나머지 수(more). 체크된 항목의 보고됨·합침은 끝난 것으로 흐리게
export function workChip(lane, x) {
  const w = lane && lane.work && x ? lane.work[x.id] : null;
  if (!w || !WORK_STATES.includes(w.state)) return null;
  const n = Array.isArray(w.units) && w.units.length ? w.units.length : 1;
  const tone = x.done && (w.state === 'reported' || w.state === 'merged') ? 'dim' : w.state === 'reported' && x.who === 'user' ? 'turn' : WORK_TONE[w.state];
  const units = (Array.isArray(w.units) && w.units.length ? [...w.units] : [{ unitId: w.unitId, to: w.to, state: w.state, at: w.at }]).sort((a, b) => (b.at || 0) - (a.at || 0)); // 최근 것부터(칩 title)
  const out = { state: w.state, to: w.to || '?', more: n - 1, reopened: Number(w.reopened) || 0, tone, units, sessionId: w.sessionId || null };
  const ck = checkRoundOf(w); if (ck) out.check = ck; // P508: 확인이 걸린 일만 칸이 붙는다(옛 판·확인 없는 일의 칩은 그대로)
  return out;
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
//   P505: 기록 수(logSeq)는 잇되, 열린 목표 판의 레인(openId)만 한 번 올린다: 끊긴 동안 rev 없이 쓰인 줄(일 줄·보드가 깨운 줄)을 그 판이 한 번 다시 읽는다
export function reconnectLanes(rows, old = new Map(), now = Date.now(), { openId = null } = {}) {
  const m = new Map();
  for (const raw of rows || []) {
    const o = old.get(raw && raw.planId) || null; const l = laneOf(raw, o, now, { fresh: true }); if (!l) continue;
    const n = (o && Number(o.logSeq)) || 0;
    if (n || (openId != null && l.planId === openId)) l.logSeq = n + (openId != null && l.planId === openId ? 1 : 0);
    m.set(l.planId, l);
  }
  return m;
}

// ---------- P505: 레인 계약(하지 않는 것·제약·가정·끝내는 때·합의)과 마일스톤 기준 ----------
// 칸(P503과의 약속): doc.bounds [{ id, kind: out|must|assumed, text, why, vetoed: null | { at, note } }], doc.stop 글 | null, doc.agreed null | { at, by, rev },
//   doc.milestones[].criteria [{ id, text, check, who: head|user, state: open|pass|fail|blocked, evidence [{ kind: file|unit, ref, note }], by, at, self, note, snoozeUntil? }].
//   칸이 없으면 빈 것으로 읽고 아무것도 그리지 않는다(옛 레인은 지금 화면 그대로).
export const BOUND_KINDS = ['out', 'must', 'assumed'];
export const CRIT_STATES = ['open', 'pass', 'fail', 'blocked'];
// 계약 덩이 → { groups: [{ kind, rows }](줄이 있는 갈래만, out·must·assumed 차례), stop, agreed } | null(칸이 하나도 없으면)
export function contractOf(doc) {
  if (!doc) return null;
  const bounds = Array.isArray(doc.bounds) ? doc.bounds.filter((b) => b && BOUND_KINDS.includes(b.kind) && b.text) : [];
  const stop = typeof doc.stop === 'string' && doc.stop.trim() ? doc.stop : null;
  const agreed = doc.agreed && typeof doc.agreed === 'object' ? doc.agreed : null;
  if (!bounds.length && !stop && !agreed) return null;
  const groups = BOUND_KINDS.map((kind) => ({ kind, rows: bounds.filter((b) => b.kind === kind) })).filter((g) => g.rows.length);
  return { groups, stop, agreed };
}
// 마일스톤의 기준(모르는 상태는 open으로 읽는다)
export function critsOf(m) {
  return m && Array.isArray(m.criteria) ? m.criteria.filter((c) => c && c.id && c.text).map((c) => (CRIT_STATES.includes(c.state) ? c : { ...c, state: 'open' })) : [];
}
// 마일스톤 기준 셈 → { total, pass, fail, blocked, open } | null(기준이 없으면: 머리에 "기준 p/n"을 그리지 않는다)
export function critCount(m) {
  const cs = critsOf(m);
  if (!cs.length) return null;
  const n = { total: cs.length, pass: 0, fail: 0, blocked: 0, open: 0 };
  for (const c of cs) n[c.state]++;
  return n;
}
// 끝내기 전에 보일 통과 안 된 기준(없으면 빈 배열: 지금처럼 바로 끝낸다)
export const critsLeft = (m) => critsOf(m).filter((c) => c.state !== 'pass');
// P508: 관리자가 확인을 요청했나(P507 기준 칸 ready { at, by, note }). 칸이 없으면(옛 판) 요청 전으로 읽는다: 옛 판과 새 창이 만나면 단추가 없다
export const critReady = (c) => !!c && !!c.ready && typeof c.ready === 'object';
// 사람이 됐다/안 됐다를 누를 수 있는 기준(사람 몫이고 열림이고 P508: 확인 요청이 왔다)
export const critAsksUser = (c) => !!c && c.who === 'user' && (c.state || 'open') === 'open' && critReady(c);
// P508: 사람 몫 열린 기준인데 아직 요청이 오지 않았다("요청 전": 흐린 글, 단추·사람 차례 색 없음)
export const critBeforeAsk = (c) => !!c && c.who === 'user' && (c.state || 'open') === 'open' && !critReady(c);
// 할 일 후보: focus 마일스톤의 사람 몫 열린 기준(backend focusUserItems와 같은 꼴: ms·msTitle·snoozed)
export function focusUserCriteria(doc, now = Date.now()) {
  const m = doc && doc.focus && Array.isArray(doc.milestones) ? doc.milestones.find((x) => x.code === doc.focus) : null;
  if (!m || m.state === 'done') return [];
  return critsOf(m).filter(critAsksUser).map((c) => ({ id: c.id, text: c.text, check: c.check || null, ms: m.code, msTitle: m.title, snoozeUntil: c.snoozeUntil || null, snoozed: !!(c.snoozeUntil && c.snoozeUntil > now),
    ready: c.ready, note: c.ready.note || null, evidence: Array.isArray(c.evidence) ? c.evidence : [] })); // P508: 요청 글·근거(카드가 보인다)
}
// 레인의 미루지 않은 사람 몫 기준. 목록 줄(P503)은 snoozed(참/거짓 또는 때)나 snoozeUntil을 준다
//   P508: 줄에 ready가 있는 것만(P507은 요청 온 것만 싣고 줄마다 ready·evidence를 더한다. ready 없는 옛 판 줄은 요청 전 = 세지 않는다)
export function userCritsLeft(l, now = Date.now()) {
  return (l && Array.isArray(l.userCriteria) ? l.userCriteria : []).filter((c) => c && c.id && critReady(c) && !(c.snoozeUntil && c.snoozeUntil > now) && !(typeof c.snoozed === 'number' ? c.snoozed > now : c.snoozed === true && !c.snoozeUntil));
}
// 사람용 연산(plan.op)
export const vetoOp = (id, note) => ({ op: 'boundVeto', id, ...(note && note.trim() ? { note: note.trim() } : {}) });
export const unvetoOp = (id) => ({ op: 'boundUnveto', id });
export const critCheckOp = (id, ok, note) => ({ op: 'critCheck', id, ok: !!ok, ...(!ok && note && note.trim() ? { note: note.trim() } : {}) });
export const msDoneOp = (code, confirm = false) => ({ op: 'msDone', code, ...(confirm ? { confirm: true } : {}) });
// 판이 끝내기를 거절했나(통과 안 된 기준). 오류(code)든 답(error)이든
export const isCritsOpen = (e) => !!e && (e.code === 'criteria_open' || e.error === 'criteria_open' || (e.result && e.result.error === 'criteria_open'));
// 근거 하나를 누르면 갈 곳 → { act: 'session', sessionId } | { act: 'record', unitId, file } | { act: 'path', path } | { act: null }(흐린 단추)
//   unit: 레인 일 칸(work.units)에 그 일이 있으면 그 세션(sessionFor 규칙), 아니면 그 일의 기록을 가진 세션 요약(records.unitId)의 기록 보기.
//   file: .atrium/records/<이름>-<일>/<파일>이면 기록 보기(records.read), 아니면 워크스페이스 뿌리 기준 PC에서 열기(창 main의 P393 검사가 막을 것은 막는다).
//   root: 레인 워크스페이스의 뿌리(없으면 상대 경로는 열지 않는다), canOpen: PC 창인가(window.mt.pathOpen)
//   kinds: 경로 → 'file' | 'dir' | null(창 main pathStat, 마일스톤을 펼칠 때 한 번). 주면 아직 모르거나(kinds null) 없는 경로는 흐린 단추(누르면 오류가 나는 단추를 만들지 않는다)
export function evidenceTarget(ev, { lane = null, sessions = [], root = null, canOpen = false, kinds } = {}) {
  if (!ev || !ev.ref) return { act: null };
  const ref = String(ev.ref);
  const list = [...(sessions || [])];
  if (ev.kind === 'unit') {
    for (const w of Object.values((lane && lane.work) || {})) {
      const u = w && Array.isArray(w.units) ? w.units.find((x) => x && x.unitId === ref) : w && w.unitId === ref ? w : null;
      if (u) { const sid = sessionFor(list, { sessionId: u.sessionId || null, to: u.to }); if (sid) return { act: 'session', sessionId: sid }; }
    }
    const s = list.find((x) => x && x.records && x.records.unitId === ref);
    return s ? { act: 'record', unitId: ref, file: null } : { act: null };
  }
  if (ev.kind !== 'file') return { act: null };
  const rec = ref.replace(/\\/g, '/').match(/(?:^|\/)\.atrium\/records\/[^/]+-([A-Za-z0-9_]+)\/([^/]+)$/);
  if (rec) return { act: 'record', unitId: rec[1], file: rec[2] };
  if (!canOpen) return { act: null };
  const abs = /^[A-Za-z]:[\\/]|^[\\/]{2}/.test(ref) ? ref : root ? String(root).replace(/[\\/]+$/, '') + '\\' + ref.replace(/^\.?[\\/]+/, '').replace(/\//g, '\\') : null;
  if (!abs) return { act: null };
  if (kinds === undefined) return { act: 'path', path: abs };
  if (kinds === null) return { act: null, pending: true, path: abs };
  return kinds[abs] === 'file' || kinds[abs] === 'dir' ? { act: 'path', path: abs } : { act: null, missing: true, path: abs };
}
// 마일스톤 기준들의 근거 가운데 PC에서 열 경로(pathStat에 한 번에 물을 것, 겹침 없이 차례대로)
export function evidencePaths(crits, o = {}) {
  const out = [];
  for (const c of crits || []) for (const ev of (c && c.evidence) || []) { const t = evidenceTarget(ev, { ...o, kinds: undefined }); if (t.act === 'path' && !out.includes(t.path)) out.push(t.path); }
  return out;
}
// 근거 칩 글: 파일은 이름만, 일은 ID
export const evidenceLabel = (ev) => (ev && ev.ref ? (ev.kind === 'file' ? String(ev.ref).split(/[\\/]/).pop() : String(ev.ref)) : '?');
// 열린 목표 판의 바뀜 기록을 다시 읽을 때(P505): plan.changed 이벤트가 changes를 실어 오면 한 번 센다(rev를 올리지 않는 일 줄·보드가 깨운 줄도).
//   이벤트가 아닌 답(plan.get·plan.op)은 세지 않는다: 다시 읽은 답이 다시 읽기를 부르지 않는다
export function logSeqOf(old, ev, { event = false } = {}) {
  const n = (old && Number(old.logSeq)) || 0;
  return event && ev && Array.isArray(ev.changes) && ev.changes.length ? n + 1 : n;
}
// 바뀜 기록 줄을 누가 썼나 → 'board'(보드가 깨움·재촉함 같은 판의 줄) | 'agent' | 'user'
export const logWho = (r) => (r && r.by === 'board' ? 'board' : r && r.via === 'agent' ? 'agent' : 'user');

// ---------- P508: 확인 횟수, 목표 판에서 합의하기, 한 번 더 묻기 ----------
// 일 칸의 확인 횟수(P506: 확인이 걸린 일의 work 줄에 check { round, rounds }) → { round, rounds } | null
export function checkRoundOf(w) {
  const c = w && w.check;
  if (!c || typeof c !== 'object') return null;
  const round = Number(c.round), rounds = Number(c.rounds);
  return Number.isInteger(round) && round > 0 && Number.isInteger(rounds) && rounds > 0 ? { round, rounds } : null;
}
// 합의 카드의 "합의" 보기(판 lane-contract.mjs AGREE_OPTIONS: 판 언어에 따라 '합의' | 'Agree'). 판 쪽 모듈은 node를 읽어 창에서 가져오지 않는다
export const AGREE_ANSWERS = ['합의', 'Agree'];
// 그 레인의 열린 합의 카드(관리자가 plan propose로 물은 결정 카드: lane { planId, kind: 'agree' }). 여럿이면 가장 나중 것. 없으면 null
export function agreeCardFor(decisions, planId) {
  if (planId == null) return null;
  const hit = (decisions || []).filter((d) => d && d.lane && d.lane.kind === 'agree' && d.lane.planId === planId && Array.isArray(d.options) && d.options.some((o) => AGREE_ANSWERS.includes(o)));
  return hit.length ? hit.sort((a, b) => (b.createdAt || b.at || 0) - (a.createdAt || a.at || 0))[0] : null;
}
// 카드에서 고를 "합의" 보기(카드 보기 글 그대로 보낸다: 할 일 카드의 보기 단추와 같은 답)
export const agreeAnswerOf = (d) => (d && Array.isArray(d.options) ? d.options.find((o) => AGREE_ANSWERS.includes(o)) || null : null);
// 무엇에 합의하나: 하지 않는 것·지킬 것·가정(거부한 가정 수)·끝내는 때·지금 마일스톤 기준 수(상태와 무관) → 한 줄 확인의 값
export function agreeSummary(doc) {
  const bounds = doc && Array.isArray(doc.bounds) ? doc.bounds.filter((b) => b && BOUND_KINDS.includes(b.kind) && b.text) : [];
  const n = (k) => bounds.filter((b) => b.kind === k).length;
  const m = doc && doc.focus && Array.isArray(doc.milestones) ? doc.milestones.find((x) => x.code === doc.focus) : null;
  return { out: n('out'), must: n('must'), assumed: n('assumed'), vetoed: bounds.filter((b) => b.kind === 'assumed' && b.vetoed).length,
    stop: !!(doc && typeof doc.stop === 'string' && doc.stop.trim()), ms: m ? m.code : null, crits: m ? critsOf(m).length : 0 };
}
// 한 번 더 묻는 단추가 막 나타났을 때 그 자리 두 번 누름이 확인으로 이어지지 않게, 나타난 뒤 이만큼은 누름을 받지 않는다(ms)
export const CONFIRM_GUARD_MS = 400;
export const confirmArmed = (shownAt, now = Date.now()) => Number.isFinite(shownAt) && now - shownAt >= CONFIRM_GUARD_MS;
// 한 번 더 묻는 상태는 그 대상에 묶는다(검토 A1): 대상이 바뀌면(다른 레인의 같은 기준 ID, 다시 온 확인 요청, 다시 물은 합의 카드) 묻지 않은 것으로 본다
//   기준: 레인·기준 ID·요청 시각(ready.at), 요청이 없으면 null. 합의: 레인·카드 ID
export const critAskKey = (planId, c) => (planId != null && critReady(c) ? planId + '|' + c.id + '|' + (c.ready.at ?? '') : null);
export const agreeAskKey = (planId, card) => (planId != null && card && card.id != null ? planId + '|' + card.id : null);
// 묻는 상태 { key, at } → 지금 대상(key)과 같으면 나타난 때, 아니면 null(묻지 않음)
export const askedAt = (st, key) => (st && key != null && st.key === key ? st.at : null);
