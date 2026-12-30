# 시험 요령

개발과 시험에 쓰는 판, 환경 변수, 정리 순서, 시험 도구의 함정을 적는다. 저장소 원칙은 `AGENTS.md`(`CLAUDE.md`는 `@AGENTS.md`)에, 판 운영 규칙은 판이 주입하는 글에 있고, 이 문서는 그 원칙을 지키는 방법이다. dev 빌드 절차는 `scripts/release-check.mjs` 머리에 있고, 낸 뒤 `experiments/head-tools/prune-dev-keep.mjs --keep 5 --yes`로 최근 5개만 남긴다. 작업마다의 시험 요령은 그 작업의 기록(`.atrium/records/`, `experiments/`)에 있다.

## QA를 언제 하고 언제 끝내나

바뀐 파일로 정한다. 걸리는 시간은 기준이 아니다. 여러 줄에 걸린 묶음은 걸린 줄을 모두 한다. 지시서에 적은 것보다 실제 diff(`git diff --name-only <대상>...HEAD`)가 위험하면 올리고, 내리지는 않는다.

| 바뀐 것 | 한다 | 하지 않는다 |
|---|---|---|
| 1. 문서만(`.atrium/`, `*.md`), 조사 | `check-docs`, `check-public`. README면 `backend/test/p425.test.mjs` | 시험, 빌드, 새 검토 |
| 2. 작음: 시험·도구(`*/test/`, `backend/tools/`, `scripts/`), 화면 문구(`locales/`), 3·4에 들지 않는 한 모듈 30줄 이하 | 걸린 정적 검사(`check:css`·`check:hangul`·`check:skill`), 바꾼 부분 시험, 바뀐 쪽 전체 시험 1번(`locales/`면 앱 빌드도) | 안 바뀐 쪽 시험, 새 검토, 창 시험 |
| 3. 보통: 그 밖의 `app/src`·`backend/src`, 에이전트가 읽는 글(`backend/src/texts/`, 하네스 안내문) | 2 + 새 서브에이전트의 diff 검토. 화면이 바뀌면 앱 빌드와 그 기능의 창 시험, 이번에 고친 창 시험(모델 턴을 쓰는 것은 빼고) | 실제 에이전트 확인, 관계없는 창 시험 |
| 4. 위험: 전달·일 수명·상태·잠재우기, 착지·워크트리·git, 권한·토큰·키·바깥 입구·판이 돌리는 명령·공개 검사, 저장소·이관·업데이트, 하네스 연결·터미널(`hc/`)·원격, 기능 없앰·기본값 바꿈 | 3 + `--review`로 맡겨 지휘 세션이 검토하고 착지 | 관계없는 하네스 확인 |
| 4 가운데 하네스에 넣거나 하네스에서 읽는 꼴(인자·입력·화면·기록·hook), git 명령, 이관·업데이트 순서가 바뀜 | 4 + 실제로 한 번: 그 하네스 한 턴, 시험 저장소에서 착지, 격리 판에서 업데이트 | - |

- 바뀐 쪽: `backend/`·`scripts/`는 backend, `app/`은 app. app이 import하는 `backend/src` 파일이나 backend 시험이 읽는 `app/src` 파일이면 둘 다다(`git grep`).
- 전체 시험·빌드·창 시험·실제 확인은 `atrium heavy`로 돌린다. 통과한 뒤 코드가 그대로면 다시 돌리지 않는다. 문서나 버전 번호만 바뀐 커밋도 그대로인 것으로 본다.
- 지시서 끝에 네 줄: `QA 줄: <번호>`, `할 것:`, `하지 않을 것:`, `못 돌리면: 착지 전에 atrium prompt로 알린다`.
- **워커의 끝:** ① 대상을 합친 마지막 코드에서 할 것이 모두 통과했다(부하로 흔들린 시험은 그 파일만 따로 통과). ② 꼭 고칠 지적(틀린 동작, 자료 손실, 보안·공개, 지시·시험 빠짐)이 0건이다. 검토는 최대 2번이고(둘째는 고친 것이 여러 모듈에 걸칠 때만) 그래도 남으면 부모에게 넘긴다. ③ 고치지 않은 지적을 까닭과 함께 보고에 적었다. ④ 못 돌린 것은 착지·done 전에 알려 면제를 받았다.
- **지휘 세션 검토의 끝:** 보고한 커밋이 브랜치 끝과 같고, 지시 밖 변경과 면제 없는 빠짐이 없고, 틀려진 정본을 같은 턴에 고쳤다. 면제는 지휘 세션이 하고 PLAN "확인 못 한 것"에 적는다.
- **dev 빌드:** 사람이 시켰고, 검토를 기다리는 착지가 없고, 지금 코드가 위 시험을 통과했다. **정식 릴리즈:** 거기에 더해 "확인 못 한 것"이 비었거나 사람이 허락했다.
- 묶음마다 남기는 것: 계획한 줄과 실제 줄, 전체 시험 횟수, 면제 없이 빠진 확인 수(늘 0), 착지 뒤 수습 커밋이 있었는지.
- AGY 워커도 수정을 서브에이전트로 나눈다. 서브에이전트를 기다리는 동안 판은 working으로 보고, 멈춤으로 알리지 않는다(AGY 1.6.4, 서브에이전트 하나로 실측 `app/test/e2e/agy-wait-live.mjs`. 여럿은 보지 않았다). 그동안 온 글은 AGY의 턴이 끝나 있으면 바로 넣고, 서브에이전트의 결과는 그 뒤에 그대로 온다(1.6.5 실측 `app/test/e2e/agy-tasks-live.mjs send`). AGY가 턴을 끝낸 뒤 남긴 명령·타이머·cron·서브에이전트를 판이 어떻게 보는지는 `app/test/e2e/agy-tasks-live.mjs`로 다시 잰다(기록 꼴은 AGY 판이 바뀌면 달라질 수 있다).

