// P314: 구독 사용량 탐침. 판 값(상태 줄·rollout)이 낡으면 하네스 자신의 사용량 명령을 한 번 불러 채운다(P311 조사).
// 자격 증명은 하네스가 쓰고 판은 출력만 읽는다(로그인·키 파일은 열지 않는다):
// - Codex: codex app-server(stdio JSON-RPC) initialize → initialized → account/rateLimits/read (약 1~2초, JSON)
// - Claude 요금제(P414): claude auth status --json에서 요금제 칸만(계정 정보는 버린다). P432: 이름은 Claude Code 전역 설정 파일의 planDisplayName 한 칸을 먼저 쓴다
// - Claude: claude -p --output-format json에 표준 입력으로 /usage(모델 턴 없음, 비용 0, 2026-12-21 실측 num_turns 0·토큰 0). 사용자 훅·플러그인·MCP를 끈 판 설정으로 띄우고
//   대화를 남기지 않는다(--no-session-persistence). 판 데이터 아래 고정 폴더를 작업 폴더로 쓰고, Claude Code가 만든 빈 프로젝트 폴더는 치운다.
//   /usage를 인자가 아니라 표준 입력으로 넣는다: MSYS 셸·.cmd 감싸개가 빗금 인자를 경로로 바꾸면 물음으로 들어가 모델 턴이 돈다(Logos 실측). 턴이 돌면 버린다
// - AGY(usage-rework): agy usage --output-format json(공식 명령, 모델 턴 0). 키 변수를 뺀 환경, 판 데이터 아래 격리 HOME(Windows 로그인은 OS 키 보관소라
//   읽힌다, 그 실행의 기록은 격리 폴더에 남아 사용자 agy 대화 목록에 섞이지 않는다, 2026-12-21 확인)
// 못 읽으면 { why }: missing(CLI 없음) | login | fail | format(꼴 모름) | turn(턴이 돌아 버림). 판은 마지막 값을 두고 까닭만 보인다
// - 키로만 읽히는 잔액(DeepSeek, OpenRouter): P444 판이 키 보관함(없으면 판의 환경 변수)의 DEEPSEEK_API_KEY·OPENROUTER_API_KEY를
//   node bin/atrium-balance.mjs 자식 env에만 넣는다. 판은 잔액 숫자만 읽는다
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { toMs, windowIdOf } from './usage.mjs';

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const pct = (v) => Math.max(0, Math.min(100, Math.round(v * 10) / 10));

// ---------- 출력 → 구독 값 ----------
// codex app-server account/rateLimits/read 결과 → 구독 값 | null(usage.mjs codexUsageOf와 같은 꼴, 키 이름만 camelCase)
//   full: 이 답에 없는 창은 계정에 없다. 답은 서버에서 막 읽은 계정 전체 값이고, 창 칸(primary·secondary)은 늘 있으며 없는 창은 null이다(codex-cli 0.177.4 스키마).
//   칸이 빠졌거나 창을 못 읽었거나 codex 한도가 아니면 full이 아니다(아는 창을 지우지 않는다)
export function codexProbeUsageOf(result, at = Date.now()) {
  const rl = isObj(result) && isObj(result.rateLimits) ? result.rateLimits : null;
  if (!rl) return null;
  const windows = [];
  let full = rl.limitId == null || rl.limitId === 'codex';
  for (const key of ['primary', 'secondary']) {
    const w = rl[key];
    if (w === null) continue;
    if (!isObj(w) || !num(w.usedPercent)) { full = false; continue; }
    const minutes = num(w.windowDurationMins) ? w.windowDurationMins : null;
    if (minutes == null) full = false;
    windows.push({ id: windowIdOf(minutes), minutes, usedPct: pct(w.usedPercent), resetsAt: toMs(w.resetsAt) });
  }
  if (!windows.length) return null;
  const c = isObj(rl.credits) ? rl.credits : null;
  const credits = c ? { hasCredits: !!c.hasCredits, unlimited: !!c.unlimited, balance: c.balance == null ? null : String(c.balance) } : null;
  return { provider: 'codex', source: 'probe:codex', at, windows, credits, plan: typeof rl.planType === 'string' ? rl.planType : null, model: null, ...(full ? { full: true } : {}) };
}

