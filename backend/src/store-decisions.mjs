// 저장소(store.mjs)의 P284 표: 결정 카드(decisions).
// 결정 카드: 사람과 직접 일하는 세션(일 상위가 없는 세션)이 atrium ask로 판에 남긴 "사람이 정할 질문" 한 장(decisions.mjs).
// state: open(기다림) | answered(사람이 답함: 카드에서, 또는 세션에 직접 글을 보냄) | ignored(사람이 무시, 세션에 아무것도 보내지 않음) | closed(에이전트가 --done으로, 또는 세션이 닫힘)
// via(어디서 끝났나): pc | remote(카드: PC 창 | 원격 기기) | session(세션에 직접 보낸 글이 답한 자동 카드) | terminal·pane·bar(그 글이 답한 손 카드, 글을 쓴 자리) | agent(atrium ask|todo --done) | closed(세션 닫힘·보관)
//   P303: 사람의 직접 글이 닫지 않고 남긴 카드는 이벤트 decision_kept { hand: 손 카드 ID들, fresh: 만든 지 10초 안의 자동 카드 ID들, where } 또는 글을 읽고 남긴 판정 { where, judged }로 센다(decisions.mjs onHuman).
// P286: auto(1 = 판이 마지막 답에서 만든 자동 카드, decisions.mjs onSession). via에 replaced(다음 자동 카드로 바뀜)가 더해졌다.
// P292: 사용자 몫. kind(decide 결정 | do 할 일 | check 확인 | later 나중에, 옛 카드는 비어 decide), cmds(할 일의 명령 JSON), tell(1 = 했음도 세션에 보냄),
//   later(에이전트가 준 날짜·조건 글 그대로, 보이기용), wake_at(이때까지 숨김: 날짜 later와 미루기), cond(조건 later: 사람이 꺼낼 때까지 "나중"에 둠).
//   answered 카드의 answer는 결정이면 답, 확인이면 "됐다|안 됐다[: 메모]", 할 일이면 "했음"이다.
// 옮기기: CREATE TABLE IF NOT EXISTS라 옛 board.db에는 빈 표가 생긴다. P284 판의 표에는 auto 열을 ALTER TABLE로 더한다(DECISIONS_COLUMNS). SQL은 store.mjs와 store-*.mjs에만 둔다(ARCH 5절 "저장소").

export const DECISIONS_KEEP_MS = 30 * 24 * 3600 * 1000; // 끝난 카드는 30일 뒤 지운다(넣을 때)

export const DECISIONS_SCHEMA = `
CREATE TABLE IF NOT EXISTS decisions (id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT NOT NULL, name TEXT, question TEXT NOT NULL, options TEXT, why TEXT, created_at INTEGER NOT NULL, state TEXT NOT NULL, answer TEXT, answered_at INTEGER, via TEXT, auto INTEGER) STRICT;
CREATE INDEX IF NOT EXISTS decisions_open ON decisions(state, session_id);
`;

// P286: held(1 = 사람이 답했지만 그 세션의 다른 열린 카드가 남아 아직 보내지 않은 답). 그 세션의 열린 카드가 모두 끝나면 한 글로 보내고 비운다
// P295: timing(보내는 때 now | next | 비어 있음). 만들 때는 에이전트가 준 값(--wait·--no-wait), 답할 때 정해진 값(사람이 바꾼 것 또는 판의 기본)으로 바꾼다
// card-replies: ring_at(PC 창·트레이가 Windows 알림을 한 번 띄울 때. 에이전트가 남긴 결정·실행·확인 카드의 만든 때, 나중에 카드·미룬 카드는 때가 된 때). 비어 있으면 알리지 않는다(자동·판 카드, 아직 때가 안 된 나중에, 이 열이 없던 때의 카드)
export const DECISIONS_COLUMNS = { decisions: { auto: 'INTEGER', held: 'INTEGER', kind: 'TEXT', cmds: 'TEXT', tell: 'INTEGER', later: 'TEXT', wake_at: 'INTEGER', cond: 'TEXT', timing: 'TEXT', guard: 'TEXT', lane: 'TEXT', anchor: 'TEXT', ring_at: 'INTEGER' } }; // P286. P292: 사용자 몫. P295: 보내는 때. P341: 폭주 카드(kind guard)의 칸 JSON. P503: lane(레인 합의 카드 { planId, kind: 'agree', rev } JSON). P509: 합의 카드를 걷어 쓰는 길은 없고, 판이 뜰 때 옛 합의 카드를 찾아 닫으려고만 읽는다(plan-board retireContractCards). u480f98: anchor(카드가 나온 대화 자리 { k, f, at, seq? } JSON, convo-jump.mjs)