## 개발용 판

- 백엔드는 `atrium --dev`(`backend/bin/atrium.mjs`, 터미널 세션 `atrium-dev`, 포트 47811, 데이터 폴더 `backend/.dev/`)로 개발하고 시험한다. 실제 판과 옛 실제 판(`multitask`)으로는 띄우지 않는다.
- 창은 `cd app && npm start`(개발용 프로필)로 띄운다. 창은 백엔드가 없으면, 백엔드는 터미널 서버가 없으면 띄운다. 창 시험 전에는 `npm run build`부터 한다(`dist`가 없으면 판이 안 뜬다).
- 판이 띄운 워커의 셸에는 실제 판의 `ATRIUM_*`·`HC_*`가 있다. 시험·개발용 판·`atrium`은 `sh scripts/clean-env.sh [env] K=V… <명령>`으로 부른다(판 값은 감싸개 뒤에, 앞에서 export한 값은 지워진다). `atrium`·창은 격리 한 벌(터미널 세션·포트·데이터 폴더·창 프로필·`ATRIUM_CLAUDE_PROJECTS`·`ATRIUM_CLAUDE_DESKTOP=none`)이 맞아야 돈다. 창 시험 harness.launch·p9-guard도 같다(`app/test/e2e/lib/dev-board.mjs`).
- 따로 띄운 판: 기본 개발용 판에 사용자 세션이 있거나 워커마다 판이 필요하면 `ATRIUM_TERMINAL_SESSION`, `ATRIUM_PORT`, `ATRIUM_DATA_DIR`(창은 `ATRIUM_APP_USERDATA`도)를 바꾼다. 작업자마다 이 값과 창 원격 디버깅 포트를 따로 준다. 창 시험 스크립트가 그 값을 강제하게 한다(`app/test/e2e/p5-lib.mjs`). 다른 창 시험은 판 값이 없으면 뜨지 않고, `MT_DEFAULT_DEV_BOARD=1`일 때만 기본 개발용 판에 붙는다.
- 옛 판 옮기기는 시험이 판 값을 덮으면 일어나지 않는다. 옮기기 시험만 `ATRIUM_LEGACY_HERDR_SESSION`·`ATRIUM_LEGACY_DATA_DIR`·`ATRIUM_LEGACY_APP_USERDATA`로 시험용 옛 판을 주고 `assertLegacyTestBoard`로 막는다(`app/test/e2e/p18-migrate.mjs`).
- 사용자 세션이 든 개발용 `board.db`는 복사해 쓰지 않는다. 판의 복구가 그 세션을 이어 갈 수 있다.

## 워크트리

- `claude -w` 워크트리는 `<리포>/.claude/worktrees/<이름>`에 생긴다(사용자 hook이 다른 자리로 돌릴 수 있다). Claude Code가 아닌 하위의 `--worktree`와 빠른 워크트리 세션은 판 설정 `worktreeRoot`가 비면 `<리포>/.claude/worktrees/<이름>`에 만드니 시험 리포의 `.git/info/exclude`에 `/.claude/`를 넣는다. 시험 리포의 hook 워크트리 폴더는 시험 뒤 지우고, 사용자의 다른 워크트리는 건드리지 않는다.
- 워크트리 세션은 다른 저장소의 git을 부르지 못하니 시험 저장소 정리는 rm으로 한다.
- 임시 워크트리에 `node_modules` 정션을 걸었으면 워크트리를 지우기 전에 정션부터 끊는다. 정션째로 지우면 원래 `node_modules`가 지워질 수 있다.

