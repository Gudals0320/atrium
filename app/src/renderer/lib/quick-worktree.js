// P321: 빠른 워크트리 세션의 창 쪽 순수 함수(단위 시험 app/test/p321-lib.test.mjs). 판 쪽은 backend/src/worktree-session.mjs
// - head 판정(설계 P318 4.2): 그 리포 영역의 열린 세션 가운데 (1) 일 상위가 없고 (2) 셸이 아니고 (3) 폴더가 리포 뿌리(워크트리 아님)인 것.
//   여럿이면 하위가 가장 많은 것, 같으면 최근에 사람이 만진 것(touchedAt). 빠른 창에서 다른 후보로 바꿀 수 있다.
// - 빈 곳 메뉴의 항목(리포 영역 안 / 폴더 영역 안 / 영역 밖).
export { WT_NAME_RE, wtBranch, wtRel, autoName, nameFromPrompt, boardWtBase, repoIdOf } from '../../../../backend/src/worktree-names.mjs'; // P386: boardWtBase·repoIdOf

const isWt = (s) => !!(s && s.git && s.git.isWorktree);
// head 후보(앞이 판정한 head)
export function headCandidates(sessions, wsKey) {
  const list = [...(sessions || [])].filter((s) => s && s.workspaceKey === wsKey && (s.kind || 'claude') !== 'shell' && s.state !== 'exited' && !s.closedAt
    && !s.parentSessionId && !isWt(s));
  const kids = (s) => (s.branch && s.branch.children) || 0;
  return list.sort((a, b) => kids(b) - kids(a) || (b.touchedAt || 0) - (a.touchedAt || 0) || String(a.name).localeCompare(String(b.name)));
}
export const pickHead = (sessions, wsKey) => headCandidates(sessions, wsKey)[0] || null;
// 다음 후보(바꾸기 단추). 끝이면 첫 후보
export function nextHead(cands, cur) {
  if (!cands.length) return null;
  const i = cands.findIndex((s) => s.sessionId === cur);
  return cands[(i + 1) % cands.length];
}
// 빈 곳 메뉴 → { head, items: [{ action, disabled?, title? }] }. ws: 누른 자리의 워크스페이스(없으면 영역 밖)
export function paneMenuItems(ws) {
  if (!ws) return { head: null, items: [{ action: 'ws-open' }] };
  const repo = ws.kind === 'repo';
  return { head: ws.label || ws.name, items: [{ action: 'worktree', disabled: !repo }, { action: 'spawn' }, { sep: true }, { action: 'arrange' }, { action: 'fit' }] };
}
// 착지 맡기기를 보일 세션인가(워크트리 브랜치에서 일하는 에이전트)
export const canAskMerge = (s) => !!s && (s.kind || 'claude') !== 'shell' && isWt(s) && !!s.git.branch;
// 착지 맡긴 결과(판 API land.request) → 알림 글 [사전 열쇠, 값]. via 'head' = 세션에 넣지 못해 리드에게 결정 카드를 남김, 아니면 그 세션에 착지 지시를 넣음
export function landNote(r) {
  const x = r || {};
  const vars = { name: x.name || '?', branch: x.branch || '?', target: x.target || '?' };
  return x.via === 'head' ? ['quickWt.landCard', { ...vars, head: x.head || '?' }] : ['quickWt.landAsked', vars];
}
// P325: 워크트리 치우기를 보일 세션인가(착지 맡기기와 같은 세션)
export const canDiscard = canAskMerge;
// P325: 치우기 확인 상자의 값(순수). v: 판 API worktree.discard dryRun 값
//   risky: 지우면 되돌릴 수 없는 것이 있다(앞선 커밋이나 커밋 안 한 변경). keepBranch: "브랜치는 남기기" 기본값(risky면 켬). needForce: 변경이 있어 --force를 골라야 한다
export function discardChoices(v) {
  const ahead = (v && v.ahead) || 0; const dirty = (v && v.dirty) || 0;
  const risky = ahead > 0 || dirty > 0;
  return { risky, keepBranch: risky, hasBranch: !!(v && v.branch), needForce: dirty > 0 };
}
// 치우기 단추를 막을 까닭 → null | 'loading' | 'not_worktree' | 'same_branch' | 'force'
export function discardBlock(v, force = false) {
  if (!v) return 'loading';
  if (!v.worktree || !v.path) return 'not_worktree';
  if (v.branch && v.branch === v.target) return 'same_branch';
  if ((v.dirty || 0) > 0 && !force) return 'force';
  return null;
}
// 빠른 창의 이름 칸 검사 → null | 'bad' | 'taken'
export function nameIssue(name, taken = []) {
  const n = String(name || '').trim();
  if (!/^[a-z][a-z0-9-]{0,31}$/.test(n)) return 'bad';
  return [...taken].some((x) => String(x).toLowerCase() === n) ? 'taken' : null;
}
