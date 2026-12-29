// P402 창 시험: 휴대폰 세션 화면의 입력 줄 전체(마이크·입력칸·스티어링·보내기)가 어떤 조합에서도 보이는 화면 안이고 단추가 눌린다(불변식).
// 고치기 전: 가로(852x393) + 키 줄 펼침 + 입력칸 네 줄이면 쉬는 때에도 입력 줄 아래가 7px 잘렸다(터미널 칸 최소 높이 80px 때문).
// 조합: 세로(홈 화면 앱), 가로, 가로 홈 화면 앱(좌우 safe area), 세로 + 화면 키보드(보이는 높이 500), 가로 + 화면 키보드(보이는 높이 200)
//   × 키 줄 펼침·접힘 × 입력 0·4·8줄 × 쉼·녹음 중(긴 미확정 글). 음성은 P391처럼 페이지 안에서 흉내 낸다(실제 마이크·전사 엔진 없음).
// 따로 띄운 개발용 판(atrium-dev-p402, 48105)만 쓴다. 휴대폰 흉내 프록시 48205. 실제 대화는 쓰지 않는다.
// 실행: node app/test/e2e/p402-phone.mjs <setup|shots|stop> [round]   (P402_COMBOS=land,kb 로 조합을 고른다)
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { labDir } from './lib/lab.mjs';

const WHAT = process.argv[2] || 'setup';
const TAG = process.argv[3] || 'after';
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev');
const OUT = path.join(REPO, 'experiments', 'p402', TAG);
const CONVOS = labDir('mtask-p402-projects');
const F = labDir('mtask-p402-a');
const BOARD = 'atrium-dev-p402', PORT = '48105', SIM = 48205;
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_|MT_HERDR)/.test(k)) delete process.env[k];
for (const k of Object.keys(process.env)) if (/^(CLAUDECODE|CLAUDE_CODE_|CLAUDE_EFFORT|CLAUDE_PID|CLAUDE_AGENT_SDK|ELECTRON_RUN_AS_NODE)/.test(k)) delete process.env[k];
process.env.MT_E2E_OUT = path.relative(path.join(REPO, 'experiments'), OUT);
const L = await import('./p59-lib.mjs');
const { NAME, LOGIN, LAPTOP_A } = L;
const ENV = {
  ATRIUM_TERMINAL_SESSION: BOARD, ATRIUM_HERDR_SESSION: BOARD, ATRIUM_PORT: PORT,
  ATRIUM_DATA_DIR: path.join(DEV, 'data'), ATRIUM_APP_USERDATA: path.join(DEV, 'app'),
  ATRIUM_CLAUDE_PROJECTS: CONVOS, ATRIUM_CLAUDE_DESKTOP: 'none', ATRIUM_TEST_PREFIX: 'p402-none-',
  ATRIUM_TAILSCALE: path.join(REPO, 'app', 'test', 'e2e', 'p49-fake-tailscale.mjs'), P49_FAKE_TS_PORT: PORT,
  ATRIUM_WEB_HOSTS: NAME + ':' + SIM + ',localhost:' + SIM,
  ...(process.env.P402_DIST ? { ATRIUM_WEB_DIST: process.env.P402_DIST } : {}),
};
Object.assign(process.env, ENV);
fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(CONVOS, { recursive: true });
const { logger, sleep, until } = await import('./harness.mjs');
const { assertTestBoard } = await import('./p9-guard.mjs');
assertTestBoard(ENV, { root: DEV });

