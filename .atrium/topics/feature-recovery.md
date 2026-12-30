# 기능 C·D·E·G: 복구, 자원과 안전, 다시 들어가기, 워크스페이스와 일반 셸
관할: 복구, 재시작, 자원, 잠재우기, 끄기, 손댄 시각, 워크스페이스, 일반 셸, `backend/src/resource-guard.mjs`, `backend/src/resource-trend.mjs`, `backend/src/sleep.mjs`, `backend/src/launch-hold.mjs`, `backend/src/cc-sched.mjs`, `backend/src/cc-carry.mjs`, `backend/src/remote/remote-wake.mjs`, `backend/src/model-now.mjs`, `backend/src/agy-model.mjs`, `backend/src/hc/stream.mjs`, `backend/src/ws-groups.mjs`, `backend/src/ws-nest.mjs`, `backend/src/shell-return.mjs`, `app/src/renderer/sleep.js`, `app/src/renderer/lib/repo-sleep.js`, `app/src/renderer/ResTrend.jsx`, `app/src/renderer/lib/trend.js`, `backend/src/resources.mjs`, `backend/src/proc-control.mjs`, `app/src/renderer/Guard.jsx`, `app/src/renderer/touch.js`, `app/src/renderer/Workspaces.jsx`, `backend/src/workspace*.mjs`, `backend/src/ws-*.mjs`, `app/src/renderer/lib/ws-git.js`, `app/src/renderer/SessionExtras.jsx`

## 지금 기준

### C. 복구

- **C1 창을 껐다 켬.** 세션은 터미널 서버에서 계속 돌며, 창이 다시 붙으면 배치를 받아 가까이 보이는 노드에 제어기를 다시 붙인다.
- **C2 백엔드 재시작.** 같은 포트로 열고 어댑터 `snapshot`·`listAgents`로 세션을 맞추고, 놓친 hook은 대화 기록에서 읽는다.
- **C3 터미널 서버 재시작과 재부팅.** 서버가 끝나면 claude도 함께 끝난다. 저장한 서버 PID(meta `terminalServerPid`)가 바뀌었거나 연결이 끊긴 적이 있으면 J1로 되살린다. 직전 working·waiting 세션은 "끊긴 턴"으로 표시하고 대화 기록 꼬리를 보인다. 한 턴도 돌지 않은 세션(대화 기록 없음)은 같은 `--session-id`·설정 파일로 새로 띄우고, 대화 기록이 있는데 이어 가기가 실패하면 exited로 둔다. 창은 다시 뜬 세션에 터미널을 다시 붙이되, 다른 클라이언트가 가져간 패널은 빼앗지 않는다.

### D. 자원과 안전

