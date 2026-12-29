// P445 개발용 판 실측·실시험: Claude Code 세션에 "!" 셸 명령(!echo hi, !git status, 오래 도는 명령, 실패, 긴 출력, 여러 줄)을 판 대기열(휴대폰·명령 바와 같은 session.send)로 보내고
//   전달 상태·hook·세션 기록 줄·화면을 시각과 함께 남긴다. 명령 바로 뒤에 보낸 보통 글이 얼마나 대기열에 묶이는지도 잰다(p442-slash.mjs를 본떴다).
// 판: atrium-dev-p445, 48137, backend/.dev. 세션: hk(haiku). 휴대폰 흉내 원격 48138.
// 실행(워크트리 뿌리): node app/test/e2e/p445-bang.mjs <setup|restart|probe|typed|steer|phone|stop> [round] [명령…]   결과는 experiments/p445/(저장소 밖)
// round-1(고치기 전): probe는 명령마다 전달 상태·hook·기록 줄을 남긴다. typed는 오래 도는 ! 명령 동안 뒤 글(type·queue)을 잰다.
// round-2(고친 뒤): probe는 확인 까닭(shell)·시간·뒤 글·기록의 <bash-input> 줄 수(한 번만 돌았나)를 PASS/FAIL로, steer는 리드(cl)의 atrium prompt --steer "!…",
//   phone은 휴대폰 입력 줄의 "!" 명령과 스티어링 대기 줄 글을 본다
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { labDir } from './lib/lab.mjs';

const WHAT = process.argv[2] || 'setup';
const TAG = process.argv[3] || 'round-1';
const ONLY = process.argv.slice(4);
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev');
const OUT = path.join(REPO, 'experiments', 'p445', ['call', 'screen'].includes(WHAT) ? 'misc' : TAG);
const CONVOS = labDir('mtask-p445-projects');
const A = labDir('mtask-p445-a');
const BOARD = 'atrium-dev-p445', PORT = '48137';
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_|MT_HERDR|CLAUDECODE$|CLAUDE_CODE_|CLAUDE_EFFORT|CLAUDE_PID$|CLAUDE_AGENT_SDK|ELECTRON_RUN_AS_NODE$)/.test(k)) delete process.env[k];
const ENV = {
  ATRIUM_TERMINAL_SESSION: BOARD, ATRIUM_HERDR_SESSION: BOARD, ATRIUM_PORT: PORT,
  ATRIUM_DATA_DIR: path.join(DEV, 'data'), ATRIUM_APP_USERDATA: path.join(DEV, 'app'),
  ATRIUM_CLAUDE_PROJECTS: CONVOS, ATRIUM_CLAUDE_DESKTOP: 'none', ATRIUM_TEST_PREFIX: 'p445-none-', ATRIUM_USAGE_PROBE: 'off',
  // 휴대폰 길(흉내 tailscale, 흉내 원격 48135)
  ATRIUM_TAILSCALE: path.join(REPO, 'app', 'test', 'e2e', 'p49-fake-tailscale.mjs'), P49_FAKE_TS_PORT: PORT,
  ATRIUM_WEB_HOSTS: `pc.example.ts.net:48138,localhost:48138`,
};
const SIM = 48138;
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
const list = () => call('session.list');
const byName = (n) => list().find((x) => x.name === n);
async function until(fn, ms, gap = 1000) { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) return null; await sleep(gap); } }
const ag = () => boardAgent({ env: ENV });
const USER_SETTINGS = path.join(os.homedir(), '.claude', 'settings.json');
const settingsHash = () => { try { return crypto.createHash('sha256').update(fs.readFileSync(USER_SETTINGS)).digest('hex').slice(0, 16); } catch { return null; } };
const screen = (n) => { try { return call('terminal.snapshot', { session: n, format: 'text' }).text || ''; } catch (e) { return 'ERR ' + e.message.slice(0, 80); } };
const tail = (t, k = 10) => t.split('\n').map((l) => l.trimEnd()).filter(Boolean).slice(-k).join('\n');

