// P429 창 시험: 끝낸 할 일 카드의 자리표와 되돌리기(PC 할 일 목록·휴대폰 홈, ko·en).
// - 카드 셋(오래된 것 먼저)을 띄우고 첫 카드의 첫 보기를 누른 뒤 둘째·셋째 카드의 자리가 그대로인지 잰다(#964: 첫 카드를 답한 뒤 둘째 자리를 누르면 올라온 셋째 카드가 눌렸다).
// - 둘째 카드의 원래 자리를 그대로 눌러 둘째 카드가 답해지는지(셋째가 아니라) 본다. 자리표의 되돌리기로 카드가 같은 자리로 돌아오고 답이 세션에 가지 않는지 본다.
// - 포인터가 목록 밖에 2초 있으면 자리표가 접힌다.
// 판: 따로 띄운 개발용 판(atrium-dev-p429, 48121, backend/.dev)만. 창 원격 디버깅 9602, 휴대폰 흉내 프록시 48221. 한 번에 창·브라우저 하나.
// 실행: node app/test/e2e/p429-gone.mjs <setup|pc|phone|stop> [round]   결과는 워크트리의 experiments/p429/<round>/(저장소 밖).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const WHAT = process.argv[2] || 'pc';
const TAG = process.argv[3] || 'round-1';
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev');
const OUT = path.join(REPO, 'experiments', 'p429', TAG);
const BOARD = 'atrium-dev-p429', PORT = '48121', DEBUG = '9602', SIM = 48221;
const FOLDER = 'C:\\Workspace\\mtask-p429-a', CONVOS = 'C:\\Workspace\\mtask-p429-projects';
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_|MT_HERDR|CLAUDECODE$|CLAUDE_CODE_|CLAUDE_EFFORT|CLAUDE_PID$|CLAUDE_AGENT_SDK|ELECTRON_RUN_AS_NODE)/.test(k)) delete process.env[k];
process.env.MT_E2E_OUT = path.relative(path.join(REPO, 'experiments'), OUT);
const L = await import('./p59-lib.mjs');
const { NAME, LOGIN, LAPTOP_A } = L;
const ENV = {
  ATRIUM_TERMINAL_SESSION: BOARD, ATRIUM_HERDR_SESSION: BOARD, ATRIUM_PORT: PORT,
  ATRIUM_DATA_DIR: path.join(DEV, 'data'), ATRIUM_APP_USERDATA: path.join(DEV, 'app'),
  ATRIUM_CLAUDE_PROJECTS: CONVOS, ATRIUM_CLAUDE_DESKTOP: 'none', ATRIUM_TEST_PREFIX: 'mtask-p429-', ATRIUM_USAGE_PROBE: 'off',
  ATRIUM_TAILSCALE: path.join(REPO, 'app', 'test', 'e2e', 'p49-fake-tailscale.mjs'), P49_FAKE_TS_PORT: PORT,
  ATRIUM_WEB_HOSTS: NAME + ':' + SIM + ',localhost:' + SIM,
};
Object.assign(process.env, ENV);
fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(CONVOS, { recursive: true });
const { logger, sleep, launch, closeApp } = await import('./harness.mjs');
const { assertTestBoard } = await import('./p9-guard.mjs');
assertTestBoard(ENV, { root: DEV });
const { boardAgent } = await import('./lib/board-agent.mjs');

const log = logger('p429-' + WHAT + '-' + TAG);
const atrium = (...a) => execFileSync(process.execPath, [path.join(REPO, 'backend', 'bin', 'atrium.mjs'), '--dev', ...a], { encoding: 'utf8', env: process.env, timeout: 180000 });
const call = (m, p = {}) => JSON.parse(atrium('--json', 'call', m, JSON.stringify(p)));
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); log((ok ? 'PASS ' : 'FAIL ') + name + (detail !== '' ? ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 1600)) : '')); };
const shot = (pg, name, opts = {}) => pg.screenshot({ path: path.join(OUT, name + '.png'), ...opts }).then(() => log('그림 ' + name + '.png')).catch((e) => log('스크린숏 실패 ' + name + ' ' + e.message.slice(0, 80)));
const AWAKE = ['--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'];
const NAMES = ['p1', 'p2', 'p3'];
const sess = (n) => call('session.list').find((s) => s.name === n);
const open = () => call('decision.list').cards || [];
const dOf = (n) => call('delivery.list', { session: n, limit: 50 });
async function waitFor(fn, ms = 30000, every = 300) { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) return null; await sleep(every); } }

