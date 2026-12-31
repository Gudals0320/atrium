# 기능 K: 가지 펼치기(K1·K2·K5·K7)
관할: 가지 펼치기, 하위 세션, worktree, atrium child, 일 관계, done, 일 단위, `backend/src/child-worktree.mjs`, `backend/src/worktree-names.mjs`, `backend/src/relations.mjs`, `backend/src/branch-relations.mjs`, `backend/src/cli-contract.mjs`, `backend/src/peer-news.mjs`, `backend/src/store-news.mjs`, `backend/src/work-units.mjs`, `backend/src/unit-stops.mjs`, `app/src/renderer/Records.jsx`, `backend/src/worktree-session.mjs`, `app/src/renderer/QuickWorktree.jsx`, `backend/src/old-roles.mjs`, `backend/src/branch.mjs`, `app/src/renderer/Branch.jsx`, `app/src/renderer/lib/branch.js`, `app/src/renderer/lib/roles.js`, `backend/src/records.mjs`, `backend/src/texts/records.mjs`, `backend/src/texts/work.mjs`, `backend/src/texts/worktree.mjs`, `app/src/renderer/lib/quick-worktree.js`, `app/src/renderer/lib/agents.js`, `backend/src/texts/remote-place.mjs`, `backend/src/texts/remote-wt.mjs`, `backend/src/keep-worker.mjs`, `backend/src/worker-tools.mjs`, `backend/src/worker-verbs.mjs`, `backend/src/done-close.mjs`

## 지금 기준

- **K1 하위 세션 명령.** 판이 띄운 세션은 `atrium child`로 하위를 띄운다. 쓰는 법은 `atrium help`, 구조와 보안 경계는 `backend/src/branch.mjs` 머리 주석을 본다. 가볍게 띄우기는 `worker-tools.mjs`·`worker-verbs.mjs`, 이어 쓰는 워커(`--keep`)는 `keep-worker.mjs`, 다른 하네스의 워크트리는 `child-worktree.mjs`, 사람이 띄우는 워크트리 세션은 `worktree-session.mjs`다.
- **K1 모더레이터**와 묶음 브랜치는 [feature-branch-bundle.md](feature-branch-bundle.md)에 있다.
- **K2 끝난 하위 닫기.** `done ok`로 마지막 일을 닫은 하위는 잠시 뒤 판이 닫는다. 열어 두는 까닭은 `done-close.mjs`의 `doneClosePlan`과 `treeHold`(남은 커밋·변경)에 있다.
- **K5 일과 done.** 일은 `work-units.mjs`, 보고 없이 멈춘 하위 알림은 `unit-stops.mjs`, 하위의 질문 창은 `backend/src/child-asks.mjs`, 기록 붙이기는 `records.mjs`(모든 워커 `done ok|failed` 시 `--record` 유무와 무관하게 주 체크아웃 `.atrium/records/<세션>-<일ID>/done.md`를 자동 저장하고 `work_units.records`에 반영), 일 관계는 `relations.mjs`, 동료 소식은 `peer-news.mjs`다.
- **K6 착지**와 판의 git 쓰기는 [feature-branch-land.md](feature-branch-land.md)에 있다.
- **K7 옛 rig.** 옛 rig 역할 세션은 판이 뜰 때 한 번 보통 세션으로 바꾼다(`old-roles.mjs`).

## 불변식과 함정

### 하위 띄우기

- 세션은 판 API 토큰을 쓰지 않는다. 세션마다 다른 토큰으로 `/branch/*`만 부른다. 승인 규칙이 여는 명령은 같은 판의 모든 세션에 닿으며 격리가 아니다(같은 사용자 계정).
- 하위에 어떤 도구를 켤지는 부모가 정한다(2026-12-19 사용자). 고른 값은 세션 행 `worker` 칸에 두어 깨우기·되살리기에도 같고, 그 하위가 물려받지 않는다.
- 가볍게 띄워도 사용자 hook은 그대로 둔다(워크트리를 만드는 hook이 있다). 스킬 전부 끄기는 atrium 스킬까지 사라져 쓰지 않는다.
- Claude Code는 플러그인·MCP를 시작할 때만 읽는다. 도구를 나중에 켜려면 같은 대화로 다시 열어야 한다.
- 워크트리의 자리를 짐작하지 않고 git 목록의 브랜치 `worktree-<이름>`으로 찾는다. 사용자의 WorktreeCreate hook이 다른 드라이브에 만들 수 있다(`findClaudeWt`).
- 신뢰를 받지 않은 저장소에서 `claude -w`는 신뢰 질문 없이 바로 끝난다. 먼저 보통으로 띄워 사람이 답한 뒤 같은 패널에서 다시 띄운다(신뢰 관문).
- AGY 부모가 `--kind` 없이 하위를 띄울 때(`inherit-harness`)는 부모의 현재 모델(`rt.modelNow`)과 인자(`joinArgs`)를 물려받고, 부모 인자에 AGY 승인 인자가 없으면 `--dangerously-skip-permissions`를 붙이며, 저장된 런처의 `effort`는 비워 `resolveLauncher`가 옛 `--effort`로 현재 모델의 추론 단계를 덮어쓰지 않게 한다 [`backend/test/agy-branch-inherit.test.mjs`].
- 비-Claude 하네스(`boardMakesWorktree`, 특히 AGY)의 `--worktree <이름>`과 빠른 워크트리 세션은 매번 새 폴더를 만들지 않고 고정 슬롯 풀(`wt-1`, `wt-2`, `wt-3`…, 다 차면 `wt-4`…)을 재사용한다(`worktreeRoot`가 비면 `<리포>/.atrium/worktrees/wt-<n>`, 있으면 `<위치>/<리포 ID>/wt-<n>`). 비점유·깨끗한 기존 슬롯은 `git worktree add` 대신 `git -C <slotDir> checkout -B worktree-<이름> <부모 HEAD 커밋>`으로 브랜치만 갈아 끼워 최초 1회 신뢰 뒤 `trust_wait`가 되풀이되지 않게 한다(기준에 `'HEAD'` 문자열을 넘기면 슬롯의 옛 커밋에서 갈라지므로 부모 `cwd`의 커밋 해시를 풀어 넘긴다. 병렬 띄우기·착지/치우기 주차는 `withRepoLock`·`claimedSlots`·`isSlotBusy`로 경합을 막는다). Claude Code(`claude -w`) 경로와 동작은 건드리지 않는다 [`backend/src/child-worktree.mjs`, `backend/src/worktree-names.mjs`, `backend/test/worktree-slots.test.mjs`].

