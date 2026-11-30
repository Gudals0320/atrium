// P42: 터미널 노드의 웹 같은 글 고르기(ARCH 7.2, E12). 순수 함수만 둔다(단위 시험 p42-lib).
// 터미널 노드의 화면은 터미널 서버가 다시 그린 프레임이라 xterm의 scrollback이 비어 있고, Claude Code 전체 화면 렌더러는
// 휠(SGR)로 스스로 대화를 스크롤한다. 그래서 선택을 화면 칸이 아니라 "문서" 줄에 붙인다.
// - claude 같은 앱(live): 프레임마다 앞 화면과 새 화면을 견줘 글이 몇 줄 움직였는지(findShift) 찾고, 본 줄을 문서(TermDoc)에 모은다.
// - 셸(buffer): 터미널 기록(pane.read recent)을 xterm scrollback에 넣고, 새 출력으로 밀려난 줄도 scrollback으로 보낸다(TerminalView).
//   문서 줄 = xterm 버퍼의 절대 줄이다.
// 선택은 문서 줄과 칸 경계({ line, col })로 들고, 보이는 부분만 xterm select()로 그린다.

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// 마우스 점 → 칸. rect는 화면에 그려진(판 배율이 반영된) .xterm-screen 사각형이라 배율과 상관없이 맞는다.
//   col: 칸 경계(0..cols). 칸 오른쪽 절반을 누르면 다음 경계(xterm과 같은 규칙)
//   cell: 누른 칸(0..cols-1), row: 줄(화면 밖이면 0보다 작거나 rows 이상)
export function cellAt({ clientX, clientY, rect, cols, rows }) {
  if (!rect || !rect.width || !rect.height || !cols || !rows) return { col: 0, cell: 0, row: 0 };
  const cw = rect.width / cols, ch = rect.height / rows;
  const x = (clientX - rect.left) / cw, y = (clientY - rect.top) / ch;
  return { col: clamp(Math.round(x), 0, cols), cell: clamp(Math.floor(x), 0, cols - 1), row: Math.floor(y) };
}

// 끄는 중 가장자리 자동 스크롤 빠르기(줄/초, 위는 음수). 노드 안쪽 가장자리 한 줄(zone) 안에 들어가면 천천히 시작하고,
// 가장자리를 넘어가면 거리만큼 빨라진다(웹 페이지처럼). y·top·bottom은 화면 px, rowH는 화면에 그려진 한 줄 높이
export const EDGE = { zoneRows: 1, base: 6, perRow: 18, max: 90 };
export function edgeSpeed({ y, top, bottom, rowH, opt = EDGE }) {
  if (!(rowH > 0) || !(bottom > top)) return 0;
  const zone = opt.zoneRows * rowH;
  let dist = 0, sign = 0;
  if (y < top + zone) { dist = (top + zone - y) / rowH; sign = -1; }
  else if (y > bottom - zone) { dist = (y - (bottom - zone)) / rowH; sign = 1; }
  if (!sign || dist <= 0) return 0;
  const v = opt.base * Math.min(dist, 1) + opt.perRow * Math.max(0, dist - 1); // 안쪽 한 줄: 0→base, 밖: 줄마다 perRow
  return sign * Math.min(opt.max, v);
}

// 줄/초 빠르기와 지난 시간으로 이번에 굴릴 줄 수. 남은 소수는 acc에 모은다
export function scrollStep(acc, speed, dtMs) {
  const total = acc + (speed * dtMs) / 1000;
  const lines = Math.trunc(total);
  return { lines, acc: total - lines };
}

