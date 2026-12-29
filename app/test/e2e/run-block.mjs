// 읽기 화면 아래의 "도는 일" 덩어리(서브에이전트, 백그라운드 셸, 모더레이터, 워커)와, 턴이 끝나고 뒤 일만 도는 동안의 대화 끝. PC와 휴대폰을 함께 본다
// live: 진짜 haiku 한 세션. 뒤 셸과 서브에이전트를 한꺼번에 띄우고(1), 턴이 끝나고 셸만 도는 동안(2)과 그때 보낸 글(3), 셸이 끝나 스스로 이어 갈 때(4)를 "내 대화"의 칸, 휴대폰의 "내 대화"와 세션 화면에서 찍고 적는다
// 따로 띄운 개발용 판(atrium-dev-foot, 48153, backend/.dev/ft-*)만 쓴다. 그림·결과는 experiments/run-block/(저장소 밖). live에 둘째 값을 주면 그림 이름 앞에 붙는다
// pc, phone: 모델 턴 없이, 셸 세션을 페이지 안에서 Claude 세션처럼 꾸민다(지어낸 대화). 네 종류가 하나씩·많이, 접기와 펴기, 기다림·오류, 하나도 없을 때, 뒤 일만 돌 때, 캔버스 카드, 좁고 낮은 칸, 휴대폰의 한 줄과 끝 여백
// 실행(앱 빌드 뒤): sh scripts/clean-env.sh node app/test/e2e/run-block.mjs <setup|cast|pc|phone|live|stop>. pc와 phone 앞에는 cast(꾸밀 세션을 띄운다)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { labDir, labSlug } from './lib/lab.mjs';

const WHAT = process.argv[2] || 'live', BOARD = 'atrium-dev-foot', PORT = '48153', SIM = 48253;
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev'), OUT = path.join(REPO, 'experiments', 'run-block');
const CONVOS = labDir('mtask-foot-projects'), DIR = labDir('mtask-foot');
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_|MT_HERDR|CLAUDECODE|CLAUDE_CODE_|CLAUDE_EFFORT|CLAUDE_PID|CLAUDE_AGENT_SDK|ELECTRON_RUN_AS_NODE)/.test(k)) delete process.env[k];
process.env.MT_E2E_OUT = path.relative(path.join(REPO, 'experiments'), OUT);
const L59 = await import('./p59-lib.mjs');
const ENV = { ATRIUM_TERMINAL_SESSION: BOARD, ATRIUM_HERDR_SESSION: BOARD, ATRIUM_PORT: PORT, ATRIUM_DATA_DIR: path.join(DEV, 'ft-data'), ATRIUM_APP_USERDATA: path.join(DEV, 'ft-app'),
  ATRIUM_CLAUDE_PROJECTS: CONVOS, ATRIUM_CLAUDE_DESKTOP: 'none', ATRIUM_TEST_PREFIX: 'foot-none-', ATRIUM_USAGE_PROBE: 'off',
  ATRIUM_TAILSCALE: path.join(REPO, 'app', 'test', 'e2e', 'p49-fake-tailscale.mjs'), P49_FAKE_TS_PORT: PORT, ATRIUM_WEB_HOSTS: L59.NAME + ':' + SIM + ',localhost:' + SIM };
Object.assign(process.env, ENV);
for (const d of [OUT, CONVOS, DIR]) fs.mkdirSync(d, { recursive: true });
fs.writeFileSync(path.join(DIR, 'README.md'), '# 시험 폴더\n'); fs.writeFileSync(path.join(DIR, 'wait.mjs'), "setTimeout(() => console.log('finished'), Number(process.argv[2] || 100) * 1000);\n"); // sleep은 Claude Code가 막는 수가 있다
const { logger, sleep, launch, closeApp } = await import('./harness.mjs');
(await import('./p9-guard.mjs')).assertTestBoard(ENV, { root: DEV });

const log = logger('run-block-' + WHAT), results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); log((ok ? 'PASS ' : 'FAIL ') + name + (detail === '' ? '' : ' — ' + JSON.stringify(detail).slice(0, 900))); };
const atrium = (...a) => execFileSync(process.execPath, [path.join(REPO, 'backend', 'bin', 'atrium.mjs'), '--dev', ...a], { encoding: 'utf8', env: process.env, timeout: 180000 });
const call = (m, p = {}) => JSON.parse(atrium('--json', 'call', m, JSON.stringify(p)));
const idsOf = () => Object.fromEntries(call('session.list').map((s) => [s.name, s.sessionId]));
const until = async (fn, ms, step = 500) => { const t = Date.now(); for (;;) { const v = await fn(); if (v || Date.now() - t > ms) return v; await sleep(step); } };

