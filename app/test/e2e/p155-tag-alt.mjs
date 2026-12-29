// P155 창 시험: 판 명령줄의 태그 칩 한 번에 지우기.
// 판: 따로 띄운 개발용 판(atrium-dev-p155, 47924, backend/.dev)만 쓴다. 창의 원격 디버깅 포트 9404. 한 번에 한 창만(메모리).
//   셸 세션 둘(p155-a, p155-b, 시험 폴더 atrium-lab\mtask-p155-a·-b)를 실제로 만든다.
// 실행: sh backend/.dev/clean-env.sh node app/test/e2e/p155-tag-alt.mjs <setup|pc|stop>
// 결과는 워크트리의 experiments/p155/(저장소 밖).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { labDir } from './lib/lab.mjs';

const WHAT = process.argv[2] || 'setup';
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev');
const OUT = path.join(REPO, 'experiments', 'p155');
const CONVOS = path.join(REPO, 'experiments', 'p155', 'convos');
const DIR_A = labDir('mtask-p155-a'), DIR_B = labDir('mtask-p155-b');
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_)/.test(k)) delete process.env[k];
process.env.MT_E2E_OUT = path.relative(path.join(REPO, 'experiments'), OUT);
const ENV = {
  ATRIUM_TERMINAL_SESSION: 'atrium-dev-p155', ATRIUM_HERDR_SESSION: 'atrium-dev-p155', ATRIUM_PORT: '47924',
  ATRIUM_DATA_DIR: path.join(DEV, 'data'), ATRIUM_APP_USERDATA: path.join(DEV, 'app'),
  ATRIUM_CLAUDE_PROJECTS: CONVOS, ATRIUM_CLAUDE_DESKTOP: 'none', ATRIUM_TEST_PREFIX: 'p155-none-',
};
Object.assign(process.env, ENV);
fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(CONVOS, { recursive: true });
const { logger, sleep, launch, closeApp } = await import('./harness.mjs');
const { assertTestBoard } = await import('./p9-guard.mjs');
assertTestBoard(ENV, { root: DEV });

const log = logger(`p155-${WHAT}`);
const atrium = (...a) => execFileSync(process.execPath, [path.join(REPO, 'backend', 'bin', 'atrium.mjs'), '--dev', ...a], { encoding: 'utf8', env: process.env, timeout: 120000 });
const call = (m, p = {}) => JSON.parse(atrium('--json', 'call', m, JSON.stringify(p)));
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 1600)}` : ''}`); };
const AWAKE = ['--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'];
const shotTo = (pg, name, clip) => pg.screenshot({ path: path.join(OUT, `${name}.png`), ...(clip ? { clip } : {}) }).catch((e) => log(`스크린숏 실패 ${name} ${e.message.slice(0, 80)}`));
async function awayWin(app) { return app.evaluate(({ BrowserWindow, screen }) => { const w = BrowserWindow.getAllWindows()[0]; if (!w) return null; const ds = screen.getAllDisplays(); const left = Math.min(...ds.map((d) => d.bounds.x)); const b = w.getBounds(); w.setPosition(left - b.width - 200, 40); return w.getBounds(); }).catch((e) => ({ err: e.message })); }

async function setupBoard() {
  fs.mkdirSync(DIR_A, { recursive: true }); fs.mkdirSync(DIR_B, { recursive: true });
  log(atrium('backend', 'start').trim().slice(0, 300));
  const have = new Set(call('session.list').map((s) => s.name));
  if (!have.has('p155-a')) log(atrium('--json', 'spawn', DIR_A, '--kind', 'shell', '--name', 'p155-a').slice(0, 160));
  if (!have.has('p155-b')) log(atrium('--json', 'spawn', DIR_B, '--kind', 'shell', '--name', 'p155-b').slice(0, 160));
  await sleep(2500);
}

// 명령줄 읽기·쓰기
const cmdVal = (pg) => pg.$eval('[data-role="command"]', (el) => el.value);
async function cmdSet(pg, v) {
  await pg.click('[data-role="command"]');
  await pg.keyboard.press('Control+A'); await pg.keyboard.press('Delete');
  if (v) await pg.keyboard.type(v, { delay: 5 });
  await sleep(150);
}
const caretTo = (pg, n) => pg.$eval('[data-role="command"]', (el, p) => { el.focus(); el.setSelectionRange(p, p); }, n);

