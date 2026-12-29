// "작업 완료": 끝났는데 사람이 아직 처리하지 않은 세션. PC·휴대폰의 내 대화, 위 알약, 휴대폰 홈이 같은 것을 쓴다(단위 시험 app/test/my-talks-lib.test.mjs).
// ★ 세션은 판이 싣는 doneAt(끝난 답의 때, backend/src/session-done.mjs)을 본다: 보기만 해서는 꺼지지 않고, 사람이 글을 보내거나 "확인"을 눌러야 꺼진다.
// ★가 아닌 세션은 전처럼 안 본 턴(unseen)이다

// 일 부모: 판 요약은 branch(일 관계, 동료·독립은 부모가 아니다), 휴대폰 줄은 up(계보 부모와 다를 때만 실린다), 둘 다 없으면 계보 부모
export const bossOf = (s) => (s.branch && typeof s.branch === 'object' ? (s.branch.child ? s.branch.parentSessionId || null : null) : s.up !== undefined ? s.up : s.parentSessionId || null);
// 일하는 하위 워커 수(몇 단계 아래든) → Map(세션 → 수). 일하는 것은 제 상태가 working인 세션뿐이다
export function crewCounts(sessions) {
  const all = new Map(), out = new Map(); for (const s of sessions) if (s) all.set(s.sessionId, s);
  for (const s of all.values()) {
    if (s.state !== 'working') continue;
    const seen = new Set([s.sessionId]);
    for (let p = bossOf(s); p && !seen.has(p); p = all.has(p) ? bossOf(all.get(p)) : null) { seen.add(p); out.set(p, (out.get(p) || 0) + 1); }
  }
  return out;
}
// 판(사이드바·캔버스)의 점과 테두리에 연보라를 켤까: ★는 처리할 때까지(doneAt), 나머지는 볼 때까지(unseen)
export const isReview = (s) => !!s && !!(s.channel ? s.doneAt : s.unseen);
const RESTING = new Set(['ready', 'shell_idle', 'sleeping']);
// crew: 일하는 하위 수. 하위가 일하는 동안 ★ 세션은 "하위 작업 중"이지 작업 완료가 아니다
export const isFinished = (s, crew = 0) => !!s && (s.channel ? !!s.doneAt && !(crew > 0) && !s.waking && RESTING.has(s.state) : !!s.unseen);
