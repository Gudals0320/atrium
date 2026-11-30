// P505: 레인 계약 덩이·마일스톤 기준·사람 몫 기준 카드·근거 열기·바뀜 기록 다시 읽기의 창 셈(lib/plans.js, lib/guard.js)과 사전.
// 불변식: 새 칸(bounds·stop·agreed·criteria·closedWhy·userCriteria)이 없는 레인은 덩이·기준·카드·수가 P505 전과 같다(창 시험 c7-*: 픽셀까지).
//   P502 기록: 다시 붙을 때 열린 판의 문서가 내려가면 쓰던 입력이 날아간다 → reconnectLanes는 같은 rev의 문서·사람 몫 기준·기록 수를 잇는다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { laneOf, planCards, planCountFor, reconnectLanes, contractOf, critsOf, critCount, critsLeft, critAsksUser, focusUserCriteria, userCritsLeft, vetoOp, unvetoOp, critCheckOp, msDoneOp, isCritsOpen, evidenceTarget, evidenceLabel, evidencePaths, logSeqOf, logWho, BOUND_KINDS, CRIT_STATES } from '../src/renderer/lib/plans.js';
import { laneCardView, agreeLaneOf, LANE_WHYS, isLaneCard } from '../src/renderer/lib/guard.js';
import { applyPlanOps, emptyPlan } from '../../backend/src/plan.mjs';
import ko from '../src/renderer/locales/ko.js';
import en from '../src/renderer/locales/en.js';

const A = { now: 1000, actor: { by: 'lead', via: 'agent' } };
const NOW = 5_000_000;
const base = () => applyPlanOps(emptyPlan(), [{ op: 'goal', text: 'g' }, { op: 'ms', code: 'M1', title: 'a' }, { op: 'itemAdd', ms: 'M1', text: 'x' }, { op: 'itemAdd', ms: 'M1', text: 'u1', who: 'user' }, { op: 'itemAdd', ms: 'M1', text: 'u2', who: 'user' }, { op: 'itemAdd', ms: 'M1', text: 'u3', who: 'user' }, { op: 'focus', code: 'M1' }], A).doc;
const R = { at: 1, by: 'lead', note: null }; // P508: 확인 요청(ready)이 온 사람 몫 기준만 사람에게 묻는다
const crit = (id, o = {}) => ({ id, text: 't ' + id, check: 'c ' + id, who: 'head', state: 'open', evidence: [], by: null, at: null, self: false, note: null, ...o });
const withCrits = (cs, extra = {}) => { const d = base(); d.milestones[0].criteria = cs; return { ...d, ...extra }; };
const raw = (o = {}) => ({ planId: 1, wsKey: 'w', workspace: 'shop', no: 1, name: '수집', status: 'active', rev: 2, owner: { sessionId: 's1', name: 'lead', open: true }, doc: base(), ...o });

test('불변식: 새 칸 없는 레인은 계약 덩이·기준·사람 몫 기준이 없고 할 일 카드·수가 P505 전과 같다', () => {
  const l = laneOf(raw(), null, NOW);
  assert.equal(contractOf(l.doc), null, '덩이를 그리지 않는다');
  assert.equal(critCount(l.doc.milestones[0]), null, '머리에 "기준 p/n"이 없다');
  assert.deepEqual(critsLeft(l.doc.milestones[0]), [], '끝내기는 확인 없이 바로');
  assert.deepEqual(l.userCriteria, []);
  const r = planCards([l], NOW);
  // P505 전 planCards와 같은 꼴: 항목 카드 2장(source plan), n개 더 1줄(crits 칸 없음), total 3
  assert.deepEqual(r.cards.map((c) => [c.source, c.itemId]), [['plan', 'M1.2'], ['plan', 'M1.3']]);
  assert.deepEqual(Object.keys(r.cards[0]), ['key', 'source', 'planId', 'lane', 'wsKey', 'workspace', 'ownerId', 'ownerName', 'itemId', 'text', 'note', 'ms', 'msTitle']);
  assert.deepEqual(r.more, [{ planId: 1, lane: '수집', wsKey: 'w', workspace: 'shop', ms: 'M1', n: 1 }]);
  assert.equal(r.total, 3);
  assert.equal(planCountFor([l], 's1', NOW), 3);
  // 목록 줄(문서 없음)에 userCriteria 칸이 없는 옛 판
  const row = laneOf({ ...raw(), doc: undefined, summary: null, userItems: [] }, null, NOW);
  assert.deepEqual(row.userCriteria, []);
});

