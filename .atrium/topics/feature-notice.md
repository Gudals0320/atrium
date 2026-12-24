# 기능 A: 알아차리기
관할: 알아차리기, 결정 카드, 할 일, `backend/src/child-asks.mjs`, `app/src/renderer/lib/attention.js`, `backend/src/auto-ask.mjs`, `app/src/renderer/MapTodo.jsx`, `app/src/renderer/lib/go-session.js`, `app/src/renderer/lib/use-shape-guard.js`, `backend/src/todo-tidy.mjs`, `backend/src/screen.mjs`, `app/src/renderer/InboxBar.jsx`, `app/src/renderer/Decisions.jsx`, `app/src/renderer/lib/decisions.js`, `backend/src/decisions.mjs`, `backend/src/texts/decisions.mjs`, `app/src/renderer/lib/map-todo.js`, `app/src/renderer/Guard.jsx`, `app/src/renderer/lib/guard.js`, `app/src/renderer/notify.js`, `backend/src/changes.mjs`, `backend/src/answer.mjs`, `backend/src/texts/answer.mjs`, `backend/src/texts/tidy.mjs`, `backend/src/texts/notices.mjs`, `app/src/renderer/Bots.jsx`, `app/src/renderer/lib/bots.js`, `backend/src/bots.mjs`, `app/src/renderer/ConvoJump.jsx`, `app/src/renderer/convo-jump.css`, `app/src/renderer/lib/convo-jump.js`, `backend/src/convo-jump.mjs`, `backend/src/convo-read.mjs`, `app/src/renderer/lib/copy-text.js`

## 지금 기준

### 4. 기능

기능 번호별 동작이다.

### A. 알아차리기

- **A1 내 답이 필요하다.** 터미널 `blocked`와 묻는 hook으로 waiting을 정하고 도구·명령이나 질문·선택지를 붙인다. 질문 선택지는 hook(omo는 세션 기록, F5), 권한 선택지는 화면(`parsePermissionDialog`)에서 읽고 권한 질문은 `rt.askQueue`에 선다. "내 차례 n"이 모든 워크스페이스를 가로질러 오래 기다린 순으로 보이고 `N`으로 옮긴다. 대기 시작 시각(`waitingSince {key, at}`)은 재시작 뒤에도 같은 질문이면 잇는다. OS 알림은 같은 `tool_use_id`에 한 번만, 보고 있으면 띄우지 않는다. 에이전트가 남긴 할 일 카드(자동·판 카드 말고)도 카드마다 한 번 알리고 트레이에 노란 점·메뉴 줄을 두며, 누르면 그 카드가 열린다(`cardKey`, 카드의 `ringAt`에서 10분 안, 설정 `cardNotify` 기본 켬). 트레이도 창의 `lib/attention.js`(needsHuman·notifyKey)를 그대로 써 부모가 먼저 받는 하위 질문(heldByParent)을 내 차례 수·아이콘·OS 알림에서 빼고 올린 뒤에만 알리며, 알린 열쇠는 창·트레이 모두 하루·500개까지 둔다 [`app/test/audit-f-tray-lib.test.mjs`]. 판이 닫는 세션의 나가기 질문은 ready(`board closing`)이고, 모르는 막힘이 거듭되면 사람에게 남긴다. 사람 CLI `atrium answer`(`session.answer`, `answer.mjs`)는 보내기 직전 막힘을 다시 보고 `ctrl+g`를 보내지 않는다. 휴대폰 키 패드는 `session.keys`다.
  - 일 부모(셸이 아닌 판 세션)가 있는 세션의 질문 창(kind question)은 사람보다 부모가 먼저 받는다(`child-asks.mjs`, 부모 쪽은 K5). 그동안 창은 `heldByParent`(`lib/attention.js`)로 응답 필요 수·N·OS 알림에서 빼고 흐리게만 보인다. 설정 `childAskEscalateMin`이 지나면 escalated(`child_ask_escalated`)로 보통 응답 필요가 되고, 그사이 부모가 연 결정 카드가 있으면 viaCard로 미룬다. 부모가 닫혔는데 같은 질문이 남으면 사람에게 간다.
