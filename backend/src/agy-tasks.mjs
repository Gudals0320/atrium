// AGY(Antigravity CLI) 세션의 턴 끝과 도는 작업(뒤 명령·타이머·cron)을 대화 기록에서 읽는다(읽기 전용). Claude Code의 hook 목록(rt.bg)과 같은 자리(sleep.mjs bgView)에 들어간다.
// AGY는 작업이 걸려 있으면 턴이 끝나도 터미널 상태가 working이라, 터미널만으로는 턴이 끝난 것을 모른다. 화면의 아래 줄("1 task(s)")은 사용자 상태 줄을 쓰면 나오지 않는다.
// 기록(1.6.5 실측, <agy>/):
//   conversation_summaries.db의 그 대화 행: status가 IDLE이면 턴이 끝났다. not_fully_idle이면 작업이나 서브에이전트가 남았다. last_modified_time은 상태가 바뀐 때
//   conversations/<대화 ID>.db의 steps: 작업마다 한 줄. task_details(protobuf: 1 = 대화 ID/task-<번호>, 4 = 명령, 7 = 짧은 설명, 8 = 시작 { 초, 나노초 }), status 2 = 도는 중(3 끝남, 6 취소, 7 오류)
//   작업이 끝나면 AGY가 알림 줄(step_type 101)을 받아 스스로 새 턴을 연다. 그동안 터미널은 working 그대로일 수 있다: 줄 번호가 늘었으면 다른 턴이다
// - 갑자기 꺼지면 status 2가 남는다. 이번에 뜬 뒤(launchedAt) 시작한 작업만 센다
// - 턴이 끝난 때는 rt.turn을 고치지 않고 rt.taskRest에 따로 둔다(turnEndOf): 전달·잠재우기·알림은 전처럼 터미널 상태를 따른다
// - 읽는 때: 일하는 중이거나 작업이 남았을 때만, 10초에 한 번(LOOK_MS, 판 주기 pollModels에서)과 터미널 상태가 바뀔 때. 한 번에 약 7ms(실측 34번, 최대 13ms). 쉬고 작업도 없으면 읽지 않는다. 원격 기계의 세션은 기록이 이 PC에 없어 모른다
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { agyTime } from './agy-subagents.mjs';
import { cronNext } from './cc-sched.mjs';
import { clip } from './text.mjs';
import { pbFields } from './token-usage-read.mjs';

export const LOOK_MS = 9500; // 주기 살피기의 사이. 판 주기가 5초라 10초마다가 된다
const AFTER_MS = 12000; // 터미널이 쉬게 된 뒤에도 잠깐 더 본다(뒤에 남겨 둔 명령은 터미널이 idle이다)
const LABEL = 100, TASKS_MAX = 20;
const of = (b, no) => { try { const x = pbFields(Buffer.from(b || [])).find((f) => f[0] === no); return x ? x[1] : null; } catch { return null; } };
const text = (b) => (Buffer.isBuffer(b) ? b.toString('utf8').replace(/\s+/g, ' ').trim() : '');
function query(file, sql, ...args) { let db = null; try { db = new DatabaseSync(file, { readOnly: true }); return db.prepare(sql).all(...args); } catch { return null; } finally { if (db) try { db.close(); } catch {} } }

// 도는 단계 한 줄 → { kind: 'shell' | 'timer' | 'cron', label, id, startedAt, until? } | null. until: 타이머·cron이 다음에 깨울 때
export function agyTaskOf(row, now = Date.now()) {
  const d = row && row.task, at = of(d, 8), sec = of(at, 1);
  if (!Number.isFinite(sec)) return null;
  const startedAt = sec * 1000 + Math.floor((Number(of(at, 2)) || 0) / 1e6), call = of(of(row.payload, 5), 4), tool = text(of(call, 2));
  let args = {}; try { args = JSON.parse(text(of(call, 3))) || {}; } catch {}
  const item = { kind: 'shell', label: clip(text(of(d, 7)) || text(of(d, 4)), LABEL) || null, id: text(of(d, 1)).split('/').pop() || null, startedAt };
  if (tool !== 'schedule') return item;
  const secs = Number(args.DurationSeconds), cron = args.CronExpression ? cronNext(String(args.CronExpression), now) : null;
  return { ...item, kind: args.CronExpression ? 'cron' : 'timer', label: clip(String(args.Prompt || '').replace(/\s+/g, ' ').trim(), LABEL) || item.label, ...(cron ? { until: cron } : !args.CronExpression && secs > 0 ? { until: startedAt + secs * 1000 } : {}) };
}
// 대화 → { idle(턴이 끝났다), open(남은 것이 있다), at(상태가 바뀐 때), last(마지막 줄 번호), items } | null(읽지 못함)
export function readAgyNow({ id, home, since = 0, now = Date.now() }) {
  const [row] = query(path.join(home, 'conversation_summaries.db'), 'SELECT status, not_fully_idle AS open, last_modified_time AS at FROM conversation_summaries WHERE conversation_id = ?', id) || [];
  const file = path.join(home, 'conversations', `${id}.db`), [end] = (row && query(file, 'SELECT max(idx) AS last FROM steps')) || [];
  if (!end) return null;
  const run = query(file, 'SELECT idx, task_details AS task, step_payload AS payload FROM steps WHERE status = 2 AND task_details IS NOT NULL ORDER BY idx DESC LIMIT ?', TASKS_MAX) || [];
  return { idle: /_IDLE$/.test(row.status || ''), open: !!row.open, at: agyTime(row.at), last: end.last, items: run.reverse().map((r) => agyTaskOf(r, now)).filter((x) => x && x.startedAt >= since) };
}

