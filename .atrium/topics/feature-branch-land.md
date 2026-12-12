# 기능 K6: 착지
관할: 착지, atrium land, 합치기, `backend/src/git.mjs`, `backend/src/land.mjs`, `backend/src/land-plan.mjs`, `backend/src/land-git.mjs`, `backend/src/texts/land.mjs`, `backend/src/wt-leftovers.mjs`

## 지금 기준

- **K6 착지.** 합치기 길은 워커 착지 하나다. 병합 봇(merger)은 걷었다(2026-12-09 사용자 결정 "워커가 스스로 착지", 2026-12-10 사용자 "병합 봇은 왜 아직 남아있음? 제거하기로 한것 아님?"). `.atrium/merge.json`은 `target`·`push`·`land`만 읽는다(`land-plan.mjs` readMergeConfig). `land`는 `self`뿐이고 칸은 남긴다(k16 전 옛 판은 칸이 없으면 merger로 간다). 옛 `land: merger`와 `where`·`guide`·`review`·`model`·`effort`는 막지 않고 판 로그 한 줄로 넘긴다(카드 없음).
  - 워커 착지(`land.mjs`, 판정 `land-plan.mjs`, `land-git.mjs`, `texts/land.mjs`): 브랜치 하위는 커밋, `git merge <대상>`, 저장소 시험, `atrium land`, `atrium done ok` 차례로 한다(일 머리 꼬리 `child.landTail`). `atrium land`는 판에 계획(`/branch/land` plan: 워크트리·브랜치·대상·대상을 쥔 체크아웃·push)을 묻고 git은 워커 셸에서 돈다: 작업 트리가 깨끗한지, 대상 끝이 HEAD의 조상인지(아니면 "대상이 앞서 갔다: 다시 합치고 시험") 본 뒤 대상을 쥔 체크아웃에서 `git merge --ff-only`(그 체크아웃의 겹치는 커밋 안 한 파일·index.lock은 거절 글), 쥔 체크아웃이 없으면 `update-ref`, push면 올린다(실패해도 로컬 착지는 남고 글에 적힌다). 판은 대상이 끝 커밋을 품는지 git으로 본 뒤 일 `meta.landed`(tip·from·target·canon)를 남기고 `unit_landed` 이벤트를 쓴다. done ok는 `meta.landed`의 끝 커밋이 지금 끝 커밋이고 대상이 품을 때만 받고(아니면 `not_landed`, 종료 코드 1, 일은 열린 채), 부모 글에 "착지함 <커밋> <브랜치> → <대상>" 줄과 정본 줄을 붙인 뒤 턴이 끝나면 하위를 닫고 보관한다. 그 뒤 깨끗하고 대상에 들어간 워크트리만 지운다(`land_cleanup`, 이벤트에 치운 자리 path): 워크트리 안의 링크(주 체크아웃 node_modules junction 등)는 링크만 먼저 지우고(재귀 없음, `wt-leftovers.mjs`) `git worktree remove`(파일 잠금이면 몇 번 다시)한 뒤 남은 빈 폴더도 지운다. git은 잠긴 파일(워커가 띄운 개발용 판의 exe 등)에서 멈춰도 관리 폴더는 지워 다시 해 보면 "is not a working tree"뿐이므로, 실패한 뒤 git 목록에 없고 살아 있는 .git 표시가 없으면 반쯤 지워진 것으로 보고 판이 지우기를 마친다(링크 안으로는 들어가지 않는다, `finishRemove`). 잠긴 것은 `goneWorktrees`에 left로 남겨 1·5·30분 뒤와 판이 뜰 때 다시 지우고, 끝내 남으면 부모에게 남은 파일과 그 폴더에서 도는 프로세스(PID)를 한 번 알린다(판은 직접 띄우지 않은 프로세스를 끄지 않는다). 지운 워크트리 자리에 저절로 열린 빈 워크스페이스는 닫는다. 전에는 이 실패가 remove_failed로 끝나 자리 표시를 건너뛰었고, 판이 다시 뜨면 반쯤 남은 폴더가 독립 워크스페이스로 열렸다 [`backend/test/wt-leftover.test.mjs`]. 브랜치는 끝 커밋이 대상의 조상임을 판이 확인한 뒤 `branch -D`로 지운다(`claude -w` 브랜치는 upstream이 `origin/main`이라 `-d`가 거절했다). 지운 자리는 meta `goneWorktrees`에 남아 리포 찾기가 다시 열지 않는다(gitdir이 사라진 .git 파일이 남아도 열지 않는다)(W 세션 치우기도 같다). 깨끗함은 착지·치우기 모두 판 런타임(`.atrium/` 아래 추적 안 한 `.gitignore`·진행 메모)을 빼고 보고, 그것만 남았으면 진행 메모를 주 체크아웃 `.atrium/progress/`로 옮긴 뒤 `--force`로 지운다. `.atrium/` 밖의 추적 안 한 파일은 막는다(git add를 잊은 새 파일). 레인 항목은 `meta.landed`면 병합됨이고 레인 깨우기도 같은 이벤트를 탄다.
  - `--review`(child·prompt, 일 `meta.landReview`)로 맡은 일과 원격 워커(`--machine --worktree`, 판이 브랜치를 가져온 뒤)는 착지하지 않고 done ok로 닫으며 부모에게 "착지 대기"가 간다(`meta.landWait`). 부모가 `atrium land <워커>`로 착지하면 판이 그 하위를 닫고 치운다.
  - 일 없는 세션(사람이 띄운 W 세션)도 `atrium land`로 착지 계획을 받는다(K5 "착지 맡기기"). 착지 판정의 작업 폴더는 `workCwd`(`land-plan.mjs`)가 고른다(지금 폴더가 워크트리가 아니면 제 워크트리 `rt.home`, 그 폴더가 없으면 worktree_gone으로 부모 글에 한 줄, P412). 맡길 때 지시서(`--brief`, 또는 짧은 지시가 가리키는 .md)는 주 체크아웃 `.atrium/briefs/<워커>-<일>/`에 사본으로 남고 덧붙인 지시는 followups.md에 쌓인다(`work_units.meta.brief`, P510).
  - 판은 git을 읽기만 하고(`git.mjs`, 한 곳의 시간 상한을 넘기면 모름. 상한이 짧으면 바쁜 PC에서 워크트리 하위를 "워크트리 아님"으로 읽어 done이 부모에게 샜다, P405), git 쓰기는 착지 뒤 치우기와 K5의 것뿐이다.
  - 옛 병합 봇 기록: 판이 뜰 때 열린 옛 merge·merge_fix 일은 조용히 닫고(cancelled, 시도 stop retired, `meta.retired`, `merge_retired` 이벤트·로그 한 줄) 병합 봇 meta(`mergers`·`mergerAnswers`·`mergerAsks`·`mergerProblem`)를 지운다(`land.mjs` retireOldMerges). 닫힌 일 줄과 merger 세션 줄은 남고, 일 목록·레인 보기는 옛 상태(병합 중·고치는 중·붙잡힘)를 그대로 읽는다. 옛 merger* 설정은 보이지 않고 쓰려 하면 알 수 없는 설정으로 거절한다.
  - 걷은 동사·깃발(`atrium merge go`, `atrium guide merger`, `--no-review`, `done --to worker`)은 판이 `merger_removed`("병합 봇은 걷었다: … 착지는 atrium land")로 거절하고 CLI는 판에 닿기 전에 종료 코드 2로 끝난다(계약 19).

## 불변식과 함정

- 이관 때 문장을 옮기지 않아, 이 주제의 불변식·함정은 위 `지금 기준` 안에 원문 순서대로 있다.
- atrium CLI의 판 요청은 요청마다 새 연결이다(`atrium-child.mjs` call `agent: false`). land의 plan과 done 사이 동기 git(push)이 판 keep-alive(약 6초)보다 길면 쉬던 소켓을 다시 써 done이 판에 닿지 않고 "socket hang up"으로 끝났다 [`.atrium/records/land-fixes-uc7bb1d/report-land-fixes.md`].

## 원문 입구

- 코드: 관할 줄의 경로와 본문의 백틱 경로.
- 단위: P405, P412, P510
- 기록: 병합 봇 걷기 `.atrium/records/land-only-ubc10af/report-ubc10af.md`
- 옛 작업 기록(대표): `.atrium/private/log/p412-worktree-resume.md`, `.atrium/private/log/p405-merger-test-load.md`
