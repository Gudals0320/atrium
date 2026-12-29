// "내 대화"의 하위 줄 창 시험(CrewStrip.jsx). rows: 0·1·3·5줄, 서브에이전트와 함께·따로, 기다림·오류, 모더레이터, 펼치기, 좁은 칸·낮은 칸, 누르면 캔버스의 그 카드(접힌 워크스페이스에서도, 미끄러지지 않고), 캔버스의 읽기 카드에는 없음
// 모델 턴이 없다: 셸 세션을 띄워 두고 페이지 안에서 Claude 세션처럼 꾸민다. 대화 기록은 지어낸 것이다
// 따로 띄운 개발용 판(atrium-dev-crew, 48149, backend/.dev/cw-*)만 쓴다. 그림·결과는 experiments/crew-strip/(저장소 밖)
// 실행(앱 빌드 뒤): sh scripts/clean-env.sh node app/test/e2e/crew-strip.mjs <setup|rows|stop>
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const WHAT = process.argv[2] || 'rows', BOARD = 'atrium-dev-crew', PORT = '48149';
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev'), OUT = path.join(REPO, 'experiments', 'crew-strip');
const CONVOS = 'C:\\Workspace\\mtask-crew-projects', DIRS = ['web', 'pay', 'docs', 'ops'].map((x) => 'C:\\Workspace\\mtask-crew-' + x);
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_|MT_HERDR|CLAUDECODE|CLAUDE_CODE_|CLAUDE_EFFORT|CLAUDE_PID|CLAUDE_AGENT_SDK|ELECTRON_RUN_AS_NODE)/.test(k)) delete process.env[k];
process.env.MT_E2E_OUT = path.relative(path.join(REPO, 'experiments'), OUT);
const ENV = { ATRIUM_TERMINAL_SESSION: BOARD, ATRIUM_HERDR_SESSION: BOARD, ATRIUM_PORT: PORT, ATRIUM_DATA_DIR: path.join(DEV, 'cw-data'), ATRIUM_APP_USERDATA: path.join(DEV, 'cw-app'),
  ATRIUM_CLAUDE_PROJECTS: CONVOS, ATRIUM_CLAUDE_DESKTOP: 'none', ATRIUM_TEST_PREFIX: 'crew-none-', ATRIUM_USAGE_PROBE: 'off' };
Object.assign(process.env, ENV);
fs.mkdirSync(OUT, { recursive: true });
if (WHAT !== 'stop') for (const d of [CONVOS, ...DIRS]) { fs.mkdirSync(d, { recursive: true }); if (d !== CONVOS) fs.writeFileSync(path.join(d, 'README.md'), '# 시험 폴더\n'); }
const { logger, sleep, launch, closeApp } = await import('./harness.mjs');
(await import('./p9-guard.mjs')).assertTestBoard(ENV, { root: DEV });

const log = logger('crew-' + WHAT), results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); log((ok ? 'PASS ' : 'FAIL ') + name + (detail === '' ? '' : ' — ' + JSON.stringify(detail).slice(0, 900))); };
const atrium = (...a) => execFileSync(process.execPath, [path.join(REPO, 'backend', 'bin', 'atrium.mjs'), '--dev', ...a], { encoding: 'utf8', env: process.env, timeout: 180000 });
const call = (m, p = {}) => JSON.parse(atrium('--json', 'call', m, JSON.stringify(p)));
const HEADS = ['shop-head', 'pay-head', 'docs-head', 'ops-head'], KIDS = ['coupon-form', 'order-table', 'bundle-mod', 'mail-title', 'search-fix', 'icon-set', 'mod-a', 'mod-b'];
const idsOf = () => Object.fromEntries(call('session.list').map((s) => [s.name, s.sessionId]));

