// P427 개발용 판 실시험: (가) 일하는 OmO를 Esc·Ctrl+C로 끊은 뒤 판 상태와 OmO가 내는 것(OSC 7501·기록 줄), (나) 입력 칸에 쓰던 글이 있을 때 판이 보내는 길(쉬는 세션·스티어링).
// 판: atrium-dev-p427, 48119, 창 원격 디버깅 9600, backend/.dev. 세션: 말을 걸지 않는 haiku 리드(ld), 리드가 띄운 omo 하위(o1)·Claude Code 하위(c1)·Codex 하위(x1).
// 실행(워크트리 뿌리): node app/test/e2e/p427-omo.mjs <setup|intr|draft|stop> [인자…]   결과는 experiments/p427/(저장소 밖)
//   intr <esc|ctrlc> [세션]: 긴 도구 호출 중에 끊기.  draft <idle|steer> [세션]: 입력 칸에 글을 쳐 두고 보내기
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { labDir, labSlug } from './lib/lab.mjs';

const WHAT = process.argv[2] || 'setup';
const ARG = process.argv[3] || '';
const NAME = process.argv[4] || 'o1';
const TAG = process.env.P427_TAG || 'round-1';
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev');
const OUT = path.join(REPO, 'experiments', 'p427', TAG);
const CONVOS = labDir('mtask-p427-projects');
const A = labDir('mtask-p427-a');
const BOARD = 'atrium-dev-p427', PORT = '48119';
const MODEL = process.env.P427_MODEL || 'anthropic-subscription/claude-haiku-5-5';
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_|MT_HERDR|CLAUDECODE$|CLAUDE_CODE_|CLAUDE_EFFORT|CLAUDE_PID$|CLAUDE_AGENT_SDK|ELECTRON_RUN_AS_NODE$)/.test(k)) delete process.env[k];
process.env.MT_E2E_OUT = path.relative(path.join(REPO, 'experiments'), OUT);
const ENV = {
  ATRIUM_TERMINAL_SESSION: BOARD, ATRIUM_HERDR_SESSION: BOARD, ATRIUM_PORT: PORT,
  ATRIUM_DATA_DIR: path.join(DEV, 'data'), ATRIUM_APP_USERDATA: path.join(DEV, 'app'),
  ATRIUM_CLAUDE_PROJECTS: CONVOS, ATRIUM_CLAUDE_DESKTOP: 'none', ATRIUM_TEST_PREFIX: 'p427-none-', ATRIUM_USAGE_PROBE: 'off',
};
Object.assign(process.env, ENV);
fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(CONVOS, { recursive: true });
const { logger, sleep } = await import('./harness.mjs');
const { assertTestBoard } = await import('./p9-guard.mjs');
assertTestBoard(ENV, { root: DEV });
const { boardAgent } = await import('./lib/board-agent.mjs');

