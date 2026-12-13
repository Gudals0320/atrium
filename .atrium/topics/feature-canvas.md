# 기능 H·I: 단일 캔버스와 관계 표현, 그 밖의 기능
관할: 캔버스, 영역, 오버뷰, 붙여 묶기, 크기와 정리, @all, 출력 보기, Thread, 메모, 칸반, 루프, 예약, 세션 맵, 설정, 트레이, `backend/src/canvas-ops.mjs`, `backend/src/canvas.mjs`, `app/src/renderer/lib/top-pills.js`, `app/src/renderer/lib/view-settle.js`, `backend/src/dock-tree.mjs`, `app/src/renderer/lib/dock-links.js`, `backend/src/schedule-board.mjs`, `backend/src/watch-run.mjs`, `app/src/renderer/SummaryColumn.jsx`, `app/src/renderer/MapCard.jsx`, `app/src/renderer/MissionLineage.jsx`, `app/src/renderer/MobileMap.jsx`, `app/src/renderer/lib/mission-lineage.js`, `app/src/renderer/lib/map-links.js`, `backend/src/mission.mjs`, `app/src/main/tray.mjs`, `app/src/main/gpu-purge.mjs`, `app/src/main/login-item.mjs`, `app/src/renderer/{Canvas,Regions,Docks,Search,Output,Thread,Memo,Kanban,Loops,Mission,Settings}.jsx`, `app/src/renderer/Sched*.jsx`, `app/src/renderer/lib/{dock-*,search-ui,selbar,thread,memo-edit,schedules,repeat-panel,mission-*,items,empty-board,overview}.js`, `backend/src/{search,outputs,thread,memos,kanban,loops,schedules,settings,region-layout}.mjs`, `backend/src/texts/{schedules,items,canvas,settings}.mjs`

## 지금 기준

### H. 단일 캔버스와 관계 표현

