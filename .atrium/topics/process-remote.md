# 프로세스 구조: 원격 웹과 휴대폰
관할: 원격, tailscale, 휴대폰, 웹 푸시, 서비스 워커, 원격 웹, `backend/src/remote-ws.mjs`, `backend/src/tailscale.mjs`, `backend/src/relay.mjs`, `backend/src/multiclient.mjs`, `app/src/renderer/boot.js`, `app/src/renderer/lib/mobile.js`, `app/src/renderer/MobileApp.jsx`, `app/src/renderer/mobile.css`, `app/src/renderer/MapCard.jsx`, `app/src/renderer/MobileMap.jsx`, `app/src/renderer/MobileSession.jsx`, `app/src/renderer/Phone.jsx`, `backend/src/phone.mjs`, `app/src/renderer/styles.css`, `app/src/renderer/crash-watch.js`, `app/src/renderer/lib/crumbs.js`, `app/src/renderer/lib/phone-telemetry.js`, `backend/src/phone-errors.mjs`, `app/scripts/css-pick.mjs`, `app/src/renderer/shell-update.js`, `backend/src/web-push.mjs`, `backend/src/push-cycle.mjs`, `app/src/renderer/Phone*.jsx`, `app/src/renderer/lib/phone*.js`, `app/src/renderer/mobile*`, `app/src/renderer/mterm.*`, `app/src/renderer/push.js`, `app/src/renderer/lib/push.js`, `app/src/renderer/sw.js`, `app/src/renderer/lib/sw-rules.js`, `app/src/renderer/lib/pwa.js`, `app/src/renderer/web.js`, `app/src/renderer/Pair.jsx`, `app/src/renderer/Peers.jsx`, `app/src/renderer/RemoteBar.jsx`, `app/src/renderer/WebDevices.jsx`, `app/src/renderer/FolderPicker.jsx`, `app/src/renderer/remote-notice.js`, `app/src/renderer/lib/remote.js`, `app/src/renderer/lib/reconnect.js`, `app/src/renderer/lib/multiclient.js`, `app/src/renderer/lib/devices-tab.js`, `app/src/renderer/lib/passkey.js`, `app/src/renderer/lib/upload.js`, `app/src/renderer/lib/touch-*.js`, `app/src/renderer/full-view.js`, `app/src/renderer/lib/row-fit.js`, `app/src/renderer/lib/shell-reload.js`, `app/src/renderer/assets/pwa/**`, `backend/src/web*.mjs`, `backend/src/passkey.mjs`, `backend/src/peers.mjs`, `backend/src/remote-log.mjs`, `backend/src/frame-batch.mjs`, `backend/src/local-req.mjs`, `backend/src/client.mjs`, `backend/src/keys.mjs`, `app/src/renderer/lib/mobile-map.js`

## 지금 기준

**원격:** 백엔드가 같은 포트로 웹 화면을 내주며 창과 브라우저가 모두 클라이언트다. API 토큰·hook·`/branch/*`는 로컬 전용이다. 바깥 입구 `/entry`도 로컬 전용이고 입구 토큰은 원격 웹을 열지 못한다(api-entry).

