// dsh 하위 에이전트 진행: 부모 기록이 알리는 하위 세션, 열린 턴, 다시 도는 하위, 남은 열린 턴, 바깥 하위, 새 프레임만 읽기
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { dshSubagentProgress } from '../src/dsh-subagents.mjs';
import { subsView } from '../src/subagent-now.mjs';

const T0 = Date.parse('2026-12-28T10:00:00Z'), S = (n) => T0 + n * 1000;
const J = (...l) => l.map((x) => JSON.stringify(x)).join('\n') + '\n';
function lab(t, { zstd = true } = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'atrium-dshsub-')); t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const fileOf = (id, project = 'shop') => path.join(home, 'sessions', project, id, 'session.v4.jsonl' + (zstd ? '.zstd' : ''));
  // 프레임 하나를 덧붙인다. mt: 파일 시각
  const add = (id, mt, l, project) => { const f = fileOf(id, project); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.appendFileSync(f, zstd ? zlib.zstdCompressSync(Buffer.from(J(...l))) : J(...l)); fs.utimesSync(f, new Date(S(mt)), new Date(S(mt))); };
  const cache = new Map(), read = (o = {}) => dshSubagentProgress({ file: fileOf('P'), home, turnStartedAt: T0, now: S(5), cache, ...o });
  add('P', 0, [{ type: 'session', id: 'P' }]);
  return { home, add, read, fileOf };
}
const kid = (id, n = 1, o = {}) => ({ type: 'subagent/catalog', time: S(n), data: { childId: id, childCreatedAt: S(n), mode: 'continuable', name: id, label: id + ' 일', ...o } });
const start = (n) => ({ type: 'turn/start', time: S(n), data: {} }), end = (n, kind = 'completed') => ({ type: 'turn/end', time: S(n), data: { reason: { kind } } });
const call = (name, args) => ({ type: 'tool/call', time: S(2), data: { name, callId: 'c', arguments: JSON.stringify(args) } });
const settled = (id, n, stopReason = 'completed') => ({ type: 'user/message', time: S(n), data: { source: { kind: 'subagent-settled', senderSessionId: id, stopReason }, content: [{ type: 'text', text: 'SECRET' }] } });
const states = (p) => p && p.items.map((x) => [x.name, x.state]);

for (const zstd of [true, false]) test(`상태: 열린 턴이 있으면 돈다. 끝난 까닭으로 실패와 취소를 가른다(${zstd ? 'zstd' : '압축 없음'})`, (t) => {
  const { add, read } = lab(t, { zstd }); assert.equal(read(), null);
  add('P', 3, [kid('a', 1), kid('b', 2), kid('c', 3), kid('d', 4), kid('e', 5)]);
  add('a', 3, [start(1), call('bash', { command: 'x' })]); add('b', 3, [start(2), end(3)]); add('c', 3, [start(3), end(4, 'error')]); add('d', 3, [start(4), end(4, 'aborted')]);
  const p = read(); assert.deepEqual(states(p), [['a 일', 'running'], ['b 일', 'done'], ['c 일', 'failed'], ['d 일', 'cancelled'], ['e 일', 'running']]);
  assert.equal(p.items[1].endedAt, S(3)); assert.equal(p.items[0].startedAt, S(1));
});

test('갑자기 꺼져 열린 채 남은 턴은 취소로 본다', (t) => {
  const { add, read } = lab(t); add('P', 1, [kid('a')]); add('a', 3, [start(1)]);
  assert.equal(read().running, 1); assert.deepEqual(states(read({ aliveFrom: S(4) })), [['a 일', 'cancelled']]);
  assert.equal(read({ now: S(4) + 5 * 3600e3 }).running, 1, '오래 조용해도 프로세스가 살아 있으면 돈다(긴 명령)');
});

test('기록을 잠깐 못 읽으면 앞서 안 것을 둔다', (t) => {
  const { add, read, fileOf } = lab(t); add('P', 1, [kid('a', 1), kid('b', 2)]); add('a', 3, [start(1)]); add('b', 3, [start(2)]); assert.equal(read().running, 2);
  add('a', 4, [end(4)]); add('b', 4, [end(4)]); const fsx = { ...fs, openSync: (f, ...a) => { if (f === fileOf('a')) throw Object.assign(new Error('x'), { code: 'EBUSY' }); return fs.openSync(f, ...a); } };
  assert.deepEqual(states(read({ fsx })), [['a 일', 'running'], ['b 일', 'done']]); assert.equal(read().running, 0);
});

test('기록이 없는 하위는 드물게 찾고, 끝난 하위는 온 세션을 뒤지지 않는다', (t) => {
  const { add, read } = lab(t); let n = 0; const find = () => { n++; return null; }; add('P', 1, [kid('a', 1), kid('b', 2)]); add('P', 3, [settled('b', 3)]);
  for (let s = 5; s < 65; s++) assert.deepEqual(states(read({ now: S(s), find })), [['a 일', 'running'], ['b 일', 'done']]); assert.equal(n, 3, '0, 10, 30초');
});

