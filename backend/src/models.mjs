// P41: 판이 띄울 수 있는 모델의 목록(atrium models)과 말로 한 모델 이름 풀기(atrium child --model).
// 목록은 세 곳에서 온다.
// - 호출자(launchers.mjs): 이름, 하네스, 모델, 게이트웨이 경유 여부. 띄우는 명령은 atrium child <이름> --launcher <호출자>.
// - 하네스가 아는 모델(HARNESSES의 models)과 짧은 별칭(opus, sonnet, haiku, fable). P72: Codex는 Codex의 모델 목록 캐시(codex-models.mjs)를 읽은 목록이다.
// - 게이트웨이가 알려 주는 모델(gateways): P115 모델 연결이 채웠다. P255에서 연결을 걷어 내 판은 이제 빈 목록을 준다(출력 모양 source 'gateway', gateways는 P41 계약 그대로).
// 이름 풀기는 정확한 ID → 별칭 → 느슨한 맞춤(대소문자, 띄어쓰기·하이픈, "glm flash" ↔ glm-flash) 순서다. 같은 모델을 가리키는 줄이 여럿이면 하나로 본다(호출자 > 하네스 > 연결).
// 서로 다른 모델이 맞으면 띄우지 않고 후보를 돌려주고, 없으면 가까운 후보를 돌려준다. 모르는 이름으로 조용히 띄우지 않는다.
import { HARNESSES, harnessOf } from './launchers.mjs';
import { launcherOrch } from './orchestration.mjs'; // P296
import { RELAY_PLACEHOLDER } from './auth-relay-core.mjs'; // P359: 옛 API 런처(P363: 목록에서 뺀다)
import { makeT } from './texts/index.mjs';
import { TEXTS } from './texts/models.mjs'; // P419: 한 줄 설명·명령의 이름 자리(en·ko)

const T = makeT(TEXTS, 'models');

// 짧은 별칭. opus·sonnet·haiku는 Claude Code가 아는 별칭이라 그대로 넘기고, fable은 전체 ID로 푼다
export const CLAUDE_ALIASES = { fable: 'claude-fable-5-2' };
// K10: Claude Code의 온전한 모델 ID 꼴(claude-<계열>-<숫자>[-<숫자>][-<날짜>][[1m]]). 이 꼴은 다른 종류(pi의 anthropic/… 등)로 느슨하게 풀지 않고,
//   Claude Code 목록에 없어도 그대로 넘긴다(Claude Code가 스스로 검사한다). 게이트웨이 꼴(claude-fable-5-p08e)은 숫자가 아니라 들지 않는다
export const CLAUDE_ID_RE = /^claude-[a-z]+-\d+(?:-\d+)?(?:-\d{8})?(?:\[1m\])?$/i;
// K10: Claude Code 모델 목록 = 고정 목록 + Claude Code 런처에 등록된 ID + 판 세션에서 본 ID(seen). 같은 이름은 한 번
function claudeModels(base, launchers, seen) {
  const out = [...base];
  const have = new Set(out.map((m) => m.toLowerCase()));
  const extra = [...launchers.filter((l) => l.harness === 'claude').map((l) => l.model), ...seen].map((m) => String(m || '').replace(/\[1m\]$/i, ''));
  for (const m of extra) if (CLAUDE_ID_RE.test(m) && !have.has(m.toLowerCase())) { have.add(m.toLowerCase()); out.push(m); }
  return out;
}
const AGENT_HARNESS = (h) => h && h.id !== 'shell' && h.id !== 'command';
const SAFE_REF = /^[A-Za-z0-9._-]+$/;
const SOURCE_RANK = { launcher: 0, harness: 1, gateway: 2 };