## 시험 끝의 정리 순서

1. 시험 세션을 끈다(`atrium kill <이름> --yes`). 백엔드를 먼저 멈추면 세션을 끄지 못한다.
2. 창을 닫는다. 열린 창은 꺼진 백엔드를 다시 띄운다. 트레이 상주를 켰으면 `atrium settings set tray off`(또는 트레이의 끝내기)로 앱을 끝낸다.
3. 되풀이 예약은 `atrium schedule --cancel <번호>`로 모두 지운다.
4. 터미널 서버와 백엔드를 멈추고(`atrium terminal stop --yes`, `backend stop`) 그 판의 hc 상태 폴더(`%LOCALAPPDATA%\herdr-core\<세션>`)를 지운다.
5. 데이터 폴더는 위 단계를 마친 뒤에 지운다. 먼저 지우면 CLI가 판을 찾지 못한다.
6. 창 시험은 `stop`(옛 것은 `clean`) 단계가 세션, 터미널 서버, 백엔드, 시험 폴더를 차례로 치운다. 새 시험의 `stop`에도 `terminal stop --yes`를 넣는다. 빈 터미널 서버(`backend/.dev/*/hc/bin`의 `herdr-core`)가 남으면 워크트리 폴더가 잠기니 PID로 끈다.

## 시험 자료와 개인 정보

- 판은 사용자의 실제 대화 기록(`~/.claude/projects`)을 읽는다. 시험 판에는 새로 만든 폴더만 워크스페이스로 연다. 그래야 실제 대화가 스크린숏과 로그에 남지 않는다.
- 판 밖 대화 시험은 `ATRIUM_CLAUDE_PROJECTS`(`;`로 여럿)로 고정 자료를 더하고, 판으로 열기는 새로 만든 대화로만 한다. missed 지우기는 고정 자료 복사본으로만 하고 `ATRIUM_TEST_PREFIX`(기본 `mtask-`)·`ATRIUM_CLAUDE_SESSIONS`·`ATRIUM_CODE_ROOT`로 맞춘다.
- 격리 값을 빠뜨려 실제 대화를 색인했으면 데이터 폴더째 지운다. 구독 한도가 바닥나면 대화형 턴은 billing_error라 대화 기억 확인은 SDK 짧은 턴으로 한다.
- 시험 폴더의 자리: 시험 스크립트는 `labDir('mtask-<작업>-a')`(`app/test/e2e/lib/lab.mjs`)로만 정한다. 모두 `<신뢰된 시험 루트>\atrium-lab` 안에 생기고(`MT_E2E_LAB`로 옮긴다), 시험 루트 바로 아래의 옛 자리는 판 막기와 단위 시험(`app/test/lab.test.mjs`)이 거절한다.
- 신뢰: `atrium-lab` 안의 새 폴더는 위 폴더의 신뢰를 이어받아, 따로 `git init`하거나 `.claude/settings.json`을 두지 않으면 질문이 없다. git 저장소와 AGY는 이어받지 않으니 신뢰 기록이 있는 경로를 다시 쓰거나(git `mtask-p229-a`·`mtask-p75-repo`, AGY `mtask-p211-a`. `lab.mjs`의 `OLD_TRUSTED`에 있는 동안은 시험 루트 바로 아래다), 사람에게 개발용 판에서 한 번 답받는다. 신뢰 단계 차례는 사람 답 없이 가짜 claude 스크립트를 claude 런처의 startCommand로 넣어 낸다.
- 시험 폴더 치우기: 보고 전에 자기 시험의 `stop`을 돌리고 `node app/test/e2e/lib/lab.mjs list`에 자기 폴더가 없는지 본다. `stop`이 판을 끄면 폴더가 지워지고, 비면 `atrium-lab`도 없어진다. 손으로 쓸 폴더는 `lab.mjs new <이름>`으로 만들고 `rm <이름>`으로 지운다. 멈춘 시험이 남긴 것은 뒤의 시험이 주인이 죽은 것을 본 지 12시간 뒤에 지운다(조건은 `lab.mjs` 머리). 신뢰는 경로에 남으니 다시 쓸 경로도 지운다. 사람이 보는 미리보기 판은 켜 둔 동안 폴더도 남는다.
- 승인 없이 돌리기: 시험 폴더의 `.claude/settings.json`(커밋)이나 `settings.local.json`으로 필요한 명령(git·atrium·node·`ping`)만 허용한다. 판이 띄운 세션에 새 `atrium` 동사를 쓰게 하려면 `ATRIUM_ALLOW`에도 넣는다.
- 대화형 `/model`·`/effort`는 사용자 `~/.claude/settings.json`에 기본값을 저장한다. 시험에서는 사용자 기본값과 같은 값으로 바꾸고 앞뒤로 그 파일을 견준다.

