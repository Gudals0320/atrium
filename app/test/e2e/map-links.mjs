// 세션 맵 연결 표지 창 시험(사람 결정 2026-12-12): 늘 그리는 선은 같은 워크스페이스 안 하위 나무 선뿐, 동료·역할·요청·다른 워크스페이스·독립 연결은 카드 표지(↔)이고
// 카드를 고르거나(@태그) 마우스를 올리면 그 선을 그리고 상대 카드를 빛낸다. 표지를 누르면 상대 카드로(여럿이면 목록). 휴대폰 맵 탭은 표지 누르기 = 고르기.
// 판: 따로 띄운 개발용 판(atrium-dev-maplinks, 48117, backend/.dev)만. 창 원격 디버깅 9597, 휴대폰 흉내 프록시 48217. 새로 만든 폴더만 워크스페이스로 연다.
// 실행(워크트리 뿌리): node app/test/e2e/map-links.mjs <setup|pc|phone|stop> [round]   결과는 experiments/map-links/<round>/(저장소 밖)
//   MAPLINKS_DIST=<dist 폴더>면 app/dist 대신 그 빌드로(고치기 전 그림: 잠시 바꿔 끼우고 끝나면 되돌린다). round가 before면 검사 없이 그림만
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const WHAT = process.argv[2] || 'pc';
const ROUND = process.argv[3] || 'after';
const AFTER = ROUND !== 'before';
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev');
const OUT = path.join(REPO, 'experiments', 'map-links', ROUND);
const BOARD = 'atrium-dev-maplinks', PORT = '48117', DEBUG = '9597', SIM = 48217;
const FOLDERS = ['a', 'b', 'c'].map((x) => 'C:\\Workspace\\mtask-maplinks-' + x);
const CONVOS = 'C:\\Workspace\\mtask-maplinks-projects';
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_|MT_HERDR)/.test(k)) delete process.env[k];
for (const k of Object.keys(process.env)) if (/^(CLAUDECODE|CLAUDE_CODE_|CLAUDE_EFFORT|CLAUDE_PID|CLAUDE_AGENT_SDK|ELECTRON_RUN_AS_NODE)/.test(k)) delete process.env[k];
process.env.MT_E2E_OUT = path.relative(path.join(REPO, 'experiments'), OUT);
const L59 = await import('./p59-lib.mjs');
const ENV = {
  ATRIUM_TERMINAL_SESSION: BOARD, ATRIUM_HERDR_SESSION: BOARD, ATRIUM_PORT: PORT,
  ATRIUM_DATA_DIR: path.join(DEV, 'data'), ATRIUM_APP_USERDATA: path.join(DEV, 'app'),
  ATRIUM_CLAUDE_PROJECTS: CONVOS, ATRIUM_CLAUDE_DESKTOP: 'none', ATRIUM_TEST_PREFIX: 'maplinks-none-',
  ATRIUM_TAILSCALE: path.join(REPO, 'app', 'test', 'e2e', 'p49-fake-tailscale.mjs'), P49_FAKE_TS_PORT: PORT,
  ATRIUM_WEB_HOSTS: L59.NAME + ':' + SIM + ',localhost:' + SIM,
};
Object.assign(process.env, ENV);
fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(CONVOS, { recursive: true });
const { logger, sleep, launch, closeApp } = await import('./harness.mjs');
const { assertTestBoard } = await import('./p9-guard.mjs');
assertTestBoard(ENV, { root: DEV });
const log = logger('map-links-' + WHAT + '-' + ROUND);
const atrium = (...a) => execFileSync(process.execPath, [path.join(REPO, 'backend', 'bin', 'atrium.mjs'), '--dev', ...a], { encoding: 'utf8', env: process.env, timeout: 180000 });
const call = (m, p = {}) => JSON.parse(atrium('--json', 'call', m, JSON.stringify(p)));
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); log((ok ? 'PASS' : 'FAIL') + ' ' + name + (detail ? ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 1600)) : '')); };
const AWAKE = ['--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'];
const shot = (pg, name, opts = {}) => pg.screenshot({ path: path.join(OUT, name + '.png'), ...opts }).then(() => log('그림 ' + name + '.png')).catch((e) => log('스크린숏 실패 ' + name + ' ' + e.message.slice(0, 80)));
async function awayWin(app) { return app.evaluate(({ BrowserWindow, screen }) => { const w = BrowserWindow.getAllWindows()[0]; if (!w) return null; const ds = screen.getAllDisplays(); const left = Math.min(...ds.map((d) => d.bounds.x)); const b = w.getBounds(); w.setPosition(left - b.width - 200, 40); return w.getBounds(); }).catch((e) => ({ err: e.message })); }
const APPDIST = path.join(REPO, 'app', 'dist'), KEEP = path.join(DEV, 'maplinks-dist-keep');
function useDist(dir) { if (!dir) return () => {}; if (fs.existsSync(KEEP)) throw new Error(KEEP + '가 남아 있다(앞 실행이 되돌리지 못함)'); fs.renameSync(APPDIST, KEEP); fs.cpSync(dir, APPDIST, { recursive: true }); log('dist 바꿔 끼움 ' + dir); return () => { fs.rmSync(APPDIST, { recursive: true, force: true }); fs.renameSync(KEEP, APPDIST); log('dist 되돌림'); }; }

