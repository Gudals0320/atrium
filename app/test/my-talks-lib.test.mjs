// "내 대화" 화면의 셈(lib/my-talks.js): 상태 차례, 칸 나누기, 밀기, 살려 둘 칸, 쓰던 글, 고정 옮기기
import test from 'node:test';
import assert from 'node:assert/strict';
import { bossOf, crewCounts, talksOf, talkRows, talkCard, talkState, dragMax, rowUnder, ROW_DEAD, sendFace, longestTurn, talkLayout, PER, spot, rowLen, inSlot, slotAt, slideTo, nearSlot, snapTo, flingTo, glideMs, coverOf, readDrafts, putDraft, DRAFT_KEEP_MS, DRAFTS_MAX, stripCols, rubber, pinsToStar, CHANNEL_MAX } from '../src/renderer/lib/my-talks.js';
import { isFinished } from '../src/renderer/lib/finished.js';
import { tierOf } from '../src/renderer/lib/overview.js';
import { stateWords, tileWord, bgTip, nowLine } from '../src/renderer/lib/talk-text.js';
import { toneOf, homeOf } from '../src/renderer/lib/mobile.js';
import { liveFromRow } from '../src/renderer/lib/phone-row.js';
import { inboxOf } from '../src/renderer/lib/faces.js';
import { seenTargets } from '../src/renderer/lib/p255.js';
import { buildRows, sidebarOrder, bucketOf } from '../src/renderer/lib/sidebar-tree.js';

const WS = [{ key: 'z', name: 'zebra' }, { key: 'm', name: 'mail' }, { key: 'a', name: 'alpha' }, { key: 'r', name: 'research' }], GR = [{ id: 'g2', name: '리서치', members: ['r', 'z'] }, { id: 'g1', name: '제품', members: ['m'] }];
const SS = [['s-a', 'a', 1], ['s10', 'z', 1], ['s9', 'z', 1], ['r1', 'r', 0], ['r1-kid', 'r', 1, 'r1'], ['r0', 'r', 1], ['m1', 'm', 1], ['lost', 'gone', 1], ['s8', 'z', 0]].map(([name, workspaceKey, c, p]) => ({ sessionId: 'id-' + name, name, workspaceKey, channel: !!c, state: 'ready', parentSessionId: p ? 'id-' + p : null }));
test('서는 세션과 차례: ★만, 사이드바의 그룹 → 워크스페이스 → 세션 차례 그대로', () => {
  const at = (g) => talkRows(SS, { workspaces: WS, groups: g }).map((x) => `${x.group ? x.group.id : '-'}:${x.s.name}`);
  assert.deepEqual(at(GR), ['g2:r0', 'g2:r1-kid', 'g2:s9', 'g2:s10', 'g1:m1', '-:s-a', '-:lost'], '하위 세션은 ★가 아닌 부모의 자리에, 모르는 워크스페이스는 뒤에');
  assert.deepEqual(at([GR[1], GR[0]]).slice(0, 2), ['g1:m1', 'g2:r0'], '그룹 차례를 바꾸면 곧바로'); assert.deepEqual(at([]).map((x) => x.slice(2)), ['s-a', 'm1', 'r0', 'r1-kid', 's9', 's10', 'lost']);
  assert.deepEqual(talksOf(SS).length, 7, '워크스페이스를 아직 몰라도 모두 선다');
});
test('사이드바가 그리는 차례와 같다(접힘·거르기 없음)', () => {
  const side = buildRows({ workspaces: WS, groups: GR, sessions: SS }).rows.filter((r) => r.type === 'session').map((r) => r.s.name);
  assert.deepEqual(sidebarOrder({ workspaces: WS, groups: GR, sessions: SS }).map((x) => x.s.name).filter((x) => x !== 'lost'), side);
});

