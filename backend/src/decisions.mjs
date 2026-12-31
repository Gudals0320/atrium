// P284: 결정 카드. 여러 세션이 글을 주고받는 사이 사람이 내려야 할 결정이 대화 위로 밀려 사라지지 않게, 에이전트가 사람에게 글로 묻는 질문을 판에 따로 남긴다.
// 대상은 에이전트가 글로 묻고 사람이 확인하고 답하는 질문이다("이대로 마무리할까요?"). 권한·신뢰·모델·하네스 질문(응답 필요, 내 차례)은 아니다.
// - 에이전트: atrium ask "<질문 한 줄>" [--option "<보기>"]… [--why "<맥락 한 줄>"] → 카드 번호. 대화에도 글로 묻는다(카드는 대화를 갈음하지 않는다).
//   atrium ask --done <번호>(사람이 다른 길로 답해 끝남), atrium ask --list(자기의 열린 카드).
//   일 상위가 없는 세션(지휘 세션, 동료 등 사람과 직접 일하는 세션)만 쓴다. 하위 워커는 부모에게 atrium prompt로 묻는다(거절).
// - 사람: 판 API decision.list | decision.answer | decision.ignore. 답하면 그 세션에 보통 메시지(대기열)로 "[결정] <질문 줄임> → <답>"이 들어가고 answered.
//   무시는 세션에 아무것도 보내지 않고(세션의 턴을 쓰지 않는다) ignored.
// - 사람이 카드를 거치지 않고 그 세션에 직접 글을 보내면(명령 바·휴대폰 입력·"내 대화" 입력 칸 = session.send, 터미널에 직접 친 글 = 전달과 맞지 않는 UserPromptSubmit,
//   hook 없는 종류는 쉬는 중 터미널 Enter) 그 글이 카드의 답일 때만 닫는다(card-answer.mjs, 어느 자리의 글이든 같은 규칙. 사람 2026-12-29: 되물은 글에 질문 카드가 사라졌다).
//   보는 카드: 자동 카드와 손 결정·확인 카드. 손 실행·나중에 카드(사람이 할 일)와 판이 답을 받는 카드(claims: 예약 놓침, 명령 승인)는 글로 닫지 않는다.
//   차례: 규칙 → 할 일 정리 봇 → 그 글이 연 턴이 끝나면 세션의 답과 함께 한 번 더(lookAgain). 답이 아니거나 모르거나 봇이 꺼졌거나 실패하면 카드는 남는다. 글은 기다리지 않고 바로 간다.
//   손 카드는 via terminal·pane·bar(할 일 목록의 "직접 답함"에서 다시 열기 = decision.reopen), 자동 카드는 via session이다. 만들어진 지 10초 안의 카드는 규칙·봇으로는 닫지 않는다(보기 전에 쓴 글일 수 있다).
//   세션에 따로 알리지 않는다(P373 사용자 2026-11-26: 사람 글이 곧 답이라 같은 말을 한 번 더 넣는 것이다). 판 알림·다른 세션의 글은 보지 않는다.
//   에이전트는 atrium ask|todo --reopen <번호>로 다시 열 수 있다.
// - 세션이 닫히거나 보관되면 열린 카드는 closed. 바뀔 때마다 창에 decision.changed { cards }(열린 카드 모두)를 보낸다.
// - 웹 푸시: 응답 필요 알림 설정(need)을 따라 카드마다 한 번(web-push.mjs decision).
//   P357: 지금 사람이 볼 카드만 알린다. 나중·조건 카드와 나중에 종류는 만들 때 알리지 않고 깨어날 때(wakeDue) 한 번, 자동 카드가 같은 뜻으로 바뀌어
//   다시 만들어지면(바뀐 옛 카드나 그 세션에 최근 알린 카드와 같은 질문, sameQuestion) 알리지 않는다(decision_quiet). 같은 세션은 cooldown 안에 한 번(web-push.mjs).
// P286: 판 자동 카드. 일 상위가 없는 세션이 턴을 끝내고 쉴 때(working → ready. 오류·응답 필요로 끝난 턴은 아니다), 그 턴에 손 카드(atrium ask)를
//   만들지 않았고 열린 손 카드도 없으며 마지막 답(rt.lastAnswer, 종류 무관)이 사람에게 묻는 글로 끝나면(auto-ask.mjs findQuestion) 그 질문으로 auto 카드를 만든다.
//   다음 턴이 또 질문으로 끝나면 옛 자동 카드는 closed(via replaced)로 닫고 새로 만든다(같은 질문·보기면 그대로 둔다). 다만 사람 글이 왔는데도 답을 받지 못해 남은
//   카드(unanswered)는 자동 카드면 갈음하지 않고 손 카드면 새 자동 카드를 막지 않으며(함께 둔다), 그와 같은 질문(sameAsk)은 새로 만들지 않는다. 열린 자리(ASK_OPEN_MAX)가 모자랄 때만 그 가운데 오래된 것부터 자리를 내준다.
//   판 알림이 연 턴도 같다(마지막 답 기준). 설정 autoDecisions(기본 켬). 웹 푸시는 손 카드와 같다. 이벤트 decision_auto { id, replaced, … }와
//   decision_end의 auto(끝난 자동 카드)로 답함·무시 비율을 센다. hook이 없는 종류는 판이 화면에서 답을 고를 때까지(answerGraceMs) 기다린다.
// P286(사용자 2026-11-21): 답 모아 보내기. 한 세션에 열린 카드가 여럿이면 답할 때마다 보내지 않고(글 하나가 에이전트의 턴 하나) 모아 두었다가(held),
//   그 세션의 열린 카드가 모두 끝나면(답·무시·--done·바뀜) 모은 답을 한 글("[결정] q1 → a1" 줄들)로 보통 메시지(대기열)에 넣는다. 무시는 아무것도 더하지 않는다.
//   목록은 세션마다 모은 답 수와 "지금 보내기"(decision.flush)를 보인다. 자동 카드도 같다.
//   사람이 그 세션에 직접 글을 보내면 모은 답은 명령 바·휴대폰 글(session.send)이면 그 글 앞에 붙여 한 전달로 보낸다
//   (결정은 앞서 물은 것이라 대화 차례대로 먼저 두고, 사람의 새 글이 끝에 와 에이전트가 가장 나중 지시로 읽는다. 턴도 하나만 쓴다).
//   스티어링 글이면 답은 스티어링이 아니라 따로 보통 메시지로 보낸다. 터미널에 직접 친 글(이미 제출됨)이면 그 뒤에 한 글로 보낸다.
// P292(사용자 2026-11-21): 사용자 몫. 결정 카드가 종류(kind) 넷을 가진 상태 있는 "사용자 몫"이 되었다(같은 표, 옛 카드는 decide).
//   (P305: 사람에게 보이는 목록 이름은 "할 일", do 종류 이름은 "실행". 저장 값은 그대로)
//   decide 결정(그대로), do 실행(글 + 사람이 복사할 명령 0개 이상. 사람: 했음·무시·미루기. 했음은 기록만, 에이전트가 --tell을 주면 답 모으기로 보낸다),
//   check 확인(사람: 됐다/안 됐다 + 한 줄 메모·무시·미루기. 결과는 늘 답 모으기로 보낸다), later 나중에(날짜·시각이면 wake_at까지 숨겼다가 띄우고 웹 푸시 한 번,
//   조건 글이면 cond로 "나중"에 두고 사람이 꺼낸다. 띄운 뒤에는 할 일과 같다).
//   모든 카드에 미루기(decision.snooze { id, until }): wake_at까지 숨겼다가 다시 띄운다. 숨긴 카드(나중)는 답 모으기의 "열린 카드"에 세지 않는다.
//   에이전트: atrium todo "<할 일>" [--cmd …]… [--check] [--later …] [--why …] [--tell] | --done <번호> | --list. 누가·상한은 atrium ask와 같다(나중에는 따로).
//   답 모으기 줄: [결정] q → a, [확인] q → 됐다/안 됐다: 메모, [실행] q → 했음.
//   사람이 세션에 직접 보낸 글이 닫을 수 있는 것은 지금 보이는 자동 카드와 손 결정·확인 카드이고, 그 글이 답일 때만이다.
//   자동 카드는 마지막 답이 명령 실행을 청하면 할 일(명령 뽑기), 확인을 청하면 확인, 그 밖의 질문은 결정(auto-ask.mjs findAsk).
//   P316: 조건부 진행 요청("…말씀해 주시면 진행하겠습니다")은 진행·보류 결정, 끝쪽 목록의 확인 부탁은 확인 카드 — 한 턴에 3장까지(findAsks).
//   할 일 정리(todo-tidy.mjs, 판 b.todoTidy)가 켜져 있고 예비 거르기(mayAsk)를 통과하면 작은 모델이 카드 0~3장을 정하고, 실패하면 규칙으로 물러선다(autoTurn).
// P295(사용자 2026-11-21): 답 실어 보내기. 사용자 몫 답은 세션이 그 답을 기다리며 멈춰 있을 때만 곧바로 보내고, 아니면 그 세션에 다음 글이 갈 때 실어 보내 턴을 아낀다.
//   카드마다 보내는 때(timing): now(곧바로) | next(다음 글에 실어). 정하는 차례: 사람이 답할 때 바꾼 값(answer·check·done의 timing) → 에이전트가 준 값
//   (atrium ask|todo --wait = now, --no-wait = next) → 판의 기본(timingOf: 확인·할 일 --tell은 next, 결정(손·자동)은 그 카드가 그 세션의 마지막 턴에서
//   만들어졌으면(그 뒤 새 턴이 없다 = turn.startedAt ≤ 카드 만든 때) now, 그 사이 새 턴이 있었으면 next). 답할 때 정해진 값을 카드의 timing에 남긴다.
//   보내기(settle): 보낼 것이 남은 열린 카드가 없을 때 모은 답 가운데 now가 하나라도 있으면 곧바로 한 글로(now·next 함께), 모두 next면 붙잡아 둔다(riding).
//   실어 보내기(attachFront): 전달 대기열이 그 세션에 어떤 글이든(사람·다른 세션·판 알림·스티어링) 처음 보낼 때 붙잡은 답 모두를 그 글 앞에 한 덩어리로 붙인다.
//   사람이 터미널에 직접 친 글로 턴이 열리면(onHuman terminal) 지금 턴에 넣을 수 있는 세션(steerBlock 없음)이면 스티어링(rideOnly)으로 그 턴에 넣고,
//   못 넣은 채 턴이 끝나면 취소하고 다시 붙잡는다(턴을 새로 만들지 않는다). 실어 보낸 전달이 실패·취소되면 답을 다시 붙잡는다(decision_ride_back).
//   기록(아낀 턴 세기): decision_flush { ids, deliveryId, why, now, next, origin? }. why: all(곧바로, now가 있었다) | now(사람의 지금 보내기) |
//   human_front(명령 바 글 앞, 넣을 때) | ride(다음 전달 앞, 보낼 때) | ride_steer(터미널 글로 연 턴에 스티어링) | closed(세션 닫힘, 버림) | human(옛 판).
//   ride·human_front·ride_steer 하나가 아낀 턴 하나다. idle(아래 card-replies)은 쉬는 세션에 저절로 보낸 것이다. decision_end에 timing(정해진 값)과 timingBy(human | agent | board)를 남긴다.
// card-replies(사용자 2026-12-22 "세션이 쉬고 있으면 답을 곧바로 보냅니다"): 쉬는 세션에 한 답은 보내는 때(timing)와 상관없이 저절로 간다. "지금 보내기"를 누를 일이 없다.
//   쉼(atRest) = ready·error(전달 대기열이 넣는 상태)와 잠듦(now 답과 같이 깨워 넣는다). now이고 남은 카드가 없으면 전처럼 그 자리에서, 그 밖에는 그 세션의 마지막 답 뒤
//   GROUP_MS(그 세션에 보낼 것이 남은 열린 카드가 있으면 LIST_MS)를 기다려 한 글로 보낸다(armSoon). 기다리는 동안은 붙잡힌 답이라 되돌리기·지금 보내기가 된다.
//   일하는 중·응답 필요인 세션의 답은 전처럼 붙잡고(다음 글에 실림), 턴이 끝나 쉬게 됐는데 남아 있고 대기열이 비었으면 같은 기다림 뒤 보낸다.
//   사람이 카드에서 "다음 메시지와"를 골랐으면(HOLD) 저절로 보내지 않는다. 실린 전달이 실패했거나 사람이 취소한 답도 저절로 다시 보내지 않는다(거듭 실패·취소 무시 방지).
//   붙잡힌 답이 언제 가는지(when): soon(곧) | turn(지금 턴이 끝나면, 그 전에 다른 글이 가면 그 앞에) | next(다음 메시지와).
// card-replies(사용자 2026-12-22 "자동으로 만드는 카드를 줄입니다"): 자동 카드는 턴이 끝나고 AUTO_CARD_DELAY_MS(3분) 뒤에만 만든다. 그 사이 사람이 그 세션에 글을 쓰거나(onHuman) 새 턴이 열리면(onSession working)
//   만들지 않고(decision_skip human | turn), 손 카드가 생겼으면 그때 막힌다(hand_open·hand_turn). 할 일 정리 봇도 그때 부른다(3분 안에 끝난 일에는 돈을 쓰지 않는다). 휴대폰 알림은 카드를 따라간다.
//   판이 다시 뜨면 기다림은 버린다(카드를 만들지 않는 쪽이 안전하다: 사람이 그 사이 답했는지 알 수 없다). 사람에게 묻는 말이 없는 턴 끝은 기다리지 않고 곧바로 까닭만 남긴다.
//   자동 "나중에" 카드는 만들지 않는다(봇이 later로 가른 것은 버린다). 에이전트가 --later로 남긴 카드와 이미 있던 자동 나중에 카드는 그대로.
// 표는 store-decisions.mjs.
import { shownName } from './session-label.mjs';
import { findAsks, mayAsk, bundleOpen } from './auto-ask.mjs';
import { clip, startsAsBoardNotice } from './text.mjs';
import { checkAgentText } from './work-units.mjs';
import { steerBlock, sendsBare } from './delivery.mjs';
import { ruleAnswers, judgePrompt, parseJudge, JUDGE_SYSTEM } from './card-answer.mjs'; // 사람 글이 카드의 답인가
import { deriveState } from './state.mjs';
import { PC_SID } from './resource-guard.mjs'; // P392: PC 전체 CPU 100% 판 카드(판 세션이 아니다)
import { isLaneCard } from './lane-drive.mjs'; // P501: 레인 멈춤·관리자 없음 판 카드(판 세션이 아니다)
import { isLoopsCard } from './loops-retired.mjs'; // 걷은 루프 알림 카드(판 세션이 아니다)
import { isWtCard } from './wt-orphans.mjs'; // uc3d492: 주인 없이 남은 워크트리 사람 카드(판 세션이 아니다)
import { convoSourceOf } from './convo-jump.mjs'; // u480f98: 대화에서 보기
import { CONVO_KINDS, agyLatestUserMsg } from './convo-read.mjs';
import { agyLastStep } from './agy-tasks.mjs';
// P420: 글은 texts/decisions.mjs. 답 줄(머리·낱말)은 받는 세션의 언어, atrium ask·todo 오류는 부른 세션의 언어, 카드 답하기 API 오류는 판 언어
import { makeT } from './texts/index.mjs';
import { TEXTS } from './texts/decisions.mjs';
import { boardLang, langFor } from './notice-lang.mjs';
const tx = makeT(TEXTS, 'decisions');
export const isPcCard = (d) => !!d && d.kind === 'guard' && d.sessionId === PC_SID;
import { ASK_QUESTION_MAX, ASK_OPTION_MAX, ASK_OPTIONS_MAX, ASK_WHY_MAX, ASK_OPEN_MAX, ASK_ANSWER_MAX, TODO_CMDS_MAX, TODO_CMD_MAX, TODO_LATER_MAX, TODO_LATER_TEXT_MAX, TODO_NOTE_MAX } from './cli-contract.mjs';

