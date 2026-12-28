// 읽기 화면의 서브에이전트 줄(session.read의 subs): 기록 끝에서 지금 하는 일 찾기, 자랐을 때만 읽기, 줄을 보이는 동안, 끊긴·실패한 갈래, 경로가 새지 않음
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { lastStep, nowOf, subsView, ITEMS_MAX, TAIL_BYTES } from '../src/subagent-now.mjs';
import { claudeSubagentProgress, tailOf, SUB_QUIET_MS } from '../src/claude-subagents.mjs';
import { progressSig, stepProgress } from '../src/inner-progress.mjs';
import { ReadView } from '../src/read-view.mjs';

const iso = (ms) => new Date(ms).toISOString();
const J = (...l) => l.map((x) => JSON.stringify(x)).join('\n') + '\n';
const user = (text, at = 1) => ({ type: 'user', isSidechain: true, message: { role: 'user', content: text }, timestamp: iso(at) });
const say = (content, at = 1, more = {}) => ({ type: 'assistant', isSidechain: true, message: { role: 'assistant', content, stop_reason: 'tool_use', ...(more.message || {}) }, timestamp: iso(at), ...(more.line || {}) });
const use = (name, input, at) => say([{ type: 'tool_use', id: 'u1', name, input }], at);
const result = (text, at = 1) => ({ type: 'user', isSidechain: true, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'u1', content: text }] }, timestamp: iso(at) });
const attach = { type: 'attachment', attachment: { type: 'hook_success', hookEvent: 'PostToolUse' }, timestamp: iso(1) };

function convo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atrium-subnow-')), transcript = path.join(dir, 'aaaa.jsonl'), sub = path.join(dir, 'aaaa', 'subagents');
  fs.writeFileSync(transcript, '{}\n'); fs.mkdirSync(sub, { recursive: true });
  const add = (id, lines, { meta = { description: id }, mtime = null } = {}) => { const f = path.join(sub, `agent-${id}.jsonl`); fs.writeFileSync(f, J(...lines)); fs.writeFileSync(path.join(sub, `agent-${id}.meta.json`), JSON.stringify(meta)); if (mtime) fs.utimesSync(f, new Date(mtime), new Date(mtime)); return f; };
  return { transcript, sub, add };
}

test('지금 하는 일: 마지막 도구 호출의 이름과 요점 하나. 결과·hook 줄은 건너뛰고, 글·생각 걸음은 그것으로', () => {
  assert.deepEqual(lastStep(J(user('일'), use('Read', { file_path: 'C:\\a\\auth.js', offset: 3 }), result('SECRET'), attach)), { k: 'tool', tool: 'Read', input: { file_path: 'C:\\a\\auth.js' } });
  assert.deepEqual(lastStep(J(use('Bash', { command: 'npm test', description: '시험' }))), { k: 'tool', tool: 'Bash', input: { command: 'npm test' } });
  assert.deepEqual(lastStep(J(use('REPL', { code: 'const x = 1', description: '파일 셋 읽기' }))).input, { command: '파일 셋 읽기' });
  assert.deepEqual(lastStep(J(use('Edit', { file_path: 'a.js', old_string: 'SECRET', new_string: 'SECRET' }))).input, { file_path: 'a.js' });
  assert.deepEqual(lastStep(J(use('Read', { file_path: 'a' }), result('x'), say([{ type: 'text', text: '정리하면' }]))), { k: 'write' });
  assert.deepEqual(lastStep(J(use('Read', { file_path: 'a' }), result('x'), say([{ type: 'thinking', thinking: '', signature: 's' }]))), { k: 'think' });
  assert.deepEqual(lastStep(J(user('첫 지시'))), { k: 'think' });
  assert.equal(lastStep('{"broken'), null); assert.equal(lastStep(''), null); assert.equal(lastStep(J(null, 3, attach)), null);
  assert.ok(lastStep(J(use('Bash', { command: 'x'.repeat(9000) }))).input.command.length <= 121, '길이 상한(말줄임표까지)');
});

