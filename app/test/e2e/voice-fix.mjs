// 음성 글 다듬기 창 시험(가짜 엔진 + 가짜 Anthropic API). 진짜 키·모델 없이 창의 길을 본다:
//   설정 › 음성의 다듬기 칸(키 있음·켬) → 명령줄 녹음 → 원문 확정 → 다듬은 글로 바뀜·알림·되돌리기 → 마이크로 멈춘 뒤 늦게 온 다듬기 → 녹음 중 보내기(다듬기 기다림)
// 마이크는 Chromium 가짜 장치(조용한 wav, 가짜 엔진은 소리 양으로 2초마다 확정 "seg<n>"을 낸다). 가짜 API는 이 스크립트가 띄운다(seg → Seg).
// 판: 따로 띄운 개발용 판(atrium-dev-vf, 47971, backend/.dev/vf)만. 창 원격 디버깅 9471, 가짜 API 47973.
// 실행(워크트리 뿌리): sh scripts/clean-env.sh node app/test/e2e/voice-fix.mjs <setup|pc|phone|stop>
//   phone: 휴대폰 폭 웹(짝 맺은 기기, 흉내 tailscale serve 47972)에서 셸 세션 화면의 입력칸으로 녹음 → 다듬기·알림·되돌리기, 받는 세션 문맥이 지시에 실린다, 맞는 이름은 휴대폰도 바꾼다
//   pc에서 맞는 이름 칸(저장 → 문맥 맨 앞 "맞는 표기"), 판 어휘("참고 이름"), 이번 달 다듬기 줄(호출 수·토큰·추정 금액)도 본다
// 결과는 experiments/voice-fix/(저장소 밖)
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { execFileSync } from 'node:child_process';

const WHAT = process.argv[2] || 'setup';
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev');
const ROOT = path.join(DEV, 'vf');
const OUT = path.join(REPO, 'experiments', 'voice-fix');
const WAV = path.join(OUT, 'quiet.wav');
const PORT = '47971', API = 47973;
const FAKE_ENGINE = path.join(REPO, 'backend', 'test', 'fixtures', 'fake-voice-engine.mjs');
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_)/.test(k)) delete process.env[k];
process.env.MT_E2E_OUT = path.relative(path.join(REPO, 'experiments'), OUT);
const FAKE_KEY = ['fake', 'voice', 'fix', 'dev', 'board'].join('-'); // 가짜 API만 받는 시험 값
const ENV = {
  ATRIUM_TERMINAL_SESSION: 'atrium-dev-vf', ATRIUM_HERDR_SESSION: 'atrium-dev-vf', ATRIUM_PORT: PORT,
  ATRIUM_DATA_DIR: path.join(ROOT, 'data'), ATRIUM_APP_USERDATA: path.join(ROOT, 'app'),
  ATRIUM_CLAUDE_PROJECTS: path.join(ROOT, 'convos'), ATRIUM_CLAUDE_DESKTOP: 'none', ATRIUM_TEST_PREFIX: 'vf-none-',
  ATRIUM_VOICE_ENGINE: FAKE_ENGINE, ATRIUM_VOICE_FIX_URL: 'http://127.0.0.1:' + API + '/v1/messages',
  ANTHROPIC_API_KEY: FAKE_KEY,
  ATRIUM_TAILSCALE: path.join(REPO, 'app', 'test', 'e2e', 'p49-fake-tailscale.mjs'), P49_FAKE_TS_PORT: PORT,
  ATRIUM_WEB_HOSTS: 'pc.example.ts.net:47972,localhost:47972',
};
const SIM = 47972;
const WS = path.join(ROOT, 'ws');
const SH = 'vf-sh';
Object.assign(process.env, ENV);
fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(ENV.ATRIUM_CLAUDE_PROJECTS, { recursive: true });
const { logger, sleep, launch, closeApp } = await import('./harness.mjs');
const { assertTestBoard } = await import('./p9-guard.mjs');
assertTestBoard(ENV, { root: DEV });
const log = logger('vf-' + WHAT);
const atrium = (...a) => execFileSync(process.execPath, [path.join(REPO, 'backend', 'bin', 'atrium.mjs'), '--dev', ...a], { encoding: 'utf8', env: process.env, timeout: 120000 });
const call = (m, p = {}) => JSON.parse(atrium('--json', 'call', m, JSON.stringify(p)));
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); log((ok ? 'PASS ' : 'FAIL ') + name + (detail ? ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 1200) : '')); };
const backendLog = () => { try { return fs.readFileSync(path.join(ROOT, 'data', 'logs', 'backend.log'), 'utf8'); } catch { return ''; } };
const shotTo = (pg, name) => pg.screenshot({ path: path.join(OUT, name + '.png') }).catch(() => {});
async function until(fn, ms, step = 100) { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) return null; await sleep(step); } }

