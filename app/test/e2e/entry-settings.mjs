// 바깥 입구 창 시험: 설정 › 연결 › 바깥 입구 쪽에서 입구를 만들고(토큰 한 번), 기록을 펼치고, 끄고, 새 토큰을 받고, 두 번 눌러 지운다(ko·en).
// 판: 따로 띄운 개발용 판(기본 atrium-dev-entry, 48231, backend/.dev/entry-e2e). 백엔드를 먼저 CLI로 띄운다(창 디버깅 포트를 물려받지 않게).
// 실행(워크트리 뿌리): node app/test/e2e/entry-settings.mjs   결과·그림은 experiments/entry/(저장소 밖)
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { labDir } from './lib/lab.mjs';

const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev', 'entry-e2e');
const OUT = path.join(REPO, 'experiments', 'entry');
const BOARD = process.env.E2E_BOARD || 'atrium-dev-entry', PORT = process.env.E2E_PORT || '48231', DEBUG = 9631;
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_|MT_HERDR|CLAUDECODE$|CLAUDE_CODE_|CLAUDE_EFFORT|CLAUDE_PID$|CLAUDE_AGENT_SDK|ELECTRON_RUN_AS_NODE$)/.test(k)) delete process.env[k];
const ENV = {
  ATRIUM_TERMINAL_SESSION: BOARD, ATRIUM_HERDR_SESSION: BOARD, ATRIUM_PORT: PORT,
  ATRIUM_DATA_DIR: path.join(DEV, 'data'), ATRIUM_APP_USERDATA: path.join(DEV, 'app'),
  ATRIUM_CLAUDE_PROJECTS: process.env.E2E_PROJECTS || labDir('mtask-entry-e2e-projects'), ATRIUM_CLAUDE_DESKTOP: 'none', ATRIUM_USAGE_PROBE: 'off',
};
Object.assign(process.env, ENV);
process.env.MT_E2E_OUT = 'entry';
fs.mkdirSync(OUT, { recursive: true });
const { assertTestBoard } = await import('./p9-guard.mjs');
assertTestBoard(ENV, { root: DEV });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const LOG = path.join(OUT, 'window.log');
const log = (...a) => { const l = new Date().toISOString().slice(11, 23) + ' ' + a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '); console.log(l); fs.appendFileSync(LOG, l + '\n'); };
const atrium = (...a) => execFileSync(process.execPath, [path.join(REPO, 'backend', 'bin', 'atrium.mjs'), '--dev', ...a], { encoding: 'utf8', env: process.env, timeout: 120000 });
const call = (m, p = {}) => JSON.parse(atrium('--json', 'call', m, JSON.stringify(p)));
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); log((ok ? 'PASS ' : 'FAIL ') + name + (detail !== '' ? ' — ' + JSON.stringify(detail).slice(0, 800) : '')); };

