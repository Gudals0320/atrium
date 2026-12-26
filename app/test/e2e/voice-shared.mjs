// 공용 음성 서버(설정 voiceServer, backend voice-hub.mjs) 창 시험. 가짜 허브(이 스크립트가 띄운다)와 가짜 판 전용 엔진으로 본다. 48710의 진짜 허브에는 닿지 않는다.
//   설치 안 됨이면 고르는 줄이 없음 → 설치되면 보임(고르기 전에는 허브에 요청 없음) → 공용으로: 모델 줄이 숨고 허브 모델·까닭이 보임, 판 전용 엔진은 꺼짐
//   → 명령줄 녹음이 허브로 가고 글이 들어감 → 허브가 꺼지면 분명한 오류(판 전용 엔진으로 넘어가지 않음) → 되돌리면 다시 시작 없이 판 전용 엔진으로 녹음
// 마이크는 Chromium 가짜 장치다. 판: 따로 띄운 개발용 판(atrium-dev-vsh, 47994, backend/.dev/vsh)만. 창 원격 디버깅 9494, 가짜 허브 47995.
// 실행(워크트리 뿌리): sh scripts/clean-env.sh node app/test/e2e/voice-shared.mjs   (판을 띄우고 끝나면 정리한다)
// 결과는 experiments/voice-shared/(저장소 밖)
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev');
const ROOT = path.join(DEV, 'vsh');
const OUT = path.join(REPO, 'experiments', 'voice-shared');
const PORT = '47994', HUB = 47995;
const HUB_DIR = path.join(ROOT, 'asr-hub');
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_)/.test(k)) delete process.env[k];
process.env.MT_E2E_OUT = path.relative(path.join(REPO, 'experiments'), OUT);
const ENV = {
  ATRIUM_TERMINAL_SESSION: 'atrium-dev-vsh', ATRIUM_HERDR_SESSION: 'atrium-dev-vsh', ATRIUM_PORT: PORT,
  ATRIUM_DATA_DIR: path.join(ROOT, 'data'), ATRIUM_APP_USERDATA: path.join(ROOT, 'app'),
  ATRIUM_CLAUDE_PROJECTS: path.join(ROOT, 'convos'), ATRIUM_CLAUDE_DESKTOP: 'none', ATRIUM_TEST_PREFIX: 'vsh-none-',
  ATRIUM_VOICE_ENGINE: path.join(REPO, 'backend', 'test', 'fixtures', 'fake-voice-engine.mjs'),
  ATRIUM_VOICE_HUB_PORT: String(HUB), ATRIUM_VOICE_HUB_DIR: HUB_DIR,
};
Object.assign(process.env, ENV);
fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(ENV.ATRIUM_CLAUDE_PROJECTS, { recursive: true });
fs.rmSync(HUB_DIR, { recursive: true, force: true });
const { logger, sleep, launch, closeApp } = await import('./harness.mjs');
const { assertTestBoard } = await import('./p9-guard.mjs');
assertTestBoard(ENV, { root: DEV });
const { startFakeHub, FAKE_TOKEN } = await import('../../../backend/test/fixtures/fake-voice-hub.mjs');
const log = logger('voice-shared');
const atrium = (...a) => execFileSync(process.execPath, [path.join(REPO, 'backend', 'bin', 'atrium.mjs'), '--dev', ...a], { encoding: 'utf8', env: process.env, timeout: 120000 });
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); log((ok ? 'PASS ' : 'FAIL ') + name + (detail ? ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 1200) : '')); };
async function until(fn, ms, step = 100) { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) return null; await sleep(step); } }
const backendLog = () => { try { return fs.readFileSync(path.join(ROOT, 'data', 'logs', 'backend.log'), 'utf8'); } catch { return ''; } };

