// P500: 레인 항목 ↔ 일 단위 이음(레인 개편 M1.1, 설계 lane-rework s1-skeleton 1·2·4·6·7절). 표는 store-units.mjs unit_lanes.
// - 맡길 때 잇는다: atrium child … --item <ID>…, atrium prompt <이름> "…" --item <ID>…(잠든 하위를 깨우며 맡길 때도). --plan <이름|번호>로 레인을 고르고,
//   빼면 부른 세션이 관리하는 레인이 하나일 때 그것(plan-board.mjs laneFor). 열린 시도에 붙는 이어지는 지시에 주면 그 일에 항목을 더한다.
//   항목이 없거나, 레인을 못 고르거나, 보관 레인이거나, 일이 만들어지지 않는 글(동료·독립·--steer)이면 일을 만들지 않고 거절한다(resolve).
// - 이음은 일 단위 쪽에만 둔다. 레인 문서(JSON)와 그 검증은 바꾸지 않는다. 항목을 지우면 이음은 남지만 보기는 그것을 건너뛰고 기록 줄도 쓰지 않는다.
// - 항목의 일 상태는 늘 일 단위(와 그 합치기 일)에서 센다(저장하지 않는다): 맡김 assigned(열린 일, 줄 선 일 포함) / 보고됨 reported(done ok) /
//   병합 중 merging(합치기 일이 열림) / 병합됨 merged(합치기 일이 판이 git으로 확인한 ok: merger.mjs onMergeDone의 contains === true 갈래만 meta.merged를 쓴다) /
//   실패 failed(done failed, 병합 실패·확인 실패) / 끊김 cancelled(세션이 닫힘·끝남). 일이 여럿이면 가장 나중 일이 항목의 상태다.
// - 바뀔 때마다(touch) 그 레인의 바뀜 기록에 한 줄("M2.3 @p1 보고됨"), 판 이벤트 lane_work { planId, item, unitId, state }, 창에 plan.changed.
//   레인 문서가 바뀌지 않으므로 rev는 그대로다(import --if-rev가 워커의 진행으로 깨지지 않게). 사람의 바뀜이 아니라 관리자 알림(plan-notify)을 부르지 않는다.
//   touch는 대기열·세션 방송·일 넣기(pump)를 부르지 않는다(P369: 갈고리가 일 배정을 다시 부르면 되풀이된다).
// - 기록 줄은 창(Plan.jsx)이 via agent면 "@by"로 보이므로 via 'agent', by = 이은 세션(맡김) 또는 맡은 세션(그 밖). 맡김 줄은 이은 세션이 관리자가 아니면 관리자 아님(manager 0).
// - 체크는 저절로 하지 않는다(관리자와 사람이 한다). done의 꼴도 그대로다(위 세션이 받는 done 글 끝에 레인 한 줄만 붙는다).
import { findItem } from './plan.mjs';
import { shownName } from './session-label.mjs';
import { clip } from './text.mjs';

// P506: 검증 봇(checker.mjs) 상태 셋: checking 확인 중(확인 일이 열림) / fixing 고치는 중(봇이 돌려보낸 일이 열림) / held 결정 기다림(확인이 붙잡힘: 상한·결정 필요·무효)
export const LANE_STATES = ['assigned', 'reported', 'merging', 'merged', 'failed', 'cancelled', 'checking', 'fixing', 'held'];
export const LANE_STATE_TEXT = { assigned: '맡김', reported: '보고됨', merging: '병합 중', merged: '병합됨', failed: '실패', cancelled: '끊김', checking: '확인 중', fixing: '고치는 중', held: '결정 기다림' }; // P501: merged는 창 사전(P313)과 같은 "병합됨"(merger의 첫 줄 "합침 <해시>"와는 따로다)
const err = (code, message, extra = {}) => Object.assign(new Error(message), { code }, extra);
// --item 값들(되풀이, 쉼표·빈칸으로 여럿) → 겹치지 않는 ID 목록
export function itemIds(v) {
  const arr = Array.isArray(v) ? v : v == null ? [] : [v];
  const out = [];
  for (const x of arr.flatMap((s) => String(s ?? '').split(/[\s,]+/))) { const s = x.trim(); if (s && !out.includes(s)) out.push(s); }
  return out;
}
// 일 단위(와 그 합치기 일, P506: 그 확인 일) → 상태
export function unitLaneState(u, mu, cu = null) {
  if (!u) return null;
  if (u.status === 'open') return u.origin === 'check_fix' ? 'fixing' : 'assigned';
  if (u.status === 'failed') return 'failed';
  if (u.status === 'cancelled') return 'cancelled';
  if (cu) { // P506: 확인이 걸린 일(통과·넘김·확인하지 못함이면 아래 병합 상태)
    const c = (cu.meta && cu.meta.check) || {};
    if (cu.status === 'open') return 'checking';
    if (c.held && !c.go) return 'held';
    if (c.verdict === 'fix') return 'fixing';
  }
  if (!mu) return 'reported';
  if (mu.status === 'open') return 'merging';
  if (mu.status === 'done') return mu.meta && mu.meta.merged && mu.meta.merged.contains === true ? 'merged' : 'reported';
  if (mu.status === 'failed') return 'failed';
  return 'reported'; // 합치기 일 취소(merger를 띄우지 못해 부모에게 그대로 보냄)
}

