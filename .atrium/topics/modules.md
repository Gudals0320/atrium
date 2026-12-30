# 백엔드 모듈
관할: 백엔드 모듈, 모듈 표, `backend/src/backend.mjs`, `backend/src/main.mjs`, `backend/src/store.mjs`, `backend/src/store-*.mjs`, `backend/src/msg.mjs`, `backend/src/board-msg.mjs`, `backend/src/text-error.mjs`, `backend/src/lang.mjs`, `backend/src/cli-lang.mjs`, `backend/src/notice-lang.mjs`, `backend/src/texts/index.mjs`, `backend/src/texts/human-cli.mjs`, `backend/src/node-check.mjs`, `backend/src/features.mjs`, `backend/src/loop-watch.mjs`, `backend/src/event-trim.mjs`, `backend/src/perf-trace.mjs`, `backend/src/transcript.mjs`, `backend/src/read-view.mjs`, `backend/src/read-kinds.mjs`, `backend/src/read-branch.mjs`, `backend/src/rewind-screen.mjs`, `backend/src/stop-turn.mjs`, `backend/src/take-back.mjs`, `backend/src/subagent-now.mjs`, `backend/src/shim-exe.mjs`, `backend/src/migrate.mjs`, `backend/src/migrate-canvas.mjs`, `backend/src/rename-migrate.mjs`, `scripts/**`, `app/scripts/**`, `backend/tools/**`

## 지금 기준

### 5. 백엔드 모듈

