// u480f98 단위 시험: 할 일 카드 → 대화에서 보기(판 쪽). 표본 기록은 모두 지어낸 것이다(Claude Code JSONL, Codex rollout, AGY 대화 db 꼴).
// 불변식: 쓰는 중인 마지막 줄(줄바꿈 없음)은 읽지 않고 다 쓰인 뒤 읽는다(transcript.mjs 이슈 #1-4와 같다), null·깨진 줄은 건너뛴다(#1-5),
//   꼬리부터 덩어리로 읽어도 통째로 읽은 것과 같다(덩어리보다 긴 줄 포함), 손 카드는 턴 가운데 만들어도 그 턴을 끝낸 답이 닻이다,
//   창에 가는 카드에는 기록 경로가 없다, 기록은 읽기만 한다(AGY db readOnly).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { Store } from '../src/store.mjs';
import { newRuntime } from '../src/state.mjs';
import { Decisions } from '../src/decisions.mjs';
import { ConvoReader, anchorIn, turnsBack, cutAfter, afterCount, claudeMessagesOf, codexMessagesOf, agyStepMessages } from '../src/convo-read.mjs';
import { ConvoJump, convoSourceOf, convoAnchorOf } from '../src/convo-jump.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-convojump-'));
const T0 = Date.parse('2026-12-10T01:00:00Z');
const iso = (s) => new Date(T0 + s * 1000).toISOString();
const cl = {
  user: (s, text, extra = {}) => ({ type: 'user', timestamp: iso(s), message: { role: 'user', content: text }, ...extra }),
  text: (s, text) => ({ type: 'assistant', timestamp: iso(s), message: { role: 'assistant', content: [{ type: 'text', text }] } }),
  think: (s, thinking, text) => ({ type: 'assistant', timestamp: iso(s), message: { role: 'assistant', content: [{ type: 'thinking', thinking }, { type: 'text', text }] } }),
  tool: (s, id, command) => ({ type: 'assistant', timestamp: iso(s), message: { role: 'assistant', content: [{ type: 'tool_use', id, name: 'Bash', input: { command } }] } }),
  result: (s, id, out) => ({ type: 'user', timestamp: iso(s), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: out }] } }),
};
const Q = '캐시를 둘까요, 매번 읽을까요?';
// 턴 1: 지시 → 답 → 도구 → 끝 답(질문). 턴 사이 중단 표시. 턴 2: 생각 + 답. 턴 3: 백그라운드 끝남 알림 → 답
const CLAUDE = [
  cl.user(1, '첫 지시: 읽기 길을 정리해 줘'),
  cl.text(2, '알겠습니다. 살펴보겠습니다.'),
  cl.tool(3, 'tu1', 'ls'),
  cl.result(4, 'tu1', 'a.txt'),
  cl.text(5, `두 길을 정리했습니다.\n\n1. 캐시\n2. 매번 읽기\n\n${Q}`),
  cl.user(6, '[Request interrupted by user]'),
  cl.user(7, '두번째 지시'),
  cl.think(8, '생각 중', '두번째 답'),
  cl.user(9, '<task-notification><summary>끝남</summary></task-notification>'),
  cl.text(10, '세번째 답'),
];
const jsonl = (rows) => rows.map((o) => JSON.stringify(o)).join('\n') + '\n';

test('Claude 줄 → 메시지: 생각·표시 줄(note)·판 알림(notice), null·깨진 줄은 건너뛴다(#1-5)', () => {
  assert.deepEqual(claudeMessagesOf(null, 0), []);
  const n = claudeMessagesOf(cl.user(1, '[Request interrupted by user]'), 0);
  assert.equal(n[0].role, 'note');
  const th = claudeMessagesOf(cl.think(1, '생각', '답'), 0);
    assert.ok(th.some((m) => m.role === 'thinking' && m.text === '생각'));
  const bn = claudeMessagesOf(cl.user(1, '[Atrium] 하위가 끝났습니다'), 0);
  assert.equal(bn[0].role, 'user'); assert.equal(bn[0].notice, true);
  const big = claudeMessagesOf({ type: 'assistant', timestamp: iso(1), message: { content: [{ type: 'tool_use', id: 'x', name: 'Write', input: { file_path: 'a', content: 'x'.repeat(5000) } }] } }, 0);
  assert.ok(big[0].input.content.length < 1600, '도구 입력의 긴 글은 줄인다');
});

