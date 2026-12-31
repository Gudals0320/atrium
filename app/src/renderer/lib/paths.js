// P393: 터미널 글 속 파일·폴더 경로를 찾고 푸는 계산(DOM 없이 단위 시험한다, p393-lib). 여는 곳은 창 main(main/path-open.mjs).
// - 찾는 꼴: 절대(C:\\x, C:/x), Git Bash 꼴(/c/x), 집 폴더(~/x), 상대(빗금이 든 것: src/a.js, ./x, ../x, docs/), 확장자 붙은 이름(package.json)
//   따옴표로 묶인 것은 빈칸이 들어도 찾는다. 묶이지 않은 것은 빈칸에서 끝나고, P424부터 빗금 든 조각 뒤로 빈칸 하나씩 끼고 이어지는 조각을
//   붙여 본 후보(joined)를 더한다(있는 것만 밑줄이라 main이 거른다). UNC(\\\\서버\\…)와 http(s)·file: 주소는 경로로 보지 않는다.
// - P424: 진짜 줄바꿈으로 나뉜 경로(breakJoins: 윗줄 끝 조각 + 아랫줄 첫 조각). 앞에서 말한 폴더에 기댄 상대 경로는 term-links.js가 맥락 폴더로 푼다.
// - 끝의 줄·열 꼬리(:12, :12:3, (12,3), #L12)와 문장 부호, 짝 없는 닫는 괄호는 뗀다. 앞의 @(Claude Code의 파일 언급)도 뗀다.
// - 있는지는 창 main이 본다(있는 것만 밑줄). 이 파일은 후보와 그 절대 경로 후보만 만든다.
import { findUrls } from './links.js';

// 누르기 규칙 한 곳(P393 Q1): PC 마우스는 Ctrl(Cmd)+왼쪽 누르기로 연다. 그냥 누르기로 바꾸려면 이 함수만 고친다.
// 가운데 누르기(탐색기에서 고른 채 보이기)는 바꿈쇠 없이. 손가락·펜은 경로를 열지 않는다(PC의 파일을 손가락으로 실수로 열지 않게).
export function pathOpensOnClick(ev, pointerType) {
  if (pointerType === 'touch' || pointerType === 'pen' || !ev) return null;
  if (ev.button === 1) return 'reveal';
  if (ev.button === 0 && (ev.ctrlKey || ev.metaKey)) return 'open';
  return null;
}

