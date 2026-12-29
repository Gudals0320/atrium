// 휴대폰 할 일 카드 단추를 PC와 같게(2026-12-13) 창 시험: 휴대폰 폭(390·320)에서 결정·실행·확인·나중·폭주·PC·레인 카드마다 무시가 보이고,
// 미루기 메뉴(1시간·내일 아침·날짜 고르기)·실행 카드 명령 복사·나중 카드 꺼내기·무시가 눌러 동작하며, 카드·페이지가 오른쪽으로 넘치지 않는다.
// 판: 따로 띄운 개발용 판(atrium-dev-ptacts, 48171, backend/.dev)만. 휴대폰 흉내 프록시 48271. 실제 판(47800)·실제 대화는 쓰지 않는다.
// 진짜 카드(결정·실행·확인·나중)는 말을 걸지 않는 haiku 리드 신원(lib/board-agent.mjs)으로 만들고, 폭주·PC·레인 카드만 페이지 안 흉내(phone.cards, 판 API는 가로챈다).
// 실행: node app/test/e2e/phone-todo-acts.mjs <setup|phone|stop> [round]   결과는 워크트리의 experiments/phone-todo-acts/<round>/(저장소 밖).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { labDir } from './lib/lab.mjs';

const WHAT = process.argv[2] || 'phone';
const TAG = process.argv[3] || 'after';
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev');
const OUT = path.join(REPO, 'experiments', 'phone-todo-acts', TAG);
const BOARD = 'atrium-dev-ptacts', PORT = '48171', SIM = 48271;
const FOLDER = labDir('mtask-ptacts-a'), CONVOS = labDir('mtask-ptacts-projects');
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_|MT_HERDR|CLAUDECODE$|CLAUDE_CODE_|CLAUDE_EFFORT|CLAUDE_PID$|CLAUDE_AGENT_SDK|ELECTRON_RUN_AS_NODE)/.test(k)) delete process.env[k];
process.env.MT_E2E_OUT = path.relative(path.join(REPO, 'experiments'), OUT);
const L = await import('./p59-lib.mjs');
const { NAME, LOGIN, LAPTOP_A } = L;
const ENV = {
  ATRIUM_TERMINAL_SESSION: BOARD, ATRIUM_HERDR_SESSION: BOARD, ATRIUM_PORT: PORT,
  ATRIUM_DATA_DIR: path.join(DEV, 'ptacts-data'), ATRIUM_APP_USERDATA: path.join(DEV, 'ptacts-app'),
  ATRIUM_CLAUDE_PROJECTS: CONVOS, ATRIUM_CLAUDE_DESKTOP: 'none', ATRIUM_TEST_PREFIX: 'mtask-ptacts-', ATRIUM_USAGE_PROBE: 'off',
  ATRIUM_TAILSCALE: path.join(REPO, 'app', 'test', 'e2e', 'p49-fake-tailscale.mjs'), P49_FAKE_TS_PORT: PORT,
  ATRIUM_WEB_HOSTS: NAME + ':' + SIM + ',localhost:' + SIM,
};
Object.assign(process.env, ENV);
fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(CONVOS, { recursive: true });
const { logger, sleep } = await import('./harness.mjs');
const { assertTestBoard } = await import('./p9-guard.mjs');
assertTestBoard(ENV, { root: DEV });
const { boardAgent } = await import('./lib/board-agent.mjs');

const log = logger('ptacts-' + WHAT + '-' + TAG);
const atrium = (...a) => execFileSync(process.execPath, [path.join(REPO, 'backend', 'bin', 'atrium.mjs'), '--dev', ...a], { encoding: 'utf8', env: process.env, timeout: 180000 });
const call = (m, p = {}) => JSON.parse(atrium('--json', 'call', m, JSON.stringify(p)));
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); log((ok ? 'PASS ' : 'FAIL ') + name + (detail !== '' ? ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 1600)) : '')); };
const shot = (pg, name, opts = {}) => pg.screenshot({ path: path.join(OUT, name + '.png'), ...opts }).then(() => log('그림 ' + name + '.png')).catch((e) => log('스크린숏 실패 ' + name + ' ' + e.message.slice(0, 80)));
const LEAD = 'ptacts-lead';
const SETTLE = 1000; // 목록 모양이 바뀐 직후의 누름 보호(P439 use-shape-guard, #964)가 풀릴 때까지
const sess = (n) => call('session.list').find((s) => s.name === n);
const all = () => call('decision.list').cards || [];
const cardNow = (id) => all().find((c) => c.id === id) || null;
async function waitFor(fn, ms = 15000, every = 300) { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) return null; await sleep(every); } }

