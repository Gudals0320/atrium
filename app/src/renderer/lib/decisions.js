// P284: 결정 카드의 창 쪽 셈(판 쪽 backend/src/decisions.mjs, API decision.list | decision.answer | decision.ignore, 이벤트 decision.changed { cards }).
// 카드: { id, sessionId, name, workspaceKey, question, options: [], why, createdAt }. 목록은 오래 기다린 것 먼저.
// P292: 사용자 몫. 카드에 kind(decide | do | check | later), cmds(복사할 명령), tell, later(날짜·조건 글), wakeAt, cond, deferred(나중 줄)가 더해졌다.

// 판이 준 열린 카드(틀린 줄은 버린다) → 오래 기다린 것 먼저
export function decisionsOf(cards) {
  if (!Array.isArray(cards)) return [];
  return cards.filter((d) => d && Number.isInteger(Number(d.id)) && d.sessionId && typeof d.question === 'string')
    .map((d) => ({ ...d, id: Number(d.id), options: Array.isArray(d.options) ? d.options.map(String) : [], auto: !!d.auto, kind: KINDS.includes(d.kind) ? d.kind : 'decide', cmds: Array.isArray(d.cmds) ? d.cmds.map(String) : [], tell: !!d.tell, later: d.later || null, wakeAt: Number(d.wakeAt) || null, cond: d.cond || null, deferred: !!d.deferred, timing: TIMINGS.includes(d.timing) ? d.timing : null, goes: d.goes === 'now' || d.goes === 'turn' ? d.goes : null, ringAt: Number(d.ringAt) || null })) // P292. P295: timing. card-replies: goes
    .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0) || a.id - b.id);
}
// P286: 세션마다 모아 둔 답 수(판의 held { sessionId: n }) → 0보다 큰 것만
export function heldOf(held) {
  const out = {};
  if (!held || typeof held !== 'object') return out;
  for (const [k, v] of Object.entries(held)) { const n = Number(v); if (k && Number.isInteger(n) && n > 0) out[k] = n; }
  return out;
}
// P286: 목록에서 세션마다 첫 카드의 ID(모은 답 줄을 그 카드 위에 한 번 보인다)
export function firstCardIds(cards) {
  const seen = new Set(); const out = new Set();
  for (const d of cards || []) if (!seen.has(d.sessionId)) { seen.add(d.sessionId); out.add(d.id); }
  return out;
}
// P286: 한 세션의 카드가 모두 자동 카드인가(표식을 자동으로 보인다)
export const allAuto = (cards, sessionId) => { const mine = (cards || []).filter((d) => d.sessionId === sessionId); return mine.length > 0 && mine.every((d) => d.auto); };
// 세션마다 열린 카드 수
export function countBySession(cards) {
  const m = new Map();
  for (const d of cards || []) m.set(d.sessionId, (m.get(d.sessionId) || 0) + 1);
  return m;
}
// 한 줄 답 칸의 글이 보낼 만한가(빈 글은 아니다)
export const answerReady = (text) => typeof text === 'string' && text.trim().length > 0;
// 카드 하나를 목록에서 뺀다(답·무시 직후, 이벤트를 기다리지 않고 바로 지운다)
export const withoutCard = (cards, id) => (cards || []).filter((d) => d.id !== id);

