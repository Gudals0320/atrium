// 세션 맵이 같이 쓰는 셈(PC MissionLineage.jsx·휴대폰 PhoneMap.jsx, MobileMap.jsx): 상태 칩, 워크스페이스 키, 카드 폭·높이, 직각 길 찾기, 무한 캔버스 보기. 순수 함수만 둔다(단위 시험 test/p152-lib.test.mjs, test/p153-lib.test.mjs).
// 배치는 lib/mission-lineage.js다. 옛 영토 배치와 옛 열 지도는 걷었다.

// 확대 단계: 멀리 < 0.6 ≤ 보통 ≤ 1.2 < 가까이. 범위 0.08 ~ 2.4
export const ZOOM = { min: 0.08, max: 2.4, far: 0.6, near: 1.2, step: 1.25, wheel: 0.0016 };
// 상태 칩 차례(섬 머리): 응답 필요, 오류, 작업 중, 작업 완료, 쉼, 잠듦, 끝남
export const CHIP_ORDER = ['turn', 'alert', 'work', 'review', 'rest', 'sleep', 'done'];

// 상태 수 칩: tiers(등급 배열) → [{ tier, n }](0은 뺀다, CHIP_ORDER 차례)
export function chipCounts(tiers) {
  const c = new Map();
  for (const t of tiers) c.set(t, (c.get(t) || 0) + 1);
  return CHIP_ORDER.filter((t) => c.get(t)).map((t) => ({ tier: t, n: c.get(t) }));
}

