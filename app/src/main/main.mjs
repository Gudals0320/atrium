// Atrium 창(Electron main). 창 하나에 판을 그린다(ARCH 1절).
// - 프로필은 atrium CLI와 같은 방법으로 고른다: --dev 또는 ATRIUM_PROFILE=dev, ATRIUM_* 환경 변수(옛 이름 MTASK_*도)가 기본값을 덮는다(backend/src/config.mjs).
// - P18: 실제 판 프로필은 처음 뜰 때 옛 창 프로필(multitask-app-real)을 새 프로필(atrium-app-real)로 복사한다(창 크기·사이드바 접힘 등 localStorage).
// - 백엔드가 없으면 띄운다. 백엔드는 터미널 서버(hc)가 없으면 깨끗한 환경으로 띄운다. 창을 닫아도 백엔드와 터미널 서버는 계속 돈다(ARCH 1절 "백엔드 수명", P2에서 정함).
// - 창(renderer)은 백엔드 WebSocket API에 직접 붙는다. main은 주소와 토큰만 넘긴다.
// - P69: 업데이트로 백엔드를 바꿀 때(update.restart) 앱을 끝낸다. 그동안 옛 백엔드를 다시 띄우지 않고, 다시 실행돼도 창을 열지 않는다. 새 창은 바꾸기 프로세스가 띄운다.
import { app, BrowserWindow, ipcMain, shell, Notification, dialog, clipboard, nativeImage, session } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { loadConfig, BACKEND_ROOT, APP_NAME, APP_ID, envVar, legacyAppUserData } from '../../../backend/src/config.mjs';
import { startBackend, stopBackend, backendInfo, health } from '../../../backend/src/client.mjs';
import { startTray, whenBoardReady } from './tray.mjs'; // I7(P6b): 트레이 상주
import { translate, DEFAULT_LANGUAGE } from '../renderer/lib/i18n.js'; // P16: 대화상자 글. 언어는 트레이가 받은 판 설정
import { migrateAppProfile } from './profile.mjs'; // P18: 옛 창 프로필 옮기기
import { noticeWay } from '../renderer/lib/remote.js'; // P58: 원격 붙음 알림은 창이 숨었을 때만 OS 알림
import { windowTitle } from '../renderer/lib/update-notice.js'; // P71: 창 제목에 버전
import { shouldPurgeOnClose, purgeAndDestroy } from './gpu-purge.mjs';
import { permissionAllowed } from './media-permission.mjs'; // P165: 음성 입력 마이크 권한
import { uriListPaths, splitFolders } from '../renderer/lib/desktop-paste.js'; // P162: 붙여 넣은 파일 목록
import { processAppId, windowAppDetails } from './app-id.mjs'; // P277: 작업 표시줄 아이콘
import { makePathOpener } from './path-open.mjs'; // P393: 터미널 글 속 경로 열기
import { navAllowed, ipcFromBoard } from './nav-guard.mjs'; // 감사 F P1: 판 창 이동과 IPC 호출자 확인
import { writeGuiLauncher, isDefaultInstallDir } from '../../../backend/src/update.mjs'; // P404: 콘솔 없는 창 실행기
import { TRAY_START_ARG, installOf, availabilityOf, loginEntry, redirectOf, makeLoginItem, fakeApi } from './login-item.mjs'; // P397: 로그인 때 트레이로 켜기
import { uploadDirOf, uploadPath, cleanupUploads, UPLOAD_MAX_BYTES } from '../../../backend/src/uploads.mjs'; // P162: 붙여 넣은 그림 자리와 정리(P48 웹 업로드와 같은 곳·규칙) // P113: 창을 닫고 트레이에 남을 때 GPU 프로세스 메모리 돌려주기

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(HERE, '..', '..');
// Atrium 로고(app/design/brand에서 가져옴): 창·작업 표시줄·Alt+Tab은 ico, 알림은 256px PNG
const WINDOW_ICON = path.join(APP_ROOT, 'assets', 'icon.ico');
const NOTIFY_ICON = path.join(APP_ROOT, 'assets', 'atrium-icon-256.png');
const cfg = loadConfig({ argv: process.argv });
// Windows 알림의 앱 이름. 실제 판과 개발용을 나눈다. 창은 따로 windowAppId를 쓴다(P277, app-id.mjs). 어떤 창보다 먼저 정한다
app.setAppUserModelId(processAppId(APP_ID, cfg.profile));
const APP_VERSION = (() => { try { return JSON.parse(fs.readFileSync(path.join(APP_ROOT, 'package.json'), 'utf8')).version; } catch { return null; } })(); // P69
let updating = false; // P69: 업데이트로 끝나는 중
let quitting = false; // P113: 앱을 끝내는 중(트레이 끝내기 등). 이때 닫는 창은 GPU 메모리를 돌려주지 않고 바로 닫는다
// P113: 창을 닫을 때 보낼 메모리 압박 단계. 기본 critical, 개발용 판의 비교 시험은 ATRIUM_GPU_PURGE=off|moderate
const GPU_PURGE = envVar('GPU_PURGE') || 'critical';

