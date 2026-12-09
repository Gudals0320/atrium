# 기능 K6: 착지와 합치기 merger
관할: merger, 합치기, 착지, atrium land, `backend/src/git.mjs`, `backend/src/merger-guide.md`, `backend/src/merger.mjs`, `backend/src/merger-*.md`, `backend/src/land.mjs`, `backend/src/land-git.mjs`, `backend/src/texts/land.mjs`, `backend/src/texts/merger.mjs`, `app/src/renderer/Merger.jsx`, `app/src/renderer/lib/merger.js`, `app/src/renderer/Bots.jsx`, `app/src/renderer/lib/bots.js`, `backend/src/bots.mjs`

## 지금 기준

- **K6 착지와 합치기 merger.** 저장소마다 `.atrium/merge.json` `land`가 길을 고른다: `self`(기본, 칸이 없으면) 워커 착지, `merger` 병합 봇(2026-12-09 사용자 결정, 옛 판은 이 칸을 "unknown field: land" 한 줄로 넘긴다).
  - 워커 착지(`land.mjs`·`land-git.mjs`·`texts/land.mjs`): 브랜치 하위는 커밋, `git merge <대상>`, 저장소 시험, `atrium land`, `atrium done ok` 차례로 한다(일 머리 꼬리 `child.landTail`). `atrium land`는 판에 계획(`/branch/land` plan: 워크트리·브랜치·대상·대상을 쥔 체크아웃·push)을 묻고 git은 워커 셸에서 돈다: 작업 트리가 깨끗한지, 대상 끝이 HEAD의 조상인지(아니면 "대상이 앞서 갔다: 다시 합치고 시험") 본 뒤 대상을 쥔 체크아웃에서 `git merge --ff-only`(그 체크아웃의 겹치는 커밋 안 한 파일·index.lock은 거절 글), 쥔 체크아웃이 없으면 `update-ref`, push면 올린다(실패해도 로컬 착지는 남고 글에 적힌다). 판은 대상이 끝 커밋을 품는지 git으로 본 뒤 일 `meta.landed`(tip·from·target·canon)를 남기고 `unit_landed` 이벤트를 쓴다. done ok는 `meta.landed`의 끝 커밋이 지금 끝 커밋이고 대상이 품을 때만 받고(아니면 `not_landed`, 종료 코드 1, 일은 열린 채), 부모 글에 "착지함 <커밋> <브랜치> → <대상>" 줄과 정본 줄을 붙인 뒤 턴이 끝나면 하위를 닫고 보관한다. 그 뒤 깨끗하고 대상에 들어간 워크트리만 `git worktree remove`(파일 잠금이면 몇 번 다시)와 `branch -d`로 지운다(`land_cleanup`). 깨끗함은 착지·치우기 모두 판 런타임(`.atrium/` 아래 추적 안 한 `.gitignore`·진행 메모)을 빼고 보고, 그것만 남았으면 진행 메모를 주 체크아웃 `.atrium/progress/`로 옮긴 뒤 `--force`로 지운다. `.atrium/` 밖의 추적 안 한 파일은 막는다(git add를 잊은 새 파일). 레인 항목은 `meta.landed`면 병합됨이고 레인 깨우기도 같은 이벤트를 탄다.
  - `--review`(child·prompt, 일 `meta.landReview`)로 맡은 일과 원격 워커(`--machine --worktree`, 판이 브랜치를 가져온 뒤)는 착지하지 않고 done ok로 닫으며 부모에게 "착지 대기"가 간다(`meta.landWait`). 부모가 `atrium land <워커>`로 착지하면 판이 그 하위를 닫고 치운다.
  - merger 방식(`land: merger`, 아래 줄)에서는 `atrium land`를 거절한다. 브랜치(워크트리)에서 일한 하위가 `atrium done ok`로 닫으면, 판이 done 값을 부모 대신 합치기 일(`work_units.origin` merge)로 그 워크스페이스·브랜치의 merger에게 넣고(`merger.mjs`) 하위는 턴 뒤 재운다. 판은 대상 브랜치가 하위 끝 커밋을 품는지 git으로 본 뒤에만 하위를 닫고 보관하며, 아니면 failed처럼 다룬다. 같은 하위·브랜치·끝 커밋의 합치기 일이 열려 있거나 합쳤으면 done ok는 새 일을 만들지 않고 그 일을 돌려준다(`dupOf`, done 답 "이미 맡겼다"). 합치기 판정의 작업 폴더는 `workCwd`가 고른다(지금 폴더가 워크트리가 아니면 제 워크트리 `rt.home`, 그 폴더가 없으면 worktree_gone으로 부모 글에 한 줄, P412). 저장소가 `.atrium/merge.json`의 `review`를 켜면(기본 끔, 모델·노력도 저장소마다) 합치기 일 글에 지시서(또는 맡긴 글)·변경 명령·마일스톤 기준 줄이 실리고 merger가 합치기 전에 한 번 견준다. 고칠 것은 `atrium done failed --to worker`로 닫고 판이 워커에게 같은 항목의 merge_fix 일로 넣으며, 같은 고리의 두 번째 고칠 것은 붙잡아 맡긴 세션에게 넘긴다(`atrium merge go`, 건너뛰기 `--no-review`, P510). 맡길 때 지시서(`--brief`, 또는 짧은 지시가 가리키는 .md)는 주 체크아웃 `.atrium/briefs/<워커>-<일>/`에 사본으로 남고 덧붙인 지시는 followups.md에 쌓인다(`work_units.meta.brief`, P510). 붙잡혔다 풀린 병합은 done 때의 브랜치·끝 커밋을 쓴다(P510).
  - merger는 합치기 일 몇 번(`MERGER_JOBS`)을 닫거나 일이 없으면 닫고 보관한다. 남은 일은 새 merger가 받는다. 판은 git을 읽기만 하고(`git.mjs`, 한 곳의 시간 상한을 넘기면 모름. 상한이 짧으면 바쁜 PC에서 워크트리 하위를 "워크트리 아님"으로 읽어 done이 부모에게 샜다, P405), 합치기·지우기·올리기는 merger가 `merger-guide.md`(ko는 `.ko.md`)와 `.atrium/merge.json`(target·where·push·guide)대로 자기 워크트리에서 한다.
  - 설정 `mergerMode` on|ask|off(기본 ask: 워크스페이스마다 판 카드로 한 번, 답은 meta `mergerAnswers`), `mergerKind`·`mergerModel`·`mergerEffort`. 터미널 서버에 못 닿으면 일을 붙잡아 두고, 다시 붙을 때마다 주인 없는 합치기 일을 새 merger에게 맡긴다.
  - 창: 설정 › 봇 › 병합 봇(`mergerLauncher`, `mergerPermission`, 저장소별 `merger.configs`·`merger.config.set`과 착지 칸 `land`, `bots.status`, `settings.mjs` resolveBotSettings), 물음 카드, 하위 → merger 보라 점선(열린 합치기 일에만 그려서 워커 착지 저장소에는 없다)이다.

## 불변식과 함정

- 이관 때 문장을 옮기지 않아, 이 주제의 불변식·함정은 위 `지금 기준` 안에 원문 순서대로 있다.

## 원문 입구

- 코드: 관할 줄의 경로와 본문의 백틱 경로.
- 단위: P405, P412, P510
- 옛 작업 기록(대표): `.atrium/private/log/p412-worktree-resume.md`, `.atrium/private/log/p405-merger-test-load.md`