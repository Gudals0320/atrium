# API: 세션과 전달, 캔버스와 워크스페이스
관할: 판 API, session.*, board.*, workspace.*, launcher.*, dock.*, `backend/src/api.mjs`, `app/src/renderer/api.js`, `backend/src/session-channel.mjs`

## 지금 기준

### 6. API

판 API는 터미널 백엔드를 숨긴다. WebSocket `{ id, method, params }` 요청이며 `atrium call <메서드> <JSON>`으로도 부른다. 응답·오류 세부는 코드 주석에 둔다.

- 되돌릴 수 없는 명령(`session.kill`, `terminal.stop`, `terminal.restart`, 지우기)은 `confirm` 없으면 확인 문구만 돌려준다(BRIEF 4절). `launcher.delete`·`keys.remove`는 바로 지운다.
- `sessionId`·`session`은 ID·이름, `workspace`는 키·이름·내부 경로를 받는다.

**세션과 전달**

| 판 API | 어댑터(`hc/adapter.mjs`) 호출이나 출처 |
|---|---|
| `session.spawn { cwd, launcher?, name?, prompt?, model?, effort?, permissionMode?, kind?, args?, command? }` → `{ sessionId, name, workspaceKey, termWorkspaceId }` | `createWorkspace` + `startAgent`, 첫 지시는 ready 뒤 `prompt`. `kind: "shell"`은 `createWorkspace`만, `launcher` F6 |
| `session.send { target, text, workspace?, source?, whileWorking?, from? }` → `{ deliveries: [{ deliveryId, sessionId }], threadItemId }` | 대상별 `prompt`(B1). 셸은 `not_agent`. `from: 'pane'`(내 대화의 입력칸)이면 그 글이 닫은 카드의 답한 곳이 `pane`이다(아니면 `bar`). 답인 카드만 닫는다(feature-notice A6) |
| `delivery.cancel { deliveryId }` | 판 대기열 |
| `session.answer { sessionId, toolUseId?, since?, choice \| picks, text? }` → `{ sent, label, steps }` \| `{ sent: false, reason }` | `getAgent` 확인 뒤 `sendKeys`·`sendText`(A1). hook 없으면 `answer_in_terminal`. 바깥 프로그램의 답은 `/entry`로만 한다(api-entry) |
| `session.keys { session, keys }` → `{ sent, keys }` | 허용 키만 패널에 보낸다. 세션마다 차례, 이벤트 `keys` |
| `session.kill { sessionId, confirm, after?, worktree? }` | `/exit`(다른 종류 `ctrl+c` 두 번), `closePane`·`closeWorkspace`. `after` `archive`·`delete`, `worktree` `keep`·`remove`(D2) |
| `session.markSeen`, `session.touch`, `session.briefing`, `session.clearInterrupted`, `board.markSeen { at }` | 판 기록, 대화 기록(`session.briefing` = CLI `atrium brief`) |
| `session.read { session, rec?, afterSeq? \| beforeSeq? }` → `{ ok, rec, messages, firstSeq, lastSeq, more, steps, turn, now, fail, info, line, out, subs, bgEnded, pend, edit, from?, gone?, reset? }` | 읽기 화면용 대화 기록(`read-view.mjs`). 기록 파일을 자란 만큼만 읽고 코드 변경·도구 결과 글은 싣지 않는다(SDK 세션은 결과 앞부분을 싣는다). `info` `{ version, plan, ctx { used, size, pct }, cost, perm { id, raw }, cwd, git { branch, worktree, changed } }`(모르면 null), `now` REPL 안에서 도는 도구 `{ tool, input, at?, wait? }`(`wait` Poll로 기다리기만 함, 없으면 null), `bgEnded` 기록에 이미 끝났다고 적힌 뒤 일의 id, `fail` 오류로 끝난 마지막 턴의 까닭(Codex, 없으면 null), `line` 상태 줄 명령의 마지막 글, `out` 보낸 글의 전달 상태, `subs` 도는 서브에이전트 `{ total, running, failed, cancelled, items [{ name, state, startedAt, endedAt, now? }] }`(없으면 null. `now`는 `{ k: tool\|write\|think, tool?, input? }`이고 세션 요약에는 싣지 않는다), `pend` 보냈지만 아직 기록에 없는 글 `[{ id, text, who, at, st, cmd? }]`(`st` 전달 상태, 기록에 적히면 빠지고 그 메시지에 같은 id가 `did`로 붙는다. `ok: false`에도 있다), `from` 끝을 다시 주는 자리(AGY), `gone` 이어 받는 창이 뺄 자리 `[[처음, 끝)]`(Claude Code에서 앞 메시지로 되돌려 버려진 대화. 처음부터 받는 답에는 이미 없다). 못 읽으면 `ok: false`와 `why` |
| `session.stopTurn { session }` → `{ sent, reason? }` | 읽기 화면의 멈추기(`stop-turn.mjs`): 도는 턴에 Esc 한 번. Claude Code·Codex·AGY·OmO·pi만. 일하는 중이고 기다리는 질문이 없고 보내기 직전 화면에 입력 칸이 보일 때만 보낸다. 아니면 `reason` `unsupported`\|`not_working`\|`background`(턴은 끝나고 뒤 일만 돎)\|`asking`\|`screen`\|`again`(같은 턴에 4초 안에 또 옴). SDK 세션은 `session.sdkStop` |
| `session.editResend { session, rec, seq, text, older?, last?, files? }` → `{ ok: true, deliveryId, confirmed, files? }` \| `{ ok: false, at, reason, files? }` | 읽기 화면의 고쳐 다시 보내기(`take-back.mjs`): `session.read`의 `edit`(고칠 수 있는 끝 메시지의 `seq`, 없으면 null)나 `ed: true`인 앞 메시지(`older`)를 거두고 새 글을 그 자리에 사람의 전달로 보낸다. Claude Code·AGY 터미널 세션만(AGY는 대화만 되돌리고 쓰다 만 글이 있으면 `draft`로 거절). `at` `none`(바뀐 것 없음)\|`stopped`(멈췄지만 거두지 못함)\|`unsure`(되돌리는 키를 눌렀지만 결과를 못 봄)\|`taken`(거뒀지만 보내지 못함. `unconfirmed`면 들어갔는지 모름), 쓰던 글을 못 돌려놓았으면 `draft`. 앞 메시지는 그 뒤의 대화도 빠지므로 창이 먼저 `session.editCheck { session, rec, seq }` → `{ ok, n, sessions, boards, last, files }`(빠질 글 수, 그 가운데 다른 세션·판 알림 수, 파일이 바뀌었는가)로 묻고 받은 `last`를 함께 보낸다(그새 달라졌으면 `changed`). `files: true`면 파일도 되돌리고 답의 `files`가 `restored`\|`none`(되돌릴 것 없음)\|`skipped`(이미 되돌아가 있어 손대지 않음)\|`failed`(대화만 되돌아감). 하는 동안 대기열은 `taking_back`으로 기다리고 `terminal.input`·`session.keys`·`phone.type`은 `busy`(`takingBack`)로 거절한다. 에이전트용 명령은 없다 |
| `session.channel { session, on? }` → `{ sessionId, channel, changed }`(on 없으면 뒤집기) | 판 기록 `sessions.channel`(다시 켜도 남음), 요약·휴대폰 줄 `channel`, 이벤트 `channel`. ★는 사람이 화면(노드 ⋯ 메뉴, 사이드바 세션 메뉴, 내 대화)에서만 켜고 판은 저절로 켜지 않으며 CLI 동사는 없다. 열린 세션 24개까지고 넘으면 `channel_full`이다. ★ 세션의 요약에는 `told { text, at }`(사람이 시킨 일), `doing`, `doneAt`(처리하지 않은 작업 완료의 때), `hold { k: work·crew·limit·sched·bg, why?, n?, until?, kinds?, own?, who? }`(턴이 끝났지만 스스로 이어 갈 까닭, `doneAt`과 함께 오지 않는다), `failedAt`(오류로 끝난 뒤 쉬거나 잠든 때)이 더 실린다 |
| `link.create { from, to, role }`, `link.delete { link, confirm, detach? }`, `session.detach { session, confirm }` | 판 기록(F2, K4) |
| `trust.predict { cwd }` | `~/.claude.json` 읽기 |
| `backend.status`(이름 옮기기 결과 `migration` 포함), `backend.shutdown` | 없음 |
| `terminal.status`, `terminal.start`, `terminal.stop { confirm }`, `terminal.restart { confirm }` | hc `server start`·`server.stop`·`server.restart` |

