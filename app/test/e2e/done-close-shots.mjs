// done-autoclose 창 그림: 설정 › 절전의 세 칸(리포 잠재우기, 세션 잠재우기, 끝난 하위 닫기)을 한국어와 영어로 찍고 셋째 칸의 글과 값을 본다.
// 판: atrium-dev-autoclose, 47833, backend/.dev. 창 원격 디버깅 9633. 세션은 띄우지 않는다.
// 실행(워크트리 뿌리, app 빌드 뒤): node app/test/e2e/done-close-shots.mjs   결과는 experiments/done-autoclose/(저장소 밖)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { labDir } from './lib/lab.mjs';

const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev');
const OUT = path.join(REPO, 'experiments', 'done-autoclose');
const BOARD = 'atrium-dev-autoclose', CONVOS = labDir('mtask-autoclose-projects');
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_|MT_HERDR|CLAUDECODE$|CLAUDE_CODE_|CLAUDE_EFFORT|CLAUDE_PID$|CLAUDE_AGENT_SDK|ELECTRON_RUN_AS_NODE)/.test(k)) delete process.env[k];
process.env.MT_E2E_OUT = 'done-autoclose';
const ENV = {
  ATRIUM_TERMINAL_SESSION: BOARD, ATRIUM_HERDR_SESSION: BOARD, ATRIUM_PORT: '47833',
  ATRIUM_DATA_DIR: path.join(DEV, 'shots-data'), ATRIUM_APP_USERDATA: path.join(DEV, 'shots-app'),
  ATRIUM_CLAUDE_PROJECTS: CONVOS, ATRIUM_CLAUDE_DESKTOP: 'none', ATRIUM_TEST_PREFIX: 'autoclose-none-', ATRIUM_USAGE_PROBE: 'off',
};
Object.assign(process.env, ENV);
fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(CONVOS, { recursive: true });
const { logger, sleep, launch, closeApp } = await import('./harness.mjs');
const { assertTestBoard } = await import('./p9-guard.mjs');
assertTestBoard(ENV, { root: DEV });
const log = logger('done-close-shots');
const atrium = (...a) => execFileSync(process.execPath, [path.join(REPO, 'backend', 'bin', 'atrium.mjs'), '--dev', ...a], { encoding: 'utf8', env: process.env, timeout: 180000 });
const set = (key, value) => atrium('--json', 'call', 'settings.set', JSON.stringify({ key, value }));
let bad = 0;
const check = (name, ok, detail) => { if (!ok) bad++; log((ok ? 'PASS ' : 'FAIL ') + name + ' — ' + JSON.stringify(detail).slice(0, 900)); };
log(atrium('backend', 'start').trim().slice(0, 120));
set('tray', false);
const { app, page } = await launch({ log, env: { ...ENV }, args: ['--remote-debugging-port=9633', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding'] });
try {
  // 사용자 화면을 가리지 않게 창을 화면 밖에 둔다
  await app.evaluate(({ BrowserWindow, screen }) => { const w = BrowserWindow.getAllWindows()[0]; const left = Math.min(...screen.getAllDisplays().map((d) => d.bounds.x)); w.setPosition(left - w.getBounds().width - 200, 40); }).catch(() => {});
  await page.setViewportSize({ width: 1300, height: 900 }).catch(() => {}); await sleep(1500);
  for (const lang of ['ko', 'en']) {
    set('language', lang); await sleep(1000);
    await page.click('[data-role="top-right"] [data-action="settings-open"]'); await page.waitForSelector('[data-role="settings-tabs"]');
    await page.click('[data-role="settings-tabs"] [data-tab="sleep"]'); await sleep(700);
    const x = await page.$eval('[data-role=sleep-settings]', (e) => ({ fields: [...e.querySelectorAll('[data-field^=setting-]')].map((i) => i.dataset.field + '=' + i.value), text: e.innerText }));
    check('[' + lang + '] 셋째 칸이 기본 10으로 보인다', x.fields.at(-1) === 'setting-doneCloseAfterMin=10' && x.fields.length === 3 && !/doneClose\./.test(x.text), x);
    const wide = await page.$eval('[data-role=sleep-settings]', (e) => e.scrollWidth <= e.clientWidth + 1);
    check('[' + lang + '] 옆으로 넘치지 않는다', wide, wide);
    await page.screenshot({ path: path.join(OUT, 'sleep-settings-' + lang + '.png') });
    await page.click('[data-action="settings-close"]'); await sleep(400);
  }
} finally {
  await closeApp(app); await sleep(1000);
  for (const a of [['terminal', 'stop', '--yes'], ['backend', 'stop']]) { try { log(atrium(...a).trim().slice(0, 120)); } catch (e) { log(a.join(' ') + ' ' + e.message.slice(0, 160)); } }
  for (const d of [path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'herdr-core', BOARD), CONVOS]) { try { fs.rmSync(d, { recursive: true, force: true }); } catch (e) { log('못 지움 ' + d + ' ' + e.message); } }
}
process.exit(bad ? 1 : 0);