test('상태: 내 차례 > 작업 중 > 하위 작업 중 > 작업 완료 > 절전 중 > 쉬는 중, 오류는 작업 완료보다 먼저', () => {
  const card = { createdAt: 7 }, k = (s, c) => { const x = talkState(s, c); return x.why ? x.k + ':' + x.why : x.k; };
  assert.equal(k({ state: 'waiting', ask: { since: 3 }, unseen: true }), 'turn:ask'); assert.equal(talkState({ state: 'waiting', ask: { since: 3 } }).at, 3);
  assert.equal(k({ state: 'trust_wait' }), 'turn:ask');
  assert.equal(k({ state: 'error', error: { at: 4 }, unseen: true }), 'turn:error');
  assert.equal(k({ state: 'working' }, card), 'turn:card', '일하는 중에도 열린 카드는 내 차례(캔버스의 할 일 배지와 같다)');
  assert.equal(k({ state: 'sleeping', unseen: true }, card), 'turn:card');
  assert.equal(k({ state: 'working', unseen: true, turn: { startedAt: 5 } }), 'work'); assert.equal(talkState({ state: 'working', turnAt: 6 }).at, 6, '휴대폰 줄은 turnAt');
  assert.equal(k({ state: 'waiting', askRoute: { parent: 'p', escalated: false } }), 'work', '부모가 처리 중인 하위 질문'); assert.equal(k({ state: 'waiting', held: { parent: 'p' } }), 'work');
  assert.equal(k({ state: 'sleeping', waking: true }), 'work');
  assert.equal(k({ state: 'sleeping', unseen: true, lastAnswerAt: 8 }), 'done', '★가 아니면 안 본 답'); const star = { channel: true, state: 'sleeping', doneAt: 9, lastAnswerAt: 8 };
  assert.deepEqual(talkState(star), { k: 'done', at: 9 }, '작업 완료는 절전 중보다 먼저, 때는 끝난 때'); assert.equal(k({ ...star, doneAt: undefined, unseen: true }), 'sleep', '★는 안 본 답이 아니라 doneAt을 본다'); assert.equal(k({ ...star, state: 'working', doneAt: null }), 'work'); assert.equal(k({ ...star, state: 'error' }), 'turn:error'); assert.equal(k(star, card), 'turn:card');
  assert.equal(k({ state: 'sleeping' }), 'sleep'); assert.equal(k({ state: 'ready', lastAnswerAt: 2 }), 'idle'); assert.equal(k({ state: 'exited', unseen: true }), 'off'); assert.equal(k(null), 'off');
});

test('하위 작업 중: 작업 중 다음, 작업 완료 앞. 일하는 자손만 세고 동료는 세지 않는다', () => {
  const k = (s, card, crew) => talkState(s, card, crew).k, idle = { state: 'ready', lastAnswerAt: 1 };
  assert.equal(k(idle, null, 1), 'crew'); assert.equal(k({ state: 'sleeping' }, null, 2), 'crew'); assert.deepEqual(talkState({ ...idle, channel: true, hold: { k: 'crew', n: 2 } }), { k: 'crew', n: 2, at: null }, '★는 판이 실은 수'); assert.equal(k({ ...idle, channel: true, doneAt: 3 }, null, 1), 'done', '★는 화면에서 다시 세지 않는다'); assert.equal(k({ state: 'working' }, null, 1), 'work'); assert.equal(k(idle, { createdAt: 1 }, 1), 'turn'); assert.equal(k({ state: 'error' }, null, 1), 'turn'); assert.equal(k({ state: 'exited' }, null, 1), 'off'); assert.equal(k(idle, null, 0), 'idle'); assert.equal(k(idle, null, undefined), 'idle');
  const kid = (id, up, state, more) => ({ sessionId: id, parentSessionId: up, state, ...more }), of = (l) => Object.fromEntries(crewCounts(l));
  const list = [kid('lead', null, 'sleeping'), kid('mid', 'lead', 'ready'), kid('deep', 'mid', 'working')];
  assert.deepEqual(of(list), { mid: 1, lead: 1 }, '몇 단계 아래든'); assert.deepEqual(of(list.map((s) => (s.sessionId === 'deep' ? { ...s, state: 'ready' } : s))), {}, '하위의 소식만으로 꺼진다');
  for (const state of ['waiting', 'trust_wait', 'sleeping', 'ready', 'error']) assert.deepEqual(of([kid('a', null, 'ready'), kid('b', 'a', state)]), {}, state);
  assert.deepEqual(of([kid('a', 'b', 'working'), kid('b', 'a', 'ready')]), { b: 1 }, '고리에서도 끝난다');
  assert.equal(bossOf({ parentSessionId: 'a', branch: { child: false, parentSessionId: null } }), null, '동료'); assert.equal(bossOf({ parentSessionId: null, branch: { child: true, parentSessionId: 'x' } }), 'x', '사람이 하위로 이은 세션'); assert.equal(bossOf({ parentSessionId: 'a', up: null, branch: 'main' }), null, '휴대폰 줄의 동료(branch는 git 브랜치)'); assert.equal(bossOf({ parentSessionId: 'a', branch: 'main' }), 'a');
});

