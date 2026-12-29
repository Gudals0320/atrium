// "내 대화"(PC)의 손님 칸: 하위 줄(CrewStrip.jsx)을 누르면 그 하위가 부모의 칸 바로 오른쪽에 잠시 끼어든다. 순수 함수(단위 시험 app/test/talk-guests-lib.test.mjs)
// guests: Map(부모 세션 ID → { id, last(마지막으로 본 요약), kept(끝났지만 쓰던 글이 있어 남긴 것) }). 이 창에서만 쥐고(talk-store.js talk.guests) 저장하지 않는다. ★가 아니고 상한에도 세지 않는다
// 부모마다 하나다. 모더레이터의 손님 칸에서 그 워커를 열면 그 오른쪽에 또 하나가 선다(부모 → 손님 → 손님의 손님)
import { talkLayout } from './my-talks.js';

// ★의 줄(my-talks.js talkRows)에 손님을 끼운다 → [{ s, group, host(부모 세션), gone(끝난 세션) }]. ★인 하위는 제 칸이 있으므로 끼우지 않는다
export function withGuests(rows, guests, sessions) {
  if (!guests.size) return rows;
  const seen = new Set(rows.map((x) => x.s.sessionId)), out = [];
  for (const r of rows) {
    out.push(r);
    for (let host = r.s, g = guests.get(host.sessionId); g && !seen.has(g.id); g = guests.get(host.sessionId)) {
      seen.add(g.id);
      const now = sessions.get(g.id), gone = !now || now.state === 'exited', s = gone ? { ...g.last, ...now, state: 'exited' } : now;
      out.push({ s, group: r.group, host, gone }); host = s;
    }
  }
  return out;
}
// 부모의 손님과 그 손님이 연 손님들 → [ID]
export function guestChain(guests, host) {
  const out = [];
  for (let g = guests.get(host); g && !out.includes(g.id); g = guests.get(g.id)) out.push(g.id);
  return out;
}
// 부모의 손님을 바꾼다(next 없으면 닫는다). 있던 손님이 연 것도 함께 닫힌다 → 새 Map
export function setGuest(guests, host, next = null) {
  const out = new Map(guests);
  for (const id of guestChain(guests, host)) out.delete(id);
  out.delete(host);
  if (next) out.set(host, next);
  return out;
}
export const hostOf = (guests, id) => { for (const [host, g] of guests) if (g.id === id) return host; return null; };
// 칸 나누기. ties: 바로 앞 칸과 같은 줄에 있어야 하는 번호(손님). 올가미는 줄을 넘지 않으므로 부모와 손님이 갈리면 함께 볼 수 없다. 갈리면 가장 가까운 다른 칸 수로 나눈다
export function guestLayout(n, W, ties = []) {
  const L = talkLayout(n, W), ok = (c) => c >= L.per && c <= n && !ties.some((i) => i % c === 0) && n - Math.floor((n - 1) / c) * c >= L.per;
  if (!ties.length || L.rows === 1) return L;
  for (let d = 0; d <= n; d++) for (const c of [L.cols + d, L.cols - d]) if (ok(c)) return { ...L, cols: c, rows: Math.ceil(n / c) };
  return L;
}
