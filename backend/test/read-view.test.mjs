// 읽기 화면(판 쪽): 대화 기록 → 그릴 것(session.read)과 판 설정 cardFace. 표본 기록은 모두 지어낸 것이다.
// 불변식: 코드 변경 내용·파일 내용은 싣지 않는다, 사람·세션·판 글은 전달 기록으로 가른다(머리 글은 전달 기록이 없을 때만), 묶음은 글마다 나눈다,
//   이어 읽기는 새로 쓰인 것만 준다, 기록이 바뀌면(/clear) 처음부터 준다, session.messages의 꼴은 그대로다
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import { Store } from '../src/store.mjs';
import { newRuntime, applyHook } from '../src/state.mjs';
import { Backend } from '../src/backend.mjs';
import { packText } from '../src/text.mjs';
import { SETTINGS } from '../src/settings.mjs';
import { normTool, codexPerm, agyPerm } from '../src/read-kinds.mjs';
import { meterOf } from '../bin/atrium-statusline.mjs';
import { ReadView, ReadReader, currentOf, stepsOf, blocksBack, splitUser, readLineMessages, readOther } from '../src/read-view.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'readview-'));
const T0 = Date.parse('2026-12-20T01:00:00Z');
const iso = (s) => new Date(T0 + s * 1000).toISOString();
const L = {
  user: (s, text, x = {}) => ({ type: 'user', timestamp: iso(s), message: { role: 'user', content: text }, ...x }),
  text: (s, text) => ({ type: 'assistant', timestamp: iso(s), message: { role: 'assistant', content: [{ type: 'text', text }] } }),
  tool: (s, id, name, input) => ({ type: 'assistant', timestamp: iso(s), message: { role: 'assistant', content: [{ type: 'tool_use', id, name, input }] } }),
  result: (s, id, out, bad) => ({ type: 'user', timestamp: iso(s), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: out, ...(bad ? { is_error: true } : {}) }] } }),
  queued: (s, prompt, mode = 'prompt') => ({ type: 'attachment', timestamp: iso(s), attachment: { type: 'queued_command', prompt, commandMode: mode } }),
};
const put = (f, list) => fs.appendFileSync(f, list.map((x) => JSON.stringify(x) + '\n').join(''));

function board() {
  const dir = tmp();
  const b = new Backend({ quietMs: 600000, port: 0, logDir: dir });
  b.store = new Store(path.join(dir, 'board.db'));
  b.sessions = new Map();
  b.api = { broadcast: () => {}, handlers: {} };
  b.log = () => {}; b.touch = () => {};
  const casts = [];
  b.broadcastSession = (s, o) => casts.push([s.name, o && o.cause]);
  b.queue = { enqueue: () => ({}), pending: () => 0 };
  b.features = null;
  let n = 0;
  const add = (name, extra = {}) => {
    const s = { sessionId: 'id-' + name, name, cwd: 'C:/t/a', kind: 'claude', origin: 'board', agentName: name, workspaceKey: null, rt: newRuntime({ kind: 'claude', hooked: true }), createdAt: T0, permissionMode: 'default', settingsPath: '', hookToken: '', ...extra };
    s.rt.transcriptPath = path.join(dir, name + '.jsonl');
    b.sessions.set(s.sessionId, s);
    b.store.insertSession({ ...s, runtime: s.rt });
    return s;
  };
  const deliver = (to, text, s, x = {}) => b.store.insertDelivery({ deliveryId: 'd' + (++n), sessionId: 'id-' + to, text, status: 'confirmed', createdAt: T0 + s * 1000, ...x });
  return { b, add, deliver, casts, dir, rv: new ReadView(b), file: (name) => path.join(dir, name + '.jsonl') };
}
const said = (r) => r.messages.filter((m) => m.role === 'user').map((m) => [m.who && m.who.k, (m.who && m.who.name) || null, m.text]);

test('사람·세션·판·입구 글을 전달 기록으로 가른다. 터미널에 친 글은 사람 글이다', async () => {
  const { add, deliver, rv, file } = board();
  add('w'); add('head');
  deliver('w', '세션이 보낸 글', 9, { origin: 'agent', fromSession: 'id-head' });
  deliver('w', '명령줄에서 보낸 글', 19, { origin: 'human' });
  deliver('w', '[Atrium] 연결을 끊었습니다', 29, { origin: 'board' });
  put(file('w'), [L.user(1, '터미널에 친 글'), L.text(2, '답'), L.user(10, '세션이 보낸 글'), L.text(11, '답2'), L.user(20, '명령줄에서 보낸 글'), L.user(30, '[Atrium] 연결을 끊었습니다'), L.user(40, '[Atrium] 옛 알림(전달 기록 없음)')]);
  assert.deepEqual(said(await rv.read({ session: 'w' })), [
    ['human', null, '터미널에 친 글'], ['session', 'head', '세션이 보낸 글'], ['human', null, '명령줄에서 보낸 글'],
    ['board', null, '[Atrium] 연결을 끊었습니다'], ['board', null, '[Atrium] 옛 알림(전달 기록 없음)'],
  ]);
});

test('묶어 넣은 글은 글마다 나누고, 첫 요청은 관계 줄을 떼고 부모 이름을 단다', async () => {
  const { add, deliver, rv, file } = board();
  add('head'); add('w', { parentSessionId: 'id-head' });
  deliver('w', '첫 글', 5, { origin: 'agent', fromSession: 'id-head' });
  deliver('w', '[Atrium] 알림 하나', 6, { origin: 'board' });
  put(file('w'), [L.user(1, '[Atrium] 관계: 너는 @head의 하위 워커다.\n[Atrium] 약속 줄\n\n버튼을 고쳐 줘'), L.user(10, packText('[Atrium] 밀린 글 2개', ['첫 글', '[Atrium] 알림 하나']))]);
  assert.deepEqual(said(await rv.read({ session: 'w' })), [['session', 'head', '버튼을 고쳐 줘'], ['session', 'head', '첫 글'], ['board', null, '[Atrium] 알림 하나']]);
  assert.equal(splitUser('--- 1/2 --- 꼴이 아닌 글', []).length, 1);
});

