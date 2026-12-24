// P513: 일 단위(work-units.mjs) 글 사전. 일 머리는 받는 워커의 언어, done 알림·판이 닫은 표시는 맡긴 세션의 언어, 오류는 부른 세션의 언어.
// ko 값은 고치기 전 글 그대로(판 알림 머리는 부르는 쪽이 BOARD_PREFIX로 붙인다).
import { makeT } from './index.mjs';

const KO_WHAT = { message: '보낼 글', firstRequest: '첫 요청', instruction: '지시', question: '질문', todo: '할 일', condition: '조건', note: '남길 글', schedule: '예약 글' };
export const TEXTS = {
  en: {
    relation: ({ parent, unitId }) => 'Relationship: you are a sub worker of @' + parent + '. The task below is task ' + unitId + ' from @' + parent + ' (see it: `atrium item`).',
    close: 'When finished, close with `atrium done ok "<report>"` (or `atrium done failed "<reason>"` if you could not) and rest. Put what the task asks you to report in the done text; do not send it another way.',
    recordTail: 'Do not commit result files of research, audits, proposals, measurements or handovers; attach them with `--record <file>`.',
    psDoneTail: 'For a report with several lines or double quotes, write it to a file and give `atrium done ok --file <path>`.',
    human: 'If the person tells you otherwise directly, follow them.',
    // lean-workers: --keep 워커의 새 일(일 머리 셋째 줄 끝). sync = 맞출 대상(origin/dev 등, 워크트리 워커만)
    keepSkipNote: ({ name, unitId, prev, failed }) => 'Task ' + unitId + ' went to @' + name + ' without /clear: the previous task ' + prev + (failed ? ' ended failed' : ' ended without done') + ', so it continues in the same conversation.',
    keepHead: ({ cleared, sync }) => 'Kept worker, next task' + (cleared ? ' in a fresh conversation (the board sent /clear)' : '') + ': ' + (sync ? 'first sync (`git fetch`, then `git merge --ff-only ' + sync + '`, or plain `git merge` if your branch has commits not landed yet), then ' : '') + 'read your progress memo and the brief, and start a new section in the memo for this task.',
    doneHead: ({ child, unitId, spec, result }) => '@' + child + ' closed task ' + unitId + ' ("' + spec + '"): ' + result,
    'what.message': 'The message', 'what.firstRequest': 'The first request', 'what.instruction': 'The instruction', 'what.question': 'The question',
    'what.todo': 'The to-do', 'what.condition': 'The condition', 'what.note': 'The note', 'what.schedule': 'The scheduled text',
    boardPrefix: ({ what }) => what + ' cannot start with a board notice head ("[Atrium]" and the like). Only the board adds that head. Remove it and send again.',
    briefNoWs: 'This session has no known workspace, so there is no place to keep the brief. Not sent.',
    briefBad: ({ msg }) => '--brief: ' + msg + ' Not sent.',
    badResult: ({ result }) => 'The result is ok or failed: ' + (result || '(none)') + '. Use: atrium done ok|failed "<report>"',
    needText: 'Give the report text: atrium done ok|failed "<report>"',
    tooLong: ({ n, max }) => 'The text is too long (' + n + ' characters, up to ' + max + '). Write it to a file and give its path.',
    noUnit: 'No open task. atrium done closes a task the board handed you (a first request headed "[Atrium] … task u…"). See your task: atrium item. Report a task that came without that head the way its instructions say.',
    mergerRemoved: ({ what }) => 'The merge bot was removed from the board: ' + what + ' no longer exists. Landing is atrium land (atrium help land).',
    recordNoWs: 'This session has no known workspace, so there is no place to keep the records.',
    recordCopy: ({ error }) => 'Could not copy the records: ' + error,
    noRecords: 'No records were left.',
    // done-autoclose: 판이 곧 닫을 하위(부모가 받는 done 글의 한 줄)
    closeSoon: ({ child, min }) => 'The board closes @' + child + ' in ' + min + ' min (a new `atrium prompt` keeps it open; once closed, `atrium revive ' + child + '` brings it back).',
    fallbackMark: '[Closed by the board with the last answer]',
    noAnswer: '(could not read the last answer)',
    // 판이 대신 닫지 못했다(멈춤 알림의 덧말, 받는 부모의 언어)
    fallbackNotLanded: ({ child, branch, target, ahead }) => `the board could not close it with the last answer because it has not landed: branch ${branch} is ${ahead} commit(s) ahead of ${target}. To review and land it yourself: atrium prompt ${child} "<task>" --review, then atrium land ${child} after its report`,
    fallbackRefused: ({ error }) => `the board could not close it with the last answer: ${error}`,
    reassign: 'To hand it over again, start a new sub worker (atrium child)',
    screenError: ({ error }) => 'Error on screen: ' + error,
    lateDone: ({ next }) => 'Late report: it came after the board had ended this task\'s try without a report (the worker rested) and handed over the next task ' + next + ', which stays open.',
    lateMaybe: ({ prev, from }) => 'The task before this one, ' + prev + ' (from @' + from + '), also ended without a report and is still open. This report may belong to it.',
  },
  ko: {
    relation: ({ parent, unitId }) => '관계: 너는 @' + parent + '의 하위 워커다. 아래 일은 @' + parent + '가 맡긴 일 ' + unitId + '이다(지금 일 보기: `atrium item`).',
    close: '끝나면 `atrium done ok "<보고>"`(못 했으면 `atrium done failed "<까닭>"`)로 닫고 쉰다. 일이 보고하라는 것은 done 글에 넣고 다른 길로 따로 보내지 않는다.',
    recordTail: '조사·감사·제안·측정·인계 결과 파일은 커밋하지 않고 `--record <파일>`로 붙인다.',
    psDoneTail: '여러 줄이나 큰따옴표가 든 보고는 파일에 쓰고 `atrium done ok --file <경로>`로 준다.',
    human: '사람이 직접 다르게 시키면 그것을 따른다.',
    keepSkipNote: ({ name, unitId, prev, failed }) => '일 ' + unitId + '을 /clear 없이 @' + name + '에게 넣었다: 앞 일 ' + prev + (failed ? '이 실패로' : '이 done 없이') + ' 끝나 같은 대화로 잇는다.',
    keepHead: ({ cleared, sync }) => '계속 쓰는 워커의 다음 일이다' + (cleared ? '(판이 /clear로 대화를 비웠다)' : '') + ': ' + (sync ? '먼저 맞추고(`git fetch` 뒤 `git merge --ff-only ' + sync + '`, 브랜치에 착지 안 한 커밋이 있으면 그냥 `git merge`) ' : '') + '진행 메모와 지시서를 읽고, 메모에 이 일의 새 절을 연다.',
    doneHead: ({ child, unitId, spec, result }) => '@' + child + '가 일 ' + unitId + '("' + spec + '")을 닫았다: ' + result,
    ...Object.fromEntries(Object.entries(KO_WHAT).map(([k, v]) => ['what.' + k, v])),
    boardPrefix: ({ what }) => what + '은 보드 알림 머리("[Atrium]" 등)로 시작할 수 없다. 그 머리는 보드만 붙인다. 머리를 빼고 다시 보낸다.',
    briefNoWs: '이 세션의 워크스페이스를 몰라 지시서를 둘 곳이 없다. 보내지 않았다.',
    briefBad: ({ msg }) => '--brief: ' + String(msg).replace(/기록으로/g, '지시서로').replace(/기록은/g, '지시서는').replace(/기록/g, '지시서') + ' 보내지 않았다.',
    badResult: ({ result }) => '결과는 ok 또는 failed다: ' + (result || '(없음)') + '. 사용: atrium done ok|failed "<보고>"',
    needText: '보고 글을 준다: atrium done ok|failed "<보고>"',
    tooLong: ({ n, max }) => '글이 너무 길다(' + n + '자, ' + max + '자까지). 파일에 쓰고 그 경로를 적는다.',
    noUnit: '열린 일이 없다. atrium done은 보드가 맡긴 일(첫 요청 앞에 "[Atrium] … 맡긴 일 u…" 머리가 붙은 일)을 닫는다. 지금 일 보기: atrium item. 머리 없이 받은 일은 지시에 적힌 방법으로 보고한다.',
    mergerRemoved: ({ what }) => '병합 봇은 걷었다: ' + what + '은 이제 없다. 착지는 atrium land(atrium help land).',
    recordNoWs: '이 세션의 워크스페이스를 몰라 기록을 둘 곳이 없다.',
    recordCopy: ({ error }) => '기록을 복사하지 못했다: ' + error,
    noRecords: '남긴 기록이 없다.',
    closeSoon: ({ child, min }) => '판이 ' + min + '분 뒤 @' + child + '를 닫는다(그 전에 새로 `atrium prompt`하면 두고, 닫힌 뒤에는 `atrium revive ' + child + '`로 되살린다).',
    fallbackMark: '[판이 마지막 답으로 닫음]',
    noAnswer: '(마지막 답을 읽지 못했다)',
    fallbackNotLanded: ({ child, branch, target, ahead }) => `판이 마지막 답으로 닫지 못했다. 착지하지 않았다: 브랜치 ${branch}가 ${target}보다 커밋 ${ahead}개 앞섬. 네가 검토하고 착지하려면 atrium prompt ${child} "<할 일>" --review, 그 보고 뒤 atrium land ${child}`,
    fallbackRefused: ({ error }) => `판이 마지막 답으로 닫지 못했다: ${error}`,
    reassign: '다시 맡기려면 새 하위를 띄운다(atrium child)',
    screenError: ({ error }) => '화면의 오류: ' + error,
    lateDone: ({ next }) => '늦은 보고: 판이 보고 없이 쉼으로 이 일의 시도를 끝내고 다음 일 ' + next + '을 넣은 뒤 왔다. ' + next + '은 열린 채다.',
    lateMaybe: ({ prev, from }) => '이 일 앞의 일 ' + prev + '(@' + from + '이 맡김)도 보고 없이 끝나 열려 있다. 이 보고가 그 일의 것일 수 있다.',
  },
};
// 부르는 쪽이 넘긴 what(열쇠 또는 지금의 한국어 낱말) → 열쇠 | null
export const whatKey = (what) => { if (what == null) return 'message'; if (Object.prototype.hasOwnProperty.call(KO_WHAT, what)) return what; const k = Object.keys(KO_WHAT).find((x) => KO_WHAT[x] === what); return k || null; };
export const t = makeT(TEXTS, 'work');
