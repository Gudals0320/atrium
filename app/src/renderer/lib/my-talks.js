// "내 대화" 화면(PC MyTalks.jsx, 휴대폰 MobileTalks.jsx)의 셈. 순수 함수만 둔다(단위 시험 app/test/my-talks-lib.test.mjs).
// 서는 세션은 사람이 고른 ★(sessions.channel)뿐이고, 차례는 늘 사이드바의 차례다(sidebar-tree.js sidebarOrder). ★는 CHANNEL_MAX개까지
import { CHANNEL_MAX, channelCount } from '../../../../backend/src/session-channel.mjs';
import { sidebarOrder } from './sidebar-tree.js';
import { needsHuman, heldByParent } from './attention.js';
import { activeCards } from './decisions.js';
import { bossOf, crewCounts, isFinished } from './finished.js';

export { CHANNEL_MAX, channelCount, bossOf, crewCounts };
// place: { workspaces, groups } → [{ s, group: { id, name } | null }]. 하위 세션의 자리는 ★가 아닌 부모까지 넣고 셈해야 사이드바와 같다
export const talkRows = (sessions, place = {}) => sidebarOrder({ workspaces: place.workspaces, groups: place.groups, sessions: [...sessions].filter(Boolean) }).filter((x) => x.s.channel);
export const talksOf = (sessions, place) => talkRows(sessions, place).map((x) => x.s);
// 그 세션이 사람에게 묻는 카드(결정·확인, 미룬 것 뺌) 가운데 가장 오래된 것
export const talkCard = (cards, id) => activeCards(cards).filter((d) => d.sessionId === id && (d.kind === 'decide' || d.kind === 'check')).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0) || a.id - b.id)[0] || null;

// 칸의 상태. PC(판 요약)와 휴대폰(줄, phone.mjs rowOf)이 같이 쓴다 → { k, why?, at }
//   turn(내 차례: ask 터미널 질문·권한 | error 오류 | card 열린 결정·확인 카드) > work > crew(제 턴은 끝났고 하위가 일하는 중) > limit(한도 대기)·sched(예약 대기) > bg(모두 쉬고 뒤 셸·감시만 돈다. 언제 작업 완료가 먼저인지는 판이 정한다) > done(작업 완료: 끝났고 스스로 이어 가지 않고 사람이 아직 처리하지 않음, finished.js) > sleep > idle, off(끝난 세션)
//   쉬는 ★ 세션이 스스로 이어 갈지는 판이 정해 hold로 싣는다(backend/src/session-hold.mjs). 오류인데 hold가 있으면 한도 대기다. failedAt은 오류로 끝난 뒤 쉬거나 잠든 세션이다. 뒤 일만 남은 세션은 상태가 working이어도 hold·doneAt·rest를 따른다. crew 인자는 ★가 아닌 세션(더하기 목록)만 쓴다. until: 이어 갈 때
//   오류는 작업 완료보다 먼저 본다. 열린 카드는 일하는 중에도 내 차례다: 캔버스의 할 일 표식도 일하는 세션에 그대로 붙는다
//   하위의 질문을 부모가 처리 중(askRoute·held)이면 내 차례가 아니다(attention.js needsHuman과 같다)
const BUSY = new Set(['working', 'starting', 'shell_running']);
export function talkState(s, card = null, crew = 0) {
  if (!s || s.state === 'exited') return { k: 'off', at: (s && s.lastAnswerAt) || null };
  if (needsHuman(s)) return { k: 'turn', why: 'ask', at: s.waitingSince || (s.ask && s.ask.since) || null };
  const h = s.hold || null;
  if ((s.state === 'error' && !h) || s.failedAt) return { k: 'turn', why: 'error', at: (s.error && s.error.at) || s.failedAt || s.lastActivityAt || null };
  if (card) return { k: 'turn', why: 'card', at: card.createdAt || null };
  if ((BUSY.has(s.state) && !(s.state === 'working' && (h || s.doneAt || s.rest))) || s.waking || heldByParent(s)) return { k: 'work', at: s.state === 'working' ? (s.turn && s.turn.startedAt) || s.turnAt || null : null };
  if (h && h.k === 'work') return { k: 'work', why: h.why, at: null };
  const n = h && h.k === 'crew' ? h.n : s.channel ? 0 : crew; if (n > 0) return { k: 'crew', n, at: null };
  if (h && h.k === 'bg') return { ...h, at: null };
  if (h) return { k: h.k, until: h.until || null, at: null };
  if (isFinished(s)) return { k: 'done', at: s.doneAt || s.lastAnswerAt || (s.turn && s.turn.endedAt) || null };
  if (s.state === 'sleeping') return { k: 'sleep', at: s.lastAnswerAt || null };
  return { k: 'idle', at: s.lastAnswerAt || null };
}
// 가장 오래 기다린 내 차례(진한 노랑) → 번호 | -1
export function longestTurn(states) {
  let hit = -1;
  states.forEach((x, i) => { if (x.k === 'turn' && (hit < 0 || (x.at || Infinity) < (states[hit].at || Infinity))) hit = i; });
  return hit;
}

