// 세션의 뒤 일(뒤 셸·뒤 하위 에이전트) 표시(SessionMarks.jsx BgBadge). 순수 함수(단위 시험 app/test/bg-work-lib.test.mjs)
// 판의 요약 필드 background: { n, kinds: ['shell'|'agent'|'monitor'|'timer'|'cron'|'other'](timer·cron은 AGY의 예약), items: [{ kind, label }], at } | null(backend sleep.mjs backgroundList)
import { tierOf } from './overview.js';

// 작업 중에는 도는 빛이 있어 표시를 겹치지 않는다. 잠듦·끝남에는 뒤 일이 없다(판이 비운다)
const SHOW_TIERS = new Set(['rest', 'review', 'turn', 'alert']);
// 보일 뒤 일 { n, kinds, items } | null
export function bgShow(s) {
  const g = s && s.background;
  return g && g.n > 0 && SHOW_TIERS.has(tierOf(s)) ? g : null;
}
// 표시 글: "백그라운드 2". 풍선에는 종류별 수 "셸 1 · 에이전트 1"
export const bgText = (g, t) => (g ? t('bgWork.badge', { n: g.n }) : '');
const KIND = { shell: 1, agent: 1, monitor: 1, timer: 1, cron: 1, other: 1 };
export const bgKindName = (k, t) => t(`bgWork.kind.${k in KIND ? k : 'other'}`);
export function bgKindsText(g, t) {
  if (!g) return '';
  const c = {};
  for (const x of g.items && g.items.length ? g.items : (g.kinds || []).map((kind) => ({ kind }))) c[x.kind] = (c[x.kind] || 0) + 1;
  return Object.entries(c).map(([k, n]) => t('bgWork.kindN', { kind: bgKindName(k, t), n })).join(' · ');
}