export class LaneWork {
  // b: 백엔드(store, sessions, plans, log). units: WorkUnits(이름)
  constructor(b, units) { this.b = b; this.units = units; }
  store() { return this.b.store; }
  plans() { return this.b.plans || null; }
  nameOf(id) { return this.units ? this.units.nameOf(id) : id; }
  lane(planId) { const r = this.store().getPlan(planId); return r && !r.deletedAt ? r : null; }

  // ---------- 맡길 때 ----------
  // caller의 워크스페이스에서 레인과 항목을 고른다 → { planId, no, name, items: [ID], reopen: { ID: true } }. 못 고르면 오류(일을 만들지 않는다)
  resolve(caller, o = {}) {
    const ids = itemIds(o.items);
    if (!ids.length) throw err('bad_request', '--item에 레인 항목 ID를 준다(예: --item M2.3, 여럿이면 되풀이하거나 쉼표로).');
    const P = this.plans();
    if (!P) throw err('unavailable', '이 보드에는 레인이 없다.');
    if (!caller.workspaceKey) throw err('no_workspace', '이 세션은 보드의 워크스페이스(리포)에 속하지 않아 레인이 없다. --item 없이 맡긴다.');
    const r = P.laneFor(caller, o.plan); // pick_plan·not_found는 그대로(레인 목록이 붙는다)
    if (r.status === 'archived') throw err('lane_archived', '레인 ' + P.laneText(r) + '은 보관됐다. 보관한 레인의 항목에는 맡기지 않는다(atrium plan status ' + r.no + ' active로 되돌리거나 다른 레인을 --plan으로 고른다).');
    const items = []; const missing = []; const reopen = {};
    for (const id of ids) { const f = findItem(r.doc, id); if (!f) missing.push(id); else if (!items.includes(f.item.id)) { items.push(f.item.id); if (f.item.done) reopen[f.item.id] = true; } }
    if (missing.length) {
      const all = r.doc.milestones.flatMap((m) => m.items.map((it) => ({ ...it, open: !it.done && m.state !== 'done' })));
      const list = [...all.filter((x) => x.open), ...all.filter((x) => !x.open)].slice(0, 30).map((x) => x.id + (x.done ? '(체크됨)' : '') + ' ' + clip(String(x.text).replace(/\s+/g, ' '), 40));
      throw err('no_item', '레인 ' + P.laneText(r) + '에 없는 항목이다: ' + missing.join(', ') + '. ' + (list.length ? '있는 항목: ' + list.join(' · ') + (all.length > 30 ? ' 외 ' + (all.length - 30) + '개(atrium plan --all)' : '') : '이 레인에는 아직 항목이 없다: atrium plan item <코드> "<글>"') + '. 일은 만들지 않았다.', { plan: { no: r.no, name: r.name } });
    }
    return { planId: r.planId, no: r.no, name: r.name, items, reopen };
  }
  // 이음 줄만 쓴다 → 새로 이은 항목 ID. 새 일은 WorkUnits.create가 일 단위를 넣는 트랜잭션 안에서 부른다(실패하면 일도 없다)
  addLinks(unit, sel, caller) {
    const st = this.store(); const at = Date.now();
    const by = caller ? shownName(caller) || caller.name : null;
    const added = [];
    for (const id of sel.items) if (st.addUnitLane({ unitId: unit.id, planId: sel.planId, item: id, reopen: !!sel.reopen[id], by, at })) added.push(id);
    // P503: 맡은 세션은 이 레인의 만든 쪽(이 레인의 어떤 기준에도 통과를 못 찍는다. 항목을 나중에 지우거나 옮겨도 남는다)
    if (unit.to && st.addLaneMaker && sel.items.length) st.addLaneMaker(sel.planId, unit.to, at);
    return added;
  }
  // 열린 일에 잇는다(이어지는 지시). 실패하면 던진다(부른 쪽은 글을 넣기 전이다) → 새로 이은 항목 ID
  link(unit, sel, caller) {
    const added = this.addLinks(unit, sel, caller);
    if (added.length) this.touch(unit.id, { linker: caller || null, only: added });
    return added;
  }

