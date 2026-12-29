// P280 창 시험: 휴대폰 입력 칸의 짧은 고정 안내 글.
// 판: 따로 띄운 개발용 판(atrium-dev-p280, 48030, backend/.dev)만 쓴다. 휴대폰 흉내 프록시 48031. 한 번에 브라우저 하나(메모리).
//   셸 하나를 띄우고 페이지 안에서만 일하는 Claude Code로 흉내 낸다(phone.row).
// 실행: sh backend/.dev/clean-env.sh node app/test/e2e/p280-phone.mjs <setup|phone|stop> [round]
// 결과는 워크트리의 experiments/p280/<round>/(저장소 밖).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { labDir } from './lib/lab.mjs';

const WHAT = process.argv[2] || 'setup';
const TAG = process.argv[3] || 'round-1';
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev');
const OUT = path.join(REPO, 'experiments', 'p280', TAG);
const CONVOS = labDir('mtask-p280-projects');
const F = labDir('mtask-p280-a');
const BOARD = `atrium-dev-${process.env.P280_BOARD || 'p280'}`, PORT = process.env.P280_PORT || '48030', SIM = Number(process.env.P280_SIM || 48031);
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_|MT_HERDR)/.test(k)) delete process.env[k];
for (const k of Object.keys(process.env)) if (/^(CLAUDECODE|CLAUDE_CODE_|CLAUDE_EFFORT|CLAUDE_PID|CLAUDE_AGENT_SDK|ELECTRON_RUN_AS_NODE)/.test(k)) delete process.env[k];
process.env.MT_E2E_OUT = path.relative(path.join(REPO, 'experiments'), OUT);
const L = await import('./p59-lib.mjs');
const { NAME, LOGIN, LAPTOP_A } = L;
const ENV = {
  ATRIUM_TERMINAL_SESSION: BOARD, ATRIUM_HERDR_SESSION: BOARD, ATRIUM_PORT: PORT,
  ATRIUM_DATA_DIR: path.join(DEV, 'data'), ATRIUM_APP_USERDATA: path.join(DEV, 'app'),
  ATRIUM_CLAUDE_PROJECTS: CONVOS, ATRIUM_CLAUDE_DESKTOP: 'none', ATRIUM_TEST_PREFIX: 'p280-none-',
  ATRIUM_TAILSCALE: path.join(REPO, 'app', 'test', 'e2e', 'p49-fake-tailscale.mjs'), P49_FAKE_TS_PORT: PORT,
  ATRIUM_WEB_HOSTS: `${NAME}:${SIM},localhost:${SIM}`,
};
Object.assign(process.env, ENV);
fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(CONVOS, { recursive: true });
const { logger, sleep, until } = await import('./harness.mjs');
const { assertTestBoard } = await import('./p9-guard.mjs');
assertTestBoard(ENV, { root: DEV });

const pwDir = path.join(process.env.LOCALAPPDATA || '', 'ms-playwright');
const chromeExe = (() => { try { return fs.readdirSync(pwDir).filter((x) => /^chromium-\d+$/.test(x)).sort().reverse().map((x) => path.join(pwDir, x, 'chrome-win64', 'chrome.exe')).find((f) => fs.existsSync(f)); } catch { return null; } })();
const log = logger(`p280-${WHAT}-${TAG}`);
const atrium = (...a) => execFileSync(process.execPath, [path.join(REPO, 'backend', 'bin', 'atrium.mjs'), '--dev', ...a], { encoding: 'utf8', env: process.env, timeout: 120000 });
const call = (m, p = {}) => JSON.parse(atrium('--json', 'call', m, JSON.stringify(p)));
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail !== '' ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 1600)}` : ''}`); };
const LIVE = 'atrium-head';

