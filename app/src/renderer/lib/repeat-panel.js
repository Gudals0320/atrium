// P407: 반복·예약 패널(레일 "반복·예약", 노드 배지 목록, 휴대폰 세션 화면)의 순수 함수(React 없음, 단위 시험 app/test/p407-lib.test.mjs).
// - 한 목록: 루프(I5, store loops)와 판 예약(I8, store schedules)을 같은 꼴의 항목 { key, type: loop | sched, repeat, at, sessionId, wsKey, title, problem, … }으로 만든다
// - 거르기: all | repeat(되풀이 예약 + 루프) | once(한 번짜리 예약) | problem. 묶음: 리포(판의 워크스페이스 순서) → 세션(가장 이른 때 순) → 항목(때 순, 때 없는 것은 뒤)
// - "곧" = 남은 때 10분 안(SOON_MS, 엔진 graceMs와 같다). "문제" = 실패(끝난 뒤 24시간·치우기 전까지), 늦음(때가 10분 넘게 지났는데 안 보냄·묻는 카드),
//   24시간 안에 늦게 보낸 것, 세션이 닫혀 멈춘 루프. 끝난 줄을 남기는 기준(panelKeep)은 백엔드 schedules.mjs panelKeep과 같다
// - 시각 글(whenText): 오늘 "11:30", 내일 "내일 07:40", 어제 "어제 14:30", 그 밖 "12/7(일) 11:00"(사전 rp.*). 남은 때는 lib/schedules.js schedInText
import { schedInText, durWords } from './schedules.js';

export const SOON_MS = 10 * 60_000;
export const KEEP_MS = 86400_000;
export const GRACE_MS = 10 * 60_000;
const pad = (n) => String(n).padStart(2, '0');
const dayKey = (d) => d.getFullYear() * 10000 + d.getMonth() * 100 + d.getDate();

// 시각 글. t가 없으면 사전 없이 숫자 꼴(시험·풍선)
export function whenText(at, now, t) {
  if (at == null || !Number.isFinite(Number(at))) return '';
  const d = new Date(Number(at)), n = new Date(now);
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const k = dayKey(d);
  if (k === dayKey(n)) return hm;
  const tm = new Date(n); tm.setDate(tm.getDate() + 1);
  const ys = new Date(n); ys.setDate(ys.getDate() - 1);
  if (!t) return `${d.getMonth() + 1}/${d.getDate()} ${hm}`;
  if (k === dayKey(tm)) return t('rp.tomorrow', { hm });
  if (k === dayKey(ys)) return t('rp.yesterday', { hm });
  return t('rp.date', { m: d.getMonth() + 1, d: d.getDate(), wd: t(`rp.wd.${d.getDay()}`), hm });
}

// 제목: 글 맨 앞 [..] 안, 없으면 첫 문장(줄바꿈·마침표·물음표·느낌표에서 끊음). max자에서 자른다
export function titleOf(text, max = 60) {
  const s = String(text || '').trim();
  const b = s.match(/^\[([^\]\n]{1,80})\]/);
  let out = b ? b[1].trim() : s.split(/\n/)[0].split(/(?<=[.!?。？！])\s/)[0];
  out = out.replace(/\s+/g, ' ').trim();
  return out.length > max ? out.slice(0, max - 1) + '…' : out;
}

// 끝난 예약 줄을 패널에 남기는가(백엔드 panelKeep과 같은 기준)
export function lateAt(v) { return v ? v.lateFiredAt ?? null : null; }
export function panelKeep(v, now) {
  if (!v) return false;
  if (v.status === 'active' || v.status === 'paused') return true;
  if (v.dismissed || v.status === 'cancelled') return false;
  const ended = v.endedAt || 0;
  if (ended && now - ended > KEEP_MS) return false;
  if (v.status === 'failed') return true;
  const l = lateAt(v);
  return l != null && now - l <= KEEP_MS;
}

