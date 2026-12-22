# 기능 B4: 음성 입력
관할: 음성, 음성 입력, 음성 다듬기, `backend/src/voice.mjs`, `backend/src/voice-engine.mjs`, `backend/src/voice-engine.py`, `backend/src/voice-install.mjs`, `app/src/renderer/VoiceSettings.jsx`, `app/src/renderer/lib/voice-engine-view.js`, `backend/src/voice-fix.mjs`, `backend/src/texts/voice-fix.mjs`, `app/src/renderer/lib/voice-fix.js`, `app/src/renderer/Voice.jsx`, `app/src/renderer/lib/voice-text.js`, `app/src/main/media-permission.mjs`

## 지금 기준

- **B4 음성 입력.** 명령줄·휴대폰의 음성 단추로 받는다(말 걸기는 [feature-send](feature-send.md) B1). 음성은 판 PC의 로컬 엔진(`voice-engine.py`, 백엔드가 stdio로 띄우는 sidecar, `voice-engine.mjs`)이 말 구간을 나눠 전사한다: 방법 `voice.start`·`voice.stop`·`voice.warm`, 이벤트 `voice.text`(미리보기는 interim, 확정은 final)·`voice.end`·`voice.state`. 엔진이 없으면 `voice_no_engine`이고 설치·지우기는 `voice-install.mjs`(설정 › 음성, 이 PC 창만)다. 녹음 중 보내기는 마지막 확정을 받았을 때만 보낸다. 옛 `SONIOX_API_KEY`는 읽지 않고 터미널 env에서 계속 뺀다(`proc-env.mjs`). 설정 `voiceFix`(기본 끔, 이 PC 창만 바꿈)를 켜면 확정 글마다 Claude Haiku(`voice-fix.mjs`, `ANTHROPIC_API_KEY`, 생각 끔, 3.5초 상한)가 다듬은 글을 `voice.fix {id, seq, from, to}`로 보내고, 창은 그 토막이 손대지 않은 그대로일 때만 바꾸고 알림에 되돌리기를 둔다(`lib/voice-fix.js`). 지킴이 `fixGuard`는 영문·숫자가 든 고침과 띄어쓰기·문장부호만 받고 한글 문장 고침은 원문으로 둔다. 문맥은 이름만 싣는다: 설정 `voiceTerms`(맞는 이름, 맨 앞), 받는 세션 이름·워크스페이스·폴더·최근 지시·답에서 뽑은 용어, 그리고 판 어휘(`boardVocab`: 하네스 종류와 긴 이름·런처·Claude 계열과 최신 모델)와 다른 워크스페이스·세션 이름(워크스페이스 먼저, 합쳐 8개)을 묶은 "참고 이름" 한 줄이다(자리 우선순위 맞는 이름 > 판 어휘 > 받는 세션 > 다른 세션, 1400자, 30초 캐시). 판 어휘를 앞줄에 따로 두면 목록 밖 흔한 용어 고침이 줄어 뒤 한 줄로 둔다. 호출 토큰은 meta `voiceFix.usage`에 달마다(3달) 모아 설정 › 음성에 이번 달·지난달 추정 금액(`sdk-cost.mjs` 가격표)을 보인다. 보내기로 멈출 때만 다듬기를 2.5초 기다리고, 다른 멈춤은 곧바로 끝낸 뒤 10초 안에 온 다듬기를 받는다.

- 엔진 시작이 실패하면(실행 파일 없음 등) `voice.start`는 `engine_exit`로 실패하고 다음 시작은 새로 띄운다. 시작은 클라이언트마다 하나씩이고 나중 것이 앞 것을 끝낸다. 시작·불러오는 동안은 쉼 내리기를 세지 않고, 엔진이 끝나면 멈춤 강제 종료 타이머를 지운다 [`backend/test/voice-audit.test.mjs`].

## 불변식과 함정

- feature-send에서 나눌 때 문장을 옮기지 않아, 불변식·함정은 위 `지금 기준` 안에 원문 순서대로 있다.

## 원문 입구

- 코드: 관할 줄의 경로와 본문의 백틱 경로.
- 시험: `backend/test/p165.test.mjs`