const { launch, closeApp } = await import('./harness.mjs');
const { app, page } = await launch({ log, env: { ...ENV }, args: ['--remote-debugging-port=' + DEBUG] });
const shotTo = (name) => page.$eval('[data-role="settings"]', (e) => { const b = e.getBoundingClientRect(); return { x: Math.max(0, b.x - 4), y: Math.max(0, b.y - 4), width: Math.min(innerWidth, b.width + 8), height: Math.min(innerHeight, b.height + 8) }; }).then((clip) => page.screenshot({ path: path.join(OUT, name + '.png'), clip }));
const rowOf = (n) => page.$('[data-role="entries-list"] tr[data-entry="' + n + '"]:not([data-role])');
try {
  await page.setViewportSize({ width: 1584, height: 921 }).catch(() => {});
  await sleep(2000);
  for (const lang of ['ko', 'en']) {
    const NAME = 'winbot-' + lang;
    call('settings.set', { key: 'language', value: lang }); await sleep(800);
    if (!(await page.$('[data-role="settings"]'))) await page.click('[data-action="settings-open"]');
    await page.waitForSelector('[data-role="settings-tabs"]', { timeout: 10000 });
    const tabs = await page.$$eval('[data-role="settings-tabs"] [data-tab]', (els) => els.map((e) => e.dataset.tab));
    check('[' + lang + '] 바깥 입구 쪽은 연결 묶음에서 키 바로 다음', tabs.indexOf('entries') === tabs.indexOf('keys') + 1, tabs);
    await page.click('[data-role="settings-tabs"] [data-tab="entries"]');
    await page.waitForSelector('[data-role="entries-tab"]', { timeout: 8000 }); await sleep(500);
    await page.fill('[data-field="entry-name"]', NAME);
    await page.check('[data-field="entry-ws-pick"]'); await sleep(200);
    const wsBoxes = await page.$$('[data-role="entry-ws-list"] input[data-ws]');
    check('[' + lang + '] 워크스페이스 고르기 목록', wsBoxes.length >= 1, wsBoxes.length);
    if (wsBoxes[0]) await wsBoxes[0].check();
    await page.check('[data-group="answer"]');
    await shotTo('entries-form-' + lang);
    await page.click('[data-action="entry-create"]');
    await page.waitForSelector('[data-role="entry-token"]', { timeout: 8000 });
    const tok = await page.$eval('[data-field="entry-token-value"]', (e) => e.textContent);
    check('[' + lang + '] 만들면 토큰이 한 번 보인다(ate_)', /^ate_[A-Za-z0-9_-]{20,}$/.test(tok), { len: tok.length });
    const stored = await page.evaluate((t) => JSON.stringify(localStorage).includes(t) || JSON.stringify(sessionStorage).includes(t), tok);
    check('[' + lang + '] 토큰을 창 저장소에 남기지 않는다', !stored);
    const listed = call('entry.list');
    check('[' + lang + '] 판 목록에 토큰·해시가 없다', !JSON.stringify(listed).includes(tok) && !JSON.stringify(listed).includes('tokenHash'));
    const mine = listed.entries.find((e) => e.name === NAME);
    check('[' + lang + '] 고른 범위로 만들어졌다', mine && Array.isArray(mine.scope.workspaces) && mine.scope.workspaces.length === 1 && JSON.stringify(mine.scope.verbs) === JSON.stringify(['read', 'send', 'answer']) && mine.header === true, mine && mine.scope);
    await shotTo('entries-token-' + lang);
    await page.click('[data-action="entry-token-close"]'); await sleep(300);
    check('[' + lang + '] 닫으면 토큰이 사라진다', !(await page.$('[data-role="entry-token"]')) && !(await page.content()).includes(tok));
    const row = await rowOf(NAME);
    check('[' + lang + '] 목록 줄(켬)', !!row && (await row.getAttribute('data-enabled')) === '1');
    await (await rowOf(NAME)).$('[data-action="entry-log"]').then((b) => b.click()); await sleep(300);
    check('[' + lang + '] 기록 펼치기', !!(await page.$('[data-role="entry-log"][data-entry="' + NAME + '"]')));
    await (await rowOf(NAME)).$('[data-action="entry-toggle"]').then((b) => b.click()); await sleep(800);
    check('[' + lang + '] 끄기', (await (await rowOf(NAME)).getAttribute('data-enabled')) === '0');
    await (await rowOf(NAME)).$('[data-action="entry-rotate"]').then((b) => b.click());
    await page.waitForSelector('[data-role="entry-token"]', { timeout: 8000 });
    const tok2 = await page.$eval('[data-field="entry-token-value"]', (e) => e.textContent);
    check('[' + lang + '] 새 토큰은 다른 값', /^ate_/.test(tok2) && tok2 !== tok);
    await page.click('[data-action="entry-token-close"]'); await sleep(300);
    await shotTo('entries-list-' + lang);
    await (await rowOf(NAME)).$('[data-action="entry-remove"]').then((b) => b.click()); await sleep(300);
    const armed = await (await rowOf(NAME)).$eval('[data-action="entry-remove"]', (b) => b.className.includes('armed'));
    check('[' + lang + '] 지우기 첫 누름은 확인으로 바뀐다', armed && !!(await rowOf(NAME)));
    await shotTo('entries-remove-armed-' + lang);
    await (await rowOf(NAME)).$('[data-action="entry-remove"]').then((b) => b.click()); await sleep(1000);
    check('[' + lang + '] 두 번 누르면 지워진다', !(await rowOf(NAME)) && !call('entry.list').entries.some((e) => e.name === NAME));
    await page.keyboard.press('Escape'); await sleep(300);
    await page.click('[data-action="settings-close"]').catch(() => {}); await sleep(400);
  }
} catch (e) { check('예외', false, e.message); }
finally { await closeApp(app).catch(() => {}); }
const fails = results.filter((r) => !r.ok);
fs.writeFileSync(path.join(OUT, 'window-result.json'), JSON.stringify(results, null, 2));
log(fails.length ? 'FAILED ' + fails.length : 'ALL PASS ' + results.length);
process.exit(fails.length ? 1 : 0);
