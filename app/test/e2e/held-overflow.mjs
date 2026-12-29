// 붙잡힌 답 줄 넘침(2026-12-12) 창 시험: 할 일 카드에 긴 자유 답을 하면 목록 맨 위 붙잡힌 답 줄(되돌리기·지금 보내기)이 남는다.
// 답 글이 아무리 길어도 그 줄의 단추가 화면(휴대폰 390px) 안에 있고 줄·페이지가 가로로 넘치지 않는다(PC 할 일 목록도 같이 본다).
// 판: 따로 띄운 개발용 판(atrium-dev-heldov, 48161, backend/.dev)만. 창 원격 디버깅 9641, 휴대폰 흉내 프록시 48261.
// 실행: node app/test/e2e/held-overflow.mjs <setup|pc|phone|stop> [round]   결과는 워크트리의 experiments/held-overflow/<round>/(저장소 밖).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { labDir } from './lib/lab.mjs';

const WHAT = process.argv[2] || 'pc';
const TAG = process.argv[3] || 'round-1';
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev');
const OUT = path.join(REPO, 'experiments', 'held-overflow', TAG);
const BOARD = 'atrium-dev-heldov', PORT = '48161', DEBUG = '9641', SIM = 48261;
const FOLDER = labDir('mtask-heldov-a'), CONVOS = labDir('mtask-heldov-projects');
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_|MT_HERDR|CLAUDECODE$|CLAUDE_CODE_|CLAUDE_EFFORT|CLAUDE_PID$|CLAUDE_AGENT_SDK|ELECTRON_RUN_AS_NODE)/.test(k)) delete process.env[k];
process.env.MT_E2E_OUT = path.relative(path.join(REPO, 'experiments'), OUT);
const L = await import('./p59-lib.mjs');
const { NAME, LOGIN, LAPTOP_A } = L;
const ENV = {
  ATRIUM_TERMINAL_SESSION: BOARD, ATRIUM_HERDR_SESSION: BOARD, ATRIUM_PORT: PORT,
  ATRIUM_DATA_DIR: path.join(DEV, 'heldov-data'), ATRIUM_APP_USERDATA: path.join(DEV, 'heldov-app'),
  ATRIUM_CLAUDE_PROJECTS: CONVOS, ATRIUM_CLAUDE_DESKTOP: 'none', ATRIUM_ANSWER_LIST_MS: '600000', ATRIUM_ANSWER_GROUP_MS: '600000', // card-replies: 붙잡은 답·자동 카드를 이 시험의 때에 맞춘다
  ATRIUM_TEST_PREFIX: 'mtask-heldov-', ATRIUM_USAGE_PROBE: 'off',
  ATRIUM_TAILSCALE: path.join(REPO, 'app', 'test', 'e2e', 'p49-fake-tailscale.mjs'), P49_FAKE_TS_PORT: PORT,
  ATRIUM_WEB_HOSTS: NAME + ':' + SIM + ',localhost:' + SIM,
};
Object.assign(process.env, ENV);
fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(CONVOS, { recursive: true });
const { logger, sleep, launch, closeApp } = await import('./harness.mjs');
const { assertTestBoard } = await import('./p9-guard.mjs');
assertTestBoard(ENV, { root: DEV });
const { boardAgent } = await import('./lib/board-agent.mjs');

const log = logger('heldov-' + WHAT + '-' + TAG);
const atrium = (...a) => execFileSync(process.execPath, [path.join(REPO, 'backend', 'bin', 'atrium.mjs'), '--dev', ...a], { encoding: 'utf8', env: process.env, timeout: 180000 });
const call = (m, p = {}) => JSON.parse(atrium('--json', 'call', m, JSON.stringify(p)));
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); log((ok ? 'PASS ' : 'FAIL ') + name + (detail !== '' ? ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 1600)) : '')); };
const shot = (pg, name, opts = {}) => pg.screenshot({ path: path.join(OUT, name + '.png'), ...opts }).then(() => log('그림 ' + name + '.png')).catch((e) => log('스크린숏 실패 ' + name + ' ' + e.message.slice(0, 80)));
const AWAKE = ['--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'];
const LEAD = 'heldov-lead';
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
  fs.mkdirSync(FOLDER, { recursive: true }); fs.writeFileSync(path.join(FOLDER, 'README.md'), '# mtask-heldov-a\n');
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

