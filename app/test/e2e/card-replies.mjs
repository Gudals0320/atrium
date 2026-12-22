// 할 일 카드 답과 알림(2026-12-22) 창 시험: 쉬는 세션에 준 답은 스스로 곧 가고(잇따른 답은 한 글), 일하는 세션이면 그 턴이 끝나면 간다.
// 에이전트가 남긴 카드는 창을 안 볼 때 Windows 알림을 카드마다 한 번 띄우고, 누르면 할 일 목록이 그 카드에서 열린다(창이 없으면 트레이가 같은 일을 한다).
// 판: 따로 띄운 개발용 판(atrium-dev-card-replies, 47835, backend/.dev)만. 창 원격 디버깅 9635, 휴대폰 흉내 프록시 48335. 카드는 haiku 리드 신원(lib/board-agent.mjs)으로 만든다.
// tray 단계는 진짜 Windows 알림을 한두 개 띄운다.
// 실행: node app/test/e2e/card-replies.mjs <setup|live|pc|tray|phone|empty|stop>   결과는 워크트리의 experiments/card-replies/(저장소 밖).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const WHAT = process.argv[2] || 'pc';
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev');
const OUT = path.join(REPO, 'experiments', 'card-replies');
const BOARD = 'atrium-dev-card-replies', PORT = '47835', DEBUG = '9635', SIM = 48335;
const FOLDER = 'C:\\Workspace\\mtask-cardreplies-a', CONVOS = 'C:\\Workspace\\mtask-cardreplies-projects';
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_|MT_HERDR|CLAUDECODE$|CLAUDE_CODE_|CLAUDE_EFFORT|CLAUDE_PID$|CLAUDE_AGENT_SDK|ELECTRON_RUN_AS_NODE)/.test(k)) delete process.env[k];
process.env.MT_E2E_OUT = 'card-replies';
const { NAME, LOGIN, LAPTOP_A } = await import('./p59-lib.mjs');
const ENV = {
  ATRIUM_TERMINAL_SESSION: BOARD, ATRIUM_HERDR_SESSION: BOARD, ATRIUM_PORT: PORT,
  ATRIUM_DATA_DIR: path.join(DEV, 'cardreplies-data'), ATRIUM_APP_USERDATA: path.join(DEV, 'cardreplies-app'),
  ATRIUM_CLAUDE_PROJECTS: CONVOS, ATRIUM_CLAUDE_DESKTOP: 'none', ATRIUM_TEST_PREFIX: 'mtask-cardreplies-', ATRIUM_USAGE_PROBE: 'off',
  ATRIUM_TAILSCALE: path.join(REPO, 'app', 'test', 'e2e', 'p49-fake-tailscale.mjs'), P49_FAKE_TS_PORT: PORT,
  ATRIUM_WEB_HOSTS: NAME + ':' + SIM + ',localhost:' + SIM,
};
Object.assign(process.env, ENV);
fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(CONVOS, { recursive: true });
const { logger, sleep, launch, closeApp } = await import('./harness.mjs');
const { assertTestBoard } = await import('./p9-guard.mjs');
assertTestBoard(ENV, { root: DEV });
const { boardAgent } = await import('./lib/board-agent.mjs');

const log = logger('card-replies-' + WHAT);
const atrium = (...a) => execFileSync(process.execPath, [path.join(REPO, 'backend', 'bin', 'atrium.mjs'), '--dev', ...a], { encoding: 'utf8', env: process.env, timeout: 180000 });
const call = (m, p = {}) => JSON.parse(atrium('--json', 'call', m, JSON.stringify(p)));
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); log((ok ? 'PASS ' : 'FAIL ') + name + (detail !== '' ? ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 1200)) : '')); };
const shot = (pg, name, opts = {}) => pg.screenshot({ path: path.join(OUT, name + '.png'), ...opts }).then(() => log('그림 ' + name + '.png')).catch((e) => log('스크린숏 실패 ' + name + ' ' + e.message.slice(0, 80)));
const LEAD = 'cards-lead';
const AWAKE = ['--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'];
const sess = () => call('session.list').find((s) => s.name === LEAD);
const list = () => call('decision.list');
const all = () => list().cards || [];
const sent = () => call('delivery.list', { session: LEAD, limit: 50 });
async function waitFor(fn, ms = 30000, every = 400) { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) return null; await sleep(every); } }
const idle = () => waitFor(() => { const s = sess(); return s && s.state === 'ready' && s; }, 180000, 1500);
const clear = () => { for (const c of all()) try { call('decision.ignore', { id: c.id }); } catch {} };
const ag = boardAgent({ env: ENV });

