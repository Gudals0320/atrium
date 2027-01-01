// 넓은 코드 블록·표 확장(넓게 보기)의 순수 셈.
// PC 내 대화(MyTalks.jsx)의 칸 일시 확장 폭·좌표·상태 전이와 오버플로우 판정을 한곳에 둔다(단위 시험 app/test/wide-read-blocks-lib.test.mjs).

export const WIDE_OVERFLOW_PX = 2; // 1~2px 서브픽셀 반올림 오차는 넘침으로 치지 않는다
export const WIDE_MAX_PX = 1080; // 확장 칸 최대 폭
export const WIDE_RATIO = 0.82; // 뷰포트 대비 목표 비율
export const WIDE_PAD_PX = 48; // 좌우 여유 합(한쪽 24px)
export const WIDE_MIN_GAIN_PX = 24; // 이보다 적게 넓어지면 칸 확장 대신 모달을 쓴다

// 가로 오버플로우 여부
export function hasHorizontalOverflow(scrollWidth, clientWidth, slop = WIDE_OVERFLOW_PX) {
  return Number(scrollWidth) > Number(clientWidth) + slop;
}

// PC 내 대화에서 index번째 칸을 일시 확장할 때의 폭(width)과 왼쪽 이동(shiftX <= 0)을 셈한다.
// 오른쪽 끝 칸이면 화면 밖으로 나가지 않도록 왼쪽으로 맞춰 확장한다.
// 반환: { canExpand, width, shiftX }
export function widePaneGeometry({ index, at, per, viewWidth, maxWidth = WIDE_MAX_PX, ratio = WIDE_RATIO, pad = WIDE_PAD_PX }) {
  const W = Number(viewWidth) || 0;
  const slots = Math.max(1, Number(per) || 1);
  if (W <= 0 || slots <= 1) return { canExpand: false, width: W, shiftX: 0 };
  const paneW = W / slots;
  const avail = Math.max(paneW, W - pad);
  const targetW = Math.min(avail, Math.max(paneW, Math.min(Math.round(W * ratio), maxWidth)));
  if (targetW < paneW + WIDE_MIN_GAIN_PX) return { canExpand: false, width: Math.round(paneW), shiftX: 0 };
  const slotIdx = index - at;
  if (slotIdx < 0 || slotIdx >= slots) return { canExpand: false, width: Math.round(paneW), shiftX: 0 };
  const margin = Math.round(pad / 2);
  const leftInView = slotIdx * paneW;
  const overflow = (leftInView + targetW) - (W - margin);
  const shiftX = overflow > 0 ? -Math.min(leftInView, overflow) : 0;
  return { canExpand: true, width: Math.round(targetW), shiftX: Math.round(shiftX) };
}

// PC 내 대화 확장 상태({ id, blockKey } | null) 전이.
// event:
// - { type: 'toggle', id, blockKey } : 같은 칸이면 닫고, 다른 칸이면 연다
// - { type: 'open', id, blockKey }   : 연다
// - { type: 'close' }                : 닫는다
// - { type: 'focus', id }            : 다른 세션으로 초점이 옮겨 가면 자동 복귀
// - { type: 'move' }                 : 올가미 드래그·슬라이드 시작 시 자동 복귀
// - { type: 'sync', ids, at, per }   : 칸이 사라졌거나 화면 밖이거나 1칸 모드면 복귀
export function nextWidePane(cur, event) {
  if (!event || !event.type) return cur;
  if (event.type === 'close' || event.type === 'move') return null;
  if (event.type === 'open') return event.id ? { id: event.id, blockKey: event.blockKey || null } : null;
  if (event.type === 'toggle') {
    if (!event.id) return null;
    if (cur && cur.id === event.id) return null;
    return { id: event.id, blockKey: event.blockKey || null };
  }
  if (event.type === 'focus') {
    if (!cur) return null;
    return cur.id === event.id ? cur : null;
  }
  if (event.type === 'sync') {
    if (!cur) return null;
    const { ids = [], at = 0, per = 1 } = event;
    if (per <= 1) return null;
    const i = ids.indexOf(cur.id);
    if (i < 0 || i < at || i >= at + per) return null;
    return cur;
  }
  return cur;
}
