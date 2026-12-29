# 화면 구조
관할: 화면 구조, 캔버스 요소, 세션 노드 얼굴, 터미널, 요약, 틀, `app/src/renderer/lib/settings-nav.js`, `backend/src/worktrees.mjs`, `backend/src/worktree-areas.mjs`, `app/src/renderer/lib/ws-tabs.js`, `app/src/renderer/lib/bottom.js`, `app/src/renderer/lib/keys.js`, `app/src/renderer/ChatView.jsx`, `app/src/renderer/SdkView.jsx`, `app/src/renderer/lib/sdk-face.js`, `app/src/renderer/ReadView.jsx`, `app/src/renderer/PathText.jsx`, `app/src/renderer/lib/read-view.js`, `app/src/renderer/lib/read-edit.js`, `app/src/renderer/lib/read-status.js`, `app/src/renderer/lib/faces.js`, `app/src/main/path-open.mjs`, `app/src/main/**`, `app/src/renderer/main.jsx`, `app/src/renderer/index.html`, `app/src/renderer/store.js`, `app/src/renderer/Canvas.jsx`, `app/src/renderer/SessionNode.jsx`, `app/src/renderer/Chrome.jsx`, `app/src/renderer/lib/chrome-inset.js`, `app/src/renderer/lib/icons.jsx`, `app/src/renderer/lib/i18n.js`, `app/src/renderer/locales/**`, `app/src/renderer/*.css`, `app/src/renderer/lib/tokens.js`, `app/src/renderer/lib/kinds.js`, `app/src/renderer/lib/labels.js`, `app/src/renderer/lib/session-name.js`, `backend/src/session-label.mjs`, `app/src/renderer/Rename.jsx`, `app/src/renderer/lib/scale.js`, `app/src/renderer/zoom-var.js`, `app/src/renderer/lib/node-reuse.js`, `app/src/renderer/lib/nav.js`, `app/src/renderer/dialog.js`, `app/src/renderer/lib/dialog.js`, `app/src/renderer/Toast.jsx`, `app/src/renderer/Markdown.jsx`, `app/src/renderer/lib/markdown.js`, `app/src/renderer/perf.js`, `app/src/renderer/perf-trace.js`, `app/src/renderer/lib/perf-summary.js`, `app/src/renderer/lib/work-light.js`, `app/src/renderer/steady.js`, `app/src/renderer/lib/desktop-paste.js`, `app/src/renderer/lib/multi-select.js`, `app/src/main/nav-guard.mjs`

## 지금 기준

### 7. 화면 구조

판은 터미널 패널을 세션 단위로만 쓴다. 판 창은 `dist/index.html`만 열고(will-navigate 차단, 끌어 놓은 파일로 옮겨 가지 않음) main IPC는 판 창 주 프레임·판 첫 쪽에서만 답한다(`app/src/main/nav-guard.mjs`) [`app/test/audit-f-navguard-lib.test.mjs`]. 이 PC에서만 바꾸는 판 설정(remote*·voiceFix)은 웹 설정 창에서 스위치를 잠그고 PC에서 바꾸라고 풀이한다(`lib/settings-nav.js` pcOnlySetting = 서버 규칙). 설정 창은 왼쪽 묶음 목록(`lib/settings-nav.js`)과 설정 찾기, 오른쪽 설정 줄(이름·컨트롤·풀이)이다. 연결 묶음의 바깥 입구 쪽과 세션 카드 머리의 `⇄ 입구 이름` 표식은 api-entry가 정본이다.

### 7.1 캔버스 위의 요소

