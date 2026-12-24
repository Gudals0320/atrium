// 명령줄 위 대기 단추 시험: 단추의 수·경고색, 사람이 보낸 글 줄(queueBar), 두 사전, 좁은 판 배치(styles.css)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { queueBar } from '../src/renderer/lib/delivery-queue.js';
import { translate } from '../src/renderer/lib/i18n.js';
import ko from '../src/renderer/locales/ko.js';
import en from '../src/renderer/locales/en.js';

const NOW = 1_000_000;
const D = (i, sessionId, status = 'queued', extra = {}) => ({ deliveryId: 'd' + i, sessionId, status, seq: i, createdAt: i, name: sessionId, origin: 'agent', ...extra });
const many = (n, extra = () => ({})) => Array.from({ length: n }, (_, i) => D(i, 's' + (i % 3), 'queued', extra(i)));
const bar = (list, opts = {}) => queueBar(list, { now: NOW, ...opts });
const ids = (list) => list.map((d) => d.deliveryId);

test('대기 0·1·5·15개: 0이면 단추가 없고, 나머지는 글 수와 받는 세션 수. 평소에는 경고색이 아니다', () => {
  const none = bar([]);
  assert.deepEqual([none.pill, none.count, none.warn, none.lines.length], [null, 0, false, 0]);
  for (const [n, sessions] of [[1, 1], [5, 3], [15, 3]]) {
    const q = bar(many(n));
    assert.deepEqual([q.pill, q.count, q.groups.length, q.warn], ['queued', n, sessions, false], String(n));
  }
});

test('보내는 중인 글은 대기로 세지 않는다', () => {
  const q = bar([D(1, 'a', 'sent'), D(2, 'a'), D(3, 'b', 'sending')]);
  assert.deepEqual([q.pill, q.count, q.groups.length], ['queued', 1, 1]);
  assert.equal(bar([D(3, 'b', 'sending')]).pill, null);
});

test('사람이 보낸 글만 줄로, 새것 둘까지. 보내고 확인된 글도 잠깐 남는다', () => {
  const list = [D(1, 'a', 'queued', { origin: 'human' }), D(2, 'a', 'queued', { origin: 'human' }), D(3, 'a'), D(4, 'b', 'confirmed', { origin: 'human', _at: NOW - 1000 }), D(5, 'b', 'queued', { origin: 'board' }), D(6, 'b', 'queued', { origin: 'entry' })];
  assert.deepEqual(ids(bar(list).lines), ['d4', 'd2']);
  assert.deepEqual(ids(bar(list, { now: NOW + 10_000 }).lines), ['d2', 'd1'], '확인된 줄은 6초 뒤 빠진다');
  assert.equal(bar(list).count, 5, '줄로 보이지 않는 글도 단추가 센다');
});

test('고치는 중인 줄은 새 글에 밀려도 남고 줄 차례가 바뀌지 않는다(글 칸을 잃지 않게)', () => {
  const human = (i) => D(i, 'a', 'queued', { origin: 'human' });
  assert.deepEqual(ids(bar([human(1), human(2)], { editingId: 'd1' }).lines), ['d2', 'd1']);
  assert.deepEqual(ids(bar([human(1), human(2), human(3), human(4)], { editingId: 'd1' }).lines), ['d4', 'd3', 'd1']);
});

test('보낸 이를 모르는 전달(옛 백엔드)은 이 창이 보낸 글만 사람 글로 본다', () => {
  const list = [D(1, 'a', 'queued', { origin: undefined }), D(2, 'a', 'queued', { origin: undefined }), D(3, 'a')];
  assert.deepEqual(ids(bar(list, { texts: { d1: 'hello', d3: 'x' } }).lines), ['d1']);
});

test('방금 실패·확인 못 함: 대기 글이 있으면 경고색만, 없으면 실패 수로 바뀌고 시간이 지나면 사라진다', () => {
  const failed = D(9, 'c', 'failed', { _at: NOW - 1000 }), lost = D(8, 'c', 'unconfirmed', { _at: NOW - 1000 });
  const withQueue = bar([...many(5), failed]);
  assert.deepEqual([withQueue.pill, withQueue.count, withQueue.warn, ids(withQueue.failed)], ['queued', 5, true, ['d9']]);
  const only = bar([failed, lost]);
  assert.deepEqual([only.pill, only.count, only.warn], ['failed', 2, true]);
  assert.deepEqual(ids(only.lines), [], '에이전트가 보낸 글은 실패해도 줄로 보이지 않는다');
  const later = bar([failed, lost], { now: NOW + 40_000 });
  assert.deepEqual([later.pill, later.warn], [null, false]);
  assert.equal(bar([D(7, 'c', 'failed')]).pill, null, '창이 뜨기 전에 끝난 글(_at 없음)은 알리지 않는다');
});

test('막힌 전달: 세션의 deliveryStuck이 가리키는, 아직 끝나지 않은 글만 경고', () => {
  const stuckOn = (id) => new Map([['a', { sessionId: 'a', deliveryStuck: { deliveryId: id, code: 'x', attempts: 3 } }]]);
  const q = bar([D(1, 'a'), D(2, 'a')], { sessions: stuckOn('d1') });
  assert.deepEqual([q.pill, q.count, q.warn, ids(q.stuck)], ['queued', 2, true, ['d1']]);
  const sending = bar([D(1, 'a', 'sending')], { sessions: stuckOn('d1') });
  assert.deepEqual([sending.pill, sending.count, sending.warn], ['failed', 1, true]);
  assert.equal(bar([D(1, 'a', 'confirmed', { _at: NOW })], { sessions: stuckOn('d1') }).warn, false, '이미 들어간 글');
  assert.equal(bar([D(2, 'a')], { sessions: stuckOn('d1') }).warn, false, '이 창에 없는 전달');
});

test('두 사전: 단추 글', () => {
  assert.equal(translate('ko', 'deliveryQueue.pill', { n: 5, s: 3 }), '대기 5 · 세션 3');
  assert.equal(translate('en', 'deliveryQueue.pill', { n: 5, s: 3 }), 'Queued 5 · sessions 3');
  assert.equal(translate('ko', 'deliveryQueue.pillFailed', { n: 2 }), '전달 실패 2');
  assert.equal(translate('en', 'deliveryQueue.pillFailed', { n: 2 }), 'Failed 2');
  for (const k of ['pillTitle', 'pillWarnTitle', 'listLabel', 'stuckNote']) assert.ok(ko.deliveryQueue[k] && en.deliveryQueue[k], k);
});

test('CSS: 칩 줄은 좁으면 꺾이고, 목록은 창의 1/3 높이에서 상자 하나만 스크롤한다', () => {
  const css = fs.readFileSync(new URL('../src/renderer/styles.css', import.meta.url), 'utf8');
  assert.match(css, /\.mt-chips \{[^}]*flex-wrap: wrap[^}]*max-width: calc\(100% - 148px\)/);
  assert.match(css, /\.mt-bottom-above \{[^}]*--mt-chips-grow/);
  assert.match(css, /\.mt-qpop \{[^}]*33vh[^}]*overflow-y: auto/);
  assert.match(css, /\.mt-qpop \.mt-dq-list \{ max-height: none; overflow: visible; \}/);
});
