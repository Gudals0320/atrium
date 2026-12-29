// P417 개발용 판 실시험: 일하는 OmO에 넣은 스티어링이 지금 턴에 들어가는지(길마다: CLI --steer, 창 보내기 칸 Ctrl+Enter, 휴대폰 스티어링 단추).
//   OmO는 일하는 중 Enter가 스티어링 대기열이고, 지금 도는 도구 호출이 끝난 뒤 다음 모델 호출 전에 들어간다(OmO usage.md "Message Queue").
//   한 도구 호출이 오래 돌면(긴 명령·기다림) 그동안 판이 넣은 글은 OmO 대기열에 있다. 판은 그것을 "넣음"으로 보고, 뒤 글이 막히지 않아야 한다.
// 판: atrium-dev-p417, 48109, 창 원격 디버깅 9590, 휴대폰 흉내 프록시 48209, backend/.dev. 세션: 말을 걸지 않는 haiku 리드(ld), 리드가 띄운 omo 하위.
// 실행(워크트리 뿌리): node app/test/e2e/p417-omo.mjs <setup|long|short|window|phone|term|essay|peek|stop> [round]   결과는 experiments/p417/(저장소 밖)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { labDir, labSlug } from './lib/lab.mjs';

const WHAT = process.argv[2] || 'setup';
const TAG = process.argv[3] || 'round-1';
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev');
const OUT = path.join(REPO, 'experiments', 'p417', TAG);
const CONVOS = labDir('mtask-p417-projects');
const A = labDir('mtask-p417-a');
const BOARD = 'atrium-dev-p417', PORT = '48109', SIM = 48209, CDP = 9590;
const MODEL = process.env.P417_MODEL || 'anthropic-subscription/claude-haiku-5-5';
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_|MT_HERDR|CLAUDECODE$|CLAUDE_CODE_|CLAUDE_EFFORT|CLAUDE_PID$|CLAUDE_AGENT_SDK|ELECTRON_RUN_AS_NODE$)/.test(k)) delete process.env[k];
process.env.MT_E2E_OUT = path.relative(path.join(REPO, 'experiments'), OUT);
const L = await import('./p59-lib.mjs');
const { NAME, LOGIN, LAPTOP_A } = L;
const ENV = {
  ATRIUM_TERMINAL_SESSION: BOARD, ATRIUM_HERDR_SESSION: BOARD, ATRIUM_PORT: PORT,
  ATRIUM_DATA_DIR: path.join(DEV, 'data'), ATRIUM_APP_USERDATA: path.join(DEV, 'app'),
  ATRIUM_CLAUDE_PROJECTS: CONVOS, ATRIUM_CLAUDE_DESKTOP: 'none', ATRIUM_TEST_PREFIX: 'p417-none-', ATRIUM_USAGE_PROBE: 'off',
  ATRIUM_TAILSCALE: path.join(REPO, 'app', 'test', 'e2e', 'p49-fake-tailscale.mjs'), P49_FAKE_TS_PORT: PORT,
  ATRIUM_WEB_HOSTS: NAME + ':' + SIM + ',localhost:' + SIM,
};
Object.assign(process.env, ENV);
fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(CONVOS, { recursive: true });
const { logger, sleep, launch, closeApp } = await import('./harness.mjs');
const { assertTestBoard } = await import('./p9-guard.mjs');
assertTestBoard(ENV, { root: DEV });
const { boardAgent } = await import('./lib/board-agent.mjs');

