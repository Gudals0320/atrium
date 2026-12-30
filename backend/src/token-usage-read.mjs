// P415: 토큰 사용량 대시보드의 기록 읽개. 이 PC의 하네스 기록(읽기만)에서 응답마다 모델·토큰을 골라 파일(또는 대화)마다 일×모델 합으로 쌓는다.
// worker thread(token-usage-worker.mjs)에서 돈다(동기 파일 읽기). 판 주 스레드는 이 모듈을 부르지 않는다(시험만 같은 스레드에서 부른다).
// - 캐시(cache): { v, files: { [열쇠]: { k 종류, sid 세션, size, mtime, pos 읽은 끝, st 이어 읽을 상태, d: { 일: { 모델: [응답, 입력, 출력, 캐시 읽기, 캐시 쓰기] } }, h: [이 파일이 처음 센 응답 해시] } }, src: { [종류]: 자료원 상태 } }
//   jsonl은 늘어난 만큼만(읽은 끝 pos부터, 완성된 줄까지, 조각씩 흘려) 읽는다. 줄었거나 옛 시각으로 바뀐 파일과 압축본·SQLite처럼 통째인 것은
//   그 파일 몫을 지우고 다시 읽는다. 없어진 파일의 몫은 뺀다(리드 결정 2026-12-01: 하네스가 지운 대화 기록은 합에서도 빠진다).
// - 겹침: 이어 가기·갈라 열기·하위 스레드는 앞 기록을 새 파일에 복사한다. 응답마다 열쇠(Claude message.id+requestId, Codex 시각+누적 합,
//   omo·pi 줄 id+시각)를 53비트 해시로 바꿔 종류마다 한 번만 센다. 해시는 처음 센 파일의 h에 둔다(그 파일을 다시 읽을 때 함께 지운다).
// - OmO의 Claude 구독(u50e611): OmO의 anthropic-subscription 제공자는 Claude Agent SDK로 Claude Code를 돌리고, 그 설정 폴더의 projects가
//   ~/.claude/projects로 이어져 OmO 턴마다 Claude 기록(entrypoint sdk-ts)이 생긴다. 이 응답은 OmO로만 센다.
//   · Anthropic 메시지 id(msg_…)는 Claude(message.id)와 OmO(message.responseId)가 한 이름공간(anth|)을 함께 써서 한 번만 센다.
//     같은 응답을 Claude 기록이 먼저 셌으면 OmO 기록이 가져가고 그 Claude 파일은 다시 읽는다(redo) → 읽는 차례가 달라도 값(모델 이름·토큰)이 같다.
//   · Claude 기록 파일이 OmO의 것이면(isOmoClaude: 응답 id가 OmO 기록과 맞음, 또는 sdk-ts이면서 첫 user 글이 OmO 전송 꼴이거나 cwd가 OmO 홈 아래)
//     그 세션(같은 sid의 파일 모두)의 응답을 omo로 센다(모델 이름은 그대로). 판단 재료는 파일 st(ep·first·home·hit)에 둔다.
// - 입력 = 캐시가 아닌 입력, 캐시 읽기·캐시 쓰기는 따로(하네스마다 이름이 다르다), 출력 = 생성 토큰(추론 포함).
// - P435: Codex는 보관한 대화(archived_sessions)도 같은 열쇠로 함께 읽고, rollout이 지워진 스레드는 Codex 자체 합계(state_5.sqlite
//   threads.tokens_used)로 채운다. 그 몫은 나눔이 없어 모델 DELETED_MODEL 줄의 여섯째 칸(합계만)에 두고, 입력·출력·캐시 칸과 히트율에는 넣지 않는다.
//   OmO는 하위 작업 기록(projects/*/senpi-task/children/*/sessions/*/*.jsonl)도 읽는다(이 PC 실측 기록: docs 밖 experiments/p435)
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { decodeFrames, logFileIn } from './dsh.mjs';

let DatabaseSync = null;
try { ({ DatabaseSync } = await import('node:sqlite')); } catch { DatabaseSync = null; }

export const TOKEN_KINDS = ['claude', 'codex', 'agy', 'omo', 'pi', 'opencode', 'hermes', 'dsh'];
export const CACHE_VERSION = 2; // u50e611: 겹침 이름공간·Claude 파일 판단(st)이 바뀌어 옛 캐시는 처음부터 다시 읽는다
const CHUNK = 4 * 1024 * 1024;
const UNKNOWN = 'unknown';

// 지역 날짜 'YYYY-MM-DD'
export function dayOf(ms) {
  const d = new Date(ms);
  if (!Number.isFinite(d.getTime())) return null;
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
// 글 → 53비트 정수(FNV-1a 두 벌)
export function hash53(s) {
  let a = 0x811c9dc5, b = 0x01000193 ^ 0x5bd1e995;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193) >>> 0; b = Math.imul(b ^ c, 0x5bd1e995) >>> 0; b ^= b >>> 13; }
  return (a >>> 0) * 2097152 + ((b >>> 0) & 0x1fffff);
}
export const emptyCache = () => ({ v: CACHE_VERSION, files: {}, src: {} });
const num = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : 0);

