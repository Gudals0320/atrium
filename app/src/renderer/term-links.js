// P283: 터미널 링크(DOM 쪽). 계산은 lib/links.js(단위 시험 p283-lib), 여는 곳은 open-link.js.
// - OSC 8 하이퍼링크(Claude Code·Codex가 낸다): xterm linkHandler로 받는다. xterm 기본 처리(confirm 창 뒤 주소 없는 window.open)는
//   Electron 창이 막아 아무것도 열리지 않았다. 그 밖의 스킴도 받아(allowNonHttpProtocols) 열지 않고 알림만 낸다.
//   하네스가 주소 뒤의 ")에"·조사까지 주소로 낸 것은 화면 글과 견줘 떼고 연다(lib/links.js shownUrl). 밑줄은 하네스가 낸 자리 그대로다.
// - 글 속 http(s) 주소: 링크 제공자(registerLinkProvider)로 찾는다. 감싼 줄(isWrapped)은 이어 붙여 찾는다.
// - 여는 누르기: PC는 Ctrl+누르기(그냥 누르기는 글 고르기·노드 들어가기), 손가락·펜 탭은 그냥 누르기(lib/links.js opensOnClick).
//   마우스를 올리면 밑줄·손가락 모양과 작은 알림 글("Ctrl+클릭하면 링크를 엽니다")을 띄운다.
// - 누르기는 xterm Linkifier의 mouseup 처리에 맡기지 않는다: 판의 글 고르기(term-selection.js)가 mousedown을 멈춰 xterm에 닿지 않는다.
//   그래서 여기서 mousedown(고르기보다 먼저 건 capture)에 마우스 밑 링크(Linkifier.currentLink, 밑줄 친 그 링크)를 잡고,
//   여는 누르기면 고르기를 시작하지 않게 멈춘 뒤 mouseup이 같은 링크 위면 연다. Linkifier는 xterm 6.0.0 내부(_core._linkifier)라 판 올릴 때 확인한다.
// - 연 누르기의 click은 판(React Flow)으로 보내지 않는다: Ctrl+누르기는 판에서 노드 여럿 고르기다.
// - P393: 글 속 파일·폴더 경로(lib/paths.js). PC 창에서만(window.mt.pathStat이 있을 때, 휴대폰·원격 웹은 없다) 마우스를 올린 줄의 후보를
//   창 main에 물어(있는 것만, 5초 캐시) 밑줄을 친다. 누르기 규칙은 lib/paths.js pathOpensOnClick 한 곳: Ctrl+누르기 = 열기(폴더 탐색기·파일 기본 앱),
//   가운데 누르기 = 고른 채 탐색기. 여는 것과 실행 꼴 막기는 main(path-open.mjs)이 한다. 상대 경로 바탕은 attachTermLinks의 pathBases().
// - P424: 빈칸 든 경로(따옴표 없이)와 진짜 줄바꿈으로 나뉜 경로도 후보로 보고(lib/paths.js), 세션 폴더로 못 찾은 상대 경로는
//   같은 답의 위쪽 줄(과 같은 줄)에서 폴더로 확인된 경로들(맥락 폴더, 가까운 것부터)로 한 번 더 푼다. 세션 폴더가 먼저 이긴다.
//   겹치는 링크는 긴 경로가 이긴다. 없는 경로에는 밑줄을 치지 않는 규칙은 그대로다.
// - k13: OSC 8 file: 링크(하네스가 낸 파일 링크)는 PC 창에서 글 속 경로와 같은 규칙으로 연다(Ctrl+누르기 = 열기, 가운데 = 탐색기에서 보이기, main path-open).
//   원격 기계 세션(isRemote)의 파일은 이 PC에 없으니 열지 않고 그 뜻의 알림을 낸다. 휴대폰·웹(경로 열기 없음)은 예전대로 file: 알림.
//   감사 F 15: 원격 기계 세션은 글 속 경로도 링크로 만들지 않는다(밑줄 친 뒤 원격으로 바뀌면 누를 때 알림만).
import { cellLinks, opensOnClick, fileUrlPath, shownUrl } from './lib/links.js';
import { openLink } from './open-link.js';
import { pathOpensOnClick, linePathHits, rangesOverlap } from './lib/paths.js'; // P393
import { docKindOf } from './lib/doc-viewer.js';
import { toast } from './store.js';
import { t } from './lib/i18n.js';

const MAX_WRAP = 12; // 한 논리 줄로 이어 볼 감싼 줄 수 상한
const CLICK_SWALLOW_MS = 700;
const PATH_TTL_MS = 5000; // P393: 경로가 있는지 본 결과를 이만큼 둔다
const PATH_MAX_PER_LINE = 48; // P393: 한 줄에서 main에 물을 절대 경로 수 상한(P424: 빈칸·줄바꿈 후보가 늘어 24 → 48, main은 한 번에 64까지)

