// P442 개발용 판 실측·실시험: Claude Code 세션에 슬래시 명령(로컬 명령·고르기 창·/compact·스킬)을 판 대기열(휴대폰·명령 바와 같은 session.send)로 보내고
//   전달 상태·hook·세션 기록 줄·화면을 시각과 함께 남긴다. 슬래시 명령 바로 뒤에 보낸 보통 글이 얼마나 대기열에 묶이는지도 잰다.
// 판: atrium-dev-p442, 48134, backend/.dev. 세션: hk(haiku), op(claude-opus-5-5: /autocompact·/effort는 사용자 설정 파일의 모델별 값에 쓰므로 이미 같은 값인 모델로 잰다).
// 실행(워크트리 뿌리): node app/test/e2e/p442-slash.mjs <setup|restart|probe|phone|stop> [round] [명령…]   결과는 experiments/p442/(저장소 밖)
// round-2(고친 뒤): probe는 명령마다 확인 까닭·걸린 시간·뒤 글이 들어간 시각을 PASS/FAIL로 적고, 창(/model·/cost)은 몇 초 뒤 Esc로 닫아 뒤 글이 풀리는지 본다.
// phone: p90처럼 흉내 원격(ts-sim, 48135)과 iPhone 흉내 Chromium으로 짝짓고 휴대폰 입력 줄에서 /autocompact 400k와 뒤 글을 보낸다.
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
const OUT = path.join(REPO, 'experiments', 'p442', ['call', 'screen'].includes(WHAT) ? 'misc' : TAG);
const CONVOS = labDir('mtask-p442-projects');
const A = labDir('mtask-p442-a');
const BOARD = 'atrium-dev-p442', PORT = '48134';
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_|MT_HERDR|CLAUDECODE$|CLAUDE_CODE_|CLAUDE_EFFORT|CLAUDE_PID$|CLAUDE_AGENT_SDK|ELECTRON_RUN_AS_NODE$)/.test(k)) delete process.env[k];
const ENV = {
  ATRIUM_TERMINAL_SESSION: BOARD, ATRIUM_HERDR_SESSION: BOARD, ATRIUM_PORT: PORT,
  ATRIUM_DATA_DIR: path.join(DEV, 'data'), ATRIUM_APP_USERDATA: path.join(DEV, 'app'),
  ATRIUM_CLAUDE_PROJECTS: CONVOS, ATRIUM_CLAUDE_DESKTOP: 'none', ATRIUM_TEST_PREFIX: 'p442-none-', ATRIUM_USAGE_PROBE: 'off',
  // 휴대폰 길(흉내 tailscale, 흉내 원격 48135)
  ATRIUM_TAILSCALE: path.join(REPO, 'app', 'test', 'e2e', 'p49-fake-tailscale.mjs'), P49_FAKE_TS_PORT: PORT,
  ATRIUM_WEB_HOSTS: `pc.example.ts.net:48135,localhost:48135`,
};
const SIM = 48135;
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
  fs.mkdirSync(path.join(A, '.claude', 'skills', 'p442-echo'), { recursive: true });
  fs.writeFileSync(path.join(A, 'README.md'), '# mtask-p442-a\n');
  fs.writeFileSync(path.join(A, '.claude', 'skills', 'p442-echo', 'SKILL.md'), '---\nname: p442-echo\ndescription: Test skill. Reply with one line ECHO-OK and nothing else.\n---\n\nReply with exactly one line: ECHO-OK. Do not use any tool.\n');
  call('workspace.open', { path: A, select: true });
  const hk = await ag().lead('hk', { cwd: A, model: 'haiku' });
  check('hk haiku ready', hk && hk.state === 'ready');
  if (process.env.P442_OPUS !== '0') { const op = await ag().lead('op', { cwd: A, model: 'claude-opus-5-5' }); check('op opus ready', op && op.state === 'ready'); }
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
  fs.writeFileSync(path.join(OUT, name + '-' + cmd.replace(/[^a-z0-9]+/gi, '_') + '.json'), JSON.stringify(out, null, 1));
  log('PROBE', cmd, JSON.stringify(tl));
  if (expect) {
    const cmdMs = d1 && d1.confirmedAt && d1.sentAt ? d1.confirmedAt - d1.sentAt : null;
    const fSent = d2 && d2.sentAt ? d2.sentAt - t0 : null;
    check(`${cmd}: 명령 확인 까닭 ${expect.reason === null ? '없음(hook)' : expect.reason}`, d1 && d1.status === 'confirmed' && (d1.reason || null) === expect.reason, { status: d1 && d1.status, reason: d1 && d1.reason, cmdMs });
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
  const esc = (n) => async () => { const sc = screen(n); if (/Select model|Switch between|Enter to confirm|Esc to|esc to/i.test(tail(sc, 14))) { call('session.keys', { session: n, keys: ['esc'] }); await sleep(800); log('esc pressed', n); } };
  const plan = [
    ['hk', '/cost'],
    ['hk', '/model', { after: esc('hk') }],
    ['hk', '/p442-echo'],
    ['hk', '/compact', { windowMs: 90000 }],
    ['op', '/autocompact 400k'],
    ['op', '/effort xhigh'],
  ].filter(([n, c]) => !ONLY.length || ONLY.includes(c));
  for (const [n, c, o] of plan) { if (!byName(n)) { log('skip (no session)', n, c); continue; } await probeOne(n, c, o || {}); }
}

async function restart() {
  try { log(atrium('backend', 'stop').trim().slice(0, 200)); } catch (e) { log('backend stop', e.message.slice(0, 200)); }
  await sleep(1500);
  log(atrium('backend', 'start').trim().slice(0, 300));
  for (const n of ['hk', 'op']) { const s = await until(() => { const x = byName(n); return x && x.state === 'ready' ? x : null; }, 60000, 1500); log('after restart', n, s ? s.state : 'missing'); }
}

