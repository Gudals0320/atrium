// 주인 없는 워크트리 치우기 글 사전(wt-orphans.mjs). 받는 쪽: 치운 알림 = 받는 세션의 언어, 사람 할 일 카드 = 판 언어.
const P = '[Atrium]'; // 판 알림 머리(text.mjs BOARD_PREFIX와 같다)

export const TEXTS = {
  en: {
    // 판이 지운 주인 없는 워크트리(깨끗하고 대상에 이미 합쳐짐). 옛 주인의 일 부모나 리포 지휘 세션에게 한 줄
    removed: ({ path, branch, target, merge }) => P + ' Removed the leftover worktree ' + path + (merge ? ' (checkout of the removed merge bot)' : branch ? ' (branch ' + branch + ')' : '') + ': no session runs in it, it is clean and already in ' + target + '. ' + (branch ? 'The branch stays.' : 'No branch was deleted.'),
    // 사람 할 일 카드(리포마다 하나)
    cardName: ({ repo }) => repo + ' worktrees',
    cardQ: ({ n, items }) => n + ' leftover worktree(s) with no session: ' + items + '. Delete or keep? Delete runs git worktree remove --force: uncommitted files are lost, branches stay.',
    cardWhy: ({ mins }) => 'No open session has run in these for ' + mins + ' min and the board could not remove them on its own (uncommitted files or commits not in the target).',
    item: ({ name, dirty, ahead, merge }) => name + (merge ? ' (merge bot)' : '') + ': ' + [dirty ? dirty + ' uncommitted file(s)' : 'no uncommitted files', ahead ? ahead + ' commit(s) not in the target' : ahead === 0 ? 'all commits in the target' : 'commits unknown'].join(' · '),
    del: 'Delete',
    keep: 'Keep',
  },
  ko: {
    removed: ({ path, branch, target, merge }) => P + ' 주인 없이 남은 워크트리 ' + path + (merge ? '(걷은 병합 봇의 체크아웃)' : branch ? '(브랜치 ' + branch + ')' : '') + '를 지웠다: 그 안에서 도는 세션이 없고, 깨끗하며 ' + target + '에 이미 합쳐졌다. ' + (branch ? '브랜치는 남겼다.' : '지운 브랜치는 없다.'),
    cardName: ({ repo }) => repo + ' 워크트리',
    cardQ: ({ n, items }) => '세션 없이 남은 워크트리 ' + n + '개: ' + items + '. 지울까요, 둘까요? 지우기는 git worktree remove --force라 커밋 안 한 파일은 사라지고 브랜치는 남는다.',
    cardWhy: ({ mins }) => '열린 세션이 ' + mins + '분 넘게 이 안에서 돌지 않았고, 커밋 안 한 파일이나 대상에 없는 커밋이 있어 판이 스스로 지우지 않았다.',
    item: ({ name, dirty, ahead, merge }) => name + (merge ? '(병합 봇)' : '') + ': ' + [dirty ? '고친 파일 ' + dirty : '고친 파일 없음', ahead ? '안 합친 커밋 ' + ahead : ahead === 0 ? '커밋은 모두 합쳐짐' : '커밋 모름'].join(' · '),
    del: '지우기',
    keep: '두기',
  },
};
