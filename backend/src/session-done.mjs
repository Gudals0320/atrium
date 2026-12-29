// 작업 완료: ★ 세션(session-channel.mjs)의 끝난 턴 가운데 사람이 아직 처리하지 않은 것. 요약과 휴대폰 줄의 doneAt(턴이 끝난 때)으로 퍼진다.
// 처리(dealtAt, 판 기록 sessions.dealt_at) = 사람이 그 세션에 글을 보냄(명령 바·대화 칸·터미널·휴대폰·카드 답·질문 답) 또는 "확인"(API session.dealt).
//   보기(markSeen)·잠재우기·깨우기·이름 바꾸기, 에이전트 글·판 알림·바깥 입구 글은 처리가 아니다. ★가 아닌 세션은 안 본 턴(unseen, state.mjs flags)을 그대로 쓴다
// 스스로 이어 갈 세션(대기열·뒤 일·하위·한도·예약, session-hold.mjs)이면 요약에 싣지 않는다. 그 까닭이 끝나면 새 턴이 없어도 턴이 끝난 때로 실린다. 이 표시는 잠재우기·저절로 닫기·알림이 보지 않는다
// 사람이 멈춘 턴과 오류로 끝난 턴은 작업 완료가 아니다. 끝난 턴마다 한 번 가려 rt.turnEnd { at: 턴 끝, why: null | stopped | error | cut }에 남긴다:
//   깨우기는 오류를 지우고, 다시 켠 뒤 맞추기(resync)는 끊긴 턴의 쓰다 만 답을 마지막 답으로 읽어, 나중에 다시 가리면 틀린다. 늦게 온 오류·멈춤(omo 기록)만 뒤에 더한다
//   사람이 멈춤: hook이 있는 Claude Code(SDK도)는 Esc에 Stop hook이 오지 않아 그 턴의 마지막 답 때(lastAnswerAt)가 없다. omo는 기록의 멈춤(rt.omoPaused).
//   hook 없는 다른 종류는 판이 받은 Esc·Ctrl+C(rt.stopKey) 뒤 STOP_KEY_MS 안에 끝난 턴
import { holdOf, bgHold, atRest } from './session-hold.mjs';
import { turnEndOf } from './agy-tasks.mjs';

export const STOP_KEY_MS = 5000;

// 끝난 턴이 작업 완료가 아닌 까닭 | null. first: 이 턴을 처음 가린다
function endWhy(rt, first) {
  const from = rt.turn.startedAt || 0, end = turnEndOf(rt);
  if (rt.lastError || rt.turnError) return 'error';
  if (rt.omoPaused && rt.omoPaused.at != null && rt.omoPaused.at >= from) return 'stopped';
  if (!first) return null;
  if (rt.interruptedTurn && rt.interruptedTurn.at >= from) return 'cut'; // 터미널 서버가 꺼져 끊긴 턴
  if (rt.hooked !== false) return (rt.lastAnswerAt || 0) < from ? 'stopped' : null;
  const k = rt.stopKey;
  return k && k.at >= from && k.at <= end && end - k.at <= STOP_KEY_MS ? 'stopped' : null;
}
// 마지막 턴의 끝을 가려 rt에 남긴다 → rt.turnEnd | null(턴이 없거나 도는 중)
export function judgeEnd(rt) {
  const t = rt && rt.turn, end = t ? turnEndOf(rt) : 0;
  if (!end || end < (t.startedAt || 0) || rt.kind === 'shell') return null;
  const was = rt.turnEnd && rt.turnEnd.at === end ? rt.turnEnd : null;
  if (was && was.why) return was;
  const why = endWhy(rt, !was);
  if (!was || why) rt.turnEnd = { at: end, why };
  return rt.turnEnd;
}
const openEnd = (s, why) => { const e = s && s.channel ? judgeEnd(s.rt) : null; return e && e.why === why && e.at > (s.dealtAt || 0) ? e.at : null; };
export const doneAtOf = (s) => openEnd(s, null);
// 오류로 끝난 턴을 사람이 처리하지 않았다. 잠재우기는 오류를 가리고 깨우기는 지우므로, 쉬거나 잠든 동안에도 내 차례로 남긴다
export const failedAtOf = (s) => openEnd(s, 'error');

