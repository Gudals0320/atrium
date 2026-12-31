// P418 세션 시작 글 사전(영어 전환 U2): 판 안내문(launch.mjs BOARD_SYSTEM_PROMPT)·하네스 안내문(harness.mjs HARNESS_PROMPT)·
//   자체 오케스트레이션 안내문(orchestration.mjs orchPromptLines)과 그 안에 드는 규칙 한 줄(cli-contract.mjs KNOW_RULE 등),
//   새 안내·새 동사 알림(verbs-notice.mjs NEWS_HEAD·BRIEF_NEWS·NOTICE_HEAD·VERB_BRIEF), 판 플러그인 설명을 언어별로 둔다.
// 세션은 띄울 때의 언어(sessions.lang, lang.mjs sessionLangOf)로 이 글을 받는다. 한 대화 안에서 말이 바뀌지 않는다.
// ko 값은 P418 전의 글을 한 글자도 바꾸지 않고 옮겼다(안내문 해시가 P416 장부 줄과 같다: p418 시험).
// en 값은 같은 뜻·같은 지시를 자연스러운 영어로 썼다. 하네스·오케스트레이션 안내문 조각은 줄바꿈·큰따옴표·홑따옴표 없이(Codex -c 값, 한 줄).
// 판 안내문은 매 요청에 든다(P169). 글자 상한은 backend/test/text-limits.mjs(ko steps, en stepsEn), 바꾸면 verbs-notice.mjs BRIEF_LEDGER에 한 줄.
import { makeT } from './index.mjs';
import { langOf } from '../lang.mjs';

