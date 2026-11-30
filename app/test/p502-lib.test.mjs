// P502: 목표 판 항목의 일 칩·멈춤·관리자 없음·깨우기 스위치·목표 레인 카드의 창 셈(lib/plans.js, lib/guard.js)과 그리는 곳의 갈래.
// 불변식: 새 칸(work·reopened·drive·stalled)이 없는 레인은 칩 셈·꼴이 P502 전과 같다. 레인 카드는 자원·PC 카드로 떨어지지 않는다(P501 확인: 고치기 전에는 자원 카드로 그렸다).
//   P500 기록: laneOf가 work·reopened를 떨어뜨렸다 → 같은 rev의 plan.changed가 work를 싣고 오면 문서는 잇고 work는 받는다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { laneOf, chipOf, regionChips, workChip, sessionFor, stallOf, ownerGone, hasDrive, workSigOf, reconnectLanes, WORK_STATES } from '../src/renderer/lib/plans.js';
import { isLaneCard, isPcCard, laneCardView, LANE_WHYS } from '../src/renderer/lib/guard.js';
import { applyPlanOps, emptyPlan } from '../../backend/src/plan.mjs';
import { LANE_STATES } from '../../backend/src/lane-work.mjs';
import { translate } from '../src/renderer/lib/i18n.js';

const read = (p) => fs.readFileSync(new URL(`../src/renderer/${p}`, import.meta.url), 'utf8');
const A = { now: 1000, actor: { by: 'lead', via: 'agent' } };
const doc = () => applyPlanOps(emptyPlan(), [{ op: 'goal', text: 'g' }, { op: 'ms', code: 'M1', title: 'a' }, { op: 'itemAdd', ms: 'M1', text: 'x' }, { op: 'itemAdd', ms: 'M1', text: 'y', who: 'user' }, { op: 'focus', code: 'M1' }], A).doc;
const raw = (o = {}) => ({ planId: 1, wsKey: 'w', workspace: 'shop', no: 1, name: '수집', status: 'active', rev: 2, owner: { sessionId: 's1', name: 'lead', open: true }, doc: doc(), ...o });
const OLD_CHIP_KEYS = ['planId', 'name', 'status', 'code', 'done', 'total', 'userLeft', 'allChecked', 'dim'];
const OLD_REGION_KEYS = ['chips', 'folded', 'n', 'userLeft', 'allChecked'];

test('불변식: 새 칸 없는 레인(옛 판)은 칩 셈·꼴이 그대로', () => {
  const l = laneOf(raw());
  for (const k of ['work', 'reopened', 'drive', 'stalled']) assert.equal(l[k], undefined, k);
  assert.deepEqual(Object.keys(chipOf(l)), OLD_CHIP_KEYS);
  assert.deepEqual(Object.keys(regionChips([l], 'w')), OLD_REGION_KEYS);
  assert.equal(workChip(l, l.doc.milestones[0].items[0]), null, '일 없는 항목은 칩 없음');
  assert.equal(stallOf(l), null);
  assert.equal(hasDrive(l), false, 'drive 칸이 없으면 스위치 없음');
  // 깨우기를 끈 레인은 관리자가 없어도 칩에 표가 없다(지금 문구 그대로)
  assert.deepEqual(Object.keys(chipOf(laneOf(raw({ owner: null, drive: false })))), OLD_CHIP_KEYS);
});

