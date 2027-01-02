# 기능 F6: 호출자
관할: 호출자, 런처, SDK 세션, 키 보관함, `backend/src/harness.mjs`, `backend/src/harness-contract.mjs`, `backend/src/harness-contract.md`, `backend/src/model-name.mjs`, `app/src/renderer/lib/auth-relay.js`, `backend/bin/atrium-keys-run.mjs`, `backend/src/key-run.mjs`, `backend/src/launcher-migrate.mjs`, `backend/src/sdk-session.mjs`, `backend/src/auth-relay-child.mjs`, `backend/src/auth-relay.mjs`, `backend/src/key-vault.mjs`, `backend/src/keys-api.mjs`, `backend/src/key-policy.mjs`, `backend/src/hc/adapter.mjs`, `backend/bin/**`, `app/src/renderer/Launchers.jsx`, `app/src/renderer/lib/launchers.js`, `backend/src/launchers.mjs`, `backend/src/texts/launchers.mjs`, `backend/src/models.mjs`, `backend/src/texts/models.mjs`, `app/src/renderer/AuthRelay.jsx`, `backend/src/auth-relay-core.mjs`, `backend/src/dpapi.mjs`, `app/src/renderer/Keys.jsx`, `app/src/renderer/lib/vault-keys.js`, `app/src/renderer/lib/permission-modes.js`, `backend/src/sdk-face.mjs`

## 지금 기준

구독 사용량·토큰 사용량·SDK 금액 정본은 [feature-usage.md](feature-usage.md)에 있다.

- **F6 호출자.** 세션은 호출자로 띄운다(`launchers.mjs`, meta `launchers.v2`): 하네스(claude, codex, 판이 아는 종류, 셸)와 모델·옵션·인자·env, 또는 셸 명령 한 줄(G2). 하네스별 띄우기·이어 가기는 `harness.mjs` 어댑터 표, 모델·노력·승인 인자는 계약 표 `harness-contract.mjs`(출처 `harness-contract.md`), 모델 이름 검사는 `model-name.mjs` 한곳이다. `child --model`은 한 종류 안(`--kind`가 없으면 Claude Code)의 정확한 이름·별칭만 받고(`models.mjs`), 다른 종류의 이름(`model_other_kind`)과 모르는 이름(`model_unknown`)은 띄우지 않고 명령·후보를 돌려주며 사건 `model_unresolved`를 남긴다. 단 `--kind hermes`·`--kind omo`는 목록 밖 이름도 그대로 넘긴다(`freeModel`). Claude Code의 온전한 ID(claude-<계열>-<숫자>-<숫자>)는 목록 밖이어도 그대로 넘긴다(K10). 런처 칸 값은 계약 표대로 인자가 되고 추가 인자의 같은 인자가 이긴다. 승인 기본값은 AGY만 권한 생략이다. 설정 › 런처는 새 런처 단추, 일반 런처, "부가 연결" 절(SDK 런처·SDK 키·쓸 수 없는 옛 API 런처) 차례다(`lib/auth-relay.js` splitLaunchers). 런처에 넣을 키(이름만, `keys`)가 있으면 argv를 `bin/atrium-keys-run.mjs` 감싸개로 띄워 감싸개가 암호문을 풀어 자식 env에만 넣는다(hc `terminal.run` env는 `terminals.json`에 평문으로 남아 쓰지 않는다). processInfo·되살리기는 감싸개를 풀어 본다(`key-run.mjs`).
  - 설정 › 런처는 고치기(`launcher.fix`)와 점검(`launcher.check`, `--version`·`--help`만)을 보이고 저장된 런처를 스스로 바꾸지 않는다. `launcher.parse`는 명령줄을 칸으로 나눈다. 왼쪽 레일은 즐겨찾기 호출자다.
  - 하네스 기본 로그인으로 띄우며, env에 `ANTHROPIC_BASE_URL`을 둔 claude 호출자는 그 주소가 닿는지만 본다. 옛 설정은 `launcher-migrate.mjs`가 옮긴다.
  - SDK 세션(API 크레딧): 하네스 `claude-sdk` 호출자로 띄우면 판이 터미널 대신 백엔드 자식으로 `claude -p` stream-json을 돌린다(`sdk-session.mjs` SdkHost). 판이 띄운 claude와 같은 세션 ID·설정 파일·플러그인·안내문이고 `ANTHROPIC_BASE_URL`은 중계기다. 프로세스는 일이 있는 동안만 살고(쉬면 끝, 백그라운드 일 동안은 지킴, 다음 글은 `--resume`), 상태는 hook과 stream이 `rt.term`을 움직이며 권한·질문은 거절된 호출로 남는다. 세션은 `billing: sdk`·패널 없음이고 판이 잠재우지 않는다. 중계기(`auth-relay-child.mjs`, `auth-relay.mjs`)는 127.0.0.1에서 비밀 앞머리가 맞는 요청만 api.anthropic.com으로 흘리고, 키는 판 키 보관함의 `ANTHROPIC_API_KEY`(옛 `auth-relay/key.bin`은 뜰 때 한 번 옮기고 남긴다)이고, 런처가 고른 키는 SDK 자식 env에 넣되 `ANTHROPIC_BASE_URL`·`HC_*`는 판 값이 이기며, 키가 없거나 중계기를 못 띄우면 세션을 만들지 않는다.
  - 키 보관함(`key-vault.mjs`·`keys-api.mjs`·`key-policy.mjs`, P444): `<data>/keys/<이름>.bin` DPAPI 암호문과 `index.json`, 푼 값은 백엔드 메모리에만 둔다. `keys.list`는 값 없이 이름·상태·쓰는 곳만, `keys.set`·`keys.remove`는 pcOnly. 판 기능은 `boardKeyValue`(보관함 → 판 환경 변수). 쓰는 곳은 `BOARD_KEY_USES`(SDK 중계기·잔액·음성 다듬기)다. 설정 › 키는 보관함에도 판 환경 변수에도 키가 없으면 표 대신 안내와 넣는 칸만 보이고, 있는 키는 그 줄에서 새 값으로 덮어쓴다(이름은 못 바꾼다). 런처 편집의 넣을 키는 고급 아래 접힘이고, 고를 키도 고른 키도 없으면 숨는다(`lib/vault-keys.js` vaultEmpty·injectFold).
  - 실행 명령(`startCommand`, 비면 `KIND_COMMAND`의 하네스 이름)과 판의 인자를 argv로 하여 패널 터미널을 바꿔 띄우고 이름을 함께 준다(`hc/adapter.mjs` startAgent). 이름을 잃었거나 `agent_not_found` 때는 다시 붙인다(`ensureAgentName`).

## 불변식과 함정

- 이관 때 문장을 옮기지 않아, 이 주제의 불변식·함정은 위 `지금 기준` 안에 원문 순서대로 있다.

## 원문 입구

- 코드: 관할 줄의 경로와 본문의 백틱 경로.
- 구독·토큰 사용량: [feature-usage.md](feature-usage.md)
- 단위: P444
