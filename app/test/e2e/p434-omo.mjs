// P434 개발용 판 실시험: OmO가 쉬자마자 스스로 턴을 여는 동안(goal 이어가기) 판이 보통 보내기로 넣은 글이 세션 기록에 들어가는가.
//   실제 판(12-02): 판의 Enter가 OmO 자체 턴 시작 순간에 닿은 글 셋이 'term working'으로 확인됐지만 하나는 3.5시간 늦고 둘은 기록에 없었다.
// 판: atrium-dev-p434, 48126, backend/.dev. 세션: 말을 걸지 않는 haiku 리드(ld), 리드가 띄운 omo 하위(o1, goal로 스스로 이어 간다).
// 실행(워크트리 뿌리): node app/test/e2e/p434-omo.mjs <setup|race|peek|stop> [round]   결과는 experiments/p434/(저장소 밖)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { labDir, labSlug } from './lib/lab.mjs';

const WHAT = process.argv[2] || 'setup';
const TAG = process.argv[3] || 'round-1';
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev');
const OUT = path.join(REPO, 'experiments', 'p434', TAG);
const CONVOS = labDir('mtask-p434-projects');
const A = labDir('mtask-p434-a');
const BOARD = 'atrium-dev-p434', PORT = '48126';
const MODEL = process.env.P434_MODEL || 'anthropic-subscription/claude-haiku-5-5';
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_|MT_HERDR|CLAUDECODE$|CLAUDE_CODE_|CLAUDE_EFFORT|CLAUDE_PID$|CLAUDE_AGENT_SDK|ELECTRON_RUN_AS_NODE$)/.test(k)) delete process.env[k];
const ENV = {
  ATRIUM_TERMINAL_SESSION: BOARD, ATRIUM_HERDR_SESSION: BOARD, ATRIUM_PORT: PORT,
  ATRIUM_DATA_DIR: path.join(DEV, 'data'), ATRIUM_APP_USERDATA: path.join(DEV, 'app'),
  ATRIUM_CLAUDE_PROJECTS: CONVOS, ATRIUM_CLAUDE_DESKTOP: 'none', ATRIUM_TEST_PREFIX: 'p434-none-', ATRIUM_USAGE_PROBE: 'off',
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
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); log((ok ? 'PASS ' : 'FAIL ') + name + (detail !== '' ? ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 1800) : '')); };
const list = () => call('session.list');
const byName = (n) => list().find((x) => x.name === n);
async function until(fn, ms, gap = 1500) { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) return null; await sleep(gap); } }
const events = (n, kinds, limit = 600) => call('session.events', { session: n, limit }).filter((e) => !kinds || kinds.includes(e.kind));
const ag = () => boardAgent({ env: ENV });
const strip = (t) => String(t || '').replace(/\x1b\[[0-9;?]*[ -\/]*[@-~]/g, '').replace(/\x1b\][^\x07]*(\x07|\x1b\\)/g, '');
const snap = (name, tag) => { try { const t = strip(call('terminal.snapshot', { session: name }).text); fs.writeFileSync(path.join(OUT, 'screen-' + name + '-' + tag + '.txt'), t); return t; } catch (e) { log('snap ' + e.message.slice(0, 160)); return ''; } };
const OMO_DIR = path.join(os.homedir(), '.omo', 'agent', 'sessions', '--' + labSlug('mtask-p434-a') + '--');
function recordOf(sid) {
  let f = null; try { f = fs.readdirSync(OMO_DIR).find((x) => x.includes(sid) && x.endsWith('.jsonl')); } catch { f = null; }
  if (!f) return null;
  const out = { users: [], lifecycle: [], turns: [] };
  for (const l of fs.readFileSync(path.join(OMO_DIR, f), 'utf8').split('\n')) {
    let o; try { o = JSON.parse(l); } catch { continue; }
    if (o.type === 'message' && o.message && o.message.role === 'user') { const c = o.message.content; const t = Array.isArray(c) ? c.map((x) => x.text || '').join('') : String(c || ''); out.users.push({ at: Date.parse(o.timestamp), len: t.length, text: t.slice(0, 120) }); }
    if (o.type === 'custom' && o.customType === 'session-lifecycle' && o.data) out.lifecycle.push({ at: Date.parse(o.timestamp), state: o.data.state, rev: o.data.humanInputRevision });
    if (o.type === 'custom' && o.customType === 'engine-turn-start') out.turns.push({ at: Date.parse(o.timestamp), by: o.data && o.data.customType });
  }
  return out;
}
const delivs = (name, since) => call('delivery.list', { session: name, limit: 40 }).filter((x) => x.createdAt >= since - 3000);

