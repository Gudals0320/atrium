// P436 창 시험: 받는 이(@태그) 없이 보낸 글은 판 가운데 세션으로 간다. 고를 세션이 없으면 알리고 보내지 않는다. 그림(ko·en)과 판정.
// 1) 사람이 친 글(태그 없음)을 두고 판을 b 가운데로 옮겨 Enter → @b로 가고 "판 가운데 세션 @b" 알림, 2) Ctrl+Enter도 가운데 세션(스티어링 그대로),
// 3) 빈 곳을 보며 보내면 "보낼 세션이 없습니다" 알림, 글은 그대로, 4) @태그를 쓰면 그 세션 그대로, 5) 세션 맵이 열린 동안은 예전처럼 @이름을 달라고 알린다.
// 판: 따로 띄운 개발용 판(atrium-dev-p436, 48128, backend/.dev)만. 창의 원격 디버깅 포트 9609. 한 번에 한 창.
// 세션: claude haiku 둘(p436-a, p436-b)과 셸 하나(p436-s, 받지 않으니 후보가 아니다).
// 실행: node app/test/e2e/p436-pick.mjs <setup|shots|stop> [round]. 결과는 experiments/p436/<round>/(저장소 밖). P436_LANG=en이면 영어
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const WHAT = process.argv[2] || 'shots';
const LANG = process.env.P436_LANG || 'ko';
const ROUND = process.argv[3] || `after-${LANG}`;
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev');
const OUT = path.join(REPO, 'experiments', 'p436', ROUND);
const BOARD = 'atrium-dev-p436', PORT = '48128', DEBUG = '9609';
const DIR = 'C:\\Workspace\\mtask-p436-a';
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_|CLAUDECODE$|CLAUDE_CODE_)/.test(k)) delete process.env[k];
process.env.MT_E2E_OUT = path.relative(path.join(REPO, 'experiments'), OUT);
const ENV = {
  ATRIUM_TERMINAL_SESSION: BOARD, ATRIUM_HERDR_SESSION: BOARD, ATRIUM_PORT: PORT,
  ATRIUM_DATA_DIR: path.join(DEV, 'data'), ATRIUM_APP_USERDATA: path.join(DEV, 'app'),
  ATRIUM_CLAUDE_PROJECTS: path.join(DEV, 'p436', 'convos'), ATRIUM_CLAUDE_DESKTOP: 'none', ATRIUM_TEST_PREFIX: 'p436-none-',
};
Object.assign(process.env, ENV);
fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(ENV.ATRIUM_CLAUDE_PROJECTS, { recursive: true });
const { logger, sleep, launch, closeApp } = await import('./harness.mjs');
const { assertTestBoard } = await import('./p9-guard.mjs');
assertTestBoard(ENV, { root: DEV });
const log = logger(`p436-${WHAT}-${ROUND}`);
const DICT = (await import(`../../src/renderer/locales/${LANG}.js`)).default;
const say = (k, v = {}) => k.split('.').reduce((o, x) => o && o[x], DICT).replace(/\{(\w+)\}/g, (_, n) => v[n]);
const atrium = (...a) => execFileSync(process.execPath, [path.join(REPO, 'backend', 'bin', 'atrium.mjs'), '--dev', ...a], { encoding: 'utf8', env: process.env, timeout: 180000 });
const call = (m, p = {}) => JSON.parse(atrium('--json', 'call', m, JSON.stringify(p)));
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 1600)}` : ''}`); };
const AWAKE = ['--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'];
const shot = (pg, name, opts = {}) => pg.screenshot({ path: path.join(OUT, `${name}.png`), ...opts }).then(() => log(`그림 ${name}.png`)).catch((e) => log(`스크린숏 실패 ${name} ${e.message.slice(0, 80)}`));
async function awayWin(app) { return app.evaluate(({ BrowserWindow, screen }) => { const w = BrowserWindow.getAllWindows()[0]; if (!w) return null; const ds = screen.getAllDisplays(); const left = Math.min(...ds.map((d) => d.bounds.x)); const b = w.getBounds(); w.setPosition(left - b.width - 200, 40); return w.getBounds(); }).catch((e) => ({ err: e.message })); }

