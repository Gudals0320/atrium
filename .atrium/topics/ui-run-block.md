# 읽기 화면의 도는 일 덩어리와 지금 줄
관할: 도는 일, 서브에이전트 줄, 백그라운드 셸, 뒤 일, 생각하는 중, 지금 줄, `app/src/renderer/RunBlock.jsx`, `app/src/renderer/run-block.css`, `app/src/renderer/lib/run-block.js`, `backend/src/bg-tasks.mjs`, `backend/src/subagent-now.mjs`, 읽기 화면 전체는 [ui](ui.md)

## 지금 기준

- **한 덩어리.** 맨 아래 칸(과 묻는 상자) 바로 위에 서브에이전트, 백그라운드 셸(감시 포함), 모더레이터, 워커 차례로 붙박이로 보인다(읽기 전용, 2026-12-30 사용자). 앞의 둘은 읽기 화면이 있는 모든 곳, 모더레이터와 워커는 "내 대화"에서만이다([feature-my-talks-crew](feature-my-talks-crew.md)). 모양은 본문의 도구 줄과 같다(띠와 선 없이 같은 바탕·양 끝·글자).
- **줄.** 상태(도는 것은 돌아가는 표시)·이름·지금 하는 일·시간이고 셸은 이름과 시간이다. 서브에이전트와 셸의 줄을 누르면 잘린 글이 다 보인다. 하나뿐인 종류는 머리줄 없이 그 줄만 있다. 도는 것이 없는 종류는 자리가 없고, 모두 없으면 덩어리도 없다.
- **접기.** 여섯 줄 안이면 모두 보인다. 넘치면 줄이 많은 종류부터 수를 적은 머리줄로 접고, 답을 기다리거나 오류로 멈춘 줄은 남긴다. 머리줄을 누르면 그 자리에서 펴고 접는다(목록은 칸 높이의 40%까지).
- **한 줄.** 휴대폰과 낮거나 좁은 칸은 종류와 수만 적은 한 줄(기다림·오류의 수는 제 색)이고 누르면 목록이 열린다. 휴대폰은 대화 끝 아래에 20px을 늘 비운다.
- **서브에이전트.** Claude Code와 Codex. 첫 갈래가 시작할 때 나오고, 모두 끝나고 턴이 답을 내면 사라지며, 턴이 끝나도 백그라운드 갈래가 돌면 남는다.
- **턴이 끝나고 뒤 일만 돌 때.** 대화는 끝난 턴과 같다("끝남"과 걸린 시간, 멈추기 없음, 보통 보내기). 뒤 일은 덩어리에만 있고, 세션이 스스로 다시 시작하면 "생각하는 중"이 돌아온다. 카드와 타일의 말은 따로다.
- **지금 줄.** 도는 명령이면 "명령 실행 중"과 그 명령의 이름·시간, 뒤 일을 기다리는 도구나 잠자는 명령이면 "기다리는 중"이다. "압축하는 중"은 세션이 정말 압축을 기다릴 때만이다([state](state.md)). 아무것도 모르면 "생각하는 중"이다.

## 불변식과 함정

- 뒤 일만 남았는지는 판의 `rest` 하나로 정한다. 창이 상태와 뒤 일의 수로 따로 셈하지 않는다.
- 하위 에이전트가 스스로 돌리는 명령(`sub`)과 예약(타이머·cron)은 셸에 세지 않는다. 하위 에이전트는 셸로 다시 세지 않는다.
- Claude Code의 async REPL에서는 명령이 제 timeout 뒤에 뒤로 가고, 그때의 `PostToolUse`에도 `backgroundTaskId`가 있다.

## 원문 입구

- 코드: 관할 줄의 경로, 지금 줄은 `app/src/renderer/lib/read-view.js` `nowRow`, 자료는 `backend/src/read-view.mjs`(`subs`, `now`, `bgEnded`)와 `backend/src/phone.mjs` `rowOf`.
- 시험: `app/test/run-block-lib.test.mjs`, `app/test/read-view-lib.test.mjs`, `backend/test/bg-tasks.test.mjs`, `backend/test/compact-behind.test.mjs`, `app/test/e2e/run-block.mjs`(pc·phone·live)
