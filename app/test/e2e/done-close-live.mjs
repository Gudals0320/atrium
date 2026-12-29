// done-autoclose 개발용 판 실시험: 끝난 하위 워커를 판이 닫고(doneCloseAfterMin 1분) atrium revive가 같은 대화와 관계로 되살리는지 실제 Claude Code(haiku) 세션으로 본다.
// 판: atrium-dev-autoclose, 47833, backend/.dev. 세션: 리드 ld(haiku, 사람이 말을 걸지 않는다), ld가 띄운 하위 w1(haiku).
// 실행(워크트리 뿌리): node app/test/e2e/done-close-live.mjs <setup|run|stop> [round]   결과는 experiments/done-autoclose/(저장소 밖)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { labDir } from './lib/lab.mjs';

const WHAT = process.argv[2] || 'setup';
const TAG = process.argv[3] || 'round-1';
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev');
const OUT = path.join(REPO, 'experiments', 'done-autoclose', TAG);
const CONVOS = labDir('mtask-autoclose-projects');
const A = labDir('mtask-autoclose-a');
const BOARD = 'atrium-dev-autoclose', PORT = '47833';
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_|MT_HERDR|CLAUDECODE$|CLAUDE_CODE_|CLAUDE_EFFORT|CLAUDE_PID$|CLAUDE_AGENT_SDK|ELECTRON_RUN_AS_NODE$)/.test(k)) delete process.env[k];
const ENV = {
  ATRIUM_TERMINAL_SESSION: BOARD, ATRIUM_HERDR_SESSION: BOARD, ATRIUM_PORT: PORT,
  ATRIUM_DATA_DIR: path.join(DEV, 'data'), ATRIUM_APP_USERDATA: path.join(DEV, 'app'),
  ATRIUM_CLAUDE_PROJECTS: CONVOS, ATRIUM_CLAUDE_DESKTOP: 'none', ATRIUM_TEST_PREFIX: 'autoclose-none-', ATRIUM_USAGE_PROBE: 'off',
  ATRIUM_SLEEP_TICK_MS: '5000', // 닫기 판정도 이 간격으로 돈다
};
Object.assign(process.env, ENV);
fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(CONVOS, { recursive: true });
const { assertTestBoard } = await import('./p9-guard.mjs');
assertTestBoard(ENV, { root: DEV });
const { boardAgent } = await import('./lib/board-agent.mjs');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const LOG = path.join(OUT, WHAT + '.log');
const log = (...a) => { const l = new Date().toISOString().slice(11, 23) + ' ' + a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '); console.log(l); fs.appendFileSync(LOG, l + '\n'); };
const atrium = (...a) => execFileSync(process.execPath, [path.join(REPO, 'backend', 'bin', 'atrium.mjs'), '--dev', ...a], { encoding: 'utf8', env: process.env, timeout: 180000 });
const call = (m, p = {}) => JSON.parse(atrium('--json', 'call', m, JSON.stringify(p)));
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); log((ok ? 'PASS ' : 'FAIL ') + name + (detail !== '' ? ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 1500) : '')); };
const byName = (n) => call('session.list').find((x) => x.name === n);
async function until(fn, ms, gap = 1500) { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) return null; await sleep(gap); } }
const toLead = () => call('delivery.list', { session: 'ld', limit: 60 });

async function setup() {
  log(atrium('backend', 'start').trim().slice(0, 300));
  await sleep(1500);
  fs.mkdirSync(A, { recursive: true }); fs.writeFileSync(path.join(A, 'README.md'), '# mtask-autoclose-a\n');
  call('workspace.open', { path: A, select: true });
  call('settings.set', { key: 'doneCloseAfterMin', value: 1 });
  const ld = await boardAgent({ env: ENV }).lead('ld', { cwd: A });
  check('리드 haiku ready', ld && ld.state === 'ready');
}

