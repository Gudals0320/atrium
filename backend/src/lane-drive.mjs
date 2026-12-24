// P501: 판이 레인 관리자를 깨운다(레인 개편 M1.2, 설계 lane-rework s1-skeleton 3·6·7절).
// - 켜고 끄기: 레인마다 drive(plans.drive 열). 새로 만드는 레인은 켬, 옛 판 DB의 레인은 끔(NULL). atrium plan drive on|off, 판 API plan.drive.
//   끈 레인은 지금(P306 plan-notify)과 한 글자도 다르지 않다. 켠 레인의 모인 바뀜·서명·멈춤·관리자 없음 표시는 판 기록(plan_drive 표)에,
//   관리자마다 연속 깨운 수는 meta laneWakes에 둔다(판을 다시 켜도 이어진다).
// - 모으기(켠 레인만): 사람의 바뀜(plan-notify onHuman이 넘긴다. 설정 planNotify off면 사람의 바뀜은 모으지 않는다)과 판이 git으로 확인한 합침
//   (lane-work touch의 merged. 관리자가 그 일의 done 보고를 받았거나 스스로 착지했으면 모으지 않는다). 보고됨·실패·끊김은 done·멈춤 알림으로 이미 관리자에게 가므로 모으지 않는다.
//   모인 것은 관리자에게 가는 다음 글에 실려 가고(plan-notify take → decisions attachFront·명령 바 앞), 실린 전달이 실패·취소되면 되돌린다.
// - 깨우지 않는 때(관리자마다 blockedWhy): 관리자가 일함(working·starting), 사람을 기다림(waiting·trust_wait, 답을 기다리는 열린 카드:
//   결정·확인·--tell 실행. 나중에(later)와 판 카드는 아니다, 하위의 질문 창이 관리자 답을 기다림), 관리자에게서 나간 열린 일(병합 일 포함, 레인과
//   상관없이), 관리자에게 줄 선 전달, 닫히는 중. 레인마다: 진행(active) 아님, drive 끔, 관리자 닫힘(관리자 없음 카드), 관리자 없음(owner null).
// - 진행 깨우기: 모인 것이 있고 조건이 모두 풀린 채 wakeMs(설정 laneWakeSec, 기본 1분)가 지나면 판 알림 한 글. 시계는 조건이 풀린 때(관리자의
//   마지막 턴 끝)와 첫 바뀜(pendingAt) 가운데 나중 것부터 잰다(사람이 잇달아 체크한 것을 한 글로 모은다). 관리자 하나에 레인이 여럿이면
//   레인마다 한 줄인 한 글(같은 때 여러 글을 보내지 않는다).
// - 멈춤 재촉: 모인 것이 없고 열린 head 항목이 열린 마일스톤에 남았거나 focus가 모두 체크됐는데 닫히지 않았고, 조건이 모두 풀린 채(관리자의
//   마지막 턴 끝에서) nudgeMs(laneNudgeMin, 기본 10분)가 지나면 그 서명으로 한 번(nudgeSig). 같은 서명으로 두 번 재촉하지 않는다(판이 깨운 것은 진행이 아니다).
// - 멈춤 알림: 재촉 뒤 관리자의 턴이 끝났는데 서명이 재촉 때와 같고(관리자가 그 뒤 새 일을 맡기지도 않았고) 막는 조건이 없으면 stalled { since, why: no_progress }와
//   사람 카드 한 장. 서명이 바뀌거나 사람이 관리자에게 글을 보내면 풀리고 카드는 판이 닫는다.
// - 안전망: 사람 입력 없이 판이 그 관리자를 연속 cap번(laneWakeCap, 기본 8, 진행 깨우기와 재촉을 합쳐, 관리자마다) 깨웠으면 더 깨우지 않고 stalled { why: cap }과 카드.
//   사람이 관리자에게 글을 보내면 0으로(decisions.onHuman이 부른다: 명령 바·휴대폰·터미널에 직접 친 글).
// - 관리자 없음: 켠 진행 레인의 관리자가 닫혔으면 사람 카드 한 장(레인마다 한 번). 관리자가 바뀌거나 같은 세션이 돌아오면 풀리고 카드를 닫는다.
//   잠든 관리자는 닫힌 것이 아니다(깨우는 글이 대기열을 거쳐 깨운다). 깨우는 글은 잠재우기를 막지 않는다(사람 활동으로 치지 않는다).
// - 판정은 이벤트(세션 방송·전달·레인 바뀜·일 바뀜)에서 그 자리에서 하지 않고 타이머로 미뤄 한 번 돈다(P369: 전달 → 세션 방송 → 판정으로 되돌아 들어가 글을 여러 번 넣지 않게).
//   느린 시계(tickMs)와 다음 때가 된 레인의 시각에 맞춘 타이머 하나.
// - 카드: resource-guard의 판 카드와 같은 길(decisions 표, kind guard, 세션 ID LANE_SID, guard { scope: 'lane', planId, no, name, why, open, at }).
//   질문 글은 판 언어(설정 language)로. 웹 푸시는 PC 카드처럼 카드마다 한 번(decisions push).
// - 재기: 이벤트 lane_wake { planId, why: progress | nudge, wakes }, lane_stall { planId, why }, lane_orphan { planId }.
// - P504(레인 개편 M2.3, 설계 lane-rework s2-contract 1절): 막는 카드를 두 갈래로 센다. 모인 것 깨우기(진행 깨우기)는 관리자가 손으로 만든
//   답 기다리는 카드(atrium ask·todo --check·--tell) 가운데 --no-wait(timing next)가 아닌 것만 막는다. 자동 카드(할 일 정리·규칙)와 --no-wait 카드는
//   막지 않고(사람이 미룬 손 카드도, 판이 둔 카드(예약 놓침 카드)도 막지 않는다), 깨우는 글에 "사람에게 물은 것 n개는 아직 답이 없다" 한 줄을 싣는다(사람과 대화하는 관리자의 답이 질문으로 끝나 자동 카드가 열리면
//   깨우기가 늘 막혔다). 멈춤 재촉·멈춤 판정은 그대로 모든 답 기다리는 카드가 막는다(사람을 기다리는 것은 멈춤이 아니다). 조건이 풀린 때도 갈래마다 센다.
// - P504 깨운 흔적: 깨우는 글이 들어가면(confirmed·unconfirmed) 레인마다 바뀜 기록(plan_log)에 op wake 한 줄("보드가 깨움: @관리자, 바뀜 n" /
//   "보드가 재촉함: @관리자")과 plan.changed 한 번. rev는 올리지 않고(P500 일 줄과 같은 길) 서명·모으기에 들어가지 않는다. 실패·취소된 글은 줄을 쓰지 않는다.
import crypto from 'node:crypto';
import { planSummary, unreadyCriteria } from './plan.mjs';
import { deriveState } from './state.mjs';
import { shownName } from './session-label.mjs';
import { LANE_GUIDE_CMD } from './lane-guide.mjs'; // P504
import { BOARD_PREFIX } from './text.mjs';
import { sessionLangOf, boardLangOfBackend } from './lang.mjs';
import { t as tl } from './texts/lane.mjs'; // P513: 깨우는 글·재촉·[목표] 줄은 관리자 세션의 언어, 깨운 흔적(바뀜 기록)은 판 언어