export const KINDS = ['decide', 'do', 'check', 'later']; // P292
// P292: 답 모으기 줄 머리. P305: 할 일 → 실행(목록 이름 "할 일"과 겹쳐서). P420: 언어마다(ko [결정]·[실행]·[확인], en [Decision]·[Do]·[Check])
// 할 일 카드 합치기(2026-12-10 사람: 결정·확인·실행을 하나로): 세션에 가는 답 줄 머리는 종류와 상관없이 [결정](en [Decision]) 하나다.
//   [실행]·[확인] 머리(head.do·head.check)는 옛 줄을 알아보려고만 남긴다(REPLY_HEADS)
const headsOf = (lang) => { const h = tx(lang, 'head.decide'); return { decide: h, do: h, check: h, later: h }; };
export const HEADS = headsOf('ko');
export const ANSWER_HEAD = HEADS.decide;
const OLD_HEADS = ['[할 일]']; // P305 전의 머리(그 뒤에도 사람 글이 아니다)
// P420: 사람 글이 아닌 답 줄 머리(두 말과 옛 머리). 세션 언어와 상관없이 모두 알아본다
const REPLY_HEADS = [...new Set(['ko', 'en'].flatMap((l) => ['head.decide', 'head.do', 'head.check'].map((k) => tx(l, k))).concat(OLD_HEADS))];
// 저장 값(answered 카드의 answer): 판 언어와 상관없이 ko 낱말로 둔다(옛 줄과 같다). 세션에 보낼 때 answerText가 그 세션의 말로 바꾼다
export const DID = tx('ko', 'word.did');
export const CHECK_OK = tx('ko', 'word.ok');
export const CHECK_FAIL = tx('ko', 'word.fail');
export const TIMINGS = ['now', 'next']; // P295: 보내는 때
// card-replies: 저장만 하는 값. 사람이 "다음 메시지와"를 고른 답(쉬어도 저절로 보내지 않는다). 밖에는 next로 보인다
export const HOLD = 'hold';
// card-replies: 쉬는 세션의 답을 모아 보내기까지(마지막 답 뒤). LIST = 그 세션에 답할 카드가 더 열려 있을 때. 시험은 env로 줄인다
export const GROUP_MS = 5000;
export const LIST_MS = 30_000;
const envMs = (v, dflt) => { const n = Number(v); return v != null && v !== '' && Number.isFinite(n) && n >= 0 ? n : dflt; };
const BOOT_FRESH_MS = 10 * 60_000;
const REST = new Set(['ready', 'error', 'sleeping']); // 답을 넣을 수 있는 쉼(잠듦은 대기열이 깨워 넣는다)
// card-replies: 턴이 끝난 뒤 자동 카드를 만들기까지. 시험은 env나 생성자 값으로 줄인다(단위 시험은 기본 0 = 곧바로)
export const AUTO_CARD_DELAY_MS = 3 * 60_000;
// P303: 자동 카드가 만들어진 뒤 이만큼 안에 온 사람의 직접 글은 그 카드를 보기 전에 보낸 것으로 보고 닫지 않는다
export const AUTO_FRESH_MS = 10_000;
const LOOKS_MAX = 5; // 세션마다 턴 끝을 기다리는 사람 글 수
// P295: 에이전트 인자(wait·noWait 또는 timing) → now | next | null
export function timingArg(o = {}, lang = 'ko') { // P420: lang = 부른 세션의 언어
  if (o.timing != null && o.timing !== false) { const t = String(o.timing); if (!TIMINGS.includes(t)) throw apiError('bad_request', tx(lang, 'ask.err.timing', { t })); return t; }
  if (o.noWait && o.wait) throw apiError('bad_request', tx(lang, 'ask.err.waitBoth'));
  return o.noWait ? 'next' : o.wait ? 'now' : null;
}
const SNOOZE_MAX_MS = 400 * 24 * 3600 * 1000; // 미루기·나중 날짜는 400일까지
const WAKE_TICK_MAX_MS = 3600 * 1000; // 깨우기 타이머는 길어도 한 시간마다 다시 잰다
// P292: --later 글 → { wakeAt } (날짜 "YYYY-MM-DD"는 그날 9시, "YYYY-MM-DD HH:MM"은 그때, 이 PC 시간대) | { cond } (그 밖의 글은 조건)
export function parseLater(text, now = Date.now()) {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!s) return null;
  const m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2}))?$/);
  if (!m) return { cond: s };
  const [y, mo, d, h = '9', mi = '0'] = m.slice(1);
  const t = new Date(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), 0, 0);
  if (t.getFullYear() !== Number(y) || t.getMonth() !== Number(mo) - 1 || t.getDate() !== Number(d) || Number(h) > 23 || Number(mi) > 59) return { bad: s };
  if (t.getTime() - now > SNOOZE_MAX_MS) return { far: s };
  return { wakeAt: t.getTime() };
}
const QUESTION_SHORT = 80; // 세션에 들어가는 답 글의 질문 줄임
function apiError(code, message, extra = {}) { return Object.assign(new Error(message), { code }, extra); }
const oneLine = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
// P357: 알린 카드 질문을 기억하는 시간과 수(세션마다)
export const NOTIFIED_KEEP_MS = 6 * 3600 * 1000;
export const TERMINAL_RECENT_MS = 24 * 3600 * 1000; // P357: 할 일 목록에 "터미널에서 답함"으로 보이는 시간
const NOTIFIED_MAX = 20;
// P357: 두 질문이 같은 뜻인가(문장부호·띄어쓰기·대소문자를 빼고 같거나, 두 글자 조각이 SAME_QUESTION_MIN 넘게 겹친다)
export const SAME_QUESTION_MIN = 0.7;
const bareText = (s) => String(s ?? '').toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '');
const grams = (s) => { const g = new Set(); for (let i = 0; i < s.length - 1; i++) g.add(s.slice(i, i + 2)); return g; };
export function sameQuestion(a, b) {
  const x = bareText(a); const y = bareText(b);
  if (!x || !y) return false;
  if (x === y) return true;
  const gx = grams(x); const gy = grams(y);
  if (!gx.size || !gy.size) return false;
  let both = 0; for (const g of gx) if (gy.has(g)) both++;
  return both / (gx.size + gy.size - both) >= SAME_QUESTION_MIN;
}
// P385: 자동 카드 후보가 이미 보이는 질문(응답 필요 질문·열린 손 카드)과 같은가. sameQuestion에 더해
//   짧은 쪽 글의 두 글자 조각이 ASK_CONTAIN_MIN 넘게 긴 쪽에 있거나(작은 모델이 질문을 줄여 다시 쓴 것, 짧은 쪽이 CONTAIN_GRAMS_MIN 조각 이상일 때),
//   카드의 보기(2개 이상)가 모두 그 질문의 보기다.
export const ASK_CONTAIN_MIN = 0.8;
export const CONTAIN_GRAMS_MIN = 8;
export function sameAsk(card, shown) {
  if (!card || !shown) return false;
  if (sameQuestion(card.question, shown.question)) return true;
  const x = bareText(card.question); const y = bareText(shown.question);
  if (x && y) {
    const gx = grams(x); const gy = grams(y);
    const [small, big] = gx.size <= gy.size ? [gx, gy] : [gy, gx];
    if (small.size >= CONTAIN_GRAMS_MIN) { let both = 0; for (const g of small) if (big.has(g)) both++; if (both / small.size >= ASK_CONTAIN_MIN) return true; }
  }
  const opt = (o) => bareText(String(o ?? '').replace(/…$/, '').replace(/[(（[]\s*(추천|권장|recommended)\s*[)）\]]/gi, '')); // 추천 꼬리표(omo-record.mjs RECOMMENDED_RE)는 빼고 본다
  const co = (card.options || []).map(opt).filter(Boolean);
  const so = (shown.options || []).map(opt).filter(Boolean);
  if (co.length >= 2 && so.length && co.every((o) => so.some((t) => t === o || (o.length >= 3 && t.startsWith(o))))) return true;
  return false;
}
// P385: 응답 필요 질문(훅 질문 AskUserQuestion, OmO 기록의 열린 질문 ask_user_question) → [{ question, options }]
export function askQuestions(a) {
  if (!a || a.kind !== 'question' || !Array.isArray(a.questions)) return [];
  return a.questions.map((q) => ({ question: String((q && (q.question || q.header)) || ''), options: Array.isArray(q && q.options) ? q.options.map((o) => String(o ?? '')) : [] })).filter((q) => q.question.trim());
}
// 세션에 들어가는 답 글: "[결정] <질문 줄임> → <답>"
// P420: lang = 받는 세션의 언어. 머리와 저장된 답 낱말(했음·됐다·안 됐다)을 그 말로 바꾼다(사람이 쓴 답·메모는 그대로)
export function answerText(question, answer, kind = 'decide', lang = 'ko') { const h = headsOf(lang); return `${h[kind] || h.decide} ${clip(oneLine(question), QUESTION_SHORT)} → ${answerWord(String(answer ?? '').trim(), kind, lang)}`; } // P292: 종류마다 머리
function answerWord(a, kind, lang) {
  if ((kind === 'do' || kind === 'later') && a === DID) return tx(lang, 'word.did');
  if (kind === 'check') for (const [k, w] of [['word.fail', CHECK_FAIL], ['word.ok', CHECK_OK]]) if (a === w || a.startsWith(w + ': ')) return tx(lang, k) + a.slice(w.length);
  return a;
}

