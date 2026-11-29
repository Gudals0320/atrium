// P394 창 시험: 설치 꼴 폴더에서 띄운 창의 다시 띄우기 아이콘이 업데이트(A → B, A 지움) 뒤에도 있는 파일을 가리키는지 본다.
// 시험 설치 폴더(MT_E2E_DIR, 기본 <저장소 옆>/mtask-p394-inst/versions)에 지금 소스를 두 버전(v9.9.1, v9.9.2)으로 복사하고(node_modules는 연결),
// update.mjs의 writeLauncher·writeCurrent·pruneVersions로 실제 업데이트와 같은 순서로 바꾼다. 창 핸들의 속성 저장소를 읽는다(작업 표시줄 그림은 찍지 않는다).
// 판: 터미널 세션 atrium-dev-p394, 포트 48110, 디버깅 포트 9591, backend/.dev/data·app. 사용: MT_E2E_OUT=p394 node test/e2e/p394-install-icon.mjs
//   MT_P394_BEFORE=1이면 복사본의 app-id.mjs를 origin/dev 것(고치기 전)으로 바꿔 돌린다
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { _electron as electron } from 'playwright';
import { APP_ROOT, REPO, OUT, logger, closeApp } from './harness.mjs';
import { assertTestBoard } from './p9-guard.mjs';
import { writeLauncher, writeCurrent, pruneVersions } from '../../../backend/src/update.mjs';

if (process.env.MT_E2E_OUT !== 'p394') throw new Error('MT_E2E_OUT=p394를 명령줄에서 준다');
const BEFORE = process.env.MT_P394_BEFORE === '1';
const DEV = path.join(REPO, 'backend', '.dev');
const WS = path.join(path.dirname(REPO), 'mtask-p394-ws');
const INST = process.env.MT_E2E_DIR || path.join(path.dirname(REPO), 'mtask-p394-inst', 'versions');
const ENV = {
  ATRIUM_TERMINAL_SESSION: 'atrium-dev-p394', ATRIUM_HERDR_SESSION: 'atrium-dev-p394', ATRIUM_PORT: '48110',
  ATRIUM_DATA_DIR: path.join(DEV, 'data'), ATRIUM_APP_USERDATA: path.join(DEV, 'app'),
  ATRIUM_CLAUDE_PROJECTS: path.join(WS, 'projects'), ATRIUM_CLAUDE_DESKTOP: 'none', ATRIUM_INSTALL_DIR: INST,
};
assertTestBoard(ENV, { root: DEV });
if (/[\\/]AppData[\\/]Local[\\/]atrium/i.test(INST)) throw new Error('실제 설치 폴더는 쓰지 않는다');
fs.mkdirSync(ENV.ATRIUM_CLAUDE_PROJECTS, { recursive: true });
const log = logger(`p394-install-icon${BEFORE ? '-before' : ''}`);
const env = { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(ATRIUM_|MTASK_|HC_|HERDR_|CLAUDECODE|CLAUDE_CODE_|CLAUDE_EFFORT|CLAUDE_PID|CLAUDE_AGENT_SDK|ELECTRON_RUN_AS_NODE)/.test(k))), ...ENV };

