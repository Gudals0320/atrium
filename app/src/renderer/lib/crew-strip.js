// 읽기 화면 아래의 하위 줄(CrewStrip.jsx, "내 대화"의 칸): 그 세션의 하위 세션 가운데 일하거나, 답을 기다리거나, 오류로 멈춘 것. 순수 함수(단위 시험 app/test/crew-strip-lib.test.mjs)
// 판 요약(PC)과 휴대폰 줄을 함께 받는다. 상태와 글은 "내 대화"의 것(my-talks.js talkState, talk-text.js nowLine)을 그대로 쓰고 여기서는 고르고 줄 세우기만 한다
import { bossOf, crewCounts, talkState } from './my-talks.js';
import { nowLine, firstLine } from './talk-text.js';
import { heldByParent } from './attention.js';
import { askLine } from './labels.js';
import { callNow } from './read-view.js';
import { shownRole } from './roles.js';

export const CREW_ROWS = 3; // 접었을 때 보이는 줄 수
const ASKS = new Set(['waiting', 'trust_wait', 'worktree_exit']);
// 일 관계의 역할: 판 요약은 branch.role, 휴대폰 줄은 role(휴대폰 줄의 branch는 git 브랜치 이름이다). 모르면 워커
export const roleName = (s) => shownRole(roleOf(s));
export const roleOf = (s) => (s.branch && typeof s.branch === 'object' ? s.branch.role : s.role) || 'worker';

// 줄에 설 상태 → { k: 'wait' | 'error' | 'work' | 'crew', at, held? } | null(쉬는·잠든·끝난 세션은 없다). n: 일하는 제 하위의 수
//   held: 그 질문을 부모(이 칸의 세션)가 처리 중이다. 사람 차례가 아니라 점을 흐리게 한다. crew: 저는 쉬고 제 하위가 일한다
export function crewState(s, n = 0) {
  if (ASKS.has(s.state)) return { k: 'wait', at: s.waitingSince || (s.ask && s.ask.since) || null, ...(heldByParent(s) ? { held: true } : {}) };
  if (s.state === 'error' && !s.hold) return { k: 'error', at: null };
  const st = talkState(s.failedAt ? { ...s, failedAt: null } : s, null, n);
  return st.k === 'work' ? { k: 'work', why: st.why, at: st.at } : st.k !== 'off' && (st.k === 'crew' || n > 0) ? { k: 'crew', at: null } : null;
}
// 지금 하는 일 한 줄. 도는 도구를 모르면(★가 아닌 세션) 마지막 지시의 첫 줄
function workLine(s, st, t) {
  if (s.waking || s.state === 'starting' || st.why || s.doing) return nowLine(s, st, null, t);
  if (s.estimate === 'compacting') return t('read.compacting');
  return firstLine(s.lastPrompt || (s.line && s.line.kind === 'prompt' ? s.line.text : '')) || t('read.thinking');
}
const lineOf = (s, st, n, t) => {
  if (st.k === 'wait') { const l = s.line && s.line.kind === 'ask' && s.line.text ? s.line : null; return (l ? (l.key === 'permission' ? t('ask.permission', { what: l.tool ? `${l.tool}: ${l.text}` : l.text }) : l.text) : askLine(s)) || t('read.askOther'); } // line: 휴대폰 줄(phone.mjs lineOf)
  if (st.k === 'error') return firstLine(nowLine(s, { k: 'turn', why: 'error' }, null, t));
  return [n > 0 ? t('read.crew.under', { n }) : '', st.k === 'work' ? workLine(s, st, t) : ''].filter(Boolean).join(' · ');
};
const RANK = (x) => (x.k === 'wait' ? (x.held ? 1 : 0) : x.k === 'error' ? 2 : 3);
// 세션들 → 줄 [{ id, name, role, mod, k, held, text, at, s }]. 기다리는 것(오래된 차례), 오류, 일하는 것(만든 차례: 턴이 바뀌어도 누르려던 줄이 자리를 옮기지 않는다)
export function crewRows(sessions, bossId, t) {
  const all = [...sessions].filter(Boolean), kids = all.filter((s) => s.sessionId !== bossId && s.kind !== 'shell' && bossOf(s) === bossId);
  if (!kids.length) return [];
  const under = crewCounts(all), out = [];
  for (const s of kids) {
    const n = under.get(s.sessionId) || (s.hold && s.hold.k === 'crew' ? s.hold.n : 0), st = crewState(s, n); if (!st) continue;
    const role = roleOf(s); out.push({ id: s.sessionId, name: s.name, role: shownRole(role), mod: role === 'moderator', k: st.k, held: !!st.held, text: lineOf(s, st, n, t), at: st.at, s });
  }
  return out.sort((a, b) => RANK(a) - RANK(b) || (a.k === 'wait' ? (a.at || Infinity) - (b.at || Infinity) || 0 : 0) || (a.s.createdAt || 0) - (b.s.createdAt || 0) || (a.name < b.name ? -1 : 1));
}
// 줄들 → { work, wait, error(머리의 수), rows(보일 줄), more, one } | null
export function crewStrip(list, { open = false, max = CREW_ROWS } = {}) {
  if (!list.length) return null;
  const of = (...k) => list.filter((x) => k.includes(x.k)).length, rows = open ? list : list.slice(0, max);
  return { work: of('work', 'crew'), wait: of('wait'), error: of('error'), rows, more: list.length - rows.length, one: list.length === 1 };
}
