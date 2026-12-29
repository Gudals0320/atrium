// P414 창 시험: Claude 요금제·Fable 주간과 휴대폰 위쪽 줄 사용량 알약. 따로 띄운 개발용 판(atrium-dev-p414, 48106)만 쓴다. 휴대폰 흉내 프록시 48206.
// 판의 진짜 탐침(claude auth status --json, claude -p /usage, codex app-server)이 값을 채운다(모델 턴 없음, 비용 0). 세션은 띄우지 않는다.
// 실행: node app/test/e2e/p414-usage.mjs <setup|pc|phone|stop> [round]
//   pc: 위 알약(5h·주간만, Fable 없음)과 펼침(요금제, 주간 (Fable)) ko·en. phone: 390×844에서 머리줄 알약이 보이고(불변식), 펼침에 요금제·Fable ko·en
// 결과는 experiments/p414/<round>/(저장소 밖)
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { labDir } from './lib/lab.mjs';

const WHAT = process.argv[2] || 'setup';
const TAG = process.argv[3] || 'round-1';
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev');
const OUT = path.join(REPO, 'experiments', 'p414', TAG);
const CONVOS = labDir('mtask-p414-projects');
const F = labDir('mtask-p414-a');
const BOARD = 'atrium-dev-p414', PORT = '48106', SIM = 48206, DEBUG = 9587;
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_|MT_HERDR)/.test(k)) delete process.env[k];
for (const k of Object.keys(process.env)) if (/^(CLAUDECODE|CLAUDE_CODE_|CLAUDE_EFFORT|CLAUDE_PID|CLAUDE_AGENT_SDK|ELECTRON_RUN_AS_NODE)/.test(k)) delete process.env[k];
process.env.MT_E2E_OUT = path.relative(path.join(REPO, 'experiments'), OUT);
const L = await import('./p59-lib.mjs');
const { NAME, LOGIN, LAPTOP_A } = L;
const ENV = {
  ATRIUM_TERMINAL_SESSION: BOARD, ATRIUM_HERDR_SESSION: BOARD, ATRIUM_PORT: PORT,
  ATRIUM_DATA_DIR: path.join(DEV, 'data'), ATRIUM_APP_USERDATA: path.join(DEV, 'app'),
  ATRIUM_CLAUDE_PROJECTS: CONVOS, ATRIUM_CLAUDE_DESKTOP: 'none', ATRIUM_TEST_PREFIX: 'p414-none-',
  ATRIUM_TAILSCALE: path.join(REPO, 'app', 'test', 'e2e', 'p49-fake-tailscale.mjs'), P49_FAKE_TS_PORT: PORT,
  ATRIUM_WEB_HOSTS: NAME + ':' + SIM + ',localhost:' + SIM,
};
Object.assign(process.env, ENV);
fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(CONVOS, { recursive: true });
const { logger, sleep, until, launch, closeApp } = await import('./harness.mjs');
const { assertTestBoard } = await import('./p9-guard.mjs');
assertTestBoard(ENV, { root: DEV });

const pwDir = path.join(process.env.LOCALAPPDATA || '', 'ms-playwright');
const chromeExe = (() => { try { return fs.readdirSync(pwDir).filter((x) => /^chromium-\d+$/.test(x)).sort().reverse().map((x) => path.join(pwDir, x, 'chrome-win64', 'chrome.exe')).find((f) => fs.existsSync(f)); } catch { return null; } })();
const log = logger('p414-' + WHAT + '-' + TAG);
const atrium = (...a) => execFileSync(process.execPath, [path.join(REPO, 'backend', 'bin', 'atrium.mjs'), '--dev', ...a], { encoding: 'utf8', env: process.env, timeout: 120000 });
const call = (m, p = {}) => JSON.parse(atrium('--json', 'call', m, JSON.stringify(p)));
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); log((ok ? 'PASS ' : 'FAIL ') + name + (detail !== '' ? ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 1600)) : '')); };
const SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const claudeOf = () => call('usage.get').providers.claude;
const hasFable = (c) => !!(c && c.windows.some((w) => /^week:/.test(w.id)));

async function setupBoard() {
  log(atrium('backend', 'start').trim().slice(0, 300));
  await sleep(1500);
  fs.mkdirSync(F, { recursive: true }); fs.writeFileSync(path.join(F, 'README.md'), '# mtask-p414-a\n');
  call('workspace.open', { path: F, select: true });
  call('settings.set', { key: 'language', value: 'ko' });
  // 판이 뜰 때: 요금제(claude auth status)와 /usage(물은 적 없음)를 저절로 묻는다
  const t0 = Date.now();
  await until(() => { const c = claudeOf(); return c && c.plan && hasFable(c); }, 120000, 2000).catch(() => log('요금제·Fable 기다림 넘김'));
  const c = claudeOf();
  check('판이 뜨면 Claude 요금제와 Fable 주간이 저절로 생긴다(' + Math.round((Date.now() - t0) / 1000) + '초)', c && c.plan && hasFable(c), c && { plan: c.plan, source: c.source, windows: c.windows.map((w) => [w.id, w.usedPct]) });
  const text = atrium('usage');
  fs.writeFileSync(path.join(OUT, 'atrium-usage.txt'), text);
  log('atrium usage\n' + text);
  check('atrium usage: Claude(요금제)와 주간(Fable)', /Claude\([^)]+\):/.test(text) && /주간\(Fable\)/.test(text));
}