test('contractOf: 줄 있는 갈래만 out·must·assumed 차례, 끝내는 때·합의만 있어도 덩이, 모르는 갈래·빈 글은 뺀다', () => {
  const b = (id, kind, text = 'x') => ({ id, kind, text, why: null, vetoed: null });
  const c = contractOf({ bounds: [b('b1', 'assumed'), b('b2', 'out'), b('b3', 'weird'), b('b4', 'out', '')], stop: null, agreed: null });
  assert.deepEqual(c.groups.map((g) => g.kind + ':' + g.rows.map((r) => r.id).join()), ['out:b2', 'assumed:b1']);
  assert.equal(c.stop, null);
  assert.deepEqual(contractOf({ bounds: [], stop: '  끝  ', agreed: null }).groups, []);
  assert.equal(contractOf({ bounds: [], stop: '   ', agreed: null }), null, '빈 끝내는 때는 칸이 없는 것');
  assert.ok(contractOf({ agreed: { at: 1, by: 'user', rev: 3 } }), '합의만 있어도 합의 표');
  assert.equal(contractOf({}), null);
  assert.equal(contractOf(null), null);
  assert.deepEqual(BOUND_KINDS, ['out', 'must', 'assumed']);
});

test('기준: 셈(모르는 상태는 열림), 끝내기 전에 남은 것, 사람이 누를 수 있는 것', () => {
  const m = { criteria: [crit('M1.c1', { state: 'pass' }), crit('M1.c2', { state: 'fail' }), crit('M1.c3', { state: 'blocked' }), crit('M1.c4', { state: '??', who: 'user', ready: R }), crit('M1.c5', { text: '' })] };
  assert.equal(critsOf(m).length, 4, '글이 없는 기준은 뺀다');
  assert.deepEqual(critCount(m), { total: 4, pass: 1, fail: 1, blocked: 1, open: 1 });
  assert.deepEqual(critsLeft(m).map((c) => c.id), ['M1.c2', 'M1.c3', 'M1.c4']);
  assert.deepEqual(critsLeft({ criteria: [crit('a', { state: 'pass' })] }), [], '모두 통과면 바로 끝낸다');
  assert.equal(critAsksUser(critsOf(m)[3]), true);
  assert.equal(critAsksUser(crit('x', { who: 'user', state: 'fail', ready: R })), false, '닫힌 사람 기준은 단추 없음');
  assert.equal(critAsksUser(crit('x', { who: 'user' })), false, 'P508: 요청(ready) 전이면 단추 없음');
  assert.equal(critAsksUser(crit('x', { who: 'head' })), false);
  assert.deepEqual(CRIT_STATES, ['open', 'pass', 'fail', 'blocked']);
});

test('focusUserCriteria: focus 마일스톤의 사람 몫 열린 기준만(끝난 마일스톤·멈춘 레인은 없음), 미룸 표', () => {
  const d = withCrits([crit('M1.c1', { who: 'user', ready: R }), crit('M1.c2', { who: 'user', state: 'pass', ready: R }), crit('M1.c3'), crit('M1.c4', { who: 'user', snoozeUntil: NOW + 10, ready: R }), crit('M1.c5', { who: 'user' })]);
  assert.deepEqual(focusUserCriteria(d, NOW).map((c) => [c.id, c.ms, c.snoozed]), [['M1.c1', 'M1', false], ['M1.c4', 'M1', true]]);
  assert.deepEqual(focusUserCriteria({ ...d, focus: null }, NOW), []);
  const done = structuredClone(d); done.milestones[0].state = 'done';
  assert.deepEqual(focusUserCriteria(done, NOW), []);
  assert.deepEqual(laneOf(raw({ status: 'paused', doc: d }), null, NOW).userCriteria, [], '멈춘 레인은 카드가 없다(사람 항목과 같다)');
});