test('지금 하는 일(Codex): 같은 도구 이름으로 맞추고, 부모에게서 물려받은 기록은 보지 않는다', () => {
  const call = (ordinal, name, args) => ({ ordinal, type: 'response_item', payload: { type: 'function_call', name, call_id: 'c', arguments: JSON.stringify(args) } });
  const out = (ordinal) => ({ ordinal, type: 'response_item', payload: { type: 'function_call_output', call_id: 'c', output: 'SECRET' } });
  assert.deepEqual(lastStep(J(call(5, 'exec_command', { cmd: 'rg auth src' }), out(6), { ordinal: 7, type: 'event_msg', payload: { type: 'token_count' } }), 'codex', 3), { k: 'tool', tool: 'Bash', input: { command: 'rg auth src' } });
  assert.equal(lastStep(J(call(1, 'exec_command', { cmd: '부모의 명령' })), 'codex', 3), null);
});

test('기록이 자랐을 때만 끝 조각을 읽고, 끝 조각에 걸음이 없으면 앞서 안 것을 둔다', () => {
  const { add } = convo(); let reads = 0, bytes = 0;
  const fsx = { ...fs, statSync: fs.statSync, openSync: fs.openSync, closeSync: fs.closeSync, readSync: (...a) => { reads++; const n = fs.readSync(...a); bytes = n; return n; } };
  const file = add('a', [user('일'), result('긴 앞부분 '.repeat(60000)), use('Read', { file_path: 'auth.js' })]);
  const c = { file, src: 'claude' };
  assert.equal(nowOf(c, fsx).input.file_path, 'auth.js'); assert.equal(reads, 1); assert.ok(bytes <= TAIL_BYTES);
  nowOf(c, fsx); assert.equal(reads, 1, '그대로면 읽지 않는다');
  fs.appendFileSync(file, J(result('y'.repeat(TAIL_BYTES * 2))));
  assert.equal(nowOf(c, fsx).input.file_path, 'auth.js', '긴 결과 한 줄뿐이면 앞의 것'); assert.equal(reads, 2);
  fs.appendFileSync(file, J(use('Bash', { command: 'npm test' })));
  assert.equal(nowOf(c, fsx).input.command, 'npm test');
  assert.equal(nowOf({ file: file + '.없음', src: 'claude' }), null); assert.equal(nowOf(null), null);
});

test('줄을 보이는 동안: 도는 갈래가 있으면 턴이 끝나도 보이고, 다 끝나면 그 턴이 답을 낼 때까지', () => {
  const { transcript, add } = convo(); const now = Date.now(), turn = { startedAt: now - 60000, endedAt: null };
  add('a', [user('일', now - 50000), use('Read', { file_path: 'auth.js' }, now - 1000)]);
  add('b', [user('일', now - 49000)], { meta: { description: 'b', finished: true }, mtime: now - 20000 });
  const p = claudeSubagentProgress({ transcript, turnStartedAt: turn.startedAt, now });
  const v = subsView(p, turn);
  assert.deepEqual([v.total, v.running, v.failed, v.cancelled], [2, 1, 0, 0]);
  assert.equal(v.items[0].now.tool, 'Read'); assert.equal('now' in v.items[1], false);
  assert.ok(!JSON.stringify(v).includes('subagents'), '기록 경로는 싣지 않는다'); assert.ok(!JSON.stringify(p).includes('agent-a.jsonl'));
  assert.ok(subsView(p, { ...turn, endedAt: now }), '턴이 끝나도 백그라운드가 돌면 보인다');
  const done = { ...p, running: 0, finished: true, items: p.items.map((x) => ({ ...x, state: 'done', endedAt: now - 20000 })) };
  assert.equal(subsView(done, turn).running, 0);
  assert.equal(subsView(done, { ...turn, endedAt: now }), null, '답을 냈다');
  assert.equal(subsView(done, { startedAt: now, endedAt: null }), null, '다음 턴에는 다시 나오지 않는다');
  assert.equal(subsView(null, turn), null); assert.equal(subsView({ ...p, kind: 'dag' }, turn), null);
  const many = { kind: 'subagents', items: Array.from({ length: 90 }, (_, i) => ({ name: 'n' + i, state: i < 5 ? 'running' : 'done', startedAt: now - i, endedAt: i < 5 ? null : now - i })) };
  const m = subsView(many, turn); assert.equal(m.items.length, ITEMS_MAX); assert.equal(m.total, 90); assert.equal(m.items.filter((x) => x.state === 'running').length, 5);
});

