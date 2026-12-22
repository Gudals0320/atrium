# 기능 H·I: 단일 캔버스와 관계 표현, 그 밖의 기능
관할: 캔버스, 영역, 오버뷰, 붙여 묶기, 크기와 정리, arrange, @all, 출력 보기, Thread, 메모, 칸반, 루프, 예약, 설정, 트레이, `backend/src/canvas-ops.mjs`, `backend/src/canvas.mjs`, `app/src/renderer/lib/top-pills.js`, `app/src/renderer/lib/view-settle.js`, `backend/src/dock-tree.mjs`, `app/src/renderer/lib/dock-links.js`, `backend/src/schedule-board.mjs`, `backend/src/watch-run.mjs`, `app/src/main/tray.mjs`, `app/src/main/gpu-purge.mjs`, `app/src/main/login-item.mjs`, `app/src/renderer/{Canvas,Regions,Docks,Search,Output,Thread,Memo,Kanban,Loops,Settings}.jsx`, `app/src/renderer/Sched*.jsx`, `app/src/renderer/lib/{dock-*,search-ui,selbar,thread,memo-edit,schedules,repeat-panel,items,empty-board,overview}.js`, `backend/src/{search,outputs,thread,memos,kanban,loops,schedules,settings,region-layout}.mjs`, `backend/src/texts/{schedules,items,canvas,settings}.mjs`

## 지금 기준

### H. 단일 캔버스와 관계 표현

- **H1 한 캔버스와 영역.** 모든 워크스페이스가 캔버스 하나에 영역(배경·이름표)으로 놓여 안의 노드·덩어리·메모·칸반·워크트리 상자를 감싼다. 이름표를 끌면 함께 옮기고(`workspace.move`) 겹치면 되돌린다. 새 세션은 정리가 놓을 자리에 선다(하위는 부모 줄, 부모 없는 세션은 영역 아래 줄 끝). 자리는 그 영역 안에서만 아래로 나무째 밀어 내고(영역이 커지면 영역째), 사람이 마지막 정리 뒤 끌어 옮긴 노드는 핀(meta `handMoved`, 정리하면 풀림)이라 밀지 않는다. 밀기가 못 푼 새 겹침은 새 노드·크기 바꾸기·워크트리 상자 뒤 안전망(`canvas-ops.mjs` settleOverlaps)이 아래로만 푼다. 부모 없는 세션 자리는 핀 꽂힌 뿌리를 나무째 피하고, 마지막 세션이 닫힌 빈 상자는 그 자리에 남는다. 새 워크스페이스는 겹치지 않는 빈자리(다른 폴더에 띄운 하위는 부모 영역 곁)에 생긴다. 가상 그룹은 구성 영역이 둘 이상 모이면 바깥 띠(`groupFrames`)로 그리고 함께 옮긴다(`group.shift`). 영역 계산과 빈자리는 순수 함수(`backend/src/canvas.mjs`, 창 공유)다.
- **H2 바로 가기.** 위 왼쪽은 사이드바 단추와 세션 n(누르면 세션 맵) · 작업 중 n · 작업 완료 n · 할 일 n · 응답 필요 n · 문제 n(세션 n 말고는 0이면 숨음, `lib/top-pills.js` PEOPLE_PILLS), 위 오른쪽은 상태(세션 맵 단추(연결 점 + "세션 맵")·기기·메모리·사용량·설정)이고, 좁으면 topFit으로 줄인다. 판 맞추기는 이름표가 알약 아래에 보이게 위를 비운다(`withTitleRoom`). 사이드바 머리에는 모두 접기·모두 열기가 있다. 찾기는 `Ctrl+F`, 검색(`search.query`)은 판 기록에서 세션마다 최선 결과를 주고, Enter·누르기는 지금 검색어의 결과일 때만 간다(기다리는 중의 Enter는 새 결과의 첫 줄로) [`app/test/search-stale-lib.test.mjs`]. 고른 워크스페이스는 `viewWs`(7.2)이고 노드를 고르면 바뀐다.
- **H3 오버뷰.** 요약 얼굴(7.2)에 이름·상태·기다리는 질문·마지막 요청·마지막 답을 보인다. 글자는 배율과 함께 작아진다. 이름표와 노드 머리줄만 판의 `--lbl`(`lib/view-settle.js` labelScale)로 읽을 크기까지 되키우고, 터미널 얼굴의 머리줄은 커진 만큼 터미널 위 줄에 겹친다(칸·줄 수는 그대로). 기다리는 노드는 테두리 깜빡임, 일하는 노드는 회전 둘레, 쉬는 노드는 물러남으로 구분한다.
- **H4 바로 들어가기.** 노드를 누르면 그 노드(또는 덩어리)에 맞춰 옮긴다. 머리줄은 선택, 본문은 터미널 초점이고, 붙기 전 친 키는 모았다가 넣는다.
- **H5 붙여 묶기.** 두 노드 이상을 틈 없이 붙인 분할 나무다(`dock-tree.mjs`: 마디는 가로·세로 분할과 비율, 잎은 세션 노드, `docks.tree` JSON). `Ctrl`+끌기(또는 덩어리 가장자리 끌기)로 나누거나 붙이고, `Alt`+끌기나 메뉴로 뗀다. 덩어리 안 연결은 경계·둘레·머리줄 칩으로 보인다(`lib/dock-links.js`). 같은 저장소면 다른 워크트리도 붙여 칸마다 브랜치를 보인다(`atrium dock workers`).
- **H7 크기와 정리.** 크기는 방향 × 비율(16:9·4:3) × 단계(크게·보통·작게)다(`board.setSize`). 손 크기(meta `handSize`)는 크기만 지키고 자리는 밀기·정리를 따른다(자리는 `handMoved`만 지킨다). 넓어진 노드의 하위 열은 그만큼 오른쪽으로 간다(`shiftKidsRight`). "정리"(`board.arrange`, 손으로 실행)는 영역 안을 연결 따라 시키는 쪽을 왼쪽에 크게, 받는 쪽을 오른쪽에 작게 나무로 놓는다. 판 전체 정리는 캔버스 비율(`aspect`)과 영역 간 연결 무게를 점수로 매겨 영역 차례를 놓는다. 두 정리 모두 한 번 되돌릴 수 있다. 정리에서 내 채널(★) 세션은 영역 왼쪽 위 첫 열에 위→아래(정리 전 위→아래, 같으면 띄운 순서)로 서고 나머지는 그 오른쪽에 놓는다(★가 일 부모면 나무째, ★가 든 덩어리는 덩어리째, 워크트리 상자 안은 그대로, ★ 없는 영역은 배치가 같다. 2026-12-13 사용자) [`backend/test/arrange-channel.test.mjs`].
- **H8 `@all`.** 캔버스 전체 에이전트 세션(셸 제외)이다. `session.send`에 `workspace`(CLI `--ws`)를 주면 그 워크스페이스만 대상이다.

