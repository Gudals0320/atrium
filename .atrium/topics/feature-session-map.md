# 기능 I6: 세션 맵
관할: 세션 맵, `app/src/renderer/SummaryColumn.jsx`, `app/src/renderer/MapCard.jsx`, `app/src/renderer/MissionLineage.jsx`, `app/src/renderer/MobileMap.jsx`, `app/src/renderer/Mission.jsx`, `app/src/renderer/lib/mission-*.js`, `app/src/renderer/lib/map-links.js`, `backend/src/mission.mjs`

## 지금 기준

- **I6 세션 맵.** `Tab`·위 오른쪽 세션 맵 단추로 여는 무한 캔버스 덮개다(입력칸·터미널·@목록에서는 원래 동작 `mapTabKey`). 사이드바 폴더(가상 그룹)마다 가로 띠, 띠 안에 워크스페이스 줄이고, 줄 안은 일 관계(K1) 기준 고정 칸(시작·n단계)이다. 솔로 세션은 시작 칸에 쌓고(`stack`), 동료는 같은 칸에서 이웃하며(`peerChain`, 가리면 `peerDetours`), 독립은 시작 칸과 계보 연결(고를 때만 선), 하위가 많은 세션 아래 절전 하위는 얇은 줄이다(`thinOrder`). 깊이 접기는 휴대폰 맵에만 있다. 폴더 띠는 여러 열로 흘리고(띠는 열을 가로지르지 않음) 그 배열을 기기에 기억한다(`mapPlan`). 처음에는 오늘 먼저인 폴더 차례를 판 비가 목표 비(`SHEET.ASPECT`)에 가장 가까운 열 수로 나누고(`pickColumns`·`splitUnits`), 그 뒤로는 배율·창 크기·상태·카드 높이로 바꾸지 않는다. 새 띠는 가장 짧은 열 끝에 넣고, 판 비가 크게 어긋날 때만(`PLAN.DRIFT`) 지금 차례대로 다시 나눈다. 처음 화면은 카드가 읽히는 배율로 응답 필요·오류·가장 바쁜 띠를 열고, 맞춤은 판 전체다. 휠은 커서 둘레 확대·축소, 판 옮기기는 끌기·화살표다.
  - 카드는 이름·상태·시간(내 채널이면 이름 줄 오른쪽 끝 ★, 멀리 타일은 이름 뒤 ★) / 역할·하네스·모델 / 지금 일 / 배지다(판 알림은 제외 `isBoardNotice`). 누르기는 `@태그`(열린 할 일이 있으면 답하기 창), 더블클릭은 판의 그 세션으로 이동, 입력은 맵을 연 채 보낸다. `Alt`+끌기로 워크스페이스를 폴더 사이로(`group.move`), 세션 관계를 바꾼다(`relation.set`, 고리 거절). 머리 글(폴더 기둥·줄 머리·구분 줄)의 자리는 배율과 상관없이 자리 계단(`LABEL.ROOM`) 글 크기로 한 번 잡고, 글은 매 프레임 그 자리 안에서 transform으로 맞춘다(`labelFit`). 휴대폰 맵은 바탕 글 그대로다. 요약 열(`SummaryColumn.jsx`: 응답 필요·작업 중·작업 완료 묶음과 바닥의 선 범례)과 사이드바 선택이 그 카드로 간다.
  - 늘 그리는 선은 같은 워크스페이스 안 일 부모 → 하위 나무 선뿐이다. 동료·역할·요청·독립 연결과 다른 워크스페이스로 넘어가는 모든 선(하위 포함)은 카드 왼쪽 위 연결 표지(상대 하나면 `↔ @이름 · 워크스페이스`, 여럿이면 `↔ n`)로 보인다. 표지를 누르면 상대가 하나일 때 그 카드로 옮겨 가 반짝이고, 여럿이면 목록을 연다. 카드를 고르거나(@태그) 마우스를 올리면 그 카드의 숨은 선을 그리고 상대 카드를 점선으로 빛낸다. 멀리 단계에서는 타일 줄의 `↔ n`이 표지이고, 배치와 길 찾기는 숨은 선도 센다(`linkHot`·`linkBadges`, 선의 `hidden`). 휴대폰 맵은 올리기 대신 표지를 누르면 그 카드를 고르고(`lib/map-links.js` `useTapLinks`) 빈 곳을 누르면 푼다. 범례는 하위 · ↔ 고르면 보임 · 그 뒤 고를 때만 그리는 종류 순이다(2026-12-12 사용자 결정, 영역을 가로지르는 선과 쌓인 동료 점선이 맵을 덮었다) [`app/test/map-links-lib.test.mjs`, `app/test/e2e/map-links.mjs`].
  - 카드(`Card`·`cardFacts`)·빛 층·작업 완료 표는 판 store 없는 `MapCard.jsx`에 있고 판에 기대는 표식은 parts로 받는다(PC는 `MissionLineage.jsx`, 휴대폰은 `MobileMap.jsx`). 배치와 카드 객체 다시 쓰기(구조가 바뀔 때만 다시 읽음, `graphKey`·`keepSameGraph`)는 `lib/mission-lineage.js`, 그래프는 `mission.mjs`(순수 함수)다.

## 불변식과 함정

- 이 주제의 불변식·함정은 위 `지금 기준` 안에 있다(2026-12-13 feature-canvas.md에서 나눔).

## 원문 입구

- 코드: 관할 줄의 경로와 본문의 백틱 경로.
- 옛 작업 기록(대표): `.atrium/private/log/p202-map-folder-order.md`, `.atrium/private/log/p198-rig-band-map.md`