// 조용한 wav(48kHz 16비트 한 채널 3초)
function quietWav() {
  const n = 48000 * 3, data = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) data.writeInt16LE(Math.round(Math.sin(i / 20) * 300), i * 2);
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVE', 8); h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(48000, 24); h.writeUInt32LE(96000, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(data.length, 40);
  fs.writeFileSync(WAV, Buffer.concat([h, data]));
}
// 가짜 Anthropic API: seg → Seg. delay는 바꿀 수 있다
const api = { delay: 300, calls: 0, keys: new Set(), bodies: [] };
function fakeApi() {
  const srv = http.createServer((req, res) => {
    let raw = ''; req.on('data', (d) => { raw += d; });
    req.on('end', async () => {
      api.calls++; api.keys.add(req.headers['x-api-key']);
      const b = JSON.parse(raw || '{}');
      api.bodies.push(b);
      const input = (b.messages[0].content.match(/<input>([\s\S]*)<\/input>/) || [])[1] || '';
      await sleep(api.delay);
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ content: [{ type: 'text', text: '<output>' + input.replace(/seg/g, 'Seg') + '</output>' }], stop_reason: 'end_turn', usage: { input_tokens: 900, output_tokens: 12 } }));
    });
  });
  return new Promise((r) => srv.listen(API, '127.0.0.1', () => r(srv)));
}

const barState = (pg) => pg.evaluate(() => {
  const ta = document.querySelector('[data-role="command"]');
  const btn = document.querySelector('.mt-cmd [data-action="voice"]');
  const toasts = [...document.querySelectorAll('[data-role="toast"]')].map((x) => x.textContent);
  return { value: ta.value, state: btn && btn.dataset.state, toasts };
});

