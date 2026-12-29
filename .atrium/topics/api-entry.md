# API: 바깥 입구(/entry)
관할: 바깥 입구, entry, /entry, 입구 토큰, `backend/src/entry-contract.mjs`, `backend/src/entry-server.mjs`, `backend/src/entry-host.mjs`, `backend/src/entries.mjs`, `backend/ENTRY.md`, `app/src/renderer/Entries.jsx`

## 지금 기준

- **무엇.** 이 PC에서 도는 바깥 프로그램(판이 띄우지 않은 봇·다리)이 판 API 대신 붙는 좁은 WebSocket `ws://127.0.0.1:<판 포트>/entry`다. 계약은 `entry-contract.mjs`(지금 v1)이고 규칙은 `cli-contract.mjs`와 같다: 더하기만이면 그대로, 모양을 바꾸거나 빼면 올린다. 바깥 개발자 문서는 `backend/ENTRY.md`(README가 가리킴)다. 특정 소비자 이름은 두지 않는다.
- **연결.** `Authorization: Bearer <입구 토큰>`만 받는다. `isLocalProcess`(루프백, Origin·전달 머리글 없음)를 지나야 하고 Tailscale·브라우저로는 열리지 않는다. 판이 `onUpgrade`에서 `/entry`를 먼저 갈라, 판 API·세션 토큰으로는 `/entry`가, 입구 토큰으로는 `/api`·`/branch/*`·원격 웹이 열리지 않는다. 거절은 HTTP 401/403과 `X-Atrium-Entry-Error`(not_local, no_token, bad_token, disabled)다. 떠 있음은 `<데이터 폴더>/entry.json {port, ready, version, pid}`(토큰 없음, 끌 때 ready false)다.
- **입구.** 설정 › 연결 › 바깥 입구(`Entries.jsx`, 키 다음)에서 입구마다 이름, 범위(워크스페이스 모두 또는 고른 것, 그 하위 세션 포함 × 동사 묶음 read·send·answer·wake), 받는 글 머리 `[입구 이름] `(기본 켬), 토큰 파일 여부를 정한다. 만들기·고치기·끄기·지우기·새 토큰(`entry.*` 판 API)은 이 PC 창만(pcOnly)이고 입구가 없으면 꺼진 것이다. 토큰(`ate_`)은 만들 때·새 토큰 때 한 번만 보이고 판 DB meta `entries`에는 sha256만 둔다. 고르면 `<데이터 폴더>/entries/<이름>.token`에 쓴다. 끄기(4403)·지우기·새 토큰(4401)은 열린 연결을 곧바로 끊는다. 입구마다 최근 동사·오류·관리 50줄을 보인다(meta `entryLog`).
- **동사(v1).** 첫 요청은 `entry.hello {want?}` → 버전·허락된 동사·범위·한계(`version_mismatch`). read: `sessions.list`·`session.get`(답 전문, 마지막 지시)·`session.messages {afterSeq, limit≤500}`(도구 글 2,000자)·`events.subscribe {sessions?, kinds?, since?, boot?}`. send: `session.send {session, text, mode queue|steer, ref?}`·`delivery.get`·`delivery.cancel`(자기 입구 것만). answer: `session.answer`. wake: `session.wake`. 세션 줄은 늘 sessionId와 이름을 함께 준다. 세션 띄우기·끄기·설정·터미널 입력·키·캔버스는 없다. 오류 낱말은 `ERRORS`로 고정이다. 보내기는 입구마다 1분 30번(`rate_limited`, 고정값)이다.
- **보내기.** 입구 글은 판 대기열을 그대로 타고 잠든 세션은 판이 깨워 넣는다(리포째 잠들었으면 리포째, 혼자 잠들었으면 그 세션만). 전달 출처는 `entry`(deliveries `via` 입구 ID, `via_ref` 바깥 ref), Thread는 source `entry` + 입구 이름(`via`)이다. 사람 글이 아니라 손댐(touch)·결정 카드 닫기(`onHuman`)·모아 둔 결정 답·레인 알림 싣기(보내기 직전 앞글 붙이기 `attachFront`에서도. 판 명령 알림·문서 알림은 붙는다)·"시킨 일"로 세기를 하지 않는다. 세션 카드 머리에 `⇄ 입구 이름`(`entryVia`)을 보인다. 입구가 마지막으로 글을 넣은 세션은 판 DB meta `entryVia`(세션 → 입구 ID·시각, 2,000개)에 남아 다시 켠 뒤에도 잇고, 입구를 지우면 그 기록도 지운다(끄기는 남긴다). 그 세션은 바깥 프로그램이 일 상위 노릇을 하므로 할 일 정리 봇·규칙의 자동 카드 대상이 아니다(feature-notice A).
- **답하기.** 질문 창(AskUserQuestion)에만 답한다. 권한·계획·신뢰·워크트리 나가기는 `not_question`이고 hook 없는 종류는 `answer_in_terminal`이다(BRIEF "답하기" 행, "사람이 할 일을 판이 대신하지 않는다"). 답 기록은 by `entry` + 입구 이름이고 손댐이 아니다. 판 API `session.answer`는 by·via를 지워 입구 표시를 흉내 내지 못한다.
- **이벤트.** `entry.session`(상태·기다림이 바뀔 때만), `entry.turn`(턴 끝에 한 번, 답 전문, answerSource, 그 턴에 들어간 자기 전달 refs), `entry.delivery`(자기 것), `entry.message`(기록이 늘었음, 300ms 묶음). 범위 안·구독한 것만 보낸다. since 되받기는 메모리 1,000개라 백엔드를 다시 켜면(boot 바뀜) 없어진다.

## 불변식과 함정

- 질문 hook(PreToolUse)이 터미널 blocked보다 먼저 온다(실측 10ms). 그래서 입구 답하기는 `not_blocked`면 250ms마다 3초까지 다시 하고, 그보다 늦으면 `{sent:false, reason:'not_blocked'}`다.
- 일하는 중 쌓인 입구 글 여럿은 판이 한 턴에 모아 넣어 `entry.turn` refs에 여럿이 온다.
- since 고리와 입구가 보낸 전달 목록은 메모리다. 자기 전달 알아보기는 deliveries `via`로 다시 켠 뒤에도 잇는다.
- 토큰 파일에 따로 ACL을 걸지 않는다(같은 Windows 사용자 프로그램은 읽는다).

## 원문 입구

- 코드: 관할 줄의 경로.
- 기록: `.atrium/records/entry-u67256c/record-u67256c.md`
