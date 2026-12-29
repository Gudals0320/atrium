# 기능 B4: 음성 입력
관할: 음성, 음성 입력, 음성 다듬기, `backend/src/voice.mjs`, `backend/src/voice-engine.mjs`, `backend/src/voice-hub.mjs`, `backend/src/voice-engine.py`, `backend/src/voice-install.mjs`, `app/src/renderer/VoiceSettings.jsx`, `app/src/renderer/lib/voice-engine-view.js`, `backend/src/voice-fix.mjs`, `backend/src/texts/voice-fix.mjs`, `app/src/renderer/lib/voice-fix.js`, `app/src/renderer/Voice.jsx`, `app/src/renderer/lib/voice-text.js`, `app/src/main/media-permission.mjs`

## 지금 기준

- **B4 음성 입력.** 명령줄·휴대폰의 음성 단추로 받는다(말 걸기는 [feature-send](feature-send.md) B1). 음성은 판 PC에서 말 구간을 나눠 전사한다. 설정 `voiceServer`가 `own`(기본)이면 판 전용 엔진(`voice-engine.py`, 백엔드가 stdio로 띄우는 sidecar, `voice-engine.mjs`), `shared`면 이 PC의 공용 음성 서버(아래)다: 방법 `voice.start`·`voice.stop`·`voice.warm`, 이벤트 `voice.text`(미리보기는 interim, 확정은 final)·`voice.end`·`voice.state`. 판 전용 엔진이 없으면 `voice_no_engine`이고 설치·지우기는 `voice-install.mjs`(설정 › 음성, 이 PC 창만)다. 녹음 중 Enter·Ctrl+Enter(지금 보내기)·보내기 단추는 녹음을 닫고 마지막 확정을 받는 대로 보내고, 못 받으면 초안을 두고 까닭을 말한다. PC(내 대화, 명령줄)는 마이크를 누르면 그 입력칸에 초점을 주고, 초점이 글 칸·터미널·대화상자·메뉴가 아닌 곳에 있어도 Enter가 녹음 중인 칸을 보낸다(`voice-text.js`의 `enterFree`). 누른 때부터 나갈 때까지 입력칸에 "보내는 중"이 보인다. 옛 `SONIOX_API_KEY`는 읽지 않고 터미널 env에서 계속 뺀다(`proc-env.mjs`). 설정 `voiceFix`(기본 끔, 이 PC 창만 바꿈)를 켜면 확정 글마다 Claude Haiku(`voice-fix.mjs`, `ANTHROPIC_API_KEY`, 생각 끔, 3.5초 상한)가 다듬은 글을 `voice.fix {id, seq, from, to}`로 보내고, 창은 그 토막이 손대지 않은 그대로일 때만 바꾸고 알림에 되돌리기를 둔다(`lib/voice-fix.js`). 지킴이 `fixGuard`는 영문·숫자가 든 고침과 띄어쓰기·문장부호만 받고 한글 문장 고침은 원문으로 둔다. 문맥은 이름만 싣는다: 설정 `voiceTerms`(맞는 이름, 맨 앞), 받는 세션 이름·워크스페이스·폴더·최근 지시·답에서 뽑은 용어, 그리고 판 어휘(`boardVocab`: 하네스 종류와 긴 이름·런처·Claude 계열과 최신 모델)와 다른 워크스페이스·세션 이름(워크스페이스 먼저, 합쳐 8개)을 묶은 "참고 이름" 한 줄이다(자리 우선순위 맞는 이름 > 판 어휘 > 받는 세션 > 다른 세션, 1400자, 30초 캐시). 판 어휘를 앞줄에 따로 두면 목록 밖 흔한 용어 고침이 줄어 뒤 한 줄로 둔다. 호출 토큰은 meta `voiceFix.usage`에 달마다(3달) 모아 설정 › 음성에 이번 달·지난달 추정 금액(`sdk-cost.mjs` 가격표)을 보인다. 멈출 때는 다듬기를 기다리지 않는다: 보낸 글은 그때까지 온 것만 넣고 늦은 것은 버리며, 다른 멈춤은 끝난 뒤 10초 안에 온 것도 넣는다.

- 엔진 시작이 실패하면(실행 파일 없음 등) `voice.start`는 `engine_exit`로 실패하고 다음 시작은 새로 띄운다. 시작은 클라이언트마다 하나씩이고 나중 것이 앞 것을 끝낸다. 시작·불러오는 동안은 쉼 내리기를 세지 않고, 엔진이 끝나면 멈춤 강제 종료 타이머를 지운다 [`backend/test/voice-audit.test.mjs`].

- **공용 음성 서버(`voice-hub.mjs`).** 여러 받아쓰기 프로그램이 모델 하나를 같이 쓰게 하는 별개 프로그램 asr-hub에 클라이언트로 붙는다(녹음 하나에 웹소켓 하나, 주소는 127.0.0.1:48710 고정: 서버의 토큰을 다른 곳으로 보내지 않는다). 받아쓰는 곳 줄은 서버가 설치됐거나 이미 골랐을 때만 보인다. `VoiceRouter`가 새 녹음을 지금 설정의 엔진으로 보내고, 열린 녹음은 시작한 엔진에서 끝난다. `shared`로 바꾸면 쉬는 판 전용 엔진을 끄고, 그것이 끝난 뒤에 서버를 부른다(서버는 남은 GPU 메모리로 모델을 고른다). 꺼져 있으면 판이 떼어서 띄우고, 판은 서버를 끄거나 모델을 내리지 않는다. 못 쓰면 `voice_no_hub`·`voice_hub_down`·`hub_no_model`·`hub_memory`로 알리고 판 전용 엔진으로 넘어가지 않는다 [`backend/test/voice-hub.test.mjs`].

## 불변식과 함정

- 창 하나에 녹음은 하나다. 앞 녹음이 마지막 글을 받는 동안 다른 칸에서 시작하면 그 끝을 3초까지 기다렸다 시작한다. 바로 시작하면 앞 녹음이 밀려나 잘린 글이 보내졌다 [`app/test/e2e/voice-enter.mjs`].
- 모델 상태(phase)는 녹음마다 따로다: 서버는 쉬면 모델을 내렸다 다음 녹음에 다시 불러온다. 말 없음 멈춤과 마지막 확정 기다림은 그 녹음이 준비된 때부터 잰다 [`backend/test/voice-hub.test.mjs`].
- 엔진의 끝남은 그 엔진에 열려 있던 녹음만 끝낸다. 끄기를 기다리다 버린 녹음을 엔진에 남기면 쉬어도 모델이 내려가지 않는다 [`backend/test/voice-hub.test.mjs`].
- 자동 모델 고르기는 `nvidia-smi`의 남은 메모리 4.8 GiB부터 2B다. Windows의 `torch.cuda.mem_get_info`는 다른 프로그램이 쓰는 몫을 빼지 않는다(실측 7106 대 1326 MiB) [`backend/src/voice-engine.py`].

- feature-send에서 나눌 때 문장을 옮기지 않아, 불변식·함정은 위 `지금 기준` 안에 원문 순서대로 있다.

## 원문 입구

- 코드: 관할 줄의 경로와 본문의 백틱 경로.
- 시험: `backend/test/p165.test.mjs`, `backend/test/voice-hub.test.mjs`, 창 시험 `app/test/e2e/voice-enter.mjs`(녹음 중 보내기), `app/test/e2e/voice-shared.mjs`(가짜 서버, 개발용 판만 `ATRIUM_VOICE_HUB_PORT`·`ATRIUM_VOICE_HUB_DIR`)