const pwDir = path.join(process.env.LOCALAPPDATA || '', 'ms-playwright');
const chromeExe = (() => { try { return fs.readdirSync(pwDir).filter((x) => /^chromium-\d+$/.test(x)).sort().reverse().map((x) => path.join(pwDir, x, 'chrome-win64', 'chrome.exe')).find((f) => fs.existsSync(f)); } catch { return null; } })();
const log = logger('p417-' + WHAT + '-' + TAG);
const atrium = (...a) => execFileSync(process.execPath, [path.join(REPO, 'backend', 'bin', 'atrium.mjs'), '--dev', ...a], { encoding: 'utf8', env: process.env, timeout: 180000 });
const call = (m, p = {}) => JSON.parse(atrium('--json', 'call', m, JSON.stringify(p)));
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); log((ok ? 'PASS ' : 'FAIL ') + name + (detail !== '' ? ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 1800) : '')); };
const SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const list = () => call('session.list');
const byName = (n) => list().find((x) => x.name === n);
async function until(fn, ms, gap = 1500) { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) return null; await sleep(gap); } }
const events = (n, kinds, limit = 400) => call('session.events', { session: n, limit }).filter((e) => !kinds || kinds.includes(e.kind));
const ag = () => boardAgent({ env: ENV });
const strip = (t) => String(t || '').replace(/\x1b\[[0-9;?]*[ -\/]*[@-~]/g, '').replace(/\x1b\][^\x07]*(\x07|\x1b\\)/g, '');
const snap = (name, tag) => { try { const t = strip(call('terminal.snapshot', { session: name }).text); fs.writeFileSync(path.join(OUT, 'screen-' + name + '-' + tag + '.txt'), t); log('screen ' + tag + ' ' + t.length); return t; } catch (e) { log('snap ' + e.message.slice(0, 160)); return ''; } };
// omo 세션 기록(시험 폴더의 것만): user 메시지와 생명 주기
const OMO_DIR = path.join(os.homedir(), '.omo', 'agent', 'sessions', '--' + labSlug('mtask-p417-a') + '--');
function recordOf(sid) {
  let f = null; try { f = fs.readdirSync(OMO_DIR).find((x) => x.includes(sid) && x.endsWith('.jsonl')); } catch { f = null; }
  if (!f) return null;
  const out = { users: [], lifecycle: [] };
  for (const l of fs.readFileSync(path.join(OMO_DIR, f), 'utf8').split('\n')) {
    let o; try { o = JSON.parse(l); } catch { continue; }
    if (o.type === 'message' && o.message && o.message.role === 'user') { const c = o.message.content; out.users.push({ at: Date.parse(o.timestamp), text: (Array.isArray(c) ? c.map((x) => x.text || '').join('') : String(c || '')).slice(0, 80) }); }
    if (o.type === 'custom' && o.customType === 'session-lifecycle' && o.data) out.lifecycle.push({ at: Date.parse(o.timestamp), state: o.data.state, rev: o.data.humanInputRevision });
  }
  return out;
}
// 그 세션 omo 하위 띄우기(없으면) 또는 새 일
async function work(name, prompt) {
  const a = ag();
  if (!byName(name)) { const r = await a.child('ld', name, '--kind', 'omo', '--model', MODEL, '--effort', 'low', '--prompt', prompt); log('child', r.code, (r.stdout || r.stderr).slice(0, 400)); }
  else { const r = await a.prompt('ld', name, prompt); log('prompt', r.code, (r.stdout || r.stderr).slice(0, 300)); }
  const w = await until(() => { const s = byName(name); return s && s.state === 'working' ? s : null; }, 180000, 1000);
  check(name + ' 일하는 중(working)', !!w, byName(name) && { state: byName(name).state });
  return w;
}
const delivs = (name, since) => call('delivery.list', { session: name, limit: 20 }).filter((x) => x.createdAt >= since - 3000);
// 전달 상태를 시간 줄로 남긴다(바뀔 때만)
async function watch(name, since, words, ms) {
  const line = []; let last = '';
  const t0 = Date.now();
  for (;;) {
    const ds = delivs(name, since).filter((d) => words.some((w) => (d.text || '').includes(w)));
    const s = byName(name) || {};
    const key = s.state + ' ' + ds.map((d) => (d.text.match(/[A-Z]{5,}/) || ['?'])[0] + ':' + d.status + '/' + (d.reason || '') + (d.steerWhy ? '!' + d.steerWhy : '')).join(' ');
    if (key !== last) { line.push({ t: Math.round((Date.now() - since) / 1000), key }); log('  +' + Math.round((Date.now() - since) / 1000) + 's ' + key); last = key; }
    const done = ds.length >= words.length && ds.every((d) => ['confirmed', 'unconfirmed', 'failed', 'cancelled'].includes(d.status)) && s.state !== 'working';
    if (done || Date.now() - t0 > ms) return line;
    await sleep(1500);
  }
}

