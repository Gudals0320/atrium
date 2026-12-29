// AGY 대화 기록의 턴 끝과 도는 작업(agy-tasks.mjs) 시험. 기록의 꼴은 1.6.5 실측이고 내용은 지어낸 것이다
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { newRuntime, applyTermStatus, deriveState } from '../src/state.mjs';
import { pollAgy, LOOK_MS, readAgyNow, agyItems, agyResting, turnEndOf } from '../src/agy-tasks.mjs';

const SEC = 1000, CID = '0a0a0a0a-1111-4222-8333-444444444444', T0 = Math.floor(Date.now() / 1000) * 1000 - 600 * SEC;
// protobuf 쓰기: 수는 varint, 글과 묶음은 길이를 앞에
const vint = (n) => { const o = []; do { const b = n % 128; n = Math.floor(n / 128); o.push(n ? b + 128 : b); } while (n); return Buffer.from(o); };
const pb = (o) => Buffer.concat(Object.entries(o).flatMap(([k, v]) => (typeof v === 'number' ? [vint(k * 8), vint(v)] : (() => { const b = Buffer.isBuffer(v) ? v : Buffer.from(v); return [vint(k * 8 + 2), vint(b.length), b]; })())));
const stamp = (ms) => new Date(ms).toISOString().replace('T', ' ').replace('Z', '0000+00:00');
function agyHome() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-agy-tasks-')); fs.mkdirSync(path.join(home, 'conversations'));
  const sum = new DatabaseSync(path.join(home, 'conversation_summaries.db')), con = new DatabaseSync(path.join(home, 'conversations', CID + '.db'));
  sum.exec("CREATE TABLE conversation_summaries (conversation_id text PRIMARY KEY, status text, not_fully_idle numeric, last_modified_time datetime)");
  con.exec('CREATE TABLE steps (idx integer PRIMARY KEY, step_type integer, status integer, task_details blob, step_payload blob)');
  const row = (status, open, at) => sum.prepare('INSERT OR REPLACE INTO conversation_summaries VALUES (?,?,?,?)').run(CID, 'CASCADE_RUN_STATUS_' + status, open ? 1 : 0, stamp(at));
  let n = 0;
  const step = (type, status = 3, task = null, payload = Buffer.alloc(0)) => { con.prepare('INSERT INTO steps VALUES (?,?,?,?,?)').run(n, type, status, task, payload); return n++; };
  const task = (tool, args, { at, status = 2, name = '' } = {}) => step(132, status, pb({ 1: CID + '/task-' + n, 4: args.CommandLine || 'x', ...(name ? { 7: name } : {}), 8: pb({ 1: Math.floor(at / 1000), 2: 5e8 }) }), pb({ 1: 132, 5: pb({ 4: pb({ 1: 'c1', 2: tool, 3: JSON.stringify(args) }) }) }));
  return { home, file: path.join(home, 'conversations', CID + '.db'), row, step, task, end: (i, status = 3) => con.prepare('UPDATE steps SET status = ? WHERE idx = ?').run(status, i), done: () => { sum.close(); con.close(); fs.rmSync(home, { recursive: true, force: true }); } };
}
function session(at = T0) { const rt = newRuntime({ kind: 'agy', hooked: false, now: at - 60 * SEC }); rt.term.present = true; applyTermStatus(rt, 'idle', at - 50 * SEC); return { sessionId: 'a', name: 'a', kind: 'agy', paneId: 'a:p1', rt }; }

test('도는 작업의 종류, 이름, 시작한 때, 다음 때. 앞서 뜬 AGY가 남긴 작업과 끝난 작업은 세지 않는다', () => {
  const h = agyHome(); h.row('IDLE', 1, T0 + 9 * SEC);
  h.task('run_command', { CommandLine: 'npm run dev' }, { at: T0 - 9999 * SEC, name: '옛 서버' });
  h.task('run_command', { CommandLine: 'npm run dev' }, { at: T0 + SEC, name: '개발 서버' }); h.task('run_command', { CommandLine: 'node  watch.js' }, { at: T0 + 2 * SEC }); h.task('run_command', { CommandLine: 'x' }, { at: T0 + 2 * SEC, status: 3 }); h.task('run_command', { CommandLine: 'x' }, { at: T0 + 2 * SEC, status: 6 });
  h.task('schedule', { DurationSeconds: '600', Prompt: '다시 보기' }, { at: T0 + 3 * SEC }); h.task('schedule', { CronExpression: '*/30 * * * *', Prompt: '살피기' }, { at: T0 + 4 * SEC });
  const r = readAgyNow({ id: CID, home: h.home, since: T0, now: T0 + 10 * SEC });
  assert.deepEqual([r.idle, r.open, r.at, r.last], [true, true, T0 + 9 * SEC, 6]);
  assert.deepEqual(r.items.map((x) => [x.kind, x.label, x.id, x.startedAt]), [['shell', '개발 서버', 'task-1', T0 + 1500], ['shell', 'node watch.js', 'task-2', T0 + 2500], ['timer', '다시 보기', 'task-5', T0 + 3500], ['cron', '살피기', 'task-6', T0 + 4500]]);
  assert.equal(r.items[2].until, T0 + 603500); assert.ok(r.items[3].until > T0 && r.items[3].until <= T0 + 1810 * SEC); assert.equal(new Date(r.items[3].until).getMinutes() % 30, 0);
  assert.equal(readAgyNow({ id: 'none', home: h.home }), null); assert.equal(readAgyNow({ id: CID, home: path.join(h.home, 'none') }), null); h.done();
});

