// P421 할 일 정리(todo-tidy.mjs) 프롬프트의 언어별 줄. 프롬프트는 영어 하나이고, 카드 글을 판 언어로 쓰라는 줄과 그 언어의 보기 꼴만 다르다.
// ko 값의 한글(보기 "진행"·"보류", "X 정하기", " (권장)")은 한국어 판 카드의 꼴이다.
export const TEXTS = {
  en: {
    proceed: 'A sentence like "tell me after you review it and I will proceed/upload" IS a decide card: question = the pending action in a few words, options ["Proceed","Hold"].',
    open: '("Decide: X", options from the item, " (recommended)" on the recommended one); if that makes over 3 cards, ONE card "Decide n open items: A · B" with each item and its recommendation in context.',
    lang: 'Write question, options and context in English (the language of the human reader), even when the reply is in another language. Translate; do not copy non-English text.',
    question: '- question: one short line in English, stating what the human should decide/do/check',
    options: '- options: decide only, 2-4 short labels: choices or proposals offered (numbered ways, A/B, a recommendation and its alternatives), " (recommended)" on the recommended one; else []',
    rec: ' (recommended)', // 추천 보기 꼬리(parseTidy가 맞춘다, texts/decisions.mjs open.rec와 같은 꼴)
  },
  ko: {
    proceed: 'A sentence like "tell me after you review it and I will proceed/upload" IS a decide card: question = the pending action in a few words, options ["진행","보류"].',
    open: '("X 정하기", options from the item, " (권장)" on the recommended one); if that makes over 3 cards, ONE card "열린 결정 n개 정하기: A · B" with each item and its recommendation in context.',
    lang: 'Write question, options and context in Korean (the language of the human reader), even when the reply is in another language. Translate; keep commands, file names and code as they are.',
    question: '- question: one short line in Korean, stating what the human should decide/do/check',
    options: '- options: decide only, 2-4 short labels: choices or proposals offered (numbered ways, A안/B안, a recommendation and its alternatives), " (권장)" on the recommended one; else []',
    rec: ' (권장)',
  },
};
