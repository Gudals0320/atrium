// 창의 상태: 세션 요약, 판 배치, 전달, 연결, 리포지토리 워크스페이스(P5), 붙여 묶기 덩어리(P6a). 백엔드 이벤트로 갱신하고 React는 useStore로 읽는다.
// P6a: 캔버스는 하나다. 모든 워크스페이스의 노드와 그룹을 한 캔버스에 그리고, 워크스페이스는 그 뒤에 깔린 영역이다(ARCH 4절 H1).
// currentWs는 "판을 바꾸는" 값이 아니라 마지막에 고른(가 본) 워크스페이스다. 새 세션 대화상자와 그룹의 기본 폴더에 쓴다.
// P6c: 메모·칸반 노드(I3·I4), Thread(I2), 루프(I5), 설정(I7), 출력 보기(I1)와 미션 맵(I6) 창을 연 상태.
import { useSyncExternalStore } from 'react';
import { matesOf } from './lib/faces.js'; // P124
import { api } from './api.js';
import { step, bootState, liteHold, onShowAll } from './crash-watch.js'; // P86: 단계 기록. P293: 휴대폰 부팅·가볍게 열림
import { setLanguage, t, errText } from './lib/i18n.js';
import { readScale, saveScale, SCALE_KEYS } from './lib/scale.js'; // P45
import { loadSpot, saveSpot, applySpot } from './lib/overview.js'; // P85
import { loadGazeOn, saveGazeOn } from './lib/gaze-pick.js'; // P354
import { decisionsOf, withoutCard, heldOf, withDeferred } from './lib/decisions.js'; // P284: 결정 카드. P286: 모은 답. P292: 사용자 몫
import { laneOf, reconnectLanes, logSeqOf } from './lib/plans.js'; // P306: 목표·마일스톤 레인, P502: 다시 붙을 때
import { mergerViewOf, withAsk, withoutAsk, rememberParents } from './lib/merger.js'; // P268. P276: rememberParents
import { checkerViewOf } from './lib/checker.js'; // P508: 검증 봇
import { panelKeep } from './lib/repeat-panel.js'; // P407: 반복·예약 패널에 남길 예약
import { applyWorkLight, applyMissionOpen } from './lib/work-light.js'; // P107: 작업 중 테두리 빛 설정과 미션 맵 덮개를 문서 뿌리에

const state = {
  conn: 'connecting',
  connDetail: null,
  terminal: { connected: null }, // 터미널 서버(hc) 상태(terminal.status, terminal 이벤트)
  migration: null, // 옛 판(herdr)을 herdr-core로 옮기는 진행(terminal.migrate). 없으면 null
  sessions: new Map(), // sessionId → summary(backend summary)
  nodes: new Map(), // sessionId → { x, y, w, h, z, size }
  boardLoaded: false,
  viewport: null, // 저장한 캔버스 뷰포트(없으면 처음 열 때 모두 보이게 맞춘다)
  deliveries: new Map(), // deliveryId → delivery(+name, text)
  focusId: null, // N과 칩으로 마지막에 간 세션
  focusTick: 0, // 바뀌면 그 세션의 터미널에 초점을 준다
  attached: [], // 제어기를 붙인 세션(가까이 얼굴이면서 보이는 노드, 상한까지)
  closeIds: [], // P24: 화면에 가까이 얼굴로 보이는 노드 모두(잠든 노드와 상한 밖 포함). 백엔드가 그 리포를 "보는 중"으로 본다
  navigateTo: null, // Canvas가 넣는다: (id, { focusTerminal }) → 화면을 그 노드로
  toasts: [],
  // P3
  resources: null, // D1
  usage: null, // P211: 구독 사용량(usage.get, usage.updated)
  peers: null, // P47: 이 백엔드에 붙은 창·웹 클라이언트 { clients, notify(알림 받을 클라이언트 ID), me }
  links: new Map(), // P4: linkId → 연결(누가 누구에게 시켰는지, 역할, 띄움)
  dialog: null, // { kind: 'spawn' | 'role' | 'link' | 'wsopen' | 'wsclose' | 'close', from?, to?, linkId?, cwd?, ids? }
  killAsk: null, // P22: { id, at } Delete 키로 그 노드의 닫기 확인(X와 같음)을 연다
  renaming: null, // P66: { id, where: 'node' | 'sidebar' } 이름을 바꾸는 세션과 입력칸 자리
  // P5: 리포지토리 워크스페이스
  workspaces: [], // [{ key, name, kind, root, createdAt, counts, x, y }] 처음 생긴 순서
  groups: [], // P44: 가상 그룹 [{ id, name, members: [워크스페이스 키] }](판 데이터 meta wsGroups)
  currentWs: null, // 마지막에 고른(가 본) 워크스페이스의 키
  viewWs: null, // P121: 위 바·영역·사이드바·찾기·←→로 고른 워크스페이스. 이 워크스페이스의 세션만 터미널을 갖는다(lib/faces.js termAllowed). P124: 세션 노드를 누르거나 초점을 주어도(navigateTo) 그 노드의 워크스페이스로 바뀐다
  vpNow: null, // 지금 캔버스의 뷰포트
  canvasSize: null,
  // P6a
  docks: new Map(), // dockId → { dockId, workspaceKey, dir: row | col, members: [sessionId] }
  selected: [], // 캔버스에서 고른 세션 노드(Ctrl+누르기, Shift+끌기 상자)
  pendingInput: null, // H4: { id, buf, at } 노드를 눌러 들어간 뒤 터미널이 붙기 전에 친 글
  arranged: new Set(), // H7: 이 창에서 정리한 워크스페이스(되돌리기 단추)
  searchOpen: false, // H2: Ctrl+F
  bottomShown: false, // P43: 아래 바가 보인다(평소에는 숨는다)
  bottomPin: (() => { try { return typeof sessionStorage !== 'undefined' && sessionStorage.getItem('mt.bottomPin') === '1'; } catch { return false; } })(), // P43: 창 시험이 아래 바를 늘 보이게 고정한다
  // P6c
  memos: new Map(), // memoId → { memoId, workspaceKey, x, y, w, h, text, color }
  kanbans: new Map(), // kanbanId → { kanbanId, workspaceKey, title, x, y, w, h, columns }
  thread: new Map(), // itemId → Thread 줄(시간순으로 넣는다)
  threadMore: false, // 더 앞의 줄이 있다
  threadBefore: null, // 다음 쪽을 읽을 seq
  threadOpen: false,
  loops: new Map(), // loopId → 루프
  schedules: new Map(), // P397: 예약 번호 → 열린 판 예약(schedule.list, schedule.updated). P407: 멈춘 것과 끝난 문제 줄(실패·늦게 보냄, lib/repeat-panel.js panelKeep)도
  hiddenLoops: new Set(), // P407: 지우기를 6초 미룬 루프(되돌리기 알림 동안 목록에서 숨김)
  settings: null, // { tray, language, … }. language를 받으면 화면 언어를 바꾼다(P16)
  launchers: null, // P33 호출자: { launchers: [{ id, name, harness, …, favorite, preview }], favorites: [id], harnesses }
  outputView: null, // { sessionId, turn } 출력 보기 창
  recordView: null, // P334: { sessionId, unitId, file } 일 기록 보기 창
  missionOpen: false, // 미션 맵 덮개
  itemSelected: null, // 캔버스에서 고른 메모·칸반 노드 id(memo:…, kanban:…)
  memoEdit: null, // P50(#6): 편집을 열 메모 id(메모 노드가 받아 편집을 열고 지운다)
  // P13: 판 밖 대화 노드(읽기 전용 카드)와 대화끼리의 띄움 선. 백엔드 recall.layoutCanvas가 만든다
  convoNodes: new Map(), // convId → { convId, workspaceKey, x, y, w, h, block, title, lastPrompt, lastAnswer, lastAt, binding, subagents, spawnedBy, … }
  convoEdges: [], // [{ id, from, to, via, name }] from·to는 세션 ID나 convo:<대화 ID>
  version: 0,
};
const subs = new Set();
// P16: 설정의 language를 화면 언어로. 언어가 바뀌면 사전을 쓰는 화면이 다시 그린다(lib/i18n.js)
// P107: workLight(작업 중 테두리 빛: 판 노드 둘레와 미션 맵 카드)를 문서 뿌리 data-work-light로(PC 창·웹·휴대폰 같은 판 설정)
function putSettings(s) { state.settings = s; if (s && s.language) setLanguage(s.language); applyWorkLight(s); changed(); }
function changed() { state.version++; for (const fn of [...subs]) fn(); }