async function setup() {
  log(atrium('backend', 'start').trim().slice(0, 300));
  await sleep(1500);
  fs.mkdirSync(A, { recursive: true }); fs.writeFileSync(path.join(A, 'README.md'), '# mtask-p434-a\n');
  call('workspace.open', { path: A, select: true });
  call('settings.set', { key: 'language', value: 'ko' });
  const ld = await ag().lead('ld', { cwd: A });
  check('리드 haiku ready', ld && ld.state === 'ready');
}

// goal: 한 턴에 한 번만 짧은 명령을 돌리고 턴을 끝낸다. OmO goal 이어가기가 턴 끝마다 곧바로 새 턴을 연다
const ROUNDS = Number(process.env.P434_ROUNDS || 10);
const GOAL = 'Call the create_goal tool now with this objective: "Do ' + ROUNDS + ' rounds. A round is exactly one turn: run the shell command  node -e \"setTimeout(()=>{},' + (Number(process.env.P434_SEC || 6) * 1000) + ')\"  once as one tool call, then reply with one line ROUND <n> and end the turn. Never do two rounds in one turn. After round ' + ROUNDS + ' mark the goal complete." Then do round 1 only and end your turn. If a later user message asks you to note a word, write the line NOTED <word> in your next reply and keep going.';
// 보통 보내기(스티어링 아님): 판은 o1이 쉴 때 넣는다 = OmO goal 이어가기 턴이 열리는 순간과 겹친다
const WORDS = (process.env.P434_WORDS || 'APPLE,BANANA,CHERRY,DAMSON').split(',');
const note = (w) => 'Note this word in your next reply: ' + w + '. ' + 'x'.repeat(Number(process.env.P434_PAD || 300)) + ' end ' + w + '.';

async function race() {
  const name = process.env.P434_NAME || 'o1';
  if (!byName(name)) { const r = await ag().child('ld', name, '--kind', 'omo', '--model', MODEL, '--effort', 'low', '--prompt', GOAL); log('child', r.code, (r.stdout || r.stderr).slice(0, 400)); }
  const w = await until(() => { const s = byName(name); return s && s.state === 'working' ? s : null; }, 180000, 1000);
  check(name + ' 일하는 중', !!w);
  const sid = byName(name).sessionId;
  const since = Date.now();
  for (const word of WORDS) {
    await sleep(Number(process.env.P434_GAP || 4000));
    const r = await ag().prompt('ld', name, note(word)); log('prompt ' + word, r.code, (r.stdout || r.stderr).trim().slice(0, 200));
  }
  await report(name, sid, since);
}

async function report(name, sid, since) {
  // 전달이 모두 끝나고(또는 기한) 기록을 본다
  let last = '';
  const t0 = Date.now(), limit = Number(process.env.P434_WAIT || 600) * 1000;
  for (;;) {
    const ds = delivs(name, since).filter((d) => WORDS.some((x) => (d.text || '').includes('reply: ' + x)));
    const s = byName(name) || {};
    const key = s.state + ' ' + ds.map((d) => (d.text.match(/reply: ([A-Z]+)/) || ['', '?'])[1] + ':' + d.status + '/' + (d.reason || '')).join(' ');
    if (key !== last) { log('  +' + Math.round((Date.now() - since) / 1000) + 's ' + key); last = key; }
    const rec = recordOf(sid);
    const allIn = rec && WORDS.every((x) => rec.users.some((u) => u.text.includes('reply: ' + x)));
    const allDone = ds.length >= WORDS.length && ds.every((d) => ['confirmed', 'unconfirmed', 'failed', 'cancelled'].includes(d.status));
    if ((allIn && allDone) || Date.now() - t0 > limit) break;
    await sleep(2000);
  }
  snap(name, 'end');
  const ds = delivs(name, since).filter((d) => WORDS.some((x) => (d.text || '').includes('reply: ' + x)));
  const rec = recordOf(sid);
  for (const word of WORDS) {
    const d = ds.find((x) => x.text.includes('reply: ' + word));
    const u = rec && rec.users.find((x) => x.text.includes('reply: ' + word));
    const turnNear = rec && d && d.sentAt ? rec.turns.filter((t) => Math.abs(t.at - d.sentAt) < 3000).map((t) => ({ by: t.by, dt: t.at - d.sentAt })) : null;
    check(word + ': 기록에 전문(user 메시지)', !!u && u.len >= note(word).length, { status: d && d.status, reason: d && d.reason, sentAfter: d && d.sentAt ? Math.round((d.sentAt - d.createdAt) / 1000) : null, inRecordAfterSent: u && d && d.sentAt ? Math.round((u.at - d.sentAt) / 1000) : null, len: u && u.len, turnNear });
    check(word + ': confirmed면 기록에 있다(거짓 확인 없음)', !(d && d.status === 'confirmed') || !!u, { status: d && d.status, reason: d && d.reason });
  }
  fs.writeFileSync(path.join(OUT, 'race-trace.json'), JSON.stringify({ since, deliveries: ds, record: rec, events: events(name, ['terminal_status', 'state', 'delivery', 'delivery_recover', 'delivery_draft', 'delivery_steer_held', 'delivery_steer_pull']).slice(-300) }, null, 1));
}

