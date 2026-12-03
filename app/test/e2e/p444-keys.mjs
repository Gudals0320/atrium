// P444 개발용 판 그림·실측: 설정 › 키 탭과 런처 편집의 넣을 키 줄을 가짜 키(DEMO_…)로 띄워 찍는다.
// 판: atrium-dev-p444, 48136, backend/.dev. 키 값은 모두 가짜이고 화면·기록에 찍지 않는다(길이만).
// 실행(워크트리 뿌리): node app/test/e2e/p444-keys.mjs <setup|shot|stop> [round]   결과는 experiments/p444/(저장소 밖)
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const WHAT = process.argv[2] || 'setup';
const TAG = process.argv[3] || 'round-1';
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev');
const OUT = path.join(REPO, 'experiments', 'p444', TAG);
const CONVOS = 'C:\\Workspace\\mtask-p444-projects';
const A = 'C:\\Workspace\\mtask-p444-a';
const BOARD = 'atrium-dev-p444', PORT = '48136', DEBUG = 9617;
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_|MT_HERDR|CLAUDECODE$|CLAUDE_CODE_|CLAUDE_EFFORT|CLAUDE_PID$|CLAUDE_AGENT_SDK|ELECTRON_RUN_AS_NODE$)/.test(k)) delete process.env[k];
const ENV = {
  ATRIUM_TERMINAL_SESSION: BOARD, ATRIUM_HERDR_SESSION: BOARD, ATRIUM_PORT: PORT,
  ATRIUM_DATA_DIR: path.join(DEV, 'data'), ATRIUM_APP_USERDATA: path.join(DEV, 'app'),
  ATRIUM_CLAUDE_PROJECTS: CONVOS, ATRIUM_CLAUDE_DESKTOP: 'none', ATRIUM_TEST_PREFIX: 'p444-none-', ATRIUM_USAGE_PROBE: 'off',
};
Object.assign(process.env, ENV);
process.env.MT_E2E_OUT = path.join('p444', TAG);
fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(CONVOS, { recursive: true }); fs.mkdirSync(A, { recursive: true });
const { assertTestBoard } = await import('./p9-guard.mjs');
assertTestBoard(ENV, { root: DEV });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const LOG = path.join(OUT, WHAT + '.log');
const log = (...a) => { const l = new Date().toISOString().slice(11, 23) + ' ' + a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '); console.log(l); fs.appendFileSync(LOG, l + '\n'); };
const atrium = (...a) => execFileSync(process.execPath, [path.join(REPO, 'backend', 'bin', 'atrium.mjs'), '--dev', ...a], { encoding: 'utf8', env: process.env, timeout: 120000 });
const call = (m, p = {}) => JSON.parse(atrium('--json', 'call', m, JSON.stringify(p)));
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); log((ok ? 'PASS ' : 'FAIL ') + name + (detail !== '' ? ' — ' + JSON.stringify(detail).slice(0, 1200) : '')); };
// 가짜 키 값(길이만 기록)
const FAKE = { SONIOX_API_KEY: 'DEMO_soniox_' + 'x'.repeat(20), DEMO_SEARCH_KEY: 'DEMO_search_' + 'y'.repeat(16), ANTHROPIC_API_KEY: 'DEMO_anthropic_' + 'z'.repeat(24), OPENAI_API_KEY: 'DEMO_openai_' + 'w'.repeat(18) };

async function setup() {
  log(atrium('backend', 'start').trim().slice(0, 300));
  await sleep(1500);
  call('workspace.open', { path: A, select: true });
  for (const [name, value] of Object.entries(FAKE)) { const r = call('keys.set', { name, value }); check('keys.set ' + name, r && !JSON.stringify(r).includes(value), { len: value.length }); }
  const lst = call('keys.list');
  check('keys.list에 값이 없다', !Object.values(FAKE).some((v) => JSON.stringify(lst).includes(v)), lst.keys.map((k) => [k.name, k.present, k.env]));
  const have = call('launcher.list');
  const items = have.items || have.launchers || have;
  if (!(Array.isArray(items) && items.some((l) => l.name === 'p444-keyed'))) {
    const r = call('launcher.create', { name: 'p444-keyed', harness: 'claude', model: 'haiku', keys: ['DEMO_SEARCH_KEY', 'GONE_KEY'] });
    check('키 넣는 런처를 만든다', r && r.launcher && JSON.stringify(r.launcher.keys) === JSON.stringify(['DEMO_SEARCH_KEY', 'GONE_KEY']), r && r.launcher);
  }
}

