// k22(#22 M8b): 관할 정본 열람률과 know 왕복 비용을 하네스 대화 기록에서 읽기 전용으로 잰다(게이트 2·4가 읽을 수). 제품에 기록기를 넣지 않는다(7절 19).
// - 단위 U의 canon(U) = done이 단위 meta에 남긴 canon.topics(k17, land-plan.mjs canonOfChange). 배정(unit_try)부터 끝까지 워커와 그 하위 에이전트 기록을 본다.
// - 넷으로 가른다: read(canon(U) 파일을 내용을 내는 길로 열었다: Read 도구, cat·type·Get-Content·sed -n·head·tail·less의 인자, atrium know open),
//   route_only(read가 아니고 그 단위의 --for가 canon(U) 파일을 돌려줬다: usage 기록), unread(둘 다 아님),
//   unmeasurable(canon(U)가 비었거나, 워커가 Claude Code·Codex가 아니거나, 기록이 이 PC에 없다). 분모는 앞의 셋이다.
// - Grep·Glob 입력과 git diff·git log 같은 다른 셸 명령에 든 canon 경로는 read가 아니라 진단값 pathOnly로 센다.
// - 정본 줄(k21 일 머리의 관할 줄: 머리 글의 topic 경로, 머리 글이 없으면 unit_try 이벤트의 canonMs)을 받은 단위와 아닌 단위를 나누고, 줄을 받고도 --for를 부른 단위를 센다.
// - 비용: 응답 수, know 왕복 수(atrium know 결과를 입력으로 받은 바로 다음 응답), 토큰 4종(캐시 안 된 입력, 캐시 읽기, 캐시 쓰기, 출력).
//   know 왕복 몫 = 그 응답들의 (입력 + 캐시 쓰기 + 출력) 합 / 단위 전체의 같은 합. 캐시 읽기는 따로 낸다. 같은 응답은 한 번만 센다(token-usage-read.mjs responseKeyOf).
// - Codex는 도구 호출을 읽는 코드가 없어 여기서 직접 읽는다. 실제 기록에서 꼴을 확인하기 전에는 Codex 수를 쓰지 않는다(출력의 codexUnverified, byKind).
// - CLI는 board.db를 읽기 전용(node:sqlite readOnly)으로 연다. 판 API·포트·git은 쓰지 않는다. 출력은 건수·비율·중앙값뿐이다(세션 이름·경로·대화 글 없음, I9).
// 쓰기: node backend/tools/canon-reads.mjs --db <board.db> --data <판 데이터 폴더> --since <ISO> --until <ISO> [--claude-projects <폴더>] [--codex-home <폴더>] [--json]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { responseKeyOf } from '../src/token-usage-read.mjs';
import { usageRecordsOf, routeTopicsOf } from '../src/know.mjs';
import { transcriptPathFor } from '../src/launch.mjs';
import { findCodexRollout } from '../src/model-now.mjs';
import { codexHomeOf } from '../src/codex-models.mjs';

export const CLASSES = ['read', 'route_only', 'unread', 'unmeasurable'];
export const MEASURED_KINDS = ['claude', 'codex'];
// 내용을 내는 셸 명령(첫 낱말, 소문자, .exe·.cmd 뗌). sed는 -n이 있을 때만
const READ_CMDS = new Set(['cat', 'type', 'get-content', 'gc', 'head', 'tail', 'less', 'sed']);
const KNOW_CMD = /\batrium(?:\.cmd|\.mjs)?["']?\s+know\b/i;
// 일 머리의 관할 줄은 topic 파일 경로를 댄다(기본 문장은 `topics/*.md`라 걸리지 않는다)
const HEADER_TOPIC = /topics\/[\w.-]+\.(?:md|markdown)\b/i;
const DECIMALS = 4;

// 경로 글 → 비교용(빗금 '/', 따옴표·앞 './'·줄 범위 뗌, 소문자: Windows 경로는 대소문자를 가리지 않는다)
const normPath = (s) => String(s || '').trim().replace(/^["'`]+|["'`,;)]+$/g, '').replace(/\\/g, '/').replace(/^\.\//, '').replace(/:\d+(?:-\d+)?$/, '').toLowerCase();
// 토큰이 canon 파일 하나를 가리키는가(같은 상대 경로이거나 절대 경로의 끝)
const hitsCanon = (tok, canon) => { const n = normPath(tok); return !!n && canon.some((c) => n === c || n.endsWith('/' + c)); };
const parse = (l) => { try { const o = JSON.parse(l); return o && typeof o === 'object' ? o : null; } catch { return null; } };
const round = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** DECIMALS) / 10 ** DECIMALS);
const num = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : 0);