- **A2 작업 완료.** hook `Stop`의 `last_assistant_message`, 턴 시작·끝 시각, git 저장소면 `git diff --stat`.
- **A3 변경 요약.** 상태 변화를 이벤트로 남기고 `changes.since`가 그 뒤 변화를 "세션 × 종류" 한 줄로 모은다(시험 CLI `atrium changes`).
- **A4 조용함.** 세션별 마지막 상태 이벤트·hook 시각과 화면(`readScreen`) 마지막 줄.
- **A5 실패와 종료.** `StopFailure` 오류 종류, `SessionEnd`·터미널 해제 이벤트, 화면 꼬리, 이어 가기 가능 여부(세션 ID와 대화 기록 파일).
- **A6 할 일 목록(사용자 몫, 결정 카드).** 일 상위가 없는 세션은 사람에게 물은 결정을 `atrium ask "<질문>" [--option …] [--why …]`로도 남긴다(하위 워커는 sub_worker로 거절, 권한·신뢰·하네스 질문은 A1). 종류는 결정(`ask`)·실행(`atrium todo … [--cmd …] [--tell]`)·확인(`--check`)·나중에(`--later`: 날짜면 `wake_at`에 띄움, 조건이면 사람이 꺼냄)이고, 모두 미룰 수 있다(`decision.snooze`·`raise`). 결정·실행·확인은 창에서 꼬리표 "결정" 하나와 한 몸통이다: 보기 단추(실행은 했음, 확인은 됐다·안 됐다)와 늘 보이는 자유 답 칸이고, 어느 보기도 앞세우지 않으며 추천 보기에는 작은 표식만 단다(2026-12-10). 카드의 주어는 사람이며 에이전트가 할 순서는 카드로 만들지 않는다(`auto-ask.mjs` agentSteps, `todo-tidy.mjs` 칸 actor).
  - 창: "할 일 n"과 목록, "결정" 표식, PC 세션 맵 카드 배지(`MapTodo.jsx`)와 미니 창(`TodoPop`), 휴대폰 홈 카드다. 목록의 세션 이름은 그 세션으로 옮긴다(`lib/go-session.js`). 휴대폰 할 일 카드의 끝 동작은 PC와 같은 짝이다(`lib/decisions.js` cardActs): 지금 카드는 미루기(1시간·내일 아침·날짜 고르기)·무시, 나중 카드는 꺼내기·무시이고, 어느 종류(결정·실행·확인·폭주·PC·레인)든 무시가 있다. 실행 카드는 명령마다 복사한다(`lib/copy-text.js`, PC와 같이 씀). 폭주·PC 카드의 자원 단추와 레인 열기, 보내는 때 꼬리표, 터미널에서 답함 줄은 휴대폰에 없다(전에는 휴대폰 카드에 무시가 레인 카드에만 있었다, 2026-12-13 사용자 "컴퓨터랑 통일해") [`app/test/phone-todo-acts-lib.test.mjs`, `app/test/e2e/phone-todo-acts.mjs`].
  - 답은 그 세션에 대기열 메시지 `[결정] <질문> → <답>`(영어 판 `[Decision]`, 알아보기는 둘 다, 실행·확인도 같은 머리이고 옛 `[실행]`·`[확인]`은 알아보기만)이고 무시는 보내지 않는다. 자유 답은 종류와 상관없이 `decision.answer`이고(판 카드만 wrong_kind), 실행의 했음은 `--tell`이 아니면 기록만이다. 끝낸 카드는 칸째 바로 빠지고, 아직 가지 않은 답은 목록 맨 위 세션별 붙잡힌 답 줄에서 되돌리기(`decision.undo`)·지금 보내기(`decision.flush`)로 다루며(판이 `heldCards`로 카드 번호를 준다), 목록 모양이 바뀐 직후 500ms는 카드 단추 누름을 받지 않고(`lib/use-shape-guard.js`, 잘못 눌림, P439), 터미널 글 뒤에 실려 가는 붙잡힌 답에는 먼저 고른 답이라 적는다(P429). 사람이 그 세션에 직접 보낸 글은 열린 자동 카드를 닫는다. 터미널에 직접 친 글이면 만든 지 조금 지난 손 결정·확인 카드도 answered(via terminal)로 조용히 닫는다. 실행·나중에 카드는 남긴다. 목록 끝 "터미널에서 답함"에서 다시 연다(`decision.reopen`). 세션이 닫히면 카드는 closed다.
  - 종류 꼬리표(결정·나중에·폭주·CPU 100%, 실행·확인도 결정 꼬리표, 사전 `userTasks.kind`, `lib/decisions.js` kindWord)와 자동 표시는 PC 목록·세션 맵 미니 창·휴대폰이 함께 쓴다. 웹 푸시는 응답 필요 스위치를 따라 지금 볼 카드만 보낸다.
  - 일 상위가 없고 바깥 입구가 글을 넣지 않은 세션(`autoEligible`, 까닭 `autoSkipWhy`: shell·sub·entry)에서 열린 손 결정·확인 카드도, 이 턴에 만들어 아직 열린 손 카드도 없는 턴이 사람에게 말을 거는 글로 끝나면 3분 뒤(`AUTO_CARD_DELAY_MS`) 판이 "자동" 카드를 만든다. 그 사이 사람 글이나 새 턴이 있거나 백엔드가 다시 뜨면 만들지 않고, "나중에" 카드는 만들지 않는다. 할 일 정리 봇(`todoTidyLauncher`)이 답 끝을 읽고 카드(명령은 답에 있는 것만, 답이 내놓은 선택지·제안·추천은 보기로 하고 추천 보기에 판 언어 꼬리 `(권장)`)를 JSON으로 주며(`todo-tidy.mjs`), 카드 말은 판 언어이고 실패하거나 꺼져 있으면(판 언어와 다른 말의 카드도) 규칙이 만든다(`auto-ask.mjs`: 질문 → 조건부 진행 → 열린 결정 목록, 넘치면 한 장으로 묶음 → 사람 손 일 → 목록 확인 부탁, `autoDecisions`). 카드를 만들지 않은 턴 끝은 `decision_skip`(까닭)을 남긴다(P410). 바깥 입구 세션의 턴 끝은 봇에 묻지 않고 `decision_skip` entry만 남긴다(스스로 남긴 카드·응답 필요·폭주 카드는 그대로, 입구를 지우면 다시 대상). 그 세션에 이미 떠 있는 질문(응답 필요 질문, 열린 손 카드)과 같은 후보는 빼고(`sameAsk`, `decision_dup`), 자동 카드 뒤에 같은 질문이 응답 필요로 뜨면 그 카드를 알림 없이 닫는다(`onAsk`).
  - 결정 답·확인 결과·`--tell` 실행의 했음은 held로 모아 스스로 보낸다. 쉬거나 잠든 세션에는 마지막 답 5초 뒤(답할 카드가 더 열려 있으면 30초 뒤) 한 글로 보내고(기다리는 답이고 남은 카드가 없으면 곧바로), 일하는 세션에는 다음 전달 앞에 붙이거나(`attachFront`. 사람의 `/`·`!` 명령과 `--raw` 글은 건너뛴다) 사람이 직접 연 턴에 넣고, 없으면 턴이 끝난 뒤 보낸다. 사람이 "다음 메시지와"를 고른 답과 보내기에 실패했거나 사람이 거둔 답은 스스로 가지 않는다. "지금 보내기"는 `decision.flush`다.
  - 카드는 만들 때 나온 대화 기록의 닻(종류·기록 파일·만든 때, 그 턴이 끝난 뒤 처음 열 때 답 자리)을 `decisions.anchor`에 남기고, 카드 머리의 "대화에서 보기"가 그 답 자리로 대화를 다시 짜서 보인다(`ConvoJump.jsx`, `backend/src/convo-jump.mjs`·`convo-read.mjs`, 판 API `session.convo`). 닻 답은 만든 때가 든 턴을 끝낸 답이라 턴 가운데 만든 손 카드도 그 턴의 마지막 답에 닿고, 못 찾으면 가장 가까운 앞 답을 알림 줄과 함께 보인다. 남은 워크트리 카드(`@worktrees`, 결정 꼴, 판이 답을 받는다, K6)도 판 카드다. 셸·판 카드(폭주·PC·레인·남은 워크트리)에는 단추가 없고 원격·다른 종류·기록 없음은 흐리게 까닭을 보인다(카드 보기의 `jump`). 창에는 기록 경로를 보내지 않는다.

