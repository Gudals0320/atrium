// AGY(Antigravity CLI) 세션의 턴 끝과 도는 작업(뒤 명령·타이머·cron)을 대화 기록에서 읽는다(읽기 전용). Claude Code의 hook 목록(rt.bg)과 같은 자리(sleep.mjs bgView)에 들어간다.
// AGY는 작업이 걸려 있으면 턴이 끝나도 터미널 상태가 working이라, 터미널만으로는 턴이 끝난 것을 모른다. 화면의 아래 줄("1 task(s)")은 사용자 상태 줄을 쓰면 나오지 않는다.
// 기록(1.6.5 실측, <agy>/):
//   conversation_summaries.db의 그 대화 행: status가 IDLE이면 턴이 끝났다. not_fully_idle이면 작업이나 서브에이전트가 남았다. last_modified_time은 마지막 줄이 바뀐 때(쉬는 대화에서는 턴이 끝난 때), step_count는 그 행을 쓸 때의 줄 수
//   conversations/<대화 ID>.db의 steps: 작업마다 한 줄. task_details(protobuf: 1 = 대화 ID/task-<번호>, 4 = 명령, 7 = 짧은 설명, 8 = 시작 { 초, 나노초 }), status 2 = 도는 중(3 끝남, 6 취소, 7 오류)
//   작업이 끝나면 AGY가 알림 줄(step_type 101)을 받아 스스로 새 턴을 연다. 그동안 터미널은 working 그대로일 수 있다: 줄 번호가 늘었으면 다른 턴이다
// - 갑자기 꺼지면 status 2가 남는다. 이번에 뜬 뒤(launchedAt) 시작한 작업만 센다
// - 턴이 끝난 때는 rt.turn을 고치지 않고 rt.taskRest에 따로 둔다(turnEndOf): 잠재우기·알림은 전처럼 터미널 상태를 따른다. 전달은 넣기 직전에 기록을 따로 읽는다(agyTurnOver)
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
// 대화 → { idle(턴이 끝났다), open(남은 것이 있다), at(마지막 줄이 바뀐 때), last(마지막 줄 번호), items } | null(읽지 못함)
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
// 전달이 넣기 직전에 묻는다: 턴이 끝나고 작업만 남았는가 → true | false(턴이 돈다) | null(기록으로는 모른다: 부른 쪽이 화면으로 정한다)
//   file: 대화 기록, from: 터미널이 일하기 시작한 때(rt.turn.startedAt), sentAt: 판이 마지막으로 글을 넣은 때
//   새 턴이 열리면 줄(steps)이 먼저 늘고 요약 행은 1초쯤 앞 턴의 IDLE로 남는다(1.6.5 실측). 쉬는 대화는 행의 step_count와 줄 수가 같다(대화 145개에서 모두): 다르면 턴이 도는 것이다
//   줄도 늘기 전의 짧은 틈은 때로 막는다: 넣은 글이나 막 시작한 일보다 앞선 IDLE은 SETTLE_MS 동안 믿지 않는다. last_modified_time은 마지막 줄이 바뀐 때다
const SETTLE_MS = 15000;
export function agyTurnOver({ file, from, sentAt = 0, now = Date.now() }) {
  if (!file || !from) return null;
  const id = path.basename(file, '.db'), home = path.dirname(path.dirname(file));
  const [row] = query(path.join(home, 'conversation_summaries.db'), 'SELECT status, not_fully_idle AS open, step_count AS n, last_modified_time AS at FROM conversation_summaries WHERE conversation_id = ?', id) || [];
  const [end] = (row && query(file, 'SELECT max(idx) AS last FROM steps')) || [], at = row && agyTime(row.at);
  if (!end || end.last == null || !at) return null;
  if (!/_IDLE$/.test(row.status || '') || row.n !== end.last + 1) return false;
  if (!row.open) return null; // 남은 것이 없다는데 터미널은 일한다: 이 기록이 설명하지 못한다
  if (at < from) return now - from < SETTLE_MS ? false : null;
  return at > sentAt || now - sentAt >= SETTLE_MS;
}
// 넣은 글이 기록에 들어갔는가: 넣기 앞의 마지막 줄(after) 뒤에 생긴 사용자 줄(step_type 14)에 그 글의 첫머리가 있다. 빈칸과 줄바꿈은 견주지 않는다
const bare = (x) => String(x).replace(/\s+/g, '');
export const agyLastStep = (file) => { const [r] = (file && query(file, 'SELECT max(idx) AS last FROM steps')) || []; return r && r.last != null ? r.last : null; };
export function agySaid({ file, text, after }) {
  const head = bare(text).slice(0, 60);
  return !!file && after != null && !!head && (query(file, 'SELECT step_payload AS p FROM steps WHERE idx > ? AND step_type = 14', after) || []).some((r) => bare(Buffer.from(r.p || []).toString('utf8')).includes(head));
}
// 터미널은 working인데 턴은 끝났는가
export const agyResting = (s) => !!(s._agyNow && s._agyNow.rest && s.rt.taskRest && s.rt.taskRest.from === s.rt.turn.startedAt);
// 지금 도는 뒤 일(요약의 background.items 꼴) | null(기록을 읽지 못함). subs: 도는 서브에이전트(inner-progress.mjs가 읽어 둔 진행)
// 이전 실행(launchedAt 전)에 잰 _agyNow는 버린다(서브에이전트 진행은 살린다)
export const agyNowFresh = (s) => !!(s && s._agyNow && (s._agyNow.at == null || s._agyNow.at >= ((s.rt && s.rt.launchedAt) || 0)));
// 지금 도는 백그라운드 셸·명령만(timer·cron 예약과 서브에이전트는 뺀다). hang 감시(unit-stops.mjs)가 쓴다
export const agyBgShells = (s) => (agyNowFresh(s) && Array.isArray(s._agyNow.items) ? s._agyNow.items.filter((x) => x && x.kind === 'shell' && Number.isFinite(x.startedAt)) : []);
export function agyItems(s, progress = null) {
  const subs = progress && progress.kind === 'subagents' ? progress.items.filter((x) => x.state === 'running') : [];
  const fresh = agyNowFresh(s);
  if (!fresh && !subs.length) return null;
  const base = fresh ? s._agyNow.items : [];
  return [...base, ...subs.map((x) => ({ kind: 'agent', label: x.name || null, ...(x.startedAt ? { startedAt: x.startedAt } : {}) }))];
}

