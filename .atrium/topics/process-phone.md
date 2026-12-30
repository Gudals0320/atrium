# 프로세스 구조: 휴대폰 전용 페이지
관할: 휴대폰, 휴대폰 페이지, `app/src/renderer/lib/mobile.js`, `app/src/renderer/MobileApp.jsx`, `app/src/renderer/mobile.css`, `app/src/renderer/MobileSession.jsx`, `app/src/renderer/Phone.jsx`, `backend/src/phone.mjs`, `app/src/renderer/crash-watch.js`, `app/src/renderer/lib/crumbs.js`, `app/src/renderer/lib/phone-telemetry.js`, `backend/src/phone-errors.mjs`, `app/src/renderer/Phone*.jsx`, `app/src/renderer/lib/phone*.js`, `app/src/renderer/mobile*`, `app/src/renderer/mterm.*`, `app/src/renderer/lib/touch-*.js`, `app/src/renderer/lib/mobile-deliveries.js`, `app/src/renderer/photo-store.js`

## 지금 기준

원격 연결·짝 맺기·터미널 나눔·웹 푸시는 [process-remote](process-remote.md)다.

- 휴대폰은 전용 페이지로 연다. `boot.js`가 휴대폰이면 `mobile.js`(`MobileApp.jsx`, `mobile.css`), 아니면 판 화면 묶음을 읽는다. 아래 탭은 홈, 세션, 내 대화다. 홈·세션 목록 카드의 말은 `lib/session-face.js` faceFacts가 정한다. 내 대화 탭(`MobileTalks.jsx`)은 [feature-my-talks](feature-my-talks.md)가 정본이다. 세션 화면(`MobileSession.jsx`)은 살아 있는 터미널이 기본이고, 머리줄 "읽기 | 터미널"로 읽기 화면([ui](ui.md) 7.2)을 고르면 그 선택이 PC의 `cardFace`와 따로 기기마다 남는다. 읽기에서는 터미널을 붙이지 않고 키 줄·바로 치기가 없으며, 노란 줄을 누르면 질문 카드가 열리고 "터미널에서 답하기"는 그 세션만 질문이 풀릴 때까지 터미널로 연다. 폭 560px 이하에서는 ★·알림 단추가 이름 패널에 있다. 읽기의 상태 칸은 늘 한 줄(권한 방식, 맥락, 모르면 폴더)이고 누르면 나머지가 위로 펼쳐지며 기억하지 않는다. 할 일 단추는 상태 칸·노란 줄 위에 뜬다. 예약은 어느 얼굴이든 이름 패널에 있고, 머리줄 이름 옆에는 작은 시계만(늦음·실패는 색, `headMark`) 남는다. 머리줄 키보드 단추가 바로 치기, 키 줄은 `session.keys`다. 판 store 모듈은 공용 부품(토스트·예약·사용량·음성·대화에서 보기·푸시) 때문에 함께 읽히지만 판 자료(board.get·전달 목록·레인)는 받지 않는다(phone 구독이면 `$open`이 바로 돌아간다). 높이는 `lib/mobile.js` pageBox다. 옛 `Phone.jsx`는 판 화면 묶음을 연 웹이 손가락 포인터이고 짧은 변이 430px 이하일 때만 나온다(데스크톱 창은 아니다. 태블릿 창을 휴대폰 폭으로 좁힌 때가 그 길이다). 태블릿부터 판 화면이다. SDK 세션의 세션 화면은 늘 읽기 화면과 입력 줄이다. 휴대폰 줄(`rowOf`)의 `orch`로 스티어링 단추도 판 창과 같은 `steerBlock`을 본다. phone.cards의 카드(`backend/src/phone.mjs` cardOf)는 명령이 있으면 `cmds`(판 상한 그대로)를 싣는다. 휴대폰 줄은 내 채널인 세션만 `channel: true`와 내 대화에 드는 칸(시킨 일, 마지막 답 앞부분, 하는 일, 작업 완료의 때 `doneAt`, 이어 갈 까닭 `hold`)을 싣는다. ★는 세션 목록의 별, 이름 패널, 내 대화의 더하기에서 켜고 끈다.
- 휴대폰 페이지는 `events.subscribe` 대신 `phone.subscribe {since, boot}`(`phone.mjs`)로 붙는다. 다시 붙을 때는 since 뒤에 바뀐 줄만 받고, 판 이벤트 대신 `phoneRoute`가 고른 것(`phone.*`, 연 세션의 전달·예약, 사용량, 업데이트, 기기, 터미널 서버)만 받는다. 세션 화면은 터미널이 있으면 `phone.session {brief}`, SDK·잠든·끝난 세션이면 마지막 답까지다(`phone.history`는 부르는 화면이 없다). `{peek}`은 연 세션을 바꾸지 않고 읽기만 한다, 대기 줄은 `phone.session` 답(그 세션 활성 목록 전부)으로 바꾸되 요청 뒤 온 이벤트는 두며 끝난 글은 60초·30개까지 보인다(`lib/mobile-deliveries.js`). 연 세션의 delivery 이벤트에 글이 없으면 판이 저장 글(앞 120자)을 싣는다(`phoneRoute`). 취소 단추는 판이 싣는 `cancellable`일 때만이다. 원격 받기를 끄면 어느 화면이든 바로 덮개를 씌운다. 셸 입력은 `phone.type`, 새 세션 시트는 `phone.spawnInfo`다. 휴대폰 묶음은 `styles.css`를 읽지 않으므로 판과 같이 쓰는 부품(음성 단추·녹음 알약)의 모양은 `mobile.css`에 따로 둔다(P391). 휴대폰 음성은 PC와 같은 판 연결로 소리를 보내고 전사는 판 PC의 로컬 엔진이 한다(휴대폰은 엔진·다듬기 상태를 보고 맞는 이름 칸만 바꾸며, 설치·지우기와 다듬기 켜고 끄기는 PC 창만). 휴대폰 세션 입력칸은 세션 칸에 남은 높이(터미널 최소를 남긴 것)까지만 자라고 그 뒤는 안에서 스크롤한다(`lib/mobile.js` taRoom, P402). 구독 사용량은 `phone.subscribe`의 `usage`와 `usage.updated`로 받는다(P414).
- 연 지 15초 안에, 가려지지 않은 채 죽은 페이지의 다음 열기만 가볍게 연다(가벼운 열기가 30분 이어지면 한 번 보통으로. `crash-watch.js`, `lib/crumbs.js` bootDecide, `lib/mobile.js`): 저장한 탭 대신 홈으로, history의 세션 화면은 되살리지 않는다(알림의 `?open=`은 연다). [`app/test/phone-sync-lib.test.mjs`] 손가락 웹은 WebGL 없이 제한된 터미널만 쓴다.
- 휴대폰의 이상 동작(화면 오류, 실패한 판 API, 보내기 실패, 끊김, 메서드별 받은 크기)은 `lib/phone-telemetry.js`가 묶어 `web.telemetry`로 보내 원격 기록의 `tele` 줄이 되고, 일이 분명히 잘못되면 그때 상황(화면, 세션, 단계, 연결, 부팅 판단)도 남긴다. `atrium remote errors`(`phone-errors.mjs`)가 종류별과 기기·화면별 잘림을 보이고, 새 종류면 PC 창에 토스트 한 줄이다.

