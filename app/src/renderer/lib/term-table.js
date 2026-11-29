// P406: 터미널에서 고른 표를 Markdown 표로 바꿔 복사한다(ARCH 7.2). 순수 함수만 둔다(단위 시험 p406-lib).
// 입력은 고른 줄의 칸 배열이다(lib/term-select.js rangeLines: 넓은 글자의 오른쪽 반 칸은 ''). 글이 아니라 칸으로 보므로
// 한글처럼 두 칸 글자가 있어도 열 자리가 정확하다. 모은 꼴(개발용 판에서 그리게 한 것, experiments/p406/forms):
// - Claude Code·dsh-tui: 가는 상자 ┌┬┐ │ ├┼┤ └┴┘, 위 테두리 앞 "● ", 행마다 ├┼┤ 줄, 칸 안 줄바꿈은 같은 행의 여러 물리 줄
// - Codex: 세로 테두리 없음. 머리 아래 ━ 토막들(두 칸 띄움), 행 사이 ─ 토막들, 칸 안 줄바꿈은 다음 줄의 그 열
// - AGY: 바깥 테두리 없음, 열 사이 │, 머리 아래 ──┼──, 행 사이 줄 없음
// - 그 밖(시험 자료): 굵은 ┏━┳┓┃, 이중 ╔═╦╗║, 둥근 ╭─┬╮, ASCII +---+ |, 칸을 채운 Markdown | a | b | / |---|
// 표 앞뒤의 보통 글은 지금의 복사 글 그대로 둔다. 표가 없으면 null(부르는 쪽이 지금 글을 쓴다).

import { copyText } from './term-input.js';

// 원래 글(상자 문자 그대로)로 복사하는 몸짓. 여기 한 곳에서 고른다. 사람이 A로 정했다(2026-11-29, P406 결정 카드).
//   'ctrl-shift-c'(A, 지금): 놓으면 늘 바꾸고(Ctrl+C·휴대폰 복사 막대도), 고른 글이 있을 때 Ctrl+Shift+C는 원래 글
//   'shift-release'(B): Shift를 누른 채 놓으면 원래 글(Shift+누르기로 선택을 늘려도 Shift를 누른 채라 원래 글이 된다)
export const RAW_COPY = 'ctrl-shift-c';
// how: 'select'(끌어 고르기를 놓음) | 'key'(Ctrl+C, Ctrl+Shift+C) | 'touch'(휴대폰 복사 막대). shiftKey: 그때 Shift
export function wantsRaw({ how, shiftKey = false } = {}, gesture = RAW_COPY) {
  if (gesture === 'shift-release') return how === 'select' && !!shiftKey;
  return how === 'key' && !!shiftKey;
}

const V = new Set([...'│┃║|╎╏┆┇┊┋']);
const H = new Set([...'─━═-=┄┅┈┉╌╍']);
const J = new Set([...'┌┐└┘├┤┬┴┼╭╮╯╰╔╗╚╝╠╣╦╩╬┏┓┗┛┣┫┳┻╋╞╡╪╟╢╫╒╕╘╛╓╖╙╜┍┑┕┙┝┥┯┷┿┎┒┖┚┠┨┰┸╂+:']);
const BULLET = new Set([...'●⏺•◆◇▶►*']);
const sp = (c) => c === ' ' || c === '' || c === undefined || c === '\t';

