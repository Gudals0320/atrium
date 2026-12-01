// P304: 리포(워크스페이스)별 목표·마일스톤(설계 experiments/p301/p301-design.md 1절). 워크스페이스마다 계획 문서 한 장(JSON)과 바뀜 기록.
// - 문서 꼴(import·export도 같은 꼴): { version: 1, goal, metrics: [{ id, name, target, now, unit }], focus, milestones: [{ code, title, purpose, doneWhen, state, doneAt,
//   items: [{ id, text, note, who, done, snoozeUntil }] }], nextItem: { <코드>: <다음 번호> } }
// - 차례는 배열 차례다. 마일스톤 state: open | done. 항목이 다 체크돼도 저절로 닫지 않는다(끝 기준은 글이라 head나 사람이 닫는다).
// - 항목 ID는 "<마일스톤 코드>.<번호>"(만든 차례, 지워도 다시 쓰지 않는다 = nextItem). 코드를 바꾸면 그 항목 ID들도 바뀐다(응답과 기록에 보인다).
// - who: user | head. done: null | { at, by: user | head | <세션 이름>, via: pc | remote | agent | foryou | import }.
// - 바뀜은 순수 함수 applyPlanOp(doc, op, { now, actor }) → { doc, result, log }(칸반 applyKanbanOp와 같은 짜임). 받은 문서는 바꾸지 않는다.
// - 사람(창·휴대폰)은 HUMAN_OPS만 한다(설계 2절: 체크·풀기, 항목 글·메모·더하기·지우기, focus, 마일스톤 끝내기·다시 열기, 측정값 지금, 미루기). 목표·마일스톤 구조는 head 명령으로만.
// - P503 기준(레인 개편 M2.2). 칸은 더하기만이라 version 1 그대로이고, 새 칸은 처음 쓸 때만 생긴다(옛 문서는 바이트 그대로):
//   doc.nextCrit { <코드>: <다음 기준 번호> }, 마일스톤 criteria [{ id: M1.c1, text, check, who, state: open | pass | fail | blocked,
//   evidence [{ kind: file | unit, ref, note }], by, at, self, note, snoozeUntil? }], 마일스톤 closedWhy { why, open: [기준 ID], by, at }(통과 안 된 기준을 두고 닫음), 항목 from(나온 항목·일 ID).
// - 판정은 하지 않는다. 지키는 것은 연산 종류로만: 에이전트의 pass는 근거가 있어야 하고(근거 파일·일 검사는 plan-board가 미리 한다), 이 레인의 일을 맡았던 세션(ctx.lane.makers, 레인 단위)은
//   pass를 못 찍고, who=user 기준의 pass·fail은 사람만, block은 메모가 있어야 한다. 통과 안 된 기준이 있는 마일스톤은 에이전트가 --why, 사람이 confirm을 줘야 닫힌다.
// - P509: P503의 계약 덩이(doc.bounds·stop·agreed·nextBound, 연산 bound·stop·agree·가정 거부, 약하게 하는 변경 표시)를 걷었다. 범위와 끝내는 때는 목표 문장에 쓴다.
//   옛 문서의 그 칸은 가져오기(validatePlanDoc)가 옮기지 않고, 판 기록은 store-plan이 읽을 때 버린다(RETIRED_KEYS, 다음 저장 때 사라진다).
// - P507 사람 확인 요청(레인 개편 M3.7): who=user 기준의 칸 ready: null | { at, by, note }. 사람 몫 기준은 에이전트가 atrium plan ready로 요청한 뒤에만 사람에게 묻는다
//   (userCriteria에 실리고 사람의 critCheck가 된다. 요청 전 critCheck는 not_ready). 근거는 pass와 같은 길로 기준의 evidence에 붙는다(사람이 볼 그림).
//   불변식: ready가 있으면 who=user·state=open이다. 글·확인·누가 고침, reopen, block, 사람의 판정(critCheck: ready의 근거는 판정의 근거로 남긴다)이 ready를 지운다.
//   에이전트 가져오기는 ready를 받지 않는다. 칸은 처음 쓸 때만 생긴다(옛 문서는 바이트 그대로).
import { t as tp } from './texts/plan.mjs'; // P513: 오류·기록 줄·md 사전
import { t as tc } from './texts/plan-cli.mjs'; // P513: 기준 상태 낱말(CLI와 같은 사전)
export const PLAN_VERSION = 1;
// 상한(설계 1.1)
export const PLAN = {
  goalMax: 300, metricsMax: 8, metricNameMax: 60, metricValueMax: 40,
  milestonesMax: 40, codeMax: 12, titleMax: 120, textBlockMax: 600,
  itemsMax: 60, itemTextMax: 300, noteMax: 600, docBytesMax: 200 * 1024,
  logKeep: 500, logShow: 20,
  critsMax: 8, critTextMax: 300, evidenceMax: 5, evidenceRefMax: 400, evidenceNoteMax: 200, whyMax: 200, // P503
};
export const CODE_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
export const WHO = ['user', 'head'];
export const VIAS = ['pc', 'remote', 'agent', 'foryou', 'import'];
export const MS_STATES = ['open', 'done'];
export const CRIT_STATES = ['open', 'pass', 'fail', 'blocked'];
export const EVIDENCE_KINDS = ['file', 'unit'];
// P513: 언어별 기준 상태 낱말은 texts/plan-cli.mjs(CLI와 같은 사전). CRIT_TEXT는 ko(옛 이름)
export const critText = (lang, state) => tc(lang, 'crit.' + state);
export const CRIT_TEXT = Object.fromEntries(CRIT_STATES.map((st) => [st, critText('ko', st)]));
// 사람이 창에서 하는 연산(설계 9절 1: 구조와 목표 문장은 head)
// P503: 사람 기준 확인(됐다·안 됐다)
export const HUMAN_OPS = Object.freeze(['check', 'uncheck', 'itemAdd', 'itemEdit', 'itemRm', 'focus', 'msDone', 'msReopen', 'metricNow', 'snooze', 'critCheck']);
const HUMAN_ONLY = new Set(['critCheck']);
// P509: 걷은 계약 칸(옛 문서에 있으면 읽을 때 버린다)
export const RETIRED_KEYS = Object.freeze(['bounds', 'nextBound', 'stop', 'agreed']);
export const OPS = Object.freeze(['goal', 'metric', 'metricRm', 'metricNow', 'ms', 'msDone', 'msReopen', 'msRm', 'focus', 'itemAdd', 'itemEdit', 'itemRm', 'check', 'uncheck', 'snooze',
  'crit', 'critEdit', 'critRm', 'pass', 'fail', 'block', 'critReopen', 'critCheck', 'ready']); // P507: ready

const err = (code, message, extra = {}) => Object.assign(new Error(message), { code }, extra);
const bad = (m, extra) => err('bad_request', m, extra);
// P513: 글의 언어. 오류·md는 부른 쪽의 언어(EL), 바뀜 기록 줄은 쓸 때의 판 언어(LL). 빼면 ko(옛 길).
//   연산은 동기로 돌므로 부를 때 정하고 끝나면 되돌린다(inLang)
let EL = 'ko', LL = 'ko';
function inLang(lang, logLang, fn) { const prev = [EL, LL]; EL = lang || 'ko'; LL = logLang || lang || 'ko'; try { return fn(); } finally { [EL, LL] = prev; } }
const E = (key, vars) => tp(EL, key, vars);
const G = (key, vars) => tp(LL, key, vars);
const F = (key) => tp(EL, 'field.' + key);
const oneLine = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const block = (s) => String(s ?? '').replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').trim();

export function emptyPlan() { return { version: PLAN_VERSION, goal: null, metrics: [], focus: null, milestones: [], nextItem: {} }; }
// 비었나(목표·측정값·마일스톤이 없다)
export const isEmptyPlan = (d) => !d || (!d.goal && !(d.metrics || []).length && !(d.milestones || []).length);

