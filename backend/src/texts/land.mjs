// k16 워커 착지 글 사전(land.mjs·land-plan.mjs, atrium land). 받는 쪽: 거절·안내 = 명령을 친 세션의 언어, done 글 꼬리 = 받는 부모의 언어.
const P = '[Atrium]'; // 판 알림 머리(text.mjs BOARD_PREFIX와 같다. 이 사전은 하네스 bin에도 실려 text.mjs를 끌어오지 않는다)

const BT = '\x60';
const c = (s) => BT + s + BT;
// heavy: 브랜치 워커 일 머리 꼬리 끝의 무거운 작업 규칙(전체 시험·빌드·창 시험·실제 확인은 atrium heavy로, 2026-12-21 워커들이 전체 시험·빌드를 겹쳐 돌려 PC가 멈추듯 느려졌다)
// 검토는 최대 2번, 남은 꼭 고칠 지적과 못 돌린 확인은 착지·done 전에 부모에게(자체 오케스트레이션 하네스에도 가므로 서브에이전트라는 말을 쓰지 않는다)
// bundle: 모더레이터의 워커. 전체 시험은 모더레이터가 묶음 끝에 한 번 돌린다(워커마다 돌리면 같은 시험이 겹친다)
const HEAVY_EN = (bundle) => ' At the end have the diff reviewed at most twice, by a fresh reviewer if you can start one; if a must-fix finding still remains, give it to your parent before landing and done. Run full test suites, builds, window (e2e) tests and runs with real agents with ' + c('atrium heavy -- <command>') + ' (the board\'s PC-wide turn). Do not put long runs (backtests, training, tens of minutes) in ' + c('atrium heavy') + '; run them separately with fewer threads. ' + (bundle ? 'Run only the tests for what you changed: your parent (the moderator) runs the full suite once for the whole bundle, so do not run it yourself.' : 'While working run only the tests for what you changed; run the full suite once before landing, several suites one after the other, and build the app only when the UI bundle changed.') + ' Do not repeat a passed check while the code is unchanged. If a check that the instructions or the repo\'s QA rule require cannot run, tell your parent with ' + c('atrium prompt') + ' before landing and done.';
const HEAVY_KO = (bundle) => ' 끝의 diff 검토는 최대 2번이고(새 검토자를 띄울 수 있으면 그에게) 그래도 꼭 고칠 지적이 남으면 착지·done 전에 부모에게 넘긴다. 전체 시험·빌드·창(e2e) 시험·실제 에이전트 확인은 ' + c('atrium heavy -- <명령>') + '으로 판 차례를 받아 돌린다. 수십 분짜리 장기 실행(백테스트·학습 등)은 ' + c('atrium heavy') + '에 넣지 말고 스레드 수만 낮춰 따로 돌린다. ' + (bundle ? '바꾼 부분 시험만 돌린다: 전체 시험은 부모(모더레이터)가 묶음 끝에 한 번 돌리니 스스로 돌리지 않는다.' : '일하는 동안은 바꾼 부분 시험만, 전체 시험은 착지 전 한 번(여러 묶음이면 차례로), 앱 빌드는 화면 묶음이 바뀌는 일만.') + ' 통과한 확인은 코드가 그대로면 다시 돌리지 않는다. 지시나 저장소 QA 규칙이 요구한 확인을 못 돌리면 착지·done 전에 ' + c('atrium prompt') + '로 부모에게 알린다.';

// 워크트리 하나에 큰 묶음을 맡기므로 그 안은 서브에이전트로 나눈다. 빌드·시험·git은 맡은 세션만: 여럿이 돌리면 겹쳐 느려지고 서로의 반쯤 고친 파일로 시험한다
const SUB_EN = (land) => ' If you have subagents, use them: read-only research in parallel first, then edits with a separate set of files for each. Tell them not to build, test, commit' + (land ? ', merge or land' : ' or merge') + ': only you do that.';
const SUB_KO = (land) => ' 서브에이전트가 있으면 적극 쓴다: 먼저 읽기 전용 조사를 나란히, 다음 수정은 저마다 겹치지 않는 파일로. 그들에게 빌드·시험·커밋·병합' + (land ? '·착지는' : '은') + ' 하지 말라고 적는다(너만 한다).';