test('도는 턴에 넣은 글(queued_command)도 나오고, 하네스 알림·표시 줄은 사람 글이 되지 않는다', async () => {
  const { add, rv, file } = board();
  add('w');
  put(file('w'), [L.queued(1, '중간에 보탠 글'), L.queued(2, '<task-notification><summary>끝</summary></task-notification>', 'task-notification'), L.user(3, '[Request interrupted by user]'), L.user(4, '<bash-input>git status</bash-input>'), L.user(5, '<bash-stdout>깨끗함</bash-stdout>')]);
  const r = await rv.read({ session: 'w' });
  assert.deepEqual(said(r), [['human', null, '중간에 보탠 글'], [undefined, null, '<task-notification><summary>끝</summary></task-notification>'], ['human', null, '! git status']]);
});

test('파일 내용과 바뀐 글, 도구 결과 글은 싣지 않는다. 실패는 알린다. SDK도 고치는 도구는 파일 이름만', () => {
  const edit = L.tool(1, 't1', 'Edit', { file_path: 'C:/t/a/x.js', old_string: 'SECRET_OLD', new_string: 'SECRET_NEW' });
  const write = L.tool(1, 't2', 'Write', { file_path: 'C:/t/a/y.js', content: 'SECRET_BODY' });
  for (const full of [false, true]) {
    const j = JSON.stringify([edit, write].flatMap((o) => readLineMessages(o, 0, { full })));
    assert.ok(!/SECRET/.test(j), String(full)); assert.ok(j.includes('x.js') && j.includes('y.js'));
  }
  const [m] = readLineMessages(L.result(2, 't1', 'SECRET_RESULT', true), 0);
  assert.equal(m.isError, true); assert.equal(m.text, undefined);
  assert.equal(readLineMessages(L.result(2, 't1', '결과'), 0, { full: true })[0].text, '결과');
});

test('이 세션이 보낸 글은 그 도구 결과에 받는 쪽 이름과 함께 붙는다', async () => {
  const { add, deliver, rv, file } = board();
  add('w'); add('qa');
  deliver('qa', '시험을 돌려 줘', 11, { origin: 'agent', fromSession: 'id-w' });
  put(file('w'), [L.tool(10, 'a', 'Bash', { command: 'atrium prompt qa "시험을 돌려 줘"' }), L.result(12, 'a', '보냈다'), L.tool(20, 'b', 'Bash', { command: 'atrium prompt nobody "x"' }), L.result(21, 'b', '없다', true)]);
  const r = await rv.read({ session: 'w' });
  const [a, c] = r.messages.filter((m) => m.role === 'tool_result');
  assert.deepEqual(a.sent, [{ id: 'd1', to: 'qa', text: '시험을 돌려 줘' }]); assert.deepEqual(r.out, { d1: 'confirmed' }); assert.equal(a.only, true);
  assert.ok(r.messages.every((m) => m.sends === undefined && m._sent === undefined));
  assert.equal(c.sent, undefined, '보내지 못한 명령은 그냥 도구 호출');
});

test('처음은 끝 몇 덩이, 이어 읽기는 새로 쓰인 것만, 위로 더 읽기, 기록이 바뀌면 처음부터', async () => {
  const { b, add, rv, file, dir } = board();
  add('w');
  const list = []; for (let i = 0; i < 30; i++) list.push(L.user(i * 3, 'q' + i), L.tool(i * 3 + 1, 't' + i, 'Read', { file_path: 'f' + i }), L.result(i * 3 + 1, 't' + i, 'x'), L.text(i * 3 + 2, 'a' + i));
  put(file('w'), list);
  const r = await rv.read({ session: 'w', blocks: 6 });
  assert.equal(r.messages[0].text, 'q28'); assert.equal(r.more, true); assert.equal(r.messages.length, 8);
  const none = await rv.read({ session: 'w', rec: r.rec, afterSeq: r.lastSeq });
  assert.deepEqual(none.messages, []);
  put(file('w'), [L.text(100, '새 답')]);
  fs.appendFileSync(file('w'), '{"type":"assistant","timestamp"'); // 쓰는 중인 줄
  const add1 = await rv.read({ session: 'w', rec: r.rec, afterSeq: r.lastSeq });
  assert.deepEqual(add1.messages.map((m) => m.text), ['새 답']); assert.equal(add1.reset, undefined);
  const up = await rv.read({ session: 'w', rec: r.rec, beforeSeq: r.firstSeq, blocks: 3 });
  assert.deepEqual(up.messages.filter((m) => m.text).map((m) => m.text), ['q27', 'a27']);
  const all = await rv.read({ session: 'w', blocks: 80 }); const top = await rv.read({ session: 'w', rec: r.rec, beforeSeq: all.firstSeq, blocks: 80 });
  assert.equal(top.more, false); assert.equal(top.messages[0].text, 'q0');
  b.sessions.get('id-w').rt.transcriptPath = path.join(dir, 'w2.jsonl');
  put(path.join(dir, 'w2.jsonl'), [L.user(200, '새 대화')]);
  const n = await rv.read({ session: 'w', rec: r.rec, afterSeq: r.lastSeq });
  assert.equal(n.reset, true); assert.deepEqual(n.messages.map((m) => m.text), ['새 대화']);
});

test('기록이 없거나 읽지 못하는 종류면 까닭을 준다', async () => {
  const { add, rv } = board();
  add('w'); add('c', { kind: 'hermes' });
  assert.equal((await rv.read({ session: 'w' })).why, 'no_record');
  assert.equal((await rv.read({ session: 'c' })).why, 'kind');
});

test('할 일 단계: 만들기·바꾸기·지우기, 다 끝나면 없음, 새 목록은 새로 센다', () => {
  const mk = (id, no) => [{ role: 'tool_use', tool: 'TaskCreate', toolUseId: id, input: {} }, { role: 'tool_result', toolUseId: id, taskNo: no }];
  const up = (taskId, status) => ({ role: 'tool_use', tool: 'TaskUpdate', toolUseId: 'u', input: { taskId, status } });
  const a = [...mk('a', '1'), ...mk('b', '2'), ...mk('c', '3'), up('1', 'completed'), up('2', 'in_progress')];
  assert.deepEqual(stepsOf(a), { steps: { total: 3, done: 1, doing: 1 }, orphan: false });
  const done = [...a, up('2', 'completed'), up('3', 'deleted')];
  assert.equal(stepsOf(done).steps, null);
  assert.deepEqual(stepsOf([...done, ...mk('d', '4')]).steps, { total: 1, done: 0, doing: 0 });
  assert.equal(stepsOf([up('9', 'in_progress')]).orphan, true);
  assert.equal(stepsOf([]).steps, null);
});

