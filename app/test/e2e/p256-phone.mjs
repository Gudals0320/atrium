// P256 창 시험: 휴대폰 사용량 알약 대표(기본 Claude, 펼침에서 고르면 바뀌고 기억, 자료가 없으면 다음).
// 판: 따로 띄운 개발용 판(atrium-dev-p256, 48006, backend/.dev)만 쓴다. 휴대폰 흉내 프록시 48066. 한 번에 브라우저 하나(메모리).
//   사용량은 usage.updated 흉내.
// 실행: sh backend/.dev/clean-env.sh node app/test/e2e/p256-phone.mjs <setup|phone|stop> [round]
// 결과는 워크트리의 experiments/p256/<round>/(저장소 밖).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const WHAT = process.argv[2] || 'setup';
const TAG = process.argv[3] || 'round-1';
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev');
const OUT = path.join(REPO, 'experiments', 'p256', TAG);
const CONVOS = path.join(REPO, 'experiments', 'p256', 'convos');
const BOARD = 'atrium-dev-p256', PORT = '48006', SIM = 48066;
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_)/.test(k)) delete process.env[k];
process.env.MT_E2E_OUT = path.relative(path.join(REPO, 'experiments'), OUT);
const L = await import('./p59-lib.mjs');
const { NAME, LOGIN, LAPTOP_A } = L;
const ENV = {
  ATRIUM_TERMINAL_SESSION: BOARD, ATRIUM_HERDR_SESSION: BOARD, ATRIUM_PORT: PORT,
  ATRIUM_DATA_DIR: path.join(DEV, 'data'), ATRIUM_APP_USERDATA: path.join(DEV, 'app'),
  ATRIUM_CLAUDE_PROJECTS: CONVOS, ATRIUM_CLAUDE_DESKTOP: 'none', ATRIUM_USAGE_PROBE: 'off', ATRIUM_TEST_PREFIX: 'p256-none-',
  ATRIUM_TAILSCALE: path.join(REPO, 'app', 'test', 'e2e', 'p49-fake-tailscale.mjs'), P49_FAKE_TS_PORT: PORT,
  ATRIUM_WEB_HOSTS: `${NAME}:${SIM},localhost:${SIM}`,
};
Object.assign(process.env, ENV);
fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(CONVOS, { recursive: true });
const { logger, sleep } = await import('./harness.mjs');
const { assertTestBoard } = await import('./p9-guard.mjs');
assertTestBoard(ENV, { root: DEV });

const pwDir = path.join(process.env.LOCALAPPDATA || '', 'ms-playwright');
const chromeExe = (() => { try { return fs.readdirSync(pwDir).filter((x) => /^chromium-\d+$/.test(x)).sort().reverse().map((x) => path.join(pwDir, x, 'chrome-win64', 'chrome.exe')).find((f) => fs.existsSync(f)); } catch { return null; } })();
const log = logger(`p256-${WHAT}-${TAG}`);
const atrium = (...a) => execFileSync(process.execPath, [path.join(REPO, 'backend', 'bin', 'atrium.mjs'), '--dev', ...a], { encoding: 'utf8', env: process.env, timeout: 120000 });
const call = (m, p = {}) => JSON.parse(atrium('--json', 'call', m, JSON.stringify(p)));
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 1600)}` : ''}`); };

const shot = (pg, name) => pg.screenshot({ path: path.join(OUT, `${name}.png`) }).then(() => log(`그림 ${name}.png`));

async function setupBoard() {
  log(atrium('backend', 'start').trim().slice(0, 300));
  await sleep(1500);
}

