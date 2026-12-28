// OmO 하위 작업 진행: 작업 파일의 상태, 꺼진 OmO가 남긴 running, 다시 도는 작업, 다른 대화의 작업, 지금 하는 일, 읽는 비용
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { omoSubagentProgress, omoTaskOf } from '../src/omo-subagents.mjs';
import { progressReadersOf, registerKindProgress } from '../src/inner-progress.mjs';
import { subsView, TAIL_BYTES } from '../src/subagent-now.mjs';

const T0 = Date.parse('2026-12-28T10:00:00Z'), iso = (n) => new Date(T0 + n * 1000).toISOString();
const J = (...l) => l.map((x) => JSON.stringify(x)).join('\n') + '\n';
function lab(t, cwd = 'C:\\w\\shop') {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'atrium-omosub-')); t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const root = path.join(home, 'projects', 'shop-' + crypto.createHash('sha256').update(cwd).digest('hex').slice(0, 12), 'senpi-task');
  fs.mkdirSync(path.join(root, 'tasks'), { recursive: true });
  let n = 0;
  const put = (id, o = {}) => { const f = path.join(root, 'tasks', id + '.json'); fs.writeFileSync(f, JSON.stringify({ task_id: id, status: 'running', residency_state: 'resident', parent_session_id: 'P', root_session_id: 'P', depth: 1, name: id, task_summary: id + ' 일', created_at: iso(1), started_at: iso(1), updated_at: iso(1), child_session_id: 'c-' + id, spawn_spec: { prompt: 'SECRET' }, ...o })); const at = new Date(T0 + ++n * 10); fs.utimesSync(f, at, at); return f; };
  const rec = (id, ...l) => { const d = path.join(root, 'children', id, 'sessions', id); fs.mkdirSync(d, { recursive: true }); const f = path.join(d, `2026_c-${id}.jsonl`); fs.writeFileSync(f, J({ type: 'session', id: 'c-' + id }, ...l)); return f; };
  const cache = new Map();
  const read = (o = {}) => omoSubagentProgress({ id: 'P', home, cwd, turnStartedAt: T0, now: T0 + 5000, cache, ...o });
  return { home, root, put, rec, read };
}
const states = (p) => p && p.items.map((x) => [x.name, x.state]);
const say = (...content) => ({ type: 'message', timestamp: iso(2), message: { role: 'assistant', content } });
const call = (name, args) => say({ type: 'thinking', thinking: 'SECRET' }, { type: 'toolCall', id: 'k', name, arguments: args });
const result = (text) => ({ type: 'message', timestamp: iso(3), message: { role: 'toolResult', toolCallId: 'k', content: [{ type: 'text', text }] } });

test('상태: resident인 running만 돈다. 끝·실패·취소와 시각', (t) => {
  const { put, read } = lab(t);
  put('a'); put('b', { status: 'completed', terminal_at: iso(3), started_at: iso(2) }); put('c', { status: 'error', terminal_at: iso(4), started_at: iso(3) });
  put('d', { status: 'cancelled', updated_at: iso(4), started_at: iso(4) }); put('e', { residency_state: 'persisted_only', started_at: iso(5) }); put('f', { status: 'pending', started_at: undefined, created_at: iso(6) });
  const p = read();
  assert.deepEqual(states(p), [['a 일', 'running'], ['b 일', 'done'], ['c 일', 'failed'], ['d 일', 'cancelled'], ['e 일', 'cancelled'], ['f 일', 'running']]);
  assert.equal(p.running, 2); assert.equal(p.failed, 1); assert.equal(p.items[1].endedAt, T0 + 3000);
  assert.ok(!JSON.stringify(p).includes('SECRET')); assert.equal(omoTaskOf({ a: 1 }), null);
});

test('다른 대화의 작업은 세지 않고, 하위의 하위는 화살표로', (t) => {
  const { put, read } = lab(t);
  put('a', { parent_session_id: 'Q', root_session_id: 'Q' }); assert.equal(read(), null);
  put('b', { parent_session_id: 'c-x', depth: 2 }); assert.deepEqual(states(read()), [['↳ b 일', 'running']]);
});

test('갑자기 꺼진 OmO가 남긴 resident는 다시 뜬 뒤 취소로 본다. 끝난 세션도', (t) => {
  const { put, read } = lab(t); put('a');
  assert.deepEqual(states(read({ aliveFrom: T0 + 2000 })), [['a 일', 'cancelled']]);
  assert.deepEqual(states(read({ aliveFrom: Infinity })), [['a 일', 'cancelled']]);
  assert.deepEqual(states(read({ aliveFrom: T0 })), [['a 일', 'running']]);
});