const shot = (pg, name) => pg.screenshot({ path: path.join(OUT, `${name}.png`) }).then(() => log(`그림 ${name}.png`));
// 셸을 일하는 중인 Claude Code로 흉내(스티어링 단추가 보이게)
const FAKE = () => { const st = window.__mtMobile.state(); for (const s of [...st.rows.values()]) window.__mt.api.emit('phone.row', { row: { ...s, kind: 'claude', hooked: true, state: 'working' }, rev: (window.__mtMobile.state().rev || 0) + 1 }); };

// 입력 칸 안내 글이 한 줄에 드는가(글 폭 ≤ 칸 안 폭)
const PH = ([sel]) => {
  const ta = document.querySelector(sel); if (!ta) return null;
  const cs = getComputedStyle(ta), c = document.createElement('canvas').getContext('2d');
  c.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  const inner = ta.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  const w = c.measureText(ta.placeholder).width;
  return { text: ta.placeholder, w: Math.round(w), inner: Math.round(inner), one: w <= inner, h: ta.getBoundingClientRect().height };
};

async function setupBoard() {
  log(atrium('backend', 'start').trim().slice(0, 300));
  await sleep(1500);
  for (const s of call('session.list')) { try { atrium('kill', s.sessionId, '--yes', '--delete'); } catch (e) { log('옛 세션 끄기 실패', e.message.slice(0, 120)); } }
  fs.mkdirSync(F, { recursive: true }); fs.writeFileSync(path.join(F, 'README.md'), '# mtask-p280-a\n');
  call('workspace.open', { path: F, select: true });
  const r = call('session.spawn', { cwd: F, kind: 'shell', name: LIVE }); log('띄움', r.sessionId);
  await until(() => call('session.list').some((x) => x.name === LIVE && /shell_/.test(x.state)), 60000, 1500).catch(() => log('셸 준비 기다림 넘김'));
  check('장면: 셸 하나', call('session.list').length === 1);
}

async function pair(pg) {
  await pg.goto(`http://localhost:${SIM}/`);
  await pg.waitForSelector('[data-role=pair]', { timeout: 30000 });
  await pg.fill('[data-field=pair-code]', call('device.code').code);
  await pg.click('[data-action=pair-submit]');
  await pg.waitForFunction(() => window.__mt && window.__mt.api && window.__mtMobile && window.__mt.api.conn.phase === 'open', null, { timeout: 60000 });
  await sleep(1200);
}

