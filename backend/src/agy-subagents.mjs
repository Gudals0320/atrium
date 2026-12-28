// AGY 세션의 서브에이전트(invoke_subagent) 진행(읽기 전용). claude-subagents.mjs와 같은 꼴로 돌려준다.
// AGY는 서브에이전트도 대화 하나로 둔다(1.5.x 실측, <agy>/):
//   conversation_summaries.db의 conversation_summaries 행: parent_conversation_id(부모 대화), nesting_depth, status(CASCADE_RUN_STATUS_*), not_fully_idle, killed,
//     last_modified_time(상태가 바뀔 때만 적힌다), raw_summary(protobuf: 7 = 시작 { 초, 나노초 }, 17.8.2 = 맡긴 역할 이름)
//   conversations/<대화 ID>.db의 steps: 부모와 같은 꼴(convo-read.mjs agyStepMessages)
// - 도는 것: status가 IDLE이 아니거나 not_fully_idle. 뒤에서 도는 명령을 기다리는 동안은 IDLE이면서 not_fully_idle이다
// - 갑자기 꺼지면 RUNNING이 남는다. 지금 프로세스가 뜨기 전이나 SUB_STALE_MS 넘게 대화 파일이 그대로면 취소로 본다
//   한 도구가 SUB_STALE_MS 넘게 돌면 취소로 잘못 보인다(대화 파일도 그동안 그대로라 죽은 것과 가를 수 없다)
// - 우리가 읽으려고 열면 0바이트 -wal이 새로 생긴다: 하위가 쓴 것으로 치지 않는다
// - 끝난 행에는 실패가 없다. 마지막 단계의 상태(6 취소, 7 오류)로 가른다(실제 실패는 보지 못했다)
// - 비용: 요약 파일을 열어 묻는 데 0.5ms 안팎이라 읽을 때마다 연다. 단계는 도는 갈래만, 대화 파일이 바뀌었을 때 끝 몇 줄만 읽는다
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { noteAgain, subagentGroup, SUB_STALE_MS, TURN_SLACK_MS } from './claude-subagents.mjs';
import { agyStepMessages } from './convo-read.mjs';
import { clip } from './text.mjs';
import { pbFields } from './token-usage-read.mjs';

