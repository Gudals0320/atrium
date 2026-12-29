// P353: 휴대폰 전용 간소 페이지(MobileApp.jsx)의 순수 함수(단위 시험 app/test/p353-lib.test.mjs).
// - 줄 모음: phone.subscribe의 답(모두 또는 차이), phone.row·phone.gone 이벤트를 Map(sessionId → 줄)에 넣는다
// - 홈: 응답 필요(오래 기다린 순), 작업 중·작업 완료 수, 작업 완료 목록. ★ 세션의 작업 완료는 내 대화와 같은 규칙이다(finished.js: 보기만 해서는 꺼지지 않는다)
// - 세션 목록: 찾기, 워크스페이스 묶음(살아 있는 세션 먼저, 잠든 세션은 접어 둔다. 작업 완료인 잠든 ★ 세션은 접지 않는다)
// - 맵: 세션 관계를 들여쓰기 나무로(부모가 다른 워크스페이스에 있으면 그 워크스페이스에서는 뿌리)
// - 빠른 키: 백엔드 session.keys의 허용 키(keys.mjs KEY_NAMES)만
// - P355: 세션 화면의 키 줄(늘 보이는 한 줄 + 펼치는 두 줄), 화면 높이(pageBox)
// - P358: 세션 화면은 터미널만. 응답(기다리는 요청·할 일 카드)은 오른쪽 아래 작은 단추(overlayButton) → 겹친 카드 넘기기(overlayPages)
import { needsYou, isBusy, toneOf as baseTone, lastLineOf, screenBox, kbOpenOf, TALL_GAP_MAX } from './phone.js';
import { heldByParent, needsHuman } from './attention.js'; // P384: 부모가 처리 중인 하위 질문
import { crewCounts, isFinished } from './finished.js';
export { heldByParent };

// P355: 키 줄. 늘 보이는 한 줄(KEY_MAIN, 앞에 펼침 단추)과 펼치면 보이는 두 줄(KEY_MORE). 모두 session.keys 이름으로 보낸다
// (판이 패널 바이트로 바꾼다. 터미널을 붙이지 않은 답 보기에서도 된다). 숫자는 응답 필요일 때 노랗게
export const KEY_MAIN = ['esc', 'enter', 'up', 'down', '1', '2', '3'];
export const KEY_MORE = ['ctrl+c', 'tab', 'shift+tab', 'left', 'right', '4', 'backspace', 'y', 'n', 'slash', 'ctrl+o', 'space'];
export const MOBILE_KEYS = [...KEY_MAIN, ...KEY_MORE];
export const KEY_GLYPH = { esc: 'Esc', enter: '⏎', up: '↑', down: '↓', left: '←', right: '→', 'ctrl+c': 'Ctrl C', 'ctrl+o': 'Ctrl O', tab: 'Tab', 'shift+tab': '⇧Tab', backspace: '⌫', slash: '/', space: 'Space' };
export const KEY_WIDE = { backspace: 2, space: 2 }; // 여러 칸을 쓰는 키
export const keyId = (k) => String(k).replace(/\+/g, '_'); // 사전 열쇠(mobile.key_ctrl_c)
export const isNumKey = (k) => /^[0-9]$/.test(k);
export const KEYS_OPEN_KEY = 'mt.mobileKeysOpen'; // 키 줄을 펼쳐 둘까(이 기기)
// 터미널을 붙일 수 있는 세션(잠들었거나 끝났으면 터미널 대신 깨우기·끝남 안내)
export const isLive = (s) => !!s && s.state !== 'sleeping' && s.state !== 'exited';

// P358: 오른쪽 아래 작은 단추. 기다리는 요청(권한·질문)이 있으면 노란 "응답 필요", 할 일 카드만 있으면 하늘색 "할 일 n", 둘 다 없으면 없음
export function overlayButton({ need = false, todos = 0 } = {}) {
  const n = Math.max(0, todos | 0);
  if (need) return { kind: 'need', n: n + 1 };
  if (n > 0) return { kind: 'todo', n };
  return null;
}
// 겹친 카드의 차례: 기다리는 요청이 맨 앞, 그 뒤 할 일 카드(받은 차례). 넘기기(‹ i/n ›)의 쪽 수
export function overlayPages({ need = false, todos = [] } = {}) {
  return [...(need ? [{ kind: 'ask', key: 'ask' }] : []), ...(todos || []).map((d) => ({ kind: 'todo', key: 'todo-' + d.id, d }))];
}
// 지금 쪽 번호를 쪽 수 안으로(카드가 줄면 앞으로)
export const clampPage = (i, n) => (n > 0 ? Math.min(Math.max(0, i | 0), n - 1) : 0);
// 겹친 카드 높이 상한: 터미널 칸 높이의 절반(넘으면 카드 안에서 스크롤)
export const OVERLAY_MAX_FRAC = 0.5;
export const overlayMaxPx = (areaH) => Math.max(120, Math.floor((areaH || 0) * OVERLAY_MAX_FRAC));
export function readFlag(st, key) { try { return !!st && st.getItem(key) === '1'; } catch { return false; } }

