// 할 일 카드 합치기(2026-12-10) 창 시험: 결정·실행·확인이 한 꼴(꼬리표 "결정", 보기 단추 + 늘 자유 답 칸, 보기는 앞세우지 않음, 추천 표식)이고
// 질문·맥락·보기·명령이 아무리 길어도 카드가 목록 폭을 넘지 않는다(PC 할 일 목록·세션 맵 미니 창·휴대폰 홈, 넘침 버그 불변식).
// 확인 카드의 자유 답은 세션에 "[결정] <질문> → <답>"으로 간다.
// 판: 따로 띄운 개발용 판(atrium-dev-tmerge, 48151, backend/.dev)만. 창 원격 디버깅 9631, 휴대폰 흉내 프록시 48251. 한 번에 창·브라우저 하나.
// 실행: node app/test/e2e/todo-merge.mjs <setup|pc|map|phone|stop> [round]   결과는 워크트리의 experiments/todo-merge/<round>/(저장소 밖).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const WHAT = process.argv[2] || 'pc';
const TAG = process.argv[3] || 'round-1';
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev');
const OUT = path.join(REPO, 'experiments', 'todo-merge', TAG);
const BOARD = 'atrium-dev-tmerge', PORT = '48151', DEBUG = '9631', SIM = 48251;
const FOLDER = 'C:\\Workspace\\mtask-tmerge-a', CONVOS = 'C:\\Workspace\\mtask-tmerge-projects';
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_|MT_HERDR|CLAUDECODE$|CLAUDE_CODE_|CLAUDE_EFFORT|CLAUDE_PID$|CLAUDE_AGENT_SDK|ELECTRON_RUN_AS_NODE)/.test(k)) delete process.env[k];
process.env.MT_E2E_OUT = path.relative(path.join(REPO, 'experiments'), OUT);
const L = await import('./p59-lib.mjs');
const { NAME, LOGIN, LAPTOP_A } = L;
const ENV = {
  ATRIUM_TERMINAL_SESSION: BOARD, ATRIUM_HERDR_SESSION: BOARD, ATRIUM_PORT: PORT,
  ATRIUM_DATA_DIR: path.join(DEV, 'tmerge-data'), ATRIUM_APP_USERDATA: path.join(DEV, 'tmerge-app'),
  ATRIUM_CLAUDE_PROJECTS: CONVOS, ATRIUM_CLAUDE_DESKTOP: 'none', ATRIUM_TEST_PREFIX: 'mtask-tmerge-', ATRIUM_USAGE_PROBE: 'off',
  ATRIUM_TAILSCALE: path.join(REPO, 'app', 'test', 'e2e', 'p49-fake-tailscale.mjs'), P49_FAKE_TS_PORT: PORT,
  ATRIUM_WEB_HOSTS: NAME + ':' + SIM + ',localhost:' + SIM,
};
Object.assign(process.env, ENV);
fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(CONVOS, { recursive: true });
const { logger, sleep, launch, closeApp } = await import('./harness.mjs');
const { assertTestBoard } = await import('./p9-guard.mjs');
assertTestBoard(ENV, { root: DEV });
const { boardAgent } = await import('./lib/board-agent.mjs');

const log = logger('tmerge-' + WHAT + '-' + TAG);
const atrium = (...a) => execFileSync(process.execPath, [path.join(REPO, 'backend', 'bin', 'atrium.mjs'), '--dev', ...a], { encoding: 'utf8', env: process.env, timeout: 180000 });
const call = (m, p = {}) => JSON.parse(atrium('--json', 'call', m, JSON.stringify(p)));
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); log((ok ? 'PASS ' : 'FAIL ') + name + (detail !== '' ? ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 1600)) : '')); };
const shot = (pg, name, opts = {}) => pg.screenshot({ path: path.join(OUT, name + '.png'), ...opts }).then(() => log('그림 ' + name + '.png')).catch((e) => log('스크린숏 실패 ' + name + ' ' + e.message.slice(0, 80)));
const AWAKE = ['--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'];
const LEAD = 'tmerge-lead-long-name';
const sess = (n) => call('session.list').find((s) => s.name === n);
const open = () => call('decision.list').cards || [];
const dOf = (n) => call('delivery.list', { session: n, limit: 50 });
async function waitFor(fn, ms = 30000, every = 300) { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) return null; await sleep(every); } }

