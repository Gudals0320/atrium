// 읽기 화면 아래의 서브에이전트 줄(session.read의 subs). 진행(이름·상태·시각)은 inner-progress.mjs가 이미 읽어 둔 것을 그대로 쓰고,
// 여기서는 도는 갈래가 지금 무엇을 하는지(기록의 마지막 도구 호출)와 줄을 언제 보일지만 정한다.
// - 세션 요약에 싣지 않는다: 읽기 화면을 연 창이 session.read로 물을 때만 읽고 그 답에만 싣는다(다른 창, 휴대폰 목록, 맵에는 가지 않는다)
// - 갈래마다 기록이 자랐을 때만 끝 TAIL_BYTES를 읽어 뒤에서부터 첫 걸음을 찾는다. 창이 여럿이어도 같은 크기면 다시 읽지 않는다
// - 도구 이름과 요점 입력은 대화와 같은 읽개(read-view.mjs, read-kinds.mjs)를 쓴다. 파일 내용·명령 결과는 싣지 않는다
import fs from 'node:fs';
import { branchOf, TURN_SLACK_MS } from './claude-subagents.mjs';
import { codexMessagesOf } from './convo-read.mjs';
import { piMessagesOf } from './read-kinds.mjs';
import { readLineMessages, readOther } from './read-view.mjs';
import { clip } from './text.mjs';

export const TAIL_BYTES = 64 * 1024;
export const WIDE_BYTES = 4 * 1024 * 1024; // 끝 조각에 걸음이 없고 앞서 안 것도 없을 때 한 번(OmO는 한 줄이 수 MB다)
export const ITEMS_MAX = 40; // 싣는 갈래 수(도는 것은 모두)
const TEXT_MAX = 120, PATH_MAX = 300;
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// 요점 하나만: 파일 경로, 명령(REPL과 OmO eval은 코드 대신 설명), 찾는 글, 주소
function gist(tool, i) {
  const x = isObj(i) ? i : {};
  const file = x.file_path || x.notebook_path;
  if (file) return { file_path: clip(file, PATH_MAX) };
  if (tool === 'REPL' || tool === 'eval') return x.description ? { command: clip(x.description, TEXT_MAX) } : {};
  for (const k of ['command', 'pattern', 'query', 'url', 'description', 'path', 'skill']) if (typeof x[k] === 'string' && x[k]) return { [k]: clip(x[k], TEXT_MAX) };
  return {};
}
const LINES = { codex: codexMessagesOf, omo: piMessagesOf };
const ASIDE = new Set(['send_message', 'manage_task']); // 부모에게 알리기(AGY, dsh), 뒤에서 도는 명령 살피기(AGY). 그 앞의 도구가 하는 일이다
// 메시지들 → 마지막 걸음 | null. other: 다른 하네스의 도구 이름과 입력을 맞춘다
function stepIn(msgs, other) {
  for (let i = msgs.length - 1; i >= 0; i--) {
    const m = msgs[i];
    if (other && ASIDE.has(m.tool)) continue;
    if (m.role === 'tool_use') { const x = other ? readOther(m) : m; return { k: 'tool', tool: x.tool, input: gist(m.tool === 'eval' ? m.tool : x.tool, x.input) }; }
    if (m.role === 'assistant') return { k: 'write' };
    if (m.role === 'thinking' || m.role === 'user') return { k: 'think' };
  }
  return null;
}
// 줄 하나 → 걸음 { k: 'tool', tool, input } | { k: 'write' } | { k: 'think' } | null(걸음이 아닌 줄)
function stepOf(o, src) {
  if (!isObj(o)) return null;
  const of = LINES[src], msgs = of ? of(o, 0) : readLineMessages(o.isSidechain ? { ...o, isSidechain: false } : o, 0); // 서브에이전트의 줄은 모두 곁가지 표시가 있다
  const x = stepIn(msgs, !!of);
  if (x) return x;
  if (src !== 'codex' && (o.type === 'assistant' || (o.type === 'message' && isObj(o.message) && o.message.role === 'assistant')) && isObj(o.message) && Array.isArray(o.message.content) && o.message.content.some((c) => isObj(c) && /thinking$/.test(c.type || ''))) return { k: 'think' };
  return null;
}
// 기록의 끝 조각 → 마지막 걸음 | null. fromOrdinal 앞은 부모에게서 물려받은 기록(Codex)이라 보지 않는다
export function lastStep(text, src = 'claude', fromOrdinal = 0) {
  let end = text.length;
  while (end > 0) {
    const nl = text.lastIndexOf('\n', end - 1);
    const line = text.slice(nl + 1, end).trim();
    end = nl;
    if (!line) continue;
    let o; try { o = JSON.parse(line); } catch { continue; } // 잘린 첫 줄, 쓰는 중인 끝 줄
    if (o && Number.isFinite(o.ordinal) && o.ordinal < fromOrdinal) return null;
    const x = stepOf(o, src);
    if (x) return x;
  }
  return null;
}
// 갈래의 지금 하는 일. 끝 조각에 걸음이 없으면(긴 결과 한 줄) 앞서 안 것을 둔다.
// 줄 기록이 아닌 하네스(AGY, dsh)는 갈래가 c.look() → { sig, run, msgs() } | null을 준다: sig가 바뀌었을 때만 msgs를 읽는다. run이 바뀌면(다시 돈다) 앞서 하던 일은 버린다
export function nowOf(c, fsx = fs) {
  if (c && c.look) {
    try { const l = c.look(); if (l && l.run !== c.nowRun) { c.now = null; c.nowRun = l.run; } if (l && l.sig !== c.nowAt) { c.now = stepIn(l.msgs(), true) || c.now || null; c.nowAt = l.sig; } } catch { /* 다음에 다시 */ }
    return c.now || null;
  }
  if (!c || !c.file) return null;
  let size; try { size = fsx.statSync(c.file).size; } catch { return c.now || null; }
  if (size === c.nowAt) return c.now || null;
  let fd = null;
  try {
    fd = fsx.openSync(c.file, 'r');
    const read = (max) => { const len = Math.min(max, size), b = Buffer.alloc(len), n = fsx.readSync(fd, b, 0, len, size - len); return lastStep(b.subarray(0, n).toString('utf8'), c.src, c.fromOrdinal || 0); };
    c.now = read(TAIL_BYTES) || c.now || (size > TAIL_BYTES && !c.wide ? ((c.wide = true), read(WIDE_BYTES)) : null);
    c.nowAt = size;
  } catch { /* 다음에 다시 */ } finally { if (fd != null) try { fsx.closeSync(fd); } catch {} }
  return c.now || null;
}

