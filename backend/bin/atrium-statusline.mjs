#!/usr/bin/env node
// P211: 판이 띄운 Claude Code·AGY의 상태 줄 명령(statusLine command). 판 데이터 폴더 plugin/에 복사해 부른다(판 코드 폴더를 import하지 않는다).
// 1) 하네스가 표준 입력으로 준 JSON에서 사용량(Claude: rate_limits, AGY: quota·credit 칸)만 골라 판에 알린다(POST /branch/usage-report, 세션 토큰).
// 2) 같은 입력으로 사용자의 상태 줄 명령을 돌려 그 출력을 바이트 그대로 내보낸다. 사용자 명령이 없거나 실패하거나 시간을 넘기면 판의 짧은 기본 줄.
// 상태 줄은 자주 불린다. 늘 0으로 끝나고, 판에 알리기는 기다리되 짧게 끊는다(하네스를 막지 않는다).
// P428: Claude는 판에 먼저 알리고(700ms까지) 판이 돌려준 같은 계정의 가장 새 값(line)을 입력의 rate_limits에 합쳐 사용자 명령에 넘긴다(세션마다 같은 값).
//   판이 없거나 늦으면 입력 그대로. 입력이 시계 칸(cost.total_duration_ms)만 다르면 사용자 명령을 다시 돌리지 않고 지난 출력을 낸다(판이 주는 refreshInterval로 쉬는 세션도 불리므로)
// 쓰는 법: atrium-statusline.mjs <claude|agy> [--user-settings <파일>] [--user-cmd-b64 <base64>] [--default line|none]
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const argv = process.argv.slice(2);
const kind = argv[0] === 'agy' ? 'agy' : 'claude';
const flags = {};
for (let i = 1; i < argv.length; i++) if (argv[i].startsWith('--')) { flags[argv[i].slice(2)] = argv[i + 1] ?? ''; i++; }
const env = process.env;
// P449: 원격 기계에서는 판이 쓴 포트 파일(ATRIUM_PORT_FILE)이 먼저다(atrium-child.mjs와 같다)
if (env.ATRIUM_PORT_FILE) { try { const p = fs.readFileSync(env.ATRIUM_PORT_FILE, 'utf8').trim(); if (/^\d{2,5}$/.test(p)) env.ATRIUM_PORT = p; } catch {} }
const USER_MS = Math.max(100, Number(env.ATRIUM_STATUSLINE_TIMEOUT_MS) || 2500);
const POST_MS = 700;
const RESET_TOL_S = 5 * 60; // 한 창으로 볼 리셋 차이(usage.mjs RESET_TOL_MS와 같다)
const CACHE_MAX_MS = 5 * 60 * 1000; // 지난 출력을 다시 쓰는 최대 시간(사용자가 상태 줄 스크립트를 고쳐도 이 안에 따라간다)

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const num = (v) => typeof v === 'number' && Number.isFinite(v);

// 사용자 상태 줄 명령: --user-cmd-b64(띄울 때 판이 정한 것)가 먼저, 없으면 --user-settings 파일의 statusLine(읽기만, 부를 때마다 읽어 사용자가 바꾼 것을 따른다)
export function userCommandOf(f = flags, read = (p) => fs.readFileSync(p, 'utf8')) {
  let cmd = '';
  if (f['user-cmd-b64']) { try { cmd = Buffer.from(f['user-cmd-b64'], 'base64').toString('utf8'); } catch { cmd = ''; } }
  else if (f['user-settings']) {
    try {
      const sl = JSON.parse(read(f['user-settings'])).statusLine;
      if (isObj(sl) && sl.enabled !== false && (!sl.type || sl.type === 'command') && typeof sl.command === 'string') cmd = sl.command;
    } catch { cmd = ''; }
  }
  cmd = String(cmd || '').trim();
  return cmd && !cmd.includes('atrium-statusline') ? cmd : null; // 판의 명령을 다시 부르지 않는다
}