export const LANE_SID = '@lane'; // 레인 카드의 세션 ID(판 세션이 아니다. decisions.mjs openAll이 따로 받는다)
export const isLaneCard = (d) => !!d && d.kind === 'guard' && (d.sessionId === LANE_SID || !!(d.guard && d.guard.scope === 'lane'));
export const DRIVE_DEFAULTS = { wakeSec: 60, nudgeMin: 10, cap: 8 };
export const DRIVE_TICK_MS = 30_000;
export const POKE_MS = 50; // 이벤트 뒤 판정까지(같은 때의 이벤트를 한 번으로)
export const STALL_GRACE_MS = 5000; // 재촉 뒤 턴 끝에서 멈춤을 판정하기까지(턴 끝 답의 자동 카드가 생길 틈. 할 일 정리가 도는 동안은 decisions.settling이 더 막는다)
export const WAKE_HEAD = BOARD_PREFIX; // P513: 판 알림 머리 하나(text.mjs)
const BUSY = new Set(['working', 'starting']);
const HUMAN = new Set(['waiting', 'trust_wait']);
// 사람의 답을 기다리는 카드(결정·확인·--tell 실행. 나중에·tell 없는 실행·판 카드는 아니다)
export const waitsAnswer = (d) => !!d && (d.kind === 'decide' || d.kind === 'check' || (d.kind === 'do' && !!d.tell));
const oneLine = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

