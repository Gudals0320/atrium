// heavy: atrium heavy -- <명령>의 CLI 쪽(판 세션 atrium-child.mjs와 사람 atrium.mjs가 함께 쓴다). 판(heavy.mjs)에 줄 서고, 차례가 오면
//   명령을 이 프로세스의 자식으로 부른 자리(cwd)에서 돌린다. 출력은 그대로(stdio inherit), 종료 코드는 그 명령의 것. 줄 서는 동안의 줄은 stderr로(바뀔 때만).
//   숨(beat)은 기다리는 동안과 도는 동안 beatMs마다. 판이 답하지 않으면 차례 없이 바로 돌린다(일을 막지 않는다).
//   Windows에서는 명령을 띄우기 전에 이 프로세스를 낮은 우선순위(BelowNormal)로 내려 명령과 그 자식이 물려받는다(ATRIUM_HEAVY_PRIORITY=normal이면 안 내린다).
import os from 'node:os';
import { spawn } from 'node:child_process';
import { makeT } from './texts/index.mjs';
import { TEXTS } from './texts/heavy.mjs';
const t = makeT(TEXTS, 'heavy');

// 인자 → 셸 한 줄. 하나면 그대로(셸 글), 여럿이면 빈칸·따옴표가 든 낱말만 큰따옴표로 감싼다
export function commandLine(args = []) {
  if (args.length === 1) return String(args[0]);
  return args.map((a) => { const s = String(a); return /[\s"&|<>^]/.test(s) ? '"' + s.replace(/"/g, '\\"') + '"' : s; }).join(' ');
}
// argv를 -- 앞뒤로 나눈다: { flags: { name }, cmd: [...] }. -- 가 없으면 이름 깃발 뒤 낱말 모두가 명령
export function splitHeavyArgv(argv = []) {
  const i = argv.indexOf('--');
  const head = i >= 0 ? argv.slice(0, i) : argv;
  let cmd = i >= 0 ? argv.slice(i + 1) : [];
  const flags = {}; const rest = [];
  for (let k = 0; k < head.length; k++) { if (head[k] === '--name') { flags.name = head[k + 1]; k++; } else rest.push(head[k]); }
  if (i < 0) cmd = rest; else if (rest.length) cmd = [...rest, ...cmd];
  return { flags, cmd };
}
export const lowersHeavyPriority = (env = process.env, platform = process.platform) => platform === 'win32' && String(env.ATRIUM_HEAVY_PRIORITY || '').trim().toLowerCase() !== 'normal';
// 줄 서는 동안 보일 한 줄(순수)
export function queueLine(v, lang = 'en') {
  const a = v.ahead || [];
  return t(lang, 'queued', { position: v.position, ahead: a[0] || null, more: Math.max(0, a.length - 1) });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// call(body) → 판 결과(던지면 판이 답하지 않음). 돌려주는 값: 명령의 종료 코드
export async function runHeavy({ call, cmd, name = null, lang = 'en', beatMs = 5000, cwd = process.cwd(), env = process.env, write = (s) => process.stderr.write(s + '\n'), spawnFn = spawn, onSignal = (fn) => { process.on('SIGINT', fn); process.on('SIGTERM', fn); } }) {
  if (!cmd || !cmd.length) { write(t(lang, 'usage')); return 2; }
  const line = commandLine(cmd);
  const body = { cmd: line, cwd, pid: process.pid, ...(name ? { name: String(name) } : {}) };
  let v = null, board = true;
  try { v = await call({ action: 'join', ...body }); }
  catch (e) { board = false; write(t(lang, 'noBoard', { why: e.message || e.code || 'error' })); }
  let last = '';
  while (board && v && !v.granted) {
    const q = queueLine(v, lang);
    if (q !== last) { write(q); last = q; }
    await sleep(beatMs);
    try {
      const r = await call({ action: 'beat', id: v.id });
      if (r && r.gone) { write(t(lang, 'rejoined')); v = await call({ action: 'join', ...body }); } else v = r;
    } catch { /* 판이 잠깐 답하지 않는다: 숨만 다시 */ }
  }
  if (board && v && last) write(t(lang, 'granted', { ms: v.waitedMs, cmd: line }));
  if (lowersHeavyPriority(env)) { try { os.setPriority(process.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch {} }
  const child = spawnFn(line, { cwd, env, stdio: 'inherit', shell: true, windowsHide: false });
  let id = v && v.id;
  const timer = board && id ? setInterval(async () => {
    try { const r = await call({ action: 'beat', id }); if (r && r.gone) { const j = await call({ action: 'join', ...body, running: true }); id = j.id; } } catch {}
  }, beatMs) : null;
  onSignal(() => { try { child.kill(); } catch {} });
  const code = await new Promise((res) => { child.on('error', () => res(127)); child.on('exit', (c, sig) => res(c ?? (sig ? 1 : 0))); });
  if (timer) clearInterval(timer);
  if (board && id) { try { await call({ action: 'leave', id, code }); } catch {} }
  return code;
}