test('끝난 작업에 일을 더 시키면 다시 돈다. 오래 그대로인 도는 작업도 남는다', (t) => {
  const { put, read } = lab(t);
  put('a', { status: 'completed', terminal_at: iso(3) }); assert.equal(read().running, 0);
  put('a', { updated_at: iso(4) }); assert.deepEqual([read().running, read().items[0].endedAt], [1, null]);
  assert.equal(read({ now: T0 + 3 * 3600e3, turnStartedAt: T0 + 2 * 3600e3 }).running, 1);
});

test('다음 턴에 일을 더 받은 작업은 그때부터 센다', (t) => {
  const { put, read } = lab(t); put('a', { status: 'completed', terminal_at: iso(3) }); put('b', { status: 'completed', terminal_at: iso(4), started_at: iso(2) }); assert.equal(read().total, 2);
  put('a', { updated_at: iso(100) }); const p = read({ turnStartedAt: T0 + 99000, now: T0 + 101000 });
  assert.deepEqual([p.total, p.running, p.items[0].startedAt], [1, 1, T0 + 100000]);
});

test('쓰는 중인 작업 파일은 앞의 값을 두고 다음에 다시 읽는다. 그대로면 읽지 않는다', (t) => {
  const { put, read } = lab(t); let n = 0;
  const fsx = { ...fs, readFileSync: (...a) => { n++; return fs.readFileSync(...a); } };
  const f = put('a'); read({ fsx }); read({ fsx }); assert.equal(n, 1);
  fs.writeFileSync(f, '{"task_id":"a","sta'); assert.equal(read({ fsx }).running, 1); assert.equal(n, 2);
  read({ fsx }); assert.equal(n, 3, '깨진 채면 다시 본다');
  put('a', { status: 'completed', terminal_at: iso(3) }); assert.equal(read({ fsx }).running, 0);
});

test('경로로 만든 폴더가 없으면 모든 프로젝트에서 부모 대화로 찾는다', (t) => {
  const { put, read } = lab(t); put('a');
  assert.equal(read({ cwd: 'c:/w/shop' }).running, 1); assert.equal(read({ cwd: null }).running, 1); assert.equal(read({ id: 'Q' }), null);
});

test('지금 하는 일: 하위 기록의 마지막 도구. 긴 줄 뒤에 있으면 넓혀 읽고, 경로·생각은 새지 않는다', (t) => {
  const { put, rec, read } = lab(t); put('a'); put('b'); put('c'); put('d');
  rec('a', call('read', { path: 'src/auth.js' }), result('SECRET'));
  rec('b', call('bash', { command: 'npm test' }), result('x'.repeat(TAIL_BYTES * 3)));
  rec('c', call('bash', { command: 'npm test' }), result('x'), say({ type: 'thinking', thinking: 'SECRET' }));
  const v = subsView(read(), { startedAt: T0 }, { now: T0 + 5000 }), now = Object.fromEntries(v.items.map((x) => [x.name[0], x.now]));
  assert.deepEqual(now.a, { k: 'tool', tool: 'Read', input: { file_path: 'src/auth.js' } });
  assert.deepEqual(now.b, { k: 'tool', tool: 'Bash', input: { command: 'npm test' } });
  assert.deepEqual(now.c, { k: 'think' }); assert.equal(now.d, undefined, '기록이 아직 없다');
  assert.ok(!/SECRET|senpi/.test(JSON.stringify(v)));
  rec('a', call('eval', { language: 'js', code: 'const x = 1', summary: '파일 셋 세기' })); assert.deepEqual(subsView(read(), { startedAt: T0 }, { now: T0 + 5000 }).items.find((x) => x.name[0] === 'a').now.input, { command: '파일 셋 세기' });
  rec('d', call('grep', { pattern: 'login' })); assert.equal(subsView(read(), { startedAt: T0 }, { now: T0 + 5000 }).items.find((x) => x.name[0] === 'd').now.tool, 'Grep');
});

test('OmO는 자체 오케스트레이션 세션이라도 종류의 읽개를 쓴다', (t) => {
  t.after(registerKindProgress('omo', 'omo-subagents'));
  assert.deepEqual(progressReadersOf({ kind: 'omo', orch: { on: true, busy: ['proctree'] } }), ['proctree', { reader: 'omo-subagents' }]);
  assert.deepEqual(progressReadersOf({ kind: 'omo' }), [{ reader: 'omo-subagents' }]);
});
