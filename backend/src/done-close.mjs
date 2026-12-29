// done-autoclose(사람 결정 2026-12-22 "자동으로 닫기"): 끝난 하위 워커를 판이 닫는다.
// 마지막 일을 done ok로 닫은 하위는 보고가 부모에게 전해진 뒤 doneCloseAfterMin분(기본 10, 0 끔) 동안 아무 일이 없으면 닫고 보관한다.
//   닫는 길은 착지 뒤와 같다(land.mjs closeChild): 부모에게 닫힘 알림이 가지 않고, atrium revive가 같은 대화와 관계를 되찾는다.
// - 표시: done이 일을 닫을 때 그 일의 meta.doneClose = { at }를 남긴다(mark). 표시가 있는 일만 본다.
//   그래서 이 기능 전에 끝난 워커와 끔(0)인 동안 끝난 워커는 건드리지 않고, 기다림은 백엔드가 다시 떠도 이어진다.
//   닫으면 closedAt을 적는다: 되살린 워커는 새 일을 done ok로 닫기 전까지 다시 닫지 않는다.
// - 기다림의 시작: 보고가 부모에게 들어간 때(대기열이면 그 전달의 확인 시각, 기다림이 받았으면 받은 때). 그 뒤의 글·턴·보기·입력은 기다림을 처음부터 다시 센다.
// - 열어 두는 때(doneClosePlan, 닫기 바로 앞에 다시 본다): 아래 까닭 이름 참고. 모르는 것(git이 답하지 않음, 대상 모름)은 열어 둔다.
//   쉼·보는 중·초안·뒤 일의 판정은 잠재우기의 것을 그대로 쓴다(sleep.mjs info·sessionActivity).
import fs from 'node:fs';
import { sessionActivity } from './sleep.mjs';
import { schedList } from './cc-sched.mjs';
import { isKeep } from './keep-worker.mjs';
import { workCwd } from './land-plan.mjs';
import { samePath } from './home-wt.mjs';
import { branchProbe, worktreeRootOf } from './git.mjs';
import { gitTop } from './launch.mjs';
import { sessionMachine } from './remote/machines.mjs';
import { measureLoss, recordHashes, copyCheck } from './wt-orphans.mjs';

export const DONE_CLOSE_TICK_MS = 30_000;
export const TREE_RECHECK_MS = 5 * 60_000; // 워크트리에 남은 일이 있어 둔 워커를 다시 재는 간격
export const RETRY_MS = 5 * 60_000; // 닫기가 실패한 워커를 다시 닫아 보는 간격
const CLOSABLE = new Set(['ready', 'error', 'exited', 'sleeping']);

// 닫을지. 순수 함수. x: facts()의 값 → { why, dueAt }. why가 null이면 닫는다
//   off(설정 0) · no_mark(표시 없음) · keep(--keep) · not_sub(하위가 아님, 부모가 바뀌었거나 닫힘) · newer_unit(뒤에 다른 일) · open_unit · queued_unit
//   land_wait(--review·원격 착지 대기) · landing(착지 뒤 닫기가 맡음) · human(done 뒤 사람이 글을 씀) · not_delivered(보고가 부모에게 아직)
//   question(열린 카드·붙잡아 둔 답) · card_wait(자동 카드를 정하는 중, 턴 끝의 3분 기다림 포함) · live_subs · waits_units(맡긴 일이 열림) · schedule · lane(켠 레인의 관리자) · parent_waits(부모가 atrium wait 중)
//   closing · offline · 잠재우기의 활동(working, needs_you, draft, delivering, inner_work, background, scheduled, viewing, waking) · limit_wait(곧 풀리는 한도를 기다리는 ★ 세션, 잠재우기와 같은 값) · state · wait(아직 시간 안)
export function doneClosePlan(x, { now = Date.now(), afterMs = 0 } = {}) {
  const no = (why, dueAt = null) => ({ why, dueAt });
  if (!(afterMs > 0)) return no('off');
  if (!x.marked) return no('no_mark');
  if (x.keep) return no('keep');
  if (!x.sub) return no('not_sub');
  for (const [k, why] of [['newerUnit', 'newer_unit'], ['openUnit', 'open_unit'], ['queuedUnits', 'queued_unit'], ['landWait', 'land_wait'], ['landing', 'landing'], ['human', 'human']]) if (x[k]) return no(why);
  if (!x.deliveredAt) return no('not_delivered');
  for (const [k, why] of [['questions', 'question'], ['cardWait', 'card_wait'], ['liveSubs', 'live_subs'], ['unitsOut', 'waits_units'], ['schedules', 'schedule'], ['lanes', 'lane'], ['parentWaits', 'parent_waits'], ['closing', 'closing'], ['offline', 'offline']]) if (x[k]) return no(why);
  const act = sessionActivity({ ...x, childBusy: false, parentBusy: false }, { mode: 'auto' });
  if (act) return no(act);
  if (x.limitStay) return no('limit_wait');
  if (!x.sleeping && !CLOSABLE.has(x.state)) return no('state');
  const since = Math.max(x.deliveredAt, x.lastDeliveryAt || 0, x.idleSince || 0, x.viewAt || 0, x.typedAt || 0, x.busyAt || 0);
  return now - since < afterMs ? no('wait', since + afterMs) : no(null);
}
// 활동 가운데 기다림을 다시 세게 하는 것(이 판이 도는 동안만 기억한다. 턴·글·손댐의 시각은 기록에서 읽는다)
const RESTARTS = new Set(['working', 'needs_you', 'draft', 'delivering', 'inner_work', 'background', 'waking', 'question', 'live_subs', 'waits_units', 'schedule', 'scheduled', 'open_unit', 'queued_unit', 'parent_waits']);
const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };

export class DoneCloser {
  // b: 백엔드(store, sessions, sleeper, features, decisions, lander, laneDrive, queue, killing, adapter). units: WorkUnits
  constructor(b, units, { now = () => Date.now(), treeHold = null } = {}) {
    this.b = b; this.units = units; this.now = now;
    this.busyAt = new Map(); // 세션 ID → 마지막으로 활동을 본 때
    this.later = new Map(); // 세션 ID → 이때까지 다시 재지 않는다(워크트리에 남은 일, 닫기 실패)
    this.held = new Map(); // 세션 ID → 마지막으로 이벤트에 남긴 "일 ID:까닭"
    if (treeHold) this.treeHold = treeHold;
  }
  start(tickMs = DONE_CLOSE_TICK_MS) { this.stop(); this.timer = setInterval(() => this.tick().catch((e) => this.b.log('done close tick error', e.stack)), tickMs); if (this.timer.unref) this.timer.unref(); return this; }
  stop() { clearInterval(this.timer); this.timer = null; }
  store() { return this.b.store; }
  afterMin() { let st = {}; try { st = this.b.features && this.b.features.settings ? this.b.features.settings.get() : {}; } catch {} return Math.max(0, Number(st.doneCloseAfterMin ?? 10)); }
  // 일 부모 찾기(판의 일 관계. 한 판정에 한 번만 짓는다). 가지 기능이 없으면(시험) 계보 부모
  parentFn() { const br = this.b.branch || this.units.branch; if (br && br.relIndex) { const idx = br.relIndex(); return (id) => idx.workParentOf(id); } return (id) => { const s = this.b.sessions.get(id); return s ? s.parentSessionId || null : null; }; }

  // ---------- done이 부르는 것(work-units.mjs) ----------
  // 이 done 뒤에 판이 그 워커를 닫을 셈인가 → 분 | null. 부모에게 가는 글의 한 줄도 이것으로 정한다
  willClose(child, unit, result, selfLand) {
    const min = this.afterMin();
    if (!min || result !== 'ok' || !child || !unit || unit.from === unit.to || isKeep(child) || (child.kind || 'claude') === 'shell') return null;
    if (selfLand && (selfLand.state === 'landed' || selfLand.state === 'wait')) return null; // 착지함은 곧 닫고, 착지 대기는 착지 뒤에 닫는다
    if (!this.b.sessions.has(unit.from) || this.parentFn()(child.sessionId) !== unit.from) return null;
    return min;
  }
  // 닫을 표시를 남긴다(afterDone이 meta를 다시 쓴 뒤라 표에서 다시 읽는다)
  mark(unitId) { const u = this.store().getUnit(unitId); if (u) this.store().updateUnit(u.id, { meta: { ...(u.meta || {}), doneClose: { at: this.now() } } }); }
  // 기다림이 보고를 늦게 가져갔다(claimForWait): 전해진 때는 지금이다
  delivered(unitId) { this.patch(this.store().getUnit(unitId), { at: this.now() }); }
  patch(u, f) { if (u && u.meta && u.meta.doneClose) this.store().updateUnit(u.id, { meta: { ...u.meta, doneClose: { ...u.meta.doneClose, ...f } } }); }
  // 사람이 그 세션에 직접 글을 썼다(decisions.onHuman). done 뒤면 다음 done ok까지 닫지 않는다
  onHuman(sid) {
    const { unit, tr } = this.lastUnit(sid);
    if (unit && tr.endedAt && unit.meta && unit.meta.doneClose && !unit.meta.doneClose.human) this.patch(unit, { human: this.now() });
  }
  lastUnit(sid) { const st = this.store(); const tr = st.lastTryOfSession(sid); return { tr, unit: tr ? st.getUnit(tr.unitId) : null }; }

