import { textOf } from './text-error.mjs'; // P423: 거절 글(texts/board-cli.mjs)
import { briefText } from './texts/brief.mjs'; // P418: 자체 오케스트레이션 안내문은 언어별 사전(texts/brief.mjs orch*). 끝 줄에 P364 작업 지식 찾기 한 줄
// P296: 자체 오케스트레이션 하네스(안에서 DAG·팀·하위 에이전트를 스스로 돌리는 무거운 하네스)를 판이 받친다. 순수 함수와 표.
// - 두 축이 세션의 실제 권한을 정한다.
//   (a) 오케스트레이션 성질은 런처의 것이다(종류가 아니다: 무거운 플러그인이 보통 claude 위에 얹힐 수 있다). 런처 칸 orchestrates,
//       없으면 종류의 기본(ORCH_DEFAULTS, 예: hermes는 true). 켜지면 atrium child·child-kill·relate·child-wait가 없다(안의 일은 하네스가 나눈다).
//   (b) 소통 범위는 판의 관계: 하위면 부모하고만 말한다(부모에게 prompt, done, item, 읽기 전용 me·usage). 독립(사람과 직접 일함·동료)이면
//       ask·todo도 되고 child는 여전히 없다.
// - 제한은 오케스트레이션 세션에만 건다. 보통 세션은 지금 그대로(allowed null = 모두).
// - 백엔드(branch.mjs)가 /branch/* 앞에서 막고(not_permitted), help·안내문은 허용 동사만 보인다.
// - 입력은 대기열만(스티어링 없음, delivery.mjs steerBlock 'orchestrates'). P383: OmO(omo)는 예외로 스티어링을 받는다(STEER_ORCH_KINDS). 보고는 atrium done, 하네스가 atrium을 못 돌리면
//   런처 칸 reportFallback 'last_answer'로 판이 턴 끝 마지막 답을 그 일의 보고로 닫는다(work-units.mjs).
// - 잠재우기: 안의 에이전트는 화면이 조용해도 돈다. 바쁨 신호(busy: proctree·cpu·{ files })를 sleep.mjs가 보고 바쁘면 재우지 않는다.

// 종류의 기본값(런처 칸이 없을 때). 하네스 어댑터를 붙이면(P297 Hermes) 이 표에 그 종류를 둔다
// P297 측정(Hermes 0.23 + OMH): 안의 일(에이전트 고리, 모델 호출, 도구, delegate_task)은 패널 나무 밖 프로필 공유 gateway 데몬에서 돈다.
//   그래서 proctree·cpu는 아무것도 보지 못한다.
// P298: Hermes는 상태 파일의 고친 때 대신 그 세션만 보는 읽개(hermes.mjs hermesBusyOf: state.db의 도는 하위 에이전트·턴 임대)를 쓴다(공용 파일의 고친 때는 사람이 따로 쓰는 Hermes도 바쁨으로 보였다).
//   보고는 atrium done(세션별 감싸개로 닿는다)이 먼저이고, done 없이 턴이 끝나면 마지막 답으로 닫는다(reportFallback, 하위가 도는 동안은 기다린다)
// P329: omo(OmO)도 안에서 하위 에이전트(task 도구의 분류별 에이전트, ulw·DAG)를 스스로 돌린다. 하위 에이전트는 omo 프로세스 안(in-process)에서 돌고
//   셸 도구는 omo 프로세스 나무에 붙으므로 기본 바쁨 신호(proctree·cpu)가 닿는다. 보고는 atrium done(판 env가 셸 도구까지 간다)이 먼저, 없으면 마지막 답
export const ORCH_DEFAULTS = { hermes: { orchestrates: true, reportFallback: 'last_answer', busy: [{ reader: 'hermes' }] }, omo: { orchestrates: true, reportFallback: 'last_answer' } };
export const REPORT_FALLBACKS = ['last_answer', 'none']; // P298: none = 종류의 기본(hermes last_answer)을 런처에서 끈다
export const BUSY_SIGNALS = ['proctree', 'cpu'];
export const DEFAULT_BUSY = Object.freeze(['proctree', 'cpu']);
export const BUSY_GLOB_MAX = 300;
export const BUSY_FILES_MAX = 4;