test('호출을 먼저 받아 가도 보낸 글은 결과와 함께 온다(전달은 호출이 도는 동안 생긴다). 한 전달은 한 번만', async () => {
  const { add, deliver, rv, file } = board();
  add('w'); add('qa');
  put(file('w'), [L.tool(10, 'a', 'Bash', { command: 'atrium prompt qa "하나"' }), L.tool(10, 'b', 'Bash', { command: 'atrium prompt qa "둘"' })]);
  const r = await rv.read({ session: 'w' }); assert.ok(r.messages.every((m) => !m.sent));
  deliver('qa', '하나', 11, { origin: 'agent', fromSession: 'id-w' }); deliver('qa', '둘', 11, { origin: 'agent', fromSession: 'id-w' });
  put(file('w'), [L.result(12, 'a', '보냈다'), L.result(12, 'b', '보냈다')]);
  const n = await rv.read({ session: 'w', rec: r.rec, afterSeq: r.lastSeq });
  assert.deepEqual(n.messages.flatMap((m) => (m.sent || []).map((x) => x.text)).sort(), ['둘', '하나']);
  assert.deepEqual((await rv.read({ session: 'w' })).messages.flatMap((m) => (m.sent || []).map((x) => x.text)).sort(), ['둘', '하나']);
});

test('REPL 안에서 보낸 글: 명령은 REPL이 끝난 뒤에 적히지만 보낸 글을 찾고, 여럿이면 명령마다 제 글을 단다', async () => {
  const { add, deliver, rv, file } = board();
  add('w'); add('qa');
  deliver('qa', '하나', 11, { origin: 'agent', fromSession: 'id-w' }); deliver('qa', '둘', 12, { origin: 'agent', fromSession: 'id-w' });
  put(file('w'), [L.tool(10, 'r', 'REPL', { code: 'atrium prompt …' }), L.result(10, 'r', '(dispatched #1)'), L.tool(40, 'repl_1', 'Bash', { command: 'atrium prompt qa "하나"' }), L.result(40, 'repl_1', ''), L.tool(40, 'repl_2', 'Bash', { command: 'atrium prompt qa "둘"' }), L.result(40, 'repl_2', '')]);
  const r = (await rv.read({ session: 'w' })).messages.filter((m) => m.role === 'tool_result');
  assert.deepEqual(r.map((m) => (m.sent || []).map((x) => x.text)), [[], ['하나'], ['둘']]);
});

test('사람이 나중에 똑같이 친 짧은 글은 세션 글이 되지 않고, 아주 긴 세션 글도 보낸 이를 안다', async () => {
  const { add, deliver, rv, file } = board();
  add('w'); add('head'); const long = '긴 글 '.repeat(20000);
  deliver('w', '계속', 9, { origin: 'agent', fromSession: 'id-head' }); deliver('w', long, 19, { origin: 'agent', fromSession: 'id-head' });
  put(file('w'), [L.user(10, '계속'), L.user(20, long), L.user(30, '계속'), L.user(9000, '계속')]);
  const r = said(await rv.read({ session: 'w' }));
  assert.deepEqual(r.map((x) => x[0]), ['session', 'session', 'human', 'human']); assert.ok(r[1][2].length <= 60010);
});

test('SDK 세션: 읽은 파일 내용은 싣지 않고 실패 글과 명령 결과만', async () => {
  const { b, add, rv, file } = board(); const s = add('w');
  put(file('w'), [L.tool(1, 'r', 'Read', { file_path: 'a.js' }), L.result(2, 'r', 'SECRET_BODY'), L.tool(3, 'x', 'Read', { file_path: 'b.js' }), L.result(4, 'x', '없는 파일', true), L.tool(5, 'c', 'Bash', { command: 'ls' }), L.result(6, 'c', '목록')]);
  const e = rv.reader.entry({ k: 'claude-sdk', f: file('w') }); await rv.reader.sync(e);
  assert.deepEqual(rv.dress(s, e, e.msgs).filter((m) => m.role === 'tool_result').map((m) => m.text), [undefined, '없는 파일', '목록']); b.store.close();
});

test('담아 둔 것이 없어도 이어 읽기에 빈틈이 없고, 너무 멀면 처음부터 준다', async () => {
  const { b, add, file } = board(); add('w');
  put(file('w'), Array.from({ length: 5 }, (_, i) => L.user(i, 'q' + i)));
  const a = await new ReadView(b).read({ session: 'w' });
  const big = 'x'.repeat(40000); put(file('w'), Array.from({ length: 60 }, (_, i) => L.text(10 + i, i + big)));
  const n = await new ReadView(b).read({ session: 'w', rec: a.rec, afterSeq: a.lastSeq });
  assert.equal(n.messages.length, 60); assert.equal(n.reset, undefined);
  put(file('w'), Array.from({ length: 260 }, (_, i) => L.text(100 + i, i + big)));
  const f = await new ReadView(b).read({ session: 'w', rec: a.rec, afterSeq: a.lastSeq });
  assert.equal(f.reset, true); assert.equal(f.more, true);
});

