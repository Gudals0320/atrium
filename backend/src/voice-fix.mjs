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

export const VOICE_FIX_MODEL = 'claude-haiku-5-5';
export const VOICE_FIX_URL = 'https://api.anthropic.com/v1/messages';
export const VOICE_FIX_API_VERSION = '2026-10-21';
export const VOICE_FIX_KEY = 'ANTHROPIC_API_KEY';
export const VOICE_FIX_TIMEOUT_MS = 3500; // 한 토막 다듬기 상한
export const VOICE_FIX_WAIT_MS = 2500; // 멈춘 뒤(마지막 확정을 받은 뒤) 진행 중 다듬기를 기다리는 상한. 넘으면 원문으로 끝낸다
export const VOICE_FIX_MAX_CHARS = 800; // 이보다 긴 토막은 다듬지 않는다
const CONTEXT_MAX_CHARS = 900; // 문맥 칸 전체(수백 토큰 안)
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

// 문맥 묶음 → 글. ctx = { session, workspace, folder, terms: [] }
export function contextText(ctx, lang = 'ko') {
  if (!ctx) return '';
  const LB = textsOf(lang);
  const lines = [];
  if (ctx.session) lines.push(LB.session + esc(ctx.session));
  if (ctx.workspace) lines.push(LB.workspace + esc(ctx.workspace));
  if (ctx.folder && ctx.folder !== ctx.workspace) lines.push(LB.folder + esc(ctx.folder));
  if (ctx.terms && ctx.terms.length) lines.push(LB.terms + esc(ctx.terms.join(', ')));
  return clipTo(lines.join('\n'), CONTEXT_MAX_CHARS);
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

export class VoiceFixer {
  // enabled: () => bool(설정), key: async () => 값|null, url: 끝점(개발용 판은 가짜), fetchImpl: 시험용
  constructor({ enabled = () => false, key = async () => null, url = VOICE_FIX_URL, model = VOICE_FIX_MODEL, timeoutMs = VOICE_FIX_TIMEOUT_MS, fetchImpl = (...a) => fetch(...a), log = () => {}, lang = () => 'ko' } = {}) {
    Object.assign(this, { enabled, key, url, model, timeoutMs, fetchImpl, log, lang });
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
    if (!data || data.stop_reason !== 'end_turn' || !Array.isArray(data.content)) return done({ status: 'failed', why: 'stop_' + (data && data.stop_reason || 'none'), tokens });
    const out = cleanOutput(data.content.filter((c) => c && c.type === 'text').map((c) => c.text).join(''), src);
    if (out === src) return done({ status: 'same', tokens });
    const g = fixGuard(src, out);
    if (!g.ok) return done({ status: 'rejected', why: g.why, tokens });
    return done({ status: 'changed', text: g.text, tokens, ...(g.partial ? { partial: g.why } : {}) });
  }
}
