// P416 판 언어 길: 판 설정 language(en 기본, ko) 하나가 창·에이전트에게 가는 글·CLI·봇의 언어를 정한다(2026-12-01 사용자 요청).
// - 판 언어: 판 설정 language. 창·트레이·휴대폰은 지금처럼 설정을 바로 따른다.
// - 세션 언어: 세션을 띄울 때의 판 언어를 세션 표(sessions.lang)에 둔다. 그 세션에 가는 안내문·스킬·판 알림·CLI 출력은 이 값을 따른다
//   (한 대화 안에서 말이 바뀌지 않게). 판 언어를 바꾸면 새로 띄우는 세션부터 따른다. 깨우기·되살리기(같은 대화)는 적힌 값을 쓴다.
//   P416 전에 띄운 세션(값 없음)은 한국어 안내문을 받았으므로 ko로 본다.
// - CLI: 판이 세션 env(설정 파일 env, 하네스 감싸개)에 ATRIUM_LANG을 넣는다(envLang).
// 이 모듈은 다른 판 모듈을 부르지 않는다(atrium-child 묶음에서도 쓸 수 있게).
export const LANGS = ['en', 'ko'];
export const DEFAULT_LANG = 'en';
// 언어 값 맞추기: ko만 ko, 그 밖(없음·모름)은 en
export const langOf = (v) => (String(v ?? '').trim().toLowerCase() === 'ko' ? 'ko' : DEFAULT_LANG);
// 판 언어: settings는 { get() } 또는 설정 값 객체. 읽지 못하면 en
export function boardLangOf(settings) {
  try { const v = settings && typeof settings.get === 'function' ? settings.get() : settings; return langOf(v && v.language); } catch { return DEFAULT_LANG; }
}
// 백엔드(b.features.settings)에서 판 언어
export const boardLangOfBackend = (b) => boardLangOf(b && b.features && b.features.settings);
// 세션 언어: 띄울 때 적은 값. 값이 없는 판 세션(P416 전에 띄움)은 한국어 안내문을 받았으니 ko, 판이 띄우지 않은 세션(가져온 세션)과 세션이 없으면 fallback(판 언어)
export const sessionLangOf = (s, fallback = DEFAULT_LANG) => (s && s.lang ? langOf(s.lang) : s && (s.origin || 'board') === 'board' ? 'ko' : langOf(fallback));
// CLI가 env에서 읽는 언어(ATRIUM_LANG, 옛 MTASK_LANG). 없으면 fallback
export const envLang = (env = {}, fallback = DEFAULT_LANG) => { const v = env.ATRIUM_LANG || env.MTASK_LANG; return v ? langOf(v) : fallback; };
