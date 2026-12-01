// P416 백엔드 글 사전: 에이전트·사람·봇이 읽는 판 글을 언어별로 둔다(판 언어 en 기본, ko).
// 영역마다 파일 하나(texts/<영역>.mjs)에 export const TEXTS = { en: { 열쇠: 글 | (vars) => 글 }, ko: { … } }를 두고 makeT(TEXTS, '<영역>')로 찾기 함수를 만든다.
//   영역별 파일이라 단위(워커)끼리 같은 사전 파일에서 겹치지 않는다. ko 값은 지금 한국어 글 그대로 옮긴다(한국어 판 사용자에게 바뀌는 것이 없게).
// 찾기: 그 언어에 열쇠가 없으면 en, en에도 없으면 던진다(p416 시험이 영역마다 en이 ko의 열쇠를 다 갖는지, en 값에 한글이 없는지 본다).
// 긴 안내문(스킬·판 안내문·merger 안내)은 열쇠 대신 언어별 통째 두 벌(x.md + x.ko.md, JS 상수 { en, ko })로 둔다.
// 언어 값은 lang.mjs(판 언어 boardLangOf, 세션 언어 sessionLangOf, CLI envLang)에서 받는다.
import { langOf } from '../lang.mjs';

export function makeT(texts, area = '?') {
  if (!texts || !texts.en) throw new Error(`texts ${area}: en 사전이 없다`);
  return function t(lang, key, vars = {}) {
    const l = langOf(lang);
    const book = texts[l] && Object.prototype.hasOwnProperty.call(texts[l], key) ? texts[l] : texts.en;
    if (!Object.prototype.hasOwnProperty.call(book, key)) throw new Error(`texts ${area}: 없는 열쇠 ${key}`);
    const v = book[key];
    return typeof v === 'function' ? v(vars || {}) : v;
  };
}
// 영역 사전 검사(시험): en에 한글이 든 값, ko에만 있는 열쇠
export function textProblems(texts, area = '?', { sample = {} } = {}) {
  const out = [];
  const HANGUL = /[\uAC00-\uD7A3\u3131-\u318E]/;
  for (const [k, v] of Object.entries(texts.en || {})) {
    const s = typeof v === 'function' ? String(v(sample[k] || new Proxy({}, { get: (_, p) => (p === Symbol.toPrimitive ? () => 'x' : 'x') }))) : String(v);
    if (HANGUL.test(s)) out.push(`${area}.en.${k}: 한글이 있다: ${s.slice(0, 80)}`);
  }
  for (const k of Object.keys(texts.ko || {})) if (!Object.prototype.hasOwnProperty.call(texts.en || {}, k)) out.push(`${area}: ko에만 있는 열쇠 ${k}(en에도 둔다)`);
  return out;
}
