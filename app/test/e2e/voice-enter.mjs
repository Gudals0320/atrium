// 녹음 중 바로 보내기 창 시험(가짜 엔진 + 가짜 Anthropic API + 가짜 마이크). 진짜 엔진·모델·세션 턴 없이 본다:
//   내 대화: 초점이 없을 때 · 다른 칸에 있을 때 · 마이크 단추에 있을 때 · 대화를 누른 뒤 Enter와 Ctrl+Enter, "지금 보내기", 마이크를 여는 중, 다듬기가 오는 중, 기다림 취소, 곧바로 다음 칸 녹음
//   명령줄: 초점이 없을 때, 판을 누른 뒤, Ctrl+Enter, 다듬기가 오는 중. 누른 때부터 session.send까지 걸린 시간을 재어 times-<VE_TAG>.json에 둔다
// 세션은 셸을 페이지 안에서 Claude 세션처럼 꾸민 것이고, session.send는 적어만 둔다(판에 가지 않는다). 대화 기록은 지어낸 것이다
// 판: 따로 띄운 개발용 판(atrium-dev-ve, 47998, backend/.dev/ve)만. 창 원격 디버깅 9498, 가짜 API 47999
// 실행(앱 빌드 뒤, 워크트리 뿌리): sh scripts/clean-env.sh node app/test/e2e/voice-enter.mjs   (판을 띄우고 끝나면 정리한다). 결과는 experiments/voice-enter/(저장소 밖)
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { execFileSync } from 'node:child_process';

const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev'), ROOT = path.join(DEV, 've'), OUT = path.join(REPO, 'experiments', 'voice-enter'), WAV = path.join(OUT, 'quiet.wav');
const PORT = '47998', API = 47999, TAG = process.env.VE_TAG || 'after';
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_)/.test(k)) delete process.env[k];
process.env.MT_E2E_OUT = path.relative(path.join(REPO, 'experiments'), OUT);
const FINAL_MS = 250; // 가짜 엔진이 마지막 글을 내는 데 걸리는 시간
const ENV = {
  ATRIUM_TERMINAL_SESSION: 'atrium-dev-ve', ATRIUM_HERDR_SESSION: 'atrium-dev-ve', ATRIUM_PORT: PORT,
  ATRIUM_DATA_DIR: path.join(ROOT, 'data'), ATRIUM_APP_USERDATA: path.join(ROOT, 'app'),
  ATRIUM_CLAUDE_PROJECTS: path.join(ROOT, 'convos'), ATRIUM_CLAUDE_DESKTOP: 'none', ATRIUM_TEST_PREFIX: 've-none-', ATRIUM_USAGE_PROBE: 'off',
  ATRIUM_VOICE_ENGINE: path.join(REPO, 'backend', 'test', 'fixtures', 'fake-voice-engine.mjs'), FAKE_FINAL_DELAY_MS: String(FINAL_MS),
  ATRIUM_VOICE_FIX_URL: 'http://127.0.0.1:' + API + '/v1/messages', ANTHROPIC_API_KEY: ['fake', 'voice', 'enter', 'dev', 'board'].join('-'), // 가짜 API만 받는 시험 값
};
Object.assign(process.env, ENV);
const NAMES = ['ve-a', 've-b', 've-c'], DIRS = NAMES.map((n) => path.join(ROOT, 'ws', n));
for (const d of [OUT, ENV.ATRIUM_CLAUDE_PROJECTS, ...DIRS]) fs.mkdirSync(d, { recursive: true });
const { logger, sleep, launch, closeApp } = await import('./harness.mjs');
const { assertTestBoard } = await import('./p9-guard.mjs');
assertTestBoard(ENV, { root: DEV });
const log = logger('voice-enter-' + TAG), results = [], times = [];
const atrium = (...a) => execFileSync(process.execPath, [path.join(REPO, 'backend', 'bin', 'atrium.mjs'), '--dev', ...a], { encoding: 'utf8', env: process.env, timeout: 120000 });
const call = (m, p = {}) => JSON.parse(atrium('--json', 'call', m, JSON.stringify(p)));
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); log((ok ? 'PASS ' : 'FAIL ') + name + (detail === '' ? '' : ' — ' + JSON.stringify(detail).slice(0, 700))); };
async function until(fn, ms, step = 40) { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) return null; await sleep(step); } }