test('REPL 안에서 도는 도구는 hook이 남긴 최근 호출에서 읽는다. 열린 REPL·Poll이 없거나 턴이 끝나면 없다', async () => {
  const { add, rv, file } = board(); const s = add('w');
  const h = (ev, tool, id) => applyHook(s.rt, { hook_event_name: ev, tool_name: tool, tool_use_id: id, tool_input: { command: 'sleep 5', content: 'SECRET' } });
  const now = async () => (await rv.read({ session: 'w' })).now;
  h('UserPromptSubmit'); put(file('w'), [L.user(1, 'q'), L.tool(2, 'r', 'REPL', { code: 'x' })]); assert.equal(await now(), null);
  h('PreToolUse', 'REPL', 'r'); assert.equal((await now()).tool, 'REPL');
  s.rt.recentPre[0].input = JSON.stringify({ code: 'x', description: '시험 돌리기' }); h('PreToolUse', 'Bash', 'b'); assert.equal((await now()).input.description, '시험 돌리기'); s.rt.recentPre[0].input = '{}'; h('PreToolUse', 'Poll', 'p'); put(file('w'), [L.result(3, 'r', '(dispatched #1)'), L.tool(3, 'p', 'Poll', {})]);
  { const { at, ...x } = await now(); assert.deepEqual(x, { tool: 'Bash', input: { command: 'sleep 5' } }); assert.ok(at > 0, '시작한 때'); }
  put(file('w'), [L.tool(4, 'b', 'Bash', { command: 'sleep 5' }), L.result(5, 'b', '')]); assert.equal((await now()).tool, 'REPL', '결과가 적힌 도구는 끝났다');
  put(file('w'), [L.result(6, 'p', '끝')]); assert.equal(await now(), null);
  put(file('w'), [L.tool(7, 'r2', 'REPL', { code: 'y' }), L.result(7, 'r2', '(dispatched #2)')]); h('PreToolUse', 'REPL', 'r2'); h('PreToolUse', 'Bash', 'b2');
  assert.equal((await now()).tool, 'Bash', 'Poll이 아직 기록에 없어도 띄운 REPL은 도는 중이다');
  s.rt.recentPre.push({ tool: 'Bash', toolUseId: 'sub', input: '{}' }); assert.equal((await now()).at, s.rt.tools.find((x) => x.id === 'b2').at, '하위 에이전트의 도구(rt.tools에 없음)는 아니다');
  h('PostToolUse', 'Bash', 'b2'); assert.equal((await now()).wait, undefined, '결과가 적힌 옛 Poll은 세지 않는다'); h('PreToolUse', 'Poll', 'p2'); { const x = await now(); assert.equal(x.tool, 'REPL', '끝 hook이 온 도구는 끝났다'); assert.equal(x.wait, true, 'Poll만 열려 있으면 기다리는 중'); }
  h('Stop'); assert.equal(await now(), null);
});

test('덩이 세기와 앞 버리기', () => {
  const u = { role: 'user', seq: 0 }, t = (seq) => ({ role: 'tool_use', seq });
  assert.equal(blocksBack([u, { ...t(1) }, { ...t(2) }, { role: 'assistant', seq: 3 }], 4, 2), 1);
  assert.equal(blocksBack([t(1), t(2)], 2, 1), -1, '묶음의 앞끝을 모른다');
  const e = { msgs: Array.from({ length: 7000 }, (_, i) => ({ seq: Math.floor(i / 2) })), from: 0, complete: true };
  new ReadReader().trim(e);
  assert.ok(e.msgs.length <= 4001); assert.equal(e.from, e.msgs[0].seq); assert.equal(e.complete, false);
});

// ---------- 다른 하네스 ----------
const lines = (l) => l.map((x) => JSON.stringify(x) + '\n').join('');
const tools = (r) => r.messages.filter((m) => m.role === 'tool_use').map((m) => [m.tool, m.input]);
async function other(kind, body, name) {
  const x = board(); const s = x.add('w', { kind }); const f = path.join(x.dir, name);
  fs.writeFileSync(f, body); x.b.modelFileOf = () => f;
  return { ...x, s, f, r: await x.rv.read({ session: 'w' }) };
}

test('OmO·pi 기록: 사람 글, 답, 도구(요점만), 실패, 할 일 단계, 버전과 맥락', async () => {
  const msg = (n, message) => ({ type: 'message', timestamp: iso(n), message });
  const { r } = await other('omo', lines([
    { type: 'session', version: 3, engineVersion: '9.9.1', id: 'x', timestamp: iso(0), cwd: 'C:/t' },
    msg(1, { role: 'user', content: [{ type: 'text', text: '고쳐 줘' }] }),
    msg(2, { role: 'assistant', usage: { input: 10, contextUsage: { input: 9000, output: 100 } }, content: [{ type: 'text', text: '볼게요' }, { type: 'toolCall', id: 'a', name: 'write', arguments: { path: 'C:/t/x.js', content: 'SECRET' } }, { type: 'toolCall', id: 'b', name: 'bash', arguments: { command: 'npm test' } }] }),
    msg(3, { role: 'toolResult', toolCallId: 'a', content: [{ type: 'text', text: 'SECRET' }], isError: false }), msg(3, { role: 'toolResult', toolCallId: 'b', content: [], isError: true }),
    { type: 'custom', customType: 'senpi.todo-state', timestamp: iso(4), data: { phases: [{ name: 'p', tasks: [{ status: 'completed' }, { status: 'in_progress' }, { status: 'pending' }] }] } },
    msg(5, { role: 'assistant', usage: { cost: { input: 0.01, total: 0.25 } }, content: [{ type: 'text', text: '끝' }] }), msg(6, { role: 'assistant', usage: { cost: { total: 0.5 } }, content: [{ type: 'text', text: '"usage":{"cost":{"total":9}' }] }),
  ]), 'x.jsonl');
  assert.ok(!JSON.stringify(r).includes('SECRET'));
  assert.deepEqual(said(r), [['human', null, '고쳐 줘']]);
  assert.deepEqual(tools(r).slice(0, 2), [['Write', { file_path: 'C:/t/x.js' }], ['Bash', { command: 'npm test' }]]);
  assert.deepEqual(r.messages.filter((m) => m.role === 'tool_result').map((m) => m.isError), [false, true]);
  assert.deepEqual(r.steps, { total: 3, done: 1, doing: 1 });
  assert.equal(r.info.version, '9.9.1'); assert.deepEqual(r.info.ctx, { used: 9100, size: null, pct: null }); assert.equal(r.info.cost, 0.75); assert.equal(r.info.perm, null);
});

