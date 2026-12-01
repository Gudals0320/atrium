// P304: atrium plan의 인자 풀기와 사람이 읽는 출력(설계 experiments/p301/p301-design.md 3절). 순수 함수라 단위 시험이 쉽다.
// CLI(bin/atrium-child.mjs)는 parsePlanArgs로 /branch/plan 요청 몸을 만들고, 응답을 planLines로 글로 바꾼다.
// P513: 글은 사전(texts/plan-cli.mjs, en·ko). 언어는 함수마다 lang 인자, 빼면 세션 env ATRIUM_LANG(envLang: 판이 세션을 띄울 때의 판 언어).
//   하네스 bin의 lib 묶음(P184)에 들어가므로 lang.mjs·texts/index.mjs·texts/plan-cli.mjs 밖의 판 모듈을 부르지 않는다
import { envLang } from './lang.mjs';
import { t as tc } from './texts/plan-cli.mjs';
const cliLang = () => envLang(typeof process !== 'undefined' && process.env ? process.env : {});
const T = (lang, key, vars) => tc(lang, key, vars);
// P504: 관리자가 보는 레인 안내 한 줄(lane-guide.mjs와 같은 사전 열쇠). LANE_GUIDE_HINT는 ko 글(옛 이름)
export const laneGuideHint = (lang = cliLang()) => T(lang, 'guideHint', { cmd: 'atrium guide lane' });
export const LANE_GUIDE_HINT = laneGuideHint('ko');
// P513: 두 언어의 도움말. PLAN_HELP는 이 프로세스의 env 언어 글(atrium help plan)
export const PLAN_HELPS = { en: T('en', 'help'), ko: T('ko', 'help') };
export const PLAN_HELP = PLAN_HELPS[cliLang()];

export const PLAN_WORDS = ['show', 'list', 'new', 'goal', 'metric', 'ms', 'focus', 'item', 'check', 'owner', 'status', 'import', 'export', 'log', 'drive', 'crit', 'pass', 'fail', 'block', 'reopen', 'ready']; // P501: drive. P503: 기준. P507: ready. P509: bound·stop·propose를 걷음
const VALUE = new Set(['target', 'now', 'unit', 'purpose', 'done-when', 'before', 'after', 'code', 'who', 'note', 'text', 'move', 'if-rev', 'lines', 'file', 'plan', 'new', 'why', 'check', 'evidence', 'from']);
const MULTI = new Set(['evidence']); // P503: 되풀이해 여럿
const BOOLS = new Set(['rm', 'done', 'reopen', 'undo', 'all', 'json', 'replace', 'dry', 'md', 'help', 'long']);
const usage = (m) => Object.assign(new Error(m), { usage: true });