async function openWin(size) {
  const { app, page } = await launch({ log, env: { ...ENV }, args: ['--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'] });
  await page.emulateMedia({ reducedMotion: 'reduce' }); const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  await app.evaluate(({ BrowserWindow, screen }, [x, y]) => { const b = BrowserWindow.getAllWindows()[0]; b.setContentSize(x, y); b.setPosition(Math.min(...screen.getAllDisplays().map((d) => d.bounds.x)) - x - 200, 40); }, size);
  await sleep(1500); return { app, page, errs };
}
async function openPhone() {
  const pw = await import('playwright'), { startTsSim } = await import('../../../backend/tools/ts-sim-proxy.mjs');
  const sim = startTsSim({ listen: SIM, target: Number(PORT), name: L59.NAME, login: L59.LOGIN, keepOrigin: true }); sim.cfg.ip = L59.LAPTOP_A; await sim.ready;
  const pwDir = path.join(process.env.LOCALAPPDATA || '', 'ms-playwright'), exe = fs.existsSync(pwDir) ? fs.readdirSync(pwDir).filter((x) => /^chromium-\d+$/.test(x)).sort().reverse().map((x) => path.join(pwDir, x, 'chrome-win64', 'chrome.exe')).find((f) => fs.existsSync(f)) : null;
  const browser = await pw.chromium.launch({ headless: true, ...(exe ? { executablePath: exe } : {}) });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, screen: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, reducedMotion: 'reduce', locale: 'ko-KR', userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' });
  const errs = [], url = 'http://localhost:' + SIM + '/', ready = (pg) => pg.waitForFunction(() => window.__mt && window.__mt.api && window.__mt.api.conn.phase === 'open' && window.__mtMobile && window.__mtMobile.state().loaded, null, { timeout: 60000 });
  const open = async () => { const pg = await ctx.newPage(); pg.on('pageerror', (x) => errs.push(x.message)); await pg.goto(url); return pg; };
  const pg = await open(); await pg.waitForSelector('[data-role=pair]', { timeout: 30000 }); await pg.fill('[data-field=pair-name]', 'iPhone').catch(() => {}); await pg.fill('[data-field=pair-code]', call('device.code').code); await pg.click('[data-action=pair-submit]'); await ready(pg);
  return { browser, errs, pg, open: async () => { const p = await open(); await ready(p); return p; }, ready };
}

// 화면 하나에 보이는 것
const SEE = (sel) => {
  const root = document.querySelector(sel), rv = root && root.querySelector('[data-role=read-view]'); if (!rv) return null;
  const T = (e) => (e ? e.innerText.replace(/\s+/g, ' ').trim() : null), now = rv.querySelector('.rv-body [data-role=read-now]'), foot = rv.querySelector('[data-role=read-foot]');
  return { end: now ? now.dataset.k + ': ' + T(now) : null, stop: !!rv.querySelector('[data-role=read-stop]') || !!root.querySelector('[data-action=talk-stop]'), steer: !!root.querySelector('[data-action=talk-steer]'), subs: T(foot.querySelector('[data-role=read-subs]')), block: T(foot.querySelector('[data-role=read-runs]')), answers: rv.querySelectorAll('[data-role=read-answer]').length };
};

async function setup() {
  log(atrium('backend', 'start').trim().slice(0, 200)); await sleep(1500);
  call('workspace.open', { path: DIR, select: true }); call('settings.set', { key: 'language', value: 'ko' }); call('settings.set', { key: 'cardFace', value: 'read' }); check('판이 떴다', true);
}

// 도구 부름과 결과, 뒤 일의 알림을 적는다(이 시험이 띄운 세션의 기록만). hook 응답의 모양과 맞는지 본다
function tools(id, tag) {
  const root = path.join(os.homedir(), '.claude', 'projects', labSlug('mtask-foot')), out = [];
  for (const f of fs.existsSync(root) ? fs.readdirSync(root).filter((x) => x.endsWith('.jsonl')) : []) for (const l of fs.readFileSync(path.join(root, f), 'utf8').split('\n')) {
    let j; try { j = JSON.parse(l); } catch { continue; } const c = j.message && j.message.content;
    if (Array.isArray(c)) for (const x of c) { if (x.type === 'tool_use') out.push([j.timestamp, 'use', x.name, JSON.stringify(x.input).slice(0, 300)]); if (x.type === 'tool_result') out.push([j.timestamp, 'result', JSON.stringify(x.content).slice(0, 300), JSON.stringify(j.toolUseResult || null).slice(0, 300)]); }
    if (/task-notification/.test(l)) out.push([j.timestamp, 'notice', j.type, l.slice(0, 700)]);
  }
  fs.writeFileSync(path.join(OUT, tag + 'tools.txt'), out.map((x) => x.join(' | ')).join('\n'));
}

