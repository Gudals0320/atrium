// 내 채널: 사람이 손으로 고르는 "내가 소통할 세션" 표시(세션마다 켜고 끔). 판이 저절로 정하지 않는다.
// 판 기록(sessions.channel)에 두어 다시 켜도, 휴대폰·PC 어디서 보아도 남는다. 요약(summary.channel)과 휴대폰 줄(rowOf channel)로 퍼진다.
// 화면: 판 카드 이름 곁 ★(멀리 얼굴은 줄 왼쪽), 세션 맵 카드 오른쪽 ★. 켜고 끄기는 노드 ⋯ 메뉴·사이드바 세션 메뉴(app)
// API session.channel { session, on }: on이 없으면 뒤집는다 → { sessionId, channel, changed }
export function setChannel(b, p = {}) {
  const s = b.resolve(p.session ?? p.sessionId);
  const on = p.on === undefined || p.on === null ? !s.channel : !!p.on;
  const changed = !!s.channel !== on;
  if (changed) {
    s.channel = on;
    b.store.updateSession(s.sessionId, { channel: on });
    b.store.addEvent(s.sessionId, 'channel', { on });
    b.broadcastSession(s, { cause: 'channel' });
  }
  return { sessionId: s.sessionId, channel: on, changed };
}
