// P393 창 시험: 터미널 글 속 파일·폴더 경로를 누르면 연다(PC 창만).
// - PC 창: 셸 세션이 찍은 절대·상대·Git Bash 꼴·따옴표 경로에 올리면 밑줄·알림 글, 그냥 누르기는 열지 않음,
//   Ctrl+누르기는 main의 shell.openPath(폴더 탐색기·파일 기본 앱), 가운데 누르기는 shell.showItemInFolder(시험에서는 가로채 기록만),
//   실행 꼴(.bat)은 보이기만 + 알림, 없는 경로는 밑줄 없음, http 주소 속 경로는 주소로 연다, 노드 고르기로 새지 않음.
// - 원격 웹(휴대폰 흉내, Chromium): 같은 경로에 밑줄이 없다.
// - real 단계: 가로채지 않고 진짜로 폴더 열기·고른 채 보이기를 한 번씩 한 뒤 연 탐색기 창을 닫는다.
// 판: 따로 띄운 개발용 판(atrium-dev-p393, 48108, backend/.dev)만. 창의 원격 디버깅 포트 9589, 휴대폰 흉내 프록시 48118. 한 번에 창·브라우저 하나.
// 실행: node app/test/e2e/p393-paths.mjs <setup|pc|web|real|stop> [round]   결과는 워크트리의 experiments/p393/<round>/(저장소 밖).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { labDir } from './lib/lab.mjs';

const WHAT = process.argv[2] || 'setup';
const TAG = process.argv[3] || 'round-1';
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev');
const OUT = path.join(REPO, 'experiments', 'p393', TAG);
const CONVOS = labDir('mtask-p393-projects');
const F = labDir('mtask-p393-a');
const BOARD = 'atrium-dev-p393', PORT = '48108', DEBUG = '9589', SIM = 48118;
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_|MT_HERDR)/.test(k)) delete process.env[k];
for (const k of Object.keys(process.env)) if (/^(CLAUDECODE|CLAUDE_CODE_|CLAUDE_EFFORT|CLAUDE_PID|CLAUDE_AGENT_SDK|ELECTRON_RUN_AS_NODE)/.test(k)) delete process.env[k];
process.env.MT_E2E_OUT = path.relative(path.join(REPO, 'experiments'), OUT);
const L = await import('./p59-lib.mjs');
const { NAME, LOGIN, LAPTOP_A } = L;
const ENV = {
  ATRIUM_TERMINAL_SESSION: BOARD, ATRIUM_HERDR_SESSION: BOARD, ATRIUM_PORT: PORT,
  ATRIUM_DATA_DIR: path.join(DEV, 'data'), ATRIUM_APP_USERDATA: path.join(DEV, 'app'),
  ATRIUM_CLAUDE_PROJECTS: CONVOS, ATRIUM_CLAUDE_DESKTOP: 'none', ATRIUM_TEST_PREFIX: 'p393-none-',
  ATRIUM_TAILSCALE: path.join(REPO, 'app', 'test', 'e2e', 'p49-fake-tailscale.mjs'), P49_FAKE_TS_PORT: PORT,
  ATRIUM_WEB_HOSTS: NAME + ':' + SIM + ',localhost:' + SIM,
};
Object.assign(process.env, ENV);
fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(CONVOS, { recursive: true });
const { logger, sleep, until, launch, closeApp } = await import('./harness.mjs');
const { assertTestBoard } = await import('./p9-guard.mjs');
assertTestBoard(ENV, { root: DEV });

const log = logger('p393-' + WHAT + '-' + TAG);
const atrium = (...a) => execFileSync(process.execPath, [path.join(REPO, 'backend', 'bin', 'atrium.mjs'), '--dev', ...a], { encoding: 'utf8', env: process.env, timeout: 120000 });
const call = (m, p = {}) => JSON.parse(atrium('--json', 'call', m, JSON.stringify(p)));
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); log((ok ? 'PASS' : 'FAIL') + ' ' + name + (detail !== '' ? ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 1600)) : '')); };
const shot = (pg, name, clip) => pg.screenshot({ path: path.join(OUT, name + '.png'), ...(clip ? { clip } : {}) }).then(() => log('그림 ' + name + '.png')).catch((e) => log('스크린숏 실패 ' + name + ' ' + e.message.slice(0, 80)));
const LIVE = 'paths';
const W = (...p) => path.win32.join(F, ...p);
const LINES = [
  'ABS ' + W('docs') + ' end',
  'FILE src/app.txt:12 end',
  'REL ./notes.md, then ../mtask-p393-a/src/ end',
  'BASH /' + F[0].toLowerCase() + F.slice(2).replaceAll('\\', '/') + '/src end',
  'QUOTE "my dir/x y.txt" end',
  'EXE run.bat end',
  'URL https://example.com/src/app.txt end',
  'NONE src/missing.txt end',
];