- **D1 자원.** `pane.process_info`로 셸 PID를 얻어 셸 아래 메모리(일반 셸 포함)를 주기적으로 합하고 제어기 수도 보인다. 폭주 감시(`resource-guard.mjs`)는 세션 메모리 기준(설정 › 세션 › 자원)을 넘으면 경보를 낸다. 셸·일하는 에이전트는 노란 배지, 쉬는 세션은 빨간 배지와 할 일 카드(kind guard)다. 세션 CPU로는 경보를 내지 않고, PC 전체 CPU가 100%에 머물면 세션 ID `@pc`인 판 카드 한 장(상위 프로세스는 측정의 `cpu.top`)을 만들고 풀리면 닫는다(기준은 `PC_RULE` 한 곳). 메모리 알약 펼침 맨 위에는 직전 추이 그림이 있고 그 아래 무거운 세션이 큰 순으로 보인다. 추이(`resource-trend.mjs`)는 창이 펼친 동안만 `resources.trend`로 받는다. 판은 스스로 끄거나 멈추지 않고 누를 때 PID가 세션 나무 안인지 다시 본다(`atrium resources`). 세션 나무는 기본으로 보통 이하 우선순위로 돈다(`guardLowerPriority`, 끄면 되돌린다).
- **D2 끄기.** `/exit`(다른 종류는 `ctrl+c` 두 번, 그래도 남으면 `ctrl+d`)를 보내고, 닫기 직전에 패널 목록을 다시 읽어 같은 작업 공간에 다른 패널이 있으면 `closePane`, 없으면 `closeWorkspace`다(목록을 못 읽으면 이 패널만 닫는다). 닫기가 실패했는데 패널이 없어졌음(`pane_not_found`)을 확인하지 못하면 `close_failed`로 거절하고 세션·패널 연결·보관 상태를 그대로 둔다 [`backend/test/close-audit.test.mjs`]. 판 전용 세션 패널만 닫고 `claude.exe`를 이름으로 끄지 않으며 설정 파일도 지운다. `claude -w` 세션은 워크트리 남기기(기본)·지우기를 골라 답한다. X·Delete는 보관·삭제·취소를 묻고(`after`), 삭제는 대화 기록과 옆 폴더를 휴지통으로 보내고 닫힌 세션 행을 지운다. 여럿 고른 세션은 위쪽 고른 노드 막대의 보관·삭제나 Delete로 한 번 묻고(개수·이름, 일하는·기다리는 세션 표시, 워크트리 남기기) 동시에 세 개씩 닫으며, 실패한 이름과 까닭은 알림 한 줄로 모은다(`SessionNode.jsx` CloseDialog, `CLOSE_LIMIT`).
- **D4 잠재우기.** 리포(워크스페이스)에 설정 시간 동안 활동이 없으면 대상을 끝내고 패널을 닫아 `sleeping`으로 둔다(`sleep.mjs`). 작업, 내 차례, 보는 중, 손댐, 전달 대기, 보내지 않은 초안, 뒤 일(까닭 `background`: `rt.bg`와 도구 명령 프로세스, AGY는 SQLite 기록 `agyItems`의 `shell`·`agent`와 프로세스·화면, 다른 하네스는 프로세스 나무의 셸), 가까운 세션 안 예약(까닭 `scheduled`: Claude Code는 `cc-sched.mjs`가 모은 `rt.sched`, AGY는 SQLite 기록 `agyItems`의 `timer`·`cron` 우선·기록이 없을 때 화면 작업 줄; `statusLine`이 화면 아래 줄을 가리므로 절전 직전 `scanBackground`가 로컬 AGY 기록을 강제로 다시 읽는다 [`backend/test/agy-lifecycle.test.mjs`])이 있으면 잠들지 않고, 막을 때 `/exit`를 치지 않는다. 먼 Claude Code 예약은 잠재울 때 판 예약(I8)으로 옮겨 싣고 확인 창 줄과 맞을 때만 끝내며, 판이 끄지 않은 끝 뒤에는 다시 건다(`cc-carry.mjs`). 빈 입력 칸의 Esc는 걸린 ScheduleWakeup을 지우므로 판은 보내지 않는다. 판 예약은 잠재우기를 막지 않는다. 깨우기·다시 열기는 제 워크트리(`rt.home`)에서 잇고, 그 폴더가 없으면 저절로 깨우기는 실패(보낼 글 취소, 부모에게 브랜치·두 경로 한 줄)하며 사람이 깨우거나 다시 열면 주 체크아웃에서 잇되 세션 첫 글로 알린다(P412). 손으로는 이름표 메뉴와 "쉬는 리포 모두"로 하고, 실패하면 미뤘다가 30분 뒤 다시 하고 같은 쉼에서 또 실패하면 간격을 두 배씩(4시간까지) 늘리며 새 활동이 있으면 푼다(`sleep_failed`. 패널 닫기 실패도 여기로 가고 paneId를 지킨다. 닫은 뒤 구독 새로고침만 실패한 것은 잠듦을 실패로 돌리지 않는다). 원격 기계 AGY 세션도 같은 규칙으로 잠재운다. 뒤 일은 원격 `ps`로 재고(잴 수 없으면 `remote_unknown`으로 안 재움), 대화 ID는 ssh로 원격 AGY 폴더를 읽어 두며, 깨우기·다시 열기·되살리기는 같은 기계·폴더에서 `--conversation`으로 잇는다. 닿지 않는 기계(`machine_offline`)는 대상에서만 빠져 이 PC 세션을 막지 않고, 그 깨우기는 글을 남긴 채 실패해 부모에게 한 번 알리며 다시 연결되면 깨운다(`remote/remote-wake.mjs`, P455).
  - 리포가 바빠도 세션 하나가 `sessionSleepAfterMin`(0이면 끔) 동안 쉬고 일하는 자손이 없으면 그 세션만 잠재운다(일하는 부모는 막지 않는다). 까닭(`scope` repo | session)대로 혼자 잠든 세션은 혼자, 리포째 잠든 세션은 리포째 깨운다. 묶음은 일 관계 기준이라 동료·독립은 혼자 잠들고 깬다.
  - 구독 한도로 기다리는 ★ 세션은 풀리는 때가 6시간 안이면 풀리고 3분까지 저절로 잠재우지 않는다(`limit_wait`, `session-hold.mjs` `limitStay`). PC가 절전에서 깨어난 뒤 3분도 아무 세션이나 저절로 잠재우지 않는다(그사이 풀린 한도에서 이어 갈 틈). 대상에서만 빠져 같은 리포의 다른 세션은 잠들고, 사람이 잠재우면 잠든다.
  - 잠든 리포의 노드를 누르거나 그 리포에 글을 보내면 리포 전체를 같은 대화로 차례로 깨운다(J7 미기상과 혼자 잠든 세션 제외. 혼자 잠든 세션을 부르면 그 세션만). J1 복구는 잠든 세션을 건너뛴다.
  - 저절로 깨우기(예약·대기 글)에 보낼 글이 있는데 claude가 hook 없이 시작 직후 끝나면(사람이 끝낸 코드·정말 거절한 신뢰 질문이 아님) 글을 취소하지 않고 30초·2분·5분 뒤 다시 깨운다(판이 켜진 지 2분 안이면 두 배, `sleep.mjs` WAKE_RETRY_MS·WAKE_BOOT_MS). 기다리는 동안 요약 `waking.retry {n, of, at}`, 알약 "작업 재개 다시 시도 n/3", 사건 `wake_retry`이고, 사람이 깨우면 바로 깨운다. 모두 실패해야 글을 취소하고 예약을 failed로 닫으며, 실패 error에 tries·exitCode·끝 화면 오류 줄(≤3줄, 줄마다 200자, 대화 줄 제외)을 남긴다. 사람이 깨운 것과 보낼 글 없이 리포째 함께 깬 동료는 다시 깨우지 않는다(원격 기계가 붙으면 `resync`는 그 기계의 세션만 맞추고, 깨우는 중이거나 띄운 지 90초 안인 세션은 목록에 없어도 끝난 것으로 적지 않는다(`launch-hold.mjs`). 전에는 PC가 켜진 직후 살아 있는 세션을 판이 닫았다) [`backend/test/sched-wake.test.mjs`].
  - 대상은 판이 띄운 Claude Code와, 판이 띄워 하네스 이어 가기가 되고 이어 갈 대화 ID를 아는 다른 종류(codex·opencode·pi·omo·agy·dsh·hermes, `harness.mjs` `resumable`)다. 모두 잠재우기에서도 입력 칸이 비고 절전 시간 내내 쉴 때만 잠재우고, 되살리기와 같은 하네스 이어 가기로 깨운다. 대화 ID가 없으면 절전 tick이 하네스 ID를 찾는다.
  - 대화를 다시 이을 때(깨우기·되살리기·hook 잃은 뒤 다시 이어 가기·다시 열기·옛 판 옮기기) 모델·노력 수준은 대화 기록 → DB `modelNow` → 띄운 값 순으로 마지막 값을 쓴다(`model-now.mjs` `resumeModel`).
