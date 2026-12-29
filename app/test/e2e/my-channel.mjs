// 내 채널 창 시험(사람이 손으로 고르는 세션 표시 ★): 판 카드 보통 얼굴(이름 바로 옆), 최대 줌아웃 틀 얼굴(줄 왼쪽 인라인), ⋯ 메뉴 체크 항목으로 켜고 끄기,
// 휴대폰 "내 대화" 탭의 칸(PC에서 바꾼 것이 다시 불러오지 않고 퍼짐), 백엔드를 다시 켜도 남음.
// 판: 따로 띄운 개발용 판(atrium-dev-mych, 48131, backend/.dev)만. 창 원격 디버깅 9631, 휴대폰 흉내 프록시 48231. 새로 만든 폴더만 워크스페이스로 연다.
// 실행(워크트리 뿌리): node app/test/e2e/my-channel.mjs <setup|pc|phone|restart|stop>   결과·그림은 experiments/my-channel-impl/(저장소 밖)
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { labDir } from './lib/lab.mjs';

const WHAT = process.argv[2] || 'pc';
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev');
const OUT = path.join(REPO, 'experiments', 'my-channel-impl');
const BOARD = 'atrium-dev-mych', PORT = '48131', DEBUG = '9631', SIM = 48231;
const FOLDERS = ['a', 'b'].map((x) => labDir('mtask-mych-' + x));
const CONVOS = labDir('mtask-mych-projects');
const NAMES = [['ch-head', 0], ['ch-work', 0], ['ch-other', 1]];
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_|MT_HERDR)/.test(k)) delete process.env[k];
for (const k of Object.keys(process.env)) if (/^(CLAUDECODE|CLAUDE_CODE_|CLAUDE_EFFORT|CLAUDE_PID|CLAUDE_AGENT_SDK|ELECTRON_RUN_AS_NODE)/.test(k)) delete process.env[k];
process.env.MT_E2E_OUT = path.relative(path.join(REPO, 'experiments'), OUT);
const L59 = await import('./p59-lib.mjs');
const ENV = {
  ATRIUM_TERMINAL_SESSION: BOARD, ATRIUM_HERDR_SESSION: BOARD, ATRIUM_PORT: PORT,
  ATRIUM_DATA_DIR: path.join(DEV, 'data'), ATRIUM_APP_USERDATA: path.join(DEV, 'app'),
  ATRIUM_CLAUDE_PROJECTS: CONVOS, ATRIUM_CLAUDE_DESKTOP: 'none', ATRIUM_TEST_PREFIX: 'mych-none-',
  ATRIUM_TAILSCALE: path.join(REPO, 'app', 'test', 'e2e', 'p49-fake-tailscale.mjs'), P49_FAKE_TS_PORT: PORT,
  ATRIUM_WEB_HOSTS: L59.NAME + ':' + SIM + ',localhost:' + SIM,
};
Object.assign(process.env, ENV);
fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(CONVOS, { recursive: true });
const { logger, sleep, launch, closeApp } = await import('./harness.mjs');
const { assertTestBoard } = await import('./p9-guard.mjs');
assertTestBoard(ENV, { root: DEV });
const log = logger('my-channel-' + WHAT);
const atrium = (...a) => execFileSync(process.execPath, [path.join(REPO, 'backend', 'bin', 'atrium.mjs'), '--dev', ...a], { encoding: 'utf8', env: process.env, timeout: 180000 });
const call = (m, p = {}) => JSON.parse(atrium('--json', 'call', m, JSON.stringify(p)));
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); log((ok ? 'PASS' : 'FAIL') + ' ' + name + (detail ? ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 1600)) : '')); };
const AWAKE = ['--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'];
const shot = (pg, name, opts = {}) => pg.screenshot({ path: path.join(OUT, name + '.png'), ...opts }).then(() => log('그림 ' + name + '.png')).catch((e) => log('스크린숏 실패 ' + name + ' ' + e.message.slice(0, 80)));
async function awayWin(app) { return app.evaluate(({ BrowserWindow, screen }) => { const w = BrowserWindow.getAllWindows()[0]; if (!w) return null; const ds = screen.getAllDisplays(); const left = Math.min(...ds.map((d) => d.bounds.x)); const b = w.getBounds(); w.setPosition(left - b.width - 200, 40); return w.getBounds(); }).catch((e) => ({ err: e.message })); }
const sid = (name) => (call('session.list').find((s) => s.name === name) || {}).sessionId;
const chOf = (name) => (call('session.list').find((s) => s.name === name) || {}).channel;