const NOW = Date.now(), MIN = 60000;
const MSG = (seq, role, text) => ({ seq, role, at: NOW - (40 - seq) * MIN, parts: [{ type: 'text', text }] });
const FAKE = ({ patch, talk }) => {
  const api = window.__mt.api, call0 = api.call.bind(api), emit0 = api.emit.bind(api); window.__patch = patch; window.__sent = []; window.__subs = {};
  const fix = (r) => (r && window.__patch[r.sessionId] ? { ...r, kind: 'claude', hooked: true, model: 'claude-opus-5-6', ...window.__patch[r.sessionId] } : r);
  window.__push = () => { for (const s of [...window.__mt.getState().sessions.values()]) if (window.__patch[s.sessionId]) emit0('session.updated', fix(s)); };
  window.__set = (id, x) => { window.__patch[id] = { ...window.__patch[id], ...x }; window.__push(); };
  api.call = async (m, p, o) => {
    const id = p && (p.session || p.sessionId);
    if (m === 'session.read' && window.__patch[id]) return p.afterSeq !== undefined && p.afterSeq >= 0 ? { ok: true, rec: 'r-' + id, messages: [], lastSeq: p.afterSeq, subs: window.__subs[id] || null, turn: window.__patch[id].turn || null } : { ok: true, rec: 'r-' + id, messages: talk[id] || [], firstSeq: 0, lastSeq: (talk[id] || []).length - 1, more: false, subs: window.__subs[id] || null, turn: window.__patch[id].turn || null };
    if (['session.send', 'session.wake', 'session.markSeen'].includes(m) && (window.__patch[id] || (p.target && window.__patch[p.target[0]]))) { window.__sent.push([m, p]); return m === 'session.send' ? { deliveries: [{ sessionId: p.target[0], deliveryId: 'x' + window.__sent.length, status: 'queued' }] } : {}; }
    return call0(m, p, o);
  };
  api.emit = (ev, d) => emit0(ev, ev === 'session.updated' ? fix(d) : d);
  window.__push();
};
const idle = { state: 'ready', turn: { startedAt: NOW - 20 * MIN, endedAt: NOW - 12 * MIN }, lastAnswerAt: NOW - 12 * MIN };
const work = (m) => ({ state: 'working', turn: { startedAt: Date.now() - m * MIN, endedAt: null } });
const SUBS = (n) => ({ total: n, running: n, failed: 0, cancelled: 0, items: Array.from({ length: n }, (_, i) => ({ name: ['로그인 폼 조사', '전체 시험 돌리기', '문서 찾기'][i], state: 'running', startedAt: Date.now() - (60 + i) * 1000, now: { k: 'tool', tool: ['Read', 'Bash', 'Grep'][i], input: [{ file_path: 'src/auth.js' }, { command: 'npm test' }, { pattern: 'coupon' }][i] } })) });