// 요약의 세 칸 가운데 하나만: hold(스스로 이어 갈 까닭), doneAt(작업 완료), failedAt(오류로 끝난 뒤 쉬거나 잠듦 = 내 차례). 셈이 실패해도 요약은 나간다
export function endFace(b, s, now = Date.now()) {
  try {
    const hold = holdOf(b, s, now), rest = !hold && atRest(b, s), doneAt = rest ? doneAtOf(s) : null, failedAt = rest ? failedAtOf(s) : null;
    // 뒤 셸·감시만 도는 세션: 턴이 끝난 지 30분이 지난 작업 완료와 오류가 먼저다(session-hold.mjs bgHold)
    const bg = rest && !failedAt ? bgHold(b, s, now) : null;
    return bg && (bg.fresh || !doneAt) ? { hold: bg.hold, doneAt: null, failedAt: null } : { hold, doneAt, failedAt };
  } catch (e) { if (b.log) b.log('done face error', e && e.stack); return { hold: null, doneAt: null, failedAt: null }; }
}

// 사람이 그 세션을 처리했다. ★가 아니면 아무것도 하지 않는다(force: "확인"은 ★가 아니어도 봤음까지) → 표시가 꺼졌는가
export function dealt(b, s, why, { force = false, now = Date.now() } = {}) {
  if (!s || !(s.channel || force)) return false;
  const end = Math.max(turnEndOf(s.rt), (s.rt.turn && s.rt.turn.endedAt) || 0); // 안 본 답(state.mjs flags)은 터미널의 턴 끝으로 센다
  const had = doneAtOf(s) != null || failedAtOf(s) != null, unseen = !!end && (s.seenAt || 0) < end;
  s.dealtAt = s.seenAt = now;
  b.store.updateSession(s.sessionId, { dealtAt: now, seenAt: now });
  if (had) b.store.addEvent(s.sessionId, 'dealt', { why });
  if (had || unseen) b.broadcastSession(s, { cause: `dealt:${why}` });
  return had;
}
// API session.dealt { session } = "확인"
export function dealtHandler(b, p = {}) {
  const s = b.resolve(p.session ?? p.sessionId);
  dealt(b, s, 'confirm', { force: true });
  return { sessionId: s.sessionId, dealtAt: s.dealtAt };
}
// 할 일 카드의 답이 그 세션에 가면 처리다. 판이 받는 카드(claimed)와 기록만 하는 했음(sent false)은 아니다
export function withCardDealt(b, handlers) {
  const out = { ...handlers };
  for (const name of ['decision.answer', 'decision.check', 'decision.done', 'decision.flush']) {
    const run = handlers[name];
    if (run) out[name] = (p, c) => {
      const r = run(p, c), sid = r && !r.claimed && r.sent !== false ? (r.card ? r.card.sessionId : r.sessionId) : null;
      if (sid) try { dealt(b, b.sessions.get(sid), 'card'); } catch (e) { b.log('dealt error', e && e.stack); }
      return r;
    };
  }
  return out;
}

// hook 없는 세션의 도는 턴에 사람이 보낸 멈추는 키를 적는다. 화살표 같은 이스케이프 열은 아니다
const STOP_DATA = /^(?:\x1b|\x03|\x1b\[27(?:;1)?u)$/, STOP_NAME = /^(?:esc(?:ape)?|ctrl\+c)$/i;
export function noteStopKey(s, keys, now = Date.now()) {
  const rt = s && s.rt;
  if (!rt || rt.hooked !== false || !rt.turn || !rt.turn.startedAt || rt.turn.endedAt) return false;
  if (!(Array.isArray(keys) ? keys.some((k) => STOP_NAME.test(k)) : STOP_DATA.test(String(keys ?? '')))) return false;
  rt.stopKey = { at: now };
  return true;
}