// ---------- P292: 사용자 몫 ----------
export const KINDS = ['decide', 'do', 'check', 'later', 'guard']; // P341: guard = 판이 만든 폭주 카드(Guard.jsx GuardBody)
// P357: 종류 꼬리표의 사전 열쇠 하나(PC 할 일 목록·세션 맵 미니 창·휴대폰 카드가 같은 말: 결정·실행·확인·나중에·폭주)
// 할 일 카드 합치기(2026-12-10 사람: "결정·확인·실행 세 종류를 그냥 하나로"): 결정·실행·확인은 보이는 꼬리표 하나(결정)다. 나중에·폭주는 그대로
export const MERGED_KINDS = ['decide', 'do', 'check'];
// 보이는 종류(색·가장자리 클래스 k-*). 저장 kind는 data-kind에 그대로 둔다
export const kindClass = (k) => (MERGED_KINDS.includes(k) ? 'decide' : k);
export const kindWord = (k) => `userTasks.kind.${MERGED_KINDS.includes(k) ? 'decide' : KINDS.includes(k) ? k : 'decide'}`;
// P357: 알림을 눌러 갈 카드가 지금 어디 있나 → 'active'(지금 목록) | 'later'(나중 묶음) | 'gone'(이미 답했거나 닫힘)
export function cardPlace(cards, id) { const d = (cards || []).find((x) => Number(x.id) === Number(id)); return !d ? 'gone' : d.deferred ? 'later' : 'active'; }
// 지금 목록(나중 줄이 아닌 카드)과 나중 줄(때가 이른 것 먼저, 조건 글은 끝)
export const activeCards = (cards) => (cards || []).filter((d) => !d.deferred);
export function laterCards(cards) {
  return (cards || []).filter((d) => d.deferred).sort((a, b) => (a.wakeAt || Infinity) - (b.wakeAt || Infinity) || a.id - b.id);
}
// 카드의 단추 모양: decide(보기·답), do(했음: do와 띄워진 later), check(됐다·안 됐다)
export const actionOf = (d) => (d.kind === 'check' ? 'check' : d.kind === 'decide' ? 'decide' : 'do');
// 할 일 카드 합치기: 추천 보기 꼬리(" (권장)"·" (recommended)"·"(추천)", 판의 할 일 정리 봇·규칙이 붙인다) → { text, rec }. 창은 꼬리 대신 작은 "추천" 표식을 보인다
const REC_TAIL = /\s*[(（]\s*(?:\uAD8C\uC7A5|\uCD94\uCC9C|recommended|suggested)\s*[)）]\s*$/i; // 권장·추천(한글 고정 글 장부에 늘지 않게 \u로 적음)
export function recSplit(o) { const s = String(o ?? ''); const m = s.match(REC_TAIL); return m && m.index > 0 ? { text: s.slice(0, m.index), rec: true } : { text: s, rec: false }; }
// 할 일 카드 합치기: 한 카드 몸통의 보기 단추들. 어느 것도 앞세우지 않는다(primary 없음). 자유 답 칸은 카드마다 늘 따로 있다(decision.answer)
//   결정: 카드 보기(답) · 확인: 됐다·안 됐다(decision.check) · 실행과 띄워진 나중에: 했음(decision.done, --tell이 아니면 기록만)
//   → [{ key, act: 'answer'|'ok'|'fail'|'did', value, text, rec }] (text = 보일 글, 사전 열쇠가 필요한 것은 text가 null이고 부른 쪽이 act로 고른다)
export function choicesOf(d) {
  if (!d) return [];
  const a = actionOf(d);
  if (a === 'check') return [{ key: 'ok', act: 'ok', value: null, text: null, rec: false }, { key: 'fail', act: 'fail', value: null, text: null, rec: false }];
  if (a === 'do') return [{ key: 'did', act: 'did', value: null, text: null, rec: false }];
  return (d.options || []).map((o) => { const r = recSplit(o); return { key: 'o:' + o, act: 'answer', value: o, text: r.text, rec: r.rec }; });
}
// 휴대폰 할 일 카드의 끝 동작(PC Decisions.jsx와 같은 짝): 지금 카드는 미루기·무시(AnswerBody·LaneBody), 나중 카드는 꺼내기·무시(LaterRow).
//   어느 종류(결정·실행·확인·나중에·폭주·PC·레인)든 무시가 있다(2026-12-13 사람: "휴대폰 할 일에 무시가 없다, 컴퓨터랑 통일"). 폭주·PC 카드는 휴대폰에 자원 단추가 없어 미루기·무시로 치운다
export const cardActs = (d, { later = false } = {}) => (!d ? [] : later ? ['raise', 'ignore'] : ['snooze', 'ignore']);
// 미루기 때: 한 시간 뒤, 내일 아침 9시(이 기기 시간대)
export function snoozeTimes(now = Date.now()) {
  const m = new Date(now); m.setDate(m.getDate() + 1); m.setHours(9, 0, 0, 0);
  return { hour: now + 3600 * 1000, morning: m.getTime() };
}
// 날짜 고르기 칸(datetime-local "YYYY-MM-DDTHH:MM") → ms(지금보다 뒤가 아니면 null)
export function pickedTime(value, now = Date.now()) {
  const m = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  if (!m) return null;
  const t = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5])).getTime();
  return Number.isFinite(t) && t > now ? t : null;
}
// datetime-local 칸의 기본값(지금부터 한 시간 뒤, 분은 0)
export function pickDefault(now = Date.now()) {
  const d = new Date(now + 3600 * 1000); d.setMinutes(0, 0, 0);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
// 나중 줄의 때 글: "11/21 15:00"(올해가 아니면 연도 붙임)
export function whenText(at, now = Date.now()) {
  if (!at) return '';
  const d = new Date(at); const n = new Date(now); const p = (x) => String(x).padStart(2, '0');
  return `${d.getFullYear() !== n.getFullYear() ? d.getFullYear() + '/' : ''}${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
// 확인 메모 칸이 보낼 만한가(빈 메모도 된다, 길이만 본다)
export const noteOk = (text) => typeof text === 'string' && text.trim().length <= 300;
// 카드 하나를 나중 줄로(미루기 직후) / 지금 목록으로(꺼내기 직후)
export const withDeferred = (cards, id, on, wakeAt = null) => (cards || []).map((d) => (d.id === id ? { ...d, deferred: on, wakeAt: on ? wakeAt : null, cond: on ? d.cond : null } : d));

// ---------- P295: 보내는 때(답 실어 보내기) ----------
export const TIMINGS = ['now', 'next'];
// 답하면 세션에 무언가 가는 카드인가(결정·확인·--tell 할 일). 보내는 때 표시는 이 카드에만 단다
export const sendsAnswer = (d) => !!d && (d.kind === 'decide' || d.kind === 'check' || !!d.tell);
// 지금 보일 보내는 때: 사람이 바꾼 값 → 판이 정한 값(카드의 timing) → now
export const timingOf = (d, picked = null) => (TIMINGS.includes(picked) ? picked : d && TIMINGS.includes(d.timing) ? d.timing : 'now');
// card-replies: 카드에 보일 "답이 언제 가나" → now(세션이 쉰다: 곧) | turn(일하는 중: 이번 턴 뒤) | next(사람이 "다음 메시지와"를 골랐다). goes는 판이 카드에 싣는다(옛 판이면 timing으로)
export const goesOf = (d, picked = null) => (picked === 'next' ? 'next' : picked === 'now' ? (d && d.goes) || 'now' : (d && d.goes) || timingOf(d));
// 누르면 "다음 메시지와" ↔ 판에 맡김(null: 쉬면 곧, 일하면 이번 턴 뒤). 옛 판의 next 카드는 now로 바꾼다
export const flipTiming = (d, picked = null) => (goesOf(d, picked) !== 'next' ? 'next' : d && d.goes ? null : 'now');
// 붙잡힌 답이 언제 가나(판의 heldCards when): soon(곧) | turn(이번 턴 뒤) | next(다음 메시지와) | null(모름)
export const WHENS = ['soon', 'turn', 'next'];
// 붙잡힌 답 줄의 머리 글과 설명의 사전 열쇠
export const heldLine = (when) => ({ soon: ['riding.soonLine', 'riding.soonTitle'], turn: ['riding.turnLine', 'riding.turnLineTitle'], next: ['riding.line', 'riding.lineTitle'] })[when] || ['p439.waitingN', 'riding.lineTitle'];
// 답한 직후 토스트의 사전 열쇠(붙잡혔을 때)
export const heldToast = (when) => ({ soon: 'riding.toastSoon', turn: 'riding.toastTurn' })[when] || 'riding.toast';
// 붙잡은 답만 있고 지금 목록에 카드가 없는 세션(목록 맨 위에 그 줄만 보인다)
export function heldOnly(held, cards) {
  const has = new Set((cards || []).map((d) => d.sessionId));
  return Object.keys(held || {}).filter((sid) => held[sid] > 0 && !has.has(sid));
}
export const heldTotal = (held) => Object.values(held || {}).reduce((a, n) => a + (Number(n) || 0), 0);

// ---------- P439: 답한 카드는 칸째 사라지고 붙잡힌 답은 목록 위 붙잡힌 답 줄로 ----------
// P429·P438의 같은 높이 자리표(끝낸 카드 자리에 남아 2초 뒤 접힘)를 걷었다(사용자 2026-12-03: "할일카드 해당 영역이 그대로 남아있을 필요 없어").
// 끝낸 카드(답·했음·확인·무시)는 그 자리에서 바로 빠지고, 아직 세션에 가지 않은 답은 목록 맨 위 세션별 붙잡힌 답 줄에 [되돌리기][지금 보내기]로 보인다.
// 자리표가 막던 #964 잘못 눌림(답한 카드가 빠지며 아래 카드가 올라와 다음 누름이 다른 카드에 감)은 누름 보호로 막는다:
// 목록 모양(보이는 줄의 차례)이 바뀐 뒤 GUARD_MS 안의 포인터 누름은 카드 단추에 닿지 않는다(lib/use-shape-guard.js).
export const GUARD_MS = 500;
const HELD_ACTS = ['answer', 'did', 'ok', 'fail'];
// 판의 heldCards { sessionId: [{ id, kind, act, question, answer, note }] } → 틀린 줄은 버린다(옛 판이면 {})
export function heldCardsOf(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [sid, xs] of Object.entries(raw)) {
    if (!sid || !Array.isArray(xs)) continue;
    const ok = xs.filter((x) => x && Number.isInteger(Number(x.id)) && typeof x.question === 'string')
      .map((x) => ({ id: Number(x.id), name: x.name ? String(x.name) : null, kind: KINDS.includes(x.kind) ? x.kind : 'decide', act: HELD_ACTS.includes(x.act) ? x.act : 'answer', question: x.question, answer: x.answer == null ? null : String(x.answer), note: x.note == null ? null : String(x.note), when: WHENS.includes(x.when) ? x.when : null }));
    if (ok.length) out[sid] = ok;
  }
  return out;
}
// 목록 위 붙잡힌 답 줄: 판의 붙잡힌 수(held)가 있는 세션마다 { sessionId, n, riding, when, cards }. 카드(heldCards)를 모르면(옛 판) cards는 [] — 지금 보내기만.
// 차례: 먼저 답한 세션 먼저(가장 작은 카드 번호), 카드를 모르는 세션은 끝
export function heldGroups(held, heldCards = {}, riding = {}) {
  const hc = heldCards || {};
  const sids = new Set([...Object.keys(held || {}).filter((s) => Number(held[s]) > 0), ...Object.keys(hc)]);
  const first = (s) => (hc[s] && hc[s].length ? Math.min(...hc[s].map((x) => x.id)) : Infinity);
  return [...sids].map((s) => ({ sessionId: s, n: Math.max(Number((held || {})[s]) || 0, (hc[s] || []).length), riding: !!(riding && riding[s]), when: (hc[s] && hc[s][0] && hc[s][0].when) || (riding && riding[s] ? 'next' : null), cards: hc[s] || [] }))
    .filter((g) => g.n > 0).sort((a, b) => first(a.sessionId) - first(b.sessionId) || (a.sessionId < b.sessionId ? -1 : a.sessionId > b.sessionId ? 1 : 0));
}
// 붙잡힌 답 하나의 한 일 글의 사전 열쇠와 값(p429.act.*: 답함: X | 했음 | 됐다 | 안 됐다, 확인 메모는 ": 메모")
export function heldWhat(x, t) {
  const base = t(`p429.act.${x.act}`, { answer: x.answer || '' });
  return x.note && (x.act === 'ok' || x.act === 'fail') ? `${base}: ${x.note}` : base;
}
// 목록 모양 열쇠: 보이는 줄(붙잡힌 답 줄·카드)의 열쇠 차례. 바뀌면 누름 보호를 건다
export const shapeKey = (keys) => (keys || []).join('|');
// 이 포인터 누름을 막을까: 누른 때(downAt)가 모양이 바뀐 때(changedAt)부터 ms 안
export const guardBlocks = (downAt, changedAt, ms = GUARD_MS) => changedAt != null && downAt >= changedAt && downAt - changedAt < ms;
