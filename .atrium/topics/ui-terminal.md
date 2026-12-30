# 화면 구조: 터미널 얼굴
관할: 터미널, 터미널 링크, 복사, `app/src/renderer/lib/term-table.js`, `app/src/renderer/lib/term-select.js`, `app/src/renderer/term-links.js`, `app/src/renderer/lib/links.js`, `app/src/renderer/open-link.js`, `app/src/renderer/lib/paths.js`, `app/src/renderer/lib/term-fill.js`, `backend/src/input-trace.mjs`, `app/src/renderer/ErrorBoundary.jsx`, `app/src/renderer/lib/term-sharp.js`, `app/src/renderer/TerminalView.jsx`, `app/src/renderer/term-*.js`, `app/src/renderer/lib/term-*.js`, `app/src/renderer/lib/late-focus.js`

## 지금 기준

세션 노드의 가까운 얼굴(ui 7.2의 1)이다.

- **터미널 얼굴.** 실제 터미널(xterm.js). 노드 크기가 패널 크기가 된다. 프레임은 hc가 다시 그린 화면이고 마우스 같은 터미널 모드도 함께 온다. 아래는 판이 처리한다.
  - 붙여넣기는 `ESC[200~ … ESC[201~`로 감싸고, 셸 줄바꿈은 Shift+Enter다.
  - 글 선택은 웹처럼 하고 화면 밖까지 복사한다. 선택 중 Ctrl+C는 복사만 한다. 고른 글에 표(상자 문자, Codex 토막 줄, AGY `│`, 좁은 폭 "키: 값" 묶음, ASCII)가 있으면 Markdown 표로 바꿔 복사하고(`lib/term-table.js`, 휴대폰 복사 막대도 같은 길), 원래 글은 고른 뒤 Ctrl+Shift+C다(P406). 고른 글이 있는 동안 Claude Code 노드의 가장자리 자동 스크롤과 휠은 한 프레임 움직임이 화면 안에서 겹치게 하나씩 보내고(Claude Code 휠 가속을 피함, `lib/term-select.js`), 겹친 줄 없이 넘어간 프레임이 있었으면 복사 알림이 일부 줄이 빠졌을 수 있다고 알린다. 셸 그림자는 hc가 스스로 굴러간 프레임을 다시 올리지 않는다(P409).   - 링크는 Ctrl+누르기(손가락은 탭)로 연다(`term-links.js`, `lib/links.js`). 판 안 링크는 `open-link.js` 한 길이고 http(s)만 밖으로 가고, OSC 8 `file:` 링크는 PC 창에서 글 속 경로와 같은 규칙(경로 열기)으로 열며 원격 기계 세션은 알림만 낸다. Claude Code는 글 속 주소를 빈칸까지로 보아 `(https://a.b/)에`의 `)에`나 뒤에 붙은 조사까지 OSC 8 주소로 내므로, 화면 글이 주소 그대로인 링크는 짝 없는 닫는 괄호부터와 조사를 떼고 연다(`shownUrl`. 이름 붙인 링크와 그 밖의 한글 주소는 그대로). 원격 기계 세션은 글 속 경로를 링크로 만들지 않는다(PC에 묻지 않음). 마크다운 보기의 링크는 http(s)만 href이고 그 밖은 href 없는 role=link이며, 누르기·Enter·가운데 누르기 모두 `open-link.js`로 간다 [`app/test/audit-f-termlinks-lib.test.mjs`, `app/test/audit-f-markdown-lib.test.mjs`]. AGY 1.5.25는 OSC 8 주소를 바이트 0x9C에서 끊어(한글 "로" 등) 경로가 두 번 보인다. 판은 AGY를 `FORCE_HYPERLINK=0`으로 띄우고(사용자 값이 있으면 그것), 그 밖의 AGY 출력은 백엔드가 실시간 프레임에서 되잇는다. hc가 다시 그린 첫 화면은 OSC 8이 빠져 되잇지 못한다(k13) [`backend/src/hc/osc8-repair.mjs`].
  - 터미널 글 속 파일·폴더 경로(절대, Git Bash 꼴, 상대, 따옴표로 묶은 것, 따옴표 없이 빈칸 든 것, 줄바꿈으로 갈린 것)는 PC 창에서만 링크다(`lib/paths.js`). 상대 경로는 세션의 지금 폴더 → 작업 폴더 → git 뿌리 → 같은 답 위쪽에서 확인된 폴더(P424) 차례로 풀고 있는 것만 밑줄을 친다(창 main `mt:pathStat`). Ctrl+누르기는 폴더를 탐색기로, 파일을 기본 앱으로 열고, 가운데 누르기는 고른 채 탐색기로 연다(`main/path-open.mjs`). 실행 꼴과 실행기에 연결된 스크립트는 열지 않고 보여만 준다(P393).
  - 에이전트 노드의 휠은 프로그램이 마우스 추적을 켰거나 켰는지 알 수 없을 때 SGR 마우스 시퀀스로 보낸다(`wheelAction`). 셸 노드는 휠로 판 안 기록을 스크롤한다.
  - 에이전트 터미널과 `atrium read`는 지금 화면만 읽는다(`scroll: true` 때만 기록). 셸 기록은 나눠 싣는다(`term-fill.js`). 입력 추적은 `input-trace.mjs`(마우스 보고 글은 `input junk`)다.
  - Ctrl+K는 터미널 초점에서도 명령 바로 간다. transform 아래 SVG `<text>`는 쓰지 않는다. 진단용 성능 기록(설정 › 개발자)은 백엔드 로그 `perf app|web` 줄로 남는다.
  - Claude Code는 전체 화면 렌더러 기본값(`CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN` 미전달)으로 띄운다.
  - WebGL은 예산 안에서만 쓰고 넘치거나 컨텍스트를 잃으면 DOM으로 그린다. 노드마다 오류 경계(`ErrorBoundary.jsx`)를 둔다. 판이 멈추면 정수 장치 픽셀에 맞춘다(`lib/term-sharp.js`).

## 불변식과 함정

- ui에서 나눌 때 문장을 옮기지 않아, 불변식·함정은 위 `지금 기준` 안에 원문 순서대로 있다.

## 원문 입구

- 코드: 관할 줄의 경로와 본문의 백틱 경로.
- 단위: P406, P409, P424
