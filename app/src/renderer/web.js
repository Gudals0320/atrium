// P48(원격 R2) 웹 어댑터: 창이 Electron 밖(브라우저)에서 돌면 preload의 window.mt 대신 이것을 쓴다. Electron 창은 preload가 먼저 window.mt를 두므로 그대로다.
// - backend: 같은 출처의 WebSocket(/api). P56: 인증은 패스키로 받은 세션(HttpOnly 쿠키)이다. 화면의 스크립트는 비밀을 읽지도 두지도 않는다.
//   세션이 끝났으면(401, 4401) 다시 열어 다시 확인 화면(짝이 풀렸으면 짝 맺기 화면)으로 간다(Pair.jsx webGate)
// - log: 콘솔. metrics: 빈 목록. notify: Web Notifications(처음 누를 때 권한을 묻는다). onNavigate: 알림을 누르면 그 세션으로
// - pickFolder: PC 폴더 탐색기(FolderPicker.jsx, 백엔드 fs.roots·fs.list)
// - 업로드: 붙여 넣거나 끌어 놓은 파일을 POST /web/upload로 올리고 PC 경로를 받는다(TerminalView, CommandBar)
import { openFolderPicker } from './FolderPicker.jsx';
import { hasFiles } from './lib/upload.js';
import { webZoomOf } from './lib/scale.js'; // P49
import { startPwa, pwaState, isIOS, isStandalone } from './lib/pwa.js'; // P74: 홈 화면 웹 앱
import { boardPlan } from './crash-watch.js'; // P86: 보드 단계 3부터 화면 배율(CSS zoom)을 쓰지 않는다
import { shellSeen } from './shell-update.js'; // P282: 판이 새 화면 코드를 내보내면 다시 불러온다
import { docKindOf, openDocViewer, webFileUrl } from './lib/doc-viewer.js'; // 원격 웹·휴대폰 전달 문서 바로 보기

export const isWeb = typeof window !== 'undefined' && !window.mt;
// P56: 옛 기기 토큰(P48~P55)이 남아 있으면 지운다. 더 쓰지 않는다
if (isWeb) try { localStorage.removeItem('atrium.deviceToken'); } catch {}

// 기기 정보(백엔드가 내주는 창의 시작 값). 401이면 null(다시 확인이나 짝 맺기 필요). 쿠키는 브라우저가 붙인다
// P59: 401의 까닭을 webDenied에 둔다. login_required(세션 끝, PC에서 끊음) → 다시 확인, tailscale_node(짝 맺은 Tailscale 기기와 다름, 옛 기기) → 짝 맺기 화면.
// P58: 403 remote_blocked(원격 받기 꺼짐) → 막음 화면. 그 밖의 403(Tailscale 기기를 잠깐 읽지 못함)은 연결 오류로 다시 시도한다(다시 확인 ↔ 거부 고리 없음)
// P62: passkey = 판의 "패스키로 확인"(false면 짝 맺기만으로 열린다). 401 passkey_required = 패스키 없이 짝 맺은 기기인데 PC에서 켰다 → "패스키 등록" 화면
export let webDenied = null; // { code, reason, passkey } 비밀 아님
let lastPasskey = null; // 마지막으로 본 판의 패스키로 확인 값
export async function webMe() {
  const r = await fetch('/web/me', { cache: 'no-store', credentials: 'same-origin' });
  if (r.status === 401 || r.status === 403) {
    let j = null; try { j = await r.json(); } catch {}
    const err = (j && j.error) || {};
    if (r.status === 401) { webDenied = { code: err.code || 'login_required', reason: err.reason || null, passkey: typeof err.passkey === 'boolean' ? err.passkey : null }; return null; }
    if (err.code === 'remote_blocked') throw Object.assign(new Error('remote access is blocked on the PC'), { code: 'remote_blocked' }); // P58
  }
  if (!r.ok) throw new Error(`backend ${r.status}`);
  webDenied = null;
  const me = await r.json();
  if (typeof me.passkey === 'boolean') lastPasskey = me.passkey;
  return me;
}
// P62: 판의 패스키로 확인이 바뀌었다(settings.updated). /web/me를 다시 불러 쿠키를 새 수명으로 받는다(켬 → 끔이면 400일, 끔 → 켬이면 12시간)
function passkeyMode(on) {
  if (typeof on !== 'boolean' || lastPasskey === null || on === lastPasskey) return;
  lastPasskey = on;
  webMe().catch(() => {});
}

