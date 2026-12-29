// 내 채널(★): 사람이 손으로 고르는 "내가 소통할 세션" 표시(세션마다 켜고 끔). 판이 저절로 정하지 않는다. "내 대화" 화면에 이 세션들이 선다.
// 판 기록(sessions.channel)에 두어 다시 켜도, 휴대폰·PC 어디서 보아도 남는다. 요약(summary.channel)과 휴대폰 줄(rowOf channel)로 퍼진다.
// 서는 차례는 사이드바의 차례다(화면이 셈한다: app lib/sidebar-tree.js sidebarOrder). 손으로 옮기던 차례의 열 sessions.channel_pos는 남아 있지만 읽지도 쓰지도 않는다.
// 열린 세션 가운데 CHANNEL_MAX개까지. 넘으면 켜지 않고 까닭을 던진다. 이미 켠 ★는 판이 끄지 않는다. 닫은 ★ 세션을 다시 열 때 자리가 없으면 ★ 없이 돌아온다(keepChannel)
// 화면: 판 카드 이름 곁 ★(멀리 얼굴은 줄 왼쪽), 휴대폰 줄 ★. 켜고 끄기는 노드 ⋯ 메뉴·사이드바 세션 메뉴·"내 대화"(app)
// 켤 때 이미 본 답은 처리한 것으로 친다(작업 완료 표시, session-done.mjs)
// API session.channel { session, on }: on이 없으면 뒤집는다 → { sessionId, channel, changed }
export const CHANNEL_MAX = 24;
export const channelCount = (sessions) => { let n = 0; for (const s of sessions) if (s && s.channel) n++; return n; };
export function setChannel(b, p = {}) {
  const s = b.resolve(p.session ?? p.sessionId);
  const on = p.on === undefined || p.on === null ? !s.channel : !!p.on;
  const changed = !!s.channel !== on;
  if (changed) {
    if (on && channelCount(b.sessions.values()) >= CHANNEL_MAX) throw Object.assign(new Error(`my chats holds at most ${CHANNEL_MAX} sessions`), { code: 'channel_full', key: 'channelFull', vars: { max: CHANNEL_MAX } });
    s.channel = on;
    if (on) s.dealtAt = Math.max(s.dealtAt || 0, s.seenAt || 0);
    b.store.updateSession(s.sessionId, { channel: on, ...(on ? { dealtAt: s.dealtAt } : {}) });
    b.store.addEvent(s.sessionId, 'channel', { on });
    b.broadcastSession(s, { cause: 'channel' });
  }
  return { sessionId: s.sessionId, channel: on, changed };
}
// 닫은 세션(row: 판 기록의 행)을 다시 열 때의 ★. 자리가 없으면 기록에서도 끈다
export function keepChannel(b, row) {
  if (!row || !row.channel) return false;
  if (channelCount(b.sessions.values()) < CHANNEL_MAX) return true;
  b.store.updateSession(row.sessionId, { channel: false });
  b.store.addEvent(row.sessionId, 'channel', { on: false, why: 'full on reopen' });
  return false;
}
