// P508: 사람 확인 요청(ready)·목표 판에서 합의·항목 칩의 확인 상태·검증 봇의 창 셈(lib/plans.js, lib/checker.js)과 사전.
// 불변식(사람 원문 2026-11-30 "아직 구현도 안한 M3 에서 막 활성화 되어있고 물어보고있으면 … 확인 누르기 너무 쉽잖아"):
//   사람 몫 열린 기준은 ready가 있을 때만 사람에게 묻는다(판 줄·할 일 카드·수·휴대폰). ready 칸이 없는 옛 판의 기준·목록 줄은 요청 전이다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { laneOf, planCards, planCountFor, reconnectLanes, critAsksUser, critBeforeAsk, critReady, focusUserCriteria, userCritsLeft, workChip, WORK_STATES, checkRoundOf,
  agreeCardFor, agreeAnswerOf, agreeSummary, AGREE_ANSWERS, confirmArmed, CONFIRM_GUARD_MS, critAskKey, agreeAskKey, askedAt } from '../src/renderer/lib/plans.js';
import { checkerViewOf, checkerSessionIds, checkerStatusOf, checkRows, checkFieldOf, CHECK_DEFAULT } from '../src/renderer/lib/checker.js';
import { applyPlanOps, emptyPlan } from '../../backend/src/plan.mjs';

const A = { now: 1000, actor: { by: 'lead', via: 'agent' } };
const NOW = 5_000_000;
const base = () => applyPlanOps(emptyPlan(), [{ op: 'goal', text: 'g' }, { op: 'ms', code: 'M1', title: 'a' }, { op: 'itemAdd', ms: 'M1', text: 'x' }, { op: 'focus', code: 'M1' }], A).doc;
const crit = (id, o = {}) => ({ id, text: 't ' + id, check: 'c ' + id, who: 'user', state: 'open', evidence: [], by: null, at: null, self: false, note: null, ...o });
const READY = { at: 900, by: 'lead', note: '창에서 목표 판을 열어 본다' };
const withCrits = (cs, extra = {}) => { const d = base(); d.milestones[0].criteria = cs; return { ...d, ...extra }; };
const raw = (o = {}) => ({ planId: 1, wsKey: 'w', workspace: 'shop', no: 1, name: '수집', status: 'active', rev: 2, owner: { sessionId: 's1', name: 'lead', open: true }, ...o });

test('불변식: ready 없는 사람 몫 열린 기준은 요청 전(묻지 않음, 카드·수에 없음)', () => {
  const c = crit('M1.c1');
  assert.equal(critReady(c), false);
  assert.equal(critAsksUser(c), false, '단추를 내밀지 않는다');
  assert.equal(critBeforeAsk(c), true, '요청 전으로 그린다');
  const doc = withCrits([c]);
  assert.deepEqual(focusUserCriteria(doc, NOW), []);
  const l = laneOf(raw({ doc }), null, NOW);
  assert.deepEqual(l.userCriteria, []);
  const r = planCards([l], NOW);
  assert.equal(r.cards.filter((x) => x.source === 'crit').length, 0);
  assert.equal(r.total, 0);
  assert.equal(planCountFor([l], 's1', NOW), 0);
});

test('불변식: 옛 판(P503)의 목록 줄 userCriteria는 ready가 없으니 세지 않는다', () => {
  const row = raw({ summary: null, userItems: [], userCriteria: [{ id: 'M1.c1', text: 'a', check: null, ms: 'M1', msTitle: 'a', snoozeUntil: null, snoozed: false }] });
  const l = laneOf(row, null, NOW);
  assert.equal(userCritsLeft(l, NOW).length, 0);
  assert.equal(planCards([l], NOW).total, 0);
  assert.equal(planCountFor([l], 's1', NOW), 0);
});