// 답이 붙잡히게 카드 둘을 연다(하나에 답하면 남은 카드가 답을 붙잡는다)
const LONG_ANSWER = {
  ko: '반쯤 된다: 좁은 창에서 설정 창의 새 단추가 오른쪽 끝에서 잘리고 ' + LONGWORD + ' 쪽 글은 줄바꿈 없이 길게 이어져서 화면 밖으로 나간다. 다시 봐 주세요',
  en: 'Half works: in a narrow window the new button in the settings window is cut at the right edge and the text near ' + LONGWORD + ' runs on without wrapping and leaves the screen. Please look again',
};
// 붙잡힌 답 줄 안 모든 요소가 줄 오른쪽 끝·화면 오른쪽 끝을 넘지 않고, 단추마다 화면 안에 다 보이는가
const heldFit = (pg, sel, btnSel) => pg.evaluate(([sel, btnSel]) => {
  const box = document.querySelector(sel); if (!box) return null;
  const vw = document.documentElement.clientWidth;
  const b = box.getBoundingClientRect();
  const btns = [...box.querySelectorAll(btnSel)].map((x) => { const r = x.getBoundingClientRect(); return { a: x.dataset.action, left: Math.round(r.left), right: Math.round(r.right), w: Math.round(r.width) }; });
  let worst = null;
  for (const el of box.querySelectorAll('*')) { const r = el.getBoundingClientRect(); if (!r.width) continue; const over = Math.round(r.right - Math.min(b.right, vw)); if (over > 1 && (!worst || over > worst.over)) worst = { over, tag: el.tagName, cls: String(el.className).slice(0, 60), text: (el.textContent || '').slice(0, 40) }; }
  return { ok: !worst && b.right <= vw + 1 && box.scrollWidth <= box.clientWidth + 1 && btns.length > 0 && btns.every((x) => x.left >= 0 && x.right <= vw + 1 && x.w > 20), vw, box: { left: Math.round(b.left), right: Math.round(b.right) }, btns, worst, sw: box.scrollWidth, cw: box.clientWidth, docSw: document.documentElement.scrollWidth };
}, [sel, btnSel]);