// 셸 명령 글 → { read, pathOnly }: 내용을 내는 명령의 인자에 canon 파일이 있으면 read, 다른 자리에 있으면 pathOnly.
//   따옴표로 묶인 덩어리(powershell -Command "...", bash -lc '...')는 그 안을 다시 본다
export function shellHits(cmd, canon) {
  const out = { read: false, pathOnly: false };
  for (const seg of String(cmd || '').split(/\r?\n|&&|\|\||[|;]/)) {
    const toks = (seg.match(/"[^"]*"|'[^']*'|[^\s"']+/g) || []).map((t) => t.replace(/^(["'])([\s\S]*)\1$/, '$2'));
    if (!toks.length) continue;
    const head = path.basename(toks[0].replace(/\\/g, '/')).toLowerCase().replace(/\.(exe|cmd)$/, '');
    const reads = (READ_CMDS.has(head) && (head !== 'sed' || toks.includes('-n'))) || (head === 'atrium' && toks[1] === 'know' && toks[2] === 'open');
    toks.forEach((t, i) => {
      if (/\s/.test(t)) { const inner = shellHits(t, canon); out.read ||= inner.read; out.pathOnly ||= inner.pathOnly; return; }
      if (!hitsCanon(t, canon)) return;
      if (reads && i > 0) out.read = true; else out.pathOnly = true;
    });
  }
  return out;
}

// Codex 도구 호출의 셸 글(function_call의 arguments JSON 또는 local_shell_call의 action). 꼴은 아직 실제 기록으로 확인하지 않았다
function codexCommandOf(p) {
  let c = null;
  if (p.type === 'local_shell_call') c = p.action && p.action.command;
  else if (p.type === 'function_call') { const a = typeof p.arguments === 'string' ? parse(p.arguments) : p.arguments; c = a && (a.command ?? a.cmd); }
  if (Array.isArray(c)) return c.length >= 3 && /^-(?:l?c|command)$/i.test(String(c[c.length - 2])) ? String(c[c.length - 1]) : c.map(String).join(' ');
  return c == null ? null : String(c);
}

