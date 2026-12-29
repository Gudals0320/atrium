// 휴대폰 줄(phone.subscribe·phone.row)을 화면이 읽는 모양으로. 순수 함수(단위 시험 app/test/session-face-lib.test.mjs)
// 줄 → 판 세션 요약 모양(등급·얼굴 사실이 읽는 칸만)
export function liveFromRow(row) {
  if (!row) return null;
  const l = row.line || {};
  const live = { sessionId: row.sessionId, name: row.name, kind: row.kind || 'claude', state: row.state, lastActivityAt: row.lastActivityAt || null, createdAt: row.createdAt || 0, workspaceKey: row.workspaceKey || null };
  if (row.flavor) live.flavor = row.flavor;
  if (row.channel) live.channel = true; // 내 대화 ★
  if (row.billing === 'api' || row.billing === 'sdk') live.billing = row.billing; // P359. P363: sdk
  if (row.unseen) live.unseen = true;
  if (row.doneAt) live.doneAt = row.doneAt; // 처리하지 않은 작업 완료(★ 세션)
  if (row.failedAt) live.failedAt = row.failedAt; // 오류로 끝난 뒤 쉬거나 잠든 ★ 세션
  if (row.hold) live.hold = row.hold;
  if (row.waking) live.waking = true;
  if (row.model) live.model = row.model;
  if (row.effort) live.effort = row.effort;
  if (row.turnAt) live.turn = { startedAt: row.turnAt };
  if (row.sched) live.sched = row.sched; // P397: 판 예약(줄 메타)
  if (row.shell) {
    live.shell = { atPrompt: row.shell.atPrompt, program: row.shell.program ? true : null };
    if (row.shell.atPrompt === false && l.kind === 'shell' && l.text) live.shell.command = l.text;
  }
  if (row.state === 'working' && l.kind === 'prompt' && l.text) live.lastPrompt = l.text;
  if (row.ask) live.ask = { kind: row.ask.kind, summary: (l.kind === 'ask' && l.text) || row.ask.question || null };
  if (l.kind === 'error' && l.text) live.error = { message: l.text };
  if (row.branch) live.git = { isWorktree: true, branch: row.branch };
  if (row.machine) live.machine = row.machine; // P447: 원격 기계 칩
  return live;
}

// 할 일 수(세션마다, 미룬 카드 뺌). 휴대폰 홈과 같은 할 일 카드(phone.cards)
export function todoCounts(cards) {
  const m = new Map();
  for (const d of cards || []) if (d && d.sessionId && !d.deferred) m.set(d.sessionId, (m.get(d.sessionId) || 0) + 1);
  return m;
}
