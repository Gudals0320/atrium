// 판 사건 표: 빠른 찾기(지시·답을 고른 뒤 자르기), 시각 순 읽기와 색인, 오래된 도구 기록 지우기. 지어 만든 자료만 쓴다
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Store } from '../src/store.mjs';
import { EventTrim, TOOL_EVENT_DAYS } from '../src/event-trim.mjs';
import { searchQuery } from '../src/canvas-ops.mjs';
import { CHANGE_KINDS, summarizeChanges } from '../src/changes.mjs';

const file = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-events-')), 'board.db');
const DAY = 86400_000;
const plan = (s, sql, ...a) => s.db.prepare('EXPLAIN QUERY PLAN ' + sql).all(...a).map((r) => r.detail).join('; ');

test('빠른 찾기: 도구 기록이 한도보다 많아도 터미널에 직접 친 지시와 답이 나온다', () => {
  const s = new Store(file());
  try {
    s.addEvent('s1', 'hook', { ev: 'UserPromptSubmit', tool: null, prompt: 'bash 스크립트를 고쳐 줘' }, 1);
    s.addEvent('s2', 'hook', { ev: 'Stop', tool: null, lastAnswer: 'Edit "두 곳"을 끝냈습니다' }, 2);
    for (let i = 0; i < 500; i++) s.addEvent('s3', 'hook', { ev: i % 2 ? 'PreToolUse' : 'PostToolUse', tool: i % 3 ? 'Bash' : 'Edit' }, 10 + i);
    s.addEvent('s3', 'hook', { ev: 'UserPromptSubmit', tool: 'bash', prompt: null }, 900); // 빈 지시
    s.addEvent('s3', 'hook', { ev: 'StopFailure', tool: null, error: { message: 'bash' } }, 901); // 찾기가 읽지 않는 칸
    const hooks = (q) => s.searchText(q, 200).filter((r) => r.src === 'hook');
    assert.deepEqual(hooks('BASH').map((r) => r.session_id), ['s1']);
    assert.deepEqual(hooks('edit').map((r) => r.session_id), ['s2']);
    assert.deepEqual(hooks('"두 곳"').map((r) => r.session_id), ['s2'], '따옴표가 든 글');
    assert.equal(hooks('PreToolUse').length, 0);
    assert.equal(hooks('100%').length, 0);
    const b = { store: s, sessions: new Map(['s1', 's2', 's3'].map((id) => [id, { sessionId: id }])), summary: (x) => ({ sessionId: x.sessionId, name: x.sessionId }), workspaceList: () => [] };
    assert.deepEqual(searchQuery(b, { q: 'bash' }).results.map((r) => [r.name, r.field]), [['s1', 'history']]);
    assert.deepEqual(searchQuery(b, { q: 'edit' }).results.map((r) => [r.name, r.field]), [['s2', 'reply']]);
  } finally { s.close(); }
});

test('시각 뒤의 사건: 시각 순(같은 시각은 들어온 순), 색인으로 읽고 표를 훑지 않는다', () => {
  const s = new Store(file());
  try {
    s.addEvent('a', 'state', { n: 1 }, 100); s.addEvent('a', 'state', { n: 2 }, 200); s.addEvent('a', 'closed', { n: 3 }, 200); s.addEvent('a', 'state', { n: 4 }, 150);
    assert.deepEqual(s.eventsAfter(100).map((e) => e.data.n), [4, 2, 3]);
    assert.deepEqual(s.eventsAfter(0, ['state'], 2).map((e) => e.data.n), [1, 4]);
    for (const sql of ['SELECT * FROM events WHERE t > ? ORDER BY t, id LIMIT ?', "SELECT * FROM events WHERE t > ? AND kind IN ('state') ORDER BY t, id LIMIT ?"]) {
      const p = plan(s, sql, 1, 2);
      assert.match(p, /USING INDEX events_t/); assert.doesNotMatch(p, /SCAN|TEMP B-TREE/);
    }
    s.addEvent('a', 'human_turn', { ws: 'w1' }, 300); s.addEvent('a', 'human_turn', { ws: 'w2' }, 301); s.addEvent('a', 'human_turn', { ws: 'w1' }, 302);
    assert.equal(s.countHumanTurns('w1'), 2); assert.equal(s.countHumanTurns('w1', 300), 1);
    const key = Object.keys(s.q).find((q) => q.includes("'human_turn'"));
    assert.match(plan(s, key, 0, 'w1'), /USING INDEX events_human_turn/);
  } finally { s.close(); }
});