export function useStore(select) {
  return useSyncExternalStore((fn) => { subs.add(fn); return () => subs.delete(fn); }, () => select(state));
}
export const getState = () => state;
export function subscribe(fn) { subs.add(fn); return () => subs.delete(fn); }

// P407: opts.action = { label, run } 이면 알림에 버튼 하나(되돌리기). 누르면 run을 부르고 알림을 닫는다. 버튼이 있으면 6초(ACTION_TOAST_MS) 뜬다
export const ACTION_TOAST_MS = 6000;
export function toast(text, kind = 'info', opts = {}) {
  const t = { id: Math.random().toString(36).slice(2), text, kind, ...(opts.action ? { action: opts.action } : {}) };
  state.toasts = [...state.toasts, t].slice(-4);
  changed();
  setTimeout(() => { state.toasts = state.toasts.filter((x) => x !== t); changed(); }, opts.action ? ACTION_TOAST_MS : kind === 'error' ? 8000 : 4000);
}
export function toastAction(id) {
  const t = state.toasts.find((x) => x.id === id);
  state.toasts = state.toasts.filter((x) => x.id !== id); changed();
  if (t && t.action && t.action.run) try { t.action.run(); } catch {}
}
export function hideLoop(loopId, on) { state.hiddenLoops = new Set(state.hiddenLoops); if (on) state.hiddenLoops.add(loopId); else state.hiddenLoops.delete(loopId); changed(); } // P407

function putSession(sum) {
  state.sessions = new Map(state.sessions);
  state.sessions.set(sum.sessionId, sum);
  changed();
}

export async function loadBoard() {
  const b = await api.call('board.get');
  state.nodes = new Map(b.nodes.map((n) => [n.session_id, { x: n.x, y: n.y, w: n.w, h: n.h, z: n.z, size: n.size || null, area: n.area || '', aspect: n.aspect || null, hand: n.hand || null }])); // P310: hand(사람이 정한 크기 표 { at, w, h }). P27: area(놓인 워크트리 영역). P73: aspect(고른 종횡비)
  state.links = new Map((b.links || []).map((l) => [l.linkId, l]));
  state.docks = new Map((b.docks || []).map((d) => [d.dockId, d]));
  if (b.workspaces) state.workspaces = b.workspaces;
  if (b.groups) state.groups = b.groups; // P44: 워크스페이스 가상 그룹
  // P6c: 메모·칸반. board.get에 없으면(P6b 전 백엔드) 따로 읽는다
  const memos = b.memos || await api.call('memo.list').catch(() => []);
  const kanbans = b.kanbans || await api.call('kanban.list').catch(() => []);
  state.memos = new Map(memos.map((m) => [m.memoId, m]));
  state.kanbans = new Map(kanbans.map((k) => [k.kanbanId, k]));
  if (b.convoNodes) { state.convoNodes = new Map(b.convoNodes.map((c) => [c.convId, c])); state.convoEdges = b.convoEdges || []; } // P13
  if (!state.boardLoaded || !state.workspaces.some((w) => w.key === state.currentWs)) state.currentWs = b.current || (state.workspaces[0] || {}).key || null;
  if (!state.boardLoaded || !state.workspaces.some((w) => w.key === state.viewWs)) state.viewWs = state.currentWs; // P121: 판을 열면 판이 기억한 지금 워크스페이스
  if (!state.boardLoaded) { state.viewport = b.viewport || null; }
  // P86: 판 상태 적용(종류별 수, 그리기 전). 웹 화면만 적는다
  step('board', { n: state.nodes.size, ss: state.sessions.size, cv: state.convoNodes.size, ce: state.convoEdges.length, m: state.memos.size, kb: state.kanbans.size, l: state.links.size, ws: state.workspaces.length });
  state.boardLoaded = true;
  changed();
}

export function openDialog(d) { state.dialog = d; changed(); }

