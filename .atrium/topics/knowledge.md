# 지식 체계(.atrium/ 정본·문서 점검·찾기)
관할: 정본, 주제 정본, 문서 점검, 작업 지식 찾기, 공개 경계, `backend/src/doc-check.mjs`, `backend/src/doc-watch.mjs`, `backend/src/know-*.mjs`, `backend/src/store-know.mjs`, `backend/src/texts/docs.mjs`, `backend/src/texts/know.mjs`, `scripts/check-public.mjs`, `.atrium/**`, `backend/src/know.mjs`, `scripts/check-docs.mjs`, `backend/src/texts/brief.mjs`, `backend/src/for-targets.mjs`

## 지금 기준
- 판이 만들고 점검하는 문서·설정은 워크스페이스 뿌리 `.atrium/` 하나에 있다. 자리는 고정(`ATRIUM_DIR`)이고 docs.json의 `dir`은 따르지 않는다 [`backend/src/doc-check.mjs`].
- 3층: 1층 BRIEF·ARCH(지형도와 `## 주제 라우팅` 표)·PLAN·testing은 합계 예산 안, 2층 `topics/<주제>.md`는 파일당 상한만(합계 밖), 3층 records·briefs·log·private·판 DB는 상한 없음(기본값 `DOC_DEFAULTS`) [`backend/src/doc-check.mjs`].
- git 경계: 정본·topics·log·json은 git 추적, 런타임·로컬 전용 폴더(records, briefs, progress, merge, private, `RUNTIME_DIRS`)만 `.atrium/.gitignore`로 뺀다. 판은 예전에 `.git/info/exclude`에 넣은 `/.atrium/` 줄을 걷는다(`ensureAtriumDir`). `.atrium/.gitignore`를 HEAD가 추적하지 않고 다른 브랜치가 추적하는 체크아웃(옛 기준에서 연 워커 워크트리)에서는 그 파일을 쓰지 않고 공통 git 폴더의 `info/exclude`에 런타임 줄을 두며, 판이 전에 써 둔 그런 파일은 지운다(사람이 줄을 더한 파일은 둔다) [`backend/src/doc-check.mjs`].
- 공개 검사는 `.atrium/` 정본을 허용하고 런타임·private 폴더를 막는다. 이 저장소는 옛 비공개 문서 자리 `docs/`도 계속 막는다(`BLOCKED_PATHS`) [`scripts/check-public.mjs`].
- 문서 점검은 `.atrium/` 안만 본다(뿌리 마크다운·CLAUDE.md·사용자 docs/는 보지 않는다). topics 점검: 파일당 상한, 공통 꼴(관할 줄과 세 절, 영어 꼴 `Scope:`도 받음), ARCH 링크 없는 주제(orphan_topic), 깨졌거나 걷은·대체한 것을 가리키는 포인터(stale_pointer, git이 무시하는 경로는 따지지 않음), HEAD에 있던 포인터가 선언 없이 사라짐(lost_evidence, 다른 topic으로 옮겨 간 것은 사라진 것이 아님)(`checkTopics`). `know.json`도 점검해 파일이 깨짐(bad_know_json), 꼴이 틀려 버린 항목(know_entry_dropped), git 밖(now_pointer_private)이나 깨진 곳(now_pointer_stale)을 가리키는 `nowPointer`를 코드마다 건수와 첫 표본 한 줄로 알린다 [`backend/src/doc-check.mjs`].
- `atrium docs`는 상한 대비 비율이 `TOPIC_NEAR` 이상이지만 상한은 넘지 않은 topic을 문제가 아닌 알림(`topic_near`, `notices`)으로 보이고(상한을 넘으면 기존 문제 `topic_budget`), 공개 클론에서 열리지 않는 근거 포인터 수(`localOnly`)를 결과 끝 한 줄로 센다 [`backend/src/doc-check.mjs`].
- 근거 포인터는 뿌리 폴더(또는 `.atrium`)로 시작하는 경로만 따진다. `path:12`, `path:L12`, `[path:L12]`는 같은 값이다(`parsePointer`). 정본은 코드를 줄 번호 없이 파일 포인터로 가리키고 식별자는 문장에 쓴다(줄 번호는 코드가 바뀌면 점검을 통과한 채 밀린다) [`backend/src/know-text.mjs`].
- know 원천은 `.atrium/` md 전부(progress·merge·json 제외). BRIEF·ARCH·testing·topics는 canon, log·private는 log 등급이다. 뿌리 `.ignore`와 know.json `"ignore"`(gitignore 문법)를 따른다 [`backend/src/know-sources.mjs`].
- canon은 점수를 1.5배로 우대하고(`CANON_BOOST`), 상위 결과에 없으면 3위 한 자리를 보장한다(`CANON_SLOT_AT`). 같은 지금 자리로 대체된 결과는 하나로 접어 뒤로 민다 [`backend/src/know-core.mjs`].
- `atrium know --for <경로|주제어>`는 색인 없이 topics의 관할 줄과 ARCH 주제 라우팅 표를 읽는 결정적 라우터다(`route`). topic이 인용한 원천이 검색에 걸리면 "정본 반영" 줄이 붙는다 [`backend/src/know-core.mjs`].
- 원격 기계 워크스페이스(`<기계>:/경로`)는 경로 대응으로 찾은 이 PC 폴더를 읽고, 대응이 없으면 know·docs가 `remote_unmapped`(경로 대응·원격 체크아웃 `.atrium/` 직접 읽기 안내)로 거절한다(예전에는 빈 색인·topics 0을 조용히 냈다). 색인이 필요 없는 `know --for`와 docs 점검은 부른 세션의 작업 트리(워크트리 워커)에 `.atrium/`이 있고 그 트리의 git 공통 폴더가 워크스페이스 키와 같으면 그 체크아웃을 읽고(`sessionCheckoutOf`), 가지가 다를 수 있는데 주 체크아웃이 답하면(원격 워크트리 하위 등) 출력 끝에 그렇다는 한 줄을 붙인다. 찾기 색인과 docs init|on|off는 워크스페이스 뿌리 그대로다 [`backend/src/know-root.mjs`].
- 하위 브랜치가 바꾼 파일의 관할 정본 줄("이번 변경의 관할 정본")은 부모에게 가는 done ok 글 끝(착지 대기 포함)과 워커가 스스로 착지한(`atrium land`) done 알림에 붙고, `atrium wait`로 받는 done 값과 단위 meta에도 `canon`으로 실린다(`canonOfChange`). 하위 가지가 정본 파일을 고쳤으면 부모 알림에 그렇다는 한 줄이 붙는다. 하위 체크아웃에도 topics가 있으면 그 topics로 판정한다 [`backend/src/land-plan.mjs`, `backend/src/work-units.mjs`].
- 판이 주입하는 안내문은 "건드릴 부분의 정본(`atrium know --for`)을 먼저 읽고, 없는 세부만 `atrium know`"로 시작하고(`knowRule`), 워커 일 머리는 정본은 체크아웃에, 런타임은 주 체크아웃 `.atrium/`에 있다고 알린다(`workerTail`) [`backend/src/texts/brief.mjs`, `backend/src/doc-check.mjs`].
- 배정 때 판은 지시와 작업 파일에서 뽑은 경로(`hintsOfTask`) 가운데 `.atrium/` 밖 경로를 받는 세션의 체크아웃에서 `route()`에 태워(관할 줄의 글로브에만 맞추고 이름·낱말로 짐작하지 않는다), 지시가 경로로 짚은 있는 topic 파일(먼저)과 나온 관할 정본 파일 경로만 일 머리 셋째 줄에 둔다(`headTargetsOf`, `rule.workerCanon`). 지시의 `.atrium/` 경로는 읽을 곳이라 `.atrium/**` 관할(knowledge)로 태우지 않는다. 지식 본문이나 검색 발췌는 붙이지 않고, 그 줄이 있으면 워커 규칙의 라우팅 문장 자리에 들어간다. `.atrium/topics`가 없으면 `route()`를 부르지 않는다 [`backend/src/doc-watch.mjs`, `backend/src/know-core.mjs`, `backend/src/doc-check.mjs`, `.atrium/BRIEF.md:48`].
- 메모리 경계: 다른 세션·하네스·워크트리가 뒤에 필요로 하는 프로젝트 사실(지금 기준, 불변식, 결정과 까닭, 근거 원문)은 Atrium 쪽에 남는다. 원문은 `atrium done` 보고와 `--record`, 사람의 결정은 결정 카드로 판에 들어오고, 정본 문장은 코드가 dev에 들어간 뒤 지휘 세션이 고친다. 에이전트 개인 기억(페르소나, 취향, 일하는 방식)은 하네스 메모리에 두고, 판은 하네스 메모리를 읽지도 쓰지도 복제하지도 않는다. 하네스 안내문은 다른 세션이 뒤에 필요로 할 프로젝트 사실을 하네스 메모리에만 두지 말고 done 보고나 `--record`에 적으라고 한 문장으로 알린다 [`.atrium/BRIEF.md:79`, `backend/src/texts/brief.mjs`].
- 측정 도구 자리: 사용 흐름 지표는 `usageFlow`(`atrium know --usage`로 보임) [`backend/src/know.mjs`], 관할 정본 읽기 비율과 왕복 비용은 읽기 전용 lab 도구 [`backend/tools/canon-reads.mjs`], 정본 문장 표본은 [`backend/tools/claim-sample.mjs`], 찾기 회귀 코퍼스는 [`backend/test/k22-corpus.test.mjs`]에 있다.
- 기준선 비교법: know 효과는 도입 뒤 착지한 단위 코호트를 미리 정한 크기로 고정해(셈이 애매하면 늘린다) 넣기 전 기준선과 같은 세는 법(워커 대화의 메시지 id를 한 번만 세고 캐시 읽기를 뺀 토큰 합의 단위당 중앙값, 지휘·merger 세션 제외)으로 재고, 관할 정본 열람률의 분모는 열람을 잴 수 있는 단위만이며, 사례는 일한 세션이 아닌 판정자 둘이 따로 판정하고, 두 코호트의 일 종류가 달라 차이는 방향만 보며, 원본과 판정 덤프는 git 밖에 둔다 [`.atrium/BRIEF.md:48`].