async function setup() {
  for (const f of FOLDERS) fs.mkdirSync(f, { recursive: true });
  log(atrium('backend', 'start').trim().slice(0, 300));
  await sleep(1500);
  for (const f of FOLDERS) call('workspace.open', { path: f, select: false });
  call('settings.set', { key: 'language', value: 'ko' });
  const have = new Set(call('session.list').map((s) => s.name));
  for (const [n, i] of NAMES) if (!have.has(n)) log(atrium('--json', 'spawn', FOLDERS[i], '--kind', 'shell', '--name', n).slice(0, 160));
  await sleep(2500);
  const l = call('session.list');
  check('셸 셋이 떴다', NAMES.every(([n]) => l.some((s) => s.name === n)), l.map((s) => s.name));
  check('새 세션은 모두 꺼짐(판이 저절로 켜지 않는다)', l.filter((s) => NAMES.some(([n]) => n === s.name)).every((s) => s.channel === false), l.map((s) => [s.name, s.channel]));
  try { call('board.arrange', {}); } catch (e) { log('arrange ' + e.message.slice(0, 120)); }
}

// 노드 하나를 화면 가운데에(배율 zoom)
const fly = (page, name, zoom) => page.evaluate(([name, zoom]) => { const st = window.__mt.getState(); const s = [...st.sessions.values()].find((x) => x.name === name); const n = st.nodes.get(s.sessionId); const W = window.innerWidth, H = window.innerHeight; st.setViewport({ x: W / 2 - (n.x + n.w / 2) * zoom, y: H / 2 - (n.y + n.h / 2) * zoom, zoom }); return s.sessionId; }, [name, zoom]);
// 노드의 ★ 읽기: 얼굴, 별의 자리와 이름·아이콘과의 관계
const READ = (name) => {
  const el = document.querySelector('.mt-node[data-name="' + name + '"]');
  if (!el) return null;
  const r = (q) => { const x = el.querySelector(q); if (!x) return null; const b = x.getBoundingClientRect(); return { l: b.left, r: b.right, t: b.top, b: b.bottom, w: b.width, h: b.height, vis: b.width > 0 && getComputedStyle(x).visibility !== 'hidden' && getComputedStyle(x).display !== 'none' }; };
  const star = el.querySelector('[data-role=channel-star]');
  return { face: el.dataset.face, stars: el.querySelectorAll('[data-role=channel-star]').length, color: star ? getComputedStyle(star).color : null, border: getComputedStyle(el).borderColor,
    head: { name: r('[data-role=node-name]'), star: r('.mt-node-head [data-role=channel-star]') },
    frame: { row: r('.mt-frame-row'), star: r('.mt-frame-row [data-role=channel-star]'), icon: r('.mt-frame-row .mt-kind-icon'), name: r('[data-role=frame-name]') } };
};

