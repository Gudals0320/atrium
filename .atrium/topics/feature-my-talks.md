# 기능 I6: 내 대화
관할: 내 대화, my talks, 내 채널, ★, 세션 맵(없앰), `app/src/renderer/TalkAsk.jsx`, `app/src/renderer/lib/ask-box.js`, `app/src/renderer/lib/my-talks.js`, `app/src/renderer/lib/talk-text.js`, `app/src/renderer/lib/finished.js`, `app/src/renderer/lib/session-face.js`, `app/src/renderer/lib/bg-work.js`, `app/src/renderer/lib/sidebar-tree.js`, `backend/src/session-channel.mjs`, `backend/src/human-told.mjs`, `backend/src/session-done.mjs`, `backend/src/session-hold.mjs`, `backend/src/agy-tasks.mjs`

## 지금 기준

PC·휴대폰 배치, 올가미, 칸, 넓게 보기, 멈추기 정본은 [feature-my-talks-ui.md](feature-my-talks-ui.md)에 있다.

- **무엇인가.** 사람이 고른 세션(★, `sessions.channel`)을 늘 모두 펼쳐 두고 바로 이야기하는 둘째 화면이다. 캔버스와 `Tab`이나 위 오른쪽 스위치로 오간다(입력칸·터미널에서 Tab은 원래 동작, `lib/keys.js` `viewTabKey`). 앱은 늘 캔버스로 열린다. 스위치에는 내 차례 수와, 다른 색으로 작업 완료 수가 있다. 여는 동안 캔버스는 터미널도 읽기 화면도 붙이지 않는다.
- **고르기와 차례.** ★는 사람만 켜고 끈다: "대화 더하기", 타일의 오른쪽 누르기와 칸의 ⋯, 노드 ⋯ 메뉴, 사이드바 세션 메뉴, 휴대폰의 세션 목록·이름 패널·더하기. 열린 세션 24개까지고(`CHANNEL_MAX`), 넘으면 까닭을 보이며 켜지 않는다. 이미 켠 ★는 끄지 않지만, 닫은 ★ 세션을 다시 열 때 자리가 없으면 ★ 없이 돌아온다(`keepChannel`). 차례는 늘 왼쪽 사이드바의 차례다(그룹 → 워크스페이스 → 세션, `lib/sidebar-tree.js` `sidebarOrder`). 손으로 바꾸는 차례는 없다(옛 열 `channel_pos`는 읽지 않는다).
- **상태.** 순수 함수 하나(`lib/my-talks.js` `talkState`)를 PC와 휴대폰이 같이 쓴다: 내 차례(터미널 질문·권한, 오류, 열린 결정·확인 카드) > 작업 중 > 하위 작업 중 > 한도·예약 대기 중 > 백그라운드 작업 중 > 작업 완료 > 절전 중 > 쉬는 중(백그라운드 작업 중과 작업 완료 가운데 무엇을 보일지는 아래 규칙으로 판이 정한다). 열린 카드는 일하는 중에도 내 차례이고, 부모가 맡은 하위 질문은 아니다. 가장 오래 기다린 내 차례 하나만 진한 노랑이다.
- **작업 완료.** 턴이 끝났고 스스로 이어 가지 않을 텐데 사람이 아직 처리하지 않은 ★ 세션이다(2026-12-29 사용자: 큐나 한도로 오가는 동안은 사람이 확인할 일이 아니다). 타일·카드 전체와 칸 머리를 연보라로 칠한다(내 차례의 노랑이 늘 더 세다). 보기만 해서는 꺼지지 않는다. 사람이 어디서든 그 세션에 글을 보내거나(칸, 명령 바, 터미널, 휴대폰, 카드의 답) "확인"을 누르면(칸 머리, 타일 메뉴, 휴대폰, 위 알약의 모두 읽기) 꺼지고, 모든 기기에서 함께 꺼진다. 판이 쥐므로(`sessions.dealt_at`, `session-done.mjs`, 요약과 휴대폰 줄의 `doneAt`) 재시작과 절전 뒤에도 남는다. 사람이 멈춘 턴은 치지 않는다. 오류로 끝난 턴은 잠들거나 깨어도 처리할 때까지 내 차례로 남는다(`failedAt`). 이어 갈 까닭이 새 턴 없이 끝나면 표시가 스스로 켜지고 때는 턴 끝이다. 절전, 자동 닫기, 알림에는 쓰지 않는다. 위 알약과 휴대폰 홈의 "작업 완료", 사이드바와 캔버스의 연보라 점·테두리도 ★ 세션은 이 규칙이고, 나머지는 안 본 턴이다(`lib/finished.js`).
- **스스로 이어 갈 세션.** 턴이 끝났어도 아래면 작업 완료가 아니다. 판이 한 번 셈해(`session-hold.mjs`) 요약과 휴대폰 줄의 `hold`로 보내고 PC·휴대폰·위 알약·점이 이것만 읽는다. 뒤 일과 예약은 잠재우기가 읽는 값을 그대로 쓴다.
  - 작업 중: 그 세션에 갈 글이 대기열에 있거나 가는 중(하위의 보고, 붙잡아 둔 카드 답 포함), 제 뒤 하위 에이전트.
  - 하위 작업 중: 하위 워커(몇 단계 아래든)가 일하는 중이거나 위 "작업 중"에 든다. 맡긴 일이 열려 있어도 하위가 쉬기만 하면 아니다. 동료와 독립은 세지 않는다. 글씨 색은 작업 중과 같고 점만 돌지 않는 고리이며, 수는 도움말에만 있다.
  - 한도 대기 중: 턴이 구독 한도로 끝났고 풀리는 때를 안다. Claude Code(2.1.234부터)가 켜 둔 창에서 스스로 이어 간다. 풀리고 3분이 지나도 그대로면 내 차례다. 때를 모르거나 SDK·API 키 세션이거나 기다리기를 껐으면 처음부터 내 차례다. 풀리는 때가 6시간 안이면 판이 저절로 잠재우거나 끝난 하위로 닫지 않는다(풀리고 3분까지, 착지 뒤 닫기는 그대로, [feature-recovery](feature-recovery.md) D4). 그보다 멀거나 사람이 잠재운 세션은 스스로 이어 가지 못하므로, 풀릴 때까지 한도 대기 중이고 그 뒤 내 차례다. 판은 대신 이어 주지 않는다. Codex·AGY의 한도는 알아보지 못한다.
  - 예약 대기 중: 제 예약(ScheduleWakeup·cron)이나 `atrium schedule`이 60분 안에 온다. 조건 예약(`--when`)은 턴 끝 뒤 60분까지만이다. AGY의 타이머·cron도 60분 안이면 여기다. 한도와 함께 절전 중처럼 조용한 색이고 남은 시간은 도움말과 휴대폰 카드에 있다.
  - 백그라운드 작업 중: 위 어느 것도 아니고 제 것이나 하위의 뒤 셸·감시만 돈다(`bgHold`, 2026-12-30 사용자). 그 셸 주인의 턴이 끝난 지 30분이 지나면 작업 완료를 한 번 보이고(켜 둔 개발 서버), 사람이 처리한 뒤에도 돌면 쉬는 중이 아니라 다시 이것이다. 터미널이 도는 중으로 보여도 같다. 오류로 끝난 턴은 내 차례가 먼저다. 점은 작업 중 색의 돌지 않는 네모이고 글씨는 쉬는 중처럼 조용하며, 무엇이 몇 개이고 누구의 것인지는 도움말에 있다. 절전, 전달, 알림에는 쓰지 않는다.