## 불변식과 함정

- 카드 글·보기·명령이 아무리 길어도 할 일 목록·세션 맵 미니 창·휴대폰 카드 폭을 넘지 않는다(목록 칸 `minmax(0,1fr)`, 보기 단추 감김; `app/test/todo-merge-lib.test.mjs`, `app/test/e2e/todo-merge.mjs`). 세션이 기다리는 중에 한 답은 그 세션의 대기 글이 되어 휴대폰 세션 화면 아래 대기 글 줄(`.mt-mp-queue`, 단추 "바로 보내기"·"취소")에 뜨므로 이 줄도 `minmax(0, 1fr)` 칸이고 글은 줄임표다(전에는 긴 답이 단추를 화면 밖으로 밀었다). 붙잡힌 답 줄의 단추는 "지금 보내기"다 [`app/test/e2e/held-overflow.mjs`]. 휴대폰 카드의 미루기·무시는 한 묶음(`.mt-mp-end`)이라 좁은 폭에서 접혀도 함께 오른쪽에 있고, 날짜 고르기 칸은 미루기 메뉴 둘째 줄을 다 쓴다(320px까지).

## 원문 입구

- 코드: 관할 줄의 경로와 본문의 백틱 경로.
- 단위: P410, P429, P439
- 옛 작업 기록(대표): `.atrium/private/log/p439-todo-card-flow.md`, `.atrium/private/log/p429-card-answer.md`
