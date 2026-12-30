# 기능 J: 세션 되찾기와 사이드바
관할: 되찾기, 되살리기, 닫힌 세션, 판 밖 대화, 사이드바, 대화 노드, missed, 데스크톱 앱 가져오기, 옛 판 옮기기, `backend/src/home-wt.mjs`, `backend/src/revive.mjs`, `backend/src/codex-convos.mjs`, `backend/src/desktop-import.mjs`, `app/src/renderer/lib/sidebar-tree.js`, `backend/src/herdr-migrate/move.mjs`, `app/src/renderer/Sidebar.jsx`, `app/src/renderer/lib/sidebar.js`, `app/src/renderer/ConvoNode.jsx`, `backend/src/convo-canvas.mjs`, `backend/src/convos.mjs`, `backend/src/missed.mjs`, `backend/src/spawns.mjs`, `backend/src/archive.mjs`, `backend/src/recall.mjs`, `app/src/renderer/Revive.jsx`, `app/src/renderer/lib/revive.js`, `app/src/renderer/DesktopImport.jsx`, `backend/src/herdr-migrate/**`, `app/src/renderer/lib/migration.js`, `backend/src/texts/sessions.mjs`, `backend/src/user-close.mjs`, `app/src/renderer/lib/user-close.js`

## 지금 기준

### J. 세션 되찾기와 사이드바

- **J1 다시 켜도 그대로.** 백엔드가 도는 중 터미널 연결이 끊겼거나, 꺼진 동안 서버 PID가 바뀌었을 때만 되살린다. 판이 띄운 claude는 같은 세션 ID·설정 파일로(`recreate_resume`, 대화 기록 없으면 `recreate_fresh`), 판에 올린 claude는 그 대화 ID로, 셸은 같은 폴더 새 셸로, 다른 종류는 판 이어 가기 줄(같은 env·안내문·연결)로 같은 노드·자리·덩어리·연결에 되살린다. 서버가 그대로인데 패널만 사라지면 외부 종료다. 워크트리에서 일하던 세션(`rt.home`: 띄운 뒤 첫 hook의 폴더가 띄운 폴더 밖 링크 워크트리)은 그 워크트리에 패널을 만들어 잇고, 그 워크트리가 없으면 잇지 않고 까닭(worktree_gone)을 단 잠듦으로 둔 채 부모에게 알린다(`home-wt.mjs`, P412).
- **J2 닫힌 세션.** 끈 세션과 사라진 세션은 캔버스에서 빠지고 닫힌 까닭(`killed`, `pane gone`, `not resumed after terminal restart` 등)과 함께 "닫힘"으로 남는다. "다시 열기"는 claude를 같은 세션 ID(새 설정·토큰)로, 셸을 같은 폴더에 새로 띄워 같은 이름(겹치면 `-2`)·마지막 자리에 놓고, 계보 부모와 닫을 때 판이 뗀 선(상대가 살아 있으면 역할 그대로, 일시 선·사람이 끊은 선 제외)을 되찾는다(`revive.mjs` restoreRelations, 덩어리는 아님). 판에 올린 claude는 그 대화 ID를 세션 ID로 하는 새 행이 된다. SDK 세션은 터미널 없이 같은 ID로 열고 다음 글에서 `--resume`한다. 사람이 직접 끝낸 세션은 제자리에 남고 "다시 열기"(`session.reopen`)가 남은 셸 자리에서 이어 띄운다. 방금 끈 세션은 30초 동안 다시 열기를 숨긴다(J4). 옛 API 호출자로 띄운 세션은 다시 열지 않는다.
  - 되살리기·갈라 열기: `session.revive`·`atrium revive <이름|ID>`는 상태에 맞는 길로 같은 대화를 잇는다. 이름이 겹치면 판의 세션 → 가장 늦게 닫힌 것, 살아 있으면 `alive`. `session.fork`·`atrium fork <이름|ID> [--launcher] [--peer] …`는 Claude Code 대화를 `--resume <원래> --fork-session --session-id <새 ID>`로 이어받는 새 세션(기본 독립, 원래는 그대로)을 띄우고 `rt.forkFrom`으로 옅은 "갈라 옴" 점선을 긋는다.
