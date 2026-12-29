// P392 창 시험: 세션 CPU 배지가 없고, PC 전체 CPU 100% 판 카드가 열리고 닫힌다(실제 개발용 판).
// 판: 따로 띄운 개발용 판(atrium-dev-p392, 48107, 창 원격 디버깅 9588, backend/.dev)만 쓴다. 시험 폴더 atrium-lab\\mtask-p392-a(셸 세션 p392-sh).
// 워커 셸에서 띄운 부하로는 PC 전체가 100%에 닿지 않아(실측 약 60%), 시험 판에서만 ATRIUM_TEST_PC_PCT로 "100%" 기준을 낮춘다(resource-guard.mjs testPcRule).
// 부하(burn.js)는 코어 수만큼 일꾼 스레드를 4분 돌고 스스로 끝난다. 남으면 stop이 이 폴더의 것만 PID로 끈다.
// 실행: node app/test/e2e/p392-cpu.mjs <setup|burn|wait|shots <tag>|settings|unburn|status|stop>
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { labDir } from './lib/lab.mjs';

const WHAT = process.argv[2] || 'status';
const ARG = process.argv[3] || '';
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev');
const OUT = path.join(REPO, 'experiments', 'p392');
const CONVOS = path.join(OUT, 'convos');
const DIR = labDir('mtask-p392-a');
const BOARD = 'atrium-dev-p392', PORT = '48107', DEBUG = 9588;
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_)/.test(k)) delete process.env[k];
process.env.MT_E2E_OUT = path.relative(path.join(REPO, 'experiments'), OUT);
const ENV = {
  ATRIUM_TERMINAL_SESSION: BOARD, ATRIUM_HERDR_SESSION: BOARD, ATRIUM_PORT: PORT,
  ATRIUM_DATA_DIR: path.join(DEV, 'data'), ATRIUM_APP_USERDATA: path.join(DEV, 'app'),
  ATRIUM_CLAUDE_PROJECTS: CONVOS, ATRIUM_CLAUDE_DESKTOP: 'none', ATRIUM_TEST_PREFIX: 'p392-none-', ATRIUM_TEST_PC_PCT: process.env.P392_PCT || '50',
};
Object.assign(process.env, ENV);
fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(CONVOS, { recursive: true });
const { logger, sleep, launch, closeApp } = await import('./harness.mjs');
const { assertTestBoard } = await import('./p9-guard.mjs');
assertTestBoard(ENV, { root: DEV });

const log = logger(`p392-${WHAT}${ARG ? '-' + ARG : ''}`);
const atrium = (...a) => execFileSync(process.execPath, [path.join(REPO, 'backend', 'bin', 'atrium.mjs'), '--dev', ...a], { encoding: 'utf8', env: process.env, timeout: 120000 });
const call = (m, p = {}) => JSON.parse(atrium('--json', 'call', m, JSON.stringify(p)));
const ps = (cmd) => execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', cmd], { encoding: 'utf8', timeout: 30000 }).trim();
const check = (name, ok, detail = '') => log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${JSON.stringify(detail).slice(0, 1500)}` : ''}`);
const sess = (name) => call('session.list').find((s) => s.name === name) || null;
const res = () => call('resources.get', { fresh: true });
const pcCards = () => (call('decision.list').cards || []).filter((c) => c.kind === 'guard' && c.sessionId === '@pc');
const BURN = "const { Worker } = require('node:worker_threads'); const n = require('node:os').cpus().length; console.log('burn pid', process.pid, 'workers', n); for (let i = 0; i < n; i++) new Worker('const end = Date.now() + 4 * 60000; let x = 0; while (Date.now() < end) { x += Math.sqrt(x + 1); }', { eval: true }); setTimeout(() => process.exit(0), 4 * 60000 + 500);\n";