// P355: 페이지 높이. screenBox(P83: 홈 화면 앱이 창 높이를 짧게 주면 화면 높이)에 더해, 보이는 높이(분수 px, dpr 3)는
// 반올림하지 않고 내린다(올리면 아래 끝이 보이는 영역 밖으로 0.5px까지 밀린다). 보이는 높이가 창 높이보다 크면 창 높이를 쓴다
// P358: 홈 화면 앱(standalone)은 브라우저 막대가 없다. 키보드가 닫혀 있으면(이 방향에서 본 가장 큰 높이 tallest로 판단, kbOpenOf)
//   창·보이는 높이·보이는 위치(offsetTop)가 어떻게 오든 화면 높이를 쓴다. 실기기(iPhone 15 홈 화면 앱)는 창 852, 문서 793을 주고
//   키보드를 닫은 뒤에는 보이는 위치가 0이 아닌 채 남거나 창이 793으로 줄어 P355 규칙이 화면 높이를 놓쳤다.
//   보이는 위치(offsetTop)가 남아 있으면 그만큼 내려 그린다(top). 페이지는 그 스크롤을 0으로 되돌린다(MobileApp.jsx fit)
export function pageBox({ vv, innerHeight, innerWidth, screenW, screenH, standalone = false, tallest = 0 }) {
  if (standalone && screenW > 0 && screenH > 0) {
    const vh = vv && vv.height > 0 ? vv.height : innerHeight || 0;
    const full = Math.round((innerHeight || 0) >= (innerWidth || 0) ? Math.max(screenW, screenH) : Math.min(screenW, screenH));
    const kb = kbOpenOf({ vvHeight: vh, innerHeight, tallest: Math.max(tallest || 0, full) });
    const short = full - Math.min(Math.floor(vh), Math.round(innerHeight || vh));
    if (!kb && short >= 0 && short <= TALL_GAP_MAX) return { height: full, top: Math.max(0, Math.round((vv && vv.offsetTop) || 0)), ...(short > 0 ? { tall: short } : {}), full: true };
    if (kb) return { height: Math.max(0, Math.floor(vh)), top: Math.max(0, Math.round((vv && vv.offsetTop) || 0)), kb: true };
  }
  const b = screenBox({ vv, innerHeight, innerWidth, screenW, screenH, standalone });
  if (b.tall) return b;
  const raw = vv && vv.height > 0 ? Math.min(vv.height, innerHeight > 0 ? innerHeight : vv.height) : innerHeight || 0;
  return { height: Math.max(0, Math.floor(raw)), top: b.top };
}
export const PINS_KEY = 'mt.mobilePins'; // 옛 "위에 고정": 한 번 ★로 옮기고 지운다(MobileApp.jsx)
export const TAB_KEY = 'mt.mobileTab';
// 감사 창 01·원격 P1: 페이지를 잃은 다음의 가벼운 부팅(crash-watch bootState().lite)에는 세션 화면(터미널)을 저절로 되살리지 않는다(알림을 눌러 연 ?open=은 사람이 고른 것이라 그대로 연다).
// 저장한 탭이 없어진 맵이면 내 대화, 모르는 이름이면 홈
export const startTab = (saved) => (saved === 'map' ? 'talks' : ['home', 'sessions', 'talks'].includes(saved) ? saved : 'home');
export const restoreOpen = (hist, boot) => (boot && boot.lite ? null : (hist && hist.mtMobile) || null);
export const OPEN_GROUPS_KEY = 'mt.mobileGroups';
export const TREE_LIMIT = 12; // 워크스페이스 나무에서 접기 전에 보이는 줄
export { needsYou, isBusy, crewCounts };

