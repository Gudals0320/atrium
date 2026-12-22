// P6b 단위 시험: 출력 보기, Thread, 메모, 칸반, 미션 맵, 설정, 저장소 표 더하기.
// herdr와 claude 없이 돈다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { Store } from '../src/store.mjs';
import { isLongAnswer, turnsFromMessages, turnsFromScreenEvents, pickTurn, safeName, outputFileName, renderMarkdown, Outputs } from '../src/outputs.mjs';
import { ThreadLog, resultPhase, itemPhase, reportOf, turnAnswers, REPORT_CHARS } from '../src/thread.mjs';
import { Memos, placeRight, MEMO } from '../src/memos.mjs';
import { applyKanbanOp, newColumns, Kanbans, DEFAULT_COLUMNS } from '../src/kanban.mjs';
import { missionGraph, categoryOf } from '../src/mission.mjs';
import { Settings, normalizePatch } from '../src/settings.mjs';
import { attachFeatures } from '../src/features.mjs';
import { newRuntime, applyTermDisconnected } from '../src/state.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-p6b-'));
const newStore = () => new Store(path.join(tmp(), 'board.db'));
const apiError = (code, message) => Object.assign(new Error(message), { code });

// ---------- 저장소 ----------
test('저장소: P4·P5 판(board.db)을 열면 P6b 표가 빈 채로 생기고 이전 기록은 그대로다', () => {
  const file = path.join(tmp(), 'board.db');
  const db = new DatabaseSync(file);
  db.exec(fs.readFileSync(path.join(HERE, 'fixtures', 'p4-schema.sql'), 'utf8'));
  db.prepare("INSERT INTO sessions (session_id, name, cwd, permission_mode, settings_path, hook_token, created_at) VALUES ('a', 'a', 'C:/x', 'manual', '', '', 1)").run();
  db.close();
  const st = new Store(file);
  const tables = new Set(st.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((r) => r.name));
  for (const t of ['thread_items', 'thread_results', 'memos', 'kanbans', 'loops']) assert.ok(tables.has(t), t);
  assert.equal(st.getSession('a').name, 'a');
  assert.deepEqual(st.memos(), []);
  assert.deepEqual(st.loops(), []);
  st.close();
  const again = new Store(file); // 두 번 열어도 된다
  assert.equal(again.threadCount(), 0);
  again.close();
});

// ---------- I1 출력 보기 ----------
test('I1: 긴 답 판정(80자 또는 세 문단 넘음)', () => {
  assert.equal(isLongAnswer('짧은 답'), false);
  assert.equal(isLongAnswer('x'.repeat(80)), false);
  assert.equal(isLongAnswer('x'.repeat(81)), true);
  assert.equal(isLongAnswer('a\n\nb\n\nc'), false);
  assert.equal(isLongAnswer('a\n\nb\n\nc\n\nd'), true);
  assert.equal(isLongAnswer(null), false);
  assert.equal(isLongAnswer('   '), false);
});

