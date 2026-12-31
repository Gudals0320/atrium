// 읽기 화면의 글 속 주소와 경로. 터미널의 경로 링크(term-links.js, P393·P424)와 같은 찾기·풀기·열기를 쓴다(lib/paths.js, 창 main의 pathStat·pathOpen).
// - 있는 파일·폴더만 밑줄을 친다. 누르기·Ctrl+누르기 = 열기(폴더는 탐색기), 가운데 누르기 = 탐색기에서 보기. 실행될 수 있는 파일은 main이 열지 않고 보여 주기만 한다.
// - PC 창에서만(휴대폰·원격 창에는 pathOpen이 없다). 글을 끌어 고르는 중에는 열지 않는다.
import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { canPaths, statPaths, homeOf, openPath } from './term-links.js';
import { findPaths, absCandidates } from './lib/paths.js';
import { findUrls } from './lib/links.js';
import { openLink } from './open-link.js';
import { docKindOf } from './lib/doc-viewer.js';
import { useT } from './lib/i18n.js';

const MAX_TEXT = 20000, MAX_TRIES = 200;
export const PathBases = createContext(null); // 상대 경로를 풀 폴더들
const press = (e, how, go) => { if (how === 'open' && String(getSelection() || '')) return; e.preventDefault(); e.stopPropagation(); go(how); };
const openers = (go) => ({
  onClick: (e) => press(e, 'open', go), onAuxClick: (e) => { if (e.button === 1) press(e, 'reveal', go); },
  onMouseDown: (e) => { e.stopPropagation(); if (e.button === 1) e.preventDefault(); }, // 가운데 누르기의 자동 스크롤·판 끌기를 막는다
  onKeyDown: (e) => { if (e.key === 'Enter') press(e, 'open', go); },
});
// 절대 경로를 이미 아는 것(폴더 칸, 도구 줄의 파일). 원격 웹·휴대폰에서는 전달 문서(docKindOf)만 링크로 건다
export function PathLink({ path, children, className = '' }) {
  const t = useT();
  const isWebClient = typeof window !== 'undefined' && !!window.mt && !!window.mt.web;
  if (!canPaths() || !path || (isWebClient && !docKindOf(path))) return <span className={className}>{children}</span>;
  return <a role="link" tabIndex={0} className={`rv-path nodrag ${className}`} data-role="read-path" data-path={path} title={`${path}\n${t('read.pathHint')}`} {...openers((how) => openPath(path, how))}>{children}</a>;
}
// 적힌 경로 → 있는 절대 경로 | null(기록에 적힌 글 그대로라 상대 경로일 수 있다). 모르는 동안도 null
function useFound(list) {
  const bases = useContext(PathBases), key = list.join('\n');
  const [abs, setAbs] = useState(null);
  useEffect(() => {
    if (!canPaths() || !key) { setAbs(null); return undefined; }
    let alive = true;
    homeOf().then((home) => { const l = [...new Set(key.split('\n').flatMap((x) => absCandidates(x, { bases: bases || [], home })))]; return statPaths(l).then((kindOf) => { if (alive) setAbs(l.find((p) => kindOf(p)) || null); }); }).catch(() => {});
    return () => { alive = false; };
  }, [key, bases]);
  return abs;
}
// 도구 줄의 파일
export function FileRef({ full, children }) {
  const abs = useFound(useMemo(() => (full ? [full] : []), [full]));
  return abs ? <PathLink path={abs}>{children}</PathLink> : children;
}
// 마크다운 링크의 주소가 파일인 것([요약](docs/a.md), file:///C:/…, 끝의 :12·#L12는 뗀다). 없는 파일이면 글만
export const hrefPaths = (href) => {
  let s = String(href || '').replace(/^file:\/\/\/?/i, '').replace(/^\/(?=[A-Za-z]:)/, '').replace(/^<|>$/g, ''); try { s = decodeURIComponent(s); } catch { /* 그대로 */ }
  const c = findPaths(/\s/.test(s) ? `"${s}"` : s)[0];
  return [...new Set([s, ...(c ? c.tries.map((x) => x.path) : [])])];
};
export function PathHref({ href, children }) {
  const abs = useFound(useMemo(() => hrefPaths(href), [href]));
  return abs ? <PathLink path={abs}>{children}</PathLink> : <span title={href}>{children}</span>;
}
// 글 → 조각 [{ text, url? , abs? }]. kindOf: 절대 경로 → 'dir' | 'file' | null
export function cutText(text, bases, home, kindOf) {
  const urls = findUrls(text), marks = urls.map((u) => ({ start: u.start, end: u.end, url: u.url }));
  for (const c of findPaths(text, urls)) {
    let hit = null;
    for (const x of c.tries) { const abs = absCandidates(x.path, { bases, home }).find((p) => kindOf(p)); if (abs) { hit = { start: c.start, end: x.end, abs }; break; } }
    if (hit && !marks.some((m) => hit.start < m.end && hit.end > m.start)) marks.push(hit);
  }
  marks.sort((a, b) => a.start - b.start);
  const out = []; let at = 0;
  for (const m of marks) { if (m.start > at) out.push({ text: text.slice(at, m.start) }); out.push({ text: text.slice(m.start, m.end), url: m.url, abs: m.abs }); at = m.end; }
  if (at < text.length) out.push({ text: text.slice(at) });
  return out;
}
export function PathText({ text }) {
  const bases = useContext(PathBases), t = useT();
  const key = bases ? bases.join('|') : '';
  const [cut, setCut] = useState(null);
  const plain = useMemo(() => (text.length > MAX_TEXT ? [{ text }] : cutText(text, [], null, () => null)), [text]); // 주소는 바로 안다
  useEffect(() => {
    if (!bases || !canPaths() || text.length > MAX_TEXT) { setCut(null); return undefined; }
    let alive = true;
    homeOf().then((home) => {
      const list = [...new Set(findPaths(text, findUrls(text)).flatMap((c) => c.tries.flatMap((x) => absCandidates(x.path, { bases, home }))))].slice(0, MAX_TRIES);
      if (!alive || !list.length) return null;
      return statPaths(list).then((kindOf) => { if (alive && list.some((p) => kindOf(p))) setCut(cutText(text, bases, home, kindOf)); });
    }).catch(() => {});
    return () => { alive = false; };
  }, [text, key]); // eslint-disable-line react-hooks/exhaustive-deps
  const list = cut && cut.map((x) => x.text).join('') === text ? cut : plain;
  return list.map((x, i) => (x.abs ? <PathLink key={i} path={x.abs}>{x.text}</PathLink>
    : x.url ? <a key={i} role="link" tabIndex={0} className="rv-path nodrag" data-link="" title={`${x.url}\n${t('markdown.openLink')}`} {...openers(() => openLink(x.url))}>{x.text}</a> : x.text));
}
