// 걷은 루프(반복 작업, 옛 I5)의 마지막 알림. 루프는 걷었고 되풀이는 판 예약(atrium schedule --every)이 맡는다.
// - 판이 뜰 때 loops 표(줄은 지우지 않는다)에 돌고 있거나 멈춰 둔 루프가 있으면 사람 할 일 카드 하나로 한 번만 알린다. 예약으로 저절로 바꾸지 않는다.
// - 알린 루프 번호는 meta loopsRetired { ids, cardId }에 남아 다시 알리지 않는다. 옛 버전으로 돌아가 새로 만든 루프는 번호가 달라 다시 한 번 알린다.
// - 카드는 판 세션이 아니라 세션 ID '@loops'로 뜬다(decisions.mjs openAll이 따로 받는다). 답·무시는 카드를 닫을 뿐이다.
import { makeT } from './texts/index.mjs';
import { TEXTS } from './texts/schedules.mjs';
import { boardLang } from './notice-lang.mjs';
import { ASK_QUESTION_MAX } from './cli-contract.mjs';

const T = makeT(TEXTS, 'schedules');
const META = 'loopsRetired';
export const LOOPS_SID = '@loops';
export const isLoopsCard = (d) => !!d && d.sessionId === LOOPS_SID;
const clip = (s, n) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };

function whenOf(l, lang) {
  const tr = l.trigger || {};
  if (tr.type === 'interval') { const m = Math.max(1, Math.round((tr.everyMs || 0) / 60_000)); return m % 60 === 0 ? T(lang, 'retired.everyH', { n: m / 60 }) : T(lang, 'retired.everyM', { n: m }); }
  return T(lang, tr.type === 'idle' ? 'retired.idle' : 'retired.text');
}
// 카드 글. 상한 안에 들어가는 만큼만 루프를 적고 나머지는 수로 적는다
export function retiredQuestion(loops, nameOf, lang) {
  const items = loops.map((l) => T(lang, 'retired.item', { name: clip(nameOf(l.target && l.target.id), 40), when: whenOf(l, lang), text: clip(l.prompt, 30) }));
  for (let k = Math.min(items.length, 5); k > 0; k--) {
    const q = T(lang, 'retired.q', { n: loops.length, items: items.slice(0, k).join('; '), more: loops.length - k });
    if (q.length <= ASK_QUESTION_MAX || k === 1) return q;
  }
  return '';
}

// b: 판(store, decisions, sessions). 카드를 새로 만들었으면 그 카드, 아니면 null
export function noticeRetiredLoops(b, { now = () => Date.now() } = {}) {
  const d = b.decisions, st = b.store;
  if (!d || !st.loops) return null;
  const seen = st.getMeta(META) || { ids: [], cardId: null };
  const ack = () => {}; // 답도 무시도 카드를 닫을 뿐이다(보낼 세션이 없다)
  if (seen.cardId) { const x = d.store().getDecision(seen.cardId); if (x && x.state === 'open') d.claim(seen.cardId, ack); }
  const known = new Set(seen.ids || []);
  const live = st.loops().filter((l) => (l.status === 'active' || l.status === 'paused') && !known.has(l.loopId));
  if (!live.length) return null;
  const lang = boardLang(b);
  const nameOf = (id) => { const s = b.sessions.get(id); if (s) return s.name; const row = id ? st.getSession(id) : null; return (row && (row.label || row.name)) || '?'; };
  const name = T(lang, 'retired.name');
  const card = d.store().addDecision({ sessionId: LOOPS_SID, name, question: retiredQuestion(live, nameOf, lang), options: [T(lang, 'retired.ok')], why: T(lang, 'retired.why'), createdAt: now() });
  st.setMeta(META, { ids: [...known, ...live.map((l) => l.loopId)], cardId: card.id });
  st.addEvent(LOOPS_SID, 'decision_todo', { id: card.id, by: 'board', scope: 'loops', loops: live.map((l) => l.loopId) });
  d.claim(card.id, ack);
  try { d.push({ sessionId: LOOPS_SID, name, workspaceKey: null }, card); } catch {}
  d.changed();
  return card;
}