// P409: live 노드(claude 등)에서 고른 글이 있는 동안 휠 보내기 조절. 프레임은 터미널 서버가 다시 그린 화면이라, 한 프레임에
// 스크롤 영역보다 많이 넘어가면 앞뒤 화면에 겹친 줄이 없어 그 사이 줄을 문서에 모으지 못한다(복사 글 가운데가 빠짐).
// Claude Code는 휠 사이가 짧으면 가속한다(P409 잰 값: 100ms 이상 사이면 휠당 3줄, 70ms면 7→16줄, 40ms면 8→27줄).
// 휠 요구량(owed, 휠 수: 아래 +, 위 -)은 예전과 같이 쌓는다(가장자리는 빠르기 ÷ LINES_PER_WHEEL × 시간, 사람 휠은 칸 수). 보내는 것만 조절한다:
// 하나씩, 앞 휠의 움직임이 프레임에 보인 뒤 보낸다. 다음 휠의 예상 움직임(앞 휠 + 앞 두 휠 차이, 처음은 grow)이 safe(영역 - margin)를
// 넘으면 앞 사이보다 조금 길게 두어 가속을 그 자리에 머물게 하고, 앞 휠이 이미 safe 가까이면 가속이 풀리게 coolMs까지 쉰다(쉰 뒤의 휠은 늘 보낸다:
// 작은 노드도 굴러간다). 여유가 있으면 사이를 당긴다. 그래서 큰 노드는 가속을 safe 바로 아래에서 쓴다
export const PACE = { coolMs: 120, minGapMs: 40, holdMaxMs: 66, waitMs: 250, grow: 5, maxOwed: 10 };
export const PACE_MARGIN = 3; // safe = 스크롤 영역 줄 수 - 이만큼(findShift가 맞출 겹친 줄 2 + 여유 1)
export class WheelPacer {
  constructor(opt = PACE) { this.opt = opt; this.owed = 0; this.inflight = 0; this.sentAt = -Infinity; this.lastMove = 0; this.gap = opt.minGapMs; this.prevMove = 0; }
  // 휠 요구량을 더한다(소수는 모아 둔다). 방향이 바뀌면 앞의 것은 버린다
  add(steps) {
    if (!steps) return;
    if (this.owed && Math.sign(steps) !== Math.sign(this.owed)) this.owed = 0;
    this.owed = clamp(this.owed + steps, -this.opt.maxOwed, this.opt.maxOwed);
  }
  // 프레임에서 글이 d줄 움직였다
  moved(d) { if (!d) return; this.lastMove += Math.abs(d); this.inflight = 0; }
  // 보냈지만 아직 화면에 안 보인 휠 방향(TermDoc.update의 dir)
  pending(now) { return this.inflight && now - this.sentAt < this.opt.waitMs ? this.inflight : 0; }
  // 지금 휠을 하나 보낼까 → -1 | 0 | 1. safe = 한 프레임에 움직여도 되는 줄 수
  next(now, safe) {
    if (Math.abs(this.owed) < 1) return 0;
    const o = this.opt, since = now - this.sentAt;
    if (this.inflight) {
      if (since < o.waitMs) return 0;
      this.inflight = 0; this.owed = 0; return 0; // 움직이지 않았다(문서 끝): 남은 몫을 버린다
    }
    if (since < this.gap) return 0;
    const cooled = since >= o.coolMs;
    // 다음 휠의 예상: 앞 휠 + 늘어난 만큼(가속이 붙는 중이면 더 늘고, 같은 사이로 굴리면 머문다). 처음은 grow
    const predict = this.lastMove + Math.max(2, this.prevMove ? this.lastMove - this.prevMove : o.grow);
    if (!cooled && predict > safe - 4) {
      // 앞 휠이 이미 safe 가까이 움직였으면 가속이 풀리기를(coolMs) 기다린다.
      // 아니면 가속이 아직 붙는 중이면 앞 사이보다 조금 길게, 멈췄으면 같은 사이로 보낸다: Claude Code는 사이가 같거나 길면 휠당 줄 수가 늘지 않는다
      // (P409 잰 값: 66~77ms 사이 15~16줄 유지, 80ms 넘으면 3줄로 돌아감)
      if (this.lastMove + 2 > safe) return 0;
      const hold = Math.min(o.holdMaxMs, this.gap + (this.lastMove > this.prevMove ? 8 : 0)); // holdMaxMs: 이보다 길면 가속이 풀려 3줄로 돌아간다
      if (since < hold) return 0;
      this.gap = hold;
    } else if (!cooled && predict + 6 < safe) this.gap = Math.max(o.minGapMs, this.gap - 3); // 여유가 있으면 당긴다
    this.prevMove = cooled ? 0 : this.lastMove;
    const dir = Math.sign(this.owed);
    this.owed -= dir; this.sent(dir, now);
    return dir;
  }
  // 조절 없이 보낸 휠도 적어 둔다(pending이 안다)
  sent(dir, now) { if (dir) { this.inflight = Math.sign(dir); this.sentAt = now; this.lastMove = 0; } }
  // 아직 할 일이 있는가(프레임이 오면 그때도 본다)
  busy() { return Math.abs(this.owed) >= 1 || !!this.inflight; }
  // 다음에 볼 때까지의 ms(사이가 차는 때. 앞 휠이 아직 안 보였으면 waitMs가 차는 때, 그 전에 프레임이 오면 그때 본다)
  delay(now) {
    const since = now - this.sentAt;
    return Math.max(1, Math.ceil((this.inflight ? this.opt.waitMs : this.gap) - since));
  }
  reset() { this.owed = 0; this.inflight = 0; this.lastMove = 0; this.gap = this.opt.minGapMs; this.prevMove = 0; }
}