## 에이전트로 하는 실시험

- 상위·하위를 진짜 에이전트(Claude Code haiku, Codex는 `--effort low`로 할당량을 아낌)로 띄우고 상위에게는 사람 말투 요청만 보낸다. 잠든 세션은 한 번 답한 haiku를 `atrium sleep`으로 만든다.
- 착지 흐름: 리드 토큰으로 `backend/bin/atrium-child.mjs child … --worktree`를 직접 부를 수 있다. 워커 착지는 새 시험 저장소의 기본이고(`atrium land`는 워커 셸에서 git을 돌린다), 워커가 시험 명령(`sh test.sh` 등)을 돌릴 권한을 열어 둔다(막히면 haiku 워커가 착지하지 않고 failed로 닫는다).
- 권한 질문 시험은 `echo`가 아니라 `mkdir`로 한다(읽기 명령은 묻지 않는다). 권한 질문에 세운 세션을 `atrium kill`하면 Esc가 질문을 닫아 전달 실패 재현에 쓰지 못한다.
- `atrium --dev send @a '…'`의 글에 `@이름` 낱말이나 `--…`가 있으면 CLI가 대상·플래그로 읽는다. Git Bash에서 `/`로 시작하는 글·인자(`claude -p /usage`는 아니면 모델 턴이 돈다)는 `MSYS_NO_PATHCONV=1`로 부른다(clean-env.sh를 거치는 `atrium --dev input`은 그 변수가 경로를 깨므로 `/`를 `\x2f`로 보낸다). git 낱말이 섞인 긴 글은 워크트리 격리 검사에 걸리니 `atrium prompt --file`로 보낸다. 창 터미널은 WebGL이라 DOM에서 글을 못 읽으니 `atrium --dev --json get <이름>`의 screenTail·deliveries로 본다.
- 잠재우기는 `sleepAfterMin`·`sessionSleepAfterMin` 1과 `ATRIUM_SLEEP_TICK_MS`로 줄인다. Notification hook(쉰 지 1분)이 잠재우기를 1분쯤 늦춘다. 웹 푸시는 흉내 푸시 서비스(`ATRIUM_PUSH_TEST_ORIGINS`·`_CA`)와 `ATRIUM_PUSH_SETTLE_MS`로 본다.
- 동료 소식은 haiku 리드가 `--peer`로 동료를 띄워 상관없는 일을 시키고 `atrium deliveries`·`atrium news`로 본다. 할 일 정리는 `decision_tidy` 이벤트로 보고 단위 판은 끈다.
- 공개 저장소를 받은 시험 폴더는 그 `.claude` 훅도 돈다. 문서 점검 시험은 git 아닌 시험 폴더에 `.atrium/docs.json`으로 작은 예산을 준다.
- 예약 시험: `atrium schedule "<글>" --in 1m` 뒤 리포를 `atrium sleep`으로 재우고 `schedule_fired`·woke·confirmed를 본다. 늦음은 `ATRIUM_SCHEDULE_GRACE_MS`로 줄인다.
- 할 일 카드 시험(`app/test/e2e/card-replies.mjs`)은 기다림을 `ATRIUM_ANSWER_GROUP_MS`·`ATRIUM_ANSWER_LIST_MS`·`ATRIUM_AUTO_CARD_DELAY_MS`로 줄인다.
- 업데이트 시험은 가짜 릴리즈 서버(`ATRIUM_UPDATE_API`)와 시험 `ATRIUM_INSTALL_DIR`로 `atrium --dev update --yes`를 끝까지 돌린다. 느린 시작은 `ATRIUM_TEST_START_BLOCK_MS`로 흉내 낸다.
- 레인 이음(P500)·깨우기(P501) 실시험은 git 없는 새 폴더에서 board-agent 리드(haiku, dontAsk)로 하고, 깨우기는 `ATRIUM_LANE_WAKE_MS`·`NUDGE_MS`·`TICK_MS`로 줄인다. 멈춤 길은 "도구 없이 확인만 답해"를 먼저 보낸 리드로 본다. 목표 판은 `p502-lane.mjs`.
- 보고 합치기 실시험은 git 저장소가 있어야 해 신뢰 질문이 뜨니 신뢰 기록이 있는 경로를 다시 쓰거나 단위 시험(p510)으로 대신한다(P510). 사람 확인 요청(ready)은 리드의 `plan ready`와 plan.list·plan.op로 본다(P507).
- 레인 기준 창 시험은 `p511-slim.mjs`. board-agent run은 시험 폴더에서 atrium을 부르니 경로 인자는 절대 경로로, 하위 done 원문은 `unit_tries.done_text`·전달 원문은 `delivery.list`로 본다(P503·P504).
- backend 시험이 사건을 기다릴 때는 `backend/test/wait.mjs`의 `until`·`flush`를 쓰고 고정 tick 뒤 단언하지 않는다(P405).
- 워커가 `experiments/`에 못 쓰면 `backend/.dev/<단계>-exp/`에 두고 지휘 세션이 옮긴다.