// 시험 카드(지어 쓴 글). 끊을 곳 없는 긴 낱말(경로·이름)을 일부러 넣는다
const LONGWORD = 'src/renderer/components/really/deeply/nested/folder/structure/that/never/breaks/AnswerBodyWithVeryLongName.jsx';
const CARDS = {
  ko: {
    ask: ['캐시 계층을 어떻게 할까요? 지금 ' + LONGWORD + ' 쪽에서 같은 자료를 세 번 읽고 있어서 화면이 늦습니다. 고치는 길은 셋입니다.',
      ['A안: 지금 있는 캐시 계층을 그대로 두고 만료 시간만 짧게 줄이기 (권장)', 'B안: 캐시 계층을 통째로 걷어 내고 저장소에서 바로 읽기', 'C안: ' + 'AVeryLongUnbrokenOptionLabelWithoutAnySpaces1234567890ABCDEFGHIJ'],
      '에이전트는 A안을 권했습니다. B안은 고칠 곳이 많고 C안은 시험이 더 필요합니다. 맥락 글도 길게: ' + 'x'.repeat(120)],
    todo: ['배포 전에 클라우드 계정에 로그인하고 설정을 확인해 주세요 ' + LONGWORD, ['gcloud auth login --update-adc --no-launch-browser --project=a-very-long-project-identifier-that-goes-on-and-on-and-on-and-on', 'node ' + LONGWORD + ' --flag=' + 'y'.repeat(90)], '배포 스크립트가 인증을 씁니다.'],
    check: ['설정 창의 새 단추가 화면 오른쪽 끝에서 잘리지 않고 다 보이는지 확인해 주세요. 특히 좁은 창에서 ' + LONGWORD, '좁은 창 폭 900px에서도 봐 주세요.'],
    free: '반쯤 된다: 단추만 잘림',
  },
  en: {
    ask: ['How should we handle the cache layer? Right now ' + LONGWORD + ' reads the same data three times and the screen is slow. There are three ways to fix it.',
      ['A: keep the current cache layer and just shorten the expiry time (recommended)', 'B: remove the cache layer and read the store directly', 'C: ' + 'AVeryLongUnbrokenOptionLabelWithoutAnySpaces1234567890ABCDEFGHIJ'],
      'The agent recommended A. B touches many places and C needs more testing. Long context too: ' + 'x'.repeat(120)],
    todo: ['Log in to the cloud account and check the settings before deploying ' + LONGWORD, ['gcloud auth login --update-adc --no-launch-browser --project=a-very-long-project-identifier-that-goes-on-and-on-and-on-and-on', 'node ' + LONGWORD + ' --flag=' + 'y'.repeat(90)], 'The deploy script uses the login.'],
    check: ['Check that the new button in the settings window shows fully and is not cut at the right edge, especially in a narrow window ' + LONGWORD, 'Please check at a 900px window too.'],
    free: 'Half works: only the button is cut',
  },
};
async function freshCards(lang) {
  for (const c of open()) try { call('decision.ignore', { id: c.id }); } catch {}
  try { call('decision.flush', { sessionId: sess(LEAD).sessionId }); } catch {}
  const ag = boardAgent({ env: ENV });
  const C = CARDS[lang];
  const a = await ag.ask(LEAD, C.ask[0], { options: C.ask[1], why: C.ask[2] }); await sleep(30);
  const d = await ag.todo(LEAD, C.todo[0], { cmds: C.todo[1], why: C.todo[2] }); await sleep(30);
  const k = await ag.todo(LEAD, C.check[0], { check: true, why: C.check[1] });
  return { ask: a.id, do: d.id, check: k.id };
}

