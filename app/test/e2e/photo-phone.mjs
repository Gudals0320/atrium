// 휴대폰 세션 화면 창 시험: 사진·파일 보내기(고르기 → 작은 그림 → 올리기 → 보내기)와 줄인 글을 눌러 다 읽기.
// 보는 것: 보낸 글에 PC에 있는 경로가 든다, 큰 사진은 줄고 EXIF 방향이 맞다, 실패 뒤 다시 올리기, 올리는 중에는 보내지 않는다, 두 번 눌러도 한 번 보낸다,
//   원격 기계·셸 세션은 까닭만 보인다, 고르기 창이 떠 있는 동안 다시 불러오지 않는다, 다시 불러와도 글과 올린 사진이 남는다, Android의 갤러리·카메라 고르기,
//   대기 글·예약·보기·이름·붙잡힌 답을 눌러 다 읽고 그 누름이 보내기·취소·답이 되지 않는다, 세로·가로·키보드에서 입력 줄이 화면 안이고 터미널 최소 높이가 남는다
//   사진이 아닌 파일은 바이트 그대로 제 이름으로 올라간다, HEIC 계열은 풀리면 JPEG로 바뀌고 아니면 까닭, 빈 파일·25MB 넘는 파일은 올리기 전에 막는다
// 모델 턴은 없다(live만 haiku 한 턴: 폰에서 보낸 글 파일을 묻지 않고 읽는지 대화 기록으로 본다). session.send와 session.keys는 페이지 안에서 가로챈다. 사진은 페이지에서 그린 것만 쓴다.
// 따로 띄운 개발용 판(atrium-dev-photo, 48181, backend/.dev/photo-*)과 휴대폰 흉내 프록시 48281만 쓴다.
// 실행(앱 빌드 뒤): sh scripts/clean-env.sh node app/test/e2e/photo-phone.mjs [round | live]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { labDir, labSlug } from './lib/lab.mjs';

const TAG = process.argv[2] || 'after', BOARD = 'atrium-dev-photo', PORT = '48181', SIM = 48281;
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev'), OUT = path.join(REPO, 'experiments', 'photo', TAG);
const CONVOS = labDir('mtask-photo-projects'), F = labDir('mtask-photo-a');
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_|MT_HERDR|CLAUDECODE|CLAUDE_CODE_|CLAUDE_EFFORT|CLAUDE_PID|CLAUDE_AGENT_SDK|ELECTRON_RUN_AS_NODE)/.test(k)) delete process.env[k];
process.env.MT_E2E_OUT = path.relative(path.join(REPO, 'experiments'), OUT);
const { NAME, LOGIN, LAPTOP_A } = await import('./p59-lib.mjs');
const ENV = {
  ATRIUM_TERMINAL_SESSION: BOARD, ATRIUM_HERDR_SESSION: BOARD, ATRIUM_PORT: PORT, ATRIUM_DATA_DIR: path.join(DEV, 'photo-data'), ATRIUM_APP_USERDATA: path.join(DEV, 'photo-app'),
  ATRIUM_CLAUDE_PROJECTS: CONVOS, ATRIUM_CLAUDE_DESKTOP: 'none', ATRIUM_TEST_PREFIX: 'photo-none-', ATRIUM_USAGE_PROBE: 'off',
  ATRIUM_TAILSCALE: path.join(REPO, 'app', 'test', 'e2e', 'p49-fake-tailscale.mjs'), P49_FAKE_TS_PORT: PORT, ATRIUM_WEB_HOSTS: NAME + ':' + SIM + ',localhost:' + SIM,
};
Object.assign(process.env, ENV);
for (const d of [OUT, CONVOS, F]) fs.mkdirSync(d, { recursive: true });
fs.writeFileSync(path.join(F, 'README.md'), '# mtask-photo-a\n');
const { logger, sleep, until } = await import('./harness.mjs');
(await import('./p9-guard.mjs')).assertTestBoard(ENV, { root: DEV });
const { startTsSim } = await import('../../../backend/tools/ts-sim-proxy.mjs');
const pw = await import('playwright');

const log = logger('photo-' + TAG), results = [], URL0 = 'http://localhost:' + SIM + '/';
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); log((ok ? 'PASS ' : 'FAIL ') + name + (detail === '' ? '' : ' — ' + JSON.stringify(detail).slice(0, 1200))); };
const atrium = (...a) => execFileSync(process.execPath, [path.join(REPO, 'backend', 'bin', 'atrium.mjs'), '--dev', ...a], { encoding: 'utf8', env: process.env, timeout: 180000 });
const call = (m, p = {}) => JSON.parse(atrium('--json', 'call', m, JSON.stringify(p)));
const pwDir = path.join(process.env.LOCALAPPDATA || '', 'ms-playwright');
const chromeExe = fs.readdirSync(pwDir).filter((x) => /^chromium-\d+$/.test(x)).sort().reverse().map((x) => path.join(pwDir, x, 'chrome-win64', 'chrome.exe')).find((f) => fs.existsSync(f));
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const ANDROID = 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36';

