<p align="center">
  <img src=".github/images/banner.png" alt="Atrium" width="640">
</p>

<p align="center">
  <b>Run many CLI coding agents on one canvas and see which ones need you.</b>
</p>

<p align="center">
  <img src=".github/images/demo.webp" alt="Demo: four agents start on the board, their borders turn orange while they work and yellow when one needs you, a message goes to @ui from the command bar, and a to-do card appears" width="960">
</p>

<p align="center">
  <img alt="Windows 10 | 11" src="https://img.shields.io/badge/platform-Windows%2010%20%7C%2011-0078D4?logo=windows&logoColor=white">
  <img alt="Node.js 22.15+ or 24.14+" src="https://img.shields.io/badge/Node.js-22.15%2B%20%7C%2024.14%2B-5FA04E?logo=nodedotjs&logoColor=white">
  <img alt="MIT license" src="https://img.shields.io/badge/license-MIT-1CB66D">
</p>

<p align="center">
  <b>English</b> · <a href="README.ko.md">한국어</a>
</p>

![Atrium board showing a web-app workspace with docked Claude Code and Codex terminals, an active git worktree box, a merger handoff, a memo, a kanban board, and an api workspace with live shells](.github/images/board.png)

Atrium is a Windows desktop app for people who run several coding agents at the same time. Every Claude Code, Codex or shell session you start gets a fixed place on one canvas, shows whether it is working or waiting for you, and takes your messages without you switching windows.

With two or three agents, terminal tabs are fine. With fifteen across four repositories, you start losing them. Tabs reorder as sessions update, and a session that has waited twenty minutes for your answer looks the same as one that is still busy. Atrium keeps each session where you put it and makes the ones waiting for you stand out.