// ---------- 순수 함수 ----------
// 진행 서명: 레인 상태, 마일스톤 상태, 항목별(체크, P500 일 상태, 일 수). 판 자신의 값(깨운 수, 시각, rev, 바뀜 기록)은 넣지 않는다
export function progressSig(r, work = {}) {
  const doc = (r && r.doc) || { milestones: [] };
  const v = [r ? r.status : null, (doc.milestones || []).map((m) => [m.code, m.state, (m.items || []).map((it) => { const w = work[it.id]; return [it.id, !!it.done, w ? w.state : null, w && w.units ? w.units.length : 0]; })])];
  // P503: 기준 상태도 진행이다(기준이 통과하면 진행). 기준이 하나도 없는 레인은 서명 값이 고치기 전과 같다(판을 올린 뒤 가짜 진행이 없게)
  // P507: 확인 요청(ready)도 진행이다. 요청이 없는 기준은 고치기 전과 같은 값(판을 올린 뒤 가짜 진행이 없게)
  if ((doc.milestones || []).some((m) => m.criteria && m.criteria.length)) v.push(doc.milestones.map((m) => [m.code, (m.criteria || []).map((c) => (c.ready ? [c.id, c.state, 'r'] : [c.id, c.state]))]));
  return crypto.createHash('sha1').update(JSON.stringify(v)).digest('hex').slice(0, 16);
}
// 재촉할 일이 남았나: 열린 마일스톤의 체크 안 된 head 항목 수, focus가 모두 체크됐는데 닫히지 않았나
export function openWork(doc) {
  const ms = (doc && doc.milestones) || [];
  const head = ms.filter((m) => m.state !== 'done').flatMap((m) => (m.items || []).filter((it) => !it.done && it.who !== 'user').map((it) => it.id));
  const f = doc && doc.focus ? ms.find((m) => m.code === doc.focus) : null;
  const focusDone = !!(f && f.state !== 'done' && f.items && f.items.length && f.items.every((it) => it.done));
  return { head, focusDone, any: head.length > 0 || focusDone, open: ms.filter((m) => m.state !== 'done').reduce((n, m) => n + (m.items || []).filter((it) => !it.done).length, 0) };
}
// 레인 한 줄(실어 보내기와 깨우는 글이 같이 쓴다). 사람의 바뀜만이면 P306 noteLine과 같은 꼴
// P513: lang = 받는 관리자의 언어(빼면 ko). 낱말 묶음(human·work)은 저장된 글 그대로
export function driveLine({ name, human = [], work = [], focus = null, lang = 'ko' }) {
  const h = [...new Set(human.filter(Boolean))], w = [...new Set(work.filter(Boolean))];
  const parts = [...(h.length ? [h.join(', ') + tl(lang, 'byUser')] : []), ...w];
  return tl(lang, 'goalHead') + ' ' + name + ' ' + (parts.length ? parts.join(', ') : tl(lang, 'changed')) + (focus ? ' · ' + focus.code + ' ' + focus.done + '/' + focus.total : '');
}
// 판 알림 글. lanes: [{ no, name, why: progress|nudge, bits, open, focus, items(재촉: 남은 head 항목), pick(--plan을 붙일까) }]
//   o.unanswered: 답 없는 열린 카드 수(P504: 자동·--no-wait 카드는 깨우기를 막지 않으니 글에 적는다)
//   P513: o.lang = 받는 관리자의 언어(빼면 ko)
export function wakeText(lanes, o = {}) {
  const L = []; const lang = o.lang || 'ko';
  const progress = lanes.filter((l) => l.why === 'progress'), nudge = lanes.filter((l) => l.why === 'nudge');
  const tail = (l) => tl(lang, 'open', { n: l.open }) + (l.focus ? ' · focus ' + l.focus.code + ' ' + l.focus.done + '/' + l.focus.total : '') + (Number(l.unready) > 0 ? tl(lang, 'unready', { n: l.unready }) : ''); // P507
  const lane = (l) => tl(lang, 'lane', { no: l.no, name: l.name });
  if (progress.length) {
    L.push(WAKE_HEAD + ' ' + tl(lang, 'wakeHead', { n: progress.length }));
    for (const l of progress) L.push('- ' + lane(l) + ': ' + l.bits.join(', ') + tail(l));
  }
  if (nudge.length) {
    L.push((progress.length ? '' : WAKE_HEAD + ' ') + tl(lang, 'nudgeHead'));
    for (const l of nudge) L.push('- ' + lane(l) + ': ' + (l.focusDone ? tl(lang, 'focusDone', { code: l.focus.code }) : tl(lang, 'itemsLeft', { items: l.items.slice(0, 6).join(', '), more: l.items.length > 6 ? l.items.length - 6 : 0 })) + tail(l));
  }
  const pl = lanes.some((l) => l.pick) ? tl(lang, 'pickPlan') : '';
  const n = Number(o.unanswered) || 0;
  if (n > 0) L.push(tl(lang, 'unanswered', { n })); // P504
  L.push(tl(lang, 'canDo', { pl, cmd: LANE_GUIDE_CMD })); // P504: 가장 흔한 둘만
  return L.join('\n');
}
// 카드 글(판 언어). g: { no, name, why, open, owner, cap, idleMin }. 레인 이름·세션 이름에 조사를 붙이지 않는다(쌍점 꼴: "레인 #2 결제: …")
export function laneCardText(g, lang = 'en') {
  const lane = '#' + g.no + ' ' + g.name;
  const who = g.owner ? '@' + g.owner : '?';
  const idle = Number(g.idleMin) > 0 ? g.idleMin : null;
  if (lang === 'ko') return tl('ko', 'card.' + (g.why === 'orphan' || g.why === 'cap' ? g.why : 'stall'), { lane, who, open: g.open, cap: g.cap, idle }); // P513: ko 글은 사전(en 갈래는 아래 그대로)
  const items = g.open + (Number(g.open) === 1 ? ' open item' : ' open items');
  if (g.why === 'orphan') return 'Lane ' + lane + ': the manager session was closed (' + who + '). ' + items + '. Open the lane to set a manager again or pause the lane.';
  if (g.why === 'cap') return 'Lane ' + lane + ': wake limit reached. The board woke the manager (' + who + ') ' + g.cap + ' times in a row without your input. ' + items + '.';
  return 'Lane ' + lane + ': no progress' + (idle ? ' for ' + idle + ' min' : '') + '. The board nudged the manager (' + who + ') once and nothing changed. ' + items + '.';
}
const EMPTY = () => ({ pending: { human: [], work: [] }, pendingAt: null, nudgeSig: null, nudgeAt: null, stalled: null, orphan: null });
const hasPending = (row) => !!(row && row.pending && (row.pending.human.length || row.pending.work.length));
// 모인 조각 [열쇠, 글] 목록에 더한다(같은 열쇠는 지우고 끝에: 나중 것, 나중 차례)
function addBits(list, bits) { const m = new Map(list); for (const [k, v] of bits) { m.delete(k); m.set(k, v); } return [...m]; }

