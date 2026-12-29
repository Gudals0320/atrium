<p align="center">
  <img src=".github/images/banner.png" alt="Atrium" width="640">
</p>

<p align="center">
  <b>여러 CLI 코딩 에이전트를 한 캔버스에서 돌리고, 나를 기다리는 세션을 바로 찾습니다.</b>
</p>

<p align="center">
  <img src=".github/images/demo.webp" alt="데모 영상: 판에 에이전트 넷이 뜨고, 일하는 동안 테두리가 주황, 나를 기다리면 노랑으로 바뀌고, 명령줄에서 @ui에게 글을 보내고, 할 일 카드가 뜬다" width="960">
</p>

<p align="center">
  <img alt="Windows 10 | 11" src="https://img.shields.io/badge/platform-Windows%2010%20%7C%2011-0078D4?logo=windows&logoColor=white">
  <img alt="Node.js 22.15+ or 24.14+" src="https://img.shields.io/badge/Node.js-22.15%2B%20%7C%2024.14%2B-5FA04E?logo=nodedotjs&logoColor=white">
  <img alt="MIT license" src="https://img.shields.io/badge/license-MIT-1CB66D">
</p>

<p align="center">
  <a href="README.md">English</a> · <b>한국어</b>
</p>

![Atrium 보드: 창 그룹으로 묶인 Claude Code·Codex 터미널, Git 워크트리 상자, 합치기 merger 연결, 메모·칸반이 있는 web-app 영역과 실행 중인 셸이 있는 api 영역](.github/images/board.png)

Atrium은 코딩 에이전트 여러 개를 동시에 돌리는 사람을 위한 Windows 데스크톱 앱입니다. Claude Code든 Codex든 셸이든, 띄운 세션마다 캔버스 위에 자리가 생기고, 일하는 중인지 답을 기다리는 중인지 보이며, 창을 오가지 않고 글을 보낼 수 있습니다.

에이전트가 두세 개일 때는 터미널 탭으로 충분합니다. 저장소 네 곳에 열다섯 개쯤 되면 놓치기 시작합니다. 탭은 세션이 바뀔 때마다 순서가 바뀌고, 20분째 답을 기다리는 세션과 아직 일하는 세션이 겉보기에 똑같습니다. Atrium은 세션을 둔 자리에 그대로 두고, 나를 기다리는 세션이 눈에 띄게 합니다.

