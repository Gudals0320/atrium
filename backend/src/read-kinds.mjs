// 읽기 화면(read-view.mjs)이 읽는 하네스별 대화 기록. Claude Code·Codex·AGY의 줄 읽기는 convo-read.mjs 것을 그대로 쓰고, 여기에는 OmO·pi·dsh의 줄 읽기와
// 도구 이름·입력을 한 꼴로 맞추는 것(normTool), 세션 정보(하네스 버전, 맥락 크기)를 둔다. 모두 읽기만 한다.
// - 기록에 없는 것은 지어내지 않는다: Codex 기록은 명령이 실패했는지를 확실히 적지 않아 실패 표시가 없다(AGY는 단계 상태 6·7과 오류 칸 31로 실패를 안다). 버전이 없는 기록(AGY·dsh)은 버전 칸이 없다.
// - 파일 내용·바뀐 글은 넘기지 않는다(입력은 요점 칸만, 도구 결과 글은 SDK 세션만)
import fs from 'node:fs';
import zlib from 'node:zlib';
import { clip, unwrapPasted } from './text.mjs';
import { omoSkillOf } from './omo-record.mjs';

export const READ_KINDS = ['claude', 'codex', 'agy', 'omo', 'pi', 'dsh'];
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v) => (typeof v === 'string' ? v : '');
const num = (v) => typeof v === 'number' && Number.isFinite(v);