async function setup() {
  log(atrium('backend', 'start').trim().slice(0, 300));
  fs.mkdirSync(FOLDER, { recursive: true }); fs.writeFileSync(path.join(FOLDER, 'README.md'), '# mtask-tmerge-a\n');
  call('workspace.open', { path: FOLDER, select: true });
  for (const [key, value] of [['language', 'ko'], ['autoDecisions', false], ['todoTidyMode', 'off'], ['sleepAfterMin', 0], ['sessionSleepAfterMin', 0]]) { try { call('settings.set', { key, value }); } catch (e) { log('set ' + key + ': ' + String(e.message).split('\n')[0]); } }
  const ag = boardAgent({ env: ENV });
  if (!sess(LEAD)) await ag.lead(LEAD, { cwd: FOLDER });
  check('판 세션 ready', sess(LEAD) && sess(LEAD).state === 'ready', call('session.list').map((s) => s.name + ':' + s.state));
}

// 상자(box) 안의 모든 요소가 상자 오른쪽 끝을 넘지 않는가 + 가로 스크롤이 없는가 → { ok, box, worst, sw, cw }
const overflowIn = (pg, sel) => pg.evaluate((sel) => {
  const box = document.querySelector(sel); if (!box) return null;
  const b = box.getBoundingClientRect(); let worst = null;
  for (const el of box.querySelectorAll('*')) { const r = el.getBoundingClientRect(); if (!r.width) continue; const over = Math.round(r.right - b.right); if (over > 1 && (!worst || over > worst.over)) worst = { over, tag: el.tagName, cls: String(el.className).slice(0, 60), text: (el.textContent || '').slice(0, 40) }; }
  return { ok: !worst && box.scrollWidth <= box.clientWidth + 1, box: Math.round(b.width), worst, sw: box.scrollWidth, cw: box.clientWidth };
}, sel);
// 한 카드의 꼴: 꼬리표 글, 보기 단추(primary 여부·추천 표식), 자유 답 칸
const cardShape = (pg, sel) => pg.evaluate((sel) => {
  const c = document.querySelector(sel); if (!c) return null;
  const opts = [...c.querySelectorAll('.mt-dc-opt')];
  return { kind: (c.querySelector('[data-role=decision-kind]') || {}).textContent, opts: opts.map((o) => o.dataset.action), primary: opts.some((o) => o.classList.contains('primary')), rec: opts.filter((o) => o.querySelector('[data-role=decision-rec]')).length, text: !!c.querySelector('[data-field=decision-text]'), lines: opts.map((o) => Math.round(o.getBoundingClientRect().height)) };
}, sel);

