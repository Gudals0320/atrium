// AGY 실시험: 뒤 명령·타이머·cron·서브에이전트를 띄우고 턴을 끝낸 AGY 세션을 판이 어떻게 보는지 1.2초마다 적는다(터미널 상태, hold·doneAt·background, 대화 기록의 요약 행과 도는 단계, 화면).
// 판: atrium-dev-bgstate, 48193, backend/.dev/bgstate. AGY 폴더는 신뢰 기록이 있는 시험 경로(.atrium/testing.md, mtask-p211-a, 같은 경로를 쓰는 시험과 함께 돌리지 않는다). 신뢰 질문이 뜨면 답하지 않고 멈춘다.
// 실행(워크트리 뿌리): node app/test/e2e/agy-tasks-live.mjs <setup|cmd|timer|cron|sub|haiku|cost|stop> [round]   결과는 experiments/agy-tasks/<round>/(저장소 밖)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { labDir } from './lib/lab.mjs';

const WHAT = process.argv[2] || 'setup', TAG = process.argv[3] || 'round-1', MODEL = process.env.MT_AGY_MODEL || 'gemini-4-hydrogen-low';
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev'), OUT = path.join(REPO, 'experiments', 'agy-tasks', TAG);
const CONVOS = labDir('mtask-bgstate-projects'), CLAUDE_DIR = labDir('mtask-bgstate-a'), AGY_DIR = labDir('mtask-p211-a');
const AGY_HOME = path.join(os.homedir(), '.gemini', 'antigravity-cli'), BOARD = 'atrium-dev-bgstate', PORT = '48193';
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_|MT_HERDR|CLAUDECODE$|CLAUDE_CODE_|CLAUDE_EFFORT|CLAUDE_PID$|CLAUDE_AGENT_SDK|ELECTRON_RUN_AS_NODE$)/.test(k)) delete process.env[k];
const ENV = { ATRIUM_TERMINAL_SESSION: BOARD, ATRIUM_HERDR_SESSION: BOARD, ATRIUM_PORT: PORT, ATRIUM_DATA_DIR: path.join(DEV, 'bgstate', 'data'), ATRIUM_APP_USERDATA: path.join(DEV, 'bgstate', 'app'),
  ATRIUM_CLAUDE_PROJECTS: CONVOS, ATRIUM_CLAUDE_DESKTOP: 'none', ATRIUM_TEST_PREFIX: 'bgstate-none-', ATRIUM_USAGE_PROBE: 'off' };
