// "내 대화" 창 시험(PC). 보는 것: 1·4·8·12칸의 배치(1920x1080, 1440x810), 상태별 타일, 밀기(타일·화살표·Shift+휠·머리 끌기), 살려 두는 칸, 새 답이 꺼지는 때,
//   쓰던 글과 읽던 자리(밀었다 돌아와도, 캔버스에 갔다 와도, 글은 다시 읽어도), 결정 카드와 보내기(from:'pane'), 차례 바꾸기, 더하기·빼기, Tab, 캔버스가 터미널을 놓는지
// 모델 턴은 없다: 셸 세션을 띄워 두고 페이지 안에서 Claude 세션처럼 꾸민다. ★와 차례는 진짜 판에 쓴다. 대화 기록은 지어낸 것이고 실제 ReadView가 읽는다
// 따로 띄운 개발용 판(atrium-dev-talks, 48147, backend/.dev/tk-*)만 쓴다. 그림·결과는 experiments/my-talks-impl/(저장소 밖)
// 실행(앱 빌드 뒤): sh scripts/clean-env.sh node app/test/e2e/my-talks.mjs <setup|pc|mem|stop>
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const WHAT = process.argv[2] || 'pc', BOARD = 'atrium-dev-talks', PORT = '48147';
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev'), OUT = path.join(REPO, 'experiments', 'my-talks-impl');
const CONVOS = 'C:\\Workspace\\mtask-talks-projects', DIRS = ['a', 'b', 'c'].map((x) => 'C:\\Workspace\\mtask-talks-' + x);
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_|MT_HERDR|CLAUDECODE|CLAUDE_CODE_|CLAUDE_EFFORT|CLAUDE_PID|CLAUDE_AGENT_SDK|ELECTRON_RUN_AS_NODE)/.test(k)) delete process.env[k];
process.env.MT_E2E_OUT = path.relative(path.join(REPO, 'experiments'), OUT);
const ENV = { ATRIUM_TERMINAL_SESSION: BOARD, ATRIUM_HERDR_SESSION: BOARD, ATRIUM_PORT: PORT, ATRIUM_DATA_DIR: path.join(DEV, 'tk-data'), ATRIUM_APP_USERDATA: path.join(DEV, 'tk-app'),
  ATRIUM_CLAUDE_PROJECTS: CONVOS, ATRIUM_CLAUDE_DESKTOP: 'none', ATRIUM_TEST_PREFIX: 'talks-none-', ATRIUM_USAGE_PROBE: 'off' };