async function live() {
  const tag = process.argv[3] ? process.argv[3] + '-' : '', N = 'foot-live'; { const had = idsOf()[N]; if (had) atrium('kill', had, '--yes', '--delete'); }
  const id = call('session.spawn', { cwd: DIR, name: N, kind: 'claude', model: 'haiku', permissionMode: 'bypassPermissions' }).sessionId, get = () => call('session.list').find((s) => s.sessionId === id) || {};
  call('session.channel', { session: id, on: true }); await until(() => ['ready', 'trust_wait'].includes(get().state), 90000, 1000); if (get().state !== 'ready') { check('세션이 준비됐다(신뢰 질문 없음)', false, get().state); return; }
  const w = await openWin([1440, 860]), ph = await openPhone(), PC = '[data-talk][data-name="' + N + '"]', TALK = '[data-role=mp-talk][data-name="' + N + '"]', PAGE = '[data-role=mp-session]', lines = [];
  try {
    await sleep(1500); await w.page.keyboard.press('Tab'); await w.page.waitForSelector(PC, { timeout: 15000 });
    await ph.pg.tap('[data-action=mp-tab-talks]'); await ph.pg.tap('[data-role=talk-card][data-name="' + N + '"]'); await ph.pg.waitForSelector(TALK);
    const p2 = await ph.open(); await p2.evaluate(() => localStorage.setItem('mt.mobileFace', 'read')); await p2.reload(); await ph.ready(p2); await p2.tap('[data-action=mp-tab-sessions]'); await p2.locator('[data-role=mp-row][data-name="' + N + '"] button').first().tap(); await p2.waitForSelector(PAGE);
    const t0 = Date.now(), last = {}, see = async () => { const v = { pc: await w.page.evaluate(SEE, PC), talk: await ph.pg.evaluate(SEE, TALK), page: await p2.evaluate(SEE, PAGE) }; for (const k in v) { const j = JSON.stringify(v[k]); if (j !== last[k]) { last[k] = j; const l = ((Date.now() - t0) / 1000).toFixed(1) + 's ' + k + ' ' + j; lines.push(l); log(l); } } return v; };
    const shot = async (n) => { await w.page.screenshot({ path: path.join(OUT, tag + n + '-pc.png') }); await ph.pg.screenshot({ path: path.join(OUT, tag + n + '-talk.png') }); await p2.screenshot({ path: path.join(OUT, tag + n + '-page.png') }); };
    const watch = async (ok, ms) => { let v; const t = Date.now(); for (;;) { v = await see(); const s = get(); if (ok(v, s)) return { v, s }; if (Date.now() - t > ms) return null; await sleep(700); } };
    const TA = PC + ' textarea.mt-tk-text', say = async (x) => { await w.page.fill(TA, x); await w.page.press(TA, 'Enter'); };
    await say('Do exactly this. First, in one message, make two tool calls: (1) Bash, command "node wait.mjs", description "Dev server", kept running in the background (run_in_background true; if your Bash runs inside a REPL script, use tools.Bash({ command: "node wait.mjs", description: "Dev server", timeout: 3000 }) instead, which moves it to the background after 3 s); (2) the Agent tool (general-purpose, model haiku, run_in_background false), description "Wait a little", prompt "Run the Bash command: node wait.mjs 30 . Then answer ok." When the agent is done, answer with one short sentence and end your turn. Do not wait for the shell and do not check it.');
    const a = await watch((v) => ['pc', 'talk', 'page'].every((k) => v[k] && (v[k].subs || v[k].block)), 60000); check('서브에이전트가 도는 동안 세 화면에 모두 보인다', !!a, a && a.v); await sleep(2500); await see(); await shot('1-both');
    check('요약의 뒤 일(턴이 도는 중)', !!(get().background && get().background.items.some((x) => x.kind === 'shell' && x.startedAt)), get().background);
    const b = await watch((v, s) => s.turn && s.turn.endedAt && s.background && s.background.n, 90000); check('턴이 끝나고 셸만 돈다', !!b, b && { state: b.s.state, rest: b.s.rest, bg: b.s.background, hold: b.s.hold }); await sleep(3500); const r = await see(); await shot('2-rest');
    check('대화 끝은 끝난 턴이고 멈추기·스티어링이 없다', ['pc', 'talk', 'page'].every((k) => r[k] && /^done:/.test(r[k].end || '') && !r[k].stop && !r[k].steer), r);
    await say('Say only the word seven. Do not use tools.'); const c = await watch((v) => v.pc && v.pc.answers > r.pc.answers, 30000); check('이때 보낸 글은 셸을 기다리지 않고 바로 들어간다', !!c && !!(get().background || {}).n, { answers: [r.pc.answers, c && c.v.pc.answers], bg: get().background });
    const d = await watch((v, s) => s.turn && s.turn.endedAt && v.pc && /^done:/.test(v.pc.end || ''), 20000); check('답한 뒤 다시 끝난 턴', !!d);
    const e = await watch((v) => ['pc', 'talk', 'page'].every((k) => v[k] && /^work:/.test(v[k].end || '')), 130000); check('셸이 끝나 스스로 이어 가면 생각하는 중이 돌아온다', !!e, e && e.v); if (e) await shot('3-again');
    const f = await watch((v, s) => s.state === 'ready' && ['pc', 'talk', 'page'].every((k) => v[k] && !v[k].end && !v[k].block && !v[k].subs), 150000); check('다 끝나면 아무것도 없다', !!f, f ? '' : await see()); await shot('4-end');
    const ev = call('session.events', { session: id, sessionId: id, limit: 80 }); log('사건 ' + JSON.stringify(ev).slice(0, 6000));
    check('페이지 오류 없음', !w.errs.length && !ph.errs.length, [w.errs, ph.errs]);
  } finally { fs.writeFileSync(path.join(OUT, tag + 'live-lines.txt'), lines.join('\n')); tools(id, tag); await ph.browser.close().catch(() => {}); await closeApp(w.app); try { atrium('kill', id, '--yes', '--delete'); } catch (e) { log('kill ' + e.message.slice(0, 120)); } }
}
// 꾸민 세션: 부모 둘(★)과 하위 여섯
const HEADS = ['cart-head', 'pay-head'], KIDS = ['bundle-mod', 'coupon-form', 'order-table', 'mail-title', 'search-fix', 'mod-a'], NOW = Date.now(), MIN = 60000;
async function cast() {
  const have = idsOf(); for (const n of [...HEADS, ...KIDS]) if (!have[n]) call('session.spawn', { cwd: DIR, kind: 'shell', name: n }); await sleep(3000);
  const ids = idsOf(); for (const n of HEADS) call('session.channel', { session: ids[n], on: true }); check('꾸밀 세션이 떴다', [...HEADS, ...KIDS].every((n) => ids[n]));
}
const idle = { state: 'ready', turn: { startedAt: NOW - 20 * MIN, endedAt: NOW - 12 * MIN }, lastAnswerAt: NOW - 12 * MIN }, work = (m) => ({ state: 'working', turn: { startedAt: Date.now() - m * MIN, endedAt: null } });
const kid = (up, role, x) => ({ ...x, branch: { child: true, parentSessionId: up, role } }), NAMES = ['로그인 폼 조사', '전체 시험 돌리기', '문서 찾기', '색 이름 모으기'];
const SUBS = (n, bad = 0) => ({ total: n + bad, running: n, failed: bad, cancelled: 0, items: [...Array.from({ length: n }, (_, i) => ({ name: NAMES[i], state: 'running', startedAt: Date.now() - (60 + i) * 1000, now: { k: 'tool', tool: 'Read', input: { file_path: 'src/auth.js' } } })), ...Array.from({ length: bad }, () => ({ name: '실패한 갈래', state: 'failed', startedAt: Date.now() - 90000, endedAt: Date.now() - 30000 }))] });
const SHELLS = [{ kind: 'shell', label: '개발 서버 (npm run dev)', id: 'b1', startedAt: NOW - 14 * MIN }, { kind: 'monitor', label: '배포 로그의 오류 줄', id: 'm1', startedAt: NOW - 3 * MIN }, { kind: 'shell', label: '전체 시험을 다시 돌리고 결과를 파일에 적기: 긴 이름이 잘리는지 보는 셸입니다', id: 'b2', startedAt: NOW - 1 * MIN }], BG = (...i) => ({ n: i.length, kinds: ['shell'], items: i.map((k) => SHELLS[k]) });
const MSGS = (n, more = 0) => Array.from({ length: 12 + more }, (_, k) => ({ seq: k, role: k % 2 ? 'assistant' : 'user', at: NOW - (40 - k) * MIN, text: k % 2 ? '앞의 답 ' + k + '. ' + '줄이 이어집니다. '.repeat(16) : '@' + n + '에게 시킨 일 ' + k, ...(k % 2 ? {} : { who: { k: 'human' } }) }));
// 판의 답을 꾸민다. PC는 session.updated, 휴대폰은 phone.row
const FAKE = ({ patch, talk, phone }) => {
  const api = window.__mt.api, call0 = api.call.bind(api), emit0 = api.emit.bind(api), st = phone ? window.__mtMobile.state : null; Object.assign(window, { __patch: patch, __talk: talk, __subs: {}, __ended: {} });
  const fix = (r) => { const p = r && window.__patch[r.sessionId]; if (!p) return r; return phone ? { ...p, sessionId: r.sessionId, name: r.name, workspaceKey: r.workspaceKey, createdAt: r.createdAt, ...(r.channel ? { channel: true } : {}) } : { ...r, kind: 'claude', hooked: true, model: 'claude-opus-5-6', ...p }; };
  window.__push = () => { if (phone) for (const r of [...st().rows.values()]) { if (window.__patch[r.sessionId]) emit0('phone.row', { rev: st().rev + 0.0001, row: fix(r) }); } else for (const s of [...window.__mt.getState().sessions.values()]) if (window.__patch[s.sessionId]) emit0('session.updated', fix(s)); };
  window.__set = (id, x) => { window.__patch[id] = { ...window.__patch[id], ...x }; window.__push(); };
  api.call = async (m, p, o) => {
    const id = p && (p.session || p.sessionId), all = window.__talk[id] || [];
    if (m === 'session.read' && window.__patch[id]) { const more = p.afterSeq !== undefined && p.afterSeq >= 0; return { ok: true, rec: 'r-' + id, messages: more ? all.filter((x) => x.seq > p.afterSeq) : all, ...(more ? {} : { firstSeq: 0, more: false }), lastSeq: all.length - 1, subs: window.__subs[id] || null, bgEnded: window.__ended[id] || [], turn: window.__patch[id].turn || null }; }
    if (['session.markSeen', 'session.wake'].includes(m) && window.__patch[id]) return {};
    return call0(m, p, o);
  };
  api.emit = (ev, d) => emit0(ev, phone ? (ev === 'phone.row' && d ? { ...d, row: fix(d.row) } : d) : ev === 'session.updated' ? fix(d) : d); window.__push();
};
const BLOCK = (sel) => {
  const e = document.querySelector(sel), q = (s) => e.querySelector(s), B = (x) => { if (!x) return null; const b = x.getBoundingClientRect(); return { t: Math.round(b.top), b: Math.round(b.bottom), l: Math.round(b.left), r: Math.round(b.right) }; }, T = (x) => x.innerText.replace(/\s+/g, ' ').trim(), x = q('[data-role=read-runs]'), g = q('[data-role=read-log]'), ls = q('[data-role=read-runs-list]'), end = [...g.querySelectorAll('[data-role=read-answer], [data-role=read-now]')].pop(), sum = q('.rv-runs .sum');
  return { on: !!x, bar: sum ? T(sum) : null, sumFit: sum ? sum.querySelector('.n').scrollWidth - sum.querySelector('.n').clientWidth : 0, open: x && x.dataset.open === '1', kinds: [...e.querySelectorAll('.rv-runs .kd')].map((k) => [k.dataset.kind, k.dataset.open, k.querySelector('.hd') ? T(k.querySelector('.hd')) : '', [...k.querySelectorAll('.ro')].map(T)]),
    lines: x ? x.querySelectorAll('.hd, .ro').length : 0, box: B(x), h: x ? x.offsetHeight : 0, listH: ls ? ls.clientHeight : 0, log: B(g), bottom: B(q('[data-role=read-status]')), foot: B(q('[data-role=read-foot]')), gap: end ? Math.round(B(g).b - end.getBoundingClientRect().bottom) : null, end: end && end.dataset.role === 'read-now' ? end.dataset.k + ': ' + T(end) : null, atEnd: g.scrollHeight - g.scrollTop - g.clientHeight < 2, wide: Math.max(g.scrollWidth - g.clientWidth, x ? x.scrollWidth - x.clientWidth : 0), rvH: q('.rv').clientHeight, stop: !!q('[data-role=read-stop]') || !!q('[data-action=talk-stop]'), steer: !!q('[data-action=talk-steer]'), down: !!q('[data-action=read-down]') };
};
const kindsOf = (x) => x.kinds.map((k) => k[0]).join();
// 네 종류를 하나씩, 그리고 많이
const FEW = (ids) => ({ 'cart-head': { ...work(6), background: BG(0) }, 'bundle-mod': kid(ids['cart-head'], 'moderator', idle), 'mod-a': kid(ids['bundle-mod'], 'worker', work(2)), 'coupon-form': kid(ids['cart-head'], 'worker', { ...work(3), lastPrompt: '쿠폰 입력 칸이 두 번 나오는 것을 고쳐라' }) });
const MANY = (ids) => ({ 'cart-head': { ...work(6), background: BG(0, 1) }, 'order-table': kid(ids['cart-head'], 'worker', { ...work(8), lastPrompt: '주문 표의 정렬을 고쳐라' }), 'mail-title': kid(ids['cart-head'], 'worker', { state: 'waiting', waitingSince: Date.now() - 2 * MIN, turn: { startedAt: NOW - 9 * MIN, endedAt: null }, ask: { kind: 'permission', tool: 'Bash', summary: 'Bash: npm run deploy' } }), 'search-fix': kid(ids['cart-head'], 'worker', { state: 'error', error: { message: 'API 오류 529' } }) });
const REST = { state: 'working', rest: true, turn: { startedAt: NOW - 5 * MIN, endedAt: NOW - 2 * MIN }, background: BG(0) };
const none = (ids) => Object.fromEntries([...HEADS, ...KIDS].map((n) => [n, { ...idle, rest: undefined, background: null, ask: undefined, error: undefined, waitingSince: undefined, branch: KIDS.includes(n) ? { child: true, parentSessionId: ids['cart-head'], role: 'worker' } : { child: false }, lastPrompt: '쿠폰 칸을 고쳐라' }]));

