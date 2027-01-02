// heavy 사전: atrium heavy(무거운 작업 차례)의 CLI 줄. 판 세션은 세션 언어, 사람 CLI는 판 언어.
const dur = (ms, ko) => { const s = Math.max(0, Math.round((ms || 0) / 1000)); if (s < 60) return ko ? s + '초' : s + ' s'; const m = Math.round(s / 60); return ko ? m + '분' : m + ' min'; };
const nth = (n) => (n % 10 === 1 && n % 100 !== 11 ? n + 'st' : n % 10 === 2 && n % 100 !== 12 ? n + 'nd' : n % 10 === 3 && n % 100 !== 13 ? n + 'rd' : n + 'th');
export const TEXTS = {
  en: {
    usage: 'usage: atrium heavy [--name <label>] [--max-wait <sec>] -- <command...>   (runs a full test suite, a build, a window test or a run with real agents when the board gives this PC-wide turn)\n       atrium heavy --list   (what is running and waiting now; does not join the line)',
    queued: ({ position, ahead, more }) => `[atrium heavy] in line ${nth(position)}${ahead ? `, ahead: @${ahead.name} (${ahead.cmd}, ${ahead.running ? 'running' : 'waiting'} ${dur(ahead.ms, false)})` : ''}${more ? ` +${more} more` : ''}`,
    granted: ({ ms, cmd }) => `[atrium heavy] your turn (waited ${dur(ms, false)}): ${cmd}`,
    waitTimeout: ({ ms, cmd }) => `[atrium heavy] waited ${dur(ms, false)} (max wait): running now without waiting further: ${cmd}`,
    noBoard: ({ why }) => `[atrium heavy] the board did not answer (${why}): running now without a turn`,
    rejoined: '[atrium heavy] the board lost this turn (restarted?): joined again',
    listHead: ({ slots, running, waiting }) => `[atrium heavy] ${running} running (${slots} at a time), ${waiting} waiting`,
    listRow: ({ position, name, cmd, ms }) => `  ${position ? nth(position) + ' in line' : 'running'}: @${name} (${cmd}), ${dur(ms, false)}`,
    listNone: ({ slots }) => `[atrium heavy] nothing running or waiting (${slots} at a time)`,
    listFail: ({ why }) => `[atrium heavy] could not get the list from the board (${why})`,
    // wt-deps.mjs: 워커 워크트리의 node_modules 잇기 알림(세션 언어)
    depsLinked: ({ dirs }) => `node_modules in ${dirs} of this worktree is a link to the main checkout (same lock file). Do not run npm ci or npm install here; to change dependencies, remove the link first (rmdir <folder>\\node_modules, not recursive).`,
    depsDiffer: ({ dirs }) => `The lock file in ${dirs} differs from the main checkout, so the board did not link node_modules there: run npm ci in that folder before its tests.`,
  },
  ko: {
    usage: '사용: atrium heavy [--name <이름>] [--max-wait <초>] -- <명령…>   (전체 시험·빌드·창 시험·실제 에이전트 확인을 판이 주는 이 PC 전체의 차례에 돌린다)\n      atrium heavy --list   (지금 도는 것과 기다리는 것. 줄 서지 않는다)',
    queued: ({ position, ahead, more }) => `[atrium heavy] 차례 ${position}번째${ahead ? `, 앞: @${ahead.name}(${ahead.cmd}, ${ahead.running ? '' : '기다림 '}${dur(ahead.ms, true)}째)` : ''}${more ? ` 외 ${more}` : ''}`,
    granted: ({ ms, cmd }) => `[atrium heavy] 차례가 왔다(${dur(ms, true)} 기다림): ${cmd}`,
    waitTimeout: ({ ms, cmd }) => `[atrium heavy] ${dur(ms, true)} 기다림(대기 상한): 더 기다리지 않고 바로 돌린다: ${cmd}`,
    noBoard: ({ why }) => `[atrium heavy] 판이 답하지 않는다(${why}): 차례 없이 바로 돌린다`,
    rejoined: '[atrium heavy] 판이 이 차례를 잃었다(다시 떴나?): 다시 줄 섰다',
    listHead: ({ slots, running, waiting }) => `[atrium heavy] 도는 것 ${running}(한 번에 ${slots}), 기다리는 것 ${waiting}`,
    listRow: ({ position, name, cmd, ms }) => `  ${position ? '차례 ' + position + '번째' : '도는 중'}: @${name}(${cmd}), ${dur(ms, true)}째`,
    listNone: ({ slots }) => `[atrium heavy] 도는 것도 기다리는 것도 없다(한 번에 ${slots})`,
    listFail: ({ why }) => `[atrium heavy] 판에서 표를 받지 못했다(${why})`,
    depsLinked: ({ dirs }) => `이 워크트리의 ${dirs} node_modules는 주 체크아웃에 이은 링크다(잠금 파일 같음). 여기서 npm ci·npm install 하지 않는다. 의존성을 바꾸려면 링크부터 끊는다(rmdir <폴더>\\node_modules, 재귀 없이).`,
    depsDiffer: ({ dirs }) => `${dirs}의 잠금 파일이 주 체크아웃과 달라 판이 node_modules를 잇지 않았다: 그 폴더의 시험 전에 npm ci.`,
  },
};