  // ---------- 상태 ----------
  stateOf(unitId) {
    const st = this.store();
    const u = st.getUnit(unitId);
    if (!u) return null;
    const mu = u.status === 'done' && st.mergeUnitOf ? st.mergeUnitOf(u.id) : null;
    const cu = u.status === 'done' && this.b.checker && st.checkUnitOf ? st.checkUnitOf(u.id) : null; // P506
    return unitLaneState(u, mu, cu);
  }
  // 일의 상태가 바뀌었을 수 있다: 이음마다 마지막으로 쓴 상태와 다르면 기록 한 줄·이벤트·plan.changed. 실패해도 부른 쪽을 깨지 않는다
  touch(unitId, { linker = null, only = null } = {}) {
    try { return this.touchNow(unitId, { linker, only }); } catch (e) { if (this.b.log) this.b.log('lane work error', e && e.stack); return 0; }
  }
  touchNow(unitId, { linker, only }) {
    const st = this.store();
    const links = st.unitLanes(unitId).filter((l) => !only || only.includes(l.item));
    if (!links.length) return 0;
    const u = st.getUnit(unitId);
    const state = this.stateOf(unitId);
    if (!u || !state) return 0;
    const to = this.nameOf(u.to);
    const byPlan = new Map();
    for (const l of links) {
      if (l.state === state) continue;
      const r = this.lane(l.planId);
      if (!r || !findItem(r.doc, l.item)) continue; // 지운 항목·지운 레인: 기록 줄을 쓰지 않는다
      st.setUnitLaneState(unitId, l.planId, l.item, state);
      if (!byPlan.has(l.planId)) byPlan.set(l.planId, { r, rows: [] });
      byPlan.get(l.planId).rows.push(l);
    }
    const P = this.plans();
    let n = 0;
    for (const { r, rows } of byPlan.values()) {
      const at = Date.now();
      const assigned = state === 'assigned' && linker;
      const lname = assigned ? shownName(linker) || linker.name : null; // 다른 레인 쓰기와 같은 이름(관리자의 "남이 바꾼 것"에서 자기 줄이 빠지게)
      const by = assigned ? lname : to;
      const manager = assigned ? r.owner === linker.sessionId : null;
      const changes = [];
      for (const l of rows) {
        const note = this.b.checker ? this.b.checker.laneNote(u, state, to) : null; // P506: 확인 중·통과 → 병합 중·고칠 것 → @w(확인 1/2)·결정 기다림
        const summary = l.item + ' ' + (note || '@' + to + ' ' + LANE_STATE_TEXT[state] + (assigned ? '(@' + lname + ')' : ''));
        st.addPlanWorkLog(r.planId, r.wsKey, at, r.rev, { op: 'work', ref: l.item, summary, by, via: 'agent', manager });
        try { st.addEvent(u.to || null, 'lane_work', { planId: r.planId, item: l.item, unitId, state }); } catch {}
        changes.push({ op: 'work', ref: l.item, summary });
        n++;
      }
      if (P) P.emit(r, { by, via: 'agent', at, manager, changes });
      // P501: 판이 git으로 확인한 합침은 조용히 일어나므로 켠 레인이면 관리자에게 모은다(보고됨·실패·끊김은 done·멈춤 알림으로 이미 간다)
      if (state === 'merged' && this.b.laneDrive) try { this.b.laneDrive.gatherWork(r, changes.map((c) => ['work:' + c.ref, c.summary])); } catch (e) { if (this.b.log) this.b.log('lane drive gather error', e && e.stack); }
    }
    if (n && this.b.laneDrive) try { this.b.laneDrive.poke(); } catch {} // P501: 서명이 바뀌었을 수 있다(판정은 타이머로 미룬다: P369)
    return n;
  }