test('laneOf: work·reopened·drive·stalled를 받고, 칸이 없는 줄은 같은 레인의 앞 값을 잇는다(P500 기록)', () => {
  const work = { 'M1.1': { state: 'reported', unitId: 'u1', to: 'w1', at: 5, units: [{ unitId: 'u1', to: 'w1', state: 'reported', at: 5 }], reopened: 0 } };
  const a = laneOf(raw({ work, reopened: 0, drive: true, stalled: { since: 9, why: 'cap' } }));
  assert.equal(a.work, work); assert.equal(a.drive, true); assert.deepEqual(stallOf(a), { since: 9, why: 'cap' });
  // plan.list brief(work 없음, doc 없음, 같은 rev): 문서와 work를 잇는다
  const brief = laneOf({ planId: 1, wsKey: 'w', name: '수집', status: 'active', rev: 2, summary: a.summary, userItems: a.userItems, drive: true, stalled: null }, a);
  assert.equal(brief.doc, a.doc); assert.equal(brief.work, work); assert.equal(brief.stalled, null, 'null은 풀림(앞 값을 잇지 않는다)');
  // 같은 rev의 plan.changed(문서와 새 work) → 문서 그대로, work는 새것
  const w2 = { 'M1.1': { ...work['M1.1'], state: 'merged' } };
  const ch = laneOf({ ...raw(), doc: undefined, work: w2 }, a);
  assert.equal(ch.doc, a.doc); assert.equal(ch.work, w2);
  // 다른 레인의 앞 값은 잇지 않는다
  assert.equal(laneOf(raw({ planId: 2 }), a).work, undefined);
});

test('잇기 규칙: (다시) 붙을 때 같은 rev면 문서를 잇고 일 칸만 버린다, rev가 다르면 문서도 버린다(reconnectLanes)', () => {
  const work = { 'M1.1': { state: 'assigned', unitId: 'u1', to: 'w1', at: 5, units: [{ unitId: 'u1', to: 'w1', state: 'assigned', at: 5 }] } };
  const a = laneOf(raw({ work, reopened: 1, drive: true, stalled: { since: 1, why: 'cap' } }));
  const old = new Map([[1, a]]);
  const row = (o = {}) => ({ planId: 1, wsKey: 'w', name: '수집', status: 'active', rev: 2, summary: a.summary, userItems: a.userItems, drive: false, stalled: null, ...o }); // plan.list 줄: work·doc 없음
  // 같은 rev: 문서 그대로(열린 목표 판의 몸통이 내려가지 않는다), 일 칸 없음, drive·stalled는 목록 줄 값
  const same = reconnectLanes([row()], old).get(1);
  assert.equal(same.doc, a.doc, '같은 rev면 옛 문서를 잇는다(origin/dev와 같다)');
  assert.equal(same.work, undefined); assert.equal(same.reopened, undefined);
  assert.equal(workChip(same, a.doc.milestones[0].items[0]), null, '다시 붙은 뒤 옛 일 칩이 남지 않는다');
  assert.equal(same.drive, false); assert.equal(same.stalled, null);
  // 다른 rev: 문서도 버린다(지금처럼)
  const other = reconnectLanes([row({ rev: 3 })], old).get(1);
  assert.equal(other.doc, null); assert.equal(other.work, undefined);
  // 새 칸 없는 옛 판의 레인도 같은 rev면 문서를 잇는다
  const plain = laneOf(raw());
  const p2 = reconnectLanes([{ planId: 1, wsKey: 'w', name: '수집', status: 'active', rev: 2, summary: plain.summary, userItems: plain.userItems }], new Map([[1, plain]])).get(1);
  assert.equal(p2.doc, plain.doc);
  for (const k of ['work', 'reopened', 'drive', 'stalled']) assert.equal(p2[k], undefined, k);
  // 목록에 없는 레인은 빠지고, 앞 값이 없으면 줄 그대로
  assert.equal(reconnectLanes([], old).size, 0);
  assert.equal(reconnectLanes([row()], new Map()).get(1).doc, null);
  // 다시 붙지 않은 보통 잇기(같은 rev의 plan.list 줄)는 일 칸도 잇는다
  assert.equal(laneOf(row(), a).work, work);
});

