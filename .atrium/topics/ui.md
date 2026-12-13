# 화면 구조
관할: 화면 구조, 캔버스 요소, 세션 노드 얼굴, 터미널, 요약, 틀, `app/src/renderer/lib/settings-nav.js`, `backend/src/worktrees.mjs`, `backend/src/worktree-areas.mjs`, `app/src/renderer/lib/ws-tabs.js`, `app/src/renderer/lib/bottom.js`, `app/src/renderer/lib/keys.js`, `app/src/renderer/ChatView.jsx`, `app/src/renderer/SdkView.jsx`, `app/src/renderer/lib/sdk-face.js`, `app/src/renderer/lib/faces.js`, `app/src/renderer/lib/term-table.js`, `app/src/renderer/lib/term-select.js`, `app/src/renderer/term-links.js`, `app/src/renderer/lib/links.js`, `app/src/renderer/open-link.js`, `app/src/renderer/lib/paths.js`, `app/src/main/path-open.mjs`, `app/src/renderer/lib/term-fill.js`, `backend/src/input-trace.mjs`, `app/src/renderer/ErrorBoundary.jsx`, `app/src/renderer/lib/term-sharp.js`, `app/src/main/**`, `app/src/renderer/main.jsx`, `app/src/renderer/index.html`, `app/src/renderer/store.js`, `app/src/renderer/Canvas.jsx`, `app/src/renderer/SessionNode.jsx`, `app/src/renderer/TerminalView.jsx`, `app/src/renderer/term-*.js`, `app/src/renderer/lib/term-*.js`, `app/src/renderer/Chrome.jsx`, `app/src/renderer/lib/chrome-inset.js`, `app/src/renderer/lib/icons.jsx`, `app/src/renderer/lib/i18n.js`, `app/src/renderer/locales/**`, `app/src/renderer/*.css`, `app/src/renderer/lib/tokens.js`, `app/src/renderer/lib/kinds.js`, `app/src/renderer/lib/labels.js`, `app/src/renderer/lib/session-name.js`, `backend/src/session-label.mjs`, `app/src/renderer/Rename.jsx`, `app/src/renderer/lib/scale.js`, `app/src/renderer/zoom-var.js`, `app/src/renderer/lib/node-reuse.js`, `app/src/renderer/lib/nav.js`, `app/src/renderer/dialog.js`, `app/src/renderer/lib/dialog.js`, `app/src/renderer/Toast.jsx`, `app/src/renderer/Markdown.jsx`, `app/src/renderer/lib/markdown.js`, `app/src/renderer/perf.js`, `app/src/renderer/perf-trace.js`, `app/src/renderer/lib/perf-summary.js`, `app/src/renderer/lib/work-light.js`, `app/src/renderer/steady.js`, `app/src/renderer/lib/desktop-paste.js`, `app/src/renderer/lib/multi-select.js`

## 지금 기준

### 7. 화면 구조

판은 터미널 패널을 세션 단위로만 쓴다. 설정 창은 왼쪽 묶음 목록(`lib/settings-nav.js`)과 설정 찾기, 오른쪽 설정 줄(이름·컨트롤·풀이)이다. 연결 묶음의 바깥 입구 쪽과 세션 카드 머리의 `⇄ 입구 이름` 표식은 api-entry가 정본이다.

### 7.1 캔버스 위의 요소

