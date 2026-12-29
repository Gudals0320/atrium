// 내 채널 L5 창 시험: 최대 줌아웃 틀 얼굴(배율 0.12·0.08·0.05)에서 내 채널 노드 박스 왼쪽 안쪽 금색 띠(화면 3px 이상)와 왼쪽에서 번지는 금빛이
// 실제 화면 픽셀로 보이고, 채널 아닌 노드에는 없고, 보통(터미널) 줌에는 없고, 머리줄 있는 멀리 얼굴(요약·middle)에도 같은 L5가 있으며,
// 켜고 끄면 바로 바뀌고, 고른(선택) + 작업 중 채널 노드도 평소 상태 표시(둘레 그림자·테두리색·도는 둘레)를 채널 아닌 노드와 똑같이 보인다.
// 판: 따로 띄운 개발용 판(atrium-dev-mychl5, 48141, backend/.dev)만. 창 원격 디버깅 9641. 새로 만든 폴더만 워크스페이스로 연다.
// 실행(워크트리 뿌리): node app/test/e2e/my-channel-l5.mjs <setup|pc|stop>   결과·그림은 experiments/my-channel-l5/(저장소 밖)
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { labDir } from './lib/lab.mjs';

const WHAT = process.argv[2] || 'pc';
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev');
const OUT = path.join(REPO, 'experiments', 'my-channel-l5');
const BOARD = 'atrium-dev-mychl5', PORT = '48141', DEBUG = '9641';
const FOLDERS = ['a', 'b'].map((x) => labDir('mtask-mychl5-' + x));
const CONVOS = labDir('mtask-mychl5-projects');
const NAMES = [['l5-head', 0], ['l5-plain', 0], ['l5-other', 1]];
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_|MT_HERDR)/.test(k)) delete process.env[k];
for (const k of Object.keys(process.env)) if (/^(CLAUDECODE|CLAUDE_CODE_|CLAUDE_EFFORT|CLAUDE_PID|CLAUDE_AGENT_SDK|ELECTRON_RUN_AS_NODE)/.test(k)) delete process.env[k];
process.env.MT_E2E_OUT = path.relative(path.join(REPO, 'experiments'), OUT);
const ENV = {
  ATRIUM_TERMINAL_SESSION: BOARD, ATRIUM_HERDR_SESSION: BOARD, ATRIUM_PORT: PORT,
  ATRIUM_DATA_DIR: path.join(DEV, 'data'), ATRIUM_APP_USERDATA: path.join(DEV, 'app'),
  ATRIUM_CLAUDE_PROJECTS: CONVOS, ATRIUM_CLAUDE_DESKTOP: 'none', ATRIUM_TEST_PREFIX: 'mychl5-none-',
};
Object.assign(process.env, ENV);
fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(CONVOS, { recursive: true });
const { logger, sleep, launch, closeApp } = await import('./harness.mjs');
const { assertTestBoard } = await import('./p9-guard.mjs');
assertTestBoard(ENV, { root: DEV });
const log = logger('my-channel-l5-' + WHAT);
const atrium = (...a) => execFileSync(process.execPath, [path.join(REPO, 'backend', 'bin', 'atrium.mjs'), '--dev', ...a], { encoding: 'utf8', env: process.env, timeout: 180000 });
const call = (m, p = {}) => JSON.parse(atrium('--json', 'call', m, JSON.stringify(p)));
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); log((ok ? 'PASS' : 'FAIL') + ' ' + name + (detail ? ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 1600)) : '')); };
const AWAKE = ['--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'];
const shot = (pg, name, opts = {}) => pg.screenshot({ path: path.join(OUT, name + '.png'), ...opts }).then(() => log('그림 ' + name + '.png')).catch((e) => log('스크린숏 실패 ' + name + ' ' + e.message.slice(0, 80)));
async function awayWin(app) { return app.evaluate(({ BrowserWindow, screen }) => { const w = BrowserWindow.getAllWindows()[0]; if (!w) return null; const ds = screen.getAllDisplays(); const left = Math.min(...ds.map((d) => d.bounds.x)); const b = w.getBounds(); w.setPosition(left - b.width - 200, 40); return w.getBounds(); }).catch((e) => ({ err: e.message })); }

