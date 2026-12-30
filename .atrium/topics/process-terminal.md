# 프로세스 구조: 터미널 서버·원격 기계·설정 값·백엔드 수명
관할: 터미널 서버, hc, 원격 기계, 설정 값, 데이터 폴더, 포트, 앱 ID, 백엔드 수명, 업데이트, `backend/src/hc/rpc.mjs`, `backend/src/hc/pin.mjs`, `backend/src/proc-env.mjs`, `backend/src/hc/core.mjs`, `backend/src/remote/**`, `backend/src/remote/front.mjs`, `backend/src/remote/cli-remote.mjs`, `app/src/main/app-id.mjs`, `backend/src/terminal-backend.mjs`, `backend/src/hc/**`, `backend/src/update*.mjs`, `backend/src/texts/update.mjs`, `backend/src/texts/remote.mjs`, `backend/src/texts/remote-machine.mjs`, `app/src/renderer/Update.jsx`, `app/src/renderer/update.js`, `app/src/renderer/lib/update-notice.js`, `app/src/renderer/Terminal.jsx`, `app/src/renderer/MachineChip.jsx`, `app/src/renderer/MachinePaths.jsx`, `app/src/renderer/MachineRepos.jsx`, `app/src/renderer/Machines.jsx`, `app/src/renderer/lib/machines.js`, `scripts/release-check.mjs`, `scripts/prune-dev-releases.mjs`

## 지금 기준

**터미널 서버 띄우기**