async function pc() {
  const { app, page } = await launch({ log, args: ['--remote-debugging-port=' + DEBUG] });
  const dropClip = async () => { const box = await page.locator('[data-role=usage-list]').boundingBox(); const tr = await page.locator('[data-role=top-right]').boundingBox(); return { x: Math.min(box.x, tr.x) - 10, y: tr.y - 10, width: Math.max(box.x + box.width, tr.x + tr.width) - Math.min(box.x, tr.x) + 20, height: box.y + box.height - tr.y + 20 }; };
  try {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 1600, height: 1000 }).catch(() => {});
    await page.waitForFunction(() => !document.querySelector('[data-role=splash]'), null, { timeout: 30000 }).catch(() => log('splash 남음'));
    for (const lang of ['ko', 'en']) {
      call('settings.set', { key: 'language', value: lang });
      await page.waitForFunction((l) => document.documentElement.lang === l, lang, { timeout: 10000 }).catch(() => {});
      await page.waitForSelector('[data-role=usage] [data-provider=claude]', { timeout: 30000 });
      await sleep(600);
      const pillWins = await page.evaluate(() => [...document.querySelectorAll('[data-role=usage] [data-provider=claude] [data-window]')].map((x) => x.dataset.window));
      check('[' + lang + '] 알약은 지금처럼(Claude 5h·주간만, Fable 없음)', pillWins.length > 0 && pillWins.every((w) => !/^week:/.test(w)), pillWins);
      await page.screenshot({ path: path.join(OUT, 'pc-pill-' + lang + '.png'), clip: await (async () => { const b = await page.locator('[data-role=top-right]').boundingBox(); return { x: b.x - 10, y: b.y - 8, width: b.width + 20, height: b.height + 16 }; })() });
      await page.click('[data-role=usage]');
      await page.waitForSelector('[data-role=usage-list]');
      await page.waitForFunction(() => !document.querySelector('[data-role=usage-probing]'), null, { timeout: 120000 }).catch(() => log('묻는 중이 끝나지 않음'));
      await sleep(500);
      const blk = await page.evaluate(() => { const p = document.querySelector('[data-role=usage-provider][data-provider=claude]'); return p ? { plan: (p.querySelector('.mt-usage-plan') || {}).innerText || null, wins: [...p.querySelectorAll('[data-role=usage-window]')].map((w) => [w.dataset.window, w.querySelector('.mt-usage-wname').innerText]) } : null; });
      check('[' + lang + '] 펼침: Claude 요금제와 주간 (Fable)', blk && blk.plan && blk.wins.some((w) => w[0].startsWith('week:')), blk);
      await page.screenshot({ path: path.join(OUT, 'pc-dropdown-' + lang + '.png'), clip: await dropClip() });
      await page.keyboard.press('Escape');
      await sleep(300);
    }
  } catch (e) { check('pc 예외 없이 끝', false, e.stack); } finally { call('settings.set', { key: 'language', value: 'ko' }); await closeApp(app); }
}

