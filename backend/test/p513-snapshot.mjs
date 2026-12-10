// P513: 레인 영역 글 스냅샷(C1 불변식). 고치기 전 커밋에서 뽑은 ko 묶음(fixtures/p513-ko-before.json)과 지금 ko 출력을 견준다(머리만 [Atrium]).
// 고치기 전 코드는 lang 인자를 모르고 무시한다. 고친 코드는 lang으로 언어를 고른다.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as WU from '../src/work-units.mjs';
import * as LD from '../src/lane-drive.mjs';
import * as PN from '../src/plan-notify.mjs';
import * as PL from '../src/plan.mjs';
import * as PC from '../src/plan-cli.mjs';
import * as LG from '../src/lane-guide.mjs';

const NOW = 1_800_000_000_000;
const tryMsg = (fn) => { try { fn(); return '(no error)'; } catch (e) { return String(e && e.message) + (e && Array.isArray(e.problems) ? '\n  ' + e.problems.join('\n  ') : ''); } };
const lines = (a) => (Array.isArray(a) ? a.join('\n') : String(a));

function sampleDoc() {
  const ctx = { now: NOW, actor: { by: 'lead', via: 'agent', sessionId: 's1' }, lane: {}, lang: 'ko', logLang: 'ko' };
  const ops = [
    { op: 'goal', text: '검색 결과가 1초 안에 뜬다' },
    { op: 'metric', name: '응답 시간', target: '1', now: '3', unit: '초' },
    { op: 'ms', code: 'M1', title: '첫 단계', purpose: '바탕을 만든다', doneWhen: '시험이 통과한다' },
    { op: 'ms', code: 'M2', title: '둘째 단계' },
    { op: 'itemAdd', ms: 'M1', text: '색인 만들기', who: 'head', note: '메모 하나' },
    { op: 'itemAdd', ms: 'M1', text: '화면 보기', who: 'user' },
    { op: 'itemAdd', ms: 'M2', text: '다듬기' },
    { op: 'check', ids: ['M1.1'] },
    { op: 'crit', code: 'M1', text: '검색이 빠르다', check: '시험으로 잰다' },
    { op: 'crit', code: 'M1', text: '사람이 본다', check: '화면을 본다', who: 'user' },
  ];
  return PL.applyPlanOps(PL.emptyPlan(), ops, ctx);
}