const NOW = 100 * DAY;
function fill(s) {
  const kept = [];
  for (const age of [40, 15, 13, 0]) {
    const at = NOW - age * DAY - 1000;
    const add = (kind, data, gone = false) => { s.addEvent('s1', kind, data, at); if (!gone || age < TOOL_EVENT_DAYS) kept.push([kind, data.ev || null, age]); };
    for (const ev of ['PreToolUse', 'PostToolUse', 'PostToolUseFailure']) add('hook', { ev, tool: 'Bash' }, true);
    add('terminal_status', { from: 'idle', to: 'working' }, true); add('herdr_status', { from: 'idle', to: 'working' }, true);
    for (const ev of ['UserPromptSubmit', 'Stop', 'StopFailure', 'SubagentStop', 'Notification', 'PermissionRequest', 'PermissionDenied', 'SessionEnd', 'PreCompact']) add('hook', { ev, prompt: '지시 PreToolUse', lastAnswer: '답' });
    for (const kind of ['state', 'git', 'resource_alert', 'human_turn', 'spawn', 'closed', 'unit_try', 'terminal_agent', 'decision_tidy', 'answer_screen']) add(kind, { ev: null, tool: 'PreToolUse', to: 'exited' });
  }
  return kept;
}
const rows = (s) => s.db.prepare('SELECT kind, data, t FROM events ORDER BY id').all().map((r) => [r.kind, JSON.parse(r.data).ev || null, Math.round((NOW - 1000 - r.t) / DAY)]);

test('오래된 도구 기록 지우기: 14일 지난 도구 실행·터미널 상태만 지우고, 멈췄다 다시 열어도 이어서 한다', () => {
  const f = file();
  let s = new Store(f);
  s.insertDelivery({ deliveryId: 'd1', sessionId: 's1', text: '글', status: 'confirmed', createdAt: NOW - 60 * DAY });
  const kept = fill(s);
  const total = rows(s).length;
  const seen = s.eventsAfter(0, CHANGE_KINDS), sum = JSON.stringify(summarizeChanges(seen)), found = s.searchText('지시', 200).length;
  const trim = () => new EventTrim({ store: s, now: () => NOW, clock: () => 0, quiet: () => true });
  let t = trim(); t.size = 7; t.step();
  const left = rows(s).length;
  assert.ok(left < total && left > kept.length, '한 묶음은 일부만 지운다');
  s.close(); s = new Store(f); // 백엔드가 다시 떴다
  try {
    const at = s.getMeta('eventsTrim');
    assert.ok(at > 0);
    t = trim();
    let n = 0; while (t.step() < 3600_000) assert.ok(++n < 100);
    assert.deepEqual(rows(s), kept);
    assert.equal(s.getDelivery('d1').text, '글');
    assert.equal(JSON.stringify(summarizeChanges(s.eventsAfter(0, CHANGE_KINDS))), sum, '자리를 비운 사이 바뀐 것은 그대로');
    assert.equal(s.searchText('지시', 200).length, found);
    // 하루가 지나 13일째 것이 14일을 넘기면 그때 지운다
    const later = new EventTrim({ store: s, now: () => NOW + 2 * DAY, clock: () => 0, quiet: () => true });
    while (later.step() < 3600_000);
    assert.equal(rows(s).filter(([k, ev, age]) => age >= 13 && (k === 'terminal_status' || /ToolUse/.test(ev || ''))).length, 0);
    assert.equal(rows(s).filter(([k]) => k === 'terminal_status').length, 1);
  } finally { s.close(); }
});

test('오래된 도구 기록 지우기: 판이 바쁘면 건너뛰고, 오래 걸리면 묶음을 줄이고 쉰다', () => {
  let ms = 0, clock = 0, busy = true; const sizes = [];
  const t = new EventTrim({ store: { trimToolEvents: (before, size) => { sizes.push(size); clock += ms; return { deleted: 1, done: false }; } }, clock: () => clock, quiet: () => !busy });
  assert.ok(t.step() >= 1000); assert.equal(sizes.length, 0);
  busy = false;
  ms = 1; const fast = t.step(); t.step(); assert.ok(sizes[1] > sizes[0]);
  ms = 200; const wait = t.step(); assert.ok(wait > 50 * fast, '한참 쉰다');
  ms = 200; t.step(); assert.ok(sizes[3] < sizes[2]);
  for (let i = 0; i < 20; i++) t.step();
  assert.ok(sizes.at(-1) >= 50);
});