async function pc() {
  call('settings.set', { key: 'language', value: 'ko' });
  call('session.channel', { session: 'ch-head', on: false }); call('session.channel', { session: 'ch-work', on: false }); call('session.channel', { session: 'ch-other', on: false });
  const { app, page } = await launch({ log, env: { ...ENV }, args: ['--remote-debugging-port=' + DEBUG, ...AWAKE] });
  const errs = []; page.on('pageerror', (e) => { errs.push(e.message); log('[pageerror] ' + e.message); });
  try {
    await awayWin(app);
    await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0].setContentSize(1600, 960); }); await sleep(800);
    await page.waitForFunction(() => window.__mt && window.__mt.getState().boardLoaded, null, { timeout: 60000 }); await sleep(1500);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    // 전: 꺼진 상태(★ 없음)
    await fly(page, 'ch-head', 0.6); await sleep(1500);
    await shot(page, 'pc-01-before-normal');
    let r = await page.evaluate(READ, 'ch-head');
    check('전: 꺼진 세션에는 ★가 없다', r && r.stars === 0, r);
    // 켜기(사람 API, 판 창은 session.updated로 따라온다)
    call('session.channel', { session: 'ch-head', on: true }); await sleep(900);
    r = await page.evaluate(READ, 'ch-head');
    check('보통 얼굴: 머리줄 이름 바로 옆(오른쪽)에 ★ 하나', r && r.face !== 'icon' && r.head.star && r.head.star.vis && r.head.star.l >= r.head.name.r - 1 && r.head.star.l - r.head.name.r < 14 && Math.abs((r.head.star.t + r.head.star.b) / 2 - (r.head.name.t + r.head.name.b) / 2) < 6, r);
    check('★ 색은 은은한 노랑(#f3d36b), 테두리는 그대로', r && /243, 211, 107/.test(r.color), { color: r && r.color, border: r && r.border });
    const other = await page.evaluate(READ, 'ch-work');
    check('다른 세션은 ★ 없음', !other || other.stars === 0, other && other.stars);
    await shot(page, 'pc-02-after-normal');
    // 최대 줌아웃(틀 얼굴): 줄 왼쪽 인라인 ★
    await page.evaluate(() => { const st = window.__mt.getState(); st.setViewport({ ...st.viewport, zoom: 0.05 }); }); await sleep(400);
    await fly(page, 'ch-head', 0.12); await sleep(2200);
    r = await page.evaluate(READ, 'ch-head');
    check('최대 줌아웃 틀 얼굴: ★가 하네스 아이콘 왼쪽, 같은 줄, 이름과 같은 크기 비율', r && r.face === 'icon' && r.frame.star && r.frame.star.vis && r.frame.star.r <= r.frame.icon.l + 1 && Math.abs((r.frame.star.t + r.frame.star.b) / 2 - (r.frame.icon.t + r.frame.icon.b) / 2) < 3 && r.frame.star.h > r.frame.name.h * 0.5 && r.frame.star.h < r.frame.name.h * 1.4, r);
    check('틀 얼굴: ★는 노드 안(따로 떠 있는 이름표·핀 없음)', await page.evaluate(() => { const el = document.querySelector('.mt-node[data-name="ch-head"]'); const b = el.getBoundingClientRect(); return [...document.querySelectorAll('[data-role=channel-star]')].every((s) => { const x = s.getBoundingClientRect(); return !el.contains(s) || (x.left >= b.left && x.right <= b.right && x.top >= b.top && x.bottom <= b.bottom); }); }));
    await shot(page, 'pc-03-after-far');
    for (const z of [0.05, 0.08]) { await fly(page, 'ch-head', z); await sleep(1500); r = await page.evaluate(READ, 'ch-head'); check('배율 ' + z + '에서도 ★가 보인다', r && r.stars === 1 && (r.frame.star || r.head.star) && (r.frame.star || r.head.star).vis && (r.frame.star || r.head.star).w >= 3, r && { face: r.face, star: r.frame.star }); }
    await shot(page, 'pc-04-after-max-zoomout');
    // ⋯ 메뉴 체크 항목으로 ch-work 켜고 끄기
    await fly(page, 'ch-work', 1); await sleep(1500);
    await page.click('.mt-node[data-name="ch-work"] [data-action=node-menu]'); await sleep(500);
    const box = await page.$('.mt-node[data-name="ch-work"] [data-action=channel-toggle]');
    check('⋯ 메뉴에 "내 채널" 체크 항목(꺼짐)', !!box && !(await box.isChecked()) && /내 채널/.test(await page.$eval('.mt-node[data-name="ch-work"] [data-role=channel-check]', (e) => e.innerText)));
    await shot(page, 'pc-05-menu');
    await box.click(); await sleep(900);
    r = await page.evaluate(READ, 'ch-work');
    check('메뉴에서 켜면 판 기록과 머리줄 ★', chOf('ch-work') === true && r.head.star && r.head.star.vis, { channel: chOf('ch-work'), r });
    await page.click('.mt-node[data-name="ch-work"] [data-action=node-menu]').catch(() => {}); await sleep(300);
    if (!(await page.$('.mt-node[data-name="ch-work"] [data-action=channel-toggle]'))) { await page.click('.mt-node[data-name="ch-work"] [data-action=node-menu]'); await sleep(300); }
    await page.click('.mt-node[data-name="ch-work"] [data-action=channel-toggle]'); await sleep(900);
    r = await page.evaluate(READ, 'ch-work');
    check('메뉴에서 끄면 ★가 사라진다', chOf('ch-work') === false && r.stars === 0, { channel: chOf('ch-work'), stars: r.stars });
    await page.keyboard.press('Escape'); await page.mouse.click(5, 500); await sleep(300);
    check('페이지 오류 없음', errs.length === 0, errs);
  } finally { await closeApp(app); }
}

