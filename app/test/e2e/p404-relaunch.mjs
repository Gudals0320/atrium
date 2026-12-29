// P404 창 시험: 설치 꼴 폴더(경로에 빈칸·한글)에서 창의 다시 띄우기 명령("<설치>\\runtime\\electron.exe" "<설치>\\launcher")을 그대로 실행하면
// 콘솔 창(ConsoleWindowClass·터미널·PseudoConsoleWindow)이 뜨지 않고 판 창이 뜨는지, 업데이트(A → B, A 지움) 뒤에도 같은 명령과 그 명령으로 만든 .lnk가 B를 띄우는지 본다.
// 실제 고정·시작 메뉴·레지스트리는 건드리지 않는다. 실행은 ShellExecute(Start-Process)로 탐색기처럼 한다. 창 핸들의 속성 저장소를 읽는다(작업 표시줄 그림은 찍지 않는다).
// 판: 터미널 세션 atrium-dev-p404, 포트 48107, backend/.dev/data·app, ATRIUM_PROFILE=dev(실행기는 --dev를 주지 않는다).
// 사용: MT_E2E_OUT=p404 node test/e2e/p404-relaunch.mjs  (MT_P404_BEFORE=1이면 대조로 Atrium.cmd도 한 번 실행한다. 콘솔 창이 보인다)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { REPO, OUT, logger, sleep } from './harness.mjs';
import { assertTestBoard } from './p9-guard.mjs';
import { writeLauncher, writeCurrent, pruneVersions, LAUNCHER_CMD } from '../../../backend/src/update.mjs';
import { guiRelaunchCommand } from '../../src/main/app-id.mjs';
import { health } from '../../../backend/src/client.mjs';
import { labDir } from './lib/lab.mjs';

if (process.env.MT_E2E_OUT !== 'p404') throw new Error('MT_E2E_OUT=p404를 명령줄에서 준다');
const BEFORE = process.env.MT_P404_BEFORE === '1';
const DEV = path.join(REPO, 'backend', '.dev');
const WS = labDir('mtask-p404-ws');
const INST = process.env.MT_E2E_DIR || labDir('mtask-p404-inst\\설치 폴더\\versions'); // 빈칸·한글
const PORT = '48107';
const ENV = {
  ATRIUM_TERMINAL_SESSION: 'atrium-dev-p404', ATRIUM_HERDR_SESSION: 'atrium-dev-p404', ATRIUM_PORT: PORT, ATRIUM_PROFILE: 'dev',
  ATRIUM_DATA_DIR: path.join(DEV, 'data'), ATRIUM_APP_USERDATA: path.join(DEV, 'app'),
  ATRIUM_CLAUDE_PROJECTS: path.join(WS, 'projects'), ATRIUM_CLAUDE_DESKTOP: 'none', ATRIUM_INSTALL_DIR: INST,
};
assertTestBoard(ENV, { root: DEV });
if (/[\\/]AppData[\\/]Local[\\/]atrium/i.test(INST)) throw new Error('실제 설치 폴더는 쓰지 않는다');
fs.mkdirSync(ENV.ATRIUM_CLAUDE_PROJECTS, { recursive: true });
fs.mkdirSync(OUT, { recursive: true });
const log = logger('p404-relaunch');
const env = { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(ATRIUM_|MTASK_|HC_|HERDR_|CLAUDECODE|CLAUDE_CODE_|CLAUDE_EFFORT|CLAUDE_PID|CLAUDE_AGENT_SDK|ELECTRON_RUN_AS_NODE)/.test(k))), ...ENV };

