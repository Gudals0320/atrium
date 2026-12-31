// P21(ARCH 4절 D4 잠재우기) → P24: 리포(워크스페이스) 단위로 잠재우고 깨운다.
// - 잠재우기: 리포 하나에 sleepAfterMin(분, 0이면 끔) 동안 아무 일이 없으면 그 리포의 잠재울 수 있는 세션(판이 띄운 Claude Code)을 모두 잠재운다.
//   세션 하나는 claude를 /exit로 끝내고 그 터미널 패널(작업 공간)까지 닫는다(셸과 MCP 서버도 끝난다). 세션은 판에 남는 상태 sleeping이다
//   (노드, 자리, 덩어리, 연결, 부모·자식, 메모, 이름 그대로). 세션 하나만 잠드는 규칙은 없다(P24에서 뺌). 셸과 다른 종류는 그대로 둔다.
// - "아무 일"(sessionActivity): 그 리포의 어떤 세션이든 일하는 중·내 차례·신뢰 대기·시작 중, 전달 대기, 보내지 않은 초안,
//   화면에서 보는 노드(초점, 가까이 얼굴), 다른 리포에서 일하는 하위 세션이 있는 부모(그리고 P21처럼 일하는 부모의 하위 세션).
//   P159: 부모·하위는 일 관계(일 부모)로 센다. 동료·독립은 서로를 깨어 있게 하지 않는다.
//   사람이 손댄 때(보기·입력·보내기)는 쉬기 시작한 때(idleSince)로 센다. 마지막 일이 끝난 뒤 정한 시간이 지나야 잠재운다(일이 보인 때를 tick마다 기억한다).
//   P105: 도는 Claude Code 뒤 일(뒤 셸·뒤 하위 에이전트, backgroundOf)도 일이다. /exit에 뒤 일 확인 창이 뜨거나 claude가 끝나지 않으면 Esc로 화면을 돌리고
//   그 세션은 다음 활동까지(또는 SLEEP_RETRY_MS, 실패마다 두 배) 다시 잠재우지 않는다. 셸 세션과 같은 작업 공간의 다른 패널은 끄지 않는다(이 패널만 닫는다).
// - 깨우기: 잠든 리포의 노드 하나를 누르거나 그 리포의 세션 하나에 글을 보내면 그 리포에서 잠든 세션을 모두 깨운다.
//   부른 세션을 먼저 깨우고 나머지는 WAKE_STAGGER_MS 간격으로 차례로 띄운다(claude 여럿이 한꺼번에 뜨는 부담을 나눈다). 글은 그 세션이 준비된 뒤 대기열이 보낸다.
//   같은 대화 ID로 새 작업 공간을 만들어 판의 인자로 이어 간다(J1 recreate_resume과 같은 길, 갈라 열기 없음). 실패하면 까닭을 남기고 잠듦으로 둔다.
// - P111 세션 규칙: 리포가 바빠도(지휘 세션이 일하는 동안) sessionSleepAfterMin(분, 0이면 끔) 동안 쉰 세션은 혼자 잠재운다(sessionSleepPlan).
//   "쉼"은 sessionActivity를 그 세션 하나에 적용한 것이고, 일하는 자손(하위의 하위까지)이 있으면 잠재우지 않는다.
//   일하는 부모는 막지 않는다(늘 일하는 지휘 세션 아래 끝난 워커가 남지 않게. 부모가 atrium prompt로 부르면 판이 그 세션을 깨운다).
//   tick은 리포 규칙을 먼저 본다. 잠든 세션은 rt.sleep.scope에 까닭(repo | session)을 남긴다. 리포 규칙이 리포를 잠재워도 혼자 잠든 세션은 session 그대로다.
//   깨우기: 혼자 잠든 세션(scope session)은 그 세션만 깨운다. 리포째 잠든 세션을 깨우면 리포째 잠든 세션만 함께 깨운다(혼자 잠든 세션은 그대로).
//   이름표 메뉴의 "이 리포 깨우기"(workspace.wake)는 사람이 리포를 고른 것이라 둘 다 깨운다.
import fs from 'node:fs';
import { buildStartArgs, buildResumeArgs, transcriptPathFor } from './launch.mjs';
import { resumeModel } from './model-now.mjs'; // P227: 이어 갈 모델·노력 수준
import { deriveState, userExitCode } from './state.mjs';
import { waitClaudeExitOr } from './worktree-exit.mjs'; // P71, P105
import { startOpt, paneKeysOpt } from './launchers.mjs'; // P97: 실행 명령. P444: 셸 세션의 넣을 키
import { readProcessTable, descendants, mb, childCommands, isToolCommand, suspectTree, logOnce } from './resources.mjs';
import { workspaceNames } from './workspaces.mjs';
import { m, keyed } from './msg.mjs';
import { boardLang } from './notice-lang.mjs'; // P420: 창·CLI 오류 글은 판 언어
import { makeT } from './texts/index.mjs';
import { TEXTS } from './texts/sessions.mjs';
import { resumable, harnessResumable } from './harness.mjs'; // P170: 판이 이어 갈 수 있는 하네스(codex, opencode, pi)
import { syncAgyConvId } from './keep-worker.mjs'; // AGY --keep /clear 뒤 새 대화 ID 갱신
import { readDraftBox } from './draft-aside.mjs'; // P170: 하네스 입력 칸에 보내지 않은 글이 있는가
import { resumeCwdOf, humanWake, tellParent, tellSession, goneParentText } from './home-wt.mjs'; // P412: 제 워크트리에서 이어 가기
import { innerWork, fileSignals, readerSignals, procsCpuMs } from './inner-work.mjs';
import { schedHolds, schedList, parseExitTasks, carryMatch } from './cc-sched.mjs'; // P398: 옮겨 싣기
import { carryCreate, carryDrop } from './cc-carry.mjs'; // P398
import { agyInputBox, agyDialogOf, stripInputNoise } from './screen.mjs'; // P398: AGY 바로 넣기
import { sessionMachine } from './remote/machines.mjs'; // P455: 원격 기계 세션도 같은 규칙으로 잠재우고 깨운다
import { machineReachable, machineOfflineError, createRemotePane, tellParentOffline, machineBack } from './remote/remote-wake.mjs'; // P455
import { dshHomeOf, findDshSession, readDshEvents, dshJobsOf } from './dsh.mjs'; // P398: dsh 기록의 job // P395: Claude Code 자체 예약(ScheduleWakeup·CronCreate) // P329: procsCpuMs(표의 CPU 100ns → ms) // P296: 자체 오케스트레이션 세션의 안 일(바쁨 신호)
import { runJob } from './loop-watch.mjs';
import { limitStay, LIMIT_LATE_MS, atRest } from './session-hold.mjs';
import { agyItems, agyNowFresh } from './agy-tasks.mjs'; // AGY 대화 기록의 도는 작업
const T = makeT(TEXTS, 'sessions'); // P420: 잠재우기·깨우기 글(en|ko)
// 판 언어 글(창 오류 message). keyed(…) 안에서 T(boardLang(b), '…')를 쓰면 창 시험(p16-i18n)이 그 사전 열쇠를 창 열쇠로 읽는다
const BT = (b, key, vars) => T(boardLang(b), key, vars);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function apiError(code, message) { return Object.assign(new Error(message), { code }); }
function pidAlive(pid) { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } }

export const SLEEP_TICK_MS = 30000;
const INNER_RESCAN_MS = 5000; // P296 // 저절로 잠재울 리포를 보는 간격
export const WAKE_READY_MS = 90000; // 깨운 claude가 준비될 때까지 기다리는 상한
export const WAKE_SETTLE_MS = 2500; // 준비된 뒤 입력 칸이 Enter를 받을 때까지 더 기다리는 시간(그동안 전달은 기다린다)
export const WAKE_STAGGER_MS = 1500;
// sched-wake: 예약·대기 글 때문에 깨우다 claude가 시작 직후(hook 하나 없이) 끝나면 글을 바로 취소하지 않고 이 간격 뒤 다시 깨운다(차례로, 모두 실패하면 그때 취소).
//   판이 막 켜진 뒤 WAKE_BOOT_MS 안의 실패는 간격을 두 배로(로그인·네트워크가 아직 준비되지 않았을 수 있다). 끝 화면(오류 줄)은 WAKE_EXIT_SETTLE_MS까지 기다려 읽는다
export const WAKE_RETRY_MS = [30000, 120000, 300000];
export const WAKE_BOOT_MS = 120000;
export const WAKE_EXIT_SETTLE_MS = 2500;
// 다시 깨울 만한 깨우기 실패인가: 시작 직후 끝남(resume_failed), hook 0개, 판이 끄라고 하지 않았고 사람이 끝낸 것(user)도, 사람이 신뢰 질문에서 거절한 것(짐작 아닌 trust_declined)도 아니다. 순수 함수
export function transientWakeExit(x, hooks = 0) {
  if (!x || x.requested || hooks > 0 || userExitCode(x.code)) return false; // 종료 코드 0·130·콘솔 Ctrl+C는 사람이 끝낸 것으로 본다(hook 없이 곧 끝나 짐작한 신뢰 거부가 되어도)
  return x.kind === 'other' || (x.kind === 'trust_declined' && !!x.guessed);
}
const TICK_GAP_MS = 2 * 60000; // tick 사이가 이보다 더 벌어지면 PC가 절전이었다고 본다
const LEARN_MS = 30000; // P170: 하네스 대화 ID 찾기 간격(세션마다) // 리포를 깨울 때 세션 사이 간격
export const REMOTE_LEARN_MS = 60000; // P455: 원격 AGY 대화 ID 찾기(ssh) 세션마다 최소 간격. 뜬 뒤 한 번, 그 뒤로는 턴이 끝날 때만
export const REMOTE_FIRST_MS = 15000; // P455: 뜬 뒤 이만큼 지나 처음 찾는다
const BUSY = new Set(['working', 'waiting', 'trust_wait', 'starting']); // 하위·부모 세션이 "일하는 중"
// P105: 잠재우기가 실패한 세션(/exit 뒤에도 claude가 남음, 뒤 일 확인 창)은 다음 활동까지, 또는 이 간격(실패할 때마다 두 배, 상한 MAX)이 지나야 다시 해 본다
export const SLEEP_RETRY_MS = 30 * 60000;
export const SLEEP_RETRY_MAX_MS = 4 * 60 * 60000;
// P105: hook(Stop의 background_tasks)이 알려 준 뒤 일을 프로세스로 확인할 수 없을 때(뒤 하위 에이전트) 믿는 상한. 턴을 Esc로 끊어 Stop이 오지 않으면 기록이 낡는다
export const BG_HOOK_MAX_MS = 2 * 60 * 60000;
// 리포를 잠재우지 않는 까닭: 대상 없음(asleep, nothing), 일(sessionActivity), 시간(off, idle_short), terminal_down, 잠재우기 실패 뒤 기다림(sleep_failed, P105)
// P296: inner_work — 자체 오케스트레이션 세션이 안에서 일하는 중(바쁨 신호: 자손 프로세스·CPU·상태 파일). 손으로 잠재울 때도
// P395: scheduled — Claude Code 자체 예약(ScheduleWakeup·CronCreate, rt.sched)이 걸려 있다. /exit를 치지 않는다(대화에 /exit 줄이 남지 않고, 확인 창 글에 기대지 않는다)
// limit_wait — 곧 풀리는 사용량 한도를 기다리는 ★ 세션(저절로 잠재울 때만, 대상에서만 빠진다)
// P455: remote_unknown — 원격 세션의 뒤 일을 잴 수 없다(ssh ps 실패), machine_offline — 원격 기계에 닿지 않는다(끊김·스위치 꺼짐). 둘 다 일이 아니라 대상에서만 빠진다(이 PC 세션의 잠재우기를 막지 않는다)
export const SLEEP_REASONS = ['asleep', 'nothing', 'waking', 'working', 'needs_you', 'draft', 'delivering', 'inner_work', 'background', 'child_busy', 'parent_busy', 'viewing', 'off', 'idle_short', 'terminal_down', 'sleep_failed', 'scheduled', 'remote_unknown', 'machine_offline', 'limit_wait'];
const ACTIVITY = new Set(['waking', 'working', 'needs_you', 'draft', 'delivering', 'inner_work', 'background', 'child_busy', 'parent_busy', 'viewing', 'scheduled']);
export const isActivity = (why) => ACTIVITY.has(why);

// P105: 세션에 도는 Claude Code 뒤 일(뒤 셸·뒤 하위 에이전트)이 있는가. 순수 함수. → { n, via: 'process'|'hook' } | null
// hook: rt.bg(마지막 Stop·SubagentStop의 background_tasks, P92), scan: claude 바로 아래 도구 명령을 센 것 { at, n } | null(모름)
// - 도구 명령 프로세스(Bash·PowerShell 도구, MCP 서버 빼고)가 있으면 뒤 일이다(hook이 없는 옛 Claude Code도).
// - hook 목록은 BG_HOOK_MAX_MS까지 믿는다. hook 뒤에 프로세스를 보았는데 도구 명령이 없으면 뒤 셸은 끝났다(목록이 낡음). 뒤 하위 에이전트는 프로세스가 따로 없어 hook만 본다.
//   뒤 일이 끝나면 Claude Code가 새 턴(<task-notification>)을 돌리고 그 Stop이 목록을 줄이므로, 보통은 그 턴이 끝난 때부터 다시 쉰 시간을 센다.
export function backgroundOf(hook, scan, now = Date.now()) {
  if (scan && scan.n > 0) return { n: scan.n, via: 'process' };
  const tasks = hook && Array.isArray(hook.tasks) ? hook.tasks : [];
  if (!tasks.length || now - (hook.at || 0) > BG_HOOK_MAX_MS) return null;
  const left = scan && scan.at >= (hook.at || 0) ? tasks.filter((t) => t.type !== 'shell') : tasks;
  return left.length ? { n: left.length, via: 'hook' } : null;
}

// P246: Claude Code가 아닌 하네스(codex, agy, opencode, pi …)의 뒤 일 세기. 그 하네스는 뒤 일 신호(hook)가 없고 명령줄 표시도 없어,
// 하네스 프로세스(root) 아래 나무에서 하네스가 뜬 뒤 HARNESS_SETTLE_MS가 지나 생긴 셸 프로세스(HARNESS_SHELL_RE)를 센다(셸 안의 셸은 하나로).
// 하네스의 셸 도구는 명령이 끝날 때까지 셸이 남으므로 뒤에서 도는 명령도 셸로 보인다. 띄울 때 함께 뜬 것(MCP 서버의 cmd /c npx, .cmd 실행 껍데기)은 빠진다.
// 한계: 셸이 끝나고 떨어져 나간 프로세스(Start-Process, start, nohup &, setsid)는 부모가 사라져 나무에 없다. 하네스가 늦게 띄운 셸 꼴 도우미(늦게 뜨는 LSP·MCP의 cmd /c)는 일로 센다.
// procs: readProcessTable의 Map(pid → { pid, ppid, name, created }), root: 하네스(또는 셸) PID, harness: root가 하네스 자신인가. 순수 함수 → 수
export const HARNESS_SHELL_RE = /^(powershell|pwsh|cmd|bash|sh|zsh|dash|fish|nu|wsl|busybox)(\.exe)?$/i;
export const HARNESS_SETTLE_MS = 30000;
// P395: 하네스의 명령 실행 도우미(Codex codex-command-runner) 바로 아래 셸은 도구 명령이다. 뜬 뒤 HARNESS_SETTLE_MS 안(첫 지시)에 띄운 뒤 셸도 센다
export const HARNESS_RUNNER_RE = /command-runner/i;
export function harnessWork(procs, root, { harness = true, launchedAt = 0, settleMs = HARNESS_SETTLE_MS } = {}) {
  const tree = descendants(procs, Number(root));
  if (!tree.length) return 0;
  const top = tree[0];
  const born = harness && Number.isFinite(top.created) ? top.created : launchedAt || top.created || 0;
  const since = born + settleMs;
  const byPid = new Map(tree.map((p) => [p.pid, p]));
  const viaRunner = (p) => { const a = byPid.get(p.ppid); return !!a && HARNESS_RUNNER_RE.test(String(a.name || '')); };
  const work = (p) => p !== top && HARNESS_SHELL_RE.test(String(p.name || '')) && Number.isFinite(p.created) && (p.created >= since || viaRunner(p));
  let n = 0;
  for (const p of tree) {
    if (!work(p)) continue;
    let a = byPid.get(p.ppid), nested = false;
    while (a && a !== top) { if (work(a)) { nested = true; break; } a = byPid.get(a.ppid); }
    if (!nested) n++;
  }
  return n;
}