async function setup() {
  log(atrium('backend', 'start').trim().slice(0, 300));
  await sleep(1500);
  fs.mkdirSync(A, { recursive: true }); fs.writeFileSync(path.join(A, 'README.md'), '# mtask-p417-a\n');
  call('workspace.open', { path: A, select: true });
  call('settings.set', { key: 'language', value: 'ko' });
  const ld = await ag().lead('ld', { cwd: A });
  check('리드 haiku ready', ld && ld.state === 'ready');
}

// 한 도구 호출이 오래 돈다(그동안 OmO 스티어링 대기열에 머문다). 글에 위험 낱말 없음
const LONG = (sec) => 'Run exactly one shell command as a single tool call:  node -e "setTimeout(()=>{},' + sec * 1000 + ')"  and wait for it to finish. Then reply with exactly one line that starts with DONE and also contains every extra word you were asked to include. Use no other tools.';
// 도구 호출 사이마다 시간이 걸리는 일(P383과 같은 꼴)
const SHORT = 'Do this slowly, one step at a time. Run the shell command  node -e "setTimeout(()=>{},8000)"  exactly five times, each as its own separate tool call, waiting for each to finish before starting the next (never in parallel). After all five, reply with exactly one line that starts with DONE and also contains every extra word you were asked to include. Use no other tools.';
const W1 = 'PINEAPPLE', W2 = 'MANGO';
const steerText = (w) => 'Extra instruction: in your final one-line reply also include the word ' + w + '.';

// CLI(atrium prompt --steer) 두 번: 긴 도구 호출 하나(long) 또는 짧은 도구 호출 여럿(short)
async function cli(kind) {
  const name = process.env.P417_NAME || (kind === 'long' ? 'o1' : 'o2');
  const sec = Number(process.env.P417_SEC || 70);
  await work(name, kind === 'long' ? LONG(sec) : SHORT);
  await sleep(kind === 'long' ? 12000 : 6000);
  const sid = byName(name).sessionId;
  snap(name, kind + '-before');
  const since = Date.now();
  const r1 = await ag().prompt('ld', name, steerText(W1), '--steer'); log('steer1', r1.code, (r1.stdout || r1.stderr).trim().slice(0, 300));
  await sleep(3000); snap(name, kind + '-after1');
  await sleep(5000);
  const r2 = await ag().prompt('ld', name, steerText(W2), '--steer'); log('steer2', r2.code, (r2.stdout || r2.stderr).trim().slice(0, 300));
  await sleep(3000); snap(name, kind + '-after2');
  const line = await watch(name, since, [W1, W2], (sec + 240) * 1000);
  const ds = delivs(name, since).filter((d) => [W1, W2].some((w) => (d.text || '').includes(w)));
  const rec = recordOf(sid);
  const rd = await ag().json('ld', 'read', name).catch(() => ({}));
  const ans = (byName(name) || {}).lastAnswer || rd.lastAnswer || '';
  const inRec = (w) => rec && rec.users.find((u) => u.text.includes(w) && u.at >= since - 2000);
  for (const [i, w] of [W1, W2].entries()) {
    const d = ds.find((x) => x.text.includes(w));
    check('스티어링 ' + (i + 1) + '(' + w + ') 전달 끝 상태', d && d.status === 'confirmed', d && { status: d.status, reason: d.reason, steerWhy: d.steerWhy, sentAfter: d.sentAt ? Math.round((d.sentAt - d.createdAt) / 1000) : null, confirmedAfter: d.confirmedAt ? Math.round((d.confirmedAt - d.createdAt) / 1000) : null });
    const u = inRec(w);
    check('스티어링 ' + (i + 1) + ' 기록 user 메시지(턴 안에 들어감)', !!u, u ? { afterSend: Math.round((u.at - since) / 1000) } : null);
  }
  check('마지막 답에 두 낱말', ans.includes(W1) && ans.includes(W2), String(ans).slice(0, 200));
  fs.writeFileSync(path.join(OUT, kind + '-trace.json'), JSON.stringify({ since, line, deliveries: ds, record: rec, answer: ans, events: events(name, ['terminal_status', 'delivery', 'delivery_steer_blocked', 'delivery_now', 'delivery_recover', 'delivery_screen_check']).slice(-80) }, null, 1));
}