const QUOTES = { '"': '"', "'": "'", '\u0060': '\u0060' };
// 묶이지 않은 경로 조각의 끝: 빈칸, 따옴표, 백틱, 꺾쇠, |, *, ?, =
const STOP = /[\s"'\u0060<>|*?=]/;
const TAIL = /(?::\d+(?::\d+)?|\(\d+(?:,\s?\d+)?\)|#L\d+(?:-L?\d+)?)$/; // 줄·열 꼬리
const PUNCT = /[.,;:!?]+$/;
const PAIRS = { ')': '(', ']': '[', '}': '{' };
const LEADS = /^[@([{<]+/;
const MAX_LEN = 400;
const JOIN_MAX = 3; // P424: 빈칸을 끼고 붙여 볼 조각 수 상한
const EXT_END = /\.[A-Za-z][A-Za-z0-9]{0,7}$/; // 확장자로 끝남(이미 파일 이름이면 빈칸 너머로 잇지 않는다)
const PATH_START = /^(?:\.{1,2}[\\/]|~[\\/]|[A-Za-z]:[\\/]|\/[A-Za-z]\/|@)/; // 새 경로의 머리(이어 붙이지 않는다)
const LIST_END = /[,;:]$/; // 목록·이름표 끝(그 뒤는 다른 것)

// 조각 끝 정리: 꼬리·문장 부호·짝 없는 닫는 괄호를 되풀이해 뗀다
function trimTail(s) {
  for (;;) {
    const before = s;
    s = s.replace(TAIL, '').replace(PUNCT, '');
    const last = s[s.length - 1];
    if (PAIRS[last]) {
      const open = s.split(PAIRS[last]).length - 1, close = s.split(last).length - 1;
      if (close > open) s = s.slice(0, -1);
    }
    if (s === before) return s;
  }
}

// 경로처럼 보이는지(있는지는 main이 본다)
export function looksLikePath(s) {
  if (!s || s.length > MAX_LEN) return false;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(s) || /^(?:file|mailto|data|javascript):/i.test(s)) return false; // 주소
  if (/^[\\/]{2}/.test(s)) return false; // UNC·//로 시작
  if (/^[A-Za-z]:[\\/]/.test(s)) return true; // 절대
  if (/^\/[A-Za-z]\//.test(s)) return true; // Git Bash 꼴 /c/…(빗금까지. cmd /c 같은 옵션은 빼려고)
  if (/^~[\\/]/.test(s)) return s.length > 2;
  if (/^[\\/]/.test(s)) return false; // 그 밖의 / 로 시작(유닉스 절대·드라이브 루트 상대)은 보지 않는다
  if (/^-/.test(s)) return false; // 명령 옵션
  if (/[\\/]/.test(s)) return /[A-Za-z0-9_\u0080-\uffff]/.test(s) && !/^[\d\s/.:,-]+$/.test(s); // 상대(빗금이 든 것). 1/2, 12:30/… 같은 수는 뺀다
  return /^[\w.\u0080-\uffff-]*[\w\u0080-\uffff-]\.[A-Za-z][A-Za-z0-9]{0,7}$/.test(s) && !/^\.\w+$/.test(s); // 확장자 붙은 이름(.env 같은 점 파일 하나는 뺀다)
}

// 조각 하나(start: 글 속 자리) → 후보. 끝에 붙은 ASCII 밖 글자(한글 조사 등)를 뗀 것도 함께 넣는다(긴 것부터, 있는 것이 이긴다)
function candidate(text, start, end) {
  let s = text.slice(start, end);
  const lead = s.match(LEADS);
  if (lead) { s = s.slice(lead[0].length); start += lead[0].length; }
  const tries = [];
  const add = (raw) => { const p = trimTail(raw); if (looksLikePath(p) && !tries.some((t) => t.path === p)) tries.push({ end: start + p.length, path: p }); };
  add(s);
  const m = s.match(/^(.*?[\x21-\x7e])[^\x00-\x7f]+$/); // 끝의 ASCII 밖 글자 덩어리
  if (m) add(m[1]);
  return tries.length ? { start, tries } : null;
}

// 묶이지 않은 조각의 끝(i부터)
function tokEnd(text, i) {
  let j = i;
  while (j < text.length && !STOP.test(text[j]) && !QUOTES[text[j]]) j++;
  return j;
}

// P424: 따옴표 없이 빈칸 든 경로("(실습자료/2차 실습/)", C:\Program Files\x). 빗금 든 첫 조각 뒤로 빈칸 하나씩 끼고 JOIN_MAX 조각까지 붙인 후보(긴 것부터, joined).
// 첫 조각이 확장자로 끝나거나 쉼표·쌍점으로 끝나면 잇지 않고, 새 경로 머리(./ ~/ C:\ /c/ @)나 꼬리·문장 부호뿐인 조각 앞에서 멈춘다
function spaceJoins(text, i, j, c, overlaps) {
  if (LIST_END.test(text.slice(i, j)) || !c.tries.some((t) => /[\\/]/.test(t.path)) || c.tries.some((t) => EXT_END.test(t.path))) return [];
  let out = [];
  let k = j;
  for (let n = 0; n < JOIN_MAX; n++) {
    if (text[k] !== ' ') break;
    const s = k + 1, e = tokEnd(text, s);
    if (e === s || overlaps(s, e)) break;
    const tok = text.slice(s, e);
    if (PATH_START.test(tok) || !/[A-Za-z0-9\u0080-\uffff]/.test(trimTail(tok))) break;
    const jc = candidate(text, i, e);
    if (jc) out = [...jc.tries.filter((t) => /\s/.test(t.path)).map((t) => ({ ...t, joined: true })), ...out];
    if (LIST_END.test(tok)) break;
    k = e;
  }
  const seen = new Set(c.tries.map((t) => t.path));
  return out.filter((t) => !seen.has(t.path) && seen.add(t.path));
}

// 글 속 경로 후보들: [{ start, tries: [{ end(끝 다음 자리), path, joined? }] }]. skip: 빼는 자리 [{ start, end }](http 주소)
export function findPaths(text, skip = []) {
  const out = [];
  if (!text) return out;
  const overlaps = (a, b) => skip.some((r) => a < r.end && b > r.start);
  let i = 0;
  const n = text.length;
  while (i < n) {
    const ch = text[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (QUOTES[ch]) {
      const close = text.indexOf(QUOTES[ch], i + 1);
      if (close > i + 1) {
        const inner = text.slice(i + 1, close);
        // 따옴표 안이 통째로 경로면 빈칸이 들어도 하나로 본다
        if (/\s/.test(inner) && !/[\r\n"<>|*?]/.test(inner) && looksLikePath(trimTail(inner.replace(LEADS, '')))) {
          if (!overlaps(i + 1, close)) { const c = candidate(text, i + 1, close); if (c) out.push(c); }
          i = close + 1; continue;
        }
      }
      i++; continue;
    }
    const j = tokEnd(text, i);
    if (j > i) {
      if (!overlaps(i, j)) {
        const c = candidate(text, i, j);
        if (c) {
          const joins = spaceJoins(text, i, j, c, overlaps); // P424
          if (joins.length) c.tries = [...joins, ...c.tries];
          out.push(c);
        }
      }
      i = j;
    } else i++;
  }
  return out;
}

// Windows 경로 정리: 빗금 → 역빗금, . 과 .. 풀기, 드라이브 대문자. 드라이브 절대 경로가 아니면 null
export function normWin(p) {
  const m = /^([A-Za-z]):[\\/]?(.*)$/.exec(String(p || ''));
  if (!m) return null;
  const parts = [];
  for (const seg of m[2].split(/[\\/]+/)) {
    if (!seg || seg === '.') continue;
    if (seg === '..') { parts.pop(); continue; }
    parts.push(seg);
  }
  return `${m[1].toUpperCase()}:\\${parts.join('\\')}`;
}

// 후보 경로 → 볼 절대 경로들(앞의 것부터). bases: 상대 경로를 풀 폴더들(세션의 지금 폴더 → 작업 폴더 → git 뿌리), home: 집 폴더
export function absCandidates(raw, { bases = [], home = null } = {}) {
  const s = String(raw || '');
  let out = [];
  if (/^[A-Za-z]:[\\/]/.test(s)) out = [normWin(s)];
  else if (/^\/[A-Za-z]\//.test(s)) out = [normWin(`${s[1]}:${s.slice(2)}`)];
  else if (/^~[\\/]/.test(s)) out = home ? [normWin(`${home}\\${s.slice(2)}`)] : [];
  else if (!/^[\\/]/.test(s)) out = bases.filter(Boolean).map((b) => normWin(`${b}\\${s}`));
  return [...new Set(out.filter(Boolean))];
}

// 터미널 칸 배열 → 경로 링크 후보 자리(lib/links.js cellLinks와 같은 칸 규칙). 같은 줄의 http(s) 주소 자리와는 겹치지 않는다
// 돌려줌: [{ start, tries: [{ path, range }] }]
export function cellPaths(cells) {
  const { text, at } = cellText(cells);
  return findPaths(text, findUrls(text)).map(({ start, tries }) => ({
    start,
    tries: tries.map(({ end, path, joined }) => ({ path, ...(joined ? { joined: true } : {}), range: cellRange(at, start, end) })),
  }));
}

const cellRange = (at, start, end) => ({ start: { x: at[start].x, y: at[start].y }, end: { x: at[end - 1].x, y: at[end - 1].y } });
function cellText(cells) {
  let text = '';
  const at = [];
  for (const c of cells) { const ch = c.ch || ' '; for (let i = 0; i < ch.length; i++) { text += ch[i]; at.push(c); } }
  return { text, at };
}
// 칸들의 글(줄 머리 표시 보기용)
export const cellsText = (cells) => cellText(cells).text;

// P424: 진짜 줄바꿈으로 나뉜 경로. Claude Code·Codex는 xterm 감싸기가 아니라 줄을 끊어 감싸서(다음 줄은 들여쓰기) 한 경로가 두 줄에 갈린다.
// 윗줄 끝 조각(빗금 든 경로 꼴, 쉼표·쌍점으로 끝나지 않음) + 아랫줄 첫 조각(들여쓰기 뺌, 목록 표시·새 경로 머리 아님)을
// 빈칸 없이(긴 조각을 끊은 것)·빈칸 하나로(빈칸에서 끊은 것) 이어 본다. 돌려줌: [{ path, up: 윗줄 칸 범위, down: 아랫줄 칸 범위 }](앞의 것부터)
const BULLET = /^(?:[-*+•●⏺·▪◦>❯›|│└├⎿]|\d+[.)])$/;
export function breakJoins(upCells, downCells) {
  const U = cellText(upCells || []), D = cellText(downCells || []);
  let e = U.text.length;
  while (e > 0 && /\s/.test(U.text[e - 1])) e--;
  let s = e;
  while (s > 0 && !STOP.test(U.text[s - 1]) && !QUOTES[U.text[s - 1]]) s--;
  let a = 0;
  while (a < D.text.length && /\s/.test(D.text[a])) a++;
  const b = tokEnd(D.text, a);
  if (s === e || a === b) return [];
  let head = U.text.slice(s, e);
  const lead = head.match(LEADS);
  if (lead) { head = head.slice(lead[0].length); s += lead[0].length; }
  const tail = D.text.slice(a, b);
  if (!head || LIST_END.test(head) || BULLET.test(tail) || PATH_START.test(tail)) return [];
  // 머리: 윗줄 끝 조각, 그리고 그 조각까지 빈칸을 끼고 이은 후보(빈칸 든 경로가 줄바꿈으로도 끊긴 것. 긴 것부터)
  const heads = findPaths(U.text, findUrls(U.text)).flatMap((c) => c.tries.filter((t) => t.joined && t.end === e && c.start < s && U.text.slice(c.start, e) === t.path).map((t) => ({ head: t.path, s: c.start })));
  if (/[\\/]/.test(head) && looksLikePath(trimTail(head))) heads.push({ head, s });
  const out = [];
  for (const { head, s } of heads) for (const sep of ['', ' ']) {
    const raw = head + sep + tail;
    const m = raw.match(/^(.*?[\x21-\x7e])[^\x00-\x7f]+$/); // 끝의 ASCII 밖 글자 덩어리(한글 조사)를 뗀 것도
    for (const v of m ? [raw, m[1]] : [raw]) {
      const p = trimTail(v);
      const k = p.length - head.length - sep.length; // 아랫줄에서 쓴 글자 수
      if (k <= 0 || !looksLikePath(p) || out.some((o) => o.path === p)) continue;
      out.push({ path: p, up: cellRange(U.at, s, e), down: cellRange(D.at, a, a + k) });
    }
  }
  return out;
}

// P424: 링크 범위 겹침(칸 자리 차례로 비교)
const posOf = (p) => p.y * 100000 + p.x;
export const rangesOverlap = (a, b) => posOf(a.start) <= posOf(b.end) && posOf(b.start) <= posOf(a.end);

const CTX_ROWS = 40; // P424: 맥락 폴더를 찾을 위쪽 줄 수 상한
const CTX_DIRS = 6; // P424: 맥락 폴더 수 상한(가까운 것부터)
const CTX_STAT_MAX = 64; // P424: 맥락을 찾으며 한 번에 물을 절대 경로 수 상한(main은 한 번에 64까지)
// P424: 맥락을 찾다 멈추는 줄. 답 머리(Claude Code ●·⏺, Codex •)는 넣고 멈추고, 입력 줄(> ❯ ›)과 가로줄은 넣지 않는다
const ANSWER_HEAD = /^\s*[●⏺•]/;
const CTX_WALL = /^\s*(?:[>❯›]|[─━]{3,})/;
const isRel = (p) => !/^(?:[A-Za-z]:[\\/]|\/[A-Za-z]\/|~[\\/])/.test(p);

// P424: 논리 줄 하나의 후보 묶음들(줄 안 + 윗줄 끝과 이어진 것 + 아랫줄 머리와 이어진 것). 묶음마다 긴 것부터, range는 이 줄에 있는 부분
function lineCands(L, up, down) {
  const cands = cellPaths(L.cells).map((c) => c.tries.map((tr) => ({ path: tr.path, joined: !!tr.joined, range: tr.range })));
  if (down) { const j = breakJoins(L.cells, down.cells); if (j.length) cands.push(j.map((x) => ({ path: x.path, joined: true, range: x.up }))); }
  if (up) { const j = breakJoins(up.cells, L.cells); if (j.length) cands.push(j.map((x) => ({ path: x.path, joined: true, range: x.down }))); }
  return cands;
}

// 묶음들을 바탕 폴더들로 풀어 묶음마다 처음 있는 것: [{ tr, abs, kind } | null]. 물을 경로는 이어 붙이지 않은 후보부터 max개까지
async function resolveCands(cands, { bases, home, stat, max }) {
  const withAbs = cands.map((tries) => tries.map((tr) => ({ ...tr, abs: absCandidates(tr.path, { bases, home }) })));
  const flat = withAbs.flat();
  const all = [...new Set([...flat.filter((tr) => !tr.joined), ...flat.filter((tr) => tr.joined)].flatMap((tr) => tr.abs))].slice(0, max);
  if (!all.length) return withAbs.map(() => null);
  const kindOf = await stat(all);
  return withAbs.map((tries) => {
    for (const tr of tries) { const abs = tr.abs.find((a) => all.includes(a) && kindOf(a)); if (abs) return { tr, abs, kind: kindOf(abs) }; }
    return null;
  });
}

// P424: 맥락 폴더. 줄 L과 그 위쪽 줄(같은 답 안, CTX_ROWS줄까지)에서 폴더로 확인된 상대 경로들(가까운 줄부터, 같은 줄은 왼쪽부터, CTX_DIRS개까지).
// 두 단계: 세션 폴더로 푼 폴더, 그 폴더들로 다시 푼 폴더(앞에서 말한 폴더 안의 폴더)
export async function contextDirs({ line: L, lineAt, bases, home, stat }) {
  const lines = [L];
  if (!ANSWER_HEAD.test(cellsText(L.cells))) {
    for (let top = L.top; top > 1 && L.top - top < CTX_ROWS;) {
      const U = lineAt(top - 1);
      if (!U || !(U.top < top)) break;
      const txt = cellsText(U.cells);
      if (CTX_WALL.test(txt)) break;
      lines.push(U); top = U.top;
      if (ANSWER_HEAD.test(txt)) break;
    }
  }
  const groups = lines.flatMap((ln, i) => lineCands(ln, lines[i + 1], null).map((tries) => ({ dist: i, tries: tries.filter((tr) => isRel(tr.path)) }))).filter((g) => g.tries.length);
  const dirs = [];
  const add = (abs, dist) => { if (!dirs.some((d) => d.abs === abs)) dirs.push({ abs, dist }); };
  const r1 = await resolveCands(groups.map((g) => g.tries), { bases, home, stat, max: CTX_STAT_MAX });
  r1.forEach((h, i) => { if (h && h.kind === 'dir') add(h.abs, groups[i].dist); });
  const rest = groups.filter((g, i) => !r1[i]);
  if (rest.length && dirs.length) {
    const r2 = await resolveCands(rest.map((g) => g.tries), { bases: dirs.map((d) => d.abs), home, stat, max: CTX_STAT_MAX });
    r2.forEach((h, i) => { if (h && h.kind === 'dir') add(h.abs, rest[i].dist); });
  }
  return dirs.sort((a, b) => a.dist - b.dist).slice(0, CTX_DIRS).map((d) => d.abs);
}

// P424: 터미널 줄 y의 경로 링크(있는 것만): [{ tr: { path, range }, abs, kind }].
// line: y가 든 논리 줄 { cells, top, bottom }, lineAt(n): 줄 n이 든 논리 줄(없으면 null), bases: 세션 폴더들(앞의 것부터),
// stat(list) → Promise<(abs) => 'dir'|'file'|null>(창 main에 묻는다), max: 한 번에 물을 절대 경로 수 상한.
// 묶음마다 긴 것부터 세션 폴더 차례로 처음 있는 것, 못 찾은 상대 경로는 맥락 폴더로 한 번 더. 겹치면 긴 경로가 이긴다
export async function linePathHits({ y, line: L, lineAt, bases = [], home = null, stat, max = 48 }) {
  if (!L) return [];
  const cands = lineCands(L, lineAt(L.top - 1), lineAt(L.bottom + 1))
    .map((tries) => tries.filter((tr) => tr.range.start.y <= y && tr.range.end.y >= y)).filter((tries) => tries.length);
  if (!cands.length) return [];
  const hits = await resolveCands(cands, { bases, home, stat, max });
  const miss = cands.map((tries, i) => ({ i, tries: hits[i] ? [] : tries.filter((tr) => isRel(tr.path)) })).filter((m) => m.tries.length);
  if (miss.length) {
    const ctx = await contextDirs({ line: L, lineAt, bases, home, stat });
    if (ctx.length) {
      const more = await resolveCands(miss.map((m) => m.tries), { bases: ctx, home, stat, max });
      more.forEach((h, k) => { if (h) hits[miss[k].i] = h; });
    }
  }
  const out = [];
  for (const h of hits.filter(Boolean).sort((a, b) => b.tr.path.length - a.tr.path.length)) if (!out.some((o) => rangesOverlap(o.tr.range, h.tr.range))) out.push(h);
  return out;
}

// 확장자(점 없이, 소문자). 없으면 ''. Windows ShellExecuteW는 선행 점 실행 파일(.bat, .cmd, .exe 등)도 실행하므로 '.'·'..'가 아닌 한 i >= 0을 본다
export function extOf(p) {
  const base = String(p || '').split(/[\\/]/).pop();
  if (!base || base === '.' || base === '..') return '';
  const i = base.lastIndexOf('.');
  return i >= 0 ? base.slice(i + 1).toLowerCase() : '';
}

// P393 Q2(리드 해석): (a) 늘 탐색기에서 고른 채 보이기만(실행 파일·설치 파일·바로 가기 등)
export const REVEAL_ALWAYS = new Set(['exe', 'com', 'bat', 'cmd', 'msi', 'msp', 'scr', 'pif', 'lnk', 'reg', 'cpl', 'hta', 'url', 'appref-ms', 'application', 'gadget', 'msc', 'inf', 'jar', 'pyz', 'pyzw', 'chm', 'xll', 'settingcontent-ms', 'diagcab', 'msix', 'msixbundle', 'appx', 'appxbundle', 'appinstaller', 'iso', 'img', 'vhd', 'vhdx', 'ws', 'wsc', 'sct', 'xbap', 'ahk', 'au3', 'rbw']);
// (b) 스크립트: 지금 연결된 프로그램이 스크립트 실행기면 보이기만, 편집기 등이면 기본 앱으로 연다(main이 레지스트리로 본다)
export const SCRIPT_EXTS = new Set(['js', 'jse', 'vbs', 'vbe', 'wsf', 'wsh', 'ps1', 'psm1', 'psd1', 'py', 'pyw', 'sh', 'mjs', 'cjs', 'rb', 'pl', 'php', 'lua', 'tcl']);
export const INTERPRETERS = new Set(['wscript', 'cscript', 'mshta', 'py', 'pyw', 'python', 'pythonw', 'powershell', 'pwsh', 'bash', 'sh', 'cmd', 'java', 'javaw', 'node', 'git-bash', 'wsl', 'deno', 'bun', 'ruby', 'rubyw', 'perl', 'wperl', 'php', 'php-win', 'lua', 'luajit', 'wlua', 'tclsh', 'wish']); // git-bash·wsl: 워커 판단(Git for Windows는 .sh를 git-bash로 연결해 실행한다)

// 연결 명령 줄(예: "%SystemRoot%\\System32\\WScript.exe" "%1" %*)의 프로그램 이름(소문자, .exe 뺌). 못 읽으면 null
export function commandExe(cmd) {
  const s = String(cmd || '').trim();
  if (!s) return null;
  let first;
  if (s[0] === '"') {
    const end = s.indexOf('"', 1);
    first = end > 0 ? s.slice(1, end) : s.slice(1);
  } else {
    const m = /^(.+?\.exe)(?=\s|$)/i.exec(s);
    if (!m) return null;
    first = m[1];
  }
  const base = first.split(/[\\/]/).pop().toLowerCase().replace(/\.exe$/, '');
  return base || null;
}

// 여는 방법 정하기. kind: 'dir'|'file', how: 'open'|'reveal', assocExe: 스크립트 확장자의 연결 프로그램 이름(null = 모름)
// 돌려줌: { act: 'openPath'|'showItem', blocked: bool }
export function openPlan({ kind, how, path, assocExe }) {
  if (how === 'reveal') return { act: 'showItem', blocked: false };
  if (kind === 'dir') return { act: 'openPath', blocked: false };
  const ext = extOf(path);
  if (REVEAL_ALWAYS.has(ext)) return { act: 'showItem', blocked: true };
  if (SCRIPT_EXTS.has(ext)) return assocExe && !INTERPRETERS.has(assocExe) ? { act: 'openPath', blocked: false } : { act: 'showItem', blocked: true };
  return { act: 'openPath', blocked: false };
}