- 전용 세션(`HC_SESSION`)과 설정 폴더(`<데이터 폴더>\hc\config`)로 띄우고, 상태는 `%LOCALAPPDATA%\herdr-core\<세션>`에 둔다. 통신은 이름 있는 파이프다(`hc/rpc.mjs`).
- 고정 버전(`hc/pin.mjs`, `ATRIUM_HC`로 바꿈)을 `<데이터 폴더>\hc\bin`에 받아 SHA-256·버전을 검증한다(서명자는 `scripts/release-check.mjs`가 릴리즈 때 본다). 업데이트 때 새 hc를 미리 받고, 파일이 없으면 세션 시작만 막고 다시 시도 띠를 보인다.
- 부모 Claude Code 변수(`CLAUDECODE`, `CLAUDE_CODE_*`, `CLAUDE_PID`), 판 변수, 옛 `HERDR_*`를 뺀 환경으로 띄워 패널과 claude에 물려준다(`proc-env.mjs`).
- 판이 치는 키는 attach의 AUTOMATIC_INPUT으로 넣어 hc의 사람 키 대기를 피한다. 사람 입력과 초안 되돌리기는 DATA다.
- 백엔드는 시작할 때와 사람이 터미널 서버를 시작·다시 시작할 때 `hc server start`로 서버를 띄우고 `DETACHED_PROCESS | CREATE_BREAKAWAY_FROM_JOB`으로 Electron·백엔드 job 밖에 둔다(`hc/core.mjs`). 도중에 죽으면 다시 붙기만 한다.
- 판 기록(meta `terminalBackend`)은 hc다. 옛 herdr 판은 J8이 옮긴다.
- 원격 기계: 개발자 스위치 `remoteMachines`(기본 끔)를 켜면 판은 등록한 리눅스 기계마다 `~/.atrium-remote/<판 세션>/`에 판 전용 hc(고정 버전 linux 빌드)를 띄우고 이 PC가 건 `ssh -N -L 127.0.0.1:<빈 포트>:<원격 소켓>` 하나로 당긴다(`remote/`). 기계 라우터가 판 어댑터를 감싸 원격 패널·작업 공간 ID는 `<기계>/t…`, 워크스페이스 키는 `<기계>:/posix/경로`다. 원격은 Antigravity만이고 env는 원격 로그인 env에 그 세션의 판 변수만 더한다(키·판 env·판 API 토큰은 넘기지 않는다). 원격 세션은 기계마다 따로 선 앞문(이 PC 127.0.0.1, 판 주 포트와 다른 리스너)과 따로 선 `ssh -R`로 판과 말한다. 원격 세션 토큰(HMAC `remote:<sid>`)은 원격 판 폴더 `sessions/<sid>.token`에 두고, 앞문은 그 기계의 판 세션과 허용 동사(me·done·item·ask·prompt·inbox·cancel·read·know·guide, prompt·read는 부모·동료·역할 연결에만)만 받으며 주 포트는 원격 세션을 거절한다. 원격 판 폴더에는 고정 node·`atrium` 감싸개(`atrium-bin/`)·판 언어 안내문(`harness/agy/<언어>`, `--add-dir`)·port 파일을 올리고 상태 줄 사용량도 앞문으로 온다(`remote/front.mjs`, `remote/cli-remote.mjs`, P449). `atrium child --machine <기계> --worktree <이름>`(`--cwd`는 이 PC 저장소)이면 판이 부모 HEAD 커밋을 원격 bare 클론(`repos/<slug>.git`, 설정의 저장소 대응)에 ssh push하고 원격 워크트리·클론 로컬 신원·데이터 링크(추적 안 함·무시됨·빈 자리만)를 건다. done ok면 판이 결과 브랜치를 fetch해 이 PC 착지 워크트리(`childWtDir`)에 두고 부모가 `atrium land <워커>`로 착지하며, 착지를 확인한 뒤 원격 워크트리·브랜치·기준 ref를 지운다(클론은 남김). 원격 `--record`·`--brief`는 실제 경로가 세션 폴더 안 보통 파일일 때만 ssh로 읽고, 원격 세션이 닫히면 토큰 파일을 지운다(`remote/remote-wt*.mjs`, P450). 에이전트는 help(`child --machine`)·`atrium me`의 원격 기계 줄(켜졌을 때만)·`atrium models`로 원격 워커를 찾고, child는 꺼짐·모르는 기계·끊김을 부른 세션 언어로 거절한다. 기계 시험·연결이 인증·이름 풀이로 실패하면 `~/.ssh/config` Host 가운데 대소문자만 다른 별칭을 읽어 안내 한 줄을 싣는다(대상은 바꾸지 않음, P453). 끊기면 새 포트로 다시 잇고, 스위치를 끄면 통로만 닫는다(원격 세션은 산다). 원격 hc가 다시 떠 패널을 잃은 세션은 같은 기계에서 같은 대화로 다시 열고, 세션의 기계는 키가 아니라 `sessionMachine`(패널 ID → 키 → 띄울 때 값 → 판 기록) 한 곳에서 읽는다(P455). 원격 세션의 상자는 위 세션을 따른다: 위로 올라가며(일 부모 먼저, 없으면 이 세션을 하위로 둔 영구 역할 연결·관계, 위가 원격이면 한 칸 더) 처음 만나는 이 PC 세션의 워크스페이스다. 이 PC 부모가 띄운 원격 하위는 `--peer`여도 부모 상자다. 나중에 잇기·관계 바꾸기로 새 위가 생기면 그 위마다 한 번 그 상자의 위 줄로 옮기고, 끊어도 그 자리에 둔다. 동료·일시 연결은 옮기지 않고 같은 상자 안의 핀(`handMoved`)은 막지 않으며 사람이 고른 상자(meta `remoteBoxChoice`)만 이긴다. 판 기록은 meta `remoteBoxFollow`·이벤트 `remote_box_follow`, 노드에는 "↑ <위> 따라옴 · 폴더 <원격 폴더>" 한 줄(툴팁에 판정 경로)이다. 위가 없으면 원격 폴더가 경로 대응(meta `remoteMachinePaths`, 설정 행의 찾기는 원격 `/proc/mounts`의 SMB 마운트를 이 PC 공유와 맞춘다)에 걸릴 때 그 이 PC 폴더의 워크스페이스, 아니면 원격 상자다. 원격 패널을 판에 올릴 때(adopt)도 같은 규칙이다(`remote/box-follow.mjs`, remote-box). `--cwd`·`--worktree` 없는 `child --machine`은 부모 폴더의 대응 → 커밋 있는 저장소면 원격 워크트리 → 원격 홈(경고) 차례로 자리를 정하고, 원격 `atrium me`가 부모 폴더와 그 원격 대응을 보인다(P454). 통로 포트에는 인증이 없어 열린 동안 이 PC의 로컬 프로세스가 붙을 수 있다(P447).
- 사람 명령 `atrium spawn --machine <기계> [--cwd '<원격 폴더>']`는 `atrium child --machine`과 같은 검사·글로 원격에 독립 AGY 세션을 띄운다(k11). 원격 AGY 상태 줄은 원격 `~/.gemini/antigravity-cli/settings.json`을 `--user-settings`로 넘기고, 그 파일에 사용자 명령이 있으면 이어 부른다(이 PC와 같은 규칙) [`backend/src/remote/cli-remote.mjs`].