// 셸에서 그대로 칠 수 있게: [ ] 같은 글자가 있으면 큰따옴표로 묶는다(Bash가 [1m]을 파일 이름 맞춤으로 읽지 않게)
const q = (s) => (SAFE_REF.test(s) ? s : `"${s}"`);
export const launcherRef = (l) => (SAFE_REF.test(l.name) ? l.name : l.id);
export const norm = (s) => String(s || '').toLowerCase().replace(/[\s_\-.]+/g, '');
const tokens = (s) => String(s || '').toLowerCase().split(/[\s_\-./()[\]·,:]+/).filter(Boolean);
// 말에 든 변형(1M 문맥, fast)
export function variantsOf(s) {
  const t = String(s || '').toLowerCase();
  const v = [];
  if (/\[1m\]|(^|[^a-z0-9])1m([^a-z0-9]|$)/.test(t)) v.push('1m');
  if (/(^|[^a-z])fast([^a-z]|$)/.test(t)) v.push('fast');
  return v;
}
const stripVariants = (s) => String(s || '').replace(/\[1m\]$/i, '').replace(/--fast$/i, '');

// 연결 모델 한 줄: display_name "glm-flash (zai) · Fast · 1M"이 있으면 그것을, 없으면 "<제공자>/<모델>" 모양의 ID를 읽는다
export function parseGatewayModel(m) {
  const id = String(m.id || '');
  const dn = String(m.display_name || '');
  const d = /^\s*([^()·]+?)\s*\(([^)]+)\)\s*(.*)$/.exec(dn);
  if (d) {
    const tail = d[3].toLowerCase();
    return { id, label: dn, base: d[1].trim(), provider: d[2].trim().toLowerCase(), variants: [...(/1m/.test(tail) ? ['1m'] : []), ...(/fast/.test(tail) ? ['fast'] : [])] };
  }
  const i = id.lastIndexOf('/');
  const raw = i >= 0 ? id.slice(i + 1) : id;
  return { id, label: dn || id, base: stripVariants(raw), provider: i >= 0 ? id.slice(0, i).toLowerCase() : (m.owned_by ? String(m.owned_by).toLowerCase() : ''), variants: variantsOf(raw) };
}

// 모델 이름이 가리키는 것(같은 모델을 가리키는 줄끼리 하나로 본다)
function targetOfModel(harness, model) {
  const m = String(model || '');
  return { target: `${harness}:${(CLAUDE_ALIASES[m.toLowerCase()] || m).toLowerCase()}`, base: m, provider: harness, variants: [] };
}