// 기록 파일 하나의 단위 기간 안 줄들을 훑어 st에 더한다. inWin(ms) = 단위 기간 안인가
function foldClaudeFile(lines, canon, inWin, st) {
  const knowIds = new Set(); let knowPending = false;
  for (const line of lines) {
    const o = parse(line); if (!o) continue;
    const at = Date.parse(o.timestamp);
    if (!inWin(at)) continue;
    const m = o.message;
    if (o.type === 'assistant' && m && typeof m === 'object') {
      if (m.usage && m.model !== '<synthetic>') {
        const key = responseKeyOf('claude', o);
        if (!st.seen.has(key)) {
          st.seen.add(key);
          const u = m.usage;
          addResponse(st, { input: num(u.input_tokens), cacheRead: num(u.cache_read_input_tokens), cacheWrite: num(u.cache_creation_input_tokens), output: num(u.output_tokens) }, knowPending);
          knowPending = false;
        }
      }
      for (const part of Array.isArray(m.content) ? m.content : []) {
        if (!part || part.type !== 'tool_use') continue;
        const input = part.input && typeof part.input === 'object' ? part.input : {};
        const name = String(part.name || '');
        if (name === 'Read') { if (hitsCanon(input.file_path, canon)) st.read = true; }
        else if (name === 'Grep' || name === 'Glob') { if (Object.values(input).some((v) => typeof v === 'string' && v.split(/\s+/).some((t) => hitsCanon(t, canon)))) st.pathOnly = true; }
        else if (typeof input.command === 'string') {
          const h = shellHits(input.command, canon); st.read ||= h.read; st.pathOnly ||= h.pathOnly;
          if (KNOW_CMD.test(input.command)) knowIds.add(part.id);
        }
      }
    } else if (o.type === 'user' && m && Array.isArray(m.content)) {
      if (m.content.some((p) => p && p.type === 'tool_result' && knowIds.has(p.tool_use_id))) knowPending = true;
    }
  }
}
function foldCodexFile(lines, canon, inWin, st) {
  const knowIds = new Set(); let knowPending = false;
  for (const line of lines) {
    const o = parse(line); if (!o || !o.payload) continue;
    const at = Date.parse(o.timestamp);
    if (!inWin(at)) continue;
    const p = o.payload;
    if (o.type === 'event_msg' && p.type === 'token_count' && p.info) {
      const key = responseKeyOf('codex', o);
      const l = p.info.last_token_usage;
      if (!key || !l || st.seen.has(key)) continue;
      st.seen.add(key);
      const cached = num(l.cached_input_tokens);
      addResponse(st, { input: Math.max(0, num(l.input_tokens) - cached), cacheRead: cached, cacheWrite: num(l.cache_write_input_tokens), output: num(l.output_tokens) }, knowPending);
      knowPending = false;
    } else if (o.type === 'response_item' && (p.type === 'function_call' || p.type === 'local_shell_call')) {
      const cmd = codexCommandOf(p);
      if (!cmd) continue;
      const h = shellHits(cmd, canon); st.read ||= h.read; st.pathOnly ||= h.pathOnly;
      if (KNOW_CMD.test(cmd)) knowIds.add(p.call_id || p.id);
    } else if (o.type === 'response_item' && (p.type === 'function_call_output' || p.type === 'local_shell_call_output') && knowIds.has(p.call_id)) knowPending = true;
  }
}
function addResponse(st, t, know) {
  st.responses++;
  for (const k of ['input', 'cacheRead', 'cacheWrite', 'output']) st.tokens[k] += t[k];
  const paid = t.input + t.cacheWrite + t.output;
  st.paid += paid;
  if (know) { st.knowTrips++; st.knowPaid += paid; }
}

// 단위 meta의 canon → 비교용 경로 목록(빈 배열이면 잴 수 없다)
const canonOf = (meta) => {
  const m = typeof meta === 'string' ? parse(meta) : meta;
  const topics = m && m.canon && Array.isArray(m.canon.topics) ? m.canon.topics : [];
  return [...new Set(topics.map(normPath).filter(Boolean))].sort();
};
// 정본 줄을 받았나: 시도의 머리 글이 하나라도 있으면 그 글로, 없으면 unit_try 이벤트의 canonMs로
const canonLineOf = (tries) => {
  const heads = tries.filter((t) => typeof t.header === 'string');
  if (heads.length) return heads.some((t) => HEADER_TOPIC.test(t.header));
  return tries.some((t) => t.canonMs != null);
};