async function setupBoard() {
  log(atrium('backend', 'start').trim().slice(0, 300));
  await sleep(1500);
  for (const s of call('session.list')) { try { atrium('kill', s.sessionId, '--yes', '--delete'); } catch (e) { log('옛 세션 끄기 실패', e.message.slice(0, 120)); } }
  for (const d of ['docs', 'src', 'my dir']) fs.mkdirSync(W(d), { recursive: true });
  fs.writeFileSync(W('README.md'), '# mtask-p393-a\n');
  fs.writeFileSync(W('notes.md'), '# notes\n');
  fs.writeFileSync(W('src', 'app.txt'), 'app\n');
  fs.writeFileSync(W('my dir', 'x y.txt'), 'x y\n');
  fs.writeFileSync(W('run.bat'), '@echo p393 should not run\n');
  fs.writeFileSync(W('paths.js'), 'process.stdout.write(' + JSON.stringify(LINES.join('\n') + '\n') + ');\n');
  call('workspace.open', { path: F, select: true });
  const r = call('session.spawn', { cwd: F, kind: 'shell', name: LIVE }); log('띄움', r.sessionId);
  await until(() => call('session.list').some((x) => x.name === LIVE && /shell_/.test(x.state)), 60000, 1500).catch(() => log('셸 준비 기다림 넘김'));
  await sleep(2500);
  try { call('session.send', { target: LIVE, text: 'cls; node paths.js' }); } catch (e) { log('보내기 실패(창에서 다시 친다) ' + e.message.slice(0, 160)); }
  await sleep(2500);
  check('장면: 셸 하나', call('session.list').length === 1);
}

// 터미널 버퍼에서 글을 찾아 그 칸의 화면 자리(가운데)를 돌려준다(입력 줄 메아리를 피하려고 줄 머리 낱말로 찾는다)
const FIND = ([sid, needle, nth]) => {
  const tm = window.__mt.terms.get(sid); if (!tm) return { err: 'no term' };
  const b = tm.buffer.active, screen = tm.element.querySelector('.xterm-screen').getBoundingClientRect();
  const cw = screen.width / tm.cols, ch = screen.height / tm.rows;
  for (let r = 0; r < tm.rows; r++) {
    const s = b.getLine(b.viewportY + r)?.translateToString(true) || '';
    const i = s.indexOf(needle);
    if (i === 0) { const c = i + (nth || 2); return { x: screen.left + (c + 0.5) * cw, y: screen.top + (r + 0.5) * ch, row: r, col: c, line: s, rect: { x: Math.max(0, screen.left - 8), y: Math.max(0, screen.top + (r - 2) * ch), width: Math.min(screen.width + 16, 1100), height: ch * 6 } }; }
  }
  return { err: 'not found', lines: Array.from({ length: tm.rows }, (_, r) => b.getLine(b.viewportY + r)?.translateToString(true)).filter(Boolean).slice(-12) };
};
const CUR = (sid) => { const tm = window.__mt.terms.get(sid); const lk = tm._core._linkifier; const l = lk && ('currentLink' in lk ? lk : lk.value); const c = l && l.currentLink; return c ? { text: c.link.text, path: !!c.link.mtPath } : null; };
const HINT = () => { const h = document.querySelector('[data-role=link-hint]'); return h ? { text: h.textContent, title: h.title } : null; };