// ---------- 글 검사 ----------
// P513: field = 칸 열쇠(texts/plan.mjs field.*)
function textOf(v, field, max, { multi = false, required = true } = {}) {
  const s = v == null ? '' : multi ? block(v) : oneLine(v);
  if (!s) { if (required) throw bad(E('textEmpty', { what: F(field) })); return null; }
  if (s.length > max) throw err('too_long', E('textLong', { what: F(field), n: s.length, max }), { limit: max, now: s.length });
  return s;
}
function codeOf(v, field = 'msCode') {
  const s = String(v ?? '').trim();
  if (!s) throw bad(E('codeNeed', { what: F(field) }));
  if (s.length > PLAN.codeMax || !CODE_RE.test(s)) throw bad(E('codeBad', { what: F(field), max: PLAN.codeMax, s }));
  return s;
}
function whoOf(v, fallback = 'head') {
  if (v == null || v === '') return fallback;
  const s = String(v).trim().toLowerCase();
  if (!WHO.includes(s)) throw bad(E('whoBad', { v }));
  return s;
}

// ---------- 찾기 ----------
export function findMs(doc, code) {
  if (code == null) return null;
  const c = String(code).trim();
  return doc.milestones.find((m) => m.code === c) || doc.milestones.find((m) => m.code.toLowerCase() === c.toLowerCase()) || null;
}
export function findItem(doc, id) {
  const s = String(id ?? '').trim();
  for (const m of doc.milestones) {
    const i = m.items.findIndex((x) => x.id === s || x.id.toLowerCase() === s.toLowerCase());
    if (i >= 0) return { ms: m, index: i, item: m.items[i] };
  }
  return null;
}
function needMs(doc, code) { const m = findMs(doc, code); if (!m) throw err('not_found', E('noMs', { code, list: doc.milestones.map((x) => x.code).join(', ') })); return m; }
function needItem(doc, id) { const f = findItem(doc, id); if (!f) throw err('not_found', E('noItem', { id })); return f; }
function findMetric(doc, ref) {
  const s = oneLine(ref);
  return doc.metrics.find((x) => x.id === s) || doc.metrics.find((x) => x.name === s) || doc.metrics.find((x) => x.name.toLowerCase() === s.toLowerCase()) || null;
}
const nextNo = (doc, code) => { const n = Number(doc.nextItem[code]) || 1; const used = Math.max(0, ...findMs(doc, code).items.map((x) => Number(String(x.id).slice(code.length + 1)) || 0)); return Math.max(n, used + 1); };
function newItemId(doc, ms) { const n = nextNo(doc, ms.code); doc.nextItem[ms.code] = n + 1; return ms.code + '.' + n; }
// P503: 기준 찾기
export function findCrit(doc, id) {
  const s = String(id ?? '').trim();
  for (const m of doc.milestones) {
    const cs = m.criteria || [];
    const i = cs.findIndex((c) => c.id === s || c.id.toLowerCase() === s.toLowerCase());
    if (i >= 0) return { ms: m, index: i, crit: cs[i] };
  }
  return null;
}
function needCrit(doc, id) { const f = findCrit(doc, id); if (!f) throw err('not_found', E('noCrit', { id })); return f; }
const nextCritNo = (doc, m) => { const n = Number(doc.nextCrit && doc.nextCrit[m.code]) || 1; const used = Math.max(0, ...(m.criteria || []).map((c) => Number(String(c.id).slice(m.code.length + 2)) || 0)); return Math.max(n, used + 1); };
// 통과 안 된 기준(열림·실패·막힘)
export const critOpen = (c) => c.state !== 'pass';
export function critCounts(m) { const cs = (m && m.criteria) || []; const n = (st) => cs.filter((c) => c.state === st).length; return { total: cs.length, pass: n('pass'), fail: n('fail'), blocked: n('blocked'), open: n('open') }; }
const clipS = (s, n = 80) => { const t = oneLine(s); return t.length > n ? t.slice(0, n - 1) + '…' : t; };
// 항목 ID가 바뀌면(코드 바꾸기, 옮기기) 그 항목을 가리키는 from도 따라 바꾼다
// 사람이 찍은 판정을 지우기 전에 last로 남긴다(이미 있으면 그대로)
// P507: 확인 요청을 지운다(열린 기준의 근거는 요청이 붙인 것이라 함께 지운다). 칸이 없던 기준에는 칸을 만들지 않는다
function clearReady(c) { if (!c.ready) return; c.ready = null; if (c.state === 'open') c.evidence = []; }
function keepHuman(c) { if (c.by === 'user' && c.state !== 'open' && !c.last) c.last = { state: c.state, note: c.note ?? null, at: c.at ?? null }; }
function repointFrom(doc, map) { for (const m of doc.milestones) for (const it of m.items) if (it.from && map[it.from]) it.from = map[it.from]; }
// 남기는 근거 ref 검사(가져오기에도): 파일은 주 체크아웃 기준 상대 경로, 위로 나가지 않고(..), .git·.ssh 밖, 비밀 꼴 이름이 아님. 일은 ID 꼴
const SECRET_REF = [/^\.env(\..*)?$/i, /^\.?(npmrc|netrc|pypirc|pgpass|git-credentials)$/i, /^id_(rsa|dsa|ecdsa|ed25519)(\.pub)?$/i, /\.(pem|key|p12|pfx|jks|keystore|kdbx|ppk|asc|gpg|crt|cer)$/i, /secret|credential|passw(or)?d|token|api[-_]?key|private[-_]?key/i]; // records.mjs SECRET_NAMES와 같은 규칙
// P513: lang을 빼면 지금 글의 언어(연산 안에서는 부른 쪽, 밖에서는 ko)
export function badRef(kind, ref, lang = EL) {
  const s = String(ref ?? '');
  const why = (k) => tp(lang, 'ref.' + k);
  if (kind === 'unit') return /^[A-Za-z0-9_-]{1,40}$/.test(s) ? null : why('unit');
  if (/^[A-Za-z]:|^[\\/]/.test(s)) return why('abs');
  const segs = s.split(/[\\/]+/);
  if (segs.some((x) => x === '..')) return why('parent');
  if (segs.some((x) => x.toLowerCase() === '.git' || x.toLowerCase() === '.ssh')) return why('git');
  if (SECRET_REF.some((r) => r.test(segs[segs.length - 1] || ''))) return why('secret');
  return null;
}
function evidenceOf(v) {
  const arr = v == null ? [] : Array.isArray(v) ? v : [v];
  if (arr.length > PLAN.evidenceMax) throw err('too_many', E('evMax', { max: PLAN.evidenceMax, n: arr.length }));
  return arr.map((e) => {
    if (!e || typeof e !== 'object' || !EVIDENCE_KINDS.includes(e.kind)) throw bad(E('evKind'));
    const ref = textOf(e.ref, 'evidence', PLAN.evidenceRefMax);
    const why = badRef(e.kind, ref);
    if (why) throw bad(E('evBadRef', { why, ref }));
    return { kind: e.kind, ref, note: e.note == null || e.note === '' ? null : textOf(e.note, 'evidenceNote', PLAN.evidenceNoteMax) };
  });
}
function placeIndex(doc, before, after) {
  if (before != null) return doc.milestones.indexOf(needMs(doc, before));
  if (after != null) return doc.milestones.indexOf(needMs(doc, after)) + 1;
  return null;
}