test('ConvoReader: 꼬리부터 작은 덩어리로 넓혀도 통째로 읽은 것과 같다(덩어리보다 긴 줄 포함), 늘어난 끝만 더 읽는다', async () => {
  const dir = tmp();
  try {
    const f = path.join(dir, 'c.jsonl');
    const rows = [...CLAUDE.slice(0, 3), cl.text(3.5, '긴 답 '.repeat(400)), ...CLAUDE.slice(3)];
    fs.writeFileSync(f, 'null\n{깨진 줄\n' + jsonl(rows));
    const whole = new ConvoReader({ chunk: 1 << 24 }); const ew = whole.entry({ k: 'claude', f }); await whole.sync(ew);
    const small = new ConvoReader({ chunk: 97 }); const es = small.entry({ k: 'claude', f }); await small.sync(es);
    assert.ok(!es.complete && es.msgs.length < ew.msgs.length, '처음에는 꼬리만');
    small.until(es, () => false);
    assert.ok(es.complete);
    assert.deepEqual(es.msgs, ew.msgs);
    assert.ok(es.msgs.every((m, i) => i === 0 || es.msgs[i - 1].seq <= m.seq), 'seq는 자리 차례');
    // 쓰는 중인 줄(줄바꿈 없음)은 읽지 않는다(#1-4)
    const part = JSON.stringify(cl.text(11, '네번째 답'));
    fs.appendFileSync(f, part.slice(0, 20));
    await small.sync(es);
    assert.equal(es.msgs.length, ew.msgs.length);
    fs.appendFileSync(f, part.slice(20) + '\n');
    await small.sync(es);
    assert.equal(es.msgs[es.msgs.length - 1].text, '네번째 답');
    // 같은 이름으로 더 길게 새로 쓴 파일: 이어 읽지 않고 처음부터(옛 자리에서 이어 읽으면 줄 가운데부터 읽는다)
    fs.writeFileSync(f, jsonl([cl.user(1, '새 파일 지시'), cl.text(2, '새 파일 답 '.repeat(200))]));
    await small.sync(es); small.until(es, () => false);
    assert.deepEqual(es.msgs.map((m) => m.text.slice(0, 7)), ['새 파일 지시', '새 파일 답 ']);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('닻: 손 카드는 턴 가운데 만들어도 그 턴을 끝낸 답, 자동 카드는 그 턴 끝 답, 저장한 자리가 먼저, 못 찾으면 가장 가까운 답(near)', () => {
  const msgs = CLAUDE.flatMap((o, i) => claudeMessagesOf(o, i));
  const end1 = msgs.find((m) => m.role === 'assistant' && m.text.includes(Q));
  const mid = anchorIn(msgs, { at: T0 + 3000 });
  assert.equal(mid.seq, end1.seq); assert.equal(mid.how, 'turn'); assert.equal(mid.closed, true);
  assert.equal(anchorIn(msgs, { at: T0 + 5200 }).seq, end1.seq, '자동 카드(턴 끝 뒤 만든 때)');
  assert.equal(anchorIn(msgs, { seq: 2, at: T0 + 5200 }).how, 'turn', '답이 아닌 자리는 시각으로');
  assert.equal(anchorIn(msgs, { seq: end1.seq }).how, 'seq');
  const before = anchorIn(msgs, { at: T0 - 60000 });
  assert.equal(before.how, 'near');
  // 턴이 아직 안 끝남: 지금까지의 마지막 답, closed false
  const open = msgs.filter((m) => m.seq <= 2);
  const a = anchorIn(open, { at: T0 + 3000 });
  assert.equal(a.closed, false); assert.equal(open[a.i].text, '알겠습니다. 살펴보겠습니다.');
  // 앞 턴 거슬러 가기, 뒤 수, 가운데 줄이기
  const i2 = msgs.findIndex((m) => m.text === '두번째 답');
  assert.equal(msgs[turnsBack(msgs, i2, 1)].text, '첫 지시: 읽기 길을 정리해 줘');
  assert.equal(turnsBack(msgs, i2, 5), -1);
  assert.equal(afterCount(msgs, msgs.indexOf(end1)), 4, '두번째 지시·답, 알림, 세번째 답(중단 표시·생각은 세지 않음)');
  const long = Array.from({ length: 1000 }, (_, i) => ({ seq: i, role: 'assistant', text: String(i) }));
  const cut = cutAfter(long, 10, { max: 100, keepHead: 20, keepTail: 30 });
  assert.equal(cut.length, 10 + 20 + 1 + 30); assert.equal(cut[30].role, 'gap'); assert.equal(cut[30].n, 1000 - 10 - 20 - 30);
});

test('Codex rollout 줄 → 메시지: 사람 글·답은 event_msg만(지시문 response_item 빼기), 도구는 call_id로 짝', () => {
  const ts = iso(1);
  const lines = [
    { timestamp: ts, type: 'session_meta', payload: { id: 'x', cwd: 'C:/x' } },
    { timestamp: ts, type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: '# AGENTS.md instructions' }] } },
    { timestamp: ts, type: 'event_msg', payload: { type: 'item_completed', item: { type: 'UserMessage', content: [{ type: 'text', text: '지시' }] } } },
    { timestamp: ts, type: 'response_item', payload: { type: 'custom_tool_call', call_id: 'c1', name: 'exec', input: 'const a = 1' } },
    { timestamp: ts, type: 'response_item', payload: { type: 'custom_tool_call_output', call_id: 'c1', output: [{ type: 'input_text', text: 'ok' }] } },
    { timestamp: ts, type: 'response_item', payload: { type: 'function_call', call_id: 'c2', name: 'shell', arguments: '{"command":["ls"]}' } },
    { timestamp: ts, type: 'response_item', payload: { type: 'function_call_output', call_id: 'c2', output: 'a.txt' } },
    { timestamp: ts, type: 'event_msg', payload: { type: 'item_completed', item: { type: 'AgentMessage', content: [{ type: 'Text', text: '답' }] } } },
    { timestamp: ts, type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: '답' }] } },
    { timestamp: ts, type: 'event_msg', payload: { type: 'user_message', message: '옛 판 지시' } },
    { timestamp: ts, type: 'event_msg', payload: { type: 'agent_message', message: '옛 판 답' } },
  ];
  const msgs = lines.flatMap((o, i) => codexMessagesOf(o, i));
  assert.deepEqual(msgs.map((m) => m.role), ['user', 'tool_use', 'tool_result', 'tool_use', 'tool_result', 'assistant', 'user', 'assistant']);
  assert.equal(msgs[1].input.command, 'const a = 1');
  assert.deepEqual(msgs[3].input, { command: ['ls'] });
  assert.equal(msgs[2].toolUseId, msgs[1].toolUseId); assert.equal(msgs[4].text, 'a.txt');
});

