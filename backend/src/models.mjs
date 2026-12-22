// P41: 판이 띄울 수 있는 모델의 목록(atrium models)과 모델 이름 풀기(atrium child --model).
// 목록은 두 곳에서 온다.
// - 런처(launchers.mjs): 이름, 하네스, 모델, 게이트웨이 경유 여부. 띄우는 명령은 atrium child <이름> --launcher <런처>.
// - 하네스가 아는 모델(HARNESSES의 models)과 짧은 별칭(opus, sonnet, haiku, fable). P72: Codex는 Codex의 모델 목록 캐시(codex-models.mjs)를 읽은 목록이다.
// 이름 풀기는 한 종류 안에서만 한다(종류를 주지 않으면 Claude Code). 정확한 이름(모델 ID, 런처 이름·ID)과 목록의 별칭만 맞고 대소문자만 가리지 않는다.
// 다른 종류의 정확한 이름이면 띄우지 않고 그 종류로 띄우는 명령(--kind)을, 모르는 이름이면 가까운 후보를 돌려준다. 비슷한 이름으로 조용히 띄우지 않는다.
import { HARNESSES, harnessOf } from './launchers.mjs';
import { launcherOrch } from './orchestration.mjs'; // P296
import { RELAY_PLACEHOLDER } from './auth-relay-core.mjs'; // P359: 옛 API 런처(P363: 목록에서 뺀다)
import { makeT } from './texts/index.mjs';
import { TEXTS } from './texts/models.mjs'; // P419: 한 줄 설명·명령의 이름 자리(en·ko)

const T = makeT(TEXTS, 'models');

// 짧은 별칭. opus·sonnet·haiku는 Claude Code가 아는 별칭이라 그대로 넘기고, fable은 전체 ID로 푼다
export const CLAUDE_ALIASES = { fable: 'claude-fable-5-2' };
// K10: Claude Code의 온전한 모델 ID 꼴(claude-<계열>-<숫자>[-<숫자>][-<날짜>][[1m]]). 종류를 주지 않았으면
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
// 셸에서 그대로 칠 수 있게: [ ] 같은 글자가 있으면 큰따옴표로 묶는다(Bash가 [1m]을 파일 이름 맞춤으로 읽지 않게)
const q = (s) => (SAFE_REF.test(s) ? s : `"${s}"`);
const launcherRef = (l) => (SAFE_REF.test(l.name) ? l.name : l.id);
const norm = (s) => String(s || '').toLowerCase().replace(/[\s_\-.]+/g, '');
// 같은 모델을 가리키는 줄(런처와 하네스)끼리 후보에서 하나로 본다
const targetOf = (harness, model) => { const m = String(model || '').toLowerCase(); return `${harness}:${(CLAUDE_ALIASES[m] || m).toLowerCase()}`; };
const tokens = (s) => String(s || '').toLowerCase().split(/[\s_\-./()[\]·,:]+/).filter(Boolean);
// 목록 만들기. launchers: 런처들
// harnessModels: 하네스별로 읽어 온 모델 목록 { codex: [...] }(P72). 없으면 HARNESSES의 고정 목록
// P419: lang(en|ko, 주지 않으면 ko)은 명령의 이름 자리 말(<name> | <이름>)
// K10: claudeSeen은 판의 Claude Code 세션이 쓰는 모델 ID(기록에서 읽은 것)
export function buildCatalog({ launchers = [], harnessModels = {}, claudeSeen = [], lang = 'ko' } = {}) {
  const entries = [];
  const ph = T(lang, 'namePh');
  for (const l of launchers) {
    const h = harnessOf(l.harness);
    if (!AGENT_HARNESS(h)) continue;
    if (l.unusable || (l.harness === 'claude' && l.env && Object.values(l.env).some((v) => String(v).includes(RELAY_PLACEHOLDER)))) continue; // P363: 쓸 수 없는 옛 API 런처
    entries.push({ source: 'launcher', harness: h.id, kind: h.kind, launcher: l.name, launcherId: l.id, model: l.model || '', gateway: (l.harness === 'claude' && l.env && l.env.ANTHROPIC_BASE_URL && !String(l.env.ANTHROPIC_BASE_URL).includes(RELAY_PLACEHOLDER) ? l.env.ANTHROPIC_BASE_URL : null), ...(h.sdk ? { billing: 'sdk' } : {}), target: targetOf(h.id, l.model), aliases: [], words: [l.name, l.model].filter(Boolean).join(' '), command: `atrium child ${ph} --launcher ${launcherRef(l)}`, startCommand: l.startCommand || '', orchestrates: launcherOrch(l, h.kind).orchestrates }); // P97: 실행 명령. P296: 자체 오케스트레이션
  }
  for (const h of Object.values(HARNESSES)) {
    if (h.sdk) continue; // P363: SDK 하네스 모델은 런처로만(모델 이름으로 돈이 드는 길을 고르지 않는다)
    const list = harnessModels[h.id] || h.models || [];
    for (const m of h.id === 'claude' ? claudeModels(list, launchers, claudeSeen) : list) {
      const aliases = Object.entries(CLAUDE_ALIASES).filter(([, v]) => h.id === 'claude' && v === m).map(([k]) => k);
      entries.push({ source: 'harness', harness: h.id, kind: h.kind, launcher: null, model: m, gateway: null, target: targetOf(h.id, m), aliases, words: [m, ...aliases].join(' '), command: h.id === 'claude' ? `atrium child ${ph} --model ${q(m)}` : `atrium child ${ph} --kind ${h.kind} --model ${q(m)}` });
    }
  }
  return { entries };
}