async function pc() {
  const ids = idsOf(), w = await openWin([1920, 1080]), { page } = w, C = '[data-talk][data-name="cart-head"]'; call('settings.set', { key: 'workLight', value: 'on' });
  const set = async (l) => { await page.evaluate((x) => { for (const [id, v] of x) window.__patch[id] = { ...window.__patch[id], ...v }; window.__push(); }, Object.entries(l).map(([n, v]) => [ids[n], v])); await sleep(400); }, subs = async (v, n = 'cart-head') => { await page.evaluate(([id, x]) => { window.__subs[id] = x; }, [ids[n], v]); await sleep(2600); };
  const see = (sel = C) => page.evaluate(BLOCK, sel), shot = (f, sel = C) => page.locator(sel).screenshot({ path: path.join(OUT, 'pc-' + f + '.png') }), head = async (k) => { await page.click(C + ' [data-role=read-runs] [data-kind=' + k + '] .hd'); await sleep(300); };
  try {
    await page.evaluate(FAKE, { patch: Object.fromEntries(Object.entries(none(ids)).map(([n, v]) => [ids[n], v])), talk: Object.fromEntries([...HEADS, ...KIDS].map((n) => [ids[n], MSGS(n)])), phone: false }); await sleep(500);
    if (!(await page.$('[data-role=talks]'))) await page.keyboard.press('Tab'); await page.waitForSelector(C, { timeout: 15000 }); await sleep(2500);
    let x = await see(); check('도는 것이 없으면 덩어리도 자리도 없다', !x.on && x.log.b === x.bottom.t && !x.end, x);
    await set(FEW(ids)); await subs(SUBS(1)); x = await see(); await shot('four'); check('네 종류가 하나씩: 차례대로 네 줄, 머리줄 없음', kindsOf(x) === 'subs,shell,mod,worker' && x.lines === 4 && x.kinds.every((k) => !k[2]) && /^개발 서버/.test(x.kinds[1][3][0]) && /14분/.test(x.kinds[1][3][0]) && /워커 1 작업 중/.test(x.kinds[2][3][0]) && /쿠폰 입력 칸/.test(x.kinds[3][3][0]) && x.box.b === x.bottom.t && x.wide <= 0 && x.atEnd, x);
    await set(MANY(ids)); await subs(SUBS(3)); x = await see(); await shot('folded'); await page.screenshot({ path: path.join(OUT, 'pc-folded-full.png') });
    check('많으면 줄이 많은 종류부터 머리줄로 접고, 기다림과 오류는 남는다', kindsOf(x) === 'subs,shell,mod,worker' && x.kinds[3][1] === '0' && x.kinds[3][3].length === 2 && /@mail-title/.test(x.kinds[3][3][0]) && /@search-fix/.test(x.kinds[3][3][1]) && /답 대기 1/.test(x.kinds[3][2]) && /오류 1/.test(x.kinds[3][2]) && x.kinds[0][1] === '0' && !x.kinds[0][3].length && x.atEnd && x.wide <= 0, x);
    await head('subs'); x = await see(); await shot('opened'); check('머리줄을 누르면 그 종류가 제자리에서 펴진다', x.kinds[0][1] === '1' && x.kinds[0][3].length === 3 && x.listH <= x.rvH * 0.4 + 1 && x.atEnd, x);
    await head('worker'); x = await see(); check('다른 종류를 펴도 먼저 편 것은 그대로다', x.kinds[0][1] === '1' && x.kinds[3][1] === '1' && x.kinds[3][3].length === 4 && x.listH <= x.rvH * 0.4 + 1 && x.log.b - x.log.t > 200, x); await head('subs'); await head('worker'); x = await see(); check('다시 누르면 접힌다', x.kinds[0][1] === '0' && x.kinds[3][1] === '0', x.kinds);
    await page.click(C + ' [data-role=read-crew-row][data-name=mail-title]'); await sleep(1200); check('워커 줄을 누르면 그 하위의 칸이 열린다', !!(await page.$('[data-talk][data-name=mail-title]')), ''); await page.screenshot({ path: path.join(OUT, 'pc-guest.png') }); await page.click(C + ' [data-role=read-crew-row][data-name=mail-title]').catch(() => {}); await sleep(1200);
    // 턴이 끝나고 셸만 돈다
    await set({ ...none(ids), 'cart-head': REST }); await subs(null); x = await see(); await shot('rest'); check('뒤 일만 돌면 대화는 끝난 턴이고 셸은 아래 덩어리에만', /^done:/.test(x.end || '') && !x.stop && !x.steer && kindsOf(x) === 'shell' && x.lines === 1, x);
    await set({ 'cart-head': { ...work(0), rest: undefined } }); x = await see(); check('스스로 다시 시작하면 생각하는 중', /^work:/.test(x.end || '') && x.stop, x.end); await set({ 'cart-head': REST });
    await page.evaluate((id) => { window.__ended[id] = ['b1']; window.__set(id, { state: 'working', rest: undefined, turn: { startedAt: Date.now(), endedAt: null } }); }, ids['cart-head']); await sleep(2600); check('기록에 끝났다고 적힌 셸은 바로 빠진다', !(await see()).on, ''); await page.evaluate((id) => { window.__ended[id] = []; }, ids['cart-head']);
    // 좁은 칸과 낮은 칸
    await set(none(ids)); await set({ ...FEW(ids), ...MANY(ids) }); await subs(SUBS(3)); await w.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1920, 430)); await sleep(1500); x = await see(); await shot('low'); check('낮은 칸은 수만 적은 한 줄', x.bar && !x.open && x.h < 40 && x.wide <= 0, x); await page.click(C + ' [data-action=read-runs]'); await sleep(300); x = await see(); check('누르면 열리고 대화가 남는다', x.open && x.kinds.length === 4 && x.log.b - x.log.t > 40, x); await page.click(C + ' [data-action=read-runs]'); await w.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1920, 1080)); await sleep(1200);
    // 캔버스 카드: 서브에이전트와 셸만
    await page.keyboard.press('Escape'); await page.evaluate(() => document.activeElement && document.activeElement.blur()); await page.keyboard.press('Tab'); await sleep(1500); const K = '.mt-node[data-name="cart-head"]', at = await page.$(K + ' [data-role=read-view]'); if (at) { x = await see(K); await shot('card', K).catch(() => {}); check('캔버스 카드에는 서브에이전트와 셸만', x.on && !x.kinds.some((k) => ['mod', 'worker'].includes(k[0])), x); } else check('캔버스 카드를 찾았다', false, await page.evaluate(() => [...document.querySelectorAll('[data-role=read-view]')].map((e) => { const p = e.closest('[data-name]'); return p && p.className; })));
    check('페이지 오류 없음', !w.errs.length, w.errs);
  } finally { await closeApp(w.app); }
}