test('dsh 기록: 눌린 프레임을 자란 만큼만 읽고, 쓰는 중인 프레임은 다음에 읽는다', { skip: typeof zlib.zstdCompressSync !== 'function' }, async () => {
  const z = (l) => zlib.zstdCompressSync(Buffer.from(lines(l)));
  const e = (seq, type, data) => ({ type, seq, time: T0 + seq, data });
  const { r, f, rv } = await other('dsh', Buffer.concat([z([{ type: 'session', id: 'x', createdAt: T0 }]), z([e(1, 'request/context', { contextWindow: 100000 }), e(2, 'user/message', { source: { kind: 'user' }, content: [{ type: 'text', text: '안녕' }] }), e(3, 'user/message', { source: { kind: 'system' }, content: [{ type: 'text', text: '하네스 글' }] })])]), 's.jsonl.zstd');
  assert.deepEqual(said(r), [['human', null, '안녕']]);
  const next = z([e(4, 'tool/call', { callId: 'c', name: 'edit', arguments: JSON.stringify({ file_path: 'a.js', new_string: 'SECRET' }) }), e(5, 'tool/result', { message: { toolCallId: 'c', isError: true, content: 'SECRET' } }), e(6, 'assistant/message', { message: { content: [{ type: 'reasoning', text: '생각' }, { type: 'text', text: '답' }] }, usage: { totalTokens: 1200 } })]);
  fs.appendFileSync(f, next.subarray(0, next.length - 5));
  assert.deepEqual((await rv.read({ session: 'w', rec: r.rec, afterSeq: r.lastSeq })).messages, []);
  fs.appendFileSync(f, next.subarray(next.length - 5));
  const n = await rv.read({ session: 'w', rec: r.rec, afterSeq: r.lastSeq });
  assert.deepEqual(n.messages.map((m) => m.role), ['tool_use', 'tool_result', 'assistant']); assert.deepEqual(tools(n), [['Edit', { file_path: 'a.js' }]]);
  assert.ok(!/SECRET|생각/.test(JSON.stringify(n))); assert.deepEqual(n.info.ctx, { used: 1200, size: 100000, pct: 1.2 });
});

test('Codex 기록: 고친 파일은 이름만, 버전과 맥락', async () => {
  const item = (n, payload) => ({ timestamp: iso(n), type: 'response_item', payload });
  const { r } = await other('codex', lines([
    { timestamp: iso(0), type: 'session_meta', payload: { id: 'x', cli_version: '1.2.3' } },
    { timestamp: iso(0), type: 'turn_context', payload: { approval_policy: 'on-request', approvals_reviewer: 'user', sandbox_policy: { type: 'workspace-write' } } },
    { timestamp: iso(1), type: 'event_msg', payload: { type: 'user_message', message: '고쳐 줘' } },
    item(2, { type: 'function_call', name: 'exec_command', call_id: 'a', arguments: JSON.stringify({ cmd: 'npm test' }) }), item(3, { type: 'function_call_output', call_id: 'a', output: 'SECRET' }),
    item(4, { type: 'custom_tool_call', name: 'apply_patch', call_id: 'b', input: '*** Begin Patch\n*** Update File: src/a.js\n+SECRET\n*** End Patch' }),
    { timestamp: iso(5), type: 'event_msg', payload: { type: 'token_count', info: { last_token_usage: { total_tokens: 5000 }, model_context_window: 200000 } } },
    { timestamp: iso(6), type: 'event_msg', payload: { type: 'agent_message', message: '고쳤습니다' } },
  ]), 'rollout-x.jsonl');
  assert.ok(!JSON.stringify(r).includes('SECRET'));
  assert.deepEqual(said(r), [['human', null, '고쳐 줘']]); assert.equal(r.messages.at(-1).text, '고쳤습니다');
  assert.deepEqual(tools(r), [['Bash', { command: 'npm test' }], ['Edit', { file_path: 'src/a.js' }]]);
  assert.equal(r.info.version, '1.2.3'); assert.deepEqual(r.info.ctx, { used: 5000, size: 200000, pct: 2.5 }); assert.deepEqual(r.info.perm, { id: 'edits', raw: 'workspace-write · on-request' }); assert.equal(r.fail, null);
});

test('Codex 기록: 오류로 끝난 턴의 까닭은 다음 턴이 시작할 때까지 준다', async () => {
  const ev = (n, payload) => ({ timestamp: iso(n), type: 'event_msg', payload }), bad = [ev(0, { type: 'task_started' }), ev(1, { type: 'user_message', message: '고쳐 줘' }), ev(2, { type: 'task_complete', last_agent_message: null, error: { message: "The 'x' model is not supported.", codex_error_info: 'model_not_found' } })];
  const of = async (...more) => (await other('codex', lines([...bad, ...more]), 'rollout-x.jsonl')).r.fail;
  assert.equal(await of(), "The 'x' model is not supported.");
  assert.equal(await of(ev(3, { type: 'task_started' })), null);
  assert.equal(await of(ev(3, { type: 'task_started' }), ev(4, { type: 'task_complete', last_agent_message: '됨' })), null);
});

test('도구 이름과 입력 맞추기: AGY·dsh·OmO의 칸 이름', () => {
  assert.deepEqual(normTool('run_command', { CommandLine: 'ls', toolSummary: '목록 보기' }), { tool: 'Bash', input: { command: 'ls', description: '목록 보기' } });
  assert.deepEqual(normTool('write_file', { Path: 'C:/a.txt', Content: 'SECRET' }), { tool: 'Write', input: { file_path: 'C:/a.txt' } });
  assert.deepEqual(normTool('web_search', { queries: ['a', 'b'] }), { tool: 'WebSearch', input: { query: 'a, b' } });
  assert.deepEqual(normTool('update_steps', { steps: [{ status: 'done' }, { status: 'RUNNING' }, {}] }).input.todos.map((x) => x.status), ['completed', 'in_progress', 'pending']);
  assert.deepEqual(normTool('exec', { command: 'const r = await tools.exec_command({cmd:"node \\"a b.mjs\\"",workdir:"C:\\\\t"}); text(r)' }).input, { command: 'node "a b.mjs"' });
  assert.deepEqual(normTool('exec', { command: 'await tools.apply_patch("*** Begin Patch\\n*** Add File: docs/a.md\\n+SECRET\\n*** End Patch")' }), { tool: 'Edit', input: { file_path: 'docs/a.md' } });
  assert.deepEqual(normTool('some_new_tool', { x: 'SECRET' }), { tool: 'some_new_tool', input: {} });
});