test('할 일: 사람 몫 기준이 같은 자리·같은 수 규칙(레인당 2장, 기준이 먼저), 미룬 것은 빠지고 수에도 안 든다', () => {
  const d = withCrits([crit('M1.c1', { who: 'user', ready: R }), crit('M1.c2', { who: 'user', snoozeUntil: NOW + 10, ready: R })]);
  const l = laneOf(raw({ doc: d }), null, NOW);
  const r = planCards([l], NOW);
  assert.deepEqual(r.cards.map((c) => c.source + ':' + (c.critId || c.itemId)), ['crit:M1.c1', 'plan:M1.2']);
  assert.equal(r.cards[0].check, 'c M1.c1');
  assert.deepEqual(r.more, [{ planId: 1, lane: '수집', wsKey: 'w', workspace: 'shop', ms: 'M1', n: 2, crits: true }]);
  assert.equal(r.total, 4, '기준 1 + 항목 3');
  assert.equal(planCountFor([l], 's1', NOW), 4, '세션 표식에도 든다');
  // 목록 줄(문서 없음)의 userCriteria(P503): snoozed가 참·때·snoozeUntil
  const row = laneOf({ ...raw(), doc: undefined, userItems: [], userCriteria: [{ id: 'M1.c1', text: 'a', ms: 'M1', ready: R }, { id: 'M1.c2', text: 'b', ms: 'M1', snoozed: true, ready: R }, { id: 'M1.c3', text: 'c', ms: 'M1', snoozed: NOW + 5, ready: R }, { id: 'M1.c4', text: 'd', ms: 'M1', snoozeUntil: NOW + 5, ready: R }, { id: 'M1.c5', text: 'e', ms: 'M1', snoozed: NOW - 5, ready: R }] }, null, NOW);
  assert.deepEqual(userCritsLeft(row, NOW).map((c) => c.id), ['M1.c1', 'M1.c5']);
});

test('laneOf·reconnectLanes: 같은 rev면 사람 몫 기준·기록 수를 잇고(다시 붙어도 열린 판이 내려가지 않는다), rev가 바뀌면 버린다', () => {
  const d = withCrits([crit('M1.c1', { who: 'user', ready: R })]);
  const full = laneOf(raw({ doc: d }), null, NOW); full.logSeq = 3;
  const row = { ...raw(), doc: undefined, summary: full.summary, userItems: undefined };
  const m = reconnectLanes([row], new Map([[1, full]]), NOW);
  const l = m.get(1);
  assert.equal(l.doc, full.doc, '같은 rev의 문서(열린 판 몸통)는 그대로');
  assert.deepEqual(l.userCriteria.map((c) => c.id), ['M1.c1']);
  assert.equal(l.logSeq, 3, '닫힌 판의 레인은 기록 수를 잇기만 한다(다시 읽지 않는다)');
  // 열린 목표 판의 레인은 한 번 올린다: 끊긴 동안 rev 없이 쓰인 줄(일 줄·보드가 깨운 줄)을 그 판이 plan.get으로 한 번 다시 읽는다
  const open = reconnectLanes([row, { ...row, planId: 2, rev: 1 }], new Map([[1, full]]), NOW, { openId: 1 });
  assert.equal(open.get(1).logSeq, 4);
  assert.equal(open.get(2).logSeq, undefined, '다른 레인은 그대로');
  assert.equal(reconnectLanes([row], new Map(), NOW, { openId: 1 }).get(1).logSeq, 1, '앞 값이 없어도 열린 판은 한 번');
  const l2 = reconnectLanes([{ ...row, rev: 3 }], new Map([[1, full]]), NOW).get(1);
  assert.equal(l2.doc, null);
  assert.deepEqual(l2.userCriteria, [], 'rev가 바뀌었는데 목록 줄에 칸이 없으면 낡은 기준을 잇지 않는다');
});

test('logSeqOf: changes를 실은 plan.changed 이벤트마다 한 번, 빈 changes·칸 없음·답(plan.get)은 세지 않는다', () => {
  assert.equal(logSeqOf(null, { changes: [{ op: 'wake' }] }, { event: true }), 1);
  assert.equal(logSeqOf({ logSeq: 4 }, { changes: [{ op: 'work' }] }, { event: true }), 5);
  assert.equal(logSeqOf({ logSeq: 4 }, { changes: [] }, { event: true }), 4);
  assert.equal(logSeqOf({ logSeq: 4 }, {}, { event: true }), 4);
  assert.equal(logSeqOf({ logSeq: 4 }, { changes: [{ op: 'wake' }] }), 4, '이벤트가 아닌 답이 changes를 실어도 다시 읽기를 부르지 않는다(되풀이 없음)');
  assert.equal(logWho({ by: 'board', via: 'agent' }), 'board');
  assert.equal(logWho({ by: 'lead', via: 'agent' }), 'agent');
  assert.equal(logWho({ by: 'user', via: 'pc' }), 'user');
});

