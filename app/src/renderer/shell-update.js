// P282: 원격 웹 화면이 판의 새 화면 코드를 스스로 받는다(판단은 lib/shell-reload.js).
// web.js가 /web/me를 받을 때마다(다시 붙을 때, 화면이 다시 보일 때) shellSeen(me.build)를 부른다. Electron 창은 부르지 않는다(지금 업데이트 흐름 그대로)
// - 다시 부르기 전에: 보내지 않은 입력 글을 sessionStorage에 두고(Phone.jsx가 되살린다), 'mt-before-reload' 사건으로 맵 시점 같은 것을 저장하게 하고,
//   서비스 워커도 registration.update()로 새 버전을 받게 한다(늦으면 기다리지 않는다). 지금 보던 화면(세션)은 history.state라 다시 불러와도 남는다
/* global __SHELL_BUILD__ */
import { shellReloadPlan, reloadReady, packDraft, takeDraft, SHELL_TRY_KEY, DRAFT_KEY, validMark, CMD_DRAFT_KEY, packCmdDraft, takeCmdDraft } from './lib/shell-reload.js';

export const SHELL_MINE = typeof __SHELL_BUILD__ === 'string' && validMark(__SHELL_BUILD__) ? __SHELL_BUILD__ : null;
const ss = () => { try { return sessionStorage; } catch { return null; } };
const read = (k) => { try { return ss() && ss().getItem(k); } catch { return null; } };
const put = (k, v) => { try { if (ss()) { if (v == null) ss().removeItem(k); else ss().setItem(k, v); } } catch {} };

let draftFn = null; // () => { sessionId, text } | null
export function setDraftSource(fn) { draftFn = fn; return () => { if (draftFn === fn) draftFn = null; }; }
// 이 세션의 저장된 글을 꺼낸다(꺼내면 지운다. 다른 세션 것이면 그대로 둔다)
export function takeSavedDraft(sessionId) { const t = takeDraft(read(DRAFT_KEY), sessionId); if (t) put(DRAFT_KEY, null); return t; }
// 감사(창 14·원격 R1): 명령 바(CommandBar.jsx)의 보내지 않은 글. 휴대폰 입력 칸 글과 따로 둔다
let cmdDraftFn = null; // () => { text, autoOnly } | null
export function setCmdDraftSource(fn) { cmdDraftFn = fn; return () => { if (cmdDraftFn === fn) cmdDraftFn = null; }; }
export function takeSavedCmdDraft() { const raw = read(CMD_DRAFT_KEY); if (raw) put(CMD_DRAFT_KEY, null); return takeCmdDraft(raw); }

// 다시 불러오기를 미루는 것들(고르기 창이 떠 있음, 아직 올리지 못한 사진: photo-store.js). 고르기 창·카메라는 페이지를 숨기는데, 숨으면 곧바로 다시 불러와 고른 사진을 잃었을 것이다
const holds = new Set();
export function holdReload(key, on) { if (on) holds.add(key); else if (holds.delete(key) && !holds.size) setTimeout(tryNow, 0); }

// 페이지가 숨는 동안 브라우저가 이 페이지를 버릴 수 있다(카메라를 연 Android, 메모리가 모자란 iOS). 숨을 때 쓰던 글을 저장하고, 그대로 돌아오면 지운다
//   (지우지 않으면 이미 보낸 글이 다음에 되살아난다). 이 페이지가 저장한 것만 지운다: 새로 뜬 페이지는 앞 페이지의 글을 되살려야 한다
let savedOnHide = false;
function saveDraft() { try { const d = draftFn && draftFn(); const v = d && packDraft(d.sessionId, d.text); if (v) put(DRAFT_KEY, v); return !!v; } catch { return false; } }
const dropDraft = () => { try { const d = draftFn && draftFn(); if (d) takeSavedDraft(d.sessionId); } catch {} };
if (typeof document !== 'undefined' && typeof window !== 'undefined' && !window.mt) {
  const hide = () => { if (!st.reloading && saveDraft()) savedOnHide = true; };
  const show = () => { if (savedOnHide && !st.reloading) { savedOnHide = false; put(DRAFT_KEY, null); } };
  document.addEventListener('visibilitychange', () => (document.visibilityState === 'hidden' ? hide() : show()));
  window.addEventListener('pagehide', hide);
  window.addEventListener('pageshow', show);
}

const st = { pending: null, reloading: false, seen: null, log: [] };
function typingNow() {
  const el = typeof document !== 'undefined' ? document.activeElement : null;
  if (!el) return false;
  if (el.isContentEditable) return true;
  const tag = (el.tagName || '').toLowerCase();
  if (tag !== 'textarea' && !(tag === 'input' && /^(text|search|url|email|tel|password|)$/i.test(el.type || ''))) return false;
  return !!String(el.value || '').trim();
}
let armed = false;
function arm() {
  if (armed || typeof window === 'undefined') return;
  armed = true;
  const poke = () => setTimeout(tryNow, 0);
  document.addEventListener('focusout', poke, true);
  document.addEventListener('input', poke, true);
  document.addEventListener('visibilitychange', poke);
  window.addEventListener('pagehide', poke);
}
function tryNow() {
  if (!st.pending || st.reloading || holds.size) return;
  const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
  if (!reloadReady({ hidden, typing: typingNow() })) return;
  go(st.pending);
}
async function swUpdate(ms) {
  try {
    const sw = typeof navigator !== 'undefined' && navigator.serviceWorker;
    if (!sw) return;
    const reg = await Promise.race([sw.getRegistration(), new Promise((r) => setTimeout(() => r(null), ms))]);
    if (reg && reg.update) await Promise.race([reg.update().catch(() => {}), new Promise((r) => setTimeout(r, ms))]);
  } catch {}
}
async function go(server) {
  st.reloading = true; st.pending = null;
  put(SHELL_TRY_KEY, server);
  saveDraft();
  try { const d = cmdDraftFn && cmdDraftFn(); const v = d && packCmdDraft(d.text, { autoOnly: d.autoOnly }); if (v) put(CMD_DRAFT_KEY, v); } catch {}
  try { window.dispatchEvent(new Event('mt-before-reload')); } catch {}
  st.log.push({ at: Date.now(), from: SHELL_MINE, to: server });
  await swUpdate(2500);
  if (holds.size) { st.reloading = false; st.pending = server; if (document.visibilityState === 'hidden') savedOnHide = saveDraft(); else dropDraft(); return; } // 기다리는 사이 사진을 고르기 시작했다. 끝나면 다시
  if (typeof window !== 'undefined' && window.__mtShellNoReload) { st.reloading = false; return; } // 시험: 다시 부르지 않고 무엇을 했는지만
  if (!saveDraft()) dropDraft(); // 기다리는 사이 고쳤거나 보냈을 수 있다
  location.reload();
}
export function shellSeen(server) {
  st.seen = server || null;
  const plan = shellReloadPlan({ mine: SHELL_MINE, server, tried: read(SHELL_TRY_KEY) });
  if (plan !== 'reload' || st.reloading) return plan;
  st.pending = server;
  arm(); tryNow();
  return plan;
}
if (typeof window !== 'undefined') window.__mtShell = { mine: SHELL_MINE, state: () => ({ pending: st.pending, reloading: st.reloading, seen: st.seen, tried: read(SHELL_TRY_KEY), log: [...st.log] }), seen: shellSeen };