test('상태 줄은 세션의 명령이 남긴 마지막 출력을 읽고, 버전은 기록에서 안다. 카드 얼굴은 판 설정 하나(기본 터미널)', async () => {
  const { b, add, rv, file, dir } = board(); add('w'); b.cfg.dataDir = dir;
  put(file('w'), [L.user(1, 'q', { version: '2.1.1' }), L.text(2, 'a')]);
  assert.equal((await rv.read({ session: 'w' })).line, null);
  fs.mkdirSync(path.join(dir, 'tmp', 'statusline'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'tmp', 'statusline', 'id-w.json'), JSON.stringify({ key: 'k', at: 1, out: Buffer.from('\x1b[32mModel\x1b[0m | 10%\n').toString('base64'), meter: { used: 2000, size: 10000, pct: 33, cost: 0.5 } }));
  b.sessions.get('id-w').git = { isRepo: true, branch: 'worktree-x', isWorktree: true, changedFiles: 3 }; b.sessions.get('id-w').rt.permissionMode = 'acceptEdits';
  const r = await rv.read({ session: 'w' });
  assert.equal(r.line, '\x1b[32mModel\x1b[0m | 10%'); assert.equal(r.info.version, '2.1.1');
  assert.deepEqual([r.info.ctx, r.info.cost, r.info.git, r.info.perm], [{ used: 2000, size: 10000, pct: 33 }, 0.5, { branch: 'worktree-x', worktree: true, changed: 3 }, { id: 'edits', raw: 'acceptEdits' }]);
  assert.deepEqual([codexPerm('never', 'danger-full-access').id, codexPerm('never', 'read-only').id, codexPerm('on-request', 'read-only').id, codexPerm('untrusted', 'danger-full-access').id], ['all', 'limited', 'ask', 'ask']);
  assert.deepEqual(meterOf({ context_window: { context_window_size: 100, used_percentage: 7, current_usage: { input_tokens: 1, cache_read_input_tokens: 2 } }, cost: { total_cost_usd: 0.1 } }), { size: 100, pct: 7, used: 3, cost: 0.1 }); assert.equal(meterOf({}), null);
  assert.equal(SETTINGS.cardFace.default, 'term'); assert.deepEqual(SETTINGS.cardFace.options, ['term', 'read']);
});

test('보낸 글 찾기는 색인을 쓴다: from_session 열이 없던 옛 DB에도 열 때 생긴다', () => {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mt-read-db-')), 'board.db');
  const old = new DatabaseSync(f);
  old.exec('CREATE TABLE deliveries (delivery_id TEXT PRIMARY KEY, session_id TEXT NOT NULL, text TEXT NOT NULL, status TEXT NOT NULL, reason TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, sent_at INTEGER, confirmed_at INTEGER, attempts INTEGER NOT NULL DEFAULT 0) STRICT'); old.close();
  const st = new Store(f);
  for (let i = 0; i < 50; i++) st.insertDelivery({ deliveryId: 'd' + i, sessionId: 'to', text: 't' + i, status: 'confirmed', createdAt: 1000 + i, origin: 'agent', fromSession: i % 2 ? 'a' : 'b' });
  assert.deepEqual(st.deliveriesFrom('a', 1001, 1005).map((d) => d.deliveryId), ['d1', 'd3', 'd5']);
  const plan = st.db.prepare("EXPLAIN QUERY PLAN SELECT * FROM deliveries WHERE from_session = ? AND origin = 'agent' AND created_at BETWEEN ? AND ? ORDER BY created_at").all('a', 1, 2).map((r) => r.detail).join(' ');
  assert.match(plan, /USING INDEX deliveries_from/); assert.doesNotMatch(plan, /SCAN|TEMP B-TREE/);
  st.db.close();
});

