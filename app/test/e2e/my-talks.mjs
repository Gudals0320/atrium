// "내 대화" 창 시험(PC와 휴대폰). PC: 3·4·5·9·16칸의 배치(1920x1080, 1440x810, 2560x1300, 사이드바 여닫기), 위 단추(이름과 한 낱말), 올가미(끌기·누르기·화살표·Shift+휠·Esc, 두 줄), 사이드바와 같은 차례와 그룹,
//   읽기 | 터미널(보이는 칸만 붙는다), 지금 보내기와 대기 글, ★ 열여섯, 살려 두는 칸, 작업 완료와 "확인", 멈추기, 끝의 빈 자리, 쓰던 글과 읽던 자리(밀었다 돌아와도, 캔버스에 갔다 와도, 글은 다시 읽어도), 결정 카드와 보내기(from:'pane'), 더하기·빼기, Tab
// 휴대폰(390, 320): 모두 한 화면에 드는 첫 화면, 대화 화면의 전환 단추, 손가락 밀기(왼쪽 끝 24px, 표, 끝), 작업 완료와 "확인", 카드·터미널 질문, 뒤로, 세션 목록의 ★, 옛 고정 옮기기
// live 말고는 모델 턴이 없다: 셸 세션을 띄워 두고 페이지 안에서 Claude 세션처럼 꾸민다. ★와 그룹은 진짜 판에 쓴다. 대화 기록은 지어낸 것이고 실제 ReadView가 읽는다
// 따로 띄운 개발용 판(atrium-dev-talks, 48147, backend/.dev/tk-*)만 쓴다. 그림·결과는 experiments/my-talks-impl/(저장소 밖)
// 옛 휴대폰 화면(old: 판 묶음을 읽은 태블릿 창이 휴대폰 폭으로 좁아진 때): 내 대화 카드와 다른 세션 목록, 목표 레인 단추와 시트
// 실행(앱 빌드 뒤): sh scripts/clean-env.sh node app/test/e2e/my-talks.mjs <setup|pc|mem|phone|both|old|live|look|stop>
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const WHAT = process.argv[2] || 'pc', BOARD = 'atrium-dev-talks', PORT = '48147', SIM = 48247;
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev'), OUT = path.join(REPO, 'experiments', 'my-talks-impl');
const CONVOS = 'C:\\Workspace\\mtask-talks-projects', PROJ = ['web', 'api-server', 'blog', 'ios', 'infra', 'design-kit', 'data', 'docs', 'payments', 'search', 'mail', 'labs', 'admin', 'partners', 'landing', 'analytics', 'billing', 'mobile-web', 'support', 'releases', 'etl', 'auth', 'tokens', 'qa'], DIRS = PROJ.map((x) => 'C:\\Workspace\\mtask-' + x);
const GROUPS = [['제품', 0, 4], ['내부 도구', 4, 9], ['실험', 9, 24]]; // 사이드바의 폴더. 이 차례가 "내 대화"의 차례다(NAMES와 같다)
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
const NAMES = ['shop-web', 'api-server', 'blog', 'app-ios', 'infra', 'design', 'data-pipe', 'docs-site', 'payments', 'search', 'mailer', 'labs', 'admin-console', 'partner-portal', 'landing-pages', 'analytics', 'billing-sync', 'mobile-web', 'support-bot', 'release-notes', 'etl-jobs', 'auth-service', 'design-tokens', 'qa-board'], SPARE = 'spare';
const idsOf = () => Object.fromEntries(call('session.list').map((s) => [s.name, s.sessionId]));

// ---------- 지어낸 대화와 상태 ----------
const NOW = Date.now(), MIN = 60000;
let toolNo = 0;
const L = { user: (at, text) => ({ type: 'user', timestamp: new Date(at).toISOString(), message: { role: 'user', content: text } }), text: (at, text) => ({ type: 'assistant', timestamp: new Date(at).toISOString(), message: { role: 'assistant', content: [{ type: 'text', text }] } }),
  run: (at, name, input) => { const id = 't' + (++toolNo); return [{ type: 'assistant', timestamp: new Date(at).toISOString(), message: { role: 'assistant', content: [{ type: 'tool_use', id, name, input }] } }, { type: 'user', timestamp: new Date(at + 500).toISOString(), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: 'ok' }] } }]; } };
const TOLD = ['결제 화면에서 쿠폰 칸이 두 번 나오는 것 고쳐줘', '주문 목록 API가 느린 까닭을 찾아줘', '연말 정리 글 초안을 써줘', '알림 권한 화면을 다시 만들어줘', '백업이 매일 도는지 확인해줘', '버튼 색을 접근성 기준에 맞춰줘', '지난달 매출 표를 뽑아줘', '설치 안내를 새 화면에 맞게 고쳐줘', '환불 규칙을 코드로 옮겨줘', '오타가 있어도 찾게 해줘', '메일 제목이 깨지는 것 고쳐줘', '새 모델로 요약 품질을 비교해줘', '관리자 화면에 검색을 넣어줘', '제휴사 가입 흐름을 정리해줘', '첫 화면 문구를 다듬어줘', '방문 통계를 다시 맞춰줘', '청구서 동기화를 고쳐줘', '모바일 웹의 여백을 줄여줘', '상담 봇의 말투를 다듬어줘', '이번 릴리즈 글을 써줘', '밤 작업이 겹치는 것 막아줘', '로그인 만료를 늘려줘', '색 토큰 이름을 정리해줘', '시험 판에 필터를 넣어줘'];
const ANSWER = (i) => TOLD[i].replace(/줘$/, '드렸습니다') + '.\n\n원인은 조건이 두 군데에 있던 것입니다. 한쪽만 남기고 시험을 더했습니다.\n\n| 화면 | 전 | 후 |\n|---|---|---|\n| 결제 | 두 번 | 한 번 |\n| 장바구니 | 한 번 | 한 번 |\n\n- ' + '`src/pay/coupon.jsx`' + '에서 같은 칸을 지웠습니다.\n- 시험 24개가 통과했습니다.';
const convo = (i) => { const out = []; for (let k = 0; k < 14; k++) { const at = NOW - (400 - k * 25) * MIN; out.push(L.user(at, k === 13 ? TOLD[i] : '앞서 시킨 일 ' + (k + 1)), ...L.run(at + 2000, 'Read', { file_path: 'src/a' + k + '.js' }), ...L.run(at + 4000, 'Edit', { file_path: 'src/a' + k + '.js', old_string: 'a', new_string: 'b' }), L.text(at + 9000, k === 13 ? ANSWER(i) : '앞의 답 ' + (k + 1) + '. ' + '줄이 이어집니다. '.repeat(14))); } return out; };
const idle = (m) => ({ state: 'ready', turn: { startedAt: NOW - (m + 3) * MIN, endedAt: NOW - m * MIN }, lastAnswerAt: NOW - m * MIN });
const fin = (m) => ({ ...idle(m), unseen: true, doneAt: NOW - m * MIN }); // 작업 완료
// 상태: 카드, 작업 중, 작업 완료, 터미널 질문, 절전, 마지막 답, 오류, 작업 완료, 작업 중, 작업 완료, 절전, 마지막 답
const STATE = (i) => ({ told: { text: TOLD[i], at: NOW - 30 * MIN }, lastAnswer: ANSWER(i), ...[
  idle(12), { state: 'working', turn: { startedAt: NOW - 4 * MIN, endedAt: null }, doing: { tool: 'Edit', input: { file_path: 'src/orders/list.js' } } }, fin(8),
  { state: 'waiting', waitingSince: NOW - 3 * MIN, turn: { startedAt: NOW - 9 * MIN, endedAt: null }, ask: { kind: 'permission', tool: 'Bash', question: 'Do you want to proceed?', summary: 'Bash: npm run deploy', since: NOW - 3 * MIN, choices: [{ n: 1, label: 'Yes' }, { n: 2, label: 'No' }] } },
  { ...idle(190), state: 'sleeping', sleep: { at: NOW - 60 * MIN, scope: 'session' } }, idle(55), { state: 'error', error: { message: '사용 한도에 닿았습니다. 오후 3시에 풀립니다.' }, turn: { startedAt: NOW - 40 * MIN, endedAt: NOW - 35 * MIN }, lastAnswerAt: NOW - 90 * MIN, lastActivityAt: NOW - 35 * MIN },
  fin(26), { state: 'working', turn: { startedAt: NOW - 21 * MIN, endedAt: null }, doing: { tool: 'Bash', input: { command: 'npm test', description: '환불 시험 돌리기' } } }, fin(1), { ...idle(1500), state: 'sleeping', sleep: { at: NOW - 900 * MIN, scope: 'session' } }, idle(300)][i % 12] });
