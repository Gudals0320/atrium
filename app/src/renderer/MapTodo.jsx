// P331: 세션 맵(I6, MissionLineage.jsx)의 할 일 배지(TodoBadge)와 그 자리 답하기 미니 창(TodoPop). 셈은 lib/map-todo.js.
// - 배지: 하늘색 작은 꼬리표. P333부터 카드 오른쪽 위 한 무리(.mt-sm-tags, MissionLineage.jsx Card), P335부터 작업 완료 꼬리표 바로 위에 세로로 쌓인다.
//   둘 이상이면 수. PC 세션 맵만(휴대폰 맵·캔버스 노드는 지금 표식 그대로).
// - 미니 창: 할 일 목록 카드(Decisions.jsx DecisionRow, 목표 레인은 Plan.jsx PlanCardRow)를 그대로 그린다(같은 내용·같은 동작, 새 동작 없음).
//   여러 장이면 머리에 1/n 넘기기. 보던 카드가 목록에서 빠지면(답·했음·됐다·미루기·무시) 닫힌다. 닫기 단추·Esc·다른 곳 누르기는 MissionLineage.jsx가 맡는다.
//   창 안을 눌러도 입력칸이 아니면 초점을 옮기지 않는다(명령줄 태그 뒤 바로 칠 수 있게).
//   P438·P439: 답이 붙잡혔으면(세션에 아직 가지 않음) 답한 카드는 빠지고 창 맨 위에 할 일 목록과 같은 붙잡힌 답 줄(Decisions.jsx HeldBlock, [되돌리기][지금 보내기])이 생기며,
//   그 아래에 남은 카드(1/n)를 보인다. 창은 그 줄이나 카드가 있는 동안 열린 채로 있고, 보내서 줄도 카드도 없으면 지금처럼 닫히며, 되돌리면 카드가 돌아온다.
//   모양(붙잡힌 답 줄·보는 카드)이 바뀐 직후의 누름은 막는다(lib/use-shape-guard.js, #964).
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useStore, toast, getState, setMissionOpen } from './store.js';
import { useT } from './lib/i18n.js';
import { DecisionRow, GoneCtx, HeldBlock } from './Decisions.jsx';
import { heldGroups, shapeKey } from './lib/decisions.js';
import { useShapeGuard } from './lib/use-shape-guard.js'; // P439
import { usePlanCards, PlanCardRow } from './Plan.jsx';
import { planCountFor } from './lib/plans.js';
import { goSession } from './lib/go-session.js';
import { todoCount, todoItems, todoAfter, todoStep, keepsFocus, popKey } from './lib/map-todo.js';

// 작은 목록 기호(세 줄). 색만으로 가르지 않게 모양과 글을 함께 둔다(작업 완료 꼬리표의 체크와 짝)
const TodoIcon = () => <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 3h.6M4.4 3H10M2 6h.6M4.4 6H10M2 9h.6M4.4 9H10" /></svg>;

// 할 일 알약과 같은 기준의 세션별 수(미룬 카드 뺌 + 관리하는 목표 레인의 사용자 항목)
export function useTodoCount(sessionId) {
  return useStore((st) => todoCount(st.decisions, sessionId, sessionId && st.plans ? planCountFor([...st.plans.values()], sessionId) : 0));
}

export function TodoBadge({ sessionId }) {
  const t = useT();
  const n = useTodoCount(sessionId);
  if (!n) return null;
  const label = t('mapTodo.badgeTitle', { n });
  return (
    <span className="mt-sm-todo" data-role="map-todo" data-count={n} title={label} aria-label={label}>
      <TodoIcon />{t('mapTodo.badge')}{n > 1 ? <b data-role="map-todo-n">{n}</b> : null}
    </span>
  );
}

const TOUCH_WAIT_MS = 1500; // P438: 누른 뒤 판의 답을 기다리는 동안 창을 그대로 둔다(그 뒤에는 지금처럼 닫는다)

