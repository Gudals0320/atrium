// "내 대화" 창 시험(PC와 휴대폰). PC: 1·4·8·9·12칸의 배치(1920x1080, 1440x810), 상태별 타일, 밀기(타일·화살표·Shift+휠·머리 끌기), 살려 두는 칸, 새 답이 꺼지는 때,
//   쓰던 글과 읽던 자리(밀었다 돌아와도, 캔버스에 갔다 와도, 글은 다시 읽어도), 결정 카드와 보내기(from:'pane'), 차례 바꾸기, 더하기·빼기, Tab, 캔버스가 터미널을 놓는지
// 휴대폰(390, 320): 모두 한 화면에 드는 첫 화면, 대화 화면의 전환 단추, 손가락 밀기(왼쪽 끝 24px, 표, 끝), 새 답이 꺼지는 때, 카드·터미널 질문, 뒤로, 세션 목록의 ★, 옛 고정 옮기기
// live 말고는 모델 턴이 없다: 셸 세션을 띄워 두고 페이지 안에서 Claude 세션처럼 꾸민다. ★와 차례는 진짜 판에 쓴다. 대화 기록은 지어낸 것이고 실제 ReadView가 읽는다
// 따로 띄운 개발용 판(atrium-dev-talks, 48147, backend/.dev/tk-*)만 쓴다. 그림·결과는 experiments/my-talks-impl/(저장소 밖)
// 옛 휴대폰 화면(old: 판 묶음을 읽은 태블릿 창이 휴대폰 폭으로 좁아진 때): 내 대화 카드와 다른 세션 목록, 목표 레인 단추와 시트
// 실행(앱 빌드 뒤): sh scripts/clean-env.sh node app/test/e2e/my-talks.mjs <setup|pc|mem|phone|old|live|stop>
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const WHAT = process.argv[2] || 'pc', BOARD = 'atrium-dev-talks', PORT = '48147', SIM = 48247;
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev'), OUT = path.join(REPO, 'experiments', 'my-talks-impl');
const CONVOS = 'C:\\Workspace\\mtask-talks-projects', PROJ = ['web', 'api-server', 'blog', 'ios', 'infra', 'design-kit', 'data', 'docs', 'payments', 'search', 'web', 'api-server'], DIRS = PROJ.map((x) => 'C:\\Workspace\\mtask-' + x) /* 열한째·열두째는 앞의 프로젝트와 같다 */;
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_|MT_HERDR|CLAUDECODE|CLAUDE_CODE_|CLAUDE_EFFORT|CLAUDE_PID|CLAUDE_AGENT_SDK|ELECTRON_RUN_AS_NODE)/.test(k)) delete process.env[k];
process.env.MT_E2E_OUT = path.relative(path.join(REPO, 'experiments'), OUT);
const L59 = await import('./p59-lib.mjs');
const ENV = { ATRIUM_TERMINAL_SESSION: BOARD, ATRIUM_HERDR_SESSION: BOARD, ATRIUM_PORT: PORT, ATRIUM_DATA_DIR: path.join(DEV, 'tk-data'), ATRIUM_APP_USERDATA: path.join(DEV, 'tk-app'),
  ATRIUM_CLAUDE_PROJECTS: CONVOS, ATRIUM_CLAUDE_DESKTOP: 'none', ATRIUM_TEST_PREFIX: 'talks-none-', ATRIUM_USAGE_PROBE: 'off',
  ATRIUM_TAILSCALE: path.join(REPO, 'app', 'test', 'e2e', 'p49-fake-tailscale.mjs'), P49_FAKE_TS_PORT: PORT, ATRIUM_WEB_HOSTS: L59.NAME + ':' + SIM + ',localhost:' + SIM };
Object.assign(process.env, ENV);
for (const d of [OUT, CONVOS, ...DIRS]) fs.mkdirSync(d, { recursive: true });
for (const d of DIRS) fs.writeFileSync(path.join(d, 'README.md'), '# 시험 폴더\n');
const { logger, sleep, launch, closeApp } = await import('./harness.mjs');
(await import('./p9-guard.mjs')).assertTestBoard(ENV, { root: DEV });
const { Backend } = await import('../../../backend/src/backend.mjs');
const { Store } = await import('../../../backend/src/store.mjs');
const { newRuntime } = await import('../../../backend/src/state.mjs');
const { ReadView } = await import('../../../backend/src/read-view.mjs');
const { rowOf } = await import('../../../backend/src/phone.mjs');

const log = logger('my-talks-' + WHAT), results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); log((ok ? 'PASS ' : 'FAIL ') + name + (detail === '' ? '' : ' — ' + JSON.stringify(detail).slice(0, 900))); };
const atrium = (...a) => execFileSync(process.execPath, [path.join(REPO, 'backend', 'bin', 'atrium.mjs'), '--dev', ...a], { encoding: 'utf8', env: process.env, timeout: 180000 });
const call = (m, p = {}) => JSON.parse(atrium('--json', 'call', m, JSON.stringify(p)));
const NAMES = ['shop-web', 'api-server', 'blog', 'app-ios', 'infra', 'design', 'data-pipe', 'docs-site', 'payments', 'search', 'mailer', 'labs'], SPARE = 'spare';
const idsOf = () => Object.fromEntries(call('session.list').map((s) => [s.name, s.sessionId]));

// ---------- 지어낸 대화와 상태 ----------
const NOW = Date.now(), MIN = 60000;
let toolNo = 0;
const L = { user: (at, text) => ({ type: 'user', timestamp: new Date(at).toISOString(), message: { role: 'user', content: text } }), text: (at, text) => ({ type: 'assistant', timestamp: new Date(at).toISOString(), message: { role: 'assistant', content: [{ type: 'text', text }] } }),
  run: (at, name, input) => { const id = 't' + (++toolNo); return [{ type: 'assistant', timestamp: new Date(at).toISOString(), message: { role: 'assistant', content: [{ type: 'tool_use', id, name, input }] } }, { type: 'user', timestamp: new Date(at + 500).toISOString(), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: 'ok' }] } }]; } };
const TOLD = ['결제 화면에서 쿠폰 칸이 두 번 나오는 것 고쳐줘', '주문 목록 API가 느린 까닭을 찾아줘', '연말 정리 글 초안을 써줘', '알림 권한 화면을 다시 만들어줘', '백업이 매일 도는지 확인해줘', '버튼 색을 접근성 기준에 맞춰줘', '지난달 매출 표를 뽑아줘', '설치 안내를 새 화면에 맞게 고쳐줘', '환불 규칙을 코드로 옮겨줘', '오타가 있어도 찾게 해줘', '메일 제목이 깨지는 것 고쳐줘', '새 모델로 요약 품질을 비교해줘'];
const ANSWER = (i) => TOLD[i].replace(/줘$/, '드렸습니다') + '.\n\n원인은 조건이 두 군데에 있던 것입니다. 한쪽만 남기고 시험을 더했습니다.\n\n| 화면 | 전 | 후 |\n|---|---|---|\n| 결제 | 두 번 | 한 번 |\n| 장바구니 | 한 번 | 한 번 |\n\n- ' + '`src/pay/coupon.jsx`' + '에서 같은 칸을 지웠습니다.\n- 시험 24개가 통과했습니다.';
const convo = (i) => { const out = []; for (let k = 0; k < 14; k++) { const at = NOW - (400 - k * 25) * MIN; out.push(L.user(at, k === 13 ? TOLD[i] : '앞서 시킨 일 ' + (k + 1)), ...L.run(at + 2000, 'Read', { file_path: 'src/a' + k + '.js' }), ...L.run(at + 4000, 'Edit', { file_path: 'src/a' + k + '.js', old_string: 'a', new_string: 'b' }), L.text(at + 9000, k === 13 ? ANSWER(i) : '앞의 답 ' + (k + 1) + '. ' + '줄이 이어집니다. '.repeat(14))); } return out; };
const idle = (m) => ({ state: 'ready', turn: { startedAt: NOW - (m + 3) * MIN, endedAt: NOW - m * MIN }, lastAnswerAt: NOW - m * MIN });
// 상태: 카드, 작업 중, 새 답, 터미널 질문, 절전, 마지막 답, 오류, 새 답, 작업 중, 질문 확인 중, 절전, 마지막 답
const STATE = (i) => ({ told: { text: TOLD[i], at: NOW - 30 * MIN }, lastAnswer: ANSWER(i), ...[
  idle(12), { state: 'working', turn: { startedAt: NOW - 4 * MIN, endedAt: null }, doing: { tool: 'Edit', input: { file_path: 'src/orders/list.js' } } }, { ...idle(8), unseen: true },
  { state: 'waiting', waitingSince: NOW - 3 * MIN, turn: { startedAt: NOW - 9 * MIN, endedAt: null }, ask: { kind: 'permission', tool: 'Bash', question: 'Do you want to proceed?', summary: 'Bash: npm run deploy', since: NOW - 3 * MIN, choices: [{ n: 1, label: 'Yes' }, { n: 2, label: 'No' }] } },
  { ...idle(190), state: 'sleeping', sleep: { at: NOW - 60 * MIN, scope: 'session' } }, idle(55), { state: 'error', error: { message: '사용 한도에 닿았습니다. 오후 3시에 풀립니다.' }, turn: { startedAt: NOW - 40 * MIN, endedAt: NOW - 35 * MIN }, lastAnswerAt: NOW - 90 * MIN, lastActivityAt: NOW - 35 * MIN },
  { ...idle(26), unseen: true }, { state: 'working', turn: { startedAt: NOW - 21 * MIN, endedAt: null }, doing: { tool: 'Bash', input: { command: 'npm test', description: '환불 시험 돌리기' } } }, { ...idle(1), unseen: true, askSoon: true }, { ...idle(1500), state: 'sleeping', sleep: { at: NOW - 900 * MIN, scope: 'session' } }, idle(300)][i] });
