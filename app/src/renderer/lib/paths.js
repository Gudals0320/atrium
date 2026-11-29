// P393: 터미널 글 속 파일·폴더 경로를 찾고 푸는 계산(DOM 없이 단위 시험한다, p393-lib). 여는 곳은 창 main(main/path-open.mjs).
// - 찾는 꼴: 절대(C:\\x, C:/x), Git Bash 꼴(/c/x), 집 폴더(~/x), 상대(빗금이 든 것: src/a.js, ./x, ../x, docs/), 확장자 붙은 이름(package.json)
//   따옴표로 묶인 것은 빈칸이 들어도 찾는다. 묶이지 않은 것은 빈칸에서 끝난다. UNC(\\\\서버\\…)와 http(s)·file: 주소는 경로로 보지 않는다.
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

// 글 속 경로 후보들: [{ start, tries: [{ end(끝 다음 자리), path }] }]. skip: 빼는 자리 [{ start, end }](http 주소)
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
    let j = i;
    while (j < n && !STOP.test(text[j]) && !QUOTES[text[j]]) j++;
    if (j > i) {
      if (!overlaps(i, j)) { const c = candidate(text, i, j); if (c) out.push(c); }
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
  let text = '';
  const at = [];
  for (const c of cells) { const ch = c.ch || ' '; for (let i = 0; i < ch.length; i++) { text += ch[i]; at.push(c); } }
  return findPaths(text, findUrls(text)).map(({ start, tries }) => ({
    start,
    tries: tries.map(({ end, path }) => ({ path, range: { start: { x: at[start].x, y: at[start].y }, end: { x: at[end - 1].x, y: at[end - 1].y } } })),
  }));
}

// 확장자(점 없이, 소문자). 없으면 ''
export function extOf(p) {
  const base = String(p || '').split(/[\\/]/).pop();
  const i = base.lastIndexOf('.');
  return i > 0 ? base.slice(i + 1).toLowerCase() : '';
}

// P393 Q2(리드 해석): (a) 늘 탐색기에서 고른 채 보이기만(실행 파일·설치 파일·바로 가기 등)
export const REVEAL_ALWAYS = new Set(['exe', 'com', 'bat', 'cmd', 'msi', 'msp', 'scr', 'pif', 'lnk', 'reg', 'cpl', 'hta', 'url', 'appref-ms', 'application', 'gadget', 'msc', 'inf', 'jar']);
// (b) 스크립트: 지금 연결된 프로그램이 스크립트 실행기면 보이기만, 편집기 등이면 기본 앱으로 연다(main이 레지스트리로 본다)
export const SCRIPT_EXTS = new Set(['js', 'jse', 'vbs', 'vbe', 'wsf', 'wsh', 'ps1', 'psm1', 'psd1', 'py', 'pyw', 'sh']);
export const INTERPRETERS = new Set(['wscript', 'cscript', 'mshta', 'py', 'pyw', 'python', 'pythonw', 'powershell', 'pwsh', 'bash', 'sh', 'cmd', 'java', 'javaw', 'node', 'git-bash', 'wsl']); // git-bash·wsl: 워커 판단(Git for Windows는 .sh를 git-bash로 연결해 실행한다)

// 연결 명령 줄(예: "%SystemRoot%\\System32\\WScript.exe" "%1" %*)의 프로그램 이름(소문자, .exe 뺌). 못 읽으면 null
export function commandExe(cmd) {
  const s = String(cmd || '').trim();
  if (!s) return null;
  const first = s[0] === '"' ? s.slice(1, s.indexOf('"', 1) > 0 ? s.indexOf('"', 1) : undefined) : s.split(/\s+/)[0];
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
