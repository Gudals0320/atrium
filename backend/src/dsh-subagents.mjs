// dsh 세션의 하위 에이전트 진행(읽기 전용). claude-subagents.mjs와 같은 꼴로 돌려준다.
// dsh는 하위 에이전트도 세션 하나로 둔다(기록 v4 실측, <dsh>/sessions/<프로젝트>/<세션 ID>/session.vN.jsonl[.zstd]):
//   부모 기록의 subagent/catalog { childId, childCreatedAt, name, label, mode }가 하위를 알리고,
//   user/message(source.kind 'subagent-settled', senderSessionId, stopReason)가 하위의 턴 끝을 알린다
//   하위 기록은 부모와 같은 꼴이다: turn/start, turn/end { reason.kind }, tool/call
// - 도는 것: 하위 기록의 마지막 turn/start에 turn/end가 없을 때. 갑자기 꺼지면 열린 채 남는다: 지금 프로세스가 뜨기 전에 마지막으로 쓰였으면 취소. 하위는 부모와 같은 프로세스에서 도니 오래 조용한 것(긴 명령)은 도는 것이다
// - 하위 하나가 일을 여러 번 받는다(턴이 여럿). 끝났다가 다시 돌 수 있어 끝난 것도 기록이 자라면 다시 본다. 이번 묶음에서의 시작은 지난 턴에 끝난 회차를 뺀 첫 회차다
// - 바깥 도구로 도는 하위(mode external)는 dsh 기록이 없다: 부모가 받은 끝 알림으로만 알고, 하는 일은 모른다(문서로만 확인)
// - 기록마다 새로 쓰인 프레임만 푼다(read-kinds.mjs framesOf)
import fs from 'node:fs';
import path from 'node:path';
import { subagentGroup, TURN_SLACK_MS } from './claude-subagents.mjs';
import { findDshSession, logFileIn } from './dsh.mjs';
import { dshMessagesOf, framesOf } from './read-kinds.mjs';
import { clip } from './text.mjs';

const ENDS = { error: 'failed', blocked: 'failed', aborted: 'cancelled', interrupted: 'cancelled', cancelled: 'cancelled' }; // 그 밖(completed, max-tokens)은 끝
const KEEP = 12, FIND_MS = 10000, FIND_MAX_MS = 640000, RUNS = 20, DEEP = 4;
const LINES = /"type":"(?:subagent\/catalog|turn\/start|turn\/end|tool\/call|assistant\/message|user\/message)"/;
const num = (v) => typeof v === 'number' && Number.isFinite(v);