// 한 번 살피기 → 보일 것이 바뀌었는가. every: 앞서 읽은 지 이만큼 안이면 넘긴다(ms). force: 쉬는 중(IsDaemon 작업·재시작 직후)이어도 절전 직전에 강제로 읽는다. recordOf(s): 지금 대화의 기록 파일 | null, cost: { n, ms, max }(판 상태 backend.status의 agyPoll)
export function pollAgy(s, { recordOf, cost = null, every = 0, force = false, now = Date.now() } = {}) {
  if (!s || s.kind !== 'agy' || !s.rt) return false;
  const was = s._agyNow || null, rt = s.rt, key = (x) => JSON.stringify([x && x.rest, x && x.items, rt.taskRest]), before = key(was);
  if (!s.paneId || rt.sleep || rt.exit) { s._agyNow = null; return !!was; }
  const working = rt.term.status === 'working';
  if (working) s._agyAfter = now + AFTER_MS;
  else if (!force && !(was && was.items.length) && now > (s._agyAfter || 0)) return false;
  if (!force && every && now - (s._agyAt || 0) < every) return false;
  s._agyAt = now;
  const t0 = performance.now(), file = recordOf(s), r = file && fs.existsSync(file) ? readAgyNow({ id: path.basename(file, '.db'), home: path.dirname(path.dirname(file)), since: rt.launchedAt || 0, now }) : null;
  if (cost) { const ms = performance.now() - t0; cost.n++; cost.ms += ms; cost.max = Math.max(cost.max, ms); }
  const from = (rt.turn && rt.turn.startedAt) || null, old = rt.taskRest || null;
  if (!r) { s._agyNow = null; return !!was; }
  // 새 턴이 막 열렸을 때 요약 행은 잠깐 앞 턴의 IDLE이다: 이 턴 뒤에 바뀐 IDLE만 믿는다
  const rest = working && r.idle && r.open && !!from && (r.at || 0) >= from;
  if (rest) { if (!old || old.from !== from || old.last !== r.last) rt.taskRest = { at: r.at, from, last: r.last }; }
  else if (old && (working || old.from !== from || old.last !== r.last)) rt.taskRest = null; // 쉬게 된 터미널에서 줄이 그대로면 앞서 본 턴 끝이 맞다
  s._agyNow = { rest, items: r.items, at: now };
  return key(s._agyNow) !== before;
}