// 진행 → 읽기 화면에 실을 줄 | null. 도는 갈래가 있으면 늘, 다 끝났으면 그 갈래가 든 턴이 답을 낼 때까지만
// (카드 머리의 칩은 끝난 뒤에도 다음 턴까지 남는다: inner-progress.mjs stepProgress)
// mem: 세션마다 둔 { items }. 백그라운드 갈래가 끝나 새 턴이 열리면 진행의 묶음이 그 갈래로 줄거나 없어진다. 앞서 보이던 묶음을 이어 두어 줄이 답보다 먼저 사라지지 않게 한다
export const GRACE_MS = 5000; // 턴이 끝난 뒤 마지막 갈래가 끝나면 그 알림이 새 턴을 연다. 그 사이에 사라졌다 다시 나오지 않게 둔다
const keyOf = (x) => `${x.startedAt}|${x.name}`;
function groupOf(p, mem, turn) {
  const items = p ? p.items : [], keys = new Set(items.map(keyOf)), own = new Set(items.map((x) => branchOf.get(x)).filter(Boolean)), here = (x) => keys.has(keyOf(x)) || own.has(branchOf.get(x)); // 이름이나 시작 시각은 바뀔 수 있다(다시 돎, 늦게 적힌 이름)
  // 앞서 보인 갈래의 지금 상태는 읽어 둔 갈래(branchOf)에서. 돌고 있는지는 이번 진행만 믿는다
  const old = ((mem && mem.items) || []).map((x) => { const c = branchOf.get(x); if (!c || (c.state === x.state && c.endedAt === x.endedAt)) return x; const y = { ...x, state: c.state, endedAt: c.endedAt }; branchOf.set(y, c); return y; });
  const same = old.some(here) || (!items.length && old.some((x) => (x.endedAt || 0) >= ((turn && turn.startedAt) || Infinity) - TURN_SLACK_MS));
  return same ? [...old.filter((x) => !here(x) && x.state !== 'running'), ...items] : items;
}
export function subsView(p, turn, { fsx = fs, mem = null, now = Date.now(), ended = false } = {}) {
  const none = () => { if (mem) mem.items = []; return null; };
  if (ended || (p && (p.kind !== 'subagents' || !Array.isArray(p.items)))) return none(); // 끝난 세션
  const all = groupOf(p, mem, turn);
  if (!all.length) return none();
  const live = all.filter((x) => x.state === 'running'), last = Math.max(...all.map((x) => x.endedAt || 0));
  const open = turn && turn.startedAt && !turn.endedAt && last >= turn.startedAt - TURN_SLACK_MS;
  if (!live.length && !open && !(now - last < GRACE_MS && turn && turn.endedAt && last > turn.endedAt)) return none();
  if (mem) mem.items = all;
  const rest = all.filter((x) => x.state !== 'running').sort((a, b) => (b.endedAt || 0) - (a.endedAt || 0)).slice(0, Math.max(0, ITEMS_MAX - live.length));
  const items = [...live, ...rest].map((x) => { const doing = x.state === 'running' ? nowOf(branchOf.get(x), fsx) : null; return { name: x.name, state: x.state, startedAt: x.startedAt, endedAt: x.endedAt, ...(doing ? { now: doing } : {}) }; });
  const n = (st) => all.filter((x) => x.state === st).length;
  return { total: all.length, running: live.length, failed: n('failed'), cancelled: n('cancelled'), items };
}