// 창 보내기 칸: Ctrl+Enter(이번 한 번 스티어링)와 스티어링 단추를 켠 Enter
async function windowPath() {
  const name = process.env.P417_NAME || 'o3';
  await work(name, SHORT);
  await sleep(5000);
  const { app, page } = await launch({ log, env: ENV, args: ['--remote-debugging-port=' + CDP] });
  const since = Date.now();
  try {
    await page.setViewportSize({ width: 1440, height: 900 }).catch(() => {});
    await sleep(2500);
    const shot = async (n) => { await sleep(500); await page.screenshot({ path: path.join(OUT, n + '.png') }); log('그림 ' + n + '.png'); };
    await page.click('[data-role=command]');
    await page.fill('[data-role=command]', '@' + name + ' ' + steerText(W1));
    await sleep(600);
    const head1 = await page.$eval('[data-role=cmd-head]', (e) => e.innerText).catch(() => null);
    const steerBtn = await page.$eval('[data-action=cmd-steer]', (e) => ({ off: e.dataset.off || null, pressed: e.getAttribute('aria-pressed'), title: e.title })).catch(() => null);
    log('cmd head', JSON.stringify(head1), JSON.stringify(steerBtn));
    check('창 스티어링 단추가 꺼져 있지 않다(omo 받음)', steerBtn && !steerBtn.off, steerBtn);
    await shot('w1-typed');
    check('보낼 때 ' + name + ' working', (byName(name) || {}).state === 'working', (byName(name) || {}).state);
    await page.keyboard.press('Control+Enter');
    await sleep(2500); await shot('w2-ctrl-enter-sent');
    await sleep(6000);
    await page.click('[data-role=command]');
    await page.fill('[data-role=command]', '@' + name + ' ' + steerText(W2));
    await page.click('[data-action=cmd-steer]'); await sleep(400);
    const on = await page.$eval('[data-action=cmd-steer]', (e) => e.getAttribute('aria-pressed')).catch(() => null);
    log('steer button pressed', on);
    await page.click('[data-role=command]');
    await page.keyboard.press('Enter');
    await sleep(2500); await shot('w3-button-sent');
    const line = await watch(name, since, [W1, W2], 300000);
    await shot('w4-after');
    report(name, since, line, 'window');
  } finally { await closeApp(app); }
}