// args: "plan" 뒤 낱말들 → { action, ops?, all, json, file?, replace, ifRev, dry, format, lines, help }
export function parsePlanArgs(args, lang = cliLang()) {
  const U = (k, v) => T(lang, k, v);
  const f = {}; const pos = [];
  for (let i = 0; i < args.length; i++) {
    const a = String(args[i]);
    if (a.startsWith('--') && a.length > 2) {
      const k = a.slice(2);
      if (BOOLS.has(k)) f[k] = true;
      else if (VALUE.has(k)) { if (i + 1 >= args.length) throw usage(U('needValue', { k })); const v = String(args[++i]); if (MULTI.has(k)) (f[k] ||= []).push(v); else f[k] = v; }
      else throw usage(U('unknownArg', { a }));
    } else pos.push(a);
  }
  const base = { json: !!f.json, help: !!(f.help || f.long), ...(f.plan !== undefined ? { plan: f.plan } : {}) };
  const word = pos[0] || 'show';
  if (base.help) return { ...base, action: 'help' };
  if (!PLAN_WORDS.includes(word)) throw usage(U('unknownWord', { list: PLAN_WORDS.join(', '), w: word }));
  const has = (k) => f[k] !== undefined;
  const opt = (k) => (has(k) ? f[k] : undefined);
  const op = (o) => ({ ...base, action: 'op', ops: [Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined))] });
  switch (word) {
    case 'show': return { ...base, action: 'show', all: !!f.all };
    case 'list': return { ...base, action: 'list', all: !!f.all };
    case 'new':
      if (!pos[1]) throw usage(U('u.newName'));
      return { ...base, action: 'new', name: pos.slice(1).join(' ') };
    case 'owner':
      if (!pos[1] || !pos[2]) throw usage(U('u.owner'));
      return { ...base, action: 'owner', plan: pos[1], owner: pos[2] };
    case 'status':
      if (!pos[1] || !pos[2]) throw usage(U('u.status'));
      if (!['active', 'paused', 'done', 'archived'].includes(pos[2])) throw usage(U('u.statusBad', { s: pos[2] }));
      return { ...base, action: 'status', plan: pos[1], status: pos[2] };
    case 'drive': // P501
      if (!['on', 'off'].includes(pos[1])) throw usage(U('u.drive'));
      return { ...base, action: 'drive', on: pos[1] === 'on' };
    case 'goal':
      if (f.rm) return op({ op: 'goal', text: null });
      if (!pos[1]) throw usage(U('u.goal'));
      return op({ op: 'goal', text: pos.slice(1).join(' ') });
    // ---------- P503: 기준 ----------
    case 'crit':
      if (!pos[1]) throw usage(U('u.crit'));
      if (f.rm) return op({ op: 'critRm', id: pos[1] });
      if (pos[2] !== undefined) {
        if (!has('check')) throw usage(U('u.critCheck'));
        return op({ op: 'crit', code: pos[1], text: pos.slice(2).join(' '), check: f.check, who: opt('who') });
      }
      return op({ op: 'critEdit', id: pos[1], text: opt('text'), check: opt('check'), who: opt('who') });
    case 'pass': case 'fail': case 'block':
      if (!pos[1]) throw usage(U('u.critId', { word }));
      return op({ op: word, id: pos[1], evidence: f.evidence, note: opt('note') });
    case 'reopen':
      if (!pos[1]) throw usage(U('u.reopen'));
      return op({ op: 'critReopen', id: pos[1] });
    case 'ready': // P507
      if (!pos[1]) throw usage(U('u.ready'));
      if (f.undo) return op({ op: 'ready', id: pos[1], undo: true });
      return op({ op: 'ready', id: pos[1], note: opt('note'), evidence: f.evidence });
    case 'metric': {
      if (!pos[1]) throw usage(U('u.metric'));
      if (f.rm) return op({ op: 'metricRm', metric: pos[1] });
      return op({ op: 'metric', name: pos[1], target: opt('target'), now: opt('now'), unit: opt('unit') });
    }
    case 'ms': {
      const code = pos[1];
      if (!code) throw usage(U('u.ms'));
      const acts = ['done', 'reopen', 'rm'].filter((k) => f[k]);
      if (acts.length > 1) throw usage(U('u.msOne'));
      if (acts[0] === 'done') return op({ op: 'msDone', code, why: opt('why') });
      if (acts[0] === 'reopen') return op({ op: 'msReopen', code });
      if (acts[0] === 'rm') return op({ op: 'msRm', code });
      return op({ op: 'ms', code, title: pos[2] !== undefined ? pos.slice(2).join(' ') : undefined, purpose: opt('purpose'), doneWhen: opt('done-when'), before: opt('before'), after: opt('after'), newCode: opt('code') });
    }
    case 'focus':
      if (!pos[1]) throw usage(U('u.focus'));
      return op({ op: 'focus', code: pos[1] });
    case 'item': {
      if (!pos[1]) throw usage(U('u.item'));
      if (f.rm) return op({ op: 'itemRm', id: pos[1] });
      if (pos[2] !== undefined) return op({ op: 'itemAdd', ms: pos[1], text: pos.slice(2).join(' '), who: opt('who'), note: opt('note'), from: opt('from') });
      return op({ op: 'itemEdit', id: pos[1], text: opt('text'), who: opt('who'), note: opt('note'), move: opt('move') });
    }
    case 'check': {
      const ids = pos.slice(1).flatMap((x) => x.split(',')).map((x) => x.trim()).filter(Boolean);
      if (!ids.length) throw usage(U('u.check'));
      return op({ op: f.undo ? 'uncheck' : 'check', ids });
    }
    case 'import':
      if (!pos[1] && !has('file')) throw usage(U('u.import'));
      return { ...base, action: 'import', file: pos[1] || f.file, replace: !!f.replace, ifRev: has('if-rev') ? Number(f['if-rev']) : undefined, dry: !!f.dry, ...(has('new') ? { new: f.new } : {}) };
    case 'export': return { ...base, action: 'export', format: f.md ? 'md' : 'json' };
    case 'log': return { ...base, action: 'log', lines: has('lines') ? Math.max(1, Math.min(500, Number(f.lines) || 20)) : 20 };
  }
  throw usage(U('u.usage'));
}