export class LaneDrive {
  // b: 백엔드(sessions, store, queue, plans, laneWork, decisions, childAsks?, features?, cfg?, log). opts: { now, wakeMs, nudgeMs, cap, tickMs, pokeMs }
  constructor(b, opts = {}) {
    this.b = b; this.o = opts;
    this.now = opts.now || (() => Date.now());
    this.prev = new Map(); // 세션 ID → 마지막으로 본 상태
    this.turnStart = new Map(); this.turnEnd = new Map(); // 세션 ID → 턴 시작·끝 시각(메모리. 다시 뜨면 판이 뜬 때부터 센다)
    this.clearSince = new Map(); // 관리자 ID → 막는 조건이 모두 풀린 때(재촉·멈춤 판정 갈래)
    this.clearWake = new Map(); // P504: 관리자 ID → 모인 것 깨우기 갈래의 막는 조건이 풀린 때(자동·--no-wait 카드는 막지 않는다)
    this.rides = new Map(); // 전달 ID → { owner, back: [{ planId, pending }], nudge: [{ planId, sig, at }] }
    // delivery-fu 1: 판 DB(deliveries.ride_notes.lane)에도 둔다. 다시 뜬 판이 끝나지 않은 깨움을 읽어, 취소·실패하면 되돌린다
    try { for (const r of this.store() && this.store().activeRideNotes ? this.store().activeRideNotes('lane') : []) this.rides.set(r.deliveryId, r.value); } catch (e) { this.log('lane drive rides load error', e && e.stack); }
    this.startedAt = this.now();
    this.owners = new Map(); // 관리자 ID → 켠 진행 레인 ID들(전달마다 레인 표를 읽지 않게. 뜰 때·레인이 바뀔 때·판정마다 다시 짓는다)
    try { this.reindex(this.store().plans()); } catch {}
    this.timer = null; this.dueAt = 0; this.stopped = false; this.busy = false;
    this.wireQueue(b.queue);
    this.schedule(opts.firstMs ?? this.tickMs());
  }
  store() { return this.b.store; }
  settings() { try { const f = this.b.features; return f && f.settings ? f.settings.get() : {}; } catch { return {}; } }
  // P513: 관리자가 받는 글의 언어(세션 언어), 저장하는 기록 줄의 언어(판 언어)
  boardLang() { return boardLangOfBackend(this.b); }
  langOfId(id) { let s = this.b.sessions.get(id); if (!s) try { s = this.store().getSession ? this.store().getSession(id) : null; } catch { s = null; } return sessionLangOf(s, this.boardLang()); }
  cfgN(k) { const v = this.b.cfg ? Number(this.b.cfg[k]) : NaN; return Number.isFinite(v) && v > 0 ? v : null; }
  setN(k, d) { const v = Number(this.settings()[k]); return Number.isFinite(v) && v >= 0 ? v : d; }
  wakeMs() { return this.o.wakeMs ?? this.cfgN('laneWakeMs') ?? this.setN('laneWakeSec', DRIVE_DEFAULTS.wakeSec) * 1000; }
  nudgeMs() { return this.o.nudgeMs ?? this.cfgN('laneNudgeMs') ?? this.setN('laneNudgeMin', DRIVE_DEFAULTS.nudgeMin) * 60_000; }
  cap() { return this.o.cap ?? Math.max(1, this.setN('laneWakeCap', DRIVE_DEFAULTS.cap)); }
  tickMs() { return this.o.tickMs ?? this.cfgN('laneTickMs') ?? DRIVE_TICK_MS; }
  stallGraceMs() { return this.o.stallGraceMs ?? STALL_GRACE_MS; }
  reindex(all) {
    const m = new Map();
    for (const r of all || []) if (r.drive && r.owner && r.status === 'active' && !r.deletedAt) { if (!m.has(r.owner)) m.set(r.owner, new Set()); m.get(r.owner).add(r.planId); }
    this.owners = m;
  }
  log(...a) { try { this.b.log && this.b.log(...a); } catch {} }
  event(sid, kind, data) { try { this.store().addEvent(sid || null, kind, data); } catch {} }

  // ---------- 판 기록 ----------
  row(planId) { let r = null; try { r = this.store().getPlanDrive(planId); } catch {} return r ? { ...EMPTY(), ...r, pending: { human: [], work: [], ...(r.pending || {}) } } : EMPTY(); }
  save(planId, row) { this.store().putPlanDrive(planId, row, this.now()); }
  wakesOf(sid) { try { const m = this.store().getMeta('laneWakes') || {}; return Number(m[sid]) || 0; } catch { return 0; } }
  setWakes(sid, n) { try { const m = this.store().getMeta('laneWakes') || {}; if (n) m[sid] = n; else delete m[sid]; this.store().setMeta('laneWakes', m); } catch {} }
  lane(planId) { const r = this.store().getPlan(planId); return r && !r.deletedAt ? r : null; }
  // 레인 보기에 붙는 칸
  viewOf(r) { const row = r && r.drive ? this.row(r.planId) : null; return { drive: !!(r && r.drive), stalled: row && row.stalled ? { since: row.stalled.since, why: row.stalled.why } : null }; }
  emit(r) { try { if (this.b.plans) this.b.plans.emit(this.lane(r.planId) || r, { changes: [] }); } catch {} }