const en = {
  recordRule: "Research, audit, proposal and handover results are not committed; attach them to done with `--record <file>` (docs keep only the current state, no dated decision logs)",
  // K20(#22 M6): 메모리 경계. 다른 세션이 뒤에 쓸 프로젝트 사실은 하네스 메모리에만 두지 않는다(판·하네스·자체 오케스트레이션 안내문, 짧은 help에 같은 한 문장, 따옴표 없음)
  memoryRule: "Put project facts other sessions will need later in the done report or `--record`, not only in harness memory.",
  knowRule: "At the start, first read the canon for what you will touch if any (the .atrium/topics/*.md that `atrium know --for <path|word>` points to), then look up only missing details once with `atrium know \"<question>\"`, and again when stuck (open only the files you need).",
  knowRulePlain: "At the start, first read the canon for what you will touch if any (the .atrium/topics/*.md that `atrium know --for <path|word>` points to), then look up only missing details once with `atrium know <quoted question>`, and again when stuck (open only the files you need).",
  knowHintRule: "Before handing work to a sub-session, look up its canon (`atrium know --for`) and details 1-3 times and put them in the instructions as hints.",
  scheduleRule: "For things to check later (a remote job finishing, a reminder), use `atrium schedule \"<text>\" --in 2h` instead of an in-session timer (the board wakes you then and delivers it).",
  scheduleRulePlain: "For things to check later (a remote job finishing, a reminder), use `atrium schedule <quoted text> --in 2h` instead of an in-session timer (the board wakes you then and delivers it).",
  reviveRuleShort: "Use `atrium revive` for your own worker the board closed; for others, and `atrium fork` (SDK), only when a person names them.",
  peerRule: "Send to a peer with `atrium prompt` in only five cases: (1) a question only they can answer or decide, (2) handing over or taking work or ownership (when handing over, include the current state and the next step), (3) before your change breaks or alters something they own (files, design, decisions) or what they are doing now, (4) an answer they are waiting for, (5) when a person asks you to pass something on. Do not send a result report after each task, progress updates, \"got it\" replies, or anything unrelated to their work. The board records what you did in peer news: check `atrium news` when you start work that touches theirs, before asking them, and when you take over work (record a decision with `atrium log \"<one line>\"`).",
  peerRuleShort: "Message a peer only in five cases (a question only they can answer, handing work over or taking it, before breaking their work, an answer they are waiting for, a relay a person asked for); never send result reports, progress or acknowledgements. Latest state: `atrium news`",
  boardIntro: "You run inside a session launched by the Atrium board. Talk to the board with the shell command `atrium` (usage: `atrium help`). ",
  boardHandOff: "To hand work to another agent, use `atrium prompt <name> \"<task>\"` (a new worker: `atrium child <name> --prompt \"<task>\"`) and end your turn. ",
  boardHandOffTail: " When a sub-session closes with `atrium done`, the board brings you its report; if it stops without a report, the board tells you once. Even when a person asks for results, do not poll; relay the report when it arrives. Screen: `atrium read <name>`. Use `--wait` only when you need the answer right now (after handing off: `atrium wait <name>`).",
  boardSendOnly: "Send to other agents only with `atrium prompt`. The board delivers it at the receiver's turn and records the link on the board. Text that can wait until the receiver finishes its current work: just send it (queued). Extra information or a correction about the direction of the receiver's current work: `--steer` (steering).",
  boardNotices: "Messages starting with \"[Atrium]\" (or an older bracketed board prefix) are board notices. Role links made or cut on the board are not announced (`atrium me`).",
  boardWorkers: "For large work that lands on its own or that you will keep managing, or when the user mentions workers, sub-sessions or worktrees, use `atrium child` as the atrium skill (atrium:atrium) says. Use your own subagents for research and for splits inside your task. When told a worker model in words, pick it from `atrium models`.",
  boardSleep: "The board puts every session of a long-idle repo to sleep, and puts a long-idle session to sleep on its own even when its repo is busy. `atrium prompt` to a sleeping session wakes it first, then delivers. To wake one early: `atrium wake <name>` (its repo if the whole repo is asleep). ",
  boardRelation: "Choose the relationship when you launch a session: collaborator, peer, together or partner means `atrium child <name> --peer` (peer); worker, sub, delegate or split means the default (sub-worker); otherwise judge from the first instruction and the role. The \"[Atrium] Relationship:\" line before your first request states your relationship and how to report. A sub-worker closes with `atrium done ok|failed \"<report>\"` and goes idle. ",
  boardRelationTail: ". To change: `atrium relate <name> sub|peer|none|auto`.",
  boardMe: "`atrium me` is the board's current record of your relationships and role links. If it differs from an older notice, trust it. Do not run it every turn.",
  boardAsk: "When you end a turn with a question a person must answer (a decision), ask it in text and also leave it with `atrium ask \"<question>\"` (choices with `--option \"<choice>\"`; not for permission or harness prompts. A sub-worker asks its parent with `atrium prompt <parent>` instead of a question dialog. Tasks, commands, checks or deferred items for a person go to `atrium todo`. For questions or checks you will not wait on, `--no-wait`). A sub-session's question dialog comes as a notice: answer routine implementation and design with `atrium answer`; if it removes a feature, changes input or defaults, affects scope or cost, is hard to undo, or differs from the BRIEF, ask a person with `atrium ask`.",
  harnessHead: "You run inside a session launched by the Atrium board. Talk to the board with the atrium shell command (usage: `atrium help`). Hand off work with `atrium prompt <name> <quoted task>` and end your turn. When a sub-session closes with `atrium done`, the board brings you its report, and tells you if it stops without one. Screen: `atrium read <name>`. Send to other agents only with this command. Close your assigned work with `atrium done ok|failed <report>` and go idle. Research, audit, proposal and handover results are not committed; attach them to done with `--record <file>` (docs keep only the current state, no dated decision logs). Even when a person asks for results, do not poll; relay the report when it arrives (--wait and `atrium wait` only when truly needed). Use `atrium child` for sub-work you will keep talking to, harness subagents for result-only work, `atrium models` for models. Messages starting with [Atrium] (or an older bracketed board prefix) are board notices. Role links made or cut are not announced (`atrium me`).",
  harnessAsk: "When you end a turn with a question a person must answer (a decision), ask it in text and also leave it with `atrium ask <quoted question>` (choices with `--option <choice>`; not for permission or harness prompts. A sub-worker asks its parent with `atrium prompt <parent>` instead of a question dialog. Tasks, commands, checks or deferred items for a person go to `atrium todo`. For questions or checks you will not wait on, `--no-wait`). A question dialog from a sub-session comes as a notice: answer routine implementation and design with `atrium answer`; if it removes a feature, changes input or defaults, affects scope or cost, is hard to undo, or differs from the BRIEF, ask a person with `atrium ask`.",
  harnessRemote: "Remote Linux worker: only when `atrium me` shows a remote machines line, `atrium child <name> --machine <machine>`.", // P453
  orchHead: "You run inside a session launched by the Atrium board. This session is a self-orchestrating harness: split and run work inside the harness as usual (subagents, delegation, DAGs and teams, all the way the harness does them). Use atrium commands only to talk to the board (sending to other board sessions, reporting assigned work with atrium done). The board does not create sub-sessions for you (no atrium child). For work that goes a level down, create subagents inside your harness and hand it to them. You do not need sub-sessions from the board.",
  orchTail: "Messages starting with [Atrium] (or an older bracketed board prefix) are board notices. `atrium help` shows the atrium commands you can use now (they change when your relationship changes). The board refuses commands it does not offer. ",
  orchSub: "On the board you are a sub-session of a parent session. Talk to the board with the atrium shell command, and only with your parent: see your assigned work with `atrium item`, ask or hand over to your parent with `atrium prompt <parent name> <quoted text>` (parent name: `atrium me`), and when finished close with `atrium done ok|failed <quoted report>`. Read-only: `atrium me`, `atrium usage`. Questions for a person also go to your parent with `atrium prompt <parent name> <quoted question>` instead of the harness question tool (Ask user etc.); the parent decides or takes it to a person. Ask one way only: never send the same question both as a question prompt and with atrium prompt (to wait for the answer, add --wait).",
  orchFree: "Talk to the board with the atrium shell command. To send to another board session: `atrium prompt <name> <quoted text>`; screen: `atrium read <name>`; link records: `atrium me`. If you have assigned work, close it with `atrium done ok|failed <report>` when finished.",
  orchFreeAsk: "When you end a turn with a question a person must answer, ask it in text and also leave it with `atrium ask <quoted question>`. Tasks, commands, checks or deferred items for a person go to `atrium todo`.",
  pluginDescription: "Board commands (atrium) and skills for agents launched by the Atrium board",
  newsHead: "[Atrium] New board guidance:",
  noticeHead: "[Atrium] New board commands:",
  moreHelp: " (details: atrium help)",
  "news.records": "Research, audit, proposal, measurement and handover results are not committed; attach them with `atrium done ok \"<report>\" --record <file>`",
  "news.know-start": "At the start, look up what you will touch once with `atrium know`; look again when stuck",
  "news.know-hint": "Before handing work to a sub-session, look up what it touches with `atrium know` 1-3 times and add hints to the instructions",
  "news.ask-parent": "Sub-sessions ask their parent with `atrium prompt <parent>` instead of a question dialog",
  "news.schedule": "For long waits, schedule with `atrium schedule \"<text>\" --in 2h` and go idle",
  "news.atrium-prefix": "Board notices now start with `[Atrium]` (the same board notice as the older bracketed prefix)",
  "verb.prompt": "send work or text to another session",
  "verb.wait": "wait for that session's turn to end",
  "verb.read": "read that session's screen",
  "verb.me": "my current links",
  "verb.child": "launch a sub-worker or peer",
  "verb.relate": "change a relationship",
  "verb.log": "add a line to peer news",
  "verb.news": "read peer news",
  "verb.children": "sub-session status",
  "verb.child-kill": "stop a sub-session",
  "verb.child-tools": "turn plugins or MCP on for a lean worker",
  "verb.child-wait": "wait for a sub-session to be ready",
  "verb.wake": "wake a sleeping session",
  "verb.models": "models you can launch",
  "verb.done": "close your assigned work (ok|failed)",
  "verb.item": "my current work",
  "verb.items": "work I handed out",
  "verb.guide": "detailed usage",
  "verb.docs": "doc check results, starting docs (init), turning on or off",
  "verb.usage": "subscription usage",
  "verb.ask": "leave a question for a person to decide as a decision card",
  "verb.todo": "leave tasks, commands, checks or deferred items for a person as to-do cards",
  "verb.plan": "the repo's goal and milestone lanes",
  "verb.revive": "bring back a closed, archived or ended session in the same conversation (your own finished worker, or when a person asks)",
  "verb.fork": "a new session that inherits a session's conversation (SDK uses API credits; only when a person asks)",
  "verb.answer": "answer a sub-session's question dialog (routine implementation and design yourself; feature removal, input or default changes, scope or cost, hard-to-undo or BRIEF conflicts go to a person via atrium ask)",
  "verb.schedule": "a board schedule that delivers text to you (or a sub-session) at a set time (wakes it if asleep)",
  "verb.know": "search this repo's past records, docs, comments and board work",
  "verb.merge": "let a merge held in report merging go through without review (only the session that handed it out or the lane manager)",
  "verb.land": "land your branch on the target branch (ff-only) before done ok; atrium land <worker> lands a --review or remote sub",
  "verb.cancel": "take back a message you sent that is still in the board queue (prompt --replace changes it)",
  "verb.inbox": "take messages waiting for you in the board queue now, without waiting for your turn to end",
  "verb.heavy": "run a full test suite, a build, a window test or a run with real agents in the board's PC-wide heavy turn (atrium heavy -- <command>)",
  // P443: 하위 워커의 이어 가기 약속(압축·끊김·다시 시작 뒤 싸게 정확히). 판·하네스 안내문과 자체 오케스트레이션 하위 안내문에 같은 한 문장(따옴표 없음).
  //   관계마다 안내문 파일을 나누지 않으려고 조건(하위 워커로 맡은 일이 있으면)을 문장에 둔다. 시스템 지시는 압축을 견딘다(p443 측정·조사)
  resumeRule: "As a sub-worker, commit to your branch after each step whose tests pass and append to the progress memo (the record file the task names, else the path `atrium item` shows): what you did and its commit, decisions and why, the next step, traps hit. After compaction or a restart, read the memo, `git log` and `git diff` first.",
  // P443: Claude Code 압축 뒤 SessionStart(compact) hook이 대화에 넣는 한 번의 알림(판 플러그인 폴더의 compact-notice.md)
  compactNotice: "[Atrium] The conversation was compacted. If you hold a task as a sub-worker, see the task and the progress memo path with `atrium item`, then read the progress memo, `git log` and `git diff` first, and continue.",
  "news.canon-first": "At the start, read the canon for what you touch first (`atrium know --for <path>`: .atrium/topics), then `atrium know` only for missing details", // K3
  "news.resume": "Sub-workers commit each step and append to the progress memo (`atrium item`); after compaction or a restart, read the memo, git log and git diff first",
};

