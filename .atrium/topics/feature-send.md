# 기능 B: 말 걸기와 시작하기
관할: 전달, 말 걸기, 새 세션 시작, `backend/src/draft-aside.mjs`, `backend/src/screen.mjs`, `backend/src/queue-notice.mjs`, `app/src/renderer/lib/cmd-input.js`, `backend/src/uploads.mjs`, `app/src/renderer/GazeTag.jsx`, `app/src/renderer/lib/gaze-pick.js`, `app/src/renderer/CommandBar.jsx`, `app/src/renderer/lib/cmd-history.js`, `app/src/renderer/lib/cmd-head.js`, `app/src/renderer/DeliveryQueue.jsx`, `app/src/renderer/lib/delivery-queue.js`, `backend/src/delivery.mjs`, `app/src/renderer/lib/steer.js`, `app/src/renderer/SpawnDialog.jsx`, `app/src/renderer/QuickName.jsx`, `backend/src/launch.mjs`, `app/src/renderer/lib/draft-send.js`

## 지금 기준

- **B1 `@이름`으로 말 걸기.** 판에서 에이전트에게 보내는 메시지는 세션마다 하나인 전달 대기열을 지난다(hook으로 싣는 문서 알림·신원 카드와 승인 카드의 답은 지나지 않는다). 넣을 때의 판정, 제출 확인, 되살리기는 `backend/src/delivery.mjs`의 주석, 화면 읽기는 `backend/src/screen.mjs`, 쓰다 만 글 비키기는 `backend/src/draft-aside.mjs`를 본다. 막힘·대기열·스티어링은 `.atrium/topics/feature-send-queue.md`, 음성 입력은 [feature-voice](feature-voice.md)가 정본이다.
- 명령줄은 `CommandBar.jsx`이고 규칙은 순수 함수로 나뉘어 있다: 받는 이 태그 `lib/cmd-input.js`, 가운데 세션 고르기 `lib/gaze-pick.js`, 보내기 `lib/draft-send.js`(휴대폰·SDK 입력칸 공통), 보낸 글 기록 `lib/cmd-history.js`. 받는 이를 미리 채우는 까닭은 BRIEF "받는 이 미리 채우기" 행이다.
- **B2 여러 세션에.** `@이름` 여럿과 `@all`이다(범위는 feature-canvas H8).
- **B3 새 세션 시작.** 세션마다 따로 쓰는 설정 파일과 hook은 `backend/src/launch.mjs`, 띄우는 순서는 `backend/src/backend.mjs`의 `spawn`을 본다.

## 불변식과 함정

### 넣을 때

- 셸에는 보내지 않는다. 여럿에게 보낼 때 셸이 하나라도 있으면 전체를 거부한다(`not_agent`).
- 바깥 입구 글은 사람 글로 세지 않는다(Thread source `entry`, `store-records.mjs` `humanTexts`).
- 사람이 치는 중에는 넣지 않고, 쓰다 만 글은 비켰다가 제출 뒤 되돌린다.
- Claude Code에 고르기·설정 창이 떠 있으면 닫힐 때까지 기다린다. 잰 표지가 있는 창만 알아보고 모르는 화면에는 그대로 보낸다(`claudeDialog`, P442). 자세히 보기(Ctrl+O)에 넣은 글은 조용히 사라지므로, 보통 보내기든 바로 넣기든 먼저 그 화면을 닫고 넣는다(`claudeDetailView`, `closeDetailView`) [`backend/test/detail-view.test.mjs`]. 다른 하네스의 펼친 화면은 재지 않았다.
- 턴이 끝났으면 뒤 셸·하위 에이전트가 돌아 판이 working으로 보여도 넣는다(`bgOnlyOf`). 턴 끝 신호가 없는 종류는 working이면 기다린다.
- AGY의 턴 끝은 넣기 직전에 대화 기록에서 다시 읽고(`agy-tasks.mjs` `agyTurnOver`), 화면에서는 입력 칸이 비었는지와 창·돌개 줄이 없는지를 본다(`sleep.mjs` `agyLookOf`). AGY는 작업이 끝나면 터미널 신호 없이 스스로 턴을 열고, 그때 요약 행은 1초쯤 앞 턴의 IDLE로 남는다. 그래서 행의 `step_count`가 실제 줄 수와 다르면 기다린다. 원격 AGY와 기록으로 모르는 때는 화면 아래 줄("? for shortcuts", "N task(s)")로 정하므로, 사용자 상태 줄이 있으면 작업이 끝날 때까지 기다린다. 들어간 것은 화면의 글 첫머리나 기록의 새 사용자 줄(`agySaid`)로 확인한다 [`backend/test/agy-deliver.test.mjs`].
- 턴 안에서 시작한 압축은 기다리지 않는다. 그 PostCompact는 다음 턴이 열려야 와서, 기다리면 풀리지 않는다(`compactBlocks`).
- Windows의 Codex는 붙여 넣기가 끝나기 전에 온 Enter를 줄바꿈으로 받는다(짧은 한 줄도 그렇다). 다 들어간 것을 화면에서 본 뒤 Enter를 친다(`codexPasteState`).
- 사람이 보낸 `/`·`!` 명령과 `--raw` 글에는 앞에도 뒤에도 아무것도 붙이지 않는다. 하네스는 명령이 입력 맨 앞일 때만 명령으로 받는다(`sendsBare`). 붙이는 자리를 새로 만들면 이것을 먼저 본다.

### 제출 확인

