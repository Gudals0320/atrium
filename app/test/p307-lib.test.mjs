// P307: 휴대폰 목표 레인(lib/phone-plan.js): 시트 고르기(목록 → 레인, 하나면 곧바로, 사라진 레인, 모든 프로젝트의 목록), "사용자 것만" 거르기,
// 계단·펼친 마일스톤, 할 일 시트의 목표 판 단추가 휴대폰에서 시트로 가는 길, 두 사전
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { sheetPick, sheetItems, sheetSteps } from '../src/renderer/lib/phone-plan.js';
import { laneOf } from '../src/renderer/lib/plans.js';
import { applyPlanOps, emptyPlan } from '../../backend/src/plan.mjs';
import { translate } from '../src/renderer/lib/i18n.js';

const read = (p) => fs.readFileSync(new URL(`../src/renderer/${p}`, import.meta.url), 'utf8');
const A = { now: 1000, actor: { by: 'lead', via: 'agent' } };
function doc(nUser = 2, extra = []) {
  const ops = [{ op: 'goal', text: 'g' }, { op: 'ms', code: 'M1', title: 'a' }, { op: 'ms', code: 'M2', title: 'b' }, { op: 'itemAdd', ms: 'M1', text: 'm1 일' }, { op: 'itemAdd', ms: 'M2', text: 'head 일' }];
  for (let i = 0; i < nUser; i++) ops.push({ op: 'itemAdd', ms: 'M2', text: '사람 ' + i, who: 'user' });
  ops.push({ op: 'focus', code: 'M2' }, ...extra);
  return applyPlanOps(emptyPlan(), ops, A).doc;
}
const lane = (id, o = {}) => laneOf({ planId: id, wsKey: o.ws || 'w1', workspace: 'shop', no: o.no || id, name: o.name || 'L' + id, status: o.status || 'active', rev: 2, owner: null, doc: o.doc || doc(o.nUser ?? 2, o.extra || []) });

test('시트 고르기: 목록 → 레인, 레인이 하나면 곧바로, planId로 열기(할 일 시트), 사라진 레인이면 목록', () => {
  const ls = [lane(1, { name: '수집' }), lane(2, { name: '결제' }), lane(3, { name: '옛', status: 'archived' }), lane(9, { ws: 'w2' })];
  assert.equal(sheetPick(ls, null), null);
  const list = sheetPick(ls, { wsKey: 'w1', planId: null });
  assert.equal(list.mode, 'list');
  assert.deepEqual(list.chips.map((c) => c.name), ['수집', '결제'], '보관 레인은 목록에 없다');
  const l2 = sheetPick(ls, { wsKey: 'w1', planId: 2 });
  assert.equal(l2.mode, 'lane');
  assert.equal(l2.lane.name, '결제');
  assert.equal(l2.back, true, '레인이 여럿이면 목록으로 돌아가는 단추');
  const solo = sheetPick(ls, { wsKey: 'w2', planId: null });
  assert.equal(solo.mode, 'lane', '레인 하나면 목록 없이 그 레인');
  assert.equal(solo.back, false);
  const fromCard = sheetPick(ls, { wsKey: null, planId: '9' });
  assert.equal(fromCard.mode, 'lane', '할 일 카드는 planId만 알아도 연다(번호·글 둘 다)');
  assert.equal(fromCard.wsKey, 'w2');
  const gone = sheetPick(ls, { wsKey: 'w1', planId: 77 });
  assert.equal(gone.mode, 'list', '사라진 레인이면 목록');
  const arch = sheetPick(ls, { wsKey: 'w1', planId: 3 });
  assert.equal(arch.mode, 'lane', '보관 레인도 planId로는 연다');
  assert.equal(sheetPick([], { wsKey: 'w1', planId: null }).chips.length, 0);
});

