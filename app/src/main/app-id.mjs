// P277: Windows 작업 표시줄의 앱 정체(AppUserModelID)와 창의 다시 띄우기 정보.
// Electron 45는 알림을 처음 띄울 때 시작 메뉴에 "<exe 제품 이름>.lnk"(우리는 Electron.lnk)를 만들고, 거기에 프로세스 AUMID를 적는다
// (shell/browser/notifications/win/windows_toast_activator.cc EnsureShortcut). 아이콘은 적지 않아 electron.exe 아이콘이 된다.
// Windows는 작업 표시줄 단추의 아이콘을 그 AUMID를 가진 시작 메뉴 바로 가기에서 찾으므로, 실제 판과 개발용 판이 번갈아
// 그 바로 가기를 고쳐 쓰는 동안 마지막에 알림을 띄운 판의 창이 Electron 아이콘으로 보였다.
// 그래서 창에는 프로세스(알림)와 다른 AUMID를 준다. 이 AUMID를 가진 바로 가기는 없으므로 작업 표시줄은 창 아이콘과
// 창의 다시 띄우기 아이콘(System.AppUserModel.RelaunchIconResource)을 쓴다. 고정해도 Atrium 아이콘과 실행기로 고정된다.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

// 알림(프로세스)의 AUMID. Electron이 Electron.lnk에 적는 값이다
export const processAppId = (appId, profile) => `${appId}.${profile}`;
// 창(작업 표시줄 단추)의 AUMID. 어떤 바로 가기도 이 값을 갖지 않는다.
// P401: 끝에 다시 띄우기 아이콘(경로와 내용)의 해시(iconTag)를 붙인다. 탐색기는 그 AUMID로 "암시적 앱 바로 가기"
// (%APPDATA%\Microsoft\Internet Explorer\Quick Launch\User Pinned\ImplicitAppShortcuts\<해시>\Atrium.lnk)를 만들어 그때의 다시 띄우기 아이콘 경로를 적고
// (사람 PC의 것은 2026-11-27에 생겼고 그 AUMID의 점프 목록을 연 기록이 있다), 그 뒤 창 속성이 바뀌어도 고치지 않는다. 같은 AUMID의 창은 창 속성(RelaunchIconResource)보다 이 바로 가기의 아이콘을 쓰고, 탐색기를 다시 켜도 그대로다.
// 사람 PC의 atrium.real.board 바로 가기는 지워진 버전 폴더(v0.2.4-dev.37)의 ico를 가리켜 P394·P399 뒤에도 빈 문서 아이콘이었다(P401 실험, experiments/p401).
// 그래서 아이콘 경로나 내용이 바뀌면 AUMID도 바뀌어, 옛 경로를 적은 바로 가기가 새 창과 묶이지 않는다. 같은 아이콘이면 업데이트 뒤에도 같은 값이다
export const iconTag = (iconPath, buf) => createHash('sha256').update(String(iconPath)).update('\0').update(buf || Buffer.alloc(0)).digest('hex').slice(0, 12);
export const windowAppId = (appId, profile, tag) => `${appId}.${profile}.board${tag ? `.${tag}` : ''}`;

