// AGY 실시험: AGY 하위 워커가 안쪽 서브에이전트(invoke_subagent)를 기다리며 턴을 끝낼 때 판이 "보고 없이 멈춤"으로 알리는지,
//   그 기다림 중에 대기열 글이 들어가는지, 들어간 글이 깨어남을 깨는지 본다. 1.5초마다 상태·화면을 적는다.
// 판: atrium-dev-agywait, 48173, backend/.dev/agywait. 리드 ld(haiku, 말을 걸지 않는다)의 신원으로 AGY 하위를 띄운다(lib/board-agent.mjs).
//   AGY 폴더는 신뢰 기록이 있는 시험 경로(.atrium/testing.md, mtask-p211-a, 같은 경로를 쓰는 k13·p397 시험과 함께 돌리지 않는다). 신뢰 질문이 뜨면 답하지 않고 멈춘다.
// 실행(워크트리 뿌리): node app/test/e2e/agy-wait-live.mjs <setup|wait|queue|stop> [round]   결과는 experiments/agy-wait/<round>/(저장소 밖)
//   wait: 서브에이전트만 기다린다. queue: 기다리는 동안 리드가 글 하나를 보낸다. MT_AGY_MODEL로 모델(기본 gemini-4-hydrogen-low), MT_AGY_SEC로 서브에이전트가 도는 초, MT_AGY_FOOTER=default로 AGY 기본 아래 줄
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { labDir } from './lib/lab.mjs';

const WHAT = process.argv[2] || 'setup';
const TAG = process.argv[3] || 'round-1';
const MODEL = process.env.MT_AGY_MODEL || 'gemini-4-hydrogen-low';
const SEC = Number(process.env.MT_AGY_SEC || 70);
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev');
const OUT = path.join(REPO, 'experiments', 'agy-wait', TAG);
const CONVOS = labDir('mtask-agywait-projects');
const LEAD_DIR = labDir('mtask-agywait-a');
const AGY_DIR = labDir('mtask-p211-a');
const BOARD = 'atrium-dev-agywait', PORT = '48173';
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_|MT_HERDR|CLAUDECODE$|CLAUDE_CODE_|CLAUDE_EFFORT|CLAUDE_PID$|CLAUDE_AGENT_SDK|ELECTRON_RUN_AS_NODE$)/.test(k)) delete process.env[k];
const ENV = {
  ATRIUM_TERMINAL_SESSION: BOARD, ATRIUM_HERDR_SESSION: BOARD, ATRIUM_PORT: PORT,
  ATRIUM_DATA_DIR: path.join(DEV, 'agywait', 'data'), ATRIUM_APP_USERDATA: path.join(DEV, 'agywait', 'app'),
  ATRIUM_CLAUDE_PROJECTS: CONVOS, ATRIUM_CLAUDE_DESKTOP: 'none', ATRIUM_TEST_PREFIX: 'agywait-none-', ATRIUM_USAGE_PROBE: 'off',
};
// 사용자 상태 줄은 AGY의 기본 아래 줄("? for shortcuts", "N task(s)")을 가린다. MT_AGY_FOOTER=default면 판이 사용자 AGY 설정을 보지 않아 기본 아래 줄이 나온다(setup과 run에 같이 준다)
if (process.env.MT_AGY_FOOTER === 'default') { ENV.ATRIUM_AGY_HOME = path.join(DEV, 'agywait', 'agy-home'); fs.mkdirSync(ENV.ATRIUM_AGY_HOME, { recursive: true }); }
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
const byName = (n) => call('session.list').find((x) => x.name === n);
const ag = () => boardAgent({ env: ENV });
function rows(sql, ...args) { const db = new DatabaseSync(path.join(ENV.ATRIUM_DATA_DIR, 'board.db'), { readOnly: true }); try { return db.prepare(sql).all(...args); } finally { db.close(); } }
const lastEvent = () => (rows('SELECT max(id) AS n FROM events')[0] || {}).n || 0;
const eventsAfter = (n) => rows('SELECT id, t, session_id, kind, data FROM events WHERE id > ? ORDER BY id', n);

async function setup() {
  for (const d of [LEAD_DIR, AGY_DIR]) fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(AGY_DIR, 'notes.txt'), 'alpha\nbravo\ncharlie\n');
  log(atrium('backend', 'start').trim().slice(0, 300));
  await sleep(1500);
  call('workspace.open', { path: LEAD_DIR, select: true });
  if (!byName('ld')) call('session.spawn', { cwd: LEAD_DIR, name: 'ld', model: 'haiku', permissionMode: 'dontAsk' });
  const ld = await ag().lead('ld', { cwd: LEAD_DIR });
  log('리드', ld.state, ld.permissionMode || '');
}

const TASK = 'This is a test of waiting for a subagent. Do exactly this and nothing else. '
  + '1) Start ONE subagent with your invoke_subagent tool (type "self", workspace "inherit"). Its whole task: run the shell command  ping -n ' + SEC + ' 127.0.0.1  once, wait until it has finished, then reply with the number of lines in the file notes.txt. '
  + '2) After starting it do not poll it, do not start timers and do not do its work yourself: write one line "WAITING" and end your turn. '
  + '3) When you are woken by the subagent\'s result, run the shell command  atrium done ok "SUBAGENT SAID <its number>"  and end your turn. '
  + 'If another message arrives before the subagent has answered, reply with one line NOTED <its word> and end your turn; still do step 3 later.';

