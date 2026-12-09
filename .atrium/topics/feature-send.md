# 기능 B: 말 걸기와 시작하기
관할: 전달, 대기열, 스티어링, 말 걸기, 새 세션 시작, `backend/src/draft-aside.mjs`, `backend/src/screen.mjs`, `backend/src/queue-notice.mjs`, `app/src/renderer/lib/cmd-input.js`, `backend/src/uploads.mjs`, `backend/src/voice.mjs`, `backend/src/voice-engine.mjs`, `backend/src/voice-engine.py`, `backend/src/voice-install.mjs`, `app/src/renderer/VoiceSettings.jsx`, `app/src/renderer/lib/voice-engine-view.js`, `app/src/renderer/GazeTag.jsx`, `app/src/renderer/lib/gaze-pick.js`, `app/src/renderer/CommandBar.jsx`, `app/src/renderer/lib/cmd-head.js`, `app/src/renderer/DeliveryQueue.jsx`, `app/src/renderer/lib/delivery-queue.js`, `backend/src/delivery.mjs`, `app/src/renderer/lib/steer.js`, `app/src/renderer/SpawnDialog.jsx`, `app/src/renderer/Voice.jsx`, `app/src/renderer/lib/voice-text.js`, `app/src/main/media-permission.mjs`, `app/src/renderer/QuickName.jsx`, `backend/src/launch.mjs`

## 지금 기준

### B. 말 걸기와 시작하기

- **B1 `@이름`으로 말 걸기.** 세션별 전달 대기열(`deliveries`, 차례 `seq`, 출처 사람·에이전트·판과 보낸 세션)이 있어 서로 막지 않는다. 판이 띄운 에이전트에만 보내고(셸은 `not_agent`), waiting·working이나 사람 입력 직후에는 기다렸다 한 번에 넣는다. 쓰다 만 글은 사람이 치는 중이 아닐 때 비켰다 제출 뒤 되돌린다(`draft-aside.mjs`, `screen.mjs` `*InputBox`). Claude Code 화면에 고르기·설정 창(잰 표지, `screen.mjs` `claudeDialog`)이 떠 있으면 보내지 않고 `dialog_open`으로 기다렸다 닫히면 넣는다(표지 없는 화면은 그대로 보낸다, P442). 뒤 일만 도는 Claude Code(`bgOnlyOf`)는 쉬는 세션처럼 넣는다. 판은 Branch를 대기열보다 먼저 만들므로, Branch가 만드는 것이 대기열 사건(전달 실패·취소 때 실은 줄 되돌리기)을 받으려면 처음 쓸 때 잇거나 대기열을 만든 뒤 다시 잇는다(Decisions P295, BriefNotices·DocWatch P411, LaneDrive·PlanNotes P504).
  - 넣기: 보통 hc `terminal.send`다. Codex는 Windows에서 큰 붙여 넣기 전에 온 Enter를 줄바꿈으로 받으므로, 판이 bracketed paste로 넣고 다 들어간 것을 화면에서 본 뒤 Enter를 친다(`adapter.pastePrompt`, `screen.mjs` `codexPasteState`).
  - 제출 확인: Claude Code는 `UserPromptSubmit`(턴을 열지 않는 로컬 슬래시 명령은 보낸 뒤 1초부터 화면으로: 입력 칸이 비면 `command`, 고르기·설정 창 표지면 `command_dialog`, 8초 안에 못 보면 `command_unseen`, P442. 셸 모드로 도는 `!` 명령도 hook이 없어 같은 길이고 먼저 세션 기록에서 이 전달 뒤에 쓰인 같은 명령의 `<bash-input>` 줄로 `shell`을 본다, P445. 둘 다 다시 보내지 않는다), 기록을 읽는 OmO는 기록에 전문이 user 메시지로 든 것으로만 확인하고(OmO가 쉼 뒤 스스로 턴을 연다. 쥔 글 동안 뒤 글은 기다리고 기한이 지나면 `omo_held`·`record_missing`으로 풀고 알림, P434), 다른 종류는 화면이다. 늦으면 Enter·재전송으로 되살리고(`!`로 시작하는 글은 어느 종류든 재전송하지 않는다) 끝내 없으면 "확인 못 함"이다. 그 전달도 잠시(`lateConfirmMs`) 기억해 맞는 `UserPromptSubmit`이 오면 confirmed(늦게 제출)로 바꾼다.
  - 막힘: 터미널이 거부하면 물러났다 다시 하고, 기준(`deliveryMaxWaitMs`)을 넘으면 "전달 막힘" 알림과 취소를 준다. 실패한 에이전트 글은 보낸 세션에 판 알림으로 알린다(`senderLost`). 닫힌 세션의 대기 글은 한 번에 끝난다.
  - 대기열과 스티어링: 글은 기본이 대기열이다. 스티어링(Ctrl+Enter, 휴대폰 단추, `session.send`의 `steer`, `atrium prompt --steer` = `atrium prompt --now`, `delivery.now`)은 대기 글 맨 앞에 서고, 일하는 Claude Code에는 대기 메시지로(입력 칸 `❯` 줄, `isRuleLine`), 일하는 Codex에는 지금 턴으로, 일하는 OmO에는 입력 칸(`omoInputBox`)이 비었을 때 글+Enter로 지금 턴의 도구 호출 뒤에 들어간다(받음은 생명 주기 humanInputRevision으로 확인하고, 끊긴 턴 뒤 OmO 대기열에 갇힌 글은 한 번 Alt+Q로 되돌려 같은 글일 때만 Enter, 못 하면 `steer_held`, P417). Claude Code에 보내는 `!` 셸 명령은 스티어링이어도 지금 턴에 넣지 않고 `shell_command`로 기다린다(대기 메시지는 hook이 없어 두 번 돌 수 있다, P445). 못 넣으면 까닭(`steerWhy`)을 보이고 턴 끝에 보낸다. 일하는 중 입력을 못 받는 세션(opencode·pi·AGY·dsh·OmO를 뺀 자체 오케스트레이션(`STEER_ORCH_KINDS`), hook 없는 Claude Code)과 done 보고·판 알림은 늘 대기열이다. 대기 중 전달은 순서·편집·취소가 된다(보낸 에이전트는 자기 글만 `atrium cancel`·`prompt --replace`, 일의 첫 지시·판이 만든 글은 거절). 에이전트 글은 `--ttl`을 걸 수 있고, 10분(`staleHeaderMs`) 넘게 기다린 글은 늦게 들어간 글 머리 한 줄을 달고 들어가며, 15분(`stallNoticeMs`) 넘게 묶이면 보낸 세션에 한 번 알린다(`queue-notice.mjs`). 받는 쪽은 `atrium inbox`로 자기 대기 글을 꺼내 받는다. 대기열을 스티어링으로 바꾸지는 않는다(2026-12-03 사용자, P440).
  - `@`는 새 이름과 기존 주소를 모두 받는다. 명령줄·붙여넣기·음성 입력은 `lib/cmd-input.js`, `uploads.mjs`, `voice.mjs`다. 음성은 판 PC의 로컬 엔진(`voice-engine.py`, 백엔드가 stdio로 띄우는 sidecar, `voice-engine.mjs`)이 말 구간을 나눠 전사한다: 방법 `voice.start`·`voice.stop`·`voice.warm`, 이벤트 `voice.text`(미리보기는 interim, 확정은 final)·`voice.end`·`voice.state`. 엔진이 없으면 `voice_no_engine`이고 설치·지우기는 `voice-install.mjs`(설정 › 음성, 이 PC 창만)다. 녹음 중 보내기는 마지막 확정을 받았을 때만 보낸다. 옛 `SONIOX_API_KEY`는 읽지 않고 터미널 env에서 계속 뺀다(`proc-env.mjs`).
  - 받는 이 미리 채우기: 빈 명령줄에 판에서 누른 세션(`autoTag`), 없으면 판 가운데 세션의 `@태그`를 넣는다(시선 태그: 판이 멈춘 뒤 `GazeTag.jsx`·`lib/gaze-pick.js`). 시선 태그는 점선 칩·노드 점선 테이고 창 설정 `mt.gazeTag`로 끈다. @태그 없이 보내면 그 순간 누른 세션(화면에 있으면)이나 시선 점수 1등에게 보내 알림으로 밝히고(설정과 상관없음), 화면에 세션이 없거나 세션 맵이면 보내지 않는다(P436).
