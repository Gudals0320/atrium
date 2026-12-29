// P418 atrium 스킬 글 사전(영어 전환 U2): 판 플러그인의 skills/atrium/SKILL.md(branch.mjs boardSkill)를 언어별로 둔다.
// 세션은 띄울 때의 언어(sessions.lang)의 플러그인 폴더를 받는다(backend.mjs pluginFor). ko 값은 P418 전의 글을 한 글자도 바꾸지 않고 옮겼다.
// body는 동료 규칙(texts/brief.mjs peerRule, cli-contract.mjs PEER_RULE)을 받아 끼운다. 크기 상한은 backend/test/text-limits.mjs p8·p41·p46(ko steps, en stepsEn).
// en의 [Decision]·[Check]·[Do]는 영어 판의 답 글 꼬리표(p416 설계 (b)), ko는 [결정]·[확인]·[실행] 그대로.
import { makeT } from './index.mjs';

export const TEXTS = {
  en: {
    description: "How to work on the Atrium board. Launch workers (sub-sessions) or peers for large units of work, run code work in worktrees, and collect and merge the answers. Use it when the user mentions workers, sub-sessions, parallel work, splitting work, worktrees, peers, collaboration, spawn workers or sub-sessions, and, even unasked, when a large unit can land on its own. Works only in sessions launched by the Atrium board.",
    legacyDescription: "Old name of the atrium skill (same content). Creates workers (sub-sessions) to split work and collects their answers. Works only in sessions launched by the Atrium board.",
    body: ({ peerRule }) => `# Working on the Atrium board: splitting work across workers

You create workers (sub-sessions) with the \`atrium\` command. A worker is a full board session: it shows up as a card on the board, is linked to you by a role line, and inherits your folder, model, reasoning effort and approval mode. A worker splits its task among its own subagents; only the worker builds, tests, commits and lands. The board enforces no limit.

## When to use

- When the user mentions workers, sub-sessions or worktrees.
- When nothing is said: large work that lands on its own or that you will keep managing (worktree code, drafts refined over time) goes to workers; research where you only need the result goes to your subagents. Do it yourself when it is small or needs constant alignment.

## Choosing the relationship

Choose the relationship when you launch (who launched whom is recorded either way).
- Sub-worker (default): worker, sub, delegate, split, parallel, or a piece of your own work. When finished it reports to you with \`atrium done\`, and child-kill stops it along with you.
- Peer (\`--peer\`): collaborator, peer, together, partner, or a different job at the same level. Left out of child-kill. ` + peerRule + `
- If nothing is said, judge from the first instruction and the role. To change: \`atrium relate <name> sub|peer|none|auto\`.

## Steps

1. Create (one worker per large unit): \`atrium child <name> --prompt "<instructions>"\`
   - Choose a name that lets a person looking at the board tell what the worker is doing: the task or role in a few words (e.g. api-tests, reviewer, ko-copy, login-bug). Use numbered names like w1 or ds1 only for truly trivial work. Name it for this task.
   - Rules: starts with a lowercase letter, only lowercase letters, digits, - and _, up to 32 characters, unique across the board. If the answer is \`name_taken\`, choose another name.
   - Put tasks that touch the same files or tests in one worktree. As a guide, at most 3 working worktrees per repo; queue the next bundle behind a running one.
   - For code changes add \`--worktree <name>\`: a worktree on branch \`worktree-<name>\` (Claude Code uses \`claude -w\`; for other kinds the board creates it). Don't run \`git worktree add\` or make sibling folders yourself. omo merges straight into the checked-out branch, so always use \`--worktree\` with it.
   - Another folder: \`--cwd C:/Workspace/x\` (forward slashes). Role name: \`--role reviewer\` (default: worker).
   - Pick the model and reasoning effort to fit the work: \`--model haiku\` or \`--effort low\` for searching, summaries and simple edits, \`--effort high\` for design and hard debugging. Leave them out to inherit yours.
   - Claude Code workers start lean (your plugins and MCP off): turn on what it needs with \`--mcp\`/\`--plugin\` (all: \`--full\`), later \`atrium child-tools\`. Many same-shape tasks: give them in turn to a few \`--keep\` workers (each starts in a cleared conversation: shared rules go in \`--brief\` and the progress memo).
   - When the user names a model in words ("glm flash", "opus", "gpt-6.1-sol"), look at the list with \`atrium models\` and launch with the command on the best-matching line (\`--model\` takes only the exact name). Don't ask the user for the exact ID; ask only when several lines fit equally. Don't replace a model or worker the user named with a subagent.
2. Writing instructions (the text of \`--prompt\` or \`atrium prompt\`): before handing off, look up what the task will touch (modules, test tools, earlier units, measurements, pitfalls) 1-3 times with the canon (\`atrium know --for <path>\`) and \`atrium know "<question>"\` instead of relying on memory, and put the useful locations in the instructions as hints (pointers). Include the goal, what to do, what not to touch, the done criteria, which checks to run and which not, and what the report should contain (changed files and a five-line result; the commit hash for worktrees). The board tells the worker how to report. The worker does not know your conversation: put in the paths and facts it needs.
3. Hand off and end your turn: hand off with \`--prompt\` or \`atrium prompt <name> "<instructions>"\` and end your turn. When the worker closes with \`atrium done\`, the board delivers its report to you; if it stops without a report (idle, error, a person's answer, closed), the board tells you once. Don't poll.
   - Only when you need the answer right now: \`atrium prompt <name> "<instructions>" --wait\` (100 seconds at a time; if not yet, \`atrium wait <name>\`).
   - For several workers, make several shell calls in one response; busy or sleeping ones too.
   - Text that can wait until the receiver finishes its current work: just send it (queued). Extra information or a correction about the direction of the receiver's current work: \`--steer\` (steering).
   - Work you received as a sub-worker: when finished, close it with \`atrium done ok|failed "<report>"\` and go idle (while waiting on your own sub-workers, go idle without done).
4. Responses: screen with \`atrium read <name>\`; list, status and last response with \`atrium children\` (\`--all\` for everything below).
5. Collect, report, land: check each worker's answer (done criteria met, tests passing) and report a summary to the user. Send conflicts or gaps back to that worker.

- Links: \`atrium me\` is the current record of your parent, peers, subs, independents and role links. Role links made or cut on the board are not announced, so run it when you hear a name or role you don't know.
- Head: to launch a session that leads on its own in another folder, \`atrium child <name> --head --cwd <folder> --prompt "<instructions>"\`. The board detaches it after the first request, so don't give it more work or wait on it.
- Moderator: only when the user asks for a moderator, \`atrium child <name> --moderator --worktree <name> --prompt "<bundle>"\`. It hands the bundle to its own workers, takes their reports, gathers their work on its branch and lands it; you hear only that the bundle is done, a question, or a block. Give different bundles different files, and don't hand work to its workers yourself.
- Other kinds (Codex etc.): \`atrium child <name> --kind codex --model "<model>" --prompt "<instructions>"\`. It follows the rail's Codex settings and your approval mode. Handing off and waiting work the same way.
- Remote Linux (only on a board with remote machines on): find the machine name in the remote machines line of \`atrium me\` and run \`atrium child <name> --machine <machine> --prompt "<instructions>"\` (AGY only; \`--cwd '~/folder'\` is a path on that machine). No such line means this board can't.
- Slash commands (\`/ulw-plan\` etc.) must be at the very start of the input for the harness to take them: \`atrium prompt <name> --raw "<command>"\` (no header; a new sub-worker learns its task from \`atrium item\`).
- The OmO plan reviewer opens only when there is both a ulw-plan request and a record of touching \`.omo/plans/*.md\` with the read, write or edit tools. Plan files made by shell scripts don't show up in the tool record.

## Trust prompts

- If the response is \`needs_trust\` (stopped at a trust prompt), tell the user only the one sentence written in the response. Example: "Please answer the trust prompt on the @wt1 card on the board." Don't tell them to open a terminal outside the board, and don't answer it by sending keys yourself.
- For a worktree worker, once a person answers, the board relaunches it into the worktree from that card, and the \`--prompt\` instructions go in after that. Meanwhile don't send that worker anything else; wait with \`atrium child-wait <name>\`.
- \`needs_commit\` means the repository has no commits. Tell the user, and make a first commit only if they ask you to.

## Rules

- Type commands one line at a time, exactly in the shapes above. Don't mix in \`$variables\`, \`$(…)\`, pipes, \`&&\` or \`;\` (mixed commands wait for a person's approval).
- Send to other agents only with \`atrium prompt\` (the board keeps the link and the record).
- Docs only get their current state updated. Research, audit, proposal and handover results are not committed; attach them with \`atrium done ok "<report>" --record <file>\` (the board keeps them in \`.atrium/records/\` (outside git) and adds the path to the report). Don't create dated decision logs.
- A branch worker lands its own work: commit, \`git merge <target>\`, the repo tests, \`atrium land\`, then \`atrium done ok\`; the board then closes it and removes its worktree. For risky work (delivery, git and landing, permissions and keys, storage, harness connections) use \`--review\`: you review, then \`atrium land <name>\` (remote workers too). The board closes other finished workers about 10 minutes after done ok (unless \`--keep\` or work is left). Stop an unfinished one only when a person asks (\`atrium child-kill <name>\`, with its subs, not peers).
- When a worker opens a question dialog (AskUserQuestion, OmO ask_user_question), the board sends you the question and numbered choices as a notice instead of to a person. Decide routine implementation and design yourself and answer with \`atrium answer <name> <number|"text">\` (one after another if there are several questions); if it removes a feature, changes input or defaults, affects scope or cost, is hard to undo, or differs from the BRIEF, ask a person with \`atrium ask\` and answer with their reply. If you don't answer within 10 minutes (default), the board takes it to a person. If the same question comes both by the worker's \`atrium prompt\` (--wait) and a question dialog, answer one way only; an \`atrium prompt\` you send while the worker waits on you with --wait goes in as the answer to that wait.
- When a worker stops at a permission approval or trust prompt, don't answer for it. Tell the user "Please answer @name on the board."
- Workers that stay idle long go to sleep on their own. When waiting on outside work, run a background shell that signals the end, or if you only know the time, schedule with \`atrium schedule "<text>" --in 2h\` and go idle (it doesn't keep sleep away and wakes you then; for a sub-worker \`--to <name>\`, repeating \`--every 1d\`, list and delete \`--list\`, \`--cancel <number>\`; to wait on a condition, \`--when "<command>"\`: the board checks it without a turn and sends once it exits 0). To wake one ahead of time, \`atrium wake <name>\`.
- When a person names a session (name or ID) and asks to bring it back, use \`atrium revive <name|ID>\` (closed, archived, ended by a person or asleep, all back in the same conversation with relationships restored); when they ask to fork it with the SDK (API credits), use \`atrium fork <name|ID> --launcher claude-sdk\` (the original stays as it is; the new session is independent). Only when a person asks, except your own finished worker.
- If a worker can't answer because of a model error (the error line in \`atrium children\`), tell the user and relaunch with another line from \`atrium models\`.

## Asking a person (decision cards)

- A session working directly with a person (a session with no parent task) that has asked in text a question the person must decide ("Shall I wrap this up?", "Shall we go this way?") also leaves it on the board with \`atrium ask "<one-line question>" --option "<choice>" --option "<choice>" --why "<one line of context>"\`. Keep the text in the conversation as it is (the card does not replace the conversation). End your turn after leaving it.
- When the person answers on the card, a \`[Decision] <question> → <answer>\` message arrives. If they ignore it, nothing comes (the board doesn't ask again). If you get the answer in the conversation, close the card with \`atrium ask --done <number>\`.
- Permission, trust, model and harness prompts are not cards (the board reports them separately). Sub-workers don't leave cards; they ask their parent with \`atrium prompt\`.
- Close cards that are no longer needed with --done as well. List open cards with \`atrium ask --list\`.
- For a question you keep working past without waiting, \`--no-wait\` (the answer comes once you go idle). To stop and wait for the answer, \`--wait\`.

## Handing things to a person (to-do list)

- Write what a person needs to do in the conversation and also leave it on the board's to-do list with \`atrium todo "<one-line task>"\`. Commands for the person to run: \`--cmd "<command>"\` (repeat for several; the card gets a copy button).
- If the person needs to confirm something, \`--check\` (when they answer done or not done, a \`[Check] <task> → done: note\` message arrives). Marking a run card as done is only recorded; if you need to know, \`--tell\` (\`[Do] <task> → done\`).
- Deferred items: \`--later "YYYY-MM-DD HH:MM"\` (the board brings it up then) or \`--later "<condition>"\` (kept under "later" until a person pulls it out).
- Check results and done notices come once you go idle (to stop and wait, \`--wait\`).
- Close with \`atrium todo --done <number>\`, list with \`atrium todo --list\`. Sub-workers hand things to their parent with \`atrium prompt\`.

## The repo's goals and milestones (lanes)

- The repo's goals and milestones live in the board's lanes: \`atrium plan list\`. Read \`atrium guide lane\` first when you create or take on a lane.
- Unless told to change them, only read other people's lanes. Hand out items with \`--item\`.
`,
  },
  ko: {
    description: "Atrium 보드에서 일하는 법: 워커(하위 세션)나 동료를 띄워 큰 일을 맡기고, 코드는 워크트리에서 시키고, 답을 모아 합친다. 사용자가 워커, 하위 세션, 병렬, 나눠 맡기기, 워크트리, 동료, 협력, spawn workers, sub-sessions를 말할 때, 그리고 따로 착지할 큰 일이 있을 때 사용자가 말하지 않아도 쓴다. Atrium 보드가 띄운 세션에서만 된다.",
    legacyDescription: "atrium 스킬의 옛 이름(내용이 같다). 워커(하위 세션)를 만들어 일을 나눠 맡기고 답을 모아 온다. Atrium 보드가 띄운 세션에서만 된다.",
    body: ({ peerRule }) => `# Atrium 보드에서 일하기: 워커로 나눠 맡기기

너는 \`atrium\` 명령으로 워커(하위 세션)를 만든다. 워커는 보드에 카드로 보이는 정식 세션이고, 너와 역할 선으로 이어지고, 너의 폴더·모델·추론 수준·승인 방식를 물려받는다. 워커는 일을 서브에이전트로 나누고 빌드·시험·커밋·착지는 스스로 한다. 판이 막는 상한은 없다.

## 쓰는 때

- 사용자가 워커, 하위 세션, 워크트리를 말할 때.
- 말이 없으면: 따로 착지하거나 계속 관리할 큰 일(워크트리 코드, 길게 다듬는 시안)은 워커, 결과만 받을 조사는 너의 서브에이전트. 작거나 계속 맞춰야 하면 직접 한다.

## 관계 고르기

띄울 때 관계를 고른다(누가 띄웠는지는 어느 쪽이든 남는다).
- 하위 워커(기본): 워커·하위·맡겨·나눠·병렬, 또는 네 일의 한 조각. 끝나면 \`atrium done\`으로 너에게 보고하고 child-kill로 함께 꺼진다.
- 동료(\`--peer\`): 협력·동료·같이·파트너, 또는 같은 수준의 다른 일. child-kill에서 빠진다. ` + peerRule + `
- 말이 없으면 첫 지시와 역할로 판단한다. 바꾸기: \`atrium relate <이름> sub|peer|none|auto\`.

## 순서

1. 만들기(큰 일 하나에 워커 하나): \`atrium child <이름> --prompt "<지시>"\`
   - 이름은 사람이 보드에서 보고 무슨 일을 맡은 워커인지 알 수 있게 네가 생각해서 짓는다. 맡긴 일이나 역할을 짧게 말한다(예: api-tests, reviewer, ko-copy, login-bug). w1·ds1 같은 번호 이름은 일이 정말 하찮을 때만 쓴다. 예를 외우지 말고 이번 일에 맞게 짓는다.
   - 규칙: 영문 소문자로 시작, 소문자·숫자·-·_ 만, 32자까지, 판 전체에서 하나. 겹친다는 답(\`name_taken\`)이 오면 다른 이름으로 다시 짓는다.
   - 같은 파일·시험을 건드리는 일은 한 워크트리에 묶는다. 저장소마다 동시에 3개까지 권하고, 다음 묶음은 도는 것 뒤에 맡긴다.
   - 코드를 고치면 \`--worktree <이름>\`: 브랜치 \`worktree-<이름>\`의 워크트리가 생긴다(Claude Code는 \`claude -w\`, 다른 종류는 보드가 만든다). 직접 \`git worktree add\`나 형제 폴더를 만들지 않는다. omo는 체크아웃된 브랜치에 직접 합치니 늘 \`--worktree\`로.
   - 다른 폴더는 \`--cwd C:/Workspace/x\`(슬래시로). 역할 이름 \`--role 리뷰어\`(기본 워커).
   - 모델과 추론 수준은 일에 맞게 고른다: 찾기·요약·단순 수정은 \`--model haiku\`나 \`--effort low\`, 설계·어려운 디버깅은 \`--effort high\`. 빼면 너의 것을 물려받는다.
   - Claude Code 워커는 네 플러그인·MCP를 끄고 뜬다: 필요한 것만 \`--mcp\`·\`--plugin\`(전부 \`--full\`), 나중엔 \`atrium child-tools\`. 같은 꼴 일이 많으면 \`--keep\` 워커 몇에게 차례로(일마다 대화를 비우니 공통 규칙은 \`--brief\`·진행 메모에).
   - 사용자가 모델을 말로 하면("glm flash", "opus", "gpt-6.1-sol") \`atrium models\`로 목록을 보고 가장 맞는 줄의 명령으로 띄운다(\`--model\`은 정확한 이름만). 정확한 ID를 사용자에게 묻지 않고, 여러 줄이 똑같이 맞을 때만 묻는다. 사용자가 말한 모델·워커를 서브에이전트로 갈음하지 않는다.
2. 지시 쓰는 법(\`--prompt\`나 \`atrium prompt\`의 글): 맡기기 전에 그 일이 건드릴 부분(모듈, 시험 도구, 앞 단위, 측정값, 함정)을 기억 대신 관할 정본(\`atrium know --for <경로>\`)과 \`atrium know "<물음>"\`로 1~3번 찾고, 쓸 만한 위치를 지시의 힌트(포인터)로 적는다. 목표, 할 것, 손대지 말 것, 완료 기준, 돌릴·뺄 확인, 보고에 담을 것(바꾼 파일과 결과 다섯 줄, 워크트리면 커밋 해시). 보고하는 길은 보드가 알려 준다. 워커는 너의 대화를 모르니 필요한 경로와 사실을 적는다.
3. 맡기고 턴을 끝낸다: \`--prompt\`나 \`atrium prompt <이름> "<지시>"\`로 맡기고 턴을 끝낸다. 워커가 \`atrium done\`으로 닫으면 보드가 그 보고를 넣어 주고, 보고 없이 멈추면(쉼, 오류, 사람의 답, 닫힘) 한 번 알린다. 폴링하지 않는다.
   - 지금 답이 꼭 필요할 때만 \`atrium prompt <이름> "<지시>" --wait\`(한 번에 100초, 아직이면 \`atrium wait <이름>\`).
   - 여럿에게는 한 응답에 셸 호출을 여러 개 낸다(일하는 중·잠든 워커에게도).
   - 받는 쪽이 지금 하는 일이 끝난 뒤 들어가면 될 글은 그냥 보낸다(대기열). 받는 쪽이 지금 하고 있는 일의 방향에 대한 추가 정보·정정이면 \`--steer\`(스티어링).
   - 하위로 받은 일은 끝나면 \`atrium done ok|failed "<보고>"\`로 닫고 쉰다(네 하위를 기다리는 동안은 done 없이 쉰다).
4. 응답: 화면은 \`atrium read <이름>\`, 목록·상태·마지막 응답은 \`atrium children\`(\`--all\`이면 그 아래까지).
5. 모아 보고, 착지: 워커마다 답을 확인하고(완료 기준을 채웠는지, 시험이 통과했는지) 정리해 사용자에게 보고한다. 충돌이나 빠진 것은 그 워커에게 다시 시킨다.

- 연결: \`atrium me\`가 상위·동료·하위·독립과 역할 연결의 지금 기록이다. 판에서 잇거나 끊은 역할 연결은 알리지 않으니 모르는 이름·역할을 들으면 친다.
- 헤드: 다른 폴더에 따로 이끌 세션을 띄우라면 \`atrium child <이름> --head --cwd <폴더> --prompt "<지시>"\`. 첫 요청 뒤 보드가 떼므로 그 뒤로 시키거나 기다리지 않는다.
- 모더레이터: 사용자가 모더레이터를 말할 때만 \`atrium child <이름> --moderator --worktree <이름> --prompt "<묶음>"\`. 묶음을 제 워커들에게 나눠 맡기고 보고를 받아 제 브랜치에 모은 뒤 착지한다. 너에게는 묶음의 끝·질문·막힘만 온다. 묶음마다 파일이 겹치지 않게 맡기고, 그 워커들에게 직접 시키지 않는다.
- 다른 종류(Codex 등): \`atrium child <이름> --kind codex --model "<모델>" --prompt "<지시>"\`. 레일의 Codex 설정과 너의 승인 방식을 따른다. 시키기·기다리기는 같다.
- 원격 리눅스(원격이 켜진 판에서만): \`atrium me\`의 원격 기계 줄에서 이름을 보고 \`atrium child <이름> --machine <기계> --prompt "<지시>"\`(AGY만, \`--cwd '~/폴더'\`는 그 기계 경로). 그 줄이 없으면 이 판에서는 못 한다.
- 슬래시 명령(\`/ulw-plan\` 등)은 입력 맨 앞이어야 하네스가 받는다: \`atrium prompt <이름> --raw "<명령>"\`(머리 없음. 새 하위는 자기 일을 \`atrium item\`으로 안다).
- OmO 계획 검토자는 ulw-plan 요청과 \`.omo/plans/*.md\`를 read·write·edit 도구로 건드린 기록이 다 있어야 열린다. 셸 스크립트로 만든 계획 파일은 도구 기록에 잡히지 않는다.

## 신뢰 질문

- 응답이 \`needs_trust\`(신뢰 질문에서 멈춤)면 사용자에게 응답에 적힌 한 문장만 말한다. 예: "보드에서 @wt1 카드의 신뢰 질문에 답해 주세요." 보드 외부 터미널을 열라고 하지 않고, 네가 키를 보내 답하지 않는다.
- 워크트리 워커는 사람이 답하면 보드가 그 카드에서 워크트리로 다시 띄우고, \`--prompt\`의 지시는 그 뒤에 들어간다. 그동안 그 워커에게 따로 시키지 말고 \`atrium child-wait <이름>\`으로 기다린다.
- \`needs_commit\`이면 저장소에 커밋이 없는 것이다. 사용자에게 알리고, 첫 커밋을 만들라고 한 경우에만 만든다.

## 지킬 것

- 명령은 위 모양 그대로 한 줄씩 친다. \`$변수\`, \`$(…)\`, 파이프, \`&&\`, \`;\`를 섞지 않는다(섞으면 사람의 승인을 기다린다).
- 다른 에이전트에게는 \`atrium prompt\`로만 보낸다(보드가 선과 기록을 남긴다).
- 문서는 지금 상태만 고친다. 조사·감사·제안·인계 결과는 커밋하지 않고 \`atrium done ok "<보고>" --record <파일>\`로 붙인다(보드가 \`.atrium/records/\`(git 밖)에 두고 보고에 경로를 붙인다). 날짜별 결정 로그는 만들지 않는다.
- 브랜치에서 일한 워커는 스스로 착지한다: 커밋, \`git merge <대상>\`, 저장소 시험, \`atrium land\`, 그다음 \`atrium done ok\`. 보드가 닫고 워크트리를 지운다(\`--keep\`이면 둔다). 위험한 일(전달, git·착지, 권한·키, 데이터, 하네스 연결)은 \`--review\`로 맡겨 검토 뒤 네가 \`atrium land <이름>\`. 다른 끝난 워커는 done ok 10분 뒤 닫는다(일이 남으면 둔다). 덜 끝난 것은 사람이 시킬 때만 끈다(\`atrium child-kill <이름>\`, 아래도 함께).
- 워커가 질문 창(AskUserQuestion, OmO ask_user_question)을 띄우면 보드가 사람 대신 너에게 질문과 번호 붙인 보기를 알림으로 보낸다. 일상 구현·설계는 네가 정해 \`atrium answer <이름> <번호|"글">\`(질문이 여럿이면 차례로)로 답하고, 기능 없앰·입력·기본값·범위·비용·되돌리기 어려움·BRIEF와 다름이면 \`atrium ask\`로 사람에게 묻고 그 답으로 답한다. 기본 10분 안에 답하지 않으면 보드가 사람에게 올린다. 같은 물음이 워커의 \`atrium prompt\`(--wait)와 질문 창 두 길로 오면 한 길로만 답한다. 워커가 --wait로 너를 기다릴 때 보낸 \`atrium prompt\`는 그 기다림의 답으로 들어간다.
- 워커가 권한 승인·신뢰 질문으로 멈추면 대신 답하지 않는다. 사용자에게 "보드에서 @이름에 답해 주세요"라고 알린다.
- 오래 쉰 워커는 혼자 잠든다. 바깥 일을 기다리면 끝을 알릴 뒤 셸을 걸거나, 시각만 알면 \`atrium schedule "<글>" --in 2h\`로 판에 예약하고 쉰다(잠재우기를 막지 않고 그때 깨워 넣는다. 하위에게는 \`--to <이름>\`, 되풀이 \`--every 1d\`, 목록·지우기 \`--list\`·\`--cancel <번호>\`, 조건을 기다리면 \`--when "<명령>"\`: 판이 턴 없이 확인해 종료 코드 0이면 한 번 넣는다). 미리 깨우려면 \`atrium wake <이름>\`.
- 사람이 세션(이름·ID)을 되살리라고 하면 \`atrium revive <이름|ID>\`(닫힘·보관·사람이 끝냄·잠듦 모두 같은 대화와 관계로), SDK(API 크레딧)로 갈라 열라고 하면 \`atrium fork <이름|ID> --launcher claude-sdk\`(원래는 그대로, 새것은 독립). 사람이 시킬 때만(네 끝난 워커는 스스로).
- 워커가 모델 오류로 답하지 못하면(\`atrium children\`의 오류 줄) 사용자에게 알리고 \`atrium models\`의 다른 줄로 다시 띄운다.

## 사람에게 묻기(결정 카드)

- 사람과 직접 일하는 세션(일 상위가 없는 세션)이 사람이 정해야 할 질문("이대로 마무리할까요?", "이 방향으로 갈까요?")을 글로 물었으면 \`atrium ask "<질문 한 줄>" --option "<보기>" --option "<보기>" --why "<맥락 한 줄>"\`로 보드에도 남긴다. 대화의 글은 그대로 쓴다(카드는 대화를 갈음하지 않는다). 남긴 뒤 턴을 끝낸다.
- 사람이 카드에서 답하면 \`[결정] <질문> → <답>\` 글이 들어온다. 무시하면 아무것도 오지 않는다(되묻지 않는다). 대화로 답을 받으면 그 카드를 \`atrium ask --done <번호>\`로 닫는다.
- 권한·신뢰·모델·하네스 질문은 카드가 아니다(보드가 따로 알린다). 하위 워커는 카드를 남기지 않고 부모에게 \`atrium prompt\`로 묻는다.
- 쓸모없어진 카드도 --done으로 닫는다. 열린 카드 목록은 \`atrium ask --list\`.
- 답을 기다리지 않고 일을 이어 갈 질문은 \`--no-wait\`(답은 네가 쉬면 온다). 답을 기다리며 멈추면 \`--wait\`.

## 사람에게 넘기기(할 일 목록)

- 사람이 해야 할 일은 대화에 쓰고 \`atrium todo "<할 일 한 줄>"\`로 보드의 "할 일 목록"에도 남긴다. 사람이 칠 명령은 \`--cmd "<명령>"\`(여럿이면 되풀이, 카드에 복사 단추가 붙는다).
- 사람이 확인해 줘야 하면 \`--check\`(사람이 됐다/안 됐다로 답하면 \`[확인] <할 일> → 됐다: 메모\` 글이 온다). 실행 카드의 했음은 기록만 되고, 알아야 하면 \`--tell\`(\`[실행] <할 일> → 했음\`).
- 나중으로 미룬 일은 \`--later "YYYY-MM-DD HH:MM"\`(그때 보드가 띄운다) 또는 \`--later "<조건 글>"\`(사람이 꺼낼 때까지 "나중"에 둔다).
- 확인 결과와 했음 알림은 네가 쉬면 온다(기다리며 멈추면 \`--wait\`).
- 닫기 \`atrium todo --done <번호>\`, 목록 \`atrium todo --list\`. 하위 워커는 부모에게 \`atrium prompt\`로 넘긴다.

## 리포의 목표·마일스톤(레인)

- 리포의 목표·마일스톤은 보드의 레인에 있다: \`atrium plan list\`. 레인을 만들거나 맡으면 \`atrium guide lane\`을 먼저 읽는다.
- 고치라는 지시가 없으면 남의 레인은 읽기만 한다. 항목은 \`--item\`으로 맡긴다.
`,
  },
};
export const skillText = makeT(TEXTS, 'skill');
