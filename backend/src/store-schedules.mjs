// P396: 판 예약 표(I8, schedules.mjs). store.mjs가 이 파일을 불러 표를 만들고 Store에 메서드를 붙인다. SQL은 store-*.mjs에만(ARCH 5절).
// 새 표라 옛 board.db에는 CREATE TABLE IF NOT EXISTS로 빈 표가 생길 뿐 옮길 것이 없다. 번호(id)는 CLI의 --cancel <번호>에 그대로 쓴다.
// spec: { in|at 원문, every, everyMs, clock, times, until, untilAt, cron }. extra: { targetName, turns, source, origin, raw, ask, expiresAt, byVia, byReason, endedAt, dismissed, restoredFrom, restoredTo, was, pausedAt, check }
// P433: spec.when = { cmd, shell, timeoutMs }(조건 예약), extra.check = 마지막 확인 { at, ms, code, timedOut, error, key, tail, n }
export const SCHEDULES_SCHEMA = `
CREATE TABLE IF NOT EXISTS schedules (
  id INTEGER PRIMARY KEY AUTOINCREMENT, target_session TEXT NOT NULL, workspace_key TEXT, by_kind TEXT NOT NULL, by_session TEXT, by_name TEXT, via TEXT,
  text TEXT NOT NULL, spec TEXT NOT NULL, due_at INTEGER, missed TEXT NOT NULL, status TEXT NOT NULL, reason TEXT, runs INTEGER NOT NULL DEFAULT 0,
  last_fired_at INTEGER, last_delivery_id TEXT, history TEXT, dedupe_key TEXT, extra TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS schedules_status ON schedules(status, due_at);
`;
const J = (v) => (v == null ? null : JSON.stringify(v));
const P = (s, d = null) => { if (s == null) return d; try { return JSON.parse(s); } catch { return d; } };
function scheduleRow(r) {
  if (!r) return null;
  const x = P(r.extra, {}) || {};
  return {
    id: Number(r.id), target: r.target_session, targetName: x.targetName ?? null, workspaceKey: r.workspace_key ?? null,
    by: { kind: r.by_kind, sessionId: r.by_session ?? null, name: r.by_name ?? null, via: r.via ?? null, ...(x.byReason ? { reason: x.byReason } : {}) },
    text: r.text, spec: P(r.spec, {}) || {}, dueAt: r.due_at ?? null, missed: r.missed, status: r.status, reason: r.reason ?? null, runs: r.runs,
    turns: x.turns || 0, lastFiredAt: r.last_fired_at ?? null, lastDeliveryId: r.last_delivery_id ?? null, history: P(r.history, []) || [], dedupeKey: r.dedupe_key ?? null,
    source: x.source || r.by_kind, origin: x.origin ?? null, raw: !!x.raw, ask: x.ask ?? null, expiresAt: x.expiresAt ?? null, createdAt: r.created_at, updatedAt: r.updated_at,
    endedAt: x.endedAt ?? null, dismissed: !!x.dismissed, restoredFrom: x.restoredFrom ?? null, restoredTo: x.restoredTo ?? null, was: x.was ?? null, pausedAt: x.pausedAt ?? null, // P407
    check: x.check ?? null, // P433
    approvedAt: x.approvedAt ?? null, // send-when 3: 사람이 확인 명령을 승인한 때
  };
}
const extraOf = (s) => J({ targetName: s.targetName ?? null, turns: s.turns || 0, source: s.source || null, origin: s.origin ?? null, raw: !!s.raw, ask: s.ask ?? null, expiresAt: s.expiresAt ?? null, byReason: (s.by && s.by.reason) || null,
  endedAt: s.endedAt ?? null, dismissed: !!s.dismissed, restoredFrom: s.restoredFrom ?? null, restoredTo: s.restoredTo ?? null, was: s.was ?? null, pausedAt: s.pausedAt ?? null, check: s.check ?? null, approvedAt: s.approvedAt ?? null }); // P407, P433 check, send-when 3 approvedAt

export const scheduleMethods = {
  schedules() { return this.st('SELECT * FROM schedules ORDER BY id').all().map(scheduleRow); },
  getSchedule(id) { return scheduleRow(this.st('SELECT * FROM schedules WHERE id = ?').get(Number(id))); },
  // → 새 번호
  insertSchedule(s) {
    const r = this.st('INSERT INTO schedules (target_session, workspace_key, by_kind, by_session, by_name, via, text, spec, due_at, missed, status, reason, runs, last_fired_at, last_delivery_id, history, dedupe_key, extra, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(s.target, s.workspaceKey ?? null, s.by.kind, s.by.sessionId ?? null, s.by.name ?? null, s.by.via ?? null, s.text, J(s.spec || {}), s.dueAt ?? null, s.missed, s.status, s.reason ?? null, s.runs || 0, s.lastFiredAt ?? null, s.lastDeliveryId ?? null, J(s.history || []), s.dedupeKey ?? null, extraOf(s), s.createdAt, s.updatedAt ?? s.createdAt);
    return Number(r.lastInsertRowid);
  },
  // 한 줄을 통째로 저장한다(다음 때, 상태, 센 값, 최근 기록, 묻는 카드)
  saveSchedule(s) {
    this.st('UPDATE schedules SET spec = ?, due_at = ?, status = ?, reason = ?, runs = ?, last_fired_at = ?, last_delivery_id = ?, history = ?, extra = ?, updated_at = ? WHERE id = ?')
      .run(J(s.spec || {}), s.dueAt ?? null, s.status, s.reason ?? null, s.runs || 0, s.lastFiredAt ?? null, s.lastDeliveryId ?? null, J(s.history || []), extraOf(s), s.updatedAt ?? Date.now(), s.id);
  },
  // 끝난(열린 active·멈춘 paused가 아닌) 줄 가운데 before보다 오래 고치지 않은 것을 지운다
  pruneSchedules(before) { return Number(this.st("DELETE FROM schedules WHERE status NOT IN ('active', 'paused') AND updated_at < ?").run(before).changes); },
};
export function installSchedules(Store) { Object.assign(Store.prototype, scheduleMethods); }
