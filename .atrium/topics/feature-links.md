# 기능 F: 세션끼리 연결(F1·F3·F4)
관할: 세션끼리 연결, 플러그인, 일 시키기, 판에 올리기, 워크트리, worktree, `backend/src/cli-contract.mjs`, `backend/src/agent-verbs.mjs`, `backend/src/temp-links.mjs`, `app/src/renderer/Links.jsx`, `app/src/renderer/lib/link-*.js`, `backend/src/links.mjs`, `backend/src/texts/skill.mjs`, `backend/src/texts/board-cli.mjs`, `backend/src/texts/child.mjs`, `backend/src/texts/child-help.mjs`, `backend/src/texts/contract.mjs`, `backend/src/worktree-exit.mjs`, `app/src/renderer/lib/worktree-exit.js`, `backend/src/session-card.mjs`, `backend/src/texts/card.mjs`

## 지금 기준

### F. 세션끼리 연결

백엔드는 언어마다 플러그인 `atrium`을 만들고(ko `<데이터 폴더>\plugin\atrium\`, en `…\plugin\en\atrium\`) 판이 띄우는 claude마다 세션 언어의 것을 `--plugin-dir`로 넘긴다. 플러그인에는 스킬(`atrium`)과 `bin/atrium`·`bin/mtask`(K1)가 있다. 짧은 안내(`--append-system-prompt-file`)는 일 시키기·기다리기·화면 읽기를 `atrium prompt|wait|read`로만 한다는 것, 잠든 세션은 판이 깨워 넣는다는 것, `[Atrium]`(옛 `[Atrium 보드]` 등도)로 시작하는 글이 판 알림이고 역할 연결은 `atrium me`로 본다는 것을 알린다. 하위 워커에게는(하네스 안내문·OmO 하위 줄도) 진행 메모를 두고 압축·다시 시작 뒤 메모·`git log`·`git diff`부터 읽으라는 이어 가기 규칙을 알린다. 세션 설정의 SessionStart(matcher `clear|compact`) command hook이 판 node로 판 플러그인 폴더의 `session-card.mjs`를 부른다. 스크립트는 세션 env로 `POST /branch/card`에 물어 신원 카드(나·상위·역할·동료·하위·열린 일과 진행 메모·맡긴 열린 일·대기 결정·할 일 수, 세션 언어, 1200자 상한, 실측 약 210~230토큰)를 찍고(지휘 줄은 doc-watch `isLead`라 위임 전 맨 위 세션도 받고, 지휘 세션 카드에는 "이제 정본이 기억이다: BRIEF·PLAN부터 읽는다, 정한 것은 그 턴에 정본에, 결정 파일은 `decisionSources`에" 줄과 다른 지휘 세션 이름이 붙는다) 압축이면 `compact-notice.md`를 붙인다. 판이 2초 안에 답하지 않으면 `session-card-fallback.md` 한 줄(늘 exit 0). resume·startup, SDK와 다른 종류에는 넣지 않는다(깨우기는 같은 대화라 카드가 남고, 매번 넣으면 토큰만 쌓인다). 옛 압축만 hook은 깨우기·되살리기·설정 새로 고침 때 카드 hook으로 바뀐다(PostCompact stdout은 대화에 안 들어간다) [`backend/test/clear-card.test.mjs`]. know 규칙 줄(`cli-contract.mjs` KNOW_RULE·KNOW_RULE_PLAIN, 맡기기 전 KNOW_HINT_RULE은 자체 오케스트레이션 하네스 빼고)이 안내문·짧은 help·스킬에 있다. `resume_argv`에도 같은 인자가 들어간다.

- **F1 일 시키기를 선으로.** 에이전트는 `atrium prompt|wait|read`(`agent-verbs.mjs`, `/branch/prompt|turn|read`, 세션 토큰)로 판을 거쳐 소통한다. 판이 B1 대기열로 넣고(잠든 세션은 깨움. 받는 세션이 지금 보낸 세션을 `atrium wait`·`prompt --wait`로 기다리면 대기열 글은 그 기다림의 답으로 한 번 들어간다, `delivery.takeQueued`, P441) 연결과 오간 기록(prompt, target_submitted·working·done, wait_result, reply)을 남긴다. 연결은 `atrium prompt`, 하위·동료 띄우기, 판에서 잇기, hook으로 본 지시가 만든다(`ensureLink`). 일 관계(K)가 있으면 영구, 없거나 독립이면 일시 연결(`links.transient`·`temp_until`, `temp-links.mjs`)로 턴 뒤 얼마 지나 판에서 빠지고 기록만 남는다. `link.keep`·`atrium relate sub|peer`·역할·띄움은 일시 선을 영구로 바꾼다.- **F2 판에서 잇기.** 순서 있는 세션 쌍마다 연결 하나다(표 `links`, `link_events`). 잇고 역할을 정하고 끊고 패널이 바뀌어도 받는 세션에는 알리지 않고 기록(role·unlink·`pane_changed`)만 남기며, 그 내용은 `atrium me`가 준다. 잇기로 관계가 바뀌면(K) 관계 알림은 간다. 끊기는 확인받고(부모 → 하위 선이면 독립으로 두기 선택), 관계 줄과 오간 기록은 남는다. 잇는 상자와 선 기록의 하위/동료 토글(기본 하위)에서 동료는 연결과 사용자 peer 관계를 함께 저장한다. 기본 역할 이름은 관계를 따라간다. 잇기·관계 바꾸기로 원격 세션에 이 PC 위가 생기면 그 상자로 한 번 옮긴다(동료·일시 연결은 아니다, [process-terminal](process-terminal.md) 원격 기계).
- **F3 판에 올리기.** 판 전용 터미널 세션에 모르는 패널이나 에이전트가 나타나면(`pane_created`·`agent_detected`) 판에 올리고, 같은 작업 공간의 판 세션과 잇는다. hook이 없어 F5처럼 다룬다.
- **F4 워크트리.** hook `cwd`·git 조사(`rev-parse --git-dir --git-common-dir`), hook이 없으면 터미널 앞 프로그램의 폴더(`getPane`의 `cwd`)로 경로와 브랜치를 보인다. 같은 저장소 선은 워크트리 세션마다 하나만 긋는다.

## 불변식과 함정

- 이관 때 문장을 옮기지 않아, 이 주제의 불변식·함정은 위 `지금 기준` 안에 원문 순서대로 있다.

## 원문 입구

- 코드: 관할 줄의 경로와 본문의 백틱 경로.
- 단위: P441
- 옛 작업 기록(대표): `.atrium/private/log/p441-delivery-dc.md`, `.atrium/private/log/p440-delivery-design.md`, `.atrium/private/log/p419-en-agent-cli.md`, `.atrium/private/log/p396-board-schedule.md`, `.atrium/private/log/p304-plan-backend.md`, `.atrium/private/log/p284-decision-cards.md`, `.atrium/private/log/p194-owner-reports.md`