// Claude /usage 글의 리셋 시각("Nov 26, 6am (Asia/Seoul)", "3:50pm (Asia/Seoul)", "Nov 26 at 6:30pm") → 밀리초 | null
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
function wallOf(ms, tz) {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' });
  const p = Object.fromEntries(f.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { y: Number(p.year), mo: Number(p.month) - 1, d: Number(p.day), h: Number(p.hour) % 24, mi: Number(p.minute) };
}
// 그 시간대의 벽시계 시각 → 밀리초(시간대를 모르면 이 PC 시각)
function zoned(y, mo, d, h, mi, tz) {
  const want = Date.UTC(y, mo, d, h, mi);
  if (!tz) return new Date(y, mo, d, h, mi).getTime();
  let g = want;
  try { for (let i = 0; i < 3; i++) { const w = wallOf(g, tz); g += want - Date.UTC(w.y, w.mo, w.d, w.h, w.mi); } } catch { return new Date(y, mo, d, h, mi).getTime(); }
  return g;
}
export function parseResetText(s, now = Date.now()) {
  const m = /^(?:([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:,|\s+at)?\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*(?:\(([^)]+)\))?\s*$/i.exec(String(s || '').trim());
  if (!m) return null;
  let h = Number(m[3]); const mi = m[4] ? Number(m[4]) : 0;
  const ap = m[5] ? m[5].toLowerCase() : null;
  if (ap === 'pm' && h < 12) h += 12; if (ap === 'am' && h === 12) h = 0;
  if (h > 23 || mi > 59) return null;
  let tz = m[6] ? m[6].trim() : null;
  if (tz) { try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); } catch { tz = null; } }
  const today = tz ? wallOf(now, tz) : (() => { const d = new Date(now); return { y: d.getFullYear(), mo: d.getMonth(), d: d.getDate() }; })();
  if (m[1]) {
    const mo = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase());
    if (mo < 0) return null;
    let t = zoned(today.y, mo, Number(m[2]), h, mi, tz);
    if (t < now - 30 * 86400000) t = zoned(today.y + 1, mo, Number(m[2]), h, mi, tz); // 해가 바뀌는 때(12월에 본 1월 리셋)
    return t;
  }
  let t = zoned(today.y, today.mo, today.d, h, mi, tz);
  if (t < now - 60000) t += 86400000; // 시각만 오면 다음 그 시각
  return t;
}
// claude -p "/usage" 의 result 글 → 구독 값 | null. 줄 꼴: "Current session: 12% used · resets 3pm (Asia/Seoul)",
//   "Current week (all models): 55% used · resets Nov 26, 6am (Asia/Seoul)", "Current week (Fable): 13% used · …"(모델별 주간 → id week:<모델>).
//   used와 resets 사이의 다른 조각("· day 5 of 7")은 건너뛴다(logos 실측 2026-12-21: 그 조각 때문에 주간 줄이 통째로 빠졌다)
export function claudeProbeUsageOf(text, at = Date.now()) {
  const windows = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    const m = /^\s*Current (session|week(?:\s*\(([^)]+)\))?)\s*:\s*(\d+(?:\.\d+)?)\s*% used(?:\s*[·•](?!\s*resets\b)[^·•]*?)*(?:\s*[·•-]\s*resets\s+(.+?))?\s*$/i.exec(raw);
    if (!m) continue;
    const session = /^session$/i.test(m[1]);
    const model = !session && m[2] && !/^all models$/i.test(m[2].trim()) ? m[2].trim() : null;
    const id = session ? '5h' : model ? `week:${model}` : 'week';
    if (windows.some((w) => w.id === id)) continue;
    windows.push({ id, minutes: session ? 300 : 10080, usedPct: pct(Number(m[3])), resetsAt: m[4] ? parseResetText(m[4], at) : null });
  }
  if (!windows.length) return null;
  // usage-rework: 세션(5시간) 줄 없이 주간 줄만 있으면 5시간 창이 없다(Ultra는 5시간 한도가 없다, Logos 실측). 지금 도는 창은 판이 지우지 않는다(mergeWindow)
  if (!windows.some((w) => w.id === '5h')) windows.unshift({ id: '5h', minutes: 300, usedPct: null, resetsAt: null, state: 'none' });
  return { provider: 'claude', source: 'probe:claude', at, windows, credits: null, plan: null, model: null };
}