test('근거 열기: 판의 일 → 그 세션(ID, 아니면 이름이 하나일 때), 기록 파일 → 기록 보기, 워크스페이스 파일 → PC에서 열기, 못 가면 null', () => {
  const lane = { work: { 'M1.1': { state: 'reported', unitId: 'u2', to: 'w2', units: [{ unitId: 'u1', to: 'w1', state: 'failed', sessionId: 'S1' }, { unitId: 'u2', to: 'w2', state: 'reported' }] } } };
  const sessions = [{ sessionId: 'S1', name: 'w1' }, { sessionId: 'S2', name: 'w2' }, { sessionId: 'S9', name: 'rec', records: { unitId: 'u7' } }];
  const go = (ev, o = {}) => evidenceTarget(ev, { lane, sessions, root: 'C:\\Work\\shop', canOpen: true, ...o });
  assert.deepEqual(go({ kind: 'unit', ref: 'u1' }), { act: 'session', sessionId: 'S1' });
  assert.deepEqual(go({ kind: 'unit', ref: 'u2' }), { act: 'session', sessionId: 'S2' }, '세션 ID가 없으면 이름으로');
  assert.deepEqual(go({ kind: 'unit', ref: 'u2' }, { sessions: [...sessions, { sessionId: 'S3', name: 'w2' }] }), { act: null }, '같은 이름이 둘이면 짐작하지 않는다');
  assert.deepEqual(go({ kind: 'unit', ref: 'u7' }), { act: 'record', unitId: 'u7', file: null }, '레인 일 칸에 없으면 그 일의 기록 보기');
  assert.deepEqual(go({ kind: 'unit', ref: 'u404' }), { act: null });
  assert.deepEqual(go({ kind: 'file', ref: '.atrium/records/w1-u12ab/report.md' }), { act: 'record', unitId: 'u12ab', file: 'report.md' });
  assert.deepEqual(go({ kind: 'file', ref: 'C:\\Work\\shop\\.atrium\\records\\lead-uX9\\a.txt' }), { act: 'record', unitId: 'uX9', file: 'a.txt' });
  assert.deepEqual(go({ kind: 'file', ref: './logs/fill.txt' }), { act: 'path', path: 'C:\\Work\\shop\\logs\\fill.txt' });
  assert.deepEqual(go({ kind: 'file', ref: 'D:\\x\\y.md' }), { act: 'path', path: 'D:\\x\\y.md' });
  assert.deepEqual(go({ kind: 'file', ref: 'logs/fill.txt' }, { canOpen: false }), { act: null }, '휴대폰·웹은 PC에서 열 수 없다');
  assert.deepEqual(go({ kind: 'file', ref: 'logs/fill.txt' }, { root: null }), { act: null }, '뿌리를 모르면 상대 경로를 열지 않는다');
  assert.deepEqual(go({ kind: 'file', ref: '' }), { act: null });
  assert.deepEqual(go({ kind: 'url', ref: 'x' }), { act: null });
  // 있는지 물은 결과(kinds): 없는 파일·아직 모름은 흐린 단추(오류를 내는 단추를 만들지 않는다)
  const p = 'C:\\Work\\shop\\logs\\fill.txt';
  assert.deepEqual(go({ kind: 'file', ref: 'logs/fill.txt' }, { kinds: { [p]: 'file' } }), { act: 'path', path: p });
  assert.deepEqual(go({ kind: 'file', ref: 'logs/fill.txt' }, { kinds: { [p]: null } }), { act: null, missing: true, path: p });
  assert.deepEqual(go({ kind: 'file', ref: 'logs/fill.txt' }, { kinds: {} }), { act: null, missing: true, path: p });
  assert.deepEqual(go({ kind: 'file', ref: 'logs/fill.txt' }, { kinds: null }), { act: null, pending: true, path: p });
  assert.deepEqual(go({ kind: 'file', ref: '.atrium/records/w1-u1/a.md' }, { kinds: {} }), { act: 'record', unitId: 'u1', file: 'a.md' }, '기록 파일은 판이 읽는다(묻지 않는다)');
  const cs = [{ evidence: [{ kind: 'file', ref: 'logs/fill.txt' }, { kind: 'file', ref: './logs/fill.txt' }, { kind: 'unit', ref: 'u1' }, { kind: 'file', ref: '.atrium/records/w1-u1/a.md' }] }, { evidence: [{ kind: 'file', ref: 'D:\\x.md' }] }];
  assert.deepEqual(evidencePaths(cs, { root: 'C:\\Work\\shop', canOpen: true }), [p, 'D:\\x.md'], 'pathStat에 한 번에 물을 경로(겹침 없이)');
  assert.deepEqual(evidencePaths(cs, { root: 'C:\\Work\\shop', canOpen: false }), [], '휴대폰·웹은 묻지 않는다');
  assert.equal(evidenceLabel({ kind: 'file', ref: 'a\\b/c.md' }), 'c.md');
  assert.equal(evidenceLabel({ kind: 'unit', ref: 'u1' }), 'u1');
});