const P = (n) => '[data-talk][data-name="' + n + '"]';
const SEE = (sel) => {
  const e = document.querySelector(sel), q = (s) => e.querySelector(s), B = (x) => { if (!x) return null; const b = x.getBoundingClientRect(); return { t: Math.round(b.top), b: Math.round(b.bottom), l: Math.round(b.left), r: Math.round(b.right) }; }, c = q('[data-role=read-crew]');
  const rows = [...e.querySelectorAll('[data-role=read-crew-row]')].filter((r) => r.offsetParent), dot = (r) => { const d = getComputedStyle(r.querySelector('.rv-dot'), '::before'); return d.backgroundColor === 'rgba(0, 0, 0, 0)' ? 'ring ' + d.borderTopColor : d.backgroundColor; };
  const vis = (x) => (x && x.offsetParent ? x : null), a = q('[data-role=read-subs] .rv-dot'), b = rows[0] && rows[0].querySelector('.rv-dot');
  return { on: !!c, head: c && [...c.querySelectorAll('.hd .ti, .hd .n, .hd em')].filter((y) => y.offsetParent).map((y) => y.textContent).join(' '), open: !!c && c.dataset.open === '1', more: (vis(q('[data-action=read-crew-more]')) || {}).textContent || null,
    rows: rows.map((r) => ({ name: r.querySelector('b').textContent, role: (vis(r.querySelector('small')) || {}).textContent, k: r.dataset.state, text: r.querySelector('.w').textContent, time: (r.querySelector('.t') || {}).textContent, dot: dot(r), logo: !!r.querySelector('.lg'), h: r.offsetHeight, over: r.scrollWidth - r.clientWidth })),
    box: B(c), subs: B(q('[data-role=read-subs]')), bar: B(q('[data-role=read-status]')), log: B(q('[data-role=read-log]')), edge: a && b ? B(a).l - B(b).l : null, wide: c ? c.scrollWidth - c.clientWidth : 0, w: e.offsetWidth,
    font: c && rows[0] && q('[data-role=read-sub]') ? [getComputedStyle(rows[0]).fontSize, getComputedStyle(q('[data-role=read-sub]')).fontSize] : null, plain: c ? getComputedStyle(c).backgroundColor === 'rgba(0, 0, 0, 0)' && getComputedStyle(c).borderTopWidth === '0px' : null };
};
async function openWin(size) {
  const { app, page } = await launch({ log, env: { ...ENV }, args: ['--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'] });
  const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  const fit = ([w, h]) => app.evaluate(({ BrowserWindow, screen }, [x, y]) => { const b = BrowserWindow.getAllWindows()[0]; b.setContentSize(x, y); b.setPosition(Math.min(...screen.getAllDisplays().map((d) => d.bounds.x)) - x - 200, 40); }, [w, h]);
  await fit(size); await sleep(1500); return { app, page, errs, fit };
}
async function setup() {
  log(atrium('backend', 'start').trim().slice(0, 200)); await sleep(1500);
  for (const d of DIRS) call('workspace.open', { path: d, select: d === DIRS[0] }); call('settings.set', { key: 'language', value: 'ko' });
  const have = idsOf(); for (const [i, n] of [...HEADS, ...KIDS].entries()) if (!have[n]) call('session.spawn', { cwd: i < 4 ? DIRS[i] : DIRS[(i - 4) % 2], kind: 'shell', name: n });
  await sleep(3000); const ids = idsOf(); for (const n of HEADS) call('session.channel', { session: ids[n], on: true }); check('시험 세션이 떴다', [...HEADS, ...KIDS].every((n) => ids[n]));
}
async function start(size) {
  const ids = idsOf(), w = await openWin(size), { page } = w;
  await page.evaluate(() => { sessionStorage.removeItem('mt.talksOpen'); localStorage.removeItem('mt.talkDrafts'); localStorage.removeItem('mt.talkFace'); location.reload(); }); await sleep(3000);
  const talk = Object.fromEntries([...HEADS, ...KIDS].map((n) => [ids[n], Array.from({ length: 12 }, (_, k) => MSG(k, k % 2 ? 'assistant' : 'user', k % 2 ? '앞의 답 ' + k + '. ' + '줄이 이어집니다. '.repeat(16) : '@' + n + '에게 시킨 일 ' + k))]));
  const patch = Object.fromEntries([...HEADS, ...KIDS].map((n) => [ids[n], { ...idle, lastPrompt: '쿠폰 칸을 고쳐라', branch: KIDS.includes(n) ? { child: true, parentSessionId: ids['shop-head'], role: 'worker' } : { child: false } }]));
  await page.evaluate(FAKE, { patch, talk }); await sleep(500);
  const set = (n, x) => page.evaluate(([id, v]) => window.__set(id, v), [ids[n], x]);
  return { ...w, ids, set, see: (n = 'shop-head') => page.evaluate(SEE, P(n)), shot: (f, n = null) => (n ? page.locator(P(n)) : page).screenshot({ path: path.join(OUT, f + '.png') }).catch((e) => log('그림 ' + f + ' ' + e.message.slice(0, 100))) };
}