// P414: Claude 요금제. claude auth status --json(모델 턴 없음, 비용 0, 실측 0.4초)의 subscriptionType·planTier·authMethod만 읽는다.
//   출력에는 계정 정보(메일, 조직 이름·id)가 있으므로 원문은 들고 있지도 로그에 쓰지도 않는다. 이름 글은 영문·숫자·_- 32자까지만 받는다
const PLAN_WORDS = { pro: 'Pro', max: 'Max', team: 'Team', enterprise: 'Enterprise', free: 'Free' };
const safeWord = (v) => (typeof v === 'string' && /^[A-Za-z0-9_ -]{1,32}$/.test(v.trim()) ? v.trim().toLowerCase() : '');
const titled = (s) => PLAN_WORDS[s] || s.split(/[_\s-]+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
// 요금제 이름: planTier max_20x → "Max 20x", 그 밖은 subscriptionType(pro → "Pro"), 없으면 planTier를 낱말로 | null
export function claudePlanLabel(subscriptionType, planTier) {
  const tier = safeWord(planTier), sub = safeWord(subscriptionType);
  const m = /^max_(\d+)x$/.exec(tier);
  if (m) return `Max ${m[1]}x`;
  if (sub) return titled(sub);
  return tier ? titled(tier) : null;
}
// P432: Claude Code 시작 배너가 보이는 요금제 이름(서버가 준 표시 이름, 예 "Ultra"). 영문·숫자·공백·_.+- 32자만 받고 대소문자는 그대로 둔다 | null
export const claudeDisplayName = (v) => (typeof v === 'string' && /^[A-Za-z0-9 _.+-]{1,32}$/.test(v.trim()) && /[A-Za-z0-9]/.test(v) ? v.trim() : null);
// P432: Claude Code 전역 설정 파일 자리(Claude Code와 같은 규칙: CLAUDE_CONFIG_DIR가 있으면 그 폴더의 .claude.json, 없으면 홈의 .claude.json)
export const claudeGlobalConfigOf = (env = process.env, home = os.homedir()) => path.join((env.CLAUDE_CONFIG_DIR && String(env.CLAUDE_CONFIG_DIR).trim()) || home, '.claude.json');
// P432: 전역 설정 파일에서 oauthAccount.planDisplayName 한 칸만 꺼낸다 → 이름 | null. 파일의 다른 칸(메일, 조직, 프로젝트 등)은 이 함수 밖으로 내지 않고
//   들고 있지도 로그에 쓰지도 않는다. 자격 증명 파일(.credentials.json)은 열지 않는다
export function readClaudeDisplayName(file, readFile = (f) => fs.readFileSync(f, 'utf8')) {
  if (!file) return null;
  try { const o = JSON.parse(readFile(file)); return claudeDisplayName(isObj(o) && isObj(o.oauthAccount) ? o.oauthAccount.planDisplayName : null); } catch { return null; }
}
// claude auth status --json 출력 → { plan } | null(읽지 못함). 로그인하지 않았거나 claude.ai 구독 로그인이 아니면(API 키 등) plan: null
//   P432: displayName(전역 설정 파일의 planDisplayName, Claude Code 배너와 같은 이름)이 있으면 그것, 없으면 planTier·subscriptionType 이름
export function claudePlanOf(stdout, displayName = null) {
  let o; try { o = typeof stdout === 'string' ? JSON.parse(stdout) : stdout; } catch { return null; }
  if (!isObj(o)) return null;
  if (o.loggedIn === false) return { plan: null };
  if (typeof o.authMethod === 'string' && o.authMethod !== 'claude.ai') return { plan: null };
  return { plan: claudeDisplayName(displayName) || claudePlanLabel(o.subscriptionType, o.planTier) };
}

// 잔액 읽개(bin/atrium-balance.mjs) 출력(한 줄에 JSON 하나) → [구독 값]. 키 값은 읽개가 내지 않고 판도 받지 않는다(숫자·통화·오류 꼴만 받는다)
export const BALANCE_PROVIDERS = ['deepseek', 'openrouter'];
export function balanceEntriesOf(stdout, at = Date.now()) {
  const out = [];
  for (const line of String(stdout || '').split(/\r?\n/)) {
    let o; try { o = JSON.parse(line); } catch { continue; }
    if (!isObj(o) || !BALANCE_PROVIDERS.includes(o.provider)) continue;
    const total = Number(o.balance);
    if (!Number.isFinite(total)) continue;
    const cur = typeof o.currency === 'string' && /^[A-Z]{3}$/.test(o.currency) ? o.currency : null;
    out.push({ provider: o.provider, source: 'probe:balance', at, windows: [], credits: null, plan: null, model: null, balance: { total: Math.round(total * 100) / 100, currency: cur } });
  }
  return out;
}

// ---------- 부르개 ----------
// usage-rework: AGY가 구독 대신 키·ADC로 도는 환경 변수(Logos agy-cli.ts와 같은 목록)
export const AGY_KEY_ENV = Object.freeze(['GEMINI_API_KEY', 'GOOGLE_API_KEY', 'GOOGLE_APPLICATION_CREDENTIALS', 'GOOGLE_GENAI_USE_VERTEXAI', 'AGY_ADC_AUTH']);
// 탐침 자식의 환경: 판·세션 변수(ATRIUM_*, HC_*, Claude Code 세션 표시)와 API 키는 넘기지 않는다(하네스는 자기 로그인을 쓴다)
export function probeEnv(env = process.env) {
  const out = {};
  for (const [k, v] of Object.entries(env)) {
    if (/^(ATRIUM_|MTASK_|HC_|HERDR_|CLAUDECODE$|CLAUDE_CODE_ENTRYPOINT$|CLAUDE_CODE_SSE_PORT$|ANTHROPIC_API_KEY$|ANTHROPIC_AUTH_TOKEN$|OPENAI_API_KEY$|CODEX_API_KEY$)/.test(k)) continue;
    if (AGY_KEY_ENV.includes(k.toUpperCase())) continue; // usage-rework: AGY·Gemini 키(구독 로그인 대신 키로 돌지 않게)
    out[k] = v;
  }
  return out;
}
function killTree(p) {
  if (!p || p.exitCode != null) return;
  if (process.platform === 'win32' && p.pid) execFile('taskkill', ['/pid', String(p.pid), '/T', '/F'], { windowsHide: true }, () => {});
  else try { p.kill(); } catch {}
}
// usage-rework: 이름만 준 명령(claude, codex, agy)을 PATH에서 찾는다(Windows는 PATHEXT) → 파일 경로 | null. 경로·인자가 붙은 명령(시험·사용자 지정)은 찾지 않는다(null)
export const bareCommand = (c) => /^[\w.-]+$/.test(String(c || ''));
export function findCommand(command, env = process.env) {
  if (!bareCommand(command)) return null;
  const win = process.platform === 'win32';
  const key = Object.keys(env).find((k) => k.toUpperCase() === 'PATH');
  const dirs = String((key && env[key]) || '').split(path.delimiter).filter(Boolean);
  const exts = win && !path.extname(command) ? String(env.PATHEXT || '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean) : [''];
  for (const d of dirs) for (const e of exts) { const f = path.join(d, command + e); try { if (fs.statSync(f).isFile()) return f; } catch {} }
  return null;
}
// 명령을 어떻게 띄울까 → { file, shell } | { missing: true }. .cmd·.bat(npm 감싸개)만 셸로(인자는 판이 정한 고정 글뿐, 빗금 인자 없음)
export function commandPlan(command, env = process.env, which = findCommand) {
  if (!bareCommand(command)) return { file: command, shell: false };
  const f = which(command, env);
  if (!f) return { missing: true };
  return /\.(cmd|bat)$/i.test(f) ? { file: `"${f}"`, shell: true } : { file: f, shell: false };
}
const loginText = (s) => /not logged in|log ?in|sign ?in|authenticat/i.test(String(s || ''));
// 명령 하나를 돌려 표준 출력을 받는다(기한이 지나면 프로세스 나무째 끈다) → { code, out }
export function runOnce(file, args, { cwd, env, timeoutMs = 60000, shell = false, input = null } = {}) {
  return new Promise((resolve) => {
    // shell이면 명령과 인자를 한 글로 잇는다(인자는 판이 정한 고정 글뿐이다. Node가 셸 인자 배열을 경고한다)
    let p; try { p = shell ? spawn([file, ...args].join(' '), { cwd, env, shell: true, windowsHide: true, stdio: [input == null ? 'ignore' : 'pipe', 'pipe', 'pipe'] }) : spawn(file, args, { cwd, env, windowsHide: true, stdio: [input == null ? 'ignore' : 'pipe', 'pipe', 'pipe'] }); } catch (e) { resolve({ code: -1, out: '', err: e.message }); return; }
    let out = '', err = '', done = false;
    const end = (code) => { if (done) return; done = true; clearTimeout(timer); resolve({ code, out, err: err.slice(-2000) }); };
    const timer = setTimeout(() => { killTree(p); end(-2); }, timeoutMs);
    p.stdout.on('data', (d) => { if (out.length < 4 * 1024 * 1024) out += d; });
    p.stderr.on('data', (d) => { if (err.length < 64 * 1024) err += d; });
    p.on('error', (e) => { err += e.message; end(-1); });
    p.on('close', (c) => end(c));
    if (input != null) { p.stdin.on('error', () => {}); p.stdin.end(input); }
  });
}

// P435: codex app-server account/usage/read 결과 → { at, lifetime, peakDaily, daily: [{ day, tokens }] } | null.
//   ChatGPT 계정 전체(모든 기기, 같은 로그인을 쓰는 다른 도구 포함)의 일별 토큰. 하네스 기록 합과 다른 값이다(더하지 않는다). 숫자와 날짜만 받는다
export function codexAccountUsageOf(result, at = Date.now()) {
  if (!isObj(result)) return null;
  const s = isObj(result.summary) ? result.summary : {};
  const daily = [];
  for (const b of Array.isArray(result.dailyUsageBuckets) ? result.dailyUsageBuckets : []) {
    if (!isObj(b) || typeof b.startDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(b.startDate) || !num(b.tokens) || b.tokens < 0) continue;
    daily.push({ day: b.startDate, tokens: Math.round(b.tokens) });
  }
  daily.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
  const lifetime = num(s.lifetimeTokens) && s.lifetimeTokens >= 0 ? Math.round(s.lifetimeTokens) : daily.reduce((a, x) => a + x.tokens, 0);
  if (!daily.length && !num(s.lifetimeTokens)) return null;
  return { at, lifetime, peakDaily: num(s.peakDailyTokens) ? Math.round(s.peakDailyTokens) : null, daily };
}
// codex app-server에 사용량을 묻는다 → 구독 값 | { why }. command는 Windows면 셸로 부른다(npm 꾸러미 codex.cmd). 이름만 준 명령이 PATH에 없으면 띄우지 않는다
export async function probeCodex({ command = 'codex', env = probeEnv(), timeoutMs = 15000, now = () => Date.now(), which = findCommand } = {}) {
  if (bareCommand(command) && !which(command, env)) return { why: 'missing' };
  const v = await codexAppServerCall({ command, env, timeoutMs, method: 'account/rateLimits/read', parse: (r) => codexProbeUsageOf(r, now()) });
  return v || { why: 'fail' };
}
// P435: ChatGPT 계정의 일별 토큰(account/usage/read, 모델 턴 없음, 실측 1~1.6초) → codexAccountUsageOf 꼴 | null
export function probeCodexAccount({ command = 'codex', env = probeEnv(), timeoutMs = 15000, now = () => Date.now() } = {}) {
  return codexAppServerCall({ command, env, timeoutMs, method: 'account/usage/read', parse: (r) => codexAccountUsageOf(r, now()) });
}
// codex app-server(stdio JSON-RPC): initialize → initialized → method 하나 → parse(result) | null(실패·기한)
export function codexAppServerCall({ command = 'codex', env = probeEnv(), timeoutMs = 15000, method, parse }) {
  return new Promise((resolve) => {
    const win = process.platform === 'win32';
    let p; try { p = win ? spawn(`${command} app-server`, { shell: true, env, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] }) : spawn(command, ['app-server'], { env, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] }); } catch { resolve(null); return; }
    let buf = '', done = false;
    const end = (v) => { if (done) return; done = true; clearTimeout(timer); try { p.stdin.end(); } catch {} setTimeout(() => killTree(p), 300); resolve(v); };
    const timer = setTimeout(() => end(null), timeoutMs);
    const send = (o) => { try { p.stdin.write(JSON.stringify(o) + '\n'); } catch {} };
    p.stdin.on('error', () => {});
    p.on('error', () => end(null));
    p.on('close', () => end(null));
    p.stdout.on('data', (d) => {
      buf += d;
      for (let i; (i = buf.indexOf('\n')) >= 0;) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        let o; try { o = JSON.parse(line); } catch { continue; }
        if (!isObj(o)) continue;
        if (o.id === 1) { if (o.error) { end(null); return; } send({ jsonrpc: '2.0', method: 'initialized' }); send({ jsonrpc: '2.0', id: 2, method, params: null }); }
        else if (o.id === 2) { let v = null; if (!o.error) { try { v = parse(o.result); } catch { v = null; } } end(v); return; }
      }
    });
    send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { clientInfo: { name: 'atrium-usage', version: '1' } } });
  });
}