// 워크스페이스로 가기(H2): 그 영역이 화면에 들어오게 맞춘다. 캔버스는 하나라 판을 바꾸지 않는다
export function selectWorkspace(key) {
  if (!key) return;
  const moved = key !== state.currentWs;
  state.currentWs = key;
  state.viewWs = key; // P121
  changed();
  if (moved) api.call('workspace.select', { workspace: key }).catch(() => {});
  if (state.fitWorkspace) state.fitWorkspace(key);
}
// P98: 위 바의 묶음 칩. pick을 지금 워크스페이스로 고르고(새 세션 폴더 등), 화면은 묶음 구성 영역 모두에 맞춘다
export function selectGroup(keys, pick) {
  if (!pick) return;
  const moved = pick !== state.currentWs;
  state.currentWs = pick;
  state.viewWs = pick; // P121: 묶음을 골라도 터미널은 그 안의 워크스페이스 하나(지금 구성)만. 묶음 전체는 노드가 많아 부하를 줄이려는 뜻에 맞지 않는다
  changed();
  if (moved) api.call('workspace.select', { workspace: pick }).catch(() => {});
  if (state.fitWorkspaces) state.fitWorkspaces(keys && keys.length ? keys : [pick]);
  else if (state.fitWorkspace) state.fitWorkspace(pick);
}
// 노드로 갔을 때 그 워크스페이스를 기본으로(새 세션 대화상자의 폴더)
// P124 view: 세션 노드를 누르거나 초점을 주면(navigateTo) 그 워크스페이스가 고른 워크스페이스(viewWs, 터미널을 갖는 곳·위 바의 켜진 칩)도 된다
export function noteWorkspace(key, { view = false } = {}) {
  if (!key) return;
  const viewMoved = view && key !== state.viewWs;
  if (key === state.currentWs && !viewMoved) return;
  const moved = key !== state.currentWs;
  state.currentWs = key;
  if (view) state.viewWs = key;
  changed();
  if (moved) api.call('workspace.select', { workspace: key }).catch(() => {});
}
export const wsOf = (id) => { const s = state.sessions.get(id); return s ? s.workspaceKey || null : null; };
export const wsName = (key) => { const w = state.workspaces.find((x) => x.key === key); return w ? w.name : key ? String(key).split('/').filter(Boolean).slice(-2, -1)[0] || key : '?'; };
export function setViewNow(vp, size) {
  const a = state.vpNow;
  if (a && vp && a.x === vp.x && a.y === vp.y && a.zoom === vp.zoom && size && state.canvasSize && state.canvasSize.width === size.width && state.canvasSize.height === size.height) return;
  state.vpNow = vp; if (size) state.canvasSize = size; changed();
}
export function setKillAsk(id) { state.killAsk = id ? { id, at: Date.now() } : null; changed(); }
export function setRenaming(id, where = 'node') { state.renaming = id ? { id, where } : null; changed(); } // P66
// 시험용(P3, 노드 오류 경계): 이 세션 노드가 그릴 때 일부러 오류를 낸다. 창 안의 window.__mt.setDebugThrow로만 켠다
export function setDebugThrow(id) { state.debugThrow = id; changed(); }

// P27: 영역을 끈 뒤 워크트리 영역 자리를 창에서 먼저 옮긴다(백엔드가 board.changed로 다시 준다). wt가 없으면 그 리포의 워크트리 영역 모두
export function shiftAreasLocal(wsKey, wt, dx, dy) {
  state.workspaces = state.workspaces.map((w) => (w.key !== wsKey || !w.worktrees ? w : { ...w, worktrees: w.worktrees.map((a) => (!wt || a.wt === wt ? { ...a, x: a.x + dx, y: a.y + dy } : a)) }));
  changed();
}
export function setNodeLocal(id, rect) {
  const prev = state.nodes.get(id) || {};
  state.nodes = new Map(state.nodes);
  state.nodes.set(id, { ...prev, ...rect });
  changed();
}
// 여러 노드를 한 번에(분할선, 덩어리 옮기기)
export function setNodesLocal(entries) {
  state.nodes = new Map(state.nodes);
  for (const [id, rect] of entries) state.nodes.set(id, { ...(state.nodes.get(id) || {}), ...rect });
  changed();
}

// cause: 왜 옮겼는지. 백엔드가 자리가 바뀐 기록(node_moved)에 함께 남긴다(P5 5절 2번: 설명하지 못한 노드 이동)
export function saveNode(id, cause = 'unknown') {
  const n = state.nodes.get(id);
  if (!n) return;
  api.call('board.setNode', { session: id, x: Math.round(n.x), y: Math.round(n.y), w: Math.round(n.w), h: Math.round(n.h), z: n.z || 0, cause }).catch((e) => toast(t('store.saveNodeFailed', { error: errText(e) }), 'error'));
}

// 새로 띄우거나 판으로 연 세션이 판에 올라오면 그 노드로 들어간다(터미널에 초점)
export function goWhenOpen(sessionId) {
  const t0 = Date.now();
  const tick = () => {
    if (state.sessions.has(sessionId) && state.nodes.has(sessionId) && state.navigateTo) return state.navigateTo(sessionId, { focusTerminal: true });
    if (Date.now() - t0 < 15000) setTimeout(tick, 200);
  };
  tick();
}
export function setFocus(id, { terminal = false } = {}) { state.focusId = id; if (terminal) state.focusTick++; changed(); }
export function setCloseIds(list) {
  if (list.length === state.closeIds.length && list.every((x, i) => x === state.closeIds[i])) return;
  state.closeIds = list; changed();
}
export function setAttached(list) {
  if (list.length === state.attached.length && list.every((x, i) => x === state.attached[i])) return;
  state.attached = list; changed();
}
// 기다리는 요청 하나를 가리키는 열쇠(toolUseId, 없으면 시작 시각). P104: 휴대폰 키 패드가 요청마다 펼침을 새로 정한다
export const askKey = (ask) => (ask ? ask.toolUseId || String(ask.since || '') : '');

export function markSeen(id) {
  const s = state.sessions.get(id);
  if (s && (s.unseen || s.unseenSub)) api.call('session.markSeen', { session: id }).catch(() => {});
}
// P255: 작업 완료 목록 모두 읽기. 세션마다 하나씩 보는 것과 같은 봤음 처리(session.markSeen)를 한꺼번에 → 보낸 수
export async function markAllSeen(ids) {
  const r = await Promise.all(ids.map((id) => api.call('session.markSeen', { session: id }).then(() => 1, () => 0)));
  return r.reduce((a, x) => a + x, 0);
}