async function setup() {
  log(atrium('backend', 'start').trim().slice(0, 300));
  fs.mkdirSync(FOLDER, { recursive: true }); fs.writeFileSync(path.join(FOLDER, 'README.md'), '# mtask-cardreplies-a\n');
  // 리드가 답을 받고 도구를 쓰려다 권한 질문에 서지 않게(서면 답은 그 턴 뒤로 붙잡힌다)
  fs.mkdirSync(path.join(FOLDER, '.claude'), { recursive: true }); fs.writeFileSync(path.join(FOLDER, '.claude', 'settings.json'), JSON.stringify({ permissions: { deny: ['Bash', 'PowerShell', 'Read', 'Glob', 'Grep', 'Write', 'Edit', 'Agent', 'WebSearch', 'WebFetch', 'AskUserQuestion'] } }, null, 1));
  call('workspace.open', { path: FOLDER, select: true });
  for (const [key, value] of [['language', 'ko'], ['autoDecisions', false], ['todoTidyMode', 'off'], ['sleepAfterMin', 0], ['sessionSleepAfterMin', 0], ['tray', false]]) call('settings.set', { key, value });
  if (!sess()) await ag.lead(LEAD, { cwd: FOLDER });
  atrium('send', '@' + LEAD, '시험용 세션입니다. 앞으로 [결정]으로 시작하는 글이 오면 도구를 쓰지 말고 "받음" 한마디만 답해 주세요. 지금은 "네"라고만 답해 주세요.'); await sleep(3000); await idle();
  check('판 세션 ready', sess() && sess().state === 'ready', call('session.list').map((s) => s.name + ':' + s.state));
}

// 진짜 세션(haiku): 쉬는 동안의 답 둘은 5초쯤 뒤 한 글로, 일하는 동안의 답은 그 턴 뒤에
async function live() {
  clear(); await idle();
  const a = await ag.ask(LEAD, '실시험 하나: 색은?', { options: ['파랑', '빨강'] }); const b = await ag.ask(LEAD, '실시험 둘: 크기는?', { options: ['크게', '작게'] });
  const n0 = sent().length;
  const r1 = call('decision.answer', { id: a.id, answer: '파랑' }); const r2 = call('decision.answer', { id: b.id, answer: '작게' }); const t0 = Date.now();
  check('--no-wait 답도 곧 간다고 답함(when soon), 아직 안 감', r1.when === 'soon' && r2.when === 'soon' && sent().length === n0, [r1.when, r2.when]);
  const got = await waitFor(() => { const x = sent(); return x.length > n0 && x.find((d) => (d.text || '').includes('실시험 둘')); }, 25000, 300);
  check('쉬는 세션: 사람이 더 하지 않아도 답 둘이 한 글로', !!got && got.text.includes('실시험 하나: 색은? → 파랑') && got.text.includes('→ 작게') && sent().length === n0 + 1, got && { text: got.text, ms: Date.now() - t0 });
  const done = await waitFor(() => { const d = sent().find((x) => got && x.deliveryId === got.deliveryId); return d && ['confirmed', 'failed'].includes(d.status) && d; }, 90000, 1000);
  check('그 글이 세션에 들어감', done && done.status === 'confirmed', done && done.status);
  await idle(); clear();
  // 일하는 동안의 답
  const c = await ag.ask(LEAD, '실시험 셋: 이름은?', { options: ['가', '나'] });
  atrium('send', '@' + LEAD, '도구를 쓰지 말고 1부터 150까지의 수를 한국어 낱말로 한 줄에 하나씩 모두 적어 주세요.');
  await waitFor(() => sess().state === 'working', 30000, 300);
  const n1 = sent().length; const r3 = call('decision.answer', { id: c.id, answer: '나' });
  const held = list().heldCards;
  check('일하는 세션: 이번 턴 뒤로 붙잡음', r3.when === 'turn' && sent().length === n1, { when: r3.when, held });
  await waitFor(() => sess().state === 'ready', 180000, 500); const tEnd = Date.now();
  const got3 = await waitFor(() => { const x = sent(); return x.length > n1 && x.find((d) => (d.text || '').includes('실시험 셋')); }, 25000, 300);
  check('턴이 끝나고 쉬면 스스로 감', !!got3 && sent().length === n1 + 1, got3 && { text: got3.text, afterMs: Date.now() - tEnd });
  await idle(); clear();
}