test('시트 고르기: 프로젝트를 고르지 않으면 모든 프로젝트의 레인 목록(보관은 빼고, 칩마다 자기 프로젝트), 거기서 연 레인은 뒤로가 있다', () => {
  const ls = [lane(1, { name: '수집' }), lane(9, { ws: 'w2', name: '배포' }), lane(2, { name: '결제' }), lane(3, { name: '옛', status: 'archived' }), lane(8, { ws: 'w3', name: '옛2', status: 'archived' })];
  const v = sheetPick(ls, { wsKey: null, planId: null });
  assert.equal(v.mode, 'list'); assert.equal(v.wsKey, null);
  assert.deepEqual(v.chips.map((c) => [c.wsKey, c.name]), [['w1', '수집'], ['w1', '결제'], ['w2', '배포']]);
  // 레인이 하나뿐인 프로젝트도 이 목록에서 열면 목록으로 돌아간다
  const one = sheetPick(ls, { wsKey: null, planId: 9, all: true });
  assert.equal(one.mode, 'lane'); assert.equal(one.wsKey, 'w2'); assert.equal(one.back, true);
  assert.equal(sheetPick(ls, { wsKey: 'w2', planId: 9 }).back, false, '그 목록에서 연 것이 아니면 그대로');
  const gone = sheetPick(ls, { wsKey: null, planId: 77, all: true });
  assert.equal(gone.mode, 'list', '사라진 레인이면 모든 목록으로'); assert.equal(gone.chips.length, 3);
  const many = Array.from({ length: 12 }, (_, i) => lane(i + 1, { ws: 'w' + (i % 2) }));
  assert.equal(sheetPick(many, { wsKey: null, planId: null }).chips.length, 12, '접지 않는다');
  assert.deepEqual(sheetPick([], { wsKey: null, planId: null }).chips, []);
  assert.deepEqual(sheetPick([lane(1), lane(2)], { wsKey: 'w1', planId: null }).chips.map((c) => 'wsKey' in c), [false, false], '프로젝트 하나의 목록은 칩에 싣지 않는다');
});

test('사용자 것만 거르기와 계단', () => {
  const d = doc(2, [{ op: 'check', ids: ['M2.2'] }]);
  const { steps, ms } = sheetSteps(d);
  assert.equal(ms.code, 'M2', '고른 것이 없으면 focus');
  assert.deepEqual(steps.map((s) => [s.code, s.done, s.total, s.focus, s.open]), [['M1', 0, 1, false, false], ['M2', 1, 3, true, true]]);
  assert.equal(sheetItems(ms).length, 3);
  assert.deepEqual(sheetItems(ms, true).map((x) => x.id), ['M2.2', 'M2.3'], '사용자 것만(체크한 것도 남긴다)');
  assert.equal(sheetSteps(d, 'M1').ms.code, 'M1');
  assert.equal(sheetSteps(d, 'M1').steps[0].open, true);
  assert.deepEqual(sheetItems(null), []);
  assert.deepEqual(sheetSteps(null).steps, []);
});

test('연결: 휴대폰 머리줄의 레인 단추(모든 목록), 휴대폰 뿌리의 시트, 할 일 카드의 목표 판 → openPlanBoard', () => {
  const ph = read('Phone.jsx'), pp = read('PhonePlan.jsx');
  assert.match(ph, /lanes > 0 && \(\s*<button [^>]*data-action="phone-lanes"[^\n]*onClick=\{\(\) => openPhonePlan\(null\)\}>/, '레인이 있을 때만 단추');
  assert.match(ph, /l\.status !== 'archived'\)\.length/, '보관 레인은 세지 않는다');
  assert.match(ph, /<PhonePlanSheet \/>/);
  assert.match(pp, /openPhonePlan\(v\.wsKey, c\.planId, !v\.wsKey\)/, '모든 목록에서 연 레인은 그것을 안다');
  assert.match(pp, /openPhonePlan\(sheet\.all \? null : v\.wsKey\)/, '뒤로 = 연 목록');
  const plan = read('Plan.jsx');
  assert.equal((plan.match(/openPlanBoard\((c|m)\.planId, e\.currentTarget\)/g) || []).length, 3, '실행 카드·사람 몫 기준 카드(P505)와 n개 더 줄');
  const st = read('store.js');
  assert.match(st, /export function openPlanBoard\(planId, anchor = null\) \{\r?\n  if \(phonePlanHosts > 0\)/);
});

test('두 사전에 휴대폰 목표 글', async () => {
  const ko = (await import('../src/renderer/locales/ko.js')).default;
  const en = (await import('../src/renderer/locales/en.js')).default;
  for (const k of Object.keys(ko.phonePlan)) assert.ok(en.phonePlan[k], 'en ' + k);
  for (const k of Object.keys(en.phonePlan)) assert.ok(ko.phonePlan[k], 'ko ' + k);
  assert.equal(translate('ko', 'phonePlan.lanes', { n: 3 }), '목표 레인 3');
  assert.equal(translate('en', 'phonePlan.userOnly'), 'Mine only');
  assert.equal(translate('ko', 'phonePlan.userOnly'), '사용자 것만');
});