const MSGS = [
  { seq: 0, at: 1000, role: 'user', text: '첫 지시' },
  { seq: 1, at: 1100, role: 'assistant', text: '먼저 볼게요' },
  { seq: 2, at: 1200, role: 'tool_use', tool: 'Bash' },
  { seq: 3, at: 1300, role: 'tool_result', text: 'ok' },
  { seq: 4, at: 1400, role: 'assistant', text: '끝: 첫 답' },
  { seq: 4, at: 1400, role: 'assistant', text: '둘째 조각' },
  { seq: 5, at: 2000, role: 'user', text: '[Request interrupted by user]' },
  { seq: 6, at: 3000, role: 'user', text: '둘째 지시' },
  { seq: 7, at: 3100, role: 'assistant', text: 'x'.repeat(100) },
  { seq: 8, at: 4000, role: 'user', text: '셋째 지시(답 없음)' },
];
test('I1: 대화 기록을 턴으로 나누고 턴의 마지막 답을 고른다. 거부·중단 표시는 지시가 아니다', () => {
  const turns = turnsFromMessages(MSGS);
  assert.equal(turns.length, 3);
  assert.equal(turns[0].prompt, '첫 지시');
  assert.equal(turns[0].answer, '끝: 첫 답\n\n둘째 조각');
  assert.equal(turns[0].tools, 1);
  assert.equal(turns[1].long, true);
  assert.equal(turns[2].answer, null);
  assert.equal(pickTurn(turns).turn, 2, '턴을 주지 않으면 답이 있는 마지막 턴');
  assert.equal(pickTurn(turns, 1).turn, 1);
  assert.equal(pickTurn(turns, -1).turn, 3);
  assert.equal(pickTurn(turns, 9), null);
  assert.equal(pickTurn(turns, 0), null);
  const scr = turnsFromScreenEvents([{ t: 5, data: { text: '화면 답', prompt: '지시' } }]);
  assert.deepEqual([scr[0].turn, scr[0].answer, scr[0].prompt], [1, '화면 답', '지시']);
});