test('일 칩: 여섯 상태, 색 갈래, +n, 최근 것부터, 다시 엶', () => {
  assert.deepEqual(WORK_STATES, LANE_STATES, '판의 상태와 같은 목록');
  const it = (id, who = 'head', done = null) => ({ id, who, done, text: id });
  const one = (state) => ({ state, unitId: 'u', to: 'w1', at: 1, units: [{ unitId: 'u', to: 'w1', state, at: 1 }], reopened: 0 });
  const L = { work: Object.fromEntries(WORK_STATES.map((s, i) => ['M' + i, one(s)])) };
  const tones = WORK_STATES.map((s, i) => workChip(L, it('M' + i)).tone);
  assert.deepEqual(tones, ['run', 'plain', 'run', 'dim', 'bad', 'dim'], 'assigned reported merging merged failed cancelled');
  assert.equal(workChip(L, it('M1', 'user')).tone, 'turn', '사용자 항목의 보고됨은 사람 몫(노랑)');
  assert.equal(workChip(L, it('M1', 'user', { by: 'user' })).tone, 'dim', '체크된 항목의 보고됨은 흐리게');
  assert.equal(workChip(L, it('M3', 'head', { by: 'user' })).tone, 'dim');
  assert.equal(workChip(L, it('M4', 'head', { by: 'user' })).tone, 'bad', '체크됐어도 실패는 문제 색');
  assert.equal(workChip(L, it('M9')), null);
  assert.equal(workChip({ work: { X: { ...one('weird') } } }, it('X')), null, '모르는 상태는 칩 없음');
  const many = { work: { M: { state: 'assigned', unitId: 'c', to: 'w2', at: 30, reopened: 1, units: [{ unitId: 'a', to: 'w1', state: 'failed', at: 10 }, { unitId: 'c', to: 'w2', state: 'assigned', at: 30, reopen: true }, { unitId: 'b', to: 'p7', state: 'cancelled', at: 20 }] } } };
  const c = workChip(many, it('M'));
  assert.equal(c.more, 2); assert.equal(c.reopened, 1); assert.equal(c.to, 'w2');
  assert.deepEqual(c.units.map((u) => u.unitId), ['c', 'b', 'a'], 'title은 최근 것부터 모두');
});

test('기록 다시 읽기 서명: 일 상태가 바뀌면 달라지고, 같은 값의 새 객체면 같다(되풀이 읽기 없음)', () => {
  const w = (s) => ({ 'M1.1': { state: s, units: [{ unitId: 'u1', state: s }] } });
  assert.equal(workSigOf(w('assigned')), workSigOf(w('assigned')));
  assert.notEqual(workSigOf(w('assigned')), workSigOf(w('reported')));
  assert.equal(workSigOf(undefined), ''); assert.equal(workSigOf({}), '');
  // P505: 열린 판의 기록은 rev와 changes를 실은 plan.changed마다(logSeq, store.js putLane) 다시 읽는다(일 상태 서명 짐작을 바꿈. 단위 p505-lib logSeqOf)
  const P = read('Plan.jsx'); assert.match(P, /\[lane\.planId, lane\.rev, lane\.logSeq \|\| 0\]/);
});

test('칩 누름의 세션: ID가 있으면 그것, 없으면 이름이 하나일 때만(짐작하지 않음)', () => {
  const S = [{ sessionId: 'a', name: 'w1' }, { sessionId: 'b', name: 'p2', label: '리뷰' }, { sessionId: 'c', name: 'dup' }, { sessionId: 'd', name: 'x', label: 'dup' }];
  assert.equal(sessionFor(S, { to: 'w1' }), 'a');
  assert.equal(sessionFor(S, { to: '리뷰' }), 'b', '보이는 이름(label)');
  assert.equal(sessionFor(S, { to: 'p2' }), 'b', '주소 이름');
  assert.equal(sessionFor(S, { to: 'dup' }), null, '둘 이상이면 가지 않음');
  assert.equal(sessionFor(S, { to: 'gone' }), null, '판에 없으면 가지 않음');
  assert.equal(sessionFor(S, { to: '?' }), null);
  assert.equal(sessionFor(S, { to: 'dup', sessionId: 'c' }), 'c', '세션 ID가 있으면 그것');
  assert.equal(sessionFor(S, { to: 'w1', sessionId: 'zz' }), null, 'ID의 세션이 판에 없으면 이름으로 짐작하지 않음');
});