// 줄 앞 글머리(● • 등 + 빈칸)를 빈칸으로 바꾼 사본
function unbullet(cells) {
  let i = 0;
  while (i < cells.length && sp(cells[i])) i++;
  if (i < cells.length && BULLET.has(cells[i]) && sp(cells[i + 1])) { const c = cells.slice(); c[i] = ' '; return c; }
  return cells;
}
function extent(cells) {
  let a = 0, b = cells.length - 1;
  while (a <= b && sp(cells[a])) a++;
  while (b >= a && sp(cells[b])) b--;
  return [a, b]; // a > b면 빈 줄
}
// 줄 종류: 'blank' | 'rule'(가로줄+이음 글자, 상자 줄) | 'seg'(가로줄 토막 둘 이상, Codex) | 'line'(가로줄 하나뿐) | 'data'(세로 테두리가 있는 글) | 'text'
function kindOf(cells) {
  const [a, b0] = extent(cells);
  // 가로줄 뒤에 두 칸 넘게 띄우고 붙은 짧은 꾸밈(dsh-tui 접기 표시 "┐   ▾")은 보지 않는다
  let b = b0;
  { let k = b0, n = 0; while (k >= a && !sp(cells[k]) && n < 4) { k--; n++; } if (n && n <= 3 && k - 2 >= a && sp(cells[k]) && sp(cells[k - 1]) && !H.has(cells[b0]) && !J.has(cells[b0]) && !V.has(cells[b0])) { let m = k; while (m >= a && sp(cells[m])) m--; if (m >= a && (H.has(cells[m]) || J.has(cells[m]))) b = m; } }
  if (a > b) return 'blank';
  let h = 0, j = 0, v = 0, other = 0, runs = 0, inRun = false;
  for (let i = a; i <= b; i++) {
    const c = cells[i];
    if (H.has(c)) { h++; if (!inRun) { runs++; inRun = true; } continue; }
    inRun = false;
    if (J.has(c)) j++; else if (V.has(c)) v++; else if (!sp(c)) other++;
  }
  if (!other && h >= 3) {
    if (j || v) return 'rule';
    return runs >= 2 ? 'seg' : 'line';
  }
  return v ? 'data' : 'text';
}

// 칸 안 글: 칸 [s, e)의 글자를 잇고 앞뒤 빈칸을 뺀다
const textOf = (cells, s, e) => cells.slice(Math.max(0, s), Math.max(0, e)).filter((c) => c !== '').map((c) => (c === undefined ? ' ' : c)).join('').trim();
const esc = (s) => s.replace(/(^|[^\\])\|/g, (m, p) => p + '\\|').replace(/(^|[^\\])\|/g, (m, p) => p + '\\|'); // 이미 \|면 두 번 붙이지 않는다

// 여러 물리 줄 = 한 행: 열마다 빈칸 아닌 글을 빈칸 하나로 잇는다
function joinRow(rows) {
  const n = Math.max(0, ...rows.map((r) => r.length));
  const out = [];
  for (let k = 0; k < n; k++) out.push(rows.map((r) => r[k] || '').filter(Boolean).join(' '));
  return out;
}
// 줄마다 한 행. 첫 칸이 비고 앞 행이 있으면 앞 행의 칸 안 줄바꿈으로 본다(행 사이 줄이 없는 표, AGY)
function lineRows(lines, rows = []) {
  const first = rows.length;
  for (const line of lines) {
    if (rows.length > first && !line[0] && line.some(Boolean)) rows[rows.length - 1] = joinRow([rows[rows.length - 1], line]);
    else rows.push(line);
  }
  return rows;
}
// groups: 가로줄로 나뉜 줄 묶음. 묶음이 셋 이상이면 행마다 가로줄이 있는 표(Claude Code·Codex)라 묶음 = 행.
// 둘이면 머리 + 줄마다 한 행(AGY), 하나면(가로줄을 고르지 않음) 줄마다 한 행. 어느 쪽이든 첫 행이 Markdown 머리가 된다
function rowsOf(groups) {
  if (groups.length >= 3) return groups.map(joinRow);
  if (groups.length === 2) return lineRows(groups[1], [joinRow(groups[0])]);
  return lineRows(groups[0] || []);
}
function markdown(rows) {
  const n = Math.max(1, ...rows.map((r) => r.length));
  const line = (r) => '| ' + Array.from({ length: n }, (_, k) => esc(r[k] || '')).join(' | ') + ' |';
  return [line(rows[0] || []), '|' + ' --- |'.repeat(n), ...rows.slice(1).map(line)];
}