async function pc() {
  const sid = call('session.list').find((x) => x.name === LIVE).sessionId;
  for (const lang of ['ko', 'en']) {
    call('settings.set', { key: 'language', value: lang });
    const { app, page } = await launch({ log, env: { ...ENV }, args: ['--remote-debugging-port=' + DEBUG] });
    try {
      // 바깥 앱·탐색기를 띄우지 않게 main의 shell.openPath·showItemInFolder·openExternal을 가로챈다
      const hooked = await app.evaluate(({ shell }) => {
        globalThis.__p393 = [];
        const put = (name, f) => { try { shell[name] = f; } catch {} if (shell[name] !== f) Object.defineProperty(shell, name, { configurable: true, writable: true, value: f }); return shell[name] === f; };
        return put('openPath', async (p) => { globalThis.__p393.push(['openPath', String(p)]); return ''; })
          && put('showItemInFolder', (p) => { globalThis.__p393.push(['showItem', String(p)]); })
          && put('openExternal', async (u) => { globalThis.__p393.push(['openExternal', String(u)]); });
      });
      check('[' + lang + '] shell 가로챔', hooked);
      const calls = () => app.evaluate(() => globalThis.__p393.slice());
      const clear = () => app.evaluate(() => { globalThis.__p393.length = 0; });
      await page.setViewportSize({ width: 1500, height: 950 }).catch(() => {});
      await page.waitForFunction((id) => window.__mt.terms.get(id), sid, { timeout: 30000 });
      await page.evaluate((id) => window.__mt.getState().navigateTo(id, { focusTerminal: true }), sid);
      await sleep(2500);
      let p = await page.evaluate(FIND, [sid, 'ABS ', 8]);
      if (p.err) { await page.evaluate((id) => window.__mt.api.call('terminal.input', { session: id, data: 'cls; node paths.js\r' }), sid); await sleep(3000); p = await page.evaluate(FIND, [sid, 'ABS ', 8]); }
      check('[' + lang + '] 셸 화면에 경로 글', !p.err, p.err ? p : p.line);
      if (p.err) { await shot(page, 'pc-noterm-' + lang); continue; }
      const hover = async (q) => { await page.mouse.move(q.x, q.y + 40); await sleep(200); await page.mouse.move(q.x, q.y); await sleep(900); return { cur: await page.evaluate(CUR, sid), hint: await page.evaluate(HINT) }; };
      const ctrlClick = async (q) => { await page.keyboard.down('Control'); await page.mouse.click(q.x, q.y); await page.keyboard.up('Control'); await sleep(700); };
      const midClick = async (q) => { await page.mouse.click(q.x, q.y, { button: 'middle' }); await sleep(700); };
      const selCount = () => page.evaluate(() => document.querySelectorAll('.react-flow__node.selected').length);

      // 절대 폴더 경로
      let h = await hover(p);
      check('[' + lang + '] 절대 폴더 경로: 밑줄 링크·알림 글(Ctrl·가운데)', h.cur && h.cur.path && h.cur.text === W('docs') && h.hint && /Ctrl/.test(h.hint.text) && h.hint.title === W('docs'), h);
      await shot(page, 'pc-hover-abs-' + lang, p.rect);
      await page.mouse.click(p.x, p.y); await sleep(700);
      check('[' + lang + '] 그냥 누르기는 열지 않음', (await calls()).length === 0, await calls());
      const selBefore = await selCount();
      await hover(p); await ctrlClick(p);
      check('[' + lang + '] 폴더 Ctrl+누르기 → openPath(폴더)', JSON.stringify(await calls()) === JSON.stringify([['openPath', W('docs')]]), await calls());
      check('[' + lang + '] Ctrl+누르기가 판의 노드 고르기로 새지 않음', (await selCount()) === selBefore, { selBefore, after: await selCount() });
      await clear(); await hover(p); await midClick(p);
      check('[' + lang + '] 폴더 가운데 누르기 → showItemInFolder(폴더)', JSON.stringify(await calls()) === JSON.stringify([['showItem', W('docs')]]), await calls());
      // 상대 파일 + 줄 꼬리
      await clear();
      p = await page.evaluate(FIND, [sid, 'FILE ', 7]);
      h = await hover(p);
      check('[' + lang + '] 상대 파일(줄 꼬리 뗌): 작업 폴더 기준 절대 경로', h.cur && h.cur.text === W('src', 'app.txt'), h);
      await shot(page, 'pc-hover-rel-' + lang, p.rect);
      await ctrlClick(p); await hover(p); await midClick(p);
      check('[' + lang + '] 파일 Ctrl+누르기 → openPath, 가운데 → showItem', JSON.stringify(await calls()) === JSON.stringify([['openPath', W('src', 'app.txt')], ['showItem', W('src', 'app.txt')]]), await calls());
      // ./notes.md 와 ../mtask-p393-a/src/
      await clear();
      p = await page.evaluate(FIND, [sid, 'REL ', 6]);
      await hover(p); await ctrlClick(p);
      p = await page.evaluate(FIND, [sid, 'REL ', 'REL ./notes.md, then '.length + 4]);
      h = await hover(p); await ctrlClick(p);
      check('[' + lang + '] ./ 와 ../ 상대 경로(끝 쉼표 뗌)', JSON.stringify(await calls()) === JSON.stringify([['openPath', W('notes.md')], ['openPath', W('src')]]), { calls: await calls(), h });
      // Git Bash 꼴
      await clear();
      p = await page.evaluate(FIND, [sid, 'BASH ', 10]);
      await hover(p); await ctrlClick(p);
      check('[' + lang + '] Git Bash 꼴 /c/…', JSON.stringify(await calls()) === JSON.stringify([['openPath', W('src')]]), await calls());
      // 따옴표 빈칸 경로
      await clear();
      p = await page.evaluate(FIND, [sid, 'QUOTE ', 14]);
      h = await hover(p); await ctrlClick(p);
      check('[' + lang + '] 따옴표로 묶인 빈칸 든 경로', JSON.stringify(await calls()) === JSON.stringify([['openPath', W('my dir', 'x y.txt')]]), { calls: await calls(), h });
      await shot(page, 'pc-hover-quote-' + lang, p.rect);
      // 실행 꼴
      await clear();
      p = await page.evaluate(FIND, [sid, 'EXE ', 6]);
      await hover(p); await ctrlClick(p);
      const toasts = await page.evaluate(() => window.__mt.getState().toasts.map((t) => t.text));
      check('[' + lang + '] .bat Ctrl+누르기 → 실행 안 함, showItem + 알림', JSON.stringify(await calls()) === JSON.stringify([['showItem', W('run.bat')]]) && toasts.some((t) => t.includes('run.bat')), { calls: await calls(), toasts });
      await shot(page, 'pc-exe-toast-' + lang);
      // http 주소 속 경로는 주소
      await clear();
      p = await page.evaluate(FIND, [sid, 'URL ', 'URL https://example.com/'.length + 3]);
      h = await hover(p); await ctrlClick(p);
      check('[' + lang + '] http 주소 속 src/app.txt는 주소로(경로 아님)', h.cur && !h.cur.path && JSON.stringify(await calls()) === JSON.stringify([['openExternal', 'https://example.com/src/app.txt']]), { calls: await calls(), h });
      // 없는 경로
      await clear();
      p = await page.evaluate(FIND, [sid, 'NONE ', 8]);
      h = await hover(p); await ctrlClick(p); await midClick(p);
      check('[' + lang + '] 없는 경로는 밑줄 없음·열지 않음', !h.cur && (await calls()).length === 0, { calls: await calls(), h });
      const nav = await page.evaluate(() => location.href);
      check('[' + lang + '] 판 창은 그 자리', /dist\/index\.html|^file:/.test(nav), nav);
    } finally { await closeApp(app); }
  }
}