// ---------- 화면이 움직인 줄 수 ----------
const keyOf = (s) => String(s ?? '').replace(/\s+$/, '');
// 빈 줄과 테두리·구분선만 있는 줄은 어디와도 같아 보여 맞추기에 쓰지 않는다
const distinct = (s) => /[^\s─━│┃═║╌╍┄┅┈┉╭╮╰╯┌┐└┘├┤┬┴┼—\-_=·.•…]/.test(s);

// 앞 화면(prev)과 새 화면(next)의 줄 글(배열)을 견줘, 글이 위로 d줄 움직였는지 찾는다(next[i] = prev[i + d]).
// d > 0: 위로 밀림(새 출력, 아래로 스크롤), d < 0: 아래로 밀림(위로 스크롤). 머리줄·입력칸처럼 제자리인 줄은 견주지 않는다.
// 돌려준 lo..hi는 이번에 함께 움직인 영역(새로 드러난 줄 포함)이다. 움직임이 없거나 확실하지 않으면 { d: 0 }
export function findShift(prev, next, { minMatch = 2 } = {}) {
  if (!prev || !next || prev.length !== next.length) return { d: 0 };
  const n = next.length;
  const P = prev.map(keyOf), N = next.map(keyOf);
  const changed = [];
  for (let i = 0; i < n; i++) if (N[i] !== P[i] && distinct(N[i])) changed.push(i);
  if (!changed.length) return { d: 0 };
  const where = new Map();
  P.forEach((t, j) => { if (distinct(t)) { const a = where.get(t); if (a) a.push(j); else where.set(t, [j]); } });
  const count = new Map();
  let seen = 0; // 앞 화면 어딘가에 있던 줄(새로 드러난 줄은 세지 않는다)
  for (const i of changed) { const js = where.get(N[i]); if (!js) continue; seen++; for (const j of js) { const d = j - i; if (d) count.set(d, (count.get(d) || 0) + 1); } }
  let best = 0, bc = 0;
  for (const [d, c] of count) if (c > bc || (c === bc && Math.abs(d) < Math.abs(best))) { best = d; bc = c; }
  if (!best || bc < minMatch || bc < seen * 0.5) return { d: 0 };
  let lo = n, hi = -1;
  for (let i = 0; i < n; i++) { const j = i + best; if (j >= 0 && j < n && N[i] === P[j] && distinct(N[i])) { if (i < lo) lo = i; if (i > hi) hi = i; } }
  const fixed = (r) => P[r] === N[r] && distinct(N[r]); // 제자리 줄(머리줄, 입력칸, 상태 줄)
  // 새로 드러난 줄(움직인 줄 수만큼)과, 그 바로 옆에서 글이 바뀐 줄 EXTRA개(겹쳐 그린 안내가 있는 영역 끝 줄)까지 영역으로 본다
  const EXTRA = 2;
  if (best > 0) {
    for (let k = 1; k <= best && hi + 1 < n && !fixed(hi + 1); k++) hi++;
    for (let k = 0; k < EXTRA && hi + 1 < n && N[hi + 1] !== P[hi + 1]; k++) hi++;
  } else {
    for (let k = 1; k <= -best && lo - 1 >= 0 && !fixed(lo - 1); k++) lo--;
    for (let k = 0; k < EXTRA && lo - 1 >= 0 && N[lo - 1] !== P[lo - 1]; k++) lo--;
  }
  return { d: best, lo, hi };
}