const ko = {
  recordRule: "조사·감사·제안·인계 결과는 커밋하지 않고 `--record <파일>`로 done에 붙인다(문서는 지금 상태만, 날짜별 결정 로그 없음)",
  memoryRule: "다른 세션이 뒤에 쓸 프로젝트 사실은 하네스 메모리에만 두지 말고 done 보고나 `--record`에 적는다.", // K20
  knowRule: "시작할 때 건드릴 부분의 정본(`atrium know --for <경로|주제어>`가 가리키는 .atrium/topics/*.md)부터 읽고, 없는 세부만 `atrium know \"<물음>\"`로 한 번, 막히면 다시 찾는다(필요한 파일만 연다).",
  knowRulePlain: "시작할 때 건드릴 부분의 정본(`atrium know --for <경로|주제어>`가 가리키는 .atrium/topics/*.md)부터 읽고, 없는 세부만 `atrium know <따옴표로 묶은 물음>`로 한 번, 막히면 다시 찾는다(필요한 파일만 연다).",
  knowHintRule: "하위에게 맡기기 전에 그 일의 정본(`atrium know --for`)과 세부를 1~3번 찾아 지시의 힌트로 적는다.",
  scheduleRule: "나중에 다시 볼 일(원격 작업 끝, 리마인드)은 세션 안 예약 대신 `atrium schedule \"<글>\" --in 2h`로 건다(판이 그때 너를 깨워 넣는다).",
  scheduleRulePlain: "나중에 다시 볼 일(원격 작업 끝, 리마인드)은 세션 안 예약 대신 `atrium schedule <따옴표로 묶은 글> --in 2h`로 건다(판이 그때 너를 깨워 넣는다).",
  reviveRuleShort: "`atrium revive`는 판이 닫은 네 워커에, 그 밖의 세션과 `atrium fork`(SDK)는 사람이 말할 때만.",
  peerRule: "동료에게 `atrium prompt`로 보내는 것은 다섯 경우뿐이다: (1) 상대만 답하거나 정할 수 있는 질문, (2) 일·소유권 넘기기나 받기(넘길 때는 지금 상태와 다음 할 일을 함께), (3) 내 변경이 상대가 맡은 것(파일·설계·결정)이나 상대가 지금 하는 일을 깨거나 바꿀 때(바꾸기 전에), (4) 상대가 기다리는 답, (5) 사람이 전하라고 할 때. 끝날 때마다 결과 보고, 진행 알림, \"받았다/알겠다\" 답장, 상대 일과 상관없는 일은 보내지 않는다. 한 일은 보드가 동료 소식에 남긴다: 상대 일과 닿는 일을 시작할 때, 상대에게 묻기 전, 일을 넘겨받을 때 `atrium news`로 본다(남길 결정은 `atrium log \"<한 줄>\"`).",
  peerRuleShort: "동료에게는 다섯 경우(상대만 답할 질문, 일 넘기기·받기, 상대 일을 깨기 전, 기다리는 답, 사람이 시킨 전달)만 보내고 결과 보고·진행·답장은 안 보낸다. 최신 상태는 `atrium news`",
  boardIntro: "너는 Atrium 보드가 띄운 세션 안에서 돈다. 보드와는 셸의 `atrium` 명령으로 말한다(사용법 `atrium help`). ",
  boardHandOff: "다른 에이전트에게 일을 맡길 때는 `atrium prompt <이름> \"<할 일>\"`(새 워커는 `atrium child <이름> --prompt \"<할 일>\"`)로 맡기고 턴을 끝낸다. ",
  boardHandOffTail: " 하위가 `atrium done`으로 닫으면 보드가 그 보고를 가져다주고, 보고 없이 멈추면 한 번 알린다. 사람이 결과를 물어도 폴링하지 말고 보고가 오면 전한다. 화면은 `atrium read <이름>`. 지금 답이 꼭 필요할 때만 `--wait`(맡긴 뒤면 `atrium wait <이름>`).",
  boardSendOnly: "다른 에이전트에게는 `atrium prompt`로만 보낸다. 보드가 받는 쪽 차례에 맞춰 넣고 그 연결을 판에 남긴다. 받는 쪽이 지금 하는 일이 끝난 뒤 들어가면 될 글은 그냥 보낸다(대기열). 받는 쪽이 지금 하고 있는 일의 방향에 대한 추가 정보·정정이면 `--steer`(스티어링).",
  boardNotices: "\"[Atrium]\"(예전 \"[Atrium 보드]\" 등도)로 시작하는 글은 보드 알림이다. 판에서 잇거나 끊은 역할 연결은 알리지 않는다(`atrium me`).",
  boardWorkers: "따로 착지할 큰 일, 계속 관리할 일이나 사용자가 워커·하위 세션·워크트리를 말하면 atrium 스킬(atrium:atrium)대로 `atrium child`로 맡긴다. 조사와 네 일 안의 분할은 네 서브에이전트로 한다. 워커 모델을 말로 들으면 `atrium models`에서 고른다.",
  boardSleep: "보드는 오래 쉬는 리포의 세션을 모두 잠재우고, 리포가 바빠도 오래 쉰 세션은 혼자 잠재운다. 잠든 세션에 `atrium prompt`하면 보드가 깨운 뒤 넣는다. 미리 깨우려면 `atrium wake <이름>`으로 그 세션을(리포째 잠들었으면 그 리포를) 깨운다. ",
  boardRelation: "세션을 띄울 때 관계를 고른다: 협력·동료·같이·파트너면 `atrium child <이름> --peer`(동료), 워커·하위·맡겨·나눠면 기본(하위 워커), 그 밖에는 첫 지시와 역할로 판단한다. 첫 요청 앞의 \"[Atrium] 관계:\" 줄이 너의 관계와 보고 방식이다. 하위는 `atrium done ok|failed \"<보고>\"`로 닫고 쉰다. ",
  boardRelationTail: ". 바꾸기: `atrium relate <이름> sub|peer|none|auto`.",
  boardMe: "관계와 역할 연결은 `atrium me`가 보드의 지금 기록이다. 예전 알림과 다르면 이것을 믿는다. 매 턴 치지는 않는다.",
  boardAsk: "사람이 답할 질문(결정)으로 턴을 끝낼 때는 글로 묻고 그 질문을 `atrium ask \"<질문>\"`로 남긴다(보기가 있으면 `--option \"<보기>\"`. 권한·하네스 질문은 아니다. 하위 워커는 질문 창 대신 `atrium prompt <부모>`로 부모에게 묻는다. 사람에게 넘기는 일·명령·확인·미룬 일은 `atrium todo`로. 기다리지 않는 질문·확인은 `--no-wait`). 하위의 질문 창은 알림으로 온다: 일상 구현·설계는 `atrium answer`로 답하고, 기능 없앰·입력·기본값·범위·비용·되돌리기 어려움·BRIEF와 다름이면 `atrium ask`로 사람에게.",
  harnessHead: "너는 Atrium 보드가 띄운 세션 안에서 돈다. 보드와는 셸의 atrium 명령으로 말한다(필요할 때만 `atrium help`). 일은 `atrium prompt <이름> <따옴표로 묶은 할 일>`로 맡기고 턴을 끝낸다. 하위가 `atrium done`으로 닫으면 보드가 보고를 가져다주고 보고 없이 멈추면 알린다. 화면은 `atrium read <이름>`. 다른 에이전트에게는 이 명령으로만 보낸다. 맡은 일은 `atrium done ok|failed <보고>`로 닫고 쉰다. 조사·감사·제안·인계 결과는 커밋하지 않고 `--record <파일>`로 done에 붙인다(문서는 지금 상태만, 날짜별 결정 로그 없음). 결과를 물어도 폴링하지 말고 보고가 오면 전한다(--wait·`atrium wait`는 꼭 필요할 때만). 계속 대화할 하위 일은 `atrium child`, 결과만 받을 일은 하네스 서브에이전트, 모델은 `atrium models`. [Atrium](예전 [Atrium 보드] 등도)로 시작하는 글은 보드 알림이다. 잇거나 끊은 역할 연결은 알리지 않는다(`atrium me`).",
  harnessAsk: "사람이 답할 질문(결정)으로 턴을 끝낼 때는 글로 묻고 그 질문을 `atrium ask <따옴표로 묶은 질문>`로 남긴다(보기가 있으면 `--option <보기>`. 권한·하네스 질문은 아니다. 하위 워커는 질문 창 대신 `atrium prompt <부모>`로 부모에게 묻는다. 사람에게 넘기는 일·명령·확인·미룬 일은 `atrium todo`로. 기다리지 않는 질문·확인은 `--no-wait`). 하위의 질문 창은 알림으로 온다: 일상 구현·설계는 `atrium answer`로 답하고, 기능 없앰·입력·기본값·범위·비용·되돌리기 어려움·BRIEF와 다름이면 `atrium ask`로 사람에게.",
  harnessRemote: "원격 리눅스 워커는 `atrium me`에 원격 기계 줄이 있을 때만 `atrium child <이름> --machine <기계>`.", // P453
  orchHead: "너는 Atrium 보드가 띄운 세션 안에서 돈다. 이 세션은 자체 오케스트레이션 하네스다: 일은 평소처럼 하네스 안에서 나눠 돌린다(하위 에이전트, 위임, DAG, 팀 모두 하네스의 방식대로 쓴다). atrium 명령은 보드와 말할 때만 쓴다(보드의 다른 세션에게 보내기, 맡은 일 보고 atrium done). 보드는 하위 세션을 만들어 주지 않는다(atrium child 없음). 하위로 내려가는 작업은 네가 하네스 안에서 서브에이전트를 만들어 나눠 맡긴다. 보드에서 하위 세션을 만들 필요가 없다.",
  orchTail: "[Atrium](예전 [Atrium 보드] 등도)로 시작하는 글은 보드 알림이다. 지금 쓸 수 있는 atrium 명령은 `atrium help`가 보인다(관계가 바뀌면 달라진다). 보드에 없는 명령은 보드가 거절한다. ",
  orchSub: "너는 보드에서 부모 세션의 하위다. 보드와는 셸의 atrium 명령으로 부모하고만 말한다: 맡은 일 보기 `atrium item`, 부모에게 묻거나 넘기기 `atrium prompt <부모 이름> <따옴표로 묶은 글>`(부모 이름은 `atrium me`), 끝나면 `atrium done ok|failed <따옴표로 묶은 보고>`로 닫는다. 읽기 전용 `atrium me`·`atrium usage`. 사람에게 물을 것도 하네스의 질문 도구(Ask user 등) 대신 `atrium prompt <부모 이름> <따옴표로 묶은 질문>`로 부모에게 묻는다(부모가 정하거나 사람에게 올린다). 같은 물음을 질문 창과 atrium prompt 두 길로 보내지 않고 한 길로만 묻는다(답을 기다리려면 --wait).",
  orchFree: "보드와는 셸의 atrium 명령으로 말한다. 다른 보드 세션에게 보낼 때는 `atrium prompt <이름> <따옴표로 묶은 글>`, 화면은 `atrium read <이름>`, 연결 기록은 `atrium me`. 맡은 일이 있으면 끝나면 `atrium done ok|failed <보고>`로 닫는다.",
  orchFreeAsk: "사람에게 답을 받아야 하는 질문으로 턴을 끝낼 때는 글로 묻고 그 질문을 `atrium ask <따옴표로 묶은 질문>`로 남긴다. 사람에게 넘기는 일·명령·확인·미룬 일은 `atrium todo`로.",
  pluginDescription: "Atrium 보드가 띄운 에이전트에게 주는 보드 명령(atrium)과 스킬",
  newsHead: "[Atrium] 판 안내가 늘었다:",
  noticeHead: "[Atrium] 판 명령이 늘었다:",
  moreHelp: "(자세히는 atrium help)",
  "news.records": "조사·감사·제안·측정·인계 결과는 커밋하지 않고 `atrium done ok \"<보고>\" --record <파일>`로 붙인다(문서는 지금 상태만)",
  "news.know-start": "시작할 때 건드릴 부분을 `atrium know`로 한 번 찾고 막히면 다시 찾는다",
  "news.know-hint": "하위에게 맡기기 전에 그 일이 건드릴 부분을 `atrium know`로 1~3번 찾아 지시의 힌트로 적는다",
  "news.ask-parent": "하위 세션은 사람에게 묻는 질문 창 대신 `atrium prompt <부모>`로 부모에게 묻는다",
  "news.schedule": "오래 기다릴 일은 `atrium schedule \"<글>\" --in 2h`로 판에 예약하고 쉰다",
  "news.atrium-prefix": "판 알림 머리는 이제 `[Atrium]`이다(옛 `[Atrium 보드]`와 같은 판 알림)",
  "verb.prompt": "다른 세션에게 일·글 보내기",
  "verb.wait": "그 세션의 턴 끝 기다리기",
  "verb.read": "그 세션 화면 읽기",
  "verb.me": "나의 지금 연결",
  "verb.child": "하위 워커·동료 띄우기",
  "verb.relate": "관계 바꾸기",
  "verb.log": "동료 소식에 한 줄 남기기",
  "verb.news": "동료 소식 읽기",
  "verb.children": "하위 세션 상태",
  "verb.child-kill": "하위 세션 끄기",
  "verb.child-tools": "가볍게 띄운 워커에게 플러그인·MCP 켜기",
  "verb.child-wait": "하위 세션 준비 기다리기",
  "verb.wake": "잠든 세션 깨우기",
  "verb.models": "띄울 수 있는 모델",
  "verb.done": "맡은 일 닫기(ok|failed)",
  "verb.item": "나의 지금 일",
  "verb.items": "내가 맡긴 일들",
  "verb.guide": "자세한 사용법",
  "verb.docs": "문서 점검 결과·문서 시작(init)·켜기·끄기",
  "verb.usage": "구독 사용량",
  "verb.ask": "사람이 정할 질문을 결정 카드로 남기기",
  "verb.todo": "사람에게 넘기는 일·명령·확인·미룬 일을 할 일 카드로 남기기",
  "verb.plan": "리포의 목표·마일스톤 레인",
  "verb.revive": "닫힌·보관된·끝난 세션을 같은 대화로 되살리기(네 끝난 워커, 또는 사람이 시킬 때)",
  "verb.fork": "세션의 대화를 이어받는 새 세션(SDK면 API 크레딧, 사람이 시킬 때만)",
  "verb.answer": "하위의 질문 창에 답하기(일상 구현·설계는 직접, 기능 없앰·입력/기본값·범위/비용·되돌리기 어려움·BRIEF와 다름은 atrium ask로 사람에게)",
  "verb.schedule": "정한 때에 나(또는 일 하위)에게 글을 넣는 판 예약(잠들어도 깨워 넣는다)",
  "verb.know": "이 리포의 예전 기록·문서·주석·판 일에서 찾기",
  "verb.land": "done ok 전에 네 브랜치를 대상 브랜치에 착지(ff-only). atrium land <워커>는 --review·원격 하위를 착지",
  "verb.cancel": "보낸 글 가운데 아직 판 대기열인 것 거두기(바꾸기는 prompt --replace)",
  "verb.inbox": "판 대기열에서 나에게 온 글을 턴 끝을 기다리지 않고 지금 꺼내 받기",
  "verb.heavy": "전체 시험·빌드·창 시험·실제 에이전트 확인을 판이 주는 이 PC 전체의 무거운 작업 차례에 돌리기(atrium heavy -- <명령>)",
  // P443: 하위 워커의 이어 가기 약속(en의 같은 열쇠 주석)
  resumeRule: "하위 워커로 맡은 일은 시험이 통과한 단계마다 브랜치에 커밋하고 진행 메모(일이 정한 기록 파일, 없으면 `atrium item`이 알려 주는 자리)에 한 것·커밋, 정한 것·까닭, 다음 할 일, 겪은 함정을 덧붙인다. 압축·다시 시작 뒤에는 진행 메모, `git log`, `git diff`부터 읽고 잇는다.",
  compactNotice: "[Atrium] 대화가 압축됐다. 하위 워커로 맡은 일이 있으면 `atrium item`이 알려 주는 일과 진행 메모 자리를 보고, 진행 메모, `git log`, `git diff`부터 읽고 잇는다.",
  "news.canon-first": "시작할 때 건드릴 곳의 정본(`atrium know --for <경로>`: .atrium/topics)부터 읽고, 없는 세부만 `atrium know`로 찾는다", // K3
  "news.resume": "하위 워커는 단계마다 커밋하고 진행 메모(`atrium item`)에 덧붙이며, 압축·다시 시작 뒤에는 진행 메모, git log, git diff부터 읽는다",
};

