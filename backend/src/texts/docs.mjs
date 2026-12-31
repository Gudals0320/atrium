// P420 문서 점검 글(doc-check.mjs·doc-watch.mjs): 지휘 세션·워커에게 가는 경고·규칙·안내, atrium docs 출력, 창의 docs.* 오류.
// ko 값은 P420 전 한국어 글 그대로다(한국어 판에서 바뀌는 것이 없게). 문제(problem)는 열쇠 p.<key>와 p.<key>.short, 값은 checkDocs가 vars로 남긴다.
import { BOARD_PREFIX } from '../text.mjs';

const fmt = (n) => Number(n).toLocaleString('en-US');
const list = (v) => [].concat(v ?? []);
// canon-drift: 밀림 글의 결정 이름들("질문" · "커밋 제목")과 지난 시간
const items = (v) => list(v).map((x) => '"' + x + '"').join(' · ');
const agoEn = (ms) => (ms >= 3600000 ? `${Math.floor(ms / 3600000)}h ago` : `${Math.max(1, Math.floor(ms / 60000))}m ago`);
const agoKo = (ms) => (ms >= 3600000 ? `${Math.floor(ms / 3600000)}시간 전` : `${Math.max(1, Math.floor(ms / 60000))}분 전`);
// lead-canon: 밀림 기준점(마지막 BRIEF 커밋, 또는 그 뒤 atrium docs ack), 결정 이름(없으면 비움), 다른 지휘 세션
const baseEn = (v) => (v.acked ? `your last ack (${agoEn(v.ms)})` : `the last BRIEF commit ${v.sha} (${agoEn(v.ms)})`);
const baseKo = (v) => (v.acked ? `마지막 확인(${agoKo(v.ms)})` : `마지막 BRIEF 커밋 ${v.sha}(${agoKo(v.ms)})`);
const namesEn = (v) => (v.n ? `: ${items(v.items)}${v.more ? ` and ${v.more} more` : ''}` : '');
const namesKo = (v) => (v.n ? `: ${items(v.items)}${v.more ? ` 외 ${v.more}개` : ''}` : '');
const at = (v) => list(v).map((x) => '@' + x).join(', ');
const othersEn = (o) => (list(o).length ? ` (another lead session ${at(o)} is here too: do not overlap when editing the canon)` : '');
const othersKo = (o) => (list(o).length ? `(다른 지휘 세션 ${at(o)}도 있다: 정본을 고칠 때 겹치지 않게)` : '');
// PLAN 세 절 이름(절 코드 → 이름)
const PLAN_KO = { now: '지금', next: '다음', open: '열린 결정' };
const PLAN_EN = { now: 'Now', next: 'Next', open: 'Open decisions' };
// K1 주제 문서 꼴에서 빠진 것, 깨진 포인터의 까닭
const TOPIC_MISS_KO = { title: '첫 줄 # 제목 없음', scope: '관할: 줄 없음' };
const TOPIC_MISS_EN = { title: 'no "# title" first line', scope: 'no Scope: line' };
const STALE_KO = { missing: '없는 파일', range: '줄 범위 밖', superseded: 'know.json이 대체됨으로 선언', retired: 'know.json이 걷은 기능' };
const STALE_EN = { missing: 'no such file', range: 'line range past the end', superseded: 'declared superseded in know.json', retired: 'a retired feature in know.json' };
// k19(#22 M4): know.json 선언을 버린 까닭(know-text normalizeRetired·normalizeSuperseded onDrop)
const DROP_KO = { not_list: '목록이 아님', no_now: 'now 문장 없음', no_old: '맞출 old 없음', no_name: 'name 없음', bad_date: 'date가 날짜가 아님' };
const DROP_EN = { not_list: 'not a list', no_now: 'no now sentence', no_old: 'no usable old', no_name: 'no name', bad_date: 'date is not a date' };