async function openWin() {
  const w = await launch({ log, env: { ...ENV }, args: ['--remote-debugging-port=' + DEBUG, ...AWAKE] });
  await away(w.app); await w.page.setViewportSize({ width: 1500, height: 950 }).catch(() => {}); await sleep(1500);
  return w;
}
const away = (app) => app.evaluate(({ BrowserWindow, screen }) => { const w = BrowserWindow.getAllWindows()[0]; if (!w) return; const left = Math.min(...screen.getAllDisplays().map((d) => d.bounds.x)); w.setPosition(left - w.getBounds().width - 200, 40); }).catch(() => {});
const focusAs = (page, v) => page.evaluate((x) => { document.hasFocus = () => x; }, v); // 초점을 흉내 낸다(사용자 초점을 빼앗지 않게)
const noteOf = (page, id) => page.evaluate((i) => window.__mt.notifyLog.filter((x) => x.cardId === i).map((x) => ({ notify: x.notify, why: x.why, result: x.result })), id);
const mainNotes = (app) => app.evaluate(() => global.__mtNotifications.map((n) => ({ cardId: n.cardId, sessionId: n.sessionId, shown: n.shown, clicked: n.clicked, source: n.source, title: n.note.title, body: n.note.body })));
const hotOf = (page) => page.evaluate(() => { const l = document.querySelector('[data-role=decisions-list]'); const e = l && l.querySelector('.mt-dc-item.hot [data-role=decision]'); if (!e) return null; const r = e.getBoundingClientRect(), b = l.getBoundingClientRect(); return { id: Number(e.dataset.id), seen: r.top >= b.top - 2 && r.top < b.bottom }; });