// 모더레이터의 일 머리: 나누고 맡기고 검토하고, 끝에 한 번 시험하고 착지한다. 직접 만들지 않고, 워커가 착지하는 동안 제 체크아웃을 깨끗이 둔다(쥔 체크아웃이 더러우면 착지가 거절된다)
const MOD_EN = (branch, review) => ' You are the moderator of this bundle: ' + c(branch) + ' (your branch) is the bundle branch. Do not build it yourself: split the task into pieces with separate files and hand each to a worker with ' + c('atrium child <name> --worktree <name> --prompt "<task>"') + ', up to 3 at once. They start from your branch, land into it (it is never pushed) and report to you; review each result and send fixes back. Leave your checkout clean while they land; resolve conflicts between them yourself. When all pieces are in, close kept workers (' + c('atrium child-kill <name>') + '), then merge the target and run the full tests of the bundle once. The board refuses your landing and done ok while a worker has an open task or commits not in the bundle. Tell your parent only: the bundle is done, a question it or the person must answer (' + c('atrium prompt') + '), or you are blocked.' + (review ? '' : ' If the bundle turns out to touch data, permissions, delivery between sessions or landing code, ask your parent before ' + c('atrium land') + '.');
const MOD_KO = (branch, review) => ' 너는 이 묶음의 모더레이터다: 네 브랜치 ' + c(branch) + '가 묶음 브랜치다. 직접 만들지 않는다: 일을 파일이 겹치지 않는 조각으로 나눠 ' + c('atrium child <이름> --worktree <이름> --prompt "<할 일>"') + '로 워커에게 맡긴다(한 번에 3명까지). 워커는 네 브랜치에서 시작해 거기에 착지하고(올리지 않는다) 너에게 보고한다. 결과마다 검토하고 고칠 것은 돌려보낸다. 워커가 착지하는 동안 네 체크아웃을 깨끗이 두고, 워커끼리의 충돌은 네가 푼다. 조각이 다 들어오면 열어 둔 워커를 닫고(' + c('atrium child-kill <이름>') + ') 대상을 합친 뒤 묶음의 전체 시험을 한 번 돌린다. 워커에게 열린 일이나 묶음에 없는 커밋이 있으면 판이 너의 착지와 done ok를 거절한다. 부모에게는 묶음이 끝남, 부모나 사람이 답할 질문(' + c('atrium prompt') + '), 막힘만 알린다.' + (review ? '' : ' 묶음이 데이터·권한·세션 사이 전달·착지 코드를 건드리게 되면 ' + c('atrium land') + ' 전에 부모에게 묻는다.');

// 시작할 때 대상부터 맞추기. 되돌아온 일은 착지 안 한 커밋이 있어 --ff-only가 거절된다. synced: --keep 워커의 다음 일 머리(work.mjs keepHead)가 이미 맞추라고 했다
const FF_EN = (target) => c('git merge --ff-only ' + target) + ' (plain ' + c('git merge') + ' if you have commits not landed yet)';
const FF_KO = (target) => c('git merge --ff-only ' + target) + '(착지 안 한 커밋이 있으면 그냥 ' + c('git merge') + ')';

