# 기능 H·I: 단일 캔버스와 관계 표현, 그 밖의 기능
관할: 캔버스, 영역, 오버뷰, 붙여 묶기, 크기와 정리, arrange, @all, 출력 보기, Thread, 메모, 칸반, 예약, 설정, 트레이, `backend/src/canvas-ops.mjs`, `backend/src/canvas.mjs`, `app/src/renderer/lib/top-pills.js`, `app/src/renderer/lib/view-settle.js`, `backend/src/dock-tree.mjs`, `app/src/renderer/lib/dock-links.js`, `backend/src/schedule-board.mjs`, `backend/src/watch-run.mjs`, `app/src/main/tray.mjs`, `app/src/main/gpu-purge.mjs`, `app/src/main/login-item.mjs`, `app/src/renderer/{Canvas,Regions,Docks,Search,Output,Thread,Memo,Kanban,Settings}.jsx`, `app/src/renderer/Sched*.jsx`, `app/src/renderer/lib/{dock-*,search-ui,selbar,thread,memo-edit,schedules,repeat-panel,items,empty-board,overview}.js`, `backend/src/{search,outputs,thread,memos,kanban,loops-retired,schedules,settings,region-layout}.mjs`, `backend/src/texts/{schedules,items,canvas,settings}.mjs`

## 지금 기준

### H. 단일 캔버스와 관계 표현

- **H1 한 캔버스와 영역, H5 붙여 묶기, H7 크기와 정리.** 순수 계산은 `backend/src/canvas.mjs`(창도 같이 쓴다)와 `dock-tree.mjs`, 판 기록을 바꾸는 일은 `canvas-ops.mjs`다. 놓기·밀기·겹침 풀기의 순서와 까닭은 그 주석에 있다.
- **H2 바로 가기, H3 오버뷰, H4 바로 들어가기.** 위 알약은 `lib/top-pills.js`, 검색은 `search.mjs`·`lib/search-ui.js`, 축소할 때의 글자 크기와 다시 그리기는 `lib/view-settle.js`다. 화면 구조의 결정은 BRIEF "화면 구조"·"관계 표현" 행이다.
- **H8 `@all`.** 캔버스 전체의 에이전트 세션(셸 제외)이고, CLI `--ws`로 워크스페이스 하나로 좁힌다.

### I. 그 밖의 기능

- **I1 출력 보기** `outputs.mjs`, **I2 Thread** `thread.mjs`, **I3·I4 메모와 칸반** `memos.mjs`·`kanban.mjs`, **I7 설정과 트레이** `settings.mjs`·`app/src/main/tray.mjs`, **I8 예약** `schedules.mjs`(규칙)·`schedule-board.mjs`(판에 붙이기)·`watch-run.mjs`(조건 확인)를 본다.
- **I5 루프는 걷었다.** 되풀이는 예약(I8 `--every`)이 맡는다. `loops` 표의 옛 줄은 지우지 않고 읽기만 한다(`loops-retired.mjs`).
- **I6 내 대화**(둘째 화면)는 [feature-my-talks.md](feature-my-talks.md)가 정본이다. 세션 맵은 없앴다.

## 불변식과 함정

### 자리

- 사람이 마지막 정리 뒤 끌어 옮긴 노드(핀, meta `handMoved`)는 자동으로 밀지 않는다. 손으로 정한 크기(`handSize`)는 크기만 지키고 자리는 지키지 않는다.
- 자동 밀기는 아래로만, 나무째 민다. 전부터 겹쳐 있던 쌍은 사람이 둔 자리라 풀지 않는다(`settleOverlaps`).
- 노드가 넓어지면 그 하위 열도 오른쪽으로 옮긴다. 전에는 덮인 하위가 줄에서 빠져 그 뒤 밀기가 옮기지 않았다(P362).
- 마지막 세션이 닫힌 워크트리 상자는 그때의 자리를 저장한다. 전에는 처음 선 자리로 돌아가 그사이 선 노드와 겹쳤다(P362).
- 정리는 사람이 누를 때만 하고 한 번 되돌릴 수 있다. 내 채널(★) 세션은 영역 왼쪽 위 첫 열에 세우고, ★가 없는 영역의 배치는 그대로여야 한다(2026-12-13 사용자).

### 화면