// 목록 만들기. launchers: 호출자들, gateways: [{ url(연결 base URL), connection, name, host(호출자), ok, models: [모델 목록의 data], why }](P115: 연결마다 하나)
// harnessModels: 하네스별로 읽어 온 모델 목록 { codex: [...] }(P72). 없으면 HARNESSES의 고정 목록
// P419: lang(en|ko, 주지 않으면 ko)은 명령의 이름 자리 말(<name> | <이름>)
// K10: claudeSeen은 판의 Claude Code 세션이 쓰는 모델 ID(기록에서 읽은 것)
export function buildCatalog({ launchers = [], gateways = [], harnessModels = {}, claudeSeen = [], lang = 'ko' } = {}) {
  const entries = [];
  const ph = T(lang, 'namePh');
  for (const l of launchers) {
    const h = harnessOf(l.harness);
    if (!AGENT_HARNESS(h)) continue;
    if (l.unusable || (l.harness === 'claude' && l.env && Object.values(l.env).some((v) => String(v).includes(RELAY_PLACEHOLDER)))) continue; // P363: 쓸 수 없는 옛 API 런처
    const t = targetOfModel(h.id, l.model || '');
    entries.push({ source: 'launcher', harness: h.id, kind: h.kind, launcher: l.name, launcherId: l.id, model: l.model || '', gateway: (l.harness === 'claude' && l.env && l.env.ANTHROPIC_BASE_URL && !String(l.env.ANTHROPIC_BASE_URL).includes(RELAY_PLACEHOLDER) ? l.env.ANTHROPIC_BASE_URL : null), ...(h.sdk ? { billing: 'sdk' } : {}), connection: null, keys: { exact: [l.name, l.id], exactModel: l.model ? [l.model] : [], alias: l.model ? [t.base] : [] }, ...t, words: [l.name, l.model, t.base].filter(Boolean).join(' '), command: `atrium child ${ph} --launcher ${launcherRef(l)}`, startCommand: l.startCommand || '', orchestrates: launcherOrch(l, h.kind).orchestrates }); // P97: 실행 명령. P296: 자체 오케스트레이션
  }
  for (const h of Object.values(HARNESSES)) {
    if (h.sdk) continue; // P363: SDK 하네스 모델은 런처로만(모델 이름으로 돈이 드는 길을 고르지 않는다)
    const list = harnessModels[h.id] || h.models || [];
    for (const m of h.id === 'claude' ? claudeModels(list, launchers, claudeSeen) : list) {
      const aliases = Object.entries(CLAUDE_ALIASES).filter(([, v]) => h.id === 'claude' && v === m).map(([k]) => k);
      entries.push({ source: 'harness', harness: h.id, kind: h.kind, launcher: null, model: m, gateway: null, keys: { exact: [], exactModel: [m], alias: aliases }, target: `${h.id}:${m.toLowerCase()}`, base: m, provider: h.id, variants: [], aliases, words: [m, ...aliases].join(' '), command: h.id === 'claude' ? `atrium child ${ph} --model ${q(m)}` : `atrium child ${ph} --kind ${h.kind} --model ${q(m)}` });
    }
  }
  const known = new Set(entries.filter((e) => e.source === 'harness').map((e) => e.model.toLowerCase()));
  const seen = new Set();
  for (const g of gateways) {
    if (!g.ok) continue;
    for (const raw of g.models || []) {
      const p = parseGatewayModel(raw);
      const sk = `${g.connection || g.url}|${p.id}`; // P115: 연결마다(같은 모델 ID가 다른 연결에도 있을 수 있다)
      if (!p.id || seen.has(sk)) continue;
      if (p.provider === 'anthropic' || known.has(stripVariants(p.id).toLowerCase())) continue; // 판이 연결 없이 띄우는 모델
      if (!g.host) continue; // 그 연결을 쓰는 런처가 없으면 띄울 하네스가 없다
      seen.add(sk);
      const hh = harnessOf(g.host.harness) || HARNESSES.claude;
      entries.push({ source: 'gateway', harness: hh.id, kind: hh.kind, launcher: null, host: g.host.name, hostId: g.host.id, model: p.id, label: p.label, gateway: g.url, connection: g.name || null, keys: { exact: [], exactModel: [p.id], alias: [`${p.base}${p.variants.includes('fast') ? '--fast' : ''}${p.variants.includes('1m') ? '[1m]' : ''}`, `${p.provider}/${p.base}`] }, target: `${p.provider}:${p.base.toLowerCase()}`, base: p.base, provider: p.provider, variants: p.variants, words: [p.base, p.provider, p.label].join(' '), command: `atrium child ${ph} --model ${q(p.id)}` });
    }
  }
  // P115: 같은 모델 ID를 여러 연결(하네스가 다른)이 알려 주면 명령에 --kind를 붙여 그 연결의 하네스로 띄우게 한다
  const viaConn = entries.filter((e) => e.source === 'gateway');
  for (const e of viaConn) if (viaConn.some((x) => x !== e && x.model === e.model && x.kind !== e.kind)) e.command = `atrium child ${ph} --kind ${e.kind} --model ${q(e.model)}`;
  return { entries, gateways: gateways.map((g) => ({ url: g.url, connection: g.name || null, protocol: g.protocol || null, host: g.host ? g.host.name : null, ok: !!g.ok, why: g.why || null, count: g.ok ? (g.models || []).length : 0 })) };
}

// 그 하네스 종류만(--kind를 준 경우)
const ofKind = (entries, kind) => (kind ? entries.filter((e) => e.kind === kind) : entries);
// 후보를 고른다: 말의 변형과 가장 가까운 줄만 남기고, 남은 줄이 한 모델을 가리키면 그 가운데 순위가 높은 줄
function pick(matches, qv, how) {
  const score = (e) => (e.source === 'launcher' ? qv.filter((v) => !e.variants.includes(v)).length : qv.filter((v) => !e.variants.includes(v)).length + e.variants.filter((v) => !qv.includes(v)).length);
  const min = Math.min(...matches.map(score));
  const best = matches.filter((e) => score(e) === min).sort((a, b) => SOURCE_RANK[a.source] - SOURCE_RANK[b.source]);
  const targets = [...new Set(best.map((e) => e.target))];
  if (targets.length === 1) return { ok: true, how, entry: best[0] };
  const one = new Map(); for (const e of best) if (!one.has(e.target)) one.set(e.target, e);
  return { ok: false, code: 'model_ambiguous', how, candidates: [...one.values()] };
}

