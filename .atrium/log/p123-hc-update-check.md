상태: 닫힘
날짜: 2026-11-12

## 지시

v0.1.6 릴리스 직후 사용자가 실제 판(herdr-core로 옮긴 판, v0.1.6-dev.6)에서 업데이트를 누르자 "업데이트하지 못했습니다: 새 버전을 확인하지 못했습니다: herdr 프로토콜 1을 받지 않음(22)"가 떴다(스크린숏). 지휘 세션이 바로 고친다.

## 작업 기록

- 원인: `updater.mjs runUpdate`가 `herdrCompat.protocol`을 새 버전 미리 보기(`update.mjs verifyRoot`)에 넘기고, 미리 보기는 새 버전의 `update-verify.mjs` 출력 `protocols`(= `HERDR_PROTOCOLS` [22])에서 찾는다. hc 판의 `herdrCompat`는 hc 어댑터의 pong이라 protocol이 hc 세대 1이다. P114~P117이 이 길을 보지 않았다(P117 창 시험은 앱 업데이트를 돌리지 않았다).
- 고침(b0a5875): `update-verify.mjs`가 `herdrProtocols`, `hcGenerations`([HC_PIN.generation])를 따로 내고, `protocols`에는 둘을 함께 둔다(0.1.6까지의 업데이터가 hc 판에서도 이 버전 이후로는 올라오게). `verifyRoot`·`prepareRelease`에 `terminal`(herdr | hc)을 더해 hc 판은 `hcGenerations`에서 찾고(목록이 없는 옛 버전은 "herdr-core를 모르는 버전"으로 막음), herdr 판은 `herdrProtocols`(없으면 `protocols`)에서 찾는다. 업데이터는 `adapter.backend`가 hc면 `terminal: 'hc'`를 넘긴다. 확인 문구의 "herdr의 세션은"을 "세션은"으로.
- 시험: `backend/test/p123.test.mjs` 3개(진짜 `update-verify.mjs` 출력, verifyRoot의 두 판, 업데이터가 hc를 넘김). 백엔드 813, 앱 481.

## 보고

- v0.1.7-dev.1로 낸다. 사용자의 판(dev.6, 옛 업데이터)은 protocol 1을 넘기고, v0.1.7-dev.1의 미리 보기 출력 `protocols`에 1이 있어 통과한다.
- 정식 채널의 v0.1.6 hc 판도 다음 정식 버전(이 고침이 든 것)으로는 같은 까닭으로 올라온다. v0.1.6 → v0.1.6 사이에 다른 정식 버전이 없으므로 정식 v0.1.7을 낼 때 함께 풀린다.
