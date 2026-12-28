// 읽기 화면의 멈추기 단추(session.stopTurn): 도는 턴을 그 하네스의 Esc 한 번으로 멈춘다.
// - Esc는 질문이 떠 있으면 "아니오"다. 그래서 판이 아는 상태(일하는 중, 기다리는 질문 없음)를 보고, 보내기 직전에 화면을 다시 읽어 입력 칸이 보일 때만 보낸다
//   (권한 질문·선택 창·설정 창은 입력 칸 자리를 차지한다. 판이 질문을 알아채기 전 순간도 이것이 막는다). 하나라도 어긋나면 아무 키도 보내지 않고 까닭을 돌려준다
// - 턴은 끝났고 뒤 일만 도는 세션(판 상태는 working)에도 보내지 않는다(전달과 같은 판단, backend.mjs deliveryView의 bgOnly)
// - 화면 읽기와 키는 그 세션의 키 차례(keyChain) 안에서 잇달아 한다: 휴대폰 키 줄의 키가 사이에 끼지 않는다
// - 같은 턴에 잇달아 온 것은 한 번만 보낸다(PC와 휴대폰에서 함께 누름). Claude Code는 쉬는 입력 칸에서 Esc 두 번이면 되돌아가기 목록을 연다
// - 키는 휴대폰 키 줄과 같은 길(backend.mjs sendKeysTo)로 간다: 세션마다 차례, omo의 Esc 뒤 처리, 이벤트 keys
// - SDK 세션은 제 멈추기(session.sdkStop)를 쓴다
import { deriveState } from './state.mjs';
import { claudeInputBox, codexInputBox, agyInputBox, agyDialogOf, piInputBox, omoInputBox } from './screen.mjs';

// 일하는 동안 Esc 한 번이 턴을 멈추고, 입력 칸을 읽을 줄 아는 종류. 창의 STOP_KINDS(app lib/read-view.js)와 같다
export const STOP_KINDS = ['claude', 'codex', 'agy', 'omo', 'pi'];
export const STOP_AGAIN_MS = 4000; // 이 안에 같은 턴에 온 멈추기는 다시 보내지 않는다
const BOX = { claude: claudeInputBox, codex: codexInputBox, agy: agyInputBox, omo: omoInputBox, pi: piInputBox };

// 화면에 입력 칸이 보이고 답할 창이 없는가. Codex는 고르는 줄도 입력 칸처럼 "› "로 시작해("› 1. Yes, proceed") 번호와 맨 아래 안내 줄을 함께 본다.
//   AGY는 일하는 동안 아래 줄이 "esc to cancel"이라 안내 줄 대신 agyDialogOf로 가른다
const CHOICE = /^\s*›\s+\d+[.)]\s/, FOOT = /\besc\b(?:\s+\S+)?\s+to\s+(?:cancel|go back|close|exit|dismiss|deny|decline)\b/i;
export function boxShown(kind, text) {
  const read = BOX[kind];
  if (!read || !read(text).found) return false;
  if (kind === 'agy') return !agyDialogOf(text);
  const tail = String(text || '').split('\n').filter((l) => l.trim()).slice(-14);
  return !(kind === 'codex' && tail.some((l) => CHOICE.test(l))) && !tail.slice(-4).some((l) => FOOT.test(l));
}
// 판이 아는 상태로 본 까닭: null이면 보내도 된다
export function whyNot(s, view = null) {
  if (!STOP_KINDS.includes(s.kind || 'claude') || s.billing === 'sdk' || !s.paneId) return 'unsupported';
  const st = deriveState(s.rt).state;
  if (st === 'waiting' || st === 'trust_wait' || s.rt.pendingAsk || s.rt.recordAsk || s.answering) return 'asking';
  if (st !== 'working') return 'not_working';
  return view && view.bgOnly ? 'background' : null;
}

export class StopTurn {
  constructor(b, { now = () => Date.now() } = {}) { this.b = b; this.now = now; this.last = new Map(); } // 세션 → { turn, at }
  handlers() { return { 'session.stopTurn': (p, c) => this.stop(p || {}, c) }; }

  // → { sent: true } | { sent: false, reason: unsupported | not_working | background | asking | screen | again }
  async stop(p, c) {
    const b = this.b, s = b.resolve(p.session), kind = s.kind || 'claude';
    const no = (reason) => ({ sent: false, reason });
    const look = () => whyNot(s, b.deliveryView ? b.deliveryView(s.sessionId) : null);
    let why = look();
    if (why) return no(why);
    b.requireTerminal();
    const turn = (s.rt.turn && s.rt.turn.startedAt) || 0, was = this.last.get(s.sessionId);
    if (was && was.turn === turn && this.now() - was.at < STOP_AGAIN_MS) return no('again');
    this.last.set(s.sessionId, { turn, at: this.now() }); // 화면을 읽는 사이에 온 둘째 요청도 막는다
    const drop = (reason) => { this.last.delete(s.sessionId); return no(reason); };
    const guard = async () => { // 키 차례가 왔을 때, 보내기 직전에
      const text = await b.adapter.readScreen(s.paneId, { source: 'visible' }).catch(() => '');
      why = look(); // 읽는 사이에 바뀌었을 수 있다
      if (!why && !boxShown(kind, text)) why = 'screen';
      return !why;
    };
    let r;
    try { r = await b.sendKeysTo({ session: s.sessionId, keys: ['esc'] }, c, { guard }); } catch (e) { this.last.delete(s.sessionId); throw e; }
    return r.sent ? { sent: true } : drop(why);
  }
}