  // ---------- 판정에 쓰는 사실 ----------
  facts(s) {
    const b = this.b; const st = this.store(); const sid = s.sessionId;
    const { tr, unit } = this.lastUnit(sid);
    const mk = unit && unit.meta ? unit.meta.doneClose : null;
    const x = { unit, marked: !!(mk && !mk.closedAt && tr.result === 'ok' && unit.status === 'done'), keep: isKeep(s) };
    if (!x.marked || x.keep) return x; // 나머지는 볼 것도 없다
    const parentOf = this.parentFn(); const parent = parentOf(sid);
    const units = st.unitsTo(sid, 50);
    const lander = b.lander; const eng = b.features && b.features.schedules && b.features.schedules.engine;
    const ws = this.units.waiters && this.units.waiters.get(`${unit.from}>${sid}`);
    const got = st.deliveriesAfter(sid, tr.endedAt || mk.at);
    const sum = b.summary ? b.summary(s) : null;
    const info = b.sleeper.info(s);
    return {
      ...info, ...x,
      state: sum && sum.state ? sum.state : info.state,
      bg: info.bg || !!(sum && sum.background),
      sched: info.sched || (!info.sleeping && schedList(s.rt).length > 0), // 문턱 밖의 세션 안 예약도 닫으면 사라진다
      sub: !!parent && parent === unit.from && b.sessions.has(parent),
      openUnit: !!st.openTryOf(sid), queuedUnits: st.queuedUnitsOf(sid).length,
      landWait: units.some((u) => u.status === 'done' && u.meta && u.meta.landWait && !u.meta.landed),
      landing: !!(lander && ((lander.pendingClose && lander.pendingClose.has(sid)) || (lander.closing && lander.closing.has(sid)))),
      human: !!mk.human || got.human, lastDeliveryAt: got.at,
      deliveredAt: this.deliveredAt(tr, mk),
      questions: st.openDecisions(sid).length + st.heldAnswers(sid).length, // 붙잡아 둔 답은 보내는 때(지금·쉬면·다음 메시지와 = hold)와 상관없이 센다
      cardWait: !!(b.decisions && b.decisions.settling && b.decisions.settling(sid)),
      liveSubs: [...b.sessions.keys()].some((id) => id !== sid && parentOf(id) === sid),
      unitsOut: st.openUnitsFromCount(sid),
      schedules: !!eng && [...eng.rows.values()].some((r) => (r.status === 'active' || r.status === 'paused') && (r.target === sid || (r.by && r.by.sessionId === sid))),
      lanes: !!(b.laneDrive && b.laneDrive.owners && b.laneDrive.owners.has(sid)),
      parentWaits: !!(ws && ws.size),
      typedAt: s.lastUserInputAt || 0, busyAt: this.busyAt.get(sid) || 0,
    };
  }
  // 보고가 부모에게 전해진 때 | null(아직이거나 전하지 못했거나 모른다)
  deliveredAt(tr, mk) {
    if (tr.claimedBy === 'wait') return mk.at;
    if (tr.claimedBy !== 'queue' || !tr.noticeDeliveryId) return null;
    const d = this.store().getDelivery(tr.noticeDeliveryId);
    return d && d.status === 'confirmed' ? d.confirmedAt || d.sentAt || null : null;
  }
  // 세션이 일한 워크트리에 커밋 안 한 것·착지 안 한 커밋이 있는가 → 까닭 | null. 부모와 같은 트리, 워크트리가 아닌 폴더는 제 것이 아니다.
  //   done --record로 이미 복사된 파일은 남은 일로 세지 않는다(wt-orphans.mjs와 같은 규칙)
  async treeHold(s, unit) {
    const b = this.b;
    if (sessionMachine(s)) return b.remoteWt && b.remoteWt.isRemoteWt && b.remoteWt.isRemoteWt(s) ? 'remote_tree' : null;
    const parent = b.sessions.get(unit.from);
    const pcwd = parent ? workCwd(parent) : null;
    const parentRoot = pcwd ? await worktreeRootOf(pcwd).catch(() => null) : null;
    const seen = new Set();
    for (const dir of new Set([s.rt.home && s.rt.home.path, workCwd(s), s.rt.cwd, s.cwd].filter(Boolean))) {
      if (!isDir(dir)) continue; // 지워진 워크트리에는 잃을 것이 없다
      const p = await branchProbe(dir).catch(() => null);
      if (!p) { if (gitTop(dir)) return 'tree_unknown'; continue; }
      const key = String(p.root).toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      if (!p.isWorktree || (parentRoot && samePath(p.root, parentRoot))) continue;
      const land = b.lander ? b.lander.landInfo(s) : null;
      const target = land ? await b.lander.targetOf(land.root, unit, land.cfg) : null;
      const dirs = this.store().unitsTo(s.sessionId, 50).map((u) => u.records && u.records.dir).filter(Boolean);
      const loss = await measureLoss(p.root, target, dirs.length ? copyCheck(p.root, recordHashes(dirs)) : null);
      if (loss.dirty == null || loss.ahead == null) return 'tree_unknown';
      if (loss.dirty) return 'uncommitted';
      if (loss.ahead) return 'unlanded';
    }
    return null;
  }

