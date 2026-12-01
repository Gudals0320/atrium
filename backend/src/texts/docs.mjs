// P420 문서 점검 글(doc-check.mjs·doc-watch.mjs): 지휘 세션·워커에게 가는 경고·규칙·안내, atrium docs 출력, 창의 docs.* 오류.
// ko 값은 P420 전 한국어 글 그대로다(한국어 판에서 바뀌는 것이 없게). 문제(problem)는 열쇠 p.<key>와 p.<key>.short, 값은 checkDocs가 vars로 남긴다.
import { BOARD_PREFIX } from '../text.mjs';

const fmt = (n) => Number(n).toLocaleString('en-US');
const list = (v) => [].concat(v ?? []);
// PLAN 세 절 이름(절 코드 → 이름)
const PLAN_KO = { now: '지금', next: '다음', open: '열린 결정' };
const PLAN_EN = { now: 'Now', next: 'Next', open: 'Open decisions' };

export const TEXTS = {
  en: {
    // ---- 문제(checkDocs) ----
    'p.budget': ({ shown, chars, budget }) => `${shown}: ${fmt(chars)} chars, budget ${fmt(budget)} (${fmt(chars - budget)} over)`,
    'p.budget.short': ({ name, chars, budget }) => `${name} ${fmt(chars)} > ${fmt(budget)} chars`,
    'p.total': ({ chars, budget }) => `Living docs total ${fmt(chars)} chars, budget ${fmt(budget)}. Shorten them; do not move the text elsewhere`,
    'p.total.short': ({ chars, budget }) => `total ${fmt(chars)} > ${fmt(budget)} chars`,
    'p.shapeRoot': ({ rel }) => `Markdown not allowed at the root: ${rel}. If it is a work result (research, audit, proposal, handover), keep it outside git in .atrium/records/ (atrium done --record)`,
    'p.shapeRoot.short': ({ rel }) => `${rel} not allowed`,
    'p.shapeTop': ({ place, rel, allow }) => `Doc not allowed directly under ${place}: ${rel}. The only docs are ${allow} (work results go outside git in .atrium/records/, atrium done --record)`,
    'p.shapeTop.short': ({ rel }) => `${rel} not allowed`,
    'p.shapeDir': ({ place, folder, rel, dirs }) => `Folder not allowed under ${place}: ${folder}/ (${rel}). The only folders are ${dirs} (work results go in .atrium/records/)`,
    'p.shapeDir.short': ({ folder }) => `${folder}/ not allowed`,
    'p.planSections': ({ plan, n, heads }) => `${plan} has ${n} section(s) outside the three (Now / Next / Open decisions): "## ${list(heads).join('", "## ')}"`,
    'p.planSections.short': ({ n }) => `PLAN: ${n} extra section(s)`,
    'p.planMissing': ({ plan, missing }) => `${plan} is missing section(s): ${list(missing).map((c) => PLAN_EN[c] || c).join(', ')}`,
    'p.planMissing.short': ({ missing }) => `PLAN missing: ${list(missing).map((c) => PLAN_EN[c] || c).join(', ')}`,
    'p.planDone': ({ plan, n, marks }) => `${plan} has ${n} done mark(s) (${marks}). Delete finished work from PLAN`,
    'p.planDone.short': ({ n }) => `PLAN: ${n} done mark(s)`,
    'p.briefRow': ({ brief, max, n, sample }) => `${brief}: ${n} table row(s) over ${max} chars (e.g. "${sample}…"). Rewrite the rows`,
    'p.briefRow.short': ({ n }) => `BRIEF: ${n} long row(s)`,
    'p.growth': ({ shown, g, slack }) => `${shown} grew by ${fmt(g)} chars since HEAD (allowed +${fmt(slack)}). Rewrite the wrong sentences instead of appending`,
    'p.growth.short': ({ name, g }) => `${name} +${fmt(g)} since HEAD`,
    'note.badConfig': ({ file, error }) => `Could not read ${file}: ${error}`,
    // ---- 한 줄 경고(전달 끝) ----
    'warn.line': ({ head, more }) => `${BOARD_PREFIX} Docs check (not blocking): ${head}${more}. Details: atrium docs`,
    'warn.more': ({ n }) => ` and ${n} more`,
    'warn.shapeTail': '. Work results go in `.atrium/records/` (atrium done --record)',
    // ---- 짧은 규칙(done 알림 끝, 일 머리) ----
    'rule.fixWhen': 'The lead session edits the docs after the code that changed them is merged',
    'rule.doneLine': `${BOARD_PREFIX} Docs: if this report differs from ARCH or PLAN, fix the wrong sentences (rewrite, do not append; after the code is merged).`,
    'rule.all': ({ d, fixWhen }) => `${BOARD_PREFIX} Doc rules (${d || 'root'}): docs hold only the current state of their content; rewrite, do not append. `
      + `${d}BRIEF.md = why, what and what was decided (decision table rows up to 500 chars; when a decision changes, rewrite its row), `
      + `${d}ARCH.md = only the current structure (no tuning values), `
      + `${d}PLAN.md = only Now / Next / Open decisions (settled decisions become BRIEF rows; delete finished work). `
      + 'Work records live on the board (units, done reports), not in docs. The lead session (you) edits the docs; workers only report the sentences to change. '
      + `${fixWhen}. If this report differs from ARCH or PLAN, fix the wrong sentences.`,
    'rule.workerTail': ({ dir }) => `Do not edit the docs (${dir === '.' ? 'BRIEF, ARCH, PLAN' : dir + '/'}); write the sentences to change in your done report.`,
    // ---- 문서 시작 알림 ----
    'start.line': `${BOARD_PREFIX} This repo has no living docs. \`atrium docs init\` creates BRIEF (why, what, decisions), ARCH (current structure) and PLAN (now, next, open decisions) templates; keep CLAUDE.md to short rules and pointers. Not needed? \`atrium docs off\``,
    // ---- atrium docs 결과(reportLines) ----
    'r.off': ({ why }) => `Docs check: off (${why})`,
    'r.offWhy': ({ dir, file }) => `no BRIEF, ARCH or PLAN in ${dir}/, or off in ${file}`,
    'r.head': ({ dir, priv, source }) => `Docs check: ${dir}/${priv ? ' (separate repository)' : ''}${source ? ', config ' + source : ', default config'}`,
    'r.note': ({ note }) => `  config: ${note}`,
    'r.over': '  over',
    'r.total': 'Total',
    'r.none': 'No violations.',
    'r.some': ({ n }) => `${n} violation(s) (not blocking; the lead session fixes them):`,
    // ---- atrium docs init ----
    'init.badOnly': ({ bad }) => `--only takes brief, arch or plan (comma-separated): ${bad || 'empty'}`,
    'init.badDir': ({ dir }) => `--dir must be a relative path inside the repository: ${dir}`,
    'init.noRoot': 'The workspace folder does not exist.',
    'init.badConfig': ({ file, error }) => `Could not read ${file}, so it was left unchanged: ${error}`,
    'init.done': ({ dir, tpl, created, skipped }) => `Docs started (${dir === '.' ? 'root' : dir + '/'}, ${tpl} templates): created ${created || 'none'}; skipped (already there, not overwritten) ${skipped || 'none'}.`,
    'init.config': ({ file }) => `Wrote budgets to ${file} and turned the check on (details: atrium docs; turn off: atrium docs off).`,
    'init.nextHead': 'Next steps:',
    'init.next1': 'Move the purpose, principles and confirmed facts from CLAUDE.md (AGENTS.md) into BRIEF; keep only short rules and pointers to the docs in CLAUDE.md',
    'init.next2': 'Milestones and next tasks go into PLAN under Now / Next / Open decisions (or into an atrium plan lane)',
    'init.next3': 'Work results (research, audits, measurements, handovers) are not committed as docs; attach them with atrium done ok "<report>" --record <file>',
    // ---- doc-watch(atrium docs 동사, 판 API) ----
    'w.lead': 'You are the lead session of this workspace: fix the wrong sentences (after that code is merged).',
    'w.notLead': 'You are not the lead session: do not edit the docs; write the sentences to change in your done report.',
    'w.noWorkspace': "The board does not know this session's workspace.",
    'w.badWord': ({ action }) => `Unknown docs word: ${action}. atrium docs [init|on|off]`,
    'w.leadOnly': 'Only the lead session can init, turn on or turn off the docs. Workers do not edit the docs; they write the sentences to change in their done report.',
    'w.off': ({ file }) => `Docs check turned off (${file} off). To turn it back on: atrium docs on`,
    'w.on': ({ file, dir, present }) => `Docs check turned on (${file}, docs folder ${dir}/).${present ? '' : ' There is no BRIEF, ARCH or PLAN yet: create the templates with atrium docs init.'}`,
    'w.localOnly': 'Turning the docs check on or off is done from the board on this PC (board API token).',
    'w.unknownWorkspace': 'Unknown workspace.',
  },
  ko: {
    'p.budget': ({ shown, chars, budget }) => `${shown}: ${fmt(chars)}자, 예산 ${fmt(budget)}자(${fmt(chars - budget)}자 넘음)`,
    'p.budget.short': ({ name, chars, budget }) => `${name} ${fmt(chars)}자 > ${fmt(budget)}`,
    'p.total': ({ chars, budget }) => `살아 있는 문서 합계 ${fmt(chars)}자, 예산 ${fmt(budget)}자. 옮기지 말고 줄인다`,
    'p.total.short': ({ chars, budget }) => `합계 ${fmt(chars)}자 > ${fmt(budget)}`,
    'p.shapeRoot': ({ rel }) => `뿌리에 허락하지 않은 마크다운: ${rel}. 일 결과(조사·감사·제안·인계)면 git 밖 .atrium/records/에 둔다(atrium done --record)`,
    'p.shapeRoot.short': ({ rel }) => `${rel} 꼴 밖`,
    'p.shapeTop': ({ place, rel, allow }) => `${place} 바로 아래에 허락하지 않은 문서: ${rel}. 문서는 ${allow}뿐이다(일 결과면 git 밖 .atrium/records/로, atrium done --record)`,
    'p.shapeTop.short': ({ rel }) => `${rel} 꼴 밖`,
    'p.shapeDir': ({ place, folder, rel, dirs }) => `${place} 아래에 허락하지 않은 폴더: ${folder}/ (${rel}). 폴더는 ${dirs}뿐이다(일 결과면 .atrium/records/로)`,
    'p.shapeDir.short': ({ folder }) => `${folder}/ 꼴 밖`,
    'p.planSections': ({ plan, n, heads }) => `${plan}에 세 절(지금 / 다음 / 열린 결정) 밖의 절 ${n}개: "## ${list(heads).join('", "## ')}"`,
    'p.planSections.short': ({ n }) => `PLAN 절 밖 ${n}개`,
    'p.planMissing': ({ plan, missing }) => `${plan}에 없는 절: ${list(missing).map((c) => PLAN_KO[c] || c).join(', ')}`,
    'p.planMissing.short': ({ missing }) => `PLAN 절 없음: ${list(missing).map((c) => PLAN_KO[c] || c).join('·')}`,
    'p.planDone': ({ plan, n, marks }) => `${plan}에 끝남 표시 ${n}개(${marks}). 끝난 일은 PLAN에서 지운다`,
    'p.planDone.short': ({ n }) => `PLAN 끝남 표시 ${n}개`,
    'p.briefRow': ({ brief, max, n, sample }) => `${brief}: ${max}자를 넘는 표 행 ${n}개(예: "${sample}…"). 행을 다시 쓴다`,
    'p.briefRow.short': ({ n }) => `BRIEF 긴 행 ${n}개`,
    'p.growth': ({ shown, g, slack }) => `${shown}가 HEAD보다 ${fmt(g)}자 커졌다(허용 +${fmt(slack)}). 덧붙이지 않고 틀린 문장을 고쳐 쓴다`,
    'p.growth.short': ({ name, g }) => `${name} HEAD보다 +${fmt(g)}`,
    'note.badConfig': ({ file, error }) => `${file}을 읽지 못했다: ${error}`,
    'warn.line': ({ head, more }) => `${BOARD_PREFIX} 문서 점검(막지 않는다): ${head}${more}. 자세히: atrium docs`,
    'warn.more': ({ n }) => ` 외 ${n}개`,
    'warn.shapeTail': '. 일 결과면 `.atrium/records/`로(atrium done --record)',
    'rule.fixWhen': '문서는 그것을 바꾼 코드가 합쳐진 뒤 지휘 세션이 고친다',
    'rule.doneLine': `${BOARD_PREFIX} 문서: 이 보고가 ARCH·PLAN과 다르면 틀린 문장을 고친다(덧붙이지 않고 다시 쓴다, 코드가 합쳐진 뒤).`,
    'rule.all': ({ d, fixWhen }) => `${BOARD_PREFIX} 문서 규칙(${d || '뿌리'}): 문서는 내용의 지금 상태만 담고, 다시 쓰고 덧붙이지 않는다. `
      + `${d}BRIEF.md = 왜·무엇·정한 것(정한 것 표 행 500자 이하, 바뀌면 그 행을 다시 쓴다), `
      + `${d}ARCH.md = 지금의 구조만(조율 값 없음), `
      + `${d}PLAN.md = 지금 / 다음 / 열린 결정만(정해지면 BRIEF 행, 끝난 일은 지운다). `
      + '작업 기록은 보드(일, done 보고)에 있고 문서가 아니다. 고치는 것은 지휘 세션(너)이고 워커는 바꿀 문장을 보고만 한다. '
      + `${fixWhen}. 이 보고가 ARCH·PLAN과 다르면 틀린 문장을 고친다.`,
    'rule.workerTail': ({ dir }) => `문서(${dir === '.' ? 'BRIEF·ARCH·PLAN' : dir + '/'})는 고치지 않고 바꿀 문장을 done 보고에 적는다.`,
    'start.line': `${BOARD_PREFIX} 이 저장소에는 살아 있는 문서가 없다. \`atrium docs init\`으로 BRIEF(왜·무엇·정한 것)·ARCH(지금 구조)·PLAN(지금·다음·열린 결정) 틀을 만들고, CLAUDE.md는 짧은 규칙과 가리킴만 둔다(필요 없으면 \`atrium docs off\`).`,
    'r.off': ({ why }) => `문서 점검: 꺼짐(${why})`,
    'r.offWhy': ({ dir, file }) => `${dir}/에 BRIEF·ARCH·PLAN이 없거나 ${file}의 off`,
    'r.head': ({ dir, priv, source }) => `문서 점검: ${dir}/${priv ? '(따로 받은 저장소)' : ''}${source ? ', 설정 ' + source : ', 기본 설정'}`,
    'r.note': ({ note }) => `  설정: ${note}`,
    'r.over': '  넘음',
    'r.total': '합계',
    'r.none': '어긴 것 없음.',
    'r.some': ({ n }) => `어긴 것 ${n}개(막지 않는다. 지휘 세션이 고친다):`,
    'init.badOnly': ({ bad }) => `--only는 brief, arch, plan 가운데서 고른다(쉼표로): ${bad || '빈 값'}`,
    'init.badDir': ({ dir }) => `--dir은 저장소 안의 상대 경로다: ${dir}`,
    'init.noRoot': '워크스페이스 폴더가 없다.',
    'init.badConfig': ({ file, error }) => `${file}을 읽지 못해 고치지 않는다: ${error}`,
    'init.done': ({ dir, tpl, created, skipped }) => `문서 시작(${dir === '.' ? '뿌리' : dir + '/'}, ${tpl} 틀): 만든 파일 ${created || '없음'}, 건너뛴 파일(이미 있음, 덮지 않음) ${skipped || '없음'}.`,
    'init.config': ({ file }) => `${file}에 예산을 적고 점검을 켰다(자세히: atrium docs, 끄기: atrium docs off).`,
    'init.nextHead': '다음 할 일:',
    'init.next1': 'CLAUDE.md(AGENTS.md)의 목적·원칙·확인된 사실은 BRIEF로 옮기고, CLAUDE.md에는 짧은 규칙과 문서 가리킴만 둔다',
    'init.next2': '마일스톤과 다음 할 일은 PLAN의 지금 / 다음 / 열린 결정으로(또는 atrium plan 레인으로)',
    'init.next3': '일의 결과(조사·감사·측정·인계)는 문서로 커밋하지 않고 atrium done ok "<보고>" --record <파일>로 붙인다',
    'w.lead': '너는 이 워크스페이스의 지휘 세션이다: 틀린 문장을 고친다(그 코드가 합쳐진 뒤).',
    'w.notLead': '너는 지휘 세션이 아니다: 문서는 고치지 않고 바꿀 문장을 done 보고에 적는다.',
    'w.noWorkspace': '이 세션의 워크스페이스를 모른다.',
    'w.badWord': ({ action }) => `알 수 없는 docs 낱말: ${action}. atrium docs [init|on|off]`,
    'w.leadOnly': '문서 시작·켜기·끄기는 지휘 세션만 한다. 워커는 문서를 고치지 않고 바꿀 문장을 done 보고에 적는다.',
    'w.off': ({ file }) => `문서 점검을 껐다(${file} off). 다시 켜기: atrium docs on`,
    'w.on': ({ file, dir, present }) => `문서 점검을 켰다(${file}, 문서 자리 ${dir}/).${present ? '' : ' 아직 BRIEF·ARCH·PLAN이 없다: atrium docs init으로 틀을 만든다.'}`,
    'w.localOnly': '문서 점검 켜기·끄기는 이 PC의 보드에서 한다(판 API 토큰).',
    'w.unknownWorkspace': '워크스페이스를 모른다.',
  },
};
