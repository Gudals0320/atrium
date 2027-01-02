# 기능 K6: 착지
관할: 착지, atrium land, 합치기, `backend/src/git.mjs`, `backend/src/land.mjs`, `backend/src/land-plan.mjs`, `backend/src/land-git.mjs`, `backend/src/texts/land.mjs`, 무거운 작업 차례, `backend/src/heavy*.mjs`, `backend/src/texts/heavy.mjs`

## 지금 기준

- **K6 착지.** 합치기 길은 워커 착지 하나다. `--keep` 워커는 착지 뒤 닫지 않고 워크트리·브랜치를 둔다. `child-kill` 때 작업 트리가 깨끗하고 대상에 들었으면 착지 뒤와 같은 검사·메모 옮기기·무시 파일 옮기기로 워크트리를 지운다. 병합 봇(merger)은 걷었다(2026-12-09 사용자 결정 "워커가 스스로 착지", 2026-12-10 사용자 "병합 봇은 왜 아직 남아있음? 제거하기로 한것 아님?"). `.atrium/merge.json`은 `target`·`push`·`land`만 읽는다(`land-plan.mjs` readMergeConfig). `land`는 `self`뿐이고 칸은 남긴다(k16 전 옛 판은 칸이 없으면 merger로 간다). 옛 `land: merger`와 `where`·`guide`·`review`·`model`·`effort`는 막지 않고 판 로그 한 줄로 넘긴다(카드 없음). 착지 길 밖의 워크트리 찌꺼기·슬롯 재사용·`node_modules` 링크 정본은 [feature-branch-wt.md](feature-branch-wt.md)에 있다.
  - 워커 착지(`land.mjs`, 판정 `land-plan.mjs`, `land-git.mjs`, `texts/land.mjs`): 브랜치 하위는 시작할 때 `git merge --ff-only <대상>`, 끝에 커밋, `git merge <대상>`, 저장소 시험, `atrium land`, `atrium done ok` 차례로 한다(일 머리 꼬리 `child.landTail`). `atrium land`는 판에 계획(`/branch/land` plan: 워크트리·브랜치·대상·대상을 쥔 체크아웃·push)을 묻고 git은 워커 셸에서 돈다: 작업 트리가 깨끗한지, 대상 끝이 HEAD의 조상인지(아니면 "대상이 앞서 갔다: 다시 합치고 시험") 본 뒤 대상을 쥔 체크아웃에서 `git merge --ff-only`(바로 앞에 그 체크아웃이 대상 브랜치·계획한 끝 커밋에 있는지 다시 보고 아니면 `holder_moved`로 아무것도 옮기지 않음, 그 체크아웃의 겹치는 커밋 안 한 파일·index.lock은 거절 글), 쥔 체크아웃이 없으면 `update-ref`, push면 올린다(실패해도 로컬 착지는 남고 글에 적힌다). 판은 대상이 끝 커밋을 품는지 git으로 본 뒤 일 `meta.landed`(tip·from·target·canon)를 남기고 `unit_landed` 이벤트를 쓴다. done ok는 `meta.landed`의 끝 커밋이 지금 끝 커밋이고 대상이 품을 때만 받고(아니면 `not_landed`, 종료 코드 1, 일은 열린 채. 대상과 비교하지 못한 브랜치(대상 없음·git 무응답)는 커밋 없음이 아니라 `land_unknown`으로 거절), 부모 글에 "착지함 <커밋> <브랜치> → <대상>" 줄과 정본 줄을 붙인 뒤 턴이 끝나면 하위를 닫고 보관한다. 그 뒤 깨끗하고 지금 브랜치·HEAD가 계획과 같으며(아니면 `head_moved`) 대상에 들어간 워크트리만 지운다(상세 정리는 [feature-branch-wt.md](feature-branch-wt.md)). 레인 항목은 `meta.landed`면 병합됨이다(묶음 브랜치에만 들었으면 보고됨). 레인 깨우기는 관리자가 그 보고를 받지 못했을 때만 탄다.
  - `--review`(child·prompt, 일 `meta.landReview`)로 맡은 일과 원격 워커(`--machine --worktree`, 판이 브랜치를 가져온 뒤)는 착지하지 않고 done ok로 닫으며 부모에게 "착지 대기"가 간다(`meta.landWait`). 부모의 `atrium land <워커>`는 보고한 끝 커밋까지만 착지하고 그 하위를 닫고 치운다. 보고 뒤 새 커밋이 붙었으면 그 목록을 대며 거절하고(`tip_changed`), 워커가 다시 done ok로 보고한 끝이 새로 검토할 끝이 된다(대상만 저절로 합친 커밋은 받는다. `land-git.mjs` sinceReview). 검토를 기다리는 워커에게 이어 맡긴 일도 저절로 검토할 일이다.
  - 묶음 브랜치에 착지하는 모더레이터의 워커는 [feature-branch-bundle.md](feature-branch-bundle.md)에 있다.
  - 일 없는 세션(사람이 띄운 W 세션)도 `atrium land`로 착지 계획을 받는다(K5 "착지 맡기기"). 착지 판정의 작업 폴더는 `workCwd`(`land-plan.mjs`)가 고른다(지금 폴더가 워크트리가 아니면 제 워크트리 `rt.home`, 그 폴더가 없으면 worktree_gone으로 부모 글에 한 줄, P412). 맡길 때 지시서(`--brief`, 또는 짧은 지시가 가리키는 .md)는 주 체크아웃 `.atrium/briefs/<워커>-<일>/`에 사본으로 남고 덧붙인 지시는 followups.md에 쌓인다(`work_units.meta.brief`, P510).
  - 판은 git을 읽기만 하고(`git.mjs`, 한 곳의 시간 상한을 넘기면 모름. 상한이 짧으면 바쁜 PC에서 워크트리 하위를 "워크트리 아님"으로 읽어 done이 부모에게 샜다, P405), git 쓰기는 착지 뒤 치우기, 주인 없는 워크트리 치우기(`wt-orphans.mjs`), 워크트리 만들기와 되돌리기(`child-worktree.mjs`, `worktree-session.mjs`), 원격 워커의 브랜치·워크트리(`remote/remote-wt.mjs`), 사람이 누른 워크트리 치우기(`worktree-session.mjs`), 사람이 고른 새 저장소 만들기(`ws-git-init.mjs`)뿐이다. 대상 브랜치에 합치는 것은 워커 셸의 `atrium land`다.
  - 옛 병합 봇 기록: 판이 뜰 때 열린 옛 merge·merge_fix 일은 조용히 닫고(cancelled, 시도 stop retired, `meta.retired`, `merge_retired` 이벤트·로그 한 줄) 병합 봇 meta(`mergers`·`mergerAnswers`·`mergerAsks`·`mergerProblem`)를 지운다(`land.mjs` retireOldMerges). 닫힌 일 줄과 merger 세션 줄은 남고, 일 목록·레인 보기는 옛 상태(병합 중·고치는 중·붙잡힘)를 그대로 읽는다. 옛 merger* 설정은 보이지 않고 쓰려 하면 알 수 없는 설정으로 거절한다.
  - 걷은 동사·깃발(`atrium merge go`, `atrium guide merger`, `done --to worker`)은 판이 `merger_removed`("병합 봇은 걷었다: … 착지는 atrium land")로 거절하고, CLI는 이것들과 `--no-review`를 판에 닿기 전에 종료 코드 2로 끝낸다(계약 19).