## 불변식과 함정
- 판은 뿌리 CLAUDE.md를 만들거나 고치지 않는다(사용자 소유). 판 운영 규칙은 주입 글로만 간다.
- 문서를 옮기거나 나눌 때 통째로 다시 요약하지 않는다(다시 쓰기에서 참인 측정값·함정을 잃었다). 나눌 때는 문장 그대로 자르고 무손실 대조를 남긴다 [`.atrium/records/k4-migrate-u2596a7/k4-lossless.txt`].
- 옛 비공개 기록을 공개 쪽에 넣을 때 자동 점검은 `사용자: "` 꼴만으로는 발화 인용을 다 잡지 못한다(`사용자(날짜): "`, `사용자의 말: "`). 사람 눈으로 다시 본다.
- 병합 커밋도 공개 검사의 작성자 메일 점검을 받는다. 저장소 git 메일을 noreply로 둔다.
- 코드 주석은 git 밖 기록을 경로로 인용하지 않고 작업 단위 번호로 인용한다(`(P7 작업 기록 보고 5절)` 꼴). 번호는 기록이 있는 PC에서 `atrium know unit <PNNN>`으로 풀린다 [`backend/bin/atrium.mjs`].
- 추적 안 된 `.atrium/.gitignore`는 내용이 dev 것과 같아도 `git merge --ff-only`를 막는다. 막히면 워커 워크트리에 `.atrium/topics`가 없어 `know --for`와 일 머리 정본 줄이 비었다(know 코호트에서 가장 흔한 함정) [`backend/test/gitignore-ff.test.mjs`].
- 지시가 "먼저 읽어라"로 적은 정본 경로를 그대로 `route()`에 태우면 knowledge.md의 `.atrium/**`에 걸려 일 머리가 knowledge.md 하나만 댔다(know 코호트 routing_error 4건) [`backend/test/k21-canon-head.test.mjs`].
- 안내문 글자 상한은 `backend/test/text-limits.mjs` 한 곳이고 여유가 거의 없다(하네스 안내문 ko).

## 원문 입구
- 명세와 공통 약속: `experiments/knowledge/spec.md`, `experiments/knowledge/conventions.md`
- 원격 QA: `.atrium/records/qa-plan-uc9e1ec/qa-report.md`
- know 측정: `.atrium/records/k2-know-u69c7a0/record.md`
- 안내문·CLAUDE.md 대조표: `.atrium/records/k3-harness-u83c427/report.md`
- 공개 정화 원문: `.atrium/private/redacted.md`, `.atrium/records/k5-sanitize-u4b4eaa/k5-redactions.md`