// 턴이 끝난 때(없으면 0). AGY가 작업만 돌리는 동안에는 터미널 상태로 센 턴이 아직 열려 있다
export function turnEndOf(rt) {
  const t = (rt && rt.turn) || {}, r = rt && rt.taskRest;
  return r && r.from === t.startedAt ? r.at : t.endedAt || 0;
}
// 터미널은 working인데 턴은 끝났는가
export const agyResting = (s) => !!(s._agyNow && s._agyNow.rest && s.rt.taskRest && s.rt.taskRest.from === s.rt.turn.startedAt);
// 지금 도는 뒤 일(요약의 background.items 꼴) | null(기록을 읽지 못함). subs: 도는 서브에이전트(inner-progress.mjs가 읽어 둔 진행)
export function agyItems(s, progress = null) {
  if (!s._agyNow) return null;
  const subs = progress && progress.kind === 'subagents' ? progress.items.filter((x) => x.state === 'running') : [];
  return [...s._agyNow.items, ...subs.map((x) => ({ kind: 'agent', label: x.name || null, ...(x.startedAt ? { startedAt: x.startedAt } : {}) }))];
}

// 한 번 살피기 → 보일 것이 바뀌었는가. every: 앞서 읽은 지 이만큼 안이면 넘긴다(ms). recordOf(s): 지금 대화의 기록 파일 | null, cost: { n, ms, max }(판 상태 backend.status의 agyPoll)
export function pollAgy(s, { recordOf, cost = null, every = 0, now = Date.now() } = {}) {
  if (!s || s.kind !== 'agy' || !s.rt) return false;
  const was = s._agyNow || null, rt = s.rt, key = (x) => JSON.stringify([x && x.rest, x && x.items, rt.taskRest]), before = key(was);
  if (!s.paneId || rt.sleep || rt.exit) { s._agyNow = null; return !!was; }
  const working = rt.term.status === 'working';
  if (working) s._agyAfter = now + AFTER_MS;
  else if (!(was && was.items.length) && now > (s._agyAfter || 0)) return false;
  if (every && now - (s._agyAt || 0) < every) return false;
  s._agyAt = now;
  const t0 = performance.now(), file = recordOf(s), r = file && fs.existsSync(file) ? readAgyNow({ id: path.basename(file, '.db'), home: path.dirname(path.dirname(file)), since: rt.launchedAt || 0, now }) : null;
  if (cost) { const ms = performance.now() - t0; cost.n++; cost.ms += ms; cost.max = Math.max(cost.max, ms); }
  const from = (rt.turn && rt.turn.startedAt) || null, old = rt.taskRest || null;
  if (!r) { s._agyNow = null; return !!was; }
  // 새 턴이 막 열렸을 때 요약 행은 잠깐 앞 턴의 IDLE이다: 이 턴 뒤에 바뀐 IDLE만 믿는다
  const rest = working && r.idle && r.open && !!from && (r.at || 0) >= from;
  if (rest) { if (!old || old.from !== from || old.last !== r.last) rt.taskRest = { at: r.at, from, last: r.last }; }
  else if (old && (working || old.from !== from || old.last !== r.last)) rt.taskRest = null; // 쉬게 된 터미널에서 줄이 그대로면 앞서 본 턴 끝이 맞다
  s._agyNow = { rest, items: r.items };
  return key(s._agyNow) !== before;
}
