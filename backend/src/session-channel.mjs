// 내 채널(★): 사람이 손으로 고르는 "내가 소통할 세션" 표시(세션마다 켜고 끔). 판이 저절로 정하지 않는다. "내 대화" 화면에 이 세션들이 선다.
// 판 기록(sessions.channel)에 두어 다시 켜도, 휴대폰·PC 어디서 보아도 남는다. 요약(summary.channel)과 휴대폰 줄(rowOf channel)로 퍼진다.
// 차례(sessions.channel_pos)도 판에 둔다: 새로 켠 것은 맨 뒤, 사람이 끌어 옮긴다. 이 열이 생기기 전에 켠 ★는 비어 있어 판을 켤 때 한 번 정한다(settleChannel: ★를 단 때, 모르면 만든 때). 닫은 세션은 판이 싣지 않으므로 ★가 남아도 서지 않는다.
// 화면: 판 카드 이름 곁 ★(멀리 얼굴은 줄 왼쪽), 세션 맵 카드 오른쪽 ★. 켜고 끄기는 노드 ⋯ 메뉴·사이드바 세션 메뉴·"내 대화"(app)
// API session.channel { session, on }: on이 없으면 뒤집는다 → { sessionId, channel, changed }
//     session.channelOrder { order: [세션…] }: 이 차례로 세운다. 빠진 ★는 지금 차례대로 뒤에, ★가 아닌 것은 무시 → { order }
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
export function byChannelPos(a, b) {
  const x = num(a.channelPos), y = num(b.channelPos);
  if (x !== null && y !== null && x !== y) return x - y;
  if ((x === null) !== (y === null)) return x === null ? 1 : -1;
  return (a.createdAt || 0) - (b.createdAt || 0) || String(a.sessionId).localeCompare(String(b.sessionId));
}
export const channelList = (b) => [...b.sessions.values()].filter((s) => s.channel).sort(byChannelPos);
// 차례대로 1, 2, 3…을 적는다 → 바뀐 세션들
function writeOrder(b, list) {
  const moved = [];
  list.forEach((s, i) => { if (num(s.channelPos) === i + 1) return; s.channelPos = i + 1; b.store.updateSession(s.sessionId, { channelPos: i + 1 }); moved.push(s); });
  return moved;
}
// 판을 켤 때: 차례가 비어 있는 ★가 있으면 적힌 차례 뒤에 ★를 단 순서로 이어 적는다
export function settleChannel(b) {
  const list = channelList(b), late = list.filter((s) => num(s.channelPos) === null);
  if (!late.length) return 0;
  const at = new Map(late.map((s) => [s, b.store.lastEventAt(s.sessionId, 'channel') || s.createdAt || 0]));
  writeOrder(b, [...list.filter((s) => !at.has(s)), ...late.sort((x, y) => at.get(x) - at.get(y))]);
  return late.length;
}
export function setChannel(b, p = {}) {
  const s = b.resolve(p.session ?? p.sessionId);
  const on = p.on === undefined || p.on === null ? !s.channel : !!p.on;
  const changed = !!s.channel !== on;
  if (changed) {
    const rest = on && b.sessions ? channelList(b) : [];
    s.channel = on; s.channelPos = null;
    b.store.updateSession(s.sessionId, { channel: on, channelPos: null });
    const moved = on ? writeOrder(b, [...rest, s]) : [];
    b.store.addEvent(s.sessionId, 'channel', { on });
    for (const x of moved) if (x !== s) b.broadcastSession(x, { cause: 'channel_order' });
    b.broadcastSession(s, { cause: 'channel' });
  }
  return { sessionId: s.sessionId, channel: on, changed };
}
export function orderChannels(b, p = {}) {
  const now = channelList(b);
  const want = [];
  for (const id of Array.isArray(p.order) ? p.order : []) { const s = now.find((x) => x.sessionId === id); if (s && !want.includes(s)) want.push(s); }
  const list = [...want, ...now.filter((s) => !want.includes(s))];
  for (const s of writeOrder(b, list)) b.broadcastSession(s, { cause: 'channel_order' });
  return { order: list.map((s) => s.sessionId) };
}