- 판을 움직이는 동안에는 세션 노드를 다시 그리지 않고 멈춘 뒤 한 번만 바꾼다. 움직이는 중의 얼굴 바꾸기가 React 렌더의 절반을 넘었다(P319 측정, P324).
- 검색의 Enter와 누르기는 지금 검색어의 결과일 때만 간다. 전에는 검색어를 바꾸고 바로 Enter를 치면 옛 결과로 갔다.
- 메모 저장이 실패하면 초안을 남기고 창의 글을 저장 전으로 되돌린다. 전에는 같은 글로 다시 완료하면 "바뀐 것 없음"으로 저장을 건너뛰었다.
- 출력 저장은 판 데이터 폴더에만 한다. 사용자 저장소에는 쓰지 않는다.
- 대기 중에 고친 글은 받는 이마다 다를 수 있다. 다시 보내기와 복사는 모두에게 같은 고친 글이면 그 글을, 서로 다르면 원문을 쓰고, 고친 글은 그 받는 이의 줄에서 따로 다시 보낸다(`itemText`).

### 예약

- 시간은 벽시계다. 판이나 PC가 꺼져 있던 동안 밀리지 않고, 놓친 차례는 하나로 묶어 한 번만 처리한다.
- 예약은 잠재우기를 막지 않는다. 그때 깨우는 것이 요점이다. 예약 글은 일을 만들지 않는다.
- 조건 예약(`--when`)은 CLI로만 만든다. 창·휴대폰 API에 열면 휴대폰에서 임의 명령을 실행하는 길이 된다(P433). 확인 명령에는 판 토큰과 비밀 변수를 넘기지 않는다. 확인 명령은 판이 하네스 밖에서 돌리므로 `atrium schedule` 허용만으로 돌게 두지 않는다: 지금 bypassPermissions인 세션(과 승인을 끄고 띄웠거나 승인 체계가 없는 하네스)이 아니면 사람이 결정 카드에서 명령 글을 보고 승인한 뒤에만 돈다(`needsOk`, 모르는 방식은 묻는다). PowerShell은 `$false`를 돌려줘도 0으로 끝나므로 마지막 결과가 `$false`면 안 맞음으로 친다(`powershellCheck`). 승인을 묻는 세션이 `atrium child`로 승인 없는 워커(AGY·omo·pi·SDK)를 띄우는 것은 막지 않는다(사람이 정함: 띄울 때마다 승인을 누르게 된다).

### 트레이

- 트레이는 백엔드가 없어도 띄우지 않고 다시 붙기만 한다. 띄우면 백엔드를 끄는 순서를 막는다.
- 다시 붙는 타이머는 하나만 둔다. 전에는 두 곳이 걸어 연결이 둘로 늘었다.
- 알림 열쇠는 창의 것을 함께 쓴다. 따로 두었을 때는 부모가 처리 중인 하위 질문을 먼저 알리고, 정작 사람에게 올라올 때 건너뛰었다.
- 창을 숨길 때 GPU 메모리를 비우려면 페이지를 먼저 내리고, 지난번과 다른 단계의 압박 신호를 보내야 듣는다(`gpu-purge.mjs`).
- 로그인할 때 켜기는 설치 판에서만 된다. 개발용 판이 사용자의 로그인 항목을 바꾸지 않게 한다. 지금 버전 경로로 뜰 때마다 다시 등록한다.

### 셸 복구(I9)

- 터미널 서버가 다시 뜨면 셸에서 돌던 명령도 끝난다. 다시 띄운 셸은 쉬는 것처럼 보이므로 "끊긴 명령"을 남긴다. 패널이 없어졌으면 J1을 따른다.

## 원문 입구

- 코드: 관할 줄의 경로와 본문의 백틱 경로.
- 시험: `backend/test/arrange-channel.test.mjs`(정리), `app/test/search-stale-lib.test.mjs`(검색), `app/test/memo-retry-lib.test.mjs`(메모), `backend/test/thread-edit.test.mjs`(고친 글)
- 단위: P395, P396, P407, P433
- 옛 작업 기록(대표): `.atrium/private/log/p433-watch-schedule.md`, `.atrium/private/log/p407-repeat-schedule-panel.md`, `.atrium/private/log/p396-board-schedule.md`, `.atrium/private/log/p395-sleep-scheduled.md`, `.atrium/private/log/p249-remove-old-rig.md`, `.atrium/private/log/p202-map-folder-order.md`, `.atrium/private/log/p198-rig-band-map.md`, `.atrium/private/log/p197-rig-band-data.md`
