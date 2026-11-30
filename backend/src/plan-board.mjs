// P304: 리포(워크스페이스)별 목표·마일스톤 레인(설계 experiments/p301/p301-design.md, 고침 p301-design-v2.md). 문서·연산은 plan.mjs, 표는 store-plan.mjs.
// - 레인: 워크스페이스 안에 몇 개든. 레인마다 이름, 번호(#1…), 상태(active 진행 | paused 멈춤 | done 끝 | archived 보관), 목표·측정값·마일스톤(M1…, 레인마다 따로)·focus.
// - 관리자: 레인마다 세션 하나(만든 세션이 처음 관리자, atrium plan owner로 넘긴다). 관리자가 닫혀도 레인은 남고 "관리자 없음"으로 보인다.
//   관리자는 자기 레인을 지금 상태로 유지할 책임을 진다. 워크스페이스의 다른 세션은 레인에 묶이지 않는다(판 안내문에도 넣지 않는다).
// - 권한(설계 v2 4): 느슨하게. 관리자가 아닌 세션의 쓰기도 막지 않고 바뀜 기록과 출력에 "관리자 아님"을 남긴다(plan_log.manager 0).
//   자체 오케스트레이션 하위(P296 sub)는 동사 표에 plan이 없어 Branch.refusalOf가 막는다. 스킬 문장: 고치라는 지시가 없으면 남의 레인은 읽기만.
// - 레인 고르기: --plan <이름|번호>. 빼면 부른 세션이 관리하는 레인(보관 아닌 것)이 하나면 그것, 아니면 고르라는 오류(pick_plan). 보기(show)는 고를 수 없으면 레인 목록.
// - 에이전트: atrium plan …(POST /branch/plan { action, plan?, … }). action: show | list | new | op | owner | status | import | export | log.
// - 사람(창·휴대폰): 판 API plan.list | plan.get | plan.op(HUMAN_OPS만) | plan.owner | plan.status | plan.import | plan.export | plan.log. 레인은 planId로 준다.
// - 바뀔 때마다 창에 plan.changed { planId, wsKey, workspace, no, name, status, rev, doc, summary, owner, manager, updatedAt, updatedBy, by, via, at, changes }.
// - atrium plan show는 관리자에게 지난번 본 뒤 남(사람 또는 다른 세션)이 바꾼 것을 한 줄로 보이고 본 자리를 옮긴다(meta planSeen:<세션 ID>).
import { shownName } from './session-label.mjs';
import { workspaceNames } from './workspaces.mjs';
import { PLAN, HUMAN_OPS, emptyPlan, applyPlanOps, planSummary, validatePlanDoc, importCounts, planMarkdown, focusUserItems, userCriteria, critCounts, critOpen, agentImportDoc } from './plan.mjs';
import { LaneContract } from './lane-contract.mjs'; // P503: 근거 검사·약해진 계약 카드·합의 카드

export const LANE_STATUSES = ['active', 'paused', 'done', 'archived'];
export const LANE_NAME_MAX = 40;
const err = (code, message, extra = {}) => Object.assign(new Error(message), { code }, extra);
const oneLine = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

