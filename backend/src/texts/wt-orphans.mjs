// 주인 없는 워크트리 치우기 글 사전(wt-orphans.mjs). 받는 쪽: 치운 알림 = 받는 세션의 언어, 사람 할 일 카드 = 판 언어.
const P = '[Atrium]'; // 판 알림 머리(text.mjs BOARD_PREFIX와 같다)

export const TEXTS = {
  en: {
    // 판이 지운 주인 없는 워크트리(깨끗하고 대상에 이미 합쳐짐). 옛 주인의 일 부모나 리포 지휘 세션에게 한 줄
    removed: ({ path, branch, target, merge, ignored, parked }) => P + (parked ? ' Parked the leftover worktree slot ' : ' Removed the leftover worktree ') + path + (merge ? ' (checkout of the removed merge bot)' : branch ? ' (branch ' + branch + ')' : '') + ': no session runs in it, it is clean and already in ' + target + '. ' + (branch ? 'The branch stays.' : 'No branch was deleted.') + (ignored ? ' ' + ignored.files + ' git-ignored file(s) were moved to ' + ignored.dir + ' first.' : ''),
    // 사람 할 일 카드(리포마다 하나)
    cardName: ({ repo }) => repo + ' worktrees',
    cardQ: ({ n, items, dn, dead }) => [n ? n + ' leftover worktree(s) with no session: ' + items + '.' : '', dn ? dn + ' folder(s) cut off from git: ' + dead + '.' : '', 'Delete or keep?', n ? 'Delete runs git worktree remove --force: uncommitted files are lost, branches stay.' : '', dn ? 'Cut-off folders are deleted with their files (links are only unlinked).' : ''].filter(Boolean).join(' '),
    cardWhy: ({ mins, wt = true, dead = false }) => [wt ? 'No open session has run in these for ' + mins + ' min and the board could not remove them on its own (uncommitted files, commits not in the target, or git-ignored files it could not move).' : '', dead ? 'Folders in the board worktree place that git no longer knows (no live .git) and that still hold files are removed only when you choose.' : ''].filter(Boolean).join(' '),
    item: ({ name, dirty, ahead, merge, ignored }) => name + (merge ? ' (merge bot)' : '') + ': ' + [dirty ? dirty + ' uncommitted file(s)' : 'no uncommitted files', ahead ? ahead + ' commit(s) not in the target' : ahead === 0 ? 'all commits in the target' : 'commits unknown', ignored ? (ignored.more ? 'at least ' : '') + ignored.files + ' git-ignored file(s) (' + ignored.mb + ' MB) that could not be moved, lost on delete' : ''].filter(Boolean).join(' · '),
    deadItem: ({ name, files, more }) => name + ' · ' + files + (more ? '+' : '') + ' file(s)',
    del: 'Delete',
    keep: 'Keep',
  },
  ko: {
    removed: ({ path, branch, target, merge, ignored, parked }) => P + (parked ? ' 주인 없이 남은 워크트리 슬롯 ' : ' 주인 없이 남은 워크트리 ') + path + (merge ? '(걷은 병합 봇의 체크아웃)' : branch ? '(브랜치 ' + branch + ')' : '') + (parked ? '를 비우고 대기 슬롯으로 되돌렸다: ' : '를 지웠다: ') + '그 안에서 도는 세션이 없고, 깨끗하며 ' + target + '에 이미 합쳐졌다. ' + (branch ? '브랜치는 남겼다.' : '지운 브랜치는 없다.') + (ignored ? ' git이 무시하는 파일 ' + ignored.files + '개는 먼저 ' + ignored.dir + '로 옮겨 두었다.' : ''),
    cardName: ({ repo }) => repo + ' 워크트리',
    cardQ: ({ n, items, dn, dead }) => [n ? '세션 없이 남은 워크트리 ' + n + '개: ' + items + '.' : '', dn ? 'git 연결이 끊긴 폴더 ' + dn + '개: ' + dead + '.' : '', '지울까요, 둘까요?', n ? '지우기는 git worktree remove --force라 커밋 안 한 파일은 사라지고 브랜치는 남는다.' : '', dn ? '끊긴 폴더는 안의 파일째 지운다(링크는 링크만).' : ''].filter(Boolean).join(' '),
    cardWhy: ({ mins, wt = true, dead = false }) => [wt ? '열린 세션이 ' + mins + '분 넘게 이 안에서 돌지 않았고, 커밋 안 한 파일, 대상에 없는 커밋, 옮기지 못한 무시 파일이 있어 판이 스스로 지우지 않았다.' : '', dead ? '판 워크트리 자리 아래 git이 더는 모르는(살아 있는 .git이 없는) 폴더에 파일이 남아 있어 사람이 고를 때만 지운다.' : ''].filter(Boolean).join(' '),
    item: ({ name, dirty, ahead, merge, ignored }) => name + (merge ? '(병합 봇)' : '') + ': ' + [dirty ? '고친 파일 ' + dirty : '고친 파일 없음', ahead ? '안 합친 커밋 ' + ahead : ahead === 0 ? '커밋은 모두 합쳐짐' : '커밋 모름', ignored ? '옮기지 못한 무시 파일 ' + (ignored.more ? '적어도 ' : '') + ignored.files + '개(' + ignored.mb + 'MB, 지우면 사라짐)' : ''].filter(Boolean).join(' · '),
    deadItem: ({ name, files, more }) => name + ' · 파일 ' + files + (more ? '+' : '') + '개',
    del: '지우기',
    keep: '두기',
  },
};