// 순수 함수. units: [{ id, createdAt, closedAt, meta(객체|JSON 글), tries: [{ sessionId, startedAt, endedAt, canonMs?, header? }] }]
//   usage: know usage 기록 배열, transcripts: { [시도 세션 id]: { kind, files: [줄 배열] } }(기록을 못 찾은 세션은 없다), now: 열린 시도의 끝(ms)
//   → { summary(건수·비율·중앙값만), perUnit(시험용: 단위 id별 판정) }
export function canonReadsOf({ units = [], usage = [], transcripts = {}, now }) {
  const perUnit = [];
  for (const u of [...units].sort((a, b) => (a.createdAt - b.createdAt) || String(a.id).localeCompare(String(b.id)))) {
    const canon = canonOf(u.meta);
    const tries = Array.isArray(u.tries) ? u.tries : [];
    const recs = usage.filter((r) => r && r.unit === u.id);
    const forCalled = recs.some((r) => r.cmd === 'route');
    const st = { read: false, pathOnly: false, seen: new Set(), responses: 0, knowTrips: 0, tokens: { input: 0, cacheRead: 0, cacheWrite: 0, output: 0 }, paid: 0, knowPaid: 0 };
    let kind = null; let found = false; let why = null;
    for (const tr of tries) {
      const t = transcripts[tr.sessionId];
      if (!t) continue;
      if (!MEASURED_KINDS.includes(t.kind)) { kind ||= 'other'; continue; }
      found = true; kind = kind && kind !== 'other' && kind !== t.kind ? 'mixed' : t.kind;
      const end = tr.endedAt ?? u.closedAt ?? now;
      const inWin = (ms) => Number.isFinite(ms) && ms >= tr.startedAt && ms <= end;
      for (const lines of t.files || []) (t.kind === 'claude' ? foldClaudeFile : foldCodexFile)(lines, canon, inWin, st);
    }
    if (!canon.length) why = 'noCanon';
    else if (!found) why = kind === 'other' ? 'otherKind' : 'noTranscript';
    let cls = 'unmeasurable';
    if (!why) {
      const knowOpen = recs.some((r) => r.cmd === 'open' && !r.error && hitsCanon((r.pointers && r.pointers[0] && r.pointers[0].p) || r.q, canon));
      const routed = recs.some((r) => routeTopicsOf(r).some((p) => hitsCanon(p, canon)));
      cls = st.read || knowOpen ? 'read' : routed ? 'route_only' : 'unread';
    }
    perUnit.push({ id: u.id, class: cls, why, kind: found ? kind : null, canonLine: canonLineOf(tries), forCalled, pathOnly: st.pathOnly && cls !== 'unmeasurable',
      cost: found ? { responses: st.responses, knowTrips: st.knowTrips, ...st.tokens, paid: st.paid, knowPaid: st.knowPaid, knowShare: st.paid ? st.knowPaid / st.paid : null } : null });
  }
  return { summary: summaryOf(perUnit), perUnit };
}

const median = (xs) => { const v = xs.filter((x) => x != null && Number.isFinite(x)).sort((a, b) => a - b); if (!v.length) return null; const h = v.length >> 1; return v.length % 2 ? v[h] : (v[h - 1] + v[h]) / 2; };
const classCounts = (list) => { const c = Object.fromEntries(CLASSES.map((k) => [k, 0])); for (const p of list) c[p.class]++; return c; };
// 판정 목록 → 건수·비율·중앙값(단위 id·세션·경로는 내지 않는다)
function summaryOf(perUnit) {
  const counts = classCounts(perUnit);
  const denominator = counts.read + counts.route_only + counts.unread;
  const why = { noCanon: 0, otherKind: 0, noTranscript: 0 };
  for (const p of perUnit) if (p.why) why[p.why]++;
  const lineSplit = (flag) => { const list = perUnit.filter((p) => p.canonLine === flag); return { units: list.length, ...classCounts(list), forCalled: list.filter((p) => p.forCalled).length }; };
  const byKind = {};
  for (const k of [...MEASURED_KINDS, 'mixed']) { const list = perUnit.filter((p) => p.kind === k); if (list.length) byKind[k] = classCounts(list); }
  const costed = perUnit.filter((p) => p.cost);
  const med = (f) => round(median(costed.map(f)));
  const sum = (f) => costed.reduce((a, p) => a + f(p.cost), 0);
  return {
    tool: 'canon-reads',
    units: perUnit.length,
    counts,
    denominator,
    unreadShare: denominator ? round(counts.unread / denominator) : null,
    unmeasurableWhy: why,
    pathOnly: { units: perUnit.filter((p) => p.pathOnly).length, notRead: perUnit.filter((p) => p.pathOnly && p.class !== 'read').length },
    canonLine: { received: lineSplit(true), notReceived: lineSplit(false) },
    byKind,
    codexUnverified: true,
    cost: {
      units: costed.length,
      median: { responses: med((p) => p.cost.responses), knowTrips: med((p) => p.cost.knowTrips), input: med((p) => p.cost.input), cacheRead: med((p) => p.cost.cacheRead), cacheWrite: med((p) => p.cost.cacheWrite), output: med((p) => p.cost.output), withoutCacheRead: med((p) => p.cost.paid), knowShare: med((p) => p.cost.knowShare) },
      total: { responses: sum((c) => c.responses), knowTrips: sum((c) => c.knowTrips), input: sum((c) => c.input), cacheRead: sum((c) => c.cacheRead), cacheWrite: sum((c) => c.cacheWrite), output: sum((c) => c.output), withoutCacheRead: sum((c) => c.paid) },
      knowShareOfTotal: sum((c) => c.paid) ? round(sum((c) => c.knowPaid) / sum((c) => c.paid)) : null,
    },
    note: 'lower bound for reads outside the transcript; Codex counts unverified until a real rollout shape is checked',
  };
}

