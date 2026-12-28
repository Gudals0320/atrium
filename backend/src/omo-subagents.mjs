// OmO 세션의 하위 작업(task 도구) 진행(읽기 전용). claude-subagents.mjs와 같은 꼴로 돌려준다.
// OmO는 하위 작업마다 <omo>/agent/projects/<폴더 이름>-<경로 sha256 앞 12자>/senpi-task/tasks/<작업 ID>.json 하나를 둔다(5.1.139 실측):
//   parent_session_id·root_session_id(부모 대화), depth, name, task_summary, status, residency_state, started_at, terminal_at, updated_at, child_session_id
// 하위 작업의 기록은 senpi-task/children/<작업 ID>/sessions/<작업 ID>/<시각>_<자식 대화 ID>.jsonl(부모와 같은 꼴)이다.
// - 도는 것: status가 running·pending이고 residency_state가 resident일 때만. OmO를 끄면 status는 running 그대로 남고 residency_state만 바뀐다
//   프로세스가 갑자기 죽으면 resident도 남는다. 지금 프로세스가 뜨기 전에 마지막으로 바뀐 것은 취소로 본다(aliveFrom)
// - 작업 파일은 상태가 바뀔 때만 다시 쓰인다. 오래 그대로여도 돌고 있을 수 있어 시간으로 빼지 않는다
// - 끝난 작업에 일을 더 시키면 같은 파일이 다시 running이 된다. 그래서 끝난 것도 파일이 바뀌면 다시 읽는다. started_at은 첫 회차 그대로이고 run_start_epoch이 는다. run_stats.runtime_ms는 마지막 회차만의 시간이다
// - OmO는 임시 파일을 rename으로 덮어 저장한다. Windows에서는 우리가 연 동안 그 rename이 실패할 수 있어, 갓 바뀐 파일은 읽지 않고 다음에 읽는다(SETTLE_MS)
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { subagentGroup, TURN_SLACK_MS } from './claude-subagents.mjs';
import { clip } from './text.mjs';

const SETTLE_MS = 300;
const ENDS = { completed: 'done', error: 'failed', lost: 'failed', cancelled: 'cancelled', interrupted: 'cancelled', paused: 'cancelled' };
const ms = (v) => { const t = Date.parse(v || ''); return Number.isFinite(t) ? t : null; };

// 작업 폴더의 프로젝트 자리들. 경로로 만든 이름이 없으면(대소문자, 다른 판본) 모든 프로젝트를 본다: 부모 대화 ID로 거르니 섞이지 않는다
export function omoTaskRoots(home, cwd, fsx = fs) {
  const base = path.join(home, 'projects');
  let names; try { names = fsx.readdirSync(base); } catch { return []; }
  const cwds = cwd ? [String(cwd), String(cwd).replace(/^[a-z]:/i, (x) => x.toUpperCase()), String(cwd).replace(/^[a-z]:/i, (x) => x.toLowerCase())] : []; // 드라이브 글자의 대소문자만 다른 폴더가 따로 생긴다
  const tags = cwds.map((x) => '-' + crypto.createHash('sha256').update(x).digest('hex').slice(0, 12)), own = names.filter((n) => tags.some((x) => n.endsWith(x)));
  return (own.length ? own : names).map((n) => path.join(base, n, 'senpi-task'));
}
// 작업 파일 → 갈래의 값 | null(모르는 꼴)
export function omoTaskOf(o) {
  if (!o || typeof o !== 'object' || typeof o.status !== 'string') return null;
  const live = (o.status === 'running' || o.status === 'pending') && o.residency_state === 'resident';
  const at = ms(o.updated_at), end = ms(o.terminal_at) || at, first = ms(o.started_at) || ms(o.created_at), epoch = Number(o.run_start_epoch) || 0, took = Number((o.run_stats || {}).runtime_ms) || 0;
  return { parent: o.parent_session_id || null, root: o.root_session_id || null, child: o.child_session_id || null, depth: Number(o.depth) || 1,
    name: clip(String(o.task_summary || o.name || '').replace(/\s+/g, ' ').trim(), 120), startedAt: first, at, epoch,
    runAt: epoch ? (live ? at : end && end - took) : null, // 다시 돈 작업의 이번 회차 시작
    state: live ? 'running' : ENDS[o.status] || 'cancelled', endedAt: live ? null : end };
}
// 하위 작업의 대화 기록 | null(아직 없다)
function recordOf(root, id, child, fsx) {
  const dir = path.join(root, 'children', id, 'sessions', id);
  let l; try { l = fsx.readdirSync(dir).filter((f) => /\.jsonl$/.test(f)); } catch { return null; }
  const f = (child && l.find((x) => x.includes(child))) || l.sort().pop();
  return f ? path.join(dir, f) : null;
}
// 부모 대화 → 진행 | null. home: <omo>/agent, id: 부모 대화 ID
export function omoSubagentProgress({ id, home, cwd = null, turnStartedAt = 0, aliveFrom = 0, now = Date.now(), cache = new Map(), fsx = fs, settleMs = SETTLE_MS } = {}) {
  if (!id || !home) return null;
  const from = (turnStartedAt || 0) - TURN_SLACK_MS, all = [];
  for (const root of omoTaskRoots(home, cwd, fsx)) {
    const dir = path.join(root, 'tasks');
    let names; try { names = fsx.readdirSync(dir); } catch { continue; }
    for (const f of names) {
      if (!/\.json$/.test(f)) continue;
      const file = path.join(dir, f), key = `omo:${file}`, task = f.slice(0, -5);
      let st; try { st = fsx.statSync(file); } catch { continue; }
      let c = cache.get(key);
      if (!c || c.mt !== st.mtimeMs) {
        if (settleMs && Date.now() - st.mtimeMs < settleMs) { if (!c) continue; } else {
        const old = c && c.raw; let t = null; try { t = omoTaskOf(JSON.parse(fsx.readFileSync(file, 'utf8'))); } catch {}
        if (!t && c) t = c.raw; // 쓰는 중인 파일: 앞서 읽은 것을 두고 다음에 다시
        if (!t) continue;
        const read = t !== (c && c.raw);
        c = c || { id: task, src: 'omo', file: null };
        if (read && old && old.epoch === t.epoch && old.runAt && t.runAt) t.runAt = Math.min(old.runAt, t.runAt);
        cache.set(key, Object.assign(c, { raw: t, mt: read ? st.mtimeMs : null }));
        }
      }
      const t = c.raw;
      if (t.parent !== id && t.root !== id) continue;
      const gone = t.state === 'running' && (t.at || 0) < aliveFrom;
      const again = t.runAt && t.startedAt && t.startedAt < from; // 지난 턴에 처음 돈 작업이 일을 더 받았다: 처음 시작으로 두면 그 사이에 끝난 남의 작업까지 묶음에 든다
      Object.assign(c, { name: t.name || task, depth: t.depth, startedAt: (again && t.runAt) || t.startedAt || Math.round(st.birthtimeMs || st.mtimeMs), state: gone ? 'cancelled' : t.state, endedAt: gone ? t.at : t.endedAt });
      if (c.state === 'running' && !c.file) c.file = recordOf(root, task, t.child, fsx);
      all.push(c);
    }
  }
  return subagentGroup(all, { from, now });
}
