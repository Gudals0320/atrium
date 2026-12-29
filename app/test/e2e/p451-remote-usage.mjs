// P451 창 시험: 사용량 알약은 이 PC 값만, 펼침 아래 "원격" 묶음(기계마다 한 칸, 값 없음·끊김), 스위치 끄면 묶음 없음, 설정 창 ko "원격", 휴대폰 펼침.
// 판: 터미널 세션 atrium-dev-p451, 포트 48161, 이 워크트리의 backend/.dev(data, app). 창은 미리 CDP 9631로 띄워 둔다(이 시험이 붙는다).
// 미리 할 것(손으로, 기록 참고): 스위치 remoteMachines 켜기, 기계 둘 등록(box-1 = 닿는 ssh 기계, box-2 = 닿지 않는 대상), 이 PC AGY 세션과 box-1 AGY 세션에서 한 턴씩.
//   휴대폰(phone)은 백엔드를 가짜 Tailscale(ATRIUM_TAILSCALE=p49-fake-tailscale.mjs, P49_FAKE_TS_PORT=48161, ATRIUM_WEB_HOSTS)로 띄워야 한다.
// 실행(워크트리 루트): node app/test/e2e/p451-remote-usage.mjs <pc|phone>. 결과는 experiments/p451/(git 밖)
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { labDir } from './lib/lab.mjs';

const WHAT = process.argv[2] || 'pc';
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev');
const OUT = path.join(REPO, 'experiments', 'p451');
const BOARD = 'atrium-dev-p451', PORT = '48161', CDP = 9631, SIM = 48261;
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_|MT_HERDR)/.test(k)) delete process.env[k];
for (const k of Object.keys(process.env)) if (/^(CLAUDECODE|CLAUDE_CODE_|CLAUDE_EFFORT|CLAUDE_PID|CLAUDE_AGENT_SDK|ELECTRON_RUN_AS_NODE)/.test(k)) delete process.env[k];
const ENV = {
  ATRIUM_TERMINAL_SESSION: BOARD, ATRIUM_HERDR_SESSION: BOARD, ATRIUM_PORT: PORT,
  ATRIUM_DATA_DIR: path.join(DEV, 'data'), ATRIUM_APP_USERDATA: path.join(DEV, 'app'),
  ATRIUM_CLAUDE_PROJECTS: labDir('mtask-p451-projects'), ATRIUM_CLAUDE_DESKTOP: 'none',
};
Object.assign(process.env, ENV);
fs.mkdirSync(OUT, { recursive: true });
const { assertTestBoard } = await import('./p9-guard.mjs');
assertTestBoard(ENV, { root: DEV });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const logFile = path.join(OUT, 'p451-' + WHAT + '.txt');
const log = (...a) => { const s = new Date().toISOString().slice(11, 23) + ' ' + a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '); console.log(s); fs.appendFileSync(logFile, s + '\n'); };
const atrium = (...a) => execFileSync(process.execPath, [path.join(REPO, 'backend', 'bin', 'atrium.mjs'), '--dev', ...a], { encoding: 'utf8', env: process.env, timeout: 120000 });
const call = (m, p = {}) => JSON.parse(atrium('--json', 'call', m, JSON.stringify(p)));
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok }); log((ok ? 'PASS ' : 'FAIL ') + name + (detail !== '' ? ' — ' + JSON.stringify(detail).slice(0, 1200) : '')); };
const pctOf = (e, id) => { const w = e && e.windows.find((x) => x.id === id); return w ? Math.round(w.usedPct) : null; };

