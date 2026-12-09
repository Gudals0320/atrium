// 음성 받아쓰기 다듬기(Claude Haiku, Anthropic API 키). 로컬 엔진(Cohere Transcribe 2)이 확정한 글 토막을 Haiku가 받아
// 고유 이름·제품 이름·코드 식별자·명령의 표기만 바로잡는다(쿠더 → CUDA, 유시펙트 → useEffect). voice.mjs가 확정 글을 먼저 보낸 뒤 비동기로 부른다.
// - 설정 voiceFix(기본 끔)를 켜야만 돈다. 글이 이 PC 밖(Anthropic API)으로 나간다. 소리는 나가지 않는다
// - 키는 판 키 보관함의 ANTHROPIC_API_KEY, 없으면 판 백엔드 환경 변수(keys-api.mjs boardKeyValue). 값은 요청 머리에만 싣고 답·로그·판 기록에 내지 않는다
// - 생각 없음, 짧은 출력, 시간 상한(timeoutMs). 실패·시간 넘김·키 없음이면 원문을 그대로 둔다(받아쓰기를 막지 않는다)
// - 다듬은 글이 원문에서 너무 많이 바뀌면(용어가 아니라 한국어 문장이 바뀜) 버린다(fixGuard)
// - 로그에는 횟수·걸린 시간·성공/실패만 남기고 글은 남기지 않는다(voice.mjs 끝 줄)
// - 개발용 판만 ATRIUM_VOICE_FIX_URL로 가짜 API 주소를 받는다(backend.mjs)
// Anthropic SDK 대신 fetch로 부른다: 백엔드 의존성은 ws 하나다(BRIEF 구성)

import { TEXTS } from './texts/voice-fix.mjs';
import { priceOf } from './sdk-cost.mjs'; // 이번 달 다듬기 비용 추정(FixUsage)

export const VOICE_FIX_MODEL = 'claude-haiku-5-5';
export const VOICE_FIX_URL = 'https://api.anthropic.com/v1/messages';
export const VOICE_FIX_API_VERSION = '2026-10-21';
export const VOICE_FIX_KEY = 'ANTHROPIC_API_KEY';
export const VOICE_FIX_TIMEOUT_MS = 3500; // 한 토막 다듬기 상한
export const VOICE_FIX_WAIT_MS = 2500; // 멈춘 뒤(마지막 확정을 받은 뒤) 진행 중 다듬기를 기다리는 상한. 넘으면 원문으로 끝낸다
export const VOICE_FIX_MAX_CHARS = 800; // 이보다 긴 토막은 다듬지 않는다
export const CONTEXT_MAX_CHARS = 1400; // 문맥 칸 전체(약 400~500 토큰). 900자에서 판 어휘(모델·런처·하네스·다른 세션 이름)를 넣으려 늘렸다
export const NAMES_MAX_CHARS = 600; // 맞는 이름 칸(설정 voiceTerms) 상한
export const NAME_MAX_CHARS = 60; // 이름 하나의 상한(넘으면 버린다)
const BEFORE_MAX_CHARS = 300; // 같은 녹음의 앞 확정 글(읽기 전용)

// 지시문(고정)과 문맥 이름표는 texts/voice-fix.mjs(한국어 글 자리)
// 음성 언어가 English면 en, 그 밖(자동·한국어 등)은 한국어·영어 섞인 받아쓰기용 ko
const textsOf = (lang) => TEXTS[lang === 'en' ? 'en' : 'ko'];
export const VOICE_FIX_SYSTEM = TEXTS.ko.system;

const clipTo = (s, n) => { const t = String(s || ''); return t.length > n ? t.slice(0, n) : t; };
const esc = (s) => String(s || '').replace(/</g, '‹').replace(/>/g, '›'); // 태그 흉내를 막는다