// /new 뒤의 대화 따라가기(Codex). 판이 아는 대화 ID는 처음 것 그대로다
const uid = (n) => `0000000${n}-0000-4000-8000-000000000000`;
function codexBoard() {
  const x = board(), home = tmp(), d = new Date(), day = path.join(home, 'sessions', String(d.getFullYear()), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0'));
  fs.mkdirSync(day, { recursive: true }); x.b.cfg.codexConvoHome = home;
  const roll = (n, text, ageMs = 0) => { const f = path.join(day, `rollout-x-${uid(n)}.jsonl`); fs.writeFileSync(f, [{ type: 'session_meta', payload: { id: uid(n), cwd: 'C:/t/a' } }, { type: 'event_msg', payload: { type: 'user_message', message: text } }].map((o) => JSON.stringify(o)).join('\n') + '\n'); const t = (Date.now() - ageMs) / 1000; fs.utimesSync(f, t, t); return f; };
  const add = (name, n) => x.add(name, { kind: 'codex', harnessPlan: { harnessSessionId: n ? uid(n) : null, launchedAt: Date.now() - 600000 } });
  return { ...x, roll, add, turn: (s, ago) => { s.rt.turn = { startedAt: Date.now() - ago, endedAt: null }; } };
}
test('/new 뒤에는 새 대화를 읽고, 다음 턴이 시작돼도 옛 대화로 돌아가지 않는다. 판의 대화 ID는 그대로', async () => {
  const x = codexBoard(), s = x.add('w', 1);
  x.roll(1, '옛 글', 60000); x.turn(s, 10000);
  assert.deepEqual(said(await x.rv.read({ session: 'w' })).map((m) => m[2]), ['옛 글'], '새 대화가 없으면 아는 기록');
  s._readFind = null; const f2 = x.roll(2, '새 글');
  const r = await x.rv.read({ session: 'w' }); assert.deepEqual(said(r).map((m) => m[2]), ['새 글']);
  x.turn(s, 100); assert.equal((await x.rv.read({ session: 'w' })).rec, r.rec, '턴 첫머리');
  x.turn(s, 20000); const old = (Date.now() - 30000) / 1000; fs.utimesSync(f2, old, old); x.roll(3, '셋째');
  assert.deepEqual(said(await x.rv.read({ session: 'w' })).map((m) => m[2]), ['셋째'], '한 번 더 /new');
  assert.equal(s.harnessPlan.harnessSessionId, uid(1));
});
test('/new: 판 밖에서 연 대화·다른 세션이 가진 대화는 고르지 않고, 임자가 둘일 수 있으면 터미널로 보낸다', async () => {
  const x = codexBoard(), a = x.add('w', 1);
  x.roll(1, 'A의 글', 100); x.turn(a, 10000); x.roll(2, '바깥 글');
  assert.deepEqual(said(await x.rv.read({ session: 'w' })).map((m) => m[2]), ['A의 글'], '제 기록이 쓰이고 있으면 그대로');
  const y = codexBoard(), c = y.add('w', 1), d = y.add('v', 3);
  y.roll(1, 'C의 글', 60000); y.roll(3, 'D의 글', 0); y.roll(4, '새 글'); y.turn(c, 10000); y.turn(d, 10000);
  assert.deepEqual(said(await y.rv.read({ session: 'w' })).map((m) => m[2]), ['새 글'], 'D는 제 기록에 쓰고 있다');
  const z = codexBoard(), e = z.add('w', 1), g = z.add('v', 3);
  z.roll(1, 'E의 글', 60000); z.roll(3, 'G의 글', 60000); z.roll(4, '새 글'); z.turn(e, 10000); z.turn(g, 10000);
  assert.equal((await z.rv.read({ session: 'w' })).why, 'moved');
});
test('AGY는 상태 줄이 알린 대화를 읽는다(conv)', () => {
  assert.equal(meterOf({ conversation_id: uid(7) }, 'agy').conv, uid(7)); assert.equal(meterOf({ conversation_id: uid(7) }, 'claude'), null);
  assert.equal(meterOf({ conversation_id: '../x' }, 'agy'), null);
  const x = board(), s = x.add('w', { kind: 'agy' }), home = tmp(), data = tmp(); Object.assign(x.b.cfg, { agyHome: home, dataDir: data });
  fs.mkdirSync(path.join(home, 'conversations')); fs.mkdirSync(path.join(data, 'tmp', 'statusline'), { recursive: true });
  const db = path.join(home, 'conversations', uid(7) + '.db'); fs.writeFileSync(db, '');
  fs.writeFileSync(path.join(data, 'tmp', 'statusline', s.sessionId + '.json'), JSON.stringify({ out: '', meter: { conv: uid(7) } }));
  assert.equal(currentOf(x.b, s, 'agy', null).f, db, '아직 배우지 못한 대화도 바로');
});

test('AGY 권한 배지(--mode auto|accept-edits|plan)·빈 오류 결과·subs 빈 talk 열쇠 방어', async () => {
  assert.deepEqual(agyPerm({ extraArgs: ['--mode', 'auto'], permissionMode: 'default' }), { id: 'auto', raw: 'auto' });
  assert.deepEqual(agyPerm({ extraArgs: ['--mode', 'accept-edits'] }), { id: 'edits', raw: 'acceptEdits' });
  assert.deepEqual(agyPerm({ extraArgs: ['--mode=plan'] }), { id: 'plan', raw: 'plan' });
  assert.deepEqual(agyPerm({ startCommand: 'agy --mode accept-edits' }), { id: 'edits', raw: 'acceptEdits' });
  assert.deepEqual(agyPerm({ harnessPlan: { args: ['--mode', 'auto'] }, permissionMode: 'default' }), { id: 'auto', raw: 'auto' });
  assert.deepEqual(agyPerm({ harnessPlan: { args: ['--dangerously-skip-permissions'] } }), { id: 'all', raw: 'bypassPermissions' });
  assert.deepEqual(agyPerm({ startCommand: 'agy --dangerously-skip-permissions', extraArgs: ['--mode', 'plan'] }), { id: 'plan', raw: 'plan' });
  assert.deepEqual(agyPerm({ extraArgs: ['--dangerously-skip-permissions'] }), { id: 'all', raw: 'bypassPermissions' });
  assert.deepEqual(agyPerm({ permissionMode: 'plan' }), { id: 'plan', raw: 'plan' });
  assert.equal(agyPerm({}), null);
  // AGY 도구 결과: 도는 중(결과·오류 비었음)은 숨기고, 오류가 있으면 결과 글이 비어도 남긴다
  assert.equal(readOther({ seq: 1, at: T0, role: 'tool_result', toolUseId: 'c1', isError: false, text: '' }, 'agy'), null);
  assert.deepEqual(readOther({ seq: 2, at: T0, role: 'tool_result', toolUseId: 'c2', isError: true, text: '' }, 'agy'), { seq: 2, at: T0, role: 'tool_result', toolUseId: 'c2', isError: true });
  // subs(s): /new 전 AGY처럼 talk 열쇠가 빈 문자열이면 _subMem을 쌓지 않고, rec가 바뀌면 비운다
  const x = board(), s = x.add('ag', { kind: 'agy' });
  s.rt.transcriptPath = null; s._readPick = null; s.harnessPlan = {};
  const now = Date.now(); s.rt.turn = { startedAt: now - 5000, endedAt: null };
  let cur = { kind: 'subagents', items: [{ name: 'sub1', state: 'done', startedAt: now - 4000, endedAt: now - 1000 }] };
  x.b.progress = { view: () => cur };
  assert.equal(x.rv.subs(s).total, 1);
  assert.equal(s._subMem, null, '빈 talk 열쇠는 _subMem에 남기지 않는다');
  assert.equal(x.rv.subs(s, 'conv-1.db').total, 1);
  assert.equal(s._subMem.talk, 'conv-1.db');
  cur = null;
  assert.equal(x.rv.subs(s, 'conv-1.db').total, 1, '같은 대화에서는 이전 묶음을 잇는다');
  assert.equal(x.rv.subs(s, 'conv-2.db'), null, '/new 뒤 다른 대화(rec)로 바뀌면 앞 묶음을 끊는다');
  assert.equal(s._subMem.talk, 'conv-2.db');
  s._readPick = { id: 'stale-pick' };
  assert.equal(x.rv.subs(s, 'conv-3.db'), null, '새 rec가 옛 _readPick보다 앞선다');
  assert.equal(s._subMem.talk, 'conv-3.db');
});

test('sentAt이 기록 시각보다 몇 초 뒤여도(느린 terminal.send) 첫 메시지가 pend와 중복되지 않는다', async () => {
  const x = board(), now = Date.now(), s = x.add('ag');
  // T0: 전달 생성(createdAt), T0+500ms: 하네스 기록에 첫 메시지 적힘, T0+6500ms: hc terminal.send 반환(sentAt)
  const createdAt = now - 8000, recordedAt = now - 7500, sentAt = now - 1500;
  x.b.store.insertDelivery({ deliveryId: 'd-slow-first', sessionId: s.sessionId, text: '안녕', status: 'queued', origin: 'human', createdAt });
  x.b.store.updateDelivery('d-slow-first', { status: 'confirmed', sentAt, confirmedAt: sentAt });
  put(x.file('ag'), [{ type: 'user', timestamp: new Date(recordedAt).toISOString(), message: { role: 'user', content: '안녕' } }]);
  const r = await x.rv.read({ session: 'ag' });
  assert.equal(r.ok, true);
  assert.equal(r.messages.length, 1);
  assert.equal(r.messages[0].did, 'd-slow-first', '기록의 첫 메시지에 전달 ID가 붙어야 한다');
  assert.deepEqual(r.pend, [], '이미 기록에 적힌 첫 메시지가 pend에 중복 남아 있으면 안 된다');
  // 반대로 큐에서 오래(120초) 기다린 전달은 그사이 터미널에 직접 친 같은 짧은 글("계속")을 가로채지 않는다
  const y = board(), s2 = y.add('ag2');
  const qCreated = now - 130000, typedAt = now - 80000, qSent = now - 10000;
  y.b.store.insertDelivery({ deliveryId: 'd-long-queued', sessionId: s2.sessionId, text: '계속', status: 'queued', origin: 'agent', fromSession: 'id-head', createdAt: qCreated });
  y.b.store.updateDelivery('d-long-queued', { status: 'confirmed', sentAt: qSent, confirmedAt: qSent });
  put(y.file('ag2'), [
    { type: 'user', timestamp: new Date(typedAt).toISOString(), message: { role: 'user', content: '계속' } },
    { type: 'user', timestamp: new Date(qSent + 500).toISOString(), message: { role: 'user', content: '계속' } },
  ]);
  const r2 = await y.rv.read({ session: 'ag2' });
  assert.equal(r2.messages[0].who.k, 'human', '큐 대기 중 터미널에 직접 친 짧은 글은 사람 글로 남아야 한다');
  assert.equal(r2.messages[1].did, 'd-long-queued', '뒤늦게 들어간 전달은 자기 줄에 붙어야 한다');
});

test('연속 스티어링 2건이 \\n으로 합쳐진 단일 user 기록 행에 들어가면 pend에서 제거된다', async () => {
  const x = board(), now = Date.now(), s = x.add('ag');
  // 대화 시작 글이 먼저 있어 이후 전달들이 현재 대화(first 이후)의 전달로 잡힌다
  put(x.file('ag'), [{ type: 'user', timestamp: new Date(now - 60000).toISOString(), message: { role: 'user', content: '앞 글' } }]);
  // 연속 typed 스티어링 2건(이미지 경로 치환 포함 케이스도 함께 검증)
  x.b.store.insertDelivery({ deliveryId: 'd-steer-1', sessionId: s.sessionId, text: '첫 번째 스티어링 지시\n세부 조건 포함', status: 'queued', origin: 'human', createdAt: now - 10000 });
  x.b.store.updateDelivery('d-steer-1', { status: 'confirmed', reason: 'typed', sentAt: now - 9500, confirmedAt: now - 9500 });
  x.b.store.insertDelivery({ deliveryId: 'd-steer-2', sessionId: s.sessionId, text: '두 번째 스티어링 지시 C:/t/a.png', status: 'queued', origin: 'human', createdAt: now - 8000 });
  x.b.store.updateDelivery('d-steer-2', { status: 'confirmed', reason: 'typed', sentAt: now - 7500, confirmedAt: now - 7500 });
  const before = await x.rv.read({ session: 'ag' });
  assert.deepEqual(before.pend.map((p) => p.id), ['d-steer-1', 'd-steer-2'], '기록 전에는 두 스티어링 전달이 모두 pend에 있어야 한다');
  put(x.file('ag'), [
    { type: 'user', timestamp: new Date(now - 5000).toISOString(), message: { role: 'user', content: '첫 번째 스티어링 지시\n세부 조건 포함\n두 번째 스티어링 지시 [Image #1]' } },
    { type: 'assistant', timestamp: new Date(now - 3000).toISOString(), message: { role: 'assistant', content: [{ type: 'text', text: '처리했습니다' }] } },
  ]);
  const r = await x.rv.read({ session: 'ag' });
  assert.equal(r.ok, true);
  assert.deepEqual(r.pend, [], '합쳐진 단일 user 행에 포함된 연속 스티어링은 pend에 남지 않아야 한다');
  // 재시작 후(_inRec 초기화) 다시 읽어도 pend에 되살아나지 않는다
  s._inRec = null;
  const r2 = await new ReadView(x.b).read({ session: 'ag' });
  assert.deepEqual(r2.pend, []);
});

test('짧은 단어가 다른 문장 일부에 우연히 겹치거나 이미 1:1 매칭된 글의 한 줄과 겹쳐도 pend에서 오탐 소거되지 않는다', async () => {
  const x = board(), now = Date.now(), s = x.add('ag');
  put(x.file('ag'), [{ type: 'user', timestamp: new Date(now - 60000).toISOString(), message: { role: 'user', content: '앞 글' } }]);
  // '계속'은 아직 기록에 들어가지 않은 typed 전달
  x.b.store.insertDelivery({ deliveryId: 'd-short', sessionId: s.sessionId, text: '계속', status: 'queued', origin: 'human', createdAt: now - 10000 });
  x.b.store.updateDelivery('d-short', { status: 'confirmed', reason: 'typed', sentAt: now - 9500, confirmedAt: now - 9500 });
  // 다른 문장 안에 '계속'이 부분 문자열로만 들어 있는 경우
  put(x.file('ag'), [
    { type: 'user', timestamp: new Date(now - 5000).toISOString(), message: { role: 'user', content: '이 작업을 계속 진행해 줘\n추가 요청도 있어' } },
  ]);
  const r = await x.rv.read({ session: 'ag' });
  assert.deepEqual(r.pend.map((p) => p.id), ['d-short'], '문장 일부에 우연히 겹친 짧은 단어는 소거되지 않아야 한다');
  // 이미 다른 전달이 1:1 매칭된 여러 줄 메시지의 한 줄이 '계속'이어도 소거되지 않는다
  x.b.store.insertDelivery({ deliveryId: 'd-multi', sessionId: s.sessionId, text: '앞 줄\n계속', status: 'queued', origin: 'human', createdAt: now - 4000 });
  x.b.store.updateDelivery('d-multi', { status: 'confirmed', reason: 'typed', sentAt: now - 3500, confirmedAt: now - 3500 });
  put(x.file('ag'), [
    { type: 'user', timestamp: new Date(now - 3000).toISOString(), message: { role: 'user', content: '앞 줄\n계속' } },
  ]);
  const r2 = await x.rv.read({ session: 'ag' });
  assert.deepEqual(r2.pend.map((p) => p.id), ['d-short'], '이미 1:1 매칭된 줄의 일부로 오탐 소거되지 않아야 한다');
});
