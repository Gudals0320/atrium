// 입력칸 보내기의 공통 규칙(PC 명령 바 CommandBar.jsx, 휴대폰 입력칸 MobileSession.jsx·Phone.jsx, SDK 입력칸 SdkView.jsx). 순수 함수만 둔다
// (단위 시험 app/test/draft-send-lib.test.mjs).
// - 감사(창 02): Enter를 누르고 있으면 키 반복 keydown마다 같은 글을 또 보냈다 → 반복 keydown은 보내지 않고(기본 동작도 막는다),
//   보내는 중(음성 확정을 기다리는 동안 포함)에는 키보드·단추 어느 쪽으로도 다시 들어가지 않는다(enterSend)
// - 감사(창 03): 보내기 응답이 늦은 사이 입력칸에 새로 쓴 글을 성공 처리가 지웠다 → 보낼 때의 편집 번호를 기억하고
//   그 뒤로 사람이 고치지 않았을 때만 입력칸을 비운다(leaveSend). 스티어링 끄기 같은 "보낸 뒤 정리"도 같은 기준이다
// - 감사(창 16): 휴대폰 입력칸이 한글 조합 중 Ctrl+Enter도 보냈다 → 조합 중(isComposing, keyCode 229)에는 보내기 단축키를 건너뛴다

// keydown 하나 → 'send'(보낸다) | 'hold'(기본 동작만 막고 아무것도 하지 않는다: 키 반복) | null(입력칸 기본 동작 그대로)
// mode 'enter': Enter가 보내기(Shift+Enter는 줄바꿈). 'ctrl': Ctrl·Meta+Enter만 보내기(그냥 Enter는 줄바꿈)
// e는 키 사건의 필드만 본다: { key, repeat, isComposing, keyCode, shiftKey, ctrlKey, metaKey, altKey }
export function sendKey(e, { mode = 'enter' } = {}) {
  if (!e || e.key !== 'Enter') return null;
  if (e.isComposing || e.keyCode === 229) return null; // 한글 조합 중 Enter는 조합 확정이다
  const want = mode === 'ctrl' ? !!(e.ctrlKey || e.metaKey) : !e.shiftKey && !e.altKey;
  if (!want) return null;
  return e.repeat ? 'hold' : 'send';
}

// 입력칸 하나의 보내기 상태: rev(사람이 고친 횟수), busy(보내는 중)
export const newDraftGate = () => ({ rev: 0, busy: false });
// 사람이 입력칸을 고쳤다(onChange, 고쳐 보내기로 글을 넣음)
export function noteEdit(g) { g.rev += 1; return g.rev; }
// 보내기에 들어간다. 이미 보내는 중이면 false(두 번째 Enter·단추는 아무것도 하지 않는다)
export function enterSend(g) { if (g.busy) return false; g.busy = true; return true; }
// 보낼 글을 정한 때의 편집 번호(음성 확정을 받은 뒤에 잰다)
export const sendMark = (g) => g.rev;
// 보내기가 끝났다. ok: 성공했나, mark: sendMark 값 → 입력칸을 비울지(성공했고 그 뒤로 고치지 않았을 때만 true)
export function leaveSend(g, mark, ok) { g.busy = false; return !!ok && mark === g.rev; }
