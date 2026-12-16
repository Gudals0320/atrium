# 기능 K: 가지 펼치기(K1·K2·K5·K7)
관할: 가지 펼치기, 하위 세션, atrium child, 일 관계, done, 일 단위, `backend/src/child-worktree.mjs`, `backend/src/worktree-names.mjs`, `backend/src/relations.mjs`, `backend/src/branch-relations.mjs`, `backend/src/cli-contract.mjs`, `backend/src/peer-news.mjs`, `backend/src/store-news.mjs`, `backend/src/work-units.mjs`, `backend/src/unit-stops.mjs`, `app/src/renderer/Records.jsx`, `backend/src/worktree-session.mjs`, `app/src/renderer/QuickWorktree.jsx`, `backend/src/old-roles.mjs`, `backend/src/branch.mjs`, `app/src/renderer/Branch.jsx`, `app/src/renderer/lib/branch.js`, `app/src/renderer/lib/roles.js`, `backend/src/records.mjs`, `backend/src/texts/records.mjs`, `backend/src/texts/work.mjs`, `backend/src/texts/worktree.mjs`, `app/src/renderer/lib/quick-worktree.js`, `app/src/renderer/lib/agents.js`, `backend/src/texts/remote-place.mjs`, `backend/src/texts/remote-wt.mjs`

## 지금 기준

### K. 가지 펼치기

- **K1 하위 세션 명령.** 판이 띄운 세션은 플러그인 또는 PATH 앞 `bin/atrium`(`atrium child` 등, 별칭 `mtask`, `atrium help`)으로 하위 세션을 만들고 보고 끈다. 세션 토큰(판 API 토큰과 세션 ID의 HMAC)으로 `/branch/*`만 부른다. 하위 세션은 정식 세션(B3)이며 부모의 폴더·모델·노력 수준·권한 모드·실행 명령을 물려받는다(`--kind codex` 등은 해당 호출자와 `APPROVAL_ARGS` 변환). 부모와 역할 선(기본 "워커")으로 잇고 준비까지 기다리며, 첫 요청이 실패하면 부모에게 알리고 `atrium children`에 보인다.
  - `--cwd`는 대상 워크스페이스에 띄운다. `--worktree <이름>`은 브랜치 `worktree-<이름>`의 워크트리에서 띄운다: Claude Code는 `claude -w <이름>`(`needs_commit`, `needs_trust`는 사람 응답 뒤 다시), 다른 종류는 판이 부모 폴더 HEAD로 `git worktree add`한 폴더에서 띄운다(`child-worktree.mjs`). 그 자리는 판 설정 `worktreeRoot`(설정 › 보관 및 Git 저장소 "워크트리 위치")를 따르고(`worktree-names.mjs` boardWtBase·repoIdOf), 드라이브가 없으면 띄우지 않는다(`bad_worktree_root`). 워크트리는 브랜치 `worktree-<이름>`으로 찾고(`worktree-names.mjs` findClaudeWt), 곧바로 끝나면 끝 화면 문장이 `exit.error`다.
  - `--model`·`--effort`는 물려받기를 덮는다(말로 들은 모델은 `atrium models`). 명시한 `--effort`는 계약 표대로 하네스 인자로 옮겨 호출자 인자를 이기고, 받지 않는 하네스는 빼고 응답에 적는다. Codex 신뢰 질문도 trust_wait다.
  - `atrium me`는 연결 조회, `--head`는 첫 요청 뒤 부모 해제(`--worktree`와 함께 못 씀)다.
  - 계보(`parent_session_id`)와 일 관계(하위·동료·독립)를 나눈다. 일 관계는 표 `relations`(a가 위, 출처 agent|user)이고 줄이 없으면 자동이다(띄움·역할 선은 하위, 그 밖은 독립, `relations.mjs`·`branch-relations.mjs`). `atrium child --peer`는 동료 생성, `atrium relate`는 에이전트의 관계 변경(사람이 정한 것은 못 바꿈, 사람은 `relation.set`)이다. 동료 전송 규칙은 `cli-contract.mjs` PEER_RULE, 동료 소식은 `peer-news.mjs`·`store-news.mjs`(턴 끝·done·`atrium log`)에 쌓고 `atrium news`로 읽는다. Windows는 `atrium.exe`(안 되면 `.cmd`)다.
