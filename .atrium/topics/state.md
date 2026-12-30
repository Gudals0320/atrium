# 통신 속도와 세션 상태 모델
관할: 세션 상태, 상태 모델, hook, 통신, unseen, quiet, 추정 표시, `backend/src/state.mjs`, `backend/src/exit-revoke.mjs`, `backend/src/config.mjs`, `backend/src/sleep.mjs`, `backend/src/text.mjs`, `backend/src/hook-front*.mjs`, `app/src/renderer/lib/bg-work.js`

## 지금 기준

### 3. 세션 상태 모델

판이 띄운 세션의 상태는 아래 일곱 가지와 판이 잠재운 `sleeping`(D4)이다. 터미널 상태가 기준이고 hook은 상세·오류를 더한다. hook이 없는 세션(판에 올린 에이전트, Claude Code가 아닌 종류)은 터미널 상태로 정하며(omo는 기록의 열린 질문을 더해 쉬어도 사람을 기다리면 waiting, 실패한 턴 뒤 쉬면 error(`rt.turnError`)이고, 일하는 중에는 보지 않는다), 셸은 `shell_idle`, `shell_running`이다(G2).

| 상태 | 뜻 | 들어오는 신호 |
|---|---|---|
| starting | `startAgent` 뒤 준비 전 | `startAgent` 응답(`launchPending`). 서버 재시작 직후 `unknown` 포함 |
| trust_wait | 첫 폴더의 Claude Code 신뢰 대화상자 | 시작 전 `~/.claude.json` `projects`의 `hasTrustDialogAccepted`로 예상(폴더에서 git 루트까지, 링크 워크트리는 주 저장소 루트도: Claude Code는 신뢰된 주 저장소의 워크트리를 묻지 않는다, P413). 시작 뒤 터미널 `blocked`이고 묻는 hook 없이 화면에 "Quick safety check"가 있을 때(`launch_pending: true`와 `agent_session` 없음은 보조 신호) |
| ready | 입력 대기 | 터미널 `idle` 또는 `done` |
| working | 턴 진행 중 | 터미널 `working`. hook `UserPromptSubmit`, `PostToolUse`가 먼저 오지만 판정은 터미널로 한다 |
| waiting | 사용자 답 필요 | 터미널 `blocked` + hook `PermissionRequest` 또는 `PreToolUse`(`AskUserQuestion`, `ExitPlanMode`. 무엇을 묻는지는 이 hook으로 받음). `Notification`(`permission_prompt`)은 보조 신호 |
| error | 턴 실패(프로세스 생존) | hook `StopFailure`(`rate_limit`, `overloaded`, `authentication_failed` 등) |
| exited | claude 종료 | hook `SessionEnd`, 뒤이어 `agent_released`·`unknown`. 패널은 셸로 남음. 종료 종류는 `state.mjs` exitKind(normal·user·terminal_stopped·trust_declined·other). hook 없이 끝나 신뢰 거부로 짐작한 것(`exit.guessed`)은 사람 글에 "시작 직후 종료(코드 n)"로 쓰고, 끝 화면의 오류 줄(≤3)을 `exit.screen`에 둔다. hook 없는 AGY(`hooked: false`)도 시작 직후(`phase === 'starting'`) 비정상 종료면 같은 식으로 `exit.error`·`exit.screen`을 모은다 [`backend/test/agy-lifecycle.test.mjs`]. 잘못 정한 끝남은 되살린다(`exit-revoke.mjs`, 이벤트 `exit_revoked`) |



덧붙이는 표시:

- **작업 완료(unseen):** ready 시각이 마지막 본 시각보다 늦다. 판 자체 봤음 기록을 쓰고, 노드 클릭·칩·`N` 이동, 작업 완료 칩 펼침의 "모두 읽기"(목록 전부)가 봤음이다. 판에 열린 일 부모(잠든 부모 포함)가 있는 하위의 끝난 턴은 세지 않고(`unseenSub`, 부모가 닫히거나 떼이면 다시 세고, 하위를 열면 봤음), 동료·독립은 맨 위 세션처럼 센다. ★ 세션은 이 대신 `doneAt`이다: 스스로 이어 갈 까닭이 없이 끝났고 사람이 처리하지 않은 때([feature-my-talks](feature-my-talks.md)).
- **조용함(quiet):** working인데 출력과 hook이 일정 시간(`config.mjs` `quietMs`) 없다.
- **전달 중(delivering):** 보낼 메시지가 대기열에 있다.
- **끊긴 턴:** 터미널 서버 재시작 직전 working·waiting이던 세션, 셸에서 돌던 명령(C3, I9).

## 불변식과 함정

### 2. 통신 속도

통신은 병목이 아니다. 설계 규칙은 넷이다.

- 짧은 시간에 터미널 서버를 수천 번 부르는 설계를 피한다.
- hook은 http 방식으로 받으며 먼저 200으로 응답하고(PreToolUse만 판의 허용 결정을 잠깐 기다린다) 그 뒤 토큰을 검증해 처리한다.
- 화면은 가까이 보이는 노드에만 보낸다. 노드마다 제어기(hc attach 스트림, `controllerPid`는 스트림 번호)가 하나 붙는다.
- 화면 글자를 긁어 상태를 정하지 않는다(예외: 상태를 알리지 않는 Hermes의 상태, AGY의 blocked 확인, 신뢰 질문과 워크트리 나가기 질문). 상태는 터미널 상태와 hook으로, 내용(마지막 답·지시·도구 사용)은 hook 입력과 대화 기록으로 얻는다. 화면 읽기(`readScreen`)는 요약 얼굴, 시작 대화상자, 권한 선택지, hook 없는 세션 답, 셸 상태, 전달 전 입력 칸 확인, 잠재우기·워크트리 종료 확인 창, AGY 작업 줄에 쓴다.

### 3. 세션 상태 모델의 규칙

규칙:

- `SessionStart`는 http hook으로 오지 않아 시작 직후 ready는 터미널 `idle`로 잡는다.
- `SubagentStop`은 상태를 바꾸지 않는다.
- hook 붙은 Claude Code의 working 구간이 `UserPromptSubmit`·`Stop` 없이 끝나면 턴 없는 일(`/compact` 등)이라 완료·마지막 답·알림을 만들지 않는다. 압축은 세션이 정말 기다릴 때만 `estimate: compacting`이다: 사람의 `/compact`, 쉬는 동안의 압축, 도는 도구 없이 멈춰 선 턴의 압축. `PreCompact` 때 도구가 돌고 있었거나 그 뒤에 턴이 움직이면(도구, 턴 끝, 새 지시, 기록의 새 글) 뒤 압축(`rt.compact.behind`)이라 working 그대로다(`state.mjs` `trackTools`, 지금 도는 주 에이전트의 도구는 `rt.tools`). 전달은 이 표시가 아니라 `compactOpen`과 `compactBlocks`로 정한다.
- `Stop`·`SubagentStop`의 `background_tasks`(`running`)를 `rt.bg`에 둔다. 요약의 `background { n, kinds, items [{ kind, label, id?, startedAt?, sub?, old? }], at }`는 `rt.bg`와 claude 아래 도구 명령 프로세스를 합친 값이다(`sleep.mjs` `backgroundList`). 뒤로 간 명령은 턴 중에도 `PostToolUse`의 `backgroundTaskId`로 바로 더한다(`bg-tasks.mjs`). hook의 목록에는 주인이 없어, 하위 에이전트가 도는 동안 처음 보인 셸은 그 하위의 것(`sub`)으로 본다. 턴이 끝나고 뒤 일만 남았는지는 `rest` 하나로 말한다(`session-hold.mjs` `atRest`, 요약과 휴대폰 줄에 싣는다). 휴대폰 줄의 `background { n, items }`에는 하위 에이전트와 `sub`·`old`가 없다. 뒤 일 종료의 `<task-notification>` 턴은 마지막 지시가 되지 않는다(`text.mjs` `promptTask`).
- 터미널 상태와 hook이 어긋나면 추정 표시를 한다. 터미널은 모르는 대화상자를 `idle`로 판정할 수 있다.
- 터미널 `blocked`는 묻는 hook이 있으면 waiting, 화면에 "Quick safety check"면 trust_wait, 워크트리 나가기 질문이면 worktree_exit, 아니면 "알 수 없는 대화상자"다. 지금 Claude Code는 신뢰 질문 중에도 7501 blocked(`kind: permission`)를 스스로 말하고, 7501을 아직 말하지 않은 판이 띄운 화면에 신뢰 질문이 보이면 어댑터가 blocked(`kind: trust`)를 흉내 내고 글을 거부한다.
- AGY는 뒤 명령·타이머·서브에이전트가 남으면 턴이 끝나도 터미널이 working이다. 세션 상태는 그대로 두고, 턴 끝(`rt.taskRest`)과 도는 작업(요약 `background`의 shell·timer·cron·agent)은 대화 기록에서 읽는다(`agy-tasks.mjs`, [feature-my-talks](feature-my-talks.md)). 전달도 기록의 턴 끝을 본다([feature-send](feature-send.md)). 화면의 작업 줄("1 task(s)")은 사용자가 AGY 상태 줄을 쓰면 나오지 않는다 [`backend/test/agy-tasks.test.mjs`].
- hook 없는 AGY의 blocked는 화면에 창(권한·질문·신뢰 표지)이 없고 입력 칸이 보이면 0.8초 뒤 다시 읽어 같을 때 끝남(ready, `rt.agyRest`)으로 보고, 전달은 보내기 직전 화면을 다시 본 뒤 hc `terminal.send` force로 넣는다(AGY는 질문 없이 끝나도 blocked를 낸다, K12) [`backend/src/screen.mjs`]. 일반 선택지 질문 창(`parseAgyQuestionDialog`)은 `rt.agyAsk`(`kind: 'question'`)로 올려 부모 라우팅을 지원하되, `trustScreen`(`trust_wait`)과 권한·파일 접근 승인은 항상 사람 몫으로 남긴다 [`backend/test/agy-child-ask.test.mjs`].
- waiting은 그 도구의 `PostToolUse`가 오거나 터미널 상태가 `blocked`에서 `working`·`idle`로 바뀔 때 끝낸다(거부·취소에는 `PostToolUse`가 오지 않는다).
- 권한 상세에서 `Bash`와 `PowerShell`은 같은 부류다.
- hook 본문의 `permission_mode`(`default`, `acceptEdits`, `plan`)를 세션 상세에 둔다.
- Claude Code는 긴 대화를 턴 안에서 뒤로 압축한다: PreCompact는 턴 중에, PostCompact는 다음 턴이 열릴 때 온다. 그 사이 턴은 평소대로 돈다. 전에는 이것을 압축 중으로 보여 8분째 도는 명령 앞에서도 "대화를 압축하는 중"이라 했고, 뒤 일이 터미널을 working으로 붙들면 그 추정이 턴이 끝난 세션의 대기열 글을 몇 시간 막았다(실제 판 114·187분, `bgOnlyOf` `compactBlocks`) [`backend/test/bg-queue.test.mjs`, `backend/test/compact-behind.test.mjs`].

## 원문 입구

- 코드: 관할 줄의 경로와 본문의 백틱 경로.
- 단위: P413
- 옛 작업 기록(대표): `.atrium/private/log/p413-worktree-trust-predict.md`, `.atrium/private/log/p159-relations-followup.md`, `.atrium/private/log/p132-hc-only-sidebar-type.md`, `.atrium/private/log/p117-hc-default.md`, `.atrium/private/log/p420-en-notices.md`, `.atrium/private/log/p396-board-schedule.md`, `.atrium/private/log/p395-sleep-scheduled.md`, `.atrium/private/log/p258-unconfirmed-false-alarm.md`
