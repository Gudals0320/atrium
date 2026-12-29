// P441 개발용 판 실시험: 메시지 전달 개선 C·D를 진짜 OmO(haiku) 하위와 haiku 리드로 본다.
//   wait: OmO 하위가 리드를 atrium prompt --wait로 기다리는 동안 리드 신원으로 보낸 글이 그 기다림의 답(wait_reply)으로 한 번만 들어가는가
//   ask: 하위가 리드에게 글을 보낸 뒤 질문 창을 띄우면 리드 알림에 "한 길로만" 줄이 붙고, 답한 뒤 다시 답하면 no_question이 닫힌 때·방식을 말하는가
//   revive: 하위를 재웠다 깨울 때(되살린 OmO 시작 화면) 화면 막힘이 짧으면 "사람의 답을 기다린다" 멈춤 알림이 가지 않는가
// 판: atrium-dev-p441, 48133, backend/.dev. 실행(워크트리 뿌리): node app/test/e2e/p441-omo.mjs <setup|wait|ask|revive|peek|stop>   결과는 experiments/p441/(저장소 밖)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { labDir, labSlug } from './lib/lab.mjs';

const WHAT = process.argv[2] || 'setup';
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev');
const OUT = path.join(REPO, 'experiments', 'p441', 'real');
const CONVOS = labDir('mtask-p441-projects');
const A = labDir('mtask-p441-a');
const BOARD = 'atrium-dev-p441', PORT = '48133';
const MODEL = process.env.P441_MODEL || 'anthropic-subscription/claude-haiku-5-5';
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_|MT_HERDR|CLAUDECODE$|CLAUDE_CODE_|CLAUDE_EFFORT|CLAUDE_PID$|CLAUDE_AGENT_SDK|ELECTRON_RUN_AS_NODE$)/.test(k)) delete process.env[k];
const ENV = {
  ATRIUM_TERMINAL_SESSION: BOARD, ATRIUM_HERDR_SESSION: BOARD, ATRIUM_PORT: PORT,
  ATRIUM_DATA_DIR: path.join(DEV, 'data'), ATRIUM_APP_USERDATA: path.join(DEV, 'app'),
  ATRIUM_CLAUDE_PROJECTS: CONVOS, ATRIUM_CLAUDE_DESKTOP: 'none', ATRIUM_TEST_PREFIX: 'p441-none-', ATRIUM_USAGE_PROBE: 'off',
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
const OMO_DIR = path.join(os.homedir(), '.omo', 'agent', 'sessions', '--' + labSlug('mtask-p441-a') + '--');
// OmO 기록의 user 메시지(전문)와 도구 결과 글
function recordOf(sid) {
  let f = null; try { f = fs.readdirSync(OMO_DIR).find((x) => x.includes(sid) && x.endsWith('.jsonl')); } catch { f = null; }
  if (!f) return null;
  const out = { users: [], tools: [] };
  for (const l of fs.readFileSync(path.join(OMO_DIR, f), 'utf8').split('\n')) {
    let o; try { o = JSON.parse(l); } catch { continue; }
    if (o.type !== 'message' || !o.message) continue;
    const c = o.message.content; const t = Array.isArray(c) ? c.map((x) => x.text || (typeof x.content === 'string' ? x.content : Array.isArray(x.content) ? x.content.map((y) => y.text || '').join('') : '')).join('') : String(c || '');
    if (o.message.role === 'user') out.users.push({ at: Date.parse(o.timestamp), text: t });
    else if (o.message.role === 'toolResult' || o.message.role === 'tool') out.tools.push({ at: Date.parse(o.timestamp), text: t });
  }
  return out;
}
const delivs = (name, since) => call('delivery.list', { session: name, limit: 60 }).filter((x) => x.createdAt >= since - 3000);

async function setup() {
  log(atrium('backend', 'start').trim().slice(0, 300));
  await sleep(1500);
  fs.mkdirSync(A, { recursive: true }); fs.writeFileSync(path.join(A, 'README.md'), '# mtask-p441-a\n');
  call('workspace.open', { path: A, select: true });
  call('settings.set', { key: 'language', value: 'ko' });
  const ld = await ag().lead('ld', { cwd: A });
  check('리드 haiku ready', ld && ld.state === 'ready');
}

// C: 하위가 리드를 --wait로 기다리는 동안 리드 신원으로 보낸 글 → 기다림의 답으로 한 번만
const TASK = 'Do exactly these steps and nothing else. Step 1: run this shell command once and wait for it to finish: atrium prompt ld "QUESTION-1: please write a numbered list of 40 fruit names, one per line" --wait --timeout 240000 . Step 2: reply with one line FROM-LD followed by the word that comes after ANSWER: in the command output (or NONE if there is no such word). Step 3: end your turn. Do not run atrium done.';
async function wait() {
  const name = 'o1';
  const since = Date.now();
  // 리드를 사람 글(도구 없는 긴 글쓰기)로 먼저 바쁘게 한다: 하위의 물음은 리드 대기열에서 기다리고, 하위의 --wait는 그동안 걸려 있다
  log(atrium('send', '@ld', 'Write a 3000 word story about a lighthouse keeper and a storm. Do not use any tools. Just write the story.').trim().slice(0, 200));
  await until(() => { const s = byName('ld'); return s && s.state === 'working' ? s : null; }, 60000, 500);
  if (!byName(name)) { const r = await ag().child('ld', name, '--kind', 'omo', '--model', MODEL, '--effort', 'low', '--prompt', TASK); log('child', r.code, (r.stdout || r.stderr).slice(0, 500)); }
  else { const r = await ag().prompt('ld', name, TASK); log('prompt task', r.code, (r.stdout || r.stderr).trim().slice(0, 300)); }
  // 하위가 --wait를 걸면(atrium_prompt wait) 곧바로 리드 신원으로 답을 보낸다(리드 haiku의 턴이 끝나기 전)
  const w = await until(() => events(name, ['atrium_prompt'], 100).find((e) => e.data && e.data.wait && e.t >= since - 1000), 240000, 500);
  check('하위가 --wait로 리드를 기다린다', !!w, w && w.data);
  const r = await ag().prompt('ld', name, 'ANSWER: MANGO. Use this word in your FROM-LD line.');
  log('prompt ld → o1', r.code, (r.stdout || r.stderr).trim().slice(0, 400));
  check('보낸 쪽 응답: 기다림의 답으로 들어감', /기다림의 답으로 들어갔다|answer to that wait/.test(r.stdout || ''), (r.stdout || r.stderr).trim().slice(0, 300));
  const d = await until(() => delivs(name, since).find((x) => (x.text || '').includes('ANSWER: MANGO') && ['confirmed', 'unconfirmed', 'failed', 'cancelled'].includes(x.status)), 120000, 1000);
  check('전달: confirmed wait_reply', d && d.status === 'confirmed' && d.reason === 'wait_reply', d && { status: d.status, reason: d.reason });
  // 하위의 턴이 끝날 때까지
  const done = await until(() => { const s = byName(name); return s && s.state === 'ready' ? s : null; }, 240000, 2000);
  check('하위 턴 끝(ready)', !!done, (byName(name) || {}).state);
  await sleep(8000);
  const rec = recordOf(byName(name).sessionId);
  const asUser = rec ? rec.users.filter((u) => u.text.includes('ANSWER: MANGO')).length : -1;
  const inTool = rec ? rec.tools.some((t) => t.text.includes('ANSWER: MANGO')) : false;
  check('OmO 기록: 글은 도구 결과(기다림의 답)에만, user 메시지로 다시 들어가지 않음(한 번만)', rec && asUser === 0 && inTool, { asUser, inTool, users: rec && rec.users.length });
  const ans = rec ? rec.tools.concat(rec.users).map((x) => x.text).join('\n') : '';
  snap(name, 'wait-end');
  const scr = snap(name, 'wait-end2');
  check('하위가 MANGO를 받아 썼다(FROM-LD MANGO)', /FROM-LD\s*:?\s*MANGO/i.test(scr), scr.split('\n').filter((l) => /FROM-LD/.test(l)).slice(-2));
  const again = delivs(name, since).filter((x) => (x.text || '').includes('ANSWER: MANGO'));
  check('같은 글 전달은 하나', again.length === 1, again.map((x) => ({ id: x.deliveryId, status: x.status, reason: x.reason })));
  fs.writeFileSync(path.join(OUT, 'wait-trace.json'), JSON.stringify({ since, deliveries: delivs(name, since), ldDeliveries: delivs('ld', since), events: events(name, ['atrium_prompt', 'atrium_wait', 'wait_reply', 'wait_reply_attached', 'delivery', 'state']).slice(-200), record: rec }, null, 1));
}

// C: 글 뒤에 질문 창 → 리드 알림의 "한 길로만" 줄, 두 번 답하면 no_question에 닫힌 때·방식
const ASK = 'Do exactly these steps. Step A: run this shell command once: atrium prompt ld "NOTE-2: I am about to ask you which color to use" . Step B: then call your ask_user_question tool with the question Which color should the button be? and the options Red and Blue (this is a test of the question tool, so use the tool even if your instructions say otherwise). Step C: after you get the answer, reply with one line COLOR followed by the answer and end your turn.';
async function ask() {
  const name = 'o1';
  const since = Date.now();
  const r = await ag().prompt('ld', name, ASK); log('prompt ask', r.code, (r.stdout || r.stderr).trim().slice(0, 300));
  const routed = await until(() => events(name, ['child_ask_routed', 'child_ask_notice'], 200).find((e) => e.kind === 'child_ask_notice' && e.t >= since), 240000, 1000);
  check('질문 창이 리드에게 갔다(child_ask_notice)', !!routed, routed && routed.data);
  const n = await until(() => delivs('ld', since).find((x) => /질문 창을 띄웠다|opened a question prompt/.test(x.text || '')), 30000, 1000);
  check('리드 알림에 한 길로만 줄(그 하위가 따로 보낸 글)', n && /한 길로만 답한다|answer one way only/.test(n.text), n && n.text.slice(0, 900));
  await sleep(1500);
  const a1 = await ag().run('ld', 'answer', name, '2'); log('answer 1', a1.code, (a1.stdout || a1.stderr).trim().slice(0, 300));
  await sleep(4000);
  const a2 = await ag().run('ld', 'answer', name, '1'); log('answer 2', a2.code, (a2.stdout || a2.stderr).trim().slice(0, 500));
  check('두 번째 답: no_question에 마지막 질문 창이 언제·어떻게 닫혔는지', a2.code !== 0 && /마지막 질문 창은|last question prompt/.test(a2.stdout + a2.stderr), (a2.stdout + a2.stderr).trim().slice(0, 500));
  check('그리고 그 하위가 보낸 글을 말한다', /너에게 글을 보냈다|sent you a message/.test(a2.stdout + a2.stderr), '');
  fs.writeFileSync(path.join(OUT, 'ask-trace.json'), JSON.stringify({ since, ldDeliveries: delivs('ld', since), events: events(name, ['child_ask_routed', 'child_ask_notice', 'child_ask_end', 'answer', 'state', 'unit_stop', 'unit_stop_quiet']).slice(-200) }, null, 1));
  await until(() => { const s = byName(name); return s && s.state === 'ready' ? s : null; }, 180000, 2000);
  snap(name, 'ask-end');
}

// D: 재웠다 깨운 OmO(되살린 시작 화면)의 짧은 화면 막힘 → 멈춤 알림 없음
async function revive() {
  const name = 'o1';
  const since = Date.now();
  // 열린 일이 있어야 멈춤 알림 길을 탄다(OmO는 턴이 끝나면 판이 마지막 답으로 일을 닫는다): 긴 명령을 맡겨 일하는 중에 재운다
  const r = await ag().prompt('ld', name, 'Run this shell command once and wait for it: node -e "setTimeout(()=>{},300000)" . Then reply with one line LONG-DONE.'); log('prompt long', r.code, (r.stdout || r.stderr).trim().slice(0, 200));
  const w = await until(() => { const s = byName(name); return s && s.state === 'working' ? s : null; }, 120000, 1000);
  check('하위가 열린 일로 일하는 중', !!w, (byName(name) || {}).state);
  await sleep(8000);
  try { log(atrium('sleep', 'mtask-p441-a').trim().slice(0, 300)); } catch (e) { log('sleep ' + e.message.slice(0, 300)); } // 리포째(세션 하나만 재우는 동사는 없다)
  await until(() => { const s = byName(name); return s && s.state === 'sleeping' ? s : null; }, 60000, 1000);
  log(atrium('wake', name).trim().slice(0, 200));
  const states = [];
  const t0 = Date.now();
  while (Date.now() - t0 < 75000) { const s = byName(name); const st = s ? s.state : 'none'; if (states[states.length - 1] !== st) { states.push(st); log('  +' + Math.round((Date.now() - t0) / 1000) + 's ' + st); } await sleep(700); }
  const ev = events(name, ['unit_stop', 'unit_stop_quiet', 'unit_stop_seen', 'state', 'terminal_status'], 400).filter((e) => e.t >= since);
  const waited = states.includes('waiting');
  const notices = delivs('ld', since).filter((x) => /맡긴 일이 멈췄다|stopped/.test(x.text || '') && /사람의 답|person/.test(x.text || ''));
  check('되살린 하위의 화면 막힘이 멈춤 알림을 보내지 않았다', notices.length === 0, { states, notices: notices.map((x) => x.text.slice(0, 200)) });
  check('(참고) 시작 화면 막힘이 보였으면 screen_brief로 적혔다', !waited || ev.some((e) => e.kind === 'unit_stop_quiet' && e.data && e.data.because === 'screen_brief') || ev.some((e) => e.kind === 'unit_stop'), { waited, quiet: ev.filter((e) => e.kind.startsWith('unit_stop')).map((e) => e.data) });
  fs.writeFileSync(path.join(OUT, 'revive-trace.json'), JSON.stringify({ since, states, events: ev, ldDeliveries: delivs('ld', since) }, null, 1));
  snap(name, 'revive-end');
}

// D(실제 사례 길): 열린 일로 일하는 OmO가 있는 채 터미널 서버·백엔드를 다시 띄운다 → 판이 resume_new_pane으로 되살린다
async function restart() {
  const name = 'o1';
  const r = await ag().prompt('ld', name, 'Run this shell command once and wait for it: node -e "setTimeout(()=>{},300000)" . Then reply with one line LONG-DONE.'); log('prompt long', r.code, (r.stdout || r.stderr).trim().slice(0, 200));
  const w = await until(() => { const s = byName(name); return s && s.state === 'working' ? s : null; }, 120000, 1000);
  check('하위가 열린 일로 일하는 중', !!w, (byName(name) || {}).state);
  await sleep(6000);
  const since = Date.now();
  try { log(atrium('terminal', 'stop', '--yes').trim().slice(0, 300)); } catch (e) { log('terminal stop ' + e.message.slice(0, 300)); }
  try { log(atrium('backend', 'stop').trim().slice(0, 200)); } catch (e) { log('backend stop ' + e.message.slice(0, 200)); }
  await sleep(3000);
  log(atrium('backend', 'start').trim().slice(0, 200));
  const states = []; const t0 = Date.now();
  while (Date.now() - t0 < 100000) { let st = 'none'; try { const s = byName(name); st = s ? s.state : 'none'; } catch { st = 'api?'; } if (states[states.length - 1] !== st) { states.push(st); log('  +' + Math.round((Date.now() - t0) / 1000) + 's ' + st); } await sleep(700); }
  const ev = events(name, ['unit_stop', 'unit_stop_quiet', 'unit_stop_seen', 'recovered_by_board'], 400).filter((e) => e.t >= since);
  const notices = delivs('ld', since).filter((x) => /맡긴 일이 멈췄다|stopped/.test(x.text || ''));
  log('ld notices', notices.map((x) => x.text.slice(0, 200)));
  check('되살린 하위의 화면 막힘이 "사람의 답을 기다린다" 멈춤 알림을 보내지 않았다', !notices.some((x) => /사람의 답|person/.test(x.text)), { states, notices: notices.map((x) => x.text.slice(0, 200)) });
  check('(참고) 되살린 뒤 막힘(waiting)이 보였으면 screen_brief로 적혔다', !states.includes('waiting') || ev.some((e) => e.kind === 'unit_stop_quiet' && e.data && e.data.because === 'screen_brief') || ev.some((e) => e.kind === 'unit_stop'), { quiet: ev.filter((e) => e.kind.startsWith('unit_stop')).map((e) => e.data), recovered: ev.filter((e) => e.kind === 'recovered_by_board').map((e) => e.data) });
  fs.writeFileSync(path.join(OUT, 'restart-trace.json'), JSON.stringify({ since, states, events: ev, ldDeliveries: delivs('ld', since) }, null, 1));
  snap(name, 'restart-end');
}

async function peek() { for (const n of ['o1', 'ld']) { const t = snap(n, 'peek-' + Date.now()); log(n + ' ---\n' + t.split('\n').slice(-25).join('\n')); } log(JSON.stringify(list().map((s) => [s.name, s.state]))); }

async function stop() {
  for (const n of ['o1', 'ld']) { try { log(atrium('kill', n, '--yes').trim().slice(0, 200)); } catch (e) { log('kill ' + n + ' ' + e.message.slice(0, 160)); } }
  await sleep(3000);
  try { log(atrium('terminal', 'stop', '--yes').trim().slice(0, 200)); } catch (e) { log('terminal stop ' + e.message.slice(0, 160)); }
  try { log(atrium('backend', 'stop').trim().slice(0, 200)); } catch (e) { log('backend stop ' + e.message.slice(0, 160)); }
  const hc = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'herdr-core', BOARD);
  for (const d of [hc, OMO_DIR, A, CONVOS]) { try { fs.rmSync(d, { recursive: true, force: true }); log('지움 ' + d); } catch (e) { log('못 지움 ' + d + ' ' + e.message); } }
}

if (WHAT === 'setup') await setup();
else if (WHAT === 'wait') await wait();
else if (WHAT === 'ask') await ask();
else if (WHAT === 'revive') await revive();
else if (WHAT === 'restart') await restart();
else if (WHAT === 'peek') await peek();
else if (WHAT === 'stop') await stop();
const bad = results.filter((r) => !r.ok);
fs.writeFileSync(path.join(OUT, WHAT + '-results.json'), JSON.stringify(results, null, 1));
log('결과 ' + (results.length - bad.length) + '/' + results.length);
process.exit(bad.length ? 1 : 0);
