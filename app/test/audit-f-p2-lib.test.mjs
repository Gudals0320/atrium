// 감사 F P2(창): 알린 대기 열쇠는 하루·상한 안에서만 남고, 명령 바의 보낸 글 사전은 판 전달 목록에서 빠진 전달의 글을 버린다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { pruneNotified, NOTIFIED_KEEP_MS, NOTIFIED_MAX } from '../src/renderer/lib/attention.js';
import { pruneSentTexts } from '../src/renderer/lib/delivery-queue.js';

test('P2 알린 대기 열쇠: 하루 지난 것은 지우고 최근 것 상한개만 둔다', () => {
  const now = 10 * NOTIFIED_KEEP_MS;
  const m = new Map([['old', now - NOTIFIED_KEEP_MS - 1], ['edge', now - NOTIFIED_KEEP_MS], ['new', now - 5]]);
  pruneNotified(m, now);
  assert.deepEqual([...m.keys()], ['new']);
  const big = new Map();
  for (let i = 0; i < NOTIFIED_MAX + 50; i++) big.set('k' + i, now - (NOTIFIED_MAX + 50 - i)); // 뒤로 갈수록 최근
  pruneNotified(big, now);
  assert.equal(big.size, NOTIFIED_MAX);
  assert.ok(!big.has('k0') && big.has('k' + (NOTIFIED_MAX + 49)), '오래된 것부터 버린다');
});

test('P2 창 알림 연결: notify.js가 열쇠를 남길 때 정리하고 알림 기록도 상한이 있다', async () => {
  const fs = await import('node:fs');
  const src = fs.readFileSync(new URL('../src/renderer/notify.js', import.meta.url), 'utf8');
  assert.match(src, /pruneNotified\(done/);
  assert.match(src, /notifyLog\.length > NOTIFY_LOG_MAX/);
});

test('P2 보낸 글 사전: 판 목록에 나타났다가 빠진 전달의 글은 버리고, 아직 오지 않은 전달 글은 둔다', () => {
  let seen = new Set();
  const texts = { a: 'A', b: 'B', c: 'C' };
  let r = pruneSentTexts(texts, new Set(['a', 'b']), seen); // c는 아직 판에 오지 않았다
  assert.equal(r.texts, texts, '바뀐 것이 없으면 같은 객체(다시 그리지 않게)');
  seen = r.seen;
  r = pruneSentTexts(r.texts, new Set(['b', 'c']), seen); // a는 끝나 목록에서 빠졌다
  assert.deepEqual(r.texts, { b: 'B', c: 'C' });
  assert.ok(!r.seen.has('a'));
  // 끝내 오지 않는 전달 글도 끝없이 쌓이지 않는다
  const many = {};
  for (let i = 0; i < 400; i++) many['x' + i] = 'x';
  r = pruneSentTexts(many, new Set(), new Set(), { max: 100 });
  assert.equal(Object.keys(r.texts).length, 100);
  assert.ok('x399' in r.texts && !('x0' in r.texts), '최근 것을 남긴다');
});