Object.assign(process.env, ENV);
for (const d of [OUT, CONVOS]) fs.mkdirSync(d, { recursive: true });
(await import('./p9-guard.mjs')).assertTestBoard(ENV, { root: DEV });
const { pbFields } = await import('../../../backend/src/token-usage-read.mjs');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const LOG = path.join(OUT, WHAT + '.log');
const log = (...a) => { const l = new Date().toISOString().slice(11, 23) + ' ' + a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '); console.log(l); fs.appendFileSync(LOG, l + '\n'); };
const atrium = (...a) => execFileSync(process.execPath, [path.join(REPO, 'backend', 'bin', 'atrium.mjs'), '--dev', ...a], { encoding: 'utf8', env: process.env, timeout: 180000 });
const call = (m, p = {}) => JSON.parse(atrium('--json', 'call', m, JSON.stringify(p)));
const byName = (n) => call('session.list').find((x) => x.name === n);

async function setup() {
  for (const d of [CLAUDE_DIR, AGY_DIR]) fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(AGY_DIR, 'notes.txt'), 'alpha\nbravo\ncharlie\n');
  log(atrium('backend', 'start').trim().slice(0, 300)); await sleep(1500);
  call('workspace.open', { path: CLAUDE_DIR, select: true });
}
// ---------- 대화 기록(읽기만) ----------
const q = (f, sql, ...a) => { let db = null; try { db = new DatabaseSync(f, { readOnly: true }); return db.prepare(sql).all(...a); } catch (e) { return [{ err: e.message }]; } finally { if (db) db.close(); } };
const g = (b, no) => { try { const x = pbFields(Buffer.from(b || [])).find((f) => f[0] === no); return x ? x[1] : null; } catch { return null; } };
const str = (b) => (Buffer.isBuffer(b) ? b.toString('utf8') : b);
function record(id) {
  if (!id) return null;
  const sums = q(path.join(AGY_HOME, 'conversation_summaries.db'), 'SELECT conversation_id AS id, status, not_fully_idle AS open, nesting_depth AS depth, last_modified_time AS at FROM conversation_summaries WHERE conversation_id = ? OR parent_conversation_id = ?', id, id);
  const steps = q(path.join(AGY_HOME, 'conversations', id + '.db'), 'SELECT idx, step_type AS type, status, task_details AS task, step_payload AS p FROM steps ORDER BY idx DESC LIMIT 200');
  const last = steps[0] || {};
  const tasks = steps.filter((r) => r.task).map((r) => { const c = g(g(r.p, 5), 4), d = r.task, t = g(d, 8); return { idx: r.idx, status: r.status, tool: str(g(c, 2)), args: str(g(c, 3)), name: str(g(d, 7)), daemon: g(d, 6), id: str(g(d, 1)), at: g(t, 1), f3: str(g(d, 3)), f4: String(str(g(d, 4)) || '').slice(0, 120) }; });
  return { sums: sums.map((r) => ({ d: r.depth, st: String(r.status || r.err).replace('CASCADE_RUN_STATUS_', ''), open: r.open, at: r.at })), last: { idx: last.idx, type: last.type, status: last.status }, tasks };
}
async function trace(name, sec, stopWhen = null) {
  const t0 = Date.now(); let seen = '', seenScr = '', conv = null;
  while (Date.now() - t0 < sec * 1000) {
    const s = byName(name); if (!s) { log('세션이 없다'); return; }
    if (s.state === 'trust_wait') { log('신뢰 질문: 답하지 않고 멈춘다'); process.exitCode = 1; return; }
    let scr = ''; try { scr = call('terminal.snapshot', { session: s.sessionId, format: 'text' }).text || ''; } catch (e) { scr = 'ERR ' + e.message.slice(0, 200); }
    if ((s.kind || 'claude') === 'agy') { const r = q(path.join(AGY_HOME, 'conversation_summaries.db'), "SELECT conversation_id AS id FROM conversation_summaries WHERE nesting_depth = 0 AND workspace_uris LIKE '%mtask-p211-a%' ORDER BY last_modified_time DESC LIMIT 1")[0]; conv = r && r.id; }
    const rec = record(conv), at = '+' + ((Date.now() - t0) / 1000).toFixed(1) + 's';
    const v = { state: s.state, term: s.termStatus, turn: s.turn && { on: !s.turn.endedAt }, hold: s.hold, doneAt: !!s.doneAt, bg: s.background && { n: s.background.n, kinds: s.background.kinds, items: s.background.items }, prog: s.progress && { run: s.progress.running, total: s.progress.total }, rec: rec && { sums: rec.sums, last: rec.last, tasks: rec.tasks } };
    const key = JSON.stringify(v); if (key !== seen) { seen = key; log(at, v); }
    const tail = scr.split('\n').slice(-16).join('\n').replace(/[\u2800-\u28ff]/g, '*').replace(/\d+(\.\d+)?s\b/g, 'Ns');
    if (tail !== seenScr) { seenScr = tail; fs.appendFileSync(path.join(OUT, WHAT + '-screens.txt'), '\n===== ' + at + ' ' + s.state + ' / ' + s.termStatus + '\n' + scr + '\n'); }
    if (stopWhen && stopWhen(v, Date.now() - t0)) return;
    await sleep(1200);
  }
}
const ready = async (name) => { for (let i = 0; i < 60; i++) { const s = byName(name); if (s && (s.state === 'ready' || s.state === 'trust_wait')) return s; await sleep(1500); } throw new Error(name + ' 준비되지 않음'); };
async function agy() {
  if (!byName('agyt')) { const id = call('session.spawn', { cwd: AGY_DIR, name: 'agyt', kind: 'agy', model: MODEL, permissionMode: 'bypassPermissions' }); log('띄움', String(id.sessionId || '').slice(0, 8)); }
  const s = await ready('agyt'); call('session.channel', { session: s.sessionId, on: true }); return s;
}
const TASK = {
  cmd: 'This is a test. Start the shell command  ping -n 60 127.0.0.1  so that it keeps running in the background (run_command with a short WaitMsBeforeAsync). Do not wait for it, do not poll it, start no timer. Write one line STARTED and end your turn now. When it finishes later, write one line FINISHED.',
  timer: 'This is a test. Use your schedule tool to set ONE timer of 60 seconds with the prompt "say TICK". Write one line TIMER SET and end your turn now. Start nothing else.',
  cron: 'This is a test. Use your schedule tool to set ONE cron that runs every 30 minutes with the prompt "say CRON". Write one line CRON SET and end your turn now. Start nothing else.',
  sub: 'This is a test. Start ONE subagent with your invoke_subagent tool (type "self", workspace "inherit"). Its whole task: run the shell command  ping -n 45 127.0.0.1  once, wait until it has finished, then reply with the number of lines in the file notes.txt. After starting it do not poll it and start no timer: write one line WAITING and end your turn now. When its result wakes you, write one line GOT <its number>.',
};
const say = async (name, text) => { const s = byName(name); const r = call('session.send', { target: [s.sessionId], text, source: 'bar' }); log('보냄', (r.deliveries || []).map((d) => d.status)); };
async function stop() {
  for (const s of call('session.list')) { try { log(atrium('kill', s.name, '--yes').trim().slice(0, 200)); } catch (e) { log('kill ' + s.name + ' ' + e.message.slice(0, 160)); } }
  await sleep(3000);
  for (const a of [['terminal', 'stop', '--yes'], ['backend', 'stop']]) { try { log(atrium(...a).trim().slice(0, 200)); } catch (e) { log(a.join(' ') + ' ' + e.message.slice(0, 160)); } }
  try { fs.rmSync(path.join(AGY_DIR, 'notes.txt'), { force: true }); fs.rmdirSync(AGY_DIR); } catch (e) { log('남김 ' + AGY_DIR + ' ' + e.message.slice(0, 120)); } // 다른 시험도 쓰는 경로: 비었을 때만 지운다
  for (const d of [path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'herdr-core', BOARD), CLAUDE_DIR, CONVOS, path.join(DEV, 'bgstate')]) { try { fs.rmSync(d, { recursive: true, force: true }); log('지움 ' + d); } catch (e) { log('못 지움 ' + d + ' ' + e.message); } }
}
if (WHAT === 'setup') await setup();
else if (WHAT === 'stop') await stop();
else if (WHAT === 'haiku') {
  if (!byName('hk')) call('session.spawn', { cwd: CLAUDE_DIR, name: 'hk', model: 'haiku', permissionMode: 'bypassPermissions' });
  const s = await ready('hk'); call('session.channel', { session: s.sessionId, on: true });
  await say('hk', 'This is a test. Run the shell command  ping -n 100 127.0.0.1  with your Bash tool and run_in_background true. Then start one Monitor tool watch on the command  ping -n 60 127.0.0.1 | grep --line-buffered NEVER  . Do not wait for either. Write one line STARTED and end your turn.');
  await trace('hk', 60); log('확인', call('session.dealt', { session: s.sessionId })); await trace('hk', 100);
} else if (WHAT === 'cost') { const s = await agy(); log('30초 앞뒤의 살피기 값', call('backend.status').agyPoll || null); await sleep(30000); log(call('backend.status').agyPoll || null, s.state); }
else if (TASK[WHAT]) {
  await agy(); await say('agyt', TASK[WHAT]);
  await trace('agyt', { cmd: 100, timer: 100, cron: 60, sub: 130 }[WHAT]);
  if (WHAT === 'cron') log(atrium('kill', 'agyt', '--yes').trim().slice(0, 200)); // 30분마다 턴을 여는 예약을 남기지 않는다
} else { console.error('setup|cmd|timer|cron|sub|haiku|cost|stop'); process.exit(2); }