// 예약 상태: { tone: soon | late | fail | paused | null, key } 와 문제 여부
export function schedState(v, now) {
  const grace = (v && v.graceMs) || GRACE_MS;
  if (v.status === 'failed') return { tone: 'fail', key: 'failed', problem: true };
  if (v.status === 'paused') return { tone: 'paused', key: 'paused', problem: false };
  if (v.watch) return v.status === 'done' && v.reason && String(v.reason).startsWith('watch_') ? { tone: null, key: 'watchEnded', problem: false } : { tone: null, key: v.status === 'done' ? 'done' : null, problem: false }; // P433: 조건 예약은 늦음·곧이 없다(1분마다 확인)
  if (v.status === 'active' && v.ask) return { tone: 'late', key: 'asking', problem: true };
  if (v.status === 'active' && v.dueAt != null && now - v.dueAt > grace) return { tone: 'late', key: 'overdue', problem: true };
  const l = lateAt(v);
  if (l != null && now - l <= KEEP_MS) return { tone: 'late', key: 'lateSent', problem: true, at: l };
  if (v.status === 'active' && v.dueAt != null && v.dueAt - now <= SOON_MS) return { tone: 'soon', key: 'soon', problem: false };
  if (v.status === 'done') return { tone: null, key: 'done', problem: false };
  return { tone: null, key: null, problem: false };
}
export const loopProblem = (l) => !!l && l.status === 'stopped' && l.stopReason === 'session_closed';

export const loopSession = (l) => (l.target && l.target.kind === 'session' ? l.target.id : ((l.targets || [])[0] || {}).sessionId || null);

// 항목 만들기. sessions: Map(sessionId → 요약), 이름·리포를 거기서
// P433: 조건 예약(v.watch)은 한 번 보낸다(repeat false, 거르기 "한 번"), watch true(아이콘 눈)
export function schedItem(v, now, sessions = new Map()) {
  const s = sessions.get(v.target);
  const st = schedState(v, now);
  return {
    key: 's' + v.id, type: 'sched', id: v.id, v, repeat: !v.watch && !!(v.everyMs || v.cron), watch: !!v.watch, at: v.status === 'active' || v.status === 'paused' ? v.dueAt : null,
    sessionId: v.target, name: (s && s.name) || v.targetName || '?', wsKey: (s && s.workspaceKey) || v.workspaceKey || null, title: titleOf(v.text),
    state: st, problem: st.problem, ended: !(v.status === 'active' || v.status === 'paused'),
  };
}
export function loopItem(l, now, sessions = new Map()) {
  const sid = loopSession(l);
  const s = sid ? sessions.get(sid) : null;
  const at = l.status === 'active' && l.trigger && l.trigger.type === 'interval' ? l.nextAt ?? null : null;
  return {
    key: 'l' + l.loopId, type: 'loop', id: l.loopId, l, repeat: true, at, sessionId: sid, name: (s && s.name) || l.targetName || '?', wsKey: (s && s.workspaceKey) || l.workspaceKey || null,
    title: titleOf(l.prompt), problem: loopProblem(l), ended: l.status === 'done' || l.status === 'stopped',
    state: { tone: l.status === 'paused' ? 'paused' : loopProblem(l) ? 'fail' : null, key: l.status },
  };
}
export function buildItems({ loops = [], schedules = [], sessions = new Map(), now = Date.now(), hiddenLoops = new Set() } = {}) {
  const out = [];
  for (const v of schedules) if (panelKeep(v, now)) out.push(schedItem(v, now, sessions));
  for (const l of loops) if (!hiddenLoops.has(l.loopId)) out.push(loopItem(l, now, sessions));
  // 닫힌 세션은 판 요약에 없어 리포·이름을 모를 수 있다. 같은 세션의 다른 줄(예약은 리포를 저장한다)에서 채운다
  const known = new Map();
  for (const it of out) if (it.sessionId && it.wsKey && !known.has(it.sessionId)) known.set(it.sessionId, it);
  for (const it of out) { const k = it.sessionId && known.get(it.sessionId); if (k && !it.wsKey) it.wsKey = k.wsKey; if (k && it.name === '?') it.name = k.name; }
  return out;
}

export const FILTERS = ['all', 'repeat', 'once', 'problem'];
export function passes(it, f) {
  if (f === 'repeat') return it.repeat;
  if (f === 'once') return !it.repeat;
  if (f === 'problem') return it.problem;
  return true;
}
export const filterCounts = (items) => Object.fromEntries(FILTERS.map((f) => [f, items.filter((it) => passes(it, f)).length]));