// ---------- AGY: 지어낸 steps 표(protobuf) ----------
const vint = (n) => { const out = []; let v = n; do { let b = v % 128; v = Math.floor(v / 128); if (v) b |= 0x80; out.push(b); } while (v); return Buffer.from(out); };
const fld = (no, val) => (typeof val === 'number' ? Buffer.concat([vint(no * 8), vint(val)]) : (() => { const b = Buffer.isBuffer(val) ? val : Buffer.from(String(val), 'utf8'); return Buffer.concat([vint(no * 8 + 2), vint(b.length), b]); })());
const msg = (...parts) => Buffer.concat(parts);
const head = (s, call = null) => msg(fld(1, msg(fld(1, Math.floor((T0 + s * 1000) / 1000)), fld(2, 0))), ...(call ? [fld(4, call)] : []));
const call = (id, name, args) => msg(fld(1, id), fld(2, name), fld(3, args));
const agyUser = (s, text) => msg(fld(1, 14), fld(5, head(s)), fld(19, msg(fld(2, text))));
const agyResp = (s, text, think = '', calls = []) => msg(fld(1, 15), fld(5, head(s)), fld(20, msg(...(text ? [fld(1, text)] : []), ...(think ? [fld(3, think)] : []), ...calls.map((c) => fld(7, c)))));
const agyTool = (s, c, out, { status = 3, err = '' } = {}) => msg(fld(1, 132), ...(status != null ? [fld(4, status)] : []), fld(5, head(s, c)), ...(err ? [fld(31, msg(fld(2, err), fld(3, err)))] : []), ...(out ? [fld(140, msg(fld(2, msg(fld(1, out)))))] : []));
const agyNote = (s) => msg(fld(1, 101), fld(5, head(s)), fld(114, msg(fld(1, '[Message] system'))));