async function pair(pg) {
  await pg.goto('http://localhost:' + SIM + '/');
  await pg.waitForSelector('[data-role=pair]', { timeout: 30000 });
  await pg.fill('[data-field=pair-code]', call('device.code').code);
  await pg.click('[data-action=pair-submit]');
  await pg.waitForFunction(() => window.__mt && window.__mt.getState().boardLoaded && window.__mt.api.conn.phase === 'open', null, { timeout: 60000 });
  await sleep(1200);
}

async function web() {
  const pw = await import('playwright');
  const toUrl = (p) => 'file:///' + p.replace(/\\/g, '/');
  const { startTsSim } = await import(toUrl(path.join(REPO, 'backend', 'tools', 'ts-sim-proxy.mjs')));
  const sim = startTsSim({ listen: SIM, target: Number(PORT), name: NAME, login: LOGIN, keepOrigin: true }); sim.cfg.ip = LAPTOP_A;
  await sim.ready;
  const sid = call('session.list').find((x) => x.name === LIVE).sessionId;
  call('settings.set', { key: 'language', value: 'ko' });
  const pwDir = path.join(process.env.LOCALAPPDATA || '', 'ms-playwright');
  const chromeExe = (() => { try { return fs.readdirSync(pwDir).filter((x) => /^chromium-\d+$/.test(x)).sort().reverse().map((x) => path.join(pwDir, x, 'chrome-win64', 'chrome.exe')).find((f) => fs.existsSync(f)); } catch { return null; } })();
  const browser = await pw.chromium.launch({ headless: true, ...(chromeExe ? { executablePath: chromeExe } : {}) });
  try {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'ko-KR', reducedMotion: 'reduce' });
    const pg = await ctx.newPage();
    const errs = [];
    pg.on('pageerror', (e) => { errs.push(e.message); log('[web pageerror] ' + e.message); });
    await pair(pg);
    check('[web] 웹 어댑터에 경로 열기가 없다', await pg.evaluate(() => !window.mt.pathStat && !window.mt.pathOpen));
    await pg.waitForFunction((id) => window.__mt.terms.get(id), sid, { timeout: 30000 }).catch(() => {});
    await pg.evaluate((id) => window.__mt.getState().navigateTo(id, { focusTerminal: true }), sid).catch(() => {});
    await sleep(3000);
    const p = await pg.evaluate(FIND, [sid, 'ABS ', 8]);
    if (p.err) check('[web] 셸 화면에 경로 글', false, p);
    else {
      await pg.mouse.move(p.x, p.y + 40); await sleep(200); await pg.mouse.move(p.x, p.y); await sleep(900);
      const cur = await pg.evaluate(CUR, sid);
      check('[web] 원격 창: 경로에 밑줄 없음', !cur, cur);
      await shot(pg, 'web-no-path-link', p.rect);
    }
    check('[web] 페이지 오류 없음', errs.length === 0, errs);
    await ctx.close();
  } finally { await browser.close(); sim.close && sim.close(); }
}

