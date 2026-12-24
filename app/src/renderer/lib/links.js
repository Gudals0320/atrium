// P283: 판 안 링크(터미널 OSC 8 하이퍼링크·글 속 주소, 마크다운 링크)를 고르고 거르는 계산. DOM 없이 단위 시험한다(p283-lib).
// 여는 곳은 open-link.js(PC 창: 기본 브라우저, 원격 웹: 새 탭). 열리는 것은 http·https뿐이고 그 밖의 스킴은 짧은 알림만 낸다.

// 글 속 주소: http(s)://로 시작해 빈칸·따옴표·꺾쇠·백틱이나 ASCII 밖 글자(한글 조사 등)에서 끝난다
const URL_RE = /\bhttps?:\/\/[!#-&(-;=?-[\]_a-z~]+/gi;
const TRAIL = /[.,;:!?*'"]+$/; // 문장 끝 문장부호는 주소가 아니다
const PAIRS = { ')': '(', ']': '[', '}': '{' };

// 닫는 괄호가 여는 괄호보다 많으면 끝의 것을 뗀다((https://a.b/x) → https://a.b/x, https://a.b/x_(y) 그대로)
function trimUrl(s) {
  for (;;) {
    const before = s;
    s = s.replace(TRAIL, '');
    const last = s[s.length - 1];
    if (PAIRS[last]) {
      const open = s.split(PAIRS[last]).length - 1, close = s.split(last).length - 1;
      if (close > open) s = s.slice(0, -1);
    }
    if (s === before) return s;
  }
}

// 글 속 http(s) 주소들: [{ start, end(끝 다음 자리), url }]. 스킴 뒤가 비면 뺀다
export function findUrls(text) {
  const out = [];
  if (!text) return out;
  URL_RE.lastIndex = 0;
  for (let m; (m = URL_RE.exec(text));) {
    const url = trimUrl(m[0]);
    if (!/^https?:\/\/[^/?#]/i.test(url)) continue;
    out.push({ start: m.index, end: m.index + url.length, url });
  }
  return out;
}

// 하네스가 글 속 주소로 만든 OSC 8 링크의 주소에서 뒤에 딸려 온 글을 뗀다. Claude Code(2.1.358 확인)는 주소를 빈칸까지로 보아
//   "(https://a.b/)에 있습니다"를 https://a.b/)에 로, "https://a.b/docs를"을 조사까지 낸다. 그대로 열면 없는 쪽이 뜬다.
// - shown: 화면에 그 링크로 보인 글(감싼 줄이면 그 줄 몫). 주소의 일부가 아니면 이름을 붙인 링크([여기](주소))라 손대지 않는다
// - 떼는 것: 짝 없는 닫는 괄호부터 뒤, ASCII 글자 바로 뒤에 붙은 조사. 그 밖의 한글은 주소일 수 있어 둔다(/wiki/한글)
const PARTICLE = /([!-~])(?:(?:에서|에게|에|으로|로|까지|부터|처럼|보다)(?:는|도|만|의)?|을|를|은|는|이|가|의|와|과|도|만|이나|이고|이며|이라고|라고|이라는|라는|인데|입니다|이다|예요|이에요)$/;
export function shownUrl(url, shown) {
  const raw = String(url || ''), label = String(shown || '').trim();
  if (!/^https?:\/\//i.test(raw) || !label || !raw.includes(label)) return raw;
  let cut = raw.length;
  const open = { '(': 0, '[': 0, '{': 0 };
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    if (c in open) open[c]++;
    else if (PAIRS[c] && --open[PAIRS[c]] < 0) { cut = i; break; }
  }
  const s = raw.slice(0, cut).replace(PARTICLE, '$1');
  if (s === raw) return raw;
  const out = trimUrl(s);
  return /^https?:\/\/[^/?#]/i.test(out) ? out : raw;
}

// 열어도 되는 주소면 정리한 href, 아니면 null(그 밖의 스킴·깨진 주소). scheme은 알림에 쓸 스킴('file:' 등)
export function linkTarget(raw) {
  const s = String(raw || '').trim();
  let u;
  try { u = new URL(s); } catch { return { href: null, scheme: '' }; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return { href: null, scheme: u.protocol };
  if (!u.hostname) return { href: null, scheme: u.protocol };
  return { href: u.href, scheme: u.protocol };
}

// 감사 F 19: 마크다운 링크의 href. 열 수 있는 주소(http·https)만 정리해 두고 나머지는 null(브라우저 기본 링크로 두지 않는다:
// 가운데 누르기·새 탭이 공통 열기 판단을 건너뛰었다)
export const markdownHref = (raw) => linkTarget(raw).href;

// 열기 한 번: 열 수 있으면 open(href)(PC 창은 window.open → main이 기본 브라우저로, 웹은 새 탭), 아니면 notify(scheme). 연 주소 또는 null
export function openWith(raw, { open, notify }) {
  const { href, scheme } = linkTarget(raw);
  if (!href) { notify(scheme || '?'); return null; }
  open(href);
  return href;
}

// k13: OSC 8 file: 주소 → 이 PC의 절대 경로(C:\\…). 드라이브 경로가 아니거나(유닉스 경로·UNC 호스트) 깨진 주소면 null.
// 주소 속 한글·빈칸은 그대로(AGY) 또는 퍼센트 인코딩으로 온다. 둘 다 푼다
export function fileUrlPath(raw) {
  const s = String(raw || '').trim();
  if (!/^file:/i.test(s)) return null;
  let u;
  try { u = new URL(s); } catch { return null; }
  if (u.hostname && u.hostname.toLowerCase() !== 'localhost') return null;
  let p;
  try { p = decodeURIComponent(u.pathname); } catch { return null; }
  if (p.includes('\uFFFD')) return null; // 깨진 글자(끊긴 주소)
  const m = /^\/([A-Za-z]:)(\/.*)?$/.exec(p);
  if (!m) return null;
  return (m[1].toUpperCase() + (m[2] || '\\')).split('/').join('\\');
}

// 터미널 링크를 누른 것으로 열지: PC(마우스)는 Ctrl(맥 Cmd)+누르기만, 손가락·펜 탭은 그냥 누르기로 연다.
// 그냥 누르기는 판에서 글 고르기·노드 들어가기라 PC에서는 열지 않는다(터미널 앱들의 Ctrl+누르기 습관)
export function opensOnClick(ev, pointerType) {
  if (pointerType === 'touch' || pointerType === 'pen') return true;
  return !!(ev && (ev.ctrlKey || ev.metaKey));
}

// 터미널 칸 배열 → 링크 자리. cells: 논리 줄(감싼 줄 이어 붙임)의 칸 [{ ch, x, y }](x·y 1부터, 넓은 글자의 오른쪽 반 칸은 넣지 않는다).
// 돌려줌: [{ url, range: { start: { x, y }, end: { x, y } } }](xterm IBufferRange, 끝 칸 포함)
export function cellLinks(cells) {
  let text = '';
  const at = [];
  for (const c of cells) { const ch = c.ch || ' '; for (let i = 0; i < ch.length; i++) { text += ch[i]; at.push(c); } }
  return findUrls(text).map(({ start, end, url }) => ({ url, range: { start: { x: at[start].x, y: at[start].y }, end: { x: at[end - 1].x, y: at[end - 1].y } } }));
}