test('ready가 있으면 묻는다: 줄·카드에 요청 글과 근거, 수에 센다', () => {
  const ev = [{ kind: 'file', ref: 'shots/a.png', note: null }];
  const c = crit('M1.c1', { ready: READY, evidence: ev });
  assert.equal(critAsksUser(c), true);
  assert.equal(critBeforeAsk(c), false);
  const doc = withCrits([c, crit('M1.c2')]);
  const f = focusUserCriteria(doc, NOW);
  assert.deepEqual(f.map((x) => [x.id, x.note]), [['M1.c1', READY.note]]);
  assert.deepEqual(f[0].evidence, ev);
  const l = laneOf(raw({ doc }), null, NOW);
  const r = planCards([l], NOW);
  const card = r.cards.find((x) => x.source === 'crit');
  assert.equal(card.critId, 'M1.c1');
  assert.equal(card.note, READY.note);
  assert.deepEqual(card.evidence, ev);
  assert.equal(r.cards.filter((x) => x.source === 'crit').length, 1, '요청 전 기준(M1.c2)은 카드가 없다');
  assert.equal(planCountFor([l], 's1', NOW), 1, '요청 온 기준 1(항목 x는 관리자 몫, 요청 전 M1.c2는 세지 않는다)');
});

test('목록 줄(P507)의 ready·evidence가 카드로 간다, 미룬 것은 빠진다', () => {
  const ev = [{ kind: 'unit', ref: 'u9', note: null }];
  const rows = [{ id: 'M1.c1', text: 'a', check: 'c', ms: 'M1', msTitle: 'a', ready: READY, evidence: ev, note: READY.note, snoozed: false },
    { id: 'M1.c2', text: 'b', ms: 'M1', msTitle: 'a', ready: READY, evidence: [], snoozeUntil: NOW + 1000 }];
  const l = laneOf(raw({ summary: null, userItems: [], userCriteria: rows }), null, NOW);
  const r = planCards([l], NOW);
  assert.deepEqual(r.cards.map((x) => [x.critId, x.note]), [['M1.c1', READY.note]]);
  assert.deepEqual(r.cards[0].evidence, ev);
});

test('C9: 다시 붙어도 같은 rev면 문서의 ready 기준이 이어진다(열린 판의 묻는 상태가 그대로)', () => {
  const doc = withCrits([crit('M1.c1', { ready: READY })]);
  const old = new Map([[1, laneOf(raw({ doc }), null, NOW)]]);
  const m = reconnectLanes([raw({ summary: null, userItems: [] })], old, NOW, { openId: 1 });
  const l = m.get(1);
  assert.equal(l.doc, old.get(1).doc, '문서가 내려가지 않는다');
  assert.equal(critAsksUser(l.doc.milestones[0].criteria[0]), true);
  assert.equal(planCards([l], NOW).total, 1);
});

test('항목 칩: 확인 중·고치는 중·결정 기다림과 횟수, 확인 없는 칩은 꼴이 그대로', () => {
  for (const s of ['fixing', 'held']) assert.ok(WORK_STATES.includes(s)); assert.ok(!WORK_STATES.includes('checking')); // P510: 검증 봇을 걷었다
  const lane = (w) => ({ work: { 'M1.1': w } });
  const x = { id: 'M1.1', who: 'head', done: null };
  assert.equal(workChip(lane({ state: 'checking', to: 'w1', at: 1 }), x), null); // P510: 판에 없는 상태
  const a = workChip(lane({ state: 'fixing', to: 'w1', at: 1, check: { round: 1, rounds: 2 } }), x);
  assert.equal(a.tone, 'run');
  assert.deepEqual(a.check, { round: 1, rounds: 2 });
  assert.equal(workChip(lane({ state: 'fixing', to: 'w1', at: 1, check: { round: 2, rounds: 2 } }), x).tone, 'run');
  const h = workChip(lane({ state: 'held', to: 'w1', at: 1 }), x);
  assert.equal(h.tone, 'held', '결정 기다림은 사람 차례(turn)도 문제(bad)도 아니다');
  assert.notEqual(workChip(lane({ state: 'held', to: 'w1', at: 1 }), { ...x, who: 'user' }).tone, 'turn');
  const m = workChip(lane({ state: 'merging', to: 'w1', at: 1 }), x);
  assert.deepEqual(Object.keys(m), ['state', 'to', 'more', 'reopened', 'tone', 'units', 'sessionId'], '확인 칸이 없으면 P502 꼴 그대로');
  assert.equal(checkRoundOf({ check: { round: 0, rounds: 2 } }), null);
  assert.equal(checkRoundOf({ check: { round: '1', rounds: 3 } }).rounds, 3);
  assert.equal(workChip(lane({ state: 'weird', to: 'w1' }), x), null);
});