async function run() {
  const a = boardAgent({ env: ENV });
  const r = await a.child('ld', 'w1', '--model', 'haiku', '--prompt', 'Remember this word: MANGO-7. Do nothing else. Then run: atrium done ok "remembered" and end your turn.');
  log('child', r.code, (r.stdout || r.stderr));
  const w = await until(() => byName('w1'), 60000); const sid = w && w.sessionId;
  const notice = await until(() => toLead().find((d) => /@w1/.test(d.text || '') && /remembered/.test(d.text || '')), 240000, 2000);
  check('보고가 부모에게 가고 닫는다는 한 줄이 있다', notice && /in 1 min/.test(notice.text) && /atrium revive w1/.test(notice.text), notice && notice.text);
  const n0 = toLead().length;
  const t0 = Date.now();
  const gone = await until(() => !byName('w1'), 240000, 2000);
  check('판이 w1을 닫았다', gone, Math.round((Date.now() - t0) / 1000) + '초');
  await sleep(10000);
  check('닫혔다는 글이 부모에게 더 가지 않는다', toLead().length === n0, { before: n0, after: toLead().length });
  const p = await a.prompt('ld', 'w1', 'hello'); log('prompt closed', p.code, (p.stderr || p.stdout).trim());
  check('닫힌 워커에게 보내면 atrium revive를 말한다', p.code !== 0 && /atrium revive w1/.test(p.stderr + p.stdout));
  const v = await a.run('ld', 'revive', 'w1'); log('revive', v.code, (v.stdout || v.stderr).trim());
  const back = await until(() => { const s = byName('w1'); return s && s.state === 'ready' ? s : null; }, 90000);
  check('atrium revive: 같은 세션 ID, 상위 @ld', v.code === 0 && back && back.sessionId === sid && /@ld/.test(v.stdout), back && { same: back.sessionId === sid });
  const me = await a.run('ld', 'children'); check('다시 ld의 하위다', /w1/.test(me.stdout), me.stdout.trim());
  await sleep(80000);
  check('되살린 워커는 새 일 없이는 다시 닫히지 않는다(80초)', !!byName('w1'));
  const q = await a.prompt('ld', 'w1', 'Which word did I ask you to remember? Run: atrium done ok "<the word>" and end your turn.'); log('prompt', q.code, q.stdout.trim());
  const n2 = await until(() => toLead().find((d) => d.deliveryId !== (notice && notice.deliveryId) && /@w1/.test(d.text || '') && /MANGO-7/.test(d.text || '')), 240000, 2000);
  check('같은 대화다(낱말을 기억한다)', !!n2, n2 && n2.text);
  // 기다리는 사이 백엔드를 다시 띄운다
  log(atrium('backend', 'stop').trim().slice(0, 200)); await sleep(3000); log(atrium('backend', 'start').trim().slice(0, 200)); await sleep(2000);
  check('다시 뜬 뒤에도 w1이 살아 있다', !!(await until(() => byName('w1'), 20000)));
  const gone2 = await until(() => !byName('w1'), 240000, 2000);
  check('다시 뜬 판이 기다림을 이어 닫았다', gone2);
  check('리드는 열려 있다', !!byName('ld'));
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 1));
  log('결과', results.filter((x) => x.ok).length + '/' + results.length);
}

async function stop() {
  for (const n of ['w1', 'ld']) { try { log(atrium('kill', n, '--yes').trim().slice(0, 200)); } catch (e) { log('kill ' + n + ' ' + e.message.slice(0, 160)); } }
  await sleep(3000);
  try { log(atrium('terminal', 'stop', '--yes').trim().slice(0, 200)); } catch (e) { log('terminal stop ' + e.message.slice(0, 160)); }
  try { log(atrium('backend', 'stop').trim().slice(0, 200)); } catch (e) { log('backend stop ' + e.message.slice(0, 160)); }
  const hc = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'herdr-core', BOARD);
  for (const d of [hc, A, CONVOS]) { try { fs.rmSync(d, { recursive: true, force: true }); log('지움 ' + d); } catch (e) { log('못 지움 ' + d + ' ' + e.message); } }
}

if (WHAT === 'setup') await setup();
else if (WHAT === 'run') await run();
else if (WHAT === 'stop') await stop();
else { console.error('setup|run|stop'); process.exit(2); }
