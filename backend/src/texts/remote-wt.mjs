// P450: 원격 기계 워크트리 하위의 글(띄우기 응답 줄, 착지 실패·원격 미커밋 알림, 기록 읽기 거절)
const P = '[Atrium]';
export const TEXTS = {
  en: {
    pushed: ({ machine, base, branch, clone, secs }) => `pushed base ${base}${branch ? ` (${branch})` : ''} to ${machine}:${clone} in ${secs}s; the worker commits on its branch there and the board fetches it when it closes with done ok`,
    linkOk: ({ path, target }) => `data link ${path} -> ${target}`,
    linkDangling: ({ path, target }) => `data link ${path} -> ${target} (the target does not exist on that machine yet)`,
    linkSkip: ({ path, why }) => `data link ${path} not made: ${why === 'tracked' ? 'git tracks that path' : why === 'notignored' ? 'that path is not ignored by .gitignore (links go only outside git)' : 'something is already there'}`,
    landFailed: ({ child, why, message }) => `${P} the board could not bring @${child}'s branch to this PC (${why}): ${message}. The work stays on the remote worktree; nothing was handed to the merger.`,
    dirtyNote: ({ child, n, machine, path }) => `${P} @${child} closed with ${n} uncommitted change(s) on ${machine}:${path}. Only committed work was fetched and handed to the merger.`,
    readRefused: ({ file, why }) => `${file}: ${why === 'outside' ? 'its real path is outside this session\'s folder' : why === 'notFile' ? 'not a regular file' : why === 'tooBig' ? 'too big' : why === 'missing' ? 'not found' : why === 'secret' ? 'looks like a secret' : 'could not be read'}`,
    needsWt: () => 'remote worktrees need a git repository on this PC: run atrium child --machine with --worktree from the repository (or give --cwd as a folder of it on this PC)',
    branchTaken: ({ branch }) => `branch ${branch} already exists on this PC: pick another --worktree name`,
  },
  ko: {
    pushed: ({ machine, base, branch, clone, secs }) => `기준 ${base}${branch ? `(${branch})` : ''}를 ${machine}:${clone}에 올렸다(${secs}초). 워커는 거기서 자기 브랜치에 커밋하고, done ok로 닫으면 판이 가져온다`,
    linkOk: ({ path, target }) => `데이터 링크 ${path} -> ${target}`,
    linkDangling: ({ path, target }) => `데이터 링크 ${path} -> ${target}(그 기계에 아직 대상이 없다)`,
    linkSkip: ({ path, why }) => `데이터 링크 ${path}는 만들지 않았다: ${why === 'tracked' ? 'git이 추적하는 자리다' : why === 'notignored' ? '.gitignore에 걸리지 않는 자리다(링크는 git 밖에만)' : '이미 무엇이 있다'}`,
    landFailed: ({ child, why, message }) => `${P} 판이 @${child}의 브랜치를 이 PC로 가져오지 못했다(${why}): ${message}. 일은 원격 워크트리에 그대로 있고 merger에게 넘기지 않았다.`,
    dirtyNote: ({ child, n, machine, path }) => `${P} @${child}가 ${machine}:${path}에 커밋 안 한 변경 ${n}개를 남기고 닫았다. 커밋한 것만 가져와 merger에게 넘겼다.`,
    readRefused: ({ file, why }) => `${file}: ${why === 'outside' ? '실제 경로가 이 세션 폴더 밖이다' : why === 'notFile' ? '보통 파일이 아니다' : why === 'tooBig' ? '너무 크다' : why === 'missing' ? '없다' : why === 'secret' ? '비밀 같은 이름이다' : '읽지 못했다'}`,
    needsWt: () => '원격 워크트리는 이 PC의 git 저장소가 있어야 한다: 저장소 폴더에서 atrium child --machine --worktree를 부르거나 --cwd로 이 PC의 그 저장소 폴더를 준다',
    branchTaken: ({ branch }) => `이 PC에 브랜치 ${branch}가 이미 있다: --worktree 이름을 바꾼다`,
  },
};