// ---------- PC ----------
async function pcRound(page, lang, width) {
  call('settings.set', { key: 'language', value: lang }); await sleep(1200);
  const ids = await freshCards(lang);
  await page.setViewportSize({ width, height: 900 }).catch(() => {}); await sleep(500);
  if (!(await page.$('[data-role=decisions-list]'))) { await page.click('[data-role=decisions]'); await sleep(800); }
  const Lst = '[data-role=decisions-list]';
  const cardSel = (id) => Lst + ' [data-role=decision][data-id="' + id + '"]';
  await page.waitForSelector(cardSel(ids.check), { timeout: 15000 }); await sleep(700);
  await page.fill(cardSel(ids.check) + ' [data-field=decision-text]', LONG_ANSWER[lang]);
  await page.click(cardSel(ids.check) + ' [data-action=decision-send]');
  const H = Lst + ' [data-role=decision-held]';
  const got = await page.waitForSelector(H + ' [data-action=decision-flush]', { timeout: 10000 }).catch(() => null);
  await sleep(700);
  await shot(page, 'pc-' + lang + '-' + width + '-held');
  const fit = got ? await heldFit(page, H, 'button') : null;
  check('[pc ' + lang + ' ' + width + '] 긴 답의 붙잡힌 답 줄: 되돌리기·지금 보내기가 목록 안, 넘침 없음', fit && fit.ok && fit.btns.length >= 2, fit);
  const ov = await overflowIn(page, Lst);
  check('[pc ' + lang + ' ' + width + '] 목록 전체 넘침 없음', ov && ov.ok, ov);
  await page.keyboard.press('Escape'); await sleep(300);
}
async function pc() {
  const { app, page } = await launch({ log, env: { ...ENV }, args: ['--remote-debugging-port=' + DEBUG, ...AWAKE] });
  try {
    await page.setViewportSize({ width: 1440, height: 960 }).catch(() => {});
    await sleep(2500);
    for (const lang of ['ko', 'en']) for (const w of [1440, 900]) await pcRound(page, lang, w);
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
    for (const lang of ['ko', 'en']) for (const w of [390, 360]) {
      call('settings.set', { key: 'language', value: lang });
      const ids = await freshCards(lang);
      const ctx = await browser.newContext({ viewport: { width: w, height: 844 }, screen: { width: w, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: SAFARI, locale: lang === 'ko' ? 'ko-KR' : 'en-US', reducedMotion: 'reduce' });
      const pg = await ctx.newPage();
      const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
      await pg.goto('http://localhost:' + SIM + '/');
      await pg.waitForSelector('[data-role=pair]', { timeout: 30000 });
      await pg.fill('[data-field=pair-code]', call('device.code').code);
      await pg.click('[data-action=pair-submit]');
      await pg.waitForSelector('[data-role=mp-ready]', { state: 'attached', timeout: 60000 });
      const cardSel = (id) => '[data-role=mp-todo][data-id="' + id + '"]';
      await pg.waitForSelector(cardSel(ids.check), { timeout: 20000 }); await sleep(800);
      // 확인 카드에 긴 자유 답 → 남은 카드가 답을 붙잡아 맨 위 붙잡힌 답 줄(답 하나: 되돌리기·지금 보내기 한 줄)
      await pg.fill(cardSel(ids.check) + ' [data-role=mp-todo-reply] input', LONG_ANSWER[lang]);
      await pg.press(cardSel(ids.check) + ' [data-role=mp-todo-reply] input', 'Enter');
      const H = '[data-role=mp-held-answers]';
      const got = await pg.waitForSelector(H + ' [data-action=mp-todo-send]', { timeout: 10000 }).catch(() => null);
      await sleep(900);
      if (got) await pg.evaluate((s) => document.querySelector(s).scrollIntoView({ block: 'center' }), H);
      await sleep(300);
      await shot(pg, 'phone-' + lang + '-' + w + '-held');
      const fit = got ? await heldFit(pg, H, 'button') : null;
      check('[phone ' + lang + ' ' + w + '] 긴 답의 붙잡힌 답 줄: 되돌리기·지금 보내기가 화면 안, 넘침 없음', fit && fit.ok && fit.btns.length >= 2, fit);
      const doc = await pg.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
      check('[phone ' + lang + ' ' + w + '] 페이지 가로 스크롤 없음', doc.sw <= doc.iw + 1, doc);
      // 남은 카드들도 넘치지 않는다
      const per = {}; for (const k of ['ask', 'do']) per[k] = await overflowIn(pg, cardSel(ids[k]));
      check('[phone ' + lang + ' ' + w + '] 남은 카드 넘침 없음', Object.values(per).every((x) => x && x.ok), per);
      // 지금 보내기 → 세션이 승인 창에서 기다리면 답은 대기 글이 된다. 세션 화면 아래 대기 글 줄(바로 보내기·취소)이 긴 답 글에도 화면 안
      if (got) await pg.click(H + ' [data-action=mp-todo-send]');
      await waitFor(() => dOf(LEAD).some((d) => d.status === 'queued' && String(d.text || '').includes(LONG_ANSWER[lang].slice(0, 20))), 10000);
      const openBtn = '[data-role=mp-need][data-name="' + LEAD + '"] [data-action=mp-need-open]';
      const canOpen = await pg.waitForSelector(openBtn, { timeout: 10000 }).catch(() => null);
      if (canOpen) await pg.click(openBtn);
      const Q = '[data-role=mp-queue]';
      const gotQ = canOpen ? await pg.waitForSelector(Q + ' button', { timeout: 15000 }).catch(() => null) : null;
      await sleep(800);
      await shot(pg, 'phone-' + lang + '-' + w + '-queue');
      const qfit = gotQ ? await heldFit(pg, Q, 'button') : null;
      check('[phone ' + lang + ' ' + w + '] 세션 화면 대기 글 줄: 긴 답 글에도 바로 보내기·취소가 화면 안', qfit && qfit.ok && qfit.btns.length >= 2, qfit);
      const doc2 = await pg.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
      check('[phone ' + lang + ' ' + w + '] 세션 화면 가로 스크롤 없음', doc2.sw <= doc2.iw + 1, doc2);
      check('[phone ' + lang + ' ' + w + '] 페이지 오류 없음', errs.length === 0, errs.slice(0, 3));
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
else if (WHAT === 'phone') await phone();
else if (WHAT === 'stop') await stop();
const fail = results.filter((r) => !r.ok);
fs.writeFileSync(path.join(OUT, WHAT + '-results.json'), JSON.stringify(results, null, 1));
log('결과 ' + (results.length - fail.length) + '/' + results.length);
process.exit(fail.length ? 1 : 0);