let paired = false; // 이 페이지가 로그인한 채로 시작했는지. 그 뒤에 세션이 끝나면 다시 열어 다시 확인 화면으로 간다
async function backend() {
  const me = await webMe();
  if (!me) { if (paired) location.reload(); throw Object.assign(new Error('this browser is not signed in'), { code: 'not_paired' }); }
  shellSeen(me.build); // P282: 다시 붙을 때마다 판의 화면 빌드 표식과 견준다
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  // P49: 웹 화면도 클라이언트다(P47). api.js가 client·name·kind=web을 연결 주소에 붙인다. P56: 주소에 비밀이 없다(쿠키)
  return { ...me, web: true, clientKind: 'web', deviceName: (me.device && me.device.name) || null, wsUrl: `${proto}://${location.host}/api` };
}
export function markPaired() { paired = true; }
// P282: 웹소켓이 끊기지 않은 채 화면이 다시 보여도(iOS 홈 화면 앱은 페이지를 오래 메모리에 둔다) 30초에 한 번 표식을 다시 본다
if (isWeb && typeof document !== 'undefined') {
  let lastLook = Date.now();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !paired || Date.now() - lastLook < 30000) return;
    lastLook = Date.now();
    webMe().then((me) => { if (me) shellSeen(me.build); }).catch(() => {});
  });
}

// 알림
const navFns = new Set();
const cardFns = new Set(); // card-replies: 할 일 카드 알림을 누름
export const webNotes = []; // 시험이 읽는다
function askPermission() { try { if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission().catch(() => {}); } catch {} }
async function notify(n) {
  if (!('Notification' in window)) return { shown: false, reason: 'unsupported' };
  if (Notification.permission !== 'granted') return { shown: false, reason: `permission ${Notification.permission}` };
  const note = new Notification(String(n.title || 'Atrium').slice(0, 120), { body: String(n.body || '').slice(0, 240), tag: n.key, icon: 'assets/brand/atrium-icon.svg' });
  const rec = { sessionId: n.sessionId, key: n.key, at: Date.now(), clicked: false, note };
  note.onclick = () => { rec.clicked = true; try { window.focus(); } catch {} note.close(); if (n.cardId) { for (const fn of [...cardFns]) fn(n.cardId); return; } for (const fn of [...navFns]) fn(n.sessionId); };
  webNotes.push(rec); if (webNotes.length > 50) webNotes.shift();
  return { shown: true };
}

// P49: 화면 배율. 뿌리 요소의 CSS zoom(Chromium 128부터 표준 zoom이라 마우스 좌표와 요소 크기가 함께 맞는다). 범위는 P45와 같은 70~150%
function applyWebZoom(f) { try { const z = boardPlan().effects ? webZoomOf(f) : 1; document.documentElement.style.zoom = z === 1 ? '' : String(z); } catch {} }

