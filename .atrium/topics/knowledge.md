# 지식 체계(.atrium/ 정본·문서 점검·찾기)
관할: 정본, 주제 정본, 문서 점검, 작업 지식 찾기, 공개 경계, `backend/src/doc-check.mjs`, `backend/src/doc-watch.mjs`, `backend/src/know-*.mjs`, `backend/src/store-know.mjs`, `backend/src/texts/docs.mjs`, `backend/src/texts/know.mjs`, `scripts/check-public.mjs`, `.atrium/**`, `backend/src/know.mjs`, `scripts/check-docs.mjs`, `backend/src/texts/brief.mjs`, `backend/src/for-targets.mjs`

## 지금 기준
- 판이 만들고 점검하는 문서·설정은 워크스페이스 뿌리 `.atrium/` 하나에 있다. 자리는 고정이고 docs.json의 `dir`은 따르지 않는다 [`backend/src/doc-check.mjs:32`].
- 3층: 1층 BRIEF·ARCH(지형도와 `## 주제 라우팅` 표)·PLAN·testing은 합계 예산 안, 2층 `topics/<주제>.md`는 파일당 상한만(합계 밖), 3층 records·briefs·log·private·판 DB는 상한 없음 [`backend/src/doc-check.mjs:32-42`].
- git 경계: 정본·topics·log·json은 git 추적, 런타임·로컬 전용 폴더(records, briefs, progress, merge, private)만 `.atrium/.gitignore`로 뺀다. 판은 예전에 `.git/info/exclude`에 넣은 `/.atrium/` 줄을 걷는다 [`backend/src/doc-check.mjs:25`, `backend/src/doc-check.mjs:439`].
- 공개 검사는 `.atrium/` 정본을 허용하고 런타임·private 폴더를 막는다. 이 저장소는 옛 비공개 문서 자리 `docs/`도 계속 막는다 [`scripts/check-public.mjs:22-30`].
- 문서 점검은 `.atrium/` 안만 본다(뿌리 마크다운·CLAUDE.md·사용자 docs/는 보지 않는다). topics 점검: 파일당 상한, 공통 꼴(관할 줄과 세 절, 영어 꼴 `Scope:`도 받음), ARCH 링크 없는 주제(orphan_topic), 깨졌거나 걷은·대체한 것을 가리키는 포인터(stale_pointer, git이 무시하는 경로는 따지지 않음), HEAD에 있던 포인터가 선언 없이 사라짐(lost_evidence, 다른 topic으로 옮겨 간 것은 사라진 것이 아님) [`backend/src/doc-check.mjs:343`].
- 근거 포인터는 뿌리 폴더(또는 `.atrium`)로 시작하는 경로만 따진다. `path:12`, `path:L12`, `[path:L12]`는 같은 값이다 [`backend/src/know-text.mjs:343-345`].
- know 원천은 `.atrium/` md 전부(progress·merge·json 제외). BRIEF·ARCH·testing·topics는 canon, log·private는 log 등급이다. 뿌리 `.ignore`와 know.json `"ignore"`(gitignore 문법)를 따른다 [`backend/src/know-sources.mjs`].
- canon은 점수를 1.5배로 우대하고, 상위 결과에 없으면 3위 한 자리를 보장한다. 같은 지금 자리로 대체된 결과는 하나로 접어 뒤로 민다 [`backend/src/know-core.mjs:32-37`].
- `atrium know --for <경로|주제어>`는 색인 없이 topics의 관할 줄과 ARCH 주제 라우팅 표를 읽는 결정적 라우터다. topic이 인용한 원천이 검색에 걸리면 "정본 반영" 줄이 붙는다 [`backend/src/know-core.mjs:360`].
- 판이 주입하는 안내문은 "건드릴 부분의 정본(`atrium know --for`)을 먼저 읽고, 없는 세부만 `atrium know`"로 시작하고, 워커 일 머리는 정본은 체크아웃에, 런타임은 주 체크아웃 `.atrium/`에 있다고 알린다 [`backend/src/texts/brief.mjs:90`, `backend/src/doc-check.mjs:430`].

## 불변식과 함정
- 판은 뿌리 CLAUDE.md를 만들거나 고치지 않는다(사용자 소유). 판 운영 규칙은 주입 글로만 간다.
- 문서를 옮기거나 나눌 때 통째로 다시 요약하지 않는다(다시 쓰기에서 참인 측정값·함정을 잃었다). 나눌 때는 문장 그대로 자르고 무손실 대조를 남긴다 [`.atrium/records/k4-migrate-u2596a7/k4-lossless.txt`].
- 옛 비공개 기록을 공개 쪽에 넣을 때 자동 점검은 `사용자: "` 꼴만으로는 발화 인용을 다 잡지 못한다(`사용자(날짜): "`, `사용자의 말: "`). 사람 눈으로 다시 본다.
- 병합 커밋도 공개 검사의 작성자 메일 점검을 받는다. 저장소 git 메일을 noreply로 둔다.
- 안내문 글자 상한은 `backend/test/text-limits.mjs` 한 곳이고 여유가 거의 없다(하네스 안내문 ko).

## 원문 입구
- 명세와 공통 약속: `experiments/knowledge/spec.md`, `experiments/knowledge/conventions.md`
- 원격 QA: `.atrium/records/qa-plan-uc9e1ec/qa-report.md`
- know 측정: `.atrium/records/k2-know-u69c7a0/record.md`
- 안내문·CLAUDE.md 대조표: `.atrium/records/k3-harness-u83c427/report.md`
- 공개 정화 원문: `.atrium/private/redacted.md`, `.atrium/records/k5-sanitize-u4b4eaa/k5-redactions.md`