async function pc() {
  clear(); await idle();
  const { app, page } = await openWin();
  try {
    await focusAs(page, true);
    for (const lang of ['ko', 'en']) {
      call('settings.set', { key: 'language', value: lang });
      const T = lang === 'ko' ? { now: '바로 감', next: '다음 메시지와', soon: '곧 보낼 답 1개' } : { now: null, next: null, soon: null };
      const a = await ag.ask(LEAD, lang === 'ko' ? '설정 화면을 두 쪽으로 나눌까요?' : 'Split the settings screen into two pages?', { options: lang === 'ko' ? ['나눈다', '그대로 둔다'] : ['Split it', 'Leave it'] });
      const b = await ag.ask(LEAD, lang === 'ko' ? '다음 릴리즈 이름은?' : 'What is the next release called?', { options: ['A', 'B'] });
      await sleep(2200);
      check('[' + lang + '] 창을 보고 있으면 알림 없음', (await noteOf(page, a.id)).length === 1 && (await noteOf(page, a.id))[0].why === 'visible', await noteOf(page, a.id));
      await page.click('[data-role=decisions]'); await sleep(900);
      const tag = await page.$eval('[data-role=decision][data-id="' + a.id + '"] [data-action=decision-timing]', (x) => ({ v: x.dataset.timing, text: x.textContent, title: x.title }));
      check('[' + lang + '] 카드 머리: 쉬는 세션이면 바로 감', tag.v === 'now' && (!T.now || tag.text === T.now), tag);
      await shot(page, 'pc-' + lang + '-1-cards');
      await page.click('[data-role=decision][data-id="' + b.id + '"] [data-action=decision-timing]'); await sleep(200);
      const flip = await page.$eval('[data-role=decision][data-id="' + b.id + '"] [data-action=decision-timing]', (x) => ({ v: x.dataset.timing, text: x.textContent }));
      check('[' + lang + '] 누르면 다음 메시지와', flip.v === 'next' && (!T.next || flip.text === T.next), flip);
      await page.click('[data-role=decision][data-id="' + a.id + '"] .mt-dc-opt'); 
      const held = await waitFor(() => page.$$eval('[data-role=decisions-list] [data-when]', (xs) => xs.map((x) => ({ when: x.dataset.when, text: x.textContent }))).then((x) => x.length && x), 5000, 100);
      check('[' + lang + '] 곧 보낼 답 줄', held && held[0].when === 'soon' && (!T.soon || held[0].text.includes(T.soon)), held);
      await sleep(700); await shot(page, 'pc-' + lang + '-2-soon');
      // 되돌리기 → 카드가 다시 열리고 아무것도 안 감
      const n = sent().length; await page.click('[data-action=decision-undo]');
      check('[' + lang + '] 되돌리기 → 카드가 다시 열림', await waitFor(() => all().some((c) => c.id === a.id), 5000));
      await sleep(6500); check('[' + lang + '] 되돌린 답은 가지 않음', sent().length === n);
      clear(); await page.keyboard.press('Escape'); await sleep(500);
      await page.click('[data-role="top-right"] [data-action="settings-open"]'); await page.waitForSelector('[data-role="settings-tabs"]'); await page.click('[data-role="settings-tabs"] [data-tab="alerts"]'); await sleep(600);
      check('[' + lang + '] 설정 줄: 기본 켬', await page.$eval('[data-role=card-notify-setting]', (e) => { const i = e.querySelector('[data-field=setting-cardNotify]'); return !!i && (i.checked === true || i.getAttribute('aria-checked') === 'true' || !!i.querySelector('input:checked')); }), await page.$eval('[data-role=card-notify-setting]', (e) => e.textContent));
      await shot(page, 'pc-' + lang + '-3-setting');
      await page.click('[data-action="settings-close"]'); await sleep(400);
    }
    call('settings.set', { key: 'language', value: 'ko' });
    // 알림: 창을 안 볼 때 카드마다 한 번, 누르면 그 카드
    await focusAs(page, false);
    for (let i = 0; i < 5; i++) await ag.ask(LEAD, '먼저 있던 카드 ' + (i + 1) + '?', { options: ['예', '아니요'] });
    await focusAs(page, true); await sleep(1800); await focusAs(page, false);
    const before = (await mainNotes(app)).length;
    const d = await ag.todo(LEAD, '클라우드 계정에 로그인해 주세요', { cmds: ['npm run deploy'] });
    const n = await waitFor(async () => { const x = (await mainNotes(app)).find((y) => y.cardId === d.id); return x && x.shown && x; }, 10000);
    check('Windows 알림이 뜸(이름과 물음)', !!n && n.title === '@' + LEAD + ' 할 일' && n.body.startsWith('클라우드 계정에 로그인해 주세요'), n || await noteOf(page, d.id));
    await sleep(1500); check('같은 카드에 한 번만', (await mainNotes(app)).filter((x) => x.cardId === d.id).length === 1);
    await app.evaluate(({}, id) => { global.__mtNotifications.find((x) => x.cardId === id).note.emit('click'); }, d.id);
    const hot = await waitFor(() => hotOf(page), 5000, 100); await sleep(400);
    check('누르면 목록이 그 카드에서 열림', hot && hot.id === d.id && (await hotOf(page) || hot).seen, hot);
    await shot(page, 'pc-ko-4-opened-card');
    const l = await ag.todo(LEAD, '나중 일', { later: 'dev 빌드가 나오면' }); await sleep(1800);
    check('나중에 카드는 알리지 않음', (await noteOf(page, l.id)).length === 0);
    call('settings.set', { key: 'cardNotify', value: false }); const o = await ag.ask(LEAD, '설정을 끈 동안의 카드?', { options: ['예'] }); await sleep(2000);
    check('설정을 끄면 알리지 않음', (await noteOf(page, o.id))[0]?.why === 'off', await noteOf(page, o.id)); call('settings.set', { key: 'cardNotify', value: true }); await sleep(1500);
    check('다시 켜도 뒤늦게 띄우지 않음', (await noteOf(page, o.id)).length === 1);
    log('알림 수', before, (await mainNotes(app)).length);
  } finally { await closeApp(app); }
}

