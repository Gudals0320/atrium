// P165 창 시험: 음성 입력(마이크 단추 → 판 백엔드 → 이 PC의 로컬 전사 엔진(Cohere Transcribe 2) → 입력칸 → 검토 → 세션에 보냄).
// 마이크는 Chromium 가짜 장치(--use-fake-device-for-media-stream --use-file-for-fake-audio-capture=<wav>)로 흉내 낸다. 파일은 되풀이된다.
// 소리 파일은 git 밖 experiments/voice-local/ko.wav(48kHz 16비트 한 채널, Windows 한국어 음성 합성: "오늘 날씨가 좋네요. 이 메시지를 받았다고 답해 주세요.").
// 엔진: 개발용 판의 데이터 폴더에 설치한 엔진(설정 › 음성), 또는 부를 때 준 ATRIUM_VOICE_PYTHON·ATRIUM_VOICE_HF_HOME(이미 받아 둔 환경·가중치, 경로는 코드에 없다).
//   fail은 가짜 엔진(backend/test/fixtures/fake-voice-engine.mjs)으로 실패 길을 본다.
// 판: 따로 띄운 개발용 판(atrium-dev-vl, 47961, backend/.dev)만 쓴다. 창의 원격 디버깅 포트 9461, 휴대폰 흉내 프록시 47962. 한 번에 한 창만(메모리).
// 실행: sh scripts/clean-env.sh node app/test/e2e/p165-voice.mjs <setup|pc|phone|fail|stop> [ATRIUM_VOICE_PYTHON=… ATRIUM_VOICE_HF_HOME=…]
//   pc: 명령줄 녹음(모델 준비 → 흐린 글 → 확정, 냉시작·재사용 지연), 멈춘 뒤 손으로 @태그를 붙여 haiku 세션에 보냄, 녹음 중 태그를 넣고 Enter(마지막 확정 → 보냄)
//   phone: 휴대폰 폭 웹(짝 맺은 기기, 흉내 tailscale serve)에서 iPhone Safari·Android Chrome 흉내로 녹음 → 입력칸에서 고침 → 보냄
//   fail: 확정을 못 받은 채 Enter(보내지 않고 초안 둠), 기다림 취소, 엔진이 죽음, 연결 끊김, 휴대폰 마이크 거부
// 결과는 워크트리의 experiments/voice-local/(저장소 밖).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { labDir } from './lib/lab.mjs';

const WHAT = process.argv[2] || 'setup';
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev');
const OUT = path.join(REPO, 'experiments', 'voice-local');
const CONVOS = path.join(OUT, 'convos');
const WAV = path.join(OUT, 'ko.wav');
const DIR = labDir('mtask-vl-a');
const NAME = 'vl-w';
const PORT = '47961', SIM = 47962;
const VOICE_ENV = Object.fromEntries(['ATRIUM_VOICE_PYTHON', 'ATRIUM_VOICE_HF_HOME'].filter((k) => process.env[k]).map((k) => [k, process.env[k]])); // 부를 때 준 엔진 환경(지우기 전에 받아 둔다)
const FAKE_ENGINE = path.join(REPO, 'backend', 'test', 'fixtures', 'fake-voice-engine.mjs');
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_)/.test(k)) delete process.env[k];
process.env.MT_E2E_OUT = path.relative(path.join(REPO, 'experiments'), OUT);
const L = await import('./p59-lib.mjs');
const ENV = {
  ATRIUM_TERMINAL_SESSION: 'atrium-dev-vl', ATRIUM_HERDR_SESSION: 'atrium-dev-vl', ATRIUM_PORT: PORT,
  ATRIUM_DATA_DIR: path.join(DEV, 'data'), ATRIUM_APP_USERDATA: path.join(DEV, 'app'),
  ATRIUM_CLAUDE_PROJECTS: CONVOS, ATRIUM_CLAUDE_DESKTOP: 'none', ATRIUM_TEST_PREFIX: 'vl-none-',
  ATRIUM_TAILSCALE: path.join(REPO, 'app', 'test', 'e2e', 'p49-fake-tailscale.mjs'), P49_FAKE_TS_PORT: PORT,
  ATRIUM_WEB_HOSTS: `${L.NAME}:${SIM},localhost:${SIM}`,
  ...VOICE_ENV,
};
Object.assign(process.env, ENV);
fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(CONVOS, { recursive: true });
const { logger, sleep, launch, closeApp } = await import('./harness.mjs');
const { assertTestBoard } = await import('./p9-guard.mjs');
assertTestBoard(ENV, { root: DEV });

