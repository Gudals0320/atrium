// 사이드바 태그 창 시험: 사이드바(작업 목록)로 세션을 옮기면 명령줄 받는 이 태그가 확정 여부와 상관없이 그 세션으로 바뀐다. 그림(ko)과 판정.
// 1) 손으로 친(확정된) "@a 글"에서 사이드바 b → "@b 글", 칩 강조, 2) 사이드바 a → 다시 "@a 글"(바꾼 태그는 임시라 다음 이동도 따라간다),
// 3) 쳤다 지워 확정된 "@a "도 사이드바 b → "@b ", 4) 여러 태그 "@a @b 글" → 사이드바 a → "@a 글", 5) 판에서 누르기는 옛 규칙(글이 있으면 그대로),
// 6) 세션 맵이 열린 동안 사이드바 누르기는 태그를 바꾸지 않는다.
// 판: 따로 띄운 개발용 판(atrium-dev-p456, 48156, backend/.dev)만. 창의 원격 디버깅 포트 9656. 세션: claude haiku 둘(p456-a, p456-b, 말은 걸지 않는다).
// 실행: node app/test/e2e/p456-sidetag.mjs <setup|shots|stop> [round]. 결과는 experiments/p456/<round>/(저장소 밖)
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const WHAT = process.argv[2] || 'shots';
const LANG = process.env.P456_LANG || 'ko';
const ROUND = process.argv[3] || `after-${LANG}`;
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev');
const OUT = path.join(REPO, 'experiments', 'p456', ROUND);
const BOARD = 'atrium-dev-p456', PORT = '48156', DEBUG = '9656';
const DIR = 'C:\\Workspace\\mtask-p456-a';
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_|CLAUDECODE$|CLAUDE_CODE_)/.test(k)) delete process.env[k];
process.env.MT_E2E_OUT = path.relative(path.join(REPO, 'experiments'), OUT);
const ENV = {
  ATRIUM_TERMINAL_SESSION: BOARD, ATRIUM_HERDR_SESSION: BOARD, ATRIUM_PORT: PORT,
  ATRIUM_DATA_DIR: path.join(DEV, 'data'), ATRIUM_APP_USERDATA: path.join(DEV, 'app'),
  ATRIUM_CLAUDE_PROJECTS: path.join(DEV, 'p456', 'convos'), ATRIUM_CLAUDE_DESKTOP: 'none', ATRIUM_TEST_PREFIX: 'p456-none-',
};
Object.assign(process.env, ENV);
fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(ENV.ATRIUM_CLAUDE_PROJECTS, { recursive: true });
const { logger, sleep, launch, closeApp } = await import('./harness.mjs');
const { assertTestBoard } = await import('./p9-guard.mjs');
assertTestBoard(ENV, { root: DEV });
const log = logger(`p456-${WHAT}-${ROUND}`);
const DICT = (await import(`../../src/renderer/locales/${LANG}.js`)).default;
const say = (k, v = {}) => k.split('.').reduce((o, x) => o && o[x], DICT).replace(/\{(\w+)\}/g, (_, n) => v[n]);
const atrium = (...a) => execFileSync(process.execPath, [path.join(REPO, 'backend', 'bin', 'atrium.mjs'), '--dev', ...a], { encoding: 'utf8', env: process.env, timeout: 180000 });
const call = (m, p = {}) => JSON.parse(atrium('--json', 'call', m, JSON.stringify(p)));
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 1600)}` : ''}`); };
const AWAKE = ['--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'];
const shot = (pg, name, opts = {}) => pg.screenshot({ path: path.join(OUT, `${name}.png`), ...opts }).then(() => log(`그림 ${name}.png`)).catch((e) => log(`스크린숏 실패 ${name} ${e.message.slice(0, 80)}`));
async function awayWin(app) { return app.evaluate(({ BrowserWindow, screen }) => { const w = BrowserWindow.getAllWindows()[0]; if (!w) return null; const ds = screen.getAllDisplays(); const left = Math.min(...ds.map((d) => d.bounds.x)); const b = w.getBounds(); w.setPosition(left - b.width - 200, 40); return w.getBounds(); }).catch((e) => ({ err: e.message })); }

const NAMES = ['p456-a', 'p456-b'];
async function setup() {
  fs.mkdirSync(DIR, { recursive: true });
  log(atrium('backend', 'start').trim().slice(0, 300));
  call('settings.set', { key: 'usageProbe', value: false });
  const have = new Set(call('session.list').map((s) => s.name));
  for (const n of NAMES) if (!have.has(n)) log(atrium('--json', 'spawn', DIR, '--model', 'haiku', '--name', n).slice(0, 160));
  await sleep(8000);
  const list = call('session.list');
  check('세션 둘이 떴다', NAMES.every((n) => list.some((s) => s.name === n)), list.map((s) => [s.name, s.state]));
}