// 시험 카드(지어 쓴 글). 오래된 것 먼저: p1, p2, p3. 맥락 길이를 달리해 카드 높이가 다르다
const CARDS = {
  ko: [
    ['p1', '시험 카드 1: 남은 시험 창을 닫을까요?', ['닫는다', '그대로 둔다'], null],
    ['p2', '시험 카드 2: 보고서 제목의 오타를 고칠까요?', ['고치기', '그대로 두기'], '양식에 있던 오타가 그대로 남아 있습니다. 고칠지는 사람이 정합니다.'],
    ['p3', '시험 카드 3: 그림 안을 A안으로 정할까요?', ['A안 유지', '다른 안 선택'], '에이전트는 A안을 골랐고 7일 그림에는 C안처럼 막대 위 합계를 더했습니다. 다른 안이 더 마음에 들면 알려 달라고 했습니다.'],
  ],
  en: [
    ['p1', 'Test card 1: close the leftover test window?', ['Close', 'Keep'], null],
    ['p2', 'Test card 2: fix the typo in the report title?', ['Fix', 'Leave it'], 'The typo from the template is still there. The human decides whether to fix it.'],
    ['p3', 'Test card 3: settle on chart option A?', ['Keep A', 'Pick another'], 'The agent picked option A and added totals above the bars like option C. It asked to be told if another option is better.'],
  ],
};
async function freshCards(lang) {
  for (const c of open()) try { call('decision.ignore', { id: c.id }); } catch {}
  for (const n of NAMES) try { call('decision.flush', { sessionId: sess(n).sessionId }); } catch {}
  const ag = boardAgent({ env: ENV });
  const ids = [];
  for (const [who, q, options, why] of CARDS[lang]) { const c = await ag.ask(who, q, { options, ...(why ? { why } : {}) }); ids.push(c.id); await sleep(30); }
  return ids;
}

async function setup() {
  log(atrium('backend', 'start').trim().slice(0, 300));
  fs.mkdirSync(FOLDER, { recursive: true }); fs.writeFileSync(path.join(FOLDER, 'README.md'), '# mtask-p429-a\n');
  call('workspace.open', { path: FOLDER, select: true });
  for (const [key, value] of [['language', 'ko'], ['autoDecisions', false], ['todoTidyMode', 'off'], ['mergerMode', 'off'], ['sleepAfterMin', 0], ['sessionSleepAfterMin', 0]]) { try { call('settings.set', { key, value }); } catch (e) { log('set ' + key + ': ' + String(e.message).split('\n')[0]); } }
  const ag = boardAgent({ env: ENV });
  for (const n of NAMES) if (!sess(n)) await ag.lead(n, { cwd: FOLDER });
  check('판 세션 셋 ready', NAMES.every((n) => sess(n) && sess(n).state === 'ready'), call('session.list').map((s) => s.name + ':' + s.state));
}

