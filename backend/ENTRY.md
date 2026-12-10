# 바깥 입구(/entry) 계약 v1

이 PC에서 도는 바깥 프로그램(봇, 다리 프로그램, 옆 창)이 Atrium 판 세션을 읽고, 글을 넣고, 질문 창에 답하는 좁은 길이다.
판 API(`/api`)와 달리 판 전체 권한(세션 끄기, 설정, 터미널 입력, 키, 캔버스)을 주지 않고, 버전이 있다. 코드는 `backend/src/entry-contract.mjs`(계약), `entry-server.mjs`(연결·동사·이벤트), `entry-host.mjs`(판에 붙는 겹), `entries.mjs`(입구 기록)다.

## 켜기

1. 설정 › 연결 › 바깥 입구에서 입구를 만든다(판 PC의 창에서만). 입구가 없으면 꺼져 있다.
   - 이름(영문·숫자·`.`·`-`·`_`, 40자까지)
   - 범위: 모든 워크스페이스 또는 고른 워크스페이스. 그 워크스페이스 세션의 하위 세션(일 부모를 따라)도 범위 안이다.
   - 동사 묶음: `read`(목록·상태·마지막 답·대화 기록·이벤트), `send`(글 넣기·자기 전달 보기·취소), `answer`(질문 창 답하기), `wake`(미리 깨우기)
   - 받는 세션의 글 앞에 `[<입구 이름>] `을 붙일지(기본 붙임)
   - 토큰을 `<데이터 폴더>/entries/<이름>.token`에도 쓸지(기본 쓰지 않음)
2. 토큰(`ate_…`)은 만들 때와 "새 토큰" 때 한 번만 보인다. 판에는 해시만 남는다.
3. 끄기·지우기·새 토큰은 그 입구로 열린 연결도 곧바로 끊는다(닫힘 코드 4403 끔, 4401 지움·새 토큰). 범위를 바꾸면 열린 연결에도 다음 요청부터 먹는다.

판이 떠 있는지는 `<데이터 폴더>/entry.json` `{ port, ready, version, pid }`에 있다(토큰 없음). 백엔드가 꺼질 때 `ready: false`로 바뀐다. 데이터 폴더는 보통 `%LOCALAPPDATA%\atrium`이다.

## 연결

```
ws://127.0.0.1:<port>/entry
Authorization: Bearer <입구 토큰>
```

- 이 PC의 프로세스만 연다: Host가 `127.0.0.1:<port>`나 `localhost:<port>`, 루프백 주소, `Origin`·전달 머리글(`X-Forwarded-*`, `Forwarded`, `Tailscale-*`)이 없어야 한다. 브라우저와 원격(Tailscale) 웹으로는 열리지 않는다.
- 토큰은 머리글로만 받는다(주소의 `?token=`은 보지 않는다). 판 API 토큰(`backend.json`)·세션 토큰으로는 `/entry`가 열리지 않고, 입구 토큰으로는 `/api`·`/branch/*`가 열리지 않는다.
- 거절은 HTTP 401(`no_token`, `bad_token`)이나 403(`not_local`, `disabled`)이고 머리글 `X-Atrium-Entry-Error`에 낱말이 있다.

## 요청과 응답

```
→ { "id": 1, "verb": "entry.hello", "params": { "want": 1 } }
← { "id": 1, "result": { "version": 1, "verbs": [...], "events": [...], "scope": {...}, "entry": { "name", "header" }, "limits": {...}, "boot": "…", "seq": 0 } }
← { "id": 2, "error": { "code": "out_of_scope", "message": "…" } }
← { "event": "entry.turn", "seq": 12, "data": {...} }
```

- 첫 요청은 `entry.hello`여야 한다(아니면 `hello_required`). `want`가 판의 버전과 다르면 `version_mismatch`(error에 `want`, `version`).
- 세션은 `session`에 판 세션 ID나 이름을 준다(`sessionId`도 받는다). 응답에는 늘 `sessionId`와 `name`이 함께 있다. 이름은 바뀔 수 있으니 오래 쥘 것은 `sessionId`다.

### 동사