async function setup() {
  log(atrium('backend', 'start').trim().slice(0, 300));
  await sleep(1500);
  fs.mkdirSync(A, { recursive: true });
  fs.writeFileSync(path.join(A, 'README.md'), '# mtask-p445-a\n');
  call('workspace.open', { path: A, select: true });
  const hk = await ag().lead('hk', { cwd: A, model: 'haiku' });
  check('hk haiku ready', hk && hk.state === 'ready');
}

// 한 명령을 보내고 그 뒤 follow 글을 보낸 다음 windowMs 동안 상태를 잰다
async function probeOne(name, cmd, { follow = 'Reply with exactly one line: PONG and nothing else. Do not use any tool.', windowMs = 45000, phone = false, after = null, escAt = 0, expect = null } = {}) {
  const ready = await until(() => { const s = byName(name); return s && s.state === 'ready' ? s : null; }, 120000, 1500);
  if (!ready) { log('NOT READY', name, byName(name)); return null; }
  const get = call('session.get', { session: name });
  const tx = get.transcriptPath;
  const txLen0 = (() => { try { return fs.readFileSync(tx, 'utf8').split('\n').length; } catch { return 0; } })();
  const evSince = Date.now();
  const h0 = settingsHash();
  const t0 = Date.now();
  const r1 = call('session.send', { target: [name], text: cmd });
  const id1 = r1.deliveries[0].deliveryId;
  let id2 = null;
  if (follow) { await sleep(500); const r2 = call('session.send', { target: [name], text: follow }); id2 = r2.deliveries[0].deliveryId; }
  const tl = []; let last1 = '', last2 = '', lastState = '';
  const shots = {};
  let escDone = 0, d1 = null, d2 = null;
  while (Date.now() - t0 < windowMs) {
    const ds = call('delivery.list', { session: name, limit: 10 });
    d1 = ds.find((x) => x.deliveryId === id1) || d1; d2 = (id2 ? ds.find((x) => x.deliveryId === id2) : null) || d2;
    if (escAt && !escDone && Date.now() - t0 >= escAt) { shots.beforeEsc = tail(screen(name), 8); shots.followBeforeEsc = d2 ? d2.status + '/' + (d2.reason || '') : '-'; call('session.keys', { session: name, keys: ['esc'] }); escDone = Date.now(); log('esc pressed', name); }
    const st = (byName(name) || {}).state;
    const k1 = d1 ? d1.status + '/' + (d1.reason || '') : '?', k2 = d2 ? d2.status + '/' + (d2.reason || '') : '-';
    const dt = Date.now() - t0;
    if (k1 !== last1 || k2 !== last2 || st !== lastState) { tl.push({ dt, cmd: k1, follow: k2, state: st }); last1 = k1; last2 = k2; lastState = st; }
    for (const at of [1500, 6000, 20000]) if (!shots[at] && dt >= at) shots[at] = tail(screen(name), 8);
    if (d1 && d2 && ['confirmed', 'unconfirmed', 'failed', 'cancelled'].includes(d1.status) && ['confirmed', 'unconfirmed', 'failed', 'cancelled'].includes(d2.status) && dt > 8000 && (!escAt || escDone)) break;
    await sleep(400);
  }
  const evs = call('session.events', { session: name, since: evSince - 1000, limit: 200 }).map((e) => ({ dt: (e.at || e.ts || e.createdAt || 0) - t0, type: e.type, ...(e.data || e.payload || {}) })).map((e) => JSON.stringify(e).slice(0, 260));
  const txLines = (() => { try { return fs.readFileSync(tx, 'utf8').split('\n').slice(txLen0 - 1).filter(Boolean).map((l) => { try { const j = JSON.parse(l); const c = j.message && j.message.content; const text = typeof c === 'string' ? c : Array.isArray(c) ? c.map((x) => x.text || x.type).join('|') : ''; return { dt: Date.parse(j.timestamp) - t0, type: j.type, sub: j.subtype || null, meta: j.isMeta || null, text: String(text).slice(0, 160) }; } catch { return { raw: l.slice(0, 120) }; } }); } catch (e) { return ['ERR ' + e.message]; } })();
  const h1 = settingsHash();
  const out = { cmd, name, t0: new Date(t0).toISOString(), timeline: tl, events: evs, transcript: txLines, shots, settingsChanged: h0 !== h1 };
  fs.writeFileSync(path.join(OUT, name + '-' + cmd.replace(/[^a-z0-9]+/gi, '_').slice(0, 40) + '.json'), JSON.stringify(out, null, 1));
  log('PROBE', cmd, JSON.stringify(tl));
  if (expect) {
    const cmdMs = d1 && d1.confirmedAt && d1.sentAt ? d1.confirmedAt - d1.sentAt : null;
    const fSent = d2 && (d2.sentAt || d2.confirmedAt) ? (d2.sentAt || d2.confirmedAt) - t0 : null; // hook이 보내는 중에 확인하면 sentAt이 비어 있다
    check(`${cmd}: 명령 확인 까닭 ${[].concat(expect.reason).join('|')}`, d1 && d1.status === 'confirmed' && [].concat(expect.reason).includes(d1.reason || null), { status: d1 && d1.status, reason: d1 && d1.reason, cmdMs });
    if (expect.cmdMs) check(`${cmd}: 확인까지 ${expect.cmdMs}ms 안`, cmdMs != null && cmdMs <= expect.cmdMs, cmdMs);
    if (expect.followMs) check(`${cmd}: 뒤 글이 ${expect.followMs}ms 안에 들어감`, fSent != null && fSent <= expect.followMs, fSent);
    if (expect.dialogHold) check(`${cmd}: 창이 떠 있는 동안 뒤 글은 dialog_open으로 기다림`, shots.followBeforeEsc === 'queued/dialog_open', shots.followBeforeEsc);
    if (expect.dialogHold) check(`${cmd}: Esc 뒤 4.5초 안에 뒤 글이 들어감(Esc도 사람 입력이라 기존 user_typing 3초를 기다린다)`, d2 && d2.sentAt && escDone && d2.sentAt - escDone <= 4500, d2 && d2.sentAt && escDone ? d2.sentAt - escDone : null);
    check(`${cmd}: 명령은 한 번만 보냄(재전송 없음)`, !evs.some((e) => /"action":"resend"/.test(e)) && (d1 ? (d1.attempts || 1) <= 1 : false), d1 && d1.attempts);
    check(`${cmd}: 사용자 settings.json 그대로`, h0 === h1);
  }
  if (after) await after();
  return out;
}