- 같은 글이 두 번 들어가면 안 된다. 이미 들어갔을 수 있으면 다시 보내지 않고 "확인 못 함"으로 끝낸다.
- 로컬 슬래시 명령과 `!` 명령은 hook이 오지 않는다. 화면이나 세션 기록으로 확인하고 다시 보내지 않는다(두 번 실행된다, P442·P445). AGY 로컬 슬래시 명령(`/clear`·`/model`·`/tasks`·`/compact` 등)도 `_slashTick`으로 빠르게 확인하며 `bgOnly` 상태에서도 `_screenConfirms`보다 먼저 탄다(`!` 명령은 Claude Code 전용) [`backend/test/agy-lifecycle.test.mjs`].
- OmO는 글이 기록에 user 메시지로 든 것을 확인으로 친다. 일하는 중에 넣은 스티어링만 OmO가 입력을 받은 것으로 확인하고(P417), 기록을 읽지 못하면 터미널의 working으로 확인한다. OmO가 쉼 뒤 스스로 턴을 열어, working만 보면 들어가지 않은 글도 확인된 것으로 보였다(P434).
- OmO는 `/이름 인자`를 긴 스킬 본문으로 펼쳐 적고 인자를 맨 끝에 둔다. 이름과 인자로만 견준다(`omo-record.mjs` `omoSkillOf`). 본문에서 글을 찾으면 본문에 적힌 다른 명령이 확인으로 읽힌다 [`backend/test/omo-slash.test.mjs`].
- OmO의 턴이 끝나고 하위 작업만 돌면 쉼으로 세어, 확인하지 못한 글을 "확인 못 함"으로 끝낸다. 전에는 하위가 도는 몇 시간 동안 뒤 글이 모두 막혔다. 이때는 Alt+Q로 꺼내지 않는다(하위가 도는 동안 안전한지 재지 않았다). OmO가 받은 글은 이미 실행됐을 수 있어, 보낸 쪽에 다시 보내라고 하지 않고 먼저 확인하라고 알린다.

### 판이 다시 뜰 때

- 판은 Branch를 대기열보다 먼저 만든다. Branch가 만드는 것이 대기열 사건을 받으려면 처음 쓸 때 잇거나 대기열을 만든 뒤 다시 잇는다(P295·P411·P504에서 거듭 겪음).
- 답이나 알림을 실은 전달이 취소·실패하면 실은 몫을 되돌린다. 백엔드가 다시 떠도 지켜야 하므로 판 DB `deliveries`에 남긴다.

### 명령줄

- 사람이 친 본문은 판이 스스로 바꾸거나 지우지 않는다. 저절로 바꾸는 것은 앞머리 받는 이 태그와, 켰을 때의 음성 다듬기(받아쓴 토막만, `voiceFix`)다.
- 시선 태그는 고른 태그·누른 태그를 덮지 않는다. 확정된 태그까지 바꾸는 것은 사이드바나 "내 대화"에서 카드로 갈 때와 여럿 고르기다(`sideTag`·`selectTag`).
- 태그 없이 보낸 글은 어디로 갔는지 이름을 알린다. 판이 움직였으면 틀린 곳을 알아채야 한다(P436).
- Enter를 누르고 있어도 한 번만 보내고, 응답을 기다리는 사이 고친 글은 지우지 않는다.
- `@` 후보는 넣기 직전에 글과 커서를 다시 확인한다. 전에는 커서를 옮긴 뒤 Tab이 한 명에게 쓰던 글을 `@all`로 바꿨다.
- 대기열은 알약 하나로 접고 사람이 보낸 글만 줄로 보인다(2026-12-24 사용자. 대부분이 에이전트끼리 보낸 글이라 판 가운데를 가렸다). 목록은 저절로 열리지 않는다. 사람 글인지는 전달의 `origin`으로 가린다.
- 고치는 중인 대기 글은 바깥 누르기, 새 글, Thread, 알약으로 사라지지 않는다. 글 칸이 사라지면 쓰던 글을 잃는다 [`app/test/e2e/queue-pill.mjs`].
- 보낸 글 기록을 넘겨도 쓰던 글은 되돌아온다. 전에는 ↓가 쓰던 글을 지웠다.

### 새 세션

- 신뢰 질문은 판이 대신 누르지 않는다.
- Claude Code는 hook을 시작할 때만 읽는다. 판 hook을 늘리면 옛 세션 설정 파일도 다시 띄우기 전에 채워야 한다(`fillBoardHooks`).

## 원문 입구

- 코드: 관할 줄의 경로와 본문의 백틱 경로.
- 시험: `backend/test/bg-queue.test.mjs`·`backend/test/agy-deliver.test.mjs`(넣을 때), `backend/test/fix-delivery.test.mjs`·`backend/test/delivery-fu.test.mjs`(다시 뜰 때), `app/test/draft-send-lib.test.mjs`·`app/test/cmd-caret-lib.test.mjs`·`app/test/cmd-history-lib.test.mjs`(명령줄)
- 단위: P295, P411, P417, P434, P436, P440, P442, P445, P504
- 옛 작업 기록(대표): `.atrium/private/log/p445-bang-confirm.md`, `.atrium/private/log/p442-slash-confirm.md`, `.atrium/private/log/p440-delivery-design.md`, `.atrium/private/log/p436-cmdbar-no-tag.md`, `.atrium/private/log/p434-long-message-cut.md`, `.atrium/private/log/p417-omo-steer.md`