const CARD = (id, name) => ({ id: 1, sessionId: id, name, kind: 'decide', question: '쿠폰 칸을 결제 화면에만 둘까요, 장바구니에도 둘까요?', why: '두 화면이 같은 부품을 쓰고 있습니다.', options: ['결제 화면에만 (추천)', '두 화면 모두'], auto: true, status: 'open', createdAt: NOW - 12 * MIN });
function reader(ids) {
  const dir = fs.mkdtempSync(path.join(DEV, 'tk-convo-')), b = new Backend({ quietMs: 600000, port: 0, logDir: dir });
  b.store = new Store(path.join(dir, 'board.db')); b.sessions = new Map(); b.log = () => {}; b.cfg = { ...b.cfg, dataDir: dir };
  NAMES.forEach((n, i) => { const s = { sessionId: ids[n], name: n, cwd: DIRS[i % DIRS.length], kind: 'claude', origin: 'board', agentName: n, workspaceKey: null, rt: newRuntime({ kind: 'claude', hooked: true }), createdAt: NOW, permissionMode: 'bypassPermissions', settings: {} };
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
    if (['session.send', 'session.wake', 'delivery.now', 'delivery.cancel', 'decision.answer', 'decision.check', 'decision.ignore'].includes(m)) { window.__sent.push([m, p]); if (/^decision/.test(m)) setTimeout(() => window.__cards([]), 0); return m === 'session.send' ? { deliveries: [{ sessionId: p.target[0], deliveryId: 'x', status: 'queued' }] } : {}; }
    if (m === 'session.dealt' && window.__patch[id]) { window.__sent.push([m, p]); window.__set(id, { doneAt: null, unseen: false }); return {}; }
    if (m === 'session.stopTurn' && window.__patch[id]) { window.__sent.push([m, p]); return window.__stop || { sent: true }; }
    if (m === 'session.markSeen' && window.__patch[id]) { window.__sent.push([m, p]); window.__set(id, { unseen: false }); return {}; }
    if (window.__calls) window.__calls.push(m);
    return call0(m, p, o);
  };
  api.emit = (ev, d) => emit0(ev, ev === 'session.updated' ? fix(d) : d);
  push(); window.__cards(cards);
};
// 화면에 보이는 것
const LOOK = () => {
  const q = (s, r = document) => [...r.querySelectorAll(s)], R = (e) => { const b = e.getBoundingClientRect(); return { l: Math.round(b.left), r: Math.round(b.right), t: Math.round(b.top), b: Math.round(b.bottom), w: Math.round(b.width) }; };
  const tk = document.querySelector('[data-role=talks]'); if (!tk) return null; const view = document.querySelector('[data-role=talks-view]'), V = view && R(view);
  const tiles = q('[data-role=talk-tile]').map((e) => { const nm = e.querySelector('.nm'); return { name: e.dataset.name, st: e.dataset.state, on: e.classList.contains('on'), top1: e.classList.contains('top1'), sep: e.classList.contains('cut'), text: e.innerText.replace(/\s+/g, ' ').trim(), tip: e.querySelector('button').title, box: R(e), cut: nm.scrollWidth > nm.clientWidth + 1 }; });
  const panes = q('[data-talk]').sort((a, b) => a.style.gridRow - b.style.gridRow || a.style.gridColumn - b.style.gridColumn).map((e) => ({ name: e.dataset.name, live: e.dataset.live === '1', read: !!e.querySelector('[data-role=read-view]'), term: !!e.querySelector('.xterm'), on: e.classList.contains('on'), flash: !!e.querySelector('[data-role=talk-flash]'), head: e.querySelector('.mt-tk-ph').innerText.replace(/\s+/g, ' ').trim(), box: R(e), full: R(e).l >= V.l - 1 && R(e).r <= V.r + 1 && Math.abs(R(e).t - V.t) <= 1 }));
  const box = (s) => { const e = document.querySelector(s); return e && R(e); }, lasso = box('[data-role=talks-lasso]');
  const a = document.activeElement, pa = a && a.closest && a.closest('[data-talk]');
  return { n: +tk.dataset.n, per: +tk.dataset.per, at: +tk.dataset.at, rows: +(document.querySelector('[data-role=talks-strip]') || { dataset: {} }).dataset.rows, lasso, held: lasso && tiles.filter((x) => (x.box.l + x.box.r) / 2 > lasso.l && (x.box.l + x.box.r) / 2 < lasso.r && (x.box.t + x.box.b) / 2 > lasso.t && (x.box.t + x.box.b) / 2 < lasso.b).map((x) => x.name), terms: q('[data-role=talks] .xterm').length, face: (document.querySelector('[data-role=face-all] [data-role=face-switch]') || { dataset: {} }).dataset.on, strip: R(document.querySelector('[data-role=talks-strip]')), view: V, tiles, panes, shown: panes.filter((p) => p.full).map((p) => p.name), live: panes.filter((p) => p.live).map((p) => p.name),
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
  const have = idsOf(); [...NAMES, SPARE].forEach((n, i) => { if (!have[n]) call('session.spawn', { cwd: DIRS[i % DIRS.length], kind: 'shell', name: n }); });
  await sleep(3000); const ids = idsOf(); for (const g of (call('group.list').groups || [])) if (!g.auto) call('group.remove', { group: g.id }); for (const [name, a, b] of GROUPS) call('group.create', { name, workspaces: DIRS.slice(a, b) }); check('셸 열일곱이 떴다', [...NAMES, SPARE].every((n) => ids[n]));
}
// 앞의 n개만 ★로(먼저 끄고 켠다: 상한을 넘지 않게)
function stars(ids, n) { const all = [...NAMES, SPARE], now = new Set(call('session.list').filter((s) => s.channel).map((s) => s.name)); for (const [i, x] of all.entries()) if (i >= n && now.has(x)) call('session.channel', { session: ids[x], on: false }); for (const [i, x] of all.entries()) if (i < n && !now.has(x)) call('session.channel', { session: ids[x], on: true }); }
const P = (n) => '[data-talk][data-name="' + n + '"]', T = (n) => '[data-role=talk-tile][data-name="' + n + '"]', TA = (n) => P(n) + ' textarea.mt-tk-text';

async function pc() {
  const ids = idsOf(), rd = reader(ids); stars(ids, 4); call('settings.set', { key: 'cardFace', value: 'term' }); call('settings.set', { key: 'language', value: 'ko' });
  const { app, page, errs, fit } = await openWin([1920, 1080]);
  try {
    await page.exposeFunction('__read', (p) => rd.read(p)); await page.evaluate(() => { sessionStorage.removeItem('mt.talksOpen'); localStorage.removeItem('mt.talkDrafts'); localStorage.removeItem('mt.talkFace'); for (const [k, v] of [['plan', '{"open":true}'], ['aspect', 'view'], ['summary', '1']]) localStorage.setItem('atrium.sessionMap.' + k, v); /* 세션 맵을 쓰던 창 */ location.reload(); }); await sleep(3000);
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
    check('Tab으로 내 대화가 열리고 넷이 모두 펴진다', r && r.n === 4 && r.per === 4 && r.shown.length === 4 && r.rows === 1 && !r.lasso && r.panes.every((p) => p.live), r && { per: r.per, shown: r.shown, rows: r.rows });
    check('캔버스는 터미널도 읽기 화면도 붙이지 않는다', r.canvasTerms === 0 && r.canvasReads === 0, [r.canvasTerms, r.canvasReads]);
    check('상태: 카드·질문은 내 차례, 작업 중, 작업 완료', r.tiles.map((x) => x.st).join() === 'turn,work,done,turn' && r.tiles[0].top1 && !r.tiles[3].top1, r.tiles.map((x) => [x.st, x.top1]));
    check('단추에는 이름과 한 낱말뿐, 나머지는 도움말에', r.tiles.map((x) => x.text).join() === 'shop-web 내 차례,api-server 작업 중,blog 작업 완료,app-ios 내 차례' && r.tiles.every((x, i) => x.tip.includes(TOLD[i]) && x.tip.includes('제품 / ')) && /list\.js/.test(r.tiles[1].tip) && r.strip.b - r.strip.t <= 40, [r.tiles.map((x) => x.text), r.tiles[1].tip, r.strip]); check('칸 머리는 세션 이름이 먼저', r.panes.every((x) => x.head.startsWith(x.name)), r.panes.map((x) => x.head));
    check('타일과 칸의 자리가 맞는다', r.tiles.every((x, i) => Math.abs(x.box.l - r.panes[i].box.l) <= 2 && Math.abs(x.box.r - r.panes[i].box.r) <= 2), r.tiles.map((x, i) => [x.box.l, r.panes[i].box.l])); await shot('n4-1920');
    const st0 = await sent(); check('열기만 해서는 작업 완료가 꺼지지 않는다', !st0.some((x) => /markSeen|dealt/.test(x[0])), st0); const swN = await page.evaluate(() => { const e = document.querySelector('[data-role=talks-switch]'); return e.innerText.replace(/\s+/g, ' '); }); check('스위치에 내 차례 수와 작업 완료 수', /2 1\b/.test(swN), swN);
    // 끝의 빈 자리: 넘치는 대화에만, 칸 높이의 25%(24~200px)
    const gap = await page.evaluate((q) => { const g = document.querySelector(q + ' [data-role=read-log]'), m = g.querySelector('.rv-room'); g.scrollTop = g.scrollHeight; return { h: m && m.offsetHeight, box: g.clientHeight, over: g.hasAttribute('data-over'), end: g.scrollHeight - g.scrollTop - g.clientHeight }; }, P('blog')); check('대화 끝 아래에 빈 자리가 있다', gap.over && Math.abs(gap.h - Math.min(200, Math.max(24, gap.box * 0.25))) <= 2 && gap.end <= 1, gap); await shot('room-end');
    // 결정 카드
    check('카드가 입력칸 위에 보이고 보기와 권함이 있다', (await page.locator(P('shop-web') + ' [data-role=talk-ask]').innerText()).includes('쿠폰 칸을') && (await page.locator(P('shop-web') + ' [data-action=talk-option]').count()) === 2);
    await page.locator(P('shop-web') + ' [data-action=talk-option]').first().click(); await sleep(500); let s = await sent(); r = await look();
    check('보기를 누르면 답이 가고 카드가 사라진다', s.some((x) => x[0] === 'decision.answer') && r.tiles[0].st !== 'turn', { s, st: r.tiles[0].st });
    // 터미널 질문
    check('터미널 질문은 노란 줄과 "터미널에서 답하기"', !!(await page.$(P('app-ios') + ' [data-action=read-terminal]')));
    await page.click(P('app-ios') + ' [data-action=read-terminal]'); await sleep(2500); r = await look(); check('누르면 그 칸만 터미널이 된다', r.panes[3].term && !r.panes[3].read && r.panes[0].read, r.panes.map((p) => [p.read, p.term])); await page.evaluate((id) => window.__set(id, { background: { n: 2, kinds: ['shell', 'monitor'], items: [], at: Date.now() } }), ids['app-ios']); await sleep(400); check('터미널로 보는 칸의 타일에 "백그라운드 2", 읽기 칸에는 없다', (await page.$$eval('[data-role=talks] [data-role=bg-badge]', (l) => l.map((e) => e.innerText.trim() + '|' + (e.closest('[data-name]') || { dataset: {} }).dataset.name))).join() === '백그라운드 2|app-ios'); await shot('term-answer');
    await page.evaluate((id) => window.__set(id, { state: 'ready', ask: null, turn: { startedAt: Date.now() - 9000, endedAt: Date.now() }, lastAnswerAt: Date.now() }), ids['app-ios']); await sleep(3000); r = await look(); check('질문이 끝나면 읽기로 돌아온다', r.panes[3].read && !r.panes[3].term);
    // 보내기
    await page.fill(TA('api-server'), '느린 쿼리부터 봐줘'); r = await look(); check('쓰던 글은 단추의 도움말에', /쓰던 글/.test(r.tiles[1].tip)); await sent();
    await page.press(TA('api-server'), 'Enter'); await sleep(400); s = (await sent()).filter((x) => x[0] === 'session.send'); r = await look();
    check('Enter로 보내고(from pane) 칸이 빈다', s.length === 1 && s[0][1].from === 'pane' && s[0][1].target[0] === ids['api-server'] && s[0][1].text === '느린 쿼리부터 봐줘' && !s[0][1].steer && r.val === '' && !/쓰던 글/.test(r.tiles[1].tip), s);
    await page.fill(TA('api-server'), '그 파일은 두고'); await page.press(TA('api-server'), 'Control+Enter'); await sleep(400); s = (await sent()).filter((x) => x[0] === 'session.send'); check('Ctrl+Enter는 일하는 중에 바로', s.length === 1 && s[0][1].steer === true, s);
    // 지금 보내기 단추와 대기 글
    const steer = () => page.$$eval('[data-action=talk-steer]', (l) => l.map((e) => e.closest('[data-talk]').dataset.name + '|' + e.innerText.trim() + '|' + e.disabled)); const stops = () => page.$$eval('[data-action=talk-stop]', (l) => l.map((e) => e.closest('[data-talk]').dataset.name)), spot0 = (a) => page.locator(P('api-server') + ' [data-action=' + a + ']').boundingBox(), halts = async () => (await sent()).filter((x) => x[0] === 'session.stopTurn').length;
    await sleep(800); const b0 = await spot0('talk-stop'); check('일하고 칸이 비었으면 보내기 단추가 멈추기, "지금 보내기"는 없다', (await stops()).join() === 'api-server' && !(await steer()).length && !(await page.$(P('api-server') + ' [data-role=read-stop], ' + P('api-server') + ' .rv-stop')), [await stops(), await steer()]);
    await sent(); await page.press(TA('api-server'), 'Enter'); await sleep(200); check('빈 칸의 Enter는 멈추지 않는다', (await halts()) === 0);
    await page.fill(TA('api-server'), '글'); await sleep(200); const b1 = await spot0('talk-send'); check('글을 쓰면 같은 자리의 보내기로, 곁에 "지금 보내기"', !(await stops()).length && (await steer()).join() === 'api-server|지금 보내기|false' && ['x', 'y', 'width', 'height'].every((k) => Math.abs(b0[k] - b1[k]) < 1), [b0, b1, await steer()]);
    await page.locator(P('api-server') + ' [data-action=talk-send]').dblclick(); await sleep(300); s = await sent(); check('보내기를 두 번 눌러도 멈추지 않는다', s.filter((x) => x[0] === 'session.send').length === 1 && !s.some((x) => x[0] === 'session.stopTurn'), s.map((x) => x[0]));
    await page.fill(TA('api-server'), '글'); await page.click(P('api-server') + ' [data-action=talk-menu]'); await sleep(200); await page.click('[data-action=talk-stop-menu]'); await sleep(200); check('글이 있으면 ⋯ 메뉴의 멈추기', (await halts()) === 1 && (await page.inputValue(TA('api-server'))) === '글'); await page.fill(TA('api-server'), ''); await page.evaluate((id) => window.__set(id, { turn: { startedAt: Date.now() - 1000, endedAt: null } }), ids['api-server']); await sleep(1000);
    await page.click(P('api-server') + ' [data-action=talk-stop]'); await sleep(250); const h1 = await page.evaluate((q) => ({ k: document.querySelector(q + ' [data-action=talk-stop]').dataset.k, ph: document.querySelector(q + ' textarea.mt-tk-text').placeholder }), P('api-server')); await sleep(5400); const note = await page.evaluate((q) => { const e = document.querySelector(q + ' [data-role=talk-stop-note]'); return e && e.dataset.k; }, P('api-server')); check('누르면 "멈추는 중", 5초 뒤에도 그대로면 까닭', (await halts()) === 1 && h1.k === 'busy' && /멈추는 중/.test(h1.ph) && note === 'slow', [h1, note]);
    await page.evaluate((id) => window.__set(id, { turn: { startedAt: Date.now() - 1000, endedAt: null } }), ids['api-server']); await sleep(700);
    await page.fill(TA('api-server'), '색인부터 봐줘'); await page.evaluate((id) => { for (const [k, text] of [['q1', '끝나면 시험도 돌려줘'], ['q2', '문서에도 한 줄 적어줘']]) window.__mt.api.emit('delivery', { deliveryId: k, sessionId: id, name: 'api-server', status: 'queued', text, seq: k === 'q1' ? 1 : 2, createdAt: Date.now() }); }, ids['api-server']); await sleep(500); const ql = await page.$$eval('[data-role=talk-queue] > div', (l) => l.map((e) => e.innerText.replace(/\s+/g, ' ').trim())); await shot('steer-queue');
    check('대기 글이 그 칸에 차례로, 지금 보내기와 취소', ql.join('/') === '끝나면 시험도 돌려줘 지금 보내기 취소/문서에도 한 줄 적어줘 지금 보내기 취소', ql); await page.click('[data-delivery=q2] [data-action=delivery-now]'); await page.click('[data-delivery=q1] [data-action=delivery-cancel]'); await page.click(P('api-server') + ' [data-action=talk-steer]'); await sleep(400); s = await sent(); check('세 단추가 저마다의 일을 한다', s.some((x) => x[0] === 'delivery.now' && x[1].deliveryId === 'q2') && s.some((x) => x[0] === 'delivery.cancel' && x[1].deliveryId === 'q1') && s.some((x) => x[0] === 'session.send' && x[1].steer === true && x[1].text === '색인부터 봐줘'), s.map((x) => x[0])); await page.evaluate((id) => { for (const k of ['q1', 'q2']) window.__mt.api.emit('delivery', { deliveryId: k, sessionId: id, status: 'cancelled' }); }, ids['api-server']);
    await page.focus(TA('api-server')); await page.keyboard.type('첫 줄'); await page.keyboard.press('Shift+Enter'); await page.keyboard.type('둘째 줄'); r = await look(); check('Shift+Enter는 줄바꿈', r.val === '첫 줄\n둘째 줄', r.val); await page.fill(TA('api-server'), '');
    // 작업 완료는 보거나 누르는 것으로 꺼지지 않고 "확인"으로 꺼진다
    await sent(); await page.click(TA('blog')); await sleep(300); r = await look(); s = await sent(); check('누르면 봤음만 가고 작업 완료는 남는다', s.some((x) => x[0] === 'session.markSeen') && !s.some((x) => x[0] === 'session.dealt') && r.tiles[2].st === 'done', r.tiles[2].st); await page.click(P('blog') + ' [data-action=talk-ok]'); await sleep(300); r = await look(); s = await sent(); check('"확인"을 누르면 꺼진다', s.some((x) => x[0] === 'session.dealt' && x[1].session === ids.blog) && r.tiles[2].st === 'idle' && !(await page.$(P('blog') + ' [data-action=talk-ok]')), r.tiles[2].st);
    await fit([1440, 810]); await sleep(1200); r = await look(); check('1440에서도 넷이 모두 보인다(칸 360)', r.per === 4 && r.shown.length === 4 && r.wide <= 0, { per: r.per, w: r.panes[0].box.w, wide: r.wide }); await shot('n4-1440');

    // 셋, 다섯, 아홉, 열여섯: 폭마다, 사이드바를 여닫고
    const ALIGN = (r) => !r.lasso ? r.tiles.length === r.shown.length : r.held.join() === r.shown.join() && r.shown.length === r.per, bar = async (on) => { if ((await side()) !== on) { await page.click('[data-role=sessions-pill]'); await sleep(900); } };
    for (const [n, size, sb] of [[3, [1920, 1080]], [5, [1920, 1080]], [9, [1920, 1080]], [16, [1920, 1080]], [9, [1920, 1080], true], [5, [1440, 810]], [9, [1440, 810]], [16, [1440, 810]], [4, [1440, 810], true], [9, [1440, 810], true], [16, [1440, 810], true], [9, [2560, 1300]], [16, [2560, 1300]], [24, [1920, 1080]], [24, [1440, 810]], [24, [1440, 810], true], [24, [2560, 1300]]]) {
      stars(ids, n); await fit(size); await bar(!!sb); await page.evaluate((id) => window.__set(id, { unseen: true, doneAt: Date.now() }), ids['docs-site']); await sleep(1500); r = await look(); const at = `${n}개 ${size[0]}${sb ? ' 사이드바' : ''}`;
      check(at + ': 칸은 넷까지, 올가미 안의 단추가 아래 칸과 같은 차례', r.n === n && r.per === Math.min(n, 4) && ALIGN(r) && r.wide <= 0 && r.rows <= (n > 16 ? 3 : 2) && (n !== 24 || size[0] !== 1920 || (r.rows === 3 && r.tiles.every((x) => !x.cut))), { per: r.per, rows: r.rows, w: r.panes[0].box.w, tile: r.tiles[0].box.w, strip: r.strip.b - r.strip.t, held: r.held, shown: r.shown, cut: r.tiles.filter((x) => x.cut).map((x) => x.name) });
      check(at + ': 살려 두는 칸은 보이는 칸과 양옆 하나씩', r.live.length <= r.per + 2 && r.shown.every((x) => r.live.includes(x)), r.live); await shot('n' + n + '-' + size[0] + (sb ? '-side' : ''));
    }
    // 사이드바와 같은 차례
    stars(ids, 16); await fit([1440, 810]); await bar(true); await sleep(1500); const rowsIn = () => page.$$eval('[data-role=sidebar] [data-session]', (l) => [...new Set(l.map((e) => e.dataset.name).filter(Boolean))]); const sideNames = (await rowsIn()).filter((x) => NAMES.includes(x)); r = await look();
    check('차례는 사이드바와 같다', sideNames.length >= 8 && sideNames.join() === r.tiles.map((x) => x.name).filter((x) => sideNames.includes(x)).join(), [sideNames, r.tiles.map((x) => x.name)]); { const DN = r.tiles.filter((x) => x.st === 'done').map((x) => x.name).find((x) => sideNames.includes(x)), dots = () => page.evaluate((dn) => Object.fromEntries([dn, 'design'].map((n) => { const e = document.querySelector('[data-role=sidebar] [data-session][data-name="' + n + '"]'); return [n, e && e.classList.contains('unseen')]; })), DN), d0 = await dots(); await page.evaluate(([a, b]) => { window.__set(a, { unseen: false }); window.__set(b, { unseen: true }); }, [ids[DN], ids.design]); await sleep(400); const d1 = await dots(); await page.evaluate((id) => window.__set(id, { unseen: false }), ids.design); check('사이드바의 점은 ★면 보기가 아니라 작업 완료를 따른다', !!DN && d1[DN] === true && d1.design === false, [DN, d0, d1]); } check('그룹이 바뀌는 곳에 줄이 있다', r.tiles.filter((x) => x.sep).map((x) => x.name).join() === 'infra,search', r.tiles.filter((x) => x.sep).map((x) => x.name));
    await bar(false); await fit([1920, 1080]); await sleep(1200); await page.click(T('app-ios')); await sleep(900); await page.keyboard.type('쓰던 글'); const G = call('group.list').groups.find((g) => g.name === '실험'); call('group.order', { group: G.id, index: 0 }); await sleep(1300); r = await look(); await shot('regrouped');
    check('사이드바에서 그룹을 옮기면 곧바로 따라오고, 초점·쓰던 글·올가미가 그 세션에 남는다', r.tiles[0].name === 'search' && r.typing === 'app-ios' && r.val === '쓰던 글' && r.held.includes('app-ios') && ALIGN(r), { first: r.tiles[0].name, typing: r.typing, val: r.val, held: r.held }); await page.fill(TA('app-ios'), ''); call('group.order', { group: G.id, index: 2 }); await sleep(900);
    r = await look(); check('묻는 말로 끝난 답도 작업 완료다(질문 확인 중은 없다)', r.tiles[9].st === 'done' && r.tiles[9].text === 'search 작업 완료' && !/질문 확인/.test(await page.evaluate(() => document.querySelector('[data-role=talks]').innerText)), r.tiles[9]);
    // 올가미(1920, 열여섯: 여덟씩 두 줄)
    await page.click(T('shop-web')); await sleep(900); await blur(); await sent(); r = await look(); const per = r.per; check('첫 단추를 누르면 첫 칸이 보인다', r.at === 0 && r.tiles[0].on && r.panes[0].on, r.at);
    const grip = async (name, to, up = true) => { const x = await page.locator(T(name)).boundingBox(), y = await page.locator(T(to)).boundingBox(), mid = (b) => [b.x + b.width / 2, b.y + b.height / 2]; await page.mouse.move(...mid(x)); await page.mouse.down(); await page.mouse.move(mid(x)[0] + 9, mid(x)[1], { steps: 2 }); await page.mouse.move(mid(y)[0] + 25, mid(y)[1] + 3, { steps: 10 }); if (up) { await page.mouse.up(); } };
    await grip('api-server', 'infra', false); await sleep(300); r = await look(); await shot('lasso-held'); const bigNames = () => page.evaluate(() => { const e = document.querySelector('[data-role=talks]'), v = document.querySelector('[data-role=talks-view]').getBoundingClientRect(); return { on: e.dataset.names || null, big: [...document.querySelectorAll('.mt-tk-big b')].filter((b) => { const x = b.getBoundingClientRect(); return x.width && x.right > v.left && x.left < v.right; }).map((b) => ({ t: b.textContent, px: parseFloat(getComputedStyle(b).fontSize) })) }; });
    const along = () => r.tiles.slice(0, 8).map((x, i) => { const p = r.panes.find((y) => y.name === x.name); return (x.box.l - r.lasso.l) / ((r.tiles[1].box.l - r.tiles[0].box.l) || 1) - (p.box.l - r.view.l) / p.box.w; }), nm1 = await bigNames(), sl0 = await sent();
    check('끄는 동안 아래 칸이 틀과 1:1로 함께 움직인다', r.at === 0 && r.lasso.l > r.tiles[3].box.l && along().every((d) => Math.abs(d) < 0.04), { lasso: r.lasso, d: along().map((d) => +d.toFixed(3)) }); check('칸마다 세션 이름이 크게 뜬다', nm1.on === 'on' && nm1.big.length >= 4 && nm1.big.every((x) => x.px >= 38), nm1); check('끄는 동안은 본 것이 아니다', !sl0.some((x) => /markSeen|dealt/.test(x[0])), sl0.map((x) => x[0]));
    await page.mouse.up(); await sleep(90); await shot('lasso-glide'); await sleep(900); r = await look(); check('놓으면 가까운 자리에 붙고 칸이 그리로 간다. 초점은 보이는 칸으로', r.at === 3 && ALIGN(r) && r.held[0] === 'app-ios' && !(await bigNames()).on && r.held.includes(r.tiles.find((x) => x.on).name), { at: r.at, held: r.held, on: r.tiles.find((x) => x.on).name });
    { // 줄은 손이 다른 줄의 단추로 들어갈 때 한 번에 바뀐다. 그동안에도 옆은 손을 따라온다
      const b0 = await page.locator(T('infra')).boundingBox(), x0 = b0.x + b0.width / 2, y0 = b0.y + b0.height / 2, pos = () => page.evaluate(() => { const v = document.querySelector('[data-role=talks-view]'); return { x: v.scrollLeft / (v.clientWidth / 4), y: v.scrollTop / v.clientHeight }; });
      const watch = () => page.evaluate(() => { const v = document.querySelector('[data-role=talks-view]'), t0 = performance.now(); window.__ys = []; const f = () => { window.__ys.push([performance.now() - t0, v.scrollTop / v.clientHeight, v.scrollLeft / (v.clientWidth / 4)]); if (performance.now() - t0 < 700) requestAnimationFrame(f); }; requestAnimationFrame(f); });
      await page.mouse.move(x0, y0); await page.mouse.down(); await page.mouse.move(x0 - 9, y0, { steps: 2 }); await page.mouse.move(x0 - b0.width * 0.6, y0 + b0.height * 0.45, { steps: 6 }); await sleep(300); const p1 = await pos();
      check('같은 줄 안에서는 위아래로 끌어도 줄 사이에 서지 않는다', Math.abs(p1.y) < 0.01 && Math.abs(p1.x - 2.4) < 0.1, p1);
      await page.mouse.move(x0 - b0.width * 0.6, y0 + b0.height * 0.55); await sleep(300); const p2 = await pos(); check('줄의 경계를 조금 넘어서는 바뀌지 않는다', Math.abs(p2.y) < 0.01, p2);
      await watch(); await page.mouse.move(x0 - b0.width * 0.6, y0 + b0.height * 0.95); for (let i = 1; i <= 8; i++) { await page.mouse.move(x0 - b0.width * (0.6 + 0.05 * i), y0 + b0.height * 0.95); await sleep(12); } await sleep(750);
      const ys = await page.evaluate(() => window.__ys), i0 = ys.findIndex((a) => a[1] > 0.002), i1 = ys.findIndex((a) => a[1] > 0.998), ms = i0 > 0 && i1 > 0 ? ys[i1][0] - ys[i0 - 1][0] : null, mid = ys.slice(i0, i1), p3 = await pos();
      check('다른 줄의 단추로 들어가면 짧게 한 번에 옮겨 간다', ms != null && ms > 100 && ms < 260 && ys.every((a, i) => !i || a[1] >= ys[i - 1][1] - 0.001) && Math.abs(p3.y - 1) < 0.002, { ms, frames: mid.length, p3 }); check('옮겨 가는 동안에도 옆은 손을 따라온다', mid.length > 3 && mid[mid.length - 1][2] < mid[0][2] - 0.05 && Math.abs(p3.x - 2) < 0.1, [mid[0], mid[mid.length - 1], p3]);
      await page.keyboard.press('Escape'); await page.mouse.up(); await sleep(900); r = await look(); check('되돌린 자리는 첫 줄이다', r.at === 3 && ALIGN(r), r.at);
    }
    await grip('infra', 'landing-pages'); await sleep(1000); r = await look(); check('아래 줄로도 옮긴다', r.at === 12 && ALIGN(r) && r.lasso.t > r.strip.t + 20, { at: r.at, held: r.held }); await shot('lasso-row2');
    await grip('admin-console', 'analytics'); await sleep(900); r = await look(); check('마지막 단추에서 멈춘다', r.at === 12 && ALIGN(r), r.at); await grip('admin-console', 'shop-web', false); await page.keyboard.press('Escape'); await page.mouse.up(); await sleep(900); r = await look(); check('Esc는 옮기던 것을 되돌린다', r.at === 12 && ALIGN(r) && !(await bigNames()).on, r.at);
    await page.click(T('payments')); await sleep(560); r = await look(); check('밖의 단추를 누르면 그 칸의 테두리가 잠깐 굵어진다', r.panes.find((p) => p.name === 'payments').flash); await shot('flash'); await sleep(1500); r = await look(); check('가장 조금 움직이고, 테두리는 돌아온다', r.at === 8 && r.tiles[8].on && r.panes[8].on && !r.panes[8].flash && r.typing === 'payments', { at: r.at, typing: r.typing });
    await page.click(T('labs')); await sleep(600); r = await look(); check('안의 단추를 누르면 초점만 옮긴다', r.at === 8 && r.typing === 'labs', { at: r.at, typing: r.typing });
    // 화살표: 줄 끝에서 다음 줄로
    await page.click(T('docs-site')); await sleep(1000); await blur(); await page.keyboard.press('ArrowRight'); await sleep(900); r = await look(); check('→는 줄 끝에서 다음 줄로', r.tiles[8].on && r.at === 8 && ALIGN(r), { at: r.at }); await page.keyboard.press('ArrowLeft'); await sleep(900); r = await look(); check('←는 앞 줄로', r.tiles[7].on && r.at === 4, { at: r.at });
    await page.click(T('shop-web')); await sleep(900); await blur(); for (let i = 0; i < per; i++) { await page.keyboard.press('ArrowRight'); await sleep(60); } await sleep(900); r = await look(); check('→를 칸 수만큼 누르면 한 칸 밀린다', r.at === 1 && r.tiles[per].on, { at: r.at, on: r.tiles.findIndex((x) => x.on) });
    await page.keyboard.type('a'); await sleep(200); r = await look(); check('칸 밖에서 친 글자는 초점 칸의 입력칸으로 간다', r.typing === NAMES[per] && r.val === 'a', [r.typing, r.val]);
    await page.keyboard.press('ArrowRight'); await sleep(700); r = await look(); check('글이 있으면 →는 커서를 옮긴다', r.typing === NAMES[per]);
    await page.keyboard.press('Alt+ArrowRight'); await sleep(900); r = await look(); check('Alt+→는 글이 있어도 옮기고 입력칸을 따라간다', r.typing === NAMES[per + 1] && r.at === 2, [r.typing, r.at]); await page.fill(TA(NAMES[per]), '');
    await page.click(T('shop-web')); await sleep(900); await blur(); const box = r.view; await page.mouse.move(box.l + 300, box.t + 400); await page.keyboard.down('Shift'); await page.mouse.wheel(0, 120); await sleep(60); await page.mouse.wheel(0, 120); await page.keyboard.up('Shift'); await sleep(1200); r = await look();
    check('Shift+휠은 민 쪽 칸에 붙고 올가미가 따라온다', r.at >= 1 && ALIGN(r) && r.panes[r.at].box.l === r.view.l, { at: r.at, l: r.panes[r.at].box.l });
    const hd = await page.locator(P(NAMES[r.at + 1]) + ' .mt-tk-ph .nm').boundingBox(), from = r.at; await page.mouse.move(hd.x + 10, hd.y + 8); await page.mouse.down(); await page.mouse.move(hd.x - 260, hd.y + 10, { steps: 8 }); await page.mouse.up(); await sleep(900); r = await look(); check('칸 머리를 끌어도 밀리지 않고, 누른 칸이 초점이다', r.at === from && r.panes[from + 1].on, { from, at: r.at });
    // 읽기 | 터미널
    check('내 대화에도 읽기 | 터미널이 있고 처음은 읽기다(캔버스는 터미널)', r.face === 'read', r.face); await page.click('[data-role=face-all] [data-action=face-term]'); await sleep(3000); r = await look(); await shot('all-term'); const up = (l) => l.filter((x) => !['infra', 'mailer'].includes(x)); check('바꾸면 보이는 칸만 터미널로 붙는다(절전 중인 칸은 빼고)', r.face === 'term' && r.terms >= 3 && r.panes.filter((p) => p.term).map((p) => p.name).join() === up(r.shown).join(), { terms: r.terms, on: r.panes.filter((p) => p.term).map((p) => p.name) });
    const NM = r.shown[1], T0 = r.terms; await page.locator(P(NM) + ' [data-action=talk-menu]').click(); await page.click('[data-role=talk-menu] [data-action=talk-face]'); await sleep(900); r = await look(); check('한 칸만 읽기로', r.terms === T0 - 1 && r.panes.find((p) => p.name === NM).read, r.terms); await page.click(T('analytics')); await sleep(2500); r = await look(); check('떠난 칸의 터미널은 놓는다', r.at === 12 && r.terms === 4 && ALIGN(r), { at: r.at, terms: r.terms }); await page.reload(); await sleep(3500); await fake(); await sleep(2500); r = await look(); check('다시 읽어도 터미널로 남는다', r && r.face === 'term' && r.terms >= 1, r && [r.face, r.terms]); await page.click('[data-role=face-all] [data-action=face-read]'); await sleep(1500); r = await look(); check('읽기로 되돌리면 터미널이 모두 내려간다', r.terms === 0, r.terms);
    // 스물넷: 세 줄. 올가미가 줄마다 다니고 화살표가 이어진다
    stars(ids, 24); await sleep(1500); await page.click(T('shop-web')); await sleep(900); await grip('shop-web', 'qa-board'); await sleep(1100); r = await look(); check('스물넷: 셋째 줄 끝까지 옮긴다', r.rows === 3 && r.at === 20 && ALIGN(r), { rows: r.rows, at: r.at, held: r.held }); await shot('lasso-row3');
    await page.click(T('analytics')); await sleep(1100); await blur(); await page.keyboard.press('ArrowRight'); await sleep(1000); r = await look(); check('→는 둘째 줄 끝에서 셋째 줄로', r.at === 16 && r.tiles[16].on && ALIGN(r), { at: r.at }); call('session.channel', { session: ids['billing-sync'], on: false }); await sleep(1200); r = await look(); check('보던 대화를 빼도 보던 자리에 머문다', r.at === 16 && r.tiles.length === 23 && ALIGN(r), { at: r.at, n: r.tiles.length }); call('session.channel', { session: ids['billing-sync'], on: true }); await sleep(900); await page.click(T('shop-web'), { button: 'right' }); await sleep(300); const mb = await page.evaluate(() => { const b = document.querySelector('[data-role=talk-menu]').getBoundingClientRect(); return [Math.round(b.left), Math.round(b.right), innerWidth]; }); check('왼쪽 끝 타일의 메뉴가 잘리지 않는다', mb[0] >= 0 && mb[1] <= mb[2], mb); await page.keyboard.press('Escape'); await sleep(200); await page.click(T('shop-web')); await sleep(900);
    // 스물넷까지
    await page.click('[data-action=talks-add]'); await sleep(300); const cnt = await page.locator('[data-role=talks-count]').innerText(); let full = ''; try { call('session.channel', { session: ids[SPARE], on: true }); } catch (e) { full = String(e.stdout || '') + String(e.stderr || e.message); } check('스물넷이면 24/24이고 더 켜지지 않는다', cnt === '24/24' && /24/.test(full) && !call('session.list').find((x) => x.name === SPARE).channel, [cnt, full.slice(0, 200)]); await page.keyboard.press('Escape');
    // 글을 쓰는 중에 다른 기기에서 ★를 켜도 초점이 그대로다
    stars(ids, 12); await sleep(1500); const nx = 'blog'; await page.click(T(nx)); await sleep(900); await page.click(TA(nx)); await page.keyboard.type('쓰는'); call('session.channel', { session: ids[SPARE], on: true }); await sleep(1300); await page.keyboard.type(' 중'); r = await look(); check('밖에서 ★가 더해져도 쓰던 칸에 그대로 있다', r.n === 13 && r.typing === nx && r.val === '쓰는 중', [r.n, r.typing, r.val]); await page.fill(TA(nx), ''); call('session.channel', { session: ids[SPARE], on: false }); await sleep(900);
    // 하위 작업 중: 판이 실은 hold로 켜지고 꺼진다(여기서는 하위의 상태에 맞춰 꾸민다. 셈은 backend/test/session-hold.test.mjs)
    const W = (state, more) => page.evaluate(([id, up, st, m]) => { const b = m.branch || { child: true, parentSessionId: up }, p = b.child ? b.parentSessionId : null; window.__set(id, { state: st, branch: b, ...m }); if (window.__boss && window.__boss !== p) window.__set(window.__boss, { hold: null }); window.__boss = p; if (p) window.__set(p, { hold: st === 'working' ? { k: 'crew', n: 1 } : null }); }, [ids[SPARE], ids['design'], state, more || {}]); await W('working'); await sleep(500); r = await look(); const cw = r.tiles.find((x) => x.name === 'design'); await shot('crew'); check('쉬는 세션의 하위가 일하면 "하위 작업 중", 수는 도움말에', cw.st === 'crew' && /하위 작업 중/.test(cw.text) && /1개/.test(cw.tip) && !cw.cut, cw);
    await page.evaluate((id) => window.__set(id, { doneAt: Date.now() }), ids['design']); await sleep(300); r = await look(); const cwA = r.tiles.find((x) => x.name === 'design').st, tone = await page.evaluate(() => { const c = (n) => getComputedStyle(document.querySelector('[data-role=talk-tile][data-state=' + n + '] .w')).color; return [c('crew'), c('work')]; }); await W('ready'); await sleep(300); r = await look(); check('하위 작업 중이 작업 완료보다 먼저고, 하위가 끝나면 작업 완료. 글씨 색은 작업 중과 같다', cwA === 'crew' && r.tiles.find((x) => x.name === 'design').st === 'done' && tone[0] === tone[1], [cwA, tone]); await page.evaluate((id) => window.__set(id, { doneAt: null }), ids['design']); await W('working');
    { // 대기열의 글 → 다음 턴 → 끝: 사이에 연보라가 없다. 예약과 한도는 조용한 색, 남은 시간
      const set = (x) => page.evaluate(([id, v]) => window.__set(id, v), [ids['design'], x]), of = async () => (await look()).tiles.find((x) => x.name === 'design'), seen = []; const at = Date.now();
      for (const x of [{ state: 'working', doneAt: null, hold: null }, { state: 'ready', hold: { k: 'work', why: 'queue' } }, { state: 'working', hold: null }, { state: 'ready', hold: { k: 'crew', n: 2 } }, { state: 'ready', hold: null, doneAt: at }]) { await set(x); await sleep(250); seen.push((await of()).st); }
      check('대기 글이 남은 동안은 작업 완료가 아니다', seen.join() === 'work,work,work,crew,done', seen); await set({ doneAt: null, hold: { k: 'sched', until: Date.now() + 12 * 60000 } }); await sleep(250); const a = await of(); await set({ state: 'error', error: { type: 'rate_limit', message: 'x' }, hold: { k: 'limit', until: Date.now() + 130 * 60000 } }); await sleep(250); const c = await of(), tone = await page.evaluate((q) => getComputedStyle(document.querySelector(q + ' .w')).color, T('design')); await shot('waits');
      check('예약 대기 중과 한도 대기 중: 남은 시간은 도움말에, 노랑이 아니다', a.st === 'sched' && /예약 대기 중/.test(a.text) && /1[12]분 뒤/.test(a.tip) && c.st === 'limit' && /한도 대기 중/.test(c.text) && /2시간 뒤/.test(c.tip) && !c.top1, [a.text, a.tip, c.text, c.tip, tone]); await set({ state: 'ready', error: null, hold: null, doneAt: null });
    }
    for (const n of [9, 16]) { const who = n === 9 ? 'data-pipe' : 'partner-portal'; stars(ids, n); await sleep(1200); await page.evaluate((id) => window.__set(id, { state: 'ready', unseen: false, doneAt: null, ask: null }), ids[who]); await W('working', { branch: { child: true, parentSessionId: ids[who] } }); await sleep(500);
      const room = await page.evaluate((x) => { const e = document.querySelector('[data-role=talk-tile][data-name="' + x + '"]'), nm = e.querySelector('.nm'), w = e.querySelector('.w'); return { st: e.dataset.state, w: e.offsetWidth, vw: innerWidth, name: nm.scrollWidth <= nm.clientWidth + 1, word: w.textContent, same: Math.abs(w.getBoundingClientRect().top - nm.getBoundingClientRect().top) < 8 }; }, who); await shot('crew-' + n); check(n + '개에서 긴 상태 말도 이름을 줄이지 않는다', room.st === 'crew' && room.name, room); log('자리 ' + JSON.stringify(room)); }
    stars(ids, 12); await sleep(1200); await W('waiting', { askRoute: { parent: ids['design'], escalated: false } }); await sleep(300); r = await look(); const cw2 = r.tiles.find((x) => x.name === 'design').st; await W('working', { branch: { child: false, parentSessionId: null } }); await sleep(300); r = await look(); const cw3 = r.tiles.find((x) => x.name === 'design').st; check('하위가 멈추거나 동료이면 꺼진다', cw2 === 'idle' && cw3 === 'idle', [cw2, cw3]); await W('ready');
    // 오류와 카드가 함께 있으면 둘 다 보이고, 계속하기는 카드의 답이 아니다
    await page.evaluate(([id, c]) => { window.__set(id, { state: 'error', error: { message: 'API 오류' } }); window.__cards([c]); }, [ids[nx], CARD(ids[nx], nx)]); await sleep(700); await sent(); const two = await page.evaluate((q) => [...document.querySelectorAll(q + ' [data-role=talk-ask]')].map((e) => e.dataset.why), P(nx)); await shot('error-card'); await page.click(P(nx) + ' [data-action=talk-go-on]'); await sleep(300); s = (await sent()).filter((x) => x[0] === 'session.send');
    check('오류와 카드가 함께 보이고 계속하기는 칸에서 친 글이 아니다', two.join() === 'error,card' && s.length === 1 && !s[0][1].from, [two, s]); await page.evaluate(([id, x, c]) => { window.__set(id, { error: null, ...x }); window.__cards([c]); }, [ids[nx], STATE(NAMES.indexOf(nx)), CARD(ids['shop-web'], 'shop-web')]); await sleep(500);
    // 봤음은 키로 와서 1초, 작업 완료는 남는다
    await page.click(T('infra')); await sleep(900); await blur(); await page.evaluate((id) => window.__set(id, { unseen: true, doneAt: Date.now() }), ids.design); await sent(); await page.keyboard.press('ArrowRight'); await sleep(500); s = await sent(); await sleep(1300); const s2 = await sent();
    r = await look(); check('키로 와서 1초 머물면 봤음이고 작업 완료는 남는다', r.tiles.find((x) => x.name === 'design').st === 'done' && !s.some((x) => x[0] === 'session.markSeen') && s2.some((x) => x[0] === 'session.markSeen' && (x[1].session || x[1].sessionId) === ids.design), [s, s2]);
    // 쓰던 글과 읽던 자리
    await page.click(T('shop-web')); await sleep(1200); await page.fill(TA('shop-web'), '쓰다 만 글');
    const top = () => page.evaluate((q) => { const g = document.querySelector(q + ' [data-role=read-log]'); if (!g) return null; const t = g.getBoundingClientRect().top; const k = [...g.querySelectorAll('[data-role=read-me]')].map((x) => [x.textContent.slice(0, 20), Math.round(x.getBoundingClientRect().top - t)]); return { k: k.find((x) => x[1] > -40), end: Math.round(g.scrollHeight - g.scrollTop - g.clientHeight) }; }, P('shop-web'));
    await page.evaluate((q) => { const g = document.querySelector(q + ' [data-role=read-log]'); g.scrollTop = g.scrollHeight / 2; }, P('shop-web')); await sleep(500); const t0 = await top();
    await page.click(T('labs')); await sleep(1200); r = await look(); check('멀어진 칸은 내려간다', !r.panes[0].live && !r.panes[0].read && /쓰던 글/.test(r.tiles[0].tip), r.live);
    await page.click(T('shop-web')); await sleep(1800); const t1 = await top(); check('돌아오면 읽던 자리다', t0.k && t1.k && t1.k[0] === t0.k[0] && Math.abs(t1.k[1] - t0.k[1]) <= 3 && t1.end > 50, { t0, t1 });
    check('쓰던 글도 그대로다', (await page.inputValue(TA('shop-web'))) === '쓰다 만 글'); check('"아래로" 단추가 보인다', !!(await page.$(P('shop-web') + ' [data-action=read-down]'))); await shot('n12-reading');
    await page.focus(TA('shop-web')); await page.keyboard.press('Tab'); await sleep(1500); check('Tab으로 캔버스에 돌아오고 카드가 다시 붙는다', !(await look()) && (await page.$$('.mt-canvas .xterm')).length >= 0); await shot('back-canvas');
    await page.keyboard.press('Tab'); await sleep(2000); const t2 = await top(); check('캔버스에 갔다 와도 글과 자리가 남는다', (await page.inputValue(TA('shop-web'))) === '쓰다 만 글' && t2.k && t2.k[0] === t0.k[0] && Math.abs(t2.k[1] - t0.k[1]) <= 3, t2);
    await page.click(P('shop-web') + ' [data-action=read-down]'); await sleep(400); check('"아래로"를 누르면 끝이다', (await top()).end <= 60);
    await sleep(500); await page.reload(); await sleep(3500); await fake(); await sleep(2000); r = await look(); check('다시 읽어도 화면과 쓰던 글이 남는다', r && /쓰던 글/.test(r.tiles[0].tip) && (await page.inputValue(TA('shop-web'))) === '쓰다 만 글', r && r.tiles[0]); await page.fill(TA('shop-web'), '');
    // 더하기와 빼기
    await page.click('[data-action=talks-add]'); await sleep(300); await shot('picker'); await page.fill('[data-field=talks-search]', 'spa'); await sleep(200); const cand = await page.$$('[data-action=talks-pick]'); check('셸은 고를 것에 없다', cand.length === 0, cand.length); await page.keyboard.press('Escape'); await sleep(200); await page.click(T('blog')); await sleep(900);
    await page.locator(P('blog') + ' [data-action=talk-menu]').click().catch(() => {}); await sleep(200); await shot('menu'); await page.click('[data-role=talk-menu] [data-action=talk-out]'); await sleep(1000); r = await look(); check('내 대화에서 빼면 ★도 꺼진다', r.n === 11 && !r.tiles.some((x) => x.name === 'blog') && !call('session.list').find((x) => x.name === 'blog').channel, r.n);
    await page.click('[data-action=talks-add]'); await sleep(300); await page.click('[data-action=talks-pick][data-name=blog]'); await sleep(1500); r = await look(); check('더하면 제자리에 서고 그리로 간다', r.n === 12 && r.tiles[2].name === 'blog' && r.shown.includes('blog') && r.tiles[2].on, { at: r.at, shown: r.shown }); await page.keyboard.press('Escape');
    // 하나와 없음
    stars(ids, 1); await sleep(1500); r = await look(); check('하나면 한 칸이 꽉 찬다', r.n === 1 && r.per === 1 && r.panes[0].box.w === 1920, r.panes[0].box); await shot('n1-1920'); await fit([1440, 810]); await sleep(900); await shot('n1-1440');
    stars(ids, 0); await sleep(1000); check('없으면 고르라고 말한다', !!(await page.$('[data-role=talks-empty]'))); await shot('n0'); await page.click('[data-action=talks-add-first]'); await sleep(300); check('빈 화면의 단추가 고르기를 연다', !!(await page.$('[data-role=talks-picker]'))); await page.keyboard.press('Escape');
    stars(ids, 9); await fit([1440, 810]); call('settings.set', { key: 'language', value: 'en' }); await sleep(2000); r = await look(); check('영어 아홉 1440: 이름이 잘리지 않는다', r.tiles.every((x) => !x.cut), r.tiles.filter((x) => x.cut).map((x) => x.name)); await shot('n9-en'); stars(ids, 16); await sleep(1500); await shot('n16-en'); await fit([1920, 1080]); await sleep(1500); r = await look(); await shot('n16-en-1920'); check('영어 열여섯 1920: 이름이 잘리지 않는다', r.tiles.every((x) => !x.cut), r.tiles.filter((x) => x.cut).map((x) => x.name)); call('settings.set', { key: 'language', value: 'ko' });
    check('페이지 오류 없음', !errs.length, errs);
  } finally { await closeApp(app); }
}
// 미리보기 그림과 끌기의 프레임(검사 없음): look [pc|step|phone]. step: 줄을 옮겨 가는 중간, 예약·한도 대기 중, 줄 옮기기만의 프레임. 그림은 experiments/my-talks-impl/look/
// 상태: 내 차례 하나, 작업 완료 여럿, 하위 작업 중 하나, 쉬는 것과 자는 것
const LOOKS = (i) => ({ ...STATE(i), waitingSince: null, ask: null, error: null, ...[{ state: 'waiting', turn: { startedAt: NOW - 9 * MIN, endedAt: null } }, null, null, fin(4), idle(3), idle(55), fin(35), null, null, null, null, null][i % 12], ...(i > 0 && i % 12 === 0 ? idle(70) : i === 0 ? { ...idle(12) } : null) });
async function lookPc() {
  const dir = path.join(OUT, 'look'); fs.mkdirSync(dir, { recursive: true });
  const ids = idsOf(), rd = reader(ids); stars(ids, 9); call('settings.set', { key: 'cardFace', value: 'term' }); call('settings.set', { key: 'language', value: 'ko' });
  const { app, page, errs, fit } = await openWin([1920, 1080]);
  try {
    await page.exposeFunction('__read', (p) => rd.read(p)); await page.evaluate(() => { sessionStorage.removeItem('mt.talksOpen'); localStorage.removeItem('mt.talkDrafts'); localStorage.removeItem('mt.talkFace'); location.reload(); }); await sleep(3000);
    await page.evaluate(FAKE, { patch: Object.fromEntries(NAMES.map((n, i) => [ids[n], LOOKS(i)])), cards: [CARD(ids['shop-web'], 'shop-web')] }); await sleep(600);
    await page.evaluate(([id, up]) => { window.__set(id, { kind: 'claude', state: 'working', branch: { child: true, parentSessionId: up } }); window.__set(up, { hold: { k: 'crew', n: 1 } }); }, [ids[SPARE], ids.infra]);
    const shot = (f) => page.screenshot({ path: path.join(dir, f + '.png') }), bar = async (on) => { const now = await page.evaluate(() => { const e = document.querySelector('[data-role=sidebar]'), b = e && e.getBoundingClientRect(); return !!b && b.width > 100 && b.right > 50; }); if (now !== on) { await page.click('[data-role=sessions-pill]'); await sleep(900); } };
    const mid = async (n) => { const b = await page.locator(T(n)).boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2, w: b.width, h: b.height }; }, go = async (n) => { await page.click(T(n)); await sleep(1700); };
    // 올가미를 잡아 dx칸, dy줄 옮긴 채로
    const hold = async (n, dx, dy) => { const a = await mid(n); await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(a.x + a.w * dx, a.y + 34 * dy, { steps: 14 }); await sleep(700); return a; }, drop = async () => { await page.keyboard.press('Escape'); await page.mouse.up(); await sleep(900); };
    if (process.argv[3] === 'step') {
      await page.keyboard.press('Tab'); await sleep(2500);
      await page.evaluate((x) => { for (const [id, v] of x) window.__set(id, v); }, [[ids.blog, { ...idle(3), doneAt: null, unseen: false, hold: { k: 'sched', until: Date.now() + 12 * MIN } }], [ids['api-server'], { ...idle(3), doing: null, doneAt: null, hold: { k: 'work', why: 'queue' } }], [ids['app-ios'], { ...idle(6), state: 'error', error: { type: 'rate_limit', message: "You've hit your session limit" }, doneAt: null, unseen: false, hold: { k: 'limit', until: Date.now() + 130 * MIN } }]]); await go('shop-web'); await shot('waits');
      stars(ids, 24); await sleep(1800); await go('shop-web'); const a = await mid('shop-web'), rh = await page.evaluate(() => { const e = document.querySelector('[data-role=talks-strip]'); return e.clientHeight / +e.dataset.rows; });
      // 중간: 줄을 옮기기 시작한 뒤 프레임을 몇 번만 주고 멈춰 찍는다
      await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(a.x + a.w * 2.3, a.y, { steps: 12 }); await sleep(300);
      await page.evaluate(() => { const raf = window.requestAnimationFrame.bind(window), v = document.querySelector('[data-role=talks-view]'); window.__raf0 = raf; window.requestAnimationFrame = (f) => raf((t) => { if (v.scrollTop / v.clientHeight > 0.3) { window.__left = f; return; } f(t); }); });
      await page.mouse.move(a.x + a.w * 2.3, a.y + rh); await sleep(500); await shot('step-mid'); await page.evaluate(() => { window.requestAnimationFrame = window.__raf0; if (window.__left) requestAnimationFrame(window.__left); }); await sleep(500); await shot('step-end'); await drop();
      const steps = async (tag) => {
        await go('shop-web'); await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(a.x + a.w * 2, a.y, { steps: 8 }); await sleep(300);
        await page.evaluate(() => { const v = document.querySelector('[data-role=talks-view]'); window.__f = []; let p = performance.now(), y = v.scrollTop; const f = (t) => { const now = v.scrollTop; window.__f.push([t - p, now !== y]); p = t; y = now; window.__raf = requestAnimationFrame(f); }; window.__raf = requestAnimationFrame(f); });
        for (let k = 0; k < 12; k++) { const row = [1, 2, 0][k % 3]; for (let i = 1; i <= 10; i++) { await page.mouse.move(a.x + a.w * (2 + 0.1 * i), a.y + rh * row); await sleep(16); } await sleep(150); }
        const f = await page.evaluate(() => { cancelAnimationFrame(window.__raf); return window.__f.slice(1); }); await drop();
        const s = f.filter((x) => x[1]).map((x) => x[0]).sort((p, q) => p - q), at = (k) => +s[Math.min(s.length - 1, Math.floor(s.length * k))].toFixed(1); return { tag, frames: s.length, p50: at(0.5), p95: at(0.95), p99: at(0.99), max: at(1), over33: s.filter((v) => v > 33.4).length };
      };
      const out = [await steps('줄 옮기기, 읽기 넷')]; await page.click('[data-role=face-all] [data-action=face-term]'); await sleep(3000); out.push(await steps('줄 옮기기, 터미널 넷'));
      for (const x of out) log('프레임 ' + JSON.stringify(x)); fs.writeFileSync(path.join(dir, 'frames-step.json'), JSON.stringify(out, null, 1)); check('페이지 오류 없음', !errs.length, errs); return;
    }
    await shot('switch'); await page.keyboard.press('Tab'); await sleep(2500); await go('shop-web'); await shot('done-9');
    await hold('shop-web', 1.5, 0); await shot('drag-9'); await drop();
    await fit([1440, 810]); await bar(true); await sleep(900); await go('blog'); await shot('done-pane-narrow'); await hold('blog', 0.5, 0); await shot('drag-narrow'); await drop(); await bar(false); await fit([1920, 1080]); await sleep(900);
    // 멈추기
    await go('api-server'); await shot('stop-empty'); await page.fill(TA('api-server'), '색인부터 봐줘'); await sleep(300); await shot('stop-text'); await page.locator(P('api-server') + ' [data-action=talk-menu]').click(); await sleep(300); await shot('stop-menu'); await page.keyboard.press('Escape'); await page.fill(TA('api-server'), ''); await sleep(900);
    await page.click(P('api-server') + ' [data-action=talk-stop]'); await sleep(300); await shot('stop-busy'); await sleep(5400); await shot('stop-slow'); await page.evaluate((id) => window.__set(id, { turn: { startedAt: Date.now(), endedAt: null } }), ids['api-server']);
    await fit([1440, 810]); await bar(true); await sleep(1500); await shot('stop-narrow'); await page.click(P('api-server') + ' [data-action=talk-stop]'); await sleep(300); await shot('stop-narrow-busy'); await bar(false); await fit([1920, 1080]); await sleep(900);
    await page.evaluate((q) => { const g = document.querySelector(q + ' [data-role=read-log]'); g.scrollTop = g.scrollHeight; }, P('blog')); await sleep(500); await shot('room-end');
    stars(ids, 16); await sleep(1500); await go('shop-web'); await hold('shop-web', 1.3, 0.5); await shot('drag-16'); await drop();
    stars(ids, 24); await sleep(1800); await go('shop-web'); await shot('done-24'); await hold('shop-web', 2.4, 1.5); await shot('drag-24'); await drop(); await hold('shop-web', 3, 2); await shot('drag-24-row3'); await drop();
    // 끌기의 프레임: 스물넷을 옆으로, 아래로, 되돌아
    const run = async (tag) => {
      await go('shop-web'); const a = await mid('shop-web'); await page.mouse.move(a.x, a.y); await page.mouse.down();
      await page.evaluate(() => { window.__calls = []; window.__xt = 0; const v = document.querySelector('[data-role=talks-view]'); window.__mo = new MutationObserver((l) => { for (const m of l) for (const n of m.addedNodes) if (n.querySelector && (n.matches('.xterm') || n.querySelector('.xterm'))) window.__xt++; }); window.__mo.observe(v, { childList: true, subtree: true }); window.__f = []; let p = performance.now(); const step = (t) => { window.__f.push(t - p); p = t; window.__raf = requestAnimationFrame(step); }; window.__raf = requestAnimationFrame(step); });
      const path0 = [[4, 0], [0, 0], [4, 1], [0, 2], [3, 2], [0, 0]]; let x = a.x, y = a.y; for (const [cx, cy] of path0) { const tx = a.x + a.w * cx, ty = a.y + 34 * cy; for (let i = 1; i <= 40; i++) { await page.mouse.move(x + (tx - x) * i / 40, y + (ty - y) * i / 40); await sleep(8); } x = tx; y = ty; }
      const f = await page.evaluate(() => { cancelAnimationFrame(window.__raf); window.__mo.disconnect(); const calls = {}; for (const m of window.__calls) if (/term/i.test(m)) calls[m] = (calls[m] || 0) + 1; window.__calls = null; return { f: window.__f.slice(1), xterm: window.__xt, calls }; });
      await drop(); const s = f.f.slice().sort((p, q) => p - q), at = (k) => +s[Math.min(s.length - 1, Math.floor(s.length * k))].toFixed(1); return { tag, frames: s.length, p50: at(0.5), p95: at(0.95), p99: at(0.99), max: at(1), over33: s.filter((v) => v > 33.4).length, over50: s.filter((v) => v > 50).length, newTerminals: f.xterm, terminalCalls: f.calls };
    };
    const out = [await run('읽기 넷')]; await page.click('[data-role=face-all] [data-action=face-term]'); await sleep(3000); await hold('shop-web', 1.5, 0); await shot('drag-term'); await drop(); out.push(await run('터미널 넷'));
    for (const x of out) log('프레임 ' + JSON.stringify(x)); fs.writeFileSync(path.join(dir, 'frames.json'), JSON.stringify(out, null, 1)); check('페이지 오류 없음', !errs.length, errs);
  } finally { await closeApp(app); }
}
// ---------- 휴대폰 ----------
// 페이지 안: 줄(phone.row)을 Claude 세션처럼 꾸민다. 꾸민 값은 판의 rowOf가 만든 줄이다
const PFAKE = ({ patch, cards }) => {
  const api = window.__mt.api, st = window.__mtMobile.state, emit0 = api.emit.bind(api); window.__patch = patch; window.__sent = [];
  const call0 = window.__call0 || (window.__call0 = api.call.bind(api));
  const fix = (r) => { const p = r && window.__patch[r.sessionId]; return p ? { ...p, sessionId: r.sessionId, name: r.name, workspaceKey: r.workspaceKey, createdAt: r.createdAt, ...(r.channel ? { channel: true } : { channel: undefined, told: undefined }) } : r; };
  const push = () => { for (const r of [...st().rows.values()]) if (window.__patch[r.sessionId]) emit0('phone.row', { rev: st().rev + 0.0001, row: fix(r) }); };
  window.__set = (id, x) => { window.__patch[id] = { ...window.__patch[id], ...x }; push(); };
  window.__cards = (l) => emit0('phone.cards', { cards: l });
  api.call = async (m, p, o) => {
    const id = p && (p.session || p.sessionId), t = p && p.target && p.target[0];
    if (['phone.session', 'phone.close', 'board.viewing', 'session.keys'].includes(m)) window.__sent.push([m, p]);
    if (m === 'session.read' && window.__patch[id]) return window.__read(p);
    if (m === 'session.keys' && window.__patch[id]) return {};
    if (['session.send', 'session.wake', 'decision.answer', 'decision.check', 'decision.ignore'].includes(m)) { window.__sent.push([m, p]); return m === 'session.send' ? { deliveries: [{ sessionId: t, deliveryId: 'x' + Math.random(), status: 'confirmed' }] } : {}; }
    if (m === 'session.dealt' && window.__patch[id]) { window.__sent.push([m, p]); window.__set(id, { doneAt: null, unseen: false }); return {}; }
    if (m === 'session.stopTurn' && window.__patch[id]) { window.__sent.push([m, p]); return window.__stop || { sent: true }; }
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
    await page.click('[data-role=talks-switch]').catch(() => {}); await sleep(500); if (await page.$('[data-role=talks]')) await page.keyboard.press('Tab'); await take('캔버스로 돌아온 뒤');
    // 내 대화에서 터미널 넷, 그리고 캔버스로 돌아오면 줄 폭이 되돌아오나
    const size = () => { const l = call('backend.status').relay || [], x = l.find((e) => e.sessionId === ids['shop-web']); return x ? x.cols + 'x' + x.rows : null; }, near = async () => { await page.evaluate((id) => window.__mt.getState().navigateTo(id), ids['shop-web']); await sleep(2500); return size(); };
    const s0 = await near(); stars(ids, 4); await page.keyboard.press('Escape'); await page.click('[data-role=talks-switch]').catch(() => {}); await sleep(500); if (!(await page.$('[data-role=talks]'))) await page.keyboard.press('Tab'); await page.click('[data-role=face-all] [data-action=face-term]'); await take('내 대화, 터미널 4'); const s1 = size();
    await page.click('[data-role=face-all] [data-action=face-read]'); await take('내 대화, 다시 읽기'); await page.click('[data-role=talks-switch]').catch(() => {}); await sleep(500); if (await page.$('[data-role=talks]')) await page.keyboard.press('Tab'); await sleep(800); const s2 = await near(); check('내 대화 칸에서 좁아진 터미널이 캔버스로 돌아오면 앞 크기다', s0 && s1 && s0 !== s1 && s2 === s0, { s0, s1, s2 }); check('쟀다', rows.length === 8);
  } finally { fs.writeFileSync(path.join(OUT, 'mem.json'), JSON.stringify(rows, null, 1)); await closeApp(app); }
}
async function phone(only = null) {
  const pw = await import('playwright'), { startTsSim } = await import('../../../backend/tools/ts-sim-proxy.mjs');
  const sim = startTsSim({ listen: SIM, target: Number(PORT), name: L59.NAME, login: L59.LOGIN, keepOrigin: true }); sim.cfg.ip = L59.LAPTOP_A; await sim.ready;
  const pwDir = path.join(process.env.LOCALAPPDATA || '', 'ms-playwright'), exe = fs.existsSync(pwDir) ? fs.readdirSync(pwDir).filter((x) => /^chromium-\d+$/.test(x)).sort().reverse().map((x) => path.join(pwDir, x, 'chrome-win64', 'chrome.exe')).find((f) => fs.existsSync(f)) : null;
  const ids = idsOf(), rd = reader(ids), browser = await pw.chromium.launch({ headless: true, ...(exe ? { executablePath: exe } : {}) });
  const patch = Object.fromEntries(NAMES.map((n, i) => { const { sessionId, name, workspaceKey, createdAt, channel, ...row } = rowOf({ sessionId: ids[n], name: n, kind: 'claude', hooked: true, model: 'claude-opus-5-6', channel: true, ...(only ? LOOKS : STATE)(i) }); return [ids[n], row]; }));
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
    if (only) { await only({ pg, ids, fake, stars, sent, dir: path.join(OUT, 'look') }); return; }
    // 옛 화면이 맵 탭을 적어 두었으면 내 대화로 연다. 탭은 셋
    await pg.evaluate(() => localStorage.setItem('mt.mobileTab', 'map')); await pg.reload(); await ready(); await sleep(800); const tabs = await pg.$$eval('.mt-mp-tab', (l) => l.map((x) => x.dataset.action)); check('저장된 맵 탭은 내 대화로 열리고 탭은 셋이다', (await look()).tab === 'talks' && tabs.join() === 'mp-tab-home,mp-tab-sessions,mp-tab-talks', tabs);
    // 옛 고정 → ★ 한 번
    await pg.evaluate((l) => localStorage.setItem('mt.mobilePins', JSON.stringify(l)), [ids['data-pipe'], ids['shop-web'], ids[SPARE], 'gone']); await pg.evaluate((id) => { window.__mt.api.emit('phone.row', { rev: window.__mtMobile.state().rev + 0.0001, row: { ...window.__mtMobile.state().rows.get(id), kind: 'claude' } }); }, ids['data-pipe']);
    await pg.reload(); await ready(); await sleep(1500); let on = call('session.list').filter((x) => x.channel).map((x) => x.name); const left = await pg.evaluate(() => localStorage.getItem('mt.mobilePins'));
    check('옛 고정을 한 번 옮긴다: ★는 그대로, 셸과 없는 세션은 건너뛰고, 열쇠를 지운다', left === null && ['shop-web', 'api-server', 'blog', 'app-ios'].every((x) => on.includes(x)) && !on.includes(SPARE), { on, left });
    // 첫 화면: 한 화면에 모두
    await pg.evaluate(() => window.__mtMobile.tab('talks')); await fake(); let r, s;
    for (const [w, h] of [[390, 844], [320, 568]]) for (const n of [1, 4, 8, 9, 12, 16, 24]) {
      await pg.setViewportSize({ width: w, height: h }); stars(ids, n); await sleep(900); r = await look();
      check(w + ' ' + n + '개: 모두 한 화면에 들고 프로젝트 이름이 온전하다', r.cards.length === n && r.cards.every((c) => c.box.t >= r.body.t - 1 && (n > 12 || c.box.b <= r.body.b + 1) && c.box.h >= 30 && !c.pj) && r.wide <= 0, { h: r.cards.map((c) => c.box.h), body: r.body, pj: r.cards.filter((c) => c.pj).map((c) => c.name), over: r.cards.filter((c) => c.over).map((c) => c.name) }); await shot('all-' + w + '-' + n);
    }
    await pg.setViewportSize({ width: 390, height: 844 }); stars(ids, 0); await sleep(700); check('없으면 고르라고 말한다', !!(await pg.$('[data-role=talks-empty]'))); await shot('none'); await pg.tap('[data-action=talks-add-first]'); await sleep(300); await pg.tap('[data-action=talks-pick][data-name=blog]').catch(() => {}); await sleep(900); on = call('session.list').filter((x) => x.channel).map((x) => x.name); check('고르면 ★가 켜진다', on.join() === 'blog', on); await shot('picker'); await pg.tap('[data-action=talks-pick-close]');
    stars(ids, 4); await sleep(900); r = await look(); check('탭에 내 차례 수가 있다', r.badge === '2', r.badge); check('상태와 가장 오래 기다린 칸', r.cards.map((c) => c.st).join() === 'turn,work,done,turn' && r.cards[0].top1, r.cards.map((c) => c.st));
    // 대화 화면
    await sent(); await pg.tap('[data-role=talk-card][data-name=blog]'); await sleep(1500); r = await look(); s = await sent();
    check('카드를 누르면 그 대화가 열리고 작업 완료는 남는다', r.conv && r.cells[2].st === 'done' && !s.some((x) => x[0] === 'session.dealt') && r.here === 'blog' && r.cells[2].on && r.live.join() === 'api-server,blog,app-ios' && s.some((x) => x[0] === 'session.markSeen'), { here: r.here, live: r.live, s: s.map((x) => x[0]) });
    check('연 세션은 하나만 판에 알린다', s.filter((x) => x[0] === 'phone.session').every((x) => x[1].session === ids.blog), s.filter((x) => x[0] === 'phone.session'));
    check('입력칸이 화면 아래에 온전히 있다', r.input && r.input.b <= r.H + 1 && r.input.b >= r.H - 2, r.input); await shot('conv-390-4'); await sent(); await pg.tap('[data-role=mp-talk]:not([inert]) [data-action=talk-ok]'); await sleep(500); r = await look(); check('휴대폰의 "확인"으로 꺼진다', (await sent()).some((x) => x[0] === 'session.dealt' && x[1].session === ids.blog) && r.cells[2].st === 'idle' && r.input && r.input.b <= r.H + 1, r.cells[2]);
    const mid = () => (r.conv.slide.t + 120);
    await swipe(300, mid(), 90, mid() + 6); await sleep(900); r = await look(); check('왼쪽으로 밀면 다음 대화', r.here === 'app-ios' && r.cells[3].on && r.hist.mtMobile === ids['app-ios'] && r.hist.mtTalk === true, [r.here, r.hist]); await shot('ask');
    await swipe(300, mid(), 60, mid()); await sleep(900); r = await look(); check('끝에서는 더 넘어가지 않고 제자리로', r.here === 'app-ios');
    await swipe(120, mid(), 330, mid()); await sleep(900); r = await look(); check('오른쪽으로 밀면 앞 대화', r.here === 'blog');
    await swipe(10, mid(), 300, mid()); await sleep(900); r = await look(); check('왼쪽 끝 24px에서 시작한 밀기는 받지 않는다', r.here === 'blog', r.here);
    await swipe(200, mid() + 200, 206, mid() - 60); await sleep(700); r = await look(); check('세로로 밀면 글이 움직이고 대화는 그대로', r.here === 'blog');
    const wide = await pg.evaluate(() => { const x = document.querySelector('[data-role=mp-talk]:not([inert]) .mt-md table') || document.querySelector('[data-role=mp-talk]:not([inert]) pre'); if (!x) return null; x.style.cssText = 'display:block;width:160px;overflow-x:auto;white-space:nowrap'; x.scrollIntoView({ block: 'center' }); const b = x.getBoundingClientRect(); return { x: b.left + 120, y: b.top + 12 }; }); await sleep(300); if (wide) { await swipe(wide.x, wide.y, wide.x - 90, wide.y); await sleep(700); r = await look(); const sl = await pg.evaluate(() => { const x = document.querySelector('[data-role=mp-talk]:not([inert]) .mt-md table'); const v = x.scrollLeft; x.style.cssText = ''; return v; }); check('옆으로 넘치는 표 위에서는 표가 움직이고 대화는 그대로', r.here === 'blog' && sl > 20, { here: r.here, sl }); }
    await swipe(200, mid(), 150, mid(), { hold: 200 }); await sleep(700); r = await look(); check('조금 끌다 놓으면 제자리', r.here === 'blog');
    await pg.evaluate((id) => window.__set(id, { unseen: true }), ids['api-server']); await sent(); await swipe(120, mid(), 330, mid()); await sleep(450); s = await sent(); await sleep(1500); const s2 = await sent();
    check('밀어서 온 안 본 답은 1초 머물면 봤음', !s.some((x) => x[0] === 'session.markSeen') && s2.some((x) => x[0] === 'session.markSeen' && x[1].session === ids['api-server']), [s.map((x) => x[0]), s2.map((x) => x[0])]);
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
    // 여덟에서 스물넷까지의 전환 단추(열여섯이 넘으면 네 줄 안에서 구른다)
    for (const [w, h] of [[390, 844], [320, 568]]) for (const n of [4, 8, 9, 12, 16, 24]) { await pg.setViewportSize({ width: w, height: h }); stars(ids, n); await sleep(1300); r = await look(); check(w + ' ' + n + '개: 전환 단추가 모두 보이고 이름이 읽힌다', r.cells.length === n && r.cells.every((c) => c.box.l >= 0 && c.box.r <= w && c.box.h >= 36) && r.conv.slide.h >= h * 0.4 && r.wide <= 0 && (n <= 16 || (r.conv.strip.h <= 175 && (() => { const c = r.cells.find((x) => x.on); return c.box.t >= r.conv.strip.t && c.box.b <= r.conv.strip.b; })())), { strip: r.conv.strip.h, slide: r.conv.slide.h, cut: r.cells.filter((c) => c.pj).map((c) => c.name) }); await shot('conv-' + w + '-' + n); }
    const seen = async () => { const x = await look(), c = x.cells.find((y) => y.on); return { name: c.name, ok: c.box.t >= x.conv.strip.t && c.box.b <= x.conv.strip.b }; }; await pg.evaluate(() => { document.querySelector('[data-role=talks-strip]').scrollTop = 9999; }); await sleep(300); await pg.tap('[data-role=talk-cell][data-name=qa-board]'); await sleep(1500); let sn = await seen(); await shot('conv-320-24-end'); check('스물넷: 마지막 단추를 누르면 그 단추가 보인다', sn.ok && sn.name === 'qa-board', sn);
    await pg.setViewportSize({ width: 390, height: 844 }); await sleep(500); await pg.tap('[data-role=talks-conv] [data-action=mp-back]'); await sleep(700); await pg.locator('[data-role=talk-card][data-name=labs]').scrollIntoViewIfNeeded(); await pg.tap('[data-role=talk-card][data-name=labs]'); await sleep(1500); for (let i = 0; i < 6; i++) { r = await look(); await swipe(300, mid(), 60, mid()); await sleep(900); } sn = await seen(); check('스물넷: 옆으로 넘겨도 지금 단추가 보인다', sn.ok && sn.name === 'mobile-web', sn);
    // 하위 작업 중(휴대폰 줄): 하위의 줄만 바뀌어도 켜지고 꺼진다
    const crewOf = async () => (await look()).cells.find((c) => c.name === 'labs'); await pg.evaluate(([id, up]) => { window.__set(id, { kind: 'shell', state: 'working', up }); window.__set(up, { hold: { k: 'crew', n: 1 } }); }, [ids[SPARE], ids['labs']]); await sleep(500); const c1 = await crewOf(); await pg.evaluate((id) => { const e = document.querySelector('[data-role=talk-cell][data-name=labs]'); e.parentNode.scrollTop = e.offsetTop - 60; }); await sleep(300); await shot('crew'); await pg.evaluate(([id, up]) => { window.__set(id, { state: 'ready' }); window.__set(up, { hold: null }); }, [ids[SPARE], ids['labs']]); await sleep(500); const c2 = await crewOf(); await pg.evaluate((id) => window.__set(id, { hold: { k: 'sched', until: Date.now() + 12 * 60000 } }), ids['labs']); await sleep(400); const c3 = await crewOf(); await pg.evaluate((id) => window.__set(id, { hold: null }), ids['labs']); check('휴대폰의 예약 대기 중은 남은 시간을 보인다', c3.st === 'sched' && /1[12]분 뒤/.test(c3.text), c3); check('휴대폰도 하위 작업 중이 켜지고 꺼진다', c1.st === 'crew' && /하위 작업/.test(c1.text) && c2.st === 'idle', [c1.st, c1.text, c2.st]);
    await pg.setViewportSize({ width: 390, height: 844 }); await pg.tap('[data-role=talks-conv] [data-action=mp-back]'); await sleep(600);
    // 세션 목록의 ★
    await pg.tap('[data-action=mp-tab-sessions]'); await sleep(800); await shot('sessions'); check('세션 목록에 ★ 단추, 고정 구역은 없다', (await pg.$$('[data-action=mp-star][aria-pressed=true]')).length >= 10 && !(await pg.$('[data-action=mp-star][aria-pressed=false]')) && !(await pg.$('[data-action=mp-pin]')));
    call('settings.set', { key: 'language', value: 'en' }); stars(ids, 8); await pg.tap('[data-action=mp-tab-talks]'); await sleep(900); await shot('en'); call('settings.set', { key: 'language', value: 'ko' });
    check('페이지 오류 없음', !errs.length, errs); await ctx.close();
  } finally { await browser.close().catch(() => {}); if (sim.close) sim.close(); }
}
// ---------- 옛 휴대폰 화면 ----------
// PC의 내 대화 칸과 휴대폰이 같은 터미널을 함께 볼 때: 마지막에 쓴 쪽의 크기가 되고, 그쪽이 떠나면 남은 쪽의 크기로 돌아온다. 꾸미지 않은 셸 세션으로
async function both() {
  const pw = await import('playwright'), { startTsSim } = await import('../../../backend/tools/ts-sim-proxy.mjs'); const sim = startTsSim({ listen: SIM, target: Number(PORT), name: L59.NAME, login: L59.LOGIN, keepOrigin: true }); sim.cfg.ip = L59.LAPTOP_A; await sim.ready;
  const pwDir = path.join(process.env.LOCALAPPDATA || '', 'ms-playwright'), exe = fs.existsSync(pwDir) ? fs.readdirSync(pwDir).filter((x) => /^chromium-\d+$/.test(x)).sort().reverse().map((x) => path.join(pwDir, x, 'chrome-win64', 'chrome.exe')).find((f) => fs.existsSync(f)) : null;
  const ids = idsOf(), N = 'shop-web'; stars(ids, 4); call('settings.set', { key: 'language', value: 'ko' }); const size = () => { const x = (call('backend.status').relay || []).find((e) => e.sessionId === ids[N]); return x ? x.cols + 'x' + x.rows + '/' + x.clients : null; }, dim = (v) => (v || '').split('/')[0];
  let shut = false; const { app, page } = await openWin([1440, 810]), browser = await pw.chromium.launch({ headless: true, ...(exe ? { executablePath: exe } : {}) });
  try {
    await page.evaluate(() => { sessionStorage.setItem('mt.talksOpen', '1'); location.reload(); }); await sleep(3500); await page.click('[data-role=face-all] [data-action=face-term]'); await sleep(2500); const pcOnly = size(); await page.evaluate(() => { const a = window.__mt.api, c0 = a.call.bind(a); window.__in = []; a.call = (m, p, o) => { if (/^terminal\.(input|focus|resize)$/.test(m)) window.__in.push([m.slice(9), p.data || p.cols || '', document.hasFocus()]); return c0(m, p, o); }; }); const pcSent = () => page.evaluate(() => window.__in.splice(0));
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ko-KR', userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' }), pg = await ctx.newPage();
    await pg.goto('http://localhost:' + SIM + '/'); await pg.waitForSelector('[data-role=pair]', { timeout: 30000 }); await pg.fill('[data-field=pair-name]', 'iPhone').catch(() => {}); await pg.fill('[data-field=pair-code]', call('device.code').code); await pg.click('[data-action=pair-submit]'); await pg.waitForFunction(() => window.__mtMobile && window.__mtMobile.state().loaded, null, { timeout: 60000 }); await pg.evaluate(() => window.__mtMobile.tab('talks')); await sleep(900);
    const PG = '[data-role=mp-talk][data-name="' + N + '"] ', open = async () => { await pg.tap('[data-role=talk-card][data-name="' + N + '"]'); await sleep(3000); }, say = async (x) => { await pg.fill(PG + '[data-field=mp-text]', x); await pg.tap(PG + '[data-action=mp-send]'); await sleep(1500); };
    await open(); const joined = size(); await say('echo phone'); const phone = size(), sent1 = await pcSent(); await pg.screenshot({ path: path.join(OUT, 'm-both.png') }); await page.screenshot({ path: path.join(OUT, 'both.png') });
    await page.click(P(N) + ' .xterm'); await page.keyboard.type('echo pc'); await sleep(1500); const pc = size(); await pcSent(); await say('echo again'); const phone2 = size(), sent2 = await pcSent(); await pg.tap('[data-role=talks-conv] [data-action=mp-back]'); await sleep(1800); const left = size();
    await open(); await say('echo last'); await page.evaluate(() => localStorage.removeItem('mt.talkFace')); await sleep(300); await closeApp(app); shut = true; await sleep(2000); const phoneOnly = size(); const v = { pcOnly, joined, phone, pc, phone2, left, phoneOnly }; log('PC 창이 스스로 보낸 것 ' + JSON.stringify({ sent1, sent2 }));
    check('둘이 함께 붙는다', /\/2$/.test(joined || ''), v); check('휴대폰에서 열고 치면 휴대폰 크기, PC에서 치면 PC 크기', dim(joined) !== dim(pcOnly) && dim(phone).split('x')[0] === dim(joined).split('x')[0] && dim(pc) === dim(pcOnly) && dim(phone2) === dim(phone), v); check('두 화면이 크기를 서로 빼앗지 않는다', sent1.length <= 4, sent1); check('휴대폰이 떠나면 PC 칸의 크기로 돌아온다', dim(left) === dim(pcOnly) && /\/1$/.test(left), v); check('PC 창이 닫히면 휴대폰의 크기다', /\/1$/.test(phoneOnly || '') && dim(phoneOnly) !== dim(pcOnly), v); await ctx.close();
  } finally { await browser.close().catch(() => {}); if (sim.close) sim.close(); if (!shut) await closeApp(app); }
}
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
    let r = await list(); await shot('list'); check('좁아진 태블릿 창은 내 대화 카드와 다른 세션 목록을 보인다', entry === 'renderer' && r.talks.map((x) => x[0]).join() === NAMES.slice(0, 4).map((n) => ids[n]).join() && r.rows.length === 21 && r.talks.map((x) => x[1]).join() === 'turn,work,new,turn' && r.tall && r.wide <= 0, { entry, r });
    check('카드에 시킨 일과 지금 줄', /쿠폰 칸을/.test(r.talks[0][2]) && r.talks.every((x, i) => x[2].includes(TOLD[i].slice(0, 12))), r.talks.map((x) => x[2]));
    // 목표 레인
    await pg.tap('[data-action=phone-lanes]'); await sleep(500); const sheet = () => pg.evaluate(() => { const e = document.querySelector('[data-role=pp-sheet]'); return e && { mode: e.dataset.mode, rows: [...e.querySelectorAll('[data-action=pp-lane]')].map((x) => x.innerText.replace(/\s+/g, ' ')) }; }); let v = await sheet(); await shot('lanes'); check('레인 단추가 모든 워크스페이스의 레인을 연다', v && v.mode === 'list' && v.rows.length === 2 && v.rows.some((x) => /쿠폰/.test(x)) && v.rows.some((x) => /정산/.test(x)), v);
    await pg.tap('[data-action=pp-lane]'); await sleep(900); v = await sheet(); await shot('lane'); check('레인을 누르면 그 레인', v && v.mode === 'lane', v); await pg.tap('[data-action=pp-back]'); await sleep(400); v = await sheet(); check('뒤로는 그 목록으로', v && v.mode === 'list' && v.rows.length === 2, v); await pg.tap('[data-action=pp-close]'); await sleep(300); check('닫힌다', !(await sheet()));
    // 열고 돌아오기
    await pg.tap('[data-role=phone-talk]:nth-of-type(2)').catch(() => pg.tap('[data-role=phone-talk]')); await sleep(1500); check('누르면 그 세션 화면', !!(await pg.$('[data-role=phone-session]'))); await shot('session'); await pg.tap('[data-action=phone-back]'); await sleep(700); r = await list(); check('뒤로는 목록으로', r.talks.length === 4);
    await pg.setViewportSize({ width: 820, height: 1180 }); await sleep(1500); check('다시 넓히면 판이다', !(await pg.$('[data-role=phone-talks]')) && !!(await pg.$('.mt-canvas'))); check('페이지 오류 없음', !errs.length, errs); await ctx.close();
  } finally { await browser.close().catch(() => {}); if (sim.close) sim.close(); }
}
async function lookPhone() {
  await phone(async ({ pg, ids, fake, dir }) => {
    fs.mkdirSync(dir, { recursive: true }); const shot = (f) => pg.screenshot({ path: path.join(dir, 'm-' + f + '.png') });
    await pg.evaluate(() => window.__mtMobile.tab('talks')); await fake(); await pg.evaluate(([id, up]) => window.__set(id, { kind: 'claude', state: 'working', up }), [ids[SPARE], ids.infra]);
    for (const n of [9, 16, 4]) { stars(ids, n); await sleep(1100); await shot('list-' + n); }
    stars(ids, 9); await sleep(900); await pg.tap('[data-role=talk-card][data-name=blog]'); await sleep(1700); await shot('conv-done'); await pg.tap('[data-role=talk-cell][data-name=infra]'); await sleep(1500); await shot('conv-crew'); await pg.tap('[data-role=talk-cell][data-name=blog]'); await sleep(1300); await pg.tap('[data-role=talks-conv] [data-role=face-switch] [data-action=face-term]'); await sleep(2500); await shot('conv-done-term');
  });
}
async function look() { const w = process.argv[3]; if (w !== 'phone') await lookPc(); if (w !== 'pc' && w !== 'step') await lookPhone(); }
// 실제 턴(haiku 두 번, codex 한 번): 글로 묻기 → 작업 완료 → 3분 뒤 카드 → 칸에서 답 → 카드 닫힘. codex 칸에서 보내고 읽기
async function live() {
  const CX = process.argv[3] || DIRS[0]; for (const [n, x] of Object.entries(idsOf())) { call('session.channel', { session: x, on: false }); if (/^live-/.test(n)) atrium('kill', x, '--yes', '--delete'); }
  const A = call('session.spawn', { cwd: DIRS[0], name: 'live-claude', kind: 'claude', model: 'haiku' }).sessionId, B = call('session.spawn', { cwd: CX, name: 'live-codex', kind: 'codex', model: process.argv[4] || 'gpt-5.6-luna' }).sessionId;
  const get = (id) => call('session.list').find((s) => s.sessionId === id) || {}, until = async (fn, ms, step = 1000) => { const t = Date.now(); for (;;) { const v = await fn(); if (v || Date.now() - t > ms) return v; await sleep(step); } };
  for (const x of [A, B]) call('session.channel', { session: x, on: true }); await until(() => [A, B].every((x) => ['ready', 'trust_wait'].includes(get(x).state)), 90000); const st = [A, B].map((x) => get(x).state); check('두 세션이 준비됐다(신뢰 질문 없음)', st.every((x) => x === 'ready'), st);
  const { app, page, errs } = await openWin([1440, 810]), tile = (n) => page.evaluate((x) => { const e = document.querySelector('[data-role=talk-tile][data-name="' + x + '"]'); return e && { st: e.dataset.state, text: e.innerText.replace(/\s+/g, ' ') }; }, n), cards = () => call('decision.list').cards || call('decision.list'), shot = (f) => page.screenshot({ path: path.join(OUT, 'live-' + f + '.png') });
  try {
    await sleep(2500); await page.keyboard.press('Tab'); await sleep(2500);
    if (st[1] === 'ready') { await page.fill(TA('live-codex'), 'Reply with exactly this line and nothing else: codex pane works'); await page.press(TA('live-codex'), 'Enter'); }
    await page.fill(TA('live-claude'), 'Do not use any tools. Write one short sentence, then end your answer with a plain text question to me: should the button be blue or green? Name both options.'); await page.press(TA('live-claude'), 'Enter');
    check('보내면 작업 중', !!(await until(async () => (await tile('live-claude')).st === 'work', 20000, 300)));
    const asked = await until(async () => { const x = await tile('live-claude'); return x.st !== 'work' ? x : null; }, 90000, 500); check('묻고 끝나면 작업 완료, 노랑이 아니다', asked && asked.st === 'done', asked); await shot('asked');
    if (st[1] === 'ready') { const t = await until(() => page.evaluate((s) => { const e = document.querySelector(s); return e && /(^|\n)\s*codex pane works/.test(e.innerText) ? e.innerText.slice(-300) : null; }, P('live-codex') + ' .rv'), 90000, 1000); check('codex 칸: 보낸 글과 답이 보인다', !!t, t || await tile('live-codex')); }
    const card = await until(() => cards().find((d) => d.sessionId === A && (d.status || 'open') === 'open'), 260000, 3000); await sleep(800); let x = await tile('live-claude'); check('3분 뒤 카드가 생기고 내 차례가 된다', card && x.st === 'turn', { q: card && card.question, options: card && card.options, x }); await shot('card');
    await sleep(11000); /* 카드가 뜬 지 10초 안의 글은 카드를 보기 전에 쓰던 글로 보고 닫지 않는다(AUTO_FRESH_MS) */ await page.fill(TA('live-claude'), 'Blue. Just say ok.'); await page.press(TA('live-claude'), 'Enter'); const gone = await until(() => !cards().some((d) => d.sessionId === A && (d.status || 'open') === 'open'), 30000); await sleep(1500);
    const ev = call('session.events', { session: A, sessionId: A, limit: 60 }), l = (ev.events || ev).filter((e) => /decision/.test(e.kind || e.type || '')).slice(-3); check('칸에서 답하면 카드가 닫힌다', gone, l); await until(async () => ['done', 'idle'].includes((await tile('live-claude')).st), 60000); x = await tile('live-claude'); check('답이 온 뒤 내 차례가 아니다', ['done', 'idle'].includes(x.st), x); await shot('after'); check('페이지 오류 없음', !errs.length, errs);
  } finally { await closeApp(app); for (const id of [A, B]) { try { atrium('kill', id, '--yes', '--delete'); } catch (e) { log('kill ' + e.message.slice(0, 120)); } } }
}
async function stop() {
  const ids = idsOf(); for (const n of [...NAMES, SPARE]) { try { if (ids[n]) atrium('kill', n, '--yes'); } catch (e) { log('kill ' + n + ' ' + e.message.slice(0, 120)); } }
  try { log(atrium('backend', 'stop').trim()); } catch (e) { log('stop ' + e.message.slice(0, 200)); }
}

try { await { setup, pc, mem, phone, both, old, live, look, stop }[WHAT](); } catch (e) { check('실행', false, e.stack || e.message); }
const fail = results.filter((x) => !x.ok);
fs.writeFileSync(path.join(OUT, WHAT + '-results.json'), JSON.stringify(results, null, 1));
log((fail.length ? 'FAIL ' : 'OK ') + (results.length - fail.length) + '/' + results.length);
process.exit(fail.length ? 1 : 0);
