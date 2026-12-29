// k13 창 시험: AGY 터미널 화면의 파일 경로가 한 번만 보이고 Ctrl+누르기로 열린다.
// - agy1: 판이 띄운 AGY 세션(FORCE_HYPERLINK=0) → 경로 글 한 번, 판의 경로 링크(lib/paths.js)로 연다
// - sh1: 셸 노드에서 친 agy(판 env 없음) → AGY가 0x9C에서 끊은 OSC 8을 백엔드가 되이어(hc/osc8-repair.mjs) 한 번, file: 링크를 경로 규칙으로 연다
// - P283 불변식: 그냥 누르기는 열지 않음, Ctrl+누르기 = 열기(shell.openPath), 가운데 누르기 = 탐색기에서 보이기(showItemInFolder), 끌어 고르기는 고르기만
// 판: 따로 띄운 개발용 판(atrium-dev-k13, 48133, backend/.dev/k13)만. 시험 폴더는 AGY 신뢰 기록이 있는 빈 시험 경로를 새로 만든 것.
// 실행: node app/test/e2e/k13-agy-links.mjs <setup|pc|stop> [round]   결과는 experiments/k13/<round>/(저장소 밖)
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { labDir } from './lib/lab.mjs';

const WHAT = process.argv[2] || 'setup';
const TAG = process.argv[3] || 'round-1';
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev', 'k13');
const OUT = path.join(REPO, 'experiments', 'k13', TAG);
const CONVOS = labDir('mtask-k13-projects');
const F = labDir('mtask-p211-a'); // AGY 신뢰 기록이 있는 시험 경로(.atrium/testing.md)
const REL = '프로젝트/2차발표-new/최종발표자료/3d-viewer/사용법.txt';
const ABS = path.join(F, ...REL.split('/'));
const BOARD = 'atrium-dev-k13', PORT = '48133', DEBUG = '9533';
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_|MT_HERDR|FORCE_HYPERLINK)/.test(k)) delete process.env[k];
for (const k of Object.keys(process.env)) if (/^(CLAUDECODE|CLAUDE_CODE_|CLAUDE_EFFORT|CLAUDE_PID|CLAUDE_AGENT_SDK|ELECTRON_RUN_AS_NODE)/.test(k)) delete process.env[k];
process.env.MT_E2E_OUT = path.relative(path.join(REPO, 'experiments'), OUT);
const ENV = {
  ATRIUM_TERMINAL_SESSION: BOARD, ATRIUM_HERDR_SESSION: BOARD, ATRIUM_PORT: PORT,
  ATRIUM_DATA_DIR: path.join(DEV, 'data'), ATRIUM_APP_USERDATA: path.join(DEV, 'app'),
  ATRIUM_CLAUDE_PROJECTS: CONVOS, ATRIUM_CLAUDE_DESKTOP: 'none', ATRIUM_TEST_PREFIX: 'k13-none-',
};
Object.assign(process.env, ENV);
fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(CONVOS, { recursive: true });
const { logger, sleep, until, launch, closeApp } = await import('./harness.mjs');
const { assertTestBoard } = await import('./p9-guard.mjs');
assertTestBoard(ENV, { root: path.join(REPO, 'backend', '.dev') });

const log = logger(`k13-${WHAT}-${TAG}`);
const atrium = (...a) => execFileSync(process.execPath, [path.join(REPO, 'backend', 'bin', 'atrium.mjs'), '--dev', ...a], { encoding: 'utf8', env: process.env, timeout: 120000 });
const call = (m, p = {}) => JSON.parse(atrium('--json', 'call', m, JSON.stringify(p)));
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail !== '' ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 1600)}` : ''}`); };
const shot = (pg, name, clip) => pg.screenshot({ path: path.join(OUT, name + '.png'), ...(clip ? { clip } : {}) }).then(() => log('그림 ' + name + '.png')).catch((e) => log('스크린숏 실패 ' + name + ' ' + e.message.slice(0, 80)));
const PROMPT = '도구 없이 아래 한 줄을 마크다운 그대로 답해 줘: - [' + REL + '](file:///' + F.split('\\').join('/') + '/' + REL + ')';
const sidOf = (name) => (call('session.list').find((x) => x.name === name) || {}).sessionId;
const tail = (name) => { try { const t = JSON.parse(atrium('--json', 'get', name)).screenTail; return Array.isArray(t) ? t.join('\n') : String(t || ''); } catch { return ''; } };