// ---------- 요약(칩·내 몫·me 한 줄이 쓴다) ----------
export function msCounts(m, now = Date.now()) {
  const total = m.items.length;
  const done = m.items.filter((x) => x.done).length;
  const user = m.items.filter((x) => x.who === 'user');
  const userLeft = user.filter((x) => !x.done).length;
  return { total, done, userLeft, userTotal: user.length, headLeft: total - done - userLeft, allChecked: total > 0 && done === total, snoozed: m.items.filter((x) => !x.done && x.snoozeUntil && x.snoozeUntil > now).length };
}
// → { goal, focus: { code, title, done, total, userLeft, allChecked, state } | null, milestones: [{ code, title, state, done, total, userLeft }], metrics, empty }
export function planSummary(doc, now = Date.now()) {
  if (!doc) return null;
  const milestones = doc.milestones.map((m) => ({ code: m.code, title: m.title, state: m.state, ...msCounts(m, now), crit: critCounts(m) })); // P503: crit
  const f = doc.focus ? milestones.find((m) => m.code === doc.focus) || null : null;
  return { goal: doc.goal || null, focus: f, milestones, metrics: doc.metrics.length, empty: isEmptyPlan(doc) };
}
// 사람에게 넘길 focus 항목(내 몫 카드 후보, 오래된 차례): who=user, 체크 안 됨
export function focusUserItems(doc, now = Date.now()) {
  const m = doc && doc.focus ? findMs(doc, doc.focus) : null;
  if (!m || m.state === 'done') return [];
  return m.items.filter((x) => x.who === 'user' && !x.done).map((x) => ({ ...x, ms: m.code, msTitle: m.title, snoozed: !!(x.snoozeUntil && x.snoozeUntil > now) }));
}
// P503: 사람이 확인할 focus 기준(내 몫 카드 후보): who=user, 열림. 미룬 것은 snoozed
// P507: 관리자가 확인을 요청한(ready) 것만. 줄마다 요청(ready { at, by, note }: 창은 이 칸으로 새 판의 줄을 가린다), 요청 글(note), 근거(evidence)
export const critReady = (c) => !!(c && c.who === 'user' && c.state === 'open' && c.ready);
export function userCriteria(doc, now = Date.now()) {
  const m = doc && doc.focus ? findMs(doc, doc.focus) : null;
  if (!m || m.state === 'done') return [];
  return (m.criteria || []).filter(critReady).map((c) => ({ id: c.id, ms: m.code, msTitle: m.title, text: c.text, check: c.check ?? null, snoozeUntil: c.snoozeUntil || null, snoozed: !!(c.snoozeUntil && c.snoozeUntil > now), ready: { at: c.ready.at ?? null, by: c.ready.by ?? null, note: c.ready.note ?? null }, note: c.ready.note ?? null, evidence: (c.evidence || []).map((e) => ({ ...e })) }));
}
// P507: focus 마일스톤의 요청 전 사람 몫 기준(열림, ready 없음) ID들(관리자에게 가는 깨우기·재촉 글)
export function unreadyCriteria(doc) {
  const m = doc && doc.focus ? findMs(doc, doc.focus) : null;
  if (!m || m.state === 'done') return [];
  return (m.criteria || []).filter((c) => c.who === 'user' && c.state === 'open' && !c.ready).map((c) => c.id);
}
// P507: 사람에게 보이는 거절 글(판 언어. plan-board가 언어를 고른다)
export const NOT_READY_TEXT = { ko: '아직 확인을 요청하지 않은 기준입니다. 관리자가 준비되면 요청합니다.', en: 'This criterion has not been sent to you for checking yet. The manager will ask when it is ready.' };
// 이미 판정이 난 기준(통과·실패·막힘)에 온 사람 확인(코드는 같은 not_ready, judged: true)
export const JUDGED_TEXT = { ko: '이미 판정한 기준입니다. 다시 확인하려면 관리자가 다시 열어 요청합니다.', en: 'This criterion has already been judged. The manager reopens it to ask you again.' };

