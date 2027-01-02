# 백엔드 모듈: 읽기 화면과 대화 기록
관할: 읽기 화면 자료, 대화 기록, 되돌리기, 고쳐 다시 보내기, `backend/src/transcript.mjs`, `backend/src/read-view.mjs`, `backend/src/read-kinds.mjs`, `backend/src/read-branch.mjs`, `backend/src/rewind-screen.mjs`, `backend/src/stop-turn.mjs`, `backend/src/take-back.mjs`, `backend/src/subagent-now.mjs`

## 지금 기준

| 모듈 | 하는 일 |
|---|---|
| 대화 기록 읽기 | hook `transcript_path` 이어 읽기(복구 무제한), 마지막 지시·대화 보기용 메시지 목록(`transcript.mjs`) |
| 읽기 화면 자료 | `read-view.mjs`(`session.read`: 창 자르기, 보낸 사람을 전달 기록으로 맞추기, 아직 기록에 없는 글(`pend` — 연속 스티어링 `\n` 합침 및 앞머리 DECRPM 찌꺼기 제거 매칭 포함), 할 일 단계, 세션 정보), `read-kinds.mjs`(Codex·AGY·OmO·Pi·dsh 기록을 Claude Code 도구 이름과 요점 입력으로 맞추기, 버전·맥락·비용·Codex·AGY 권한), `read-branch.mjs`(Claude Code 기록에서 되돌려 버려진 갈래 찾기. `session.messages`·대화에서 보기는 그대로 다 보인다), `stop-turn.mjs`(멈추기 단추, `session.stopTurn`), `take-back.mjs`(고쳐 다시 보내기, `session.editCheck`·`editResend`. 앞 메시지와 파일 되돌리기까지. 세션을 붙잡고 키마다 화면을 읽는다. 붙잡은 동안 전달·키·잠재우기가 `holds`·`refuse`를 보고, `/exit`를 넣는 닫기·잠재우기·도구 다시 열기는 먼저 `settle`로 되돌아가기 화면을 닫는다. AGY는 `/rewind` 전 DECRPM 찌꺼기를 End→Ctrl+U로 비우고, 되돌아가기 직후 일시적 `working` 잔여를 대기(`L.page`)하며 화면·입력 칸·기록 증가 없음을 확인해 진짜 새 턴만 `new_turn`으로 거절한다), `rewind-screen.mjs`(Claude Code·AGY 되돌아가기 화면 읽기. 글귀가 바뀌면 거절한다. AGY는 하단 상태 줄 위 안내 줄을 인식한다), `subagent-now.mjs`(서브에이전트 줄: `inner-progress.mjs`가 읽은 진행에 갈래 기록의 끝 64KB에서 찾은 마지막 도구 호출을 더한다. 기록이 자랐을 때만, 읽기 화면이 물을 때만 읽는다). `/new` 뒤에는 읽기 화면만 새 대화를 따라가고(`currentOf`: AGY는 상태 줄이 알린 대화 ID, Codex·dsh는 그 턴 무렵 같은 폴더에 생긴 임자 없는 기록) 판의 이어 갈 대화 ID는 그대로다. 임자가 둘일 수 있으면 고르지 않고 터미널에서 보라고 한다. 상태 줄 명령(`bin/atrium-statusline.mjs`)이 사용자 명령의 마지막 글과 하네스가 준 값(`meter`)을 `tmp/statusline/<세션>.json`에 남기고 읽기 화면은 그것만 읽는다(명령을 다시 돌리지 않음) |

## 불변식과 함정

- AGY는 `/rewind` 뒤 새 메시지가 같은 `steps.idx`(`seq`)를 재사용하므로, 읽기 화면(`lib/read-edit.js` `editOver`)은 같은 `seq`의 텍스트 일치로 편집 완료를 감지하고 `read-view.mjs`는 `AGY_REWIND_TTL_MS`(40초) 동안 되돌리기 구간 폴링을 유지한다 [`backend/test/agy-take-back.test.mjs`, `app/test/read-edit.test.mjs`].

## 원문 입구

- 코드: 관할 줄의 경로와 본문의 백틱 경로.
- 전체 백엔드 모듈 표: [modules.md](modules.md)
- 시험: `backend/test/read-view.test.mjs`, `backend/test/agy-take-back.test.mjs`, `backend/test/agy-decrpm-debris.test.mjs`