// 파일 몫에 응답 하나(또는 n개 묶음)를 더한다
function add(f, ms, model, n, inp, out, cr, cw, only = 0) {
  const day = dayOf(ms);
  if (!day || !(n || inp || out || cr || cw || only)) return;
  const m = String(model || UNKNOWN).slice(0, 120);
  const dd = (f.d[day] ||= {});
  const v = (dd[m] ||= [0, 0, 0, 0, 0]);
  v[0] += n; v[1] += inp; v[2] += out; v[3] += cr; v[4] += cw;
  if (only) v[5] = (v[5] || 0) + only; // P435: 합계만(나눔 없음)
}
// P435: rollout이 지워진 Codex 스레드의 몫(Codex 자체 합계, 나눔 없음)을 담는 모델 이름. 실제 모델 이름은 ':'로 시작하지 않는다
export const DELETED_MODEL = ':deleted';
// P435: 일별 막대에서 그 몫을 따로 쌓는 이름(종류 codex 아래)
export const DELETED_SERIES = 'codex:deleted';
// 읽기 문맥: seen(해시 → 그 응답을 센 파일), 파일 하나의 h에 새 해시를 적는다.
// u50e611: OmO 파일이 Claude 파일이 먼저 센 응답을 만나면 OmO가 가져가고 그 Claude 파일을 OmO 몫으로 표시(hit)·다시 읽기(redo)로 둔다.
//   Claude 파일이 OmO가 센 응답을 만나면 건너뛰고 OmO 몫으로 표시한다
function claim(ctx, f, key) {
  const h = hash53(key);
  const g = ctx.seen.get(h);
  if (g === f) return false;
  if (g) {
    if (!(f.k === 'omo' && g.k === 'claude')) { if (f.k === 'claude' && g.k === 'omo') f.st.hit = 1; return false; }
    g.st ||= {}; g.st.hit = 1; g.st.redo = 1;
  }
  ctx.seen.set(h, f); (f.h ||= []).push(h);
  return true;
}
// u50e611: claim이 해시하는 글. Anthropic 메시지 id는 Claude·OmO가 함께 쓰는 이름공간(anth|), 나머지는 종류마다(종류|responseKeyOf)
export function claimKeyOf(kind, o) {
  const m = (o && o.message) || {};
  if (kind === 'claude' && /^msg_/.test(m.id || '')) return 'anth|' + m.id;
  if (kind === 'omo' && /^msg_/.test(m.responseId || '')) return 'anth|' + m.responseId;
  const k = responseKeyOf(kind, o);
  return k == null ? null : kind + '|' + k;
}
// k22(#22 M8b): 응답 하나의 겹침 열쇠(claim이 해시하는 글). Claude message.id+requestId, Codex 시각+누적 합, omo·pi 줄 id+시각+responseId.
//   backend/tools/canon-reads.mjs도 이 규칙으로 같은 응답을 한 번만 센다. Codex 줄에 누적 합이 없으면 null
export function responseKeyOf(kind, o) {
  const m = (o && o.message) || {};
  if (kind === 'claude') return (m.id || '') + ':' + (o.requestId || '') + (m.id || o.requestId ? '' : ':' + (o.uuid || o.timestamp || ''));
  if (kind === 'codex') {
    const t = o && o.payload && o.payload.info && o.payload.info.total_token_usage;
    return t ? (o.timestamp || '') + '|' + [num(t.input_tokens), num(t.cached_input_tokens), num(t.output_tokens), num(t.cache_write_input_tokens)].join(',') : null;
  }
  return (o.id || '') + '|' + (o.timestamp || '') + '|' + (m.responseId || '');
}
// 파일 몫을 비운다(다시 읽기 전). 그 파일이 지금 쥔 해시도 놓는다(다른 파일이 가져간 것은 그대로)
function resetFile(ctx, f) {
  if (f.h) for (const h of f.h) if (ctx.seen.get(h) === f) ctx.seen.delete(h);
  f.d = {}; f.h = []; f.pos = 0; f.st = {};
}
// 캐시를 읽은 뒤 해시 → 파일을 짓는다. 둘이 같은 해시를 가졌으면(가져간 뒤 redo 전에 멈춘 캐시) OmO 쪽
export function seenOf(cache) {
  const seen = new Map();
  for (const f of Object.values(cache.files || {})) {
    if (!f.h || !f.h.length) continue;
    for (const h of f.h) { const g = seen.get(h); if (!g || (f.k === 'omo' && g.k === 'claude')) seen.set(h, f); }
  }
  return seen;
}
// u50e611: OmO 홈(세션 폴더 ~/.omo/agent/sessions → ~/.omo)
export function omoRootOf(sessions) {
  if (!sessions) return null;
  const a = path.dirname(path.resolve(sessions));
  return path.basename(a).toLowerCase() === 'agent' ? path.dirname(a) : a;
}
const underDir = (p, root) => {
  const a = path.resolve(String(p)).toLowerCase(); const r = path.resolve(root).toLowerCase();
  return a === r || a.startsWith(r.endsWith(path.sep) ? r : r + path.sep);
};
// u50e611: OmO가 Claude Code에 보내는 첫 글의 꼴(지난 대화를 맥락으로 붙인 한 턴). JSON 글 그대로("content": 뒤)에 맞춘다
export const OMO_PROMPT_RE = /^(?:\[\{"type":"text","text":)?"(?:\\[nrt]|\s)*(?:<conversation_history>|The above is the conversation history so far)/;
const USER_AT = Buffer.from('"role":"user","content":');
const HEAD = 256 * 1024;
// Claude 기록의 첫 user 글이 OmO 전송 꼴인가: 'omo' | 'other' | null(아직 첫 user 글이 없음). 머리 HEAD바이트만 본다
export function claudeFirstOf(file, size) {
  const n = Math.min(size, HEAD);
  if (!n) return null;
  let fd; try { fd = fs.openSync(file, 'r'); } catch { return null; }
  const b = Buffer.allocUnsafe(n); let got = 0;
  try { got = fs.readSync(fd, b, 0, n, 0); } catch { got = 0; } finally { try { fs.closeSync(fd); } catch {} }
  const i = b.subarray(0, got).indexOf(USER_AT);
  if (i < 0) return size > HEAD ? 'other' : null;
  const at = i + USER_AT.length;
  return OMO_PROMPT_RE.test(b.toString('utf8', at, Math.min(got, at + 240))) ? 'omo' : 'other';
}
// u50e611: Claude 기록 파일 하나가 OmO의 것인가(st: hit 응답 id가 OmO와 맞음, ep 진입점, first 첫 user 글, home cwd가 OmO 홈 아래)
export function isOmoClaude(f) {
  const s = (f && f.st) || {};
  return !!(s.hit || (s.ep === 'sdk-ts' && (s.first === 'omo' || s.home === 1)));
}

// 버퍼 buf[0, end)에서 완성된 줄(마지막 줄바꿈까지)을 훑는다. → 쓴 바이트 수(마지막 줄바꿈 뒤), 줄바꿈이 없으면 0.
// needles(찾는 글)가 있으면 바이트 단계에서 그 글을 찾아 그것이 든 줄만 글로 바꾼다(기록 대부분은 큰 도구 결과 줄이라 다 글로 바꾸면 CPU를 많이 쓴다)
export function scanBuf(buf, end, onLine, needles = null) {
  const b = end < buf.length ? buf.subarray(0, end) : buf;
  const last = b.lastIndexOf(10);
  if (last < 0) return 0;
  if (!needles) {
    let i = 0;
    while (i <= last) { const j = b.indexOf(10, i); if (j > i) onLine(b.toString('utf8', i, j)); i = j + 1; }
    return last + 1;
  }
  const nb = needles.map((s) => Buffer.from(s));
  const next = nb.map(() => -2); // 바늘마다 다음 자리(-2: 아직 안 찾음, -1: 없음)
  let pos = 0;
  while (pos <= last) {
    let hit = -1;
    for (let k = 0; k < nb.length; k++) {
      if (next[k] !== -1 && next[k] < pos) next[k] = b.indexOf(nb[k], pos);
      if (next[k] >= 0 && next[k] < last && (hit < 0 || next[k] < hit)) hit = next[k];
    }
    if (hit < 0) break;
    const ls = b.lastIndexOf(10, hit) + 1;
    const le = b.indexOf(10, hit);
    onLine(b.toString('utf8', Math.max(ls, pos), le));
    pos = le + 1;
  }
  return last + 1;
}
// 줄 하나가 이보다 길면(바늘 줄은 작다: token_count·usage 줄은 수 KB) 그 줄은 버리고 다음 줄바꿈부터 읽는다(zstd 흘려 풀기)
const LONG_LINE = 16 * 1024 * 1024;

// 파일의 from부터 완성된 줄마다 onLine(글). → 다음 읽을 끝(마지막 줄바꿈 뒤). needles가 있으면 그 글이 든 줄만 넘긴다.
// 읽기 버퍼는 하나(CHUNK)를 모든 파일이 다시 쓴다(파일마다 새로 잡으면 큰 기록 수천 개에서 메모리가 쌓인다). 한 줄이 버퍼보다 길면 그 파일 동안만 두 배씩 키운다
let SHARED = null;
export function readLines(file, from, size, onLine, needles = null) {
  let fd; try { fd = fs.openSync(file, 'r'); } catch { return from; }
  let buf = (SHARED ||= Buffer.allocUnsafe(CHUNK));
  let pos = from; let keep = 0; // keep: 버퍼 앞에 남긴 덜 끝난 줄의 바이트
  try {
    while (pos < size) {
      if (keep >= buf.length) { const nb = Buffer.allocUnsafe(buf.length * 2); buf.copy(nb, 0, 0, keep); buf = nb; }
      const n = fs.readSync(fd, buf, keep, Math.min(buf.length - keep, size - pos), pos);
      if (!n) break;
      pos += n;
      const end = keep + n;
      const used = scanBuf(buf, end, onLine, needles);
      keep = end - used;
      if (keep && used) buf.copyWithin(0, used, end);
    }
  } finally { try { fs.closeSync(fd); } catch {} }
  return pos - keep;
}
// zstd 압축 기록(Codex 옛 rollout .jsonl.zst)을 흘려 풀며 줄마다 onLine. 통째로 풀지 않는다(이 PC의 가장 큰 것은 583MB → 풀면 2.3GB: 통째로 풀면 판 메모리가 5GB를 넘었다)
export function streamZstLines(file, onLine, needles = null) {
  return new Promise((resolve, reject) => {
    if (typeof zlib.createZstdDecompress !== 'function') { reject(new Error('zstd를 풀 수 없음')); return; }
    const src = fs.createReadStream(file, { highWaterMark: 1 << 20 });
    const z = zlib.createZstdDecompress({ chunkSize: 1 << 20 });
    let acc = Buffer.allocUnsafe(4 << 20); let len = 0; let skipping = false;
    const fail = (e) => { src.destroy(); z.destroy(); reject(e); };
    src.on('error', fail); z.on('error', fail);
    z.on('data', (chunk) => {
      let c = chunk;
      if (skipping) { const nl = c.indexOf(10); if (nl < 0) return; skipping = false; c = c.subarray(nl + 1); }
      if (len + c.length > acc.length) { const na = Buffer.allocUnsafe(Math.max(acc.length * 2, len + c.length)); acc.copy(na, 0, 0, len); acc = na; }
      c.copy(acc, len); len += c.length;
      const used = scanBuf(acc, len, onLine, needles);
      if (used) { acc.copyWithin(0, used, len); len -= used; }
      if (len > LONG_LINE) { len = 0; skipping = true; if (acc.length > (8 << 20)) acc = Buffer.allocUnsafe(4 << 20); }
    });
    z.on('end', () => resolve());
    src.pipe(z);
  });
}
const parse = (l) => { try { return JSON.parse(l); } catch { return null; } };

// ---------- 종류별 한 줄 접기 ----------
// Claude Code: assistant 줄 message.usage. <synthetic>(하네스가 만든 글)은 뺀다
export function foldClaude(ctx, f, o) {
  if (!o || o.type !== 'assistant') return;
  const m = o.message;
  if (!m || !m.usage || m.model === '<synthetic>') return;
  if (f.st.ep == null && o.entrypoint) f.st.ep = String(o.entrypoint).slice(0, 40);
  if (f.st.home == null && o.cwd && ctx.omoRoot) f.st.home = underDir(o.cwd, ctx.omoRoot) ? 1 : 0;
  if (!claim(ctx, f, claimKeyOf('claude', o))) return;
  const u = m.usage;
  add(f, Date.parse(o.timestamp), m.model, 1, num(u.input_tokens), num(u.output_tokens), num(u.cache_read_input_tokens), num(u.cache_creation_input_tokens));
}
// Codex: turn_context의 모델, token_count의 누적 합 차(같은 사건이 거듭 오거나 복사본이면 건너뛴다)
export function foldCodex(ctx, f, o) {
  if (!o || !o.payload) return;
  const p = o.payload;
  if (o.type === 'turn_context') { if (p.model) f.st.model = String(p.model); return; }
  if (o.type !== 'event_msg' || p.type !== 'token_count' || !p.info || !p.info.total_token_usage) return;
  const t = p.info.total_token_usage;
  const tot = [num(t.input_tokens), num(t.cached_input_tokens), num(t.output_tokens), num(t.cache_write_input_tokens)];
  const prev = f.st.prev;
  f.st.prev = tot;
  if (!claim(ctx, f, claimKeyOf('codex', o))) return;
  let d;
  if (prev && tot.every((x, i) => x >= prev[i])) d = tot.map((x, i) => x - prev[i]);
  else { const l = p.info.last_token_usage || t; d = [num(l.input_tokens), num(l.cached_input_tokens), num(l.output_tokens), num(l.cache_write_input_tokens)]; }
  if (!(d[0] || d[2])) return;
  add(f, Date.parse(o.timestamp), f.st.model || UNKNOWN, 1, Math.max(0, d[0] - d[1]), d[2], d[1], d[3]);
}
// omo·pi(senpi 계열): message(assistant).usage{input, output, cacheRead, cacheWrite}
export function foldPi(ctx, kind, f, o) {
  if (!o || o.type !== 'message' || !o.message || o.message.role !== 'assistant' || !o.message.usage) return;
  const m = o.message; const u = m.usage;
  if (!claim(ctx, f, claimKeyOf(kind, o))) return;
  const ms = typeof m.timestamp === 'number' ? m.timestamp : Date.parse(o.timestamp);
  add(f, ms, m.model, 1, num(u.input), num(u.output), num(u.cacheRead), num(u.cacheWrite));
}
// dsh: assistant/message data.usage{inputTokens, outputTokens, cache…}, 모델 data.message.source.model
export function foldDsh(ctx, f, o) {
  if (!o || o.type !== 'assistant/message' || !o.data || !o.data.usage) return;
  const u = o.data.usage; const src = (o.data.message && o.data.message.source) || {};
  const cr = num(u.cacheReadTokens ?? u.cachedInputTokens ?? u.cacheReadInputTokens);
  add(f, Number(o.time) || Date.parse(o.timestamp), src.model, 1, Math.max(0, num(u.inputTokens) - (u.cachedInputTokens != null ? cr : 0)), num(u.outputTokens), cr, num(u.cacheWriteTokens ?? u.cacheWriteInputTokens));
}

// ---------- 파일 목록 ----------
function walk(dir, want, out, depth = 0, max = 6) {
  let es; try { es = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of es) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (depth < max) walk(p, want, out, depth + 1, max); } else if (want(e.name, p)) out.push(p);
  }
  return out;
}
const statOf = (p) => { try { const s = fs.statSync(p); return { size: s.size, mtime: Math.round(s.mtimeMs) }; } catch { return null; } };
// Claude 세션 ID: <프로젝트>/<id>.jsonl 또는 <프로젝트>/<id>/subagents/agent-*.jsonl(그 세션의 하위 에이전트)
export function claudeSidOf(file) {
  const parts = file.split(/[\\/]/);
  const i = parts.lastIndexOf('subagents');
  if (i > 0) return parts[i - 1];
  return parts[parts.length - 1].replace(/\.jsonl$/i, '');
}
// Codex 스레드 ID. P435: 옛 이름 rollout-<시각>-<스레드>_<둘째>.jsonl은 앞 UUID가 스레드 ID다(Codex state_5 threads와 같게, 이 PC 43개 모두)
const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
export const codexSidOf = (file) => { const b = path.basename(file); const m = /([0-9a-f-]{36})(?:_([0-9a-f-]{36}))?\.jsonl(\.zst)?$/i.exec(b); return m && /^[0-9a-f]{8}-/i.test(m[1]) ? m[1].toLowerCase() : b; };
// rollout 파일 이름(.zst 뺌) → 그 이름의 UUID 모두(state의 스레드가 이 파일을 가졌나 볼 때)
const rolloutBase = (p) => path.basename(String(p)).replace(/\.zst$/i, '').toLowerCase();
// P435: OmO 하위 작업 기록 폴더들(<projects>/<프로젝트>/senpi-task/children/<st>/sessions/<st>). 한 하위 작업은 한 번만
export function omoChildDirs(projects) {
  const out = [];
  let ps = []; try { ps = fs.readdirSync(projects, { withFileTypes: true }); } catch { return out; }
  for (const p of ps) {
    if (!p.isDirectory()) continue;
    const kids = path.join(projects, p.name, 'senpi-task', 'children');
    let ks = []; try { ks = fs.readdirSync(kids, { withFileTypes: true }); } catch { continue; }
    for (const k of ks) {
      if (!k.isDirectory()) continue;
      const sess = path.join(kids, k.name, 'sessions');
      let ss = []; try { ss = fs.readdirSync(sess, { withFileTypes: true }); } catch { continue; }
      for (const s of ss) if (s.isDirectory()) out.push(path.join(sess, s.name));
    }
  }
  return out;
}
export const piSidOf = (file) => { const b = path.basename(file).replace(/\.jsonl$/i, ''); const i = b.lastIndexOf('_'); return i >= 0 ? b.slice(i + 1) : b; };