export const TEXTS = {
  en: {
    // ---- 문제(checkDocs) ----
    'p.budget': ({ shown, chars, budget }) => `${shown}: ${fmt(chars)} chars, budget ${fmt(budget)} (${fmt(chars - budget)} over)`,
    'p.budget.short': ({ name, chars, budget }) => `${name} ${fmt(chars)} > ${fmt(budget)} chars`,
    'p.total': ({ chars, budget }) => `Living docs total ${fmt(chars)} chars, budget ${fmt(budget)}. Shorten them; do not move the text elsewhere`,
    'p.total.short': ({ chars, budget }) => `total ${fmt(chars)} > ${fmt(budget)} chars`,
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
    'note.dirMoved': ({ file, dir }) => `Docs live in .atrium/: the dir "${dir}" in ${file} is no longer followed (remove it; move the docs into .atrium/)`,
    // ---- K1: topics/ 주제 정본 ----
    'p.topicBudget': ({ shown, chars, budget }) => `${shown}: ${fmt(chars)} chars, topic doc limit ${fmt(budget)}. Do not delete facts: split it into two sub-topic files and add both to the ARCH.md topic routing table`,
    'p.topicBudget.short': ({ name, chars, budget }) => `topic ${name} ${fmt(chars)} > ${fmt(budget)} chars`,
    'p.topicShape': ({ shown, miss, heads }) => `${shown} is not in topic form (${[...list(miss).map((m) => TOPIC_MISS_EN[m] || m), ...(heads ? ['sections: ' + (list(heads).length ? list(heads).join(' · ') : 'none')] : [])].join('; ')}). Line 1 "# <title>", next line "Scope: <paths, words>" (paths and globs in backticks; items without them are words), then exactly ## Current baseline · ## Invariants and pitfalls · ## Source entry points (or the Korean forms)`,
    'p.topicShape.short': ({ name }) => `topic ${name} not in form`,
    'p.orphanTopic': ({ shown }) => `${shown} is not linked from ARCH.md (topic routing table). Add a row with a link, or delete it if it is not needed`,
    'p.orphanTopic.short': ({ name }) => `topic ${name} not routed`,
    'p.stalePointer': ({ shown, n, sample, why, line }) => `${shown}: ${n} broken evidence pointer(s) (e.g. line ${line} \`${sample}\`: ${STALE_EN[why] || why}). Point to where it is now, or follow the know.json declaration`,
    'p.stalePointer.short': ({ name, n }) => `topic ${name}: ${n} stale pointer(s)`,
    'p.lostEvidence': ({ shown, n, sample }) => `${shown}: ${n} evidence pointer(s) in HEAD are gone without a superseded/retired declaration in .atrium/know.json (e.g. \`${sample}\`). Put them back or declare them`,
    'p.lostEvidence.short': ({ name, n }) => `topic ${name}: ${n} pointer(s) lost`,
    'p.uncoveredPaths': ({ n, total, sample, bare }) => `${n} of ${total} source files fall under no topic's scope (e.g. ${[].concat(sample || []).join(', ')}). Add them to a topic's Scope: line or the ARCH routing table (.atrium/docs.json coverage.dirs narrows the folders checked)${bare ? `. ${bare.m} of them match a scope item without backticks (e.g. ${bare.item}), which was read as a topic word: wrap it in backticks` : ''}`,
    'p.uncoveredPaths.short': ({ n }) => `${n} source file(s) under no topic`,
    // canon-drift: 관할 줄·라우팅 표 관할 칸의 백틱 없는 경로 항목(백틱 없는 항목은 주제어로 읽힌다, know-text parseJurisdiction)
    'p.bareScopePath': ({ n, item, shown }) => `${n} scope item(s) look like paths but have no backticks (e.g. ${item} in ${shown}); items without backticks are read as topic words, not path scopes. Wrap paths and globs in backticks`,
    'p.bareScopePath.short': ({ n }) => `${n} unticked scope path(s)`,
    'p.decisionSources': ({ file }) => `${file}: decisionSources must be a list of repo-relative paths or globs; it is ignored until fixed`,
    'p.decisionSources.short': () => 'docs.json decisionSources broken',
    // k19(#22 M4): know.json 선언 점검(checkKnowDecl)
    'p.badKnowJson': ({ file, err }) => `${file} is not valid JSON (${err}): every retired and superseded declaration is off until it is fixed`,
    'p.badKnowJson.short': ({ file }) => `${file} broken`,
    'p.knowEntryDropped': ({ file, n, sample, why }) => `${file}: ${n} declaration(s) skipped for their shape (e.g. ${sample}: ${DROP_EN[why] || why}). Fix or remove them`,
    'p.knowEntryDropped.short': ({ n }) => `know.json: ${n} declaration(s) skipped`,
    'p.nowPointerPrivate': ({ file, n, sample, ptr }) => `${file}: ${n} nowPointer(s) point to a path git ignores, so other clones cannot open them (e.g. ${sample}: \`${ptr}\`). Point to a public canon sentence or a BRIEF row title`,
    'p.nowPointerPrivate.short': ({ n }) => `know.json: ${n} private nowPointer(s)`,
    'p.nowPointerStale': ({ file, n, sample, ptr, why }) => `${file}: ${n} broken nowPointer(s) (e.g. ${sample}: \`${ptr}\`: ${STALE_EN[why] || why}). Point to where the current sentence is now`,
    'p.nowPointerStale.short': ({ n }) => `know.json: ${n} stale nowPointer(s)`,
    // ---- 한 줄 경고(전달 끝) ----
    'warn.line': ({ head, more }) => `${BOARD_PREFIX} Docs check (not blocking): ${head}${more}. Details: atrium docs`,
    'warn.more': ({ n }) => ` and ${n} more`,
    'warn.shapeTail': '. Work results go in `.atrium/records/` (atrium done --record)',
    // ---- 짧은 규칙(done 알림 끝, 일 머리) ----
    'rule.fixWhen': 'The lead session edits the docs after the code that changed them is merged',
    'rule.doneLine': `${BOARD_PREFIX} Docs: if this report differs from ARCH, PLAN or a topic doc, fix the wrong sentences (rewrite, do not append; after the code is merged).`,
    'rule.all': ({ d, fixWhen }) => `${BOARD_PREFIX} Doc rules (${d || 'root'}): docs hold only the current state of their content; rewrite, do not append. `
      + `${d}BRIEF.md = why, what and what was decided (decision table rows up to 500 chars; when a decision changes, rewrite its row), `
      + `${d}ARCH.md = only the current structure and the topic routing table (no tuning values), `
      + `${d}topics/<topic>.md = the living doc of one topic (scope line: wrap paths and globs in backticks, items without them are topic words; current baseline, invariants and pitfalls, source entry points; up to 8,000 chars each), `
      + `${d}PLAN.md = only Now / Next / Open decisions (settled decisions become BRIEF rows; delete finished work). `
      + 'Work records live on the board (units, done reports), not in docs. The lead session (you) edits the docs; workers only report the facts to change and their evidence. '
      + `${fixWhen}, sentence by sentence. A measurement, pitfall or reason you remove must stay in a source (record, code comment, done report); if none has it, record it first. `
      + `When a decision changes, declare superseded in ${d}know.json along with the BRIEF row; when a feature is removed, declare retired. `
      + 'When a topic doc nears 8,000 chars, do not delete facts: split it into two sub-topic files and add both to the ARCH routing table. '
      + 'When you pass a person\'s words to a worker, paste them as "Person\'s words" and write your reading separately as "Lead\'s reading". '
      + 'If a row of a worker\'s changed-behavior table is not based on the person\'s words and removes a feature, changes an input or default, or differs from the BRIEF, ask a person with `atrium ask` before going ahead. '
      + 'If this report differs from ARCH, PLAN or a topic doc, fix the wrong sentences.',
    'rule.workerCanon': ({ topics }) => `The canon docs that govern this task's paths are ${[].concat(topics).map((x) => `\`${x}\``).join(', ')}: read them first without \`atrium know --for\`, and look up only details they lack with \`atrium know\`. `,
    'rule.workerTail': ({ dir, canon, hasTopics = true }) => { const d = dir === '.' ? '' : dir + '/'; return (canon || (hasTopics ? `At the start, read the related ${d}topics/*.md first (the ${d}ARCH.md topic routing table or \`atrium know --for <path|word>\`) and look up only details they lack with \`atrium know\`. ` : ''))
      + `In a worktree the canon (${d || 'root '}*.md, topics/) is in this checkout and the runtime folders (records, briefs, progress, merge, private) are in .atrium/ of the main checkout. `
      + `Do not edit the docs (${dir === '.' ? 'BRIEF, ARCH, PLAN' : d}); write the facts to change and their evidence in your done report (long ones with --record), quoting each existing canon sentence your change made false (or say there is none). `
      + (hasTopics
        ? 'If the task touches the screen, controls or removes a feature, send your understanding and the behavior that will change to your parent before building, attach a changed-behavior table (behavior, before, after, basis) to your done report, and pin old bugs of that area (find them with `atrium know`) with invariant tests.'
        : 'If the task touches the screen, controls or removes a feature, send your understanding and the behavior that will change to your parent before building, attach a changed-behavior table (behavior, before, after, basis) to your done report, and pin old bugs of that area with invariant tests.'); },
    // ---- 문서 시작 알림 ----
    'start.line': `${BOARD_PREFIX} This repo has no living docs in .atrium/. \`atrium docs init\` creates .atrium/BRIEF (why, what, decisions), ARCH (structure, topic routing table) and PLAN (now, next, open decisions) templates. Not needed? \`atrium docs off\``,
    // ---- atrium docs 결과(reportLines) ----
    'r.off': ({ why }) => `Docs check: off (${why})`,
    'r.offWhy': ({ dir, file }) => `no BRIEF, ARCH or PLAN in ${dir}/, or off in ${file}`,
    'r.head': ({ dir, priv, source }) => `Docs check: ${dir}/${priv ? ' (separate repository)' : ''}${source ? ', config ' + source : ', default config'}`,
    'r.note': ({ note }) => `  config: ${note}`,
    'r.over': '  over',
    'r.total': 'Total',
    'r.none': 'No violations.',
    'r.some': ({ n }) => `${n} violation(s) (not blocking; the lead session fixes them):`,
    'r.topicNear': ({ file, chars, budget }) => `Near limit (not a violation): ${file} ${fmt(chars)} / ${fmt(budget)} chars (${Math.floor((chars * 100) / budget)}%). A candidate to split into sub-topics before it passes the limit`,
    'r.decisionNomatch': ({ file, n, sample }) => `Decision sources (not a violation): ${n} entr${n === 1 ? 'y' : 'ies'} of decisionSources in ${file} match no tracked file (e.g. ${sample})`,
    // canon-drift: BRIEF 밀림(doc-drift.mjs). 알림은 지휘 세션의 다음 전달 끝, r.drift는 atrium docs 줄
    //   lead-canon: 사람 턴(v.turns)을 더 세고, 확인(atrium docs ack) 뒤면 기준점이 그 확인이다(v.acked). 결정이 0이면 이름 목록이 없다
    'drift.line': (v) => `${BOARD_PREFIX} BRIEF drift: ${v.n} decision(s) and ${v.turns} human turn(s) since ${baseEn(v)} (${v.cards} answered decision card(s), ${v.commits} commit(s) to decision sources)${namesEn(v)}. Rewrite the BRIEF decision rows or point them at the source entry, and drop them from PLAN open decisions. Nothing for BRIEF? atrium docs ack --note "<why>" (details: atrium docs)`,
    'r.drift': (v) => `BRIEF drift (not a violation): ${v.n} decision(s) and ${v.turns} human turn(s) since ${baseEn(v)} (${v.cards} card(s), ${v.commits} source commit(s))${namesEn(v)}. Rewrite the BRIEF decision rows or point them at the source entry (nothing for BRIEF: atrium docs ack)`,
    // lead-canon: 지휘 세션이 스스로 알게(첫 사람 턴의 hook 문맥·판 입력창 글 끝). others = 같은 워크스페이스의 다른 지휘 세션 이름들
    'lead.intro': ({ ws, others, docs }) => `${BOARD_PREFIX} You are the lead session of this workspace (${ws}): no work parent, you work with the person directly${othersEn(others)}. Whatever you settle with the person, wherever (a planning skill, the board, chat), write it into the .atrium/ canon (BRIEF, PLAN, topics) in that turn. If a tool records decisions in files, list those files in .atrium/docs.json decisionSources.${docs ? '' : ' There is no canon yet: atrium docs init.'}`,
    // lead-canon: 위임 순간 명령 결과(atrium child, 새 일이 되는 atrium prompt·wake --prompt)
    'delegate.start': `${BOARD_PREFIX} Canon: there are no .atrium/ docs. Before you delegate, write what you settled with the person (goal, scope, decisions) into BRIEF and PLAN after \`atrium docs init\` (not needed? \`atrium docs off\`).`,
    'delegate.drift': (v) => `${BOARD_PREFIX} Canon: ${v.turns} human turn(s) and ${v.n} decision(s) since ${baseEn(v)}${namesEn(v)}. Write what you settled with the person before and after this delegation into BRIEF. Nothing to write? atrium docs ack --note "<why>".`,
    'r.localOnly': ({ n }) => `Local-only evidence (not a violation): ${n} pointer(s) in topic docs point to git-ignored paths that a public clone cannot open`,
    // ---- atrium docs init ----
    'init.badOnly': ({ bad }) => `--only takes brief, arch or plan (comma-separated): ${bad || 'empty'}`,
    'init.dirIgnored': ({ dir }) => `Docs live in .atrium/; "${dir}" is not followed.`,
    'init.noRoot': 'The workspace folder does not exist.',
    'init.badConfig': ({ file, error }) => `Could not read ${file}, so it was left unchanged: ${error}`,
    'init.done': ({ dir, tpl, created, skipped }) => `Docs started (${dir === '.' ? 'root' : dir + '/'}, ${tpl} templates): created ${created || 'none'}; skipped (already there, not overwritten) ${skipped || 'none'}.`,
    'init.config': ({ file }) => `Wrote budgets to ${file} and turned the check on (details: atrium docs; turn off: atrium docs off).`,
    'init.nextHead': 'Next steps:',
    'init.next1': 'Write the purpose, principles and confirmed facts in .atrium/BRIEF.md and the structure in .atrium/ARCH.md; per-topic details go in .atrium/topics/<topic>.md, listed in the ARCH routing table (CLAUDE.md stays yours)',
    'init.next2': 'Milestones and next tasks go into PLAN under Now / Next / Open decisions (or into an atrium plan lane)',
    'init.next3': 'Work results (research, audits, measurements, handovers) are not committed as docs; attach them with atrium done ok "<report>" --record <file>',
    // ---- doc-watch(atrium docs 동사, 판 API) ----
    'w.lead': 'You are the lead session of this workspace: fix the wrong sentences (after that code is merged).',
    'w.notLead': 'You are not the lead session: do not edit the docs; write the sentences to change in your done report.',
    'w.noWorkspace': "The board does not know this session's workspace.",
    'w.remoteUnmapped': ({ ws, local }) => `The workspace ${ws} is a folder on a remote machine and the board cannot read its .atrium/ from this PC (${local ? `the mapped folder ${local} is not there` : 'no path mapping'}). Map the folder in Settings › Remote machines › Path mappings, or check .atrium/ in the remote checkout directly.`, // k15
    'w.badWord': ({ action }) => `Unknown docs word: ${action}. atrium docs [init|on|off|ack]`,
    // lead-canon: atrium docs ack(지휘 세션이 "봤고 BRIEF감 없음")
    'w.ackLeadOnly': 'Only the lead session acknowledges BRIEF drift (atrium docs ack).',
    'w.ack': ({ n, turns, note }) => `Acknowledged: the drift count starts again from now (${n} decision(s) and ${turns} human turn(s) were pending${note ? '; why: ' + note : ''}). A BRIEF commit also restarts it.`,
    'w.ackNone': 'There is no BRIEF commit to count from, so there is nothing to acknowledge.',
    'w.leadOnly': 'Only the lead session can init, turn on or turn off the docs. Workers do not edit the docs; they write the sentences to change in their done report.',
    'w.off': ({ file }) => `Docs check turned off (${file} off). To turn it back on: atrium docs on`,
    'w.on': ({ file, dir, present }) => `Docs check turned on (${file}, docs folder ${dir}/).${present ? '' : ' There is no BRIEF, ARCH or PLAN yet: create the templates with atrium docs init.'}`,
    'w.dirIgnored': ({ dir }) => `Docs live in .atrium/; --dir ${dir} is not followed.`,
    'w.localOnly': 'Turning the docs check on or off is done from the board on this PC (board API token).',
    'w.unknownWorkspace': 'Unknown workspace.',
  },
  ko: {
    'p.budget': ({ shown, chars, budget }) => `${shown}: ${fmt(chars)}자, 예산 ${fmt(budget)}자(${fmt(chars - budget)}자 넘음)`,
    'p.budget.short': ({ name, chars, budget }) => `${name} ${fmt(chars)}자 > ${fmt(budget)}`,
    'p.total': ({ chars, budget }) => `살아 있는 문서 합계 ${fmt(chars)}자, 예산 ${fmt(budget)}자. 옮기지 말고 줄인다`,
    'p.total.short': ({ chars, budget }) => `합계 ${fmt(chars)}자 > ${fmt(budget)}`,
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
    'note.dirMoved': ({ file, dir }) => `문서 자리는 .atrium/이다: ${file}의 dir "${dir}"는 따르지 않는다(그 키를 지우고 문서를 .atrium/으로 옮긴다)`,
    'p.topicBudget': ({ shown, chars, budget }) => `${shown}: ${fmt(chars)}자, 주제 문서 상한 ${fmt(budget)}자. 사실을 지우지 말고 하위 주제 두 파일로 나눠 ARCH.md 주제 라우팅 표에 올린다`,
    'p.topicBudget.short': ({ name, chars, budget }) => `주제 ${name} ${fmt(chars)}자 > ${fmt(budget)}`,
    'p.topicShape': ({ shown, miss, heads }) => `${shown}: 주제 문서 꼴이 아니다(${[...list(miss).map((m) => TOPIC_MISS_KO[m] || m), ...(heads ? ['절: ' + (list(heads).length ? list(heads).join(' · ') : '없음')] : [])].join('; ')}). 1행 "# <제목>", 다음 줄 "관할: <항목>"(경로·글로브는 백틱, 백틱 없는 항목은 주제어), 절은 ## 지금 기준 · ## 불변식과 함정 · ## 원문 입구 셋(영어 판은 Scope:와 영어 세 절)`,
    'p.topicShape.short': ({ name }) => `주제 ${name} 꼴 밖`,
    'p.orphanTopic': ({ shown }) => `${shown}가 ARCH.md(주제 라우팅 표)에 링크되어 있지 않다. 표에 행(링크)을 더하거나 필요 없으면 지운다`,
    'p.orphanTopic.short': ({ name }) => `주제 ${name} 라우팅 표 밖`,
    'p.stalePointer': ({ shown, n, sample, why, line }) => `${shown}: 깨진 근거 포인터 ${n}개(예: ${line}행 \`${sample}\`: ${STALE_KO[why] || why}). 지금 자리를 가리키거나 know.json 선언을 따른다`,
    'p.stalePointer.short': ({ name, n }) => `주제 ${name} 깨진 포인터 ${n}개`,
    'p.lostEvidence': ({ shown, n, sample }) => `${shown}: HEAD에 있던 근거 포인터 ${n}개가 .atrium/know.json 선언(superseded·retired) 없이 사라졌다(예: \`${sample}\`). 되살리거나 선언한다`,
    'p.lostEvidence.short': ({ name, n }) => `주제 ${name} 포인터 ${n}개 사라짐`,
    'p.uncoveredPaths': ({ n, total, sample, bare }) => `소스 파일 ${total}개 중 ${n}개가 어느 주제 정본의 관할에도 없다(예: ${[].concat(sample || []).join(', ')}). 주제의 관할: 줄이나 ARCH 주제 라우팅 표에 더한다(.atrium/docs.json coverage.dirs로 볼 폴더를 좁힌다)${bare ? `. 그중 ${bare.m}개는 백틱 없는 관할 항목(예: ${bare.item})에 맞는다: 백틱이 없어 주제어로 읽혔다(백틱으로 감싼다)` : ''}`,
    'p.uncoveredPaths.short': ({ n }) => `관할 밖 소스 ${n}개`,
    'p.bareScopePath': ({ n, item, shown }) => `관할에 백틱 없는 경로 항목 ${n}개(예: ${shown}의 ${item}). 백틱 없는 항목은 주제어로 읽혀 경로 관할이 되지 않는다. 경로·글로브는 백틱으로 감싼다`,
    'p.bareScopePath.short': ({ n }) => `관할 백틱 없는 경로 ${n}개`,
    'p.decisionSources': ({ file }) => `${file}: decisionSources는 저장소 상대 경로·글로브 목록이어야 한다. 고칠 때까지 쓰지 않는다`,
    'p.decisionSources.short': () => 'docs.json decisionSources 꼴 밖',
    'p.badKnowJson': ({ file, err }) => `${file}이 JSON으로 읽히지 않는다(${err}). 고칠 때까지 걷어냄·대체됨 선언이 모두 꺼진다`,
    'p.badKnowJson.short': ({ file }) => `${file} 깨짐`,
    'p.knowEntryDropped': ({ file, n, sample, why }) => `${file}: 꼴이 틀려 버려진 선언 ${n}개(예: ${sample}: ${DROP_KO[why] || why}). 고치거나 지운다`,
    'p.knowEntryDropped.short': ({ n }) => `know.json 버려진 선언 ${n}개`,
    'p.nowPointerPrivate': ({ file, n, sample, ptr }) => `${file}: git이 무시하는 경로를 가리키는 nowPointer ${n}개. 다른 클론에서는 열리지 않는다(예: ${sample}: \`${ptr}\`). 공개 정본 문장이나 BRIEF 행 제목을 가리킨다`,
    'p.nowPointerPrivate.short': ({ n }) => `know.json 비공개 nowPointer ${n}개`,
    'p.nowPointerStale': ({ file, n, sample, ptr, why }) => `${file}: 깨진 nowPointer ${n}개(예: ${sample}: \`${ptr}\`: ${STALE_KO[why] || why}). 지금 문장이 있는 자리를 가리킨다`,
    'p.nowPointerStale.short': ({ n }) => `know.json 깨진 nowPointer ${n}개`,
    'warn.line': ({ head, more }) => `${BOARD_PREFIX} 문서 점검(막지 않는다): ${head}${more}. 자세히: atrium docs`,
    'warn.more': ({ n }) => ` 외 ${n}개`,
    'warn.shapeTail': '. 일 결과면 `.atrium/records/`로(atrium done --record)',
    'rule.fixWhen': '문서는 그것을 바꾼 코드가 합쳐진 뒤 지휘 세션이 고친다',
    'rule.doneLine': `${BOARD_PREFIX} 문서: 이 보고가 ARCH·PLAN·주제 정본과 다르면 틀린 문장을 고친다(덧붙이지 않고 다시 쓴다, 코드가 합쳐진 뒤).`,
    'rule.all': ({ d, fixWhen }) => `${BOARD_PREFIX} 문서 규칙(${d || '뿌리'}): 문서는 내용의 지금 상태만 담고, 다시 쓰고 덧붙이지 않는다. `
      + `${d}BRIEF.md = 왜·무엇·정한 것(정한 것 표 행 500자 이하, 바뀌면 그 행을 다시 쓴다), `
      + `${d}ARCH.md = 지금의 구조와 주제 라우팅 표만(조율 값 없음), `
      + `${d}topics/<주제>.md = 주제 하나의 정본(관할 줄: 경로·글로브는 백틱으로 감싼다, 백틱 없는 항목은 주제어. 지금 기준·불변식과 함정·원문 입구, 파일당 8,000자), `
      + `${d}PLAN.md = 지금 / 다음 / 열린 결정만(정해지면 BRIEF 행, 끝난 일은 지운다). `
      + '작업 기록은 보드(일, done 보고)에 있고 문서가 아니다. 고치는 것은 지휘 세션(너)이고 워커는 바꿀 사실과 근거만 보고한다. '
      + `${fixWhen}: 문장 단위로 고치고, 빼는 측정값·함정·까닭은 원문(기록·코드 주석·done 보고)에 있어야 한다(없으면 먼저 기록으로 남긴다). `
      + `결정이 바뀌면 BRIEF 행과 함께 ${d}know.json에 superseded를, 기능을 걷으면 retired를 선언한다. `
      + '주제 정본이 8,000자에 가까우면 사실을 지우지 않고 하위 주제 둘로 나눠 ARCH 라우팅 표에 올린다. '
      + '사람 말을 워커에게 옮길 때는 원문을 "사람 원문"으로 그대로 붙이고 네 해석은 "리드 해석"으로 따로 적는다. '
      + '워커의 바뀐 동작 대조표에서 근거가 사람 원문이 아닌 줄이 기능을 없애거나 입력·기본값을 바꾸거나 BRIEF와 다르면 진행 전에 `atrium ask`로 사람에게 묻는다. '
      + '이 보고가 ARCH·PLAN·주제 정본과 다르면 틀린 문장을 고친다.',
    'rule.workerCanon': ({ topics }) => `이 일의 경로를 관할하는 정본은 ${[].concat(topics).map((x) => `\`${x}\``).join(', ')}이다. \`atrium know --for\` 없이 먼저 읽고, 거기 없는 세부 경위만 \`atrium know\`로 찾는다. `,
    'rule.workerTail': ({ dir, canon, hasTopics = true }) => { const d = dir === '.' ? '' : dir + '/'; return (canon || (hasTopics ? `시작할 때 ${d}ARCH.md 주제 라우팅 표나 \`atrium know --for <경로|주제어>\`로 관련 ${d}topics/*.md를 먼저 읽고, 거기 없는 세부 경위만 \`atrium know\`로 찾는다. ` : ''))
      + `워크트리면 정본(${d || '뿌리 '}*.md·topics/)은 이 체크아웃에, 런타임 폴더(records·briefs·progress·merge·private)는 주 체크아웃의 .atrium/에 있다. `
      + `문서(${dir === '.' ? 'BRIEF·ARCH·PLAN' : d})는 고치지 않고 바꿀 사실과 근거를 done 보고(긴 것은 --record)에 적는다. 이 변경으로 틀려진 기존 정본 문장은 그대로 옮겨 적는다(없으면 없다고). `
      + (hasTopics
        ? '화면·조작·기능 제거가 걸린 일이면 만들기 전에 이해한 것과 바뀔 동작을 부모에게 보내고, done 보고에 바뀐 동작 대조표(동작·전·후·근거)를 붙이고, 그 영역의 옛 버그를 `atrium know`로 찾아 불변식 시험으로 고정한다.'
        : '화면·조작·기능 제거가 걸린 일이면 만들기 전에 이해한 것과 바뀔 동작을 부모에게 보내고, done 보고에 바뀐 동작 대조표(동작·전·후·근거)를 붙이고, 그 영역의 옛 버그를 불변식 시험으로 고정한다.'); },
    'start.line': `${BOARD_PREFIX} 이 저장소의 .atrium/에는 살아 있는 문서가 없다. \`atrium docs init\`으로 .atrium/ 아래 BRIEF(왜·무엇·정한 것)·ARCH(지금 구조와 주제 라우팅 표)·PLAN(지금·다음·열린 결정) 틀을 만든다(필요 없으면 \`atrium docs off\`).`,
    'r.off': ({ why }) => `문서 점검: 꺼짐(${why})`,
    'r.offWhy': ({ dir, file }) => `${dir}/에 BRIEF·ARCH·PLAN이 없거나 ${file}의 off`,
    'r.head': ({ dir, priv, source }) => `문서 점검: ${dir}/${priv ? '(따로 받은 저장소)' : ''}${source ? ', 설정 ' + source : ', 기본 설정'}`,
    'r.note': ({ note }) => `  설정: ${note}`,
    'r.over': '  넘음',
    'r.total': '합계',
    'r.none': '어긴 것 없음.',
    'r.some': ({ n }) => `어긴 것 ${n}개(막지 않는다. 지휘 세션이 고친다):`,
    'r.topicNear': ({ file, chars, budget }) => `상한 가까움(어긴 것 아님): ${file} ${fmt(chars)} / ${fmt(budget)}자(${Math.floor((chars * 100) / budget)}%). 상한을 넘기 전에 하위 주제로 나눌 후보`,
    'r.decisionNomatch': ({ file, n, sample }) => `결정 원천(어긴 것 아님): ${file} decisionSources의 ${n}개 항목이 추적 파일에 맞지 않는다(예: ${sample})`,
    'drift.line': (v) => `${BOARD_PREFIX} BRIEF 밀림: ${baseKo(v)} 뒤 결정 ${v.n}개(답한 결정 카드 ${v.cards}, 결정 원천 커밋 ${v.commits})·사람 턴 ${v.turns}${namesKo(v)}. BRIEF 정한 것 행을 고치거나 그 원천 항목을 가리키고, PLAN 열린 결정에서 지운다. BRIEF감이 없으면 atrium docs ack --note "<까닭>"(자세히: atrium docs)`,
    'r.drift': (v) => `BRIEF 밀림(어긴 것 아님): ${baseKo(v)} 뒤 결정 ${v.n}개(카드 ${v.cards}, 결정 원천 커밋 ${v.commits})·사람 턴 ${v.turns}${namesKo(v)}. BRIEF 정한 것 행을 고치거나 그 원천 항목을 가리킨다(BRIEF감이 없으면 atrium docs ack)`,
    'lead.intro': ({ ws, others, docs }) => `${BOARD_PREFIX} 너는 이 워크스페이스(${ws})의 지휘 세션이다(일 상위 없음, 사람과 직접 일한다)${othersKo(others)}. 사람과 정한 것은 어디서 정했든(계획 스킬·보드·대화) 그 턴에 .atrium/ 정본(BRIEF·PLAN·topics)에 적는다. 결정을 파일로 남기는 도구를 쓰면 그 파일을 .atrium/docs.json decisionSources에 적는다.${docs ? '' : ' 정본이 아직 없다: atrium docs init.'}`,
    'delegate.start': `${BOARD_PREFIX} 정본: .atrium/ 문서가 없다. 맡기기 전에 사람과 정한 것(목표·범위·결정)을 \`atrium docs init\` 뒤 BRIEF·PLAN에 적는다(필요 없으면 \`atrium docs off\`).`,
    'delegate.drift': (v) => `${BOARD_PREFIX} 정본: ${baseKo(v)} 뒤 사람 턴 ${v.turns}·결정 ${v.n}개${namesKo(v)}가 쌓였다. 맡기기 전·후에 사람과 정한 것을 BRIEF에 적는다. 적을 것이 없으면 atrium docs ack --note "<까닭>".`,
    'r.localOnly': ({ n }) => `로컬 전용 근거(어긴 것 아님): 주제 문서의 근거 포인터 ${n}개가 git이 무시하는 경로를 가리켜 공개 클론에서는 열리지 않는다`,
    'init.badOnly': ({ bad }) => `--only는 brief, arch, plan 가운데서 고른다(쉼표로): ${bad || '빈 값'}`,
    'init.dirIgnored': ({ dir }) => `문서 자리는 .atrium/이다: "${dir}"는 따르지 않는다.`,
    'init.noRoot': '워크스페이스 폴더가 없다.',
    'init.badConfig': ({ file, error }) => `${file}을 읽지 못해 고치지 않는다: ${error}`,
    'init.done': ({ dir, tpl, created, skipped }) => `문서 시작(${dir === '.' ? '뿌리' : dir + '/'}, ${tpl} 틀): 만든 파일 ${created || '없음'}, 건너뛴 파일(이미 있음, 덮지 않음) ${skipped || '없음'}.`,
    'init.config': ({ file }) => `${file}에 예산을 적고 점검을 켰다(자세히: atrium docs, 끄기: atrium docs off).`,
    'init.nextHead': '다음 할 일:',
    'init.next1': '목적·원칙·확인된 사실은 .atrium/BRIEF.md에, 구조는 .atrium/ARCH.md에 적고, 주제별 세부는 .atrium/topics/<주제>.md에 두어 ARCH 라우팅 표에 올린다(CLAUDE.md는 사용자 것)',
    'init.next2': '마일스톤과 다음 할 일은 PLAN의 지금 / 다음 / 열린 결정으로(또는 atrium plan 레인으로)',
    'init.next3': '일의 결과(조사·감사·측정·인계)는 문서로 커밋하지 않고 atrium done ok "<보고>" --record <파일>로 붙인다',
    'w.lead': '너는 이 워크스페이스의 지휘 세션이다: 틀린 문장을 고친다(그 코드가 합쳐진 뒤).',
    'w.notLead': '너는 지휘 세션이 아니다: 문서는 고치지 않고 바꿀 문장을 done 보고에 적는다.',
    'w.noWorkspace': '이 세션의 워크스페이스를 모른다.',
    'w.remoteUnmapped': ({ ws, local }) => `워크스페이스 ${ws}는 원격 기계 폴더라 판이 이 PC에서 그 .atrium/을 읽지 못한다(${local ? `대응한 폴더 ${local}이 없다` : '경로 대응 없음'}). 설정 › 원격 기계 › 경로 대응에서 폴더를 잇거나, 원격 체크아웃의 .atrium/을 직접 본다.`, // k15
    'w.badWord': ({ action }) => `알 수 없는 docs 낱말: ${action}. atrium docs [init|on|off|ack]`,
    'w.ackLeadOnly': 'BRIEF 밀림 확인(atrium docs ack)은 지휘 세션만 한다.',
    'w.ack': ({ n, turns, note }) => `확인했다: 밀림을 지금부터 다시 센다(그새 결정 ${n}개·사람 턴 ${turns}${note ? ', 까닭: ' + note : ''}). BRIEF를 커밋해도 다시 센다.`,
    'w.ackNone': 'BRIEF 커밋이 없어 셀 기준점이 없다: 확인할 것이 없다.',
    'w.leadOnly': '문서 시작·켜기·끄기는 지휘 세션만 한다. 워커는 문서를 고치지 않고 바꿀 문장을 done 보고에 적는다.',
    'w.off': ({ file }) => `문서 점검을 껐다(${file} off). 다시 켜기: atrium docs on`,
    'w.on': ({ file, dir, present }) => `문서 점검을 켰다(${file}, 문서 자리 ${dir}/).${present ? '' : ' 아직 BRIEF·ARCH·PLAN이 없다: atrium docs init으로 틀을 만든다.'}`,
    'w.dirIgnored': ({ dir }) => `문서 자리는 .atrium/이다: --dir ${dir}는 따르지 않는다.`,
    'w.localOnly': '문서 점검 켜기·끄기는 이 PC의 보드에서 한다(판 API 토큰).',
    'w.unknownWorkspace': '워크스페이스를 모른다.',
  },
};