- 일 머리 꼬리는 브랜치 하위에게 서브에이전트로 나누되(조사, 겹치지 않는 수정) 빌드·시험·커밋·병합·착지는 그 세션만 하라고 적는다(BRIEF "가지 펼치기", 자체 오케스트레이션 하네스에는 이 문장이 없다). diff 검토 최대 2번, 통과한 확인 되풀이 없음, 못 돌린 확인은 착지 전에 알리기는 모두에게 간다(원격은 마지막 것만. `land.mjs` childTail).
- 무거운 작업 차례(`heavy.mjs`, CLI `heavy-run.mjs`): 동시 슬롯 `heavySlots` 기본값은 `2`(`HEAVY_DEFAULT_SLOTS`, 1~8)다. `atrium heavy --list`는 표만 보이고 줄 서지 않으며, 판이 답하지 않으면 아무것도 돌리지 않는다(명령은 판이 답하지 않아도 차례 없이 돈다). 대기 상한(`--max-wait <초>`, `ATRIUM_HEAVY_MAX_WAIT_S`, 기본 `180초`, `0`은 무제한)에 도달하면 보드에 `leave(why: 'timeout')`로 빠진 뒤 `BelowNormal` 우선순위로 즉시 실행해 LLM KV 캐시 만료를 막고, 워커 안내문은 수십 분짜리 장기 실행(백테스트·학습 등)을 `atrium heavy`에 넣지 말고 스레드 수만 낮춰 따로 돌리도록 안내한다 [`backend/test/heavy.test.mjs`].

## 불변식과 함정

- 이관 때 문장을 옮기지 않아, 이 주제의 불변식·함정은 위 `지금 기준` 안에 원문 순서대로 있다.
- atrium CLI의 판 요청은 요청마다 새 연결이다(`atrium-child.mjs` call `agent: false`). land의 plan과 done 사이 동기 git(push)이 판 keep-alive(약 6초)보다 길면 쉬던 소켓을 다시 써 done이 판에 닿지 않고 "socket hang up"으로 끝났다 [`.atrium/records/land-fixes-uc7bb1d/report-land-fixes.md`].

## 원문 입구

- 코드: 관할 줄의 경로와 본문의 백틱 경로.
- 단위: P405, P412, P510
- 기록: 병합 봇 걷기 `.atrium/records/land-only-ubc10af/report-ubc10af.md`
- 옛 작업 기록(대표): `.atrium/private/log/p412-worktree-resume.md`, `.atrium/private/log/p405-merger-test-load.md`