async function probe() {
  const plan = [
    ['hk', '!echo hi'],
    ['hk', '!git status'],
    ['hk', '!sleep 15 && echo done', { windowMs: 60000 }],
    ['hk', '!ls /no/such/dir'],
    ['hk', '!seq 1 3000'],
    ['hk', '!echo one\necho two'],
    ['hk', 'echo plain', { follow: null, windowMs: 20000 }],
  ].filter(([n, c]) => !ONLY.length || ONLY.includes(c));
  for (const [n, c, o] of plan) { if (!byName(n)) { log('skip (no session)', n, c); continue; } await probeOne(n, c, o || {}); await sleep(2000); }
}

// 오래 도는 ! 명령이 도는 동안 뒤 글: 명령은 터미널에 바로 치고(대기열 밖), 뒤 글은 휴대폰처럼 whileWorking 'type'(일하는 중이면 바로 넣기)이나 보통 대기열로 보낸다
async function typed() {
  const mode = ONLY[0] || 'type';
  const name = 'hk';
  const ready = await until(() => { const s = byName(name); return s && s.state === 'ready' ? s : null; }, 120000, 1500);
  const get = call('session.get', { session: name });
  const tx = get.transcriptPath;
  const txLen0 = (() => { try { return fs.readFileSync(tx, 'utf8').split('\n').length; } catch { return 0; } })();
  const evSince = Date.now();
  const t0 = Date.now();
  // 판 대기열 밖에서 치기: 이 판의 hc(atrium-dev-p445)로 패널에 붙여 넣고 Enter
  const HC = path.join(DEV, 'data', 'hc', 'bin', 'herdr-core.exe');
  execFileSync(HC, ['send', get.paneId, '!sleep 12 && echo done-' + mode], { env: { ...process.env, HC_SESSION: BOARD }, encoding: 'utf8', timeout: 30000 });
  await sleep(2500);
  const shotA = tail(screen(name), 8);
  const st = (byName(name) || {}).state;
  const r2 = call('session.send', { target: [name], text: 'P445 follow (' + mode + '): reply with exactly one line PONG and nothing else. Do not use any tool.', ...(mode === 'type' ? { whileWorking: 'type' } : {}) });
  const id2 = r2.deliveries[0].deliveryId;
  const tl = []; let last = '';
  const shots = { atSend: shotA, stateAtSend: st };
  while (Date.now() - t0 < 45000) {
    const d2 = call('delivery.list', { session: name, limit: 10 }).find((x) => x.deliveryId === id2);
    const s = (byName(name) || {}).state; const k = (d2 ? d2.status + '/' + (d2.reason || '') : '?') + ' ' + s;
    if (k !== last) { tl.push({ dt: Date.now() - t0, k }); last = k; }
    const dt = Date.now() - t0;
    for (const at of [5000, 9000, 16000, 25000]) if (!shots[at] && dt >= at) shots[at] = tail(screen(name), 10);
    await sleep(400);
  }
  const evs = call('session.events', { session: name, since: evSince - 1000, limit: 200 }).map((e) => JSON.stringify({ type: e.type, ...(e.data || e.payload || {}) }).slice(0, 220)).filter((e) => /"ev"|"action"/.test(e));
  const txLines = (() => { try { return fs.readFileSync(tx, 'utf8').split('\n').slice(Math.max(0, txLen0 - 1)).filter(Boolean).map((l) => { try { const j = JSON.parse(l); const c = j.message && j.message.content; const text = typeof c === 'string' ? c : Array.isArray(c) ? c.map((x) => x.text || x.type).join('|') : ''; return j.type === 'user' || j.type === 'assistant' || j.type === 'queue-operation' || j.type === 'attachment' ? (Date.parse(j.timestamp) - t0) + ' ' + j.type + ' ' + (j.operation || '') + ' ' + String(text || (j.attachment && JSON.stringify(j.attachment)) || j.content || '').slice(0, 160) : null; } catch { return null; } }).filter(Boolean); } catch (e) { return ['ERR ' + e.message]; } })();
  const out = { mode, timeline: tl, events: evs, transcript: txLines, shots };
  fs.writeFileSync(path.join(OUT, 'typed-' + mode + '.json'), JSON.stringify(out, null, 1));
  log('TYPED', mode, JSON.stringify(tl));
}