// P164: 세션 요약에 실을 "지금 도는 뒤 일" 목록. 순수 함수. → { n, kinds, items: [{ kind, label }], at, via } | null
// hook·scan은 backgroundOf와 같다. 종류 kind: shell(뒤 셸) | agent(뒤 하위 에이전트) | other.
// - 셸 수: hook 뒤에 프로세스를 보았으면 그 수(0이면 hook의 셸 항목은 끝났다), 아니면 hook 셸 항목 수와 본 수 가운데 큰 것. 설명은 hook 항목 차례로 붙이고 모자라면 빈 줄(프로세스만 앎)
// - 셸이 아닌 항목(하위 에이전트)은 프로세스가 따로 없어 hook을 BG_HOOK_MAX_MS까지 믿는다. 끝나면 Claude Code가 새 턴을 돌리고 그 Stop이 목록을 줄인다
// - 있다/없다는 backgroundOf와 같게 나온다(절전 판정과 화면이 어긋나지 않게)
// - id·startedAt(시작한 때)은 아는 것만 싣는다. old: 새 hook 목록에는 없는데 그 전에 센 프로세스에만 있던 셸(막 끝났을 수 있다. 다음 살피기가 정한다). 읽기 화면은 그리지 않는다
const BG_KIND = { shell: 'shell', subagent: 'agent', monitor: 'monitor' }; // P395: Monitor 감시는 monitor
export function backgroundList(hook, scan, now = Date.now()) {
  const hat = (hook && hook.at) || 0;
  const tasks = hook && Array.isArray(hook.tasks) && now - hat <= BG_HOOK_MAX_MS ? hook.tasks : [];
  const after = !!(scan && scan.at >= hat);
  const shells = tasks.filter((t) => t.type === 'shell'), others = tasks.filter((t) => t.type !== 'shell');
  const seen = scan ? Math.max(0, Number(scan.n) || 0) : 0;
  // 감시(Monitor)의 명령도 프로세스로 보인다: hook이 아는 셸보다 많이 보인 것은 감시의 몫을 뺀다(haiku 실측: 셸 1 + 감시 1을 셸 2 + 감시 1로 셌다)
  const extra = Math.max(shells.length, seen - others.filter((t) => t.type === 'monitor').length);
  const nShell = after && seen <= shells.length ? seen : extra;
  const items = [];
  const item = (kind, t) => ({ kind, label: (t && t.label) || null, ...(t && t.id ? { id: t.id } : {}), ...(t && t.startedAt ? { startedAt: t.startedAt } : {}), ...(t && t.sub ? { sub: true } : {}) });
  for (let i = 0; i < nShell; i++) items.push({ ...item('shell', shells[i]), ...(!shells[i] && hook && !after ? { old: true } : {}) });
  for (const t of others) items.push(item(BG_KIND[t.type] || 'other', t));
  if (!items.length) return null;
  const kinds = [...new Set(items.map((x) => x.kind))];
  const via = seen > 0 ? (others.length || shells.length ? 'both' : 'process') : 'hook';
  return { n: items.length, kinds, items: items.slice(0, 20), at: Math.max(hat, after ? scan.at : 0) || null, via };
}

// P105: /exit에 Claude Code가 띄우는 "뒤 일이 돈다" 확인 창(Background work is running … 1. Exit and stop tasks 2. Move to background and exit 3. Stay).
// 그대로 두면 판이 "응답 필요"로 보이고, 사람이 Enter를 누르면 1번(뒤 일을 끄고 나감)이 골라진다. 순수 함수. → { tasks: 목록 줄 수 } | null
// P395: 목록 줄은 소문자 종류 이름(빈칸 든 "scheduled task"도) 뒤 " · "로 시작한다. 대문자로 시작하는 안내 줄("Enter to confirm · Esc to cancel")은 세지 않는다
export function parseExitBackground(screen) {
  const t = String(screen || '');
  if (!/Background work is running|will stop when you exit/i.test(t)) return null;
  return { tasks: (t.match(/^[\s│|]*[a-z][a-z-]*(?: [a-z-]+)? · /gm) || []).length };
}

// P395: AGY(Antigravity CLI) 화면의 작업 줄. AGY는 hook이 판에 없고, 타이머·cron(schedule 도구)과 뒤 명령을 /tasks의 작업으로 둔다.
// 아래 줄 "… · 1 task(s) · /tasks", 작업 줄 "● [12:26:02] 10m timer running", "● [12:27:00] cron (every 30 minutes) running"(AGY 1.5.19 실측).
// 데몬 작업(IsDaemon)은 상태 알림(OSC 7501)이 idle로 돌아가 판이 쉬는 것으로 본다. 그래서 화면의 줄로 센다. 순수 함수 → { n, sched } | null(아래 줄이 없음: 모름)
export function agyTasksOf(screen) {
  const t = String(screen || '');
  const m = [...t.matchAll(/(\d+)\s+task\(s\)/g)].pop();
  if (!m) return /\? for shortcuts/.test(t) ? { n: 0, sched: 0 } : null;
  const n = Number(m[1]);
  const sched = (t.match(/^[\s│|]*●\s*\[[\d:]+\]\s*(?:\S+\s+timer\b|cron\b)[^\n]*running/gm) || []).length;
  return { n, sched: Math.min(sched, n) };
}

// P398: AGY가 턴 없이 작업(타이머·cron·뒤 명령)만 도는가. AGY는 작업이 걸려 있으면 턴이 끝나도 OSC가 working이라 판의 글이 대기열에서 기다렸다(P395 실측 +424초).
// 턴이 도는 동안은 아래 줄이 "esc to cancel"이고 돌개(⣾ Running command…) 줄이 보이며, 작업만 돌면 아래 줄이 "? for shortcuts"다(AGY 1.5.20 실측).
// 순수 함수 → { n, sched, idle, box: 'empty' | 'text' | 'none' } | null(아래 줄이 없음)
const SPIN_RE = /^\s*[\u2800-\u28ff]\s/;
export function agyIdleOf(screen) {
  const t = String(screen || '');
  const w = agyTasksOf(t);
  if (!w) return null;
  const lines = t.split('\n').map((l) => l.replace(/\s+$/, '')).filter((l) => l.trim());
  const foot = lines[lines.length - 1] || '';
  const idle = /^\s*\? for shortcuts/.test(foot) && !/esc to cancel/i.test(foot) && !lines.slice(-12).some((l) => SPIN_RE.test(l));
  const b = agyInputBox(t);
  return { ...w, idle, box: !b.found ? 'none' : stripInputNoise(b.text).text ? 'text' : 'empty' };
}
// 전달이 넣어도 되는 화면인가. agyIdleOf의 값(아래 줄이 없으면 n null)에 clear를 더한다. 사용자 상태 줄을 쓰면 AGY의 아래 줄이 없어 턴이 끝났는지는 기록으로 보고(agy-tasks.mjs agyTurnOver), 화면은 이것만 본다:
//   clear: 입력 칸이 비었고(사람이 쓰던 글 없음), 돌개 줄("⣻ Generating...", 입력 칸 바로 위)과 "esc to cancel"이 없고, 창(권한·질문·신뢰)이 없다. 창은 입력 칸 자리를 차지하므로 빈 입력 칸이 보이면 선택지 꼴("Yes, …")만으로는 창으로 보지 않는다(흔한 답이다). 아래 줄이 쉬는 꼴이면 창 표지를 아예 보지 않는다
export function agyLookOf(screen) {
  const t = String(screen || ''), v = agyIdleOf(t), b = agyInputBox(t);
  const full = (ls) => ls.filter((l) => l.trim()), lines = full(t.split('\n'));
  const busy = /esc to cancel/i.test(lines[lines.length - 1] || '') || [...full(b.above || []).slice(-3), ...lines.slice(-12)].some((l) => SPIN_RE.test(l));
  const box = !b.found ? 'none' : stripInputNoise(b.text).text ? 'text' : 'empty', dialog = agyDialogOf(t);
  return { ...(v || { n: null, sched: null, idle: false }), box, clear: box === 'empty' && !busy && (!!(v && v.idle) || dialog == null || dialog === 'choice') };
}
export const AGY_LOOK_MS = 2500; // 이보다 오래된 화면으로는 바로 넣지 않는다

