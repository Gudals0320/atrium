// P448: 셸 노드에서 띄운 에이전트가 상태(OSC 7501)를 지우지 않고 끝났을 때 노드를 셸로 되돌린다.
// 잰 것(P448 기록): claude·codex는 끝날 때 상태를 지워 놓임(agent_released)이 곧 오지만, agy는 끝나며 idle을 남기고,
//   ssh 너머 원격 에이전트가 끊기거나 PID로 끈 에이전트는 마지막 상태(blocked면 판은 응답 필요)를 남긴다. hc는 터미널의 뿌리 프로그램(셸)이
//   끝날 때까지 그 상태를 들고 있고(Windows에서 foreground·title은 늘 셸) 상태를 지우는 RPC도 없다. 그래서 판이 끝남을 확인한다.
// - 기준은 자식 프로세스다: 셸 아래 자식(conhost 빼고)이 하나라도 있으면(ssh, tmux, npm …) 놓지 않는다. 판의 프로세스 표 읽개
//   (resources.readTable: 도우미 snapshot, 없으면 PowerShell CIM 한 번)로 한 차례에 한 번 읽고, 읽지 못하거나 표에 그 셸이 없으면(이 PC의 프로세스가 아님) 아무것도 하지 않는다.
// - 빠른 길(방아쇠): 화면 끝 줄이 그 셸의 빈 프롬프트(pwsh·cmd·bash류)로 두 번 잇달아(셸 읽기 주기 2초) 보이면 표를 읽는다.
//   자식이 있었으면 화면이 바뀔 때까지 다시 읽지 않는다. 모르는 셸은 느린 길만.
// - 느린 길: SHELL_RETURN_SLOW_MS마다 한 번, 바뀐 노드 모두를 표 하나로 본다(끈 TUI가 남긴 줄이 프롬프트 아래에 있어 끝 줄이 프롬프트가 아닌 때).
// - 끝났으면 어댑터가 남은 상태를 낡은 것으로 지운다(releaseStaleStatus) → 상태 지움과 같은 놓임(300ms 들고 있음, P378) → demoteToShell.
import { bornAfter } from './resources.mjs';

export const SHELL_RETURN_POLLS = 2;
export const SHELL_RETURN_SLOW_MS = 30000;

const FAMILIES = [[/^(pwsh|powershell)(\.exe)?$/i, 'pwsh'], [/^cmd(\.exe)?$/i, 'cmd'], [/^(bash|sh|zsh|dash)(\.exe)?$/i, 'posix']];
// 셸 실행 파일 이름(경로 가능) → 프롬프트 꼴. 모르면 null
export function shellFamily(name) {
  const base = String(name || '').split(/[\\/]/).pop();
  for (const [re, fam] of FAMILIES) if (re.test(base)) return fam;
  return null;
}
const PROMPT_END = { pwsh: /^PS [^>]*>$/, cmd: /^[A-Za-z]:\\[^>]*>$/, posix: /[$#]$/ };
// 화면 끝 줄(빈 줄 빼고)이 그 셸의 빈 프롬프트인가. 순수 함수
export function promptBack(text, family) {
  const re = PROMPT_END[family];
  if (!re) return false;
  const lines = String(text || '').split('\n').map((l) => l.trimEnd()).filter((l) => l.trim());
  return lines.length > 0 && re.test(lines[lines.length - 1]);
}
// 표(Map pid → { pid, ppid, name, created })에서 셸 PID 바로 아래 자식(conhost 빼고, PID 재사용 거름 P168). 표나 그 셸이 없으면 null(모른다). 순수 함수
export function shellChildren(table, pid) {
  const procs = table && table.procs;
  const sh = procs && procs.get(Number(pid));
  if (!sh) return null;
  return [...procs.values()].filter((p) => Number(p.ppid) === Number(pid) && Number(p.pid) !== Number(pid) && bornAfter(p, sh) && !/^conhost\.exe$/i.test(p.name || ''));
}
// 셸에서 바뀐 에이전트 노드(판이 띄우거나 판에 올린 에이전트 세션은 아니다)
export function returnCandidate(b, s) {
  return !!(s && s.kind !== 'shell' && s.paneId && s.rt && s.rt.shellBase && s.rt.term && s.rt.term.present && !s.rt.exit && !s._promoting
    && !b.hooked(s) && !b.termStopping && !(b.killing && b.killing.has(s.sessionId)));
}

// pollShells 끝에서 부른다. → 셸로 놓은 세션 이름들
export async function checkShellReturns(b, now = Date.now()) {
  const a = b.adapter;
  const readTable = b.resources && b.resources.readTable;
  if (!a || typeof a.releaseStaleStatus !== 'function' || typeof readTable !== 'function') return [];
  const slow = now - (b._shellReturnAt || 0) >= SHELL_RETURN_SLOW_MS;
  const want = [];
  for (const s of [...b.sessions.values()]) {
    if (!returnCandidate(b, s)) { s._shellBack = null; continue; }
    const info = await a.processInfo(s.paneId).catch(() => null);
    const pid = info && info.shell_pid;
    if (!pid) continue;
    const sh = (info.foreground_processes || []).find((p) => Number(p.pid) === Number(pid));
    const fam = shellFamily(sh && sh.name);
    const text = fam ? await a.readScreen(s.paneId, { source: 'visible' }).catch(() => null) : null;
    const key = text == null ? null : `${text.length}:${text.slice(-400)}`;
    const prev = s._shellBack || {};
    const n = text != null && promptBack(text, fam) ? (prev.n || 0) + 1 : 0;
    s._shellBack = { n, key, checked: prev.checked || null };
    const fast = n >= SHELL_RETURN_POLLS && prev.checked !== key;
    if (fast || slow) want.push({ s, pid, key, fast });
  }
  if (slow) b._shellReturnAt = now;
  if (!want.length) return [];
  const table = await Promise.resolve().then(() => readTable()).catch(() => null);
  if (!table) return []; // 읽지 못하면 아무것도 하지 않는다
  const out = [];
  for (const { s, pid, key, fast } of want) {
    if (!b.sessions.has(s.sessionId) || !returnCandidate(b, s)) continue;
    const kids = shellChildren(table, pid);
    if (kids === null) continue; // 이 PC 표에 없는 셸: 모른다
    if (kids.length) { if (fast && s._shellBack) s._shellBack.checked = key; continue; }
    if (!a.releaseStaleStatus(s.paneId)) continue;
    s._shellBack = null;
    b.store.addEvent(s.sessionId, 'shell_return', { agent: s.kind, via: fast ? 'prompt' : 'procs' });
    b.log(`shell ${s.name}: ${s.kind} left without clearing its status (${fast ? 'prompt back' : 'no child process'}); back to shell`);
    out.push(s.name);
  }
  return out;
}
