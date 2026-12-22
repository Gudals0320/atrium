// 사람의 주의를 다루는 규칙(P3). 순수 함수만 둔다(단위 시험 있음).
// - A1 OS 알림: 언제 띄우나
// (A3 복귀 요약은 P347에서 걷었다. 작업 완료·할 일이 대신한다)

export const NOTIFY_DELAY_MS = 1200; // waiting이 된 뒤 이만큼 기다렸다가 정한다. hook이 터미널 상태보다 먼저 오는 틈과 바로 풀리는 요청을 거른다
export const NOTIFY_MIN_VISIBLE_PX = 200; // 노드가 화면에서 이만큼 넓어야(중간 얼굴 이상, 승인 카드가 보임) "보인다"로 친다

const NEEDS_YOU = new Set(['waiting', 'trust_wait']);
// P384: 하위의 질문 창을 일 부모가 처리 중(판 요약 askRoute, 휴대폰 줄 held). 사람에게 올리기(escalated) 전에는 응답 필요 목록에 흐리게만 보이고
//   알약 수·N 키·영역 수·OS 알림에서 뺀다
export const heldByParent = (s) => !!s && ((!!s.askRoute && !s.askRoute.escalated) || !!s.held);
export const needsHuman = (s) => !!s && NEEDS_YOU.has(s.state) && !heldByParent(s);

// 같은 대기에 한 번만 띄우기 위한 열쇠. 요청(tool_use_id 또는 시작 시각)이 바뀌면 새 대기다.
export function notifyKey(s) {
  if (!s || !NEEDS_YOU.has(s.state) || heldByParent(s)) return null; // P384: 부모가 처리 중이면 띄우지 않는다(올리면 새로)
  const a = s.ask;
  return `${s.sessionId}|${s.state}|${(a && (a.toolUseId || a.since)) || 'x'}`;
}

// card-replies(사용자 2026-12-22 "카드가 새로 생기면 Windows 알림을 띄웁니다"): 에이전트가 atrium ask·todo로 남긴 카드의 알림. 창(notify.js)과 트레이(main/tray.mjs)가 같은 규칙을 쓴다.
// 판이 카드에 알릴 때(ringAt)를 싣는다. 자동 카드·판 카드(폭주·레인·예약 놓침)·아직 때가 안 된 나중에 카드에는 없다.
// 알린 뒤 답을 되돌리거나 다시 연 카드는 ringAt이 그대로라 또 알리지 않는다. 미룬 카드는 때가 되면 새 ringAt으로 한 번 더 알린다.
export const CARD_FRESH_MS = 10 * 60_000; // 알릴 때가 이보다 지난 카드는 알리지 않는다(꺼 둔 앱을 켤 때 쌓인 카드가 한꺼번에 뜨지 않게, 하루 지나 지운 열쇠로 다시 뜨지 않게)
// 사람을 기다리는, 알림 대상인 카드(트레이 표시가 센다)
export const cardWaits = (d) => !!d && !!d.ringAt && !d.auto && !d.deferred && d.kind !== 'guard';
export const cardKey = (d, now = Date.now()) => (cardWaits(d) && now - d.ringAt < CARD_FRESH_MS ? `card|${d.id}|${d.ringAt}` : null);
// 창을 보고 있으면(초점이 있고 가려지지 않음) 띄우지 않는다. 카드는 위 "할 일" 알약에 보인다
export const cardShown = ({ focused, pageVisible = true }) => !!focused && !!pageVisible;

// 감사 F P2: 알린 대기 열쇠(창 mt.notified, 트레이 st.notified)는 하루가 지나면 지우고, 그 안에서도 최근 것 NOTIFIED_MAX개만 둔다.
// 같은 대기는 길어야 하루 안에 다시 오므로 오래된 열쇠는 쓸모가 없고, 고유 질문이 쌓이면 Map이 끝없이 자랐다
export const NOTIFIED_KEEP_MS = 24 * 3600 * 1000;
export const NOTIFIED_MAX = 500;
export function pruneNotified(map, now = Date.now(), { maxAge = NOTIFIED_KEEP_MS, max = NOTIFIED_MAX } = {}) {
  for (const [k, at] of map) if (!(now - at < maxAge)) map.delete(k);
  if (map.size > max) for (const [k] of [...map].sort((a, b) => a[1] - b[1]).slice(0, map.size - max)) map.delete(k);
  return map;
}

// 노드가 화면에 보이는가: 판 영역과 겹치고, 화면 너비가 NOTIFY_MIN_VISIBLE_PX 이상(멀리 얼굴에서는 승인 카드를 그리지 않는다)
export function nodeVisible(nodeRect, canvasRect) {
  if (!nodeRect || !canvasRect) return false;
  const w = Math.min(nodeRect.right, canvasRect.right) - Math.max(nodeRect.left, canvasRect.left);
  const h = Math.min(nodeRect.bottom, canvasRect.bottom) - Math.max(nodeRect.top, canvasRect.top);
  if (w <= 0 || h <= 0) return false;
  const shownArea = (w * h) / Math.max(1, nodeRect.width * nodeRect.height);
  return nodeRect.width >= NOTIFY_MIN_VISIBLE_PX && shownArea >= 0.5; // 노드의 절반 이상이 보여야 한다
}

// 작업자가 정한 규칙(P3 작업 기록 보고 6절): 창에 초점이 있고(그리고 창이 가려지지 않았고) 그 노드가 보이면 띄우지 않는다. 나머지는 띄운다.
// 띄우지 않은 대기도 "알렸음"으로 친다. 사람이 이미 보고 있었으므로 나중에 창을 떠나도 다시 띄우지 않는다.
export function shouldNotify({ focused, pageVisible = true, nodeRect, canvasRect }) {
  if (focused && pageVisible && nodeVisible(nodeRect, canvasRect)) return { notify: false, why: 'visible' };
  return { notify: true, why: !focused ? 'window not focused' : !pageVisible ? 'window hidden' : 'node not visible' };
}
