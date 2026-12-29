// "내 대화" 화면의 셈(lib/my-talks.js): 상태 차례, 칸 나누기, 밀기, 살려 둘 칸, 쓰던 글, 고정 옮기기
import test from 'node:test';
import assert from 'node:assert/strict';
import { talksOf, talkCard, talkState, askPending, longestTurn, talkLayout, slideTo, snapTo, flingTo, glideMs, coverOf, isLive, moveTo, readDrafts, putDraft, DRAFT_KEEP_MS, DRAFTS_MAX, stripCols, rubber, pinsToStar } from '../src/renderer/lib/my-talks.js';

test('서는 세션과 차례: ★만, 판의 차례대로, 차례가 없는 옛 ★는 띄운 순서로 뒤에', () => {
  const S = [{ sessionId: 'a', channel: true, createdAt: 9 }, { sessionId: 'b', channel: true, channelPos: 2, createdAt: 1 }, { sessionId: 'c', createdAt: 2 }, { sessionId: 'd', channel: true, channelPos: 1, createdAt: 3 }, { sessionId: 'e', channel: true, createdAt: 4 }];
  assert.deepEqual(talksOf(S).map((s) => s.sessionId), ['d', 'b', 'e', 'a']);
});

test('상태: 내 차례 > 작업 중 > 새 답 > 절전 중 > 마지막 답, 오류는 새 답보다 먼저', () => {
  const card = { createdAt: 7 }, k = (s, c) => { const x = talkState(s, c); return x.why ? x.k + ':' + x.why : x.k; };
  assert.equal(k({ state: 'waiting', ask: { since: 3 }, unseen: true }), 'turn:ask'); assert.equal(talkState({ state: 'waiting', ask: { since: 3 } }).at, 3);
  assert.equal(k({ state: 'trust_wait' }), 'turn:ask');
  assert.equal(k({ state: 'error', error: { at: 4 }, unseen: true }), 'turn:error');
  assert.equal(k({ state: 'working' }, card), 'turn:card', '일하는 중에도 열린 카드는 내 차례(캔버스의 할 일 배지와 같다)');
  assert.equal(k({ state: 'sleeping', unseen: true }, card), 'turn:card');
  assert.equal(k({ state: 'working', unseen: true, turn: { startedAt: 5 } }), 'work'); assert.equal(talkState({ state: 'working', turnAt: 6 }).at, 6, '휴대폰 줄은 turnAt');
  assert.equal(k({ state: 'waiting', askRoute: { parent: 'p', escalated: false } }), 'work', '부모가 처리 중인 하위 질문'); assert.equal(k({ state: 'waiting', held: { parent: 'p' } }), 'work');
  assert.equal(k({ state: 'sleeping', waking: true }), 'work');
  assert.equal(k({ state: 'sleeping', unseen: true, lastAnswerAt: 8 }), 'new', '안 본 답은 절전 중보다 먼저');
  assert.equal(k({ state: 'sleeping' }), 'sleep'); assert.equal(k({ state: 'ready', lastAnswerAt: 2 }), 'idle'); assert.equal(k({ state: 'exited', unseen: true }), 'off'); assert.equal(k(null), 'off');
});

test('카드 고르기와 질문 확인 중, 가장 오래 기다린 것', () => {
  const C = [{ id: 1, sessionId: 'a', kind: 'do', createdAt: 1 }, { id: 2, sessionId: 'a', kind: 'check', createdAt: 5 }, { id: 3, sessionId: 'a', kind: 'decide', createdAt: 3, deferred: true }, { id: 4, sessionId: 'b', kind: 'decide', createdAt: 2 }];
  assert.equal(talkCard(C, 'a').id, 2); assert.equal(talkCard(C, 'z'), null);
  assert.equal(askPending({ askSoon: true }, { k: 'new' }), true); assert.equal(askPending({ askSoon: true }, { k: 'turn' }), false); assert.equal(askPending({}, { k: 'new' }), false);
  assert.equal(longestTurn([{ k: 'new', at: 1 }, { k: 'turn', at: 9 }, { k: 'turn', at: 4 }, { k: 'turn', at: null }]), 2); assert.equal(longestTurn([{ k: 'idle' }]), -1);
});