// P6a
// P124: 초점·고른 노드의 짝(같은 덩어리, 부모·자식. P167: 판에 선으로 바로 이어진 세션). 이 노드들도 터미널을 가질 수 있다(lib/faces.js matesOf). 같은 값이면 같은 Set을 돌려준다(구독용)
let matesMemo = { key: '', set: new Set() };
let matesIn = null; // 마지막으로 센 입력(초점, 고른 목록, 덩어리, 세션 맵). 같으면 다시 세지 않는다(노드마다 구독한다)
export function matesNow(st = state) {
  if (matesIn && matesIn[0] === st.focusId && matesIn[1] === st.selected && matesIn[2] === st.docks && matesIn[3] === st.sessions && matesIn[4] === st.links) return matesMemo.set;
  matesIn = [st.focusId, st.selected, st.docks, st.sessions, st.links]; // P167: 연결(선). 판을 움직이거나 노드를 끄는 프레임에는 바뀌지 않는다(노드 자리 st.nodes는 열쇠에 넣지 않는다)
  const seeds = [st.focusId, ...st.selected].filter(Boolean);
  if (!seeds.length) { if (matesMemo.key) matesMemo = { key: '', set: new Set() }; return matesMemo.set; }
  const parentOf = (id) => { const s = st.sessions.get(id); return s ? s.parentSessionId || (s.branch && s.branch.parentSessionId) || null : null; };
  const set = matesOf({ seeds, docks: [...st.docks.values()], parentOf, ids: [...st.sessions.keys()], links: st.links.values(), onBoard: (id) => st.sessions.has(id) }); // 판에 노드가 없는 세션은 짝이어도 터미널을 붙일 자리가 없다
  const key = [...set].sort().join(',');
  if (key !== matesMemo.key) matesMemo = { key, set };
  return matesMemo.set;
}
export const dockOf = (id) => { for (const d of state.docks.values()) if (d.members.includes(id)) return d; return null; };
// P17: 고른 순서를 지킨다(배치 틀이 그 순서로 칸을 채운다). 한 번에 새로 고른 것(상자 고르기)은 화면 왼쪽 위부터
export function setSelected(ids) {
  const keep = state.selected.filter((x) => ids.includes(x));
  const rect = (id) => state.nodes.get(id) || { x: 0, y: 0, h: 0 };
  const added = ids.filter((x) => !keep.includes(x)).sort((a, b) => { const ra = rect(a), rb = rect(b); return Math.abs(ra.y - rb.y) > Math.min(ra.h, rb.h) / 2 ? ra.y - rb.y : ra.x - rb.x; });
  const next = [...keep, ...added];
  if (next.length === state.selected.length && next.every((x, i) => x === state.selected[i])) return;
  state.selected = next; changed();
}
// P17: 분할선을 끄는 동안 덩어리 나무(비율)를 창에서만 바꾼다. 놓으면 dock.update로 저장하고 board.changed로 다시 읽는다
export function setDockLocal(id, f) { const d = state.docks.get(id); if (!d) return; state.docks = new Map(state.docks); state.docks.set(id, { ...d, ...f }); changed(); }
export function setSearchOpen(v) { state.searchOpen = v; changed(); }
// P43: 아래 바(명령 바·칩)가 보이는가(CommandBar가 정한다, 칩 줄이 따른다). bottomPin은 창 시험이 늘 보이게 고정하는 값
export function setBottomShown(v) { if (state.bottomShown === !!v) return; state.bottomShown = !!v; changed(); }
// 고정은 창을 다시 읽어도(시험의 page.reload) 남게 sessionStorage에 둔다. 창을 닫으면 사라진다
export function setBottomPin(v) { state.bottomPin = !!v; try { if (v) sessionStorage.setItem('mt.bottomPin', '1'); else sessionStorage.removeItem('mt.bottomPin'); } catch { /* 저장소를 못 쓰면 이 창에서만 */ } changed(); }
export function markArranged(key, on) { state.arranged = new Set(state.arranged); if (on) state.arranged.add(key); else state.arranged.delete(key); changed(); }
// H4: 노드를 눌러 들어갔다. 터미널이 붙기 전에 친 글은 모았다가 붙으면 넣는다(8초까지)
export const PENDING_INPUT_MS = 8000;
export function setPendingInput(id) { state.pendingInput = { id, buf: '', at: Date.now() }; }
export function pendingFor(id) { const p = state.pendingInput; return p && p.id === id && Date.now() - p.at < PENDING_INPUT_MS ? p : null; }
export function takePendingInput(id) {
  const p = pendingFor(id);
  if (!p) return null;
  state.pendingInput = null;
  return p.buf;
}

// ---------- P6c ----------
// P50(#6): 메모 편집을 연다. 먼 얼굴이면 화면을 그 메모로 옮긴다(Canvas.jsx showMemoForEdit). rect를 주지 않으면 창이 가진 메모 자리
export function editMemo(id, rect = null) {
  const r = rect || state.memos.get(id);
  if (r && state.showMemoForEdit) state.showMemoForEdit(r);
  state.memoEdit = id; changed();
}
export function takeMemoEdit(id) { if (state.memoEdit === id) { state.memoEdit = null; changed(); } }
export function setMemoLocal(id, f) { const m = state.memos.get(id); if (!m) return; state.memos = new Map(state.memos); state.memos.set(id, { ...m, ...f }); changed(); }
export function setConvoLocal(id, f) { const c = state.convoNodes.get(id); if (!c) return; state.convoNodes = new Map(state.convoNodes); state.convoNodes.set(id, { ...c, ...f }); changed(); } // P13
export function setKanbanLocal(id, f) { const k = state.kanbans.get(id); if (!k) return; state.kanbans = new Map(state.kanbans); state.kanbans.set(id, { ...k, ...f }); changed(); }
export function setThreadOpen(v) { state.threadOpen = v; changed(); }
export function setOutputView(v) { state.outputView = v; changed(); }
export function setRecordView(v) { state.recordView = v; changed(); } // P334
// P107: 덮개를 연 동안 문서 뿌리 data-mm-open(뒤의 판 노드 둘레를 멈춘다)
export function setMissionOpen(v) { state.missionOpen = v; applyMissionOpen(v); changed(); }
// 검색으로 간 칸반 카드를 2초 동안 빛낸다
export function setFlashCard(id) { state.flashCard = id; changed(); setTimeout(() => { if (state.flashCard === id) { state.flashCard = null; changed(); } }, 2000); }
function putThread(items, { front = false } = {}) {
  const next = new Map(front ? [] : state.thread);
  for (const it of items) next.set(it.itemId, it);
  if (front) for (const [k, v] of state.thread) if (!next.has(k)) next.set(k, v);
  // 시간순(seq). 창에는 최근 300줄까지만 둔다
  state.thread = new Map([...next.values()].sort((a, b) => a.seq - b.seq).slice(-300).map((x) => [x.itemId, x]));
  changed();
}
// P293: Thread는 판(캔버스)만 그린다. 휴대폰 세션 맵은 쓰지 않으므로 휴대폰으로 연 부팅은 처음에 받지 않고(108KB), 판 화면이 처음 그려질 때 한 번 받는다(ensureThread)
let threadLoaded = false;
export function ensureThread() { if (threadLoaded) return; threadLoaded = true; loadThread().catch(() => { threadLoaded = false; }); }
export async function loadThread({ older = false } = {}) {
  if (!older) threadLoaded = true;
  const r = await api.call('thread.list', older && state.threadBefore ? { before: state.threadBefore, limit: 50 } : { limit: 50 });
  state.threadMore = r.more; state.threadBefore = r.before;
  putThread(r.items, { front: older });
}
export async function loadLoops() { const ls = await api.call('loop.list'); state.loops = new Map(ls.map((l) => [l.loopId, l])); changed(); }
export async function loadSchedules() { const r = await api.call('schedule.list', { panel: true }); state.schedules = new Map(((r && r.schedules) || []).map((v) => [v.id, v])); changed(); } // P397