const PS = `param([long]$Hwnd, [string]$Out)
Add-Type -AssemblyName System.Drawing
Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices;
namespace P277 {
  [StructLayout(LayoutKind.Sequential)] public struct PK { public Guid f; public uint p; }
  [StructLayout(LayoutKind.Sequential)] public struct PV { public ushort vt; ushort a, b, c; public IntPtr p; IntPtr q; }
  [ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  public interface IPS { void GetCount(out uint n); void GetAt(uint i, out PK k); void GetValue(ref PK k, out PV v); void SetValue(ref PK k, ref PV v); void Commit(); }
  public static class W {
    [DllImport("shell32.dll")] static extern int SHGetPropertyStoreForWindow(IntPtr h, ref Guid iid, [MarshalAs(UnmanagedType.Interface)] out IPS ps);
    [DllImport("user32.dll")] public static extern IntPtr SendMessage(IntPtr h, int m, IntPtr w, IntPtr l);
    [DllImport("user32.dll")] public static extern IntPtr GetClassLongPtr(IntPtr h, int i);
    public static string Get(IntPtr h, uint pid) {
      Guid iid = new Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"); IPS ps;
      if (SHGetPropertyStoreForWindow(h, ref iid, out ps) != 0) return "(no store)";
      PK k = new PK { f = new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3"), p = pid }; PV v; ps.GetValue(ref k, out v);
      return v.vt == 31 ? Marshal.PtrToStringUni(v.p) : "(vt " + v.vt + ")";
    }
  }
}
'@
$h = [IntPtr]$Hwnd
foreach ($p in @(@{ n = 'AppUserModel.ID'; i = 5 }, @{ n = 'RelaunchCommand'; i = 2 }, @{ n = 'RelaunchIconResource'; i = 3 }, @{ n = 'RelaunchDisplayNameResource'; i = 4 })) { Write-Output ("prop {0}={1}" -f $p.n, [P277.W]::Get($h, $p.i)) }
foreach ($k in @(@{ n = 'small'; w = 0; cls = -34 }, @{ n = 'big'; w = 1; cls = -14 })) {
  $icon = [P277.W]::SendMessage($h, 0x7F, [IntPtr]$k.w, [IntPtr]::Zero)
  if ($icon -eq [IntPtr]::Zero) { $icon = [P277.W]::GetClassLongPtr($h, $k.cls) }
  if ($icon -eq [IntPtr]::Zero) { Write-Output "icon $($k.n): none"; continue }
  $bmp = ([System.Drawing.Icon]::FromHandle($icon)).ToBitmap(); $f = Join-Path $Out "p277-window-icon-$($k.n).png"
  $bmp.Save($f, [System.Drawing.Imaging.ImageFormat]::Png); Write-Output "icon $($k.n): $($bmp.Width)x$($bmp.Height)"
}`;
const psFile = path.join(OUT, 'p394-window-props.ps1');
fs.writeFileSync(psFile, PS.replace(/p277-window-icon-/g, 'p394-window-icon-'));

// 소스를 버전 폴더로 복사한다(node_modules는 연결, 시험·개발 데이터는 뺀다)
const SKIP = new Set(['node_modules', '.dev', 'test', 'experiments', 'design']);
// 지우기 전에 node_modules 연결을 먼저 끊는다(연결 너머 저장소의 node_modules를 지우지 않게)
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
  if (BEFORE) fs.writeFileSync(path.join(root, 'app', 'src', 'main', 'app-id.mjs'), execFileSync('git', ['show', 'origin/dev:app/src/main/app-id.mjs'], { cwd: REPO, encoding: 'utf8' }));
  return root;
}
const cli = (...a) => spawnSync(process.execPath, [path.join(REPO, 'backend', 'bin', 'atrium.mjs'), '--dev', ...a], { env, encoding: 'utf8', timeout: 60000 });
const stopBackend = () => cli('backend', 'stop');
// 터미널 서버(hc)는 처음 띄운 버전의 backend 폴더를 작업 폴더로 쥐고 업데이트 뒤에도 돈다. 그래서 옛 버전 폴더는 반쯤만 지워진다(app은 지워지고 backend는 남는다).
// 시험 설치 폴더를 다시 만들거나 치울 때만 이 판(atrium-dev-p394)의 터미널 서버를 끈다
const stopTerminal = () => cli('terminal', 'stop', '--yes');