const NAMES = ['p436-a', 'p436-b'];
async function setup() {
  fs.mkdirSync(DIR, { recursive: true });
  log(atrium('backend', 'start').trim().slice(0, 300));
  call('settings.set', { key: 'usageProbe', value: false });
  const have = new Set(call('session.list').map((s) => s.name));
  for (const n of NAMES) if (!have.has(n)) log(atrium('--json', 'spawn', DIR, '--model', 'haiku', '--name', n).slice(0, 160));
  if (!have.has('p436-s')) log(atrium('--json', 'spawn', DIR, '--kind', 'shell', '--name', 'p436-s').slice(0, 160));
  await sleep(8000);
  const list = call('session.list');
  check('세션 셋이 떴다', [...NAMES, 'p436-s'].every((n) => list.some((s) => s.name === n)), list.map((s) => [s.name, s.state]));
}

const W = 1600, H = 1000;
async function shots() {
  const { app, page } = await launch({ log, env: { ...ENV }, args: [`--remote-debugging-port=${DEBUG}`, ...AWAKE] });
  try {
    await awayWin(app);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: W, height: H }).catch(() => {});
    await page.waitForFunction(() => window.__mt && window.__mt.getState().boardLoaded, null, { timeout: 60000 }); await sleep(2500);
    call('settings.set', { key: 'language', value: LANG }); await sleep(800);
    const info = () => page.evaluate(() => {
      const st = window.__mt.getState();
      const ta = document.querySelector('[data-role=command]');
      return { text: ta ? ta.value : null, toasts: st.toasts.map((x) => x.text), deliveries: [...st.deliveries.values()].map((d) => ({ id: d.deliveryId, name: d.name, status: d.status, steer: d.steer || null })), vp: st.vpNow };
    });
    const rects = await page.evaluate(() => { const st = window.__mt.getState(); return [...st.nodes].map(([id, r]) => ({ id, name: (st.sessions.get(id) || {}).name, kind: (st.sessions.get(id) || {}).kind, x: r.x, y: r.y, w: r.w, h: r.h })); });
    log('노드 ' + JSON.stringify(rects));
    const R = Object.fromEntries(rects.map((r) => [r.name, r]));
    const nav = async (r, wait = 1100) => { await page.evaluate((r) => window.__mt.getState().navigateToRect(r, 0), r); await sleep(wait); };
    const box = (r) => ({ x: r.x, y: r.y, w: r.w, h: r.h });
    const a = R['p436-a'], b = R['p436-b'];
    // 사람이 친 글(태그 없음): 초점을 주면 시선 태그가 들어오므로 모두 지우고 친다
    const typeBare = async (s) => { await page.click('[data-role=command]'); await sleep(250); await page.keyboard.press('Control+A'); await page.keyboard.press('Backspace'); await page.keyboard.type(s); await sleep(200); };
    // 보낸 session.send 값을 적어 둔다(스티어링 칸 확인). 창의 API 객체(window.__mt.api)를 감싼다
    await page.evaluate(() => { const api = window.__mt.api; if (api.__p436) return; const orig = api.call.bind(api); window.__p436Sends = []; api.call = (m, p) => { if (m === 'session.send') window.__p436Sends.push(p); return orig(m, p); }; api.__p436 = true; });
    const lastSend = () => page.evaluate(() => window.__p436Sends[window.__p436Sends.length - 1] || null);
    const before = (await info()).deliveries.map((d) => d.id);
    const newOnes = async (seen) => (await info()).deliveries.filter((d) => !seen.includes(d.id));

    // 1) a 가운데에서 글을 치고, 판을 b 가운데로 옮긴 뒤 Enter → @b
    await nav(box(a)); await typeBare('p436 hello, reply with just ok');
    await nav(box(b), 1200);
    let s = await info(); check('사람이 친 글은 태그 없이 그대로', s.text === 'p436 hello, reply with just ok', s.text);
    await page.focus('[data-role=command]'); await page.keyboard.press('Enter'); await sleep(1500);
    s = await info(); const d1 = await newOnes(before); log('보냄 ' + JSON.stringify({ s, d1 }));
    await shot(page, '1-sent-centre');
    check('태그 없이 Enter → 판 가운데 세션(@p436-b)으로, 이름을 밝힌 알림', d1.length === 1 && d1[0].name === 'p436-b' && s.toasts.includes(say('cmdPick.sentCentre', { name: 'p436-b' })) && s.text !== 'p436 hello, reply with just ok', { d1, toasts: s.toasts, text: s.text });
    // 2) Ctrl+Enter도 가운데 세션(a로 옮겨서)
    await nav(box(a)); const seen2 = (await info()).deliveries.map((d) => d.id);
    await typeBare('p436 steer, reply with just ok'); await page.keyboard.press('Control+Enter'); await sleep(1500);
    s = await info(); const d2 = await newOnes(seen2); const p2 = await lastSend(); log('Ctrl+Enter ' + JSON.stringify({ s, d2, p2 }));
    await shot(page, '2-steer-centre');
    check('태그 없이 Ctrl+Enter → 가운데 세션(@p436-a), 스티어링을 실어 보냄', d2.length === 1 && d2[0].name === 'p436-a' && p2 && p2.steer === true && /^@p436-a /.test(p2.text) && s.toasts.includes(say('cmdPick.sentCentre', { name: 'p436-a' })), { d2, p2, toasts: s.toasts });
    // 3) 빈 곳을 보며 보내면 알리고 보내지 않는다
    await nav({ x: a.x + 30000, y: a.y + 30000, w: a.w, h: a.h }); const seen3 = (await info()).deliveries.map((d) => d.id);
    await typeBare('p436 nobody here'); await page.keyboard.press('Enter'); await sleep(900);
    s = await info(); const d3 = await newOnes(seen3); log('빈 곳 ' + JSON.stringify({ s, d3 }));
    await shot(page, '3-none-in-view');
    check('화면에 세션이 없으면 보내지 않고 알린다, 글은 그대로', d3.length === 0 && s.text === 'p436 nobody here' && s.toasts.includes(say('cmdPick.noneInView')), { d3, toasts: s.toasts, text: s.text });
    // 4) @태그는 그대로(가운데가 b여도 @p436-a로)
    await nav(box(b)); const seen4 = (await info()).deliveries.map((d) => d.id);
    await typeBare('@p436-a p436 tagged, reply with just ok'); await page.keyboard.press('Enter'); await sleep(1500);
    s = await info(); const d4 = await newOnes(seen4); log('태그 ' + JSON.stringify({ s, d4 }));
    check('@태그는 그대로 그 세션으로, 가운데 알림 없음', d4.length === 1 && d4[0].name === 'p436-a' && !s.toasts.includes(say('cmdPick.sentCentre', { name: 'p436-b' })), { d4, toasts: s.toasts });
    // 5) 세션 맵이 열린 동안은 예전처럼 @이름을 달라고 알린다
    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    await page.click('[data-action="mission-rail"]').catch((e) => log('맵 단추 ' + e.message.slice(0, 80))); await sleep(1200);
    const mapOpen = await page.evaluate(() => window.__mt.getState().missionOpen);
    if (mapOpen) {
      const seen5 = (await info()).deliveries.map((d) => d.id);
      await typeBare('p436 map'); await page.keyboard.press('Enter'); await sleep(900);
      s = await info(); const d5 = await newOnes(seen5); log('맵 ' + JSON.stringify({ s, d5 }));
      await shot(page, '5-map-refuse');
      check('세션 맵이 열린 동안: 보내지 않고 @이름 안내', d5.length === 0 && s.toasts.includes(say('cmd.needTarget')), { d5, toasts: s.toasts });
      await page.click('[data-role=command]'); await page.keyboard.press('Control+A'); await page.keyboard.press('Backspace');
      await page.click('[data-action="mission-rail"]').catch(() => {}); await sleep(600);
    } else check('세션 맵 열기(m)', false, '맵이 열리지 않음');
  } finally { await closeApp(app).catch(() => {}); }
}

async function stopAll() {
  for (const n of [...NAMES, 'p436-s']) { try { if (call('session.list').some((s) => s.name === n)) log(atrium('kill', n, '--yes')); } catch (e) { log('kill ' + e.message); } }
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
  fs.writeFileSync(path.join(OUT, `p436-${WHAT}.json`), JSON.stringify({ results }, null, 2));
  const bad = results.filter((r) => !r.ok);
  log(`결과 ${results.length - bad.length}/${results.length} 통과${bad.length ? ` 실패: ${bad.map((b) => b.name).join(', ')}` : ''}`);
  process.exit(bad.length ? 1 : 0);
}