// P409: 영역 안 글이 많이 바뀌었는데 움직인 줄 수를 못 찾았다(앞뒤 화면에 겹친 줄이 없다: 한 프레임에 영역보다 많이 넘어감).
// 바뀐 줄(구분되는 글)이 영역의 절반 이상이고 3줄 이상일 때
export function lostFrame(prev, next, lo, hi) {
  if (!prev || !next || prev.length !== next.length || hi < lo) return false;
  let n = 0;
  for (let i = Math.max(0, lo); i <= Math.min(hi, next.length - 1); i++) if (keyOf(prev[i]) !== keyOf(next[i]) && distinct(keyOf(next[i]))) n++;
  return n >= 3 && n * 2 >= hi - lo + 1;
}

// 화면 줄들을 이어 붙인 문서. 줄은 칸 배열(넓은 글자의 오른쪽 반 칸은 '')이다.
// top: 화면 0번 줄의 문서 줄 번호, lo..hi: 스크롤되는 영역(머리줄·입력칸을 뺀 줄). 처음에는 화면 전체다.
// P409: update(rows, { dir })의 dir은 판이 보낸 휠이 아직 화면에 안 보인 방향(아래 +1, 위 -1, 없으면 0).
//   겹친 줄 없이 영역이 많이 바뀌면(lostFrame) { lost: true }를 돌려주고, 휠 때문이면(dir) 본 줄을 덮지 않게 새 화면을 그 방향으로
//   빈 줄 하나 건너 이어 붙인다(그 사이 줄은 못 봤다). 휠이 아니면(빠른 출력, 다시 그림) 예전처럼 그 자리에 쓴다
export class TermDoc {
  constructor(rows) { this.lines = new Map(); this.top = 0; this.prev = null; this.lo = 0; this.hi = -1; if (rows) this.reset(rows); }
  reset(rows) {
    this.lines.clear(); this.top = 0; this.lo = 0; this.hi = rows.length - 1;
    this.prev = rows.map(rowText);
    this.prevCells = rows.map(rowCells);
    rows.forEach((r, i) => this.lines.set(i, rowCells(r)));
  }
  // 새 화면. 크기가 바뀌었으면 { resized: true }(줄이 다시 감겨 문서를 이어 갈 수 없다)
  update(rows, { dir = 0 } = {}) {
    const texts = rows.map(rowText);
    if (!this.prev || this.prev.length !== texts.length) { this.reset(rows); return { d: 0, resized: true }; }
    const s = findShift(this.prev, texts);
    if (s.d) { this.top += s.d; this.lo = s.lo; this.hi = s.hi; }
    else if (lostFrame(this.prev, texts, this.lo, this.hi)) {
      s.lost = true;
      if (dir) {
        const old = this.top;
        this.top += Math.sign(dir) * (this.hi - this.lo + 2);
        // 건넌 빈 줄(못 본 자리)에 남은 옛 줄(처음 화면의 입력칸 등)은 지운다
        const [a, b] = dir > 0 ? [old + this.hi + 1, this.top + this.lo - 1] : [this.top + this.hi + 1, old + this.lo - 1];
        for (let i = a; i <= b; i++) this.lines.delete(i);
      }
    }
    for (let i = this.lo; i <= this.hi; i++) {
      let cells = rowCells(rows[i]);
      // 영역 아래 끝 줄에 겹쳐 그린 안내(Claude Code의 "Jump to bottom (ctrl+End) ↓")는 글이 움직여도 같은 칸에 남는다. 문서에 넣지 않는다
      if (s.d && i >= this.hi - 1 && this.prevCells) cells = maskOverlay(this.prevCells[i], cells);
      this.lines.set(this.top + i, cells);
    }
    this.prev = texts;
    this.prevCells = rows.map(rowCells);
    return s;
  }
  line(i) { return this.lines.get(i) || null; }
}
// 글이 움직였는데 같은 줄의 오른쪽 끝 글(minRun칸 이상, 앞에 gap칸 이상 빈칸)이 앞 화면과 같은 칸에 그대로 있으면 겹쳐 그린 안내로 보고 지운다
export function maskOverlay(prev, next, { minRun = 10, gap = 3 } = {}) {
  if (!prev || !next || prev.length !== next.length) return next;
  let e = next.length - 1;
  while (e >= 0 && (next[e] === ' ' || next[e] === '')) e--;
  if (e < 0) return next;
  let s = e;
  while (s > 0 && next[s - 1] === prev[s - 1]) s--;
  while (s <= e && (next[s] === ' ' || next[s] === '')) s++; // 같은 빈칸은 안내에 넣지 않는다
  if (e - s + 1 < minRun || s < gap) return next;
  for (let k = 1; k <= gap; k++) if (next[s - k] !== ' ') return next;
  let differs = false;
  for (let x = 0; x < s - gap && !differs; x++) differs = next[x] !== prev[x];
  if (!differs) return next;
  const out = next.slice();
  for (let x = s; x <= e; x++) out[x] = ' ';
  return out;
}