// 진짜 탐색기: 폴더 열기 한 번, 고른 채 보이기 한 번. 연 창은 Shell.Application으로 닫는다(그 폴더를 보는 창만)
const closeExplorer = () => {
  const ps = "$s = New-Object -ComObject Shell.Application; $n = 0; foreach ($w in @($s.Windows())) { try { if ($w.Document.Folder.Self.Path -like '" + F + "*') { $w.Quit(); $n++ } } catch {} }; $n";
  try { return execFileSync('powershell.exe', ['-NoLogo', '-NoProfile', '-Command', ps], { encoding: 'utf8', timeout: 30000 }).trim(); } catch (e) { return 'err ' + e.message.slice(0, 120); }
};
async function real() {
  const sid = call('session.list').find((x) => x.name === LIVE).sessionId;
  call('settings.set', { key: 'language', value: 'ko' });
  const { app, page } = await launch({ log, env: { ...ENV }, args: ['--remote-debugging-port=' + DEBUG] });
  try {
    await page.setViewportSize({ width: 1500, height: 950 }).catch(() => {});
    await page.waitForFunction((id) => window.__mt.terms.get(id), sid, { timeout: 30000 });
    await page.evaluate((id) => window.__mt.getState().navigateTo(id, { focusTerminal: true }), sid);
    await sleep(2500);
    log('닫기 전 열린 시험 탐색기 창: ' + closeExplorer());
    const p = await page.evaluate(FIND, [sid, 'ABS ', 8]);
    await page.mouse.move(p.x, p.y + 40); await sleep(200); await page.mouse.move(p.x, p.y); await sleep(900);
    await page.keyboard.down('Control'); await page.mouse.click(p.x, p.y); await page.keyboard.up('Control');
    await sleep(3000);
    const n1 = closeExplorer();
    check('[real] 폴더 Ctrl+누르기 → 탐색기 창이 열렸고 닫음', Number(n1) >= 1, n1);
    const q = await page.evaluate(FIND, [sid, 'FILE ', 7]);
    await page.mouse.move(q.x, q.y + 40); await sleep(200); await page.mouse.move(q.x, q.y); await sleep(900);
    await page.mouse.click(q.x, q.y, { button: 'middle' });
    await sleep(3000);
    const n2 = closeExplorer();
    check('[real] 파일 가운데 누르기 → 고른 채 탐색기가 열렸고 닫음', Number(n2) >= 1, n2);
  } finally { await closeApp(app); }
}

async function stopBoard() {
  try { for (const s of call('session.list')) atrium('kill', s.sessionId, '--yes', '--delete'); } catch (e) { log('kill ' + e.message.slice(0, 120)); }
  try { log(atrium('terminal', 'stop', '--yes').slice(0, 200)); } catch (e) { log('terminal stop ' + e.message.slice(0, 120)); }
  try { log(atrium('backend', 'stop').slice(0, 200)); } catch (e) { log('backend stop ' + e.message.slice(0, 120)); }
}

try {
  if (WHAT === 'setup') await setupBoard();
  else if (WHAT === 'pc') await pc();
  else if (WHAT === 'web') await web();
  else if (WHAT === 'real') await real();
  else if (WHAT === 'stop') await stopBoard();
} catch (e) {
  check('시험이 끝까지 돌았다', false, e.stack || e.message);
} finally {
  fs.writeFileSync(path.join(OUT, 'p393-' + WHAT + '.json'), JSON.stringify({ results }, null, 2));
  const bad = results.filter((r) => !r.ok);
  log('결과 ' + (results.length - bad.length) + '/' + results.length + ' 통과' + (bad.length ? ' 실패: ' + bad.map((b) => b.name).join(', ') : ''));
  process.exit(bad.length ? 1 : 0);
}
