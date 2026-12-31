// 읽기 화면(카드와 휴대폰이 터미널 대신 대화 기록으로 그리는 얼굴)의 판 쪽. 종류: Claude Code, Codex, AGY, OmO, pi, dsh(read-kinds.mjs).
// 카드가 터미널로 보일지 읽기로 보일지는 판 설정 cardFace 하나다(settings.mjs).
// - session.read { session, rec?, afterSeq?, beforeSeq?, blocks? } → 대화 기록에서 그릴 것만. 읽기만 한다(session.messages·바깥 입구의 꼴은 그대로).
//   처음: 끝에서 blocks덩이(글 하나, 이어진 도구 호출 묶음 하나가 한 덩이). afterSeq: 그 뒤에 더 쓰인 것만. beforeSeq: 그 앞 blocks덩이.
//   rec(기록 이름)이 지금 기록과 다르면(/clear, 다시 띄움) afterSeq·beforeSeq를 무시하고 처음부터 준다(reset: true).
//   → { ok, rec, reset?, messages, firstSeq, lastSeq, more, steps, turn, now, fail, info, line, out, from?, gone? } | { ok: false, why }
//   fail: 마지막 턴이 오류로 끝났으면 기록에 적힌 까닭 | null(Codex)
//   edit: 고쳐 다시 보낼 수 있는 끝 메시지의 seq | null(mine, take-back.mjs), 메시지의 ed: 앞 메시지라도 고칠 수 있다(mark. 뒤의 대화가 함께 빠진다)
//   gone: 이어 받는 창이 빼야 할 자리 [[처음, 끝)](사람이 앞 메시지로 되돌렸다, read-branch.mjs). 처음부터 받는 답에는 이미 빠져 있다
//   pend: 보냈지만 아직 기록에 없는 글(pend). 기록에 적힌 글은 메시지에 그 전달 id(did)가 붙는다
//   subs: 도는 서브에이전트 줄 { total, running, failed, cancelled, items: [{ name, state, startedAt, endedAt, now? }] } | null(subagent-now.mjs)
//   bgEnded: 요약의 뒤 일(background.items) 가운데 이 기록에 끝났다고 적힌 것의 id들(bg-tasks.mjs). 턴이 도는 동안에는 요약보다 먼저 안다
//   seq는 줄이 시작하는 바이트 자리다(convo-read.mjs). 파일은 꼬리부터 읽고 자란 만큼만 더 읽는다.
// - 사람 글인지 세션·판 글인지는 판의 전달 기록으로 정한다(who). 여러 전달을 묶어 넣은 한 줄은 글마다 나눈다. 전달 기록이 없으면
//   판 알림 머리("[Atrium]")를 보고, 그것도 없으면 터미널에 직접 친 사람 글이다.
//   who: { k: 'human' | 'entry' | 'session' | 'board', name? }. entry(바깥 입구)는 판에서 사람 글로 친다(이름만 붙는다)
// - 이 세션이 남에게 보낸 글(atrium prompt·child)은 그 도구 결과의 sent: [{ to, text }](전달은 호출이 도는 동안 생기므로 결과가 온 뒤에 정한다). 명령 글을 풀지 않고, 호출하는 동안 이 세션이 만든 전달을 찾는다
// - 코드 변경 내용은 싣지 않는다: 고치는 도구는 파일 이름만. 보통 세션은 도구 결과 글도 싣지 않는다(실패했는지만). SDK 세션은 터미널이 없어 결과 앞부분을 싣는다(읽는·고치는 도구는 실패 글만)
import path from 'node:path';
import fs from 'node:fs';
import { ConvoReader, slimInput, codexMessagesOf } from './convo-read.mjs';
import { READ_KINDS, normTool, rawOf, piMessagesOf, syncDsh, noteMeta, headVersion, claudePerm, agyPerm, costOf } from './read-kinds.mjs';
import { machineOf } from './remote/board.mjs';
import { codexSessionOf, agySessionOf, agyHomeOf } from './harness.mjs';
import { dshSessionOf, dshHomeOf, findDshSession } from './dsh.mjs';
import { findCodexRollout } from './model-now.mjs';
import { codexHomeOf } from './codex-models.mjs';
import { safeFor } from './risky-words.mjs';
import { claudeLineMessages, bashInputOf, isSyntheticUserText } from './transcript.mjs';
import { canTake } from './take-back.mjs';
import { deriveState, wentOn } from './state.mjs';
import { CUT } from './rewind-screen.mjs';
import { toLF, unwrapPasted, promptMatches, promptTask, packPieces, startsAsBoardNotice, clip } from './text.mjs';
import { shellWords } from './atrium-allow.mjs';
import { isSdk } from './sdk-session.mjs';
import { subsView } from './subagent-now.mjs';
import { endedIn } from './bg-tasks.mjs';
import { Branches, lineNode } from './read-branch.mjs';

export const BLOCKS_DEFAULT = 24, BLOCKS_MAX = 80;
const SPAN_MAX = 8 << 20; // 한 번에 거슬러 읽는 바이트 상한(도구만 수천 번인 턴)
const KEEP_MSGS = 6000, KEEP_AFTER = 4000; // 담아 두는 메시지 수. 넘으면 앞을 버리고 필요할 때 다시 읽는다
const TEXT_MAX = 60000; // 글 하나의 상한
const AGY_REWIND_TTL_MS = 40000; // TakeBack.LIMITS.send(25초) + 다음 폴링까지 되돌리기 구간을 유지한다
// 아직 기록에 없는 글(pend): 주는 수, 들어간 것을 확인했는데 기록에서 못 찾은 글을 두는 시간(보통 / 턴에 끼워 넣은 글·명령·기록 파일이 없을 때), 못 들어간 글을 두는 시간
const PEND_MAX = 20, IN_MS = 60000, PEND_IN_MS = 10 * 60000, PEND_BAD_MS = 12 * 3600000;
const CMD = /^\s*(?:!|\/[a-z][\w:-]*(?:\s|$))/i, NEW_TALK = /^\s*\/(?:clear|new|reset)\b/i;
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// ---------- 기록 한 줄 → 메시지 ----------
const EDIT = /^(Edit|MultiEdit|Write|NotebookEdit)$/;
const NO_TEXT = /^(Read|NotebookRead|Edit|MultiEdit|Write|NotebookEdit)$/;
const GIST_KEYS = ['description', 'task_id', 'bash_id', 'shell_id', 'file_path', 'notebook_path', 'pattern', 'path', 'url', 'query', 'skill', 'subagent_type', 'taskId', 'status'];
// 보통 세션이 싣는 도구 입력: 요점에 드는 칸만(파일 내용·바뀐 글은 없다)
function gistInput(name, i) {
  const o = {};
  if (!isObj(i)) return o;
  for (const k of GIST_KEYS) if (typeof i[k] === 'string') o[k] = clip(i[k], 300);
  const cmd = typeof i.command === 'string' ? i.command : typeof i.code === 'string' ? i.code : null;
  if (cmd != null) o.command = clip(cmd, 300);
  if (Array.isArray(i.todos)) o.todos = i.todos.map((x) => ({ status: x && x.status }));
  if (Array.isArray(i.questions)) o.questions = i.questions.slice(0, 4).map((q) => ({ question: clip(String((q && q.question) || ''), 300) }));
  return o;
}
// REPL 안에서 도는 도구. 대화 기록에는 REPL이 끝난 뒤에야 적히므로, 기록에 REPL·Poll이 열려 있거나 REPL이 띄우기만 하고 돌아온 동안만 hook이 남긴 최근 호출(rt.recentPre, 읽기만 한다)에서
// 기록에 결과가 아직 없는 마지막 것을 고른다. 안의 도구가 없으면 REPL 자체. 그 밖의 도구는 기록의 열린 호출로 안다(null)
const SHELL_TOOLS = /^(REPL|Poll)$/;
export function runningOf(rt, msgs) {
  const pre = (rt && rt.recentPre) || [];
  if (!pre.length || !rt.turn || rt.turn.endedAt) return null;
  const done = new Set(); let open = null; // null: 아직 모른다. 뒤에서부터 처음 만난 표시로 정한다
  for (let i = msgs.length - 1; i >= 0 && msgs[i].role !== 'user'; i--) {
    const m = msgs[i];
    if (m.role === 'tool_result') { done.add(m.toolUseId); if (m.ran && open == null) open = true; }
    else if (m.role === 'tool_use' && SHELL_TOOLS.test(m.tool)) { if (!done.has(m.toolUseId)) open = true; else if (m.tool === 'Poll' && open == null) open = false; }
  }
  if (!open) return null;
  // 끝 hook이 온 것과 하위 에이전트의 것은 rt.tools에 없다(state.mjs trackTools)
  const l = [...pre].reverse(), live = rt.tools ? new Map(rt.tools.map((y) => [y.id, y])) : null;
  const x = l.find((y) => !SHELL_TOOLS.test(y.tool) && y.toolUseId && !done.has(y.toolUseId) && (!live || live.has(y.toolUseId))) || l.find((y) => y.tool === 'REPL');
  if (!x) return null;
  const poll = live && x.tool === 'REPL' ? [...rt.tools].reverse().find((y) => y.tool === 'Poll' && !done.has(y.id)) : null, at = poll ? poll.at : live && live.has(x.toolUseId) ? live.get(x.toolUseId).at : null; // poll: 안에 도는 도구 없이 기다리기만 한다
  let input = null; try { input = JSON.parse(x.input); } catch { /* 요점 없이 이름만 */ }
  const g = gistInput(x.tool, input);
  if (g.command && !g.description && x.tool !== 'REPL') { // 안의 명령에 설명이 없으면 그 REPL의 설명으로
    const r = l.find((y) => y.tool === 'REPL'); let d = null; try { d = r && JSON.parse(r.input).description; } catch { /* 명령 글로 */ }
    if (typeof d === 'string' && d) g.description = clip(d, 300);
  }
  return { tool: x.tool, input: g, ...(at ? { at } : {}), ...(poll ? { wait: true } : {}) };
}
// 압축이 시작된 뒤에 적힌 답이나 도구가 있으면 뒤 압축이다(글에는 hook이 없다)
const wroteAfter = (rt, msgs) => { if (!rt || !rt.compact || rt.compact.endedAt || rt.compact.behind) return false; for (let i = msgs.length - 1; i >= 0; i--) if (msgs[i].role === 'assistant' || msgs[i].role === 'tool_use') return wentOn(rt, msgs[i].at || 0); return false; };
const TASK_NO = /^\s*Task #(\d+) created/;
const SENDS = /\b(?:atrium|mtask)\b[\s\S]*\b(?:prompt|child)\b/;
const rawCommand = (i) => (isObj(i) ? (typeof i.command === 'string' ? i.command : typeof i.code === 'string' ? i.code : '') : '');