### 이어 쓰는 워커

- 앞 일이 실패했거나, done 없이 끝났거나, 열린 시도·질문이 남았으면 `/clear`를 넣지 않고 부모에게 알린다. 넣으면 잇는 데 필요한 맥락이 사라진다.
- `/clear` 뒤 Claude Code의 대화 ID가 바뀐다. 깨우기와 이어 가기는 새 ID를 따라야 한다.
- AGY `--keep` 워커도 새 일 전 `/clear`를 넣으며(`keep-worker.mjs`, `delivery.mjs` `_markSlash`로 화면 확인), `/clear` 뒤 새 대화 ID는 상태 줄 보고(`usage-report`)·`tmp/statusline/<sid>.json`(`meter.conv`)·`agySessionOf` 폴백으로 `syncAgyConvId`가 `harnessPlan.harnessSessionId`와 대화 캐시를 갱신해 잠듦·깨우기·되살리기가 새 대화를 잇는다 [`backend/test/keep-workers.test.mjs`, `backend/test/agy-lifecycle.test.mjs`, `backend/test/agy-keep-clear.test.mjs`].

### 일과 done

- 한 세션에 열린 시도는 하나이고, 값은 맡긴 세션에 한 번만 간다.
- done은 처음 본 시도만 닫는다. 판이 앞 일을 쉼으로 끝내고 다음 일을 넣은 뒤 온 done은, 워커가 다음 일을 봤을 수 없을 때만 앞 일의 늦은 보고로 친다.
- 끝난 하위를 닫을 때 모르는 것(git이 답하지 않음, 대상 모름)이 있으면 열어 둔다. 부모는 제 끝난 워커를 `atrium revive`로 스스로 되살려도 된다.
- 판 알림 하나가 부모의 턴 하나다. 부모가 할 일이 없는 멈춤은 알리지 않고, 보내기 전에 사정이 바뀌었으면 보내지 않는다. AGY 워커가 비동기 `invoke_subagent`(`agy-subagents`)나 뒤 작업(`agyItems`)을 띄운 채 턴을 끝내 ready가 되어도 `idle_no_done` 헛 멈춤으로 알리지 않고(`UnitStops.innerNow`), 새 턴 없이 끝나면 `onInnerQuiet`가 다시 본다. 턴이 끝난 뒤 백그라운드 셸(`kind: 'shell'`)이 `BG_STALL_MS` 이상 계속 매달려 있으면 같은 작업당 한 번만 부모에게 hang 의심 알림(`stops.bgStall`)을 보내고, 작업 완료나 새 턴 시작 시 취소한다(`UnitStops.checkBgStall`, `agyBgShells`, `timer`·`cron` 제외) [`backend/test/agy-lifecycle.test.mjs`].
- 판이 마지막 답으로 대신 닫기(`fallbackDone`)는 맡긴 세션의 글이 대기열에 있거나 들어가는 중이면 미루고, 그 글의 턴 뒤나 취소·만료·실패 뒤에 닫는다. 전에는 이어질 지시가 기다리는데 일을 닫고 착지를 안내했다. 판 알림과 예약 글은 미루지 않는다 [`backend/test/fallback-queue.test.mjs`].
- 부모 워크트리를 함께 쓰는 하위의 done은 착지로 넘기지 않는다. 그 브랜치는 부모 것이다(`parent_worktree`).
- `--record`는 진짜 경로로 검사해 밖을 가리키는 링크와 비밀 꼴 이름을 거절한다.

### 관계

- 누가 띄웠나(계보, `parent_session_id`)와 일 관계(하위·동료·독립, 표 `relations`)는 다르다. 끄기 연쇄, 닫힘 알림은 일 관계를 따른다.
- 사람이 정한 관계는 에이전트가 바꾸지 못한다(`user_set`).
- 사람이 역할 선으로 이은 하위는 관계 줄도 저장해야 한다. 선만으로는 일 부모가 되지 않아 `atrium prompt`가 일을 만들지 않았다(P185).

## 원문 입구

- 코드: 관할 줄의 경로와 본문의 백틱 경로.
- 시험: `backend/test/lean-workers.test.mjs`·`backend/test/keep-workers.test.mjs`·`backend/test/conv-clear.test.mjs`(하위 띄우기, 이어 쓰기), `backend/test/fix-delivery.test.mjs`·`backend/test/delivery-fu.test.mjs`(늦은 done)
- 옛 작업 기록(대표): `.atrium/private/log/p420-en-notices.md`, `.atrium/private/log/p204-peer-news.md`, `.atrium/private/log/p181-stop-notice-guidance.md`, `.atrium/private/log/p185-rig-seats-flow.md`, `.atrium/private/log/p180-work-units-core.md`