// ---------- PC ----------
const R = (sel) => (pg) => pg.$$eval(sel, (xs) => xs.map((x) => { const r = x.getBoundingClientRect(); return { id: Number(x.dataset.id), y: Math.round(r.top * 10) / 10, h: Math.round(r.height * 10) / 10 }; }));
async function pcRound(page, lang) {
  call('settings.set', { key: 'language', value: lang }); await sleep(1500);
  const ids = await freshCards(lang);
  log(lang + ' cards ' + ids.join(','));
  const pill = '[data-role=decisions]';
  if (!(await page.$('[data-role=decisions-list]'))) { await page.click(pill); await sleep(800); }
  await page.waitForSelector('[data-role=decisions-list] [data-role=decision][data-id="' + ids[2] + '"]', { timeout: 15000 });
  await page.mouse.move(200, 300); await sleep(300);
  const items = R('[data-role=decisions-list] .mt-dc-item > [data-role=decision], [data-role=decisions-list] .mt-dc-item > [data-role=decision-gone]');
  const itemBox = (pg) => pg.$$eval('[data-role=decisions-list] .mt-dc-item', (xs) => xs.map((x) => { const r = x.getBoundingClientRect(); const c = x.querySelector('[data-id]'); return { id: c ? Number(c.dataset.id) : null, gone: !!x.querySelector('[data-role=decision-gone]'), held: !!x.querySelector('[data-role=decision-gone][data-state=held]'), y: Math.round(r.top * 10) / 10, h: Math.round(r.height * 10) / 10 }; }));
  const before = await itemBox(page);
  const at = (xs, id) => xs.find((x) => x.id === id);
  const optBox = async (id) => page.$eval('[data-role=decisions-list] [data-role=decision][data-id="' + id + '"] [data-action=decision-option]', (x) => { const r = x.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  const b2 = await optBox(ids[1]);
  await shot(page, 'pc-' + lang + '-1-before');
  // 첫 카드 첫 보기
  const o1 = await optBox(ids[0]);
  await page.mouse.move(o1.x, o1.y); await page.mouse.down(); await page.mouse.up();
  await waitFor(() => !open().some((c) => c.id === ids[0]), 10000);
  await sleep(400);
  const after1 = await itemBox(page);
  check('[' + lang + '] 첫 카드를 답한 뒤 둘째·셋째 카드 자리가 그대로', [ids[1], ids[2]].every((id) => at(before, id) && at(after1, id) && Math.abs(at(before, id).y - at(after1, id).y) < 0.6), { before, after1 });
  check('[' + lang + '] 첫 카드 자리에 같은 높이의 자리표', at(after1, ids[0]) && at(after1, ids[0]).gone && Math.abs(at(after1, ids[0]).h - at(before, ids[0]).h) < 0.6, { before: at(before, ids[0]), after: at(after1, ids[0]) });
  const undo1 = await page.$('[data-role=decision-gone][data-id="' + ids[0] + '"] [data-action=decision-undo]');
  check('[' + lang + '] 붙잡힌 답의 자리표에 되돌리기', !!undo1);
  await shot(page, 'pc-' + lang + '-2-gone');
  // 둘째 카드의 원래 자리(첫 보기)를 그대로 누른다 → 둘째 카드가 답해진다(셋째가 아니라)
  await page.mouse.move(b2.x, b2.y); await page.mouse.down(); await page.mouse.up();
  await waitFor(() => !open().some((c) => c.id === ids[1]), 10000);
  await sleep(400);
  const o = open();
  check('[' + lang + '] 둘째 자리를 누르면 둘째 카드가 답해지고 셋째 카드는 열린 채', !o.some((c) => c.id === ids[1]) && o.some((c) => c.id === ids[2]), o.map((c) => c.id));
  const after2 = await itemBox(page);
  check('[' + lang + '] 두 장을 끝내도 셋째 카드 자리가 그대로', Math.abs(at(before, ids[2]).y - at(after2, ids[2]).y) < 0.6, { before: at(before, ids[2]), after: at(after2, ids[2]) });
  await shot(page, 'pc-' + lang + '-3-two');
  // 둘째 카드 되돌리기 → 같은 자리로 돌아오고, 답은 세션에 가지 않는다
  await page.click('[data-role=decision-gone][data-id="' + ids[1] + '"] [data-action=decision-undo]');
  await waitFor(() => open().some((c) => c.id === ids[1]), 10000);
  await page.waitForSelector('[data-role=decisions-list] [data-role=decision][data-id="' + ids[1] + '"]', { timeout: 10000 });
  await sleep(500);
  const after3 = await itemBox(page);
  check('[' + lang + '] 되돌린 카드가 같은 자리로 돌아옴', at(after3, ids[1]) && !at(after3, ids[1]).gone && Math.abs(at(after3, ids[1]).y - at(before, ids[1]).y) < 0.6, { before: at(before, ids[1]), after: at(after3, ids[1]) });
  await shot(page, 'pc-' + lang + '-4-undone');
  const ans = CARDS[lang][1][2][0];
  check('[' + lang + '] 되돌린 답은 세션에 가지 않음(전달 없음)', !dOf('p2').some((d) => String(d.text || '').includes(ans)), dOf('p2').map((d) => String(d.text || '').slice(0, 60)));
  // 목록 밖 2초 → 자리표 접힘
  await page.mouse.move(1550, 950); await sleep(2600);
  const after4 = await itemBox(page);
  check('[' + lang + '] 포인터가 목록 밖에 2초 있으면 자리표가 접힘(P438: 붙잡힌 답의 자리표는 남는다)', !after4.some((x) => x.gone && !x.held), after4);
  await shot(page, 'pc-' + lang + '-5-collapsed');
  await page.keyboard.press('Escape'); await sleep(300);
}
async function pc() {
  const { app, page } = await launch({ log, env: { ...ENV }, args: ['--remote-debugging-port=' + DEBUG, ...AWAKE] });
  try {
    await page.setViewportSize({ width: 1440, height: 960 }).catch(() => {});
    await sleep(2500);
    for (const lang of ['ko', 'en']) await pcRound(page, lang);
  } finally { await closeApp(app); call('settings.set', { key: 'language', value: 'ko' }); }
}

// ---------- 휴대폰 ----------
const SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const pwDir = path.join(process.env.LOCALAPPDATA || '', 'ms-playwright');
const chromeExe = (() => { try { return fs.readdirSync(pwDir).filter((x) => /^chromium-\d+$/.test(x)).sort().reverse().map((x) => path.join(pwDir, x, 'chrome-win64', 'chrome.exe')).find((f) => fs.existsSync(f)); } catch { return null; } })();
async function phone() {
  const pw = await import('playwright');
  const toUrl = (p) => 'file:///' + p.replace(/\\/g, '/');
  const { startTsSim } = await import(toUrl(path.join(REPO, 'backend', 'tools', 'ts-sim-proxy.mjs')));
  const sim = startTsSim({ listen: SIM, target: Number(PORT), name: NAME, login: LOGIN, keepOrigin: true }); sim.cfg.ip = LAPTOP_A;
  await sim.ready;
  const browser = await pw.chromium.launch({ headless: true, ...(chromeExe ? { executablePath: chromeExe } : {}) });
  try {
    for (const lang of ['ko', 'en']) {
      call('settings.set', { key: 'language', value: lang });
      const ids = await freshCards(lang);
      const ctx = await browser.newContext({ viewport: { width: 393, height: 852 }, screen: { width: 393, height: 852 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: SAFARI, locale: lang === 'ko' ? 'ko-KR' : 'en-US', reducedMotion: 'reduce' });
      const pg = await ctx.newPage();
      const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
      await pg.goto('http://localhost:' + SIM + '/');
      await pg.waitForSelector('[data-role=pair]', { timeout: 30000 });
      await pg.fill('[data-field=pair-code]', call('device.code').code);
      await pg.click('[data-action=pair-submit]');
      await pg.waitForSelector('[data-role=mp-ready]', { state: 'attached', timeout: 60000 });
      await pg.waitForSelector('[data-role=mp-todo][data-id="' + ids[2] + '"]', { timeout: 20000 });
      await sleep(1000);
      const box = () => pg.$$eval('[data-role=mp-home] [data-role=mp-todo], [data-role=mp-home] [data-role=mp-todo-gone]', (xs) => xs.map((x) => { const r = x.getBoundingClientRect(); return { id: Number(x.dataset.id), gone: x.dataset.role === 'mp-todo-gone', held: x.dataset.state === 'held', y: Math.round(r.top * 10) / 10, h: Math.round(r.height * 10) / 10 }; }));
      const at = (xs, id) => xs.find((x) => x.id === id);
      await pg.evaluate((id) => document.querySelector('[data-role=mp-todo][data-id="' + id + '"]').scrollIntoView({ block: 'start' }), ids[0]);
      await sleep(400);
      const before = await box();
      await shot(pg, 'phone-' + lang + '-1-before');
      const b2 = await pg.$eval('[data-role=mp-todo][data-id="' + ids[1] + '"] [data-action=mp-todo-answer]', (x) => { const r = x.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
      await pg.tap('[data-role=mp-todo][data-id="' + ids[0] + '"] [data-action=mp-todo-answer]');
      await waitFor(() => !open().some((c) => c.id === ids[0]), 10000);
      await sleep(500);
      const after1 = await box();
      check('[phone ' + lang + '] 첫 카드를 답한 뒤 둘째·셋째 자리가 그대로, 같은 높이 자리표', [ids[1], ids[2]].every((id) => Math.abs(at(before, id).y - at(after1, id).y) < 0.6) && at(after1, ids[0]).gone && Math.abs(at(after1, ids[0]).h - at(before, ids[0]).h) < 0.6, { before, after1 });
      check('[phone ' + lang + '] 자리표에 되돌리기', !!(await pg.$('[data-role=mp-todo-gone][data-id="' + ids[0] + '"] [data-action=mp-todo-undo]')));
      await shot(pg, 'phone-' + lang + '-2-gone');
      await pg.touchscreen.tap(b2.x, b2.y);
      await waitFor(() => !open().some((c) => c.id === ids[1]), 10000);
      await sleep(300);
      const o = open();
      check('[phone ' + lang + '] 둘째 자리를 누르면 둘째 카드가 답해지고 셋째는 열린 채', !o.some((c) => c.id === ids[1]) && o.some((c) => c.id === ids[2]), o.map((c) => c.id));
      await shot(pg, 'phone-' + lang + '-3-two');
      await pg.tap('[data-role=mp-todo-gone][data-id="' + ids[1] + '"] [data-action=mp-todo-undo]');
      await waitFor(() => open().some((c) => c.id === ids[1]), 10000);
      await pg.waitForSelector('[data-role=mp-todo][data-id="' + ids[1] + '"]', { timeout: 10000 });
      await sleep(300);
      const after3 = await box();
      check('[phone ' + lang + '] 되돌린 카드가 같은 자리로', Math.abs(at(after3, ids[1]).y - at(before, ids[1]).y) < 0.6 && !at(after3, ids[1]).gone, { before: at(before, ids[1]), after: at(after3, ids[1]) });
      await shot(pg, 'phone-' + lang + '-4-undone');
      await sleep(2600);
      const after4 = await box();
      check('[phone ' + lang + '] 손을 뗀 뒤 2초면 자리표가 접힘(P438: 붙잡힌 답의 자리표는 남는다)', !after4.some((x) => x.gone && !x.held), after4);
      await shot(pg, 'phone-' + lang + '-5-collapsed');
      check('[phone ' + lang + '] 페이지 오류 없음', errs.length === 0, errs.slice(0, 3));
      await ctx.close();
    }
  } finally { await browser.close(); sim.close && sim.close(); call('settings.set', { key: 'language', value: 'ko' }); }
}

async function stop() {
  try { for (const c of open()) call('decision.ignore', { id: c.id }); } catch {}
  for (const n of NAMES) { try { if (sess(n)) log(atrium('kill', n, '--yes').trim().slice(0, 200)); } catch (e) { log('kill ' + n + ' ' + String(e.message).slice(0, 160)); } }
  await sleep(2000);
  try { log(atrium('terminal', 'stop', '--yes').trim().slice(0, 200)); } catch (e) { log('terminal stop ' + String(e.message).slice(0, 160)); }
  try { log(atrium('backend', 'stop').trim().slice(0, 200)); } catch (e) { log('backend stop ' + String(e.message).slice(0, 160)); }
}

if (WHAT === 'setup') await setup();
else if (WHAT === 'pc') await pc();
else if (WHAT === 'phone') await phone();
else if (WHAT === 'stop') await stop();
const fail = results.filter((r) => !r.ok);
fs.writeFileSync(path.join(OUT, WHAT + '-results.json'), JSON.stringify(results, null, 1));
log('결과 ' + (results.length - fail.length) + '/' + results.length);
process.exit(fail.length ? 1 : 0);