test('카드 고르기, 가장 오래 기다린 것', () => {
  const C = [{ id: 1, sessionId: 'a', kind: 'do', createdAt: 1 }, { id: 2, sessionId: 'a', kind: 'check', createdAt: 5 }, { id: 3, sessionId: 'a', kind: 'decide', createdAt: 3, deferred: true }, { id: 4, sessionId: 'b', kind: 'decide', createdAt: 2 }];
  assert.equal(talkCard(C, 'a').id, 2); assert.equal(talkCard(C, 'z'), null);
  assert.equal(longestTurn([{ k: 'new', at: 1 }, { k: 'turn', at: 9 }, { k: 'turn', at: 4 }, { k: 'turn', at: null }]), 2); assert.equal(longestTurn([{ k: 'idle' }]), -1);
});

test('칸 나누기: 넷까지, 270보다 좁아질 때만 적게. 위 단추는 176이 안 되면 고른 두 줄', () => {
  const L = (n, w) => { const x = talkLayout(n, w); return [x.per, x.all, x.rows, x.cols]; };
  assert.deepEqual(L(0, 1440), [1, true, 1, 1]); assert.deepEqual(L(3, 1920), [3, true, 1, 3]); assert.deepEqual(L(4, 1100), [4, true, 1, 4]);
  assert.deepEqual(L(5, 1920), [4, false, 1, 5]); assert.deepEqual(L(5, 2560), [4, false, 1, 5], '넓어도 다섯은 없다'); assert.deepEqual(L(9, 1920), [4, false, 1, 9]);
  assert.deepEqual(L(9, 1440), [4, false, 2, 5]); assert.deepEqual(L(16, 1920), [4, false, 2, 8]); assert.deepEqual(L(16, 1100), [4, false, 2, 8]); assert.deepEqual(L(16, 2560), [4, false, 2, 8]);
  assert.deepEqual(L(24, 1920), [4, false, 3, 8]); assert.deepEqual(L(24, 1440), [4, false, 3, 8]); assert.deepEqual(L(24, 1100), [4, false, 3, 8], '좁아도 세 줄'); assert.deepEqual(L(24, 2560), [4, false, 2, 12]); assert.deepEqual(L(17, 1440), [4, false, 3, 6]);
  assert.deepEqual(L(7, 1100), [4, false, 1, 7], '둘째 줄이 넷보다 짧아지면 한 줄'); assert.deepEqual(L(9, 1000), [3, false, 2, 5]);
  for (let n = 1; n <= CHANNEL_MAX; n++) for (let w = 300; w <= 2600; w += 50) { const x = talkLayout(n, w); assert.ok(x.all || n - (x.rows - 1) * x.cols >= x.per, `마지막 줄에도 올가미가 든다 ${n} ${w}`); assert.ok(x.per <= PER); }
});