// 실행하고 새로 보이는 최상위 창을 5ms마다 모은다(창 종류, 제목, 프로세스와 그 실행 파일). Board를 주면 그 실행 파일의 창이 뜬 뒤 TailMs 더 보고 끝낸다.
// 창마다 그 프로세스의 실행 파일을 적는다(콘솔 꼴 창이면 누가 열었는지 보인다). 실행기 프로세스가 끝났는지와 끝 코드도
const LAUNCH_PS = `param([string]$Exe, [string]$ArgLine = '', [int]$Ms = 90000, [string]$Board = '', [int]$TailMs = 5000)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type -TypeDefinition @'
using System; using System.Text; using System.Collections.Generic; using System.Diagnostics; using System.Runtime.InteropServices;
public static class P404W {
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc f, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  static string ExeOf(uint pid) { try { return Process.GetProcessById((int)pid).MainModule.FileName; } catch { return ""; } }
  public static HashSet<long> Snap() { var s = new HashSet<long>(); EnumWindows((h, l) => { if (IsWindowVisible(h)) s.Add(h.ToInt64()); return true; }, IntPtr.Zero); return s; }
  public static List<string> Watch(HashSet<long> before, int ms, string board, int tail) {
    var seen = new Dictionary<long, string>(); var t = DateTime.Now; double found = -1;
    while (true) {
      double el = (DateTime.Now - t).TotalMilliseconds;
      if (el > ms || (found >= 0 && el > found + tail)) break;
      EnumWindows((h, l) => { long k = h.ToInt64(); if (IsWindowVisible(h) && !before.Contains(k) && !seen.ContainsKey(k)) {
        var c = new StringBuilder(256); GetClassName(h, c, 256); uint pid; GetWindowThreadProcessId(h, out pid); string exe = ExeOf(pid); int at = (int)(DateTime.Now - t).TotalMilliseconds;
        string cls = c.ToString();
        seen[k] = k + "\\t" + at + "\\t" + cls + "\\t" + pid + "\\t" + exe;
        var w = new StringBuilder(512); GetWindowText(h, w, 512);
        if (found < 0 && board != "" && cls == "Chrome_WidgetWin_1" && w.Length > 0 && string.Equals(exe, board, StringComparison.OrdinalIgnoreCase)) found = at;
      } return true; }, IntPtr.Zero);
      System.Threading.Thread.Sleep(5);
    }
    return new List<string>(seen.Values);
  }
  public static string Title(long h) { var w = new StringBuilder(512); GetWindowText(new IntPtr(h), w, 512); return w.ToString(); }
}
'@
$b = [P404W]::Snap()
$p = if ($ArgLine) { Start-Process -FilePath $Exe -ArgumentList $ArgLine -PassThru } else { Start-Process -FilePath $Exe -PassThru }
$r = [P404W]::Watch($b, $Ms, $Board, $TailMs)
$wins = @(foreach ($line in $r) { $f = $line -split "\\t"; [pscustomobject]@{ hwnd = $f[0]; ms = [int]$f[1]; cls = $f[2]; pid = [int]$f[3]; exe = $f[4]; title = [P404W]::Title([long]$f[0]) } })
$launcher = if ($p) { [pscustomobject]@{ pid = $p.Id; exited = $p.HasExited; code = $(if ($p.HasExited) { $p.ExitCode } else { $null }) } } else { $null }
[pscustomobject]@{ windows = $wins; launcher = $launcher } | ConvertTo-Json -Depth 4 -Compress`;
const PROPS_PS = `param([long]$Hwnd)
Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices;
namespace P404 {
  [StructLayout(LayoutKind.Sequential)] public struct PK { public Guid f; public uint p; }
  [StructLayout(LayoutKind.Sequential)] public struct PV { public ushort vt; ushort a, b, c; public IntPtr p; IntPtr q; }
  [ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  public interface IPS { void GetCount(out uint n); void GetAt(uint i, out PK k); void GetValue(ref PK k, out PV v); void SetValue(ref PK k, ref PV v); void Commit(); }
  public static class W {
    [DllImport("shell32.dll")] static extern int SHGetPropertyStoreForWindow(IntPtr h, ref Guid iid, [MarshalAs(UnmanagedType.Interface)] out IPS ps);
    public static string Get(IntPtr h, uint pid) {
      Guid iid = new Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"); IPS ps;
      if (SHGetPropertyStoreForWindow(h, ref iid, out ps) != 0) return "(no store)";
      PK k = new PK { f = new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3"), p = pid }; PV v; ps.GetValue(ref k, out v);
      return v.vt == 31 ? Marshal.PtrToStringUni(v.p) : "(vt " + v.vt + ")";
    }
  }
}
'@
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$h = [IntPtr]$Hwnd
[pscustomobject]@{ id = [P404.W]::Get($h, 5); command = [P404.W]::Get($h, 2); icon = [P404.W]::Get($h, 3) } | ConvertTo-Json -Compress`;
// .lnk 만들기(시험 폴더 안. 고정·시작 메뉴는 건드리지 않는다)
const LNK_PS = `param([string]$Lnk, [string]$Target, [string]$Arguments, [string]$WorkDir)
$s = (New-Object -ComObject WScript.Shell).CreateShortcut($Lnk); $s.TargetPath = $Target; $s.Arguments = $Arguments; $s.WorkingDirectory = $WorkDir; $s.Save()
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$r = (New-Object -ComObject WScript.Shell).CreateShortcut($Lnk); [pscustomobject]@{ target = $r.TargetPath; args = $r.Arguments } | ConvertTo-Json -Compress`;
// 이 시험 설치 폴더의 Electron 주 프로세스(--type 없음)만 PID로 끈다(사용자 창은 다른 경로라 걸리지 않는다)
const KILL_PS = `param([string]$Dir)
Get-CimInstance Win32_Process -Filter "Name='electron.exe'" | Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith($Dir, [StringComparison]::OrdinalIgnoreCase) -and $_.CommandLine -notmatch '--type=' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force; $_.ProcessId }`;
const psFile = (name, text) => { const f = path.join(OUT, name); fs.writeFileSync(f, '\ufeff' + text); return f; }; // BOM: 한글 경로를 PowerShell 5가 읽게
const KILL = psFile('p404-kill.ps1', KILL_PS);
const LAUNCH = psFile('p404-launch.ps1', LAUNCH_PS), PROPS = psFile('p404-props.ps1', PROPS_PS), LNK = psFile('p404-lnk.ps1', LNK_PS);
const ps = (file, args, extraEnv = {}) => JSON.parse(execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', file, ...args], { encoding: 'utf8', env: { ...env, ...extraEnv }, timeout: 120000 }).trim().split(/\r?\n/).pop());

// PowerShell 5의 -File은 빈 인자를 떨어뜨리므로 이름 붙인 인자로, 빈 것은 빼고 준다
const launchArgs = (exe, argLine, ms, board = '') => ['-Exe', exe, ...(argLine ? ['-ArgLine', argLine] : []), '-Ms', String(ms), ...(board ? ['-Board', board] : [])];
const boardExe = (tag) => path.join(INST, tag, 'app', 'node_modules', 'electron', 'dist', 'electron.exe');
const SKIP = new Set(['node_modules', '.dev', 'test', 'experiments', 'design']);
function unlinkModules(root) { for (const part of ['app', 'backend']) { const p = path.join(root, part, 'node_modules'); try { if (fs.lstatSync(p).isSymbolicLink()) fs.unlinkSync(p); } catch {} } }
function makeVersion(tag) {
  const root = path.join(INST, tag);
  unlinkModules(root);
  fs.rmSync(root, { recursive: true, force: true });
  for (const part of ['app', 'backend']) {
    const from = path.join(REPO, part), to = path.join(root, part);
    fs.cpSync(from, to, { recursive: true, filter: (s) => !SKIP.has(path.basename(s)) || path.dirname(s) !== from });
    fs.symlinkSync(path.join(from, 'node_modules'), path.join(to, 'node_modules'), 'junction');
  }
  return root;
}
const cli = (...a) => spawnSync(process.execPath, [path.join(REPO, 'backend', 'bin', 'atrium.mjs'), '--dev', ...a], { env, encoding: 'utf8', timeout: 60000 });
const CONSOLE = /^(ConsoleWindowClass|CASCADIA_HOSTING_WINDOW_CLASS|PseudoConsoleWindow)$/;
const boardOf = (r, tag) => r.windows.filter((w) => w.cls === 'Chrome_WidgetWin_1' && w.title && w.exe && w.exe.toLowerCase() === boardExe(tag).toLowerCase());
// 판 창(이 설치 폴더의 Electron)을 끄고, 이 판의 터미널 서버(atrium-dev-p404)와 백엔드를 끈다(옛 버전 폴더를 쥐지 않게)
async function closeBoard() {
  const killed = execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', KILL, INST], { encoding: 'utf8' }).trim();
  await sleep(1500);
  log('closed', { killed: killed.split(/\s+/).filter(Boolean), terminal: (cli('terminal', 'stop', '--yes').stdout || '').trim().slice(0, 200), backend: (cli('backend', 'stop').stdout || '').trim() });
}
const results = [];
const step = (name, ok, detail) => { results.push({ name, ok: !!ok, detail }); log(`${ok ? '통과' : '실패'} ${name}`, detail ?? ''); };
const [cmdExe, cmdArg] = (() => { const m = /^"([^"]+)" "([^"]+)"$/.exec(guiRelaunchCommand(INST)); return [m[1], `"${m[2]}"`]; })();
const appDataBefore = new Set(fs.readdirSync(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming')));

async function runAndCheck(label, tag, exe, argLine, { expectBoard = true } = {}) {
  const r = ps(LAUNCH, expectBoard ? launchArgs(exe, argLine, 120000, boardExe(tag)) : launchArgs(exe, argLine, 15000));
  const consoles = r.windows.filter((w) => CONSOLE.test(w.cls));
  const boards = boardOf(r, tag);
  log(label, { windows: r.windows.map((w) => `${w.ms}ms ${w.cls} "${w.title}" ${path.basename(w.exe || '?')}`), launcher: r.launcher });
  return { r, consoles, boards };
}

try {
  if (fs.existsSync(INST)) for (const t of fs.readdirSync(INST)) unlinkModules(path.join(INST, t));
  fs.rmSync(path.dirname(path.dirname(INST)), { recursive: true, force: true });
  const a = makeVersion('v9.9.1');
  writeLauncher(INST, a); writeCurrent(INST, { current: 'v9.9.1', switchedAt: Date.now() });
  step('설치 폴더 경로에 빈칸·한글이 있다', /\s/.test(INST) && /[가-힣]/.test(INST), INST);

  if (BEFORE) {
    const c = await runAndCheck('대조: Atrium.cmd', 'v9.9.1', path.join(INST, LAUNCHER_CMD), '');
    step('대조: Atrium.cmd는 콘솔 창이 뜬다', c.consoles.length > 0, c.consoles.map((w) => w.cls));
    await closeBoard();
  }

  // A: 새 명령을 그대로
  const ra = await runAndCheck('A: 새 다시 띄우기 명령', 'v9.9.1', cmdExe, cmdArg);
  step('A: 콘솔 창이 뜨지 않는다', ra.consoles.length === 0, ra.r.windows.map((w) => w.cls));
  step('A: 판 창이 A의 Electron으로 뜬다', ra.boards.length >= 1, ra.boards.map((w) => [w.ms, w.title, w.exe]));
  step('A: 실행기는 곧 끝난다(끝 코드 0)', ra.r.launcher && ra.r.launcher.exited && ra.r.launcher.code === 0, ra.r.launcher);
  let up = null; for (let i = 0; i < 60 && !up; i++) { up = await health(Number(PORT)); if (!up) await sleep(1000); }
  step('A: 판(백엔드)이 뜬다', !!up, up && { ok: up.ok, version: up.version });
  const pa = ra.boards[0] ? ps(PROPS, [ra.boards[0].hwnd]) : {};
  log('A props', pa);
  step('A: 창의 RelaunchCommand가 새 명령과 같다', pa.command === guiRelaunchCommand(INST), [pa.command, guiRelaunchCommand(INST)]);
  step('A: 창 AUMID는 그대로(atrium.dev.board.<해시>)', /^atrium\.dev\.board\.[0-9a-f]{12}$/.test(pa.id || ''), pa.id);

  // 이미 떠 있을 때 다시: 실행기는 잠금을 잡지 않고 끝나고, 판 창이 새로 생기지 않는다(같은 창이 앞으로)
  const again = await runAndCheck('A: 떠 있을 때 한 번 더', 'v9.9.1', cmdExe, cmdArg, { expectBoard: false });
  step('A 다시: 콘솔 창 없음, 새 판 창 없음, 실행기 끝남', again.consoles.length === 0 && again.boards.length === 0 && again.r.launcher && again.r.launcher.exited, { windows: again.r.windows.map((w) => w.cls), launcher: again.r.launcher });
  await closeBoard();

  // 업데이트 A → B(실제 순서: 실행기·연결을 B로, current.json, 옛 버전 지우기)
  const b = makeVersion('v9.9.2');
  writeLauncher(INST, b); writeCurrent(INST, { current: 'v9.9.2', switchedAt: Date.now() });
  unlinkModules(a);
  for (let i = 0; i < 5; i++) { const p = pruneVersions(INST); log('prune', p); if (!p.failed.length) break; await sleep(2000); }
  step('업데이트: A를 지웠다', !fs.existsSync(a));
  const rb = await runAndCheck('B: 같은 명령', 'v9.9.2', cmdExe, cmdArg);
  step('B: 콘솔 창이 뜨지 않는다', rb.consoles.length === 0, rb.r.windows.map((w) => w.cls));
  step('B: 같은 명령이 B를 띄운다', rb.boards.length >= 1, rb.boards.map((w) => [w.ms, w.title]));
  const pb = rb.boards[0] ? ps(PROPS, [rb.boards[0].hwnd]) : {};
  step('B: 창의 RelaunchCommand가 업데이트 전과 같다', pb.command === pa.command, [pb.command]);
  await closeBoard();

  // 그 명령으로 만든 .lnk(고정 항목과 같은 꼴)를 탐색기처럼 연다
  const lnkPath = path.join(OUT, 'p404-relaunch.lnk');
  const lk = ps(LNK, [lnkPath, cmdExe, cmdArg, INST]);
  log('lnk', lk);
  const rl = await runAndCheck('B: .lnk', 'v9.9.2', lnkPath, '');
  step('.lnk: 콘솔 창 없이 B가 뜬다', rl.consoles.length === 0 && rl.boards.length >= 1, { windows: rl.r.windows.map((w) => w.cls), lnk: lk });
  await closeBoard();

  // 띄우지 못할 때: current.json이 없는 버전을 가리키면 실행기는 창 없이 끝 코드 1로 끝난다(상자 없이: ATRIUM_LAUNCHER_QUIET=1)
  writeCurrent(INST, { current: 'v9.9.7', switchedAt: Date.now() });
  const rf = ps(LAUNCH, launchArgs(cmdExe, cmdArg, 8000), { ATRIUM_LAUNCHER_QUIET: '1' });
  step('실패: 실행기는 창 없이 끝 코드 1로 끝난다', rf.launcher && rf.launcher.exited && rf.launcher.code === 1 && !rf.windows.some((w) => CONSOLE.test(w.cls) || /electron/i.test(w.exe || '')), rf);
  writeCurrent(INST, { current: 'v9.9.2', switchedAt: Date.now() });
  const appDataNew = fs.readdirSync(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming')).filter((n) => !appDataBefore.has(n));
  step('%APPDATA%에 새 폴더가 없다(실행기 사용자 데이터는 임시 폴더)', !appDataNew.some((n) => /launcher|electron/i.test(n)), appDataNew);
} catch (e) { step('시험 중 오류', false, String(e.stack || e).slice(0, 800)); }
finally { try { await closeBoard(); cli('terminal', 'stop', '--yes'); } catch {} }
fs.writeFileSync(path.join(OUT, 'p404-relaunch.json'), JSON.stringify(results, null, 2));
const bad = results.filter((r) => !r.ok);
log(`결과 ${results.length - bad.length}/${results.length}`);
process.exit(bad.length ? 1 : 0);