// 줄 모음에 phone.subscribe 답을 넣는다 → { rows, rev, boot }
export function applySync(prev, r) {
  const rows = r.full || !prev ? new Map() : new Map(prev.rows);
  for (const row of r.rows || []) rows.set(row.sessionId, row);
  if (!r.full) for (const id of r.gone || []) rows.delete(id);
  return { rows, rev: r.rev, boot: r.boot };
}
// 이벤트 하나(phone.row {rev, row}, phone.gone {rev, sessionId}). 옛 rev(이미 받은 것)는 버린다
export function applyRow(prev, ev) {
  if (!ev || !ev.row || (prev.rev != null && ev.rev <= prev.rev)) return prev;
  const rows = new Map(prev.rows);
  rows.set(ev.row.sessionId, ev.row);
  return { ...prev, rows, rev: Math.max(prev.rev || 0, ev.rev) };
}
export function applyGone(prev, ev) {
  if (!ev || !prev.rows.has(ev.sessionId)) return { ...prev, rev: Math.max(prev.rev || 0, (ev && ev.rev) || 0) };
  const rows = new Map(prev.rows); rows.delete(ev.sessionId);
  return { ...prev, rows, rev: Math.max(prev.rev || 0, ev.rev || 0) };
}

const asleep = (s) => s.state === 'sleeping' || s.state === 'exited';
// 작업 완료. ★ 세션은 finished.js(절전 중이어도 남는다), 아니면 안 본 턴이 있는 쉬는 세션. crew: 일하는 하위 수(crewCounts)
export const isDone = (s, crew = 0) => !!s && (s.channel ? isFinished(s, crew) : !!s.unseen && s.state === 'ready');
// ★ 세션의 점 색과 얼굴 등급(session-face.js faceTier)은 안 본 턴이 아니라 작업 완료를 따른다
export const toneOf = (s, crew = 0) => { const k = baseTone(s); return !s || !s.channel ? k : isDone(s, crew) ? 'review' : k === 'review' ? 'ready' : k; };
export const tierNow = (tier, s, crew = 0) => (!s.channel ? tier : isDone(s, crew) ? 'review' : tier === 'review' ? 'rest' : tier);
const waitAt = (s) => s.waitingSince || (s.ask && s.ask.since) || s.lastActivityAt || s.createdAt || 0;
const byName = (a, b) => String(a.name).localeCompare(String(b.name));
const byStart = (a, b) => (a.createdAt || 0) - (b.createdAt || 0) || byName(a, b);
const byRecent = (a, b) => (b.lastActivityAt || 0) - (a.lastActivityAt || 0) || byName(a, b);

// 홈: 응답 필요·작업 중·작업 완료. crew: 세션 → 일하는 하위 수
export function homeOf(rows) {
  const all = [...rows.values()], crew = crewCounts(all);
  const needs = all.filter(needsYou).sort((a, b) => (heldByParent(a) - heldByParent(b)) || waitAt(a) - waitAt(b) || byName(a, b)); // P384: 부모가 처리 중인 하위 질문은 묶음 끝에 흐리게
  const working = all.filter((s) => !needsYou(s) && isBusy(s)).sort(byStart);
  const done = all.filter((s) => FILTERS.done(s, crew.get(s.sessionId))).sort(byRecent);
  return { needs, working, done, crew, counts: { need: needs.filter((s) => !heldByParent(s)).length, work: working.length, done: done.length } }; // P384: 수에서는 뺀다
}

// 찾기: 이름·워크스페이스 이름·마지막 한 줄(대소문자 무시)
export function matches(s, q, wsName = () => '') {
  const t = String(q || '').trim().toLowerCase();
  if (!t) return true;
  return [s.name, wsName(s.workspaceKey), s.line && s.line.text, s.model].some((x) => String(x || '').toLowerCase().includes(t));
}
export const FILTERS = { need: needsYou, work: (s) => !needsYou(s) && isBusy(s), done: (s, crew) => !needsYou(s) && isDone(s, crew) };

// 세션 목록 → { groups: [{ key, name, live, sleeping, total }], total, crew }. 워크스페이스는 판 순서, 모르는 키는 그 뒤, 키가 없는 것은 맨 끝
export function listOf(rows, workspaces = [], { query = '', filter = null } = {}) {
  const names = new Map(workspaces.map((w) => [w.key, w.name]));
  const wsName = (k) => names.get(k) || (k ? String(k).split('/').filter(Boolean).slice(-1)[0] : '');
  const f = filter && FILTERS[filter];
  const crew = crewCounts(rows.values()), done = (s) => isDone(s, crew.get(s.sessionId)), folded = (s) => asleep(s) && !done(s);
  const all = [...rows.values()].filter((s) => matches(s, query, wsName) && (!f || f(s, crew.get(s.sessionId))));
  const order = new Map(workspaces.map((w, i) => [w.key, i]));
  const by = new Map();
  for (const s of all) { const k = s.workspaceKey || null; if (!by.has(k)) by.set(k, []); by.get(k).push(s); }
  const rank = (s) => (needsYou(s) ? 0 : isBusy(s) ? 1 : done(s) ? 2 : 3);
  const groups = [...by.entries()].map(([key, list]) => {
    const live = list.filter((s) => !folded(s)).sort((a, b) => rank(a) - rank(b) || byStart(a, b));
    const sleeping = list.filter(folded).sort(byRecent);
    return { key, name: key ? wsName(key) : null, live, sleeping, total: list.length, need: list.filter(needsHuman).length }; // P384
  }).sort((a, b) => (a.key == null) - (b.key == null) || (order.get(a.key) ?? 1e9) - (order.get(b.key) ?? 1e9) || String(a.name).localeCompare(String(b.name)));
  return { groups, total: all.length, crew };
}