// 판에 알릴 것(값 일부만): Claude는 rate_limits와 모델 이름, AGY는 quota·credit·plan 칸과 모델 이름
export function reportOf(k, j) {
  if (!isObj(j)) return null;
  const model = isObj(j.model) ? { id: j.model.id ?? null, display_name: j.model.display_name ?? null, ...(typeof j.model.effort === 'string' ? { effort: j.model.effort } : {}) } : typeof j.model === 'string' ? { id: j.model, display_name: null } : null; // k14: AGY effort(판의 지금 모델)
  if (k === 'claude') return isObj(j.rate_limits) ? { rate_limits: j.rate_limits, model } : null;
  const pick = Object.fromEntries(Object.entries(j).filter(([key]) => /quota|credit|plan|tier|limit/i.test(key) && !/mail|token|key/i.test(key))); // 계정 메일 등은 보내지 않는다
  const conv = k === 'agy' && typeof j.conversation_id === 'string' && /^[0-9a-f-]{36}$/i.test(j.conversation_id) ? j.conversation_id.toLowerCase() : null;
  return Object.keys(pick).length || conv ? { ...pick, model, ...(conv ? { conversation_id: conv } : {}) } : null;
}

// P428: 이 세션의 Claude 계정(판이 계정끼리만 값을 맞춘다). 값 자체(키·토큰)는 보내지 않는다: 설정 폴더, 게이트웨이 origin, OAuth 토큰 해시 앞 8자, API 키 여부
export function accountOf(e = env, home = os.homedir()) {
  let base = null;
  if (e.ANTHROPIC_BASE_URL) { try { base = new URL(e.ANTHROPIC_BASE_URL).origin.toLowerCase(); } catch { base = 'invalid'; } }
  const oauth = e.CLAUDE_CODE_OAUTH_TOKEN ? crypto.createHash('sha256').update(String(e.CLAUDE_CODE_OAUTH_TOKEN)).digest('hex').slice(0, 8) : null;
  return { dir: e.CLAUDE_CONFIG_DIR ? path.resolve(e.CLAUDE_CONFIG_DIR) : path.join(home, '.claude'), base, oauth, api: !!(e.ANTHROPIC_API_KEY || e.ANTHROPIC_AUTH_TOKEN) };
}

// P428: 입력의 rate_limits에 판의 값(line, 같은 모양, 리셋 전 창만)을 합친다. 창마다 리셋이 같으면 큰 사용률(초기화권으로 내린 창 dropped는 판 값), 리셋이 다르면 판 값
//   (판은 이 세션의 값까지 합친 가장 새 값이다). 입력에 없는 창은 리셋 전이면 더한다. 칸은 입력 것을 두고 used_percentage·resets_at만 바꾼다
//   → 합친 rate_limits | null(바뀐 것 없음)
export function mergeRateLimits(input, line, nowMs = Date.now()) {
  if (!isObj(line)) return null;
  const rl = isObj(input) ? input : {};
  const out = { ...rl };
  let changed = false;
  for (const [key, b] of Object.entries(line)) {
    if (!isObj(b) || !num(b.used_percentage) || !num(b.resets_at)) continue;
    const a = isObj(rl[key]) ? rl[key] : null;
    let take = false;
    if (b.resets_at * 1000 <= nowMs) take = false;
    else if (!a || !num(a.used_percentage) || !num(a.resets_at)) take = true;
    else if (Math.abs(b.resets_at - a.resets_at) <= RESET_TOL_S) take = b.dropped ? b.used_percentage !== a.used_percentage : b.used_percentage > a.used_percentage;
    else take = true;
    if (take) { out[key] = { ...(a || {}), used_percentage: b.used_percentage, resets_at: b.resets_at }; changed = true; }
  }
  return changed ? out : null;
}

// P428: 사용자 명령 출력 다시 쓰기의 열쇠. 시계 칸(cost.total_duration_ms)만 빼고 입력이 같고 명령이 같으면 같은 열쇠
export function cacheKeyOf(cmd, j, raw) {
  let text;
  if (isObj(j)) { const c = isObj(j.cost) ? { ...j.cost } : j.cost; if (isObj(c)) delete c.total_duration_ms; text = JSON.stringify({ ...j, cost: c }); } else text = String(raw || '');
  return crypto.createHash('sha1').update(String(cmd)).update('\0').update(text).digest('hex');
}
function cacheFile() {
  if (!env.ATRIUM_DATA_DIR || !env.ATRIUM_SESSION_ID || !/^[\w-]+$/.test(env.ATRIUM_SESSION_ID)) return null;
  return path.join(env.ATRIUM_DATA_DIR, 'tmp', 'statusline', env.ATRIUM_SESSION_ID + '.json');
}
export function readCache(file, key, now = Date.now()) {
  if (!file) return null;
  try { const c = JSON.parse(fs.readFileSync(file, 'utf8')); return c && c.key === key && num(c.at) && now - c.at >= 0 && now - c.at < CACHE_MAX_MS ? Buffer.from(String(c.out || ''), 'base64') : null; } catch { return null; }
}
export function writeCache(file, key, out, now = Date.now(), meter = null) {
  if (!file) return;
  try { fs.mkdirSync(path.dirname(file), { recursive: true }); const part = `${file}.${process.pid}`; fs.writeFileSync(part, JSON.stringify({ key, at: now, out: Buffer.from(out).toString('base64'), ...(meter ? { meter } : {}) })); try { fs.renameSync(part, file); } catch { fs.rmSync(part, { force: true }); } } catch {} // 읽는 쪽이 쓰다 만 것을 보지 않게
}