export function laneName(v) {
  const s = oneLine(v).replace(/^#/, '');
  if (!s) throw err('bad_request', '레인 이름을 준다: atrium plan new "<이름>"');
  if (s.length > LANE_NAME_MAX) throw err('too_long', '레인 이름은 ' + LANE_NAME_MAX + '자까지다(' + s.length + '자).');
  if (/^\d+$/.test(s)) throw err('bad_request', '레인 이름은 숫자만으로 짓지 않는다(번호와 헷갈린다): ' + s);
  if (/["\n]/.test(s)) throw err('bad_request', '레인 이름에 큰따옴표·줄바꿈을 쓰지 않는다.');
  return s;
}

export class Plans {
  // b: 백엔드(sessions, store, api, log, resolveWorkspace?). branch: Branch(verbs.target)
  constructor(b, branch, { now = null } = {}) {
    this.b = b; this.branch = branch;
    this.now = now || (() => Date.now());
    try { b.store.prunePlans(this.now()); } catch {}
    this.contract = new LaneContract(b, this); // P503
  }
  store() { return this.b.store; }
  wsName(key) { if (!key) return null; try { return workspaceNames(this.store().workspaces()).get(key) || key; } catch { return key; } }
  viaOf(c) { return c && (c.remote || (c.auth && c.auth.device)) ? 'remote' : 'pc'; }
  nameOf(id) { if (!id) return null; const s = this.b.sessions.get(id); if (s) return shownName(s) || s.name; const r = this.store().getSession ? this.store().getSession(id) : null; return r ? shownName(r) || r.name : null; }
  async keyOf(ref) {
    if (!ref) throw err('bad_request', 'workspace를 준다.');
    if (this.b.resolveWorkspace) return (await this.b.resolveWorkspace(ref)).key;
    const w = this.store().getWorkspace(String(ref)); if (!w) throw err('not_found', '보드에서 프로젝트를 찾을 수 없다: ' + ref); return w.key;
  }
  // 워크스페이스의 레인(다시 연 워크스페이스면 되살린다)
  lanes(wsKey) {
    try { if (this.store().getWorkspace(wsKey) && this.store().plansIn(wsKey, { deleted: true }).some((r) => r.deletedAt)) this.store().restorePlans(wsKey); } catch {}
    return this.store().plansIn(wsKey);
  }
  laneText(r) { return '#' + r.no + ' ' + r.name + (r.owner ? '(@' + (this.nameOf(r.owner) || '?') + ')' : '(관리자 없음)'); }
  // 이름·번호(#3, 3)로 찾기
  findLane(wsKey, ref) {
    const list = this.lanes(wsKey);
    const s = oneLine(ref);
    const m = s.match(/^#?(\d+)$/);
    const r = m ? list.find((x) => x.no === Number(m[1])) : list.find((x) => x.name === s) || list.find((x) => x.name.toLowerCase() === s.toLowerCase());
    if (!r) throw err('not_found', '레인이 없다: ' + s + '. ' + (list.length ? '이 워크스페이스의 레인: ' + list.map((x) => this.laneText(x)).join(', ') : '이 워크스페이스에는 아직 레인이 없다: atrium plan new "<이름>"'), { lanes: list.map((x) => ({ no: x.no, name: x.name })) });
    return r;
  }
  // 부른 세션의 레인: --plan을 주면 그것, 아니면 관리하는 레인(보관 아닌 것)이 하나일 때 그것 → 줄 | 오류(pick_plan)
  laneFor(s, ref) {
    if (ref != null && ref !== '') return this.findLane(s.workspaceKey, ref);
    const list = this.lanes(s.workspaceKey);
    const mine = list.filter((r) => r.owner === s.sessionId && r.status !== 'archived');
    if (mine.length === 1) return mine[0];
    const why = !list.length ? '이 워크스페이스에는 아직 레인이 없다. 만들기: atrium plan new "<이름>"(만든 세션이 관리자)'
      : (mine.length ? '네가 관리하는 레인이 ' + mine.length + '개다' : '네가 관리하는 레인이 없다') + '. --plan <이름|번호>로 고른다. 레인: ' + list.map((x) => this.laneText(x)).join(', ');
    throw err('pick_plan', why, { lanes: list.map((x) => ({ no: x.no, name: x.name, owner: this.nameOf(x.owner) })) });
  }
  // 창·CLI가 보는 꼴
  // P500: work = 항목마다 일 상태를 붙인다(목록 brief는 붙이지 않는다)
  view(r, { log = PLAN.logShow, work = true } = {}) {
    const owner = r.owner ? { sessionId: r.owner, name: this.nameOf(r.owner), open: this.b.sessions.has(r.owner) } : null;
    let lw = { work: {}, reopened: 0 }; // P500: 항목마다 일 상태(일 단위에서 센 값, lane-work.mjs)
    if (work && this.b.laneWork) try { lw = this.b.laneWork.viewOf(r); } catch (e) { this.b.log && this.b.log('lane view error', e && e.stack); }
    let dv = { drive: !!r.drive, stalled: null }; // P501: 깨우기 켬과 판이 멈춤으로 본 레인(lane-drive.mjs)
    if (this.b.laneDrive) try { dv = this.b.laneDrive.viewOf(r); } catch (e) { this.b.log && this.b.log('lane drive view error', e && e.stack); }
    return { planId: r.planId, wsKey: r.wsKey, workspace: this.wsName(r.wsKey), no: r.no, name: r.name, status: r.status, drive: dv.drive, stalled: dv.stalled, rev: r.rev, doc: r.doc, summary: planSummary(r.doc, this.now()), owner, createdAt: r.createdAt, updatedAt: r.updatedAt, updatedBy: r.updatedBy, ...(log ? { log: this.store().planLog(r.planId, { limit: log }) } : {}), ...(work ? { work: lw.work, reopened: lw.reopened } : {}) };
  }
  brief(r) { const v = this.view(r, { log: 0, work: false }); const { doc, ...rest } = v; const on = r.status === 'active'; return { ...rest, userItems: on ? focusUserItems(r.doc, this.now()) : [], userCriteria: on ? userCriteria(r.doc, this.now()) : [] }; } // P503: userCriteria
  emit(r, extra = {}) {
    const v = this.view(r, { log: 0 });
    try { this.b.api.broadcast('plan.changed', { ...v, ...extra }); } catch (e) { this.b.log && this.b.log('plan broadcast error', e && e.stack); }
    return v;
  }
  // actor: { by, via, sessionId? }. 관리자인가(사람은 null)
  managerFlag(r, actor) { return actor.sessionId ? r.owner === actor.sessionId : null; }
  commit(r, fields, logs, actor, extraEvent = {}) {
    const at = this.now();
    const manager = this.managerFlag(r, actor);
    const rev = r.rev + 1;
    const nr = this.store().savePlan({ planId: r.planId, rev, at, by: actor.by, keep: PLAN.logKeep, ...fields, log: logs.map((l) => ({ ...l, by: actor.by, via: actor.via, manager })) });
    try { this.store().addEvent(actor.sessionId || null, 'plan_op', { planId: r.planId, ws: r.wsKey, rev, ops: logs.map((l) => l.op), by: actor.sessionId ? 'agent' : 'user', via: actor.via, manager, ...extraEvent }); } catch {}
    const v = this.emit(nr, { by: actor.by, via: actor.via, at, manager, changes: logs.map((l) => ({ op: l.op, ref: l.ref ?? null, summary: l.summary })) });
    if (this.b.laneDrive) try { this.b.laneDrive.onLane(nr); } catch (e) { this.b.log && this.b.log('lane drive error', e && e.stack); } // P501: 상태·관리자·항목이 바뀌었다(판정은 미룬다)
    // P306: 사람이 바꾸면 그 레인의 관리자에게 알린다(plan-notify.mjs. 다음 메시지와 | 곧바로 | 끔, 마일스톤이 모두 체크되면 곧바로)
    let note = null;
    if (!actor.sessionId && !actor.quiet && this.b.planNotes) { try { // P503: quiet = 합의 카드의 답(답 글이 이미 관리자에게 간다)
      note = this.b.planNotes.onHuman(r, nr, logs); } catch (e) { this.b.log && this.b.log('plan note error', e && e.stack); } }
    return { nr, v, manager, note };
  }
  // 연산 여럿을 원자로
  write(r, ops, actor) {
    if (!Array.isArray(ops) || !ops.length) throw err('bad_request', '연산을 준다.');
    // P503: 레인 정보(만든 쪽·이어진 일)는 쓰기 때만 읽고, 에이전트의 근거는 판이 다시 가린다(파일·일 검사, 워크트리 파일은 규칙을 통과한 뒤 복사)
    const ctx = { now: this.now(), actor: { by: actor.by, via: actor.via, sessionId: actor.sessionId || null }, lane: this.contract.laneCtx(r), rev: r.rev };
    let prep = { ops, copies: [] };
    if (actor.sessionId) {
      // 통과와 마일스톤 코드 바꾸기·항목 옮기기·지우기를 한 번에 하지 않는다(만든 쪽을 가리는 항목이 한 묶음 안에서 바뀌지 않게)
      const pass = ops.some((o) => o && o.op === 'pass');
      const moves = ops.some((o) => o && ((o.op === 'ms' && o.newCode != null) || (o.op === 'itemEdit' && o.move != null) || o.op === 'itemRm' || o.op === 'msRm'));
      if (pass && moves) throw err('mixed_batch', '통과(pass)와 마일스톤 코드 바꾸기·항목 옮기기·지우기는 한 번에 하지 않는다. 따로 친다.');
      prep = this.contract.prepare(r, ops, actor);
    }
    let { doc, results, log } = applyPlanOps(r.doc, prep.ops, ctx);
    if (prep.copies.length) ({ doc, results, log } = applyPlanOps(r.doc, this.contract.copy(r, prep.ops, prep.copies, prep.main), ctx));
    // P500: 항목 ID가 바뀌면(ms --code, item --move) 일 단위 이음도 새 ID로. 레인 저장과 같은 트랜잭션에서(저장이 실패하면 이음도 그대로, 방송 전에)
    const moved = {};
    for (const x of results || []) { if (x && x.renamed) Object.assign(moved, x.renamed); if (x && x.from && x.id) moved[x.from] = x.id; }
    const recodes = (results || []).filter((x) => x && x.recode).map((x) => x.recode);
    const onSave = Object.keys(moved).length || recodes.length ? () => { this.contract.repointMakers(r.planId, recodes, moved); if (Object.keys(moved).length) this.store().renameUnitLanes(r.planId, moved); } : null; // P503: 만든 쪽 기록을 먼저(옮기기 전 이음으로)
    const { nr, v, manager, note } = this.commit(r, { doc, ...(onSave ? { onSave } : {}) }, log, actor);
    let weakened = null; try { weakened = this.contract.after(r, nr, log, results, actor); } catch (e) { this.b.log && this.b.log('lane contract error', e && e.stack); } // P503
    const stale = this.contract.staleAgree(r, nr); // P503: 열린 합의 카드는 지난 계약의 것이 된다
    return { ok: true, rev: v.rev, changed: results, log: log.map((l) => l.summary), manager, plan: v, ...(note ? { note } : {}), ...(weakened ? { weakened } : {}), ...(stale.length ? { staleAgree: stale } : {}) };
  }
  create(wsKey, name, actor, doc = emptyPlan()) {
    const nm = laneName(name);
    const list = this.lanes(wsKey);
    if (list.some((x) => x.name.toLowerCase() === nm.toLowerCase())) throw err('exists', '이 워크스페이스에 같은 이름의 레인이 있다: ' + nm);
    const at = this.now();
    const r = this.store().createPlan({ wsKey, name: nm, doc, owner: actor.sessionId || null, createdBy: actor.sessionId || null, at, by: actor.by, log: [{ op: 'new', ref: null, summary: '레인 만듦: ' + nm, by: actor.by, via: actor.via, manager: actor.sessionId ? true : null }] });
    try { this.store().addEvent(actor.sessionId || null, 'plan_new', { planId: r.planId, ws: wsKey }); } catch {}
    const v = this.emit(r, { by: actor.by, via: actor.via, at, manager: actor.sessionId ? true : null, changes: [{ op: 'new', ref: null, summary: '레인 만듦: ' + nm }] });
    return { ok: true, created: true, rev: r.rev, plan: v };
  }
  setOwner(r, ownerId, actor) {
    const from = r.owner;
    const summary = '관리자 ' + (from ? '@' + (this.nameOf(from) || '?') : '없음') + ' → ' + (ownerId ? '@' + (this.nameOf(ownerId) || '?') : '없음');
    const { v, manager } = this.commit(r, { owner: ownerId }, [{ op: 'owner', ref: null, summary }], actor);
    return { ok: true, rev: v.rev, from: from ? this.nameOf(from) : null, owner: v.owner, manager, log: [summary], plan: v };
  }
  // P501: 깨우기 켜고 끄기(레인 문서·rev는 그대로, 바뀜 기록 한 줄). 끄면 모인 것·멈춤·관리자 없음 카드를 거둔다
  setDrive(r, on, actor) {
    const v0 = !!r.drive; const want = !!on;
    if (v0 !== want) {
      const at = this.now(); const manager = this.managerFlag(r, actor);
      const nr = this.store().setPlanDrive(r.planId, want);
      const summary = '깨우기 ' + (want ? '켬' : '끔');
      this.store().addPlanWorkLog(r.planId, r.wsKey, at, r.rev, { op: 'drive', ref: null, summary, by: actor.by, via: actor.via, manager });
      try { this.store().addEvent(actor.sessionId || null, 'plan_drive', { planId: r.planId, on: want, by: actor.sessionId ? 'agent' : 'user', via: actor.via }); } catch {}
      if (this.b.laneDrive) try { this.b.laneDrive.onLane(nr); } catch (e) { this.b.log && this.b.log('lane drive error', e && e.stack); }
      const v = this.emit(nr, { by: actor.by, via: actor.via, at, manager, changes: [{ op: 'drive', ref: null, summary }] });
      return { ok: true, rev: v.rev, drive: want, changed: true, manager, log: [summary], plan: v };
    }
    return { ok: true, rev: r.rev, drive: want, changed: false, manager: this.managerFlag(r, actor), log: [], plan: this.view(r, { log: 0 }) };
  }
  setStatus(r, status, actor, why = null) {
    const st = String(status || '').trim();
    if (!LANE_STATUSES.includes(st)) throw err('bad_request', '레인 상태는 ' + LANE_STATUSES.join(', ') + ' 가운데 하나다: ' + status);
    // P503: 합의한 레인을 에이전트가 끝냄으로 바꾸는데 열린 마일스톤이나 통과 안 된 기준이 남았으면 까닭이 있어야 하고 카드 한 장(what close)
    const left = st === 'done' && r.status !== 'done' && actor.sessionId && r.doc.agreed ? [...r.doc.milestones.filter((m) => m.state !== 'done').map((m) => m.code), ...r.doc.milestones.flatMap((m) => (m.criteria || []).filter(critOpen).map((c) => c.id))] : [];
    const w = why == null ? '' : String(why).replace(/\s+/g, ' ').trim().slice(0, PLAN.whyMax);
    if (left.length && !w) throw err('why_needed', '합의한 레인에 열린 마일스톤·통과 안 된 기준이 남았다(' + left.slice(0, 8).join(', ') + '). 그래도 끝내려면 까닭을 준다: atrium plan status ' + r.no + ' done --why "<까닭>"(사람에게 카드 한 장이 간다).');
    const summary = '상태 ' + r.status + ' → ' + st + (left.length ? '(남은 것 ' + left.slice(0, 8).join(', ') + ', 까닭: ' + w + ')' : '');
    const { nr, v, manager } = this.commit(r, { status: st }, [{ op: 'status', ref: null, summary }], actor);
    let weakened = null;
    if (left.length) try { this.store().addEvent(actor.sessionId, 'lane_weakened', { planId: r.planId, ops: ['close'], agreed: true }); weakened = this.contract.weakCard(nr, actor, [{ what: 'close', text: this.contract.lang() === 'ko' ? '레인 끝냄, 남은 것 ' + left.join(', ') : 'lane done, left ' + left.join(', '), why: w }]); } catch (e) { this.b.log && this.b.log('lane contract error', e && e.stack); }
    return { ok: true, rev: v.rev, status: st, manager, log: [summary], plan: v, ...(weakened ? { weakened } : {}) };
  }
  // 가져오기(그 레인에). o: { doc, replace, ifRev, dry }
  importDoc(r, o, actor) {
    const doc = validatePlanDoc(o.doc);
    const counts = importCounts(doc);
    const has = !!(r.doc.goal || r.doc.metrics.length || r.doc.milestones.length);
    if (o.ifRev != null && o.ifRev !== '' && Number(o.ifRev) !== r.rev) throw err('stale_rev', '레인이 바뀌었다(지금 rev ' + r.rev + ', 준 값 ' + o.ifRev + '). atrium plan export로 다시 받고 고쳐 가져온다.', { rev: r.rev });
    if (o.dry) return { dry: true, counts, current: has ? { rev: r.rev, ...importCounts(r.doc) } : null, wouldReplace: has, replace: !!o.replace, plan: { planId: r.planId, no: r.no, name: r.name } };
    // P503: 합의한 레인을 에이전트가 덮어쓰면 약하게 하는 변경(기준을 통째로 뺄 수 있다): 까닭이 있어야 하고 카드 한 장. 합의는 그대로 둔다
    const weakImport = !!(actor.sessionId && has && r.doc.agreed && o.replace && !o.dry);
    if (weakImport && !(o.why && String(o.why).trim())) throw err('why_needed', '합의한 레인을 덮어쓰는 것은 계약을 약하게 하는 변경이다. 까닭을 --why "<까닭>"으로 준다(바뀌고, 사람에게 카드 한 장이 간다).');
    let forced = [];
    if (actor.sessionId) forced = agentImportDoc(doc, { keepAgreed: r.doc.agreed || null, now: this.now(), by: actor.by }); // 에이전트: 판정·합의·사람 표시를 파일에서 받지 않는다
    else if (has && r.doc.agreed && !doc.agreed) doc.agreed = r.doc.agreed; // 사람: 파일 그대로(파일에 합의가 없으면 레인의 것을 둔다)
    if (has && !o.replace) throw err('plan_exists', '레인 ' + this.laneText(r) + '에 이미 계획이 있다(rev ' + r.rev + '). 덮어쓰려면 --replace(먼저 atrium plan export로 받아 둔다). 새 레인으로는 --new "<이름>".', { rev: r.rev });
    const summary = '가져옴: 마일스톤 ' + counts.milestones + ', 항목 ' + counts.items + (has ? '(덮어씀)' : '');
    const why = weakImport ? String(o.why).replace(/\s+/g, ' ').trim().slice(0, PLAN.whyMax) : null;
    const { nr, v, manager } = this.commit(r, { doc }, [{ op: 'import', ref: null, summary: summary + (why ? '(까닭: ' + why + ')' : '') }], actor, counts);
    for (const code of forced) try { this.store().addEvent(actor.sessionId || null, 'lane_ms_forced', { planId: r.planId, code, via: 'import' }); } catch {}
    let weakened = null;
    if (weakImport) {
      const cc = (d) => d.milestones.reduce((n, m) => n + critCounts(m).total, 0);
      const ko = this.contract.lang() === 'ko';
      try { this.store().addEvent(actor.sessionId, 'lane_weakened', { planId: r.planId, ops: ['import'], agreed: true }); weakened = this.contract.weakCard(nr, actor, [{ what: 'import', text: (ko ? '마일스톤 ' : 'milestones ') + r.doc.milestones.length + ' → ' + doc.milestones.length + (ko ? ', 기준 ' : ', criteria ') + cc(r.doc) + ' → ' + cc(doc), why }]); } catch (e) { this.b.log && this.b.log('lane contract error', e && e.stack); }
    }
    const stale = this.contract.staleAgree(r, nr);
    return { ok: true, rev: v.rev, counts, replaced: has, manager, plan: v, ...(weakened ? { weakened } : {}), ...(stale.length ? { staleAgree: stale } : {}) };
  }
  // 새 레인으로 가져오기(이름은 --new, 없으면 JSON의 name)
  importNew(wsKey, name, raw, o, actor) {
    const doc = validatePlanDoc(raw);
    const forced = actor.sessionId ? agentImportDoc(doc, { keepAgreed: null, now: this.now(), by: actor.by }) : []; // P503: 에이전트의 새 레인은 합의 없음, 판정 없음
    let nm = name;
    if (!nm) { try { const j = typeof raw === 'string' ? JSON.parse(raw.replace(/^﻿/, '')) : raw; nm = j && j.name; } catch {} }
    if (!nm) throw err('bad_request', '새 레인 이름을 준다: --new "<이름>"(JSON에 name이 없다)');
    const counts = importCounts(doc);
    if (o.dry) { laneName(nm); return { dry: true, counts, current: null, wouldReplace: false, newLane: laneName(nm) }; }
    const r = this.create(wsKey, nm, actor, doc);
    for (const code of forced) try { this.store().addEvent(actor.sessionId, 'lane_ms_forced', { planId: r.plan.planId, code, via: 'import' }); } catch {}
    return { ok: true, rev: r.rev, counts, replaced: false, created: true, plan: r.plan };
  }
  exportDoc(r, format = 'json') {
    if (format === 'md') return { format: 'md', rev: r.rev, text: planMarkdown(r.doc, { name: (this.wsName(r.wsKey) || '') + ' · ' + r.name }) };
    return { format: 'json', rev: r.rev, doc: { name: r.name, ...r.doc } };
  }
  listOf(wsKey, { all = false } = {}) { return this.lanes(wsKey).filter((r) => all || r.status !== 'archived').map((r) => this.brief(r)); }

  // ---------- 판 API(사람) ----------
  laneById(id) { const r = this.store().getPlan(id); if (!r || r.deletedAt) throw err('not_found', '레인이 없다: ' + id); return r; }
  async laneOfApi(p) {
    if (p.plan != null && /^\d+$/.test(String(p.plan)) && !p.workspace) return this.laneById(p.plan);
    if (p.planId != null) return this.laneById(p.planId);
    return this.findLane(await this.keyOf(p.workspace), p.plan);
  }
  handlers() {
    const human = (p, c) => ({ by: 'user', via: p.via === 'foryou' ? 'foryou' : this.viaOf(c) });
    return {
      // p: { workspace?, all? } → { plans: [레인 요약(문서 없이) + userItems] }
      'plan.list': async (p = {}) => {
        const rows = p.workspace ? this.lanes(await this.keyOf(p.workspace)) : this.store().plans();
        return { plans: rows.filter((r) => p.all || r.status !== 'archived').map((r) => this.brief(r)) };
      },
      'plan.get': async (p) => this.view(await this.laneOfApi(p), { log: p.log == null ? PLAN.logShow : Number(p.log) || 0 }),
      // p: { planId | workspace+plan, op | ops, via?: foryou }. 사람은 HUMAN_OPS만(목표 문장과 마일스톤 구조는 관리자 명령으로)
      'plan.op': async (p, c) => {
        const r = await this.laneOfApi(p);
        const ops = [...(p.op ? [typeof p.op === 'string' ? { ...p, op: p.op } : p.op] : []), ...(Array.isArray(p.ops) ? p.ops : [])].map((o) => { const { workspace, via, plan, planId, ...rest } = o; return rest; });
        const no = ops.find((o) => !HUMAN_OPS.includes(o.op));
        if (no) throw err('not_permitted', '창에서는 체크·focus·항목·측정값 지금·가정 거부·사람 기준 확인·합의만 고친다. 목표 문장과 마일스톤 구조는 그 레인의 관리자가 atrium plan으로 고친다: ' + no.op);
        // P503: 합의는 열린 합의 카드가 있으면 그 카드에 "합의"로 답한 것과 같다(관리자에게 답이 간다)
        if (ops.some((o) => o.op === 'agree') && this.b.decisions) {
          const card = this.contract.agreeCards(r).pop();
          if (card) {
            try { this.b.decisions.answer({ id: card.id, answer: card.options[0] }, c); } catch (e) { // card.options[0] = 판 언어의 "합의"
              if (e.code !== 'closed') throw e; return this.write(r, ops, human(p, c)); } // 관리자가 닫혔으면 합의만 쓴다
            const rest = ops.filter((o) => o.op !== 'agree');
            const r2 = this.laneById(r.planId);
            return rest.length ? this.write(r2, rest, human(p, c)) : { ok: true, rev: r2.rev, changed: [{ op: 'agree', agreed: r2.doc.agreed }], log: [], manager: null, plan: this.view(r2, { log: 0 }), card: card.id };
          }
        }
        return this.write(r, ops, human(p, c));
      },
      // p: { planId, session | null }(사람이 관리자를 넘김)
      'plan.owner': async (p, c) => { const r = await this.laneOfApi(p); const sid = p.session ? this.resolveSession(null, p.session).sessionId : null; return this.setOwner(r, sid, human(p, c)); },
      'plan.status': async (p, c) => this.setStatus(await this.laneOfApi(p), p.status, human(p, c)),
      // P501: p: { planId, on } → 레인 보기(plan)를 담은 응답
      'plan.drive': async (p, c) => this.setDrive(await this.laneOfApi(p), p.on === true || p.on === 'on' || p.on === 1, human(p, c)),
      'plan.import': async (p, c) => (p.new ? this.importNew(await this.keyOf(p.workspace), p.new, p.doc, p, human(p, c)) : this.importDoc(await this.laneOfApi(p), { doc: p.doc, replace: !!p.replace, ifRev: p.ifRev, dry: !!p.dry }, human(p, c))),
      'plan.export': async (p) => this.exportDoc(await this.laneOfApi(p), p.format === 'md' ? 'md' : 'json'),
      'plan.log': async (p) => ({ rows: this.store().planLog((await this.laneOfApi(p)).planId, { limit: p.limit || PLAN.logShow }) }),
    };
  }
  // 세션 이름 → 세션(@ 없이도). caller가 있으면 Branch의 이름 풀기를 쓴다
  resolveSession(caller, ref) {
    const name = String(ref || '').replace(/^@/, '').trim();
    if (caller && this.branch && this.branch.verbs && this.branch.verbs.target) return this.branch.verbs.target(caller, name);
    const s = [...this.b.sessions.values()].find((x) => x.name === name || shownName(x) === name || x.sessionId === name);
    if (!s) throw err('not_found', '보드에서 세션을 찾을 수 없다: ' + ref);
    return s;
  }

  // ---------- atrium plan(에이전트) ----------
  // body: { action, plan?, all?, name?, ops?, owner?, status?, doc?, new?, replace?, ifRev?, dry?, format?, lines? }
  verb(s, body = {}) {
    const wsKey = s.workspaceKey;
    if (!wsKey) throw err('no_workspace', '이 세션은 보드의 워크스페이스(리포)에 속하지 않아 레인이 없다.');
    const action = body.action || 'show';
    const actor = { by: shownName(s) || s.name, via: 'agent', sessionId: s.sessionId };
    if (action === 'list') return { wsKey, workspace: this.wsName(wsKey), me: s.sessionId, lanes: this.listOf(wsKey, { all: !!body.all }).map((l) => ({ ...l, mine: !!(l.owner && l.owner.sessionId === s.sessionId) })) };
    if (action === 'new') return this.create(wsKey, body.name, actor);
    if (action === 'show') {
      let r;
      try { r = this.laneFor(s, body.plan); } catch (e) {
        if (e.code !== 'pick_plan') throw e;
        return { pick: true, why: e.message, wsKey, workspace: this.wsName(wsKey), lanes: this.listOf(wsKey).map((l) => ({ ...l, mine: !!(l.owner && l.owner.sessionId === s.sessionId) })) };
      }
      return this.showFor(s, r, body);
    }
    if (action === 'import' && body.new) return { ...this.importNew(wsKey, body.new, body.doc, body, actor) };
    const r = this.laneFor(s, body.plan);
    if (action === 'export') return this.exportDoc(r, body.format === 'md' ? 'md' : 'json');
    if (action === 'log') return { planId: r.planId, no: r.no, name: r.name, rows: this.store().planLog(r.planId, { limit: body.lines || PLAN.logShow }) };
    const withOwner = (x) => ({ ...x, lane: { no: r.no, name: r.name, owner: r.owner ? this.nameOf(r.owner) : null } });
    if (action === 'import') return withOwner(this.importDoc(r, body, actor));
    if (action === 'propose') return withOwner(this.contract.propose(s, r, actor)); // P503
    if (action === 'op') return withOwner(this.write(r, Array.isArray(body.ops) ? body.ops : [body.op].filter(Boolean), actor));
    if (action === 'owner') {
      const to = body.owner == null || /^(none|-|없음)$/i.test(String(body.owner)) ? null : body.owner === 'me' ? s : this.resolveSession(s, body.owner);
      return withOwner(this.setOwner(r, to ? to.sessionId : null, actor));
    }
    if (action === 'status') return withOwner(this.setStatus(r, body.status, actor, body.why)); // P503: --why
    if (action === 'drive') return withOwner(this.setDrive(r, body.on === true || body.on === 'on', actor)); // P501
    throw err('bad_request', '알 수 없는 atrium plan 동작이다: ' + action);
  }
  // atrium plan [show]: 그 레인 + 관리자면 지난번 본 뒤 남이 바꾼 것
  showFor(s, r, body = {}) {
    const v = this.view(r, { log: 0 });
    const manager = r.owner === s.sessionId;
    const me = shownName(s) || s.name;
    let otherChanges = [];
    if (manager) {
      const key = 'planSeen:' + s.sessionId;
      const seen = this.store().getMeta(key) || {};
      const after = Number(seen[r.planId]) || 0;
      if (after) otherChanges = this.store().planLog(r.planId, { limit: 50, afterId: after }).filter((l) => l.by !== me).reverse();
      const last = this.store().lastPlanLogId(r.planId);
      if (last !== after) this.store().setMeta(key, { ...seen, [r.planId]: last });
    }
    return { ...v, manager, all: !!body.all, otherChanges, at: this.now() };
  }
  // atrium me: 내가 관리하는 레인(보관 아닌 것)
  meLines(s) {
    if (!s.workspaceKey) return [];
    return this.lanes(s.workspaceKey).filter((r) => r.owner === s.sessionId && r.status !== 'archived').map((r) => {
      const f = planSummary(r.doc, this.now()).focus;
      return { planId: r.planId, no: r.no, name: r.name, status: r.status, rev: r.rev, focus: f ? f.code : null, title: f ? f.title : null, done: f ? f.done : 0, total: f ? f.total : 0, userLeft: f ? f.userLeft : 0 };
    });
  }
}