- **D3 (지움).** hc는 판 밖 활성 보는 이가 크기를 가져가면 스트림이 알린다(`hc/stream.mjs` size external).

### E. 다시 들어가기

- **E2 손댄 시각.** 보기·입력·전송·카드 답이 손댄 시각(`session.touch`)을 남기고 잠재우기가 참고한다.

### G. 워크스페이스와 일반 셸

- **G1 워크스페이스.** 키는 시작 폴더의 git 공통 폴더(`--git-common-dir`), git이 아니면 그 폴더다(판에 올린 에이전트·셸은 패널 폴더). 세션을 만들 때 생기고 "+ 리포 열기"로 빈 것도 만든다. 가상 그룹 하나에 속할 수 있고(`ws-groups.mjs`), 안팎 폴더거나 공통 조상에 프로젝트 표시(`ws-nest.mjs` PROJECT_MARKS)가 있으면 자동 묶음(`auto`, `root`)이 된다. 사용자가 바꾼 구성·이름·순서(`ordered`)는 덮지 않고, 묶음 안 이름표는 뿌리 기준 상대 경로(`label`)다. 폴더가 사라지고 세션 기록이 없는 워크스페이스는 유예 뒤 치우고 알린다. 워크트리가 사라진 상자는 알리지 않고 바로 치운다(저장소 폴더째 없어졌으면 유예 뒤). 폴더가 있는 빈 영역은 사람이 지운다. 원격 기계 워크스페이스(`<기계>:/…`)는 git 보기·문서 점검·know·빈 워크스페이스 정리를 하지 않고, 이 PC 워크스페이스에 든 원격 세션도 이 PC에서 git·대화 기록·진행 메모를 재지 않는다(P454).
- **G2 일반 셸.** 판 전용 터미널 세션의 모든 패널(터미널 패널 이벤트와 `snapshot`)이 노드다. 에이전트가 없으면 `shell`이다. 전송은 거부한다(`not_agent`). 새 세션의 "셸(PowerShell)"은 `createWorkspace`만 한다. 셸에서 띄운 에이전트는 같은 노드의 종류만 바꾸고(`promoteShell`) 놓임이 오면 셸로 되돌린다(`demoteToShell`). 에이전트가 상태를 지우지 않고 끝나면(agy, 끊긴 ssh 너머 원격, PID로 끈 것) hc는 셸이 끝날 때까지 그 상태를 들고 있으므로, 판은 셸 프롬프트가 두 번 잇달아 보이거나 30초마다 셸에 자식 프로세스가 없음을 확인한 뒤에만 그 상태를 낡은 것으로 지운다(`shell-return.mjs`, `releaseStaleStatus`, P448). 그 터미널이 다시 말하면 되살린다.
- **G4 가로지르기.** 내 차례, 작업 완료, 문제 칩, OS 알림, `N`, 자원 표시는 모든 워크스페이스를 가로지른다.

## 불변식과 함정

- 이관 때 문장을 옮기지 않아, 이 주제의 불변식·함정은 위 `지금 기준` 안에 원문 순서대로 있다.

## 원문 입구

- 코드: 관할 줄의 경로와 본문의 백틱 경로.
- 단위: P412, P448, P454, P455
- 옛 작업 기록(대표): `.atrium/private/log/p455-remote-sleep.md`, `.atrium/private/log/p454-remote-parent-folder.md`, `.atrium/private/log/p448-shell-demote.md`, `.atrium/private/log/p412-worktree-resume.md`, `.atrium/private/log/p446-remote-agy.md`, `.atrium/private/log/p398-schedule-carry.md`, `.atrium/private/log/p227-wake-keeps-model.md`, `.atrium/private/log/p120-empty-areas-draft.md`
