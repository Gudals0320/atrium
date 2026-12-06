// P454: 이 PC 부모가 띄운 원격 하위의 자리 글(atrium child 응답 줄)과 원격 세션 atrium me의 부모 폴더 줄
export const TEXTS = {
  en: {
    placeMap: ({ machine, remote, ro, local }) => `remote folder: ${machine}:${remote}${ro ? ' (read-only)' : ''}, mapped from the parent folder ${local}`,
    placeWt: ({ machine, local, branch }) => `the parent folder ${local} is not visible on ${machine}, so this child works in a remote worktree (branch ${branch})`,
    placeHome: ({ machine, local }) => `the parent folder ${local} is not visible on ${machine} (add a path mapping in Settings > Remote machines, or use --worktree); started in the remote home`,
    dirty: ({ n }) => `${n} uncommitted change(s) in the parent folder are not in the remote worktree (it starts from the last commit)`,
    meMap: ({ local, machine, remote, ro }) => `Parent folder: ${local} (this PC) → ${machine}:${remote}${ro ? ' (read-only)' : ''}`,
    meNone: ({ local, machine }) => `Parent folder: ${local} (this PC) · not visible on ${machine}`,
    meWt: ({ root, branch }) => `Parent folder: remote worktree of the parent repo ${root}, branch ${branch}`,
    guideParent: 'atrium me shows your parent\'s folder on the board PC and, if it is mapped, where it is on this machine.',
  },
  ko: {
    placeMap: ({ machine, remote, ro, local }) => `원격 폴더: 부모 폴더 ${local}의 대응 ${machine}:${remote}${ro ? '(읽기 전용)' : ''}에서 띄웠습니다.`,
    placeWt: ({ machine, local, branch }) => `부모 폴더 ${local}는 ${machine}에서 볼 수 없어 원격 워크트리(브랜치 ${branch})로 띄웠습니다.`,
    placeHome: ({ machine, local }) => `부모 폴더 ${local}는 ${machine}에서 볼 수 없습니다(설정 › 원격에서 경로 대응을 더하거나 --worktree). 원격 홈에서 띄웠습니다.`,
    dirty: ({ n }) => `부모 폴더의 커밋하지 않은 변경 ${n}개는 원격 워크트리에 없습니다(마지막 커밋 기준).`,
    meMap: ({ local, machine, remote, ro }) => `부모 폴더: ${local}(이 PC) → ${machine}:${remote}${ro ? '(읽기 전용)' : ''}`,
    meNone: ({ local, machine }) => `부모 폴더: ${local}(이 PC) · ${machine}에서 볼 수 없음`,
    meWt: ({ root, branch }) => `부모 폴더: 부모 저장소 ${root}의 원격 워크트리, 브랜치 ${branch}`,
    guideParent: '부모(판 PC 세션)의 폴더와 이 기계의 대응 경로는 atrium me로 본다.',
  },
};
