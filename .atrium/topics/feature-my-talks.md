# 기능 I6: 내 대화
관할: 내 대화, my talks, 내 채널, ★, 대화 칸, 타일, 세션 맵(없앰), `app/src/renderer/MyTalks.jsx`, `app/src/renderer/my-talks.css`, `app/src/renderer/talk-common.css`, `app/src/renderer/talk-store.js`, `app/src/renderer/TalkAsk.jsx`, `app/src/renderer/MobileTalks.jsx`, `app/src/renderer/mobile-talks.css`, `app/src/renderer/PhoneTalks.jsx`, `app/src/renderer/SessionMarks.jsx`, `app/src/renderer/lib/my-talks.js`, `app/src/renderer/lib/talk-text.js`, `app/src/renderer/lib/session-face.js`, `app/src/renderer/lib/bg-work.js`, `backend/src/session-channel.mjs`, `backend/src/human-told.mjs`

## 지금 기준

- **무엇인가.** 사람이 고른 세션(★, `sessions.channel`)을 늘 모두 펼쳐 두고 바로 이야기하는 둘째 화면이다. 캔버스와 `Tab`이나 위 오른쪽 스위치로 오간다(입력칸·터미널에서 Tab은 원래 동작, `lib/keys.js` `viewTabKey`). 앱은 늘 캔버스로 열린다. 스위치에는 내 차례 수가 있다. 여는 동안 캔버스는 터미널도 읽기 화면도 붙이지 않는다.
- **고르기와 차례.** ★는 사람만 켜고 끈다: "대화 더하기", 타일의 ⋯, 노드 ⋯ 메뉴, 사이드바 세션 메뉴, 휴대폰의 세션 목록·이름 패널·더하기. 차례는 판이 가지고(`channel_pos`, `session.channelOrder`) PC와 휴대폰이 같다. 새것은 맨 뒤이고 PC에서 타일을 끌어 바꾼다. 닫힌 세션은 보이지 않는다. 차례가 없던 옛 ★는 판을 켤 때 ★를 단 때(모르면 만든 때) 순으로 한 번 적는다(`settleChannel`).
- **상태.** 순수 함수 하나(`lib/my-talks.js` `talkState`)를 PC와 휴대폰이 같이 쓴다: 내 차례(터미널 질문·권한, 오류, 열린 결정·확인 카드) > 작업 중 > 새 답 > 절전 중 > 마지막 답. 열린 카드는 일하는 중에도 내 차례이고, 부모가 맡은 하위 질문은 아니다. 가장 오래 기다린 내 차례 하나만 진한 노랑이다. 새 답은 보이기만 해서는 꺼지지 않는다: 누르기, 세로 스크롤, 글쓰기, 키나 밀기로 와서 1초 머물기.
- **시킨 일과 지금 줄.** 시킨 일은 사람이 마지막에 보낸 글이다(`human-told.mjs`, 다른 세션 글과 짧은 대꾸는 뺌). 지금 줄은 내 차례면 질문, 작업 중이면 하는 일, 아니면 마지막 답의 앞부분이다(`lib/talk-text.js`).
- **질문 확인 중.** 묻는 말로 끝난 답은 3분 뒤 자동 카드가 되므로(feature-notice A6) 그동안 판이 `askSoon`을 싣고 타일은 노랑이 아닌 조용한 "질문 확인 중"이다. 판에 저장하지 않으므로 그사이 백엔드가 다시 뜨면 이 말도 카드도 없다.
- **보내기.** 이 화면의 입력칸 글은 `session.send`에 `from: 'pane'`이 붙고, 터미널에 직접 친 글처럼 그 세션의 결정·확인 카드를 닫는다(답한 곳 `pane`, 다시 열 수 있음). 명령 바 글과 오류의 "이어서 해 달라고 하기"는 닫지 않고, 뜬 지 10초가 안 된 자동 카드는 남긴다(`AUTO_FRESH_MS`: 보기 전에 쓰던 글). 열린 카드는 입력칸 위에서 보기를 눌러 답하고, 오류와 함께 있으면 둘 다 보인다(`TalkAsk.jsx`). 보내고 대기 중인 글의 취소는 PC에서는 캔버스의 명령 바에 있다.
- **PC 배치.** 위 줄은 모든 대화의 타일, 아래는 대화 칸이다. 넷 이하면 칸마다 340px만 되어도 모두 펴고 타일이 곧 칸 머리다. 많으면 460px 넘는 칸을 들어가는 만큼 놓고 옆으로 민다(타일 누르기, 화살표, Shift+휠, 머리 끌기). 좁은 타일은 프로젝트 이름을 온전히 두고 세션 이름을 줄이며, 같은 프로젝트가 둘이면 세션 이름이 읽혀야 한다.
- **칸.** 대화는 읽기 화면(`ReadView.jsx`)이다. 보이는 칸과 양옆 하나씩만 살려 두고, 내려간 칸의 쓰던 글과 읽던 자리는 `talk-store.js`가 쥔다(글은 창을 다시 읽어도 남음). 글을 쓰는 중에 다른 기기에서 ★가 더해져도 초점은 그대로다. 읽기 화면이 없는 종류는 터미널을 보이고, 이 화면에서 답할 수 없는 질문에는 "터미널에서 답하기"가 있다.
- **백그라운드 n.** 읽기 화면은 뒤 일을 대화 끝에 스스로 적으므로, 터미널로 보는 곳(캔버스 노드 머리, 터미널로 연 칸의 타일)에만 단다(`SessionMarks.jsx` BgBadge).
- **휴대폰.** 셋째 탭이다. 첫 화면은 ★ 모두의 카드가 한 화면에 들고(390·320px, 12개까지), 누르면 위에 전환 단추가 모두 있고 아래 대화가 옆으로 하나씩 넘어간다. 왼쪽 끝 24px에서 시작한 밀기는 받지 않는다(iOS 뒤로 가기). 살려 두는 대화는 지금 것과 양옆이고 터미널은 지금 것에만 붙는다. 답할 카드가 있으면 "터미널에서 답하기" 띠는 뺀다. 옛 고정(`mt.mobilePins`)은 기기마다 한 번 ★로 옮기고 지운다.
- **옛 휴대폰 화면(`Phone.jsx`).** 판 묶음으로 연 태블릿 창이 휴대폰 폭으로 좁아질 때만 나온다. 첫 화면은 ★ 카드와 다른 열린 세션의 목록이고(밀기 없음), 머리의 깃발 단추가 목표 레인 시트를 연다.
- **세션 맵은 없앴다(2026-12-29).** 세션 수 알약은 사이드바를, 사이드바·예약의 세션은 캔버스의 그 카드를 연다. 관계 바꾸기(하위·동료·독립)는 선 메뉴에 있다. 맵을 적어 둔 옛 휴대폰 탭은 내 대화로 열린다.

## 불변식과 함정

- 칸의 DOM 자리를 옮기면 스크롤이 맨 위로 간다. 차례는 CSS `order`로만 준다.
- 부모의 `touch-action`은 안쪽 스크롤 칸을 넘지 못한다. 휴대폰은 `.rv` 안 전부가 `pan-y`이고, 옆으로 넘치는 표·코드는 JS가 민다.
- 멀리 밀 때 지나치는 칸은 살리지 않는다(머리만 보임).
- 새 상태나 말을 더할 때는 `talkState`·`nowLine`에만 더한다. 화면마다 따로 셈하면 PC와 휴대폰이 어긋난다.

## 원문 입구

- 코드: 관할 줄의 경로와 본문의 백틱 경로.
- 시험: `app/test/my-talks-lib.test.mjs`, `app/test/session-face-lib.test.mjs`, `app/test/bg-work-lib.test.mjs`, `backend/test/my-talks.test.mjs`, `app/test/e2e/my-talks.mjs`(pc·phone·old), `app/test/e2e/my-channel.mjs`