// 조립한 안내문(언어마다 같은 꼴, P418 전 launch.mjs·harness.mjs가 잇던 순서 그대로)
for (const d of [en, ko]) {
  d.boardPrompt = [
    d.boardIntro + d.knowRule,
    d.boardHandOff + d.knowHintRule + d.boardHandOffTail,
    d.boardSendOnly,
    d.boardNotices,
    d.boardWorkers,
    d.boardSleep + d.reviveRuleShort + ' ' + d.scheduleRule,
    d.boardRelation + d.recordRule + '. ' + d.memoryRule + ' ' + d.peerRuleShort + d.boardRelationTail, // K20: 메모리 경계는 일 기록 바로 뒤
    d.resumeRule, // P443
    d.boardMe,
    d.boardAsk,
  ].join('\n');
  d.harnessPrompt = [d.harnessHead, d.memoryRule, d.harnessRemote, d.knowRulePlain, d.knowHintRule, d.reviveRuleShort, d.scheduleRulePlain, d.resumeRule, d.harnessAsk].join(' '); // P443: resumeRule. K20: memoryRule
}

// 동사 한 줄 뜻: ko에 없는 동사(merge 등)는 ko 알림이 계약의 does 첫 마디를 쓴다(P418 전과 같은 글). en은 모든 동사를 둔다(p418 시험)
export const TEXTS = { en, ko };
export const briefText = makeT(TEXTS, 'brief');