// 자료원 목록: 종류 → [{ key, file, sid, kind: 'jsonl'|'whole', fold }] | { error } | null(없음)
export function listSources(homes = {}) {
  const out = {};
  const jl = (n) => n.endsWith('.jsonl');
  if (homes.claude) {
    const roots = [].concat(homes.claude).filter(Boolean);
    const files = roots.flatMap((r) => walk(r, jl, [], 0, 4));
    out.claude = roots.some((r) => fs.existsSync(r)) ? { where: roots.join(';'), files: files.map((p) => ({ key: 'claude:' + p, file: p, sid: claudeSidOf(p), mode: 'jsonl' })) } : null;
  }
  if (homes.codex) {
    // P435: 보관한 대화(archived_sessions, 날짜 폴더 없이 바로 아래)도 같은 종류·같은 열쇠로
    const root = path.join(homes.codex, 'sessions');
    const arch = path.join(homes.codex, 'archived_sessions');
    const isRollout = (n) => n.startsWith('rollout-') && (n.endsWith('.jsonl') || n.endsWith('.jsonl.zst'));
    const live = walk(root, isRollout, [], 0, 4);
    const archived = walk(arch, isRollout, [], 0, 0);
    const files = [...live, ...archived];
    const ok = fs.existsSync(root) || fs.existsSync(arch);
    const list = files.map((p) => ({ key: 'codex:' + p, file: p, sid: codexSidOf(p), mode: p.endsWith('.zst') ? 'whole' : 'jsonl' }));
    // P435: rollout이 지워진 스레드는 Codex 자체 합계(state_5.sqlite)로. 있는 rollout 이름·ID를 넘겨 겹치지 않게 하고, 그 목록이 바뀌면 다시 읽는다
    const db = path.join(homes.codex, 'state_5.sqlite');
    if (ok && fs.existsSync(db)) {
      const names = files.map(rolloutBase).sort();
      list.push({ key: 'codex-state:' + db, file: db, sid: null, mode: 'codex-state', also: [db + '-wal'], have: names, extraSig: names.length + '/' + hash53(names.join('|')) });
    }
    out.codex = ok ? { where: root, files: list, archived: archived.length } : null;
  }
  for (const k of ['omo', 'pi']) {
    if (!homes[k]) continue;
    const files = walk(homes[k], jl, [], 0, 2);
    // P435: OmO 하위 작업 기록(세션 폴더 옆 projects/)
    let kids = 0;
    if (k === 'omo') for (const d of omoChildDirs(path.join(path.dirname(homes[k]), 'projects'))) for (const p of walk(d, jl, [], 0, 0)) { files.push(p); kids++; }
    out[k] = fs.existsSync(homes[k]) ? { where: homes[k], files: files.map((p) => ({ key: k + ':' + p, file: p, sid: piSidOf(p), mode: 'jsonl' })), ...(k === 'omo' ? { children: kids } : {}) } : null;
  }
  if (homes.agy) {
    const root = path.join(homes.agy, 'conversations');
    const files = walk(root, (n) => n.endsWith('.db'), [], 0, 0);
    out.agy = fs.existsSync(root) ? { where: root, files: files.map((p) => ({ key: 'agy:' + p, file: p, sid: path.basename(p, '.db'), mode: 'agy', also: [p + '-wal'] })) } : null;
  }
  if (homes.dsh) {
    const root = path.join(homes.dsh, 'sessions');
    const files = [];
    let cwds = []; try { cwds = fs.readdirSync(root); } catch {}
    for (const c of cwds) { let ids = []; try { ids = fs.readdirSync(path.join(root, c)); } catch { continue; } for (const id of ids) { const f = logFileIn(path.join(root, c, id)); if (f) files.push({ key: 'dsh:' + f, file: f, sid: id, mode: 'whole' }); } }
    out.dsh = fs.existsSync(root) ? { where: root, files } : null;
  }
  if (homes.opencode) out.opencode = fs.existsSync(homes.opencode) ? { where: homes.opencode, files: [{ key: 'opencode:' + homes.opencode, file: homes.opencode, sid: null, mode: 'opencode', also: [homes.opencode + '-wal'] }] } : null;
  if (homes.hermes) { const db = path.join(homes.hermes, 'state.db'); out.hermes = fs.existsSync(db) ? { where: db, files: [{ key: 'hermes:' + db, file: db, sid: null, mode: 'hermes', also: [db + '-wal'] }] } : null; }
  return out;
}