const log = logger(`vl-${WHAT}`);
const atrium = (...a) => execFileSync(process.execPath, [path.join(REPO, 'backend', 'bin', 'atrium.mjs'), '--dev', ...a], { encoding: 'utf8', env: process.env, timeout: 120000 });
const call = (m, p = {}) => JSON.parse(atrium('--json', 'call', m, JSON.stringify(p)));
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 1600)}` : ''}`); };
const AWAKE = ['--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'];
const MIC = ['--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${WAV}`];
const backendLog = () => { try { return fs.readFileSync(path.join(DEV, 'data', 'logs', 'backend.log'), 'utf8'); } catch { return ''; } };
const shotTo = (pg, name, clip) => pg.screenshot({ path: path.join(OUT, `${name}.png`), ...(clip ? { clip } : {}) }).catch((e) => log(`스크린숏 실패 ${name} ${e.message.slice(0, 80)}`));
async function awayWin(app) { return app.evaluate(({ BrowserWindow, screen }) => { const w = BrowserWindow.getAllWindows()[0]; if (!w) return null; const ds = screen.getAllDisplays(); const left = Math.min(...ds.map((d) => d.bounds.x)); const b = w.getBounds(); w.setPosition(left - b.width - 200, 40); return w.getBounds(); }).catch((e) => ({ err: e.message })); }
async function winSize(app, page, width, height) {
  await app.evaluate(({ BrowserWindow }, [w, h]) => { const win = BrowserWindow.getAllWindows()[0]; win.setContentSize(w, h); }, [width, height]).catch(() => {});
  await page.setViewportSize({ width, height }).catch(() => {});
  await sleep(700);
}
const sess = () => call('session.list').find((s) => s.name === NAME);
const stateOf = () => { const s = sess(); return s ? s.state : null; };
async function until(fn, ms, step = 1000) { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) return null; await sleep(step); } }

async function setupBoard() {
  if (!fs.existsSync(WAV)) throw new Error(`소리 파일이 없다: ${WAV}`);
  fs.mkdirSync(DIR, { recursive: true });
  log(atrium('backend', 'start').trim().slice(0, 300));
  if (!sess()) log(atrium('--json', 'spawn', DIR, '--name', NAME, '--model', 'haiku').slice(0, 200));
  const st = await until(() => { const s = stateOf(); return s === 'ready' || s === 'trust_wait' ? s : null; }, 90000, 1500);
  log(`세션 상태 ${st}`);
  if (st === 'trust_wait') fs.writeFileSync(path.join(OUT, 'need-trust.txt'), `${NAME} (${DIR}) 신뢰 질문이 떴다. 개발용 판(47961)에서 사람이 한 번 답해야 한다\n`);
  const vs = call('voice.status');
  check('준비: 음성 엔진이 있다(설치 또는 ATRIUM_VOICE_PYTHON)', vs.installed, { source: vs.source, models: vs.models, device: vs.device, gpu: vs.gpu });
  check('준비: haiku 세션이 ready', st === 'ready', st);
}

// 창의 명령줄 상태
const barState = (pg) => pg.evaluate(() => {
  const ta = document.querySelector('[data-role="command"]');
  const btn = document.querySelector('.mt-cmd [data-action="voice"]');
  const field = document.querySelector('.mt-cmd-field');
  const live = [...document.querySelectorAll('.mt-cmd-mirror .mt-cmd-live')].map((x) => x.textContent).join('');
  const liveColor = (() => { const x = document.querySelector('.mt-cmd-mirror .mt-cmd-live'); return x ? getComputedStyle(x).color : null; })();
  return { value: ta.value, state: btn && btn.dataset.state, voice: field && field.dataset.voice, live, liveColor, taColor: getComputedStyle(ta).color, dot: !!document.querySelector('.mt-cmd .mt-voice-dot'), caret: [ta.selectionStart, ta.selectionEnd], focused: document.activeElement === ta };
});