async function setup() {
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(path.join(DIR, 'burn.js'), BURN);
  log(atrium('backend', 'start').trim().slice(0, 300));
  for (const [key, value] of [['language', 'en'], ['guardDetect', true], ['guardLowerPriority', true], ['todoTidyMode', 'off'], ['sleepAfterMin', 0], ['sessionSleepAfterMin', 0]]) { try { call('settings.set', { key, value }); } catch (e) { log(`set ${key}: ${String(e.message).split('\n')[0]}`); } }
  if (!sess('p392-sh')) log(atrium('--json', 'spawn', DIR, '--kind', 'shell', '--name', 'p392-sh').slice(0, 200));
  await sleep(3000);
  log('session ' + JSON.stringify(sess('p392-sh') && sess('p392-sh').state));
}
const PIDS = path.join(OUT, 'burn-pids.json'); // 이 시험이 띄운 부하만(앞에 있던 burn.js는 빼고)
async function burn() {
  const before = new Set(burnPids());
  // 셸 세션은 명령 바 글을 받지 않는다: 창에서 터미널에 친다(p341-guard.mjs shellwin과 같다)
  await withWindow(async (pg) => {
    const id = sess('p392-sh').sessionId;
    await pg.evaluate((sid) => { const st = window.__mt.getState(); if (st.navigateTo) st.navigateTo(sid, { focusTerminal: true }); }, id);
    await sleep(2500); await pg.keyboard.type('node burn.js'); await pg.keyboard.press('Enter'); await sleep(4000);
  });
  const mine = burnPids().filter((p) => !before.has(p));
  fs.writeFileSync(PIDS, JSON.stringify(mine));
  log('burn procs ' + mine.join(','));
}
const burnPids = () => ps("Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | ? { $_.CommandLine -match 'burn\\.js' } | % { $_.ProcessId }").split(/\r?\n/).filter(Boolean).map(Number);
function status() {
  const r = res();
  log(`cpu system=${r.cpu && r.cpu.systemPct} sessions=${r.cpu && r.cpu.sessionsPct} pcCpu=${JSON.stringify(r.pcCpu || null)}`);
  for (const row of r.sessions) log(`row ${row.name} cpu=${row.cpuPct} mem=${row.memMB} guard=${JSON.stringify(row.guard || null)}`);
  log('pc cards ' + JSON.stringify(pcCards().map((c) => ({ id: c.id, name: c.name, guard: c.guard }))));
  return r;
}
async function waitCard(want, ms = 150000) {
  const t0 = Date.now();
  for (;;) {
    const r = res(); const n = pcCards().length;
    log(`t+${Math.round((Date.now() - t0) / 1000)}s system=${r.cpu && r.cpu.systemPct} run=${r.pcCpu ? Math.round((r.pcCpu.ms || 0) / 1000) + 's' : '-'} cards=${n} rowGuard=${JSON.stringify((r.sessions.find((x) => x.name === 'p392-sh') || {}).guard || null)}`);
    if ((want === 'open' && n) || (want === 'closed' && !n)) return Date.now() - t0;
    if (Date.now() - t0 > ms) return null;
    await sleep(5000);
  }
}
async function withWindow(fn) {
  const { app, page } = await launch({ log, env: { ...ENV }, args: [`--remote-debugging-port=${DEBUG}`, '--force-device-scale-factor=1'] });
  try { await page.setViewportSize({ width: 1600, height: 1000 }).catch(() => {}); await sleep(2500); await fn(page); } finally { await closeApp(app); }
}
const shotTo = (pg, name, clip) => pg.screenshot({ path: path.join(OUT, `${name}.png`), ...(clip ? { clip } : {}) });
const boxOf = (pg, sel, pad = 8) => pg.$eval(sel, (e, p) => { const b = e.getBoundingClientRect(); return { x: Math.max(0, b.x - p), y: Math.max(0, b.y - p), width: Math.min(innerWidth - Math.max(0, b.x - p), b.width + 2 * p), height: Math.min(innerHeight - Math.max(0, b.y - p), b.height + 2 * p) }; }, pad);
async function focus(pg) {
  const id = sess('p392-sh').sessionId;
  await pg.evaluate((sid) => { const st = window.__mt.getState(); if (st.navigateTo) st.navigateTo(sid, {}); }, id);
  await sleep(1500);
  return id;
}
async function openTodo(pg) {
  for (let i = 0; i < 20 && !(await pg.$('[data-role="decisions"]')); i++) await sleep(500);
  if (!(await pg.$('[data-role="decisions-list"]'))) await pg.click('[data-role="decisions"]', { timeout: 5000 });
  await pg.waitForSelector('[data-role="decisions-list"]', { timeout: 8000 });
  await sleep(500);
}