- **H1 한 캔버스와 영역.** 모든 워크스페이스가 캔버스 하나에 영역(배경·이름표)으로 놓여 안의 노드·덩어리·메모·칸반·워크트리 상자를 감싼다. 이름표를 끌면 함께 옮기고(`workspace.move`) 겹치면 되돌린다. 새 세션은 정리가 놓을 자리에 선다(하위는 부모 줄, 부모 없는 세션은 영역 아래 줄 끝). 자리는 그 영역 안에서만 아래로 나무째 밀어 내고(영역이 커지면 영역째), 사람이 마지막 정리 뒤 끌어 옮긴 노드는 핀(meta `handMoved`, 정리하면 풀림)이라 밀지 않는다. 밀기가 못 푼 새 겹침은 새 노드·크기 바꾸기·워크트리 상자 뒤 안전망(`canvas-ops.mjs` settleOverlaps)이 아래로만 푼다. 부모 없는 세션 자리는 핀 꽂힌 뿌리를 나무째 피하고, 마지막 세션이 닫힌 빈 상자는 그 자리에 남는다. 새 워크스페이스는 겹치지 않는 빈자리(다른 폴더에 띄운 하위는 부모 영역 곁)에 생긴다. 가상 그룹은 구성 영역이 둘 이상 모이면 바깥 띠(`groupFrames`)로 그리고 함께 옮긴다(`group.shift`). 영역 계산과 빈자리는 순수 함수(`backend/src/canvas.mjs`, 창 공유)다.
- **H2 바로 가기.** 위 왼쪽은 사이드바 단추와 세션 n(누르면 세션 맵) · 작업 중 n · 작업 완료 n · 할 일 n · 응답 필요 n · 문제 n(세션 n 말고는 0이면 숨음, `lib/top-pills.js` PEOPLE_PILLS), 위 오른쪽은 상태(세션 맵 단추(연결 점 + "세션 맵")·기기·메모리·사용량·설정)이고, 좁으면 topFit으로 줄인다. 판 맞추기는 이름표가 알약 아래에 보이게 위를 비운다(`withTitleRoom`). 사이드바 머리에는 모두 접기·모두 열기가 있다. 찾기는 `Ctrl+F`, 검색(`search.query`)은 판 기록에서 세션마다 최선 결과를 준다. 고른 워크스페이스는 `viewWs`(7.2)이고 노드를 고르면 바뀐다.
- **H3 오버뷰.** 요약 얼굴(7.2)에 이름·상태·기다리는 질문·마지막 요청·마지막 답을 보인다. 글자는 배율과 함께 작아진다. 이름표와 노드 머리줄만 판의 `--lbl`(`lib/view-settle.js` labelScale)로 읽을 크기까지 되키우고, 터미널 얼굴의 머리줄은 커진 만큼 터미널 위 줄에 겹친다(칸·줄 수는 그대로). 기다리는 노드는 테두리 깜빡임, 일하는 노드는 회전 둘레, 쉬는 노드는 물러남으로 구분한다.
- **H4 바로 들어가기.** 노드를 누르면 그 노드(또는 덩어리)에 맞춰 옮긴다. 머리줄은 선택, 본문은 터미널 초점이고, 붙기 전 친 키는 모았다가 넣는다.
- **H5 붙여 묶기.** 두 노드 이상을 틈 없이 붙인 분할 나무다(`dock-tree.mjs`: 마디는 가로·세로 분할과 비율, 잎은 세션 노드, `docks.tree` JSON). `Ctrl`+끌기(또는 덩어리 가장자리 끌기)로 나누거나 붙이고, `Alt`+끌기나 메뉴로 뗀다. 덩어리 안 연결은 경계·둘레·머리줄 칩으로 보인다(`lib/dock-links.js`). 같은 저장소면 다른 워크트리도 붙여 칸마다 브랜치를 보인다(`atrium dock workers`).
- **H7 크기와 정리.** 크기는 방향 × 비율(16:9·4:3) × 단계(크게·보통·작게)다(`board.setSize`). 손 크기(meta `handSize`)는 크기만 지키고 자리는 밀기·정리를 따른다(자리는 `handMoved`만 지킨다). 넓어진 노드의 하위 열은 그만큼 오른쪽으로 간다(`shiftKidsRight`). "정리"(`board.arrange`, 손으로 실행)는 영역 안을 연결 따라 시키는 쪽을 왼쪽에 크게, 받는 쪽을 오른쪽에 작게 나무로 놓는다. 판 전체 정리는 캔버스 비율(`aspect`)과 영역 간 연결 무게를 점수로 매겨 영역 차례를 놓는다. 두 정리 모두 한 번 되돌릴 수 있다.
- **H8 `@all`.** 캔버스 전체 에이전트 세션(셸 제외)이다. `session.send`에 `workspace`(CLI `--ws`)를 주면 그 워크스페이스만 대상이다.

### I. 그 밖의 기능