test('합의 카드: 그 레인의 열린 agree 카드만, 보기는 카드 글 그대로', () => {
  const ds = [{ id: 7, options: ['합의', '고칠 것이 있다'], lane: { planId: 1, kind: 'agree', rev: 3 }, createdAt: 10 },
    { id: 8, options: ['예', '아니오'], lane: null, createdAt: 11 },
    { id: 9, options: ['Agree', 'Needs changes'], lane: { planId: 2, kind: 'agree' }, createdAt: 12 },
    { id: 10, options: ['x'], lane: { planId: 1, kind: 'stall' }, createdAt: 13 }];
  assert.equal(agreeCardFor(ds, 1).id, 7);
  assert.equal(agreeCardFor(ds, 2).id, 9);
  assert.equal(agreeCardFor(ds, 3), null);
  assert.equal(agreeCardFor([], 1), null);
  assert.equal(agreeAnswerOf(ds[0]), '합의');
  assert.equal(agreeAnswerOf(ds[2]), 'Agree');
  assert.deepEqual(AGREE_ANSWERS, ['합의', 'Agree']);
});

test('합의 요약: 하지 않는 것·지킬 것·가정(거부)·끝내는 때·지금 마일스톤 기준 수(상태 무관)', () => {
  const b = (id, kind, o = {}) => ({ id, kind, text: 'x ' + id, why: null, vetoed: null, ...o });
  const doc = withCrits([crit('M1.c1', { state: 'pass', who: 'head' }), crit('M1.c2'), crit('M1.c3', { state: 'fail' })],
    { bounds: [b('b1', 'out'), b('b2', 'out'), b('b3', 'must'), b('b4', 'assumed', { vetoed: { at: 1, note: null } }), b('b5', 'assumed')], stop: '목표를 이루면', agreed: null });
  assert.deepEqual(agreeSummary(doc), { out: 2, must: 1, assumed: 2, vetoed: 1, stop: true, ms: 'M1', crits: 3 });
  assert.deepEqual(agreeSummary({ bounds: [], stop: null }), { out: 0, must: 0, assumed: 0, vetoed: 0, stop: false, ms: null, crits: 0 });
});

test('한 번 더 묻기: 나타난 뒤 CONFIRM_GUARD_MS 안의 누름은 받지 않는다(두 번 누름이 확인이 되지 않게)', () => {
  assert.ok(CONFIRM_GUARD_MS >= 300);
  assert.equal(confirmArmed(1000, 1000), false);
  assert.equal(confirmArmed(1000, 1000 + CONFIRM_GUARD_MS - 1), false);
  assert.equal(confirmArmed(1000, 1000 + CONFIRM_GUARD_MS), true);
  assert.equal(confirmArmed(undefined, 99999), false);
});

test('검증 봇 상태: 옛 판(답 꼴이 아님)은 null, 실린 봇은 모두 꼬리표', () => {
  assert.equal(checkerViewOf(null), null);
  assert.equal(checkerViewOf({ mergers: [] }), null);
  const v = checkerViewOf({ bots: [{ workspace: 'w', name: 'checker-shop', sessionId: 's9', jobs: [{ unitId: 'u1', child: 'w1', round: 2, state: 'checking' }, { unitId: 'u2', state: 'queued' }], closed: 3, problem: null }, { name: 'x' }] });
  assert.equal(v.bots.length, 1, '세션 ID 없는 줄은 뺀다');
  assert.deepEqual([...checkerSessionIds(v).keys()], ['s9']);
  assert.equal(checkerSessionIds(checkerViewOf({ bots: [{ sessionId: 'a', closed: 0 }] })).has('a'), true, 'closed는 수다: 0이어도 꼬리표');
  const st = checkerStatusOf(v, [{ workspace: 'w', config: { on: true } }, { workspace: 'v', config: { on: false } }]);
  assert.equal(st.state, 'working');
  assert.equal(st.go, 's9');
  assert.deepEqual(st.parts.map((p) => p.key), ['checker.st.repos', 'checker.st.checking', 'checker.st.queued', 'checker.st.closed', 'bots.today.sessions']);
  assert.equal(checkerStatusOf({ bots: [] }, [{ workspace: 'w', config: { on: false } }]).state, 'off', '켠 저장소가 없으면 꺼짐');
  assert.equal(checkerStatusOf({ bots: [] }, null).state, 'idle');
  assert.equal(checkerStatusOf(checkerViewOf({ bots: [{ sessionId: 'a', jobs: [{ unitId: 'u', state: 'queued' }] }] }), []).state, 'waiting');
});