// PNG(8비트 RGB/RGBA, 인터레이스 없음) 풀기: 화면 픽셀로 띠·금빛이 실제로 그려졌는지 본다
function decodePng(buf) {
  let p = 8, w = 0, h = 0, ct = 0; const idat = [];
  while (p < buf.length) { const len = buf.readUInt32BE(p), type = buf.toString('ascii', p + 4, p + 8), d = buf.subarray(p + 8, p + 8 + len); if (type === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); ct = d[9]; } else if (type === 'IDAT') idat.push(d); else if (type === 'IEND') break; p += 12 + len; }
  const bpp = ct === 6 ? 4 : 3, raw = zlib.inflateSync(Buffer.concat(idat)), stride = w * bpp, px = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)), o = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? px[o + x - bpp] : 0, b = y ? px[o - stride + x] : 0, c = x >= bpp && y ? px[o - stride + x - bpp] : 0;
      let v = src[x];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1; else if (f === 4) { const q = a + b - c, pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      px[o + x] = v & 255;
    }
  }
  return { w, h, at: (x, y) => { const i = Math.round(y) * stride + Math.round(x) * bpp; return [px[i], px[i + 1], px[i + 2]]; } };
}
const gold = (c) => Math.abs(c[0] - 243) < 45 && Math.abs(c[1] - 211) < 45 && Math.abs(c[2] - 107) < 60 && c[0] > c[2] + 60;
const warm = (c) => (c[0] + c[1]) / 2 - c[2]; // 금빛이 얹히면 커진다

const fly = (page, name, zoom) => page.evaluate(([name, zoom]) => { const st = window.__mt.getState(); const s = [...st.sessions.values()].find((x) => x.name === name); const n = st.nodes.get(s.sessionId); const W = window.innerWidth, H = window.innerHeight; st.setViewport({ x: W / 2 - (n.x + n.w / 2) * zoom, y: H / 2 - (n.y + n.h / 2) * zoom, zoom }); return s.sessionId; }, [name, zoom]);
// 노드의 L5 읽기: 얼굴, 전용 칸, 띠 화면 굵기(--chan-band를 같은 칸에 재어 본다), 머리줄 배경 그림, 상태 표시(둘레 그림자·테두리·바깥선·도는 둘레)
const READ = (name) => {
  const el = document.querySelector('.mt-node[data-name="' + name + '"]');
  if (!el) return null;
  const b = el.getBoundingClientRect(), cs = getComputedStyle(el), fx = el.querySelector('[data-role=channel-fx]'), head = el.querySelector('.mt-node-head');
  let band = null;
  if (fx) { const p = document.createElement('div'); p.style.cssText = 'position:absolute;left:0;top:0;height:1px;width:var(--chan-band)'; fx.appendChild(p); band = p.getBoundingClientRect().width; p.remove(); }
  const fb = fx && fx.getBoundingClientRect();
  return { face: el.dataset.face, chan: el.classList.contains('chan'), fx: !!fx, fxBox: fb && { l: fb.left, t: fb.top, w: fb.width, h: fb.height }, band, fxBg: fx ? getComputedStyle(fx).backgroundImage : null, headBg: head ? getComputedStyle(head).backgroundImage : null,
    box: { l: b.left, t: b.top, w: b.width, h: b.height }, bw: parseFloat(cs.borderLeftWidth), cls: el.className, selected: el.classList.contains('selected'),
    fxState: { boxShadow: cs.boxShadow, borderColor: cs.borderColor, borderWidth: cs.borderLeftWidth, outline: cs.outlineStyle + ' ' + cs.outlineColor, bg: cs.backgroundColor, ring: !!el.querySelector('.mt-node-run') },
    star: !!el.querySelector('[data-role=channel-star]') };
};
const zoomNow = (page) => page.evaluate(() => { const m = /scale\(([\d.]+)\)/.exec(document.querySelector('.react-flow__viewport').style.transform); return m ? Number(m[1]) : null; });
async function pixels(page, r, zoom, dpr) {
  // 몸통 칸 기준(머리줄 없는 얼굴이면 박스 전체): 띠 한가운데, 띠 바로 오른쪽 금빛, 오른쪽 끝 근처
  const fb = r.fxBox || { l: r.box.l + r.bw * zoom, t: r.box.t + r.bw * zoom, w: r.box.w - 2 * r.bw * zoom, h: r.box.h - 2 * r.bw * zoom };
  const buf = await page.screenshot({ clip: { x: Math.floor(fb.l), y: Math.floor(fb.t), width: Math.max(4, Math.floor(fb.w)), height: Math.max(4, Math.floor(fb.h)) } });
  const img = decodePng(buf), sx = img.w / Math.floor(fb.w), y = img.h * 0.18;
  const band = r.band || 3;
  return { band: img.at(Math.min(band / 2, band - 1) * sx, y), glow: img.at((band + Math.max(2, fb.w * 0.08)) * sx, y), right: img.at(fb.w * 0.93 * sx, y), size: [img.w, img.h] };
}