- **I1 출력 보기.** 끝난 답이 길면(`output.long`) "출력 보기"로 마지막 답(hook 없으면 화면 답)을 오른쪽 창에 마크다운으로 보이고, 답장하거나 판 데이터 폴더 `outputs/`에 `.md`로 저장한다(사용자 저장소에는 쓰지 않음).
- **I2 Thread.** 명령 바와 루프가 보낸 글, 전달 상태, 완료 보고, 버려진 전달을 시간순으로 보관한다(판 알림·첫 지시·묶음 실행 지시 제외). 세션 거르기와 다시 보내기가 된다.
- **I3·I4 메모와 칸반.** 캔버스의 마크다운 메모와 열·카드 칸반(열 하나면 체크리스트)이다. 영역 안이나 옆에 놓으면 그 워크스페이스 소속이고, 카드를 세션에 이으면 상태 표시와 이동이 된다.
- **I5 루프.** 조건(주기, 쉴 때, 특정 글)에 따라 같은 지시를 거듭 보내고, 횟수·시간·특정 글·사람으로 멈춘다. 내 차례 세션은 건너뛰고 셸에는 못 건다. 백엔드가 다시 떠도 잇는다. 돈 시간은 OS 절전 틈을 빼고 세고, 때가 된 차례는 시간 멈춤보다 먼저 보낸다(P395). 배지·목록 상태는 선 아이콘(돌고 있음·멈춤·끝)이고 레일 "반복 · 예약" 패널에서 예약과 한 목록으로 보인다(I8). 대상 이름은 저장하지 않아 다시 뜬 뒤 세션 기록에서 채운다.
- **I8 예약.** 정한 때(`--in`·`--at`, 되풀이 `--every`, 옮겨 실은 Claude Code 예약은 5칸 cron)에 대상 세션에 글을 전달 대기열로 넣는다(`schedules.mjs`, `schedule-board.mjs`, 표 `schedules`). 시간은 벽시계라 꺼진 동안 밀리지 않고, 늦은 것은 `missed`(send·skip·ask)로, tick 틈은 절전으로 본다. 잠든 대상은 깨워 넣고 닫힌 대상은 failed로 건 쪽에 알리며, 글은 "[Atrium] 예약 #n(…)" 머리 뒤에 들어가고 일을 만들지 않는다. 에이전트는 `atrium schedule`(자기·일 하위), 사람은 `schedule.*` API다. 화면은 노드 머리 배지와 세션 목록, 세션 맵 카드·휴대폰 줄의 다음 때, 레일 "반복 · 예약" 패널(루프와 한 목록, 끝난 문제 줄은 `panelKeep` 동안 남김), 노드 ⋯ "예약 보내기…"다(P396·P407). 조건 예약(`--when "<명령>"`, `watch-run.mjs`)은 30초~1시간 간격으로 판 안 자식 프로세스(cleanEnv, 30초 상한, 동시 4)가 확인해 종료 코드 0이면 글과 출력 끝을 한 번 넣고 끝내며, 기본 24시간 안에 안 맞으면 한 줄 알린다. 만들기는 CLI만이다(P433).
- **I6 세션 맵.** `Tab`·위 오른쪽 세션 맵 단추로 여는 무한 캔버스 덮개다(입력칸·터미널·@목록에서는 원래 동작 `mapTabKey`). 사이드바 폴더(가상 그룹)마다 가로 띠, 띠 안에 워크스페이스 줄이고, 줄 안은 일 관계(K1) 기준 고정 칸(시작·n단계)이다. 솔로 세션은 시작 칸에 쌓고(`stack`), 동료는 같은 칸에서 이웃하며(`peerChain`, 가리면 `peerDetours`), 독립은 시작 칸과 계보 연결(고를 때만 선), 하위가 많은 세션 아래 절전 하위는 얇은 줄이다(`thinOrder`). 깊이 접기는 휴대폰 맵에만 있다. 폴더 띠는 여러 열로 흘리고(띠는 열을 가로지르지 않음) 그 배열을 기기에 기억한다(`mapPlan`). 처음에는 오늘 먼저인 폴더 차례를 판 비가 목표 비(`SHEET.ASPECT`)에 가장 가까운 열 수로 나누고(`pickColumns`·`splitUnits`), 그 뒤로는 배율·창 크기·상태·카드 높이로 바꾸지 않는다. 새 띠는 가장 짧은 열 끝에 넣고, 판 비가 크게 어긋날 때만(`PLAN.DRIFT`) 지금 차례대로 다시 나눈다. 처음 화면은 카드가 읽히는 배율로 응답 필요·오류·가장 바쁜 띠를 열고, 맞춤은 판 전체다. 휠은 커서 둘레 확대·축소, 판 옮기기는 끌기·화살표다.
  - 카드는 이름·상태·시간(내 채널이면 이름 줄 오른쪽 끝 ★, 멀리 타일은 이름 뒤 ★) / 역할·하네스·모델 / 지금 일 / 배지다(판 알림은 제외 `isBoardNotice`). 누르기는 `@태그`(열린 할 일이 있으면 답하기 창), 더블클릭은 판의 그 세션으로 이동, 입력은 맵을 연 채 보낸다. `Alt`+끌기로 워크스페이스를 폴더 사이로(`group.move`), 세션 관계를 바꾼다(`relation.set`, 고리 거절). 머리 글(폴더 기둥·줄 머리·구분 줄)의 자리는 배율과 상관없이 자리 계단(`LABEL.ROOM`) 글 크기로 한 번 잡고, 글은 매 프레임 그 자리 안에서 transform으로 맞춘다(`labelFit`). 휴대폰 맵은 바탕 글 그대로다. 요약 열(`SummaryColumn.jsx`: 응답 필요·작업 중·작업 완료 묶음과 바닥의 선 범례)과 사이드바 선택이 그 카드로 간다.
  - 늘 그리는 선은 같은 워크스페이스 안 일 부모 → 하위 나무 선뿐이다. 동료·역할·요청·독립 연결과 다른 워크스페이스로 넘어가는 모든 선(하위 포함)은 카드 왼쪽 위 연결 표지(상대 하나면 `↔ @이름 · 워크스페이스`, 여럿이면 `↔ n`)로 보인다. 표지를 누르면 상대가 하나일 때 그 카드로 옮겨 가 반짝이고, 여럿이면 목록을 연다. 카드를 고르거나(@태그) 마우스를 올리면 그 카드의 숨은 선을 그리고 상대 카드를 점선으로 빛낸다. 멀리 단계에서는 타일 줄의 `↔ n`이 표지이고, 배치와 길 찾기는 숨은 선도 센다(`linkHot`·`linkBadges`, 선의 `hidden`). 휴대폰 맵은 올리기 대신 표지를 누르면 그 카드를 고르고(`lib/map-links.js` `useTapLinks`) 빈 곳을 누르면 푼다. 범례는 하위 · ↔ 고르면 보임 · 그 뒤 고를 때만 그리는 종류 순이다(2026-12-12 사용자 결정, 영역을 가로지르는 선과 쌓인 동료 점선이 맵을 덮었다) [`app/test/map-links-lib.test.mjs`, `app/test/e2e/map-links.mjs`].
  - 카드(`Card`·`cardFacts`)·빛 층·작업 완료 표는 판 store 없는 `MapCard.jsx`에 있고 판에 기대는 표식은 parts로 받는다(PC는 `MissionLineage.jsx`, 휴대폰은 `MobileMap.jsx`). 배치 `lib/mission-lineage.js`, 그래프 `mission.mjs`(구조가 바뀔 때만 다시 읽고 카드 객체를 다시 씀).
