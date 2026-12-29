// "내 대화"(PC)에 손님 칸이 끼거나 빠질 때 칸과 위 단추가 제자리로 미끄러진다(lib/talk-guests.js). 자리는 이미 바뀌었고 여기서는 옛 자리에서 새 자리로 옮겨 보이기만 한다
// 때와 모양은 올가미가 붙는 것과 같고(settleMs, settleEase), 움직일지는 lib/motion.js가 정한다. 같은 줄에 남는 것만 미끄러지고 줄이 바뀐 것은 바로 선다
// 들어오는 칸은 부모의 칸 뒤에서 나오고, 나가는 칸은 그림(복제)만 남아 부모의 칸 뒤로 들어간다. translate만 쓴다: 칸의 DOM을 옮기면 스크롤이 맨 위로 돌아간다
import { settleMs, settleEase } from './lib/my-talks.js';
import { isStill } from './lib/motion.js';

const EASE = `linear(${Array.from({ length: 21 }, (_, i) => +settleEase(i / 20).toFixed(4)).join(', ')})`;
let running = [], ghosts = [];
const stopAll = () => { for (const a of running) a.cancel(); for (const g of ghosts) g.remove(); running = []; ghosts = []; };
function* parts(root) {
  for (const el of root.querySelectorAll('[data-talk]')) yield ['p:' + el.dataset.talk, el];
  for (const el of root.querySelectorAll('[data-role=talk-tile]')) yield ['t:' + el.dataset.session, el];
  const l = root.querySelector('[data-role=talks-lasso]'); if (l) yield ['lasso', l];
}
const at = (el) => { const r = el.getBoundingClientRect(); return { l: r.left, t: r.top, w: r.width, h: r.height }; };

// 바꾸기 바로 앞에 부른다 → 옛 자리들. gone: 곧 사라질 세션들(그림을 떠 둔다)
export function markSlide(root, { gone = [], swap = null, hosts }) {
  if (!root || isStill()) return null;
  const was = new Map(), left = [];
  for (const [k, el] of parts(root)) {
    was.set(k, at(el)); if (!gone.includes(k.slice(2)) || k === 'lasso') continue;
    const copy = el.cloneNode(true), logs = el.querySelectorAll('.rv-log'); copy.inert = true; copy.setAttribute('aria-hidden', 'true'); copy.classList.remove('on');
    for (const x of [copy, ...copy.querySelectorAll('*')]) for (const a of [...x.attributes]) if (/^(id|data-(talk|role|action|field|session|name|i))$/.test(a.name)) x.removeAttribute(a.name); // 시험과 글쇠가 그림을 진짜 칸으로 보지 않게
    left.push({ k, copy, tops: [...logs].map((x) => x.scrollTop), host: hosts(k.slice(2)) });
  }
  return { was, left, swap };
}
// 바뀐 뒤(layout effect)에 부른다. hostOf(id): 새로 온 손님의 부모
export function playSlide(root, before, hostOf) {
  stopAll(); if (!root || !before) return;
  const { was, left, swap } = before, now = new Map(parts(root)), opt = { duration: settleMs(1), easing: EASE }, wide = root.getBoundingClientRect(), same = (a, b) => Math.abs(a.t - b.t) < 4;
  const seen = (r) => r.l < wide.right && r.l + r.w > wide.left;
  const run = (el, from, to, fade = null) => { const a = el.animate([{ translate: `${from}px 0`, ...(fade && { opacity: fade === 'in' ? 0 : 1 }) }, ...(fade === 'in' ? [{ opacity: 0, offset: 0.8 }] : fade ? [{ opacity: 0, offset: 0.35 }] : []), { translate: `${to}px 0`, ...(fade && { opacity: fade === 'in' ? 1 : 0 }) }], opt); running.push(a); return a; }; // 단추는 부모의 단추와 겹쳐 있는 동안 비운다(글이 겹쳐 보이지 않게)
  const spot = new Map([...now].map(([k, el]) => [k, at(el)]));
  let last = null;
  for (const [k, el] of now) {
    const to = spot.get(k), old = was.get(k), kind = k.slice(0, 2), tile = kind === 't:';
    if (old) { if (same(old, to) && Math.abs(old.l - to.l) > 0.5 && (seen(old) || seen(to))) last = run(el, old.l - to.l, 0); continue; }
    if (swap && was.has(kind + swap)) continue; // 같은 자리에서 바뀐 손님은 움직이지 않는다
    const host = was.get(kind + hostOf(k.slice(2))); if (!host || !same(host, to)) continue;
    if (!tile) el.style.zIndex = '1'; last = run(el, host.l - to.l, 0, tile ? 'in' : null);
    const clear = () => { el.style.zIndex = ''; }; last.finished.then(clear, clear);
  }
  for (const { k, copy, tops, host } of left) {
    const kind = k.slice(0, 2), old = was.get(k), h = now.get(kind + host), to = spot.get(kind + host); if (!h || !same(old, to) || (swap && k === kind + swap)) continue;
    const box = h.parentElement, b = box.getBoundingClientRect(); // 칸의 줄, 단추의 줄(둘 다 position: relative)
    Object.assign(copy.style, { position: 'absolute', left: `${old.l - b.left}px`, top: `${old.t - b.top}px`, width: `${old.w}px`, height: `${old.h}px`, gridArea: 'auto', zIndex: kind === 'p:' ? '1' : '', pointerEvents: 'none' });
    box.appendChild(copy); ghosts.push(copy); [...copy.querySelectorAll('.rv-log')].forEach((x, i) => { x.scrollTop = tops[i]; });
    last = run(copy, 0, to.l - old.l, kind === 't:' ? 'out' : null); const drop = () => { copy.remove(); ghosts = ghosts.filter((x) => x !== copy); }; last.finished.then(drop, drop);
  }
  if (!last) return;
  root.dataset.sliding = '1'; const done = () => { if (!running.includes(last)) return; running = []; delete root.dataset.sliding; }; last.finished.then(done, () => {});
}
export const endSlide = (root) => { stopAll(); if (root) delete root.dataset.sliding; };
