// P397: 판 예약 화면의 백엔드 몫. 세션 요약 sched { n, nextAt }(schedule-board.mjs schedOf, features.mjs summaryExtra),
//   예약이 바뀌면 대상 세션 요약을 다시 보냄(노드 배지·맵 카드·휴대폰 줄이 따라온다), 휴대폰 줄 rowOf의 sched, schedule.updated는 그 세션을 연 휴대폰에만.
//   불변식: 예약은 세션 종류(Claude Code·Codex·AGY·dsh)와 상관없이 같은 sched를 낸다. 끝난 예약(취소)은 sched에서 빠진다
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { Store } from '../src/store.mjs';
import { attachSchedules } from '../src/schedule-board.mjs';
import { rowOf, phoneRoute, PhoneFeed } from '../src/phone.mjs';
import { flush } from './wait.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-p397-'));
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const H = 3600_000;

function board() {
  const dir = tmp();
  const store = new Store(path.join(dir, 'board.db'));
  const sessions = new Map();
  for (const [id, kind] of [['c', 'claude'], ['x', 'codex'], ['a', 'agy'], ['d', 'dsh'], ['sh', 'shell']]) sessions.set(id, { sessionId: id, name: 'n-' + id, kind, rt: { turn: {}, term: {} } });
  const broadcasts = [], bumped = [];
  const q = new EventEmitter();
  q.enqueue = (sid) => ({ deliveryId: 'd-' + sid, status: 'queued' });
  const b = {
    store, sessions, log() {}, cfg: {}, adapter: { connected: true }, termOk: true, queue: q, sleeper: null, branch: null,
    api: { broadcast: (ev, d) => broadcasts.push([ev, d]) },
    broadcastSession: (s) => bumped.push(s.sessionId),
    resolve: (ref) => { const s = sessions.get(ref); if (!s) throw Object.assign(new Error('nf'), { code: 'not_found' }); return s; },
  };
  const f = { thread: { add() {} } };
  const sb = attachSchedules(b, f, { timers: false });
  return { b, sb, broadcasts, bumped, stop: () => { sb.stop(); store.close(); fs.rmSync(dir, { recursive: true, force: true }); } };
}

test('P397 세션 요약 sched: 열린 예약 수와 가장 이른 때, 끝나면 빠진다. 바뀔 때마다 대상 세션 요약을 다시 보낸다(한 틱에 한 번)', async () => {
  const x = board();
  try {
    const h = x.sb.handlers;
    assert.equal(x.sb.schedOf('c'), null, '없으면 null');
    const a = h['schedule.create']({ session: 'c', text: 'one', in: '2h' });
    const b2 = h['schedule.create']({ session: 'c', text: 'two', in: '1h' });
    const s = x.sb.schedOf('c');
    assert.equal(s.n, 2);
    assert.equal(s.nextAt, b2.dueAt, '가장 이른 때');
    await flush(); // P405: setImmediate로 미룬 요약 보내기는 tick(5) 대신 flush()로(바쁜 PC에서 5ms 시계가 먼저 울렸다)
    assert.deepEqual(x.bumped, ['c'], '같은 틱의 두 바뀜은 한 번');
    assert.ok(x.broadcasts.some(([ev, d]) => ev === 'schedule.updated' && d.id === a.id));
    h['schedule.cancel']({ id: b2.id });
    assert.deepEqual(x.sb.schedOf('c'), { n: 1, nextAt: a.dueAt, repeat: false }); // P407: repeat(배지 아이콘)
    await flush(); // P405: setImmediate로 미룬 요약 보내기는 tick(5) 대신 flush()로(바쁜 PC에서 5ms 시계가 먼저 울렸다)
    assert.deepEqual(x.bumped, ['c', 'c']);
    h['schedule.cancel']({ id: a.id });
    assert.equal(x.sb.schedOf('c'), null);
  } finally { x.stop(); }
});

test('P397 불변식: 네 종류(Claude Code·Codex·AGY·dsh) 모두 같은 sched, 셸은 걸 수 없다', () => {
  const x = board();
  try {
    const h = x.sb.handlers;
    const at = Date.now() + 3 * H;
    for (const id of ['c', 'x', 'a', 'd']) h['schedule.create']({ session: id, text: 'ping', in: '3h' });
    const got = ['c', 'x', 'a', 'd'].map((id) => x.sb.schedOf(id));
    for (const g of got) { assert.equal(g.n, 1); assert.ok(Math.abs(g.nextAt - at) < 5000); }
    assert.throws(() => h['schedule.create']({ session: 'sh', text: 'ping', in: '1h' }), (e) => e.code === 'not_agent');
  } finally { x.stop(); }
});

test('P397 휴대폰: rowOf가 sched를 싣고, schedule.updated는 그 세션을 연 휴대폰에만 간다', () => {
  const sum = { sessionId: 'c', name: 'n', state: 'ready', kind: 'claude', sched: { n: 2, nextAt: 123 } };
  assert.deepEqual(rowOf(sum).sched, { n: 2, nextAt: 123, repeat: false }); // P407: repeat
  assert.equal(rowOf({ ...sum, sched: null }).sched, undefined, '없으면 칸도 없다(줄 크기 그대로)');
  const feed = new PhoneFeed({ boot: 'b' });
  const pick = phoneRoute(feed, { sessions: new Map() }, 'schedule.updated', { id: 1, target: 'c', status: 'active' });
  assert.deepEqual(pick({ phoneOpen: 'c' }), ['schedule.updated', { id: 1, target: 'c', status: 'active' }]);
  assert.equal(pick({ phoneOpen: 'x' }), null);
  assert.equal(pick({ phoneOpen: null }), null);
});