async function round2() {
  const plan = [
    ['op', '/autocompact 400k', { expect: { reason: 'command', cmdMs: 3000, followMs: 6000 } }],
    ['op', '/effort xhigh', { expect: { reason: 'command', cmdMs: 3000, followMs: 6000 } }],
    ['hk', '/model', { escAt: 8000, expect: { reason: 'command_dialog', cmdMs: 3000, dialogHold: true } }],
    ['hk', '/cost', { escAt: 8000, expect: { reason: 'command_dialog', cmdMs: 3000, dialogHold: true } }],
    ['hk', '/p442-echo', { expect: { reason: null } }],
    ['hk', '/compact', { windowMs: 120000, expect: { reason: 'command', cmdMs: 3000 } }],
  ].filter(([n, c]) => !ONLY.length || ONLY.includes(c));
  for (const [n, c, o] of plan) { if (!byName(n)) { log('skip (no session)', n, c); continue; } await probeOne(n, c, o || {}); await sleep(2000); }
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
    const op = await until(() => { const x = byName('op'); return x && x.state === 'ready' ? x : null; }, 120000, 1500);
    await pg.screenshot({ path: path.join(OUT, 'phone-00-list.png') }).catch(() => {});
    await pg.evaluate((x) => window.__mtMobile.open(x), op.sessionId);
    await pg.waitForSelector(`[data-role=mp-session][data-session="${op.sessionId}"]`, { timeout: 20000 });
    await pg.waitForSelector('[data-field=mp-text]', { timeout: 20000 });
    await sleep(2000);
    const sendFromPhone = async (text) => { await pg.fill('[data-field=mp-text]', text); await pg.tap('[data-action=mp-send]'); const t = Date.now(); await pg.waitForFunction(() => !document.querySelector('[data-field=mp-text]').value, null, { timeout: 10000 }).catch(() => {}); return t; };
    const h0 = settingsHash();
    const before = new Set(call('delivery.list', { session: 'op', limit: 20 }).map((d) => d.deliveryId));
    const t0 = await sendFromPhone('/autocompact 400k');
    await sleep(600);
    const FOLLOW = 'P442 phone follow: reply with exactly one line PONG and nothing else. Do not use any tool.';
    const t1 = await sendFromPhone(FOLLOW);
    await pg.screenshot({ path: path.join(OUT, 'phone-01-sent.png') }).catch(() => {});
    const done = await until(() => { const ds = call('delivery.list', { session: 'op', limit: 20 }).filter((d) => !before.has(d.deliveryId)); return ds.length >= 2 && ds.every((d) => d.sentAt) ? ds : null; }, 30000, 400);
    await sleep(3000);
    await pg.screenshot({ path: path.join(OUT, 'phone-02-after.png') }).catch(() => {});
    const ds = call('delivery.list', { session: 'op', limit: 20 }).filter((d) => !before.has(d.deliveryId)).sort((a, b) => a.createdAt - b.createdAt);
    log('PHONE deliveries', JSON.stringify(ds.map((d) => ({ s: d.status, r: d.reason, chars: d.chars, sentAt: d.sentAt && d.sentAt - t0, confirmedAt: d.confirmedAt && d.confirmedAt - t0, attempts: d.attempts }))));
    const [cmd, fol] = ds; // 만든 순서: 명령, 뒤 글
    check('phone: /autocompact 400k가 command로 확인', cmd && cmd.status === 'confirmed' && cmd.reason === 'command', cmd);
    check('phone: 확인까지 3초 안', cmd && cmd.confirmedAt - cmd.sentAt <= 3000, cmd && cmd.confirmedAt - cmd.sentAt);
    check('phone: 뒤 글이 보낸 뒤 6초 안에 들어감', fol && fol.sentAt && fol.sentAt - t1 <= 6000, fol && fol.sentAt && fol.sentAt - t1);
    const note = await pg.evaluate(() => [...document.querySelectorAll('[data-role=mp] *')].map((e) => e.childElementCount === 0 ? (e.textContent || '').trim() : '').filter((x) => /명령|command/i.test(x)).slice(0, 5)).catch(() => []);
    log('phone note', JSON.stringify(note));
    check('phone: settings.json 그대로', h0 === settingsHash());
    fs.writeFileSync(path.join(OUT, 'phone.json'), JSON.stringify({ deliveries: ds, done: !!done, note }, null, 1));
  } finally { await browser.close().catch(() => {}); try { sim.close && sim.close(); } catch {} }
}

async function stop() {
  for (const n of ['hk', 'op']) { try { atrium('kill', n, '--yes'); log('killed', n); } catch (e) { log('kill fail', n, e.message.slice(0, 100)); } }
  await sleep(1500);
  try { log(atrium('terminal', 'stop', '--yes').trim().slice(0, 200)); } catch (e) { log('terminal stop', e.message.slice(0, 200)); }
  try { log(atrium('backend', 'stop').trim().slice(0, 200)); } catch (e) { log('backend stop', e.message.slice(0, 200)); }
}

try { if (WHAT === 'call') console.log(JSON.stringify(call(process.argv[3], JSON.parse(process.argv[4] || '{}')), null, 1)); else if (WHAT === 'screen') console.log(tail(screen(process.argv[3]), +(process.argv[4] || 20))); else if (WHAT === 'setup') await setup(); else if (WHAT === 'probe') await (TAG === 'round-1' ? probe() : round2()); else if (WHAT === 'restart') await restart(); else if (WHAT === 'phone') await phone(); else if (WHAT === 'stop') await stop(); }
finally { fs.writeFileSync(path.join(OUT, WHAT + '-results.json'), JSON.stringify(results, null, 1)); }