// P393: PC 창(Electron preload)과 원격 웹(web.js, 전달 문서만)에 경로 열기가 있다
export const canPaths = () => typeof window !== 'undefined' && !!window.mt && typeof window.mt.pathStat === 'function' && typeof window.mt.pathOpen === 'function';
const statCache = new Map(); // 절대 경로 → { kind: 'dir'|'file'|null, at }
const statInFlight = new Map(); // 진행 중인 절대 경로 → Promise<void>
let statBatch = null; // 같은 마이크로태스크 틱의 statPaths 호출을 하나로 묶는다
let homeDir = null, homeAsk = null; // 한 번만 묻는다(묻는 동안 부른 쪽도 같은 답을 기다린다)
const STAT_MAX = 64; // main이 한 번에 받는 수(main/path-open.mjs)

async function flushStatBatch() {
  const batch = statBatch;
  statBatch = null;
  if (!batch || !batch.paths.length) return;
  const { paths, resolve } = batch;
  try {
    for (let i = 0; i < paths.length; i += STAT_MAX) {
      const part = paths.slice(i, i + STAT_MAX);
      let r = null;
      try { r = await window.mt.pathStat(part); } catch {}
      const at = performance.now();
      part.forEach((p, k) => statCache.set(p, { kind: (r && r[k]) || null, at }));
    }
    if (statCache.size > 2000) for (const k of [...statCache.keys()].slice(0, 1000)) statCache.delete(k);
  } finally {
    for (const p of paths) statInFlight.delete(p);
    resolve();
  }
}

export async function statPaths(list) {
  const now = performance.now();
  const isWebClient = typeof window !== 'undefined' && !!(window.mt && window.mt.web);
  const wait = new Set();
  for (const p of list || []) {
    if (!p) continue;
    // 웹 모드에서는 전달 문서(docKindOf)만 서버에서 파일로 인정하므로 그 밖(.js/.css/폴더 등)은 요청하지 않는다
    if (isWebClient && !docKindOf(p)) continue;
    const c = statCache.get(p);
    if (c && now - c.at <= PATH_TTL_MS) continue;
    const fly = statInFlight.get(p);
    if (fly) { wait.add(fly); continue; }
    if (!statBatch) {
      let resolve;
      const promise = new Promise((res) => { resolve = res; });
      statBatch = { paths: [], promise, resolve };
      queueMicrotask(() => { flushStatBatch(); });
    }
    statBatch.paths.push(p);
    statInFlight.set(p, statBatch.promise);
    wait.add(statBatch.promise);
  }
  if (wait.size) await Promise.all(wait);
  return (p) => (isWebClient && !docKindOf(p) ? null : (statCache.get(p) || {}).kind || null);
}
const baseName = (p) => String(p).split(/[\\/]/).filter(Boolean).pop() || p;
// 읽기 화면(PathText.jsx)도 쓴다: 집 폴더, 경로 하나 열기(how: 'open' | 'reveal')
export const homeOf = () => (homeAsk ||= canPaths() && typeof window.mt.pathHome === 'function' ? Promise.resolve().then(() => window.mt.pathHome()).then((h) => (homeDir = h || null), () => null) : Promise.resolve(null));
export const openPath = (abs, how) => window.mt.pathOpen({ path: abs, how }).then((r) => {
  if (!r || !r.ok) toast(t('pathLink.failed', { name: baseName(abs) }));
  else if (r.blocked) toast(t('pathLink.blocked', { name: baseName(abs) }));
  return r;
}).catch(() => { toast(t('pathLink.failed', { name: baseName(abs) })); return null; });

// 버퍼 줄 y(1부터)가 든 논리 줄(감싼 줄을 이은 것): { cells, top, bottom }(줄 번호 1부터). 없는 줄이면 null
function logicalLine(term, y) {
  const b = term.buffer.active, cell = b.getNullCell();
  if (y < 1 || !b.getLine(y - 1)) return null;
  let top = y - 1;
  for (let i = 0; i < MAX_WRAP && top > 0; i++) { const l = b.getLine(top); if (!l || !l.isWrapped) break; top--; }
  const cells = [];
  let row = top, last = top;
  for (let n = 0; n < MAX_WRAP * 2; row++, n++) {
    const line = b.getLine(row);
    if (!line) break;
    if (row > top && !line.isWrapped) break;
    last = row;
    for (let x = 0; x < term.cols; x++) {
      const c = line.getCell(x, cell);
      if (!c || c.getWidth() === 0) continue;
      cells.push({ ch: c.getChars() || ' ', x: x + 1, y: row + 1 });
    }
  }
  return { cells, top: top + 1, bottom: last + 1 };
}

