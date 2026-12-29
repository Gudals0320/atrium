// A1 OS 알림(P3): 세션이 내 차례(waiting, trust_wait)가 되면 Windows 알림을 띄우고, 누르면 그 노드로 간다.
// 같은 대기에는 한 번만. 창에 초점이 있고 그 노드가 보이면 띄우지 않는다(lib/attention.js).
// P5: 모든 워크스페이스를 가로지른다. 알림에 워크스페이스 이름을 붙이고, 누르면 그 워크스페이스로 바꾸고 노드로 간다(navigateTo, G4).
// 알린 대기의 열쇠는 창을 다시 열어도 같은 대기에 다시 띄우지 않도록 localStorage에 하루 동안 둔다.
// card-replies: 에이전트가 남긴 할 일 카드도 카드마다 한 번 알린다(설정 cardNotify). 창을 보고 있으면 띄우지 않고, 누르면 할 일 목록을 열어 그 카드로 간다. 휴대폰 웹 화면은 웹 푸시가 맡는다.
import { getState, subscribe, wsName, openTodoCard } from './store.js';
import { isWeb } from './web.js';
import { phoneScreen } from './Phone.jsx';
import { notifyKey, shouldNotify, pruneNotified, NOTIFY_DELAY_MS, cardKey, cardShown } from './lib/attention.js';
import { askLine } from './lib/labels.js';
import { t } from './lib/i18n.js';
import { perfLog } from './perf.js';
import { notifyAllowed } from './lib/multiclient.js';

const KEY = 'mt.notified';
const DAY = 24 * 3600 * 1000;
function load() { try { return new Map(Object.entries(JSON.parse(localStorage.getItem(KEY) || '{}'))); } catch { return new Map(); } }
function save(m) { try { const now = Date.now(); localStorage.setItem(KEY, JSON.stringify(Object.fromEntries([...m].filter(([, t]) => now - t < DAY)))); } catch {} }

const done = pruneNotified(load());
const pending = new Map();
export const notifyLog = []; // 시험이 읽는다
const NOTIFY_LOG_MAX = 500; // 감사 F P2: 오래 켜 둔 창에서 기록이 끝없이 자라지 않게(넘으면 앞의 100개를 버린다)

function decide(id, key) {
  pending.delete(key);
  const s = getState().sessions.get(id);
  if (!s || notifyKey(s) !== key) return; // 그새 풀렸다
  const el = document.querySelector(`.react-flow__node[data-id="${CSS.escape(id)}"]`);
  const canvas = document.querySelector('.mt-canvas');
  // 내 대화가 덮고 있으면 캔버스의 노드는 보이지 않는다. 그 화면에 선 세션은 위 줄의 타일이 늘 보인다
  const talks = getState().talksOpen ? document.querySelector('.mt-tk') : null, tile = talks && talks.querySelector(`.mt-tk-tile[data-session="${CSS.escape(id)}"]`);
  let r = talks ? shouldNotify({ focused: document.hasFocus(), pageVisible: document.visibilityState === 'visible', nodeRect: tile && tile.getBoundingClientRect(), canvasRect: talks.getBoundingClientRect() }) : shouldNotify({ focused: document.hasFocus(), pageVisible: document.visibilityState === 'visible', nodeRect: el && el.getBoundingClientRect(), canvasRect: canvas && canvas.getBoundingClientRect() });
  // P47: 창이 여럿 붙었으면 백엔드가 고른 클라이언트(최근에 쓴 쪽, 없으면 PC 창)만 띄운다
  const peer = notifyAllowed(getState().peers);
  if (r.notify && !peer.allowed) r = { ...r, notify: false, why: peer.reason, notifyClient: getState().peers.notify };
  done.set(key, Date.now()); pruneNotified(done); save(done); // 감사 F P2: 하루 지난 열쇠는 Map에서도 지운다(전에는 저장할 때만 걸렀다)
  const rec = { at: Date.now(), sessionId: id, name: s.name, key, ...r };
  notifyLog.push(rec);
  if (notifyLog.length > NOTIFY_LOG_MAX) notifyLog.splice(0, 100);
  perfLog('notify', rec);
  if (!r.notify) return;
  const folder = s.workspaceKey ? wsName(s.workspaceKey) : String(s.cwd || '').split(/[\\/]/).filter(Boolean).pop() || '';
  window.mt.notify({ sessionId: id, key, title: `@${s.name} ${s.state === 'trust_wait' ? t('state.trust_wait') : t('state.waiting')}`, body: `${askLine(s)}${folder ? ` · ${folder}` : ''}` })
    .then((x) => { rec.result = x; }).catch((e) => { rec.result = { shown: false, reason: e.message }; });
}

// 할 일 카드 하나. 그새 답했거나 닫혔으면 띄우지 않는다
function decideCard(id, key) {
  pending.delete(key);
  const st = getState();
  const d = st.decisions.find((x) => x.id === id);
  if (!d || cardKey(d) !== key) return;
  const looking = cardShown({ focused: document.hasFocus(), pageVisible: document.visibilityState === 'visible' });
  const peer = notifyAllowed(st.peers); // P47: 창이 여럿이면 판이 고른 쪽만
  const r = st.settings && st.settings.cardNotify === false ? { notify: false, why: 'off' } : looking ? { notify: false, why: 'visible' } : !peer.allowed ? { notify: false, why: peer.reason } : { notify: true, why: 'card' };
  done.set(key, Date.now()); pruneNotified(done); save(done);
  const s = st.sessions.get(d.sessionId);
  const name = (s && s.name) || d.name || '?';
  const rec = { at: Date.now(), sessionId: d.sessionId, cardId: id, name, key, ...r };
  notifyLog.push(rec); if (notifyLog.length > NOTIFY_LOG_MAX) notifyLog.splice(0, 100);
  perfLog('notify', rec);
  if (!r.notify) return;
  const folder = d.workspaceKey ? wsName(d.workspaceKey) : '';
  window.mt.notify({ sessionId: d.sessionId, cardId: id, key, title: t('cardNotice.title', { name }), body: `${d.question}${folder ? ` · ${folder}` : ''}` })
    .then((x) => { rec.result = x; }).catch((e) => { rec.result = { shown: false, reason: e.message }; });
}

function scan() {
  if (!(isWeb && phoneScreen())) for (const d of getState().decisions || []) {
    const key = cardKey(d);
    if (!key || done.has(key) || pending.has(key)) continue;
    pending.set(key, setTimeout(() => decideCard(d.id, key), NOTIFY_DELAY_MS));
  }
  for (const s of getState().sessions.values()) {
    const key = notifyKey(s);
    if (!key || done.has(key) || pending.has(key)) continue;
    pending.set(key, setTimeout(() => decide(s.sessionId, key), NOTIFY_DELAY_MS));
  }
}

export function startNotifier() {
  subscribe(scan);
  window.mt.onNavigate((id) => { const st = getState(); if (st.navigateTo) st.navigateTo(id); });
  if (window.mt.onOpenCard) window.mt.onOpenCard((id) => openTodoCard(id));
}
