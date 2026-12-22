# API: 그 밖의 기능, 조회, 구독과 스트림
관할: 판 API, memo.*, schedule.*, know.query, convo.*, branch, 조회, events.subscribe, 구독, `backend/src/revive.mjs`, `backend/src/agent-verbs.mjs`

## 지금 기준

**그 밖의 기능**

| 판 API | 받는 것 → 주는 것 |
|---|---|
| `output.get { session, turn? }`, `output.save { session, turn? }` | 턴 문서·목록(`source: transcript \| screen \| hook`), 저장 파일 |
| `thread.list { before?, limit? }` | `{ items, more, before }` |
| `memo.create { text?, x?, y?, w?, h?, color?, workspace?, near? }`, `memo.update`, `memo.delete { memo, confirm? }`, `memo.list { workspace?, q? }` | 메모. 내용 있으면 지울 때 `needsConfirm` |
| `kanban.create { title?, columns?, …, near? }`, `kanban.update { kanban, op? \| ops?, confirm? }`, `kanban.delete`, `kanban.list` | 칸반. `op`는 열·카드 더하기·이름 바꾸기·옮기기·지우기·`linkCard` |
| `loop.create { session, prompt, trigger, stop?, confirm }`, `loop.pause`, `loop.resume`, `loop.delete`, `loop.list { session? }` | 루프(`confirm` 없으면 `needsConfirm`) |
| `schedule.create { session, text, in|at, every?, times?, until?, missed? }`, `schedule.cancel { id }`, `schedule.list { session?, all?, panel? }`, `schedule.get`(전체 글), `schedule.fire`, `schedule.pause|resume`(되풀이만), `schedule.restore`(지운 것을 새 번호로), `schedule.dismiss`(끝난 줄 치우기), 알림 `schedule.updated` | 예약 |
| `mission.graph` | `{ nodes, edges }`(역할·상태·부모·`model`·`effort`·`turnAt`·`activeAt`·`gitBranch`) |
| `settings.get`, `settings.set { key, value }` | `settings.mjs` 표의 키 전부(`tray`, `archiveDays`, `autoOpenRepos` 등) |
| `recall.list { workspace? }`, `recall.closed`, `recall.reopen { session, model?, permissionMode?, effort? }`, `recall.dismiss { session }` | 보관되지 않은 닫힌 세션과 판 밖 대화, `archived`, 다시 열기(`bound`), 보관(`dismiss`) |
| `session.revive { session }`, `session.fork { session, launcher?, name?, model?, effort?, near? }`, `session.forkInfo { session }` | 되살리기·갈라 열기(J2, `revive.mjs`). forkInfo는 키 유무·대화 크기만 |
| `know.query { workspace, q, k?, kind?, before? }`, `know.open`, `know.unit`, `know.route`, `know.build`, `know.usage` | K12 → `{ out, total, pointers, result }`(`know.usage`는 `{ out, total, usage }`). 하위는 `/branch/know { action, …, self? }`(판이 부른 세션의 단위를 찾아 자기 것을 뺀다), 사람 CLI는 `atrium know … --ws` |
| `convo.list { workspace?, refresh? }`, `convo.open { convo, … }`, `convo.binding { convo }`, `convo.scan`, `convo.discover` | 판 밖 대화·열기·묶임·다시 찾기·리포 찾기 |
| `archive.add { convo \| session \| items }`, `archive.restore { … }`, `archive.old { workspace, days?, confirm? }`, `archive.list { workspace? }` | 보관(`open_session`)·복원·오래된 것 보관(`needsConfirm`)·목록 |
| `convo.nodes`, `convo.move { convo, x, y }`, `convo.subagents { convo }`, `convo.classify`, `missed.list`, `missed.delete { all \| folder \| convos, confirm }` | 대화 노드·하위 에이전트·분류·missed 삭제(`needsConfirm`). `board.get`에 `convoNodes`, `convoEdges` |
| `branch.tree` | 열린 세션 부모·깊이·역할 |
| HTTP `POST /branch/child { name?, prompt?, role?, cwd?, worktree?, model?, effort?, kind?, wait? }` | 헤더 `X-MT-Session`, `Authorization: Bearer <세션 토큰>` → 이름·패널·역할·깊이·`next`. 신뢰 관문이면 `needs_trust`와 `tellHuman`. 거부는 `needs_commit` |
| HTTP `POST /branch/children { all? }`, `/branch/wait { name }`, `/branch/models`, `/branch/kill { name, only? }`, `/branch/prompt { name, text, wait? }`·`/branch/turn { name }`·`/branch/read { name, lines? }` | 자식·대기·모델·끄기(`not_parent`)·에이전트 동사(`agent-verbs.mjs`) |