test('칸 나누기: 넷 이하는 칸마다 340이면 모두, 더 많으면 460부터', () => {
  const L = (n, w) => { const x = talkLayout(n, w); return [x.per, x.all, x.kind, x.rows, x.cols]; };
  assert.deepEqual(L(4, 1440), [4, true, 'big', 1, 4]); assert.deepEqual(L(4, 1920), [4, true, 'big', 1, 4]); assert.deepEqual(L(1, 1440), [1, true, 'big', 1, 1]);
  assert.deepEqual(L(4, 1200), [3, false, 'three', 1, 4]);
  assert.deepEqual(L(8, 1920), [4, false, 'three', 1, 8]); assert.deepEqual(L(8, 1440), [3, false, 'two', 2, 4]);
  assert.deepEqual(L(12, 1920), [4, false, 'two', 2, 6]); assert.deepEqual(L(12, 1440), [3, false, 'two', 2, 6]);
  assert.deepEqual(L(0, 1440), [1, true, 'big', 1, 1]); assert.equal(talkLayout(5, 300).per, 1);
});

test('밀기: 가장 조금, 민 쪽으로 붙고, 살려 두는 칸은 양옆 하나씩', () => {
  assert.equal(slideTo(5, 0, 3, 8), 3); assert.equal(slideTo(1, 3, 3, 8), 1); assert.equal(slideTo(4, 3, 3, 8), 3); assert.equal(slideTo(7, 0, 3, 8), 5);
  assert.equal(snapTo(1.2, 1, 3, 8), 2); assert.equal(snapTo(0.8, 1, 3, 8), 0); assert.equal(snapTo(1.03, 1, 3, 8), 1); assert.equal(snapTo(6, 5, 3, 8), 5);
  assert.equal(flingTo(1.2, -0.5, 3, 8), 2); assert.equal(flingTo(1.2, 0.5, 3, 8), 1); assert.equal(flingTo(1.6, 0, 3, 8), 2);
  assert.equal(glideMs(1), 310); assert.equal(glideMs(99), 520);
  assert.deepEqual(coverOf(1, 1.25, 2), { l: 0.25, r: 0, v: 0.75 }); assert.equal(coverOf(5, 0, 2).v, 0);
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7].filter((i) => isLive(i, 2, 3)), [1, 2, 3, 4, 5]); assert.deepEqual([0, 1, 2, 3].filter((i) => isLive(i, 0, 1)), [0, 1]);
  assert.deepEqual([0, 1, 2, 3, 4, 5].filter((i) => isLive(i, 1.5, 2)), [0, 1, 2, 3, 4], '미는 동안에는 걸친 칸까지');
  const ids = ['a', 'b', 'c', 'd']; assert.deepEqual(moveTo(ids, 'a', 2), ['b', 'c', 'a', 'd']); assert.deepEqual(moveTo(ids, 'd', 0), ['d', 'a', 'b', 'c']); assert.equal(moveTo(ids, 'b', 1), ids); assert.equal(moveTo(ids, 'x', 1), ids);
});

test('쓰던 글: 7일, 빈 글은 지움, 상한', () => {
  const now = 1e12; let d = putDraft({}, 'a', '쓰던 글', now); d = putDraft(d, 'b', '  ', now);
  assert.deepEqual(readDrafts(JSON.stringify(d), now + 1000), { a: { text: '쓰던 글', at: now } }); assert.deepEqual(readDrafts(JSON.stringify(d), now + DRAFT_KEEP_MS + 1), {}); assert.deepEqual(readDrafts('깨진', now), {}); assert.deepEqual(readDrafts('[1]', now), {});
  assert.deepEqual(putDraft(d, 'a', ''), {}); assert.equal(putDraft({}, 'a', 'x'.repeat(30_000)).a.text.length, 20_000); assert.equal(putDraft({}, 'a', 'x'.repeat(30_000), 1, Infinity).a.text.length, 30_000, '창에서는 자르지 않는다');
  let m = {}; for (let i = 0; i < DRAFTS_MAX + 5; i++) m = putDraft(m, 's' + i, 'x', i); assert.equal(Object.keys(m).length, DRAFTS_MAX); assert.ok(!m.s0);
});