async function phone() {
  const ids = idsOf(), { rowOf } = await import('../../../backend/src/phone.mjs'), ph = await openPhone(), { pg } = ph, C = '[data-role=mp-talk][data-name="cart-head"]'; call('settings.set', { key: 'language', value: 'ko' });
  const row = (n, x) => { const { sessionId, name, workspaceKey, createdAt, channel, ...r } = rowOf({ sessionId: ids[n], name: n, kind: 'claude', hooked: true, model: 'claude-opus-5-6', channel: HEADS.includes(n), ...x }); return r; }, base = none(ids), cur = {};
  const set = async (l) => { for (const [n, v] of Object.entries(l)) cur[n] = { ...base[n], ...cur[n], ...v }; await pg.evaluate((x) => { for (const [id, v] of x) window.__patch[id] = v; window.__push(); }, Object.keys(l).map((n) => [ids[n], row(n, cur[n])])); await sleep(400); }, subs = async (v) => { await pg.evaluate(([id, x]) => { window.__subs[id] = x; }, [ids['cart-head'], v]); await sleep(2600); };
  const see = (sel = C) => pg.evaluate(BLOCK, sel), shot = (f) => pg.screenshot({ path: path.join(OUT, 'm-' + f + '.png') }), tap = async () => { await pg.tap(C + ' [data-action=read-runs]'); await sleep(350); }, reset = async () => { for (const n of Object.keys(cur)) delete cur[n]; await set(base); };
  try {
    await pg.evaluate(FAKE, { patch: Object.fromEntries(Object.entries(base).map(([n, v]) => [ids[n], row(n, v)])), talk: Object.fromEntries([...HEADS, ...KIDS].map((n) => [ids[n], MSGS(n)])), phone: true }); await sleep(500);
    await pg.tap('[data-action=mp-tab-talks]'); await sleep(500); await pg.tap('[data-role=talk-card][data-name=cart-head]'); await pg.waitForSelector(C); await sleep(1500);
    let x = await see(); await shot('none'); check('도는 것이 없어도 대화 끝에 16~24px가 있다', !x.on && x.atEnd && x.gap >= 16 && x.gap <= 24, x);
    await set(FEW(ids)); await subs(SUBS(1)); x = await see(); await shot('four'); check('네 종류: 수만 적은 한 줄, 대화는 끝에 머문다', x.bar === '서브에이전트 1 · 셸 1 · 모더레이터 1 · 워커 1' && x.lines === 1 && x.h <= 48 && x.sumFit <= 0 && x.wide <= 0 && x.atEnd && x.gap >= 16 && x.box.b === x.bottom.t, x);
    await set(MANY(ids)); await subs(SUBS(3)); x = await see(); await shot('closed'); check('기다림과 오류의 수가 제 색으로 붙는다', x.bar === '서브에이전트 3 · 셸 2 · 모더레이터 1 · 워커 4 1 1' && x.sumFit <= 0 && x.wide <= 0, x);
    await tap(); x = await see(); await shot('open'); check('누르면 입력칸 위에 목록이 열린다', x.open && kindsOf(x) === 'subs,shell,mod,worker' && x.listH <= x.rvH * 0.4 + 1 && x.box.b === x.bottom.t && x.atEnd && x.wide <= 0, x); await tap(); check('다시 누르면 한 줄이다', !(await see()).open, '');
    await set({ 'cart-head': { background: BG(1) } }); x = await see(); check('감시도 셸에 센다', /셸 1/.test(x.bar), x.bar);
    // 끝 따라가기와 내려가기 단추
    await pg.evaluate((s) => { document.querySelector(s + ' [data-role=read-log]').scrollTop = 200; }, C); await sleep(400); x = await see(); check('위로 올리면 내려가기 단추', x.down && !x.atEnd, x); await shot('up'); await pg.tap(C + ' [data-action=read-down]'); await sleep(400); x = await see(); check('단추로 끝까지 내려간다', x.atEnd && !x.down, x);
    await pg.evaluate(([id, l]) => { window.__talk[id] = l; }, [ids['cart-head'], MSGS('cart-head', 2)]); await sleep(2800); x = await see(); check('새 글을 따라간다', x.atEnd && x.gap >= 16, x);
    await reset(); await subs(null); await set({ 'cart-head': REST }); x = await see(); await shot('rest'); check('뒤 일만 돌면 대화는 끝난 턴이다', /^done:/.test(x.end || '') && !x.stop && !x.steer && x.bar === '셸 1', x);
    await reset(); await set({ ...FEW(ids), ...MANY(ids) }); await subs(SUBS(3)); await pg.setViewportSize({ width: 320, height: 568 }); await sleep(700); x = await see(); await shot('320'); check('폭 320에서 넘치지 않고 잘리지 않는다', x.wide <= 0 && x.sumFit <= 0 && x.h <= 48, x); await pg.setViewportSize({ width: 360, height: 700 }); await sleep(700); x = await see(); await shot('360'); check('폭 360은 한 줄에 다 든다', x.wide <= 0 && x.sumFit <= 0 && x.h <= 44, x);
    check('페이지 오류 없음', !ph.errs.length, ph.errs);
  } finally { await ph.browser.close().catch(() => {}); }
}
async function stop() {
  for (const [n, id] of Object.entries(idsOf())) { try { atrium('kill', id, '--yes', '--delete'); } catch (e) { log('kill ' + n + ' ' + e.message.slice(0, 120)); } }
  try { log(atrium('backend', 'stop').trim()); } catch (e) { log('stop ' + e.message.slice(0, 200)); }
}

try { await { setup, cast, pc, phone, live, stop }[WHAT](); } catch (e) { check('실행', false, e.stack || e.message); }
const fail = results.filter((x) => !x.ok);
fs.writeFileSync(path.join(OUT, WHAT + '-results.json'), JSON.stringify(results, null, 1));
log((fail.length ? 'FAIL ' : 'OK ') + (results.length - fail.length) + '/' + results.length);
process.exit(fail.length ? 1 : 0);