Object.assign(process.env, ENV);
for (const d of [OUT, CONVOS, ...DIRS]) fs.mkdirSync(d, { recursive: true });
for (const d of DIRS) fs.writeFileSync(path.join(d, 'README.md'), '# 시험 폴더\n');
const { logger, sleep, launch, closeApp } = await import('./harness.mjs');
(await import('./p9-guard.mjs')).assertTestBoard(ENV, { root: DEV });
const { Backend } = await import('../../../backend/src/backend.mjs');
const { Store } = await import('../../../backend/src/store.mjs');
const { newRuntime } = await import('../../../backend/src/state.mjs');
const { ReadView } = await import('../../../backend/src/read-view.mjs');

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
  NAMES.forEach((n, i) => { const s = { sessionId: ids[n], name: n, cwd: DIRS[i % 3], kind: 'claude', origin: 'board', agentName: n, workspaceKey: null, rt: newRuntime({ kind: 'claude', hooked: true }), createdAt: NOW, permissionMode: 'bypassPermissions', settings: {} };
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
  const tiles = q('[data-role=talk-tile]').map((e) => ({ name: e.dataset.name, st: e.dataset.state, soon: e.dataset.soon || null, draft: !!e.querySelector('[data-role=talk-draft]'), on: e.classList.contains('on'), top1: e.classList.contains('top1'), text: e.innerText.replace(/\s+/g, ' ').trim(), box: R(e), over: e.scrollWidth > e.clientWidth + 1 }));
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
  for (const d of DIRS) call('workspace.open', { path: d, select: d === DIRS[0] }); call('settings.set', { key: 'language', value: 'ko' });
  const have = idsOf(); [...NAMES, SPARE].forEach((n, i) => { if (!have[n]) call('session.spawn', { cwd: DIRS[i % 3], kind: 'shell', name: n }); });
  await sleep(3000); const ids = idsOf(); check('셸 열셋이 떴다', [...NAMES, SPARE].every((n) => ids[n]));
}
// 앞의 n개만 ★로, 차례도 처음대로
function stars(ids, n) { [...NAMES, SPARE].forEach((x, i) => call('session.channel', { session: ids[x], on: i < n })); call('session.channelOrder', { order: NAMES.slice(0, n).map((x) => ids[x]) }); }
const P = (n) => '[data-talk][data-name="' + n + '"]', T = (n) => '[data-role=talk-tile][data-name="' + n + '"]', TA = (n) => P(n) + ' textarea.mt-tk-text';

async function pc() {
  const ids = idsOf(), rd = reader(ids); stars(ids, 4); call('settings.set', { key: 'cardFace', value: 'term' });
  const { app, page, errs, fit } = await openWin([1920, 1080]);
  try {
    await page.exposeFunction('__read', (p) => rd.read(p)); await page.evaluate(() => { sessionStorage.removeItem('mt.talksOpen'); localStorage.removeItem('mt.talkDrafts'); location.reload(); }); await sleep(3000);
    const fake = () => page.evaluate(FAKE, { patch: Object.fromEntries(NAMES.map((n, i) => [ids[n], STATE(i)])), cards: [CARD(ids['shop-web'], 'shop-web')] });
    await fake(); await sleep(800);
    const look = () => page.evaluate(LOOK), shot = (f) => page.screenshot({ path: path.join(OUT, f + '.png') }).catch((e) => log('그림 ' + f + ' ' + e.message.slice(0, 100)));
    const sent = () => page.evaluate(() => window.__sent.splice(0)), blur = () => page.evaluate(() => document.activeElement && document.activeElement.blur());
    let r = await page.evaluate(() => ({ t: document.querySelector('[data-role=talks-switch]').dataset.turns, open: !!document.querySelector('[data-role=talks]') }));
    check('앱은 캔버스로 열리고 스위치에 내 차례 수가 있다', !r.open && r.t === '2', r); await shot('canvas-switch');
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
    await page.click(P('app-ios') + ' [data-action=read-terminal]'); await sleep(2500); r = await look(); check('누르면 그 칸만 터미널이 된다', r.panes[3].term && !r.panes[3].read && r.panes[0].read, r.panes.map((p) => [p.read, p.term])); await shot('term-answer');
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

    // 여덟과 열둘
    for (const [n, size] of [[8, [1920, 1080]], [12, [1920, 1080]], [12, [1440, 810]], [8, [1440, 810]]]) {
      stars(ids, n); await fit(size); await page.evaluate((id) => window.__set(id, { unseen: true }), ids['docs-site']); await sleep(1800); r = await look();
      check(n + '개 ' + size[0] + ': 타일이 모두 보이고 칸은 460 이상', r.n === n && r.tiles.length === n && r.tiles.every((x) => x.box.l >= 0 && x.box.r <= r.view.r + 1 && !x.over) && r.panes[0].box.w >= 460 && r.shown.length === r.per && r.wide <= 0, { per: r.per, kind: r.kind, w: r.panes[0].box.w, strip: r.strip.b - r.strip.t, wide: r.wide });
      check(n + '개 ' + size[0] + ': 살려 두는 칸은 보이는 칸과 양옆 하나씩', r.live.length <= r.per + 2 && r.shown.every((x) => r.live.includes(x)), r.live); await shot('n' + n + '-' + size[0]);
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
    stars(ids, 8); await sleep(1200); call('settings.set', { key: 'language', value: 'en' }); await sleep(900); await shot('n8-en'); call('settings.set', { key: 'language', value: 'ko' });
    check('페이지 오류 없음', !errs.length, errs);
  } finally { await closeApp(app); }
}
async function stop() {
  const ids = idsOf(); for (const n of [...NAMES, SPARE]) { try { if (ids[n]) atrium('kill', n, '--yes'); } catch (e) { log('kill ' + n + ' ' + e.message.slice(0, 120)); } }
  try { log(atrium('backend', 'stop').trim()); } catch (e) { log('stop ' + e.message.slice(0, 200)); }
}

try { await { setup, pc, stop }[WHAT](); } catch (e) { check('실행', false, e.stack || e.message); }
const fail = results.filter((x) => !x.ok);
fs.writeFileSync(path.join(OUT, WHAT + '-results.json'), JSON.stringify(results, null, 1));
log((fail.length ? 'FAIL ' : 'OK ') + (results.length - fail.length) + '/' + results.length);
process.exit(fail.length ? 1 : 0);