test('검증 봇 저장소별 표: 기본값(끔·2·없음), 칸 값 검사', () => {
  assert.deepEqual(CHECK_DEFAULT, { on: false, rounds: 2, guide: null });
  const rows = checkRows([{ workspace: 'b', name: 'zeta', root: 'r', config: { on: true, rounds: 3, guide: 'docs/log/checker.md' }, source: 'file', problems: [] },
    { workspace: 'a', root: 'r2', config: {}, source: 'default' }], [{ key: 'a', name: 'alpha' }]);
  assert.deepEqual(rows.map((r) => [r.name, r.on, r.rounds, r.guide]), [['alpha', false, 2, null], ['zeta', true, 3, 'docs/log/checker.md']]);
  assert.deepEqual(checkRows(null), []);
  assert.deepEqual(checkFieldOf('on', true), { value: true });
  assert.deepEqual(checkFieldOf('on', 'yes'), { error: 'on' });
  assert.deepEqual(checkFieldOf('rounds', '3'), { value: 3 });
  assert.deepEqual(checkFieldOf('rounds', 4), { error: 'rounds' });
  assert.deepEqual(checkFieldOf('guide', '  '), { value: null });
  assert.deepEqual(checkFieldOf('guide', 'docs\\log\\checker.md'), { value: 'docs/log/checker.md' });
  assert.deepEqual(checkFieldOf('guide', '../x'), { error: 'guide' });
  assert.deepEqual(checkFieldOf('guide', 'C:/x'), { error: 'guide' });
  assert.deepEqual(checkFieldOf('nope', 1), { error: 'key' });
});

// 검토 A1: 한 번 더 묻는 상태는 대상에 묶인다. 대상이 바뀌면 묻지 않은 것(확인 단추가 열린 채·가드가 지난 채 다른 대상에 나타나지 않는다)
test('A1-T1 다른 레인의 같은 기준 ID(M1.c1)는 묻지 않은 것', () => {
  const c = crit('M1.c1', { ready: READY });
  const st = { key: critAskKey(1, c), at: 100 };
  assert.equal(askedAt(st, critAskKey(1, c)), 100, '같은 레인·같은 요청이면 그대로(다시 붙어도 남는다)');
  assert.equal(askedAt(st, critAskKey(2, c)), null);
});
test('A1-T2 확인 요청이 거둬졌다가 다시 오면(ready.at이 다름) 묻지 않은 것, 요청이 없으면 열쇠도 없다', () => {
  const c = crit('M1.c1', { ready: READY });
  const st = { key: critAskKey(1, c), at: 100 };
  assert.equal(critAskKey(1, crit('M1.c1')), null, '요청 전이면 묻는 상태가 없다');
  assert.equal(askedAt(st, critAskKey(1, crit('M1.c1'))), null);
  assert.equal(askedAt(st, critAskKey(1, crit('M1.c1', { text: '바뀐 글', ready: { ...READY, at: READY.at + 5000 } }))), null);
  assert.equal(critAskKey(null, c), null, '레인을 모르면 묻지 않는다');
});
test('A1-T3 합의 카드가 닫히고 다시 물은 카드(다른 ID)는 묻지 않은 것', () => {
  const st = { key: agreeAskKey(1, { id: 7 }), at: 100 };
  assert.equal(askedAt(st, agreeAskKey(1, { id: 7 })), 100);
  assert.equal(askedAt(st, agreeAskKey(1, null)), null, '카드가 닫히면 없다');
  assert.equal(askedAt(st, agreeAskKey(1, { id: 8 })), null);
});
test('A1-T4 다른 레인의 합의 카드는 묻지 않은 것', () => {
  const st = { key: agreeAskKey(1, { id: 7 }), at: 100 };
  assert.equal(askedAt(st, agreeAskKey(2, { id: 9 })), null);
  assert.equal(askedAt(null, agreeAskKey(1, { id: 7 })), null);
});
