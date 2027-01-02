// heavy: atrium heavy -- <명령>의 CLI 쪽(판 세션 atrium-child.mjs와 사람 atrium.mjs가 함께 쓴다). 판(heavy.mjs)에 줄 서고, 차례가 오면
//   명령을 이 프로세스의 자식으로 부른 자리(cwd)에서 돌린다. 출력은 그대로(stdio inherit), 종료 코드는 그 명령의 것. 줄 서는 동안의 줄은 stderr로(바뀔 때만).
//   숨(beat)은 기다리는 동안과 도는 동안 beatMs마다. 판이 답하지 않으면 차례 없이 바로 돌린다(일을 막지 않는다).
//   atrium heavy --list(--status)는 표만 보이고 줄 서지 않는다. 판이 답하지 않아도 아무것도 돌리지 않는다.
//   Windows에서는 명령을 띄우기 전에 이 프로세스를 낮은 우선순위(BelowNormal)로 내려 명령과 그 자식이 물려받는다(ATRIUM_HEAVY_PRIORITY=normal이면 안 내린다).
import os from 'node:os';
import { spawn } from 'node:child_process';
import { makeT } from './texts/index.mjs';
import { TEXTS } from './texts/heavy.mjs';
const t = makeT(TEXTS, 'heavy');

export const HEAVY_MAX_WAIT_MS = 180_000; // 기본 대기 상한(3분, LLM KV 캐시 만료 전 우회)

