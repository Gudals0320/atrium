// P211: 구독 사용량(Claude, Codex, Antigravity). 한도 창(5시간·주간 등)의 사용률, 리셋 시각, 크레딧, 요금제를 구독마다 마지막 값으로 든다.
// 출처(판은 네트워크로 직접 묻지 않는다. 로그인·키 파일은 열지 않는다. 비공개 주소도 부르지 않는다. 탐침은 하네스의 공식 CLI가 자기 로그인으로 묻는다, usage-probe.mjs):
// - Claude: 판이 띄운 Claude Code의 상태 줄 명령(bin/atrium-statusline.mjs)이 받은 JSON의 rate_limits(five_hour·seven_day의 used_percentage, resets_at)
// - Codex: ~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl의 token_count 줄 payload.rate_limits(primary·secondary, credits, plan_type).
//   오늘·어제 폴더의 파일 가운데 바뀐 파일만 끝(늘어난 만큼, 처음은 끝 256KB)을 읽는다
// - AGY: 판이 띄운 AGY의 상태 줄 명령이 받은 JSON의 quota({ "gemini-5h"·"gemini-weekly"·"3p-5h"…: { remaining_fraction, reset_time, reset_in_seconds } })와 plan_tier
// 값이 바뀌면 창에 usage.updated를 보내고, 한 창이 90%를 넘으면 그 창이 리셋될 때까지 한 번 usage.alert를 보낸다(설정 usageAlerts).
// P452: 원격 기계 AGY 값(P451 기계별 칸)도 같은 길로 알린다(Gemini 5시간·주간만, 기계 이름을 싣는다, 개발자 스위치 remoteMachines가 꺼지면 없음)
// - 탐침(usage-rework): Claude /usage, Codex app-server, AGY agy usage. 세션이 없어도 판이 직접 묻는다(PERIODIC_PROBES, probeDue)
// 모든 출처는 ingest 한 길로 합친다(같은 창 안에서 값이 줄지 않는다. 직접 물은 값이 뚜렷이 낮을 때만 내린다: 초기화권, mergeWindow). 못 읽으면 마지막 값을 두고 까닭(why)만 단다
// 판 기록 meta usage(마지막 값), usageAlerted(알린 열쇠), usageProbeOk(탐침 마지막 성공)에 남는다(판이 다시 떠도 마지막 값과 "n분 전"이 보인다)
import fs from 'node:fs';
import path from 'node:path';
import { accountOf } from '../bin/atrium-statusline.mjs'; // P428: 상태 줄 명령과 같은 계정 나누기(그 파일은 node 내장만 쓴다)

export const PROVIDERS = ['claude', 'codex', 'agy'];
// P314: 위 알약에 나오지 않고 펼침 아래쪽에만 나오는 것(키로 읽는 잔액). P347: Hermes 계정 한도는 걷었다(판 기록에 남은 옛 hermes 값은 읽지 않는다)
export const EXTRAS = ['deepseek', 'openrouter'];
export const ALL_PROVIDERS = [...PROVIDERS, ...EXTRAS];
// P314·usage-rework: 탐침(usage-probe.mjs). 판이 공식 CLI로 직접 묻는다(모델 턴 0, 비용 0). 세션이 없어도 묻는다(사람 결정 2026-12-21):
//   구독마다 마지막으로 값이 새로 들어온 뒤(세션 알림으로 값이 오름, 또는 탐침 성공) usageProbeMin분(기본 10)이 지났고 그 구독 세션이 일하지 않으면 묻는다.
//   Claude는 일하는 세션이 있어도 6시간에 한 번(모델별 주간은 /usage에만 있다). 알약을 펼치면 2분 넘게 새 값이 없을 때 묻는다(Claude는 지난 물음에서 2분).
//   세션 값이 초기화권을 쓴 듯 뚜렷이 낮아지면 일하는 중이라도 한 번 묻는다(resetHint). 잔액은 펼칠 때만(P314 그대로)
export const PERIODIC_PROBES = ['codex', 'claude', 'agy'];
export const OPEN_PROBES = ['claude', 'codex', 'agy', 'balance'];
const FAIL_BACKOFF_MS = 30 * 60 * 1000; // 탐침이 실패하면(명령 없음, 로그인 안 됨 등) 이만큼 다시 묻지 않는다
export const CLAUDE_PROBE_MAX_MS = 6 * 3600 * 1000; // P414: 일하는 세션이 있어도 이만큼 지나면 /usage를 다시 묻는다(모델별 주간)
export const PROBE_MAX_MS = { claude: CLAUDE_PROBE_MAX_MS };
export const OPEN_PROBE_MS = 2 * 60 * 1000; // 알약을 펼칠 때: 이보다 오래 새 값이 없으면(Claude는 물은 지 이보다 오래면) 묻는다. resetHint도 이만큼 띄운다
export const PLAN_PROBE_MS = 6 * 3600 * 1000; // P414: Claude 요금제(claude auth status)를 다시 읽는 간격(판이 뜰 때 한 번 + 이만큼마다)
// 탐침 까닭(못 읽음): missing(CLI 없음) | login(로그인 안 됨) | fail(실패) | format(출력 꼴을 모름) | turn(모델 턴이 돌아 버림)
export const PROBE_WHY = ['missing', 'login', 'fail', 'format', 'turn'];
// 구독 탐침을 부를지. fresh = 마지막으로 값이 새로 들어온 때(창의 at 가운데 가장 나중, 또는 탐침 성공), okAt = 마지막 탐침 성공, busy = 그 구독 세션이 일하는 중
//   hint = 세션 값이 초기화권을 쓴 듯 보인다(UsageBook.resetHint): 일하는 세션이나 새 값이 있어도 묻되, 지난 물음에서 2분은 띄우고 실패 물러섬은 지킨다
export function probeDue({ on, inflight = false, busy = false, now, staleMs, lastTry = 0, lastOk = true, fresh = 0, okAt = 0, maxAgeMs = Infinity, open = false, force = false, hint = false }) {
  if (!on || inflight) return false;
  if (lastTry && !lastOk && now - lastTry < Math.max(staleMs, FAIL_BACKOFF_MS)) return false;
  if (force) return true;
  if (hint && now - Math.max(lastTry || 0, okAt || 0) >= OPEN_PROBE_MS) return true;
  const gap = open ? Math.min(staleMs, OPEN_PROBE_MS) : staleMs;
  if (lastTry && lastOk && now - lastTry < gap) return false;
  if (now - (okAt || 0) >= maxAgeMs) return true;
  if (busy && !open) return false; // 일하는 세션이 곧 값을 준다. 펼쳤을 때는 묻는다(모델별 주간은 탐침에만 있다)
  return now - Math.max(fresh || 0, okAt || 0) >= gap;
}
export function staleOf(entry, now, staleMs) { return !entry || !num(entry.at) || now - entry.at > staleMs; }
// 잔액 탐침을 부를지(P314): 켜짐, 낡음, 묻는 중이 아님, 최근에 묻지 않음(성공은 낡음 간격, 실패는 30분)
export function shouldProbe({ on, stale, busy, inflight, lastTry = 0, lastOk = true, now, staleMs }) {
  if (!on || !stale || busy || inflight) return false;
  const wait = lastOk ? staleMs : Math.max(staleMs, FAIL_BACKOFF_MS);
  return !lastTry || now - lastTry >= wait;
}
export const ALERT_PCT = 90;
const TAIL_FIRST = 256 * 1024;
const TAIL_MAX = 4 * 1024 * 1024;
const QUIET_BROADCAST_MS = 60 * 1000; // 값이 같고 받은 때만 바뀌면 이보다 자주 보내지 않는다
// P428: 한 창(같은 리셋)으로 볼 리셋 시각의 차이. 세션 셋이 받은 resets_at은 정각 초로 같았다(차이 0). 새 5시간 창은 옛 리셋보다 시간 단위로 늦다
export const RESET_TOL_MS = 5 * 60 * 1000;
// AGY 탐침 기준 창에서 같은 구간 내 실제 사용량 증가와 함께 허용하는 상태 줄 리셋 드리프트 상한(30분)
const AGY_DRIFT_MAX_MS = 30 * 60 * 1000;
// 초기화권(사용자가 쓰는 한도 초기화)은 사용률만 되돌리고 정기 리셋 시각은 그대로 둔다. 직접 물은 값이 같은 창에서 이만큼(%p) 이상 낮으면 초기화로 본다.
//   까닭: /usage와 상태 줄은 둘 다 정수라 반올림 차이는 1, 실측한 출처 차이도 1(75 대 74), 옛 흔들림은 2였고, 묻는 데 걸리는 약 20초 동안 세션 값이 앞서갈 수 있다.
//   그 합보다 크게 잡았다. 놓치는 것은 5%p보다 적게 되돌린 초기화뿐이다
export const RESET_DROP_PCT = 5;
// P428: 판이 띄운 Claude Code 상태 줄을 다시 부르는 주기(초, statusLine.refreshInterval). 쉬는 세션도 이 안에 판의 가장 새 값으로 다시 그린다. 사용자 값이 있으면 그것
export const STATUSLINE_REFRESH_S = 60;