// 말로 한 이름 → { ok, how: exact|alias|loose, entry } | { ok: false, code: model_ambiguous|model_unknown, candidates }
export function resolveModel(query, catalog, { kind = null, lang = 'ko' } = {}) {
  const raw = String(query || '').trim();
  const entries = ofKind(catalog.entries, kind);
  const lq = raw.toLowerCase();
  const qv = variantsOf(raw);
  // 1. 정확한 ID: 호출자 이름·ID, 모델 ID. 모델 ID가 같으면 게이트웨이가 필요한 호출자 > 하네스 > 게이트웨이 > 그 밖의 호출자
  const byName = entries.filter((e) => e.keys.exact.some((k) => k && k.toLowerCase() === lq));
  if (byName.length) return { ok: true, how: 'exact', entry: byName[0] };
  // P359: API 키 과금 런처는 런처 이름·ID로만 고른다(모델 이름으로 조용히 돈이 드는 길을 고르지 않는다)
  const paid = entries.filter((e) => !e.billing);
  // K10: Claude Code의 온전한 ID는 Claude Code 줄에서만 정확히 찾고, 없으면 이름 그대로 Claude Code로 넘긴다(pi 등으로 옮겨 가지 않는다)
  if ((!kind || kind === 'claude') && CLAUDE_ID_RE.test(raw)) {
    const cl = paid.filter((e) => e.kind === 'claude' && e.keys.exactModel.some((k) => k.toLowerCase() === lq));
    if (cl.length) return resolveByModel(raw, cl, { lq, qv });
    return { ok: true, how: 'as-is', entry: asIsClaude(raw, lang), unlisted: true };
  }
  return resolveByModel(raw, paid, { lq, qv });
}
// K10: 목록에 없는 Claude Code 온전한 ID 한 줄(판이 이름 그대로 --model로 넘긴다)
function asIsClaude(m, lang) {
  return { source: 'harness', harness: 'claude', kind: 'claude', launcher: null, model: m, gateway: null, keys: { exact: [], exactModel: [m], alias: [] }, target: `claude:${m.toLowerCase()}`, base: m, provider: 'claude', variants: [], aliases: [], words: m, command: `atrium child ${T(lang, 'namePh')} --model ${q(m)}`, unlisted: true };
}
// 판 번호: 잇단 숫자 낱말은 그 차례 그대로 이어져 있어야 맞는다("opus 5.5"가 낱말 opus·5만으로 claude-opus-5-6에 맞지 않게)
const numRuns = (ts) => ts.reduce((out, t, i) => { if (/^\d+$/.test(t)) { if (i && /^\d+$/.test(ts[i - 1])) out[out.length - 1].push(t); else out.push([t]); } return out; }, []);
const hasRun = (ts, run) => ts.some((_, i) => run.every((t, j) => ts[i + j] === t));
function resolveByModel(raw, entries, { lq, qv }) {
  const byModel = entries.filter((e) => e.keys.exactModel.some((k) => k.toLowerCase() === lq));
  if (byModel.length) {
    const rank = (e) => (e.source === 'launcher' ? (e.gateway ? 0 : 3) : SOURCE_RANK[e.source]);
    return { ok: true, how: 'exact', entry: byModel.sort((a, b) => rank(a) - rank(b))[0] };
  }
  // 2. 별칭(opus 등의 짧은 이름, 연결 모델의 이름과 <제공자>/<모델>)
  const byAlias = entries.filter((e) => e.keys.alias.some((k) => k && k.toLowerCase() === lq));
  if (byAlias.length) return pick(byAlias, qv, 'alias');
  // 3. 느슨한 맞춤: 변형 말("1m", "fast")을 뺀 나머지가 같거나(띄어쓰기·하이픈·점·대소문자 무시), 낱말이 모두 들어 있다
  const core = raw.replace(/\[1m\]/ig, ' ').replace(/(^|[\s_-])(1m|fast)(?=$|[\s_-])/ig, ' ');
  const nq = norm(core);
  const qt = tokens(core);
  if (nq) {
    const keysOf = (e) => [...e.keys.exact, ...e.keys.exactModel, ...e.keys.alias, e.base].filter(Boolean).map((k) => norm(stripVariants(k)));
    const strong = entries.filter((e) => keysOf(e).includes(nq));
    if (strong.length) return pick(strong, qv, 'loose');
    // P96: 제공자 앞머리(zai/, b.ai/)를 뗀 이름으로 한 번 더(제공자 이름이 붙은 모델 ID ↔ 말로 한 이름)
    const tail = (k) => k.slice(k.lastIndexOf('/') + 1);
    const strongTail = entries.filter((e) => keysOf(e).map(tail).includes(nq));
    if (strongTail.length) return pick(strongTail, qv, 'loose');
    const runs = numRuns(qt);
    const weak = entries.filter((e) => { const ts = tokens(e.words); const et = new Set(ts); return qt.length && qt.every((t) => et.has(t)) && runs.every((run) => hasRun(ts, run)); });
    if (weak.length) return pick(weak, qv, 'loose');
  }
  return { ok: false, code: 'model_unknown', candidates: nearest(raw, entries) };
}