// ---------- 연산 ----------
// op: { op, ... }. ctx: { now, actor: { by, via, sessionId? }, lane? }. → { doc, result, log: [{ op, ref, summary }] }
// P503: 사람 = via가 agent가 아님. lane(plan-board가 준다): { owner, ownerName, makers() → 이 레인의 만든 쪽 세션 ID Set(레인 단위), linked(code) → bool, unitLinked(일 ID) → bool }
// P513: ctx.lang = 오류의 언어(부른 쪽), ctx.logLang = 바뀜 기록 줄의 언어(판 언어). 빼면 ko
export function applyPlanOp(doc0, op, ctx = {}) { return inLang(ctx.lang, ctx.logLang, () => applyOne(doc0, op, ctx)); }
function applyOne(doc0, op, { now = Date.now(), actor = { by: 'head', via: 'agent' }, lane = {} } = {}) {
  const doc = structuredClone(doc0 || emptyPlan());
  if (!doc.nextItem) doc.nextItem = {};
  const log = [];
  const say = (ref, summary, extra = null) => log.push({ op: op.op, ref: ref ?? null, summary, ...(extra || {}) });
  const mark = () => ({ at: now, by: actor.by, via: actor.via });
  const human = actor.via !== 'agent';
  if (op && HUMAN_ONLY.has(op.op) && !human) throw err('not_permitted', E('humanOnly', { op: op.op }));
  const whyOf = (v) => (v == null || v === '' ? null : textOf(v, 'why', PLAN.whyMax));
  // 이 연산으로 그 마일스톤의 기준이 모두 통과가 됐으면 한 줄 더(관리자에게 "닫을 차례")
  const allPass = (m, before) => { const c = critCounts(m); if (c.total && c.pass === c.total && !before) log.push({ op: 'critAll', ref: m.code, summary: G('log.critAll', { code: m.code }) }); };
  const allBefore = (m) => { const c = critCounts(m); return c.total > 0 && c.pass === c.total; };
  switch (op && op.op) {
    case 'goal': {
      const g = op.text == null || op.text === '' ? null : textOf(op.text, 'goal', PLAN.goalMax);
      doc.goal = g;
      say(null, G(g ? 'log.goalSet' : 'log.goalCleared'));
      return { doc, result: { goal: g }, log };
    }
    case 'metric': { // 이름(또는 id)으로 찾아 없으면 만들고 있으면 고친다
      let m = op.id ? findMetric(doc, op.id) : findMetric(doc, op.name);
      const name = op.name != null ? textOf(op.name, 'metricName', PLAN.metricNameMax) : null;
      const val = (k, what) => (op[k] === undefined ? undefined : op[k] === null || op[k] === '' ? null : textOf(op[k], what, PLAN.metricValueMax));
      const target = val('target', 'targetValue'), nowV = val('now', 'nowValue'), unit = val('unit', 'unit');
      if (!m) {
        if (!name) throw bad(E('metricNeedName'));
        if (doc.metrics.length >= PLAN.metricsMax) throw err('too_many', E('metricsMax', { max: PLAN.metricsMax }));
        const used = new Set(doc.metrics.map((x) => x.id));
        let n = 1; while (used.has('m' + n)) n++;
        m = { id: 'm' + n, name, target: target ?? null, now: nowV ?? null, unit: unit ?? null };
        doc.metrics.push(m);
        say(m.id, G('log.metricAdd', { name }));
        return { doc, result: { metric: m.id, created: true }, log };
      }
      if (op.rename != null) m.name = textOf(op.rename, 'metricName', PLAN.metricNameMax);
      if (target !== undefined) m.target = target;
      if (nowV !== undefined) m.now = nowV;
      if (unit !== undefined) m.unit = unit;
      say(m.id, G('log.metricEdit', { name: m.name }));
      return { doc, result: { metric: m.id, created: false }, log };
    }
    case 'metricNow': { // 사람: 지금 값만
      const m = findMetric(doc, op.metric ?? op.id ?? op.name);
      if (!m) throw err('not_found', E('noMetric', { ref: op.metric ?? op.id ?? op.name }));
      m.now = op.now == null || op.now === '' ? null : textOf(op.now, 'nowValue', PLAN.metricValueMax);
      say(m.id, G('log.metricNow', { name: m.name, now: m.now ?? '-' }));
      return { doc, result: { metric: m.id }, log };
    }
    case 'metricRm': {
      const m = findMetric(doc, op.metric ?? op.id ?? op.name);
      if (!m) throw err('not_found', E('noMetric', { ref: op.metric ?? op.id ?? op.name }));
      doc.metrics.splice(doc.metrics.indexOf(m), 1);
      say(m.id, G('log.metricRm', { name: m.name }));
      return { doc, result: { metric: m.id }, log };
    }
    case 'ms': { // 없으면 만들고 있으면 고친다
      const code = codeOf(op.code);
      let m = findMs(doc, code);
      const fields = {};
      if (op.title !== undefined) fields.title = textOf(op.title, 'msTitle', PLAN.titleMax);
      if (op.purpose !== undefined) fields.purpose = textOf(op.purpose, 'purpose', PLAN.textBlockMax, { multi: true, required: false });
      if (op.doneWhen !== undefined) fields.doneWhen = textOf(op.doneWhen, 'doneWhen', PLAN.textBlockMax, { multi: true, required: false });
      if (op.before != null && op.after != null) throw bad(E('beforeAfter'));
      const created = !m;
      if (created) {
        if (!fields.title) throw bad(E('msNeedTitle', { code }));
        if (doc.milestones.length >= PLAN.milestonesMax) throw err('too_many', E('msMax', { max: PLAN.milestonesMax }));
        if (op.newCode != null) throw bad(E('newCodeExisting'));
        m = { code, title: fields.title, purpose: fields.purpose ?? null, doneWhen: fields.doneWhen ?? null, state: 'open', doneAt: null, items: [] };
        const at = placeIndex(doc, op.before, op.after);
        if (at == null) doc.milestones.push(m); else doc.milestones.splice(at, 0, m);
        if (!doc.nextItem[code]) doc.nextItem[code] = 1;
        if (!doc.focus) doc.focus = code; // 첫 마일스톤은 저절로 지금(focus)
        say(code, G('log.msAdd', { code, title: m.title }));
        return { doc, result: { code, created: true, focus: doc.focus }, log };
      }
      Object.assign(m, fields);
      if (op.before != null || op.after != null) {
        if (String(op.before ?? op.after).trim().toLowerCase() === m.code.toLowerCase()) throw bad(E('selfMove'));
        doc.milestones.splice(doc.milestones.indexOf(m), 1);
        doc.milestones.splice(placeIndex(doc, op.before, op.after), 0, m);
      }
      let renamed = null;
      if (op.newCode != null) {
        const nc = codeOf(op.newCode, 'newCode');
        if (nc !== m.code) {
          const other = findMs(doc, nc);
          if (other && other !== m) throw err('exists', E('codeExists', { code: nc }));
          const old = m.code;
          renamed = {};
          for (const it of m.items) { const nid = nc + it.id.slice(old.length); renamed[it.id] = nid; it.id = nid; }
          doc.nextItem[nc] = doc.nextItem[old] || m.items.length + 1; delete doc.nextItem[old];
          const cmap = {}; // P507: 기준 ID를 가리킨 from도 따라 바뀐다(일 이음 renamed에는 넣지 않는다)
          if (m.criteria) for (const c of m.criteria) { const nid = nc + c.id.slice(old.length); cmap[c.id] = nid; c.id = nid; }
          repointFrom(doc, { ...renamed, ...cmap }); // P503: from과 기준 ID도 따라 바뀐다
          if (doc.nextCrit && doc.nextCrit[old] != null) { doc.nextCrit[nc] = doc.nextCrit[old]; delete doc.nextCrit[old]; }
          if (doc.focus === old) doc.focus = nc;
          m.code = nc;
          say(nc, G('log.msCode', { old, code: nc }));
        }
      }
      if (Object.keys(fields).length || op.before != null || op.after != null) say(m.code, G('log.msEdit', { code: m.code }));
      return { doc, result: { code: m.code, created: false, ...(renamed ? { renamed } : {}) }, log };
    }
    case 'msDone': case 'msReopen': {
      const m = needMs(doc, op.code);
      const done = op.op === 'msDone';
      // P503(사람 결정 1): 통과 안 된 기준이 있으면 에이전트는 까닭(--why), 사람은 confirm이 있어야 닫힌다. 닫으면 closedWhy에 남는다
      let forced = null;
      if (done && m.state !== 'done') {
        const open = (m.criteria || []).filter(critOpen);
        if (open.length) {
          const why = whyOf(op.why);
          if (human ? op.confirm !== true : !why) {
            const list = open.map((c) => E('critOpenItem', { id: c.id, state: critText(EL, c.state), text: clipS(c.text, 60) })).join(' · ');
            throw err('criteria_open', E('critOpen', { code: m.code, n: open.length, list, human }), (() => { const list = open.map((c) => ({ id: c.id, text: c.text, state: c.state, who: c.who })); return { open: list, detail: { open: list } }; })()); // detail: 판 API 오류가 창에 싣는다
          }
          forced = { why: why || '', open: open.map((c) => c.id), by: actor.by, at: now };
          m.closedWhy = forced;
        }
      }
      if (!done && 'closedWhy' in m) delete m.closedWhy;
      m.state = done ? 'done' : 'open';
      m.doneAt = done ? now : null;
      say(m.code, G('log.msDone', { code: m.code, done, open: forced ? forced.open.join(', ') : '', why: forced ? forced.why : '' }));
      return { doc, result: { code: m.code, state: m.state, ...msCounts(m, now), ...(forced ? { forced } : {}) }, log };
    }
    case 'msRm': {
      const m = needMs(doc, op.code);
      doc.milestones.splice(doc.milestones.indexOf(m), 1);
      delete doc.nextItem[m.code];
      if (doc.nextCrit) delete doc.nextCrit[m.code];
      if (doc.focus === m.code) doc.focus = (doc.milestones.find((x) => x.state === 'open') || doc.milestones[0] || {}).code || null;
      say(m.code, G('log.msRm', { code: m.code, items: m.items.length, crits: m.criteria && m.criteria.length ? m.criteria.length : 0 }));
      return { doc, result: { code: m.code, removedItems: m.items.length, focus: doc.focus }, log };
    }
    case 'focus': {
      const m = needMs(doc, op.code);
      const from = doc.focus;
      doc.focus = m.code;
      say(m.code, 'focus ' + (from || '-') + ' → ' + m.code);
      return { doc, result: { code: m.code, from }, log };
    }
    case 'itemAdd': {
      const m = needMs(doc, op.ms ?? op.code);
      if (m.items.length >= PLAN.itemsMax) throw err('too_many', E('itemsMax', { code: m.code, max: PLAN.itemsMax }));
      // P503: from = 이 레인의 항목 ID나 이 레인에 이어진 일 ID(발견된 일이 어디서 나왔나). P507: 기준 ID도
      let from = null;
      if (op.from != null && op.from !== '') {
        const s = oneLine(op.from); const fi = findItem(doc, s); const fc = fi ? null : findCrit(doc, s);
        if (fi) from = fi.item.id; else if (fc) from = fc.crit.id; else if (lane.unitLinked && lane.unitLinked(s)) from = s;
        else throw err('not_found', E('fromBad', { s }));
      }
      const it = { id: newItemId(doc, m), text: textOf(op.text, 'itemText', PLAN.itemTextMax), note: op.note == null || op.note === '' ? null : textOf(op.note, 'note', PLAN.noteMax, { multi: true }), who: whoOf(op.who), done: null, snoozeUntil: null, ...(from ? { from } : {}) };
      const at = op.index == null ? m.items.length : Math.max(0, Math.min(m.items.length, Math.trunc(Number(op.index)) || 0));
      m.items.splice(at, 0, it);
      say(it.id, G('log.itemAdd', { id: it.id, who: it.who }));
      return { doc, result: { id: it.id, ms: m.code, who: it.who, ...msCounts(m, now) }, log };
    }
    case 'itemEdit': {
      const f = needItem(doc, op.id);
      const it = f.item;
      const changed = [];
      if (op.text !== undefined) { it.text = textOf(op.text, 'itemText', PLAN.itemTextMax); changed.push(G('ch.text')); }
      if (op.note !== undefined) { it.note = op.note == null || op.note === '' ? null : textOf(op.note, 'note', PLAN.noteMax, { multi: true }); changed.push(G('ch.note')); }
      if (op.who !== undefined) { it.who = whoOf(op.who); changed.push(G('ch.who', { who: it.who })); }
      let id = it.id, from = null;
      if (op.move != null) { // { ms, index? } 또는 "M3" / "M3:2"
        const mv = typeof op.move === 'string' ? (() => { const mm = String(op.move).match(/^(.+?)(?::(\d+))?$/); return { ms: mm[1], index: mm[2] != null ? Number(mm[2]) - 1 : null }; })() : op.move;
        const to = needMs(doc, mv.ms);
        if (to !== f.ms && to.items.length >= PLAN.itemsMax) throw err('too_many', E('itemsMax', { code: to.code, max: PLAN.itemsMax }));
        f.ms.items.splice(f.index, 1);
        if (to !== f.ms) { from = it.id; it.id = newItemId(doc, to); id = it.id; repointFrom(doc, { [from]: id }); }
        const at = mv.index == null ? to.items.length : Math.max(0, Math.min(to.items.length, Math.trunc(Number(mv.index)) || 0));
        to.items.splice(at, 0, it);
        changed.push(from ? G('ch.moved', { from, id }) : G('ch.place'));
      }
      if (!changed.length) throw bad(E('itemEditNeed'));
      say(id, G('log.itemEdit', { id, changed: changed.join(', ') }));
      return { doc, result: { id, ...(from ? { from } : {}), changed }, log };
    }
    case 'itemRm': {
      const f = needItem(doc, op.id);
      f.ms.items.splice(f.index, 1);
      say(f.item.id, G('log.itemRm', { id: f.item.id }));
      return { doc, result: { id: f.item.id, ms: f.ms.code, ...msCounts(f.ms, now) }, log };
    }
    case 'check': case 'uncheck': {
      const ids = (Array.isArray(op.ids) ? op.ids : [op.ids ?? op.id]).filter((x) => x != null && String(x).trim());
      if (!ids.length) throw bad(E('idsNeed'));
      const on = op.op === 'check';
      const out = [];
      const fs = ids.map((id) => needItem(doc, id)); // 하나라도 없으면 아무것도 바꾸지 않는다
      for (const f of fs) {
        const was = !!f.item.done;
        if (on && !was) f.item.done = mark();
        if (!on && was) f.item.done = null;
        if (on) f.item.snoozeUntil = null;
        out.push({ id: f.item.id, ms: f.ms.code, changed: was !== on });
        if (was !== on) say(f.item.id, G('log.check', { id: f.item.id, on }));
      }
      const touched = [...new Set(fs.map((f) => f.ms))].map((m) => ({ code: m.code, ...msCounts(m, now) }));
      return { doc, result: { items: out, milestones: touched }, log };
    }
    case 'snooze': { // 사람: 내 몫 카드 미루기(until = 시각 | null)
      const u = op.until == null || op.until === '' ? null : Number(op.until);
      if (u != null && !(u > 0)) throw bad(E('snoozeBad'));
      if (!findItem(doc, op.id) && findCrit(doc, op.id)) { // P503: 사람 기준도 미룬다
        if (!human) throw err('not_permitted', E('critSnoozeHuman'));
        const c = findCrit(doc, op.id).crit;
        c.snoozeUntil = u;
        say(c.id, G('log.snooze', { id: c.id, on: !!u }));
        return { doc, result: { id: c.id, snoozeUntil: u }, log };
      }
      const f = needItem(doc, op.id);
      f.item.snoozeUntil = u;
      say(f.item.id, G('log.snooze', { id: f.item.id, on: !!u }));
      return { doc, result: { id: f.item.id, snoozeUntil: u }, log };
    }
    // ---------- P503: 기준 ----------
    case 'crit': {
      const m = needMs(doc, op.code ?? op.ms);
      if (!m.criteria) m.criteria = [];
      if (m.criteria.length >= PLAN.critsMax) throw err('too_many', E('critsMax', { code: m.code, max: PLAN.critsMax }));
      const text = textOf(op.text, 'critTextNew', PLAN.critTextMax);
      const check = textOf(op.check, 'critCheckNew', PLAN.critTextMax);
      const who = whoOf(op.who);
      if (!doc.nextCrit) doc.nextCrit = {};
      const n = nextCritNo(doc, m);
      doc.nextCrit[m.code] = n + 1;
      const c = { id: m.code + '.c' + n, text, check, who, state: 'open', evidence: [], by: null, at: null, self: false, note: null };
      m.criteria.push(c);
      say(c.id, G('log.critAdd', { id: c.id, who, text: clipS(text) }));
      return { doc, result: { id: c.id, ms: m.code, who, crit: critCounts(m) }, log };
    }
    case 'critEdit': case 'critRm': {
      const f = needCrit(doc, op.id); const c = f.crit; const m = f.ms;
      if (op.op === 'critRm') {
        const was = allBefore(m);
        m.criteria.splice(f.index, 1);
        say(c.id, G('log.critRm', { id: c.id }));
        if (!was) allPass(m, false);
        return { doc, result: { id: c.id, ms: m.code, removed: true, crit: critCounts(m) }, log };
      }
      const changed = [];
      if (op.text !== undefined) { const t = textOf(op.text, 'critText', PLAN.critTextMax); if (t !== c.text) { c.text = t; changed.push(G('ch.text')); } }
      if (op.check !== undefined) { const t = textOf(op.check, 'critCheck', PLAN.critTextMax); if (t !== c.check) { c.check = t; changed.push(G('ch.check')); } }
      // 판정하는 것(글·확인 방법)이 바뀌면 판정을 처음으로. 사람의 마지막 판정(last)은 남긴다
      if (changed.length && c.state !== 'open') { keepHuman(c); Object.assign(c, { state: 'open', evidence: [], by: null, at: null, self: false, note: null }); changed.push(G('ch.reset')); }
      if (op.who !== undefined) {
        const v = whoOf(op.who);
        if (v !== c.who) {
          // 누가를 바꾸면 판정을 처음으로(열림, 근거 없음). 사람의 마지막 판정(last)은 남긴다
          const was = c.state;
          keepHuman(c);
          Object.assign(c, { who: v, state: 'open', evidence: [], by: null, at: null, self: false, note: null });
          changed.push(G('ch.whoReset', { who: v, reset: was !== 'open' }));
        }
      }
      if (op.text === undefined && op.check === undefined && op.who === undefined) throw bad(E('critEditNeed'));
      if (!changed.length) return { doc, result: { id: c.id, changed: [] }, log };
      if (c.ready) { clearReady(c); changed.push(G('ch.readyOff')); } // P507: 묻던 것이 바뀌었다
      say(c.id, G('log.critEdit', { id: c.id, changed: changed.join(', ') }));
      return { doc, result: { id: c.id, ms: m.code, changed }, log };
    }
    case 'pass': case 'fail': case 'block': case 'critCheck': {
      const f = needCrit(doc, op.id); const c = f.crit; const m = f.ms;
      const state = op.op === 'block' ? 'blocked' : op.op === 'critCheck' ? (op.ok === true ? 'pass' : op.ok === false ? 'fail' : null) : op.op;
      if (!state) throw bad(E('checkOk'));
      const note = op.note == null || op.note === '' ? null : textOf(op.note, 'note', PLAN.evidenceNoteMax);
      if (op.op === 'critCheck' && c.who !== 'user') throw err('not_permitted', E('critHeadOnly', { id: c.id }));
      if (op.op === 'critCheck' && !critReady(c)) throw err('not_ready', c.state === 'open' ? NOT_READY_TEXT.ko : JUDGED_TEXT.ko, { id: c.id, judged: c.state !== 'open' }); // P507: 요청 전(옛 창·휴대폰에서 누른 것도)
      const ev = op.op === 'critCheck' ? (c.evidence || []).map((e) => ({ ...e })) : evidenceOf(op.evidence); // P507: 사람의 판정은 요청이 붙인 근거를 남긴다
      if (!human && c.who === 'user' && state !== 'blocked') throw err('not_permitted', E('critUserOnly', { id: c.id }));
      if (state === 'blocked' && !note) throw bad(E('blockNote'));
      let self = false;
      if (!human && state === 'pass') {
        if (!ev.length) throw err('evidence_needed', E('evNeeded', { id: c.id }));
        // 만든 쪽은 레인 단위(리드 결정): 이 레인의 항목에 이어진 일을 한 번이라도 맡았던 세션은 이 레인의 어떤 기준에도 통과를 못 찍는다
        const makers = lane.makers ? lane.makers() : null;
        if (actor.sessionId && makers && makers.has(actor.sessionId)) {
          const other = lane.owner && lane.owner !== actor.sessionId ? lane.ownerName || '?' : null;
          throw err('maker', E('maker', { id: c.id, owner: other }));
        }
        // 관리자가 워커 없이 스스로 한 일: 찍는 세션이 관리자이고 이 마일스톤에 이어진 일이 없는데 체크된 항목이 있다
        self = !!(actor.sessionId && lane.owner === actor.sessionId && lane.linked && !lane.linked(m.code) && m.items.some((it) => it.done));
      }
      const was = allBefore(m);
      Object.assign(c, { state, evidence: ev, by: human ? 'user' : actor.by, at: now, self, note });
      if (c.ready) c.ready = null; // P507: 판정이 났다(요청에 답함·막힘)
      if (op.op === 'critCheck') c.last = { state, note, at: now }; // 사람의 마지막 판정(에이전트가 다시 열어도 남는다)
      const what = op.op === 'critCheck' ? G('log.humanCheck', { ok: state === 'pass' }) : critText(LL, state);
      say(c.id, G('log.critMark', { id: c.id, what, n: ev.length, self, note: note ? clipS(note) : '' }));
      allPass(m, was);
      return { doc, result: { id: c.id, ms: m.code, state, self, evidence: ev.length, crit: critCounts(m) }, log };
    }
    case 'critReopen': {
      const f = needCrit(doc, op.id); const c = f.crit;
      const prev = c.state !== 'open' ? critText(LL, c.state) + (c.by ? '(' + (c.by === 'user' ? G('person') : '@' + c.by) + ')' : '') + (c.note ? ': ' + clipS(c.note, 80) : '') : null;
      keepHuman(c);
      Object.assign(c, { state: 'open', evidence: [], by: human ? 'user' : actor.by, at: now, self: false, note: null }); // 사람의 마지막 판정(last)은 지우지 않는다
      if (c.ready) c.ready = null; // P507: 다시 물으려면 plan ready
      say(c.id, G('log.critReopen', { id: c.id, prev }));
      return { doc, result: { id: c.id, ms: f.ms.code, state: 'open', crit: critCounts(f.ms) }, log };
    }
    // ---------- P507: 사람 확인 요청 ----------
    case 'ready': {
      const f = needCrit(doc, op.id); const c = f.crit; const m = f.ms;
      if (op.undo) {
        if (!c.ready) return { doc, result: { id: c.id, ms: m.code, ready: null, evidence: 0, undo: true, changed: false }, log };
        clearReady(c);
        say(c.id, G('log.readyOff', { id: c.id }));
        return { doc, result: { id: c.id, ms: m.code, ready: null, evidence: 0, undo: true, changed: true }, log };
      }
      if (c.who !== 'user') throw err('not_permitted', E('readyHead', { id: c.id }));
      if (c.state !== 'open') throw err('not_open', E('readyNotOpen', { id: c.id, state: critText(EL, c.state) }));
      const note = op.note === undefined ? (c.ready ? c.ready.note : null) : op.note == null || op.note === '' ? null : textOf(op.note, 'requestNote', PLAN.evidenceNoteMax);
      if (op.evidence != null) c.evidence = evidenceOf(op.evidence); // 주면 바꾼다, 안 주면 앞 요청의 근거 그대로
      c.ready = { at: now, by: actor.by, note };
      const n = (c.evidence || []).length;
      say(c.id, G('log.readyOn', { id: c.id, n, note: note ? clipS(note) : '' }));
      return { doc, result: { id: c.id, ms: m.code, ready: c.ready, evidence: n, undo: false, changed: true, focus: doc.focus === m.code }, log };
    }
    default: throw bad(E('unknownOp', { op: op && op.op }));
  }
}
// 여러 연산을 차례로(하나라도 실패하면 아무것도 바꾸지 않는다)
export function applyPlanOps(doc, ops, ctx = {}) { return inLang(ctx.lang, ctx.logLang, () => applyAll(doc, ops, ctx)); }
function applyAll(doc, ops, ctx) {
  let d = doc || emptyPlan();
  const results = [], log = [];
  for (const op of ops) { const r = applyPlanOp(d, op, ctx); d = r.doc; results.push({ op: op.op, ...r.result }); log.push(...r.log); }
  checkSize(d);
  return { doc: d, results, log };
}
export function docBytes(doc) { return Buffer.byteLength(JSON.stringify(doc), 'utf8'); }
function checkSize(doc) { const n = docBytes(doc); if (n > PLAN.docBytesMax) throw err('too_long', E('docTooBig', { kb: Math.round(n / 1024), max: PLAN.docBytesMax / 1024 }), { limit: PLAN.docBytesMax, now: n }); }