test('멈춤·관리자 없음: 칩 표와 접힌 칩의 따로 센 수', () => {
  assert.equal(ownerGone({ owner: null }), true); assert.equal(ownerGone({ owner: { open: false } }), true); assert.equal(ownerGone({ owner: { open: true } }), false);
  assert.deepEqual(stallOf({ stalled: { since: 5, why: 'x' } }), { since: 5, why: 'no_progress' });
  const ls = [laneOf(raw({ planId: 1, stalled: { since: 1, why: 'no_progress' }, drive: true })), laneOf(raw({ planId: 2, no: 2, owner: null, drive: true })), laneOf(raw({ planId: 3, no: 3, owner: { sessionId: 'z', name: 'z', open: false }, drive: false })), laneOf(raw({ planId: 4, no: 4, drive: true }))];
  const r = regionChips(ls, 'w');
  assert.equal(r.folded, true); assert.equal(r.stalled, 1); assert.equal(r.gone, 1, '깨우기를 끈 레인의 닫힌 관리자는 세지 않는다');
  assert.equal(r.chips.find((c) => c.planId === 1).stall.why, 'no_progress');
  assert.equal(r.chips.find((c) => c.planId === 2).gone, true);
  assert.equal(r.chips.find((c) => c.planId === 3).gone, undefined);
  assert.equal(hasDrive(ls[0]), true); assert.equal(hasDrive(ls[2]), true, 'false도 칸이 있으면 스위치');
});