export class Decisions {
  // b: 백엔드(sessions, store, queue, api, web, log, touch?). branch: Branch(relIndex)
  constructor(b, branch, { answerGraceMs = 5000, now = null, groupMs = envMs(process.env.ATRIUM_ANSWER_GROUP_MS, GROUP_MS), listMs = envMs(process.env.ATRIUM_ANSWER_LIST_MS, LIST_MS), autoDelayMs = envMs(process.env.ATRIUM_AUTO_CARD_DELAY_MS, process.env.NODE_TEST_CONTEXT ? 0 : AUTO_CARD_DELAY_MS), agyReadDelays = [150, 350, 700, 1200], readAgyUser = null } = {}) {
    this.autoDelayMs = autoDelayMs; this.autoWait = new Map(); // card-replies: 세션 ID → 자동 카드를 기다리는 턴 끝의 타이머
    this.groupMs = groupMs; this.listMs = listMs; this.soon = new Map(); // card-replies: 세션 ID → 쉬는 세션에 모은 답을 보낼 타이머
    this.b = b; this.branch = branch; this.answerGraceMs = answerGraceMs;
    this.agyReadDelays = agyReadDelays; // hook 없는 AGY 터미널 입력이 SQLite에 기록되길 기다리는 간격(ms)
    this.readAgyUser = readAgyUser; // 시험용 주입 또는 기본 AGY SQLite 읽기
    this.agyJudgedIdx = new Map(); // 세션 ID → { file, idx } 이미 카드 판정에 쓴 AGY steps.idx 상한(같은 턴 글 재판정 방지, /clear로 DB가 바뀌면 초기화)
    this.now = now || (() => Date.now()); // P292: 시험이 가짜 시계로 바꾼다
    this.wakeTimer = null; // P292: 숨긴 카드를 띄울 타이머
    this.notified = new Map(); // P357: 세션 ID → 최근에 웹 푸시로 알린 카드 질문 [{ q, at }](같은 뜻으로 바뀐 자동 카드를 다시 알리지 않는다)
    try { this.scheduleWake(); } catch {}
    this.prev = new Map(); // P286: 세션 ID → 마지막으로 본 상태(턴 끝 판정)
    this.pending = new Map(); // P286: 세션 ID → 화면 답을 기다리는 턴 끝 { timer, off }
    this.autoSetting = null; // 시험이 바꾼다(없으면 판 설정 autoDecisions)
    this.askSeen = new Map(); // P385: 세션 ID → 마지막으로 본 응답 필요 질문의 열쇠(바뀔 때만 자동 카드와 견준다)
    this.rides = new Map(); // P295: 전달 ID → 그 전달에 실은 카드 ID들(실패·취소되면 다시 붙잡는다)
    // fix-delivery B13: 이 관계는 판 DB(deliveries.rides)에도 둔다. 다시 뜬 판이 끝나지 않은 전달의 몫을 읽어, 그 전달이 취소·실패하면 답을 다시 붙잡는다
    try { for (const r of b.store && b.store.activeRides ? b.store.activeRides() : []) this.rides.set(r.deliveryId, r.ids); } catch (e) { if (b.log) b.log('decision rides load error', e && e.stack); }
    this.looks = new Map(); // 세션 ID → 턴 끝에 한 번 더 볼 사람 글들 [{ text, where, ids(볼 카드), closed(이 글로 닫은 카드), deliveryId, front(그 전달에서 글 앞에 실은 모은 답), in(세션에 들어갔나), after(보는 중), done }]. 저장하지 않는다: 판이 다시 뜨면 보던 카드는 남고, 이미 닫은 카드는 그 글을 거둬도 저절로 다시 열리지 않는다(할 일 목록에서 연다)
    this.unanswered = new Map(); // 세션 ID → 사람 글이 왔지만 답을 받지 못한 카드 ID들(자동 카드는 다음 자동 카드가 갈음하지 않고, 손 카드는 다음 자동 카드를 막지 않는다)
    this.lastTurn = new Map(); // 세션 ID → 마지막으로 끝난 턴의 시작(그 뒤에 만든 카드 = 마지막 턴의 질문)
    this.tidying = new Map(); // P501: 세션 ID → 할 일 정리(모델)가 턴 끝 답을 보는 중인 수(자동 카드가 아직 없을 수 있다. 같은 세션의 턴 끝이 겹쳐도 마지막 것까지)
    this.wireQueue(b.queue);
  }
  // P295: 전달 대기열에 실어 보내기 손을 단다(처음 보낼 때 앞에 붙임, 실패·취소되면 되돌림)
  wireQueue(q) {
    if (!q || typeof q.on !== 'function' || this.wiredQueue === q) return;
    this.wiredQueue = q;
    q.attachFront = (d) => this.attachFront(d);
    q.on('delivery', (e) => { try { this.onDelivery(e); } catch (err) { this.b.log('decision ride error', err && err.stack); } });
    q.on('text_changed', (e) => { try { this.onLookEdited(e); } catch (err) { this.b.log('decision edited text error', err && err.stack); } }); // 고친 글이 카드의 답인지 다시 본다
  }
  store() { return this.b.store; }
  // P295·fix-delivery B13: 전달에 실은 카드를 적는다(메모리 + 판 DB)
  ride(deliveryId, ids) {
    this.rides.set(deliveryId, ids);
    try { if (this.store() && this.store().setDeliveryRides) this.store().setDeliveryRides(deliveryId, ids); } catch (e) { this.b.log('decision rides save error', e && e.stack); }
  }
  // 일 상위(하위 관계의 부모)가 있으면 그 세션 ID
  workParent(s) { try { return this.branch && this.branch.relIndex ? this.branch.relIndex().workParentOf(s.sessionId) || null : null; } catch { return null; } }
  nameOf(id, fallback = null) { const s = this.b.sessions.get(id); return s ? shownName(s) || s.name : fallback || '?'; }
  // P292: 숨긴 카드(나중: 조건, 또는 아직 때가 안 된 날짜·미루기)
  isDeferred(d, now = this.now()) { return !!(d.cond || (d.wakeAt != null && d.wakeAt > now)); }
  activeOpen(sessionId) { const now = this.now(); return this.store().openDecisions(sessionId).filter((d) => !this.isDeferred(d, now)); }
  // P292: 끝나면 세션에 보낼 것이 있는 카드(결정·확인·--tell 할 일). 기록만 하는 할 일은 며칠씩 남을 수 있어 모은 답을 막지 않는다
  sends(d) { return d.kind === 'decide' || d.kind === 'check' || !!d.tell; }
  heldCounts() { const m = {}; for (const d of this.store().heldAnswers()) if (this.b.sessions.has(d.sessionId)) m[d.sessionId] = (m[d.sessionId] || 0) + 1; return m; }
  // P439: 붙잡힌 답 하나하나(할 일 목록 위 붙잡힌 답 줄의 되돌리기: 목록을 다시 열거나 휴대폰에서도 카드 번호를 안다) → { sessionId: [{ id, name, kind, act, question, answer, note }] } (답한 차례대로)
  //   act: answer(결정) | did(할 일) | ok | fail(확인, note = 메모). answer는 저장 값 그대로(했음·됐다 낱말은 창이 자기 말로 보인다)
  heldCards() {
    const m = {}; const when = {}; // card-replies: when = 그 세션의 답이 언제 가나(창·휴대폰의 붙잡힌 답 줄)
    for (const d of this.store().heldAnswers()) {
      if (!this.b.sessions.has(d.sessionId)) continue;
      const a = String(d.answer ?? '');
      // 할 일 카드 합치기: 확인·실행 카드에도 자유 답(decision.answer)이 온다. 됐다·안 됐다·했음 낱말이 아니면 답(answer)이다
      const isW = (w) => a === w || a.startsWith(w + ': ');
      const ck = d.kind === 'check' ? (isW(CHECK_FAIL) ? 'fail' : isW(CHECK_OK) ? 'ok' : null) : null;
      const did = (d.kind === 'do' || d.kind === 'later') && a === DID;
      const act = ck || (did ? 'did' : 'answer');
      const note = ck ? a.slice((ck === 'ok' ? CHECK_OK : CHECK_FAIL).length).replace(/^:\s*/, '') || null : null;
      (m[d.sessionId] ||= []).push({ id: d.id, name: this.nameOf(d.sessionId, d.name), kind: d.kind, act, question: d.question, answer: act === 'answer' ? a : null, note, when: (when[d.sessionId] ||= this.whenOf(d.sessionId)) });
    }
    return m;
  }
  // P295: 다음 글에 실려 갈 답 수(모은 답 가운데 보낼 것이 남은 열린 카드가 없는 세션 = 모두 next라 붙잡아 둔 세션)
  ridingCounts() { const m = {}; for (const [sid, n] of Object.entries(this.heldCounts())) if (!this.activeOpen(sid).some((d) => this.sends(d))) m[sid] = n; return m; }
  // P295: 판의 기본 보내는 때. 확인·할 일은 next. 결정은 그 카드가 그 세션의 마지막 턴에서 만들어졌으면(그 뒤 새 턴이 없다) now, 그 사이 새 턴이 있었으면 next
  defaultTiming(d, s = this.b.sessions.get(d.sessionId)) {
    if (d.kind !== 'decide') return 'next';
    const start = s && s.rt && s.rt.turn ? s.rt.turn.startedAt || 0 : 0;
    if (!start) return 'now';
    return start <= d.createdAt ? 'now' : 'next';
  }
  // P295: 지금 정해진 보내는 때(에이전트가 준 값, 없으면 판의 기본) → { timing, by }
  timingOf(d, s) { return d.timing ? { timing: d.timing === HOLD ? 'next' : d.timing, by: 'agent' } : { timing: this.defaultTiming(d, s), by: 'board' }; }
  // card-replies: 지금 답을 넣을 수 있게 쉬는 세션인가(ready·error·잠듦)
  atRest(s) { if (!s || !s.rt) return false; if (this.branch && this.branch.asleep && this.branch.asleep(s)) return true; try { return REST.has(deriveState(s.rt).state); } catch { return false; } }
  // card-replies: 붙잡힌 답이 언제 가나 → soon | turn | next
  whenOf(sid) {
    if (this.soon.has(sid)) return 'soon';
    return !this.atRest(this.b.sessions.get(sid)) && this.store().heldAnswers(sid).some((d) => d.timing !== HOLD) ? 'turn' : 'next';
  }
  // P295: 답할 때 정하는 값(사람이 바꾼 값이 먼저)
  pickTiming(d, p, s) {
    if (p && p.timing != null) { if (!TIMINGS.includes(p.timing)) throw apiError('bad_request', tx(boardLang(this.b), 'win.timing')); return { timing: p.timing, by: 'human' }; }
    return this.timingOf(d, s);
  }
  keepTiming(id, tm) { this.store().setTiming(id, tm.by === 'human' && tm.timing === 'next' ? HOLD : tm.timing); } // card-replies: 사람이 고른 "다음 메시지와"는 쉬어도 저절로 보내지 않는다
  // u480f98: 카드가 나온 대화 자리(convo-jump.mjs). 판이 그 기록을 못 찾는 세션(셸·원격·다른 종류)은 null
  // u480f98: 카드의 "대화에서 보기" → 'ok' | 까닭(shell·remote·kind·no_record·gone) | null(판 카드: 폭주·PC·레인, 단추 없음)
  jumpOf(d, s) {
    if (d.kind === 'guard' || isPcCard(d) || isLaneCard(d) || isWtCard(d) || isLoopsCard(d)) return null;
    if (d.anchor && d.anchor.f && CONVO_KINDS.includes(d.anchor.k)) return 'ok';
    const r = convoSourceOf(this.b, s || null);
    return r.src ? 'ok' : r.why;
  }
  anchorOf(s, at) { try { return typeof this.b.convoAnchor === 'function' ? this.b.convoAnchor(s, at) : null; } catch { return null; } }
  view(d) { const s = this.b.sessions.get(d.sessionId); return { ...d, goes: this.atRest(s) ? 'now' : 'turn', /* card-replies: 지금 답하면 언제 가나 */ anchor: d.anchor ? { k: d.anchor.k } : null, /* u480f98: 창에는 종류만(기록 경로는 보내지 않는다) */ jump: this.jumpOf(d, s), name: s ? shownName(s) || s.name : d.name, workspaceKey: s ? s.workspaceKey || null : null, deferred: this.isDeferred(d), timing: d.state === 'open' || d.timing === HOLD ? this.timingOf(d, s).timing : d.timing, timingBy: d.state === 'open' ? this.timingOf(d, s).by : null }; } // P292: deferred(나중 줄). P295: 보내는 때(지금 정해진 값)
  openAll() { return this.store().openDecisions().filter((d) => this.b.sessions.has(d.sessionId) || isPcCard(d) || isLaneCard(d) || isWtCard(d) || isLoopsCard(d)).map((d) => this.view(d)); } // P392: PC 카드는 세션이 없어도 보인다. P501: 레인 카드도. uc3d492: 워크트리 카드도
  // P357: 최근 하루 사이 사람이 직접 보낸 글(터미널, "내 대화" 입력 칸 via pane, 명령 바·휴대폰 via bar)로 닫은 손 카드(할 일 목록의 "터미널에서 답함" 줄, 다시 열기)
  recentTerminal() { const from = this.now() - TERMINAL_RECENT_MS; return ['terminal', 'pane', 'bar'].flatMap((v) => this.store().endedVia(v, from, 10)).sort((a, b) => b.answeredAt - a.answeredAt || b.id - a.id).slice(0, 10).filter((d) => this.b.sessions.has(d.sessionId)).map((d) => this.view(d)); }
  changed() { try { this.b.api.broadcast('decision.changed', { cards: this.openAll(), held: this.heldCounts(), heldCards: this.heldCards(), riding: this.ridingCounts(), recent: this.recentTerminal() }); } catch (e) { this.b.log('decision broadcast error', e && e.stack); } }

  // ---------- atrium ask ----------
  // o: { question, options: [], why, done: <번호>, list: true }
  askVerb(caller, o = {}) {
    if (o.list) return { cards: this.store().openDecisions(caller.sessionId).filter((d) => d.kind === 'decide').map((d) => ({ ...d, deferred: this.isDeferred(d) })), max: ASK_OPEN_MAX };
    if (o.done != null && o.done !== false) return this.doneVerb(caller, o.done);
    if (o.reopen != null && o.reopen !== false) return this.reopenVerb(caller, o.reopen); // P357
    const lang = langFor(this.b, caller); // P420: 부른 세션의 언어
    this.leadOnly(caller, 'ask');
    const question = oneLine(o.question);
    if (!question) throw apiError('bad_request', tx(lang, 'ask.err.noQuestion'));
    if (question.length > ASK_QUESTION_MAX) throw apiError('too_long', tx(lang, 'ask.err.questionLong', { n: question.length, max: ASK_QUESTION_MAX }));
    checkAgentText(question, 'question', lang); // P423: 열쇠(work.mjs what.*)
    const options = (Array.isArray(o.options) ? o.options : o.options == null ? [] : [o.options]).map(oneLine).filter(Boolean);
    if (options.length > ASK_OPTIONS_MAX) throw apiError('too_long', tx(lang, 'ask.err.tooManyOptions', { n: options.length, max: ASK_OPTIONS_MAX }));
    const longOpt = options.find((x) => x.length > ASK_OPTION_MAX);
    if (longOpt) throw apiError('too_long', tx(lang, 'ask.err.optionLong', { n: longOpt.length, max: ASK_OPTION_MAX, opt: clip(longOpt, 40) }));
    if (new Set(options).size !== options.length) throw apiError('bad_request', tx(lang, 'ask.err.dupOption'));
    const why = this.whyOf(o.why, lang);
    const timing = timingArg(o, lang); // P295: --wait(now) | --no-wait(next)
    return this.create(caller, { kind: 'decide', question, options, why, timing }, 'ask');
  }
  // P292: 하위 워커는 거절(사람에게 넘길 것은 부모에게)
  leadOnly(caller, verb) {
    const pid = this.workParent(caller);
    if (!pid) return;
    const pname = this.nameOf(pid);
    const lang = langFor(this.b, caller); // P420
    if (verb === 'todo') throw apiError('sub_worker', tx(lang, 'sub.todo', { parent: pname }), { parent: pname });
    throw apiError('sub_worker', tx(lang, 'sub.ask', { parent: pname }), { parent: pname });
  }
  whyOf(w, lang = 'ko') {
    const why = w == null ? null : oneLine(w) || null;
    if (why && why.length > ASK_WHY_MAX) throw apiError('too_long', tx(lang, 'ask.err.whyLong', { n: why.length, max: ASK_WHY_MAX }));
    return why;
  }
  // P292: 카드 한 장 만들기(상한: 나중에 아닌 열린 카드 ASK_OPEN_MAX, 나중에 TODO_LATER_MAX)
  create(caller, c, verb) {
    const open = this.store().openDecisions(caller.sessionId);
    const later = c.kind === 'later';
    // 사람이 되물어 남은 카드와 똑같은 질문을 다시 남겼다: 새 카드가 갈음한다(둘이 나란히 쌓이지 않게)
    const un = this.unanswered.get(caller.sessionId);
    const again = un ? open.filter((d) => un.has(d.id) && d.kind === c.kind && this.textCloses(d) && bareText(d.question) === bareText(c.question)) : [];
    if (again.length) {
      for (const d of again) { this.store().endDecision(d.id, { state: 'closed', via: 'replaced' }); open.splice(open.indexOf(d), 1); }
      this.b.store.addEvent(caller.sessionId, 'decision_end', { ids: again.map((d) => d.id), autoIds: again.filter((d) => d.auto).map((d) => d.id), state: 'closed', via: 'replaced' });
    }
    const mine = open.filter((d) => d.kind !== 'guard' && (d.kind === 'later') === later); // P341: 판의 폭주 카드는 에이전트 상한에 세지 않는다
    const max = later ? TODO_LATER_MAX : ASK_OPEN_MAX;
    if (mine.length >= max) {
      throw apiError('too_many', tx(langFor(this.b, caller), 'create.tooMany', { later, verb, n: mine.length, max }), { open: mine.map((d) => d.id) }); // P420: 부른 세션의 언어
    }
    const at = this.now();
    const d = this.store().addDecision({ sessionId: caller.sessionId, name: shownName(caller) || caller.name, question: c.question, options: c.options || [], why: c.why || null, createdAt: at, kind: c.kind, cmds: c.cmds || [], tell: !!c.tell, later: c.later || null, wakeAt: c.wakeAt ?? null, cond: c.cond ?? null, timing: c.timing || null, anchor: this.anchorOf(caller, at), ringAt: later ? null : at /* card-replies: Windows 알림 */ }); // P295: timing. u480f98: 닻
    if (verb === 'ask') this.b.store.addEvent(caller.sessionId, 'decision_ask', { id: d.id, chars: c.question.length, options: (c.options || []).length, timing: d.timing }); // P295
    else this.b.store.addEvent(caller.sessionId, 'decision_todo', { id: d.id, kind: d.kind, chars: c.question.length, cmds: d.cmds.length, tell: d.tell, later: d.wakeAt ? 'date' : d.cond ? 'cond' : null, timing: d.timing }); // P295
    this.b.log(`atrium ${verb} ${caller.name} #${d.id}${d.kind !== 'decide' ? ` (${d.kind})` : ''}`);
    this.changed();
    if (this.pushable(d)) this.push(caller, d);
    if (this.isDeferred(d)) this.scheduleWake();
    return { id: d.id, kind: d.kind, open: mine.length + 1, max, card: d };
  }