async function chipChecks(pg, where) {
  // 1) 칩 뒤 빈칸 다음에서 Backspace 한 번 = 칩 통째로
  await cmdSet(pg, '@p155-a @p155-b ');
  await shotTo(pg, `${where}-chips-before`);
  await pg.keyboard.press('Backspace'); await sleep(150);
  const a1 = await cmdVal(pg);
  await shotTo(pg, `${where}-chips-after-backspace`);
  // 2) 되돌리기
  await pg.keyboard.press('Control+Z'); await sleep(150);
  const a2 = await cmdVal(pg);
  check(`[${where}] Backspace 한 번에 칩이 통째로 지워지고 Ctrl+Z로 돌아온다`, a1 === '@p155-a ' && a2 === '@p155-a @p155-b ', { a1, a2 });
  // 3) 글과 섞인 칩: 칩 바로 앞 Delete, 글 끝 Backspace는 한 글자
  await cmdSet(pg, '@p155-a @p155-b hello');
  await caretTo(pg, 8); await pg.keyboard.press('Delete'); await sleep(150);
  const b1 = await cmdVal(pg);
  await pg.keyboard.press('End'); await pg.keyboard.press('Backspace'); await sleep(150);
  const b2 = await cmdVal(pg);
  check(`[${where}] 칩 앞 Delete = 칩 통째로, 글 끝 Backspace = 한 글자`, b1 === '@p155-a hello' && b2 === '@p155-a hell', { b1, b2 });
  // 4) 한글: 칩 뒤에 한글을 넣고 Backspace는 한 글자, 그 뒤 칩 뒤에서 Backspace는 칩
  await cmdSet(pg, '@p155-a ');
  await pg.keyboard.insertText('안녕'); await sleep(150);
  await pg.keyboard.press('Backspace'); await sleep(150);
  const c1 = await cmdVal(pg);
  await pg.keyboard.press('Backspace'); await sleep(150);
  const c2 = await cmdVal(pg);
  await pg.keyboard.press('Backspace'); await sleep(150);
  const c3 = await cmdVal(pg);
  check(`[${where}] 한글 글자는 한 글자씩, 그다음 Backspace에 칩`, c1 === '@p155-a 안' && c2 === '@p155-a ' && c3 === '', { c1, c2, c3 });
  // 5) 여러 줄: 둘째 줄 칩
  await cmdSet(pg, '@p155-a first');
  await pg.keyboard.press('Shift+Enter'); await pg.keyboard.type('ask @p155-b', { delay: 5 }); await sleep(150);
  await pg.keyboard.press('Backspace'); await sleep(150);
  const d1 = await cmdVal(pg);
  check(`[${where}] 둘째 줄 글 사이 칩도 Backspace 한 번에(줄바꿈은 남는다)`, d1 === '@p155-a first\nask ', { d1 });
  await cmdSet(pg, '');
}

async function pc() {
  const { app, page } = await launch({ log, env: { ...ENV }, args: ['--remote-debugging-port=9404', ...AWAKE] });
  try {
    await awayWin(app);
    await page.setViewportSize({ width: 1584, height: 921 }).catch(() => {});
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await sleep(2500);
    // ---- 판의 명령줄 ----
    await chipChecks(page, 'board');
  } finally { await closeApp(app); }
}

async function stopBoard() {
  for (const s of call('session.list').filter((x) => /^p155-/.test(x.name))) { try { atrium('kill', s.name, '--yes'); } catch (e) { log(`kill ${s.name} ${e.message.slice(0, 100)}`); } }
  await sleep(2000);
  try { log(atrium('terminal', 'stop', '--yes').slice(0, 200)); } catch (e) { log(`terminal stop ${e.message.slice(0, 120)}`); }
  try { log(atrium('backend', 'stop').slice(0, 200)); } catch (e) { log(`backend stop ${e.message.slice(0, 120)}`); }
}

try {
  if (WHAT === 'setup') await setupBoard();
  else if (WHAT === 'pc') await pc();
  else if (WHAT === 'stop') await stopBoard();
} catch (e) {
  check('시험이 끝까지 돌았다', false, e.stack || e.message);
} finally {
  fs.writeFileSync(path.join(OUT, `p155-${WHAT}.json`), JSON.stringify({ results }, null, 2));
  const bad = results.filter((r) => !r.ok);
  log(`결과 ${results.length - bad.length}/${results.length} 통과${bad.length ? ` 실패: ${bad.map((b) => b.name).join(', ')}` : ''}`);
  process.exit(bad.length ? 1 : 0);
}