**차례:** [하는 일](#하는-일) · [빠르게 시작하기](#빠르게-시작하기) · [에이전트에게 일 나눠 맡기기](#에이전트에게-일-나눠-맡기기) · [그 밖의 기능](#그-밖의-기능) · [지원하는 에이전트](#지원하는-에이전트) · [Atrium이 하지 않는 것](#atrium이-하지-않는-것) · [동작 방식](#동작-방식)

## 하는 일

### 모든 세션을 한곳에

저장소마다 캔버스에 영역이 생기고, 그 안의 세션은 바로 입력할 수 있는 진짜 터미널입니다. Git 워크트리는 저장소 영역 안에 상자로 보입니다. 세션 상태는 멀리서도 보입니다. 에이전트가 일하는 동안 테두리는 주황, 답을 기다리면 노랑, 셸이 명령을 돌리는 동안은 초록입니다. 축소하면 터미널이 마지막 요청과 답을 담은 카드로 바뀝니다. 사용자가 옮기거나 정리를 누르기 전에는 아무것도 움직이지 않습니다.

### 직접 대화하는 세션은 늘 펼쳐 두기

![내 대화: 맨 위 줄에 별을 단 세션 아홉의 이름과 상태가 있고, 그중 넷이 나란히 펼쳐져 있다. 하나는 답 단추가 달린 질문을 하고 있다](.github/images/my-chats.png)

직접 대화하는 세션 몇 개(보통 프로젝트마다 지휘 세션 하나)에 별을 달고(그 화면의 **대화 더하기**나 카드 ⋯ 메뉴의 **내 채널**) `Tab`을 누르세요. **내 대화**는 그 세션들을 모두 나란히 펼쳐 두므로, 하나와 일하는 동안 다른 하나를 잊지 않습니다. 위 줄에는 모든 세션의 이름과 상태(작업 중, 하위 작업 중, 작업 완료, 내 차례)가 보입니다. 질문에는 입력칸 위에 답 단추가 붙습니다. 대화는 네 개씩 보이고, 더 있으면 위 줄의 틀을 끌어 다른 넷으로 넘깁니다. 휴대폰에서도 같은 세션이 같은 차례로 보입니다.

캔버스에서는 별을 단 세션에 작은 별이 붙고, 끝까지 축소해도 눈에 띄며, 정리를 누르면 저장소 영역 왼쪽 위에 한 줄로 모입니다.

### 보드에서 어느 세션에든 말 걸기

![창 그룹과 배치 틀, 아래쪽 명령줄의 세션별 전달 대기열과 스티어링 토글](.github/images/dock.png)

명령줄(`Ctrl+K`)에 `@이름`을 쓰면 그 세션에, `@all`을 쓰면 모든 에이전트에 글을 보냅니다. 글은 에이전트가 지금 턴을 마칠 때까지 기다렸다가 들어가고, 기다리는 동안 고치거나 순서를 바꾸거나 취소할 수 있습니다. 턴 도중에 방향을 바꾸려면 스티어링(`Ctrl+Enter`)으로 보냅니다. Claude Code, Codex, OmO는 바로 받고, 다른 에이전트는 턴이 끝난 뒤 받습니다. 말로 입력할 수도 있습니다: 설정 › 음성에서 로컬 음성 엔진(Cohere Transcribe 2, 이 PC에서 돌고 계정·키가 필요 없음)을 한 번 설치하고 명령줄이나 휴대폰의 마이크 단추를 누릅니다.

세션이 무언가를 물으면 `N`을 눌러 그 세션으로 가서 그 터미널에서 답합니다.

### 사람이 할 일이 한곳에 모입니다

![위 막대에서 연 할 일 목록: 보기가 있는 결정 카드, 복사할 명령이 있는 실행 카드, 확인 카드, 자동 카드](.github/images/todo.png)

위 막대는 모든 저장소를 통틀어 나를 기다리는 세션, 아직 보지 않은 끝난 턴, 열린 할 일 카드의 수를 보여 줍니다. 에이전트는 결정이 필요하거나, 내 PC에서 칠 명령이 있거나, 확인받을 것이나 나중에 할 일이 생기면 `atrium ask`와 `atrium todo`로 할 일 카드를 만듭니다. 카드의 보기를 고르거나 직접 한 줄로 답하면 그 답이 에이전트에게 갑니다. 카드의 **대화에서 보기**는 그 카드를 낸 답 자리에서 에이전트의 대화를 엽니다. 에이전트가 질문으로 턴을 끝내고 카드를 만들지 않았으면 작은 봇이 대신 카드를 씁니다.

Windows 알림은 기다림마다 한 번 오고, 지금 보고 있는 세션은 알리지 않습니다. 창을 닫아도 트레이에서 알림이 계속 옵니다.

## 빠르게 시작하기

| 필요한 것 | 설명 |
|---|---|
| Windows | 10 또는 11, x64 |
| [Node.js](https://nodejs.org/) | Node 22는 22.15 이상, 또는 24.14 이상. 다른 버전은 안내와 함께 멈춥니다. |
| Git | 저장소와 워크트리를 알아보는 데 씁니다 |
| 에이전트 CLI | `PATH`에 있는 [지원하는 에이전트](#지원하는-에이전트) |

```powershell
git clone https://github.com/Gudals0320/atrium.git
cd atrium\backend
npm install
cd ..\app
npm install
npm run real
```

`npm run real`은 창을 빌드하고 보드를 엽니다. 백엔드는 포트 `47800`에서 돕니다. 처음 실행하면 터미널을 맡는 [herdr-core](https://github.com/herdrdev/herdr-core)를 Atrium 데이터 폴더에 받습니다(약 4MB, SHA-256 확인, `PATH`와 시작 프로그램은 건드리지 않음). 빈 보드 가운데의 **+ 프로젝트 열기**로 저장소를 열고(다음 저장소는 보드의 빈 곳을 오른쪽 누르고 **워크스페이스 열기…**), 왼쪽 레일에서 에이전트를 골라 세션을 띄웁니다.

바탕 화면 바로가기는 `powershell -ExecutionPolicy Bypass -File app\scripts\make-shortcut.ps1`로 만듭니다. 클론 대신 릴리즈 빌드를 쓰려면 `node backend\bin\atrium.mjs install`을 실행합니다(사전 릴리즈는 `--channel dev`를 붙입니다). 이후 업데이트는 **설정 › 일반 › 업데이트**나 트레이 메뉴에서 합니다. 백엔드와 창만 다시 시작하고, 새 버전이 뜨지 못하면 저절로 되돌립니다.

보드에서 하는 일 대부분은 터미널에서도 할 수 있습니다. `node backend\bin\atrium.mjs --help`가 명령을 보여 줍니다.

<details>
<summary><b>단축키</b></summary>

| 키 | 동작 |
|---|---|
| `Tab` | 캔버스와 내 대화 오가기 |
| `N` | 응답이 필요한 다음 세션으로 이동 |
| `Ctrl+K` / `↓` | 명령줄 열기 |
| `Ctrl+Enter` | 명령줄에서 스티어링(턴 도중)으로 보내기 |
| `Ctrl+F` / `↑` | 빠른 찾기 |
| `Ctrl+Shift+E` | 사이드바 열고 닫기 |
| `←` / `→` | 이전 / 다음 워크스페이스 |
| `W` | 포인터 아래 저장소에 새 워크트리 세션 |
| `F2` | 고른 세션 이름 바꾸기 |
| `Space` 누르고 있기 | 보드 전체 보기(아무것도 고르지 않았을 때) |
| `Delete` | 고른 세션 닫기 |

</details>

## 에이전트에게 일 나눠 맡기기

Atrium이 띄운 에이전트는 하네스와 상관없이 `PATH`에 `atrium` 명령을 받습니다. 이 명령으로 에이전트가 직접 워커를 띄우고, 다른 세션에 글을 보내고, 결과를 보고합니다. 그래서 한 세션에게 일을 워커들에게 나눠 맡기라고만 해 두고 지켜보면 됩니다.

```powershell
atrium child ui --worktree ui --prompt "ThemeToggle 컴포넌트 만들기"
atrium prompt ui "기존 강조색은 그대로 유지" --steer
atrium done ok "ThemeToggle과 단위 시험 추가(모두 통과)"
```

워커는 자기 Git 워크트리에서 일할 수 있고, `--peer`를 붙이면 워커 대신 동료를 띄웁니다. 워커가 일을 마치면 `atrium done`이 그 보고를 일을 맡긴 세션에 전하므로, 맡긴 쪽이 결과를 계속 확인할 필요가 없습니다. 보드는 누가 누구에게 무엇을 맡겼는지 기록해 세션 사이에 선으로 그립니다. 워커의 질문은 먼저 부모에게 가고, 부모가 정해진 시간(기본 10분) 안에 답하지 않을 때만 사용자에게 옵니다.

워크트리에서 일한 워커는 스스로 착지합니다. 대상 브랜치를 합치고 시험을 돌린 뒤 `atrium land`로 대상 브랜치를 앞으로 당깁니다(`.atrium/merge.json`이 정하면 push까지). 그러면 보드가 워커를 닫고 워크트리를 지웁니다. 먼저 보고 싶은 일은 `--review`로 맡기고, 본 뒤 `atrium land <워커>`로 직접 착지합니다. 긴 일에는 `atrium plan`이 목표와 마일스톤을 저장소에 두고 그 항목을 에이전트에게 맡깁니다. 에이전트는 `atrium know`로 지난 작업을 찾고 `atrium schedule`로 나중 알림을 걸 수 있으며, 나머지 명령은 세션 안에서 `atrium help`로 봅니다.

시험과 리뷰는 각 에이전트의 하네스가 맡습니다. Atrium은 빠르게 시도하고 돌아가는 모습을 지켜보는 작업에 맞춰 만들었습니다. 엄격한 검사가 필요한 변경에는 그 일에 맞는 하네스를 쓰거나, `--review`로 맡겨 직접 보고 착지합니다.

## 그 밖의 기능

- 창을 닫거나 백엔드를 다시 켜거나 Atrium을 업데이트해도 세션은 계속 돕니다. 터미널이 앱 밖 herdr-core에 있기 때문입니다. PC를 다시 켜면 같은 대화로 제자리에 돌아옵니다.
- 쉬는 세션은 30분 뒤 잠들어 메모리를 비우고, 클릭하거나 글을 보내면 같은 대화로 깨어납니다. 닫거나 보관한 세션은 사이드바에서 되살립니다.
- `Ctrl`을 누른 채 터미널을 다른 터미널 위로 끌면 나란히 나뉩니다. 터미널 옆에 메모와 칸반 카드를 둘 수 있습니다.
- 세션이 수백 개여도 사이드바(`Ctrl+Shift+E`)와 빠른 찾기(`Ctrl+F`)로 찾아갑니다.
- 보드 밖에서 시작한 Claude Code와 Codex 대화도 저장소 영역에 보이고, 보드에서 이어 가거나 갈라 열 수 있습니다.
- 위 막대에 Claude, Codex, Antigravity 구독을 얼마나 썼는지 보입니다. 한도가 빠듯하면 Claude Code SDK 런처로 워커를 띄워 API 크레딧으로 쓸 수 있습니다.
- 세션 하나가 메모리를 마구 쓰거나 PC 전체 CPU가 1분 넘게 100%면 카드로 알리고, 어떻게 할지는 사용자가 정합니다.
- 화면과, 보드가 에이전트에게 보내는 글은 영어나 한국어로 씁니다.

### API 키

보드와 에이전트에 필요한 API 키는 **설정 › 키**에 넣습니다. 위 막대 잔액용 DeepSeek·OpenRouter 키, Claude Code SDK 런처용 Anthropic 키, 그 밖에 환경 변수 이름을 가진 어떤 키든 됩니다. 런처마다 넣을 키를 고르면 그 런처로 띄운 세션에만 들어가고, 다른 세션에는 보이지 않습니다. 보드 기능은 설정 › 키를 먼저 읽고, 없으면 Atrium을 띄운 환경 변수에서 읽습니다.

값은 Windows DPAPI로 지금 Windows 사용자에 묶어 암호화해 보드 데이터 폴더에 둡니다. Atrium은 넣은 값을 창, 휴대폰, 로그, 세션의 명령줄 어디에도 다시 보이지 않습니다. 키를 넣고 지우는 것은 PC의 창에서만 됩니다. DPAPI 파일은 다른 Windows 계정이나 다른 PC에서는 풀리지 않지만, 같은 Windows 사용자로 도는 프로그램은 풀 수 있습니다. Claude Code 런처에 `ANTHROPIC_API_KEY`나 `ANTHROPIC_AUTH_TOKEN`을 고르면, 구독으로 도는 Claude Code가 이 변수를 보면 API 키 과금으로 바뀐다는 안내가 런처 설정에 한 줄 보입니다.

### 바깥 프로그램(바깥 입구)

같은 PC에서 도는 프로그램(채팅 다리, 봇, 읽기 전용 옆 창)은 **설정 › 바깥 입구**로 보드 세션과 말할 수 있습니다. 입구를 만들어 워크스페이스와 할 수 있는 일(읽기, 보내기, 질문 창 답하기, 깨우기)을 고르고 그 토큰을 프로그램에 주면, 프로그램은 `ws://127.0.0.1:<port>/entry`에 `Authorization: Bearer <토큰>`으로 붙어 세션 목록과 상태를 보고, 보드 대기열로 글을 넣고(잠든 세션은 먼저 깨웁니다), 턴마다 답 전문을 이벤트로 받고, 질문 창에 답합니다. 세션 끄기, 설정 바꾸기, 터미널 입력은 할 수 없고 휴대폰·웹에서는 열리지 않습니다. 입구를 끄거나 지우거나 새 토큰을 받으면 열린 연결이 곧바로 끊깁니다. 버전이 있는 계약은 [backend/ENTRY.md](backend/ENTRY.md)에 있습니다.

### Tailscale로 휴대폰과 노트북에서

<p align="center">
  <img src=".github/images/phone.png" alt="휴대폰의 내 대화: 위에 대화 여섯의 전환 단추, 아래에 답 단추가 달린 질문이 있는 대화" width="300">
</p>

[Tailscale](https://tailscale.com)로 노트북이나 휴대폰에서 같은 보드를 열 수 있습니다. 백엔드는 `127.0.0.1`에서만 듣고 `tailscale serve`가 tailnet을 그리로 넘기므로, 보드는 공개 인터넷에 나가지 않습니다. 기기는 **설정 › 연결된 기기**의 6자리 코드로 짝을 맺습니다. 휴대폰에서는 내 대화, 질문에 답하는 키 패드가 달린 터미널, 명령줄, 음성 입력을 쓰고, 세션이 나를 기다리면 푸시 알림을 받습니다.

<details>
<summary><b>Tailscale 설정과 보안 안내</b></summary>

1. 두 기기에 Tailscale을 설치해 같은 tailnet에 로그인하고, Tailscale 관리 콘솔에서 **MagicDNS**와 **HTTPS Certificates**를 켭니다.
2. PC에서 `tailscale serve`를 켭니다.

   ```powershell
   node backend\bin\atrium.mjs remote status
   node backend\bin\atrium.mjs remote enable --yes
   ```

3. `remote status`가 알려 주는 `https://<machine>.<tailnet>.ts.net/` 주소를 노트북이나 휴대폰에서 열고, **설정 › 연결된 기기**의 코드로 짝을 맺습니다.

**보안 안내:**
- 짝 맺은 브라우저는 Windows 사용자와 같은 로컬 권한을 가집니다. 자기 기기만 짝 맺습니다.
- 세션은 `HttpOnly; SameSite=Strict` 쿠키(HTTPS에서는 `Secure`)를 쓰고, 브라우저에 영구 토큰을 두지 않습니다.
- 요청은 `tailscale whois`로 확인하고 기본으로 본인 Tailscale 로그인만 받습니다. `tailscale funnel`은 쓰지 않습니다.
- 짝 맺기에 패스키 확인(Windows Hello나 휴대폰)을 더할 수 있습니다.
- 기기는 **설정 › 연결된 기기**, 트레이 메뉴, `node backend\bin\atrium.mjs remote block | devices rm <id> | remote disable --yes`로 언제든 관리하고 끊습니다.

</details>

## 지원하는 에이전트

Atrium은 [Claude Code](https://docs.anthropic.com/en/docs/claude-code), Claude Code SDK, Codex, Antigravity, opencode, pi, DeepSeek (dsh), Hermes, OmO와 일반 셸, 한 줄 명령을 띄우고 추적합니다. Claude Code는 hook으로 가장 자세한 상태를 알려 주고, 나머지는 터미널 상태로 읽습니다. Hermes와 OmO는 하위 에이전트를 스스로 꾸리므로 글은 받지만 보드 워커를 띄우지는 않습니다.

런처는 에이전트에 모델, 노력 수준, 승인 모드, 인자를 묶어 저장한 것이고, 자주 쓰는 런처는 왼쪽 레일에 있습니다. **설정 › 런처**에 명령줄을 붙여 넣으면 런처가 만들어집니다.

## Atrium이 하지 않는 것

- 권한·질문·신뢰 확인에 대신 답하지 않습니다. 실제 터미널이나 휴대폰 키 패드에서 사용자가 답합니다.
- `~/.claude/settings.json` 같은 하네스 설정을 고치지 않습니다. 띄우는 세션마다 따로 만든 설정 파일을 씁니다.
- 프로세스를 스스로 끄거나 멈추거나 다시 켜지 않습니다.

## 동작 방식

```mermaid
flowchart LR
  UI["Atrium 창<br/>Electron, React Flow, xterm.js"]
  WEB["노트북·휴대폰<br/>브라우저 / 웹앱"]
  TS["tailscale serve<br/>HTTPS, tailnet 전용"]
  CLI["atrium CLI<br/>(사람과 에이전트)"]
  B["백엔드<br/>Node 22+, 127.0.0.1"]
  DB[("SQLite")]
  H["herdr-core<br/>터미널 세션: atrium"]
  A["Claude Code, Codex, AGY,<br/>opencode, pi, Hermes, OmO, 셸"]
  UI <-->|WebSocket| B
  WEB --> TS -->|WebSocket·HTTP| B
  CLI -->|WebSocket| B
  B <-->|JSON-RPC, named pipe| H
  H --> A
  A -->|hook·atrium CLI| B
  B --- DB
```

herdr-core가 모든 터미널과 자식 프로세스를 쥡니다. Atrium은 그 안에서 이름 있는 전용 터미널 세션을 쓰고 사용자의 기본 세션은 건드리지 않습니다. 백엔드(`backend/`)는 세션, 대기열, 연결, 카드를 SQLite(`node:sqlite`)에 두며 npm 의존성은 `ws` 하나입니다. 창(`app/`)은 React Flow로 캔버스를 그리고 화면에 보이는 터미널에만 `xterm.js`를 붙입니다. 에이전트는 `atrium` 명령을 거쳐 평범한 글로 보드와 말하므로, 셸 명령을 칠 수 있는 하네스라면 어떤 것이든 함께 일할 수 있습니다.

## 개발

```powershell
cd app
npm start            # 개발 프로필: 따로 쓰는 터미널 세션, 포트 47811, 데이터는 backend\.dev\
cd ..\backend
npm test             # 백엔드 단위 시험
cd ..\app
npm test             # 창 단위 시험
```

개발 프로필은 실제 보드(포트 `47800`)와 분리되어 있습니다. 버전마다 바뀐 것은 [CHANGELOG.md](CHANGELOG.md)에 있습니다. Atrium은 초기 프로젝트이니 버그 제보와 이슈를 환영합니다.

## 기여 및 사용 기술

- [herdr-core](https://github.com/herdrdev/herdr-core)(Apache-2.0, 실행 시 내려받으며 저장소에 포함하지 않습니다)와 [herdr](https://herdr.dev).
- [React Flow](https://reactflow.dev), [xterm.js](https://xtermjs.org), [Electron](https://www.electronjs.org).
- 한국어 화면 번역: [Qualop](https://github.com/Qualop)([Qualop/atrium-macos](https://github.com/Qualop/atrium-macos) 기반).
- 내장 글꼴: Geist, JetBrains Mono, Pretendard, 나눔고딕코딩(SIL Open Font License 1.1).
- Claude, Codex, Antigravity, DeepSeek, Grok, Pi, Hermes, OmO의 이름과 로고는 각 소유자의 상표이며, 세션 종류 표시에만 사용하고 제휴나 보증을 뜻하지 않습니다.

자세한 내용은 [app/THIRD_PARTY_NOTICES.txt](app/THIRD_PARTY_NOTICES.txt)를 참고하세요.

## 라이선스

[MIT](LICENSE) © 2026 Gudals0320. 외부 로고와 글꼴은 각 라이선스를 따릅니다. [서드 파티 고지](app/THIRD_PARTY_NOTICES.txt)를 참고하세요.
