// 저장소(store.mjs)의 P180 표: 일 단위(work_units)와 시도(unit_tries). 하네스 0단계(docs research harness-arch.md 9·12절).
// 일 단위: 위 세션이 하위에게 맡긴 일 하나(atrium child --prompt, 일 관계의 하위에게 가는 atrium prompt, 잠든 하위를 깨우며 맡긴 일).
// 시도: 그 일을 한 세션이 맡은 한 번(첫 요청 앞머리를 받았는지, 시작·끝, 결과 ok|failed, done 글, 멈춘 까닭, 알린 때).
// 옮기기: CREATE TABLE IF NOT EXISTS라 옛 board.db에는 빈 표가 생긴다. 백엔드가 다시 떠도 일과 시도는 이 표에서 이어진다.
// SQL은 store.mjs와 store-*.mjs에만 둔다(ARCH 5절 "저장소").

// work_units.status: open | done | failed | cancelled. origin: child | prompt | wake
// unit_tries.result: ok | failed | null. claimed_by: wait | queue | record(상위가 닫혀 기록만) | null
// unit_tries.delivery_id: 앞머리를 붙인 첫 요청의 전달. notice_delivery_id: done 값을 상위에게 보낸 전달(대기열 길)
// P267: 합치기 일(origin merge). 브랜치에서 일한 하위의 done ok를 판이 merger 세션에게 맡긴 일이다(merger.mjs).
//   from = 원래 일의 부모, to = merger(아직 띄우는 중이면 빈 값), source_unit = 그 하위의 원래 일, meta = 판이 읽은 git 값과 합친 결과(JSON).
//   claimed_by merger: 하위의 done 값을 부모에게 보내지 않고 합치기 일로 넘겼다
export const UNITS_SCHEMA = `
CREATE TABLE IF NOT EXISTS work_units (id TEXT PRIMARY KEY, from_session TEXT NOT NULL, to_session TEXT NOT NULL, origin TEXT NOT NULL, spec TEXT NOT NULL, status TEXT NOT NULL, created_at INTEGER NOT NULL, closed_at INTEGER) STRICT;
CREATE INDEX IF NOT EXISTS work_units_to ON work_units(to_session, status);
CREATE INDEX IF NOT EXISTS work_units_from ON work_units(from_session, created_at);
CREATE TABLE IF NOT EXISTS unit_tries (id TEXT PRIMARY KEY, unit_id TEXT NOT NULL, session_id TEXT NOT NULL, header INTEGER NOT NULL DEFAULT 0, delivery_id TEXT, started_at INTEGER NOT NULL, ended_at INTEGER, result TEXT, done_text TEXT, stop_reason TEXT, notified_at INTEGER, claimed_by TEXT, notice_delivery_id TEXT) STRICT;
CREATE INDEX IF NOT EXISTS unit_tries_session ON unit_tries(session_id, ended_at);
CREATE INDEX IF NOT EXISTS unit_tries_unit ON unit_tries(unit_id);
CREATE INDEX IF NOT EXISTS unit_tries_delivery ON unit_tries(delivery_id);
CREATE TABLE IF NOT EXISTS unit_lanes (unit_id TEXT NOT NULL, plan_id INTEGER NOT NULL, item TEXT NOT NULL, state TEXT, reopen INTEGER NOT NULL DEFAULT 0, by TEXT, at INTEGER NOT NULL, PRIMARY KEY (unit_id, plan_id, item)) STRICT;
CREATE INDEX IF NOT EXISTS unit_lanes_plan ON unit_lanes(plan_id);
`; // P369: 전달 → 시도(끝난 일의 머리 전달 거르기)
// P500: 합치기 일 찾기(mergeUnitOf, 레인 보기)가 source_unit으로 읽는다. 열은 옛 판 DB에 UNITS_COLUMNS가 ALTER로 더하므로 그 뒤에 만든다(store.mjs)
// P510: 고칠 것 일(origin merge_fix) 찾기와 옛 확인 일 치우기도 (origin, status) 색인으로(dev.4에서 만든 같은 이름의 색인을 그대로 쓴다)
export const UNITS_INDEXES = 'CREATE INDEX IF NOT EXISTS work_units_source ON work_units(source_unit); CREATE INDEX IF NOT EXISTS work_units_origin ON work_units(origin, status);';
// P500: unit_lanes = 일 단위 ↔ 레인 항목 이음(lane-work.mjs). 일 하나에 항목 여럿, 항목 하나에 일 여럿. 레인 문서(plans.doc)는 건드리지 않는다.
//   state = 그 이음으로 마지막으로 레인 기록에 쓴 상태(기록 줄 거듭 쓰기를 막는 데만 쓴다. 항목의 상태는 늘 일 단위에서 다시 센다).
//   reopen 1 = 이을 때 그 항목이 이미 체크돼 있었다(다시 엶 수). by = 이은 세션 이름