| 요소 | 내용 |
|---|---|
| 세션 노드 | 머리줄(이름, 상태, 기다린 시간, 부모·역할, 워크트리)과 본문(7.2). 사람이 고른 "내 채널" 세션은 머리줄 이름 바로 옆에 작은 ★(`--channel-star`), 틀·요약·잠든 얼굴은 줄 왼쪽에 이름과 같은 em 크기의 인라인 ★다. 터미널이 아닌 얼굴(틀·요약·잠듦, 가까이에서 보는 잠든 얼굴은 빼고)에는 박스 왼쪽 가장자리 안쪽 금색 띠(화면 3px 이상)와 왼쪽에서 번지는 은은한 금빛을 더한다(L5, 2026-12-13 사용자가 목업 다섯 가운데 고름). 몸통 칸 `.mt-chan-fx`와 머리줄의 배경 그림으로만 그려 선택·작업·기다림 둘레(box-shadow·outline·테두리)는 그대로다. 띠 굵기는 `--inv`가 2의 거듭제곱 띠 값(1/배율의 0.71~1.41배)이라 4.25px × `--inv`이고 판 14px보다 가늘어지지 않는다. 떠 있는 이름표·사이드바 묶음은 없다 [`app/test/my-channel-lib.test.mjs`, `app/test/e2e/my-channel.mjs`, `app/test/e2e/my-channel-l5.mjs`] |
| 응답 필요 | 노랑 테두리·알약, 기다린 시간, 작은 얼굴의 노드 위 말풍선. 누르면 터미널로 이동 |
| 연결선 | 역할(파란 실선), 띄움(초록 실선, 역할이 있어도 띄운 선이면 이 색), 알아챈 지시(초록 점선), 같은 저장소 워크트리(회색 점선). 선 위 글은 역할·마지막 지시·받는 쪽 상태이고, 누르면 오간 기록, 관계 바꾸기(하위·동료·독립), 끊기가 뜬다. 손잡이를 끌어 다른 노드에 놓으면 역할을 묻는다 |
| 워크스페이스 영역 | 배경·이름표(끌기 이동). 살아 있는 워크트리는 리포 안 노란 상자며 겹치면 되돌림(`worktree_areas`, `worktrees.mjs`, `worktree-areas.mjs`). 걷은 병합 봇의 `.atrium/merge/*`는 그리지 않고, 판이 못 지운 주인 없는 워크트리는 이름표에 "주인 없음"과 점선 테두리(K6) |
| 붙여 묶기 덩어리 | 분할 나무 노드 묶음(H5). `Ctrl`+끌기 놓일 자리 표시 |
| 고정 요소 | 위 알약(H2. 탭 감싸기·넘침 +n `lib/ws-tabs.js` `fitTabs`, 계단 배경 `stairPath`), 왼쪽 도구 레일(선택·잇기·호출자·메모·칸반·전체 보기), 오른쪽 레일(사이드바·예약·보관함·설정), 평소 숨는 아래 칩 줄·명령 바(`lib/bottom.js`), 줌 알약, 고르면 크기 막대. 고른 노드가 없으면 Space를 길게 누를 때 전체 보기로 바꾸고 떼어도 머문다(`lib/keys.js spaceHoldReady·spaceHoldStep`). 판을 받기 전에는 처음 화면이 덮는다 |
| 출력 보기, Thread | 오른쪽 떠 있는 창, 명령 바 위 대화 기록 |
| 내 대화 | 캔버스를 덮는 둘째 화면(I6, [feature-my-talks](feature-my-talks.md)) |
| 여러 개 고르기 | Ctrl·Shift+누르기로 더하고 빼며 화면은 그대로다. 상자는 Shift+끌기와 Ctrl+빈 판(영역 바탕 포함) 끌기다. Ctrl은 세션·메모 노드 위에서 상자를 시작하지 않는다(xyflow가 노드 위 누르기를 상자로 삼켜 붙여 묶기·터미널 Ctrl+누르기 링크를 깨므로 nokey를 단다, `lib/multi-select.js` `ctrlNoBox`). 고르면 위쪽 막대(`Search.jsx` SelectionBar)에 이름·크기·배치·보관·삭제·선택 해제가 있다 |
| 사이드바 | 왼쪽, 평소 닫힘, 폭 조절(J5). 캔버스 자리·배율 유지 |