const W = 1600, H = 1000;
async function shots() {
  const { app, page } = await launch({ log, env: { ...ENV }, args: [`--remote-debugging-port=${DEBUG}`, ...AWAKE] });
  try {
    await awayWin(app);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.setViewportSize({ width: W, height: H }).catch(() => {});
    await page.waitForFunction(() => window.__mt && window.__mt.getState().boardLoaded, null, { timeout: 60000 }); await sleep(2500);
    call('settings.set', { key: 'language', value: LANG }); await sleep(800);
    const text = () => page.evaluate(() => { const ta = document.querySelector('[data-role=command]'); return ta ? ta.value : null; });
    const flashOn = () => page.evaluate(() => [...document.querySelectorAll('.mt-cmd-tag.flash')].map((x) => x.textContent));
    if (!(await page.$('[data-sb=session]'))) { await page.click('[data-action=sidebar]'); await sleep(900); }
    const row = (n) => `[data-sb=session][data-name="${n}"]`;
    await page.waitForSelector(row('p456-b'), { timeout: 15000 });
    // 명령줄을 비우고 글을 손으로 친다(초점을 주면 시선 태그가 들어오므로 모두 지운다)
    const typeFresh = async (s) => { await page.click('[data-role=command]'); await sleep(250); await page.keyboard.press('Control+A'); await page.keyboard.press('Backspace'); if (s) await page.keyboard.type(s); await sleep(250); };
    const side = async (n) => { await page.click(row(n)); await sleep(120); };

    // 1) 확정된 태그 + 본문
    await typeFresh('@p456-a 할 일 해 줘');
    await side('p456-b');
    const f1 = await flashOn(); let t = await text();
    await shot(page, '1-side-b-flash');
    check('확정된 "@a 글" → 사이드바 b → "@b 글"', t === '@p456-b 할 일 해 줘', t);
    check('바뀐 태그 칩이 잠깐 강조된다', f1.length === 1 && f1[0].startsWith('@p456-b'), f1);
    await sleep(1200);
    check('강조는 곧 사라진다', (await flashOn()).length === 0);
    // 2) 다음 이동도 따라간다
    await side('p456-a'); t = await text();
    check('다시 사이드바 a → "@a 글"', t === '@p456-a 할 일 해 줘', t);
    // 3) 쳤다 지워 확정된 태그만
    await typeFresh('@p456-a x'); await page.keyboard.press('Backspace'); await sleep(250);
    const t3 = await text(); log('지운 뒤 ' + JSON.stringify(t3) + ' 초점 ' + (await page.evaluate(() => document.activeElement && (document.activeElement.dataset.role || document.activeElement.tagName))));
    check('쳤다 지워 "@a "만 남았다', t3 === '@p456-a ', t3);
    await side('p456-b'); t = await text();
    check('쳤다 지워 확정된 "@a " → 사이드바 b → "@b "', t === '@p456-b ', t);
    // 4) 여러 태그
    await typeFresh('@p456-a @p456-b 둘 다');
    await side('p456-a'); t = await text();
    await shot(page, '4-multi-to-one');
    check('여러 태그 "@a @b 글" → 사이드바 a → "@a 글"', t === '@p456-a 둘 다', t);
    // 5) 판에서 누르기는 옛 규칙: 본문이 있으면 그대로
    const ids = await page.evaluate(() => Object.fromEntries([...window.__mt.getState().sessions.values()].map((s) => [s.name, s.sessionId])));
    await page.evaluate((id) => window.__mt.getState().navigateTo(id, { viewOnly: true }), ids['p456-b']); await sleep(1200);
    await page.click(`.react-flow__node[data-id="${ids['p456-b']}"] .mt-node-head`).catch((e) => log('노드 머리 ' + e.message.slice(0, 80))); await sleep(500);
    t = await text();
    check('판에서 b를 눌러도 글이 있는 명령줄은 그대로(P176)', t === '@p456-a 둘 다', t);
    // 6) 세션 맵이 열린 동안은 바꾸지 않는다
    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    await page.click('[data-action="mission-rail"]').catch((e) => log('맵 단추 ' + e.message.slice(0, 80))); await sleep(1200);
    if (await page.evaluate(() => window.__mt.getState().missionOpen)) {
      await typeFresh('@p456-a 맵에서');
      await side('p456-b'); t = await text();
      await shot(page, '6-map-unchanged');
      check('세션 맵이 열린 동안 사이드바 누르기는 태그를 바꾸지 않는다', t === '@p456-a 맵에서', t);
      await typeFresh('');
      await page.click('[data-action="mission-rail"]').catch(() => {}); await sleep(600);
    } else check('세션 맵 열기', false, '맵이 열리지 않음');
  } finally { await closeApp(app).catch(() => {}); }
}

async function stopAll() {
  for (const n of NAMES) { try { if (call('session.list').some((s) => s.name === n)) log(atrium('kill', n, '--yes')); } catch (e) { log('kill ' + e.message); } }
  try { log(atrium('terminal', 'stop', '--yes')); } catch (e) { log('terminal stop ' + e.message); }
  try { log(atrium('backend', 'stop')); } catch (e) { log('backend stop ' + e.message); }
}

try {
  if (WHAT === 'setup') await setup();
  else if (WHAT === 'shots') await shots();
  else if (WHAT === 'stop') await stopAll();
} catch (e) {
  check('시험이 끝까지 돌았다', false, e.stack || e.message);
} finally {
  fs.writeFileSync(path.join(OUT, `p456-${WHAT}.json`), JSON.stringify({ results }, null, 2));
  const bad = results.filter((r) => !r.ok);
  log(`결과 ${results.length - bad.length}/${results.length} 통과${bad.length ? ` 실패: ${bad.map((b) => b.name).join(', ')}` : ''}`);
  process.exit(bad.length ? 1 : 0);
}