  // ---------- P292: atrium todo ----------
  // o: { text, cmds: [], check, later, why, tell, done: <번호>, list }
  todoVerb(caller, o = {}) {
    if (o.list) {
      const now = this.now();
      const cards = this.store().openDecisions(caller.sessionId).map((d) => ({ ...d, deferred: this.isDeferred(d, now) }));
      return { cards, open: cards.filter((d) => !d.deferred).length, later: cards.filter((d) => d.deferred).length, max: ASK_OPEN_MAX, laterMax: TODO_LATER_MAX };
    }
    if (o.done != null && o.done !== false) return this.doneVerb(caller, o.done, 'todo');
    if (o.reopen != null && o.reopen !== false) return this.reopenVerb(caller, o.reopen, 'todo'); // P357
    const lang = langFor(this.b, caller); // P420: 부른 세션의 언어
    this.leadOnly(caller, 'todo');
    const question = oneLine(o.text ?? o.question);
    if (!question) throw apiError('bad_request', tx(lang, 'todo.err.noText'));
    if (question.length > ASK_QUESTION_MAX) throw apiError('too_long', tx(lang, 'todo.err.textLong', { n: question.length, max: ASK_QUESTION_MAX }));
    checkAgentText(question, 'todo', lang);
    const cmds = (Array.isArray(o.cmds) ? o.cmds : o.cmds == null ? [] : [o.cmds]).map((x) => String(x ?? '').trim()).filter(Boolean);
    if (cmds.length > TODO_CMDS_MAX) throw apiError('too_long', tx(lang, 'todo.err.tooManyCmds', { n: cmds.length, max: TODO_CMDS_MAX }));
    const longCmd = cmds.find((x) => x.length > TODO_CMD_MAX);
    if (longCmd) throw apiError('too_long', tx(lang, 'todo.err.cmdLong', { n: longCmd.length, max: TODO_CMD_MAX }));
    const why = this.whyOf(o.why, lang);
    if (o.check && o.later != null && o.later !== false) throw apiError('bad_request', tx(lang, 'todo.err.checkLater'));
    let kind = o.check ? 'check' : 'do'; let wakeAt = null; let cond = null; let later = null;
    if (o.later != null && o.later !== false) {
      if (o.later === true) throw apiError('bad_request', tx(lang, 'todo.err.laterWhen'));
      const p = parseLater(o.later, this.now());
      if (!p) throw apiError('bad_request', tx(lang, 'todo.err.laterWhen'));
      if (p.bad) throw apiError('bad_request', tx(lang, 'todo.err.badDate', { v: p.bad }));
      if (p.far) throw apiError('bad_request', tx(lang, 'todo.err.farDate', { v: p.far }));
      later = oneLine(o.later);
      if (later.length > TODO_LATER_TEXT_MAX) throw apiError('too_long', tx(lang, 'todo.err.condLong', { n: later.length, max: TODO_LATER_TEXT_MAX }));
      if (p.cond) checkAgentText(p.cond, 'condition', lang);
      kind = 'later'; wakeAt = p.wakeAt ?? null; cond = p.cond ?? null;
    }
    const timing = timingArg(o, lang); // P295: --wait(now) | --no-wait(next)
    return this.create(caller, { kind, question, cmds, why, tell: !!o.tell && kind !== 'check', later, wakeAt, cond, timing }, 'todo');
  }
  // P357: 만들 때 알리는 카드인가. 나중·조건 카드(숨김)와 나중에 종류는 깨어날 때(wakeDue) 한 번만 알린다
  pushable(d) { return !!d && !this.isDeferred(d) && d.kind !== 'later'; }
  // P357: 자동 카드가 같은 뜻으로 바뀌어 다시 만들어졌나(바뀐 옛 카드나 이 세션에 최근 알린 카드와 질문이 같거나 거의 같다)
  sameAsNotified(sid, d, old = []) {
    const now = this.now();
    const seen = (this.notified.get(sid) || []).filter((x) => now - x.at < NOTIFIED_KEEP_MS);
    return [...old.map((x) => x.question), ...seen.map((x) => x.q)].some((q) => sameQuestion(q, d.question));
  }
  noteNotified(sid, d) {
    const now = this.now();
    const list = (this.notified.get(sid) || []).filter((x) => now - x.at < NOTIFIED_KEEP_MS);
    list.push({ q: d.question, at: now });
    this.notified.set(sid, list.slice(-NOTIFIED_MAX));
    if (this.notified.size > 500) this.notified.delete(this.notified.keys().next().value);
  }
  push(s, d, { wake = false } = {}) { this.noteNotified(s.sessionId, d); try { if (this.b.web && this.b.web.push && this.b.web.push.decision) this.b.web.push.decision({ id: d.id, sessionId: s.sessionId, name: shownName(s) || s.name, workspaceKey: s.workspaceKey || null, ...(wake ? { wake: this.now() } : {}) }); } catch (e) { this.b.log('decision push error', e && e.stack); } } // P292: 숨겼다 띄운 카드는 한 번 더(wake)
  doneVerb(caller, ref, verb = 'ask') {
    const lang = langFor(this.b, caller); // P420
    const id = Number(String(ref).replace(/^#/, ''));
    if (!Number.isInteger(id) || id <= 0) throw apiError('bad_request', tx(lang, 'done.err.noId', { verb }));
    const d = this.store().getDecision(id);
    if (!d || d.sessionId !== caller.sessionId) throw apiError('not_found', tx(lang, 'card.err.notYours', { id, verb }));
    if (d.state !== 'open') return { id, closed: false, state: d.state, card: d };
    const r = this.store().endDecision(id, { state: 'closed', via: 'agent' });
    this.b.store.addEvent(caller.sessionId, 'decision_end', { id, state: 'closed', via: 'agent', auto: d.auto, kind: d.kind });
    this.settle(caller.sessionId);
    this.changed();
    this.scheduleWake();
    return { id, closed: true, state: 'closed', card: r };
  }

  // P357: 에이전트가 끝난 자기 카드를 다시 연다(사람이 터미널에 친 글이 답이 아니었다)
  reopenVerb(caller, ref, verb = 'ask') {
    const lang = langFor(this.b, caller); // P420
    const id = Number(String(ref).replace(/^#/, ''));
    if (!Number.isInteger(id) || id <= 0) throw apiError('bad_request', tx(lang, 'reopen.err.noId', { verb }));
    const d = this.store().getDecision(id);
    if (!d || d.sessionId !== caller.sessionId) throw apiError('not_found', tx(lang, 'card.err.notYours', { id, verb }));
    return this.reopenCard(d, 'agent');
  }
  reopenHuman(p, c) {
    const d = this.store().getDecision(p && p.id);
    if (!d) throw apiError('not_found', tx(boardLang(this.b), 'win.notFound', { id: p && p.id }));
    return this.reopenCard(d, this.viaOf(c));
  }
  reopenCard(d, by) {
    if (d.state === 'open') return { id: d.id, reopened: false, state: 'open', card: d };
    if (d.timing === HOLD) this.store().setTiming(d.id, 'next');
    this.unlook(d);
    this.keepOpen(d.sessionId, [d.id]);
    const r = this.store().reopenDecision(d.id);
    this.b.store.addEvent(d.sessionId, 'decision_reopen', { id: d.id, kind: d.kind, from: d.via || d.state, by });
    this.changed();
    this.scheduleWake();
    return { id: d.id, reopened: true, state: 'open', card: r };
  }

  // ---------- 사람(판 API) ----------
  // P420: 이 아래 오류 글은 판 언어(사람이 창에서 본다). code는 그대로
  winT(key, vars) { return tx(boardLang(this.b), key, vars); }
  card(id) {
    const d = this.store().getDecision(id);
    if (!d) throw apiError('not_found', this.winT('win.notFound', { id }));
    if (d.state !== 'open') throw Object.assign(apiError('already_closed', this.winT('win.alreadyClosed')), { state: d.state });
    return d;
  }
  viaOf(c) { return c && (c.remote || (c.auth && c.auth.device)) ? 'remote' : 'pc'; }
  // 답하기: 보기(option) 또는 한 줄 답(text). 세션에 보통 메시지(대기열)로 넣고 answered
  // 할 일 카드 합치기(2026-12-10): 결정·실행·확인(띄워진 나중에 포함) 카드 모두 자유 답을 받는다. 판의 폭주·PC·레인 카드(guard)만 아니다
  answer(p = {}, c = null) {
    const d = this.card(p.id);
    if (!KINDS.includes(d.kind)) throw apiError('wrong_kind', this.winT('win.notDecide'), { kind: d.kind });
    if (this.claims && this.claims.has(d.id)) return this.claimedAnswer(d, String(p.answer ?? '').trim(), this.viaOf(c)); // P396: 판이 만든 예약 카드는 판이 받는다(세션에 [결정] 글을 넣지 않는다)
    const s = this.b.sessions.get(d.sessionId);
    if (!s) throw apiError('closed', this.winT('win.sessionClosed'));
    const text = String(p.answer ?? '').trim();
    if (!text) throw apiError('bad_request', this.winT('win.noAnswer'));
    if (text.length > ASK_ANSWER_MAX) throw apiError('too_long', this.winT('win.answerLong', { n: text.length, max: ASK_ANSWER_MAX }));
    const via = this.viaOf(c);
    const tm = this.pickTiming(d, p, s); // P295: 보내는 때
    const r = this.store().endDecision(d.id, { state: 'answered', answer: text, via, at: this.now() });
    if (!r) throw apiError('already_closed', this.winT('win.alreadyClosed'));
    this.keepTiming(d.id, tm);
    this.laneHuman(s.sessionId); // P504
    this.store().setHeld(d.id, true); // P286: 모아 두고, 그 세션의 열린 카드가 없으면 곧바로 보낸다(P295: 모은 답에 now가 있을 때만)
    try { if (this.b.touch) this.b.touch(s); } catch {}
    this.b.store.addEvent(s.sessionId, 'decision_end', { id: d.id, state: 'answered', via, option: d.options.includes(text), auto: d.auto, timing: tm.timing, timingBy: tm.by, ...(d.kind !== 'decide' ? { kind: d.kind } : {}) });
    const f = this.settle(s.sessionId);
    this.changed();
    const waiting = f ? 0 : this.store().heldAnswers(s.sessionId).length;
    return { id: d.id, state: 'answered', deliveryId: f ? f.deliveryId : null, held: !f, undo: !f, waiting, riding: !f && !!this.ridingCounts()[s.sessionId], when: f ? null : this.whenOf(s.sessionId), timing: tm.timing, open: this.store().openDecisions(s.sessionId).length, card: this.store().getDecision(d.id) }; // P295: riding(다음 글에 실려 감). P429: undo = 아직 붙잡힌 답(되돌릴 수 있다)
  }
  // P396: 판이 만든 결정 카드(예약 놓침의 "지금 보낼까요?")를 판이 받는다. fn(답 | null = 무시·닫힘). 백엔드가 다시 뜨면 만든 쪽이 다시 건다
  claim(id, fn) { (this.claims ||= new Map()).set(Number(id), fn); }
  unclaim(id) { if (this.claims) this.claims.delete(Number(id)); }
  // 판이 만드는 결정 카드(그 세션의 카드 목록에 뜬다. 에이전트 상한에 세지 않는다) → 카드
  boardCard(sessionId, { question, options = [], why = null, cmds = [] } = {}) {
    const s = this.b.sessions.get(sessionId);
    const d = this.store().addDecision({ sessionId, name: s ? shownName(s) || s.name : null, question: clip(oneLine(question), ASK_QUESTION_MAX), options: options.slice(0, ASK_OPTIONS_MAX).map((o) => clip(oneLine(o), ASK_OPTION_MAX)), why: why ? clip(oneLine(why), ASK_WHY_MAX) : null, cmds, createdAt: this.now() }); // cmds: 글 그대로 보일 명령(send-when 3)
    this.b.store.addEvent(sessionId, 'decision_ask', { id: d.id, by: 'board' });
    if (s) this.push(s, d);
    this.changed();
    return d;
  }
  claimedAnswer(d, text, via) {
    if (!text) throw apiError('bad_request', this.winT('win.noAnswer'));
    if (!this.store().endDecision(d.id, { state: 'answered', answer: text, via, at: this.now() })) throw apiError('already_closed', this.winT('win.alreadyClosed'));
    const fn = this.claims.get(d.id); this.claims.delete(d.id);
    this.b.store.addEvent(d.sessionId, 'decision_end', { id: d.id, state: 'answered', via, option: (d.options || []).includes(text), claimed: true });
    try { fn(text, via); } catch (e) { this.b.log('decision claim error', e && e.stack); }
    this.changed();
    return { id: d.id, state: 'answered', claimed: true, deliveryId: null, held: false, waiting: 0, riding: false, open: this.store().openDecisions(d.sessionId).length, card: this.store().getDecision(d.id) };
  }
  // P429: 되돌리기(사람). 붙잡힌 답(세션에 아직 가지 않음)만 카드를 다시 열고 답을 버린다. 실려 갔거나 보낸 답은 not_held.
  //   held는 takeHeld(실어 보내기·곧바로 보내기)가 같은 차례 안에서 지우므로, 되돌린 답은 어느 길로도 보내지지 않는다(onDelivery의 다시 붙잡기도 answered만 본다)
  undo(p = {}, c = null) {
    const d = this.store().getDecision(p && p.id);
    if (!d) throw apiError('not_found', this.winT('win.notFound', { id: p && p.id }));
    const r = this.store().undoHeld(d.id);
    if (!r) throw Object.assign(apiError('not_held', this.winT('win.notHeld')), { state: d.state });
    if (r.timing === HOLD) this.store().setTiming(d.id, 'next');
    this.unlook(d);
    this.armSoon(d.sessionId); // card-replies: 기다림을 거두고, 남은 답이 있으면 (이제 카드가 다시 열렸으니 LIST_MS로) 다시 잰다
    this.b.store.addEvent(d.sessionId, 'decision_undo', { id: d.id, kind: d.kind, auto: d.auto, via: this.viaOf(c), ms: d.answeredAt ? this.now() - d.answeredAt : null });
    this.changed();
    this.scheduleWake();
    return { id: d.id, state: 'open', card: r };
  }
  // 무시: 세션에 아무것도 보내지 않는다
  ignore(p = {}, c = null) {
    const d = this.card(p.id);
    const via = this.viaOf(c);
    const r = this.store().endDecision(d.id, { state: 'ignored', via });
    { const fn = this.claims && this.claims.get(d.id); if (fn) { this.claims.delete(d.id); try { fn(null, via); } catch (e) { this.b.log('decision claim error', e && e.stack); } } } // P396
    this.b.store.addEvent(d.sessionId, 'decision_end', { id: d.id, state: 'ignored', via, auto: d.auto, kind: d.kind });
    const f = this.settle(d.sessionId);
    this.changed();
    this.scheduleWake();
    return { id: d.id, state: 'ignored', deliveryId: f ? f.deliveryId : null, card: r };
  }
  // P292: 끝난 카드를 (보낼 것이면) 모으고 마무리 → 응답
  finish(d, s, answer, send, extra = {}) {
    if (send) this.store().setHeld(d.id, true); // P295: 보내는 때는 부른 쪽이 이미 남겼다
    try { if (this.b.touch && s) this.b.touch(s); } catch {}
    const f = this.settle(d.sessionId);
    this.changed();
    this.scheduleWake();
    const waiting = f ? 0 : this.store().heldAnswers(d.sessionId).length;
    return { id: d.id, state: 'answered', kind: d.kind, answer, sent: send, deliveryId: f ? f.deliveryId : null, held: send && !f, undo: send && !f, waiting, riding: send && !f && !!this.ridingCounts()[d.sessionId], when: send && !f ? this.whenOf(d.sessionId) : null, open: this.activeOpen(d.sessionId).length, card: this.store().getDecision(d.id), ...extra };
  }
  // P292: 할 일(나중에 포함) 했음. 기록만, 에이전트가 --tell을 줬으면 답 모으기로 보낸다
  did(p = {}, c = null) {
    const d = this.card(p.id);
    if (d.kind !== 'do' && d.kind !== 'later') throw apiError('wrong_kind', this.winT('win.notDo'), { kind: d.kind });
    const s = this.b.sessions.get(d.sessionId);
    if (!s) throw apiError('closed', this.winT('win.sessionClosed'));
    const via = this.viaOf(c);
    const tm = d.tell ? this.pickTiming(d, p, s) : null; // P295
    if (!this.store().endDecision(d.id, { state: 'answered', answer: DID, via, at: this.now() })) throw apiError('already_closed', this.winT('win.cardClosed'));
    if (tm) this.keepTiming(d.id, tm);
    this.laneHuman(s.sessionId); // P504
    this.b.store.addEvent(s.sessionId, 'decision_end', { id: d.id, state: 'answered', via, auto: d.auto, kind: d.kind, tell: d.tell, ...(tm ? { timing: tm.timing, timingBy: tm.by } : {}) });
    return this.finish(d, s, DID, d.tell, tm ? { timing: tm.timing } : {});
  }
  // P292: 확인 결과(됐다/안 됐다 + 한 줄 메모). 늘 답 모으기로 보낸다
  checked(p = {}, c = null) {
    const d = this.card(p.id);
    if (d.kind !== 'check') throw apiError('wrong_kind', this.winT('win.notCheck'), { kind: d.kind });
    const s = this.b.sessions.get(d.sessionId);
    if (!s) throw apiError('closed', this.winT('win.sessionClosed'));
    if (typeof p.ok !== 'boolean') throw apiError('bad_request', this.winT('win.needOk'));
    const note = oneLine(p.note);
    if (note.length > TODO_NOTE_MAX) throw apiError('too_long', this.winT('win.noteLong', { n: note.length, max: TODO_NOTE_MAX }));
    const answer = `${p.ok ? CHECK_OK : CHECK_FAIL}${note ? `: ${note}` : ''}`;
    const via = this.viaOf(c);
    const tm = this.pickTiming(d, p, s); // P295
    if (!this.store().endDecision(d.id, { state: 'answered', answer, via, at: this.now() })) throw apiError('already_closed', this.winT('win.cardClosed'));
    this.keepTiming(d.id, tm);
    this.laneHuman(s.sessionId); // P504
    this.b.store.addEvent(s.sessionId, 'decision_end', { id: d.id, state: 'answered', via, auto: d.auto, kind: 'check', ok: p.ok, note: !!note, timing: tm.timing, timingBy: tm.by });
    return this.finish(d, s, answer, true, { timing: tm.timing });
  }
  // P292: 미루기(until: ms). 그때까지 숨긴다. 숨긴 카드는 답 모으기의 열린 카드가 아니라 남은 답을 곧바로 보낼 수 있다
  snooze(p = {}, c = null) {
    const d = this.card(p.id);
    const until = Number(p.until);
    const now = this.now();
    if (!Number.isFinite(until) || until <= now) throw apiError('bad_request', this.winT('win.snoozeWhen'));
    if (until - now > SNOOZE_MAX_MS) throw apiError('bad_request', this.winT('win.snoozeFar'));
    const r = this.store().setDefer(d.id, { wakeAt: Math.round(until), cond: null });
    this.b.store.addEvent(d.sessionId, 'decision_snooze', { id: d.id, kind: d.kind, auto: d.auto, ms: Math.round(until - now), via: this.viaOf(c) });
    const f = this.settle(d.sessionId);
    this.changed();
    this.scheduleWake();
    return { id: d.id, until: r.wakeAt, deliveryId: f ? f.deliveryId : null, card: { ...r, deferred: true } };
  }
  // P292: 꺼내기(나중 줄의 카드를 지금 목록으로)
  raise(p = {}, c = null) {
    const d = this.card(p.id);
    const r = this.store().setDefer(d.id, { wakeAt: null, cond: null });
    this.b.store.addEvent(d.sessionId, 'decision_raise', { id: d.id, kind: d.kind, via: this.viaOf(c) });
    this.changed();
    this.scheduleWake();
    return { id: d.id, card: { ...r, deferred: false } };
  }
  // P292: 때가 된 숨긴 카드를 띄운다(웹 푸시 한 번) → 띄운 수
  wakeDue() {
    const due = this.store().dueDecisions(this.now());
    for (const d of due) {
      this.store().setDefer(d.id, { wakeAt: null, cond: null });
      if (!d.auto && !d.guard && !(this.claims && this.claims.has(d.id)) && (d.ringAt != null || d.kind === 'later')) this.store().setRing(d.id, this.now()); // card-replies: 때가 된 에이전트 카드는 Windows 알림을 한 번(휴대폰 알림과 같은 때)
      this.b.store.addEvent(d.sessionId, 'decision_wake', { id: d.id, kind: d.kind });
      const s = this.b.sessions.get(d.sessionId);
      if (s) this.push(s, d, { wake: true });
    }
    if (due.length) this.changed();
    this.scheduleWake();
    return due.length;
  }
  scheduleWake() {
    if (this.wakeTimer) { clearTimeout(this.wakeTimer); this.wakeTimer = null; }
    const w = this.store() && this.store().nextWake ? this.store().nextWake() : null;
    if (w == null) return;
    const ms = Math.max(0, Math.min(w - this.now(), WAKE_TICK_MAX_MS));
    this.wakeTimer = setTimeout(() => { this.wakeTimer = null; try { this.wakeDue(); } catch (e) { this.b.log('decision wake error', e && e.stack); } }, ms + 50);
    if (this.wakeTimer.unref) this.wakeTimer.unref();
  }
  stop() {
    if (this.wakeTimer) clearTimeout(this.wakeTimer);
    this.wakeTimer = null;
    for (const m of [this.soon, this.autoWait]) { for (const t of m.values()) clearTimeout(t); m.clear(); }
    for (const sid of [...this.pending.keys()]) this.clearPending(sid);
  }
  // P286: 그 세션의 열린 카드가 모두 끝났고 모은 답이 있으면 한 글로 보낸다 → 보낸 것 | null
  // card-replies: 곧바로 보내지 않는 답도 세션이 쉬면 조금 모아 저절로 보낸다(armSoon). 일하는 중이면 붙잡아 둔다
  settle(sessionId, why = 'all') {
    const left = this.activeOpen(sessionId).some((d) => this.sends(d)); // P292: 숨긴 카드(나중)와 기록만 하는 할 일은 세지 않는다
    if (!left && this.store().heldAnswers(sessionId).some((d) => (d.timing || 'now') === 'now')) return this.flush(sessionId, why); // P295: 옛 답(timing 없음)은 now
    this.armSoon(sessionId, left);
    return null;
  }
  clearSoon(sid) { const t = this.soon.get(sid); if (t) { clearTimeout(t); this.soon.delete(sid); } return !!t; }
  // card-replies: 저절로 보낼 답이 있고(사람이 "다음 메시지와"를 고른 답뿐이면 아니다), 쉬고 있고, 대기열에 갈 글이 없는가(있으면 그 글에 실려 간다)
  canGo(sid) { return this.atRest(this.b.sessions.get(sid)) && !(this.b.queue && this.b.queue.pending(sid) > 0) && this.store().heldAnswers(sid).some((d) => d.timing !== HOLD); }
  // card-replies: 쉬는 세션의 모은 답을 마지막 답 뒤 조금 있다가 한 글로. 답할 때마다 다시 잰다 → 걸었는가
  armSoon(sid, left = this.activeOpen(sid).some((d) => this.sends(d))) {
    this.clearSoon(sid);
    if (!this.canGo(sid)) return false;
    const t = setTimeout(() => {
      this.soon.delete(sid);
      try { if (this.b.sessions.has(sid)) { if (this.canGo(sid)) this.flush(sid, 'idle'); this.changed(); } } catch (e) { this.b.log('decision idle send error', e && e.stack); }
    }, left ? this.listMs : this.groupMs);
    if (t.unref) t.unref();
    this.soon.set(sid, t);
    return true;
  }
  // 모은 답을 꺼낸다(보낸 것으로 친다) → { ids, text } | null
  // P429: earlier = 사람이 터미널에 친 글로 연 턴에 그 글 뒤로 실려 가는 답(ride_steer). 줄 끝에 먼저 고른 답이라고 적는다
  takeHeld(sessionId, { earlier = false } = {}) {
    const held = this.store().heldAnswers(sessionId);
    if (!held.length) return null;
    this.clearSoon(sessionId);
    for (const d of held) this.store().setHeld(d.id, false);
    const nNow = held.filter((d) => (d.timing || 'now') === 'now').length; // P295: 기록용(now·next 수)
    const lang = langFor(this.b, sessionId); // P420: 받는 세션의 언어
    const tail = earlier ? tx(lang, 'ride.earlier') : '';
    return { ids: held.map((d) => d.id), text: held.map((d) => answerText(d.question, d.answer, d.kind, lang) + tail).join('\n'), now: nNow, next: held.length - nNow }; // P292: 종류마다 머리
  }
  // 모은 답을 한 글로 보통 메시지(대기열)에 넣는다 → { deliveryId, ids } | null
  flush(sessionId, why = 'now') {
    const s = this.b.sessions.get(sessionId);
    if (!s) return null;
    const h = this.takeHeld(sessionId);
    if (!h) return null;
    const q = this.b.queue.enqueue(sessionId, h.text, { origin: { kind: 'human' } }); // B1 대기열 규칙 그대로(스티어링이 아니다)
    this.ride(q.deliveryId, h.ids); // P295: 실패·취소되면 다시 붙잡는다
    this.b.store.addEvent(sessionId, 'decision_flush', { ids: h.ids, deliveryId: q.deliveryId, why, now: h.now, next: h.next });
    return { deliveryId: q.deliveryId, ids: h.ids };
  }
  // 판 API decision.flush { sessionId }: 모은 답을 지금 보낸다(남은 열린 카드는 그대로)
  flushNow(p = {}) {
    const sid = p.sessionId || p.session;
    const s = sid ? this.b.sessions.get(sid) : null;
    if (!s) throw apiError('not_found', this.winT('win.noSession'));
    const f = this.flush(s.sessionId, 'now');
    if (!f) throw apiError('nothing_held', this.winT('win.nothingHeld'));
    this.changed();
    return { sessionId: s.sessionId, ...f };
  }
  handlers() {
    return {
      'decision.list': () => ({ cards: this.openAll(), held: this.heldCounts(), heldCards: this.heldCards(), riding: this.ridingCounts(), recent: this.recentTerminal() }), // P295: riding. P357: recent. P439: heldCards
      'decision.reopen': (p, c) => this.reopenHuman(p, c), // P357: 터미널에서 답함 → 다시 열기
      'decision.undo': (p, c) => this.undo(p, c), // P429: 붙잡힌 답 되돌리기(자리표의 되돌리기)
      'decision.flush': (p) => this.flushNow(p), // P286
      'decision.answer': (p, c) => this.answer(p, c),
      'decision.ignore': (p, c) => this.ignore(p, c),
      'decision.done': (p, c) => this.did(p, c), // P292: 할 일 했음
      'decision.check': (p, c) => this.checked(p, c), // P292: 확인 됐다/안 됐다
      'decision.snooze': (p, c) => this.snooze(p, c), // P292: 미루기
      'decision.raise': (p, c) => this.raise(p, c), // P292: 나중에서 꺼내기
    };
  }

  // ---------- 닫기 ----------
  // 사람이 카드를 거치지 않고 그 세션에 직접 글을 보냈다(where: bar | pane | terminal) → 곧바로(규칙으로) 닫은 카드 수.
  //   text: 그 글(null = 판이 모름: hook 없는 종류의 터미널 Enter). deliveryId: 판이 보낸 글이면 그 전달(들어간 뒤의 턴 끝을 본다)
  // 그 글이 답인 카드만 닫는다(머리 주석, card-answer.mjs). 규칙으로 뻔한 답은 여기서, 나머지는 봇이 뒤에서 보고(judgeText) 턴이 끝나면 한 번 더 본다(lookAgain).
  // 명령(/…, !…)은 답이 아니다. 기록: 닫음 decision_end { …, judged: [{ id, by: rule | bot | after, verdict, why }] }, 남김 decision_kept { where, judged } (글은 남기지 않는다).
  //   글로 닫지 않는 카드(손 실행 등)와 갓 만든 카드를 남긴 것은 전처럼 decision_kept { hand, fresh, where }다.
  onHuman(sessionId, where = 'session', { text = null, deliveryId = null } = {}) {
    this.dropAuto(sessionId, 'human'); // card-replies: 사람이 이미 글을 썼다
    try { if (this.b.laneDrive) this.b.laneDrive.onHuman(sessionId); } catch (e) { this.b.log('lane drive human error', e && e.stack); } // P501: 사람 입력이면 연속 깨운 수 0, 그 관리자의 멈춤 풀기
    try { if (this.b.doneClose) this.b.doneClose.onHuman(sessionId); } catch (e) { this.b.log('done close human error', e && e.stack); } // done-autoclose: 사람이 말을 건 끝난 워커는 닫지 않는다
    try { if (this.b.docs && this.b.docs.onHuman) this.b.docs.onHuman(sessionId, where); } catch (e) { this.b.log('docs human error', e && e.stack); } // lead-canon B2: 사람 턴을 BRIEF 밀림에 센다
    const q = deliveryId && text != null && this.b.queue && this.b.queue.items ? this.b.queue.items.get(deliveryId) : null;
    const closed = this.readText(sessionId, where, { text, deliveryId, front: q && String(q.text).endsWith(text) ? String(q.text).slice(0, String(q.text).length - text.length) : '' });
    // P295: 명령 바·휴대폰 글(bar)이면 모은 답은 그 글에 실려 간다(보통 글은 넣을 때 takeHeld, 스티어링 글은 보낼 때 attachFront). 따로 보내지 않는다.
    //   터미널에 직접 친 글(terminal)로 턴이 열렸으면 지금 턴에 넣을 수 있는 세션만 스티어링(rideOnly)으로 그 턴에 넣고, 못 넣으면 다음 판 전달을 기다린다
    const f = where === 'terminal' ? this.rideSteer(sessionId) : null;
    if (f || closed.length) this.changed();
    return closed.length;
  }
  // 글을 열린 카드들과 견준다 → 규칙으로 곧바로 닫은 카드 ID들. front: 그 전달에서 사람 글 앞에 실은 모은 답
  readText(sessionId, where, { text = null, deliveryId = null, front = '' } = {}) {
    const at = this.now();
    const active = this.activeOpen(sessionId);
    const cmd = text != null && sendsBare({ origin: 'human', text });
    const seen = cmd ? [] : active.filter((d) => this.textCloses(d));
    const old = seen.filter((d) => at - d.createdAt >= AUTO_FRESH_MS);
    const rule = ruleAnswers(text, active.filter((d) => d.kind !== 'guard'), { can: (d) => old.includes(d), current: this.askedLast(sessionId) });
    const closed = this.closeByText(sessionId, old.filter((d) => rule.has(d.id) && rule.get(d.id).verdict === 'answered').map((d) => ({ d, why: rule.get(d.id).why, verdict: 'answered', close: 'answered' })), { where, by: 'rule', at });
    const left = old.filter((d) => !closed.includes(d.id));
    const hand = active.filter((d) => !d.auto && !old.includes(d)).map((d) => d.id);
    const fresh = active.filter((d) => d.auto && !old.includes(d) && this.textCloses(d)).map((d) => d.id);
    if (hand.length || fresh.length) this.b.store.addEvent(sessionId, 'decision_kept', { hand, fresh, where });
    const watch = seen.filter((d) => !closed.includes(d.id));
    if (!cmd) this.keepOpen(sessionId, active.filter((d) => !closed.includes(d.id) && (d.auto ? d.kind !== 'guard' : d.kind === 'decide' || d.kind === 'check')).map((d) => d.id));
    if (watch.length || (closed.length && deliveryId)) {
      const s = this.b.sessions && this.b.sessions.get ? this.b.sessions.get(sessionId) : null;
      // hook 없는 AGY 터미널 직접 입력: Enter 시점에는 text가 null이고 AGY SQLite(steps.step_type=14)에 아직 기록 전일 수 있다.
      // Enter 직전 마지막 step idx를 스냅샷해 두고(중복 판정 방지용 agyJudgedIdx와 큰 쪽), judgeText/lookAgain에서 새 사용자 메시지를 읽어 판정한다.
      let agyWait = null;
      if (text == null && where === 'terminal' && s && s.kind === 'agy') {
        if (s._modelFind && !s._modelFind.file) s._modelFind = null; // 갓 뜬 AGY 세션의 null 캐시(30초)를 비워 새 DB를 찾게 한다
        const file = this.agyFileOf(s);
        const curIdx = this.agyStepIdx(s, file);
        const prev = this.agyJudgedIdx.get(sessionId);
        // /clear·/new 등으로 AGY 대화 DB가 바뀌었거나 새 DB의 idx가 앞선 상한보다 작아졌으면 옛 상한을 버린다
        const prevIdx = prev && prev.file === file && (curIdx == null || curIdx >= prev.idx) ? prev.idx : -1;
        agyWait = { file, afterIdx: Math.max(curIdx ?? -1, prevIdx), enteredAt: at };
      }
      const e = { text, where, ids: new Set(watch.map((d) => d.id)), closed: new Set(closed), deliveryId, front, in: !deliveryId, after: false, done: null, ...(agyWait ? { agyWait } : {}) };
      const list = [...(this.looks.get(sessionId) || []), e];
      while (list.length > LOOKS_MAX) { const i = list.findIndex((x) => x.in || !x.closed.size); if (i < 0) break; list.splice(i, 1); } // 카드를 닫았고 아직 가지 않은 글은 버리지 않는다(거두면 다시 연다)
      this.looks.set(sessionId, list);
      const told = left.filter((d) => rule.has(d.id)); // 다른 카드의 보기를 그대로 쓴 글: 봇에 묻지 않는다
      if (told.length) this.keptByText(sessionId, told.map((d) => ({ d, ...rule.get(d.id) })), { where, by: 'rule' });
      const ask = left.filter((d) => !rule.has(d.id));
      e.done = ask.length ? this.judgeText(sessionId, e, ask) : Promise.resolve();
    }
    return closed;
  }
  // AGY 세션의 현재 대화 DB 경로(원격이거나 없으면 null)
  agyFileOf(s) { try { return this.b.agyFileOf ? this.b.agyFileOf(s) : null; } catch { return null; } }
  // AGY 세션의 현재 마지막 steps.idx(DB가 없거나 원격이면 null)
  agyStepIdx(s, file = this.agyFileOf(s)) {
    if (this.readAgyUser) return this.readAgyUser(s, { lastOnly: true });
    try { return file ? agyLastStep(file) : null; } catch { return null; }
  }
  // 이미 판정에 쓴 AGY step idx 상한을 대화 DB 파일과 함께 기억한다
  noteAgyJudged(sid, file, idx) {
    const prev = this.agyJudgedIdx.get(sid);
    const next = prev && prev.file === file ? Math.max(prev.idx, idx) : idx;
    this.agyJudgedIdx.set(sid, { file: file || null, idx: next });
  }
  // AGY 대화 기록에서 afterIdx 뒤에 새로 기록된 사람 글을 한 번 읽는다 → { file, idx, text } | null
  readAgyUserNow(sid, wait) {
    const s = this.b.sessions && this.b.sessions.get ? this.b.sessions.get(sid) : null;
    if (!s || s.kind !== 'agy') return null;
    if (s._modelFind && !s._modelFind.file) s._modelFind = null;
    const file = this.agyFileOf(s);
    const sameFile = file === (wait.file ?? null);
    const prev = this.agyJudgedIdx.get(sid);
    const prevIdx = prev && prev.file === file ? prev.idx : -1;
    const afterIdx = sameFile ? Math.max(wait.afterIdx ?? -1, prevIdx) : prevIdx;
    const sinceAt = afterIdx < 0 && wait.enteredAt ? wait.enteredAt - 5000 : 0;
    try {
      const got = this.readAgyUser
        ? this.readAgyUser(s, { afterIdx, sinceAt })
        : (file ? agyLatestUserMsg(file, { afterIdx, sinceAt }) : null);
      if (!got || !got.text) return null;
      return humanPrompt(got.text) ? { file, idx: Number(got.idx ?? afterIdx + 1), text: String(got.text) } : null;
    } catch { return null; }
  }
  // hook 없는 AGY 터미널 입력 직후 SQLite에 새 사용자 글이 쓰이길 짧게 기다려 읽는다
  async waitAgyUserText(sid, wait, want) {
    const first = this.readAgyUserNow(sid, wait);
    if (first) return first;
    for (const ms of this.agyReadDelays || []) {
      if (!want() || !this.b.sessions.has(sid)) return null;
      await new Promise((res) => setTimeout(res, ms));
      if (!want() || !this.b.sessions.has(sid)) return null;
      const got = this.readAgyUserNow(sid, wait);
      if (got) return got;
    }
    return null;
  }
  // 짧은 말("네", "2번")이 가리키는 카드인가: 마지막으로 끝난 턴 뒤에 만들었고, 그 턴의 답이 다른 것을 묻고 끝나지 않았다(카드 말고 "그 전에 커밋할까요?"에 한 대답일 수 있다)
  askedLast(sid) {
    const from = this.lastTurn.get(sid); const s = this.b.sessions.get(sid);
    if (from == null || !s) return () => false;
    let asks = []; try { asks = findAsks(String((s.rt && s.rt.lastAnswer) || ''), { lang: boardLang(this.b) }); } catch {}
    return (d) => d.createdAt >= from && asks.every((q) => sameAsk(d, q));
  }
  // 사람 글로 닫을 수 있는 카드인가: 자동 카드와 손 결정·확인 카드. 판이 답을 받는 카드(claims)는 판이 답을 듣지 못하니 아니다
  textCloses(d) { return !(this.claims && this.claims.has(d.id)) && (d.auto ? d.kind !== 'guard' : d.kind === 'decide' || d.kind === 'check'); }
  // 다시 연 카드는 앞 글로 다시 닫지 않는다
  unlook(d) { for (const e of this.looks.get(d.sessionId) || []) { e.ids.delete(d.id); e.closed.delete(d.id); } }
  // 사람 글이 왔지만 답을 받지 못해 남은 카드를 적는다(unanswered)
  keepOpen(sid, ids) {
    const open = new Set(this.store().openDecisions(sid).map((d) => d.id));
    const s = new Set([...(this.unanswered.get(sid) || [])].filter((id) => open.has(id)).concat(ids));
    if (s.size) this.unanswered.set(sid, s); else this.unanswered.delete(sid);
  }
  // 사람 글이 답한 카드를 끝낸다 → 닫은 카드 ID들. hits: [{ d, verdict, why, close: answered | closed }]
  closeByText(sid, hits, { where, by, at = this.now() }) {
    const out = [];
    for (const auto of [false, true]) for (const state of ['answered', 'closed']) {
      const via = auto ? 'session' : where;
      const done = hits.filter((h) => !!h.d.auto === auto && h.close === state && this.store().endDecision(h.d.id, { state, via, at }));
      if (!done.length) continue;
      const ids = done.map((h) => h.d.id);
      this.b.store.addEvent(sid, 'decision_end', { ids, ...(auto ? { autoIds: ids } : {}), state, via, ...(auto ? { where } : {}), kinds: done.map((h) => h.d.kind), judged: done.map((h) => ({ id: h.d.id, by, verdict: h.verdict, why: h.why })) });
      out.push(...ids);
    }
    return out;
  }
  keptByText(sid, rows, { where, by }) { if (rows.length) this.b.store.addEvent(sid, 'decision_kept', { where, judged: rows.map((x) => ({ id: x.d.id, by, verdict: x.verdict, why: x.why })) }); }
  // 봇에 묻는다 → [{ d, verdict, why, close }] (늘 풀린다. 못 물었거나 이상한 답이면 모두 unsure)
  async askJudge(sid, stage, cards, data, wanted) {
    const fail = (why) => cards.map((d) => ({ d, verdict: 'unsure', why, close: null }));
    const tidy = this.b.todoTidy;
    if (!tidy || typeof tidy.judge !== 'function' || !tidy.on()) return fail('off');
    try {
      const r = await tidy.judge({ prompt: judgePrompt(stage, { cards, ...data }), system: JUDGE_SYSTEM, wanted });
      const p = r.fallback ? { error: r.fallback } : parseJudge(stage, r.raw, { n: cards.length, text: data.text, answer: data.answer });
      if (!r.skipped && this.b.sessions.has(sid)) this.b.store.addEvent(sid, 'decision_judge', { stage, cards: cards.length, harness: r.harness || null, model: r.model || null, ms: r.ms ?? null, fallback: p.error || null, tokensIn: r.tokensIn ?? null, tokensOut: r.tokensOut ?? null, costUsd: r.costUsd ?? null });
      return p.error ? fail(p.error) : cards.map((d, i) => ({ d, ...p.list[i] }));
    } catch (e) { this.b.log('decision judge error', e && e.stack); return fail('error'); }
  }
  // 봇의 판정을 카드에 옮긴다. whereOf(카드 ID) → 그 카드를 본 글의 자리. 그사이 끝났거나 미뤘거나 다시 연 카드는 건드리지 않는다
  applyJudge(sid, rows, by, whereOf) {
    if (!this.b.sessions.has(sid)) return [];
    const open = new Set(this.activeOpen(sid).map((d) => d.id));
    const live = rows.filter((x) => open.has(x.d.id) && whereOf(x.d.id));
    const closed = [];
    for (const where of new Set(live.map((x) => whereOf(x.d.id)))) {
      const mine = live.filter((x) => whereOf(x.d.id) === where);
      closed.push(...this.closeByText(sid, mine.filter((x) => x.close), { where, by }));
      this.keptByText(sid, mine.filter((x) => !closed.includes(x.d.id)), { where, by });
    }
    if (closed.length) { this.settle(sid); this.changed(); } // 남은 카드를 기다리던 모은 답이 있으면 이제 간다(--done과 같다)
    return closed;
  }
  // 사람 글이 온 때: 그 글만으로 본다
  async judgeText(sid, e, cards) {
    const s = this.b.sessions.get(sid);
    const before = s && s.rt ? s.rt.lastAnswer || null : null;
    const want = () => this.activeOpen(sid).some((d) => e.ids.has(d.id));
    // hook 없는 AGY 터미널 직접 입력: SQLite에서 직전 사용자 글을 읽어 규칙(1단계) → 봇(2단계) 순으로 판정한다
    if ((e.text == null || !String(e.text).trim()) && e.agyWait) {
      const got = await this.waitAgyUserText(sid, e.agyWait, want);
      if (got) {
        this.noteAgyJudged(sid, got.file, got.idx);
        // /clear 같은 슬래시 명령은 카드 답이 아니다(턴 끝 lookAgain에서도 건너뛴다)
        if (sendsBare({ origin: 'human', text: got.text })) { e.ids.clear(); return; }
        e.text = got.text;
        const openAll = this.activeOpen(sid);
        const live = openAll.filter((d) => e.ids.has(d.id) && cards.some((c) => c.id === d.id));
        if (!live.length) return;
        const liveIds = new Set(live.map((d) => d.id));
        const rule = ruleAnswers(e.text, openAll.filter((d) => d.kind !== 'guard'), { can: (d) => liveIds.has(d.id), current: this.askedLast(sid) });
        const ruleHits = live.filter((d) => rule.has(d.id) && rule.get(d.id).verdict === 'answered').map((d) => ({ d, why: rule.get(d.id).why, verdict: 'answered', close: 'answered' }));
        const ruleClosed = ruleHits.length ? this.closeByText(sid, ruleHits, { where: e.where, by: 'rule' }) : [];
        for (const id of ruleClosed) { e.ids.delete(id); e.closed.add(id); }
        if (ruleClosed.length) { this.settle(sid); this.changed(); }
        const told = live.filter((d) => !ruleClosed.includes(d.id) && rule.has(d.id));
        if (told.length) this.keptByText(sid, told.map((d) => ({ d, ...rule.get(d.id) })), { where: e.where, by: 'rule' });
        cards = live.filter((d) => !ruleClosed.includes(d.id) && !rule.has(d.id));
        if (!cards.length) return;
      }
    }
    const rows = e.text == null || !String(e.text).trim() ? cards.map((d) => ({ d, verdict: 'unsure', why: 'no_text', close: null })) : await this.askJudge(sid, 'text', cards, { before, text: e.text }, want);
    try { for (const id of this.applyJudge(sid, rows, 'bot', (id) => (e.ids.has(id) ? e.where : null))) { e.ids.delete(id); e.closed.add(id); } } catch (err) { this.b.log('decision judge apply error', err && err.stack); }
  }
  // 그 글이 연 턴이 끝났다: 세션의 답과 함께 한 번 더. looks = 이 턴에 들어간 사람 글들
  async lookAgain(sid, looks, answer) {
    try {
      await Promise.all(looks.map((e) => e.done));
      // AGY 터미널 입력이 judgeText 대기 시간 뒤에야 DB에 쓰였을 때를 대비해 턴 끝에서 한 번 더 읽는다
      for (const e of looks) {
        if ((e.text == null || !String(e.text).trim()) && e.agyWait) {
          const got = this.readAgyUserNow(sid, e.agyWait);
          if (got) {
            this.noteAgyJudged(sid, got.file, got.idx);
            if (sendsBare({ origin: 'human', text: got.text })) { e.ids.clear(); continue; }
            e.text = got.text;
          }
        }
      }
      const newer = (id) => (this.looks.get(sid) || []).some((e) => !looks.includes(e) && e.ids.has(id)); // 그사이 사람이 또 썼다: 그 글의 턴 끝이 본다
      const whereOf = (id) => { const e = newer(id) ? null : looks.findLast((x) => x.ids.has(id)); return e ? e.where : null; };
      const open = () => this.activeOpen(sid).filter((d) => this.textCloses(d) && whereOf(d.id));
      const cards = open();
      if (!cards.length || !this.b.sessions.has(sid)) return;
      const text = looks.map((e) => e.text).filter(Boolean).join('\n\n') || null;
      this.applyJudge(sid, await this.askJudge(sid, 'after', cards, { text, answer }, () => open().length > 0), 'after', whereOf);
    } catch (e) { this.b.log('decision look again error', e && e.stack); }
    finally { this.dropLooks(sid, looks); }
  }
  dropLooks(sid, gone) { const left = (this.looks.get(sid) || []).filter((e) => !gone.includes(e)); if (left.length) this.looks.set(sid, left); else this.looks.delete(sid); }
  // 사람 글의 전달이 끝났다: 들어갔으면 이제부터의 턴 끝이 그 글의 턴이다. 못 갔거나 거뒀으면 답도 가지 않았으니 그 글로 닫은 카드를 다시 연다
  onLookDelivery(ev) {
    const e = (this.looks.get(ev.sessionId) || []).find((x) => x.deliveryId && x.deliveryId === ev.deliveryId);
    if (!e) return;
    if (ev.status === 'confirmed' || ev.status === 'unconfirmed') { e.in = true; if (!e.ids.size) this.dropLooks(ev.sessionId, [e]); return; }
    if (ev.status === 'failed' || ev.status === 'cancelled') this.takeBackLook(ev.sessionId, e, 'undelivered');
  }
  // 그 글로 한 판정을 거둔다: 닫은 카드를 다시 열고, 아직 묻는 중인 판정도 버린다
  takeBackLook(sid, e, by) {
    this.dropLooks(sid, [e]);
    e.ids.clear();
    for (const id of [...e.closed]) { const d = this.store().getDecision(id); if (d && d.state !== 'open' && ['session', e.where].includes(d.via)) this.reopenCard(d, by); }
  }
  // 사람이 대기 중인 글을 고쳤다(delivery.update): 옛 글은 세션에 가지 않으니 판정을 거두고 고친 글로 다시 본다. 앞에 실은 모은 답(front)은 사람 글이 아니라 뺀다
  onLookEdited(ev) {
    const e = (this.looks.get(ev.sessionId) || []).find((x) => x.deliveryId && x.deliveryId === ev.deliveryId);
    const q = e && !e.in && this.b.queue && this.b.queue.items ? this.b.queue.items.get(ev.deliveryId) : null;
    if (!q || !this.b.sessions.has(ev.sessionId)) return;
    this.takeBackLook(ev.sessionId, e, 'edited');
    const full = String(q.text || '');
    if (this.readText(ev.sessionId, e.where, { text: e.front && full.startsWith(e.front) ? full.slice(e.front.length) : full, deliveryId: ev.deliveryId, front: e.front }).length) this.changed();
  }
  // P295: 모은 답을 지금 턴에 스티어링으로 넣는다(rideOnly: 못 넣고 턴이 끝나면 취소되고 다시 붙잡는다) → { deliveryId, ids } | null
  rideSteer(sessionId) {
    const s = this.b.sessions.get(sessionId);
    if (!s || !this.store().heldAnswers(sessionId).length) return null;
    let hooked = true; try { hooked = this.b.hooked ? this.b.hooked(s) : true; } catch {}
    if (steerBlock(s, hooked)) return null; // 일하는 중 입력을 받지 않는 세션: 다음 판 전달을 기다린다
    const h = this.takeHeld(sessionId, { earlier: true }); // P429: 사람 글 뒤에 들어가니 먼저 고른 답이라고 적는다(#964: 반려 뒤에 온 "A안 유지"를 새 결정으로 읽음)
    if (!h) return null;
    const q = this.b.queue.enqueue(sessionId, h.text, { typeNow: true, aside: true, rideOnly: true, noFront: true, origin: { kind: 'human' } }); // noFront: 이 글이 곧 모은 답이다(판 DB에도 남아 다시 뜬 판이 앞에 붙이지 않는다)
    this.ride(q.deliveryId, h.ids);
    this.b.store.addEvent(sessionId, 'decision_flush', { ids: h.ids, deliveryId: q.deliveryId, why: 'ride_steer', now: h.now, next: h.next });
    return { deliveryId: q.deliveryId, ids: h.ids };
  }
  // P295: 전달 대기열이 그 세션에 글을 처음 보내기 직전(delivery.mjs _deliver). 붙잡은 답이 있으면 그 글 앞에 붙일 글 | null
  attachFront(d) {
    if (!d || !this.b.sessions.has(d.sessionId)) return null;
    // fix-delivery B10(api-entry): 바깥 입구 글은 사람 글이 아니다. 모아 둔 결정 답과 레인 알림은 싣지 않고 다음 사람·판 전달을 기다린다(판 명령·문서 시작 알림은 그대로)
    const entry = d.origin === 'entry';
    // P317: 판 명령이 늘었다는 한 줄(verbs-notice.mjs)은 맨 앞에
    let vn = null; try { vn = this.b.briefNotices ? this.b.briefNotices.attach(d.sessionId, d.deliveryId) : null; } catch (e) { this.b.log('verbs notice error', e && e.stack); }
    // P346: 문서 시작 알림 한 줄(doc-watch.mjs, 워크스페이스마다 한 번)은 판 명령 알림 다음
    let ds = null; try { ds = this.b.docs && this.b.docs.attachFront ? this.b.docs.attachFront(d.sessionId, d.deliveryId) : null; } catch (e) { this.b.log('doc start error', e && e.stack); }
    if (ds) vn = vn ? vn + '\n' + ds : ds;
    let ln = null; try { ln = !entry && this.b.lander && this.b.lander.attachFront ? this.b.lander.attachFront(d.sessionId, d.deliveryId) : null; } catch (e) { this.b.log('land note error', e && e.stack); } // 치운 워크트리의 무시 파일을 옮긴 자리(land.mjs)
    if (ln) vn = vn ? vn + '\n' + ln : ln;
    const front = (t) => (vn && t ? vn + '\n' + t : vn || t || null);
    // P306: 사람이 바꾼 목표 레인 알림(plan-notify.mjs)도 같은 자리에 싣는다(결정 답 뒤)
    let pn = null; try { pn = !entry && this.b.planNotes ? this.b.planNotes.attach(d.sessionId, d.deliveryId, 'ride') : null; } catch {}
    const h = entry ? null : this.takeHeld(d.sessionId);
    if (!h) return front(pn);
    this.ride(d.deliveryId, [...(this.rides.get(d.deliveryId) || []), ...h.ids]);
    this.b.store.addEvent(d.sessionId, 'decision_flush', { ids: h.ids, deliveryId: d.deliveryId, why: 'ride', now: h.now, next: h.next, origin: d.origin || null, steer: !!d.typeNow });
    this.b.log(`decision ride ${this.nameOf(d.sessionId)} ${d.deliveryId}: ${h.ids.length} answer(s) in front (${d.origin || 'board'}${d.typeNow ? ', steer' : ''})`);
    this.changed();
    return front(pn ? h.text + '\n' + pn : h.text);
  }
  // P295: 답을 실은 전달이 끝났다. 실패·취소면 답을 다시 붙잡는다(다음 글에 실려 가거나 사람이 지금 보내기)
  onDelivery(e) {
    if (!e) return;
    this.onLookDelivery(e);
    // send-when 1: 명령에는 답을 싣지 않고 명령은 대개 턴을 열지 않는다. 그 명령이 끝난 뒤에도 답이 묶여 남지 않게 다시 건다
    const bareDone = e.status === 'confirmed' && !this.rides.has(e.deliveryId) && sendsBare(this.b.store.getDelivery(e.deliveryId));
    if (!this.rides.has(e.deliveryId)) { if ((bareDone || ['failed', 'cancelled', 'unconfirmed'].includes(e.status)) && !this.soon.has(e.sessionId) && this.b.sessions.has(e.sessionId) && this.armSoon(e.sessionId)) this.changed(); return; } // card-replies: 답을 싣고 갈 줄 알았던 대기 글이 사라졌다
    if (e.status === 'confirmed' || e.status === 'unconfirmed') { this.rides.delete(e.deliveryId); return; }
    if (e.status !== 'failed' && e.status !== 'cancelled') return;
    const ids = this.rides.get(e.deliveryId); this.rides.delete(e.deliveryId);
    if (!this.b.sessions.has(e.sessionId)) return;
    const back = [];
    for (const id of ids) { const d = this.store().getDecision(id); if (d && d.state === 'answered' && !d.held) { this.store().setHeld(id, true); back.push(id); } }
    if (!back.length) return;
    this.b.store.addEvent(e.sessionId, 'decision_ride_back', { ids: back, deliveryId: e.deliveryId, status: e.status, reason: e.reason || null });
    // card-replies: 실패했거나 사람이 취소한 글의 답은 저절로 다시 보내지 않는다(전처럼 다음 글이나 "지금 보내기"). 못 넣고 턴이 끝난 것(ride_missed) 등은 쉬면 보낸다
    if (e.status === 'failed' || e.reason === 'user') for (const id of back) this.store().setTiming(id, HOLD); else this.armSoon(e.sessionId);
    this.changed();
  }
  // 세션이 닫히거나 보관됐다
  onClosed(s) {
    this.clearSoon(s.sessionId); this.dropAuto(s.sessionId); this.clearPending(s.sessionId);
    for (const m of [this.looks, this.unanswered, this.lastTurn, this.agyJudgedIdx, this.prev, this.askSeen]) m.delete(s.sessionId);
    const held = this.store().heldAnswers(s.sessionId);
    if (held.length) { for (const d of held) this.store().setHeld(d.id, false); this.b.store.addEvent(s.sessionId, 'decision_flush', { ids: held.map((d) => d.id), deliveryId: null, why: 'closed' }); this.changed(); } // P286: 닫힌 세션에는 보내지 않는다
    const open = this.store().openDecisions(s.sessionId);
    if (!open.length) return 0;
    for (const d of open) {
      this.store().endDecision(d.id, { state: 'closed', via: 'closed' });
      const fn = this.claims && this.claims.get(d.id);
      if (fn) { this.claims.delete(d.id); try { fn(null, 'closed'); } catch (e) { this.b.log('decision claim error', e && e.stack); } }
    }
    this.b.store.addEvent(s.sessionId, 'decision_end', { ids: open.map((d) => d.id), autoIds: open.filter((d) => d.auto).map((d) => d.id), state: 'closed', via: 'closed' });
    this.changed();
    this.scheduleWake();
    return open.length;
  }

  // ---------- P286: 판 자동 카드 ----------
  autoOn() {
    if (this.autoSetting) return !!this.autoSetting();
    try { const f = this.b.features; if (f && f.settings) return f.settings.get().autoDecisions !== false; } catch {}
    return true;
  }
  // 자동 카드를 만들 수 없는 까닭 → null | shell | sub(일 상위가 있음) | entry(바깥 입구가 글을 넣은 세션: 그 바깥 프로그램이 일 상위 노릇을 한다)
  autoSkipWhy(s) {
    if (!s || (s.kind || 'claude') === 'shell') return 'shell';
    if (this.workParent(s)) return 'sub';
    if (this.entryVia(s)) return 'entry';
    return null;
  }
  // 자동 카드를 만들 수 있는 세션인가: 셸이 아니고, 일 상위가 없고, 바깥 입구가 다루지 않는다
  autoEligible(s) { return !this.autoSkipWhy(s); }
  // 이 세션에 글을 넣은, 아직 있는 바깥 입구(끈 입구 포함, 지운 입구는 아님) | null
  entryVia(s) { try { const en = this.b.entries; return en && typeof en.viaOf === 'function' ? en.viaOf(s.sessionId) : null; } catch { return null; } }
  // 상태가 바뀔 때(bus 'session'). working → ready만 턴 끝으로 본다(오류·응답 필요·압축만 한 턴은 아니다)
  onSession(s, sum) {
    if ((s.kind || 'claude') === 'shell') return;
    const sid = s.sessionId;
    try { this.onAsk(s); } catch (e) { this.b.log('decision ask dup error', e && e.stack); } // P385
    const prev = this.prev.get(sid);
    this.prev.set(sid, sum.state);
    // P295·card-replies: 쉼과 일함이 바뀌면 답이 가는 때(바로 | 턴이 끝나면)와 붙잡힌 답의 때가 바뀐다. 쉬게 됐는데 붙잡은 답이 남았으면 보낸다
    if (prev !== sum.state) {
      const rest = REST.has(sum.state);
      const held = this.store().heldAnswers(sid);
      if (!rest) this.clearSoon(sid); // 다른 글로 턴이 열렸다: 답은 그 글에 실렸거나 턴 끝을 기다린다
      // 잠든 세션을 상태 바뀜만으로 깨우지는 않는다. 판이 다시 떠서 기다림을 잃은 갓 한 답(BOOT_FRESH_MS 안)만 다시 건다
      const armed = rest && held.length > 0 && !this.soon.has(sid) && (sum.state !== 'sleeping' || (!prev && this.now() - Math.max(...held.map((d) => d.answeredAt || 0)) < BOOT_FRESH_MS)) && this.armSoon(sid);
      if (armed || (prev && REST.has(prev) !== rest && (held.length || this.activeOpen(sid).some((d) => this.sends(d))))) this.changed();
    }
    if (sum.state === 'working') { this.dropAuto(sid, 'turn'); this.lastTurn.delete(sid); } // card-replies: 새 턴. 일하는 중이거나 오류로 끝난 턴 뒤의 "멈춰"·"계속해"는 앞 턴의 카드에 한 말이 아니다(askedLast)
    if (prev !== 'working' || sum.state !== 'ready') return;
    if (sum.work && sum.work.turnless && sum.work.endedAt === s.rt.term.at) return; // P173: 압축만 하고 끝났다
    this.turnEnded(s);
  }
  turnEnded(s) {
    const rt = s.rt; const sid = s.sessionId;
    const since = (rt.turn && rt.turn.startedAt) || (rt.lastWork && rt.lastWork.since) || 0;
    if (since) this.lastTurn.set(sid, since); else this.lastTurn.delete(sid);
    const had = [...(this.looks.get(sid) || [])]; // 화면 답을 기다리는 사이 온 글은 다음 턴의 것이다
    const ripe = () => (this.looks.get(sid) || []).filter((e) => had.includes(e) && e.in && !e.after); // 이 턴에 들어간 사람 글들
    const skip = this.autoSkipWhy(s);
    const auto = this.autoOn() && (!skip || skip === 'entry'); // 셸·하위 세션은 자동 카드의 턴 끝을 보지 않는다. 바깥 입구 세션은 답이 있는 턴 끝에 decision_skip entry만 남긴다
    if (!auto && !had.length) return;
    const run = () => {
      this.clearPending(sid);
      if (!this.b.sessions.has(sid)) return;
      if (!since || (rt.lastAnswerAt || 0) < since) return; // 이 턴의 답이 없다
      const looks = ripe();
      if (!looks.length) return next();
      const open = this.activeOpen(sid);
      const tidy = this.b.todoTidy;
      if (!looks.some((e) => open.some((d) => e.ids.has(d.id))) || !tidy || typeof tidy.judge !== 'function' || !tidy.on()) { this.dropLooks(sid, looks); return next(); } // 볼 카드가 없거나 봇이 꺼졌다
      // 열린 카드가 정리된 뒤에 이 턴의 자동 카드를 정한다(정리될 손 카드가 새 질문의 카드를 막지 않게)
      for (const e of looks) e.after = true;
      const at = rt.lastAnswerAt || 0;
      this.whileTidying(sid, this.lookAgain(sid, looks, rt.lastAnswer)).then(() => { if (this.b.sessions.get(sid) === s && (rt.lastAnswerAt || 0) === at && this.prev.get(sid) !== 'working') next(); }).catch((e) => this.b.log('decision look again error', e && e.stack));
    };
    const next = () => {
      if (!auto || !this.autoOn()) return;
      if (this.autoSkipWhy(s) === 'entry') { this.skipped(sid, 'entry', { turn: true }); return; } // 바깥 입구 세션: 할 일 정리 봇에 묻지 않고 규칙 카드도 만들지 않는다(스스로 남긴 카드·응답 필요·폭주 카드는 그대로)
      this.autoLater(s, rt.lastAnswer, since); // card-replies: 3분 뒤에
    };
    if (!this.b.hooked(s) && (rt.lastAnswerAt || 0) < since) {
      // hook이 없는 종류: 판이 화면에서 답을 고를 때까지 기다린다(peer-news.mjs와 같다)
      this.clearPending(sid);
      const on = (x) => { if (x === s) run(); };
      this.b.bus.on('screenAnswer', on);
      const timer = setTimeout(run, this.answerGraceMs);
      if (timer.unref) timer.unref();
      this.pending.set(sid, { timer, off: () => this.b.bus.off('screenAnswer', on) });
      return;
    }
    run();
  }
  // card-replies: 이 턴 끝의 자동 카드를 AUTO_CARD_DELAY_MS 뒤에 정한다. 카드가 될 말이 없거나 이미 막혔으면 곧바로(까닭만 남는다)
  autoLater(s, text, since) {
    const sid = s.sessionId; const t = typeof text === 'string' ? text : '';
    const go = () => { try { this.autoTurn(s, text, since); } catch (e) { this.b.log('decision auto error', e && e.stack); } }; // P316: 할 일 정리 → 규칙
    this.dropAuto(sid);
    if (!(this.autoDelayMs > 0) || this.autoBlocked(sid, since) || !(mayAsk(t) || findAsks(t, { lang: boardLang(this.b) }).length)) return go();
    const at = s.rt.lastAnswerAt || 0;
    const timer = setTimeout(() => {
      this.autoWait.delete(sid);
      // 기다리는 동안 닫혔거나, 다른 턴이 돌았거나, 설정을 껐거나, 부모가 생겼으면 만들지 않는다
      if (this.b.sessions.get(sid) !== s || (s.rt.lastAnswerAt || 0) !== at || this.prev.get(sid) === 'working' || !this.autoOn() || this.autoSkipWhy(s)) return;
      go();
    }, this.autoDelayMs);
    if (timer.unref) timer.unref();
    this.autoWait.set(sid, timer);
  }
  // 기다리던 자동 카드를 거둔다. why: human(사람이 글을 씀) | turn(새 턴) | null(기록 없음)
  dropAuto(sid, why = null) {
    const t = this.autoWait.get(sid); if (!t) return false;
    clearTimeout(t); this.autoWait.delete(sid);
    if (why) this.skipped(sid, why, { turn: true });
    return true;
  }
  clearPending(sid) { const p = this.pending.get(sid); if (!p) return; clearTimeout(p.timer); p.off(); this.pending.delete(sid); }
  // P501: 이 세션의 턴 끝 답에서 자동 카드를 아직 정하는 중인가(화면 답을 기다림, 할 일 정리가 모델에 묻는 중). 레인 깨우기가 사람 기다림으로 본다
  // P504: 사람이 그 세션의 카드에 답했다(결정·했음·확인) = 사람 입력. 레인 깨우기의 연속 깨운 수 0, 그 관리자 레인의 멈춤 풀기(명령 바 글·레인 고침과 같다)
  laneHuman(sid) { try { if (this.b.laneDrive) this.b.laneDrive.onHuman(sid); } catch (e) { this.b.log && this.b.log('lane drive human error', e && e.stack); } }
  // card-replies: 자동 카드를 기다리는 3분(autoWait)도 재촉·멈춤 판정에는 정하는 중이다. 모인 진행을 알리는 깨우기(wake)는 막지 않는다(자동 카드가 깨우기를 막지 않는 것과 같다)
  settling(sid, { wake = false } = {}) { return this.pending.has(sid) || (this.tidying.get(sid) || 0) > 0 || (!wake && this.autoWait.has(sid)); }
  // 이 세션에 지금 자동 카드를 만들 수 없나 → null | 까닭(hand_open: 열린 손 결정·확인 카드, hand_turn: 이 턴에 만들어 아직 열린 손 카드)
  // P410: 이 턴에 만들었어도 이미 답한 손 카드(앞 카드 답이 턴 중에 들어옴, atrium ask --wait)는 막지 않는다. 그와 같은 질문의 후보만 autoCards가 뺀다
  autoBlockedWhy(sid, since = 0) {
    const now = this.now();
    const active = this.store().openDecisions(sid).filter((d) => !this.isDeferred(d, now));
    const un = this.unanswered.get(sid) || new Set(); // 사람 글이 왔는데도 남은 손 카드는 막지 않는다(그 세션의 다음 질문이 소리 없이 묻힌다). 같은 질문은 autoCards의 sameAsk가 뺀다
    if (active.some((d) => !d.auto && !un.has(d.id) && (d.kind === 'decide' || d.kind === 'check'))) return 'hand_open'; // 열린 손 결정·확인 카드가 있다(P292: 할 일·나중에는 오래 남으니 막지 않는다)
    if (this.store().decisionsSince(sid, since).some((d) => !d.auto && d.kind !== 'guard' && d.state === 'open')) return 'hand_turn'; // 이 턴에 만든 손 카드가 열려 있다(P341: 판의 폭주 카드는 손 카드가 아니다)
    return null;
  }
  autoBlocked(sid, since = 0) { return !!this.autoBlockedWhy(sid, since); }
  // P410: 턴 끝에 자동 카드를 하나도 만들지 않은 까닭 한 줄(글 없음). via: tidy(모델 카드) | rules, fb: 할 일 정리가 물러선 까닭
  skipped(sid, why, { turn = false, tidy = false, fallback = null } = {}) {
    if (!turn) return null;
    try { this.b.store.addEvent(sid, 'decision_skip', { why, via: tidy ? 'tidy' : 'rules', ...(fallback ? { fb: fallback } : {}) }); } catch {}
    return null;
  }
  // 마지막 답에서 질문을 찾아 자동 카드를 만든다(규칙만) → 만든 첫 카드 | null
  autoAsk(s, text, since = 0, opts = {}) {
    const made = this.autoCards(s, findAsks(typeof text === 'string' ? text : '', { lang: boardLang(this.b) }), { since, ...opts }); // P316: 여러 장. P420: 카드 틀 낱말은 판 언어
    return made && made.length ? made[0] : null;
  }
  // P501: 모델에 묻는 동안 이 세션을 "정하는 중"으로 센다(settling). 겹친 턴 끝마다 하나씩
  whileTidying(sid, p) {
    this.tidying.set(sid, (this.tidying.get(sid) || 0) + 1);
    return p.finally(() => { const n = (this.tidying.get(sid) || 1) - 1; if (n > 0) this.tidying.set(sid, n); else this.tidying.delete(sid); });
  }
  // P316: 턴 끝의 자동 카드. 할 일 정리(todo-tidy.mjs)가 켜져 있고 예비 거르기를 통과하면 모델에 묻고, 실패하면 규칙으로 물러선다
  autoTurn(s, text, since = 0) {
    const sid = s.sessionId;
    const t = typeof text === 'string' ? text : '';
    const tidy = this.b.todoTidy;
    if (!tidy || !tidy.on() || !mayAsk(t) || this.autoBlocked(sid, since)) { this.autoAsk(s, t, since, { turn: true, fallback: !tidy || !tidy.on() ? 'off' : !mayAsk(t) ? 'quiet' : null }); return null; }
    const at = s.rt.lastAnswerAt || 0;
    return this.whileTidying(sid, tidy.ask(sid, t)).then((r) => {
      const ev = { harness: r.harness || null, model: r.model || null, ms: r.ms ?? null, cards: r.cards ? r.cards.length : null, fallback: r.fallback || null, tokensIn: r.tokensIn ?? null, tokensOut: r.tokensOut ?? null, costUsd: r.costUsd ?? null, ...(r.dropped ? { dropped: r.dropped } : {}) }; // P328: dropped = 사람 몫이 아니라 버린 카드
      // 묻는 사이 세션이 닫혔거나 새 턴이 열렸거나 다른 답이 왔으면 버린다
      const stale = !this.b.sessions.has(sid) || (s.rt.lastAnswerAt || 0) !== at || this.prev.get(sid) === 'working';
      if (!r.skipped) this.b.store.addEvent(sid, 'decision_tidy', { ...ev, stale }); // P316: for-you-report.mjs가 센다(decision%)
      if (stale) return null;
      if (r.cards) return this.autoCards(s, r.cards, { since, tidy: true, turn: true });
      return this.autoCards(s, findAsks(t, { lang: boardLang(this.b) }), { since, tidy: false, fallback: r.fallback || null, turn: true });
    }).catch((e) => { this.b.log('decision tidy error', e && e.stack); try { this.autoAsk(s, t, since, { turn: true, fallback: 'error' }); } catch {} return null; });
  }
  // P385: 이 세션에 이미 보이는 질문 → [{ question, options, why: ask | card }]. ask = 응답 필요 질문(훅 질문, OmO 기록의 열린 질문),
  //   card = 열린 손 카드(종류 무관: 결정·확인은 autoBlocked가 막지만 실행·나중에 손 카드는 막지 않는다). OmO는 기록을 한 번 더 읽는다
  //   (터미널이 쉼으로 바뀐 뒤 기록이 늦게 적혀 자동 카드가 먼저 만들어지던 것, backend.mjs omoRecordLater)
  shownAsks(s) {
    if (s.kind === 'omo' && typeof this.b.refreshOmoRecord === 'function') { try { this.b.refreshOmoRecord(s); } catch {} }
    const rt = s.rt || {};
    const out = [...askQuestions(rt.pendingAsk), ...askQuestions(rt.recordAsk)].map((q) => ({ ...q, why: 'ask' }));
    for (const d of this.store().openDecisions(s.sessionId)) if (!d.auto && d.kind !== 'guard') out.push({ question: d.question, options: d.options || [], why: 'card' });
    return out;
  }
  // P385: 응답 필요 질문이 새로 떴다(OmO 기록이 늦게 읽힘, 훅 질문). 그 세션의 열린 자동 카드가 같은 질문이면 closed(via dup)로 닫는다
  onAsk(s) {
    const rt = s.rt || {};
    const a = [rt.pendingAsk, rt.recordAsk].filter((x) => x && x.kind === 'question');
    const key = a.length ? a.map((x) => x.toolUseId || JSON.stringify(askQuestions(x))).join('|') : null;
    const sid = s.sessionId;
    if ((this.askSeen.get(sid) ?? null) === key) return 0;
    if (key) this.askSeen.set(sid, key); else this.askSeen.delete(sid);
    if (!key) return 0;
    const shown = a.flatMap(askQuestions);
    const dup = this.activeOpen(sid).filter((d) => d.auto && shown.some((q) => sameAsk(d, q)));
    if (!dup.length) return 0;
    const at = this.now();
    for (const d of dup) this.store().endDecision(d.id, { state: 'closed', via: 'dup', at });
    this.b.store.addEvent(sid, 'decision_end', { ids: dup.map((d) => d.id), autoIds: dup.map((d) => d.id), state: 'closed', via: 'dup' });
    this.b.log(`decision dup ${s.name} #${dup.map((d) => d.id).join(',')} (same as needs-response question)`);
    this.settle(sid, 'replaced');
    this.changed();
    return dup.length;
  }
  // 카드 후보들 → 만든 카드들 | null. cards: [{ kind, question, options, cmds, context, timing?, when? }]
  autoCards(s, cards, { since = 0, tidy = false, fallback = null, turn = false } = {}) {
    const sid = s.sessionId;
    if (!this.autoEligible(s)) return null; // P385: 하위 세션(일 상위가 있음)·셸은 어느 길로도 자동 카드를 만들지 않는다(turnEnded가 먼저 거르지만 여기서도 지킨다)
    const sk = { turn, tidy, fallback }; // P410: 만들지 않은 까닭(decision_skip)
    const blocked = this.autoBlockedWhy(sid, since);
    if (blocked) return this.skipped(sid, blocked, sk);
    const open = this.store().openDecisions(sid);
    const now = this.now();
    const active = open.filter((d) => !this.isDeferred(d, now));
    const un = this.unanswered.get(sid) || new Set();
    const kept = active.filter((d) => d.auto && un.has(d.id)); // 사람 글이 왔지만 답을 받지 못한 자동 카드: 갈음하지 않는다
    const want = []; let later = 0;
    for (const f of cards || []) {
      if (!f || !f.question || startsAsBoardNotice(f.question)) continue;
      const kind = KINDS.includes(f.kind) ? f.kind : 'decide';
      if (kind === 'later') { later++; continue; } // card-replies: 자동 나중에 카드는 만들지 않는다
      const question = clip(oneLine(f.question), ASK_QUESTION_MAX);
      if (want.some((w) => w.question === question)) continue;
      const options = (f.options || []).map((x) => clip(oneLine(x), ASK_OPTION_MAX)).slice(0, ASK_OPTIONS_MAX);
      const cmds = (f.cmds || []).map((x) => clip(String(x), TODO_CMD_MAX)).slice(0, TODO_CMDS_MAX);
      const head = f.context ? clip(oneLine(f.context), Math.min(f.whyMax || 160, ASK_WHY_MAX)) : null; // P312: 답의 첫 줄이 아니라 질문 바로 앞 글(auto-ask.mjs contextOf). P410: 묶음 카드는 항목마다 설명을 담아 더 길다
      const plainOpt = options.map((o) => o.replace(/…$/, ''));
      const why = head && head !== question && !question.includes(head) && !head.includes(question) && !/^\s*(\d{1,2}[.)]|[-*+])\s/.test(head) && !plainOpt.some((o) => head.includes(o) || o.includes(head)) ? clip(oneLine(head), ASK_WHY_MAX) : null; // 첫 줄이 목록·보기와 겹치면 비운다
      want.push({ kind, question, options, cmds, why, timing: TIMINGS.includes(f.timing) ? f.timing : null, ...(f.group === 'open' ? { group: 'open', label: f.label, brief: f.brief } : {}) });
    }
    // P410: 이 턴에 만들어 이미 답한 손 카드와 같은 질문은 만들지 않는다(막지는 않는다)
    const answered = this.store().decisionsSince(sid, since).filter((d) => !d.auto && d.kind !== 'guard' && d.state !== 'open');
    if (answered.length) for (let i = want.length - 1; i >= 0; i--) if (answered.some((d) => sameAsk(want[i], d))) want.splice(i, 1);
    if (!want.length) return this.skipped(sid, answered.length ? 'answered' : later ? 'later' : 'no_ask', sk);
    // P385: 이미 보이는 질문(응답 필요 질문·열린 손 카드)과 같은 후보는 만들지 않는다(같은 질문이 할 일 목록에 두 번 뜨던 것)
    const shown = [...this.shownAsks(s), ...kept.map((d) => ({ question: d.question, options: d.options || [], why: 'auto' }))];
    if (shown.length) {
      const dup = { ask: 0, card: 0, auto: 0 };
      for (let i = want.length - 1; i >= 0; i--) { const m = shown.find((q) => sameAsk(want[i], q)); if (m) { dup[m.why]++; want.splice(i, 1); } }
      if (dup.ask || dup.card || dup.auto) this.b.store.addEvent(sid, 'decision_dup', { ask: dup.ask, card: dup.card, ...(dup.auto ? { auto: dup.auto } : {}), tidy, kind: s.kind || 'claude' });
      if (!want.length) {
        // 이 턴의 질문은 다른 자리에 이미 떠 있다: 앞 턴의 자동 카드는 새 질문에 바뀐 것과 같이 닫는다
        const stale = active.filter((d) => d.auto && !kept.includes(d));
        if (!stale.length) return this.skipped(sid, 'dup', sk);
        const at = this.now();
        for (const d of stale) { this.store().endDecision(d.id, { state: 'closed', via: 'replaced', at }); this.b.store.addEvent(sid, 'decision_end', { id: d.id, state: 'closed', via: 'replaced', auto: true }); }
        this.settle(sid, 'replaced'); this.changed();
        return null;
      }
    }
    const old = active.filter((d) => d.auto && !kept.includes(d)); // 사람이 미룬 자동 카드는 바꾸지 않는다
    while (kept.length && ASK_OPEN_MAX - (open.filter((d) => d.kind !== 'later').length - old.length) < want.length) old.push(kept.shift()); // 자리가 모자라면 오래된 것부터 내준다
    const same = (a, w) => a.question === w.question && a.kind === w.kind && JSON.stringify(a.options) === JSON.stringify(w.options) && JSON.stringify(a.cmds) === JSON.stringify(w.cmds);
    if (old.length === want.length && want.every((w, i) => same(old[i], w))) return this.skipped(sid, 'same', sk); // 같은 카드가 그대로 열려 있다
    const at = this.now(); // P303: 자동 카드의 만든 때는 판의 시계(onHuman의 AUTO_FRESH_MS와 같은 시계)
    for (const d of old) {
      this.store().endDecision(d.id, { state: 'closed', via: 'replaced', at });
      this.b.store.addEvent(sid, 'decision_end', { id: d.id, state: 'closed', via: 'replaced', auto: true });
    }
    let room = ASK_OPEN_MAX - (open.filter((d) => d.kind !== 'later').length - old.length);
    // P410: 열린 자리가 모자라면 열린 결정 목록 항목(2개 이상)을 한 장으로 묶는다(auto-ask.mjs bundleOpen, 맥락에 항목마다 설명·권장)
    const grouped = want.filter((w) => w.group === 'open');
    if (grouped.length >= 2 && want.length > room) {
      const b = bundleOpen(grouped, boardLang(this.b)); // P420: 묶음 카드 틀은 판 언어
      const at = want.indexOf(grouped[0]);
      for (let i = want.length - 1; i >= 0; i--) if (want[i].group === 'open') want.splice(i, 1);
      want.splice(Math.min(at, want.length), 0, { kind: 'decide', question: clip(oneLine(b.question), ASK_QUESTION_MAX), options: [], cmds: [], why: clip(oneLine(b.context), ASK_WHY_MAX), timing: null });
    }
    const made = [];
    for (const w of want) {
      if (room <= 0) break;
      room--;
      const d = this.store().addDecision({ sessionId: sid, name: shownName(s) || s.name, question: w.question, options: w.options, why: w.why, createdAt: at, auto: true, kind: w.kind, cmds: w.cmds, timing: w.timing, anchor: this.anchorOf(s, at) }); // u480f98: 닻(봇이 읽은 그 턴 끝 답)
      this.b.store.addEvent(sid, 'decision_auto', { id: d.id, replaced: made.length ? [] : old.map((x) => x.id), chars: w.question.length, options: w.options.length, kind: s.kind || 'claude', card: w.kind, cmds: w.cmds.length, source: s.rt.answerSource || null, tidy, ...(fallback ? { fallback } : {}) });
      made.push(d);
    }
    if (!made.length) { if (old.length) { this.settle(sid, 'replaced'); this.changed(); } return this.skipped(sid, 'full', sk); }
    this.b.log(`decision auto ${s.name} #${made.map((x) => x.id).join(',')}${old.length ? ` (replaced #${old.map((x) => x.id).join(',')})` : ''}${tidy ? ' (tidy)' : ''}`);
    this.changed();
    const ring = made.find((d) => this.pushable(d) && !this.sameAsNotified(sid, d, old)); // P357: 지금 볼 새 질문만 알린다(같은 뜻으로 바뀐 카드는 알리지 않는다)
    if (ring) this.push(s, ring);
    else this.b.store.addEvent(sid, 'decision_quiet', { ids: made.map((d) => d.id), why: 'same' });
    return made;
  }
}
// 터미널에 직접 친 글인가(UserPromptSubmit이 판의 전달과 맞지 않았다). 판 알림 머리와 Claude Code가 스스로 여는 턴의 글은 뺀다
export function humanPrompt(prompt) {
  const p = String(prompt ?? '').trim();
  if (!p) return false;
  if (startsAsBoardNotice(p)) return false;
  if (REPLY_HEADS.some((h) => p.startsWith(h))) return false; // P292: [결정]·[확인]·[실행](옛 [할 일]). P420: 영어 [Decision]·[Check]·[Do]도
  if (p.startsWith('<')) return false; // <task-notification> 등
  return true;
}