// 트레이: 창이 없는 동안의 카드. 창을 닫았다 열어도 되풀이하지 않는다
async function tray() {
  clear(); await idle(); call('settings.set', { key: 'language', value: 'ko' }); call('settings.set', { key: 'tray', value: true });
  const { app, page } = await openWin(); let p2 = null;
  const st = () => app.evaluate(() => global.__mtTray.state());
  try {
    await focusAs(page, true);
    const old = await ag.ask(LEAD, '창이 있을 때의 카드?', { options: ['예'] }); await sleep(2000);
    await waitFor(async () => (await st()).connected, 15000);
    await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0].close(); }); await sleep(1500);
    const d = await ag.ask(LEAD, '창이 없을 때의 카드?', { options: ['예', '아니요'] });
    const n = await waitFor(async () => { const x = (await mainNotes(app)).find((y) => y.cardId === d.id); return x && x.shown && x; }, 10000);
    const s = await st();
    check('창이 없으면 트레이가 알림', !!n && n.source === 'tray' && n.title === '@' + LEAD + ' 할 일', n);
    check('노란 점, 메뉴 줄 "할 일 카드 2개"', s.icon === 'turn' && JSON.stringify(s.menu).includes('할 일 카드 2개') && s.cards.length === 2, { icon: s.icon, menu: s.menu, tooltip: s.tooltip });
    check('창에 있던 카드는 창을 닫아도 다시 알리지 않음', !(await mainNotes(app)).some((x) => x.cardId === old.id), (await mainNotes(app)).filter((x) => x.cardId === old.id));
    const w = app.waitForEvent('window', { timeout: 30000 });
    await app.evaluate(({}, id) => { global.__mtNotifications.find((x) => x.cardId === id).note.emit('click'); }, d.id);
    p2 = await w; await away(app);
    const hot = await waitFor(() => hotOf(p2).catch(() => null), 40000, 100);
    check('누르면 새 창이 할 일 목록을 그 카드에서 엶', hot && hot.id === d.id, hot);
    await waitFor(async () => !(await p2.$('[data-role=splash]')), 20000, 100); const lit = await hotOf(p2); await sleep(300);
    check('여는 화면이 걷힌 뒤에도 그 카드가 밝다', lit && lit.id === d.id && lit.seen, lit);
    await shot(p2, 'tray-ko-opened-card'); await focusAs(p2, false); await sleep(2500);
    check('다시 연 창이 되풀이하지 않음', (await noteOf(p2, d.id)).length === 0 && (await noteOf(p2, old.id)).length === 0);
    clear(); check('카드가 없으면 점이 꺼짐', await waitFor(async () => (await st()).icon === 'idle', 5000));
  } finally { call('settings.set', { key: 'tray', value: false }); await sleep(800); await closeApp(app); }
}

async function phone() {
  clear(); await idle();
  const pw = await import('playwright');
  const { startTsSim } = await import('file:///' + path.join(REPO, 'backend', 'tools', 'ts-sim-proxy.mjs').replace(/\\/g, '/'));
  const sim = startTsSim({ listen: SIM, target: Number(PORT), name: NAME, login: LOGIN, keepOrigin: true }); sim.cfg.ip = LAPTOP_A; await sim.ready;
  const dir = path.join(process.env.LOCALAPPDATA || '', 'ms-playwright');
  const exe = fs.readdirSync(dir).filter((x) => /^chromium-\d+$/.test(x)).sort().reverse().map((x) => path.join(dir, x, 'chrome-win64', 'chrome.exe')).find((f) => fs.existsSync(f));
  const browser = await pw.chromium.launch({ headless: true, ...(exe ? { executablePath: exe } : {}) });
  try {
    for (const lang of ['ko', 'en']) {
      call('settings.set', { key: 'language', value: lang });
      const a = await ag.ask(LEAD, lang === 'ko' ? '설정 화면을 두 쪽으로 나눌까요?' : 'Split the settings screen into two pages?', { options: lang === 'ko' ? ['나눈다', '그대로 둔다'] : ['Split it', 'Leave it'] });
      const b = await ag.ask(LEAD, lang === 'ko' ? '다음 릴리즈 이름은?' : 'What is the next release called?', { options: ['A', 'B'] });
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, screen: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1', locale: lang === 'ko' ? 'ko-KR' : 'en-US', reducedMotion: 'reduce' });
      const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
      await pg.goto('http://localhost:' + SIM + '/'); await pg.waitForSelector('[data-role=pair]', { timeout: 30000 });
      await pg.fill('[data-field=pair-code]', call('device.code').code); await pg.click('[data-action=pair-submit]');
      await pg.waitForFunction(() => window.__mt && window.__mt.api && window.__mt.api.conn.phase === 'open' && window.__mtMobile, null, { timeout: 60000 }); await sleep(1200);
      await pg.evaluate(() => window.__mtMobile.tab('home')); const C = '[data-role=mp-todo][data-id="' + a.id + '"]'; await pg.waitForSelector(C, { timeout: 20000 }); await sleep(1200);
      const n = sent().length; await pg.click(C + ' button:has-text("' + (lang === 'ko' ? '나눈다' : 'Split it') + '")');
      const held = await waitFor(() => pg.$$eval('[data-when]', (xs) => xs.map((x) => ({ when: x.dataset.when, text: x.textContent }))).then((x) => x.length && x), 5000, 100);
      check('[phone ' + lang + '] 답 → 곧 보낼 답 줄', held && held[0].when === 'soon', held); await sleep(500); await shot(pg, 'phone-' + lang + '-soon', { fullPage: true });
      call('decision.ignore', { id: b.id }); // 남은 카드가 없어지면 5초로 줄어든다
      const t0 = Date.now(); const got = await waitFor(() => sent().length > n, 20000, 300);
      check('[phone ' + lang + '] 휴대폰 답이 스스로 감', got, { ms: Date.now() - t0 }); await waitFor(async () => !(await pg.$('[data-when]')), 8000); check('[phone ' + lang + '] 줄이 사라지고 페이지 오류 없음', !(await pg.$('[data-when]')) && !errs.length, errs);
      await idle(); clear(); await ctx.close();
    }
  } finally { await browser.close(); sim.close && sim.close(); call('settings.set', { key: 'language', value: 'ko' }); }
}