// 설치 폴더(<dir>\<태그>\app)에서 돌면 설치 폴더의 실행기(backend/src/update.mjs LAUNCHER_CMD)로 다시 띄운다(업데이트 뒤에도 맞는 버전).
// 아니면(저장소에서 돈 창) 이 Electron과 이 app 폴더로 다시 띄운다
export const LAUNCHER_CMD = 'Atrium.cmd';
// P404: Atrium.cmd는 콘솔 프로그램이라 고정 단추·점프 목록으로 다시 띄우면 콘솔(터미널) 창이 잠깐 떴다. 설치 폴더에 창 실행기
// (runtime 연결 → 지금 버전의 Electron dist, launcher 앱. backend/src/update.mjs writeGuiLauncher)가 있으면 그것으로 다시 띄운다. 둘 다 버전 밖 고정 경로다.
// 연결이 끊겼거나(가리키는 버전이 없음) 실행기가 없으면(옛 설치) Atrium.cmd 그대로. 이름은 update.mjs와 같다(시험이 본다)
export const RUNTIME_LINK = 'runtime';
export const LAUNCHER_APP = 'launcher';
export const guiRelaunchCommand = (dir) => `"${path.join(dir, RUNTIME_LINK, 'electron.exe')}" "${path.join(dir, LAUNCHER_APP)}"`;
// P394: 다시 띄우기 아이콘은 지워지는 버전 폴더 밖, 설치 폴더의 사본을 쓴다.
// 탐색기는 다시 띄우기 아이콘 경로를 한 번 "없음"이나 "깨짐"으로 읽으면 그 경로를 빈 문서 아이콘으로 기억한다. 나중에 파일이 생기거나 고쳐져도,
// 다른 AUMID여도, 탐색기를 다시 켜도 그대로다(P394·P399 실험: 이 시험 창의 단추 그림, experiments/p394·p399). 경로의 기억은 AUMID와 상관없다(P399: 실패를 본 AUMID도 새 경로면 로고). 다만 같은 AUMID의 암시적 앱 바로 가기가 있으면 그것이 이긴다(P401, windowAppId).
// P399: P394의 <설치 폴더>\atrium.ico는 업데이트(writeLauncher)가 버전마다 제자리에 덮어써서, 탐색기가 그 사이(0바이트·쓰는 중)에 읽으면 그 경로가 빈 아이콘으로 굳었다
// (시험 창이 가리키는 파일을 덮어쓰는 동안 단추를 다시 그리게 하면 재현). 사용자 바로 가기도 이 경로를 가리킨다.
// 그래서 창은 내용 해시 이름의 사본(atrium-<해시>.ico)을 쓴다. 없을 때만 옆에 써서 이름을 바꿔 들이고(반쯤 쓴 파일이 보이지 않음) 덮어쓰거나 지우지 않는다.
// 아이콘 내용이 바뀌면 이름도 바뀌므로 탐색기가 한 번도 실패를 본 적 없는 새 경로다. 이름 규칙은 backend/src/update.mjs와 같다(시험이 본다)
export const INSTALL_ICON = 'atrium.ico'; // 바로 가기용 사본(update.mjs writeLauncher)
export const iconCopyName = (buf) => `atrium-${createHash('sha256').update(buf).digest('hex').slice(0, 12)}.ico`;
// 제자리에 덮어쓰지 않는다: 같은 내용이면 그대로 두고, 아니면 옆 파일에 쓴 뒤 이름을 바꾼다
export function writeIconAtomic(dest, buf) {
  try { if (fs.readFileSync(dest).equals(buf)) return dest; } catch {}
  const tmp = `${dest}.${process.pid}-${Date.now()}.tmp`;
  fs.writeFileSync(tmp, buf);
  try { fs.renameSync(tmp, dest); } catch (e) { try { fs.rmSync(tmp, { force: true }); } catch {} if (!fs.existsSync(dest)) throw e; }
  return dest;
}
// 설치 폴더(dir)에 src 아이콘의 해시 이름 사본을 두고 그 경로를 돌려준다
export function stableIconPath(dir, src) {
  const buf = fs.readFileSync(src);
  return writeIconAtomic(path.join(dir, iconCopyName(buf)), buf);
}
export function windowAppDetails({ appId, appName, profile, iconPath, appRoot, execPath, exists = fs.existsSync, ensureIcon = stableIconPath, readIcon = fs.readFileSync }) {
  const dir = path.resolve(appRoot, '..', '..');
  const launcher = path.join(dir, LAUNCHER_CMD);
  const installed = exists(launcher) && exists(path.join(dir, 'current.json'));
  const gui = installed && exists(path.join(dir, RUNTIME_LINK, 'electron.exe')) && exists(path.join(dir, LAUNCHER_APP, 'main.cjs'));
  const relaunchCommand = gui ? guiRelaunchCommand(dir) : installed ? `"${launcher}"` : `"${execPath}" "${appRoot}"${profile === 'dev' ? ' --dev' : ''}`;
  // 사본을 못 만들면 버전 폴더의 ico(그 버전이 도는 동안은 있다)
  let appIconPath = iconPath;
  if (installed) { try { appIconPath = ensureIcon(dir, iconPath); } catch {} }
  let buf = null;
  try { buf = readIcon(appIconPath); } catch {} // 못 읽으면 경로만으로 해시한다(옛 값 atrium.<프로필>.board로 돌아가지 않는다)
  return {
    appId: windowAppId(appId, profile, iconTag(appIconPath, buf)),
    appIconPath, appIconIndex: 0,
    // 둘은 함께 있어야 쓰인다(Electron setAppDetails)
    relaunchCommand, relaunchDisplayName: profile === 'real' ? appName : `${appName} (${profile})`,
  };
}