const CARD = (id, name) => ({ id: 1, sessionId: id, name, kind: 'decide', question: '쿠폰 칸을 결제 화면에만 둘까요, 장바구니에도 둘까요?', why: '두 화면이 같은 부품을 쓰고 있습니다.', options: ['결제 화면에만 (추천)', '두 화면 모두'], auto: true, status: 'open', createdAt: NOW - 12 * MIN });
function reader(ids) {
  const dir = fs.mkdtempSync(path.join(DEV, 'tk-convo-')), b = new Backend({ quietMs: 600000, port: 0, logDir: dir });
  b.store = new Store(path.join(dir, 'board.db')); b.sessions = new Map(); b.log = () => {}; b.cfg = { ...b.cfg, dataDir: dir };
  NAMES.forEach((n, i) => { const s = { sessionId: ids[n], name: n, cwd: DIRS[i % 12], kind: 'claude', origin: 'board', agentName: n, workspaceKey: null, rt: newRuntime({ kind: 'claude', hooked: true }), createdAt: NOW, permissionMode: 'bypassPermissions', settings: {} };
    s.rt.transcriptPath = path.join(dir, n + '.jsonl'); b.sessions.set(s.sessionId, s); b.store.insertSession({ ...s, runtime: s.rt }); fs.writeFileSync(s.rt.transcriptPath, convo(i).map((x) => JSON.stringify(x) + '\n').join('')); });
  const rv = new ReadView(b); b.progress = { view: () => null };
  return { read: (p) => rv.read(p), add: (n, list) => fs.appendFileSync(path.join(dir, n + '.jsonl'), list.map((x) => JSON.stringify(x) + '\n').join('')) };
}
// 페이지 안: 셸을 Claude 세션처럼 꾸민다. 읽기는 이 프로세스가 답하고, 보내기·답하기는 적어만 둔다
const FAKE = ({ patch, cards }) => {
  const api = window.__mt.api, call0 = api.call.bind(api), emit0 = api.emit.bind(api); window.__patch = patch; window.__sent = [];
  const fix = (r) => (r && window.__patch[r.sessionId] ? { ...r, kind: 'claude', hooked: true, model: 'claude-opus-5-6', ...window.__patch[r.sessionId] } : r);
  const push = () => { for (const s of [...window.__mt.getState().sessions.values()]) if (window.__patch[s.sessionId]) emit0('session.updated', fix(s)); };
  window.__set = (id, x) => { window.__patch[id] = { ...window.__patch[id], ...x }; push(); };
  window.__cards = (l) => emit0('decision.changed', { cards: l, held: {}, riding: {}, recent: [] });
  api.call = async (m, p, o) => {
    const id = p && (p.session || p.sessionId);
    if (m === 'session.read' && window.__patch[id]) return window.__read(p);
    if (['session.send', 'session.wake', 'decision.answer', 'decision.check', 'decision.ignore'].includes(m)) { window.__sent.push([m, p]); if (/^decision/.test(m)) setTimeout(() => window.__cards([]), 0); return m === 'session.send' ? { deliveries: [{ sessionId: p.target[0], deliveryId: 'x', status: 'queued' }] } : {}; }
    if (m === 'session.markSeen' && window.__patch[id]) { window.__sent.push([m, p]); window.__set(id, { unseen: false }); return {}; }
    return call0(m, p, o);
  };
  api.emit = (ev, d) => emit0(ev, ev === 'session.updated' ? fix(d) : d);
  push(); window.__cards(cards);
};
// 화면에 보이는 것
const LOOK = () => {
  const q = (s, r = document) => [...r.querySelectorAll(s)], R = (e) => { const b = e.getBoundingClientRect(); return { l: Math.round(b.left), r: Math.round(b.right), t: Math.round(b.top), b: Math.round(b.bottom), w: Math.round(b.width) }; };
  const tk = document.querySelector('[data-role=talks]'); if (!tk) return null; const view = document.querySelector('[data-role=talks-view]'), V = view && R(view);
  const tiles = q('[data-role=talk-tile]').map((e) => ({ name: e.dataset.name, st: e.dataset.state, soon: e.dataset.soon || null, draft: !!e.querySelector('[data-role=talk-draft]'), on: e.classList.contains('on'), top1: e.classList.contains('top1'), text: e.innerText.replace(/\s+/g, ' ').trim(), box: R(e), over: e.scrollWidth > e.clientWidth + 1, cut: ['.pj', '.nm > span'].map((c) => { const x = e.querySelector(c), n = c === '.pj' ? x : x.parentElement; return n.scrollWidth > n.clientWidth + 1; }) }));
  const panes = q('[data-talk]').sort((a, b) => +a.style.order - +b.style.order).map((e) => ({ name: e.dataset.name, live: e.dataset.live === '1', read: !!e.querySelector('[data-role=read-view]'), term: !!e.querySelector('.xterm'), on: e.classList.contains('on'), box: R(e), full: R(e).l >= V.l - 1 && R(e).r <= V.r + 1 }));
  const a = document.activeElement, pa = a && a.closest && a.closest('[data-talk]');
  return { n: +tk.dataset.n, per: +tk.dataset.per, at: +tk.dataset.at, kind: (document.querySelector('[data-role=talks-strip]') || { dataset: {} }).dataset.kind, strip: R(document.querySelector('[data-role=talks-strip]')), view: V, tiles, panes, shown: panes.filter((p) => p.full).map((p) => p.name), live: panes.filter((p) => p.live).map((p) => p.name),
    typing: pa ? pa.dataset.name : null, val: pa && a.value, canvasTerms: q('.mt-canvas .xterm').length, canvasReads: q('.mt-canvas .rv').length, wide: document.documentElement.scrollWidth - innerWidth, turns: +(document.querySelector('[data-role=talks-switch]') || { dataset: {} }).dataset.turns };
};
async function openWin(size) {
  const { app, page } = await launch({ log, env: { ...ENV }, args: ['--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'] });
  const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  const fit = ([w, h]) => app.evaluate(({ BrowserWindow, screen }, [x, y]) => { const b = BrowserWindow.getAllWindows()[0]; b.setContentSize(x, y); b.setPosition(Math.min(...screen.getAllDisplays().map((d) => d.bounds.x)) - x - 200, 40); }, [w, h]);
  await fit(size); await sleep(1500); return { app, page, errs, fit };
}
async function setup() {
  log(atrium('backend', 'start').trim().slice(0, 200)); await sleep(1500);
  for (const d of new Set(DIRS)) call('workspace.open', { path: d, select: d === DIRS[0] }); call('settings.set', { key: 'language', value: 'ko' });
  const have = idsOf(); [...NAMES, SPARE].forEach((n, i) => { if (!have[n]) call('session.spawn', { cwd: DIRS[i % 12], kind: 'shell', name: n }); });
  await sleep(3000); const ids = idsOf(); check('셸 열셋이 떴다', [...NAMES, SPARE].every((n) => ids[n]));
}
// 앞의 n개만 ★로, 차례도 처음대로
function stars(ids, n) { [...NAMES, SPARE].forEach((x, i) => call('session.channel', { session: ids[x], on: i < n })); call('session.channelOrder', { order: NAMES.slice(0, n).map((x) => ids[x]) }); }
const P = (n) => '[data-talk][data-name="' + n + '"]', T = (n) => '[data-role=talk-tile][data-name="' + n + '"]', TA = (n) => P(n) + ' textarea.mt-tk-text';