### I. 그 밖의 기능

- **I1 출력 보기.** 끝난 답이 길면(`output.long`) "출력 보기"로 마지막 답(hook 없으면 화면 답)을 오른쪽 창에 마크다운으로 보이고, 답장하거나 판 데이터 폴더 `outputs/`에 `.md`로 저장한다(사용자 저장소에는 쓰지 않음).
- **I2 Thread.** 명령 바와 루프가 보낸 글, 전달 상태, 완료 보고, 버려진 전달을 시간순으로 보관한다(판 알림·첫 지시·묶음 실행 지시 제외). 세션 거르기와 다시 보내기가 된다. 대기 중에 고친 글(`delivery.update`, `prompt --replace`)은 받는 이 결과(`thread_results.text`)에 남아, 다시 보내기·고쳐 보내기·복사는 받는 이가 모두 같은 글이면 그 글, 일부만 고쳤으면 원문과 받는 이별 고친 글을 따로 쓴다 [`backend/test/thread-edit.test.mjs`]. 창은 300줄을 두고 이전 기록으로 읽은 만큼 600줄까지 남긴다(`lib/thread.js` mergeThread).
- **I3·I4 메모와 칸반.** 캔버스의 마크다운 메모와 열·카드 칸반(열 하나면 체크리스트)이다. 영역 안이나 옆에 놓으면 그 워크스페이스 소속이고, 카드를 세션에 이으면 상태 표시와 이동이 된다. 메모 저장이 실패하면 편집 칸에 초안을 남기고 창의 글을 저장 전으로 되돌린다(같은 글로 다시 완료하면 다시 저장) [`app/test/memo-retry-lib.test.mjs`].
- **I5 루프.** 조건(주기, 쉴 때, 특정 글)에 따라 같은 지시를 거듭 보내고, 횟수·시간·특정 글·사람으로 멈춘다. 내 차례 세션은 건너뛰고 셸에는 못 건다. 백엔드가 다시 떠도 잇는다. 돈 시간은 OS 절전 틈을 빼고 세고, 때가 된 차례는 시간 멈춤보다 먼저 보낸다(P395). 배지·목록 상태는 선 아이콘(돌고 있음·멈춤·끝)이고 레일 "반복 · 예약" 패널에서 예약과 한 목록으로 보인다(I8). 대상 이름은 저장하지 않아 다시 뜬 뒤 세션 기록에서 채운다.
- **I8 예약.** 정한 때(`--in`·`--at`, 되풀이 `--every`, 옮겨 실은 Claude Code 예약은 5칸 cron)에 대상 세션에 글을 전달 대기열로 넣는다(`schedules.mjs`, `schedule-board.mjs`, 표 `schedules`). 시간은 벽시계라 꺼진 동안 밀리지 않고, 늦은 것은 `missed`(send·skip·ask)로, tick 틈은 절전으로 본다. 잠든 대상은 깨워 넣고 닫힌 대상은 failed로 건 쪽에 알리며, 글은 "[Atrium] 예약 #n(…)" 머리 뒤에 들어가고 일을 만들지 않는다. 에이전트는 `atrium schedule`(자기·일 하위), 사람은 `schedule.*` API다. 화면은 노드 머리 배지와 세션 목록, 세션 맵 카드·휴대폰 줄의 다음 때, 레일 "반복 · 예약" 패널(루프와 한 목록, 끝난 문제 줄은 `panelKeep` 동안 남김), 노드 ⋯ "예약 보내기…"다(P396·P407). 조건 예약(`--when "<명령>"`, `watch-run.mjs`)은 30초~1시간 간격으로 판 안 자식 프로세스(cleanEnv, 30초 상한, 동시 4)가 확인해 종료 코드 0이면 글과 출력 끝을 한 번 넣고 끝내며, 기본 24시간 안에 안 맞으면 한 줄 알린다. 만들기는 CLI만이다(P433).
- **I6 세션 맵.** `Tab`으로 여는 세션 맵 덮개는 하위 주제 [feature-session-map.md](feature-session-map.md)가 정본이다.
- **I7 설정과 트레이 상주.** 설정(`settings`)은 트레이 상주, 보관(J), 호출자(F6), 잠재우기 시간, `workLight`, 하위 워커 가볍게 띄우기(`workerLean` 기본 켬, 늘 켤 `workerPlugins`·`workerMcp` 기본 비움) 등이며 터미널 탭에 hc 정보와 옛 판 옮기기 표(J8)가 있다. 화면·터미널 배율은 창 프로필에 둔다. 트레이 아이콘은 앱이 도는 동안 늘 있고, 트레이(`app/src/main/tray.mjs`)는 백엔드에 따로 붙어 상주(기본 켬) 때 창을 닫아도 남아 OS 알림을 띄우며, 끊기면 재시도 타이머 하나로만 다시 붙는다. 창을 숨기면 GPU 풀을 비운다(`gpu-purge.mjs`). 설정 › 일반 "Windows에 로그인하면 Atrium 켜기"(기본 끔, 설치 판만, `login-item.mjs`)는 지금 버전 electron.exe를 `--tray-start`로 로그인 항목에 두고 켜져 있으면 뜰 때마다 다시 등록한다. `--tray-start`는 창 없이 트레이와 백엔드를 띄운다.
- **I9 셸과 판에 올린 패널의 복구.** 서버 재시작 뒤 패널이 남으면 같은 노드로 둔다(에이전트 없으면 셸). 없어지면 J1을 따른다. 셸에서 돌던 명령은 "끊긴 명령"으로 남기고 셸 화면은 `recent_unwrapped`로 읽는다.

## 불변식과 함정

- 이관 때 문장을 옮기지 않아, 이 주제의 불변식·함정은 위 `지금 기준` 안에 원문 순서대로 있다.

## 원문 입구

- 코드: 관할 줄의 경로와 본문의 백틱 경로.
- 단위: P395, P396, P407, P433
- 옛 작업 기록(대표): `.atrium/private/log/p433-watch-schedule.md`, `.atrium/private/log/p407-repeat-schedule-panel.md`, `.atrium/private/log/p396-board-schedule.md`, `.atrium/private/log/p395-sleep-scheduled.md`, `.atrium/private/log/p249-remove-old-rig.md`, `.atrium/private/log/p202-map-folder-order.md`, `.atrium/private/log/p198-rig-band-map.md`, `.atrium/private/log/p197-rig-band-data.md`