// P182: 옛 board.db의 unit_tries에 더하는 열. quiet_at: 나무 전체가 쉼(tree_quiet)을 알린 때(나무에 움직임이 생기면 지운다. 다시 떠도 되풀이하지 않게)
// P267: work_units의 source_unit(합치기 일이 나온 원래 일)과 meta(합치기 일의 git 값과 결과, JSON)
// P334: work_units의 records(done --record로 남긴 기록 { dir, files: [{ name, bytes }], at }, JSON)
export const UNITS_COLUMNS = { unit_tries: { quiet_at: 'INTEGER' }, work_units: { source_unit: 'TEXT', meta: 'TEXT', records: 'TEXT' } };

const J = (s) => { if (s == null) return null; try { return JSON.parse(s); } catch { return null; } };
const unitRow = (r) => (r ? { id: r.id, from: r.from_session, to: r.to_session, origin: r.origin, spec: r.spec, status: r.status, createdAt: r.created_at, closedAt: r.closed_at ?? null, source: r.source_unit ?? null, meta: J(r.meta), records: J(r.records) } : null);
const tryRow = (r) => (r ? { id: r.id, unitId: r.unit_id, sessionId: r.session_id, header: !!r.header, deliveryId: r.delivery_id ?? null, startedAt: r.started_at, endedAt: r.ended_at ?? null, result: r.result ?? null, doneText: r.done_text ?? null, stopReason: r.stop_reason ?? null, notifiedAt: r.notified_at ?? null, claimedBy: r.claimed_by ?? null, noticeDeliveryId: r.notice_delivery_id ?? null, quietAt: r.quiet_at ?? null } : null);
const laneRow = (r) => (r ? { unitId: r.unit_id, planId: Number(r.plan_id), item: r.item, state: r.state ?? null, reopen: !!r.reopen, by: r.by ?? null, at: r.at } : null); // P500
const TRY_COLS = { endedAt: 'ended_at', result: 'result', doneText: 'done_text', stopReason: 'stop_reason', notifiedAt: 'notified_at', claimedBy: 'claimed_by', noticeDeliveryId: 'notice_delivery_id', deliveryId: 'delivery_id', startedAt: 'started_at', quietAt: 'quiet_at' };
const UNIT_COLS = { status: 'status', closedAt: 'closed_at', to: 'to_session', meta: 'meta', records: 'records' }; // P334: records // P267: to(합치기 일을 다른 merger로), meta

function setter(table, cols, store, id, fields) {
  const sets = []; const vals = [];
  for (const [k, v] of Object.entries(fields)) { if (!cols[k]) throw new Error('unknown field ' + k); sets.push(`${cols[k]} = ?`); vals.push((k === 'meta' || k === 'records') && v != null ? JSON.stringify(v) : k === 'to' ? v ?? '' : v ?? null); }
  if (sets.length) store.st(`UPDATE ${table} SET ${sets.join(', ')} WHERE id = ?`).run(...vals, id);
}