async function reportNow() { const name = process.env.P434_NAME || 'o1'; const s = byName(name); await report(name, s.sessionId, Number(process.env.P434_SINCE || 0)); }

async function after() {
  const name = 'o1';
  try { log(atrium('backend', 'stop').trim().slice(0, 200)); } catch (e) { log('stop ' + e.message.slice(0, 200)); }
  await sleep(2000); log(atrium('backend', 'start').trim().slice(0, 120)); await sleep(3000);
  const o = await until(() => { const s = byName(name); return s && s.state === 'ready' ? s : null; }, 180000, 2000);
  check(name + ' ready(다시 뜬 판)', !!o, (byName(name) || {}).state);
  const since = Date.now();
  const text = 'Reply with exactly one line: GOT KIWI. 한글 줄도 그대로 둔다.\n둘째 줄: ' + '가나다 '.repeat(60) + '끝.';
  const r = await ag().prompt('ld', name, text); log('prompt', r.code, (r.stdout || r.stderr).trim().slice(0, 200));
  const d = await until(() => delivs(name, since).find((x) => x.text.includes('GOT KIWI') && ['confirmed', 'unconfirmed', 'failed'].includes(x.status)), 180000, 1000);
  check('보통 보내기: 기록으로 확인(record)', d && d.status === 'confirmed' && d.reason === 'record', d && { status: d.status, reason: d.reason });
  const rec = recordOf(o.sessionId);
  check('기록에 전문', rec && rec.users.some((u) => u.text.includes('GOT KIWI') && u.len >= text.length), rec && rec.users.slice(-2));
  const me = await ag().json(name, 'me').catch((e) => ({ error: e.message }));
  const last = me && me.parent && me.parent.last;
  check('atrium me --json: 마지막 지시 전문·전달 ID·상태', last && last.full && last.full.includes('끝.') && last.deliveryId === (d && d.deliveryId) && last.status === 'confirmed', last && { ...last, full: (last.full || '').length });
  const meText = await ag().run(name, 'me');
  log('me text', (meText.stdout || meText.stderr).split('\n').slice(0, 4).join(' | '));
  check('atrium me 글: 앞부분만 보임 표시', /앞부분만 보임|start only/.test(meText.stdout || ''), (meText.stdout || '').split('\n')[2]);
  fs.writeFileSync(path.join(OUT, 'after-trace.json'), JSON.stringify({ since, delivery: d, me, events: events(name, ['delivery', 'delivery_record_held', 'delivery_record_lost', 'state']).slice(-60) }, null, 1));
}

async function peek() { const name = process.env.P434_NAME || 'o1'; const t = snap(name, 'peek-' + Date.now()); log(t.split('\n').slice(-30).join('\n')); const s = byName(name); if (s) log(JSON.stringify(recordOf(s.sessionId)).slice(-3000)); }

async function stop() {
  for (const n of ['o1', 'o2', 'o3', 'ld']) { try { log(atrium('kill', n, '--yes').trim().slice(0, 200)); } catch (e) { log('kill ' + n + ' ' + e.message.slice(0, 160)); } }
  await sleep(3000);
  try { log(atrium('terminal', 'stop', '--yes').trim().slice(0, 200)); } catch (e) { log('terminal stop ' + e.message.slice(0, 160)); }
  try { log(atrium('backend', 'stop').trim().slice(0, 200)); } catch (e) { log('backend stop ' + e.message.slice(0, 160)); }
  const hc = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'herdr-core', BOARD);
  for (const d of [hc, OMO_DIR, A, CONVOS]) { try { fs.rmSync(d, { recursive: true, force: true }); log('지움 ' + d); } catch (e) { log('못 지움 ' + d + ' ' + e.message); } }
}

if (WHAT === 'setup') await setup();
else if (WHAT === 'race') await race();
else if (WHAT === 'peek') await peek();
else if (WHAT === 'report') await reportNow();
else if (WHAT === 'after') await after();
else if (WHAT === 'stop') await stop();
const bad = results.filter((r) => !r.ok);
fs.writeFileSync(path.join(OUT, WHAT + '-results.json'), JSON.stringify(results, null, 1));
log('결과 ' + (results.length - bad.length) + '/' + results.length);
process.exit(bad.length ? 1 : 0);
