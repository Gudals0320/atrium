// P419 atrium 긴 사용법(atrium guide, atrium help --long) 언어별 두 벌(영어 전환 U3). ko는 P419 전 bin/atrium-child.mjs의 HELP 그대로다.
// 상한 값과 관계 고르기 안내(relationHelp, cli-contract relationHelpOf)는 부르는 쪽이 넘긴다(하네스 bin 묶음에 드는 모듈이라 상대 경로만 부른다).
export const TEXTS = {
  en: {
    help: ({ NEWS_LOG_MAX, ASK_QUESTION_MAX, ASK_OPTIONS_MAX, ASK_OPTION_MAX, ASK_WHY_MAX, ASK_OPEN_MAX, TODO_CMDS_MAX, TODO_CMD_MAX, TODO_LATER_MAX, relationHelp }) => `atrium (the command for sessions the board launched. The old name mtask works too)
  atrium prompt <name> "<task>" [--wait | --steer] [--raw] [--item <ID>… [--plan <name|number>]] [--timeout ms] [--file path]
      Hand work to another agent. The name is the board's session name (with or without @). The board puts it in on the receiver's turn: after it finishes if it is working or waiting for the human's answer,
      3 seconds later if the human is typing in that terminal, after waking it if it is asleep. The sender → receiver link and the exchange stay on the board.
      If you handed it to a sub, end your turn: when the sub closes with atrium done the board puts its result and report in once on your turn, and if it stops without a report (rest, error, waiting for the human's answer, closed) the board tells you once. Don't poll.
      --wait waits for the turn that message starts (or done) and returns the answer (only when you need the answer now. Default 100 seconds. For longer, raise --timeout 600000 together with your shell tool's time limit).
      The default is the queue: a message that can go in after the receiver finishes what it is doing now is simply sent.
      --steer (steering, old name --now) is for extra information or a correction about the direction of what the receiver is doing right now. If the receiver is a working Claude Code, Codex or OmO, it goes into
      that session's current turn without waiting (Claude Code as a queued message, OmO through the steering queue, read after the running tool call finishes). --now takes the same path for a working Claude Code (and Codex and OmO).
      Anything else (resting, other kinds, waiting for the human's answer, asleep) is as above (other kinds can't take input while working, so it goes to the queue). Don't use it with --wait. done reports and board notices always go through the queue.
      --file reads the text from a file (long text, text with many quotes).
      --raw puts the text at the very start as it is, without the board header lines (relationship, task, rules) or human answers in front. A slash command (/ulw-plan, /handoff and so on) must be at the very start of the input for the harness to take it as a command.
      For a new task to a sub, the task is still created (atrium item, done link) and the header stays only in the board record. Without the header, that sub learns its task from atrium item. --raw is for slash commands (normal instructions go without --raw).
      --item <ID>… hands it off as lane items (P500. Repeat it or separate with commas; --plan picks the lane, and without it the lane you manage). It attaches only to a new task for a sub or that sub's open task (refused for peers, independents and --steer),
      and the board records that task's progress (handed off, reported, merging, merged, failed, cut off) next to the lane item and in the change log (atrium plan). You do the checking after you verify. If an item does not exist, nothing is sent and the existing items are shown.
      --brief <file> (P510) copies the brief to .atrium/briefs/<worker>-<task>/ in the main checkout (outside git; the path goes in atrium item and atrium items. Only files in your folder or workspace). If a short instruction points to one absolute .md path, it is copied by itself.
      --review (k16): this worker does not land; after its done ok you review it and run atrium land <worker> (child too).
  atrium wait <name> [--timeout ms]
      Waits until that session ends its current turn (or the turn of your message if it is queued) and returns the last answer (Claude Code: the hook's answer; other kinds: the answer the board picked from the screen).
      If it is waiting for the human's answer, it returns right away (waiting). When time runs out the exit code is 3 and the work goes on. The board brings the reports of tasks you handed off, so don't run it again and again
  atrium read <name> [--lines n]   The last lines of that session's screen (default 80 lines). For a sleeping session, the last answer
  atrium child [name] [--peer] [--prompt "first prompt"] [--item <ID>… [--plan <name|number>]] [--role role] [--cwd folder] [--machine machine] [--worktree name] [--model model] [--launcher launcher] [--effort effort] [--kind kind] [--head] [--moderator] [--no-wait]
      Launches a session. --item hands off the first prompt's task as lane items (same as atrium prompt --item; if they can't be picked, nothing is launched). It inherits your folder, model, reasoning level, approval mode and group (values you give override), and is linked to you with a role line (default "worker", "peer" with --peer).
      Relationship: the default is a sub-worker (when it finishes the --prompt task it reports to you with atrium done; it shows in atrium children and shuts down along with child-kill).
      --peer makes a peer (a collaborator at the same level. You message each other only for questions, handovers and changes that affect the other's work, and what it did goes into the board's peer news (atrium news). It may answer the human directly. It is left out of the child-kill cascade).
      Who launched whom (lineage) is kept either way. The board adds one relationship line in front of the first prompt and states the relationship on the first line of the response.
      --model takes an exact model name or alias (atrium models). Without --kind it is a Claude Code model. A name of another kind or an unknown name launches nothing and returns the command or the close names.
      --launcher launches with that launcher's (toolbar button's) harness, model, options and environment variables as they are.
      --effort for Codex becomes -c model_reasoning_effort and overrides the same value in the launcher arguments (low, medium, high, xhigh and so on). For Hermes the board sends /reasoning <value> once it is ready (--tui does not take --reasoning; a --reasoning in the launcher arguments wins). For omo it is passed as --thinking (off, minimal, low, medium, high, xhigh, max; a --thinking in the launcher arguments wins). For kinds that don't take an effort level, the board says it was ignored.
      --kind codex (another kind) launches with that kind's launcher settings on the board rail (extra arguments and model; --model overrides only the model) and carries your approval mode over to that kind's approval arguments.
      It waits until ready and returns the worker name and the commands to hand off work and read. If you gave --prompt, end your turn (the board brings the report). The board sets no limit on number or depth, but aim for one worker per large unit of work.
      --worktree <name> launches in the worktree of branch worktree-<name>. Claude Code makes it with claude -w (where is decided by Claude Code and user hooks); other kinds (omo, codex and so on) get one the board makes with git worktree add
      at <repo>/.claude/worktrees/<name>, launched in that folder (an existing worktree of that branch is reused). In a repo or folder without trust it stops at the trust question (needs_trust) and returns one sentence to say to the human.
      omo (OMO) merges its wave worktrees straight into the checked-out branch. Launch code-changing work with --worktree (the board warns if it is launched in the main checkout).
      --head launches it not as your worker but as a session that leads its own work (a head). After the first prompt the board removes the parent link. After that, don't give it work or wait for it (not with --worktree).
      --moderator launches a moderator, a session between you and the workers of one bundle (only when the human asks for one; needs --worktree; only from a session without a parent; not with --head, --peer, --machine or --role).
      It splits the bundle among its own workers (up to 3 at once), reviews them and runs the full tests once at the end. Their --worktree branches start from its branch (worktree-<name>, the bundle branch) and land into it (never pushed);
      then it lands the bundle on the merge.json target. The board refuses its atrium land and done ok while a worker has an open task or commits outside the bundle. You get only its reports: done, a question, blocked. Give different bundles different files. With --review you land the bundle.
      --machine <machine> (P453) launches an AGY worker on a remote Linux machine. Only when Settings › Developer › Remote machines is on and the machine is registered in Settings › Remote machines (atrium me lists them; no line means this board has none). Kind is agy only; --cwd is a path on that machine (quote '~/folder' so this PC's shell does not expand it; default: its home). With --worktree <name> it works on a branch of this PC's repo in a worktree the board makes on that machine; after done ok the board fetches the branch back and you land it with atrium land <worker>.
  atrium relate <name> sub|peer|none|auto
      Changes the relationship between you and that session: it becomes your sub, peer, none (independent: no reporting or handing off either way), or auto (automatic: launched or role line = sub).
      Only sessions linked to you (launched, role line, instruction, set relationship). A relationship the human set on the board is not changed (ask the human). The board tells the other side briefly.
  atrium me                     Your current links: parent (the session that has you as a sub), peers, subs, independents, role links, and each one's kind and last instruction. It is the board's current record, so if it differs from earlier notices, trust this. Role links the human made or removed on the board show only here, without a notice
  atrium child-wait <name>      Waits until that sub-session can take instructions (after the human answers the trust question, until it comes back up in the worktree. 100 seconds at a time)
  atrium children [--all]       Your sub-sessions (with --all, the ones below them too), their state and last answer. Only sub relationships; peers on a separate line
  atrium models                 The launchers and models you can launch (harness models, aliases) and the atrium child command for each
  atrium child-kill <name> [--only]   Shuts down your sub-session (and the ones below it through sub relationships only; --only for just that one). Peers and independents are not shut down; their names are listed as kept. The board closes finished workers by itself (--keep ones stay); stop one that still has work only when the human says to
  atrium wake <name>   Wakes a sleeping session. A session that slept on its own wakes alone; if the whole repo slept, every session in that repo that slept with it wakes. The same conversation continues, and it returns when that session is ready. atrium prompt puts the message in after waking a sleeping session, so use this only to wake one ahead of time
  atrium schedule "<text>" (--in <duration> | --at "<time>" | --when "<command>") [--to <name>] [--every <duration> [--times N] [--until "<time>"]] [--missed send|skip|ask]
      Board schedule: at the set time the board puts the text in for you (default) or for your task sub (--to, descendants too), waking it first if it is asleep. For things to check later (remote work finishing, reminders),
      set it with this instead of in-session timers (ScheduleWakeup, cron, sleep waits), then end your turn and rest. Schedules don't keep sessions awake, and they carry on even if Atrium or the PC restarts.
      --in 10m, 2h, 1d (1 minute to 30 days), --at "YYYY-MM-DD HH:MM", "HH:MM" (today, tomorrow if already past), "YYYY-MM-DD" (9:00 that day). --every 10 minutes to 7 days repeats; end it with --times or --until.
      Ones that passed more than 10 minutes while things were off follow --missed: send (default, sent once with a late mark), skip (skipped, with a notice), ask (ask the human). The text does not create a task.
      Refused for peers, independents and your parent (not_yours; to send now, use atrium prompt). Up to 20 open schedules per session. --list [--all] lists them, --cancel <n> deletes one
      Waiting on a condition (a PC is up, a file appears, a build ends)? Use --when "<command>": the board runs it every --every (30s-1h, default 1m) without a turn and sends the text once when it exits 0
      (with the end of its output; --shell bash|powershell|cmd, default bash; in powershell a last result of $false also counts as not met; --timeout default 30s; ends after 24h by default, --until/--times up to 7 days, with one line if it never matched). Unless you are in bypassPermissions mode, the human approves the command on a card first.
  atrium answer <name> <n|"text"> [<n|"text">]…
      Answers a question window your sub opened (Claude Code AskUserQuestion, OmO ask_user_question). Instead of the human, the board sends you a notice with the question, numbered options and a recommendation.
      A number picks that option, quoted text is an answer outside the options, 1,3 picks several, and several questions are answered in order. The board types it into the question window and returns whether it closed. Only the task parent uses it.
      Decide routine implementation and design questions yourself; if it removes a feature, changes an input or default, changes scope or cost, is hard to undo, or differs from a BRIEF decision, ask the human with atrium ask.
      If you don't answer within the board setting's time (default 10 minutes), the board raises the question to the human. Permission approvals and trust questions are for the human
  atrium done ok|failed "<report>" [--file path] [--record file]…
      Closes your current task from the board (the task whose first prompt has a "[Atrium] … task u…" header). ok means finished, failed means you could not.
      The result and report go once to the session that gave the task (if that session is waiting with atrium wait, that wait receives it; otherwise the board puts it in on that session's turn).
      Put everything the task asks you to report in this text and don't send it separately some other way. Rest after closing. Exit code 1 if there is no open task
      --record: result files of research, audit, proposal, measurement or handover work (repeat for several) are attached instead of committed. The board copies them to .atrium/records/<name>-<task>/ in the main checkout (outside git) and attaches the paths to the report (only files in the repo or the temp folder, up to 2MB per file and 20 files; secret-looking names are refused)
      Branch workers (k16): commit, git merge <target>, the repo tests, atrium land, then done ok. An unlanded done ok is refused (exit code 1, the task stays open); after a landed one the board closes you and removes your worktree. A --review task or a remote worker closes without landing and the parent lands it
  atrium land [<worker>]   Lands your branch on the target branch (k16): checks the worktree is clean, refuses if the target moved ahead (merge it again and test), git merge --ff-only in the checkout that holds the target (only the ref moves if none does), pushes if merge.json push is on (a push failure keeps the local landing). The git steps run in your shell; the board records the landing.
      atrium land <worker> lands a sub of yours that waits to land after its done ok (--review task or remote worker); the board then closes it and removes its worktree
  atrium item                   Your current task (who gave it, the task, start time, number of tasks queued behind it)
  atrium log "<one line>"          Records one line of yours in peer news (up to ${NEWS_LOG_MAX} chars). It is sent to no one and wakes no one. Use it for decisions, changes or status your peers should know
  atrium news [<name>] [--all]  Peer news: the one-line turn endings the board recorded for your peers (task received + first line of the answer), done, atrium log.
      By default, 20 lines your peers recorded since you last looked, oldest first (moves your read mark). With <name>, the recent ones of any session on the board (read only); --all, your peers' recent ones (read only).
      Look before starting work that touches theirs, before asking a peer, and when taking over work. It replaces peers sending you results every time they finish
  atrium items                  Tasks you handed out (who took them, state, result and report)
  atrium ask "<one-line question>" [--option "<option>"]… [--why "<one line of context>"] [--no-wait | --wait]
      A question the human must decide ("Shall I wrap it up like this?", "Shall I go this way?"): ask it in writing in the conversation, and with this also leave it on the board as a decision card. Returns the card number.
      It does not replace the conversation. End your turn after leaving it. When the human answers on the card a "[Decision] <question> → <answer>" message comes in; if they ignore it, nothing comes (no re-asking).
      If the human answers in the conversation instead, the board closes the card only when their text clearly answers it (asking back leaves it open). Got the answer and the card is still open: atrium ask --done <n>. Permission, trust, model and harness questions are not cards.
      --no-wait is a question you don't wait on: the answer comes soon after you go idle, or in front of a message sent to you before that. --wait is a question you stop and wait for (comes right away).
      Without either, the board decides: right away if you are resting after the turn you asked in, in the next message if you did other work in between.
      Limits: question ${ASK_QUESTION_MAX} chars, ${ASK_OPTIONS_MAX} options (${ASK_OPTION_MAX} chars each), context ${ASK_WHY_MAX} chars, ${ASK_OPEN_MAX} open cards. Only sessions that work directly with the human use it (a sub-worker asks its parent with atrium prompt).
  atrium ask --done <n>      Closes your card that the human answered another way (or that no longer matters)
  atrium ask --list             Your open decision cards
  atrium todo "<one-line task>" [--cmd "<command>"]… [--check] [--later "<YYYY-MM-DD[ HH:MM] or condition>"] [--why "<one line of context>"] [--tell] [--no-wait | --wait]
      Something the human has to do (a command to type in a terminal, an action, a check, something put off for later): write it in the conversation, and with this also leave it on the board's "To do" list. Returns the card number.
      The default is an action: when the human presses "done" it is only recorded (with --tell, a "[Do] <task> → done" message comes). --cmd is a command for the human to copy (${TODO_CMDS_MAX} of them, ${TODO_CMD_MAX} chars each).
      --check is a check: when the human answers done/not done with a one-line note, a "[Check] <task> → done: note" message comes.
      Check results and --tell's done come soon after you go idle, or in front of a message sent to you before that. If you will stop and wait for that answer, use --wait (comes right away).
      --later is for later: with a date or time it stays hidden until then and then shows (a date alone means 9:00 that day); with a condition text it stays under "Later" until the human brings it out (up to ${TODO_LATER_MAX} separately).
      Up to ${ASK_OPEN_MAX} open cards, together with decision cards. Only sessions that work directly with the human use it (a sub-worker hands it to its parent with atrium prompt).
  atrium todo --done <n>     Closes your card that is done or no longer matters
  atrium todo --list            Your open cards and later cards
  atrium plan list · atrium plan new "<name>" · atrium plan [show] [--plan <name|number>]
      This repo's goal and milestone lanes (several per repo, each with a manager session). Without an instruction to change them, only read other people's lanes.
      Human items are item <code> "<text>" --who user (they show on the human's to-do list). Subwords and examples: atrium help plan
  atrium know "<query>" [-k N] [--kind canon|doc|log|record|review|code|db] [--before <time|commit>] [--self]
      Work knowledge search (P364). Full-text search (trigram BM25; words of two letters or fewer as substrings) over this workspace's (repo's) undeleted sources (canon in .atrium/ (BRIEF, ARCH, testing, topics), docs, .atrium/log, experiments and .atrium/records records, code comments, the board's task specs, done reports, decisions and to-do cards)
      returns the top N (default 5) locations (path:line-line or db:<table>/<row>), dates, unit numbers, kinds and short excerpts. The first line is the number of characters returned.
      Search once at the start for the parts you will touch, and again when stuck. Once you find the location, open only the files you need. Before handing work to a sub, search 1 to 3 times for the parts that work touches and write them in the instruction as hints. The first query builds the index; after that only changes are updated.
      --before leaves out sources created after that time (or commit) (sources changed after it are current text, marked "changed later"). Things from removed features are marked "retired", and superseded decisions "superseded → now: …" (declared in the repo's .atrium/know.json)
      One result is the section (heading boundaries) of one file where matching words cluster most, and L<line> before the excerpt is the matching line. Other matching sections of the same file are attached as "other sections", and other places with the same text (record copies and so on) as "same text".
      Your own unit's (session name, PNNN of the current task) work files, records, board tasks and done reports are text you already have, so they are left out. --self puts them in
      Canon files are kept from being pushed out by records. A source cited by a topic file is tagged "→ in canon: <topic>:L<line>"; superseded or retired results are folded per replacement and moved back. The root .ignore and know.json "ignore" keep paths out
  atrium know --for <path|word> [...]   Canon routing before searching: the .atrium/topics files whose scope line or the ARCH.md routing table covers those paths (globs) or words (partial match), with the first line of their current-standard section
  atrium know open <pointer> [--context n]   The source text (only indexed sources; quotes from human conversations are masked)
  atrium know unit <PNNN>       That unit's work files, records, reviews, board tasks (spec, done report), code comments and commits, regardless of rank
  atrium know build [--full]    Rebuild the index (--full from scratch) · atrium know --usage [--since <date|7d>]  usage summary (calls and characters per session and day)
  atrium guide                  This usage guide
  atrium guide lane             How a lane manager runs a lane (write the contract, hand off, verify and pass, change, close, when the board wakes you)
  atrium docs [init [--only brief,arch,plan] | on | off]
      Doc check results (P257). init creates BRIEF, ARCH and PLAN templates in a repo with no living docs (existing files are not overwritten), writes budgets to .atrium/docs.json and turns the check on.
      on and off turn the check on and off. init, on and off are for the lead session only (P346)
  A PowerShell shell (Codex and others) may turn every non-zero exit code into 1. Judge the result by the first line of the output rather than the exit code
  In PowerShell, atrium is atrium.exe and passes multi-line text and < > | & % as they are. Windows PowerShell 5.1 (Codex) drops double quotes inside text, and through cmd (atrium.cmd) only the first line of multi-line text gets through. Give such text with --file
${relationHelp}
This command works only in sessions the board launched. There are no other board commands. Send to other agents only with atrium prompt (if you send with terminal commands directly, the board can't keep the link).`,
  },
  ko: {
    help: ({ NEWS_LOG_MAX, ASK_QUESTION_MAX, ASK_OPTIONS_MAX, ASK_OPTION_MAX, ASK_WHY_MAX, ASK_OPEN_MAX, TODO_CMDS_MAX, TODO_CMD_MAX, TODO_LATER_MAX, relationHelp }) => `atrium(보드가 띄운 세션의 명령. 옛 이름 mtask도 같다)
  atrium prompt <이름> "<할 일>" [--wait | --steer] [--raw] [--item <ID>… [--plan <이름|번호>]] [--timeout ms] [--file 경로]
      다른 에이전트에게 일을 맡긴다. 이름은 보드의 세션 이름이다(@ 없이도). 보드가 받는 쪽 차례에 맞춰 넣는다: 일하는 중이거나 사람의 답을 기다리면 끝난 뒤,
      사람이 그 터미널에 치는 중이면 3초 뒤, 잠들었으면 깨운 뒤. 보낸 쪽 → 받는 쪽 연결과 오간 기록이 판에 남는다.
      하위에게 맡겼으면 턴을 끝낸다: 하위가 atrium done으로 닫으면 보드가 그 값과 보고를 네 차례에 한 번 넣고, 보고 없이 멈추면(쉼, 오류, 사람의 답 기다림, 닫힘) 한 번 알린다. 폴링하지 않는다.
      --wait면 그 글로 시작한 턴(또는 done)까지 기다려 답을 돌려준다(지금 답이 꼭 필요할 때만. 기본 100초. 더 길게는 --timeout 600000과 셸 도구의 시간 제한을 함께 늘린다).
      기본은 대기열이다: 받는 쪽이 지금 하는 일이 끝난 뒤 들어가면 될 글은 그냥 보낸다.
      --steer(스티어링, 옛 이름 --now)는 받는 쪽이 지금 하고 있는 일의 방향에 대한 추가 정보·정정일 때 쓴다. 받는 쪽이 일하는 중인 Claude Code·Codex·OmO면 끝나기를 기다리지 않고
      그 세션의 지금 턴에 바로 넣는다(Claude Code는 대기 메시지, OmO는 스티어링 대기열이라 지금 도는 도구 호출이 끝난 뒤 읽는다). --now는 받는 쪽이 일하는 중인 Claude Code면 같은 길이다(Codex·OmO도 같다).
      그 밖(쉬는 중, 다른 종류, 사람의 답을 기다림, 잠듦)은 위와 같다(다른 종류는 일하는 중 입력을 받지 못해 대기열로 간다). --wait와 함께 쓰지 않는다. done 보고와 판 알림은 늘 대기열이다.
      --file은 글을 파일에서 읽는다(긴 글, 따옴표가 많은 글).
      --raw는 보드 머리 줄(관계·일·약속)과 앞에 붙는 사람의 답 없이 글을 그대로 맨 앞에 넣는다. 슬래시 명령(/ulw-plan, /handoff 등)은 입력 맨 앞이어야 하네스가 명령으로 받는다.
      하위에게 새 일이면 일은 그대로 만들어지고(atrium item, done 연결) 머리는 판 기록에만 남는다. 머리가 빠지므로 그 하위는 자기 일을 atrium item으로 안다. --raw는 슬래시 명령용이다(보통 지시는 --raw 없이).
      --item <ID>…는 레인 항목으로 맡긴다(P500. 되풀이하거나 쉼표로 여럿, --plan으로 레인을 고르고 빼면 네가 관리하는 레인). 하위에게 새 일이나 그 하위의 열린 일에만 붙고(동료·독립·--steer는 거절),
      보드가 그 일의 진행(맡김·보고됨·병합 중·병합됨·실패·끊김)을 레인 항목 옆과 바뀜 기록에 남긴다(atrium plan). 체크는 네가 확인하고 한다. 없는 항목이면 보내지 않고 있는 항목을 보인다.
      --brief <파일>(P510)은 지시서를 판이 주 체크아웃의 .atrium/briefs/<워커>-<일>/(git 밖)로 복사해 둔다(atrium item·items에 경로. 네 폴더·워크스페이스 안 파일만). 짧은 지시가 .md 절대 경로 하나를 가리키면 저절로 복사한다.
      --review(k16)는 이 워커가 착지하지 않게 한다: 그 done ok 뒤 네가 검토하고 atrium land <워커>(child도 같다).
  atrium wait <이름> [--timeout ms]
      그 세션이 지금 턴(너의 글이 대기열에 있으면 그 글의 턴)을 끝낼 때까지 기다려 마지막 답을 돌려준다(Claude Code는 hook의 답, 다른 종류는 보드가 화면에서 고른 답).
      사람의 답을 기다리면 바로 돌아온다(waiting). 시간이 끝나면 종료 코드 3이고 일은 계속된다. 맡긴 일의 보고는 보드가 가져다주므로 되풀이해 치지 않는다
  atrium read <이름> [--lines n]   그 세션 화면의 최근 줄(기본 80줄). 잠든 세션은 마지막 답
  atrium child [이름] [--peer] [--prompt "첫 요청"] [--item <ID>… [--plan <이름|번호>]] [--role 역할] [--cwd 폴더] [--machine 기계] [--worktree 이름] [--model 모델] [--launcher 런처] [--effort 노력] [--kind 종류] [--head] [--moderator] [--no-wait]
      세션을 띄운다. --item은 첫 요청의 일을 레인 항목으로 맡긴다(atrium prompt --item과 같다. 못 고르면 띄우지 않는다). 너의 폴더·모델·추론 수준·승인 방식·그룹을 물려받고(준 값이 덮는다), 너와 역할 선(기본 "워커", --peer면 "동료")으로 이어진다.
      관계: 기본은 하위 워커다(--prompt의 일을 끝내면 atrium done으로 너에게 보고한다. atrium children에 보이고 child-kill로 함께 꺼진다).
      --peer는 동료다(같은 위계의 협력자. 질문·넘기기·상대 일을 바꾸는 변경 때만 서로 보내고, 한 일은 보드의 동료 소식에 남는다(atrium news). 사람에게 직접 답해도 된다. child-kill 연쇄에서 빠진다).
      누가 띄웠는지(계보)는 둘 다 남는다. 보드가 첫 요청 앞에 관계 한 줄을 붙이고, 응답 첫 줄에 관계를 쓴다.
      --model은 정확한 모델 이름이나 별칭을 받는다(atrium models). --kind가 없으면 Claude Code 모델이다. 다른 종류의 이름이거나 모르는 이름이면 띄우지 않고 그 종류로 띄우는 명령이나 가까운 이름을 돌려준다.
      --launcher는 그 런처(도구 모음의 단추)의 하네스·모델·옵션·환경 변수 그대로 띄운다.
      --effort는 Codex면 -c model_reasoning_effort로 옮겨 런처 인자의 같은 값을 덮는다(low, medium, high, xhigh 등). Hermes면 준비된 뒤 보드가 /reasoning <값>을 넣는다(--tui가 --reasoning을 받지 않는다. 런처 인자의 --reasoning이 있으면 그 값을 따른다). omo면 --thinking으로 넘긴다(off, minimal, low, medium, high, xhigh, max. 런처 인자의 --thinking이 있으면 그 값을 따른다). 노력 수준을 받지 않는 종류면 무시했다고 알린다.
      --kind codex(다른 종류)는 보드 레일의 그 종류 런처 설정(추가 인자·모델, --model이 모델만 덮는다)으로 띄우고, 너의 승인 방식을 그 종류의 승인 인자로 옮긴다.
      준비될 때까지 기다린 뒤 워커 이름과 일 맡기기·읽기 명령을 돌려준다. --prompt로 맡겼으면 턴을 끝낸다(보고는 보드가 가져다준다). 판이 막는 상한은 없지만 큰 일 하나에 워커 하나로 맡긴다.
      --worktree <이름>은 브랜치 worktree-<이름>의 워크트리에서 띄운다. Claude Code는 claude -w가 만들고(자리는 Claude Code·사용자 hook이 정한다), 다른 종류(omo, codex 등)는 보드가 git worktree add로
      <리포>/.claude/worktrees/<이름>에 만든 뒤 그 폴더에서 띄운다(그 브랜치의 워크트리가 이미 있으면 다시 쓴다). 신뢰를 받지 않은 저장소·폴더면 신뢰 질문에서 멈추고(needs_trust) 사람에게 할 한 문장을 돌려준다.
      omo(OMO)는 체크아웃된 브랜치에 파동 워크트리를 직접 합친다. 코드를 고치는 일은 --worktree로 띄운다(주 체크아웃에서 띄우면 보드가 경고한다).
      --head는 너의 워커가 아니라 따로 일을 이끄는 세션(헤드)으로 띄운다. 첫 요청 뒤 보드가 부모 관계를 뗀다. 그 뒤로 일을 시키거나 기다리지 않는다(--worktree와 함께 쓰지 않는다).
      --moderator는 모더레이터, 곧 너와 한 묶음의 워커들 사이의 세션을 띄운다(사람이 모더레이터를 말할 때만. --worktree가 있어야 하고, 부모 없는 세션만 띄우며, --head·--peer·--machine·--role과 함께 쓰지 않는다).
      묶음을 제 워커들에게 나눠 맡기고(한 번에 3명까지) 검토하고 끝에 전체 시험을 한 번 돌린다. 그 --worktree 워커들은 모더레이터의 브랜치(worktree-<이름>, 묶음 브랜치)에서 시작해 거기에 착지하고(올리지 않는다),
      모더레이터가 묶음을 merge.json 대상에 착지한다. 워커에게 열린 일이나 묶음에 없는 커밋이 있으면 보드가 모더레이터의 atrium land와 done ok를 거절한다. 너에게는 끝남·질문·막힘만 온다. 묶음마다 파일이 겹치지 않게 맡긴다. --review로 맡기면 네가 묶음을 착지한다.
      --machine <기계>(P453)는 원격 리눅스 기계에 AGY 워커를 띄운다. 설정 › 개발자 › 원격이 켜져 있고 설정 › 원격에 등록된 기계만 된다(atrium me가 기계를 보인다. 그 줄이 없으면 이 판에는 없다). 종류는 agy만이고 --cwd는 그 기계의 경로다(이 PC 셸이 풀지 않게 '~/폴더'처럼 따옴표로 묶는다, 빼면 원격 홈). --worktree <이름>과 함께 주면 이 PC 저장소의 브랜치를 판이 그 기계에 만든 워크트리에서 고치고, done ok 뒤 판이 브랜치를 가져오고 네가 atrium land <워커>로 착지한다.
  atrium relate <이름> sub|peer|none|auto
      나와 그 세션의 관계를 바꾼다: 그 세션이 나의 sub(하위), peer(동료), none(독립: 서로 보고하거나 맡기지 않음), auto(자동: 띄움·역할 선 = 하위).
      너와 이어진 세션(띄움, 역할 선, 지시, 정한 관계)만 바꾼다. 사람이 판에서 정한 관계는 바꾸지 않는다(사람에게 묻는다). 상대에게 보드가 짧게 알린다.
  atrium me                     너의 지금 연결: 상위(너를 하위로 둔 세션)·동료·하위·독립, 역할 연결, 상대마다 종류와 마지막 지시. 보드의 지금 기록이라 예전 알림과 다르면 이것을 믿는다. 사람이 판에서 잇거나 끊은 역할 연결은 알림 없이 여기에만 보인다
  atrium child-wait <이름>      그 하위 세션이 지시를 받을 수 있게 될 때까지 기다린다(신뢰 질문에 사람이 답한 뒤 워크트리에서 다시 뜰 때까지. 한 번에 100초)
  atrium children [--all]       너의 하위 세션(--all이면 그 아래까지) 상태와 마지막 응답. 하위 관계만 보이고 동료는 따로 한 줄
  atrium models                 띄울 수 있는 런처와 모델(하네스 모델, 별칭)과 각각을 띄우는 atrium child 명령
  atrium child-kill <이름> [--only]   너의 하위 세션을 끈다(하위 관계로만 그 아래도 함께. --only면 그것만). 동료·독립은 끄지 않고 남긴 이름을 적는다. 끝난 워커는 보드가 스스로 닫는다(--keep은 둔다). 할 일이 남은 워커는 사람이 끄라고 할 때만 끈다
  atrium wake <이름>   잠든(sleeping) 세션을 깨운다. 혼자 잠든 세션은 그 세션만, 리포째 잠들었으면 그 리포에서 리포째 잠든 세션을 모두 깨운다. 같은 대화로 이어 가고 그 세션이 준비되면 돌려준다. atrium prompt는 잠든 세션을 깨운 뒤 넣으므로 미리 깨울 때만 쓴다
  atrium schedule "<글>" (--in <기간> | --at "<시각>" | --when "<명령>") [--to <이름>] [--every <기간> [--times N] [--until "<시각>"]] [--missed send|skip|ask]
      판 예약: 정한 때에 보드가 너(기본)나 너의 일 하위(--to, 자손까지)에게 글을 넣는다(잠들었으면 깨운 뒤). 나중에 다시 볼 일(원격 작업 끝 확인, 리마인드)은
      세션 안 예약(ScheduleWakeup·cron·sleep 대기) 대신 이것으로 걸고 턴을 끝내 쉰다. 예약은 잠재우기를 막지 않고, Atrium·PC를 껐다 켜도 이어 간다.
      --in 10m·2h·1d(1분~30일), --at "YYYY-MM-DD HH:MM"·"HH:MM"(오늘, 지났으면 내일)·"YYYY-MM-DD"(그날 9시). --every 10분~7일 되풀이, --times·--until로 끝.
      꺼진 동안 10분 넘게 지난 것은 --missed대로: send(기본, 늦게 보냄 표시를 붙여 한 번), skip(건너뛰고 알림), ask(사람에게 묻기). 글은 일을 만들지 않는다.
      동료·독립·상위에게는 거절(not_yours, 지금 보낼 거면 atrium prompt). 열린 예약은 세션마다 20개. --list [--all] 목록, --cancel <번호> 지우기
      조건을 기다리는 확인(PC가 켜졌나, 파일이 생겼나, 빌드가 끝났나)은 --when "<명령>": 판이 턴 없이 --every(30초~1시간, 기본 1분)마다 돌려 종료 코드 0이면 글을 한 번 보낸다
      (출력 끝을 붙인다. --shell bash|powershell|cmd, 기본 bash. powershell은 마지막 결과가 $false여도 안 맞음이다. --timeout 기본 30초. 기본 24시간 뒤 끝, --until·--times로 7일까지, 끝내 안 맞으면 한 줄 알림). bypassPermissions 방식이 아니면 사람이 카드에서 명령을 승인한 뒤에 돈다.
  atrium answer <이름> <번호|"글"> [<번호|"글">]…
      너의 하위가 띄운 질문 창(Claude Code AskUserQuestion, OmO ask_user_question)에 답한다. 보드가 사람 대신 너에게 질문 본문·번호 붙인 보기·추천을 알림으로 보낸다.
      번호는 그 보기, 보기 밖의 답은 따옴표로 묶은 글, 여러 개 고르기는 1,3, 질문이 여럿이면 차례로. 보드가 질문 창에 치고 닫혔는지 돌려준다. 일 부모만 쓴다.
      일상적인 구현·설계 질문은 네가 정해 답하고, 기능 없앰·입력이나 기본값 바꿈·범위나 비용 바뀜·되돌리기 어려움·BRIEF 결정과 다름이면 atrium ask로 사람에게 묻는다.
      보드 설정의 시간(기본 10분) 안에 답하지 않으면 보드가 그 질문을 사람에게 올린다. 권한 승인·신뢰 질문은 사람이 답한다
  atrium done ok|failed "<보고>" [--file 경로] [--record 파일]…
      보드가 맡긴 지금 일(첫 요청 앞에 "[Atrium] … 맡긴 일 u…" 머리가 붙은 일)을 닫는다. ok는 끝냈다, failed는 못 했다.
      값과 보고는 맡긴 세션에게 한 번 간다(그 세션이 atrium wait로 기다리는 중이면 그 기다림이 받고, 아니면 보드가 그 세션 차례에 넣는다).
      일이 보고하라는 것은 이 글에 넣고 다른 길로 따로 보내지 않는다. 닫은 뒤 쉰다. 열린 일이 없으면 종료 코드 1
      --record: 조사·감사·제안·측정·인계 같은 일의 결과 파일(여럿이면 되풀이)은 커밋하지 않고 붙인다. 보드가 주 체크아웃의 .atrium/records/<이름>-<일>/(git 밖)로 복사하고 보고에 경로를 붙인다(저장소나 임시 폴더 안 파일만, 파일 2MB·20개까지, 비밀 같은 이름은 거절)
      브랜치 워커(k16): 커밋, git merge <대상>, 저장소 시험, atrium land, 그다음 done ok. 착지 전 done ok는 거절된다(종료 코드 1, 일은 열린 채). 착지한 done ok 뒤 판이 너를 닫고 워크트리를 지운다. --review 일과 원격 워커는 착지하지 않고 닫고 부모가 착지한다
  atrium land [<워커>]   네 브랜치를 대상 브랜치에 착지한다(k16): 작업 트리가 깨끗한지 보고, 대상이 앞서 갔으면 거절하고(다시 합치고 시험), 대상을 쥔 체크아웃에서 git merge --ff-only(쥔 체크아웃이 없으면 ref만 옮긴다), merge.json push가 켜져 있으면 올린다(올리기가 실패해도 로컬 착지는 남는다). git 일은 네 셸에서 돌고 판이 착지를 기록한다.
      atrium land <워커>는 done ok 뒤 착지 대기인 네 하위(--review 일, 원격 워커)를 착지한다. 판이 그 하위를 닫고 워크트리를 지운다
  atrium item                   너의 지금 일(맡긴 세션, 할 일, 시작, 뒤에 줄 선 일 수)
  atrium log "<한 줄>"          동료 소식에 너의 한 줄을 남긴다(${NEWS_LOG_MAX}자까지). 누구에게도 보내지 않고 누구도 깨우지 않는다. 동료가 알아 둘 결정·변경·상태를 남길 때
  atrium news [<이름>] [--all]  동료 소식: 보드가 남긴 동료의 턴 끝 한 줄(받은 일 + 답 첫 줄), done, atrium log.
      기본은 너의 동료가 네가 마지막으로 본 뒤 남긴 것을 오래된 것부터 20줄(읽은 자리를 옮긴다). <이름>이면 판의 어느 세션이든 그 세션의 최근 것(읽기만), --all은 동료의 최근 것(읽기만).
      상대 일과 닿는 일을 시작할 때, 동료에게 묻기 전, 일을 넘겨받을 때 본다. 동료가 끝날 때마다 결과를 보내오지 않는 대신이다
  atrium items                  네가 맡긴 일들(맡은 세션, 상태, 결과와 보고)
  atrium ask "<질문 한 줄>" [--option "<보기>"]… [--why "<맥락 한 줄>"] [--no-wait | --wait]
      사람이 정해야 할 질문("이대로 마무리할까요?", "이 방향으로 갈까요?")을 대화에 글로 묻고 이것으로 보드에도 결정 카드로 남긴다. 카드 번호를 돌려준다.
      대화를 갈음하지 않는다. 남긴 뒤 턴을 끝낸다. 사람이 카드에서 답하면 "[결정] <질문> → <답>" 글이 들어오고, 무시하면 아무것도 오지 않는다(되묻지 않는다).
      사람이 대화로 답하면 보드는 그 글이 분명한 답일 때만 카드를 닫는다(되물은 글이면 남는다). 답을 받았는데 카드가 열려 있으면 atrium ask --done <번호>로 닫는다. 권한·신뢰·모델·하네스 질문은 카드가 아니다.
      --no-wait는 답을 기다리지 않는 질문: 답은 네가 쉬면 곧 들어오고, 그 전에 너에게 다른 글이 가면 그 앞에 실려 온다. --wait는 답을 기다리며 멈추는 질문(곧바로 온다).
      주지 않으면 보드가 정한다: 질문한 턴 뒤로 쉬고 있으면 곧바로, 그 사이 다른 일을 했으면 다음 글에 실어.
      상한: 질문 ${ASK_QUESTION_MAX}자, 보기 ${ASK_OPTIONS_MAX}개(각 ${ASK_OPTION_MAX}자), 맥락 ${ASK_WHY_MAX}자, 열린 카드 ${ASK_OPEN_MAX}장. 사람과 직접 일하는 세션만 쓴다(하위 워커는 부모에게 atrium prompt로 묻는다).
  atrium ask --done <번호>      사람이 다른 길로 답해 끝난(쓸모없어진) 너의 카드를 닫는다
  atrium ask --list             너의 열린 결정 카드
  atrium todo "<할 일 한 줄>" [--cmd "<명령>"]… [--check] [--later "<YYYY-MM-DD[ HH:MM] 또는 조건>"] [--why "<맥락 한 줄>"] [--tell] [--no-wait | --wait]
      사람이 해야 할 일(터미널에 칠 명령, 해 줄 행동, 검증, 나중으로 미룬 일)을 대화에 쓰고 이것으로 보드의 "할 일 목록"에도 남긴다. 카드 번호를 돌려준다.
      기본은 실행: 사람이 "했음"을 누르면 기록만 된다(--tell이면 "[실행] <할 일> → 했음" 글이 온다). --cmd는 사람이 복사할 명령(${TODO_CMDS_MAX}개, 각 ${TODO_CMD_MAX}자).
      --check는 확인: 사람이 됐다/안 됐다와 한 줄 메모로 답하면 "[확인] <할 일> → 됐다: 메모" 글이 온다.
      확인 결과와 --tell의 했음은 네가 쉬면 곧 들어오고, 그 전에 너에게 다른 글이 가면 그 앞에 실려 온다. 그 답을 기다리며 멈출 거면 --wait(곧바로 온다).
      --later는 나중에: 날짜·시각이면 그때까지 숨겼다가 띄우고(날짜만이면 그날 9시), 조건 글이면 사람이 꺼낼 때까지 "나중"에 둔다(따로 ${TODO_LATER_MAX}장까지).
      열린 카드는 결정 카드와 합쳐 ${ASK_OPEN_MAX}장까지. 사람과 직접 일하는 세션만 쓴다(하위 워커는 부모에게 atrium prompt로 넘긴다).
  atrium todo --done <번호>     끝났거나 쓸모없어진 너의 카드를 닫는다
  atrium todo --list            너의 열린 카드와 나중 카드
  atrium plan list · atrium plan new "<이름>" · atrium plan [show] [--plan <이름|번호>]
      이 리포의 목표·마일스톤 레인(한 리포에 여럿, 레인마다 관리자 세션). 고치라는 지시가 없으면 남의 레인은 읽기만 한다.
      사람 몫 항목은 item <코드> "<글>" --who user(사람의 할 일 목록에 뜬다). 하위 낱말과 예: atrium help plan
  atrium know "<물음>" [-k N] [--kind canon|doc|log|record|review|code|db] [--before <시각|커밋>] [--self]
      작업 지식 찾기(P364). 이 워크스페이스(리포)의 지우지 않은 원문(.atrium/ 정본(BRIEF·ARCH·testing·topics), 문서, .atrium/log·experiments·.atrium/records 기록, 코드 주석, 판의 일 spec·done 보고·결정·할 일 카드)을
      전문 검색(trigram BM25, 두 글자 이하 낱말은 부분 문자열)해 상위 N개(기본 5)의 위치(경로:줄-줄 또는 db:<표>/<행>)·날짜·단위 번호·종류와 짧은 발췌를 돌려준다. 첫 줄은 돌려준 글자 수.
      시작할 때 건드릴 부분을 한 번 찾고 막히면 다시 찾는다. 위치를 찾으면 필요한 파일만 연다. 하위에게 맡기기 전에는 그 일이 건드릴 부분을 1~3번 찾아 지시의 힌트로 적는다. 처음 물을 때 색인을 짓고 그 뒤에는 바뀐 것만 고친다.
      --before는 그 시각(또는 커밋) 뒤에 생긴 원천을 뺀다(그 뒤에 고친 원천은 지금 글이라 "뒤에 바뀜" 표시). 걷어낸 기능의 것이면 "걷어냄", 대체된 결정이면 "대체됨 → 지금: …"(저장소의 .atrium/know.json 선언)
      결과 하나는 한 파일에서 맞은 낱말이 가장 몰린 절(제목 경계)이고, 발췌 앞 L<줄>은 맞은 줄이다. 같은 파일의 다른 맞은 절은 "다른 절", 같은 글의 다른 자리(기록 사본 등)는 "같은 글"로 붙는다.
      네 단위(세션 이름·지금 일의 PNNN)의 작업 파일·기록·판 일·done은 이미 가진 글이라 뺀다. --self면 넣는다
      정본은 기록에 밀려 사라지지 않게 우대한다. topic 파일이 인용한 원천에는 "→ 정본 반영: <topic>:L<줄>"이 붙고, 대체·걷어냄 결과는 같은 대체끼리 접어 뒤로 미룬다. 루트 .ignore와 know.json "ignore"의 경로는 넣지 않는다
  atrium know --for <경로|주제어> [...]   찾기 전 정본 라우팅: 그 경로(글로브)·주제어(부분 일치)를 관할하는 .atrium/topics 파일(관할 줄·ARCH.md 라우팅 표)과 "지금 기준" 첫 줄
  atrium know open <포인터> [--context n]   원문(색인에 든 원천만, 사람 대화 인용은 가림)
  atrium know unit <PNNN>       그 단위의 작업 파일·기록·검토·판 일(spec·done 보고)·코드 주석·커밋을 순위와 상관없이
  atrium know build [--full]    색인 다시 짓기(--full은 처음부터) · atrium know --usage [--since <날짜|7d>]  사용 집계(세션·날짜별 호출 수와 글자 수)
  atrium guide                  이 사용법
  atrium guide lane             레인 관리자가 레인을 굴리는 법(계약 쓰기·맡기기·확인하고 통과·바꾸기·닫기·보드가 깨울 때)
  atrium docs [init [--only brief,arch,plan] | on | off]
      문서 점검 결과(P257). init은 살아 있는 문서가 없는 저장소에 BRIEF·ARCH·PLAN 틀을 만들고(있는 파일은 덮지 않는다) .atrium/docs.json에 예산을 적어 점검을 켠다.
      on·off는 점검을 켜고 끈다. init·on·off는 지휘 세션만(P346)
  PowerShell 셸(Codex 등)은 0이 아닌 종료 코드를 모두 1로 바꿀 수 있다. 결과는 종료 코드보다 출력의 첫 줄 글로 판단한다
  PowerShell에서 atrium은 atrium.exe로 여러 줄·< > | & %를 그대로 넘긴다. Windows PowerShell 5.1(Codex)은 글 안의 큰따옴표를 빼먹고, cmd를 거치면(atrium.cmd) 여러 줄이 첫 줄만 간다. 그런 글은 --file로 준다
${relationHelp}
이 명령은 보드가 띄운 세션에서만 된다. 다른 보드 명령은 없다. 다른 에이전트에게는 atrium prompt로만 보낸다(터미널 명령으로 직접 보내면 보드가 연결을 남기지 못한다).`,
  },
};