**조회**

| 판 API | 출처 |
|---|---|
| `session.list`, `session.get` | 판 저장소 + `agent.list`, `agent.get` + hook 상세 |
| `inbox.list` | 상태 계산기(전체 워크스페이스 내 차례·작업 완료) |
| `session.messages { sessionId, afterSeq }` | 대화 기록. afterSeq 읽기는 파일마다 256줄 간격 표지(줄 → 바이트 자리, 64파일)에서 이어 읽고, 머리·크기·줄 경계가 바뀌면 처음부터 읽는다(`transcript.mjs`, 바깥 입구 `session.messages`도 afterSeq만 읽음) |
| `session.convo { card \| session, beforeTurns?, beforeSeq?, afterSeq? }` | 대화 기록(Claude Code JSONL·Codex rollout·AGY 대화 db, 읽기 전용)을 한 꼴로, 카드 닻 둘레 창. seq는 기록 안 자리라 `session.messages`의 seq와 다르고 afterSeq는 그 자리를 포함한다 |
| `session.events`, `delivery.list`, `changes.since { since }` | 판 이벤트·전달 기록 |
| `terminal.snapshot { sessionId }` | `pane.read { source: "visible", format: "ansi" }` |
| `resources.get` | `atrium-proc.exe snapshot`(없으면 CIM `Win32_Process`), D1 |
| `link.list`, `link.log { link }` | 판 기록 |
| `relation.set { a, b, relation: sub \| peer \| none \| auto }`, `relation.list` | 일 관계("b는 a의 …", 출처 user). 오류 `cycle`·`bad_request`·`not_found`, 이벤트 `relation.updated` |
| `agent.kinds` | 판의 종류 표(`KIND_COMMAND`) + `where.exe` |

세션 요약(`session.list`, `session.updated`의 `summary`)에는 상태·상세 외에 `workspaceKey`, `termWorkspaceId`, `termStatus`, `elsewhere`, `shell { atPrompt, command, procs, since }`, `fromShell`, `interruptedTurn`, `output { long, chars }`, `loops`, `branch { depth, parentSessionId, parentName, child, role, worktree, children }`이 있다.

**구독과 스트림**

| 판 API | 출처 |
|---|---|
| `events.subscribe` | 터미널 구독 + hook + 전달. 이벤트 이름의 출처는 `api.broadcast`를 부르는 곳이다. 주요: `session.*`, `board.*`, `terminal`·`terminal.migrate`, `link.*`·`relation.updated`, `memo.*`·`kanban.*`·`loop.*`, `delivery`·`thread.item`, `settings.updated`·`launchers.updated`, `resources`·`usage.*`, `decision.changed`·`plan.changed`, `workspace.*`·`worktree.discarded`·`recall.updated`, `relay.*`, `update.*` |
| `terminal.attach { sessionId, cols, rows }`, `terminal.detach` | 제어기 프레임(`terminal.frame`, 첫 프레임 전체). `controllerPid`로 옛 제어기의 `terminal.frame`·`terminal.detached`를 막음 |
| `machines.list|test|add|remove|upgrade|reconnect|repos`(바꾸기는 이 PC만), 방송 `machines.status`, `session.spawn`·`atrium child`의 `machine` | 원격 기계(1절) |
| `client.*`, `device.*`(자기 것만), `fs.list`, `remote.*`, `web.boot`·`web.level`, `push.*`(`push.prefs` `sub`·`mute`, `push.decisions` 로컬만), `/web/*` | 원격(1절) |
| `session.rename`, `dock.workers`, `update.*` | B1, H5, 1절 |
| `terminal.history { session, lines? }` | 셸 지난 출력(`pane.read recent`), scrollback 적재(7.2) |
| `terminal.input { sessionId, data }`, `terminal.resize { sessionId, cols, rows }` | 제어기 입력. 붙여넣기·휠 변환은 창이 한다(7.2) |

## 불변식과 함정

- 이관 때 문장을 옮기지 않아, 이 주제의 불변식·함정은 위 `지금 기준` 안에 원문 순서대로 있다.

## 원문 입구

- 코드: 관할 줄의 경로와 본문의 백틱 경로.
- 옛 작업 기록(대표): `.atrium/private/log/p6b-features-backend.md`, `.atrium/private/log/p1-backend.md`, `.atrium/private/log/p4-links.md`, `.atrium/private/log/p47-remote-r1-multiclient.md`, `.atrium/private/log/p6c-features-screen.md`, `.atrium/private/log/p13-outside-convos.md`, `.atrium/private/log/p2-window.md`, `.atrium/private/log/p293-phone-crash.md`