- **B2 여러 세션에.** 대상은 `@이름`(여럿 가능)과 `@all`(H8)이며, 셸이 하나라도 있으면 전체를 거부한다.
- **B3 새 세션 시작.** (1) `<데이터 폴더>\sessions\<세션 ID>.json`에 http hook, 세션 hook 토큰, 하위 세션 명령 env·승인 규칙(K)을 값으로 쓴다. (2) `workspace.create`. (3) `agent.start`에 `--session-id <새 UUID>`, `--settings`, `--no-chrome`, 권한 모드, 모델, 플러그인·짧은 안내(F)를 넘긴다. (4) 첫 지시는 ready 뒤 B1로 보낸다. 첫 폴더면 trust_wait를 미리 보이고 신뢰는 대신 누르지 않는다. 설정 파일은 D2에서 지운다. 백엔드가 뜰 때(`refreshSettings`)와 다시 띄우기 직전(`launchOf`)에 옛 설정 파일에 빠진 판 hook(`HOOK_EVENTS`)만 더한다(Claude Code는 시작 때만 hook을 읽는다). 호출자(F6)를 주면 기본값으로 쓰고 함께 준 값이 덮는다.

## 불변식과 함정

- 이관 때 문장을 옮기지 않아, 이 주제의 불변식·함정은 위 `지금 기준` 안에 원문 순서대로 있다.

## 원문 입구

- 코드: 관할 줄의 경로와 본문의 백틱 경로.
- 단위: P295, P411, P417, P434, P436, P440, P442, P445, P504
- 옛 작업 기록(대표): `.atrium/private/log/p445-bang-confirm.md`, `.atrium/private/log/p442-slash-confirm.md`, `.atrium/private/log/p440-delivery-design.md`, `.atrium/private/log/p436-cmdbar-no-tag.md`, `.atrium/private/log/p434-long-message-cut.md`, `.atrium/private/log/p417-omo-steer.md`