// 워크스페이스에 .atrium/topics/*.md 정본이 없을 때 know 규칙을 뺀 판 안내문(10줄 유지). hasTopics가 참이면 기본 boardPrompt 그대로
export function buildBoardPrompt(lang, { hasTopics = true } = {}) {
  if (hasTopics) return briefText(lang, 'boardPrompt');
  const d = TEXTS[langOf(lang)] || en;
  return [
    d.boardIntro.trimEnd(),
    d.boardHandOff.trimEnd() + d.boardHandOffTail,
    d.boardSendOnly,
    d.boardNotices,
    d.boardWorkers,
    d.boardSleep + d.reviveRuleShort + ' ' + d.scheduleRule,
    d.boardRelation + d.recordRule + '. ' + d.memoryRule + ' ' + d.peerRuleShort + d.boardRelationTail,
    d.resumeRule,
    d.boardMe,
    d.boardAsk,
  ].join('\n');
}

// 워크스페이스에 .atrium/topics/*.md 정본이 없을 때 know 규칙을 뺀 하네스 안내문(줄바꿈·따옴표 없는 한 줄). hasTopics가 참이면 기본 harnessPrompt 그대로
export function buildHarnessPrompt(lang, { hasTopics = true } = {}) {
  if (hasTopics) return briefText(lang, 'harnessPrompt');
  const d = TEXTS[langOf(lang)] || en;
  return [d.harnessHead, d.memoryRule, d.harnessRemote, d.reviveRuleShort, d.scheduleRulePlain, d.resumeRule, d.harnessAsk].join(' ');
}
