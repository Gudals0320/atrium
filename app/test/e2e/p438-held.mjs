// P438 창 시험: 할 일 카드에 답한 자리의 [되돌리기][지금 보내기](PC 할 일 목록·세션 맵 미니 창·휴대폰 홈, ko·en).
// - 답 직후: 붙잡힌 답의 자리표에 두 단추(되돌리기 왼쪽, 지금 보내기 오른쪽), 아래 카드 자리 그대로, 포인터가 목록 밖에 2초 있어도 접히지 않는다.
// - 지금 보내기: 두 번 눌러도 세션에 한 번만 들어가고, 자리표는 "세션에 보냄"(단추 없음). 되돌리기: 카드가 같은 자리로 돌아오고 답은 가지 않는다.
// - 세션 맵 미니 창: 답한 카드 자리에 같은 자리표(1/n 그대로), 되돌리면 카드, 보내면 창이 닫힌다.
// 판: 따로 띄운 개발용 판(atrium-dev-p438, 48130, backend/.dev)만. 창 원격 디버깅 9611, 휴대폰 흉내 프록시 48230. 한 번에 창·브라우저 하나.
// 실행: node app/test/e2e/p438-held.mjs <setup|pc|map|phone|stop> [round]   결과는 워크트리의 experiments/p438/<round>/(저장소 밖).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const WHAT = process.argv[2] || 'pc';
const TAG = process.argv[3] || 'round-1';
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev');
const OUT = path.join(REPO, 'experiments', 'p438', TAG);
const BOARD = 'atrium-dev-p438', PORT = '48130', DEBUG = '9611', SIM = 48230;
const FOLDER = 'C:\\Workspace\\mtask-p438-a', CONVOS = 'C:\\Workspace\\mtask-p438-projects';
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_|MT_HERDR|CLAUDECODE$|CLAUDE_CODE_|CLAUDE_EFFORT|CLAUDE_PID$|CLAUDE_AGENT_SDK|ELECTRON_RUN_AS_NODE)/.test(k)) delete process.env[k];
process.env.MT_E2E_OUT = path.relative(path.join(REPO, 'experiments'), OUT);
const L = await import('./p59-lib.mjs');
const { NAME, LOGIN, LAPTOP_A } = L;
const ENV = {
  ATRIUM_TERMINAL_SESSION: BOARD, ATRIUM_HERDR_SESSION: BOARD, ATRIUM_PORT: PORT,
  ATRIUM_DATA_DIR: path.join(DEV, 'data'), ATRIUM_APP_USERDATA: path.join(DEV, 'app'),
  ATRIUM_CLAUDE_PROJECTS: CONVOS, ATRIUM_CLAUDE_DESKTOP: 'none', ATRIUM_TEST_PREFIX: 'mtask-p438-', ATRIUM_USAGE_PROBE: 'off',
  ATRIUM_TAILSCALE: path.join(REPO, 'app', 'test', 'e2e', 'p49-fake-tailscale.mjs'), P49_FAKE_TS_PORT: PORT,
  ATRIUM_WEB_HOSTS: NAME + ':' + SIM + ',localhost:' + SIM,
};
Object.assign(process.env, ENV);
fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(CONVOS, { recursive: true });
const { logger, sleep, launch, closeApp } = await import('./harness.mjs');
const { assertTestBoard } = await import('./p9-guard.mjs');
assertTestBoard(ENV, { root: DEV });
const { boardAgent } = await import('./lib/board-agent.mjs');

const log = logger('p438-' + WHAT + '-' + TAG);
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
// 세션 맵 미니 창: 한 세션(p3)에 카드 둘(첫 답은 남은 카드 때문에 붙잡힌다)
const MAPCARDS = {
  ko: [['p3', '맵 카드 1: 시험 브랜치를 지울까요?', ['지운다', '남긴다'], null], ['p3', '맵 카드 2: 로그를 묶어 둘까요?', ['묶는다', '그대로'], null]],
  en: [['p3', 'Map card 1: delete the test branch?', ['Delete', 'Keep'], null], ['p3', 'Map card 2: bundle the logs?', ['Bundle', 'Leave'], null]],
};
async function freshCards(lang, set = CARDS) {
  T0 = Date.now();
  for (const c of open()) try { call('decision.ignore', { id: c.id }); } catch {}
  for (const n of NAMES) try { call('decision.flush', { sessionId: sess(n).sessionId }); } catch {}
  const ag = boardAgent({ env: ENV });
  const ids = [];
  for (const [who, q, options, why] of set[lang]) { const c = await ag.ask(who, q, { options, ...(why ? { why } : {}) }); ids.push(c.id); await sleep(30); }
  return ids;
}