  // ---------- 모으기 ----------
  // 사람의 바뀜(plan-notify onHuman이 켠 레인이면 부른다). bits: [[열쇠, 글]]
  gatherHuman(r, bits) {
    if (!r || !r.drive) return false;
    if (r.owner) this.onHuman(r.owner); // 사람이 레인을 고친 것도 사람 입력이다(연속 깨운 수 0)
    if (r.status === 'active' && bits.length) { const row = this.row(r.planId); if (!hasPending(row)) row.pendingAt = this.now(); row.pending.human = addBits(row.pending.human, bits); this.save(r.planId, row); }
    this.poke();
    return true;
  }
  // 판이 git으로 확인한 합침(lane-work touch). bits: [[열쇠, 글]]
  gatherWork(r, bits) {
    if (!r || !r.drive || r.status !== 'active' || !bits.length) return false;
    const row = this.row(r.planId); if (!hasPending(row)) row.pendingAt = this.now(); row.pending.work = addBits(row.pending.work, bits); this.save(r.planId, row);
    this.poke();
    return true;
  }
  // 관리자에게 가는 글에 실을 줄(plan-notify take가 부른다). 꺼내면 비운다 → { lines, back } | null
  takeFor(owner) {
    if (!owner || !this.owners.has(owner) || !this.b.sessions.has(owner)) return null; // 켠 레인이 없는 세션은 표를 읽지 않는다
    const lines = []; const back = [];
    for (const r of this.ownedLanes(owner)) {
      const row = this.row(r.planId);
      if (!hasPending(row)) continue;
      lines.push(this.lineOf(r, row, this.langOfId(owner)));
      back.push({ planId: r.planId, pending: row.pending });
      row.pending = { human: [], work: [] }; row.pendingAt = null; this.save(r.planId, row);
    }
    if (!lines.length) return null;
    this.event(owner, 'lane_ride', { lanes: back.map((x) => x.planId) });
    return { lines, back };
  }
  lineOf(r, row, lang = 'ko') {
    const s = planSummary(r.doc, this.now());
    return driveLine({ name: r.name, human: row.pending.human.map(([, v]) => v), work: row.pending.work.map(([, v]) => v), focus: s && s.focus ? s.focus : null, lang });
  }
  // 실린 전달이 실패·취소됐다: 되돌린다(그새 모인 것이 나중이라 이긴다)
  restore(back) {
    for (const x of back || []) {
      const r = this.lane(x.planId);
      if (!r || !r.drive || r.status !== 'active') continue;
      const row = this.row(x.planId);
      if (!hasPending(row)) row.pendingAt = this.now();
      row.pending = { human: addBits(x.pending.human || [], row.pending.human), work: addBits(x.pending.work || [], row.pending.work) };
      this.save(x.planId, row);
    }
    this.poke();
  }
  ownedLanes(owner) {
    const ids = this.owners.get(owner);
    if (!ids) return [];
    const out = [];
    for (const id of ids) { let r = null; try { r = this.store().getPlan(id); } catch {} if (r && !r.deletedAt && r.drive && r.owner === owner && r.status === 'active') out.push(r); }
    return out;
  }

  // 깨운 전달의 몫을 적는다(메모리 + 판 DB)
  keepRide(deliveryId, ride) {
    this.rides.set(deliveryId, ride);
    try { if (this.store().setDeliveryRideNote) this.store().setDeliveryRideNote(deliveryId, 'lane', ride); } catch (e) { this.log('lane drive rides save error', e && e.stack); }
  }

  // ---------- 이벤트(모두 미뤄서 판정) ----------
  wireQueue(q) {
    if (!q || typeof q.on !== 'function' || this.wiredQueue === q) return;
    this.wiredQueue = q;
    q.on('delivery', (e) => { try { this.onDelivery(e); } catch (err) { this.log('lane drive delivery error', err && err.stack); } });
  }
  onDelivery(e) {
    if (!e) return;
    const fin = ['confirmed', 'unconfirmed', 'failed', 'cancelled'].includes(e.status);
    const ride = this.rides.get(e.deliveryId);
    if (ride && fin) {
      this.rides.delete(e.deliveryId);
      if (e.status === 'confirmed' || e.status === 'unconfirmed') this.writeTrace(ride.trace);
      if (e.status === 'failed' || e.status === 'cancelled') {
        this.restore(ride.back);
        if (ride.counted) { const n = this.wakesOf(ride.owner); if (n > 0) this.setWakes(ride.owner, n - 1); } // 들어가지 않은 깨움은 세지 않는다
        for (const n of ride.nudge) { const row = this.row(n.planId); if (row.nudgeAt === n.at) { row.nudgeSig = n.was; row.nudgeAt = n.wasAt; this.save(n.planId, row); } }
        this.event(ride.owner, 'lane_wake_back', { deliveryId: e.deliveryId, status: e.status });
      }
    }
    if (fin) this.poke();
  }
  // P504: 깨운 흔적(바뀜 기록 한 줄, rev 그대로, plan.changed 한 번). 서명(progressSig)은 바뀜 기록을 넣지 않고 모으기는 사람·일 바뀜만 받으니 이 줄은 다시 깨우지 않는다
  writeTrace(trace) {
    for (const t of trace || []) {
      try {
        const r = this.lane(t.planId); if (!r) continue;
        const at = this.now(); const changes = [{ op: 'wake', ref: null, summary: t.summary }];
        this.store().addPlanWorkLog(r.planId, r.wsKey, at, r.rev, { op: 'wake', ref: null, summary: t.summary, by: 'board', via: 'agent', manager: null });
        if (this.b.plans) this.b.plans.emit(r, { by: 'board', via: 'agent', at, manager: null, changes });
      } catch (err) { this.log('lane wake trace error', err && err.stack); }
    }
  }
  // 세션 상태(Branch의 bus 'session'): 턴 시작·끝만 적고 판정은 미룬다
  onSession(s, sum) {
    const sid = s.sessionId; const st = sum && sum.state;
    const prev = this.prev.get(sid); this.prev.set(sid, st);
    if (prev === st) return;
    if (st === 'working' && prev !== 'working' && !HUMAN.has(prev)) this.turnStart.set(sid, this.now());
    if (prev === 'working' && (st === 'ready' || st === 'error')) this.turnEnd.set(sid, this.now());
    if (HUMAN.has(prev) && (st === 'ready' || st === 'error') && (this.turnStart.get(sid) || 0) > (this.turnEnd.get(sid) || 0)) this.turnEnd.set(sid, this.now()); // 사람의 답을 거쳐 끝난 턴(working → waiting → ready)도 턴 끝
    this.poke();
  }
  onClosed(s) { const id = s && (s.sessionId || s); this.prev.delete(id); this.clearSince.delete(id); this.clearWake.delete(id); this.poke(); }
  // 사람이 그 세션에 글을 보냈다(decisions.onHuman: 명령 바·휴대폰·터미널): 연속 깨운 수 0, 그 관리자의 멈춤 풀기
  onHuman(sid) {
    if (!sid) return;
    if (this.wakesOf(sid)) this.setWakes(sid, 0);
    for (const r of this.ownedLanes(sid)) {
      const row = this.row(r.planId);
      if (!row.stalled && !row.nudgeSig) continue;
      if (row.stalled) this.unstall(r, row, 'human');
      row.nudgeSig = null; row.nudgeAt = null; this.save(r.planId, row);
    }
    this.poke();
  }
  // 레인 상태·관리자·drive가 바뀌었다(plan-board): 진행이 아니면 모인 것을 버린다
  onLane(r) {
    if (!r) return;
    try { this.reindex(this.store().plans()); } catch {}
    if (!r.drive || r.status !== 'active' || r.deletedAt) this.dropLane(r);
    this.poke();
  }
  dropLane(r) {
    let row = null; try { row = this.store().getPlanDrive(r.planId); } catch {}
    if (!row) return;
    row = this.row(r.planId);
    if (!hasPending(row) && !row.stalled && !row.orphan && !row.nudgeSig && !row.nudgeAt && !row.pendingAt) return; // 거둘 것이 없으면 쓰지 않는다
    if (row.stalled) this.unstall(r, row, 'lane');
    if (row.orphan) this.unorphan(r, row, 'lane');
    row.pending = { human: [], work: [] }; row.pendingAt = null; row.nudgeSig = null; row.nudgeAt = null;
    this.save(r.planId, row);
  }
  poke(ms = this.o.pokeMs ?? POKE_MS) { this.schedule(ms); }
  schedule(ms) {
    if (this.stopped) return;
    const at = this.now() + Math.max(0, ms);
    if (this.timer && this.dueAt <= at) return;
    if (this.timer) clearTimeout(this.timer);
    this.dueAt = at;
    this.timer = setTimeout(() => { this.timer = null; this.dueAt = 0; this.run(); }, Math.max(0, ms));
    if (this.timer.unref) this.timer.unref();
  }
  run() {
    if (this.stopped || this.busy) return;
    this.busy = true;
    let next = this.tickMs();
    try { const n = this.evaluate(); if (n != null) next = Math.min(next, Math.max(20, n - this.now())); } catch (e) { this.log('lane drive error', e && e.stack); }
    finally { this.busy = false; }
    this.schedule(next);
  }
  stop() { this.stopped = true; if (this.timer) clearTimeout(this.timer); this.timer = null; }