api.on('$status', ({ status, detail }) => { state.conn = status; state.connDetail = detail || null; changed(); });
api.on('$open', async (r) => {
  if (r && r.phone) return; // P353: 휴대폰 전용 페이지의 구독(phone.subscribe)은 판을 받지 않는다(mobile-store.js가 받는다)
  state.sessions = new Map(r.sessions.map((s) => [s.sessionId, s]));
  if (r.clients) state.peers = { ...r.clients, me: r.clients.me || api.clientId }; // P47
  changed();
  try {
    await loadBoard();
    // P293: 가볍게 연 휴대폰 맵(빠른 죽음 뒤)은 맵에 꼭 필요한 것(세션, 판, 설정, 호출자, 터미널 상태)만 받고 나머지는 "전부 보기"(loadAux) 때 받는다
    if (liteHold()) { state.auxHeld = true; changed(); await Promise.all([api.call('terminal.status').then((st) => { state.terminal = terminalStateOf(st); changed(); }).catch(() => {}), api.call('settings.get').then((r) => putSettings(r.settings)).catch(() => {}), loadLaunchers()]); return; }
    await loadAux();
  } catch (e) { toast(t('store.loadFailed', { error: errText(e) }), 'error'); }
});
// P293: 맵 밖의 답(전달·터미널 상태·자원·사용량·루프·설정·호출자·결정, 판 화면이면 Thread). 연결이 열릴 때(가볍게 열림이면 "전부 보기" 뒤에)
async function loadAux() {
  state.auxHeld = false;
  {
    const ds = await api.call('delivery.list', { limit: 10 });
    const live = await api.call('delivery.list', { active: true }).catch(() => []); // P106: 오래 막힌 전달도(최근 10개 밖) 보이고 취소할 수 있게
    state.deliveries = new Map([...ds.reverse(), ...live].filter((d) => state.sessions.has(d.sessionId)).map((d) => [d.deliveryId, d])); // 판에 있는 세션 것만
    const st = await api.call('terminal.status');
    state.terminal = terminalStateOf(st);
    if ('migration' in st) state.migration = st.migration || null;
    changed();
    state.resources = await api.call('resources.get');
    changed();
    api.call('usage.get').then((v) => { state.usage = v; changed(); }).catch(() => {}); // P211: 옛 백엔드면 없다
    // P6c: Thread, 루프, 설정. P6b 전 백엔드면 없다(조용히 넘어간다)
    await Promise.all([bootState().phone && !threadLoaded ? null : loadThread().catch(() => {}), loadLoops().catch(() => {}), loadSchedules().catch(() => {}), api.call('settings.get').then((r) => { putSettings(r.settings); }).catch(() => {}), loadLaunchers(), loadDecisions()]); // P293: 휴대폰 부팅은 Thread를 받지 않는다(판 화면이 그려지면 ensureThread)
  }
}
onShowAll(() => { if (state.auxHeld && api.conn && api.conn.phase === 'open') loadAux().catch((e) => toast(t('store.loadFailed', { error: errText(e) }), 'error')); else { state.auxHeld = false; changed(); } });
api.on('session.updated', (sum) => putSession(sum));
api.on('session.created', () => { loadBoard().catch(() => {}); });
api.on('session.removed', (d) => {
  state.sessions = new Map(state.sessions); state.sessions.delete(d.sessionId);
  state.nodes = new Map(state.nodes); state.nodes.delete(d.sessionId);
  changed();
});
api.on('delivery', (d) => {
  const prev = state.deliveries.get(d.deliveryId) || {};
  state.deliveries = new Map(state.deliveries);
  state.deliveries.set(d.deliveryId, { ...prev, ...d, _at: Date.now() }); // _at: 창이 마지막으로 바뀜을 받은 시각(명령 바 아래 칩을 잠깐만 보이는 데 쓴다)
  // 최근 12개만 둔다. P172: 끝난 전달부터 버린다(대기 묶음의 글이 많아도 빠지지 않게)
  for (const [id, x] of state.deliveries) { if (state.deliveries.size <= 12) break; if (DELIVERY_DONE.has(x.status)) state.deliveries.delete(id); }
  changed();
});
// P172: 대기 글의 본문. 이벤트에는 글이 없다(다른 창·atrium prompt가 넣은 글) → 아직 가는 중인 전달 목록을 한 번 받아 채운다
const DELIVERY_DONE = new Set(['confirmed', 'unconfirmed', 'failed', 'cancelled']);
let fillingTexts = null;
export function fillDeliveryTexts() {
  if (fillingTexts) return fillingTexts;
  fillingTexts = api.call('delivery.list', { active: true }).then((list) => {
    let hit = false;
    const next = new Map(state.deliveries);
    for (const d of list || []) { const cur = next.get(d.deliveryId); if (cur && cur.text == null && d.text != null) { next.set(d.deliveryId, { ...cur, text: d.text }); hit = true; } }
    if (hit) { state.deliveries = next; changed(); }
  }).catch(() => {}).finally(() => { setTimeout(() => { fillingTexts = null; }, 1500); });
  return fillingTexts;
}
// P13: 판 밖 대화 노드가 바뀌었다(새 대화, 자리, 보관, 판 세션이 됨, 묶임 표시)
export function setConvoNodes(nodes, edges) { state.convoNodes = new Map((nodes || []).map((c) => [c.convId, c])); state.convoEdges = edges || []; changed(); }
api.on('convo.nodes', (d) => setConvoNodes(d.nodes, d.edges));
api.on('terminal', (d) => { state.terminal = { ...state.terminal, ...terminalEventOf(d) }; if (d && 'migration' in d) state.migration = d.migration || null; changed(); });
// P129: 옛 판 옮기기 진행(판 위 띠와 설정 › 터미널 표가 읽는다)
api.on('terminal.migrate', (v) => { state.migration = v || null; changed(); });
// 터미널 상태(terminal.status 결과, terminal 이벤트) → 창이 쓰는 값. hc 띠와 알약이 읽는다
export function terminalStateOf(st) {
  return { connected: st.connected, running: st.running, session: st.session, version: (st.compat && st.compat.version) || null, ...terminalEventOf(st) };
}
export function terminalEventOf(d) {
  const out = { connected: d.connected };
  for (const k of ['missing', 'level', 'warning', 'problems', 'path', 'backend', 'hcVersion', 'terminals']) if (k in d) out[k] = d[k]; // P117: 터미널 백엔드(hc 띠, 설정 › 터미널의 hc 버전)
  if (d.version) out.version = d.version;
  if (d.protocol != null) out.protocol = d.protocol;
  return out;
}
api.on('board.changed', () => { loadBoard().catch(() => {}); });
api.on('link.updated', (l) => { state.links = new Map(state.links); if (l.removedAt) state.links.delete(l.linkId); else state.links.set(l.linkId, l); changed(); });
api.on('link.removed', (d) => { state.links = new Map(state.links); state.links.delete(d.linkId); changed(); });
api.on('resources', (v) => { state.resources = v; changed(); });
api.on('usage.updated', (v) => { state.usage = v; changed(); }); // P211
api.on('workspace.updated', (d) => {
  state.workspaces = d.workspaces || [];
  if (d.groups) state.groups = d.groups; // P44
  if (!state.workspaces.some((w) => w.key === state.currentWs)) state.currentWs = d.current || (state.workspaces[0] || {}).key || null;
  if (!state.workspaces.some((w) => w.key === state.viewWs)) state.viewWs = state.currentWs; // P121: 고른 워크스페이스가 닫히거나 키가 바뀌면
  changed();
});
// P120: 판이 폴더가 없어진 빈 프로젝트 영역을 치웠다. 한 번 알린다(영역이 소리 없이 사라지면 사람이 찾게 된다)
api.on('workspace.pruned', (d) => {
  const list = (d && d.workspaces) || [];
  if (list.length === 1) toast(t('regionPrune.single', { name: list[0].name, root: list[0].root }));
  else if (list.length > 1) toast(t('regionPrune.multiple', { n: list.length }));
});
api.on('clients.updated', (v) => { state.peers = { ...v, me: api.clientId }; changed(); }); // P47
// P47: 다른 창이 노드를 옮기거나 크기를 바꿨다(board.setNode). 이 창이 보낸 것은 이미 그렸다
api.on('board.node', (d) => { if (!d || (d.by && d.by === api.clientId) || !state.nodes.has(d.sessionId)) return; setNodeLocal(d.sessionId, { x: d.x, y: d.y, w: d.w, h: d.h, ...(d.z != null ? { z: d.z } : {}) }); });
// P47: 사람이 이 창에서 무엇을 하면(키, 마우스) 백엔드에 알린다. 알림은 최근에 쓴 클라이언트에서만 뜬다(백엔드 pickNotifyClient)
const ACTIVE_PING_MS = 20000;
let lastPing = 0;
export function noteActive(now = Date.now()) {
  if (now - lastPing < ACTIVE_PING_MS || api.status !== 'open') return;
  lastPing = now;
  api.call('client.active').catch(() => { lastPing = 0; });
}
if (typeof window !== 'undefined' && window.addEventListener) for (const ev of ['keydown', 'pointerdown', 'wheel']) window.addEventListener(ev, () => noteActive(), { capture: true, passive: true });
// P6c 이벤트
api.on('memo.updated', (m) => { state.memos = new Map(state.memos); state.memos.set(m.memoId, m); changed(); });
api.on('memo.removed', (d) => { state.memos = new Map(state.memos); state.memos.delete(d.memoId); changed(); });
api.on('kanban.updated', (k) => { state.kanbans = new Map(state.kanbans); state.kanbans.set(k.kanbanId, k); changed(); });
api.on('kanban.removed', (d) => { state.kanbans = new Map(state.kanbans); state.kanbans.delete(d.kanbanId); changed(); });
api.on('thread.item', (it) => putThread([it]));
api.on('loop.updated', (l) => { state.loops = new Map(state.loops); state.loops.set(l.loopId, l); changed(); });
api.on('loop.removed', (d) => { state.loops = new Map(state.loops); state.loops.delete(d.loopId); changed(); });
api.on('schedule.updated', (v) => { if (!v || v.id == null) return; state.schedules = new Map(state.schedules); if (panelKeep(v, Date.now())) state.schedules.set(v.id, v); else state.schedules.delete(v.id); changed(); }); // P397·P407: 열린·멈춘 것과 끝난 문제 줄만 남긴다(지움·제때 보냄은 뺀다)
// P62: 웹 화면은 패스키로 확인이 바뀌면 세션 쿠키를 새 수명으로 다시 받는다(web.js passkeyMode)
api.on('settings.updated', (v) => { const s = v.settings || v; try { if (s && window.mt && typeof window.mt.passkeyMode === 'function') window.mt.passkeyMode(s.remotePasskey); } catch {} putSettings(s); });
// P33 호출자(왼쪽 레일 즐겨찾기, 설정의 호출자 탭, 새 세션 창). 옛 백엔드면 없다
export function putLaunchers(v) { state.launchers = v && Array.isArray(v.launchers) ? v : null; changed(); }
export const loadLaunchers = () => api.call('launcher.list').then(putLaunchers).catch(() => {});
api.on('launchers.updated', (v) => putLaunchers(v));