// 휴대폰 흉내: 세션 화면의 스티어링 단추를 켜고 보내기
async function pair(pg) {
  await pg.goto('http://localhost:' + SIM + '/');
  await pg.waitForSelector('[data-role=pair]', { timeout: 30000 });
  await pg.fill('[data-field=pair-code]', call('device.code').code);
  await pg.click('[data-action=pair-submit]');
  await pg.waitForFunction(() => window.__mt && window.__mt.api && window.__mt.api.conn.phase === 'open', null, { timeout: 60000 });
  await sleep(1500);
}
const toUrl = (p) => 'file:///' + p.replace(/\\/g, '/');
async function withSim(fn) {
  const { startTsSim } = await import(toUrl(path.join(REPO, 'backend', 'tools', 'ts-sim-proxy.mjs')));
  const sim = startTsSim({ listen: SIM, target: Number(PORT), name: NAME, login: LOGIN, keepOrigin: true }); sim.cfg.ip = LAPTOP_A;
  await sim.ready;
  try { return await fn(); } finally { sim.close && sim.close(); }
}
async function phonePath() {
  const name = process.env.P417_NAME || 'o4';
  await work(name, SHORT);
  await sleep(5000);
  const pw = await import('playwright');
  const since = Date.now();
  await withSim(async () => {
    const browser = await pw.chromium.launch({ headless: true, ...(chromeExe ? { executablePath: chromeExe } : {}) });
    try {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, userAgent: SAFARI, locale: 'ko-KR', reducedMotion: 'reduce' });
      const p0 = await ctx.newPage(); await pair(p0); await p0.close();
      const pg = await ctx.newPage();
      const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
      await pg.addInitScript(() => { try { if (!sessionStorage.getItem('p417-init')) { sessionStorage.setItem('p417-init', '1'); localStorage.setItem('mt.mobileView', 'term'); localStorage.setItem('mt.mobileKeysOpen', '0'); localStorage.setItem('mt.mobileTab', 'home'); } } catch {} });
      await pg.goto('http://localhost:' + SIM + '/');
      await pg.waitForSelector('[data-role=mp-ready]', { state: 'attached', timeout: 60000 });
      await sleep(1500);
      const id = byName(name).sessionId;
      await pg.evaluate((sid) => window.__mtMobile.open(sid), id);
      await pg.waitForSelector('[data-role=mp-session][data-session="' + id + '"]', { timeout: 20000 });
      await sleep(1500);
      const shot = async (n) => { await sleep(600); await pg.screenshot({ path: path.join(OUT, n + '.png') }); log('그림 ' + n + '.png'); };
      const b0 = await pg.$eval('[data-action=mp-steer]', (e) => ({ off: e.dataset.off || null, pressed: e.getAttribute('aria-pressed') }));
      await pg.tap('[data-action=mp-steer]'); await sleep(500);
      const b1 = await pg.$eval('[data-action=mp-steer]', (e) => e.getAttribute('aria-pressed'));
      check('휴대폰 OmO 스티어링 단추: 꺼져 있지 않고 누르면 켜짐', !b0.off && b1 === 'true', { b0, b1 });
      const ta = '[data-role=mp-input] textarea';
      await pg.fill(ta, steerText(W1));
      await shot('p1-phone-steer-on');
      check('보낼 때 ' + name + ' working', (byName(name) || {}).state === 'working', (byName(name) || {}).state);
      await pg.tap('[data-action=mp-send]'); await sleep(2500);
      await shot('p2-phone-steer-sent');
      await sleep(6000);
      await pg.fill(ta, steerText(W2));
      const b2 = await pg.$eval('[data-action=mp-steer]', (e) => e.getAttribute('aria-pressed'));
      if (b2 !== 'true') { await pg.tap('[data-action=mp-steer]'); await sleep(400); }
      await pg.tap('[data-action=mp-send]'); await sleep(2500);
      await shot('p3-phone-steer2-sent');
      check('휴대폰 페이지 오류 없음', errs.length === 0, errs.slice(0, 3));
      await ctx.close();
    } finally { await browser.close(); }
  });
  const line = await watch(name, since, [W1, W2], 300000);
  report(name, since, line, 'phone');
}

function report(name, since, line, kind) {
  const sid = byName(name).sessionId;
  const ds = delivs(name, since).filter((d) => [W1, W2].some((w) => (d.text || '').includes(w)));
  const rec = recordOf(sid);
  const ans = (byName(name) || {}).lastAnswer || '';
  const inRec = (w) => rec && rec.users.find((u) => u.text.includes(w) && u.at >= since - 2000);
  for (const [i, w] of [W1, W2].entries()) {
    const d = ds.find((x) => x.text.includes(w));
    check(kind + ' 스티어링 ' + (i + 1) + '(' + w + ') 전달 끝 상태 confirmed', d && d.status === 'confirmed', d && { status: d.status, reason: d.reason, origin: d.origin, steerWhy: d.steerWhy, sentAfter: d.sentAt ? Math.round((d.sentAt - d.createdAt) / 1000) : null, confirmedAfter: d.confirmedAt ? Math.round((d.confirmedAt - d.createdAt) / 1000) : null });
    const u = inRec(w);
    const idle = line.find((x) => /^(ready|idle|done)/.test(x.key));
    check(kind + ' 스티어링 ' + (i + 1) + ' 턴이 끝나기 전에 기록 user 메시지', !!u && (!idle || (u.at - since) / 1000 <= idle.t + 1), u ? { afterSend: Math.round((u.at - since) / 1000), turnEnd: idle && idle.t } : null);
  }
  check(kind + ' 마지막 답에 두 낱말', ans.includes(W1) && ans.includes(W2), String(ans).slice(0, 200));
  fs.writeFileSync(path.join(OUT, kind + '-trace.json'), JSON.stringify({ since, line, deliveries: ds, record: rec, answer: ans, events: events(name, ['terminal_status', 'delivery', 'delivery_steer_blocked', 'delivery_now', 'delivery_recover', 'delivery_screen_check']).slice(-80) }, null, 1));
}