test('AGY 대화 db → 메시지(읽기 전용): 14 사람 글, 15 답·생각·도구 호출, 132 결과(호출 ID로 짝), 101 알림 뺌, 쓰는 중에 채워진 끝 단계도 다시 읽는다', async () => {
  const dir = tmp();
  try {
    const f = path.join(dir, 'conv.db');
    const db = new DatabaseSync(f);
    db.exec('CREATE TABLE steps (idx integer PRIMARY KEY, step_type integer, status integer, step_payload blob)');
    const put = db.prepare('INSERT OR REPLACE INTO steps (idx, step_type, status, step_payload) VALUES (?, ?, 3, ?)');
    const c1 = call('call_1', 'run_command', '{"CommandLine":"dir"}');
    put.run(0, 14, agyUser(1, '지시'));
    put.run(1, 15, agyResp(2, '', '살펴본다', [c1]));
    put.run(2, 132, agyTool(3, c1, '결과'));
    put.run(3, 101, agyNote(4));
    put.run(4, 15, agyResp(5, ''));
    const r = new ConvoReader();
    const e = r.entry({ k: 'agy', f });
    await r.sync(e);
    assert.deepEqual(e.msgs.map((m) => m.role), ['user', 'thinking', 'tool_use', 'tool_result']);
    assert.equal(e.msgs[2].tool, 'run_command'); assert.deepEqual(e.msgs[2].input, { CommandLine: 'dir' });
    assert.equal(e.msgs[3].toolUseId, 'call_1'); assert.equal(e.msgs[3].text, '결과');
    assert.equal(e.msgs[0].at, T0 + 1000);
    put.run(4, 15, agyResp(5, `정리했습니다. ${Q}`)); // 끝 단계가 채워졌다
    put.run(5, 14, agyUser(6, '다음 지시'));
    db.close();
    await r.sync(e);
    assert.deepEqual(e.msgs.map((m) => m.role), ['user', 'thinking', 'tool_use', 'tool_result', 'assistant', 'user']);
    assert.equal(anchorIn(e.msgs, { at: T0 + 2500 }).seq, 4);
    assert.deepEqual(agyStepMessages(9, Buffer.from([0xff, 0xff])), [], '깨진 단계는 건너뛴다');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('AGY 도구 결과(132): 단계 상태(4)·오류 칸(31)·SQL status에 따라 isError와 오류 글을 반영한다', async () => {
  const c1 = call('call_ok', 'run_command', '{"CommandLine":"ls"}');
  const c2 = call('call_err', 'run_command', '{"CommandLine":"bad"}');
  const c3 = call('call_can', 'run_command', '{"CommandLine":"stop"}');
  const c4 = call('call_run', 'run_command', '{"CommandLine":"wait"}');
  assert.deepEqual(agyStepMessages(0, agyTool(1, c1, '성공', { status: 3 }))[0], { seq: 0, at: T0 + 1000, role: 'tool_result', toolUseId: 'call_ok', isError: false, text: '성공' });
  assert.deepEqual(agyStepMessages(1, agyTool(2, c2, '', { status: 7, err: '명령 실패' }))[0], { seq: 1, at: T0 + 2000, role: 'tool_result', toolUseId: 'call_err', isError: true, text: '명령 실패' });
  assert.equal(agyStepMessages(2, agyTool(3, c3, '취소됨', { status: 6 }))[0].isError, true);
  assert.equal(agyStepMessages(3, agyTool(4, c4, '', { status: 2 }))[0].isError, false);
  // step_payload에 필드 4가 없어도 steps.status 열로 오류를 안다
  assert.equal(agyStepMessages(4, agyTool(5, c2, '', { status: null }), 7)[0].isError, true);
  const dir = tmp();
  try {
    const f = path.join(dir, 'err.db');
    const db = new DatabaseSync(f);
    db.exec('CREATE TABLE steps (idx integer PRIMARY KEY, step_type integer, status integer, step_payload blob)');
    const put = db.prepare('INSERT INTO steps (idx, step_type, status, step_payload) VALUES (?, ?, ?, ?)');
    put.run(0, 132, 3, agyTool(1, c1, '성공', { status: 3 }));
    put.run(1, 132, 7, agyTool(2, c2, '', { status: 7, err: '실패 글' }));
    put.run(2, 132, 6, agyTool(3, c3, '', { status: null }));
    db.close();
    const r = new ConvoReader(), e = r.entry({ k: 'agy', f });
    await r.sync(e);
    assert.deepEqual(e.msgs.map((m) => [m.toolUseId, m.isError, m.text]), [['call_ok', false, '성공'], ['call_err', true, '실패 글'], ['call_can', true, '']]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// ---------- 판: 카드의 닻과 session.convo ----------
function board() {
  const dir = tmp();
  const store = new Store(path.join(dir, 'board.db'));
  let now = T0;
  const files = new Map();
  const b = { store, sessions: new Map(), bus: new EventEmitter(), api: { broadcast: () => {} }, log: () => {}, hooked: () => true,
    modelFileOf: (s) => files.get(s.sessionId) || null,
    resolve: (ref) => { for (const s of b.sessions.values()) if (s.sessionId === ref || s.name === ref) return s; throw Object.assign(new Error('no'), { code: 'not_found' }); } };
  b.convoAnchor = (s, at) => convoAnchorOf(b, s, at);
  const decisions = new Decisions(b, { relIndex: () => ({ workParentOf: () => null }) }, { now: () => now });
  b.decisions = decisions;
  const jump = new ConvoJump(b, { reader: new ConvoReader({ chunk: 200 }) });
  const add = (name, { kind = 'claude', rows = null } = {}) => {
    const s = { sessionId: crypto.randomUUID(), name, kind, cwd: dir, rt: newRuntime({ kind, hooked: true }) };
    b.sessions.set(s.sessionId, s);
    if (rows) { const f = path.join(dir, `${name}.jsonl`); fs.writeFileSync(f, jsonl(rows)); files.set(s.sessionId, f); }
    return s;
  };
  return { b, store, decisions, jump, add, files, dir, setNow: (t) => { now = t; }, done: () => { try { store.close(); } catch {} try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} } };
}

test('session.convo: 손 카드의 닻(만든 때·기록)을 남기고 창에는 종류만, 닻 앞 n턴부터 끝까지, 위로 더 싣기, 이어 붙이기, 끝난 턴의 자리는 카드에 채운다', async () => {
  const t = board();
  try {
    const rows = [cl.user(-30, '옛 지시 1'), cl.text(-29, '옛 답 1'), cl.user(-20, '옛 지시 2'), cl.text(-19, '옛 답 2'), ...CLAUDE];
    const s = t.add('lead', { rows });
    t.setNow(T0 + 3000); // 턴 1 가운데(도구를 돌리는 중) atrium ask
    const r = t.decisions.askVerb(s, { question: Q, options: ['캐시', '매번'] });
    const d = t.store.getDecision(r.id);
    assert.deepEqual({ k: d.anchor.k, at: d.anchor.at }, { k: 'claude', at: T0 + 3000 });
    assert.equal(d.anchor.f, t.files.get(s.sessionId));
    const v = t.decisions.openAll().find((x) => x.id === r.id);
    assert.deepEqual(v.anchor, { k: 'claude' }, '창에 가는 카드에는 기록 경로가 없다');
    assert.equal(v.jump, 'ok');
    const w = await t.jump.window({ card: r.id, beforeTurns: 1 });
    assert.equal(w.ok, true); assert.equal(w.kind, 'claude');
    const a = w.messages.find((m) => m.seq === w.anchor.seq);
    assert.ok(a.text.includes(Q), '닻 = 그 턴을 끝낸 답');
    assert.equal(w.anchor.how, 'turn'); assert.equal(w.anchor.approx, false); assert.equal(w.anchor.after, 4);
    assert.equal(w.messages[0].text, '옛 지시 2', '닻 턴 앞 1턴부터'); assert.equal(w.more, true);
    assert.equal(w.messages[w.messages.length - 1].text, '세번째 답', '끝까지');
    assert.equal(t.store.getDecision(r.id).anchor.seq, w.anchor.seq, '끝난 턴의 자리를 채운다');
    const up = await t.jump.window({ card: r.id, beforeSeq: w.firstSeq, beforeTurns: 1 });
    assert.deepEqual(up.messages.map((m) => m.text), ['옛 지시 1', '옛 답 1']); assert.equal(up.more, false);
    fs.appendFileSync(t.files.get(s.sessionId), jsonl([cl.user(20, '네번째 지시'), cl.text(21, '네번째 답')]));
    const tail = await t.jump.window({ card: r.id, afterSeq: w.lastSeq });
    assert.deepEqual(tail.messages.map((m) => m.text), ['세번째 답', '네번째 지시', '네번째 답'], 'afterSeq 자리부터(포함)');
    assert.equal(tail.anchor.seq, w.anchor.seq);
    // 세션 없이(session) 마지막 턴들
    const sw = await t.jump.window({ session: 'lead', beforeTurns: 1 });
    assert.equal(sw.anchor, null); assert.equal(sw.messages[0].role, 'user', '마지막 턴 앞 1턴부터'); assert.equal(sw.messages[sw.messages.length - 1].text, '네번째 답');
  } finally { t.done(); }
});

test('session.convo: 자동 카드(턴 끝) 닻, 셸·다른 종류·기록 없음은 까닭, 세션이 닫혀도 남긴 기록으로 연다, 닻 없는 옛 카드는 지금 기록과 만든 때', async () => {
  const t = board();
  try {
    const s = t.add('lead', { rows: CLAUDE });
    t.setNow(T0 + 5500);
    const made = t.decisions.autoCards(s, [{ kind: 'decide', question: Q, options: [], cmds: [] }]);
    const w = await t.jump.window({ card: made[0].id });
    assert.ok(w.messages.find((m) => m.seq === w.anchor.seq).text.includes(Q));
    const sh = t.add('sh', { kind: 'shell' });
    assert.equal(convoSourceOf(t.b, sh).why, 'shell');
    assert.equal(convoSourceOf(t.b, t.add('o', { kind: 'omo' })).why, 'kind');
    assert.equal(convoSourceOf(t.b, t.add('nofile')).why, 'no_record');
    assert.equal(convoSourceOf(t.b, null).why, 'gone');
    t.b.sessions.delete(s.sessionId);
    const gone = await t.jump.window({ card: made[0].id });
    assert.equal(gone.ok, true, '닻의 기록으로 연다');
    const s2 = t.add('old', { rows: CLAUDE });
    const old = t.store.addDecision({ sessionId: s2.sessionId, name: 'old', question: Q, createdAt: T0 + 3000 });
    const ow = await t.jump.window({ card: old.id });
    assert.ok(ow.messages.find((m) => m.seq === ow.anchor.seq).text.includes(Q));
    assert.equal(t.store.getDecision(old.id).anchor, undefined, '닻 없는 옛 카드에 새로 만들지 않는다');
    const none = t.store.addDecision({ sessionId: sh.sessionId, name: 'sh', question: 'q', createdAt: T0 });
    assert.equal(t.decisions.view(t.store.getDecision(none.id)).jump, 'shell', '셸 카드는 단추 없음(창이 숨김)');
    assert.equal(t.decisions.view({ ...t.store.getDecision(none.id), kind: 'guard' }).jump, null, '판 카드(폭주)는 단추 없음');
    assert.deepEqual(await t.jump.window({ card: none.id }).then((x) => [x.ok, x.why]), [false, 'shell']);
    await assert.rejects(() => t.jump.window({ card: 99999 }), /no card/);
  } finally { t.done(); }
});