async function pcPage() {
  const pw = await import('playwright');
  const browser = await pw.chromium.connectOverCDP('http://127.0.0.1:' + CDP);
  const page = browser.contexts().flatMap((c) => c.pages()).find((p) => !p.url().startsWith('devtools'));
  await page.waitForFunction(() => window.__mt && window.__mt.getState().boardLoaded, null, { timeout: 60000 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1600, height: 1000 }).catch(() => {});
  return { browser, page };
}
const clipOf = async (page, sel, pad = 8) => { const b = await page.locator(sel).first().boundingBox(); return { x: Math.max(0, b.x - pad), y: Math.max(0, b.y - pad), width: b.width + pad * 2, height: b.height + pad * 2 }; };
const dropClip = async (page) => { const box = await page.locator('[data-role=usage-list]').boundingBox(); const tr = await page.locator('[data-role=usage]').first().boundingBox(); const x = Math.min(box.x, tr.x) - 10; return { x, y: tr.y - 10, width: Math.max(box.x + box.width, tr.x + tr.width) - x + 10, height: box.y + box.height - tr.y + 20 }; };

async function pc() {
  const { browser, page } = await pcPage();
  try {
    const v = call('usage.get');
    const local = v.providers.agy, box1 = (v.remote || []).find((m) => m.name === 'box-1');
    log('이 PC AGY', local && local.windows.map((w) => [w.id, w.usedPct]), '원격 box-1', box1 && box1.providers.agy && box1.providers.agy.windows.map((w) => [w.id, w.usedPct]));
    check('판 값: 원격 box-1 값과 이 PC AGY 값이 따로 있다', local && box1 && box1.providers.agy && local.at !== box1.providers.agy.at);
    for (const lang of ['ko', 'en']) {
      call('settings.set', { key: 'language', value: lang });
      await page.waitForFunction((l) => document.documentElement.lang === l, lang, { timeout: 10000 }).catch(() => {});
      await page.waitForSelector('[data-role=usage] [data-provider=agy]', { timeout: 30000 });
      await sleep(600);
      const pill = await page.evaluate(() => [...document.querySelectorAll('[data-role=usage] [data-provider=agy] [data-window]')].map((x) => [x.dataset.window, Number(x.dataset.pct)]));
      check('[' + lang + '] 알약 AGY는 이 PC 값(Gemini 5시간·주간만)', JSON.stringify(pill) === JSON.stringify([['gemini-5h', pctOf(local, 'gemini-5h')], ['gemini-weekly', pctOf(local, 'gemini-weekly')]]), pill);
      await page.screenshot({ path: path.join(OUT, 'pc-pill-' + lang + '.png'), clip: await clipOf(page, '[data-role=usage]') });
      await page.click('[data-role=usage]');
      await page.waitForSelector('[data-role=usage-remote]', { timeout: 15000 });
      await sleep(500);
      const rows = await page.evaluate(() => [...document.querySelectorAll('[data-role=usage-remote-machine]')].map((r) => ({ m: r.dataset.machine, down: r.dataset.down, empty: r.dataset.empty, wins: [...r.querySelectorAll('[data-role=usage-window]')].map((w) => [w.dataset.window, Number(w.dataset.pct)]), text: r.innerText.replace(/\s+/g, ' ') })));
      log('원격 묶음', rows);
      const r1 = rows.find((r) => r.m === 'box-1'), r2 = rows.find((r) => r.m === 'box-2');
      check('[' + lang + '] 펼침 원격 묶음: box-1 값(5시간·주간만)', r1 && r1.empty === '0' && JSON.stringify(r1.wins) === JSON.stringify([['gemini-5h', pctOf(box1.providers.agy, 'gemini-5h')], ['gemini-weekly', pctOf(box1.providers.agy, 'gemini-weekly')]]), r1);
      check('[' + lang + '] 펼침 원격 묶음: box-2 값 없음·끊김', r2 && r2.empty === '1' && r2.down === '1', r2);
      const agyBlock = await page.evaluate(() => [...document.querySelectorAll('[data-role=usage-provider][data-provider=agy] [data-role=usage-window]')].map((w) => [w.dataset.window, Number(w.dataset.pct)]));
      check('[' + lang + '] 펼침의 이 PC AGY 칸은 이 PC 값', JSON.stringify(agyBlock) === JSON.stringify([['gemini-5h', pctOf(local, 'gemini-5h')], ['gemini-weekly', pctOf(local, 'gemini-weekly')]]), agyBlock);
      await page.screenshot({ path: path.join(OUT, 'pc-dropdown-' + lang + '.png'), clip: await dropClip(page) });
      await page.keyboard.press('Escape'); await sleep(300);
    }
    // 설정 창 ko: 쪽 이름 "원격", 개발자 쪽 스위치 이름
    call('settings.set', { key: 'language', value: 'ko' }); await sleep(800);
    if (!(await page.$('[data-role="settings"]'))) await page.click('[data-action="settings-open"]');
    await page.waitForSelector('[data-role="settings-tabs"]', { timeout: 10000 });
    const tabs = await page.$$eval('[data-role="settings-tabs"] [data-tab]', (els) => els.map((e) => [e.dataset.tab, e.innerText.trim()]));
    log('설정 탭', tabs);
    check('설정 창 ko: 쪽 이름 "원격"', tabs.some(([k, txt]) => k === 'machines' && txt === '원격'), tabs.find(([k]) => k === 'machines'));
    await page.click('[data-role="settings-tabs"] [data-tab="machines"]'); await sleep(800);
    await page.screenshot({ path: path.join(OUT, 'settings-machines-ko.png'), clip: await clipOf(page, '[data-role="settings"]', 0) });
    for (const [k] of tabs) {
      await page.click('[data-role="settings-tabs"] [data-tab="' + k + '"]'); await sleep(300);
      const row = await page.$('[data-role=remote-machines-setting]');
      if (!row) continue;
      await row.scrollIntoViewIfNeeded(); await sleep(300);
      const txt = (await row.innerText()).replace(/\s+/g, ' ');
      check('설정 창 ko: 개발자 스위치 이름 "원격"', /^원격 /.test(txt) && !txt.includes('원격 기계'), txt);
      await page.screenshot({ path: path.join(OUT, 'settings-switch-ko.png'), clip: await clipOf(page, '[data-role="settings"]', 0) });
      break;
    }
    await page.click('[data-action="settings-close"]').catch(() => {}); await sleep(400);
    // 스위치 끔: 원격 묶음과 usage.get remote 칸이 없다(알약은 그대로)
    call('settings.set', { key: 'remoteMachines', value: false }); await sleep(1500);
    const off = call('usage.get');
    check('스위치 끔: usage.get에 remote 칸 없음', !('remote' in off), Object.keys(off));
    await page.click('[data-role=usage]'); await page.waitForSelector('[data-role=usage-list]'); await sleep(500);
    check('스위치 끔: 펼침에 원격 묶음 없음', !(await page.$('[data-role=usage-remote]')));
    await page.screenshot({ path: path.join(OUT, 'pc-dropdown-off-ko.png'), clip: await dropClip(page) });
    await page.keyboard.press('Escape');
    call('settings.set', { key: 'remoteMachines', value: true });
  } catch (e) { check('pc 예외 없이 끝', false, e.stack); } finally { await browser.close().catch(() => {}); }
}

const SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const toUrl = (p) => 'file:///' + p.replace(/\\/g, '/');
async function phone() {
  const L = await import('./p59-lib.mjs');
  const pw = await import('playwright');
  const { startTsSim } = await import(toUrl(path.join(REPO, 'backend', 'tools', 'ts-sim-proxy.mjs')));
  const sim = startTsSim({ listen: SIM, target: Number(PORT), name: L.NAME, login: L.LOGIN, keepOrigin: true }); sim.cfg.ip = L.LAPTOP_A;
  await sim.ready;
  const pwDir = path.join(process.env.LOCALAPPDATA || '', 'ms-playwright');
  const chromeExe = (() => { try { return fs.readdirSync(pwDir).filter((x) => /^chromium-\d+$/.test(x)).sort().reverse().map((x) => path.join(pwDir, x, 'chrome-win64', 'chrome.exe')).find((f) => fs.existsSync(f)); } catch { return null; } })();
  const browser = await pw.chromium.launch({ headless: true, ...(chromeExe ? { executablePath: chromeExe } : {}) });
  try {
    const lang = 'ko';
    call('settings.set', { key: 'language', value: lang });
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, screen: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: SAFARI, locale: 'ko-KR', reducedMotion: 'reduce' });
    const p0 = await ctx.newPage();
    await p0.goto('http://localhost:' + SIM + '/');
    await p0.waitForSelector('[data-role=pair]', { timeout: 30000 });
    await p0.fill('[data-field=pair-code]', call('device.code').code);
    await p0.click('[data-action=pair-submit]');
    await p0.waitForFunction(() => window.__mt && window.__mt.api && window.__mt.api.conn.phase === 'open', null, { timeout: 60000 });
    await sleep(1500); await p0.close();
    const pg = await ctx.newPage();
    await pg.addInitScript(() => { try { localStorage.setItem('mt.mobileTab', 'home'); } catch {} });
    await pg.goto('http://localhost:' + SIM + '/');
    await pg.waitForSelector('[data-role=mp-ready]', { state: 'attached', timeout: 60000 });
    await pg.waitForSelector('[data-role=usage]', { timeout: 30000 }); await sleep(800);
    const v = call('usage.get');
    const rep = await pg.evaluate(() => { const x = document.querySelector('[data-role=usage-rep-part]'); return x ? { p: x.dataset.provider, pct: Number(x.dataset.pct) } : null; });
    log('휴대폰 알약 대표', rep);
    if (rep && rep.p === 'agy') check('휴대폰 알약(AGY 대표)은 이 PC 값', rep.pct === Math.max(pctOf(v.providers.agy, 'gemini-5h'), pctOf(v.providers.agy, 'gemini-weekly')), rep);
    await pg.screenshot({ path: path.join(OUT, 'phone-head-ko.png'), clip: { x: 0, y: 0, width: 390, height: 140 } });
    await pg.click('[data-role=usage]');
    await pg.waitForSelector('[data-role=usage-remote]', { timeout: 15000 }); await sleep(500);
    const rows = await pg.evaluate(() => [...document.querySelectorAll('[data-role=usage-remote-machine]')].map((r) => [r.dataset.machine, r.dataset.empty, r.dataset.down]));
    check('휴대폰 펼침: 원격 묶음(box-1 값, box-2 값 없음·끊김)', JSON.stringify(rows) === JSON.stringify([['box-1', '0', '0'], ['box-2', '1', '1']]), rows);
    await pg.locator('[data-role=usage-remote]').scrollIntoViewIfNeeded(); await sleep(300);
    await pg.screenshot({ path: path.join(OUT, 'phone-expand-ko.png') });
    // 대표를 AGY로 고르면 휴대폰 알약은 이 PC AGY 값(원격 값이 아님)
    await pg.click('[data-role=usage-provider][data-provider=agy]'); await sleep(400);
    const agyRep = await pg.evaluate(() => { const x = document.querySelector('[data-role=usage-rep-part]'); return x ? { p: x.dataset.provider, pct: Number(x.dataset.pct) } : null; });
    check('휴대폰 알약(AGY 대표)은 이 PC 값', agyRep && agyRep.p === 'agy' && agyRep.pct === Math.max(pctOf(v.providers.agy, 'gemini-5h'), pctOf(v.providers.agy, 'gemini-weekly')), agyRep);
    await pg.keyboard.press('Escape').catch(() => {}); await sleep(300);
    await pg.screenshot({ path: path.join(OUT, 'phone-head-agy-ko.png'), clip: { x: 0, y: 0, width: 390, height: 140 } });
    await ctx.close();
  } catch (e) { check('phone 예외 없이 끝', false, e.stack); } finally { await browser.close().catch(() => {}); try { sim.close && sim.close(); } catch {} }
}

if (WHAT === 'pc') await pc();
else if (WHAT === 'phone') await phone();
else throw new Error('pc|phone');
const bad = results.filter((r) => !r.ok);
log('끝: ' + (results.length - bad.length) + '/' + results.length);
process.exit(bad.length ? 1 : 0);