**Contents:** [What it does](#what-it-does) · [Quick start](#quick-start) · [Letting agents split the work](#letting-agents-split-the-work) · [More](#more) · [Supported agents](#supported-agents) · [What Atrium doesn't do](#what-atrium-doesnt-do) · [How it works](#how-it-works)

## What it does

### Every session in one place

Each repository gets its own region on the canvas, and each session in it is a live terminal you can type into. Git worktrees show up as boxes inside their repository. You can read a session's state from across the board: the border is orange while an agent works, yellow when it waits for you, and green while a shell runs a command. Zoom out and terminals turn into cards with the last prompt and reply. Nothing moves unless you move it or press arrange.

### Your own conversations, always open

![My chats: four starred sessions side by side, each with its project, what you asked and its state, one of them asking a question with answer buttons](.github/images/my-chats.png)

Star the few sessions you talk to yourself, usually one lead per project (**Add chat** on that screen, or **My channel** in the card's ⋯ menu), and press `Tab`. **My chats** keeps all of them open next to each other, so you do not forget one while you work with another. The row on top shows every session by name and whether it is working, has a new answer, waits for its workers or needs you. Questions come with answer buttons above the message box. You see four conversations at a time; with more, drag the frame in the top row to the next four. The phone shows the same sessions in the same order.

On the canvas a starred session has a small star, stays easy to spot when you zoom all the way out, and arrange lines them up at the top left of their repository.

### Talk to any session from the board

![Docked terminals with layout presets on top and the command bar showing a per-session delivery queue and Steer toggle](.github/images/dock.png)

Type `@name` in the command bar (`Ctrl+K`) to send a message, or `@all` to reach every agent. The message waits until the agent finishes its turn, and you can edit, reorder or cancel it while it waits. To change course in the middle of a turn, send it with Steer (`Ctrl+Enter`). Claude Code, Codex and OmO take it right away; other agents get it when the turn ends. You can also dictate instead of typing: install the local speech engine once in Settings › Voice (Cohere Transcribe 2, runs on this PC, no account or key) and press the mic button in the command bar or on your phone.

When a session asks you something, press `N` to jump to it and answer in its own terminal.

### What needs you comes to you

![To-do list opened from the top bar with a decision card with answer options, an action card with a command to copy, a check card, and an automatic card](.github/images/todo.png)

The top bar counts, across all repositories, the sessions waiting for you, the finished turns you have not looked at, and your open to-do cards. Agents add to-do cards with `atrium ask` and `atrium todo` when they need a decision, a command run on your machine, a check, or a reminder for later. You answer with one of the card's options or in your own words, and the answer goes back to the agent. **View in conversation** on a card opens the agent's conversation at the reply that raised it. If an agent ends its turn with a question but makes no card, a small bot writes the card for it.

You get one Windows notification per wait, none for the session you are already looking at, and the tray keeps them coming with the window closed.

## Quick start

| Needs | Details |
|---|---|
| Windows | 10 or 11, x64 |
| [Node.js](https://nodejs.org/) | 22.15 or later on Node 22, or 24.14 or later. Other versions stop with a message. |
| Git | For repository and worktree detection |
| Agent CLIs | Any [supported agent](#supported-agents) on `PATH` |

```powershell
git clone https://github.com/Gudals0320/atrium.git
cd atrium\backend
npm install
cd ..\app
npm install
npm run real
```

`npm run real` builds the window and opens the board, with the backend on port `47800`. On first run it downloads [herdr-core](https://github.com/herdrdev/herdr-core), the terminal host, into Atrium's data folder (about 4 MB, SHA-256 checked; `PATH` and startup items are left alone). Click **+ Open project** in the middle of the empty board to open a repository (for the next one, right-click an empty spot on the board and pick **Open workspace…**), then pick an agent on the left rail to start a session.

To add a desktop shortcut, run `powershell -ExecutionPolicy Bypass -File app\scripts\make-shortcut.ps1`. To run release builds instead of the clone, run `node backend\bin\atrium.mjs install` (add `--channel dev` for pre-releases). Later updates come from **Settings › General › Update** or the tray menu; they restart only the backend and the window, and roll back if the new version fails to start.

Most of what the board does is also available from a terminal: `node backend\bin\atrium.mjs --help` lists the commands.

<details>
<summary><b>Keyboard shortcuts</b></summary>

| Key | Action |
|---|---|
| `Tab` | Switch between the canvas and My chats |
| `N` | Jump to next session that needs you |
| `Ctrl+K` / `↓` | Focus command bar |
| `Ctrl+Enter` | Send as Steer (mid-turn) from command bar |
| `Ctrl+F` / `↑` | Open Quick Find |
| `Ctrl+Shift+E` | Toggle sidebar |
| `←` / `→` | Previous / next workspace |
| `W` | New worktree session in the repo under the pointer |
| `F2` | Rename selected session |
| Hold `Space` | Fit entire board (when nothing is selected) |
| `Delete` | Close selected sessions |

</details>

## Letting agents split the work

Every agent Atrium starts gets an `atrium` command on its `PATH`, whatever the harness. With it an agent can start its own workers, message other sessions and report back, so you can tell a session to split a task across workers and let it run:

```powershell
atrium child ui --worktree ui --prompt "Build the ThemeToggle component"
atrium prompt ui "Keep the existing accent color" --steer
atrium done ok "Added ThemeToggle and unit tests (all passing)"
```

A worker can get its own git worktree, and `--peer` starts a colleague instead of a worker. When a worker finishes, `atrium done` delivers its report to the session that started it, so nobody has to poll. The board keeps track of who asked whom for what and draws it as lines between the sessions. A worker's questions go to its parent first and reach you only if the parent does not answer in time (10 minutes by default).

A worker in a worktree lands its own work: it merges your target branch, runs the tests and calls `atrium land`, which fast-forwards the target (and pushes if `.atrium/merge.json` says so). The board then closes the worker and removes its worktree. Hand a task out with `--review` when you want to look first; you land it yourself with `atrium land <worker>`. For longer efforts, `atrium plan` keeps a goal with milestones in the repository and hands its items to agents. Agents can also search past work with `atrium know` and set reminders with `atrium schedule`; `atrium help` inside a session lists the rest.

Testing and review stay with each agent's own harness. Atrium is made for trying things quickly and watching them run; when a change needs strict checks, use a harness built for that or hand the work out with `--review` and land it after your own look.

## More

- Sessions keep running when you close the window, restart the backend or update Atrium, because the terminals live in herdr-core outside the app. After a reboot they come back in place with the same conversation.
- Idle sessions sleep after 30 minutes to free memory and wake into the same conversation when you click or message them. Closed and archived sessions can be revived from the sidebar.
- Hold `Ctrl` and drag a terminal onto another to split them side by side. Memos and kanban cards can sit next to your terminals.
- The sidebar (`Ctrl+Shift+E`) and Quick Find (`Ctrl+F`) keep boards with hundreds of sessions manageable.
- Claude Code and Codex conversations you started outside the board show up in their repository, and you can continue or fork them on the board.
- The top bar shows how much of your Claude, Codex and Antigravity subscriptions you have used. When limits run tight, you can start workers with the Claude Code SDK launcher, billed to API credits.
- When a session's memory runs away, or the whole PC sits at 100% CPU for over a minute, a card tells you and you decide what to do.
- The interface, and the text agents get from the board, come in English or Korean.

### API keys

Put the API keys the board and your agents need in **Settings › Keys**: DeepSeek and OpenRouter keys for the balance in the top bar, an Anthropic key for the Claude Code SDK launcher, or any other key named like an environment variable. Each launcher can pick keys to pass to the sessions it starts; other sessions never see them. Board features read a key from Settings › Keys first and fall back to the environment Atrium was started with.

Values are encrypted with Windows DPAPI for your Windows user and stored in the board's data folder. Atrium never shows a value again, not in the window, on the phone, in logs or in the command line of a session. Adding and removing keys works only in the window on the PC. DPAPI ties the files to your Windows account, so another account or another PC cannot decrypt them, but any program running as your Windows user can. If you pick `ANTHROPIC_API_KEY` or `ANTHROPIC_AUTH_TOKEN` for a Claude Code launcher, the launcher form reminds you that Claude Code on a subscription switches to API key billing when it sees that variable.

### Outside programs (external entry)

A program running on the same PC (a chat bridge, a bot, a read-only side panel) can talk to board sessions through **Settings › External entry**: create an entry, pick the workspaces and what it may do (read, send, answer question prompts, wake), and give the program its token. It connects to `ws://127.0.0.1:<port>/entry` with `Authorization: Bearer <token>`, lists sessions with their state, queues messages on the board (a sleeping session is woken first), gets each turn's full answer as an event and answers question prompts. It cannot stop sessions, change settings or type into terminals, and it does not open from the phone or the web. Turning an entry off, deleting it or issuing a new token closes its open connections at once. The versioned contract is in [backend/ENTRY.md](backend/ENTRY.md) (Korean).

### Phone and laptop over Tailscale

<p align="center">
  <img src=".github/images/phone.png" alt="My chats on the phone: buttons for six conversations on top, the open one below with a question and answer buttons" width="300">
</p>

You can open the same board from your laptop or phone through [Tailscale](https://tailscale.com). The backend listens only on `127.0.0.1`, and `tailscale serve` forwards your tailnet to it, so the board is never on the public internet. Pair a device with a 6-digit code from **Settings › Connected devices**. On the phone you get My chats, a live terminal with a keypad for answering prompts, the command bar, voice input and push notifications when a session needs you.

<details>
<summary><b>Tailscale setup and security notes</b></summary>

1. Install Tailscale on both devices, sign in to the same tailnet, and enable **MagicDNS** and **HTTPS Certificates** in your Tailscale admin console.
2. Enable `tailscale serve` on the PC:

   ```powershell
   node backend\bin\atrium.mjs remote status
   node backend\bin\atrium.mjs remote enable --yes
   ```

3. Open the `https://<machine>.<tailnet>.ts.net/` URL printed by `remote status` on your laptop or phone, then pair with a code from **Settings › Connected devices**.

**Security notes:**
- A paired browser has the same local privileges as your Windows user. Pair only your own devices.
- Sessions use `HttpOnly; SameSite=Strict` cookies (`Secure` on HTTPS); no permanent token is stored in the browser.
- Requests are verified against `tailscale whois` and restricted to your Tailscale login by default. Do not use `tailscale funnel`.
- Pairing can also require a passkey (Windows Hello or phone).
- Manage or revoke devices anytime in **Settings › Connected devices**, the tray menu, or `node backend\bin\atrium.mjs remote block | devices rm <id> | remote disable --yes`.

</details>

## Supported agents

Atrium starts and tracks [Claude Code](https://docs.anthropic.com/en/docs/claude-code), Claude Code SDK, Codex, Antigravity, opencode, pi, DeepSeek (dsh), Hermes and OmO, as well as plain shells and one-line commands. Claude Code reports the most detail through hooks; the others are read from their terminal state. Hermes and OmO organize their own sub-agents, so they take messages but do not start board workers.

A launcher saves an agent together with its model, effort, approval mode and arguments, and your favorite launchers sit on the left rail. Paste a command line in **Settings › Launchers** to make one.

## What Atrium doesn't do

- It does not answer permission, question or trust prompts for you. You answer them in the real terminal or with the phone keypad.
- It does not edit your `~/.claude/settings.json` or other harness settings. Each session it starts gets its own settings file.
- It does not kill, pause or restart a process on its own.

## How it works

```mermaid
flowchart LR
  UI["Atrium window<br/>Electron, React Flow, xterm.js"]
  WEB["Laptop & phone<br/>Browser / PWA"]
  TS["tailscale serve<br/>HTTPS, tailnet only"]
  CLI["atrium CLI<br/>(you and your agents)"]
  B["Backend<br/>Node 22+, 127.0.0.1"]
  DB[("SQLite")]
  H["herdr-core<br/>terminal session: atrium"]
  A["Claude Code, Codex, AGY,<br/>opencode, pi, Hermes, OmO, shells"]
  UI <-->|WebSocket| B
  WEB --> TS -->|WebSocket & HTTP| B
  CLI -->|WebSocket| B
  B <-->|JSON-RPC, named pipe| H
  H --> A
  A -->|hooks & atrium CLI| B
  B --- DB
```

herdr-core owns every terminal and child process. Atrium runs its own named terminal session there and never touches your default one. The backend (`backend/`) keeps sessions, queues, links and cards in SQLite (`node:sqlite`) with a single npm dependency, `ws`. The window (`app/`) draws the canvas with React Flow and attaches `xterm.js` only to terminals in view. Agents talk to the board in plain text through the `atrium` command, so any harness that can run a shell command can take part.

## Development

```powershell
cd app
npm start            # dev profile: separate terminal session, port 47811, data in backend\.dev\
cd ..\backend
npm test             # backend unit tests
cd ..\app
npm test             # window unit tests
```

The dev profile is kept apart from your real board (port `47800`). See [CHANGELOG.md](CHANGELOG.md) for what changed in each version. Atrium is an early project, and bug reports and issues are welcome.

## Acknowledgments

- [herdr-core](https://github.com/herdrdev/herdr-core) (Apache-2.0, downloaded at runtime and not bundled in this repository) and [herdr](https://herdr.dev).
- [React Flow](https://reactflow.dev), [xterm.js](https://xtermjs.org), and [Electron](https://www.electronjs.org).
- Korean UI translation by [Qualop](https://github.com/Qualop), adapted from [Qualop/atrium-macos](https://github.com/Qualop/atrium-macos).
- Bundled fonts: Geist, JetBrains Mono, Pretendard, and Nanum Gothic Coding (SIL Open Font License 1.1).
- Claude, Codex, Antigravity, DeepSeek, Grok, Pi, Hermes, and OmO names and logos are trademarks of their respective owners, used solely to label session kinds with no affiliation or endorsement.

See [app/THIRD_PARTY_NOTICES.txt](app/THIRD_PARTY_NOTICES.txt) for full third-party notices.

## License

[MIT](LICENSE) © 2026 Gudals0320. Third-party logos and fonts remain under their respective licenses; see [app/THIRD_PARTY_NOTICES.txt](app/THIRD_PARTY_NOTICES.txt).