// 인자 → 셸 한 줄. 하나면 그대로(셸 글), 여럿이면 빈칸·따옴표가 든 낱말만 큰따옴표로 감싼다
export function commandLine(args = []) {
  if (args.length === 1) return String(args[0]);
  return args.map((a) => { const s = String(a); return /[\s"&|<>^]/.test(s) ? '"' + s.replace(/"/g, '\\"') + '"' : s; }).join(' ');
}
// argv를 -- 앞뒤로 나눈다: { flags: { name, maxWaitMs, list, help }, cmd: [...] }. -- 가 없으면 이름 깃발 뒤 낱말 모두가 명령
//   명령 앞의 모르는 --깃발(-- 없이)은 잘못 친 깃발이다: 명령으로 줄 세우지 않게 cmd를 비운다(사용법, 2)
export function splitHeavyArgv(argv = []) {
  const i = argv.indexOf('--');
  const head = i >= 0 ? argv.slice(0, i) : argv;
  let cmd = i >= 0 ? argv.slice(i + 1) : [];
  const flags = {}; const rest = [];
  for (let k = 0; k < head.length; k++) {
    const a = head[k];
    if (a === '--name') { flags.name = head[k + 1]; k++; }
    else if (!rest.length && a === '--max-wait') {
      const raw = head[k + 1]; k++;
      const s = raw == null ? '' : String(raw).trim();
      const n = s === '' ? NaN : Number(s);
      if (!Number.isFinite(n) || n < 0) return { flags: {}, cmd: [] };
      flags.maxWaitMs = n === 0 ? 0 : Math.max(1, Math.round(n * 1000));
    }
    else if (!rest.length && (a === '--list' || a === '--status')) flags.list = true;
    else if (!rest.length && i < 0 && a === '--help') flags.help = true;
    else if (!rest.length && i < 0 && String(a).startsWith('--')) return { flags: {}, cmd: [] };
    else rest.push(a);
  }
  if (i < 0) cmd = rest; else if (rest.length) cmd = [...rest, ...cmd];
  if ((flags.list || flags.help) && cmd.length) return { flags: {}, cmd: [] }; // 표 보기와 명령을 함께: 어느 쪽인지 모르니 돌리지 않는다
  return { flags, cmd };
}
// 대기 상한(ms) 결정: 인자 > 환경 변수 ATRIUM_HEAVY_MAX_WAIT_S(초) > 기본 HEAVY_MAX_WAIT_MS. 0이면 무제한 대기
export function resolveMaxWaitMs(maxWaitMs = null, env = process.env) {
  if (maxWaitMs != null) {
    const n = Number(maxWaitMs);
    if (Number.isFinite(n) && n >= 0) return Math.round(n);
  }
  const raw = env && env.ATRIUM_HEAVY_MAX_WAIT_S;
  if (raw != null && String(raw).trim() !== '') {
    const n = Number(String(raw).trim());
    if (Number.isFinite(n) && n >= 0) return n === 0 ? 0 : Math.max(1, Math.round(n * 1000));
  }
  return HEAVY_MAX_WAIT_MS;
}
export const lowersHeavyPriority = (env = process.env, platform = process.platform) => platform === 'win32' && String(env.ATRIUM_HEAVY_PRIORITY || '').trim().toLowerCase() !== 'normal';
// 줄 서는 동안 보일 한 줄(순수)
export function queueLine(v, lang = 'en') {
  const a = v.ahead || [];
  return t(lang, 'queued', { position: v.position, ahead: a[0] || null, more: Math.max(0, a.length - 1) });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// 부르는 CLI가 곧바로 process.exit한다: Windows 파이프로 낸 글이 잘리지 않게 다 쓸 때까지 기다린다
const toStdout = (s) => new Promise((r) => process.stdout.write(s + '\n', () => r()));

// 두 CLI가 부르는 자리. 돌려주는 값: 종료 코드
export async function heavyCli({ argv, name = null, ...o }) {
  const { flags, cmd } = splitHeavyArgv(argv);
  if (flags.help) { await (o.out || toStdout)(t(o.lang || 'en', 'usage')); return 0; }
  if (flags.list) return listHeavy(o);
  return runHeavy({ ...o, cmd, name: flags.name || name, ...(flags.maxWaitMs !== undefined ? { maxWaitMs: flags.maxWaitMs } : {}) });
}
export async function listHeavy({ call, lang = 'en', out = toStdout, write = (s) => process.stderr.write(s + '\n') }) {
  let r;
  try { r = await call({ action: 'list' }); }
  catch (e) { write(t(lang, 'listFail', { why: e.message || e.code || 'error' })); return 1; }
  const turns = r.turns || [];
  const on = turns.filter((x) => x.running), waiting = turns.filter((x) => !x.running); // 판이 다시 뜬 뒤 다시 든 도는 것은 표 끝에 있다
  if (!turns.length) { await out(t(lang, 'listNone', { slots: r.slots })); return 0; }
  await out([t(lang, 'listHead', { slots: r.slots, running: on.length, waiting: waiting.length }),
    ...on.map((x) => t(lang, 'listRow', { position: 0, name: x.name, cmd: x.cmd, ms: x.ms })),
    ...waiting.map((x, i) => t(lang, 'listRow', { position: i + 1, name: x.name, cmd: x.cmd, ms: x.ms }))].join('\n'));
  return 0;
}

// call(body) → 판 결과(던지면 판이 답하지 않음). 돌려주는 값: 명령의 종료 코드
export async function runHeavy({ call, cmd, name = null, lang = 'en', beatMs = 5000, maxWaitMs = null, now = () => Date.now(), cwd = process.cwd(), env = process.env, write = (s) => process.stderr.write(s + '\n'), spawnFn = spawn, onSignal = (fn) => { process.on('SIGINT', fn); process.on('SIGTERM', fn); } }) {
  if (!cmd || !cmd.length) { write(t(lang, 'usage')); return 2; }
  const line = commandLine(cmd);
  const body = { cmd: line, cwd, pid: process.pid, ...(name ? { name: String(name) } : {}) };
  const limitMs = resolveMaxWaitMs(maxWaitMs, env);
  let v = null, board = true;
  try { v = await call({ action: 'join', ...body }); }
  catch (e) { board = false; write(t(lang, 'noBoard', { why: e.message || e.code || 'error' })); }
  let last = '';
  const waitStart = now();
  let timedOut = false;
  while (board && v && !v.granted) {
    const waited = now() - waitStart;
    if (limitMs > 0 && waited >= limitMs) {
      timedOut = true;
      if (v.id) { try { await call({ action: 'leave', id: v.id, why: 'timeout' }); } catch {} }
      write(t(lang, 'waitTimeout', { ms: waited, cmd: line }));
      break;
    }
    const q = queueLine(v, lang);
    if (q !== last) { write(q); last = q; }
    const waitSlice = limitMs > 0 ? Math.min(beatMs, Math.max(0, limitMs - (now() - waitStart))) : beatMs;
    await sleep(waitSlice);
    try {
      const r = await call({ action: 'beat', id: v.id });
      if (r && r.gone) { write(t(lang, 'rejoined')); v = await call({ action: 'join', ...body }); } else v = r;
    } catch { /* 판이 잠깐 답하지 않는다: 숨만 다시 */ }
  }
  if (board && v && !timedOut && last) write(t(lang, 'granted', { ms: v.waitedMs, cmd: line }));
  if (lowersHeavyPriority(env)) { try { os.setPriority(process.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch {} }
  const child = spawnFn(line, { cwd, env, stdio: 'inherit', shell: true, windowsHide: false });
  let id = timedOut ? null : (v && v.id);
  const timer = board && id ? setInterval(async () => {
    try { const r = await call({ action: 'beat', id }); if (r && r.gone) { const j = await call({ action: 'join', ...body, running: true }); id = j.id; } } catch {}
  }, beatMs) : null;
  onSignal(() => { try { child.kill(); } catch {} });
  const code = await new Promise((res) => { child.on('error', () => res(127)); child.on('exit', (c, sig) => res(c ?? (sig ? 1 : 0))); });
  if (timer) clearInterval(timer);
  if (board && id) { try { await call({ action: 'leave', id, code }); } catch {} }
  return code;
}