async function setup() {
  log(atrium('backend', 'start').trim().slice(0, 300));
  await sleep(1500);
  for (const s of call('session.list')) { try { atrium('kill', s.sessionId, '--yes', '--delete'); } catch (e) { log('옛 세션 끄기 실패', e.message.slice(0, 120)); } }
  fs.mkdirSync(path.dirname(ABS), { recursive: true }); fs.writeFileSync(ABS, 'k13\n');
  call('workspace.open', { path: F, select: true });
  const a = call('session.spawn', { cwd: F, kind: 'agy', name: 'agy1' }); log('agy1', a.sessionId);
  const s = call('session.spawn', { cwd: F, kind: 'shell', name: 'sh1' }); log('sh1', s.sessionId);
  await sleep(25000);
  log(atrium('input', 'sh1', 'agy\\r', '--cols', '160', '--rows', '40').trim().slice(-200));
  await sleep(25000);
  try { log('agy1 보냄 ' + JSON.stringify(call('session.send', { target: 'agy1', text: PROMPT })).slice(0, 200)); } catch (e) { log('agy1 보내기 실패 ' + e.message.slice(0, 300)); }
  log(atrium('input', 'sh1', PROMPT, '--cols', '160', '--rows', '40').trim().slice(-200)); await sleep(1500);
  log(atrium('input', 'sh1', '\\r', '--cols', '160', '--rows', '40').trim().slice(-200));
  await answers();
}