async function rows() {
  const { app, page, errs, fit, ids, set, see, shot } = await start([1920, 1080]); call('settings.set', { key: 'cardFace', value: 'read' });
  try {
    await page.click('[data-action=talks-open]'); await sleep(2500); await set('shop-head', work(6));
    let x = await see(); check('일하는 하위가 없으면 줄도 자리도 없다', !x.on && x.log.b === x.bar.t, x);
    await set('coupon-form', { ...work(3), lastPrompt: '쿠폰 입력 칸이 두 번 나오는 것을 고쳐라. 고친 뒤 결제 화면과 장바구니를 모두 확인하고 바뀐 파일 이름만 보고한다' }); await sleep(400); x = await see(); await shot('row-1', 'shop-head');
    check('하나: 머리줄 없이 그 줄. 로고, @이름, 역할, 하는 일, 시간', x.on && !x.head && x.rows.length === 1 && x.rows[0].name === '@coupon-form' && x.rows[0].role === '워커' && /^쿠폰 입력 칸/.test(x.rows[0].text) && /3분/.test(x.rows[0].time) && x.rows[0].logo && x.rows[0].h < 34 && x.box.b === x.bar.t && x.plain && x.wide <= 0, x);
    await page.evaluate(([id, v]) => { window.__subs[id] = v; }, [ids['shop-head'], SUBS(2)]); await sleep(2600); x = await see(); check('서브에이전트가 위, 하위가 아래. 왼쪽 끝과 글자 크기가 같다', x.subs && x.subs.b <= x.box.t + 1 && x.box.t - x.subs.b <= 1 && x.box.b === x.bar.t && Math.abs(x.edge) <= 1 && x.font[0] === x.font[1], x); await shot('with-subs-1', 'shop-head');
    await set('order-table', { ...work(8), lastPrompt: '주문 표의 정렬을 고쳐라' }); await set('bundle-mod', { ...idle, branch: { child: true, parentSessionId: ids['shop-head'], role: 'moderator' } }); for (const n of ['mod-a', 'mod-b']) await set(n, { ...work(2), branch: { child: true, parentSessionId: ids['bundle-mod'], role: 'worker' } }); await sleep(500); x = await see();
    check('셋: 머리줄과 세 줄. 쉬는 모더레이터는 한 줄이고 그 워커는 수로만', x.head === '하위 세션 3개 작업 중' && x.rows.length === 3 && !x.more && x.rows[2].name === '@bundle-mod' && x.rows[2].k === 'crew' && x.rows[2].text === '워커 2 작업 중' && /^ring/.test(x.rows[2].dot) && !x.rows.some((r) => /mod-a/.test(r.name)), x); await shot('with-subs-3', 'shop-head'); await shot('talks-full');
    await set('mail-title', { state: 'waiting', waitingSince: Date.now() - 2 * MIN, turn: { startedAt: NOW - 9 * MIN, endedAt: null }, ask: { kind: 'permission', tool: 'Bash', summary: 'Bash: npm run deploy' } }); await set('search-fix', { state: 'error', error: { message: 'API 오류 529' } }); await sleep(500); x = await see();
    check('다섯: 기다림(노랑)·오류(빨강)가 먼저 세 줄과 외 2개, 머리에 수', x.head === '하위 세션 3개 작업 중 · 답 대기 1 · 오류 1' && x.rows.map((r) => r.name).join() === '@mail-title,@search-fix,@coupon-form' && x.rows[0].dot === 'rgb(255, 224, 61)' && x.rows[1].dot === 'rgb(224, 96, 122)' && /npm run deploy/.test(x.rows[0].text) && /529/.test(x.rows[1].text) && x.more === '외 2개', x); await shot('with-subs-5', 'shop-head');
    await page.click(P('shop-head') + ' [data-action=read-crew-more]'); await sleep(300); x = await see(); check('외 n개를 누르면 그 자리에서 모두', x.open && x.rows.length === 5 && !x.more && x.log.b - x.log.t > 200, x); await shot('open-5', 'shop-head'); await page.click(P('shop-head') + ' [data-action=read-subs]'); await sleep(300); x = await see(); check('둘 다 펼쳐도 대화가 남는다', x.log.b - x.log.t > 200, x.log); await page.click(P('shop-head') + ' [data-action=read-subs]'); await page.click(P('shop-head') + ' [data-action=read-crew]'); await sleep(300); check('머리줄을 누르면 접힌다', !(await see()).open);
    await set('mail-title', { askRoute: { parent: ids['shop-head'], escalated: false } }); await sleep(300); x = await see(); check('부모가 처리 중인 질문도 기다림으로 보인다', x.rows[0].name === '@mail-title' && x.rows[0].k === 'wait', x.rows[0]);
    await page.evaluate((id) => { window.__subs[id] = null; }, ids['shop-head']); await sleep(2600); x = await see(); check('서브에이전트가 끝나면 하위 줄만', x.on && !x.subs && x.box.b === x.bar.t, x); await shot('only-5', 'shop-head'); check('다른 칸에는 줄이 없다', !(await see('pay-head')).on);
    // 좁은 칸, 낮은 칸
    await fit([1180, 900]); await sleep(1500); x = await see(); check('좁은 칸은 머리줄만', x.w < 316 && x.on && !x.rows.length && x.wide <= 0 && x.box.b - x.box.t < 40, x); await shot('narrow', 'shop-head'); await page.click(P('shop-head') + ' [data-action=read-crew]'); await sleep(300); x = await see(); check('좁은 칸도 누르면 열린다. 넘치지 않는다', x.rows.length === 5 && x.wide <= 0 && x.rows.every((r) => r.over <= 0), x); await shot('narrow-open', 'shop-head'); await page.click(P('shop-head') + ' [data-action=read-crew]');
    await fit([1920, 460]); await sleep(1500); x = await see(); check('낮은 칸은 머리줄만', !x.rows.length && x.box.b - x.box.t < 40, x); await shot('low', 'shop-head'); await fit([1920, 1080]); await sleep(1500);
    // 터미널로 보는 칸에는 없다
    await page.locator(P('shop-head') + ' [data-action=talk-menu]').click(); await page.click('[data-role=talk-menu] [data-action=talk-face]'); await sleep(1500); check('터미널로 보는 칸에는 없다', !(await see()).on); await page.locator(P('shop-head') + ' [data-action=talk-menu]').click(); await page.click('[data-role=talk-menu] [data-action=talk-face]'); await sleep(1500);
    // 누르면 캔버스의 그 카드. 접힌 워크스페이스의 세션도
    const land = async (n, by) => {
      await page.evaluate(() => { window.__vp = []; const st = window.__mt.getState(); if (!st.talksOpen) document.querySelector('[data-action=talks-open]').click(); }); await sleep(1500); const sel = P('shop-head') + ' [data-role=read-crew-row][data-name="' + n + '"]';
      await page.evaluate(() => { window.__vp = []; const f = () => { const e = document.querySelector('.react-flow__viewport'); if (e && !window.__mt.getState().talksOpen) window.__vp.push(e.style.transform); if (window.__vp.length < 40) requestAnimationFrame(f); }; requestAnimationFrame(f); });
      if (by === 'key') { await page.focus(sel); await page.keyboard.press('Enter'); } else await page.click(sel);
      await sleep(1500);
      return page.evaluate((id) => { const st = window.__mt.getState(), e = document.querySelector('.react-flow__node[data-id="' + id + '"]'), b = e && e.getBoundingClientRect(); return { talks: st.talksOpen, focus: st.focusId === id, views: new Set(window.__vp).size, box: b && [Math.round(b.left), Math.round(b.top), Math.round(b.right), Math.round(b.bottom)], inView: !!b && b.left >= -2 && b.top >= -2 && b.right <= innerWidth + 2 && b.bottom <= innerHeight + 2 && b.width > 350, crew: document.querySelectorAll('.mt-canvas [data-role=read-crew]').length }; }, ids[n]);
    };
    let g = await land('mail-title'); await shot('canvas'); check('누르면 캔버스의 그 카드가 처음부터 화면에 있고 골라져 있다', !g.talks && g.focus && g.inView && g.views === 1, g); check('캔버스의 읽기 카드에는 하위 줄이 없다', g.crew === 0);
    g = await land('search-fix', 'key'); check('키보드(Enter)로도', !g.talks && g.focus && g.inView && g.views === 1, g);
    await page.evaluate(() => { for (const e of document.querySelectorAll('[data-sb=ws]:not(.folded) .mt-sb2-fold.btn')) e.click(); }); await sleep(500); const folded = await page.evaluate(() => document.querySelectorAll('[data-sb=ws].folded').length); g = await land('coupon-form'); check('사이드바에서 접힌 워크스페이스의 세션도', folded > 0 && !g.talks && g.focus && g.inView && g.views === 1, { folded, ...g });
    check('페이지 오류 없음', !errs.length, errs);
  } finally { await closeApp(app); }
}
async function stop() {
  const ids = idsOf(); for (const n of [...HEADS, ...KIDS]) { try { if (ids[n]) atrium('kill', n, '--yes'); } catch (e) { log('kill ' + n + ' ' + e.message.slice(0, 120)); } }
  for (const a of [['terminal', 'stop', '--yes'], ['backend', 'stop']]) { try { log(atrium(...a).trim().slice(0, 200)); } catch (e) { log(a.join(' ') + ' ' + e.message.slice(0, 200)); } }
}

try { await { setup, rows, stop }[WHAT](); } catch (e) { check('실행', false, e.stack || e.message); }
const fail = results.filter((x) => !x.ok);
fs.writeFileSync(path.join(OUT, WHAT + '-results.json'), JSON.stringify(results, null, 1));
log((fail.length ? 'FAIL ' : 'OK ') + (results.length - fail.length) + '/' + results.length);
process.exit(fail.length ? 1 : 0);