// ---- PC 판 모양(지어낸 이름): [이름, 워크스페이스, 상태, 일 부모, { peers, lp(계보 부모, 독립) }] ----
const K = (w) => 'c:/work/' + w + '/.git';
const SHAPE = {
  folders: [{ id: 'g1', name: 'Hub', members: [K('core'), K('api')] }, { id: 'g2', name: 'Library', members: [K('library')] }],
  workspaces: ['core', 'api', 'library', 'notes'].map((w) => ({ key: K(w), root: 'c:/work/' + w })),
  sessions: [
    ['hub-head', K('core'), 'working'], ['hub-task', K('core'), 'working', 'hub-head'], ['hub-w2', K('core'), 'sleeping', 'hub-head'],
    ['hub-kakao', K('core'), 'ready', null, { peers: ['hub-head'] }], ['hub-desk', K('core'), 'sleeping', null, { peers: ['hub-kakao', 'hub-head'] }],
    ['hub-review', K('core'), 'done'], ['hub-ask', K('core'), 'ready'], ['hub-old', K('core'), 'sleeping', null, { lp: 'hub-head' }],
    ['api-1', K('api'), 'ready'], ['api-w', K('api'), 'sleeping', 'api-1'], ['api-x', K('api'), 'working', 'hub-head'],
    ['lib-head', K('library'), 'ready'], ['lib-temp', K('library'), 'sleeping', 'lib-head'], ['lib-scan', K('library'), 'sleeping', null, { peers: ['hub-desk'] }],
    ['hal', K('notes'), 'needs', null, { peers: ['api-1', 'lib-head'] }], ['hal-ux', K('notes'), 'sleeping', null, { peers: ['hub-task'] }],
  ],
  extra: [{ from: 'hub-head', to: 'hub-review', kind: 'role', label: 'reviewer' }, { from: 'hub-task', to: 'hub-ask', kind: 'prompt', label: 'check the parser diff' }],
};
const HOOK = ([shape]) => {
  const api = window.__mt.api, st = window.__mt.getState();
  if (!api.__mlorig) { api.__mlorig = api.call.bind(api); window.__mlst = { workspaces: st.workspaces, groups: st.groups }; }
  const now = Date.now();
  st.workspaces = [...shape.workspaces.map((w, i) => ({ key: w.key, name: w.root.split('/').pop(), kind: 'repo', root: w.root, createdAt: 1e12 + i, counts: {}, worktrees: [] })), ...(window.__mlst.workspaces || [])];
  st.groups = shape.folders.map((f) => ({ id: f.id, name: f.name, members: [...f.members] }));
  const SC = { needs: ['waiting', 'needs_you'], working: ['working', 'working'], done: ['ready', 'done'], ready: ['ready', 'idle'], sleeping: ['sleeping', 'idle'] };
  const peers = new Map(shape.sessions.map((s) => [s[0], new Set((s[4] && s[4].peers) || [])]));
  for (const [n, ps] of [...peers]) for (const p of ps) peers.get(p).add(n);
  const nodes = shape.sessions.map(([name, ws, stt, parent, o = {}], i) => {
    const [state, category] = SC[stt];
    return { id: 's:' + name, kind: 'session', sessionId: 'fk-' + name, name, agentKind: 'claude', state, category, workspaceKey: ws, parentId: parent ? 's:' + parent : null, lineageParent: o.lp ? 's:' + o.lp : parent ? 's:' + parent : null, peers: [...peers.get(name)].map((p) => 's:' + p), role: null, order: null,
      createdAt: 1e12 + i, loops: 0, model: 'claude-opus-5-5', effort: 'high', activeAt: now - 60e3 * (i + 1), turnAt: state === 'working' ? now - 60e3 : null, closedKids: 0, assignAt: null, parentClosed: false, gitBranch: null,
      ask: stt === 'needs' ? 'Which branch should land first?' : null, error: null, lastPrompt: ['Merge the workers and run the release check', 'Draft the slide notes', 'Collect the source tables', 'Review the parser diff'][i % 4] };
  });
  const edges = [...shape.sessions.filter((s) => s[3]).map((s) => ({ from: 's:' + s[3], to: 's:' + s[0], kind: 'spawn', count: 1, lastAt: now - 6e5 })), ...shape.extra.map((e) => ({ from: 's:' + e.from, to: 's:' + e.to, kind: e.kind, label: e.label, count: 2, lastAt: now - 3e5 }))];
  api.call = async (m, p) => (m === 'mission.graph' ? { nodes: [{ id: 'human', kind: 'human', name: 'you' }, ...nodes], edges, counts: { all: nodes.length }, at: now } : api.__mlorig(m, p));
};