// 판의 읽기 화면이 그릴 값만 고른다: { used, size, pct, cost } | null(하나도 없으면)
export function meterOf(j, k = kind) {
  if (!isObj(j)) return null;
  const w = isObj(j.context_window) ? j.context_window : {}, u = isObj(w.current_usage) ? w.current_usage : null, v = {};
  if (num(w.context_window_size)) v.size = w.context_window_size;
  if (num(w.used_percentage)) v.pct = w.used_percentage;
  if (u) v.used = (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0);
  if (isObj(j.cost) && num(j.cost.total_cost_usd)) v.cost = j.cost.total_cost_usd;
  if (k === 'agy' && typeof j.conversation_id === 'string' && /^[0-9a-f-]{36}$/i.test(j.conversation_id)) v.conv = j.conversation_id.toLowerCase(); // 읽기 화면이 /new 뒤의 대화를 따라간다
  return Object.keys(v).length ? v : null;
}

// 판의 짧은 기본 줄(사용자 상태 줄이 없을 때). 색 없이
export function defaultLine(k, j) {
  if (!isObj(j)) return '';
  const parts = [];
  const name = isObj(j.model) ? j.model.display_name || j.model.id : typeof j.model === 'string' ? j.model : null;
  if (name) parts.push(String(name));
  const rl = isObj(j.rate_limits) ? j.rate_limits : {};
  const u = [];
  if (isObj(rl.five_hour) && num(rl.five_hour.used_percentage)) u.push('5h ' + Math.round(rl.five_hour.used_percentage) + '%');
  if (isObj(rl.seven_day) && num(rl.seven_day.used_percentage)) u.push('1W ' + Math.round(rl.seven_day.used_percentage) + '%');
  if (u.length) parts.push(u.join(' '));
  return parts.join(' · ');
}

// 사용자 명령을 돌린다(같은 입력, 시간 상한). Windows에서 Git Bash가 부른 것이면 그 bash로(Claude Code의 상태 줄 명령과 같은 셸), 아니면 기본 셸
function shellOf() {
  const sh = env.SHELL || '';
  if (process.platform === 'win32' && /bash(\.exe)?$/i.test(sh)) { try { if (fs.existsSync(sh)) return sh; } catch {} }
  return true;
}
export function runUser(cmd, input, ms = USER_MS) {
  return new Promise((resolve) => {
    let child;
    try { child = spawn(cmd, { shell: shellOf(), windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'], env }); } catch (e) { return resolve({ ok: false, why: 'spawn' }); }
    const out = [];
    let done = false;
    const finish = (r) => { if (done) return; done = true; clearTimeout(timer); resolve(r); };
    const timer = setTimeout(() => {
      // 시간을 넘김: 프로세스 나무째 끈다(셸 아래 node가 남지 않게)
      try { if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }); else child.kill('SIGKILL'); } catch {}
      finish({ ok: false, why: 'timeout' });
    }, ms);
    child.stdout.on('data', (d) => out.push(d));
    child.on('error', () => finish({ ok: false, why: 'spawn' }));
    child.on('close', (code) => { const stdout = Buffer.concat(out); finish(code === 0 || stdout.length ? { ok: true, stdout, code } : { ok: false, why: 'exit', code }); });
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  });
}

function token() {
  if (env.ATRIUM_SESSION_TOKEN) return env.ATRIUM_SESSION_TOKEN;
  if (!env.ATRIUM_DATA_DIR || !env.ATRIUM_SESSION_ID) return null;
  try { return fs.readFileSync(path.join(env.ATRIUM_DATA_DIR, 'sessions', env.ATRIUM_SESSION_ID + '.token'), 'utf8').trim() || null; } catch { return null; }
}
// 판에 알린다 → 판의 답(JSON) | null. P428: 답의 result.line이 그 계정의 합친 값
function post(body) {
  return new Promise((resolve) => {
    const tok = token();
    if (!env.ATRIUM_PORT || !env.ATRIUM_SESSION_ID || !tok) return resolve(null);
    const data = Buffer.from(JSON.stringify(body));
    const req = http.request({ host: '127.0.0.1', port: Number(env.ATRIUM_PORT), path: '/branch/usage-report', method: 'POST', timeout: POST_MS,
      headers: { 'content-type': 'application/json', 'content-length': data.length, authorization: 'Bearer ' + tok, 'x-mt-session': env.ATRIUM_SESSION_ID } }, (res) => {
      const got = [];
      res.on('data', (d) => got.push(d));
      res.on('end', () => { if (res.statusCode !== 200) return resolve(null); try { resolve(JSON.parse(Buffer.concat(got).toString('utf8'))); } catch { resolve(null); } });
      res.on('error', () => resolve(null));
    });
    req.on('timeout', () => req.destroy());
    req.on('error', () => resolve(null));
    req.end(data);
  });
}
const within = (p, ms) => Promise.race([p, new Promise((res) => { const t = setTimeout(() => res(null), ms); if (t.unref) t.unref(); })]);

// 입력 모양(키 이름과 값의 형만, 값은 남기지 않는다). ATRIUM_STATUSLINE_SHAPE=<파일>이면 그 파일에 쓴다(AGY 입력 확인용)
export function shapeOf(v, depth = 0) {
  if (v === null) return null;
  if (Array.isArray(v)) return depth > 5 ? 'array' : [v.length ? shapeOf(v[0], depth + 1) : 'empty'];
  if (isObj(v)) return depth > 5 ? 'object' : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, shapeOf(x, depth + 1)]));
  return typeof v;
}