// ---------- 도구 이름과 입력 맞추기 ----------
const NAMES = {
  Read: ['read', 'read_file', 'view_file', 'read_image', 'view_image'],
  Write: ['write', 'write_file', 'write_to_file'],
  Edit: ['edit', 'edit_file', 'replace_file_content', 'multi_replace_file_content', 'apply_patch'],
  Bash: ['bash', 'pwsh', 'shell', 'exec', 'exec_command', 'run_command', 'local_shell', 'eval'],
  Grep: ['grep', 'grep_search', 'glob', 'find', 'ls', 'list_dir', 'tool_search'],
  WebSearch: ['web_search', 'search_web'], WebFetch: ['webfetch', 'web_fetch', 'read_url_content'],
  Agent: ['task', 'subagent', 'invoke_subagent', 'spawn_agent'],
  TodoWrite: ['todo', 'update_steps', 'update_plan', 'create_goal', 'update_goal'],
  Poll: ['wait_agent', 'wait', 'job_output', 'bash_output', 'task_output', 'list_agents', 'list_subagent_models'],
};
const CANON = new Map(Object.entries(NAMES).flatMap(([k, l]) => l.map((n) => [n, k])));
export const canonTool = (name) => CANON.get(String(name || '')) || String(name || 'tool');
const pick = (i, keys) => { for (const k of keys) if (typeof i[k] === 'string' && i[k].trim()) return i[k]; return ''; };
const PATCH_FILE = /^\*\*\* (?:Update|Add|Delete) File: (.+)$/gm;
// Codex의 exec는 자바스크립트 안에서 도구를 부른다(tools.exec_command({cmd:"…"}), tools.apply_patch("…")): 따옴표 안의 글을 풀어 본다
const unquote = (q) => { const s = q.slice(1, -1); try { return JSON.parse('"' + s.replace(/\\([`'$])/g, '$1').replace(/(^|[^\\])"/g, '$1\\"').replace(/\n/g, '\\n').replace(/\r/g, '') + '"'); } catch { return s; } };
const CMD = /\bcmd\s*:\s*("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)/g;
export const scriptCommands = (js) => [...String(js || '').matchAll(CMD)].map((m) => unquote(m[1]));
export const patchFiles = (text) => {
  const s = String(text || ''), of = (x) => [...new Set([...x.matchAll(PATCH_FILE)].map((m) => m[1].trim()))];
  const l = of(s);
  return l.length || !s.includes('*** ') ? l : of(s.replace(/\\r?\\?n/g, '\n').replace(/\\\\/g, '\\'));
};
const STEP = (v) => (/complete|done|finish/i.test(v) ? 'completed' : /progress|active|running|current/i.test(v) ? 'in_progress' : 'pending');

// 다른 하네스의 호출 { tool, input } → { tool, input }(Claude Code의 도구 이름과 칸 이름). 요점 칸만 남긴다
export function normTool(name, raw) {
  const i = isObj(raw) ? raw : typeof raw === 'string' ? { input: raw } : {};
  let tool = canonTool(name);
  const input = {};
  const text = str(i.input) || str(i.patch) || str(i.command) || (Array.isArray(i.cmd) ? i.cmd.join(' ') : str(i.cmd));
  const patched = tool === 'Edit' || tool === 'Bash' ? patchFiles(text) : [];
  if (patched.length) { tool = 'Edit'; input.file_path = patched[0]; if (patched.length > 1) input.files = patched.slice(0, 50); return { tool, input }; }
  if (tool === 'Read' || tool === 'Write' || tool === 'Edit') input.file_path = clip(pick(i, ['file_path', 'path', 'Path', 'AbsolutePath', 'TargetFile', 'filePath']), 300);
  else if (tool === 'Bash') {
    const cmds = name === 'exec' ? scriptCommands(text) : [];
    input.command = clip(cmds.length ? cmds.join('\n') : pick(i, ['command', 'CommandLine', 'code', 'script']) || text, 300);
    const d = pick(i, ['description', 'toolSummary', 'summary']); if (d) input.description = clip(d, 300);
  } else if (tool === 'Grep') input.pattern = clip(pick(i, ['pattern', 'Query', 'query', 'path', 'Path', 'DirectoryPath']), 300);
  else if (tool === 'WebSearch') input.query = clip(pick(i, ['query']) || (Array.isArray(i.queries) ? i.queries.filter((x) => typeof x === 'string').join(', ') : ''), 300);
  else if (tool === 'WebFetch') input.url = clip(pick(i, ['url', 'Url']), 300);
  else if (tool === 'Agent') { const d = pick(i, ['description', 'task_summary', 'name', 'Role', 'TypeName']); if (d) input.description = clip(d, 300); }
  else if (tool === 'TodoWrite') { const l = [i.plan, i.steps, i.todos].find(Array.isArray); if (l) input.todos = l.filter(isObj).map((x) => ({ status: STEP(str(x.status) || str(x.state)) })); }
  return { tool, input };
}
export const rawOf = (raw) => (isObj(raw) ? pick(raw, ['command', 'CommandLine', 'code', 'cmd', 'input']) || (Array.isArray(raw.cmd) ? raw.cmd.join(' ') : '') : str(raw));

// ---------- OmO·pi(세션 JSONL) ----------
const textsOf = (c) => (typeof c === 'string' ? c : Array.isArray(c) ? c.filter((x) => isObj(x) && x.type === 'text').map((x) => str(x.text)).join('\n') : '');
export function piMessagesOf(o, seq) {
  if (!isObj(o)) return [];
  const at = o.timestamp ? Date.parse(o.timestamp) : null;
  // OmO 할 일 단계 표시(하네스가 적는 상태 줄)
  if (o.type === 'custom' && o.customType === 'senpi.todo-state' && isObj(o.data) && Array.isArray(o.data.phases)) {
    const todos = o.data.phases.flatMap((p) => (isObj(p) && Array.isArray(p.tasks) ? p.tasks : [])).filter(isObj).map((x) => ({ status: STEP(str(x.status)) }));
    return [{ seq, at, role: 'steps', todos }];
  }
  if (o.type !== 'message' || !isObj(o.message)) return [];
  const m = o.message;
  if (m.role === 'user') {
    const full = unwrapPasted(textsOf(m.content)), sk = omoSkillOf(full);
    const text = sk ? `/${sk.names.join(' /')}${sk.args ? ' ' + sk.args : ''}` : full; // 펼쳐 적은 스킬 본문은 보이지 않는다
    return text.trim() ? [{ seq, at, role: 'user', text }] : [];
  }
  if (m.role === 'toolResult') return [{ seq, at, role: 'tool_result', toolUseId: m.toolCallId || null, isError: !!m.isError }];
  if (m.role !== 'assistant') return [];
  const out = [];
  for (const c of Array.isArray(m.content) ? m.content : []) {
    if (!isObj(c)) continue;
    if (c.type === 'text' && str(c.text).trim()) out.push({ seq, at, role: 'assistant', text: c.text });
    else if (c.type === 'toolCall') out.push({ seq, at, role: 'tool_use', tool: c.name || 'tool', toolUseId: c.id || null, input: c.arguments });
  }
  return out;
}

// ---------- dsh(session.vN.jsonl[.zstd]) ----------
export function dshMessagesOf(o) {
  if (!isObj(o) || !isObj(o.data)) return [];
  const d = o.data, at = num(o.time) ? o.time : null, seq = num(o.seq) ? o.seq : -1;
  if (o.type === 'user/message') return isObj(d.source) && d.source.kind !== 'user' ? [] : ((t) => (t.trim() ? [{ seq, at, role: 'user', text: t }] : []))(unwrapPasted(textsOf(d.content)));
  if (o.type === 'assistant/message') { const t = textsOf(isObj(d.message) ? d.message.content : null); return t.trim() ? [{ seq, at, role: 'assistant', text: t }] : []; }
  if (o.type === 'tool/call') { let a = d.arguments; if (typeof a === 'string') { try { a = JSON.parse(a); } catch { a = { input: a }; } } return [{ seq, at, role: 'tool_use', tool: d.name || 'tool', toolUseId: d.callId || null, input: a }]; }
  if (o.type === 'tool/result') { const m = isObj(d.message) ? d.message : {}; return [{ seq, at, role: 'tool_result', toolUseId: m.toolCallId || (isObj(m.source) && m.source.callId) || null, isError: !!m.isError }]; }
  return [];
}
const MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd]);
// buf(프레임 머리에서 시작) → { text, used }. 쓰는 중이라 온전히 풀리지 않은 끝 프레임은 남겨 두고 다음에 읽는다
export function framesOf(buf) {
  if (!buf.length) return { text: '', used: 0 };
  if (!buf.subarray(0, 4).equals(MAGIC)) { const i = buf.lastIndexOf(10); return { text: buf.subarray(0, i + 1).toString('utf8'), used: i + 1 }; } // 압축을 끈 기록
  if (typeof zlib.zstdDecompressSync !== 'function') return { text: '', used: 0 };
  const pos = []; for (let i = buf.indexOf(MAGIC); i >= 0; i = buf.indexOf(MAGIC, i + 4)) pos.push(i); pos.push(buf.length);
  let text = '', from = 0;
  for (let k = 1; k < pos.length; k++) {
    try {
      const t = zlib.zstdDecompressSync(buf.subarray(from, pos[k])).toString('utf8');
      if (k === pos.length - 1 && !t.endsWith('\n')) break; // 찢긴 프레임은 앞부분만 풀릴 수 있다
      text += t; from = pos[k];
    } catch { /* 머리 바이트가 자료 안에 있었다: 다음 머리까지 붙여 본다 */ }
  }
  return { text, used: from };
}
const DSH_LINES = /"type":"(?:user\/message|assistant\/message|tool\/call|tool\/result|request\/context|model\/selection)"/;
// 담아 둔 항목 e에 새로 쓰인 프레임만 더한다
export function syncDsh(e, size) {
  if (e.fresh || size < e.end) Object.assign(e, { msgs: [], end: 0, from: 0, fresh: false });
  e.complete = true;
  if (size <= e.end) return;
  const fd = fs.openSync(e.f, 'r');
  let buf; try { buf = Buffer.alloc(size - e.end); fs.readSync(fd, buf, 0, buf.length, e.end); } finally { fs.closeSync(fd); }
  const { text, used } = framesOf(buf);
  e.end += used;
  for (const l of text.split('\n')) {
    if (!DSH_LINES.test(l)) continue;
    let o; try { o = JSON.parse(l); } catch { continue; }
    noteMeta(e, 'dsh', o);
    for (const m of dshMessagesOf(o)) e.msgs.push(m);
  }
}

// ---------- 세션 정보 ----------
// 권한 방식 → { id, raw }. id: ask(묻고 실행) edits(파일 수정은 자동) auto(자동 판단) plan(계획만) limited(묻지 않고 허용된 것만) all(모두 자동)
const CLAUDE_PERM = { default: 'ask', manual: 'ask', acceptEdits: 'edits', auto: 'auto', plan: 'plan', dontAsk: 'limited', bypassPermissions: 'all' };
export const claudePerm = (mode) => (mode ? { id: CLAUDE_PERM[mode] || 'other', raw: mode } : null);
const AGY_BYPASS = /dangerously|bypass|yolo/i;
const AGY_MODE = { auto: 'auto', 'accept-edits': 'acceptEdits', plan: 'plan' };
export function agyPerm(s) {
  const tokens = [
    ...(typeof s.startCommand === 'string' && s.startCommand.trim() ? s.startCommand.trim().split(/\s+/) : []),
    ...(Array.isArray(s.harnessPlan && s.harnessPlan.args) ? s.harnessPlan.args : []),
    ...(Array.isArray(s.extraArgs) ? s.extraArgs : []),
  ];
  let mode = null;
  for (let i = 0; i < tokens.length; i++) {
    const w = tokens[i];
    if (AGY_BYPASS.test(w)) { mode = 'bypassPermissions'; continue; }
    if (w === '--mode' && i + 1 < tokens.length) {
      const m = AGY_MODE[tokens[++i].replace(/^['"]|['"]$/g, '')];
      if (m) mode = m;
    } else if (w.startsWith('--mode=')) {
      const m = AGY_MODE[w.slice(7).replace(/^['"]|['"]$/g, '')];
      if (m) mode = m;
    }
  }
  return claudePerm(mode || s.permissionMode);
}
export function codexPerm(approval, sandbox, reviewer = 'user') {
  const open = sandbox === 'danger-full-access', raw = [sandbox, approval].filter(Boolean).join(' · ');
  if (approval === 'never') return { id: open ? 'all' : 'limited', raw };
  if (approval === 'untrusted') return { id: 'ask', raw };
  if (open) return { id: 'all', raw };
  return { id: reviewer && reviewer !== 'user' ? 'auto' : sandbox === 'workspace-write' ? 'edits' : 'ask', raw };
}
// OmO·Pi 기록의 답마다 적힌 비용(API 요금으로 셈한 달러)의 합. 새로 쓰인 줄만 더한다 → 수 | null(적힌 것이 없다)
const COST_RE = /"usage":\{.*?"cost":\{[^}]*"total":([\d.eE+-]+)/;
export function costOf(e) {
  let size; try { size = fs.statSync(e.f).size; } catch { return null; }
  const c = e.cost && e.cost.f === e.f && size >= e.cost.at ? e.cost : (e.cost = { f: e.f, at: 0, sum: null });
  if (size === c.at) return c.sum;
  try {
    const fd = fs.openSync(e.f, 'r');
    try {
      const b = Buffer.alloc(size - c.at), n = fs.readSync(fd, b, 0, b.length, c.at), end = b.subarray(0, n).lastIndexOf(10) + 1;
      for (const l of b.subarray(0, end).toString('utf8').split('\n')) { if (!l.includes('"role":"assistant"')) continue; const m = COST_RE.exec(l); if (m && Number.isFinite(Number(m[1]))) c.sum = (c.sum || 0) + Number(m[1]); }
      c.at += end;
    } finally { fs.closeSync(fd); }
  } catch { /* 다음에 다시 */ }
  return c.sum;
}
// 줄 하나에서 아는 것만 e.meta에 둔다: { version, ctx: { used, size } }. 줄은 뒤에서 앞으로 읽힐 수도 있어 seq가 큰 것이 이긴다
export function noteMeta(e, kind, o, seq = null) {
  if (!isObj(o)) return;
  const v = {}; const p = isObj(o.payload) ? o.payload : {}; const m = isObj(o.message) ? o.message : {};
  if (kind === 'claude') { if (str(o.version)) v.version = o.version; }
  else if (kind === 'codex' && p.type === 'token_count' && isObj(p.info)) {
    const u = isObj(p.info.last_token_usage) ? p.info.last_token_usage : {};
    if (num(u.total_tokens)) v.used = u.total_tokens; if (num(p.info.model_context_window)) v.size = p.info.model_context_window;
  } else if (kind === 'codex' && o.type === 'turn_context' && str(p.approval_policy)) {
    v.perm = codexPerm(p.approval_policy, isObj(p.sandbox_policy) ? p.sandbox_policy.type : null, p.approvals_reviewer);
  } else if (kind === 'codex' && o.type === 'event_msg' && ['task_started', 'task_complete', 'turn_aborted'].includes(p.type)) {
    v.fail = p.type === 'task_complete' && isObj(p.error) && str(p.error.message) ? p.error.message : null; // 턴이 오류로 끝난 까닭(지원하지 않는 모델 등). 다음 턴이 시작하면 내린다
  } else if ((kind === 'omo' || kind === 'pi') && m.role === 'assistant' && isObj(m.usage)) {
    const u = m.usage, n = isObj(u.contextUsage) && num(u.contextUsage.input) ? u.contextUsage.input + (u.contextUsage.output || 0) : (u.input || 0) + (u.cacheRead || 0) + (u.cacheWrite || 0) + (u.output || 0);
    if (n) v.used = n;
  } else if (kind === 'dsh') {
    if (o.type === 'request/context' && num(o.data && o.data.contextWindow)) v.size = o.data.contextWindow;
    if (o.type === 'assistant/message' && isObj(o.data) && isObj(o.data.usage) && num(o.data.usage.totalTokens)) v.used = o.data.usage.totalTokens;
  }
  const at = seq ?? (num(o.seq) ? o.seq : 0);
  if (!e.meta) e.meta = {};
  for (const [k, x] of Object.entries(v)) if (!e.meta[k] || at >= e.meta[k].at) e.meta[k] = { v: x, at };
}
const HEAD_RE = { codex: /"cli_version":"([^"]{1,40})"/, omo: /"engineVersion":"([^"]{1,40})"/, pi: /"engineVersion":"([^"]{1,40})"/ };
// 기록 첫 줄에만 있는 버전(한 번 읽는다)
export function headVersion(e, kind) {
  if (e.headV !== undefined || !HEAD_RE[kind] || !/\.jsonl$/i.test(e.f)) return e.headV || null;
  e.headV = null;
  try { const fd = fs.openSync(e.f, 'r'); try { const b = Buffer.alloc(65536), n = fs.readSync(fd, b, 0, b.length, 0); const m = HEAD_RE[kind].exec(b.subarray(0, n).toString('utf8').split('\n')[0]); if (m) e.headV = m[1]; } finally { fs.closeSync(fd); } } catch { /* 없으면 버전 칸이 없다 */ }
  return e.headV;
}
