// 읽기 화면 아래의 "도는 일" 덩어리(서브에이전트, 백그라운드 셸, 모더레이터, 워커)와, 턴이 끝나고 뒤 일만 도는 동안의 대화 끝. PC와 휴대폰을 함께 본다
// live: 진짜 haiku 한 세션. 뒤 셸과 서브에이전트를 한꺼번에 띄우고(1), 턴이 끝나고 셸만 도는 동안(2)과 그때 보낸 글(3), 셸이 끝나 스스로 이어 갈 때(4)를 "내 대화"의 칸, 휴대폰의 "내 대화"와 세션 화면에서 찍고 적는다
// 따로 띄운 개발용 판(atrium-dev-foot, 48153, backend/.dev/ft-*)만 쓴다. 그림·결과는 experiments/run-block/(저장소 밖). live에 둘째 값을 주면 그림 이름 앞에 붙는다
// 실행(앱 빌드 뒤): sh scripts/clean-env.sh node app/test/e2e/run-block.mjs <setup|live|stop>
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const WHAT = process.argv[2] || 'live', BOARD = 'atrium-dev-foot', PORT = '48153', SIM = 48253;
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev'), OUT = path.join(REPO, 'experiments', 'run-block');
const CONVOS = 'C:\\Workspace\\mtask-foot-projects', DIR = 'C:\\Workspace\\mtask-foot';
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
  const root = path.join(os.homedir(), '.claude', 'projects', 'C--Workspace-mtask-foot'), out = [];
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
    const f = await watch((v, s) => s.state === 'ready' && ['pc', 'talk', 'page'].every((k) => v[k] && !v[k].end && !v[k].block && !v[k].subs), 60000); check('다 끝나면 아무것도 없다', !!f, f ? '' : await see()); await shot('4-end');
    const ev = call('session.events', { session: id, sessionId: id, limit: 80 }); log('사건 ' + JSON.stringify(ev).slice(0, 6000));
    check('페이지 오류 없음', !w.errs.length && !ph.errs.length, [w.errs, ph.errs]);
  } finally { fs.writeFileSync(path.join(OUT, tag + 'live-lines.txt'), lines.join('\n')); tools(id, tag); await ph.browser.close().catch(() => {}); await closeApp(w.app); try { atrium('kill', id, '--yes', '--delete'); } catch (e) { log('kill ' + e.message.slice(0, 120)); } }
}
async function stop() {
  for (const [n, id] of Object.entries(idsOf())) { try { atrium('kill', id, '--yes', '--delete'); } catch (e) { log('kill ' + n + ' ' + e.message.slice(0, 120)); } }
  try { log(atrium('backend', 'stop').trim()); } catch (e) { log('stop ' + e.message.slice(0, 200)); }
}

try { await { setup, live, stop }[WHAT](); } catch (e) { check('실행', false, e.stack || e.message); }
const fail = results.filter((x) => !x.ok);
fs.writeFileSync(path.join(OUT, WHAT + '-results.json'), JSON.stringify(results, null, 1));
log((fail.length ? 'FAIL ' : 'OK ') + (results.length - fail.length) + '/' + results.length);
process.exit(fail.length ? 1 : 0);
