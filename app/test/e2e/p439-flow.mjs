// P439 창 시험: 답한 카드는 칸째 사라지고 붙잡힌 답은 목록 위 붙잡힌 답 줄로(PC 할 일 목록·세션 맵 미니 창·휴대폰 홈, ko·en).
// - 답 직후: 답한 카드 칸이 없다(자리표 없음), 목록 맨 위 그 세션의 붙잡힌 답 줄에 [되돌리기][지금 보내기](되돌리기 왼쪽).
// - #964 불변식: 모양이 바뀐 직후(500ms 안) 같은 자리를 다시 눌러도 어느 카드·단추에도 닿지 않는다. 보호가 끝나면 누른다.
// - 지금 보내기: 두 번 눌러도 세션에 한 번만, 줄이 사라진다. 되돌리기: 카드가 목록에 돌아오고 답은 가지 않는다. 무시: 칸째 사라진다.
// - 세션 맵 미니 창: 답하면 창 위에 붙잡힌 답 줄 + 남은 카드, 되돌리면 카드, 보내면 창이 닫힌다.
// 판: 따로 띄운 개발용 판(atrium-dev-p439, 48131, backend/.dev)만. 창 원격 디버깅 9612, 휴대폰 흉내 프록시 48231. 한 번에 창·브라우저 하나.
// 실행: node app/test/e2e/p439-flow.mjs <setup|pc|map|phone|stop> [round]   결과는 워크트리의 experiments/p439/<round>/(저장소 밖).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const WHAT = process.argv[2] || 'pc';
const TAG = process.argv[3] || 'round-1';
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev');
const OUT = path.join(REPO, 'experiments', 'p439', TAG);
const BOARD = 'atrium-dev-p439', PORT = '48131', DEBUG = '9612', SIM = 48231;
const FOLDER = 'C:\\Workspace\\mtask-p439-a', CONVOS = 'C:\\Workspace\\mtask-p439-projects';
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_|MT_HERDR|CLAUDECODE$|CLAUDE_CODE_|CLAUDE_EFFORT|CLAUDE_PID$|CLAUDE_AGENT_SDK|ELECTRON_RUN_AS_NODE)/.test(k)) delete process.env[k];
process.env.MT_E2E_OUT = path.relative(path.join(REPO, 'experiments'), OUT);
const L = await import('./p59-lib.mjs');
const { NAME, LOGIN, LAPTOP_A } = L;
const ENV = {
  ATRIUM_TERMINAL_SESSION: BOARD, ATRIUM_HERDR_SESSION: BOARD, ATRIUM_PORT: PORT,
  ATRIUM_DATA_DIR: path.join(DEV, 'data'), ATRIUM_APP_USERDATA: path.join(DEV, 'app'),
  ATRIUM_CLAUDE_PROJECTS: CONVOS, ATRIUM_CLAUDE_DESKTOP: 'none', ATRIUM_ANSWER_LIST_MS: '600000', // card-replies: 붙잡은 답·자동 카드를 이 시험의 때에 맞춘다
  ATRIUM_TEST_PREFIX: 'mtask-p439-', ATRIUM_USAGE_PROBE: 'off',
  ATRIUM_TAILSCALE: path.join(REPO, 'app', 'test', 'e2e', 'p49-fake-tailscale.mjs'), P49_FAKE_TS_PORT: PORT,
  ATRIUM_WEB_HOSTS: NAME + ':' + SIM + ',localhost:' + SIM,
};
Object.assign(process.env, ENV);
fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(CONVOS, { recursive: true });
const { logger, sleep, launch, closeApp } = await import('./harness.mjs');
const { assertTestBoard } = await import('./p9-guard.mjs');
assertTestBoard(ENV, { root: DEV });
const { boardAgent } = await import('./lib/board-agent.mjs');

const log = logger('p439-' + WHAT + '-' + TAG);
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
  fs.mkdirSync(FOLDER, { recursive: true }); fs.writeFileSync(path.join(FOLDER, 'README.md'), '# mtask-p439-a\n');
  call('workspace.open', { path: FOLDER, select: true });
  for (const [key, value] of [['language', 'ko'], ['autoDecisions', false], ['todoTidyMode', 'off'], ['sleepAfterMin', 0], ['sessionSleepAfterMin', 0]]) { try { call('settings.set', { key, value }); } catch (e) { log('set ' + key + ': ' + String(e.message).split('\n')[0]); } }
  const ag = boardAgent({ env: ENV });
  for (const n of NAMES) if (!sess(n)) await ag.lead(n, { cwd: FOLDER });
  check('판 세션 셋 ready', NAMES.every((n) => sess(n) && sess(n).state === 'ready'), call('session.list').map((s) => s.name + ':' + s.state));
}