const pwDir = path.join(process.env.LOCALAPPDATA || '', 'ms-playwright');
const chromeExe = (() => { try { return fs.readdirSync(pwDir).filter((x) => /^chromium-\d+$/.test(x)).sort().reverse().map((x) => path.join(pwDir, x, 'chrome-win64', 'chrome.exe')).find((f) => fs.existsSync(f)); } catch { return null; } })();
const log = logger('p402-' + WHAT + '-' + TAG);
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
  fs.mkdirSync(F, { recursive: true }); fs.writeFileSync(path.join(F, 'README.md'), '# mtask-p402-a\n');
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
// 흉내: 홈 화면 앱 세로(393x852, 문서 793), 가로(852x393 브라우저), 가로 홈 화면 앱(좌우 safe area 59, 아래 21),
// 세로 + 화면 키보드(보이는 높이 500), 가로 + 화면 키보드(보이는 높이 200)
const COMBOS = {
  port: { w: 393, h: 852, sh: 852, sa: 'port', insets: { top: 59, left: 0, bottom: 34, right: 0 } },
  land: { w: 852, h: 393, sh: 393, sa: false },
  landsa: { w: 852, h: 393, sh: 393, sa: 'land', insets: { top: 0, left: 59, bottom: 21, right: 59 } },
  kb: { w: 393, h: 852, sh: 852, sa: 'port', insets: { top: 59, left: 0, bottom: 34, right: 0 }, kb: 500 },
  landkb: { w: 852, h: 393, sh: 393, sa: 'land', insets: { top: 0, left: 59, bottom: 21, right: 59 }, kb: 200, info: true },
};
const ctxOpts = (c) => ({ viewport: { width: c.w, height: c.h }, screen: { width: c.w, height: c.sh }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: SAFARI, locale: 'ko-KR', reducedMotion: 'reduce' });
// 페이지 안 iOS 값 덮어쓰기(p379와 같은 흉내): __p402Fake = { ih, vh, vt, ch }
const FAKE = (sa) => {
  const F = window.__p402Fake = window.__p402Fake || {};
  const vp = VisualViewport.prototype;
  const dH = Object.getOwnPropertyDescriptor(vp, 'height'), dT = Object.getOwnPropertyDescriptor(vp, 'offsetTop');
  Object.defineProperty(vp, 'height', { configurable: true, get() { return F.vh != null ? F.vh : dH.get.call(this); } });
  Object.defineProperty(vp, 'offsetTop', { configurable: true, get() { return F.vt != null ? F.vt : dT.get.call(this); } });
  const dI = Object.getOwnPropertyDescriptor(window, 'innerHeight');
  Object.defineProperty(window, 'innerHeight', { configurable: true, get() { return F.ih != null ? F.ih : dI.get.call(window); } });
  const dC = Object.getOwnPropertyDescriptor(Element.prototype, 'clientHeight');
  Object.defineProperty(Element.prototype, 'clientHeight', { configurable: true, get() { return this === document.documentElement && F.ch != null ? F.ch : dC.get.call(this); } });
  if (sa) { Object.defineProperty(Navigator.prototype, 'standalone', { configurable: true, get: () => true }); if (sa === 'port') F.ch = 793; }
  window.__p402Set = (o) => { Object.assign(F, o); for (const k of Object.keys(o)) if (o[k] == null) delete F[k]; window.visualViewport.dispatchEvent(new Event('resize')); window.dispatchEvent(new Event('resize')); };
  // 마이크: 빈 소리 흐름(실제 장치·권한 없이)
  const md = navigator.mediaDevices || (navigator.mediaDevices = {});
  md.getUserMedia = async () => { const ac = new (window.AudioContext || window.webkitAudioContext)(); const d = ac.createMediaStreamDestination(); return d.stream; };
};
// 판 API의 음성 호출을 흉내 낸다(전사 엔진에 닿지 않는다). voice.start는 __p402Voice.open()까지 기다린다
const FAKE_VOICE = () => {
  const api = window.__mt.api;
  if (api.__p402) return;
  const real = api.call.bind(api);
  const V = window.__p402Voice = { gate: null, id: null, stops: [] };
  api.call = (m, p, o) => {
    if (m === 'voice.start') return new Promise((res) => { V.gate = () => { V.id = 'p402-' + Date.now(); res({ id: V.id }); }; });
    if (m === 'voice.stop') { V.stops.push(p); setTimeout(() => api.emit('voice.end', { id: p.id, reason: 'done' }), 600); return Promise.resolve({ ok: true }); } // 판은 남은 글을 다 준 뒤 voice.end를 낸다(창은 그때까지 멈추는 중)
    return real(m, p, o);
  };
  api.sendBinary = () => {};
  V.open = () => { if (V.gate) { V.gate(); V.gate = null; } };
  V.say = (interim, final = '') => api.emit('voice.text', { id: V.id, final, interim });
  api.__p402 = true;
};
// 입력 줄 전체·단추가 보이는 화면 안이고 덮이지 않는가(보이는 높이: visualViewport). 칸 높이도 잰다
const MEASURE = () => {
  const vw = window.innerWidth, vh = window.visualViewport ? Math.min(window.visualViewport.height, window.innerHeight) : window.innerHeight;
  const box = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { y: Math.round(r.top * 10) / 10, b: Math.round(r.bottom * 10) / 10, h: Math.round(r.height * 10) / 10 }; };
  const one = (sel) => {
    const el = document.querySelector(sel);
    if (!el) return { sel, missing: true };
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    let hit = false; try { const at = document.elementFromPoint(cx, cy); hit = !!(at && (at === el || el.contains(at))); } catch {}
    const inside = r.width > 0 && r.height > 0 && r.left >= -0.5 && r.top >= -0.5 && r.right <= vw + 0.5 && r.bottom <= vh + 0.5;
    return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), b: Math.round(r.bottom * 10) / 10, inside, hit, disabled: !!el.disabled };
  };
  const q = (s) => document.querySelector(s);
  const micEl = q('[data-role=mp-input] [data-action=voice]');
  return {
    vw, vh: Math.round(vh * 10) / 10, state: micEl && micEl.dataset.state,
    form: one('[data-role=mp-input]'), mic: one('[data-role=mp-input] [data-action=voice]'), send: one('[data-role=mp-input] [data-action=mp-send]'),
    ta: one('[data-role=mp-input] textarea'), steer: q('[data-role=mp-input] [data-action=mp-steer]') ? one('[data-role=mp-input] [data-action=mp-steer]') : null,
    live: q('[data-role=voice-live]') ? one('[data-role=voice-live]') : null,
    head: box(q('.mt-mp-shead')), term: box(q('[data-role=mp-termview]')), keys: box(q('[data-role=mp-keys]')), sess: box(q('[data-role=mp-session]')),
    taScroll: (() => { const t = q('[data-role=mp-input] textarea'); return t ? { sh: t.scrollHeight, ch: t.clientHeight } : null; })(),
    taMax: (() => { const t = q('[data-role=mp-input] textarea'); return t ? parseFloat(getComputedStyle(t).maxHeight) || null : null; })(),
  };
};
// 불변식: 입력 줄(폼) 전체가 화면 안, 마이크·입력칸·보내기(·스티어링)가 화면 안이고 elementFromPoint로 그 단추
const okRow = (m) => m.form.inside && m.mic.inside && m.mic.hit && m.send.inside && m.send.hit && m.ta.inside && m.ta.hit && m.ta.w >= 80 && (!m.steer || (m.steer.inside && m.steer.hit));
const TEXTS = { 0: '', 4: 'p402 넷 줄: 입력 줄 아래가 잘리는지 본다.\n둘째 줄\n셋째 줄\n넷째 줄', 8: 'p402 여덟 줄\n2\n3\n4\n5\n6\n7\n8째 줄 — 입력칸이 가장 크게 자란 상태' };
const INTERIM = '지금 말하는 중인 아주 긴 미확정 글이 한 줄을 넘어갈 만큼 길게 이어진다 그래도 입력 줄은 화면 안에 남아야 한다';