async function answers() {
  for (const n of ['agy1', 'sh1']) {
    await until(() => /•[^\n]*사용법\.txt/.test(tail(n)), 180000, 3000).catch(() => log(n + ' 답 기다림 넘김'));
    const t = tail(n); log(n + ' 화면 끝:\n' + t.split('\n').filter((l) => /사용법/.test(l)).join('\n'));
    const row = t.split('\n').find((l) => /•/.test(l) && /사용법\.txt/.test(l)) || '';
    // agy1(FORCE_HYPERLINK=0)은 hc 서버 화면에서도 한 번. sh1(판 env 없는 agy)은 hc 서버 화면이 AGY 원 출력대로 두 번(재현) — 되잇기는 창으로 가는 프레임에서 한다
    const times = row.split('사용법.txt').length - 1;
    if (n === 'agy1') check(n + ': 경로가 한 번만 보인다(서버 화면)', times === 1 && row.includes('프로젝트/2차발표'), row);
    else check(n + ': 재현 — AGY 원 출력은 앞 두 글자 빠진 경로가 덧붙어 두 번(서버 화면)', times === 2 && /•\s*젝트\//.test(row), row);
  }
}

const FIND = ([sid, needle, nth]) => {
  const tm = window.__mt.terms.get(sid); if (!tm) return { err: 'no term' };
  const b = tm.buffer.active, screen = tm.element.querySelector('.xterm-screen').getBoundingClientRect();
  const cw = screen.width / tm.cols, ch = screen.height / tm.rows;
  for (let r = tm.rows - 1; r >= 0; r--) {
    const s = b.getLine(b.viewportY + r)?.translateToString(true) || '';
    const i = s.indexOf(needle);
    if (i >= 0 && /•/.test(s)) {
      let c = 0; for (let x = 0, k = 0; x < tm.cols; x++) { const cell = b.getLine(b.viewportY + r).getCell(x); if (!cell || cell.getWidth() === 0) continue; if (k === i + (nth || 2)) { c = x; break; } k += cell.getChars().length || 1; }
      return { x: screen.left + (c + 0.5) * cw, y: screen.top + (r + 0.5) * ch, row: r, col: c, line: s, rect: { x: Math.max(0, screen.left - 8), y: Math.max(0, screen.top + (r - 4) * ch), width: Math.min(screen.width + 16, 1400), height: ch * 8 } };
    }
  }
  return { err: 'not found', lines: Array.from({ length: tm.rows }, (_, r) => b.getLine(b.viewportY + r)?.translateToString(true)).filter(Boolean).slice(-12) };
};

async function pc() {
  call('settings.set', { key: 'language', value: 'ko' });
  const { app, page } = await launch({ log, env: { ...ENV }, args: ['--remote-debugging-port=' + DEBUG] });
  try {
    const hooked = await app.evaluate(({ shell }) => { globalThis.__k13 = []; const o = async (p) => { globalThis.__k13.push(['open', String(p)]); return ''; }; const r = (p) => { globalThis.__k13.push(['reveal', String(p)]); }; const e = async (u) => { globalThis.__k13.push(['external', String(u)]); };
      for (const [k, f] of [['openPath', o], ['showItemInFolder', r], ['openExternal', e]]) { try { shell[k] = f; } catch {} if (shell[k] !== f) Object.defineProperty(shell, k, { configurable: true, writable: true, value: f }); }
      return shell.openPath === o && shell.showItemInFolder === r; });
    check('shell 가로챔', hooked);
    const opened = () => app.evaluate(() => globalThis.__k13.slice());
    await page.setViewportSize({ width: 1600, height: 1000 }).catch(() => {});
    for (const n of ['agy1', 'sh1']) {
      const sid = sidOf(n);
      await page.waitForFunction((id) => window.__mt.terms.get(id), sid, { timeout: 30000 });
      await page.evaluate((id) => window.__mt.getState().navigateTo(id, { focusTerminal: true }), sid);
      await sleep(2500);
      const p = await page.evaluate(FIND, [sid, '사용법.txt', -8]);
      check(n + ': 창 화면에 경로 줄', !p.err, p.err ? p : p.line);
      if (p.err) { await shot(page, n + '-noline'); continue; }
      check(n + ': 창 화면에서도 경로 한 번(앞 글자 빠진 덧붙음 없음)', p.line.split('사용법.txt').length - 1 === 1 && !/[^로]젝트\/2차/.test(p.line), p.line);
      const before = (await opened()).length;
      await page.mouse.move(p.x - 30, p.y + 40); await sleep(200); await page.mouse.move(p.x, p.y); await sleep(900);
      const hint = await page.evaluate(() => { const h = document.querySelector('[data-role=link-hint]'); return h ? { text: h.textContent, title: h.title } : null; });
      check(n + ': 올리면 경로 링크 알림', hint && /Ctrl/.test(hint.text), hint);
      await shot(page, n + '-hover', p.rect);
      await page.mouse.click(p.x, p.y); await sleep(800);
      check(n + ': 그냥 누르기는 열지 않음', (await opened()).length === before, await opened());
      await page.mouse.move(p.x, p.y); await sleep(500);
      await page.keyboard.down('Control'); await page.mouse.click(p.x, p.y); await page.keyboard.up('Control'); await sleep(1200);
      const o1 = (await opened()).slice(before);
      check(n + ': Ctrl+누르기 → 그 파일 열기(한글 경로)', o1.length === 1 && o1[0][0] === 'open' && o1[0][1].toLowerCase() === ABS.toLowerCase(), o1);
      await page.mouse.move(p.x, p.y); await sleep(500);
      await page.mouse.click(p.x, p.y, { button: 'middle' }); await sleep(1200);
      const o2 = (await opened()).slice(before + o1.length);
      check(n + ': 가운데 누르기 → 탐색기에서 보이기', o2.length === 1 && o2[0][0] === 'reveal' && o2[0][1].toLowerCase() === ABS.toLowerCase(), o2);
      const toasts = await page.evaluate(() => window.__mt.getState().toasts.map((t) => t.text));
      check(n + ': 열기 실패·file: 알림 없음', !toasts.some((t) => /file:|열지 못했/.test(t)), toasts);
      // 끌어 고르기: 고르기만 하고 열지 않는다
      const n0 = (await opened()).length;
      await page.mouse.move(p.x - 60, p.y); await page.mouse.down(); await page.mouse.move(p.x + 80, p.y, { steps: 8 }); await page.mouse.up(); await sleep(600);
      const sel = await page.evaluate((id) => { const tm = window.__mt.terms.get(id); return tm.getSelection ? tm.getSelection() : ''; }, sid);
      const dom = await page.evaluate(() => String(window.getSelection && window.getSelection()));
      check(n + ': 링크 위 끌어 고르기는 고르기만(열지 않음)', (await opened()).length === n0 && ((sel && sel.length > 3) || dom.length > 3), { sel, dom: dom.slice(0, 80) });
      await page.mouse.click(5, 5); await sleep(300);
      await shot(page, n + '-after', p.rect);
    }
  } finally { await closeApp(app); }
}

async function stop() {
  for (const s of call('session.list')) { try { atrium('kill', s.sessionId, '--yes', '--delete'); } catch {} }
  try { log(atrium('terminal', 'stop', '--yes').trim()); } catch (e) { log('terminal stop', e.message.slice(0, 120)); }
  try { log(atrium('backend', 'stop').trim()); } catch (e) { log('backend stop', e.message.slice(0, 120)); }
}

try {
  if (WHAT === 'setup') await setup();
  else if (WHAT === 'wait') await answers();
  else if (WHAT === 'restart') { try { log(atrium('backend', 'stop').trim().slice(0, 200)); } catch (e) { log('backend stop', e.message.slice(0, 120)); } await sleep(1500); log(atrium('backend', 'start').trim().slice(0, 200)); check('백엔드 다시 띄움', true); }
  else if (WHAT === 'pc') await pc();
  else if (WHAT === 'stop') await stop();
} catch (e) { check('예외 없음', false, e.stack || e.message); }
const fail = results.filter((r) => !r.ok);
fs.writeFileSync(path.join(OUT, WHAT + '-results.json'), JSON.stringify(results, null, 2));
log(`${WHAT}: ${results.length - fail.length}/${results.length} 통과`);
process.exit(fail.length ? 1 : 0);
