// AGY 대화 기록(1.6.5 실측 꼴)을 흉내 낸 폴더. 내용은 지어낸 것이다. agy-tasks.test.mjs와 agy-deliver.test.mjs가 쓴다
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const CID = '0a0a0a0a-1111-4222-8333-444444444444';
// protobuf 쓰기: 수는 varint, 글과 묶음은 길이를 앞에
const vint = (n) => { const o = []; do { const b = n % 128; n = Math.floor(n / 128); o.push(n ? b + 128 : b); } while (n); return Buffer.from(o); };
const pb = (o) => Buffer.concat(Object.entries(o).flatMap(([k, v]) => (typeof v === 'number' ? [vint(k * 8), vint(v)] : (() => { const b = Buffer.isBuffer(v) ? v : Buffer.from(v); return [vint(k * 8 + 2), vint(b.length), b]; })())));
const stamp = (ms) => new Date(ms).toISOString().replace('T', ' ').replace('Z', '0000+00:00');
export function agyHome() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-agy-tasks-')); fs.mkdirSync(path.join(home, 'conversations'));
  const sum = new DatabaseSync(path.join(home, 'conversation_summaries.db')), con = new DatabaseSync(path.join(home, 'conversations', CID + '.db'));
  sum.exec("CREATE TABLE conversation_summaries (conversation_id text PRIMARY KEY, status text, not_fully_idle numeric, step_count integer, last_modified_time datetime)");
  con.exec('CREATE TABLE steps (idx integer PRIMARY KEY, step_type integer, status integer, task_details blob, step_payload blob)');
  let n = 0;
  const row = (status, open, at, count = n) => sum.prepare('INSERT OR REPLACE INTO conversation_summaries VALUES (?,?,?,?,?)').run(CID, 'CASCADE_RUN_STATUS_' + status, open ? 1 : 0, count, stamp(at));
  const step = (type, status = 3, task = null, payload = Buffer.alloc(0)) => { con.prepare('INSERT INTO steps VALUES (?,?,?,?,?)').run(n, type, status, task, payload); return n++; };
  const task = (tool, args, { at, status = 2, name = '' } = {}) => step(132, status, pb({ 1: CID + '/task-' + n, 4: args.CommandLine || 'x', ...(name ? { 7: name } : {}), 8: pb({ 1: Math.floor(at / 1000), 2: 5e8 }) }), pb({ 1: 132, 5: pb({ 4: pb({ 1: 'c1', 2: tool, 3: JSON.stringify(args) }) }) }));
  return { home, file: path.join(home, 'conversations', CID + '.db'), row, step, task, end: (i, status = 3) => con.prepare('UPDATE steps SET status = ? WHERE idx = ?').run(status, i), done: () => { sum.close(); con.close(); fs.rmSync(home, { recursive: true, force: true }); } };
}