// 판 터미널에서 친 글이 입력 칸에 남아 있는지(보내지 않은 초안). 잠재우기의 /exit와 Enter가 그 글 뒤에 붙어 초안을 제출하지 않게 한다.
// 키 입력 덩어리 data를 차례로 본다: Enter(\r, \n)·Ctrl+C·Ctrl+U는 입력 칸을 비우거나 제출하므로 초안 없음,
// 글자(붙여 넣기 포함)는 초안 있음, 지우기·화살표·초점 알림 같은 이스케이프 열은 그대로. 순수 함수
// P120: 터미널(xterm.js)이 프로그램의 물음에 대신 답하는 열도 사람의 입력이 아니다. 배경색(OSC 11 → ESC ]11;rgb:… ST),
//   터미널 이름(XTVERSION → DCS ESC P>|… ST), 두 번째 장치 속성(DA2 → ESC [>0;276;0c), SGR 마우스(ESC [<0;3;4M), X10 마우스(ESC [M + 세 바이트)를
//   전에는 이스케이프 머리만 지우고 나머지 글자를 친 글로 세었다
export function draftAfterInput(prev, data) {
  let draft = !!prev;
  const s = String(data || '')
    .replace(/\x1b\[20[01]~/g, '') // 붙여 넣기 괄호(안의 글은 남긴다)
    .replace(/\x1b[\]P_^X][\s\S]*?(\x07|\x1b\\|\x9c|$)/g, '') // OSC·DCS·APC·PM·SOS 문자열(BEL이나 ST까지, 덩어리 끝에서 잘린 것도)
    .replace(/\x1b\[M[\s\S]{0,3}/g, '') // X10 마우스 보고
    .replace(/\x1b(\[[0-?]*[ -\/]*[@-~]|O.|.)/g, ''); // CSI(인자 0x30~0x3f: < = > ? 포함), SS3, 두 글자 이스케이프
  for (const ch of s) {
    const c = ch.codePointAt(0);
    if (ch === '\r' || ch === '\n' || c === 0x03 || c === 0x15) draft = false;
    else if (c >= 0x20 && c !== 0x7f) draft = true;
  }
  return draft;
}

// P126: 입력 덩어리가 터미널이 대신 보낸 보고뿐인가(사람이 친 키가 아니다). 마우스 보고(SGR·X10: 휠, 누르기, 움직임), 초점 알림(ESC[I, ESC[O),
// 장치 속성·커서 자리 답(ESC[?…c, ESC[>…c, ESC[…R), DECRPM·DSR·Kitty 키보드 조회·XTWINOPS 크기 답, OSC·DCS 답. 이런 입력은 전달 규칙 4("사람이 3초 안에 쳤으면 기다린다")의 사람 입력으로 세지 않는다.
// 노드 위에서 휠을 굴리는 동안 판의 전달이 user_typing으로 계속 미뤄졌다. 순수 함수
export function terminalReportsOnly(data) {
  const s = String(data || '');
  if (!s) return false;
  const rest = s
    .replace(/\x1b[\]P][\s\S]*?(\x07|\x1b\\|\x9c|$)/g, '') // OSC·DCS 답
    .replace(/\x1b\[M[\s\S]{3}/g, '') // X10 마우스
    .replace(/\x1b\[<\d+;\d+;\d+[Mm]/g, '') // SGR 마우스
    .replace(/\x1b\[[IO]/g, '') // 초점 알림
    .replace(/\x1b\[[?>=]?[\d;]*c/g, '') // 장치 속성 답(DA1·DA2·DA3)
    .replace(/\x1b\[\??\d+;\d+(?:;\d+)?R/g, '') // 커서 자리 답(CPR·확장 CPR)
    .replace(/\x1b\[\??\d+(?:;\d+)*\$y/g, '') // DECRPM(DECRQM 답)
    .replace(/\x1b\[\??\d+(?:;\d+)*n/g, '') // DSR 답
    .replace(/\x1b\[\?\d+u/g, '') // Kitty 키보드 프로토콜 조회 답
    .replace(/\x1b\[[468];\d+;\d+t/g, ''); // XTWINOPS 크기 답
  return rest.length === 0;
}

// 세션 하나가 리포를 잠재울 때의 대상인가(null이면 대상, 아니면 빠지는 까닭). 순수 함수
// x: { kind, hooked, harness, convKnown, state, sleeping, waking, closing, blocked, limitStay, idleSince }
// limitStay: 곧 풀리는 한도를 기다리는 ★ 세션(session-hold.mjs). 저절로(auto)만 빼고, 일이 아니라 대상에서만 빠지므로 리포의 다른 세션은 잠든다
// blocked(P105): 잠재우기가 실패해 다시 해 보기를 미룬 세션. 사람이 이 리포를 잠재울 때(hand)는 다시 해 본다
// P170: 판이 띄우고 하네스 이어 가기가 되는 종류(codex, opencode, pi: harnessResumable → x.harness)도 대상이다. 이어 갈 대화 ID(convKnown)를 알아야 한다.
//   그 종류는 뒤 일(뒤 셸·뒤 하위 에이전트)을 모르므로, 쉰 시간을 보지 않는 모두 잠재우기(bulk)에서도 쉬는 상태가 afterMs 동안 이어졌을 때만 넣는다
export function sleepTarget(x, { mode = 'auto', now = Date.now(), afterMs = 0 } = {}) {
  if (x.sleeping) return 'sleeping';
  const claude = x.kind === 'claude';
  if (!claude && !resumable(x.kind)) return 'not_claude'; // 셸, 표에 없는 종류
  if (claude ? !x.hooked : !x.harness) return 'not_board'; // 판에 올린 claude, 판이 띄우지 않았거나 이어 갈 값이 없는 하네스
  if (x.offline) return 'machine_offline'; // P455: 닿지 않는 원격 기계의 세션(끄는 키를 보낼 수 없다)
  if (x.remoteUnknown) return 'remote_unknown'; // P455: 원격 뒤 일을 잴 수 없으면 잠재우지 않는다(안전)
  if (!x.convKnown) return 'no_convo';
  if (x.waking) return 'waking';
  if (x.closing) return 'closing';
  if (x.state !== 'ready' && x.state !== 'error') return 'not_ready'; // 오류로 끝난 턴도 쉬는 중이다(안 본 답은 검토 대기로 남는다)
  if (x.limitStay && mode === 'auto') return 'limit_wait';
  if (x.blocked && mode !== 'hand') return 'sleep_failed';
  if (!claude && mode === 'bulk' && afterMs && now - (x.idleSince || 0) < afterMs) return 'idle_short';
  return null;
}

// 세션 하나가 그 리포를 깨워 두는 일(없으면 null). 순수 함수.
// x: { kind, state, waking, draft, delivering, bg, sched, childBusy, parentBusy, viewed }
// mode: auto(저절로), bulk(쉬는 리포 모두), hand(사람이 이 리포를 잠재움. 메뉴를 누르면 늘 보고 있으므로 보는 노드는 보지 않는다)
export function sessionActivity(x, { mode = 'auto' } = {}) {
  if (x.offline) return null; // P455: 닿지 않는 원격 기계의 세션(낡은 상태)은 리포를 깨워 두지 않는다(스위치를 꺼도 이 PC 잠재우기는 그대로)
  if (x.waking) return 'waking';
  if (x.state === 'working' || x.state === 'starting') return 'working';
  if (x.state === 'waiting' || x.state === 'trust_wait') return 'needs_you';
  if (x.draft && x.kind !== 'shell') return 'draft'; // 손으로 잠재울 때도: /exit가 초안 뒤에 붙어 제출된다. P170: 하네스는 Ctrl+C가 초안을 지운다
  if (x.delivering) return 'delivering';
  if (x.inner) return 'inner_work'; // P296: 안의 에이전트가 화면 없이 돈다(잠재우면 함께 끝난다)
  if (x.bg) return 'background'; // P105: 뒤 셸·뒤 하위 에이전트. 손으로 잠재울 때도(잠재우면 claude와 함께 끝난다)
  if (x.sched && !(mode === 'hand' && x.schedCarry)) return 'scheduled'; // P395: 세션 안 예약. P398: Claude Code는 다음 차례가 문턱 안일 때만(멀면 옮겨 싣고 잠재운다), 손으로 잠재울 때는 옮겨 싣는다(D3). AGY 예약은 옮길 수 없어 늘 막는다
  if (x.childBusy) return 'child_busy';
  if (x.parentBusy) return 'parent_busy';
  if (x.viewed && mode !== 'hand') return 'viewing';
  return null;
}

// P111: 세션 하나를 혼자 잠재울지(리포가 바빠도). 순수 함수.
// x: info()의 값(sleepTarget·sessionActivity의 값, idleSince, descBusy: 일하는 자손), busyAt: 그 세션에 마지막으로 일이 보인 때(보던 노드 등)
// → { why, since, target }. why가 null이면 잠재운다. 일하는 부모(parentBusy)는 보지 않는다(머리 주석)
export function sessionSleepPlan(x, { now = Date.now(), afterMs = 0, busyAt = 0 } = {}) {
  const since = Math.max(busyAt || 0, x.idleSince || 0);
  const a = sessionActivity({ ...x, childBusy: x.descBusy ?? x.childBusy, parentBusy: false }, { mode: 'auto' });
  if (a) return { why: a, since, target: null };
  const t = sleepTarget(x, { mode: 'auto', now, afterMs });
  if (t) return { why: t === 'sleeping' ? 'asleep' : t === 'sleep_failed' || t === 'waking' || t === 'limit_wait' ? t : 'nothing', since, target: t };
  if (!afterMs) return { why: 'off', since, target: null };
  if (now - since < afterMs) return { why: 'idle_short', since, target: null };
  return { why: null, since, target: null };
}
// 잠든 세션이 왜 잠들었는가(P111). 옛 기록(scope 없음)과 손·모두 잠재우기는 리포째다
export const sleepScope = (s) => (s && s.rt && s.rt.sleep && s.rt.sleep.scope) || 'repo';

// 리포 하나를 지금 잠재울지. 순수 함수.
// list: 그 리포 세션들의 { name, ...sleepTarget·sessionActivity의 값, idleSince }, busyAt: 그 리포에 마지막으로 일이 보인 때
// → { why, who, targets, since }. why가 null이면 targets(이름)를 잠재운다. who는 일이 있는 세션 이름
export function repoSleepPlan(list, { mode = 'auto', now = Date.now(), afterMs = 0, busyAt = 0 } = {}) {
  const targets = list.filter((x) => !sleepTarget(x, { mode, now, afterMs })).map((x) => x.name);
  const since = Math.max(busyAt || 0, ...list.map((x) => x.idleSince || 0));
  const base = { targets, since, who: null };
  for (const x of list) { const a = sessionActivity(x, { mode }); if (a) return { ...base, why: a, who: x.name }; }
  if (!targets.length) {
    const blocked = list.find((x) => sleepTarget(x, { mode, now, afterMs }) === 'sleep_failed'); // P105: 실패한 잠재우기를 미루는 중
    if (blocked) return { ...base, why: 'sleep_failed', who: blocked.name };
    return { ...base, why: list.some((x) => x.sleeping) ? 'asleep' : 'nothing' };
  }
  if (mode === 'auto') {
    if (!afterMs) return { ...base, why: 'off' };
    if (now - since < afterMs) return { ...base, why: 'idle_short' };
  }
  return { ...base, why: null };
}

// 쉬기 시작한 때: 마지막 활동, 턴 끝, 사람이 손댄 때, 깬 때, 띄운 때 가운데 가장 늦은 것.
// 마지막 활동은 hook이 오는 세션이면 마지막 hook이다. 터미널 상태 알림은 같은 idle이어도 다시 오고(같은 서버의 다른 패널을 닫거나 구독을 고칠 때)
// 그때마다 lastActivityAt이 늘어나므로 쓰지 않는다(P24 창 시험: 한 세션을 잠재우면 리포의 다른 세션이 다시 1분을 기다렸다). 일하는 중은 busyAt이 따로 센다.
// 셸은 돌리는 명령(개발 서버 등)이 리포를 깨워 두지 않도록 사람이 손댄 때만 센다
export function idleSince(s) {
  if (s.kind === 'shell') return s.touchedAt || 0;
  const rt = s.rt || {};
  // P170: hook이 없는 하네스(codex 등)는 터미널 상태 알림마다 lastActivityAt이 늘어나므로 턴 끝(일하는 중 → 쉼, state.mjs applyTermStatus)만 센다
  const act = rt.lastHookAt != null ? rt.lastHookAt : (s.kind || 'claude') === 'claude' ? rt.lastActivityAt : 0;
  return Math.max(act || 0, (rt.turn && rt.turn.endedAt) || 0, s.touchedAt || 0, s.wokeAt || 0, rt.launchedAt || 0);
}

// 이어 갈 대화 ID와 대화 기록. hook이 알려 준 대화 ID(Claude Code 안에서 /clear하면 바뀐다)가 먼저다
export function convoOf(s, claudeProjects) {
  const convId = (s.rt && s.rt.claudeSessionId) || s.sessionId;
  const tx = (s.rt && s.rt.transcriptPath) || (s.cwd ? transcriptPathFor(claudeProjects, s.cwd, convId) : null);
  let exists = false; try { exists = !!tx && fs.statSync(tx).isFile(); } catch {}
  return { convId, transcript: tx, exists };
}

// 깨울 때의 실행 인자. 대화 기록이 있으면 그 대화로 이어 가고, 없으면(잠든 동안 지워짐) 같은 세션 ID로 새로 띄운다
// P227: 이어 갈 때 모델·노력 수준은 그 대화가 마지막으로 쓰던 값(now: s.rt.modelNow, resumeModel). 새로 띄울 때는 띄운 값
export function wakeArgs(launch, conv, now = null) {
  if (!conv.exists) return { plan: 'fresh', args: buildStartArgs(launch) };
  const rm = resumeModel('claude', launch, now);
  return { plan: 'resume', args: buildResumeArgs({ ...launch, model: rm.model, effort: rm.effort, sessionId: conv.convId }), model: rm };
}

// P170: 하네스 세션의 이어 갈 대화 ID(판 기록, 터미널이 아는 것). 값싼 것만 본다(Codex rollout 찾기는 잠재울 때만, backend.harnessSessionIdOf)
export const harnessConvId = (s) => ((s && s.harnessPlan) || {}).harnessSessionId || (s && s.rt && s.rt.term && s.rt.term.agentSessionId) || null;
// P170: 활동이 보는 중뿐이면 시계(busyAt)를 보는 창에서 사람이 마지막으로 손댄 때로 둔다(손대지 않으면 그때부터 쉰 시간을 센다). 다른 일이 있으면 지금. 순수 함수
export function busyMark(list, act, prev = 0, now = Date.now()) {
  let real = false, view = 0;
  for (const x of list) { const a = act(x); if (!a) continue; if (a === 'viewing') view = Math.max(view, x.viewAt || now); else real = true; }
  return real ? now : Math.max(prev || 0, view || now);
}

export function attachSleep(b, opts) { return new Sleeper(b, opts); }

const wsOf = (s) => s.workspaceKey || '';

// 감사 B05·B09: 판이 닫는 세션 패널 하나를 닫는다(끄기·잠재우기). 같은 작업 공간에 다른 패널이 있거나 목록을 읽지 못하면 이 패널만,
//   혼자면 작업 공간째 닫는다. 목록은 닫기 바로 앞에서 읽는다(끝나기를 기다리는 사이 새로 열린 패널을 지킨다).
//   닫기가 실패하면 패널이 이미 없는지(pane_not_found) 본다. 없으면 닫힌 것이고, 남았거나 알 수 없으면 { ok: false }(부른 쪽이 연결을 지킨다)
export async function closeBoardPane(b, s, steps) {
  const shared = await b.adapter.workspacePanes(s.termWorkspaceId).then((ps) => ps.filter((x) => x.paneId !== s.paneId)).catch(() => null);
  let error = null;
  if (!shared || shared.length) await b.adapter.closePane(s.paneId).then(() => steps.push(`pane ${s.paneId} closed`)).catch((e) => { error = e; steps.push(`pane.close failed ${e.code}`); });
  else await b.adapter.closeWorkspace(s.termWorkspaceId).then(() => steps.push(`workspace ${s.termWorkspaceId} closed`)).catch((e) => { error = e; steps.push(`workspace.close failed ${e.code}`); });
  if (!error) return { ok: true, shared: shared ? shared.length : null };
  const gone = typeof b.adapter.getPane === 'function' ? await b.adapter.getPane(s.paneId).then(() => false, (e) => !!e && e.code === 'pane_not_found') : false;
  if (gone) { steps.push(`pane ${s.paneId} already gone`); return { ok: true, shared: shared ? shared.length : null }; }
  return { ok: false, error };
}
export const closeFailedError = (b, s, e) => apiError('close_failed', BT(b, 'close.failed', { name: s.name, code: (e && e.code) || 'error' }));

export class Sleeper {
  constructor(b, { tickMs = SLEEP_TICK_MS, wakeReadyMs = WAKE_READY_MS, settleMs = WAKE_SETTLE_MS, staggerMs = WAKE_STAGGER_MS, wakeRetryMs = WAKE_RETRY_MS, bootMs = WAKE_BOOT_MS, exitSettleMs = WAKE_EXIT_SETTLE_MS, readTable = readProcessTable, readChildren = childCommands, timers = true } = {}) {
    this.b = b; this.tickMs = tickMs; this.wakeReadyMs = wakeReadyMs; this.settleMs = settleMs; this.staggerMs = staggerMs; this.readTable = readTable; this.readChildren = readChildren;
    this.wakeRetryMs = wakeRetryMs; this.bootMs = bootMs; this.exitSettleMs = exitSettleMs; // sched-wake
    this.stopped = false;
    this.retryKick = new Map(); // sched-wake: 세션 ID → 기다리는 다시 깨우기를 바로 하게 하거나(false) 취소(true)하는 함수
    this.wakeUpgrade = new Map(); // sched-wake: 세션 ID → 깨우는 도중 사람이 깨울 때 사유(why)를 끌어올리는 함수
    this.going = new Map(); // 세션 ID → 잠재우는 중인 Promise
    this.wakes = new Map(); // 세션 ID → 깨우는 중인 Promise
    this.focus = new Map(); // 창 연결 → 보는 노드 ID 목록(board.viewing: 초점 노드와 가까이 얼굴로 보이는 노드)
    this.inputAt = new Map(); // P170: 창 연결 → 그 창에서 사람이 마지막으로 손댄 때(board.viewing의 inputAgoMs). 알리지 않는 창(옛 창)은 늘 손대는 것으로 본다
    this.busyAt = new Map(); // 리포 키 → 마지막으로 일이 보인 때(마지막 일이 끝난 뒤부터 쉰 시간을 센다)
    this.sessBusyAt = new Map(); // P111: 세션 ID → 그 세션에 마지막으로 일이 보인 때(세션 규칙)
    this.bgScan = new Map(); // P105: 세션 ID → { at, n } claude 바로 아래 도구 명령(뒤 셸) 수를 센 때와 수
    this.blocked = new Map(); // P105: 세션 ID → { why, at, idle, n, until } 실패한 잠재우기를 미루는 중
    this.bgShown = new Map(); // P164: 세션 ID → 마지막으로 보낸 뒤 일 표시 키(수·종류)
    this.inner = new Map(); // P296: 세션 ID → 안 일 측정(inner-work.mjs innerWork 값)
    this.screenWork = new Map(); // P395: 세션 ID → { at, n, sched } AGY 화면의 작업 줄(agyTasksOf). P398: dsh는 기록의 도는 job 수(via record)
    this.agyLook = new Map(); // P398: 세션 ID → { at, n, sched, idle, box, clear } 일하는 AGY의 화면(바로 넣기, agyLookOf)
    this.agyLooking = new Map(); // 세션 ID → 도는 화면 읽기
    this.dshRec = new Map(); // P398: 세션 ID → { file, size, mtimeMs, n } dsh 기록 읽기(바뀌지 않았으면 다시 풀지 않는다)
    this.remoteScan = new Map(); // P455: 원격 세션 ID → { at, ok } 원격 프로세스 표(ssh ps)를 읽은 때와 됐는가(안 되면 remote_unknown)
    this.remoteLearn = new Map(); // P455: 원격 세션 ID → { at, turn } 대화 ID를 마지막으로 찾은 때와 그때의 턴 끝
    this.remoteModelAt = new Map(); // k14: 원격 세션 ID → { at, turn } 지금 모델을 마지막으로 읽은 때
    // 백엔드가 잠재우던 중에 꺼졌다: 패널이 남았으면 깨어 있는 것으로 돌리고(resync가 상태를 맞춘다), 없으면 잠든 것으로 둔다
    for (const s of b.sessions.values()) {
      if (!s.rt.sleep || !s.rt.sleep.going) continue;
      if (s.paneId) s.rt.sleep = null; else delete s.rt.sleep.going;
      b.store.saveRuntime(s.sessionId, s.rt);
    }
    this.handlers = {
      'workspace.sleep': (p) => this.sleepRepoHand(p),
      'workspace.wake': (p) => this.wakeRepoHand(p),
      'workspace.sleepIdle': () => this.sleepIdle(),
      'session.wake': (p) => this.wakeOne(p), // 노드를 누를 때: 그 세션의 리포를 깨운다
      'board.viewing': (p, c) => {
        if (c) {
          const now = Date.now();
          // P170: 창이 사람의 마지막 입력(누르기·키·휠·터치)이 몇 ms 전인지 함께 알린다. 시계가 다른 휴대폰도 같게 세려고 시각이 아니라 지난 시간을 받는다
          if (p.inputAgoMs != null && Number.isFinite(Number(p.inputAgoMs))) this.inputAt.set(c, now - Math.max(0, Number(p.inputAgoMs)));
          const prev = this.focus.get(c) || [];
          const ids = [...new Set([p.focus, ...(Array.isArray(p.close) ? p.close : [])].filter(Boolean).map(String))];
          if (ids.length) this.focus.set(c, ids); else this.focus.delete(c);
          this.touchViewed(c, [...prev, ...ids], now); // 보던 리포(와 세션)는 그 창에서 사람이 손댄 때까지 일이 있었다
        }
        return { ok: true };
      },
      'sleep.status': () => this.status(),
    };
    if (timers) this.timer = setInterval(() => runJob('timer sleep', () => this.tick()).catch((e) => b.log('sleep tick error', e.stack)), tickMs);
  }
  stop() {
    this.stopped = true;
    clearInterval(this.timer);
    // 대기 중인 다시 깨우기 타이머를 모두 취소해 정지 뒤 _wake가 다시 돌지 않게 한다
    for (const kick of this.retryKick.values()) kick(true);
    this.retryKick.clear();
  }
  dropClient(c) { this.touchViewed(c, this.focus.get(c) || []); this.focus.delete(c); this.inputAt.delete(c); }
  // P170: 창 c가 보던(보는) 노드의 리포·세션 시계를 그 창에서 사람이 마지막으로 손댄 때로 당긴다(손대지 않은 창의 보기가 시계를 늦추지 않게)
  touchViewed(c, ids, now = Date.now()) {
    const at = this.inputAt.has(c) ? Math.min(now, this.inputAt.get(c)) : now;
    for (const id of ids) {
      const s = this.b.sessions.get(id);
      if (!s) continue;
      const k = wsOf(s);
      this.busyAt.set(k, Math.max(this.busyAt.get(k) || 0, at)); this.sessBusyAt.set(id, Math.max(this.sessBusyAt.get(id) || 0, at));
    }
  }
  // P170: 판 터미널로 사람이 친 키(relay onInput, 터미널이 대신 보낸 보고는 빼고). 손대는 때를 알리는 창만 고친다
  noteInput(c, at = Date.now()) { if (c && this.inputAt.has(c)) this.inputAt.set(c, Math.max(this.inputAt.get(c), at)); }

  afterMs() { const st = this.b.features && this.b.features.settings ? this.b.features.settings.get() : {}; return Math.max(0, Number(st.sleepAfterMin ?? 30)) * 60000; }
  sessionAfterMs() { const st = this.b.features && this.b.features.settings ? this.b.features.settings.get() : {}; return Math.max(0, Number(st.sessionSleepAfterMin ?? 30)) * 60000; } // P111
  // P170: 보는 중의 시간 제한. 그 창에서 사람이 손대지 않은 지 이 시간(세션 절전 시간, 0이면 리포 절전 시간)이 지나면 그 창의 보기는 세지 않는다. 0이면 제한 없음
  viewLimitMs() { return this.sessionAfterMs() || this.afterMs(); }
  // 세션 sid를 보는 창(초점·가까이 얼굴, 붙은 터미널) 가운데 아직 세는 창에서 사람이 마지막으로 손댄 때. 세는 창이 없으면 0.
  // 손대는 때를 알리지 않는 창(옛 창, 시험의 가짜 중계)은 지금 손대는 것으로 본다
  viewAt(sid, now = Date.now()) {
    const lim = this.viewLimitMs();
    let at = 0;
    const see = (c) => { const t = c && this.inputAt.has(c) ? this.inputAt.get(c) : now; if (!lim || now - t < lim) at = Math.max(at, Math.min(t, now)); };
    for (const [c, ids] of this.focus) if (ids.includes(sid)) see(c);
    const r = this.b.relay;
    if (r && typeof r.clientsOf === 'function') for (const c of r.clientsOf(sid)) see(c);
    else if (r && r.stats && r.stats().some((x) => x.sessionId === sid)) see(null);
    return at;
  }
  viewed(sid, now = Date.now()) { return this.viewAt(sid, now) > 0; }
  members(key) { return [...this.b.sessions.values()].filter((s) => wsOf(s) === key); }
  repoKeys() { return [...new Set([...this.b.sessions.values()].map(wsOf))]; }
  repoName(key) {
    try { const rows = this.b.store.workspaces(); const n = workspaceNames(rows).get(key); if (n) return n; } catch {}
    return key ? key.split('/').filter(Boolean).pop() : '-';
  }
  // P159: 일 부모 찾기(판의 일 관계). 가지 기능이 없으면(시험) 계보 부모
  workParentFn() {
    const br = this.b.branch;
    if (br && br.relIndex) { const idx = br.relIndex(); return (id) => idx.workParentOf(id); }
    return (id) => { const x = this.b.sessions.get(id); return x ? x.parentSessionId || null : null; };
  }
  isAsleep(s) { return !!(s.rt.sleep || this.going.has(s.sessionId) || this.wakes.has(s.sessionId)); }
  // P170: 판이 띄우고 하네스 이어 가기가 되는 세션(codex, opencode, pi)
  harnessOk(s) { return typeof this.b.harnessResumable === 'function' ? !!this.b.harnessResumable(s) : harnessResumable(s); }
  // 잠재울 수 있는 종류인가(깨어 있는 패널의 판정과 상관없이): 판이 띄운 Claude Code, 이어 가기가 되는 하네스
  sleepKind(s) { if (s && s.billing === 'sdk') return false; // P363: SDK 세션은 판이 잠재우지 않는다(쉬면 프로세스가 스스로 끝나고 다음 글에서 --resume). P455: 원격 기계 세션도 이 PC 세션과 같다(P447의 뺌을 걷음)
    return this._sleepKind(s); }
  // P455: 원격 기계 세션이면 그 기계 이름
  machineOf(s) { return sessionMachine(s); }
  reachable(name) { const mg = this.b.machines; return !!(mg && typeof mg.reachable === 'function' && mg.reachable(name)); }
  _sleepKind(s) { return (s.kind || 'claude') === 'claude' ? this.b.hooked(s) : this.harnessOk(s); }
  // 이어 갈 대화. Claude Code는 대화 기록, 하네스는 하네스 세션 ID
  convFor(s) {
    if ((s.kind || 'claude') === 'claude') return convoOf(s, this.b.cfg.claudeProjects);
    const id = harnessConvId(s) || (typeof this.b.harnessSessionIdOf === 'function' ? this.b.harnessSessionIdOf(s) : null);
    return { convId: id || null, transcript: null, exists: !!id };
  }
  info(s) {
    const b = this.b;
    // P159: 묶음은 일 관계(일 부모·일 자식, relations.mjs workParentOf)를 따른다. 동료·독립은 혼자 잠들고 혼자 깬다. 사람이 하위로 둔 세션(계보 없음)은 묶음에 든다
    const wp = this.workParentFn();
    const kids = [...b.sessions.values()].filter((x) => wp(x.sessionId) === s.sessionId);
    const pid = wp(s.sessionId);
    const parent = pid ? b.sessions.get(pid) : null;
    const busy = (x) => BUSY.has(deriveState(x.rt).state) || this.wakes.has(x.sessionId) || (b.queue && b.queue.pending(x.sessionId) > 0);
    // P111: 일하는 자손(하위의 하위까지). 세션 규칙이 본다(잠들면 워커가 지휘 세션에 보낸 글이 깨울 때까지 기다린다)
    const desc = [], seen = new Set([s.sessionId]);
    for (const q = [s.sessionId]; q.length; ) { const id = q.shift(); for (const x of b.sessions.values()) if (wp(x.sessionId) === id && !seen.has(x.sessionId)) { seen.add(x.sessionId); desc.push(x); q.push(x.sessionId); } }
    const blk = this.blockOf(s);
    const kind = s.kind || 'claude', harness = kind !== 'claude' && this.harnessOk(s);
    const viewAt = this.viewAt(s.sessionId);
    const mach = this.machineOf(s), offline = !!mach && !s.rt.sleep && !this.reachable(mach); // P455
    const rs = mach ? this.remoteScan.get(s.sessionId) : null;
    return {
      machine: mach || null, offline, remoteUnknown: !!mach && !offline && !s.rt.sleep && !!rs && !rs.ok, // P455
      name: s.name, kind, hooked: b.hooked(s), harness, convKnown: kind === 'claude' ? b.hooked(s) && convoOf(s, b.cfg.claudeProjects).exists : harness && !!harnessConvId(s),
      state: deriveState(s.rt).state, sleeping: !!s.rt.sleep, waking: this.wakes.has(s.sessionId), closing: b.killing.has(s.sessionId) || this.going.has(s.sessionId),
      draft: !!s.draft, delivering: (b.queue ? b.queue.pending(s.sessionId) : 0) + (b.takeBack && b.takeBack.holds(s.sessionId) ? 1 : 0), // 메시지를 거두는 중(take-back.mjs)도
      bg: !s.rt.sleep && !!(this.bgOf(s) || (blk && blk.why === 'background')), blocked: blk && blk.why !== 'background' ? blk.why : null,
      inner: !s.rt.sleep && this.innerBusy(s), // P296
      sched: this.schedOn(s), // P395: 걸린 세션 안 예약(Claude Code hook, AGY 화면). P398: Claude Code는 문턱 안만
      schedCarry: kind === 'claude' && !s.rt.sleep && !!s.paneId && b.hooked(s) && schedList(s.rt).length > 0, // P398: 판 예약으로 옮겨 실을 Claude Code 예약이 있다
      childBusy: kids.some(busy), descBusy: desc.some(busy), parentBusy: !!(parent && busy(parent)), viewed: viewAt > 0, viewAt, idleSince: idleSince(s), limitStay: limitStay(b, s),
    };
  }

  // P170: 대화 ID를 아직 모르는 하네스 세션(Codex는 뜬 뒤 첫 지시가 rollout을 만든다)을 backend.harnessSessionIdOf(터미널이 아는 ID, 그 폴더의 rollout)로 찾아
  // 판 기록에 남긴다. 판 밖 대화 목록이 꺼진 판(recall.learnCodexIds가 돌지 않음)에서도 잠재울 수 있게. 세션마다 LEARN_MS에 한 번
  learnHarnessIds(now = Date.now()) {
    const b = this.b;
    if (typeof b.harnessSessionIdOf !== 'function') return 0;
    this.learnAt ||= new Map();
    let n = 0;
    for (const s of b.sessions.values()) {
      if ((s.kind || 'claude') === 'claude' || !s.paneId || s.rt.sleep || !s.harnessPlan || !this.harnessOk(s) || this.machineOf(s)) continue; // P455: 원격은 learnRemoteIds(ssh)
      // AGY는 /clear·/new 뒤 대화 ID가 바뀔 수 있으므로 이미 ID가 있어도 상태 줄(meter.conv)·agySessionOf(_agyClearAt)로 새 ID를 따라간다
      if (s.kind === 'agy') {
        if (now - (this.learnAt.get(s.sessionId) || 0) < LEARN_MS && !s._agyClearAt) continue;
        this.learnAt.set(s.sessionId, now);
        if (syncAgyConvId(b, s, { by: 'sleep' })) { n++; continue; }
        if (s.harnessPlan.harnessSessionId) continue;
      } else {
        if (s.harnessPlan.harnessSessionId) continue;
        if (now - (this.learnAt.get(s.sessionId) || 0) < LEARN_MS) continue;
        this.learnAt.set(s.sessionId, now);
      }
      let id = null; try { id = b.harnessSessionIdOf(s); } catch {}
      if (!id) continue;
      const lid = String(id).toLowerCase();
      if ([...b.sessions.values()].some((o) => o !== s && String(((o.harnessPlan || {}).harnessSessionId) || '').toLowerCase() === lid)) continue; // 같은 폴더의 다른 판 세션이 가진 대화
      s.harnessPlan = { ...s.harnessPlan, harnessSessionId: lid };
      b.store.updateSession(s.sessionId, { harnessPlan: s.harnessPlan });
      b.store.addEvent(s.sessionId, 'harness_session_learned', { harnessSessionId: lid, by: 'sleep' });
      n++;
    }
    return n;
  }

  // P455: 원격 AGY 세션의 대화 ID를 ssh로 찾아 판 기록에 남긴다(P192 규칙, 원격 ~/.gemini는 읽기만). ssh를 자주 부르지 않게
  //   뜬 뒤 REMOTE_FIRST_MS 지나 한 번, 그 뒤로는 턴이 끝났을 때만(세션마다 REMOTE_LEARN_MS 간격), 찾으면 그만. force(잠재우기 직전·다시 열기 전)는 간격을 보지 않는다
  remoteLearnDue(s, now = Date.now()) {
    if ((s.kind || 'claude') !== 'agy' || !s.harnessPlan || s.harnessPlan.harnessSessionId || !this.harnessOk(s)) return false;
    const mach = this.machineOf(s);
    if (!mach || !this.reachable(mach)) return false;
    const l = this.remoteLearn.get(s.sessionId);
    const turn = (s.rt.turn && s.rt.turn.endedAt) || 0;
    if (!l) return now - (s.rt.launchedAt || 0) >= REMOTE_FIRST_MS;
    return now - l.at >= REMOTE_LEARN_MS && turn > l.turn;
  }
  async learnRemote(s, { force = false, now = Date.now() } = {}) {
    const b = this.b, mach = this.machineOf(s);
    if (!mach || !b.machines || typeof b.machines.agyConversation !== 'function') return null;
    if ((s.harnessPlan || {}).harnessSessionId) return s.harnessPlan.harnessSessionId;
    if (!force && !this.remoteLearnDue(s, now)) return null;
    if ((s.kind || 'claude') !== 'agy' || !this.reachable(mach)) return null;
    this.remoteLearn.set(s.sessionId, { at: now, turn: (s.rt.turn && s.rt.turn.endedAt) || 0 });
    const plan = s.harnessPlan || {};
    const taken = [...b.sessions.values()].filter((x) => x !== s && x.kind === 'agy' && !x.closedAt).map((x) => (x.harnessPlan || {}).harnessSessionId).filter(Boolean);
    let id = null;
    try { id = await b.machines.agyConversation(mach, { cwd: s.cwd, since: plan.firstLaunchedAt || plan.launchedAt || s.createdAt || 0, exclude: taken }); }
    catch (e) { b.log(`remote conversation lookup ${s.name} on ${mach} failed: ${e.code || e.message}`); return null; }
    if (!id || !b.sessions.has(s.sessionId) || (s.harnessPlan || {}).harnessSessionId) return (s.harnessPlan || {}).harnessSessionId || null;
    s.harnessPlan = { ...(s.harnessPlan || {}), harnessSessionId: id, machine: mach };
    b.store.updateSession(s.sessionId, { harnessPlan: s.harnessPlan });
    b.store.addEvent(s.sessionId, 'harness_session_learned', { harnessSessionId: id, by: 'remote', machine: mach });
    b.log(`learned remote conversation ${s.name} on ${mach}: ${id}`);
    return id;
  }
  // k14: 원격 AGY의 지금 모델(원격 대화 기록, ssh). 대화 ID를 안 뒤 턴이 끝났을 때만(세션마다 REMOTE_LEARN_MS 간격) 읽는다
  remoteModelDue(s, now = Date.now()) {
    if ((s.kind || 'claude') !== 'agy' || !s.paneId || s.rt.sleep || !(s.harnessPlan || {}).harnessSessionId) return false;
    const mach = this.machineOf(s);
    if (!mach || !this.reachable(mach)) return false;
    const l = this.remoteModelAt.get(s.sessionId);
    const turn = (s.rt.turn && s.rt.turn.endedAt) || 0;
    if (!l) return true;
    return now - l.at >= REMOTE_LEARN_MS && turn > l.turn;
  }
  async refreshRemoteModels(now = Date.now()) {
    const b = this.b;
    if (typeof b.refreshRemoteModel !== 'function') return 0;
    const due = [...b.sessions.values()].filter((s) => this.remoteModelDue(s, now));
    for (const s of due) { this.remoteModelAt.set(s.sessionId, { at: now, turn: (s.rt.turn && s.rt.turn.endedAt) || 0 }); await b.refreshRemoteModel(s).catch(() => false); }
    return due.length;
  }
  async learnRemoteIds(now = Date.now()) {
    const due = [...this.b.sessions.values()].filter((s) => s.paneId && !s.rt.sleep && this.machineOf(s) && this.remoteLearnDue(s, now));
    for (const s of due) await this.learnRemote(s, { now });
    return due.length;
  }
  // P455: 원격 세션을 다시 잴 때가 됐나(잴 수 없던 세션은 tick마다 다시 해 본다. 잴 수 없으면 대상이 아니라 리포 판정만으로는 다시 재지 않는다)
  remoteRetry(s) { const r = this.remoteScan.get(s.sessionId); return !!(r && !r.ok && s.paneId && !s.rt.sleep && this.machineOf(s)); }

  // ---------- P105: 뒤 일과 실패한 잠재우기 ----------
  bgOf(s, now = Date.now()) {
    if (this.b.cfg && this.b.cfg.sleepBgPrecheck === false) return null;
    return this.bgAny(s, now);
  }
  // AGY 기록(SQLite)과 진행 읽개(서브에이전트)에서 모은 지금 도는 작업 목록 | null(원격·기록 없음).
  // 함정: 판이 statusLine을 주입하면 화면 아래 줄('1 task(s)')이 숨어 agyTasksOf가 null을 돌려준다. 절전 판정(bgAny·schedOn)도 bgView처럼 SQLite 기록을 본다
  agyRecordItems(s) {
    if ((s.kind || 'claude') !== 'agy') return null;
    return agyItems(s, this.b.progress && this.b.progress.view ? this.b.progress.view(s) : null);
  }
  // P246: 설정과 관계없이 지금 아는 뒤 일. Claude Code는 hook(rt.bg)과 도구 명령 수, AGY는 SQLite 기록(shell·agent)과 화면·프로세스, 다른 하네스는 나무의 셸 수(harnessWork). 셸·잠든 세션은 null
  bgAny(s, now = Date.now()) {
    const kind = s.kind || 'claude';
    if (kind === 'shell' || !s.paneId || s.rt.sleep) return null;
    const agy = this.agyRecordItems(s);
    // timer·cron은 예약(schedOn)으로 세고, 뒤 명령(shell)·비동기 서브에이전트(agent)만 뒤 일(background)로 센다(예약을 뒤 일로 세면 까닭이 scheduled 대신 background가 된다)
    const agyBg = agy ? agy.filter((x) => x.kind !== 'timer' && x.kind !== 'cron').length : 0;
    const base = backgroundOf(kind === 'claude' ? s.rt.bg : null, this.scanOf(s), now);
    if (agyBg > 0) return { n: Math.max(agyBg, base ? base.n : 0), via: base ? 'both' : 'record' };
    return base;
  }
  // P395: 프로세스로 센 뒤 일에 AGY 화면의 작업 줄(예약이 아닌 것)을 더한다. 이번 실행(launchedAt) 전에 잰 값은 버린다
  screenOf(s) { const w = this.screenWork.get(s.sessionId); return w && w.at >= (s.rt.launchedAt || 0) ? w : null; }
  scanOf(s) {
    const sc = this.bgScan.get(s.sessionId) || null, w = this.screenOf(s);
    if (!w) return sc;
    const n = Math.max(sc ? sc.n : 0, w.n - w.sched);
    return { at: Math.max(sc ? sc.at : 0, w.at), n };
  }
  // P395: 세션 안 예약이 걸려 있는가. Claude Code는 hook(rt.sched), AGY는 SQLite 기록(timer·cron) 우선·못 읽으면(원격 등) 화면의 타이머·cron 줄. Codex·dsh는 판이 읽을 예약이 없다
  schedOn(s, now = Date.now()) {
    if (s.rt.sleep || !s.paneId) return false;
    const kind = s.kind || 'claude';
    if (kind === 'claude') return schedHolds(s.rt, now);
    if (kind !== 'agy') return false;
    const agy = this.agyRecordItems(s);
    if (agyNowFresh(s) && agy) return agy.some((x) => x.kind === 'timer' || x.kind === 'cron');
    const w = this.screenOf(s);
    return !!(w && w.sched > 0);
  }
  // P398: 일하는 AGY가 턴 없이 작업만 돈다(입력 칸 빔) → 전달은 쉬는 세션처럼 바로 넣는다(backend.deliveryView bgOnly). 화면이 낡았으면 다시 읽는다. 턴 끝은 부를 때마다 기록에서 다시 읽는다(agyOpen)
  agyIdleNow(s, now = Date.now()) {
    if ((s.kind || 'claude') !== 'agy' || !s.paneId || s.rt.sleep || !this.b.adapter) return false;
    const l = this.agyLook.get(s.sessionId);
    const fresh = !!l && now - l.at <= AGY_LOOK_MS && l.at >= (s.rt.launchedAt || 0);
    if (!fresh && this.b.queue && this.b.queue.pending(s.sessionId) > 0) this.lookAgy(s);
    return fresh && this.agyOpen(s, l);
  }
  // 이 화면(agyLookOf)에 넣어도 되는가. 턴 끝은 대화 기록이 정하고(backend.agyTurnOver), 기록으로 모르면(원격 기계, 읽지 못함) 아래 줄로 본다
  agyOpen(s, l) {
    if (!l || !l.clear) return false;
    const over = this.b.agyTurnOver ? this.b.agyTurnOver(s) : null;
    return over == null ? l.idle && l.n > 0 : over;
  }
  lookAgy(s) {
    const id = s.sessionId;
    if (!this.agyLooking.has(id)) this.agyLooking.set(id, this._lookAgy(s).finally(() => this.agyLooking.delete(id)));
    return this.agyLooking.get(id);
  }
  async _lookAgy(s) {
    const scr = await Promise.race([this.b.adapter.readScreen(s.paneId, { source: 'visible' }).catch(() => null), sleep(3000).then(() => null)]); // 늦은 읽기 하나가 다음 읽기를 막지 않게
    const v = scr != null ? agyLookOf(scr) : null, was = this.agyLook.get(s.sessionId), on = this.agyOpen(s, v);
    if (v) this.agyLook.set(s.sessionId, { at: Date.now(), ...v, on }); else this.agyLook.delete(s.sessionId);
    if (on !== !!(was && was.on)) this.b.store.addEvent(s.sessionId, 'agy_idle_tasks', { on, n: v ? v.n : null, sched: v ? v.sched : null });
    if (on && this.b.queue && this.b.queue.poke) this.b.queue.poke(s.sessionId);
  }
  // P398: dsh 기록(~/.dsh/sessions/…)의 도는 job 수. 이번 실행(launchedAt) 뒤 시작한 것만. 기록을 모르면 null
  dshJobs(s) {
    const id = harnessConvId(s);
    if (!id) return null;
    let r = this.dshRec.get(s.sessionId);
    if (!r || r.id !== id || !r.file) { const file = (() => { try { return findDshSession(dshHomeOf(), id); } catch { return null; } })(); if (!file) return null; r = { id, file, size: -1, mtimeMs: 0, n: null, since: -1 }; this.dshRec.set(s.sessionId, r); }
    let st; try { st = fs.statSync(r.file); } catch { return null; }
    const since = s.rt.launchedAt || 0;
    if (st.size === r.size && st.mtimeMs === r.mtimeMs && since === r.since) return r.n;
    let ev = null; try { ev = readDshEvents(r.file); } catch { ev = null; }
    if (!ev) return r.n;
    Object.assign(r, { size: st.size, mtimeMs: st.mtimeMs, since, n: dshJobsOf(ev, since) });
    return r.n;
  }
  // P246: 세션 하나의 프로세스를 지금 보고 뒤 일을 돌려준다
  async backgroundNow(s) {
    await this.scanBackground([s]);
    return this.bgAny(s);
  }
  // P164: 세션 요약에 실을 뒤 일(깨어 있는 패널만). 절전 설정(sleepBgPrecheck)과 관계없이 보인다. P246: 다른 하네스도(프로세스로 본 셸만)
  bgView(s, now = Date.now()) {
    const kind = s.kind || 'claude';
    if (kind === 'shell' || !s.paneId || s.rt.sleep) return null;
    const agy = this.agyRecordItems(s); // 기록을 읽지 못하면(원격 등) 전처럼 프로세스와 화면 줄
    if (agy) return agy.length ? { n: agy.length, kinds: [...new Set(agy.map((x) => x.kind))], items: agy.slice(0, 20), at: null, via: 'record' } : null;
    return backgroundList(kind === 'claude' ? s.rt.bg : null, this.scanOf(s), now);
  }
  // P164: 뒤 일이 보이는 세션은 tick마다(SLEEP_TICK_MS) 프로세스를 다시 보고, 보이는 수·종류가 바뀌면 요약을 다시 보낸다(뒤 셸이 끝나면 표시가 꺼진다).
  // 일하는 중인 세션은 턴 끝의 Stop이 목록을 새로 준다. 턴은 끝났는데 뒤 일로 터미널만 working인 Claude Code도 본다: hook 목록은 BG_HOOK_MAX_MS까지만 믿어, 보지 않으면 켜 둔 서버가 2시간 뒤 사라지고 작업 중으로 보인다
  async refreshBackground(now = Date.now()) {
    const b = this.b;
    const key = (g) => (g ? `${g.n}|${g.kinds.join(',')}` : '');
    const list = [...b.sessions.values()].filter((s) => { const g = this.bgView(s, now) || (s.kind === 'agy' && this.bgAny(s, now)); /* AGY의 표시는 기록에서 온다: 앞서 센 셸 수도 다시 재야 끝난 세션이 닫힌다 */ return g && (deriveState(s.rt).state !== 'working' || ((s.kind || 'claude') === 'claude' && atRest(b, s))); });
    if (list.length) await this.scanBackground(list);
    for (const s of b.sessions.values()) {
      const k = key(this.bgView(s));
      if (k === (this.bgShown.get(s.sessionId) || '')) continue;
      if (k) this.bgShown.set(s.sessionId, k); else this.bgShown.delete(s.sessionId);
      if (list.includes(s)) b.broadcastSession(s, { cause: 'background' });
    }
  }
  // 세션들의 claude 바로 아래 도구 명령(MCP 서버 빼고)을 센다. 터미널의 process_info로 claude PID를 얻고 PowerShell 한 번으로 그 자식을 읽는다.
  // 읽지 못하면(null) 전 값을 둔다. claude가 없는 패널은 0으로 둔다
  // P246: 다른 하네스는 프로세스 표를 한 번 읽어 하네스 아래 셸을 센다(harnessWork). root는 셸이 아닌 앞쪽 프로세스(하네스), 없으면 셸
  // ---------- P296: 자체 오케스트레이션 세션의 안 일 ----------
  innerBusy(s) { const x = s && s.orch ? this.inner.get(s.sessionId) : null; return !!(x && x.busy); }
  // P298: 지금 바쁜가(턴이 막 끝난 때). 잰 값이 바쁨이 아니면 하네스별 읽개(busy 칸 { reader })를 곧바로 한 번 더 부른다(tick 사이에 하위 에이전트를 띄우고 턴이 끝날 수 있다)
  innerBusyNow(s) {
    if (!s || !s.orch) return false;
    if (this.innerBusy(s)) return true;
    const sig = Array.isArray(s.orch.busy) ? s.orch.busy : [];
    if (!sig.some((x) => x && typeof x === 'object' && x.reader)) return false;
    return readerSignals(sig, { session: s, now: Date.now() }).some((r) => r.busy);
  }
  innerView(s) { const x = s && s.orch && !s.rt.sleep ? this.inner.get(s.sessionId) : null; return x ? { busy: x.busy, why: x.why, n: x.n, at: x.at } : null; }
  // 깨어 있는 오케스트레이션 세션의 바쁨 신호를 잰다(tick마다, 손으로 잠재우기 전). 바쁨 → 조용이면 멈춤 알림을 다시 보고(unit-stops onInnerQuiet), 바뀌면 요약을 다시 보낸다
  async scanInner(list = [...this.b.sessions.values()]) {
    const b = this.b, now = Date.now();
    const fresh = (s) => { const x = this.inner.get(s.sessionId); return x && now - x.at < INNER_RESCAN_MS; };
    const mine = list.filter((s) => s.orch && s.orch.on && s.paneId && !s.rt.sleep && (s.kind || 'claude') !== 'shell' && !fresh(s) && !this.machineOf(s)); // P455: 원격 세션은 이 PC 표로 재지 않는다 // 방금 잰 세션은 다시 재지 않는다(CPU 차이 창이 너무 짧아진다)
    for (const id of [...this.inner.keys()]) { const s = b.sessions.get(id); if (!s || s.rt.sleep || !s.paneId) this.inner.delete(id); }
    if (!mine.length || !b.adapter) return;
    const sig = (s) => (Array.isArray(s.orch.busy) && s.orch.busy.length ? s.orch.busy : ['proctree', 'cpu']);
    const needTable = mine.some((s) => sig(s).some((x) => x === 'proctree' || x === 'cpu'));
    const table = needTable ? await Promise.resolve(this.readTable()).catch(() => null) : null;
    const procsMs = table ? procsCpuMs(table.procs) : null; // P329: innerWork는 CPU를 ms로 센다
    for (const s of mine) {
      let root = null, harness = false;
      if (table) {
        const info = await b.adapter.processInfo(s.paneId).catch(() => null);
        if (info) { const fg = (info.foreground_processes || []).find((p) => p.pid && Number(p.pid) !== Number(info.shell_pid)); root = Number(fg ? fg.pid : info.shell_pid) || null; harness = !!fg; }
      }
      let files = [];
      try { files = fileSignals(sig(s), { cwd: (s.rt && s.rt.cwd) || s.cwd }); } catch {}
      const prev = this.inner.get(s.sessionId) || null;
      const readers = readerSignals(sig(s), { session: s, now }); // P296: 하네스별 읽개(꽂기)
      const x = innerWork({ procs: procsMs, root, harness, launchedAt: s.rt.launchedAt || 0, signals: sig(s), files, readers, prev, now });
      this.inner.set(s.sessionId, x);
      const was = !!(prev && prev.busy);
      if (was !== x.busy) {
        b.store.addEvent(s.sessionId, 'inner_work', { busy: x.busy, why: x.why, n: x.n, cpuMs: Math.round(x.cpuMs) });
        b.log(`inner work ${s.name}: ${x.busy ? 'busy' : 'quiet'} (${x.why.join(',') || 'hold'})`);
        if (x.busy) this.sessBusyAt.set(s.sessionId, now);
        if (b.broadcastSession) b.broadcastSession(s, { cause: 'inner' });
        if (!x.busy && b.branch && b.branch.units && b.branch.units.stops && b.branch.units.stops.onInnerQuiet) { try { b.branch.units.stops.onInnerQuiet(s); } catch (e) { b.log(`inner quiet notice failed: ${e.message}`); } }
      }
    }
  }
  async scanBackground(list) {
    await this.scanInner(list).catch((e) => this.b.log(`inner scan failed: ${e.message}`)); // P296
    const b = this.b, now = Date.now(), pids = new Map(), roots = new Map();
    const remote = new Map(); // P455: 기계 → [세션 ID] 원격 세션은 그 기계의 프로세스 표(ssh ps)로 센다
    for (const s of list) {
      const kind = s.kind || 'claude';
      if (kind === 'shell' || !s.paneId || s.rt.sleep || !b.adapter) continue;
      const mach = this.machineOf(s);
      if (mach && !this.reachable(mach)) continue; // P455: 닿지 않는 기계(machine_offline이 다룬다)
      const info = await b.adapter.processInfo(s.paneId).catch(() => null);
      if (!info) { if (mach) this.remoteScan.set(s.sessionId, { at: now, ok: false }); continue; }
      if (mach) (remote.get(mach) || remote.set(mach, []).get(mach)).push(s.sessionId);
      if (kind !== 'claude') {
        const fg = (info.foreground_processes || []).find((p) => p.pid && Number(p.pid) !== Number(info.shell_pid));
        roots.set(s.sessionId, { pid: Number(fg ? fg.pid : info.shell_pid) || null, harness: !!fg, launchedAt: s.rt.launchedAt || 0 });
        if (kind === 'agy') { // P395: AGY 작업 줄(타이머·cron·뒤 명령). AGY는 패널의 첫 프로세스로 뜬다(셸 없음)
          if (!mach && b.pollAgyRecord) b.pollAgyRecord(s, { force: true, tell: false }); // statusLine이 아래 줄을 가려도 절전 직전에 SQLite 기록을 최신으로 읽는다
          const scr = await b.adapter.readScreen(s.paneId, { source: 'visible' }).catch(() => null);
          const w = scr != null ? agyTasksOf(scr) : null;
          if (w) this.screenWork.set(s.sessionId, { at: now, ...w });
        }
        if (kind === 'dsh') { const n = this.dshJobs(s); if (n != null) this.screenWork.set(s.sessionId, { at: now, n, sched: 0, via: 'record' }); } // P398: 뜬 뒤 30초 안에 띄운 job도
        continue;
      }
      const c = (info.foreground_processes || []).find((p) => /claude/i.test(p.name || ''));
      pids.set(s.sessionId, c ? Number(c.pid) : null);
    }
    if (pids.size) {
      const want = [...pids.values()].filter(Boolean);
      const kids = want.length ? await this.readChildren(want).catch(() => null) : [];
      if (kids) for (const [sid, pid] of pids) this.bgScan.set(sid, { at: now, n: pid ? kids.filter((k) => Number(k.ppid) === pid && isToolCommand(k)).length : 0 });
    }
    const onMachine = new Set([...remote.values()].flat());
    if ([...roots.keys()].some((sid) => !onMachine.has(sid))) {
      const table = await Promise.resolve(this.readTable()).catch(() => null);
      if (table && table.procs) for (const [sid, r] of roots) if (!onMachine.has(sid)) this.bgScan.set(sid, { at: now, n: r.pid ? harnessWork(table.procs, r.pid, { harness: r.harness, launchedAt: r.launchedAt }) : 0 });
    }
    // P455: 원격 세션은 그 기계의 표로 같은 셈(harnessWork). 읽지 못하면 remote_unknown(잠재우지 않는다)
    for (const [mach, sids] of remote) {
      const table = b.machines && typeof b.machines.processTable === 'function' ? await b.machines.processTable(mach).catch(() => null) : null;
      for (const sid of sids) {
        const r = roots.get(sid);
        if (!table || !table.procs || !r) { this.remoteScan.set(sid, { at: now, ok: false }); continue; }
        this.bgScan.set(sid, { at: now, n: r.pid ? harnessWork(table.procs, r.pid, { harness: r.harness, launchedAt: r.launchedAt }) : 0 });
        this.remoteScan.set(sid, { at: now, ok: true, table });
      }
    }
  }
  // 실패한 잠재우기를 미룬다. 같은 쉼(쉬기 시작한 때가 그대로)에서 또 실패하면 간격을 두 배로 늘린다
  block(s, why, now = Date.now()) {
    const prev = this.blocked.get(s.sessionId), idle = idleSince(s);
    const n = prev && prev.idle === idle ? prev.n + 1 : 1;
    const wait = Math.min(SLEEP_RETRY_MS * 2 ** (n - 1), SLEEP_RETRY_MAX_MS);
    const e = { why, at: now, idle, n, until: now + wait };
    this.blocked.set(s.sessionId, e);
    this.b.store.addEvent(s.sessionId, 'sleep_blocked', { why, n, retryMs: wait });
    this.b.log(`sleep blocked ${s.name} why=${why} n=${n} retry in ${Math.round(wait / 60000)}min`);
    return e;
  }
  // 미루는 중인 기록. 그 뒤로 새 활동(쉬기 시작한 때가 늦어짐)이 있었으면 풀고, 간격이 지났으면 다시 해 본다(n은 남긴다)
  blockOf(s, now = Date.now()) {
    const e = this.blocked.get(s.sessionId);
    if (!e) return null;
    if (idleSince(s) > e.idle) { this.blocked.delete(s.sessionId); return null; }
    return now < e.until ? e : null;
  }
  // 리포 하나의 판정. 일이 보이면 그 때를 기억한다(그 뒤로 쉰 시간을 센다)
  plan(key, mode = 'auto', now = Date.now()) {
    const list = this.members(key).map((s) => this.info(s));
    const p = repoSleepPlan(list, { mode, now, afterMs: this.afterMs(), busyAt: this.busyAt.get(key) || 0 });
    if (isActivity(p.why)) this.busyAt.set(key, busyMark(list, (x) => sessionActivity(x, { mode }), this.busyAt.get(key), now)); // P170: 보는 중뿐이면 손댄 때
    return p;
  }

  // P111: 세션 하나의 세션 규칙 판정. 일이 보이면 그 때를 기억한다
  sessionPlan(s, now = Date.now()) {
    const x = this.info(s);
    const p = sessionSleepPlan(x, { now, afterMs: this.sessionAfterMs(), busyAt: this.sessBusyAt.get(s.sessionId) || 0 });
    if (isActivity(p.why)) this.sessBusyAt.set(s.sessionId, p.why === 'viewing' ? Math.max(this.sessBusyAt.get(s.sessionId) || 0, x.viewAt || now) : now); // P170
    return p;
  }

  // 요약에 덧붙인다(창의 잠든 얼굴, 영역 이름표, 메모리 알약)
  summaryExtra(s) {
    const z = s.rt.sleep;
    return {
      sleep: z ? { at: z.at, by: z.by, scope: z.scope || 'repo', memMB: z.memMB ?? null, error: z.error || null } : null, // P111: scope(repo | session)
      waking: s.waking ? { at: s.waking.at, why: s.waking.why, ...(s.waking.retry ? { retry: s.waking.retry } : {}) } : null, // sched-wake: 다시 깨우기를 기다리는 중 { n, of, at }
      sleepable: !z && this.sleepKind(s), // P170: 이어 가기가 되는 하네스도
    };
  }
  status() {
    const now = Date.now();
    const all = [...this.b.sessions.values()];
    const list = all.filter((s) => s.rt.sleep);
    const repos = this.repoKeys().map((key) => {
      const mem = this.members(key), p = this.plan(key, 'auto', now);
      const asleep = mem.filter((s) => s.rt.sleep);
      const blocked = mem.map((s) => [s, this.blockOf(s, now)]).filter(([, e]) => e).map(([s, e]) => ({ name: s.name, why: e.why, n: e.n, retryInMs: e.until - now })); // P105
      const background = mem.map((s) => [s, this.bgOf(s, now)]).filter(([, g]) => g).map(([s, g]) => ({ name: s.name, ...g }));
      // P111: 세션 규칙의 판정(판이 띄운 Claude Code, P170: 이어 가기가 되는 하네스). 잠든 세션은 scope(repo | session)
      const each = mem.filter((s) => this.sleepKind(s)).map((s) => { const q = this.sessionPlan(s, now); return { name: s.name, why: q.why, idleMs: now - q.since, ...(s.rt.sleep ? { scope: sleepScope(s) } : {}) }; });
      return { key, name: this.repoName(key), sessions: mem.length, asleep: asleep.length, savedMB: Math.round(asleep.reduce((a, s) => a + (s.rt.sleep.memMB || 0), 0)), targets: p.targets, why: p.why, who: p.who, idleMs: now - p.since, blocked, background, each };
    });
    return { afterMin: this.afterMs() / 60000, sessionAfterMin: this.sessionAfterMs() / 60000, sleeping: list.length, savedMB: Math.round(list.reduce((a, s) => a + (s.rt.sleep.memMB || 0), 0)), sessions: list.map((s) => ({ name: s.name, workspace: wsOf(s), at: s.rt.sleep.at, scope: sleepScope(s), memMB: s.rt.sleep.memMB ?? null })), repos };
  }

  // ---------- 저절로 ----------
  async tick() {
    const b = this.b, now = Date.now();
    if (this.tickAt && now - this.tickAt > this.tickMs + TICK_GAP_MS) this.holdUntil = now + LIMIT_LATE_MS; // PC가 절전에서 깨어났다: 그사이 한도가 풀린 세션이 이어 갈 틈을 준다
    this.tickAt = now;
    if (!b.adapter || !b.adapter.connected || this._ticking) return;
    this._ticking = true;
    try {
      // P455: 닿지 않아 깨우지 못한 원격 세션의 기계가 지금 닿으면 까닭을 지운다(연결 이벤트를 놓쳐도 다음 tick이 다시 깨운다)
      for (const s of [...b.sessions.values()]) { const z = s.rt.sleep; if (z && z.error && z.error.code === 'machine_offline' && this.reachable(this.machineOf(s))) machineBack(b, this.machineOf(s)); }
      // 잠든 세션에 보낼 글이 남았는데 깨우는 중이 아니면 그 리포를 깨운다(백엔드가 다시 떠 대기열이 되살아난 경우)
      for (const s of [...b.sessions.values()]) if (s.rt.sleep && !this.wakes.has(s.sessionId) && b.queue.pending(s.sessionId) > 0 && !s.rt.sleep.error) this.wakeFor(s, 'delivery').catch(() => {});
      await this.scanInner().catch((e) => b.log(`inner scan failed: ${e.message}`)); // P296: 자체 오케스트레이션 세션의 바쁨 신호(CPU는 tick 사이 차이)
      await this.refreshBackground().catch((e) => b.log(`background refresh failed: ${e.message}`)); // P164: 요약의 뒤 일 표시
      this.learnHarnessIds(); // P170: 대화 ID를 아직 모르는 하네스 세션
      await this.learnRemoteIds().catch((e) => b.log(`remote id learn failed: ${e.message}`)); // P455: 원격 AGY(ssh, 드물게)
      await this.refreshRemoteModels().catch((e) => b.log(`remote model read failed: ${e.message}`)); // k14: 원격 AGY의 지금 모델(턴이 끝났을 때만)
      if (now < (this.holdUntil || 0)) return;
      // P105: 곧 잠들 리포와 뒤 일이 보이는 리포만 프로세스를 다시 본다(뒤 셸이 끝났는지, 쉬는 claude 아래 도구 명령이 도는지)
      const scan = this.repoKeys().filter((key) => { const w = this.plan(key, 'auto').why; return !w || w === 'background' || w === 'scheduled' || this.members(key).some((s) => this.remoteRetry(s)); }); // P455: 잴 수 없던 원격 세션은 다시 잰다 // P395: AGY 화면의 예약 줄도 다시 본다 // P296: inner_work는 위 scanInner가 tick마다 잰다
      if (scan.length) await this.scanBackground(scan.flatMap((key) => this.members(key)));
      const busyRepos = [];
      for (const key of this.repoKeys()) {
        if (this.plan(key, 'auto').why) { busyRepos.push(key); continue; }
        await this.sleepRepo(key, { by: 'auto', mode: 'auto' }).catch((e) => b.log(`auto sleep repo ${key} failed: ${e.code || e.message}`));
      }
      // P111: 리포 규칙에 걸리지 않은 리포에서 오래 쉰 세션을 혼자 잠재운다(리포 규칙이 먼저)
      if (this.sessionAfterMs()) await this.sleepIdleSessions(busyRepos);
    } finally { this._ticking = false; }
  }
  // P111: 세션 규칙. 곧 잠들 세션과 뒤 일이 보이는 세션만 프로세스를 다시 보고, 판정을 다시 본 뒤 하나씩 잠재운다
  async sleepIdleSessions(keys) {
    const b = this.b, cand = [];
    for (const key of keys) {
      if (!this.plan(key, 'auto').why) continue; // 그새 리포가 쉬게 되었으면 다음 tick의 리포 규칙에 맡긴다
      for (const s of this.members(key)) { const w = this.sessionPlan(s).why; if (!w || w === 'background' || w === 'scheduled') cand.push(s); }
    }
    if (!cand.length) return [];
    await this.scanBackground(cand);
    const done = [];
    for (const s of cand) {
      if (!b.sessions.has(s.sessionId) || this.sessionPlan(s).why) continue;
      try { done.push(await this.sleep(s, { by: 'auto', mode: 'auto', scope: 'session' })); }
      catch (e) { b.log(`auto sleep session ${s.name} failed: ${e.code || e.message}`); }
    }
    return done;
  }

  // 리포 하나의 대상 세션을 차례로 잠재운다. 도중에 일이 들어오면 남은 세션은 그대로 둔다
  async sleepRepo(key, { by, mode }) {
    const done = [], skipped = [];
    const first = this.plan(key, mode);
    if (first.why) return { workspace: key, name: this.repoName(key), slept: 0, savedMB: 0, why: first.why, who: first.who, sessions: [], skipped };
    let stop = null;
    for (const name of first.targets) {
      const s = this.members(key).find((x) => x.name === name);
      if (!s) continue;
      if (stop) { skipped.push({ name, reason: stop }); continue; }
      const p = this.plan(key, mode === 'auto' ? 'bulk' : mode); // 리포는 이미 쉰 시간을 넘었다. 도중에 일이 들어왔는지만 본다
      if (p.why) { stop = p.why; skipped.push({ name, reason: p.why, who: p.who }); continue; }
      if (sleepTarget(this.info(s), { mode, afterMs: this.afterMs() })) continue;
      try { const r = await this.sleep(s, { by, mode }); done.push({ name: s.name, memMB: r.memMB }); }
      catch (e) { skipped.push({ name: s.name, reason: e.code || e.message }); }
    }
    // P111: 앞서 혼자 잠든 세션은 scope session 그대로 둔다(리포를 깨워도 함께 깨지 않는다. 오래전에 끝난 워커가 한꺼번에 깨어 메모리가 튀지 않게)
    const out = { workspace: key, name: this.repoName(key), slept: done.length, savedMB: Math.round(done.reduce((a, x) => a + (x.memMB || 0), 0)), sessions: done, skipped };
    if (done.length) { this.b.store.addEvent(null, 'repo_slept', { ...out, by }); this.b.log(`repo slept ${out.name} by=${by} n=${done.length} mem=${out.savedMB}MB`); }
    return out;
  }

  // ---------- 손으로 ----------
  async resolveKey(p) {
    if (p.session) return wsOf(this.b.resolve(p.session));
    if (p.workspace == null || p.workspace === '') throw apiError('bad_request', 'workspace required');
    if (this.b.resolveWorkspace) return (await this.b.resolveWorkspace(p.workspace)).key;
    return String(p.workspace);
  }
  // 영역 이름표 메뉴의 "이 리포 잠재우기". 보는 노드와 쉰 시간은 보지 않고, 그 밖의 일이 있으면 까닭을 돌려준다
  async sleepRepoHand(p) {
    const b = this.b;
    b.requireTerminal();
    const key = await this.resolveKey(p);
    await this.scanBackground(this.members(key)); // P105: 뒤 셸이 도는지 지금 본다
    const pl = this.plan(key, 'hand');
    if (pl.why) {
      const repo = this.repoName(key);
      // P105: 뒤 일은 사람이 골라 멈추게 한다(잠재우면 claude와 함께 끝나고, 깨워도 되살아나지 않는다). CLI는 message를 찍으므로 할 일을 함께 적는다
      const lang = boardLang(b);
      const more = pl.why === 'background' ? T(lang, 'sleep.moreBackground') : pl.why === 'scheduled' ? T(lang, 'sleep.moreScheduled') : '';
      throw keyed(apiError(`sleep_${pl.why}`, T(lang, 'sleep.repoRefused', { repo, who: pl.who, why: pl.why, more })), 'repoSleepRefused', { repo, name: pl.who ? `@${pl.who}` : '', reason: m(`sleepWhy_${pl.why}`) });
    }
    return this.sleepRepo(key, { by: 'hand', mode: 'hand' });
  }
  // 쉬는 리포 모두(트레이, 메모리 알약). 저절로와 같은 조건이되 쉰 시간은 보지 않는다
  async sleepIdle() {
    this.b.requireTerminal();
    const repos = [], skipped = [];
    await this.scanBackground([...this.b.sessions.values()]); // P105
    for (const key of this.repoKeys()) {
      const pl = this.plan(key, 'bulk');
      if (pl.why) { if (pl.why !== 'asleep' && pl.why !== 'nothing') skipped.push({ workspace: key, name: this.repoName(key), reason: pl.why, who: pl.who }); continue; }
      const r = await this.sleepRepo(key, { by: 'bulk', mode: 'bulk' });
      if (r.slept) repos.push(r);
      for (const x of r.skipped) skipped.push({ workspace: key, name: this.repoName(key), session: x.name, reason: x.reason });
    }
    const slept = repos.reduce((a, r) => a + r.slept, 0);
    return { repos: repos.length, slept, savedMB: Math.round(repos.reduce((a, r) => a + r.savedMB, 0)), workspaces: repos, skipped };
  }
  // 영역 이름표 메뉴의 "이 리포 깨우기": 잠든 세션을 모두 깨우고(wait면 모두 준비될 때까지) 결과를 돌려준다
  async wakeRepoHand(p) {
    const key = await this.resolveKey(p);
    const order = this.members(key).filter((s) => this.isAsleep(s));
    if (!order.length) return { workspace: key, name: this.repoName(key), woke: 0, sessions: [] };
    this.b.requireTerminal();
    const jobs = this.wakeRepo(key, null, p.why || 'hand', { all: true }); // P111: 혼자 잠든 세션도(사람이 리포를 골랐다)
    if (p.wait === false) { for (const j of jobs) j.job.catch(() => {}); return { workspace: key, name: this.repoName(key), waking: jobs.length }; }
    const rs = await Promise.all(jobs.map((j) => j.job.then((r) => ({ name: j.name, ok: true, ms: r.ms }), (e) => ({ name: j.name, ok: false, error: e.message }))));
    return { workspace: key, name: this.repoName(key), woke: rs.filter((r) => r.ok).length, sessions: rs };
  }
  // 노드를 누를 때(session.wake): 그 세션의 리포를 깨우고 그 세션이 준비될 때까지 기다린다. P111: 혼자 잠든 세션은 그 세션만
  async wakeOne(p) {
    const s = this.b.resolve(p.session);
    const key = wsOf(s);
    const others = this.wakeSet(key, s);
    if (!others.length) return { awake: true, name: s.name, state: deriveState(s.rt).state };
    this.b.requireTerminal();
    const job = this.wakeFor(s, p.why || 'hand');
    if (p.wait === false) { job.catch(() => {}); return { waking: true, name: s.name, repo: others.length }; }
    const r = await job;
    return { ...r, repo: { workspace: key, waking: others.length } };
  }

  // 리포 key에서 잠든 세션을 모두 깨운다. first(부른 세션)를 먼저, 나머지는 staggerMs 간격으로. → [{ name, job }]
  // P34: 데스크톱 앱에서 가져와 아직 한 번도 깨지 않은 세션(sleep.by import)은 리포를 깨울 때 함께 깨우지 않는다(수십 개가 한꺼번에 뜨지 않게). 그 노드를 누르거나 글을 보낼 때만 깬다
  // P111: 혼자 잠든 세션(scope session)은 리포를 깨울 때 함께 깨우지 않는다(all이면 함께). first가 혼자 잠들었으면 first만 깬다
  wakeSet(key, first, { all = false } = {}) {
    if (first && !all && this.isAsleep(first) && sleepScope(first) === 'session') return [first];
    return this.members(key).filter((s) => this.isAsleep(s) && (s === first || (!(s.rt.sleep && s.rt.sleep.by === 'import') && (all || sleepScope(s) !== 'session'))));
  }
  wakeRepo(key, first, why, { all = false } = {}) {
    const asleep = this.wakeSet(key, first, { all });
    const order = first && asleep.includes(first) ? [first, ...asleep.filter((x) => x !== first)] : asleep;
    const alone = asleep.length === 1 && asleep[0] === first && sleepScope(first) === 'session';
    if (!alone) this.busyAt.set(key, Date.now()); // 혼자 깨우는 세션은 리포의 시계를 다시 세지 않는다(그 세션의 깬 때가 센다)
    return order.map((s, i) => ({ name: s.name, sessionId: s.sessionId, job: this.wake(s, i === 0 ? why : `repo:${why}`, i * this.staggerMs) }));
  }
  // 세션 s의 리포를 깨우고 s의 깨우기(Promise)를 돌려준다. s가 깨어 있으면 리포의 나머지만 깨운다. P111: s가 혼자 잠들었으면 s만(wakeSet)
  wakeFor(s, why) {
    const jobs = this.wakeRepo(wsOf(s), s, why);
    let mine = null;
    for (const j of jobs) { if (j.sessionId === s.sessionId) mine = j.job; else j.job.catch(() => {}); }
    return mine || Promise.resolve({ awake: true, name: s.name, state: deriveState(s.rt).state });
  }

  // 패널 프로세스와 메모리(D1과 같은 셈: 셸과 그 아래 모든 프로세스)
  async measure(s) {
    // P455: 원격 세션은 이 PC 메모리가 아니다. memMB는 비우고(메모리 알약·아낀 양에 넣지 않는다) 원격 표로 잰 값은 remoteMB로만 남긴다. 원격 PID로 이 PC 프로세스를 보지 않는다
    if (this.machineOf(s)) {
      const info = await this.b.adapter.processInfo(s.paneId).catch(() => null);
      const r = this.remoteScan.get(s.sessionId);
      const tree = info && info.shell_pid && r && r.table ? descendants(r.table.procs, Number(info.shell_pid)) : [];
      return { shellPid: null, memMB: null, procs: [], remoteMB: tree.length ? mb(tree.reduce((a, x) => a + (x.ws || 0), 0)) : null, remoteProcs: tree.map((x) => x.name) };
    }
    const info = await this.b.adapter.processInfo(s.paneId).catch(() => null);
    const shell = info && info.shell_pid;
    const table = shell ? await this.readTable() : null;
    const tree = table ? descendants(table.procs, shell) : [];
    // P168: 다른 세션의 셸(마지막 자원 표본)이나 시스템 프로세스가 든 나무는 값을 버린다(null = 모름). 같은 까닭은 기록에 한 번만
    const others = ((this.b.resources && this.b.resources.last && this.b.resources.last.sessions) || []).filter((r) => r.sessionId !== s.sessionId).map((r) => r.shellPid);
    const bad = suspectTree(tree, others);
    if (bad) {
      if (!this.warn) this.warn = logOnce((msg) => this.b.log && this.b.log(msg));
      this.warn(`${s.sessionId}:${bad}`, `sleep: dropped memory of ${s.name} (shell ${shell}): ${bad}, ${tree.length} procs`);
      return { shellPid: shell || null, memMB: null, procs: [], suspect: bad };
    }
    return { shellPid: shell || null, memMB: tree.length ? mb(tree.reduce((a, x) => a + x.ws, 0)) : null, procs: tree.map((x) => ({ pid: x.pid, name: x.name })) };
  }

  // P105: /exit가 claude를 끝내지 못했을 때 화면을 원래대로 돌린다. 확인 창(뒤 일 확인, 그 밖의 "Esc to cancel" 창)이 보이면
  // Esc(그 창의 취소. 뒤 일 확인 창에서는 3. Stay와 같다)를 보내고 창이 사라질 때까지 잠깐 본다. Enter는 보내지 않는다(1번이 뒤 일을 끄고 나간다)
  async restoreAfterExit(s, bgSeen) {
    const b = this.b;
    const read = () => b.adapter.readScreen(s.paneId, { source: 'visible' }).catch(() => '');
    const open = (t) => !!parseExitBackground(t) || /Esc to cancel/i.test(t);
    let scr = await read();
    const background = bgSeen || !!parseExitBackground(scr);
    let esc = 0;
    for (let i = 0; i < 2 && s.rt.term.present && open(scr); i++) {
      await b.adapter.paneKeys(s.paneId, ['esc']).catch(() => {}); esc++;
      for (const t = Date.now(); Date.now() - t < 2000; ) { await sleep(200); scr = await read(); if (!open(scr)) break; }
    }
    return { background, esc, cleared: !open(scr) };
  }

  // scope(P111): repo(리포 규칙·손·모두) | session(세션 규칙, 혼자)
  sleep(s, { by, mode = by === 'hand' ? 'hand' : 'bulk', scope = 'repo' }) {
    if (s && s.billing === 'sdk' && this.b.sdk) return this.b.sdk.stop(s, 'sleep').then(() => ({ memMB: 0, sdk: true })); // P363: SDK 세션은 프로세스만 끝낸다(잠듦 상태가 아니다)
    if (this.going.has(s.sessionId)) return this.going.get(s.sessionId);
    const job = this._sleep(s, by, mode, scope).finally(() => this.going.delete(s.sessionId));
    this.going.set(s.sessionId, job);
    return job;
  }
  async _sleep(s, by, mode, scope = 'repo') {
    const b = this.b, rt = s.rt, t0 = Date.now();
    let carryLive = null; // P398: 실었으나 아직 끝내지 못한 판 예약(도중에 실패하면 지운다)
    if (b.guard) await b.guard.beforeSleep(s); // P341: 멈춘(일시정지) 세션은 먼저 다시 돌린다(멈춘 에이전트는 /exit를 받지 못한다)
    b.killing.add(s.sessionId); // 판이 닫는 패널: pane_closed·workspace_closed를 "판 밖에서 닫음"으로 보지 않는다
    try {
      const mach = this.machineOf(s); // P455: 원격 기계 세션
      if (mach) await this.scanBackground([s]); // P455: 원격은 표(ssh ps)를 먼저 읽고 그 표로 잰다
      const mem = await this.measure(s);
      if (!mach) await this.scanBackground([s]); // P105: /exit 바로 앞에서 뒤 셸이 도는지 다시 본다
      // 재는 동안 이 세션에 일이 들어왔으면 그만둔다(리포의 다른 세션은 sleepRepo가 세션마다 다시 본다)
      const x = { ...this.info(s), closing: false };
      // P111: 혼자 잠재울 때는 세션 규칙의 일(일하는 자손을 보고, 일하는 부모는 보지 않는다)
      const why = sleepTarget(x, { mode }) || sessionActivity(scope === 'session' ? { ...x, childBusy: x.descBusy, parentBusy: false } : x, { mode });
      if (why) throw keyed(apiError(`sleep_${why}`, BT(b, 'sleep.refused', { name: s.name, why })), 'sleepRefused', { name: s.name, reason: m(`sleepWhy_${why}`) });
      const claude = (s.kind || 'claude') === 'claude';
      // P170: 하네스는 끝내는 키(Ctrl+C)가 입력 칸의 글을 지운다. 판 밖에서 들어온 글(붙여 넣기 등)도 있으므로 화면의 입력 칸을 한 번 더 본다
      if (!claude && rt.term.present) {
        const scr = await b.adapter.readScreen(s.paneId, { source: 'visible' }).catch(() => null);
        const box = scr != null ? readDraftBox(scr, s.kind) : null;
        if (box && box.found && box.text) { this.block(s, 'draft'); throw keyed(apiError('sleep_draft', BT(b, 'sleep.refused', { name: s.name, why: 'draft' })), 'sleepRefused', { name: s.name, reason: m('sleepWhy_draft') }); }
      }
      // 되돌아가기 화면이 열린 채 /exit와 Enter가 들어가면 고른 동작(파일까지 되돌리기)이 실행된다: 먼저 닫고, 닫지 못하면 잠재우지 않는다(take-back.mjs)
      if ((claude || (s.kind || 'claude') === 'agy') && rt.term.present && b.takeBack && !(await b.takeBack.settle(s))) { this.block(s, 'sleep_failed'); throw apiError('still_running', BT(b, 'sleep.stillRunningKeys', { name: s.name, kind: s.kind || 'claude' })); }
      if (mach && !harnessConvId(s)) await this.learnRemote(s, { force: true }); // P455: 원격 대화 ID를 아직 모르면 잠재우기 직전에 한 번 더 찾는다
      if (!mach && s.kind === 'agy') syncAgyConvId(b, s, { by: 'sleep' }); // AGY /clear·/new 뒤 최신 대화 ID로 갱신 후 잠든다
      const conv = this.convFor(s);
      if (mach && s.harnessPlan && s.harnessPlan.machine !== mach) { s.harnessPlan = { ...s.harnessPlan, machine: mach }; b.store.updateSession(s.sessionId, { harnessPlan: s.harnessPlan }); } // P455: 잠들면 패널이 없다. 같은 기계에서 깨우도록 판 기록에
      if (!claude) {
        if (!conv.convId) throw keyed(apiError('sleep_no_convo', BT(b, 'sleep.refused', { name: s.name, why: 'no_convo' })), 'sleepRefused', { name: s.name, reason: m('sleepWhy_no_convo') });
        // 잠들면 터미널이 아는 ID(rt.term.agentSessionId)가 지워진다. 깨울 때 같은 대화로 이어 가도록 판 기록에 남긴다
        if (!(s.harnessPlan || {}).harnessSessionId && s.harnessPlan) { s.harnessPlan = { ...s.harnessPlan, harnessSessionId: conv.convId }; b.store.updateSession(s.sessionId, { harnessPlan: s.harnessPlan }); }
      }
      if (mach && typeof b.refreshRemoteModel === 'function') await b.refreshRemoteModel(s).catch(() => false); // k14: 깨울 때 쓸 원격 대화의 마지막 모델(판 DB runtime에 남긴다)
      const prev = { state: deriveState(rt).state, lastPrompt: rt.lastPrompt, lastAnswer: rt.lastAnswer };
      // 지금부터 sleeping으로 보인다(전달은 기다리고 깨우기를 부른다. claude가 끝나는 동안 exited로 깜빡이지 않는다)
      rt.sleep = { at: Date.now(), by, scope, going: true, convId: conv.convId };
      b.broadcastSession(s, { cause: `sleep:${by}` });
      const steps = [];
      let carriedIds = null; // P398: 옮겨 실은 판 예약 번호
      if (rt.term.present && !claude) {
        // P170: 하네스는 그 종류의 끝내기(backend.stopHarnessAgent: Ctrl+C 두 번, pi는 Ctrl+D도)로 끝낸다. 끝나지 않으면 잠재우지 않고 미룬다
        rt.exitRequested = true;
        const t = Date.now();
        const gone = await b.stopHarnessAgent(s, steps);
        for (const tw = Date.now(); gone && rt.term.present && Date.now() - tw < 3000; ) await sleep(100); // 터미널의 에이전트 해제 알림을 잠깐 기다린다
        if (!gone) {
          rt.sleep = null; rt.exitRequested = false; b.broadcastSession(s, { cause: 'sleep:failed' });
          const e = this.block(s, 'sleep_failed');
          b.store.addEvent(s.sessionId, 'sleep_exit_screen', { background: false, harness: s.kind, steps, retryMs: e.until - e.at });
          throw apiError('still_running', BT(b, 'sleep.stillRunningKeys', { name: s.name, kind: s.kind }));
        }
        steps.push(`${s.kind} exit ${Date.now() - t}ms`);
      } else if (rt.term.present) {
        rt.exitRequested = true;
        // P398(p389 U3): 살아 있는 Claude Code 예약을 /exit 앞에 판 예약으로 먼저 싣는다(끝난 뒤에 실으면 그 사이 판이 꺼질 때 예약을 잃는다).
        //   확인 창의 scheduled task 줄과 맞춘 것만 남기고 1번(Exit and stop tasks)으로 끝낸다. 맞지 않으면 실은 것을 지우고 지금처럼 Esc로 막는다
        const live = b.hooked(s) ? schedList(rt) : [];
        let carry = null;
        if (live.length) {
          try { carry = { items: live, made: carryCreate(b, s, live, { why: `sleep:${by}` }), why: null }; carryLive = carry; }
          catch (e) {
            rt.sleep = null; rt.exitRequested = false; b.broadcastSession(s, { cause: 'sleep:failed' });
            b.store.addEvent(s.sessionId, 'sched_carry_failed', { error: e.code || e.message });
            throw keyed(apiError('sleep_scheduled', BT(b, 'sleep.refused', { name: s.name, why: 'scheduled' })), 'sleepRefused', { name: s.name, reason: m('sleepWhy_scheduled') });
          }
        }
        await b.adapter.sendText(s.paneId, '/exit'); await sleep(150); await b.adapter.paneKeys(s.paneId, ['enter']);
        const t = Date.now();
        // P71: `claude -w` 세션의 워크트리 나가기 질문에는 남기기로 답한다. P105: 뒤 일 확인 창이 뜨면 그 자리에서 멈춘다
        let w = await waitClaudeExitOr(b, s, b.cfg.killWaitMs, { by: 'sleep', steps, stopOn: parseExitBackground });
        if (w.stopped && carry) {
          const scr = await b.adapter.readScreen(s.paneId, { source: 'visible' }).catch(() => '');
          const mt = carryMatch(carry.items, parseExitTasks(scr));
          if (mt.ok) {
            const mine = new Set(mt.matched.map((x) => x.item));
            const keep = new Set(carry.made.filter((x) => mine.has(x.item)).map((x) => x.key));
            carryDrop(b, carry.made, keep, 'not_in_dialog'); // 판이 아는데 창에 없는 예약(그새 지워짐)
            carry.made = carry.made.filter((x) => keep.has(x.key));
            await b.adapter.paneKeys(s.paneId, ['enter']); // 1. Exit and stop tasks(창이 1번에 있음을 carryMatch가 보았다)
            steps.push(`carried ${keep.size}: 1. Exit and stop tasks`);
            w = await waitClaudeExitOr(b, s, b.cfg.killWaitMs, { by: 'sleep', steps });
            if (rt.term.present) { carryDrop(b, carry.made, new Set(), 'exit_failed'); carry.why = 'exit_failed'; }
            else carry.done = true;
          } else { carryDrop(b, carry.made, new Set(), `dialog_${mt.why}`); carry.why = mt.why; }
        } else if (carry && !rt.term.present) { carry.done = true; carry.nodialog = true; } // 창 없이 끝났다: 실은 것을 둔다(예약을 잃지 않는다)
        else if (carry) { carryDrop(b, carry.made, new Set(), 'exit_failed'); carry.why = 'exit_failed'; }
        const restored = !(carry && carry.done) && (w.stopped || rt.term.present) ? await this.restoreAfterExit(s, !!w.stopped) : null;
        if (restored && rt.term.present) {
          // 확인 창을 Esc로 닫아(Stay) 원래 화면으로 돌렸다. 같은 세션을 곧바로 다시 잠재우지 않는다
          rt.sleep = null; rt.exitRequested = false; b.broadcastSession(s, { cause: 'sleep:failed' });
          const bg = !!(w.stopped || restored.background);
          const why = carry && (carry.why === 'unmatched' || carry.why === 'no_option' || carry.why === 'no_lines') ? 'scheduled' : bg ? 'background' : 'sleep_failed'; // P398
          const e = this.block(s, why);
          b.store.addEvent(s.sessionId, 'sleep_exit_screen', { background: bg, tasks: (w.stopped && w.stopped.tasks) || 0, esc: restored.esc, cleared: restored.cleared, retryMs: e.until - e.at, ...(carry ? { carry: carry.why } : {}) });
          if (why !== 'sleep_failed') throw keyed(apiError(`sleep_${why}`, BT(b, 'sleep.refused', { name: s.name, why })), 'sleepRefused', { name: s.name, reason: m(`sleepWhy_${why}`) });
          throw apiError('still_running', BT(b, 'sleep.stillRunningExit', { name: s.name }));
        }
        if (carry && carry.done) {
          // 실은 예약은 판이 지킨다. 끝난 때의 목록을 carried로 남겨 다시 뜰 때 두 번 걸지 않는다(rearmPlan)
          carriedIds = carry.made.map((x) => x.id);
          rt.schedLast = { items: carry.made.map((x) => x.item), at: Date.now(), why: 'carried', ids: carriedIds };
          rt.sched = null;
          b.store.addEvent(s.sessionId, 'sched_carried', { ids: carriedIds, n: carriedIds.length, nodialog: !!carry.nodialog, by });
          b.log(`schedule carried ${s.name}: ${carriedIds.length} → #${carriedIds.join(',#')}${carry.nodialog ? ' (no dialog)' : ''}`);
        }
        steps.push(`/exit ${Date.now() - t}ms`);
      }
      // P105: 작업 공간의 패널 목록을 읽지 못하면 이 패널만 닫는다(같은 작업 공간에 나눈 패널의 명령이 함께 죽지 않게)
      // 감사 B09: 닫지 못했고 패널이 사라졌는지도 모르면 잠듦으로 적지 않는다(패널 연결을 지키고 잠재우기 실패로 미룬다)
      const closed = await closeBoardPane(b, s, steps);
      if (!closed.ok) { this.block(s, 'sleep_failed'); throw closeFailedError(b, s, closed.error); }
      try { b.relay.detach(s.sessionId); } catch {}
      const pane = s.paneId;
      // 잠든 세션은 패널이 없다. resync·자원 감시·셸 확인은 paneId가 없는 세션을 건너뛴다
      s.paneId = null; s.termWorkspaceId = null; s.resumeVerified = false;
      rt.exit = null; rt.exitRequested = false; rt.sessionEnd = null; rt.pendingAsk = null; rt.interruptedTurn = null;
      rt.term = { status: null, launchPending: false, agentSessionId: null, present: false, at: Date.now() };
      rt.sleep = { at: rt.sleep.at, by, scope: rt.sleep.scope || scope, convId: conv.convId, memMB: mem.memMB, procs: mem.procs.length, prevState: prev.state, pane, ...(carriedIds ? { carried: carriedIds } : {}), ...(mach ? { machine: mach, remoteMB: mem.remoteMB ?? null } : {}) }; // P398: carried. P455: 원격은 기계와 원격 메모리(이 PC 메모리에 세지 않는다)
      b.store.updateSession(s.sessionId, { paneId: null, termWorkspaceId: null, resumeVerified: false, runtime: rt });
      // 감사 B09: 잠듦은 이미 적었다. 구독 새로 고침만 실패하면 잠재우기 실패로 바꾸지 않는다(다음 재연결이 다시 맞춘다)
      await b.adapter.refreshSubscription().catch((e) => steps.push(`refreshSubscription failed ${(e && e.code) || 'error'}`));
      // 패널의 프로세스(claude, 셸, MCP 서버)가 끝났는지 본다
      let left = mem.procs;
      for (const tw = Date.now(); left.length && Date.now() - tw < 5000; ) { await sleep(250); left = left.filter((x) => pidAlive(x.pid)); }
      this.remoteScan.delete(s.sessionId); this.remoteLearn.delete(s.sessionId); // P455
      const out = { slept: true, name: s.name, by, scope: rt.sleep.scope, ...(carriedIds ? { carried: carriedIds } : {}), ...(mach ? { machine: mach, remoteMB: mem.remoteMB ?? null, remoteProcs: mem.remoteProcs || [] } : {}), memMB: mem.memMB, procs: mem.procs.map((x) => x.name), left: left.map((x) => `${x.name}:${x.pid}`), convId: conv.convId, steps, ms: Date.now() - t0 };
      this.blocked.delete(s.sessionId); // P105
      b.store.addEvent(s.sessionId, 'slept', out);
      b.log(`slept ${s.name} by=${by} scope=${rt.sleep.scope} mem=${mem.memMB}MB procs=${mem.procs.length} left=${left.length} in ${out.ms}ms`);
      b.broadcastSession(s, { cause: `sleep:${by}` });
      if (b.resources && b.resources.sample) b.resources.sample().catch(() => {}); // 메모리 알약을 바로 줄인다(다음 30초 표본을 기다리지 않게)
      return out;
    } catch (e) {
      if (carryLive && !carryLive.done) carryDrop(b, carryLive.made, new Set(), 'sleep_error'); // P398
      if (rt.sleep && rt.sleep.going && s.paneId) { rt.sleep = null; b.broadcastSession(s, { cause: 'sleep:failed' }); }
      b.store.addEvent(s.sessionId, 'sleep_failed', { by, error: e.code || e.message });
      throw e;
    } finally { b.killing.delete(s.sessionId); }
  }

  // 세션 하나를 깨운다. delayMs가 있으면(리포의 나머지) 그동안도 "깨우는 중"으로 보이고 전달은 기다린다
  // sched-wake: 다시 깨울 만한 실패면 WAKE_RETRY_MS 간격으로 다시 깨운다(_wake가 { retryInMs }를 돌려준다). 기다리는 동안 사람이 깨우면 사유를 사람 깨우기로 끌어올려 바로 한다
  wake(s, why, delayMs = 0) {
    if (this.stopped) return Promise.resolve({ stopped: true });
    if (this.wakes.has(s.sessionId)) {
      if (humanWake(why)) {
        const up = this.wakeUpgrade.get(s.sessionId); if (up) up(why);
        const kick = this.retryKick.get(s.sessionId); if (kick) kick(false);
      }
      return this.wakes.get(s.sessionId);
    }
    if (!s.rt.sleep && !this.going.has(s.sessionId)) return Promise.resolve({ awake: true, name: s.name, state: deriveState(s.rt).state });
    if (delayMs) { s.waking = { at: Date.now(), why, queued: true }; this.b.broadcastSession(s, { cause: `wake:${why}` }); }
    let curWhy = why, kicked = false;
    this.wakeUpgrade.set(s.sessionId, (w) => { curWhy = w; kicked = true; });
    const job = (async () => {
      if (delayMs) await sleep(delayMs);
      for (let n = 0; ; n++) {
        if (this.stopped) return { stopped: true };
        const r = await this._wake(s, curWhy, n);
        if (!r || !r.retryInMs) return r;
        if (this.stopped) return { stopped: true };
        if (kicked) { kicked = false; continue; }
        const cancelled = await new Promise((res) => {
          const t = setTimeout(() => res(false), r.retryInMs);
          if (t.unref) t.unref();
          this.retryKick.set(s.sessionId, (cancel = false) => { clearTimeout(t); res(!!cancel); });
        });
        this.retryKick.delete(s.sessionId);
        kicked = false;
        if (cancelled || this.stopped) return { stopped: true };
      }
    })().finally(() => { this.wakes.delete(s.sessionId); this.retryKick.delete(s.sessionId); this.wakeUpgrade.delete(s.sessionId); });
    this.wakes.set(s.sessionId, job);
    return job;
  }
  // claude가 끝났다(이어 가기 실패). 끝 화면의 오류 줄(hc pane_moved, applyExitText)이 조금 늦게 오므로 잠깐 기다렸다 끝남을 담은 오류를 돌려준다.
  //   기다리는 사이 끝남이 풀렸으면(살아 있는 claude를 끝난 것으로 적었다) null: 부른 쪽은 계속 기다린다
  async resumeExitError(s) {
    for (const t = Date.now(); s.rt.exit && !s.rt.exit.error && Date.now() - t < this.exitSettleMs; ) await sleep(50);
    if (!s.rt.exit) return null;
    const x = { ...s.rt.exit };
    return Object.assign(apiError('resume_failed', BT(this.b, 'wake.resumeExited', { kind: s.kind || 'claude', exit: x.kind, guessed: !!x.guessed, code: x.code ?? null, reason: x.reason, error: x.error || null })), { exit: x, hooks: s.rt.hooksSinceLaunch || 0 });
  }
  async _wake(s, why, attempt = 0) {
    const b = this.b;
    if (this.going.has(s.sessionId)) await this.going.get(s.sessionId).catch(() => {});
    if (!s.rt.sleep || !b.sessions.has(s.sessionId)) { if (s.waking) { s.waking = null; if (b.sessions.has(s.sessionId)) b.broadcastSession(s, { cause: `wake:${why}` }); } return { awake: true, name: s.name, state: deriveState(s.rt).state }; }
    const t0 = Date.now();
    const z = { ...s.rt.sleep, error: undefined };
    s.waking = { at: t0, why };
    b.broadcastSession(s, { cause: `wake:${why}` });
    let created = null, cleared = false; // cleared: 끝남 표시가 풀려 계속 기다렸다
    try {
      b.requireTerminal();
      // P412: 워크트리에서 일하던 세션은 그 워크트리에서 잇는다(home-wt.mjs). 지워졌으면 저절로 깨울 때는 잇지 않고(아래 실패 길: 보낼 글 취소) 부모에게 알리고,
      //   사람이 깨우면 주 체크아웃에서 잇되 세션의 첫 글로 알린다
      const mach = this.machineOf(s); // P455: 원격 기계 세션은 같은 기계·같은 원격 폴더·같은 대화 ID로. 닿지 않으면 실패(보낼 글은 남긴다)
      if (mach && !machineReachable(b, mach)) throw machineOfflineError(b, mach);
      const rc = mach ? { cwd: s.cwd, home: null, gone: false } : resumeCwdOf(s);
      if (rc.gone && !humanWake(why)) {
        tellParent(b, s, (lang) => goneParentText({ name: s.name, home: rc.home, main: s.cwd, why, lang }));
        throw keyed(apiError('worktree_gone', BT(b, 'wake.worktreeGone', { path: rc.home.path, branch: rc.home.branch || '?' })), 'worktreeGone', { path: rc.home.path, branch: rc.home.branch || '?' });
      }
      const runCwd = rc.cwd;
      if (!runCwd || (!mach && !fs.existsSync(runCwd))) throw keyed(apiError('no_folder', BT(b, 'noFolder', { path: runCwd })), 'noFolder', { path: runCwd }); // P455: 원격 폴더는 원격 hc가 본다(createRemotePane)
      const claude = (s.kind || 'claude') === 'claude';
      const conv = this.convFor(s);
      // P170: 하네스는 되살리기·다시 열기와 같은 하네스 이어 가기 값(연결·안내문·PATH의 atrium·토큰 파일, backend.startHarness)으로 같은 대화를 잇는다
      const { plan, args, model: rm } = claude ? wakeArgs(b.launchOf(s), conv, b.modelNowFor ? b.modelNowFor(s) : s.rt.modelNow) : { plan: conv.convId ? 'resume' : 'fresh', args: null };
      created = await b.withNewPane(() => (mach ? createRemotePane(b, mach, runCwd, s.name) : b.adapter.createWorkspace({ cwd: runCwd, label: s.name, ...paneKeysOpt(s) })), (r) => {
        s.paneId = r.paneId; s.termWorkspaceId = r.workspaceId;
        const rt = s.rt;
        rt.sleep = null; rt.exit = null; rt.phase = 'starting'; rt.launchedAt = Date.now(); rt.hooksSinceLaunch = 0; rt.sessionEnd = null; rt.pendingAsk = null; rt.lastError = null; rt.turnError = null; // P383
        rt.term = { status: null, launchPending: true, agentSessionId: null, present: false, at: Date.now() };
        b.store.updateSession(s.sessionId, { paneId: r.paneId, termWorkspaceId: r.workspaceId, runtime: rt });
      });
      if (!b.sessions.has(s.sessionId)) throw apiError('closed', BT(b, 'wake.closed'));
      await b.adapter.refreshSubscription();
      b.broadcastSession(s, { cause: `wake:${why}` });
      if (claude) {
        await b.adapter.waitShellReady(s.paneId, 8000);
        const st = await b.adapter.startAgent({ name: s.agentName, paneId: s.paneId, args, cwd: runCwd, ...startOpt(s) }); // P97: 실행 명령. P412: 이어 갈 폴더
        if (st.agent && st.agent.launchPending !== undefined) s.rt.term.launchPending = st.agent.launchPending;
      } else await b.startHarness(s, { resume: true, why: 'wake' });
      // 준비될 때까지(ready, 또는 사람이 필요한 상태). claude가 끝나면(이어 가기 실패) 잠듦으로 되돌린다
      const exited = async () => { if (!s.rt.exit) return; const err = await this.resumeExitError(s); if (err) throw err; cleared = true; };
      const READY = ['ready', 'working', 'waiting', 'trust_wait', 'error'];
      let state = deriveState(s.rt).state;
      for (const tw = Date.now(); ; ) {
        while (Date.now() - tw < this.wakeReadyMs) {
          await exited();
          state = deriveState(s.rt).state;
          if (READY.includes(state)) break;
          if (!b.sessions.has(s.sessionId)) throw apiError('closed', BT(b, 'wake.closed'));
          await sleep(200);
        }
        if (!READY.includes(state)) throw apiError('timeout', BT(b, 'wake.timeout', { sec: Math.round(this.wakeReadyMs / 1000) }));
        // 이어 간 직후 터미널이 idle을 알려도 Claude Code 입력 칸이 아직 Enter를 받지 않을 때가 있다(P21 창 시험: 깬 직후 보낸 글이 제출되지 않고 입력 칸에 남음).
        // 깨우는 중(s.waking)인 동안 전달은 starting으로 기다리므로 잠깐 더 둔다
        if (state === 'ready' && this.settleMs) await sleep(this.settleMs);
        if (!b.sessions.has(s.sessionId)) throw apiError('closed', BT(b, 'wake.closed'));
        await exited();
        state = deriveState(s.rt).state;
        if (READY.includes(state)) break; // 끝남이 풀린 뒤 아직 뜨는 중이면 다시 기다린다
      }
      s.wokeAt = Date.now(); s.waking = null; s.draft = false;
      this.remoteScan.delete(s.sessionId); this.remoteLearn.delete(s.sessionId); // P455
      const out = { woke: true, name: s.name, why, plan, convId: conv.convId, state, ms: Date.now() - t0, sleptMs: t0 - (z.at || t0), paneId: s.paneId, cwd: runCwd, ...(mach ? { machine: mach } : {}), ...(rm ? { model: rm } : {}), ...(rc.gone ? { worktreeGone: rc.home.path } : {}) }; // P227: 이어 간 모델·노력 수준과 출처. P412: 이어 간 폴더
      if (rc.gone) tellSession(b, s, rc.home, runCwd, why); // P412: 사람이 깨운 세션, 워크트리가 없어 주 체크아웃
      b.store.addEvent(s.sessionId, 'woke', out);
      b.log(`woke ${s.name} why=${why} plan=${plan} in ${out.ms}ms`);
      b.broadcastSession(s, { cause: `wake:${why}` });
      return out;
    } catch (e) {
      s.waking = null;
      const error = { code: e.code || 'error', message: e.message, at: Date.now(), tries: attempt + 1 };
      if (e.exit) { if (e.exit.code != null) error.exitCode = e.exit.code; if (e.exit.screen && e.exit.screen.length) error.screen = e.exit.screen; } // sched-wake: 끝 화면의 오류 줄(진단)
      // sched-wake: 보낼 글이 있어 저절로 깨우다 시작 직후 끝났으면 글을 남기고 잠깐 뒤 다시 깨운다(사람이 깨운 것은 바로 실패를 보인다)
      const left = this.wakeRetryMs.length - attempt;
      const again = (e.code === 'resume_failed' && transientWakeExit(e.exit, e.hooks)) || (e.code === 'timeout' && cleared); // 끝남이 풀렸는데 끝내 준비되지 않은 것도
      const retry = again && !humanWake(why) && left > 0 && b.sessions.has(s.sessionId) && b.queue.pending(s.sessionId) > 0;
      const offline = error.code === 'machine_offline'; // P455: 원격 기계에 닿지 않음 → 보낼 글을 남기고, 저절로 깨우기면 부모에게 한 번 알린다. 다시 연결되면 machineBack이 까닭을 지운다
      if (created) {
        // 만든 패널을 닫고 잠듦으로 되돌린다(깨우는 도중 세션이 지워졌어도 고아 작업 공간을 남기지 않는다)
        b.killing.add(s.sessionId);
        try {
          const paneId = s.paneId || created.paneId;
          if (s.rt.term.present && (s.kind || 'claude') !== 'claude' && typeof b.stopHarnessAgent === 'function') await b.stopHarnessAgent(s).catch(() => {}); // P170
          else if (s.rt.term.present && paneId) { await b.adapter.sendText(paneId, '/exit').catch(() => {}); await sleep(150); await b.adapter.paneKeys(paneId, ['enter']).catch(() => {}); for (const t = Date.now(); s.rt.term.present && Date.now() - t < 5000; ) await sleep(200); }
          await b.adapter.closeWorkspace(created.workspaceId).catch(() => {});
        } finally { b.killing.delete(s.sessionId); }
      }
      if (b.sessions.has(s.sessionId)) {
        const rt = s.rt;
        s.paneId = null; s.termWorkspaceId = null;
        rt.exit = null; rt.sessionEnd = null; rt.pendingAsk = null; rt.term = { status: null, launchPending: false, agentSessionId: null, present: false, at: Date.now() };
        rt.sleep = { ...z, error };
        b.store.updateSession(s.sessionId, { paneId: null, termWorkspaceId: null, runtime: rt });
        if (retry) {
          const boot = !!(b.startedAt && Date.now() - b.startedAt < this.bootMs);
          const inMs = this.wakeRetryMs[attempt] * (boot ? 2 : 1);
          const info = { n: attempt + 1, of: this.wakeRetryMs.length, at: Date.now() + inMs };
          s.waking = { at: Date.now(), why, retry: info }; // 깨우는 중으로 보이고(다시 시도 n/of) 전달은 계속 기다린다
          b.store.addEvent(s.sessionId, 'wake_retry', { why, n: info.n, of: info.of, inMs, boot, error });
          b.log(`wake ${s.name} failed (${error.message}${error.screen ? ` | screen: ${error.screen.join(' / ')}` : ''}), retry ${info.n}/${info.of} in ${Math.round(inMs / 1000)}s${boot ? ' (board just started)' : ''}`);
          b.adapter.refreshSubscription().catch(() => {});
          b.broadcastSession(s, { cause: 'wake:retry' });
          return { retryInMs: inMs };
        }
        if (!offline) b.queue.cancelSession(s.sessionId, `wake failed: ${error.code}`); // 깨지 못한 세션에 보낼 글은 취소한다(Thread에 남는다). P455: 기계에 닿지 않을 때는 남긴다
        else if (!humanWake(why)) { rt.sleep.offlineTold = z.offlineTold; tellParentOffline(b, s, this.machineOf(s)); }
        b.adapter.refreshSubscription().catch(() => {});
        b.broadcastSession(s, { cause: 'wake:failed' });
      }
      b.store.addEvent(s.sessionId, 'wake_failed', { why, error, ms: Date.now() - t0 });
      b.log(`wake ${s.name} failed: ${error.code} ${error.message}${error.tries > 1 ? ` (after ${error.tries} tries)` : ''}${error.screen ? ` | screen: ${error.screen.join(' / ')}` : ''}`);
      if (offline) throw keyed(apiError('machine_offline', BT(b, 'wake.failed', { name: s.name, error: error.message })), 'wakeFailed', { name: s.name, error: error.message }); // P455
      throw keyed(apiError(error.code === 'terminal_down' ? 'terminal_down' : 'wake_failed', BT(b, 'wake.failed', { name: s.name, error: error.message })), 'wakeFailed', { name: s.name, error: e.key === 'worktreeGone' ? m(e.key, e.vars) : error.message }); // P412: 워크트리 없음은 사전 글
    }
  }
}