## 하네스별 함정

- Codex: git 저장소가 아닌 시험 폴더면 신뢰 질문이 없다. 판 데이터 폴더는 신뢰된 시험 루트 밖(LOCALAPPDATA·TEMP)에 둔다(샌드박스 ACL). 명령은 Windows PowerShell 5.1(Restricted)로 돌아 `.ps1`이 막히고 인자 안 큰따옴표가 빠진다. 종료 코드 3을 1로 뭉개니 글로 판정한다. 사용자 Codex 앱 데몬이 시험 폴더를 잡으면 끄지 말고 남긴다.
- Hermes: 사용자 공용 gateway와 state.db를 쓴다. 띄우기·ready·잠재우기·깨우기·감싸개는 프롬프트 없이 확인한다. 시험 세션은 끝에 `hermes sessions delete --yes <ID>`로 지우고, 사용자 설정 파일(auth.json, config.yaml, .env)은 열지 않는다.- omo는 git 아닌 폴더에서 `/quit`로 끝내고 `~/.omo/agent/sessions/`의 시험 기록을 지운다. chatgpt-subscription 자격이 만료·auth_error면 턴이 곧바로 provider_error로 끝난다. 실패한 턴은 없는 모델 이름(`anthropic-subscription/claude-nonexistent-9-9`)으로 만든다. Windows OmO의 대기열 되돌리기는 Alt+Q(Alt+Up은 질문 창). 질문 실시험은 haiku로 한다. OmO는 열린 질문 동안 OSC blocked라 턴 끝(ready)이 되지 않는다. 같은 폴더의 둘째 OmO는 시작 직후 blocked를 내 첫 요청이 들어가지 않으니 앞 세션을 끄고 띄운다. OmO 5.1.90은 End·Home이 대화 스크롤로 가고 Ctrl+C는 입력 칸 비우기, Esc는 도는 턴이 있을 때만 멈춘다. `opencode models`는 부르지 않는다. 첫 실행 안내가 켜져 있으면 안내 동안 판은 waiting이고 Esc로 넘긴다. 판 env는 dsh의 PowerShell 도구까지 가므로 `atrium me`로 확인한다.
- AGY는 신뢰 기록이 있는 빈 시험 경로(`labDir('mtask-p211-a')`)를 다시 쓰면 신뢰 질문이 없다. dsh-tui는 뜬 직후 몇 초 안의 입력을 버리니 20초쯤 기다려 `attach --input`으로 친다.
- AGY 링크·되잇기 시험: 셸 노드에 치기는 `atrium --dev input <이름> '<글>\r'`(session.send는 셸을 받지 않는다). 판 env 없는 AGY(되잇기 길)는 셸 노드에서 agy를 친다(`app/test/e2e/k13-agy-links.mjs`).
- 원격 기계 시험은 키 인증 ssh 기계에서 개발용 판 원격 폴더 `~/.atrium-remote/atrium-dev-pNNN/`와 시험 폴더 `~/atrium-exp/pNNN/<이름>`만 쓴다(시험 폴더는 미리 만든다). Git Bash에서 `--cwd '~/…'`는 따옴표로 막는다. 원격 판 명령은 원격 셸에서 `ATRIUM_DATA_DIR`·`ATRIUM_PORT_FILE`·`ATRIUM_SESSION_ID`와 PATH 앞 `<판 폴더>/atrium-bin`으로 부르면 AGY 턴 없이 잴 수 있다. 시험 폴더 신뢰는 워커가 만든 `~/atrium-exp/pNNN/` 아래만 늘 허락(2026-12-06 사람)이고, 원격 AGY 신뢰 수락은 원격 `~/.gemini/antigravity-cli/settings.json`의 `trustedWorkspaces`에 남으니 시험 전에 백업하고 끝에 되돌린다. 판이 만든 `~/.atrium-remote/atrium-dev-pNNN/repos/…-wt/<이름>` 신뢰도 늘 허락 범위다. 원격 워크트리 하위 e2e는 신뢰 기록이 있는 `mtask-p<n>-a` 자리에 시험 저장소를 새로 만들고 `.git/info/exclude`에 `/.claude/`·`/.atrium/`를 둔다. symlink 확인은 Git Bash(복사)가 아니라 원격 리눅스에서 한다. 원격 사용량 창은 닿지 않는 ssh 대상을 둘째 기계로 등록하면 값 없음·끊김 줄을 AGY 턴 없이 볼 수 있다(`p451-remote-usage.mjs`). 원격 알림(P452)은 신뢰에 답하지 않은 원격 AGY 세션에도 토큰 파일이 생기니 상태 줄 명령으로 값을 넣어 본다. 원격 워커 찾기(P453)는 haiku 리드에게 "리눅스 기계에 agy 워커 띄워"만 보낸다. 원격 잠재우기(P455)는 `sleepAfterMin` 1과 `ATRIUM_SLEEP_TICK_MS` 10000으로 보고, 원격 hc 재시작은 원격 판 폴더의 herdr-core PID를 끈다. 경로 대응 실시험(P454)은 새 시험 폴더 ↔ `~/atrium-exp/pNNN/`로 하고 사용자 공유 폴더는 찾기 결과와 원격 셸 읽기로만 본다. 판에 띄운 리드 신원으로 `atrium-child.mjs`를 부를 때는 세션 설정 env에 `ATRIUM_CLAUDE_PROJECTS`·`ATRIUM_CLAUDE_DESKTOP=none`을 더한다.
- Node 호환 시험은 nodejs.org zip(SHASUMS256 확인)을 `backend/.dev/<작업>/node/`에 풀어 PATH 앞에 둔다(사용자 Node는 바꾸지 않는다).

