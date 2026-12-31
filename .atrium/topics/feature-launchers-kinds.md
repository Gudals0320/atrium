# 기능 F5: 다른 종류
관할: 다른 종류, omo, AGY, dsh, Hermes, pi, `backend/src/harness.mjs`, `backend/src/hc/adapter.mjs`, `backend/src/pi-models.mjs`, `backend/src/omo-models.mjs`, `backend/src/omo-record.mjs`, `backend/src/risky-words.mjs`, `backend/src/dsh.mjs`, `backend/src/hermes.mjs`, `backend/src/agy-models.mjs`, `backend/src/codex-models.mjs`, `app/src/renderer/assets/kinds/**`

## 지금 기준

- **F5 다른 종류.** `startAgent`(hc `terminal.run`)로 띄우고 hook, 이어 가기 명령, 신뢰 예상 없이 인자를 넘긴다. 판 env(토큰 `sessions/<ID>.token`)와 PATH 앞 `bin/`(`atrium`)은 띄우는 터미널의 env로 준다(startAgent env·pathFirst). 제출 확인은 터미널 `working`, 마지막 답은 화면 기록(`readScreen`의 `recent_unwrapped`)에서 고른다(`answerSource: screen`). 사람 CLI `atrium answer`(`session.answer`)는 `answer_in_terminal`로 거부하고(부모의 답은 K5), 휴대폰 키 패드는 종류와 상관없이 키를 보낸다. 하네스 안내문은 `harness.mjs` `HARNESS_PROMPT`다.
  - pi는 연결 없이 pi 자기 설정(`~/.pi/agent`)으로 띄우는 것이 기본이다. 마지막 답은 세션 파일(`answerSource: session`), 모델 목록은 `pi --list-models`(`pi-models.mjs`)다.
  - omo(OmO, senpi = pi 계열)는 pi 꼴 어댑터이고 상태는 OSC 7501, 모델 목록은 `omo --list-models chatgpt-subscription`(`omo-models.mjs`)이다. 같은 세션 파일의 덧붙은 줄에서 열린 질문·할 일 단계·goal·생명 주기·user 메시지·실패한 턴을 읽는다(`omo-record.mjs`). OmO는 받은 스티어링을 도는 도구 호출 뒤에 읽고, goal·ulw 워커는 몇 시간 한 턴이라, 그 턴(생명 주기 `running`)에 15분 넘게 묶인 사람·에이전트 대기열 글은 스티어링으로 한 번 넣는다(B1). 질문 중이거나 못 넣으면 보낸 쪽 15분 알림, 워커는 `atrium inbox`(P440). 턴이 끝나고 뒤 일만 남은 동안(생명 주기 `waiting_children`·`waiting_background`)은 7501이 working이어도 대기열 글을 보통 보내기로 넣는다(`omoBgOnlyOf`, 그 상태의 입력은 곧바로 새 턴이 된다) [`backend/test/omo-queue.test.mjs`]. 화면에서만 읽은 막힘의 사람 필요는 `screenAskNoticeSec`(30초) 이어질 때만 알리고, `no_question`은 마지막 질문 창이 언제·어떻게 닫혔는지를 싣는다(P441). Esc로 멈춰도 백그라운드 일이 남으면 7501 working이라 판은 기록의 멈춤을 쉼으로 본다(P427). Ctrl+C는 입력 칸 비우기다. 기다리지 않는 질문은 받음 결과로 닫지 않고 생명 주기가 사람을 기다리는 동안 연다. 열린 질문은 `rt.recordAsk`로 응답 필요(kind question)가 되어 부모 질문 알림(A1·K5)·`atrium wait`에 실리고, `atrium read --json`은 `record` 요약을 준다. omo에 판·에이전트가 넣는 글·안내문과 omo가 친 `atrium`의 사람 글 출력에서는 홀로 선 소문자 하네스 이름을 OpenCode로 바꾼다(`risky-words.mjs`).
  - AGY(`agy`)는 기본 권한 생략(`--dangerously-skip-permissions`)과 `--settings {"altScreenMode":"always","permissions":{"allow":["command(atrium)",...]}}`(휠용 + `--mode auto` 선택 시 `atrium`·`git`·`npm`·`node`·`pnpm`·`gh`·`python` 자동 승인, `mtask` 제외; 같은 키는 사용자 값, `permissions.allow`·`trustedWorkspaces`는 합집합 병합·`ask`/`deny` 유지)로 띄운다. 주 Git 저장소가 이미 사용자 `settings.json`의 `trustedWorkspaces`에 있으면 워크트리 세션의 `--settings`에 해당 워크트리 경로를 세션 한정으로 상속한다(`agyWorktreeTrust`, 전역 `settings.json` 미수정; `filesDir`·`sessionId`가 있으면 `filesDir/agy/settings-<sid>.json` 파일로 넘겨 명령줄 한도를 피한다) [`backend/test/agy-wt-trust.test.mjs`].
  - dsh는 dsh-TUI(`dsh-tui`)로 띄운다. 세션마다 `harness/dsh/<세션>.patch.yml`을 `--patch`로 주어 판 안내문을 플러그인(`atrium-board.mjs`) 시스템 프롬프트 조각으로 더하고 `session-log-deepseek`를 끈다. 상태는 OSC 7501, 기록은 `dsh.mjs`가 읽고, 이어 가기는 `--resume`이다.
  - Hermes(+OMH, 종류 hermes, K8 기본 켬)는 `hermes --tui`로 띄우되 세션·도구가 패널 밖 공용 데몬에서 돌아, 안내문은 env `HERMES_EPHEMERAL_SYSTEM_PROMPT`, atrium은 세션별 감싸개(`harness/<종류>/bin-<세션>/`을 PATH 맨 앞)로 준다. 상태는 화면 상태 줄(`hermesStateOf`), 세션 ID·마지막 답·바쁨은 `state.db`(읽기 전용, `hermes.mjs`)에서 읽는다. `--reasoning`을 받지 않아 노력 수준(`atrium child --effort` 포함)은 판이 빈 입력 칸에 `/reasoning <값>`을 넣는다(`typeReadyInput`). 승인 칸은 `--yolo`다. 감싼 호출자 `omh`(`HARNESS_WRAPPERS`)도 hermes 계열로, `omh --new`·`omh --resume <ID>`로 띄우고 모델은 env `HERMES_MODEL`, 상태는 `omhStateOf`다.
  - 명령 한 줄 런처에는 하네스 계열 칸(자동·셸·hermes·agent)과 자체 오케스트레이션 칸이 있다.

## 불변식과 함정

- 이관 때 문장을 옮기지 않아, 이 주제의 불변식·함정은 위 `지금 기준` 안에 원문 순서대로 있다.

## 원문 입구

- 코드: 관할 줄의 경로와 본문의 백틱 경로.
- 단위: P427, P440, P441
- 옛 작업 기록(대표): `.atrium/private/log/p441-delivery-dc.md`, `.atrium/private/log/p440-delivery-design.md`