// 줄은 문자열(한 글자 = 한 칸)이거나 칸 배열
export const rowCells = (r) => (Array.isArray(r) ? r.slice() : [...String(r ?? '')]);
export const rowText = (r) => (Array.isArray(r) ? r.join('') : String(r ?? '')).replace(/\s+$/, '');

// ---------- 선택 범위 ----------
const before = (a, b) => a.line < b.line || (a.line === b.line && a.col < b.col);
export function orderRange(a, b) { return before(b, a) ? [b, a] : [a, b]; }
export const emptyRange = (a, b) => !a || !b || (a.line === b.line && a.col === b.col);

// 고른 글. 줄마다 끝 빈칸을 빼고 \r\n으로 잇는다(지금의 복사 규칙). lineAt(i) → 칸 배열 또는 null
export function rangeText(lineAt, a, b, cols) {
  return rangeLines(lineAt, a, b, cols).map((l) => l.text).join('\r\n');
}
// P406: 고른 줄마다 { text(rangeText의 그 줄), cells(고른 칸만, 앞쪽 안 고른 칸은 빈칸이라 열 자리가 화면과 같다), wrapped(앞 줄이 감겨 이어진 줄) }.
// wrappedAt(i): 셸 버퍼의 xterm isWrapped(없으면 false). 표를 Markdown으로 바꿀 때 쓴다(lib/term-table.js)
// soft: 셸 버퍼면 true. 터미널 서버가 다시 그린 프레임은 감김 표시(isWrapped)를 잃으므로 둘째 줄부터 soft(감김일 수 있음)로 적는다.
//   어느 줄을 이을지는 lib/term-table.js가 표 꼴을 보고 정한다
export function rangeLines(lineAt, a, b, cols, wrappedAt = () => false, { soft = false } = {}) {
  if (emptyRange(a, b)) return [];
  const [s, e] = orderRange(a, b);
  const out = [];
  for (let L = s.line; L <= e.line; L++) {
    const cells = lineAt(L) || [];
    let c0 = L === s.line ? s.col : 0;
    const c1 = L === e.line ? e.col : cols;
    if (c0 > 0 && cells[c0] === '') c0--; // 넓은 글자의 오른쪽 반에서 시작하면 그 글자부터
    const picked = cells.slice(0, c1).map((c, i) => (i < c0 ? ' ' : c));
    out.push({ text: cells.slice(c0, c1).join('').replace(/\s+$/, ''), cells: picked, wrapped: L > s.line && !!wrappedAt(L), soft: soft && L > s.line });
  }
  return out;
}