async function setup() {
  for (const f of FOLDERS) fs.mkdirSync(f, { recursive: true });
  log(atrium('backend', 'start').trim().slice(0, 300));
  await sleep(1500);
  for (const f of FOLDERS) call('workspace.open', { path: f, select: false });
  call('settings.set', { key: 'language', value: 'ko' });
  const have = new Set(call('session.list').map((s) => s.name));
  for (const [n, i] of NAMES) if (!have.has(n)) log(atrium('--json', 'spawn', FOLDERS[i], '--kind', 'shell', '--name', n).slice(0, 160));
  await sleep(2500);
  const l = call('session.list');
  check('셸 셋이 떴다', NAMES.every(([n]) => l.some((s) => s.name === n)), l.map((s) => s.name));
  try { call('board.arrange', {}); } catch (e) { log('arrange ' + e.message.slice(0, 120)); }
}

async function pc() {
  call('settings.set', { key: 'language', value: 'ko' });
  for (const [n] of NAMES) call('session.channel', { session: n, on: false });
  const { app, page } = await launch({ log, env: { ...ENV }, args: ['--remote-debugging-port=' + DEBUG, ...AWAKE] });
  const errs = []; page.on('pageerror', (e) => { errs.push(e.message); log('[pageerror] ' + e.message); });
  try {
    await awayWin(app);
    await app.evaluate(({ BrowserWindow }) => { BrowserWindow.getAllWindows()[0].setContentSize(1600, 960); }); await sleep(800);
    await page.waitForFunction(() => window.__mt && window.__mt.getState().boardLoaded, null, { timeout: 60000 }); await sleep(1500);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    // 노드 둘(l5-head, l5-plain)을 같은 줄에 나란히(같은 워크스페이스, 같은 크기) 두어 같은 화면에서 견준다
    await page.evaluate(() => { const st = window.__mt.getState(); const by = (n) => [...st.sessions.values()].find((x) => x.name === n).sessionId; const a = st.nodes.get(by('l5-head')), b = st.nodes.get(by('l5-plain')); const nodes = new Map(st.nodes); nodes.set(by('l5-plain'), { ...b, x: a.x + a.w + 120, y: a.y, w: a.w, h: a.h }); st.nodes = nodes; window.__mt.setFocus(null); });
    await sleep(600);
    const dpr = await page.evaluate(() => window.devicePixelRatio);
    // 전 그림
    await fly(page, 'l5-head', 0.6); await sleep(1500); await shot(page, 'pc-01-before-normal');
    await fly(page, 'l5-head', 0.08); await sleep(2200); await shot(page, 'pc-02-before-max-zoomout');
    let r = await page.evaluate(READ, 'l5-head');
    check('전: 꺼진 세션은 띠·금빛 칸 없음', r && !r.fx && !r.chan, r);
    call('session.channel', { session: 'l5-head', on: true }); await sleep(1000);
    // 보통 줌(터미널 얼굴): ★만
    await fly(page, 'l5-head', 0.6); await sleep(2000);
    r = await page.evaluate(READ, 'l5-head');
    check('보통 줌(터미널 얼굴): ★만, 띠·금빛 칸 없음, 머리줄 배경 그림 없음', r && r.face === 'close' && r.chan && r.star && !r.fx && r.headBg === 'none', r);
    await shot(page, 'pc-03-after-normal');
    // 최대 줌아웃 배율 셋
    for (const z of [0.12, 0.08, 0.05]) {
      await page.evaluate(() => { const st = window.__mt.getState(); st.setViewport({ ...st.viewport, zoom: 0.05 }); }); await sleep(300);
      await fly(page, 'l5-head', z); await sleep(2200);
      const zz = await zoomNow(page);
      r = await page.evaluate(READ, 'l5-head');
      const pl = await page.evaluate(READ, 'l5-plain');
      check('배율 ' + z + ': 틀 얼굴, 내 채널 노드에 띠·금빛 칸, 띠는 화면 3px 이상', r && r.face === 'icon' && r.fx && r.band >= 2.9 && /243, 211, 107/.test(r.fxBg), { face: r && r.face, band: r && r.band, zoom: zz });
      check('배율 ' + z + ': 채널 아닌 노드에는 없음', pl && pl.face === 'icon' && !pl.fx && !pl.chan, pl && { face: pl.face, fx: pl.fx });
      const ph = await pixels(page, r, zz, dpr), pp = await pixels(page, pl, zz, dpr);
      check('배율 ' + z + ': 화면 픽셀 — 왼쪽 띠는 금색', gold(ph.band), ph);
      check('배율 ' + z + ': 화면 픽셀 — 띠 오른쪽은 금빛이 얹혀 채널 아닌 노드보다 따뜻하고, 오른쪽 끝은 거의 같다', warm(ph.glow) - warm(pp.glow) >= 4 && Math.abs(warm(ph.right) - warm(pp.right)) <= 6, { head: ph, plain: pp });
      check('배율 ' + z + ': 채널 아닌 노드 왼쪽은 금색이 아니다', !gold(pp.band), pp);
      await shot(page, 'pc-04-after-max-zoomout-' + z);
    }
    // 머리줄 있는 멀리 얼굴(요약·middle): 고르지 않은 다른 워크스페이스 노드(l5-other)는 가까이서도 요약 얼굴이다
    call('session.channel', { session: 'l5-other', on: true }); await sleep(900);
    let mid = null;
    for (const z of [0.3, 0.25, 0.35, 0.2, 0.45, 0.6]) { await fly(page, 'l5-other', z); await sleep(1800); const x = await page.evaluate(READ, 'l5-other'); if (x && (x.face === 'far' || x.face === 'middle')) { mid = { z, r: x }; break; } }
    check('머리줄 있는 멀리 얼굴(요약·middle)도 L5: 몸통 칸 + 머리줄 배경 그림', mid && mid.r.fx && /243, 211, 107/.test(mid.r.headBg) && /243, 211, 107/.test(mid.r.fxBg), mid && { z: mid.z, face: mid.r.face, headBg: mid.r.headBg.slice(0, 120) });
    if (mid) { const ph = await pixels(page, mid.r, mid.z, dpr); check('요약 얼굴 화면 픽셀: 왼쪽 띠 금색', gold(ph.band), ph); }
    await shot(page, 'pc-05-after-far-face');
    call('session.channel', { session: 'l5-other', on: false }); await sleep(900);
    const off = await page.evaluate(READ, 'l5-other');
    check('요약 얼굴: 끄면 몸통 칸·머리줄 금빛 없음', off && !off.fx && off.headBg === 'none', off && { face: off.face, fx: off.fx, headBg: off.headBg });
    // 켜고 끄기가 바로
    await fly(page, 'l5-head', 0.08); await sleep(2000);
    call('session.channel', { session: 'l5-head', on: false }); await sleep(900);
    r = await page.evaluate(READ, 'l5-head');
    check('끄면 바로 띠·금빛이 사라진다(다시 불러오지 않음)', r && !r.fx && !r.chan && !r.star, r && { fx: r.fx, chan: r.chan });
    call('session.channel', { session: 'l5-head', on: true }); await sleep(900);
    r = await page.evaluate(READ, 'l5-head');
    check('다시 켜면 바로 돌아온다', r && r.fx && r.chan, r && { fx: r.fx });
    // 고른 + 작업 중 채널 노드: 평소 상태 표시가 채널 아닌 노드와 같다
    // 고르기는 머리줄 Ctrl+누르기(머리줄이 보이는 배율에서), 그다음 최대 줌아웃으로
    await page.evaluate(() => { const st = window.__mt.getState(); const by = (n) => [...st.sessions.values()].find((x) => x.name === n).sessionId; const a = st.nodes.get(by('l5-head')), b = st.nodes.get(by('l5-plain')); const z = 0.3, W = window.innerWidth, H = window.innerHeight, cx = (a.x + b.x + b.w) / 2, cy = a.y + a.h / 2; st.setViewport({ x: W / 2 - cx * z, y: H / 2 - cy * z, zoom: z }); }); await sleep(2200);
    for (const n of ['l5-head', 'l5-plain']) await page.locator('.mt-node[data-name="' + n + '"] .mt-node-head').first().click({ modifiers: ['Control'], position: { x: 60, y: 10 } }).catch((e) => log('고르기 ' + e.message.split('\n')[0]));
    await sleep(500);
    await page.evaluate(() => { const st = window.__mt.getState(); const by = (n) => [...st.sessions.values()].find((x) => x.name === n).sessionId; const a = st.nodes.get(by('l5-head')), b = st.nodes.get(by('l5-plain')); const z = 0.08, W = window.innerWidth, H = window.innerHeight, cx = (a.x + b.x + b.w) / 2, cy = a.y + a.h / 2; st.setViewport({ x: W / 2 - cx * z, y: H / 2 - cy * z, zoom: z }); }); await sleep(2200);
    await page.evaluate(() => { const st = window.__mt.getState(); const s = new Map(st.sessions); for (const v of [...s.values()]) if (v.name === 'l5-head' || v.name === 'l5-plain') s.set(v.sessionId, { ...v, state: 'shell_running', lastActivityAt: Date.now(), unseen: false }); st.sessions = s; window.__mt.setFocus(null); });
    await sleep(1200);
    r = await page.evaluate(READ, 'l5-head'); const pl = await page.evaluate(READ, 'l5-plain');
    check('고른 + 작업 중: 두 노드 모두 selected·st-shell_running', r && pl && r.selected && pl.selected && /st-shell_running/.test(r.cls) && /st-shell_running/.test(pl.cls), { head: r && r.cls, plain: pl && pl.cls });
    check('고른 + 작업 중: 채널 노드의 둘레 그림자·테두리·바깥선·도는 둘레가 채널 아닌 노드와 같다', r && pl && JSON.stringify(r.fxState) === JSON.stringify(pl.fxState) && /\d/.test(r.fxState.boxShadow), { head: r && r.fxState, plain: pl && pl.fxState });
    const zz = await zoomNow(page); const ph = await pixels(page, r, zz, dpr);
    check('고른 + 작업 중에도 띠는 금색, 칸은 남는다', r.fx && gold(ph.band), ph);
    await shot(page, 'pc-06-selected-working');
    check('페이지 오류 없음', errs.length === 0, errs);
  } finally { await closeApp(app); }
}

async function stop() {
  for (const [n] of NAMES) { try { if (call('session.list').some((s) => s.name === n)) log(atrium('kill', n, '--yes').trim()); } catch (e) { log('kill ' + n + ' ' + e.message.slice(0, 120)); } }
  try { log(atrium('backend', 'stop').trim()); } catch (e) { log('stop ' + e.message.slice(0, 200)); }
}

try {
  if (WHAT === 'setup') await setup();
  else if (WHAT === 'pc') await pc();
  else if (WHAT === 'stop') await stop();
} catch (e) { check('실행', false, e.stack || e.message); }
const fail = results.filter((x) => !x.ok);
fs.writeFileSync(path.join(OUT, WHAT + '-results.json'), JSON.stringify(results, null, 1));
log((fail.length ? 'FAIL ' : 'OK ') + (results.length - fail.length) + '/' + results.length);
process.exit(fail.length ? 1 : 0);
