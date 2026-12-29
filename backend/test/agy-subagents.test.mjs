// AGY 서브에이전트 진행: 부모 대화의 행, 뒤 명령을 기다리는 IDLE, 남은 RUNNING, 실패·취소, 역할 이름, 지금 하는 일
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { agySubagentProgress, agyTime } from '../src/agy-subagents.mjs';
import { SUB_STALE_MS } from '../src/claude-subagents.mjs';
import { claudeSubagentProgress } from '../src/claude-subagents.mjs';
import { subsView } from '../src/subagent-now.mjs';

const T0 = Date.parse('2026-12-28T10:00:00Z');
const vint = (n) => { const o = []; do { o.push((n % 128) | (n >= 128 ? 0x80 : 0)); n = Math.floor(n / 128); } while (n > 0); return Buffer.from(o); };
const pb = (...l) => Buffer.concat(l.map(([no, v]) => (typeof v === 'number' ? Buffer.concat([vint(no * 8), vint(v)]) : ((b) => Buffer.concat([vint(no * 8 + 2), vint(b.length), b]))(Buffer.isBuffer(v) ? v : Buffer.from(v)))));
const at = (n) => `2026-12-28 10:00:${String(n).padStart(2, '0')}.1234567+00:00`;
function lab(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'atrium-agysub-')); fs.mkdirSync(path.join(home, 'conversations'));
  const db = new DatabaseSync(path.join(home, 'conversation_summaries.db'));
  db.exec("CREATE TABLE conversation_summaries (conversation_id text PRIMARY KEY, parent_conversation_id text NOT NULL DEFAULT '', nesting_depth integer DEFAULT 0, status text, not_fully_idle numeric DEFAULT 0, killed numeric DEFAULT 0, last_modified_time datetime, raw_summary blob)");
  const kids = {};
  t.after(() => { db.close(); for (const k of Object.values(kids)) k.close(); fs.rmSync(home, { recursive: true, force: true }); });
  const put = (id, o = {}) => { const { parent = 'P', status = 'RUNNING', open = 1, killed = 0, m = 2, start = 1, role = id + ' 일' } = o;
    db.prepare('INSERT OR REPLACE INTO conversation_summaries VALUES (?,?,1,?,?,?,?,?)').run(id, parent, 'CASCADE_RUN_STATUS_' + status, open, killed, at(m), pb([7, pb([1, T0 / 1000 + start], [2, 5e8])], [17, pb([8, pb([1, 'self'], ...(role ? [[2, role]] : []))])])); };
  const step = (id, idx, type, body, status = 3) => { if (!kids[id]) { kids[id] = new DatabaseSync(path.join(home, 'conversations', id + '.db')); kids[id].exec('CREATE TABLE steps (idx integer PRIMARY KEY, status integer, step_payload blob)'); }
    kids[id].prepare('INSERT OR REPLACE INTO steps VALUES (?,?,?)').run(idx, status, pb([1, type], ...body)); };
  const touch = (id, ms) => fs.utimesSync(path.join(home, 'conversations', id + '.db'), new Date(ms), new Date(ms));
  const tool = (name, args) => [[20, pb([7, pb([1, 'c'], [2, name], [3, JSON.stringify(args)])])]];
  const cache = new Map(), read = (o = {}) => agySubagentProgress({ id: 'P', home, turnStartedAt: T0, now: T0 + 5000, cache, ...o });
  return { home, put, step, touch, tool, read };
}
const states = (p) => p && p.items.map((x) => [x.name, x.state]);

test('상태: IDLE이라도 뒤 명령을 기다리면 돈다. 끝난 것은 마지막 단계로 실패와 취소를 가른다', (t) => {
  const { put, step, read } = lab(t);
  put('a'); put('b', { status: 'IDLE', start: 2 }); put('c', { status: 'IDLE', open: 0, m: 9, start: 3 }); put('d', { status: 'IDLE', open: 0, start: 4 }); put('e', { status: 'IDLE', open: 0, start: 5 }); put('f', { killed: 1, start: 6 });
  step('c', 0, 15, []); step('d', 0, 15, [], 7); step('e', 0, 15, [], 6);
  const p = read();
  assert.deepEqual(states(p), [['a 일', 'running'], ['b 일', 'running'], ['c 일', 'done'], ['d 일', 'failed'], ['e 일', 'cancelled'], ['f 일', 'cancelled']]);
  assert.equal(p.items[0].startedAt, T0 + 1500); assert.equal(p.items[2].endedAt, T0 + 9123); assert.equal(p.failed, 1);
});

test('다른 대화의 행은 빼고, 하위의 하위는 화살표로. 요약 파일이 없거나 꼴이 다르면 null', (t) => {
  const { put, read, home } = lab(t);
  put('x', { parent: 'Q' }); assert.equal(read(), null);
  put('a'); put('b', { parent: 'a', start: 2 }); assert.deepEqual(states(read()), [['a 일', 'running'], ['↳ b 일', 'running']]);
  assert.equal(read({ home: home + '-없음' }), null); assert.equal(read({ id: null }), null);
  const bad = fs.mkdtempSync(path.join(os.tmpdir(), 'atrium-agysub-')); t.after(() => fs.rmSync(bad, { recursive: true, force: true }));
  fs.writeFileSync(path.join(bad, 'conversation_summaries.db'), '깨진 파일'); assert.equal(read({ home: bad }), null);
});

