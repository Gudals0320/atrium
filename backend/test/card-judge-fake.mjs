// 시험용 가짜 판정 봇(card-answer.mjs가 부르는 할 일 정리 봇의 judge). fn(card, data, stage) → { verdict, quote?, why? } | 'answered' 등
// 근거 말(quote)을 주지 않으면 사람 글(없으면 세션의 답) 전체를 옮긴다. calls에 본 자료를 남긴다. off()로 앞의 봇(없음)으로 되돌린다
export function fakeJudge(b, fn = () => 'answered', { delay = 0, ask = async () => ({ fallback: 'fake' }) } = {}) {
  const prev = b.todoTidy; const calls = [];
  b.todoTidy = {
    on: () => true, ask,
    judge: async ({ prompt, wanted }) => {
      if (delay) await new Promise((r) => setTimeout(r, delay));
      if (!wanted()) return { fallback: 'gone', skipped: true };
      const data = JSON.parse(prompt.slice(prompt.lastIndexOf('DATA:\n') + 6)); // 자료는 JSON 한 줄이라 그 안의 줄바꿈은 \\n으로 적힌다
      const stage = 'agent_reply' in data ? 'after' : 'text';
      calls.push({ stage, data, prompt });
      const cards = data.cards.map((c) => { let v = fn(c, data, stage); if (typeof v === 'string') v = { verdict: v }; return { n: c.n, why: 'other', quote: data.human_message || data.agent_reply || '', ...v }; });
      return { raw: JSON.stringify({ cards }), harness: 'fake', model: 'fake', ms: 1 };
    },
  };
  return { calls, off: () => { b.todoTidy = prev; } };
}