async function main() {
  const chunks = [];
  for await (const c of process.stdin) chunks.push(c);
  const raw = Buffer.concat(chunks);
  let j = null;
  try { j = JSON.parse(raw.toString('utf8')); } catch {}
  if (env.ATRIUM_STATUSLINE_SHAPE) { try { fs.writeFileSync(env.ATRIUM_STATUSLINE_SHAPE, JSON.stringify(shapeOf(j), null, 2)); } catch {} }
  const rep = reportOf(kind, j);
  let input = raw;
  let posting = Promise.resolve(null);
  if (kind === 'claude') {
    // P428: 판에 먼저 알리고(POST_MS까지) 판의 값을 입력에 합친다. 입력에 rate_limits가 없어도 묻는다(판 값으로 채운다)
    const acct = accountOf();
    const res = isObj(j) ? await within(post({ kind, input: rep || { rate_limits: null, model: reportOf('claude', { ...j, rate_limits: {} })?.model ?? null }, account: acct }), POST_MS) : null;
    const line = !acct.api && isObj(res) && isObj(res.result) ? res.result.line : null;
    const m = line ? mergeRateLimits(j.rate_limits, line) : null;
    if (m) { j = { ...j, rate_limits: m }; input = Buffer.from(JSON.stringify(j)); }
  } else posting = rep ? post({ kind, input: rep }) : posting;
  const cmd = userCommandOf();
  let r = null;
  const file = cacheFile();
  if (!cmd && file) writeCache(file, '', '', Date.now(), meterOf(j)); // 사용자 명령이 없어도 읽기 화면의 값은 남긴다
  if (cmd) {
    // 마지막 출력은 판의 읽기 화면도 읽는다(src/read-view.mjs). 다시 쓰기는 Claude만(AGY는 늘 새로 돌린다)
    const key = file ? cacheKeyOf(cmd, j, input) : null;
    const hit = file && kind === 'claude' ? readCache(file, key) : null;
    if (hit) r = { ok: true, stdout: hit };
    else { r = await runUser(cmd, input); if (file && r.ok) writeCache(file, key, r.stdout, Date.now(), meterOf(j)); }
  }
  if (r && r.ok) process.stdout.write(r.stdout);
  else if (flags.default !== 'none') process.stdout.write(defaultLine(kind, j));
  await within(posting, POST_MS);
}

if (path.resolve(process.argv[1] || '').toLowerCase() === path.resolve(fileURLToPath(import.meta.url)).toLowerCase()) {
  main().catch(() => {}).finally(() => process.exit(0));
}