test('남은 RUNNING: 지금 프로세스보다 먼저 멈췄거나 한 시간 넘게 그대로면 취소. 대화 파일이 자라면 상태 줄이 옛것이라도 돈다', (t) => {
  const { put, step, touch, read } = lab(t); put('a'); step('a', 0, 15, []); touch('a', T0 + 3000);
  assert.equal(read().running, 1); assert.deepEqual(states(read({ aliveFrom: T0 + 4000 })), [['a 일', 'cancelled']]);
  const late = T0 + SUB_STALE_MS + 60000;
  assert.deepEqual(states(read({ now: late })), [['a 일', 'cancelled']]);
  touch('a', late - 1000); assert.equal(read({ now: late }).running, 1);
});

test('우리가 연 자리의 빈 -wal은 하위가 쓴 것이 아니다. 내용이 있으면 쓴 것이다', (t) => {
  const { home, put, step, touch, read } = lab(t), late = Date.now() + SUB_STALE_MS; put('a'); step('a', 0, 15, []); touch('a', T0 + 3000);
  const wal = path.join(home, 'conversations', 'a.db-wal'); fs.writeFileSync(wal, ''); fs.utimesSync(wal, new Date(late), new Date(late)); assert.deepEqual(states(read({ now: late })), [['a 일', 'cancelled']]);
  fs.writeFileSync(wal, 'x'); fs.utimesSync(wal, new Date(late), new Date(late)); assert.equal(read({ now: late }).running, 1); fs.rmSync(wal);
});

test('행이 먼저 끝나고 마지막 단계가 뒤에 적히거나 한 번 못 읽어도 실패로 고친다', (t) => {
  const { put, step, touch, read } = lab(t); put('a', { status: 'IDLE', open: 0 }); assert.deepEqual(states(read()), [['a 일', 'done']]);
  step('a', 0, 15, [], 7); touch('a', T0 + 4000); assert.deepEqual(states(read()), [['a 일', 'failed']]);
});

test('지난 턴의 하위가 다시 돌면 남의 끝난 갈래를 끌어오지 않는다. 다른 읽개가 캐시를 비워도', (t) => {
  const { home, put, read } = lab(t), next = { turnStartedAt: T0 + 40000, now: T0 + 50000 }, cache = new Map(); put('a', { status: 'IDLE', open: 0, m: 3 }); put('b', { status: 'IDLE', open: 0, m: 4, start: 2 }); assert.equal(read({ cache }).total, 2);
  for (let i = 0; i < 420; i++) cache.set('/claude/' + i, {}); const tr = path.join(home, 'x.jsonl'); fs.mkdirSync(path.join(home, 'x', 'subagents'), { recursive: true }); fs.writeFileSync(tr, ''); claudeSubagentProgress({ transcript: tr, cache }); assert.equal([...cache.keys()].filter((k) => k.startsWith('agy:')).length, 2); assert.ok(cache.size < 400); for (let i = 0; i < 420; i++) cache.set('omo:' + i, {}); cache.set('/claude/x', {}); claudeSubagentProgress({ transcript: tr, cache }); assert.ok(cache.has('/claude/x'), '남의 것이 많다고 제 것을 매번 비우지 않는다');
  put('a', { m: 45 }); const p = read({ ...next, cache }); assert.deepEqual([p.total, p.running], [1, 1]);
  assert.equal(read({ ...next, cache: new Map() }).items[0].startedAt, T0 + 1500, '판을 다시 띄운 뒤에는 멈춘 적이 있는지 모른다: 적힌 시작 그대로');
});

test('이름이 늦게 적히면 다시 읽고, 끝난 갈래가 일을 더 받으면 다시 돈다', (t) => {
  const { put, read } = lab(t);
  put('a', { role: '' }); assert.deepEqual(states(read()), [['a', 'running']]);
  put('a', { status: 'IDLE', open: 0, m: 3 }); assert.deepEqual(states(read()), [['a 일', 'done']]);
  put('a', { m: 4 }); assert.deepEqual([read().running, read().items[0].endedAt], [1, null]);
});

test('지금 하는 일: 마지막 도구. 부모에게 알리기와 뒤 명령 살피기는 건너뛰고, 경로는 새지 않는다', (t) => {
  const { put, step, touch, tool, read, home } = lab(t); put('a');
  const now = () => { const v = subsView(read(), { startedAt: T0 }, { now: T0 + 5000 }); assert.ok(!JSON.stringify(v).includes(path.basename(home))); return v.items[0].now; };
  assert.equal(now(), undefined);
  step('a', 0, 15, tool('run_command', { CommandLine: 'npm test' })); assert.deepEqual(now(), { k: 'tool', tool: 'Bash', input: { command: 'npm test' } });
  step('a', 1, 15, tool('manage_task', { Action: 'status' })); step('a', 2, 15, tool('send_message', { Message: 'SECRET' })); step('a', 3, 101, []); touch('a', T0 + 4000);
  assert.equal(now().input.command, 'npm test');
  step('a', 4, 15, [[20, pb([1, '끝나면 이어서 하겠다'])]]); touch('a', T0 + 4200); assert.deepEqual(now(), { k: 'write' });
  put('a', { status: 'IDLE' }); assert.equal(now().input.command, 'npm test', '뒤 명령을 기다리는 동안');
  step('a', 4, 15, tool('read_file', { Path: 'docs/a.md' })); touch('a', T0 + 4500); assert.deepEqual(now(), { k: 'tool', tool: 'Read', input: { file_path: 'docs/a.md' } });
});

test('시각 글: 소수 일곱 자리와 빈 값', () => { assert.equal(agyTime('2026-12-28 10:00:00.1234567+00:00'), T0 + 123); assert.equal(agyTime('0001-01-01 00:00:00+00:00'), null); assert.equal(agyTime(''), null); });
