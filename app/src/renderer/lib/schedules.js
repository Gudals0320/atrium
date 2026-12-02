// P397: 판 예약(I8, backend/src/schedules.mjs)을 창·휴대폰에 보이는 순수 함수(React 없음, 단위 시험 app/test/p397-lib.test.mjs).
// - 다음 때 글: 오늘이면 "14:30", 아니면 "11/30 14:30"(두 언어 같은 꼴). 남은 때 "2시간 뒤"는 사전(sched.in*)
// - 건 쪽: 사람(창)·사람(휴대폰)·@이름(에이전트)·잠들기 전 세션 안 예약(옮겨 실음, source carried)·판
// - 세션 요약의 sched { n, nextAt }(features.mjs summaryExtra)는 그 세션에 걸린 열린 예약 수와 가장 이른 때다. 종류(Claude Code·Codex·AGY·dsh)와 상관없다
import { whenText } from './repeat-panel.js'; // P407: 시각 표기 하나로
const pad = (n) => String(n).padStart(2, '0');
const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

export function schedClock(at, now = Date.now()) {
  if (at == null || !Number.isFinite(Number(at))) return '';
  const d = new Date(Number(at)), n = new Date(now);
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return sameDay(d, n) ? hm : `${d.getMonth() + 1}/${d.getDate()} ${hm}`;
}

// 남은 때(ms) → { key, n }. 지났으면 due(곧 보냄)
export function schedIn(ms) {
  if (ms == null || !Number.isFinite(ms)) return null;
  if (ms <= 30000) return { key: 'sched.inDue', n: 0 };
  const m = Math.round(ms / 60000);
  if (m < 60) return { key: 'sched.inMin', n: Math.max(1, m) };
  const h = ms / 3600000;
  if (h < 10) return { key: 'sched.inHour', n: Math.round(h * 10) / 10 }; // 2.5시간 뒤
  if (h < 48) return { key: 'sched.inHour', n: Math.round(h) }; // 26시간 뒤(1.1일보다 읽기 쉽다)
  return { key: 'sched.inDay', n: Math.round(h / 24) };
}
export const schedInText = (ms, t) => { const r = schedIn(ms); return r ? t(r.key, { n: r.n }) : ''; };

// 기간(ms) → 사람 글(되풀이 "매 1일")
export function durWords(ms, t) {
  if (!ms) return '';
  if (ms < 60000 || (ms < 600000 && ms % 60000)) return t('p433.dSec', { n: Math.max(1, Math.round(ms / 1000)) }); // P433: 조건 예약 간격 30초
  const m = Math.round(ms / 60000);
  if (m % 1440 === 0) return t('sched.dDay', { n: m / 1440 });
  if (m % 60 === 0) return t('sched.dHour', { n: m / 60 });
  return t('sched.dMin', { n: m });
}

// 건 쪽 열쇠: carried | phone | human | agent | board
export function byKey(v) {
  if (!v) return 'board';
  if (v.source === 'carried') return 'carried';
  const by = v.by || {};
  if (by.kind === 'human') return by.via === 'phone' ? 'phone' : 'human';
  if (by.kind === 'agent') return 'agent';
  return 'board';
}
export const byText = (v, t) => { const k = byKey(v); return t(`sched.by.${k}`, { name: (v && v.by && v.by.name) || '?' }); };

// 되풀이 글: 한 번 | 매 n(횟수·끝) | 옮겨 실은 cron
export function repeatText(v, t) {
  if (!v) return '';
  if (v.watch) return t('p433.repeat', { d: durWords(v.everyMs, t) }); // P433 조건 예약
  if (v.everyMs) return [t('sched.every', { d: durWords(v.everyMs, t) }), v.times ? t('sched.times', { n: v.times }) : null].filter(Boolean).join(' · ');
  if (v.cron) return t('sched.cron', { cron: v.cron });
  return t('sched.once');
}
export const missedText = (v, t) => t(`sched.missed.${['send', 'skip', 'ask'].includes(v && v.missed) ? v.missed : 'send'}`);

// 노드 배지 글과 풍선: n, "다음: 14:30(2시간 뒤)". P407: ⏰ 이모지 대신 아이콘(icon: 가장 이른 것이 되풀이면 repeat, 아니면 clock), 시각은 whenText(내일·요일)
export function badgeOf(sched, now, t) {
  if (!sched || !sched.n) return null;
  const at = sched.nextAt;
  if (sched.watch) return { text: String(sched.n), icon: 'eye', tip: t('p433.badgeTitle', { at: whenText(at, now, t), in: schedInText(at - now, t), n: sched.n }) }; // P433: 가장 이른 것이 조건 예약(다음 확인)
  return { text: String(sched.n), icon: sched.repeat ? 'repeat' : 'clock', tip: t('sched.badgeTitle', { at: whenText(at, now, t), in: schedInText(at - now, t), n: sched.n }) };
}
// 맵 카드·미션 메타 줄의 다음 때 글(가장 이른 것, 아이콘은 부르는 쪽 SchedMark.jsx). t를 주면 "내일 07:40"·"12/7(일) 11:00"
export const metaOf = (sched, now = Date.now(), t = null) => (sched && sched.n && sched.nextAt ? whenText(sched.nextAt, now, t) : null);

// 판 전체 목록(패널 절): 열린 것만, 다음 때 순(같으면 번호 순)
export function sortSchedules(list) {
  return [...(list || [])].filter((v) => v && v.status === 'active').sort((a, b) => (a.dueAt ?? Infinity) - (b.dueAt ?? Infinity) || a.id - b.id);
}
export const ofSession = (list, sessionId) => sortSchedules(list).filter((v) => v.target === sessionId);

// 대화상자 값 → schedule.create 인자. mode: in | at. 되풀이는 every(없으면 한 번)
export function createParams({ session, text, mode, inText, atText, repeat, every, times, missed }) {
  const p = { session, text: String(text || ''), missed: missed || 'send' };
  if (mode === 'at') p.at = String(atText || '').trim(); else p.in = String(inText || '').trim();
  if (repeat) { p.every = String(every || '').trim(); if (String(times || '').trim()) p.times = Number(times); }
  return p;
}