// 업로드: 파일마다 PC 경로. signal로 그만둘 수 있고, 판이 거절한 까닭은 e.code에 있다
export async function uploadFiles(files, { signal } = {}) {
  const out = [];
  for (const f of files) {
    const r = await fetch(`/web/upload?name=${encodeURIComponent(f.name || '')}`, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': f.type || 'application/octet-stream' }, body: f, ...(signal ? { signal } : {}) });
    let j = null; try { j = await r.json(); } catch {}
    if (!r.ok) throw Object.assign(new Error((j && j.error && j.error.message) || `upload failed (${r.status})`), { code: (j && j.error && j.error.code) || 'failed' });
    out.push(j.path);
  }
  return out;
}

// 원격 웹·휴대폰 파일 확인·열기(md·텍스트·이미지는 앱 안 뷰어, pdf·html은 새 탭 — iOS PWA standalone은 쿠키 유지를 위해 앱 안 뷰어)
let webHomeCache = null;
let webHomeAsk = null;
async function webPathStat(paths) {
  const r = await fetch('/web/file-stat', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ paths: Array.isArray(paths) ? paths : [] }) });
  if (!r.ok) return [];
  const j = await r.json();
  if (j && typeof j.home === 'string') webHomeCache = j.home;
  return (j && Array.isArray(j.kinds)) ? j.kinds : [];
}
async function webPathHome() {
  if (webHomeCache != null) return webHomeCache;
  if (!webHomeAsk) webHomeAsk = webPathStat([]).catch(() => []).finally(() => { webHomeAsk = null; });
  await webHomeAsk;
  return webHomeCache;
}
function openWebTab(url) {
  // HTML 표준상 window.open(..., 'noopener,noreferrer')는 새 탭이 정상 열려도 null을 반환하므로 임시 <a> 클릭으로 연다
  try {
    if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
      const a = document.createElement('a');
      a.href = url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.style.display = 'none';
      if (document.body) {
        document.body.appendChild(a);
        try { a.click(); } finally { a.remove(); }
      } else {
        a.click();
      }
      return true;
    }
    if (typeof window !== 'undefined' && typeof window.open === 'function') {
      window.open(url, '_blank', 'noopener,noreferrer');
      return true;
    }
  } catch {}
  return false;
}
function webPathOpen(req) {
  const p = req && req.path;
  const kind = docKindOf(p);
  if (!kind) return Promise.resolve({ ok: false, error: 'unsupported' });
  if (kind === 'tab') {
    // iOS 홈 화면 PWA(standalone)에서 새 탭(_blank)은 별도 Safari 쿠키 저장소를 써 401이 나므로 앱 안 뷰어로 연다
    if (isIOS() && isStandalone()) {
      openDocViewer(p);
      return Promise.resolve({ ok: true, did: 'web' });
    }
    const ok = openWebTab(webFileUrl(p));
    return Promise.resolve(ok ? { ok: true, did: 'web' } : { ok: false, error: 'popup_blocked' });
  }
  openDocViewer(p);
  return Promise.resolve({ ok: true, did: 'web' });
}

if (isWeb) {
  window.mt = {
    web: true,
    backend,
    metrics: async () => [],
    log: (line) => { try { console.info('[atrium]', String(line).slice(0, 2000)); } catch {} },
    notify,
    pickFolder: () => openFolderPicker(),
    pathStat: webPathStat,
    pathHome: webPathHome,
    pathOpen: webPathOpen,
    onNavigate: (fn) => { navFns.add(fn); return () => navFns.delete(fn); },
    onOpenCard: (fn) => { cardFns.add(fn); return () => cardFns.delete(fn); },
    setZoom: (f) => applyWebZoom(f), // P49: 화면 배율(P45)을 웹에서도. Electron은 webFrame, 웹은 CSS zoom
    passkeyMode, // P62
  };
  try { applyWebZoom(localStorage.getItem('mt.uiScale')); } catch {}
  window.__mtWeb = { notes: webNotes, pwa: pwaState };
  startPwa(); // P74: 서비스 워커(껍데기만 캐시)와 설치 제안
  // 알림 권한은 사용자가 처음 누를 때 묻는다(브라우저는 몸짓 없이 묻는 것을 막는다)
  window.addEventListener('pointerdown', askPermission, { once: true, capture: true });
  // 판 밖에 파일을 놓아도 브라우저가 그 파일로 넘어가지 않게
  window.addEventListener('dragover', (e) => { if (hasFiles(e.dataTransfer)) e.preventDefault(); });
  window.addEventListener('drop', (e) => { if (hasFiles(e.dataTransfer)) e.preventDefault(); });
}