### 7.2 세션 노드의 세 얼굴

노드가 화면에서 차지하는 너비와 배율로 본문을 바꾼다(`tierFor`). 세션 노드는 터미널·요약·틀 세 단계이고, 메모·칸반은 가까이·멀리, 대화 노드는 카드·멀리·아이콘으로 바뀐다. 대화 보기(`ChatView.jsx`)는 웹이 가볍게 열 때 세션 노드의 가까이 얼굴에서 터미널 대신 보인다. 판 글자는 판 단위 고정 크기이고, 아주 작은 배율에서는 모든 세션 노드가 틀 얼굴이 되고 이름표는 큰 고정 이름으로 바뀐다. SDK 세션의 가까이 얼굴은 터미널 대신 `SdkView.jsx`이고 대화는 읽기 화면과 같은 조각으로 그린다(`lib/sdk-face.js`). 요약·틀 얼굴은 지금 하는 일 한 줄이다. 할 일 카드의 "대화에서 보기"(`ConvoJump.jsx`)도 대화 보기다: PC는 할 일 목록 옆 패널(자리가 모자라면 왼쪽, 그래도 모자라면 목록 위에 겹침, Esc·바깥 누르기는 패널 먼저), 휴대폰은 화면 가득 시트(뒤로 가기). 도구 묶음은 `SdkView.jsx` ToolGroup을 같이 쓰고, 닻 답에서 카드 질문과 닮은 문장은 CSS Highlight API로 글을 고치지 않고 밝힌다. 아래는 같은 카드 몸통이고 답한 뒤에도 패널은 남는다.

터미널은 고른 워크스페이스(`viewWs`), 초점·고른 노드와 그 덩어리 짝·부모·자식, 판에 선으로 바로 이어진 세션(`matesNow`), 화면을 크게 차지하는 노드만 가질 수 있다(`lib/faces.js` `termAllowed`·`veryClose`). 제어기는 보이는 터미널 노드에 초점·선택·짝(`matesNow`)·화면 중앙 순으로 상한만큼 붙고, 넘으면 마지막 답을 보인다. 터미널이 아닌 얼굴은 본문 어디서나 끌어 옮긴다.