// 보이는 문서 줄 first..last 안의 부분을 xterm select(col, row, length)로 바꾼다(row = 문서 줄 - rowBase). 보이는 부분이 없으면 null
export function visibleSpan(a, b, { first, last, cols, rowBase = 0 }) {
  if (emptyRange(a, b) || last < first) return null;
  let [s, e] = orderRange(a, b);
  if (before(s, { line: first, col: 0 })) s = { line: first, col: 0 };
  if (before({ line: last, col: cols }, e)) e = { line: last, col: cols };
  if (!before(s, e)) return null;
  return { col: s.col, row: s.line - rowBase, length: (e.line - s.line) * cols + e.col - s.col };
}

// 두 번 누르기: 누른 칸의 낱말(xterm 기본 낱말 구분 글자와 같다). 빈칸을 누르면 이어진 빈칸
const SEP = new Set([' ', '(', ')', '[', ']', '{', '}', "'", '"', ',', '`']);
export function wordRange(cells, cell) {
  const at = (i) => { let c = cells[i]; if (c === '' && i > 0) c = cells[i - 1]; return c === undefined || c === '' ? ' ' : c; };
  const n = cells.length;
  if (!n) return [cell, cell];
  const cls = (c) => (c === ' ' ? 0 : SEP.has(c) ? 2 : 1);
  const k = cls(at(cell));
  if (k === 2) return [cell, cell + 1];
  let s = cell, e = cell + 1;
  while (s > 0 && cls(at(s - 1)) === k) s--;
  while (e < n && cls(at(e)) === k) e++;
  return [s, e];
}
// 세 번 누르기: 줄 전체(끝 빈칸 뺌)
export function lineRange(cells) {
  let e = cells.length;
  while (e > 0 && (cells[e - 1] === ' ' || cells[e - 1] === '')) e--;
  return [0, e];
}

// ---------- 셸 기록 ----------
// pane.read recent(ANSI)를 줄로. 색 글은 그대로 두고 맞추기용 글은 따로 만든다
export function stripAnsi(s) {
  return String(s ?? '').replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '').replace(/\x1b\[[0-9;:?]*[A-Za-z]/g, '').replace(/\x1b[()][A-Z0-9]/g, '');
}
// 터미널 기록 줄(history, 화면 너비로 감긴 줄, 화면 줄 포함, 끝 빈 줄은 빠짐) 가운데 지금 화면(screen) 위에 있는 줄 수.
// 화면의 글이 기록 끝부분과 줄마다 같아야 한다. 맞는 자리가 없으면 -1(넣지 않는다)
export function historyAbove(history, screen) {
  const H = history.map(keyOf), S = screen.map(keyOf);
  let last = S.length - 1;
  while (last >= 0 && !S[last]) last--;
  if (last < 0) return -1;
  for (let m = H.length - (last + 1); m >= 0; m--) {
    let ok = true;
    for (let i = 0; i <= last && ok; i++) ok = H[m + i] === S[i];
    if (ok) return m;
  }
  return -1;
}
// 셸 기록을 xterm에 넣는 글: 기록 줄을 쓰고 줄을 더 내려 모두 scrollback으로 보낸다(그다음 첫 전체 프레임이 화면을 그린다).
// 줄바꿈 L번이면 scrollback에 L - (rows - 1)줄이 들어가므로 history n줄 + rows번 내린다
export function historyPrefill(lines, rows) {
  if (!lines.length) return '';
  return lines.map((l) => `\x1b[0m${l}\x1b[0m`).join('\r\n') + '\r\n'.repeat(rows);
}
// 화면이 움직인 줄 수로 설명되지 않게 많이 바뀌었는가(빠른 출력이 한 프레임에 지나감, cls). 그러면 판 안 기록을 터미널 기록으로 다시 맞춘다
export function bigChange(prev, next, min = 3) {
  if (!prev || !next || prev.length !== next.length) return false;
  let n = 0;
  for (let i = 0; i < next.length; i++) if (keyOf(prev[i]) !== keyOf(next[i])) n++;
  return n >= min;
}

