// P391 창 시험: 휴대폰 세션 화면에서 음성 입력 중(시작 중·듣는 중·멈추는 중)에도 마이크(멈추기)·보내기 단추가 화면 안에 있고 덮이지 않는다.
// 고치기 전: 입력 줄(.mt-mp-input)이 줄바꿈 없는 flex라 너비 100%인 미확정 글 줄(VoiceInterim)이 단추를 화면 오른쪽 밖으로 밀어냈다.
// 실제 마이크와 전사 엔진 없이 돈다: getUserMedia는 빈 소리 흐름, 판 API의 voice.start·voice.stop은 페이지 안에서 흉내 낸다
// (voice.start는 시험이 풀 때까지 기다려 "시작 중"을 보이고, 미확정 글은 voice.text 이벤트를 페이지 안에서 낸다).
// 따로 띄운 개발용 판(atrium-dev-p391, 48106)만 쓴다. 휴대폰 흉내 프록시 48206. 실제 대화는 쓰지 않는다.
// 판: haiku c1(스티어링 단추가 있는 에이전트 세션), 셸 sh0.
// 흉내: 393x852 홈 화면 앱(세로), 852x393 가로, 세로에서 화면 키보드가 열린 것(보이는 높이 500).
// 실행: node app/test/e2e/p391-phone.mjs <setup|shots|stop> [round]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { labDir } from './lib/lab.mjs';

const WHAT = process.argv[2] || 'setup';
const TAG = process.argv[3] || 'after';
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev');
const OUT = path.join(REPO, 'experiments', 'p391', TAG);
const CONVOS = labDir('mtask-p391-projects');
const F = labDir('mtask-p391-a');
const BOARD = 'atrium-dev-p391', PORT = '48106', SIM = 48206;
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_|MT_HERDR)/.test(k)) delete process.env[k];
for (const k of Object.keys(process.env)) if (/^(CLAUDECODE|CLAUDE_CODE_|CLAUDE_EFFORT|CLAUDE_PID|CLAUDE_AGENT_SDK|ELECTRON_RUN_AS_NODE)/.test(k)) delete process.env[k];
process.env.MT_E2E_OUT = path.relative(path.join(REPO, 'experiments'), OUT);
const L = await import('./p59-lib.mjs');
const { NAME, LOGIN, LAPTOP_A } = L;
const ENV = {
  ATRIUM_TERMINAL_SESSION: BOARD, ATRIUM_HERDR_SESSION: BOARD, ATRIUM_PORT: PORT,
  ATRIUM_DATA_DIR: path.join(DEV, 'data'), ATRIUM_APP_USERDATA: path.join(DEV, 'app'),
  ATRIUM_CLAUDE_PROJECTS: CONVOS, ATRIUM_CLAUDE_DESKTOP: 'none', ATRIUM_TEST_PREFIX: 'p391-none-',
  ATRIUM_TAILSCALE: path.join(REPO, 'app', 'test', 'e2e', 'p49-fake-tailscale.mjs'), P49_FAKE_TS_PORT: PORT,
  ATRIUM_WEB_HOSTS: NAME + ':' + SIM + ',localhost:' + SIM,
  ...(process.env.P391_DIST ? { ATRIUM_WEB_DIST: process.env.P391_DIST } : {}),
};
Object.assign(process.env, ENV);
fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(CONVOS, { recursive: true });
const { logger, sleep, until } = await import('./harness.mjs');
const { assertTestBoard } = await import('./p9-guard.mjs');
assertTestBoard(ENV, { root: DEV });

const pwDir = path.join(process.env.LOCALAPPDATA || '', 'ms-playwright');
const chromeExe = (() => { try { return fs.readdirSync(pwDir).filter((x) => /^chromium-\d+$/.test(x)).sort().reverse().map((x) => path.join(pwDir, x, 'chrome-win64', 'chrome.exe')).find((f) => fs.existsSync(f)); } catch { return null; } })();
const log = logger('p391-' + WHAT + '-' + TAG);
const atrium = (...a) => execFileSync(process.execPath, [path.join(REPO, 'backend', 'bin', 'atrium.mjs'), '--dev', ...a], { encoding: 'utf8', env: process.env, timeout: 120000 });
const call = (m, p = {}) => JSON.parse(atrium('--json', 'call', m, JSON.stringify(p)));
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); log((ok ? 'PASS ' : 'FAIL ') + name + (detail !== '' ? ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 1600)) : '')); };
const SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