// ---------- 출력 ----------
// P513: 출력 함수는 모두 lang 인자(빼면 env 언어). 낱말·꼴은 사전, ko는 고치기 전 글 그대로
const viaText = (lang, v) => (['pc', 'remote', 'foryou', 'agent', 'import'].includes(v) ? T(lang, 'via.' + v) : v);
export function ago(at, now = Date.now(), lang = cliLang()) {
  if (!at) return '';
  const s = Math.max(0, Math.round((now - at) / 1000));
  return s < 60 ? T(lang, 'ago.s', { n: s }) : s < 3600 ? T(lang, 'ago.m', { n: Math.round(s / 60) }) : s < 86400 ? T(lang, 'ago.h', { n: Math.round(s / 3600) }) : T(lang, 'ago.d', { n: Math.round(s / 86400) });
}
const pad = (s, n) => { s = String(s); return s.length >= n ? s : s + ' '.repeat(n - s.length); };
const cnt = (c) => c.done + '/' + c.total;
// P500: w = 그 항목의 일 상태(plan-board view의 work 칸, lane-work.mjs). 없으면 옛 줄 그대로
const WORK_STATES = ['assigned', 'reported', 'merging', 'merged', 'failed', 'cancelled']; // P501: 창 사전과 같은 말(그 밖의 상태는 코드 그대로: 고치기 전과 같다)
const workWord = (lang, st) => (WORK_STATES.includes(st) ? T(lang, 'work.' + st) : st);
export const workText = (w, lang = cliLang()) => (w ? '@' + (w.to || '?') + ' ' + workWord(lang, w.state) + (w.units && w.units.length > 1 ? T(lang, 'workUnits', { n: w.units.length }) : '') + (w.reopened ? T(lang, 'workReopened', { n: w.reopened }) : '') : '');
function itemLine(it, w, lang) { return '  [' + (it.done ? 'x' : ' ') + '] ' + pad(it.id, 6) + ' ' + pad(it.who, 5) + ' ' + it.text + (w ? '  · ' + workText(w, lang) : '') + (it.note ? T(lang, 'memo') + it.note.replace(/\n/g, ' ') : '') + (it.from ? '   ← ' + it.from : ''); }
// P503: 기준 한 줄. 새 칸이 없는 마일스톤에는 나오지 않는다
const critWord = (lang, st) => T(lang, 'crit.' + st);
function critLine(c, lang) {
  const ev = (c.evidence || []).map((e) => (e.kind === 'unit' ? T(lang, 'evUnit') : '') + e.ref);
  return T(lang, 'critHead') + pad(c.id, 7) + ' [' + critLabel(c, lang) + '] ' + (c.who === 'user' ? T(lang, 'critPerson') : '') + c.text + (c.check ? T(lang, 'critCheck') + c.check : '') + (ev.length ? T(lang, 'critEv') + ev.join(', ') : '') + (c.self ? T(lang, 'critSelf') : '') + (c.state !== 'open' && c.by ? '  · ' + (c.by === 'user' ? T(lang, 'person') : '@' + c.by) : '') + (c.note ? T(lang, 'critNote') + c.note : '') + (c.last ? T(lang, 'critLast') + critWord(lang, c.last.state) + (c.last.note ? '(' + c.last.note + ')' : '') : '') + (c.ready && c.ready.note && c.state === 'open' && c.who === 'user' ? T(lang, 'critReq') + c.ready.note : '');
}
// P507: 사람 몫 열린 기준은 요청 전 / 확인 요청(plan.mjs critLabel과 같은 사전. 하네스 bin의 lib 묶음에 plan.mjs를 끌어들이지 않으려고 따로 둔다)
const critLabel = (c, lang) => (c.who === 'user' && c.state === 'open' ? critWord(lang, 'open') + '·' + T(lang, c.ready ? 'askReq' : 'askBefore') : critWord(lang, c.state));
function msBlock(m, c, { focus = false, work = null } = {}, lang) {
  const L = [];
  const cs = m.criteria || [];
  const cp = cs.filter((x) => x.state === 'pass').length;
  L.push((focus ? T(lang, 'focusNow') : '') + m.code + ' ' + m.title + '  ' + cnt(c) + (c.userLeft ? T(lang, 'userLeft', { n: c.userLeft }) : '') + (cs.length ? T(lang, 'crits', { p: cp, n: cs.length }) : '') + (m.state === 'done' ? T(lang, 'msDoneMark') : cs.length && cp === cs.length ? T(lang, 'critsAllPass', { code: m.code }) : c.allChecked ? T(lang, 'allChecked', { code: m.code }) : ''));
  if (m.purpose) L.push(T(lang, 'purpose') + m.purpose.replace(/\n/g, ' '));
  if (m.doneWhen) L.push(T(lang, 'doneWhen') + m.doneWhen.replace(/\n/g, ' '));
  for (const x of cs) L.push(critLine(x, lang)); // P503
  if (m.closedWhy) L.push(T(lang, 'closedWhy', { why: m.closedWhy.why || T(lang, 'closedByHuman'), open: (m.closedWhy.open || []).join(', ') }));
  for (const it of m.items) L.push(itemLine(it, work ? work[it.id] : null, lang));
  if (!m.items.length) L.push(T(lang, 'noItems', { code: m.code }));
  return L;
}
const metricText = (m) => m.name + ' ' + (m.now ?? '-') + ' → ' + (m.target ?? '-') + (m.unit || '');
const statusWord = (lang, st) => (['active', 'paused', 'done', 'archived'].includes(st) ? T(lang, 'status.' + st) : st);
const ownerText = (o, lang) => (o && o.name ? '@' + o.name + (o.open === false ? T(lang, 'closed') : '') : T(lang, 'noManager'));
export const laneHead = (x, lang = cliLang()) => '#' + x.no + ' ' + x.name + ' · ' + ownerText(x.owner, lang) + ' · ' + statusWord(lang, x.status);
// 레인 목록 한 줄
export function laneLine(l, lang = cliLang()) {
  const f = l.summary && l.summary.focus;
  return '  ' + laneHead(l, lang) + (l.mine ? T(lang, 'mine') : '') + ' · ' + (f ? T(lang, 'laneNow', { code: f.code, title: f.title, done: f.done, total: f.total }) + (f.userLeft ? T(lang, 'userN', { n: f.userLeft }) : '') : l.summary && l.summary.milestones.length ? T(lang, 'noFocus') : T(lang, 'noMs')) + (l.summary && l.summary.goal ? T(lang, 'goalTail') + l.summary.goal : '');
}
export function listLines(x, lang = cliLang()) {
  if (!x.lanes.length) return [T(lang, 'listEmpty', { ws: x.workspace || '-' })];
  return [T(lang, 'listHead', { n: x.lanes.length, ws: x.workspace || '-' }), ...x.lanes.map((l) => laneLine(l, lang)), T(lang, 'listShow')];
}
export function otherLine(changes, now, lang = cliLang()) {
  if (!changes || !changes.length) return null;
  const parts = changes.slice(-6).map((l) => l.summary + '(' + (l.by === 'user' ? (viaText(lang, l.via) || '?') : '@' + l.by + (l.manager === false ? T(lang, 'notMgrTag') : '')) + ', ' + ago(l.at, now, lang) + ')');
  return T(lang, 'others', { parts: parts.join(', '), more: changes.length > 6 ? changes.length - 6 : 0 });
}
const stallWhy = (lang, s) => T(lang, s.why === 'cap' ? 'stall.cap' : 'stall.none');
// atrium plan [show] 응답 → 줄들
export function showLines(x, lang = cliLang()) {
  if (x.pick) return [x.why, ...(x.lanes || []).map((l) => laneLine(l, lang))];
  const d = x.doc;
  const now = x.at || Date.now();
  const L = [T(lang, 'laneLabel') + laneHead(x, lang) + (x.manager ? T(lang, 'mine') : '') + (x.drive === false ? T(lang, 'driveOff') : '') + (x.stalled ? T(lang, 'stalled', { why: stallWhy(lang, x.stalled) }) : '')]; // P501
  if (!d.goal && !d.metrics.length && !d.milestones.length) { L.push(T(lang, 'emptyLane')); if (x.manager) L.push(laneGuideHint(lang)); return L; } // P504
  L.push(T(lang, 'goalLabel') + (d.goal || T(lang, 'noGoal')));
  if (d.metrics.length) L.push(T(lang, 'metricLabel') + d.metrics.map(metricText).join(' · '));
  const sum = x.summary;
  const byCode = new Map(sum.milestones.map((m) => [m.code, m]));
  if (x.all) {
    for (const m of d.milestones) { L.push(''); L.push(...msBlock(m, byCode.get(m.code), { focus: m.code === d.focus, work: x.work }, lang).map((l, i) => (i === 0 && m.code !== d.focus ? '      ' + l : l))); }
    L.push('');
    L.push('rev ' + x.rev + (x.updatedAt ? ' · ' + ago(x.updatedAt, now, lang) + (x.updatedBy ? ' ' + (x.updatedBy === 'user' ? T(lang, 'person') : '@' + x.updatedBy) : '') : ''));
  } else {
    const f = d.focus ? d.milestones.find((m) => m.code === d.focus) : null;
    if (f) { const b = msBlock(f, byCode.get(f.code), { focus: true, work: x.work }, lang); b[0] += '  rev ' + x.rev; L.push(...b); }
    else L.push(T(lang, 'nowNoFocus', { rev: x.rev }));
    const others = d.milestones.filter((m) => m.code !== d.focus);
    if (others.length) L.push(T(lang, 'otherMs', { list: others.map((m) => { const c = byCode.get(m.code); return m.code + (m.state === 'done' ? ' ✓' : ' ' + cnt(c)); }).join(' · ') }));
  }
  if (x.reopened) L.push(T(lang, 'reopened', { n: x.reopened })); // P500
  const h = otherLine(x.otherChanges, now, lang);
  if (h) L.push(h);
  if (!x.manager) L.push(T(lang, 'notMgrRead'));
  else L.push(laneGuideHint(lang)); // P504
  return L;
}
const notManager = (x, lang) => (x.manager === false ? [T(lang, 'notManager', { owner: x.lane && x.lane.owner ? '@' + x.lane.owner : T(lang, 'none') })] : []);
// 쓰기 응답 → 줄들. req: 보낸 요청
export function writeLines(x, req, lang = cliLang()) {
  if (req.action === 'new') return [T(lang, 'newLane', { no: x.plan.no, name: x.plan.name, owner: ownerText(x.plan.owner, lang) }), laneGuideHint(lang)]; // P504
  if (req.action === 'owner') return ['#' + x.plan.no + ' ' + x.plan.name + ' ' + x.log[0] + ' · rev ' + x.rev, ...notManager(x, lang), ...(x.mine ? [laneGuideHint(lang)] : [])]; // P504: 넘겨받았으면
  if (req.action === 'status') return ['#' + x.plan.no + ' ' + x.plan.name + ' ' + x.log[0] + ' · rev ' + x.rev, ...notManager(x, lang)];
  if (req.action === 'drive') return ['#' + x.plan.no + ' ' + x.plan.name + T(lang, 'drive', { on: x.drive, changed: x.changed }) + (x.plan.stalled ? T(lang, 'stalledShort', { why: stallWhy(lang, x.plan.stalled) }) : ''), ...notManager(x, lang)]; // P501
  const op = (req.ops && req.ops[0]) || {};
  const ch = (x.changed && x.changed[0]) || {};
  const rev = ' · rev ' + x.rev;
  const L = [];
  const msC = (c) => c.code + ' ' + c.done + '/' + c.total;
  if (op.op === 'check' || op.op === 'uncheck') {
    const on = op.op === 'check';
    const did = ch.items.filter((i) => i.changed).map((i) => i.id), same = ch.items.filter((i) => !i.changed).map((i) => i.id);
    L.push((did.length ? T(lang, 'didCheck', { ids: did.join(', '), on }) : T(lang, 'noChange')) + ' · ' + ch.milestones.map(msC).join(' · ') + rev);
    if (same.length) L.push(T(lang, 'sameCheck', { ids: same.join(', '), on }));
    for (const m of ch.milestones) if (on && m.allChecked) L.push(T(lang, 'allCheckedClose', { code: m.code }));
    return [...L, ...notManager(x, lang)];
  }
  if (op.op === 'itemAdd') return [T(lang, 'itemAdded', { id: ch.id, who: ch.who }) + ' · ' + ch.ms + ' ' + ch.done + '/' + ch.total + rev, ...notManager(x, lang)];
  if (op.op === 'msDone' || op.op === 'msReopen') return [T(lang, 'msDone', { code: ch.code, done: op.op === 'msDone' }) + ' · ' + ch.done + '/' + ch.total + rev, ...(ch.forced ? [T(lang, 'forced', { open: ch.forced.open.join(', ') })] : []), ...notManager(x, lang)];
  L.push((x.log && x.log.length ? x.log.join(' · ') : T(lang, 'noChange')) + rev);
  if (ch.renamed && Object.keys(ch.renamed).length) L.push(T(lang, 'renamed') + Object.entries(ch.renamed).map(([a, b]) => a + ' → ' + b).join(', '));
  if (op.op === 'ms' && ch.created && x.plan && x.plan.doc.focus === ch.code) L.push(T(lang, 'msFocus', { code: ch.code }));
  if (op.op === 'crit' && ch.who === 'user') L.push(T(lang, 'critUser', { id: ch.id })); // P507
  if (op.op === 'ready' && !op.undo && ch.changed) L.push(T(lang, 'readyDone', { id: ch.id, focus: !!ch.focus, ms: ch.ms }));
  if (op.op === 'ready' && op.undo && !ch.changed) L.push(T(lang, 'readyNone', { id: ch.id }));
  return [...L, ...notManager(x, lang)];
}
export function importLines(x, lang = cliLang()) {
  const what = T(lang, 'importWhat', { c: x.counts });
  if (x.dry) return [T(lang, 'dryHead') + what,
    x.newLane ? T(lang, 'dryNew', { name: x.newLane })
      : x.current ? T(lang, 'dryHas', { rev: x.current.rev, ms: x.current.milestones, items: x.current.items }) : T(lang, 'dryEmpty')];
  return [T(lang, 'imported', { tag: x.created ? T(lang, 'tagNew', { no: x.plan.no, name: x.plan.name }) : x.replaced ? T(lang, 'tagReplaced') : '', what, rev: x.rev }), ...notManager(x, lang)];
}
export function logLines(x, now = Date.now(), lang = cliLang()) {
  if (!x.rows.length) return [T(lang, 'logEmpty')];
  return [...x.rows].reverse().map((l) => pad(ago(l.at, now, lang), 7) + ' ' + (l.by === 'user' ? T(lang, 'person') : '@' + l.by) + '(' + (viaText(lang, l.via) || '?') + (l.manager === false ? T(lang, 'notMgrTag') : '') + ') ' + l.summary + '  rev ' + l.rev);
}
// atrium me: 내가 관리하는 레인 줄들
export function meLines(list, lang = cliLang()) {
  if (!list || !list.length) return [];
  return list.map((p) => T(lang, 'me', { head: '#' + p.no + ' ' + p.name + (p.status !== 'active' ? '(' + statusWord(lang, p.status) + ')' : ''), focus: p.focus ? p.focus + ' ' + (p.title || '') + ' ' + p.done + '/' + p.total + (p.userLeft ? T(lang, 'userN', { n: p.userLeft }) : '') : T(lang, 'noFocus'), name: p.name }));
}
