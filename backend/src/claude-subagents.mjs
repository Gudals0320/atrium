// P322: Claude Code 세션의 이번 턴 서브에이전트(Task·Agent) 진행(읽기 전용). 판 세션 카드에 P300 칩과 같은 꼴로 보인다.
// 대화 기록 옆 <세션 ID>/subagents/agent-<id>.jsonl(갈래 하나)과 agent-<id>.meta.json(설명, 끝 표시)을 읽기만 한다(convos.mjs subagentDir와 같은 자리).
// - 이름: meta.json description, 없으면 첫 사용자 글 첫 줄. 중첩된 갈래(meta.parentAgentId)는 이름 앞에 ↳
// - 시작: 첫 줄 timestamp(없으면 파일 만든 때). 이번 턴(UserPromptSubmit 이후, TURN_SLACK_MS 앞까지)에 시작했거나, 아직 돌거나, 이번 턴에 끝난 갈래를 센다.
//   백그라운드 서브에이전트는 부모 턴이 끝난 뒤에도 돌고, 끝날 때 알림이 새 턴(UserPromptSubmit)을 연다. 그래도 같은 묶음으로 남게 열쇠는 가장 이른 갈래의 시작이다.
//   지난 턴에 시작해 STALE_MS 넘게 기록이 그대로인 갈래(끝 표시 없이 꺼진 세션 등)는 뺀다
// - 끝: meta.finished, 판이 받은 SubagentStop hook(agent_id), 또는 마지막 assistant 줄이 end_turn이고 QUIET_MS 넘게 그대로. meta.stoppedByUser는 취소
// - 사람이 턴을 끊으면(Esc) meta에는 아무것도 적히지 않고 기록 끝에 끊었다는 사용자 줄이 남는다: 취소. 마지막 답이 API 오류면 실패
// - 가볍게: 갈래마다 시작·이름은 한 번만 읽어 두고(캐시), 끝난 갈래는 다시 읽지 않는다. 판이 세션이 일하는 동안만 부른다(inner-progress.mjs)
// 다른 하네스(다음 조각 Codex)는 같은 진행 꼴을 돌려주는 읽개를 registerKindProgress(종류, 읽개)로 꽂는다
import fs from 'node:fs';
import path from 'node:path';
import { subagentDir } from './convos.mjs';

export const SUB_QUIET_MS = 10000;
export const TURN_SLACK_MS = 2000;
export const SUB_STALE_MS = 60 * 60000;
const HEAD_BYTES = 256 * 1024;
const TAIL_BYTES = 64 * 1024;