// 조용한 wav(48kHz 16비트 한 채널 3초)
{ const n = 48000 * 3, data = Buffer.alloc(n * 2), h = Buffer.alloc(44); for (let i = 0; i < n; i++) data.writeInt16LE(Math.round(Math.sin(i / 20) * 300), i * 2);
  h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVE', 8); h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(48000, 24); h.writeUInt32LE(96000, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(data.length, 40);
  fs.writeFileSync(WAV, Buffer.concat([h, data])); }
// 가짜 Anthropic API: seg → Seg. delay는 바꿀 수 있다
const fake = { delay: 0, calls: 0 };
const srv = http.createServer((req, res) => { let raw = ''; req.on('data', (d) => { raw += d; }); req.on('end', async () => {
  fake.calls++; const input = (JSON.parse(raw || '{}').messages[0].content.match(/<input>([\s\S]*)<\/input>/) || [])[1] || ''; await sleep(fake.delay);
  res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ content: [{ type: 'text', text: '<output>' + input.replace(/seg/g, 'Seg') + '</output>' }], stop_reason: 'end_turn', usage: { input_tokens: 9, output_tokens: 2 } }));
}); });
await new Promise((r) => srv.listen(API, '127.0.0.1', r));

// 지어낸 대화와 상태
const NOW = Date.now();
const MSGS = [{ k: 'user', text: '단추 줄을 고쳐 주세요.' }, { k: 'text', text: '고쳤습니다. 이 대화는 지어낸 것입니다.' }];
// 페이지 안: 셸을 Claude 세션처럼 꾸미고, 보내기는 적어만 둔다. __press: 마지막 Enter·누르기의 때, __saw: "보내는 중"이 보인 때
const FAKE = ({ patch }) => {
  const api = window.__mt.api, call0 = api.call.bind(api), emit0 = api.emit.bind(api); window.__patch = patch; window.__sent = []; window.__fixes = 0;
  const fix = (r) => (r && window.__patch[r.sessionId] ? { ...r, kind: 'claude', hooked: true, model: 'claude-opus-5-6', ...window.__patch[r.sessionId] } : r);
  api.call = async (m, p, o) => {
    if (m === 'session.send') { window.__sent.push({ p, at: performance.now() }); await new Promise((r) => setTimeout(r, 30)); return { deliveries: [{ sessionId: 'x', deliveryId: 'd' + window.__sent.length, status: 'queued' }] }; }
    if (m === 'session.markSeen') return {};
    return call0(m, p, o);
  };
  api.emit = (ev, d) => { if (ev === 'voice.fix') window.__fixes++; return emit0(ev, ev === 'session.updated' ? fix(d) : d); };
  for (const s of [...window.__mt.getState().sessions.values()]) if (window.__patch[s.sessionId]) emit0('session.updated', fix(s));
  new MutationObserver(() => { if (!window.__saw && [...document.querySelectorAll('[data-role=voice-live], [data-role=cmd-sending]')].some((x) => /보내는 중/.test(x.textContent))) window.__saw = performance.now(); }).observe(document.body, { childList: true, subtree: true, characterData: true });
};