// 세로 테두리 표: [i, j) 줄. 열 경계는 가로줄의 이음 글자 자리(가로줄이 없으면 모든 줄의 세로 테두리 자리)다.
// 칸 안의 |는 경계 자리가 아니라 칸을 나누지 않는다. 표 앞뒤에 붙은, 경계와 맞지 않는 글 줄(| 가 든 보통 글)은 표에서 뺀다
// → { i, j(표로 본 줄), rows } 또는 null
const SEPJ = (c) => V.has(c) || (J.has(c) && c !== ':');
function boxTable(L, i, j) {
  const all = L.slice(i, j);
  const rules = all.filter((l) => l.kind === 'rule');
  const width = Math.max(...all.map((l) => l.cells.length));
  const common = (ls, ok) => {
    const out = [];
    for (let p = 0; p < width; p++) {
      let seen = 0, good = true;
      for (const l of ls) { const [a, b] = extent(l.cells); if (p < a || p > b) continue; if (!ok(l.cells[p])) { good = false; break; } seen++; }
      if (good && seen) out.push(p);
    }
    return out;
  };
  const seps = rules.length ? common(rules, SEPJ) : common(all, (c) => V.has(c));
  if (!seps.length) return null;
  const fit = (l) => { if (l.kind === 'rule') return true; const [a, b] = extent(l.cells); return seps.every((p) => p < a || p > b || V.has(l.cells[p])) && seps.some((p) => p >= a && p <= b); };
  while (i < j && !fit(L[i])) i++;
  while (j > i && !fit(L[j - 1])) j--;
  const lines = L.slice(i, j);
  const data = lines.filter((l) => l.kind === 'data');
  if (!data.length || !lines.every(fit)) return null; // 가운데 줄이 경계와 맞지 않으면 표가 아니다(어긋난 상자 등)
  // ASCII | 만 쓴 표는 가로줄(|---| 또는 +---+)이 있어야 표로 본다(셸의 "a | b" 같은 글을 바꾸지 않는다)
  const ascii = data.every((l) => seps.every((p) => l.cells[p] !== undefined && !sp(l.cells[p]) ? l.cells[p] === '|' : true));
  if (ascii ? !rules.length : !rules.length && data.length < 2) return null;
  const left = data.every((l) => !textOf(l.cells, 0, seps[0]));
  // 오른쪽 테두리 뒤의 짧은 꾸밈(dsh-tui 접기 표시 "│   ▾")은 칸이 아니다
  const deco = (s) => !s || /^[^\p{L}\p{N}]{1,2}$/u.test(s);
  const right = data.every((l) => deco(textOf(l.cells, seps[seps.length - 1] + 1, l.cells.length)));
  const bounds = [left ? null : -1, ...seps, right ? null : width + 1].filter((x) => x !== null); // right면 마지막 경계 뒤(꾸밈)는 버린다
  if (bounds.length < 3) return null; // 열이 하나면 표가 아니라 상자(안내 상자·입력칸 테두리)다
  const cut = (cells) => { const r = []; for (let k = 0; k + 1 < bounds.length; k++) r.push(textOf(cells, bounds[k] + 1, bounds[k + 1])); return r; };
  const groups = [];
  let cur = null;
  for (const l of lines) {
    if (l.kind === 'rule') { cur = null; continue; }
    if (!cur) groups.push((cur = []));
    cur.push(cut(l.cells));
  }
  return { i, j, rows: rowsOf(groups) };
}

// Codex 꼴: seg 줄(가로줄 토막들)이 열이다. 머리는 첫 seg 줄 바로 위의 맞는 줄들
function segTable(L, r) {
  const spans = [];
  const cells = L[r].cells;
  for (let p = 0; p < cells.length; p++) if (H.has(cells[p])) { const s = p; while (p < cells.length && H.has(cells[p])) p++; spans.push([s, p]); }
  if (spans.length < 2) return null;
  const fits = (l) => { const [a, b] = extent(l.cells); if (a > b) return false; for (let p = a; p <= b; p++) if (!sp(l.cells[p]) && !spans.some(([s, e]) => p >= s && p < e)) return false; return true; };
  const isSeg = (l) => l.kind === 'seg' && fits(l);
  let i = r;
  while (i > 0 && L[i - 1].kind !== 'blank' && !isSeg(L[i - 1]) && fits(L[i - 1])) i--;
  let j = r + 1;
  while (j < L.length && L[j].kind !== 'blank' && (isSeg(L[j]) || fits(L[j]))) j++;
  const lines = L.slice(i, j);
  if (!lines.some((l) => !isSeg(l))) return null;
  const cut = (c) => spans.map(([s, e], k) => textOf(c, k ? s : 0, k + 1 < spans.length ? spans[k + 1][0] : c.length));
  const groups = [];
  let cur = null;
  for (const l of lines) {
    if (isSeg(l)) { cur = null; continue; }
    if (!cur) groups.push((cur = []));
    cur.push(cut(l.cells));
  }
  return { i, j, rows: rowsOf(groups) };
}