// ---------- 통째로 읽는 것 ----------
// 작은 protobuf 읽개: 버퍼 → [[필드, 값]](값: 정수 | Buffer)
export function pbFields(buf) {
  const out = []; let i = 0;
  const vint = () => { let r = 0, s = 1; for (;;) { if (i >= buf.length) throw new Error('pb'); const b = buf[i++]; r += (b & 0x7f) * s; s *= 128; if (!(b & 0x80)) break; } return r; };
  while (i < buf.length) {
    const key = vint(); const fno = Math.floor(key / 8), w = key % 8;
    if (w === 0) out.push([fno, vint()]);
    else if (w === 1) { i += 8; out.push([fno, null]); }
    else if (w === 5) { i += 4; out.push([fno, null]); }
    else if (w === 2) { const n = vint(); if (i + n > buf.length) throw new Error('pb'); out.push([fno, buf.subarray(i, i + n)]); i += n; }
    else throw new Error('pb');
  }
  return out;
}
const pbGet = (fs_, no) => { const x = fs_.find((f) => f[0] === no); return x ? x[1] : undefined; };
// AGY 대화 하나(conversations/<id>.db): 생성(gen_metadata)마다 1.4 = 토큰(2 입력, 3 출력, 5 캐시 읽기), 1.21 모델 이름(없으면 1.19 ID),
//   1.20 이름표 last_step_index → 그 단계(steps.metadata 1.1 초)의 시각. 단계 시각이 없으면 파일 시각
export function readAgyDb(file, mtimeMs = Date.now()) {
  if (!DatabaseSync) throw new Error('node:sqlite 없음');
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    try { db.exec('PRAGMA busy_timeout = 500'); } catch {}
    const stepAt = new Map();
    try {
      for (const r of db.prepare('SELECT idx, metadata FROM steps').iterate()) {
        try { const m = pbGet(pbFields(Buffer.from(r.metadata || [])), 1); const s = m ? pbGet(pbFields(m), 1) : null; if (s) stepAt.set(Number(r.idx), s * 1000); } catch {}
      }
    } catch {}
    const rows = [];
    for (const r of db.prepare('SELECT idx, data FROM gen_metadata ORDER BY idx').iterate()) {
      let top; try { top = pbFields(Buffer.from(r.data || [])); } catch { continue; }
      const one = pbGet(top, 1); if (!one || !Buffer.isBuffer(one)) continue;
      let f1; try { f1 = pbFields(one); } catch { continue; }
      const u = pbGet(f1, 4); if (!u || !Buffer.isBuffer(u)) continue;
      let uf; try { uf = pbFields(u); } catch { continue; }
      const str = (no) => { const b = pbGet(f1, no); return Buffer.isBuffer(b) ? b.toString('utf8') : null; };
      let step = null;
      for (const [no, v] of f1) {
        if (no !== 20 || !Buffer.isBuffer(v)) continue;
        try { const kv = pbFields(v); const k = pbGet(kv, 1); if (Buffer.isBuffer(k) && k.toString() === 'last_step_index') { const val = pbGet(kv, 2); step = Number(Buffer.isBuffer(val) ? val.toString() : val); } } catch {}
      }
      let at = step != null && stepAt.has(step) ? stepAt.get(step) : null;
      if (at == null) { for (let s = step ?? 0; s >= 0 && at == null; s--) if (stepAt.has(s)) at = stepAt.get(s); }
      rows.push({ at: at ?? mtimeMs, model: str(21) || str(19) || UNKNOWN, in: num(pbGet(uf, 2)), out: num(pbGet(uf, 3)), cr: num(pbGet(uf, 5)) });
    }
    return rows;
  } finally { try { db.close(); } catch {} }
}
// opencode 저장소: session_message(assistant).data{model.id, tokens{input, output, reasoning, cache{read, write}}}. 옛 꼴(message 표, data.modelID)도 본다
export function readOpencodeDb(file) {
  if (!DatabaseSync) throw new Error('node:sqlite 없음');
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    try { db.exec('PRAGMA busy_timeout = 500'); } catch {}
    const tables = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name));
    const q = tables.has('session_message') ? "SELECT session_id, time_created, data FROM session_message WHERE type = 'assistant'"
      : tables.has('message') ? 'SELECT session_id, time_created, data FROM message' : null;
    if (!q) throw new Error('opencode 표를 못 찾음');
    const rows = [];
    for (const r of db.prepare(q).iterate()) {
      const d = parse(r.data); if (!d || !d.tokens || (d.role && d.role !== 'assistant')) continue;
      const t = d.tokens; const c = t.cache || {};
      const model = (d.model && (d.model.id || d.model.modelID)) || d.modelID || UNKNOWN;
      rows.push({ sid: r.session_id, at: Number(r.time_created) || (d.time && d.time.created) || 0, model, in: num(t.input), out: num(t.output) + num(t.reasoning), cr: num(c.read), cw: num(c.write) });
    }
    return rows;
  } finally { try { db.close(); } catch {} }
}
// Hermes state.db: session_model_usage(세션×모델 합, 응답 수 api_call_count, 시각 last_seen 초). 표가 없으면 sessions(세션 하나 = 모델 하나)
export function readHermesDb(file) {
  if (!DatabaseSync) throw new Error('node:sqlite 없음');
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    try { db.exec('PRAGMA busy_timeout = 500'); } catch {}
    const tables = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name));
    const rows = [];
    if (tables.has('session_model_usage')) {
      for (const r of db.prepare('SELECT u.session_id sid, u.model, u.api_call_count n, u.input_tokens i, u.output_tokens o, u.cache_read_tokens cr, u.cache_write_tokens cw, COALESCE(u.last_seen, u.first_seen, s.started_at) at FROM session_model_usage u LEFT JOIN sessions s ON s.id = u.session_id').iterate()) {
        rows.push({ sid: r.sid, at: Number(r.at) * 1000, model: r.model || UNKNOWN, n: num(r.n), in: num(r.i), out: num(r.o), cr: num(r.cr), cw: num(r.cw) });
      }
    } else if (tables.has('sessions')) {
      for (const r of db.prepare('SELECT id sid, model, api_call_count n, input_tokens i, output_tokens o, cache_read_tokens cr, started_at at FROM sessions').iterate()) {
        rows.push({ sid: r.sid, at: Number(r.at) * 1000, model: r.model || UNKNOWN, n: num(r.n), in: num(r.i), out: num(r.o), cr: num(r.cr), cw: 0 });
      }
    } else throw new Error('Hermes 표를 못 찾음');
    return rows;
  } finally { try { db.close(); } catch {} }
}

