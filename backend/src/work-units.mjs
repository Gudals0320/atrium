// P180: 일 단위(work unit)와 시도(try). 하네스 0단계(docs research harness-arch.md 9·12절). 표는 store-units.mjs.
// - 일을 만드는 것: atrium child --prompt(하위로 띄울 때), 일 관계의 하위에게 가는 atrium prompt(--now가 아닐 때), 잠든 하위를 깨우며 맡긴 일(child 이름이 잠든 하위일 때).
//   동료·독립·관계없는 세션이 보낸 글, --now, 사람이 명령줄로 보낸 글은 일을 만들지 않는다.
// - 이어지는 지시: 위 세션이 자기에게서 열린 시도를 가진 하위에게 다시 보내면 새 일이 아니라 그 시도에 붙는 보통 글이다(하위의 질문에 답하는 글이 줄 서서 교착하지 않게).
// - 한 세션에 열린 시도는 하나다. 다른 위 세션의 일은 앞 시도가 done으로 닫히거나, 세션이 끝나거나, 그 시도의 턴이 done 없이 끝나 쉬게 될 때까지 판이 붙잡아 둔다.
// - 첫 요청 머리: 판 알림 줄 묶음(관계, 일, 약속) + 빈 줄 + 할 일. text.mjs promptTask가 묶음을 떼고 할 일만 카드의 지시로 보인다.
// - atrium done ok|failed "<글>": 부르는 세션의 열린 시도를 닫는다. 값과 글은 시도마다 정확히 한 번, 먼저 가져가는 길로 위 세션에 간다
//   (그 하위를 atrium wait·prompt --wait로 기다리던 기다림이 받거나, 전달 대기열로 한 번). 어느 길로 갔는지 시도(claimed_by)에 적는다.
//   대기열 것이 아직 들어가지 않았을 때 위 세션이 atrium wait를 치면 기다림이 가져가고 대기열 것은 취소한다. 들어간 뒤의 wait는 "이미 전함"을 붙여 돌려준다.
// - 머리 없이 도는 세션(옛 세션)의 동작은 그대로다. 멈춤 알림(보고 없이 쉼, L4)은 P181 unit-stops.mjs가 이 표의 stop_reason·notified_at으로 한다.
import crypto from 'node:crypto';
import { sessionMachine } from './remote/machines.mjs'; // P449: 원격 기계 세션의 진행 메모 자리
import { shownName } from './session-label.mjs';
import { clip, startsAsBoardNotice, BOARD_PREFIX } from './text.mjs';
import { sessionLangOf, boardLangOfBackend } from './lang.mjs'; // P513: 글은 받는(부른) 세션의 언어
import { t as tw, whatKey } from './texts/work.mjs'; // P513: 일 머리·done 알림·오류 사전
import { keepClearPlan, isKeep } from './keep-worker.mjs'; // lean-workers: --keep 워커의 새 일 앞 /clear
import { UnitStops, launchArgsSuspect, badArgsText, turnErrorDetail } from './unit-stops.mjs'; // P181: 보고 없이 멈춤 알림
import fs from 'node:fs';
import path from 'node:path';
import { checkRecordFiles, copyRecords, formatDoneRecord, writeDoneRecord, recordFolder, recordLines, recordBrief, mainCheckoutOf, readRecord, tempRoot, BRIEFS_DIR } from './records.mjs'; // P334: done --record. P510: 지시서 기록. 2026-12-31: 모든 done 자동 기록(done.md)
import { LaneWork } from './lane-work.mjs'; // P500: 레인 항목 ↔ 일 단위
import { resumeCwdOf } from './home-wt.mjs'; // 진행 메모 자리: 세션의 제 워크트리
import { canonDoneLines } from './land-plan.mjs'; // k15: done 알림의 관할 정본 줄
import { ATRIUM_DIR, ensureAtriumDir } from './doc-check.mjs'; // P443: 진행 메모 폴더(progress/, .atrium/.gitignore로 git 밖)
import { gitTop, slash } from './launch.mjs'; // P443: 진행 메모 자리 = 작업 폴더의 git 뿌리

// P216: 에이전트만 끝나고 셸 패널이 남은 것을 멈춤(exited)으로 보는가. 판이 끄라고 한 것(잠재우기·끄기·child-kill·옮기기·다시 띄우기: normal),
//   사람이 끝낸 것(/exit·Ctrl+C·종료 코드 0·130: user), 신뢰 거부(trust_declined), 터미널 서버가 꺼짐(terminal_stopped, 판이 되살린다)은 아니다.
//   남는 것은 other(충돌, 프로세스가 죽음, 까닭 모를 끝남)다. 종류(Claude Code·Codex·AGY·pi·opencode)와 상관없이 hc의 놓임(agent_released)과 종료 코드로 정한다
export const agentExited = (exit) => !!exit && exit.kind === 'other' && !exit.requested;

function apiError(code, message, extra = {}) { return Object.assign(new Error(message), { code }, extra); }
const newId = (p, n = 3) => p + crypto.randomBytes(n).toString('hex');
export const DONE_RESULTS = ['ok', 'failed'];
// delivery-fu 2(사람 결정 2026-12-19): 늦은 done 가리기. 판이 보고 없이 쉼으로 앞 시도를 끝내고 다음 일을 넣은 뒤 온 done은
//   그 다음 일의 머리 전달이 done이 온 때(t0) 워커에 들어갔는지로 가른다(일 ID를 못 싣는 하네스도 되게 시각·시도 순서만 본다).
//   쳤지만 확인 전(sent)이면 친 지 이만큼 안에 온 done만 앞 일의 것으로 본다(워커가 다음 일을 읽고 그 안에 끝낼 수 없다). 넘으면 애매(지금처럼 닫고 알림)
export const LATE_DONE_SENT_MS = 60000;
// 그 머리 전달을 워커가 t0에 봤을 수 있는가(true = 애매, false = 못 봤다). 전달이 없으면 모른다(애매)
export function headerMaybeSeen(d, t0, sentMs = LATE_DONE_SENT_MS) {
  if (!d) return true;
  if (d.status === 'unconfirmed') return true;
  if (d.status === 'confirmed' && !(d.confirmedAt > t0)) return true;
  if (d.status === 'queued' || d.status === 'sending' || d.status === 'cancelled' || d.status === 'failed') return false;
  // sent, 또는 t0 뒤에 확인된 것(t0에는 쳤거나 아직 대기): 친 지 sentMs 안이면 못 봤다
  if (!d.sentAt || d.sentAt > t0) return false;
  return t0 - d.sentAt > sentMs;
}
// 알림에 보이는 일 이름. P267: 옛 합치기 일(걷은 병합 봇의 기록)은 첫 줄("합치기: @하위 (브랜치 → 합칠 브랜치)")만
export const unitTitle = (u) => (u && (u.origin === 'merge' || u.origin === 'merge_request') ? String(u.spec || '').split('\n')[0] : u ? u.spec : ''); // P321: 병합 맡기기 일도 첫 줄
const DONE_TEXT_MAX = 100000;
// P296: 판이 마지막 답으로 닫을 때 턴의 답을 기다리는 상한과 보고 머리 표시
export const FALLBACK_ANSWER_MS = 20000;
// P513: 맡긴 세션의 언어로 붙인다. FALLBACK_MARK는 옛 이름(ko 표시). 저장된 글을 알아볼 때는 둘 다(isFallbackText)
export const FALLBACK_MARKS = { en: tw('en', 'fallbackMark'), ko: tw('ko', 'fallbackMark') };
export const FALLBACK_MARK = FALLBACK_MARKS.ko;
export const isFallbackText = (s) => Object.values(FALLBACK_MARKS).some((m) => String(s ?? '').startsWith(m));