test('올가미의 자리: 줄을 넘지 않고, 마지막 단추에서 멈추고, 가장 조금 움직인다', () => {
  // 아홉: 5 + 4, 넷씩
  assert.equal(slotAt(0.4, 0.2, 4, 9, 5), 0); assert.equal(slotAt(0.6, 0, 4, 9, 5), 1); assert.equal(slotAt(1, 0.7, 4, 9, 5), 5, '둘째 줄은 넷뿐이라 첫 칸'); assert.equal(slotAt(9, 9, 4, 9, 5), 5);
  assert.equal(slotAt(3.6, 1, 4, 16, 8), 12); assert.equal(slotAt(7, 0, 4, 16, 8), 4);
  assert.equal(slideTo(5, 0, 3, 8), 3); assert.equal(slideTo(1, 3, 3, 8), 1); assert.equal(slideTo(4, 3, 3, 8), 3); assert.equal(slideTo(7, 0, 3, 8), 5);
  assert.equal(slideTo(4, 0, 4, 9, 5), 1); assert.equal(slideTo(5, 1, 4, 9, 5), 5); assert.equal(slideTo(11, 2, 4, 16, 8), 10, '줄만 바뀌고 칸은 지킨다'); assert.equal(slideTo(15, 2, 4, 16, 8), 12); assert.equal(slideTo(0, 12, 4, 16, 8), 0);
  assert.equal(slotAt(...Object.values(spot(3, 5)), 4, 9, 5), 1, '줄이 나뉘어 못 서는 자리는 당긴다'); assert.equal(rowLen(1, 9, 5), 4); assert.equal(rowLen(2, 9, 5), 0);
  assert.equal(inSlot(4, 1, 4), true); assert.equal(inSlot(5, 1, 4), false);
  assert.deepEqual([...Array(9).keys()].filter((i) => nearSlot(i, 1, 4, 5)), [0, 1, 2, 3, 4], '아래 줄의 이웃 번호는 옆 칸이 아니다'); assert.deepEqual([...Array(9).keys()].filter((i) => nearSlot(i, 2, 3, 9)), [1, 2, 3, 4, 5]);
  assert.equal(snapTo(1.2, 1, 3, 8), 2); assert.equal(snapTo(0.8, 1, 3, 8), 0); assert.equal(snapTo(1.03, 1, 3, 8), 1); assert.equal(snapTo(6, 5, 3, 8), 5);
  assert.equal(flingTo(1.2, -0.5, 3, 8), 2); assert.equal(flingTo(1.2, 0.5, 3, 8), 1); assert.equal(flingTo(1.6, 0, 3, 8), 2); assert.equal(glideMs(1), 310); assert.equal(glideMs(99), 520);
  assert.deepEqual(coverOf(1, 1.25, 2), { l: 0.25, r: 0, v: 0.75 }); assert.equal(coverOf(5, 0, 2).v, 0);
});

test('스스로 이어 갈 ★ 세션(판의 hold): 내 차례 > 작업 중 > 하위 > 한도·예약 > 작업 완료. 말과 남은 시간, 오류로 보이지 않는 한도 대기', () => {
  const T = (k, p) => (p ? `${k}(${p.d ?? p.n})` : k), now = 10_000_000, rest = { sessionId: 'a', channel: true, state: 'ready', lastAnswerAt: 1 }, k = (hold, o = {}, c) => talkState({ ...rest, hold, ...o }, c).k;
  for (const why of ['queue', 'agent', 'waking']) { const st = talkState({ ...rest, hold: { k: 'work', why } }); assert.equal(st.k, 'work'); assert.equal(nowLine({ ...rest }, st, null, T), 'talks.hold.' + why); }
  assert.equal(k({ k: 'sched', until: 5 }), 'sched'); assert.equal(k({ k: 'sched', until: 5 }, { state: 'sleeping' }), 'sched', '절전 중보다 먼저'); assert.equal(k({ k: 'work', why: 'queue' }, {}, { createdAt: 1 }), 'turn', '열린 카드가 먼저'); assert.equal(k({ k: 'sched' }, { state: 'waiting' }), 'turn');
  const lim = { ...rest, state: 'error', error: { type: 'rate_limit' }, hold: { k: 'limit', until: now + 90 * 60000 } }; assert.equal(talkState(lim).k, 'limit'); assert.equal(talkState({ ...lim, hold: null }).k, 'turn', '풀린 뒤에도 그대로면 내 차례');
  assert.deepEqual(stateWords(talkState(lim), now, T), { word: 'talks.st.limit', time: 'talks.left(talks.hour(1))' }); assert.equal(stateWords({ k: 'sched', until: now + 119000 }, now, T).time, 'talks.left(talks.min(2))'); assert.equal(stateWords({ k: 'sched', until: now - 5 }, now, T).time, 'talks.left(talks.min(1))'); assert.equal(stateWords({ k: 'sched', until: null, at: null }, now, T).time, '', '때를 모르는 예약'); assert.equal(tileWord({ k: 'limit' }, T), 'talks.st.limit');
  assert.equal(toneOf(lim), 'ready'); assert.equal(toneOf({ ...lim, hold: null }), 'error'); assert.deepEqual([inboxOf([lim]).problems.length, inboxOf([{ ...lim, hold: null }]).problems.length], [0, 1]);
  assert.deepEqual(liveFromRow({ sessionId: 'a', state: 'ready', hold: { k: 'crew', n: 1 } }).hold, { k: 'crew', n: 1 }); assert.equal(homeOf(new Map([['a', { ...rest, hold: { k: 'crew', n: 1 }, unseen: true }]])).done.length, 0);
});