async function phone() {
  const pw = await import('playwright');
  const toUrl = (p) => 'file:///' + p.replace(/\\/g, '/');
  const { startTsSim } = await import(toUrl(path.join(REPO, 'backend', 'tools', 'ts-sim-proxy.mjs')));
  const sim = startTsSim({ listen: SIM, target: Number(PORT), name: NAME, login: LOGIN, keepOrigin: true }); sim.cfg.ip = LAPTOP_A;
  await sim.ready;
  const SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
  const NOWV = Date.now();
  const Wd = (id, usedPct) => ({ id, usedPct, resetsAt: NOWV + 3 * 3600e3 });
  const USAGE = { alertsOn: true, providers: {
    claude: { provider: 'claude', at: NOWV, plan: 'Max', source: 'statusline', windows: [Wd('5h', 30), Wd('week', 41)] },
    codex: { provider: 'codex', at: NOWV, plan: 'Pro', source: 'session', windows: [Wd('5h', 92), Wd('week', 50)] },
    agy: { provider: 'agy', at: NOWV, source: 'statusline', windows: [Wd('gemini-5h', 12), Wd('gemini-weekly', 20)] },
  } };
  const pill = () => { const b = document.querySelector('.mt-mp-head [data-role=usage]'); const p = b && b.querySelector('[data-role=usage-rep-part]'); return b ? { text: b.innerText.replace(/\s+/g, ' ').trim(), provider: p && p.dataset.provider, pct: p && Number(p.dataset.pct), picked: p && p.dataset.picked, level: b.dataset.level, saved: localStorage.getItem('atrium.usage.rep') } : null; };
  try {
    const browser = await pw.chromium.launch({ headless: true, ...(chromeExe ? { executablePath: chromeExe } : {}) });
    try {
      for (const lang of ['ko', 'en']) {
        call('settings.set', { key: 'language', value: lang });
        const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, screen: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, userAgent: SAFARI, locale: lang === 'ko' ? 'ko-KR' : 'en-US', reducedMotion: 'reduce' });
        const pg = await ctx.newPage();
        const errs = [];
        globalThis.__p256pg = pg;
        pg.on('pageerror', (e) => { errs.push(e.message); log(`[phone pageerror] ${e.message}`); });
        await pg.goto(`http://localhost:${SIM}/`);
        await pg.waitForSelector('[data-role=pair]', { timeout: 30000 });
        await pg.fill('[data-field=pair-code]', call('device.code').code);
        await pg.click('[data-action=pair-submit]');
        const loaded = () => pg.waitForFunction(() => window.__mt && window.__mt.api && window.__mtMobile && window.__mt.api.conn.phase === 'open', null, { timeout: 60000 });
        await loaded();
        await pg.evaluate(() => { localStorage.removeItem('atrium.usage.rep'); });
        await pg.reload(); await loaded(); await sleep(1500);
        await pg.waitForFunction(() => !/보드를 준비|Connecting to the backend/.test(document.body.innerText), null, { timeout: 20000 }).catch(() => {}); await sleep(800);
        await pg.evaluate(() => window.__mt.api.emit('usage.updated', null));
        await pg.evaluate((u) => window.__mt.api.emit('usage.updated', u), USAGE); await sleep(400);
        // 사용량 대표: 기본 Claude(가장 높은 Codex 92가 아니라)
        let p = await pg.evaluate(pill);
        check(`[${lang}] 사용량 알약 기본 대표는 Claude(41%), 점·테두리 색은 가장 높은 값`, p && p.provider === 'claude' && p.pct === 41 && p.picked === '1' && p.level === 'high' && p.saved === null, p);
        await pg.tap('.mt-mp-head [data-role=usage]'); await sleep(400);
        let d = await pg.evaluate(() => [...document.querySelectorAll('[data-role=usage-list] [data-role=usage-provider]')].map((e) => ({ k: e.dataset.provider, rep: e.dataset.rep || null, role: e.getAttribute('role'), pressed: e.getAttribute('aria-pressed') })));
        const hint = await pg.evaluate(() => (document.querySelector('[data-role=usage-pick-hint]') || {}).innerText || null);
        check(`[${lang}] 펼침: 구독 셋을 누를 수 있고 Claude에 대표 표시, 고르기 안내`, d.length === 3 && d.every((x) => x.role === 'button') && d.filter((x) => x.rep).map((x) => x.k).join() === 'claude' && !!hint, { d, hint });
        await shot(pg, `usage-open-${lang}`);
        await pg.tap('[data-role=usage-list] [data-role=usage-provider][data-provider=codex]'); await sleep(400);
        p = await pg.evaluate(pill);
        d = await pg.evaluate(() => [...document.querySelectorAll('[data-role=usage-list] [data-role=usage-provider]')].filter((e) => e.dataset.rep).map((e) => e.dataset.provider));
        check(`[${lang}] Codex를 누르면 대표가 Codex(92%), 기기에 기억`, p.provider === 'codex' && p.pct === 92 && p.picked === '1' && p.saved === 'codex' && d.join() === 'codex', { p, d });
        await shot(pg, `usage-picked-${lang}`);
        // 기억: 다시 열어도 Codex
        await pg.reload(); await loaded(); await sleep(1000);
        await pg.evaluate((u) => window.__mt.api.emit('usage.updated', u), USAGE); await sleep(400);
        p = await pg.evaluate(pill);
        check(`[${lang}] 다시 열어도 대표는 Codex`, p.provider === 'codex' && p.pct === 92, p);
        // 자료 없음 → 다음(Codex 다음은 AGY)
        await pg.evaluate((u) => window.__mt.api.emit('usage.updated', { ...u, providers: { ...u.providers, codex: null } }), USAGE); await sleep(400);
        p = await pg.evaluate(pill);
        check(`[${lang}] 대표(Codex) 자료가 없으면 다음 구독(AGY 가장 높은 창 20%), 고른 것은 그대로 기억`, p.provider === 'agy' && p.pct === 20 && p.picked === '0' && p.saved === 'codex', p);
        await shot(pg, `usage-fallback-${lang}`);
        check(`[${lang}] 페이지 오류 없음`, errs.length === 0, errs);
        await ctx.close();
      }
    } finally { await browser.close(); }
  } finally { sim.close && sim.close(); }
}

async function stopBoard() {
  try { log(atrium('terminal', 'stop', '--yes').slice(0, 200)); } catch (e) { log(`terminal stop ${e.message.slice(0, 120)}`); }
  try { log(atrium('backend', 'stop').slice(0, 200)); } catch (e) { log(`backend stop ${e.message.slice(0, 120)}`); }
}

try {
  if (WHAT === 'setup') await setupBoard();
  else if (WHAT === 'phone') await phone();
  else if (WHAT === 'stop') await stopBoard();
} catch (e) {
  if (globalThis.__p256pg) await globalThis.__p256pg.screenshot({ path: path.join(OUT, 'error.png') }).catch(() => {});
  check('시험이 끝까지 돌았다', false, e.stack || e.message);
} finally {
  fs.writeFileSync(path.join(OUT, `p256-${WHAT}.json`), JSON.stringify({ results }, null, 2));
  const bad = results.filter((r) => !r.ok);
  log(`결과 ${results.length - bad.length}/${results.length} 통과${bad.length ? ` 실패: ${bad.map((b) => b.name).join(', ')}` : ''}`);
  process.exit(bad.length ? 1 : 0);
}