async function run(queue) {
  const a = ag(); const name = queue ? 'agyq' : 'agyw';
  const from = lastEvent(); const t0 = Date.now();
  const r = await a.child('ld', name, '--kind', 'agy', '--model', MODEL, '--cwd', AGY_DIR.split('\\').join('/'), '--prompt', TASK);
  log('child', r.code, (r.stdout || r.stderr).slice(0, 900));
  if (r.code !== 0) { process.exitCode = 1; return; }
  let seen = '', sent = null, waitingAt = null, doneAt = null, sid = null, lastEv = from;
  const names = new Map();
  while (Date.now() - t0 < (SEC + 260) * 1000) {
    const s = byName(name); if (s) sid = s.sessionId;
    for (const x of call('session.list')) names.set(x.sessionId, x.name);
    if (s && s.state === 'trust_wait') { log('신뢰 질문: 답하지 않고 멈춘다'); break; }
    let scr = ''; try { scr = call('terminal.snapshot', { session: sid, format: 'text' }).text || ''; } catch (e) { scr = 'ERR ' + e.message.slice(0, 200); }
    const key = [s && s.state, s && s.termStatus, scr.split('\n').slice(-14).join('\n').replace(/[\u2800-\u28ff]/g, '*').replace(/\d+(\.\d+)?s\b/g, 'Ns')].join('|');
    if (key !== seen) {
      seen = key; const at = ((Date.now() - t0) / 1000).toFixed(1);
      log('+' + at + 's 상태', { state: s && s.state, term: s && s.termStatus, est: s && s.estimate, bg: s && s.background });
      fs.appendFileSync(path.join(OUT, name + '-screens.txt'), '\n===== +' + at + 's ' + (s && s.state) + ' / ' + (s && s.termStatus) + '\n' + scr + '\n');
    }
    for (const e of eventsAfter(lastEv)) { lastEv = e.id; if (/unit_|agy_|deliver|turn|state|sleep/.test(e.kind)) log('  이벤트', ((e.t - t0) / 1000).toFixed(1) + 's', names.get(e.session_id) || e.session_id, e.kind, String(e.data || '').slice(0, 300)); }
    if (!waitingAt && /^\W*WAITING\s*$/m.test(scr)) { waitingAt = Date.now(); log('화면에 WAITING'); }
    if (queue && waitingAt && !sent && Date.now() - waitingAt > 8000) { sent = true; const p = await a.prompt('ld', name, 'Note this word: ZEBRA'); log('보냄', p.code, (p.stdout || p.stderr).trim().slice(0, 400)); }
    const u = rows("SELECT id, status FROM work_units WHERE to_session = ? ORDER BY created_at DESC LIMIT 1", sid || '')[0];
    if (u && u.status !== 'open' && !doneAt) { doneAt = Date.now(); log('일 닫힘', u); }
    if (doneAt && Date.now() - doneAt > 15000) break;
    await sleep(1500);
  }
  const deliv = (n) => call('delivery.list', { session: n, limit: 40 });
  fs.writeFileSync(path.join(OUT, name + '-events.json'), JSON.stringify(eventsAfter(from).map((e) => ({ ...e, name: names.get(e.session_id) })), null, 1));
  fs.writeFileSync(path.join(OUT, name + '-deliveries.json'), JSON.stringify({ child: deliv(name), lead: deliv('ld') }, null, 1));
  for (const d of deliv('ld')) if (d.createdAt >= t0) log('리드가 받은 글', d.status, String(d.text).slice(0, 700));
  for (const d of deliv(name)) if (d.createdAt >= t0) log('하위가 받은 글', d.status, d.reason, String(d.text).slice(-200));
}

async function stop() {
  for (const s of call('session.list')) { try { log(atrium('kill', s.name, '--yes').trim().slice(0, 200)); } catch (e) { log('kill ' + s.name + ' ' + e.message.slice(0, 160)); } }
  await sleep(3000);
  try { log(atrium('terminal', 'stop', '--yes').trim().slice(0, 200)); } catch (e) { log('terminal stop ' + e.message.slice(0, 160)); }
  try { log(atrium('backend', 'stop').trim().slice(0, 200)); } catch (e) { log('backend stop ' + e.message.slice(0, 160)); }
  const hc = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'herdr-core', BOARD);
  try { fs.rmSync(path.join(AGY_DIR, 'notes.txt'), { force: true }); fs.rmdirSync(AGY_DIR); } catch (e) { log('남김 ' + AGY_DIR + ' ' + e.message.slice(0, 120)); } // 다른 시험도 쓰는 경로: 비었을 때만 지운다
  for (const d of [hc, LEAD_DIR, CONVOS]) { try { fs.rmSync(d, { recursive: true, force: true }); log('지움 ' + d); } catch (e) { log('못 지움 ' + d + ' ' + e.message); } }
}

if (WHAT === 'setup') await setup();
else if (WHAT === 'wait') await run(false);
else if (WHAT === 'queue') await run(true);
else if (WHAT === 'stop') await stop();
else { console.error('setup|wait|queue|stop'); process.exit(2); }