async function pc() {
  const ids = idsOf(), rd = reader(ids); stars(ids, 4); call('settings.set', { key: 'cardFace', value: 'term' }); call('settings.set', { key: 'language', value: 'ko' });
  const { app, page, errs, fit } = await openWin([1920, 1080]);
  try {
    await page.exposeFunction('__read', (p) => rd.read(p)); await page.evaluate(() => { sessionStorage.removeItem('mt.talksOpen'); localStorage.removeItem('mt.talkDrafts'); for (const [k, v] of [['plan', '{"open":true}'], ['aspect', 'view'], ['summary', '1']]) localStorage.setItem('atrium.sessionMap.' + k, v); /* 세션 맵을 쓰던 창 */ location.reload(); }); await sleep(3000);
    const fake = () => page.evaluate(FAKE, { patch: Object.fromEntries(NAMES.map((n, i) => [ids[n], STATE(i)])), cards: [CARD(ids['shop-web'], 'shop-web')] });
    await fake(); await sleep(800);
    const look = () => page.evaluate(LOOK), shot = (f) => page.screenshot({ path: path.join(OUT, f + '.png') }).catch((e) => log('그림 ' + f + ' ' + e.message.slice(0, 100)));
    const sent = () => page.evaluate(() => window.__sent.splice(0)), blur = () => page.evaluate(() => document.activeElement && document.activeElement.blur());
    let r = await page.evaluate(() => ({ t: document.querySelector('[data-role=talks-switch]').dataset.turns, open: !!document.querySelector('[data-role=talks]') }));
    check('앱은 캔버스로 열리고 스위치에 내 차례 수가 있다', !r.open && r.t === '2', r); await shot('canvas-switch');
    // 위 왼쪽 세션 알약은 사이드바를 여닫고, 연결 알약은 누를 것이 아니다. 터미널로 보는 카드에 "백그라운드 n"
    const side = () => page.evaluate(() => { const e = document.querySelector('[data-role=sidebar]'), b = e && e.getBoundingClientRect(); return !!b && b.width > 100 && b.right > 50; }), s0 = await side(); await page.click('[data-role=sessions-pill]'); await sleep(700); const s1 = await side(); await shot('sessions-pill'); await page.click('[data-role=sessions-pill]'); await sleep(700);
    check('세션 알약은 사이드바를 여닫는다', s0 !== s1 && (await side()) === s0, [s0, s1]); check('맵으로 가는 단추가 없다', !(await page.$('[data-action=mission-rail], [data-action=chip-mission], [data-action=conn-mission], [data-role=mission]')) && await page.evaluate(() => { const c = document.querySelector('[data-role=conn]'); return !!c && c.tagName === 'SPAN' && !c.onclick && !/맵/.test(document.body.innerText); }));
    await page.evaluate((id) => { window.__set(id, { background: { n: 3, kinds: ['shell', 'shell', 'agent'], items: [], at: Date.now() } }); window.__mt.getState().navigateTo(id); }, ids.design); await sleep(2500); const bg0 = await page.evaluate(() => { const e = document.querySelector('.mt-canvas [data-role=bg-badge]'); return e && e.innerText.trim() + '|' + e.title; }); await shot('bg-node'); check('터미널로 보는 카드 머리에 "백그라운드 3"', /^백그라운드 3\|/.test(bg0 || ''), bg0); await page.evaluate((id) => window.__set(id, { background: null }), ids.design); await sent();
    await page.keyboard.press('Tab'); await sleep(2500); r = await look();
    check('Tab으로 내 대화가 열리고 넷이 모두 펴진다', r && r.n === 4 && r.per === 4 && r.shown.length === 4 && r.kind === 'big' && r.panes.every((p) => p.live), r && { per: r.per, shown: r.shown, kind: r.kind });
    check('캔버스는 터미널도 읽기 화면도 붙이지 않는다', r.canvasTerms === 0 && r.canvasReads === 0, [r.canvasTerms, r.canvasReads]);
    check('상태: 카드·질문은 내 차례, 작업 중, 새 답', r.tiles.map((x) => x.st).join() === 'turn,work,new,turn' && r.tiles[0].top1 && !r.tiles[3].top1, r.tiles.map((x) => [x.st, x.top1]));
    check('타일에 시킨 일과 지금 줄', r.tiles.every((x, i) => x.text.includes(TOLD[i])) && /list\.js/.test(r.tiles[1].text), r.tiles.map((x) => x.text));
    check('타일과 칸의 자리가 맞는다', r.tiles.every((x, i) => Math.abs(x.box.l - r.panes[i].box.l) <= 2 && Math.abs(x.box.r - r.panes[i].box.r) <= 2), r.tiles.map((x, i) => [x.box.l, r.panes[i].box.l])); await shot('n4-1920');
    const st0 = await sent(); check('열기만 해서는 새 답이 꺼지지 않는다', !st0.some((x) => x[0] === 'session.markSeen'), st0);
    // 결정 카드
    check('카드가 입력칸 위에 보이고 보기와 권함이 있다', (await page.locator(P('shop-web') + ' [data-role=talk-ask]').innerText()).includes('쿠폰 칸을') && (await page.locator(P('shop-web') + ' [data-action=talk-option]').count()) === 2);
    await page.locator(P('shop-web') + ' [data-action=talk-option]').first().click(); await sleep(500); let s = await sent(); r = await look();
    check('보기를 누르면 답이 가고 카드가 사라진다', s.some((x) => x[0] === 'decision.answer') && r.tiles[0].st !== 'turn', { s, st: r.tiles[0].st });
    // 터미널 질문
    check('터미널 질문은 노란 줄과 "터미널에서 답하기"', !!(await page.$(P('app-ios') + ' [data-action=read-terminal]')));
    await page.click(P('app-ios') + ' [data-action=read-terminal]'); await sleep(2500); r = await look(); check('누르면 그 칸만 터미널이 된다', r.panes[3].term && !r.panes[3].read && r.panes[0].read, r.panes.map((p) => [p.read, p.term])); await page.evaluate((id) => window.__set(id, { background: { n: 2, kinds: ['shell', 'monitor'], items: [], at: Date.now() } }), ids['app-ios']); await sleep(400); check('터미널로 보는 칸의 타일에 "백그라운드 2", 읽기 칸에는 없다', (await page.$$eval('[data-role=talks] [data-role=bg-badge]', (l) => l.map((e) => e.innerText.trim() + '|' + (e.closest('[data-name]') || { dataset: {} }).dataset.name))).join() === '백그라운드 2|app-ios'); await shot('term-answer');
    await page.evaluate((id) => window.__set(id, { state: 'ready', ask: null, turn: { startedAt: Date.now() - 9000, endedAt: Date.now() }, lastAnswerAt: Date.now() }), ids['app-ios']); await sleep(3000); r = await look(); check('질문이 끝나면 읽기로 돌아온다', r.panes[3].read && !r.panes[3].term);
    // 보내기
    await page.fill(TA('api-server'), '느린 쿼리부터 봐줘'); r = await look(); check('쓰는 동안 타일에 연필', r.tiles[1].draft); await sent();
    await page.press(TA('api-server'), 'Enter'); await sleep(400); s = (await sent()).filter((x) => x[0] === 'session.send'); r = await look();
    check('Enter로 보내고(from pane) 칸이 빈다', s.length === 1 && s[0][1].from === 'pane' && s[0][1].target[0] === ids['api-server'] && s[0][1].text === '느린 쿼리부터 봐줘' && !s[0][1].steer && r.val === '' && !r.tiles[1].draft, s);
    await page.fill(TA('api-server'), '그 파일은 두고'); await page.press(TA('api-server'), 'Control+Enter'); await sleep(400); s = (await sent()).filter((x) => x[0] === 'session.send'); check('Ctrl+Enter는 일하는 중에 바로', s.length === 1 && s[0][1].steer === true, s);
    await page.focus(TA('api-server')); await page.keyboard.type('첫 줄'); await page.keyboard.press('Shift+Enter'); await page.keyboard.type('둘째 줄'); r = await look(); check('Shift+Enter는 줄바꿈', r.val === '첫 줄\n둘째 줄', r.val); await page.fill(TA('api-server'), '');
    // 새 답은 쓰면 꺼진다
    await sent(); await page.click(TA('blog')); await sleep(300); r = await look(); s = await sent(); check('누르면 새 답이 꺼진다', s.some((x) => x[0] === 'session.markSeen') && r.tiles[2].st === 'idle', r.tiles[2].st);
    await fit([1440, 810]); await sleep(1200); r = await look(); check('1440에서도 넷이 모두 보인다(칸 360)', r.per === 4 && r.shown.length === 4 && r.wide <= 0, { per: r.per, w: r.panes[0].box.w, wide: r.wide }); await shot('n4-1440');

    // 여덟, 아홉, 열둘
    for (const [n, size] of [[8, [1920, 1080]], [9, [1920, 1080]], [9, [1440, 810]], [12, [1920, 1080]], [12, [1440, 810]], [8, [1440, 810]]]) {
      stars(ids, n); await fit(size); await page.evaluate((id) => window.__set(id, { unseen: true }), ids['docs-site']); await sleep(1800); r = await look();
      check(n + '개 ' + size[0] + ': 타일이 모두 보이고 칸은 460 이상', r.n === n && r.tiles.length === n && r.tiles.every((x) => x.box.l >= 0 && x.box.r <= r.view.r + 1 && !x.over) && r.panes[0].box.w >= 460 && r.shown.length === r.per && r.wide <= 0, { per: r.per, kind: r.kind, w: r.panes[0].box.w, strip: r.strip.b - r.strip.t, wide: r.wide });
      check(n + '개 ' + size[0] + ': 살려 두는 칸은 보이는 칸과 양옆 하나씩', r.live.length <= r.per + 2 && r.shown.every((x) => r.live.includes(x)), r.live); await shot('n' + n + '-' + size[0]);
      check(n + '개 ' + size[0] + ': 프로젝트 이름이 온전하고, 같은 프로젝트가 둘이면 세션 이름이 온전하다', r.tiles.every((x) => (n > 10 && ['shop-web', 'api-server', 'mailer', 'labs'].includes(x.name) ? !x.cut[1] : !x.cut[0])), r.tiles.filter((x) => x.cut[0] || x.cut[1]).map((x) => [x.name, ...x.cut]));
    }
    stars(ids, 12); await fit([1920, 1080]); await sleep(1500);
    r = await look(); check('질문 확인 중은 조용히 보인다', r.tiles[9].soon === '1' && /질문 확인 중/.test(r.tiles[9].text), r.tiles[9]);
    // 밀기
    await page.click(T('shop-web')); await sleep(900); await blur(); await sent(); r = await look(); const at0 = r.at, per = r.per; check('첫 타일을 누르면 첫 칸이 보인다', r.at === 0 && r.tiles[0].on, r.at);
    for (let i = 0; i < per; i++) { await page.keyboard.press('ArrowRight'); await sleep(60); } await sleep(900); r = await look(); check('→를 칸 수만큼 누르면 한 칸 밀린다', r.at === 1 && r.tiles[per].on, { at: r.at, on: r.tiles.findIndex((x) => x.on) });
    await page.keyboard.type('a'); await sleep(200); r = await look(); check('칸 밖에서 친 글자는 초점 칸의 입력칸으로 간다', r.typing === NAMES[per] && r.val === 'a', [r.typing, r.val]);
    await page.keyboard.press('ArrowRight'); await sleep(700); r = await look(); check('글이 있으면 →는 커서를 옮긴다', r.typing === NAMES[per]);
    await page.keyboard.press('Alt+ArrowRight'); await sleep(900); r = await look(); check('Alt+→는 글이 있어도 옮기고 입력칸을 따라간다', r.typing === NAMES[per + 1] && r.at === 2, [r.typing, r.at]);
    await page.click(T('shop-web')); await sleep(900); await blur(); const box = r.view; await page.mouse.move(box.l + 300, box.t + 400); await page.keyboard.down('Shift'); await page.mouse.wheel(0, 120); await sleep(60); await page.mouse.wheel(0, 120); await page.keyboard.up('Shift'); await sleep(1200); r = await look();
    check('Shift+휠은 민 쪽 칸에 붙는다', r.at >= 1 && r.shown.length === per && r.panes[r.at].box.l === r.view.l, { at: r.at, l: r.panes[r.at].box.l });
    const h = await page.locator(P(NAMES[r.at + 1]) + ' .mt-tk-ph').boundingBox(), from = r.at; await page.mouse.move(h.x + 200, h.y + 15); await page.mouse.down(); await page.mouse.move(h.x + 80, h.y + 15, { steps: 5 }); await page.mouse.move(h.x - 260, h.y + 18, { steps: 8 }); await page.mouse.up(); await sleep(1000); r = await look();
    check('머리를 잡고 끌면 칸이 넘어간다', r.at > from && r.shown.length === per, { from, at: r.at });
    const nx = r.shown.find((x) => !r.panes.find((p) => p.name === x).on); await page.click(P(nx) + ' .mt-tk-ph .nm'); await sleep(500); r = await look(); check('머리를 그냥 누르면 그 칸이 초점이다', r.panes.find((p) => p.name === nx).on && r.at > from, nx);
    // 글을 쓰는 중에 다른 기기에서 ★를 켜도 초점이 그대로다
    await page.click(TA(nx)); await page.keyboard.type('쓰는'); call('session.channel', { session: ids[SPARE], on: true }); await sleep(1300); await page.keyboard.type(' 중'); r = await look(); check('밖에서 ★가 더해져도 쓰던 칸에 그대로 있다', r.n === 13 && r.typing === nx && r.val === '쓰는 중', [r.n, r.typing, r.val]); await page.fill(TA(nx), ''); call('session.channel', { session: ids[SPARE], on: false }); await sleep(900);
    // 오류와 카드가 함께 있으면 둘 다 보이고, 계속하기는 카드의 답이 아니다
    await page.evaluate(([id, c]) => { window.__set(id, { state: 'error', error: { message: 'API 오류' } }); window.__cards([c]); }, [ids[nx], CARD(ids[nx], nx)]); await sleep(700); await sent(); const two = await page.evaluate((q) => [...document.querySelectorAll(q + ' [data-role=talk-ask]')].map((e) => e.dataset.why), P(nx)); await shot('error-card'); await page.click(P(nx) + ' [data-action=talk-go-on]'); await sleep(300); s = (await sent()).filter((x) => x[0] === 'session.send');
    check('오류와 카드가 함께 보이고 계속하기는 칸에서 친 글이 아니다', two.join() === 'error,card' && s.length === 1 && !s[0][1].from, [two, s]); await page.evaluate(([id, x, c]) => { window.__set(id, { error: null, ...x }); window.__cards([c]); }, [ids[nx], STATE(NAMES.indexOf(nx)), CARD(ids['shop-web'], 'shop-web')]); await sleep(500);
    // 새 답: 키로 와서 1초
    await page.click(T('infra')); await sleep(900); await blur(); await page.evaluate((id) => window.__set(id, { unseen: true }), ids.design); await sent(); await page.keyboard.press('ArrowRight'); await sleep(500); s = await sent(); await sleep(1300); const s2 = await sent();
    check('키로 와서 1초 머물면 새 답이 꺼진다', !s.some((x) => x[0] === 'session.markSeen') && s2.some((x) => x[0] === 'session.markSeen' && (x[1].session || x[1].sessionId) === ids.design), [s, s2]);
    // 쓰던 글과 읽던 자리
    await page.click(T('shop-web')); await sleep(1200); await page.fill(TA('shop-web'), '쓰다 만 글');
    const top = () => page.evaluate((q) => { const g = document.querySelector(q + ' [data-role=read-log]'); if (!g) return null; const t = g.getBoundingClientRect().top; const k = [...g.querySelectorAll('[data-role=read-me]')].map((x) => [x.textContent.slice(0, 20), Math.round(x.getBoundingClientRect().top - t)]); return { k: k.find((x) => x[1] > -40), end: Math.round(g.scrollHeight - g.scrollTop - g.clientHeight) }; }, P('shop-web'));
    await page.evaluate((q) => { const g = document.querySelector(q + ' [data-role=read-log]'); g.scrollTop = g.scrollHeight / 2; }, P('shop-web')); await sleep(500); const t0 = await top();
    await page.click(T('labs')); await sleep(1200); r = await look(); check('멀어진 칸은 내려간다', !r.panes[0].live && !r.panes[0].read && r.tiles[0].draft, r.live);
    await page.click(T('shop-web')); await sleep(1800); const t1 = await top(); check('돌아오면 읽던 자리다', t0.k && t1.k && t1.k[0] === t0.k[0] && Math.abs(t1.k[1] - t0.k[1]) <= 3 && t1.end > 50, { t0, t1 });
    check('쓰던 글도 그대로다', (await page.inputValue(TA('shop-web'))) === '쓰다 만 글'); check('"아래로" 단추가 보인다', !!(await page.$(P('shop-web') + ' [data-action=read-down]'))); await shot('n12-reading');
    await page.focus(TA('shop-web')); await page.keyboard.press('Tab'); await sleep(1500); check('Tab으로 캔버스에 돌아오고 카드가 다시 붙는다', !(await look()) && (await page.$$('.mt-canvas .xterm')).length >= 0); await shot('back-canvas');
    await page.keyboard.press('Tab'); await sleep(2000); const t2 = await top(); check('캔버스에 갔다 와도 글과 자리가 남는다', (await page.inputValue(TA('shop-web'))) === '쓰다 만 글' && t2.k && t2.k[0] === t0.k[0] && Math.abs(t2.k[1] - t0.k[1]) <= 3, t2);
    await page.click(P('shop-web') + ' [data-action=read-down]'); await sleep(400); check('"아래로"를 누르면 끝이다', (await top()).end <= 60);
    await sleep(500); await page.reload(); await sleep(3500); await fake(); await sleep(2000); r = await look(); check('다시 읽어도 화면과 쓰던 글이 남는다', r && r.tiles[0].draft && (await page.inputValue(TA('shop-web'))) === '쓰다 만 글', r && r.tiles[0]); await page.fill(TA('shop-web'), '');
    // 차례 바꾸기
    const drag = async (a, b) => { const x = await page.locator(T(a)).boundingBox(), y = await page.locator(T(b)).boundingBox(); await page.mouse.move(x.x + x.width / 2, x.y + 14); await page.mouse.down(); await page.mouse.move(x.x + x.width / 2 + 12, x.y + 14, { steps: 3 }); await page.mouse.move(y.x + y.width / 2, y.y + 20, { steps: 8 }); };
    await drag('blog', 'shop-web'); await sleep(200); await shot('sorting'); await page.mouse.up(); await sleep(1200); r = await look(); const ends = await page.$$eval('[data-role=talks] [data-live] [data-role=read-log]', (l) => l.map((g) => Math.round(g.scrollHeight - g.scrollTop - g.clientHeight))); check('차례를 바꿔도 칸은 보던 끝에 남는다', ends.length >= 4 && ends.every((x) => x <= 60), ends); let order = call('session.list').filter((x) => x.channel).sort((a, b) => a.channelPos - b.channelPos).map((x) => x.name);
    check('타일을 끌면 차례가 바뀌고 판에 남는다', r.tiles[0].name === 'blog' && r.tiles[1].name === 'shop-web' && order[0] === 'blog' && order[1] === 'shop-web', { tiles: r.tiles.map((x) => x.name).slice(0, 4), order: order.slice(0, 4) });
    await drag('blog', 'infra'); await page.keyboard.press('Escape'); await page.mouse.up(); await sleep(600); r = await look(); check('Esc는 옮기던 것을 되돌린다', r.tiles[0].name === 'blog');
    // 더하기와 빼기
    await page.click('[data-action=talks-add]'); await sleep(300); await shot('picker'); await page.fill('[data-field=talks-search]', 'spa'); await sleep(200); const cand = await page.$$('[data-action=talks-pick]'); check('셸은 고를 것에 없다', cand.length === 0, cand.length); await page.keyboard.press('Escape'); await sleep(200);
    await page.locator(P('blog') + ' [data-action=talk-menu]').click().catch(() => {}); await sleep(200); await shot('menu'); await page.click('[data-role=talk-menu] [data-action=talk-out]'); await sleep(1000); r = await look(); check('내 대화에서 빼면 ★도 꺼진다', r.n === 11 && !r.tiles.some((x) => x.name === 'blog') && !call('session.list').find((x) => x.name === 'blog').channel, r.n);
    await page.click('[data-action=talks-add]'); await sleep(300); await page.click('[data-action=talks-pick][data-name=blog]'); await sleep(1500); r = await look(); check('더하면 끝에 서고 그리로 간다', r.n === 12 && r.tiles[11].name === 'blog' && r.shown.includes('blog') && r.tiles[11].on, { at: r.at, shown: r.shown }); await page.keyboard.press('Escape');
    // 하나와 없음
    stars(ids, 1); await sleep(1500); r = await look(); check('하나면 한 칸이 꽉 찬다', r.n === 1 && r.per === 1 && r.panes[0].box.w === 1920, r.panes[0].box); await shot('n1-1920'); await fit([1440, 810]); await sleep(900); await shot('n1-1440');
    stars(ids, 0); await sleep(1000); check('없으면 고르라고 말한다', !!(await page.$('[data-role=talks-empty]'))); await shot('n0'); await page.click('[data-action=talks-add-first]'); await sleep(300); check('빈 화면의 단추가 고르기를 연다', !!(await page.$('[data-role=talks-picker]'))); await page.keyboard.press('Escape');
    stars(ids, 12); await sleep(1200); call('settings.set', { key: 'language', value: 'en' }); await sleep(1200); r = await look(); check('영어 12개 1440: 프로젝트가 하나뿐인 타일은 이름이 온전하다', r.tiles.filter((x) => !['shop-web', 'mailer', 'api-server', 'labs'].includes(x.name)).every((x) => !x.cut[0]), r.tiles.filter((x) => x.cut[0]).map((x) => x.name)); await shot('n12-en'); stars(ids, 8); await sleep(1200); await shot('n8-en'); call('settings.set', { key: 'language', value: 'ko' });
    check('페이지 오류 없음', !errs.length, errs);
  } finally { await closeApp(app); }
}
// ---------- 휴대폰 ----------
// 페이지 안: 줄(phone.row)을 Claude 세션처럼 꾸민다. 꾸민 값은 판의 rowOf가 만든 줄이다
const PFAKE = ({ patch, cards }) => {
  const api = window.__mt.api, st = window.__mtMobile.state, emit0 = api.emit.bind(api); window.__patch = patch; window.__sent = [];
  const call0 = window.__call0 || (window.__call0 = api.call.bind(api));
  const fix = (r) => { const p = r && window.__patch[r.sessionId]; return p ? { ...p, sessionId: r.sessionId, name: r.name, workspaceKey: r.workspaceKey, createdAt: r.createdAt, ...(r.channel ? { channel: true, channelPos: r.channelPos } : { channel: undefined, told: undefined }) } : r; };
  const push = () => { for (const r of [...st().rows.values()]) if (window.__patch[r.sessionId]) emit0('phone.row', { rev: st().rev + 0.0001, row: fix(r) }); };
  window.__set = (id, x) => { window.__patch[id] = { ...window.__patch[id], ...x }; push(); };
  window.__cards = (l) => emit0('phone.cards', { cards: l });
  api.call = async (m, p, o) => {
    const id = p && (p.session || p.sessionId), t = p && p.target && p.target[0];
    if (['phone.session', 'phone.close', 'board.viewing', 'session.keys'].includes(m)) window.__sent.push([m, p]);
    if (m === 'session.read' && window.__patch[id]) return window.__read(p);
    if (m === 'session.keys' && window.__patch[id]) return {};
    if (['session.send', 'session.wake', 'decision.answer', 'decision.check', 'decision.ignore'].includes(m)) { window.__sent.push([m, p]); return m === 'session.send' ? { deliveries: [{ sessionId: t, deliveryId: 'x' + Math.random(), status: 'confirmed' }] } : {}; }
    if (m === 'session.markSeen' && window.__patch[id]) { window.__sent.push([m, p]); window.__set(id, { unseen: false }); return {}; }
    return call0(m, p, o);
  };
  api.emit = (ev, d) => emit0(ev, ev === 'phone.row' && d ? { ...d, row: fix(d.row) } : d);
  push(); window.__cards(cards);
};
const PLOOK = () => {
  const q = (s, r = document) => [...r.querySelectorAll(s)], R = (e) => { const b = e.getBoundingClientRect(); return { l: Math.round(b.left), r: Math.round(b.right), t: Math.round(b.top), b: Math.round(b.bottom), w: Math.round(b.width), h: Math.round(b.height) }; };
  const cut = (x) => !!x && x.scrollWidth > x.clientWidth + 1, body = document.querySelector('.mt-mp-body'), tabs = document.querySelector('.mt-mp-tabs'), cv = document.querySelector('[data-role=talks-conv]:not(.out)');
  const cards = q('[data-role=talk-card]').map((e) => ({ name: e.dataset.name, st: e.dataset.state, top1: e.classList.contains('top1'), text: e.innerText.replace(/\s+/g, ' ').trim(), box: R(e), pj: cut(e.querySelector('.pj')), over: e.scrollHeight > e.clientHeight + 1 }));
  const cells = q('[data-role=talk-cell]').map((e) => ({ name: e.dataset.name, st: e.dataset.state, on: e.classList.contains('on'), text: e.innerText.replace(/\s+/g, ' ').trim(), box: R(e), pj: cut(e.querySelector('.pj')), draft: !!e.querySelector('[data-role=talk-draft]') }));
  const pages = q('[data-role=mp-talk]').sort((a, b) => +a.style.order - +b.style.order).map((e) => ({ name: e.dataset.name, live: e.dataset.live === '1', read: !!e.querySelector('[data-role=read-view]'), term: !!e.querySelector('.xterm'), box: R(e) }));
  const inp = cv && cv.querySelector('[data-role=mp-talk]:not([inert]) [data-role=mp-input]');
  return { tab: document.querySelector('[data-role=mp]').dataset.tab, badge: (document.querySelector('[data-role=mp-talks-badge]') || {}).textContent || null, body: body && R(body), tabs: tabs && R(tabs), cards, conv: cv ? { at: +cv.dataset.at, n: +cv.dataset.n, title: cv.querySelector('[data-role=talk-title]').textContent, strip: R(cv.querySelector('[data-role=talks-strip]')), slide: R(cv.querySelector('[data-role=talks-slide]')) } : null,
    cells, pages, live: pages.filter((p) => p.live).map((p) => p.name), here: cv ? pages.filter((p) => p.box.l === 0 && p.box.r === innerWidth).map((p) => p.name).join() : null, input: inp && R(inp), wide: document.documentElement.scrollWidth - innerWidth, H: innerHeight, hist: history.state };
};
// 창의 메모리: 캔버스와 내 대화(4칸, 12칸, 12칸을 끝까지 밀어 본 뒤). 값은 렌더러의 전용 메모리와 JS 힙(MB, 쓰레기를 걷은 뒤)
async function mem() {
  const ids = idsOf(), rd = reader(ids); stars(ids, 4); call('settings.set', { key: 'cardFace', value: process.argv[3] === 'read' ? 'read' : 'term' });
  const { app, page } = await openWin([1920, 1080]), rows = [];
  try {
    await page.exposeFunction('__read', (p) => rd.read(p)); await page.evaluate(() => { sessionStorage.removeItem('mt.talksOpen'); location.reload(); }); await sleep(3000);
    await page.evaluate(FAKE, { patch: Object.fromEntries(NAMES.map((n, i) => [ids[n], { ...STATE(i), state: 'ready', ask: null, error: null, sleep: null }])), cards: [] }); const cdp = await page.context().newCDPSession(page);
    const take = async (name) => { await sleep(4000); for (let i = 0; i < 3; i++) { await cdp.send('HeapProfiler.collectGarbage'); await sleep(500); } const pid = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.getOSProcessId()), m = await app.evaluate(({ app: a }) => a.getAppMetrics().map((x) => ({ pid: x.pid, type: x.type, mb: Math.round(x.memory.privateBytes / 1024) }))), heap = await page.evaluate(() => Math.round(performance.memory.usedJSHeapSize / 1048576)), look = await page.evaluate(() => ({ terms: document.querySelectorAll('.xterm').length, reads: document.querySelectorAll('.rv').length, nodes: document.querySelectorAll('*').length })); rows.push({ name, renderer: m.find((x) => x.pid === pid).mb, gpu: (m.find((x) => x.type === 'GPU') || {}).mb, heap, ...look }); log(JSON.stringify(rows.at(-1))); };
    await take('캔버스 전체 보기'); await page.evaluate((id) => window.__mt.getState().navigateTo(id), ids['shop-web']); await take('캔버스 한 세션 가까이');
    await page.keyboard.press('Escape'); await page.evaluate(() => document.activeElement && document.activeElement.blur()); await page.click('[data-role=talks-switch]'); await sleep(500); if (!(await page.$('[data-role=talks]'))) await page.keyboard.press('Tab'); await take('내 대화 4');
    stars(ids, 12); await take('내 대화 12'); for (let i = 0; i < 12; i++) { await page.click(T(NAMES[i])); await sleep(1300); } await take('내 대화 12, 모두 열어 본 뒤');
    await page.click('[data-role=talks-switch]').catch(() => {}); await sleep(500); if (await page.$('[data-role=talks]')) await page.keyboard.press('Tab'); await take('캔버스로 돌아온 뒤'); check('쟀다', rows.length === 6);
  } finally { fs.writeFileSync(path.join(OUT, 'mem.json'), JSON.stringify(rows, null, 1)); await closeApp(app); }
}
async function phone() {
  const pw = await import('playwright'), { startTsSim } = await import('../../../backend/tools/ts-sim-proxy.mjs');
  const sim = startTsSim({ listen: SIM, target: Number(PORT), name: L59.NAME, login: L59.LOGIN, keepOrigin: true }); sim.cfg.ip = L59.LAPTOP_A; await sim.ready;
  const pwDir = path.join(process.env.LOCALAPPDATA || '', 'ms-playwright'), exe = fs.existsSync(pwDir) ? fs.readdirSync(pwDir).filter((x) => /^chromium-\d+$/.test(x)).sort().reverse().map((x) => path.join(pwDir, x, 'chrome-win64', 'chrome.exe')).find((f) => fs.existsSync(f)) : null;
  const ids = idsOf(), rd = reader(ids), browser = await pw.chromium.launch({ headless: true, ...(exe ? { executablePath: exe } : {}) });
  const patch = Object.fromEntries(NAMES.map((n, i) => { const { sessionId, name, workspaceKey, createdAt, channel, channelPos, ...row } = rowOf({ sessionId: ids[n], name: n, kind: 'claude', hooked: true, model: 'claude-opus-5-6', channel: true, ...STATE(i) }); return [ids[n], row]; }));
  try {
    stars(ids, 4); call('settings.set', { key: 'language', value: 'ko' });
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, screen: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ko-KR', userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' });
    const pg = await ctx.newPage(), errs = []; pg.on('pageerror', (x) => errs.push(x.message)); await pg.exposeFunction('__read', (p) => rd.read(p));
    const cdp = await ctx.newCDPSession(pg);
    await pg.goto('http://localhost:' + SIM + '/'); await pg.waitForSelector('[data-role=pair]', { timeout: 30000 }); await pg.fill('[data-field=pair-name]', 'iPhone').catch(() => {}); await pg.fill('[data-field=pair-code]', call('device.code').code); await pg.click('[data-action=pair-submit]');
    const ready = () => pg.waitForFunction(() => window.__mt && window.__mt.api && window.__mt.api.conn.phase === 'open' && window.__mtMobile && window.__mtMobile.state().loaded, null, { timeout: 60000 }); await ready();
    const cards = () => [{ ...CARD(ids['shop-web'], 'shop-web'), deferred: false }], fake = () => pg.evaluate(PFAKE, { patch, cards: cards() });
    const look = () => pg.evaluate(PLOOK), sent = () => pg.evaluate(() => window.__sent.splice(0)), shot = (f) => pg.screenshot({ path: path.join(OUT, 'm-' + f + '.png') }).catch((x) => log('그림 ' + x.message.slice(0, 80)));
    const swipe = async (x0, y0, x1, y1, { steps = 6, gap = 16, hold = 0 } = {}) => { const at = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] }); await at('touchStart', x0, y0); for (let i = 1; i <= steps; i++) { await at('touchMove', x0 + (x1 - x0) * i / steps, y0 + (y1 - y0) * i / steps); await sleep(gap); } await sleep(hold); await at('touchEnd'); };
    // 옛 화면이 맵 탭을 적어 두었으면 내 대화로 연다. 탭은 셋
    await pg.evaluate(() => localStorage.setItem('mt.mobileTab', 'map')); await pg.reload(); await ready(); await sleep(800); const tabs = await pg.$$eval('.mt-mp-tab', (l) => l.map((x) => x.dataset.action)); check('저장된 맵 탭은 내 대화로 열리고 탭은 셋이다', (await look()).tab === 'talks' && tabs.join() === 'mp-tab-home,mp-tab-sessions,mp-tab-talks', tabs);
    // 옛 고정 → ★ 한 번
    await pg.evaluate((l) => localStorage.setItem('mt.mobilePins', JSON.stringify(l)), [ids['data-pipe'], ids['shop-web'], ids[SPARE], 'gone']); await pg.evaluate((id) => { window.__mt.api.emit('phone.row', { rev: window.__mtMobile.state().rev + 0.0001, row: { ...window.__mtMobile.state().rows.get(id), kind: 'claude' } }); }, ids['data-pipe']);
    await pg.reload(); await ready(); await sleep(1500); let on = call('session.list').filter((x) => x.channel).map((x) => x.name); const left = await pg.evaluate(() => localStorage.getItem('mt.mobilePins'));
    check('옛 고정을 한 번 옮긴다: ★는 그대로, 셸과 없는 세션은 건너뛰고, 열쇠를 지운다', left === null && ['shop-web', 'api-server', 'blog', 'app-ios'].every((x) => on.includes(x)) && !on.includes(SPARE), { on, left });
    // 첫 화면: 한 화면에 모두
    await pg.evaluate(() => window.__mtMobile.tab('talks')); await fake(); let r, s;
    for (const [w, h] of [[390, 844], [320, 568]]) for (const n of [1, 4, 8, 9, 12]) {
      await pg.setViewportSize({ width: w, height: h }); stars(ids, n); await sleep(900); r = await look();
      check(w + ' ' + n + '개: 모두 한 화면에 들고 프로젝트 이름이 온전하다', r.cards.length === n && r.cards.every((c) => c.box.t >= r.body.t - 1 && c.box.b <= r.body.b + 1 && c.box.h >= 30 && !c.pj) && r.wide <= 0, { h: r.cards.map((c) => c.box.h), body: r.body, pj: r.cards.filter((c) => c.pj).map((c) => c.name), over: r.cards.filter((c) => c.over).map((c) => c.name) }); await shot('all-' + w + '-' + n);
    }
    await pg.setViewportSize({ width: 390, height: 844 }); stars(ids, 0); await sleep(700); check('없으면 고르라고 말한다', !!(await pg.$('[data-role=talks-empty]'))); await shot('none'); await pg.tap('[data-action=talks-add-first]'); await sleep(300); await pg.tap('[data-action=talks-pick][data-name=blog]').catch(() => {}); await sleep(900); on = call('session.list').filter((x) => x.channel).map((x) => x.name); check('고르면 ★가 켜진다', on.join() === 'blog', on); await shot('picker'); await pg.tap('[data-action=talks-pick-close]');
    stars(ids, 4); await sleep(900); r = await look(); check('탭에 내 차례 수가 있다', r.badge === '2', r.badge); check('상태와 가장 오래 기다린 칸', r.cards.map((c) => c.st).join() === 'turn,work,new,turn' && r.cards[0].top1, r.cards.map((c) => c.st));
    // 대화 화면
    await sent(); await pg.tap('[data-role=talk-card][data-name=blog]'); await sleep(1500); r = await look(); s = await sent();
    check('카드를 누르면 그 대화가 열리고 새 답이 꺼진다', r.conv && r.here === 'blog' && r.cells[2].on && r.live.join() === 'api-server,blog,app-ios' && s.some((x) => x[0] === 'session.markSeen'), { here: r.here, live: r.live, s: s.map((x) => x[0]) });
    check('연 세션은 하나만 판에 알린다', s.filter((x) => x[0] === 'phone.session').every((x) => x[1].session === ids.blog), s.filter((x) => x[0] === 'phone.session'));
    check('입력칸이 화면 아래에 온전히 있다', r.input && r.input.b <= r.H + 1 && r.input.b >= r.H - 2, r.input); await shot('conv-390-4');
    const mid = () => (r.conv.slide.t + 120);
    await swipe(300, mid(), 90, mid() + 6); await sleep(900); r = await look(); check('왼쪽으로 밀면 다음 대화', r.here === 'app-ios' && r.cells[3].on && r.hist.mtMobile === ids['app-ios'] && r.hist.mtTalk === true, [r.here, r.hist]); await shot('ask');
    await swipe(300, mid(), 60, mid()); await sleep(900); r = await look(); check('끝에서는 더 넘어가지 않고 제자리로', r.here === 'app-ios');
    await swipe(120, mid(), 330, mid()); await sleep(900); r = await look(); check('오른쪽으로 밀면 앞 대화', r.here === 'blog');
    await swipe(10, mid(), 300, mid()); await sleep(900); r = await look(); check('왼쪽 끝 24px에서 시작한 밀기는 받지 않는다', r.here === 'blog', r.here);
    await swipe(200, mid() + 200, 206, mid() - 60); await sleep(700); r = await look(); check('세로로 밀면 글이 움직이고 대화는 그대로', r.here === 'blog');
    const wide = await pg.evaluate(() => { const x = document.querySelector('[data-role=mp-talk]:not([inert]) .mt-md table') || document.querySelector('[data-role=mp-talk]:not([inert]) pre'); if (!x) return null; x.style.cssText = 'display:block;width:160px;overflow-x:auto;white-space:nowrap'; x.scrollIntoView({ block: 'center' }); const b = x.getBoundingClientRect(); return { x: b.left + 120, y: b.top + 12 }; }); await sleep(300); if (wide) { await swipe(wide.x, wide.y, wide.x - 90, wide.y); await sleep(700); r = await look(); const sl = await pg.evaluate(() => { const x = document.querySelector('[data-role=mp-talk]:not([inert]) .mt-md table'); const v = x.scrollLeft; x.style.cssText = ''; return v; }); check('옆으로 넘치는 표 위에서는 표가 움직이고 대화는 그대로', r.here === 'blog' && sl > 20, { here: r.here, sl }); }
    await swipe(200, mid(), 150, mid(), { hold: 200 }); await sleep(700); r = await look(); check('조금 끌다 놓으면 제자리', r.here === 'blog');
    await pg.evaluate((id) => window.__set(id, { unseen: true }), ids['api-server']); await sent(); await swipe(120, mid(), 330, mid()); await sleep(450); s = await sent(); await sleep(1500); const s2 = await sent();
    check('밀어서 온 새 답은 1초 머물면 꺼진다', !s.some((x) => x[0] === 'session.markSeen') && s2.some((x) => x[0] === 'session.markSeen' && x[1].session === ids['api-server']), [s.map((x) => x[0]), s2.map((x) => x[0])]);
    // 카드
    await pg.tap('[data-role=talk-cell][data-name=shop-web]'); await sleep(1300); r = await look(); check('단추를 누르면 그 대화로', r.here === 'shop-web', r.here); await shot('card');
    const PG = (n) => '[data-role=mp-talk][data-name="' + n + '"] '; check('카드의 물음과 보기가 입력칸 위에', (await pg.$$(PG('shop-web') + '[data-action=talk-option]')).length === 2); await sent();
    await pg.fill(PG('shop-web') + '[data-field=mp-text]', '두 화면 모두로 하고 문구도 맞춰줘'); await sleep(200); r = await look(); check('쓰는 동안 단추에 연필', r.cells[0].draft);
    await pg.tap(PG('shop-web') + '[data-action=mp-send]'); await sleep(600); s = (await sent()).filter((x) => x[0] === 'session.send'); r = await look(); check('보낸 글은 from pane', s.length === 1 && s[0][1].from === 'pane' && s[0][1].target[0] === ids['shop-web'] && !r.cells[0].draft, s);
    await pg.tap(PG('shop-web') + '[data-action=talk-option]'); await sleep(500); s = await sent(); r = await look(); check('보기를 누르면 답이 가고 카드가 사라진다', s.some((x) => x[0] === 'decision.answer') && r.cells[0].st !== 'turn', r.cells[0].st);
    // 터미널 질문
    await pg.tap('[data-role=talk-cell][data-name=app-ios]'); await sleep(1300); check('보기를 아는 질문은 여기서 번호로 답한다', (await pg.$$(PG('app-ios') + '[data-mp-choice]')).length === 3); await sent(); await pg.tap(PG('app-ios') + '[data-mp-choice="1"]'); await sleep(400); s = await sent(); check('번호는 그 세션의 키로 간다', s.some((x) => x[0] === 'session.keys' && x[1].session === ids['app-ios'] && x[1].keys.join() === '1'), s);
    check('여기서 답하는 동안 노란 줄은 없다', !(await pg.$(PG('app-ios') + '[data-role=read-now][data-k=ask]'))); await pg.evaluate((id) => window.__set(id, { ask: { kind: 'permission', tool: 'Bash', question: 'Do you want to proceed?', summary: 'Bash: npm run deploy', since: Date.now() } }), ids['app-ios']); await sleep(500); check('보기를 모르는 질문은 카드 대신 노란 줄', !(await pg.$(PG('app-ios') + '[data-mp-choice]')) && !!(await pg.$(PG('app-ios') + '[data-action=read-terminal]')));
    await pg.tap(PG('app-ios') + '[data-action=read-terminal]'); await sleep(2500); r = await look(); check('"터미널에서 답하기"는 그 칸만 터미널로', r.pages[3].term && !r.pages[3].read && !!(await pg.$(PG('app-ios') + '[data-role=mp-keys]'))); await shot('term');
    await pg.evaluate((id) => window.__set(id, { state: 'ready', ask: undefined, line: { kind: 'answer', text: '끝' }, lastAnswerAt: Date.now() }), ids['app-ios']); await sleep(2500); r = await look(); check('질문이 끝나면 읽기로 돌아온다', r.pages[3].read && !r.pages[3].term);
    // 쓰던 글, 읽던 자리, 뒤로
    await pg.fill(PG('app-ios') + '[data-field=mp-text]', '쓰다 만 글'); await pg.evaluate((q) => { const g = document.querySelector(q + '[data-role=read-log]'); g.scrollTop = g.scrollHeight / 2; }, PG('app-ios')); await sleep(400); const top = () => pg.evaluate((q) => { const g = document.querySelector(q + '[data-role=read-log]'); return g ? Math.round(g.scrollHeight - g.scrollTop) : null; }, PG('app-ios')), t0 = await top();
    await pg.tap('[data-role=talk-cell][data-name=shop-web]'); await sleep(1300); r = await look(); check('멀어진 쪽은 내려간다', !r.pages[3].live && r.cells[3].draft, r.live); await pg.tap('[data-role=talk-cell][data-name=app-ios]'); await sleep(1500); const t1 = await top();
    check('돌아오면 쓰던 글과 읽던 자리', Math.abs(t1 - t0) <= 4 && (await pg.inputValue(PG('app-ios') + '[data-field=mp-text]')) === '쓰다 만 글', { t0, t1 });
    await pg.tap('[data-role=talks-conv] [data-action=mp-back]'); await sleep(700); r = await look(); check('뒤로(모두)는 첫 화면으로', !r.conv && r.cards.length === 4 && !(r.hist && r.hist.mtMobile), r.hist);
    await pg.tap('[data-role=talk-card][data-name=blog]'); await sleep(900); await pg.goBack(); await sleep(600); r = await look(); check('휴대폰의 뒤로 가기도 같다', !r.conv && r.tab === 'talks');
    await pg.tap('[data-role=talk-card][data-name=blog]'); await sleep(900); call('session.channel', { session: ids.blog, on: false }); await sleep(900); check('열어 둔 채 ★를 빼면 보통 세션 화면', !!(await pg.$('[data-role=mp-session]')) && !(await look()).conv); await pg.tap('[data-action=mp-info]'); await sleep(300); await pg.tap('[data-action=mp-info-star]'); await sleep(900); check('이름 패널의 ★로 다시 넣으면 대화 화면', !!(await look()).conv && call('session.list').find((x) => x.name === 'blog').channel);
    await pg.tap('[data-role=talks-conv] [data-action=mp-back]'); await sleep(600);
    // 쓰던 글은 다시 읽어도
    await pg.reload(); await ready(); await fake(); await sleep(1000); await pg.tap('[data-role=talk-card][data-name=app-ios]'); await sleep(1300); check('다시 읽어도 쓰던 글이 남는다', (await pg.inputValue(PG('app-ios') + '[data-field=mp-text]')) === '쓰다 만 글'); await pg.fill(PG('app-ios') + '[data-field=mp-text]', '');
    // 여덟·아홉·열둘의 전환 단추
    for (const [w, h] of [[390, 844], [320, 568]]) for (const n of [4, 8, 9, 12]) { await pg.setViewportSize({ width: w, height: h }); stars(ids, n); await sleep(1300); r = await look(); check(w + ' ' + n + '개: 전환 단추가 모두 보이고 이름이 읽힌다', r.cells.length === n && r.cells.every((c) => c.box.l >= 0 && c.box.r <= w && c.box.h >= 36) && r.conv.slide.h >= h * 0.4 && r.wide <= 0, { strip: r.conv.strip.h, slide: r.conv.slide.h, cut: r.cells.filter((c) => c.pj).map((c) => c.name) }); await shot('conv-' + w + '-' + n); }
    await pg.setViewportSize({ width: 390, height: 844 }); await pg.tap('[data-role=talks-conv] [data-action=mp-back]'); await sleep(600);
    // 세션 목록의 ★
    await pg.tap('[data-action=mp-tab-sessions]'); await sleep(800); await shot('sessions'); check('세션 목록에 ★ 단추, 고정 구역은 없다', (await pg.$$('[data-action=mp-star][aria-pressed=true]')).length >= 10 && !(await pg.$('[data-action=mp-star][aria-pressed=false]')) && !(await pg.$('[data-action=mp-pin]')));
    call('settings.set', { key: 'language', value: 'en' }); stars(ids, 8); await pg.tap('[data-action=mp-tab-talks]'); await sleep(900); await shot('en'); call('settings.set', { key: 'language', value: 'ko' });
    check('페이지 오류 없음', !errs.length, errs); await ctx.close();
  } finally { await browser.close().catch(() => {}); if (sim.close) sim.close(); }
}
// ---------- 옛 휴대폰 화면 ----------
async function old() {
  const pw = await import('playwright'), { startTsSim } = await import('../../../backend/tools/ts-sim-proxy.mjs');
  const sim = startTsSim({ listen: SIM, target: Number(PORT), name: L59.NAME, login: L59.LOGIN, keepOrigin: true }); sim.cfg.ip = L59.LAPTOP_A; await sim.ready;
  const pwDir = path.join(process.env.LOCALAPPDATA || '', 'ms-playwright'), exe = fs.existsSync(pwDir) ? fs.readdirSync(pwDir).filter((x) => /^chromium-\d+$/.test(x)).sort().reverse().map((x) => path.join(pwDir, x, 'chrome-win64', 'chrome.exe')).find((f) => fs.existsSync(f)) : null;
  const ids = idsOf(), rd = reader(ids), browser = await pw.chromium.launch({ headless: true, ...(exe ? { executablePath: exe } : {}) });
  try {
    stars(ids, 4); call('settings.set', { key: 'language', value: 'ko' });
    const lanes = () => call('plan.list', { all: true }).plans, doc = (goal) => JSON.stringify({ version: 1, goal, metrics: [{ name: '남은 화면', target: '0', now: '3' }], focus: 'M1', milestones: [{ code: 'M1', title: '첫 단계', state: 'open', items: [{ text: '목록 정리', who: 'head', done: null }, { text: '화면 확인', who: 'user', done: null }] }] });
    const wk = Object.fromEntries(call('session.list').map((s) => [s.name, s.workspaceKey])); for (const [n, name] of [['shop-web', '쿠폰'], ['api-server', '정산']]) if (!lanes().some((l) => l.name === name)) call('plan.import', { workspace: wk[n], new: name, doc: doc(name + ' 화면을 새로 만든다') });
    const ctx = await browser.newContext({ viewport: { width: 820, height: 1180 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ko-KR', userAgent: 'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' });
    const pg = await ctx.newPage(), errs = []; pg.on('pageerror', (x) => errs.push(x.message)); await pg.exposeFunction('__read', (p) => rd.read(p)); const shot = (f) => pg.screenshot({ path: path.join(OUT, 'o-' + f + '.png') });
    await pg.goto('http://localhost:' + SIM + '/'); await pg.waitForSelector('[data-role=pair]', { timeout: 30000 }); await pg.fill('[data-field=pair-name]', 'iPad').catch(() => {}); await pg.fill('[data-field=pair-code]', call('device.code').code); await pg.click('[data-action=pair-submit]');
    await pg.waitForFunction(() => window.__mt && window.__mt.getState && window.__mt.getState().boardLoaded, null, { timeout: 60000 }); const entry = await pg.evaluate(() => window.__mtEntry);
    await pg.setViewportSize({ width: 390, height: 1180 }); await sleep(1200); await pg.evaluate(FAKE, { patch: Object.fromEntries(NAMES.map((n, i) => [ids[n], STATE(i)])), cards: [CARD(ids['shop-web'], 'shop-web')] }); await sleep(3000);
    const list = () => pg.evaluate(() => ({ talks: [...document.querySelectorAll('[data-role=phone-talk]')].map((e) => [e.dataset.session, e.dataset.state, e.innerText.replace(/\s+/g, ' ').trim()]), rows: [...document.querySelectorAll('[data-role=phone-row]')].map((e) => e.dataset.session), wide: Math.max(document.documentElement.scrollWidth - innerWidth, Math.round(Math.max(...[...document.querySelectorAll('.mt-ph-head > *')].map((e) => e.getBoundingClientRect().right)) - innerWidth)), tall: [...document.querySelectorAll('[data-role=phone-talk], [data-role=phone-row]')].every((e) => e.getBoundingClientRect().height >= 44 && e.getBoundingClientRect().height <= 110) }));
    let r = await list(); await shot('list'); check('좁아진 태블릿 창은 내 대화 카드와 다른 세션 목록을 보인다', entry === 'renderer' && r.talks.map((x) => x[0]).join() === NAMES.slice(0, 4).map((n) => ids[n]).join() && r.rows.length === 9 && r.talks.map((x) => x[1]).join() === 'turn,work,new,turn' && r.tall && r.wide <= 0, { entry, r });
    check('카드에 시킨 일과 지금 줄', /쿠폰 칸을/.test(r.talks[0][2]) && r.talks.every((x, i) => x[2].includes(TOLD[i].slice(0, 12))), r.talks.map((x) => x[2]));
    // 목표 레인
    await pg.tap('[data-action=phone-lanes]'); await sleep(500); const sheet = () => pg.evaluate(() => { const e = document.querySelector('[data-role=pp-sheet]'); return e && { mode: e.dataset.mode, rows: [...e.querySelectorAll('[data-action=pp-lane]')].map((x) => x.innerText.replace(/\s+/g, ' ')) }; }); let v = await sheet(); await shot('lanes'); check('레인 단추가 모든 워크스페이스의 레인을 연다', v && v.mode === 'list' && v.rows.length === 2 && v.rows.some((x) => /쿠폰/.test(x)) && v.rows.some((x) => /정산/.test(x)), v);
    await pg.tap('[data-action=pp-lane]'); await sleep(900); v = await sheet(); await shot('lane'); check('레인을 누르면 그 레인', v && v.mode === 'lane', v); await pg.tap('[data-action=pp-back]'); await sleep(400); v = await sheet(); check('뒤로는 그 목록으로', v && v.mode === 'list' && v.rows.length === 2, v); await pg.tap('[data-action=pp-close]'); await sleep(300); check('닫힌다', !(await sheet()));
    // 열고 돌아오기
    await pg.tap('[data-role=phone-talk]:nth-of-type(2)').catch(() => pg.tap('[data-role=phone-talk]')); await sleep(1500); check('누르면 그 세션 화면', !!(await pg.$('[data-role=phone-session]'))); await shot('session'); await pg.tap('[data-action=phone-back]'); await sleep(700); r = await list(); check('뒤로는 목록으로', r.talks.length === 4);
    await pg.setViewportSize({ width: 820, height: 1180 }); await sleep(1500); check('다시 넓히면 판이다', !(await pg.$('[data-role=phone-talks]')) && !!(await pg.$('.mt-canvas'))); check('페이지 오류 없음', !errs.length, errs); await ctx.close();
  } finally { await browser.close().catch(() => {}); if (sim.close) sim.close(); }
}
// 실제 턴(haiku 두 번, codex 한 번): 글로 묻기 → "질문 확인 중" → 3분 뒤 카드 → 칸에서 답 → 카드 닫힘. codex 칸에서 보내고 읽기
async function live() {
  const CX = process.argv[3] || DIRS[0]; for (const [n, x] of Object.entries(idsOf())) { call('session.channel', { session: x, on: false }); if (/^live-/.test(n)) atrium('kill', x, '--yes', '--delete'); }
  const A = call('session.spawn', { cwd: DIRS[0], name: 'live-claude', kind: 'claude', model: 'haiku' }).sessionId, B = call('session.spawn', { cwd: CX, name: 'live-codex', kind: 'codex', model: process.argv[4] || 'gpt-5.6-luna' }).sessionId;
  const get = (id) => call('session.list').find((s) => s.sessionId === id) || {}, until = async (fn, ms, step = 1000) => { const t = Date.now(); for (;;) { const v = await fn(); if (v || Date.now() - t > ms) return v; await sleep(step); } };
  for (const x of [A, B]) call('session.channel', { session: x, on: true }); await until(() => [A, B].every((x) => ['ready', 'trust_wait'].includes(get(x).state)), 90000); const st = [A, B].map((x) => get(x).state); check('두 세션이 준비됐다(신뢰 질문 없음)', st.every((x) => x === 'ready'), st);
  const { app, page, errs } = await openWin([1440, 810]), tile = (n) => page.evaluate((x) => { const e = document.querySelector('[data-role=talk-tile][data-name="' + x + '"]'); return e && { st: e.dataset.state, soon: e.dataset.soon || null, text: e.innerText.replace(/\s+/g, ' ') }; }, n), cards = () => call('decision.list').cards || call('decision.list'), shot = (f) => page.screenshot({ path: path.join(OUT, 'live-' + f + '.png') });
  try {
    await sleep(2500); await page.keyboard.press('Tab'); await sleep(2500);
    if (st[1] === 'ready') { await page.fill(TA('live-codex'), 'Reply with exactly this line and nothing else: codex pane works'); await page.press(TA('live-codex'), 'Enter'); }
    await page.fill(TA('live-claude'), 'Do not use any tools. Write one short sentence, then end your answer with a plain text question to me: should the button be blue or green? Name both options.'); await page.press(TA('live-claude'), 'Enter');
    check('보내면 작업 중', !!(await until(async () => (await tile('live-claude')).st === 'work', 20000, 300)));
    const soon = await until(async () => { const x = await tile('live-claude'); return x.st !== 'work' && x.soon ? x : null; }, 90000, 500); check('묻고 끝나면 "질문 확인 중", 노랑이 아니다', soon && soon.st !== 'turn' && /질문 확인 중/.test(soon.text), soon || await tile('live-claude')); await shot('soon');
    if (st[1] === 'ready') { const t = await until(() => page.evaluate((s) => { const e = document.querySelector(s); return e && /(^|\n)\s*codex pane works/.test(e.innerText) ? e.innerText.slice(-300) : null; }, P('live-codex') + ' .rv'), 90000, 1000); check('codex 칸: 보낸 글과 답이 보인다', !!t, t || await tile('live-codex')); }
    const card = await until(() => cards().find((d) => d.sessionId === A && (d.status || 'open') === 'open'), 260000, 3000); await sleep(800); let x = await tile('live-claude'); check('3분 뒤 카드가 생기고 내 차례가 된다', card && x.st === 'turn', { q: card && card.question, options: card && card.options, x }); await shot('card');
    await sleep(11000); /* 카드가 뜬 지 10초 안의 글은 카드를 보기 전에 쓰던 글로 보고 닫지 않는다(AUTO_FRESH_MS) */ await page.fill(TA('live-claude'), 'Blue. Just say ok.'); await page.press(TA('live-claude'), 'Enter'); const gone = await until(() => !cards().some((d) => d.sessionId === A && (d.status || 'open') === 'open'), 30000); await sleep(1500);
    const ev = call('session.events', { session: A, sessionId: A, limit: 60 }), l = (ev.events || ev).filter((e) => /decision/.test(e.kind || e.type || '')).slice(-3); check('칸에서 답하면 카드가 닫힌다', gone, l); await until(async () => ['new', 'idle'].includes((await tile('live-claude')).st), 60000); x = await tile('live-claude'); check('답이 온 뒤 내 차례가 아니다', ['new', 'idle'].includes(x.st) && !x.soon, x); await shot('after'); check('페이지 오류 없음', !errs.length, errs);
  } finally { await closeApp(app); for (const id of [A, B]) { try { atrium('kill', id, '--yes', '--delete'); } catch (e) { log('kill ' + e.message.slice(0, 120)); } } }
}
async function stop() {
  const ids = idsOf(); for (const n of [...NAMES, SPARE]) { try { if (ids[n]) atrium('kill', n, '--yes'); } catch (e) { log('kill ' + n + ' ' + e.message.slice(0, 120)); } }
  try { log(atrium('backend', 'stop').trim()); } catch (e) { log('stop ' + e.message.slice(0, 200)); }
}

try { await { setup, pc, mem, phone, old, live, stop }[WHAT](); } catch (e) { check('실행', false, e.stack || e.message); }
const fail = results.filter((x) => !x.ok);
fs.writeFileSync(path.join(OUT, WHAT + '-results.json'), JSON.stringify(results, null, 1));
log((fail.length ? 'FAIL ' : 'OK ') + (results.length - fail.length) + '/' + results.length);
process.exit(fail.length ? 1 : 0);