test('작업 완료: ★는 판이 실은 doneAt, 나머지는 안 본 턴. 위 알약도 같은 규칙', () => {
  const s = { sessionId: 'a', channel: true, state: 'ready', doneAt: 5 };
  assert.ok(isFinished(s)); assert.ok(isFinished({ ...s, state: 'sleeping' })); assert.ok(!isFinished({ ...s, doneAt: null, unseen: true })); assert.ok(isFinished({ state: 'ready', unseen: true })); assert.ok(!isFinished(null));
  const kid = { sessionId: 'k', parentSessionId: 'a', state: 'working' }, plain = { sessionId: 'b', state: 'ready', unseen: true };
  assert.deepEqual(inboxOf([s, plain]).review.map((x) => x.sessionId).sort(), ['a', 'b']); assert.deepEqual(inboxOf([{ ...s, doneAt: null, unseen: true }]).review, [], '★는 안 본 것만으로는 아니다');
  assert.deepEqual(seenTargets([s, plain, kid]), ['a', 'b']);
  assert.equal(tierOf(s), 'review'); assert.equal(tierOf({ ...s, doneAt: null, unseen: true }), 'rest'); assert.equal(tierOf(plain), 'review');
});

test('올가미를 끄는 동안의 줄: 다른 줄의 단추로 조금 들어가야 바뀌고, 경계에서 떨리지 않고, 두 줄을 건너면 곧바로 마지막 줄', () => {
  assert.equal(rowUnder(0.99, 0, 3), 0); assert.equal(rowUnder(1 + ROW_DEAD / 2, 0, 3), 0, '경계를 조금 넘음'); assert.equal(rowUnder(1 + ROW_DEAD, 0, 3), 1); assert.equal(rowUnder(1 - ROW_DEAD / 2, 1, 3), 1, '돌아올 때도'); assert.equal(rowUnder(1 - ROW_DEAD * 1.1, 1, 3), 0);
  assert.equal(rowUnder(2.6, 0, 3), 2); assert.equal(rowUnder(9, 0, 3), 2, '단추 아래로 벗어나도 마지막 줄'); assert.equal(rowUnder(-4, 2, 3), 0); assert.equal(rowUnder(5, 0, 1), 0);
  let y = 0, n = 0; for (const py of [0.95, 1.05, 0.95, 1.08, 0.93, 1.04]) { const z = rowUnder(py, y, 2); if (z !== y) n++; y = z; } assert.equal(n, 0);
});

test('올가미를 끄는 동안: 짧은 마지막 줄로 내려가는 만큼 오른쪽 끝이 줄어든다', () => {
  assert.equal(dragMax(0, 4, 16, 8), 4); assert.equal(dragMax(0, 4, 9, 9), 5); assert.equal(dragMax(1, 4, 13, 8), 1); assert.equal(dragMax(0.5, 4, 13, 8), 2.5); assert.equal(dragMax(1, 4, 11, 8), 0, '칸보다 짧은 줄');
});

test('둥근 단추: 멈추기는 일하는 중이고 칸이 비었을 때만', () => {
  const f = (x) => sendFace({ canStop: true, text: '', voice: false, busy: false, ...x });
  assert.equal(f(), 'stop'); assert.equal(f({ text: ' \n' }), 'stop'); assert.equal(f({ text: '글' }), 'send'); assert.equal(f({ voice: true }), 'send'); assert.equal(f({ busy: true }), 'send'); assert.equal(f({ canStop: false }), 'send');
});

test('쓰던 글: 7일, 빈 글은 지움, 상한', () => {
  const now = 1e12; let d = putDraft({}, 'a', '쓰던 글', now); d = putDraft(d, 'b', '  ', now);
  assert.deepEqual(readDrafts(JSON.stringify(d), now + 1000), { a: { text: '쓰던 글', at: now } }); assert.deepEqual(readDrafts(JSON.stringify(d), now + DRAFT_KEEP_MS + 1), {}); assert.deepEqual(readDrafts('깨진', now), {}); assert.deepEqual(readDrafts('[1]', now), {});
  assert.deepEqual(putDraft(d, 'a', ''), {}); assert.equal(putDraft({}, 'a', 'x'.repeat(30_000)).a.text.length, 20_000); assert.equal(putDraft({}, 'a', 'x'.repeat(30_000), 1, Infinity).a.text.length, 30_000, '창에서는 자르지 않는다');
  let m = {}; for (let i = 0; i < DRAFTS_MAX + 5; i++) m = putDraft(m, 's' + i, 'x', i); assert.equal(Object.keys(m).length, DRAFTS_MAX); assert.ok(!m.s0);
  m = putDraft(m, 'ask:c:1', 'x', 1e6); assert.ok(m['ask:c:1'] && m.s5, '질문에 쓰던 답은 세션에 쓰던 글을 밀어내지 않는다'); assert.ok(putDraft(m, 's-new', 'x', 1e6 + 1)['ask:c:1']);
});