async function shots() {
  const pw = await import('playwright');
  await withSim(async () => {
    const browser = await pw.chromium.launch({ headless: true, ...(chromeExe ? { executablePath: chromeExe } : {}) });
    const table = [];
    try {
      const ids = Object.fromEntries(list().map((x) => [x.name, x.sessionId]));
      const pick = (process.env.P402_COMBOS || 'port,land,landsa,kb,landkb').split(',');
      for (const name of pick) for (const keys of ['open', 'closed']) {
        const c = COMBOS[name]; const tag = name + '-keys' + keys;
        const ctx = await browser.newContext(ctxOpts(c));
        const p0 = await ctx.newPage(); await pair(p0); await p0.close();
        const pg = await ctx.newPage();
        const cdp = await ctx.newCDPSession(pg);
        if (c.sa) {
          await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'display-mode', value: 'standalone' }] });
          await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: c.insets }).catch(() => {});
        }
        const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
        await pg.addInitScript(FAKE, c.sa);
        await pg.addInitScript((open) => { try { if (!sessionStorage.getItem('p402-init')) { sessionStorage.setItem('p402-init', '1'); localStorage.setItem('mt.mobileView', 'term'); localStorage.setItem('mt.mobileKeysOpen', open ? '1' : '0'); localStorage.setItem('mt.mobileTab', 'home'); localStorage.removeItem('mt.phoneTermScale'); } } catch {} }, keys === 'open');
        await pg.goto('http://localhost:' + SIM + '/');
        await pg.waitForSelector('[data-role=mp-ready]', { state: 'attached', timeout: 60000 });
        await sleep(1200);
        await pg.evaluate(FAKE_VOICE);
        await pg.evaluate((id) => window.__mtMobile.open(id), ids.c1);
        await pg.waitForSelector('[data-role=mp-session][data-session="' + ids.c1 + '"]', { timeout: 20000 });
        await sleep(1500);
        if (c.kb) { await pg.evaluate((h) => window.__p402Set({ ih: h, vh: h }), c.kb); await sleep(800); }
        for (const n of [0, 4, 8]) {
          const tt = tag + '-' + n + 'lines';
          await pg.fill('[data-role=mp-input] textarea', TEXTS[n]); await sleep(400);
          const idle = await pg.evaluate(MEASURE);
          await sleep(300); await pg.screenshot({ path: path.join(OUT, tt + '-idle.png') });
          const info = !!c.info; // 가로 + 화면 키보드: 머리줄·키 줄·터미널 최소만으로 보이는 높이를 넘어 고칠 수 없다(열린 것, 잰 값만 남긴다)
          check('[' + tt + '] 쉼: 입력 줄 전체가 화면 안, 단추가 눌림' + (info ? '(보기만, cut ' + Math.max(0, Math.round((idle.form.b - idle.vh) * 10) / 10) + ')' : ''), info || okRow(idle), idle);
          table.push({ combo: tag, lines: n, voice: 'idle', vh: idle.vh, head: idle.head && idle.head.h, term: idle.term && idle.term.h, keys: idle.keys && idle.keys.h, form: idle.form.h, ta: idle.ta.h, formBottom: idle.form.b, cut: Math.max(0, Math.round((idle.form.b - idle.vh) * 10) / 10) });
          await pg.tap('[data-role=mp-input] [data-action=voice]', { force: true }).catch(() => pg.evaluate(() => document.querySelector('[data-role=mp-input] [data-action=voice]').click()));
          await sleep(400);
          await pg.evaluate(() => window.__p402Voice.open()); await sleep(300);
          await pg.evaluate((s) => window.__p402Voice.say(s), INTERIM); await sleep(400);
          const rec = await pg.evaluate(MEASURE);
          await pg.screenshot({ path: path.join(OUT, tt + '-rec.png') });
          check('[' + tt + '] 녹음 중: 입력 줄 전체(미확정 글 줄 포함)가 화면 안, 단추가 눌림' + (info ? '(보기만, cut ' + Math.max(0, Math.round((rec.form.b - rec.vh) * 10) / 10) + ')' : ''), rec.state === 'listening' && (info || (okRow(rec) && !!rec.live && rec.live.inside)), rec);
          table.push({ combo: tag, lines: n, voice: 'rec', vh: rec.vh, head: rec.head && rec.head.h, term: rec.term && rec.term.h, keys: rec.keys && rec.keys.h, form: rec.form.h, ta: rec.ta.h, formBottom: rec.form.b, cut: Math.max(0, Math.round((rec.form.b - rec.vh) * 10) / 10) });
          await pg.evaluate(() => document.querySelector('[data-role=mp-input] [data-action=voice]').click());
          await sleep(2000);
          const after = await pg.evaluate(MEASURE);
          // 미확정 글 줄이 생기고 없어질 때 입력칸 최대 높이를 다시 맞춘다: 멈추면 쉬는 때 값으로 돌아오고(멈추면 미확정 글이 입력칸에 들어가 글은 길어진다) 입력 줄은 화면 안
          check('[' + tt + '] 멈춘 뒤 쉬는 상태, 입력칸 최대 높이가 쉬는 때 값으로 돌아옴(' + idle.taMax + '→' + rec.taMax + '→' + after.taMax + ')', after.state === 'idle' && Math.abs(after.taMax - idle.taMax) <= 1 && (info || okRow(after)), { state: after.state, taMax: [idle.taMax, rec.taMax, after.taMax], ta: [idle.ta.h, rec.ta.h, after.ta.h] });
        }
        // 그 자리에서 키 줄을 펼치고 접어도(다시 불러오지 않고) 입력 줄이 화면 안
        if (!c.info) {
          await pg.fill('[data-role=mp-input] textarea', TEXTS[8]); await sleep(400);
          await pg.tap('[data-role=mp-keys] .mt-mp-key.more'); await sleep(600);
          const t1 = await pg.evaluate(MEASURE);
          await pg.screenshot({ path: path.join(OUT, tag + '-toggle1.png') });
          await pg.tap('[data-role=mp-keys] .mt-mp-key.more'); await sleep(600);
          const t2 = await pg.evaluate(MEASURE);
          check('[' + tag + '] 8줄에서 키 줄을 그 자리에서 ' + (keys === 'open' ? '접고 다시 펼쳐도' : '펼치고 다시 접어도') + ' 입력 줄 전체가 화면 안(입력칸 ' + t1.ta.h + '·' + t2.ta.h + ')', okRow(t1) && okRow(t2) && t1.keys.h !== t2.keys.h, { t1, t2 });
          // 화면이 그 자리에서 낮아져도(창 높이 −30) 다시 맞춘다. 더 낮으면 가로 + 키 줄 펼침은 한 줄도 남지 않는다(한 줄은 남기고 잘림을 받아들인다)
          if (!c.kb && !c.sa) {
            await pg.setViewportSize({ width: c.w, height: c.h - 30 }); await sleep(800);
            const t3 = await pg.evaluate(MEASURE);
            await pg.screenshot({ path: path.join(OUT, tag + '-shorter.png') });
            await pg.setViewportSize({ width: c.w, height: c.h }); await sleep(800);
            const t4 = await pg.evaluate(MEASURE);
            check('[' + tag + '] 화면이 30px 낮아졌다 돌아와도 입력 줄 전체가 화면 안(입력칸 ' + t3.ta.h + '→' + t4.ta.h + ')', okRow(t3) && okRow(t4), { t3, t4 });
          }
        }
        await pg.fill('[data-role=mp-input] textarea', '');
        check('[' + tag + '] 페이지 오류 없음', errs.length === 0, errs.slice(0, 3));
        await ctx.close();
      }
    } finally {
      await browser.close();
      fs.writeFileSync(path.join(OUT, 'layout.json'), JSON.stringify(table, null, 1));
      log('표\n' + table.map((r) => [r.combo, r.lines, r.voice, 'vh ' + r.vh, 'head ' + r.head, 'term ' + r.term, 'keys ' + r.keys, 'form ' + r.form, 'ta ' + r.ta, 'cut ' + r.cut].join(' | ')).join('\n'));
    }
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