const log = logger('p427-' + WHAT + '-' + ARG + '-' + TAG);
const atrium = (...a) => execFileSync(process.execPath, [path.join(REPO, 'backend', 'bin', 'atrium.mjs'), '--dev', ...a], { encoding: 'utf8', env: process.env, timeout: 180000 });
const call = (m, p = {}) => JSON.parse(atrium('--json', 'call', m, JSON.stringify(p)));
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); log((ok ? 'PASS ' : 'FAIL ') + name + (detail !== '' ? ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 1800) : '')); };
const list = () => call('session.list');
const byName = (n) => list().find((x) => x.name === n);
async function until(fn, ms, gap = 1500) { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) return null; await sleep(gap); } }
const events = (n, kinds, limit = 400) => call('session.events', { session: n, limit }).filter((e) => !kinds || kinds.includes(e.kind));
const ag = () => boardAgent({ env: ENV });
const strip = (t) => String(t || '').replace(/\x1b\[[0-9;?]*[ -\/]*[@-~]/g, '').replace(/\x1b\][^\x07]*(\x07|\x1b\\)/g, '');
const snap = (name, tag) => { try { const t = strip(call('terminal.snapshot', { session: name }).text); fs.writeFileSync(path.join(OUT, 'screen-' + name + '-' + tag + '.txt'), t); log('screen ' + tag + ' ' + t.length); return t; } catch (e) { log('snap ' + e.message.slice(0, 160)); return ''; } };
const OMO_DIR = path.join(os.homedir(), '.omo', 'agent', 'sessions', '--' + labSlug('mtask-p427-a') + '--');
// omo 기록에서 since 뒤의 줄 요약(메시지 역할·끝 까닭, 생명 주기 상태·입력 번호, 그 밖의 custom 종류)
function recordRows(sid, since) {
  let f = null; try { f = fs.readdirSync(OMO_DIR).find((x) => x.includes(sid) && x.endsWith('.jsonl')); } catch { f = null; }
  if (!f) return null;
  const rows = [];
  for (const l of fs.readFileSync(path.join(OMO_DIR, f), 'utf8').split('\n')) {
    let o; try { o = JSON.parse(l); } catch { continue; }
    const at = Date.parse(o.timestamp); if (!(at >= since)) continue;
    const t = '+' + ((at - since) / 1000).toFixed(1) + 's ';
    if (o.type === 'message') { const m = o.message || {}; const c = m.content; rows.push(t + 'message ' + m.role + (m.stopReason ? ' stop=' + m.stopReason : '') + (m.errorMessage ? ' err=' + String(m.errorMessage).slice(0, 80) : '') + ' ' + (Array.isArray(c) ? c.map((x) => x.type + ':' + String(x.text || x.name || '').slice(0, 60)).join(',') : String(c || '').slice(0, 60))); }
    else if (o.type === 'custom') rows.push(t + 'custom ' + o.customType + (o.customType === 'session-lifecycle' ? ' state=' + (o.data || {}).state + ' rev=' + (o.data || {}).humanInputRevision : ' ' + JSON.stringify(o.data || {}).slice(0, 120)));
    else rows.push(t + o.type + ' ' + JSON.stringify(o).slice(0, 160));
  }
  return rows;
}
async function work(name, prompt, kind = 'omo') {
  const a = ag();
  const extra = kind === 'omo' ? ['--kind', 'omo', '--model', MODEL, '--effort', 'low'] : kind === 'codex' ? ['--kind', 'codex'] : ['--model', 'haiku'];
  if (!byName(name)) { const r = await a.child('ld', name, ...extra, '--prompt', prompt); log('child', r.code, (r.stdout || r.stderr).slice(0, 400)); }
  else { const r = await a.prompt('ld', name, prompt); log('prompt', r.code, (r.stdout || r.stderr).slice(0, 300)); }
  const w = await until(() => { const s = byName(name); return s && s.state === 'working' ? s : null; }, 180000, 1000);
  check(name + ' 일하는 중(working)', !!w, byName(name) && { state: byName(name).state });
  return w;
}
const kindOf = (n) => (n.startsWith('c') ? 'claude' : n.startsWith('x') ? 'codex' : 'omo');

async function setup() {
  log(atrium('backend', 'start').trim().slice(0, 300));
  await sleep(1500);
  fs.mkdirSync(A, { recursive: true }); fs.writeFileSync(path.join(A, 'README.md'), '# mtask-p427-a\n');
  call('workspace.open', { path: A, select: true });
  call('settings.set', { key: 'language', value: 'ko' });
  const ld = await ag().lead('ld', { cwd: A });
  check('리드 haiku ready', ld && ld.state === 'ready');
}

const LONG = (sec) => 'Run exactly one shell command as a single tool call:  node -e "setTimeout(()=>{},' + sec * 1000 + ')"  and wait for it to finish. Then reply with exactly one line: DONE. Use no other tools.';
const SHORT = 'Do this slowly, one step at a time. Run the shell command  node -e "setTimeout(()=>{},8000)"  exactly four times, each as its own separate tool call, waiting for each to finish before starting the next (never in parallel). After all four, reply with exactly one line that starts with DONE and also contains every extra word you were asked to include. Use no other tools.';