| 요소 | 내용 |
|---|---|
| 세션 노드 | 머리줄(이름, 상태, 기다린 시간, 부모·역할, 워크트리)과 본문(7.2). 사람이 고른 "내 채널" 세션은 머리줄 이름 바로 옆에 작은 ★(`--channel-star`), 틀·요약·잠든 얼굴은 줄 왼쪽에 이름과 같은 em 크기의 인라인 ★다. 터미널이 아닌 얼굴(틀·요약·middle·잠듦)에는 박스 왼쪽 가장자리 안쪽 금색 띠(화면 3px 이상)와 왼쪽에서 번지는 은은한 금빛을 더한다(L5, 2026-12-13 사용자가 목업 다섯 가운데 고름). 몸통 칸 `.mt-chan-fx`와 머리줄의 배경 그림으로만 그려 선택·작업·기다림 둘레(box-shadow·outline·테두리)는 그대로다. 띠 굵기는 `--inv`가 2의 거듭제곱 띠 값(1/배율의 0.71~1.41배)이라 4.25px × `--inv`다. 떠 있는 이름표·사이드바 묶음은 없다 [`app/test/my-channel-lib.test.mjs`, `app/test/e2e/my-channel.mjs`, `app/test/e2e/my-channel-l5.mjs`] |
| 응답 필요 | 노랑 테두리·알약, 기다린 시간, 작은 얼굴의 노드 위 말풍선. 누르면 터미널로 이동 |
| 연결선 | 역할(파란 실선), 띄움(주황 실선), 알아챈 지시(주황 점선), 같은 저장소 워크트리(회색 점선). 선 위 글은 역할·마지막 지시·받는 쪽 상태이고, 누르면 오간 기록과 끊기가 뜬다. 손잡이를 끌어 다른 노드에 놓으면 역할을 묻는다 |
| 워크스페이스 영역 | 배경·이름표(끌기 이동). 살아 있는 워크트리는 리포 안 노란 상자며 겹치면 되돌림(`worktree_areas`, `worktrees.mjs`, `worktree-areas.mjs`). 걷은 병합 봇의 `.atrium/merge/*`는 그리지 않고, 판이 못 지운 주인 없는 워크트리는 이름표에 "주인 없음"과 점선 테두리(K6) |
| 붙여 묶기 덩어리 | 분할 나무 노드 묶음(H5). `Ctrl`+끌기 놓일 자리 표시 |
| 고정 요소 | 위 알약(H2. 탭 감싸기·넘침 +n `lib/ws-tabs.js` `fitTabs`, 계단 배경 `stairPath`), 왼쪽 도구 레일(선택·잇기·호출자·메모·칸반·전체 보기), 오른쪽 레일(사이드바·미션 맵·루프·보관함·설정), 평소 숨는 아래 칩 줄·명령 바(`lib/bottom.js`), 줌 알약, 고르면 크기 막대. 고른 노드가 없으면 Space를 길게 누를 때 전체 보기로 바꾸고 떼어도 머문다(`lib/keys.js spaceHoldReady·spaceHoldStep`). 판을 받기 전에는 처음 화면이 덮는다 |
| 출력 보기, Thread, 미션 맵 | 오른쪽 떠 있는 창, 명령 바 위 대화 기록, 캔버스 덮개 지시 그래프(I6) |
| 여러 개 고르기 | Ctrl·Shift+누르기로 더하고 빼며 화면은 그대로다. 상자는 Shift+끌기와 Ctrl+빈 판(영역 바탕 포함) 끌기다. Ctrl은 세션·메모 노드 위에서 상자를 시작하지 않는다(xyflow가 노드 위 누르기를 상자로 삼켜 붙여 묶기·터미널 Ctrl+누르기 링크를 깨므로 nokey를 단다, `lib/multi-select.js` `ctrlNoBox`). 고르면 위쪽 막대(`Search.jsx` SelectionBar)에 이름·크기·배치·보관·삭제·선택 해제가 있다 |
| 사이드바 | 왼쪽, 평소 닫힘, 폭 조절(J5). 캔버스 자리·배율 유지 |

### 7.2 세션 노드의 세 얼굴

노드가 화면에서 차지하는 너비와 배율로 본문을 바꾼다(`tierFor`). 세션 노드는 터미널·요약·틀 세 단계이고, 메모·칸반·대화 노드는 가까이·중간·멀리로 바뀐다. 대화 보기(`ChatView.jsx`)는 세션 노드의 중간 얼굴이고, 웹이 가볍게 열 때는 가까이 얼굴에서도 터미널 대신 보인다. 판 글자는 판 단위 고정 크기이고, 아주 작은 배율에서는 모든 세션 노드가 틀 얼굴이 되고 이름표는 큰 고정 이름으로 바뀐다. SDK 세션의 가까이 얼굴은 터미널 대신 `SdkView.jsx`다(`lib/sdk-face.js`). 중간 얼굴은 입력칸 없는 같은 보기, 요약·틀 얼굴과 세션 맵 카드는 지금 하는 일 한 줄이다. 할 일 카드의 "대화에서 보기"(`ConvoJump.jsx`)도 대화 보기다: PC는 할 일 목록(또는 세션 맵 미니 창) 옆 패널(자리가 모자라면 왼쪽, 그래도 모자라면 목록 위에 겹침, Esc·바깥 누르기는 패널 먼저), 휴대폰은 화면 가득 시트(뒤로 가기). 도구 묶음은 `SdkView.jsx` ToolGroup을 같이 쓰고, 닻 답에서 카드 질문과 닮은 문장은 CSS Highlight API로 글을 고치지 않고 밝힌다. 아래는 같은 카드 몸통이고 답한 뒤에도 패널은 남는다.

터미널은 고른 워크스페이스(`viewWs`), 초점·고른 노드와 그 덩어리 짝·부모·자식, 판에 선으로 바로 이어진 세션(`matesNow`), 화면을 크게 차지하는 노드만 가질 수 있다(`lib/faces.js` `termAllowed`·`veryClose`). 제어기는 보이는 터미널 노드에 초점·선택·화면 중앙 순으로 상한만큼 붙고, 넘으면 마지막 답을 보인다. 터미널이 아닌 얼굴은 본문 어디서나 끌어 옮긴다.