// 항목 순서: 때 있는 것(이른 순) → 때 없는 열린 것 → 끝난 것, 같으면 key
const rank = (it) => (it.ended ? 2 : it.at != null ? 0 : 1);
export const byWhen = (a, b) => rank(a) - rank(b) || (a.at ?? 0) - (b.at ?? 0) || String(a.key).localeCompare(String(b.key));
// 묶음: [{ wsKey, sessions: [{ sessionId, name, items }] }]. wsOrder: 판의 워크스페이스 키 순서(모르는 것은 뒤, 이름 순)
export function groupItems(items, wsOrder = []) {
  const ws = new Map();
  for (const it of items) {
    const k = it.wsKey || '';
    if (!ws.has(k)) ws.set(k, new Map());
    const ss = ws.get(k);
    const sk = it.sessionId || '?';
    if (!ss.has(sk)) ss.set(sk, { sessionId: it.sessionId, name: it.name, items: [] });
    ss.get(sk).items.push(it);
  }
  const idx = (k) => { const i = wsOrder.indexOf(k); return i < 0 ? wsOrder.length + (k ? 0 : 1) : i; };
  const first = (g) => g.items[0];
  return [...ws.entries()].sort((a, b) => idx(a[0]) - idx(b[0]) || a[0].localeCompare(b[0])).map(([wsKey, ss]) => {
    const sessions = [...ss.values()].map((g) => ({ ...g, items: [...g.items].sort(byWhen) }));
    sessions.sort((a, b) => byWhen(first(a), first(b)) || a.name.localeCompare(b.name));
    return { wsKey: wsKey || null, sessions };
  });
}

// 둘째 줄(종류·상태) 조각들. 예: ["반복 30분마다", "3번 남음"], ["한 번", "곧"], ["실패: 세션 닫힘"]
export function statusParts(it, now, t, { loopTrigger = null } = {}) {
  const parts = [];
  if (it.type === 'sched') {
    const v = it.v, st = it.state;
    if (st.key === 'failed') return [t('rp.failed', { why: t(`rp.why.${['target_closed', 'not_agent', 'delivery_failed', 'delivery_cancelled'].includes(v.reason) ? v.reason : 'other'}`, { reason: v.reason || '?' }) })];
    if (v.watch) return watchParts(v, now, t, st);
    parts.push(v.everyMs ? t('rp.kindEvery', { d: durWords(v.everyMs, t) }) : v.cron ? t('rp.kindCron') : t('rp.kindOnce'));
    if (v.times && v.status !== 'done') parts.push(t('rp.left', { n: Math.max(0, v.times - (v.turns || 0)) }));
    if (st.key === 'paused') parts.push(t('rp.paused'));
    else if (st.key === 'soon') parts.push(t('rp.soon'));
    else if (st.key === 'asking') parts.push(t('rp.asking'));
    else if (st.key === 'overdue') parts.push(t('rp.overdue'));
    else if (st.key === 'lateSent') parts.push(t('rp.lateSent', { at: whenText(st.at, now, t) }));
    const by = v.by || {};
    if (by.kind === 'agent' && by.sessionId && by.sessionId !== v.target && v.source !== 'carried') parts.push(t('rp.by', { name: by.name || '?' }));
    return parts;
  }
  const l = it.l;
  parts.push(t('rp.kindLoop'));
  if (loopTrigger) parts.push(loopTrigger);
  if (l.stop && l.stop.maxRuns && (l.status === 'active' || l.status === 'paused')) parts.push(t('rp.left', { n: Math.max(0, l.stop.maxRuns - (l.runs || 0)) }));
  if (l.status === 'paused') parts.push(t('rp.paused'));
  else if (loopProblem(l)) parts.push(t('rp.loopClosed'));
  else if (l.status === 'done' || l.status === 'stopped') parts.push(t('rp.loopDone'));
  return parts;
}
// P433 조건 예약 둘째 줄: "조건 · 1분마다 확인", 마지막 확인 결과(또는 확인 중·아직 확인 전), 멈춤·끝, 건 쪽
export function checkResult(c, t) {
  if (!c) return '';
  if (c.timedOut) return t('p433.r.timeout');
  if (c.error) return t('p433.r.error');
  return c.code === 0 ? t('p433.r.ok') : t('p433.r.exit', { code: c.code });
}
export function watchParts(v, now, t, st = schedState(v, now)) {
  const parts = [t('p433.kind', { d: durWords(v.everyMs, t) })];
  if (v.checking) parts.push(t('p433.checking'));
  else if (v.check) parts.push(t('p433.last', { at: whenText(v.check.at, now, t), r: checkResult(v.check, t), n: v.check.n }));
  else if (v.status === 'active') parts.push(t('p433.never'));
  if (st.key === 'paused') parts.push(t('rp.paused'));
  else if (v.status === 'done') parts.push(v.reason === 'matched' ? t('p433.matched') : t('p433.ended'));
  const by = v.by || {};
  if (by.kind === 'agent' && by.sessionId && by.sessionId !== v.target) parts.push(t('rp.by', { name: by.name || '?' }));
  return parts;
}
// 첫 줄 시각 자리: 예약은 다음 때(끝난 것은 끝난 때), 루프는 다음 차례 또는 "쉴 때"·"글이 보이면"
export function whenOf(it, now, t) {
  if (it.type === 'sched') {
    if (it.v.ask && it.v.ask.dueAt) return { at: whenText(it.v.ask.dueAt, now, t), in: '' }; // 묻는 중: 원래 때
    if (it.at != null) return { at: whenText(it.at, now, t), in: it.v.status === 'active' ? schedInText(it.at - now, t) : '' };
    const end = it.state.key === 'lateSent' ? it.state.at : it.v.endedAt || it.v.lastFiredAt;
    return { at: end ? whenText(end, now, t) : '', in: '' };
  }
  const l = it.l;
  if (it.at != null) return { at: whenText(it.at, now, t), in: schedInText(it.at - now, t) };
  if (l.status === 'active' && l.trigger && l.trigger.type === 'idle') return { at: t('rp.onIdle'), in: '' };
  if (l.status === 'active' && l.trigger && l.trigger.type === 'text') return { at: t('rp.onText'), in: '' };
  return { at: '', in: '' };
}