// (가) 끊기
async function intr() {
  const key = ARG === 'ctrlc' ? 'ctrl+c' : 'esc';
  const name = NAME;
  const busy = process.env.P427_BUSY === 'bgthink' ? 'Do two things. First, start this shell command in the background and do not wait for it: node -e "setTimeout(()=>{},150000)" (use a background or detached run so you keep going). Second, right after starting it and without waiting, write a 1200-word story about a lighthouse keeper in plain prose. Then stop.' : process.env.P427_BUSY === 'think' ? 'Without using any tools, write a 1200-word story about a lighthouse keeper in plain prose.' : LONG(90);
  if (process.env.P427_BUSY === 'bgpause') {
    // 떼어 낸 eval(백그라운드)을 남긴 채 새 턴을 돌리다가 Esc로 멈춘다
    await work(name, LONG(Number(process.env.P427_SEC || 120)), kindOf(name));
    const sid0 = byName(name).sessionId;
    const bg = await until(() => { const r = recordRows(sid0, Date.now() - 120000) || []; return r.some((x) => /state=waiting_background/.test(x)) ? true : null; }, 120000, 2000);
    log('waiting_background seen', !!bg);
    snap(name, 'intr-bg');
    const r = await ag().prompt('ld', name, 'Without using any tools, write a 1200-word story about a lighthouse keeper in plain prose.', '--steer'); log('steer', r.code, (r.stdout || r.stderr).trim().slice(0, 200));
    await sleep(Number(process.env.P427_DELAY || 9000));
  } else if (!((byName(name) || {}).state === 'working' && process.env.P427_NOWORK)) { await work(name, busy, kindOf(name)); await sleep(Number(process.env.P427_DELAY || 12000)); }
  const sid = byName(name).sessionId;
  snap(name, 'intr-' + ARG + '-before');
  const since = Date.now();
  const r = call('session.keys', { session: name, keys: [key] }); log('keys', JSON.stringify(r));
  const line = []; let last = ''; let midDone = false;
  for (const t0 = Date.now(); Date.now() - t0 < Number(process.env.P427_WATCH || 45000);) {
    const s = byName(name) || {};
    const k = s.state + ' term=' + s.termStatus + (s.error ? ' err=' + JSON.stringify(s.error).slice(0, 80) : '');
    if (k !== last) { line.push({ t: +((Date.now() - since) / 1000).toFixed(1), key: k }); log('  +' + line[line.length - 1].t + 's ' + k); last = k; }
    if (!midDone && Date.now() - since > 5000) { midDone = true; snap(name, 'intr-' + ARG + '-mid'); }
    await sleep(700);
  }
  snap(name, 'intr-' + ARG + '-after');
  const ev = events(name, ['terminal_status', 'status', 'state']).filter((e) => (e.at || e.createdAt || 0) >= since - 60000).slice(-40);
  const rows = kindOf(name) === 'omo' ? recordRows(sid, since - 20000) : null;
  log('record rows:\n' + (rows || []).join('\n'));
  const fin = byName(name) || {};
  check(ARG + ' 뒤 판 상태가 working이 아니다', fin.state !== 'working', { state: fin.state, termStatus: fin.termStatus });
  fs.writeFileSync(path.join(OUT, 'intr-' + name + '-' + ARG + '.json'), JSON.stringify({ since, key, line, events: ev, record: rows, final: { state: fin.state, termStatus: fin.termStatus } }, null, 1));
}

