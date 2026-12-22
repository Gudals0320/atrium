// P420 일 기록 글(records.mjs: atrium done --record 검사 오류, done 알림의 기록 줄, 창의 기록 보기 오류)과 동료 소식 글(peer-news.mjs: atrium log·news).
// ko 값은 P420 전 한국어 글 그대로다. 기록 검사 오류는 lane-contract.mjs(근거 파일)·work-units.mjs(--brief)가 한국어 낱말을 바꿔 다시 쓰므로 ko는 한 글자도 바꾸지 않는다.
//   en은 그 바꾸기 없이도 맞게 읽히도록 "기록"이라는 말 없이 파일로만 말한다.
export const TEXTS = {
  en: {
    // ---- 기록 파일 검사(checkRecordFiles) ----
    'rec.tooMany': ({ n, max }) => `Too many files (${n}, up to ${max}). Bundle them into one file or use a file that lists them.`,
    'rec.noRoots': "The board does not know this session's working folder, so it cannot accept files.",
    'rec.notAbs': ({ p }) => `File paths must be absolute: ${p}`,
    'rec.missing': ({ p }) => `File not found: ${p}`,
    'rec.unreadable': ({ p, error }) => `Could not read the file: ${p} (${error})`,
    'rec.notFile': ({ p }) => `Only files are accepted (not folders): ${p}`,
    'rec.outside': ({ p, temp }) => `Files outside the repository (working folder)${temp ? ' and the temp folder' : ''} are not accepted: ${p}`,
    'rec.gitSsh': ({ p }) => `Files inside .git or .ssh are not accepted: ${p}`,
    'rec.secret': ({ name }) => `The name looks like it holds a secret, so the file is not accepted: ${name}. Take the secret out and give it another name.`,
    'rec.tooBig': ({ name, size, max }) => `File too large: ${name} (${size} bytes, up to ${max} bytes)`,
    // ---- done 알림의 기록 줄 ----
    'rec.line': ({ path }) => `Record: ${path}`,
    'rec.more': ({ dir, n }) => `Record: ${dir}/ (${n} more)`,
    // ---- 기록 보기(창, records.read) ----
    'rec.none': 'No records were left for this unit.',
    'rec.notInRecord': ({ name }) => `Not in the records: ${name}`,
    'rec.readFail': ({ path }) => `Could not read the record file (it may have been deleted): ${path}`,
    // ---- 동료 소식(atrium log·news) ----
    'news.noAnswer': '(no answer)',
    'news.noReport': '(no report)',
    'news.logEmpty': 'Give the line to leave: atrium log "<line>"',
    'news.logTooLong': ({ n, max }) => `The line is too long (${n} chars, up to ${max}). Shorten it and leave it again. For longer text, write it to a file and give the path.`,
    'news.logWhat': 'The log line',
    'news.logBoardPrefix': 'The log line cannot start with a board notice head ("[Atrium]" and the like). Only the board adds that head. Remove it and leave the line again.',
    'news.noName': 'Give a session name: atrium news <name>',
    'news.notFound': ({ ref }) => `No session on the board matches: ${ref}. Current links: atrium me`,
  },
  ko: {
    'rec.tooMany': ({ n, max }) => `기록 파일이 너무 많다(${n}개, ${max}개까지). 한 파일로 묶거나 폴더 목록 파일을 쓴다.`,
    'rec.noRoots': '이 세션의 작업 폴더를 몰라 기록 파일을 받을 수 없다.',
    'rec.notAbs': ({ p }) => `기록 파일 경로는 절대 경로다: ${p}`,
    'rec.missing': ({ p }) => `기록 파일이 없다: ${p}`,
    'rec.unreadable': ({ p, error }) => `기록 파일을 읽지 못했다: ${p} (${error})`,
    'rec.notFile': ({ p }) => `기록은 파일만 받는다(폴더 아님): ${p}`,
    'rec.outside': ({ p, temp }) => `저장소(작업 폴더)${temp ? '와 임시 폴더' : ''} 밖 파일은 기록으로 받지 않는다: ${p}`,
    'rec.gitSsh': ({ p }) => `.git·.ssh 안 파일은 기록으로 받지 않는다: ${p}`,
    'rec.secret': ({ name }) => `비밀이 든 것 같은 이름이라 기록으로 받지 않는다: ${name}. 비밀을 빼고 다른 이름으로 준다.`,
    'rec.tooBig': ({ name, size, max }) => `기록 파일이 너무 크다: ${name} (${size}바이트, ${max}바이트까지)`,
    'rec.line': ({ path }) => `기록 ${path}`,
    'rec.more': ({ dir, n }) => `기록 ${dir}/ (외 ${n}개)`,
    'rec.none': '이 일에 남긴 기록이 없다.',
    'rec.notInRecord': ({ name }) => `기록에 없는 파일: ${name}`,
    'rec.readFail': ({ path }) => `기록 파일을 읽지 못했다(지워졌을 수 있다): ${path}`,
    'news.noAnswer': '(답 없음)',
    'news.noReport': '(보고 없음)',
    'news.logEmpty': '남길 한 줄을 준다: atrium log "<한 줄>"',
    'news.logTooLong': ({ n, max }) => `한 줄이 너무 길다(${n}자, ${max}자까지). 줄여서 다시 남긴다. 긴 글은 파일에 쓰고 그 경로를 적는다.`,
    'news.logWhat': '남길 글',
    'news.noName': '세션 이름을 준다: atrium news <이름>',
    'news.notFound': ({ ref }) => `보드에서 세션을 찾을 수 없다: ${ref}. 지금 연결: atrium me`,
  },
};