- 사진·파일: 입력 줄의 클립 단추로 여러 개를 섞어 보낸다(`PhonePhotos.jsx`, `photo-store.js`, `lib/phone-photos.js`). 사진(머리 바이트로 가린다)만 줄이거나 JPEG로 바꾸고 그 밖의 파일은 고른 그대로 기존 `/web/upload`로 올려, 글 뒤에 PC 경로를 붙인다. 이름은 판이 고친다(`uploads.mjs` safeUploadName: `&`·`'`·`[ ]`는 `_`, 맨 앞 점은 빠진다). iPhone의 고르기 창에는 accept를 주지 않는다: 주면 iOS가 목록에 없는 파일을 흐리게 막고, 안 주면 HEIC 원본이 올 수 있어 `preparePhoto`가 바꾼다(실제 iPhone에서 사진 보관함과 파일 선택이 됨). 고르는 동안과 덜 올린 동안은 페이지 새로 읽기를 미룬다(`holdReload`). 원격 기계 세션과 셸은 막고 까닭을 말한다 [`app/test/e2e/photo-phone.mjs`].
- 휴대폰에는 풍선 도움말이 없으므로 줄인 내용 글은 눌러서 온 글을 볼 수 있어야 한다(`PhoneFold.jsx` Fold: 대기 글·예약, 세션 이름을 누르면 전체 이름과 마지막 답). 질문의 보기는 단추에 줄을 바꿔 다 보인다(`PhoneAsk.jsx`). 줄 목록에는 짧은 글만 싣고 온 글은 부를 때만 받는다(`phone.delivery`, `phone.session {peek}`, `schedule.get`). 고친 대기 글은 `textAt`이 바뀌어 다시 받는다. 터미널 안의 `…`는 에이전트가 줄인 것이다: 휴대폰이 세션을 열면 터미널이 그 폭(390px에서 약 56칸)이 되어 더 일찍 줄고, 그동안 PC에서도 그렇다. 접힌 명령 결과는 펼친 키 줄의 `Ctrl O`로 본다(`session.keys`의 ctrl 조합은 Ctrl+C와 이것뿐).

## 불변식과 함정

- process-remote에서 나눌 때 문장을 옮기지 않아, 불변식·함정은 위 `지금 기준` 안에 원문 순서대로 있다.

## 원문 입구

- 코드: 관할 줄의 경로와 본문의 백틱 경로.
- 단위: P391, P402, P414
- 옛 작업 기록(대표): `.atrium/private/log/p402-phone-landscape-cut.md`, `.atrium/private/log/p391-phone-voice-buttons.md`, `.atrium/private/log/p355-phone-terminal-keys.md`, `.atrium/private/log/p356-phone-map-unify.md`, `.atrium/private/log/p84-phone-crash.md`