// 오케스트레이션 세션에 없는 동사(하위 세션 만들기·끄기·관계 바꾸기)
export const ORCH_NO_SPAWN = Object.freeze(['child', 'child-kill', 'child-tools', 'relate', 'child-wait', 'revive', 'fork']); // lean-workers: child-tools(하위를 다시 띄운다) // P360: 되살리기·갈라 열기도 세션을 띄운다
// 하위 오케스트레이션 세션이 쓰는 동사(help는 CLI가 답한다). prompt는 부모에게만.
// P346: docs(점검 결과와 init·on·off)는 없다. 문서를 시작·켜고 끄는 것은 지휘 세션의 일이다(free 범위 오케스트레이션 세션은 docs를 모두 쓰고,
//   보통 세션의 워커는 doc-watch.mjs mayWrite가 not_lead로 거절한다)
// P364: know(작업 지식 찾기)는 읽기만이라 하위 오케스트레이션 세션도 쓴다
// P396: schedule(판 예약)은 자기 자신에게만(--to는 schedule-board.mjs가 거절한다)
// P440: cancel(자기가 보낸 대기 글만 거둔다), inbox(자기에게 온 대기 글을 꺼내 받는다. OmO goal처럼 몇 시간 한 턴인 하위가 부모의 글을 받는 길)
export const ORCH_SUB_VERBS = Object.freeze(['help', 'prompt', 'done', 'item', 'me', 'usage', 'know', 'schedule', 'cancel', 'inbox', 'land']); // k16: 브랜치에서 일하는 하위는 스스로 착지한다
// P346: 지휘 세션만 쓰는 낱말(동사 → 낱말). 판이 막고(doc-watch.mjs mayWrite) help가 보인다
export const LEAD_ONLY_SUBS = Object.freeze({ docs: Object.freeze(['init', 'on', 'off', 'ack']) }); // lead-canon: ack
// atrium 동사 → /branch 요청 이름(cli-contract의 동사와 atrium-child.mjs의 길)
export const VERB_OP = Object.freeze({ child: 'child', children: 'children', 'child-kill': 'kill', 'child-wait': 'wait', wake: 'wake', models: 'models', me: 'me', prompt: 'prompt', wait: 'turn', read: 'read', relate: 'relate', done: 'done', guide: 'guide', item: 'item', items: 'items', log: 'log', news: 'news', ask: 'ask', todo: 'todo', docs: 'docs', usage: 'usage', plan: 'plan', revive: 'revive', fork: 'fork', know: 'know', answer: 'answer', schedule: 'schedule', land: 'land', cancel: 'cancel', inbox: 'inbox', 'child-tools': 'tools' }); // lean-workers: child-tools // k16: land // P440: cancel·inbox // P510: merge(2026-12-10 병합 봇과 함께 걷음) // P396: schedule // P384: answer // P364: know // P360: revive·fork // P304: plan(하위 오케스트레이션 세션의 허용 동사에는 없다)
export const OP_VERB = Object.freeze(Object.fromEntries(Object.entries(VERB_OP).map(([v, o]) => [o, v])));
// 권한과 상관없이 늘 받는 요청: perm(CLI의 help가 허용 동사를 묻는다), usage-report(판의 상태 줄 명령)
export const ALWAYS_OPS = Object.freeze(['perm', 'usage-report']);

const err = (code, message, extra = {}) => Object.assign(new Error(message), { code }, extra);

// 런처 칸 → 저장할 값(없는 칸은 두지 않는다). input: { orchestrates, reportFallback, busy }
export function normalizeOrchFields(input = {}) {
  const out = {};
  if (typeof input.orchestrates === 'boolean') out.orchestrates = input.orchestrates;
  else if (input.orchestrates != null && input.orchestrates !== '') throw err('bad_request', '자체 오케스트레이션: true 또는 false', { key: 'orchestrates' });
  const rf = input.reportFallback == null ? '' : String(input.reportFallback).trim();
  if (rf && !REPORT_FALLBACKS.includes(rf)) throw err('bad_request', `보고 물러섬: ${REPORT_FALLBACKS.join(', ')}`, { key: 'reportFallback' });
  if (rf) out.reportFallback = rf;
  if (input.busy != null && input.busy !== '') {
    const busy = normalizeBusy(input.busy);
    if (busy) out.busy = busy;
  }
  return out;
}
// busy 칸: ['proctree', 'cpu', { files: '<glob>' }, { reader: '<이름>' }](reader는 inner-work.mjs에 꽂은 하네스별 읽개) → 같은 꼴(모르는 것은 거절). 빈 배열이면 null(기본)
export function normalizeBusy(v) {
  const arr = Array.isArray(v) ? v : [v];
  const out = [];
  let files = 0;
  for (const x of arr) {
    if (typeof x === 'string' && BUSY_SIGNALS.includes(x)) { if (!out.includes(x)) out.push(x); continue; }
    if (x && typeof x === 'object' && typeof x.files === 'string' && x.files.trim() && x.files.length <= BUSY_GLOB_MAX && !/[\r\n]/.test(x.files)) {
      if (++files > BUSY_FILES_MAX) throw err('bad_request', `바쁨 신호의 파일 묶음은 ${BUSY_FILES_MAX}개까지`, { key: 'busy' });
      out.push({ files: x.files.trim() }); continue;
    }
    if (x && typeof x === 'object' && typeof x.reader === 'string' && /^[a-z][a-z0-9_-]{0,31}$/.test(x.reader)) { out.push({ reader: x.reader }); continue; }
    throw err('bad_request', '바쁨 신호: proctree, cpu, { files: "<glob>" }, { reader: "<이름>" }', { key: 'busy' });
  }
  return out.length ? out : null;
}