// 프로필마다 Electron 사용자 데이터를 따로 둔다(개발용 창과 실제 판 창이 섞이지 않게)
app.setPath('userData', path.join(app.getPath('appData'), `${APP_ID}-app-${cfg.profile}`));
if (envVar('APP_USERDATA')) app.setPath('userData', path.resolve(envVar('APP_USERDATA')));

const logFile = path.join(cfg.logDir, 'app-main.log');
const early = []; // 창이 뜨기 전 일(옛 창 프로필 복사)의 기록. app start 줄 뒤에 남긴다
function log(...a) {
  const line = `${new Date().toISOString()} ${a.join(' ')}`;
  try { fs.mkdirSync(cfg.logDir, { recursive: true }); fs.appendFileSync(logFile, line + '\n'); } catch {}
}

// P18: 옛 창 프로필을 새 프로필로 복사한다(profile.mjs). 단일 실행 잠금이 새 프로필 폴더를 만들기 전에 한다
const appMigration = (() => { try { return migrateAppProfile(legacyAppUserData(cfg), app.getPath('userData')); } catch (e) { return { failed: [String(e.message)] }; } })();
if (appMigration) early.push(`app profile migrated ${JSON.stringify({ ...appMigration, failed: appMigration.failed.slice(0, 10) })}`);
// P397: 로그인 항목으로 떴다(--tray-start): 창을 열지 않고 트레이·백엔드만. current.json이 다른 버전을 가리키면 그 버전으로 다시 띄우고 끝낸다(launch.mjs와 같은 버전 고르기)
const TRAY_START = process.argv.includes(TRAY_START_ARG);
const INSTALL = installOf({ appRoot: APP_ROOT });
// P404: 설치 판의 지금 버전이면 창 실행기(runtime 연결·launcher)를 이 버전 것으로 맞춘다(옛 설치·끊긴 연결 고치기). 창의 다시 띄우기 명령보다 먼저.
// 개발용 판은 실제 설치 폴더를 바꾸지 않는다(installAllowed와 같은 규칙)
if (INSTALL.installed && INSTALL.current === INSTALL.tag && !(cfg.profile === 'dev' && isDefaultInstallDir(INSTALL.dir))) {
  try { const g = writeGuiLauncher(INSTALL.dir, path.resolve(APP_ROOT, '..')); early.push(`gui launcher ${g ? 'ok' : 'none'}`); } catch (e) { early.push('gui launcher failed ' + e.message); }
}
let redirected = false;
if (TRAY_START && cfg.profile === 'real') {
  const to = redirectOf({ install: INSTALL });
  if (to) {
    try {
      const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLAUDECODE|CLAUDE_CODE_|CLAUDE_EFFORT|CLAUDE_PID|CLAUDE_AGENT_SDK|ELECTRON_RUN_AS_NODE)/.test(k))); // real.mjs cleanEnv와 같다
      spawn(to.exe, to.args, { cwd: to.cwd, env, detached: true, stdio: 'ignore' }).unref();
      redirected = true;
      early.push(`tray start redirected ${INSTALL.tag} -> ${INSTALL.current}`);
    } catch (e) { early.push('tray start redirect failed ' + e.message); }
  }
}
// 감사 F P1: 판 첫 쪽. 판 창은 이 문서만 열고(will-navigate), IPC는 판 창의 주 프레임이 이 문서일 때만 답한다(nav-guard.mjs).
// preload는 창이 옮겨 간 어느 문서에나 붙으므로, 다른 문서가 window.mt로 백엔드 토큰·경로 열기 등을 부르지 못하게 한다
const BOARD_FILE = path.join(APP_ROOT, 'dist', 'index.html');
const fromBoard = (e) => ipcFromBoard(e, win, BOARD_FILE);
const refusedIpc = (ch, e) => log(`ipc refused ${ch} from ${String((e && e.senderFrame && e.senderFrame.url) || '?').replace(/^file:.*\//, 'file:…/').slice(0, 120)}`);
function boardHandle(ch, fn) { ipcMain.handle(ch, (e, ...a) => { if (!fromBoard(e)) { refusedIpc(ch, e); throw new Error('forbidden'); } return fn(e, ...a); }); }
// refused: 거절할 때 할 일(sendSync는 returnValue를 꼭 채워야 렌더러가 멈추지 않는다)
function boardOn(ch, fn, refused = () => {}) { ipcMain.on(ch, (e, ...a) => { if (!fromBoard(e)) { refusedIpc(ch, e); refused(e); return; } fn(e, ...a); }); }
// P397: 로그인 항목(설정 › 일반). 개발용 판·저장소 창은 OS를 부르지 않는다. 시험은 global.__mtLoginItemFake
const loginItem = () => {
  const fake = global.__mtLoginItemFake || null;
  return makeLoginItem({
    api: fake ? fakeApi(fake) : { get: (o) => app.getLoginItemSettings(o), set: (o) => app.setLoginItemSettings(o) },
    availability: availabilityOf({ profile: cfg.profile, install: INSTALL, fake: !!fake }),
    entry: loginEntry({ execPath: process.execPath, appRoot: APP_ROOT }),
    prefsFile: path.join(app.getPath('userData'), fake ? 'login-item.fake.json' : 'login-item.json'),
  });
};
boardHandle('mt:loginItem', () => loginItem().state());
boardHandle('mt:setLoginItem', (_e, on) => { const r = loginItem().set(!!on); log(`login item ${on ? 'on' : 'off'}`); return r; });
// P397: 잠금을 못 얻은 실행(두 번째 실행)은 app.quit() 뒤에도 whenReady가 돌아 창·트레이·백엔드를 잠깐 띄웠다. ready에서 바로 돌아간다
const gotLock = !redirected && app.requestSingleInstanceLock();
if (!gotLock) app.quit();