// 빈 보드 안내(없어진 왼쪽 위 + 대신 아래 단추와 빈 곳 메뉴). 리드를 끄고 워크스페이스를 닫은 뒤에 본다
async function empty() {
  clear(); if (sess()) atrium('kill', LEAD, '--yes'); await sleep(1500);
  for (const w of call('workspace.list').workspaces || []) try { call('workspace.close', { workspace: w.key }); } catch (e) { log('close ' + String(e.message).slice(0, 200)); }
  const { app, page } = await openWin();
  try {
    for (const lang of ['ko', 'en']) {
      call('settings.set', { key: 'language', value: lang }); await sleep(900);
      const x = await page.$eval('[data-role=empty-hint]', (e) => ({ text: e.textContent, open: !!e.querySelector('[data-action=empty-ws-open]') })).catch(() => null);
      check('[' + lang + '] 빈 보드 안내: 아래 단추와 빈 곳 메뉴', x && x.open && !/왼쪽 위|top left/.test(x.text), x); await shot(page, 'empty-' + lang);
    }
    await page.click('.react-flow__pane', { button: 'right', position: { x: 300, y: 700 } }); await sleep(300);
    check('빈 곳 오른쪽 누르기 → 워크스페이스 열기', !!(await page.$('[data-action=pane-ws-open]')));
  } finally { call('settings.set', { key: 'language', value: 'ko' }); await closeApp(app); }
}

async function stop() {
  try { clear(); if (sess()) log(atrium('kill', LEAD, '--yes').trim().slice(0, 200)); } catch (e) { log('kill ' + String(e.message).slice(0, 160)); }
  await sleep(2000);
  try { log(atrium('terminal', 'stop', '--yes').trim().slice(0, 200)); } catch (e) { log('terminal stop ' + String(e.message).slice(0, 160)); }
  try { log(atrium('backend', 'stop').trim().slice(0, 200)); } catch (e) { log('backend stop ' + String(e.message).slice(0, 160)); }
}

try { await ({ setup, live, pc, tray, phone, empty, stop })[WHAT](); } catch (e) { check('시험이 끝까지 돌았다', false, e.stack || e.message); }
const bad = results.filter((r) => !r.ok);
fs.writeFileSync(path.join(OUT, WHAT + '-results.json'), JSON.stringify(results, null, 1));
log('결과 ' + (results.length - bad.length) + '/' + results.length + (bad.length ? ' 실패: ' + bad.map((r) => r.name).join(', ') : ''));
process.exit(bad.length ? 1 : 0);
