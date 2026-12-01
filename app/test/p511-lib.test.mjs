// P511 단위 시험: 목표 판 줄이기(기준 한 줄·실패 메모·묻는 줄), 걷은 것(계약 덩이·합의·약해진 계약 카드·검증 봇)이 창에 남지 않음,
// 모르는 까닭의 레인 카드, 병합 봇 저장소별 표의 병합 전 확인·모델·노력(판 P510 이름 약속: merger.configs 줄의 review·model·effort).
// 거절 시험마다 허용 짝을 둔다. 창 시험은 app/test/e2e/p511-slim.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as plans from '../src/renderer/lib/plans.js';
import { critInlineNote, critAsksUser, critAskKey, askedAt, WORK_STATES, workChip } from '../src/renderer/lib/plans.js';
import { laneCardView, LANE_WHYS } from '../src/renderer/lib/guard.js';
import { mergeHasReview, reviewFieldOf, mergeRows } from '../src/renderer/lib/bots.js';
import { FALLBACK_AGENTS } from '../src/renderer/lib/agents.js';
import ko from '../src/renderer/locales/ko.js';
import en from '../src/renderer/locales/en.js';

const SRC = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', 'src', 'renderer');
const read = (f) => fs.readFileSync(path.join(SRC, f), 'utf8');
const crit = (id, o = {}) => ({ id, text: 't ' + id, check: 'c', who: 'head', state: 'open', evidence: [], by: null, at: null, self: false, note: null, ...o });

test('기준 줄 안의 메모: 실패·막힘의 메모만(다른 상태의 메모는 펼친 곳에)', () => {
  assert.equal(critInlineNote(crit('a', { state: 'fail', note: '두 번 갔다' })), '두 번 갔다');
  assert.equal(critInlineNote(crit('a', { state: 'blocked', note: '키가 없다' })), '키가 없다');
  assert.equal(critInlineNote(crit('a', { state: 'pass', note: '확인함' })), null, '통과 메모는 줄 밖');
  assert.equal(critInlineNote(crit('a', { state: 'open', note: 'x' })), null);
  assert.equal(critInlineNote(crit('a', { state: 'fail', note: '   ' })), null, '빈 메모는 줄을 늘리지 않는다');
  assert.equal(critInlineNote(null), null);
});