export function formatJson(summary) { return JSON.stringify(summary, null, 2) + '\n'; }
export function formatText(s) {
  const c = s.counts; const m = s.cost.median;
  return [
    'canon-reads (#22 M8b)',
    `units ${s.units}: read ${c.read}, route_only ${c.route_only}, unread ${c.unread}, unmeasurable ${c.unmeasurable} (no canon ${s.unmeasurableWhy.noCanon}, other kind ${s.unmeasurableWhy.otherKind}, no transcript ${s.unmeasurableWhy.noTranscript})`,
    `denominator ${s.denominator}, unread share ${s.unreadShare ?? '-'}`,
    `pathOnly units ${s.pathOnly.units} (not read ${s.pathOnly.notRead})`,
    `canon line received ${s.canonLine.received.units} (read ${s.canonLine.received.read}, route_only ${s.canonLine.received.route_only}, unread ${s.canonLine.received.unread}, --for called ${s.canonLine.received.forCalled}); not received ${s.canonLine.notReceived.units} (read ${s.canonLine.notReceived.read}, route_only ${s.canonLine.notReceived.route_only}, unread ${s.canonLine.notReceived.unread})`,
    `cost units ${s.cost.units}: median responses ${m.responses ?? '-'}, know trips ${m.knowTrips ?? '-'}, input ${m.input ?? '-'}, cache read ${m.cacheRead ?? '-'}, cache write ${m.cacheWrite ?? '-'}, output ${m.output ?? '-'}, without cache read ${m.withoutCacheRead ?? '-'}, know share ${m.knowShare ?? '-'}`,
    `know share of total ${s.cost.knowShareOfTotal ?? '-'}`,
    s.note,
  ].join('\n') + '\n';
}