let starting = null;
async function ensureBackend() {
  if (updating) return new Promise(() => {}); // P69: 옛 백엔드를 다시 띄우지 않는다(앱이 곧 끝난다)
  const info = backendInfo(cfg);
  if (info && (await health(info.port))) return info;
  starting ||= startBackend(cfg, { nodePath: envVar('NODE') || 'node' })
    .then((r) => { log('backend', JSON.stringify({ ...r, terminal: r.terminal && r.terminal.compat })); return backendInfo(cfg); })
    .catch((e) => { log('backend start failed', e.message); if (tray) tray.noteError(e.message); throw e; }) // P18: 옛 판을 옮기지 못한 까닭 등을 트레이에 보인다
    .finally(() => { starting = null; });
  return starting;
}

boardHandle('mt:backend', async () => {
  const info = await ensureBackend();
  return {
    port: info.port, token: info.token, pid: info.pid, profile: cfg.profile, terminalSession: cfg.terminalSession,
    // 새 세션 대화상자의 기본 폴더. 개발용은 시험 프로젝트(신뢰된 폴더 아래, 따로 git 저장소가 아님, P1 5절 11)
    defaultCwd: cfg.profile === 'dev' ? path.join(BACKEND_ROOT, '.dev', 'proj') : app.getPath('home'),
    defaultModel: cfg.profile === 'dev' ? 'haiku' : '',
    deviceName: os.hostname(), clientKind: 'desktop', // P47: 백엔드에 알리는 기기 이름과 클라이언트 종류
    appVersion: APP_VERSION, // P69: 이 창의 버전(설정 › 업데이트)
  };
});
// E5: Electron 프로세스(main, renderer, GPU 등)의 메모리와 CPU
boardHandle('mt:metrics', () => app.getAppMetrics().map((m) => ({ pid: m.pid, type: m.type, cpu: m.cpu.percentCPUUsage, memKB: m.memory.workingSetSize, privateKB: m.memory.privateBytes })));
boardOn('mt:log', (_e, line) => log('[renderer]', String(line).slice(0, 2000)));
// P5: "+ 리포 열기"의 폴더 고르기
boardHandle('mt:pickFolder', async () => {
  const r = await dialog.showOpenDialog(win, { title: tr('main.pickFolder'), properties: ['openDirectory'] });
  return r.canceled || !r.filePaths.length ? null : r.filePaths[0];
});

