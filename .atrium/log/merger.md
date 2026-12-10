# 이 저장소의 merger 안내(판 기능용, `.atrium/merge.json`의 guide)

이 파일은 `.atrium/log/merger.md`다(공개 정본 `.atrium/`, git 추적). 보드의 기본 안내(`atrium guide merger`)를 먼저 따르고, 이 저장소에서만 다른 것을 여기서 본다. 2026-11-20부터 판의 merger 기능을 쓴다(사람이 넘기던 관례는 끝났다).

## 자리

- 저장소 뿌리(본 체크아웃, 아래에서 `<뿌리>`): 판이 병합 일 글에 주는 저장소 자리, 합칠 브랜치 `dev`(본 체크아웃이 건다). 너의 워크트리: `<뿌리>/.atrium/merge/dev`(HEAD를 뗀 채 dev를 따른다). 처음 한 번 그 워크트리의 `backend`와 `app`에서 `npm ci`.
- 본 체크아웃에는 `git merge --ff-only <합친 커밋>`만 한다. 지휘 세션은 본 체크아웃에서 코드를 고치지 않는다(`.atrium/` 정본 문서만 고친다).
- 저장소는 **공개**다. 사용자 경로·메일·토큰과 실제 대화 내용을 커밋하지 않는다. 공개 검사(`scripts/check-public.mjs`, pre-commit 훅)를 건너뛰지 않는다(`--no-verify` 금지).
- 커밋 메시지는 영어, 지금까지의 꼴(`git log --oneline -30`). `Co-Authored-By` 줄은 넣지 않는다(사용자 요청).
- `.atrium/` 정본 문서는 고치지 않는다. 문서에서 바꿀 문장은 검토 파일에 적는다(지휘 세션이 모아 고친다).

## 명령 치는 법

- 명령은 하나씩(또는 `&&`로 짧게) 친다. 여러 줄 `sh -c '…'` 묶음이나 `rm -rf`를 쓰지 않는다: 자동 판단 승인 모드에서 "검사할 수 없는 스크립트"로 사람의 승인을 기다리게 된다(2026-11-20에 그렇게 멈췄다).

## 시험(셸은 Git Bash, 너의 워크트리에서)

- Node 22가 PATH 맨 앞에 오게 한다(`node -v`로 확인).
- `cd backend && sh ../scripts/clean-env.sh npm test`
- `cd app && sh ../scripts/clean-env.sh npm test && npm run build`
- `node scripts/check-public.mjs --tree HEAD`
- 시험이 떨어지면 그 파일만 따로 한 번 더 돌린다. 다시 통과해도 넘기지 말고 파일·시험 이름·오류 첫 줄을 검토 파일의 '흔들린 것'에 적는다(P288이 p114·p257의 부하 흔들림을 고쳤다. 다시 보이면 지휘 세션이 고칠 일).

## 합친 뒤 이 저장소에서 더 하는 것(보드 안내 5~8번 사이)

1. **CHANGELOG는 쓰지 않는다**(2026-11-20 사용자 결정: dev는 빠른 알파 시험용. CHANGELOG는 정식 릴리즈 때만 지휘 세션이 묶어 쓴다). 합치기 커밋 메시지의 "사용자가 얻는 것" 한 문장이 기록이다.
2. **dev 빌드는 합칠 때마다 내지 않는다**(2026-11-30 사람 결정 #787: 요청할 때만 낸다). 버전을 올리지 않는다. 요청 받은 dev 빌드는 아래 절이다.
3. 본 체크아웃 ff-only(보드 안내 6번), `.atrium/merge.json`의 push가 켜졌을 때만 `git push origin dev`.
4. 태그·사전 릴리즈·오래된 dev 릴리즈 지우기도 하지 않는다.
5. **하위 기록 옮기기(워크트리를 지우기 전에)**: `mkdir -p <뿌리>/experiments/pNNN`, 하위 워크트리의 `experiments/`가 있으면 그 안을 통째로, 그리고 `backend/.dev/pNNN-record.md`를 그 폴더로 복사한다. 하위 워크트리는 `git worktree remove --force`와 `git branch -D`로만 지운다. `~/.claude/projects` 아래 폴더는 지우지 않는다(지휘 세션이 가끔 모아 치운다).
6. **검토 파일**: `<뿌리>/experiments/pNNN/review.md`에 쓴다: 합친 해시, 시험(backend n/n · app n/n · build · check-public, 흔들린 것), 사용자가 얻는 것 한두 문장, 지시서(`.atrium/briefs/…`, 옛 일은 `.atrium/private/log/pNNN-*.md`)의 완료 기준·그림에서 빠지거나 다른 것(그림은 몇 장 직접 연다), 충돌과 푼 법, 고침 커밋, 사람이 볼 그림 경로, 열린 결정, 문서에서 바꿀 문장(하위 기록의 ARCH·BRIEF·testing 제안).
7. 닫기는 보드 안내대로. ok 글의 둘째 줄에 `검토 experiments/pNNN/review.md`.
8. **병합 전 확인(2026-12-01 사람 결정)**: 이 저장소는 병합 전 확인을 켰다(.atrium/merge.json review): 병합 일 글의 지시서와 변경을 한 번 견준 뒤 합치고, 지시와 어긋나거나 깨진 것만 `atrium done failed --to worker`로 돌려보낸다(취향은 돌려보내지 않는다). 검토 파일의 "지시서 대조" 줄은 병합 일 글에 실린 지시서 기록(`.atrium/briefs/…`)으로 쓴다.

## 요청 받은 dev 빌드(2026-11-30 사람 결정 #787: 요청할 때만)

사람이 dev 빌드를 요청하면 지휘 세션이 이 절을 한다(지휘 세션이 merger에게 맡길 때는 일 글에 이 절을 하라고 적는다). 한 번에 직전 dev 태그 뒤로 합친 것 모두를 담는다.

1. 버전: 버전은 `x.y.z-dev.n`이다: x.y.z는 다음 정식 버전이다. v0.3.0 정식(2026-12-02) 뒤에는 **0.3.1**이다(사람 결정, 그 뒤 정식이 나오면 사람이 정한 다음 버전), n은 `git tag -l "v<x.y.z>-dev.*" --sort=-v:refname | head -1`의 다음(없으면 1). 두 `package.json`의 version과 두 `package-lock.json` 맨 위(맨 위 version, `packages[""].version`)만 올려 커밋 `Dev build v<x.y.z>-dev.N`. 손으로 쓰는 릴리즈 글은 없다.
2. `git push origin dev`.
3. `node scripts/release-check.mjs v<x.y.z>-dev.N`이 0으로 끝날 때만: `git tag -a v<x.y.z>-dev.N -m "Dev build v<x.y.z>-dev.N"`, `git push origin v<x.y.z>-dev.N`, 릴리즈 글은 직전 dev 태그부터의 합치기 커밋 제목으로 만든다(`git log --merges --format="- %s" <직전 dev 태그>..HEAD > <뿌리>/experiments/head-tools/notes-dev.md`), `gh release create v<x.y.z>-dev.N --prerelease --notes-file <뿌리>/experiments/head-tools/notes-dev.md --target dev`, `node scripts/release-check.mjs v<x.y.z>-dev.N --remote`. 그다음 오래된 dev 릴리즈 지우기: `node <뿌리>/experiments/head-tools/prune-dev-keep.mjs --keep 5 --yes`(최신 dev 사전 릴리즈 5개만 남긴다). 정식 릴리즈(main)는 하지 않는다.