**캔버스와 워크스페이스**

| 판 API | 받는 것 → 주는 것 |
|---|---|
| `board.get { workspace? }` | 노드, 연결, `workspaces`(`x`, `y`), `current`, `docks`, `canvas`, `viewport`, `memos`, `kanbans` |
| `board.setNode { …, cause? }`, `board.setViewport { x, y, zoom, workspace? }` | 자리·크기·뷰포트. 자리가 바뀌면 `node_moved` |
| `board.setSize { session, size?, dir?, aspect?, level? }` | 크기(H7). 덩어리면 바깥 |
| `board.arrange { workspace \| all, apply?, undo?, aspect? }` | 미리 보기(`plan`)·적용·되돌리기(H7). `aspect`는 판 전체 정리가 맞출 캔버스 비율, 전체 정리·`arranged`에 `link { pairs, plain, now }` |
| `group.shift { group, dx, dy, force? }` | 묶음 이동, 구성이 아닌 영역과 겹치면 `overlap` |
| `desktop.list`, `desktop.import { ids \| all }` | 데스크톱 앱 가져오기(J7) |
| `launcher.list`, `.create`, `.update`, `.delete`, `.favorite`, `.order`, `.preview`, `.parse` | 호출자(F6), `launchers.updated`. `parse { text }`는 명령줄 분해(저장 안 함). 실행 명령으로 띄우지 못하면 `start_command_failed` |
| `workspace.list`, `workspace.open { path, select? }`, `workspace.close { workspace(s), confirm, after }`, `group.*`(가상 그룹, 저절로 묶음은 `auto`·`root`), `workspace.select { workspace }`, `workspace.move { workspace, dx, dy }` | 목록(`key`, `name`, `kind: repo \| folder`, `root`, `label`, `counts`), 열기, 빈 것 닫기, 이동(`overlap`) |
| `dock.attach { session, to, side, at?: leaf \| dock }`, `dock.create { members, dir: row \| col }`, `dock.layout { members, preset }`, `dock.update { dock, tree?, sizes?, x?, y?, w?, h? }`, `dock.remove { dock } \| { session, x?, y? }`, `dock.list` | 붙이기·만들기·틀(`main-left`, `main-right`, `grid`, `row3`, `col3`, `row`, `col`)·고치기·풀기와 떼기. `tree`(분할 나무), `members`(잎 차례), `dir`(뿌리 방향) |
| `search.query { q, limit? }` | `{ results: [{ kind: session \| workspace \| memo \| kanban, sessionId?, workspaceKey, field, snippet, score }] }` |

## 불변식과 함정

- 이관 때 문장을 옮기지 않아, 이 주제의 불변식·함정은 위 `지금 기준` 안에 원문 순서대로 있다.

## 원문 입구

- 코드: 관할 줄의 경로와 본문의 백틱 경로.
- 옛 작업 기록(대표): `.atrium/private/log/p114-herdr-core.md`, `.atrium/private/log/p1-backend.md`, `.atrium/private/log/p3-v02.md`, `.atrium/private/log/p4-links.md`, `.atrium/private/log/p5-workspaces.md`, `.atrium/private/log/p106-delivery-backoff.md`, `.atrium/private/log/p33-launchers.md`, `.atrium/private/log/p44-sidebar-groups.md`