// P162: 데스크톱 창의 붙여 넣기. 창은 클립보드에 글이 없고 파일이 있을 때만 부른다(lib/desktop-paste.js wantsDesktopPaste).
// - 탐색기에서 복사한 파일 → { kind: 'files', paths, folders }. 폴더는 넣지 않고 수만 센다
// - 캡처한 그림 → 데이터 폴더 uploads/에 PNG로 두고 { kind: 'image', path, thumb }(thumb: 미리보기용 작은 data URL)
// - 둘 다 아니면 null
boardHandle('mt:clipPaste', async () => {
  let items;
  try { items = await clipboard.read(); } catch (e) { log('clipPaste read failed', e.message); return null; }
  for (const it of items) {
    if (!it.types.includes('text/uri-list')) continue;
    const all = uriListPaths(await (await it.getType('text/uri-list')).text());
    if (!all.length) continue;
    return { kind: 'files', ...splitFolders(all, (p) => fs.statSync(p).isDirectory()) };
  }
  for (const it of items) {
    if (!it.types.includes('image/png')) continue;
    const buf = Buffer.from(await (await it.getType('image/png')).arrayBuffer());
    if (!buf.length) continue;
    if (buf.length > UPLOAD_MAX_BYTES) return { kind: 'error', code: 'too_big' };
    const dir = uploadDirOf(cfg.dataDir);
    fs.mkdirSync(dir, { recursive: true });
    const file = uploadPath(dir, 'pasted.png', 'image/png');
    fs.writeFileSync(file, buf);
    try { cleanupUploads(dir, { keep: file }); } catch {}
    let thumb = null;
    try { const img = nativeImage.createFromBuffer(buf); const { width, height } = img.getSize(); const k = Math.min(1, 240 / Math.max(width, height, 1)); thumb = (k < 1 ? img.resize({ width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) }) : img).toDataURL(); } catch {}
    log(`clipPaste image ${path.basename(file)} ${buf.length}B`);
    return { kind: 'image', path: file, thumb };
  }
  return null;
});

