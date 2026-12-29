// "내 대화" 화면(PC MyTalks.jsx, 휴대폰 MobileTalks.jsx)의 셈. 순수 함수만 둔다(단위 시험 app/test/my-talks-lib.test.mjs).
// 서는 세션은 사람이 고른 ★(sessions.channel)뿐이고, 차례는 판이 가진다(channelPos, backend session-channel.mjs)
import { byChannelPos } from '../../../../backend/src/session-channel.mjs';
import { needsHuman, heldByParent } from './attention.js';
import { activeCards } from './decisions.js';

export const talksOf = (sessions) => [...sessions].filter((s) => s && s.channel).sort(byChannelPos);
// 그 세션이 사람에게 묻는 카드(결정·확인, 미룬 것 뺌) 가운데 가장 오래된 것
export const talkCard = (cards, id) => activeCards(cards).filter((d) => d.sessionId === id && (d.kind === 'decide' || d.kind === 'check')).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0) || a.id - b.id)[0] || null;

// 칸의 상태. PC(판 요약)와 휴대폰(줄, phone.mjs rowOf)이 같이 쓴다 → { k, why?, at }
//   turn(내 차례: ask 터미널 질문·권한 | error 오류 | card 열린 결정·확인 카드) > work > new(안 본 새 답) > sleep > idle, off(끝난 세션)
//   오류도 unseen이라 새 답보다 먼저 본다. 열린 카드는 일하는 중에도 내 차례다: 캔버스의 할 일 표식도 일하는 세션에 그대로 붙는다
//   하위의 질문을 부모가 처리 중(askRoute·held)이면 내 차례가 아니다(attention.js needsHuman과 같다)
const BUSY = new Set(['working', 'starting', 'shell_running']);
export function talkState(s, card = null) {
  if (!s || s.state === 'exited') return { k: 'off', at: (s && s.lastAnswerAt) || null };
  if (needsHuman(s)) return { k: 'turn', why: 'ask', at: s.waitingSince || (s.ask && s.ask.since) || null };
  if (s.state === 'error') return { k: 'turn', why: 'error', at: (s.error && s.error.at) || s.lastActivityAt || null };
  if (card) return { k: 'turn', why: 'card', at: card.createdAt || null };
  if (BUSY.has(s.state) || s.waking || heldByParent(s)) return { k: 'work', at: s.state === 'working' ? (s.turn && s.turn.startedAt) || s.turnAt || null : null };
  if (s.unseen) return { k: 'new', at: s.lastAnswerAt || (s.turn && s.turn.endedAt) || null };
  if (s.state === 'sleeping') return { k: 'sleep', at: s.lastAnswerAt || null };
  return { k: 'idle', at: s.lastAnswerAt || null };
}
// 답이 묻는 말로 끝나 판이 카드를 만들지 보는 중("질문 확인 중", 노랑이 아니다). 내 차례면 이미 물음이 보인다
export const askPending = (s, st) => !!(s && s.askSoon) && st.k !== 'turn' && st.k !== 'work';
// 가장 오래 기다린 내 차례(진한 노랑) → 번호 | -1
export function longestTurn(states) {
  let hit = -1;
  states.forEach((x, i) => { if (x.k === 'turn' && (hit < 0 || (x.at || Infinity) < (states[hit].at || Infinity))) hit = i; });
  return hit;
}

// ---------- 칸 나누기(PC) ----------
export const COL_FEW = 340; // 넷 이하면 칸마다 이만큼만 되어도 모두 연다
export const COL_MANY = 460;
export const FEW = 4;
export const TILE_MIN = 230;
// n: 대화 수, W: 화면 폭 → { per(한 번에 보이는 칸), all(모두 보임), kind(위 칸의 꼴), rows, cols }
export function talkLayout(n, W) {
  if (!n) return { per: 1, all: true, kind: 'big', rows: 1, cols: 1 };
  const fit = Math.max(1, Math.floor(W / (n <= FEW ? COL_FEW : COL_MANY)));
  const per = Math.min(n, fit), all = n <= fit;
  const perRow = Math.max(1, Math.floor(W / TILE_MIN));
  const rows = all ? 1 : Math.ceil(n / perRow), cols = all ? n : Math.ceil(n / rows);
  return { per, all, kind: all ? 'big' : rows > 1 ? 'two' : 'three', rows, cols };
}
export const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
// i번째가 보이도록 가장 조금 민 자리
export const slideTo = (i, at, per, n) => clamp(i < at ? i : i >= at + per ? i - per + 1 : at, 0, Math.max(0, n - per));
// 휠로 밀다 멈춘 자리에서 붙을 칸: 쉬던 자리에서 민 쪽으로(한 눈금만 굴려도 되돌아가지 않는다)
export function snapTo(pos, rested, per, n) {
  const d = pos - rested;
  return clamp(Math.abs(d) < 0.08 ? Math.round(rested) : d > 0 ? Math.ceil(pos - 0.05) : Math.floor(pos + 0.05), 0, Math.max(0, n - per));
}
// 끌다 놓은 자리: 빠르게 놓았으면(px/ms) 그쪽으로
export const flingTo = (pos, v, per, n, min = 0.35) => clamp(v < -min ? Math.ceil(pos) : v > min ? Math.floor(pos) : Math.round(pos), 0, Math.max(0, n - per));
export const glideMs = (dist) => Math.min(520, 240 + 70 * Math.abs(dist));
export const easeOut = (k) => 1 - Math.pow(1 - k, 3);
// i번째 칸이 화면에 나와 있는 몫 → { l, r(가려진 왼쪽·오른쪽 0~1), v(보이는 몫) }
export function coverOf(i, pos, per) {
  const l = clamp(pos - i, 0, 1), r = clamp(i + 1 - pos - per, 0, 1);
  return { l, r, v: Math.max(0, 1 - l - r) };
}
// 대화를 살려 둘 칸: 보이는 칸과 양옆 하나씩
export const isLive = (i, pos, per) => i >= Math.floor(pos + 0.001) - 1 && i <= Math.ceil(pos - 0.001) + per;

// ---------- 차례 바꾸기 ----------
export function moveTo(ids, id, to) {
  const from = ids.indexOf(id);
  if (from < 0) return ids;
  const out = ids.filter((x) => x !== id); out.splice(clamp(to, 0, out.length), 0, id);
  return out.every((x, i) => x === ids[i]) ? ids : out;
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
  const ids = Object.keys(out);
  if (ids.length > DRAFTS_MAX) for (const x of ids.sort((a, b) => out[a].at - out[b].at).slice(0, ids.length - DRAFTS_MAX)) delete out[x];
  return out;
}

// ---------- 휴대폰 ----------
export const stripCols = (n) => (n <= 4 ? Math.max(1, n) : n <= 6 || n === 9 ? 3 : 4); // 아홉은 3×3(넷씩이면 줄 수는 같고 칸만 좁다)
export const EDGE_PX = 24; // 왼쪽 끝에서 시작한 밀기는 iOS의 뒤로 가기 몫
export const SWIPE_V = 0.3;
export const rubber = (v, n) => (v < 0 ? v * 0.3 : v > n - 1 ? n - 1 + (v - n + 1) * 0.3 : v);
// 고정(옛 mt.mobilePins)을 ★로 한 번 옮긴다: 아직 있는 세션 가운데 ★가 아닌 것. ★를 끄지는 않는다
export const pinsToStar = (pins, rows) => (pins || []).filter((id) => { const s = rows.get(id); return s && !s.channel && s.kind !== 'shell'; });