async function boot(app, page, w = 1680, h = 1000) {
  await awayWin(app);
  await app.evaluate(({ BrowserWindow }, [w, h]) => { BrowserWindow.getAllWindows()[0].setContentSize(w, h); }, [w, h]); await sleep(800);
  await page.waitForFunction(() => window.__mt && window.__mt.getState().boardLoaded, null, { timeout: 60000 }); await sleep(1200);
  await page.evaluate(() => { localStorage.removeItem('atrium.sessionMap.plan'); localStorage.removeItem('atrium.sessionMap.aspect'); localStorage.setItem('atrium.sessionMap.summary', '0'); });
  await page.reload(); await page.waitForFunction(() => window.__mt && window.__mt.getState().boardLoaded, null, { timeout: 60000 }); await sleep(1500);
  if (await page.$('[data-role=sidebar]')) { await page.click('[data-role=top-left] [data-action=sidebar]').catch(() => {}); await sleep(600); }
}
// 지금 맵의 선·표지 읽기
const READ = () => {
  const root = document.querySelector('[data-role="mission"]'), L0 = window.__mtTa.lay(), L = { ...L0, links: L0.links || new Map() }; // 고치기 전 빌드에는 links가 없다
  const paths = [...root.querySelectorAll('[data-role=ta-edge]')].map((p) => ({ from: p.dataset.from, to: p.dataset.to, hidden: p.dataset.hidden === '1' }));
  const badges = [...root.querySelectorAll('[data-role=map-link]')].map((b) => ({ id: b.dataset.id, text: b.innerText.replace(/\s+/g, ' ').trim(), n: Number(b.querySelector('[data-role=map-link-badge]').dataset.n), visible: b.getBoundingClientRect().width > 0 }));
  const hot = [...root.querySelectorAll('.mt-ta-slot.link-hot')].map((x) => x.dataset.id);
  const list = [...root.querySelectorAll('[data-role=map-link-item]')].map((x) => x.dataset.id);
  const sameWsSub = paths.filter((p) => !p.hidden).every((p) => { const e = L.edges.find((x) => x.from === p.from && x.to === p.to && !x.hidden); const a = L.tree.byId.get(p.from), b = L.tree.byId.get(p.to); return !!e && e.tree && e.rel === 'spawn' && a.workspaceKey === b.workspaceKey && b.parentId === a.id; });
  const linksOf = (id) => [...new Set((L.links.get(id) || []).map((x) => x.edge))].length;
  const partnersOf = (id) => [...new Set((L.links.get(id) || []).map((x) => x.id))].sort();
  return { nPaths: paths.length, nHidden: paths.filter((p) => p.hidden).length, hiddenFor: paths.filter((p) => p.hidden).map((p) => p.from + '>' + p.to), sameWsSub, badges, hot: hot.sort(), list, linkCards: [...L.links.keys()].sort(), linksOf: Object.fromEntries([...L.links.keys()].map((id) => [id, linksOf(id)])), partners: Object.fromEntries([...L.links.keys()].map((id) => [id, partnersOf(id)])), tags: window.__mtTa.tags(), open: !!document.querySelector('[data-role="mission"]'), tile: root.querySelectorAll('[data-role=map-link-tile]').length };
};
const center = (page, id, sel = '.mt-ta-card') => page.$eval('[data-role="mission"] .mt-ta-slot[data-id="' + id + '"] ' + sel, (e) => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
const away = async (page) => { await page.mouse.move(6, 300); await sleep(350); };
// 좌표로 누른다(Playwright click은 요소를 보이게 하려고 맵 칸을 스크롤한다). 먼저 그 카드를 가운데로
const clickIn = async (page, sel, cardId, dbl = false) => { if (cardId) { await page.evaluate((id) => window.__mtTa.flyTo(id), cardId); await sleep(800); } const c = await page.$eval(sel, (e) => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }); if (dbl) await page.mouse.dblclick(c.x, c.y); else await page.mouse.click(c.x, c.y); };
const cardCenterOff = (page, id) => page.evaluate((id) => { const el = document.querySelector('[data-role="mission"] .mt-ta-slot[data-id="' + id + '"]'), vp = document.querySelector('[data-role=ta-viewport]'); const r = el.getBoundingClientRect(), v = vp.getBoundingClientRect(); const L = window.__mtTa.lay(), b = L.cards.get(id), w = window.__mtTa.view(); const wr = document.querySelector('[data-role=ta-world]').getBoundingClientRect(); return { slotTop: el.style.top, rTop: Math.round(r.top), rH: Math.round(r.height), worldTop: Math.round(wr.top), worldCls: document.querySelector('[data-role=ta-world]').className, dx: Math.round(r.left + r.width / 2 - (v.left + v.width / 2)), dy: Math.round(r.top + r.height / 2 - (v.top + (v.height + 52 - 112) / 2)), blink: el.classList.contains('blink'), view: w, card: { x: b.x, y: b.y, w: b.w, h: b.h }, vp: { top: v.top, h: v.height, w: v.width }, world: document.querySelector('[data-role=ta-world]').style.transform }; }, id);