// (나) 입력 칸에 쓰던 글이 있을 때 보내기. 쓰던 글은 창 카드의 터미널(xterm)에 사람처럼 친다(판이 받은 사람 입력: draftEdit·lastUserInputAt)
const DRAFT = process.env.P427_DRAFT || 'keep this draft 42';
const CDP = 9600;
async function draft() {
  const name = NAME, mode = ARG || 'idle';
  const kind = kindOf(name);
  if (mode === 'steer') await work(name, process.env.P427_STEERTASK === 'essay' ? 'Without using any tools, write a 1500-word story about a lighthouse keeper in plain prose. At the very end add one line that starts with DONE and contains every extra word you were asked to include.' : SHORT, kind);
  else {
    if (!byName(name)) { await work(name, 'Reply with exactly one word: READY', kind); }
    await until(() => { const s = byName(name); return s && s.state !== 'working' && s.state !== 'starting' ? s : null; }, 240000, 1500);
    await sleep(2000);
  }
  const { launch, closeApp } = await import('./harness.mjs');
  const { app, page } = await launch({ log, env: ENV, args: ['--remote-debugging-port=' + CDP] });
  let d = null, after = '';
  const word = mode === 'steer' ? 'PAPAYA' : 'KIWI';
  const since = Date.now();
  try {
    await page.setViewportSize({ width: 1440, height: 900 }).catch(() => {});
    await sleep(2500);
    const sid = byName(name).sessionId;
    const shot = async (n) => { await sleep(400); await page.screenshot({ path: path.join(OUT, n + '.png') }); log('그림 ' + n + '.png'); };
    const focus = () => page.evaluate((id) => { const ta = document.querySelector('.react-flow__node[data-id="' + id + '"] .xterm-helper-textarea'); if (!ta) return false; ta.focus(); return document.activeElement === ta; }, sid);
    check('카드 터미널에 초점', await focus());
    if (mode === 'steer') await sleep(4000);
    await page.keyboard.type(DRAFT, { delay: process.env.P427_INEXACT ? 4 : 20 });
    if (process.env.P427_INEXACT) { await page.keyboard.press('ArrowLeft'); await page.keyboard.press('End'); } // 판이 받은 사람 입력으로는 글을 정확히 모르게 한다(커서 옮김)
    await sleep(4500); // 사람이 치는 중(3초)을 지난다
    snap(name, 'draft-' + mode + '-typed'); await shot(name + '-' + mode + '-1-typed');
    const text = mode === 'steer' ? 'Extra instruction: in your final one-line reply also include the word ' + word + '.' : 'Reply with exactly one line containing the word ' + word + '. Use no tools.';
    const r = await ag().prompt('ld', name, text, ...(mode === 'steer' ? ['--steer'] : [])); log('prompt', r.code, (r.stdout || r.stderr).trim().slice(0, 300));
    const line = []; let last = '';
    for (const t0 = Date.now(); Date.now() - t0 < Number(process.env.P427_WATCH || 60000);) {
      d = call('delivery.list', { session: name, limit: 10 }).find((x) => (x.text || '').includes(word));
      const s = byName(name) || {};
      const k = s.state + ' ' + (d ? d.status + '/' + (d.reason || '') + (d.steerWhy ? '!' + d.steerWhy : '') : '-');
      if (k !== last) { line.push({ t: +((Date.now() - since) / 1000).toFixed(1), key: k }); log('  +' + line[line.length - 1].t + 's ' + k); last = k; }
      if (d && ['confirmed', 'unconfirmed', 'failed', 'cancelled'].includes(d.status) && s.state !== 'working' && Date.now() - since > 8000) break;
      await sleep(1000);
    }
    await sleep(3000);
    after = snap(name, 'draft-' + mode + '-after'); await shot(name + '-' + mode + '-2-after');
    if (process.env.P427_INEXACT) {
      // 사람이 쓰던 글을 지우면 그때 넣는다
      const dq = call('delivery.list', { session: name, limit: 10 }).find((x) => (x.text || '').includes(word));
      check('inexact: 쓰던 글을 건드리지 않고 기다린다(queued draft)', dq && dq.status === 'queued' && dq.reason === 'draft', dq && { status: dq.status, reason: dq.reason, draftWhy: dq.draftWhy });
      const { readDraftBox: rb } = await import('file:///' + path.join(REPO, 'backend', 'src', 'draft-aside.mjs').replace(/\\/g, '/'));
      check('inexact: 입력 칸 글 그대로(붙지 않음)', rb(after, kind).text.replace(/\s+/g, '') === DRAFT.replace(/\s+/g, ''), rb(after, kind).text.slice(0, 80));
      if (await focus()) { await page.keyboard.press('End'); for (let i = 0; i < DRAFT.length + 4; i++) await page.keyboard.press('Backspace'); }
      const dc = await until(() => { const x = call('delivery.list', { session: name, limit: 10 }).find((y) => (y.text || '').includes(word)); return x && x.status === 'confirmed' ? x : null; }, 60000, 1000);
      check('inexact: 지운 뒤 넣음(confirmed)', !!dc, dc && dc.reason);
      d = dc || d; await sleep(3000); after = snap(name, 'draft-' + mode + '-after2'); await shot(name + '-' + mode + '-3-cleared');
    }
    const ev = events(name, ['delivery', 'delivery_draft', 'delivery_steer_blocked', 'delivery_now', 'delivery_recover', 'delivery_not_submitted']).filter((e) => (e.t || 0) >= since - 2000);
    fs.writeFileSync(path.join(OUT, 'draft-' + name + '-' + mode + '.json'), JSON.stringify({ since, line, delivery: d, events: ev, record: kind === 'omo' ? recordRows(sid, since - 5000) : null }, null, 1));
    // 쓰던 글을 지워 둔다(다음 시험)
    if (await focus()) { await page.keyboard.press('End'); for (let i = 0; i < DRAFT.length + 4; i++) await page.keyboard.press('Backspace'); }
  } finally { await closeApp(app); }
  check(mode + ' 전달 끝 상태 confirmed', d && d.status === 'confirmed', d && { status: d.status, reason: d.reason, steerWhy: d.steerWhy });
  const { readDraftBox } = await import('file:///' + path.join(REPO, 'backend', 'src', 'draft-aside.mjs').replace(/\\/g, '/'));
  const box = readDraftBox(after, kind);
  if (!process.env.P427_INEXACT) check(mode + ' 끝에 입력 칸에 쓰던 글 그대로', box.text === DRAFT, box.text);
}