// 문맥 글에서 용어 뽑기: 영문·숫자로 된 낱말(대문자·숫자·-_./가 섞이면 앞에), 흔한 영어 낱말은 뺀다
const STOP = new Set('the and for with this that you are was were have has had not but from into then than they them their there here what when where which who why how all any can could should would will just like also only some such more most very your our its it\'s use using used get got make made need needs let lets yes okay done file files line lines code test tests run runs see now new one two'.split(' '));
export function extractTerms(texts, max = 40) {
  const score = new Map();
  let order = 0;
  for (const raw of [].concat(texts || [])) {
    const s = String(raw || '');
    for (const m of s.matchAll(/[A-Za-z][A-Za-z0-9]*(?:[-_./+#][A-Za-z0-9]+)*/g)) {
      const w = m[0].replace(/[.]+$/, '');
      if (w.length < 3 || w.length > 40) continue;
      if (/^https?$/i.test(w) || STOP.has(w.toLowerCase())) continue;
      if (/^[A-Za-z]:?$/.test(w)) continue;
      const special = /[A-Z]/.test(w.slice(1)) || /^[A-Z]/.test(w) || /[0-9_./#+-]/.test(w);
      const cur = score.get(w) || { n: 0, special, at: order++ };
      cur.n++;
      score.set(w, cur);
    }
  }
  return [...score.entries()]
    .sort((a, b) => (b[1].special - a[1].special) || (b[1].n - a[1].n) || (a[1].at - b[1].at))
    .slice(0, max).map(([w]) => w);
}

// 맞는 이름 칸(설정 voiceTerms) 글 → 이름 목록. 줄이나 쉼표로 나누고, 앞뒤 빈칸을 떼고, 같은 이름(대소문자 무시)은 한 번, 너무 긴 이름은 버린다
export function parseNames(s, max = 40) {
  const out = []; const seen = new Set();
  for (const raw of String(s || '').split(/[\n,;]+/)) {
    const n = raw.replace(/\s+/g, ' ').trim();
    if (!n || n.length > NAME_MAX_CHARS || seen.has(n.toLowerCase())) continue;
    seen.add(n.toLowerCase()); out.push(n);
    if (out.length >= max) break;
  }
  return out;
}

// Claude 모델 ID → 사람이 말하는 이름(claude-fable-5-2 → Claude Fable 5.2). 꼴이 다르면 null
export function claudeModelName(id) {
  const m = /^claude-([a-z]+)-(\d+)(?:-(\d+))?$/i.exec(String(id || '').replace(/\[1m\]$/i, ''));
  if (!m) return null;
  return 'Claude ' + m[1][0].toUpperCase() + m[1].slice(1).toLowerCase() + ' ' + m[2] + (m[3] ? '.' + m[3] : '');
}

// 판 고정 어휘: 판이 아는 하네스 종류 이름(긴 이름 포함), 런처 이름, 모델 이름(Claude ID는 말하는 이름으로). 비밀·경로·인자는 넣지 않는다(이름만)
// harnesses: launchers.mjs HARNESSES 꼴 { id: { label, models } }, launchers: 런처 목록(이름·하네스·모델만 읽는다)
export const KIND_LONG_NAMES = { omo: 'Oh My OpenAgent', hermes: 'Hermes Agent', agy: 'Antigravity', dsh: 'DeepSeek' };
const NOT_AGENT = new Set(['shell', 'command']);
//   목록이 길면 Haiku가 목록 밖의 흔한 용어(TypeScript 등)를 덜 고친다(실평가: 이름 약 40개에서 용어 줄 바뀜 22→18/28). 그래서 판이 쓰는 것만 넣는다:
//   하네스 종류는 런처나 판 세션이 쓰는 종류(kinds, 주지 않으면 모두), Claude 모델은 계열 이름(Fable 등)과 계열마다 가장 새 이름 하나,
//   다른 하네스 모델은 런처에 적힌 것만(하네스 고정 목록은 넣지 않는다)
export function boardVocab({ harnesses = {}, launchers = [], kinds = null } = {}) {
  const out = ['Atrium'];
  const used = kinds ? new Set(kinds) : null;
  const claude = new Map(); // 계열 → { name, v }
  const model = (m, other) => {
    const s = String(m || '').trim();
    if (!s || s.length > NAME_MAX_CHARS) return;
    const c = /^claude-([a-z]+)-(\d+)(?:-(\d+))?$/i.exec(s.replace(/\[1m\]$/i, ''));
    if (c) { const fam = c[1].toLowerCase(); const v = Number(c[2]) * 100 + Number(c[3] || 0); const cur = claude.get(fam); if (!cur || v > cur.v) claude.set(fam, { name: claudeModelName(s), v }); return; }
    if (/^(haiku|sonnet|opus|fable)$/i.test(s)) { if (!claude.has(s.toLowerCase())) claude.set(s.toLowerCase(), { name: null, v: -1 }); return; }
    if (other && /[a-z]/i.test(s) && !/[\\/\s]/.test(s)) out.push(s);
  };
  for (const h of Object.values(harnesses)) {
    if (!h || NOT_AGENT.has(h.id) || (used && !used.has(h.id) && !used.has(h.kind))) continue;
    if (h.label) out.push(String(h.label).replace(/\s*\(.*\)$/, '')); // "DeepSeek (dsh)" → DeepSeek
    if (KIND_LONG_NAMES[h.id]) out.push(KIND_LONG_NAMES[h.id]);
    if (h.kind === 'claude') for (const m of h.models || []) model(m, false);
  }
  for (const l of launchers) {
    if (!l || NOT_AGENT.has(l.harness) || l.unusable) continue;
    if (l.name && String(l.name).length <= NAME_MAX_CHARS) out.push(String(l.name));
    model(l.model, true);
  }
  for (const [fam, c] of claude) { out.push(fam[0].toUpperCase() + fam.slice(1)); if (c.name) out.push(c.name); }
  const seen = new Set();
  return out.filter((n) => { const k = n.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
}

// 문맥 묶음 → 글. ctx = { names: [], board: [], session, workspace, folder, terms: [], others: [] }
//   자리 우선순위(상한 CONTEXT_MAX_CHARS를 앞이 먼저 차지한다): 사람이 적은 맞는 이름(names) > 판 고정 어휘(board: 모델·런처·하네스) >
//   받는 세션·워크스페이스·폴더와 그 세션 최근 대화의 용어(terms) > 다른 세션·워크스페이스 이름(others). 넘치는 이름은 낱개로 버린다(가운데를 자르지 않는다).
//   같은 이름(대소문자 무시)은 우선순위가 높은 칸에만 둔다.
//   보이는 순서는 맞는 이름, 받는 세션 줄들, 용어, 그다음 판 어휘와 다른 세션을 "참고 이름" 한 줄로 둔다. 판 어휘를 따로 앞줄에 두면
//   Haiku가 목록 밖의 한글 발음 용어(코이어 트랜스크라이브 투, 타입스크립트)를 덜 고쳤다(2026-12-10 실평가 39줄, 3회씩: 용어 줄 바뀜 옛 21~24/28,
//   앞줄 17~19, 뒤 한 줄 "판의 다른 이름(모델·런처·…)" 이름표 20~21, "참고 이름" 이름표 23)
export function contextText(ctx, lang = 'ko') {
  if (!ctx) return '';
  const LB = textsOf(lang);
  const seen = new Set();
  let left = CONTEXT_MAX_CHARS;
  const take = (arr, labelLen) => { // 우선순위대로 자리를 잡는다 → 담긴 이름들(esc 뒤)
    const items = [];
    let used = labelLen + 1;
    for (const v of arr || []) {
      const k = String(v || '').toLowerCase();
      if (!k || seen.has(k)) continue;
      const add = esc(v).length + (items.length ? 2 : 0);
      if (used + add > left) continue;
      seen.add(k); items.push(esc(v)); used += add;
    }
    if (items.length) left -= used;
    return items;
  };
  const names = take(ctx.names, LB.names.length);
  const board = take(ctx.board, LB.others.length);
  // 받는 세션·워크스페이스·폴더 줄은 목록에 같은 이름이 있어도 둔다(워크스페이스 atrium과 판 어휘 Atrium)
  const one = (label, v) => { if (!v) return null; seen.delete(String(v).toLowerCase()); return take([v], label.length).map((x) => label + x)[0] || null; };
  const session = one(LB.session, ctx.session);
  const workspace = one(LB.workspace, ctx.workspace);
  const folder = ctx.folder && ctx.folder !== ctx.workspace ? one(LB.folder, ctx.folder) : null;
  const terms = take(ctx.terms, LB.terms.length);
  const others = take(ctx.others, board.length ? 0 : LB.others.length); // 판 어휘와 한 줄이라 이름표는 한 번만 센다
  const lines = [];
  if (names.length) lines.push(LB.names + names.join(', '));
  for (const l of [session, workspace, folder]) if (l) lines.push(l);
  if (terms.length) lines.push(LB.terms + terms.join(', '));
  if (board.length || others.length) lines.push(LB.others + [...board, ...others].join(', '));
  return lines.join('\n');
}

export function buildRequest(text, { before = '', context = null, model = VOICE_FIX_MODEL, lang = 'ko' } = {}) {
  const ctx = contextText(context, lang);
  const b = clipTo(String(before || '').trim().slice(-BEFORE_MAX_CHARS), BEFORE_MAX_CHARS);
  const parts = [];
  if (ctx) parts.push('<context>\n' + ctx + '\n</context>');
  if (b) parts.push('<before>' + esc(b) + '</before>');
  parts.push('<input>' + esc(text) + '</input>');
  return {
    model,
    max_tokens: Math.min(1024, 96 + String(text).length * 3),
    thinking: { type: 'disabled' },
    system: textsOf(lang).system,
    messages: [{ role: 'user', content: parts.join('\n') }],
  };
}

// 답 글 정리: 앞뒤 빈칸, 모델이 되풀이한 <input> 태그나 감싼 따옴표를 뗀다
export function cleanOutput(out, input) {
  let t = String(out || '').trim();
  const o = t.match(/<output>([\s\S]*?)(?:<\/output>|$)/);
  if (o) t = o[1].trim();
  t = t.replace(/^<input>\s*/, '').replace(/\s*<\/input>$/, '').trim();
  for (const q of ['"', '“', '「', '`']) {
    const close = q === '“' ? '”' : q === '「' ? '」' : q;
    if (t.length > 1 && t.startsWith(q) && t.endsWith(close) && !String(input).trim().startsWith(q)) t = t.slice(1, -1).trim();
  }
  return t.replace(/‹/g, '<').replace(/›/g, '>');
}

const HANGUL = /[\uac00-\ud7a3\u3131-\u318e]/;
const HANGUL_G = /[\uac00-\ud7a3\u3131-\u318e]/g;
const LATIN_OR_DIGIT = /[A-Za-z0-9]/;

// 글자 단위 다른 덩어리(LCS). → [{ a, del, ins }] (a: 원문 자리)
export function charHunks(from, to) {
  const A = [...String(from)], B = [...String(to)];
  const n = A.length, m = B.length;
  const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const hunks = [];
  let i = 0, j = 0, cur = null;
  const flush = () => { if (cur) { hunks.push(cur); cur = null; } };
  while (i < n || j < m) {
    if (i < n && j < m && A[i] === B[j]) { flush(); i++; j++; continue; }
    if (!cur) cur = { a: i, del: '', ins: '' };
    if (j < m && (i >= n || dp[i][j + 1] >= dp[i + 1][j])) { cur.ins += B[j]; j++; }
    else { cur.del += A[i]; i++; }
  }
  flush();
  return { hunks, same: dp[0][0], n, m };
}

// 너무 많이 바뀐 결과를 거르는 막이 → { ok, text?, why?, partial? }
//   - 길이가 크게 달라지면 통째로 버린다
//   - 다른 덩어리마다 본다(사이 한 글자 이하로 붙은 덩어리는 하나로: 파이토워치를 → PyTorch를 같은 조사 맞춤). 받는 덩어리는 새 글에 영문·숫자가 든 것(용어)과
//     띄어쓰기·문장부호만 바뀐 것이다. 한글을 한글로 바꿈(문장 고침), 한글을 지움, 한글을 덧붙임은 그 덩어리만 원문으로 둔다
//   - 받은 덩어리가 하나도 없으면 버린다(rejected)
export function fixGuard(from, to) {
  const f = String(from || ''), t = String(to || '');
  if (!t.trim()) return { ok: false, why: 'empty' };
  if (t === f) return { ok: true, same: true, text: f };
  if (t.length > f.length * 2.5 + 10 || t.length < f.length * 0.4) return { ok: false, why: 'length' };
  if (f.length > VOICE_FIX_MAX_CHARS) return { ok: false, why: 'long' };
  const { hunks } = charHunks(f, t);
  const merged = [];
  for (const h of hunks) {
    const last = merged[merged.length - 1];
    if (last && h.a - (last.a + last.del.length) <= 1) {
      const gap = f.slice(last.a + last.del.length, h.a);
      last.del += gap + h.del; last.ins += gap + h.ins;
    } else merged.push({ ...h });
  }
  let why = null, out = '', pos = 0, took = 0;
  for (const h of merged) {
    const delH = (h.del.match(HANGUL_G) || []).length;
    const insH = (h.ins.match(HANGUL_G) || []).length;
    const insTerm = LATIN_OR_DIGIT.test(h.ins);
    let bad = null;
    if (!insTerm && insH > 0 && delH > 0) bad = 'reworded'; // 한글 → 한글
    else if (!insTerm && delH > 0) bad = 'dropped'; // 한글을 지움
    else if (insH > delH + 1) bad = 'added'; // 한글을 덧붙임
    else if (insH > 0 && delH === 0) bad = 'added';
    out += f.slice(pos, h.a) + (bad ? h.del : h.ins);
    pos = h.a + h.del.length;
    if (bad) why = why || bad; else took++;
  }
  out += f.slice(pos);
  if (!took || out === f) return { ok: false, why: why || 'same' };
  return why ? { ok: true, text: out, partial: true, why } : { ok: true, text: out };
}

// 바뀐 낱말 짝(화면 표시용): 원문과 다듬은 글의 다른 덩어리 → [{ from, to }]
export function changedWords(from, to) {
  const f = String(from || ''), t = String(to || '');
  const { hunks } = charHunks(f, t);
  const out = [];
  let shift = 0;
  for (const h of hunks) {
    // 덩어리를 낱말 경계까지 넓힌다
    let a = h.a, b = h.a + h.del.length;
    while (a > 0 && !/\s/.test(f[a - 1])) a--;
    while (b < f.length && !/\s/.test(f[b])) b++;
    const ta = a + shift, tb = b + shift + h.ins.length - h.del.length;
    const pair = { from: f.slice(a, b), to: t.slice(ta, tb) };
    shift += h.ins.length - h.del.length;
    const last = out[out.length - 1];
    if (last && last.from === pair.from) { last.to = pair.to; continue; }
    if (pair.from !== pair.to) out.push(pair);
  }
  return out;
}

// ---------- 이번 달 다듬기 사용량(설정 › 음성) ----------
// 다듬기 호출마다 API가 돌려준 입력·출력 토큰만 달마다 모은다(글은 저장하지 않는다). 판 기록 meta VOICE_FIX_USAGE_META = { 'YYYY-MM': { n, in, out } }, 최근 USAGE_MONTHS달만 둔다.
// 금액은 추정이다: sdk-cost.mjs 가격표(공식 가격 페이지를 옮긴 표)의 claude-haiku-5-5 값(입력 $0.10, 출력 $0.50 / 백만 토큰)을 쓴다.
// 이 값은 2026-12-10에 claude-api 스킬의 모델 표(2026-11-03 캐시)와 맞춰 확인했다(VOICE_FIX_PRICE_CHECKED). 10만 토큰 넘는 프롬프트 값은 다듬기에 해당하지 않는다
export const VOICE_FIX_USAGE_META = 'voiceFix.usage';
export const VOICE_FIX_PRICE_CHECKED = '2026-12-10';
export const USAGE_MONTHS = 3;
export const monthOf = (t = Date.now()) => { const d = new Date(t); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); };
const prevMonthOf = (m) => { const [y, mo] = m.split('-').map(Number); return mo === 1 ? (y - 1) + '-12' : y + '-' + String(mo - 1).padStart(2, '0'); };
export class FixUsage {
  // get/set: 판 기록 meta 읽기·쓰기. now: 시험용 시계
  constructor({ get = () => null, set = () => {}, now = () => Date.now(), model = VOICE_FIX_MODEL } = {}) { Object.assign(this, { get, set, now, model }); }
  data() { const d = this.get(); return d && typeof d === 'object' ? d : {}; }
  add(tokens) {
    if (!tokens) return;
    const tin = Math.max(0, Number(tokens.in) || 0), tout = Math.max(0, Number(tokens.out) || 0);
    if (!tin && !tout) return;
    const d = { ...this.data() };
    const m = monthOf(this.now());
    const cur = d[m] || { n: 0, in: 0, out: 0 };
    d[m] = { n: cur.n + 1, in: cur.in + tin, out: cur.out + tout };
    for (const k of Object.keys(d).sort().slice(0, -USAGE_MONTHS)) delete d[k];
    this.set(d);
  }
  monthView(m, d) {
    const r = d[m];
    if (!r) return { month: m, n: 0, in: 0, out: 0, usd: 0 };
    // 달 합계에 costOf를 쓰면 10만 토큰 넘는 프롬프트 값(LONG_PRICES)이 붙는다. 다듬기 한 번은 그보다 훨씬 짧아 기본 값(입력·출력)만 곱한다
    const p = priceOf(this.model);
    const usd = p ? Math.round((r.in * p[0] + r.out * p[4]) / 1e6 * 1e6) / 1e6 : null;
    return { month: m, n: r.n, in: r.in, out: r.out, usd };
  }
  // → { month, n, in, out, usd, prev: {…} | null, model, priceChecked, estimate: true }
  view() {
    const d = this.data();
    const m = monthOf(this.now());
    const p = prevMonthOf(m);
    return { ...this.monthView(m, d), prev: d[p] ? this.monthView(p, d) : null, model: this.model, priceChecked: VOICE_FIX_PRICE_CHECKED, estimate: true };
  }
}

export class VoiceFixer {
  // enabled: () => bool(설정), key: async () => 값|null, url: 끝점(개발용 판은 가짜), fetchImpl: 시험용
  constructor({ enabled = () => false, key = async () => null, url = VOICE_FIX_URL, model = VOICE_FIX_MODEL, timeoutMs = VOICE_FIX_TIMEOUT_MS, fetchImpl = (...a) => fetch(...a), log = () => {}, lang = () => 'ko', onUsage = () => {} } = {}) {
    Object.assign(this, { enabled, key, url, model, timeoutMs, fetchImpl, log, lang, onUsage });
  }
  on() { try { return !!this.enabled(); } catch { return false; } }
  async hasKey() { try { return !!(await this.key()); } catch { return false; } }
  // → { status: 'changed'|'same'|'rejected'|'failed'|'timeout'|'no_key'|'skipped', text?, ms, why?, tokens? }
  async fix(text, { before = '', context = null } = {}) {
    const at = Date.now();
    const src = String(text || '').trim();
    const done = (r) => ({ ms: Date.now() - at, ...r });
    if (!src || src.length > VOICE_FIX_MAX_CHARS) return done({ status: 'skipped' });
    let key = null;
    try { key = await this.key(); } catch { key = null; }
    if (!key) return done({ status: 'no_key' });
    let lang = 'ko'; try { lang = this.lang(); } catch {}
    const body = buildRequest(src, { before, context, model: this.model, lang });
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), this.timeoutMs);
    let res, data;
    try {
      res = await this.fetchImpl(this.url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': VOICE_FIX_API_VERSION }, body: JSON.stringify(body), signal: ac.signal });
      if (!res.ok) { try { await res.text(); } catch {} return done({ status: 'failed', why: 'http_' + res.status }); }
      data = await res.json();
    } catch (e) {
      return done({ status: ac.signal.aborted ? 'timeout' : 'failed', why: ac.signal.aborted ? 'timeout' : 'network' });
    } finally { clearTimeout(timer); }
    const tokens = data && data.usage ? { in: data.usage.input_tokens || 0, out: data.usage.output_tokens || 0 } : null;
    if (tokens) { try { this.onUsage(tokens); } catch {} } // 과금된 호출은 결과(같음·거부·실패)와 상관없이 센다
    if (!data || data.stop_reason !== 'end_turn' || !Array.isArray(data.content)) return done({ status: 'failed', why: 'stop_' + (data && data.stop_reason || 'none'), tokens });
    const out = cleanOutput(data.content.filter((c) => c && c.type === 'text').map((c) => c.text).join(''), src);
    if (out === src) return done({ status: 'same', tokens });
    const g = fixGuard(src, out);
    if (!g.ok) return done({ status: 'rejected', why: g.why, tokens });
    return done({ status: 'changed', text: g.text, tokens, ...(g.partial ? { partial: g.why } : {}) });
  }
}