async function setup() {
  for (const f of FOLDERS) fs.mkdirSync(f, { recursive: true });
  log(atrium('backend', 'start').trim().slice(0, 300));
  await sleep(1500);
  for (const f of FOLDERS) call('workspace.open', { path: f, select: false });
  call('settings.set', { key: 'language', value: 'ko' });
  const have = new Set(call('session.list').map((s) => s.name));
  const want = [['ml-head', 0], ['ml-task', 0], ['ml-peer', 0], ['ml-api', 1], ['ml-hal', 2], ['ml-ask', 2]];
  for (const [n, i] of want) if (!have.has(n)) log(atrium('--json', 'spawn', FOLDERS[i], '--kind', 'shell', '--name', n).slice(0, 160));
  await sleep(2500);
  const l = call('session.list');
  check('셸 여섯이 떴다', want.every(([n]) => l.some((s) => s.name === n)), l.map((s) => s.name));
}

async function pc() {
  call('settings.set', { key: 'missionStyle', value: 'territories' });
  call('settings.set', { key: 'language', value: 'ko' });
  const undo = useDist(process.env.MAPLINKS_DIST);
  const { app, page } = await launch({ log, env: { ...ENV }, args: ['--remote-debugging-port=' + DEBUG, ...AWAKE] });
  const errs = []; page.on('pageerror', (e) => { errs.push(e.message); log('[pageerror] ' + e.message); });
  try {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await boot(app, page);
    await page.evaluate(HOOK, [SHAPE]);
    await page.click('[data-role=sessions-pill]'); await sleep(1500);
    await page.waitForSelector('[data-role="mission"] .mt-ta-card', { timeout: 20000 }); await sleep(2000);
    await away(page);
    await page.evaluate(() => window.__mtTa.fit()); await sleep(900);
    await shot(page, '01-fit');
    const hub = async (k = 0.85) => { for (let i = 0; i < 2; i++) { await page.evaluate(([k]) => { const L = window.__mtTa.lay(), b = L.bands.find((x) => x.id === 'g1'); window.__mtTa.set({ k, x: window.__mtTa.rail + 16 - (b.x || 0) * k, y: window.__mtTa.top + 8 - b.y * k }); }, [k]); await sleep(700); } };
    await hub(0.62);
    await shot(page, '02-hub');
    const r0 = await page.evaluate(READ);
    log('기본 ' + JSON.stringify({ nPaths: r0.nPaths, nHidden: r0.nHidden, badges: r0.badges.length }));
    if (!AFTER) { fs.writeFileSync(path.join(OUT, 'read.json'), JSON.stringify(r0, null, 1)); return; }
    check('기본: 숨은 선을 그리지 않는다', r0.nHidden === 0, r0.hiddenFor);
    check('기본: 그린 선은 모두 같은 워크스페이스 하위(일 부모) 선', r0.sameWsSub && r0.nPaths > 0, r0.nPaths);
    check('표지: 숨은 연결이 있는 카드마다 표지 하나', r0.badges.map((b) => b.id).sort().join() === r0.linkCards.join() && r0.badges.every((b) => b.visible), { badges: r0.badges.map((b) => b.id), want: r0.linkCards });
    const bOf = (id) => r0.badges.find((b) => b.id === id) || {};
    check('표지 글: 하나면 @상대 · 다른 워크스페이스 이름, 여럿이면 수', /@hub-task/.test(bOf('s:hal-ux').text) && /core/.test(bOf('s:hal-ux').text) && bOf('s:hub-head').n >= 5 && /^\D*\d+$/.test(bOf('s:hub-head').text), [bOf('s:hal-ux'), bOf('s:hub-head')]);
    // 올리기: 그 카드의 숨은 선과 상대 카드 빛
    let c = await center(page, 's:hub-head'); await page.mouse.move(c.x, c.y); await sleep(350);
    let r = await page.evaluate(READ);
    check('올리기: hub-head의 숨은 선만 그리고 상대 카드를 빛낸다', r.nHidden === r0.linksOf['s:hub-head'] && r.hiddenFor.every((x) => x.split('>').includes('s:hub-head')) && r.hot.join() === r0.partners['s:hub-head'].join(), { hidden: r.hiddenFor, hot: r.hot, want: r0.partners['s:hub-head'] });
    await shot(page, '03-hover-head');
    await sleep(500);
    const peek = await page.evaluate(() => [...document.querySelectorAll('[data-role=ln-peek-links] .it')].map((x) => x.innerText.replace(/\s+/g, ' ').trim()));
    check('미리 보기에 연결 목록', peek.length === r0.partners['s:hub-head'].length, peek);
    await shot(page, '03b-hover-peek');
    await away(page);
    r = await page.evaluate(READ);
    check('손을 떼면 숨은 선과 빛이 사라진다', r.nHidden === 0 && r.hot.length === 0, r.hiddenFor);
    // 고르기(@태그): 카드를 누르면 그 카드의 숨은 선, 다시 누르면 사라진다
    c = await center(page, 's:hub-desk'); await page.mouse.click(c.x, c.y); await sleep(400); await away(page);
    r = await page.evaluate(READ);
    check('고르기(@태그): hub-desk의 숨은 선과 상대 빛(마우스를 뗀 뒤에도)', r.tags.map((x) => x.toLowerCase()).includes('hub-desk') && r.nHidden === r0.linksOf['s:hub-desk'] && r.hot.join() === r0.partners['s:hub-desk'].join(), { tags: r.tags, hidden: r.hiddenFor, hot: r.hot });
    await shot(page, '04-selected-desk');
    c = await center(page, 's:hub-desk'); await page.mouse.click(c.x, c.y); await sleep(400); await away(page);
    r = await page.evaluate(READ);
    check('고르기를 풀면 숨은 선이 사라진다', !r.tags.map((x) => x.toLowerCase()).includes('hub-desk') && r.nHidden === 0, { tags: r.tags, hidden: r.hiddenFor });
    // 표지 하나: 누르면 상대 카드로(가운데 + 반짝임), 태그·맵은 그대로
    const tags0 = (await page.evaluate(READ)).tags.join();
    await clickIn(page, '[data-role=map-link][data-id="s:hal-ux"] [data-role=map-link-badge]', 's:hal-ux'); await sleep(800);
    let off = await cardCenterOff(page, 's:hub-task');
    r = await page.evaluate(READ);
    check('표지(하나) 누르기: hub-task 카드로 옮겨 가 가운데에서 반짝인다', Math.abs(off.dx) < 30 && Math.abs(off.dy) < 30 && off.blink, off);
    check('표지 누르기는 태그를 바꾸지 않고 맵을 닫지 않는다', r.open && r.tags.join() === tags0, r.tags);
    await shot(page, '05-jump-one');
    // 표지 여럿: 목록 → 줄 누르기로 이동
    await away(page);
    await clickIn(page, '[data-role=map-link][data-id="s:hub-head"] [data-role=map-link-badge]', 's:hub-head'); await sleep(400);
    r = await page.evaluate(READ);
    check('표지(여럿) 누르기: 목록이 펼쳐진다(상대 전부)', [...new Set(r.list)].sort().join() === r0.partners['s:hub-head'].join(), r.list);
    await shot(page, '06-list-head');
    await clickIn(page, '[data-role=map-link-item][data-id="s:api-x"]'); await sleep(800);
    off = await cardCenterOff(page, 's:api-x');
    r = await page.evaluate(READ);
    check('목록 줄 누르기: 그 카드로 옮겨 가고 목록은 닫힌다', Math.abs(off.dx) < 30 && Math.abs(off.dy) < 30 && r.list.length === 0 && r.open, { off, list: r.list });
    // Esc: 목록 먼저 닫고 맵은 남는다. 더블클릭은 판으로 가지 않는다
    await away(page);
    await clickIn(page, '[data-role=map-link][data-id="s:hub-head"] [data-role=map-link-badge]', 's:hub-head'); await sleep(300);
    await page.keyboard.press('Escape'); await sleep(300);
    r = await page.evaluate(READ);
    check('Esc는 목록만 닫는다(맵은 그대로)', r.list.length === 0 && r.open, r.list);
    await clickIn(page, '[data-role=map-link][data-id="s:lib-scan"] [data-role=map-link-badge]', 's:lib-scan', true); await sleep(900);
    r = await page.evaluate(READ);
    check('표지 더블클릭은 판으로 가지 않는다(맵 열림, 태그 그대로)', r.open && r.tags.join() === tags0, r.tags);
    // 멀리: 표지 알약은 숨고 타일 줄에 ↔ n
    await hub(0.3); await away(page);
    r = await page.evaluate(READ);
    check('멀리 단계: 타일 줄의 ↔ n, 숨은 선 없음', r.tile >= 1 && r.nHidden === 0, { tile: r.tile, badges: r.badges.filter((b) => b.visible).length });
    await shot(page, '07-far');
    await clickIn(page, '[data-role="mission"] .mt-ta-slot[data-id="s:hub-head"] [data-role=map-link-tile]'); await sleep(400);
    r = await page.evaluate(READ);
    check('멀리 단계: 타일 줄 ↔ n을 누르면 목록(태그는 그대로)', r.list.length === r0.partners['s:hub-head'].length && r.tags.join() === tags0, { list: r.list, tags: r.tags });
    await shot(page, '07b-far-list');
    await page.keyboard.press('Escape'); await sleep(300);
    // 범례
    await page.click('[data-action=ln-sum-show]'); await sleep(700);
    const lg = await page.evaluate(() => [...document.querySelectorAll('[data-role=mm-legend-item]')].map((x) => ({ k: x.dataset.kind, text: x.innerText.trim() })));
    check('범례: 하위 · 고르면 보임(연결 표지) · 역할·요청·다른 워크스페이스·동료·독립', lg.map((x) => x.k).join() === 'spawn,link,role,prompt,cross,peer,lineage' && /고르면 보임/.test(lg[1].text), lg);
    await hub(0.62); await away(page);
    await shot(page, '08-legend');
    await page.click('[data-action=ln-sum-hide]').catch(() => {}); await sleep(400);
    check('페이지 오류 없음', errs.length === 0, errs);
  } finally { await closeApp(app); undo(); }
}