async function phone() {
  const pw = await import('playwright');
  const toUrl = (p) => 'file:///' + p.replace(/\\/g, '/');
  const { startTsSim } = await import(toUrl(path.join(REPO, 'backend', 'tools', 'ts-sim-proxy.mjs')));
  const sim = startTsSim({ listen: SIM, target: Number(PORT), name: L59.NAME, login: L59.LOGIN, keepOrigin: true }); sim.cfg.ip = L59.LAPTOP_A;
  await sim.ready;
  const pwDir = path.join(process.env.LOCALAPPDATA || '', 'ms-playwright');
  const chromeExe = (() => { try { return fs.readdirSync(pwDir).filter((x) => /^chromium-\d+$/.test(x)).sort().reverse().map((x) => path.join(pwDir, x, 'chrome-win64', 'chrome.exe')).find((f) => fs.existsSync(f)); } catch { return null; } })();
  const SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
  const browser = await pw.chromium.launch({ headless: true, ...(chromeExe ? { executablePath: chromeExe } : {}) });
  try {
    call('settings.set', { key: 'language', value: 'ko' });
    call('session.channel', { session: 'ch-head', on: true }); call('session.channel', { session: 'ch-other', on: false });
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, screen: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: SAFARI, locale: 'ko-KR', reducedMotion: 'reduce' });
    const pg = await ctx.newPage();
    const errs = []; pg.on('pageerror', (e) => { errs.push(e.message); log('[phone pageerror] ' + e.message); });
    await pg.goto('http://localhost:' + SIM + '/');
    await pg.waitForSelector('[data-role=pair]', { timeout: 30000 });
    await pg.fill('[data-field=pair-name]', 'iPhone').catch(() => {});
    await pg.fill('[data-field=pair-code]', call('device.code').code);
    await pg.click('[data-action=pair-submit]');
    const ready = () => pg.waitForFunction(() => window.__mt && window.__mt.api && window.__mt.api.conn.phase === 'open' && window.__mtMobile, null, { timeout: 60000 });
    await ready();
    await pg.evaluate(() => window.__mtMobile.tab('talks')); await sleep(1200);
    const cards = () => pg.$$eval('[data-role=talk-card]', (els) => els.map((e) => e.dataset.name));
    let r = await cards();
    check('휴대폰 내 대화: ★가 켜진 ch-head 칸 하나', r.join() === 'ch-head', r);
    await shot(pg, 'phone-01-talks');
    // PC(사람 API)에서 켠 것이 휴대폰에 다시 불러오지 않고 퍼진다
    call('session.channel', { session: 'ch-other', on: true }); await sleep(1800);
    r = await cards();
    check('PC에서 켬 → 휴대폰 내 대화에 바로 칸이 선다', r.length === 2 && r.includes('ch-other'), r);
    await shot(pg, 'phone-02-talks-pushed');
    call('session.channel', { session: 'ch-other', on: false }); await sleep(1800);
    r = await cards();
    check('PC에서 끔 → 휴대폰 내 대화에서 칸이 사라진다', r.join() === 'ch-head', r);
    check('휴대폰 페이지 오류 없음', errs.length === 0, errs);
    await ctx.close();
  } finally { await browser.close().catch(() => {}); sim.close && sim.close(); }
}

async function restart() {
  call('session.channel', { session: 'ch-head', on: true });
  const before = call('session.list').filter((s) => s.channel).map((s) => s.name).sort();
  log(atrium('backend', 'stop').trim().slice(0, 200)); await sleep(2000);
  log(atrium('backend', 'start').trim().slice(0, 200)); await sleep(4000);
  const after = call('session.list').filter((s) => s.channel).map((s) => s.name).sort();
  check('백엔드를 다시 켜도 내 채널이 남는다', before.join() === after.join() && after.includes('ch-head'), { before, after });
}

async function stop() {
  for (const [n] of NAMES) { try { if (call('session.list').some((s) => s.name === n)) log(atrium('kill', n, '--yes').trim()); } catch (e) { log('kill ' + n + ' ' + e.message.slice(0, 120)); } }
  try { log(atrium('backend', 'stop').trim()); } catch (e) { log('stop ' + e.message.slice(0, 200)); }
}

try {
  if (WHAT === 'setup') await setup();
  else if (WHAT === 'pc') await pc();
  else if (WHAT === 'phone') await phone();
  else if (WHAT === 'restart') await restart();
  else if (WHAT === 'stop') await stop();
} catch (e) { check('실행', false, e.stack || e.message); }
const fail = results.filter((x) => !x.ok);
fs.writeFileSync(path.join(OUT, WHAT + '-results.json'), JSON.stringify(results, null, 1));
log((fail.length ? 'FAIL ' : 'OK ') + (results.length - fail.length) + '/' + results.length);
process.exit(fail.length ? 1 : 0);