1. **터미널:** 실제 터미널(xterm.js). 노드 크기가 패널 크기가 된다. 입력·선택·복사·링크·휠·그리기는 [ui-terminal](ui-terminal.md)이 정본이다.
   - **읽기 화면(`ReadView.jsx`):** 판 설정 `cardFace`(`term` 기본, `read`) 하나가 모든 카드의 가까이 얼굴을 함께 바꾼다(위 막대, 카드 머리, 설정의 스위치). 잠든 세션·셸·원격 세션은 그대로다. 터미널로 보는 카드는 머리에 도는 뒤 일 "백그라운드 n"을 단다. 읽기 카드는 터미널을 붙이지 않고 제어기와 같은 상한을 나눠 쓰며 화면 밖·먼 카드는 그리지 않는다(store `readers`). "터미널에서 답하기"는 그 카드만 터미널로 열고(store `termOnce`) 질문이 풀리면 읽기로 돌아온다.
   - 읽기 화면의 구성: 맨 위 가운데 로고·버전·모델·폴더(대화와 함께 올라감), 사람 글은 오른쪽 말풍선, 받은 글과 판 알림은 이름과 함께 왼쪽(보낸 글은 기록을 기다리지 않고 바로 뜨고 옆에 대기 중·보내는 중·들어감·보내지 못함을 적으며, 기록에 적히면 같은 말풍선으로 이어진다. 새 턴의 "생각하는 중"은 그 뒤에 뜬다), 보낸 글은 점선 칸과 전달 상태, 도구는 수만 세는 한 줄(실패는 보이고 바뀐 내용은 없음), 일하는 중·오류는 대화 끝 한 줄, 답이 필요할 때만 노란 줄. 답의 제목은 H2·H3가 본문과 크기로 갈리고, 문단 전체나 첫 줄이 통째로 굵고 뒤에 글이 이어지면 H3 모양으로 그린다(`lib/markdown.js`의 `boldHead`, 읽기 화면만. 문장은 바로 뒤가 목록·표·코드일 때만). 굵은 글은 600으로 옅게, 줄 맨 앞의 이름표만 조금 더 짙다. PC 카드와 "내 대화"의 칸은 대화가 칸을 넘치면 끝 아래에 칸 높이의 25%(24~200px)를 비운다(`read.css`의 `.rv-room`, 캔버스의 SDK 카드와 휴대폰은 제외). 도는 서브에이전트(Claude Code·Codex, 읽기 전용)는 맨 아래 칸 바로 위에 붙박이로 보이고 모양은 본문의 도구 줄과 같다(띠와 선 없이 같은 바탕·양 끝·글자): 머리줄(작업 중·끝남·실패·취소 수)과 갈래마다 상태(도는 것은 돌아가는 표시)·이름·지금 하는 일·시간, 도는 것 먼저 세 줄과 "외 n개", 누르면 모두(카드 높이의 40%까지). 하나뿐이면 머리줄 없이 그 줄만 있고, 여럿이면 낮은 카드와 휴대폰은 머리줄만 보이고 누르면 열린다. 첫 갈래가 시작할 때 나오고, 모두 끝나고 턴이 답을 내면 사라지며, 턴이 끝나도 백그라운드 갈래가 돌면 남는다. 이 줄을 보이는 카드는 머리의 서브에이전트 칩을 뺀다. 일하는 동안 대화 칸 오른쪽 아래에 멈추기 단추가 떠 있다(위로 올려 보는 동안에도, 질문이 뜨면 없음. PC "내 대화"는 입력칸의 보내기 단추가 대신한다, [feature-my-talks](feature-my-talks.md)): 누르면 "멈추는 중"이고 5초 뒤에도 그대로거나 보내지 못했으면 까닭을 옆에 적는다. 사람이 보낸 마지막 글이 대화의 마지막 글이면 말풍선 밑에 연필이 있다(PC는 올리면, 휴대폰은 누르면 보임. 질문이 떠 있거나 그림이 들었거나 묶어 넣은 글이면 없음): 누르면 그 자리가 글 칸이 되고, 보내면 옛 글과 그 뒤가 대화에서 빠지고 새 글이 들어간다. 사람이 보낸 앞 메시지도 같은 연필로 고친다: 보내기를 누르면 "이 뒤의 대화 n개가 빠집니다"(다른 세션 글·판 알림이 들었으면 그것도)를 먼저 묻고, 파일이 바뀌었으면 "그 뒤에 바뀐 파일도 되돌리기"(기본 꺼짐)를 함께 보이며, 끝나면 파일이 되돌아갔는지 한 줄로 적는다. 실패하면 글을 쥔 채 어디까지 됐는지 적는다(`lib/read-edit.js`, 화면을 바꾸거나 창을 다시 불러와도 남음). 맨 아래 칸은 권한 방식, 폴더, 브랜치·워크트리·변경 수, 모델, 맥락, 사용량, 비용이고(구독 세션의 비용은 "API 환산"을 붙이고, 쓴 만큼 내는 SDK·API 키 세션은 금액만) 값은 세션의 상태 줄 글에서 먼저 고르며 모르는 값은 뺀다(`lib/read-status.js`). 있는 파일·폴더만 링크가 된다(`PathText.jsx`, PC 창만: 누르면 열기, 가운데 누르기는 탐색기).
2. **요약:** H3의 글. 터미널을 가질 수 없는 가까운 노드도 요약이다. 쉬는·잠든 노드는 명도·점선으로 물리고, "작업 중만 또렷하게"(창 프로필)면 투명하게 물린다.
3. **틀:** 종류 로고·@이름·상태 표지 한 줄.

### 7.3 참고한 다른 제품에서 가져온 것

대화 보기(웹이 가볍게 열 때만).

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
