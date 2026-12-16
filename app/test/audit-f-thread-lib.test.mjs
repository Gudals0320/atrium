// 감사 F 13: Thread "이전 기록"을 거듭 읽으면 서버가 둔 가장 앞 줄까지 보인다(창의 줄 상한이 방금 읽은 앞쪽을 버리지 않는다).
// 새 줄이 와서 앞쪽을 버리면 커서(before)도 남은 가장 앞 줄로 돌려 다시 읽을 수 있다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ThreadLog, THREAD_KEEP } from '../../backend/src/thread.mjs';
import { mergeThread, THREAD_WINDOW } from '../src/renderer/lib/thread.js';

// 번호 1..n인 가짜 저장소에 실제 ThreadLog.list를 붙인다
function server(n) {
  let rows = Array.from({ length: n }, (_, i) => ({ itemId: 'i' + (i + 1), seq: i + 1, t: i + 1, text: 'x', targets: [] }));
  const store = {
    threadItems: ({ before = null, limit }) => { const l = rows.filter((r) => before == null || r.seq < before); return l.slice(-limit); },
    threadResults: () => [],
  };
  const log = new ThreadLog({ store, broadcast() {}, runtimeOf: () => null });
  return { log, add(k) { const s = rows.at(-1).seq + 1; rows.push({ itemId: 'i' + s, seq: s, t: s, text: 'x', targets: [] }); return rows.at(-1); } };
}
// 창의 loadThread와 같은 흐름
function client(srv) {
  const st = { thread: new Map(), more: false, before: null };
  const put = (items, opt) => { const r = mergeThread(st.thread, items, { more: st.more, before: st.before, ...opt }); st.thread = r.thread; st.more = r.more; st.before = r.before; };
  return {
    st,
    load(older = false) { const r = srv.log.list(older && st.before ? { before: st.before, limit: 50 } : { limit: 50 }); put(r.items, { front: older, more: r.more, before: r.before }); },
    event(it) { put([it]); },
    first: () => [...st.thread.values()][0].seq,
  };
}

test('13 이전 기록: 서버가 둔 500줄을 50줄씩 끝까지 읽으면 1번이 보이고 더 없음', () => {
  assert.equal(THREAD_KEEP, 500);
  const c = client(server(500));
  c.load();
  assert.equal(c.first(), 451);
  for (let i = 0; i < 9; i++) c.load(true);
  assert.equal(c.first(), 1, '가장 앞 줄이 보인다');
  assert.equal(c.st.more, false);
  assert.equal(c.st.thread.size, 500);
});

test('13 새 줄이 앞쪽을 버리면 커서도 남은 가장 앞 줄로 돌아가 다시 읽을 수 있다', () => {
  const srv = server(320);
  const c = client(srv);
  c.load();
  for (let i = 0; i < 6; i++) c.load(true); // 320줄 다
  assert.equal(c.first(), 1);
  // 처음 창 상한(300)보다 커도 사람이 읽어 키운 크기(320)는 그대로 두고, 넘친 가장 앞 줄 하나만 버리며 커서를 맞춘다
  c.event(srv.add());
  assert.equal(c.st.thread.size, 320);
  assert.equal(c.first(), 2);
  assert.deepEqual([c.st.before, c.st.more], [2, true]);
  c.load(true);
  assert.equal(c.first(), 1, '버린 줄도 이전 기록으로 다시 읽는다');
  // 상한을 넘을 만큼 오면 앞을 버리고 커서를 맞춘다
  const big = client(server(10));
  big.load();
  for (let i = 0; i < THREAD_WINDOW + 5; i++) big.event({ itemId: 'n' + i, seq: 100 + i, t: 0, text: 'y', targets: [] });
  assert.equal(big.st.thread.size, THREAD_WINDOW);
  assert.equal(big.st.before, big.first(), '커서 = 남은 가장 앞 줄');
  assert.equal(big.st.more, true);
});