**설정 값**

| 항목 | 실제 판 | 개발용(`--dev`) |
|---|---|---|
| 터미널 세션 이름(`ATRIUM_TERMINAL_SESSION`) | `atrium` | `atrium-dev` |
| 백엔드 포트 | 47800 | 47811 |
| 데이터 폴더 | `%LOCALAPPDATA%\atrium` | `backend/.dev/data`(저장소에서 무시) |
| 창 프로필, 앱 ID | `atrium-app-real`, `atrium.real` | `atrium-app-dev`, `atrium.dev` |

창은 `setAppDetails`로 프로세스와 다른 앱 ID `atrium.<프로필>.board`와 다시 띄우기 아이콘·명령을 둔다(`app/src/main/app-id.mjs`). 창 앱 ID에는 다시 띄우기 아이콘의 경로·내용 해시(`iconTag`)가 붙어 `atrium.<프로필>.board.<해시>`다. Windows는 창 AUMID로 암시적 앱 바로 가기(`User Pinned\ImplicitAppShortcuts`)를 만들어 그때의 아이콘 경로를 적고 고치지 않으며, 같은 AUMID의 창은 그 아이콘을 쓰기 때문이다(P401). 설치 판의 아이콘은 설치 폴더의 내용 해시 이름 사본 `atrium-<해시>.ico`다. 다시 띄우기 명령은 설치 판이면 `"<설치>\runtime\electron.exe" "<설치>\launcher"`(없거나 연결이 끊겼으면 `Atrium.cmd`)라 고정 단추로 띄워도 콘솔 창이 없고, 새 설치의 바탕화면 바로 가기도 같은 실행기를 부른다(P404).

개발용 프로필이 실제 판의 세션 이름·데이터 폴더를 가리키면 뜨지 않는다. 모든 판은 이름 없는 기본 세션을 거부한다. 개발용 환경 변수는 `.atrium/testing.md`에 있다.

**백엔드 수명:** 창이 백엔드를, 백엔드가 터미널 서버를 필요할 때 띄우고, 창이 열린 동안 끊긴 백엔드는 다시 띄운다. 창을 닫아도 백엔드와 터미널 서버는 돈다(트레이 상주, I7). 창은 프로필마다 하나다. hook 주소 때문에 포트는 고정이고, 포트·토큰은 데이터 폴더 파일로 알리며 `127.0.0.1`에만 연다. 판 포트는 hook 앞문(worker thread, `hook-front*.mjs`)이 받아 hook과 /health에 곧바로 답하고 다른 연결은 주 스레드의 안쪽 서버로 그대로 잇는다. 주 스레드가 막혀도(뜨는 중 초기화, 업데이트 준비) hook이 도구 호출을 막지 않는다. /health의 `ready`는 다 뜨기 전 false이고 클라이언트는 ready까지 기다린 뒤 API를 연다(P400). 업데이트는 새 릴리즈를 준비한 뒤 백엔드와 창만 바꾸고 실패하면 되돌린다(`update*.mjs`). hc는 `<데이터 폴더>\hc`를 작업 폴더로 띄운다(P403). 설치 폴더의 `runtime`은 지금 버전 Electron으로 가는 디렉터리 연결, `launcher`는 current.json의 버전 창을 떼어 띄우고 바로 끝나는 작은 앱이다. 업데이트는 연결을 옮긴 뒤 옛 버전을 지운다(P404). 업데이트·설치의 자식(npm, 빌드, 미리 보기 검사)과 조건 예약 확인 명령도 비밀을 거른 env(`proc-env.mjs` envDenyList)로 돈다.

## 불변식과 함정

- 이관 때 문장을 옮기지 않아, 이 주제의 불변식·함정은 위 `지금 기준` 안에 원문 순서대로 있다.

## 원문 입구

- 코드: 관할 줄의 경로와 본문의 백틱 경로.
- 단위: P400, P401, P403, P404, P447, P449, P450, P453, P454, P455, remote-box
- 문서: `.atrium/testing.md`
- 옛 작업 기록(대표): `.atrium/private/log/p404-relaunch-no-console.md`, `.atrium/private/log/p455-remote-sleep.md`, `.atrium/private/log/p454-remote-parent-folder.md`, `.atrium/private/log/p453-remote-discover.md`, `.atrium/private/log/p450-remote-worktree.md`, `.atrium/private/log/p449-remote-board-cmds.md`, `.atrium/private/log/p403-old-version-prune.md`