export { spanText, usageLines } from './usage-text.mjs'; // atrium usage 글(하네스 bin의 atrium 명령도 쓴다. fs 없이)

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const pct = (v) => Math.max(0, Math.min(100, Math.round(v * 10) / 10));

// 시각: 초(1e12 미만)·밀리초·ISO 글·숫자 글 → 밀리초 | null
export function toMs(v) {
  if (num(v)) return v < 1e12 ? Math.round(v * 1000) : Math.round(v);
  if (typeof v === 'string' && v.trim()) { const n = Number(v); if (Number.isFinite(n)) return toMs(n); const t = Date.parse(v); return Number.isFinite(t) ? t : null; }
  return null;
}
// 창 이름: 분 → 5h | week | day | month(30일, Codex 무료 요금제) | <분>m
export function windowIdOf(minutes) {
  if (minutes === 300) return '5h';
  if (minutes === 10080) return 'week';
  if (minutes === 1440) return 'day';
  if (minutes === 43200) return 'month';
  return num(minutes) ? `${minutes}m` : 'window';
}

// Claude 상태 줄 입력 → 구독 값 | null
const CLAUDE_KEYS = { five_hour: ['5h', 300], seven_day: ['week', 10080] };
export function claudeUsageOf(input, at = Date.now()) {
  const rl = isObj(input) && isObj(input.rate_limits) ? input.rate_limits : null;
  if (!rl) return null;
  const windows = [];
  for (const [key, w] of Object.entries(rl)) {
    if (!isObj(w) || !num(w.used_percentage)) continue;
    const [id, minutes] = CLAUDE_KEYS[key] || [key, null];
    windows.push({ id, minutes, usedPct: pct(w.used_percentage), resetsAt: toMs(w.resets_at) });
  }
  if (!windows.length) return null;
  const m = isObj(input.model) ? input.model.display_name || input.model.id || null : null;
  return { provider: 'claude', source: 'statusline', at, windows, credits: null, plan: null, model: m };
}

// Codex rate_limits → 구독 값 | null
export function codexUsageOf(rl, at = Date.now()) {
  if (!isObj(rl)) return null;
  const windows = [];
  for (const key of ['primary', 'secondary']) {
    const w = rl[key];
    if (!isObj(w) || !num(w.used_percent)) continue;
    const minutes = num(w.window_minutes) ? w.window_minutes : null;
    windows.push({ id: windowIdOf(minutes), minutes, usedPct: pct(w.used_percent), resetsAt: toMs(w.resets_at) });
  }
  if (!windows.length) return null;
  const c = isObj(rl.credits) ? rl.credits : null;
  const credits = c ? { hasCredits: !!c.has_credits, unlimited: !!c.unlimited, balance: c.balance == null ? null : String(c.balance) } : null;
  return { provider: 'codex', source: 'rollout', at, windows, credits, plan: typeof rl.plan_type === 'string' ? rl.plan_type : null, model: null };
}

// AGY 상태 줄 입력 → 구독 값 | null. quota_buckets는 { 이름: 칸 } 또는 [칸](칸의 이름은 name·id·key).
// 칸: remaining_fraction(0~1, 남은 몫) → 사용률 = (1 − 몫)×100, reset_in_seconds(받은 때부터) 또는 reset_time(시각)
export function agyUsageOf(input, at = Date.now()) {
  if (!isObj(input)) return null;
  const qb = isObj(input.quota) || Array.isArray(input.quota) ? input.quota : input.quota_buckets; // 1.5.10 시험: quota { "gemini-5h": {…}, "3p-weekly": {…} }
  const list = Array.isArray(qb) ? qb.map((b, i) => [isObj(b) ? b.name || b.id || b.key || `q${i + 1}` : `q${i + 1}`, b]) : isObj(qb) ? Object.entries(qb) : [];
  const windows = [];
  for (const [name, b] of list) {
    if (!isObj(b)) continue;
    const rf = num(b.remaining_fraction) ? b.remaining_fraction : null;
    const used = rf != null ? (1 - rf) * 100 : num(b.used_percentage) ? b.used_percentage : null;
    if (used == null) continue;
    const resetsAt = num(b.reset_in_seconds) ? at + Math.round(b.reset_in_seconds * 1000) : toMs(b.reset_time ?? b.resets_at);
    const minutes = /(^|-)5h$/.test(name) ? 300 : /(^|-)weekly$/.test(name) ? 10080 : /(^|-)daily$/.test(name) ? 1440 : null;
    windows.push({ id: String(name), minutes, usedPct: pct(used), resetsAt });
  }
  if (!windows.length) return null;
  const m = isObj(input.model) ? input.model.display_name || input.model.id || null : typeof input.model === 'string' ? input.model : null;
  return { provider: 'agy', source: 'statusline', at, windows, credits: null, plan: typeof input.plan_tier === 'string' ? input.plan_tier : null, model: m };
}