async function openAndRead(root, label) {
  const appRoot = path.join(root, 'app');
  const app = await electron.launch({ executablePath: path.join(appRoot, 'node_modules', 'electron', 'dist', 'electron.exe'), args: ['.', '--dev', '--remote-debugging-port=9591'], cwd: appRoot, env, timeout: 60000 });
  try {
    const page = await app.firstWindow();
    await page.waitForFunction(() => window.__mt && window.__mt.getState().boardLoaded, null, { timeout: 90000 });
    const hwnd = await app.evaluate(({ BrowserWindow }) => { const b = BrowserWindow.getAllWindows()[0].getNativeWindowHandle(); return b.length >= 8 ? b.readBigUInt64LE(0).toString() : String(b.readUInt32LE(0)); });
    const out = execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', psFile, hwnd, OUT], { encoding: 'utf8' }).trim().split(/\r?\n/);
    const prop = (n) => (out.find((l) => l.startsWith(`prop ${n}=`)) || '').slice(`prop ${n}=`.length);
    const r = { label, appRoot, id: prop('AppUserModel.ID'), icon: prop('RelaunchIconResource'), command: prop('RelaunchCommand'), windowIcons: out.filter((l) => l.startsWith('icon ')) };
    log('window', r);
    return r;
  } finally { await closeApp(app); }
}

const results = [];
const step = (name, ok, detail) => { results.push({ name, ok: !!ok, detail }); log(`${ok ? '통과' : '실패'} ${name}`, detail ?? ''); };
const iconFile = (r) => r.icon.replace(/,\d+$/, '');
try {
  if (fs.existsSync(INST)) for (const t of fs.readdirSync(INST)) unlinkModules(path.join(INST, t));
  fs.rmSync(INST, { recursive: true, force: true });
  const a = makeVersion('v9.9.1');
  writeLauncher(INST, a); writeCurrent(INST, { current: 'v9.9.1', switchedAt: Date.now() });
  const ra = await openAndRead(a, 'A(v9.9.1)');
  log('backend stop', stopBackend().stdout?.trim());
  const b = makeVersion('v9.9.2');
  writeLauncher(INST, b); writeCurrent(INST, { current: 'v9.9.2', switchedAt: Date.now() });
  unlinkModules(a);
  // 창·백엔드가 막 끝나 A를 아직 쥐고 있으면 EPERM이다(실제 업데이트도 그렇다). 잠깐씩 기다려 다시 지운다
  for (let i = 0; i < 3; i++) { const p = pruneVersions(INST); log('prune', p); if (!p.failed.length) break; await new Promise((r) => setTimeout(r, 2000)); }
  step('A의 창 다시 띄우기 아이콘(A를 지운 뒤 있는가)', fs.existsSync(iconFile(ra)), ra.icon);
  const rb = await openAndRead(b, 'B(v9.9.2)');
  step('창 AUMID는 atrium.dev.board.<아이콘 해시>(A·B 같음, P401)', /^atrium\.dev\.board\.[0-9a-f]{12}$/.test(ra.id) && rb.id === ra.id, [ra.id, rb.id]);
  step('다시 띄우기 명령은 설치 폴더의 Atrium.cmd', /Atrium\.cmd"$/i.test(rb.command), rb.command);
  step('A와 B의 다시 띄우기 아이콘 경로가 같다(버전 폴더 밖)', ra.icon === rb.icon && !/v9\.9\.[12]/.test(rb.icon), [ra.icon, rb.icon]);
  step('B의 다시 띄우기 아이콘 파일이 있다', fs.existsSync(iconFile(rb)), rb.icon);
  step('창 아이콘(작은·큰)이 붙어 있다', rb.windowIcons.length === 2 && rb.windowIcons.every((l) => /\d+x\d+/.test(l)), rb.windowIcons);
} catch (e) { step('시험 중 오류', false, String(e.stack || e).slice(0, 800)); }
finally { try { stopTerminal(); stopBackend(); } catch {} }
fs.writeFileSync(path.join(OUT, `p394-install-icon${BEFORE ? '-before' : ''}.json`), JSON.stringify(results, null, 2));
const bad = results.filter((r) => !r.ok);
log(`결과 ${results.length - bad.length}/${results.length}`);
process.exit(bad.length ? 1 : 0);
