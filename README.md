<p align="center">
  <img src=".github/images/banner.png" alt="Atrium" width="640">
</p>

<p align="center">
  <b>A workbench for running many CLI coding agents at once.</b><br>
  Put Claude Code, Codex, Antigravity, opencode, pi, Hermes, OmO and plain shells on one infinite canvas — see who is working and who needs you, talk to any of them from the board, and let them hand work to each other.
</p>

<p align="center">
  <img alt="Electron 45" src="https://img.shields.io/badge/Electron-45-47848F?logo=electron&logoColor=white">
  <img alt="Node.js 22.15+ or 24.14+" src="https://img.shields.io/badge/Node.js-22.15%2B%20%7C%2024.14%2B-5FA04E?logo=nodedotjs&logoColor=white">
  <img alt="Windows 10 | 11" src="https://img.shields.io/badge/platform-Windows%2010%20%7C%2011-0078D4?logo=windows&logoColor=white">
  <img alt="MIT license" src="https://img.shields.io/badge/license-MIT-1CB66D">
</p>

<p align="center">
  <b>English</b> · <a href="README.ko.md">한국어</a>
</p>

![Atrium board showing a web-app workspace with docked Claude Code and Codex terminals, an active git worktree box, a merger handoff, a memo, a kanban board, and an api workspace with live shells](.github/images/board.png)

## At a glance

| | |
|---|---|
| **What** | A Windows desktop app (plus a phone and laptop web view) that places every CLI agent session and shell you run on one infinite canvas, grouped by repository, and lets you message, link, sleep, revive and track them from there. |
| **Who** | One person running 5 to 30+ agent sessions in parallel across several repositories. |
| **Why** | AI now does most of the first 90% of a task, so you can run many tasks side by side — but the last 10% is still one human. Activity-sorted tab lists reorder constantly, background sessions disappear, and decisions agents hand back to you get buried in chat. |
| **Core idea** | A thin board: it starts sessions, connects them, shows what is happening and keeps a ledger of who handed what to whom. How work is split, tested and reviewed stays with each agent's own harness. |

