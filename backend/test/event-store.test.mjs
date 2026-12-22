// 판 사건 표: 빠른 찾기(지시·답을 고른 뒤 자르기), 시각 순 읽기와 색인. 지어 만든 자료만 쓴다
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Store } from '../src/store.mjs';
import { searchQuery } from '../src/canvas-ops.mjs';

const file = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-events-')), 'board.db');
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