// Claude Code 프로젝트 폴더 이름(작업 폴더 경로의 영문·숫자 밖 글자를 -로)
export const claudeProjectDirName = (cwd) => path.resolve(String(cwd)).replace(/[^A-Za-z0-9]/g, '-');
// 빈 폴더만(파일이 하나도 없으면) 지운다. 대화 기록이 생겼으면 남긴다(사람이 볼 수 있게) → 지웠나
export function removeIfEmptyTree(dir) {
  const hasFile = (d) => { let names = []; try { names = fs.readdirSync(d, { withFileTypes: true }); } catch { return false; } return names.some((n) => (n.isDirectory() ? hasFile(path.join(d, n.name)) : true)); };
  if (!fs.existsSync(dir) || hasFile(dir)) return false;
  try { fs.rmSync(dir, { recursive: true, force: true }); return true; } catch { return false; }
}
// 판이 Claude 탐침에 넘기는 설정(사용자 훅·상태 줄을 끈다). 사용자 설정 파일은 --setting-sources local로 읽지 않는다
export const CLAUDE_PROBE_SETTINGS = Object.freeze({ disableAllHooks: true });
// usage-rework: /usage는 표준 입력으로 넣는다(CLAUDE_USAGE_INPUT). 인자에는 빗금 글이 없다
export const CLAUDE_USAGE_INPUT = '/usage';
export function claudeProbeArgs(settingsFile) {
  return ['-p', '--output-format', 'json', '--setting-sources', 'local', '--settings', settingsFile, '--strict-mcp-config', '--no-session-persistence'];
}
// claude -p(표준 입력 /usage) → 구독 값 | { why }. dir = 판 데이터 아래 탐침 폴더(작업 폴더와 설정 파일), projectsDir = ~/.claude/projects(빈 프로젝트 폴더 치우기)
export async function probeClaude({ command = 'claude', dir, projectsDir = path.join(os.homedir(), '.claude', 'projects'), env = probeEnv(), timeoutMs = 90000, now = () => Date.now(), run = runOnce, which = findCommand } = {}) {
  if (!dir) return { why: 'fail' };
  const cp = commandPlan(command, env, which);
  if (cp.missing) return { why: 'missing' };
  const cwd = path.join(dir, 'claude');
  fs.mkdirSync(cwd, { recursive: true });
  const settingsFile = path.join(dir, 'claude-settings.json');
  fs.writeFileSync(settingsFile, JSON.stringify(CLAUDE_PROBE_SETTINGS));
  let r;
  try { r = await run(cp.file, claudeProbeArgs(settingsFile), { cwd, env, timeoutMs, shell: cp.shell, input: CLAUDE_USAGE_INPUT }); }
  finally { if (projectsDir) removeIfEmptyTree(path.join(projectsDir, claudeProjectDirName(cwd))); }
  if (!r) return { why: 'fail' };
  if (r.code === -1 && /ENOENT/.test(String(r.err || ''))) return { why: 'missing' };
  let o; try { o = JSON.parse(r.out); } catch { o = null; }
  if (!isObj(o)) return { why: r.code !== 0 ? (loginText(r.err) || loginText(r.out) ? 'login' : 'fail') : 'format' };
  if (num(o.num_turns) && o.num_turns > 0) return { why: 'turn' }; // 모델 턴이 돌았으면(/usage가 명령으로 읽히지 않음) 버린다
  if (o.is_error || r.code !== 0) return { why: loginText(o.result) ? 'login' : 'fail' };
  return claudeProbeUsageOf(o.result, now()) || { why: 'format' };
}
// P414: claude auth status --json → { plan } | null. 작업 폴더는 /usage 탐침과 같은 판 폴더(빈 프로젝트 폴더가 생기면 치운다)
//   P432: claudeJson = 판 계정의 Claude Code 전역 설정 파일(claudeGlobalConfigOf). 그 파일의 planDisplayName을 먼저 쓴다
export const CLAUDE_PLAN_ARGS = Object.freeze(['auth', 'status', '--json']);
export async function probeClaudePlan({ command = 'claude', dir = null, projectsDir = path.join(os.homedir(), '.claude', 'projects'), claudeJson = null, env = probeEnv(), timeoutMs = 30000, run = runOnce } = {}) {
  const cwd = dir ? path.join(dir, 'claude') : undefined;
  if (cwd) fs.mkdirSync(cwd, { recursive: true });
  let r;
  try { r = await run(command, [...CLAUDE_PLAN_ARGS], { cwd, env, timeoutMs, shell: false }); }
  finally { if (cwd && projectsDir) removeIfEmptyTree(path.join(projectsDir, claudeProjectDirName(cwd))); }
  if (!r || r.code !== 0) return null;
  return claudePlanOf(r.out, readClaudeDisplayName(claudeJson));
}
// P444: 잔액 읽개가 받을 키 이름. 판 기능이 보관함 → 환경 변수 순으로 꺼낸다(backend.mjs boardKeyValues)
export const BALANCE_KEYS = Object.freeze(['DEEPSEEK_API_KEY', 'OPENROUTER_API_KEY']);
// 잔액 읽개를 띄운다 → [구독 값] | null(키가 하나도 없거나 실패). keys = { 이름: 값 }은 이 자식 env에만 들어간다(argv·로그에는 없다)
//   testUrls = 개발용 판의 가짜 잔액 서버(ATRIUM_BALANCE_*_URL, probeEnv가 ATRIUM_*을 빼므로 따로 넘긴다)
export async function probeBalance({ keys = {}, node = process.execPath, reader = defaultBalanceReader(), env = probeEnv(), testUrls = null, timeoutMs = 30000, now = () => Date.now(), run = runOnce } = {}) {
  const names = BALANCE_KEYS.filter((n) => typeof keys[n] === 'string' && keys[n]);
  if (!names.length || !reader) return null;
  const e = { ...env };
  for (const k of Object.keys(e)) if (BALANCE_KEYS.includes(k.toUpperCase())) delete e[k];
  for (const n of names) e[n] = keys[n];
  if (testUrls) for (const [k, v] of Object.entries(testUrls)) if (/^ATRIUM_BALANCE_[A-Z]+_URL$/.test(k) && v) e[k] = String(v);
  const r = await run(node, [reader], { env: e, timeoutMs, shell: false });
  if (!r || r.code !== 0) return null;
  return balanceEntriesOf(r.out, now());
}
export const defaultBalanceReader = () => fileURLToPath(new URL('../bin/atrium-balance.mjs', import.meta.url));