// 첫 요청 머리(세 줄). 맨 위 관계 줄은 text.mjs RELATION_LINE과 같은 꼴이라 카드에는 아래 할 일만 지시로 보인다
// P208: Codex(Windows PowerShell 5.1)는 글 안의 큰따옴표를 빼먹으므로 둘째 줄 끝에 --file 길을 붙인다
// P513: 언어별(psDoneTail). PS_DONE_TAIL은 ko 글(worktree-session.mjs가 쓴다)
export const psDoneTail = (lang) => tw(lang, 'psDoneTail');
export const PS_DONE_TAIL = psDoneTail('ko');
// P257: docs = 문서가 있는 워크스페이스면 셋째 줄 끝에 문서 규칙 한 마디(doc-check.mjs workerTail, K3: 관할 정본부터·문서는 사실과 근거만 보고)
// k16: merge = 브랜치에서 일하는 하위면 셋째 줄 끝에 착지 순서 한 마디(land.mjs childTail)
// P334: 둘째 줄 끝 한 마디(일 결과 파일은 커밋하지 않고 --record)
export const recordTail = (lang) => tw(lang, 'recordTail');
export const RECORD_TAIL = recordTail('ko');
// P510: 지시서 기록. 맡긴 글이 이보다 짧고 있는 .md 파일 하나를 절대 경로로 가리키면 그 파일을 저절로 복사한다
export const BRIEF_AUTO_MAX = 1500;
const BRIEF_PATH_RE = /(?<![\w:/\\.])(?:[A-Za-z]:[\\/]|\/)[^\s"'`<>|*?()]+?\.md(?![\w.])/gi;
// 글에서 .md 절대 경로들(겹침 없음)
export const mdPathsOf = (text) => [...new Set(String(text || '').match(BRIEF_PATH_RE) || [])];
// P500: lane = 레인 항목으로 맡긴 일이면 첫 줄 끝 "(레인 항목 M2.3)"(lane-work.mjs headerTail)
// P513: lang = 받는 워커의 언어(빼면 ko: 옛 길). 머리는 BOARD_PREFIX
export function unitHeader({ parent, unitId, kind = null, docs = null, merge = null, lane = '', lang = 'ko', keep = null }) {
  return [
    `${BOARD_PREFIX} ${tw(lang, 'relation', { parent, unitId })}${lane ? ` ${lane}` : ''}`,
    `${BOARD_PREFIX} ${tw(lang, 'close')} ${recordTail(lang)}${kind === 'codex' ? ` ${psDoneTail(lang)}` : ''}`,
    `${BOARD_PREFIX} ${tw(lang, 'human')}${docs ? ` ${docs}` : ''}${merge ? ` ${merge}` : ''}${keep ? ` ${tw(lang, 'keepHead', keep)}` : ''}`, // 판 줄은 세 줄 이하라 덧붙임은 셋째 줄 끝에. lean-workers: keep(--keep 워커의 다음 일)
  ].join('\n');
}
// 위 세션이 받는 done 글(판 알림 꼴이라 위 세션 카드의 마지막 지시가 되지 않는다)
// P257: extra = 글 끝에 붙는 판 줄(문서 규칙, doc-watch.mjs doneLines)
// P513: lang = 맡긴 세션의 언어(빼면 ko)
export function doneNotice({ child, unitId, result, text, spec, extra = [], lang = 'ko' }) {
  return `${BOARD_PREFIX} ${tw(lang, 'doneHead', { child, unitId, spec: clip(String(spec || '').replace(/\s+/g, ' '), 60), result })}\n${text}${extra.length ? `\n\n${extra.join('\n')}` : ''}`;
}
// 에이전트가 보내는 글은 판 알림 꼴로 시작할 수 없다(판 알림을 흉내 내 다른 세션의 머리·알림처럼 보이지 않게)
// P513: what = 열쇠(message·firstRequest·instruction·question·todo·condition·note·schedule) 또는 지금의 한국어 낱말. lang = 부른 세션의 언어.
//   lang을 넘기지 않으면 지금의 한국어 글 그대로(부르는 자리가 lang을 넘길 때까지 바뀌는 것이 없다)
export function checkAgentText(text, what, lang) {
  if (!startsAsBoardNotice(text)) return;
  const k = whatKey(what);
  if (lang == null) throw apiError('board_prefix', tw('ko', 'boardPrefix', { what: k ? tw('ko', 'what.' + k) : String(what) }));
  throw apiError('board_prefix', tw(lang, 'boardPrefix', { what: k ? tw(lang, 'what.' + k) : String(what) }));
}

export class WorkUnits {
  // b: 백엔드(sessions, store, queue, linkEvent, ensureLink, log). branch: Branch(일 관계)
  constructor(b, branch, { noticeBatchMs } = {}) {
    this.b = b; this.branch = branch;
    this.waiters = new Map(); // `${위}>${하위}` → Set<{ got }>(그 하위를 기다리는 atrium wait·prompt --wait)
    this.prev = new Map(); // 세션 ID → 마지막으로 본 상태(턴 끝 판정)
    this.queued = new Set(b.store.queuedUnitSessions ? b.store.queuedUnitSessions() : []); // 판이 붙잡아 둔 일이 있는 세션
    this.pumping = new Set(); // P369: 붙잡아 둔 일을 넣는 중인 세션(같은 세션의 pump가 안에서 다시 불리지 않게)
    this.closing = new Map(); // 판이 마지막 답으로 닫는 중인 세션 → { tryId, turnAt }(같은 턴 끝을 두 번 닫지 않게)
    this.onDispatch = null; // (unit, delivery, header) → 붙잡아 둔 일을 나중에 넣을 때(연결 기록)
    this.stops = new UnitStops(b, this, noticeBatchMs != null ? { batchMs: noticeBatchMs } : {}); // P181
    this.lanes = new LaneWork(b, this); b.laneWork = this.lanes; // P500: 레인 항목 ↔ 일 단위
  }
  store() { return this.b.store; }
  // P513: 그 세션이 받는 글의 언어(띄울 때의 판 언어, 없으면 판 언어)
  langOf(s) { return sessionLangOf(s, boardLangOfBackend(this.b)); }
  langOfId(id) { return this.langOf(this.b.sessions.get(id) || (this.branch && this.branch.rowOf ? this.branch.rowOf(id) : null)); }
  // P500: 레인 칸(머리 꼬리, done 글 끝 줄, item의 항목)은 실패해도 일의 머리·done 알림을 잃지 않는다: 없는 것으로 치고 로그 한 줄
  laneTry(what, fn, dflt) { try { return fn(); } catch (e) { this.b.log(`lane ${what} error`, e && e.stack); return dflt; } }
  laneTouch(unitId, o) { return this.laneTry('touch', () => this.lanes.touch(unitId, o), 0); }
  laneLines(unit, result, parent) { return this.laneTry('done line', () => this.lanes.doneLines(unit, result, parent, this.langOf(parent)), []); }
  nameOf(id) { const s = this.b.sessions.get(id); if (s) return shownName(s) || s.name; const r = this.branch && this.branch.rowOf ? this.branch.rowOf(id) : null; return r ? r.name : '?'; }
  // 그 세션이 caller의 일 하위인가(일 관계 P156 workParentOf)
  isWorkSub(callerId, targetId) { return !!this.branch && this.branch.relIndex().workParentOf(targetId) === callerId; }

  // atrium prompt·wake --prompt가 무엇이 되는가. → { kind: 'plain' } | { kind: 'followup', tryRow, unit } | { kind: 'unit', hold }
  plan(caller, t, { now = false } = {}) {
    const st = this.store();
    const open = st.openTryOf(t.sessionId);
    const ou = open ? st.getUnit(open.unitId) : null;
    if (ou && ou.from === caller.sessionId) return { kind: 'followup', tryRow: open, unit: ou };
    if (now || !this.isWorkSub(caller.sessionId, t.sessionId)) return { kind: 'plain' };
    return { kind: 'unit', hold: !!open || st.queuedUnitsOf(t.sessionId).length > 0 };
  }
  // 일을 만든다. hold면 판이 붙잡아 두고(앞 시도가 끝나면 넣는다), 아니면 바로 머리를 붙여 대기열에 넣는다 → { unit, d, header } | { unit, held: true, ahead }
  // P500: lane = LaneWork.resolve 값(--item). 머리를 넣기 전에 잇는다(머리 첫 줄에 항목이 보이게)
  // P510: meta = 일 단위 meta(--review면 { landReview: true }). quietDocs = 맡긴 세션이 닫혀 판이 대신 만든다(문서 시작 알림을 부르지 않는다).
  //   brief = 검사를 마친 지시서(briefFiles·autoBrief). 일을 넣기 전에 주 체크아웃의 .atrium/briefs/로 복사한다(복사가 실패해도 일은 그대로)
  create(caller, t, spec, origin, { lane = null, meta = null, quietDocs = false, brief = null } = {}) {
    const st = this.store();
    if (!(meta && meta.landReview) && this.b.lander && this.b.lander.reviewPending && this.b.lander.reviewPending(caller.sessionId, t.sessionId)) meta = { ...(meta || {}), landReview: true }; // 검토를 기다리는 브랜치에 이어 맡기는 일도 --review다
    const lt = this.b.lander && this.b.lander.bundles ? this.b.lander.bundles.targetFor(caller, t) : null; // 모더레이터의 묶음 브랜치(맡길 때 정해 남긴다, bundle.mjs)
    if (lt && lt.mod === caller.sessionId && this.branch && this.branch.info && (this.branch.info.get(t.sessionId) || {}).worktree) this.b.lander.refuseGone(caller, this.langOf(caller));
    if (lt) meta = { ...(meta || {}), landTarget: lt.branch, ...(lt.mod ? { landMod: lt.mod } : {}) };
    const hold = !!st.openTryOf(t.sessionId) || st.queuedUnitsOf(t.sessionId).length > 0;
    const unit = { id: newId('u'), from: caller.sessionId, to: t.sessionId, origin, spec: String(spec), status: 'open', createdAt: Date.now(), ...(meta ? { meta } : {}) };
    // P500: 이음은 일 단위와 같은 트랜잭션에 쓴다(이음이 실패하면 일도 없고 던진다: 이었다고 믿는 일이 이음 없이 남지 않게). 기록 줄은 그 뒤(touch는 실패해도 삼킨다)
    let linked = null;
    if (lane) st.tx(() => { st.insertUnit(unit); linked = this.lanes.addLinks(unit, lane, caller); });
    else st.insertUnit(unit);
    if (linked && linked.length) this.laneTouch(unit.id, { linker: caller, only: linked });
    if (brief) this.saveBrief(unit, brief); // P510
    if (this.b.docs && !quietDocs) this.b.docs.onDelegate(caller); // P257: 첫 위임 때 .atrium/(K1: 런타임 폴더만 git 밖)
    st.addEvent(t.sessionId, 'unit_open', { unitId: unit.id, from: caller.name, origin, held: hold, chars: unit.spec.length });
    this.b.log(`unit ${unit.id} ${caller.name} → ${t.name} (${origin}${hold ? ', held' : ''})`);
    if (hold) { this.queued.add(t.sessionId); return { unit, held: true, ahead: st.queuedUnitsOf(t.sessionId).length - 1 + (st.openTryOf(t.sessionId) ? 1 : 0) }; }
    return { unit, ...this.dispatch(unit) };
  }
  // 일의 새 시도: 시도를 적고 머리를 붙여 대기열에 넣는다.
  // P369: 시도를 먼저 적는다. 넣기(enqueue)의 delivery 이벤트가 그 자리에서 세션 방송 → onSession → pump를 부르는데, 그때 시도가 없으면
  //   같은 일이 아직 줄 선 일로 보여 다시 넣었다(스택이 넘칠 때까지 시도·전달 수백 개). 시도가 있으면 열린 시도가 있어 pump가 넣지 않는다
  dispatch(unit, { later = false } = {}) {
    const b = this.b; const st = this.store();
    const info = {}; // k21: 일 머리의 관할 정본 줄을 만든 시간(canonMs)
    const t0 = b.sessions.get(unit.to);
    const keep = keepClearPlan(b, st, unit, t0); // lean-workers: 시도를 열기 전에(열린 시도 검사)
    if (keep) { unit.meta = { ...(unit.meta || {}), keep }; st.updateUnit(unit.id, { meta: unit.meta }); }
    const header = this.headerOf(unit, info);
    const tr = { id: newId('t', 4), unitId: unit.id, sessionId: unit.to, header: true, deliveryId: null, startedAt: Date.now() };
    st.insertTry(tr);
    if (!st.queuedUnitsOf(unit.to).length) this.queued.delete(unit.to);
    const raw = unit.origin === 'raw'; // P380: atrium prompt --raw의 일(머리 없이 글이 맨 앞, 머리는 판 기록에만)
    if (keep && keep.clear) { const c = b.queue.enqueue(unit.to, '/clear', { origin: { kind: 'board', session: unit.from }, raw: true }); if (t0 && t0.kind === 'agy') t0._agyClearAt = Date.now(); st.addEvent(unit.to, 'keep_clear', { unitId: unit.id, deliveryId: c.deliveryId }); } // lean-workers: 새 일은 새 대화로(머리 앞에). AGY는 _agyClearAt을 남겨 새 대화 ID 추적을 돕는다
    else if (keep) st.addEvent(unit.to, 'keep_clear_skipped', { unitId: unit.id, why: keep.skip, prev: keep.prev || null });
    const d = b.queue.enqueue(unit.to, header ? `${header}\n\n${unit.spec}` : `${unit.spec}`, { origin: { kind: 'agent', session: unit.from }, ...(raw ? { raw: true } : {}) }); // P182: 출처(맡긴 세션)
    st.updateTry(tr.id, { deliveryId: d.deliveryId });
    st.addEvent(unit.to, 'unit_try', { unitId: unit.id, tryId: tr.id, deliveryId: d.deliveryId, later, ...(info.canonMs != null ? { canonMs: info.canonMs } : {}) });
    if (later && this.onDispatch) try { this.onDispatch(unit, d, header); } catch (e) { b.log('unit dispatch hook error', e.stack); }
    if (later && keep && /^prev_/.test(keep.skip || '')) try { const p = b.sessions.get(unit.from); if (p && !p.closedAt) b.queue.enqueue(p.sessionId, `${BOARD_PREFIX} ${tw(this.langOf(p), 'keepSkipNote', { name: this.nameOf(unit.to), unitId: unit.id, prev: keep.prev, failed: keep.skip === 'prev_failed' })}`); } catch (e) { b.log('keep skip note error', e.stack); } // 붙잡아 두었다 넣은 일: 부모에게 한 줄(바로 넣은 일은 prompt 응답에)
    return { d, tryRow: st.getTry(tr.id), header, ...(keep ? { keep } : {}) };
  }
  // 일 머리. k21(#22 M22): 단위의 지시를 문서 한 마디(doc-watch.mjs headerTail)에 넘겨 관할 정본 경로를 대게 한다. info: { canonMs }를 돌려받는다
  headerOf(unit, info = null) {
    const b = this.b;
    const t = b.sessions.get(unit.to);
    if (unit.origin === 'raw') return ''; // P380: --raw 일은 머리를 넣지 않는다(판 기록의 머리는 recordHeaderOf)
    if (unit.origin === 'merge_request' && b.wtSessions) return b.wtSessions.headerFor(unit); // P321: 사람이 판에서 맡긴 착지(worktree-session.mjs)
    const keep = this.keepHeadOf(t, unit);
    return unitHeader({ merge: b.lander ? b.lander.childTail(t, unit, { synced: !!(keep && keep.sync) }) : null, /* k16: 착지 꼬리(--review는 unit.meta) */ parent: this.nameOf(unit.from), unitId: unit.id, kind: t ? t.kind || 'claude' : null, docs: b.docs ? b.docs.headerTail(t, unit.spec, info) : null, lane: this.laneTry('header', () => this.lanes.headerTail(unit.id, this.langOf(t)), ''), lang: this.langOf(t), keep }); // P208. P257: 문서 한 마디. P500: 레인 항목
  }
  // lean-workers: --keep 워커의 다음 일 머리 값 → null | { cleared, sync }(sync: 워크트리 워커가 맞출 대상)
  keepHeadOf(t, unit) {
    if (!t || !isKeep(t) || unit.origin === 'child') return null;
    const k = (unit.meta && unit.meta.keep) || {};
    const sync = this.b.lander && this.b.lander.syncRef ? this.b.lander.syncRef(t, unit) : null;
    return { cleared: !!k.clear, sync };
  }
  // P380: --raw 일이 넣지 않은 머리(판 연결 기록에만 남긴다)
  recordHeaderOf(unit) { return this.headerOf({ ...unit, origin: 'prompt' }); }
  // 붙잡아 둔 일을 넣을 차례인가(열린 시도가 없을 때 먼저 온 것 하나)
  // P369: 넣는 동안 같은 세션의 pump가 다시 불리면(넣기 → 방송 → onSession) 아무것도 하지 않는다
  pump(sessionId) {
    const st = this.store();
    if (this.pumping.has(sessionId)) return null;
    if (!this.b.sessions.has(sessionId) || st.openTryOf(sessionId)) return null;
    const q = st.queuedUnitsOf(sessionId);
    if (!q.length) { this.queued.delete(sessionId); return null; }
    this.pumping.add(sessionId);
    try { return this.dispatch(q[0], { later: true }); } finally { this.pumping.delete(sessionId); }
  }
  // P369: 끝난 일(done·failed·cancelled)의 머리 전달은 넣지 않는다(대기열의 판 손 stale) → 까닭 'unit_closed' | null.
  //   일에 붙는 이어지는 지시(보통 글)는 그대로 들어간다(P215: done 뒤에도 들어간다)
  staleDelivery(d) {
    if (!d || d.origin !== 'agent') return null;
    const st = this.store();
    const tr = st.tryByDelivery ? st.tryByDelivery(d.deliveryId) : null;
    if (!tr) return null;
    const u = st.getUnit(tr.unitId);
    return tr.result || (u && u.status !== 'open') ? 'unit_closed' : null;
  }
  // P369: 스티어링(--steer)이 아직 대기열에 있는 같은 일의 머리 전달을 붙잡는다. 그 전달을 지금 턴에 넣는 스티어링으로 바꾸고 끝에 스티어링 글을 붙인다.
  //   일은 받는 세션에 한 번만 들어간다(머리와 할 일, 그 뒤 스티어링 글). 그 전달이 이미 들어갔거나 스티어링을 받을 수 없으면 null(지금처럼 따로 보낸다)
  steerHeld(tr, text) {
    const q = this.b.queue;
    const d = tr && tr.deliveryId && q.items ? q.items.get(tr.deliveryId) : null;
    if (!d || d.status !== 'queued' || d.editing) return null;
    try { q.sendNow(d.deliveryId); q.update(d.deliveryId, `${d.text}\n\n${text}`); } catch { return null; }
    this.store().addEvent(tr.sessionId, 'unit_steer_held', { unitId: tr.unitId, tryId: tr.id, deliveryId: d.deliveryId, chars: String(text).length });
    this.b.log(`unit ${tr.unitId} steer joined its queued header (${d.deliveryId})`);
    return d;
  }
  // 이어지는 지시를 그 시도에 적는다
  // P510: text = 덧붙인 글. 그 일에 지시서 기록 폴더가 있으면 followups.md에 차례로 더한다(없으면 파일을 만들지 않는다: 병합 일 글이 판 기록에서 모은다)
  noteFollowup(tryRow, caller, deliveryId, { now = false, text = null } = {}) {
    this.store().addEvent(tryRow.sessionId, 'unit_followup', { unitId: tryRow.unitId, tryId: tryRow.id, from: caller.name, deliveryId, ...(now ? { now: true } : {}) });
    if (text != null) this.addFollowup(tryRow.unitId, caller, text);
  }

  // ---------- k16: --review(이 일은 워커가 착지하지 않고 맡긴 세션이 검토한 뒤 atrium land <워커>)와 맡기기의 지시서 ----------
  reviewMeta(o = {}) { return o.landReview ? { landReview: true } : null; }
  markNoReview(unit, o = {}) { const add = this.reviewMeta(o); if (unit && add) { const u = this.store().getUnit(unit.id) || unit; this.store().updateUnit(u.id, { meta: { ...(u.meta || {}), ...add } }); } }
  // --brief를 맡기기 전에 검사한다(거절이면 던진다: 세션을 띄우거나 글을 넣기 전) → brief | null
  briefOpt(caller, o = {}) { return o.brief != null && String(o.brief).trim() ? this.briefFiles(caller, String(o.brief)) : null; }
  // 새 일의 지시서: --brief가 있으면 그것, 없으면 짧은 지시가 가리키는 .md 하나(자동)
  briefFor(caller, brief, text) { return brief || this.autoBrief(caller, text); }

  // ---------- P510: 지시서 기록(.atrium/briefs/<워커 이름>-<일 ID>/) ----------
  // --brief <파일>: 맡긴 세션의 폴더·제 워크트리·워크스페이스·주 체크아웃 안의 보통 파일만(임시 폴더는 받지 않는다. records.mjs 규칙: 비밀 꼴 이름·.git 거절, 2MB). 거절이면 던진다(보내지 않는다)
  briefFiles(caller, p) {
    const { roots, main } = this.recordPlaces(caller);
    const lang = this.langOf(caller);
    if (!main) throw apiError('bad_request', tw(lang, 'briefNoWs'));
    // P513: records.mjs 오류 글은 records 쪽 글 그대로 싣는다. ko만 지금의 낱말 바꿔치기(기록 → 지시서)를 한다(사전 briefBad)
    try { return { files: checkRecordFiles([p], roots, { filesMax: 1, lang }), main }; } catch (e) { throw apiError(e.code || 'bad_request', tw(lang, 'briefBad', { msg: String(e.message) })); }
  }
  // 지시 글이 짧고(BRIEF_AUTO_MAX자 아래) .md 절대 경로 하나를 가리키면 그 파일(받을 수 없으면 조용히 건너뛴다) → brief | null. 경로가 없으면 파일을 보지 않는다
  autoBrief(caller, text) {
    const s = String(text || '');
    if (s.length >= BRIEF_AUTO_MAX) return null;
    const ps = mdPathsOf(s);
    if (ps.length !== 1) return null;
    try { return { ...this.briefFiles(caller, ps[0]), auto: true }; } catch (e) { this.b.log(`brief auto skip ${ps[0]}: ${e.message}`); return null; }
  }
  // 복사하고 일 meta.brief에 적는다. 같은 일에 다시 주면 새 사본이 번호를 달고 더해진다(앞 것은 지우지 않는다)
  saveBrief(unit, brief) {
    const st = this.store();
    const cur = st.getUnit(unit.id) || unit;
    const m = cur.meta || {};
    let rec;
    try { rec = copyRecords(brief.files, brief.main, recordFolder(this.nameOf(cur.to), cur.id), { base: BRIEFS_DIR }); } catch (e) { this.b.log(`unit ${cur.id} brief copy failed: ${e.message}`); return null; }
    if (!rec) return null;
    const at = rec.at;
    const files = [...((m.brief && m.brief.files) || []), ...rec.files.map((f) => ({ name: f.name, bytes: f.bytes, at, ...(brief.auto ? { auto: true } : {}) }))];
    const next = { dir: rec.dir, files, followups: (m.brief && m.brief.followups) || 0 };
    st.updateUnit(cur.id, { meta: { ...m, brief: next } });
    st.addEvent(cur.to, 'unit_brief', { unitId: cur.id, dir: rec.dir, files: rec.files.map((f) => f.name), ...(brief.auto ? { auto: true } : {}) });
    this.b.log(`unit ${cur.id} brief ${rec.files.map((f) => f.name).join(', ')} → ${rec.dir}${brief.auto ? ' (auto)' : ''}`);
    return next;
  }
  addFollowup(unitId, caller, text) {
    const st = this.store(); const u = st.getUnit(unitId);
    const b = u && u.meta && u.meta.brief;
    if (!b || !b.dir) return null;
    try {
      fs.mkdirSync(b.dir, { recursive: true });
      fs.appendFileSync(path.join(b.dir, 'followups.md'), `## ${new Date().toISOString().slice(0, 19).replace('T', ' ')} · @${shownName(caller) || caller.name}\n\n${String(text).replace(/\s+$/, '')}\n\n`);
    } catch (e) { this.b.log(`unit ${unitId} followup note failed: ${e.message}`); return null; }
    st.updateUnit(unitId, { meta: { ...u.meta, brief: { ...b, followups: (b.followups || 0) + 1 } } });
    return b.followups + 1;
  }
  // 맡긴 쪽·받은 쪽이 보는 지시서 칸 | null
  briefView(u) { const b = u && u.meta && u.meta.brief; if (!b || !b.files || !b.files.length) return null; const last = b.files[b.files.length - 1]; return { dir: b.dir, path: b.dir + '/' + last.name, files: b.files.map((f) => f.name), followups: b.followups || 0, ...(last.auto ? { auto: true } : {}) }; }

  // ---------- atrium wait가 done 값을 받는 길 ----------
  addWaiter(fromId, toId) {
    const k = `${fromId}>${toId}`;
    const w = { got: null };
    if (!this.waiters.has(k)) this.waiters.set(k, new Set());
    this.waiters.get(k).add(w);
    return w;
  }
  removeWaiter(fromId, toId, w) {
    const k = `${fromId}>${toId}`; const set = this.waiters.get(k);
    if (set) { set.delete(w); if (!set.size) this.waiters.delete(k); }
  }
  view(tr, { alreadyDelivered = false } = {}) {
    const u = this.store().getUnit(tr.unitId) || {};
    const canon = this.canonLines(u.meta && u.meta.canon, tr.result, this.b.sessions.get(u.from) || null); // k17(M3e): 기다림으로 받는 done에도 관할 정본 줄(단위 meta.canon)
    return { id: tr.unitId, tryId: tr.id, status: u.status || null, result: tr.result, text: tr.doneText, at: tr.endedAt, claimedBy: tr.claimedBy, alreadyDelivered, ...(u.records ? { records: recordLines(u.records, this.langOfId(u.from)) } : {}), ...(canon.length ? { canon } : {}) }; // P334. P423: 받는 맡긴 세션의 언어
  }
  // 위 세션이 atrium wait를 칠 때(기다리는 중 done이 오지 않았으면): 그 하위에게서 마지막으로 done이 닫은 시도.
  // 대기열 것이 아직 들어가지 않았으면 취소하고 기다림이 가져간다. 이미 들어갔거나 기다림이 가져갔으면 "이미 전함"
  //   after: 위 세션이 그 하위에게 마지막으로 보낸 글의 시각. 그 뒤에 닫힌 일만 본다(새 글의 턴을 기다리는데 옛 값을 붙이지 않게)
  claimForWait(caller, t, { after = 0 } = {}) {
    const b = this.b; const st = this.store();
    const tr = st.lastDoneTry(caller.sessionId, t.sessionId);
    if (!tr || (after && (tr.endedAt || 0) < after)) return null;
    if (tr.claimedBy === 'queue' && tr.noticeDeliveryId) {
      const row = st.getDelivery(tr.noticeDeliveryId);
      if (row && row.status === 'queued') {
        try {
          b.queue.cancel(tr.noticeDeliveryId);
          st.updateTry(tr.id, { claimedBy: 'wait' });
          if (b.doneClose) b.doneClose.delivered(tr.unitId); // 끝난 하위 닫기는 받은 지금부터 센다
          st.addEvent(caller.sessionId, 'unit_claim', { unitId: tr.unitId, tryId: tr.id, by: 'wait', cancelled: tr.noticeDeliveryId });
          return this.view(st.getTry(tr.id));
        } catch { /* 그새 보내기 시작했다 → 이미 전함 */ }
      }
    }
    return this.view(tr, { alreadyDelivered: true });
  }

  // 기다림이 가져갔지만 그 명령이 답을 받기 전에 끊겼다: 대기열로 보낸다(값을 잃지 않게)
  requeue(tryId) {
    const b = this.b; const st = this.store();
    const tr = st.getTry(tryId); const unit = tr ? st.getUnit(tr.unitId) : null;
    if (!tr || !unit || tr.claimedBy !== 'wait' || !b.sessions.has(unit.from)) return null;
    const fl = this.langOfId(unit.from); // P423: 맡긴 세션의 언어
    const parent = b.sessions.get(unit.from);
    const d = b.queue.enqueue(unit.from, doneNotice({ child: this.nameOf(unit.to), unitId: unit.id, result: tr.result, text: tr.doneText, spec: unitTitle(unit), extra: [...recordLines(unit.records, fl), ...this.canonLines(unit.meta && unit.meta.canon, tr.result, parent), ...this.laneLines(unit, tr.result, parent)], lang: fl })); // P334: 기록 줄. P500: 레인 줄. k17: 관할 정본 줄
    st.updateTry(tr.id, { claimedBy: 'queue', noticeDeliveryId: d.deliveryId });
    st.addEvent(unit.from, 'unit_claim', { unitId: unit.id, tryId: tr.id, by: 'queue', why: 'wait aborted' });
    return d;
  }

  // ---------- atrium done ok|failed "<글>" ----------
  // 검사(값, 글, 열린 시도) → { result, text, tr }
  doneCheck(caller, o = {}) {
    const result = String(o.result || '');
    const lang = this.langOf(caller);
    if (!DONE_RESULTS.includes(result)) throw apiError('bad_request', tw(lang, 'badResult', { result }));
    const text = o.text == null ? '' : String(o.text);
    if (!text.trim()) throw apiError('bad_request', tw(lang, 'needText'));
    if (text.length > DONE_TEXT_MAX) throw apiError('bad_request', tw(lang, 'tooLong', { n: text.length, max: DONE_TEXT_MAX }));
    const tr = this.store().openTryOf(caller.sessionId);
    if (o.to != null && o.to !== '') throw apiError('merger_removed', tw(lang, 'mergerRemoved', { what: 'done --to worker' })); // 2026-12-10: 걷은 병합 봇의 --to worker
    if (!tr) throw apiError('no_unit', tw(lang, 'noUnit'));
    return { result, text, tr };
  }
  // k15: 부모에게 가는 done ok 글 끝의 "이번 변경의 관할 정본" 줄(land.mjs가 착지 때 센 canon)
  //   k17(M3d): 하위가 정본 파일을 고쳤으면 한 줄 더. canon = 단위 meta.canon(done이 남긴다)
  canonLines(canon, result, parent) {
    return result === 'ok' && canon ? canonDoneLines(canon, this.langOf(parent)) : [];
  }
  // 위 세션이 받는 done 글
  noticeOf({ unit, result, text, extra = [] }) {
    const parent = this.b.sessions.get(unit.from);
    const more = parent && this.b.docs ? this.b.docs.doneLines(parent) : [];
    return doneNotice({ child: this.nameOf(unit.to), unitId: unit.id, result, text, spec: unitTitle(unit), extra: [...extra, ...more, ...this.laneLines(unit, result, parent)], lang: this.langOf(parent) }); // P500: 레인 줄. P513: 맡긴 세션의 언어
  }
  // 명령(/branch/done)의 길. k16: ok면 먼저 착지를 본다(land.mjs doneCheck). 브랜치 워커가 착지 전이면 거절(not_landed)
  // delivery-fu 2: done이 온 때(t0) 열린 시도 tr 앞에, 판이 보고 없이 쉼으로 끝낸 시도(결과 없음, 끝남, 일은 열린 채)가 있는가.
  //   → null | { kind: 'late'(앞 일의 보고: 다음 일 머리를 워커가 못 봤다) | 'maybe'(애매: 지금 시도를 닫고 알린다), prev, prevUnit, tr }
  lateDoneOf(caller, tr, t0 = Date.now()) {
    const st = this.store();
    const prev = st.prevTryOf ? st.prevTryOf(caller.sessionId, tr.id) : null;
    if (!prev || prev.result != null || prev.endedAt == null || prev.unitId === tr.unitId) return null;
    const pu = st.getUnit(prev.unitId);
    if (!pu || pu.status !== 'open') return null;
    const q = this.b.queue;
    const d = tr.deliveryId ? ((q && q.items && q.items.get(tr.deliveryId)) || (st.getDelivery ? st.getDelivery(tr.deliveryId) : null)) : null;
    return { kind: headerMaybeSeen(d, t0, this.lateDoneSentMs ?? LATE_DONE_SENT_MS) ? 'maybe' : 'late', prev, prevUnit: pu, tr };
  }
  async doneVerb(caller, o = {}) {
    let records = null, remoteNote = null, selfLand = null, note = null;
    const t0 = Date.now();
    const first = this.doneCheck(caller, o);
    const late = o.fallback ? null : this.lateDoneOf(caller, first.tr, t0); // 판의 마지막 답 닫기는 그 시도의 턴을 닫는다(가리지 않는다)
    const target = late && late.kind === 'late' ? late.prev : first.tr; // 늦은 보고면 앞 시도를 닫는다(기록·착지도 그 일로)
    { // P334: --record 파일을 검사해 주 체크아웃의 .atrium/records/로 복사한다(일을 닫기 전에. 거절이면 닫지 않는다)
      const paths = Array.isArray(o.records) ? o.records : o.records != null ? [o.records] : [];
      if (paths.length) records = this.saveRecords(caller, this.store().getUnit(target.unitId), paths);
    }
    const { result } = this.doneCheck(caller, o);
    const tr = target;
    const unit = this.store().getUnit(tr.unitId);
    const tryId = tr.id; // fix-delivery B06: 아래 착지 판정을 기다리는 동안 같은 done이 겹쳐 이 시도를 닫고 다음 일을 열 수 있다. 처음 본 시도만 닫는다(done의 expectTry)
    if (result === 'ok' && unit && this.b.lander) {
      // P450: 원격 워크트리 하위면 먼저 브랜치를 이 PC로 가져온다(착지 워크트리). 못 가져오면 까닭을 부모에게
      const land = this.b.remoteWt && this.b.remoteWt.isRemoteWt(caller) ? await this.b.remoteWt.land(caller, this.langOfId(unit.from)).catch((e) => ({ ok: false, why: 'failed', note: String(e.message) })) : null;
      if (land && !land.ok) note = land.note;
      else {
        if (land && land.dirty > 0) { const lw = this.b.remoteWt.landingOf(caller); remoteNote = lw ? this.b.remoteWt.dirtyNote(lw.remote, this.langOfId(unit.from)) : null; } // P450: 원격에 커밋 안 한 변경(부모도 안다)
        const sl = await this.b.lander.doneCheck(caller, unit); // 거절이면 던진다(not_landed)
        if (sl && sl.state === 'none') { note = sl.note || null; selfLand = { none: sl.why }; }
        else selfLand = sl;
      }
    }
    const bundle = unit && this.b.lander && this.b.lander.bundleLines ? await this.b.lander.bundleLines(caller, unit, result) : []; // 모더레이터: 닫힌 워커가 남긴 커밋, failed면 아직 열린 워커(막지 않는다)
    if (typeof o.beforeDone === 'function') o.beforeDone(); // 판의 대신 닫기: 위 착지 판정을 기다리는 동안 글이 왔으면 던진다
    return this.done(caller, o, { records, remoteNote, selfLand, note, expectTry: tryId, late, bundle });
  }
  // P334: 기록을 받는 폴더(그 세션의 작업 폴더, 제 워크트리, 워크스페이스 뿌리, 주 체크아웃)와 주 체크아웃. temp: 기록·레인 근거로 함께 받는 임시 폴더(지시서와 원격 세션은 쓰지 않는다)
  //   제 워크트리(rt.home)를 따로 넣는 까닭: 자다 깬 claude -w 하위는 s.cwd·rt.cwd가 모두 주 체크아웃일 수 있다(home-wt.mjs)
  recordPlaces(s) {
    if (this.b.remoteWt && sessionMachine(s)) return this.b.remoteWt.recordPlaces(s, (p) => this.recordPlaces(p)); // P450: 원격 세션은 판이 ssh로 받아 둔 사본만(remote-wt-board stageBody), 주 체크아웃은 그 워크트리의 이 PC 저장소나 부모의 것
    const st = this.store();
    const w = s.workspaceKey && st.getWorkspace ? st.getWorkspace(s.workspaceKey) : null;
    const cwd = (s.rt && s.rt.cwd) || s.cwd || null;
    const root = (w && w.root) || cwd;
    const main = root ? mainCheckoutOf(root) : null;
    return { roots: [s.cwd, s.rt && s.rt.cwd, s.rt && s.rt.home && s.rt.home.path, w && w.root, main].filter(Boolean), main, temp: tempRoot(this.b) };
  }
  saveRecords(caller, unit, paths) {
    const { roots, main, temp = null } = this.recordPlaces(caller);
    if (!main) throw apiError('bad_request', tw(this.langOf(caller), 'recordNoWs'));
    const files = checkRecordFiles(paths, roots, { lang: this.langOf(caller), temp }); // P423: 부른 세션의 언어
    let rec;
    try { rec = copyRecords(files, main, recordFolder(this.nameOf(caller.sessionId), unit.id)); } catch (e) { throw apiError('record_failed', tw(this.langOf(caller), 'recordCopy', { error: e.message })); }
    this.store().addEvent(caller.sessionId, 'unit_records', { unitId: unit.id, dir: rec.dir, files: rec.files });
    this.b.log(`unit ${unit.id} records ${rec.files.length} → ${rec.dir}`);
    return rec;
  }
  // 모든 워커 done 보고를 주 체크아웃 .atrium/records/<세션>-<일ID>/done.md에 자동 저장한다.
  saveDoneRecord(caller, unit, { result, text, now = Date.now(), selfLand = null, existing = null } = {}) {
    let main = null;
    try { main = this.recordPlaces(caller).main; } catch { main = null; }
    if (!main || !fs.existsSync(main)) return existing;
    const landed = unit && unit.meta && unit.meta.landed ? unit.meta.landed : null;
    const landWait = selfLand && selfLand.state === 'wait' ? selfLand.landWait : null;
    const job = selfLand && selfLand.state === 'landed' ? selfLand.job : null;
    const branch = (job && job.branch) || (landWait && landWait.branch) || (landed && landed.branch) || (caller && caller.git && caller.git.branch) || null;
    const target = (job && job.target) || (landWait && landWait.target) || (landed && landed.target) || (unit && unit.meta && unit.meta.landTarget) || null;
    const tip = (landWait && landWait.tip) || (landed && landed.tip) || null;
    const session = this.nameOf(caller.sessionId);
    const folder = recordFolder(session, unit.id);
    const content = formatDoneRecord({
      unitId: unit.id,
      session,
      result,
      at: now,
      branch,
      target,
      tip,
      spec: unit.spec || '',
      text,
      attached: existing && Array.isArray(existing.files) ? existing.files : [],
    });
    try {
      const rec = writeDoneRecord(main, folder, content, { now, existing });
      this.b.log(`unit ${unit.id} done.md → ${rec.dir}`);
      return rec;
    } catch (e) {
      this.b.log(`unit ${unit.id} done.md write failed: ${e.message}`);
      return existing;
    }
  }
  // P334: 창 요약의 기록(그 세션이 맡아 기록을 남긴 마지막 일). 판이 다시 떠도 표에서 읽는다
  recordsOf(sessionId) {
    if (!this.recCache) this.recCache = new Map();
    if (!this.recCache.has(sessionId)) { let u = null; try { u = this.store().lastRecordUnitTo ? this.store().lastRecordUnitTo(sessionId) : null; } catch {} this.recCache.set(sessionId, u ? recordBrief(u.id, u.records) : null); }
    return this.recCache.get(sessionId);
  }
  // P334: 창의 기록 보기(records.read { session?, unit?, file? }) → { unitId, session, dir, files, doc }
  readRecords(p = {}) {
    const st = this.store();
    const u = p.unit ? st.getUnit(String(p.unit)) : p.session ? st.lastRecordUnitTo(String(p.session)) : null;
    if (!u || !u.records) throw apiError('not_found', tw(boardLangOfBackend(this.b), 'noRecords')); // P513: 창이 부른다(판 언어)
    return { unitId: u.id, session: this.nameOf(u.to), spec: clip(unitTitle(u).replace(/\s+/g, ' '), 120), dir: u.records.dir, files: u.records.files, at: u.records.at, doc: readRecord(u.records, p.file || null, { lang: boardLangOfBackend(this.b) }) }; // P423: 창(판 언어)
  }
  done(caller, o = {}, { records = null, remoteNote = null, selfLand = null, note = null, expectTry = null, late = null, bundle = [] } = {}) {
    const b = this.b; const st = this.store();
    let { result, text, tr } = this.doneCheck(caller, o);
    // fix-delivery B06: 처음 검사(doneVerb)에서 본 시도가 착지 판정을 기다리는 동안 바뀌었다. 워커가 답한 적 없는 다음 일을 닫지 않는다:
    //   - 그 시도가 다른 done으로 닫혔다(겹친 같은 done이 먼저 닫고 붙잡았던 다음 일을 열었다) → 거절(no_unit)
    //   - 판이 보고 없이 쉼으로 그 시도만 끝내고 다음 일을 넣었다(onSession, 일은 열린 채) → 이 보고는 그 일의 것이다. 그 시도로 닫는다
    //   검사부터 닫기까지는 await가 없어 한 차례 안이다
    if (expectTry && tr.id !== expectTry) {
      const et = st.getTry(expectTry), eu = et ? st.getUnit(et.unitId) : null;
      if (!et || et.result != null || !eu || eu.status !== 'open') throw apiError('no_unit', tw(this.langOf(caller), 'noUnit'));
      tr = et;
    }
    const unit = st.getUnit(tr.unitId);
    const none = selfLand && selfLand.none ? selfLand.none : null; // 착지와 상관없는 done의 까닭(사람이 맡긴 착지면 카드에 싣는다)
    if (none || result !== 'ok') selfLand = null;
    const now = Date.now();
    // 모든 워커 atrium done 보고를 주 체크아웃 .atrium/records/<세션>-<일ID>/done.md로 자동 저장한다(2026-12-31 사용자 결정).
    // 주 체크아웃이 없거나 디스크 쓰기가 실패해도 일 닫기는 막지 않고 로그만 남긴다.
    // attached(--record)만 부모 done 알림 줄과 done 응답 records에 싣고, work_units.records와 카드 기록 캐시에는 done.md까지 모두 반영한다.
    const attached = records;
    const allRecords = this.saveDoneRecord(caller, unit, { result, text, now, selfLand, existing: attached });
    st.updateTry(tr.id, { result, doneText: text, endedAt: now });
    if (this.stops) { this.stops.clearBgStallTimer(caller.sessionId); this.stops.bgStallSent.delete(caller.sessionId); }
    const canon = result === 'ok' && selfLand ? selfLand.canon || null : null; // k17(M3e): 이번 변경의 관할 정본을 단위 meta에(기다림·다시 대기열·측정이 읽는다). lander가 센 값
    st.updateUnit(unit.id, { status: result === 'failed' ? 'failed' : 'done', closedAt: now, ...(allRecords ? { records: allRecords } : {}), ...(canon ? { meta: { ...(unit.meta || {}), canon } } : {}) });
    const recLines = recordLines(attached, this.langOfId(unit.from)); // P334: 위 세션이 받는 글 끝 "기록 <경로>". P423: 그 세션의 언어
    if (allRecords) { if (!this.recCache) this.recCache = new Map(); this.recCache.set(caller.sessionId, recordBrief(unit.id, allRecords)); }
    const parent = b.sessions.get(unit.from) || null;
    // delivery-fu 2: 늦은 보고(앞 일을 닫았다: 다음 일은 열린 채) 또는 애매(지금 일을 닫았다: 앞 일도 열려 있다)를 받는 부모에게 한 줄
    const isLate = !!late && late.kind === 'late' && tr.id === late.prev.id;
    const isMaybe = !!late && late.kind === 'maybe' && tr.id === late.tr.id && (st.getUnit(late.prevUnit.id) || {}).status === 'open';
    const lateOut = isLate ? { next: late.tr.unitId } : null;
    const lateLines = !parent ? [] : isLate ? [tw(this.langOf(parent), 'lateDone', { next: late.tr.unitId })] : isMaybe ? [tw(this.langOf(parent), 'lateMaybe', { prev: late.prevUnit.id, from: this.nameOf(late.prevUnit.from) })] : [];
    if (isLate || isMaybe) st.addEvent(caller.sessionId, 'unit_done_late', { kind: late.kind, unitId: unit.id, tryId: tr.id, other: late.kind === 'late' ? late.tr.unitId : late.prevUnit.id });
    const closeMin = b.doneClose ? b.doneClose.willClose(caller, unit, result, selfLand) : null; // done-autoclose: 판이 곧 닫을 하위면 분
    const landLines = [...lateLines, ...(selfLand ? selfLand.lines || [] : []), ...bundle, ...(closeMin ? [tw(this.langOf(parent), 'closeSoon', { child: this.nameOf(caller.sessionId), min: closeMin })] : [])]; // k16: 착지함·착지 대기 줄(받는 부모의 언어). delivery-fu 2: 늦은 보고 줄이 맨 앞
    const canonL = this.canonLines(canon, result, parent);
    const val = { result, text, ...(landLines.length ? { extra: landLines } : {}), ...(recLines.length ? { records: recLines } : {}), ...(canonL.length ? { canon: canonL } : {}) }; // k17(M3e)
    let claimedBy, noticeDeliveryId = null;
    const ws = this.waiters.get(`${unit.from}>${unit.to}`);
    const human = !!(unit.meta && unit.meta.human); // P321: 사람이 맡긴 착지(worktree-session.mjs). 부모 대신 사람에게 결정 카드로
    if (human && unit.origin === 'merge_request') { claimedBy = 'record'; if (b.wtSessions) b.wtSessions.onLandEnd(caller, unit, result, text, { landed: !!(selfLand && selfLand.state === 'landed'), why: none }); }
    else if (!parent || unit.from === unit.to) claimedBy = 'record';
    else if (ws && ws.size) { claimedBy = 'wait'; for (const w of ws) w.got = { ...val, tryId: tr.id }; }
    else {
      const extra = [...landLines, ...canonL /* k17: 착지 줄 바로 뒤(k16 자리) */, ...recLines, ...(remoteNote ? [remoteNote.replace(/^\[Atrium\] /, '')] : []) /* P450 */, ...(note ? [note] : []) /* P412: 제 워크트리로 판정했거나 그 워크트리가 없다. P450: 원격 브랜치를 못 가져옴 */, ...(b.docs ? b.docs.doneLines(parent) : []), ...this.laneLines(unit, result, parent)]; // P500: 레인 한 줄(글 끝) // P257: 지휘 세션이면 문서 규칙 한 줄(점검 경고는 전달 직전에 붙는다)
      const d = b.queue.enqueue(parent.sessionId, doneNotice({ child: this.nameOf(caller.sessionId), unitId: unit.id, result, text, spec: unitTitle(unit), extra, lang: this.langOf(parent) })); // P513: 맡긴 세션의 언어
      claimedBy = 'queue'; noticeDeliveryId = d.deliveryId;
    }
    st.updateTry(tr.id, { claimedBy, noticeDeliveryId });
    if (selfLand) try { this.b.lander.afterDone(caller, unit, selfLand); } catch (e) { b.log('land after done error', e.stack); } // k16: 착지함 → 턴 끝에 닫고 치우기, 착지 대기 → meta.landWait
    if (closeMin) try { b.doneClose.mark(unit.id); } catch (e) { b.log('done close mark error', e.stack); }
    // 연결 기록: 위 → 하위 선에 보고(답)로
    const l = parent && unit.from !== unit.to ? (st.linkByPair(unit.from, unit.to) || null) : null;
    if (l && !l.removedAt) b.linkEvent(l, 'reply', text, { via: 'atrium', verb: 'done', result, unitId: unit.id, claimedBy, ...(noticeDeliveryId ? { deliveryId: noticeDeliveryId } : {}) });
    st.addEvent(caller.sessionId, 'unit_done', { unitId: unit.id, tryId: tr.id, result, chars: text.length, claimedBy, noticeDeliveryId, ...(allRecords ? { records: allRecords.files.length } : {}) });
    b.log(`unit ${unit.id} done ${result} by ${caller.name} → ${parent ? parent.name : '(closed)'} via ${claimedBy}`);
    if (this.branch && this.branch.news) this.branch.news.onDone(caller, unit, result, text); // P204: 동료 소식에 done 한 줄
    this.laneTouch(unit.id); // P500: 보고됨·병합됨(착지)·실패
    const next = this.pump(caller.sessionId);
    // broadcastSession은 pump 뒤에 호출해야 onSession이 줄 선 다음 일을 먼저 꺼내 next가 null이 되는 현상을 막는다.
    if (allRecords && b.broadcastSession) try { b.broadcastSession(caller, { cause: 'records' }); } catch {} // P334: 카드의 기록 단추
    return { unit: unit.id, result, parent: this.nameOf(unit.from), parentOpen: !!parent, claimedBy, next: next ? { unit: next.tryRow.unitId } : null, ...(lateOut ? { late: lateOut } : {}), queued: st.queuedUnitsOf(caller.sessionId).length, ...(attached ? { records: { dir: attached.dir, files: attached.files } } : {}), ...(selfLand ? { land: selfLand.state } : {}) };
  }

  // ---------- atrium item | items ----------
  item(caller) {
    const st = this.store();
    const tr = st.openTryOf(caller.sessionId);
    const queued = st.queuedUnitsOf(caller.sessionId).length;
    if (!tr) return { item: null, queued };
    const u = st.getUnit(tr.unitId);
    const lane = this.laneTry('item', () => this.lanes.itemView(u.id), null); // P500: 맡은 레인 항목
    const brief = this.briefView(u); // P510: 지시서 기록
    const progress = this.progressOf(caller, u); // P443: 진행 메모 자리
    return { item: { id: u.id, from: this.nameOf(u.from), origin: u.origin, spec: u.spec, createdAt: u.createdAt, startedAt: tr.startedAt, tries: st.triesOfUnit(u.id).length, stopReason: tr.stopReason, ...(lane ? { lane } : {}), ...(brief ? { brief } : {}), ...(progress ? { progress } : {}) }, queued };
  }
  // P443: 하위 워커의 진행 메모 자리 = 그 세션 작업 폴더의 git 뿌리(없으면 작업 폴더)/.atrium/progress/<워커>-<일>.md.
  //   워커의 트리 안(워크트리 세션은 주 체크아웃에 쓰지 못할 수 있다)이고 progress/는 git 밖(ensureAtriumDir가 .atrium/.gitignore에 둔다). 판은 폴더만 만들고 파일은 워커가 쓴다.
  //   일이 기록 파일을 정했으면 그것이 먼저다(안내문 resumeRule)
  //   make false(atrium items: 맡긴 쪽이 보기만)면 폴더를 만들지 않는다
  progressOf(s, u, { make = true } = {}) {
    const cwd = (s && s.rt && s.rt.cwd) || (s && s.cwd) || null;
    if (!cwd || !u) return null;
    const first = u.id;
    // P449: 원격 기계 세션은 원격 posix 경로 그대로(이 PC에서 path.resolve·git·mkdir하지 않는다: 전에는 E:\home\…을 이 PC에 만들었다). 폴더는 워커가 만든다
    if (sessionMachine(s)) return { path: `${String(cwd).replace(/\/+$/, '')}/${ATRIUM_DIR}/progress/${recordFolder(this.nameOf(s.sessionId), first)}.md`, exists: null };
    const home = resumeCwdOf(s); // 제 워크트리가 있으면 거기(자다 깬 뒤 rt.cwd는 주 체크아웃일 수 있다)
    const at = home.home && !home.gone ? home.cwd : cwd;
    const top = gitTop(at);
    const root = top || at;
    const dir = path.join(root, ATRIUM_DIR, 'progress');
    if (make) try { if (top) ensureAtriumDir(root); fs.mkdirSync(dir, { recursive: true }); } catch (e) { this.b.log && this.b.log('progress dir error', e.message); }
    const file = path.join(dir, recordFolder(this.nameOf(s.sessionId), first) + '.md');
    return { path: slash(file), exists: fs.existsSync(file) };
  }
  items(caller, o = {}) {
    const st = this.store();
    const limit = Math.min(Math.max(Number(o.limit) || 30, 1), 200);
    const units = st.unitsFrom(caller.sessionId, limit);
    const rows = units.map((u) => {
      const tr = st.lastTryOfUnit(u.id);
      return { id: u.id, to: u.to ? this.nameOf(u.to) : null, status: u.status, origin: u.origin, spec: clip(unitTitle(u).replace(/\s+/g, ' '), 120), // P267: 합치기 일은 첫 줄 createdAt: u.createdAt, closedAt: u.closedAt,
        queued: !tr && u.status === 'open', result: tr ? tr.result : null, text: tr && tr.doneText ? clip(tr.doneText, 1500) : null, stopReason: tr ? tr.stopReason : null, claimedBy: tr ? tr.claimedBy : null,
        ...(u.records ? { records: { dir: u.records.dir, files: u.records.files.map((f) => f.name) } } : {}), // P334
        ...((x) => (x ? { brief: x } : {}))(this.briefView(u)), // P510: 지시서 기록
        ...(u.status === 'open' && u.to ? ((x) => (x ? { progress: x.path } : {}))(this.progressOf(this.b.sessions && this.b.sessions.get(u.to), u, { make: false })) : {}), // P443: 하위의 진행 메모 자리(열린 일만)
      };
    });
    return { items: rows, open: rows.filter((r) => r.status === 'open').length };
  }

  // ---------- 상태 변화(L4 자리) ----------
  // 그 시도의 턴이 done 없이 끝나 쉬면 stop_reason을 적는다. 자기 아래에 열린 일이 있으면 하위를 기다리는 것이라 적지 않는다.
  // 붙잡아 둔 다른 일이 있으면 이 시도를 끝내고(일은 열린 채) 다음 일을 넣는다.
  // P181: 멈춤(보고 없이 쉼, 오류, 사람이 필요함)을 상위에게 한 번 알린다(unit-stops.mjs)
  onSession(s, sum) {
    const sid = s.sessionId; const st = this.store();
    const prev = this.prev.get(sid);
    this.prev.set(sid, sum.state);
    if (sum.state === 'exited' && this.onExited(s, sum)) return; // P216
    const tr = prev !== sum.state ? st.openTryOf(sid) : null;
    const why = this.stops.onState(s, sum, prev, tr);
    if (why) {
      this.recordStop(s, tr, why);
      if (why !== 'needs_human' && this.queued.has(sid)) { st.updateTry(tr.id, { endedAt: Date.now() }); this.pump(sid); }
    }
    if (this.queued.has(sid) && (sum.state === 'ready' || sum.state === 'sleeping')) this.pump(sid); // 백엔드가 다시 뜬 뒤 등
  }
  // P296: 판이 마지막 답으로 닫기(런처 칸 reportFallback last_answer: 하네스가 atrium을 못 돌린다). 턴이 끝난 뒤 그 턴의 답(turnAt 뒤)을
  //   FALLBACK_ANSWER_MS까지 기다려 done ok로 닫는다(글 머리에 판이 닫았다는 표시). 그새 done이 왔거나 다시 일하면 닫지 않는다.
  //   닫기가 거절되면(착지하지 않은 브랜치 not_landed 등) 일을 열어 둔 채 멈춤을 적고 부모에게 알린다(fallbackRefused)
  //   맡긴 세션의 이어지는 글이 대기열에 있거나 들어가는 중이면 닫지 않고 미룬다(unit-stops defer). 답과 착지 판정을 기다린 뒤에도 다시 본다
  async fallbackDone(s, tr, turnAt = 0) {
    const sid = s.sessionId; const going = this.closing.get(sid);
    if (going && going.tryId === tr.id && going.turnAt === turnAt) return null; // 같은 턴 끝을 이미 닫는 중
    const run = { tryId: tr.id, turnAt };
    this.closing.set(sid, run);
    try { return await this.fallbackClose(s, tr, turnAt, run); } catch (e) { this.b.log('fallback done error', e.stack); return null; } finally { if (this.closing.get(sid) === run) this.closing.delete(sid); }
  }
  // 그 시도를 맡긴 세션이 덧붙인 글인가(일 머리 전달은 아니다). 판 알림과 예약 글(origin board)은 세지 않는다
  isFollowup(tr, d) {
    const u = this.store().getUnit(tr.unitId);
    return !!u && !!d && d.origin === 'agent' && d.fromSession === u.from && d.deliveryId !== tr.deliveryId;
  }
  // 아직 끝나지 않은 이어지는 글 → 전달 | null. OmO가 받아 쥔 스티어링은 확인된 뒤라 대기열에 없어 held에서 찾는다
  waitingFrom(tr) {
    const q = this.b.queue;
    if (!q || typeof q.list !== 'function') return null;
    const x = q.list(tr.sessionId).find((d) => this.isFollowup(tr, d));
    if (x) return x;
    if (!q.held || typeof q.recordSeen !== 'function') return null;
    for (const { d } of q.held.values()) {
      if (d.sessionId !== tr.sessionId || !this.isFollowup(tr, d)) continue;
      try { if (q.recordSeen(d.sessionId, d.wire ?? d.text, d.sentAt) === 'accepted') return d; } catch {}
    }
    return null;
  }
  async fallbackClose(s, tr, turnAt, run) {
    const b = this.b; const st = this.store(); const sid = s.sessionId;
    const t0 = Date.now();
    const fresh = () => !!(s.rt && s.rt.lastAnswer && (s.rt.lastAnswerAt || 0) >= (turnAt || t0) - 1000);
    while (!fresh() && Date.now() - t0 < (this.fallbackMs ?? FALLBACK_ANSWER_MS)) await new Promise((r) => setTimeout(r, 300));
    const cur = st.openTryOf(sid);
    const stale = () => this.closing.get(sid) !== run || !b.sessions.has(sid); // 그새 새 턴이 끝났거나(그 턴이 본다) 닫혔다
    const busy = () => this.prev.get(sid) === 'working' || this.stops.settling(sid, tr);
    if (!cur || cur.id !== tr.id || stale()) return null;
    if (this.prev.get(sid) === 'working') { this.stops.defer(s, tr); return null; }
    // P383: 그 턴이 실패로 끝났으면(OmO provider_error 등: 기록의 오류·생명 주기 failed, 화면 상태 줄) ok로 닫지 않는다.
    //   Claude Code의 오류 턴과 같이 "done 없이 멈춤: 오류로 턴이 끝났다"(turn_error)로 부모에게 알리고 일은 열어 둔다(부모가 다시 시키거나 끈다)
    let fail = null;
    try { fail = typeof b.turnFailure === 'function' ? b.turnFailure(s) : (s.rt && s.rt.turnError) || null; } catch { fail = null; }
    if (fail) {
      st.addEvent(sid, 'unit_done_fallback_skipped', { unitId: tr.unitId, tryId: tr.id, why: 'turn_failed', type: fail.type || null, via: fail.via || null });
      b.log(`unit ${tr.unitId}: last-answer close skipped, turn of ${this.nameOf(sid)} failed (${fail.type || 'error'})`);
      this.stops.undefer(sid);
      this.recordStop(s, tr, 'turn_error');
      if (this.stops) this.stops.add(tr, st.getUnit(tr.unitId), 'turn_error', turnErrorDetail(fail));
      return null;
    }
    const x = this.waitingFrom(tr);
    if (x || busy()) { this.stops.defer(s, tr, x); return null; }
    this.stops.undefer(sid);
    const answer = s.rt && s.rt.lastAnswer ? String(s.rt.lastAnswer) : '';
    const pl = this.langOfId((st.getUnit(tr.unitId) || {}).from); // P513: 맡긴 세션(보고를 읽는 쪽)의 언어
    const body = answer.trim() ? clip(answer, DONE_TEXT_MAX - 200) : tw(pl, 'noAnswer');
    const text = `${FALLBACK_MARKS[pl]} ${body}`;
    const beforeDone = () => {
      if (stale() || busy() || this.waitingFrom(tr)) throw apiError('fallback_held', 'follow-up arrived');
      st.addEvent(sid, 'unit_done_fallback', { unitId: tr.unitId, tryId: tr.id, chars: body.length, fresh: fresh() });
      b.log(`unit ${tr.unitId} closed by board with last answer of ${this.nameOf(sid)}`);
    };
    try { return await this.doneVerb(s, { result: 'ok', text, fallback: true, beforeDone }); } catch (e) {
      const w = this.waitingFrom(tr);
      if (w || e.code === 'fallback_held') { if (!stale()) this.stops.defer(s, tr, w); return null; } // 거절이어도 이어지는 글이 있으면 멈춤이 아니다
      b.log(`fallback done failed: ${e.message}`); this.fallbackRefused(s, tr, e, pl); return null;
    }
  }
  // 대신 닫기의 거절(2026-12-24: 전에는 로그만 남겨 부모가 몰랐다). 같은 멈춤을 되풀이해 알리지 않는 것은 보통 멈춤과 같다(P281 quietWhy)
  fallbackRefused(s, tr, e, lang) {
    const st = this.store(); const sid = s.sessionId;
    const cur = st.getTry(tr.id), unit = st.getUnit(tr.unitId);
    if (!cur || cur.result != null || cur.endedAt || !unit || unit.status !== 'open') return; // 그새 done이 왔거나 닫혔다
    st.addEvent(sid, 'unit_done_fallback_refused', { unitId: unit.id, tryId: tr.id, why: e.code || 'error', ...(e.branch ? { branch: e.branch, target: e.target, ahead: e.ahead } : {}) });
    const quiet = this.stops.quietWhy(sid, cur, unit);
    this.recordStop(s, tr, 'idle_no_done');
    if (quiet) { st.addEvent(sid, 'unit_stop_quiet', { unitId: unit.id, tryId: tr.id, why: 'idle_no_done', because: quiet }); return; }
    const child = this.nameOf(sid);
    this.stops.add(tr, unit, 'idle_no_done', e.code === 'not_landed' ? tw(lang, 'fallbackNotLanded', { child, branch: e.branch, target: e.target, ahead: e.ahead }) : tw(lang, 'fallbackRefused', { error: clip(String(e.message || e.code), 300) }));
  }
  // 시도의 멈춤을 적는다(stop_reason, 세션 이벤트, 장부). P235: unit-stops가 늦게 적을 때도 쓴다
  recordStop(s, tr, why) {
    const st = this.store();
    st.updateTry(tr.id, { stopReason: why });
    st.addEvent(s.sessionId, 'unit_stop', { unitId: tr.unitId, tryId: tr.id, why });
  }
  // P216: 판이 띄운 세션의 에이전트가 끝나 셸만 남았다(exited). 열린 시도를 stop_reason exited로 닫고 위 세션에게 한 번 알린다.
  //   일은 취소한다(다시 맡기기 대신 알리기만).
  //   백엔드가 다시 떴을 때 이미 끝나 있던 세션도 첫 방송에서 같은 길을 탄다. → 'exited' | null
  onExited(s, sum) {
    const b = this.b; const st = this.store(); const sid = s.sessionId;
    const exit = sum.exit || (s.rt && s.rt.exit) || null;
    if (!agentExited(exit) || (b.killing && b.killing.has(sid))) return null;
    const tr = st.openTryOf(sid);
    if (!tr) return null;
    const now = Date.now();
    const unit = st.getUnit(tr.unitId);
    st.updateTry(tr.id, { endedAt: now, stopReason: 'exited' });
    st.addEvent(sid, 'unit_stop', { unitId: tr.unitId, tryId: tr.id, why: 'exited', exit: { kind: exit.kind, code: exit.code ?? null } });
    b.log(`unit ${tr.unitId} try ${tr.id} stopped: ${this.nameOf(sid)} exited (${exit.kind}${exit.code != null ? ` code ${exit.code}` : ''})`);
    const sus = launchArgsSuspect(s.rt, exit); // P238: 띄운 지 곧바로 종료 코드 2
    if (s.rt) s.rt.launchSuspect = sus;
    if (sus) b.log(`${this.nameOf(sid)} exited ${sus.ms}ms after launch with code ${sus.code}: launch arguments may be invalid`);
    let detail = null;
    if (unit && unit.status === 'open') { st.updateUnit(unit.id, { status: 'cancelled', closedAt: now }); detail = tw(this.langOfId(unit.from), 'reassign'); this.laneTouch(unit.id); } // P500: 끊김
    if (sus) { const bl = unit ? this.langOfId(unit.from) : 'ko'; detail = detail ? `${badArgsText(sus, bl)}. ${detail}` : badArgsText(sus, bl); } // P423: 받는 부모의 언어
    if (exit.error) { const sl = tw(unit ? this.langOfId(unit.from) : 'ko', 'screenError', { error: exit.error }); detail = detail ? `${sl}. ${detail}` : sl; } // P513: 부모가 읽는다 // P337: 띄우자마자 끝난 에이전트의 끝 화면 문장(claude -w가 워크트리를 만들지 못함 등)
    this.stops.onExited(tr, unit, detail);
    return 'exited';
  }
  // 세션이 끝났다: 열린 시도는 closed로 끝나고 그 일과 붙잡아 둔 일은 취소된다.
  // P181: 상위에게 멈춤(closed)을 알린다(위 세션의 child-kill이면 알리지 않는다) → 알림을 건 상위 ID | null
  onClosed(s, { reason = null, byParent = false } = {}) {
    const st = this.store(); const now = Date.now();
    const tr = st.openTryOf(s.sessionId);
    const unit = tr ? st.getUnit(tr.unitId) : null;
    if (tr) { st.updateTry(tr.id, { endedAt: now, stopReason: 'closed' }); st.updateUnit(tr.unitId, { status: 'cancelled', closedAt: now }); this.laneTouch(tr.unitId); } // P500: 끊김
    const queuedNow = st.queuedUnitsOf(s.sessionId);
    for (const u of queuedNow) { st.updateUnit(u.id, { status: 'cancelled', closedAt: now }); this.laneTouch(u.id); }
    this.queued.delete(s.sessionId);
    this.prev.delete(s.sessionId);
    return this.stops.onClosed(s, tr, unit, reason, { byParent });
  }
}

