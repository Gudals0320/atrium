// 감사 PC 3: 같은 창에서 대기 글을 고쳐도 기록(Thread)의 '수정 후 보내기'가 고치기 전 글을 불러왔다(thread.mjs onText, store thread_results.text)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Store } from '../src/store.mjs';
import { ThreadLog } from '../src/thread.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mt-thread-edit-'));

test('대기 중에 고친 글이 그 받는 이의 결과에 남는다(다른 받는 이는 원문 그대로)', () => {
  const store = new Store(path.join(tmp(), 'board.db'));
  const events = [];
  const log = new ThreadLog({ store, broadcast: (e, d) => events.push([e, d]), runtimeOf: () => null });
  const it = log.add({ text: 'ORIGINAL-PC-808', targets: ['@a', '@b'], deliveries: [{ deliveryId: 'd1', sessionId: 'A', name: 'a' }, { deliveryId: 'd2', sessionId: 'B', name: 'b' }] });
  log.onText({ deliveryId: 'd1', text: 'REVISED-PC-909' });
  const v = log.view(store.getThreadItem(it.itemId));
  assert.equal(v.text, 'ORIGINAL-PC-808');
  assert.deepEqual(v.results.map((r) => r.text ?? null), ['REVISED-PC-909', null]);
  assert.equal(events.at(-1)[0], 'thread.item');
  assert.equal(events.at(-1)[1].results[0].text, 'REVISED-PC-909');
  log.onText({ deliveryId: 'zz', text: 'x' }); // Thread 밖의 전달은 무시
  log.onText({ deliveryId: 'd2', text: '   ' }); // 빈 글은 무시
  assert.equal(store.getThreadResult('d2').text, undefined);
  store.close();
});

test('옛 판(board.db, text 열 없음)을 열어도 열이 더해진다', () => {
  const file = path.join(tmp(), 'board.db');
  const s1 = new Store(file);
  s1.db.exec('ALTER TABLE thread_results DROP COLUMN text');
  s1.close();
  const s2 = new Store(file);
  const cols = s2.db.prepare('PRAGMA table_info(thread_results)').all().map((c) => c.name);
  assert.ok(cols.includes('text'));
  s2.close();
});

test('features: 대기열의 text_changed가 Thread에 고친 글을 남긴다', () => {
  const src = fs.readFileSync(new URL('../src/features.mjs', import.meta.url), 'utf8');
  assert.match(src, /b\.queue\.on\('text_changed'[^\n]*f\.thread\.onText\(/);
});