- 외부 노출은 `tailscale serve`(HTTPS, tailnet 안, funnel 미사용)만 쓴다. 짝 맺기(PC 코드·허락)는 세션 쿠키(HttpOnly, 짝을 풀 때까지)를 주고, `remotePasskey`(기본 끔)를 켜면 패스키와 짧은 만료가 붙는다. 끊기와 원격 받기 끄기도 세션을 끝낸다.
- 연결 검사는 원격 받기 → Host·Origin → Tailscale 로그인 → 세션 → 기기(`tsNode`) 순이다. 원격 로그와 끊김 코드는 `remote-log.jsonl`에 남기고 PC 창에 알린다(`web*.mjs`, `remote-ws.mjs`, `tailscale.mjs`, `atrium remote`).
- 터미널 화면은 패널당 제어기 하나를 모든 클라이언트에 나눠 주고(원격은 묶어 압축), 크기는 마지막 입력·초점 클라이언트가 정한다(`relay.mjs`, `multiclient.mjs`).
- 휴대폰은 전용 페이지로 연다. `boot.js`가 휴대폰이면 `mobile.js`(`MobileApp.jsx`, `mobile.css`), 아니면 판 화면 묶음을 읽는다. 아래 탭은 홈, 세션, 맵이다. 홈·세션 목록 카드는 판 세션 맵 카드와 같은 말씨(`cardFacts`)다. 맵 탭은 판 세션 맵과 같은 배치(`lineageLayout`)·카드(`MapCard.jsx`)를 늦은 조각 `MobileMap.jsx`로 그리고 보이는 카드만 그린다. 세션 화면(`MobileSession.jsx`)은 어디서 열든 살아 있는 터미널만 보인다. 머리줄 키보드 단추가 바로 치기, 키 줄은 `session.keys`다. 판 store는 들이지 않는다. 높이는 `lib/mobile.js` pageBox다. 옛 `Phone.jsx`는 좁아진 PC 창용이다. 태블릿부터 판 화면이다. SDK 세션의 세션 화면은 터미널·키 줄 대신 마지막 답과 입력 줄이다. 휴대폰 줄(`rowOf`)의 `orch`로 스티어링 단추도 판 창과 같은 `steerBlock`을 본다. phone.cards의 카드(`backend/src/phone.mjs` cardOf)는 명령이 있으면 `cmds`(판 상한 그대로)를 싣는다.
- 휴대폰 페이지는 `events.subscribe` 대신 `phone.subscribe {since, boot}`(`phone.mjs`)로 붙는다. 다시 붙을 때는 since 뒤에 바뀐 줄만 받고, 판 이벤트 대신 `phoneRoute`가 고른 `phone.*`·연 세션의 전달·업데이트만 받는다. 맵 탭은 `phone.map {key}`로 구조를 받는다. 세션 화면은 `phone.session {brief}`·`phone.history`, 셸 입력은 `phone.type`, 새 세션 시트는 `phone.spawnInfo`다. 휴대폰 묶음은 `styles.css`를 읽지 않으므로 판과 같이 쓰는 부품(음성 단추·녹음 알약)의 모양은 `mobile.css`에 따로 둔다(P391). 휴대폰 음성은 PC와 같은 판 연결로 소리를 보내고 전사는 판 PC의 로컬 엔진이 한다(휴대폰은 엔진·다듬기 상태를 보고 맞는 이름 칸만 바꾸며, 설치·지우기와 다듬기 켜고 끄기는 PC 창만). 휴대폰 세션 입력칸은 세션 칸에 남은 높이(터미널 최소를 남긴 것)까지만 자라고 그 뒤는 안에서 스크롤한다(`lib/mobile.js` taRoom, P402). 구독 사용량은 `phone.subscribe`의 `usage`와 `usage.updated`로 받는다(P414).
- 페이지를 잃은 다음 열기는 가볍게 연다(`crash-watch.js`, `lib/crumbs.js` bootDecide). 손가락 웹은 WebGL 없이 제한된 터미널만 쓴다.
- 휴대폰의 이상 동작(화면 오류, 실패한 판 API, 보내기 실패, 끊김, 메서드별 받은 크기)은 `lib/phone-telemetry.js`가 묶어 `web.telemetry`로 보내 원격 기록의 `tele` 줄이 되고, 일이 분명히 잘못되면 그때 상황(화면, 세션, 단계, 연결, 부팅 판단)도 남긴다. `atrium remote errors`(`phone-errors.mjs`)가 종류별과 기기·화면별 잘림을 보이고, 새 종류면 PC 창에 토스트 한 줄이다.
- 창 빌드는 묶음 넷(boot, renderer, mobile, mterm)과 공유 조각(`chunk-<해시>.js`)이고, 휴대폰 맵 CSS는 빌드가 세션 맵 선택자만 골라 `mobilemap.css`로 만든다(`css-pick.mjs`). 서비스 워커는 껍데기(묶음·조각)만 캐시하고, 껍데기 해시(`__SHELL_BUILD__`, `dist/build.json`)가 `/web/me`의 것과 다르면 원격 웹은 다시 붙거나 다시 보일 때 한 번 다시 불러온다(`shell-update.js`).
- 웹 푸시(`web-push.mjs`)는 알려진 푸시 서비스에만, 보고 있는 기기와 PC 사용 중을 빼고 보낸다. 끝남 알림은 작업 사이클 끝에 보낸다. 판정은 `push-cycle.mjs`다. 하위 알림은 기기 설정 `sub`이고, 부모가 먼저 받는 하위 질문(A1)은 올린 뒤에만 보낸다(`parent-handles`). 보내지 않은 까닭은 `push.decisions`에 남긴다.

## 불변식과 함정

- 이관 때 문장을 옮기지 않아, 이 주제의 불변식·함정은 위 `지금 기준` 안에 원문 순서대로 있다.

## 원문 입구

- 코드: 관할 줄의 경로와 본문의 백틱 경로.
- 단위: P391, P402, P414
- 옛 작업 기록(대표): `.atrium/private/log/p414-claude-plan-fable.md`, `.atrium/private/log/p402-phone-landscape-cut.md`, `.atrium/private/log/p391-phone-voice-buttons.md`, `.atrium/private/log/p355-phone-terminal-keys.md`, `.atrium/private/log/p356-phone-map-unify.md`, `.atrium/private/log/p361-api-balance.md`, `.atrium/private/log/p84-phone-crash.md`, `.atrium/private/log/p407-repeat-schedule-panel.md`