// ---------- Codex rollout 끝 읽기 ----------
// 글 조각(줄들)에서 마지막 rate_limits 줄 → { rl, at } | null. limit_id가 codex(또는 없음)인 줄을 먼저 본다
export function lastRateLimits(text) {
  const lines = String(text).split(/\r?\n/);
  let other = null;
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i];
    if (!line.includes('"rate_limits"')) continue;
    let o; try { o = JSON.parse(line); } catch { continue; }
    const rl = isObj(o) && isObj(o.payload) ? o.payload.rate_limits : null;
    if (!isObj(rl)) continue;
    const at = toMs(o.timestamp) || null;
    if (rl.limit_id == null || rl.limit_id === 'codex') return { rl, at };
    if (!other) other = { rl, at };
  }
  return other;
}
const dayDir = (root, d) => path.join(root, 'sessions', String(d.getFullYear()), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0'));
// 오늘·어제 폴더의 rollout 파일. 파일마다 { size, mtimeMs, hit }를 들고, 바뀐 파일만 늘어난 부분(처음은 끝 256KB, 못 찾으면 4MB까지)을 읽는다
export class CodexUsageReader {
  constructor({ home, now = () => Date.now(), days = 2 } = {}) { this.home = home; this.now = now; this.days = days; this.files = new Map(); this.reads = 0; }
  readPart(file, from, to) {
    const fd = fs.openSync(file, 'r');
    try { const len = Math.max(0, to - from); const buf = Buffer.alloc(len); const n = fs.readSync(fd, buf, 0, len, from); this.reads++; return buf.toString('utf8', 0, n); } finally { fs.closeSync(fd); }
  }
  scanFile(file, st) {
    const prev = this.files.get(file);
    if (prev && prev.size === st.size && prev.mtimeMs === st.mtimeMs) return prev.hit;
    let hit = prev && st.size >= prev.size ? prev.hit : null;
    if (prev && st.size > prev.size) {
      const t = this.readPart(file, Math.max(prev.size - 1, 0), st.size); // 앞 줄 끝 한 글자부터(늘어난 첫 줄이 잘리지 않게)
      const h = lastRateLimits(t); if (h) hit = h;
    } else {
      for (let back = TAIL_FIRST; ; back *= 4) {
        const from = Math.max(0, st.size - back);
        const t = this.readPart(file, from, st.size);
        const h = lastRateLimits(from > 0 ? t.slice(t.indexOf('\n') + 1) : t);
        if (h) { hit = h; break; }
        if (from === 0 || back >= TAIL_MAX) break;
      }
    }
    if (hit && !hit.at) hit = { ...hit, at: st.mtimeMs };
    this.files.set(file, { size: st.size, mtimeMs: st.mtimeMs, hit });
    return hit;
  }
  // → 가장 나중 값 { rl, at, file } | null
  poll() {
    if (!this.home) return null;
    const seen = new Set();
    let best = null;
    for (let d = 0; d < this.days; d++) {
      const dir = dayDir(this.home, new Date(this.now() - d * 86400000));
      let names = [];
      try { names = fs.readdirSync(dir).filter((n) => /^rollout-.*\.jsonl$/.test(n)); } catch { continue; }
      for (const n of names) {
        const file = path.join(dir, n);
        seen.add(file);
        let st; try { st = fs.statSync(file); } catch { continue; }
        let hit = null; try { hit = this.scanFile(file, st); } catch { continue; }
        if (hit && (!best || hit.at > best.at)) best = { ...hit, file };
      }
    }
    for (const f of [...this.files.keys()]) if (!seen.has(f)) this.files.delete(f);
    return best;
  }
}

// ---------- P428·usage-rework: 창 하나 = 값 하나 ----------
// 모든 출처(상태 줄, Codex rollout, /usage·app-server·agy usage 탐침)가 같은 합치기를 거친다. 창은 고정 창이라(Claude 주간 "day 5 of 7",
//   Codex rollout 207줄에서 한 번도 줄지 않음, 2026-12-21 실측) 같은 창(리셋이 RESET_TOL_MS 안) 안에서 사용률은 줄지 않는다: 큰 값.
//   예외는 초기화권이다(2026-12-26 실측: 리셋 시각은 그대로인데 78% → 2%). 직접 물은 값(/usage, app-server)이 RESET_DROP_PCT 이상 낮으면 그 값으로 내리고
//   창에 drop { at }을 단다(같은 창 동안, 판 기록에도 남는다). drop이 있는 창은 초기화 전 값이 되돌리지 못하게, 그 뒤의 새 응답으로 보이는 값만 올린다:
//   탐침, drop 뒤에 적힌 rollout 줄, 앞서 알린 값과 달라진 세션의 상태 줄(changed). 세션이 같은 값을 되풀이하면 일하는 중이어도 옛 응답이다
//   상태 줄 입력의 rate_limits는 그 세션의 마지막 API 응답 값이라 쉬는 세션은 옛 값을 알리는데, 이것이 알약을 내리지 못한다(P428).
//   옛 버그(usage-rework): 탐침 값이 합치지 않고 통째로 덮어 창이 지워졌다가 쉬는 세션의 옛 값으로 다시 차서 2%씩 오르내렸다.
// 창마다 source(출처)·at(그 값을 받은 때)를 든다. state: known(기본) | none(이 요금제에 없거나 아직 없음, 탐침만 말한다). 값을 모르는 창은 아는 값을 지우지 않는다.
// live: 이 알림이 지금 값인가(일하는 세션의 상태 줄, rollout 줄, 탐침). 같은 값이면 live만 받은 때를 새로 한다(쉬는 세션이 60초마다 다시 알려도 값이 새것이 되지 않는다)
const isProbeW = (w) => !!w && typeof w.source === 'string' && w.source.startsWith('probe:');
const knownW = (w) => !!w && w.state !== 'none' && num(w.usedPct);
// 예외: AGY는 같은 창 안에서도 서버 값이 조금 내려간다(2026-12-22 실측: 주간 21.8 → 21.1). 줄지 않게 하면 새 값이 계속 버려져 "2시간 35분 전" 값에 멈추므로
//   탐침 값이 낮아도 이긴다. Claude 모델별 주간도 탐침에만 있어(견줄 상태 줄 값이 없다) 같은 규칙을 쓴다
const probeRules = (w) => !!w && (w.source === 'probe:agy' || (w.source === 'probe:claude' && /^week:/.test(String(w.id))));
const canDrop = (w) => w.source === 'probe:claude' || w.source === 'probe:codex';
const dropped = (prev, next) => canDrop(next) && prev.usedPct - next.usedPct >= RESET_DROP_PCT;
const afterDrop = (w, drop, changed) => isProbeW(w) || (w.source === 'rollout' ? num(w.at) && w.at > drop.at : !!(changed && changed(w.id)));
// /usage 글에서 읽은 리셋(분 단위, 시간대 글)과 응답 머리 리셋(초)이 어긋나도 둘 다 앞이면 같은 창이다(한 계정에 그 길이의 창은 하나)
const textP = (w) => w.source === 'probe:claude';
const mixedReset = (a, b, now) => textP(a) !== textP(b) && !isProbeW(textP(a) ? b : a) && a.resetsAt > now && b.resetsAt > now;
const sameWindow = (a, b, now) => num(a.resetsAt) && num(b.resetsAt) && (mixedReset(a, b, now) || Math.abs(b.resetsAt - a.resetsAt) <= RESET_TOL_MS);
// changed(창 id) = 이 알림을 보낸 세션의 그 창 값이 앞서 알린 것과 달라졌나(새 응답을 받았나)
export function mergeWindow(prev, next, now = Date.now(), { live = true, changed = null } = {}) {
  if (!prev) return next;
  if (!next) return prev;
  if (next.state === 'none') return knownW(prev) && num(prev.resetsAt) && prev.resetsAt > now ? prev : next; // 탐침이 "없음"이라 해도 지금 도는 창은 남긴다(5시간 창이 시작 전일 때 흔들리지 않게)
  if (!knownW(next)) return prev;
  if (!knownW(prev)) return next;
  if (!num(next.resetsAt) && canDrop(next) && !probeRules(next) && num(prev.resetsAt) && prev.resetsAt > now) next = { ...next, resetsAt: prev.resetsAt }; // 0%로 되돌린 창은 /usage에 리셋 글이 없을 수 있다: 지금 도는 창의 값이다
  if (!num(prev.resetsAt) || !num(next.resetsAt)) return (num(next.at) ? next.at : 0) >= (num(prev.at) ? prev.at : 0) ? next : prev; // 리셋을 모르면 견줄 수 없어 나중에 받은 값
  if (sameWindow(prev, next, now)) {
    const mixed = mixedReset(prev, next, now); // 어긋나면 리셋은 머리 값
    const resetsAt = mixed ? (textP(prev) ? next.resetsAt : prev.resetsAt) : isProbeW(next) ? next.resetsAt : isProbeW(prev) ? prev.resetsAt : next.resetsAt; // 리셋 시각은 탐침(계정 전체, 절대 시각)이 정한다
    const pAt = num(prev.at) ? prev.at : 0, nAt = num(next.at) ? next.at : 0;
    if (probeRules(next) && nAt >= pAt) return { ...next, resetsAt }; // 지금 서버 값이라 낮아도 받는다
    if (dropped(prev, next) && nAt >= pAt) return { ...next, resetsAt, drop: { at: nAt } }; // 초기화권: 반올림 차이로는 설명되지 않게 낮다
    const probed = prev.source === 'probe:agy' || !!prev.probed;
    const keep = { ...(prev.drop ? { drop: prev.drop } : {}), ...(probed && next.source !== 'probe:agy' ? { probed: true } : {}) }; // 초기화 자국·AGY 탐침 기준은 그 창이 끝날 때까지 잇는다
    if (next.usedPct > prev.usedPct) {
      if (probeRules(prev) && !live) return prev; // 쉬는 세션의 옛 값이 탐침 값을 다시 올리지 않는다
      return prev.drop && !afterDrop(next, prev.drop, changed) ? prev : { ...next, resetsAt, ...keep };
    }
    if (next.usedPct === prev.usedPct && (live || isProbeW(next)) && nAt >= pAt) return { ...next, resetsAt, ...keep };
    return resetsAt === prev.resetsAt ? prev : { ...prev, resetsAt };
  }
  if (prev.resetsAt <= now) return next.resetsAt >= prev.resetsAt ? next : prev; // 지난 창 → 새 창
  if (next.resetsAt <= now) return prev; // 리셋 전 마지막 응답을 든 쉬는 세션의 지난 창 값
  if (next.source === 'probe:agy' && !isProbeW(prev)) return next; // AGY 탐침(서버 진실)은 리셋 시각이 어긋난 상태 줄 값을 덮어 복구한다
  if ((prev.source === 'probe:agy' || prev.probed) && !isProbeW(next)) {
    const drift = next.resetsAt - prev.resetsAt;
    // 리셋 직후 0%에서 실제 사용이 시작됐거나 합리적 드리프트(30분 이내)와 함께 사용량이 오른 live 상태 줄은 채택하고 probed 기준을 잇는다. 어긋난 0%·낮은 값·쉬는 세션은 차단한다
    if (live && drift > 0 && next.usedPct > prev.usedPct && (prev.usedPct === 0 || drift <= AGY_DRIFT_MAX_MS)) return { ...next, probed: true };
    return prev;
  }
  if (next.resetsAt > prev.resetsAt) return next; // 더 늦은 리셋 = 새 창
  return prev; // 더 이른 리셋의 옛 창(일정이 바뀐 뒤 쉬는 세션이 든 값)
}
// complete: 탐침처럼 그 구독의 창을 한 번에 다 준 값이면 거기 없는 창 가운데 끝난 창(리셋 지남)·값 없는 창을 뺀다. 지금 도는 아는 값은
//   탐침이 그 줄을 못 읽었을 수 있어 지우지 않는다(옛 버그: /usage 주간 줄을 못 읽어 주간 창이 지워졌다).
// full: 빠진 창이 "못 읽음"이 아니라 "없음"인 답(Codex app-server, codexProbeUsageOf)이면 거기 없는 창을 모두 뺀다(요금제가 바뀐 뒤의 옛 주간 창). 세션 알림은 창을 지우지 않는다(리셋이 지난 창도 "리셋됨 · 새 값 모름"으로 남는다)
export function mergeWindows(prev, next, now = Date.now(), { complete = false, full = false, live = true, changed = null } = {}) {
  const before = Array.isArray(prev) ? prev : [];
  const out = (Array.isArray(next) ? next : []).map((w) => mergeWindow(before.find((p) => p.id === w.id), w, now, { live, changed }));
  if (!full) for (const p of before) if (!out.some((w) => w.id === p.id) && (!complete || (knownW(p) && !(num(p.resetsAt) && p.resetsAt <= now)))) out.push(p);
  return out;
}
// 창마다 출처와 받은 때를 붙인다(이미 있으면 그대로)
export const stampWindows = (ws, source, at) => (Array.isArray(ws) ? ws.map((w) => ({ ...w, source: w.source || source, at: num(w.at) ? w.at : at })) : []);
// 구독 값 → Claude 상태 줄 입력 모양의 rate_limits(리셋 전 창만, 모델별 주간 week:*는 상태 줄에 없어 뺀다) | null
//   dropped: 초기화권으로 내린 창. 상태 줄 명령이 세션의 옛 큰 값 대신 판 값을 쓴다
const RL_KEY = { '5h': 'five_hour', week: 'seven_day' };
export function rateLimitsOf(entry, now = Date.now()) {
  if (!entry || !Array.isArray(entry.windows)) return null;
  const out = {};
  for (const w of entry.windows) {
    if (/^week:/.test(w.id) || !num(w.usedPct) || !num(w.resetsAt) || w.resetsAt <= now) continue;
    const key = RL_KEY[w.id] || (/^[a-z_]+$/.test(w.id) ? w.id : null);
    if (key) out[key] = { used_percentage: w.usedPct, resets_at: Math.round(w.resetsAt / 1000), ...(w.drop ? { dropped: true } : {}) };
  }
  return Object.keys(out).length ? out : null;
}
// 계정 열쇠: 상태 줄 명령이 알린 { dir(CLAUDE_CONFIG_DIR), base(ANTHROPIC_BASE_URL의 origin), oauth(토큰 해시 앞 조각), api(API 키) }.
//   API 키 세션은 'api'(받지도 주지도 않는다), 판과 같은 계정이면 'main'(알약), 아니면 그 계정끼리만 맞춘다. 알리지 않은 옛 명령은 'main'
const normDir = (d) => { const p = path.resolve(String(d || '')).split(path.sep).join('/'); return process.platform === 'win32' ? p.toLowerCase() : p; };
const acctSig = (a) => [normDir(a.dir), a.base || '', a.oauth || ''].join('|');
export function accountKeyOf(a, main = accountOf(process.env)) {
  if (!isObj(a)) return 'main';
  if (a.api) return 'api';
  return isObj(main) && acctSig(a) === acctSig(main) ? 'main' : acctSig(a);
}

// ---------- 90% 알림 ----------
// 창이 리셋되기 전까지 한 번: 열쇠 = 구독|창|리셋 시각(10분 단위로 묶는다. AGY 리셋은 받은 때부터 센 초라 조금씩 흔들린다).
//   초기화권으로 내린 창은 내린 때도 붙는다(그 뒤 다시 90%를 넘으면 또 울린다)
export const alertKeyOf = (provider, w) => `${provider}|${w.id}|${w.resetsAt ? Math.round(w.resetsAt / 600000) : 'none'}${w.drop ? `|${w.drop.at}` : ''}`;
// P452: 원격 기계 알림. 펼침에 보이는 창만(AGY는 Gemini 5시간·주간, 창 lib/usage.js AGY_SHOWN과 같다).
//   열쇠 = remote|기계|구독|창|리셋(이 PC 열쇠와 겹치지 않는다. 같은 Google 계정이어도 기계마다 따로 울린다)
export const REMOTE_ALERT_WINDOWS = { agy: ['gemini-5h', 'gemini-weekly'] };
export const remoteAlertKeyOf = (machine, provider, w) => `remote|${machine}|${alertKeyOf(provider, w)}`;
export function remoteAlertsOf(machine, entry, done, now = Date.now(), threshold = ALERT_PCT) {
  if (!machine || !entry || !Array.isArray(entry.windows)) return [];
  const keep = REMOTE_ALERT_WINDOWS[entry.provider];
  const windows = entry.windows.filter((w) => isObj(w) && (!keep || keep.includes(w.id)));
  const pre = `remote|${machine}|`;
  const mine = new Set([...done].filter((k) => k.startsWith(pre)).map((k) => k.slice(pre.length)));
  return alertsOf({ ...entry, windows }, mine, now, threshold).map((a) => ({ ...a, key: pre + a.key, machine }));
}
export function alertsOf(entry, done, now = Date.now(), threshold = ALERT_PCT) {
  if (!entry || !Array.isArray(entry.windows)) return [];
  const out = [];
  for (const w of entry.windows) {
    if (!num(w.usedPct) || w.usedPct < threshold) continue;
    if (w.resetsAt && w.resetsAt <= now) continue;
    const key = alertKeyOf(entry.provider, w);
    if (done.has(key)) continue;
    out.push({ key, provider: entry.provider, window: w.id, minutes: w.minutes ?? null, usedPct: w.usedPct, resetsAt: w.resetsAt || null });
  }
  return out;
}
// 알린 열쇠 { 열쇠: 지울 때 } 가운데 지난 것을 뺀다(리셋 뒤 한 시간, 리셋을 모르면 8일)
export function pruneAlerted(map, now = Date.now()) { return Object.fromEntries(Object.entries(map || {}).filter(([, until]) => num(until) && until > now)); }

// 값이 같은가(받은 때는 보지 않는다. 리셋 시각은 분 단위로)
const sig = (e) => e ? JSON.stringify([(e.windows || []).map((w) => [w.id, w.usedPct, w.resetsAt ? Math.round(w.resetsAt / 60000) : null]), e.credits, e.plan, e.model, e.balance || null, e.sameAs || null, e.source]) : '';
export const sameUsage = (a, b) => sig(a) === sig(b);

// ---------- 상태 줄 명령 ----------
const fwd = (p) => String(p).split(path.sep).join('/');
const q = (s) => `"${String(s).replace(/"/g, '')}"`;
// 상태 줄 명령 글. 셸(Git Bash·cmd)에서 같게 읽히도록 경로는 슬래시와 큰따옴표, 사용자 명령은 base64로 넘긴다
// shim(.cmd 꾸러미)을 주면 node·스크립트 대신 그것을 부른다. AGY는 명령의 큰따옴표를 \"로 넘겨 cmd가 읽지 못하므로(1.5.10 개발용 판 시험) 따옴표 없는 꾸러미 경로를 쓴다
const bare = (p) => (/[\s"&|<>^]/.test(p) ? q(p) : p);
export function statusLineCommand({ node = process.execPath, script, kind, userSettings = null, userCommand = null, quietDefault = false, shim = null }) {
  return [...(shim ? [bare(fwd(shim))] : [q(fwd(node)), q(fwd(script))]), kind, ...(userCommand ? ['--user-cmd-b64', Buffer.from(userCommand, 'utf8').toString('base64')] : userSettings ? ['--user-settings', q(fwd(userSettings))] : []), ...(quietDefault ? ['--default', 'none'] : [])].join(' ');
}
// 판의 상태 줄 명령 파일을 판 데이터 폴더에 둔다(판 코드 폴더가 업데이트로 바뀌어도 띄운 세션의 설정이 그대로 가리킨다) → 파일 경로
export function writeStatusLineScript(dir, source = new URL('../bin/atrium-statusline.mjs', import.meta.url)) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'atrium-statusline.mjs');
  const text = fs.readFileSync(source, 'utf8');
  let cur = null; try { cur = fs.readFileSync(file, 'utf8'); } catch {}
  if (cur !== text) fs.writeFileSync(file, text);
  return file;
}
// AGY용 꾸러미(.cmd): 이 판의 node로 같은 폴더의 atrium-statusline.mjs를 부른다(표준 입출력은 물려준다) → 파일 경로
export function writeStatusLineShim(dir, node = process.execPath) {
  const file = path.join(dir, 'atrium-statusline.cmd');
  const text = `@echo off\r\nrem Atrium 보드(P211): 판의 상태 줄 명령\r\n"${node}" "%~dp0atrium-statusline.mjs" %*\r\n`;
  let cur = null; try { cur = fs.readFileSync(file, 'utf8'); } catch {}
  if (cur !== text) { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file, text); }
  return file;
}
const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };

// P451: 원격 묶음 값. list = 등록 기계(스위치 꺼짐이면 null → null), remote = { 기계: { agy: 값 } } → [{ name, state, connected, providers: { agy } }] | null
export function remoteViewOf(list, remote = {}) {
  if (!Array.isArray(list)) return null;
  return list.filter((m) => isObj(m) && typeof m.name === 'string' && m.name).map((m) => {
    const r = isObj(remote) && isObj(remote[m.name]) ? remote[m.name] : {};
    return { name: m.name, state: typeof m.state === 'string' ? m.state : null, connected: !!m.connected, providers: { agy: isObj(r.agy) ? r.agy : null } };
  });
}

export class UsageBook {
  // o: { store(getMeta·setMeta), broadcast(이벤트, 값), settings() → 판 설정, codexHome, claudeUserSettings, agyUserSettings, script, node, now, pollMs, log }
  constructor(o = {}) {
    this.o = o;
    this.now = o.now || (() => Date.now());
    this.codex = new CodexUsageReader({ home: o.codexHome, now: this.now });
    const saved = o.store ? o.store.getMeta('usage') : null;
    this.data = Object.fromEntries(ALL_PROVIDERS.map((p) => [p, isObj(saved) && isObj(saved[p]) ? saved[p] : null]));
    this.probe = o.probe || {}; // P314: { codex(), claude(), balance() } → Promise<값 | [값] | null>
    this.probing = new Set(); // 지금 묻는 중인 탐침
    this.tries = {}; // 탐침 → { at, ok }
    this.hints = new Set(); // 초기화권을 쓴 듯해 곧 물을 탐침(resetHint). 묻지 못했으면 다음 tick이 다시 본다
    this.seen = new Map(); // 세션 → { 창 id: { usedPct, resetsAt } } 마지막으로 알린 Claude 값(새 응답인지 가린다). 판이 다시 뜨면 비고, 처음 본 값은 새 응답으로 치지 않는다
    this.alerted = pruneAlerted(o.store ? o.store.getMeta('usageAlerted') : null, this.now());
    // P414: Claude 요금제 { claude: { plan, at } }(판 기록 meta usagePlan)
    const plans = o.store ? o.store.getMeta('usagePlan') : null;
    this.plans = isObj(plans) ? plans : {};
    // usage-rework: 구독 탐침의 마지막 성공 { claude, codex, agy: 시각 }(meta usageProbeOk. 옛 meta usageClaudeProbe의 okAt을 잇는다), 못 읽은 까닭 { 구독: why }
    const ok = o.store ? o.store.getMeta('usageProbeOk') : null;
    const cp = o.store ? o.store.getMeta('usageClaudeProbe') : null;
    this.okAt = isObj(ok) ? { ...ok } : isObj(cp) && num(cp.okAt) ? { claude: cp.okAt } : {};
    this.why = {};
    this.account = o.account || accountOf(process.env); // P428: 판의 Claude 계정(알약에 세는 계정)
    this.lines = new Map(); // P428: 판과 다른 Claude 계정의 상태 줄 값(계정 열쇠 → 구독 값). 알약에는 세지 않고 그 계정 세션끼리만 맞춘다
    // P451: 원격 기계 세션이 알린 값(기계 이름 → { agy: 구독 값 }, 판 기록 meta usageRemote). 이 PC 값(data)·알림과 섞지 않는다(같은 Google 계정이어도)
    const rm = o.store ? o.store.getMeta('usageRemote') : null;
    this.remote = isObj(rm) ? Object.fromEntries(Object.entries(rm).filter(([, v]) => isObj(v))) : {};
    this.lastSent = 0;
    this.timer = null;
  }
  start() {
    this.tick();
    const ms = this.o.pollMs ?? 30000;
    if (ms > 0) { this.timer = setInterval(() => this.tick(), ms); if (this.timer.unref) this.timer.unref(); }
  }
  tick() { this.pollCodex(); this.maybePlan(); for (const k of PERIODIC_PROBES) this.maybeProbe(k, { hint: this.hints.has(k) }); }
  settingsNow() { return this.o.settings ? this.o.settings() || {} : {}; }
  probeOn() { return this.settingsNow().usageProbe !== false; }
  staleMs() { const m = Number(this.settingsNow().usageProbeMin); return (Number.isFinite(m) && m > 0 ? m : 10) * 60000; }
  // 탐침이 보는 값(잔액은 둘 가운데 더 낡은 것)
  probeEntry(k) {
    if (k !== 'balance') return this.data[k];
    const list = ['deepseek', 'openrouter'].map((p) => this.data[p]).filter(Boolean);
    return list.length ? list.reduce((a, b) => (a.at < b.at ? a : b)) : null;
  }
  // 탐침 하나를 부를지 보고 부른다 → Promise<bool>(불렀나)
  maybeProbe(k, { force = false, open = false, hint = false } = {}) {
    const fn = this.probe[k];
    if (typeof fn !== 'function') return Promise.resolve(false);
    const now = this.now();
    const t = this.tries[k] || {};
    let ok;
    if (k === 'balance') ok = shouldProbe({ on: this.probeOn(), stale: force || staleOf(this.probeEntry(k), now, this.staleMs()), busy: false, inflight: this.probing.has(k), lastTry: t.at, lastOk: t.ok !== false, now, staleMs: force ? 0 : this.staleMs() });
    else {
      const e = this.data[k];
      ok = probeDue({ on: this.probeOn(), inflight: this.probing.has(k), busy: !!(this.o.busy && this.o.busy(k)), now, staleMs: this.staleMs(), lastTry: t.at || 0, lastOk: t.ok !== false, fresh: e && num(e.at) && !(open && k === 'claude') ? e.at : 0 /* 펼칠 때 Claude는 지난 탐침부터 센다: 일하는 세션이 받은 때를 계속 새로 해도 초기화권은 /usage만 안다 */, okAt: this.okAt[k] || 0, maxAgeMs: PROBE_MAX_MS[k] ?? Infinity, open, force, hint });
    }
    if (!ok) return Promise.resolve(false);
    return this.runProbe(k, fn);
  }
  async runProbe(k, fn) {
    const t0 = Date.now();
    const from = this.now();
    this.probing.add(k);
    const hinted = this.hints.delete(k);
    this.tries[k] = { at: this.now(), ok: true };
    this.sendNow();
    let r = null;
    try { r = await fn(); } catch (e) { if (this.o.log) this.o.log(`usage probe ${k} failed: ${e.message}`); }
    this.probing.delete(k);
    const list = (Array.isArray(r) ? r : r ? [r] : []).filter((e) => isObj(e) && ALL_PROVIDERS.includes(e.provider));
    // usage-rework: 실패는 { why }(PROBE_WHY). 값은 그대로 두고 까닭만 단다(추정 값으로 채우지 않는다)
    const why = list.length ? null : isObj(r) && PROBE_WHY.includes(r.why) ? r.why : 'fail';
    this.tries[k] = { at: this.now(), ok: list.length > 0 };
    if (PROVIDERS.includes(k)) {
      if (why) this.why = { ...this.why, [k]: why };
      else { const { [k]: _drop, ...rest } = this.why; this.why = rest; this.okAt = { ...this.okAt, [k]: this.now() }; if (this.o.store) this.o.store.setMeta('usageProbeOk', this.okAt); }
    }
    if (this.o.log) this.o.log(list.length ? `usage probe ${k}: ok ${Date.now() - t0}ms` : `usage probe ${k}: ${why} ${Date.now() - t0}ms`);
    let changed = false;
    // 탐침은 그 구독의 창을 한 번에 다 준다(complete). 합쳐 넣는다: 같은 창 안에서는 뚜렷이 낮을 때(초기화권)만 내리고, 읽지 못한 창이 아는 값을 지우지 않는다
    for (const e of list) if (EXTRAS.includes(e.provider) ? this.set(e, { force: true }) : this.ingest(e, { complete: true, full: e.full === true, live: true, force: true })) changed = true;
    if (!list.length && hinted) this.hints.add(k); // 못 물었으면 물러섬 뒤에 다시
    else if (list.length && this.data[k] && (this.data[k].windows || []).some((w) => w.drop && w.drop.at >= from)) this.hints.delete(k); // 묻는 동안 다른 세션이 단 같은 낌새는 풀렸다
    this.sendNow();
    return changed || list.length > 0;
  }
  // P314: 알약을 펼칠 때(usage.refresh). 낡은 것만 묻는다(Claude는 여기서만) → 지금 값
  refresh() {
    for (const k of OPEN_PROBES) this.maybeProbe(k, { open: true });
    return this.get();
  }
  sendNow() { this.lastSent = this.now(); if (this.o.broadcast) this.o.broadcast('usage.updated', this.get()); }
  stop() { clearInterval(this.timer); this.timer = null; }
  alertsOn() { const s = this.o.settings ? this.o.settings() || {} : {}; return s.usageAlerts !== false; }
  // P314: 알약 밖(EXTRAS) 값은 있을 때만 싣는다(옛 창·시험이 보는 꼴 그대로)
  get() { const remote = this.remoteView(); return { providers: Object.fromEntries(ALL_PROVIDERS.filter((p) => PROVIDERS.includes(p) || this.data[p]).map((p) => [p, this.data[p]])), alertsOn: this.alertsOn(), probeOn: this.probeOn(), probing: [...this.probing], why: { ...this.why }, at: this.now(), ...(remote ? { remote } : {}), ...(this.o.extra ? this.o.extra() : {}) }; } // P366: extra = SDK 세션 금액(sdkCosts, sdk-cost.mjs)
  pollCodex() {
    let r = null;
    try { r = this.codex.poll(); } catch (e) { if (this.o.log) this.o.log(`usage codex poll failed: ${e.message}`); }
    if (!r) return false;
    const e = codexUsageOf(r.rl, r.at || this.now());
    return e ? this.ingest(e, { live: true }) : false; // rollout 줄은 제 시각을 든 지금 값이다
  }
  // 상태 줄 명령이 알린 값. kind: claude | agy, account: 상태 줄 명령이 본 계정(P428) → { ok, changed, line? }
  //   P428: Claude는 창마다 합치고(mergeWindows), 그 계정의 합친 값을 상태 줄 입력 모양(line)으로 돌려준다. 상태 줄 명령이 그것을 입력에 넣어 사용자 상태 줄을 돌린다
  //   P451: machine(원격 기계 세션이 앞문으로 알린 것)이면 그 기계 칸에만 둔다(알약·알림·계정 맞추기 밖)
  //   usage-rework: live = 알린 세션이 지금 일하는 중(branch.mjs). 쉬는 세션의 같은 값은 받은 때를 새로 하지 않는다(그래야 세션이 쉬어도 판이 직접 묻는다)
  //   session = 알린 세션의 id(같은 세션이 앞서 알린 값과 견줘 새 응답인지 가린다)
  report(kind, input, account = null, { machine = null, live = true, session = null } = {}) {
    const at = this.now();
    const e = kind === 'claude' ? claudeUsageOf(input, at) : kind === 'agy' ? agyUsageOf(input, at) : null;
    if (machine) return this.reportRemote(String(machine), e);
    if (kind === 'claude') {
      const acct = accountKeyOf(account, this.account);
      if (acct === 'api') return { ok: false, changed: false, skipped: 'api' };
      if (acct !== 'main') {
        const prev = this.lines.get(acct) || null;
        const m = e ? { ...e, windows: mergeWindows(prev && prev.windows, e.windows, at) } : prev;
        if (m) this.lines.set(acct, m);
        return { ok: !!e, changed: false, other: true, line: rateLimitsOf(m, at) };
      }
      if (!e) return { ok: false, changed: false, line: rateLimitsOf(this.data.claude, at) };
      // P314: 상태 줄에는 모델별 주간 창이 없다. 탐침이 준 모델별 창(week:<모델>)은 세션 알림이 지우지 않는다(ingest)
      const before = this.data.claude;
      const news = this.noteSeen(session, e.windows, before, live, at);
      const changed = this.ingest(e, { live, changed: (id) => news[id] === 'changed' });
      if (this.resetHint(before, e.windows, news, live, at)) { this.hints.add('claude'); this.maybeProbe('claude', { hint: true }); }
      return { ok: true, changed, line: rateLimitsOf(this.data.claude, at) };
    }
    if (!e) return { ok: false, changed: false };
    return { ok: true, changed: this.ingest(e, { live }) };
  }
  // 세션이 알린 창마다 → 'new'(이 세션에서 처음 봄) | 'changed'(앞서 알린 값과 다름 = 새 응답) | 'same'. 세션을 모르면 늘 'new'
  //   초기화로 내린 창에서 판 값보다 높던 값이 더 오르기만 했으면(95 → 96, 판 2) 늦게 온 초기화 전 응답일 수 있어 'new'로 본다(올리지 않고 묻는다)
  //   쉬는 중에 처음 본 값은 idleAt을 달아 두고, 그 세션이 일하며 같은 값을 처음 되풀이할 때 한 번 'new'로 본다(판이 막 뜬 뒤 쉬는 알림이 먼저 오면
  //   그 뒤가 모두 'same'이라 초기화권을 묻지 못했다). 그 사이 /usage를 받았으면 이미 가려진 값이라 'same'이다
  noteSeen(session, windows, before = null, live = true, now = this.now()) {
    const last = (session && this.seen.get(session)) || {};
    const out = {}, cur = { ...last };
    for (const w of windows) {
      const p = last[w.id];
      out[w.id] = !p ? 'new' : p.usedPct === w.usedPct && Math.abs((p.resetsAt || 0) - (w.resetsAt || 0)) <= RESET_TOL_MS ? 'same' : 'changed';
      const b = before && (before.windows || []).find((x) => x.id === w.id);
      if (out[w.id] === 'changed' && b && b.drop && p.usedPct > b.usedPct && w.usedPct > p.usedPct && Math.abs((p.resetsAt || 0) - (w.resetsAt || 0)) <= RESET_TOL_MS) out[w.id] = 'new';
      let idleAt = null;
      if (out[w.id] === 'new') idleAt = live ? null : now;
      else if (out[w.id] === 'same' && num(p.idleAt)) { if (!live) idleAt = p.idleAt; else if ((this.okAt.claude || 0) < p.idleAt) out[w.id] = 'new'; }
      cur[w.id] = { usedPct: w.usedPct, resetsAt: w.resetsAt, ...(idleAt != null ? { idleAt } : {}) };
    }
    if (session) { this.seen.delete(session); this.seen.set(session, cur); if (this.seen.size > 500) this.seen.delete(this.seen.keys().next().value); }
    return out;
  }
  // 세션 값만으로는 내리지 않고 /usage를 한 번 물을 까닭인가: 새 응답(또는 일하는 세션의 처음 본 값)이 같은 창에서 뚜렷이 낮다,
  //   또는 초기화로 내린 창에 일하는 세션의 처음 본 값이 더 높다(옛 값인지 새로 쓴 것인지 모른다)
  resetHint(before, windows, news, live, now) {
    return windows.some((w) => {
      const p = before && (before.windows || []).find((x) => x.id === w.id);
      if (!knownW(p) || !sameWindow(p, w, now) || w.resetsAt <= now) return false;
      if (news[w.id] === 'same' || (news[w.id] === 'new' && !live)) return false;
      return p.usedPct - w.usedPct >= RESET_DROP_PCT || (!!p.drop && news[w.id] === 'new' && w.usedPct > p.usedPct);
    });
  }
  // usage-rework: 구독 값 하나를 들여온다(모든 출처가 이 길). 창마다 합치고(mergeWindows), 구독의 source·at은 가장 나중에 받은 창의 것.
  //   요금제·모델·크레딧은 새 값에 없으면 앞 값을 잇는다 → 바뀌었나
  //   full = 그 구독의 창을 빠짐없이 준 답(Codex app-server). 받은 때를 fullAt에 들고, 그보다 먼저 적힌 rollout 줄은 버린다(빠진 옛 창·옛 요금제가 되살아나지 않게)
  ingest(e, { complete = false, full = false, live = true, force = false, changed = null } = {}) {
    if (!e || !PROVIDERS.includes(e.provider)) return this.set(e, { force });
    const now = this.now();
    const prev = this.data[e.provider];
    const fullAt = full ? e.at : prev && num(prev.fullAt) ? prev.fullAt : null;
    if (!full && e.source === 'rollout' && fullAt != null && e.at <= fullAt) return false;
    const windows = mergeWindows(prev && prev.windows, stampWindows(e.windows, e.source, e.at), now, { complete, full, live, changed });
    const latest = windows.reduce((a, w) => (num(w.at) && (!a || w.at > a.at) ? w : a), null);
    const keep = (k) => (e[k] != null ? e[k] : prev && prev[k] != null ? prev[k] : null);
    return this.set({ provider: e.provider, source: latest ? latest.source : e.source, at: latest ? latest.at : e.at, windows, credits: keep('credits'), plan: keep('plan'), model: keep('model'), ...(fullAt != null ? { fullAt } : {}) }, { force });
  }
  // P451: 원격 기계의 값. P452: 값이 바뀌면 그 기계의 90% 알림을 본다(checkAlerts machine)
  reportRemote(machine, e) {
    if (!e || !PROVIDERS.includes(e.provider)) return { ok: false, changed: false, remote: true };
    const prev = isObj(this.remote[machine]) ? this.remote[machine][e.provider] : null;
    const same = sameUsage(prev, e);
    this.remote = { ...this.remote, [machine]: { ...(this.remote[machine] || {}), [e.provider]: e } };
    const now = this.now();
    if (same && now - this.lastSent < QUIET_BROADCAST_MS) return { ok: true, changed: false, remote: true };
    if (this.o.store) this.o.store.setMeta('usageRemote', this.remote);
    this.lastSent = now;
    if (this.o.broadcast) this.o.broadcast('usage.updated', this.get());
    if (!same) this.checkAlerts(e, machine);
    return { ok: true, changed: !same, remote: true };
  }
  // P451: usage.get의 remote 칸. o.machines() → 등록 기계 [{ name, state, connected }] | null(개발자 스위치 꺼짐: 칸 없음)
  remoteView() {
    if (typeof this.o.machines !== 'function') return null;
    let list = null;
    try { list = this.o.machines(); } catch { list = null; }
    return remoteViewOf(list, this.remote);
  }
  set(e, { force = false } = {}) {
    if (!e || !ALL_PROVIDERS.includes(e.provider)) return false; // P347: 걷은 구독(옛 hermes 등)은 받지 않는다
    if (e.provider === 'claude' && e.plan == null && isObj(this.plans.claude) && this.plans.claude.plan) e = { ...e, plan: this.plans.claude.plan }; // P414: 요금제는 따로 읽어 잇는다
    const prev = this.data[e.provider];
    const same = sameUsage(prev, e);
    this.data[e.provider] = e;
    const now = this.now();
    if (same && !force && now - this.lastSent < QUIET_BROADCAST_MS) return false;
    this.save();
    this.lastSent = now;
    if (this.o.broadcast) this.o.broadcast('usage.updated', this.get());
    if (!same) this.checkAlerts(e);
    return !same;
  }
  save() { if (this.o.store) this.o.store.setMeta('usage', this.data); }
  // P414: Claude 요금제(probe.claudePlan → { plan } | null). 판이 뜰 때 한 번, 그 뒤 6시간마다(실패하면 30분 뒤). 설정 usageProbe를 끄면 묻지 않는다
  maybePlan() {
    const fn = this.probe.claudePlan;
    if (typeof fn !== 'function' || !this.probeOn() || this.planBusy) return Promise.resolve(false);
    const t = this.tries.claudePlan || {};
    const now = this.now();
    if (t.at && now - t.at < (t.ok === false ? FAIL_BACKOFF_MS : PLAN_PROBE_MS)) return Promise.resolve(false);
    return this.runPlan(fn);
  }
  async runPlan(fn) {
    this.planBusy = true;
    this.tries.claudePlan = { at: this.now(), ok: true };
    let r = null;
    try { r = await fn(); } catch { r = null; } // 오류 글은 로그에 쓰지 않는다(계정 정보가 섞일 수 있다)
    this.planBusy = false;
    const ok = isObj(r) && 'plan' in r;
    this.tries.claudePlan = { at: this.now(), ok };
    if (this.o.log) this.o.log(ok ? `usage plan claude: ${r.plan ? 'known' : 'none'}` : 'usage plan claude: no value');
    if (!ok) return false;
    const plan = typeof r.plan === 'string' && r.plan ? r.plan : null;
    this.plans = { ...this.plans, claude: { plan, at: this.now() } };
    if (this.o.store) this.o.store.setMeta('usagePlan', this.plans);
    const e = this.data.claude;
    if (e && e.plan !== plan) { this.set({ ...e, plan }, { force: true }); return true; }
    return false;
  }
  // P452: 원격 알림은 개발자 스위치가 켜졌고(machines()가 목록) 그 기계가 등록돼 있을 때만
  remoteAlertsOn(machine) {
    if (typeof this.o.machines !== 'function') return false;
    let list = null;
    try { list = this.o.machines(); } catch { list = null; }
    return Array.isArray(list) && list.some((m) => isObj(m) && m.name === machine);
  }
  // machine: P452 원격 기계 값이면 그 이름(알림 사건에 machine 칸)
  checkAlerts(e, machine = null) {
    if (!this.alertsOn()) return [];
    if (machine != null && !this.remoteAlertsOn(machine)) return [];
    const now = this.now();
    const done = new Set(Object.keys(this.alerted));
    const list = machine != null ? remoteAlertsOf(machine, e, done, now) : alertsOf(e, done, now);
    if (!list.length) return [];
    for (const a of list) {
      this.alerted[a.key] = a.resetsAt ? a.resetsAt + 3600000 : now + 8 * 86400000;
      if (this.o.broadcast) this.o.broadcast('usage.alert', a);
      if (this.o.log) this.o.log(`usage alert ${a.machine ? `remote ${a.machine} ` : ''}${a.provider} ${a.window} ${a.usedPct}%`);
    }
    this.alerted = pruneAlerted(this.alerted, now);
    if (this.o.store) this.o.store.setMeta('usageAlerted', this.alerted);
    return list;
  }
  // 판이 띄우는 Claude Code의 statusLine(세션 설정 파일). 사용자 상태 줄은 부를 때마다 사용자 설정 파일에서 읽는다(padding만 여기서 옮긴다)
  claudeStatusLine() {
    if (!this.o.script) return null;
    const u = this.o.claudeUserSettings ? readJson(this.o.claudeUserSettings) : null;
    const sl = u && isObj(u.statusLine) ? u.statusLine : null;
    const every = sl && num(sl.refreshInterval) && sl.refreshInterval >= 1 ? sl.refreshInterval : STATUSLINE_REFRESH_S; // P428: 사용자 값이 이긴다
    return { type: 'command', command: statusLineCommand({ node: this.o.node, script: this.o.script, kind: 'claude', userSettings: this.o.claudeUserSettings || null }), ...(sl && num(sl.padding) ? { padding: sl.padding } : {}), refreshInterval: every };
  }
  // 판이 띄우는 AGY의 statusLine(--settings). userLine = 호출자 --settings의 statusLine(있으면). 사용자 명령(호출자 것, 없으면 AGY 설정의 것)을 이어 부르고,
  //   사용자 명령이 없으면 AGY 기본 줄을 그대로 두도록 stack_with_default로 쌓고 판 명령은 아무것도 쓰지 않는다
  agyStatusLine(userLine = null) {
    if (!this.o.script) return null;
    let line = isObj(userLine) ? userLine : null;
    if (line && line.enabled === false) return null; // 사용자가 상태 줄을 껐다
    let cmd = line && typeof line.command === 'string' && line.command.trim() ? line.command.trim() : null;
    if (!cmd && !line) {
      const g = this.o.agyUserSettings ? readJson(this.o.agyUserSettings) : null;
      const gl = g && isObj(g.statusLine) ? g.statusLine : null;
      if (gl && gl.enabled === false) return null;
      if (gl && typeof gl.command === 'string' && gl.command.trim()) { cmd = gl.command.trim(); line = gl; }
    }
    if (cmd && cmd.includes('atrium-statusline')) cmd = null;
    const base = { ...(line || {}), type: 'command', enabled: true, command: statusLineCommand({ node: this.o.node, script: this.o.script, kind: 'agy', userCommand: cmd, quietDefault: !cmd, shim: this.o.agyShim || null }) };
    return cmd ? base : { ...base, stack_with_default: true };
  }
}