const LAST_STEPS = 12;
const sub = (b, no) => { try { const x = pbFields(Buffer.from(b || [])).find((f) => f[0] === no); return x ? x[1] : null; } catch { return null; } };
const statOf = (f, fsx) => { try { return fsx.statSync(f); } catch { return null; } };
function query(file, sql, ...args) {
  let db = null;
  try { db = new DatabaseSync(file, { readOnly: true }); return db.prepare(sql).all(...args); } catch { return null; } finally { if (db) try { db.close(); } catch {} }
}
// 대화 파일의 지금 꼴 { sig, at(마지막으로 쓰인 때) } | null
function wroteOf(file, fsx) { const a = statOf(file, fsx), w = statOf(file + '-wal', fsx), on = w && w.size > 0; return a && { sig: [a.size, a.mtimeMs, on ? w.size : 0, on ? w.mtimeMs : 0].join('/'), at: Math.max(a.mtimeMs, on ? w.mtimeMs : 0) }; }
// "2026-12-28 16:55:50.8667354+00:00" → ms | null
export const agyTime = (v) => { const t = Date.parse(String(v || '').replace(' ', 'T').replace(/(\.\d{3})\d+/, '$1')); return Number.isFinite(t) && t > 0 ? t : null; };
// raw_summary → { name, startedAt }
export function agySubHead(raw) {
  const at = sub(raw, 7), sec = sub(at, 1), role = sub(sub(sub(raw, 17), 8), 2);
  return { name: Buffer.isBuffer(role) ? clip(role.toString('utf8').replace(/\s+/g, ' ').trim(), 120) : '', startedAt: Number.isFinite(sec) ? sec * 1000 + Math.floor((Number(sub(at, 2)) || 0) / 1e6) : null };
}
// 갈래의 대화 파일 → { sig, msgs() }. 바뀌지 않았으면 msgs를 부르지 않는다(subagent-now.mjs nowOf)
function lookOf(c, file, fsx) {
  const a = wroteOf(file, fsx);
  if (!a) return null;
  const idle = !!c.idle; // 뒤에서 도는 명령을 기다린다: "기다리겠다"는 글이 아니라 그 명령이 하는 일이다
  return { sig: `${idle}/${a.sig}`,
    msgs: () => (query(file, 'SELECT idx, step_payload FROM steps ORDER BY idx DESC LIMIT ?', LAST_STEPS) || []).reverse().flatMap((r) => agyStepMessages(r.idx, r.step_payload)).filter((m) => !(idle && m.role !== 'tool_use')) };
}
// 부모 대화 → 진행 | null. home: <agy>, id: 부모 대화 ID
export function agySubagentProgress({ id, home, turnStartedAt = 0, aliveFrom = 0, now = Date.now(), cache = new Map(), fsx = fs, staleMs = SUB_STALE_MS } = {}) {
  if (!id || !home) return null;
  const db = path.join(home, 'conversation_summaries.db');
  if (!statOf(db, fsx)) return null;
  const rows = query(db, 'SELECT conversation_id AS id, parent_conversation_id AS parent, status, not_fully_idle AS open, killed, last_modified_time AS at FROM conversation_summaries WHERE nesting_depth > 0') || [];
  const mine = new Map([[id, 0]]), left = rows.filter((r) => r.parent);
  for (let grew = true; grew;) { grew = false; for (const r of left) if (!mine.has(r.id) && mine.has(r.parent)) { mine.set(r.id, mine.get(r.parent) + 1); grew = true; } }
  const from = (turnStartedAt || 0) - TURN_SLACK_MS, all = [];
  for (const r of left) {
    if (!mine.has(r.id)) continue;
    const key = `agy:${home}:${r.id}`, file = path.join(home, 'conversations', `${r.id}.db`), at = agyTime(r.at);
    let c = cache.get(key);
    if (!c || !c.name) { // 이름은 행이 생긴 조금 뒤에 적힐 수 있다
      const [x] = query(db, 'SELECT raw_summary AS raw FROM conversation_summaries WHERE conversation_id = ?', r.id) || [], h = agySubHead(x && x.raw);
      c = Object.assign(c || { id: r.id, src: 'agy' }, { name: h.name, startedAt: h.startedAt || (c && c.startedAt) || at || now, look() { return lookOf(this, file, fsx); } });
      cache.set(key, c);
    }
    c.depth = mine.get(r.id);
    const live = !r.killed && (!!r.open || !/_IDLE$/.test(r.status || ''));
    if (!live) {
      const w = r.killed ? null : wroteOf(file, fsx), key2 = `${r.at}|${w ? w.sig : ''}`; // 행이 먼저 끝나고 마지막 단계가 뒤에 적힐 수 있다
      if (c.endKey !== key2 || c.state === 'running' || !c.state) {
        const got = w ? query(file, 'SELECT status FROM steps ORDER BY idx DESC LIMIT 1') : [], x = got && got[0];
        Object.assign(c, { endKey: got ? key2 : null, state: r.killed || (x && x.status === 6) ? 'cancelled' : x && x.status === 7 ? 'failed' : 'done', endedAt: at });
      }
    } else {
      c.idle = /_IDLE$/.test(r.status || '');
      const wrote = Math.max(at || 0, (wroteOf(file, fsx) || {}).at || 0);
      const gone = wrote < aliveFrom || now - wrote > staleMs;
      noteAgain(c, { live: !gone, from, at: at || now });
      if (!c.state && !gone && at >= from && c.startedAt < from) c.again = at; // 처음 본 하위가 이번 턴에 다시 돌기 시작했다(판을 다시 띄운 뒤)
      if (c.again) c.startedAt = c.again;
      Object.assign(c, { endKey: null, state: gone ? 'cancelled' : 'running', endedAt: gone ? Math.round(wrote) : null });
    }
    all.push(c);
  }
  return subagentGroup(all, { from, now });
}