| 동사(묶음) | params | result |
|---|---|---|
| `entry.hello` | `want?` | 위 |
| `sessions.list` (read) | `workspace?`(키·이름) | `{ sessions: [세션 줄] }` |
| `session.get` (read) | `session` | 세션 줄 + `lastAnswer`(전문), `answerSource`(`hook`·`session`·`screen`), `lastPrompt`, `error` |
| `session.messages` (read) | `session`, `afterSeq?`(기본 -1), `limit?`(기본 200, 상한 500줄) | `{ exists, messages: [{ seq, at, role: user·assistant·tool_use·tool_result, text, tool?, toolUseId?, isError?, clipped? }], lastSeq, more }`. 도구 입력·결과는 2000자 상한. 다음 쪽은 `afterSeq: lastSeq` |
| `events.subscribe` (read) | `sessions?`, `kinds?`, `since?`, `boot?` | `{ subscribed, boot, seq, replayed, gap }`. 다시 부르면 구독을 바꾼다 |
| `session.send` (send) | `session`, `text`(10만 자까지), `mode?`(`queue` 기본 | `steer`), `ref?`(200자까지) | `{ deliveryId, ref, sessionId, name, status, mode, steer? }` |
| `delivery.get` (send) | `deliveryId` | `{ deliveryId, ref, sessionId, name, status, reason, createdAt, sentAt, confirmedAt }`. 자기 입구 것만 |
| `delivery.cancel` (send) | `deliveryId` | `{ deliveryId, cancelled: true }`. 이미 들어갔으면 `not_cancellable` |
| `session.answer` (answer) | `session`, `toolUseId?`, `choice` | `picks`, `text?` | `{ sent: true, label }` | `{ sent: false, reason: no_pending_ask·stale·not_blocked }` |
| `session.wake` (wake) | `session` | `{ sessionId, name, awake, waking }` |

세션 줄(고정 꼴): `{ sessionId, name, address, workspace: { key, name }, kind, agent, state, waitingFor, parent: { sessionId, name } | null, children: [{ sessionId, name }], lastAnswerAt, turn: { startedAt, endedAt }, queued, asleep }`.

- `state`: `starting`·`ready`·`working`·`waiting`·`error`·`exited`·`sleeping`
- `waitingFor`: `null` 또는 `{ kind: question·permission·plan·trust, toolUseId, since, question?, choices?: [{ n, label }], typeChoice?, multiSelect?, questions?, summary? }`

보내기는 판 전달 대기열을 그대로 탄다: 일하는 세션에는 턴이 끝난 뒤 차례로 들어가고(그동안 쌓인 글 여럿은 한 턴에 함께 들어갈 수 있어 그 `entry.turn`의 `refs`에 여럿이 온다), 잠든 세션은 판이 깨워 넣는다. `steer`는 일하는 세션의 지금 턴에 넣고, 못 넣는 세션이면 대기열로 가며 `steer: { ok: false, why }`를 준다. 셸 세션은 `not_agent`다. 입구 글은 사람 글이 아니다: 판 기록에 출처 `entry`(입구 이름)로 남고, 사람이 보낸 글처럼 결정 카드를 닫거나 손댐으로 세지 않는다.

답하기는 질문 창(Claude Code의 AskUserQuestion)에만 한다. `choice`는 선택지 번호(`typeChoice` 번호와 `text`면 글로 답함), 여러 개 고르기·여러 질문은 `picks`. 권한·계획 승인·폴더 신뢰·워크트리 나가기는 사람 몫이라 `not_question`, 판 hook이 없는 세션은 `answer_in_terminal`이다. 질문 알림(`waitingFor`)은 터미널이 질문 창을 그리기 조금 전에 오므로, 판은 `not_blocked`면 3초까지 다시 해 본다.

### 이벤트

`events.subscribe`를 부른 연결에, 범위 안·구독한 세션·종류만 온다.

| 이벤트 | data |
|---|---|
| `entry.session` | `{ sessionId, name, state, prev, waitingFor, at }`: 상태나 기다리는 것이 바뀔 때만 |
| `entry.turn` | `{ sessionId, name, turn: { startedAt, endedAt }, state, answer(전문), answerSource, error?, refs, deliveries: [{ deliveryId, ref }], at }`: 턴이 끝날 때 한 번. `refs`는 그 턴에 들어간 이 입구 전달의 `ref` |
| `entry.delivery` | `{ deliveryId, ref, sessionId, name, status, reason, at }`: 이 입구가 보낸 전달만. `status`: queued·sending·sent·confirmed·unconfirmed·failed·cancelled |
| `entry.message` | `{ sessionId, name, at }`: 대화 기록이 늘었음(`session.messages { afterSeq }`로 가져간다) |

다시 붙을 때 `events.subscribe { since: <마지막 seq>, boot: <hello의 boot> }`로 놓친 이벤트를 받는다. 최근 1000개를 메모리에만 두므로 백엔드를 다시 켜면(`boot`가 바뀜) 없어지고, 너무 오래되면 `gap: true`다. 그때는 `sessions.list`·`session.get`으로 지금 상태를 다시 읽는다.

### 오류 낱말

`bad_request`, `hello_required`, `version_mismatch`, `unknown_verb`, `verb_not_allowed`, `not_found`, `out_of_scope`, `not_agent`, `not_question`, `answer_in_terminal`, `busy`, `not_cancellable`, `disabled`, `rate_limited`(error에 `retryAfterSec`), `internal`

### 상한

- 입구마다 1분에 보내기 30번(`rate_limited`)
- 요청 하나 1 MiB

## 버전

동사·인자·응답·이벤트 모양을 바꾸거나 빼면 버전을 올린다. 더하기만 하면 그대로 둔다. 클라이언트는 모르는 칸을 무시해야 한다.