// ---------- 가져오기 검사 ----------
// 받은 JSON(설계 1.1 꼴) → 고른 문서. 문제가 있으면 모두 모아 bad_plan(problems 목록)으로 거절한다
// P513: lang = 오류·문제 글의 언어(빼면 ko)
export function validatePlanDoc(input, lang = 'ko') { return inLang(lang, lang, () => validateDoc(input)); }
function validateDoc(input) {
  const problems = [];
  const p = (m) => { if (problems.length < 30) problems.push(m); };
  let raw = input;
  if (typeof raw === 'string') { try { raw = JSON.parse(raw.replace(/^﻿/, '')); } catch (e) { throw err('bad_plan', E('jsonBad', { msg: e.message }), { problems: ['JSON: ' + e.message] }); } }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw err('bad_plan', E('notObject'), { problems: [E('pNotObject')] });
  if (!['version', 'name', 'goal', 'metrics', 'milestones', 'focus'].some((k) => k in raw)) p(E('pNotPlan'));
  if (raw.version != null && Number(raw.version) !== PLAN_VERSION) p(E('pVersion', { v: PLAN_VERSION, got: raw.version }));
  const out = emptyPlan();
  const str = (v, what, max, multi = false) => {
    if (v == null || v === '') return null;
    if (typeof v !== 'string' && typeof v !== 'number') { p(E('pNotText', { what })); return null; }
    const s = multi ? block(v) : oneLine(v);
    if (s.length > max) p(E('pTooLong', { what, n: s.length, max }));
    return s || null;
  };
  out.goal = str(raw.goal, 'goal', PLAN.goalMax);
  const metrics = raw.metrics == null ? [] : Array.isArray(raw.metrics) ? raw.metrics : (p(E('pArray', { what: 'metrics' })), []);
  if (metrics.length > PLAN.metricsMax) p(E('pCount', { what: 'metrics', n: metrics.length, max: PLAN.metricsMax }));
  const mids = new Set();
  metrics.slice(0, PLAN.metricsMax).forEach((m, i) => {
    if (!m || typeof m !== 'object') return p(E('pAtNotObject', { at: 'metrics[' + i + ']' }));
    const name = str(m.name, 'metrics[' + i + '].name', PLAN.metricNameMax);
    if (!name) p(E('pNoName', { at: 'metrics[' + i + ']' }));
    let id = m.id != null ? String(m.id).trim() : '';
    if (!id || mids.has(id) || !/^[A-Za-z0-9_-]{1,16}$/.test(id)) { let n = 1; while (mids.has('m' + n)) n++; id = 'm' + n; }
    mids.add(id);
    out.metrics.push({ id, name: name || '?', target: str(m.target, 'metrics[' + i + '].target', PLAN.metricValueMax), now: str(m.now, 'metrics[' + i + '].now', PLAN.metricValueMax), unit: str(m.unit, 'metrics[' + i + '].unit', PLAN.metricValueMax) });
  });
  const mss = raw.milestones == null ? [] : Array.isArray(raw.milestones) ? raw.milestones : (p(E('pArray', { what: 'milestones' })), []);
  if (mss.length > PLAN.milestonesMax) p(E('pCount', { what: 'milestones', n: mss.length, max: PLAN.milestonesMax }));
  const codes = new Set(), ids = new Set();
  mss.slice(0, PLAN.milestonesMax).forEach((m, i) => {
    const at = 'milestones[' + i + ']';
    if (!m || typeof m !== 'object') return p(E('pAtNotObject', { at }));
    const code = String(m.code ?? '').trim();
    if (!code || code.length > PLAN.codeMax || !CODE_RE.test(code)) p(E('pCode', { at, code, max: PLAN.codeMax }));
    if (codes.has(code.toLowerCase())) p(E('pCodeTwice', { at, code }));
    codes.add(code.toLowerCase());
    const title = str(m.title, at + '.title', PLAN.titleMax);
    if (!title) p(E('pNoTitle', { at }));
    const state = m.state == null ? 'open' : String(m.state);
    if (!MS_STATES.includes(state)) p(E('pMsState', { at, state }));
    const items = m.items == null ? [] : Array.isArray(m.items) ? m.items : (p(E('pArray', { what: at + '.items' })), []);
    if (items.length > PLAN.itemsMax) p(E('pCount', { what: at + '.items', n: items.length, max: PLAN.itemsMax }));
    const ms = { code, title: title || code, purpose: str(m.purpose, at + '.purpose', PLAN.textBlockMax, true), doneWhen: str(m.doneWhen, at + '.doneWhen', PLAN.textBlockMax, true), state: MS_STATES.includes(state) ? state : 'open', doneAt: state === 'done' ? (Number(m.doneAt) > 0 ? Number(m.doneAt) : null) : null, items: [] };
    let maxNo = 0;
    const pending = [];
    items.slice(0, PLAN.itemsMax).forEach((it, j) => {
      const ia = at + '.items[' + j + ']';
      if (!it || typeof it !== 'object') return p(E('pAtNotObject', { at: ia }));
      const text = str(it.text, ia + '.text', PLAN.itemTextMax);
      if (!text) p(E('pNoText', { at: ia }));
      const who = it.who == null ? 'head' : String(it.who).toLowerCase();
      if (!WHO.includes(who)) p(E('pWho', { at: ia, who: it.who }));
      let done = null;
      if (it.done != null && it.done !== false) {
        const d = it.done === true ? {} : it.done;
        if (typeof d !== 'object') p(E('pDone', { at: ia }));
        else done = { at: Number(d.at) > 0 ? Number(d.at) : null, by: d.by != null ? oneLine(d.by).slice(0, 64) || 'import' : 'import', via: VIAS.includes(d.via) ? d.via : 'import' };
      }
      // ID: "<코드>.<번호>". 맞지 않거나 겹치면 새로 매긴다
      let no = null;
      const mm = String(it.id ?? '').trim().match(/^(.+)\.(\d+)$/);
      if (mm && mm[1].toLowerCase() === code.toLowerCase() && !ids.has((code + '.' + Number(mm[2])).toLowerCase())) no = Number(mm[2]);
      const row = { id: null, text: text || '?', note: str(it.note, ia + '.note', PLAN.noteMax, true), who: WHO.includes(who) ? who : 'head', done, snoozeUntil: Number(it.snoozeUntil) > 0 ? Number(it.snoozeUntil) : null };
      if ('from' in it) row.from = str(it.from, ia + '.from', 64); // P503
      if (no != null && no > 0) { row.id = code + '.' + no; ids.add(row.id.toLowerCase()); maxNo = Math.max(maxNo, no); }
      pending.push(row);
      ms.items.push(row);
    });
    for (const row of pending) if (!row.id) { maxNo++; row.id = code + '.' + maxNo; ids.add(row.id.toLowerCase()); }
    const given = raw.nextItem && Number(raw.nextItem[code]);
    out.nextItem[code] = Math.max(maxNo + 1, given > 0 ? given : 1);
    // P503: 기준과 닫은 까닭(있는 칸만 옮긴다: 옛 문서는 바이트 그대로)
    if ('criteria' in m) {
      const crits = m.criteria == null ? [] : Array.isArray(m.criteria) ? m.criteria : (p(E('pArray', { what: at + '.criteria' })), []);
      if (crits.length > PLAN.critsMax) p(E('pCount', { what: at + '.criteria', n: crits.length, max: PLAN.critsMax }));
      ms.criteria = [];
      const cids = new Set(); let cmax = 0; const cpend = [];
      crits.slice(0, PLAN.critsMax).forEach((c, j) => {
        const ca = at + '.criteria[' + j + ']';
        if (!c || typeof c !== 'object') return p(E('pAtNotObject', { at: ca }));
        const text = str(c.text, ca + '.text', PLAN.critTextMax);
        if (!text) p(E('pNoText', { at: ca }));
        const who = c.who == null ? 'head' : String(c.who).toLowerCase();
        if (!WHO.includes(who)) p(E('pWho', { at: ca, who: c.who }));
        const state = c.state == null ? 'open' : String(c.state);
        if (!CRIT_STATES.includes(state)) p(E('pCritState', { at: ca, list: CRIT_STATES.join('·'), state }));
        const evs = c.evidence == null ? [] : Array.isArray(c.evidence) ? c.evidence : (p(E('pArray', { what: ca + '.evidence' })), []);
        if (evs.length > PLAN.evidenceMax) p(E('pCount', { what: ca + '.evidence', n: evs.length, max: PLAN.evidenceMax }));
        const evidence = [];
        evs.slice(0, PLAN.evidenceMax).forEach((e, k) => {
          const ea = ca + '.evidence[' + k + ']';
          if (!e || typeof e !== 'object' || !EVIDENCE_KINDS.includes(e.kind)) return p(ea + ': { kind: file | unit, ref, note }');
          const ref = str(e.ref, ea + '.ref', PLAN.evidenceRefMax);
          if (!ref) return p(E('pNoRef', { at: ea }));
          const why = badRef(e.kind, ref);
          if (why) return p(E('pEvRef', { at: ea, why, ref }));
          evidence.push({ kind: e.kind, ref, note: str(e.note, ea + '.note', PLAN.evidenceNoteMax) });
        });
        let no = null;
        const mm = String(c.id ?? '').trim().match(/^(.+)\.c(\d+)$/i);
        if (mm && mm[1].toLowerCase() === code.toLowerCase() && Number(mm[2]) > 0 && !cids.has(Number(mm[2]))) no = Number(mm[2]);
        const row = { id: no ? code + '.c' + no : null, text: text || '?', check: str(c.check, ca + '.check', PLAN.critTextMax), who: WHO.includes(who) ? who : 'head', state: CRIT_STATES.includes(state) ? state : 'open', evidence,
          by: c.by != null ? oneLine(c.by).slice(0, 64) || null : null, at: Number(c.at) > 0 ? Number(c.at) : null, self: c.self === true, note: str(c.note, ca + '.note', PLAN.evidenceNoteMax) };
        if (Number(c.snoozeUntil) > 0) row.snoozeUntil = Number(c.snoozeUntil);
        // P507: 확인 요청은 사람 몫 열린 기준에만 뜻이 있다(그 밖은 버린다). null 칸은 그대로 둔다(내보냈다 다시 가져와도 같게)
        if (c.ready && typeof c.ready === 'object') { if (row.who === 'user' && row.state === 'open') row.ready = { at: Number(c.ready.at) > 0 ? Number(c.ready.at) : null, by: c.ready.by != null ? oneLine(c.ready.by).slice(0, 64) || null : null, note: str(c.ready.note, ca + '.ready.note', PLAN.evidenceNoteMax) }; }
        else if ('ready' in c && c.ready == null) row.ready = null;
        if (c.last && typeof c.last === 'object' && CRIT_STATES.includes(c.last.state)) row.last = { state: c.last.state, note: str(c.last.note, ca + '.last.note', PLAN.evidenceNoteMax), at: Number(c.last.at) > 0 ? Number(c.last.at) : null }; // 사람의 마지막 판정
        if (no) { cids.add(no); cmax = Math.max(cmax, no); }
        cpend.push(row); ms.criteria.push(row);
      });
      for (const row of cpend) if (!row.id) { cmax++; while (cids.has(cmax)) cmax++; row.id = code + '.c' + cmax; cids.add(cmax); }
      const gc = raw.nextCrit && Number(raw.nextCrit[code]);
      if (!out.nextCrit) out.nextCrit = {};
      out.nextCrit[code] = Math.max(cmax + 1, gc > 0 ? gc : 1);
    }
    if ('closedWhy' in m) {
      const w = m.closedWhy;
      if (w == null) ms.closedWhy = null;
      else if (typeof w !== 'object') p(at + '.closedWhy: { why, open, by, at }');
      else ms.closedWhy = { why: str(w.why, at + '.closedWhy.why', PLAN.whyMax) || '', open: Array.isArray(w.open) ? w.open.map((x) => oneLine(x).slice(0, 24)).filter(Boolean).slice(0, PLAN.critsMax) : [], by: w.by != null ? oneLine(w.by).slice(0, 64) || null : null, at: Number(w.at) > 0 ? Number(w.at) : null };
    }
    out.milestones.push(ms);
  });
  if (raw.focus != null && raw.focus !== '') {
    const f = out.milestones.find((m) => m.code.toLowerCase() === String(raw.focus).trim().toLowerCase());
    if (!f) p(E('pFocus', { f: raw.focus })); else out.focus = f.code;
  } else out.focus = (out.milestones.find((m) => m.state === 'open') || {}).code || null;
  if ('nextCrit' in raw && !out.nextCrit) out.nextCrit = {};
  if (problems.length) throw err('bad_plan', E('problems', { n: problems.length, list: problems.slice(0, 5).join('; '), more: problems.length > 5 }), { problems });
  checkSize(out);
  return out;
}
// P503: 기준이 있는 레인(기준·닫은 까닭·사람의 표시). 에이전트는 이런 레인 위에 가져오지 못한다(plan-board). P509: 계약 칸은 걷었다
export function hasCriteria(doc) {
  if (!doc) return false;
  return doc.milestones.some((m) => (m.criteria || []).length || m.closedWhy);
}
// P503: 에이전트의 가져오기는 판정·사람의 표시를 파일에서 받지 않는다: 기준은 모두 열림(근거·by·at·메모 없음), 사람의 마지막 판정·미루기 없음,
//   기준이 있는 끝난 마일스톤은 closedWhy { why: 'import', open }. → 닫힌 마일스톤 코드들(lane_ms_forced)
export function agentImportDoc(doc, { now = Date.now(), by = null } = {}) {
  const forced = [];
  for (const m of doc.milestones) {
    if ('closedWhy' in m) delete m.closedWhy; // 파일의 닫은 까닭은 받지 않고 아래에서 판이 만든다
    if (!m.criteria) continue;
    for (const c of m.criteria) { Object.assign(c, { state: 'open', evidence: [], by: null, at: null, self: false, note: null }); delete c.last; delete c.snoozeUntil; delete c.ready; } // P507: 요청은 plan ready로만
    if (m.state === 'done' && m.criteria.length) { m.closedWhy = { why: 'import', open: m.criteria.map((c) => c.id), by, at: now }; forced.push(m.code); }
  }
  return forced;
}
// 가져오기 미리보기 수
export function importCounts(doc) {
  const items = doc.milestones.flatMap((m) => m.items);
  return { goal: doc.goal ? 1 : 0, metrics: doc.metrics.length, milestones: doc.milestones.length, items: items.length, user: items.filter((x) => x.who === 'user').length, checked: items.filter((x) => x.done).length, focus: doc.focus };
}