test('I1: 파일 이름은 쓸 수 없는 글자를 바꾸고, 문서에 지시와 답이 있다', () => {
  assert.equal(safeName('parent/repo'), 'parent_repo');
  assert.equal(safeName('C:/a\\b'), 'C_a_b');
  assert.equal(safeName('con'), 'board');
  assert.equal(safeName(''), 'board');
  assert.match(outputFileName({ session: 's1', turn: 2, at: new Date(2026, 9, 30, 9, 5, 7).getTime() }), /^s1-t2-20261030-090507\.md$/);
  const md = renderMarkdown({ session: 's1', workspace: 'multitask', cwd: 'C:/x', turn: 2, prompt: '줄1\n줄2', answer: '# 답', answerAt: 1, source: 'transcript' });
  assert.match(md, /^# @s1 턴 2/);
  assert.match(md, /> 줄1\n> 줄2/);
  assert.match(md, /## 응답\n\n# 답\n$/);
});

test('I1: output.get은 지난 턴들도 주고, output.save는 판 데이터 폴더의 outputs/<워크스페이스>/에 쓴다', () => {
  const dir = tmp();
  const store = newStore();
  const tx = path.join(dir, 't.jsonl');
  const line = (o) => JSON.stringify(o);
  fs.writeFileSync(tx, [
    line({ type: 'user', timestamp: new Date(1000).toISOString(), message: { content: '지시 하나' } }),
    line({ type: 'assistant', timestamp: new Date(2000).toISOString(), message: { content: [{ type: 'text', text: '답 하나' }] } }),
    line({ type: 'user', timestamp: new Date(3000).toISOString(), message: { content: '지시 둘' } }),
    line({ type: 'assistant', timestamp: new Date(4000).toISOString(), message: { content: [{ type: 'text', text: '긴 답 '.repeat(30) }] } }),
  ].join('\n'));
  const s = { sessionId: 'sid', name: 's1', cwd: dir, kind: 'claude', workspaceKey: 'k', rt: newRuntime() };
  const { readMessages } = awaitImport;
  const o = new Outputs({ cfg: { dataDir: dir }, store, resolve: () => s, hooked: () => true, transcriptOf: () => tx, readMessages, workspaceName: () => 'parent/repo', apiError });
  const g = o.get({ session: 's1' });
  assert.equal(g.turnCount, 2);
  assert.equal(g.turn.turn, 2);
  assert.equal(g.turn.long, true);
  assert.equal(g.turns[0].answerHead, '답 하나');
  assert.equal(o.get({ session: 's1', turn: 1 }).turn.markdown, '답 하나');
  assert.throws(() => o.get({ session: 's1', turn: 5 }), /응답 기록을 찾을 수 없습니다/);
  const r = o.save({ session: 's1', turn: 1 });
  assert.equal(path.dirname(r.file), path.join(dir, 'outputs', 'parent_repo'));
  assert.match(fs.readFileSync(r.file, 'utf8'), /답 하나/);
  // hook이 없는 세션은 화면에서 고른 답(판 이벤트)
  const s2 = { sessionId: 'sid2', name: 'cx', cwd: dir, kind: 'codex', workspaceKey: 'k', rt: newRuntime({ kind: 'codex', hooked: false }) };
  store.addEvent('sid2', 'answer_screen', { text: '화면 답', prompt: null });
  const o2 = new Outputs({ cfg: { dataDir: dir }, store, resolve: () => s2, hooked: () => false, transcriptOf: () => null, readMessages, workspaceName: () => null, apiError });
  assert.equal(o2.get({ session: 'cx' }).source, 'screen');
  assert.equal(path.basename(path.dirname(o2.save({ session: 'cx' }).file)), 'board');
});
const awaitImport = await import('../src/transcript.mjs');

// ---------- I2 Thread ----------
test('I2: 결과 단계와 줄 단계, 완료 보고는 4,000자까지', () => {
  assert.equal(resultPhase({ status: 'queued' }), 'delivering');
  assert.equal(resultPhase({ status: 'confirmed' }), 'running');
  assert.equal(resultPhase({ status: 'confirmed', report: { text: 'x' } }), 'done');
  assert.equal(resultPhase({ status: 'failed', reason: 'timeout (waiting)' }), 'abandoned');
  assert.equal(resultPhase({ status: 'failed', reason: 'session closed' }), 'failed');
  assert.equal(itemPhase([{ status: 'confirmed', report: {} }, { status: 'failed', reason: 'x' }]), 'partial');
  assert.equal(itemPhase([{ status: 'confirmed', report: {} }]), 'done');
  assert.equal(itemPhase([{ status: 'sent' }]), 'active');
  const r = reportOf({ state: 'ready', lastAnswer: 'y'.repeat(5000) });
  assert.equal(r.text.length, REPORT_CHARS); assert.equal(r.clipped, true);
  assert.match(reportOf({ state: 'error', error: { type: 'rate_limit' } }).text, /rate_limit/);
  assert.equal(turnAnswers({ confirmedAt: 1000 }, { startedAt: 1000, endedAt: 2000 }), true);
  assert.equal(turnAnswers({ confirmedAt: 10000 }, { startedAt: 1000, endedAt: 2000 }), false, '보내기 전 턴');
  assert.equal(turnAnswers({ confirmedAt: 1000 }, { startedAt: 1500, endedAt: null }), false, '아직 도는 턴');
});

test('I2: 보낸 글 → 전달 상태 → 제출 확인 → 턴이 끝나면 완료 보고. 버려진 전달도 남고, 최근 N개만 둔다', () => {
  const store = newStore();
  const events = [];
  const rts = new Map();
  const log = new ThreadLog({ store, broadcast: (e, d) => events.push([e, d]), runtimeOf: (sid) => rts.get(sid) || null }, { keep: 3 });
  const it = log.add({ text: '@a @b 해 줘', targets: ['@a', '@b'], deliveries: [{ deliveryId: 'd1', sessionId: 'A', name: 'a', status: 'queued' }, { deliveryId: 'd2', sessionId: 'B', name: 'b', status: 'queued' }] });
  assert.equal(it.phase, 'active');
  assert.equal(events.at(-1)[0], 'thread.item');
  log.onDelivery({ deliveryId: 'd1', status: 'sent', sentAt: 1000 });
  log.onDelivery({ deliveryId: 'd1', status: 'confirmed', confirmedAt: 1100 });
  rts.set('A', { state: 'working', turn: { startedAt: 1100, endedAt: null } });
  log.check('A');
  assert.equal(store.getThreadResult('d1').report, null, '턴이 끝나기 전에는 보고 없음');
  rts.set('A', { state: 'ready', turn: { startedAt: 1100, endedAt: 5000 }, lastAnswer: '다 했다', answerSource: 'hook' });
  log.check('A');
  assert.equal(store.getThreadResult('d1').report.text, '다 했다');
  log.onDelivery({ deliveryId: 'd2', status: 'failed', reason: 'timeout (waiting)' });
  const v = log.list({ limit: 10 }).items[0];
  assert.deepEqual(v.results.map((r) => r.phase), ['done', 'abandoned']);
  assert.equal(v.phase, 'partial');
  // 연결 알림 같은 Thread 밖의 전달은 무시
  log.onDelivery({ deliveryId: 'zz', status: 'confirmed' });
  for (let i = 0; i < 4; i++) log.add({ text: `글 ${i}`, targets: ['@a'], deliveries: [] });
  const page = log.list({ limit: 2 });
  assert.equal(store.threadCount(), 3);
  assert.deepEqual(page.items.map((x) => x.text), ['글 2', '글 3']);
  assert.equal(page.more, true);
  const older = log.list({ before: page.before, limit: 5 });
  assert.deepEqual(older.items.map((x) => x.text), ['글 1']);
  assert.equal(older.more, false);
  // 세션이 닫히면 기다리던 보고를 닫힘으로 끝낸다
  const it2 = log.add({ text: '마지막', targets: ['@c'], deliveries: [{ deliveryId: 'd9', sessionId: 'C', name: 'c', status: 'queued' }] });
  log.onDelivery({ deliveryId: 'd9', status: 'confirmed', confirmedAt: 1 });
  log.onClosed('C');
  assert.equal(store.getThreadResult('d9').report.state, 'closed');
  assert.equal(log.view(store.getThreadItem(it2.itemId)).phase, 'done');
});

// ---------- I3 메모 ----------
test('I3: 메모 만들기·고치기·지우기(글이 있으면 확인)·찾기. 자리를 주지 않으면 겹치지 않게 오른쪽에 둔다', async () => {
  const store = newStore();
  const ev = [];
  const ws = { repo: { key: 'k1' } };
  const m = new Memos({ store, broadcast: (e, d) => ev.push([e, d]), resolveWorkspace: async (r) => { if (!ws[r]) throw apiError('not_found', r); return ws[r]; }, occupied: () => [{ x: 0, y: 10, w: 720, h: 460 }, ...store.memos()], apiError });
  const a = await m.create({ text: '# 할 것\n- 리뷰', workspace: 'repo' });
  assert.deepEqual([a.x, a.y, a.w, a.h, a.workspaceKey], [760, 10, MEMO.w, MEMO.h, 'k1']);
  const b = await m.create({ text: '', x: 5, y: 6, w: 50, h: 20 });
  assert.deepEqual([b.x, b.y, b.w, b.h, b.workspaceKey], [5, 6, MEMO.minW, MEMO.minH, null]);
  const c = await m.create({});
  assert.equal(c.x, a.x + a.w + 40);
  const u = await m.update({ memo: a.memoId, text: '바뀜', x: 100, workspace: null });
  assert.deepEqual([u.text, u.x, u.workspaceKey], ['바뀜', 100, null]);
  await assert.rejects(m.update({ memo: 'nope' }), /메모를 찾을 수 없습니다/);
  await assert.rejects(m.create({ text: 'x'.repeat(MEMO.maxText + 1) }), /자까지/);
  assert.equal((await m.list({ q: '바뀜' })).length, 1);
  assert.equal(m.delete({ memo: a.memoId }).needsConfirm, true);
  assert.equal(m.delete({ memo: b.memoId }).deleted, true, '빈 메모는 바로 지운다');
  assert.equal(m.delete({ memo: a.memoId, confirm: true }).deleted, true);
  assert.deepEqual(ev.filter((x) => x[0] === 'memo.removed').map((x) => x[1].memoId), [b.memoId, a.memoId]);
  assert.deepEqual(placeRight([], { w: 1, h: 1 }), { x: 0, y: 0 });
});

// ---------- I4 칸반 ----------
test('I4: 칸반 열과 카드 바꾸기(순수 함수)', () => {
  let cols = newColumns();
  assert.deepEqual(cols.map((c) => c.name), DEFAULT_COLUMNS);
  const r1 = applyKanbanOp(cols, { op: 'addCard', text: '리뷰', sessionId: 'S1' });
  assert.equal(r1.columns[0].cards[0].text, '리뷰');
  assert.equal(cols[0].cards.length, 0, '받은 배열은 바꾸지 않는다');
  cols = r1.columns;
  const card = r1.result.cardId;
  cols = applyKanbanOp(cols, { op: 'addCard', column: '할 일', text: '먼저', index: 0 }).columns;
  assert.deepEqual(cols[0].cards.map((c) => c.text), ['먼저', '리뷰']);
  cols = applyKanbanOp(cols, { op: 'moveCard', card, column: '완료' }).columns;
  assert.equal(cols[2].cards[0].cardId, card);
  cols = applyKanbanOp(cols, { op: 'linkCard', card, sessionId: null }).columns;
  assert.equal(cols[2].cards[0].sessionId, null);
  cols = applyKanbanOp(cols, { op: 'editCard', card, text: '리뷰 끝' }).columns;
  const add = applyKanbanOp(cols, { op: 'addColumn', name: '보류', index: 1 });
  cols = add.columns;
  assert.deepEqual(cols.map((c) => c.name), ['할 일', '보류', '진행 중', '완료']);
  cols = applyKanbanOp(cols, { op: 'renameColumn', column: add.result.columnId, name: '막힘' }).columns;
  cols = applyKanbanOp(cols, { op: 'moveColumn', column: '막힘', index: 99 }).columns;
  assert.equal(cols.at(-1).name, '막힘');
  cols = applyKanbanOp(cols, { op: 'removeColumn', column: '막힘' }).columns;
  cols = applyKanbanOp(cols, { op: 'removeCard', card }).columns;
  assert.equal(cols.reduce((n, c) => n + c.cards.length, 0), 1);
  assert.throws(() => applyKanbanOp(cols, { op: 'addCard', text: '  ' }), /카드 내용/);
  assert.throws(() => applyKanbanOp(cols, { op: 'moveCard', card: 'x' }), /카드를 찾을 수 없습니다/);
  assert.throws(() => applyKanbanOp(newColumns(['한 열']), { op: 'removeColumn', column: 0 }), /마지막 열/);
  assert.throws(() => applyKanbanOp(cols, { op: 'fly' }), /알 수 없는/);
});

test('I4: 칸반 노드 — 체크리스트(열 하나), 세션 잇기와 이은 카드의 세션 요약, 카드가 든 열·칸반 지우기는 확인', async () => {
  const store = newStore();
  const sessions = { s1: { sessionId: 'S1', name: 's1' } };
  const k = new Kanbans({
    store, broadcast: () => {}, resolveWorkspace: async () => ({ key: 'k1' }), occupied: () => [], apiError,
    resolveSession: (r) => { if (!sessions[r]) throw apiError('not_found', r); return sessions[r]; },
    sessionCard: (sid) => ({ open: sid === 'S1', sessionId: sid, name: 's1', state: 'working' }),
  });
  const list = await k.create({ columns: ['체크'] });
  assert.equal(list.title, '체크리스트');
  const b = await k.create({ title: '이번 주', workspace: 'repo' });
  assert.equal(b.workspaceKey, 'k1');
  const u = await k.update({ kanban: b.kanbanId, ops: [{ op: 'addCard', text: '리뷰 맡기기', session: 's1' }, { op: 'addCard', column: '진행 중', text: '테스트' }] });
  assert.equal(u.results.length, 2);
  const linked = u.columns[0].cards[0];
  assert.deepEqual([linked.sessionId, linked.session.state], ['S1', 'working']);
  await assert.rejects(k.update({ kanban: b.kanbanId, op: 'addCard', text: 'x', session: 'nope' }), /nope/);
  const one = await k.update({ kanban: b.kanbanId, op: 'moveCard', card: linked.cardId, column: '완료' });
  assert.equal(one.columns[2].cards[0].cardId, linked.cardId);
  assert.equal((await k.update({ kanban: b.kanbanId, op: 'removeColumn', column: '완료' })).needsConfirm, true);
  assert.equal(store.getKanban(b.kanbanId).columns.length, 3, '확인 전에는 바꾸지 않는다');
  await k.update({ kanban: b.kanbanId, op: 'removeColumn', column: '완료', confirm: true });
  assert.equal(store.getKanban(b.kanbanId).columns.length, 2);
  assert.equal(k.delete({ kanban: b.kanbanId }).needsConfirm, true);
  assert.equal(k.delete({ kanban: list.kanbanId }).deleted, true);
  assert.equal(k.linkedTo('S1').length, 0, '이은 카드를 지웠다');
});

// ---------- Thread·설정을 백엔드에 붙이기(features.mjs) ----------
function fakeBackend() {
  const store = newStore();
  const queue = new EventEmitter();
  queue.items = new Map();
  let n = 0;
  queue.enqueue = (sessionId, text) => { const d = { deliveryId: `q${++n}`, sessionId, text, status: 'queued', reason: null, createdAt: Date.now() }; queue.items.set(d.deliveryId, d); store.insertDelivery(d); return d; };
  queue.cancel = (id) => { const d = queue.items.get(id); d.status = 'cancelled'; queue.items.delete(id); return d; };
  const mk = (id, name, kind = 'claude') => ({ sessionId: id, name, kind, cwd: 'C:/x', workspaceKey: 'k', rt: Object.assign(newRuntime({ kind, hooked: kind === 'claude' }), { phase: 'running', term: { status: 'idle', present: true, launchPending: false } }) });
  const sessions = new Map([['A', mk('A', 'a')], ['SH', mk('SH', 'sh1', 'shell')]]);
  const b = {
    store, queue, sessions, bus: new EventEmitter(), cfg: { dataDir: tmp(), claudeProjects: tmp() }, api: { broadcast: () => {} }, adapter: { connected: true }, termOk: true,
    log: () => {}, hooked: (s) => s.kind === 'claude', workspaceList: () => [{ key: 'k', name: 'repo' }], resolveWorkspace: async () => ({ key: 'k' }),
    resolve: (r) => { for (const s of sessions.values()) if (s.name === r || s.sessionId === r) return s; throw apiError('not_found', r); },
    summary: (s) => ({ sessionId: s.sessionId, name: s.name, kind: s.kind, state: 'ready', unseen: false, workspaceKey: 'k' }),
    linksOpen: () => [],
  };
  b.features = attachFeatures(b, { timers: false });
  return b;
}

test('I2·I6: Thread 줄에서 미션 맵이 사람 → 세션 선을 만든다. 열은 둘(P22: 그룹 열 없음)', () => {
  const sessions = [
    { sessionId: 'A', name: 'lead', state: 'working' },
    { sessionId: 'B', name: 'rev', state: 'waiting', ask: { kind: 'permission', summary: 'Bash: ls' } },
    { sessionId: 'C', name: 'c', state: 'ready', unseen: true },
  ];
  const links = [{ linkId: 'l1', from: 'A', to: 'B', role: '리뷰어', observed: true, spawned: false, count: 2, lastText: '리뷰해', lastKind: 'prompt', lastAt: 5 }];
  const thread = [
    { itemId: 't1', t: 1, source: 'bar', text: '@lead 시작', results: [{ sessionId: 'A', phase: 'done' }] },
    { itemId: 't2', t: 2, source: 'bar', text: '@rev @c 상태?', results: [{ sessionId: 'B', phase: 'running' }, { sessionId: 'C', phase: 'done' }] },
    { itemId: 't3', t: 3, source: 'loop', text: '루프', results: [{ sessionId: 'C', phase: 'done' }] },
  ];
  const m = missionGraph({ sessions, links, thread });
  const e = (kind, from, to) => m.edges.find((x) => x.kind === kind && x.from === from && x.to === to);
  assert.ok(e('role', 's:A', 's:B'));
  assert.equal(e('prompt', 's:A', 's:B').label, '리뷰해');
  assert.equal(e('bar', 'human', 's:A').count, 1);
  assert.equal(e('bar', 'human', 's:B').active, true);
  assert.equal(e('bar', 'human', 's:C').count, 1, '옛 루프 줄(source loop)은 bar 선에 세지 않는다');
  assert.ok(!m.edges.some((x) => x.kind === 'member'));
  const node = (id) => m.nodes.find((x) => x.id === id);
  assert.equal(node('s:A').column, 0, '지시를 내리는 세션은 사람 열');
  assert.equal(node('s:B').column, 1);
  assert.ok(!m.nodes.some((x) => x.kind === 'group'));
  assert.equal(node('s:B').ask, 'Bash: ls');
  assert.deepEqual([m.counts.all, m.counts.working, m.counts.needs_you, m.counts.done], [3, 1, 1, 1]);
  assert.equal(categoryOf({ state: 'error' }), 'needs_you');
  assert.equal(categoryOf({ state: 'shell_idle' }), 'idle');
});

// ---------- I8 복구 ----------
test('I8: herdr가 꺼질 때 셸에서 돌던 명령은 끊긴 것으로 남는다. 쉬던 셸은 남기지 않는다', () => {
  const run = newRuntime({ kind: 'shell', hooked: false });
  run.phase = 'running'; run.shell = { atPrompt: false, command: 'ping -n 300 127.0.0.1', procs: ['PING.EXE'] };
  applyTermDisconnected(run, 50);
  assert.deepEqual(run.interruptedTurn, { state: 'shell_running', at: 50, prompt: 'ping -n 300 127.0.0.1' });
  const procOnly = newRuntime({ kind: 'shell', hooked: false });
  procOnly.shell = { atPrompt: false, command: null, procs: ['node.exe'] };
  applyTermDisconnected(procOnly, 1);
  assert.equal(procOnly.interruptedTurn.prompt, 'node.exe');
  const idle = newRuntime({ kind: 'shell', hooked: false });
  idle.shell = { atPrompt: true, command: 'dir', procs: [] };
  applyTermDisconnected(idle, 1);
  assert.equal(idle.interruptedTurn, null);
});

// ---------- I7 설정 ----------
test('I7: 설정 — 기본 꺼짐, on/off 글도 받고 모르는 키는 거부, 판 기록에 남는다', () => {
  const store = newStore();
  const ev = [];
  const st = new Settings({ store, broadcast: (e, d) => ev.push([e, d]) });
  // P8에서 가지 펼치기 상한(branchMax*)이 더해져 tray만 본다
  assert.equal(st.get().tray, true); // P14: 기본 켜짐
  assert.equal(st.set({ tray: 'off' }).tray, false);
  assert.equal(st.set({ tray: 'on' }).tray, true);
  assert.equal(new Settings({ store, broadcast: () => {} }).get().tray, true);
  assert.equal(st.set({ key: 'tray', value: false }).tray, false);
  assert.deepEqual(ev.map((x) => x[0]), ['settings.updated', 'settings.updated', 'settings.updated']);
  assert.throws(() => normalizePatch({ theme: 'dark' }), /알 수 없는 설정/);
  assert.throws(() => normalizePatch({ tray: 'maybe' }), /true 또는 false/);
});