// xterm 화면 칸(색, 굵게 등)을 다시 쓸 수 있는 글로. 판 안 기록을 다시 맞출 때 reset 뒤 지금 화면을 그대로 되살린다.
// buffer: xterm IBuffer(getLine(y).getCell(x, cell)), base: 화면 첫 줄의 버퍼 줄, cell: 재사용할 칸 객체
export function sgrOf(c) {
  const p = ['0'];
  if (c.isBold()) p.push('1');
  if (c.isDim()) p.push('2');
  if (c.isItalic()) p.push('3');
  if (c.isUnderline()) p.push('4');
  if (c.isBlink()) p.push('5');
  if (c.isInverse()) p.push('7');
  if (c.isInvisible()) p.push('8');
  if (c.isStrikethrough()) p.push('9');
  const color = (rgb, pal, v, base, bright, ext) => {
    if (rgb) p.push(`${ext};2;${(v >> 16) & 255};${(v >> 8) & 255};${v & 255}`);
    else if (pal) p.push(v < 8 ? `${base + v}` : v < 16 ? `${bright + v - 8}` : `${ext};5;${v}`);
  };
  color(c.isFgRGB(), c.isFgPalette(), c.getFgColor(), 30, 90, 38);
  color(c.isBgRGB(), c.isBgPalette(), c.getBgColor(), 40, 100, 48);
  return `\x1b[${p.join(';')}m`;
}
export function serializeScreen(buffer, { base, rows, cols, cursorX, cursorY, cell }) {
  let out = '';
  for (let r = 0; r < rows; r++) {
    out += `\x1b[${r + 1};1H`;
    const line = buffer.getLine(base + r);
    let last = '';
    for (let x = 0; x < cols; x++) {
      const c = line && line.getCell(x, cell);
      if (!c) { if (last !== '\x1b[0m') { out += '\x1b[0m'; last = '\x1b[0m'; } out += ' '; continue; }
      if (c.getWidth() === 0) continue;
      const s = sgrOf(c);
      if (s !== last) { out += s; last = s; }
      out += c.getChars() || ' ';
    }
  }
  return `${out}\x1b[0m\x1b[${cursorY + 1};${cursorX + 1}H`;
}

// P409: 셸 프레임을 판 안 기록(xterm)에 어떻게 쓸까. 터미널 서버(hc)는 빠른 출력 때 다시 그린 화면이 아니라 원래 출력 흐름(줄바꿈으로
// 스스로 굴러감)을 보낸다. 그런 프레임에 영역을 한 번 더 올리면 같은 줄이 두 번 기록에 들어간다(P409 재현: 400줄 중 6~34줄이 두 번).
// selfScroll: 그림자 터미널(기록 있음)에 쓰며 스스로 굴러간 줄 수, shift: findShift의 d, big: bigChange
//   'write'  그대로 쓴다(스스로 굴러가면 밀려난 줄이 저절로 기록에 들어간다)
//   'scroll' 다시 그린 화면이 d줄 올라갔다: 영역을 올려 밀려난 줄을 기록으로 보낸 뒤 쓴다(scrollUpSeq)
//   'stale'  움직임으로 설명되지 않게 많이 바뀌었다: 쓰고, 출력이 멈추면 터미널 기록으로 다시 맞춘다
export function shellFrameAction({ selfScroll = 0, shift = 0, big = false } = {}) {
  if (selfScroll > 0) return 'write';
  if (shift > 0) return 'scroll';
  return big ? 'stale' : 'write';
}

// 새 출력으로 화면이 위로 d줄 밀렸을 때, 프레임을 쓰기 전 xterm에서 영역(1..hi+1 줄)을 d줄 올려 밀려난 줄을 scrollback으로 보내는 글.
// 영역 윗줄이 0이면 xterm은 밀린 줄을 scrollback에 넣는다. 커서는 저장했다 되돌린다
export function scrollUpSeq(d, hi, rows) {
  if (!(d > 0)) return '';
  const bottom = clamp(hi + 1, 1, rows);
  return `\x1b7\x1b[1;${bottom}r\x1b[${bottom};1H${'\n'.repeat(d)}\x1b[r\x1b8`;
}