async function setup() {
  log(atrium('backend', 'start').trim().slice(0, 300));
  fs.mkdirSync(FOLDER, { recursive: true }); fs.writeFileSync(path.join(FOLDER, 'README.md'), '# mtask-p438-a\n');
  call('workspace.open', { path: FOLDER, select: true });
  for (const [key, value] of [['language', 'ko'], ['autoDecisions', false], ['todoTidyMode', 'off'], ['mergerMode', 'off'], ['sleepAfterMin', 0], ['sessionSleepAfterMin', 0]]) { try { call('settings.set', { key, value }); } catch (e) { log('set ' + key + ': ' + String(e.message).split('\n')[0]); } }
  const ag = boardAgent({ env: ENV });
  for (const n of NAMES) if (!sess(n)) await ag.lead(n, { cwd: FOLDER });
  check('판 세션 셋 ready', NAMES.every((n) => sess(n) && sess(n).state === 'ready'), call('session.list').map((s) => s.name + ':' + s.state));
}

// ---------- PC ----------
async function stubInfo(pg, sel) {
  return pg.evaluate((sel) => { const el = document.querySelector(sel); if (!el) return null; const bs = [...el.querySelectorAll('button')]; return { state: el.dataset.state || null, undo: el.dataset.undo || null, order: bs.map((x) => x.dataset.action), xs: bs.map((x) => Math.round(x.getBoundingClientRect().left)), dis: bs.some((x) => x.disabled), text: el.textContent.slice(0, 160) }; }, sel);
}
let T0 = 0; // 이 회차 카드를 띄운 때(앞 회차·실패한 시험이 남긴 같은 글의 전달은 세지 않는다)
const sentTo = (name, ans) => dOf(name).filter((d) => (d.createdAt || 0) >= T0 && String(d.text || '').includes(ans));
async function pcRound(page, lang) {
  call('settings.set', { key: 'language', value: lang }); await sleep(1500);
  const ids = await freshCards(lang);
  log(lang + ' cards ' + ids.join(','));
  if (!(await page.$('[data-role=decisions-list]'))) { await page.click('[data-role=decisions]'); await sleep(800); }
  await page.waitForSelector('[data-role=decisions-list] [data-role=decision][data-id="' + ids[2] + '"]', { timeout: 15000 });
  await page.mouse.move(200, 300); await sleep(300);
  const itemBox = (pg) => pg.$$eval('[data-role=decisions-list] .mt-dc-item', (xs) => xs.map((x) => { const r = x.getBoundingClientRect(); const c = x.querySelector('[data-id]'); return { id: c ? Number(c.dataset.id) : null, gone: !!x.querySelector('[data-role=decision-gone]'), y: Math.round(r.top * 10) / 10, h: Math.round(r.height * 10) / 10 }; }));
  const at = (xs, id) => xs.find((x) => x.id === id);
  const optOf = (id) => '[data-role=decisions-list] [data-role=decision][data-id="' + id + '"] [data-action=decision-option]';
  const stubSel = (id) => '[data-role=decisions-list] [data-role=decision-gone][data-id="' + id + '"]';
  const before = await itemBox(page);
  await shot(page, 'pc-' + lang + '-0-before');
  // 1) 첫 카드 답 → 자리표에 [되돌리기][지금 보내기]
  await page.click(optOf(ids[0]));
  await waitFor(() => !open().some((c) => c.id === ids[0]), 10000);
  await sleep(500);
  const s1 = await stubInfo(page, stubSel(ids[0]));
  check('[' + lang + '] 답 직후 자리표에 두 단추(되돌리기 왼쪽, 지금 보내기 오른쪽)', s1 && s1.state === 'held' && s1.order.join() === 'decision-undo,decision-gone-send' && s1.xs[0] < s1.xs[1] && !s1.dis, s1);
  const after1 = await itemBox(page);
  check('[' + lang + '] 아래 카드 자리 그대로, 자리표는 같은 높이', [ids[1], ids[2]].every((id) => Math.abs(at(before, id).y - at(after1, id).y) < 0.6) && Math.abs(at(after1, ids[0]).h - at(before, ids[0]).h) < 0.6, { before, after1 });
  check('[' + lang + '] 자리표가 있는 세션의 모은 답 줄을 따로 띄우지 않음(목록이 밀리지 않게)', !(await page.$('[data-role=decisions-list] [data-role=decision-held][data-session="' + sess('p1').sessionId + '"]')));
  await page.mouse.move(200, 300); await sleep(200);
  await shot(page, 'pc-' + lang + '-1-answered');
  // 2) 포인터가 목록 밖에 2초 → 단추 있는 자리표는 남는다
  await page.mouse.move(1400, 940); await sleep(2700);
  check('[' + lang + '] 목록 밖 2초에도 단추 있는 자리표는 접히지 않음', !!(await stubInfo(page, stubSel(ids[0]))));
  // 3) 지금 보내기(두 번 눌러도 한 번)
  const ans0 = CARDS[lang][0][2][0];
  await page.dblclick(stubSel(ids[0]) + ' [data-action=decision-gone-send]');
  await waitFor(() => sentTo('p1', ans0).length > 0, 10000);
  await sleep(1200);
  const s2 = await stubInfo(page, stubSel(ids[0]));
  check('[' + lang + '] 지금 보내기 뒤 자리표는 "세션에 보냄", 단추 없음', s2 && s2.state === 'sent' && s2.order.length === 0, s2);
  check('[' + lang + '] 지금 보내기는 한 번만 넣음(두 번 눌러도 전달 하나)', sentTo('p1', ans0).length === 1, dOf('p1').map((d) => String(d.text || '').slice(0, 60)));
  const after2 = await itemBox(page);
  check('[' + lang + '] 보낸 뒤에도 아래 카드 자리 그대로', [ids[1], ids[2]].every((id) => Math.abs(at(before, id).y - at(after2, id).y) < 0.6), after2);
  await page.mouse.move(200, 300); await sleep(200);
  await shot(page, 'pc-' + lang + '-2-sent');
  // 4) 둘째 카드 답 → 되돌리기 → 같은 자리로, 답은 가지 않음
  await page.click(optOf(ids[1]));
  await waitFor(() => !open().some((c) => c.id === ids[1]), 10000);
  await sleep(500);
  await shot(page, 'pc-' + lang + '-3-answered2');
  await page.click(stubSel(ids[1]) + ' [data-action=decision-undo]');
  await waitFor(() => open().some((c) => c.id === ids[1]), 10000);
  await page.waitForSelector('[data-role=decisions-list] [data-role=decision][data-id="' + ids[1] + '"]', { timeout: 10000 });
  await sleep(500);
  const after3 = await itemBox(page);
  check('[' + lang + '] 되돌린 카드가 같은 자리로', at(after3, ids[1]) && !at(after3, ids[1]).gone && Math.abs(at(after3, ids[1]).y - at(before, ids[1]).y) < 0.6, at(after3, ids[1]));
  check('[' + lang + '] 되돌린 답은 넣지 않음', sentTo('p2', CARDS[lang][1][2][0]).length === 0);
  await shot(page, 'pc-' + lang + '-4-undone');
  // 5) 보낸 자리표는 목록 밖 2초에 접힘
  await page.mouse.move(1400, 940); await sleep(2700);
  check('[' + lang + '] 보낸 자리표는 목록 밖 2초에 접힘', !(await page.$(stubSel(ids[0]))));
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

// ---------- 세션 맵 미니 창 ----------
async function mapRound(page, lang) {
  call('settings.set', { key: 'language', value: lang }); await sleep(1500);
  const ids = await freshCards(lang, MAPCARDS);
  log(lang + ' map cards ' + ids.join(','));
  if (!(await page.evaluate(() => !!window.__mt.getState().missionOpen))) { await page.click('[data-role=sessions-pill]'); await sleep(1500); }
  await page.waitForSelector('[data-role="mission"] .mt-ta-card[data-name="p3"]', { timeout: 20000 }); await sleep(800);
  await page.evaluate(() => { const L = window.__mtTa.lay(); const hit = [...L.cards.entries()].find(([, b]) => b.node.name === 'p3'); window.__mtTa.flyTo(hit[0], 1); });
  await sleep(900);
  const pop = '[data-role=map-todo-pop]';
  const openPop = async () => { if (!(await page.$(pop))) { await page.click('[data-role="mission"] .mt-ta-card[data-name="p3"]'); await sleep(600); } if (!(await page.$(pop))) { await page.click('[data-role="mission"] .mt-ta-card[data-name="p3"]'); await sleep(600); } };
  await openPop();
  const pinfo = () => page.evaluate((sel) => { const p = document.querySelector(sel); if (!p) return null; const r = p.getBoundingClientRect(); return { key: p.dataset.key, count: Number(p.dataset.count), page: (p.querySelector('[data-role=map-todo-page]') || {}).textContent || null, x: Math.round(r.left), y: Math.round(r.top), h: Math.round(r.height) }; }, pop);
  const p0 = await pinfo();
  check('[map ' + lang + '] 미니 창(p3, 카드 둘)', p0 && p0.count === 2 && p0.key === 'd:' + ids[0], p0);
  await shot(page, 'map-' + lang + '-0-before');
  await page.click(pop + ' [data-action=decision-option]');
  await waitFor(() => !open().some((c) => c.id === ids[0]), 10000);
  await sleep(600);
  const p1 = await pinfo();
  const s1 = await stubInfo(page, pop + ' [data-role=decision-gone][data-id="' + ids[0] + '"]');
  check('[map ' + lang + '] 답 직후 창이 열린 채 같은 자리(1/2)에 자리표와 두 단추', p1 && p1.key === 'd:' + ids[0] && p1.page === '1/2' && s1 && s1.state === 'held' && s1.order.join() === 'decision-undo,decision-gone-send' && s1.xs[0] < s1.xs[1], { p1, s1 });
  await shot(page, 'map-' + lang + '-1-answered');
  // 되돌리기 → 카드가 같은 자리
  await page.click(pop + ' [data-action=decision-undo]');
  await waitFor(() => open().some((c) => c.id === ids[0]), 10000);
  await sleep(600);
  const p2 = await pinfo();
  check('[map ' + lang + '] 되돌리면 창에 카드가 돌아옴(1/2)', p2 && p2.key === 'd:' + ids[0] && !!(await page.$(pop + ' [data-role=decision][data-id="' + ids[0] + '"]')), p2);
  const ans = MAPCARDS[lang][0][2][0];
  check('[map ' + lang + '] 되돌린 답은 넣지 않음', sentTo('p3', ans).length === 0);
  await shot(page, 'map-' + lang + '-2-undone');
  // 다시 답 → 지금 보내기 → 한 번만 들어가고 창이 닫힌다(남은 카드는 배지로)
  await page.click(pop + ' [data-action=decision-option]');
  await waitFor(() => !open().some((c) => c.id === ids[0]), 10000);
  await sleep(500);
  await page.dblclick(pop + ' [data-action=decision-gone-send]');
  await waitFor(() => sentTo('p3', ans).length > 0, 10000);
  await sleep(1200);
  check('[map ' + lang + '] 지금 보내기는 한 번만 넣음', sentTo('p3', ans).length === 1, dOf('p3').map((d) => String(d.text || '').slice(0, 60)));
  check('[map ' + lang + '] 보내면 자리표가 빠지고 창이 닫힘', !(await page.$(pop)));
  await shot(page, 'map-' + lang + '-3-sent');
  await openPop();
  const p3 = await pinfo();
  check('[map ' + lang + '] 다시 누르면 남은 카드 하나', p3 && p3.count === 1 && p3.key === 'd:' + ids[1], p3);
  await page.keyboard.press('Escape'); await sleep(300);
}
async function map() {
  const { app, page } = await launch({ log, env: { ...ENV }, args: ['--remote-debugging-port=' + DEBUG, ...AWAKE] });
  try {
    await page.setViewportSize({ width: 1440, height: 960 }).catch(() => {});
    await page.waitForFunction(() => window.__mt && window.__mt.getState().boardLoaded, null, { timeout: 60000 }); await sleep(2500);
    for (const lang of ['ko', 'en']) await mapRound(page, lang);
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
      const box = () => pg.$$eval('[data-role=mp-home] [data-role=mp-todo], [data-role=mp-home] [data-role=mp-todo-gone]', (xs) => xs.map((x) => { const r = x.getBoundingClientRect(); return { id: Number(x.dataset.id), gone: x.dataset.role === 'mp-todo-gone', y: Math.round(r.top * 10) / 10, h: Math.round(r.height * 10) / 10 }; }));
      const at = (xs, id) => xs.find((x) => x.id === id);
      await pg.evaluate((id) => document.querySelector('[data-role=mp-todo][data-id="' + id + '"]').scrollIntoView({ block: 'start' }), ids[0]);
      await sleep(400);
      const before = await box();
      await shot(pg, 'phone-' + lang + '-0-before');
      const gsel = (id) => '[data-role=mp-todo-gone][data-id="' + id + '"]';
      await pg.tap('[data-role=mp-todo][data-id="' + ids[0] + '"] [data-action=mp-todo-answer]');
      await waitFor(() => !open().some((c) => c.id === ids[0]), 10000);
      await sleep(700);
      const s1 = await stubInfo(pg, gsel(ids[0]));
      check('[phone ' + lang + '] 답 직후 자리표에 두 단추(되돌리기 왼쪽, 지금 보내기 오른쪽)', s1 && s1.state === 'held' && s1.order.join() === 'mp-todo-undo,mp-todo-send' && s1.xs[0] < s1.xs[1] && !s1.dis, s1);
      const after1 = await box();
      check('[phone ' + lang + '] 아래 카드 자리 그대로, 같은 높이 자리표', [ids[1], ids[2]].every((id) => Math.abs(at(before, id).y - at(after1, id).y) < 0.6) && Math.abs(at(after1, ids[0]).h - at(before, ids[0]).h) < 0.6, { before, after1 });
      await shot(pg, 'phone-' + lang + '-1-answered');
      await sleep(2600);
      check('[phone ' + lang + '] 손을 떼고 2초가 지나도 단추 있는 자리표는 남음', !!(await stubInfo(pg, gsel(ids[0]))));
      const ans0 = CARDS[lang][0][2][0];
      await pg.tap(gsel(ids[0]) + ' [data-action=mp-todo-send]');
      await pg.tap(gsel(ids[0]) + ' [data-action=mp-todo-send]', { timeout: 1500 }).catch(() => log('둘째 누르기: 단추가 잠겼거나 사라짐'));
      await waitFor(() => sentTo('p1', ans0).length > 0, 10000);
      await sleep(300);
      const s2 = await stubInfo(pg, gsel(ids[0]));
      await shot(pg, 'phone-' + lang + '-2-sent');
      await sleep(900);
      check('[phone ' + lang + '] 지금 보내기 뒤 "세션에 보냄"(단추 없음) 또는 손을 뗀 2초 뒤 접힘', !s2 || (s2.state === 'sent' && s2.order.length === 0), s2);
      check('[phone ' + lang + '] 지금 보내기는 한 번만 넣음', sentTo('p1', ans0).length === 1, dOf('p1').map((d) => String(d.text || '').slice(0, 60)));
      await shot(pg, 'phone-' + lang + '-2-sent');
      const mid = await box(); // 보낸 자리표가 접히거나 위에 응답 필요 카드가 끼면 자리가 바뀐다 → 되돌리기 직전 자리와 견준다
      await pg.tap('[data-role=mp-todo][data-id="' + ids[1] + '"] [data-action=mp-todo-answer]');
      await waitFor(() => !open().some((c) => c.id === ids[1]), 10000);
      await sleep(500);
      const mid2 = await box();
      await pg.tap(gsel(ids[1]) + ' [data-action=mp-todo-undo]');
      await waitFor(() => open().some((c) => c.id === ids[1]), 10000);
      await pg.waitForSelector('[data-role=mp-todo][data-id="' + ids[1] + '"]', { timeout: 10000 });
      await sleep(400);
      const after3 = await box();
      check('[phone ' + lang + '] 되돌린 카드가 같은 자리로(답하기 전·자리표와 같은 자리)', Math.abs(at(after3, ids[1]).y - at(mid2, ids[1]).y) < 0.6 && Math.abs(at(mid2, ids[1]).y - at(mid, ids[1]).y) < 0.6 && !at(after3, ids[1]).gone, { mid: at(mid, ids[1]), stub: at(mid2, ids[1]), after: at(after3, ids[1]) });
      check('[phone ' + lang + '] 되돌린 답은 넣지 않음', sentTo('p2', CARDS[lang][1][2][0]).length === 0);
      await shot(pg, 'phone-' + lang + '-3-undone');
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
else if (WHAT === 'map') await map();
else if (WHAT === 'phone') await phone();
else if (WHAT === 'stop') await stop();
const fail = results.filter((r) => !r.ok);
fs.writeFileSync(path.join(OUT, WHAT + '-results.json'), JSON.stringify(results, null, 1));
log('결과 ' + (results.length - fail.length) + '/' + results.length);
process.exit(fail.length ? 1 : 0);
