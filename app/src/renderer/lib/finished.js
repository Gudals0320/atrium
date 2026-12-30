// "작업 완료": 끝났고, 스스로 이어 가지 않고, 사람이 아직 처리하지 않은 세션. PC·휴대폰의 내 대화, 위 알약, 사이드바·캔버스의 점과 테두리, 휴대폰 홈이 같은 것을 쓴다(단위 시험 app/test/my-talks-lib.test.mjs).
// ★ 세션은 판이 싣는 doneAt(끝난 답의 때, backend/src/session-done.mjs)만 본다: 보기만 해서는 꺼지지 않고, 사람이 글을 보내거나 "확인"을 눌러야 꺼진다.
//   대기열·뒤 일·하위·한도·예약이 남았으면 판이 doneAt 대신 hold(backend/src/session-hold.mjs)를 싣는다. 화면은 다시 셈하지 않는다
// ★가 아닌 세션은 전처럼 안 본 턴(unseen)이다
const ASKING = new Set(['waiting', 'trust_wait', 'worktree_exit', 'error', 'exited']);
export const isFinished = (s) => !!s && !!(s.channel ? s.doneAt && !ASKING.has(s.state) : s.unseen);
// 턴이 끝났는데 뒤 셸이 남아 터미널만 도는 ★ 세션: 작업 중으로 세지 않는다
export const doneRunning = (s) => !!s && s.state === 'working' && !!s.channel && isFinished(s);

// 일 부모: 판 요약은 branch(일 관계, 동료·독립은 부모가 아니다), 휴대폰 줄은 up(계보 부모와 다를 때만 실린다), 둘 다 없으면 계보 부모
export const bossOf = (s) => (s.branch && typeof s.branch === 'object' ? (s.branch.child ? s.branch.parentSessionId || null : null) : s.up !== undefined ? s.up : s.parentSessionId || null);
const BG_IGN = new Set(['timer', 'cron']);
// 턴이 끝나도 살아 있는 뒤 일(셸·감시·하위 에이전트). timer·cron(AGY 예약)과 old·sub는 뺀다
export const activeBgItems = (s) => {
  if (!s || s.state === 'exited' || s.state === 'sleeping' || (s.channel && s.doneAt)) return [];
  const g = s.background;
  if (!g) return [];
  if (Array.isArray(g.items)) return g.items.filter((x) => x && !BG_IGN.has(x.kind) && !x.old && !x.sub);
  return g.n > 0 && Array.isArray(g.kinds) ? g.kinds.filter((k) => !BG_IGN.has(k)).map((kind) => ({ kind })) : [];
};
// ★가 아닌 세션의 일하는 하위 수(더하기 목록, 몇 단계 아래든) → Map(세션 → 수). 제 상태가 working이거나 백그라운드 작업이 도는 세션이다. ★ 세션은 hold를 본다
export function crewCounts(sessions) {
  const all = new Map(), out = new Map(); for (const s of sessions) if (s) all.set(s.sessionId, s);
  for (const s of all.values()) {
    if ((s.state !== 'working' || s.rest || doneRunning(s)) && !activeBgItems(s).length) continue;
    const seen = new Set([s.sessionId]);
    for (let p = bossOf(s); p && !seen.has(p); p = all.has(p) ? bossOf(all.get(p)) : null) { seen.add(p); out.set(p, (out.get(p) || 0) + 1); }
  }
  return out;
}