// P45: 터미널 글자 배율과 화면 배율(lib/scale.js). 이 창(프로필)의 localStorage에 두어 다시 켜도 남는다.
// 화면 배율은 preload가 창을 그리기 전에 먼저 맞추고(preload.cjs), 바꾸면 여기서 다시 맞춘다
const scaleStore = () => { try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; } };
function applyUiScale(f) { try { if (typeof window !== 'undefined' && window.mt && window.mt.setZoom) window.mt.setZoom(f); } catch { /* 웹 화면 등 창 배율이 없는 곳 */ } }
state.termScale = readScale(scaleStore(), SCALE_KEYS.term);
state.uiScale = readScale(scaleStore(), SCALE_KEYS.ui);
export function setTermScale(f) { state.termScale = saveScale(scaleStore(), SCALE_KEYS.term, f); changed(); }
export function setUiScale(f) { state.uiScale = saveScale(scaleStore(), SCALE_KEYS.ui, f); applyUiScale(state.uiScale); changed(); }
// P85: "작업 중만 또렷하게"(lib/overview.js). 이 창(프로필)의 localStorage에 두고 문서 뿌리의 mt-spot 클래스로 그린다
state.spotlight = loadSpot(scaleStore());
applySpot(state.spotlight);
export function setSpotlight(on) { state.spotlight = saveSpot(scaleStore(), on); applySpot(state.spotlight); changed(); }
// P354: 시선 태그(판 가운데 세션을 받는 이로, lib/gaze-pick.js, GazeTag.jsx). 켬·끔은 이 창(프로필)의 localStorage, gazeId는 지금 시선으로 태그된 세션(판 노드 표시)
state.gazeOn = loadGazeOn(scaleStore());
state.gazeId = null;
export function setGazeOn(on) { state.gazeOn = saveGazeOn(scaleStore(), on); changed(); }
export function setGazeId(id) { const v = id || null; if (state.gazeId === v) return; state.gazeId = v; changed(); }