export function TodoPop({ sessionId, name, onClose, popRef, onPlace }) {
  const t = useT();
  const decisions = useStore((st) => st.decisions);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 15000); return () => clearInterval(id); }, []);
  const pc = usePlanCards(now);
  const held = useStore((st) => st.decisionHeld);
  const heldCards = useStore((st) => st.decisionHeldCards); // P439
  const riding = useStore((st) => st.decisionRiding);
  const grp = useMemo(() => heldGroups(held, heldCards, riding).find((x) => x.sessionId === sessionId) || null, [held, heldCards, riding, sessionId]);
  // P438: 카드를 누르면(touch) 판의 답이 올 때까지 창을 닫지 않는다(판의 카드 목록 바뀜이 답보다 먼저 올 수 있다). 답이 오면(end) 곧바로 판단
  const touched = useRef(0);
  const last = useRef(null);
  const [, bump] = useState(0);
  const ctx = useMemo(() => ({ end: () => { touched.current = 0; bump((x) => x + 1); }, touch: () => { touched.current = Date.now(); } }), []);
  const items = useMemo(() => todoItems(decisions, pc.cards, sessionId), [decisions, pc, sessionId]);
  const [key, setKey] = useState(() => (items[0] ? items[0].key : null));
  const cur = popKey(items, key, !!grp); // P439: 붙잡힌 답 줄이 있으면 보던 카드가 빠져도 남은 첫 카드를 보인다
  const waiting = !cur && !grp && !!last.current && Date.now() - touched.current < TOUCH_WAIT_MS;
  const open = !!cur || !!grp;
  useEffect(() => {
    if (open) return undefined;
    const tm = setTimeout(() => onClose('gone'), waiting ? TOUCH_WAIT_MS : 0);
    return () => clearTimeout(tm);
  }, [open, cur, waiting]); // eslint-disable-line react-hooks/exhaustive-deps
  const guard = useShapeGuard(shapeKey([grp ? `h:${grp.cards.map((c) => c.id).join(',')}:${grp.n}` : '', cur || '']));
  useLayoutEffect(() => { if (onPlace) onPlace(); }); // 그릴 때마다 크기가 바뀔 수 있다(미루기 메뉴 등) → 자리를 다시 잡는다
  if (!open && !waiting) return null;
  const i = cur ? items.findIndex((x) => x.key === cur) : -1;
  const it = cur ? items[i] : waiting ? last.current.it : null;
  if (cur) last.current = { it, i, n: items.length };
  const pi = cur ? i : waiting ? last.current.i : 0, pn = cur ? items.length : waiting ? last.current.n : 0; // 기다리는 동안은 누르기 전 쪽수
  const go = (id) => { onClose('go'); goSession(id, { st: getState(), closeMap: () => setMissionOpen(false) }); };
  return (
    <div className="mt-sm-todopop" data-cj-host="map" data-role="map-todo-pop" data-session={sessionId} data-count={pn} data-key={cur || (it ? it.key : undefined)} data-wait={waiting ? '1' : undefined} data-held={grp ? '1' : undefined} ref={popRef} role="dialog" aria-label={t('mapTodo.popTitle', { name })}
      onMouseDown={(e) => { if (keepsFocus(e.target && e.target.tagName)) e.preventDefault(); }}>
      <div className="mt-sm-todopop-head">
        <span className="ttl"><TodoIcon />{t('mapTodo.head')}</span>
        {pn > 1 ? (
          <span className="pg">
            <button type="button" className="pgb" data-action="map-todo-prev" aria-label={t('mapTodo.prev')} title={t('mapTodo.prev')} disabled={!cur} onClick={() => setKey(todoStep(items, cur, -1))}>‹</button>
            <span className="mono" data-role="map-todo-page">{pi + 1}/{pn}</span>
            <button type="button" className="pgb" data-action="map-todo-next" aria-label={t('mapTodo.next')} title={t('mapTodo.next')} disabled={!cur} onClick={() => setKey(todoStep(items, cur, 1))}>›</button>
          </span>
        ) : null}
        <button type="button" className="x" data-action="map-todo-close" aria-label={t('common.close')} title={t('mapTodo.closeTitle')} onClick={() => onClose('x')}>×</button>
      </div>
      <div className="mt-sm-todopop-body" data-settling={guard.settling ? '1' : undefined} onPointerDownCapture={guard.onPointerDownCapture} onClickCapture={guard.onClickCapture}>
        <GoneCtx.Provider value={ctx}>
          {grp ? <HeldBlock g={grp} t={t} /> : null}
          {!it ? null : it.d ? <DecisionRow key={it.key} d={it.d} onGo={go} now={now} t={t} /> : <PlanCardRow key={it.key} c={it.c} onGo={go} t={t} />}
        </GoneCtx.Provider>
      </div>
    </div>
  );
}
