// P407: 반복·예약 패널의 순수 함수(lib/repeat-panel.js): 제목 뽑기, 시각 표기, 상태·거르기, 묶음, 끝난 줄 남기기(문제 범위 24시간 경계).
//   불변식: (1) 예약·루프 표시 글에 이모지·글자 아이콘(⏰⟳⏸■)이 없다(아이콘은 선 아이콘 이름으로만). (2) 리포 순서는 판의 워크스페이스 순서, 세션 안 줄은 때 순(때 없는 것·끝난 것은 뒤).
//   (3) "곧"은 10분 경계, 문제 = 실패·늦음(10분 넘게 지남·묻는 카드)·24시간 안 늦게 보냄·세션 닫혀 멈춘 루프. (4) 지운 줄·제때 보낸 끝난 줄은 패널에 남지 않는다
import test from 'node:test';
import assert from 'node:assert/strict';
import { translate } from '../src/renderer/lib/i18n.js';
import { whenText, titleOf, panelKeep, schedState, buildItems, filterCounts, passes, groupItems, statusParts, whenOf, markOf, headMark, schedItem, historyRows, SOON_MS, KEEP_MS } from '../src/renderer/lib/repeat-panel.js';

const tk = (k, v) => translate('ko', k, v), te = (k, v) => translate('en', k, v);
const L = (y, mo, d, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();
const H = 3600_000, M = 60_000;
const NOW = L(2026, 11, 30, 12, 0); // 월요일
const EMOJI = /[⏰⟳⏸■⏱🔁]/u;

test('P407 제목: 맨 앞 [..] 안, 없으면 첫 문장·첫 줄, 길면 자른다', () => {
  assert.equal(titleOf('[배포 확인] 원격 작업이 끝났는지 봐 줘'), '배포 확인');
  assert.equal(titleOf('원격 작업이 끝났는지 확인해 줘. 그리고 로그도.'), '원격 작업이 끝났는지 확인해 줘.');
  assert.equal(titleOf('Check the build! Then report.'), 'Check the build!');
  assert.equal(titleOf('첫 줄\n둘째 줄'), '첫 줄');
  assert.equal(titleOf('  [  공백  ]  글'), '공백');
  const long = titleOf('ㄱ'.repeat(200));
  assert.equal(long.length, 60); assert.ok(long.endsWith('…'));
  assert.equal(titleOf(''), '');
  assert.equal(titleOf('[닫히지 않음 글'), '[닫히지 않음 글');
});

test('P407 시각 표기: 오늘 HH:MM, 내일·어제, 그 밖 M/D(요일) — 두 언어, 자정 경계', () => {
  assert.equal(whenText(L(2026, 11, 30, 11, 30), NOW, tk), '11:30');
  assert.equal(whenText(L(2026, 12, 1, 7, 40), NOW, tk), '내일 07:40');
  assert.equal(whenText(L(2026, 12, 1, 7, 40), NOW, te), 'Tomorrow 07:40');
  assert.equal(whenText(L(2026, 11, 29, 14, 30), NOW, tk), '어제 14:30');
  assert.equal(whenText(L(2026, 11, 29, 14, 30), NOW, te), 'Yesterday 14:30');
  assert.equal(whenText(L(2026, 12, 6, 11, 0), NOW, tk), '12/6(일) 11:00');
  assert.equal(whenText(L(2026, 12, 6, 11, 0), NOW, te), 'Sun 12/6 11:00');
  assert.equal(whenText(L(2026, 12, 1, 0, 0), L(2026, 11, 30, 23, 59), tk), '내일 00:00', '자정 바로 뒤는 내일');
  assert.equal(whenText(L(2026, 11, 30, 23, 59), L(2026, 12, 1, 0, 1), tk), '어제 23:59');
  assert.equal(whenText(L(2027, 1, 1, 9, 0), L(2026, 12, 31, 10, 0), tk), '내일 09:00', '해 넘김');
  assert.equal(whenText(null, NOW, tk), '');
  assert.equal(whenText(L(2026, 12, 2, 9, 5), NOW), '12/2 09:05', '사전 없이 숫자 꼴');
});

const V = (o) => ({ id: 1, target: 's1', targetName: 'w1', status: 'active', dueAt: NOW + 2 * H, text: '[확인] 글', by: { kind: 'human', via: 'ui' }, source: 'human', missed: 'send', history: [], ...o });

test('P407 상태: 곧 10분 경계, 늦음(지남·묻는 카드), 24시간 안 늦게 보냄, 실패, 멈춤', () => {
  assert.equal(schedState(V({ dueAt: NOW + SOON_MS }), NOW).key, 'soon');
  assert.equal(schedState(V({ dueAt: NOW + SOON_MS + 1 }), NOW).key, null);
  assert.equal(schedState(V({ dueAt: NOW - 5 * M }), NOW).key, 'soon', '10분 안 지남은 아직 늦음 아님');
  assert.equal(schedState(V({ dueAt: NOW - 11 * M }), NOW).key, 'overdue');
  assert.equal(schedState(V({ ask: { cardId: 3 } }), NOW).key, 'asking');
  assert.equal(schedState(V({ status: 'failed', reason: 'target_closed', dueAt: null, endedAt: NOW - H }), NOW).key, 'failed');
  assert.equal(schedState(V({ status: 'paused' }), NOW).key, 'paused');
  const late = V({ everyMs: 30 * M, lateFiredAt: NOW - 3 * H });
  assert.equal(schedState(late, NOW).key, 'lateSent');
  assert.equal(schedState(V({ lateFiredAt: NOW - KEEP_MS - 1 }), NOW).key, null, '24시간 지난 늦음은 문제 아님');
  for (const k of ['overdue', 'asking', 'failed', 'lateSent']) assert.ok(['overdue', 'asking', 'failed', 'lateSent'].includes(k));
  assert.equal(schedState(V({ ask: { cardId: 3 } }), NOW).problem, true);
  assert.equal(schedState(V({ status: 'paused' }), NOW).problem, false);
});

test('P407 불변식 (4) 끝난 줄 남기기: 열린·멈춘 것, 실패·늦게 보낸 것 24시간, 치운 것·지운 것·제때 보낸 것은 뺀다', () => {
  assert.equal(panelKeep(V({}), NOW), true);
  assert.equal(panelKeep(V({ status: 'paused' }), NOW), true);
  assert.equal(panelKeep(V({ status: 'failed', endedAt: NOW - H }), NOW), true);
  assert.equal(panelKeep(V({ status: 'failed', endedAt: NOW - KEEP_MS - 1 }), NOW), false);
  assert.equal(panelKeep(V({ status: 'failed', endedAt: NOW - H, dismissed: true }), NOW), false);
  assert.equal(panelKeep(V({ status: 'cancelled', endedAt: NOW }), NOW), false);
  assert.equal(panelKeep(V({ status: 'done', endedAt: NOW - H }), NOW), false, '제때 보낸 것');
  assert.equal(panelKeep(V({ status: 'done', endedAt: NOW - H, lateFiredAt: NOW - H }), NOW), true, '늦게 보낸 것');
});

const SESS = new Map([['s1', { name: 'w1', workspaceKey: 'B' }], ['s2', { name: 'w2', workspaceKey: 'A' }], ['s3', { name: 'w3', workspaceKey: 'A' }]]);

test('P407 거르기·묶음: 전체·반복·한 번·문제, 리포는 판 순서, 세션은 가장 이른 때 순, 줄은 때 순(끝난 것은 뒤)', () => {
  const schedules = [
    V({ id: 1, dueAt: NOW + 3 * H }),
    V({ id: 2, dueAt: NOW + H, everyMs: 30 * M, times: 3, turns: 1 }),
    V({ id: 3, target: 's3', dueAt: NOW + 20 * M }),
    V({ id: 4, target: 's3', status: 'failed', reason: 'target_closed', dueAt: null, endedAt: NOW - H }),
    V({ id: 5, status: 'cancelled', endedAt: NOW }),
    V({ id: 6, target: 's2', dueAt: NOW + 5 * M }),
  ];
  const items = buildItems({ schedules, sessions: SESS, now: NOW });
  assert.deepEqual(items.map((i) => i.key).sort(), ['s1', 's2', 's3', 's4', 's6'], '지운 예약은 없다');
  assert.deepEqual(filterCounts(items), { all: 5, repeat: 1, once: 4, problem: 1 });
  assert.ok(items.filter((i) => passes(i, 'problem')).every((i) => i.key === 's4'));
  const g = groupItems(items, ['A', 'B']);
  assert.deepEqual(g.map((x) => x.wsKey), ['A', 'B'], '판의 워크스페이스 순서');
  assert.deepEqual(g[0].sessions.map((s) => s.name), ['w2', 'w3'], 'w2 5분 뒤 < w3 20분 뒤');
  assert.deepEqual(g[0].sessions[1].items.map((i) => i.key), ['s3', 's4']);
  assert.deepEqual(g[1].sessions[0].items.map((i) => i.key), ['s2', 's1']);
  assert.deepEqual(groupItems(items, ['B', 'A']).map((x) => x.wsKey), ['B', 'A']);
  const noWs = groupItems(buildItems({ schedules: [V({ id: 9, target: 'zz', workspaceKey: null })], now: NOW }), ['A']);
  assert.equal(noWs[0].wsKey, null);
});

test('P407 둘째 줄: 종류·남은 횟수·상태, 건 쪽은 다른 에이전트 세션일 때만, #번호·기본 놓쳤을 때는 없다', () => {
  const it = (v) => buildItems({ schedules: [v], now: NOW, sessions: SESS })[0];
  assert.deepEqual(statusParts(it(V({ everyMs: 30 * M, times: 3, turns: 0 })), NOW, tk), ['반복 30분마다', '3번 남음']);
  assert.deepEqual(statusParts(it(V({ dueAt: NOW + 5 * M })), NOW, tk), ['한 번', '곧']);
  assert.deepEqual(statusParts(it(V({ status: 'failed', reason: 'target_closed', dueAt: null, endedAt: NOW })), NOW, tk), ['실패: 세션 닫힘']);
  assert.deepEqual(statusParts(it(V({ status: 'failed', reason: 'delivery_failed', dueAt: null, endedAt: NOW })), NOW, te), ['Failed: message did not go in']);
  assert.deepEqual(statusParts(it(V({ status: 'paused', everyMs: H })), NOW, tk), ['반복 1시간마다', '멈춤']);
  assert.deepEqual(statusParts(it(V({ ask: { cardId: 1 } })), NOW, tk), ['한 번', '늦음 · 보낼지 묻는 중']);
  assert.equal(tk('rp.title'), '반복 · 예약', '패널 제목은 띄어 쓴 가운뎃점(굵은 제목 글꼴에서 붙인 점이 묻혔다)');
  assert.deepEqual(statusParts(it(V({ everyMs: H, lateFiredAt: L(2026, 11, 30, 9, 5) })), NOW, tk), ['반복 1시간마다', '늦게 보냄 09:05']);
  assert.deepEqual(statusParts(it(V({ by: { kind: 'agent', sessionId: 'h', name: 'head' }, source: 'agent' })), NOW, tk), ['한 번', '건 쪽 @head']);
  assert.deepEqual(statusParts(it(V({ by: { kind: 'agent', sessionId: 's1', name: 'w1' }, source: 'agent' })), NOW, tk), ['한 번'], '자기가 건 것');
  assert.deepEqual(statusParts(it(V({ by: { kind: 'board' }, source: 'carried' })), NOW, tk), ['한 번']);
  const all = statusParts(it(V({ id: 24, everyMs: 30 * M, times: 3 })), NOW, tk).join(' · ');
  assert.ok(!/#24|놓치면/.test(all), all);
});

test('P407 첫 줄 시각: 예약 다음 때 + 남은 때, 끝난 것은 끝난 때', () => {
  const it = (v) => buildItems({ schedules: [v], now: NOW })[0];
  assert.deepEqual(whenOf(it(V({ dueAt: L(2026, 12, 1, 7, 40) })), NOW, tk), { at: '내일 07:40', in: '20시간 뒤' });
  assert.deepEqual(whenOf(it(V({ status: 'failed', dueAt: null, endedAt: L(2026, 11, 30, 10, 0) })), NOW, tk), { at: '10:00', in: '' });
  assert.deepEqual(whenOf(it(V({ dueAt: null, ask: { cardId: 1, dueAt: L(2026, 11, 30, 11, 48) } })), NOW, tk), { at: '11:48', in: '' }, '묻는 중은 원래 때');
});

test('P407 불변식 (1) 표시 글에 이모지·글자 아이콘이 없다: 배지·맵 메타·두 사전의 표시 글', () => {
  assert.deepEqual(markOf({ n: 2, nextAt: L(2026, 12, 1, 9, 0), repeat: true }, NOW, tk), { repeat: true, text: '내일 09:00' });
  assert.equal(markOf(null, NOW, tk), null);
  for (const tr of [tk, te]) for (const k of ['rp.title', 'rp.empty', 'rp.kindOnce', 'sched.badgeTitle', 'rp.bootNote']) assert.ok(!EMOJI.test(tr(k)), k);
});

test('휴대폰 머리줄 표시: 없으면 없음, 있으면 시계, 늦음·실패는 색이 다르고 실패가 먼저', () => {
  const now = Date.now(), it = (x) => schedItem({ id: 1, target: 'a', text: '글', status: 'active', dueAt: now + 3 * 3600_000, ...x }, now);
  assert.equal(headMark([]), null); assert.equal(headMark(null), null);
  assert.deepEqual(headMark([it({}), it({ status: 'paused' })]), { n: 2, tone: null });
  assert.deepEqual(headMark([it({ dueAt: now + 60_000 })]), { n: 1, tone: null }, '곧은 문제가 아니다');
  assert.equal(headMark([it({}), it({ dueAt: now - 3600_000 })]).tone, 'late');
  assert.equal(headMark([it({ dueAt: now - 3600_000 }), it({ status: 'failed', endedAt: now })]).tone, 'fail');
  for (const l of ['ko', 'en']) for (const k of ['has', 'late', 'fail']) for (const n of [1, 3]) assert.doesNotMatch(translate(l, 'phoneSched.' + k, { n }), /phoneSched|\{n\}/);
});

test('P407 최근 기록: 새 것 먼저 5개, 늦게 보냄·지금 보냄·되살림 구분', () => {
  const v = V({ history: [{ t: 1, kind: 'created' }, { t: 2, kind: 'fired', lateMs: 0 }, { t: 3, kind: 'fired', lateMs: 30 * M }, { t: 4, kind: 'fired', manual: true }, { t: 5, kind: 'confirmed' }, { t: 6, kind: 'restored', from: 7 }, { t: 7, kind: 'weird' }] });
  const h = historyRows(v, 5);
  assert.deepEqual(h.map((x) => x.key), ['restored', 'confirmed', 'manual', 'firedLate', 'fired']);
  assert.equal(tk(`rp.hist.${h[0].key}`, h[0].vars), '#7에서 되살림');
  for (const k of ['created', 'fired', 'firedLate', 'manual', 'confirmed', 'unconfirmed', 'failed', 'delivery_failed', 'missed_skip', 'missed_ask', 'ask_skip', 'paused', 'resumed', 'cancelled', 'restored']) { assert.notEqual(tk(`rp.hist.${k}`), `rp.hist.${k}`); assert.notEqual(te(`rp.hist.${k}`), `rp.hist.${k}`); }
});
