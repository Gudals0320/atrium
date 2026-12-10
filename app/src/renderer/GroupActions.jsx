// 여러 개 고른 세션의 일괄 막대: 고른 무리 바로 위(자리가 없으면 아래)에 "N개 선택 · 보관 · 삭제 · 풀기".
// 보관·삭제는 Delete 키가 여는 닫기 확인(SessionNode.jsx CloseDialog)을 그 일로 맞춰 한 번 띄운다(D2 보관·삭제와 같은 뜻).
// 크기·배치 틀 막대(Search.jsx SelectionBar)는 화면 맨 위에 따로 있다. 자리 계산은 lib/multi-select.js(단위 시험 test/multi-select-lib.test.mjs)
import { useStore as useFlowStore } from '@xyflow/react';
import { useStore, getState, openDialog } from './store.js';
import { useT } from './lib/i18n.js';
import { groupBarPlace } from './lib/multi-select.js';

const BAR_H = 34;

export function GroupActions() {
  const t = useT();
  const selected = useStore((st) => st.selected);
  const sessions = useStore((st) => st.sessions);
  const nodes = useStore((st) => st.nodes);
  const mission = useStore((st) => st.missionOpen);
  const tf = useFlowStore((s) => s.transform);
  const size = useFlowStore((s) => s.width + 'x' + s.height);
  const ids = selected.filter((id) => sessions.has(id));
  if (ids.length < 2 || mission) return null;
  const [w, h] = size.split('x').map(Number);
  const p = groupBarPlace(ids.map((id) => nodes.get(id)), { x: tf[0], y: tf[1], zoom: tf[2] }, { width: w, height: h }, BAR_H);
  if (!p) return null;
  const ask = (after) => openDialog({ kind: 'close', ids, after });
  const clear = () => getState().clearSelection && getState().clearSelection();
  return (
    <div className="mt-groupbar nodrag nopan" data-role="group-actions" data-row={p.row} data-count={ids.length} style={{ left: p.x, top: p.y }}
      onPointerDown={(e) => e.stopPropagation()}>
      <b className="mt-groupbar-n">{t('groupBar.count', { n: ids.length })}</b>
      <button className="mt-btn small" data-action="group-archive" onClick={() => ask('archive')}>{t('common.archive')}</button>
      <button className="mt-btn small danger" data-action="group-delete" onClick={() => ask('delete')}>{t('common.delete')}</button>
      <button className="mt-btn small ghost" data-action="group-clear" onClick={clear}>{t('groupBar.clear')}</button>
    </div>
  );
}