// 줄 하나(JSON) → 메시지들. full: SDK 세션(도구 입력·결과 앞부분도)
export function readLineMessages(o, seq, { full = false } = {}) {
  // 도는 턴에 넣은 글(스티어링, 하네스 대기 글)은 user 줄이 아니라 attachment로 남는다
  if (isObj(o) && o.type === 'attachment' && !o.isSidechain && isObj(o.attachment) && o.attachment.type === 'queued_command') {
    const p = o.attachment.prompt;
    const text = unwrapPasted(typeof p === 'string' ? p : Array.isArray(p) ? p.filter((x) => isObj(x) && x.type === 'text').map((x) => x.text).join('\n') : '');
    return text.trim() ? [{ seq, at: o.timestamp ? Date.parse(o.timestamp) : null, role: 'user', text }] : []; // 상한은 dress가(전달 기록과 온 글로 맞춘다)
  }
  const out = [];
  for (const m of claudeLineMessages(o, seq, { notes: true })) {
    if (m.role === 'note') continue; // 거부·중단 표시, 슬래시 명령, 압축 요약
    if (m.role === 'user') {
      if (/^\s*<bash-(?:stdout|stderr)>/.test(m.text)) continue;
      const cmd = bashInputOf(m.text);
      out.push({ ...m, text: cmd != null ? `! ${cmd}` : m.text });
    } else if (m.role === 'tool_use') {
      const raw = rawCommand(m.input);
      const x = { ...m, input: EDIT.test(m.tool) || !full ? gistInput(m.tool, m.input) : slimInput(m.input) };
      if (raw && m.tool !== 'REPL' && raw.length < 65536 && SENDS.test(raw)) { x.sends = raw; x.only = !!shellWords(raw, m.tool === 'PowerShell' ? 'powershell' : 'bash'); }
      out.push(x);
    } else if (m.role === 'tool_result') {
      const no = TASK_NO.exec(m.text || '');
      const x = { seq: m.seq, at: m.at, role: m.role, toolUseId: m.toolUseId, isError: m.isError };
      if (full) x.text = m.text;
      if (no) x.taskNo = no[1];
      if (/^\s*\(dispatched #\d+/.test(m.text || '')) x.ran = true; // REPL이 띄우고 바로 돌아왔다: 안의 도구는 아직 돈다
      out.push(x);
    } else out.push(m.role === 'assistant' ? { ...m, text: clip(m.text, TEXT_MAX) } : m);
  }
  return out;
}

// 다른 하네스의 메시지 → 읽기 화면이 쓰는 꼴(Claude Code의 도구 이름, 요점 입력, 결과 글 없음)
export function readOther(m, k = null) {
  if (m.role === 'user' || m.role === 'assistant') return { seq: m.seq, at: m.at, role: m.role, text: m.role === 'user' ? m.text : clip(m.text, TEXT_MAX) };
  if (m.role === 'steps') return { seq: m.seq, at: m.at, role: 'tool_use', tool: 'TodoWrite', toolUseId: null, input: { todos: m.todos } };
  if (m.role === 'tool_result') return k === 'agy' && !m.text && !m.isError ? null : { seq: m.seq, at: m.at, role: m.role, toolUseId: m.toolUseId, isError: !!m.isError }; // AGY는 허락을 기다리는 동안에도 실행 단계를 적는다(결과 글·오류 모두 비었다)
  if (m.role !== 'tool_use') return null; // 생각·표시 줄
  const raw = rawOf(m.input), x = { seq: m.seq, at: m.at, role: m.role, toolUseId: m.toolUseId, ...normTool(m.tool, m.input) };
  if (x.tool === 'Bash' && raw.length < 65536 && SENDS.test(raw)) { x.sends = raw; x.only = !!shellWords(raw, m.tool === 'pwsh' ? 'powershell' : 'bash'); }
  return x;
}
const others = (l) => l.map(readOther).filter(Boolean);
const LINE_KINDS = { codex: codexMessagesOf, omo: piMessagesOf, pi: piMessagesOf };

export class ReadReader extends ConvoReader {
  // 줄을 읽는 동안의 항목(this.cur)에 세션 정보(버전, 맥락 크기)도 남긴다
  parser(k) {
    const full = k === 'claude-sdk', of = LINE_KINDS[k], e = this.cur;
    return (o, seq) => { if (e) noteMeta(e, full ? 'claude' : k, o, seq); if (this.found) { const x = lineNode(o, seq); if (x) this.found.push(x); } return of ? others(of(o, seq)) : readLineMessages(o, seq, { full }); };
  }
  // Claude Code 기록은 되돌려 버려진 갈래(read-branch.mjs)의 메시지를 뺀다. 이미 준 것이면 창이 빼도록 자리를 남긴다(e.gone)
  linesIn(e, buf, start) {
    this.cur = e; const own = e.k === 'claude' || e.k === 'claude-sdk'; this.found = own ? [] : null;
    try {
      const out = super.linesIn(e, buf, start);
      if (!own) return out;
      if (!e.br || (e.from === e.end && !e.msgs.length)) { e.br = new Branches(); e.top = -1; } // 새로 읽기 시작
      const was = e.br.gone.length;
      if (start >= e.end) e.br.push(this.found); else e.br.unshift(this.found);
      if (out.length) e.top = Math.max(e.top, out[out.length - 1].seq);
      if (!e.br.gone.length) return out;
      const kept = (l) => l.filter((m) => { const x = e.br.has(m.seq); if (x && m.role === 'user') e.lost = [...(e.lost || []), m].slice(-60); return !x; });
      if (e.br.gone.length !== was || start < e.end) e.msgs = kept(e.msgs);
      return kept(out);
    } finally { this.cur = null; this.found = null; }
  }
  // 갈래를 다 알 때까지도 읽는다: 읽은 곳 앞의 줄에서 갈라진 글이 있으면 버린 대화를 지금 것처럼 줄 수 있다
  until(e, ok) { super.until(e, (msgs) => ok(msgs) && (!e.br || e.br.settled() || e.from <= e.end - SPAN_MAX)); }
  // AGY(db)와 눌린 기록은 통째로 읽힌 뒤 꼴을 맞춘다(이미 맞춘 것은 그대로)
  async sync(e) {
    if (e.k === 'dsh') { let st; try { st = fs.statSync(e.f); } catch { return { exists: false }; } const n = e.fresh || st.size < e.end ? 0 : e.msgs.length; syncDsh(e, st.size); e.msgs = e.msgs.slice(0, n).concat(others(e.msgs.slice(n))); return { exists: true }; }
    const r = await super.sync(e);
    if (r.exists && whole(e)) { if (!e.done) e.done = new WeakSet(); e.msgs = e.msgs.map((m) => (e.done.has(m) ? m : readOther(m, e.k))).filter(Boolean); for (const m of e.msgs) e.done.add(m); }
    return r;
  }
  // 오래 자란 기록은 앞을 버린다(줄 경계에서). 앞이 다시 필요하면 back이 그 자리부터 거슬러 읽는다
  trim(e) {
    if (e.msgs.length <= KEEP_MSGS * (e.stepsTried ? 3 : 1) || whole(e) || e.k === 'dsh') return; // 앞만 다시 읽을 수 없는 기록은 버리지 않는다
    let i = e.msgs.length - KEEP_AFTER;
    while (i > 0 && e.msgs[i - 1].seq === e.msgs[i].seq) i--;
    if (i <= 0) return;
    e.msgs = e.msgs.slice(i); e.from = e.msgs[0].seq; e.complete = false; e.stepsTried = false;
    if (e.br) e.br.cut(e.from);
  }
}

const stateOf = (s) => { try { return deriveState(s.rt).state; } catch { return null; } };
const whole = (e) => e.k === 'agy' || /\.zst$/i.test(e.f);
// 세션 → { src } | { why }
function sourceOf(b, s) {
  const k = s.kind || 'claude';
  if (!READ_KINDS.includes(k)) return { why: k === 'shell' ? 'shell' : 'kind' };
  if (machineOf(s)) return { why: 'remote' };
  let f = null;
  try {
    f = b.modelFileOf(s);
    // 하네스 안에서 새 대화를 열면(/new) 세션 ID가 바뀐다: 찾아 둔 기록이 그 ID의 것이 아니면 다시 찾는다
    const id = f && ['codex', 'agy', 'dsh'].includes(k) && b.harnessSessionIdOf ? b.harnessSessionIdOf(s) : null;
    if (id && !f.includes(id)) { s._modelFind = null; f = b.modelFileOf(s); }
    if (FINDERS[k]) { const c = currentOf(b, s, k, f); if (c.why) return c; f = c.f; }
  } catch { f = null; }
  return f && fs.existsSync(f) ? { src: { k: isSdk(s) ? 'claude-sdk' : k, f } } : { why: 'no_record' };
}
// /new 뒤의 대화. 판이 아는 대화 ID는 잠재우기·이어 가기용이라 한 번 정해지면 바뀌지 않는다. 읽기 화면은 여기서 따로 찾고 그 ID는 고치지 않는다.
// - AGY는 상태 줄 입력이 지금 대화 ID를 준다. 그 밖에는: 턴이 시작했는데 아는 기록이 그대로고, 같은 폴더에 그 턴 무렵 뒤로 생긴 임자 없는 대화가 있으면 그것
// - 같은 폴더의 다른 판 세션도 임자일 수 있으면 고르지 않는다(why: moved → 터미널에서 보라는 글). 옛 대화를 지금 것처럼 보이지 않는다
const FINDERS = {
  codex: { home: (b) => b.cfg.codexConvoHome || codexHomeOf(), find: (o) => codexSessionOf({ ...o, bornOnly: true }), file: findCodexRollout },
  agy: { home: (b) => b.cfg.agyHome || agyHomeOf(), find: agySessionOf, file: (home, id) => path.join(home, 'conversations', `${id}.db`) },
  dsh: { home: (b) => b.cfg.dshHome || dshHomeOf(), find: dshSessionOf, file: findDshSession },
};
const QUIET_MS = 5000, BORN_SLACK_MS = 15000, FIND_MS = 5000;
const wroteAt = (f) => Math.max(0, ...[f, f + '-wal'].map((x) => { try { return fs.statSync(x).mtimeMs; } catch { return 0; } }));
const turnAt = (s) => (s.rt && s.rt.turn && s.rt.turn.startedAt) || 0;
const normDir = (p) => path.resolve(String(p || '')).toLowerCase().replace(/[\\/]+$/, '');
export function currentOf(b, s, k, f, now = Date.now()) {
  const F = FINDERS[k], home = F.home(b);
  if (k === 'agy') { const m = statusOf(b, s).meter, x = m && m.conv ? F.file(home, m.conv) : null; if (x && fs.existsSync(x)) return { f: x }; }
  if (!f) return { f };
  // 앞서 옮겨 간 대화가 있으면(그 뒤로 옛 기록이 다시 쓰이지 않았으면) 거기서부터 본다
  const pick = s._readPick && fs.existsSync(s._readPick.f) && wroteAt(s._readPick.f) >= wroteAt(f) ? s._readPick : null;
  const base = pick ? pick.f : f, t = turnAt(s);
  const stale = (file, at) => wroteAt(file) < at - 1000; // 턴이 시작했는데 그 기록은 그대로다
  if (!t || now - t < QUIET_MS || !stale(base, t)) return { f: base };
  const c = s._readFind;
  if (c && c.t === t && c.base === base && now - c.at < FIND_MS) return c.r;
  const mates = [...b.sessions.values()].filter((x) => x !== s && x.kind === k && !x.closedAt);
  const idOf = (x) => (x.harnessPlan || {}).harnessSessionId || x._dshId || null, pickOf = (x) => (x._readPick ? x._readPick.id : null);
  const plan = s.harnessPlan || {};
  const id = F.find({ cwd: s.cwd, since: Math.max(plan.launchedAt || s.createdAt || 0, wroteAt(base)), home, exclude: [s, ...mates].flatMap((x) => [idOf(x), pickOf(x)]).filter(Boolean), newest: true });
  const next = id ? F.file(home, id) : null;
  let r = { f: base };
  if (next && next !== base && fs.existsSync(next) && !stale(next, t - BORN_SLACK_MS)) {
    const born = fs.statSync(next).birthtimeMs;
    const rival = mates.some((x) => normDir(x.cwd) === normDir(s.cwd) && turnAt(x) >= born - BORN_SLACK_MS && (!idOf(x) || stale((x._readPick || {}).f || F.file(home, idOf(x)) || '', turnAt(x))));
    if (rival) r = { why: 'moved' }; else { s._readPick = { id, f: next }; r = { f: next }; }
  }
  s._readFind = { t, base, at: now, r };
  return r;
}

// ---------- 창 자르기(순수 함수) ----------
const isTool = (m) => m.role === 'tool_use' || m.role === 'tool_result';
// end(빼고) 앞에서 n덩이를 거슬러 간 자리. 덩이의 앞끝을 아직 모르면(더 읽어야 하면) -1
export function blocksBack(msgs, end, n) {
  let i = end, left = n;
  while (left > 0) {
    if (i <= 0) return -1;
    i--;
    if (isTool(msgs[i])) { while (i > 0 && isTool(msgs[i - 1])) i--; if (i === 0) return -1; }
    left--;
  }
  while (i > 0 && msgs[i - 1].seq === msgs[i].seq) i--; // 한 줄에서 나온 메시지는 나누지 않는다
  return i;
}

// 할 일 목록(TaskCreate·TaskUpdate, 옛 TodoWrite) → { total, done, doing } | null. 다 끝난 뒤 새로 만들면 새 목록이다
export function stepsOf(msgs) {
  let tasks = new Map(); const making = new Map(); let orphan = false;
  const open = () => [...tasks.values()].some((x) => x !== 'completed');
  for (const m of msgs) {
    if (m.role === 'tool_result' && m.taskNo && making.has(m.toolUseId)) { making.delete(m.toolUseId); if (tasks.size && !open()) tasks = new Map(); tasks.set(m.taskNo, 'pending'); continue; }
    if (m.role !== 'tool_use') continue;
    if (m.tool === 'TaskCreate') making.set(m.toolUseId, true);
    else if (m.tool === 'TaskUpdate' && m.input && m.input.taskId) {
      const id = String(m.input.taskId), st = m.input.status;
      if (!st) continue;
      if (!tasks.has(id)) orphan = true;
      if (st === 'deleted') tasks.delete(id); else tasks.set(id, st);
    } else if (m.tool === 'TodoWrite' && m.input && Array.isArray(m.input.todos)) tasks = new Map(m.input.todos.map((x, i) => [`w${i}`, x.status || 'pending']));
  }
  const all = [...tasks.values()];
  const v = all.length && open() ? { total: all.length, done: all.filter((x) => x === 'completed').length, doing: all.filter((x) => x === 'in_progress').length } : null;
  return { steps: v, orphan };
}

// ---------- 누가 보낸 글인가(순수 함수) ----------
const squash = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const same = (a, b) => promptMatches(a, b) || squash(a) === squash(b);
// 전송 직전 레이스로 기록된 user 메시지 앞머리에 잘린 DECRPM 찌꺼기(26;2$y, 7;1$y 등)가 붙은 경우를 떼어 매칭한다
const LEAD_DECRPM = /^\s*(?:\[?\??\d{1,4};\d+\$y\s*)+/;
const stripLeadDecrpm = (s) => String(s ?? '').replace(LEAD_DECRPM, '');
const sameClean = (deliveryText, recText) => {
  if (same(deliveryText, recText)) return true;
  const clean = stripLeadDecrpm(recText);
  return clean !== recText && same(deliveryText, clean);
};
// seq: 그 글의 자리(줄:몇째 글). 글 하나 + 그 앞 전달들(새것부터) → { k, from?, via? }. used: 전달 → 맞춘 줄(seq). 짧은 글("계속")은 사람이 똑같이 칠 수 있어 넣은 지 얼마 안 됐고 다른 줄에 쓰이지 않은 전달만 맞춘다
const SHORT = 40, NEAR_MS = 30 * 60000;
const whenIn = (d) => d.sentAt || (d.status === 'queued' ? null : d.updatedAt || d.createdAt); // 터미널에 넣은 때
// 보내기 시작한 때의 하한. hc terminal.send는 턴 시작을 기다린 뒤 끝나므로 d.sentAt이 기록 시각(m.at)보다
// 몇 초 뒤일 수 있다(특히 AGY 첫 메시지). 다만 큐에서 오래 기다린 전달이 그사이 터미널에 친 같은 글을
// 가로채지 않게 d.sentAt 기준 SEND_LAG_MS(30초) 이내의 [createdAt, sentAt] 구간만 허용한다.
const SEND_LAG_MS = 30000;
const whenStart = (d) => {
  const w = whenIn(d);
  if (w == null) return d.createdAt ?? null;
  if (!d.sentAt) return w;
  const lo = d.createdAt != null ? Math.max(d.createdAt, d.sentAt - SEND_LAG_MS) : d.sentAt - SEND_LAG_MS;
  return Math.min(w, lo);
};
const ofOrigin = (d) => (d.origin === 'human' ? { k: 'human' } : d.origin === 'entry' ? { k: 'entry', via: d.via || null } : d.origin === 'agent' ? { k: 'session', from: d.fromSession || null } : { k: 'board' });
// lone(넣은 때): 짧은 같은 글이 그 전달에 더 가까운 줄에는 없다
function whoOf(text, rows, used, seq, at, lone = null) {
  const fits = rows.filter((x) => sameClean(x.text, text)), own = fits.find((x) => used.get(x.deliveryId) === seq), free = (x) => !used.has(x.deliveryId);
  const near = (x) => x.status !== 'queued' && (at == null || (at - Math.max(x.sentAt || 0, x.confirmedAt || 0, x.createdAt || 0) < NEAR_MS && (whenStart(x) || 0) <= at + 5000 && !(lone && !lone(whenIn(x)))));
  // 같은 글을 두 번 보냈으면 그 줄과 가장 가까운 때 넣은 전달이 임자다(아직 줄에 서 있는 것은 맨 뒤)
  const gap = (x) => { const lo = whenStart(x), hi = whenIn(x); if (lo == null || hi == null || at == null) return Infinity; return at < lo ? lo - at : at > hi ? at - hi : 0; };
  const tie = (x) => { const w = whenIn(x); return w == null || at == null ? Infinity : Math.abs(at - w); };
  const best = (l) => l.reduce((a, x) => {
    if (!a) return x;
    const ga = gap(a), gx = gap(x);
    if (ga !== gx) return ga < gx ? a : x;
    const ta = tie(a), tx = tie(x);
    if (ta !== tx) return ta < tx ? a : x;
    return (whenIn(a) ?? Infinity) <= (whenIn(x) ?? Infinity) ? a : x;
  }, null);
  const d = own || (squash(text).length < SHORT && !startsAsBoardNotice(text) ? best(fits.filter((x) => free(x) && near(x))) : best(fits.filter(free)) || fits[0]);
  if (d) {
    const did = d.status === 'queued' || !(own || free(d)) ? null : d.deliveryId; // 줄에 서 있는 글은 아직 기록에 없고, 다른 줄의 임자인 전달은 이 줄의 것이 아니다
    if (did && !used.has(did)) used.set(did, seq);
    return { ...ofOrigin(d), did };
  }
  if (!startsAsBoardNotice(text)) return { k: 'human' };
  return promptTask(text) === null ? { k: 'board' } : { k: 'session', from: null }; // 관계 줄 + 할 일 = 부모가 맡긴 첫 요청
}
// 사용자 줄 하나 → [{ who, text, did? }](묶음이면 글마다). did: 맞춘 전달
export function splitUser(text, rows, used = new Map(), seq = null, at = null, lone = null) {
  const whole = rows.some((x) => sameClean(x.text, text));
  const pieces = whole ? null : packPieces(text) || packPieces(stripLeadDecrpm(text));
  return (pieces || [text]).map((x, i) => {
    const { did = null, ...who } = whoOf(x, rows, used, `${seq}:${i}`, at, pieces ? null : lone);
    return { who, ...(did ? { did } : {}), text: clip(who.k === 'session' ? promptTask(x) || x : x, TEXT_MAX) };
  });
}

// 하네스가 고쳐 적은 같은 글인가: 그림 경로와 그림 표시([Image #1])를 뺀 나머지가 같다. 그림이 든 글만 본다
const PIC = /\[Image[^\]\n]*\]|(?:"[^"\n]*|\S+)\.(?:png|jpe?g|webp|gif|bmp|heic)\b"?/gi;
function alike(a, b) { const x = String(a ?? ''), y = String(b ?? ''); return x.search(PIC) >= 0 && squash(x.replace(PIC, ' ')) === squash(y.replace(PIC, ' ')); }
function alikeClean(deliveryText, recText) {
  if (alike(deliveryText, recText)) return true;
  const clean = stripLeadDecrpm(recText);
  return clean !== recText && alike(deliveryText, clean);
}
// 연속 스티어링 등으로 여러 전달이 '\n'으로 합쳐져 한 user 줄에 기록된 경우: 줄 경계 단위로 정규화해 연속된 줄 묶음이 통째로 들어 있는지 확인한다(짧은 단어의 부분 일치 오탐 방지)
const normLines = (s) => toLF(unwrapPasted(String(s ?? ''))).split('\n').map(squash).filter(Boolean);
function mergedIn(needle, haystack) {
  const nLines = normLines(needle), hLines = normLines(haystack);
  if (!nLines.length || hLines.length <= nLines.length) return false;
  const hasPic = String(needle ?? '').search(PIC) >= 0;
  const stripPic = (s) => squash(s.replace(PIC, ' '));
  const eq = (a, b) => a === b || (hasPic && a.search(PIC) >= 0 && stripPic(a) === stripPic(b));
  const lineEq = (a, b) => {
    if (eq(a, b)) return true;
    const bc = stripLeadDecrpm(b);
    return bc !== b && eq(a, bc);
  };
  for (let i = 0; i <= hLines.length - nLines.length; i++) {
    let ok = true;
    for (let j = 0; j < nLines.length; j++) if (!lineEq(nLines[j], hLines[i + j])) { ok = false; break; }
    if (ok) return true;
  }
  return false;
}

// 이 호출 앞에서 마지막으로 시작한 REPL의 시각
function replBefore(msgs, use) { for (let i = msgs.indexOf(use) - 1; i >= 0; i--) if (msgs[i].role === 'tool_use' && msgs[i].tool === 'REPL') return msgs[i].at || use.at; return use.at; }
const numOr = (v, d) => (v == null || v === '' || !Number.isFinite(Number(v)) ? d : Number(v));

// 세션의 상태 줄 명령(bin/atrium-statusline.mjs)이 남긴 파일: 사람의 명령이 마지막으로 낸 글(line)과 하네스가 준 값(meter). 명령을 다시 돌리지 않는다
function statusOf(b, s) {
  const none = { line: null, meter: null };
  if (!['claude', 'agy'].includes(s.kind || 'claude') || !b.cfg || !b.cfg.dataDir) return none;
  try {
    const x = JSON.parse(fs.readFileSync(path.join(b.cfg.dataDir, 'tmp', 'statusline', s.sessionId + '.json'), 'utf8')), t = Buffer.from(x.out || '', 'base64').toString('utf8').replace(/\s+$/, '');
    return { line: t ? clip(t, 4000) : null, meter: x.meter && typeof x.meter === 'object' ? x.meter : null };
  } catch { return none; }
}
// 권한 방식. Codex는 기록의 턴 설정, Claude는 hook이 알린 값, AGY는 띄울 때 인자(--mode·권한 생략)·설정 값. 알 수 없는 하네스(OmO·Pi·dsh)는 null
function permOf(s, meta) {
  const k = s.kind || 'claude';
  if (k === 'codex') return meta.perm ? meta.perm.v : null;
  if (k === 'claude') return claudePerm((s.rt && s.rt.permissionMode) || s.permissionMode);
  if (k === 'agy') return agyPerm(s);
  return null;
}

const agyUid = (m) => `${m.seq}:${m.at || 0}:${m.text.length}:${m.text.slice(0, 32)}`;
// 되돌아가기 목록에 그대로 보이는 글인가. 명령과 하네스가 넣은 줄은 어떻게 보이는지 모른다
const plainText = (t) => !/^\s*[<!/]/.test(t) && !isSyntheticUserText(t);
export class ReadView {
  constructor(b, { reader = new ReadReader({ max: 24 }) } = {}) { this.b = b; this.reader = reader; }
  handlers() { return { 'session.read': (p) => this.read(p || {}) }; }

  nameOf(id) {
    if (!id) return null;
    const s = this.b.sessions.get(id);
    if (s) return s.label || s.name;
    try { const r = this.b.store.getSession(id); return r ? r.label || r.name : null; } catch { return null; }
  }

  viewWho(s, w) {
    if (w.k === 'entry') return { k: 'entry', name: this.entryName(w.via) };
    if (w.k === 'session') return { k: 'session', name: this.nameOf(w.from || s.parentSessionId) };
    return { k: w.k };
  }
  // 사용자 줄의 글들(보낸 이와 맞춘 전달). 하네스 알림 줄은 null
  partsOf(s, e, m) {
    if (/^\s*<task-notification>/.test(m.text)) return null;
    if (!e.used) e.used = new Map();
    if (!m._parts) {
      // 짧은 글("계속")은 여럿이 똑같이 보낸다. 넣은 지 오래된 전달은, 그때까지 기록을 읽었고 더 가까운 같은 글이 없을 때만 이 줄의 것이다
      const lone = (w) => m.at - w < 60000 || (!!e.msgs.length && (e.complete || (e.msgs[0].at || Infinity) <= w) && !e.msgs.some((x) => x !== m && x.role === 'user' && x.at >= w - 5000 && x.at < m.at && same(x.text, m.text)));
      const rows = this.sentBefore(s, m); m._parts = splitUser(m.text, rows, e.used, m.seq, m.at, m.at ? lone : null);
      // 전달로 확인하지 못한 사람 글인데 다른 세션·판이 같은 글을 보낸 적이 있다: 누가 보냈는지 모르니 고치게 하지 않는다
      m._doubt = m._parts.length === 1 && m._parts[0].who.k === 'human' && !m._parts[0].did && rows.some((d) => d.origin !== 'human' && sameClean(d.text, m.text));
    }
    return m._parts;
  }
  sentBefore(s, m) { return this.b.store.deliveriesBefore(s.sessionId, (m.at || Date.now()) + 5000, 200).map((d) => ({ ...d, text: safeFor(s.kind, d.text) })); }
  // 이 세션에 보냈지만 아직 기록에 없는 글 → [{ id, text, who, at, st, cmd? }]. 창은 이것을 대화 끝에 바로 그리고, 기록에 적히면(메시지의 did) 같은 말풍선으로 잇는다.
  // st는 전달 상태 그대로. 터미널에 친 글은 hook이 알린 글(rt.lastPrompt)로 안다(id 'p…'). 판 알림은 없다. cmd: 기록에 사용자 글로 남지 않는 명령
  // 한 번 기록에서 본 글(s._inRec)은 기록이 바뀌거나(/clear) 그 갈래가 버려져도 다시 뜨지 않는다. 판을 다시 켜면 잊으므로, 들어간 글을 기록에서 못 찾아도 잠깐만(IN_MS) 둔다
  pend(s, e) {
    const rt = s.rt || {}, now = Date.now(), done = s._inRec || (s._inRec = new Set()), mine = (d) => d.origin === 'human' || d.origin === 'entry', live = (d) => ['queued', 'sending', 'sent'].includes(d.status);
    const saw = (id) => { done.add(id); if (done.size > 400) done.delete(done.values().next().value); };
    const all = this.b.store.deliveriesOpen(s.sessionId, now - PEND_BAD_MS).map((d) => ({ ...d, text: safeFor(s.kind, d.text), cmd: CMD.test(d.text) }));
    const taken = (d) => { if (done.has(d.deliveryId)) return true; if (!e || !e.used || !e.used.has(d.deliveryId)) return false; saw(d.deliveryId); return true; };
    const fresh = all.filter(mine).filter((d) => d.status === 'confirmed' && NEW_TALK.test(d.text)).reduce((t, d) => Math.max(t, whenIn(d)), Math.max(rt.clearedAt || 0, rt.sessionEnd && rt.sessionEnd.reason === 'clear' ? rt.sessionEnd.at : 0)); // 마지막으로 새 대화를 연 때(터미널에 친 /clear는 hook이 알린다)
    const first = e && e.complete && e.msgs.length && e.msgs[0].at ? e.msgs[0].at - 3000 : 0; // 이 기록이 시작한 때. 그보다 앞서 들어간 글은 앞 대화의 것
    const held = (d) => !!rt.turn && !rt.turn.endedAt && rt.turn.startedAt < whenIn(d) - 1000 && stateOf(s) === 'working'; // 넣을 때 이미 돌던 턴이 아직 돈다
    // 턴에 끼워 넣은 글은 하네스가 쥐고 있다가 늦게 적는다. 기록 파일이 아직 없으면 이것이 유일한 자취다
    const keep = (d) => (d.status !== 'confirmed' ? mine(d) && now - d.updatedAt < PEND_BAD_MS : !NEW_TALK.test(d.text) && whenIn(d) > fresh && whenIn(d) >= first && (held(d) || now - (d.confirmedAt || d.updatedAt) < (d.cmd || !e || /typed/.test(d.reason || '') ? PEND_IN_MS : IN_MS)));
    let rows = all.filter((d) => !taken(d) && (live(d) || keep(d)));
    let typed = this.typed(s, all, now); if (typed && (done.has(typed.id) || typed.at < Math.max(first, fresh))) typed = null;
    if (!rows.length && !typed) return [];
    // 그 글이 이미 적혔는지: 넣은 때부터의 사용자 줄을 모두 맞춰 본다. 거슬러 읽는 것은 기록마다 한 번(e.pendFrom)
    const parts = [], went = rows.filter((d) => d.status !== 'queued' && d.status !== 'cancelled');
    if (e && (went.length || typed)) {
      const from = Math.min(...went.map((d) => d.createdAt), typed ? typed.at : Infinity) - 5000;
      if (from < (e.pendFrom ?? Infinity)) { const stop = e.end - SPAN_MAX; this.reader.until(e, (msgs) => e.from <= stop || msgs.some((m) => m.at && m.at < from)); e.pendFrom = from; }
      for (const m of e.msgs) if (m.role === 'user' && m.at && m.at >= from) (this.partsOf(s, e, m) || []).forEach((x, i) => parts.push({ x, at: m.at, key: `${m.seq}:${i}` }));
      const bind = (id, p) => { p.x.did = id; e.used.set(id, p.key); saw(id); };
      // 되돌려 버려진 갈래에 적힌 글도 이미 들어갔던 글이다(판을 다시 켜면 s._inRec이 비어 있다)
      for (const d of went) if ((e.lost || []).some((m) => m.at && m.at >= (whenStart(d) ?? 0) - 3000 && (sameClean(d.text, m.text) || (packPieces(m.text) || []).some((x) => sameClean(d.text, x))))) saw(d.deliveryId);
      const left = () => went.filter((d) => !taken(d)).reverse(), open = (d) => (p) => !p.x.did && p.at >= (whenStart(d) ?? 0) - 3000;
      for (const d of left()) {
        const bang = /^\s*!/.test(d.text) ? squash(d.text.replace(/^\s*!/, '')) : null;
        const p = parts.filter(open(d)).find((y) => {
          const rt = y.x.text, rc = stripLeadDecrpm(rt);
          if (bang != null) return (/^! /.test(rt) && squash(rt.slice(2)) === bang) || (rc !== rt && /^! /.test(rc) && squash(rc.slice(2)) === bang);
          return sameClean(d.text, rt);
        });
        if (p) bind(d.deliveryId, p);
      }
      if (typed) { const p = parts.find((y) => y.at >= typed.at - 3000 && sameClean(typed.text, y.x.text)); if (p) { if (!p.x.did) bind(typed.id, p); saw(typed.id); typed = null; } }
      // 하네스가 글을 고쳐 적은 것(그림 경로 → [Image #1]). 다른 전달과 꼭 같은 줄은 그 전달의 것이다
      for (const d of left()) { const p = parts.filter(open(d)).find((y) => y.x.who.k === 'human' && alikeClean(d.text, y.x.text) && !all.some((z) => z !== d && sameClean(z.text, y.x.text))); if (p) bind(d.deliveryId, p); }
      // 연속 스티어링 등 여러 전달이 하네스에 의해 하나의 user 줄('\n' 합침)로 기록된 경우: 1:1 매칭되지 않은 합쳐진 줄에 줄 경계 단위로 포함되면 기록에 들어간 것으로 치운다
      for (const d of left()) {
        const dt = promptTask(d.text);
        if (parts.filter(open(d)).some((y) => mergedIn(d.text, y.x.text) || (dt && dt !== d.text && mergedIn(dt, y.x.text)))) saw(d.deliveryId);
      }
      rows = rows.filter((d) => !taken(d));
    }
    // 못 들어간 글과 명령은 사람의 다음 글이 들어갈 때까지만
    if (e) e.lastHuman = Math.max(e.lastHuman || 0, ...parts.filter((p) => p.x.who.k === 'human' || p.x.who.k === 'entry').map((p) => p.at));
    const next = Math.max((e && e.lastHuman) || 0, ...all.filter((d) => mine(d) && d.status === 'confirmed').map((d) => whenIn(d)));
    const out = rows.filter((d) => live(d) || (d.status === 'confirmed' && !d.cmd) || next <= (d.status === 'confirmed' ? whenIn(d) : d.updatedAt) + 1);
    const rank = (d) => (d.status === 'queued' ? [1, d.seq] : [0, whenIn(d) || d.createdAt]);
    out.sort((a, b) => { const x = rank(a), y = rank(b); return x[0] - y[0] || x[1] - y[1]; });
    const list = out.slice(-PEND_MAX).map((d) => { const who = ofOrigin(d); return { id: d.deliveryId, text: clip(who.k === 'session' ? promptTask(d.text) || d.text : d.text, TEXT_MAX), who: this.viewWho(s, who), at: whenIn(d) || d.createdAt, st: d.status, ...(d.cmd ? { cmd: true } : {}) }; });
    if (typed) list.unshift({ id: typed.id, text: clip(promptTask(typed.text) || typed.text, TEXT_MAX), who: this.viewWho(s, startsAsBoardNotice(typed.text) ? { k: 'session', from: null } : { k: 'human' }), at: typed.at, st: 'confirmed' });
    return list;
  }
  // 전달을 거치지 않고 들어간 마지막 글(터미널에 친 글, 띄울 때 준 첫 지시) → { id, text, at } | null
  typed(s, rows, now) {
    const rt = s.rt || {}, at = rt.lastPromptAt, text = rt.lastPrompt;
    if (!at || typeof text !== 'string' || !text.trim() || now - at > (stateOf(s) === 'working' ? PEND_IN_MS : IN_MS)) return null;
    if (CMD.test(text) || packPieces(text) || promptTask(text) === null || isSyntheticUserText(text)) return null;
    if (rows.some((d) => d.status !== 'queued' && (sameClean(d.text, text) || alikeClean(d.text, text)) && Math.abs(at - (d.confirmedAt || whenIn(d))) < 2 * IN_MS)) return null;
    return { id: 'p' + at, text: unwrapPasted(text), at };
  }

  // 메시지에 who·sent를 붙인다. 한 번 정한 것은 메시지에 담아 둔다(전달 기록은 바뀌지 않는다). 이름은 바뀔 수 있어 줄 때마다 찾는다
  dress(s, e, list) {
    const st = this.b.store;
    const out = [];
    if (!e.used) e.used = new Map();
    let uses = null; // 도구 호출 ID → 호출
    const useOf = (id) => { if (!uses) uses = new Map(e.msgs.filter((x) => x.role === 'tool_use').map((x) => [x.toolUseId, x])); return uses.get(id); };
    for (const m of list) {
      if (m.role === 'user') {
        const parts = this.partsOf(s, e, m); if (!parts) { out.push(m); continue; }
        parts.forEach((x, i) => out.push({ seq: m.seq, ...(i ? { i } : {}), at: m.at, role: 'user', text: x.text, who: this.viewWho(s, x.who), ...(x.did ? { did: x.did } : {}) }));
        continue;
      }
      if (m.role === 'tool_use' && m.sends) {
        const { sends, only, ...x } = m;
        out.push(x);
        continue;
      }
      if (m.role === 'tool_result') {
        const use = useOf(m.toolUseId), { _sent, ran, ...x } = m;
        if (use && use.sends && use.at && !m._sent) {
          // REPL 안에서 돈 명령은 REPL이 끝날 때 한꺼번에 적힌다: 시각은 그 REPL이 시작한 때부터 본다. 여럿이면 명령에 든 글로 가른다
          const from = /^repl_/.test(m.toolUseId || '') ? replBefore(e.msgs, use) : use.at;
          const all = st.deliveriesFrom(s.sessionId, from - 1000, (m.at || use.at) + 1000).filter((d) => !e.used.has(d.deliveryId) || e.used.get(d.deliveryId) === m.seq);
          const cmd = squash(use.sends), own = all.filter((d) => cmd.includes(squash(promptTask(d.text) || d.text)));
          m._sent = own.length ? own : all;
          if (m._sent.length) e.out = [...(e.out || []), ...m._sent.map((d) => d.deliveryId)].slice(-20);
          for (const d of m._sent) e.used.set(d.deliveryId, m.seq);
        }
        if (m._sent && m._sent.length) { x.sent = m._sent.map((d) => ({ id: d.deliveryId, to: this.nameOf(d.sessionId), text: clip(promptTask(d.text) || d.text, TEXT_MAX) })); if (use && use.only) x.only = true; }
        if (use && NO_TEXT.test(use.tool) && !m.isError) delete x.text; // 파일 내용·바뀐 글
        out.push(x);
        continue;
      }
      out.push(m);
    }
    return out;
  }
  // 고쳐 다시 보낼 수 있는 메시지(take-back.mjs, 창의 연필): 대화의 마지막 사용자 글이 사람이 보낸 글 하나일 때만 → { seq, uuid, text } | null.
  // 뒤에 다른 글(세션·판·도는 턴에 끼어든 글·슬래시 명령)이나 압축이 있거나, 묶음의 일부이거나, 그림이 들었으면 없다
  mine(s, e) {
    if (e.k === 'agy') {
      const m = e.msgs.findLast((x) => x.role === 'user'); if (!m) return null;
      if (e.msgs.filter((x) => x.seq === m.seq && x.role === 'user').length !== 1 || !this.humanOnlyAgy(m, () => this.dress(s, e, [m]))) return null;
      return { seq: m.seq, uuid: agyUid(m), text: m.text };
    }
    if (e.k !== 'claude' || !e.br || !e.br.settled()) return null;
    const m = e.msgs.findLast((x) => x.role === 'user'); if (!m) return null;
    const at = e.br.nodes.findLastIndex((x) => x.s === m.seq), n = e.br.nodes[at];
    if (e.br.nodes.slice(at + 1).some((x) => x.pr || x.cut) || e.msgs.filter((x) => x.seq === m.seq).length !== 1 || !this.humanOnly(m, n, () => this.dress(s, e, [m]))) return null;
    return { seq: m.seq, uuid: n.u, text: m.text };
  }
  // 사람이 보낸 글 하나이고 그대로 고쳐 보낼 수 있는가(그 뒤에 무엇이 있는지는 보지 않는다). n: 갈래의 줄, dressed: 꾸민 글들
  humanOnly(m, n, dressed) {
    if (!n || !n.pr || n.pic || !m.text.trim() || m.text.length > TEXT_MAX || /^\s*[!/]/.test(m.text) || isSyntheticUserText(m.text) || /^\s*<task-notification>/.test(m.text)) return false;
    const d = dressed(); return d.length === 1 && !!d[0].who && d[0].who.k === 'human' && d[0].text === m.text && !m._doubt;
  }
  humanOnlyAgy(m, dressed) {
    if (!m || !m.text.trim() || m.text.length > TEXT_MAX || /^\s*[!/]/.test(m.text) || isSyntheticUserText(m.text) || /^\s*<task-notification>/.test(m.text)) return false;
    const d = dressed(); return d.length === 1 && !!d[0].who && d[0].who.k === 'human' && d[0].text === m.text && !m._doubt;
  }
  // 앞 메시지도 고칠 수 있게 표시한다(ed). 고치면 그 뒤의 대화가 함께 빠지므로 창이 먼저 묻는다(session.editCheck)
  mark(s, e, out) {
    if (e.k === 'agy') {
      if (!out.some((x) => x.role === 'user') || !canTake(s)) return out;
      const parts = new Map(); for (const x of out) if (x.role === 'user') parts.set(x.seq, [...(parts.get(x.seq) || []), x]);
      const raw = new Map(e.msgs.filter((m) => parts.has(m.seq) && m.role === 'user').map((m) => [m.seq, m]));
      return out.map((x) => (x.role === 'user' && raw.has(x.seq) && this.humanOnlyAgy(raw.get(x.seq), () => parts.get(x.seq)) ? { ...x, ed: true } : x));
    }
    if (e.k !== 'claude' || !e.br || !out.some((x) => x.role === 'user') || !canTake(s) || !e.br.settled()) return out;
    const nodes = new Map(e.br.nodes.map((n) => [n.s, n])), parts = new Map(); for (const x of out) if (x.role === 'user') parts.set(x.seq, [...(parts.get(x.seq) || []), x]);
    const raw = new Map(e.msgs.filter((m) => parts.has(m.seq) && m.role === 'user').map((m) => [m.seq, m]));
    return out.map((x) => (x.role === 'user' && raw.has(x.seq) && this.humanOnly(raw.get(x.seq), nodes.get(x.seq), () => parts.get(x.seq)) ? { ...x, ed: true } : x));
  }
  // 고치려는 앞 메시지 → { seq, uuid, text, last, n, sessions, boards } | null. n: 그 뒤에 있어 함께 빠지는 글의 수(명령 줄은 빼고, 도는 턴에 끼어든 글도 센다), last: 그 가운데 마지막 자리
  older(s, e, seq) {
    if (e.k === 'agy') {
      const m = e.msgs.find((x) => x.seq === seq && x.role === 'user');
      if (!m || e.msgs.filter((x) => x.seq === seq && x.role === 'user').length !== 1 || !this.humanOnlyAgy(m, () => this.dress(s, e, [m]))) return null;
      const after = this.dress(s, e, e.msgs.filter((x) => x.role === 'user' && x.seq > seq && !isSyntheticUserText(x.text) && !/^\s*<task-notification>/.test(x.text))), of = (k) => after.filter((x) => x.who && x.who.k === k).length;
      return { seq, uuid: agyUid(m), text: m.text, last: after.length ? after[after.length - 1].seq : seq, n: after.length, sessions: of('session'), boards: of('board') };
    }
    if (!e.br) return null;
    const m = e.msgs.find((x) => x.seq === seq && x.role === 'user'), n = e.br.nodes.find((x) => x.s === seq);
    if (!m || e.msgs.filter((x) => x.seq === seq).length !== 1 || e.br.has(seq) || !e.br.settled() || !this.humanOnly(m, n, () => this.dress(s, e, [m]))) return null;
    const after = this.dress(s, e, e.msgs.filter((x) => x.role === 'user' && x.seq > seq && !isSyntheticUserText(x.text) && !/^\s*<task-notification>/.test(x.text))), of = (k) => after.filter((x) => x.who && x.who.k === k).length;
    return { seq, uuid: n.u, text: m.text, last: after.length ? after[after.length - 1].seq : seq, n: after.length, sessions: of('session'), boards: of('board') };
  }
  // 고쳐 다시 보내기가 키를 누르기 전마다 기록의 끝을 다시 읽는다 → { rec, file, mine, older(seq를 주면), tip: 대화의 끝 지시 { seq, text(그대로 보이는 글이 아니면 null) }, from, br, back } | null
  async tail(s, seq = null) {
    const r = sourceOf(this.b, s); if (!r.src || (r.src.k !== 'claude' && r.src.k !== 'agy')) return null;
    const e = this.reader.entry(r.src); if (!(await this.reader.sync(e)).exists) return null;
    if (e.k === 'agy') {
      const lm = e.msgs.findLast((x) => x.role === 'user') || null;
      return { kind: 'agy', older: seq != null ? this.older(s, e, seq) : null, tip: lm ? { seq: lm.seq, text: plainText(lm.text) ? lm.text : null } : null, rec: path.basename(r.src.f, '.jsonl'), file: r.src.f, mine: this.mine(s, e), br: null, msgs: e.msgs, back: (sq) => this.backAgy(e, sq) };
    }
    const stop = e.end - SPAN_MAX; this.reader.until(e, (msgs) => e.from <= stop || msgs.some((x) => x.role === 'user'));
    if (seq != null) { const far = e.end - SPAN_MAX * 8; this.reader.until(e, () => e.from <= far || e.from <= seq); }
    const last = e.br ? e.br.nodes.findLast((n) => n.pr && !e.br.has(n.s)) : null, lm = last && e.msgs.find((x) => x.seq === last.s && x.role === 'user');
    return { kind: 'claude', older: seq != null ? this.older(s, e, seq) : null, tip: last ? { seq: last.s, text: lm && plainText(lm.text) ? lm.text : null } : null, rec: path.basename(r.src.f, '.jsonl'), file: r.src.f, mine: this.mine(s, e), br: e.br || null, back: (sq, near) => this.back(e, sq, near) };
  }
  backAgy(e, seq) {
    const plain = (x) => x.role === 'user' && plainText(x.text);
    const texts = []; let at = -1;
    for (const m of [...e.msgs].reverse()) {
      if (m.role !== 'user') continue;
      if (m.seq !== seq && !plain(m)) { texts.push(null); continue; }
      if (m.seq === seq) at = texts.length;
      texts.push(m.text);
    }
    return { texts, end: 'start', at };
  }
  // AGY /rewind 직후 캐시를 비워 다음 읽기가 SQLite 전체를 깨끗이 다시 읽도록 한다
  invalidateAgy(s, seq = 0) {
    const r = sourceOf(this.b, s); if (!r.src || r.src.k !== 'agy') return;
    const e = this.reader.entry(r.src);
    const cut = Math.max(0, Number(seq) || 0);
    const now = Date.now();
    e.fresh = true; e.sig = '';
    e.rewoundFrom = e.rewoundAt && now - e.rewoundAt < AGY_REWIND_TTL_MS ? Math.min(e.rewoundFrom ?? Infinity, cut) : cut;
    e.rewoundAt = now;
    if (e.used) e.used = new Map();
    if (e.done) e.done = new WeakSet();
  }
  // 대화의 끝부터 거꾸로 읽은 데까지의 글. 그 글은 at번째이고, 적어도 그 앞의 다른 글 하나까지는 읽는다 → rewindFind(rewind-screen.mjs)의 { texts, end, at }
  back(e, seq, near) {
    const plain = (x) => x.role === 'user' && plainText(x.text);
    const stop = e.end - SPAN_MAX * 8, some = e.end - SPAN_MAX; this.reader.until(e, (msgs) => e.from <= stop || (e.from <= some && msgs.some((x) => x.seq < seq && plain(x) && !near(x.text)))); // 같은 글이 되풀이되는 대화에서 짝을 하나로 정하려면 앞이 더 있어야 한다
    if (!e.br) return { texts: [], end: e.complete ? 'start' : 'open', at: -1 };
    const texts = [], of = new Map(e.msgs.filter((x) => x.role === 'user').map((x) => [x.seq, x])); let at = -1;
    for (const n of [...e.br.nodes].reverse()) {
      if (e.br.has(n.s) || !(n.pr || n.cut)) continue;
      const m = n.pr && of.get(n.s);
      if (!m || (n.s !== seq && !plain(m))) { texts.push(n.cut ? CUT : null); continue; }
      if (n.s === seq) at = texts.length;
      texts.push(m.text);
    }
    return { texts, end: e.complete ? 'start' : 'open', at };
  }
  entryName(via) {
    const es = this.b.entryServer && this.b.entryServer.entries;
    try { const x = es && typeof es.get === 'function' ? es.get(via) : null; return (x && x.name) || null; } catch { return null; }
  }

  async read(p) {
    const b = this.b;
    const s = b.resolve(p.session ?? p.sessionId);
    const r = sourceOf(b, s);
    const turn = (s.rt && s.rt.turn) || null;
    if (!r.src) return { ok: false, why: r.why, turn, info: this.info(s, null), pend: this.pend(s, null) };
    const e = this.reader.entry(r.src);
    let ok;
    try { ok = await this.reader.sync(e); } catch (err) { if (b.log) b.log('read view error', err && err.message); return { ok: false, why: 'unreadable', turn }; }
    if (!ok.exists) return { ok: false, why: 'no_record', turn, info: this.info(s, null), pend: this.pend(s, null) };
    this.reader.trim(e);
    const rec = r.src.k === 'dsh' ? path.basename(path.dirname(r.src.f)) : path.basename(r.src.f, '.jsonl'); // dsh의 파일 이름은 대화마다 같다
    const n = Math.min(Math.max(1, Math.floor(numOr(p.blocks, BLOCKS_DEFAULT))), BLOCKS_MAX);
    const R = this.reader;
    const cont = p.rec === rec; // 같은 기록을 이어 읽는다
    const last = () => Math.max(e.top ?? -1, e.msgs.length ? e.msgs[e.msgs.length - 1].seq : -1); // 버려진 갈래의 줄도 센다: 창이 이미 받은 자리다
    const wide = (end) => { const stop = end - SPAN_MAX; return () => e.from <= stop; };
    if (cont && p.beforeSeq != null) {
      const before = numOr(p.beforeSeq, 0);
      const idx = (msgs) => { const i = msgs.findIndex((m) => m.seq >= before); return i < 0 ? msgs.length : i; };
      const far = wide(before);
      R.until(e, (msgs) => far() || blocksBack(msgs, idx(msgs), n) >= 0);
      const end = idx(e.msgs);
      const st = Math.max(0, blocksBack(e.msgs, end, n));
      const list = e.msgs.slice(st, end);
      return { ok: true, rec, messages: this.mark(s, e, this.dress(s, e, list)), out: this.outOf(e), firstSeq: list.length ? list[0].seq : before, more: st > 0 || !e.complete };
    }
    const after = cont && p.afterSeq != null ? numOr(p.afterSeq, -1) : null;
    // 판을 다시 켰거나 담아 둔 것을 버려 그 자리까지 읽지 않았으면 거슬러 읽는다. 너무 멀면 처음부터(reset)
    if (after != null && e.from > after) { const far = wide(e.end); R.until(e, () => far() || e.from <= after); }
    if (wroteAfter(s.rt, e.msgs) && b.broadcastSession) b.broadcastSession(s, { cause: 'compact' });
    const steps = this.steps(e), now = e.k === 'claude' ? runningOf(s.rt, e.msgs) : null;
    const st0 = statusOf(b, s), more = { steps, turn, now, fail: e.meta && e.meta.fail && e.meta.fail.v ? clip(e.meta.fail.v, 400) : null, info: this.info(s, e, st0.meter), line: st0.line, subs: this.subs(s, rec), bgEnded: endedIn(e.msgs, s.rt && s.rt.bg && s.rt.bg.tasks), pend: this.pend(s, e) }, edit = () => (canTake(s) ? (this.mine(s, e) || { seq: null }).seq : null); // 고칠 수 있는 메시지는 기록을 채운 뒤에 본다
    if (after != null && after <= last() && (e.from <= after || e.complete)) {
      // AGY는 끝 몇 단계를 쓰는 중에 채운다: 끝의 단계들을 다시 주고, 창은 from부터 바꿔 끼운다. 되돌아가기 직후에는 잘린 자리부터 덮어쓴다(창의 첫 자리보다 앞이면 reset으로 내려 firstSeq·more를 맞춘다)
      let rew = null;
      if (e.k === 'agy' && e.rewoundAt) {
        if (Date.now() - e.rewoundAt < AGY_REWIND_TTL_MS) rew = e.rewoundFrom;
        else { e.rewoundAt = null; e.rewoundFrom = null; }
      }
      const winStart = e.k === 'agy' && rew != null ? Math.max(0, blocksBack(e.msgs, e.msgs.length, n)) : 0;
      const rewIdx = e.k === 'agy' && rew != null ? e.msgs.findIndex((m) => m.seq >= rew) : -1;
      if (!(e.k === 'agy' && rew != null && rewIdx >= 0 && rewIdx < winStart)) {
        const from = e.k === 'agy' ? Math.max(0, Math.min(Math.min(after, last()) - 3, rew ?? Infinity)) : null;
        const list = from != null ? e.msgs.filter((m) => m.seq >= from) : after === last() ? [] : e.msgs.filter((m) => m.seq > after);
        const gone = e.br ? e.br.gone.filter((x) => x[1] > after) : [];
        return { ok: true, rec, messages: this.mark(s, e, this.dress(s, e, list)), out: this.outOf(e), lastSeq: last(), ...(from != null ? { from } : {}), ...(gone.length ? { gone } : {}), ...more, edit: edit() };
      }
    }
    const far = wide(e.end);
    R.until(e, (msgs) => far() || blocksBack(msgs, msgs.length, n) >= 0);
    const st = Math.max(0, blocksBack(e.msgs, e.msgs.length, n));
    const list = e.msgs.slice(st);
    return { ok: true, rec, ...(p.rec != null ? { reset: true } : {}), messages: this.mark(s, e, this.dress(s, e, list)), out: this.outOf(e), firstSeq: list.length ? list[0].seq : null, lastSeq: last(), ...more, edit: edit(), more: st > 0 || !e.complete };
  }

  subs(s, rec = '') {
    const talk = (s.rt && s.rt.transcriptPath) || rec || (s._readPick && s._readPick.id) || (s.harnessPlan && s.harnessPlan.harnessSessionId) || ''; // 대화가 바뀌면 앞 묶음을 잇지 않는다
    if (!talk) s._subMem = null; // /new 전 AGY처럼 대화 열쇠를 아직 모를 때는 빈 열쇠로 묶음을 이어 두지 않는다
    else if (!s._subMem || s._subMem.talk !== talk) s._subMem = { talk, items: [] };
    try { return subsView(this.b.progress ? this.b.progress.view(s) : null, s.rt && s.rt.turn, { mem: s._subMem, ended: !!(s.rt && s.rt.exit) }); } catch (e) { if (this.b.log) this.b.log('read view subs error', e && e.message); return null; }
  }
  // 보낸 글이 받는 쪽에 들어갔는지(바뀌므로 읽을 때마다)
  outOf(e) {
    const o = {};
    for (const id of e.out || []) { const d = this.b.store.getDelivery(id); if (d) o[id] = d.status; }
    return o;
  }
  // 대화 맨 위와 아래 줄이 보이는 세션 정보. 모르는 칸은 null
  info(s, e, meter = null) {
    const kind = s.kind || 'claude', m = (e && e.meta) || {}, val = (k) => (m[k] ? m[k].v : null);
    let plan = null; try { const u = !isSdk(s) && this.b.usage ? this.b.usage.get().providers[kind] : null; plan = (u && u.plan) || null; } catch { plan = null; }
    const mt = meter || {}, used = mt.used || val('used'), size = mt.size || val('size'), g = s.git && s.git.isRepo ? s.git : null;
    const cost = mt.cost != null ? mt.cost : e && (kind === 'omo' || kind === 'pi') ? costOf(e) : null;
    return { version: val('version') || (e ? headVersion(e, kind) : null), plan, ctx: used ? { used, size: size || null, pct: mt.pct != null ? mt.pct : size ? (used / size) * 100 : null } : null, cost, perm: permOf(s, m),
      cwd: (s.rt && s.rt.cwd) || s.cwd || null, git: g ? { branch: g.branch || null, worktree: !!g.isWorktree, changed: g.changedFiles || 0 } : null };
  }

  // 할 일 단계. 목록을 만든 줄이 읽은 앞끝보다 앞이면 상한까지 거슬러 읽는다(기록마다 한 번)
  steps(e) {
    let v = stepsOf(e.msgs);
    if (v.orphan && !e.stepsTried) {
      e.stepsTried = true;
      const stop = e.end - SPAN_MAX;
      this.reader.until(e, (msgs) => e.from <= stop || !stepsOf(msgs).orphan);
      v = stepsOf(e.msgs);
    }
    return v.steps;
  }
}
