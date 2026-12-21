# 문서 점검(atrium docs·BRIEF 밀림·관할 정본 줄)
관할: 문서 점검, BRIEF 밀림, 관할 정본 줄, 결정 원천, `backend/src/doc-check.mjs`, `backend/src/doc-drift.mjs`, `backend/src/doc-watch.mjs`, `backend/src/texts/docs.mjs`, `scripts/check-docs.mjs`

## 지금 기준
- 문서 점검은 `.atrium/` 안만 본다(뿌리 마크다운·CLAUDE.md·사용자 docs/는 보지 않는다). topics 점검: 파일당 상한, 공통 꼴(관할 줄과 세 절, 영어 꼴 `Scope:`도 받음), ARCH 링크 없는 주제(orphan_topic), 깨졌거나 걷은·대체한 것을 가리키는 포인터(stale_pointer, git이 무시하는 경로는 따지지 않음), HEAD에 있던 포인터가 선언 없이 사라짐(lost_evidence, 다른 topic으로 옮겨 간 것은 사라진 것이 아님)(`checkTopics`). `know.json`도 점검해 파일이 깨짐(bad_know_json), 꼴이 틀려 버린 항목(know_entry_dropped), git 밖(now_pointer_private)이나 깨진 곳(now_pointer_stale)을 가리키는 `nowPointer`를 코드마다 건수와 첫 표본 한 줄로 알린다. 관할 줄과 ARCH 관할 칸의 백틱 없는 경로 꼴 항목(공백 없음, `/`·`*` 포함, 추적 파일에 맞음)은 `bare_scope_path`로 알리고, `uncovered_paths`는 그런 항목에 맞는 파일 수를 "백틱이 없어 주제어로 읽혔다"와 함께 붙인다(라우터는 백틱 항목만 글로브로 읽는다, 관대한 읽기 없음). docs.json `decisionSources` 꼴이 틀리면 `decision_sources`, 맞는 추적 파일이 없는 항목은 알림이다 [`backend/src/doc-check.mjs`].
- BRIEF 밀림: 워크스페이스 뿌리 HEAD에서 BRIEF.md를 바꾼 마지막 커밋(또는 그보다 늦은 `atrium docs ack` 시각, 판 meta `docsAck:<키>`) 뒤의 결정(사람이 답한 결정 카드: kind decide, via pc·remote·terminal·session, 레인·폭주 제외. `decisionSources` 파일을 바꾼 커밋)과 사람 턴(판 이벤트 `human_turn`: 전달과 맞지 않는 터미널 지시와 판 입력창·휴대폰 글, 판 전달·알림·입구·에이전트 글 제외)을 센다. 결정 3개 이상, 1개 이상이고 6시간 지남, 또는 사람 턴 15 이상이면 지휘 세션의 턴 끝·done 받기 때 결정 이름 셋까지 든 한 줄을 다음 전달 끝과 다음 사람 턴(hook 앞문의 UserPromptSubmit additionalContext) 가운데 먼저 오는 쪽에 싣는다. 워크스페이스마다 한 세션(판 meta `docsDrift:<키>`, leads가 있으면 그 세션)이 받고, 결정 +3 또는 사람 턴 +15면 다시 알리며, BRIEF 커밋이 바뀌면 다시 센다. `atrium docs`는 결정이 있으면 늘 줄로 보인다. PLAN은 진행마다 바뀌어 셈하지 않는다 [`backend/src/doc-drift.mjs`, `backend/src/doc-watch.mjs`, `backend/src/hook-front-worker.mjs`].
- 지휘 세션(`isLead`): docs.json leads가 있으면 그 이름만. 없으면 일 상위가 없고, 일을 맡겼거나 위임 전이라도 다른 세션이 띄우지 않았고 주 체크아웃에서 일하고(워크트리 세션은 맡기기 전에는 아니다) 받은 열린 일이 없는 세션(셸 제외). 지휘 세션은 첫 사람 턴에 한 번 "너는 지휘 세션이다"(정한 것은 어디서 정했든 그 턴에 정본에, 결정 파일은 `decisionSources`에) 한 줄을 받고(판 meta `leadTold:<세션>`, 다른 지휘 세션 이름을 붙인다), /clear·압축 카드에 정본 읽기 줄을 받는다. hook 없는 종류(codex 등)는 판 입력창·휴대폰 글과 판 전달에만 실린다 [`backend/src/doc-watch.mjs`, `backend/src/session-card.mjs`].
- 위임 순간: `atrium child`·새 일이 되는 `atrium prompt`·`wake --prompt`의 명령 결과(`docLine`)에 정본 한 줄이 붙는다. 문서가 없으면 문서 시작 줄(P346 줄을 다음 전달 앞 대신 여기로), 밀림이 문턱 위면 밀림 줄(알림 기록 `docsDrift`도 옮긴다). 지휘 세션의 한 턴에 한 번 [`backend/src/doc-watch.mjs`].
- `atrium docs`는 상한 대비 비율이 `TOPIC_NEAR` 이상이지만 상한은 넘지 않은 topic을 문제가 아닌 알림(`topic_near`, `notices`)으로 보이고(상한을 넘으면 기존 문제 `topic_budget`), 공개 클론에서 열리지 않는 근거 포인터 수(`localOnly`)를 결과 끝 한 줄로 센다 [`backend/src/doc-check.mjs`].
- 하위 브랜치가 바꾼 파일의 관할 정본 줄("이번 변경의 관할 정본")은 부모에게 가는 done ok 글 끝(착지 대기 포함)과 워커가 스스로 착지한(`atrium land`) done 알림에 붙고, `atrium wait`로 받는 done 값과 단위 meta에도 `canon`으로 실린다(`canonOfChange`). 하위 가지가 정본 파일을 고쳤으면 부모 알림에 그렇다는 한 줄이 붙는다. 하위 체크아웃에도 topics가 있으면 그 topics로 판정한다. 하위 가지가 `decisionSources` 파일을 바꿨으면 "결정 원천을 바꿨다" 한 줄이 더 붙는다(`canon.decisions`) [`backend/src/land-plan.mjs`, `backend/src/work-units.mjs`].

## 불변식과 함정
- 사람이 터미널에 직접 친 글은 판 전달이 아니라, 판 전달 끝에 실은 알림이 보이지 않았다(echo-head: 워커 done까지 정본 없음 알림이 안 보였다). 사람 턴에는 hook 앞문이 UserPromptSubmit에 곧바로 답해 싣는다 [`backend/test/lead-canon.test.mjs`].
- 관할 줄의 "경로는 백틱" 꼴이 코드 주석(`parseJurisdiction`)에만 있어, logos topics 다섯이 경로를 백틱 없이 썼고 소스 16개가 관할 밖이 돼 done 정본 줄이 "관할 없음"으로 나갔다. 꼴은 이제 문서 규칙·topic 꼴 글·ARCH 틀에 있고 `bare_scope_path`가 잡는다 [`backend/test/canon-drift.test.mjs`].

## 원문 입구
- 백틱 점검·밀림 알림·결정 원천(대조표, 알림 원문): `.atrium/records/canon-drift-u55e207/canon-drift-report.md`, 시험 `backend/test/canon-drift.test.mjs`
- 정본 구조·찾기·공개 경계는 `.atrium/topics/knowledge.md`