log(atrium('backend', 'start').trim().slice(0, 200));
let hub = null;
const { app, page } = await launch({ log, env: { ...ENV }, args: ['--remote-debugging-port=9494', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
try {
  await app.evaluate(({ BrowserWindow, screen }) => { const w = BrowserWindow.getAllWindows()[0]; const left = Math.min(...screen.getAllDisplays().map((d) => d.bounds.x)); w.setPosition(left - w.getBounds().width - 200, 40); });
  await page.setViewportSize({ width: 1400, height: 900 }).catch(() => {});
  await sleep(2000);
  const api = (m, p = {}) => page.evaluate(([a, b]) => window.__mt.api.call(a, b), [m, p]); // CLI(동기)로 부르면 이 스크립트의 가짜 허브가 멈춘다
  const field = '[data-role="command"]', btn = '.mt-cmd [data-action="voice"]';
  const bar = () => page.evaluate(() => ({ value: document.querySelector('[data-role="command"]').value, state: document.querySelector('.mt-cmd [data-action="voice"]').dataset.state, toasts: [...document.querySelectorAll('[data-role="toast"]')].map((x) => x.textContent) }));
  const clear = async () => { await page.click(field); await page.keyboard.press('Control+A'); await page.keyboard.press('Delete'); };
  const openVoice = async () => { await page.click('[data-action="settings-open"]'); await page.click('[data-tab="voice"]'); await page.waitForSelector('[data-role="voice-settings"]', { timeout: 10000 }); await sleep(300); };
  const closeSettings = async () => { for (let i = 0; i < 5 && (await page.$('.mt-modal-bg')); i++) { await page.keyboard.press('Escape'); await sleep(300); if (await page.$('.mt-modal-bg')) await page.mouse.click(5, 5).catch(() => {}); await sleep(300); } };
  const view = () => page.evaluate(() => {
    const q = (s) => document.querySelector('[data-role="voice-settings"] ' + s);
    const h = q('[data-role="voice-hub"]');
    return { server: q('[data-field="setting-voiceServer"]') ? q('[data-field="setting-voiceServer"]').dataset.value : null, hub: h ? { ...h.dataset, text: h.textContent, row: q('[data-role="voice-hub-state"]').textContent } : null,
      model: !!q('[data-field="setting-voiceModel"]'), lang: document.querySelectorAll('[data-role="voice-settings"] [data-field="setting-voiceLanguage"]').length, own: q('[data-role="voice-state"]') ? q('[data-role="voice-state"]').textContent : null };
  });
  await api('settings.set', { key: 'voiceServer', value: 'own' });

  // (1) 설치 안 됨: 줄이 없다
  await openVoice();
  const v1 = await view();
  check('허브가 이 PC에 없으면 고르는 줄이 없고 지금 화면 그대로', v1.server === null && !v1.hub && v1.model && v1.lang === 1, v1);
  await closeSettings();

  // (2) 설치됨: 줄이 보인다. 고르기 전에는 허브에 요청이 없다
  hub = await startFakeHub({ dir: HUB_DIR, port: HUB, loadMs: 1500 });
  await openVoice();
  const v2 = await view();
  check('허브가 설치돼 있으면 줄이 보이고 기본은 이 판의 엔진', v2.server === 'own' && !v2.hub && v2.model && v2.lang === 1, v2);
  await page.screenshot({ path: path.join(OUT, '1-own.png') });
  await until(async () => (await api('voice.status')).engine.phase === 'ready', 10000);
  check('고르기 전에는 허브에 아무 요청도 하지 않는다', hub.requests.length === 0, hub.requests);

  // (3) 공용으로
  await page.click('[data-role="voice-settings"] [data-server="shared"]');
  const v3 = await until(async () => { const v = await view(); return v.server === 'shared' && v.hub && v.hub.phase ? v : null; }, 8000);
  check('공용으로 바꾸면 허브 상태가 보이고, 모델 줄은 숨고 언어는 남는다', v3 && !v3.model && v3.lang === 1, v3);
  const off = await until(async () => (await api('voice.status')).engine.phase === 'off', 8000);
  check('쉬던 판 전용 엔진은 곧 꺼진다', off, (await api('voice.status')).engine);
  const v3b = await view();
  check('판 전용 엔진 칸은 남아 쓰지 않음으로 보인다', /쓰지 않음|not in use/.test(v3b.own || ''), v3b.own);
  await closeSettings();

  // (4) 녹음이 허브로 간다
  await clear();
  await page.click(btn);
  const heard = await until(async () => { const s = await bar(); return /seg0/.test(s.value) && !/…/.test(s.value) ? s : null; }, 20000);
  check('명령줄 녹음: 허브의 확정 글이 입력칸에 들어간다', heard && hub.starts.length === 1 && hub.starts[0].client === 'atrium', { heard, starts: hub.starts });
  await page.screenshot({ path: path.join(OUT, '2-recording.png') });
  await page.click(btn);
  const idle = await until(async () => { const s = await bar(); return s.state === 'idle' ? s : null; }, 10000);
  check('멈추면 마지막 글까지 받고 끝난다', idle && /seg/.test(idle.value) && hub.ends.at(-1) === 'done', { idle, ends: hub.ends });
  check('그동안 판 전용 엔진은 뜨지 않았다', (await api('voice.status')).engine.phase === 'off');
  await openVoice();
  const v4 = await until(async () => { const v = await view(); return v.hub && v.hub.phase === 'ready' ? v : null; }, 8000);
  check('허브의 모델·장치와 Nano인 까닭이 보인다', v4 && /Nano/.test(v4.hub.text) && /GPU/.test(v4.hub.text) && v4.hub.reason === 'low_vram' && /2B/.test(v4.hub.row), v4);
  await page.screenshot({ path: path.join(OUT, '3-shared.png') });

  // (5) 허브가 꺼졌고 띄우지도 못한다: 오류로 알리고 넘어가지 않는다
  await hub.close(); hub = null;
  const v5 = await until(async () => { const v = await view(); return v.hub && v.hub.phase === 'down' ? v : null; }, 10000);
  check('허브가 꺼지면 설정에 보인다(이 쪽이 열려 있는 동안 다시 묻는다)', v5, v5);
  await closeSettings();
  await clear();
  await page.click(btn);
  const down = await until(async () => { const s = await bar(); return s.toasts.some((x) => /asr-hub/.test(x)) ? s : null; }, 40000);
  check('허브를 못 쓰면 분명한 오류', down && down.state !== 'listening', down);
  await page.screenshot({ path: path.join(OUT, '4-down.png') });
  check('판 전용 엔진으로 넘어가지 않는다', (await api('voice.status')).engine.phase === 'off');

  // (6) 되돌리기: 다시 시작 없이
  await openVoice();
  await page.click('[data-role="voice-settings"] [data-server="own"]');
  await until(async () => (await view()).model, 5000);
  await closeSettings();
  await clear();
  await until(async () => (await bar()).state === 'idle', 6000);
  await page.click(btn);
  const back = await until(async () => { const s = await bar(); return /seg0/.test(s.value) ? s : null; }, 20000);
  check('이 판의 엔진으로 되돌리면 곧바로 녹음된다', back && (await api('voice.status')).engine.phase === 'ready', back);
  await page.click(btn);
  await until(async () => (await bar()).state === 'idle', 10000);

  // (7) 고른 뒤 허브를 지웠다: 줄이 남아 되돌릴 수 있다
  fs.rmSync(HUB_DIR, { recursive: true, force: true });
  await api('settings.set', { key: 'voiceServer', value: 'shared' });
  await openVoice();
  const v7 = await until(async () => { const v = await view(); return v.server === 'shared' && v.hub && v.hub.text ? v : null; }, 5000);
  check('고른 뒤 허브가 지워져도 줄이 남고 설치 안 됨으로 보인다', v7 && /설치 안 됨|Not installed/.test(v7.hub.text), v7);
  await page.screenshot({ path: path.join(OUT, '5-missing.png') });
  await api('settings.set', { key: 'voiceServer', value: 'own' });
  const text = backendLog();
  check('판 기록에 토큰과 전사 글이 없다', text.length > 0 && !text.includes(FAKE_TOKEN) && !/seg\d/.test(text));
} catch (e) {
  check('시험이 끝까지 돌았다', false, e.stack || e.message);
} finally {
  await closeApp(app);
  if (hub) await hub.close().catch(() => {});
  try { log(atrium('terminal', 'stop', '--yes').slice(0, 200)); } catch (e) { log('terminal stop ' + e.message.slice(0, 120)); }
  try { log(atrium('backend', 'stop').slice(0, 200)); } catch (e) { log('backend stop ' + e.message.slice(0, 120)); }
  fs.writeFileSync(path.join(OUT, 'voice-shared.json'), JSON.stringify({ results }, null, 2));
  const bad = results.filter((r) => !r.ok);
  log('결과 ' + (results.length - bad.length) + '/' + results.length + ' 통과' + (bad.length ? ' 실패: ' + bad.map((b) => b.name).join(', ') : ''));
  process.exit(bad.length ? 1 : 0);
}