test('턴이 끝난 때: 터미널은 working인데 기록이 IDLE이면 쉬는 것. 새 턴이 막 열린 때의 옛 IDLE은 아니다. 스스로 이은 턴은 새 끝', () => {
  const h = agyHome(), s = session(), poll = (now) => pollAgy(s, { recordOf: () => h.file, now }), v = () => [agyResting(s), turnEndOf(s.rt)];
  h.row('IDLE', 1, T0 - 30 * SEC); h.step(14); applyTermStatus(s.rt, 'working', T0);
  poll(T0 + 1); assert.deepEqual(v(), [false, 0], '행은 아직 앞 턴의 것');
  h.row('RUNNING', 1, T0 + SEC); const a = h.task('run_command', { CommandLine: 'ping' }, { at: T0 + 2 * SEC }); h.step(15); assert.equal(poll(T0 + 3 * SEC), true); assert.deepEqual(v(), [false, 0]); assert.equal(agyItems(s).length, 1, '턴 중에도 안다');
  h.row('IDLE', 1, T0 + 5 * SEC); assert.equal(poll(T0 + 8 * SEC), true); assert.deepEqual(v(), [true, T0 + 5 * SEC]); assert.equal(deriveState(s.rt).state, 'working', '세션 상태와 rt.turn은 그대로'); assert.equal(s.rt.turn.endedAt, null);
  assert.equal(poll(T0 + 13 * SEC), false, '바뀐 것이 없다');
  // 명령이 끝나 스스로 새 턴을 열었다. 터미널은 줄곧 working
  h.end(a); h.step(101); h.row('RUNNING', 1, T0 + 60 * SEC); poll(T0 + 61 * SEC); assert.deepEqual(v(), [false, 0]); assert.equal(agyItems(s).length, 0);
  const b = h.task('run_command', { CommandLine: 'ping' }, { at: T0 + 62 * SEC }); h.step(15); h.row('IDLE', 1, T0 + 65 * SEC); poll(T0 + 66 * SEC); assert.deepEqual(v(), [true, T0 + 65 * SEC], '둘째 끝');
  // 짧은 턴을 두 살피기 사이에 놓쳐도 줄 번호로 안다
  h.end(b); h.step(101); h.task('run_command', { CommandLine: 'ping' }, { at: T0 + 80 * SEC }); h.step(15); h.row('IDLE', 1, T0 + 82 * SEC); poll(T0 + 84 * SEC); assert.deepEqual(v(), [true, T0 + 82 * SEC]);
  // 턴 없이 터미널만 쉬게 되면 끝난 때는 그대로, 마지막 턴이 있었으면 그 끝
  applyTermStatus(s.rt, 'idle', T0 + 90 * SEC); poll(T0 + 90 * SEC); assert.equal(turnEndOf(s.rt), T0 + 82 * SEC); h.step(101); h.step(15); poll(T0 + 95 * SEC); assert.equal(turnEndOf(s.rt), T0 + 90 * SEC);
  applyTermStatus(s.rt, 'working', T0 + 100 * SEC); assert.equal(turnEndOf(s.rt), 0, '새 턴'); h.done();
});

test('읽는 때: 일하는 중, 작업이 남은 동안, 쉬게 된 뒤 잠깐. 쉬고 작업이 없으면 읽지 않는다. 기록이 없으면 모름', () => {
  const h = agyHome(), s = session(); let reads = 0; const cost = { n: 0, ms: 0, max: 0 }, poll = (now) => pollAgy(s, { recordOf: () => { reads++; return h.file; }, cost, now });
  poll(T0); assert.equal(reads, 0); applyTermStatus(s.rt, 'working', T0); h.row('RUNNING', 1, T0); h.step(14); poll(T0 + SEC); assert.equal(reads, 1);
  // 뒤에 남겨 둔 명령(IsDaemon): 터미널은 idle이다
  const d = h.task('run_command', { CommandLine: 'server', IsDaemon: true }, { at: T0 + 2 * SEC }); h.row('IDLE', 0, T0 + 3 * SEC); applyTermStatus(s.rt, 'idle', T0 + 3 * SEC); poll(T0 + 4 * SEC); assert.equal(agyItems(s).length, 1); assert.equal(agyResting(s), false);
  poll(T0 + 999 * SEC); assert.equal(reads, 3, '작업이 남은 동안'); h.end(d, 6); poll(T0 + 1004 * SEC); assert.deepEqual(agyItems(s), []); poll(T0 + 1009 * SEC); assert.equal(reads, 4); assert.equal(cost.n, 4);
  assert.deepEqual(agyItems(s, { kind: 'subagents', items: [{ name: '조사', state: 'running', startedAt: 5 }, { name: '끝', state: 'done' }] }), [{ kind: 'agent', label: '조사', startedAt: 5 }]);
  applyTermStatus(s.rt, 'working', T0 + 2000 * SEC); poll(T0 + 2001 * SEC); assert.equal(reads, 5); pollAgy(s, { recordOf: () => { reads++; return h.file; }, every: LOOK_MS, now: T0 + 2006 * SEC }); assert.equal(reads, 5, '주기 살피기는 10초에 한 번'); pollAgy(s, { recordOf: () => { reads++; return h.file; }, every: LOOK_MS, now: T0 + 2011 * SEC }); assert.equal(reads, 6);
  assert.equal(pollAgy(s, { recordOf: () => null }), true); assert.equal(agyItems(s), null, '모름: 전처럼 프로세스와 화면 줄'); s.rt.sleep = { at: 1 }; assert.equal(pollAgy(s, { recordOf: () => h.file }), false); h.done();
});