test('묻는 줄(사람 몫·요청 옴)만 글을 줄이지 않고 요청 글·근거를 줄 안에: CSS와 줄의 갈래', () => {
  const css = read('styles.css');
  assert.match(css, /\.mt-plan-crit:not\(\.open\):not\(\.asking\) \.mt-plan-ct \{ white-space: nowrap; overflow: hidden; text-overflow: ellipsis; \}/, '묻지 않는 줄은 한 줄 말줄임, 묻는 줄·펼친 줄은 아님');
  assert.match(css, /\.mt-plan-imemo:not\(\.open\) \{ white-space: nowrap; overflow: hidden; text-overflow: ellipsis; \}/, '항목 메모 한 줄');
  const p = read('Plan.jsx');
  const row = p.slice(p.indexOf('export function Crit('), p.indexOf('// 근거 파일이 있는지 창 main'));
  assert.match(row, /\$\{ask \? ' asking' : ''\}/, '묻는 줄 표(asking)는 단추가 보일 때(ask = 요청 옴 && 읽기 전용 아님)');
  assert.match(row, /\{ask && rd && rd\.note \? <span[^>]*data-role="plan-crit-ready"/, '묻는 줄은 요청 글을 줄 안에');
  assert.match(row, /\{ask && evs\.length \? <span[^>]*data-role="plan-crit-evidence"/, '묻는 줄은 근거를 줄 안에');
  assert.match(row, /\{open \? \(\s*<span className="mt-plan-cmore"/, '확인 방법·누가·언제는 펼친 곳에만');
  assert.ok(row.indexOf("data-role=\"plan-crit-check\"") > row.indexOf('mt-plan-cmore'), '확인 방법은 펼친 곳 안');
  // 허용 짝: 요청 온 사람 몫 기준은 묻고, 요청 전·관리자 몫은 묻지 않는다
  assert.equal(critAsksUser(crit('a', { who: 'user', ready: { at: 1, by: 'lead' } })), true);
  assert.equal(critAsksUser(crit('a', { who: 'user' })), false);
  assert.equal(critAsksUser(crit('a', { ready: { at: 1, by: 'lead' } })), false);
});

test('A1 그대로: 한 번 더 묻는 상태는 레인·기준·요청 시각에 묶인다(합의 쪽 T3·T4는 합의 단추와 함께 걷었다)', () => {
  const c = crit('M1.c1', { who: 'user', ready: { at: 900, by: 'lead' } });
  const st = { key: critAskKey(1, c), at: 100 };
  assert.equal(askedAt(st, critAskKey(1, c)), 100, '같은 대상이면 남는다(다시 붙어도)');
  assert.equal(askedAt(st, critAskKey(2, c)), null, 'T1 다른 레인의 같은 ID');
  assert.equal(askedAt(st, critAskKey(1, { ...c, ready: { at: 901, by: 'lead' } })), null, 'T2 다시 온 요청');
});

test('계약·합의가 창에 남지 않는다: 셈 함수·사전 열쇠·그리는 곳', () => {
  for (const k of ['contractOf', 'BOUND_KINDS', 'vetoOp', 'unvetoOp', 'agreeCardFor', 'agreeAnswerOf', 'agreeSummary', 'AGREE_ANSWERS', 'agreeAskKey']) assert.equal(k in plans, false, k);
  for (const d of [ko, en]) {
    for (const k of ['head', 'notAgreed', 'agreed', 'kind', 'stop', 'veto', 'vetoed', 'undo', 'what', 'why', 'noWhy', 'agree', 'agreeQ', 'agreeParts', 'agreeConfirm', 'agreeSent', 'agreeWait']) assert.equal(k in d.planContract, false, 'planContract.' + k);
    assert.equal('weakened' in d.planWork.laneQ, false); assert.equal('weakened' in d.planWork.laneWhy, false);
    // 허용 짝: 남는 기준 글은 그대로
    for (const k of ['state', 'check', 'beforeAsk', 'ready', 'readyNote', 'okConfirm', 'finishQ', 'closedWhy']) assert.ok(k in d.planContract, 'planContract.' + k);
  }
  for (const f of ['Plan.jsx', 'PhonePlan.jsx', 'Decisions.jsx', 'MobileApp.jsx', 'lib/guard.js', 'styles.css', 'mobile.css']) {
    const s = read(f);
    assert.ok(!/plan-contract|plan-agree|bound-veto|lane-changes|agreeLaneOf|LaneChanges|\.bounds\b|doc\.agreed|doc\.stop/.test(s), f);
  }
});

test('약해진 계약 카드(옛 판) 같은 모르는 까닭: 다른 까닭의 글을 빌리지 않는다(판이 쓴 물음만, 까닭 줄 없음)', () => {
  assert.deepEqual(LANE_WHYS, ['no_progress', 'cap', 'orphan']);
  assert.equal(laneCardView({ kind: 'guard', guard: { scope: 'lane', why: 'weakened', no: 2, name: '결제' } }).why, null);
  assert.equal(laneCardView({ kind: 'guard', guard: { scope: 'lane' } }).why, null);
  assert.equal(laneCardView({ kind: 'guard', guard: { scope: 'lane', why: 'cap' } }).why, 'cap', '아는 까닭은 그대로');
  const dec = read('Decisions.jsx'), mob = read('MobileApp.jsx');
  assert.match(dec, /export const laneQ = \(d, t\) => \{ const v = laneCardView\(d\); return d\.question && String\(d\.question\)\.trim\(\) \? d\.question : t\(v\.why \? `planWork\.laneQ\.\$\{v\.why\}` : 'planWork\.laneName', v\); \};/);
  assert.match(dec, /\{v\.why \? <div className="mt-guard-why" data-role="lane-why">/, '까닭 줄은 아는 까닭일 때만');
  assert.match(mob, /t\(laneCardView\(d\)\.why \? `planWork\.laneQ\.\$\{laneCardView\(d\)\.why\}` : 'planWork\.laneName', laneCardView\(d\)\)/, '휴대폰도 같은 규칙');
  for (const d of [ko, en]) assert.match(d.planWork.laneName, /\{no\}.*\{name\}/);
});

test('검증 봇이 창에 남지 않는다: 파일·판 API·사전·봇 표·칩 상태', () => {
  assert.ok(!fs.existsSync(path.join(SRC, 'Checker.jsx')) && !fs.existsSync(path.join(SRC, 'lib', 'checker.js')));
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name === 'locales' ? [] : walk(path.join(dir, e.name))) : /\.(jsx?|css)$/.test(e.name) ? [path.join(dir, e.name)] : []));
  for (const f of walk(SRC)) assert.ok(!/checker|Checker/.test(fs.readFileSync(f, 'utf8')), path.relative(SRC, f));
  for (const d of [ko, en]) { assert.equal('checker' in d, false); assert.equal('checker' in d.bots.name, false); assert.equal('checking' in d.planWork.state, false); }
  assert.deepEqual(FALLBACK_AGENTS.map((a) => a.id), ['merge', 'todoTidy']);
  assert.equal(WORK_STATES.includes('checking'), false);
  // 허용 짝: 병합 봇이 돌려보낸 일의 칩은 남는다
  const lane = (state) => ({ work: { 'M1.1': { state, to: 'w1', at: 1, check: { round: 1, rounds: 1 } } } });
  assert.equal(workChip(lane('checking'), { id: 'M1.1', who: 'head' }), null);
  assert.equal(workChip(lane('fixing'), { id: 'M1.1', who: 'head' }).state, 'fixing');
  assert.equal(workChip(lane('held'), { id: 'M1.1', who: 'head' }).tone, 'held');
  for (const d of [ko, en]) for (const k of ['roundTitle', 'fixingTitle', 'heldTitle']) assert.ok(d.planWork[k], k);
  assert.match(ko.planWork.fixingTitle, /^병합 봇이/); assert.match(ko.planWork.heldTitle, /^맡긴 세션이/);
});

test('병합 봇 저장소별 표: 판이 review 칸을 줄 때만 세 칸(옛 판은 그대로), 칸 값 검사', () => {
  const ws = (o = {}) => ({ workspace: 'w', target: '', where: 'worktree', push: false, guide: '', answer: 'ask', source: 'default', problems: [], ...o });
  assert.equal(mergeHasReview({ workspaces: [ws()] }), false, '옛 판(review 칸 없음)');
  assert.equal(mergeHasReview(null), false);
  assert.equal(mergeHasReview({ workspaces: [] }), false);
  assert.equal(mergeHasReview({ workspaces: [ws({ review: false, model: null, effort: null })] }), true, '새 판(끔이어도 칸이 있다)');
  assert.deepEqual(mergeRows({ workspaces: [ws({ review: true, model: 'm', effort: 'xhigh' })] }, [])[0].review, true);
  assert.deepEqual(reviewFieldOf('review', true), { value: true });
  assert.deepEqual(reviewFieldOf('review', false), { value: false });
  assert.ok(reviewFieldOf('review', 'on').error);
  assert.deepEqual(reviewFieldOf('model', ''), { value: null }, '빈 모델 = 병합 봇 설정 따름(null)');
  assert.deepEqual(reviewFieldOf('model', ' claude-sonnet-5-5 '), { value: 'claude-sonnet-5-5' });
  assert.ok(reviewFieldOf('model', 'a b').error);
  assert.deepEqual(reviewFieldOf('effort', '', ['high', 'xhigh']), { value: null });
  assert.deepEqual(reviewFieldOf('effort', 'xhigh', ['high', 'xhigh']), { value: 'xhigh' });
  assert.ok(reviewFieldOf('effort', 'max', ['high', 'xhigh']).error, '그 하네스가 받지 않는 노력');
  assert.ok(reviewFieldOf('nope', 1).error);
  const b = read('Bots.jsx');
  assert.match(b, /api\.call\('merger\.config\.set', \{ workspace: r\.workspace, patch: \{ \[field\]: v\.value \} \}\)/, '맞는 API, 맞는 인자');
  assert.match(b, /\{review \? <tr className="mt-bot-review"/, '판이 칸을 줄 때만');
});

test('사전: mergeReview 두 사전이 같은 열쇠, 낱말(병합 봇, "합치기" 없음)', () => {
  const keys = (o, p = '') => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? keys(v, p + k + '.') : [p + k])).sort();
  assert.deepEqual(keys(ko.mergeReview), keys(en.mergeReview));
  assert.equal(ko.mergeReview.col.review, '병합 전 확인'); assert.equal(en.mergeReview.col.review, 'Review before merge');
  assert.equal(ko.mergeReview.note, '켠 저장소의 병합 봇은 병합하기 전에 지시와 변경을 한 번 견주고, 고칠 것은 워커에게 돌려보냅니다.');
  for (const s of [ko.mergeReview.note, ko.planWork.fixingTitle, ko.planWork.heldTitle, ko.planWork.roundTitle]) { assert.ok(!/합치|합침|merger/.test(s), s); }
});