// 링크 자리(xterm IBufferRange)에 보이는 글
function rangeText(term, range) {
  if (!range) return '';
  const b = term.buffer.active, cell = b.getNullCell();
  let out = '';
  for (let y = range.start.y; y <= range.end.y; y++) {
    const line = b.getLine(y - 1);
    if (!line) break;
    for (let x = y === range.start.y ? range.start.x : 1, end = y === range.end.y ? range.end.x : term.cols; x <= end; x++) {
      const c = line.getCell(x - 1, cell);
      if (c && c.getWidth() !== 0) out += c.getChars() || ' ';
    }
  }
  return out;
}

const isFileUrl = (u) => /^file:/i.test(String(u || '')); // k13
const sameLink = (a, b) => !!(a && b && a.text === b.text && a.range.start.x === b.range.start.x && a.range.start.y === b.range.start.y && a.range.end.x === b.range.end.x && a.range.end.y === b.range.end.y);

export function attachTermLinks(term, host, { log, pathBases, isRemote } = {}) {
  let pointerType = 'mouse', openedAt = 0, openedUrl = null, hintEl = null, pending = null;
  const paths = canPaths() && typeof pathBases === 'function'; // P393
  if (paths) homeOf();
  const lk = term._core && term._core._linkifier;
  const linkifier = () => (lk && ('currentLink' in lk ? lk : lk.value)) || null;
  if (!linkifier() && log) log('term_link_no_linkifier', {});
  const onPointerDown = (e) => { pointerType = e.pointerType || 'mouse'; };
  // 여는 누르기(PC Ctrl+누르기, 손가락 탭)가 링크 위에서 시작하면 글 고르기·판 고르기로 넘기지 않고 놓을 때 연다
  // P393: 경로 링크는 pathOpensOnClick(Ctrl+왼쪽, 가운데)
  const onMouseDown = (e) => {
    if (e.button !== 0 && e.button !== 1) return;
    const cur = linkifier() && linkifier().currentLink;
    if (!cur) return;
    const pathRule = cur.link && (cur.link.mtPath || (canPaths() && isFileUrl(cur.link.text))); // k13: file: OSC 8도 경로 규칙
    const opens = pathRule ? !!pathOpensOnClick(e, pointerType) : e.button === 0 && opensOnClick(e, pointerType);
    if (!opens) return;
    e.stopImmediatePropagation(); e.preventDefault();
    pending = cur.link;
    window.addEventListener('mouseup', onMouseUp, true);
  };
  const onMouseUp = (e) => {
    window.removeEventListener('mouseup', onMouseUp, true);
    const link = pending; pending = null;
    const cur = linkifier() && linkifier().currentLink;
    if (link && cur && sameLink(cur.link, link)) link.activate(e, link.text);
  };
  // 링크를 연 누르기의 click은 판으로 보내지 않는다(Ctrl+누르기 = 노드 여럿 고르기, 그냥 누르기 = 들어가기)
  const onClick = (e) => { if (performance.now() - openedAt < CLICK_SWALLOW_MS) { e.stopPropagation(); e.preventDefault(); } };
  host.addEventListener('pointerdown', onPointerDown, true);
  host.addEventListener('mousedown', onMouseDown, true); // term-selection.js보다 먼저 건다(같은 요소의 capture는 건 차례로 돈다)
  host.addEventListener('click', onClick, true);
  host.addEventListener('auxclick', onClick, true); // P393: 가운데 누르기로 연 것

  const hideHint = () => { if (hintEl) { hintEl.remove(); hintEl = null; } };
  const showHint = (e, url, text = t('urlLink.hint')) => {
    if (pointerType === 'touch' || pointerType === 'pen') return;
    hideHint();
    hintEl = document.createElement('div');
    hintEl.className = 'mt-link-hint';
    hintEl.dataset.role = 'link-hint';
    hintEl.textContent = text;
    hintEl.title = url;
    hintEl.style.left = `${Math.round(e.clientX + 12)}px`;
    hintEl.style.top = `${Math.round(e.clientY + 16)}px`;
    document.body.appendChild(hintEl);
  };
  const activate = (e, url, how) => {
    if (!opensOnClick(e, pointerType)) return;
    if (url === openedUrl && performance.now() - openedAt < CLICK_SWALLOW_MS) return; // xterm 자체 처리와 겹쳐 두 번 열지 않는다
    openedAt = performance.now(); openedUrl = url;
    hideHint();
    const ok = openLink(url);
    if (log) log('term_link_open', { how, ok, pointer: pointerType });
  };

  // k13: 원격 기계 세션인가. 감사 F 15: 글 속 경로도 이것을 본다(그 파일은 이 PC에 없다)
  const remote = () => { try { return !!(isRemote && isRemote()); } catch { return false; } };
  // P393: 경로 열기(창 main). how: 'open'(폴더 탐색기·파일 기본 앱) | 'reveal'(고른 채 탐색기)
  const activatePath = (e, abs, kind) => {
    const how = pathOpensOnClick(e, pointerType);
    if (!how) return;
    if (remote()) { hideHint(); toast(t('pathLink.remote')); if (log) log('term_path_open', { how, kind, remote: true }); return; } // 감사 F 15: 밑줄을 친 뒤 원격으로 바뀐 노드
    const key = `${how}|${abs}`;
    if (key === openedUrl && performance.now() - openedAt < CLICK_SWALLOW_MS) return;
    openedAt = performance.now(); openedUrl = key;
    hideHint();
    openPath(abs, how).then((r) => { if (log && r) log('term_path_open', { how, kind, ok: !!r.ok, did: r.did, blocked: !!r.blocked }); });
  };
  // k13: OSC 8 file: 링크(PC 창). 원격 기계 세션이면 알림만, 이 PC 경로로 못 풀면 예전 file: 알림
  const activateFileUrl = (e, url) => {
    if (!pathOpensOnClick(e, pointerType)) return;
    if (remote()) { hideHint(); toast(t('pathLink.remote')); if (log) log('term_path_open', { how: 'osc8', remote: true }); return; }
    const abs = fileUrlPath(url);
    if (!abs) { activate(e, url, 'osc8'); return; }
    activatePath(e, abs, 'osc8');
  };
  // 줄 y의 경로 링크(있는 것만). 계산은 lib/paths.js linePathHits(P424: 빈칸·줄바꿈·맥락 폴더)
  const pathLinks = async (L, y) => {
    let bases = [];
    try { bases = (pathBases() || []).filter(Boolean); } catch {}
    const out = await linePathHits({ y, line: L, lineAt: (n) => logicalLine(term, n), bases, home: homeDir, stat: statPaths, max: PATH_MAX_PER_LINE });
    return out.map(({ tr, abs, kind }) => ({
      range: tr.range, text: abs, mtPath: true, decorations: { pointerCursor: true, underline: true },
      activate: (e) => activatePath(e, abs, kind),
      hover: (e) => showHint(e, abs, t('pathLink.hint')),
      leave: hideHint,
    }));
  };

  const oscUrl = (text, range) => { try { return shownUrl(text, rangeText(term, range)); } catch { return text; } };
  term.options.linkHandler = {
    allowNonHttpProtocols: true, // http(s)가 아닌 것도 받아 open-link.js가 알림을 낸다
    activate: (e, text, range) => (canPaths() && isFileUrl(text) ? activateFileUrl(e, text) : activate(e, oscUrl(text, range), 'osc8')), // k13
    hover: (e, text, range) => showHint(e, oscUrl(text, range), canPaths() && isFileUrl(text) ? t(remote() ? 'pathLink.remote' : 'pathLink.hint') : undefined),
    leave: hideHint,
  };
  const provider = term.registerLinkProvider({
    provideLinks(y, cb) {
      let links, L = null, cells = [];
      try { L = logicalLine(term, y); cells = L ? L.cells : []; links = cellLinks(cells).filter((l) => l.range.start.y <= y && l.range.end.y >= y); } catch { links = []; }
      const urlLinks = links.map((l) => ({
        range: l.range, text: l.url, decorations: { pointerCursor: true, underline: true },
        activate: (e) => activate(e, l.url, 'text'),
        hover: (e) => showHint(e, l.url),
        leave: hideHint,
      }));
      // 감사 F 15: 원격 기계 세션의 글 속 경로는 이 PC에 묻지도 밑줄을 치지도 않는다(전에는 이 PC의 같은 이름 파일로 이어졌다)
      if (!paths || remote() || !cells.length) { cb(urlLinks.length ? urlLinks : undefined); return; }
      // P393: 경로는 main에 물어 본 뒤 함께 돌려준다(http 주소와 겹치지 않는다)
      pathLinks(L, y).catch(() => []).then((pl) => { const all = [...urlLinks, ...pl.filter((p) => !urlLinks.some((u) => rangesOverlap(u.range, p.range)))]; cb(all.length ? all : undefined); });
    },
  });
  return () => {
    hideHint();
    provider.dispose();
    host.removeEventListener('pointerdown', onPointerDown, true);
    host.removeEventListener('mousedown', onMouseDown, true);
    window.removeEventListener('mouseup', onMouseUp, true);
    host.removeEventListener('click', onClick, true);
    host.removeEventListener('auxclick', onClick, true);
  };
}