// P435: Codex state_5.sqlite threads 중 rollout이 없는 스레드 → [{ sid, at, model, tot }]. have = 있는 rollout 파일 이름(.zst 뺀 소문자).
//   rollout_path의 파일 이름이 have에 있거나, 스레드 ID가 있는 rollout 이름의 UUID 가운데 하나면 뺀다(rollout 몫과 겹치지 않게). tokens_used 0은 뺀다
export function readCodexStateDb(file, have = []) {
  if (!DatabaseSync) throw new Error('node:sqlite unavailable');
  const names = new Set(have);
  const ids = new Set();
  for (const n of have) for (const m of String(n).match(UUID_RE) || []) ids.add(m.toLowerCase());
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    try { db.exec('PRAGMA busy_timeout = 500'); } catch {}
    const cols = new Set(db.prepare('PRAGMA table_info(threads)').all().map((r) => r.name));
    if (!cols.has('tokens_used') || !cols.has('rollout_path')) throw new Error('Codex threads table has an unexpected shape');
    const rows = [];
    for (const r of db.prepare('SELECT id, rollout_path, tokens_used, created_at' + (cols.has('model') ? ', model' : '') + ' FROM threads WHERE tokens_used > 0').iterate()) {
      const id = String(r.id || '').toLowerCase();
      if (!id || ids.has(id) || names.has(rolloutBase(r.rollout_path || ''))) continue;
      const c = Number(r.created_at);
      rows.push({ sid: id, at: c > 1e12 ? c : c * 1000, model: r.model || null, tot: num(r.tokens_used) });
    }
    return rows;
  } finally { try { db.close(); } catch {} }
}