export const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

// ---------- 칸 나누기(PC) ----------
export const PER = 4; // 한 번에 보이는 칸은 넷. 창이 넓어지면 칸이 넓어질 뿐이다
export const PANE_MIN = 270; // 칸이 이보다 좁아질 때만 넷보다 적게 보인다
export const TILE_MIN = 176; // 위 단추가 이만큼(열네 글자 이름과 낱말) 되면 한 줄, 안 되면 고르게 나눈 줄
export const ROW_FEW = 8, TILE_TIGHT = 110; // 한 줄에 여덟까지는 두 줄·세 줄로 버틴다(이름을 줄인다). 단추가 TILE_TIGHT도 안 되면 더 나눈다
// n: 대화 수, W: 화면 폭 → { per(한 번에 보이는 칸 = 올가미의 칸), all(모두 보임, 올가미 없음), rows, cols(위 단추의 줄과 칸) }
// 마지막 줄에도 올가미가 들어가야 하므로 그 줄이 per보다 짧아지는 나누기는 하지 않는다
export function talkLayout(n, W) {
  if (!n) return { per: 1, all: true, rows: 1, cols: 1 };
  const per = clamp(Math.floor(W / PANE_MIN), 1, Math.min(n, PER));
  let rows = 1;
  const tight = () => { const c = Math.ceil(n / rows), w = W / c; return w < TILE_TIGHT || (w < TILE_MIN && (rows === 1 || c > ROW_FEW)); };
  if (per < n) while (tight() && n - rows * Math.ceil(n / (rows + 1)) >= per) rows++;
  return { per, all: per === n, rows, cols: Math.ceil(n / rows) };
}
// 자리(at)는 왼쪽 칸의 번호다. 올가미는 줄을 넘지 않으므로 보이는 칸은 늘 at부터 per개다
export const spot = (i, cols) => ({ x: i % cols, y: Math.floor(i / cols) });
export const rowLen = (y, n, cols) => clamp(n - y * cols, 0, cols);
export const inSlot = (i, at, per) => i >= at && i < at + per;
// 줄 y의 칸 x에서 가장 가까운, 올가미가 설 수 있는 자리
export function slotAt(x, y, per, n, cols) {
  const r = clamp(Math.round(y), 0, Math.max(0, Math.ceil(n / cols) - 1));
  return r * cols + clamp(Math.round(x), 0, Math.max(0, rowLen(r, n, cols) - per));
}
// i번째가 보이도록 가장 조금 민 자리. 다른 줄이면 지금 칸을 지키며 그 줄로
export function slideTo(i, at, per, n, cols = Math.max(1, n)) {
  const a = spot(at, cols), b = spot(i, cols);
  return slotAt(b.x < a.x ? b.x : b.x >= a.x + per ? b.x - per + 1 : a.x, b.y, per, n, cols);
}
// 대화를 살려 둘 칸: 그 자리의 칸과 같은 줄의 양옆 하나씩
export const nearSlot = (i, at, per, cols) => i >= at - 1 && i <= at + per && spot(i, cols).y === spot(at, cols).y;
// 올가미를 끄는 동안의 줄: 손이 다른 줄의 단추로 ROW_DEAD 넘게 들어가야 바뀐다(줄 사이에서 떨리지 않게). py: 위 단추 안에서 손의 높이(줄 수로)
export const ROW_DEAD = 0.12, STEP_MS = 170;
export function rowUnder(py, row, rows, dead = ROW_DEAD) {
  let y = row;
  while (y < rows - 1 && py >= y + 1 + dead) y++;
  while (y > 0 && py < y - dead) y--;
  return y;
}
// 올가미를 끄는 동안 왼쪽 끝이 갈 수 있는 데까지. 짧은 마지막 줄로 옮겨 가는 동안 그만큼 줄어든다
export function dragMax(y, per, n, cols) {
  const end = (r) => Math.max(0, rowLen(r, n, cols) - per), a = Math.floor(y), k = y - a;
  return k > 0 ? end(a) + (end(a + 1) - end(a)) * k : end(a);
}
// 입력칸의 둥근 단추: 일하는 중이고 칸이 비었으면 멈추기, 글이나 녹음이 있으면 보내기
export const sendFace = ({ canStop, text, voice, busy }) => (canStop && !busy && !voice && !String(text || '').trim() ? 'stop' : 'send');
// 휠로 밀다 멈춘 자리에서 붙을 칸: 쉬던 자리에서 민 쪽으로(한 눈금만 굴려도 되돌아가지 않는다)
export function snapTo(pos, rested, per, n) {
  const d = pos - rested;
  return clamp(Math.abs(d) < 0.08 ? Math.round(rested) : d > 0 ? Math.ceil(pos - 0.05) : Math.floor(pos + 0.05), 0, Math.max(0, n - per));
}
// 끌다 놓은 자리: 빠르게 놓았으면(px/ms) 그쪽으로
export const flingTo = (pos, v, per, n, min = 0.35) => clamp(v < -min ? Math.ceil(pos) : v > min ? Math.floor(pos) : Math.round(pos), 0, Math.max(0, n - per));
export const glideMs = (dist) => Math.min(520, 240 + 70 * Math.abs(dist));
export const easeOut = (k) => 1 - Math.pow(1 - k, 3);
// 올가미를 놓은 뒤(와 Shift+휠을 멈춘 뒤) 가까운 자리로 미끄러지는 때와 모양. 반 칸만 가도 눈에 보이게 짧지 않고, 처음이 덜 급하다. 멀리 돌아갈 때(Esc)는 glideMs만큼
export const settleMs = (dist) => Math.max(Math.round(300 + 80 * Math.min(1, Math.abs(dist))), glideMs(dist));
export const settleEase = (k) => 1 - Math.pow(1 - k, 2.4);
// 크게 뜬 세션 이름(올가미와 Shift+휠). 자리에 선 뒤 마우스가 움직일 때까지 온전히 남고, 그 뒤 떠오르며 옅어진다. 사람이 맞춰 볼 값은 모두 여기 있다
export const NAMES_HOLD_MS = 450; // 마우스가 바로 움직여도 적어도 이만큼은 남는다
export const NAMES_MAX_MS = 4000; // 움직이지 않으면 여기까지
export const NAMES_MOVE_PX = 6; // 이만큼 움직여야 움직인 것이다(손 떨림과 놓는 손짓은 아니다)
export const NAMES_OUT_MS = 420; // 옅어지는 때(my-talks.css의 .4s보다 한 프레임쯤 길게)
// Shift+휠: 눈금마다 뛰지 않고 갈 곳을 옮기며 이어서 미끄러진다. 마지막 눈금 뒤 WHEEL_IDLE_MS가 지나면 민 쪽의 가까운 자리로
export const WHEEL_IDLE_MS = 160;
export const WHEEL_PULL = 22; // 끌어당기는 세기(1/초). 크면 빨리 붙는다. 22면 한 칸을 0.4초쯤에
// 튀지 않고 끌려가는 한 걸음(임계 감쇠): 자리 x, 빠르기 v(초마다), 갈 곳 to, 지난 때 dt(초) → [자리, 빠르기]. 갈 곳이 바뀌어도 빠르기가 이어진다
export function pull(x, v, to, dt, w = WHEEL_PULL) {
  const d = x - to, c = (v + w * d) * dt, e = Math.exp(-w * dt), nx = to + (d + c) * e;
  return d * (nx - to) < 0 ? [to, 0] : [nx, (v - w * c) * e];
}
export const wheelStop = (x, dir, end) => clamp(dir > 0 ? Math.ceil(x - 0.05) : Math.floor(x + 0.05), 0, end);
// i번째 칸이 화면에 나와 있는 몫 → { l, r(가려진 왼쪽·오른쪽 0~1), v(보이는 몫) }
export function coverOf(i, pos, per) {
  const l = clamp(pos - i, 0, 1), r = clamp(i + 1 - pos - per, 0, 1);
  return { l, r, v: Math.max(0, 1 - l - r) };
}