async function phone() {
  const pw = await import('playwright');
  const toUrl = (p) => 'file:///' + p.replace(/\\/g, '/');
  const { startTsSim } = await import(toUrl(path.join(REPO, 'backend', 'tools', 'ts-sim-proxy.mjs')));
  const sim = startTsSim({ listen: SIM, target: Number(PORT), name: NAME, login: LOGIN, keepOrigin: true }); sim.cfg.ip = LAPTOP_A;
  await sim.ready;
  const SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
  const T = { ko: { msg: '메시지', steer: '지금 일에 넣기' }, en: { msg: 'Message', steer: 'Into this turn' } };
  const sid = call('session.list').find((x) => x.name === LIVE).sessionId;
  try {
    const browser = await pw.chromium.launch({ headless: true, ...(chromeExe ? { executablePath: chromeExe } : {}) });
    try {
      for (const lang of ['ko', 'en']) for (const [w, h] of [[390, 844], [320, 640]]) {
        call('settings.set', { key: 'language', value: lang });
        const ctx = await browser.newContext({ viewport: { width: w, height: h }, screen: { width: w, height: h }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, userAgent: SAFARI, locale: lang === 'ko' ? 'ko-KR' : 'en-US', reducedMotion: 'reduce' });
        const pg = await ctx.newPage();
        const errs = [];
        globalThis.__p280pg = pg;
        pg.on('pageerror', (e) => { errs.push(e.message); log(`[phone pageerror] ${e.message}`); });
        await pair(pg);
        const tag = `${lang}-${w}`;
        // 세션 화면 입력 칸: 빈 칸(보통), 스티어링 켬
        await pg.evaluate(FAKE); await sleep(300);
        await pg.evaluate((id) => window.__mtMobile.open(id), sid);
        await pg.waitForSelector('[data-field=mp-text]', { timeout: 20000 }); await sleep(900);
        await pg.evaluate(FAKE); await sleep(400);
        let p = await pg.evaluate(PH, ['[data-field=mp-text]']);
        check(`[${tag}] 입력 칸 안내 글 = 짧은 고정 글(이름 없음), 한 줄`, p && p.text === T[lang].msg && !p.text.includes(LIVE) && p.one, p);
        await shot(pg, `input-${tag}`);
        await pg.click('[data-action=mp-steer]'); await sleep(400);
        p = await pg.evaluate(PH, ['[data-field=mp-text]']);
        check(`[${tag}] 스티어링 켬 안내 글 = 짧은 고정 글, 한 줄`, p && p.text === T[lang].steer && p.one, p);
        await shot(pg, `input-steer-${tag}`);
        await pg.click('[data-action=mp-steer]'); await sleep(200);
        check(`[${tag}] 페이지 오류 없음`, errs.length === 0, errs);
        await ctx.close();
      }
    } finally { await browser.close(); }
    // WebKit(iPhone Safari 엔진): 320 폭에서 입력 칸 안내 글이 한 줄인지
    try {
      const wk = await pw.webkit.launch({ headless: true });
      try {
        for (const lang of ['ko', 'en']) {
          call('settings.set', { key: 'language', value: lang });
          const ctx = await wk.newContext({ viewport: { width: 320, height: 640 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: lang === 'ko' ? 'ko-KR' : 'en-US' });
          const pg = await ctx.newPage();
          await pair(pg);
          await pg.evaluate(FAKE); await pg.evaluate((id) => window.__mtMobile.open(id), sid);
          await pg.waitForSelector('[data-field=mp-text]', { timeout: 20000 }); await sleep(900); await pg.evaluate(FAKE); await sleep(400);
          const a = await pg.evaluate(PH, ['[data-field=mp-text]']);
          await shot(pg, `webkit-input-${lang}-320`);
          await pg.click('[data-action=mp-steer]'); await sleep(400);
          const b = await pg.evaluate(PH, ['[data-field=mp-text]']);
          await shot(pg, `webkit-input-steer-${lang}-320`);
          check(`[webkit ${lang}-320] 안내 글 두 가지 모두 한 줄(칸 높이 한 줄)`, a && b && a.one && b.one && a.h < 50 && b.h < 50, { a, b });
          await ctx.close();
        }
      } finally { await wk.close(); }
    } catch (e) { check('WebKit 시험을 띄웠다', false, e.message.slice(0, 300)); }
  } finally { sim.close && sim.close(); }
}

async function stopBoard() {
  try { for (const s of call('session.list')) atrium('kill', s.sessionId, '--yes', '--delete'); } catch (e) { log(`kill ${e.message.slice(0, 120)}`); }
  try { log(atrium('terminal', 'stop', '--yes').slice(0, 200)); } catch (e) { log(`terminal stop ${e.message.slice(0, 120)}`); }
  try { log(atrium('backend', 'stop').slice(0, 200)); } catch (e) { log(`backend stop ${e.message.slice(0, 120)}`); }
}

try {
  if (WHAT === 'setup') await setupBoard();
  else if (WHAT === 'phone') await phone();
  else if (WHAT === 'stop') await stopBoard();
} catch (e) {
  if (globalThis.__p280pg) await globalThis.__p280pg.screenshot({ path: path.join(OUT, 'error.png') }).catch(() => {});
  check('시험이 끝까지 돌았다', false, e.stack || e.message);
} finally {
  fs.writeFileSync(path.join(OUT, `p280-${WHAT}.json`), JSON.stringify({ results }, null, 2));
  const bad = results.filter((r) => !r.ok);
  log(`결과 ${results.length - bad.length}/${results.length} 통과${bad.length ? ` 실패: ${bad.map((b) => b.name).join(', ')}` : ''}`);
  process.exit(bad.length ? 1 : 0);
}