// Claude Code 좁은 폭 꼴(창 63칸에서 봄): 표 대신 행마다 "키: 값" 줄 묶음, 묶음 사이 ──── 한 줄. 값이 길면 더 들여 쓴 다음 줄로 이어진다.
// 묶음이 둘 이상이고 키 차례가 모두 같을 때만(키 둘 이상) 표로 본다. 머리 = 키. → { i, j, rows } 또는 null
const recordAt = (L, i) => KEY.test(L[i].cells.filter((c) => c !== '').join('').trim());
const KEY = /^([^:：│|]{1,40}?)[:：] (.*)$/;
function recordTable(L, i) {
  const str = (l) => l.cells.filter((c) => c !== '').map((c) => (c === undefined ? ' ' : c)).join('');
  const [ind] = extent(L[i].cells);
  const recs = [];
  let cur = null, field = null, j = i;
  for (; j < L.length; j++) {
    const l = L[j];
    if (l.kind === 'line' && cur) { cur = null; field = null; continue; }
    if (l.kind === 'blank') break;
    const [a] = extent(l.cells);
    const s = str(l).trim();
    const m = a === ind ? KEY.exec(s) : null;
    if (m) { if (!cur) recs.push((cur = [])); cur.push((field = [m[1].trim(), m[2].trim()])); continue; }
    if (field && a > ind) { field[1] = (field[1] + ' ' + s).trim(); continue; }
    break;
  }
  while (j > i && L[j - 1].kind === 'line') j--; // 끝의 구분선은 표 밖 글로 둔다
  if (recs.length < 2) return null;
  const keys = recs[0].map((f) => f[0]);
  if (keys.length < 2 || !recs.every((r) => r.length === keys.length && r.every((f, k) => f[0] === keys[k]))) return null;
  return { i, j, rows: [keys, ...recs.map((r) => r.map((f) => f[1]))] };
}