// ---------- usage-rework: AGY ----------
export const AGY_USAGE_ARGS = Object.freeze(['usage', '--output-format', 'json']);
const AGY_MIN = { '5h': 300, weekly: 10080, daily: 1440, monthly: 43200 };
// agy usage --output-format json 출력(한 덩이, 또는 여러 줄 가운데 command.name이 usage인 줄) → { entry | null, turns } | null(꼴 모름).
//   칸: groups[].buckets[] { id, window, remaining_fraction(0~1, 남은 몫), reset_time(ISO) }. 사용률 = (1 − 몫)×100. 몫이 없는 칸은 모름이라 넣지 않는다
export function agyProbeUsageOf(stdout, at = Date.now()) {
  const tryParse = (s) => { try { const v = JSON.parse(s); return isObj(v) && isObj(v.command) && v.command.name === 'usage' ? v : null; } catch { return null; } };
  let j = tryParse(String(stdout || '').trim());
  if (!j) for (const l of String(stdout || '').split(/\r?\n/).reverse()) { j = tryParse(l.trim()); if (j) break; }
  if (!j || !isObj(j.command.data) || !Array.isArray(j.command.data.groups)) return null;
  const windows = [];
  for (const g of j.command.data.groups) {
    for (const b of isObj(g) && Array.isArray(g.buckets) ? g.buckets : []) {
      if (!isObj(b) || typeof b.id !== 'string' || !b.id || !num(b.remaining_fraction)) continue;
      const rf = Math.min(1, Math.max(0, b.remaining_fraction));
      const k = typeof b.window === 'string' ? b.window.trim().toLowerCase() : '';
      const minutes = AGY_MIN[k] ?? (/^(\d+)\s*h/.test(k) ? Number(/^(\d+)/.exec(k)[1]) * 60 : null);
      windows.push({ id: b.id, minutes, usedPct: pct((1 - rf) * 100), resetsAt: toMs(b.reset_time) });
    }
  }
  return { entry: windows.length ? { provider: 'agy', source: 'probe:agy', at, windows, credits: null, plan: null, model: null } : null, turns: num(j.num_turns) ? j.num_turns : 0 };
}
// 격리 HOME의 agy 로그 가운데 하루 넘은 것을 지운다(10분마다 하나씩 쌓인다)
export function pruneAgyLogs(home, now = Date.now(), keepMs = 24 * 3600 * 1000) {
  let n = 0;
  for (const sub of ['log', 'crashes']) { // 실측: 부를 때마다 cli-*.log 하나와 빈 crash_*.log 하나가 생긴다
    const dir = path.join(home, '.gemini', 'antigravity-cli', sub);
    let names = []; try { names = fs.readdirSync(dir); } catch { continue; }
    for (const name of names) { const f = path.join(dir, name); try { if (now - fs.statSync(f).mtimeMs > keepMs) { fs.rmSync(f, { force: true }); n++; } } catch {} }
  }
  return n;
}
// agy usage → 구독 값 | { why }. home = 판 데이터 아래 격리 HOME(없으면 만든다)
export async function probeAgy({ command = 'agy', home, env = probeEnv(), timeoutMs = 60000, now = () => Date.now(), run = runOnce, which = findCommand } = {}) {
  if (!home) return { why: 'fail' };
  const cp = commandPlan(command, env, which);
  if (cp.missing) return { why: 'missing' };
  fs.mkdirSync(home, { recursive: true });
  const r = await run(cp.file, [...AGY_USAGE_ARGS], { cwd: home, env: { ...env, HOME: home, USERPROFILE: home }, timeoutMs, shell: cp.shell });
  pruneAgyLogs(home, now());
  if (!r) return { why: 'fail' };
  if (r.code === -1 && /ENOENT/.test(String(r.err || ''))) return { why: 'missing' };
  const p = agyProbeUsageOf(r.out, now());
  if (!p) return { why: loginText(r.out) || loginText(r.err) ? 'login' : r.code !== 0 ? 'fail' : 'format' };
  if (p.turns > 0) return { why: 'turn' };
  return p.entry || { why: 'format' };
}