// ---------- 공통 ----------
let T0 = 0; // 이 회차 카드를 띄운 때(앞 회차가 남긴 같은 글의 전달은 세지 않는다)
const sentTo = (name, ans) => dOf(name).filter((d) => (d.createdAt || 0) >= T0 && String(d.text || '').includes(ans));
const heldOf = () => call('decision.list').held || {};
// 붙잡힌 답 줄 하나: 단추 차례·x, 잠김
async function heldInfo(pg, sel) {
  return pg.evaluate((sel) => { const el = document.querySelector(sel); if (!el) return null; const bs = [...el.querySelectorAll('button')]; const r = el.getBoundingClientRect(); return { state: el.dataset.state || null, n: Number(el.dataset.count), order: bs.map((x) => x.dataset.action), xs: bs.map((x) => Math.round(x.getBoundingClientRect().left)), dis: bs.some((x) => x.disabled), y: Math.round(r.top), text: el.textContent.slice(0, 200) }; }, sel);
}
// 버튼 가운데 좌표
const center = (pg, sel) => pg.$eval(sel, (el) => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
// 그 좌표에 있는 것(무엇이 눌릴 뻔했나 기록용)
const hitAt = (pg, p) => pg.evaluate(({ x, y }) => { const el = document.elementFromPoint(x, y); if (!el) return null; const b = el.closest('button'); const row = el.closest('[data-id]'); return { tag: el.tagName, action: b ? b.dataset.action || null : null, id: row ? row.dataset.id : null, role: row ? row.dataset.role : null }; }, p);

// ---------- PC ----------
async function pcRound(page, lang) {
  call('settings.set', { key: 'language', value: lang }); await sleep(1500);
  const ids = await freshCards(lang);
  log(lang + ' cards ' + ids.join(','));
  if (!(await page.$('[data-role=decisions-list]'))) { await page.click('[data-role=decisions]'); await sleep(800); }
  await page.waitForSelector('[data-role=decisions-list] [data-role=decision][data-id="' + ids[2] + '"]', { timeout: 15000 });
  await sleep(700); // 목록을 연 뒤 모양이 자리 잡을 때까지(보호 시간 넘김)
  const L = '[data-role=decisions-list] ';
  const cardSel = (id) => L + '[data-role=decision][data-id="' + id + '"]';
  const optOf = (id) => cardSel(id) + ' [data-action=decision-option]';
  const heldSel = (n) => L + '[data-role=decision-held][data-session="' + sess(n).sessionId + '"]';
  await shot(page, 'pc-' + lang + '-0-before');
  // 1) 첫 카드 답 → 칸째 사라지고 맨 위 붙잡힌 답 줄. 곧바로 같은 자리를 다시 누른다(#964)
  const P = await center(page, optOf(ids[0]));
  await page.mouse.click(P.x, P.y);
  await page.waitForFunction((sel) => !document.querySelector(sel), cardSel(ids[0]), { timeout: 10000, polling: 'raf' });
  const settling = await page.$eval(L + '[data-role=decision-flow]', (el) => el.dataset.settling === '1').catch(() => null);
  // 올라온 다음 카드의 첫 보기 단추를 곧바로 누른다(사람이 같은 자리를 다시 누른 것과 같다: 그 자리에 무엇이 오든 보호 안이면 닿지 않아야 한다)
  const Q = await center(page, optOf(ids[1]));
  const hit = await hitAt(page, Q);
  await page.mouse.click(Q.x, Q.y);
  await page.mouse.click(P.x, P.y);
  await sleep(700);
  const openIds = open().map((c) => c.id);
  check('[' + lang + '] #964 불변식: 모양이 바뀐 직후의 누름(다음 카드의 보기 단추, 같은 자리)은 아무 카드·단추에 닿지 않음', settling === true && hit && hit.action === 'decision-option' && openIds.includes(ids[1]) && openIds.includes(ids[2]) && !openIds.includes(ids[0]) && (heldOf()[sess('p1').sessionId] || 0) === 1, { hit, settling, openIds });
  check('[' + lang + '] 보호가 끝나면 흐림이 풀림', await page.$eval(L + '[data-role=decision-flow]', (el) => !el.dataset.settling));
  check('[' + lang + '] 답한 카드 칸이 없다(자리표 없음)', !(await page.$(cardSel(ids[0]))) && !(await page.$(L + '[data-role=decision-gone]')));
  const h1 = await heldInfo(page, heldSel('p1'));
  const firstItem = await page.$eval(L + '.mt-dc-item', (el) => !!el.querySelector('[data-role=decision-held]'));
  check('[' + lang + '] 목록 맨 위 붙잡힌 답 줄에 [되돌리기][지금 보내기](되돌리기 왼쪽)', h1 && firstItem && h1.order.join() === 'decision-undo,decision-flush' && h1.xs[0] < h1.xs[1] && !h1.dis, h1);
  await page.mouse.move(200, 300); await sleep(200);
  await shot(page, 'pc-' + lang + '-1-answered');
  // 2) 지금 보내기(두 번 눌러도 한 번)
  const ans0 = CARDS[lang][0][2][0];
  await page.dblclick(heldSel('p1') + ' [data-action=decision-flush]');
  await waitFor(() => sentTo('p1', ans0).length > 0, 10000);
  await sleep(1200);
  check('[' + lang + '] 지금 보내기는 한 번만 넣음(두 번 눌러도 전달 하나)', sentTo('p1', ans0).length === 1, dOf('p1').map((d) => String(d.text || '').slice(0, 60)));
  check('[' + lang + '] 보낸 뒤 붙잡힌 답 줄이 사라짐', !(await page.$(heldSel('p1'))));
  await shot(page, 'pc-' + lang + '-2-sent');
  // 3) 둘째 카드 답 → 되돌리기 → 카드가 목록에, 답은 가지 않음
  await page.click(optOf(ids[1]));
  await waitFor(() => !open().some((c) => c.id === ids[1]), 10000);
  await page.waitForSelector(heldSel('p2'), { timeout: 10000 });
  await sleep(700);
  await shot(page, 'pc-' + lang + '-3-answered2');
  await page.click(heldSel('p2') + ' [data-action=decision-undo]');
  await waitFor(() => open().some((c) => c.id === ids[1]), 10000);
  await page.waitForSelector(cardSel(ids[1]), { timeout: 10000 });
  await sleep(700);
  check('[' + lang + '] 되돌리면 카드가 목록에 돌아오고 줄이 사라짐', !!(await page.$(cardSel(ids[1]))) && !(await page.$(heldSel('p2'))));
  check('[' + lang + '] 되돌린 답은 넣지 않음', sentTo('p2', CARDS[lang][1][2][0]).length === 0);
  await shot(page, 'pc-' + lang + '-4-undone');
  // 4) 무시 → 칸째 사라짐(자리표·줄 없음)
  await page.click(cardSel(ids[2]) + ' [data-action=decision-ignore]');
  await waitFor(() => !open().some((c) => c.id === ids[2]), 10000);
  await sleep(700);
  check('[' + lang + '] 무시한 카드는 칸째 사라짐', !(await page.$(cardSel(ids[2]))) && !(await page.$(L + '[data-role=decision-gone]')) && !(await page.$(heldSel('p3'))));
  await shot(page, 'pc-' + lang + '-5-ignored');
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
  const openPop = async () => { for (let i = 0; i < 2 && !(await page.$(pop)); i++) { await page.click('[data-role="mission"] .mt-ta-card[data-name="p3"]'); await sleep(700); } };
  await openPop();
  const pinfo = () => page.evaluate((sel) => { const p = document.querySelector(sel); if (!p) return null; return { key: p.dataset.key || null, count: Number(p.dataset.count), held: p.dataset.held || null, page: (p.querySelector('[data-role=map-todo-page]') || {}).textContent || null, cards: [...p.querySelectorAll('[data-role=decision]')].map((x) => Number(x.dataset.id)) }; }, pop);
  const p0 = await pinfo();
  check('[map ' + lang + '] 미니 창(p3, 카드 둘)', p0 && p0.count === 2 && p0.key === 'd:' + ids[0], p0);
  await sleep(600);
  await shot(page, 'map-' + lang + '-0-before');
  await page.click(pop + ' [data-action=decision-option]');
  await waitFor(() => !open().some((c) => c.id === ids[0]), 10000);
  await sleep(800);
  const p1 = await pinfo();
  const h1 = await heldInfo(page, pop + ' [data-role=decision-held]');
  check('[map ' + lang + '] 답하면 창 위에 붙잡힌 답 줄 [되돌리기][지금 보내기] + 남은 카드', p1 && p1.held === '1' && p1.cards.join() === String(ids[1]) && h1 && h1.order.join() === 'decision-undo,decision-flush' && h1.xs[0] < h1.xs[1], { p1, h1 });
  await shot(page, 'map-' + lang + '-1-answered');
  await page.click(pop + ' [data-action=decision-undo]');
  await waitFor(() => open().some((c) => c.id === ids[0]), 10000);
  await sleep(800);
  const p2 = await pinfo();
  const ans = MAPCARDS[lang][0][2][0];
  check('[map ' + lang + '] 되돌리면 줄이 사라지고 카드가 돌아옴(1/2)', p2 && !p2.held && p2.key === 'd:' + ids[0] && p2.cards.join() === String(ids[0]), p2);
  check('[map ' + lang + '] 되돌린 답은 넣지 않음', sentTo('p3', ans).length === 0);
  await shot(page, 'map-' + lang + '-2-undone');
  await page.click(pop + ' [data-action=decision-option]');
  await waitFor(() => !open().some((c) => c.id === ids[0]), 10000);
  await sleep(800);
  await page.dblclick(pop + ' [data-action=decision-flush]');
  await waitFor(() => sentTo('p3', ans).length > 0, 10000);
  await sleep(1500);
  check('[map ' + lang + '] 지금 보내기는 한 번만 넣음', sentTo('p3', ans).length === 1, dOf('p3').map((d) => String(d.text || '').slice(0, 60)));
  check('[map ' + lang + '] 보내면 창이 닫힘', !(await page.$(pop)));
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
      await pg.evaluate((id) => document.querySelector('[data-role=mp-todo][data-id="' + id + '"]').scrollIntoView({ block: 'start' }), ids[0]);
      await sleep(1200);
      await shot(pg, 'phone-' + lang + '-0-before');
      const cardSel = (id) => '[data-role=mp-todo][data-id="' + id + '"]';
      const heldSel = (n) => '[data-role=mp-held-answers][data-session="' + sess(n).sessionId + '"]';
      // 1) 답 → 칸째 사라짐, 맨 위 붙잡힌 답 줄. 곧바로 같은 자리를 다시 누른다(#964)
      const P = await center(pg, cardSel(ids[0]) + ' [data-action=mp-todo-answer]');
      await pg.touchscreen.tap(P.x, P.y);
      await pg.waitForFunction((sel) => !document.querySelector(sel), cardSel(ids[0]), { timeout: 10000, polling: 'raf' });
      const settling = await pg.$eval('[data-role=mp-todo-flow]', (el) => el.dataset.settling === '1').catch(() => null);
      const Q = await center(pg, cardSel(ids[1]) + ' [data-action=mp-todo-answer]');
      const hit = await hitAt(pg, Q);
      await pg.touchscreen.tap(Q.x, Q.y);
      await pg.touchscreen.tap(P.x, P.y);
      await sleep(800);
      const openIds = open().map((c) => c.id);
      check('[phone ' + lang + '] #964 불변식: 모양이 바뀐 직후의 누름(다음 카드의 보기 단추, 같은 자리)은 닿지 않음', settling === true && hit && hit.action === 'mp-todo-answer' && openIds.includes(ids[1]) && openIds.includes(ids[2]) && !openIds.includes(ids[0]) && (heldOf()[sess('p1').sessionId] || 0) === 1, { hit, settling, openIds });
      const h1 = await heldInfo(pg, heldSel('p1'));
      check('[phone ' + lang + '] 답한 카드 칸이 없고 맨 위 붙잡힌 답 줄에 [되돌리기][지금 보내기]', !(await pg.$(cardSel(ids[0]))) && h1 && h1.order.join() === 'mp-todo-undo,mp-todo-send' && h1.xs[0] < h1.xs[1] && !h1.dis, h1);
      await pg.evaluate((sel) => document.querySelector(sel).scrollIntoView({ block: 'center' }), heldSel('p1'));
      await sleep(300);
      await shot(pg, 'phone-' + lang + '-1-answered');
      const ans0 = CARDS[lang][0][2][0];
      await pg.tap(heldSel('p1') + ' [data-action=mp-todo-send]');
      await pg.tap(heldSel('p1') + ' [data-action=mp-todo-send]', { timeout: 1500 }).catch(() => log('둘째 누르기: 단추가 잠겼거나 사라짐'));
      await waitFor(() => sentTo('p1', ans0).length > 0, 10000);
      await sleep(1200);
      check('[phone ' + lang + '] 지금 보내기는 한 번만 넣고 줄이 사라짐', sentTo('p1', ans0).length === 1 && !(await pg.$(heldSel('p1'))), dOf('p1').map((d) => String(d.text || '').slice(0, 60)));
      await shot(pg, 'phone-' + lang + '-2-sent');
      await pg.tap(cardSel(ids[1]) + ' [data-action=mp-todo-answer]');
      await waitFor(() => !open().some((c) => c.id === ids[1]), 10000);
      await pg.waitForSelector(heldSel('p2'), { timeout: 10000 });
      await sleep(800);
      await pg.tap(heldSel('p2') + ' [data-action=mp-todo-undo]');
      await waitFor(() => open().some((c) => c.id === ids[1]), 10000);
      await pg.waitForSelector(cardSel(ids[1]), { timeout: 10000 });
      await sleep(600);
      check('[phone ' + lang + '] 되돌리면 카드가 돌아오고 줄이 사라짐, 답은 넣지 않음', !!(await pg.$(cardSel(ids[1]))) && !(await pg.$(heldSel('p2'))) && sentTo('p2', CARDS[lang][1][2][0]).length === 0);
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