// P393: 터미널 글 속 경로. 있는지 보기(밑줄)와 열기(폴더 탐색기, 파일 기본 앱, 가운데 누르기는 고른 채 탐색기). 실행 꼴은 보이기만(path-open.mjs)
const pathOpener = makePathOpener({ shell, log });
boardHandle('mt:pathStat', (_e, list) => pathOpener.stat(list));
boardHandle('mt:pathOpen', (_e, req) => pathOpener.open(req));
boardHandle('mt:pathHome', () => os.homedir()); // ~/… 경로 풀기

// A1 OS 알림(P3). 띄울지는 창(renderer)이 정한다(같은 대기에 한 번, 창에 초점이 있고 그 노드가 보이면 띄우지 않음).
// 누르면 창을 앞으로 가져오고 그 노드로 화면을 옮긴다. 알림 객체를 들고 있어야 Windows에서 눌림 이벤트가 온다.
const notifications = [];
global.__mtNotifications = notifications; // 시험(Playwright)이 눌림을 흉내 낸다
boardHandle('mt:notify', (_e, n) => {
  if (!Notification.isSupported()) return { shown: false, reason: 'unsupported' };
  // P58: ifHidden이면 창이 보이고 초점이 있을 때 띄우지 않는다(창의 실제 상태는 main이 안다)
  if (n.ifHidden && win && !win.isDestroyed() && !noticeWay({ visible: win.isVisible() && !win.isMinimized(), focused: win.isFocused() }).os) return { shown: false, reason: 'window-visible' };
  const note = new Notification({ title: String(n.title || APP_NAME).slice(0, 120), body: String(n.body || '').slice(0, 240), icon: NOTIFY_ICON, silent: false });
  const rec = { sessionId: n.sessionId, cardId: n.cardId || null, key: n.key, at: Date.now(), shown: false, clicked: false, note };
  note.on('show', () => { rec.shown = true; log(`notification shown ${n.sessionId} ${n.key}`); });
  note.on('click', () => {
    rec.clicked = true;
    log(`notification clicked ${n.sessionId}`);
    if (n.cardId) showCard(n.cardId); else showNode(n.sessionId);
  });
  note.on('close', () => { const i = notifications.indexOf(rec); if (i >= 0 && notifications.length > 20) notifications.splice(i, 1); });
  notifications.push(rec);
  if (notifications.length > 50) notifications.shift();
  note.show();
  return { shown: true };
});

