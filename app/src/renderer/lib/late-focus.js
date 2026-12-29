// 세션을 누른 뒤 늦게 오는 터미널 초점(붙은 직후, 0.7초 뒤 한 번 더)이 그사이 사람이 옮긴 초점을 뺏지 않게 한다.
// 사람이 옮겼다: 다른 곳을 눌렀거나(그 노드 밖), 초점이 다른 요소로 갔거나, 처음부터 초점이 있던 입력칸에 그 뒤로 글을 쳤다.
// 초점이 아무 데도 없을 때 친 글은 판이 모았다가 그 터미널에 넣으므로(main.jsx H4) 옮긴 것이 아니다
export function movedAway({ since, from = null, active = null, body = null, inside, isField, typedAt = 0, down = null }) {
  if (down && down.at > since && !inside(down.el)) return true;
  if (!active || active === body || inside(active)) return false;
  return active === from ? isField(active) && typedAt > since : true;
}
const isField = (e) => !!e && !!e.matches && e.matches('input, textarea, select, [contenteditable]:not([contenteditable=false])') && !e.closest('.xterm');
let typedAt = 0, down = null;
export function watchHands(win = window) {
  win.addEventListener('keydown', (e) => { if (isField(e.target)) typedAt = Date.now(); }, true);
  win.addEventListener('pointerdown', (e) => { down = { at: Date.now(), el: e.target }; }, true);
}
// id: 초점을 받을 세션, since·from: 누른 때와 그때 초점이 있던 요소
export const lateFocusOk = (id, { since, from }) => !movedAway({ since, from, active: document.activeElement, body: document.body, isField, typedAt, down, inside: (e) => { const n = e && e.closest && e.closest('.react-flow__node'); return !!n && n.dataset.id === id; } });
