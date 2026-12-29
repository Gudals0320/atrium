// "내 대화"의 칸에 적는 글. PC와 휴대폰이 같이 쓴다(단위 시험 app/test/my-talks-lib.test.mjs)
import { askLine } from './labels.js';
import { callNow } from './read-view.js';
import { heldByParent } from './attention.js';
import { bossOf } from './my-talks.js';

// 짧은 시간: 방금, 3분, 2시간, 4일
export function shortAgo(at, now, t) {
  if (!at) return '';
  const m = Math.floor(Math.max(0, now - at) / 60000);
  return m < 1 ? t('talks.just') : m < 60 ? t('talks.min', { n: m }) : m < 1440 ? t('talks.hour', { n: Math.floor(m / 60) }) : t('talks.day', { n: Math.floor(m / 1440) });
}
// 상태의 말과 시간 → { word, time }. 쉬는 칸만 "3분 전", 이어 갈 때를 아는 대기는 "12분 뒤"
export function stateWords(st, now, t) {
  if (st.until) return { word: t(`talks.st.${st.k}`), time: t('talks.left', { d: shortAgo(now - Math.max(60000, Math.round((st.until - now) / 60000) * 60000), now, t) }) };
  const time = shortAgo(st.at, now, t), fresh = time === t('talks.just');
  return { word: t(`talks.st.${st.k}`), time: st.k === 'idle' && time && !fresh ? t('time.ago', { d: time }) : time };
}
// 위 단추의 한 낱말
export const tileWord = (st, t) => t(st.k === 'idle' || st.k === 'bg' ? `talks.st1.${st.k}` : `talks.st.${st.k}`);
// 백그라운드 작업 중의 도움말: 무엇이 몇 개, 누구의 것 "셸 2 · 모니터 1 (이 세션, @worker)"
export function bgTip(st, t) {
  const who = [...(st.own ? [t('talks.bgMine')] : []), ...(st.who || []).map((x) => `@${x}`)];
  return t('talks.bgTip', { list: Object.entries(st.kinds || {}).map(([k, n]) => t('bgWork.kindN', { kind: t(`bgWork.kind.${k}`), n })).join(' · '), who: who.join(', ') });
}
// 마크다운 답의 첫 글 줄
export function firstLine(text) {
  for (const l of String(text || '').split('\n')) {
    const s = l.replace(/^\s*(?:#{1,6}|[-*+>]|\d+[.)])\s+/, '').replace(/[*_`]{1,3}/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').trim();
    if (s && !/^[-|:=\s]+$/.test(s)) return s;
  }
  return '';
}
// 그 칸에서 지금 알아야 할 한 줄: 묻는 말 / 오류 / 지금 하는 일 / 답의 첫 줄
export function nowLine(s, st, card, t) {
  if (st.k === 'turn') return st.why === 'ask' ? askLine(s) : st.why === 'card' ? card.question : (s.error && (typeof s.error === 'string' ? s.error : s.error.message)) || (s.line && s.line.text) || t('read.error');
  if (st.k === 'work') {
    if (s.waking) return t('read.waking');
    if (s.state === 'starting') return t('read.starting');
    if (heldByParent(s)) return t('talks.parent');
    if (st.why) return t(`talks.hold.${st.why}`);
    return s.doing ? callNow(s.doing, t, s.background) : t('read.thinking');
  }
  if (st.k === 'limit' || st.k === 'sched') return t(`talks.hold.${st.k}`);
  if (st.k === 'off') return t('read.exited');
  return firstLine(s.lastAnswer) || firstLine(s.line && s.line.kind === 'answer' ? s.line.text : '');
}
// 입력칸의 흐린 글
export const inputHint = (s, st, canSteer, t) => t(st.k === 'off' ? 'talks.in.off' : s.state === 'sleeping' && !s.waking ? 'talks.in.sleep' : st.k === 'turn' && st.why === 'ask' ? 'talks.in.ask' : s.state === 'working' && !s.rest ? (canSteer ? 'talks.in.steer' : 'talks.in.work') : 'talks.in.say');

// 하위 세션 수: 부모 → { need, work, done }
export function workerCounts(sessions) {
  const out = new Map();
  for (const s of sessions) {
    const p = bossOf(s); if (!p) continue;
    const k = s.state === 'waiting' || s.state === 'trust_wait' ? 'need' : s.state === 'working' ? 'work' : s.unseenSub || s.unseen ? 'done' : null;
    if (!k) continue;
    if (!out.has(p)) out.set(p, { need: 0, work: 0, done: 0 });
    out.get(p)[k]++;
  }
  return out;
}