export function readList(storage, key) { try { const v = JSON.parse(storage.getItem(key) || '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []; } catch { return []; } }

// 맵: 워크스페이스마다 깊이 우선 나무 → [{ key, name, items: [{ s, depth, guides }] }]
// guides: 깊이만큼의 칸. 'line'(위 갈래가 아래로 이어짐), 'blank', 마지막 칸은 'elbow'(형제가 더 있음) 또는 'elbow end'
export function treeOf(rows, workspaces = []) {
  const names = new Map(workspaces.map((w) => [w.key, w.name]));
  const order = new Map(workspaces.map((w, i) => [w.key, i]));
  const all = [...rows.values()];
  const by = new Map();
  for (const s of all) { const k = s.workspaceKey || null; if (!by.has(k)) by.set(k, []); by.get(k).push(s); }
  const out = [];
  for (const [key, list] of by) {
    const ids = new Set(list.map((s) => s.sessionId));
    const kids = new Map();
    const roots = [];
    for (const s of list) {
      const p = s.parentSessionId && s.parentSessionId !== s.sessionId && ids.has(s.parentSessionId) ? s.parentSessionId : null;
      if (p) { if (!kids.has(p)) kids.set(p, []); kids.get(p).push(s); } else roots.push(s);
    }
    const items = [];
    const seen = new Set();
    const walk = (s, depth, trail) => {
      if (seen.has(s.sessionId)) return; seen.add(s.sessionId);
      items.push({ s, depth, guides: trail });
      const ch = (kids.get(s.sessionId) || []).sort(byStart);
      ch.forEach((c, i) => { const last = i === ch.length - 1; walk(c, depth + 1, [...trail.map((g) => (g === 'elbow' ? 'line' : g === 'elbow end' ? 'blank' : g)), last ? 'elbow end' : 'elbow']); });
    };
    // 살아 있는 뿌리 먼저, 잠든 뿌리는 뒤로(나무 안의 차례는 띄운 순)
    roots.sort((a, b) => (asleep(a) ? 1 : 0) - (asleep(b) ? 1 : 0) || byStart(a, b)).forEach((r) => walk(r, 0, []));
    for (const s of list) if (!seen.has(s.sessionId)) walk(s, 0, []); // 고리(부모가 서로)는 뿌리로
    out.push({ key, name: key ? names.get(key) || String(key).split('/').filter(Boolean).slice(-1)[0] : null, items, need: list.filter(needsHuman).length }); // P384
  }
  return out.sort((a, b) => (a.key == null) - (b.key == null) || (order.get(a.key) ?? 1e9) - (order.get(b.key) ?? 1e9));
}

// 줄에 실린 요청의 지문. 보기 글은 요청보다 늦게(판이 화면에서 읽은 뒤) 오고, 화면에서 읽은 요청에는 toolUseId가 없어 모두 견준다
export const askSig = (a) => (a ? JSON.stringify([a.kind || null, a.toolUseId || null, a.since || null, a.question || null, (a.choices || []).map((c) => [c.n, c.label])]) : '');
// 세션 화면이 보일 요청: 받아 둔 온 글(detail)이 지금 줄의 요청과 같은 것일 때만 쓰고, 아니면 줄의 짧은 글. 앞 요청의 글 밑에서 다음 요청에 답하지 않게
export function askNow(s, detail) {
  const full = (detail && detail.ask) || null, row = (s && s.ask) || null;
  if (!row) return full;
  return full && askSig(detail.row && detail.row.ask) === askSig(row) ? full : row;
}

// 세션 화면을 다시 받을까(줄이 바뀐 것 가운데 화면에 보이는 것)
export function detailStale(prev, next) {
  if (!prev || !next) return !!next;
  return prev.state !== next.state || prev.lastAnswerAt !== next.lastAnswerAt || prev.lastActivityAt !== next.lastActivityAt
    || askSig(prev.ask) !== askSig(next.ask);
}

// 기록 더 보기: 앞에 붙인다(같은 seq는 한 번)
export function mergeHistory(cur, items) {
  const seen = new Set((cur || []).map((x) => x.seq));
  return [...(items || []).filter((x) => !seen.has(x.seq)), ...(cur || [])];
}

// 번호 단추: 요청의 보기(choices)가 있으면 그 번호와 온 글, 질문 하나의 보기(questions)를 알면 차례대로, 모르면 1·2·3
// 글은 줄이지 않는다(단추 안에서 줄을 바꾼다). 전에는 14자로 줄이고 온 글을 title에만 두어 "항상 허용"이 무엇을 허용하는지 휴대폰에서 읽을 수 없었다
export function choiceButtons(ask) {
  const ch = ask && Array.isArray(ask.choices) && ask.choices.length ? ask.choices : null;
  const q = ask && Array.isArray(ask.questions) && ask.questions.length === 1 ? ask.questions[0].options || [] : [];
  if (!ch) return q.length ? q.slice(0, 9).map((label, i) => ({ key: String(i + 1), label: String(label) })) : ['1', '2', '3'].map((k) => ({ key: k, label: '' }));
  return ch.filter((c) => /^[1-9]$/.test(String(c.n))).map((c) => ({ key: String(c.n), label: String(c.label || '').trim() }));
}
// 홈 카드가 가진 글이 줄여졌거나(판이 …를 붙인다) 더 있을 수 있나(질문의 보기, 계획). 그러면 "전체 보기"를 보인다
export function askClipped(s) {
  const a = s && s.ask; if (!a) return false;
  if (a.kind === 'question' || a.kind === 'plan') return true;
  return [a.question, s.line && s.line.text, ...(a.choices || []).map((c) => c.label)].some((x) => /…$/.test(String(x || '')));
}

// 휴대폰 글자 크기(옛 휴대폰 화면 mt.phoneTermScale, 기본 0.8) → 페이지 배율(0.75~1.5)
export const uiFactor = (scale, base = 0.8) => Math.min(1.5, Math.max(0.75, Math.round((Number(scale) || base) / base * 100) / 100));

export { lastLineOf };

// P358: 배치 값을 남길 화면 이름(화면마다 한 번: 홈 탭·세션 목록·맵·세션 화면·키보드 열림)
export const LAY_SCREENS = ['home', 'sessions', 'talks', 'session', 'kb'];
export function layScreen({ view, kb = false } = {}) {
  if (kb) return 'kb';
  return LAY_SCREENS.includes(view) ? view : null;
}

// P402: 휴대폰 세션 화면 입력칸의 최대 높이 = 세션 칸에서 남은 높이. 낮은 화면(가로 + 키 줄 펼침 등)에서 입력칸이 자라 입력 줄이 화면 아래로 밀리지 않게 한다.
//   page: 세션 칸 높이, others: 터미널 칸을 뺀 나머지 칸(머리줄·예약·대기 글·키 줄·입력 줄)의 높이 합, floor: 터미널 칸 최소 높이(쉼 80, 녹음 중 56),
//   ta: 입력칸 지금 높이(입력 줄 안에 든 높이라 되돌려 더한다). 넘는 글은 입력칸 안에서 스크롤한다(132px을 넘을 때와 같다).
//   남은 높이가 한 줄보다 작아도 한 줄(min)은 남긴다(그때는 잘림을 받아들인다: 가로 + 화면 키보드처럼 머리줄·키 줄·터미널 최소만으로 화면을 넘는 경우)
export const TA_MAX = 132, TA_MIN = 42;
export function taRoom({ page, others, floor, ta, max = TA_MAX, min = TA_MIN }) {
  const room = Math.floor((Number(page) || 0) - (Number(others) || 0) - (Number(floor) || 0) + (Number(ta) || 0));
  return Math.max(min, Math.min(max, room));
}
// 고른 사진 줄의 자리: 입력칸을 한 줄로 줄여도 터미널 최소 높이가 남으면 입력 줄 위 한 줄('row'), 아니면 입력 줄 안('inline').
//   base: 사진 줄을 뺀 나머지 칸의 높이 합(taRoom의 others와 같은 셈). 사진 줄이 지금 어디 있든 같은 값이라 두 꼴 사이를 오가지 않는다
export const TRAY_ROW = 66;
export const trayMode = ({ page, base, floor, ta, min = TA_MIN }) => ((Number(page) || 0) - (Number(base) || 0) - (Number(floor) || 0) + Math.max(0, (Number(ta) || 0) - min) >= TRAY_ROW ? 'row' : 'inline');