// lines: [{ cells, text, wrapped, soft }] (wrapped: 앞 줄이 터미널 폭에서 감겨 이어진 줄, xterm isWrapped.
//   soft: 감김을 알 수 없는 셸 버퍼 줄. 터미널 서버가 다시 그린 셸 화면은 isWrapped를 잃는다(P406 창 시험에서 봄))
// → { text(\r\n으로 이은 복사 글), tables(바꾼 표 수) } 또는 null(바꿀 표 없음)
// soft 줄 가운데 표의 왼쪽 끝에서 테두리 글자로 시작하지 않는 줄(감긴 꼬리 "-----+", "      |")을 앞 줄에 이어 본다.
// 이어 붙인 쪽이 표로 바꾼 줄이 더 많을 때만 쓴다(감기지 않은 표·보통 글은 그대로)
const START = new Set([...'+|│┃║┌├└╭╰╔╠╚┏┣┗╞╟']);
export function tableCopy(lines) {
  const ls = lines || [];
  const a = convert(ls, (l) => l.wrapped);
  let b = null;
  if (ls.some((l) => l.soft && !l.wrapped)) {
    const first = (l) => { const [s] = extent(l.cells || []); return s < (l.cells || []).length ? s : -1; };
    const edges = ls.map((l) => { const f = first(l); return f >= 0 && START.has(l.cells[f]) ? f : Infinity; });
    const left = Math.min(...edges);
    const tail = ls.map((l, k) => { if (!l.soft || l.wrapped || k === 0 || first(ls[k - 1]) < 0) return false; const f = first(l); return f >= 0 && (!START.has(l.cells[f]) || f !== left); });
    if (Number.isFinite(left) && tail.some(Boolean)) b = convert(ls, (l, k) => l.wrapped || tail[k]);
  }
  const best = b && b.used > a.used ? b : a;
  return best.tables ? { text: best.out.join('\r\n'), tables: best.tables } : null;
}
function convert(lines, joins) {
  // 감긴 줄은 이어 붙여 한 줄로 본다. 표가 아닌 줄은 물리 줄 글 그대로 낸다
  const L = [];
  (lines || []).forEach((l, k) => {
    const cells = l.cells || [];
    if (joins(l, k) && L.length) { const p = L[L.length - 1]; p.cells = p.cells.concat(cells); p.texts.push(l.text); }
    else L.push({ cells, texts: [l.text] });
  });
  for (const l of L) { l.cells = unbullet(l.cells); l.kind = kindOf(l.cells); }
  const out = [];
  let tables = 0, used = 0;
  const emit = (a, b) => { for (let q = a; q < b; q++) out.push(...L[q].texts); };
  for (let i = 0; i < L.length;) {
    const k = L[i].kind;
    let t = null;
    if (k === 'rule' || k === 'data') {
      let j = i;
      while (j < L.length && (L[j].kind === 'rule' || L[j].kind === 'data')) j++;
      t = boxTable(L, i, j);
    }
    if (!t && (k === 'text' || k === 'data') && (i === 0 || L[i - 1].kind !== 'text' || !recordAt(L, i - 1))) t = recordTable(L, i);
    if (!t && k !== 'blank' && k !== 'line') {
      // Codex: 몇 줄 안에 seg 줄(가로줄 토막들)이 있으면 그 위아래 맞는 줄까지
      let r = i;
      while (r < L.length && (L[r].kind === 'text' || L[r].kind === 'data') && r - i < 4) r++;
      if (r < L.length && L[r].kind === 'seg') { t = segTable(L, r); if (t && t.i < i) t = null; }
    }
    if (t && t.rows.length) { emit(i, t.i); out.push(...markdown(t.rows)); tables++; for (let q = t.i; q < t.j; q++) used += L[q].texts.length; i = t.j; }
    else { emit(i, i + 1); i++; }
  }
  return { out, tables, used };
}

// 복사 길(끌어 고르기, Ctrl+C·Ctrl+Shift+C, 휴대폰 복사 막대)이 모두 부르는 한 곳. lines: TermSelection.lines()
// → { text(클립보드에 쓸 글), table(Markdown으로 바꿨는가) }. raw면, 또는 바꿀 표가 없으면 지금 글(copyText) 그대로다
export function copyPayload(lines, { raw = false } = {}) {
  const plain = copyText((lines || []).map((l) => l.text).join('\r\n'));
  if (raw) return { text: plain, table: false };
  const t = tableCopy(lines);
  return t ? { text: copyText(t.text), table: true } : { text: plain, table: false };
}

// 시험·도구용: 글 한 줄 → 칸 배열(동아시아 넓은 글자는 두 칸, 오른쪽 반은 '')
export function cellsOf(s) {
  const out = [];
  for (const ch of String(s ?? '')) { out.push(ch); if (wide(ch.codePointAt(0))) out.push(''); }
  return out;
}
function wide(cp) {
  return (cp >= 0x1100 && cp <= 0x115f) || (cp >= 0x2e80 && cp <= 0xa4cf) || (cp >= 0xac00 && cp <= 0xd7a3) || (cp >= 0xf900 && cp <= 0xfaff) || (cp >= 0xfe30 && cp <= 0xfe4f) || (cp >= 0xff00 && cp <= 0xff60) || (cp >= 0xffe0 && cp <= 0xffe6) || (cp >= 0x1f300 && cp <= 0x1faff) || (cp >= 0x20000 && cp <= 0x3fffd);
}
