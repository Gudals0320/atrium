# 기능 A: 알아차리기 (A1~A5)
관할: 알아차리기, 응답 필요, 하위 질문, `backend/src/child-asks.mjs`, `app/src/renderer/lib/attention.js`, `backend/src/screen.mjs`, `app/src/renderer/InboxBar.jsx`, `app/src/renderer/Guard.jsx`, `app/src/renderer/lib/guard.js`, `app/src/renderer/notify.js`, `backend/src/changes.mjs`, `backend/src/answer.mjs`, `backend/src/texts/answer.mjs`, `backend/src/texts/notices.mjs`

## 지금 기준

### 4. 기능

기능 번호별 동작이다. 할 일 목록·결정 카드(A6)는 [feature-notice-todo.md](feature-notice-todo.md)가 정본이다.

### A. 알아차리기

- **A1 내 답이 필요하다.** 터미널 `blocked`와 묻는 hook으로 waiting을 정하고 도구·명령이나 질문·선택지를 붙인다. 질문 선택지는 hook(omo는 세션 기록, F5), 권한 선택지는 화면(`parsePermissionDialog`)에서 읽고 권한 질문은 `rt.askQueue`에 선다. "내 차례 n"이 모든 워크스페이스를 가로질러 오래 기다린 순으로 보이고 `N`으로 옮긴다. 대기 시작 시각(`waitingSince {key, at}`)은 재시작 뒤에도 같은 질문이면 잇는다. OS 알림은 같은 `tool_use_id`에 한 번만, 보고 있으면 띄우지 않는다. 에이전트가 남긴 할 일 카드(자동·판 카드 말고)도 카드마다 한 번 알리고 트레이에 노란 점·메뉴 줄을 두며, 누르면 그 카드가 열린다(`cardKey`, 카드의 `ringAt`에서 10분 안, 설정 `cardNotify` 기본 켬). 트레이도 창의 `lib/attention.js`(needsHuman·notifyKey)를 그대로 써 부모가 먼저 받는 하위 질문(heldByParent)을 내 차례 수·아이콘·OS 알림에서 빼고 올린 뒤에만 알리며, 알린 열쇠는 창·트레이 모두 하루·500개까지 둔다 [`app/test/audit-f-tray-lib.test.mjs`]. 판이 닫는 세션의 나가기 질문은 ready(`board closing`)이고, 모르는 막힘이 거듭되면 사람에게 남긴다. 사람 CLI `atrium answer`(`session.answer`, `answer.mjs`)는 보내기 직전 막힘을 다시 보고 `ctrl+g`를 보내지 않는다. 휴대폰의 번호 단추와 키 패드는 `session.keys`이고, "내 대화"에서 질문에 직접 쓴 답만 `session.answer`다: 글을 글쇠로 치면 그 사이 바뀐 화면에 들어간다(창에서 부르는 곳은 여기 하나, `app/test/p104-lib.test.mjs`).
  - 일 부모(셸이 아닌 판 세션)가 있는 세션의 질문 창(kind question)은 사람보다 부모가 먼저 받는다(`child-asks.mjs`, 부모 쪽은 K5; AGY 일반 선택지 창도 방향키+Enter로 라우팅하되 신뢰·권한·계획 승인은 사람 몫 [`backend/test/agy-child-ask.test.mjs`]). 그동안 창은 `heldByParent`(`lib/attention.js`)로 응답 필요 수·N·OS 알림에서 빼고 흐리게만 보인다. 설정 `childAskEscalateMin`이 지나면 escalated(`child_ask_escalated`)로 보통 응답 필요가 되고, 그사이 부모가 연 결정 카드가 있으면 viaCard로 미룬다. 부모가 닫혔는데 같은 질문이 남으면 사람에게 간다.
- **A2 작업 완료.** hook `Stop`의 `last_assistant_message`, 턴 시작·끝 시각, git 저장소면 `git diff --stat`.
- **A3 변경 요약.** 상태 변화를 이벤트로 남기고 `changes.since`가 그 뒤 변화를 "세션 × 종류" 한 줄로 모은다(시험 CLI `atrium changes`).
- **A4 조용함.** 세션별 마지막 상태 이벤트·hook 시각과 화면(`readScreen`) 마지막 줄.
- **A5 실패와 종료.** `StopFailure` 오류 종류, `SessionEnd`·터미널 해제 이벤트, 화면 꼬리, 이어 가기 가능 여부(세션 ID와 대화 기록 파일).

## 불변식과 함정

- 이관 때 문장을 옮기지 않아, 이 주제의 불변식·함정은 위 `지금 기준` 안에 원문 순서대로 있다.

## 원문 입구

- 코드: 관할 줄의 경로와 본문의 백틱 경로.
- 할 일 목록·결정 카드(A6): [feature-notice-todo.md](feature-notice-todo.md)