  // ---------- 판정 ----------
  // 관리자를 깨우면 안 되는 까닭 | null. o.wake: 모인 것 깨우기(P504: 손으로 만든, --no-wait 아닌 답 기다리는 카드만 막는다). 없으면 재촉·멈춤 판정(모든 답 기다리는 카드)
  blockedWhy(owner, o = {}) {
    const b = this.b; const s = b.sessions.get(owner);
    if (!s) return 'closed';
    if (b.killing && b.killing.has(owner)) return 'closing';
    const asleep = !!(s.rt && s.rt.sleep);
    const state = asleep ? 'sleeping' : deriveState(s.rt).state;
    if (BUSY.has(state)) return 'working';
    if (HUMAN.has(state)) return 'human';
    if (state === 'exited') return 'exited';
    let cards = [];
    try { cards = this.store().openDecisions(owner); } catch {}
    const later = (d) => { try { return !!(b.decisions && b.decisions.isDeferred && b.decisions.isDeferred(d)); } catch { return false; } }; // P504: 사람이 미룬(나중에) 카드
    const boardMade = (d) => !!(b.decisions && b.decisions.claims && b.decisions.claims.has(d.id)); // P504: 판이 관리자 세션에 둔 카드(P396 예약 놓침 카드). P509: 합의 카드는 걷었다
    if (cards.some((d) => waitsAnswer(d) && (!o.wake || (!d.auto && d.timing !== 'next' && !later(d) && !boardMade(d))))) return 'card';
    try { if (b.decisions && b.decisions.settling && b.decisions.settling(owner, { wake: !!o.wake })) return 'settling'; } catch {} // 턴 끝 답을 자동 카드로 정하는 중(card-replies: 자동 카드를 기다리는 3분은 깨우기를 막지 않는다)
    for (const c of b.sessions.values()) { const r = c.rt && c.rt.askRoute; if (r && r.parentId === owner && !r.escalated) return 'child_ask'; }
    try { if (this.store().openUnitsFromCount(owner) > 0) return 'units'; } catch {}
    if (b.queue && b.queue.pending(owner) > 0) return 'queued';
    return null;
  }
  // 모든 켠 레인을 본다 → 다음에 볼 때(ms 시각) | null
  evaluate() {
    const st = this.store(); const now = this.now(); const b = this.b;
    let all = []; try { all = st.plans(); } catch { return null; }
    this.reindex(all);
    // 지운 레인·끈 레인의 남은 기록
    let rows = []; try { rows = st.planDrives(); } catch {}
    const live = new Set(all.filter((r) => r.drive).map((r) => r.planId));
    for (const x of rows) if (!live.has(x.planId)) { const r = st.getPlan(x.planId); if (r) this.dropLane(r); else st.deletePlanDrive(x.planId); }
    const groups = new Map();
    for (const r of all) {
      if (!r.drive) continue;
      if (r.status !== 'active') { this.dropLane(r); continue; }
      const row = this.row(r.planId);
      if (!r.owner) { if (row.orphan) { this.unorphan(r, row, 'none'); this.save(r.planId, row); } continue; }
      if (!b.sessions.has(r.owner)) { this.orphanCheck(r, row); continue; }
      if (row.orphan) { this.unorphan(r, row, 'back'); this.save(r.planId, row); }
      if (!groups.has(r.owner)) groups.set(r.owner, []);
      groups.get(r.owner).push(r);
    }
    let next = null;
    const due = (t) => { if (next == null || t < next) next = t; };
    for (const [owner, lanes] of groups) {
      const why = this.blockedWhy(owner);
      const whyWake = why === 'card' || why === 'settling' ? this.blockedWhy(owner, { wake: true }) : why; // P504: 모인 것 깨우기는 손으로 만든 기다리는 카드만 막는다
      // 재촉 뒤의 턴 끝: 서명이 같으면 멈춤(막는 조건이 있으면 기다린다. 자동 카드도 막는다)
      for (const r of lanes) this.judgeAfterNudge(r, owner, why);
      if (whyWake) { this.clearSince.delete(owner); this.clearWake.delete(owner); continue; }
      if (!this.clearWake.has(owner)) this.clearWake.set(owner, now);
      if (why) this.clearSince.delete(owner); else if (!this.clearSince.has(owner)) this.clearSince.set(owner, now);
      const end = this.turnEnd.get(owner) || this.startedAt;
      const quietWake = Math.max(this.clearWake.get(owner), end);
      const quiet = why ? null : Math.max(this.clearSince.get(owner), end); // 재촉 갈래(답 기다리는 카드가 열렸으면 재촉하지 않는다)
      const want = [];
      const work = (r) => { try { return b.laneWork ? b.laneWork.viewOf(r).work : {}; } catch { return {}; } };
      for (const r of lanes) {
        const row = this.row(r.planId);
        const sig = progressSig(r, work(r));
        if (row.stalled) {
          if (row.stalled.why === 'no_progress' && row.stalled.sig !== sig) { this.unstall(r, row, 'progress'); row.nudgeSig = null; row.nudgeAt = null; this.save(r.planId, row); }
          else continue;
        }
        // 첫 바뀜에서 wakeMs 동안 모아 한 글로(조건이 풀린 때가 더 나중이면 그때부터)
        if (hasPending(row)) { const t = Math.max(quietWake, row.pendingAt || 0) + this.wakeMs(); if (now >= t) want.push({ r, row, sig, why: 'progress' }); else due(t); continue; }
        if (quiet == null) continue;
        const ow = openWork(r.doc);
        if (!ow.any || row.nudgeSig === sig) continue;
        const t = quiet + this.nudgeMs();
        if (now >= t) want.push({ r, row, sig, why: 'nudge', ow, quiet }); else due(t);
      }
      if (want.length) this.wake(owner, want);
    }
    return next;
  }
  judgeAfterNudge(r, owner, why) {
    const row = this.row(r.planId);
    if (!row.nudgeAt || row.stalled) return;
    const now = this.now();
    const t0 = this.turnStart.get(owner), t1 = this.turnEnd.get(owner);
    const turned = t0 && t1 && t0 >= row.nudgeAt && t1 >= t0; // 재촉 뒤에 시작해 끝난 턴을 판이 봤다
    // 판이 그 턴을 못 봤으면(판이 꺼진 사이 턴이 끝남) 재촉(또는 판이 다시 뜬 때)에서 nudgeMs 동안 조용하면 판정한다
    const quiet = !turned && (!t0 || t0 < row.nudgeAt) && now - Math.max(row.nudgeAt, this.startedAt) >= this.nudgeMs();
    if (!turned && !quiet) return;
    if (turned && now - t1 < this.stallGraceMs()) { this.schedule(t1 + this.stallGraceMs() - now); return; } // 턴 끝 답이 카드가 될 틈
    if (why) return; // 일하거나 사람을 기다리는 중(자동 카드를 정하는 중 포함): 다음에 본다
    let made = 0; try { made = this.store().unitsFromSince ? this.store().unitsFromSince(owner, row.nudgeAt) : 0; } catch {}
    let work = {}; try { work = this.b.laneWork ? this.b.laneWork.viewOf(r).work : {}; } catch {}
    const sig = progressSig(r, work);
    if (made || sig !== row.nudgeSig) { row.nudgeAt = null; if (made) row.nudgeSig = null; this.save(r.planId, row); return; } // 관리자가 일을 맡겼거나 바뀌었다: 진행
    this.stall(r, row, 'no_progress', sig);
  }
  // 한 관리자에게 한 글. want: [{ r, row, sig, why, ow? }]
  wake(owner, want) {
    if (this.stopped) return null;
    const b = this.b; const now = this.now();
    const n0 = this.wakesOf(owner);
    if (n0 >= this.cap()) { for (const w of want) this.stall(w.r, w.row, 'cap', w.sig); return null; }
    const many = this.ownedLanes(owner).length > 1;
    const lang = this.langOfId(owner); const bl = this.boardLang(); // P513
    const back = []; const nudge = []; const lanes = [];
    for (const w of want) {
      const r = w.r; const row = w.row; const s = planSummary(r.doc, now);
      const ow = w.ow || openWork(r.doc);
      const base = { no: r.no, name: r.name, why: w.why, open: ow.open, focus: s && s.focus ? s.focus : null, pick: many, unready: unreadyCriteria(r.doc).length }; // P507
      if (w.why === 'progress') {
        lanes.push({ ...base, bits: [...row.pending.human.map(([, v]) => v + tl(lang, 'byUser')), ...row.pending.work.map(([, v]) => v)] });
        back.push({ planId: r.planId, pending: row.pending }); row.pending = { human: [], work: [] }; row.pendingAt = null;
      } else {
        lanes.push({ ...base, items: ow.head, focusDone: ow.focusDone });
        nudge.push({ planId: r.planId, at: now, was: row.nudgeSig, wasAt: row.nudgeAt });
        row.nudgeSig = w.sig; row.nudgeAt = now; row.quietAt = w.quiet || null;
      }
      this.save(r.planId, row);
    }
    let unanswered = 0; try { unanswered = this.store().openDecisions(owner).filter(waitsAnswer).length; } catch {}
    const text = wakeText(lanes, { unanswered, lang });
    this.wireQueue(b.queue); // P504: 판은 Branch(곧 LaneDrive)를 대기열보다 먼저 만든다(backend.mjs). 생성자에서 못 단 대기열 손을 처음 넣을 때 단다(없으면 흔적·되돌리기가 돌지 않는다)
    const d = b.queue.enqueue(owner, text, { origin: { kind: 'board' } });
    const who = '@' + (this.nameOf(owner) || '?');
    const trace = lanes.map((l, i) => ({ planId: want[i].r.planId, summary: l.why === 'progress' ? tl(bl, 'woke', { who, n: l.bits.length }) : tl(bl, 'nudged', { who }) })); // P513: 저장하는 줄이라 판 언어 // P504: 들어간 뒤 바뀜 기록에
    this.keepRide(d.deliveryId, { owner, back, nudge, counted: true, trace });
    this.setWakes(owner, n0 + 1);
    for (const w of want) this.event(owner, 'lane_wake', { planId: w.r.planId, why: w.why, wakes: n0 + 1, deliveryId: d.deliveryId });
    this.log('lane wake → ' + this.nameOf(owner) + ': ' + want.map((w) => '#' + w.r.no + ' ' + w.why).join(', ') + ' (' + (n0 + 1) + ')');
    return d;
  }
  nameOf(id) { const s = this.b.sessions.get(id); if (s) return shownName(s) || s.name; let r = null; try { r = this.store().getSession ? this.store().getSession(id) : null; } catch {} return r ? shownName(r) || r.name : null; }