// 창 카드의 터미널(xterm)에 사람이 직접 치기: 글 + Enter(OmO 화면의 스티어링 대기열)
async function termPath() {
  const name = process.env.P417_NAME || 'o1';
  await work(name, SHORT);
  await sleep(5000);
  const { app, page } = await launch({ log, env: ENV, args: ['--remote-debugging-port=' + CDP] });
  const since = Date.now();
  try {
    await page.setViewportSize({ width: 1440, height: 900 }).catch(() => {});
    await sleep(2500);
    const sid = byName(name).sessionId;
    const shot = async (n) => { await sleep(500); await page.screenshot({ path: path.join(OUT, n + '.png') }); log('그림 ' + n + '.png'); };
    const focus = () => page.evaluate((id) => { const ta = document.querySelector('.react-flow__node[data-id="' + id + '"] .xterm-helper-textarea'); if (!ta) return false; ta.focus(); return document.activeElement === ta; }, sid);
    check('카드 터미널에 초점', await focus());
    await page.keyboard.type(steerText(W1), { delay: 15 });
    await sleep(500); await shot('t1-typed');
    await page.keyboard.press('Enter');
    await sleep(2500); await shot('t2-entered');
    await sleep(6000);
    await focus();
    await page.keyboard.type(steerText(W2), { delay: 15 });
    await page.keyboard.press('Enter');
    await sleep(2500); await shot('t3-entered2');
    let line = []; let last = '';
    for (const t0 = Date.now(); Date.now() - t0 < 300000;) { const s = byName(name) || {}; if (s.state !== last) { line.push({ t: Math.round((Date.now() - since) / 1000), key: s.state }); log('  +' + line[line.length - 1].t + 's ' + s.state); last = s.state; } if (s.state !== 'working' && Date.now() - since > 20000) break; await sleep(1500); }
    const rec = recordOf(sid);
    const ans = (byName(name) || {}).lastAnswer || '';
    const idle = line.find((x) => /^(ready|idle|done)/.test(x.key));
    for (const [i, w] of [W1, W2].entries()) {
      const u = rec && rec.users.find((x) => x.text.includes(w) && x.at >= since - 2000);
      check('term 직접 입력 ' + (i + 1) + ' 턴이 끝나기 전에 기록 user 메시지', !!u && (!idle || (u.at - since) / 1000 <= idle.t + 1), u ? { afterSend: Math.round((u.at - since) / 1000), turnEnd: idle && idle.t } : null);
    }
    check('term 마지막 답에 두 낱말', ans.includes(W1) && ans.includes(W2), String(ans).slice(0, 200));
    fs.writeFileSync(path.join(OUT, 'term-trace.json'), JSON.stringify({ since, line, record: rec, answer: ans }, null, 1));
  } finally { await closeApp(app); }
}

