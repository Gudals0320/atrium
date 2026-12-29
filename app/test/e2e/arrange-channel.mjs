// 내 채널 자동 정렬 창 시험: 정리(board.arrange)를 누르면 '내 채널'(★) 세션이 워크스페이스 왼쪽 위 첫 열에 위에서 아래로 서고, 나머지는 그 오른쪽.
// 판: 따로 띄운 개발용 판(atrium-dev-archan, 48137, 이 워크트리의 backend/.dev)만. 창 원격 디버깅 9637. 새로 만든 폴더 atrium-lab\\mtask-archan-a만 워크스페이스로 연다(세션은 모두 셸).
// 장면: lead, worker(lead의 하위), solo, ch-a·ch-b(★, 흩어 둔다). 정리 전·뒤와 판 전체 정리 뒤를 찍고 되돌린다.
// 실행(워크트리 뿌리): node app/test/e2e/arrange-channel.mjs <run|clean>   결과·그림은 experiments/arrange-channel/(저장소 밖)
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { labDir } from './lib/lab.mjs';

const STAGE = process.argv[2] || 'run';
if (!['run', 'clean'].includes(STAGE)) throw new Error('run|clean');
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev');
const OUT = path.join(REPO, 'experiments', 'arrange-channel');
const FOLDER = labDir('mtask-archan-a');
const BOARD = { session: 'atrium-dev-archan', port: 48137, cdp: 9637 };
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_|MT_HERDR)/.test(k)) delete process.env[k]; // 실제 판의 값을 물려받지 않는다
for (const k of Object.keys(process.env)) if (/^(CLAUDECODE|CLAUDE_CODE_|CLAUDE_EFFORT|CLAUDE_PID|CLAUDE_AGENT_SDK|ELECTRON_RUN_AS_NODE)/.test(k)) delete process.env[k];
const ENV = {
  ATRIUM_TERMINAL_SESSION: BOARD.session, ATRIUM_HERDR_SESSION: BOARD.session, ATRIUM_PORT: String(BOARD.port),
  ATRIUM_DATA_DIR: path.join(DEV, 'data'), ATRIUM_APP_USERDATA: path.join(DEV, 'app'),
  ATRIUM_CLAUDE_PROJECTS: labDir('mtask-archan-none'), ATRIUM_CLAUDE_DESKTOP: 'none', ATRIUM_TEST_PREFIX: 'archan-none-', MT_E2E_OUT: 'arrange-channel',
};
Object.assign(process.env, ENV);
fs.mkdirSync(OUT, { recursive: true });
const { logger, sleep, APP_ROOT } = await import('./harness.mjs');
const { assertTestBoard } = await import('./p9-guard.mjs');
assertTestBoard(ENV, { root: DEV });

const log = logger('arrange-channel-' + STAGE);
const atrium = (...a) => execFileSync(process.execPath, [path.join(REPO, 'backend', 'bin', 'atrium.mjs'), '--dev', ...a], { encoding: 'utf8', env: process.env, timeout: 180000 });
const call = (m, p = {}) => JSON.parse(atrium('--json', 'call', m, JSON.stringify(p)));
const sessions = () => call('session.list');
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); log((ok ? 'PASS ' : 'FAIL ') + name + (detail !== '' ? ' — ' + JSON.stringify(detail).slice(0, 900) : '')); };

if (STAGE === 'clean') {
  try { for (const s of sessions()) { try { atrium('kill', s.sessionId, '--yes', '--delete'); } catch (e) { log('끄기 실패', s.name, e.message.slice(0, 160)); } } } catch (e) { log('목록 실패', e.message.slice(0, 160)); }
  try { log('터미널 멈춤', atrium('terminal', 'stop', '--yes').trim().slice(0, 200)); } catch (e) { log('터미널 멈춤 실패', e.message.slice(0, 200)); }
  try { log('백엔드 멈춤', atrium('backend', 'stop').trim().slice(0, 200)); } catch (e) { log('백엔드 멈춤 실패', e.message.slice(0, 200)); }
  try { fs.rmSync(FOLDER, { recursive: true, force: true }); } catch (e) { log('폴더 지우기 실패', e.message.slice(0, 120)); }
  process.exit(0);
}

const shell = (name, extra = {}) => { const r = call('session.spawn', { cwd: FOLDER, name, kind: 'shell', ...extra }); log('띄움 ' + name + ' ' + r.sessionId); return r.sessionId; };
const nodesNow = () => { const by = new Map(sessions().map((s) => [s.sessionId, s.name])); return call('board.get').nodes.filter((n) => by.has(n.session_id)).map((n) => ({ name: by.get(n.session_id), x: Math.round(n.x), y: Math.round(n.y), w: Math.round(n.w), h: Math.round(n.h), size: n.size || null })); };
let app = null, page = null;
const shot = async (name) => { await page.screenshot({ path: path.join(OUT, name + '.png') }); log('그림 experiments/arrange-channel/' + name + '.png'); };