test('휴대폰: 전환 단추 칸 수, 끝에서 고무줄, 고정은 ★로 옮기기만', () => {
  assert.deepEqual([1, 4, 5, 6, 8, 9, 12].map(stripCols), [1, 4, 3, 3, 4, 3, 4]);
  assert.equal(rubber(-1, 4), -0.3); assert.equal(rubber(1.5, 4), 1.5); assert.ok(Math.abs(rubber(4, 4) - 3.3) < 1e-9);
  const rows = new Map([['a', { channel: true }], ['b', {}], ['sh', { kind: 'shell' }]]); assert.deepEqual(pinsToStar(['a', 'b', 'sh', 'gone'], rows), ['b']); assert.deepEqual(pinsToStar(null, rows), []);
  const full = new Map([...Array(CHANNEL_MAX - 1).keys()].map((i) => ['c' + i, { channel: true }])); for (const x of ['p', 'q']) full.set(x, {}); assert.deepEqual(pinsToStar(['p', 'q'], full), ['p'], '스물넷을 넘는 고정은 옮기지 않는다');
});

test('칸의 글: 상태와 시간, 지금 줄, 답의 첫 줄, 입력칸의 흐린 글, 워커 수', async () => {
  const { stateWords, tileWord, nowLine, firstLine, inputHint, workerCounts, shortAgo } = await import('../src/renderer/lib/talk-text.js');
  const t = (k, p = {}) => (k === 'time.ago' ? p.d + ' 전' : k === 'talks.just' ? '방금' : k === 'talks.min' ? p.n + '분' : k === 'talks.hour' ? p.n + '시간' : k === 'talks.day' ? p.n + '일' : k);
  const now = 10 * 86400000, ago = (m) => now - m * 60000;
  assert.deepEqual([0.5, 3, 61, 1500].map((m) => shortAgo(ago(m), now, t)), ['방금', '3분', '1시간', '1일']); assert.equal(shortAgo(null, now, t), '');
  assert.equal(stateWords({ k: 'idle', at: ago(5) }, now, t).time, '5분 전'); assert.equal(stateWords({ k: 'idle', at: now }, now, t).time, '방금'); assert.equal(stateWords({ k: 'done', at: ago(5) }, now, t).time, '5분');
  assert.equal(firstLine('\n---\n## **고쳤습니다** [문서](a.md)\n둘째'), '고쳤습니다 문서'); assert.equal(firstLine('| a | b |\n|---|---|'), '| a | b |'); assert.equal(firstLine(null), '');
  assert.equal(nowLine({ state: 'error', error: { message: '한도' } }, { k: 'turn', why: 'error' }, null, t), '한도');
  assert.equal(nowLine({}, { k: 'turn', why: 'card' }, { question: '할까요?' }, t), '할까요?');
  assert.equal(nowLine({ state: 'working' }, { k: 'work' }, null, t), 'read.thinking'); assert.equal(nowLine({ state: 'ready', lastAnswer: '- 끝' }, { k: 'done' }, null, t), '끝');
  assert.equal(inputHint({ state: 'sleeping' }, { k: 'sleep' }, true, t), 'talks.in.sleep'); assert.equal(inputHint({ state: 'working' }, { k: 'work' }, false, t), 'talks.in.work'); assert.equal(inputHint({ state: 'working' }, { k: 'turn', why: 'card' }, true, t), 'talks.in.steer');
  assert.equal(tileWord({ k: 'idle' }, t), 'talks.st1.idle'); assert.equal(tileWord({ k: 'done' }, t), 'talks.st.done'); assert.equal(tileWord({ k: 'crew' }, t), 'talks.st.crew');
  const w = workerCounts([{ parentSessionId: 'a', state: 'working' }, { parentSessionId: 'a', state: 'waiting' }, { parentSessionId: 'a', state: 'trust_wait' }, { parentSessionId: 'a', state: 'ready', unseen: true }, { parentSessionId: 'a', state: 'ready', unseenSub: true }, { parentSessionId: 'a', state: 'ready' }, { parentSessionId: 'b', state: 'ready', unseenSub: true }, { parentSessionId: 'b', state: 'ready', unseen: true }, { state: 'working' }]);
  assert.deepEqual(w.get('a'), { need: 2, work: 1 }); assert.equal(w.has('b'), false); assert.equal(w.size, 1);
});