export function snapshot(lang = 'ko') {
  const out = {};
  const en = lang === 'en'; // 넣는 글(사람·에이전트가 쓴 글)도 그 언어로
  const lane1 = en ? 'collect' : '수집';
  // ---------- 일 머리·done ----------
  out['unitHeader.plain'] = WU.unitHeader({ parent: 'lead', unitId: 'u123', lang });
  out['unitHeader.codex.lane'] = WU.unitHeader({ parent: 'lead', unitId: 'u123', kind: 'codex', lane: en ? '(lane item M1.2)' : '(레인 항목 M1.2)', docs: 'DOCS', merge: 'MERGE', lang }); // 병합 봇을 걷어 fix(merge_fix) 인자가 없다
  out['doneNotice'] = WU.doneNotice({ child: 'w1', unitId: 'u123', result: 'ok', text: en ? 'report' : '보고 글', spec: en ? 'task\nsecond line' : '할 일\n둘째 줄', extra: [en ? 'last line' : '끝 줄'], lang });
  out['checkAgentText.default'] = tryMsg(() => WU.checkAgentText('[Atrium] x', undefined, lang));
  out['checkAgentText.what'] = tryMsg(() => WU.checkAgentText('[Atrium 보드] x', '첫 요청', lang));
  out['FALLBACK_MARK'] = WU.FALLBACK_MARKS ? WU.FALLBACK_MARKS[lang] : WU.FALLBACK_MARK;
  out['PS_DONE_TAIL'] = WU.psDoneTail ? WU.psDoneTail(lang) : WU.PS_DONE_TAIL;
  // ---------- 깨우기·[목표] ----------
  const focus = { code: 'M1', done: 1, total: 3 };
  out['driveLine.mixed'] = LD.driveLine({ name: '수집', human: ['M1.1 체크'], work: ['M1.2 @w1 병합됨'], focus, lang });
  out['driveLine.empty'] = LD.driveLine({ name: lane1, lang });
  out['wakeText.progress'] = LD.wakeText([{ no: 1, name: lane1, why: 'progress', bits: en ? ['M1.1 checked(user)', 'M1.2 @w1 merged'] : ['M1.1 체크(사용자)', 'M1.2 @w1 병합됨'], open: 2, focus, pick: false, unready: 2 }], { unanswered: 1, lang });
  out['wakeText.both'] = LD.wakeText([
    { no: 1, name: lane1, why: 'progress', bits: ['x'], open: 2, focus, pick: true },
    { no: 2, name: en ? 'pay' : '결제', why: 'nudge', items: ['M2.1', 'M2.2', 'M2.3', 'M2.4', 'M2.5', 'M2.6', 'M2.7'], focusDone: false, open: 7, focus: null, pick: true },
    { no: 3, name: en ? 'three' : '셋', why: 'nudge', items: [], focusDone: true, open: 0, focus, pick: true },
  ], { lang });
  out['wakeText.nudge'] = LD.wakeText([{ no: 2, name: en ? 'pay' : '결제', why: 'nudge', items: ['M2.1'], focusDone: false, open: 1, focus: null, pick: false }], { lang });
  // 병합 봇을 걷어 held(merger가 붙잡은 병합) 문장이 없다
  out['laneCardText.ko'] = ['orphan', 'cap', 'no_progress'].map((why) => LD.laneCardText({ no: 1, name: '수집', why, open: 2, owner: 'lead', cap: 8, idleMin: 12 }, 'ko')).join('\n');
  out['noteLine'] = PN.noteLine({ name: '수집', bits: ['M1.1 체크', 'M1.1 체크', 'M1.2 더함(head)'], focus, lang });
  out['noteLine.empty'] = PN.noteLine({ name: lane1, bits: [], focus: null, lang });
  // ---------- 레인 안내 ----------
  out['LANE_GUIDE_HINT'] = LG.laneGuideHint ? LG.laneGuideHint(lang) : LG.LANE_GUIDE_HINT;
  out['PC.LANE_GUIDE_HINT'] = PC.laneGuideHint ? PC.laneGuideHint(lang) : PC.LANE_GUIDE_HINT;
  const gfile = (n) => fs.readFileSync(fileURLToPath(new URL('../src/' + n, import.meta.url)), 'utf8').replace(/\r\n/g, '\n'); // 체크아웃 줄끝(autocrlf)과 상관없이
  out['lane-guide'] = lang === 'ko' && fs.existsSync(fileURLToPath(new URL('../src/lane-guide.ko.md', import.meta.url))) ? gfile('lane-guide.ko.md') : lang === 'en' ? gfile('lane-guide.md') : gfile('lane-guide.md');
  // ---------- plan.mjs: 기록 줄·오류·md ----------
  const { doc, log } = sampleDoc();
  out['plan.log.sample'] = log.map((l) => l.op + ' ' + l.summary).join('\n');
  const ctxA = { now: NOW, actor: { by: 'lead', via: 'agent', sessionId: 's1' }, lane: { owner: 's1', ownerName: 'lead', makers: () => new Set(['s2']), linked: () => false, unitLinked: () => false }, lang, logLang: lang };
  const ctxH = { now: NOW, actor: { by: 'user', via: 'pc' }, lane: ctxA.lane, lang, logLang: lang };
  const ctxM = { ...ctxA, actor: { by: 'w2', via: 'agent', sessionId: 's2' } };
  const okLog = (ops, ctx = ctxA) => { try { return PL.applyPlanOps(doc, ops, ctx).log.map((l) => l.op + ' ' + l.summary).join('\n'); } catch (e) { return 'ERR ' + e.message; } };
  const errOf = (ops, ctx = ctxA) => tryMsg(() => PL.applyPlanOps(doc, ops, ctx));
  out['plan.ops.log'] = [
    okLog([{ op: 'goal', text: null }]), okLog([{ op: 'metricNow', metric: '응답 시간', now: '2' }]), okLog([{ op: 'metric', name: '응답 시간', rename: '지연' }]), okLog([{ op: 'metricRm', metric: '응답 시간' }]),
    okLog([{ op: 'ms', code: 'M3', title: '셋' }]), okLog([{ op: 'ms', code: 'M2', newCode: 'M9' }]), okLog([{ op: 'ms', code: 'M2', purpose: '목적' }]),
    okLog([{ op: 'msDone', code: 'M2' }]), okLog([{ op: 'msDone', code: 'M1', why: '급하다' }]), okLog([{ op: 'msReopen', code: 'M2' }], ctxA), okLog([{ op: 'msRm', code: 'M2' }]),
    okLog([{ op: 'focus', code: 'M2' }]), okLog([{ op: 'itemEdit', id: 'M1.2', text: '새 글', note: '', who: 'head', move: 'M2' }]), okLog([{ op: 'itemEdit', id: 'M1.2', move: 'M1:0' }]), okLog([{ op: 'itemRm', id: 'M1.2' }]),
    okLog([{ op: 'uncheck', ids: ['M1.1'] }]), okLog([{ op: 'snooze', id: 'M1.2', until: NOW + 1000 }], ctxH), okLog([{ op: 'snooze', id: 'M1.c2', until: null }], ctxH),
    okLog([{ op: 'critEdit', id: 'M1.c1', text: '바뀐 글', check: '새 확인' }]), okLog([{ op: 'critEdit', id: 'M1.c2', who: 'head' }]), okLog([{ op: 'critRm', id: 'M1.c1' }]),
    okLog([{ op: 'pass', id: 'M1.c1', evidence: [{ kind: 'file', ref: 'a/b.md' }], note: '좋다' }]), okLog([{ op: 'fail', id: 'M1.c1', evidence: [{ kind: 'file', ref: 'a/b.md' }] }]), okLog([{ op: 'block', id: 'M1.c1', note: '막혔다' }]),
    okLog([{ op: 'block', id: 'M1.c1', note: '막혔다' }, { op: 'critReopen', id: 'M1.c1' }]),
    okLog([{ op: 'ready', id: 'M1.c2', note: '여기를 본다', evidence: [{ kind: 'file', ref: 'shot.png' }] }]), okLog([{ op: 'ready', id: 'M1.c2', note: 'x' }, { op: 'ready', id: 'M1.c2', undo: true }]),
    okLog([{ op: 'ready', id: 'M1.c2', note: 'x' }, { op: 'critCheck', id: 'M1.c2', ok: true, note: '됐다' }], { ...ctxH }),
    okLog([{ op: 'pass', id: 'M1.c1', evidence: [{ kind: 'file', ref: 'a.md' }] }, { op: 'ready', id: 'M1.c2' }, { op: 'critCheck', id: 'M1.c2', ok: false }], { ...ctxA, actor: ctxH.actor }),
    okLog([{ op: 'itemAdd', ms: 'M1', text: '새것', from: 'M1.1' }]),
  ].join('\n--\n');
  out['plan.ops.err'] = [
    errOf([{ op: 'goal', text: 'x'.repeat(5000) }]), errOf([{ op: 'metric', name: '' }]), errOf([{ op: 'metricNow', metric: '없음', now: '1' }]),
    errOf([{ op: 'ms', code: '' }]), errOf([{ op: 'ms', code: '한글' }]), errOf([{ op: 'ms', code: 'M5' }]), errOf([{ op: 'ms', code: 'M5', title: 'x', newCode: 'M6' }]), errOf([{ op: 'ms', code: 'M1', before: 'M1' }]), errOf([{ op: 'ms', code: 'M1', before: 'M2', after: 'M2' }]), errOf([{ op: 'ms', code: 'M1', newCode: 'M2' }]),
    errOf([{ op: 'msDone', code: 'M1' }]), errOf([{ op: 'msDone', code: 'M1' }], ctxH), errOf([{ op: 'focus', code: 'M7' }]),
    errOf([{ op: 'itemAdd', ms: 'M1', text: 'x', who: 'bob' }]), errOf([{ op: 'itemAdd', ms: 'M1', text: 'x', from: 'zz' }]), errOf([{ op: 'itemEdit', id: 'M1.1' }]), errOf([{ op: 'itemEdit', id: 'M9.9', text: 'x' }]), errOf([{ op: 'check', ids: [] }]),
    errOf([{ op: 'snooze', id: 'M1.2', until: -5 }], ctxH), errOf([{ op: 'snooze', id: 'M1.c2', until: NOW + 5 }]),
    errOf([{ op: 'crit', code: 'M1', text: 'x', check: '' }]), errOf([{ op: 'critEdit', id: 'M1.c1' }]), errOf([{ op: 'critEdit', id: 'M1.c9', text: 'x' }]),
    errOf([{ op: 'pass', id: 'M1.c1' }]), errOf([{ op: 'pass', id: 'M1.c1', evidence: [{ kind: 'file', ref: '/abs.md' }] }]), errOf([{ op: 'pass', id: 'M1.c1', evidence: [{ kind: 'file', ref: 'a/../b' }] }]),
    errOf([{ op: 'pass', id: 'M1.c1', evidence: [{ kind: 'file', ref: '.git/x' }] }]), errOf([{ op: 'pass', id: 'M1.c1', evidence: [{ kind: 'file', ref: '.env' }] }]), errOf([{ op: 'pass', id: 'M1.c1', evidence: [{ kind: 'unit', ref: 'a b' }] }]), errOf([{ op: 'pass', id: 'M1.c1', evidence: [{ kind: 'zz', ref: 'x' }] }]),
    errOf([{ op: 'pass', id: 'M1.c1', evidence: Array.from({ length: 30 }, () => ({ kind: 'file', ref: 'a.md' })) }]),
    errOf([{ op: 'pass', id: 'M1.c2', evidence: [{ kind: 'file', ref: 'a.md' }] }]), errOf([{ op: 'block', id: 'M1.c1' }]), errOf([{ op: 'pass', id: 'M1.c1', evidence: [{ kind: 'file', ref: 'a.md' }] }], ctxM),
    errOf([{ op: 'critCheck', id: 'M1.c2', ok: true }]), errOf([{ op: 'critCheck', id: 'M1.c1', ok: true }], ctxH), errOf([{ op: 'critCheck', id: 'M1.c2' }], ctxH),
    errOf([{ op: 'ready', id: 'M1.c1' }]), errOf([{ op: 'block', id: 'M1.c2', note: 'x' }, { op: 'ready', id: 'M1.c2' }]),
    errOf([{ op: 'nope' }]), errOf([{ op: 'itemAdd', ms: 'M1', text: 'x'.repeat(100), note: 'y'.repeat(50000) }]), errOf([{ op: 'msDone', code: 'M1', why: 'x'.repeat(5000) }]),
  ].join('\n--\n');
  out['plan.md'] = PL.planMarkdown({ ...doc, milestones: doc.milestones.map((m, i) => (i === 0 ? { ...m, closedWhy: { why: null, open: ['M1.c1'] } } : { ...m, state: 'done' })) }, { name: '리포 · 수집', lang });
  out['plan.md.empty'] = PL.planMarkdown(PL.emptyPlan(), { lang });
  out['critLabel'] = [{ who: 'user', state: 'open' }, { who: 'user', state: 'open', ready: {} }, { who: 'head', state: 'fail' }].map((c) => PL.critLabel(c, lang)).join(' | ');
  out['import.problems'] = [
    tryMsg(() => PL.validatePlanDoc('[]', lang)), tryMsg(() => PL.validatePlanDoc({ x: 1 }, lang)),
    tryMsg(() => PL.validatePlanDoc({ version: 9, goal: 5, metrics: [null, {}, { name: 'x'.repeat(200) }], focus: 'Z', milestones: [null, { code: '', items: 'x', criteria: [null, { who: 'z', state: 'q', evidence: 'x' }] }, { code: 'M1', title: 't', state: 'z', items: [null, { who: 'z', done: 5 }], criteria: [{ text: 't', who: 'user', state: 'open', evidence: [{ kind: 'file' }] }] }, { code: 'M1', title: 'u' }] }, lang)),
  ].join('\n--\n');
  // ---------- plan-cli ----------
  out['PLAN_HELP'] = PC.PLAN_HELPS ? PC.PLAN_HELPS[lang] : PC.PLAN_HELP;
  const cliErr = (a) => tryMsg(() => PC.parsePlanArgs(a, lang));
  out['cli.args.err'] = [['--x'], ['--note'], ['zz'], ['new'], ['owner', '1'], ['status', '1'], ['status', '1', 'q'], ['drive'], ['goal'], ['crit'], ['crit', 'M1', 't'], ['pass'], ['block'], ['reopen'], ['ready'], ['metric'], ['ms'], ['ms', 'M1', '--done', '--rm'], ['focus'], ['item'], ['check'], ['import']].map(cliErr).join('\n');
  const owner = { name: 'lead', open: true };
  const sum = PL.planSummary(doc, NOW);
  const work = { 'M1.1': { state: 'merged', to: 'w1', units: [{}, {}], reopened: 1 }, 'M1.2': { state: 'held', to: 'w2', units: [{}] } };
  const x = { no: 1, name: '수집', status: 'active', owner, manager: true, drive: false, stalled: { why: 'cap' }, doc, summary: sum, rev: 7, updatedAt: NOW - 90_000, updatedBy: 'user', all: false, work, reopened: 2, at: NOW,
    otherChanges: [{ summary: 'M1.1 체크', by: 'user', via: 'foryou', at: NOW - 30_000 }, { summary: '목표 바꿈', by: 'w9', manager: false, at: NOW - 7_200_000 }] };
  const ln = (k, v) => { out['cli.' + k] = lines(v); };
  ln('show', PC.showLines(x, lang));
  ln('show.all', PC.showLines({ ...x, all: true, manager: false, stalled: { why: 'no_progress' }, doc: { ...doc, milestones: doc.milestones.map((m, i) => (i === 1 ? { ...m, state: 'done' } : { ...m, closedWhy: { why: '급함', open: ['M1.c1'] }, criteria: m.criteria.map((c, k) => (k === 0 ? { ...c, state: 'pass', by: 'w2', self: true, note: '메모', evidence: [{ kind: 'unit', ref: 'u1' }, { kind: 'file', ref: 'a.md' }], last: { state: 'fail', note: '아니' } } : { ...c, ready: { note: '여기' } })) })) } }, lang));
  ln('show.nofocus', PC.showLines({ ...x, doc: { ...doc, focus: null } }, lang));
  ln('show.empty', PC.showLines({ ...x, doc: PL.emptyPlan() }, lang));
  ln('show.pick', PC.showLines({ pick: true, why: 'WHY', lanes: [{ no: 1, name: 'a', owner: null, status: 'paused', summary: { milestones: [], goal: null } }] }, lang));
  ln('list', PC.listLines({ workspace: 'repo', lanes: [{ no: 1, name: 'a', owner: { name: 'x', open: false }, status: 'done', mine: true, summary: { focus: { code: 'M1', title: 't', done: 1, total: 2, userLeft: 1 }, milestones: [1], goal: 'g' } }, { no: 2, name: 'b', owner: null, status: 'archived', summary: { milestones: [1], goal: null } }] }, lang));
  ln('list.empty', PC.listLines({ workspace: null, lanes: [] }, lang));
  const pl = { no: 1, name: '수집', owner, doc, stalled: { why: 'no_progress' } };
  ln('write', [
    PC.writeLines({ plan: pl }, { action: 'new' }, lang), PC.writeLines({ plan: pl, log: ['관리자 @a → @b'], rev: 3, mine: true, manager: false, lane: { owner: 'b' } }, { action: 'owner' }, lang),
    PC.writeLines({ plan: pl, log: ['상태 active → paused'], rev: 3, manager: false, lane: {} }, { action: 'status' }, lang), PC.writeLines({ plan: pl, drive: true, changed: false }, { action: 'drive' }, lang),
    PC.writeLines({ rev: 4, changed: [{ items: [{ id: 'M1.1', changed: true }, { id: 'M1.2', changed: false }], milestones: [{ code: 'M1', done: 2, total: 2, allChecked: true }] }] }, { ops: [{ op: 'check' }] }, lang),
    PC.writeLines({ rev: 4, changed: [{ items: [{ id: 'M1.2', changed: false }], milestones: [{ code: 'M1', done: 1, total: 2 }] }] }, { ops: [{ op: 'uncheck' }] }, lang),
    PC.writeLines({ rev: 4, changed: [{ id: 'M1.3', who: 'head', ms: 'M1', done: 1, total: 3 }] }, { ops: [{ op: 'itemAdd' }] }, lang),
    PC.writeLines({ rev: 4, changed: [{ code: 'M1', done: 1, total: 3, forced: { open: ['M1.c1'] } }] }, { ops: [{ op: 'msDone' }] }, lang),
    PC.writeLines({ rev: 4, changed: [{ code: 'M1', done: 1, total: 3 }] }, { ops: [{ op: 'msReopen' }] }, lang),
    PC.writeLines({ rev: 4, log: [], changed: [{ renamed: { 'M2.1': 'M9.1' } }] }, { ops: [{ op: 'ms' }] }, lang),
    PC.writeLines({ rev: 4, log: ['마일스톤 더함: M3 셋'], changed: [{ code: 'M3', created: true }], plan: { doc: { focus: 'M3' } } }, { ops: [{ op: 'ms' }] }, lang),
    PC.writeLines({ rev: 4, log: ['x'], changed: [{ id: 'M1.c3', who: 'user' }] }, { ops: [{ op: 'crit' }] }, lang),
    PC.writeLines({ rev: 4, log: ['x'], changed: [{ id: 'M1.c2', changed: true, focus: true }] }, { ops: [{ op: 'ready' }] }, lang),
    PC.writeLines({ rev: 4, log: ['x'], changed: [{ id: 'M1.c2', changed: true, focus: false, ms: 'M2' }] }, { ops: [{ op: 'ready' }] }, lang),
    PC.writeLines({ rev: 4, log: [], changed: [{ id: 'M1.c2', changed: false }] }, { ops: [{ op: 'ready', undo: true }] }, lang),
  ].flat());
  const c = { goal: 1, metrics: 2, milestones: 3, items: 4, user: 1, checked: 2, focus: 'M1' };
  ln('import', [PC.importLines({ dry: true, counts: c, newLane: '새' }, lang), PC.importLines({ dry: true, counts: c, current: { rev: 2, milestones: 1, items: 2 } }, lang), PC.importLines({ dry: true, counts: { ...c, focus: null } }, lang),
    PC.importLines({ counts: c, created: true, plan: { no: 4, name: '새' }, rev: 1 }, lang), PC.importLines({ counts: c, replaced: true, rev: 9, manager: false, lane: {} }, lang)].flat());
  ln('log', PC.logLines({ rows: [{ at: NOW - 5000, by: 'user', via: 'remote', summary: 'M1.1 체크', rev: 3 }, { at: NOW - 400_000, by: 'w1', via: 'agent', manager: false, summary: '목표 바꿈', rev: 4 }, { at: NOW - 90_000_000, by: 'w1', via: 'zz', summary: 's', rev: 5 }] }, NOW, lang));
  ln('log.empty', PC.logLines({ rows: [] }, NOW, lang));
  ln('me', PC.meLines([{ no: 1, name: 'a', status: 'paused', focus: 'M1', title: 't', done: 1, total: 2, userLeft: 1 }, { no: 2, name: 'b', status: 'active', focus: null }], lang));
  ln('workText', PC.workText({ to: 'w1', state: 'merged', units: [1, 2], reopened: 1 }, lang));
  return out;
}
// 고치기 전 ko 묶음을 고친 뒤의 꼴로: 판 알림 머리만 [Atrium]
export const headSame = (s) => String(s).replaceAll('[Atrium 보드]', '[Atrium]').replace(/\r\n/g, '\n'); // 줄끝은 체크아웃 설정(autocrlf)에 따른다

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1] && process.argv[2] === '--write') {
  const f = fileURLToPath(new URL('./fixtures/p513-ko-before.json', import.meta.url));
  fs.writeFileSync(f, JSON.stringify(snapshot('ko'), null, 1) + '\n');
  console.log('wrote', f);
}