// OmO Ctrl+C(app.clear)가 입력 칸 글을 다 비우는가(커서가 끝이 아니어도), 일하는 턴을 멈추지 않는가
async function keytest() {
  const name = NAME, mode = ARG || 'idle';
  if (mode === 'working') await work(name, LONG(25), kindOf(name));
  const { launch, closeApp } = await import('./harness.mjs');
  const { app, page } = await launch({ log, env: ENV, args: ['--remote-debugging-port=' + CDP] });
  try {
    await sleep(2500);
    const sid = byName(name).sessionId;
    const focus = () => page.evaluate((id) => { const ta = document.querySelector('.react-flow__node[data-id="' + id + '"] .xterm-helper-textarea'); if (!ta) return false; ta.focus(); return document.activeElement === ta; }, sid);
    await focus();
    await page.keyboard.type(DRAFT, { delay: 10 });
    await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowLeft');
    await sleep(3500);
    const { readDraftBox: rb } = await import('file:///' + path.join(REPO, 'backend', 'src', 'draft-aside.mjs').replace(/\\/g, '/'));
    const b0 = rb(snap(name, 'key-' + mode + '-0'), 'omo');
    call('session.keys', { session: name, keys: ['ctrl+c'] });
    await sleep(1500);
    const b1 = rb(snap(name, 'key-' + mode + '-1'), 'omo');
    const s1 = byName(name) || {};
    check('Ctrl+C 한 번 뒤 입력 칸 빔(커서가 끝이 아니어도)', b0.text && b1.found && !b1.text, { before: b0.text.slice(0, 40), after: b1.text });
    if (mode === 'working') check('Ctrl+C가 일하는 턴을 멈추지 않음', s1.state === 'working', s1.state);
    await sleep(3000);
    check('세션이 살아 있음', ['ready', 'working'].includes((byName(name) || {}).state), (byName(name) || {}).state);
  } finally { await closeApp(app); }
}