## 창 시험(`app/test/e2e/`)

- 결과 폴더(`MT_E2E_OUT`)와 판 고르기(`MT_E2E_BOARD`)는 명령줄 환경 변수로 준다(`harness.mjs`를 불러온 뒤에 바꾸면 늦다). 판 값은 `scripts/clean-env.sh`의 `K=V…`로 넣는다(Claude Code 워크트리에서 `source`와 변수 명령은 막힌다).
- 창의 `--remote-debugging-port`는 그 창이 띄운 백엔드·터미널 서버가 물려받으니 백엔드를 CLI로 먼저 띄운다. 같은 포트로 창을 다시 띄우려면 그 판의 백엔드를 먼저 끈다.
- 스크린숏과 로그는 `experiments/p<번호>/`(git 밖)에 두고 창 안만 찍는다(`page.screenshot`). 창 크기에 기대는 시험은 그 단계 때 크기로 맞춘다.
- 큰 판은 셸을 여럿 띄우지 않고 페이지 안 흉내(`__mt.api.call` 답 바꾸기, `__mt.api.emit('session.updated', …)`, `decision.changed`)로 만든다. 고치기 전 그림은 `node scripts/old-build.mjs <커밋>`의 `dist`로 찍는다(`--clean`으로 지운다).
- 숨은 단추: 대기 글 묶음은 대기 알약을 눌러야 보인다(`harness.mjs` `openQueue`, 명령줄을 누르면 다시 접힌다). 응답 필요 줄은 `[data-role="inbox"]`를 눌러야, 영역 이름표 단추는 마우스를 올려야 보인다. 영역 메뉴는 이름표 오른쪽 누름이다. 머리줄은 그냥 누르면 확대되니 Ctrl+머리줄로 고른다. 노드를 끌 때는 화면 안쪽에서 시작하고 끝낸다.
- 휴대폰은 전용 페이지(`mobile.js`)로 연다. 첫 내용 표식은 `[data-role=mp-ready]`(hidden이라 attached로 기다림), aria-disabled 단추는 `force: true`로 누른다. 휴대폰 창 시험은 `app/test/e2e/p35*-phone.mjs`·`p379`·`p391`·`p402-phone.mjs`, 사진·파일 보내기는 `photo-phone.mjs`(`live`는 haiku 한 턴)이고, 이상 동작 기록은 `p352-phone.mjs`로 오류를 일부러 내고 `atrium remote errors`로 본다. 휴대폰 길로 보내는 전달 실측은 `p442-slash.mjs`·`p445-bang.mjs`이고, 휴대폰 화면은 `app/dist`를 쓰므로 사전을 고친 뒤에는 `cd app && npm run build`를 다시 한다.
- SDK 세션(`p363-sdk.mjs <단계>`, 중계기 `p359-relay.mjs`): 단위 시험은 가짜 `claude -p`(`backend/test/fixtures/p363-fake-claude.mjs`)와 가짜 위쪽 서버(`ATRIUM_AUTH_RELAY_UPSTREAM`, 개발 프로필만). 실제 턴은 키 관리 도구로 띄운 시험 프로세스가 `relay.setKey`로 키를 넣고 haiku로 몇 번만 하며, `ATRIUM_SDK_IDLE_MS`로 쉼을 줄인다. 시험 뒤 판 폴더에 평문 키가 없는지 찾는다. 판 명령(ask·todo·models·child)은 `app/test/e2e/lib/board-agent.mjs`가 말을 걸지 않는 haiku 리드 신원으로 부른다. 백그라운드 일·노드 얼굴은 `p367-sdk.mjs`.
- 일 단위·전달 시험 틀은 판처럼 대기열 delivery 이벤트에서 받는 세션을 다시 방송한다(`backend/test/p369.test.mjs`).
- 움직임 시험은 reduce와 no-preference 둘 다로 돈다(사용자 PC는 늘 reduce). 시험 창은 화면 밖에 띄운다(최소화되면 rAF가 초당 1번).
- 창 닫기는 `BrowserWindow.close()`로 한다(렌더러 `window.close()`는 `close` 사건을 건너뛴다).
- CSS: 새 클래스 이름은 `git grep`으로 이미 쓰는지 본다. 덮어쓰는 덩어리에는 같은 무게의 상태 규칙을 다시 적는다. `opacity: .x`는 쓰지 않는다. 고친 뒤 `cd app && npm run check:css`.
- 스킬·안내문 크기: 스킬 글(`SKILL_BODY`)·판 안내문·하네스 안내문·안내 줄을 고친 뒤 전체 시험 전에 `cd backend && npm run check:skill`. 상한은 `backend/test/text-limits.mjs` 한 곳이다(ko `steps`, en `stepsEn`, 두 언어를 잰다).
- 한국어 고정 글은 `cd backend && npm run check:hangul`(파일별 한글 줄 장부, 늘면 떨어짐)로 본다.
- 옛 한국어 글을 단언하는 시험은 한국어로 돌린다(판은 settings language ko나 `b.boardLang = () => 'ko'`, 세션 lang 없음 = ko, CLI는 env `ATRIUM_LANG=ko`, 레인 시험은 `test/lang-ko.mjs`를 먼저). 영어 세션 글은 `boardAgent({ env: { ...ENV, ATRIUM_LANG: 'en' } })`로 보고, 할 일 정리 봇 실시험은 열린 손 카드를 닫은 뒤 한다(`hand_open`). 전체 backend 시험을 무거운 일과 함께 돌리면 P512 C1이 시간 초과로 떨어질 수 있다(혼자 다시). 시험 판의 판 언어는 기본 en이고 사람 CLI는 데이터 폴더 `board-lang`을 따른다.
- 판은 프로젝트 표시(`README*` 등)를 폴더마다 30초 담아 두니 표시를 바꾸는 시험은 `workspace.list`를 다시 부르며 기다린다.
- 원격: `p59-remote.mjs`. 패스키는 CDP 가상 인증기(`p59-lib.mjs`). 끊김은 `backend/tools/ts-sim-proxy.mjs` dropWs, WebKit 페이지 죽음은 그 웹 프로세스를 PID로 끈다.
- 화면 바뀐 뒤 그대로 돌지 않는 옛 시험: 휴대폰 목록·판 화면(p74·p76·p87 등), 워크스페이스 탭(p43·p98 등), 칸 머리(p153·p202).
- 창 시험은 `app/test/e2e/p<번호>-<주제>.mjs`이고 무엇을 어떻게 보는지(인자, 판 값)는 파일 머리에 있다(주제로 찾기: `ls app/test/e2e | grep <주제>`, `atrium know "<주제> 창 시험"`). 배치는 창 판 대신 가짜 판으로 판 배치 코드를 그대로 돌리고, 겹침 불변식은 무작위 가짜 판(`backend/test/p362-fuzz.mjs`)이다.
- README 그림·영상: `app/test/e2e/p273-readme-shots.mjs`(`MT_E2E_OUT_DIR`·`MT_E2E_DEMO`, 앱 빌드 뒤. 영상은 `video|video-check|video-publish`, ffmpeg, 1MiB 아래). 계정 글(배너 요금제, Claude Code가 찍는 주간 한도 줄)은 `readme-mask.mjs`가 덮고 남으면 멈춘다. README 시험 `backend/test/p425.test.mjs`는 그림·영상 목록, 절 차례, en/ko 같은 구성을 고정하고 하네스·명령 표는 `llms.txt`에서 본다.
- 판의 셸 세션에는 `atrium`이 PATH에 없다(에이전트 세션만). 대기열 묶임·늦은 머리·inbox 실시험은 `p440-live.mjs`(판을 `ATRIUM_STALE_HEADER_MS`·`ATRIUM_STALL_NOTICE_MS`·`ATRIUM_STALL_CHECK_MS`로 줄임, 개발용 판만), --wait·질문 창 두 길은 `p441-omo.mjs`(haiku 리드는 금방 답하니 먼저 긴 글쓰기로 바쁘게 한다). 상태 줄 시험(P428)은 `ATRIUM_CLAUDE_USER_SETTINGS`로 기록 명령을 물리고 backend 아래 복사본은 .cjs로 둔다.