async function freshCards() {
  for (const c of all()) try { call('decision.ignore', { id: c.id }); } catch {}
  const ag = boardAgent({ env: ENV });
  const a = await ag.ask(LEAD, '캐시 계층을 어떻게 할까요? 지금 같은 자료를 세 번 읽습니다', { options: ['A안: 만료 시간만 줄이기 (권장)', 'B안: 캐시 계층 걷어 내기'] }); await sleep(30);
  const d = await ag.todo(LEAD, '배포 전에 클라우드 계정에 로그인해 주세요', { cmds: ['gcloud auth login --update-adc --no-launch-browser --project=a-very-long-project-identifier-that-goes-on-and-on', 'npm run deploy'] }); await sleep(30);
  const k = await ag.todo(LEAD, '설정 창의 새 단추가 좁은 창에서도 다 보이는지 확인해 주세요', { check: true }); await sleep(30);
  const p = await ag.ask(LEAD, '다음 릴리즈는 언제 낼까요?', { options: ['이번 주', '다음 주'] }); await sleep(30);
  const l = await ag.todo(LEAD, 'dev 빌드가 나오면 휴대폰으로 열어 보기', { later: 'dev 빌드가 나오면' });
  return { ask: a.id, do: d.id, check: k.id, pick: p.id, later: l.id };
}

async function setup() {
  log(atrium('backend', 'start').trim().slice(0, 300));
  fs.mkdirSync(FOLDER, { recursive: true }); fs.writeFileSync(path.join(FOLDER, 'README.md'), '# mtask-ptacts-a\n');
  call('workspace.open', { path: FOLDER, select: true });
  for (const [key, value] of [['language', 'ko'], ['autoDecisions', false], ['todoTidyMode', 'off'], ['sleepAfterMin', 0], ['sessionSleepAfterMin', 0]]) { try { call('settings.set', { key, value }); } catch (e) { log('set ' + key + ': ' + String(e.message).split('\n')[0]); } }
  const ag = boardAgent({ env: ENV });
  if (!sess(LEAD)) await ag.lead(LEAD, { cwd: FOLDER });
  check('판 세션 ready', sess(LEAD) && sess(LEAD).state === 'ready', call('session.list').map((s) => s.name + ':' + s.state));
}

// 카드 안 모든 요소가 카드 오른쪽 끝·화면 오른쪽 끝을 넘지 않고, 단추마다 화면 안인가
const fitOf = (pg, sel) => pg.evaluate((sel) => {
  const box = document.querySelector(sel); if (!box) return null;
  const vw = document.documentElement.clientWidth; const b = box.getBoundingClientRect(); let worst = null;
  for (const el of box.querySelectorAll('*')) { const r = el.getBoundingClientRect(); if (!r.width) continue; const over = Math.round(r.right - Math.min(b.right, vw)); if (over > 1 && (!worst || over > worst.over)) worst = { over, tag: el.tagName, cls: String(el.className).slice(0, 60), text: (el.textContent || '').slice(0, 40) }; }
  const btns = [...box.querySelectorAll('button')].filter((x) => x.getBoundingClientRect().width).map((x) => { const r = x.getBoundingClientRect(); return { a: x.dataset.action || x.textContent.slice(0, 12), left: Math.round(r.left), right: Math.round(r.right) }; });
  return { ok: !worst && b.right <= vw + 1 && box.scrollWidth <= box.clientWidth + 1 && btns.every((x) => x.left >= 0 && x.right <= vw + 1), vw, right: Math.round(b.right), worst, btns };
}, sel);
const actsOf = (pg, sel) => pg.evaluate((sel) => { const e = document.querySelector(sel); return e ? [...e.querySelectorAll('button')].map((b) => b.dataset.action || '') : null; }, sel);

const SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const pwDir = path.join(process.env.LOCALAPPDATA || '', 'ms-playwright');
const chromeExe = (() => { try { return fs.readdirSync(pwDir).filter((x) => /^chromium-\d+$/.test(x)).sort().reverse().map((x) => path.join(pwDir, x, 'chrome-win64', 'chrome.exe')).find((f) => fs.existsSync(f)); } catch { return null; } })();
// 흉내 판 카드(폭주·PC·레인). 판 API 부름은 가로챈다(id 95000 이상)
const fakeCards = (sid) => [
  { id: 95201, kind: 'guard', sessionId: sid, name: LEAD, question: 'guard', options: [], why: null, createdAt: Date.now() - 120000, deferred: false, wakeAt: null },
  { id: 95202, kind: 'guard', sessionId: '@pc', name: 'PC', question: 'pc', options: [], why: null, createdAt: Date.now() - 60000, deferred: false, wakeAt: null, guard: { scope: 'pc' } },
  { id: 95203, kind: 'guard', sessionId: '@lane', name: 'lane', question: '', options: [], why: null, createdAt: Date.now() - 30000, deferred: false, wakeAt: null, guard: { scope: 'lane', planId: 1, no: 1, name: '레인 개편', why: 'orphan' } },
];

async function round(browser, lang, w, h) {
  call('settings.set', { key: 'language', value: lang });
  const ids = await freshCards();
  const tag = '[' + TAG + ' ' + lang + ' ' + w + '] ';
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, screen: { width: w, height: h }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: SAFARI, locale: lang === 'ko' ? 'ko-KR' : 'en-US', reducedMotion: 'reduce' });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: 'http://localhost:' + SIM }).catch(() => {});
  const pg = await ctx.newPage();
  const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
  await pg.goto('http://localhost:' + SIM + '/');
  await pg.waitForSelector('[data-role=pair]', { timeout: 30000 });
  await pg.fill('[data-field=pair-code]', call('device.code').code);
  await pg.click('[data-action=pair-submit]');
  await pg.waitForFunction(() => window.__mt && window.__mt.api && window.__mt.api.conn.phase === 'open' && window.__mtMobile, null, { timeout: 60000 });
  await sleep(1200);
  await pg.evaluate(() => window.__mtMobile.tab('home')); await sleep(300);
  const C = (id) => '[data-role=mp-todo][data-id="' + id + '"]';
  await pg.waitForSelector(C(ids.pick), { timeout: 20000 }); await sleep(600);
  await shot(pg, lang + '-' + w + '-1-cards', { fullPage: true });
  // 1. 지금 카드(결정·실행·확인): 미루기·무시가 보이고 화면 안
  for (const k of ['ask', 'do', 'check']) {
    const acts = await actsOf(pg, C(ids[k])); const fit = await fitOf(pg, C(ids[k]));
    check(tag + k + ' 카드: 미루기·무시 단추, 넘침 없음', acts && acts.includes('mp-todo-snooze') && acts.includes('mp-todo-ignore') && fit && fit.ok, { acts, fit });
  }
  // 2. 실행 카드: 명령 둘과 복사
  const cmds = await pg.$$eval(C(ids.do) + ' [data-role=mp-todo-cmd]', (xs) => xs.map((x) => x.querySelector('code').textContent));
  check(tag + '실행 카드: 명령마다 줄과 복사 단추', cmds.length === 2 && /gcloud auth login/.test(cmds[0]), cmds);
  await pg.click(C(ids.do) + ' [data-role=mp-todo-cmd]:nth-child(2) [data-action=mp-todo-copy]'); await sleep(250);
  const copied = await pg.$eval(C(ids.do) + ' [data-role=mp-todo-cmd]:nth-child(2) [data-action=mp-todo-copy]', (b) => b.textContent);
  const clip = await pg.evaluate(() => navigator.clipboard.readText().catch(() => null));
  check(tag + '복사 → 단추가 "복사함", 클립보드에 그 명령', copied === (lang === 'ko' ? '복사함' : 'Copied') && (clip == null || clip === 'npm run deploy'), { copied, clip });
  // 3. 미루기 메뉴: 1시간·내일 아침·날짜 고르기·닫기, 날짜 칸을 열어도 넘침 없음
  await pg.click(C(ids.pick) + ' [data-action=mp-todo-snooze]'); await sleep(200);
  const menu = await actsOf(pg, C(ids.pick) + ' [data-role=mp-snooze-menu]');
  check(tag + '미루기 메뉴: PC와 같은 세 때와 닫기', menu && ['mp-snooze-hour', 'mp-snooze-morning', 'mp-snooze-pick', 'mp-snooze-cancel'].every((a) => menu.includes(a)), menu);
  await pg.click(C(ids.pick) + ' [data-action=mp-snooze-pick]'); await sleep(200);
  const fitPick = await fitOf(pg, C(ids.pick));
  check(tag + '날짜 고르기 칸을 연 카드: 넘침 없음', fitPick && fitPick.ok, fitPick);
  await pg.evaluate((s) => document.querySelector(s).scrollIntoView({ block: 'center' }), C(ids.pick));
  await shot(pg, lang + '-' + w + '-2-snooze-pick');
  const tmr = new Date(Date.now() + 86400000); const p2 = (n) => String(n).padStart(2, '0');
  const val = tmr.getFullYear() + '-' + p2(tmr.getMonth() + 1) + '-' + p2(tmr.getDate()) + 'T10:00';
  await pg.fill(C(ids.pick) + ' [data-field=mp-snooze-when]', val);
  await pg.click(C(ids.pick) + ' [data-action=mp-snooze-set]');
  const pk = await waitFor(() => { const c = cardNow(ids.pick); return c && c.deferred ? c : null; });
  const want = new Date(tmr.getFullYear(), tmr.getMonth(), tmr.getDate(), 10, 0).getTime();
  check(tag + '날짜 고르기 미루기 → 판 카드가 그때까지 미룸', pk && pk.wakeAt === want, pk && { wakeAt: pk.wakeAt, want });
  await sleep(SETTLE);
  // 4. 1시간 미루기(실행 카드)
  await pg.click(C(ids.do) + ' [data-action=mp-todo-snooze]'); await sleep(150);
  await pg.click(C(ids.do) + ' [data-action=mp-snooze-hour]');
  const dk = await waitFor(() => { const c = cardNow(ids.do); return c && c.deferred ? c : null; });
  check(tag + '1시간 미루기 → 판 카드 미룸(약 1시간 뒤)', dk && Math.abs(dk.wakeAt - (Date.now() + 3600000)) < 120000, dk && { wakeAt: dk.wakeAt });
  await sleep(SETTLE);
  // 5. 확인 카드 무시 → 판 카드가 열린 목록에서 빠지고 화면에서도 빠진다
  await pg.click(C(ids.check) + ' [data-action=mp-todo-ignore]');
  const gone = await waitFor(() => !cardNow(ids.check));
  const goneUi = await waitFor(async () => !(await pg.$(C(ids.check) + ':not([data-later])')), 5000);
  check(tag + '확인 카드 무시 → 판에서 닫힘(세션에 아무것도 안 감), 화면에서 빠짐', gone && goneUi);
  await sleep(SETTLE);
  // 6. 나중 카드: 꺼내기·무시(펼친 묶음)
  await pg.click('[data-action=mp-later-toggle]'); await sleep(300);
  const lacts = await actsOf(pg, C(ids.later) + '[data-later]');
  const lfit = await fitOf(pg, C(ids.later) + '[data-later]');
  check(tag + '나중 카드: 꺼내기·무시, 넘침 없음', lacts && lacts.includes('mp-later-raise') && lacts.includes('mp-todo-ignore') && lfit && lfit.ok, { lacts, lfit });
  await pg.evaluate((s) => { const e = document.querySelector(s); if (e) e.scrollIntoView({ block: 'center' }); }, C(ids.later) + '[data-later]');
  await shot(pg, lang + '-' + w + '-3-later');
  await pg.click(C(ids.later) + '[data-later] [data-action=mp-todo-ignore]');
  check(tag + '나중 카드 무시 → 판에서 닫힘', await waitFor(() => !cardNow(ids.later)));
  // 7. 흉내 판 카드(폭주·PC·레인): 무시·미루기가 보이고, 무시는 decision.ignore { id }
  const sent = [];
  await pg.exposeFunction('__ptSent', (m, p) => { sent.push({ m, p }); });
  await pg.evaluate(() => { const api = window.__mt.api; const orig = api.call.bind(api); api.call = (m, p, o) => { if (p && p.id >= 95000) { window.__ptSent(m, p); return Promise.resolve({ ok: true }); } return orig(m, p, o); }; });
  const real = all().filter((c) => !c.deferred);
  await pg.evaluate((cs) => window.__mt.api.emit('phone.cards', { cards: cs }), [...real, ...fakeCards(sess(LEAD).sessionId)]); await sleep(SETTLE);
  for (const id of [95201, 95202, 95203]) {
    const acts = await actsOf(pg, C(id)); const fit = await fitOf(pg, C(id));
    check(tag + '판 카드 ' + id + ': 미루기·무시, 넘침 없음', acts && acts.includes('mp-todo-snooze') && acts.includes('mp-todo-ignore') && fit && fit.ok, { acts, fit });
  }
  await shot(pg, lang + '-' + w + '-4-board-cards', { fullPage: true });
  await pg.click(C(95201) + ' [data-action=mp-todo-ignore]'); await sleep(500);
  check(tag + '폭주 카드 무시 → decision.ignore { id }', sent.some((s) => s.m === 'decision.ignore' && s.p.id === 95201), sent);
  const doc = await pg.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
  check(tag + '페이지 가로 스크롤 없음', doc.sw <= doc.iw + 1, doc);
  check(tag + '페이지 오류 없음', errs.length === 0, errs.slice(0, 3));
  await ctx.close();
}

