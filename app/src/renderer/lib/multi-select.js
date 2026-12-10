// 여러 개 고르기(Canvas.jsx)와 일괄 막대(GroupActions.jsx)의 순수 함수(단위 시험 test/multi-select-lib.test.mjs).

// Ctrl+끌기가 고르기 상자가 되는 곳: 빈 판과 영역 바탕(리포 영역·워크트리 상자·묶음 테두리)뿐이다.
// React Flow는 고르기 키를 누른 채 노드 위에서 눌러도 상자를 시작하고 누르기를 삼킨다(노드 끌기·터미널 Ctrl+누르기 링크가 막힌다).
// 그래서 Ctrl만 누르고(Shift 없이) 이런 노드 위에서 누르면 그 노드에 nokey를 잠깐 달아 상자를 막는다. Shift+끌기는 예전처럼 어디서나 상자다
export const BOX_NODE_TYPES = new Set(['region', 'wtarea', 'wsgroup', 'wtbox']);
export const ctrlNoBox = ({ ctrl, shift, nodeType }) => !!ctrl && !shift && !!nodeType && !BOX_NODE_TYPES.has(nodeType);

// 일괄 막대 자리.
// rects: 고른 노드 사각형({ x, y, w, h }, 판 좌표), view: { x, y, zoom }(판 → 화면), screen: { width, height }, barH: 막대 높이(px)
// → { row: 'above' | 'below' | 'inside', x(막대 가운데), y(막대 위 끝) } | null. 무리 위에 자리가 없으면 아래, 둘 다 없으면 화면 안 위쪽에 붙인다
const GAP = 8, EDGE = 60; // EDGE: 화면 맨 위 크롬(알약 줄·크기 막대) 자리
export function groupBarPlace(rects, view, screen, barH = 34) {
  const rs = (rects || []).filter((r) => r && r.w > 0 && r.h > 0);
  if (!rs.length || !view || !screen) return null;
  const x0 = Math.min(...rs.map((r) => r.x)), y0 = Math.min(...rs.map((r) => r.y));
  const x1 = Math.max(...rs.map((r) => r.x + r.w)), y1 = Math.max(...rs.map((r) => r.y + r.h));
  const z = view.zoom || 1;
  const sx0 = x0 * z + view.x, sx1 = x1 * z + view.x, sy0 = y0 * z + view.y, sy1 = y1 * z + view.y;
  const cx = Math.min(Math.max((Math.max(sx0, 0) + Math.min(sx1, screen.width)) / 2, 120), Math.max(120, screen.width - 120));
  const above = sy0 - GAP - barH;
  if (above >= EDGE && above <= screen.height - barH) return { row: 'above', x: cx, y: above };
  const below = sy1 + GAP;
  if (below >= EDGE && below <= screen.height - barH - GAP) return { row: 'below', x: cx, y: below };
  return { row: 'inside', x: cx, y: EDGE };
}