test('휴대폰: 전환 단추 칸 수, 끝에서 고무줄, 고정은 ★로 옮기기만', () => {
  assert.deepEqual([1, 4, 5, 6, 8, 9, 12].map(stripCols), [1, 4, 3, 3, 4, 3, 4]);
  assert.equal(rubber(-1, 4), -0.3); assert.equal(rubber(1.5, 4), 1.5); assert.ok(Math.abs(rubber(4, 4) - 3.3) < 1e-9);
  const rows = new Map([['a', { channel: true }], ['b', {}], ['sh', { kind: 'shell' }]]); assert.deepEqual(pinsToStar(['a', 'b', 'sh', 'gone'], rows), ['b']); assert.deepEqual(pinsToStar(null, rows), []);
});

test('칸의 글: 상태와 시간, 지금 줄, 답의 첫 줄, 입력칸의 흐린 글, 워커 수', async () => {
  const { stateWords, nowLine, firstLine, inputHint, workerCounts, shortAgo } = await import('../src/renderer/lib/talk-text.js');
  const t = (k, p = {}) => (k === 'time.ago' ? p.d + ' 전' : k === 'talks.just' ? '방금' : k === 'talks.min' ? p.n + '분' : k === 'talks.hour' ? p.n + '시간' : k === 'talks.day' ? p.n + '일' : k);
  const now = 10 * 86400000, ago = (m) => now - m * 60000;
  assert.deepEqual([0.5, 3, 61, 1500].map((m) => shortAgo(ago(m), now, t)), ['방금', '3분', '1시간', '1일']); assert.equal(shortAgo(null, now, t), '');
  assert.equal(stateWords({ k: 'idle', at: ago(5) }, now, t).time, '5분 전'); assert.equal(stateWords({ k: 'idle', at: now }, now, t).time, '방금'); assert.equal(stateWords({ k: 'new', at: ago(5) }, now, t).time, '5분');
  assert.equal(firstLine('\n---\n## **고쳤습니다** [문서](a.md)\n둘째'), '고쳤습니다 문서'); assert.equal(firstLine('| a | b |\n|---|---|'), '| a | b |'); assert.equal(firstLine(null), '');
  assert.equal(nowLine({ state: 'error', error: { message: '한도' } }, { k: 'turn', why: 'error' }, null, t), '한도');
  assert.equal(nowLine({}, { k: 'turn', why: 'card' }, { question: '할까요?' }, t), '할까요?');
  assert.equal(nowLine({ state: 'working' }, { k: 'work' }, null, t), 'read.thinking'); assert.equal(nowLine({ state: 'ready', lastAnswer: '- 끝' }, { k: 'new' }, null, t), '끝');
  assert.equal(inputHint({ state: 'sleeping' }, { k: 'sleep' }, true, t), 'talks.in.sleep'); assert.equal(inputHint({ state: 'working' }, { k: 'work' }, false, t), 'talks.in.work'); assert.equal(inputHint({ state: 'working' }, { k: 'turn', why: 'card' }, true, t), 'talks.in.steer');
  const w = workerCounts([{ parentSessionId: 'a', state: 'working' }, { parentSessionId: 'a', state: 'waiting' }, { parentSessionId: 'a', state: 'ready', unseen: true }, { parentSessionId: 'a', state: 'ready' }, { state: 'working' }]);
  assert.deepEqual(w.get('a'), { need: 1, work: 1, done: 1 }); assert.equal(w.size, 1);
});