// P268: 합치기 merger(판 쪽 P267). 판 API merger.status를 처음 붙을 때와 merger.updated·merger.answered 때 모아서 다시 읽는다.
//   merger.ask는 카드를 바로 넣는다(읽기를 기다리지 않게). merger를 모르는 옛 판이면 null(설정 칸·카드·선이 없다)
const MERGER_LOAD_MS = 300;
let mergerT = 0, mergerSig = '';
state.merger = null;
state.mergerDismissed = new Set(); // "나중에"로 닫은 카드(워크스페이스|물은 시각). 이 창에만, 다시 켜면 다시 보인다
// P276: merger마다 마지막으로 합친 부모(세션 맵이 열린 일이 없는 merger를 그 head 위에 흐리게 놓는다). 이 기기에 기억한다
const MERGER_LAST_KEY = 'atrium.merger.lastParent';
state.mergerLast = (() => { try { const o = JSON.parse(localStorage.getItem(MERGER_LAST_KEY) || '{}'); return o && typeof o === 'object' ? o : {}; } catch { return {}; } })();
function saveMergerLast(next) {
  if (next === state.mergerLast) return;
  const keep = Object.entries(next).sort((a, b) => (b[1].at || 0) - (a[1].at || 0)).slice(0, 50); // 오래된 것은 버린다
  state.mergerLast = Object.fromEntries(keep);
  try { localStorage.setItem(MERGER_LAST_KEY, JSON.stringify(state.mergerLast)); } catch { /* 기억 못 해도 지금 화면은 된다 */ }
}
export function loadMerger(delay = MERGER_LOAD_MS) {
  if (mergerT) return;
  mergerT = setTimeout(() => {
    mergerT = 0;
    api.call('merger.status').then((r) => {
      const v = mergerViewOf(r);
      const sig = JSON.stringify(v);
      if (sig === mergerSig) return;
      mergerSig = sig;
      state.merger = v;
      saveMergerLast(rememberParents(state.mergerLast, v));
      changed();
    }).catch(() => {});
  }, delay);
}
export function putMergerAsk(card) { state.merger = withAsk(state.merger, card); mergerSig = ''; changed(); }
export function dropMergerAsk(ws) { if (!state.merger) return; state.merger = withoutAsk(state.merger, ws); mergerSig = ''; changed(); }
export function dismissMergerAsk(key) { state.mergerDismissed = new Set(state.mergerDismissed).add(key); changed(); }
api.on('$open', (r) => { if (r && r.phone) return; loadMerger(0); }); // P355: 휴대폰 전용 페이지는 merger를 읽지 않는다(전체 맵은 판 구독으로 다시 붙어 읽는다)
api.on('merger.ask', (card) => { putMergerAsk(card); loadMerger(); });
api.on('merger.problem', (p) => { if (p && p.why) toast(t('merger.problem', { name: p.workspaceName || p.workspace || '?', why: p.why }), 'error'); loadMerger(); }); // P275
api.on('merger.answered', (d) => { if (d && d.workspace) dropMergerAsk(d.workspace); loadMerger(); });
for (const ev of ['merger.updated', 'session.created', 'session.removed']) api.on(ev, () => loadMerger());

// P508: 검증 봇(판 P506). 판 API checker.status를 처음 붙을 때와 checker.updated·세션 생김/닫힘 때 모아서 다시 읽는다(봇 세션 꼬리표).
//   답이 없거나 꼴이 아니면(옛 판) null: 꼬리표·설정 카드가 없다
const CHECKER_LOAD_MS = 300;
let checkerT = 0, checkerSig = 'null';
state.checker = null;
export function loadChecker(delay = CHECKER_LOAD_MS) {
  if (checkerT) return;
  checkerT = setTimeout(() => {
    checkerT = 0;
    const put = (v) => { const sig = JSON.stringify(v); if (sig === checkerSig) return; checkerSig = sig; state.checker = v; changed(); };
    api.call('checker.status').then((r) => put(checkerViewOf(r))).catch(() => put(null));
  }, delay);
}
api.on('$open', (r) => { if (r && r.phone) return; loadChecker(0); }); // 휴대폰 전용 페이지는 읽지 않는다(merger와 같다)
for (const ev of ['checker.updated', 'session.created', 'session.removed']) api.on(ev, () => loadChecker());