- **K2 나무와 스킬.** 하위 세션도 같은 명령으로 여러 단계로 펼쳐진다. 판 스킬(`atrium:atrium`)은 일을 나눌 때 스스로 쓴다. 모델 오류는 부모에게 보인다. 끝난 하위 세션은 두고, 사람이 끄라고 하면 자기가 만든 것만 끈다. 설정 파일 승인 규칙이 이 명령과 `atrium prompt|wait|read`를 묻지 않게 한다. `atrium prompt`는 같은 판의 어느 에이전트에게나 간다.
- **K5 일과 done.** 일은 `work_units`·`unit_tries`·레인 항목 이음 `unit_lanes`(시도: ok|failed, `done_text`, `stop_reason`, 받은 길 wait|queue)다(`work-units.mjs`·`unit-stops.mjs`). 하위 `--prompt`와, 열린 시도가 없는 하위에게 간 `atrium prompt`가 일을 만들고 첫 요청에 세 줄 머리(관계·일·약속)를 붙인다(열린 시도가 있으면 같은 상위 글은 그 시도에 붙음). `atrium prompt --raw`(슬래시 명령용)는 머리와 앞에 붙는 글 없이 글만 맨 앞에 넣는다. 새 하위는 자기 일을 `atrium item`으로 안다. `atrium item`은 진행 메모 자리(`<git 뿌리>/.atrium/progress/<이름>-<일 ID>.md`)도 찍는다. 한 세션에 열린 시도는 하나다. `atrium done`이 닫고 값은 상위에게 한 번 간다. done은 처음 본 시도만 닫는다: 착지 판정을 기다리는 사이 다른 done이 닫았으면 `no_unit`, 판이 보고 없이 쉼으로 끝낸 시도면 그 일에 보고가 붙고 다음 일은 열린 채다 [`backend/test/fix-delivery.test.mjs`]. `--record <파일>`은 주 체크아웃 `.atrium/records/<이름>-<일 ID>/`(git 밖)로 복사해 done 글의 `기록 <경로>`와 카드 "기록 n"(`Records.jsx`, `records.mjs`)으로 보인다.
  - 머리를 받은 시도가 done 없이 멈추면(쉼·오류·사람 필요·닫힘) 맡긴 세션에, 나무 전체가 쉬면(`cycleCheck`) 맨 위에 한 번 알린다. 부모에게 간 질문 창(A1)이면 멈춤 알림 대신(`unit_stop_quiet` child_ask) "[Atrium] 하위가 질문했다" 글을 한 번 보내고, 부모가 그 하위를 `atrium wait` 중이면 wait의 `ask.answer`로 대신한다. 부모는 에이전트 동사 `atrium answer <이름> <번호|"글">…`로 답하고, 판이 그 답을 질문 창에 친 뒤 닫혔는지(`answered`)를 돌려준다. 그 밖의 사람 필요 알림은 질문이면 본문·보기·추천·마감을 한 줄로 싣고, 기록에서 읽은 질문은 보낼 때 그 세션이 아직 같은 질문을 기다릴 때만 보낸다.
  - `--worktree` 없이 부모 워크트리를 물려받은 하위의 done ok는 병합으로 넘기지 않고 부모에게 간다(`parent_worktree`). 사람은 빠른 창(W)으로 워크트리 세션(리포 head의 동료)을 띄운다(`claude -w`, 다른 하네스는 판이 K1 자리에 `git worktree add` 뒤 `--cwd`, `worktree-session.mjs`·`QuickWorktree.jsx`). 카드 메뉴 "착지 맡기기"(`land.request`, 옛 `merge.request`도 같다)는 그 세션에 착지 순서(커밋, `git merge <대상>`, 시험, `atrium land`, done ok)를 한 번 넣고, 받을 수 없는 세션(셸·명령·닫힘)이면 리포 head에게 결정 카드를 낸다(head가 없으면 no_head). "워크트리 치우기…"(`worktree.discard`)는 확인 뒤 판이 세션을 닫고 `git worktree remove`(브랜치 남기기를 끄면 `branch -D`까지)로 지운다. 판의 git 쓰기는 사람이 누른 워크트리 만들기·치우기, Claude Code가 아닌 하위의 `--worktree` 만들기(띄우기 실패 때 되돌리기 포함), 확인된 착지 뒤 워커 워크트리 지우기(K6, 2026-12-09)뿐이다.
- **K6 착지**는 [feature-branch-land.md](feature-branch-land.md)에 있다.
- **K7 옛 rig.** 옛 rig 역할 세션은 판이 뜰 때 한 번 보통 세션으로 바꾼다(`old-roles.mjs`). 에이전트 명령 계약 번호는 `cli-contract.mjs` `CONTRACT_VERSION`이다.

## 불변식과 함정

- 이관 때 문장을 옮기지 않아, 이 주제의 불변식·함정은 위 `지금 기준` 안에 원문 순서대로 있다.

## 원문 입구

- 코드: 관할 줄의 경로와 본문의 백틱 경로.
- 옛 작업 기록(대표): `.atrium/private/log/p420-en-notices.md`, `.atrium/private/log/p204-peer-news.md`, `.atrium/private/log/p181-stop-notice-guidance.md`, `.atrium/private/log/p185-rig-seats-flow.md`, `.atrium/private/log/p180-work-units-core.md`