- **I7 설정과 트레이 상주.** 설정(`settings`)은 트레이 상주, 보관(J), 호출자(F6), 잠재우기 시간, `workLight` 등이며 터미널 탭에 hc 정보와 옛 판 옮기기 표(J8)가 있다. 화면·터미널 배율은 창 프로필에 둔다. 트레이 아이콘은 앱이 도는 동안 늘 있고, 트레이(`app/src/main/tray.mjs`)는 백엔드에 따로 붙어 상주(기본 켬) 때 창을 닫아도 남아 OS 알림을 띄운다. 창을 숨기면 GPU 풀을 비운다(`gpu-purge.mjs`). 설정 › 일반 "Windows에 로그인하면 Atrium 켜기"(기본 끔, 설치 판만, `login-item.mjs`)는 지금 버전 electron.exe를 `--tray-start`로 로그인 항목에 두고 켜져 있으면 뜰 때마다 다시 등록한다. `--tray-start`는 창 없이 트레이와 백엔드를 띄운다.
- **I9 셸과 판에 올린 패널의 복구.** 서버 재시작 뒤 패널이 남으면 같은 노드로 둔다(에이전트 없으면 셸). 없어지면 J1을 따른다. 셸에서 돌던 명령은 "끊긴 명령"으로 남기고 셸 화면은 `recent_unwrapped`로 읽는다.

## 불변식과 함정

- 이관 때 문장을 옮기지 않아, 이 주제의 불변식·함정은 위 `지금 기준` 안에 원문 순서대로 있다.

## 원문 입구

- 코드: 관할 줄의 경로와 본문의 백틱 경로.
- 단위: P395, P396, P407, P433
- 옛 작업 기록(대표): `.atrium/private/log/p433-watch-schedule.md`, `.atrium/private/log/p407-repeat-schedule-panel.md`, `.atrium/private/log/p396-board-schedule.md`, `.atrium/private/log/p395-sleep-scheduled.md`, `.atrium/private/log/p249-remove-old-rig.md`, `.atrium/private/log/p202-map-folder-order.md`, `.atrium/private/log/p198-rig-band-map.md`, `.atrium/private/log/p197-rig-band-data.md`