async function shots(tag) {
  await withWindow(async (pg) => {
    for (const lang of ['en', 'ko']) {
      call('settings.set', { key: 'language', value: lang }); await sleep(1200);
      const id = await focus(pg);
      const node = `.react-flow__node-session[data-id="${id}"]`;
      const badge = await pg.$(`${node} [data-role="guard-badge"]`);
      const row = res().sessions.find((x) => x.sessionId === id) || {};
      check(`${tag} ${lang}: node has no CPU badge while its CPU is high (cpu ${row.cpuPct}% of PC)`, !badge, badge ? await badge.innerText() : null);
      if (await pg.$(node)) await shotTo(pg, `${tag}-node-${lang}`, await boxOf(pg, node, 12));
      await openTodo(pg);
      const card = await pg.$('[data-role="decision"][data-session="@pc"]');
      check(`${tag} ${lang}: PC to-do card`, !!card, card ? (await card.innerText()).replace(/\s+/g, ' ') : null);
      check(`${tag} ${lang}: no session runaway card`, !(await pg.$('[data-role="decision"][data-kind="guard"]:not([data-session="@pc"])')));
      await shotTo(pg, `${tag}-todo-${lang}`, await boxOf(pg, '[data-role="decisions-list"]', 6));
      await pg.click('[data-role="decisions"]').catch(() => {}); await sleep(300);
      await pg.click('[data-role="resources"]').catch(() => {}); await sleep(700);
      if (await pg.$('[data-role="resources-list"]')) await shotTo(pg, `${tag}-pill-${lang}`, await boxOf(pg, '[data-role="resources-list"]', 6));
      await pg.click('[data-role="resources"]').catch(() => {}); await sleep(300);
    }
    call('settings.set', { key: 'language', value: 'en' });
  });
}
async function settingsShots() {
  await withWindow(async (pg) => {
    for (const lang of ['en', 'ko']) {
      call('settings.set', { key: 'language', value: lang }); await sleep(1000);
      await pg.click('[data-role="top-right"] [data-action="settings-open"]');
      await pg.waitForSelector('[data-role="settings-tabs"]', { timeout: 8000 });
      await pg.click('[data-role="settings-tabs"] [data-tab="resources"]'); await sleep(500);
      await pg.click('[data-action="guard-advanced"]'); await sleep(400);
      const rows = await pg.$$eval('[data-role="resources-settings"] [data-set-id]', (els) => els.map((e) => e.dataset.setId));
      check(`settings ${lang}: resources rows without CPU fields`, rows.includes('guardMemGB') && !rows.some((r) => /Cpu/.test(r)), rows);
      await shotTo(pg, `settings-resources-${lang}`, await boxOf(pg, '[data-role="settings"]', 4));
      await pg.click('[data-action="settings-close"]'); await sleep(400);
    }
    call('settings.set', { key: 'language', value: 'en' });
  });
}
function unburn() { let mine = []; try { mine = JSON.parse(fs.readFileSync(PIDS, 'utf8')); } catch {} const now = new Set(burnPids()); for (const pid of mine.filter((p) => now.has(p))) { try { process.kill(pid); log('killed burn ' + pid); } catch (e) { log('kill ' + pid + ' ' + e.message); } } }
function stop() {
  unburn();
  try { const s = sess('p392-sh'); if (s) log(atrium('kill', s.sessionId, '--yes').trim()); } catch (e) { log('kill', e.message.split('\n')[0]); }
  try { log(atrium('terminal', 'stop', '--yes').trim()); } catch (e) { log('terminal stop', e.message.split('\n')[0]); }
  try { log(atrium('backend', 'stop').trim()); } catch (e) { log('backend stop', e.message.split('\n')[0]); }
}

if (WHAT === 'setup') await setup();
else if (WHAT === 'burn') await burn();
else if (WHAT === 'wait') log(`${ARG || 'open'} after ${await waitCard(ARG || 'open')} ms`);
else if (WHAT === 'shots') await shots(ARG || 'live');
else if (WHAT === 'settings') await settingsShots();
else if (WHAT === 'unburn') unburn();
else if (WHAT === 'status') status();
else if (WHAT === 'stop') stop();
else if (WHAT === 'restart') { try { log(atrium('backend', 'stop').trim()); } catch (e) { log('backend stop', e.message.split('\n')[0]); } await sleep(2000); log(atrium('backend', 'start').trim().slice(0, 200)); } // 조용한 때(메모리)를 비운다