async function stop() {
  for (const n of ['o1', 'o2', 'o3', 'c1', 'x1', 'ld']) { try { log(atrium('kill', n, '--yes').trim().slice(0, 200)); } catch (e) { log('kill ' + n + ' ' + e.message.slice(0, 160)); } }
  await sleep(3000);
  try { log(atrium('terminal', 'stop', '--yes').trim().slice(0, 200)); } catch (e) { log('terminal stop ' + e.message.slice(0, 160)); }
  try { log(atrium('backend', 'stop').trim().slice(0, 200)); } catch (e) { log('backend stop ' + e.message.slice(0, 160)); }
  const hc = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'herdr-core', BOARD);
  for (const d of [hc, OMO_DIR, A, CONVOS]) { try { fs.rmSync(d, { recursive: true, force: true }); log('지움 ' + d); } catch (e) { log('못 지움 ' + d + ' ' + e.message); } }
}

if (WHAT === 'setup') await setup();
else if (WHAT === 'intr') await intr();
else if (WHAT === 'draft') await draft();
else if (WHAT === 'idlewait') { const s = await until(() => { const x = byName(NAME); return x && x.state !== 'working' ? x : null; }, Number(ARG || 240000), 2000); check(NAME + ' 쉼', !!s, s && s.state); }
else if (WHAT === 'ev') { for (const e of events(NAME, null, Number(ARG || 60))) log(JSON.stringify(e).slice(0, 260)); }
else if (WHAT === 'restart') { try { log(atrium('backend', 'stop').trim().slice(0, 200)); } catch (e) { log('stop ' + e.message.slice(0, 200)); } await sleep(2000); log(atrium('backend', 'start').trim().slice(0, 200)); await sleep(3000); const o = await until(() => ['ready', 'working'].includes((byName(NAME) || {}).state), 180000, 3000); check(NAME + ' 다시 뜬 뒤 보임', !!o, (byName(NAME) || {}).state); }
else if (WHAT === 'status') log(JSON.stringify(call('backend.status').omoPoll));
else if (WHAT === 'keytest') await keytest();
else if (WHAT === 'cost') {
  // omo 여럿이 일하는 동안 기록 주기 읽기 비용(backend.status omoPoll의 차이)
  const names = (ARG || 'o1,o2,o3').split(',');
  for (const n of names) { const a = ag(); if (!byName(n)) await a.child('ld', n, '--kind', 'omo', '--model', MODEL, '--effort', 'low', '--prompt', LONG(70)); else await a.prompt('ld', n, LONG(70)); }
  await until(() => names.every((n) => (byName(n) || {}).state === 'working'), 120000, 1500);
  const c0 = call('backend.status').omoPoll || { n: 0, ms: 0, max: 0 };
  const t0 = Date.now(); await sleep(60000);
  const c1 = call('backend.status').omoPoll || { n: 0, ms: 0, max: 0 };
  const working = names.filter((n) => (byName(n) || {}).state === 'working').length;
  const sizes = names.map((n) => { const sid = (byName(n) || {}).sessionId; let f = null; try { f = fs.readdirSync(OMO_DIR).find((x) => x.includes(sid)); } catch {} return f ? fs.statSync(path.join(OMO_DIR, f)).size : null; });
  const r = { sessions: names.length, workingAtEnd: working, seconds: Math.round((Date.now() - t0) / 1000), reads: c1.n - c0.n, totalMs: +(c1.ms - c0.ms).toFixed(2), avgMs: +((c1.ms - c0.ms) / Math.max(1, c1.n - c0.n)).toFixed(3), maxMsEver: +c1.max.toFixed(2), recordBytes: sizes };
  log(JSON.stringify(r)); fs.writeFileSync(path.join(OUT, 'poll-cost.json'), JSON.stringify(r, null, 1));
}
else if (WHAT === 'peek') snap(NAME, 'peek-' + Date.now());
else if (WHAT === 'stop') await stop();
const bad = results.filter((r) => !r.ok);
fs.writeFileSync(path.join(OUT, WHAT + '-' + ARG + '-' + NAME + '-results.json'), JSON.stringify(results, null, 1));
log('결과 ' + (results.length - bad.length) + '/' + results.length);
process.exit(bad.length ? 1 : 0);