log(atrium('backend', 'start').trim().slice(0, 160)); await sleep(1500);
for (const d of DIRS) call('workspace.open', { path: d, select: d === DIRS[0] });
const have = new Set(call('session.list').map((s) => s.name)); NAMES.forEach((n, i) => { if (!have.has(n)) call('session.spawn', { cwd: DIRS[i], kind: 'shell', name: n }); }); await sleep(2500);
const ids = Object.fromEntries(call('session.list').map((s) => [s.name, s.sessionId])); for (const n of NAMES) call('session.channel', { session: ids[n], on: true });
for (const [key, value] of [['language', 'ko'], ['cardFace', 'read'], ['voiceFix', false]]) call('settings.set', { key, value });
const { app, page } = await launch({ log, env: { ...ENV }, args: ['--remote-debugging-port=9498', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling', '--use-fake-device-for-media-stream', '--use-file-for-fake-audio-capture=' + WAV] });
const errs = []; page.on('pageerror', (e) => errs.push(e.message));
try {
  await app.evaluate(({ BrowserWindow, screen }) => { const w = BrowserWindow.getAllWindows()[0]; w.setContentSize(1500, 860); w.setPosition(Math.min(...screen.getAllDisplays().map((d) => d.bounds.x)) - 1700, 40); });
  // 누른 때는 창의 키 듣기보다 먼저 적는다
  await page.addInitScript(() => { const mark = (e) => { if (e.type === 'keydown' ? e.key === 'Enter' : true) { window.__press = performance.now(); window.__saw = 0; } }; window.addEventListener('keydown', mark, true); window.addEventListener('pointerdown', mark, true); });
  await page.reload(); await page.waitForFunction(() => window.__mt && window.__mt.getState().boardLoaded, null, { timeout: 60000 }); await page.evaluate(() => window.__mt.pinBottom(true)); await sleep(1200);
  const idle = { state: 'ready', turn: { startedAt: NOW - 300000, endedAt: NOW - 200000 }, lastAnswerAt: NOW - 200000 }, work = { state: 'working', turn: { startedAt: NOW - 60000, endedAt: null } };
  await page.evaluate(FAKE, { patch: { [ids['ve-a']]: work, [ids['ve-b']]: idle, [ids['ve-c']]: idle } });
  const P = (n) => '[data-talk][data-name="' + n + '"]', TA = (n) => P(n) + ' textarea.mt-tk-text', MIC = (n) => P(n) + ' [data-action=voice]', BAR = '[data-role=command]', BMIC = '.mt-cmd [data-action=voice]';
  const look = (ta, mic) => page.evaluate(([a, b]) => { const x = document.querySelector(a), m = document.querySelector(b), live = m.closest('.mt-tk-in') && m.closest('.mt-tk-in').querySelector('[data-role=voice-live]'); return { value: x.value, state: m.dataset.state, live: live ? live.textContent : '', focus: document.activeElement === x ? 'field' : document.activeElement === m ? 'mic' : document.activeElement === document.body ? 'body' : document.activeElement.className || document.activeElement.tagName, toasts: [...document.querySelectorAll('[data-role=toast]')].map((t) => t.textContent) }; }, [ta, mic]);
  const take = () => page.evaluate(() => window.__sent.splice(0).map((x) => ({ to: x.p.target, text: x.p.text, steer: !!x.p.steer, ms: Math.round(x.at - window.__press), saw: window.__saw ? Math.round(window.__saw - window.__press) : null })));
  const blur = () => page.evaluate(() => { if (document.activeElement) document.activeElement.blur(); });
  const heard = (ta, mic) => until(async () => { const s = await look(ta, mic); return s.state === 'listening' && /seg/.test(s.live + s.value) ? s : null; }, 15000);
  // 끝나면 다음 사례가 깨끗하게 시작하도록: 녹음을 멈추고 칸을 비운다
  const clean = async (ta, mic) => { for (let i = 0; i < 40 && (await look(ta, mic)).state !== 'idle'; i++) { if ((await look(ta, mic)).state === 'listening') await page.click(mic); await sleep(150); } await sleep(150); await page.fill(ta, ''); await blur(); await page.evaluate(() => { window.__sent = []; }); };
  // 한 번 누르고 보내졌는지 본다. 못 보냈으면 null
  const sentBy = async (name, act, { ta, mic, to, steer = false, max = 1200, text = /seg\d*(end)?/ }) => {
    await act(); const ok = await until(() => page.evaluate(() => window.__sent.length), 4500); await sleep(250); const l = await take(), x = l[0], after = await look(ta, mic);
    const good = !!ok && l.length === 1 && text.test(x.text) && !/…/.test(x.text) && x.steer === steer && (!to || x.to[0] === to) && (ta === BAR ? /^(@ve-[abc] )?$/ : /^$/).test(after.value) /* 명령줄은 보낸 뒤 시선 태그가 다시 붙는다 */ && after.state === 'idle' && x.ms < max; if (ok) times.push({ name, ms: x.ms, saw: x.saw });
    check(name, good, { l, after }); if (!good) await clean(ta, mic); return x;
  };
  const talk = async (n, before) => { await before(); await page.click(MIC(n)); return heard(TA(n), MIC(n)); };

  // ---------- 내 대화 ----------
  await page.evaluate(() => { const b = document.querySelector('[data-action=talks-open]'); if (b) b.click(); }); await page.waitForSelector(TA('ve-c'), { timeout: 15000 }); await sleep(1500);
  const A = { ta: TA('ve-a'), mic: MIC('ve-a'), to: ids['ve-a'] }, B = { ta: TA('ve-b'), mic: MIC('ve-b'), to: ids['ve-b'] };
  // 시간 재기: 입력칸에 초점을 둔 채(고치기 전에도 되던 길) 다듬기 없음·1200ms·4000ms를 다섯 번씩
  const speed = {};
  for (const d of [0, 1200, 4000]) { if (!d) call('settings.set', { key: 'voiceFix', value: false }); else { fake.delay = d; call('settings.set', { key: 'voiceFix', value: true }); } const ms = []; for (let i = 0; i < 5; i++) { await talk('ve-a', () => page.focus(A.ta)); await page.focus(A.ta); await page.keyboard.press('Enter'); await until(() => page.evaluate(() => window.__sent.length), 6000); const l = await take(); if (l[0]) ms.push(l[0].ms); await sleep(500); await clean(A.ta, A.mic); } speed[d ? '다듬기 ' + d + 'ms' : '다듬기 없음'] = ms; }
  call('settings.set', { key: 'voiceFix', value: false }); log('누른 때부터 보내기까지(엔진의 마지막 글 ' + FINAL_MS + 'ms 포함) ' + JSON.stringify(speed)); fs.writeFileSync(path.join(OUT, 'speed-' + TAG + '.json'), JSON.stringify(speed));
  if (process.env.VE_ONLY === 'speed') throw new Error('시간만 쟀다');
  let s = await talk('ve-a', blur); check('마이크를 누르면 그 칸의 입력칸에 초점이 간다', s && s.focus === 'field', s);
  await sentBy('초점 없이 마이크 → Enter', () => page.keyboard.press('Enter'), A);
  await talk('ve-a', blur); await sentBy('초점 없이 마이크 → Ctrl+Enter는 지금 보내기', () => page.keyboard.press('Control+Enter'), { ...A, steer: true });
  await page.fill(B.ta, 'B의 초안'); s = await talk('ve-a', () => page.focus(B.ta)); await sentBy('다른 칸에 초점이 있을 때 마이크 → Enter는 녹음한 칸을 보낸다', () => page.keyboard.press('Enter'), A);
  check('다른 칸의 초안은 그대로', (await look(B.ta, B.mic)).value === 'B의 초안');
  await talk('ve-a', blur); await page.click(P('ve-a') + ' .mt-tk-ph .nm'); s = await look(A.ta, A.mic); await sentBy('녹음 중 칸 머리를 눌러 초점이 빠진 뒤 Enter', () => page.keyboard.press('Enter'), A);
  await talk('ve-a', blur); await page.click(P('ve-b') + ' .mt-tk-body', { position: { x: 60, y: 60 } }); await page.evaluate(() => document.activeElement && document.activeElement.tagName !== 'TEXTAREA' && document.activeElement.blur()); s = await look(A.ta, A.mic);
  await sentBy('다른 칸의 대화를 누른 뒤 Enter도 녹음한 칸을 보낸다(초점 ' + s.focus + ')', () => page.keyboard.press('Enter'), A);
  await talk('ve-a', blur); await page.click(P('ve-b') + ' .mt-tk-body', { position: { x: 60, y: 60 } }); await blur(); await sentBy('대화를 누른 뒤 Ctrl+Enter', () => page.keyboard.press('Control+Enter'), { ...A, steer: true });
  await page.fill(B.ta, 'B의 글'); await talk('ve-a', blur); await page.focus(B.ta); await page.keyboard.press('Enter'); await until(() => page.evaluate(() => window.__sent.length), 2500); await sleep(200); let l = await take(); s = await look(A.ta, A.mic);
  check('다른 칸의 입력칸에 초점이 있으면 그 칸의 Enter다(녹음은 이어진다)', l.length === 1 && l[0].to[0] === B.to && l[0].text === 'B의 글' && s.state === 'listening', { l, s }); await clean(A.ta, A.mic); await clean(B.ta, B.mic);
  await page.focus(A.mic); await page.keyboard.press('Space'); s = await heard(A.ta, A.mic); check('키보드로 마이크를 켜면 초점은 단추에 남는다', s && s.focus === 'mic', s);
  await sentBy('마이크 단추에 초점이 있을 때 Enter는 보낸다', () => page.keyboard.press('Enter'), A);
  await page.focus(A.mic); await page.keyboard.press('Space'); await heard(A.ta, A.mic); await page.focus(A.mic); await page.keyboard.press('Space'); s = await until(async () => { const x = await look(A.ta, A.mic); return x.state === 'idle' ? x : null; }, 5000); check('마이크 단추의 Space는 끄기 그대로(보내지 않는다)', s && /seg/.test(s.value) && !(await take()).length, s); await clean(A.ta, A.mic);
  await page.focus(A.ta); await page.keyboard.type('앞말'); await talk('ve-a', async () => {}); await page.keyboard.press('Alt+Enter'); await sleep(200); s = await look(A.ta, A.mic); check('Alt+Enter는 녹음 중에도 줄바꿈', s.state === 'listening' && /\n/.test(s.value) && !(await take()).length, s); await clean(A.ta, A.mic);
  s = await talk('ve-a', blur); const btn = await page.evaluate((x) => { const b = document.querySelector(x + ' [data-action=talk-steer]'); return b && !b.disabled; }, P('ve-a')); check('"지금 보내기"가 녹음 중에 살아 있다(확정 글이 아직 없어도)', btn && s && s.value === '', { btn, s });
  if (btn) await sentBy('"지금 보내기"를 누르면 녹음을 닫고 보낸다', () => page.click(P('ve-a') + ' [data-action=talk-steer]'), { ...A, steer: true }); else await clean(A.ta, A.mic);
  // 마이크를 여는 중
  await page.evaluate(() => { const md = navigator.mediaDevices, g = md.getUserMedia.bind(md); window.__gum = g; md.getUserMedia = async (c) => { await new Promise((r) => setTimeout(r, 1500)); return g(c); }; });
  await page.focus(A.ta); await page.keyboard.type('이미 친 글'); await page.click(A.mic); await sleep(200); s = await look(A.ta, A.mic); check('(마이크를 여는 중이다)', s.state === 'connecting', s);
  await sentBy('마이크를 여는 중 Enter: 이미 친 글을 보낸다', () => page.keyboard.press('Enter'), { ...A, text: /^이미 친 글$/ }); await sleep(1800); s = await look(A.ta, A.mic); check('그 뒤 녹음이 살아나지 않는다', s.state === 'idle' && s.value === '', s);
  await page.evaluate(() => { navigator.mediaDevices.getUserMedia = window.__gum; });
  // 마이크는 열렸고 시작 응답을 기다리는 중(앞 녹음의 끝을 기다릴 때와 같은 길): 그사이 한 말까지 보낸다
  await page.evaluate(() => { const api = window.__mt.api, c = window.__call1 = api.call; api.call = async function (m, ...a) { if (m === 'voice.start') await new Promise((r) => setTimeout(r, 1500)); return c.call(this, m, ...a); }; });
  await page.focus(A.ta); await page.keyboard.type('앞에 친 글'); await page.click(A.mic); await sleep(900); s = await look(A.ta, A.mic); check('(시작 응답을 기다리는 중이다)', s.state === 'connecting', s);
  await sentBy('여는 사이 한 말도 받아 적어 보낸다(여는 중)', () => page.keyboard.press('Enter'), { ...A, text: /^앞에 친 글\s*seg0/ }); await page.evaluate(() => { window.__mt.api.call = window.__call1; });
  // 기다림 취소: 보내지 않고 초안을 둔다
  await talk('ve-a', blur); await page.evaluate(([x, m]) => { document.querySelector(x).focus(); document.querySelector(x).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); setTimeout(() => document.querySelector(m).click(), 60); }, [A.ta, A.mic]); await sleep(900); s = await look(A.ta, A.mic); l = await take();
  check('마지막 글을 기다리다 그만두면 보내지 않고 초안이 남고 까닭을 말한다', !l.length && /seg/.test(s.value) && s.toasts.some((x) => /보내지 않았습니다/.test(x)), { l, s }); await clean(A.ta, A.mic);
  // 보내자마자 다음 칸 녹음: 앞 글의 마지막 말이 빠지지 않는다
  await talk('ve-a', blur); await page.evaluate(([x, m]) => { const el = document.querySelector(x); el.focus(); el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); setTimeout(() => document.querySelector(m).click(), 40); }, [A.ta, B.mic]); await until(() => page.evaluate(() => window.__sent.length), 4000); l = await take(); s = await heard(B.ta, B.mic);
  check('보내자마자 옆 칸에서 녹음을 시작해도 앞 글은 끝까지 간다', l.length === 1 && l[0].to[0] === A.to && /end$/.test(l[0].text) && !!s, { l, s }); if (s) await sentBy('이어서 옆 칸도 Enter로', () => page.keyboard.press('Enter'), B); else await clean(B.ta, B.mic);
  // 다듬기가 오는 중
  call('settings.set', { key: 'voiceFix', value: true });
  for (const d of [1200, 4000]) { fake.delay = d; const c0 = fake.calls; await talk('ve-a', blur); await until(() => fake.calls > c0, 8000); await sentBy('다듬기가 ' + d + 'ms 걸리는 중에 Enter: 원문으로 곧바로 보낸다', () => page.keyboard.press('Enter'), { ...A, text: /^seg0 seg1/ }); const f0 = await page.evaluate(() => window.__fixes); await sleep(d + 500); s = await look(A.ta, A.mic); check('늦게 온 다듬기는 버린다: 칸은 비어 있고 알림이 없다(' + d + ')', fake.calls === c0 + 1 && s.value === '' && (await page.evaluate(() => window.__fixes)) === f0 && !s.toasts.some((x) => /다듬음/.test(x)), { calls: fake.calls - c0, s }); }
  fake.delay = 100; await talk('ve-a', blur); await until(async () => /Seg0/.test((await look(A.ta, A.mic)).value), 8000); await sentBy('이미 온 다듬기는 보낸 글에 들어 있다', () => page.keyboard.press('Enter'), { ...A, text: /Seg0/ });
  // 그림: 녹음 중과 보내는 중
  await talk('ve-a', blur); await page.screenshot({ path: path.join(OUT, TAG + '-pane-recording.png') }); await page.keyboard.press('Enter'); await sleep(90); await page.screenshot({ path: path.join(OUT, TAG + '-pane-sending.png') }); await sleep(1500); await take();
  if ((await look(A.ta, A.mic)).state !== 'idle') await clean(A.ta, A.mic);

  // ---------- 명령줄 ----------
  await page.evaluate(() => document.querySelector('[data-action=talks-canvas]').click()); await sleep(1500); const C = { ta: BAR, mic: BMIC };
  const say = async () => { await page.focus(BAR); await sleep(300); await page.fill(BAR, '@ve-a '); await sleep(100); await blur(); await page.click(BMIC); return heard(BAR, BMIC); };
  fake.delay = 4000; s = await say(); check('명령줄: 마이크를 누르면 입력칸에 초점이 간다', s && s.focus === 'field', s); await sentBy('명령줄: 초점 없이 마이크 → Enter(다듬기 4000ms)', () => page.keyboard.press('Enter'), { ...C, text: /^@ve-a seg/ });
  call('settings.set', { key: 'voiceFix', value: false });
  await say(); await sentBy('명령줄: 초점 없이 마이크 → Enter', () => page.keyboard.press('Enter'), { ...C, text: /^@ve-a seg/ });
  await say(); await sentBy('명령줄: Ctrl+Enter는 스티어링', () => page.keyboard.press('Control+Enter'), { ...C, text: /^@ve-a seg/, steer: true });
  await say(); await blur(); await sentBy('명령줄: 초점이 빠진 뒤 Enter', () => page.keyboard.press('Enter'), { ...C, text: /^@ve-a seg/ });
  await say(); await page.screenshot({ path: path.join(OUT, TAG + '-bar-recording.png') }); await page.focus(BAR); await page.keyboard.press('Enter'); await sleep(90); await page.screenshot({ path: path.join(OUT, TAG + '-bar-sending.png') }); await sleep(1500); await take();
  await page.focus(BAR); await sleep(300); await page.fill(BAR, ''); await blur(); await page.click(BMIC); s = await heard(BAR, BMIC); check('명령줄: 빈 칸에서 시작하면 저절로 붙은 태그 뒤에 들은 글이 온다', s && /^(@ve-[abc] )?seg0/.test(s.value) && s.focus === 'field', s); await clean(BAR, BMIC);
  if (TAG === 'after') check('누른 뒤 곧 "보내는 중"이 보인다', times.filter((x) => !/여는 중/.test(x.name)).every((x) => x.saw != null && x.saw < 150), times.map((x) => x.saw));
  check('페이지 오류 없음', !errs.length, errs);
} catch (e) { check('시험이 끝까지 돌았다', false, e.stack || e.message); } finally {
  await closeApp(app); srv.close();
  for (const a of [['terminal', 'stop', '--yes'], ['backend', 'stop']]) try { log(atrium(...a).trim().slice(0, 160)); } catch (e) { log(a[0] + ' stop ' + e.message.slice(0, 120)); }
  const bad = results.filter((r) => !r.ok); fs.writeFileSync(path.join(OUT, 'times-' + TAG + '.json'), JSON.stringify(times, null, 1)); fs.writeFileSync(path.join(OUT, 'result-' + TAG + '.json'), JSON.stringify(results, null, 1));
  log(times.map((x) => x.ms + 'ms(표시 ' + x.saw + ') ' + x.name).join('\n')); log((bad.length ? 'FAIL ' : 'OK ') + (results.length - bad.length) + '/' + results.length); process.exit(bad.length ? 1 : 0);
}
