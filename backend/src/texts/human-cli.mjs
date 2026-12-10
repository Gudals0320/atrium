// P422 사람 CLI 글 사전(atrium.mjs·atrium-features·atrium-fmt·client.mjs·main.mjs): 사람이 읽는 CLI 출력, 도움말, 백엔드 찾기·띄우기 오류.
// ko 값은 P422 전 한국어 글 그대로다(한국어 판에서 바뀌는 것이 없게). 명령 이름·플래그·--json 출력은 언어와 상관없다.
// 함수 값의 vars는 원시 값(글·수·참거짓)만 받는다(p416 시험이 빈 vars로 부른다).
export const TEXTS = {
  en: {
    help: ({ features }) => `atrium [--dev] [--json] <command>
  backend start|stop|status               Start, stop or check the backend (start also starts the terminal server if it is not running)
  status                                  State and versions of the backend and the board's own terminal server (herdr-core)
  devices [code|rm <id>]                  List paired browsers, issue a device pairing code, unpair a device
  remote status|guide                     Check Tailscale remote access and show how to set it up (changes nothing)
  remote block|allow                      Block or allow remote access. Blocking refuses paired devices and Tailscale requests but keeps the serve setup
  remote log [--limit n]                  Remote connection log (pairing, connects and disconnects, refusals and why)
  remote push-test [device]               Send a test notification to devices with notifications on (or to one device)
  remote errors [--since 1d] [--json]     Phone screen errors and failures grouped by kind (count, what was happening)
  devices kick <id>                       Drop a device's current connection (it can connect again)
  remote enable|disable [--yes] [--https-port n]   Start or stop tailscale serve (runs only with --yes; never uses funnel)
  terminal start|stop|restart [--yes]     Start, stop or restart the board's own terminal server
  terminal status                         Terminal server check (executable, version, old board migration progress)
  spawn <folder> [--launcher launcher] [--name n] [--prompt text] [--model m] [--effort e] [--mode permission-mode] [--kind kind|shell] [--args "args"]   With --launcher, starts from that launcher and the values you give override it (P33)
  spawn --machine <machine> [--cwd '<remote folder>'] [--launcher l] [--name n] [--prompt text] [--model m] [--mode permission-mode]   AGY session on a remote machine (Settings › Developer › Remote machines; the machine is registered and connected). --cwd is a path there (quote ~; default: its home)
  launchers                               Launchers (favorite order, agent kind, command preview)
  ls [--ws project]                       Sessions and their state, by project
  resources [--days 7]                    Runaway watch log (alert counts and kinds, heaviest processes, what you chose, P341)
  ws                                      Projects with counts of sessions, working, needs you and done
  ws open <folder> | ws close <name|key> [--yes] [--after archive|delete] | ws select <name|key>   Create an empty project, remove one from the board (with sessions, --after archives or deletes them all), pick the current project
  get <name>                              Session details (question, last answer, recent terminal screen, Git, delivery state)
  watch [--seconds n]                     Live state changes, hooks and delivery events
  send @name [@name...] <text> [--wait] [--ws project]   Send text. @all is every agent session on the canvas (only that project with --ws). --wait waits for confirmation
  cancel <delivery ID>                    Cancel a request that is still waiting to be sent
  deliveries [name]                       Delivery log
  inbox                                   Needs you (waiting, trust_wait), done and problems
  last <name>                             Show the whole last answer
  messages <name> [--after seq]           Conversation log (prompts, answers, tool calls)
  events [name] [--limit n]               Board event log
  screen <name> [--text]                  Current terminal screen (pane.read)
  attach <name> [--cols c --rows r] [--seconds s] [--input text] [--raw]   Receive controller frames
  input <name> <text>                     Type into the terminal through the controller (understands \\e \\r \\n \\t \\xNN)
  answer <name> <number|reject|amend> [--text text] [--picks 1,3]   Answer an approval card (PLAN section 4 A1)
  seen <name>                             Mark as seen
  kill <name> [--yes] [--worktree keep|remove] End a session the board started. A claude -w session keeps its worktree; remove deletes the worktree and branch (P71)
  rename <name> <new name> | rename <name> --clear   Rename a session on the board, or undo it. The agent address stays, and both @new-name and the old address work
  trust <folder>                          Predict whether the folder trust dialog will show (reads ~/.claude.json only)
  board [--ws project]                    Board layout (only that project's area with --ws)
  changes [--minutes n]                   Changes since you last checked, or in the last n minutes
  brief <name>                            Summary for picking work back up (last prompt and answer, state, question)
  res                                     Resource use (memory per session, terminal controller processes, how many run at once)
  usage [--json]                          Subscription usage (Claude, Codex and AGY limit windows, time to reset, credits)
  know "<question>" --ws repo [-k N] [--kind kind] [--before time|commit] · know --for <path|word> [...] --ws repo · know open <pointer> --ws repo · know unit <PNNN> --ws repo · know build --ws repo [--full] · know --usage [--since date|7d]   Search work knowledge and see how it is used (P364)
  docs [init|on|off] [--ws repo] [--only brief,arch,plan]   Docs check results (P257). on makes .atrium/ (runtime folders outside git) and turns the check on, off turns it off. init writes .atrium/BRIEF, ARCH and PLAN templates (missing files only) and docs.json (P346)
  sleep [<repo>]                          Put a project's agent sessions (Claude Code, Codex, opencode, pi, AGY) to sleep. Without a repo, every idle project
  wake <repo|name>                        Resume the existing conversation. A repo wakes all its sleeping sessions; a name wakes that session (or its project, if the whole project is asleep)
  sleep-status                            Why each project and session is kept from auto-sleep, idle time, sleeping sessions and sleep scope (repo, session)
  links                                   Links between sessions (delegated work, roles, spawned sessions)
  link <A> <B> --role role                Link A → B on the board (F2). A is not told; it shows in A's atrium me (P263)
  unlink <link ID> [--yes]                Remove a link (the requesting session is not told, P263)
  linklog <link ID>                       Requests and answers between the linked sessions
  kinds                                   Agent kinds the terminal knows and whether each is installed on this PC
  search <text>                           Search names, projects, questions, prompts, answers, memos and kanban
  dock <A> <B> [--side right|left|top|bottom] [--at leaf|dock] | dock rm <name>   Dock A on an edge of B (leaf: split B in half, dock: beside B's whole window group), or undock it (P6a, P17)
  dock layout <preset> <A> <B> ...        Group the chosen cards in a split layout (main-left, grid, row, col and more)
  dock workers <lead> [--preset <preset>] Group a lead's sub-sessions (workers) at once, in a layout that fits their number, even across worktrees (P68)
  size <name> [<size>] [--dir wide|tall] [--aspect 16:9|4:3|free] [--level large|normal|small]   Card size (P73: direction × aspect × level; for a card in a window group, the whole group). <size>: wide-large, wide43-normal, tall-small and so on; the old large|normal|small set the level only
  arrange <project> [--apply] [--undo]    Arrange by links (preview, apply, undo once)
  arrange --all [--apply] [--undo]        Arrange the cards in each project, then lay out all project areas again
${features}
  closed [--ws project]                   Closed sessions (they can be reopened)
  reopen <name|ID> [--model m]            Reopen a closed session (Claude Code resumes the existing conversation)
  dismiss <name|ID>                       Archive a closed session
  archive <conversation ID|name> [--ws w --old [--days n] --yes]   Archive a conversation outside the board or a closed session. --old takes that repo's old ones (P10)
  unarchive <conversation ID|name>        Restore from the archive
  archived [--ws project]                 Archived sessions and conversations outside the board
  convos [--ws project]                   Claude Code and Codex conversations outside the board in open projects, and where each is in use
  open-convo <conversation ID> [--model m] [--fork] Resume a conversation that is not in use elsewhere on the board, with the same ID (fork Codex app conversations with --fork)
  tree                                    Sub-session tree (parent, depth, role). For atrium inside a board session (prompt, wait, read, child and more), see bin/atrium-child.mjs
  convo-nodes                             Cards for conversations outside the board, and the lines showing who spawned what
  classify                                Conversation counts by class (board, archived, to clean up, running, desktop and more)
  missed                                  Conversations to clean up (their folder is gone, or they were made in an app test folder)
  missed rm (--all | --folder <folder> | <conversation ID>...) [--yes]   Move conversation logs to the recycle bin (without --yes, only shows the count and size)
  import-desktop --list                   Import candidates from the desktop app (Code tab): state per repo, default picks, running or not
  import-desktop --all | <app session ID>...   Copy the default picks or the given conversations in as sleeping board sessions
  call <method> [JSON]                    Call a board API method directly
  install [--channel stable|dev] [--shortcut <folder>] [--no-shortcut]   Install the latest release (dev: including dev builds) into the install folder and make a desktop shortcut (P69, P70)
  update [--check] [--channel stable|dev] [--yes]   Check for a new release and update. The channel follows the board setting updateChannel; --channel changes it for this run only. Restarts only the backend; terminal sessions stay (P69, P70)`,
    featuresHelp: `  --- Answers, memos, kanban, repeating work ---
  output <name> [--turn n] [--list] [--save]   Show an answer: the last one or the nth (-1: last). --list: list answers, --save: save as .md in outputs/ in the board data folder
  thread [--limit n] [--before seq]  Command bar history (text sent, delivery state per target, done reports)
  memo | memo add <text> [--ws w] [--x n --y n --w n --h n] | memo set <ID> [--body text] [--x …] [--ws w|-] | memo rm <ID> [--yes]   Memo cards (\\n is a line break)
  kanban | kanban add [title] [--columns To do,Doing,Done] [--ws w] | kanban rm <ID> [--yes]   Kanban cards (one column makes a checklist)
  kanban card <ID> <text> [--column column] [--session name] | kanban move <ID> <card> <column> | kanban link <ID> <card> <name|-> | kanban op <ID> <JSON> [--yes]
  loop | loop add @name <prompt> (--every 1m | --idle | --match text [--source answer|screen|any]) [--runs n] [--for 10m] [--until text] [--no-immediate] [--yes]
  loop pause|resume|rm <ID>         Pause, resume or delete repeating work
  mission                           Work map (who delegates work to whom, between you and the sessions)
  settings | settings set <key> <value>  Board settings (tray on|off: keep running in the tray after the window closes)`,
    // 공통
    none: '(none)',
    confirmHead: ({ message }) => `Confirmation needed: ${message}`,
    confirmYes: 'Run again with --yes to continue',
    errNoProject: ({ ws }) => `No such project: ${ws}`,
    errUnknownCommand: ({ cmd, help }) => `Unknown command: ${cmd}\n${help}`,
    deliveryLine: ({ ts, name, id, status, reason }) => `${ts} delivery ${name} ${id} ${status}${reason ? `(${reason})` : ''}`,
    adoptedParen: ' (adopted)',
    canOpen: 'can open',
    // 응답 필요 줄(atrium-fmt fmtAsk)
    askQuestion: ({ qs }) => `Question: ${qs}`,
    askMulti: ' (multiple)',
    askPlan: ({ plan }) => `Plan approval: ${plan}`,
    askUnknownDialog: 'Unknown dialog (check the screen)',
    askScreen: 'Waiting for an answer on screen (read the question with atrium read)',
    askChoices: ({ list }) => `  Choices: ${list}`,
    askPermissionBare: 'Permission request (see the screen for details: atrium read)',
    askPermission: ({ what, question, ch }) => `Permission request${what ? ` ${what}` : ''}${question ? ` — "${question}"` : ''}${ch || ''}`,
    // 세션 줄(atrium-fmt fmtSession)
    nameAddr: ({ name, address }) => `${name} (address ${address})`,
    shRunning: ({ cmd, procs }) => `running: ${cmd}${procs != null ? ` [${procs}]` : ''}`,
    shPrompt: 'at prompt',
    shellTag: ({ adopted }) => `(shell${adopted ? ', adopted' : ''})`,
    elsewhereShort: ({ root }) => ` ↪ elsewhere: ${root}`,
    markDone: 'done',
    markQuiet: 'quiet',
    markDelivering: ({ n }) => `delivering ${n}`,
    markInterrupted: 'turn cut by restart',
    whoAdopted: 'adopted',
    whoWorktree: ({ branch }) => `worktree ${branch}`,
    lineWaiting: ({ ask, ago }) => `\n         ↳ ${ask} (waiting ${ago})`,
    lineTrust: ({ predicted, seen }) => `\n         ↳ Waiting at the trust dialog (expected: ${predicted ? 'yes' : 'no'}, seen on screen: ${seen ? 'yes' : 'no'}). Answer in the terminal`,
    lineError: ({ error }) => `\n         ↳ error ${error}`,
    lineExited: ({ kind, reason, declined }) => `\n         ↳ exited: ${kind}${reason ? ` (${reason})` : ''}${declined ? ' — ended because the folder was not trusted' : ''}`,
    lineLastAnswer: ({ text }) => `\n         ↳ last answer: ${text}`,
    lineElsewhere: ({ repo, root }) => `\n         ↳ working in another ${repo ? 'repo' : 'folder'}: ${root}`,
    // status
    stBackend: ({ pid, port, profile, dataDir, sessions }) => `Backend pid=${pid} port=${port} profile=${profile} data=${dataDir} sessions=${sessions}`,
    stPrevRun: ({ clean, secs }) => `  Previous run: ${clean ? 'clean shutdown' : 'did not shut down cleanly'}, down for ${secs}s (session screens may show hook connection errors from that time)`,
    stWeb: ({ url, built, devices }) => `  Web address=${url}${built ? '' : ' (no app/dist: cd app && npm run build)'} paired devices=${devices}`,
    stTerminal: ({ hc, session, running, connected, serverPid, cli }) => `Terminal (herdr-core ${hc}) session=${session} running=${running} connected=${connected} server pid=${serverPid} CLI=${cli}`,
    stCompat: ({ protocol, ok, has, problems }) => `  protocol=${protocol} compatible=${ok}${has ? ' problems: ' + problems : ''}`,
    stExe: ({ path, hasMissing, missing }) => `  executable=${path || '(none)'}${hasMissing ? ` (not ready: ${missing})` : ''}`,
    stWarn: ({ text }) => `  Warning: ${text}`,
    stMigration: ({ state, moved, total, waiting, failed }) => `  Old board migration: ${state} moved ${moved}/${total}${waiting ? ` waiting ${waiting}` : ''}${failed ? ` failed ${failed}` : ''}`,
    stRelay: ({ json }) => `  Attached controllers: ${json}`,
    // spawn
    errSpawnFolder: 'Give a folder: atrium spawn <folder>',
    errSpawnMachine: "Give a machine name: atrium spawn --machine <machine> [--cwd '<remote folder>']",
    spawned: ({ name, kind, flavor, sessionId, paneId, command, needsTrust, trustedBy, argv, resume, machine }) => `Started: ${name} (${kind}${flavor ? `/${flavor}` : ''}, ${sessionId})${machine ? ` on ${machine}` : ''} pane ${paneId}${command ? `\n  typed command: ${command}` : ''}\n  trust dialog expected: ${needsTrust == null ? 'not predicted' : needsTrust ? 'yes' : `no (trusted folder ${trustedBy})`}\n  run: ${argv}${resume != null ? `\n  resume registered: ${resume}` : ''}`,
    // resources
    resHead: ({ days, alerts, byKind, byType, ends, medianSec }) => `Last ${days} days: ${alerts} alerts (${byKind}), by rule ${byType}, ${ends} ended (median length ${medianSec != null ? medianSec + 's' : '-'})`,
    resRule: ({ memGB, growMin, pc, pcPct, pcSec, detect }) => `  Rules: memory ${memGB}GB, growth ${growMin} min${pc ? `, whole-PC CPU at ${pcPct}% or more for ${pcSec}s` : ''}${detect ? '' : ' (detection off)'}`,
    resTop: ({ list }) => `  Heaviest processes: ${list}`,
    resActions: ({ list }) => `  What you chose: ${list}`,
    // launchers·ls·ws·inbox·last·send·deliveries
    shellParen: '(shell)',
    noSessions: '(no sessions)',
    noProjectGroup: '(no project)',
    noProjects: '(no projects)',
    wsRow: ({ mark, name, sessions, shells, working, needsYou, review, repo, root }) => `${mark} ${name} sessions ${sessions} (shells ${shells}) working ${working} needs you ${needsYou} done ${review}  ${repo ? 'repo' : 'folder'} ${root}`,
    inboxNeedsYou: ({ n }) => `Needs you ${n}`,
    inboxDone: ({ n }) => `Done ${n}`,
    inboxProblems: ({ n }) => `Problems ${n}`,
    lastAnswer: ({ name, at, answer }) => `${name} last answer (${at}):\n${answer ?? '(none)'}`,
    timedOut: ({ ids }) => `Timed out: ${ids}`,
    deliveryRow: ({ ts, id, name, status, reason, attempts, confirmedMs, text }) => `${ts} ${id} ${name} ${status} ${reason} attempts ${attempts} ${confirmedMs != null ? `confirmed +${confirmedMs}ms` : ''}  "${text}"`,
    // rename·changes·wake
    errRenameUsage: 'Usage: atrium rename <name> <new name> | atrium rename <name> --clear',
    renamed: ({ from, name, label, address }) => `${from} → ${name}${label ? ` (address ${address})` : ''}`,
    renameNoChange: ({ name }) => `No change: ${name}`,
    changesHead: ({ since, n }) => `${n} events since ${since}`,
    stillOpen: ' (still waiting)',
    errWakeUsage: 'Give a repo or session name to wake: atrium wake <repo|name>',
    // devices
    deviceCode: ({ code, until }) => `Device pairing code ${code} (valid until ${until}, single use)`,
    deviceRow: ({ id, name, created, last, needsRepair, sessions, needsPasskey, passkey }) => `${id}  ${name}  paired ${created}  last seen ${last}${needsRepair ? '  needs pairing again (token device from before P56; remove it with devices rm)' : `  logins ${sessions}${needsPasskey ? '  passkey needed (on next visit)' : !passkey ? '  no passkey' : ''}`}`,
    deviceRequest: ({ id, name, check }) => `Pairing request ${id} ${name} check ${check}`,
    noDevices: 'No paired devices',
    // links·kinds
    noLinks: '(no links)',
    linkRow: ({ id, from, to, role, spawned, observed, count, lastText, lastKind, ago }) => `${id} @${from} → @${to}${role ? ` role="${role}"` : ''}${spawned ? ' [spawned]' : ''}${observed ? ' [assigned]' : ''} ${count} items${lastText ? `  last instruction "${lastText}"` : ''}${lastKind ? ` (${lastKind} ${ago} ago)` : ''}`,
    kindRow: ({ kind, installed, path }) => `${kind} ${installed ? `installed ${path}` : '-'}`,
    // closed·archived·convos·convo-nodes
    noClosed: '(no closed sessions)',
    archivedHead: ({ name, n }) => `${name} (${n} archived)`,
    archivedSession: ({ name, ts, auto, id }) => `  session ${name} ${ts} ${auto ? 'auto' : 'manual'}  ${id}`,
    archivedConvo: ({ id, ts, auto, title }) => `  convo ${id}  ${ts} ${auto ? 'auto' : 'manual'}  ${title}`,
    noConvos: '(no conversations outside the board)',
    nodeRow: ({ id, ws, block, x, y, subs, bind, spawned, onCanvas, spawnLabel, title }) => `${id}  ${ws} ${block} (${x},${y}) subagents ${subs} ${bind}${spawned ? `spawned from ${onCanvas ? '(line)' : spawnLabel} ` : ''}${title}`,
    nodeEdge: ({ from, to, via, name, by }) => `line ${from} → ${to} (${via}${name ? ` ${name}` : ''}, ${by})`,
    // missed
    missedFolder: ({ folder, count, size }) => `  ${folder}  ${count} convos ${size}`,
    missedHead: ({ count, size }) => `missed (conversations to delete) ${count}, ${size}`,
    missedGroup: ({ folder, why, count, size, ts }) => `${folder}  [${why}] ${count} convos ${size} ${ts}`,
    // import-desktop
    impNew: 'new',
    impImported: 'imported',
    impMore: 'used since import',
    impOnBoard: 'on board',
    impNoTranscript: 'no transcript',
    impNoFolder: 'no folder',
    impResult: ({ imported, skipped, total }) => `Imported ${imported}, skipped ${skipped} (picked ${total})`,
    impRow: ({ name, gen, repoFolder, cwd, title, running, hasReplaced, replaced }) => `  + @${name}  generation ${gen}  ${repoFolder ? 'from the repo folder ' : ''}${cwd}  ${title}${running ? '  (running in the app: the turn in progress may be missing)' : ''}${hasReplaced ? `  [launcher values: ${replaced}]` : ''}`,
    impHead: ({ total, picked, running }) => `Desktop app sessions ${total} (archived excluded), picked by default ${picked}, running now ${running}`,
    impUnknownFolder: '(folder unknown)',
    impItem: ({ pick, id, label, running, ts, title, repoFolder, hasMore, prompts, answers }) => `  ${pick ? '[x]' : '[ ]'} ${id}  ${label} ${running ? 'running ' : ''}${ts}  ${title}${repoFolder ? '  (no worktree → repo folder)' : ''}${hasMore ? `  (+${prompts} prompts, ${answers} answers)` : ''}`,
    // tree·search
    treeHead: ({ total }) => `Sub-sessions ${total} (no limit, P36)`,
    treeRow: ({ indent, name, label, depth, state, role, adopted, sub, peers }) => `${indent}@${name}${label ? ` (board name ${label})` : ''} depth ${depth} ${state}${role ? ` "${role}"` : adopted ? ' (adopted)' : sub ? ' (sub)' : ''}${peers ? ` peers: ${peers}` : ''}`,
    searchNone: '(no matches)',
    searchProject: '[project]',
    field_name: 'name', field_workspace: 'project', field_ask: 'question', field_prompt: 'prompt', field_answer: 'answer', field_history: 'past prompt', field_reply: 'past answer', field_linked: 'received prompt', field_output: 'output', field_memo: 'memo', field_kanban: 'kanban', field_card: 'card',
    // arrange
    arrangeRegion: ({ key, fx, fy, tx, ty, tw, th }) => `area ${key} (${fx},${fy}) → (${tx},${ty}) ${tw}x${th}`,
    arrangeAppliedAll: 'Applied (undo once with arrange --all --undo)',
    arrangeApplied: 'Applied (undo once with arrange --undo)',
    arrangePreview: 'Preview (apply with --apply)',
    // watch·attach
    watchSubscribed: ({ ts, n }) => `${ts} subscribed. ${n} sessions`,
    hookAnswer: ({ text }) => ` answer="${text}"`,
    watchDelivery: ({ ts, name, id, status, reason }) => `${ts} ${name}   delivery ${id} ${status}${reason ? `(${reason})` : ''}`,
    watchTerminal: ({ ts, connected, expected }) => `${ts} terminal server ${connected ? 'connected' : 'disconnected'}${expected ? ' (stopped on purpose)' : ''}`,
    watchMigrate: ({ ts, state, moved, total, waiting }) => `${ts} old board migration ${state} moved ${moved}/${total}${waiting ? ` waiting ${waiting}` : ''}`,
    watchLink: ({ ts, id, kind, text }) => `${ts} link ${id} ${kind}${text ? ` "${text}"` : ''}`,
    attachDetached: ({ ts, reason }) => `${ts} detached: ${reason}`,
    attachAttached: ({ ts, pid, pane, cols, rows }) => `${ts} attached: controller pid=${pid} pane ${pane} ${cols}x${rows}`,
    attachInput: ({ ts, json }) => `${ts} input sent ${json}`,
    attachFrames: ({ n, full, bytes }) => `${n} frames, ${full} full frames, ${bytes}B total`,
    attachRough: ({ text }) => `--- rough screen built from the received frames ---\n${text}`,
    // atrium-features
    outHead: ({ name, count, source, ws }) => `@${name} ${count} turns (source ${source}, project ${ws})`,
    outRow: ({ turn, long, chars, prompt, head }) => `  #${turn} ${long ? '[long answer] ' : ''}${chars} chars  prompt "${prompt}"  → ${head || '(no answer)'}`,
    noAnswer: '(no answer)',
    outTurn: ({ turn, long, time, prompt, markdown }) => `--- turn ${turn}${long ? ' (long answer: open the output view)' : ''} ${time}\nPrompt: ${prompt}\n---\n${markdown}`,
    noThread: '(no Thread items)',
    threadReport: ({ state, clipped, text }) => `  report (${state}${clipped ? ', cut at 4000 chars' : ''}): ${text}`,
    threadMore: ({ before }) => `(older items: --before ${before})`,
    noMemos: '(no memos)',
    noKanban: '(no kanban boards)',
    kanbanCardSession: ({ name, open, state, unseen, ask }) => `  → @${name} ${open ? state : '(closed)'}${unseen ? ' done' : ''}${ask ? ` asking: ${ask}` : ''}`,
    errLoopTarget: 'Give a target: atrium loop add @name <prompt> ...',
    errLoopTrigger: 'Start condition: --every 1m | --idle | --match <text>',
    noLoops: '(no loops)',
    loopEvery: ({ secs }) => `every ${secs}s`,
    loopIdle: 'when idle',
    loopText: ({ text, source }) => `text "${text}" (${source})`,
    loopRuns: ({ n }) => `${n} runs`,
    loopSecs: ({ secs }) => `${secs}s`,
    loopManual: 'by hand',
    loopRow: ({ id, status, target, trigger, stop, runs, skips, secs, nextSec, reason, prompt }) => `${id} ${status} @${target} ${trigger} stop=${stop} sent ${runs} skipped ${skips} running for ${secs}s${nextSec != null ? ` next in ${nextSec}s` : ''}${reason ? ` (${reason})` : ''}  "${prompt}"`,
    loopDown: ({ secs }) => ` down ${secs}s`,
    missionHuman: 'you',
    missionHead: ({ all, working, needsYou, idle, done, exited }) => `Sessions ${all}: working ${working}, needs you ${needsYou}, idle ${idle}, done (unseen) ${done}, exited ${exited}`,
    missionColumn: ({ col, list }) => `  column ${col}: ${list}`,
    missionRunning: ' (running)',
    evLoop: ({ ts, id, status, runs, skips, reason }) => `${ts} loop ${id} ${status} sent ${runs} skipped ${skips}${reason ? ` (${reason})` : ''}`,
    evLoopRemoved: ({ ts, id }) => `${ts} loop ${id} removed`,
    evSettings: ({ ts, json }) => `${ts} settings ${json}`,
    // client.mjs·main.mjs(백엔드 찾기·띄우기)
    backendNotRunning: ({ profile, dataDir, cmd }) => `The backend is not running (profile ${profile}, data ${dataDir}). Start it first: ${cmd}`,
    backendSpawnFailed: ({ nodePath, code }) => `Could not start the backend (${nodePath}): ${code}`,
    backendNotStarted: ({ why, log }) => `The backend did not start${why != null ? `: ${why}` : ''}. Log: ${log}`,
    backendStartFailedLog: ({ message }) => `Backend failed to start: ${message}`,
    // P423: 다른 곳에 묶인 대화 표시(convos.mjs·codex-convos.mjs label의 영어 꼴, 창 lib/sidebar.js bindingText와 같은 판단)
    bindTerminal: ({ pid }) => `terminal · pid ${pid}`, bindDesktop: 'desktop app', bindDesktopOpen: 'desktop app · open', bindDesktopArchived: 'desktop app · archived',
    bindCodexOpen: 'Codex · open', bindCodexApp: 'Codex app', bindCodexAppOpen: 'Codex app · open',
    bindMaybe: ({ why }) => `may be in use elsewhere · ${why}`, bindSrcUnknown: 'cannot tell where it runs', bindJustWritten: 'recent activity seen',
  },
  ko: {
    help: ({ features }) => `atrium [--dev] [--json] <명령>
  backend start|stop|status               백엔드 시작·중지·상태 확인 (시작 시 터미널 서버가 없으면 함께 시작)
  status                                  백엔드와 보드 전용 터미널 서버(herdr-core)의 상태·버전 확인
  devices [code|rm <id>]                  등록된 브라우저 목록, 기기 등록 코드 발급, 기기 등록 해제
  remote status|guide                     Tailscale 원격 접속 진단 및 설정 안내 (설정 변경 없음)
  remote block|allow                      원격 접속 차단·허용. 차단 시 등록된 기기와 Tailscale 요청을 거부하며 serve 설정은 유지
  remote log [--limit n]                  원격 연결 기록 (기기 등록, 연결·연결 종료, 접속 거부와 사유)
  remote push-test [기기]                 알림을 켠 기기(또는 지정한 기기)에 시험 알림 보내기
  remote errors [--since 1d] [--json]     휴대폰 화면의 오류·실패를 종류별로 묶어 보기(횟수, 그때 상황)
  devices kick <id>                       현재 기기 연결 종료 (기기는 다시 연결할 수 있음)
  remote enable|disable [--yes] [--https-port n]   tailscale serve 시작·중지 (--yes 지정 시 실행, funnel 사용 안 함)
  terminal start|stop|restart [--yes]     보드 전용 터미널 서버 시작·중지·재시작
  terminal status                         터미널 서버 진단(실행 파일·버전·옛 판 옮기기 진행)
  spawn <폴더> [--launcher 런처] [--name n] [--prompt 글] [--model m] [--effort e] [--mode 권한모드] [--kind 종류|shell] [--args "인자"]   --launcher면 그 런처로 띄우고 준 값이 덮는다(P33)
  spawn --machine <기계> [--cwd '<원격 폴더>'] [--launcher 런처] [--name n] [--prompt 글] [--model m] [--mode 권한모드]   원격 기계에 AGY 세션(설정 › 개발자 › 원격, 등록·연결된 기계). --cwd는 그 기계 경로(~는 따옴표로, 빼면 원격 홈)
  launchers                               런처 목록 (즐겨찾기 순서, 에이전트 종류, 실행 명령 미리보기)
  ls [--ws 프로젝트]                          프로젝트별 세션 목록과 상태
  resources [--days 7]                     폭주 감시 기록 모음(경보 수·종류·가장 무거운 프로세스·사람의 선택, P341)
  ws                                      프로젝트 목록과 세션·작업 중·응답 필요·작업 완료 수
  ws open <폴더> | ws close <이름|키> [--yes] [--after archive|delete] | ws select <이름|키>   빈 프로젝트 만들기, 보드에서 지우기(세션이 있으면 --after로 모두 보관·삭제), 지금 프로젝트 고르기
  get <이름>                                세션 상세 (질문, 마지막 응답, 최근 터미널 화면, Git, 요청 전달 상태)
  watch [--seconds n]                     상태 변화·hook·요청 전달 이벤트 실시간 확인
  send @이름 [@이름...] <글> [--wait] [--ws 프로젝트]   글 보내기. @all은 캔버스 전체의 에이전트 세션(--ws면 그 프로젝트만). --wait면 확인까지 기다림
  cancel <전달 ID>                          전송 대기 중인 요청 취소
  deliveries [이름]                         요청 전달 기록
  inbox                                   응답 필요(waiting, trust_wait), 작업 완료, 문제 목록
  last <이름>                               마지막 응답 전체 표시
  messages <이름> [--after seq]             대화 기록 (요청, 응답, 도구 호출)
  events [이름] [--limit n]                 보드 이벤트 기록
  screen <이름> [--text]                    현재 터미널 화면 (pane.read)
  attach <이름> [--cols c --rows r] [--seconds s] [--input 글] [--raw]   제어기 프레임 받기
  input <이름> <글>                 제어기로 터미널 입력(\\e \\r \\n \\t \\xNN 해석)
  answer <이름> <번호|reject|amend> [--text 글] [--picks 1,3]   승인 카드 답하기(PLAN 4절 A1)
  seen <이름>                               확인한 것으로 표시
  kill <이름> [--yes] [--worktree keep|remove] 보드에서 시작한 세션 종료. claude -w 세션은 워크트리를 남기고, remove면 워크트리와 브랜치를 지움 (P71)
  rename <이름> <새 이름> | rename <이름> --clear   보드에서 보이는 세션 이름 바꾸기·되돌리기. 에이전트 주소는 그대로이고 @새 이름과 옛 주소 모두로 부를 수 있음
  trust <폴더>                              폴더 신뢰 확인 창의 표시 여부 예측 (~/.claude.json 읽기 전용)
  board [--ws 프로젝트]                       보드 배치 확인 (프로젝트 지정 시 해당 영역만)
  changes [--minutes n]                   마지막 확인 이후 또는 최근 n분의 변경 내역
  brief <이름>                              작업 재개를 위한 요약 (마지막 요청·응답, 상태, 질문)
  res                                     리소스 사용량 (세션별 메모리, 터미널 제어 프로세스, 동시 실행 수)
  usage [--json]                          구독 사용량 (Claude·Codex·AGY의 한도 창 사용률, 리셋까지 남은 시간, 크레딧)
  know "<물음>" --ws 리포 [-k N] [--kind 종류] [--before 시각|커밋] · know --for <경로|주제어> [...] --ws 리포 · know open <포인터> --ws 리포 · know unit <PNNN> --ws 리포 · know build --ws 리포 [--full] · know --usage [--since 날짜|7d]   작업 지식 찾기와 사용 집계 (P364)
  docs [init|on|off] [--ws 리포] [--only brief,arch,plan]   문서 점검 결과 (P257). on은 .atrium/(런타임 폴더만 git 밖)을 만들고 점검을 켜고, off는 끈다. init은 .atrium/ 아래 BRIEF·ARCH·PLAN 틀(없는 파일만)과 docs.json (P346)
  sleep [<리포>]                            프로젝트의 에이전트 세션(Claude Code, Codex, opencode, pi, AGY)을 절전 모드로 전환. 생략하면 대기 중인 프로젝트 전체에 적용
  wake <리포|이름>                            기존 대화로 재개. 리포면 절전 중인 모든 세션, 이름이면 그 세션(프로젝트 전체가 절전되었으면 그 프로젝트)
  sleep-status                            프로젝트별·세션별 자동 절전 제외 사유, 비활동 시간, 절전 중인 세션과 절전 범위(repo, session)
  links                                   세션 간 연결 (작업 위임, 역할 지정, 세션 생성)
  link <A> <B> --role 역할          보드에서 A → B를 잇는다(F2). A에게 알리지 않고 A의 atrium me에 보인다(P263)
  unlink <연결 ID> [--yes]                  연결 해제 (요청한 세션에 알리지 않는다, P263)
  linklog <연결 ID>                         연결된 세션 간 요청·응답 기록
  kinds                                   터미널이 인식하는 에이전트 종류와 이 PC의 설치 여부
  search <글>                              이름, 프로젝트, 질문, 요청, 응답, 메모·칸반 검색
  dock <A> <B> [--side right|left|top|bottom] [--at leaf|dock] | dock rm <이름>   B 가장자리에 A를 붙인다(leaf: B를 반으로, dock: B의 창 그룹 전체 옆), 창 그룹에서 뗀다(P6a, P17)
  dock layout <틀> <A> <B> ...             선택한 카드를 분할 레이아웃으로 묶기 (main-left, grid, row, col 등)
  dock workers <리드> [--preset <틀>]       리드의 하위 세션(워커)을 워크트리가 달라도 세션 수에 맞는 레이아웃으로 한 번에 묶기 (P68)
  size <이름> [<크기>] [--dir wide|tall] [--aspect 16:9|4:3|free] [--level large|normal|small]   카드 크기(P73: 방향 × 종횡비 × 단계, 창 그룹 안 카드는 그룹 전체 바깥). <크기>: wide-large, wide43-normal, tall-small 등, 옛 large|normal|small은 단계만
  arrange <프로젝트> [--apply] [--undo]       연결 관계에 따라 자동 정렬 (미리보기, 적용, 한 번 되돌리기)
  arrange --all [--apply] [--undo]        각 프로젝트 안의 카드를 정렬한 뒤 프로젝트 영역 전체를 재배치
${features}
  closed [--ws 프로젝트]                      닫힌 세션 목록 (다시 열 수 있음)
  reopen <이름|ID> [--model m]              닫힌 세션 다시 열기 (Claude Code는 기존 대화 재개)
  dismiss <이름|ID>                         닫힌 세션 보관
  archive <대화 ID|이름> [--ws w --old [--days n] --yes]   보드 외부 대화나 닫힌 세션을 보관. --old는 그 리포의 오래된 것(P10)
  unarchive <대화 ID|이름>                    보관함에서 복원
  archived [--ws 프로젝트]                    보관된 세션과 보드 외부 대화
  convos [--ws 프로젝트]                      열린 프로젝트의 보드 외부 Claude Code·Codex 대화와 사용 중인 위치 확인
  open-convo <대화 ID> [--model m] [--fork] 다른 곳에서 사용 중이지 않은 대화를 같은 ID로 보드에서 재개 (Codex 앱 대화는 --fork로 갈라 열기)
  tree                                    하위 세션 계층 (상위 세션, 깊이, 역할). 보드가 띄운 세션 안의 atrium(일 시키기 prompt·wait·read, 하위 세션 child 등)은 bin/atrium-child.mjs 참고
  convo-nodes                             보드 외부 대화 카드와 생성 관계를 나타내는 연결선
  classify                                대화 기록의 분류별 수 (보드, 보관, 정리 대상, 실행 중, 데스크톱 등)
  missed                                  정리 대상 대화 (원래 폴더가 없거나 앱 테스트 폴더에서 생성된 대화)
  missed rm (--all | --folder <폴더> | <대화 ID>...) [--yes]   대화 기록을 휴지통으로 이동 (--yes 없으면 개수와 크기만 확인)
  import-desktop --list                   데스크톱 앱(Code 탭)의 가져오기 후보 (저장소별 상태, 기본 선택, 실행 여부)
  import-desktop --all | <앱 세션 ID>...     기본 선택된 대화 또는 지정한 대화를 복제해 절전 상태의 보드 세션으로 가져오기
  call <메서드> [JSON]                       보드 API 직접 호출
  install [--channel stable|dev] [--shortcut <폴더>] [--no-shortcut]   최신 릴리즈(dev: dev 빌드 포함)를 설치 폴더에 설치하고 바탕화면 바로가기 생성 (P69, P70)
  update [--check] [--channel stable|dev] [--yes]   새 릴리즈 확인, 업데이트. 채널은 판 설정 updateChannel을 따르고 --channel은 이번 한 번만 바꿈. 백엔드만 다시 시작하며 터미널 세션은 유지 (P69, P70)`,
    featuresHelp: `  --- 응답·메모·칸반·반복 작업 ---
  output <이름> [--turn n] [--list] [--save]   응답 보기: 마지막 또는 n번째 응답 (-1: 마지막). --list: 응답 목록, --save: 보드 데이터 폴더 outputs/에 .md로 저장
  thread [--limit n] [--before seq]  명령 입력줄 대화 기록(보낸 글, 대상별 전달 상태, 완료 보고)
  memo | memo add <글> [--ws w] [--x n --y n --w n --h n] | memo set <ID> [--body 글] [--x …] [--ws w|-] | memo rm <ID> [--yes]   메모 카드(\\n은 줄바꿈)
  kanban | kanban add [제목] [--columns 할 일,진행 중,완료] [--ws w] | kanban rm <ID> [--yes]   칸반 카드 (열이 하나면 체크리스트)
  kanban card <ID> <글> [--column 열] [--session 이름] | kanban move <ID> <카드> <열> | kanban link <ID> <카드> <이름|-> | kanban op <ID> <JSON> [--yes]
  loop | loop add @이름 <요청> (--every 1m | --idle | --match 글 [--source answer|screen|any]) [--runs n] [--for 10m] [--until 글] [--no-immediate] [--yes]
  loop pause|resume|rm <ID>         반복 작업 일시 정지·재개·삭제
  mission                           작업 관계도 (사용자와 세션 사이의 작업 위임 관계)
  settings | settings set <키> <값>  보드 설정 (tray on|off: 창을 닫아도 트레이에서 실행)`,
    none: '(없음)',
    confirmHead: ({ message }) => `확인 필요: ${message}`,
    confirmYes: '계속하려면 --yes',
    errNoProject: ({ ws }) => `없는 프로젝트: ${ws}`,
    errUnknownCommand: ({ cmd, help }) => `알 수 없는 명령입니다: ${cmd}\n${help}`,
    deliveryLine: ({ ts, name, id, status, reason }) => `${ts} 전달 ${name} ${id} ${status}${reason ? `(${reason})` : ''}`,
    adoptedParen: ' (보드에 올림)',
    canOpen: '열 수 있음',
    askQuestion: ({ qs }) => `질문: ${qs}`,
    askMulti: ' (여러 개)',
    askPlan: ({ plan }) => `계획 승인: ${plan}`,
    askUnknownDialog: '알 수 없는 대화상자(화면 확인 필요)',
    askScreen: '화면에서 답을 기다린다(질문 글은 atrium read로 확인)',
    askChoices: ({ list }) => `  선택지: ${list}`,
    askPermissionBare: '권한 요청(내용은 화면에서 확인: atrium read)',
    askPermission: ({ what, question, ch }) => `권한 요청${what ? ` ${what}` : ''}${question ? ` — "${question}"` : ''}${ch || ''}`,
    nameAddr: ({ name, address }) => `${name} (주소 ${address})`,
    shRunning: ({ cmd, procs }) => `실행 중: ${cmd}${procs != null ? ` [${procs}]` : ''}`,
    shPrompt: '프롬프트',
    shellTag: ({ adopted }) => `(셸${adopted ? ', 보드에 올림' : ''})`,
    elsewhereShort: ({ root }) => ` ↪ 다른 곳: ${root}`,
    markDone: '작업 완료',
    markQuiet: '조용함',
    markDelivering: ({ n }) => `전달${n}`,
    markInterrupted: '재시작으로끊긴턴',
    whoAdopted: '보드에 올림',
    whoWorktree: ({ branch }) => `워크트리 ${branch}`,
    lineWaiting: ({ ask, ago }) => `\n         ↳ ${ask} (기다린 ${ago})`,
    lineTrust: ({ predicted, seen }) => `\n         ↳ 신뢰 대화상자 대기(예상 ${predicted ? '뜸' : '안 뜸'}, 화면 확인 ${seen ? '됨' : '안 됨'}). 터미널에서 답하기`,
    lineError: ({ error }) => `\n         ↳ 오류 ${error}`,
    lineExited: ({ kind, reason, declined }) => `\n         ↳ 끝남: ${kind}${reason ? ` (${reason})` : ''}${declined ? ' — 신뢰하지 않아 끝남' : ''}`,
    lineLastAnswer: ({ text }) => `\n         ↳ 마지막 응답: ${text}`,
    lineElsewhere: ({ repo, root }) => `\n         ↳ 다른 ${repo ? '저장소' : '폴더'}에서 일하는 중: ${root}`,
    stBackend: ({ pid, port, profile, dataDir, sessions }) => `백엔드 pid=${pid} 포트=${port} 프로필=${profile} 데이터=${dataDir} 세션 ${sessions}개`,
    stPrevRun: ({ clean, secs }) => `  이전 실행: ${clean ? '정상 종료' : '비정상 종료'}, 꺼져 있던 시간 ${secs}초(그동안 세션 화면에 hook 연결 오류 글이 찍혔을 수 있다)`,
    stWeb: ({ url, built, devices }) => `  화면 주소=${url}${built ? '' : ' (app/dist 없음: cd app && npm run build)'} 등록된 기기 ${devices}대`,
    stTerminal: ({ hc, session, running, connected, serverPid, cli }) => `터미널(herdr-core ${hc}) 세션=${session} 실행=${running} 연결=${connected} 서버 pid=${serverPid} CLI=${cli}`,
    stCompat: ({ protocol, ok, has, problems }) => `  protocol=${protocol} 호환=${ok}${has ? ' 문제: ' + problems : ''}`,
    stExe: ({ path, hasMissing, missing }) => `  실행 파일=${path || '(없음)'}${hasMissing ? ` (준비 안 됨: ${missing})` : ''}`,
    stWarn: ({ text }) => `  경고: ${text}`,
    stMigration: ({ state, moved, total, waiting, failed }) => `  옛 판 옮기기: ${state} 옮김 ${moved}/${total}${waiting ? ` 기다림 ${waiting}` : ''}${failed ? ` 실패 ${failed}` : ''}`,
    stRelay: ({ json }) => `  붙은 제어기: ${json}`,
    errSpawnFolder: '폴더를 준다',
    errSpawnMachine: "기계 이름을 준다: atrium spawn --machine <기계> [--cwd '<원격 폴더>']",
    spawned: ({ name, kind, flavor, sessionId, paneId, command, needsTrust, trustedBy, argv, resume, machine }) => `시작: ${name} (${kind}${flavor ? `/${flavor}` : ''}, ${sessionId})${machine ? ` 원격 ${machine}` : ''} 패널 ${paneId}${command ? `\n  친 명령: ${command}` : ''}\n  신뢰 대화상자 예상: ${needsTrust == null ? '예상하지 않음' : needsTrust ? '뜬다' : `안 뜬다(신뢰한 폴더 ${trustedBy})`}\n  실행: ${argv}${resume != null ? `\n  이어 가기 등록: ${resume}` : ''}`,
    resHead: ({ days, alerts, byKind, byType, ends, medianSec }) => `최근 ${days}일: 경보 ${alerts}번(${byKind}), 기준별 ${byType}, 끝난 경보 ${ends}번(가운데 길이 ${medianSec != null ? medianSec + '초' : '-'})`,
    resRule: ({ memGB, growMin, pc, pcPct, pcSec, detect }) => `  기준: 메모리 ${memGB}GB, 증가 ${growMin}분${pc ? `, PC 전체 CPU ${pcPct}% 이상 ${pcSec}초` : ''}${detect ? '' : ' (감지 꺼짐)'}`,
    resTop: ({ list }) => `  가장 무거운 프로세스: ${list}`,
    resActions: ({ list }) => `  사람의 선택: ${list}`,
    shellParen: '(셸)',
    noSessions: '(세션 없음)',
    noProjectGroup: '(프로젝트 없음)',
    noProjects: '(프로젝트 없음)',
    wsRow: ({ mark, name, sessions, shells, working, needsYou, review, repo, root }) => `${mark} ${name} 세션 ${sessions}(셸 ${shells}) 작업 중 ${working} 응답 필요 ${needsYou} 작업 완료 ${review}  ${repo ? '저장소' : '폴더'} ${root}`,
    inboxNeedsYou: ({ n }) => `응답 필요 ${n}`,
    inboxDone: ({ n }) => `작업 완료 ${n}`,
    inboxProblems: ({ n }) => `문제 ${n}`,
    lastAnswer: ({ name, at, answer }) => `${name} 마지막 응답 (${at}):\n${answer ?? '(없음)'}`,
    timedOut: ({ ids }) => `시간 초과: ${ids}`,
    deliveryRow: ({ ts, id, name, status, reason, attempts, confirmedMs, text }) => `${ts} ${id} ${name} ${status} ${reason} 시도 ${attempts} ${confirmedMs != null ? `확인 +${confirmedMs}ms` : ''}  "${text}"`,
    errRenameUsage: '사용: atrium rename <이름> <새 이름> | atrium rename <이름> --clear',
    renamed: ({ from, name, label, address }) => `${from} → ${name}${label ? ` (주소 ${address})` : ''}`,
    renameNoChange: ({ name }) => `바뀐 것 없음: ${name}`,
    changesHead: ({ since, n }) => `${since} 뒤 이벤트 ${n}개`,
    stillOpen: ' (아직 기다림)',
    errWakeUsage: '깨울 리포나 세션 이름을 준다: atrium wake <리포|이름>',
    deviceCode: ({ code, until }) => `기기 등록 코드 ${code} (${until}까지, 한 번만)`,
    deviceRow: ({ id, name, created, last, needsRepair, sessions, needsPasskey, passkey }) => `${id}  ${name}  기기 등록 완료 ${created}  마지막 ${last}${needsRepair ? '  기기 재등록 필요(P56 전 토큰 기기, devices rm으로 지운다)' : `  로그인 ${sessions}${needsPasskey ? '  패스키 등록 필요(다음 접속 때)' : !passkey ? '  패스키 없음' : ''}`}`,
    deviceRequest: ({ id, name, check }) => `허락 요청 ${id} ${name} 확인 ${check}`,
    noDevices: '등록된 기기가 없다',
    noLinks: '(연결 없음)',
    linkRow: ({ id, from, to, role, spawned, observed, count, lastText, lastKind, ago }) => `${id} @${from} → @${to}${role ? ` 역할="${role}"` : ''}${spawned ? ' [띄움]' : ''}${observed ? ' [시킴]' : ''} ${count}건${lastText ? `  마지막 지시 "${lastText}"` : ''}${lastKind ? ` (${lastKind} ${ago} 전)` : ''}`,
    kindRow: ({ kind, installed, path }) => `${kind} ${installed ? `깔림 ${path}` : '-'}`,
    noClosed: '(닫힌 세션 없음)',
    archivedHead: ({ name, n }) => `${name} (보관 ${n})`,
    archivedSession: ({ name, ts, auto, id }) => `  세션 ${name} ${ts} ${auto ? '자동으로' : '직접'}  ${id}`,
    archivedConvo: ({ id, ts, auto, title }) => `  대화 ${id}  ${ts} ${auto ? '자동으로' : '직접'}  ${title}`,
    noConvos: '(보드 외부 대화 없음)',
    nodeRow: ({ id, ws, block, x, y, subs, bind, spawned, onCanvas, spawnLabel, title }) => `${id}  ${ws} ${block} (${x},${y}) 하위 ${subs} ${bind}${spawned ? `띄운 곳 ${onCanvas ? '(선)' : spawnLabel} ` : ''}${title}`,
    nodeEdge: ({ from, to, via, name, by }) => `선 ${from} → ${to} (${via}${name ? ` ${name}` : ''}, ${by})`,
    missedFolder: ({ folder, count, size }) => `  ${folder}  ${count}개 ${size}`,
    missedHead: ({ count, size }) => `missed(지울 대화) ${count}개, ${size}`,
    missedGroup: ({ folder, why, count, size, ts }) => `${folder}  [${why}] ${count}개 ${size} ${ts}`,
    impNew: '새것',
    impImported: '이미 옮김',
    impMore: '옮긴 뒤 더 씀',
    impOnBoard: '이미 보드 세션',
    impNoTranscript: '기록 없음',
    impNoFolder: '폴더 없음',
    impResult: ({ imported, skipped, total }) => `가져옴 ${imported}, 건너뜀 ${skipped} (고른 것 ${total})`,
    impRow: ({ name, gen, repoFolder, cwd, title, running, hasReplaced, replaced }) => `  + @${name}  ${gen}세대  ${repoFolder ? '저장소 폴더에서 ' : ''}${cwd}  ${title}${running ? '  (앱에서 도는 중: 진행 중인 턴은 빠질 수 있다)' : ''}${hasReplaced ? `  [런처 값으로: ${replaced}]` : ''}`,
    impHead: ({ total, picked, running }) => `데스크톱 앱 세션 ${total}개(보관 제외), 기본 고름 ${picked}, 지금 도는 것 ${running}`,
    impUnknownFolder: '(폴더 확인 불가)',
    impItem: ({ pick, id, label, running, ts, title, repoFolder, hasMore, prompts, answers }) => `  ${pick ? '[x]' : '[ ]'} ${id}  ${label} ${running ? '도는 중 ' : ''}${ts}  ${title}${repoFolder ? '  (워크트리 없음 → 저장소 폴더)' : ''}${hasMore ? `  (+지시 ${prompts}, 답 ${answers})` : ''}`,
    treeHead: ({ total }) => `하위 세션 ${total}개(상한 없음, P36)`,
    treeRow: ({ indent, name, label, depth, state, role, adopted, sub, peers }) => `${indent}@${name}${label ? ` (보드 이름 ${label})` : ''} ${depth}단계 ${state}${role ? ` "${role}"` : adopted ? ' (보드에 올림)' : sub ? ' (하위)' : ''}${peers ? ` 동료: ${peers}` : ''}`,
    searchNone: '(없음)',
    searchProject: '[프로젝트]',
    field_name: '이름', field_workspace: '프로젝트', field_ask: '질문', field_prompt: '요청', field_answer: '응답', field_history: '이전 요청', field_reply: '이전 응답', field_linked: '받은 요청', field_output: '출력', field_memo: '메모 카드', field_kanban: '칸반', field_card: '카드',
    arrangeRegion: ({ key, fx, fy, tx, ty, tw, th }) => `영역 ${key} (${fx},${fy}) → (${tx},${ty}) ${tw}x${th}`,
    arrangeAppliedAll: '적용했다(arrange --all --undo로 한 번 되돌린다)',
    arrangeApplied: '적용했다(arrange --undo로 한 번 되돌린다)',
    arrangePreview: '미리 보기(--apply로 적용)',
    watchSubscribed: ({ ts, n }) => `${ts} 구독함. 세션 ${n}개`,
    hookAnswer: ({ text }) => ` 답="${text}"`,
    watchDelivery: ({ ts, name, id, status, reason }) => `${ts} ${name}   전달 ${id} ${status}${reason ? `(${reason})` : ''}`,
    watchTerminal: ({ ts, connected, expected }) => `${ts} 터미널 서버 ${connected ? '연결됨' : '끊김'}${expected ? '(직접 끔)' : ''}`,
    watchMigrate: ({ ts, state, moved, total, waiting }) => `${ts} 옛 판 옮기기 ${state} 옮김 ${moved}/${total}${waiting ? ` 기다림 ${waiting}` : ''}`,
    watchLink: ({ ts, id, kind, text }) => `${ts} 연결 ${id} ${kind}${text ? ` "${text}"` : ''}`,
    attachDetached: ({ ts, reason }) => `${ts} 놓임: ${reason}`,
    attachAttached: ({ ts, pid, pane, cols, rows }) => `${ts} 붙음: 제어기 pid=${pid} 패널 ${pane} ${cols}x${rows}`,
    attachInput: ({ ts, json }) => `${ts} 입력 보냄 ${json}`,
    attachFrames: ({ n, full, bytes }) => `프레임 ${n}개, 전체 프레임 ${full}개, 합계 ${bytes}B`,
    attachRough: ({ text }) => `--- 받은 프레임을 쌓아 그린 화면(대충) ---\n${text}`,
    outHead: ({ name, count, source, ws }) => `@${name} 턴 ${count}개(출처 ${source}, 프로젝트 ${ws})`,
    outRow: ({ turn, long, chars, prompt, head }) => `  #${turn} ${long ? '[긴 응답] ' : ''}${chars}자  지시 "${prompt}"  → ${head || "(응답 없음)"}`,
    noAnswer: '(응답 없음)',
    outTurn: ({ turn, long, time, prompt, markdown }) => `--- 턴 ${turn}${long ? ' (긴 응답: 출력 보기)' : ''} ${time}\n지시: ${prompt}\n---\n${markdown}`,
    noThread: '(Thread 없음)',
    threadReport: ({ state, clipped, text }) => `  보고(${state}${clipped ? ', 4000자에서 자름' : ''}): ${text}`,
    threadMore: ({ before }) => `(더 앞의 것: --before ${before})`,
    noMemos: '(메모 없음)',
    noKanban: '(칸반 없음)',
    kanbanCardSession: ({ name, open, state, unseen, ask }) => `  → @${name} ${open ? state : '(닫힘)'}${unseen ? ' 작업 완료' : ''}${ask ? ` 묻는 중: ${ask}` : ''}`,
    errLoopTarget: '대상(@이름)을 준다',
    errLoopTrigger: '시작 조건: --every 1m | --idle | --match 글',
    noLoops: '(루프 없음)',
    loopEvery: ({ secs }) => `${secs}초마다`,
    loopIdle: '쉴 때',
    loopText: ({ text, source }) => `글 "${text}"(${source})`,
    loopRuns: ({ n }) => `${n}회`,
    loopSecs: ({ secs }) => `${secs}초`,
    loopManual: '사람',
    loopRow: ({ id, status, target, trigger, stop, runs, skips, secs, nextSec, reason, prompt }) => `${id} ${status} @${target} ${trigger} 멈춤=${stop} 보냄 ${runs} 건너뜀 ${skips} 돈 시간 ${secs}초${nextSec != null ? ` 다음 ${nextSec}초 뒤` : ''}${reason ? ` (${reason})` : ''}  "${prompt}"`,
    loopDown: ({ secs }) => ` 꺼져 있던 ${secs}초`,
    missionHuman: '사람',
    missionHead: ({ all, working, needsYou, idle, done, exited }) => `세션 ${all}: 작업 중 ${working}, 응답 필요 ${needsYou}, 쉼 ${idle}, 끝(안 봄) ${done}, 끝남 ${exited}`,
    missionColumn: ({ col, list }) => `  열 ${col}: ${list}`,
    missionRunning: ' (도는 중)',
    evLoop: ({ ts, id, status, runs, skips, reason }) => `${ts} 루프 ${id} ${status} 보냄 ${runs} 건너뜀 ${skips}${reason ? ` (${reason})` : ''}`,
    evLoopRemoved: ({ ts, id }) => `${ts} 루프 ${id} 지움`,
    evSettings: ({ ts, json }) => `${ts} 설정 ${json}`,
    backendNotRunning: ({ profile, dataDir, cmd }) => `백엔드가 실행 중이 아닙니다 (프로필 ${profile}, 데이터 ${dataDir}). 먼저: ${cmd}`,
    backendSpawnFailed: ({ nodePath, code }) => `백엔드를 시작하지 못했습니다 (${nodePath}): ${code}`,
    backendNotStarted: ({ why, log }) => `백엔드가 시작되지 않았습니다${why != null ? `: ${why}` : ''}. 로그: ${log}`,
    backendStartFailedLog: ({ message }) => `백엔드를 시작하지 못했습니다: ${message}`,
    bindTerminal: ({ pid }) => `터미널 · pid ${pid}`, bindDesktop: '데스크톱 앱', bindDesktopOpen: '데스크톱 앱 · 열려 있음', bindDesktopArchived: '데스크톱 앱 · 보관됨',
    bindCodexOpen: 'Codex · 열려 있음', bindCodexApp: 'Codex 앱', bindCodexAppOpen: 'Codex 앱 · 열려 있음',
    bindMaybe: ({ why }) => `다른 곳에서 사용 중일 수 있음 · ${why}`, bindSrcUnknown: '실행 위치 확인 불가', bindJustWritten: '최근 활동 감지',
  },
};