  // ---------- 보기 ----------
  // 레인 보기에 붙는 칸 → { work: { <항목 ID>: { state, unitId, to, at, units: [{ unitId, to, state, at, closedAt, reopen }], reopened } }, reopened }
  //   이음 수와 상관없이 질의 세 번(이음, 일들, 합치기 일들)과 세션 이름(세션마다 한 번)으로 센다. 보기는 plan.get·plan.changed·plan show마다 판의 주 스레드에서 돈다
  viewOf(r) {
    const st = this.store();
    const work = {}; let reopened = 0;
    const links = st.planUnitLanes(r.planId);
    if (!links.length) return { work, reopened };
    const units = new Map(st.planLaneUnits(r.planId).map((u) => [u.id, u]));
    const merges = new Map(); for (const mu of st.planLaneMergeUnits(r.planId)) merges.set(mu.source, mu); // 차례가 만든 때라 마지막이 가장 나중 합치기 일(mergeUnitOf와 같다)
    const checks = new Map(); if (this.b.checker && st.planLaneCheckUnits) for (const cu of st.planLaneCheckUnits(r.planId)) checks.set(cu.source, cu); // P506: 확인 일(질의 한 번, 마지막이 가장 나중)
    const names = new Map(); const nameOf = (id) => { if (!names.has(id)) names.set(id, this.nameOf(id)); return names.get(id); };
    for (const l of links) {
      const f = findItem(r.doc, l.item);
      if (!f) continue; // 지운 항목의 이음은 건너뛴다
      const u = units.get(l.unitId);
      if (!u) continue;
      const cu = u.status === 'done' ? checks.get(u.id) || null : null; // P506
      const state = unitLaneState(u, u.status === 'done' ? merges.get(u.id) || null : null, cu);
      const ck = this.b.checker ? this.b.checker.laneCheck(u, cu) : null; // P506: 확인이 걸린 일이면 { round, rounds }
      const w = work[f.item.id] || (work[f.item.id] = { state: null, unitId: null, to: null, sessionId: null, at: 0, units: [], reopened: 0 });
      w.units.push({ unitId: u.id, to: nameOf(u.to), sessionId: u.to || null, state, at: u.createdAt, closedAt: u.closedAt, ...(l.reopen ? { reopen: true } : {}), ...(ck ? { check: ck } : {}) }); // P501: sessionId = 맡은 세션 ID(창의 칩이 이름보다 먼저 쓴다, app lib/plans.js)
      if (l.reopen) { w.reopened++; reopened++; }
    }
    for (const w of Object.values(work)) {
      w.units.sort((a, b) => a.at - b.at);
      const last = w.units[w.units.length - 1];
      Object.assign(w, { state: last.state, unitId: last.unitId, to: last.to, sessionId: last.sessionId, at: last.at });
      if (last.check) w.check = last.check; // P506
    }
    return { work, reopened };
  }
  // 일 머리 첫 줄 끝 "(레인 항목 M2.3)". 이음이 없으면 ''
  headerTail(unitId) {
    const links = this.store().unitLanes(unitId);
    if (!links.length) return '';
    const plans = [...new Set(links.map((l) => l.planId))];
    const one = plans.length === 1;
    const ids = links.map((l) => { if (one) return l.item; const r = this.lane(l.planId); return (r ? '#' + r.no + ' ' : '') + l.item; });
    return '(레인 항목 ' + ids.join(', ') + ')';
  }
  // atrium item의 레인 칸 → [{ planId, no, name, items: [{ id, text, done }] }] | null
  itemView(unitId) {
    const links = this.store().unitLanes(unitId);
    if (!links.length) return null;
    const out = new Map();
    for (const l of links) {
      const r = this.lane(l.planId);
      if (!out.has(l.planId)) out.set(l.planId, { planId: l.planId, no: r ? r.no : null, name: r ? r.name : null, items: [] });
      const f = r ? findItem(r.doc, l.item) : null;
      out.get(l.planId).items.push({ id: f ? f.item.id : l.item, text: f ? f.item.text : null, done: !!(f && f.item.done), gone: !f });
    }
    return [...out.values()];
  }
  // 위 세션이 받는 done 글 끝 줄(대기열로 가는 done). result ok → 보고됨 + 체크 명령, failed → 실패. parent: 위 세션(레인을 --plan 없이 고를 수 있나)
  doneLines(unit, result, parent = null) {
    const links = unit ? this.store().unitLanes(unit.id) : [];
    if (!links.length) return [];
    const out = [];
    for (const planId of [...new Set(links.map((l) => l.planId))]) {
      const r = this.lane(planId);
      if (!r) continue;
      const ids = links.filter((l) => l.planId === planId).map((l) => findItem(r.doc, l.item)).filter(Boolean).map((f) => f.item.id);
      if (!ids.length) continue;
      let hint = '';
      if (result === 'ok' && parent) { let mine = null; try { mine = this.plans().laneFor(parent, null); } catch {} if (!mine || mine.planId !== r.planId) hint = ' --plan ' + r.no; }
      out.push('레인 #' + r.no + ' ' + r.name + ' ' + ids.join(', ') + ' ' + (result === 'ok' ? '보고됨. 확인하면 atrium plan check ' + ids.join(' ') + hint : '실패'));
    }
    return out;
  }
}