const list = () => call('session.list');
const byName = (n) => list().find((x) => x.name === n);
async function setupBoard() {
  log(atrium('backend', 'start').trim().slice(0, 300));
  await sleep(1500);
  fs.mkdirSync(F, { recursive: true }); fs.writeFileSync(path.join(F, 'README.md'), '# mtask-p391-a\n');
  call('workspace.open', { path: F, select: true });
  call('settings.set', { key: 'language', value: 'ko' });
  const have = new Set(list().map((x) => x.name));
  if (!have.has('sh0')) { call('session.spawn', { cwd: F, kind: 'shell', name: 'sh0' }); await sleep(600); }
  if (!have.has('c1')) call('session.spawn', { cwd: F, name: 'c1', model: 'haiku' });
  await until(() => ['sh0', 'c1'].every((n) => { const x = byName(n); return x && x.state !== 'starting'; }), 120000, 2000).catch(() => log('준비 기다림 넘김'));
  const l = list();
  check('판: ' + l.map((x) => x.name + ':' + x.kind + ':' + x.state).join(' '), l.length >= 2);
}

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
// 흉내: 홈 화면 앱 세로(393x852, 문서 793, 사용자 그림과 같은 꼴), 가로(852x393), 세로 + 화면 키보드(보이는 높이 500)
const COMBOS = {
  port: { w: 393, h: 852, sh: 852, sa: true },
  land: { w: 852, h: 393, sh: 393, sa: false },
  kb: { w: 393, h: 852, sh: 852, sa: true, kb: 500 },
};
const ctxOpts = (c) => ({ viewport: { width: c.w, height: c.h }, screen: { width: c.w, height: c.sh }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: SAFARI, locale: 'ko-KR', reducedMotion: 'reduce' });
// 페이지 안 iOS 값 덮어쓰기(p379와 같은 흉내): __p391Fake = { ih, vh, vt, ch }
const FAKE = (sa) => {
  const F = window.__p391Fake = window.__p391Fake || {};
  const vp = VisualViewport.prototype;
  const dH = Object.getOwnPropertyDescriptor(vp, 'height'), dT = Object.getOwnPropertyDescriptor(vp, 'offsetTop');
  Object.defineProperty(vp, 'height', { configurable: true, get() { return F.vh != null ? F.vh : dH.get.call(this); } });
  Object.defineProperty(vp, 'offsetTop', { configurable: true, get() { return F.vt != null ? F.vt : dT.get.call(this); } });
  const dI = Object.getOwnPropertyDescriptor(window, 'innerHeight');
  Object.defineProperty(window, 'innerHeight', { configurable: true, get() { return F.ih != null ? F.ih : dI.get.call(window); } });
  const dC = Object.getOwnPropertyDescriptor(Element.prototype, 'clientHeight');
  Object.defineProperty(Element.prototype, 'clientHeight', { configurable: true, get() { return this === document.documentElement && F.ch != null ? F.ch : dC.get.call(this); } });
  if (sa) { Object.defineProperty(Navigator.prototype, 'standalone', { configurable: true, get: () => true }); F.ch = 793; }
  window.__p391Set = (o) => { Object.assign(F, o); for (const k of Object.keys(o)) if (o[k] == null) delete F[k]; window.visualViewport.dispatchEvent(new Event('resize')); window.dispatchEvent(new Event('resize')); };
  // 마이크: 빈 소리 흐름(실제 장치·권한 없이)
  const md = navigator.mediaDevices || (navigator.mediaDevices = {});
  md.getUserMedia = async () => { const ac = new (window.AudioContext || window.webkitAudioContext)(); const d = ac.createMediaStreamDestination(); return d.stream; };
};
// 판 API의 음성 호출을 흉내 낸다(전사 엔진에 닿지 않는다). voice.start는 __p391Voice.open()까지 기다린다
const FAKE_VOICE = () => {
  const api = window.__mt.api;
  if (api.__p391) return;
  const real = api.call.bind(api);
  const V = window.__p391Voice = { gate: null, id: null, stops: [] };
  api.call = (m, p, o) => {
    if (m === 'voice.start') return new Promise((res) => { V.gate = () => { V.id = 'p391-' + Date.now(); res({ id: V.id }); }; });
    if (m === 'voice.stop') { V.stops.push(p); setTimeout(() => api.emit('voice.end', { id: p.id, reason: 'done' }), 600); return Promise.resolve({ ok: true }); } // 판은 남은 글을 다 준 뒤 voice.end를 낸다(창은 그때까지 멈추는 중)
    return real(m, p, o);
  };
  api.sendBinary = () => {};
  V.open = () => { if (V.gate) { V.gate(); V.gate = null; } };
  V.say = (interim, final = '') => api.emit('voice.text', { id: V.id, final, interim });
  api.__p391 = true;
};
// 음성 단추·보내기·입력칸이 보이고 덮이지 않는가(보이는 높이: visualViewport)
const MEASURE = () => {
  const vw = window.innerWidth, vh = window.visualViewport ? Math.min(window.visualViewport.height, window.innerHeight) : window.innerHeight;
  const one = (sel) => {
    const el = document.querySelector(sel);
    if (!el) return { sel, missing: true };
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    let hit = false; try { const at = document.elementFromPoint(cx, cy); hit = !!(at && (at === el || el.contains(at))); } catch {}
    const inside = r.width > 0 && r.height > 0 && r.left >= -0.5 && r.top >= -0.5 && r.right <= vw + 0.5 && r.bottom <= vh + 0.5;
    return { sel, x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), inside, hit, disabled: !!el.disabled };
  };
  const mic = one('[data-role=mp-input] [data-action=voice]');
  const send = one('[data-role=mp-input] [data-action=mp-send]');
  const ta = one('[data-role=mp-input] textarea');
  const live = one('[data-role=mp-input] [data-role=voice-live]');
  const steer = document.querySelector('[data-role=mp-input] [data-action=mp-steer]') ? one('[data-role=mp-input] [data-action=mp-steer]') : null;
  const micEl = document.querySelector('[data-role=mp-input] [data-action=voice]');
  const dot = micEl && micEl.querySelector('.mt-voice-dot');
  const ic = micEl && micEl.querySelector('svg');
  const look = micEl ? { bg: getComputedStyle(micEl).backgroundColor, border: getComputedStyle(micEl).borderStyle, dot: dot ? { w: dot.getBoundingClientRect().width, pos: getComputedStyle(dot).position } : null, iconFill: ic ? getComputedStyle(ic).fill : null, iconStroke: ic ? getComputedStyle(ic).stroke : null } : null;
  return { vw, look, vh: Math.round(vh), mic, send, ta, live, steer, state: micEl && micEl.dataset.state, pill: !!document.querySelector('[data-role=voice-pill]'), liveText: (document.querySelector('[data-role=voice-live]') || {}).textContent || null };
};
// Phone.jsx(옛 휴대폰 판) 입력 줄의 CSS를 같은 페이지에서 그대로 만들어 잰다(phone.css가 이 페이지에 함께 있다)
const PROBE_OLD = () => {
  const host = document.createElement('div'); host.id = 'p391-probe'; host.style.cssText = 'position:fixed;left:0;top:0;width:393px;visibility:hidden';
  host.innerHTML = '<form class="mt-ph-input"><div class="mt-voice-live">듣는 중…</div><button type="button" class="mt-voice-btn mt-ph-voice" data-k="mic"></button><textarea rows="1" data-k="ta"></textarea><button type="button" class="mt-ph-steer" data-k="steer"></button><button type="submit" class="mt-ph-send" data-k="send"></button></form>';
  document.body.appendChild(host);
  const out = Object.fromEntries([...host.querySelectorAll('[data-k]')].map((e) => { const r = e.getBoundingClientRect(); return [e.dataset.k, { x: Math.round(r.left), r: Math.round(r.right), w: Math.round(r.width) }]; }));
  host.remove();
  return out;
};
// 고치기 전부터 쉬는 때에도 아래가 잘리는 조합(가로 + 키 줄 펼침 + 긴 글)은 녹음 중에 더 밀리지 않는지만 본다
const notWorse = (m, idle) => m.mic.y <= idle.mic.y + 0.5 && m.send.y <= idle.send.y + 0.5 && m.mic.x >= 0 && m.send.x + m.send.w <= m.vw && !m.send.disabled;
const okRow = (m) => m.mic.inside && m.mic.hit && m.send.inside && m.send.hit && !m.send.disabled && m.ta.inside && m.ta.w >= 80 && (!m.steer || (m.steer.inside && m.steer.hit));
const LONG = 'p391 긴 글: 음성 입력 중에도 단추가 남는지 본다.\n둘째 줄\n셋째 줄\n넷째 줄 — 입력칸이 가장 크게 자란 상태';