// ---------- 쓰던 글(세션마다, 창을 다시 읽어도 남는다. PC와 휴대폰이 저마다 제 기기에) ----------
export const DRAFTS_KEY = 'mt.talkDrafts';
export const DRAFT_KEEP_MS = 7 * 86400_000, DRAFT_MAX = 20_000, DRAFTS_MAX = 40;
export function readDrafts(raw, now = Date.now()) {
  let v = null; try { v = JSON.parse(raw || '{}'); } catch {}
  const out = {};
  if (v && typeof v === 'object' && !Array.isArray(v)) for (const [id, d] of Object.entries(v)) if (d && typeof d.text === 'string' && d.text && now - (Number(d.at) || 0) < DRAFT_KEEP_MS) out[id] = { text: d.text, at: d.at };
  return out;
}
export function putDraft(drafts, id, text, now = Date.now(), max = DRAFT_MAX) {
  const out = { ...drafts };
  if (String(text || '').trim()) out[id] = { text: String(text).slice(0, max), at: now }; else delete out[id];
  const ask = (x) => x.startsWith('ask:'), ids = Object.keys(out).filter((x) => ask(x) === ask(id)); // 질문에 쓰던 답(lib/ask-box.js)과 세션에 쓰던 글은 상한을 따로 센다: 서로 밀어내지 않는다
  if (ids.length > DRAFTS_MAX) for (const x of ids.sort((a, b) => out[a].at - out[b].at).slice(0, ids.length - DRAFTS_MAX)) delete out[x];
  return out;
}

// ---------- 휴대폰 ----------
export const stripCols = (n) => (n <= 4 ? Math.max(1, n) : n <= 6 || n === 9 ? 3 : 4); // 아홉은 3×3(넷씩이면 줄 수는 같고 칸만 좁다)
export const EDGE_PX = 24; // 왼쪽 끝에서 시작한 밀기는 iOS의 뒤로 가기 몫
export const SWIPE_V = 0.3;
export const rubber = (v, n) => (v < 0 ? v * 0.3 : v > n - 1 ? n - 1 + (v - n + 1) * 0.3 : v);
// 고정(옛 mt.mobilePins)을 ★로 한 번 옮긴다: 아직 있는 세션 가운데 ★가 아닌 것, 남은 자리만큼. ★를 끄지는 않는다
export const pinsToStar = (pins, rows) => (pins || []).filter((id) => { const s = rows.get(id); return s && !s.channel && s.kind !== 'shell'; }).slice(0, Math.max(0, CHANNEL_MAX - channelCount(rows.values())));