| 모듈 | 하는 일 |
|---|---|
| 터미널 어댑터 | `terminal-backend.mjs`, `hc/core.mjs`, `hc/pin.mjs`, `hc/rpc.mjs`, `hc/model.mjs`, `hc/adapter.mjs`, 환경 `proc-env.mjs`(1절) |
| 옛 판 옮기기 | J8(`herdr-migrate/`) |
| 원격 기계 | 1절(`remote/`: 기계 목록·ssh 통로·원격 hc 설치·원격 어댑터·기계 라우터) |
| 실행 계획 | B3의 설정 파일·인자, 이어 가기 명령(`resume_argv`), 신뢰 예상(`backend/src/launch.mjs`) |
| hook 수신기 | 앞문 worker가 `POST /hooks/claude`에 곧바로 200(PreToolUse는 판 허용 결정을 잠깐 기다림), 본문은 주 스레드가 처리(뜨는 동안 받은 것은 다 뜬 뒤 차례로), `X-MT-Session`·`session_id`로 토큰 검증 |
| 상태 계산기 | 3절 상태·표시. 터미널 상태와 hook 결합(`state.mjs`) |
| 화면 중계 | 가까이 보이는 노드마다 hc attach 스트림(`hc/stream.mjs`)으로 프레임·입력·크기 중계(`relay.mjs`) |
| 화면 요약 | `readScreen`에서 마지막 줄·권한 선택지·신뢰 대화상자·셸 프롬프트(`screen.mjs`) |
| 대화 기록 읽기 | hook `transcript_path` 이어 읽기(복구 무제한), 마지막 지시·대화 보기용 메시지 목록(`transcript.mjs`) |
| 읽기 화면 자료 | `read-view.mjs`(`session.read`: 창 자르기, 보낸 사람을 전달 기록으로 맞추기, 아직 기록에 없는 글(`pend`), 할 일 단계, 세션 정보), `read-kinds.mjs`(Codex·AGY·OmO·Pi·dsh 기록을 Claude Code 도구 이름과 요점 입력으로 맞추기, 버전·맥락·비용·Codex·AGY 권한), `read-branch.mjs`(Claude Code 기록에서 되돌려 버려진 갈래 찾기. `session.messages`·대화에서 보기는 그대로 다 보인다), `stop-turn.mjs`(멈추기 단추, `session.stopTurn`), `take-back.mjs`(고쳐 다시 보내기, `session.editCheck`·`editResend`. 앞 메시지와 파일 되돌리기까지. 세션을 붙잡고 키마다 화면을 읽는다. 붙잡은 동안 전달·키·잠재우기가 `holds`·`refuse`를 보고, `/exit`를 넣는 닫기·잠재우기·도구 다시 열기는 먼저 `settle`로 되돌아가기 화면을 닫는다), `rewind-screen.mjs`(Claude Code·AGY 되돌아가기 화면 읽기. 글귀가 바뀌면 거절한다), `subagent-now.mjs`(서브에이전트 줄: `inner-progress.mjs`가 읽은 진행에 갈래 기록의 끝 64KB에서 찾은 마지막 도구 호출을 더한다. 기록이 자랐을 때만, 읽기 화면이 물을 때만 읽는다). `/new` 뒤에는 읽기 화면만 새 대화를 따라가고(`currentOf`: AGY는 상태 줄이 알린 대화 ID, Codex·dsh는 그 턴 무렵 같은 폴더에 생긴 임자 없는 기록) 판의 이어 갈 대화 ID는 그대로다. 임자가 둘일 수 있으면 고르지 않고 터미널에서 보라고 한다. 상태 줄 명령(`bin/atrium-statusline.mjs`)이 사용자 명령의 마지막 글과 하네스가 준 값(`meter`)을 `tmp/statusline/<세션>.json`에 남기고 읽기 화면은 그것만 읽는다(명령을 다시 돌리지 않음) |
| 전달 대기열 | B1, 제출 확인(`<pasted_content>` 지우고 비교), 취소(`delivery.mjs`, `text.mjs`), 초안 비키기(`draft-aside.mjs`, omo는 정확히 아는 글만) |
| 합치기 | 워커 착지 `land.mjs`·`land-plan.mjs`(판정·merge.json)·`land-git.mjs`(git은 워커 셸), `git.mjs`(읽기만)(K6) |
| 문서 점검 | `doc-check.mjs`(점검 본체, `.atrium/` 안만), `doc-watch.mjs`(지휘 세션 턴 끝·done 알림의 막지 않는 경고 한 줄, `beforeDeliver`, API `docs.status|enable|disable|init`, `atrium docs init|on|off`). 자리·git 경계·topics 점검은 [knowledge.md](knowledge.md) |
| 작업 지식 찾기 | K12. 서비스·API `know.mjs`, worker `know-worker.mjs`, 짓기·찾기 `know-core.mjs`, 원천 `know-sources.mjs`, 순수 함수 `know-text.mjs`, 색인 SQL·판 DB 읽기 `store-know.mjs` |
| 답하기 | A1(`answer.mjs`, 휴대폰 키 `keys.mjs`, 하위 질문 창을 부모에게 `child-asks.mjs`) |
| 저장소 | SQLite(`node:sqlite`, WAL, STRICT): 배치·세션·이벤트·전달·봤음·연결·워크스페이스·덩어리·기능·대화 색인·하위 세션. SQL은 `store.mjs`와 `store-*.mjs`에 둠(예외: `launchers.mjs` 빈 판 확인 한 줄, 다른 프로그램 DB를 읽기만 하는 `hermes.mjs`·`agy-model.mjs`·`convo-read.mjs`·`token-usage-read.mjs`). 14일 지난 도구 실행·터미널 상태 기록은 `event-trim.mjs`가 지움 |
| API 서버 | WebSocket 명령·조회·구독·터미널 프레임 스트림(`api.mjs`) |
| 시험용 CLI `atrium` | API 클라이언트(`bin/atrium.mjs`, `bin/atrium-features.mjs`, 별칭 `bin/mtask.mjs`). 터미널을 직접 부르지 않는다 |
| git 조사 | 브랜치, 변경 파일 수, `git diff --stat`, 워크스페이스 키(`git.mjs`) |
| 자원 감시 | 패널 프로세스·제어기 메모리와 CPU(`resources.mjs`, PC 전체는 `os.cpus()`), 폭주 감시(`resource-guard.mjs`, D1: 세션 메모리, PC 전체 CPU 100%), 펼침 추이 고리(`resource-trend.mjs`), 표는 도우미 snapshot |
| 변경 요약 | 판 이벤트를 "세션 × 종류" 한 줄로 모음(`changes.mjs`, 시험 CLI) |
| 연결 | 4절 F(`links.mjs` 창 공유, `link-notice.mjs`, `backend.mjs`) |
| 패널 추적 | G2·F3(`backend.mjs` `adoptPane`·`promoteShell`·`demoteToShell`·`pollShells`, `screen.mjs` `shellPromptState`, 셸 되돌림 `shell-return.mjs`·`hc/adapter.mjs` `releaseStaleStatus`) |
| 워크스페이스 | G1(`workspaces.mjs`(창 공유), `migrate.mjs`, `git.mjs` `workspaceOf`, `workspace-merge*.mjs`, `store-merge.mjs`), 자동 묶음(`ws-nest.mjs`) |
| 배치(단일 캔버스) | 4절 H. 겹침 풀기 `settleRegions`, 순수 함수 `canvas.mjs`(`groupFrames`·`separateGrouped`·`groupSlot`, 창 공유), 판 전체 정리 `region-layout.mjs`와 덩어리 나무 `dock-tree.mjs`(창 공유), 판 API `canvas-ops.mjs`, 옮기기 `migrate-canvas.mjs` |
| 실제 판 실행 | 바로가기 → `app/scripts/real.cmd` → `real.mjs`. `make-shortcut.ps1`, `npm run real` |
| 검색 | H2(`search.mjs`, `store.searchText`, `store.searchOutputs`) |
| 출력·Thread | I1·I2(`outputs.mjs`, `thread.mjs`) |
| 메모·칸반 | I3·I4(`memos.mjs`, `kanban.mjs`) |
| 결정 카드 | A6(`decisions.mjs`, `store-decisions.mjs`, `todo-tidy.mjs`, `card-answer.mjs`, `auto-ask.mjs`, 창 `Decisions.jsx`) |
| 예약 | I8(`schedules.mjs`, `schedule-board.mjs`, `store-schedules.mjs`) |
| 내 대화 | I6. ★ `session-channel.mjs`, 작업 완료 `session-done.mjs`·`session-hold.mjs`, AGY의 턴 끝과 도는 작업 `agy-tasks.mjs`, 시킨 일·하는 일 `human-told.mjs`, 창 `lib/my-talks.js`(PC·휴대폰 공용 셈). 테두리 빛 `lib/work-light.js` |
| 설정·붙이기 | I7. 설정(`settings.mjs`), 호출자(`launchers.mjs`), I 기능 연결(`features.mjs`), 트레이(`app/src/main/tray.mjs`) |
| 화면 언어 | 영어(기본)·한국어(`lib/i18n.js`, `locales/en.js`·`ko.js`, 설정 `language`). 백엔드 문구는 `message`와 번역 키(`msg`, 오류 `key`·`vars`, `backend/src/msg.mjs`)를 함께 두고 판 API·`/branch` 응답은 글 열쇠(`text-error.mjs`)가 있는 message를 받는 쪽 언어로 다시 짓는다(`board-msg.mjs`). 세션은 띄울 때의 판 언어(`sessions.lang`, env `ATRIUM_LANG`, `lang.mjs`)로 안내문·스킬·플러그인·판 알림·`atrium` 출력(판 응답 봉투 `lang`)을 받고, 결정·할 일 카드와 사람 CLI(데이터 폴더 `board-lang`)는 판 언어, 판 밖(런처·Node 확인)은 OS 지역 설정이다. 글은 `backend/src/texts/<영역>.mjs`(없는 열쇠는 en), 한국어 판은 옛 글 그대로이고 알림 머리만 언제나 `[Atrium]`이다. 레인 바뀜 기록은 쓸 때의 판 언어로 남는다(P513). 한국어 고정 글은 `check:hangul` 장부가 막는다(P416~P423). 역할은 코드(worker·head·peer)로 저장하고 옛 값도 읽는다 |
| 대화 목록·되찾기 | 4절 J. 색인·묶임(`convos.mjs`), `revive.mjs`, 되살리기·다시 열기·판 밖 대화 이어 가기, 보관, 리포 스스로 찾기(`recall.mjs`, `archive.mjs`, 표 `archive` `store-recall.mjs`), 창 `Sidebar.jsx` |
| 판 밖 대화 노드·missed | J6. 띄움 관계(`spawns.mjs`), 분류·삭제(`missed.mjs`), 자리(`convo-canvas.mjs`, 창 공유), API `recall.mjs`, 창 `ConvoNode.jsx` |
| 노드 얼굴과 들어가기 | 7.2. 얼굴(`lib/faces.js`), 종류 아이콘(`lib/kinds.js` `shownKind`: 로고 `assets/kinds/`), 덩어리 진입(`lib/nav.js`) |
| 화면 생김새 | 7.1. 색 토큰 `tokens.css`(`--accent`, `--st-working`, `--st-shell_running`, `--attn`·`--attn-ink`)·`lib/tokens.js`, 내장 OFL 글꼴(`fonts.css`, `dist/fonts/`, `app/THIRD_PARTY_NOTICES.txt`), 아이콘(`lib/icons.jsx`), 크롬(`Chrome.jsx`) |
| 가지 펼치기 | 4절 K. 모델 풀기 `models.mjs`, 하위 명령·나무 자리(`branch.mjs`, `bin/atrium-child.mjs`, 별칭 `bin/mtask-child.mjs`, 창 `Branch.jsx`, `lib/branch.js`) |
| 잠재우기 | D4(`sleep.mjs`, `repoSleepPlan`·`sessionSleepPlan`·`sessionActivity`, `draftAfterInput`, `sleepAfterMin`·`sessionSleepAfterMin`, 세션 안 예약 `cc-sched.mjs`·`cc-carry.mjs`, 막 띄운 세션을 끝난 것으로 적지 않기 `launch-hold.mjs`), 끝난 하위 닫기 `done-close.mjs`(`doneCloseAfterMin`) |
| 이름 옮기기 | 옛 이름(multitask) 판 한 번 옮기기(`rename-migrate.mjs`, `app/src/main/profile.mjs`). 환경 변수 `config.mjs` `envVar`(ATRIUM_*, 옛 MTASK_*) |

직접 만들지 않는 것(터미널 서버 담당): PTY 띄우기·유지, 세션 등록부, 막힌 패널 입력 거부.

## 불변식과 함정

- 이관 때 문장을 옮기지 않아, 이 주제의 불변식·함정은 위 `지금 기준` 안에 원문 순서대로 있다.

## 원문 입구

- 코드: 위 표의 모듈 칸 경로(파일 이름만 적힌 것은 `backend/src/` 아래).
- 단위: P416, P423, P513
- 문서: `.atrium/docs.json`
- 옛 작업 기록(대표): `.atrium/private/log/p423-en-finish.md`, `.atrium/private/log/p416-english-ux-audit.md`