let win = null;
let tray = null;
// I7: 트레이가 창이 없는 동안 띄운 알림의 열쇠. 창이 뜰 때 preload가 창의 "알린 대기" 기록에 합친다
boardOn('mt:trayNotified', (e) => { e.returnValue = tray ? tray.notifiedKeys() : []; }, (e) => { e.returnValue = []; });
// 창을 앞으로 가져오고(없으면 다시 만든다) 그 노드로 간다. 새 창이면 판을 다 읽은 뒤에 보낸다(I7)
function showNode(sessionId) { showWindow(sessionId ? ['mt:navigate', sessionId] : null); }
function showCard(cardId) { showWindow(['mt:openCard', cardId]); } // card-replies: 할 일 목록을 그 카드에서 연다
function showWindow(msg) {
  if (!win) createWindow();
  if (win.isMinimized()) win.restore();
  win.show(); win.focus();
  const w = win;
  if (msg) whenBoardReady(w.webContents).then((ok) => { if (ok && !w.isDestroyed()) w.webContents.send(...msg); });
}
function createWindow() {
  const w = win = new BrowserWindow({
    width: 1600, height: 960, minWidth: 900, minHeight: 600, icon: WINDOW_ICON,
    title: windowTitle(APP_NAME, APP_VERSION, cfg.profile), // P71: "Atrium 0.1.2", 개발용 판은 " (dev)"
    backgroundColor: '#070705', // P11·P28: 판 바탕(renderer tokens.css --canvas). 창이 뜰 때 다른 색이 번쩍이지 않게
    webPreferences: { preload: path.join(HERE, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: false },
  });
  win.setMenuBarVisibility(false);
  // P277: 창의 AUMID와 다시 띄우기 아이콘·명령. Electron이 만드는 시작 메뉴 Electron.lnk(알림 AUMID)와 묶이지 않게 한다
  if (process.platform === 'win32') {
    try { w.setAppDetails(global.__mtAppDetails = windowAppDetails({ appId: APP_ID, appName: APP_NAME, profile: cfg.profile, iconPath: WINDOW_ICON, appRoot: APP_ROOT, execPath: process.execPath })); }
    catch (e) { log('setAppDetails failed', e.message); }
  }
  // P176: 최소화·숨김(트레이)을 창에 알린다. 페이지 visibilitychange는 Chromium 플래그에 따라 오지 않을 수 있다(음성 입력을 멈춘다)
  for (const ev of ['minimize', 'hide']) win.on(ev, () => { if (!w.isDestroyed()) w.webContents.send('mt:hidden'); });
  win.on('page-title-updated', (e) => e.preventDefault()); // P9: HTML <title>이 개발용 표시("(dev)")를 덮어쓰지 않게
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!navAllowed(url, BOARD_FILE)) { e.preventDefault(); log(`navigation blocked ${String(url).replace(/^file:.*\//, 'file:…/').slice(0, 120)}`); } }); // 감사 F P1: 끌어 놓은 파일 등 다른 문서로 옮겨 가지 않는다
  win.webContents.on('render-process-gone', (_e, d) => log('render-process-gone', JSON.stringify(d)));
  // E5 2.5 조사(P3): 창이 다시 읽히거나 프로세스를 잃었는지 남긴다
  win.webContents.on('did-start-navigation', (d) => { if (d.isMainFrame) log(`navigation start ${d.isSameDocument ? 'same-doc ' : ''}${String(d.url).replace(/^file:.*\/dist\//, 'dist/')}`); });
  win.webContents.on('did-finish-load', () => log('page loaded'));
  win.webContents.on('unresponsive', () => log('renderer unresponsive'));
  win.webContents.on('responsive', () => log('renderer responsive'));
  win.loadFile(path.join(APP_ROOT, 'dist', 'index.html'));
  // P113: 트레이에 남으면 창을 없애기 전에 페이지를 내리고 GPU 프로세스에 메모리 압박을 알린다(gpu-purge.mjs).
  // 그동안 창은 숨어 있고 win은 비워 둔다(트레이에서 다시 열면 새 창을 만든다)
  win.on('close', (e) => {
    if (w.mtPurging || !shouldPurgeOnClose({ keepRunning: tray && tray.keepRunning(), quitting, updating, level: GPU_PURGE })) return;
    e.preventDefault();
    w.mtPurging = true;
    if (win === w) win = null;
    purgeAndDestroy(w, { level: GPU_PURGE }).then((r) => log('window closed, gpu purge', JSON.stringify(r)));
  });
  win.on('closed', () => { if (win === w) win = null; });
}

