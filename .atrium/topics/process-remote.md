# 프로세스 구조: 원격 웹과 휴대폰
관할: 원격, tailscale, 휴대폰, 웹 푸시, 서비스 워커, 원격 웹, `backend/src/remote-ws.mjs`, `backend/src/tailscale.mjs`, `backend/src/relay.mjs`, `backend/src/multiclient.mjs`, `app/src/renderer/boot.js`, `app/src/renderer/styles.css`, `app/src/renderer/shell-update.js`, `backend/src/web-push.mjs`, `backend/src/push-cycle.mjs`, `app/src/renderer/push.js`, `app/src/renderer/lib/push.js`, `app/src/renderer/sw.js`, `app/src/renderer/lib/sw-rules.js`, `app/src/renderer/lib/pwa.js`, `app/src/renderer/web.js`, `app/src/renderer/Pair.jsx`, `app/src/renderer/Peers.jsx`, `app/src/renderer/RemoteBar.jsx`, `app/src/renderer/WebDevices.jsx`, `app/src/renderer/FolderPicker.jsx`, `app/src/renderer/DocViewer.jsx`, `app/src/renderer/lib/doc-viewer.js`, `app/src/renderer/remote-notice.js`, `app/src/renderer/lib/remote.js`, `app/src/renderer/lib/reconnect.js`, `app/src/renderer/lib/multiclient.js`, `app/src/renderer/lib/devices-tab.js`, `app/src/renderer/lib/passkey.js`, `app/src/renderer/lib/upload.js`, `app/src/renderer/full-view.js`, `app/src/renderer/lib/shell-reload.js`, `app/src/renderer/assets/pwa/**`, `backend/src/web*.mjs`, `backend/src/passkey.mjs`, `backend/src/peers.mjs`, `backend/src/remote-log.mjs`, `backend/src/frame-batch.mjs`, `backend/src/local-req.mjs`, `backend/src/client.mjs`, `backend/src/keys.mjs`

## 지금 기준

**원격:** 백엔드가 같은 포트로 웹 화면을 내주며 창과 브라우저가 모두 클라이언트다. API 토큰·hook·`/branch/*`는 로컬 전용이다. 바깥 입구 `/entry`도 로컬 전용이고 입구 토큰은 원격 웹을 열지 못한다(api-entry).