  // ---------- 판정과 닫기 ----------
  plan(s) {
    const x = this.facts(s); const now = this.now();
    const p = doneClosePlan(x, { now, afterMs: this.afterMin() * 60_000 });
    if (p.why === 'viewing') this.busyAt.set(s.sessionId, Math.max(this.busyAt.get(s.sessionId) || 0, x.viewAt || now));
    else if (RESTARTS.has(p.why)) this.busyAt.set(s.sessionId, now);
    return { ...p, unit: x.unit };
  }
  async tick() {
    if (this.ticking || !this.b.sleeper || !this.b.features || !this.afterMin()) return [];
    this.ticking = true;
    const closed = [];
    try {
      for (const sid of [...this.busyAt.keys(), ...this.later.keys(), ...this.held.keys()]) if (!this.b.sessions.has(sid)) { this.busyAt.delete(sid); this.later.delete(sid); this.held.delete(sid); }
      for (const s of [...this.b.sessions.values()]) {
        try { if (await this.consider(s)) closed.push(s.sessionId); } catch (e) { this.b.log('done close ' + s.name + ' error', e.stack); }
      }
    } finally { this.ticking = false; }
    return closed;
  }
  async consider(s) {
    const b = this.b; const sid = s.sessionId;
    if ((s.kind || 'claude') === 'shell' || !b.sessions.has(sid)) return false;
    if (this.plan(s).why) return false;
    if ((this.later.get(sid) || 0) > this.now()) return false;
    if (b.adapter && !b.adapter.connected && s.paneId) return false; // 터미널 서버가 끊겼으면 상태를 믿을 수 없다
    if (b.sleeper.going && b.sleeper.going.has(sid)) await b.sleeper.going.get(sid).catch(() => {});
    if (b.sleeper.scanBackground) await b.sleeper.scanBackground([s]); // 뒤 셸은 지금 프로세스로 다시 본다
    const first = this.plan(s);
    if (first.why) return false;
    const hold = await this.treeHold(s, first.unit);
    if (hold) { this.later.set(sid, this.now() + TREE_RECHECK_MS); this.noteHeld(sid, first.unit.id, hold); return false; }
    const p = this.plan(s); // git을 기다리는 사이 글·사람·일이 왔을 수 있다. 여기부터 닫기까지 기다림이 없다
    if (p.why || p.unit.id !== first.unit.id) return false;
    this.patch(p.unit, { closedAt: this.now() });
    const r = await b.lander.closeChild(sid, { event: 'done_closed', data: { unitId: p.unit.id } });
    if (!r && b.sessions.has(sid)) { this.patch(this.store().getUnit(p.unit.id), { closedAt: null }); this.later.set(sid, this.now() + RETRY_MS); return false; }
    return true;
  }
  noteHeld(sid, unitId, why) {
    const k = unitId + ':' + why;
    if (this.held.get(sid) === k) return;
    this.held.set(sid, k);
    this.store().addEvent(sid, 'done_close_held', { unitId, why });
    this.b.log(`done close held @${this.units.nameOf(sid)}: ${why}`);
  }
}