const AVIF = 'AAAAIGZ0eXBhdmlmAAAAAGF2aWZtaWYxbWlhZk1BMUIAAAD5bWV0YQAAAAAAAAAvaGRscgAAAAAAAAAAcGljdAAAAAAAAAAAAAAAAFBpY3R1cmVIYW5kbGVyAAAAAA5waXRtAAAAAAABAAAAHmlsb2MAAAAARAAAAQABAAAAAQAAASEAAAAdAAAAKGlpbmYAAAAAAAEAAAAaaW5mZQIAAAAAAQAAYXYwMUNvbG9yAAAAAGppcHJwAAAAS2lwY28AAAAUaXNwZQAAAAAAAABAAAAAMAAAABBwaXhpAAAAAAMICAgAAAAMYXYxQ4EADAAAAAATY29scm5jbHgAAgACAAIAAAAAF2lwbWEAAAAAAAAAAQABBAECgwQAAAAlbWRhdAoGGBV/vbAIMhMYAAAAUAAAAAoFeVJuQ9k6RgIo'; // 64×48 빨강
const LONG = '[시험 대기 글] ' + '길게 이어지는 대기 글입니다. '.repeat(30) + '끝표식';
const SCHED = '[시험 예약] 화면 폭을 넘어가는 긴 예약 제목을 끝까지 읽을 수 있는지 본다. ' + '둘째 문장도 있다. '.repeat(20) + '예약끝';
const CHOICE = 'Yes, and always allow access to ' + F + ' from this project for the rest of this session';
// 페이지 안 흉내(세션을 열기 전에): 줄과 phone.session 답을 바꾸고, 보내기·키·취소는 가로챈다
const FAKE = ({ patch, detail, long }) => {
  const api = window.__mt.api, call0 = api.call.bind(api), emit0 = api.emit.bind(api);
  window.__sent = []; window.__acts = []; window.__patch = patch; window.__detail = detail;
  const fix = (r) => (r && window.__patch[r.sessionId] ? { ...r, ...window.__patch[r.sessionId] } : r);
  api.call = async (m, p, o) => {
    if (m === 'session.send') { window.__sent.push(p); await new Promise((r) => setTimeout(r, 400)); return { deliveries: [] }; }
    if (['session.keys', 'delivery.now', 'delivery.cancel', 'schedule.cancel', 'schedule.dismiss', 'decision.undo', 'decision.flush', 'phone.type'].includes(m)) { window.__acts.push(m); return {}; }
    if (m === 'phone.delivery') return { deliveryId: p.deliveryId, text: long };
    const r = await call0(m, p, o);
    return m === 'phone.session' && window.__detail[r.sessionId] ? { ...r, ...window.__detail[r.sessionId] } : r;
  };
  api.emit = (ev, d) => emit0(ev, ev === 'phone.row' ? { ...d, row: fix(d.row) } : ev === '$open' && d && d.rows ? { ...d, rows: d.rows.map(fix) } : d);
  window.__rows = () => { const s = window.__mtMobile.state(); api.emit('$open', { phone: true, full: false, rows: [...s.rows.values()], gone: [], rev: s.rev, boot: s.boot }); };
  window.__rows();
};
const MEASURE = () => {
  const vh = Math.min(window.visualViewport.height, window.innerHeight);
  const one = (q) => { const e = document.querySelector(q); if (!e) return null; const r = e.getBoundingClientRect(); const at = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return { y: Math.round(r.top), b: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height), inside: r.width > 0 && r.left >= -0.5 && r.top >= -0.5 && r.right <= window.innerWidth + 0.5 && r.bottom <= vh + 0.5, hit: !!at && (at === e || e.contains(at)) }; };
  const I = '[data-role=mp-input]', term = one('[data-role=mp-termview]');
  return { vh, tray: document.querySelector(I).dataset.tray || null, form: one(I), photo: one(I + ' [data-action=mp-photo]'), mic: one(I + ' [data-action=voice]'), ta: one(I + ' textarea'), steer: one(I + ' [data-action=mp-steer]'), send: one(I + ' [data-action=mp-send]'), thumb: one(I + ' [data-role=mp-photo]'), term };
};
const okRow = (m) => m.form.inside && m.ta.w >= 80 && ['photo', 'mic', 'ta', 'steer', 'send'].every((k) => m[k] && m[k].inside && m[k].hit) && m.term.h >= 79;
// 시험 사진: 왼쪽 빨강, 오른쪽 파랑. orientation 6이면 시계 방향으로 90도 돌려 봐야 하는 사진(위 빨강, 아래 파랑)
const DRAW = ({ w, h, type }) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.fillStyle = '#d02020'; g.fillRect(0, 0, w / 2, h); g.fillStyle = '#2040d0'; g.fillRect(w / 2, 0, w / 2, h); return c.toDataURL(type, 0.9).split(',')[1]; };
const withExif = (jpeg, v) => { const tiff = Buffer.from([0x49, 0x49, 42, 0, 8, 0, 0, 0, 1, 0, 0x12, 1, 3, 0, 1, 0, 0, 0, v, 0, 0, 0, 0, 0, 0, 0]); const len = tiff.length + 8; return Buffer.concat([jpeg.subarray(0, 2), Buffer.from([0xff, 0xe1, len >> 8, len & 255]), Buffer.from('Exif\0\0'), tiff, jpeg.subarray(2)]); };
const LOOK = async (b64) => { const im = new Image(); im.src = 'data:image/jpeg;base64,' + b64; await im.decode(); const c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight; const g = c.getContext('2d'); g.drawImage(im, 0, 0); const at = (x, y) => { const d = g.getImageData(Math.floor(c.width * x), Math.floor(c.height * y), 1, 1).data; return d[0] > d[2] ? 'red' : 'blue'; }; return { w: c.width, h: c.height, tl: at(0.2, 0.2), tr: at(0.8, 0.2), bl: at(0.2, 0.8) }; };
const pathsIn = (text) => [...String(text).matchAll(/"([A-Z]:[^"]+)"|([A-Z]:\\\S+)/g)].map((m) => m[1] || m[2]);