// ---------- PC ----------
async function pcRound(page, lang) {
  call('settings.set', { key: 'language', value: lang }); await sleep(1500);
  const ids = await freshCards(lang);
  log(lang + ' cards ' + JSON.stringify(ids));
  if (!(await page.$('[data-role=decisions-list]'))) { await page.click('[data-role=decisions]'); await sleep(800); }
  const Lst = '[data-role=decisions-list]';
  const cardSel = (id) => Lst + ' [data-role=decision][data-id="' + id + '"]';
  await page.waitForSelector(cardSel(ids.check), { timeout: 15000 }); await sleep(900);
  await shot(page, 'pc-' + lang + '-cards');
  const ov = await overflowIn(page, Lst);
  check('[pc ' + lang + '] 넘침 없음: 카드 글·보기·명령이 목록 폭 안', ov && ov.ok, ov);
  const word = lang === 'ko' ? '결정' : 'Decide';
  const shapes = {}; for (const k of ['ask', 'do', 'check']) shapes[k] = await cardShape(page, cardSel(ids[k]));
  check('[pc ' + lang + '] 세 카드 모두 꼬리표 "' + word + '"', ['ask', 'do', 'check'].every((k) => shapes[k] && shapes[k].kind === word), shapes);
  check('[pc ' + lang + '] 보기: 결정=카드 보기 셋(추천 하나), 실행=했음, 확인=됐다·안 됐다, primary 없음', shapes.ask.opts.join() === 'decision-option,decision-option,decision-option' && shapes.ask.rec === 1 && shapes.do.opts.join() === 'todo-done' && shapes.check.opts.join() === 'check-ok,check-fail' && !shapes.ask.primary && !shapes.do.primary && !shapes.check.primary, shapes);
  check('[pc ' + lang + '] 자유 답 칸이 세 카드 모두에', ['ask', 'do', 'check'].every((k) => shapes[k].text));
  check('[pc ' + lang + '] 긴 보기는 여러 줄로 감김', Math.max(...shapes.ask.lines) > 30, shapes.ask.lines);
  // 좁은 창(900)에서도
  await page.setViewportSize({ width: 900, height: 900 }).catch(() => {}); await sleep(700);
  const ov2 = await overflowIn(page, Lst);
  check('[pc ' + lang + '] 좁은 창(900)에서도 넘침 없음', ov2 && ov2.ok, ov2);
  await shot(page, 'pc-' + lang + '-narrow');
  await page.setViewportSize({ width: 1440, height: 960 }).catch(() => {}); await sleep(500);
  // 확인 카드에 자유 답 → 세션에 [결정] 줄
  const T0 = Date.now();
  await page.fill(cardSel(ids.check) + ' [data-field=decision-text]', CARDS[lang].free);
  await page.click(cardSel(ids.check) + ' [data-action=decision-send]');
  await waitFor(() => !open().some((c) => c.id === ids.check), 10000);
  // 남은 결정 카드가 답을 붙잡는다 → 결정 카드에 보기로 답하면 한 글로 간다
  await sleep(800);
  await page.click(cardSel(ids.ask) + ' [data-action=decision-option][data-rec="1"]');
  // 보내는 때가 다음 메시지와(P295)면 붙잡힌 답 줄에 남는다 → 지금 보내기
  await sleep(900);
  if (await page.$(Lst + ' [data-role=decision-held] [data-action=decision-flush]')) { await shot(page, 'pc-' + lang + '-held'); await page.click(Lst + ' [data-role=decision-held] [data-action=decision-flush]'); }
  const head = '[결정]'; // 답 줄 머리는 받는 세션의 말(P420, 이 리드는 ko)
  const sent = await waitFor(() => dOf(LEAD).find((d) => (d.createdAt || 0) >= T0 && String(d.text || '').includes(CARDS[lang].free)), 15000);
  check('[pc ' + lang + '] 확인 카드 자유 답과 결정 보기가 세션에 ' + head + ' 줄로', !!sent && String(sent.text).split('\n').every((l) => l.startsWith(head)) && String(sent.text).includes(CARDS[lang].free), sent && sent.text);
  await shot(page, 'pc-' + lang + '-after');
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
async function map() {
  const { app, page } = await launch({ log, env: { ...ENV }, args: ['--remote-debugging-port=' + DEBUG, ...AWAKE] });
  try {
    await page.setViewportSize({ width: 1440, height: 960 }).catch(() => {});
    await page.waitForFunction(() => window.__mt && window.__mt.getState().boardLoaded, null, { timeout: 60000 }); await sleep(2500);
    call('settings.set', { key: 'language', value: 'ko' }); await sleep(1000);
    const ids = await freshCards('ko');
    if (!(await page.evaluate(() => !!window.__mt.getState().missionOpen))) { await page.click('[data-role=sessions-pill]'); await sleep(1500); }
    const node = '[data-role="mission"] .mt-ta-card[data-name="' + LEAD + '"]';
    await page.waitForSelector(node, { timeout: 20000 }); await sleep(800);
    await page.evaluate((n) => { const L = window.__mtTa.lay(); const hit = [...L.cards.entries()].find(([, b]) => b.node.name === n); window.__mtTa.flyTo(hit[0], 1); }, LEAD);
    await sleep(900);
    const pop = '[data-role=map-todo-pop]';
    for (let i = 0; i < 2 && !(await page.$(pop)); i++) { await page.click(node); await sleep(700); }
    await page.waitForSelector(pop + ' [data-role=decision]', { timeout: 10000 }); await sleep(600);
    // 카드 셋을 차례로 넘겨 가며 잰다(미니 창은 한 장씩)
    for (let i = 0; i < 3; i++) {
      const ov = await overflowIn(page, pop);
      const id = await page.$eval(pop + ' [data-role=decision]', (el) => el.dataset.kind + ':' + el.dataset.id).catch(() => null);
      check('[map] 미니 창 넘침 없음 (' + id + ')', ov && ov.ok, ov);
      await shot(page, 'map-ko-' + i);
      const next = await page.$(pop + ' [data-action=map-todo-next]');
      if (!next) break; await next.click(); await sleep(600);
    }
    void ids;
    await page.keyboard.press('Escape'); await sleep(300);
  } finally { await closeApp(app); }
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
      const cardSel = (id) => '[data-role=mp-todo][data-id="' + id + '"]';
      await pg.waitForSelector(cardSel(ids.check), { timeout: 20000 });
      await pg.evaluate((s) => document.querySelector(s).scrollIntoView({ block: 'start' }), cardSel(ids.ask));
      await sleep(1200);
      await shot(pg, 'phone-' + lang + '-0');
      await pg.evaluate((s) => document.querySelector(s).scrollIntoView({ block: 'start' }), cardSel(ids.do));
      await sleep(600);
      await shot(pg, 'phone-' + lang + '-1');
      const doc = await pg.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
      const per = {}; for (const k of ['ask', 'do', 'check']) per[k] = await overflowIn(pg, cardSel(ids[k]));
      check('[phone ' + lang + '] 넘침 없음(페이지 가로 스크롤 없음, 카드마다 안쪽)', doc.sw <= doc.iw + 1 && Object.values(per).every((x) => x && x.ok), { doc, per });
      const shape = await pg.evaluate((ids) => Object.fromEntries(Object.entries(ids).map(([k, id]) => { const c = document.querySelector('[data-role=mp-todo][data-id="' + id + '"]'); return [k, c ? { kind: (c.querySelector('[data-role=mp-todo-kind]') || {}).textContent, opts: [...c.querySelectorAll('.mt-mp-opt')].map((b) => b.dataset.action), pri: [...c.querySelectorAll('.mt-mp-opt')].some((b) => b.classList.contains('pri')), rec: c.querySelectorAll('[data-role=mp-todo-rec]').length, reply: !!c.querySelector('[data-role=mp-todo-reply]') } : null]; })), ids);
      const word = lang === 'ko' ? '결정' : 'Decide';
      check('[phone ' + lang + '] 한 꼴: 꼬리표 하나, 보기(primary 없음, 추천 하나), 자유 답 칸 늘', Object.values(shape).every((s) => s && s.kind === word && s.reply && !s.pri) && shape.ask.rec === 1 && shape.do.opts.join() === 'mp-todo-done' && shape.check.opts.join() === 'mp-todo-ok,mp-todo-fail', shape);
      check('[phone ' + lang + '] 페이지 오류 없음', errs.length === 0, errs.slice(0, 3));
      await ctx.close();
    }
  } finally { await browser.close(); sim.close && sim.close(); call('settings.set', { key: 'language', value: 'ko' }); }
}

async function stop() {
  try { for (const c of open()) call('decision.ignore', { id: c.id }); } catch {}
  try { if (sess(LEAD)) log(atrium('kill', LEAD, '--yes').trim().slice(0, 200)); } catch (e) { log('kill ' + String(e.message).slice(0, 160)); }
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