// 워크스페이스 키 맞추기(사이드바 폴더 목록과 그래프의 키가 쓰는 꼴이 달라도 같은 것으로 본다)
export const normKey = (k) => String(k || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
// 키 → 보일 이름 어림(판의 워크스페이스 이름이 없을 때): 끝의 /.git을 빼고 마지막 폴더 이름
export const keyName = (k) => String(k || '').replace(/\\/g, '/').replace(/\/\.git\/?$/i, '').split('/').filter(Boolean).pop() || String(k || '');

// P153 r6: 카드 폭. 멀리 타일 이름(세계 NAME_PX px, 처음 화면 배율 0.27 안팎에서 화면 11.5px)이 한 줄에 드는 폭 = 글자 수 × NAME_PX × 0.55 + 여백 28.
// 이름은 NAME_MAX자까지 맞추고(그보다 긴 것만 말줄임) CW_MIN(320)보다 좁지 않게, CW_MAX보다 넓지 않게
export const NAME_PX = 42, NAME_MAX = 24, CW_MIN = 320, CW_MAX = 600;
export const cardWidth = (names, px = NAME_PX) => Math.round(Math.min(CW_MAX, Math.max(CW_MIN, Math.min(NAME_MAX, Math.max(0, ...names.map((x) => String(x || '').length))) * px * 0.55 + 28)));
// P153: 카드 높이(보통 단계 내용, 줄 높이는 CSS 글 크기 × 1.38, r6 글 크기): 위아래 여백·테두리 24 + 이름 줄 22 + 메타 줄 18 + 일 줄(19씩, 셋까지) + 오류 줄(18씩, 둘까지) + 관계 줄 17, 줄 사이 4.
// 일 줄 수는 머리말을 더한 글자 수를 한 줄 글자 수(카드 폭에서 어림)로 나눈다(넉넉하게). 오류가 있으면 일은 한 줄. 관계 줄은 다른 워크스페이스에서 왔거나 브랜치가 있을 때만.
// 멀리 타일(이름 한 줄 + 상태)이 드는 CARD_MIN 밑으로는 줄이지 않는다
export const CARD_MIN = 118;
export function cardHeight(n, tier, cross = false, cw = CW_MIN) {
  const t = tier === 'turn' ? (n.ask || n.lastPrompt) : tier === 'alert' ? (n.lastPrompt || n.ask) : n.lastPrompt;
  const err = tier === 'alert' && n.error ? String(n.error) : null;
  const cpl = Math.max(20, Math.floor((cw - 30) / 7.4)); // 일 글 13.5px 한 줄 글자 수
  const lines = err ? 1 : Math.min(3, Math.max(1, Math.ceil((String(t || 'x').length + 7) / cpl)));
  const errLines = err ? Math.min(2, Math.ceil(err.length / (cpl + 2))) : 0;
  const more = cross || n.gitBranch;
  const body = 24 + 22 + 4 + 18 + 4 + lines * 19 + (err ? 4 + errLines * 18 : 0) + (more ? 4 + 17 : 0) + 2;
  return Math.max(CARD_MIN, Math.ceil(body));
}

// ---- 직각 길 찾기 ----
// reqs: [{ a, b }](카드 상자), blocks: 피할 상자들(카드·머리), trees: 이미 그은 선(점 배열들, 겹치면 비용). → 같은 차례의 점 배열(못 찾으면 null)
// 격자 G칸 위에서 A*(상태 = 칸 × 들어온 방향). 비용: 한 칸 1, 꺾기 6, 이미 선이 지나는 칸 30(겹쳐 가지 않고 옆 칸으로 비켜 나란히 간다, 가로지르기는 된다).
// 시작은 카드 위·아래 가운데, 끝은 받는 카드 위 가운데(가장 싼 것). 처음과 끝의 세로 토막은 카드 가운데 x에 맞춘다.
export function routeOrtho(reqs, blocks, trees = [], { G = 16, margin = 10, maxStates = 600000 } = {}) {
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const b of blocks) { x1 = Math.min(x1, b.x); y1 = Math.min(y1, b.y); x2 = Math.max(x2, b.x + b.w); y2 = Math.max(y2, b.y + b.h); }
  if (!Number.isFinite(x1)) return reqs.map(() => null);
  const ox = Math.floor((x1 - 240) / G) * G, oy = Math.floor((y1 - 240) / G) * G;
  const C = Math.ceil((x2 + 240 - ox) / G), R = Math.ceil((y2 + 240 - oy) / G);
  const N = C * R;
  const blocked = new Uint8Array(N), used = new Uint8Array(N);
  const cellX = (x) => Math.floor((x - ox) / G), cellY = (y) => Math.floor((y - oy) / G);
  const mark = (arr, b, m, v = 1) => {
    const ca = Math.max(0, cellX(b.x - m)), cb = Math.min(C - 1, cellX(b.x + b.w + m)), ra = Math.max(0, cellY(b.y - m)), rb = Math.min(R - 1, cellY(b.y + b.h + m));
    for (let r = ra; r <= rb; r++) for (let c = ca; c <= cb; c++) arr[r * C + c] = v;
  };
  for (const b of blocks) mark(blocked, b, margin);
  const markLine = (pts) => { for (let i = 1; i < pts.length; i++) { const [ax, ay] = pts[i - 1], [bx, by] = pts[i]; mark(used, { x: Math.min(ax, bx), y: Math.min(ay, by), w: Math.abs(bx - ax), h: Math.abs(by - ay) }, 0); } };
  for (const t of trees) markLine(t);
  const DX = [1, -1, 0, 0], DY = [0, 0, 1, -1];
  // 이진 힙(f 값)
  const search = (sc, sr, tc, tr, endDir) => {
    const S = N * 4;
    const g = new Float32Array(S).fill(Infinity), prev = new Int32Array(S).fill(-1);
    const heap = [], push = (f, s) => { heap.push([f, s]); let i = heap.length - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = i * 2 + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
    const h = (c, r) => Math.abs(c - tc) + Math.abs(r - tr);
    for (let d = 0; d < 4; d++) { const s = (sr * C + sc) * 4 + d; g[s] = 0; push(h(sc, sr), s); }
    let n = 0;
    while (heap.length && n++ < maxStates) {
      const [f, s] = pop();
      const cell = s >> 2, d = s & 3, c = cell % C, r = (cell - c) / C;
      if (f - h(c, r) > g[s] + 1e-6) continue;
      if (c === tc && r === tr && (endDir < 0 || d === endDir)) {
        const cells = [];
        for (let x = s; x >= 0; x = prev[x]) cells.push(x >> 2);
        return cells.reverse();
      }
      for (let nd = 0; nd < 4; nd++) {
        const nc = c + DX[nd], nr = r + DY[nd];
        if (nc < 0 || nr < 0 || nc >= C || nr >= R) continue;
        const ncell = nr * C + nc;
        if (blocked[ncell] && !(nc === tc && nr === tr)) continue;
        const cost = g[s] + 1 + (nd !== d ? 6 : 0) + (used[ncell] ? 30 : 0); // 이미 그은 선(나무 선 포함) 칸은 비싸다: 겹쳐 가지 않고 가로지르기만
        const ns = ncell * 4 + nd;
        if (cost < g[ns]) { g[ns] = cost; prev[ns] = s; push(cost + h(nc, nr), ns); }
      }
    }
    return null;
  };
  const out = [];
  for (const { a, b, open = [], sides = null } of reqs) {
    // 이 선에만 열어 주는 길(섬 머리를 곧게 지나는 좁은 칸)
    const opened = [];
    for (const r of open) { if (!r) continue; const ca = Math.max(0, cellX(r.x)), cb = Math.min(C - 1, cellX(r.x + r.w)), ra = Math.max(0, cellY(r.y)), rb = Math.min(R - 1, cellY(r.y + r.h)); for (let rr = ra; rr <= rb; rr++) for (let cc = ca; cc <= cb; cc++) { const k = rr * C + cc; if (blocked[k]) { opened.push(k); blocked[k] = 0; } } }
    // 시작·끝 자리: 카드 네 변의 가운데(가장자리에서 한 칸 바깥 칸에서 시작한다). arrive = 끝 칸에 닿을 때의 방향(0 +x, 1 -x, 2 +y, 3 -y)
    // P153 r5: 끝은 받는 카드의 위·왼쪽·오른쪽 가장자리(아래로 들어가면 그 카드의 나무 버스와 겹친다). 섬 머리·무리 이름표는 막혀 있어 맨 윗줄 카드에는 보통 옆으로 들어간다
    const d0 = margin + G * 0.6;
    const ports = (box) => {
      const cx0 = box.x + box.w / 2, cy0 = box.y + box.h / 2;
      return [
        { side: 'top', x: cx0, y: box.y, ox: cx0, oy: box.y - d0, axis: 'v', arrive: 2 },
        { side: 'bottom', x: cx0, y: box.y + box.h, ox: cx0, oy: box.y + box.h + d0, axis: 'v', arrive: 3 },
        { side: 'left', x: box.x, y: cy0, ox: box.x - d0, oy: cy0, axis: 'h', arrive: 0 },
        { side: 'right', x: box.x + box.w, y: cy0, ox: box.x + box.w + d0, oy: cy0, axis: 'h', arrive: 1 },
      ];
    };
    let best = null;
    for (const p of ports(a)) for (const q of ports(b).filter((x) => (sides ? sides.includes(x.side) : x.side !== 'bottom'))) { // sides: 받는 쪽 변(세션 맵 B는 왼쪽·위)
      const sc = cellX(p.ox), sr = cellY(p.oy), tc = cellX(q.ox), tr = cellY(q.oy);
      if (sc < 0 || sr < 0 || sc >= C || sr >= R || tc < 0 || tr < 0 || tc >= C || tr >= R) continue;
      const saved = [blocked[sr * C + sc], blocked[tr * C + tc]];
      blocked[sr * C + sc] = 0; blocked[tr * C + tc] = 0;
      const cells = search(sc, sr, tc, tr, q.arrive);
      blocked[sr * C + sc] = saved[0]; blocked[tr * C + tc] = saved[1];
      if (!cells) continue;
      let turns = 0;
      for (let i = 2; i < cells.length; i++) { const d1 = cells[i - 1] - cells[i - 2], d2 = cells[i] - cells[i - 1]; if (d1 !== d2) turns++; }
      const cost = cells.length + turns * 6 + (q.side === 'top' ? 0 : 2); // 같으면 위로 들어가는 것
      if (!best || cost < best.cost) best = { cost, cells, p, q };
    }
    for (const k of opened) blocked[k] = 1;
    if (!best) { out.push(null); continue; }
    // 칸 → 점(칸 가운데), 같은 방향은 하나로. 처음·끝 토막은 카드 변의 가운데(세로 자리는 x, 가로 자리는 y)에 맞춘다
    let pts = best.cells.map((cell) => { const c = cell % C, r = (cell - c) / C; return [ox + c * G + G / 2, oy + r * G + G / 2]; });
    const snap = (list, port) => { const k = port.axis === 'v' ? 0 : 1, v = port.axis === 'v' ? port.x : port.y, v0 = list[0][k]; for (let i = 0; i < list.length && list[i][k] === v0; i++) { const q2 = [...list[i]]; q2[k] = v; list[i] = q2; } };
    snap(pts, best.p);
    pts.reverse(); snap(pts, best.q); pts.reverse();
    pts = [[best.p.x, best.p.y], ...pts, [best.q.x, best.q.y]];
    const simple = [pts[0]];
    for (let i = 1; i < pts.length - 1; i++) {
      const [ax, ay] = simple[simple.length - 1], [bx, by] = pts[i], [cx2, cy2] = pts[i + 1];
      if ((ax === bx && bx === cx2) || (ay === by && by === cy2)) continue;
      simple.push(pts[i]);
    }
    simple.push(pts[pts.length - 1]);
    markLine(simple);
    out.push(simple);
  }
  return out;
}

// ---- 무한 캔버스 셈. 보기 v = { k, x, y }: 세계 점 w는 화면에서 w·k + (x, y) ----
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const clampK = (k) => clamp(k, ZOOM.min, ZOOM.max);
export const levelOf = (k) => (k < ZOOM.far ? 'far' : k <= ZOOM.near ? 'mid' : 'near');
// 화면 점 (mx, my)를 중심으로 배율 k2로: 그 점 아래 세계 점이 그대로 남는다
export function zoomAt(v, mx, my, k2) {
  const k = clampK(k2), r = k / v.k;
  return { k, x: mx - (mx - v.x) * r, y: my - (my - v.y) * r };
}
// 휠 한 칸의 배율(deltaMode 1 = 줄 단위)
export const wheelK = (k, deltaY, deltaMode = 0) => clampK(k * Math.exp(-(deltaMode === 1 ? deltaY * 16 : deltaMode === 2 ? deltaY * 400 : deltaY) * ZOOM.wheel));
export const panBy = (v, dx, dy) => ({ k: v.k, x: v.x + dx, y: v.y + dy });
// 맞춤: 둘레를 화면(vw × vh, 위 top만큼 뜬 줄을 비우고 pad 여백)에 넣는다. 가까이 단계 위로는 키우지 않는다
export function fitView(b, vw, vh, { top = 0, pad = 60, bottom = 0, max = 1 } = {}) {
  const aw = Math.max(1, vw - pad * 2), ah = Math.max(1, vh - top - bottom - pad * 2);
  const k = clamp(Math.min(aw / Math.max(1, b.w), ah / Math.max(1, b.h)), ZOOM.min, max);
  return { k, x: (vw - b.w * k) / 2 - b.x * k, y: top + (vh - top - bottom - b.h * k) / 2 - b.y * k };
}
// 세계 점 (wx, wy)를 화면 가운데(위 줄 아래 남은 칸의 가운데)로
export const centerOn = (wx, wy, k, vw, vh, { top = 0, bottom = 0 } = {}) => { const kk = clampK(k); return { k: kk, x: vw / 2 - wx * kk, y: top + (vh - top - bottom) / 2 - wy * kk }; };
// 누르고 뗀 것의 뜻: 조금(slop) 넘게 움직였으면 끌기, 카드 위면 고르기, 빈 곳이면 고름 풀기. 빈 곳을 눌러도 닫지 않는다(닫기는 단추·Esc·M만)
export const DRAG_SLOP = 5;
export function pressIntent({ dx = 0, dy = 0, onCard = false } = {}) {
  if (Math.abs(dx) + Math.abs(dy) >= DRAG_SLOP) return 'drag';
  return onCard ? 'pick' : 'clear';
}
// 키: + − 0(맞춤), 화살표(끌기), 그 밖은 null
export const PAN_STEP = 120;
export function viewKey(key, { shift = false } = {}) {
  const s = shift ? PAN_STEP * 3 : PAN_STEP;
  switch (key) {
    case '+': case '=': return { zoom: ZOOM.step };
    case '-': case '_': return { zoom: 1 / ZOOM.step };
    case '0': return { fit: true };
    case 'ArrowLeft': return { pan: [s, 0] };
    case 'ArrowRight': return { pan: [-s, 0] };
    case 'ArrowUp': return { pan: [0, s] };
    case 'ArrowDown': return { pan: [0, -s] };
    default: return null;
  }
}
// 카드 차례로 다음·앞: 지금 id에서 d만큼(끝에서 돈다). 카드에 초점이 있으면 ↑↓가 카드를 다니고(그 카드로 날아간다), 없으면 화살표는 끌기다
export function stepCard(order, id, d) {
  if (!order.length) return null;
  const i = order.indexOf(id);
  if (i < 0) return d > 0 ? order[0] : order[order.length - 1];
  return order[(i + d + order.length) % order.length];
}
