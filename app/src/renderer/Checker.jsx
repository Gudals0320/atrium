// P508: 검증 봇 세션 꼬리표(판 쪽 P506, 상태는 store.js state.checker = lib/checker.js checkerViewOf(checker.status)).
// 병합 봇의 MergerTag와 같은 자리(캔버스 노드 머리, 사이드바 줄, 세션 맵 카드)·같은 생김새, 글만 "검증". 워커 → 봇 선은 그리지 않는다(병합 선과 겹친다).
import { useStore } from './store.js';
import { useT } from './lib/i18n.js';
import { checkerSessionIds } from './lib/checker.js';

export function useCheckerOf(sessionId) {
  return useStore((st) => (st.checker && sessionId ? checkerSessionIds(st.checker).get(sessionId) || null : null));
}
function tagTitle(t, b) {
  const checking = b.jobs.filter((j) => j.state === 'checking').length;
  return t('checker.tagTitle', { checking, queued: b.jobs.length - checking, closed: b.closed });
}
export function CheckerTag({ s, className = 'mt-merger-tag mt-checker-tag' }) {
  const t = useT();
  const b = useCheckerOf(s && s.sessionId);
  if (!b) return null;
  return <span className={className} data-role="checker-tag" title={tagTitle(t, b)}>{t('checker.tag')}</span>;
}
// 세션 맵 카드(MapCard parts.Checker): 이름 앞 꼬리표(병합 봇의 ta-merger-tag와 같은 자리)
export function CheckerMark({ sessionId }) {
  const t = useT();
  const b = useCheckerOf(sessionId);
  if (!b) return null;
  return <span className="mt-sm-lead mt-sm-merger mt-sm-checker" data-role="ta-checker-tag" title={tagTitle(t, b)}>{t('checker.tag')}</span>;
}