// ---------- 한 번 고치기 ----------
// 캐시 꼴 검사: 깨졌거나 옛 꼴이면 빈 캐시(판을 넘어뜨리지 않고 처음부터 다시 짓는다)
export function validCache(c) {
  if (!c || typeof c !== 'object' || c.v !== CACHE_VERSION || !c.files || typeof c.files !== 'object' || Array.isArray(c.files)) return emptyCache();
  for (const [k, f] of Object.entries(c.files)) {
    if (!f || typeof f !== 'object' || !TOKEN_KINDS.includes(f.k) || !f.d || typeof f.d !== 'object' || (f.h && !Array.isArray(f.h))) { delete c.files[k]; continue; }
    if (!Number.isFinite(f.pos)) f.pos = 0;
    if (!f.st || typeof f.st !== 'object') f.st = {};
  }
  if (!c.src || typeof c.src !== 'object') c.src = {};
  // P435: Codex 옛 이름(<스레드>_<둘째>)의 세션 ID를 새 규칙으로(토큰 합은 그대로, 세션 수만)
  for (const [k, f] of Object.entries(c.files)) if (f.k === 'codex' && !f.of && k.startsWith('codex:')) f.sid = codexSidOf(k.slice(6));
  return c;
}
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
// homes: 종류 → 폴더(listSources). 최근에 바뀐 파일부터 읽는다(처음 읽기가 길어도 최근 것이 먼저 보이게).
// o: { onProgress({ done, total }), onPartial(캐시: 중간 합을 보일 때, partialEveryMs마다), onSave(캐시: saveEveryMs마다 중간 저장),
//      shouldStop()(파일 사이에 본다: 참이면 멈추고 stopped), sliceMs·pauseMs(이만큼 일하고 이만큼 쉰다: 디스크·CPU를 다 쓰지 않게), now }
// → { cache, changed, files, ms, stopped }
export async function scanAll(cache, homes, o = {}) {
  const { onProgress = null, onPartial = null, onSave = null, shouldStop = () => false, now = Date.now(), sliceMs = 200, pauseMs = 40, partialEveryMs = 2000, saveEveryMs = 15000 } = o;
  const t0 = Date.now();
  const c = validCache(cache);
  const ctx = { seen: seenOf(c), omoRoot: omoRootOf(homes.omo) };
  const lists = listSources(homes);
  const all = [];
  let changed = false;
  for (const k of TOKEN_KINDS) {
    const l = lists[k];
    if (l === undefined) { c.src[k] = { status: 'off' }; continue; }
    if (l === null) { c.src[k] = { status: 'none' }; }
    else {
      // P435: 자료원 상태에 보관 대화 수(Codex)·하위 작업 기록 수(OmO). 파일 수에는 Codex 자체 합계 DB를 넣지 않는다
      c.src[k] = { status: 'ok', where: l.where, files: l.files.filter((s) => s.mode !== 'codex-state').length, ...(l.archived != null ? { archived: l.archived } : {}), ...(l.children != null ? { children: l.children } : {}) };
      for (const s of l.files) all.push({ ...s, k, stat: statOf(s.file) });
    }
    // 없어진 파일(그 종류의 폴더째 없어진 것도)의 몫은 뺀다
    const keep = new Set(l ? l.files.map((s) => s.key) : []);
    for (const [key, f] of Object.entries(c.files)) {
      if (f.k !== k) continue;
      const owner = f.of || key;
      if (!keep.has(owner)) { resetFile(ctx, f); delete c.files[key]; changed = true; }
    }
  }
  all.sort((a, b) => ((b.stat && b.stat.mtime) || 0) - ((a.stat && a.stat.mtime) || 0));
  let done = 0; let stopped = false;
  let sliceAt = Date.now(), partAt = Date.now(), saveAt = Date.now(), tickAt = 0;
  for (const s of all) {
    if (shouldStop()) { stopped = true; break; }
    try { if (await scanOne(c, ctx, s)) changed = true; }
    catch (e) { c.src[s.k] = { ...c.src[s.k], status: c.src[s.k].files > 1 ? 'ok' : 'error', error: String((e && e.message) || e).slice(0, 200) }; }
    done++;
    const t = Date.now();
    if (onProgress && (done === all.length || t - tickAt > 250)) { tickAt = t; onProgress({ done, total: all.length }); }
    if (onPartial && changed && t - partAt > partialEveryMs && done < all.length) { partAt = t; onPartial(c, { done, total: all.length }); }
    if (onSave && changed && t - saveAt > saveEveryMs) { saveAt = t; onSave(c); }
    if (t - sliceAt > sliceMs) { if (pauseMs > 0) await pause(pauseMs); else await pause(0); sliceAt = Date.now(); }
  }
  // u50e611: OmO가 응답을 가져간 Claude 파일은 다시 읽는다(가져간 응답은 건너뛴다). 멈췄으면 redo 표시가 남아 다음에 한다
  if (!stopped) {
    const byKey = new Map(all.map((s) => [s.key, s]));
    for (const [key, f] of Object.entries(c.files)) {
      if (!f.st || !f.st.redo || !byKey.has(key)) continue;
      try { if (await scanOne(c, ctx, byKey.get(key))) changed = true; } catch {}
    }
  }
  c.at = now;
  return { cache: c, changed, files: all.length, done, ms: Date.now() - t0, stopped };
}