- 외부 노출은 `tailscale serve`(HTTPS, tailnet 안, funnel 미사용)만 쓴다. 짝 맺기(PC 코드·허락)는 세션 쿠키(HttpOnly, 짝을 풀 때까지)를 주고, `remotePasskey`(기본 끔)를 켜면 패스키와 짧은 만료가 붙는다. 짝 풀기는 세션을 끝낸다. 끊기와 원격 받기 끄기는 패스키를 켰을 때만 세션을 끝내고, 끈 기본값에서는 연결만 닫아(4402·4403) 같은 쿠키로 다시 붙는다(P62). 그 기기를 계속 막으려면 짝을 푼다 [`backend/test/p62.test.mjs`].
- 연결 검사는 원격 받기 → Host·Origin → Tailscale 로그인 → 세션 → 기기(`tsNode`) 순이다. `tailscale.mjs` `settleHosts()`는 같은 로그인(`!loginLost`) 중 호스트·포트가 교체되면 새 호스트를 1회차에 즉시 허용하고 사라진 항목만 확인 횟수(3회) 동안 유예해 제거하며(`loginLost` 시에는 보안상 새 호스트를 즉시 허용하지 않음), 원격 로그와 끊김 코드는 `remote-log.jsonl`에 남기고 PC 창에 알린다(`web*.mjs`, `remote-ws.mjs`, `tailscale.mjs`, `atrium remote`).
- 터미널 화면은 패널당 제어기 하나를 모든 클라이언트에 나눠 주고(원격은 묶어 압축), 크기는 마지막 입력·초점 클라이언트가 정한다(휴대폰 키 줄 `session.keys`·셸 보내기 `phone.type`도 그 기기가 터미널을 붙였으면 입력으로 친다, `relay.mjs` noteInput, `multiclient.mjs`. 터미널이 스스로 보내는 답은 입력으로 치지 않는다). 판 구독(`events.subscribe`·`phone.subscribe`)이 실패하면 같은 연결에서 1·2·4·8·15초 뒤 다시 구독하고 그동안 연결 상태는 error다(`app/src/renderer/api.js`).
- 휴대폰 전용 페이지(탭, 세션 화면, `phone.subscribe`, 다시 열기, 이상 동작 기록)는 [process-phone](process-phone.md)이 정본이다.
- 창 빌드는 묶음 넷(boot, renderer, mobile, mterm)과 공유 조각(`chunk-<해시>.js`)이다. 서비스 워커는 껍데기(묶음·조각)만 캐시하고, 껍데기 해시(`__SHELL_BUILD__`, `dist/build.json`)가 `/web/me`의 것과 다르면 원격 웹은 다시 붙거나 다시 보일 때 한 번 다시 불러온다(`shell-update.js`). 휴대폰에서 사진·파일을 고르는 중이거나 덜 올린 것이 있으면 미룬다(`holdReload`). 보내지 않은 글은 휴대폰 입력 칸(`mt.reloadDraft`)과 명령 바(`mt.reloadCmd`, 받는 이·본문)를 따로 두었다 새 화면에서 한 번 되살린다(저절로 넣은 태그뿐인 명령 바 글은 두지 않음) [`app/test/cmd-reload-draft-lib.test.mjs`].
- 웹 푸시(`web-push.mjs`)는 알려진 푸시 서비스에만, 보고 있는 기기와 PC 사용 중을 빼고 보낸다. 끝남 알림은 작업 사이클 끝에 보낸다. 판정은 `push-cycle.mjs`다. 하위 알림은 기기 설정 `sub`이고, 부모가 먼저 받는 하위 질문(A1)은 올린 뒤에만 보낸다(`parent-handles`). 보내지 않은 까닭은 `push.decisions`에 남긴다.
- 전달 문서 바로 보기(`web-files.mjs`, `DocViewer.jsx`, `lib/doc-viewer.js`): 원격 웹·휴대폰에서도 `POST /web/file-stat`과 `GET /web/file`로 열린 워크스페이스·로컬 세션·활성 워크트리·업로드 폴더 안의 `md`·`pdf`·`html`·텍스트·이미지 경로를 눌러 바로 본다(`md`·텍스트·이미지는 앱 안 모달 뷰어, `pdf`·`html`은 새 탭이며 iOS 홈 화면 PWA standalone에서는 쿠키 유지를 위해 모달 iframe). HTML 인라인 미리보기(`!download`)는 허용 루트 안의 실제 이미지(`spec.view === 'image'`)를 서버에서 `data:` URI로 인라인 치환해(이미지당 10MB·문서당 30MB 상한, `download=1`은 원본 유지) sandbox 보안을 유지한 채 로컬 이미지를 표시한다. 드라이브 루트·`os.homedir()` 자체·민감 파일(`.env`, 키·인증서, `.git`/`.docker`/`.kube` 등)·루트 밖(UNC·Windows 8.3 `realpathSync.native`·심볼릭 링크 탈출 포함)은 차단하고, 모든 인라인 응답에 CSP를 강제한다(HTML은 `sandbox allow-scripts allow-forms allow-popups`, SVG·XML은 `sandbox`, PDF는 `default-src 'none'; object-src 'self'`, 그 외 `default-src 'none'; sandbox`) [`backend/test/web-files.test.mjs`, `app/test/doc-viewer-lib.test.mjs`].

## 불변식과 함정

- 이관 때 문장을 옮기지 않아, 이 주제의 불변식·함정은 위 `지금 기준` 안에 원문 순서대로 있다.

## 원문 입구

- 코드: 관할 줄의 경로와 본문의 백틱 경로.
- 단위: P391, P402, P414
- 옛 작업 기록(대표): `.atrium/private/log/p414-claude-plan-fable.md`, `.atrium/private/log/p402-phone-landscape-cut.md`, `.atrium/private/log/p391-phone-voice-buttons.md`, `.atrium/private/log/p355-phone-terminal-keys.md`, `.atrium/private/log/p356-phone-map-unify.md`, `.atrium/private/log/p361-api-balance.md`, `.atrium/private/log/p84-phone-crash.md`, `.atrium/private/log/p407-repeat-schedule-panel.md`