async function pair(pg) {
  await pg.goto('http://localhost:' + SIM + '/');
  await pg.waitForSelector('[data-role=pair]', { timeout: 30000 });
  await pg.fill('[data-field=pair-code]', call('device.code').code);
  await pg.click('[data-action=pair-submit]');
  await pg.waitForFunction(() => window.__mt && window.__mt.api && window.__mt.api.conn.phase === 'open', null, { timeout: 60000 });
  await sleep(1500);
}
const toUrl = (p) => 'file:///' + p.replace(/\\/g, '/');
async function phone() {
  const pw = await import('playwright');
  const { startTsSim } = await import(toUrl(path.join(REPO, 'backend', 'tools', 'ts-sim-proxy.mjs')));
  const sim = startTsSim({ listen: SIM, target: Number(PORT), name: NAME, login: LOGIN, keepOrigin: true }); sim.cfg.ip = LAPTOP_A;
  await sim.ready;
  const browser = await pw.chromium.launch({ headless: true, ...(chromeExe ? { executablePath: chromeExe } : {}) });
  try {
    for (const lang of ['ko', 'en']) {
      call('settings.set', { key: 'language', value: lang });
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, screen: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: SAFARI, locale: lang === 'ko' ? 'ko-KR' : 'en-US', reducedMotion: 'reduce' });
      const p0 = await ctx.newPage(); await pair(p0); await p0.close();
      const pg = await ctx.newPage();
      const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
      await pg.addInitScript(() => { try { localStorage.setItem('mt.mobileTab', 'home'); } catch {} });
      await pg.goto('http://localhost:' + SIM + '/');
      await pg.waitForSelector('[data-role=mp-ready]', { state: 'attached', timeout: 60000 });
      await pg.waitForFunction((l) => document.documentElement.lang === l, lang, { timeout: 10000 }).catch(() => {});
      await sleep(1200);
      // 불변식: 값이 있으면 위쪽 줄에 알약이 보인다(화면 안, 크기 있음)
      const pill = await pg.evaluate(() => { const el = document.querySelector('.mt-mp-head [data-role=usage]'); if (!el) return null; const r = el.getBoundingClientRect(); const part = el.querySelector('[data-role=usage-rep-part]'); return { x: r.x, y: r.y, w: r.width, h: r.height, vw: window.innerWidth, provider: part && part.dataset.provider, pct: part && part.dataset.pct, visible: getComputedStyle(el).visibility !== 'hidden' && getComputedStyle(el).display !== 'none' }; });
      check('[' + lang + '] 휴대폰 390×844: 머리줄에 사용량 알약이 보인다(화면 안)', pill && pill.visible && pill.w > 20 && pill.h > 10 && pill.x >= 0 && pill.x + pill.w <= pill.vw && pill.provider, pill);
      const head = await pg.evaluate(() => { const h = document.querySelector('.mt-mp-head'); const r = h.getBoundingClientRect(); return { h: r.height, kids: [...h.children].map((c) => { const b = c.getBoundingClientRect(); return [c.className.split(' ')[0] || c.tagName, Math.round(b.x), Math.round(b.width)]; }) }; });
      // 머리줄은 한 줄(높이는 전과 같은 65px 이하), 칸이 화면 밖으로 넘치지 않고 알림·새 세션 단추는 40px 그대로(눌려 줄지 않음)
      check('[' + lang + '] 머리줄이 한 줄 그대로, 단추가 눌리지 않는다', head.h <= 65 && head.kids.every((k) => k[1] + k[2] <= 390 + 1) && head.kids.filter((k) => /mt-mp-ib|mt-ph-icon/.test(k[0])).every((k) => k[2] >= 40), head);
      await pg.screenshot({ path: path.join(OUT, 'phone-head-' + lang + '.png'), clip: { x: 0, y: 0, width: 390, height: 140 } });
      await pg.tap('.mt-mp-head [data-role=usage]');
      await pg.waitForSelector('[data-role=usage-list]', { timeout: 10000 });
      await pg.waitForFunction(() => !document.querySelector('[data-role=usage-probing]'), null, { timeout: 120000 }).catch(() => log('묻는 중이 끝나지 않음'));
      await sleep(600);
      const blk = await pg.evaluate(() => { const p = document.querySelector('[data-role=usage-provider][data-provider=claude]'); const l = document.querySelector('[data-role=usage-list]').getBoundingClientRect(); return { list: { x: l.x, w: l.width, y: l.y, h: l.height }, plan: p && (p.querySelector('.mt-usage-plan') || {}).innerText || null, wins: p ? [...p.querySelectorAll('[data-role=usage-window]')].map((w) => [w.dataset.window, w.querySelector('.mt-usage-wname').innerText]) : [] }; });
      check('[' + lang + '] 휴대폰 펼침: 요금제와 주간 (Fable), 화면 안', blk.plan && blk.wins.some((w) => w[0].startsWith('week:')) && blk.list.x >= 0 && blk.list.x + blk.list.w <= 390, blk);
      await pg.screenshot({ path: path.join(OUT, 'phone-expand-' + lang + '.png') });
      const failed = await pg.evaluate(() => (window.__mtMobile && window.__mtMobile.state().fails || []).filter((f) => /usage/.test(f.method)));
      check('[' + lang + '] 펼칠 때 usage.refresh가 휴대폰에서도 실패하지 않는다', failed.length === 0, failed);
      check('[' + lang + '] 페이지 오류 없음', errs.length === 0, errs.slice(0, 3));
      await ctx.close();
    }
  } finally { await browser.close(); sim.close && sim.close(); call('settings.set', { key: 'language', value: 'ko' }); }
}

async function stopBoard() {
  try { log(atrium('terminal', 'stop', '--yes').trim().slice(0, 200)); } catch (e) { log('terminal stop ' + e.message.slice(0, 160)); }
  try { log(atrium('backend', 'stop').trim().slice(0, 200)); } catch (e) { log('backend stop ' + e.message.slice(0, 160)); }
}

if (WHAT === 'setup') await setupBoard();
else if (WHAT === 'pc') await pc();
else if (WHAT === 'phone') await phone();
else if (WHAT === 'stop') await stopBoard();
const fail = results.filter((r) => !r.ok);
fs.writeFileSync(path.join(OUT, WHAT + '-results.json'), JSON.stringify(results, null, 1));
log('결과 ' + (results.length - fail.length) + '/' + results.length);
process.exit(fail.length ? 1 : 0);