**Contents:** [Why Atrium](#why-atrium) · [Design goals](#design-goals-and-non-goals) · [Features](#features) · [Supported agents](#supported-agents) · [How it works](#how-it-works) · [Getting started](#getting-started) · [CLI reference](#cli-reference) · [FAQ](#faq) · [Development](#development)

## Why Atrium

Coding agents changed the shape of the work. One task does not get faster, but you can overlap many of them like a pipeline: while one agent builds, another tests, a third researches. The bottleneck moves to the single stage that is still yours — reviewing, deciding, and finishing the last 10%.

That stage breaks down in ordinary tools:

- **Lists reorder on every event.** You cannot remember *where* a session is, only that it was "somewhere near the top a minute ago".
- **Background work disappears.** A session waiting on a permission prompt sits behind three tabs.
- **Hand-backs get buried.** Once agents start delegating to each other, the decisions and checks they need from you scroll away inside conversations.

Atrium gives every session a fixed place you choose, shows its state from across the room, and collects everything that needs a human into one place.

## Design goals and non-goals

Atrium is a **workbench, not a pipeline**. It is built for fast, exploratory work — try something, watch it run, steer it, try the next thing — with a person setting the direction. That also makes it a good place to explore multi-agent workflows: spin up a lead with workers, peers or a different harness, watch how they coordinate, and change the setup on the next run.

**Design goals**

- **See everything, all the time.** Every session you open, in every repository, is on one canvas. Nothing is hidden behind a tab; state shows as color and a moving border light.
- **Place stays put.** You decide where a session sits; status changes never move it.
- **Talk from the board.** Message any session (or many) without switching windows, queued by default, mid-turn when you choose.
- **Agents coordinate themselves.** Ask one session to "split this across workers" and it spawns, briefs and collects sub-sessions with the board's `atrium` command. The board draws the resulting tree.
- **Harness-neutral and thin.** The board only launches, connects and shows. Worktrees, tests and reviews follow each harness's own rules, so you can swap or mix Claude Code, Codex and others freely.
- **The human presses the last Enter.** Decisions handed to you become cards with a clear end state; the board never answers a prompt or kills a process for you.

**Non-goals**

- **Not a CI or QA system.** Atrium does not enforce a fixed workflow or quality gate on its own. When a change needs heavy verification, plug in a harness that is good at it, or turn on the merge bot's optional review step.
- **Does not answer terminal prompts for you.** Permission, question and trust prompts are answered by you, in the real terminal (or with the phone keypad).
- **Does not touch your harness settings.** Your `~/.claude/settings.json` and similar files are never edited; each board session gets its own settings file.
- **Not cross-platform yet.** Atrium runs on Windows 10 / 11.

## Features

### Canvas and workspaces

- **One infinite canvas** for every repository. Each repo is a region; folders under the same project group together automatically, and you can make your own groups.
- **Worktree boxes.** Every live git worktree shows as a yellow box inside its repo's region — including worktrees on other drives.
- **Zoom faces.** Up close a node is a live `xterm.js` terminal you type into; zoomed out it becomes a card with the last prompt and reply; far away, a status frame.
- **State at a glance.** Orange = agent working, yellow = needs you, green = shell running a command. Working sessions get a light that runs around the border (on, follow Windows, or off).
- **Docks.** `Ctrl`+drag a terminal onto another node's edge to split it tmux-style; pick layout presets for 2–6+ panes. Links inside a dock become divider bridges instead of lines across your screen.
- **Arrange on demand.** Layout only changes when you press arrange (per region or the whole board, with undo).
- **Memos and kanban cards** sit next to your terminals; kanban cards can link to sessions.
- **Plain shells count too.** Shell panels show the command they are running, and an agent started inside one is adopted onto the board.
- **Terminal conveniences.** Drag to copy (tables copy as Markdown), `Ctrl`+click paths and URLs, paste files as paths and images as attachments.

### Session Map (`Tab`)

![Session Map showing folder bands, Today and Earlier sections, parent-worker trees, peer chains across repositories, thin rows for sleeping workers, a summary column, and command bar tagging](.github/images/session-map.png)

Press `Tab` for an overlay of every session organized by folder, repository and depth — parent–worker trees and peer chains across harnesses, with role, state, model and current task on each card.

- Nothing folds or hides. Long-idle workers shrink to thin rows that still show name and state; a long map flows into columns so it stays a readable 2D sheet.
- The arrangement stays put while you zoom; it only changes when a new workspace appears.
- Click a card to `@tag` it in the command bar, double-click to jump to its terminal, `Alt`+drag to move it to another folder or parent.

### Talking to sessions

![Docked terminals with layout presets on top and the command bar showing a per-session delivery queue and Steer toggle](.github/images/dock.png)

- **Command bar** (`Ctrl+K` or `↓`): send to `@name`, several names, or `@all`.
- **Per-session delivery queue (default).** Messages wait until the agent's turn ends, then submit cleanly. Edit, reorder, send now or cancel while they wait.
- **Steer mid-turn.** Toggle **Steer** or press `Ctrl+Enter` to put guidance into the running turn (Claude Code, Codex, OmO; other kinds fall back to the queue).
- **Recipient prefill.** The command bar pre-tags the session you clicked or the one at the center of the screen — and leaves it blank when unsure.
- **Voice input.** A mic button transcribes speech into the input with Soniox (the key stays in the backend).
- **Answers stay in the terminal.** Atrium does not wrap prompts in modal cards: click a yellow session (or press `N`) and reply in the real terminal.
- **Thread and answer viewer** keep what you sent and let you save any reply as Markdown.

### What needs you

![To-do list opened from the top bar with a decision card with answer options, an action card with a command to copy, a check card, and an automatic card](.github/images/todo.png)

- **Top pills** across all repositories: **Needs you** (`N` jumps to the oldest wait), **Done** (finished top-level turns you have not looked at, with *Mark all read*), **To-do**, **Problems**. They hide at zero.
- **To-do cards.** When an agent hands you a decision, a command to run, a check or a "later" item (`atrium ask`, `atrium todo`), it becomes a card you finish by answering in one line, copying the command and marking done, confirming, snoozing or ignoring. Answers reach the session right away if it is waiting, otherwise with its next message.
- **Auto cards.** If a turn ends with a question or human-only work but no card, a small to-do tidy bot makes one for you.
- **Sub-session questions go to the parent first.** A worker's question prompt is answered by its parent (`atrium answer`) and only reaches you if nobody answers within a set time (default 10 minutes).
- **Windows notifications and tray.** One notification per wait, skipped when you are already looking at it; the tray keeps alerts coming with the window closed.

### Agents that coordinate

Every agent the board starts — whatever the harness — gets the same `atrium` command on `PATH` and a short guide:

```powershell
atrium child ui --worktree ui --prompt "Build the ThemeToggle component"
atrium child api-dev --peer --prompt "Add the /oauth/callback endpoint"
atrium prompt ui "Keep the existing accent color" --steer
atrium done ok "Added ThemeToggle and unit tests (all passing)"
```

- **Spawn workers and peers.** `atrium child` starts a sub-session (inheriting model, effort and permissions), optionally in its own worktree; `--peer` starts a colleague instead of a subordinate. Trees can go as deep as you like.
- **Work units, reported once.** Each delegated task is recorded on the board; the worker closes it with `atrium done ok|failed "<report>"` and the board delivers the report to the parent exactly once — no polling loops. If a worker stops without reporting, the parent is told.
- **Records, not doc sprawl.** Research, audits and hand-offs attach to the report with `--record` and land in `.atrium/records/` (outside git) instead of piling up as committed docs.
- **Knowledge search.** `atrium know "<question>"` searches the repo's docs, records, review notes, code comments and past board tasks, and returns pointers with short excerpts.
- **Schedules.** `atrium schedule "<text>" --in 2h` (or `--at`, `--every`) delivers a message at a wall-clock time, survives restarts and wakes a sleeping session.
- **Relationships on the board.** `atrium me` shows a session its parent, children and peers; `atrium relate` changes them; `atrium news` and `atrium log` keep peers in sync.
- **Quick worktree sessions for people too.** Right-click empty canvas or press `W` over a repo to start a worktree session yourself, then hand it to the merge bot from its menu.

### Merge bot and goal lanes

![Goal lane panel for a web-app repository showing the goal, milestones M1 to M3, items handed to the manager and to you, and the switch that lets the board wake the manager](.github/images/lane.png)

- **Merge bot (Settings › Bots).** When a worktree worker finishes with `atrium done ok`, the board puts it to sleep and hands its branch to a small-context **merger** session that merges into your target branch (fast-forward only on the target checkout, push off by default). Failures and decisions go straight to the parent; successful merges arrive as one summary. Configure per repo in `.atrium/merge.json`.
- **Optional review step.** Turn on `review` in `merge.json` and the merger compares the work with its brief before merging; fixes go back to the worker.
- **Goal lanes.** A repository can hold several goal lanes (`atrium plan`): a goal, milestones with criteria lines (what is true / how it is checked / evidence), items handed to workers, and a manager session that keeps the lane current. The board refuses a pass without evidence or from the session that did the work, and can wake the manager when linked work lands.
- **Doc checks.** `atrium docs` keeps project docs within size and structure budgets with non-blocking warnings.

### Keeping the PC healthy

- **Sleep and wake.** Idle repos (and long-idle sessions in busy repos) sleep after 30 minutes to free memory and wake on click or message into the same conversation, model and effort. Sessions with working children or background work stay awake; Claude Code's own scheduled wake-ups are carried over to board schedules.
- **Resource guard.** Board sessions run at below-normal priority. A memory runaway gets a badge and a card with kill, pause, sleep or mute; a whole-PC CPU at 100% for over a minute gets one card. Nothing is killed automatically.
- **Subscription usage.** Claude, Codex (with credits) and Antigravity quota windows, reset times and plans in the top bar, on the phone and via `atrium usage`, with an alert at 90%.
- **Token usage.** A settings page that totals tokens, replies, sessions and cache hit rate per harness and model (today, 7 days, 30 days, all) from local logs.
- **SDK launcher.** When subscription limits run tight, start new workers with the *Claude Code SDK* launcher, billed to API credits. The key is encrypted on this PC and never shown or written to session environments; the node shows the turn cost.

### Restart-proof sessions and history

- **Sessions survive restarts.** Terminals live in [herdr-core](https://github.com/herdrdev/herdr-core), outside the app. Close the window, restart the backend, update Atrium or reboot the PC — sessions come back in place with the same conversation ID.
- **Revive anything.** Closed, archived, ended or sleeping sessions come back with their conversation, children and role links from the sidebar or `atrium revive`.
- **Archive or delete.** Closing a node archives it (reopen from the archive box) or deletes it (conversation log to the recycle bin).
- **Outside conversations.** Claude Code and Codex conversations started outside the board appear in their repo as read-only cards; free Claude Code conversations can be continued on the board, Codex app conversations forked. Claude desktop app conversations can be imported as copies.

### Sidebar and Quick Find

![Slim sidebar at high resolution showing a collapsed folder keeping active and needs-you sessions pinned underneath, alongside the Ctrl+F Quick Find overlay](.github/images/sidebar.png)

- **Sidebar** (`Ctrl+Shift+E`) for hundreds of sessions: folders, repos and sessions in stable name order. Collapsed groups keep working and needs-you sessions pinned underneath.
- **Quick Find** (`Ctrl+F`) searches session names, prompts, questions, replies, memos and kanban cards.

### Remote and phone over Tailscale

<table>
  <tr>
    <td width="68%" valign="top"><img src=".github/images/remote.png" alt="Atrium board opened in a laptop browser over Tailscale"></td>
    <td width="32%" valign="top"><img src=".github/images/phone.png" alt="Atrium phone Session Map with Today and Earlier tabs and representative usage pill"></td>
  </tr>
  <tr>
    <td align="center"><sub>Same board in a laptop browser over Tailscale.</sub></td>
    <td align="center"><sub>Phone PWA opens straight to the Session Map.</sub></td>
  </tr>
</table>

Open the same board from a laptop or phone over [Tailscale](https://tailscale.com) only — it is never exposed to the public internet. The backend stays on `127.0.0.1`; `tailscale serve` forwards tailnet HTTPS to it.

- **Pair with a 6-digit code** in **Settings › Connected devices**. Sessions are bound to the paired Tailscale device, with an optional passkey check (Windows Hello or phone).
- **Phone page (PWA)** with Home, Sessions and Map tabs, a live terminal, a touch keypad (arrows, Enter, Esc, Tab, Space, 1–4) to answer prompts in any harness, queue and steer, voice input, and Web Push when a lead's work cycle ends or a session needs you.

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
- Manage or revoke devices anytime in **Settings › Connected devices**, the tray menu, or `node backend\bin\atrium.mjs remote block | devices rm <id> | remote disable --yes`.

</details>

### Language

The interface is English (default) or Korean. The board language also sets the text agents see from the `atrium` command, notices and bots; each session keeps the language it was started in.

## Supported agents

| Agent | Launcher | How the board reads it | Notes |
|---|---|---|---|
| [Claude Code](https://docs.anthropic.com/en/docs/claude-code) | `claude` | Terminal state + HTTP hooks (question, last reply, errors) through a per-session settings file | Gets the `atrium` plugin and skill; steering; subagent progress chips |
| Claude Code SDK | `claude-sdk` | Board relay over `claude -p` stream-json | Billed to API credits; conversation view and turn cost on the node |
| Codex | `codex` | Terminal state + Codex logs | Steering; subagent chips; usage and credits |
| Antigravity | `agy` | Terminal state | Usage windows |
| opencode | `opencode` | Terminal state | |
| pi | `pi` | Terminal state | Model list from `pi --list-models` |
| DeepSeek (dsh) | `dsh` | Terminal state | |
| Hermes | `hermes` | Terminal state + inner progress | Self-orchestrating: no board child verbs; queue-only input |
| OmO | `omo` | Terminal state + inner progress | Self-orchestrating; queue and steering |
| Shell / command | `shell`, `command` | Prompt detection + child processes | Shows the running command |

A launcher is a harness plus model, effort, approval mode, arguments and environment; the left rail holds your favorite launchers. Paste a command line in **Settings › Launchers** to build one.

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

- **herdr-core** owns every terminal and child process outside Atrium, so sessions survive app restarts and updates. Atrium runs its own named terminal session and never touches your default one.
- **Backend** (`backend/`) tracks session state, delivery queues, links, work units, to-do cards, lanes, schedules, usage and remote serving in SQLite (`node:sqlite`), with one npm dependency (`ws`).
- **Window** (`app/`) renders the canvas and Session Map with React Flow and attaches `xterm.js` only to terminals in view.
- **Agents talk to the board in plain text** through the `atrium` command; structure (tasks, reports, links) lives in the board's database, so any harness that can run a shell command can take part.

## Getting started

### Requirements

Atrium runs on **Windows 10 / 11 (x64)**.

| Dependency | Details |
|---|---|
| [Node.js](https://nodejs.org/) | 22.15 or later on Node 22, or 24.14 or later (tested on 22.15, 22.16, 22.23, 24.14, 24.19 and 25.9). Other versions stop with a message: 22.14 and earlier cannot read compressed Codex history, 22.13 crashes in folders with non-ASCII names, and 24.10 to 24.13 crash there too. |
| [herdr-core](https://github.com/herdrdev/herdr-core) | Auto-downloaded on first run (pinned `0.1.20`, ~4 MB, SHA-256 verified) into Atrium's data folder. Does not touch `PATH` or startup items. |
| Git | Used for repository and worktree detection. |
| Agent CLIs | Any supported CLI on `PATH` (see [Supported agents](#supported-agents)). |
| Optional | [Tailscale](https://tailscale.com) for laptop and phone access; a Soniox key for voice input. |

### Run from source

```powershell
git clone https://github.com/Gudals0320/atrium.git
cd atrium\backend
npm install
cd ..\app
npm install
npm run real
```

`npm run real` builds the window and opens the board (starting the backend on port `47800` and downloading `herdr-core` on first run). Click **+** at the top left to open a repository, then pick a launcher on the left rail to start a session.

Create a desktop shortcut:

```powershell
powershell -ExecutionPolicy Bypass -File app\scripts\make-shortcut.ps1
```

### Install releases and in-app updates

Install the latest GitHub release into `%LOCALAPPDATA%\atrium\versions` (after `npm install` in `backend`):

```powershell
node backend\bin\atrium.mjs install
# Or track pre-release builds from the dev branch:
node backend\bin\atrium.mjs install --channel dev
```

When a new release is available, update from **Settings › General › Update** or the tray menu. Only the backend and window restart — running terminals stay alive in `herdr-core`, and failed starts roll back automatically.

### Keyboard shortcuts

| Key | Action |
|---|---|
| `Tab` | Toggle Session Map |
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

<details>
<summary><b>Upgrading from earlier versions (model connections removed, herdr migration)</b></summary>

- **Model connections removed.** The Settings › Connections feature was removed; any stored connection entries are ignored. Launchers keep their own `env` and arguments (for example, `ANTHROPIC_BASE_URL` in a Claude launcher's env still works), so put custom endpoints or auth variables directly in the launcher's env or your user environment.
- **Boards from Atrium 0.1.7 or earlier (`herdr`).** Boards that previously ran on [herdr](https://herdr.dev) migrate automatically to `herdr-core` on first start. Idle sessions move right away with their conversation, layout, and links intact; busy sessions wait until idle. Progress is shown in **Settings › Terminal**.

</details>

## CLI reference

### For you: `node backend\bin\atrium.mjs <command>`

`--help` lists every verb. The most used:

| Command | Purpose |
|---|---|
| `spawn <folder> [--launcher l] [--name n] [--model m] [--kind shell]` | Start a session |
| `ls`, `inbox`, `get <name>` | List sessions, waiting prompts, or full session detail |
| `send @name [@name…] <text> [--wait]` | Queue a prompt (`@all` targets every agent) |
| `link <a> <b> --role worker`, `unlink` | Link or unlink two sessions |
| `dock <a> <b>`, `dock layout <preset> <a> <b> …` | Dock panes and apply split layouts |
| `arrange --all --apply` | Arrange the board along links |
| `sleep`, `wake`, `closed`, `reopen` | Sleep, wake and reopen closed sessions |
| `usage`, `res`, `resources`, `docs`, `know` | Usage, memory/CPU, doc checks, knowledge search |
| `remote status`, `remote log`, `devices` | Manage Tailscale remote access |
| `install`, `update [--channel dev]` | Install and update releases |
| `kill <name> --yes` | Close a session |

### For agents: `atrium <verb>` inside a board session

| Verb | Purpose |
|---|---|
| `child <name> [--peer] [--worktree w] [--launcher l] --prompt "…"` | Start a worker or peer |
| `prompt <name> "…" [--steer] [--wait]`, `wait`, `read` | Message, wait for, or read another session |
| `done ok|failed "<report>" [--record file]` | Close the current task and report to the parent once |
| `me`, `relate`, `children`, `news`, `log` | Relationships and peer updates |
| `ask`, `todo`, `answer` | Hand a decision or action to the human; answer a worker's question |
| `know "<question>"` | Search the repo's docs, records and past work |
| `schedule "<text>" --in 2h` | Come back later |
| `plan …`, `item`, `items`, `guide lane` | Goal lanes and items |
| `models`, `usage`, `docs`, `wake`, `revive`, `fork` | Pick models, check usage and docs, wake or revive sessions |

Run `atrium help --json` inside a session for the full, versioned contract.

## FAQ

**What is Atrium, in one sentence?**
A Windows desktop board that shows all your CLI coding-agent sessions on one infinite canvas and lets you (and the agents) start, connect, message and track them from there.

**Why was it built?**
To keep many parallel agent sessions manageable for one person: fixed places instead of reordering lists, state visible from afar, and every decision or check handed back to the human collected as a card instead of lost in chat.

**Is it a CI, QA or orchestration framework?**
No. The board deliberately stays thin and leaves the "how" of the work — splitting, testing, reviewing — to each agent's harness. That keeps it fast for experiments and lets you mix harnesses. For stricter verification, combine it with a harness built for that and the merge bot's optional review step.

**Which agents does it support?**
Claude Code (interactive and SDK), Codex, Antigravity, opencode, pi, DeepSeek (dsh), Hermes, OmO, plus plain shells and one-line commands. Claude Code gives the richest detail through hooks; the others are read from terminal state.

**Does it answer prompts or approve actions for me?**
No. It points to where a session is waiting; you answer in the real terminal or with the phone keypad. Trust prompts are never accepted on your behalf.

**Does it change my Claude Code or Codex settings?**
No. Each board session gets its own settings file passed with `--settings`; your user settings and skill folders are not edited.

**What happens when I close the app or update it?**
Sessions keep running in herdr-core and reattach when the window comes back. Updates swap only the backend and window, and roll back automatically if the new version fails to start.

**Does it run on macOS or Linux?**
Not at the moment; Atrium targets Windows 10 / 11.

**Is remote access safe?**
Remote access is equivalent to opening a shell as your Windows user, so it is limited to your own tailnet via `tailscale serve`, bound to paired devices, uses HttpOnly sessions and can require a passkey. Never expose it with `tailscale funnel`.

## Development

```powershell
cd app
npm start            # dev profile: separate terminal session, port 47811, data in backend\.dev\
cd ..\backend
npm test             # backend unit tests
cd ..\app
npm test             # window unit tests
```

The dev profile is isolated from your real board (`atrium`, port `47800`). Screenshots in this README are taken on an isolated demo board with made-up repositories by the README shot script in `app/test/e2e/` (`seed`, `shoot`, `publish`, `clean`).

See [CHANGELOG.md](CHANGELOG.md) for the stage-by-stage history. Atrium is an active early project — bug reports and issues are welcome.

## Acknowledgments

- [herdr-core](https://github.com/herdrdev/herdr-core) (Apache-2.0, downloaded at runtime and not bundled in this repository) and [herdr](https://herdr.dev).
- [React Flow](https://reactflow.dev), [xterm.js](https://xtermjs.org), and [Electron](https://www.electronjs.org).
- Korean UI translation by [Qualop](https://github.com/Qualop), adapted from [Qualop/atrium-macos](https://github.com/Qualop/atrium-macos).
- Bundled fonts: Geist, JetBrains Mono, Pretendard, and Nanum Gothic Coding (SIL Open Font License 1.1).
- Claude, Codex, Antigravity, DeepSeek, Grok, Pi, Hermes, and OmO names and logos are trademarks of their respective owners, used solely to label session kinds with no affiliation or endorsement.

See [app/THIRD_PARTY_NOTICES.txt](app/THIRD_PARTY_NOTICES.txt) for full third-party notices.

## License

[MIT](LICENSE) © 2026 Gudals0320. Third-party logos and fonts remain under their respective licenses; see [app/THIRD_PARTY_NOTICES.txt](app/THIRD_PARTY_NOTICES.txt).