// 기록 하나를 이어 읽는다. e: { f, end, mt, kids, settled, open, turnAt, endAt, reason, turns, runs([시작, 끝] 끝 RUNS개), msgs(이번 턴의 끝 KEEP개) }
export function followDsh(e, fsx = fs) {
  let st; try { st = fsx.statSync(e.f); } catch { return false; }
  e.mt = st.mtimeMs;
  if (e.end == null || st.size < e.end) Object.assign(e, { end: 0, kids: new Map(), settled: new Map(), open: false, turnAt: null, endAt: null, reason: null, turns: 0, runs: [], msgs: [] });
  if (st.size <= e.end || st.size === e.tried) return true; // tried: 쓰는 중인 프레임까지 본 크기
  let fd = null, buf; try { fd = fsx.openSync(e.f, 'r'); buf = Buffer.alloc(st.size - e.end); buf = buf.subarray(0, fsx.readSync(fd, buf, 0, buf.length, e.end)); } catch { return true; /* 잠깐 못 읽었다: 앞서 안 것을 두고 다음에 */ } finally { if (fd != null) try { fsx.closeSync(fd); } catch {} }
  const { text, used } = framesOf(buf);
  e.end += used; e.tried = st.size;
  for (const l of text.split('\n')) {
    if (!LINES.test(l)) continue;
    let o; try { o = JSON.parse(l); } catch { continue; }
    const d = (o && o.data) || {}, at = num(o.time) ? o.time : null;
    if (o.type === 'subagent/catalog') { if (d.childId) e.kids.set(String(d.childId), { name: clip(String(d.label || d.name || '').replace(/\s+/g, ' ').trim(), 120), startedAt: num(d.childCreatedAt) ? d.childCreatedAt : at, external: d.mode === 'external' }); }
    else if (o.type === 'turn/start') { const r = e.runs[e.runs.length - 1]; if (r && r[1] == null) r[1] = r[0]; /* 끝을 못 적고 꺼진 회차 */ e.open = true; e.turnAt = at; e.turns++; e.runs.push([at, null]); e.runs.splice(0, e.runs.length - RUNS); e.msgs = []; }
    else if (o.type === 'turn/end') { e.open = false; e.endAt = at; if (e.runs.length) e.runs[e.runs.length - 1][1] = at; e.reason = (d.reason && d.reason.kind) || null; }
    else {
      if (d.source && d.source.kind === 'subagent-settled' && d.source.senderSessionId) e.settled.set(String(d.source.senderSessionId), { at, reason: d.source.stopReason || null });
      e.msgs.push(...dshMessagesOf(o)); if (e.msgs.length > KEEP) e.msgs = e.msgs.slice(-KEEP);
    }
  }
  return true;
}
// 부모 대화 → 진행 | null. file: 부모 기록, home: <dsh>
export function dshSubagentProgress({ file, home, turnStartedAt = 0, aliveFrom = 0, now = Date.now(), cache = new Map(), fsx = fs, find = findDshSession } = {}) {
  if (!file) return null;
  const from = (turnStartedAt || 0) - TURN_SLACK_MS, all = [], seen = new Set();
  const logOf = (f) => { const k = `dsh:${f}`; let e = cache.get(k); if (!e) cache.set(k, (e = { f })); return followDsh(e, fsx) ? e : null; };
  const walk = (e, depth) => {
    for (const [id, k] of e.kids) {
      if (seen.has(id)) continue;
      seen.add(id);
      const key = `dsh-kid:${home}:${id}`;
      let c = cache.get(key);
      if (!c) cache.set(key, (c = { id, src: 'dsh', startedAt: k.startedAt || now, look() { const x = this.log; return x && followDsh(x, fsx) ? { sig: x.end, run: x.turns, msgs: () => x.msgs } : null; } }));
      const s = e.settled.get(id);
      // 하위는 보통 부모와 같은 프로젝트 폴더에 있다. 온 세션을 뒤지는 것은 비싸다: 끝난 하위는 찾지 않고, 없을수록 드물게 찾는다
      if (!c.log && !k.external && now >= (c.findAt || 0)) {
        const near = logFileIn(path.join(path.dirname(path.dirname(e.f)), id)) || (s ? null : find(home, id));
        if (near) c.log = logOf(near); else { c.wait = Math.min((c.wait || FIND_MS / 2) * 2, FIND_MAX_MS); c.findAt = now + c.wait; }
      } else if (c.log) followDsh(c.log, fsx);
      const x = c.log && c.log.turnAt ? c.log : null;
      const over = s && (!x || (x.open && s.at >= x.turnAt)); // 부모가 끝 알림을 받았다(하위 기록에 끝이 없어도)
      const live = !over && (!x || x.open), wrote = x ? x.mt : k.startedAt || now;
      const gone = live && wrote < aliveFrom;
      const run = x ? x.runs.find((r) => r[1] == null || r[1] >= from || (over && r[0] === x.turnAt && s.at >= from)) : null; // 이번 묶음에 드는 첫 회차
      if (run) c.again = x.turns > 1 && (run !== x.runs[0] || x.turns > x.runs.length) ? run[0] : null;
      const end = over ? s : x ? { at: x.endAt, reason: x.reason } : {};
      Object.assign(c, { name: k.name || id, depth, startedAt: c.again || k.startedAt || c.startedAt, state: gone ? 'cancelled' : live ? 'running' : ENDS[end.reason] || 'done', endedAt: gone ? Math.round(wrote) : live ? null : end.at });
      all.push(c);
      if (c.log && depth < DEEP) walk(c.log, depth + 1);
    }
  };
  const top = logOf(file);
  if (top) walk(top, 1);
  return subagentGroup(all, { from, now });
}