test('사람용 연산의 꼴(P503 약속): 빈 메모는 칸 없이, 됐다는 메모를 싣지 않는다, confirm은 있을 때만', () => {
  assert.deepEqual(vetoOp('b4', '  '), { op: 'boundVeto', id: 'b4' });
  assert.deepEqual(vetoOp('b4', ' 아님 '), { op: 'boundVeto', id: 'b4', note: '아님' });
  assert.deepEqual(unvetoOp('b4'), { op: 'boundUnveto', id: 'b4' });
  assert.deepEqual(critCheckOp('M1.c1', true, 'x'), { op: 'critCheck', id: 'M1.c1', ok: true });
  assert.deepEqual(critCheckOp('M1.c1', false, ' 작다 '), { op: 'critCheck', id: 'M1.c1', ok: false, note: '작다' });
  assert.deepEqual(critCheckOp('M1.c1', false, ''), { op: 'critCheck', id: 'M1.c1', ok: false });
  assert.deepEqual(msDoneOp('M2'), { op: 'msDone', code: 'M2' });
  assert.deepEqual(msDoneOp('M2', true), { op: 'msDone', code: 'M2', confirm: true });
  assert.ok(isCritsOpen({ code: 'criteria_open' }) && isCritsOpen({ error: 'criteria_open' }) && isCritsOpen({ result: { error: 'criteria_open' } }));
  assert.ok(!isCritsOpen({ code: 'not_permitted' }) && !isCritsOpen(null));
});

test('약해진 계약 카드(레인 카드 why weakened)와 합의 카드(lane kind agree)', () => {
  const d = { kind: 'guard', sessionId: '@lane', guard: { scope: 'lane', planId: 3, no: 2, name: '결제', why: 'weakened', changes: [{ what: 'crit', text: 'M1.c2 지움', why: '겹침' }, { what: 'import', text: '가져옴' }, null, { why: '글 없음' }] } };
  assert.ok(LANE_WHYS.includes('weakened'));
  const v = laneCardView(d);
  assert.equal(v.why, 'weakened');
  assert.deepEqual(v.changes, [{ what: 'crit', text: 'M1.c2 지움', why: '겹침' }, { what: 'import', text: '가져옴', why: '' }]);
  assert.equal(v.n, 2);
  assert.deepEqual(laneCardView({ kind: 'guard', guard: { scope: 'lane', why: 'orphan' } }).changes, [], 'P502 레인 카드는 바뀐 것 목록이 없다');
  assert.equal(laneCardView({ kind: 'guard', guard: { scope: 'lane', why: '???' } }).why, 'no_progress');
  assert.equal(agreeLaneOf({ kind: 'decide', lane: { planId: 3, kind: 'agree' } }), 3);
  assert.equal(agreeLaneOf({ kind: 'decide', lane: { planId: 3, kind: 'other' } }), null);
  assert.equal(agreeLaneOf({ kind: 'decide' }), null);
  assert.equal(isLaneCard({ kind: 'decide', lane: { planId: 3, kind: 'agree' } }), false, '합의 카드는 레인 카드가 아니라 결정 카드');
});

test('사전: planContract 두 사전이 같은 열쇠, 이름 뒤 조사 없음(콜론 꼴), "멈춤"·"합침"을 쓰지 않는다, weakened 문구', () => {
  const keys = (o, p = '') => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? keys(v, p + k + '.') : [p + k])).sort();
  assert.deepEqual(keys(ko.planContract), keys(en.planContract));
  const all = keys(ko.planContract).map((k) => k.split('.').reduce((o, x) => o[x], ko.planContract));
  for (const s of all) {
    assert.ok(!/\}(을|를|이|가|은|는|에|의|와|과|\()/.test(s), '자리표시 뒤에 조사: ' + s);
    assert.ok(!/합침|합치/.test(s), 'P313: ' + s);
  }
  assert.equal(ko.planContract.stop, '끝내는 때');
  assert.ok(!all.includes('멈춤'), '멈춤은 레인 멈춤(P502)·멈춘 상태의 말');
  assert.equal(en.planContract.stop, 'Ends when');
  for (const d of [ko, en]) { assert.ok(d.planWork.laneQ.weakened.includes('{n}')); assert.ok(d.planWork.laneWhy.weakened); }
});