// 노드 배지·맵 카드·휴대폰 줄: sched { n, nextAt, repeat } → { repeat, text }
export function markOf(sched, now, t) {
  if (!sched || !sched.n) return null;
  return { repeat: !!sched.repeat, ...(sched.watch ? { watch: true } : {}), text: sched.nextAt ? whenText(sched.nextAt, now, t) : '' };
}
// 최근 기록 줄(상세): history 끝에서 n개, 새 것 먼저 → [{ t, key, vars }]
const HIST = new Set(['created', 'fired', 'confirmed', 'unconfirmed', 'failed', 'delivery_failed', 'missed_skip', 'missed_ask', 'ask_skip', 'paused', 'resumed', 'cancelled', 'restored', 'checked', 'watch_end']);
// P433: 조건 예약 기록(결과가 바뀐 확인, 안 맞고 끝남)은 사전 p433.hist.*(tkey). 그 밖은 rp.hist.<key>
export function historyRows(v, n = 5) {
  return [...((v && v.history) || [])].filter((h) => HIST.has(h.kind)).slice(-n).reverse().map((h) => {
    let key = h.kind;
    if (h.kind === 'fired') key = h.manual ? 'manual' : (h.lateMs || 0) > ((v && v.graceMs) || GRACE_MS) ? 'firedLate' : 'fired';
    if (h.kind === 'checked') { const k = String(h.key || ''); return { t: h.t, key, tkey: k === 'ok' ? 'p433.hist.ok' : k === 'timeout' ? 'p433.hist.timeout' : k.startsWith('exit:') ? 'p433.hist.exit' : 'p433.hist.error', vars: { code: h.code ?? k.slice(5) } }; }
    if (h.kind === 'watch_end') return { t: h.t, key, tkey: 'p433.hist.watch_end', vars: { n: h.n ?? '' } };
    return { t: h.t, key, vars: { from: h.from ?? '', reason: h.reason || '' } };
  });
}