- **AGY의 턴 끝과 도는 작업.** AGY는 작업이 걸려 있으면 턴이 끝나도 터미널이 working이다. 판은 대화 기록(`conversation_summaries.db`의 상태, `steps`의 도는 작업)을 읽어 턴 끝과 뒤 명령·타이머·cron을 안다(`agy-tasks.mjs`). 일하는 중이거나 작업이 남았을 때만 10초마다(터미널 상태가 바뀌면 바로) 읽고, 걸린 시간은 `backend.status`의 `agyPoll`이다. 턴 끝은 `rt.taskRest`에 따로 두어 절전·알림은 터미널 상태를 그대로 따른다. 전달은 넣기 직전에 기록을 따로 읽는다([feature-send](feature-send.md)). 원격 기계의 AGY는 기록이 이 PC에 없어 모른다.
- **시킨 일과 지금 줄.** 휴대폰 카드에 보인다(PC 타일은 도움말에만). 시킨 일은 사람이 마지막에 보낸 글이다(`human-told.mjs`, 다른 세션 글과 짧은 대꾸는 뺌). 지금 줄은 내 차례면 질문, 작업 중이면 하는 일, 아니면 마지막 답의 앞부분이다(`lib/talk-text.js`).
- **보내기.** 이 화면의 입력칸 글은 `session.send`에 `from: 'pane'`이 붙고, 그 글이 답인 결정·확인 카드만 닫는다(답한 곳 `pane`, 다시 열 수 있음, 가리는 법은 feature-notice-todo A6). 되물은 글이면 카드가 남는다. 열린 카드는 입력칸 위의 접는 상자에서 보기를 누르거나 직접 써서 답하고, 오류와 함께 있으면 둘 다 보인다(`TalkAsk.jsx`). 휴대폰은 하나 고르는 터미널 질문도 같은 상자에서 직접 써서 답한다(보내는 길은 feature-notice A1). 작업 중이면 입력칸에 "지금 보내기"(스티어링) 단추가 있고, 대기 중인 글의 지금 보내기·수정·취소도 칸 안에 있다.
- **세션 맵은 없앴다(2026-12-29).** 세션 수 알약은 사이드바를, 사이드바·예약의 세션은 캔버스의 그 카드를 연다. 관계 바꾸기(하위·동료·독립)는 선 메뉴에 있다. 맵을 적어 둔 옛 휴대폰 탭은 내 대화로 열린다.

## 불변식과 함정

- 새 상태나 말을 더할 때는 `talkState`·`nowLine`에만 더한다. 화면마다 따로 셈하면 PC와 휴대폰이 어긋난다.

## 원문 입구

- 코드: 관할 줄의 경로와 본문의 백틱 경로.
- 배치·올가미·칸·휴대폰: [feature-my-talks-ui.md](feature-my-talks-ui.md)
- 시험: `app/test/my-talks-lib.test.mjs`, `app/test/ask-box-lib.test.mjs`, `app/test/session-face-lib.test.mjs`, `app/test/bg-work-lib.test.mjs`, `backend/test/my-talks.test.mjs`, `backend/test/session-done.test.mjs`, `backend/test/session-hold.test.mjs`, `backend/test/agy-tasks.test.mjs`, `app/test/e2e/my-talks.mjs`(pc·phone·ask·ask-live·both·old), `app/test/e2e/my-channel.mjs`