- **J3 판 밖 대화.** 열린 워크스페이스마다 `~/.claude/projects/<폴더 이름>/<세션 ID>.jsonl`에서 대화 기록 안 `cwd`를 G1 키로 맞춰 찾는다. 머리·꼬리만 읽어 캐시하고(`convo_index`) 바뀐 파일만 다시 읽는다. 지시 없는 대화와 판이 아는 대화는 빼며 읽기 전용이다. Codex rollout(`$CODEX_HOME/sessions`, `codex-convos.mjs`)도 같은 표에 harness `codex`로 색인한다.
- **J4 묶여 있지 않은 대화만.** Claude Code 묶임은 (1) `~/.claude/sessions/<pid>.json` 살아 있는 pid, (2) `claude` 명령줄 대화 ID, (3) 데스크톱 앱 목록(보관 포함), (4) 대화 출처(없거나 `cli` 아니면 "묶여 있을 수 있음"), (5) 최근 기록됨 순으로 보고 열기 직전 다시 본다. 묶여 있지 않은 대화만 `--resume`으로 잇는다(갈라 열기 J7). Codex 묶임은 `codexBindingOf`(`codex-convos.mjs`)가 보며, 묶이지 않은 대화는 `codex resume <ID>`로 연다(판의 developer_instructions·env·PATH·연결 알림을 다시 준다). 판이 띄운 Codex 대화 ID는 그 폴더 rollout(`forked_from_id` 포함)으로 배운다(`Recall.learnCodexIds`).
- **J7 데스크톱 앱 가져오기.** 보관하지 않은 데스크톱 앱 세션을 대화 기록 복사(새 ID)로 갈라 열어 해당 리포 영역에 잠든 노드로 놓는다. 표 `desktop_imports`로 겹침을 막고, 앱에서 더 쓴 세션은 새 세대로 연다(`desktop-import.mjs`). Codex 앱은 대화별 갈라 열기(`convo.open { fork: true }`, `codex fork <ID>`)만 된다.
- **J5 사이드바.** 가상 그룹 → 워크스페이스 → 판 세션 나무를 보이는 줄만 그린다(`lib/sidebar-tree.js`, `ROW_H`). 세션 줄은 이름 차례로 활동에 따라 자리를 바꾸지 않고, 폴더는 만든 차례, 그 안 워크스페이스는 끌어 정한 차례, 폴더 밖 워크스페이스는 이름 차례, 닫힘·판 밖 대화·보관함은 시간 차례다. 자동 묶음 안 워크스페이스는 상대 경로 이름이다. 응답 필요·오류 줄은 질문을 한 줄 더 보이고, 닫힌 세션·판 밖 대화는 워크스페이스마다 접히며 아래에 보관함과 missed 함이 있다. 폴더 머리줄을 누르면 판의 그 폴더 영역 모두에 맞추고, 접기·펴기는 화살표와 ←→만이다. 거르기 줄의 세 단추는 모두 접기, 워크스페이스까지만 열기, 모두 열기다(`foldAllMap`). 접힌 머리줄 아래에는 응답 필요·오류·실행 중 세션 줄이 남지만, 워크스페이스까지만 열기로 접은 워크스페이스(접힘 기억 값 `FOLD_QUIET`)는 세션 줄 없이 배지로만 알리고, 화살표로 열었다 접으면 보통 접힘이 된다. 열림·폭·접힘·거르기는 창 프로필에 둔다. 세션 줄을 누르면 캔버스의 그 카드로("내 대화"가 열려 있고 그 세션이 거기 있으면 그 칸으로) 가고 명령줄 받는 이도 그 세션으로 바뀐다(B1, `goSession`).
- **J6 대화 노드와 missed.** 폴더가 남은 터미널(cli) 대화의 리포 영역을 열고, 읽기 전용 대화 노드를 판 세션 아래 최근 순(워크트리는 그 상자)으로 놓는다. 대화의 셸 명령(`claude -w`, `herdr agent start`, `atrium child`·`spawn`)이 띄운 claude를 맞춰 띄움 선을 긋고 하위 에이전트는 수로 보인다. 폴더가 없거나 시험 폴더의 CLI·SDK 대화는 missed로 빼고 missed 함에서 휴지통으로 지운다. missed Codex 대화도 하위 rollout·짝 파일과 함께 휴지통에 보낸다(닫힌 Codex 삭제는 `forgetClosed`). 판이 지운 워크트리 자리(meta `goneWorktrees`)는 그 자리에 .git이 다시 생기기 전까지 리포로 열지 않는다(`wt-leftovers.mjs`, `recall.mjs`).
- **J8 옛 판 옮기기(herdr → hc).** herdr 세션을 띄운 적 있는 옛 판은 뜰 때 판 기록을 hc로 바꾸고 첫 resync·되살리기 뒤 저절로 옮긴다(`herdr-migrate/move.mjs`). 진행은 `terminal.migrate`와 `terminal.status`의 `migration`이다.

## 불변식과 함정

- 이관 때 문장을 옮기지 않아, 이 주제의 불변식·함정은 위 `지금 기준` 안에 원문 순서대로 있다.

## 원문 입구

- 코드: 관할 줄의 경로와 본문의 백틱 경로.
- 단위: P412
- 옛 작업 기록(대표): `.atrium/private/log/p412-worktree-resume.md`, `.atrium/private/log/p420-en-notices.md`, `.atrium/private/log/p360-revive-fork.md`, `.atrium/private/log/p133-codex-convo-import.md`, `.atrium/private/log/p132-hc-only-sidebar-type.md`