async function phone() {
  const pw = await import('playwright');
  const toUrl = (p) => 'file:///' + p.replace(/\\/g, '/');
  const { startTsSim } = await import(toUrl(path.join(REPO, 'backend', 'tools', 'ts-sim-proxy.mjs')));
  const sim = startTsSim({ listen: SIM, target: Number(PORT), name: NAME, login: LOGIN, keepOrigin: true }); sim.cfg.ip = LAPTOP_A;
  await sim.ready;
  const browser = await pw.chromium.launch({ headless: true, ...(chromeExe ? { executablePath: chromeExe } : {}) });
  try {
    for (const [lang, w, h] of [['ko', 390, 844], ['ko', 320, 568], ['en', 360, 740]]) await round(browser, lang, w, h);
  } finally { await browser.close(); sim.close && sim.close(); call('settings.set', { key: 'language', value: 'ko' }); }
}

async function stop() {
  try { for (const c of all()) call('decision.ignore', { id: c.id }); } catch {}
  try { if (sess(LEAD)) log(atrium('kill', LEAD, '--yes').trim().slice(0, 200)); } catch (e) { log('kill ' + String(e.message).slice(0, 160)); }
  await sleep(2000);
  try { log(atrium('terminal', 'stop', '--yes').trim().slice(0, 200)); } catch (e) { log('terminal stop ' + String(e.message).slice(0, 160)); }
  try { log(atrium('backend', 'stop').trim().slice(0, 200)); } catch (e) { log('backend stop ' + String(e.message).slice(0, 160)); }
}

if (WHAT === 'setup') await setup();
else if (WHAT === 'phone') await phone();
else if (WHAT === 'stop') await stop();
const fail = results.filter((r) => !r.ok);
fs.writeFileSync(path.join(OUT, WHAT + '-results.json'), JSON.stringify(results, null, 1));
log('결과 ' + (results.length - fail.length) + '/' + results.length);
process.exit(fail.length ? 1 : 0);