async function scanOne(c, ctx, s) {
  const st = s.stat || statOf(s.file); if (!st) return false;
  const also = (s.also || []).map(statOf).filter(Boolean);
  const sig = also.reduce((a, x) => a + ':' + x.size + '/' + x.mtime, '') + (s.extraSig ? '|' + s.extraSig : '');
  let f = c.files[s.key];
  if (!f) f = c.files[s.key] = { k: s.k, sid: s.sid, size: 0, mtime: 0, pos: 0, sig: '', st: {}, d: {}, h: [] };
  const redo = !!(f.st && f.st.redo);
  if (f.size === st.size && f.mtime === st.mtime && (f.sig || '') === sig && !redo) return false;
  if (s.mode === 'jsonl') {
    // 줄었거나 옛 시각으로 바뀐 파일(다른 파일로 바뀜)과 OmO가 응답을 가져간 Claude 파일(redo)은 그 몫을 지우고 처음부터
    if (st.size < f.pos || (f.mtime && st.mtime < f.mtime) || redo) resetFile(ctx, f);
    if (s.k === 'claude' && f.st.first == null) { const v = claudeFirstOf(s.file, st.size); if (v) f.st.first = v; }
    const fold = s.k === 'claude' ? (o) => foldClaude(ctx, f, o) : s.k === 'codex' ? (o) => foldCodex(ctx, f, o) : (o) => foldPi(ctx, s.k, f, o);
    const needles = s.k === 'claude' ? ['"usage"'] : s.k === 'codex' ? ['"token_count"', '"turn_context"'] : ['"usage"'];
    f.pos = readLines(s.file, f.pos, st.size, (l) => fold(parse(l)), needles);
  } else if (s.mode === 'whole' && s.k === 'codex') {
    resetFile(ctx, f);
    await streamZstLines(s.file, (l) => foldCodex(ctx, f, parse(l)), ['"token_count"', '"turn_context"']);
  } else if (s.mode === 'whole') {
    // dsh: 작은 기록(zstd 프레임 여럿, dsh.mjs decodeFrames)
    resetFile(ctx, f);
    const text = decodeFrames(fs.readFileSync(s.file));
    if (text == null) throw new Error('zstd를 풀 수 없음');
    for (const l of text.split('\n')) if (l && l.includes('"assistant/message"')) foldDsh(ctx, f, parse(l));
  } else if (s.mode === 'agy') {
    resetFile(ctx, f);
    for (const r of readAgyDb(s.file, st.mtime)) add(f, r.at, r.model, 1, r.in, r.out, r.cr, 0);
  } else if (s.mode === 'codex-state') {
    // P435: 스레드마다 자리(열쇠 codex-state:<스레드>)를 다시 만든다. 합계만(여섯째 칸), 응답 수 0, 날 = 스레드를 만든 날
    const rows = readCodexStateDb(s.file, s.have || []);
    for (const key of Object.keys(c.files)) if (c.files[key].k === 'codex' && c.files[key].of === s.key) delete c.files[key];
    for (const r of rows) {
      const g = (c.files['codex-state:' + r.sid] ||= { k: 'codex', sid: r.sid, of: s.key, del: true, d: {} });
      add(g, r.at, DELETED_MODEL, 0, 0, 0, 0, 0, r.tot);
    }
  } else if (s.mode === 'opencode' || s.mode === 'hermes') {
    // 저장소 하나에 세션 여럿: 세션마다 자리(열쇠 <종류>:<세션>)를 다시 만든다
    const rows = s.mode === 'opencode' ? readOpencodeDb(s.file) : readHermesDb(s.file);
    for (const key of Object.keys(c.files)) if (c.files[key].k === s.k && c.files[key].of === s.key) delete c.files[key];
    for (const r of rows) {
      const key = s.k + ':' + r.sid;
      const g = (c.files[key] ||= { k: s.k, sid: r.sid, of: s.key, d: {} });
      add(g, r.at, r.model, r.n ?? 1, r.in, r.out, r.cr, r.cw);
    }
  }
  f.size = st.size; f.mtime = st.mtime; f.sig = sig;
  return true;
}