export function installUnits(Store) {
  Object.assign(Store.prototype, {
    insertUnit(u) { this.st('INSERT INTO work_units (id, from_session, to_session, origin, spec, status, created_at, closed_at, source_unit, meta) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(u.id, u.from, u.to ?? '', u.origin, u.spec, u.status || 'open', u.createdAt, u.closedAt ?? null, u.source ?? null, u.meta != null ? JSON.stringify(u.meta) : null); },
    updateUnit(id, fields) { setter('work_units', UNIT_COLS, this, id, fields); },
    getUnit(id) { return unitRow(this.st('SELECT * FROM work_units WHERE id = ?').get(id)); },
    insertTry(t) { this.st('INSERT INTO unit_tries (id, unit_id, session_id, header, delivery_id, started_at) VALUES (?, ?, ?, ?, ?, ?)').run(t.id, t.unitId, t.sessionId, t.header ? 1 : 0, t.deliveryId ?? null, t.startedAt); },
    updateTry(id, fields) { setter('unit_tries', TRY_COLS, this, id, fields); },
    getTry(id) { return tryRow(this.st('SELECT * FROM unit_tries WHERE id = ?').get(id)); },
    // 그 세션의 열린 시도(하나뿐이어야 한다. 여럿이면 가장 늦은 것)
    openTryOf(sessionId) { return tryRow(this.st('SELECT * FROM unit_tries WHERE session_id = ? AND ended_at IS NULL ORDER BY started_at DESC LIMIT 1').get(sessionId)); },
    // 열린 시도가 있는 세션들(백엔드가 다시 뜰 때)
    openTries() { return this.st('SELECT * FROM unit_tries WHERE ended_at IS NULL').all().map(tryRow); },
    triesOfUnit(unitId) { return this.st('SELECT * FROM unit_tries WHERE unit_id = ? ORDER BY started_at').all(unitId).map(tryRow); },
    // 그 세션에 줄 선 일(열렸지만 시도가 한 번도 없는 일), 먼저 온 것부터
    queuedUnitsOf(sessionId) { return this.st("SELECT u.* FROM work_units u WHERE u.to_session = ? AND u.status = 'open' AND NOT EXISTS (SELECT 1 FROM unit_tries t WHERE t.unit_id = u.id) ORDER BY u.created_at").all(sessionId).map(unitRow); },
    queuedUnitSessions() { return this.st("SELECT DISTINCT u.to_session AS s FROM work_units u WHERE u.status = 'open' AND NOT EXISTS (SELECT 1 FROM unit_tries t WHERE t.unit_id = u.id)").all().map((r) => r.s); },
    // 그 세션이 맡긴 일(최근 것부터)
    unitsFrom(sessionId, limit = 50) { return this.st('SELECT * FROM work_units WHERE from_session = ? ORDER BY created_at DESC LIMIT ?').all(sessionId, limit).map(unitRow); },
    // 그 세션이 맡긴 일 가운데 아직 열린 것의 수(하위를 기다리며 쉬는 워커인가)
    unitsFromSince(sessionId, t) { return Number(this.st('SELECT COUNT(*) AS n FROM work_units WHERE from_session = ? AND created_at > ?').get(sessionId, Number(t) || 0).n); }, // P501: 재촉 뒤 관리자가 맡긴 일(lane-drive)
    openUnitsFromCount(sessionId) { return Number(this.st("SELECT COUNT(*) AS n FROM work_units WHERE from_session = ? AND status = 'open'").get(sessionId).n); },
    // from → to로 맡긴 일의 마지막으로 done이 닫은 시도
    lastDoneTry(fromId, toId) {
      return tryRow(this.st('SELECT t.* FROM unit_tries t JOIN work_units u ON u.id = t.unit_id WHERE u.from_session = ? AND t.session_id = ? AND t.result IS NOT NULL ORDER BY t.ended_at DESC LIMIT 1').get(fromId, toId));
    },
    // k16: 그 세션이 맡은 일(최근 것부터). 착지 대기(meta.landWait) 찾기
    unitsTo(sessionId, limit = 20) { return this.st('SELECT * FROM work_units WHERE to_session = ? ORDER BY created_at DESC LIMIT ?').all(sessionId, limit).map(unitRow); },
    // P267: 원래 일에서 나온 마지막 합치기 일
    mergeUnitOf(sourceId) { return unitRow(this.st("SELECT * FROM work_units WHERE source_unit = ? AND origin = 'merge' ORDER BY created_at DESC LIMIT 1").get(sourceId)); },
    // P267: 열린 합치기 일 가운데 맡은 merger가 없는 것(띄우는 중, 교대 중), 먼저 온 것부터
    // P267: 열린 합치기 일(창의 하위 → merger 선)
    mergeUnitsClosedSince(t) { return this.st("SELECT * FROM work_units WHERE origin = 'merge' AND status IN ('done', 'failed') AND closed_at >= ? ORDER BY closed_at").all(t).map(unitRow); }, // P338: 봇 탭의 오늘 병합 수
    openMergeUnits() { return this.st("SELECT * FROM work_units WHERE origin = 'merge' AND status = 'open' ORDER BY created_at").all().map(unitRow); },
    unassignedMergeUnits() { return this.st("SELECT * FROM work_units WHERE origin = 'merge' AND status = 'open' AND to_session = '' ORDER BY created_at").all().map(unitRow); },
    // P290: 끝난 합치기 일 가운데 정리 알림을 아직 보내지 않은 것(meta.summary pending), 먼저 닫힌 것부터
    pendingMergeSummaries() { return this.st("SELECT * FROM work_units WHERE origin = 'merge' AND status IN ('done', 'failed') ORDER BY closed_at").all().map(unitRow).filter((u) => u.meta && u.meta.summary === 'pending'); },
    // P334: 그 세션이 맡아 기록을 남긴 마지막 일
    lastRecordUnitTo(sessionId) { return unitRow(this.st('SELECT * FROM work_units WHERE to_session = ? AND records IS NOT NULL ORDER BY closed_at DESC LIMIT 1').get(sessionId)); },
    // P369: 그 전달로 머리를 넣은 시도(끝난 일의 머리 전달을 거른다)
    tryByDelivery(deliveryId) { return deliveryId ? tryRow(this.st('SELECT * FROM unit_tries WHERE delivery_id = ? LIMIT 1').get(deliveryId)) : null; },
    // P369: 그 하위의 합치기 일(최근 것부터). meta.childId로 찾는다
    mergeUnitsOfChild(childId) { return this.st("SELECT * FROM work_units WHERE origin = 'merge' AND meta LIKE ? ORDER BY created_at DESC LIMIT 50").all(`%"childId":${JSON.stringify(String(childId))}%`).map(unitRow).filter((u) => u.meta && u.meta.childId === childId); },
    // P500: 일 단위 ↔ 레인 항목 이음(lane-work.mjs)
    addUnitLane({ unitId, planId, item, reopen = false, by = null, at = Date.now() }) { return Number(this.st('INSERT OR IGNORE INTO unit_lanes (unit_id, plan_id, item, reopen, by, at) VALUES (?, ?, ?, ?, ?, ?)').run(unitId, Number(planId), String(item), reopen ? 1 : 0, by, at).changes); },
    unitLanes(unitId) { return this.st('SELECT * FROM unit_lanes WHERE unit_id = ? ORDER BY plan_id, at, item').all(unitId).map(laneRow); },
    // 레인에 이어진 일들과 그 합치기 일들(레인 보기가 이음 수와 상관없이 두 번에 읽는다)
    planLaneUnits(planId) { return this.st('SELECT * FROM work_units WHERE id IN (SELECT unit_id FROM unit_lanes WHERE plan_id = ?)').all(Number(planId)).map(unitRow); },
    planLaneMergeUnits(planId) { return this.st("SELECT * FROM work_units WHERE origin = 'merge' AND source_unit IN (SELECT unit_id FROM unit_lanes WHERE plan_id = ?) ORDER BY created_at").all(Number(planId)).map(unitRow); },
    planUnitLanes(planId) { return this.st('SELECT * FROM unit_lanes WHERE plan_id = ? ORDER BY at, unit_id').all(Number(planId)).map(laneRow); },
    setUnitLaneState(unitId, planId, item, state) { this.st('UPDATE unit_lanes SET state = ? WHERE unit_id = ? AND plan_id = ? AND item = ?').run(state, unitId, Number(planId), String(item)); },
    // 항목 ID가 바뀌었다(ms --code, item --move): { 옛 ID: 새 ID } → 바꾼 이음 수. 같은 일이 새 ID에도 이어져 있으면 옛 줄을 지운다
    //   트랜잭션을 열지 않는다: 레인 저장(savePlan onSave)과 같은 트랜잭션 안에서 부른다(저장이 실패하면 함께 되돌린다)
    renameUnitLanes(planId, map) {
      let n = 0;
      for (const [from, to] of Object.entries(map || {})) {
        if (!from || !to || from === to) continue;
        n += Number(this.st('UPDATE OR IGNORE unit_lanes SET item = ? WHERE plan_id = ? AND item = ?').run(String(to), Number(planId), String(from)).changes);
        this.st('DELETE FROM unit_lanes WHERE plan_id = ? AND item = ?').run(Number(planId), String(from));
      }
      return n;
    },
    // P510: 보고 합치기. 열린 고칠 것 일(origin merge_fix, meta.mergeFix), 한 종류의 일(걷은 검증 봇의 확인 일 치우기), 그 일에 덧붙인 지시(unit_followup 이벤트 → 전달 글)
    openMergeFixUnits() { return this.st("SELECT * FROM work_units WHERE origin = 'merge_fix' AND status = 'open' ORDER BY created_at").all().map(unitRow); },
    unitsOfOrigin(origin) { return this.st('SELECT * FROM work_units WHERE origin = ? ORDER BY created_at').all(String(origin)).map(unitRow); },
    unitFollowups(sessionId, unitId) {
      if (!sessionId) return [];
      const out = [];
      for (const r of this.st("SELECT t, data FROM events WHERE session_id = ? AND kind = 'unit_followup' ORDER BY id").all(sessionId)) {
        let d = null; try { d = JSON.parse(r.data); } catch {}
        if (!d || d.unitId !== unitId) continue;
        const dl = d.deliveryId ? this.st('SELECT text, status FROM deliveries WHERE delivery_id = ?').get(d.deliveryId) : null;
        if (dl && (dl.status === 'cancelled' || dl.status === 'failed')) continue; // P440: 들어가지 않은 덧붙임(거둠·만료·실패)은 워커가 받지 않았다
        out.push({ at: r.t, from: d.from || '?', text: dl ? dl.text : '' });
      }
      return out;
    },
    // P440: 이 전달이 덧붙인 지시였으면 그 일 → { unitId, tryId } | null(받는 세션의 unit_followup 이벤트에서)
    followupOfDelivery(sessionId, deliveryId) {
      if (!sessionId || !deliveryId) return null;
      const r = this.st("SELECT data FROM events WHERE session_id = ? AND kind = 'unit_followup' AND data LIKE ? ORDER BY id DESC LIMIT 1").get(sessionId, `%"deliveryId":"${String(deliveryId).replace(/[%_"\\]/g, '')}"%`);
      let d = null; try { d = r ? JSON.parse(r.data) : null; } catch { d = null; }
      return d && d.deliveryId === deliveryId ? { unitId: d.unitId, tryId: d.tryId || null } : null;
    },
    lastTryOfUnit(unitId) { return tryRow(this.st('SELECT * FROM unit_tries WHERE unit_id = ? ORDER BY started_at DESC LIMIT 1').get(unitId)); },
  });
}