async function shots() {
  const pw = await import('playwright');
  await withSim(async () => {
    const browser = await pw.chromium.launch({ headless: true, ...(chromeExe ? { executablePath: chromeExe } : {}) });
    try {
      const ids = Object.fromEntries(list().map((x) => [x.name, x.sessionId]));
      const pick = (process.env.P391_COMBOS || 'port,land,kb').split(',');
      for (const name of pick) for (const keys of (name === 'kb' ? ['open'] : ['open', 'closed'])) {
        const c = COMBOS[name]; const tag = name + '-keys' + keys;
        const ctx = await browser.newContext(ctxOpts(c));
        const p0 = await ctx.newPage(); await pair(p0); await p0.close();
        const pg = await ctx.newPage();
        const cdp = await ctx.newCDPSession(pg);
        if (c.sa) {
          await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'display-mode', value: 'standalone' }] });
          await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 59, left: 0, bottom: 34, right: 0 } }).catch(() => {});
        }
        const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
        await pg.addInitScript(FAKE, c.sa);
        await pg.addInitScript((open) => { try { if (!sessionStorage.getItem('p391-init')) { sessionStorage.setItem('p391-init', '1'); localStorage.setItem('mt.mobileView', 'term'); localStorage.setItem('mt.mobileKeysOpen', open ? '1' : '0'); localStorage.setItem('mt.mobileTab', 'home'); localStorage.removeItem('mt.phoneTermScale'); } } catch {} }, keys === 'open');
        await pg.goto('http://localhost:' + SIM + '/');
        await pg.waitForSelector('[data-role=mp-ready]', { state: 'attached', timeout: 60000 });
        await sleep(1200);
        await pg.evaluate(FAKE_VOICE);
        const shot = async (n) => { await sleep(500); await pg.screenshot({ path: path.join(OUT, tag + '-' + n + '.png') }); log('그림 ' + tag + '-' + n + '.png'); };
        await pg.evaluate((id) => window.__mtMobile.open(id), ids.c1);
        await pg.waitForSelector('[data-role=mp-session][data-session="' + ids.c1 + '"]', { timeout: 20000 });
        await sleep(1500);
        if (c.kb) { await pg.evaluate((h) => window.__p391Set({ ih: h, vh: h }), c.kb); await sleep(800); }
        for (const txt of ['empty', 'long']) {
          const tt = tag + '-' + txt;
          if (txt === 'long') { await pg.fill('[data-role=mp-input] textarea', LONG); await sleep(300); }
          const idle = await pg.evaluate(MEASURE);
          await shot(txt + '-0-idle');
          await pg.tap('[data-role=mp-input] [data-action=voice]'); await sleep(500);
          const conn = await pg.evaluate(MEASURE);
          await shot(txt + '-1-connecting');
          await pg.evaluate(() => window.__p391Voice.open()); await sleep(300);
          await pg.evaluate(() => window.__p391Voice.say('')); await sleep(300);
          const listen = await pg.evaluate(MEASURE);
          await shot(txt + '-2-listening');
          await pg.evaluate(() => window.__p391Voice.say('지금 말하는 중인 아주 긴 미확정 글이 한 줄을 넘어갈 만큼 길게 이어진다 그래도 단추는 남아야 한다')); await sleep(300);
          const interim = await pg.evaluate(MEASURE);
          await shot(txt + '-3-interim');
          // 멈추기: 마이크 단추를 누른다(멈추는 중 → 1.5초 뒤 끝)
          let stopped = null;
          if (interim.mic.hit || (interim.mic.x + interim.mic.w <= interim.vw)) { await pg.tap('[data-role=mp-input] [data-action=voice]'); await sleep(250); stopped = await pg.evaluate(MEASURE); await shot(txt + '-4-stopping'); }
          const tight = name === 'land' && keys === 'open' && txt === 'long'; // 고치기 전부터 쉬는 때에도 입력 줄 아래가 7px 잘린다(녹음과 무관, 기록에 적음)
          const ok = (m) => (tight ? notWorse(m, idle) : okRow(m));
          check('[' + tt + '] 쉬는 중: 마이크·입력칸·보내기가 화면 안' + (tight ? '(좁은 가로: 보기만)' : ''), tight || (idle.mic.inside && idle.mic.hit && idle.send.inside && idle.ta.inside), idle);
          check('[' + tt + '] 시작 중: 마이크·보내기가 화면 안, 덮이지 않음, 보내기 누를 수 있음', conn.state === 'connecting' && ok(conn), conn);
          check('[' + tt + '] 듣는 중: 마이크·보내기가 화면 안, 덮이지 않음, 보내기 누를 수 있음', listen.state === 'listening' && ok(listen), listen);
          check('[' + tt + '] 듣는 중(긴 미확정 글): 같음, 미확정 글 줄도 화면 안(가로 넘침 없음)', interim.state === 'listening' && ok(interim) && interim.live.x >= 0 && interim.live.x + interim.live.w <= interim.vw + 0.5, interim);
          check('[' + tt + '] 멈추는 중: 마이크·보내기가 화면 안', !!stopped && stopped.state === 'stopping' && ok(stopped), stopped);
          check('[' + tt + '] 마이크 모양: 선 아이콘(채움 없음), 듣는 중 빨간 바탕과 점(9px), 시작 중·멈추는 중 점선', idle.look.iconFill === 'none' && conn.look.border === 'dashed' && listen.look.bg !== idle.look.bg && listen.look.dot && listen.look.dot.w === 9 && listen.look.dot.pos === 'absolute' && (!stopped || stopped.look.border === 'dashed'), { idle: idle.look, conn: conn.look, listen: listen.look, stopping: stopped && stopped.look });
          check('[' + tt + '] 녹음 알약이 뜨지 않음(단추가 보이므로)', tight || !conn.pill && !listen.pill && !interim.pill, { conn: conn.pill, listen: listen.pill, interim: interim.pill });
          await sleep(1800);
          if (!stopped) await pg.evaluate(() => { const b = document.querySelector('[data-role=mp-input] [data-action=voice]'); if (b) b.click(); }); // 고치기 전: 단추가 화면 밖이라 직접 멈춘다
          if (!stopped) await sleep(1800);
          const after = await pg.evaluate(MEASURE);
          check('[' + tt + '] 멈춘 뒤: 쉬는 상태, 미확정 글은 입력칸에 남음', after.state === 'idle' && !after.live.inside, { state: after.state });
          await pg.fill('[data-role=mp-input] textarea', '');
        }
        // P176 녹음 알약: 마이크 단추를 덮개로 가리면 화면 위에 보이고, 누르면 멈춘다
        if (keys === 'open') {
          await pg.tap('[data-role=mp-input] [data-action=voice]'); await sleep(300);
          await pg.evaluate(() => window.__p391Voice.open()); await sleep(300);
          await pg.evaluate(() => { const b = document.querySelector('[data-role=mp-input] [data-action=voice]').getBoundingClientRect(); const d = document.createElement('div'); d.id = 'p391-cover'; d.style.cssText = 'position:fixed;z-index:50;background:#333;left:' + (b.left - 4) + 'px;top:' + (b.top - 4) + 'px;width:' + (b.width + 8) + 'px;height:' + (b.height + 8) + 'px'; document.body.appendChild(d); });
          await sleep(1200);
          const pill = await pg.evaluate(() => { const p = document.querySelector('[data-role=voice-pill]'); if (!p) return null; const r = p.getBoundingClientRect(); const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), pos: getComputedStyle(p).position, hit: !!(at && (at === p || p.contains(at))), vw: innerWidth }; });
          await shot('5-pill');
          if (pill && pill.hit) { await pg.tap('[data-role=voice-pill]'); await sleep(2000); }
          const st = await pg.evaluate(() => ({ state: document.querySelector('[data-role=mp-input] [data-action=voice]').dataset.state, reason: (window.__p391Voice.stops.slice(-1)[0] || {}).reason }));
          await pg.evaluate(() => document.getElementById('p391-cover').remove());
          await pg.fill('[data-role=mp-input] textarea', '');
          check('[' + tag + '] 녹음 알약: 단추가 가려지면 화면 위에 보이고(fixed, 화면 안, 덮이지 않음) 누르면 멈춤', !!pill && pill.pos === 'fixed' && pill.hit && pill.y >= 0 && pill.x >= 0 && pill.x + pill.w <= pill.vw && pill.h >= 28 && st.state === 'idle' && st.reason === 'user', { pill, st });
        }
        // 보내기로 녹음 끝내고 보내기(듣는 중 보내기 단추가 실제로 눌린다): 셸 세션에서 한 번(대화에 남지 않게)
        if (name === 'port' && keys === 'open') {
          await pg.evaluate(() => window.__mtMobile.open && 0);
          await pg.click('[data-action=mp-back]'); await sleep(600);
          await pg.evaluate((id) => window.__mtMobile.open(id), ids.sh0);
          await pg.waitForSelector('[data-role=mp-session][data-session="' + ids.sh0 + '"]', { timeout: 20000 }); await sleep(1500);
          await pg.tap('[data-role=mp-input] [data-action=voice]'); await sleep(300);
          await pg.evaluate(() => { window.__p391Voice.open(); }); await sleep(300);
          await pg.evaluate(() => window.__p391Voice.say('echo p391-voice-send')); await sleep(300);
          const m = await pg.evaluate(MEASURE);
          await shot('shell-interim');
          await pg.tap('[data-role=mp-input] [data-action=mp-send]'); await sleep(2500);
          const st = await pg.evaluate(() => window.__p391Voice.stops.slice(-1)[0] || null);
          const v = await pg.$eval('[data-role=mp-input] textarea', (e) => e.value);
          await shot('shell-sent');
          check('[' + tag + '] 셸: 듣는 중 보내기를 누르면 녹음이 끝나고(까닭 send) 들은 글이 보내져 입력칸이 빈다', okRow(m) && st && st.reason === 'send' && v === '', { m, st, v });
        }
        const old = await pg.evaluate(PROBE_OLD);
        check('[' + tag + '] 옛 휴대폰 판(Phone.jsx) 입력 줄: 미확정 글 줄이 있어도 단추가 393px 안', ['mic', 'ta', 'steer', 'send'].every((k) => old[k].r <= 393 && old[k].x >= 0) && old.ta.w >= 80, old);
        check('[' + tag + '] 페이지 오류 없음', errs.length === 0, errs.slice(0, 3));
        await ctx.close();
      }
    } finally { await browser.close(); }
  });
}

async function stopBoard() {
  for (const n of ['c1', 'sh0']) { try { log(atrium('kill', n, '--yes').trim().slice(0, 200)); } catch (e) { log('kill ' + n + ' ' + e.message.slice(0, 160)); } }
  await sleep(3000);
  try { log(atrium('terminal', 'stop', '--yes').trim().slice(0, 200)); } catch (e) { log('terminal stop ' + e.message.slice(0, 160)); }
  try { log(atrium('backend', 'stop').trim().slice(0, 200)); } catch (e) { log('backend stop ' + e.message.slice(0, 160)); }
}

if (WHAT === 'setup') await setupBoard();
else if (WHAT === 'shots') await shots();
else if (WHAT === 'stop') await stopBoard();
const fail = results.filter((r) => !r.ok);
fs.writeFileSync(path.join(OUT, WHAT + '-results.json'), JSON.stringify(results, null, 1));
log('결과 ' + (results.length - fail.length) + '/' + results.length);
process.exit(fail.length ? 1 : 0);