## 측정과 흔들림

- 판 움직임 성능은 휠 지연과 프레임당 주 스레드 시간으로 본다(바쁨 %로 보지 않는다).
- 자원 감시 실시험의 메모리 부하는 스스로 끝나는 가짜 자식으로 만들고 기준 시간은 `guardGrowMin`으로 1~2분에 줄인다. PC 100% 카드는 워커 셸 부하로 닿지 않아 시험 판 백엔드에 `ATRIUM_TEST_PC_PCT`로 기준을 낮춰 본다.
- 시스템 지표(CPU·커밋)는 빌드가 없을 때만 잰다. 프로세스별 CPU는 `Win32_PerfRawData_PerfProc_Process`.
- 부하 흔들림 재현: 스스로 끝나는 빈 반복 node 여럿을 띄운 채 그 시험을 동시에 여러 번 돌려 실패율을 잰다. 시험은 고정 sleep 대신 조건을 되묻고, 시간 창은 가짜 시계로 본다.

- `npm test`(`scripts/test-tmp.mjs`)는 코어 절반 동시(`ATRIUM_TEST_CONCURRENCY`로 바꿈), Windows에서 BelowNormal(`ATRIUM_TEST_PRIORITY=normal`로 끔)로 돈다. 24코어에서 동시 24·보통 우선순위는 평균 CPU 58%·p90 98%에 P257·P346이 시간 초과로 떨어졌고, 동시 12·BelowNormal은 2.40분, 평균 38%·p90 66%로 다 통과했다. 시험 임시 뿌리는 기본 `os.tmpdir()`이고, `ATRIUM_TEST_TMP`(판 설정 `testTmpDir`이면 판이 띄운 세션에 넣는다, git 트리 안이면 경고하고 기본으로)로 Defender 제외 폴더 같은 git 밖 자리를 고른다. 전체 시험·빌드·창 시험·실제 확인은 `atrium heavy -- <명령>`으로 판의 PC 전체 차례(`heavySlots`, 기본 1, 지금 줄은 `atrium heavy --list`)를 받아 돌리고, backend·app 전체 시험은 동시에 돌리지 않는다. 시간·CPU를 재는 시험(`p7` J3, `loop-watch`)은 그래도 PC가 바쁘면 떨어질 수 있으니 따로 다시 돌려 본다 [`scripts/test-tmp.mjs`, `backend/src/heavy.mjs`, `backend/test/heavy.test.mjs`].

## 단위 시험

- 백엔드: `cd backend && npm test`(임시 폴더는 `%TEMP%\mtask-run-*`에 모아 지운다).
- 창: `cd app && npm test`, 빌드는 `npm run build`.
- 공개 검사: `node scripts/check-public.mjs --tree HEAD`.
- `atrium know`(`p364.test.mjs`, 자기 단위·사본·절 `p371.test.mjs`, 제약 줄·hinted `p388.test.mjs`, 새 리포·상한·미리 짓기 `p408.test.mjs`)는 지어 만든 저장소(`GIT_COMMITTER_DATE`)와 `Store` 판 DB만 쓴다. trigram은 부분 문자열이다(`rig` ⊂ `trigram`).
