// "내 대화"의 질문 상자(TalkAsk.jsx, MobileTalks.jsx)의 셈: 질문의 열쇠, 접은 질문 기억, 터미널 질문에 직접 쓴 답을 보낼 수 있는가. 순수 함수만(단위 시험 app/test/ask-box-lib.test.mjs)
// 열쇠는 질문마다 다르다: 다른 질문이 오면 접힘도 쓰던 답도 따라가지 않는다
export const cardKey = (card) => `ask:c:${card.id}`;
export const askKey = (sessionId, a) => `ask:t:${sessionId}:${(a && (a.toolUseId || a.since)) || ''}`;

// 접은 질문(이 기기, localStorage) { 열쇠: 접은 때 }. 답한 질문을 따로 지우지 않으므로 오래된 것부터 버린다
export const FOLD_KEY = 'mt.talkAskFold', FOLDS_MAX = 60;
export function readFolds(raw) {
  let v = null; try { v = JSON.parse(raw || '{}'); } catch {}
  return v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter(([, at]) => Number(at) > 0)) : {};
}
export function putFold(folds, key, on, now = Date.now()) {
  const out = { ...folds }; if (on) out[key] = now; else delete out[key];
  return Object.fromEntries(Object.entries(out).sort((a, b) => b[1] - a[1]).slice(0, FOLDS_MAX));
}

// 터미널 질문에 직접 쓴 답을 보낼 수 있는가: 판의 답하기(backend/src/answer.mjs planAnswer)가 { choice: 보기 수 + 1, text }를 받는 때만.
// 온 글(phone.session의 questions)이 와야 안다: 줄의 짧은 글에는 questions가 없어 거짓이고, 여러 개 고르는 질문에 칸이 잠깐 비치지 않는다
const DIGIT_MAX = 9; // 번호 글쇠 하나로 고른다
export function canType(s, a) {
  if (!s || !a || a.kind !== 'question' || (s.kind || 'claude') !== 'claude' || s.hooked === false || s.billing === 'sdk' || s.state !== 'waiting') return false;
  const q = Array.isArray(a.questions) && a.questions.length === 1 ? a.questions[0] : null, n = q ? (q.options || []).length : 0;
  return n > 0 && n < DIGIT_MAX && !q.multiSelect;
}
// 카드 표시(toolUseId, since)를 함께 보낸다: 그 사이 질문이 바뀌었으면 판이 보내지 않는다(sameAsk)
export const typedAnswer = (sessionId, a, text) => ({ session: sessionId, choice: a.questions[0].options.length + 1, text, toolUseId: a.toolUseId || null, since: a.since || null });