// ---------- 보기 ----------
export const PERIODS = ['today', 'd7', 'd30', 'all'];
const PERIOD_DAYS = { today: 1, d7: 7, d30: 30, all: Infinity };
// only: P435 합계만 있는 몫(나눔 없음). sum에는 들고, in·out·cr·cw(그래서 히트율)에는 들지 않는다
const zero = () => ({ n: 0, in: 0, out: 0, cr: 0, cw: 0, only: 0, sum: 0, s: 0 });
const addTo = (a, v) => { const o = v[5] || 0; a.n += v[0]; a.in += v[1]; a.out += v[2]; a.cr += v[3]; a.cw += v[4]; a.only += o; a.sum += v[1] + v[2] + v[3] + v[4] + o; };
const totOf = (v) => v[1] + v[2] + v[3] + v[4] + (v[5] || 0);
// 오늘부터 거꾸로 n일의 날짜
export function lastDays(now, n) { const out = []; const d = new Date(now); d.setHours(12, 0, 0, 0); for (let i = 0; i < n; i++) { out.push(dayOf(d.getTime())); d.setDate(d.getDate() - 1); } return out; }
// 캐시 → { periods: { today|d7|d30|all: { total, kinds: [{ kind, total, models: [{ model, …합 }] }] } }, daily: { days(옛날부터), kinds: { 종류: [합…] } }, src }
// P426: 일별은 적어도 dailyDays(30)칸, 기록이 그보다 오래면 가장 옛 날부터 오늘까지(DAILY_MAX일까지). 창이 7일·30일은 끝에서 잘라 쓰고 전체는 주·달로 묶는다
export const DAILY_MAX = 800;
export function viewOf(cache, now = Date.now(), dailyDays = 30) {
  const sets = {};
  for (const p of PERIODS) sets[p] = new Set(PERIOD_DAYS[p] === Infinity ? [] : lastDays(now, PERIOD_DAYS[p]));
  const acc = {}; const sess = {};
  for (const p of PERIODS) { acc[p] = {}; sess[p] = { all: new Set(), kind: {}, model: {} }; }
  // u50e611: OmO의 Claude 세션(그 sid의 파일 하나라도 isOmoClaude)은 종류 omo로 센다
  const omoSids = new Set();
  for (const f of Object.values(cache.files || {})) if (f.k === 'claude' && isOmoClaude(f)) omoSids.add(f.sid);
  const kindOf = (f) => (f.k === 'claude' && omoSids.has(f.sid) ? 'omo' : f.k);
  let first = null;
  for (const f of Object.values(cache.files || {})) if (f.d) for (const day of Object.keys(f.d)) if (/^\d{4}-\d{2}-\d{2}$/.test(day) && (first == null || day < first)) first = day;
  const today = dayOf(now);
  const span = first && first < today ? Math.round((Date.parse(today + 'T12:00:00Z') - Date.parse(first + 'T12:00:00Z')) / 86400000) + 1 : 0;
  const days = lastDays(now, Math.min(DAILY_MAX, Math.max(dailyDays, span))).reverse();
  const dayIx = new Map(days.map((d, i) => [d, i]));
  const daily = {};
  for (const f of Object.values(cache.files || {})) {
    if (!f.d) continue;
    const fk = kindOf(f);
    for (const [day, models] of Object.entries(f.d)) {
      for (const p of PERIODS) {
        if (PERIOD_DAYS[p] !== Infinity && !sets[p].has(day)) continue;
        const ka = (acc[p][fk] ||= {});
        const sid = f.k + ':' + (f.sid || '');
        sess[p].all.add(sid); (sess[p].kind[fk] ||= new Set()).add(sid);
        for (const [m, v] of Object.entries(models)) { addTo((ka[m] ||= zero()), v); (sess[p].model[fk + '\n' + m] ||= new Set()).add(sid); }
      }
      if (dayIx.has(day)) {
        // P435: 지워진 Codex 대화의 합계만 몫은 일별 막대에서 따로 쌓는다(DELETED_SERIES)
        for (const [m, v] of Object.entries(models)) { const key = m === DELETED_MODEL ? DELETED_SERIES : fk; const arr = (daily[key] ||= new Array(days.length).fill(0)); arr[dayIx.get(day)] += totOf(v); }
      }
    }
  }
  const periods = {};
  for (const p of PERIODS) {
    const total = zero();
    const kinds = [];
    for (const k of TOKEN_KINDS) {
      const ka = acc[p][k]; if (!ka) continue;
      const kt = zero();
      const models = Object.entries(ka).map(([model, v]) => { addTo(kt, [v.n, v.in, v.out, v.cr, v.cw, v.only]); return { model, ...v, s: (sess[p].model[k + '\n' + model] || new Set()).size, ...(model === DELETED_MODEL ? { deleted: true } : {}) }; }).sort((a, b) => (a.deleted ? 1 : 0) - (b.deleted ? 1 : 0) || b.sum - a.sum || b.n - a.n);
      kt.s = (sess[p].kind[k] || new Set()).size;
      addTo(total, [kt.n, kt.in, kt.out, kt.cr, kt.cw, kt.only]);
      kinds.push({ kind: k, total: kt, models });
    }
    total.s = sess[p].all.size;
    kinds.sort((a, b) => b.total.sum - a.total.sum);
    periods[p] = { total, kinds };
  }
  // P435: 자료원 상태에 지워진 Codex 대화 수(Codex 자체 합계로 채운 스레드)
  const src = { ...(cache.src || {}) };
  let deleted = 0; for (const f of Object.values(cache.files || {})) if (f.del) deleted++;
  if (src.codex && deleted) src.codex = { ...src.codex, deleted };
  return { periods, daily: { days, kinds: daily }, src };
}