const same = (a, b) => !!a && String(a).toLowerCase() === b;
// 정확한 이름 하나에 맞는 줄. 순서: 런처 이름·ID → 모델 ID(게이트웨이가 필요한 런처 > 하네스 > 그 밖의 런처) → 별칭
function exactIn(entries, lq) {
  const byName = entries.find((e) => e.source === 'launcher' && (same(e.launcher, lq) || same(e.launcherId, lq)));
  if (byName) return { how: 'exact', entry: byName };
  // P359: API 크레딧 과금 런처는 런처 이름·ID로만 고른다(모델 이름으로 조용히 돈이 드는 길을 고르지 않는다)
  const ms = entries.filter((e) => !e.billing && same(e.model, lq));
  if (ms.length) return { how: 'exact', entry: ms.find((e) => e.source === 'launcher' && e.gateway) || ms.find((e) => e.source === 'harness') || ms[0] };
  const byAlias = entries.find((e) => e.aliases.some((a) => same(a, lq)));
  return byAlias ? { how: 'alias', entry: byAlias } : null;
}
// 모델 이름 → { ok, how: exact|alias|as-is, entry } | { ok: false, code: model_other_kind|model_unknown, kind, candidates, near(말한 종류 안의 가까운 것) }
export function resolveModel(query, catalog, { kind = null, lang = 'ko' } = {}) {
  const raw = String(query || '').trim(), lq = raw.toLowerCase();
  const want = kind || 'claude';
  const hit = exactIn(catalog.entries.filter((e) => e.kind === want), lq);
  if (hit) return { ok: true, ...hit };
  // K10: Claude Code의 온전한 ID는 목록에 없어도 이름 그대로 Claude Code로 넘긴다(Claude Code가 스스로 검사한다)
  if (want === 'claude' && CLAUDE_ID_RE.test(raw)) return { ok: true, how: 'as-is', entry: asIsClaude(raw, lang), unlisted: true };
  const kinds = [...new Set(catalog.entries.map((e) => e.kind))].filter((k) => k !== want);
  const others = kinds.map((k) => exactIn(catalog.entries.filter((e) => e.kind === k), lq)).filter(Boolean).map((h) => h.entry);
  // 가까운 것: 종류를 말했으면 그 종류에서만, 아니면 모든 종류에서(명령에 --kind가 붙어 있다)
  const near = nearest(raw, kind ? catalog.entries.filter((e) => e.kind === kind) : catalog.entries);
  if (others.length) return { ok: false, code: 'model_other_kind', kind: want, candidates: others, near: kind ? near : [] };
  return { ok: false, code: 'model_unknown', kind: want, candidates: near };
}
// K10: 목록에 없는 Claude Code 온전한 ID 한 줄(판이 이름 그대로 --model로 넘긴다)
function asIsClaude(m, lang) {
  return { source: 'harness', harness: 'claude', kind: 'claude', launcher: null, model: m, gateway: null, target: targetOf('claude', m), aliases: [], words: m, command: `atrium child ${T(lang, 'namePh')} --model ${q(m)}`, unlisted: true };
}

// 가까운 후보(낱말 겹침, 그다음 글자 거리). 같은 모델은 하나만, n개까지
export function nearest(query, entries, n = 5) {
  const qt = tokens(query).filter((t) => t.length > 1 && /[a-z]/.test(t)); const nq = norm(query); // 숫자 한두 글자("6", "1")는 겹침으로 세지 않는다
  const scored = entries.map((e) => {
    const et = new Set(tokens(e.words));
    const shared = qt.filter((t) => et.has(t) || [...et].some((x) => x.length > 2 && (x.startsWith(t) || t.startsWith(x)))).length;
    const dist = Math.min(...[e.launcher, e.model, ...e.aliases].filter(Boolean).map((k) => lev(nq, norm(k))));
    return { e, shared, dist };
  }).filter((x) => x.shared > 0 || x.dist <= Math.max(2, Math.floor(nq.length / 3)));
  scored.sort((a, b) => b.shared - a.shared || a.dist - b.dist);
  const out = []; const seen = new Set();
  for (const { e } of scored) { if (seen.has(e.target)) continue; seen.add(e.target); out.push(e); if (out.length >= n) break; }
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
  if (e.source === 'launcher') return `${T(lang, 'launcher', { launcher: e.launcher, harness: harnessLabel(e.harness) })}${e.orchestrates ? T(lang, 'orch') : ''}${e.startCommand ? T(lang, 'startCmd', { cmd: e.startCommand }) : ''}${T(lang, 'model', { model: e.model || T(lang, 'harnessDefault') })}${e.gateway ? T(lang, 'viaGateway', { gateway: e.gateway }) : ''}${e.billing === 'sdk' ? T(lang, 'sdk') : ''}`;
  return `${T(lang, 'harnessEntry', { label: HARNESSES[e.harness].label, model: e.model })}${e.aliases && e.aliases.length ? T(lang, 'aliases', { list: e.aliases.join(', ') }) : ['opus', 'sonnet', 'haiku'].includes(e.model) ? T(lang, 'ccAlias') : ''}`;
}
export const candidateLines = (list, lang = 'ko') => list.map((e) => `  - ${describeEntry(e, lang)}\n    ${e.command}`).join('\n');

