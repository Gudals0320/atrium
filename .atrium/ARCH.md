# Atrium 설계

지금의 구조를 적는다. 터미널은 herdr-core(hc) 하나다. 터미널 상태(`idle`, `working`, `blocked`, `done`)는 hc 어댑터가 판에 주는 낱말이다(`backend/src/hc/model.mjs`). 코드 주석의 옛 호출 이름(`agent.start`, `pane.read` 등)은 지금 어댑터의 `startAgent`, `readScreen` 등이다(`backend/src/hc/adapter.mjs`). 코드 주석이 절·기능 번호(A1, H5 등)를 가리키므로, 번호를 바꾸면 주석도 같이 고친다.

## 1. 프로세스 구조

```
[Electron 창: React, @xyflow/react, xterm.js] ─┬─ WebSocket (127.0.0.1, 토큰)
[시험용 CLI: atrium]                           ─┘       │
                                                        ▼
               [Atrium 백엔드: Node 22+]
                ├─ 터미널 어댑터(hc): 이름 있는 파이프 JSON-RPC(요청마다 연결) + 구독
                ├─ 화면 중계: 가까이 보이는 노드마다 hc attach 스트림(프레임 모드)
                ├─ hook 앞문(worker, HTTP POST·/health) ← 각 claude의 http hook, 그 밖의 연결은 주 스레드 안쪽 서버로
                ├─ 대화 기록 읽기(~/.claude/projects/*.jsonl)
                └─ SQLite(판 배치, 봤음, 메모, 전달 기록)
                                │
                                ▼
               [터미널 서버 herdr-core(hc): 이름 있는 세션 `atrium`]
                └─ 작업 공간 × N ─ 패널 ─ claude(또는 다른 종류, 셸)
```

**나누는 이유**

1. 창이나 백엔드가 꺼져도 세션은 터미널 서버에서 계속 돈다.
2. 터미널 서버는 터미널 소유와 세션 유지를 맡고, 코어를 다시 띄워도 프로그램이 산다. 서버가 꺼져 잃은 세션은 판이 같은 대화로 되살린다(J1).
3. 판 API(6절)는 터미널 백엔드를 숨기고 호출을 어댑터 안에만 둔다.

## 주제 라우팅

4~7절(기능·백엔드 모듈·API·화면 구조)과 1절의 세부는 문장을 바꾸지 않고 아래 주제 파일로 옮겼다. 작업 대상의 관할 칸이나 `atrium know --for <경로|주제어>`로 읽을 파일을 고른다.