export const TEXTS = {
  en: {
    // done ok 거절(아직 착지하지 않았다)
    notLanded: ({ branch, ahead, target }) => 'not landed yet: branch ' + branch + ' is ' + ahead + ' commit(s) ahead of ' + target + '. Commit, ' + c('git merge ' + target) + ', run the repo tests, then ' + c('atrium land') + ' and ' + c('atrium done ok') + ' again (atrium done failed if you could not finish).',
    // 감사 B07: 대상과 비교하지 못했다(대상 브랜치가 없거나 git이 답하지 않았다). done ok·land 거절
    notComparable: ({ branch, target }) => 'could not check the landing: branch ' + branch + ' cannot be compared with the target ' + target + ' (no such branch, or git did not answer). Check the target in .atrium/merge.json (or ask your parent), then ' + c('atrium land') + ' and ' + c('atrium done ok') + ' again (atrium done failed if you could not finish).',
    // 부모가 받는 done 글 꼬리
    landedLine: ({ hash, branch, target, push }) => 'Landed ' + hash + ' ' + branch + ' → ' + target + (push === 'off' ? '' : push === 'ok' ? ' (pushed)' : ' (push failed: ' + push + ')') + '. The board closes the worker and removes its worktree.',
    landedKeep: ({ hash, branch, target, push, child }) => 'Landed ' + hash + ' ' + branch + ' → ' + target + (push === 'off' ? '' : push === 'ok' ? ' (pushed)' : ' (push failed: ' + push + ')') + '. Kept (--keep): @' + child + ' and its worktree stay for the next task (atrium prompt ' + child + '); atrium child-kill ' + child + ' when you are done with it.',
    // 착지 뒤 치우기가 잠긴 파일로 워크트리 폴더를 다 지우지 못했다(다시 지워 봐도 남았다). 부모에게 한 번
    leftover: ({ name, path, files, procs }) => P + ' The worktree folder ' + path + (name ? ' of @' + name : '') + ' was not fully removed after landing: files are locked' + (files ? ' (' + files + ')' : '') + '.' + (procs ? ' Processes running from that folder: ' + procs + '.' : '') + ' The board does not stop processes it did not start. If you or your worker started them, stop them by PID; the board removes the folder at its next start, or delete it yourself. The board does not open that folder as a workspace.',
    // 치우기 전에 git이 무시하는 파일을 옮겼다(다음 글 앞) / 옮기지 못해 워크트리를 남겼다(곧바로)
    ignoredKept: ({ name, path, files, mb, dir }) => P + ' Before removing the worktree ' + path + (name ? ' of @' + name : '') + ', the board moved ' + files + ' git-ignored file(s) (' + mb + ' MB) to ' + dir + '.',
    ignoredFailed: ({ name, path, files, mb, why, error, sample, capMb, capFiles }) => P + ' The worktree ' + path + (name ? ' of @' + name : '') + ' was not removed: it holds git-ignored files the board could not move to the main checkout (' + (why === 'too_big' ? 'over the limit of ' + capMb + ' MB or ' + capFiles + ' files' : why === 'not_ignored' ? 'git does not ignore .atrium/records/ there' : (error || why)) + '; ' + (why === 'too_big' ? 'at least ' : '') + files + ' file(s), ' + mb + ' MB' + (sample ? ': ' + sample : '') + '). Move what you need, then delete the rest of them; the board removes the worktree later once nothing is left to move.',
    waitReview: ({ child, branch, target, ahead }) => 'Waiting to land (review): @' + child + ' did not land ' + branch + ' (' + ahead + ' commit(s) ahead of ' + target + ') because the task was handed off with --review. Review it, then ' + c('atrium land ' + child) + ' (or send fixes with atrium prompt ' + child + ').',
    waitRemote: ({ child, branch, target, ahead }) => 'Waiting to land (remote): the board fetched @' + child + "'s branch to this PC as " + branch + ' (' + ahead + ' commit(s) ahead of ' + target + '). A remote worker cannot land on this PC: test it here if needed, then ' + c('atrium land ' + child) + '.',
    // atrium land 거절
    // 모더레이터의 묶음(bundle.mjs): 착지·done ok 거절, 닫힌 워커가 남긴 커밋(착지 전 경고와 부모의 done 글), done failed의 글
    'bundle.hold': ({ branch, name, list }) => 'the bundle ' + branch + ' of @' + name + ' is not finished: ' + list + '. Let them finish and land into ' + branch + ' first (or close a worker you no longer need with ' + c('atrium child-kill <name>') + '), then try again (atrium done failed if the bundle cannot be finished).',
    'bundle.item.open': ({ name, unit }) => '@' + name + ' has open task ' + unit,
    'bundle.item.review': ({ name, n }) => '@' + name + ' waits for your review' + (n ? ' (' + n + ' commit(s))' : '') + ': ' + c('atrium land ' + name),
    'bundle.item.commits': ({ name, n }) => '@' + name + ' has ' + n + ' commit(s) not in the bundle',
    'bundle.item.unknown': ({ name }) => '@' + name + ' could not be checked (git did not answer)',
    'bundle.offBranch': ({ branch, target, n }) => 'your checkout is not on the bundle branch ' + branch + ', which ' + (n ? 'has ' + n + ' commit(s) not in ' + target : 'could not be compared with ' + (target || 'the target')) + '. Check it out in your worktree (' + c('git switch ' + branch) + ') and land it from there (atrium done failed if the bundle cannot be finished).',
    'bundle.gone': ({ branch }) => 'the bundle branch ' + branch + ' is gone (the bundle was landed and cleaned up), so new workers have nothing to land into. Close with atrium done and ask your parent for a new moderator.',
    'bundle.left': ({ list }) => 'Not in the bundle: closed workers left commits on their branches: ' + list + '.',
    'bundle.leftItem': ({ name, branch, n }) => '@' + name + ' ' + branch + ' (' + (n ?? 'could not check: git did not answer') + ')',
    'bundle.stillOpen': ({ list }) => 'Workers of this bundle with an open task: ' + list + '.',
    'no.repo': 'atrium land: this folder is not a worktree of the workspace repository',
    'no.review': ({ parent }) => 'this task was handed off with --review: do not land it yourself. Commit, close with atrium done ok; @' + parent + ' reviews and lands it',
    'no.remote': 'a remote worker does not land: close with atrium done ok; the board fetches your branch and the parent lands it',
    'no.parentWt': "you work in your parent's worktree: close with atrium done ok; the parent lands its branch",
    'no.why': ({ why }) => 'nothing to land here (' + why + ')',
    'no.waiting': ({ name }) => '@' + name + ' has no task of yours waiting to land (atrium land <name> is for a --review or remote worker after its done ok)',
    'no.verified': ({ tip, target }) => 'the board does not see ' + tip + ' on ' + target + ' (not recorded as landed)',
    // CLI 실패 글
    'fail.dirty': ({ files }) => 'not landed: uncommitted changes in the worktree (' + files + '). Commit or remove them, test, then atrium land.',
    'fail.behind': ({ target }) => 'not landed: ' + target + ' moved ahead. Run ' + c('git merge ' + target) + ', test again, then atrium land.',
    // 부모의 착지(atrium land <워커>): 검토한 끝(done ok에 적힌 끝 커밋) 뒤에 새 일이 붙었다
    'fail.tip_changed': ({ name, branch, expect, tip, n, commits, more, rewritten }) => 'not landed: ' + branch + ' is not the commit @' + name + ' reported (reported ' + expect + ', now ' + tip + (rewritten ? ', history rewritten' : '') + ').' + (n ? ' ' + n + ' commit(s) you have not reviewed: ' + [].concat(commits).join('; ') + (more ? '; and ' + more + ' more' : '') + '.' : '') + ' Next: ' + c('atrium prompt ' + name + ' "Report your branch as it is now with atrium done ok"') + '; that report makes the new end the one to review. Review it, then ' + c('atrium land ' + name) + '.',
    // 원격 워커는 이 PC의 착지 워크트리를 보지 못한다: 붙은 커밋은 이 PC에서 한 것이다
    'fail.tip_changed_remote': ({ name, branch, expect, tip, n, commits, more, worktree }) => 'not landed: ' + branch + ' is not the commit the board fetched from @' + name + ' (fetched ' + expect + ', now ' + tip + ').' + (n ? ' ' + n + ' commit(s) added on this PC: ' + [].concat(commits).join('; ') + (more ? '; and ' + more + ' more' : '') + '.' : '') + ' Next: keep them on another branch (' + c('git -C "' + worktree + '" branch <new-name>') + '), put this one back (' + c('git -C "' + worktree + '" reset --hard ' + expect) + '), ' + c('atrium land ' + name) + ', then add them to the target yourself.',
    'fail.behind_review': ({ target, name }) => 'not landed: ' + target + ' moved ahead. Next: ' + c('atrium prompt ' + name + ' "Merge ' + target + ' into your branch, run the repo tests, report with atrium done ok"') + '; after that report, ' + c('atrium land ' + name) + '.',
    'fail.behind_remote': ({ target, name, worktree }) => 'not landed: ' + target + ' moved ahead. Next: ' + c('git -C "' + worktree + '" merge ' + target) + ', test there, then ' + c('atrium land ' + name) + '.',
    mergedSince: ({ target, n, expect }) => n ? 'The branch also had ' + n + ' merge(s) of ' + target + ' made after the reviewed commit ' + expect + '; they add nothing else.' : 'The branch end had moved from the reviewed commit ' + expect + ' to a commit already on ' + target + '.',
    'fail.holder_dirty': ({ holder, files }) => 'not landed: the checkout that holds the target (' + holder + ') has uncommitted changes in files this landing changes' + (files ? ' (' + files + ')' : '') + '. Leave that checkout alone; ask whoever works there (or the person) to commit or move them, then atrium land again.',
    'fail.locked': ({ holder }) => 'not landed: git is busy in ' + (holder || 'the repository') + ' (index.lock: another landing or git command is running). Wait a little and run atrium land again. Do not delete the lock file while a git command runs.',
    'fail.no_target': ({ target }) => 'not landed: there is no branch ' + target + ' in this repository',
    'fail.holder_moved': ({ holder, target }) => 'not landed: the checkout that holds ' + target + ' (' + holder + ') is no longer on ' + target + ' at the planned commit (someone switched it after the plan). Nothing moved. Run atrium land again for a new plan.',
    'fail.no_branch': ({ branch }) => 'not landed: could not read branch ' + branch,
    'fail.other': ({ code, err }) => 'not landed (' + code + '): ' + err,
    landedCli: ({ hash, branch, target, moved }) => (moved ? 'Landed ' : 'Already on ') + target + ': ' + hash + ' (' + branch + ').',
    pushedCli: ({ remote, target }) => 'Pushed ' + target + ' to ' + remote + '.',
    pushFailCli: ({ err }) => 'Landed locally, but the push failed (the commit is on the local target; fix it and push yourself, or tell your parent):\n' + err,
    staleAsk: ({ topics, more }) => 'Canon docs governing this change: ' + [].concat(topics).join(', ') + (more ? ' and ' + more + ' more' : '') + '. Re-read them against what you changed. In the done report, quote every existing sentence this change made false (file, the sentence, what is true now), or write "no canon sentence became false".',
    nextSelf: 'Next: atrium done ok "<report>" (the board checks the landing, closes you and removes the worktree).',
    nextParent: ({ name }) => 'The board closes @' + name + ' and removes its worktree.',
    // 소식
    newsTask: ({ child }) => 'land @' + child,
    newsLanded: ({ child, hash, target }) => '@' + child + ' landed ' + hash + ' on ' + target,
    // land-plan.mjs: merge.json 문제 글(받는 쪽 언어), 제 워크트리 한 줄(P412), 관할 정본 줄(k8·k17), 브랜치 워커 일 머리 꼬리(k16)
    'cfg.json': ({ file, error }) => 'could not read ' + file + ' (JSON): ' + error,
    'cfg.object': ({ file }) => file + ' must be an object',
    'cfg.unknown': ({ key }) => 'unknown field: ' + key,
    'cfg.target': ({ v }) => 'target must be a branch name: ' + v,
    'cfg.push': ({ v }) => 'push must be true or false: ' + v,
    'cfg.land': ({ v }) => 'land must be self: ' + v,
    'home.gone': ({ name, path, branch, now }) => P + ' @' + name + "'s worktree " + path + ' (branch ' + (branch || '?') + ') is gone, so the board could not check a landing. At done, @' + name + ' was running in ' + now + ' (that folder is not on ' + (branch || 'that branch') + '). Check that the commits are still on the branch and land it yourself.',
    'home.moved': ({ name, path, branch, now }) => P + ' At done, @' + name + ' was running in ' + now + ' (not a worktree). The board judged the landing by @' + name + "'s worktree " + path + ' (branch ' + (branch || '?') + ').',
    'sum.canon': ({ topics, more, none }) => [[].concat(topics || []).length ? 'Topic docs for this change: ' + [].concat(topics).join(', ') + (more ? ' and ' + more + ' more' : '') : '', none ? 'no topic: ' + none + ' file(s)' : ''].filter(Boolean).join(' · '),
    'sum.canonFix': 'First fix or remove the sentences there that this change made false, then write the new fact in their place.', // 덧붙이기만 하면 옛 문장이 틀린 채 남는다
    'sum.canonDecisions': ({ files, more }) => 'The child changed decision sources: ' + [].concat(files || []).join(', ') + (more ? ' and ' + more + ' more' : '') + '. Rewrite the BRIEF decision rows or point them at the source entry', // canon-drift: docs.json decisionSources
    'sum.canonEdited': ({ files, more }) => 'The child edited canon files (the conductor owns canon): ' + [].concat(files || []).join(', ') + (more ? ' and ' + more + ' more' : ''),
    'child.landTail': ({ target: tg, review, remote, keep, orch, synced, bundle, moderator }) => { const target = tg || '<target>'; return remote ? 'You work on a branch of this PC\'s repository on a remote machine: commit your work and close with atrium done ok; the board fetches the branch and your parent lands it. If a required check cannot run, tell your parent with ' + c('atrium prompt') + ' before done. In the done report, give the branch, the tip commit, the tests you ran with results, and one line "User gets: …".'
      : review ? 'This task was handed off with --review: do not land it. ' + (synced ? 'Commit, ' : 'Start with ' + FF_EN(target) + '; at the end commit, ') + c('git merge ' + target) + ', run the repo tests, then atrium done ok; your parent reviews and lands it. In the done report, give the branch, the tip commit, the tests you ran with results, and one line "User gets: …".' + (moderator ? MOD_EN(moderator, true) : orch ? '' : SUB_EN(false)) + HEAVY_EN(bundle)
      : 'If you work on a branch, you land it yourself: ' + (synced ? '' : 'start with ' + FF_EN(target) + '; at the end ') + 'commit, ' + c('git merge ' + target) + ', run the repo tests, ' + c('atrium land') + ', then atrium done ok (the board refuses done ok before the landing, then ' + (keep ? 'keeps you and the worktree for the next task' : 'closes you and removes the worktree') + '). In the done report, give the branch, the landed commit, the tests you ran with results, and one line "User gets: …".' + (moderator ? MOD_EN(moderator, false) : orch ? '' : SUB_EN(true)) + HEAVY_EN(bundle); },
  },
  ko: {
    notLanded: ({ branch, ahead, target }) => '아직 착지하지 않았다: 브랜치 ' + branch + '가 ' + target + '보다 커밋 ' + ahead + '개 앞서 있다. 커밋하고 ' + c('git merge ' + target) + ', 저장소 시험 뒤 ' + c('atrium land') + '를 치고 ' + c('atrium done ok') + '를 다시 친다(끝내지 못했으면 atrium done failed).',
    notComparable: ({ branch, target }) => '착지를 확인하지 못했다: 브랜치 ' + branch + '를 대상 ' + target + '와 비교할 수 없다(그런 브랜치가 없거나 git이 답하지 않았다). .atrium/merge.json의 target을 확인하고(또는 부모에게 묻고) ' + c('atrium land') + '와 ' + c('atrium done ok') + '를 다시 친다(끝내지 못했으면 atrium done failed).',
    landedLine: ({ hash, branch, target, push }) => '착지함 ' + hash + ' ' + branch + ' → ' + target + (push === 'off' ? '' : push === 'ok' ? '(올림)' : '(올리기 실패: ' + push + ')') + '. 판이 워커를 닫고 워크트리를 지운다.',
    landedKeep: ({ hash, branch, target, push, child }) => '착지함 ' + hash + ' ' + branch + ' → ' + target + (push === 'off' ? '' : push === 'ok' ? '(올림)' : '(올리기 실패: ' + push + ')') + '. 계속 쓰는 워커(--keep)라 @' + child + '와 워크트리를 다음 일까지 둔다(atrium prompt ' + child + '). 다 쓰면 atrium child-kill ' + child + '.',
    leftover: ({ name, path, files, procs }) => P + ' 착지 뒤 ' + (name ? '@' + name + '의 ' : '') + '워크트리 폴더 ' + path + '를 다 지우지 못했다: 잠긴 파일' + (files ? '(' + files + ')' : '') + '이 있다.' + (procs ? ' 그 폴더에서 도는 프로세스: ' + procs + '.' : '') + ' 판은 직접 띄우지 않은 프로세스를 끄지 않는다. 너나 워커가 띄운 것이면 PID로 끄면 판이 다음에 뜰 때 지운다(직접 지워도 된다). 그 폴더는 워크스페이스로 열지 않는다.',
    ignoredKept: ({ name, path, files, mb, dir }) => P + ' 워크트리 ' + path + (name ? '(@' + name + ')' : '') + '를 지우기 전에 git이 무시하는 파일 ' + files + '개(' + mb + 'MB)를 ' + dir + '로 옮겨 두었다.',
    ignoredFailed: ({ name, path, files, mb, why, error, sample, capMb, capFiles }) => P + ' 워크트리 ' + path + (name ? '(@' + name + ')' : '') + '를 지우지 않았다: git이 무시하는 파일을 주 체크아웃으로 옮기지 못했다(' + (why === 'too_big' ? '상한 ' + capMb + 'MB·' + capFiles + '개를 넘음' : why === 'not_ignored' ? '그곳의 .atrium/records/를 git이 무시하지 않음' : (error || why)) + '. ' + (why === 'too_big' ? '적어도 ' : '') + files + '개, ' + mb + 'MB' + (sample ? ': ' + sample : '') + '). 필요한 것을 옮기고 나머지를 지우면, 옮길 것이 없어진 뒤 판이 워크트리를 지운다.',
    waitReview: ({ child, branch, target, ahead }) => '착지 대기(검토): @' + child + '은 --review로 맡은 일이라 ' + branch + '(' + target + '보다 커밋 ' + ahead + '개 앞섬)를 착지하지 않았다. 검토한 뒤 ' + c('atrium land ' + child) + '(고칠 것은 atrium prompt ' + child + ').',
    waitRemote: ({ child, branch, target, ahead }) => '착지 대기(원격): 판이 @' + child + '의 브랜치를 이 PC의 ' + branch + '로 가져왔다(' + target + '보다 커밋 ' + ahead + '개 앞섬). 원격 워커는 이 PC에 착지하지 못한다: 필요하면 여기서 시험한 뒤 ' + c('atrium land ' + child) + '.',
    'bundle.hold': ({ branch, name, list }) => '@' + name + '의 묶음 ' + branch + '이 끝나지 않았다: ' + list + '. 먼저 그 워커들이 끝내고 ' + branch + '에 착지하게 한다(더 쓰지 않을 워커는 ' + c('atrium child-kill <이름>') + '). 그 뒤 다시 친다(묶음을 끝낼 수 없으면 atrium done failed).',
    'bundle.item.open': ({ name, unit }) => '@' + name + '에 열린 일 ' + unit,
    'bundle.item.review': ({ name, n }) => '@' + name + '은 네 검토를 기다림' + (n ? '(커밋 ' + n + '개)' : '') + ': ' + c('atrium land ' + name),
    'bundle.item.commits': ({ name, n }) => '@' + name + '에 묶음에 없는 커밋 ' + n + '개',
    'bundle.item.unknown': ({ name }) => '@' + name + '은 확인하지 못함(git이 답하지 않음)',
    'bundle.offBranch': ({ branch, target, n }) => '네 체크아웃이 묶음 브랜치 ' + branch + '에 있지 않고, 그 브랜치' + (n ? '에 ' + target + '에 없는 커밋 ' + n + '개가 있다' : '를 ' + (target || '대상') + '과 비교하지 못했다') + '. 네 워크트리에서 ' + c('git switch ' + branch) + '로 옮긴 뒤 거기서 착지한다(묶음을 끝낼 수 없으면 atrium done failed).',
    'bundle.gone': ({ branch }) => '묶음 브랜치 ' + branch + '가 이미 없다(묶음이 착지해 치워졌다). 새 워커가 착지할 곳이 없으니 atrium done으로 닫고 부모에게 새 모더레이터를 부탁한다.',
    'bundle.left': ({ list }) => '묶음에 들어오지 않은 것: 닫힌 워커의 브랜치에 커밋이 남았다: ' + list + '.',
    'bundle.leftItem': ({ name, branch, n }) => '@' + name + ' ' + branch + '(' + (n == null ? 'git이 답하지 않아 세지 못함' : n + '개') + ')',
    'bundle.stillOpen': ({ list }) => '이 묶음에서 아직 열린 일이 있는 워커: ' + list + '.',
    'no.repo': 'atrium land: 이 폴더는 워크스페이스 저장소의 워크트리가 아니다',
    'no.review': ({ parent }) => '이 일은 --review로 맡았다: 스스로 착지하지 않는다. 커밋하고 atrium done ok로 닫으면 @' + parent + '가 검토하고 착지한다',
    'no.remote': '원격 워커는 착지하지 않는다: atrium done ok로 닫으면 판이 브랜치를 가져오고 부모가 착지한다',
    'no.parentWt': '부모의 워크트리에서 일한다: atrium done ok로 닫으면 부모가 그 브랜치를 착지한다',
    'no.why': ({ why }) => '여기서 착지할 것이 없다(' + why + ')',
    'no.waiting': ({ name }) => '@' + name + '에게 네가 맡긴 일 가운데 착지 대기인 것이 없다(atrium land <이름>은 --review·원격 워커의 done ok 뒤에 쓴다)',
    'no.verified': ({ tip, target }) => '판이 ' + target + '에서 ' + tip + '를 보지 못했다(착지로 기록하지 않음)',
    'fail.dirty': ({ files }) => '착지하지 않았다: 워크트리에 커밋 안 한 변경이 있다(' + files + '). 커밋하거나 치우고 시험한 뒤 atrium land.',
    'fail.behind': ({ target }) => '착지하지 않았다: ' + target + '가 앞서 갔다. ' + c('git merge ' + target) + ' 뒤 다시 시험하고 atrium land.',
    'fail.tip_changed': ({ name, branch, expect, tip, n, commits, more, rewritten }) => '착지하지 않았다: ' + branch + '의 끝이 @' + name + '이 보고한 커밋이 아니다(보고 ' + expect + ', 지금 ' + tip + (rewritten ? ', 기록을 다시 씀' : '') + ').' + (n ? ' 검토하지 않은 커밋 ' + n + '개: ' + [].concat(commits).join('; ') + (more ? '; 외 ' + more + '개' : '') + '.' : '') + ' 다음: ' + c('atrium prompt ' + name + ' "지금 브랜치를 atrium done ok로 다시 보고해 줘"') + '. 그 보고의 끝이 검토할 끝이 된다. 검토한 뒤 ' + c('atrium land ' + name) + '.',
    'fail.tip_changed_remote': ({ name, branch, expect, tip, n, commits, more, worktree }) => '착지하지 않았다: ' + branch + '의 끝이 판이 @' + name + '에게서 가져온 커밋이 아니다(가져온 것 ' + expect + ', 지금 ' + tip + ').' + (n ? ' 이 PC에서 더한 커밋 ' + n + '개: ' + [].concat(commits).join('; ') + (more ? '; 외 ' + more + '개' : '') + '.' : '') + ' 다음: 그 커밋을 다른 브랜치에 남기고(' + c('git -C "' + worktree + '" branch <새 이름>') + ') 되돌린 뒤(' + c('git -C "' + worktree + '" reset --hard ' + expect) + ') ' + c('atrium land ' + name) + ', 남긴 커밋은 직접 대상에 더한다.',
    'fail.behind_review': ({ target, name }) => '착지하지 않았다: ' + target + '가 앞서 갔다. 다음: ' + c('atrium prompt ' + name + ' "' + target + '를 네 브랜치에 합치고 저장소 시험 뒤 atrium done ok로 보고해 줘"') + '. 그 보고 뒤 ' + c('atrium land ' + name) + '.',
    'fail.behind_remote': ({ target, name, worktree }) => '착지하지 않았다: ' + target + '가 앞서 갔다. 다음: ' + c('git -C "' + worktree + '" merge ' + target) + ', 거기서 시험한 뒤 ' + c('atrium land ' + name) + '.',
    mergedSince: ({ target, n, expect }) => n ? '검토한 커밋 ' + expect + ' 뒤에 ' + target + '를 합친 커밋 ' + n + '개도 함께 올렸다(다른 변경 없음).' : '브랜치 끝은 검토한 커밋 ' + expect + '에서 이미 ' + target + '에 있는 커밋으로 옮겨져 있었다.',
    'fail.holder_dirty': ({ holder, files }) => '착지하지 않았다: 대상 브랜치를 쥔 체크아웃(' + holder + ')에 이 착지가 바꾸는 파일의 커밋 안 한 변경이 있다' + (files ? '(' + files + ')' : '') + '. 그 체크아웃은 건드리지 않는다: 거기서 일하는 쪽(또는 사람)에게 커밋하거나 옮기게 한 뒤 다시 atrium land.',
    'fail.locked': ({ holder }) => '착지하지 않았다: ' + (holder || '저장소') + '에서 git이 바쁘다(index.lock: 다른 착지나 git 명령이 도는 중). 조금 뒤 atrium land를 다시 친다. git 명령이 도는 동안 잠금 파일을 지우지 않는다.',
    'fail.no_target': ({ target }) => '착지하지 않았다: 이 저장소에 ' + target + ' 브랜치가 없다',
    'fail.holder_moved': ({ holder, target }) => '착지하지 않았다: ' + target + '를 쥔 체크아웃(' + holder + ')이 계획한 ' + target + '·그 커밋에 있지 않다(계획 뒤 누군가 바꿨다). 아무것도 옮기지 않았다. atrium land를 다시 쳐 새 계획을 받는다.',
    'fail.no_branch': ({ branch }) => '착지하지 않았다: 브랜치 ' + branch + '를 읽지 못했다',
    'fail.other': ({ code, err }) => '착지하지 않았다(' + code + '): ' + err,
    landedCli: ({ hash, branch, target, moved }) => (moved ? '착지함 ' : '이미 올라 있음 ') + target + ': ' + hash + '(' + branch + ').',
    pushedCli: ({ remote, target }) => target + '를 ' + remote + '에 올렸다.',
    pushFailCli: ({ err }) => '로컬에는 착지했지만 올리기가 실패했다(커밋은 로컬 대상 브랜치에 있다. 고쳐서 직접 올리거나 부모에게 알린다):\n' + err,
    staleAsk: ({ topics, more }) => '이 변경의 관할 정본: ' + [].concat(topics).join(', ') + (more ? ' 외 ' + more + '개' : '') + '. 바꾼 것과 견줘 다시 읽는다. done 글에 이 변경으로 틀려진 기존 문장을 모두 옮겨 적는다(파일, 그 문장, 지금 사실). 없으면 "틀려진 정본 문장 없음"이라고 적는다.',
    nextSelf: '다음: atrium done ok "<보고>"(판이 착지를 확인하고 너를 닫고 워크트리를 지운다).',
    nextParent: ({ name }) => '판이 @' + name + '을 닫고 워크트리를 지운다.',
    newsTask: ({ child }) => '착지 @' + child,
    newsLanded: ({ child, hash, target }) => '@' + child + '이 ' + target + '에 ' + hash + ' 착지',
    'cfg.json': ({ file, error }) => file + '을 읽지 못했다(JSON): ' + error,
    'cfg.object': ({ file }) => file + '은 객체여야 한다',
    'cfg.unknown': ({ key }) => '모르는 칸: ' + key,
    'cfg.target': ({ v }) => 'target은 브랜치 이름이다: ' + v,
    'cfg.push': ({ v }) => 'push는 true 또는 false다: ' + v,
    'cfg.land': ({ v }) => 'land는 self다: ' + v,
    'home.gone': ({ name, path, branch, now }) => P + ' @' + name + '의 워크트리 ' + path + '(브랜치 ' + (branch || '?') + ')가 없어 판이 착지를 확인하지 못했다. done 때 @' + name + '은 ' + now + '에서 돌았다(그 폴더는 ' + (branch || '그 브랜치') + '가 아니다). 브랜치에 커밋이 남았는지 확인하고 직접 착지한다.',
    'home.moved': ({ name, path, branch, now }) => P + ' done 때 @' + name + '은 ' + now + '(워크트리 아님)에서 돌았다. 판은 @' + name + '의 워크트리 ' + path + '(브랜치 ' + (branch || '?') + ')로 착지를 판정했다.',
    'sum.canon': ({ topics, more, none }) => [[].concat(topics || []).length ? '이번 변경의 관할 정본: ' + [].concat(topics).join(', ') + (more ? ' 외 ' + more + '개' : '') : '', none ? '관할 없음: ' + none + '개 파일' : ''].filter(Boolean).join(' · '),
    'sum.canonFix': '거기서 이 변경으로 틀려진 기존 문장부터 고치거나 지우고, 새 사실은 그 자리에 쓴다.',
    'sum.canonDecisions': ({ files, more }) => '하위가 결정 원천을 바꿨다: ' + [].concat(files || []).join(', ') + (more ? ' 외 ' + more + '개' : '') + '. BRIEF 정한 것 행을 고치거나 그 원천 항목을 가리킨다',
    'sum.canonEdited': ({ files, more }) => '하위가 정본 파일을 고쳤다(정본은 지휘 세션이 고친다): ' + [].concat(files || []).join(', ') + (more ? ' 외 ' + more + '개' : ''),
    'child.landTail': ({ target: tg, review, remote, keep, orch, synced, bundle, moderator }) => { const target = tg || '<대상>'; return remote ? '원격 기계에서 이 PC 저장소의 브랜치를 고친다: 커밋하고 atrium done ok로 닫으면 판이 브랜치를 가져오고 부모가 착지한다. 꼭 할 확인을 못 돌리면 done 전에 ' + c('atrium prompt') + '로 부모에게 알린다. done 글에 브랜치, 끝 커밋, 돌린 시험과 결과, 사용자가 얻는 것 한 줄을 적는다.'
      : review ? '--review로 맡은 일이라 착지하지 않는다: ' + (synced ? '' : '시작할 때 ' + FF_KO(target) + ', 끝에 ') + '커밋하고 ' + c('git merge ' + target) + ', 저장소 시험 뒤 atrium done ok. 부모가 검토하고 착지한다. done 글에 브랜치, 끝 커밋, 돌린 시험과 결과, 사용자가 얻는 것 한 줄을 적는다.' + (moderator ? MOD_KO(moderator, true) : orch ? '' : SUB_KO(false)) + HEAVY_KO(bundle)
      : '브랜치에서 일하면 스스로 착지한다: ' + (synced ? '' : '시작할 때 ' + FF_KO(target) + ', 끝에 ') + '커밋, ' + c('git merge ' + target) + ', 저장소 시험, ' + c('atrium land') + ', 그다음 atrium done ok(착지 전 done ok는 판이 거절하고, 착지 뒤 ' + (keep ? '다음 일을 위해 너와 워크트리를 둔다' : '너를 닫고 워크트리를 지운다') + '). done 글에 브랜치, 착지한 커밋, 돌린 시험과 결과, 사용자가 얻는 것 한 줄을 적는다.' + (moderator ? MOD_KO(moderator, false) : orch ? '' : SUB_KO(true)) + HEAVY_KO(bundle); },
  },
};