  // ---------- 멈춤·관리자 없음 카드 ----------
  stall(r, row, why, sig) {
    if (row.stalled) return;
    const now = this.now();
    const card = this.makeCard(r, why, row);
    row.stalled = { since: now, why, sig, card: card ? card.id : null };
    this.save(r.planId, row);
    this.event(r.owner, 'lane_stall', { planId: r.planId, why });
    this.log('lane stalled #' + r.no + ' ' + r.name + ' (' + why + ')');
    this.emit(r);
  }
  unstall(r, row, via) {
    if (!row.stalled) return;
    if (row.stalled.card) this.closeCard(row.stalled.card, via);
    this.event(r.owner, 'lane_stall_end', { planId: r.planId, why: row.stalled.why, via });
    row.stalled = null;
    this.emit(r);
  }
  orphanCheck(r, row) {
    if (row.orphan && row.orphan.owner === r.owner) return;
    let srow = null; try { srow = this.store().getSession ? this.store().getSession(r.owner) : null; } catch {}
    if (srow && !srow.closedAt) return; // 판에 아직 올라오지 않은 세션(뜨는 중)은 닫힌 것이 아니다
    if (row.orphan) this.unorphan(r, row, 'owner');
    const card = this.makeCard(r, 'orphan');
    row.orphan = { at: this.now(), owner: r.owner, card: card ? card.id : null };
    this.save(r.planId, row);
    this.event(r.owner, 'lane_orphan', { planId: r.planId });
    this.log('lane orphan #' + r.no + ' ' + r.name);
  }
  unorphan(r, row, via) {
    if (!row.orphan) return;
    if (row.orphan.card) this.closeCard(row.orphan.card, via);
    row.orphan = null;
  }
  makeCard(r, why, row = null) {
    const d = this.b.decisions; if (!d) return null;
    const now = this.now();
    const idleMin = why === 'no_progress' && row && row.quietAt ? Math.max(1, Math.round((now - row.quietAt) / 60_000)) : null;
    const g = { scope: 'lane', planId: r.planId, no: r.no, name: r.name, why, open: openWork(r.doc).open, owner: this.nameOf(r.owner), at: now, ...(idleMin ? { idleMin } : {}), ...(why === 'cap' ? { cap: this.cap() } : {}) };
    const lang = this.settings().language === 'ko' ? 'ko' : 'en';
    const card = d.store().addDecision({ sessionId: LANE_SID, name: '#' + r.no + ' ' + r.name, question: laneCardText({ ...g, cap: this.cap() }, lang), options: [], createdAt: now, kind: 'guard', guard: g });
    this.event(LANE_SID, 'decision_todo', { id: card.id, kind: 'guard', by: 'board', scope: 'lane', planId: r.planId, why });
    try { d.push({ sessionId: LANE_SID, name: '#' + r.no + ' ' + r.name, workspaceKey: r.wsKey }, card); } catch {}
    try { d.changed(); } catch {}
    return card;
  }
  closeCard(id, via) {
    const d = this.b.decisions; if (!d) return;
    const r = d.store().endDecision(id, { state: 'closed', via: 'lane_' + via });
    if (!r) return;
    this.event(LANE_SID, 'decision_end', { id, state: 'closed', via: 'lane_' + via, kind: 'guard' });
    try { d.changed(); } catch {}
  }
}