app.on('before-quit', () => { quitting = true; }); // P113
app.on('second-instance', (_e, argv) => { if (updating) return; if (Array.isArray(argv) && argv.includes(TRAY_START_ARG)) { log('second instance with --tray-start: no window'); return; } showNode(null); }); // P397: 로그인 항목으로 한 번 더 떠도 창을 열지 않는다 // 트레이에 남아 있을 때 다시 실행하면 창을 다시 연다(I7)
// P14: 트레이 메뉴의 확인창. 시험은 global.__mtTrayConfirm으로 답을 정한다
const tr = (key, vars) => translate(tray ? tray.lang() : DEFAULT_LANGUAGE, key, vars);
async function trayConfirm({ message, detail, ok }) {
  if (typeof global.__mtTrayConfirm === 'function') return !!global.__mtTrayConfirm({ message, detail });
  // P277: 창이 보이면 그 창에 붙인다(주인 없는 확인창은 작업 표시줄에 알림 AUMID로 따로 떠 Electron 아이콘이 될 수 있다)
  const parent = win && !win.isDestroyed() && win.isVisible() ? win : null;
  const opts = { type: 'warning', title: tr('app.name'), message, detail, buttons: [ok || tr('common.ok'), tr('common.cancel')], defaultId: 1, cancelId: 1, noLink: true };
  const r = await (parent ? dialog.showMessageBox(parent, opts) : dialog.showMessageBox(opts));
  return r.response === 0;
}
// P69: 업데이트로 백엔드를 바꾼다. 창을 닫고 앱을 끝낸다(트레이 상주여도). 새 버전의 창은 바꾸기 프로세스가 띄운다
function onUpdateRestart(d) {
  updating = true;
  log(`update restart: quitting for ${d && d.to ? d.to.tag : '?'}`);
  if (tray) tray.stop();
  if (win && !win.isDestroyed()) win.destroy();
  app.quit();
}
app.whenReady().then(() => {
  log(`app start profile=${cfg.profile} pid=${process.pid} version=${APP_VERSION} root=${path.basename(path.resolve(APP_ROOT, '..'))}`);
  for (const l of early) log(l);
  // P165: 마이크는 판 창의 첫 쪽이 소리만 청할 때 허락한다(media-permission.mjs). 다른 권한은 기본 그대로
  const boardFile = path.join(APP_ROOT, 'dist', 'index.html');
  session.defaultSession.setPermissionRequestHandler((wc, permission, cb, details) => {
    const ok = permissionAllowed({ permission, mediaTypes: details && details.mediaTypes, url: (details && (details.requestingUrl || details.securityOrigin)) || (wc && wc.getURL()), boardFile, fromBoard: !!(win && !win.isDestroyed() && wc === win.webContents) });
    if (permission === 'media') log(`media permission ${ok ? 'allowed' : 'denied'} (${(details && details.mediaTypes || []).join(',') || '-'})`);
    cb(ok);
  });
  if (!gotLock) return; // P397: 다른 버전으로 넘겼거나 두 번째 실행(첫 실행이 second-instance로 받는다)
  if (TRAY_START) { log('tray start: no window, starting backend'); ensureBackend().catch(() => {}); } // P397: 로그인 항목. 창·초점 없이 트레이와 백엔드(예약이 돈다)
  else createWindow();
  try { const r = loginItem().refresh(); if (!r.skipped) log('login item refresh ' + JSON.stringify(r)); } catch (e) { log('login item refresh failed', e.message); } // P397: 켜져 있으면 지금 경로로 다시 등록
  tray = startTray({ cfg, log, hasWindow: () => !!win, showNode, showCard, quit: () => app.quit(), notifications, closeWindow: () => { if (win) win.close(); }, startBackend: ensureBackend, stopBackend: () => stopBackend(cfg), confirm: trayConfirm, onUpdateRestart, appVersion: APP_VERSION });
  global.__mtTray = tray;
  global.__mtAppMigration = appMigration; // 시험이 읽는다
  if (appMigration && appMigration.failed.length) tray.noteError(tr('tray.profileCopyFailed', { n: appMigration.failed.length }));
});
app.on('child-process-gone', (_e, d) => log('child-process-gone', JSON.stringify(d))); // GPU 프로세스를 잃으면 모든 WebGL 컨텍스트를 잃는다
// 창을 닫으면 앱만 끝난다. 백엔드와 터미널 서버, 그 안의 claude 세션은 계속 돈다(C1). 트레이 상주(기본 켜짐)면 앱은 트레이에 남는다(I7, P14)
app.on('window-all-closed', () => {
  if (tray && tray.keepRunning()) { log('window closed, app stays in tray'); tray.onWindowClosed(); return; }
  log('window closed, app quits (backend keeps running)'); app.quit();
});
