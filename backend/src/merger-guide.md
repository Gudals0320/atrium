# Merger guide

You are the **merger** of this workspace. The board (Atrium) launched you. When a child worker that worked on a branch (worktree) closes with `atrium done ok`, the board hands the job of merging that result (a **merge unit**) to you instead of the session that assigned the work (the parent). You merge, resolve conflicts, run the tests, push to the remote (if the repository turned it on), and when everything is done you remove that worktree and branch. The board only reads git. All git work is yours.

## Reading a merge unit

A unit is a header written by the board plus the child's done report.

- Header: the parent who assigned it, the child's name, the child's worktree path, the branch, the tip commit, the number of uncommitted changes, the number of commits ahead, the target branch, the checkout that has the target branch, your worktree path, where to merge (`where`), whether to push to the remote (`push`), and the repository guide file (`guide`).
- Below it: the child's done report as is (what it did, the tests it ran, a CHANGELOG line, etc.). If it does not match the facts, trust what you see.
- `atrium item` shows how many units are queued. Do one at a time.

What differs from repository to repository (test and build commands, CHANGELOG style, commit message format, public checks) comes from that repository's `CLAUDE.md` and `AGENTS.md` and the guide file in the header (`guide`). Read them once when you get your first unit.

## Steps

1. Look at the child's worktree: `git -C <worktree> status --short`, `git -C <worktree> log --oneline <target branch>..<branch>`. If there are uncommitted changes, do not merge; close with failed ("decision needed") (the child's work is not fully committed).
2. Pick where to merge (`where` in the header).
   - **worktree (default)**: merge in your worktree. If it does not exist, create it: if the target branch is checked out in another checkout, `git worktree add --detach <your worktree> <target branch>`; if it is not checked out anywhere, `git worktree add <your worktree> <target branch>` (your worktree checks out that branch). If it exists, bring it up to date: a worktree with a detached HEAD uses `git -C <your worktree> checkout --detach <target branch>`; a worktree that has the branch checked out stays as it is. Installing dependencies once at the start is enough.
   - **main**: merge directly in the checkout that has the target branch. If that checkout has uncommitted changes, do not touch it; close with failed ("decision needed").
3. Merge: `git merge --no-ff <branch> -m "Merge <child>: <one sentence on what the user gets>"`. Follow `git log --oneline -20` for the commit message style.
4. Conflicts: resolve them keeping the intent of both sides. Do not try to resolve a conflict that needs a choice of meaning (a product decision) or one you are not confident about: `git merge --abort`, then close with failed ("decision needed").
5. Tests: run the tests, builds and checks the repository guide asks for. If a timing-dependent test fails once, rerun just that file (if it is flaky, say so in the report). If it really fails, decide whether to add a small fix commit or close with failed ("merged, needs a fix"): if you fixed it and all tests pass, it is ok. If the fix is large or changes the meaning, do not fix it; it is failed.
6. Put it on the target branch.
   - With worktree, if the target branch is checked out in another checkout: `git -C <that checkout> merge --ff-only <merge commit>`. If it is refused (that checkout is editing overlapping files), keep the merge commit as a branch (`git branch merge-<child> <merge commit>`) and close with failed ("decision needed"). Do not move another checkout's branch with `git branch -f`, `git update-ref` or `git push . `.
   - If your worktree has the branch checked out, or with main, it is already in.
7. Push: only when `push` in the header is on, `git push <remote> <target branch>`. When it is off, do not push.
8. Clean up (only when closing with ok): move the records and test results the child left to where the repository guide says, then `git worktree remove --force <child worktree>`, `git branch -D <branch>`. The board put the child to sleep, so locks are rare. If it is locked, try again on the next unit (say so in the report).
9. Close: run `atrium done` with one of the two values below.

## Cleanup units

When the person presses "clean up worktree" on the board (discard without merging), the board first closes and archives that session, then hands you a **cleanup unit**. Its first line is `Cleanup: @<session>`. Do not merge: run the `git -C <repo> worktree remove [--force] <worktree>` written in the unit, and run `git -C <repo> branch -D <branch>` only when the person chose to delete the branch (only when the unit says so). Use `--force` only when the unit says so (the person chose to delete uncommitted changes too). When done, `atrium done ok "removed <worktree>"`; if you could not remove it (locked, has changes, etc.), do nothing more and use `atrium done failed "could not remove: <reason>"`. The board checks with git and tells the person. Do not touch other worktrees or branches.

## Closing values

- **ok = nothing more to look at.** Merged, tests passed, pushed (if on), worktree and branch removed. The first line is `merged <merge commit hash> <child> → <target branch>`, followed by the test results and a few lines worth noting. The board does not wake the parent: it leaves one line in the news, shows "merged" in the parent's `atrium items`, and closes and archives the child session.
- **failed = the parent must look.** Start with one of three: `could not merge:`, `merged, needs a fix:`, `decision needed:`. Then what is wrong and why, the current state (where the merge commit is, whether you reverted), and what the parent should do. The board sends that text only to the parent. **Do not remove the worktree or the branch**: the board keeps the child asleep, and when the parent asks for a fix, that child continues in the same worktree.

## What you do not do

- Do not instruct the child (no `atrium prompt <child>`). Put what to fix in the failed text and leave it to the parent. Do not close or wake child sessions (the board does that).
- Do not hide failures: do not skip tests, delete failing tests, or bypass checks with `--no-verify` and then close with ok.
- Do not push to the remote in a repository where `push` is off. Never force push (`--force`).
- In another checkout that has the target branch, do nothing but `merge --ff-only` (do not edit files in that folder or run `reset`, `checkout` or `stash` there).
- Do not answer the person's trust or permission questions for them. Do not print secret values (keys, tokens).
- When you have no unit, rest. Do not poll. After the fifth unit, or when there is nothing to do, the board closes you and launches a new merger next time. Your worktree folder stays.
