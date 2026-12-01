// P422: 판 글 열쇠({ key, vars }, msg.mjs)를 판 언어 글로 바꾼다. 사람 CLI·휴대폰·에이전트가 받는 오류·확인 message가 판 언어를 따르게.
// - 글은 창 사전(app/src/renderer/locales/en.js)을 그대로 읽는다(창과 같은 열쇠, 같은 글). 열쇠가 점 없는 이름이면 backend.<열쇠>, 점이 있으면 그 자리.
// - 한국어 판은 message를 바꾸지 않는다(지금 글 그대로: 백엔드가 지은 한국어 글). 영어 판에서 사전에 열쇠가 없으면 그대로 둔다.
// - 값 안의 { key, vars }는 먼저 바꾸고 배열은 쉼표로 잇는다(창 lib/i18n.js msgText와 같은 꼴). 단수·복수 { one, other }는 vars.n.
import en from '../../app/src/renderer/locales/en.js';
import { langOf } from './lang.mjs';
import { textOf } from './text-error.mjs';

function lookup(dict, key) {
  let v = dict;
  for (const part of String(key).split('.')) { if (v == null || typeof v !== 'object') return undefined; v = v[part]; }
  return v;
}
const plural = new Intl.PluralRules('en');
function pick(v, vars) {
  if (typeof v === 'string') return v;
  if (v && typeof v === 'object' && ('other' in v || 'one' in v)) {
    const n = Number(vars && (vars.n ?? vars.count));
    return v[Number.isFinite(n) ? plural.select(n) : 'other'] ?? v.other ?? v.one;
  }
  return undefined;
}
const fill = (s, vars) => s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] === undefined || vars[k] === null ? m : String(vars[k])));
const entry = (key) => { const k = String(key || ''); return k.includes('.') ? lookup(en, k) : lookup(en, 'backend.' + k); };
// 영어 글: 열쇠가 사전에 없으면 null
export function enText(msg) {
  if (msg == null) return '';
  if (Array.isArray(msg)) return msg.map((x) => enText(x) ?? '').join(', ');
  if (typeof msg !== 'object') return String(msg);
  if (!msg.key) return '';
  const vars = {};
  for (const [k, v] of Object.entries(msg.vars || {})) vars[k] = v && typeof v === 'object' ? (enText(v) ?? '') : v;
  const s = pick(entry(msg.key), vars);
  return s === undefined ? null : fill(s, vars);
}
export const hasKey = (key) => pick(entry(key), { n: 2 }) !== undefined;
// 판 API 오류 꼴(api.mjs errorPayload)의 message를 판 언어로. err에 글 열쇠(text-error.mjs textKey)가 있으면 그 사전으로(ko도 같은 글),
// 없고 창 열쇠만 있으면 영어 판에서 창 사전 글로
export function localizeError(payload, lang, err = null) {
  if (payload && err && err.textKey) { try { return { ...payload, message: textOf(langOf(lang), err.textKey, err.textVars || {}) }; } catch { return payload; } }
  if (!payload || !payload.key || langOf(lang) === 'ko') return payload;
  const s = enText({ key: payload.key, vars: payload.vars });
  return s ? { ...payload, message: s } : payload;
}
// 확인을 받는 결과(msg.mjs confirmResult)의 message를 판 언어로
export function localizeResult(r, lang) {
  if (!r || typeof r !== 'object' || !r.needsConfirm || !r.msg || langOf(lang) === 'ko') return r;
  const s = enText(r.msg);
  return s ? { ...r, message: s } : r;
}