test('레인 카드: 자원·PC 카드가 아니다, 그리는 곳마다 먼저 가른다', () => {
  const lane = { id: 1, kind: 'guard', sessionId: '@lane', question: 'q', guard: { scope: 'lane', planId: 3, no: 2, name: '결제', why: 'orphan', open: true, at: 1 } };
  assert.equal(isLaneCard(lane), true); assert.equal(isPcCard(lane), false);
  assert.equal(isPcCard({ ...lane, sessionId: '@pc' }), false, '세션 ID가 @pc여도 scope lane이면 레인 카드');
  assert.equal(isLaneCard({ kind: 'guard', sessionId: '@pc', guard: { scope: 'pc' } }), false);
  assert.equal(isPcCard({ kind: 'guard', sessionId: '@pc', guard: { scope: 'pc' } }), true);
  assert.equal(isLaneCard({ kind: 'guard', sessionId: 's', guard: { kind: 'suspect' } }), false);
  assert.equal(isLaneCard({ kind: 'decide', guard: { scope: 'lane' } }), false);
  assert.deepEqual(laneCardView(lane), { planId: 3, no: 2, name: '결제', why: 'orphan', changes: [], n: 0 }); // P505: 바뀐 것 목록(약해진 계약)은 없으면 빈 것
  assert.equal(laneCardView({ guard: { scope: 'lane', why: '??' } }).why, 'no_progress');
  const D = read('Decisions.jsx'), M = read('MobileApp.jsx');
  const row = D.slice(D.indexOf('export function DecisionRow'));
  assert.ok(row.indexOf('isLaneCard(d) ? <LaneBody') >= 0 && row.indexOf('isLaneCard(d) ? <LaneBody') < row.indexOf('<GuardBody'), '몸통: 레인 카드가 GuardBody보다 먼저');
  assert.ok(row.indexOf('isLaneCard(d) ? laneQ') < row.indexOf("t('guard.cardQ')"), '물음: 레인 카드가 폭주 문구보다 먼저');
  const head = D.slice(D.indexOf('function CardHead'), D.indexOf('function TimingTag'));
  assert.ok(head.indexOf('isLaneCard(d)') < head.indexOf('decision-go'), '머리: 레인 카드는 가기 단추 전에 갈린다');
  const body = D.slice(D.indexOf('function LaneBody'), D.indexOf('export function DecisionRow'));
  assert.doesNotMatch(body, /guard\.act|act\(|onGo/, '레인 카드 몸통은 guard.act·세션 가기를 부르지 않는다');
  assert.match(body, /openPlanBoard\(v\.planId/);
  const later = D.slice(D.indexOf('function LaterRow'), D.indexOf('function LaterSection'));
  assert.match(later, /isLaneCard\(d\) \? ' lane' : ''/, '미룬 레인 카드도 lane 꼴');
  assert.match(later, /isLaneCard\(d\) \? laneQ\(d, t\) : d\.question/, '미룬 레인 카드도 물음 대신 글');
  assert.match(later, /planWork\.laneRaised/);
  const ign = D.slice(D.indexOf('function IgnoreBtn'), D.indexOf('function DecideBody'));
  assert.match(ign, /isLaneCard\(d\) \? t\('planWork\.laneIgnored', laneCardView\(d\)\)/, '레인 카드 무시 알림은 "@" 없이');
  assert.doesNotMatch(translate('ko', 'planWork.laneIgnored', { no: 2, name: '결제' }), /@/);
  assert.doesNotMatch(translate('en', 'planWork.laneIgnored', { no: 2, name: 'pay' }), /@/);
  const card = M.slice(M.indexOf('export function TodoCard'), M.indexOf('function Row('));
  assert.ok(card.includes("mt-mp-todo k-${d.kind} later` + (isLaneCard(d) ? ' lane' : '')"), '휴대폰 미룬 카드도 lane 꼴');
  assert.ok(card.includes("mt-mp-todo k-${d.kind}` + (isLaneCard(d) ? ' lane' : '')"), '휴대폰 할 일 카드 lane 꼴');
  assert.ok(M.indexOf('isLaneCard(d) ? (d.question') >= 0 && M.indexOf('isLaneCard(d) ? (d.question') < M.indexOf("d.kind === 'guard' ? t('guard.cardQ')"), '휴대폰: 레인 카드는 판 글');
});

test('관리자 세션 카드의 레인 칩은 표를 그리지 않는다(영역 머리 칩만)', () => {
  const P = read('Plan.jsx');
  const mgr = P.slice(P.indexOf('export function ManagerChip'), P.indexOf('// ---------- 목표 판'));
  assert.doesNotMatch(mgr, /marks/);
  assert.match(P, /<Chip key=\{c\.planId\} c=\{c\} t=\{t\} onOpen=\{open\} marks \/>/);
});

test('목표 판 머리 줄바꿈은 멈춤 표·깨우기 스위치가 있을 때만(옛 판 머리는 지금처럼 줄어든다)', () => {
  const css = read('styles.css');
  assert.doesNotMatch(css, /\.mt-plan-head \{ flex-wrap: wrap; \}/);
  assert.match(css, /\.mt-plan-head\.wrap \{ flex-wrap: wrap; \}/);
  assert.match(read('Plan.jsx'), /mt-plan-head\$\{stallOf\(lane\) \|\| hasDrive\(lane\) \? ' wrap' : ''\}/);
});

test('CSS: P502 덩어리에 opacity와 바탕 채움이 없다', () => {
  const css = read('styles.css'); const b = css.slice(css.indexOf('/* P502:'));
  assert.ok(b.length > 100);
  assert.doesNotMatch(b, /opacity\s*:/);
  for (const m of b.matchAll(/background:\s*([^;]+);/g)) assert.match(m[1], /transparent|var\(--attn-bg\)/, m[0]);
});

test('두 사전: planWork 열쇠가 같다', () => {
  const flat = (o, p = '') => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? flat(v, p + k + '.') : [p + k]));
  const en = flat(translateDict('en')), ko = flat(translateDict('ko'));
  assert.deepEqual(ko.sort(), en.sort());
  for (const s of WORK_STATES) assert.notEqual(translate('ko', 'planWork.state.' + s), 'planWork.state.' + s);
  for (const w of LANE_WHYS) { assert.match(translate('ko', 'planWork.laneQ.' + w, { no: 2, name: '결제' }), /^레인 #2 결제: /, '레인 이름에 조사를 붙이지 않는다(콜론)'); assert.match(translate('en', 'planWork.laneQ.' + w, { no: 2, name: 'pay' }), /^Lane #2 pay: /); assert.ok(translate('en', 'planWork.laneWhy.' + w).length > 5); }
  assert.equal(translate('ko', 'planWork.state.reported'), '보고됨');
  assert.equal(translate('ko', 'planWork.drive'), '보드가 관리자를 깨움');
});
async function load(l) { return (await import(`../src/renderer/locales/${l}.js`)).default.planWork; }
const DICTS = { en: await load('en'), ko: await load('ko') };
function translateDict(l) { return DICTS[l]; }