// 가까운 후보(낱말 겹침, 그다음 글자 거리). 같은 모델은 하나만, n개까지
export function nearest(query, entries, n = 5) {
  const qt = tokens(query).filter((t) => t.length > 1 && /[a-z]/.test(t)); const nq = norm(query); // 숫자 한두 글자("6", "1")는 겹침으로 세지 않는다
  const scored = entries.map((e) => {
    const et = new Set(tokens(e.words));
    const shared = qt.filter((t) => et.has(t) || [...et].some((x) => x.length > 2 && (x.startsWith(t) || t.startsWith(x)))).length;
    const dist = Math.min(...[e.base, e.launcher, e.model].filter(Boolean).map((k) => lev(nq, norm(k))));
    return { e, shared, dist };
  }).filter((x) => x.shared > 0 || x.dist <= Math.max(2, Math.floor(nq.length / 3)));
  scored.sort((a, b) => b.shared - a.shared || a.dist - b.dist || SOURCE_RANK[a.e.source] - SOURCE_RANK[b.e.source]);
  const out = []; const seen = new Set();
  for (const { e } of scored) { if (seen.has(e.target) || e.variants.length) continue; seen.add(e.target); out.push(e); if (out.length >= n) break; }
  return out;
}
function lev(a, b) {
  if (a === b) return 0;
  const d = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0]; d[0] = i;
    for (let j = 1; j <= b.length; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = t; }
  }
  return d[b.length];
}

// 한 줄 설명(atrium models, 후보 목록). P419: lang(en|ko, 주지 않으면 ko)
const harnessLabel = (id) => (HARNESSES[id] ? HARNESSES[id].label : id);
export function describeEntry(e, lang = 'ko') {
  if (e.source === 'launcher') return `${T(lang, 'launcher', { launcher: e.launcher, harness: harnessLabel(e.harness) })}${e.orchestrates ? T(lang, 'orch') : ''}${e.startCommand ? T(lang, 'startCmd', { cmd: e.startCommand }) : ''}${T(lang, 'model', { model: e.model || T(lang, 'harnessDefault') })}${e.connection ? T(lang, 'conn', { conn: e.connection, gateway: e.gateway }) : e.gateway ? T(lang, 'viaGateway', { gateway: e.gateway }) : ''}${e.billing === 'sdk' ? T(lang, 'sdk') : ''}`;
  if (e.source === 'harness') return `${T(lang, 'harnessEntry', { label: HARNESSES[e.harness].label, model: e.model })}${e.aliases && e.aliases.length ? T(lang, 'aliases', { list: e.aliases.join(', ') }) : ['opus', 'sonnet', 'haiku'].includes(e.model) ? T(lang, 'ccAlias') : ''}`;
  return T(lang, 'gatewayEntry', { conn: e.connection || e.gateway, model: e.label || e.model, harness: harnessLabel(e.harness), host: e.host });
}
export const candidateLines = (list, lang = 'ko') => list.map((e) => `  - ${describeEntry(e, lang)}\n    ${e.command}`).join('\n');