test('백그라운드 작업 중: 뒤 셸·감시만 도는 ★ 세션. 내 차례와 카드가 먼저고, 쉬는 중과 하위 작업 중과 다른 말, 도움말은 무엇이 몇 개이고 누구의 것인지', () => {
  const T = (k, p) => (p ? `${k}(${Object.values(p).join('|')})` : k), hold = { k: 'bg', n: 3, kinds: { shell: 2, monitor: 1 }, own: 2, who: ['kid'] }, s = { sessionId: 'a', channel: true, state: 'ready', lastAnswerAt: 1, lastAnswer: '- 띄웠습니다', hold };
  const st = talkState(s); assert.deepEqual(st, { ...hold, at: null }); assert.equal(talkState({ ...s, state: 'sleeping' }).k, 'bg', '하위의 셸이 도는 잠든 세션'); assert.equal(talkState(s, { createdAt: 1 }).k, 'turn'); assert.equal(talkState({ ...s, state: 'waiting' }).k, 'turn'); assert.equal(talkState({ ...s, failedAt: 5 }).k, 'turn'); assert.equal(talkState({ ...s, waking: true }).k, 'work');
  assert.deepEqual(stateWords(st, 9e9, T), { word: 'talks.st.bg', time: '' }); assert.equal(tileWord(st, T), 'talks.st1.bg'); assert.equal(nowLine(s, st, null, T), '띄웠습니다');
  const kind = (k, n) => `bgWork.kindN(bgWork.kind.${k}|${n})`; assert.equal(bgTip(st, T), `talks.bgTip(${kind('shell', 2)} · ${kind('monitor', 1)}|talks.bgMine, @kid)`); assert.equal(bgTip({ kinds: { shell: 1 }, own: 0, who: ['kid'] }, T), `talks.bgTip(${kind('shell', 1)}|@kid)`);
  assert.equal(longestTurn([st, { k: 'idle' }]), -1); assert.deepEqual(liveFromRow({ sessionId: 'a', state: 'ready', hold }).hold, hold);
});

test('판이 정한 hold·doneAt·failedAt은 상태보다 먼저다: 뒤 셸만 남은 작업 중, 잠든 오류, 한도 대기의 캔버스 등급과 사이드바', () => {
  const s = (o) => ({ sessionId: 'x', name: 'x', channel: true, state: 'ready', ...o });
  const run = s({ state: 'working', doneAt: 5 }); assert.equal(talkState(run).k, 'done'); assert.equal(tierOf(run), 'review'); assert.equal(bucketOf(run), 'idle'); assert.equal(tierOf(s({ state: 'working' })), 'work');
  assert.deepEqual([inboxOf([run]).working.length, inboxOf([run]).review.length], [0, 1]); assert.equal(tierOf({ ...run, channel: false, doneAt: null, unseen: true }), 'work');
  assert.equal(talkState(s({ state: 'working', hold: { k: 'sched', until: 9 } })).k, 'sched'); assert.equal(talkState(s({ state: 'working', hold: { k: 'work', why: 'queue' } })).k, 'work'); assert.equal(talkState(s({ state: 'working', hold: { k: 'bg', n: 1, kinds: { shell: 1 }, own: 1, who: [] } })).k, 'bg');
  for (const state of ['sleeping', 'ready']) assert.deepEqual(talkState(s({ state, failedAt: 7 })), { k: 'turn', why: 'error', at: 7 });
  const lim = s({ state: 'error', hold: { k: 'limit', until: 9 } }); assert.equal(tierOf(lim), 'rest'); assert.equal(bucketOf(lim), 'idle'); assert.equal(tierOf(s({ state: 'error' })), 'alert'); assert.equal(bucketOf(s({ state: 'error' })), 'error');
});