async function pc() {
  quietWav();
  const srv = await fakeApi();
  const { app, page } = await launch({ log, env: { ...ENV }, args: ['--remote-debugging-port=9471', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling', '--use-fake-device-for-media-stream', '--use-file-for-fake-audio-capture=' + WAV] });
  try {
    await app.evaluate(({ BrowserWindow, screen }) => { const w = BrowserWindow.getAllWindows()[0]; const left = Math.min(...screen.getAllDisplays().map((d) => d.bounds.x)); w.setPosition(left - w.getBounds().width - 200, 40); });
    await page.setViewportSize({ width: 1400, height: 900 }).catch(() => {});
    await sleep(2000);
    // (1) 설정 › 음성: 다듬기 칸(기본 끔, 키 있음이면 켤 수 있음) → 켬
    call('settings.set', { key: 'voiceFix', value: false });
    await page.click('[data-action="settings-open"]');
    await page.click('[data-tab="voice"]');
    const row = await until(() => page.$('[data-role="voice-fix-state"]'), 10000);
    const r0 = row && await page.$eval('[data-role="voice-fix-state"]', (el) => ({ on: el.dataset.on, key: el.dataset.key, disabled: el.querySelector('input').disabled }));
    check('설정 › 음성: 다듬기 칸이 기본 끔이고 키가 있으면 켤 수 있다', r0 && r0.on === '0' && r0.key === '1' && !r0.disabled, r0);
    await page.click('[data-role="voice-fix-state"] input');
    const on = await until(() => call('settings.get').settings.voiceFix === true, 5000, 200);
    check('칸을 누르면 voiceFix가 켜진다', on);
    await page.click('[data-role="voice-fix"] [data-action="set-info"]').catch(() => {});
    await sleep(300);
    await page.screenshot({ path: path.join(OUT, 'pc-0-settings.png') });
    const note = await page.$eval('[data-role="settings"]', (el) => el.textContent).catch(() => '');
    check('안내: 글과 짧은 문맥(맞는 이름·판이 아는 이름·세션·용어)이 간다, 소리는 안 간다, 키', /Anthropic/.test(note) && /(sessions|세션)/.test(note) && /(Audio is not sent|소리는 보내지)/.test(note) && /ANTHROPIC_API_KEY/.test(note));
    // 맞는 이름 칸: 고치면 저장 단추가 살고, 누르면 판 설정 voiceTerms에 든다
    call('settings.set', { key: 'voiceTerms', value: '' });
    await until(() => page.$('[data-field="setting-voiceTerms"]'), 5000);
    const saveOff = await page.$eval('[data-action="voice-terms-save"]', (b) => b.disabled);
    await page.fill('[data-field="setting-voiceTerms"]', 'Tailscale\nOh My OpenAgent, Tailscale');
    const hintN = await page.$eval('[data-role="voice-terms"]', (el) => el.textContent);
    await page.click('[data-action="voice-terms-save"]');
    const savedTerms = await until(() => call('settings.get').settings.voiceTerms === 'Tailscale\nOh My OpenAgent, Tailscale', 5000, 200);
    check('맞는 이름 칸: 고치면 저장 단추가 살고 저장하면 voiceTerms(이름 수 2)', saveOff && savedTerms && /(2개|2 now)/.test(hintN), { saveOff, hintN: hintN.slice(0, 160) });
    const usage0 = call('voice.status').fix.usage;
    check('이번 달 줄: voice.status fix.usage(이번 달, 추정·확인 날짜. 앞 실행 값이 남아 있을 수 있다)', usage0 && Number.isInteger(usage0.n) && usage0.estimate === true && /^\d{4}-\d{2}-\d{2}$/.test(usage0.priceChecked), usage0);
    await page.screenshot({ path: path.join(OUT, 'pc-0b-names.png') });
    for (let i = 0; i < 5 && (await page.$('.mt-modal-bg')); i++) { // 설정 창 닫기(초점 자리에 따라 Escape가 한 번에 안 닫힐 수 있다)
      await page.keyboard.press('Escape'); await sleep(300);
      if (await page.$('.mt-modal-bg')) await page.mouse.click(5, 5).catch(() => {});
      await sleep(300);
    }

    const field = '[data-role="command"]';
    const btn = '.mt-cmd [data-action="voice"]';
    const clear = async () => { await page.click(field); await page.keyboard.press('Control+A'); await page.keyboard.press('Delete'); };

    // (2) 녹음 → 원문 확정 → 다듬은 글로 바뀜 → 알림·되돌리기
    await clear();
    await page.click(btn);
    const raw = await until(async () => { const s = await barState(page); return /seg0/.test(s.value) ? s : null; }, 20000);
    check('원문 확정 글이 먼저 들어간다', !!raw, raw);
    const fixed = await until(async () => { const s = await barState(page); return /Seg0/.test(s.value) ? s : null; }, 8000);
    check('다듬은 글로 바뀐다(Seg0)', !!fixed, fixed);
    await shotTo(page, 'pc-1-fixed');
    const toast = fixed && fixed.toasts.find((x) => /seg0 → Seg0/.test(x));
    check('알림에 바뀐 낱말과 되돌리기', !!toast && !!(await page.$('[data-role="toast"] [data-action="toast-action"]')), fixed && fixed.toasts);
    await page.click(btn); // 멈춤
    await until(async () => (await barState(page)).state === 'idle', 15000);
    const before = (await barState(page)).value;
    await page.click('[data-role="toast"] [data-action="toast-action"]');
    const undone = await until(async () => { const s = await barState(page); return !/Seg0/.test(s.value) && /seg0/.test(s.value) ? s : null; }, 3000);
    check('되돌리기 한 번으로 원문', !!undone, { before, after: undone && undone.value });
    await shotTo(page, 'pc-2-undone');

    // (3) 마이크로 멈추면 곧바로 끝나고, 늦게 온 다듬기도 받는다
    await clear();
    api.delay = 1500;
    await page.click(btn);
    await until(async () => /seg0/.test((await barState(page)).value), 20000);
    // 창 안에서 잰다: 단추를 누른 때 → 단추가 idle이 된 때
    await page.evaluate(() => { const b = document.querySelector('.mt-cmd [data-action="voice"]'); window.__vfIdleAt = 0; const mo = new MutationObserver(() => { if (b.dataset.state === 'idle' && !window.__vfIdleAt) window.__vfIdleAt = performance.now(); }); mo.observe(b, { attributes: true }); b.addEventListener('click', () => { window.__vfClickAt = performance.now(); }, { once: true, capture: true }); });
    await page.click(btn);
    const idle = await until(async () => (await barState(page)).state === 'idle', 15000, 50);
    const stopMs = Math.round(await page.evaluate(() => window.__vfIdleAt - window.__vfClickAt));
    const late = await until(async () => { const s = await barState(page); return /Seg0/.test(s.value) ? s : null; }, 6000);
    check('마이크로 멈추면 다듬기를 기다리지 않는다', idle && stopMs < 1400, { stopMs });
    check('멈춘 뒤 늦게 온 다듬기도 넣는다', !!late, late);

    // (4) 사람이 고친 토막은 덮지 않는다
    await clear();
    api.delay = 1500;
    await page.click(btn);
    await until(async () => /seg0/.test((await barState(page)).value), 20000);
    await page.click(btn);
    await until(async () => (await barState(page)).state === 'idle', 15000, 50);
    await page.focus(field); await page.keyboard.press('Control+End'); await page.keyboard.press('Backspace'); await page.keyboard.type('X');
    const edited = (await barState(page)).value;
    await sleep(2500);
    const after = (await barState(page)).value;
    check('사람이 고친 토막은 다듬기가 덮지 않는다', after === edited && !/Seg/.test(after), { edited, after });

    // (5) 녹음 중 보내기(Enter): 마지막 확정 글만 받고 다듬기는 기다리지 않는다(걸리는 때는 voice-enter.mjs가 잰다). 끝 줄에 들은 글은 없다
    await clear();
    api.delay = 400;
    await page.click(btn);
    await until(async () => /seg0/.test((await barState(page)).value), 20000);
    await page.focus(field);
    await page.keyboard.press('Enter');
    await until(async () => (await barState(page)).state === 'idle', 15000, 50);
    await sleep(800);
    const endLine = backendLog().split('\n').filter((l) => / end send /.test(l)).pop() || '';
    check('녹음 중 보내기: 까닭이 send인 끝 줄이 남고 들은 글은 없다', / end send /.test(endLine) && !/seg|Seg/.test(endLine), endLine.slice(-200));
    check('키는 가짜 API 머리로만 갔다(로그에 키 없음)', api.keys.has(ENV.ANTHROPIC_API_KEY) && !backendLog().includes(ENV.ANTHROPIC_API_KEY));
    await shotTo(page, 'pc-3-after-send');

    // (6) 문맥: 맞는 이름이 맨 앞, 판 어휘(런처·하네스·모델)는 "참고 이름" 줄. 비밀·경로는 없다
    const ctx6 = (api.bodies.map((b) => b.messages[0].content).find((c) => /<context>/.test(c)) || '').replace(/[\s\S]*<context>\n/, '').replace(/\n<\/context>[\s\S]*/, '');
    const lines6 = ctx6.split('\n');
    check('문맥 맨 앞에 맞는 이름(같은 이름은 한 번)', /^(맞는 표기|Correct spellings): Tailscale, Oh My OpenAgent$/.test(lines6[0]), ctx6.slice(0, 400));
    const ref6 = lines6.find((l) => /^(참고 이름|Reference names): /.test(l)) || '';
    check('판 어휘: Atrium·런처(Claude Code)·Claude 모델 이름이 참고 이름 줄에, 경로·키 없음', /Atrium/.test(ref6) && /Claude Code/.test(ref6) && /Claude (Fable|Opus|Sonnet|Haiku) \d/.test(ref6) && !/[A-Za-z]:[\\/]/.test(ctx6) && !ctx6.includes(ENV.ANTHROPIC_API_KEY), ref6.slice(0, 300));
    // (7) 이번 달 다듬기 줄: 가짜 API가 준 토큰만큼 늘고 설정 › 음성에 보인다
    const usage1 = call('voice.status').fix.usage;
    check('이번 달 사용량이 호출 수·토큰만큼 늘었다', usage1 && usage1.n - usage0.n === api.calls && usage1.in - usage0.in === 900 * api.calls && usage1.out - usage0.out === 12 * api.calls && usage1.usd > usage0.usd, { usage0, usage1, calls: api.calls });
    await page.click('[data-action="settings-open"]');
    await page.click('[data-tab="voice"]');
    const uRow = await until(() => page.$('[data-role="voice-fix-usage-now"]'), 8000);
    const uText = uRow ? await uRow.textContent() : '';
    check('설정 › 음성에 이번 달 줄(횟수·토큰·추정 금액)', uRow && uText.includes(String(usage1.n)) && uText.includes(usage1.in.toLocaleString('en-US')) && /\$0\.\d+/.test(uText), uText);
    await page.$eval('[data-role="voice-fix-usage"]', (el) => el.scrollIntoView()).catch(() => {});
    await shotTo(page, 'pc-4-usage');
    call('settings.set', { key: 'voiceTerms', value: '' });
  } finally {
    await closeApp(app);
    srv.close();
  }
}

async function phone() {
  quietWav();
  const srv = await fakeApi();
  call('settings.set', { key: 'voiceFix', value: true });
  const pw = await import('playwright');
  const toUrl = (p) => 'file:///' + p.replace(/\\/g, '/');
  const L = await import('./p59-lib.mjs');
  const { startTsSim } = await import(toUrl(path.join(REPO, 'backend', 'tools', 'ts-sim-proxy.mjs')));
  const sim = startTsSim({ listen: SIM, target: Number(PORT), name: L.NAME, login: L.LOGIN, keepOrigin: true }); sim.cfg.ip = L.LAPTOP_A;
  await sim.ready;
  const pwDir = path.join(process.env.LOCALAPPDATA || '', 'ms-playwright');
  const chromeExe = (() => { try { return fs.readdirSync(pwDir).filter((x) => /^chromium-\d+$/.test(x)).sort().reverse().map((x) => path.join(pwDir, x, 'chrome-win64', 'chrome.exe')).find((f) => fs.existsSync(f)); } catch { return null; } })();
  const browser = await pw.chromium.launch({ headless: true, ...(chromeExe ? { executablePath: chromeExe } : {}), args: ['--use-fake-device-for-media-stream', '--use-file-for-fake-audio-capture=' + WAV, '--use-fake-ui-for-media-stream'] });
  try {
    const ctx = await browser.newContext({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1', locale: 'ko-KR', reducedMotion: 'reduce' });
    await ctx.grantPermissions(['microphone'], { origin: 'http://localhost:' + SIM });
    const pg = await ctx.newPage();
    pg.on('pageerror', (e) => log('[phone pageerror] ' + e.message));
    await pg.goto('http://localhost:' + SIM + '/');
    await pg.waitForSelector('[data-role=pair]', { timeout: 30000 });
    await pg.fill('[data-field=pair-code]', call('device.code').code);
    await pg.click('[data-action=pair-submit]');
    await pg.waitForFunction(() => window.__mt && window.__mt.api && window.__mt.api.conn.phase === 'open' && window.__mtMobile, null, { timeout: 60000 });
    await sleep(1500);
    const sid = call('session.list').find((s) => s.name === SH).sessionId;
    await pg.evaluate((x) => window.__mtMobile.open(x), sid);
    await pg.waitForSelector('[data-role=mp-input] [data-action=voice]', { timeout: 20000 });
    await sleep(800);
    const st = () => pg.evaluate(() => { const ta = document.querySelector('[data-role=mp-input] textarea'); const b = document.querySelector('[data-role=mp-input] [data-action=voice]'); return { value: ta.value, state: b.dataset.state, toasts: [...document.querySelectorAll('.mt-mp-toast, .mt-toast')].map((x) => x.textContent) }; });
    // 휴대폰은 다듬기 칸을 바꾸지 못한다(상태만)
    let denied = null;
    try { await pg.evaluate(() => window.__mt.api.call('settings.set', { key: 'voiceFix', value: false })); } catch (e) { denied = String(e && (e.code || e.message)); }
    if (!denied) denied = await pg.evaluate(() => window.__mt.api.call('settings.set', { key: 'voiceFix', value: false }).then(() => null, (e) => String(e.code || e.message)));
    check('[phone] 휴대폰은 다듬기 켜고 끄기를 못 한다', denied && /forbidden|only the board on this PC/.test(denied) && call('settings.get').settings.voiceFix === true, denied);
    const namesOk = await pg.evaluate(() => window.__mt.api.call('settings.set', { key: 'voiceTerms', value: 'Tailscale' }).then(() => 'ok', (e) => String(e.code || e.message)));
    check('[phone] 맞는 이름은 휴대폰도 바꾼다', namesOk === 'ok' && call('settings.get').settings.voiceTerms === 'Tailscale', namesOk);
    await pg.tap('[data-role=mp-input] [data-action=voice]');
    const raw = await until(async () => { const s = await st(); return /seg0/.test(s.value) ? s : null; }, 20000);
    check('[phone] 원문 확정 글이 입력칸에', !!raw, raw);
    const fixed = await until(async () => { const s = await st(); return /Seg0/.test(s.value) ? s : null; }, 8000);
    check('[phone] 다듬은 글로 바뀌고 알림에 되돌리기', !!fixed && fixed.toasts.some((x) => /seg0 → Seg0/.test(x)), fixed);
    await pg.screenshot({ path: path.join(OUT, 'phone-1-fixed.png') });
    await pg.tap('[data-role=mp-input] [data-action=voice]');
    await until(async () => (await st()).state === 'idle', 15000);
    await pg.tap('[data-action="toast-action"]');
    const undone = await until(async () => { const s = await st(); return !/Seg0/.test(s.value) && /seg0/.test(s.value) ? s : null; }, 3000);
    check('[phone] 되돌리기 한 번으로 원문', !!undone, undone);
    await pg.screenshot({ path: path.join(OUT, 'phone-2-undone.png') });
    const ctxBody = api.bodies.map((b) => b.messages[0].content).find((c) => /<context>/.test(c)) || '';
    check('[phone] 받는 세션 문맥(세션 이름)이 지시에 실린다, 휴대폰에서 적은 맞는 이름도', ctxBody.includes(SH) && /(맞는 표기|Correct spellings): Tailscale/.test(ctxBody), ctxBody.slice(0, 300));
    call('settings.set', { key: 'voiceTerms', value: '' });
    await ctx.close();
  } finally { await browser.close().catch(() => {}); await sim.close?.(); srv.close(); }
}

if (WHAT === 'setup') {
  log(atrium('backend', 'start').trim().slice(0, 300));
  fs.mkdirSync(WS, { recursive: true });
  if (!call('session.list').find((s) => s.name === SH)) log(atrium('--json', 'spawn', WS, '--name', SH, '--kind', 'shell').slice(0, 200));
}
else if (WHAT === 'phone') await phone();
else if (WHAT === 'pc') await pc();
else if (WHAT === 'stop') { try { log(atrium('terminal', 'stop', '--yes')); } catch (e) { log(String(e.message).slice(0, 200)); } try { log(atrium('backend', 'stop')); } catch (e) { log(String(e.message).slice(0, 200)); } }
fs.writeFileSync(path.join(OUT, 'result-' + WHAT + '.json'), JSON.stringify(results, null, 2));
const bad = results.filter((r) => !r.ok);
log(bad.length ? 'FAIL ' + bad.length + '/' + results.length : 'ALL PASS ' + results.length);
process.exit(bad.length ? 1 : 0);