async function phone() {
  const pw = await import('playwright');
  const toUrl = (p) => 'file:///' + p.replace(/\\/g, '/');
  const { startTsSim } = await import(toUrl(path.join(REPO, 'backend', 'tools', 'ts-sim-proxy.mjs')));
  const sim = startTsSim({ listen: SIM, target: Number(PORT), name: L59.NAME, login: L59.LOGIN, keepOrigin: true }); sim.cfg.ip = L59.LAPTOP_A;
  await sim.ready;
  const pwDir = path.join(process.env.LOCALAPPDATA || '', 'ms-playwright');
  const chromeExe = (() => { try { return fs.readdirSync(pwDir).filter((x) => /^chromium-\d+$/.test(x)).sort().reverse().map((x) => path.join(pwDir, x, 'chrome-win64', 'chrome.exe')).find((f) => fs.existsSync(f)); } catch { return null; } })();
  const SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
  const undo = useDist(process.env.MAPLINKS_DIST);
  const browser = await pw.chromium.launch({ headless: true, ...(chromeExe ? { executablePath: chromeExe } : {}) });
  try {
    call('settings.set', { key: 'language', value: 'ko' });
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, screen: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: SAFARI, locale: 'ko-KR', reducedMotion: 'reduce' });
    const pg = await ctx.newPage();
    const errs = []; pg.on('pageerror', (e) => { errs.push(e.message); log('[phone pageerror] ' + e.message); });
    await pg.goto('http://localhost:' + SIM + '/');
    await pg.waitForSelector('[data-role=pair]', { timeout: 30000 });
    await pg.fill('[data-field=pair-name]', 'iPhone').catch(() => {});
    await pg.fill('[data-field=pair-code]', call('device.code').code);
    await pg.click('[data-action=pair-submit]');
    const ready = () => pg.waitForFunction(() => window.__mt && window.__mt.api && window.__mt.api.conn.phase === 'open' && window.__mtMobile, null, { timeout: 60000 });
    await ready();
    await pg.evaluate(() => { for (const k of ['atrium.phoneMap.view', 'atrium.phoneMap.tab', 'atrium.usage.rep']) localStorage.removeItem(k); });
    await pg.reload(); await ready(); await sleep(1500);
    // phone.map 답에 관계를 덧붙인다(실제 셸 행 그대로): ml-task 하위(ml-head), ml-peer 동료(ml-head), ml-api 동료(ml-task, 다른 워크스페이스), ml-hal 하위(ml-head, 다른 워크스페이스), ml-ask 역할(ml-hal)
    await pg.evaluate(() => {
      const api = window.__mt.api;
      if (api.__mlorig) return;
      api.__mlorig = api.call.bind(api);
      api.call = async (m, p) => {
        if (m !== 'phone.map') return api.__mlorig(m, p);
        const r = await api.__mlorig(m, {});
        const rows = window.__mtMobile.state().rows, nodes = r.nodes || [];
        const at = (name) => nodes.findIndex((x) => { const row = rows.get(x.s); return row && row.name === name; });
        const i = Object.fromEntries(['ml-head', 'ml-task', 'ml-peer', 'ml-api', 'ml-hal', 'ml-ask'].map((n) => [n, at(n)]));
        if (Object.values(i).some((x) => x < 0)) return r;
        nodes[i['ml-task']].p = i['ml-head']; nodes[i['ml-task']].lp = i['ml-head'];
        nodes[i['ml-hal']].p = i['ml-head']; nodes[i['ml-hal']].lp = i['ml-head'];
        const peer = (a, b) => { for (const [x, y] of [[a, b], [b, a]]) { const n = nodes[i[x]]; n.peers = [...new Set([...(n.peers || []), i[y]])]; } };
        peer('ml-peer', 'ml-head'); peer('ml-api', 'ml-task');
        r.edges = [...(r.edges || []), { f: i['ml-head'], t: i['ml-task'], k: 'spawn' }, { f: i['ml-head'], t: i['ml-hal'], k: 'spawn' }, { f: i['ml-hal'], t: i['ml-ask'], k: 'role', label: 'reviewer' }];
        r.key = 'maplinks-' + Date.now(); r.same = false;
        return r;
      };
    });
    await pg.evaluate(() => window.__mtMobile.tab('map'));
    await pg.waitForSelector('[data-role=mp-map] .mt-ta-card', { timeout: 30000 }); await sleep(1800);
    await pg.evaluate(() => window.__mtMap.fit()); await sleep(900);
    const RD = () => { const root = document.querySelector('[data-role=mp-map]'), L = window.__mtMap.lay(); const paths = [...root.querySelectorAll('[data-role=ta-edge]')]; return { nPaths: paths.length, nHidden: paths.filter((p) => p.dataset.hidden === '1').length, hidden: paths.filter((p) => p.dataset.hidden === '1').map((p) => p.dataset.from + '>' + p.dataset.to), badges: [...root.querySelectorAll('[data-role=map-link]')].map((b) => ({ id: b.dataset.id, text: b.innerText.replace(/\s+/g, ' ').trim() })), hot: [...root.querySelectorAll('.mt-ta-slot.link-hot')].map((x) => x.dataset.id).sort(), list: [...root.querySelectorAll('[data-role=map-link-item]')].map((x) => x.dataset.id), links: L && L.links ? Object.fromEntries([...L.links].map(([k, v]) => [k, [...new Set(v.map((x) => x.id))].sort()])) : null, view: document.querySelector('[data-role=phone], [data-role=mp-map]') ? (document.querySelector('[data-role=mp-session]') ? 'session' : 'map') : null, idOf: Object.fromEntries([...L.cards].map(([id, b]) => [b.node.name, id])) }; };
    let r = await pg.evaluate(RD);
    await shot(pg, 'p1-phone-fit');
    log('휴대폰 기본 ' + JSON.stringify({ nPaths: r.nPaths, nHidden: r.nHidden, badges: r.badges }));
    if (!AFTER) return;
    check('휴대폰 기본: 숨은 선 없음, 표지가 보인다', r.nHidden === 0 && r.badges.length >= 4, { hidden: r.hidden, badges: r.badges });
    const id = r.idOf;
    // 표지(하나) 누르기: ml-peer → 그 카드를 고른다(숨은 선·상대 빛) + 상대로 옮겨 간다. 세션은 열지 않는다
    const tapAt = async (sel) => { const c = await pg.$eval(sel, (e) => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }); await pg.touchscreen.tap(c.x, c.y); };
    const chip = (cid) => '[data-role=mp-map] .mt-ta-slot[data-id="' + cid + '"] [data-role=map-link-tile]';
    await tapAt(chip(id['ml-peer'])); await sleep(900);
    r = await pg.evaluate(RD);
    check('휴대폰 표지(하나) 누르기: 그 카드의 숨은 선과 상대 빛, 세션은 열지 않는다', r.nHidden === 1 && r.hot.join() === id['ml-head'] && r.view === 'map', { hidden: r.hidden, hot: r.hot, view: r.view });
    await shot(pg, 'p2-phone-tap-one');
    // 빈 곳 누르기 = 고르기 풀기
    const vp = await pg.$eval('[data-role=mp-map] [data-role=ta-viewport]', (e) => { const b = e.getBoundingClientRect(); return { x: b.left + 8, y: b.bottom - 12 }; });
    await pg.touchscreen.tap(vp.x, vp.y); await sleep(500);
    r = await pg.evaluate(RD);
    check('휴대폰 빈 곳 누르기: 고르기를 푼다', r.nHidden === 0 && r.hot.length === 0, { hidden: r.hidden, hot: r.hot });
    // 표지(여럿): ml-head → 목록, 줄 누르기로 이동
    await pg.evaluate((cid) => window.__mtMap.goTo(cid), id['ml-head']); await sleep(900);
    await pg.evaluate(() => window.__mtMap.set({ ...window.__mtMap.view(), k: 0.75 })); await sleep(600);
    await pg.evaluate((cid) => window.__mtMap.goTo(cid), id['ml-head']); await sleep(900);
    await tapAt('[data-role=mp-map] [data-role=map-link][data-id="' + id['ml-head'] + '"] [data-role=map-link-badge]'); await sleep(600);
    r = await pg.evaluate(RD);
    check('휴대폰 표지(여럿) 누르기: 목록 + 숨은 선', r.list.length >= 2 && r.nHidden >= 2, { list: r.list, hidden: r.hidden });
    await shot(pg, 'p3-phone-list');
    await tapAt('[data-role=mp-map] [data-role=map-link-item][data-id="' + id['ml-hal'] + '"]'); await sleep(1000);
    r = await pg.evaluate(RD);
    const inView = await pg.evaluate((cid) => { const el = document.querySelector('[data-role=mp-map] .mt-ta-slot[data-id="' + cid + '"]'), v = document.querySelector('[data-role=mp-map] [data-role=ta-viewport]').getBoundingClientRect(); if (!el) return false; const b = el.getBoundingClientRect(); return b.left >= v.left - 4 && b.right <= v.right + 4 && b.top >= v.top - 4 && b.bottom <= v.bottom + 4; }, id['ml-hal']);
    check('휴대폰 목록 줄 누르기: 그 카드가 화면 안, 목록 닫힘', inView && r.list.length === 0 && r.view === 'map', { inView, list: r.list });
    await shot(pg, 'p4-phone-jump');
    check('휴대폰 페이지 오류 없음', errs.length === 0, errs);
    await ctx.close();
  } finally { await browser.close().catch(() => {}); sim.close && sim.close(); undo(); }
}

async function stop() {
  for (const n of ['ml-head', 'ml-task', 'ml-peer', 'ml-api', 'ml-hal', 'ml-ask']) { try { if (call('session.list').some((s) => s.name === n)) log(atrium('kill', n, '--yes').trim()); } catch (e) { log('kill ' + n + ' ' + e.message.slice(0, 120)); } }
  try { log(atrium('backend', 'stop').trim()); } catch (e) { log('stop ' + e.message.slice(0, 200)); }
}

try {
  if (WHAT === 'setup') await setup();
  else if (WHAT === 'pc') await pc();
  else if (WHAT === 'phone') await phone();
  else if (WHAT === 'stop') await stop();
} catch (e) { check('실행', false, e.stack || e.message); }
const fail = results.filter((x) => !x.ok);
fs.writeFileSync(path.join(OUT, WHAT + '-results.json'), JSON.stringify(results, null, 1));
log((fail.length ? 'FAIL ' : 'OK ') + (results.length - fail.length) + '/' + results.length);
process.exit(fail.length ? 1 : 0);