const timings = {};
async function pc() {
  const { app, page } = await launch({ log, env: { ...ENV }, args: ['--remote-debugging-port=9461', ...AWAKE, ...MIC] });
  try {
    await awayWin(app);
    await winSize(app, page, 1584, 921);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await sleep(2500);
    const field = '[data-role="command"]';
    const clear = async () => { await page.click(field); await page.keyboard.press('Control+A'); await page.keyboard.press('Delete'); };
    const btn = '.mt-cmd [data-action="voice"]';
    const box = await page.$eval('.mt-cmd', (el) => { const r = el.getBoundingClientRect(); return { x: r.left - 20, y: r.top - 60, width: r.width + 40, height: r.height + 80 }; });

    // (1) 녹음: 흐린 글 → 확정
    await clear();
    const b0 = await barState(page);
    check('마이크 단추가 명령줄 왼쪽(마크 다음, 글칸 앞)에 있다', await page.evaluate(() => { const c = document.querySelector('.mt-cmd'); const kids = [...c.children]; const m = kids.findIndex((x) => x.classList.contains('mt-mark')), v = kids.findIndex((x) => x.dataset.action === 'voice'), f = kids.findIndex((x) => x.classList.contains('mt-cmd-field')); return m >= 0 && v === m + 1 && f === v + 1; }), b0);
    await shotTo(page, 'pc-0-idle', box);
    const eng0 = call('voice.status').engine;
    log(`엔진 상태(창이 뜬 뒤, 미리 불러오기 voice.warm): ${JSON.stringify(eng0)}`);
    const t0 = Date.now();
    await page.click(btn);
    const lis = await until(async () => { const s = await barState(page); return s.state === 'listening' ? s : null; }, 10000, 100);
    check('누르면 연결 중 → 듣는 중(빨간 점 고정 표시, 모델 준비 중에도 녹음은 바로)', lis && lis.dot && lis.voice === '1', { ms: Date.now() - t0, lis });
    const firstText = await until(async () => { const s = await barState(page); return s.value ? { ...s, ms: Date.now() - t0 } : null; }, 90000, 100);
    timings.firstTextMs = firstText && firstText.ms; timings.engineAtClick = eng0 && eng0.phase;
    check('말하는 동안 글이 실시간으로 찍힌다', !!firstText, firstText);
    const liveShot = await until(async () => { const s = await barState(page); return s.live ? s : null; }, 15000, 80);
    if (liveShot) await shotTo(page, 'pc-1-listening-interim', box);
    check('미확정 글은 흐리게(겹이 그리고 textarea 글자는 투명)', liveShot && liveShot.live && /rgba\(0, 0, 0, 0\)|transparent/.test(liveShot.taColor), liveShot);
    const got = await until(async () => { const s = await barState(page); return /답해\s?주세요/.test(s.value) && !s.live ? s : null; }, 40000, 200);
    timings.firstFinalMs = got ? Date.now() - t0 : null;
    check('확정 글: 한국어 문장이 들어간다', got && /날씨/.test(got.value) && /받았다고/.test(got.value), got);
    await shotTo(page, 'pc-2-listening-final', box);
    const tStop = Date.now();
    await page.click(btn);
    const idle = await until(async () => { const s = await barState(page); return s.state === 'idle' ? s : null; }, 30000, 100);
    timings.stopToIdleMs = idle ? Date.now() - tStop : null;
    check('다시 누르면 끝(흐린 글 없음, 글자는 다시 textarea가 그림)', idle && !idle.live && !idle.voice && !idle.dot, idle);
    await shotTo(page, 'pc-3-stopped', box);

    // (2) 멈춘 뒤 손으로 @태그를 붙여 haiku 세션에 보낸다
    const spoken = idle.value.trim();
    await page.focus(field);
    await page.keyboard.press('Control+Home');
    await page.keyboard.insertText(`@${NAME} `);
    await page.keyboard.press('Control+End');
    await sleep(300);
    const tagged = await barState(page);
    check('손으로 붙인 @태그가 받는 세션이 된다', tagged.value === `@${NAME} ${spoken}` && (await page.$(`.mt-cmd-to-chip[data-to="${NAME}"]`)), tagged.value);
    await shotTo(page, 'pc-4-tagged', box);
    await page.keyboard.press('Enter');
    const d = await until(() => call('delivery.list', { limit: 5 }).find((x) => x.name === NAME && /날씨/.test(x.text || '')), 15000, 1000);
    check('haiku 세션에 들은 글이 간다', !!d, d && { status: d.status, text: d.text });
    const ans = await until(() => { try { const t = atrium('screen', NAME, '--text'); return /받았|received/i.test(t.split('답해 주세요').pop() || '') ? t : null; } catch { return null; } }, 120000, 3000);
    check('haiku 세션이 답한다', !!ans, ans ? ans.split('\n').filter((l) => l.trim()).slice(-6) : null);
    await shotTo(page, 'pc-5-answer');
    await until(() => stateOf() === 'ready', 60000, 1500);

    // (3) 녹음 중 손으로 앞에 태그를 넣고 Enter: 녹음을 끝내고 남은 확정 글을 받은 뒤 보낸다
    await clear();
    const tWarm = Date.now();
    await page.click(btn);
    const warmText = await until(async () => { const s = await barState(page); return s.value.length > 4 ? s : null; }, 30000, 100);
    timings.warmFirstTextMs = warmText ? Date.now() - tWarm : null;
    await page.focus(field);
    await page.keyboard.press('Control+Home');
    await page.keyboard.insertText(`@${NAME} `);
    await page.keyboard.press('Control+End');
    await sleep(1500);
    const mid = await barState(page);
    check('녹음 중 손으로 넣은 태그가 깨지지 않고 들은 글은 그 뒤로 이어진다', mid.value.startsWith(`@${NAME} `) && mid.state === 'listening' && mid.value.length > NAME.length + 6, mid.value);
    await shotTo(page, 'pc-6-tag-while-listening', box);
    const tEnter = Date.now();
    await page.keyboard.press('Enter');
    const sent = await until(async () => { const s = await barState(page); return /^(@\S+ )?$/.test(s.value) && s.state === 'idle' ? { ...s, ms: Date.now() - tEnter } : null; }, 35000, 50); // 보낸 뒤 앱이 태그를 저절로 다시 넣을 수 있다(autoTag)
    timings.enterToSentMs = sent && sent.ms;
    check('녹음 중 Enter: 마지막 확정 글을 받은 뒤 보내고 입력칸을 비운다', sent && sent.state === 'idle', sent);
    const d2 = await until(() => call('delivery.list', { limit: 5 }).find((x) => x.name === NAME && x.deliveryId !== d.deliveryId && /오늘|날씨|메시지|받았/.test(x.text || '')), 15000, 1000);
    check('Enter로 보낸 글이 태그 세션에 간다', !!d2, d2 && { text: d2.text });
    await sleep(1500);
    const after = await barState(page);
    check('보낸 뒤 들은 글이 다시 들어오지 않는다(저절로 넣는 태그만 남을 수 있다)', !/날씨|메시지|받았/.test(after.value) && /^(@\S+ )?$/.test(after.value) && after.state === 'idle', after);

    // 로그: 시작·끝만, 전사 글 없음. 바깥 전사 서비스에 붙지 않는다
    const logTxt = backendLog();
    const voiceLines = logTxt.split('\n').filter((l) => /voice (v\d+|engine)/.test(l));
    check('백엔드 로그: 녹음·엔진 시작·끝만 적고 전사 글은 없다', voiceLines.length >= 2 && !voiceLines.some((l) => /날씨|메시지/.test(l)), voiceLines.slice(-6));
    check('바깥 전사 서비스 흔적이 없다', !/soniox/i.test(logTxt.split('\n').slice(-400).join('\n')));
    log(`지연: ${JSON.stringify(timings)}`);
  } finally { await closeApp(app); }
}

