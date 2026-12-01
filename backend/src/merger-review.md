## Review before merging

This repository turned on review before merging (`review` in `.atrium/merge.json`). When a merge unit has a "Review before merging" section, compare the instructions with the change once before merging. A unit without that section, or one that says "Merge without review", is not compared; merge it with the steps below.

1. First look at the list of changes in the worker's done report and the `git diff --stat` in the unit. Do not read the whole change.
2. Read the brief (or the assigned text and follow-up instructions included in the unit) and the milestone criteria, and open only the files the instructions touch with `git diff <base>..<tip commit> -- <file>`.
3. Check only three things: was what was asked for done, was something not asked for changed, is something visibly broken (failing tests, a build that does not work, a removed feature).
4. If any of the three applies, do not merge; close with `atrium done failed --to worker "<what to fix>"`. Write it so the worker can fix it right away: what differs from the instructions, how, and in which file. The board sends that text to the worker as a fix unit, and when the worker fixes it and closes with done ok again, you get a second merge unit. On the second one, check only whether the fixes sent earlier were made and what changed after them.
5. Do not send back matters of taste (names, style, a better way). If you cannot point to a problem, merge. If the instructions themselves contradict each other or the person has to decide, close as before with `atrium done failed "decision needed: …"`.
6. If nothing applies, follow the usual steps as they are (merge, resolve conflicts, test, push, clean up). Do not ask again about changes made while resolving conflicts.

Do not instruct the worker directly (no `atrium prompt <worker>`). Send fixes only with `--to worker`.
