// P397(p390 설계 D4 ②): Windows에 로그인하면 Atrium 켜기(트레이로). 설정 › 일반, 기본 끔.
// - 설치 판(real 프로필 + 설치 폴더의 Atrium.cmd·current.json, app-id.mjs와 같은 판정)에서만 켤 수 있다. 저장소에서 돈 창과 개발용 판은
//   칸이 흐리고 OS API(app.getLoginItemSettings·setLoginItemSettings)를 부르지 않는다(개발용 판·시험이 사용자의 로그인 항목을 바꾸지 않게)
// - 등록하는 것: 지금 버전의 electron.exe + [app 폴더, --tray-start]. Atrium.cmd는 로그인 때 콘솔 창이 떠서 쓰지 않는다.
//   대신 launch.mjs·real.mjs가 하는 일 중 필요한 것을 main이 한다: --tray-start로 뜨면 current.json이 다른 버전을 가리킬 때 그 버전으로 다시 띄우고
//   (redirectOf), 백엔드(터미널 서버·옛 판 옮기기 포함, client.mjs startBackend)를 창 없이 띄운다. 단일 실행 잠금은 main 그대로
// - 켬은 창 프로필 폴더의 login-item.json { on }에 둔다. 켜져 있으면 앱이 뜰 때마다 지금 경로로 다시 등록해(refresh) 업데이트·지워진 버전 폴더 뒤에도 맞게 한다.
//   끄면 같은 이름의 항목을 지운다(openAtLogin false)
// - 시험은 global.__mtLoginItemFake({ items: [] })를 주면 OS 대신 그 배열에 쓴다(실제 레지스트리 Run 키는 건드리지 않는다)
import fs from 'node:fs';
import path from 'node:path';

export const TRAY_START_ARG = '--tray-start';
export const LOGIN_NAME = 'Atrium';
export const LAUNCHER_CMD = 'Atrium.cmd';
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));

// 설치 판인가, 이 창의 버전 태그, current.json이 가리키는 버전
export function installOf({ appRoot, exists = fs.existsSync, read = readJson }) {
  const dir = path.resolve(appRoot, '..', '..');
  const installed = exists(path.join(dir, LAUNCHER_CMD)) && exists(path.join(dir, 'current.json'));
  let current = null;
  if (installed) { try { current = read(path.join(dir, 'current.json')).current || null; } catch {} }
  return { installed, dir, tag: path.basename(path.resolve(appRoot, '..')), current };
}
// 켤 수 있나: { available, reason: null | 'dev' | 'repo' }
export function availabilityOf({ profile, install, fake = false }) {
  if (fake) return { available: true, reason: null };
  if (profile !== 'real') return { available: false, reason: 'dev' };
  if (!install || !install.installed) return { available: false, reason: 'repo' };
  return { available: true, reason: null };
}
export const loginEntry = ({ execPath, appRoot }) => ({ path: execPath, args: [appRoot, TRAY_START_ARG] });
// --tray-start로 떴는데 current.json이 다른 버전을 가리키면 그 버전의 창(launch.mjs가 고를 버전)으로. 그 버전이 없으면 null(이 버전으로 뜬다)
export function redirectOf({ install, exists = fs.existsSync }) {
  if (!install || !install.installed || !install.current || install.current === install.tag) return null;
  const root = path.join(install.dir, install.current, 'app');
  const exe = path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe');
  return exists(exe) && exists(path.join(root, 'dist', 'index.html')) ? { exe, args: [root, TRAY_START_ARG], cwd: root } : null;
}

// api: { get(opts) → { openAtLogin, executableWillLaunchAtLogin? }, set(opts) }, prefsFile: 켬을 적는 파일
export function makeLoginItem({ api, availability, entry, prefsFile, name = LOGIN_NAME, fs: f = fs }) {
  const wanted = () => { try { return !!JSON.parse(f.readFileSync(prefsFile, 'utf8')).on; } catch { return false; } };
  const remember = (on) => { try { f.mkdirSync(path.dirname(prefsFile), { recursive: true }); f.writeFileSync(prefsFile, JSON.stringify({ on: !!on, at: Date.now() })); } catch {} };
  const opts = (on) => ({ openAtLogin: !!on, path: entry.path, args: entry.args, name });
  return {
    state() {
      if (!availability.available) return { available: false, reason: availability.reason, on: false };
      let os = null;
      try { const st = api.get({ path: entry.path, args: entry.args, name }) || {}; os = { openAtLogin: !!st.openAtLogin, willLaunch: st.executableWillLaunchAtLogin !== false }; } catch {}
      return { available: true, reason: null, on: wanted(), os };
    },
    set(on) {
      if (!availability.available) throw Object.assign(new Error('login item unavailable: ' + availability.reason), { code: 'unavailable' });
      api.set(opts(on));
      remember(on);
      return this.state();
    },
    // 앱이 뜰 때. 켜져 있으면 지금 경로로 다시 등록(옛 버전·지워진 exe를 고친다). 꺼져 있으면 아무것도 하지 않는다
    refresh() {
      if (!availability.available) return { skipped: availability.reason };
      if (!wanted()) return { on: false };
      api.set(opts(true));
      return { on: true, registered: entry.path };
    },
  };
}
// 시험용 가짜 API: 항목 배열(이름마다 하나)
export function fakeApi(fake) {
  fake.items ||= [];
  return {
    get: ({ name }) => { const it = fake.items.find((x) => x.name === name); return { openAtLogin: !!it, executableWillLaunchAtLogin: !!it }; },
    set: (o) => { fake.items = fake.items.filter((x) => x.name !== o.name); if (o.openAtLogin) fake.items.push({ name: o.name, path: o.path, args: o.args }); fake.calls = (fake.calls || 0) + 1; },
  };
}