const clip = (s, n) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };
function readSlice(fsx, file, start, len) {
  let fd = null;
  try { fd = fsx.openSync(file, 'r'); const b = Buffer.alloc(len); const n = fsx.readSync(fd, b, 0, len, start); return b.subarray(0, n).toString('utf8'); } catch { return ''; } finally { if (fd != null) try { fsx.closeSync(fd); } catch {} }
}
const parse = (line) => { try { return JSON.parse(line); } catch { return null; } };
const textOf = (c) => (typeof c === 'string' ? c : Array.isArray(c) ? c.map((x) => (x && x.type === 'text' ? x.text : '')).join(' ') : '');
// 첫 줄 → { startedAt, prompt }
export function headOf(text) {
  const nl = text.indexOf('\n');
  const o = parse(nl >= 0 ? text.slice(0, nl) : text);
  if (!o) return { startedAt: null, prompt: null };
  const at = Date.parse(o.timestamp || '');
  return { startedAt: Number.isFinite(at) ? at : null, prompt: o.message && o.message.role === 'user' ? textOf(o.message.content) : null };
}
const INTERRUPTED = /^\s*\[Request interrupted by user/;
// 끝 조각 → 마지막 assistant 줄이 턴을 마쳤나(end_turn 등, tool_use가 아님), 사람이 끊었나, 오류로 끝났나, 마지막 줄 시각
export function tailOf(text) {
  const lines = text.split('\n').filter((l) => l.trim());
  let lastAt = null, ended = false, hookStop = false, cut = false, failed = false;
  for (let i = lines.length - 1; i >= 0 && i >= lines.length - 20; i--) {
    const o = parse(lines[i]);
    if (!o) continue; // 잘린 첫 줄
    if (lastAt == null) { const t = Date.parse(o.timestamp || ''); if (Number.isFinite(t)) lastAt = t; }
    if (o.attachment && o.attachment.hookEvent === 'SubagentStop') { hookStop = true; continue; }
    if (o.type === 'assistant' && o.message) { const r = o.message.stop_reason; ended = !!r && r !== 'tool_use'; failed = !!o.isApiErrorMessage; break; }
    if (o.type === 'user') { cut = INTERRUPTED.test(textOf(o.message && o.message.content)); break; }
  }
  return { ended, hookStop, cut, failed, lastAt };
}

// aliveFrom: 지금 도는 하네스 프로세스가 뜬 시각(끝난 세션은 Infinity). 그 앞에 멈춘 갈래는 프로세스와 함께 끝났다: 취소
// 갈래 목록 → 진행 | null. o: { transcript, turnStartedAt, aliveFrom, now, stops(Set agent id), cache(Map), fsx }
export function claudeSubagentProgress({ transcript, turnStartedAt = 0, aliveFrom = 0, now = Date.now(), stops = null, cache = new Map(), fsx = fs, quietMs = SUB_QUIET_MS, staleMs = SUB_STALE_MS } = {}) {
  if (!transcript) return null;
  const dir = subagentDir(transcript);
  let names; try { names = fsx.readdirSync(dir).filter((f) => /^agent-.+\.jsonl$/.test(f)); } catch { return null; }
  const from = (turnStartedAt || 0) - TURN_SLACK_MS;
  const all = [];
  for (const f of names) {
    const id = f.slice(6, -6);
    const file = path.join(dir, f);
    let st; try { st = fsx.statSync(file); } catch { continue; }
    if (st.mtimeMs < from && now - st.mtimeMs > staleMs) continue; // 지난 턴에 끝났거나 오래 멈춘 갈래(읽지 않는다)
    let c = cache.get(file);
    if (!c) {
      const h = headOf(readSlice(fsx, file, 0, Math.min(HEAD_BYTES, st.size)));
      c = { id, startedAt: h.startedAt || Math.round(st.birthtimeMs || st.mtimeMs), prompt: h.prompt, state: 'running', endedAt: null, name: null, depth: 1, src: 'claude', file };
      cache.set(file, c);
    }
    if (c.state === 'running') {
      let meta = {}; try { meta = JSON.parse(fsx.readFileSync(path.join(dir, `agent-${id}.meta.json`), 'utf8')) || {}; } catch {}
      c.name = clip((typeof meta.description === 'string' && meta.description) || String(c.prompt || '').split('\n')[0] || id, 120);
      c.depth = Number(meta.spawnDepth) > 1 || meta.parentAgentId ? 2 : 1;
      const mt = Math.round(st.mtimeMs);
      const tail = () => tailOf(readSlice(fsx, file, Math.max(0, st.size - TAIL_BYTES), Math.min(TAIL_BYTES, st.size)));
      if (meta.stoppedByUser) { c.state = 'cancelled'; c.endedAt = mt; }
      else if (meta.finished === true || (stops && stops.has(id))) { c.state = tail().failed ? 'failed' : 'done'; c.endedAt = mt; }
      else if (now - mt > quietMs) {
        const t = tail();
        if (t.cut) { c.state = 'cancelled'; c.endedAt = t.lastAt || mt; }
        else if (t.ended || t.hookStop) { c.state = t.failed ? 'failed' : 'done'; c.endedAt = t.lastAt || mt; }
      }
      if (c.state === 'running' && mt < aliveFrom) { const t = tail(); c.state = t.ended || t.hookStop ? 'done' : 'cancelled'; c.endedAt = t.lastAt || mt; }
    }
    all.push(c);
  }
  if (cache.size > 400) { const own = [...cache.keys()].filter((x) => !/^(?:omo|agy|dsh|dsh-kid):/.test(x)); if (own.length > 400) for (const k of own.slice(0, 200)) cache.delete(k); } // 다른 하네스의 갈래는 다시 돈 때를 담고 있어 둔다
  return subagentGroup(all, { from, now });
}

// 진행의 갈래 항목 → 읽어 둔 갈래(기록 파일). 창에 보내는 값에는 경로를 싣지 않는다(subagent-now.mjs가 쓴다)
export const branchOf = new WeakMap();
// 지난 턴에 끝난 갈래가 일을 더 받아 다시 돌면(OmO, AGY, dsh) 그때를 시작으로 친다. 처음 시작으로 두면 그 사이에 끝난 남의 갈래까지 이번 묶음에 든다.
// 갈래의 상태를 새로 정하기 전에 부른다. at: 다시 돌기 시작한 때
export function noteAgain(c, { live, from, at }) { if (live && c.state && c.state !== 'running' && (c.endedAt || 0) < from) c.again = at; }
// 갈래들({ id, name, depth, state, startedAt, endedAt }) → 이번 턴 묶음의 진행 | null. P326 Codex 읽개도 쓴다.
// 묶음: 이번 턴에 시작했거나, 아직 돌거나, 이번 턴에 끝난 갈래(핵심) 가운데 가장 이른 시작 이후에 시작한 갈래 모두.
// 끝 알림 턴이 여러 번 열려도 앞서 끝난 형제 갈래가 빠지지 않는다
export function subagentGroup(all, { from = 0, now = Date.now() } = {}) {
  const items = [];
  const core = all.filter((c) => c.startedAt >= from || c.state === 'running' || c.endedAt >= from);
  if (!core.length) return null;
  const groupFrom = Math.min(...core.map((c) => c.startedAt)) - TURN_SLACK_MS;
  for (const c of all) if (c.startedAt >= groupFrom) { const x = { name: (c.depth > 1 ? '↳ ' : '') + (c.name || c.id), state: c.state, startedAt: c.startedAt, endedAt: c.endedAt }; branchOf.set(x, c); items.push(x); }
  if (!items.length) return null;
  items.sort((a, b) => a.startedAt - b.startedAt);
  const running = items.filter((x) => x.state === 'running').length;
  return { kind: 'subagents', key: `sub:${items[0].startedAt}`, label: null, done: items.length - running, total: items.length, running, failed: items.filter((x) => x.state === 'failed').length, finished: running === 0,
    items, updatedAt: now };
}
