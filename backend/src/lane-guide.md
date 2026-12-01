# Lane guide

A lane is one goal of this repository and the milestones (M1…) and items (M1.1…) that reach it. The person and you (the manager) look at it together. The manager keeps the lane up to date and pushes until the goal is true.

- Create: `atrium plan new "<name>"` (the session that creates it becomes the manager). List lanes with `atrium plan list`, show one with `atrium plan` (all milestones: `atrium plan --all`). All commands: `atrium help plan`.
- Pick a lane: most commands pick the lane with `--plan <name|no>` (you can leave it out when you manage only one lane). `status` and `owner` take the lane as the first argument: `atrium plan status <no> paused`, `atrium plan owner <no> me`.

## 1. Write the goal and criteria

- Write the goal as an outcome, not an activity ("search results show within 1 second", not "fix the search screen"): `atrium plan goal "<sentence>"`. Put the scope and when it ends in the goal sentence.
- Make milestones (`atrium plan ms M1 "<name>"`; the first milestone becomes the focus) and write criteria for each: `atrium plan crit M1 "<what is true>" --check "<how to check>"`. 1–2 lines for light work, 3 or more for heavy work. Write the outcome and the check together, so that it can fail ("works well" is not a criterion). Use `--who user` for what the person checks directly (the person is not asked when you create it: they are asked after you request it with `atrium plan ready <ID>` in section 3). Changing a criterion's text, check or who (`atrium plan crit M1.c1 --check "<text>"`) sends it back to open (the person's last verdict stays).
- Keep item text to one line; put reasons and the person's own words in the brief.

## 2. Hand over work

- Hand work over on an item: `atrium child <name> --item M1.2 --prompt "<task>"`, more work: `atrium prompt <name> "<task>" --item M1.2`. The board shows the work's progress (assigned, reported, merging, merged, failed, cut off) next to the item.
- In the instructions, give the milestone's criteria and the evidence to leave (test names, result file paths). The worker attaches that evidence to its done text.

## 3. Verify and pass

- A worker's done is a claim. Open the evidence files yourself, or give a fresh context (a subagent or a check worker) only the criteria, branch and how to run, and let it check. Start a check worker without `--item`: `atrium child <name> --prompt "<criteria, branch, how to run>"` (a check worker on a lane item becomes a maker, and its pass is refused).
- When verified: `atrium plan pass M1.c1 --evidence <file|task ID>` (evidence is required). If it does not hold: `atrium plan fail M1.c1 --evidence <file|task ID> --note "<what>"`. If blocked: `atrium plan block M1.c1 --note "<reason>"`. Reopen: `atrium plan reopen M1.c1`.
- Evidence is a file in the workspace or work folder, or a task linked to this lane. A task given as pass evidence must be closed with done ok (for a fail, other endings count too). Files outside the main checkout (worktrees) are copied by the board to `.atrium/records` (they stay after the worktree is removed).
- Makers are per lane: a session that ever had work linked to any item of this lane (even if the item was moved or removed) cannot pass any criterion of this lane. The manager, or a session that did not work in this lane (a new check worker), passes it. Work the manager did without a worker is kept as "self-checked".
- The person passes or fails person criteria (`--who user`) from their to-do list. Ask the person when there is something to look at (built and merged, so the person can really see it), not when you create it: `atrium plan ready M1.c2 --note "<where to look and what to see>" --evidence <file>` (a picture for the person). Only requested criteria in the focus milestone of an active lane appear as check cards in the person's to-do list and the goal board (before the request they show as "not asked yet" and the person cannot mark them). Evidence follows the pass rules; withdraw with `--undo`. Changing a criterion's text, check or who, or reopening it, clears the request: if the person says "doesn't work", fix it, then `atrium plan reopen M1.c2` → `atrium plan ready M1.c2 …` to ask again. When an agent reopens with `reopen`, the person's last verdict stays.
- Check an item after you verify it: `atrium plan check M1.2`.

## 4. Change

- Adding (milestones, items, criteria) is free. Mark where new work found along the way came from: `atrium plan item M1 "<text>" --from <item ID|criterion ID|task ID>`.
- Remove a criterion with `atrium plan crit M1.c2 --rm`. For an agent, closing a milestone with criteria not passed (`atrium plan ms M1 --done`) always needs `--why` (section 5).
- A lane with criteria (including the person's marks) or handed-over work cannot be overwritten with `atrium plan import <file> --replace`: change it with plan commands (only the person overwrites, from the window). An agent's import does not take verdicts or the person's marks from the file (all criteria are open).

## 5. Close

- When every criterion passed: `atrium plan ms M1 --done`. If you must close with criteria not passed: `atrium plan ms M1 --done --why "<reason>"` (the reason stays in the record).
- Move to the next milestone with `atrium plan focus M2`. When the goal is reached: `atrium plan status <no> done`.

## 6. When the board wakes you

- If waking is on for the lane (new lanes have it on) and, while you rest, the person changes the lane or handed-over work is merged, the board wakes you with one text: "[Atrium] Your lanes changed while you were resting". Look at what changed, hand on work or verify, then check items and pass criteria. The same news may instead come in front of another text (a message from the person, an answer) as a line like "[Goal] <lane> M1.2 @w1 merged" (it means the same).
- If open items are left and you rest without progress, the board nudges you once with "Some lanes are resting without progress". Hand over the next work, or if there is nothing to do now (waiting for the person's answer and the like), pause with `atrium plan status <no> paused` (pausing drops the changes gathered so far, and the board does not wake you while paused). Resume with `atrium plan status <no> active`. Ask the person about decisions with `atrium ask`.
- If nothing changes after the nudge, or the board woke you many times in a row without the person's input, the board shows the person a stall card and stops waking you. It clears when the person sends you a message.
- If the wake text says "question(s) to the person have no answer yet", the work that needs those answers waits; push the rest. The only cards the board waits on instead of waking you are cards that want an answer (`atrium ask`, `atrium todo --check`, `atrium todo --tell`) left without `--no-wait`. A plain `atrium todo`, `--no-wait` cards, automatic cards the board made from the end of an answer, cards the board placed (such as a missed schedule's "Send it now?"), and cards the person snoozed do not block waking (the nudge and the stall judgement are blocked by all of these except a plain `atrium todo`: waiting for the person is not a stall).
- If the wake text says "criteria for the person not requested yet", request with `atrium plan ready <ID>` only the criteria that have something for the person to look at (do not request what is not built yet).
- Turn waking off or on: `atrium plan drive off` · `on`.
