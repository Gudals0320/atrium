// P420 판 알림·카드 글의 언어(영어 전환 U4): 글을 받는 쪽에 따라 고른다.
// - 세션에게 가는 글(판 알림, 에이전트 명령의 응답·오류): 그 세션의 언어(띄울 때 적은 sessions.lang, lang.mjs sessionLangOf). 세션을 모르면 판 언어.
// - 사람에게 가는 글(결정 카드, 창 오류, 소식): 판 언어(판 설정 language, en 기본).
import { sessionLangOf, boardLangOfBackend } from './lang.mjs';

// 판 언어. b는 백엔드(boardLang()이 있으면 그것) 또는 features.settings가 있는 객체. 시험의 가짜 판은 en
export function boardLang(b) {
  try { if (b && typeof b.boardLang === 'function') return b.boardLang(); } catch {}
  return boardLangOfBackend(b);
}
// 세션 언어. s는 세션 객체 또는 세션 ID(열린 세션, 없으면 저장된 행). 못 찾으면 판 언어
export function langFor(b, s) {
  let x = s;
  if (typeof s === 'string') {
    x = (b && b.sessions && typeof b.sessions.get === 'function' && b.sessions.get(s)) || null;
    if (!x) { try { x = b && b.store && typeof b.store.getSession === 'function' ? b.store.getSession(s) : null; } catch { x = null; } }
  }
  return sessionLangOf(x || null, boardLang(b));
}