// 휴대폰 웹 열기(짝 맺은 기기, 흉내 tailscale serve). ua: 흉내 낼 브라우저, mic: 마이크 권한을 줄까
async function phoneOpen(browser, { ua, mic = true, tag }) {
  const ctx = await browser.newContext({ viewport: { width: 393, height: 852 }, screen: { width: 393, height: 852 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, userAgent: ua, locale: 'ko-KR', reducedMotion: 'reduce' });
  if (mic) await ctx.grantPermissions(['microphone'], { origin: 'http://localhost:' + SIM });
  const pg = await ctx.newPage();
  pg.on('pageerror', (e) => log('[' + tag + ' pageerror] ' + e.message));
  await pg.goto('http://localhost:' + SIM + '/');
  await pg.waitForSelector('[data-role=pair]', { timeout: 30000 });
  await pg.fill('[data-field=pair-code]', call('device.code').code);
  await pg.click('[data-action=pair-submit]');
  await pg.waitForFunction(() => window.__mt && window.__mt.api && window.__mt.api.conn.phase === 'open' && window.__mtMobile, null, { timeout: 60000 }).catch(async (e) => {
    await pg.screenshot({ path: path.join(OUT, 'phone-' + tag + '-stuck.png') }).catch(() => {});
    log('[' + tag + '] 멈춘 상태 ' + JSON.stringify(await pg.evaluate(() => ({ mt: !!window.__mt, conn: window.__mt && window.__mt.api && window.__mt.api.conn, phone: !!window.__mtPhone, url: location.href, body: document.body.innerText.slice(0, 300) })).catch((x) => x.message)));
    throw e;
  });
  await sleep(1500);
  const sid = sess().sessionId;
  await pg.evaluate((x) => window.__mtMobile.open(x), sid);
  await pg.waitForSelector('[data-role=mp-session][data-session="' + sid + '"]', { timeout: 20000 });
  await pg.waitForSelector('[data-role=mp-input] [data-action=voice]', { timeout: 15000 });
  await sleep(800);
  return { ctx, pg };
}
const phState = (pg) => pg.evaluate(() => { const ta = document.querySelector('[data-role=mp-input] textarea'); const b = document.querySelector('[data-role=mp-input] [data-action=voice]'); const l = document.querySelector('[data-role=mp-input] [data-role=voice-live]'); return { value: ta.value, state: b.dataset.state, label: b.getAttribute('aria-label'), loading: b.dataset.loading === '1', live: l ? l.textContent : null, liveOpacity: l ? getComputedStyle(l).opacity : null, toasts: [...document.querySelectorAll('.mt-toast, .mt-mp-toast')].map((x) => x.textContent) }; });
async function phoneBrowser(extraArgs = []) {
  const pw = await import('playwright');
  const toUrl = (p) => 'file:///' + p.replace(/\\/g, '/');
  const { startTsSim } = await import(toUrl(path.join(REPO, 'backend', 'tools', 'ts-sim-proxy.mjs')));
  const sim = startTsSim({ listen: SIM, target: Number(PORT), name: L.NAME, login: L.LOGIN, keepOrigin: true }); sim.cfg.ip = L.LAPTOP_A;
  await sim.ready;
  const pwDir = path.join(process.env.LOCALAPPDATA || '', 'ms-playwright');
  const chromeExe = (() => { try { return fs.readdirSync(pwDir).filter((x) => /^chromium-\d+$/.test(x)).sort().reverse().map((x) => path.join(pwDir, x, 'chrome-win64', 'chrome.exe')).find((f) => fs.existsSync(f)); } catch { return null; } })();
  const browser = await pw.chromium.launch({ headless: true, ...(chromeExe ? { executablePath: chromeExe } : {}), args: [...MIC, '--use-fake-ui-for-media-stream', ...extraArgs] });
  return { browser, close: async () => { await browser.close().catch(() => {}); await sim.close?.(); } };
}
const UAS = {
  ios: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  android: 'Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Mobile Safari/537.36',
};

async function phone() {
  const B = await phoneBrowser();
  try {
    for (const [tag, ua] of Object.entries(UAS)) {
      const { ctx, pg } = await phoneOpen(B.browser, { ua, tag });
      await pg.screenshot({ path: path.join(OUT, 'phone-' + tag + '-0-idle.png') });
      const t0 = Date.now();
      await pg.tap('[data-role=mp-input] [data-action=voice]');
      const live = await until(async () => { const s = await phState(pg); return s.state === 'listening' && s.live && !/듣는 중|준비 중|Listening|preparing/i.test(s.live) ? s : null; }, 40000, 80);
      if (live) await pg.screenshot({ path: path.join(OUT, 'phone-' + tag + '-1-interim.png') });
      check('[' + tag + '] 녹음 → 미확정 글은 입력칸 위 한 줄에 흐리게', live && Number(live.liveOpacity) < 1, live);
      const fin = await until(async () => { const s = await phState(pg); return /답해\s?주세요/.test(s.value) ? s : null; }, 40000, 200);
      check('[' + tag + '] 확정 글이 입력칸에 들어간다', fin && /날씨/.test(fin.value), fin && { value: fin.value, ms: Date.now() - t0 });
      await pg.screenshot({ path: path.join(OUT, 'phone-' + tag + '-2-final.png') });
      await pg.tap('[data-role=mp-input] [data-action=voice]');
      const idle = await until(async () => { const s = await phState(pg); return s.state === 'idle' ? s : null; }, 30000, 100);
      check('[' + tag + '] 다시 누르면 마지막 글을 받고 끝', !!idle && idle.live === null, idle);
      // 검토·고치기: 입력칸에서 앞에 한 마디를 더하고 끝을 고친다
      await pg.focus('[data-role=mp-input] textarea');
      const edited = '[' + tag + '] ' + (idle ? idle.value.trim() : '') + ' (고침)';
      await pg.fill('[data-role=mp-input] textarea', edited);
      await pg.screenshot({ path: path.join(OUT, 'phone-' + tag + '-3-edited.png') });
      const before = call('delivery.list', { limit: 8 }).map((x) => x.deliveryId);
      await pg.tap('[data-role=mp-input] [data-action=mp-send]');
      const d = await until(() => call('delivery.list', { limit: 8 }).find((x) => x.name === NAME && !before.includes(x.deliveryId) && (x.text || '').includes('(고침)')), 20000, 1000);
      check('[' + tag + '] 고친 글 그대로 고른 세션에 간다(짝 맺은 기기 연결 그대로)', !!d && d.text.trim() === edited.trim(), d && { text: d.text, status: d.status });
      const ok = await until(() => { const x = call('delivery.list', { limit: 8 }).find((y) => d && y.deliveryId === d.deliveryId); return x && /confirmed|delivered/.test(x.status) ? x : null; }, 120000, 2000);
      check('[' + tag + '] 세션에 도착(전달 확인)', !!ok, ok && ok.status);
      await sleep(800);
      await pg.screenshot({ path: path.join(OUT, 'phone-' + tag + '-4-sent.png') });
      await ctx.close();
      await until(() => stateOf() === 'ready', 90000, 2000);
    }
  } finally { await B.close(); }
}

// 실패 길: 가짜 엔진으로 백엔드를 다시 띄운다(확정을 안 줌 → 3초에 시간 넘김)
async function restartBackend(extra) {
  try { atrium('backend', 'stop'); } catch {}
  await sleep(1500);
  const env = { ...process.env, ...extra };
  log(execFileSync(process.execPath, [path.join(REPO, 'backend', 'bin', 'atrium.mjs'), '--dev', 'backend', 'start'], { encoding: 'utf8', env, timeout: 120000 }).trim().slice(0, 200));
}
async function fail() {
  const talk = path.join(OUT, 'fake-talk.flag');
  fs.writeFileSync(talk, '1');
  const FAKE = { ATRIUM_VOICE_ENGINE: FAKE_ENGINE, FAKE_TALK_FILE: talk, FAKE_NO_DONE: '1', ATRIUM_VOICE_FINISH_MS: '3000' };
  await restartBackend(FAKE);
  const { app, page } = await launch({ log, env: { ...ENV, ...FAKE }, args: ['--remote-debugging-port=9461', ...AWAKE, ...MIC] });
  const toasts = () => page.evaluate(() => [...document.querySelectorAll('.mt-toast')].map((x) => x.textContent));
  const field = '[data-role="command"]';
  const btn = '.mt-cmd [data-action="voice"]';
  const clear = async () => { await page.click(field); await page.keyboard.press('Control+A'); await page.keyboard.press('Delete'); };
  try {
    await awayWin(app); await winSize(app, page, 1584, 921); await sleep(2500);
    // (1) 녹음 중 Enter인데 마지막 확정이 안 온다 → 보내지 않고 초안을 둔다
    await clear();
    await page.focus(field); await page.keyboard.insertText('@' + NAME + ' ');
    await page.click(btn);
    const heard = await until(async () => { const s = await barState(page); return /seg/.test(s.value) ? s : null; }, 20000, 100);
    check('[실패] 가짜 엔진의 글이 들어온다', !!heard, heard && heard.value);
    const before = call('delivery.list', { limit: 8 }).map((x) => x.deliveryId);
    await page.keyboard.press('Enter');
    const stopping = await until(async () => { const s = await barState(page); return s.state === 'stopping' ? s : null; }, 3000, 50);
    check('[실패] Enter 뒤 마지막 글을 기다리는 동안 "받는 중"', !!stopping, stopping && stopping.state);
    const after = await until(async () => { const s = await barState(page); return s.state !== 'stopping' ? s : null; }, 15000, 100);
    await sleep(500);
    const ts = await toasts();
    check('[실패] 마지막 확정을 못 받으면 보내지 않고 초안을 입력칸에 둔다(알림)', after && /seg/.test(after.value) && after.value.startsWith('@' + NAME) && ts.some((x) => /보내지 않았|Not sent/.test(x)), { value: after && after.value, ts });
    await shotTo(page, 'fail-1-not-sent');
    const leaked = call('delivery.list', { limit: 8 }).find((x) => !before.includes(x.deliveryId));
    check('[실패] 전달이 생기지 않았다', !leaked, leaked);
    // (2) 기다림 취소: 멈춤을 누른 뒤 다시 누르면 기다리지 않고 글은 둔다
    await clear();
    await page.click(btn);
    await until(async () => { const s = await barState(page); return /seg/.test(s.value) ? s : null; }, 20000, 100);
    await page.click(btn);
    await until(async () => { const s = await barState(page); return s.state === 'stopping' ? s : null; }, 3000, 50);
    await page.click(btn);
    const cancelled = await until(async () => { const s = await barState(page); return s.state === 'idle' ? s : null; }, 3000, 50);
    check('[실패] 받는 중에 다시 누르면 기다리지 않고 글은 남는다', cancelled && /seg/.test(cancelled.value), cancelled && cancelled.value);
    // (3) 연결 끊김: 녹음 중 판 연결이 끊기면 멈추고 보내지 않는다
    await clear();
    await page.click(btn);
    await until(async () => { const s = await barState(page); return /seg/.test(s.value) ? s : null; }, 20000, 100);
    const n0 = call('delivery.list', { limit: 8 }).length;
    await page.evaluate(() => { try { window.__mt.api.ws.close(); } catch {} });
    const dropped = await until(async () => { const s = await barState(page); return s.state !== 'listening' ? s : null; }, 8000, 100);
    check('[실패] 연결이 끊기면 녹음을 멈추고 글은 남긴다(보내지 않음)', dropped && /seg/.test(dropped.value) && call('delivery.list', { limit: 8 }).length === n0, dropped);
    await page.waitForFunction(() => window.__mt.api.conn.phase === 'open', null, { timeout: 30000 }).catch(() => {});
    // 다시 붙은 뒤 다시 하면 된다(재시도)
    await clear();
    await page.click(btn);
    const retry = await until(async () => { const s = await barState(page); return /seg/.test(s.value) ? s : null; }, 20000, 100);
    check('[실패] 다시 붙은 뒤 다시 녹음하면 된다', !!retry, retry && retry.value);
    await page.click(btn); await page.click(btn).catch(() => {}); await sleep(500);
  } finally { await closeApp(app); }
  // (4) 엔진이 죽음 → 오류로 끝, 다음 시작은 다시 띄움
  await restartBackend({ ...FAKE, FAKE_CRASH_ON_AUDIO: '1' });
  const B = await phoneBrowser();
  try {
    const { ctx, pg } = await phoneOpen(B.browser, { ua: UAS.android, tag: 'crash' });
    await pg.tap('[data-role=mp-input] [data-action=voice]');
    const err = await until(async () => { const s = await phState(pg); return s.state === 'error' || s.toasts.some((x) => /멈췄|stopped/.test(x)) ? s : null; }, 15000, 100);
    check('[실패] 엔진이 죽으면 오류로 알리고 아무것도 보내지 않는다', !!err, err);
    await ctx.close();
    // (5) 휴대폰 마이크 거부
    const den = await phoneOpen(B.browser, { ua: UAS.ios, mic: false, tag: 'denied' });
    await den.pg.context().clearPermissions();
    await den.pg.evaluate(() => { navigator.mediaDevices.getUserMedia = () => Promise.reject(Object.assign(new Error('denied'), { name: 'NotAllowedError' })); });
    await den.pg.tap('[data-role=mp-input] [data-action=voice]');
    const d2 = await until(async () => { const s = await phState(den.pg); return s.state === 'error' && /거부|denied/i.test(s.label || '') ? s : null; }, 8000, 100);
    check('[실패] 휴대폰 마이크 거부 → 단추가 오류로, "마이크 접근이 거부됨" 안내, 녹음 없음', !!d2 && d2.state !== 'listening', d2);
    await den.pg.screenshot({ path: path.join(OUT, 'fail-5-denied.png') });
    await den.ctx.close();
  } finally { await B.close(); }
  fs.rmSync(talk, { force: true });
  await restartBackend({});
}

async function stopBoard() {
  for (const s of call('session.list').filter((x) => /^vl-/.test(x.name))) { try { atrium('kill', s.name, '--yes'); } catch (e) { log(`kill ${s.name} ${e.message.slice(0, 100)}`); } }
  await sleep(2000);
  try { log(atrium('terminal', 'stop', '--yes').slice(0, 200)); } catch (e) { log(`terminal stop ${e.message.slice(0, 120)}`); }
  try { log(atrium('backend', 'stop').slice(0, 200)); } catch (e) { log(`backend stop ${e.message.slice(0, 120)}`); }
}

try {
  if (WHAT === 'setup') await setupBoard();
  else if (WHAT === 'pc') await pc();
  else if (WHAT === 'phone') await phone();
  else if (WHAT === 'fail') await fail();
  else if (WHAT === 'restart') await restartBackend({});
  else if (WHAT === 'stop') await stopBoard();
} catch (e) {
  check('시험이 끝까지 돌았다', false, e.stack || e.message);
} finally {
  fs.writeFileSync(path.join(OUT, `vl-${WHAT}.json`), JSON.stringify({ results, timings }, null, 2));
  const bad = results.filter((r) => !r.ok);
  log(`결과 ${results.length - bad.length}/${results.length} 통과${bad.length ? ` 실패: ${bad.map((b) => b.name).join(', ')}` : ''}`);
  process.exit(bad.length ? 1 : 0);
}