// 도구 없이 긴 답을 쓰는 중(도구 호출이 없는 마지막 모델 호출)에 넣은 스티어링이 들어가는가, 턴이 끝난 뒤 OmO 대기열에 남는가
const ESSAY = 'Without using any tools at all, write a calm 900-word story about a lighthouse keeper, in plain prose. Do not ask questions. At the very end add one line that starts with DONE and contains every extra word you were asked to include.';
async function essay() {
  const name = process.env.P417_NAME || 'o1';
  await work(name, ESSAY);
  await sleep(Number(process.env.P417_DELAY || 4000));
  const sid = byName(name).sessionId;
  const since = Date.now();
  const r1 = await ag().prompt('ld', name, steerText(W1), '--steer'); log('steer1', r1.code, (r1.stdout || r1.stderr).trim().slice(0, 200));
  await sleep(2500); snap(name, 'essay-after1');
  const line = await watch(name, since, [W1], 240000);
  await sleep(4000);
  snap(name, 'essay-end');
  const rec = recordOf(sid);
  const ds = delivs(name, since).filter((d) => (d.text || '').includes(W1));
  const u = rec && rec.users.find((x) => x.text.includes(W1) && x.at >= since - 2000);
  const idle = line.find((x) => /^(ready|idle|done)/.test(x.key));
  check('essay 스티어링 전달 confirmed', ds[0] && ds[0].status === 'confirmed', ds[0] && { status: ds[0].status, reason: ds[0].reason, steerWhy: ds[0].steerWhy, confirmedAfter: ds[0].confirmedAt ? Math.round((ds[0].confirmedAt - ds[0].createdAt) / 1000) : null });
  check('essay 스티어링이 기록 user 메시지로 들어감', !!u, u ? { afterSend: Math.round((u.at - since) / 1000), turnEnd: idle && idle.t } : null);
  const ans = (byName(name) || {}).lastAnswer || '';
  check('essay 마지막 답에 낱말', ans.includes(W1), String(ans).slice(-200));
  fs.writeFileSync(path.join(OUT, 'essay-trace.json'), JSON.stringify({ since, line, deliveries: ds, record: rec, answer: ans, events: events(name, ['terminal_status', 'delivery', 'delivery_steer_blocked', 'delivery_recover', 'delivery_screen_check']).slice(-60) }, null, 1));
}

// 스티어링 없이 긴 도구 호출 하나: OmO가 스스로 떼어 내는지(detach) 보려고
async function nosteer() {
  const name = process.env.P417_NAME || 'o1';
  const since = Date.now();
  await work(name, LONG(Number(process.env.P417_SEC || 40)));
  const fin = await until(() => { const s = byName(name); return s && s.state !== 'working' && s.state !== 'starting' ? s : null; }, 240000, 1500);
  const sid = byName(name).sessionId;
  let f = null; try { f = fs.readdirSync(OMO_DIR).find((x) => x.includes(sid) && x.endsWith('.jsonl')); } catch {}
  const rows = [];
  for (const l of fs.readFileSync(path.join(OMO_DIR, f), 'utf8').split('\n')) { let o; try { o = JSON.parse(l); } catch { continue; } const at = Date.parse(o.timestamp); if (!(at >= since)) continue; const m = o.message || {}; if (o.type === 'message') { const c = m.content; rows.push(Math.round((at - since) / 1000) + 's ' + m.role + ' ' + (Array.isArray(c) ? c.map((x) => x.type + ':' + String(x.text || x.name || '').slice(0, 90)).join(',') : String(c || '').slice(0, 90))); } }
  log(rows.join('\n'));
  check('끝남', !!fin, fin && fin.state);
}