test('다음 턴에 일을 더 받은 하위는 그때부터 센다: 그 사이에 끝난 남의 갈래를 끌어오지 않는다', (t) => {
  const { add, read } = lab(t); add('P', 1, [kid('a', 1), kid('b', 2)]); add('a', 3, [start(1), end(3)]); add('b', 3, [start(2), end(3)]);
  assert.equal(read().total, 2);
  add('a', 100, [start(100)]);
  const again = read({ turnStartedAt: S(99), now: S(101) }); assert.deepEqual([again.total, again.running, again.items[0].startedAt], [1, 1, S(100)]);
  assert.deepEqual(read({ turnStartedAt: S(99), now: S(101), cache: new Map() }).items.map((x) => x.startedAt), [S(100)], '판을 다시 띄운 뒤에도');
  add('a', 103, [end(103)]); assert.deepEqual(read({ turnStartedAt: S(99), now: S(104), cache: new Map() }).items.map((x) => [x.startedAt, x.state]), [[S(100), 'done']], '두 번 읽는 사이에 다시 돌고 끝났다'); assert.deepEqual([read({ turnStartedAt: S(99), now: S(104) }).total, read({ turnStartedAt: S(99), now: S(104) }).running], [1, 0]);
});

test('바깥 도구로 도는 하위는 끝 알림으로만 안다. 하위의 하위와 다른 프로젝트 폴더의 하위도 찾는다', (t) => {
  const { add, read } = lab(t); add('P', 1, [kid('x', 1, { mode: 'external' }), kid('a', 2)]); add('a', 3, [start(2), kid('g', 3)], 'other'); add('g', 3, [start(3)]);
  assert.deepEqual(states(read()), [['x 일', 'running'], ['a 일', 'running'], ['↳ g 일', 'running']]);
  add('P', 4, [settled('x', 4, 'error')]); assert.deepEqual(states(read())[0], ['x 일', 'failed']);
});

test('지금 하는 일은 새 프레임만 풀어 안다. 쓰는 중인 프레임은 다음에', (t) => {
  const { add, read, fileOf } = lab(t); add('P', 1, [kid('a')]); add('a', 2, [start(1), call('read', { path: 'docs/a.md' })]);
  const now = () => { const v = subsView(read(), { startedAt: T0 }, { now: S(5) }); assert.ok(!/SECRET|zstd/.test(JSON.stringify(v))); return v.items[0].now; };
  assert.deepEqual(now(), { k: 'tool', tool: 'Read', input: { file_path: 'docs/a.md' } });
  const frame = zlib.zstdCompressSync(Buffer.from(J(call('bash', { command: 'npm test' })))), f = fileOf('a');
  fs.appendFileSync(f, frame.subarray(0, 12)); assert.equal(now().tool, 'Read');
  fs.appendFileSync(f, frame.subarray(12)); assert.deepEqual(now().input, { command: 'npm test' });
  const sizes = []; const real = fs.readSync; t.mock.method(fs, 'readSync', (...a) => { sizes.push(a[3]); return real(...a); });
  add('a', 3, [call('bash', { command: 'ls' }), call('send_message', { message: 'SECRET' })]); assert.equal(now().input.command, 'ls'); assert.ok(sizes.length === 1 && sizes[0] < 200, JSON.stringify(sizes));
});

test('다시 돌기 시작하면 앞 회차의 마지막 명령을 지금 하는 일로 보이지 않는다', (t) => {
  const { add, read } = lab(t); add('P', 1, [kid('a')]); add('a', 2, [start(1), call('bash', { command: 'old' })]);
  const now = () => subsView(read(), { startedAt: T0 }, { now: S(5) }).items[0].now; assert.equal(now().input.command, 'old');
  add('a', 3, [end(3), start(4)]); assert.equal(now(), undefined); add('a', 4, [call('bash', { command: 'new' })]); assert.equal(now().input.command, 'new');
});

test('하위 기록에 턴 끝이 없어도 부모가 끝 알림을 받았으면 끝났다. 끝을 못 적고 꺼진 회차는 다시 돈 때의 시작을 가리지 않는다', (t) => {
  const { add, read } = lab(t); add('P', 1, [kid('a', 1), kid('b', 2)]); add('a', 3, [start(1)]); add('b', 3, [start(2), end(3)]); add('P', 4, [settled('a', 4, 'error')]);
  assert.deepEqual(states(read({ now: S(4) + 36e6 })), [['a 일', 'failed'], ['b 일', 'done']]);
  add('a', 100, [start(100)]); const p = read({ turnStartedAt: S(99), now: S(101), cache: new Map() }); assert.deepEqual([p.total, p.running, p.items[0].startedAt], [1, 1, S(100)]);
});