async function shot() {
  const { launch, closeApp } = await import('./harness.mjs');
  const { app, page } = await launch({ log, env: { ...ENV }, args: ['--remote-debugging-port=' + DEBUG] });
  const shotTo = (name, sel) => page.$eval(sel, (e) => { const b = e.getBoundingClientRect(); return { x: Math.max(0, b.x - 4), y: Math.max(0, b.y - 4), width: Math.min(innerWidth, b.width + 8), height: Math.min(innerHeight, b.height + 8) }; }).then((clip) => page.screenshot({ path: path.join(OUT, name + '.png'), clip }));
  try {
    await page.setViewportSize({ width: 1584, height: 921 }).catch(() => {});
    await sleep(2000);
    for (const lang of ['ko', 'en']) {
      call('settings.set', { key: 'language', value: lang }); await sleep(800);
      if (!(await page.$('[data-role="settings"]'))) await page.click('[data-action="settings-open"]');
      await page.waitForSelector('[data-role="settings-tabs"]', { timeout: 10000 });
      const tabs = await page.$$eval('[data-role="settings-tabs"] [data-tab]', (els) => els.map((e) => e.dataset.tab));
      const ki = tabs.indexOf('keys'), di = tabs.indexOf('devices');
      check('[' + lang + '] 키 쪽이 연결 묶음 첫째(기기 앞)', ki >= 0 && (di < 0 || ki < di), tabs);
      await page.click('[data-role="settings-tabs"] [data-tab="keys"]');
      await page.waitForSelector('[data-role="keys-list"]', { timeout: 8000 }); await sleep(500);
      const kv = await page.evaluate(() => ({ rows: [...document.querySelectorAll('[data-role=keys-list] tbody tr')].map((r) => [r.dataset.key, r.dataset.state]), html: document.querySelector('[data-role=keys-tab]').innerHTML }));
      check('[' + lang + '] 키 목록 줄', kv.rows.length >= 4, kv.rows);
      check('[' + lang + '] 창 DOM에 키 값이 없다', !Object.values(FAKE).some((v) => kv.html.includes(v)));
      await shotTo('settings-keys-' + lang, '[data-role="settings"]');
      // 런처 편집
      await page.click('[data-role="settings-tabs"] [data-tab="launchers"]'); await sleep(500);
      await page.click('[data-role="launcher-row"][data-name="p444-keyed"] [data-action="launcher-edit"]');
      await page.waitForSelector('[data-role="launcher-keys"]', { timeout: 8000 }); await sleep(600);
      await page.$eval('[data-role="launcher-keys"]', (e) => e.scrollIntoView({ block: 'center' })); await sleep(300);
      const lk = await page.evaluate(() => [...document.querySelectorAll('[data-role=launcher-keys] label[data-key]')].map((l) => { const c = l.querySelector('[data-field=launcher-key]'); const b = l.getBoundingClientRect(); return { key: l.dataset.key, level: l.dataset.level || null, checked: c.checked, disabled: c.disabled, h: Math.round(b.height) }; }));
      check('[' + lang + '] 넣을 키 줄: 고른 키 체크, ANTHROPIC_API_KEY는 claude에서 막힘', lk.some((x) => x.key === 'DEMO_SEARCH_KEY' && x.checked) && lk.some((x) => x.key === 'ANTHROPIC_API_KEY' && x.level === 'block' && x.disabled && !x.checked) && lk.every((x) => x.h <= 24), lk); // 한 줄(체크 칸과 이름이 나란히)
      await shotTo('launcher-keys-' + lang, '[data-role="settings"]');
      await page.keyboard.press('Escape'); await sleep(300);
      await page.click('[data-action="settings-close"]').catch(() => {}); await sleep(400);
    }
  } finally { await closeApp(app).catch(() => {}); }
}

if (WHAT === 'setup') await setup();
else if (WHAT === 'shot') await shot();
else if (WHAT === 'stop') log(atrium('backend', 'stop').trim().slice(0, 200));
const fails = results.filter((r) => !r.ok);
log('RESULT', results.length - fails.length + '/' + results.length);
process.exit(fails.length ? 1 : 0);
