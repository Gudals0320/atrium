# 화면 구조: 읽기 화면과 마크다운
관할: 읽기 화면, 마크다운, 넓게 보기 모달, `app/src/renderer/ReadView.jsx`, `app/src/renderer/read-icons.jsx`, `app/src/renderer/PathText.jsx`, `app/src/renderer/lib/read-view.js`, `app/src/renderer/lib/read-edit.js`, `app/src/renderer/lib/read-status.js`, `app/src/renderer/Markdown.jsx`, `app/src/renderer/lib/markdown.js`, `app/src/renderer/lib/math.js`

## 지금 기준

- **읽기 화면(`ReadView.jsx`).** 판 설정 `cardFace`(`term` 기본, `read`) 하나가 모든 카드의 가까이 얼굴을 함께 바꾼다(위 막대, 카드 머리, 설정의 스위치). 전역 스위치는 잠든 세션·셸·원격 세션을 바꾸지 않되(잠든 카드 미깨움 불변식), 개별 잠든 카드의 `CardFace`에서 읽기를 누르면 깨우지 않고 `ReadView`를 보이고 터미널을 누르면 그 카드만 깨워 전환한다(`SessionNode.jsx`). 터미널로 보는 카드는 머리에 도는 뒤 일 "백그라운드 n"을 단다. 읽기 카드는 터미널을 붙이지 않고 제어기와 같은 상한을 나눠 쓰며 화면 밖·먼 카드는 그리지 않는다(store `readers`). "터미널에서 답하기"는 그 카드만 터미널로 열고(store `termOnce`) 질문이 풀리면 읽기로 돌아온다.
- **읽기 화면의 구성.** 맨 위 가운데 로고·버전·모델·폴더(대화와 함께 올라감), 사람 글은 오른쪽 말풍선, 받은 글과 판 알림은 이름과 함께 왼쪽(보낸 글은 기록을 기다리지 않고 바로 뜨고 옆에 대기 중·보내는 중·들어감·보내지 못함을 적으며, 기록에 적히면 같은 말풍선으로 이어진다. 새 턴의 "생각하는 중"은 그 뒤에 뜬다), 보낸 글은 점선 칸과 전달 상태, 도구는 수만 세는 한 줄(실패는 보이고 바뀐 내용은 없음), 일하는 중·오류는 대화 끝 한 줄, 답이 필요할 때만 노란 줄. 답의 제목은 H2·H3가 본문과 크기로 갈리고, 문단 전체나 첫 줄이 통째로 굵고 뒤에 글이 이어지면 H3 모양으로 그린다(`lib/markdown.js`의 `boldHead`, 읽기 화면만. 문장은 바로 뒤가 목록·표·코드일 때만). 굵은 글은 600으로 옅게, 줄 맨 앞의 이름표만 조금 더 짙다. PC 카드와 "내 대화"의 칸은 대화가 칸을 넘치면 끝 아래에 칸 높이의 25%(24~200px)를 비운다(`read.css`의 `.rv-room`, 캔버스의 SDK 카드와 휴대폰은 제외). 도는 일(서브에이전트, 백그라운드 셸, 모더레이터, 워커)은 맨 아래 칸 바로 위의 한 덩어리에 붙박이로 보인다([ui-run-block](ui-run-block.md)). 이 줄을 보이는 카드는 머리의 서브에이전트 칩을 뺀다. 일하는 동안 대화 칸 오른쪽 아래에 멈추기 단추가 떠 있다(위로 올려 보는 동안에도, 질문이 뜨면 없음. PC "내 대화"는 입력칸의 보내기 단추가 대신한다, [feature-my-talks-ui](feature-my-talks-ui.md)): 누르면 "멈추는 중"이고 5초 뒤에도 그대로거나 보내지 못했으면 까닭을 옆에 적는다.
- **고쳐 다시 보내기.** 사람이 보낸 마지막 글이 대화의 마지막 글이면 말풍선 밑에 연필이 있다(PC는 올리면, 휴대폰은 누르면 보임. 질문이 떠 있거나 그림이 들었거나 묶어 넣은 글이면 없음): 누르면 그 자리가 글 칸이 되고, 보내면 옛 글과 그 뒤가 대화에서 빠지고 새 글이 들어간다. 사람이 보낸 앞 메시지도 같은 연필로 고친다: 보내기를 누르면 "이 뒤의 대화 n개가 빠집니다"(다른 세션 글·판 알림이 들었으면 그것도)를 먼저 묻고, 파일이 바뀌었으면 "그 뒤에 바뀐 파일도 되돌리기"(기본 꺼짐)를 함께 보이며, 끝나면 파일이 되돌아갔는지 한 줄로 적는다. 실패하면 글을 쥔 채 어디까지 됐는지 적는다(`lib/read-edit.js`, 화면을 바꾸거나 창을 다시 불러와도 남음).
- **상태 칸과 경로 링크.** 맨 아래 칸은 권한 방식, 폴더, 브랜치·워크트리·변경 수, 모델, 맥락, 사용량, 비용이고(구독 세션의 비용은 "API 환산"을 붙이고, 쓴 만큼 내는 SDK·API 키 세션은 금액만) 모델·맥락·비용은 세션의 상태 줄 글에서 먼저 고르며, 구독 사용량(`5h`·`1W`)은 판의 최신 `usage.providers` 창을 우선 쓰고(리셋이 지난 창은 옛 상태 줄 스냅샷으로 폴백하지 않음) 창이 없을 때만 상태 줄로 폴백하며 모르는 값은 뺀다(`lib/read-status.js`). 축소 한 줄 상태바(`phone`/`slim`)에도 모델(말줄임)을 보이고 펼치면 노력 포함 전체 모델을 보인다. 있는 파일·폴더만 링크가 된다(`PathText.jsx`, PC 창만: 누르면 열기, 가운데 누르기는 탐색기).
- **마크다운(`Markdown.jsx`).** 코드 블록은 상단 얇은 액션 바(`.mt-md-code-head`, 좌 언어·우 넓게 보기·복사)로 분리해 한 줄 코드 글자 겹침을 없애고, 인라인 백틱(`code`)은 한글·고정폭 간 정렬을 보정한다(`read.css`, `styles.css`). 가로로 넘치는 코드·표(`ResizeObserver` 감지)는 `MarkdownExpandContext` 안(PC 내 대화)에서는 칸 일시 확장([feature-my-talks-ui](feature-my-talks-ui.md)), 밖(휴대폰·캔버스 카드·문서/기록/대화에서 보기/메모 등)에서는 `createPortal` 확장 모달(`WideModal`, `data-role="md-wide-modal"`, z-index 9600, 코드 줄바꿈 토글·복사 지원, `Records`·`ConvoJump`·`Memo` 이벤트 충돌 가드)로 연다 [`app/test/wide-read-blocks-lib.test.mjs`].

## 불변식과 함정

- `ReadView`의 `.rv-log`에 `data-wide-anchor`가 붙은 동안에는 `ResizeObserver`·`useLayoutEffect`의 `bottom()`과 `onScroll`의 `follow.current` 덮어쓰기를 막고, 앵커 해제(`wide-anchor-end`) 시 1회 동기화한다.

## 원문 입구

- 코드: 관할 줄의 경로와 본문의 백틱 경로.
- 전체 화면 구조: [ui.md](ui.md)
- 백엔드 읽기 자료: [modules-read.md](modules-read.md)
- 시험: `app/test/read-view-lib.test.mjs`, `app/test/read-edit.test.mjs`, `app/test/wide-read-blocks-lib.test.mjs`