async function restart() {
  try { log(atrium('backend', 'stop').trim().slice(0, 200)); } catch (e) { log('backend stop', e.message.slice(0, 200)); }
  await sleep(1500);
  log(atrium('backend', 'start').trim().slice(0, 300));
  for (const n of ['hk']) { const s = await until(() => { const x = byName(n); return x && x.state === 'ready' ? x : null; }, 60000, 1500); log('after restart', n, s ? s.state : 'missing'); }
}

// 기록의 <bash-input> 줄 수(명령이 몇 번 돌았나)
const bashCount = (tx, since, cmd) => { try { return fs.readFileSync(tx, 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter((j) => j && j.type === 'user' && Date.parse(j.timestamp) >= since && typeof (j.message && j.message.content) === 'string' && j.message.content.trim() === '<bash-input>' + cmd + '</bash-input>').length; } catch { return -1; } };
async function round2() {
  const plan = [
    ['hk', '!echo hi', { expect: { reason: 'shell', cmdMs: 3000, followMs: 6000 } }],
    ['hk', '!git status', { expect: { reason: 'shell', cmdMs: 3000, followMs: 6000 } }],
    ['hk', '!ls /no/such/dir', { expect: { reason: 'shell', cmdMs: 3000, followMs: 6000 } }],
    ['hk', '!seq 1 3000', { expect: { reason: 'shell', cmdMs: 3000, followMs: 8000 } }],
    ['hk', '!echo one\necho two', { expect: { reason: 'shell', cmdMs: 3000, followMs: 6000 } }],
    // 오래 도는 명령은 기록 줄이 명령이 끝난 뒤에야 파일에 쓰인다(시각은 앞당겨 적힌다, 실측 0.42초로 적고 8.7초에 씀). 그래서 화면(빈 입력 칸)으로 command
    ['hk', '!sleep 15 && echo done', { windowMs: 60000, expect: { reason: ['shell', 'command'], cmdMs: 3000 } }],
  ].filter(([n, c]) => !ONLY.length || ONLY.includes(c));
  for (const [n, c, o] of plan) {
    if (!byName(n)) { log('skip (no session)', n, c); continue; }
    const tx = call('session.get', { session: n }).transcriptPath;
    const since = Date.now();
    const out = await probeOne(n, c, o || {});
    await sleep(8000);
    const runs = bashCount(tx, since, c.slice(1));
    check(`${c}: 셸 명령이 한 번만 돌았다(기록의 <bash-input> 줄 수)`, runs === 1, runs);
    if (c.startsWith('!sleep')) { const fol = out && out.timeline.find((x) => /^sent|^confirmed/.test(x.follow)); check(`${c}: 뒤 글은 명령이 끝난 뒤 들어갔다(15초 넘어서)`, fol && fol.dt >= 15000, fol); }
    await sleep(2000);
  }
}

// 스티어링: hk가 오래 도는 ! 명령으로 일하는 동안 리드(cl)가 atrium prompt hk --steer "!…"를 보낸다. 판 대기열에서 기다리고(steerWhy shell_command) 턴이 끝나면 한 번만 돈다
async function steer() {
  if (!byName('cl')) { const cl = await ag().lead('cl', { cwd: A, model: 'haiku' }); check('cl haiku ready', cl && cl.state === 'ready'); }
  await until(() => { const s = byName('hk'); return s && s.state === 'ready' ? s : null; }, 120000, 1500);
  const tx = call('session.get', { session: 'hk' }).transcriptPath;
  const since = Date.now();
  call('session.send', { target: ['hk'], text: '!sleep 12 && echo busy-445' });
  await until(() => { const s = byName('hk'); return s && s.state === 'working' ? s : null; }, 10000, 300);
  await sleep(1500);
  const r = await ag().run('cl', 'prompt', 'hk', '--steer', '!echo steer-445');
  log('CLI', r.code, (r.stdout + r.stderr).trim());
  check('steer: atrium prompt 출력이 셸 명령은 판 대기열에서 기다린다고 말한다', /셸 명령\(!\).*판 대기열|shell command \(!\).*board queue/i.test(r.stdout), r.stdout.trim());
  check('steer: 바로 넣었다(typed)고 하지 않는다', !/typed|대기 메시지로|입력 칸에 넣었/i.test(r.stdout), r.stdout.trim());
  const did = (r.stdout.match(/\b(d[0-9a-f]{10})\b/) || [])[1];
  const d0 = did ? call('delivery.list', { session: 'hk', limit: 10 }).find((x) => x.deliveryId === did) : null;
  const sb = call('session.events', { session: 'hk', limit: 80 }).filter((e) => JSON.stringify(e).includes(did) && /"why":"shell_command"/.test(JSON.stringify(e)));
  check('steer: 전달은 판 대기열(queued/working)이고 까닭 이벤트 steer_blocked shell_command', d0 && d0.status === 'queued' && d0.reason === 'working' && sb.length === 1, { d0, sb: sb.length });
  const done = await until(() => { const x = call('delivery.list', { session: 'hk', limit: 10 }).find((y) => d0 && y.deliveryId === d0.deliveryId); return x && x.status === 'confirmed' ? x : null; }, 60000, 500);
  check('steer: 턴이 끝난 뒤 shell로 확인', done && done.reason === 'shell', done);
  await sleep(10000);
  check('steer: !echo steer-445는 한 번만 돌았다', bashCount(tx, since, 'echo steer-445') === 1, bashCount(tx, since, 'echo steer-445'));
  check('steer: !sleep 12 && echo busy-445는 한 번만 돌았다', bashCount(tx, since, 'sleep 12 && echo busy-445') === 1, bashCount(tx, since, 'sleep 12 && echo busy-445'));
}

// 휴대폰 길: 흉내 원격으로 짝짓고 휴대폰 입력 줄에서 보낸다(p90 방식)
async function phone() {
  const { startTsSim } = await import('file:///' + path.join(REPO, 'backend', 'tools', 'ts-sim-proxy.mjs').replace(/\\/g, '/'));
  const { chromium } = await import('playwright');
  const st0 = call('settings.get').settings;
  for (const d of call('device.list').devices) call('device.revoke', { id: d.id });
  if (st0.remotePasskey !== false) call('settings.set', { remotePasskey: false });
  if (st0.remoteAccess === false) call('settings.set', { remoteAccess: true });
  const sim = startTsSim({ listen: SIM, target: +PORT, name: 'pc.example.ts.net', login: 'me@example.com', keepOrigin: true }); sim.cfg.ip = '100.64.0.2';
  await sim.ready;
  const pwDir = path.join(process.env.LOCALAPPDATA || '', 'ms-playwright');
  const chromeExe = (() => { try { return fs.readdirSync(pwDir).filter((d) => /^chromium-\d+$/.test(d)).sort().reverse().map((d) => path.join(pwDir, d, 'chrome-win64', 'chrome.exe')).find((f) => fs.existsSync(f)); } catch { return null; } })();
  const browser = await chromium.launch({ headless: true, ...(chromeExe ? { executablePath: chromeExe } : { channel: 'chromium' }) });
  try {
    const W = 393, H = 852;
    const ctx = await browser.newContext({ viewport: { width: W, height: H }, screen: { width: W, height: H }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, locale: 'ko-KR', userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' });
    const pg = await ctx.newPage();
    pg.on('pageerror', (e) => log('[phone pageerror] ' + e.message));
    const base = `http://localhost:${SIM}`;
    await pg.goto(base + '/');
    const paired = await pg.waitForSelector('[data-role=pair]', { timeout: 30000 }).then(() => true, () => false);
    if (!paired) { await pg.screenshot({ path: path.join(OUT, 'phone-00-nopair.png') }).catch(() => {}); log('no pair screen', pg.url(), (await pg.evaluate(() => document.body.innerText).catch(() => '')).slice(0, 400)); throw new Error('no pair screen'); }
    await pg.fill('[data-field=pair-code]', call('device.code').code);
    await pg.click('[data-action=pair-submit]');
    await pg.waitForFunction(() => window.__mt && window.__mt.api && window.__mt.api.conn && window.__mt.api.conn.phase === 'open', null, { timeout: 60000 });
    await pg.waitForFunction(() => !document.querySelector('[data-role=splash]'), null, { timeout: 15000 }).catch(() => {});
    await sleep(1500);
    const op = await until(() => { const x = byName('hk'); return x && x.state === 'ready' ? x : null; }, 120000, 1500);
    await pg.screenshot({ path: path.join(OUT, 'phone-00-list.png') }).catch(() => {});
    await pg.evaluate((x) => window.__mtMobile.open(x), op.sessionId);
    await pg.waitForSelector(`[data-role=mp-session][data-session="${op.sessionId}"]`, { timeout: 20000 });
    await pg.waitForSelector('[data-field=mp-text]', { timeout: 20000 });
    await sleep(2000);
    const sendFromPhone = async (text) => { await pg.fill('[data-field=mp-text]', text); await pg.tap('[data-action=mp-send]'); const t = Date.now(); await pg.waitForFunction(() => !document.querySelector('[data-field=mp-text]').value, null, { timeout: 10000 }).catch(() => {}); return t; };
    const h0 = settingsHash();
    const before = new Set(call('delivery.list', { session: 'hk', limit: 20 }).map((d) => d.deliveryId));
    const txP = call('session.get', { session: 'hk' }).transcriptPath; const sinceP = Date.now();
    const t0 = await sendFromPhone('!echo phone-445');
    await sleep(600);
    const FOLLOW = 'P445 phone follow: reply with exactly one line PONG and nothing else. Do not use any tool.';
    const t1 = await sendFromPhone(FOLLOW);
    await pg.screenshot({ path: path.join(OUT, 'phone-01-sent.png') }).catch(() => {});
    const done = await until(() => { const ds = call('delivery.list', { session: 'hk', limit: 20 }).filter((d) => !before.has(d.deliveryId)); return ds.length >= 2 && ds.every((d) => d.sentAt) ? ds : null; }, 30000, 400);
    await sleep(3000);
    await pg.screenshot({ path: path.join(OUT, 'phone-02-after.png') }).catch(() => {});
    const ds = call('delivery.list', { session: 'hk', limit: 20 }).filter((d) => !before.has(d.deliveryId)).sort((a, b) => a.createdAt - b.createdAt);
    log('PHONE deliveries', JSON.stringify(ds.map((d) => ({ s: d.status, r: d.reason, chars: d.chars, sentAt: d.sentAt && d.sentAt - t0, confirmedAt: d.confirmedAt && d.confirmedAt - t0, attempts: d.attempts }))));
    const [cmd, fol] = ds; // 만든 순서: 명령, 뒤 글
    check('phone: !echo phone-445가 shell로 확인', cmd && cmd.status === 'confirmed' && cmd.reason === 'shell', cmd);
    check('phone: 확인까지 3초 안', cmd && cmd.confirmedAt - cmd.sentAt <= 3000, cmd && cmd.confirmedAt - cmd.sentAt);
    const fAt = fol && (fol.sentAt || fol.confirmedAt); // hook이 보내는 중에 확인하면 sentAt이 비어 있다
    check('phone: 뒤 글이 보낸 뒤 6초 안에 들어감', fAt && fAt - t1 <= 6000, fAt && fAt - t1);
    const note = await pg.evaluate(() => [...document.querySelectorAll('[data-role=mp] *')].map((e) => e.childElementCount === 0 ? (e.textContent || '').trim() : '').filter((x) => /명령|command/i.test(x)).slice(0, 5)).catch(() => []);
    log('phone note', JSON.stringify(note));
    check('phone: settings.json 그대로', h0 === settingsHash());
    await sleep(4000);
    check('phone: !echo phone-445는 한 번만 돌았다', bashCount(txP, sinceP, 'echo phone-445') === 1, bashCount(txP, sinceP, 'echo phone-445'));
    // 휴대폰 스티어링 길(steer: true, 휴대폰·명령 바가 부르는 것과 같은 session.send): 일하는 동안 보낸 "!"는 대기 줄에 "턴 끝에 넣음"으로 보인다
    await until(() => { const s = byName('hk'); return s && s.state === 'ready' ? s : null; }, 60000, 1000);
    call('session.send', { target: ['hk'], text: '!sleep 10 && echo busy-phone' });
    await until(() => { const s = byName('hk'); return s && s.state === 'working' ? s : null; }, 10000, 300);
    await sleep(1500);
    const rs = call('session.send', { target: ['hk'], text: '!echo steer-phone', steer: true });
    await sleep(2500);
    await pg.screenshot({ path: path.join(OUT, 'phone-03-steer-wait.png') }).catch(() => {});
    const qrow = call('delivery.list', { session: 'hk', limit: 10 }).find((x) => x.deliveryId === rs.deliveries[0].deliveryId);
    const sbp = call('session.events', { session: 'hk', limit: 80 }).filter((e) => JSON.stringify(e).includes(rs.deliveries[0].deliveryId) && /"why":"shell_command"/.test(JSON.stringify(e)));
    check('phone steer: queued/working, steer_blocked shell_command', qrow && qrow.status === 'queued' && qrow.reason === 'working' && sbp.length === 1, { qrow, sb: sbp.length });
    const shown = await pg.evaluate(() => document.body.innerText).catch(() => '');
    log('phone text', shown.slice(-600).replace(/\n/g, ' | '));
    check('phone steer: 휴대폰 화면에 "셸 명령(!)이라 턴 끝에 넣음"이 보인다', /셸 명령\(!\)이라 턴 끝에 넣음|shell command \(!\), goes in at turn end/i.test(shown), null);
    const fin = await until(() => { const x = call('delivery.list', { session: 'hk', limit: 10 }).find((y) => y.deliveryId === rs.deliveries[0].deliveryId); return x && x.status === 'confirmed' ? x : null; }, 60000, 500);
    check('phone steer: 턴 끝에 shell로 확인', fin && fin.reason === 'shell', fin);
    await sleep(3000);
    await pg.screenshot({ path: path.join(OUT, 'phone-04-after-steer.png') }).catch(() => {});
    check('phone steer: !echo steer-phone은 한 번만 돌았다', bashCount(txP, sinceP, 'echo steer-phone') === 1, bashCount(txP, sinceP, 'echo steer-phone'));
    fs.writeFileSync(path.join(OUT, 'phone.json'), JSON.stringify({ deliveries: ds, done: !!done, note }, null, 1));
  } finally { await browser.close().catch(() => {}); try { sim.close && sim.close(); } catch {} }
}

async function stop() {
  for (const n of ['hk', 'cl']) { try { atrium('kill', n, '--yes'); log('killed', n); } catch (e) { log('kill fail', n, e.message.slice(0, 100)); } }
  await sleep(1500);
  try { log(atrium('terminal', 'stop', '--yes').trim().slice(0, 200)); } catch (e) { log('terminal stop', e.message.slice(0, 200)); }
  try { log(atrium('backend', 'stop').trim().slice(0, 200)); } catch (e) { log('backend stop', e.message.slice(0, 200)); }
}

try { if (WHAT === 'call') console.log(JSON.stringify(call(process.argv[3], JSON.parse(process.argv[4] || '{}')), null, 1)); else if (WHAT === 'screen') console.log(tail(screen(process.argv[3]), +(process.argv[4] || 20))); else if (WHAT === 'setup') await setup(); else if (WHAT === 'probe') await (TAG === 'round-1' ? probe() : round2()); else if (WHAT === 'typed') await typed(); else if (WHAT === 'steer') await steer(); else if (WHAT === 'restart') await restart(); else if (WHAT === 'phone') await phone(); else if (WHAT === 'stop') await stop(); }
finally { fs.writeFileSync(path.join(OUT, WHAT + '-results.json'), JSON.stringify(results, null, 1)); }