// Alt+Up 실험: 도구 없이 긴 답을 쓰는 동안 스티어링이 OmO 대기열에 있을 때 Alt+Up이 그 글을 입력 칸으로 되돌리는가(판이 갇힌 스티어링을 꺼내는 길)
const ESSAY2 = 'Without using any tools at all, write a calm 1500-word story about a lighthouse keeper, in plain prose. Do not ask questions. At the very end add one line that starts with DONE and contains every extra word you were asked to include.';
const BASHLONG = 'Use the bash tool (not eval, not in the background) to run exactly this one foreground command with timeout 120:  node -e "setTimeout(()=>{},60000)"  and wait for it to finish. Then reply with exactly one line that starts with DONE and contains every extra word you were asked to include. Use no other tools.';
async function pull() {
  const name = process.env.P417_NAME || 'o1';
  const { app, page } = await launch({ log, env: ENV, args: ['--remote-debugging-port=' + CDP] });
  try {
    await page.setViewportSize({ width: 1440, height: 900 }).catch(() => {});
    await sleep(2000);
    const sid = byName(name).sessionId;
    const focus = () => page.evaluate((id) => { const ta = document.querySelector('.react-flow__node[data-id="' + id + '"] .xterm-helper-textarea'); if (!ta) return false; ta.focus(); return document.activeElement === ta; }, sid);
    await work(name, process.env.P417_PULL === 'bash' ? BASHLONG : ESSAY2);
    await sleep(Number(process.env.P417_DELAY || 3000));
    const since = Date.now();
    const W3 = 'BANANA';
    const r1 = await ag().prompt('ld', name, steerText(W3), '--steer'); log('steer', r1.code, (r1.stdout || r1.stderr).trim().slice(0, 160));
    await sleep(800);
    const t1 = snap(name, 'pull-1-queued');
    log('queued screen has text: ' + t1.includes(W3));
    check('카드 터미널 초점', await focus());
    await page.keyboard.press('Alt+ArrowUp');
    await sleep(1200);
    const t2 = snap(name, 'pull-2-after-altup');
    const { omoInputBox } = await import(toUrl(path.join(REPO, 'backend', 'src', 'screen.mjs')));
    const b2 = omoInputBox(t2);
    log('box after alt+up', JSON.stringify(b2.text).slice(0, 200));
    check('Alt+Up 뒤 입력 칸에 스티어링 글', (b2.text || '').includes(W3), b2.text);
    const fin = await until(() => { const s = byName(name); return s && s.state !== 'working' ? s : null; }, 240000, 1500);
    await sleep(2000);
    const t3 = snap(name, 'pull-3-idle');
    const b3 = omoInputBox(t3);
    check('턴이 끝난 뒤에도 입력 칸에 그 글(제출되지 않음)', (b3.text || '').includes(W3), { state: fin && fin.state, box: b3.text });
    const recBefore = recordOf(sid);
    check('기록에 아직 user 메시지 없음', !(recBefore && recBefore.users.some((u) => u.text.includes(W3) && u.at >= since - 2000)));
    await focus(); await page.keyboard.press('Enter');
    const u = await until(() => { const rec = recordOf(sid); return rec && rec.users.find((x) => x.text.includes(W3) && x.at >= since - 2000); }, 60000, 1000);
    check('Enter로 제출되어 기록 user 메시지', !!u);
    await until(() => { const s = byName(name); return s && s.state !== 'working' ? s : null; }, 240000, 1500);
  } finally { await closeApp(app); }
}

async function peek() {
  const name = process.env.P417_NAME || 'o1';
  snap(name, 'peek-' + Date.now());
}

async function stop() {
  for (const n of ['o1', 'o2', 'o3', 'o4', 'o5', 'ld']) { try { log(atrium('kill', n, '--yes').trim().slice(0, 200)); } catch (e) { log('kill ' + n + ' ' + e.message.slice(0, 160)); } }
  await sleep(3000);
  try { log(atrium('terminal', 'stop', '--yes').trim().slice(0, 200)); } catch (e) { log('terminal stop ' + e.message.slice(0, 160)); }
  try { log(atrium('backend', 'stop').trim().slice(0, 200)); } catch (e) { log('backend stop ' + e.message.slice(0, 160)); }
  const hc = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'herdr-core', BOARD);
  for (const d of [hc, OMO_DIR, A, CONVOS]) { try { fs.rmSync(d, { recursive: true, force: true }); log('지움 ' + d); } catch (e) { log('못 지움 ' + d + ' ' + e.message); } }
}

if (WHAT === 'setup') await setup();
else if (WHAT === 'long' || WHAT === 'short') await cli(WHAT);
else if (WHAT === 'window') await windowPath();
else if (WHAT === 'phone') await phonePath();
else if (WHAT === 'term') await termPath();
else if (WHAT === 'essay') await essay();
else if (WHAT === 'nosteer') await nosteer();
else if (WHAT === 'pull') await pull();
else if (WHAT === 'peek') await peek();
else if (WHAT === 'restart') { try { log(atrium('backend', 'stop').trim().slice(0, 200)); } catch (e) { log('stop ' + e.message.slice(0, 200)); } await sleep(2000); log(atrium('backend', 'start').trim().slice(0, 200)); await sleep(3000); const o = await until(() => (byName('o1') || {}).state === 'ready', 180000, 3000); check('o1 ready after restart', !!o, (byName('o1') || {}).state); }
else if (WHAT === 'stop') await stop();
const bad = results.filter((r) => !r.ok);
fs.writeFileSync(path.join(OUT, WHAT + '-results.json'), JSON.stringify(results, null, 1));
log('결과 ' + (results.length - bad.length) + '/' + results.length);
process.exit(bad.length ? 1 : 0);
