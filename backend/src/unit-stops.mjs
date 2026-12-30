// P181: 보고 없이 멈춘 하위를 상위에게 한 번 알리기(하네스 0단계 L4, docs research harness-arch.md 3·9·12절).
// - 대상: 첫 요청 머리를 받은 열린 시도(unit_tries.header, 그 첫 요청이 들어감 confirmed). 머리 없이 도는 세션은 알리지 않는다(상위에 새 턴이 생기지 않게).
// - 받는 쪽: 그 일을 맡긴 세션(work_units.from, 일 관계의 상위).
// - 까닭(unit_tries.stop_reason과 같다): idle_no_done(done 없이 턴을 끝내고 쉼), turn_error(오류로 턴이 끝남),
//   needs_human(승인·신뢰 질문 등 사람의 답을 기다림: waiting·trust_wait), closed(세션이 닫힘). 멈출 때마다 한 번.
// - P216: exited(에이전트만 끝나고 셸 패널이 남음, 판이 끄라고 하지 않았고 사람이 끝낸 것도 아님: exit.kind other). 시도를 닫는다(work-units onExited).
//   일은 취소된다.
// - 하위를 기다리며 쉬는 중간 워커(자기가 맡긴 열린 일이 있다)는 idle_no_done을 알리지 않는다. 대신 나무 전체(push-cycle cycleCheck)가
//   쉬는데 열린 시도가 남았으면 그 나무의 맨 위 일의 상위에게 한 번 알린다(tree_quiet). 나무에 다시 움직임이 생기면 다음 쉼에 다시 알린다.
// - 같은 상위로 가는 알림은 묶는다(link-notice NoticeBatcher). 보내기 전에 done이 왔거나 다시 일하기 시작했으면 그 줄은 보내지 않는다.
// - 그 하위를 atrium wait·prompt --wait로 기다리는 상위에게는 보내지 않는다(기다림이 멈춤을 돌려준다).
// - P281: 받는 쪽이 할 일이 없는 idle_no_done은 알리지 않는다(판 알림 하나가 상위의 턴 하나다). 시도의 stop_reason은 그대로 적고
//   하위 세션 이벤트 unit_stop_quiet { unitId, tryId, why, because }를 남긴다.
//   · asked_parent: 그 턴에 하위가 마지막으로 낸 판 명령(/branch/* 요청, 상태 줄의 usage-report는 빼고)이 그 일을 맡긴 세션(work_units.from)에게
//     보낸 atrium prompt(대기열·스티어링)다. 턴의 시작은 판이 본 쉼(ready·error·sleeping 등) → working 바뀜의 시각(사람의 답을 기다렸다 돌아온 것은
//     새 턴이 아니다). 백엔드가 다시 떠 시작 시각이나 명령을 모르면 알린다.
//   · repeat: 같은 시도에 idle_no_done 알림을 이미 보냈고, 그 뒤로 상위가 하위에게 보낸 새 글(deliveries.from_session = 상위)이 없다.
//     사람이나 다른 세션이 깨워 다시 멈춘 것이다. 상위가 글을 보냈으면 다시 알린다(상위는 done을 기다린다).
// - Claude hook에 기대지 않는다: 멈춤은 터미널 상태(broadcastSession → bus 'session'), 끝은 atrium done이라 Claude Code·Codex·opencode·pi가 같다.
// - P441: 화면에서 읽은 막힘(ask kind screen·unknown_dialog: hook·기록에서 온 질문이 아니다)의 needs_human은 바로 적지도 알리지도 않는다.
//   설정 screenAskNoticeSec(기본 30초, 0이면 바로) 동안 같은 막힘이 이어질 때만 그때 stop_reason을 적고 묶음에 넣는다. 그 전에 막힘이 풀리면
//   하위 세션 이벤트 unit_stop_quiet { why: needs_human, because: 'screen_brief', ms }만 남긴다.
//   까닭: 판·터미널이 다시 떠 OmO를 되살린 직후 시작·고르기 화면이 12~17초 blocked로 읽혀 "사람의 답을 기다린다" 헛 멈춤 알림이 갔다(11-29·12-01 실제 판).
//   기록·hook의 질문(질문 창·권한 창), 화면에서 읽은 권한 창(fromScreen permission, P232), 신뢰 질문(trust_wait)은 지금 그대로 바로 본다.
import { NoticeBatcher, NOTICE_BATCH_MS, closeWhy } from './link-notice.mjs';
import { agyItems, agyBgShells, agyResting, agyNowFresh } from './agy-tasks.mjs';
import { progressReadersOf, readProgress } from './inner-progress.mjs';
import { BOARD_PREFIX } from './text.mjs';
import { langFor } from './notice-lang.mjs'; // P420: 멈춤 알림은 받는 상위 세션의 언어
import { makeT } from './texts/index.mjs';
import { TEXTS } from './texts/notices.mjs';
import { treeIndex, cycleCheck } from './push-cycle.mjs';
import { clip } from './text.mjs';
import { unitTitle, FALLBACK_ANSWER_MS } from './work-units.mjs';
import { deriveState, needKey } from './state.mjs'; // P381: 보내기 전에 같은 질문을 아직 기다리는지
import { askDetailText } from './omo-record.mjs'; // P381: 멈춤 알림에 질문 본문·보기·추천·마감
// P238: 띄운 지 곧바로 종료 코드 2로 끝난 에이전트는 띄우기 인자 오류일 수 있다(CLI 인자 분석기의 오류 종료 코드, Codex의 맞지 않는 인자 등).
//   QUICK_EXIT_MS: 판이 명령을 넣은 때부터 끝남을 안 때까지(셸이 명령을 받아 CLI가 뜨고 끝나는 시간과 터미널 서버의 알림을 더한 여유)
export const QUICK_EXIT_MS = 2500;
// P383: 실패한 턴(rt.turnError: omo 기록·화면에서 읽은 오류)의 멈춤 알림 덧말 한 줄 | null
export const turnErrorDetail = (f) => (f ? clip(`${f.type || 'error'}${f.message ? ': ' + String(f.message).replace(/\s+/g, ' ') : ''}`, 200) : null);
export const BAD_ARGS_CODE = 2;
// 명령 줄 보이기: 빈칸·따옴표가 있는 낱말만 큰따옴표로 감싼다
export function commandLine(argv) {
  return (argv || []).map((w) => { const s = String(w); return s === '' || /[\s"]/.test(s) ? `"${s.replace(/"/g, '\\"')}"` : s; }).join(' ');
}
// rt(세션 런타임), exit(rt.exit) → { code, ms, argv, line } | null. rt.agentStartedAt·launchArgv는 startHarness가 적는다(없으면 launchedAt)
export function launchArgsSuspect(rt, exit) {
  if (!rt || !exit || exit.code !== BAD_ARGS_CODE || !exit.at) return null;
  const t0 = rt.agentStartedAt || rt.launchedAt;
  if (!t0) return null;
  const ms = exit.at - t0;
  if (ms < 0 || ms > QUICK_EXIT_MS) return null;
  const argv = Array.isArray(rt.launchArgv) ? rt.launchArgv.map(String) : null;
  return { code: BAD_ARGS_CODE, ms, argv, line: argv ? commandLine(argv) : null };
}
const t = makeT(TEXTS, 'notices');
// 멈춤 알림에 붙이는 글(에이전트가 읽는다). P420: lang은 받는 상위 세션의 언어(주지 않으면 ko)
export const badArgsText = (x, lang = 'ko') => t(lang, 'stops.badArgs', { s: (x.ms / 1000).toFixed(1), code: x.code, line: x.line });

// AGY 백그라운드 셸·명령 장기 hang 감시 기본 기준(15분)
export const BG_STALL_MS = 15 * 60 * 1000;
export const STOP_REASONS = ['idle_no_done', 'turn_error', 'needs_human', 'closed', 'tree_quiet', 'exited'];
// 까닭 → 글(사전 stops.why.<까닭>. exited는 P216)
const whyText = (why, lang) => (STOP_REASONS.includes(why) ? t(lang, `stops.why.${why}`) : why);
const STOPPED = new Set(['ready', 'error', 'sleeping']); // 쉼(보내기 전에 다시 일하기 시작했는지 볼 때)
const HUMAN = new Set(['waiting', 'trust_wait']);
// P441: 화면에서 읽은 막힘의 needs_human을 알리기 전에 이어져야 하는 시간(판 설정 screenAskNoticeSec)
export const SCREEN_ASK_HOLD_SEC = 30;
export const screenHoldMsOf = (settings) => { const v = Number(settings && settings.screenAskNoticeSec); return (Number.isFinite(v) && v >= 0 ? v : SCREEN_ASK_HOLD_SEC) * 1000; };
// 화면 끝만 보고 막혔다고 읽은 대기인가(hook·기록의 질문이 아니다. needKey가 'screen'으로 묶는 두 종류)
export const screenOnlyAsk = (state, ask) => state === 'waiting' && !!ask && (ask.kind === 'screen' || ask.kind === 'unknown_dialog');

// 알림 한 줄: @하위의 일 u…("할 일 앞부분"): 까닭
export function stopLine({ child, unitId, spec, why, detail = null, lang = 'ko' }) {
  return t(lang, 'stops.line', { child, unitId, spec: clip(String(spec || '').replace(/\s+/g, ' '), 50), why: whyText(why, lang), detail });
}
// 상위가 받는 글(판 알림 꼴이라 상위 카드의 마지막 지시가 되지 않는다)
export function stopNoticeText(lines, lang = 'ko') {
  const ls = lines.map((l) => (typeof l === 'string' ? l : l.line));
  if (lines.length && lines.every((l) => l && l.why === 'bg_stall')) return ls.map((l) => `${BOARD_PREFIX} ${l}`).join('\n');
  const head = ls.length === 1 ? [`${BOARD_PREFIX} ${t(lang, 'stops.headOne', { line: ls[0] })}`] : [`${BOARD_PREFIX} ${t(lang, 'stops.headMany')}`, ...ls.map((l) => `- ${l}`)];
  const exited = lines.some((l) => l && l.why === 'exited') ? t(lang, 'stops.exited') : ''; // P216
  return [...head, t(lang, 'stops.can', { exited })].join('\n');
}

export class UnitStops {
  // units: WorkUnits
  constructor(b, units, { batchMs = NOTICE_BATCH_MS, bgStallMs = BG_STALL_MS, now = () => Date.now() } = {}) {
    this.b = b; this.units = units; this.bgStallMs = bgStallMs; this.now = now;
    // P182: 나무 전체가 쉼을 알린 표시는 시도의 열(unit_tries.quiet_at)이다. 나무에 움직임이 생기면 지운다. 백엔드가 다시 떠도 되풀이하지 않는다
    this.timer = null;
    // P281: 턴 시작 시각(세션 → ms), 마지막 판 명령(세션 → { at, op, to }), 시도별 idle_no_done 알림을 보낸 때(시도 → ms). 메모리에만 둔다
    this.turnAt = new Map(); this.lastCmd = new Map(); this.idleSent = new Map();
    // P441: 화면에서 읽은 막힘을 지켜보는 중(세션 → { tryId, at, timer }). holdMs를 주면(시험) 설정 대신 쓴다
    this.screenHolds = new Map(); this.holdMs = null;
    // AGY 백그라운드 셸 hang 감시: 이미 알린 작업(세션 → Set<tryId:itemKey>)과 다음 기한 시계(세션 → timer)
    this.bgStallSent = new Map(); this.bgStallTimers = new Map();
    // 맡긴 세션의 이어지는 글이 남아 판의 대신 닫기를 미룬 시도(세션 → { tryId, timer }). timer: 그 글이 턴 없이 끝났을 때 다시 볼 시계
    this.deferred = new Map();
    this.batch = new NoticeBatcher({
      batchMs,
      canSend: (sid) => b.sessions.has(sid) && !(b.killing && b.killing.has(sid)),
      keep: (sid, l) => this.still(l),
      format: (lines, sid) => stopNoticeText(lines, langFor(b, sid)), // P420: 받는 상위의 언어
      send: (sid, text, lines) => {
        const st = b.store; const d = b.queue.enqueue(sid, text); const now = Date.now();
        for (const l of lines) { st.updateTry(l.tryId, { notifiedAt: now }); if (l.why === 'idle_no_done') this.idleSent.set(l.tryId, now); }
        st.addEvent(sid, 'unit_stop_notice', { items: lines.map((l) => ({ unitId: l.unitId, tryId: l.tryId, why: l.why })), deliveryId: d.deliveryId });
        b.log(`unit stop notice → ${units.nameOf(sid)}: ${lines.map((l) => `${l.unitId} ${l.why}`).join(', ')}`);
        return d;
      },
      onDrop: (sid, lines) => {
        for (const l of lines) if (l && l.why === 'bg_stall' && l.taskKey) { const set = this.bgStallSent.get(l.sessionId); if (set) { set.delete(l.taskKey); if (!set.size) this.bgStallSent.delete(l.sessionId); } }
        if (b.sessions.has(sid)) b.store.addEvent(sid, 'unit_stop_notice_dropped', { items: lines.map((l) => ({ unitId: l.unitId, why: l.why })) });
      },
    });
  }
  store() { return this.b.store; }
  // P441: 판 설정(screenAskNoticeSec)
  screenHoldMs() {
    if (this.holdMs != null) return this.holdMs;
    let s = {}; try { s = this.b.features && this.b.features.settings ? this.b.features.settings.get() : {}; } catch { s = {}; }
    return screenHoldMsOf(s);
  }
  // P441: 지켜보던 화면 막힘을 그만 본다. why가 있으면(막힘이 그 전에 풀림) 이벤트를 남긴다
  clearHold(sid, why = null) {
    const h = this.screenHolds.get(sid);
    if (!h) return;
    clearTimeout(h.timer); this.screenHolds.delete(sid);
    if (why) {
      const ms = Date.now() - h.at;
      try { this.store().addEvent(sid, 'unit_stop_quiet', { unitId: h.unitId, tryId: h.tryId, why: 'needs_human', because: why, ms }); } catch {}
      this.b.log(`unit stop not noticed: ${this.units.nameOf(sid)} ${h.unitId} needs_human (${why}, ${ms}ms)`);
    }
  }
  // P441: 화면 막힘이 holdMs 동안 이어졌다 → 그때의 상태로 needs_human을 적고 알린다(그새 기록의 질문이 됐으면 그 질문으로)
  holdDone(sid) {
    const h = this.screenHolds.get(sid);
    if (!h) return null;
    this.screenHolds.delete(sid);
    const st = this.store(); const s = this.b.sessions.get(sid); const tr = st.getTry(h.tryId);
    if (!s || !tr || tr.result != null || tr.endedAt || !HUMAN.has(this.units.prev.get(sid))) return null;
    const unit = st.getUnit(tr.unitId);
    if (!unit || unit.status !== 'open') return null;
    const sum = s.rt && s.rt.term ? deriveState(s.rt) : { state: this.units.prev.get(sid), ask: h.ask };
    if (!HUMAN.has(sum.state)) return null;
    this.units.recordStop(s, tr, 'needs_human');
    this.humanNotice(s, tr, unit, sum);
    return 'needs_human';
  }
  // P281: 하위가 판 명령을 냈다(Branch.dispatch). 상태 줄이 알아서 부르는 usage-report는 에이전트의 명령이 아니다
  noteCommand(sid, op) { if (op !== 'usage-report') this.lastCmd.set(sid, { at: Date.now(), op, to: null }); }
  // P281: atrium prompt가 글을 받는 세션의 대기열에 넣었다(agent-verbs prompt)
  notePrompt(sid, to) { this.lastCmd.set(sid, { at: Date.now(), op: 'prompt', to }); }
  // P281: 이 idle_no_done을 알리지 않을 까닭 → 'asked_parent' | 'repeat' | null
  quietWhy(sid, tr, unit) {
    if (!unit) return null;
    const c = this.lastCmd.get(sid); const t0 = this.turnAt.get(sid);
    if (c && c.op === 'prompt' && c.to === unit.from && t0 != null && c.at >= t0) return 'asked_parent';
    const sent = this.idleSent.get(tr.id) ?? (tr.stopReason === 'idle_no_done' && tr.notifiedAt ? tr.notifiedAt : null); // 다시 뜬 뒤는 시도의 열로
    if (sent == null) return null;
    const p = this.store().lastDeliveryFrom(sid, unit.from);
    return p != null && p > sent ? null : 'repeat';
  }
  waited(fromId, toId) { const ws = this.units.waiters.get(`${fromId}>${toId}`); return !!(ws && ws.size); }
  // 상위의 묶음에 한 줄을 더한다
  add(tr, unit, why, detail = null, { askKey = null } = {}) {
    if (!unit || !this.b.sessions.has(unit.from)) return false;
    if (unit.from === tr.sessionId) return false; // 자기에게 맡긴 일(자기에게 멈춤을 알리면 끝없이 돈다)
    if (unit.meta && unit.meta.human) return false; // P321: 사람이 맡긴 착지의 멈춤은 그 세션 자신에게 알리지 않는다
    if (why !== 'tree_quiet' && this.waited(unit.from, unit.to)) return false;
    const line = stopLine({ child: this.units.nameOf(tr.sessionId), unitId: unit.id, spec: unitTitle(unit), why, detail, lang: langFor(this.b, unit.from) });
    this.store().addEvent(tr.sessionId, 'unit_stop_seen', { unitId: unit.id, tryId: tr.id, why });
    return this.batch.add(unit.from, { key: `${tr.id}:${why}:${tr.sessionId}${askKey ? `:${askKey}` : ''}`, tryId: tr.id, unitId: unit.id, sessionId: tr.sessionId, why, line, askKey });
  }
  // 보낼 때 아직 알릴 것인가: done이 오지 않았고, 다시 일하기 시작하지 않았다
  still(l) {
    const st = this.store(); const tr = st.getTry(l.tryId);
    if (!tr || tr.result != null) return false;
    if (l.why === 'closed') return true;
    if (l.why === 'exited') return true;
    const unit = st.getUnit(tr.unitId);
    if (!unit || unit.status !== 'open') return false;
    if (l.why === 'tree_quiet') return this.treeQuiet(tr) === true;
    if (!this.b.sessions.has(tr.sessionId)) return false; // 닫혔으면 closed 줄이 따로 간다
    const state = this.units.prev.get(tr.sessionId);
    if (l.why === 'needs_human' && l.askKey) { // P381: 기록에서 읽은 질문이면 그 질문을 아직 기다릴 때만(사람이 이미 답했거나 다른 질문이면 보내지 않는다)
      const s = this.b.sessions.get(tr.sessionId);
      return HUMAN.has(state) && !!(s && s.rt) && needKey(deriveState(s.rt)) === l.askKey;
    }
    if (l.why === 'bg_stall') {
      const s = this.b.sessions.get(tr.sessionId);
      const ok = !!(s && this.bgResting(s) && agyBgShells(s).some((x) => (l.itemId ? x.id === l.itemId : x.startedAt === l.startedAt)));
      if (!ok && l.taskKey) { const set = this.bgStallSent.get(l.sessionId); if (set) { set.delete(l.taskKey); if (!set.size) this.bgStallSent.delete(l.sessionId); } }
      return ok;
    }
    if (l.why === 'idle_no_done') {
      const s = this.b.sessions.get(tr.sessionId);
      if (s && this.innerNow(s)) return false;
    }
    return l.why === 'needs_human' ? HUMAN.has(state) : STOPPED.has(state);
  }

  // ---------- AGY 백그라운드 셸 장기 hang 감시(BG_STALL_MS) ----------
  bgResting(s) {
    if (!s || s.closedAt || (s.rt && s.rt.sleep)) return false;
    const prev = this.units.prev.get(s.sessionId);
    if (prev === 'sleeping' || prev === 'exited') return false;
    const termStatus = s.rt && s.rt.term ? s.rt.term.status : null;
    if (termStatus === 'working') return agyNowFresh(s) && (agyResting(s) || !!(s._agyNow && s._agyNow.rest));
    return STOPPED.has(prev) || termStatus === 'idle';
  }
  clearBgStallTimer(sid) {
    const h = this.bgStallTimers.get(sid);
    if (h) { clearTimeout(h); this.bgStallTimers.delete(sid); }
  }
  // 턴이 끝난 AGY 워커의 백그라운드 셸이 bgStallMs 이상 계속 매달려 있으면 작업당 한 번 부모에게 알린다
  checkBgStall(s, now = this.now()) {
    if (!s || (s.kind || 'claude') !== 'agy') return 0;
    const sid = s.sessionId, shells = agyBgShells(s);
    const activeKeys = new Set(shells.map((x) => String(x.id || x.startedAt)));
    const prevSent = this.bgStallSent.get(sid);
    if (prevSent) {
      for (const k of [...prevSent]) if (!activeKeys.has(k.slice(k.indexOf(':') + 1))) prevSent.delete(k);
      if (!prevSent.size) this.bgStallSent.delete(sid);
    }
    if (!shells.length || !this.bgResting(s)) { this.clearBgStallTimer(sid); return 0; }
    const st = this.store(), tr = st.openTryOf(sid);
    if (!tr || !tr.header) { this.clearBgStallTimer(sid); return 0; }
    const d = tr.deliveryId ? st.getDelivery(tr.deliveryId) : null;
    if (!d || d.status !== 'confirmed') { this.clearBgStallTimer(sid); return 0; }
    const unit = st.getUnit(tr.unitId);
    if (!unit || unit.status !== 'open' || !this.b.sessions.has(unit.from) || unit.from === sid || (unit.meta && unit.meta.human) || this.waited(unit.from, unit.to)) {
      this.clearBgStallTimer(sid); return 0;
    }
    let sent = this.bgStallSent.get(sid);
    if (!sent) { sent = new Set(); this.bgStallSent.set(sid, sent); }
    let count = 0, nextDue = Infinity;
    for (const item of shells) {
      const itemKey = String(item.id || item.startedAt), taskKey = `${tr.id}:${itemKey}`;
      if (sent.has(taskKey)) continue;
      const elapsed = now - item.startedAt;
      if (elapsed >= this.bgStallMs) {
        sent.add(taskKey);
        const mins = Math.max(1, Math.floor(elapsed / 60000));
        const line = t(langFor(this.b, unit.from), 'stops.bgStall', { child: this.units.nameOf(sid), mins, label: item.label ? clip(item.label, 80) : null });
        st.addEvent(sid, 'unit_stop_seen', { unitId: unit.id, tryId: tr.id, why: 'bg_stall', taskId: item.id || null, mins });
        this.batch.add(unit.from, { key: `${tr.id}:bg_stall:${sid}:${itemKey}`, tryId: tr.id, unitId: unit.id, sessionId: sid, why: 'bg_stall', line, taskKey, itemId: item.id || null, startedAt: item.startedAt });
        count++;
      } else {
        nextDue = Math.min(nextDue, item.startedAt + this.bgStallMs);
      }
    }
    if (!sent.size) this.bgStallSent.delete(sid);
    this.clearBgStallTimer(sid);
    if (nextDue < Infinity) {
      const delay = Math.max(1, Math.min(nextDue - now, 2147483647));
      const h = setTimeout(() => { this.bgStallTimers.delete(sid); try { const cur = this.b.sessions.get(sid); if (cur) this.checkBgStall(cur); } catch (e) { this.b.log('unit bg stall error', e.stack); } }, delay);
      if (h.unref) h.unref();
      this.bgStallTimers.set(sid, h);
    }
    return count;
  }

  // ---------- 미룬 대신 닫기: 맡긴 세션의 글이 대기열에 있거나 들어가는 중이면 닫지 않고, 그 글의 턴 뒤에 다시 본다 ----------
  // x: 기다리는 글(없으면 일하는 중이라 미룬 것)
  defer(s, tr, x = null) {
    const sid = s.sessionId;
    const h = this.deferred.get(sid);
    if (!h || h.tryId !== tr.id) {
      this.undefer(sid); this.deferred.set(sid, { tryId: tr.id, timer: null });
      if (x) { this.store().addEvent(sid, 'unit_done_fallback_wait', { unitId: tr.unitId, tryId: tr.id, deliveryId: x.deliveryId }); this.b.log(`unit ${tr.unitId}: last-answer close waits for ${x.deliveryId} to ${this.units.nameOf(sid)}`); }
    }
    if (x && x.status === 'confirmed') this.recheckIn(sid, this.settleMs()); // OmO가 쥔 스티어링은 풀려도 전달 이벤트가 없을 수 있어 시계로도 본다
  }
  undefer(sid) { const h = this.deferred.get(sid); if (h) { clearTimeout(h.timer); this.deferred.delete(sid); } }
  // 글이 들어갔는데 그 턴이 아직 보이지 않는다(그새 닫으면 앞 턴의 답으로 닫힌다)
  settling(sid, tr) { const h = this.deferred.get(sid); return !!(h && h.tryId === tr.id && h.timer); }
  settleMs() { return this.units.fallbackMs ?? FALLBACK_ANSWER_MS; }
  recheckIn(sid, ms) {
    const h = this.deferred.get(sid);
    if (!h || h.timer) return;
    h.timer = setTimeout(() => { h.timer = null; try { this.recheck(sid, h); } catch (e) { this.b.log('unit deferred close error', e.stack); } }, ms);
    if (h.timer.unref) h.timer.unref();
  }
  recheck(sid, h) {
    const b = this.b; const s = b.sessions.get(sid); const tr = this.store().openTryOf(sid);
    if (this.deferred.get(sid) !== h) return;
    if (!s || s.kind === 'shell' || (b.killing && b.killing.has(sid)) || !tr || tr.id !== h.tryId) { this.undefer(sid); return; }
    if (!this.innerNow(s)) this.onInnerQuiet(s);
    else this.recheckIn(sid, this.settleMs()); // 조용해질 때 sleep.mjs가 부르지만, 그 훑기가 바쁨을 못 봤으면 부르지 않는다
  }
  // 전달이 끝났다(Branch.onDeliveryEnd). 턴을 열지 않고 끝난 글(취소·만료·실패·슬래시 명령)은 상태가 바뀌지 않아 여기서만 다시 볼 수 있다
  onDeliveryEnd(d) {
    const sid = d.sessionId; const s = this.b.sessions.get(sid);
    if (!s || !s.orch || s.orch.reportFallback !== 'last_answer' || !STOPPED.has(this.units.prev.get(sid))) return;
    const st = this.store(); const tr = st.openTryOf(sid);
    if (!tr) return;
    const h = this.deferred.get(sid);
    // turnAt이 없으면 판이 다시 떠 미룬 표시를 잊은 것이다. closing: 닫는 도중에 들어간 글
    if (!(h && h.tryId === tr.id) && this.turnAt.has(sid) && !this.units.closing.has(sid)) return;
    if (!this.units.isFollowup(tr, st.getDelivery(d.deliveryId))) return;
    this.defer(s, tr);
    // 닫히는 세션도 전달을 먼저 취소하므로 그 자리에서 보지 않는다. 들어간 글은 턴이 보일 시간을 준다
    this.recheckIn(sid, d.status === 'cancelled' || d.status === 'failed' ? 0 : this.settleMs());
  }
  // P296: 안에서 일하는 중인가(자체 오케스트레이션 세션, 또는 비동기 invoke_subagent·뒤 작업이 도는 AGY).
  // 함정: AGY 워커는 비동기 서브에이전트나 뒤 명령·타이머를 띄운 채 턴을 끝내 ready가 된다(끝나면 AGY가 스스로 새 턴을 연다).
  // progress 폴링(3초) 사이에 서브에이전트를 띄우고 바로 턴이 끝날 수 있으므로, 캐시가 비어 있으면 읽개(agy-subagents)를 그 자리에서 한 번 더 읽는다
  innerNow(s) {
    if (!s) return false;
    const sl = this.b.sleeper;
    if (s.orch && sl && (sl.innerBusyNow ? sl.innerBusyNow(s) : sl.innerBusy ? sl.innerBusy(s) : false)) return true;
    if ((s.kind || 'claude') === 'agy') {
      const pv = this.b.progress && this.b.progress.view ? this.b.progress.view(s) : null;
      if (pv && !pv.finished && pv.running > 0) return true;
      const items = agyItems(s, pv);
      if (items && items.length > 0) return true;
      if (sl && ((sl.bgAny && sl.bgAny(s)) || (sl.schedOn && sl.schedOn(s)))) return true;
      const readers = progressReadersOf(s);
      if (readers.length) {
        const live = readProgress(readers, { session: s, now: Date.now() });
        if (live && !live.finished && live.running > 0) {
          if (this.b.progress && this.b.progress.observe) this.b.progress.observe(s, live); // 다음 폴링이 끝남을 따라가며 onInnerQuiet를 부르도록 심는다
          return true;
        }
      }
    }
    return false;
  }

  // 그 세션의 상태가 바뀌었다(WorkUnits.onSession이 부른다). tr: 그 세션의 열린 시도(머리), prev → state
  onState(s, sum, prev, tr) {
    const state = sum.state;
    if (prev !== state) this.scheduleTree();
    if (!HUMAN.has(state) && this.screenHolds.has(s.sessionId)) this.clearHold(s.sessionId, 'screen_brief'); // P441: 막힘이 holdMs 전에 풀렸다
    if (state === 'working' && prev !== 'working' && !HUMAN.has(prev)) this.turnAt.set(s.sessionId, Date.now()); // P281: 턴 시작
    if (state === 'working' && !this.bgResting(s)) this.clearBgStallTimer(s.sessionId); // 새 턴이 열리면 hang 시계 취소
    if (state === 'sleeping' || state === 'exited') { this.clearBgStallTimer(s.sessionId); this.bgStallSent.delete(s.sessionId); } // 잠듦·종료 시 헛 bg_stall 방지
    if (this.deferred.has(s.sessionId) && prev !== state) { // 쉼으로 돌아오면 다시 본다(압축처럼 턴이 아닌 일도). 턴 끝이면 아래가 바로 본다
      if (STOPPED.has(state)) this.recheckIn(s.sessionId, this.settleMs());
      else { const h = this.deferred.get(s.sessionId); clearTimeout(h.timer); h.timer = null; }
    }
    if (!tr || !tr.header || prev == null || prev === state) return null;
    const st = this.store();
    const d = tr.deliveryId ? st.getDelivery(tr.deliveryId) : null;
    if (!d || d.status !== 'confirmed') return null; // 머리를 받기 전(신뢰 질문 등은 atrium child 응답이 말한다)
    let why = null;
    if (prev === 'working' && (state === 'ready' || state === 'error')) {
      const turnless = sum.work && sum.work.turnless && s.rt && s.rt.term && sum.work.endedAt === s.rt.term.at; // P173: 압축만 하고 끝남(턴이 아니다)
      if (turnless) return null;
      this.undefer(s.sessionId); if (this.units.closing) this.units.closing.delete(s.sessionId); // 새 턴이 끝났다: 미룬 것과 앞 턴의 닫기는 이 턴이 대신한다
      if (state === 'error') why = 'turn_error';
      else if (st.openUnitsFromCount(s.sessionId) === 0) why = 'idle_no_done'; // 하위를 기다리며 쉬는 중간 워커는 나무 전체로 본다
    } else if (HUMAN.has(state) && !HUMAN.has(prev)) {
      why = 'needs_human';
    }
    if (!why) return null;
    const unit = st.getUnit(tr.unitId);
    // P296: 자체 오케스트레이션 세션이 atrium을 못 돌리는 하네스(reportFallback last_answer)면 판이 턴 끝 마지막 답으로 그 일을 닫는다(멈춤 알림 대신)
    //   P298: 안에서 하위 에이전트가 도는 동안(Hermes delegate_task: 턴이 끝난 뒤에도 돌고 끝나면 하네스가 새 턴을 스스로 넣는다)은 닫지 않고 기다린다(onInnerQuiet가 닫는다)
    const inner = why === 'idle_no_done' && this.innerNow(s); // P296: 안에서 일하는 중이면 멈춤이 아니다(끝나면 onInnerQuiet가 다시 본다)
    if (why === 'idle_no_done' && !inner && s.orch && s.orch.reportFallback === 'last_answer' && this.units.fallbackDone) { this.units.fallbackDone(s, tr, this.turnAt.get(s.sessionId) || 0); return null; }
    const quiet = why === 'idle_no_done' ? (inner ? 'inner_work' : this.quietWhy(s.sessionId, tr, unit)) : null; // P281
    if (why === 'needs_human' && screenOnlyAsk(sum.state, sum.ask)) { // P441: 화면에서만 읽은 막힘은 이어질 때만
      const ms = this.screenHoldMs();
      if (ms > 0) {
        this.clearHold(s.sessionId);
        const timer = setTimeout(() => { try { this.holdDone(s.sessionId); } catch (e) { this.b.log('unit stop hold error', e.stack); } }, ms);
        if (timer.unref) timer.unref();
        this.screenHolds.set(s.sessionId, { tryId: tr.id, unitId: tr.unitId, at: Date.now(), ask: sum.ask, timer });
        return null; // 적기(stop_reason)도 그때 한다
      }
    }
    if (quiet) {
      st.addEvent(s.sessionId, 'unit_stop_quiet', { unitId: tr.unitId, tryId: tr.id, why, because: quiet });
      this.b.log(`unit stop not noticed: ${this.units.nameOf(s.sessionId)} ${tr.unitId} ${why} (${quiet})`);
      if (quiet === 'inner_work' && (s.kind || 'claude') === 'agy') this.checkBgStall(s);
    } else if (why === 'needs_human') this.humanNotice(s, tr, unit, sum);
    else this.add(tr, unit, why, why === 'turn_error' && s.rt && s.rt.turnError ? turnErrorDetail(s.rt.turnError) : null); // P383: omo 실패한 턴은 오류 글 한 줄
    return why;
  }
  // needs_human 알림(P381·P384). P441: 화면 막힘을 지켜본 뒤에도 같은 길
  humanNotice(s, tr, unit, sum) {
    const st = this.store();
    const why = 'needs_human';
    if (this.b.childAsks && this.b.childAsks.routedKey(s.sessionId) && this.b.childAsks.routedKey(s.sessionId) === needKey({ state: sum.state, ask: sum.ask })) {
      // P384: 질문 창은 부모가 받는다(child-asks.mjs가 질문 본문·보기·답하는 법을 담은 알림을 따로 보낸다). 멈춤 알림은 겹쳐 보내지 않는다
      st.addEvent(s.sessionId, 'unit_stop_quiet', { unitId: tr.unitId, tryId: tr.id, why, because: 'child_ask' });
    } else if (why === 'needs_human') {
      // P381: 질문이면 본문·보기·추천·마감을 붙인다. 하네스 기록에서 읽은 질문(omo)은 보낼 때 같은 질문을 아직 기다리는지 다시 본다
      const ask = sum.ask || null;
      this.add(tr, unit, why, askDetailText(ask, { lang: langFor(this.b, unit.from) }), { /* P423: 받는 부모의 언어 */ askKey: ask && ask.source === 'record' ? needKey({ state: 'waiting', ask }) : null });
    }
  }
  // P296: 오케스트레이션 세션의 안 일이 끝났다(sleep.mjs 바쁨 신호가 바쁨 → 조용). 쉬는데 done 없이 열린 머리 시도가 남았으면 그때 한 번 알린다
  onInnerQuiet(s) {
    this.clearBgStallTimer(s.sessionId); this.bgStallSent.delete(s.sessionId);
    const st = this.store();
    const tr = st.openTryOf(s.sessionId);
    if (!tr || !tr.header || !STOPPED.has(this.units.prev.get(s.sessionId))) return null;
    const d = tr.deliveryId ? st.getDelivery(tr.deliveryId) : null;
    if (!d || d.status !== 'confirmed' || st.openUnitsFromCount(s.sessionId)) return null;
    if (this.innerNow(s)) return null; // 다른 안 일(뒤 작업·서브에이전트)이 아직 남아 있으면 알리지 않는다
    const unit = st.getUnit(tr.unitId);
    if (s.orch && s.orch.reportFallback === 'last_answer' && this.units.fallbackDone) { this.units.fallbackDone(s, tr, this.turnAt.get(s.sessionId) || 0); return 'fallback'; } // P298: 하위가 끝나 조용해졌다 → 마지막 답으로 닫는다(앞서 대신 닫기가 거절돼 알렸어도 다시 해 본다: 그새 착지했을 수 있다)
    if (this.idleSent.has(tr.id)) return null;
    this.units.recordStop(s, tr, 'idle_no_done');
    return this.add(tr, unit, 'idle_no_done') ? 'idle_no_done' : null;
  }
  // 세션이 닫혔다(열린 시도가 있었으면). → 알림을 건 상위 ID | null
  onClosed(s, tr, unit, reason, { byParent = false } = {}) {
    this.scheduleTree();
    this.turnAt.delete(s.sessionId); this.lastCmd.delete(s.sessionId); if (tr) this.idleSent.delete(tr.id);
    this.clearHold(s.sessionId); // P441
    this.undefer(s.sessionId);
    this.clearBgStallTimer(s.sessionId); this.bgStallSent.delete(s.sessionId);
    if (!tr || !tr.header || byParent || !unit) return null;
    return this.add(tr, unit, 'closed', reason ? closeWhy(reason, langFor(this.b, unit.from)) : null) ? unit.from : null;
  }

  // P216: 에이전트가 끝나 셸만 남았다(work-units onExited가 시도를 닫은 뒤). detail: 다시 맡기는 길 → 알림을 건 상위 ID | null
  onExited(tr, unit, detail = null) {
    this.scheduleTree();
    if (tr && tr.sessionId) { this.clearBgStallTimer(tr.sessionId); this.bgStallSent.delete(tr.sessionId); }
    if (!tr || !unit) return null;
    return this.add(tr, unit, 'exited', detail) ? unit.from : null;
  }

  // ---------- 나무 전체가 쉬는가(중간 워커) ----------
  scheduleTree() {
    if (this.timer || typeof this.b.pushTree !== 'function') return;
    this.timer = setImmediate(() => { this.timer = null; try { this.checkTrees(); } catch (e) { this.b.log('unit tree check error', e.stack); } });
  }
  // 맨 위 시도(자기가 맡긴 열린 일이 있고, 그 일을 맡긴 세션은 열린 시도가 없다)의 나무가 쉬는가 → true | false | null(맨 위 시도가 아님)
  treeQuiet(tr, tree = null) {
    const st = this.store(); const b = this.b;
    if (!tr || tr.endedAt || !tr.header || !b.sessions.has(tr.sessionId)) return null;
    if (!st.openUnitsFromCount(tr.sessionId)) return null;
    const d = tr.deliveryId ? st.getDelivery(tr.deliveryId) : null;
    if (!d || d.status !== 'confirmed') return null;
    return cycleCheck(tr.sessionId, tree || treeIndex(b.pushTree())).ok;
  }
  checkTrees() {
    const st = this.store(); const b = this.b;
    const tries = st.openTries().filter((t) => t.header && b.sessions.has(t.sessionId));
    const open = new Set(tries.map((t) => t.sessionId));
    let tree = null;
    for (const tr of tries) {
      const unit = st.getUnit(tr.unitId);
      if (!unit || !b.sessions.has(unit.from) || open.has(unit.from)) continue; // 위 세션도 열린 시도를 가졌으면 그 나무의 맨 위가 아니다
      tree = tree || treeIndex(b.pushTree());
      const q = this.treeQuiet(tr, tree);
      if (q !== true) { if (tr.quietAt) st.updateTry(tr.id, { quietAt: null }); continue; }
      if (tr.quietAt) continue;
      st.updateTry(tr.id, { stopReason: 'tree_quiet', quietAt: Date.now() });
      this.add(tr, unit, 'tree_quiet');
    }
  }
  stop() { this.batch.stop(); if (this.timer) clearImmediate(this.timer); this.timer = null; for (const sid of [...this.screenHolds.keys()]) this.clearHold(sid); for (const sid of [...this.deferred.keys()]) this.undefer(sid); for (const sid of [...this.bgStallTimers.keys()]) this.clearBgStallTimer(sid); this.bgStallSent.clear(); }
}