try {
  fs.mkdirSync(FOLDER, { recursive: true });
  log(atrium('backend', 'start').trim().slice(0, 300));
  try { atrium('settings', 'set', 'tray', 'off'); } catch {}
  try { atrium('settings', 'set', 'language', 'ko'); } catch {}
  for (const s of sessions()) { try { atrium('kill', s.sessionId, '--yes', '--delete'); } catch {} }
  await sleep(1000);
  const lead = shell('lead'); await sleep(600);
  shell('worker', { parentSessionId: lead });
  shell('solo');
  shell('ch-b'); shell('ch-a');
  await sleep(1500);
  for (const n of ['ch-a', 'ch-b']) call('session.channel', { session: n, on: true });
  const g0 = Object.fromEntries(nodesNow().map((n) => [n.name, n]));
  // 채널을 흩어 둔다(ch-a가 위, ch-b가 아래, 둘 다 lead보다 오른쪽 아래)
  call('board.setNode', { session: 'ch-a', x: g0.lead.x + 2600, y: g0.lead.y + 1500, w: g0['ch-a'].w, h: g0['ch-a'].h });
  call('board.setNode', { session: 'ch-b', x: g0.lead.x + 1200, y: g0.lead.y + 2700, w: g0['ch-b'].w, h: g0['ch-b'].h });
  await sleep(800);
  const ws = call('workspace.list');
  const key = (ws.workspaces || ws).find((w) => String(w.root || '').toLowerCase().includes('mtask-archan-a')).key;

  const { _electron: electron } = await import('playwright');
  app = await electron.launch({ args: ['.', '--dev', '--remote-debugging-port=' + BOARD.cdp], cwd: APP_ROOT, env: process.env, timeout: 60000 });
  page = await app.firstWindow();
  page.on('pageerror', (e) => log('[pageerror] ' + e.message));
  await page.waitForFunction(() => window.__mt && window.__mt.getState().boardLoaded, null, { timeout: 90000 });
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1584, 891));
  await page.waitForFunction(() => !document.querySelector('[data-role=splash]'), null, { timeout: 15000 }).catch(() => {});
  await sleep(2500);
  const fit = async () => { await page.evaluate((k) => window.__mt.getState().fitWorkspace && window.__mt.getState().fitWorkspace(k), key); await sleep(1200); };

  await fit();
  await shot('1-before-arrange');
  const n0 = nodesNow();
  const start = { x: Math.min(...n0.map((n) => n.x)), y: Math.min(...n0.map((n) => n.y)) };
  log('정리 전', n0);
  await page.evaluate((k) => window.__mt.api.call('board.arrange', { workspace: k, apply: true }), key);
  await sleep(2000);
  await fit();
  await shot('2-after-arrange');
  const n1 = nodesNow();
  log('정리 뒤', n1);
  const g = Object.fromEntries(n1.map((n) => [n.name, n]));
  check('ch-a는 영역 왼쪽 위(정리 전 블록의 왼쪽 위)', g['ch-a'].x === start.x && g['ch-a'].y === start.y, { start, a: g['ch-a'] });
  check('ch-b는 같은 열 바로 아래(틈 80)', g['ch-b'].x === start.x && g['ch-b'].y === g['ch-a'].y + g['ch-a'].h + 80, g['ch-b']);
  const colRight = Math.max(g['ch-a'].x + g['ch-a'].w, g['ch-b'].x + g['ch-b'].w);
  check('나머지는 열 오른쪽', ['lead', 'worker', 'solo'].every((n) => g[n].x >= colRight + 200), { colRight, lead: g.lead, worker: g.worker, solo: g.solo });
  check('하위 줄은 그대로(worker는 lead 오른쪽)', g.worker.x > g.lead.x + g.lead.w, g.worker);
  // 판 전체 정리도 같은 규칙
  await page.evaluate(() => window.__mt.api.call('board.arrange', { all: true, apply: true }));
  await sleep(2000);
  await fit();
  await shot('3-after-board-arrange');
  const n2 = Object.fromEntries(nodesNow().map((n) => [n.name, n]));
  const minX = Math.min(...Object.values(n2).map((n) => n.x)), minY = Math.min(...Object.values(n2).map((n) => n.y));
  check('판 전체 정리: 채널 열이 영역 왼쪽 위', n2['ch-a'].x === minX && n2['ch-a'].y === minY && n2['ch-b'].x === minX && n2['ch-b'].y > n2['ch-a'].y, { a: n2['ch-a'], b: n2['ch-b'] });
  await page.evaluate(() => window.__mt.api.call('board.arrange', { all: true, undo: true }));
  await sleep(1000);
  fs.writeFileSync(path.join(OUT, 'nodes.json'), JSON.stringify({ before: n0, after: n1, board: n2 }, null, 2));
} catch (e) {
  check('예외 없음', false, e.stack || e.message);
} finally {
  if (app) await app.close().catch(() => {});
}
const fail = results.filter((r) => !r.ok);
log('결과 ' + (results.length - fail.length) + '/' + results.length);
fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 2));
process.exit(fail.length ? 1 : 0);