test('사람이 턴을 끊은 갈래는 취소, API 오류로 끝난 갈래는 실패. 도는 갈래로 남지 않는다', () => {
  const { transcript, add } = convo(); const now = Date.now(), at = now - 50000, old = now - SUB_QUIET_MS - 5000;
  add('cut', [user('일', at), use('Bash', { command: 'x' }, at), user([{ type: 'text', text: '[Request interrupted by user for tool use]' }], old)], { mtime: old });
  add('bad', [user('일', at + 1), say([{ type: 'text', text: 'API Error' }], old, { message: { stop_reason: 'stop_sequence' }, line: { isApiErrorMessage: true } })], { mtime: old });
  add('ok', [user('일', at + 2), say([{ type: 'text', text: '끝' }], old, { message: { stop_reason: 'end_turn' } })], { mtime: old });
  const p = claudeSubagentProgress({ transcript, turnStartedAt: at - 1000, now });
  assert.deepEqual(p.items.map((x) => x.state), ['cancelled', 'failed', 'done']); assert.deepEqual([p.failed, p.running, p.finished], [1, 0, true]);
  assert.equal(tailOf(J(use('Bash', {}), result('ok'))).cut, false, '도구 결과는 끊긴 것이 아니다');
});

test('지금 하는 일이 바뀌어도 세션 요약은 다시 나가지 않는다', () => {
  const { transcript, add } = convo(); const now = Date.now(); const file = add('a', [user('일', now - 5000)]);
  const cache = new Map(), read = () => claudeSubagentProgress({ transcript, turnStartedAt: now - 6000, now, cache });
  const a = stepProgress(null, read(), { working: true }).shown; subsView(a, null);
  fs.appendFileSync(file, J(use('Read', { file_path: 'x.js' }, now)));
  const b = read(); assert.equal(subsView(b, null).items[0].now.tool, 'Read'); assert.equal(progressSig(a), progressSig(b)); assert.equal(JSON.stringify(b).includes('x.js'), false);
});

test('session.read의 답에 subs가 실린다(진행이 없으면 null)', async () => {
  const { transcript, add } = convo(); const now = Date.now(); add('a', [user('일', now - 5000), use('Grep', { pattern: 'login' }, now)]);
  const p = claudeSubagentProgress({ transcript, turnStartedAt: now - 6000, now });
  const s = { sessionId: 's1', name: 'c', kind: 'claude', cwd: '.', rt: { transcriptPath: transcript, turn: { startedAt: now - 6000, endedAt: null } } };
  fs.writeFileSync(transcript, J({ type: 'user', message: { role: 'user', content: '셋에게 맡겨' }, timestamp: iso(now - 6000) }));
  const b = { sessions: new Map([['s1', s]]), resolve: () => s, modelFileOf: () => transcript, store: { deliveriesBefore: () => [], deliveriesFrom: () => [], getDelivery: () => null, getSession: () => null }, cfg: {}, progress: { view: () => p } };
  const rv = new ReadView(b); const r = await rv.read({ session: 's1' });
  assert.equal(r.ok, true, r.why); assert.equal(r.subs.items[0].now.input.pattern, 'login');
  const next = await rv.read({ session: 's1', rec: r.rec, afterSeq: r.lastSeq }); assert.equal(next.subs.running, 1);
  b.progress = null; assert.equal((await rv.read({ session: 's1' })).subs, null);
});