// ---------- 내보내기 ----------
// P513: lang = 부른 쪽의 언어(빼면 ko)
export function planMarkdown(doc, { name = null, lang = 'ko' } = {}) {
  const L = [];
  const M = (k, v) => tp(lang, k, v);
  L.push(M('mdTitle', { name }));
  L.push('');
  L.push(doc.goal || M('mdNoGoal'));
  if (doc.metrics.length) { L.push(''); L.push(M('mdMetrics')); L.push(''); for (const m of doc.metrics) L.push('- ' + m.name + ': ' + (m.now ?? '-') + ' → ' + (m.target ?? '-') + (m.unit ? ' ' + m.unit : '')); }
  for (const m of doc.milestones) {
    const c = msCounts(m);
    L.push('');
    L.push('## ' + m.code + ' ' + m.title + (m.state === 'done' ? M('mdDone') : '') + (doc.focus === m.code ? M('mdNow') : '') + ' · ' + c.done + '/' + c.total);
    if (m.purpose) { L.push(''); L.push(M('mdPurpose') + m.purpose); }
    if (m.doneWhen) { L.push(''); L.push(M('mdDoneWhen') + m.doneWhen); }
    if (m.criteria && m.criteria.length) { // P503
      L.push(''); L.push(M('mdCrits')); L.push('');
      for (const c of m.criteria) L.push('- [' + critLabel(c, lang) + '] ' + c.id + ' (' + (c.who === 'user' ? M('mdUser') : 'head') + ') ' + c.text + (c.check ? M('mdCheck') + c.check : '') + (c.evidence && c.evidence.length ? M('mdEvidence') + c.evidence.map((e) => e.ref).join(', ') : '') + (c.self ? M('mdSelf') : '') + (c.note ? M('mdNote') + c.note : '') + (critReady(c) && c.ready.note ? M('mdRequest') + c.ready.note : ''));
    }
    if (m.closedWhy) { L.push(''); L.push(M('mdClosed', { open: (m.closedWhy.open || []).join(', '), why: m.closedWhy.why || M('closedByHuman') })); }
    if (m.items.length) L.push('');
    for (const it of m.items) L.push('- [' + (it.done ? 'x' : ' ') + '] ' + it.id + ' (' + (it.who === 'user' ? M('mdUser') : 'head') + ') ' + it.text + (it.note ? ' — ' + it.note.replace(/\n/g, ' ') : '') + (it.from ? ' (← ' + it.from + ')' : ''));
  }
  return L.join('\n') + '\n';
}
// P507: 기준 상태 글. 사람 몫 열린 기준은 요청 전 / 확인 요청(plan show와 같은 말)
export const critLabel = (c, lang = 'ko') => (c.who === 'user' && c.state === 'open' ? critText(lang, 'open') + '·' + tc(lang, c.ready ? 'askReq' : 'askBefore') : critText(lang, c.state));