1. **터미널:** 실제 터미널(xterm.js). 노드 크기가 패널 크기가 된다. 프레임은 hc가 다시 그린 화면이라 터미널 모드가 오지 않아 아래를 판이 처리한다.
   - 붙여넣기는 `ESC[200~ … ESC[201~`로 감싸고, 셸 줄바꿈은 Shift+Enter다.
   - 글 선택은 웹처럼 하고 화면 밖까지 복사한다. 선택 중 Ctrl+C는 복사만 한다. 고른 글에 표(상자 문자, Codex 토막 줄, AGY `│`, 좁은 폭 "키: 값" 묶음, ASCII)가 있으면 Markdown 표로 바꿔 복사하고(`lib/term-table.js`, 휴대폰 복사 막대도 같은 길), 원래 글은 고른 뒤 Ctrl+Shift+C다(P406). 고른 글이 있는 동안 Claude Code 노드의 가장자리 자동 스크롤과 휠은 한 프레임 움직임이 화면 안에서 겹치게 하나씩 보내고(Claude Code 휠 가속을 피함, `lib/term-select.js`), 겹친 줄 없이 넘어간 프레임이 있었으면 복사 알림이 일부 줄이 빠졌을 수 있다고 알린다. 셸 그림자는 hc가 스스로 굴러간 프레임을 다시 올리지 않는다(P409).   - 링크는 Ctrl+누르기(손가락은 탭)로 연다(`term-links.js`, `lib/links.js`). 판 안 링크는 `open-link.js` 한 길이고 http(s)만 밖으로 가고, OSC 8 `file:` 링크는 PC 창에서 글 속 경로와 같은 규칙(경로 열기)으로 열며 원격 기계 세션은 알림만 낸다. AGY 1.5.25는 OSC 8 주소를 바이트 0x9C에서 끊어(한글 "로" 등) 경로가 두 번 보인다. 판은 AGY를 `FORCE_HYPERLINK=0`으로 띄우고(사용자 값이 있으면 그것), 그 밖의 AGY 출력은 백엔드가 실시간 프레임에서 되잇는다. hc가 다시 그린 첫 화면은 OSC 8이 빠져 되잇지 못한다(k13) [`backend/src/hc/osc8-repair.mjs`].
   - 터미널 글 속 파일·폴더 경로(절대, Git Bash 꼴, 상대, 따옴표로 묶은 것, 따옴표 없이 빈칸 든 것, 줄바꿈으로 갈린 것)는 PC 창에서만 링크다(`lib/paths.js`). 상대 경로는 세션의 지금 폴더 → 작업 폴더 → git 뿌리 → 같은 답 위쪽에서 확인된 폴더(P424) 차례로 풀고 있는 것만 밑줄을 친다(창 main `mt:pathStat`). Ctrl+누르기는 폴더를 탐색기로, 파일을 기본 앱으로 열고, 가운데 누르기는 고른 채 탐색기로 연다(`main/path-open.mjs`). 실행 꼴과 실행기에 연결된 스크립트는 열지 않고 보여만 준다(P393).
   - 에이전트 노드의 휠은 프로그램이 마우스 추적을 켰을 때만 SGR 마우스 시퀀스로 보낸다. 셸 노드는 휠로 판 안 기록을 스크롤한다.
   - 에이전트 터미널과 `atrium read`는 지금 화면만 읽는다(`scroll: true` 때만 기록). 셸 기록은 나눠 싣는다(`term-fill.js`). 입력 추적은 `input-trace.mjs`(마우스 보고 글은 `input junk`)다.
   - Ctrl+K는 터미널 초점에서도 명령 바로 간다. transform 아래 SVG `<text>`는 쓰지 않는다. 진단용 성능 기록(설정 › 개발자)은 백엔드 로그 `perf app|web` 줄로 남는다.
   - Claude Code는 전체 화면 렌더러 기본값(`CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN` 미전달)으로 띄운다.
   - WebGL은 예산 안에서만 쓰고 넘치거나 컨텍스트를 잃으면 DOM으로 그린다. 노드마다 오류 경계(`ErrorBoundary.jsx`)를 둔다. 판이 멈추면 정수 장치 픽셀에 맞춘다(`lib/term-sharp.js`).
2. **요약:** H3의 글. 터미널을 가질 수 없는 가까운 노드도 요약이다. 쉬는·잠든 노드는 명도·점선으로 물리고, "작업 중만 또렷하게"(창 프로필)면 투명하게 물린다.
3. **틀:** 종류 로고·@이름·상태 표지 한 줄.

### 7.3 참고한 다른 제품에서 가져온 것

대화 보기(7.2 중간 얼굴, 웹이 가볍게 열 때만).

### 7.4 캔버스를 위해 백엔드가 준비하는 것

| 기능 | 내용 |
|---|---|
| 판 배치 저장 | 노드 자리·크기·겹침 순서, 영역, 덩어리, 뷰포트 |

## 불변식과 함정

- 이관 때 문장을 옮기지 않아, 이 주제의 불변식·함정은 위 `지금 기준` 안에 원문 순서대로 있다.

## 원문 입구

- 코드: 관할 줄의 경로와 본문의 백틱 경로.
- 단위: P393, P406, P409, P424
- 옛 작업 기록(대표): `.atrium/private/log/p424-term-path-links.md`, `.atrium/private/log/p409-long-copy-gap.md`, `.atrium/private/log/p406-table-copy-markdown.md`, `.atrium/private/log/p393-terminal-path-open.md`, `.atrium/private/log/p68-worktree-dock.md`, `.atrium/private/log/p65-terminal-sharpness.md`, `.atrium/private/log/p31-canvas-drag-arrange.md`, `.atrium/private/log/p367-sdk-face.md`