// 띄울 때 세션에 남길 오케스트레이션 값 | null. kind: 판 종류, l: 런처(또는 resolveLauncher 값의 칸 { orchestrates, reportFallback, busy })
export function orchOf(kind, l = null) {
  const d = ORCH_DEFAULTS[kind] || {};
  const own = !!l && typeof l.orchestrates === 'boolean';
  const on = own ? l.orchestrates : !!d.orchestrates;
  if (!on || !kind || kind === 'shell') return null;
  return {
    on: true,
    via: own ? 'launcher' : 'kind',
    reportFallback: l && l.reportFallback === 'none' ? null : (l && l.reportFallback) || d.reportFallback || null, // P298: none은 끔
    busy: (l && Array.isArray(l.busy) && l.busy.length ? l.busy : d.busy) || [...DEFAULT_BUSY],
  };
}
// 런처의 실제 성질(창과 atrium models가 보인다): { orchestrates, via: launcher|kind|null }
export function launcherOrch(l, kind) {
  if (l && typeof l.orchestrates === 'boolean') return { orchestrates: l.orchestrates, via: 'launcher' };
  const d = ORCH_DEFAULTS[kind];
  return d && d.orchestrates ? { orchestrates: true, via: 'kind' } : { orchestrates: false, via: null };
}

// 실제 권한. orch: 세션의 orch 값(null이면 보통 세션), relation: 'sub'(일 부모가 있는 하위) | 'peer' | 'none'(독립·맨 위),
// verbs: 동사 전체(cli-contract VERB_NAMES와 help)
// → { orchestrates, scope: normal|sub|free, allowed: [동사] | null(모두), parentOnly: 부모 세션 ID | null }
export function permOf({ orch = null, relation = 'none', parentId = null, verbs = [] } = {}) {
  if (!orch || !orch.on) return { orchestrates: false, scope: 'normal', allowed: null, parentOnly: null };
  if (relation === 'sub' && parentId) return { orchestrates: true, scope: 'sub', allowed: [...ORCH_SUB_VERBS], parentOnly: parentId };
  const all = verbs.length ? verbs : ['help', ...Object.keys(VERB_OP)];
  return { orchestrates: true, scope: 'free', allowed: all.filter((v) => !ORCH_NO_SPAWN.includes(v)), parentOnly: null };
}
export const permKey = (p) => (p ? `${p.scope}|${p.parentOnly || ''}|${(p.allowed || []).join(',')}` : '');
// 그 요청을 받는가. → null(받는다) | { verb, why }(spawn: 오케스트레이션이라 없는 동사, scope: 하위라 없는 동사, target: 부모 아닌 곳에 prompt)
export function opRefusal(perm, op, { targetId = null } = {}) {
  if (!perm || !perm.allowed || ALWAYS_OPS.includes(op)) return null;
  const verb = OP_VERB[op] || op;
  if (!perm.allowed.includes(verb)) return { verb, why: ORCH_NO_SPAWN.includes(verb) ? 'spawn' : 'scope' };
  if (verb === 'prompt' && perm.parentOnly && targetId && targetId !== perm.parentOnly) return { verb, why: 'target' };
  return null;
}
// 거절 글(에이전트가 읽는다)
// P423: lang = 거절받는 세션의 언어(주지 않으면 ko: 옛 글 그대로). 글은 texts/board-cli.mjs
export function refusalText(r, { parentName = null, allowed = [], lang = 'ko' } = {}) {
  const list = allowed.filter((v) => v !== 'help').map((v) => `atrium ${v}`).join(', ');
  const p = parentName || textOf(lang, 'board.orchParent');
  if (r.why === 'spawn') return textOf(lang, 'board.orchRefuseSpawn', { verb: r.verb, list });
  if (r.why === 'target') return textOf(lang, 'board.orchRefuseTarget', { p });
  return textOf(lang, 'board.orchRefuseScope', { verb: r.verb, p, list });
}

// 판 안내문(그 세션용). 줄바꿈·큰따옴표 없이(Codex -c 값, 하네스 안내문 한 줄). scope: sub | free
// P418: lang은 세션 언어(en·ko, 글은 texts/brief.mjs). 빼면 한국어 판(P418 전과 같은 글)
export function orchPromptLines(scope, lang = 'ko', { hasTopics = true } = {}) {
  const t = (k) => briefText(lang, k);
  // P297 실시험: 보통 안내문의 "다른 에이전트에게는 atrium prompt로만" 줄이 하네스 안 위임(delegate_task)을 막았다. 그래서 하네스 안 오케스트레이션을 분명히 허락한다(orchHead, P309: 사용자 요청 문장)
  const tail = hasTopics ? t('orchTail') + t('knowRulePlain') + ' ' + t('memoryRule') : t('orchTail') + t('memoryRule'); // P364: 읽기만이라 어느 범위든(topics 없는 워크스페이스에서는 know 규칙 생략). K20: 메모리 경계(하네스 메모리에 가장 가까운 세션)도 두 범위 모두
  if (scope === 'sub') return [t('orchHead'), t('orchSub'), t('resumeRule'), tail]; // P443: 하위의 이어 가기 약속(독립 범위에는 없다)
  return [t('orchHead'), t('orchFree'), t('orchFreeAsk'), tail];
}