// P284: 결정 카드(판 API decision.*). 처음 붙을 때 decision.list로 읽고, decision.changed { cards }로 바꾼다. 옛 판이면 빈 목록
state.decisions = [];
state.decisionHeld = {}; // P286: 세션마다 모아 둔 답 수(그 세션의 열린 카드가 모두 끝나면 판이 한 글로 보낸다)
state.decisionRiding = {}; // P295: 세션마다 다음 글에 실려 갈 답 수(모두 next라 붙잡아 둔 답)
state.decisionRecent = []; // P357: 최근 하루 사이 터미널 글로 닫은 손 카드("터미널에서 답함", 다시 열기)
export function putDecisions(cards, held, riding, recent) { state.decisions = decisionsOf(cards); if (recent !== undefined) state.decisionRecent = Array.isArray(recent) ? recent.filter((d) => d && Number.isInteger(Number(d.id))) : []; if (held !== undefined) state.decisionHeld = heldOf(held); if (riding !== undefined || held !== undefined) state.decisionRiding = heldOf(riding); changed(); }
export const loadDecisions = () => api.call('decision.list').then((r) => putDecisions(r && r.cards, (r && r.held) || {}, (r && r.riding) || {}, (r && r.recent) || [])).catch(() => {});
// P293: 결정 카드도 loadAux가 받는다(가볍게 열림이면 "전부 보기" 뒤에)
api.on('decision.changed', (d) => putDecisions(d && d.cards, d && d.held, d && d.riding, d && d.recent));
export async function reopenDecision(id) { const r = await api.call('decision.reopen', { id }); state.decisionRecent = state.decisionRecent.filter((d) => d.id !== id); changed(); return r; } // P357
export async function flushDecisions(sessionId) { const r = await api.call('decision.flush', { sessionId }); const h = { ...state.decisionHeld }; delete h[sessionId]; state.decisionHeld = h; const g = { ...state.decisionRiding }; delete g[sessionId]; state.decisionRiding = g; changed(); return r; } // P286: 모은 답 지금 보내기
const timingOpt = (timing) => (timing ? { timing } : {}); // P295: 사람이 바꾼 보내는 때(now | next)
export async function answerDecision(id, answer, timing = null) { const r = await api.call('decision.answer', { id, answer, ...timingOpt(timing) }); state.decisions = withoutCard(state.decisions, id); changed(); return r; }
export async function ignoreDecision(id) { const r = await api.call('decision.ignore', { id }); state.decisions = withoutCard(state.decisions, id); changed(); return r; }
// P292: 할 일 했음, 확인 됐다/안 됐다, 미루기, 나중에서 꺼내기
export async function doneDecision(id, timing = null) { const r = await api.call('decision.done', { id, ...timingOpt(timing) }); state.decisions = withoutCard(state.decisions, id); changed(); return r; }
export async function checkDecision(id, ok, note = '', timing = null) { const r = await api.call('decision.check', { id, ok, note, ...timingOpt(timing) }); state.decisions = withoutCard(state.decisions, id); changed(); return r; }
export async function snoozeDecision(id, until) { const r = await api.call('decision.snooze', { id, until }); state.decisions = withDeferred(state.decisions, id, true, until); changed(); return r; }
export async function raiseDecision(id) { const r = await api.call('decision.raise', { id }); state.decisions = withDeferred(state.decisions, id, false); changed(); return r; }

// P306: 목표·마일스톤 레인(판 API plan.*). 처음 붙을 때 plan.list로 읽고 plan.changed로 바꾼다. 옛 판이면 빈 목록
state.plans = new Map(); // planId → 레인(lib/plans.js laneOf)
state.planPanel = null; // 열린 목표 판 { planId, wsKey, x, y }(화면 기준 자리)
export function putLane(raw, { event = false } = {}) { const old = state.plans.get(raw && raw.planId); const l = laneOf(raw, old); if (!l) return; l.logSeq = logSeqOf(old, raw, { event }); /* P505: 이벤트의 changes마다 열린 판이 기록을 한 번 다시 읽는다 */ state.plans = new Map(state.plans); if (l.deletedAt) state.plans.delete(l.planId); else state.plans.set(l.planId, l); changed(); }
// P502: (다시) 붙을 때 읽는다: 같은 rev의 문서는 지금처럼 잇고 일 칸(work·reopened)은 버리며(lib/plans.js reconnectLanes), 열린 목표 판의 레인은 plan.get으로 다시 읽는다(목록 줄에는 일 칸이 없다)
// P505: 열린 목표 판의 레인은 logSeq를 한 번 올린다 → 그 판이 plan.get으로 문서·일 칸·기록을 한 번 다시 읽는다(끊긴 동안 rev 없이 쓰인 줄까지)
export const loadPlans = () => api.call('plan.list', { all: true }).then((r) => { const p = state.planPanel; const m = reconnectLanes((r && r.plans) || [], state.plans, Date.now(), { openId: p ? p.planId : null }); state.plans = m; changed(); }).catch(() => {});
api.on('plan.changed', (ev) => putLane(ev, { event: true }));
api.on('$open', (r) => { if (r && r.phone) return; loadPlans(); }); // P355: 휴대폰 전용 페이지는 목표 레인을 읽지 않는다
// 판의 문서와 바뀜 기록(판을 열 때). → 레인
export async function loadPlanDoc(planId) { const v = await api.call('plan.get', { planId, log: 20 }); putLane(v); return v; }
export async function planOp(planId, ops, via = null) { const r = await api.call('plan.op', { planId, ops: Array.isArray(ops) ? ops : [ops], ...(via ? { via } : {}) }); if (r && r.plan) putLane(r.plan); return r; }
export async function planOwner(planId, session) { const r = await api.call('plan.owner', { planId, session }); if (r && r.plan) putLane(r.plan); return r; }
export async function planStatus(planId, status) { const r = await api.call('plan.status', { planId, status }); if (r && r.plan) putLane(r.plan); return r; }
// P502: 레인의 깨우기 켜고 끄기(판 plan.drive, P501). 답은 레인 보기이거나 { plan }
export async function planDrive(planId, on) { const r = await api.call('plan.drive', { planId, on: !!on }); const v = r && r.plan ? r.plan : r; if (v && v.planId != null) putLane(v); return r; }
// 목표 판 열기(anchor: 누른 요소. 그 아래에 화면 기준으로 뜬다). 같은 레인을 다시 누르면 닫는다
export function openPlanPanel(planId, anchor = null, wsKey = null) {
  if (state.planPanel && state.planPanel.planId === planId && anchor) { state.planPanel = null; changed(); return; }
  let x = 120, y = 90;
  try { if (anchor && anchor.getBoundingClientRect) { const r = anchor.getBoundingClientRect(); x = r.left; y = r.bottom + 6; } } catch {}
  const l = state.plans.get(planId);
  state.planPanel = { planId, wsKey: wsKey || (l && l.wsKey) || null, x, y };
  changed();
}
export function closePlanPanel() { if (!state.planPanel) return; state.planPanel = null; changed(); }
export function pickPlanTab(planId) { if (!state.planPanel) return; state.planPanel = { ...state.planPanel, planId }; changed(); }

// P307: 휴대폰 목표 시트(PhonePlan.jsx). { wsKey, planId | null }: planId가 없으면 레인 목록(레인이 하나면 그 레인).
// 시트가 떠 있는 동안(휴대폰 화면) 목표 판 열기(할 일 시트의 "목표 판" 단추)는 PC 판 대신 이 시트로 간다
state.phonePlan = null;
let phonePlanHosts = 0;
export function phonePlanHost() { phonePlanHosts++; return () => { phonePlanHosts = Math.max(0, phonePlanHosts - 1); if (!phonePlanHosts) closePhonePlan(); }; }
export function openPhonePlan(wsKey, planId = null) { state.phonePlan = { wsKey: wsKey || null, planId: planId ?? null }; changed(); }
export function closePhonePlan() { if (!state.phonePlan) return; state.phonePlan = null; changed(); }
export function openPlanBoard(planId, anchor = null) {
  if (phonePlanHosts > 0) { const l = state.plans.get(planId); openPhonePlan(l ? l.wsKey : null, planId); return; }
  openPlanPanel(planId, anchor);
}