// ---------- CLI(읽기만) ----------
const readText = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return null; } };
const linesOf = (f) => { const t = readText(f); return t == null ? null : t.split('\n'); };
// Claude 세션의 기록 파일들(본 기록 + <세션>/subagents/*.jsonl). 판 기록의 자리 → 폴더·세션 ID 규칙 → projects 아래 같은 이름
function claudeFilesOf(projects, row, sid) {
  const rt = row && row.runtime ? parse(row.runtime) || {} : {};
  const cands = [rt.transcriptPath, row && row.cwd ? transcriptPathFor(projects, row.cwd, rt.claudeSessionId || sid) : null].filter(Boolean);
  let main = cands.find((f) => fs.existsSync(f)) || null;
  if (!main) { let ds = []; try { ds = fs.readdirSync(projects); } catch {} for (const d of ds.sort()) { const f = path.join(projects, d, `${rt.claudeSessionId || sid}.jsonl`); if (fs.existsSync(f)) { main = f; break; } } }
  if (!main) return null;
  const sub = path.join(path.dirname(main), path.basename(main, '.jsonl'), 'subagents');
  let subs = []; try { subs = fs.readdirSync(sub).filter((n) => n.endsWith('.jsonl')).sort(); } catch {}
  return [main, ...subs.map((n) => path.join(sub, n))];
}
// 판 DB(읽기 전용) → 단위·시도·세션 행. 없는 표·열은 건너뛴다(시험 DB는 work_units·unit_tries만 있다)
export async function boardUnitsOf(dbFile, sinceMs, untilMs) {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(dbFile, { readOnly: true });
  try {
    const has = (t) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
    const cols = (t) => new Set(db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name));
    if (!has('work_units') || !has('unit_tries')) throw new Error('board.db has no work_units or unit_tries table');
    const meta = cols('work_units').has('meta') ? 'meta' : 'NULL AS meta';
    const units = db.prepare(`SELECT id, created_at, closed_at, ${meta} FROM work_units WHERE created_at >= ? AND created_at < ? ORDER BY created_at, id`).all(sinceMs, untilMs)
      .map((r) => ({ id: r.id, createdAt: r.created_at, closedAt: r.closed_at ?? null, meta: r.meta ?? null, tries: [] }));
    const byId = new Map(units.map((u) => [u.id, u]));
    const canonMs = new Map();
    if (has('events')) for (const e of db.prepare("SELECT data FROM events WHERE kind = 'unit_try' AND t >= ?").all(sinceMs)) { const d = parse(e.data); if (d && d.tryId && d.canonMs != null) canonMs.set(d.tryId, d.canonMs); }
    const delivery = has('deliveries') ? db.prepare('SELECT text FROM deliveries WHERE delivery_id = ?') : null;
    for (const r of db.prepare('SELECT id, unit_id, session_id, started_at, ended_at, delivery_id FROM unit_tries ORDER BY started_at, id').all()) {
      const u = byId.get(r.unit_id); if (!u) continue;
      const d = delivery && r.delivery_id ? delivery.get(r.delivery_id) : null;
      u.tries.push({ sessionId: r.session_id, startedAt: r.started_at, endedAt: r.ended_at ?? null, ...(canonMs.has(r.id) ? { canonMs: canonMs.get(r.id) } : {}), ...(d ? { header: d.text } : {}) });
    }
    const sessions = new Map();
    if (has('sessions')) {
      const sc = cols('sessions');
      const pick = ['session_id', 'cwd', 'runtime', ...['kind', 'harness'].filter((c) => sc.has(c))].join(', ');
      for (const r of db.prepare(`SELECT ${pick} FROM sessions`).all()) sessions.set(r.session_id, r);
    }
    return { units, sessions };
  } finally { db.close(); }
}
// 시도 세션들 → transcripts(기록을 찾은 세션만). 종류가 Claude Code·Codex가 아니면 { kind, files: [] }
export function transcriptsOf(units, sessions, { claudeProjects, codexHome }) {
  const out = {};
  for (const sid of [...new Set(units.flatMap((u) => u.tries.map((t) => t.sessionId)))].sort()) {
    const row = sessions.get(sid) || null;
    const kind = (row && row.kind) || 'claude';
    if (kind === 'claude') { const files = claudeFilesOf(claudeProjects, row, sid); if (files) out[sid] = { kind, files: files.map(linesOf).filter(Boolean) }; }
    else if (kind === 'codex') {
      const plan = row && row.harness ? parse(row.harness) || {} : {}; const rt = row && row.runtime ? parse(row.runtime) || {} : {};
      const id = plan.harnessSessionId || (rt.term && rt.term.agentSessionId) || null;
      const f = id ? findCodexRollout(codexHome, id) : null;
      const lines = f ? linesOf(f) : null;
      if (lines) out[sid] = { kind, files: [lines] };
    } else out[sid] = { kind, files: [] };
  }
  return out;
}

export function parseArgs(argv) {
  const a = {};
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--json') a.json = true;
    else if (['--db', '--data', '--since', '--until', '--claude-projects', '--codex-home'].includes(k)) a[k.slice(2)] = argv[++i];
    else throw new Error(`unknown argument ${k}`);
  }
  for (const k of ['db', 'data', 'since', 'until']) if (!a[k]) throw new Error(`--${k} is required`);
  a.sinceMs = Date.parse(a.since); a.untilMs = Date.parse(a.until);
  if (!Number.isFinite(a.sinceMs) || !Number.isFinite(a.untilMs) || a.untilMs <= a.sinceMs) throw new Error('--since and --until must be ISO times with since < until');
  return a;
}

export async function main(argv, env = process.env) {
  const a = parseArgs(argv);
  if (!fs.existsSync(a.db) || !fs.statSync(a.db).isFile()) throw new Error('--db file does not exist');
  const { units, sessions } = await boardUnitsOf(a.db, a.sinceMs, a.untilMs);
  const usage = usageRecordsOf(readText(path.join(a.data, 'know', 'usage.jsonl')) || '');
  const transcripts = transcriptsOf(units, sessions, { claudeProjects: a['claude-projects'] || path.join(os.homedir(), '.claude', 'projects'), codexHome: a['codex-home'] || codexHomeOf(env) });
  const { summary } = canonReadsOf({ units, usage, transcripts, now: a.untilMs });
  return a.json ? formatJson(summary) : formatText(summary);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then((out) => process.stdout.write(out), (e) => { process.stderr.write(`canon-reads: ${(e && e.message) || e}\n`); process.exitCode = 2; });
}