let sim, browser;
try {
  log(atrium('backend', 'start').trim().slice(0, 300)); await sleep(1500);
  call('workspace.open', { path: F, select: true }); call('settings.set', { key: 'language', value: 'ko' });
  const have = new Set(call('session.list').map((s) => s.name));
  if (!have.has('sh0')) call('session.spawn', { cwd: F, kind: 'shell', name: 'sh0' });
  const LONGNAME = 'c1-long-name-that-is-cut-header';
  if (!have.has(LONGNAME)) call('session.spawn', { cwd: F, name: LONGNAME, model: 'haiku' }); // 말을 걸지 않는다
  await until(() => call('session.list').filter((s) => s.state !== 'starting').length >= 2, 120000, 2000).catch(() => log('준비 기다림 넘김'));
  const list = call('session.list'), c1 = list.find((s) => s.name === LONGNAME).sessionId, sh0 = list.find((s) => s.name === 'sh0').sessionId;
  log(list.map((s) => s.name + ':' + s.state).join(' '));
  if (!call('schedule.list', { session: c1 }).schedules.length) call('schedule.create', { session: c1, text: SCHED, in: '3d' });
  sim = startTsSim({ listen: SIM, target: Number(PORT), name: NAME, login: LOGIN, keepOrigin: true }); sim.cfg.ip = LAPTOP_A; await sim.ready;
  browser = await pw.chromium.launch({ headless: true, ...(chromeExe ? { executablePath: chromeExe } : {}) });

  const now = Date.now();
  const ask = { kind: 'permission', tool: 'Bash', question: 'Do you want to proceed?', summary: 'Bash: ' + 'node scripts/very-long-command.mjs --flag '.repeat(8) + 'cmdend', since: now, choices: [{ n: 1, label: 'Yes' }, { n: 2, label: CHOICE }, { n: 3, label: 'No, and tell Claude what to do differently (esc)' }] };
  const shortAsk = { ...ask, choices: ask.choices.map((c) => ({ ...c, label: c.label.length > 60 ? c.label.slice(0, 60) + '…' : c.label })) };
  const queue = [1, 2, 3, 4, 5].map((n) => ({ deliveryId: 'q' + n, sessionId: c1, status: 'queued', text: n === 1 ? LONG.slice(0, 120) + '…' : '대기 글 ' + n, seq: n, cancellable: true }));

  async function open({ tag, w, h, ua = IPHONE, keys = false, patch = {}, detail = {} }) {
    const ctx = await browser.newContext({ viewport: { width: w, height: Math.max(h, 393) }, screen: { width: w, height: h }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: ua, locale: 'ko-KR', reducedMotion: 'reduce', serviceWorkers: 'block' });
    const pg = await ctx.newPage(), errs = []; pg.on('pageerror', (e) => errs.push(e.message));
    pg.on('console', (m) => { if (/Content Security Policy/i.test(m.text())) errs.push(m.text()); });
    await pg.addInitScript((k) => { try { localStorage.setItem('mt.mobileKeysOpen', k ? '1' : '0'); localStorage.setItem('mt.mobileTab', 'home'); } catch {} }, keys);
    await pg.goto(URL0); await pg.waitForSelector('[data-role=pair]', { timeout: 30000 });
    await pg.fill('[data-field=pair-code]', call('device.code').code); await pg.click('[data-action=pair-submit]');
    await pg.waitForSelector('[data-role=mp-ready]', { state: 'attached', timeout: 60000 }); await pg.setViewportSize({ width: w, height: h }); await sleep(1000); // 짝짓기 화면은 낮은 화면에 다 들어가지 않아 높게 연다
    if (TAG !== 'live') await pg.evaluate(FAKE, { patch, detail, long: LONG });
    const x = { ctx, pg, errs, tag };
    x.go = async (id) => { await pg.evaluate((i) => window.__mtMobile.open(i), id); await pg.waitForSelector('[data-role=mp-session][data-session="' + id + '"]', { timeout: 20000 }); await sleep(1500); };
    x.pick = async (files, sel = '[data-action=mp-photo]') => { const [fc] = await Promise.all([pg.waitForEvent('filechooser', { timeout: 10000 }), pg.tap(sel)]); x.accept = await pg.$eval('[data-role=mp-photo-input]', (e) => e.getAttribute('accept')); await fc.setFiles(files); return fc; };
    x.states = () => pg.$$eval('[data-role=mp-photo]', (l) => l.map((e) => e.dataset.state));
    x.wait = (st, n) => pg.waitForFunction(([s, k]) => { const l = [...document.querySelectorAll('[data-role=mp-photo]')]; return l.length === k && l.every((e) => e.dataset.state === s); }, [st, n], { timeout: 30000 });
    x.sent = () => pg.evaluate(() => window.__sent); x.acts = () => pg.evaluate(() => window.__acts);
    x.toast = () => pg.$$eval('.mt-mp-toast', (l) => l.map((e) => e.textContent).join(' | '));
    x.shot = (n) => pg.screenshot({ path: path.join(OUT, tag + '-' + n + '.png') });
    x.end = async () => { check('[' + tag + '] 페이지 오류·CSP 위반 없음', !errs.length, errs); await ctx.close(); };
    return x;
  }
  const png = (pg, w, h) => pg.evaluate(DRAW, { w, h, type: 'image/png' }).then((b) => Buffer.from(b, 'base64'));
  const jpg = (pg, w, h) => pg.evaluate(DRAW, { w, h, type: 'image/jpeg' }).then((b) => Buffer.from(b, 'base64'));

  // ---------- 0. live: 진짜 한 턴(haiku, low) ----------
  if (TAG === 'live') {
    call('session.spawn', { cwd: F, name: 'live', model: 'haiku', effort: 'low' });
    const row = () => call('session.list').find((s) => s.name === 'live');
    await until(() => row().state === 'ready', 120000, 1000);
    const id = row().sessionId, code = 'K' + Math.random().toString(36).slice(2, 9).toUpperCase();
    const x = await open({ tag: 'live', w: 390, h: 844 }); const { pg } = x; await x.go(id);
    await x.pick([{ name: '회의 메모 (최종) [2].txt', mimeType: 'text/plain', buffer: Buffer.from('확인 낱말: ' + code + '\n') }]); await x.wait('done', 1);
    await pg.fill('[data-field=mp-text]', '이 파일에 적힌 확인 낱말만 답해줘.'); await x.shot('before'); await pg.tap('[data-action=mp-send]');
    const states = new Set(); const t0 = Date.now(); let ans = '';
    while (Date.now() - t0 < 150000) { const r = row(); states.add(r.state); ans = String(call('phone.session', { session: id, peek: true }).lastAnswer || ''); if (ans.includes(code) && r.state === 'ready') break; await sleep(1000); }
    await x.shot('answer');
    const root = path.join(process.env.USERPROFILE, '.claude', 'projects', labSlug('mtask-photo-a')), file = fs.readdirSync(root).filter((f) => f.endsWith('.jsonl')).map((f) => path.join(root, f)).find((f) => fs.readFileSync(f, 'utf8').includes(code));
    const lines = file ? fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [], parts = lines.flatMap((l) => (l.message && Array.isArray(l.message.content) ? l.message.content : []));
    const uses = parts.filter((p) => p.type === 'tool_use').map((p) => [p.name, p.input && p.input.file_path]), got = parts.filter((p) => p.type === 'tool_result').map((p) => [!!p.is_error, JSON.stringify(p.content).includes(code)]);
    check('[live] 대화 기록: 올린 파일을 Read로 읽어 그 내용을 받았다', uses.some((u) => u[0] === 'Read' && String(u[1]).includes('회의 메모 (최종)')) && got.some((g) => !g[0] && g[1]), { uses, got, file });
    check('[live] 답에 파일의 낱말이 있고 권한 질문이 없었다', ans.includes(code) && !states.has('waiting'), { ans, states: [...states] });
    await x.end();
  } else {
  // ---------- 1. 사진: 세로 ----------
  {
    const x = await open({ tag: 'port', w: 393, h: 852 }); const { pg } = x; await x.go(c1);
    const m0 = await pg.evaluate(MEASURE); check('[port] 사진 없는 입력 줄이 화면 안', okRow(m0), m0); await x.shot('input');
    const big = withExif(await jpg(pg, 4032, 3024), 6), small = await png(pg, 640, 480);
    const fc = await x.pick([{ name: 'IMG_0001.JPG', mimeType: 'image/jpeg', buffer: big }, { name: '화면 캡처.png', mimeType: 'image/png', buffer: small }]);
    check('[port] 여럿을 고를 수 있고 받는 형식을 막지 않는다', fc.isMultiple() && !x.accept, x.accept);
    await x.wait('done', 2);
    const m1 = await pg.evaluate(MEASURE); check('[port] 고른 사진 줄이 입력 줄 위에 있고 모두 화면 안', okRow(m1) && m1.tray === 'row' && m1.thumb.inside, m1);
    check('[port] 작은 그림이 보인다', await pg.$$eval('[data-role=mp-photo] img', (l) => l.length === 2 && l.every((i) => i.naturalWidth > 0)));
    await pg.fill('[data-field=mp-text]', '이 사진 봐줘'); await x.shot('photos');
    await pg.evaluate(() => { const b = document.querySelector('[data-action=mp-send]'); b.click(); b.click(); }); // 거듭 누름
    await pg.waitForFunction(() => !document.querySelector('[data-role=mp-photo]'), null, { timeout: 10000 }); await sleep(600);
    const sent = await x.sent(), text = sent[0] && sent[0].text, ps = pathsIn(text);
    check('[port] 거듭 눌러도 한 번 보내고, 글 뒤에 있는 경로 둘이 붙는다', sent.length === 1 && text.startsWith('이 사진 봐줘 ') && ps.length === 2 && ps.every((p) => fs.existsSync(p) && p.startsWith(path.join(DEV, 'photo-data', 'uploads'))), text);
    const got = ps[0] && (await pg.evaluate(LOOK, fs.readFileSync(ps[0]).toString('base64')));
    check('[port] 큰 사진은 긴 변 2576으로 줄고 돌려 찍은 방향이 맞다(위 빨강, 아래 파랑)', got && got.h === 2576 && got.w === 1932 && got.tl === 'red' && got.tr === 'red' && got.bl === 'blue', got);
    check('[port] 작은 PNG는 원본 그대로', ps[1] && fs.readFileSync(ps[1]).equals(small));
    check('[port] 보낸 뒤 글과 사진이 비었다', (await pg.inputValue('[data-field=mp-text]')) === '' && !(await x.states()).length);

    // 실패 → 다시 올리기, 빼기
    let mode = 'fail';
    await pg.route(/\/web\/upload\?/, async (r) => { if (mode === 'fail') return r.fulfill({ status: 500, json: { error: { code: 'write_failed', message: 'disk full' } } }); if (mode === 'slow') await sleep(1500); return r.continue(); });
    await x.pick([{ name: 'a.png', mimeType: 'image/png', buffer: small }]); await x.wait('fail', 1); await x.shot('failed');
    check('[port] 실패하면 사진이 남고 까닭이 보인다', /disk full/.test(await pg.textContent('[data-role=mp-photo-line]')), await pg.textContent('[data-role=mp-photo-line]'));
    await pg.tap('[data-action=mp-send]'); await sleep(400);
    check('[port] 올리지 못한 사진이 있으면 보내지 않고 알린다', (await x.sent()).length === 1 && (await x.toast()).length > 0 && (await x.states())[0] === 'fail', await x.toast());
    mode = 'slow'; await pg.tap('[data-action=mp-photo-retry]'); await sleep(300);
    check('[port] 다시 올리는 중', (await x.states())[0] === 'work', await x.states());
    await pg.tap('[data-action=mp-send]'); await sleep(200);
    check('[port] 올리는 중에는 보내지 않는다', (await x.sent()).length === 1);
    await x.wait('done', 1); mode = 'ok';
    await pg.tap('[data-action=mp-send]'); await pg.waitForFunction(() => window.__sent.length === 2 && !document.querySelector('[data-role=mp-photo]'), null, { timeout: 10000 });
    const only = (await x.sent())[1].text; check('[port] 글 없이 사진만 보낸다', pathsIn(only).length === 1 && fs.existsSync(pathsIn(only)[0]), only);
    await x.pick([{ name: 'a.png', mimeType: 'image/png', buffer: small }]); await x.wait('done', 1);
    await pg.fill('[data-field=mp-text]', '!dir'); await pg.tap('[data-action=mp-send]'); await sleep(300);
    check('[port] ! 명령에는 사진을 붙여 보내지 않는다', (await x.sent()).length === 2 && (await pg.inputValue('[data-field=mp-text]')) === '!dir', await x.toast());
    await pg.tap('[data-action=mp-photo-remove]'); await sleep(200); check('[port] 빼기', !(await x.states()).length);

    // 고르기 창이 떠 있는 동안 새 화면 코드가 와도 다시 불러오지 않는다. 다시 불러와도 글과 올린 사진이 남는다
    await pg.evaluate(() => { window.__mtShellNoReload = true; });
    const [fc2] = await Promise.all([pg.waitForEvent('filechooser'), pg.tap('[data-action=mp-photo]')]);
    await pg.fill('[data-field=mp-text]', ''); await pg.evaluate(() => { document.activeElement.blur(); window.__mtShell.seen('abcdef1234'); }); await sleep(500);
    const st1 = await pg.evaluate(() => window.__mtShell.state());
    check('[port] 고르기 창이 떠 있으면 다시 불러오기를 미룬다', st1.pending === 'abcdef1234' && !st1.log.length, st1);
    await fc2.setFiles([{ name: 'a.png', mimeType: 'image/png', buffer: small }]); await x.wait('done', 1); await sleep(3500);
    check('[port] 다 올리면 미룬 다시 불러오기를 한다', (await pg.evaluate(() => window.__mtShell.state().log.length)) === 1);
    await pg.fill('[data-field=mp-text]', '남아야 하는 글'); await pg.reload();
    await pg.waitForSelector('[data-role=mp-session]', { timeout: 60000 }); await sleep(1500);
    check('[port] 페이지를 다시 불러와도 글과 올린 사진이 남는다', (await pg.inputValue('[data-field=mp-text]')) === '남아야 하는 글' && (await x.states()).join() === 'done', [await pg.inputValue('[data-field=mp-text]'), await x.states()]);
    await x.end();
  }

  // ---------- 1b. 파일: 사진과 섞어서(390·320) ----------
  const LONGDOC = '2026년 하반기 휴대폰 화면 점검 결과 정리 최종_v2.docx';
  for (const [tag, w, h] of [['file390', 390, 844], ['file320', 320, 568]]) {
    const x = await open({ tag, w, h }); const { pg } = x; await x.go(c1);
    const small = await png(pg, 640, 480), pdf = Buffer.from('%PDF-1.7\n' + '\0\xff'.repeat(50), 'latin1'), svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"><rect width="9" height="9"/></svg>');
    await x.pick([{ name: '화면.png', mimeType: 'image/png', buffer: small }]); await x.wait('done', 1);
    check('[' + tag + '] 사진만이면 사진이라고 말한다', (await pg.textContent('[data-role=mp-photo-line]')) === '사진 1장');
    await pg.route(/\/web\/upload\?/, async (r) => { await sleep(700); return r.continue(); });
    await x.pick([{ name: LONGDOC, mimeType: '', buffer: pdf }, { name: "표 & 'b' (1).pdf", mimeType: 'application/pdf', buffer: pdf }, { name: '그림.svg', mimeType: 'image/svg+xml', buffer: svg }]);
    await sleep(200); await x.shot('busy'); await x.wait('done', 4); await sleep(300); await x.shot('mixed');
    await pg.unroute(/\/web\/upload\?/);
    const m = await pg.evaluate(MEASURE), tiles = await pg.$$eval('[data-role=mp-photo]', (l) => l.map((e) => [e.dataset.doc || '', !!e.querySelector('img'), e.textContent, Math.round(e.getBoundingClientRect().height)]));
    check('[' + tag + '] 파일 칸은 그림 없이 확장자와 줄인 이름, 높이는 사진과 같다', okRow(m) && tiles.length === 4 && tiles[0][1] && tiles.slice(1).every((v) => v[0] === '1' && !v[1] && v[3] === tiles[0][3]) && /^DOCX.*…/.test(tiles[1][2]) && /^SVG/.test(tiles[3][2]), tiles);
    check('[' + tag + '] 파일이 있으면 파일이라고 말한다', (await pg.textContent('[data-role=mp-photo-line]')) === '파일 4개');
    await pg.tap('[data-doc="1"] [data-action=mp-photo-name]', { position: { x: 12, y: 26 } }); await sleep(300); await x.shot('name');
    check('[' + tag + '] 파일 칸을 누르면 온 이름이 보인다', (await x.toast()).includes(LONGDOC), await x.toast());
    if (tag === 'file390') {
      await pg.reload(); await pg.waitForSelector('[data-role=mp-session]', { timeout: 60000 }); await sleep(1500); await pg.evaluate(FAKE, { patch: {}, detail: {}, long: LONG });
      check('[' + tag + '] 다시 불러와도 파일이 파일로 남는다', (await x.states()).join() === 'done,done,done,done' && (await pg.$$eval('[data-doc="1"]', (l) => l.length)) === 3);
      await pg.fill('[data-field=mp-text]', '이것들 봐줘'); await pg.tap('[data-action=mp-send]'); await pg.waitForFunction(() => window.__sent.length === 1 && !document.querySelector('[data-role=mp-photo]'), null, { timeout: 10000 });
      const text = (await x.sent())[0].text, ps = pathsIn(text);
      check('[' + tag + '] 파일은 바이트 그대로, 제 이름과 확장자로, 경로 하나씩 간다', ps.length === 4 && ps.every((p) => fs.existsSync(p)) && ps[1].endsWith('-' + LONGDOC) && /표 _ _b_ \(1\)\.pdf$/.test(ps[2]) && ps[3].endsWith('그림.svg') && fs.readFileSync(ps[1]).equals(pdf) && fs.readFileSync(ps[2]).equals(pdf) && fs.readFileSync(ps[3]).equals(svg), text);
      // HEIC 계열(시험은 크로미움이 푸는 AVIF): JPEG로 바뀌어 사진으로. 풀지 못하는 HEIC는 까닭을 말하고 올리지 않는다
      await x.pick([{ name: 'IMG_7.HEIC', mimeType: '', buffer: Buffer.from(AVIF, 'base64') }]); await x.wait('done', 1); await pg.tap('[data-action=mp-send]'); await pg.waitForFunction(() => window.__sent.length === 2, null, { timeout: 10000 });
      const jp = pathsIn((await x.sent())[1].text)[0]; check('[' + tag + '] HEIC 계열은 JPEG로 바뀌어 간다', /IMG_7\.jpg$/.test(jp) && fs.readFileSync(jp).subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])), jp);
      let ups = 0; pg.on('request', (r) => { if (/\/web\/upload/.test(r.url())) ups++; });
      for (const [name, buffer, code, say] of [['IMG_8.HEIC', Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypheic'), Buffer.alloc(60)]), 'format', 'JPEG로 저장해'], ['빈 글.txt', Buffer.alloc(0), 'empty', '빈 파일이거나 폴더'], ['큰 파일.zip', Buffer.alloc(25 * 1024 * 1024 + 1), 'too_big', '25MB']]) {
        await x.pick([{ name, mimeType: '', buffer }]); await x.wait('fail', 1); const line = await pg.textContent('[data-role=mp-photo-line]');
        check('[' + tag + '] ' + code + ': 올리지 않고 까닭을 말한다', (await pg.getAttribute('[data-role=mp-photo]', 'data-code')) === code && line.includes(say) && !ups, [line, ups]); await pg.tap('[data-action=mp-photo-remove]'); await sleep(200);
      }
    }
    await pg.route(/\/web\/upload\?/, (r) => r.abort()); await x.pick([{ name: '회의 기록.txt', mimeType: 'text/plain', buffer: pdf }]); await pg.waitForSelector('[data-role=mp-photo][data-state=fail]', { timeout: 20000 }); await sleep(300);
    await pg.$eval('[data-role=mp-photo][data-state=fail]', (e) => e.scrollIntoView({ inline: 'center' })); await pg.waitForFunction(() => !document.querySelector('.mt-mp-toast'), null, { timeout: 15000 }).catch(() => {}); await sleep(200); await x.shot('failed');
    check('[' + tag + '] 실패한 파일이 남고 입력 줄이 화면 안', okRow(await pg.evaluate(MEASURE)) && /^파일 1개를 올리지 못했습니다/.test(await pg.textContent('[data-role=mp-photo-line]')));
    await pg.unroute(/\/web\/upload\?/); await pg.tap('[data-state=fail] [data-action=mp-photo-retry]'); await pg.waitForFunction(() => !document.querySelector('[data-role=mp-photo]:not([data-state=done])'), null, { timeout: 20000 });
    check('[' + tag + '] 실패한 파일을 다시 올린다', true); await x.end();
  }

  // ---------- 2. 가로, 키보드, 키 줄 펼침 ----------
  for (const [tag, w, h, keys] of [['land', 852, 393, false], ['landkeys', 852, 393, true], ['kb', 393, 516, false], ['kbkeys', 393, 516, true], ['landkb', 852, 260, false]]) {
    const x = await open({ tag, w, h, keys }); const { pg } = x; await x.go(c1);
    const before = await pg.evaluate(MEASURE), small = await png(pg, 640, 480);
    await x.pick([{ name: '보고서.docx', mimeType: '', buffer: Buffer.from('PK aaaaaaaaaaaa') }, ...[1, 2].map((n) => ({ name: n + '.png', mimeType: 'image/png', buffer: small }))]); await x.wait('done', 3); await sleep(500);
    const lap = await pg.$eval('[data-doc="1"]', (e) => { const r = document.createRange(); r.selectNodeContents(e.querySelector('.doc b')); const a = r.getBoundingClientRect(), b = e.querySelector('.rm svg').getBoundingClientRect(); return { a: a.toJSON(), b: b.toJSON(), over: a.right > b.left + 1 && a.top < b.bottom - 1 }; });
    check('[' + tag + '] 파일 칸의 확장자를 ✕가 가리지 않는다', lap.a.width > 0 && !lap.over, lap);
    const after = await pg.evaluate(MEASURE); await x.shot('photos');
    check('[' + tag + '] 사진 줄이 있어도 입력 줄이 화면 안이고 터미널 최소 높이가 남는다(' + after.tray + ')', okRow(before) ? okRow(after) : after.form.b <= before.form.b + 1, { before, after });
    await sleep(600); const again = await pg.evaluate(MEASURE); check('[' + tag + '] 사진 줄 자리가 오가지 않는다', again.tray === after.tray && again.form.b === after.form.b, [after.tray, again.tray]);
    await x.end();
  }

  // 여러 장이 모두 실패해도(까닭 글이 길다) 사진 줄은 한 줄 높이고 입력 줄이 화면 안이다
  for (const [tag, w, h] of [['manyfail', 360, 740], ['manyfail-kb', 320, 420]]) {
    const x = await open({ tag, w, h }); const { pg } = x; await x.go(c1);
    await pg.route(/\/web\/upload\?/, (r) => r.abort()); const small = await png(pg, 320, 240);
    await x.pick(Array.from({ length: 10 }, (_, i) => ({ name: i + '.png', mimeType: 'image/png', buffer: small }))); await x.wait('fail', 10); await sleep(500);
    const m = await pg.evaluate(MEASURE), tray = await pg.$eval('[data-role=mp-photos]', (e) => Math.round(e.getBoundingClientRect().height)); await x.shot('photos');
    check('[' + tag + '] 열 장이 모두 실패해도 입력 줄이 화면 안(' + m.tray + ', 사진 줄 ' + tray + ')', okRow(m) && tray <= 62, m); await x.end();
  }

  // ---------- 3. 보내지 못하는 세션, Android ----------
  {
    const x = await open({ tag: 'blocked', w: 393, h: 852, patch: { [c1]: { machine: { name: 'box-1', state: 'connected', cwd: 'box-1:~/x' } } } }); const { pg } = x;
    let opened = 0; pg.on('filechooser', () => opened++);
    for (const [id, why] of [[c1, 'machine'], [sh0, 'shell']]) {
      await x.go(id); await pg.tap('[data-action=mp-photo]', { force: true }); await sleep(500);
      const v = await pg.$eval('[data-action=mp-photo]', (e) => [e.dataset.off, e.getAttribute('aria-disabled')]); await x.shot(why);
      check('[blocked] ' + why + ': 흐린 단추, 누르면 까닭만', v[0] === why && v[1] === 'true' && !opened && (await x.toast()).length > 0, [v, await x.toast()]);
      await pg.evaluate(() => window.__mtMobile.open(null)); await sleep(500);
    }
    await x.end();
    const y = await open({ tag: 'android', w: 412, h: 915, ua: ANDROID }); await y.go(c1);
    await y.pg.tap('[data-action=mp-photo]'); await sleep(300); await y.shot('choice');
    const small = await png(y.pg, 320, 240);
    const cam = await y.pick([{ name: 'cam.png', mimeType: 'image/png', buffer: small }], '[data-action=mp-photo-camera]');
    check('[android] 사진 찍기는 카메라를 연다', !cam.isMultiple()); await y.wait('done', 1);
    await y.pg.tap('[data-action=mp-photo]'); await sleep(200);
    const gal = await y.pick([{ name: 'gal.png', mimeType: 'image/png', buffer: small }], '[data-action=mp-photo-gallery]');
    check('[android] 갤러리는 여럿을 고르고 사진만 받는다', gal.isMultiple() && /^image\//.test(y.accept || ''), y.accept); await y.wait('done', 2);
    await y.pg.tap('[data-action=mp-photo]'); await sleep(200);
    const doc = await y.pick([{ name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.from('a') }], '[data-action=mp-photo-file]');
    check('[android] 파일은 형식을 막지 않는다', doc.isMultiple() && !y.accept, y.accept); await y.wait('done', 3); await y.end();
  }

  // ---------- 4. 줄인 글을 눌러 다 읽기(세로·가로) ----------
  const isOpen = (pg, sel) => pg.$eval(sel, (e) => { const cs = getComputedStyle(e); return e.dataset.open === '1' && cs.whiteSpace !== 'nowrap' && e.scrollWidth <= e.clientWidth + 1; });
  for (const [tag, w, h] of [['read-port', 393, 852], ['read-land', 852, 393]]) {
    const x = await open({ tag, w, h, patch: {}, detail: { [c1]: { deliveries: queue, lastAnswer: '마지막 답 첫 줄\n' + '답이 이어진다. '.repeat(40) + '답끝' } } }); const { pg } = x; await x.go(c1); await x.shot('folded');
    await pg.tap('[data-role=mp-queue-text]'); await sleep(500);
    check('[' + tag + '] 긴 대기 글을 누르면 온 글이 줄을 바꿔 보인다', /끝표식/.test(await pg.textContent('[data-role=mp-queue-text]')) && (await isOpen(pg, '[data-role=mp-queue-text]')));
    await x.shot('queue'); const mq = await pg.evaluate(MEASURE); check('[' + tag + '] 펼쳐도 입력 줄이 화면 안이다', mq.form.inside && mq.send.hit, mq);
    await pg.tap('[data-role=mp-queue-text]', { position: { x: 20, y: 10 } }); await sleep(300); check('[' + tag + '] 다시 누르면 접힌다', (await pg.getAttribute('[data-role=mp-queue-text]', 'data-open')) === '0');
    const n0 = await pg.$$eval('[data-role=mp-queue-text]', (l) => l.length); await pg.tap('[data-action=mp-queue-all]'); await sleep(300);
    check('[' + tag + '] 넷째부터의 대기 글도 볼 수 있다', n0 === 3 && (await pg.$$eval('[data-role=mp-queue-text]', (l) => l.length)) === 5); await pg.tap('[data-action=mp-queue-all]'); await sleep(200);
    await pg.tap('[data-action=mp-info]'); await sleep(700); await x.shot('info'); // 예약은 이름 패널 안
    await pg.tap('[data-role=mp-sched-main]'); await sleep(700);
    check('[' + tag + '] 긴 예약 글을 판에서 받아 다 보인다', /예약끝/.test(await pg.textContent('[data-role=mp-sched-main]')) && (await isOpen(pg, '[data-role=mp-sched-main]')), (await pg.textContent('[data-role=mp-sched-main]')).slice(-60));
    await x.shot('sched'); await pg.tap('[data-role=mp-sched-main]', { position: { x: 20, y: 10 } });
    const info = await pg.$eval('[data-role=mp-info]', (e) => ({ text: e.textContent, wide: e.scrollWidth <= e.clientWidth + 1 }));
    check('[' + tag + '] 이름을 누르면 전체 이름과 마지막 답 전체', info.wide && info.text.includes(LONGNAME) && info.text.includes('답끝'), info.text.slice(0, 80));
    await pg.tap('[data-action=mp-info]'); await sleep(200);
    check('[' + tag + '] 펼치고 접는 누름은 보내기·취소가 되지 않는다', !(await x.acts()).length && !(await x.sent()).length, await x.acts());
    // 권한 요청: 홈 카드의 전체 보기, 세션 화면의 겹친 카드
    await pg.evaluate(() => window.__mtMobile.open(null)); await sleep(500);
    await pg.evaluate(([id, row, a, held]) => { window.__patch[id] = row; window.__detail[id] = { ask: a, row: { ask: row.ask } }; window.__rows(); window.__mt.api.emit('phone.cards', { cards: [], held: { [id]: 1 }, heldCards: { [id]: [held] } }); },
      [c1, { state: 'waiting', ask: shortAsk, line: { kind: 'ask', key: 'permission', tool: 'Bash', text: ask.summary.slice(6, 126) + '…' } }, ask, { id: 7, name: 'c1', kind: 'decide', act: 'answer', question: '붙잡힌 질문이 길게 이어진다 '.repeat(8) + '질문끝', answer: '붙잡힌 답도 길다 '.repeat(8) + '답끝', when: 'idle' }]);
    await sleep(500); await pg.tap('[data-action=mp-need-full]'); await sleep(600); await x.shot('need');
    const vis = (sel) => pg.$$eval(sel, (l) => l.map((e) => ({ t: e.textContent, ok: e.scrollWidth <= e.clientWidth + 1 && e.scrollHeight <= e.clientHeight + 2 && e.getBoundingClientRect().right <= window.innerWidth })));
    const home = await vis('[data-role=mp-need] [data-mp-choice]'); check('[' + tag + '] 홈 카드: 보기 글을 다 읽을 수 있다', home.some((b) => b.t.includes(CHOICE)) && home.every((b) => b.ok), home);
    await pg.tap('[data-role=mp-held-q]'); await sleep(200); check('[' + tag + '] 붙잡힌 답의 질문을 눌러 다 읽는다', await isOpen(pg, '[data-role=mp-held-q]'));
    await x.go(c1); await pg.tap('[data-action=mp-over-show]'); await sleep(500); await x.shot('ask');
    const over = await vis('[data-role=mp-term-ask] [data-mp-choice]'); check('[' + tag + '] 겹친 카드: 보기 글을 다 읽을 수 있다', over.some((b) => b.t.includes(CHOICE)) && over.every((b) => b.ok), over);
    await pg.tap('[data-role=mp-ask-summary]'); await sleep(200);
    check('[' + tag + '] 긴 명령을 눌러 끝까지 펼친다', (await isOpen(pg, '[data-role=mp-ask-summary]')) && /cmdend/.test(await pg.textContent('[data-role=mp-ask-summary]')));
    // 다음 요청이 왔는데 온 글을 아직 못 받았다: 앞 요청의 글이 남지 않는다
    await pg.evaluate(([id, row]) => { window.__patch[id] = { ...window.__patch[id], ask: row }; window.__rows(); }, [c1, { ...shortAsk, question: '다음 요청 질문', since: now + 1 }]); await sleep(1800);
    const nextAsk = await pg.textContent('[data-role=mp-term-ask]'); check('[' + tag + '] 요청이 바뀌면 앞 요청의 글을 보이지 않는다', nextAsk.includes('다음 요청 질문') && nextAsk.includes('node scripts/very-long') && !nextAsk.includes('Do you want to proceed'), nextAsk.slice(0, 200));
    check('[' + tag + '] 여기까지 누름이 답·되돌리기가 되지 않았다', !(await x.acts()).length, await x.acts());
    await pg.tap('[data-role=mp-term-ask] [data-mp-choice="2"]'); await sleep(300); check('[' + tag + '] 보기 단추는 그대로 답한다', (await x.acts()).join() === 'session.keys', await x.acts());
    await x.end();
  }
  }
} catch (e) { check('끝까지 돌았다', false, String(e.stack || e)); } finally {
  if (browser) await browser.close().catch(() => {}); if (sim) await sim.close();
  for (const s of (() => { try { return call('session.list'); } catch { return []; } })()) try { atrium('kill', s.name, '--yes'); } catch (e) { log('kill ' + String(e.message).slice(0, 120)); }
  for (const a of [['terminal', 'stop', '--yes'], ['backend', 'stop']]) try { atrium(...a); } catch (e) { log(a.join(' ') + ' ' + String(e.message).slice(0, 160)); }
}
fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 1));
log(results.filter((r) => r.ok).length + '/' + results.length + ' 통과');
process.exit(results.some((r) => !r.ok) ? 1 : 0);