| 주제 | 파일 | 관할 |
|---|---|---|
| 지식 체계(정본·찾기·공개 경계) | [topics/knowledge.md](topics/knowledge.md) | 정본, 작업 지식 찾기, 공개 경계, `backend/src/know-*.mjs`, `.atrium/**` |
| 문서 점검(atrium docs·BRIEF 밀림·관할 정본 줄) | [topics/knowledge-check.md](topics/knowledge-check.md) | 문서 점검, BRIEF 밀림, 관할 정본 줄, `backend/src/doc-check.mjs`, `backend/src/doc-drift.mjs`, `backend/src/doc-watch.mjs` |
| 프로세스 구조: 터미널 서버·원격 기계·설정 값·백엔드 수명 | [topics/process-terminal.md](topics/process-terminal.md) | 터미널 서버, hc, 원격 기계, 설정 값, 데이터 폴더, 포트, 앱 ID, 백엔드 수명, 업데이트, `backend/src/hc/**`, `backend/src/update*.mjs` |
| 프로세스 구조: 원격 웹과 휴대폰 | [topics/process-remote.md](topics/process-remote.md) | 원격, tailscale, 휴대폰, 웹 푸시, 서비스 워커, 원격 웹, `backend/src/web*.mjs`, `app/src/renderer/mobile*`, `app/src/renderer/mterm.*`, `app/src/renderer/Phone*.jsx`, `app/src/renderer/lib/phone*.js`, `app/src/renderer/assets/pwa/**`, `app/src/renderer/lib/touch-*.js` |
| 프로세스 구조: 휴대폰 전용 페이지 | [topics/process-phone.md](topics/process-phone.md) | 휴대폰, 휴대폰 페이지, `app/src/renderer/MobileApp.jsx`, `backend/src/phone.mjs` |
| 통신 속도와 세션 상태 모델 | [topics/state.md](topics/state.md) | 세션 상태, 상태 모델, hook, 통신, unseen, quiet, 추정 표시, `backend/src/hook-front*.mjs` |
| 기능 A: 알아차리기(A1~A5) | [topics/feature-notice.md](topics/feature-notice.md) | 알아차리기, 응답 필요, 하위 질문 |
| 기능 A6: 할 일 목록과 결정 카드 | [topics/feature-notice-todo.md](topics/feature-notice-todo.md) | 결정 카드, 할 일, 정리 봇, 대화에서 보기 |
| 기능 B: 말 걸기와 시작하기 | [topics/feature-send.md](topics/feature-send.md) | 전달, 말 걸기, 새 세션 시작 |
| 기능 B: 대기열·스티어링·전달 막힘 | [topics/feature-send-queue.md](topics/feature-send-queue.md) | 대기열, 스티어링, 답장 스티어링, 전달 막힘, `backend/src/queue-notice.mjs` |
| 기능 B4: 음성 입력 | [topics/feature-voice.md](topics/feature-voice.md) | 음성, 음성 입력, 음성 다듬기, `backend/src/voice*.mjs`, `app/src/renderer/Voice.jsx` |
| 기능 C·D·E·G: 복구, 자원과 안전, 다시 들어가기, 워크스페이스와 일반 셸 | [topics/feature-recovery.md](topics/feature-recovery.md) | 복구, 재시작, 자원, 잠재우기, 끄기, 손댄 시각, 워크스페이스, 일반 셸, `backend/src/ws-*.mjs`, `backend/src/workspace*.mjs` |
| 기능 F: 세션끼리 연결(F1·F3·F4) | [topics/feature-links.md](topics/feature-links.md) | 세션끼리 연결, 플러그인, 일 시키기, 판에 올리기, 워크트리, `app/src/renderer/lib/link-*.js` |
| 기능 F: 호출자(F6) | [topics/feature-launchers-callers.md](topics/feature-launchers-callers.md) | 호출자, 런처, SDK 세션, 키 보관함 |
| 기능 F6: 구독·토큰 사용량과 SDK 금액 | [topics/feature-usage.md](topics/feature-usage.md) | 구독 사용량, 토큰 사용량, SDK 금액, `backend/src/token-usage-*.mjs` |
| 기능 F: 다른 종류(F5) | [topics/feature-launchers-kinds.md](topics/feature-launchers-kinds.md) | 다른 종류, omo, AGY, dsh, Hermes, pi |
| 기능 H·I: 단일 캔버스와 관계 표현, 그 밖의 기능 | [topics/feature-canvas.md](topics/feature-canvas.md) | 캔버스, 영역, 오버뷰, 붙여 묶기, 크기와 정리, @all, 출력 보기, Thread, 메모, 칸반, 예약, 설정, 트레이, `app/src/renderer/Sched*.jsx` |
| 기능 I6: 내 대화 | [topics/feature-my-talks.md](topics/feature-my-talks.md) | 내 대화(★ 세션), 상태·작업 완료, `app/src/renderer/lib/my-talks.js` |
| 기능 I6: 내 대화 화면 | [topics/feature-my-talks-ui.md](topics/feature-my-talks-ui.md) | 대화 칸, 타일, 올가미, 넓게 보기, `app/src/renderer/MyTalks.jsx`, `app/src/renderer/MobileTalks.jsx` |
| 기능 I6: 내 대화의 하위 | [topics/feature-my-talks-crew.md](topics/feature-my-talks-crew.md) | 하위 줄(일하는 하위 세션), 손님 칸, 휴대폰의 하위 쪽, `app/src/renderer/lib/crew-strip.js`, `app/src/renderer/lib/talk-guests.js` |
| 기능 J: 세션 되찾기와 사이드바 | [topics/feature-recall.md](topics/feature-recall.md) | 되찾기, 되살리기, 닫힌 세션, 판 밖 대화, 사이드바, 대화 노드, missed, 데스크톱 앱 가져오기, 옛 판 옮기기, `backend/src/herdr-migrate/**` |
| 기능 K: 가지 펼치기(K1·K2·K5·K7) | [topics/feature-branch.md](topics/feature-branch.md) | 가지 펼치기, 하위 세션, atrium child, 일 관계, done, 일 단위 |
| 기능 K: 모더레이터와 묶음 브랜치 | [topics/feature-branch-bundle.md](topics/feature-branch-bundle.md) | 모더레이터, 묶음 브랜치, `backend/src/bundle.mjs` |
| 기능 K6: 착지 | [topics/feature-branch-land.md](topics/feature-branch-land.md) | 착지, atrium land, 합치기, 착지 맡기기, 병합 봇(걷음), merger, `backend/src/land-plan.mjs` |
| 기능 K6: 워크트리 정리·슬롯 | [topics/feature-branch-wt.md](topics/feature-branch-wt.md) | 워크트리 정리, 주인 없는 워크트리, 슬롯, `backend/src/wt-*.mjs` |
| 기능 K: 자체 오케스트레이션·레인·명령 허용·know·나무 모양(K8~K12·K3·K4) | [topics/feature-branch-lanes.md](topics/feature-branch-lanes.md) | 자체 오케스트레이션, 목표 레인, atrium 명령 허용, 새 명령 알림, 작업 지식 찾기, know, 끄기, 나무 모양, `backend/src/plan*.mjs`, `backend/src/lane-guide*`, `backend/src/texts/plan*.mjs` |
| 백엔드 모듈 | [topics/modules.md](topics/modules.md) | 백엔드 모듈, 모듈 표, `scripts/**`, `backend/src/store-*.mjs` |
| 백엔드 모듈: 읽기 화면·기록 | [topics/modules-read.md](topics/modules-read.md) | 읽기 화면 자료, 대화 기록, 되돌리기, `backend/src/read-*.mjs`, `backend/src/take-back.mjs` |
| API: 세션과 전달, 캔버스와 워크스페이스 | [topics/api-sessions.md](topics/api-sessions.md) | 판 API, session.*, board.*, workspace.*, launcher.*, dock.* |
| API: 바깥 입구 | [topics/api-entry.md](topics/api-entry.md) | 바깥 입구, /entry, 입구 토큰, 바깥 프로그램 |
| API: 그 밖의 기능, 조회, 구독과 스트림 | [topics/api-other.md](topics/api-other.md) | 판 API, memo.*, schedule.*, know.query, convo.*, branch, 조회, events.subscribe, 구독 |
| 화면 구조 | [topics/ui.md](topics/ui.md) | 화면 구조, 캔버스 요소, 세션 노드 얼굴, 요약, 틀, `app/src/main/**`, `app/src/renderer/*.css`, `app/src/renderer/term-*.js`, `app/src/renderer/locales/**`, `app/src/renderer/lib/term-*.js` |
| 화면 구조: 읽기 화면·마크다운 | [topics/ui-read.md](topics/ui-read.md) | 읽기 화면, 마크다운, 넓게 보기 모달, `app/src/renderer/ReadView.jsx`, `app/src/renderer/Markdown.jsx` |
| 화면 구조: 터미널 얼굴 | [topics/ui-terminal.md](topics/ui-terminal.md) | 터미널, 터미널 링크, 복사, `app/src/renderer/TerminalView.jsx`, `app/src/renderer/term-links.js` |
| 화면 구조: 도는 일 | [topics/ui-run-block.md](topics/ui-run-block.md) | 도는 일 덩어리(서브에이전트·백그라운드 셸·모더레이터·워커), 지금 줄, `app/src/renderer/RunBlock.jsx`, `backend/src/bg-tasks.mjs` |