const parse = (s) => { try { const v = JSON.parse(s); return Array.isArray(v) ? v.map(String) : []; } catch { return []; } };
const parseObj = (s) => { try { const v = JSON.parse(s); return v && typeof v === 'object' && !Array.isArray(v) ? v : null; } catch { return null; } }; // P341
export const decisionRow = (r) => (r ? { id: Number(r.id), sessionId: r.session_id, name: r.name ?? null, question: r.question, options: r.options ? parse(r.options) : [], why: r.why ?? null, createdAt: r.created_at, state: r.state, answer: r.answer ?? null, answeredAt: r.answered_at ?? null, via: r.via ?? null, auto: !!r.auto, held: !!r.held, kind: r.kind || 'decide', cmds: r.cmds ? parse(r.cmds) : [], tell: !!r.tell, later: r.later ?? null, wakeAt: r.wake_at ?? null, cond: r.cond ?? null, timing: r.timing || null, ringAt: r.ring_at ?? null, ...(r.guard ? { guard: parseObj(r.guard) } : {}), ...(r.lane ? { lane: parseObj(r.lane) } : {}), ...(r.anchor ? { anchor: parseObj(r.anchor) } : {}) } : null); // P292. P295: timing. P341: guard. P503: lane. u480f98: anchor

export function installDecisions(Store) {
  Object.assign(Store.prototype, {
    // 카드 한 장을 넣는다 → 넣은 줄
    addDecision(d, { keepMs = DECISIONS_KEEP_MS } = {}) {
      const r = this.st('INSERT INTO decisions (session_id, name, question, options, why, created_at, state, auto, kind, cmds, tell, later, wake_at, cond, timing, guard, anchor, ring_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(d.sessionId, d.name ?? null, d.question, d.options && d.options.length ? JSON.stringify(d.options) : null, d.why ?? null, d.createdAt, 'open', d.auto ? 1 : null,
        d.kind && d.kind !== 'decide' ? d.kind : null, d.cmds && d.cmds.length ? JSON.stringify(d.cmds) : null, d.tell ? 1 : null, d.later ?? null, d.wakeAt ?? null, d.cond ?? null, d.timing ?? null, d.guard ? JSON.stringify(d.guard) : null, d.anchor ? JSON.stringify(d.anchor) : null, d.ringAt ?? null); // P292. P295: timing. P341: guard. u480f98: anchor
      this.st("DELETE FROM decisions WHERE state != 'open' AND COALESCE(answered_at, created_at) < ?").run(d.createdAt - keepMs);
      return decisionRow(this.st('SELECT * FROM decisions WHERE id = ?').get(r.lastInsertRowid));
    },
    // canon-drift: since 뒤에 답한 카드(답한 차례대로). BRIEF 밀림 셈(doc-drift.mjs)이 거른다
    answeredSince(since) { return this.st("SELECT * FROM decisions WHERE state = 'answered' AND answered_at > ? ORDER BY answered_at, id").all(Number(since) || 0).map(decisionRow); },
    getDecision(id) { return decisionRow(this.st('SELECT * FROM decisions WHERE id = ?').get(Number(id))); },
    // 열린 카드(오래 기다린 것 먼저). sessionId를 주면 그 세션의 것만
    openDecisions(sessionId = null) {
      return (sessionId ? this.st("SELECT * FROM decisions WHERE state = 'open' AND session_id = ? ORDER BY id").all(sessionId) : this.st("SELECT * FROM decisions WHERE state = 'open' ORDER BY id").all()).map(decisionRow);
    },
    // P286: 모아 둔 답(보낼 차례를 기다리는 answered 카드, 답한 차례대로). sessionId를 주지 않으면 모두
    heldAnswers(sessionId = null) { return (sessionId ? this.st("SELECT * FROM decisions WHERE held = 1 AND session_id = ? ORDER BY answered_at, id").all(sessionId) : this.st('SELECT * FROM decisions WHERE held = 1 ORDER BY answered_at, id').all()).map(decisionRow); },
    // P292: 숨김 바꾸기(미루기 = wake_at, 꺼내기·때가 됨 = 둘 다 비움)
    setDefer(id, { wakeAt = null, cond = null } = {}) { this.st("UPDATE decisions SET wake_at = ?, cond = ? WHERE id = ? AND state = 'open'").run(wakeAt, cond, Number(id)); return this.getDecision(id); },
    // P292: 때가 된 숨긴 카드(wake_at ≤ t), 다음 깰 때
    dueDecisions(t) { return this.st("SELECT * FROM decisions WHERE state = 'open' AND wake_at IS NOT NULL AND wake_at <= ? ORDER BY wake_at, id").all(Number(t)).map(decisionRow); },
    nextWake() { const r = this.st("SELECT MIN(wake_at) AS w FROM decisions WHERE state = 'open' AND wake_at IS NOT NULL").get(); return r && r.w != null ? Number(r.w) : null; },
    setRing(id, at) { this.st('UPDATE decisions SET ring_at = ? WHERE id = ?').run(at ?? null, Number(id)); }, // card-replies
    setTiming(id, timing) { this.st('UPDATE decisions SET timing = ? WHERE id = ?').run(timing ?? null, Number(id)); }, // P295
    setGuard(id, g) { this.st('UPDATE decisions SET guard = ? WHERE id = ?').run(g ? JSON.stringify(g) : null, Number(id)); }, // P341: 폭주 카드의 칸(일시정지 표시)
    setDecisionAnchor(id, a) { this.st('UPDATE decisions SET anchor = ? WHERE id = ?').run(a ? JSON.stringify(a) : null, Number(id)); }, // u480f98: 닻의 답 자리(seq)를 채운다
    setHeld(id, on) { this.st('UPDATE decisions SET held = ? WHERE id = ?').run(on ? 1 : null, Number(id)); },
    // P286: 한 세션이 t 뒤에 만든 카드(열림·끝남 모두). 그 턴에 손 카드(atrium ask)를 만들었는지 본다
    decisionsSince(sessionId, t) { return this.st('SELECT * FROM decisions WHERE session_id = ? AND created_at >= ? ORDER BY id').all(sessionId, Number(t) || 0).map(decisionRow); },
    // P357: 끝난 카드 하나를 다시 연다(답·보낼 차례도 지운다. 이미 열렸으면 null) → 연 줄
    reopenDecision(id) {
      const r = this.st("UPDATE decisions SET state = 'open', answer = NULL, answered_at = NULL, via = NULL, held = NULL WHERE id = ? AND state != 'open'").run(Number(id));
      return r.changes ? this.getDecision(id) : null;
    },
    // P429: 붙잡힌 답(아직 세션에 가지 않은 답) 되돌리기. 답했고 held인 카드만 다시 연다(답·보낼 차례를 지운다). 이미 실려 갔거나 보냈으면 null
    undoHeld(id) {
      const r = this.st("UPDATE decisions SET state = 'open', answer = NULL, answered_at = NULL, via = NULL, held = NULL WHERE id = ? AND state = 'answered' AND held = 1").run(Number(id));
      return r.changes ? this.getDecision(id) : null;
    },
    // P357: t 뒤에 via로 끝난 카드(최근 것 먼저, n장까지). 할 일 목록의 "터미널에서 답함" 줄
    endedVia(via, t, n = 20) { return this.st('SELECT * FROM decisions WHERE state != \'open\' AND via = ? AND answered_at >= ? ORDER BY answered_at DESC, id DESC LIMIT ?').all(String(via), Number(t) || 0, n).map(decisionRow); },
    // 열린 카드 하나를 끝낸다(이미 끝났으면 null) → 끝낸 줄
    endDecision(id, { state, answer = null, via = null, at = Date.now() }) {
      const r = this.st("UPDATE decisions SET state = ?, answer = ?, answered_at = ?, via = ? WHERE id = ? AND state = 'open'").run(state, answer, at, via, Number(id));
      return r.changes ? this.getDecision(id) : null;
    },
  });
}
