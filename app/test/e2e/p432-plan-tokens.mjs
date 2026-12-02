// P432 창 시험: Claude 요금제 이름(Claude Code 배너와 같은 planDisplayName)과 토큰 사용량 쪽의 Claude Code /stats 안내 한 줄.
// 판: 따로 띄운 개발용 판(atrium-dev-p432, 48124, backend/.dev)만. 창의 원격 디버깅 포트 9605. 한 번에 한 창. 세션은 띄우지 않는다.
// 실행(워크트리 뿌리): node app/test/e2e/p432-plan-tokens.mjs <fake|shots|stop> [round]   결과는 experiments/p432/<round>/(저장소 밖).
//   fake: 가짜 홈(backend/.dev/p432/home)에 Claude Code 기록(응답 하나를 2~3줄, 줄마다 같은 usage)과 그 줄을 다 센 stats-cache.json을 짓는다.
//   shots: 판을 띄운다(요금제·/usage는 판의 진짜 탐침: claude auth status --json, claude -p /usage, 모델 턴 없음. 요금제 이름은 Claude Code 전역 설정 파일의
//     planDisplayName 한 칸). 사용량 펼침의 요금제 이름, 토큰 사용량 쪽(전체)의 안내 줄 ko·en을 찍고, stats-cache.json을 치우면 안내가 사라지는지 본다.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const WHAT = process.argv[2] || 'shots';
const TAG = process.argv[3] || 'r1';
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev');
const OUT = path.join(REPO, 'experiments', 'p432', TAG);
const HOME = path.join(DEV, 'p432', 'home');
const STATS = path.join(HOME, '.claude', 'stats-cache.json');
const BOARD = 'atrium-dev-p432', PORT = '48124', DEBUG = '9605';
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_|MT_HERDR)/.test(k)) delete process.env[k];
for (const k of Object.keys(process.env)) if (/^(CLAUDECODE|CLAUDE_CODE_|CLAUDE_EFFORT|CLAUDE_PID|CLAUDE_AGENT_SDK|ELECTRON_RUN_AS_NODE)/.test(k)) delete process.env[k];
process.env.MT_E2E_OUT = path.relative(path.join(REPO, 'experiments'), OUT);
const ENV = {
  ATRIUM_TERMINAL_SESSION: BOARD, ATRIUM_HERDR_SESSION: BOARD, ATRIUM_PORT: PORT,
  ATRIUM_DATA_DIR: path.join(DEV, 'data'), ATRIUM_APP_USERDATA: path.join(DEV, 'app'),
  ATRIUM_CLAUDE_PROJECTS: path.join(DEV, 'p432', 'convos'), ATRIUM_CLAUDE_DESKTOP: 'none', ATRIUM_TEST_PREFIX: 'p432-none-',
  ATRIUM_TOKENS_ROOT: HOME,
};
Object.assign(process.env, ENV);
fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(ENV.ATRIUM_CLAUDE_PROJECTS, { recursive: true });
const { logger, sleep, launch, closeApp } = await import('./harness.mjs');
const { assertTestBoard } = await import('./p9-guard.mjs');
assertTestBoard(ENV, { root: DEV });

const log = logger('p432-' + WHAT + '-' + TAG);
const atrium = (...a) => execFileSync(process.execPath, [path.join(REPO, 'backend', 'bin', 'atrium.mjs'), '--dev', ...a], { encoding: 'utf8', env: process.env, timeout: 180000 });
const call = (m, p = {}) => JSON.parse(atrium('--json', 'call', m, JSON.stringify(p)));
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); log((ok ? 'PASS ' : 'FAIL ') + name + (detail !== '' ? ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 1600)) : '')); };
const AWAKE = ['--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'];
const shot = (pg, name, opts = {}) => pg.screenshot({ path: path.join(OUT, name + '.png'), ...opts }).then(() => log('그림 ' + name + '.png')).catch((e) => log('스크린숏 실패 ' + name + ' ' + e.message.slice(0, 80)));
async function waitFor(fn, ms = 120000, every = 500) { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) return null; await sleep(every); } }

// ---------- 지어 낸 기록 ----------
const DAY = 86400000;
let seed = 11; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const ri = (a, b) => Math.round(a + rnd() * (b - a));
const iso = (ms) => new Date(ms).toISOString();
const dayOf = (ms) => { const d = new Date(ms); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
function fake() {
  fs.rmSync(HOME, { recursive: true, force: true });
  const now = Date.now();
  const models = ['claude-opus-5-5', 'claude-opus-5-5', 'claude-opus-5-5', 'claude-fable-5-2', 'claude-sonnet-5-5'];
  const mu = {}; const daily = {};
  for (let s = 0; s < 60; s++) {
    const t = now - Math.floor(rnd() * 25) * DAY - ri(1, 6) * 3600e3; const m = models[s % models.length];
    const rows = [];
    for (let i = 0; i < ri(10, 30); i++) {
      const u = { input_tokens: ri(1, 30), output_tokens: ri(100, 2000), cache_read_input_tokens: ri(40000, 180000), cache_creation_input_tokens: ri(500, 8000) };
      const blocks = ['thinking', 'text', 'tool_use'].slice(0, ri(2, 3)); // Claude Code처럼 응답 하나를 내용 조각마다 한 줄씩, 줄마다 같은 usage
      for (const b of blocks) {
        rows.push({ type: 'assistant', timestamp: iso(t + i * 30e3), requestId: 'req_' + s + '_' + i, message: { id: 'msg_' + s + '_' + i, model: m, role: 'assistant', content: [{ type: b }], usage: u } });
        // /stats처럼 줄마다 센다(stats-cache.json)
        const a = (mu[m] ||= { inputTokens: 0, outputTokens: 0, cacheReadInputTokens: 0, cacheCreationInputTokens: 0, webSearchRequests: 0, costUSD: 0, contextWindow: 0, maxOutputTokens: 0 });
        a.inputTokens += u.input_tokens; a.outputTokens += u.output_tokens; a.cacheReadInputTokens += u.cache_read_input_tokens; a.cacheCreationInputTokens += u.cache_creation_input_tokens;
        const d = (daily[dayOf(t)] ||= {}); d[m] = (d[m] || 0) + u.input_tokens + u.output_tokens + u.cache_read_input_tokens + u.cache_creation_input_tokens;
      }
    }
    const f = path.join(HOME, '.claude', 'projects', 'C--Workspace-demo' + (s % 3), 'sess-' + s + '.jsonl');
    fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
    fs.utimesSync(f, new Date(t), new Date(t));
  }
  const days = Object.keys(daily).sort();
  fs.writeFileSync(STATS, JSON.stringify({ version: 5, lastComputedDate: days[days.length - 1], dailyActivity: [], dailyModelTokens: days.map((d) => ({ date: d, tokensByModel: daily[d] })), dailyModelTokensVersion: 5, modelUsage: mu, totalSessions: 60, totalMessages: 0, longestSession: null, firstSessionDate: days[0] + 'T00:00:00.000Z', hourCounts: {} }));
  fs.copyFileSync(STATS, STATS + '.keep');
  log('가짜 홈 ' + HOME);
}

async function openWin() {
  const { app, page } = await launch({ log, env: { ...ENV }, args: ['--remote-debugging-port=' + DEBUG, ...AWAKE] });
  await app.evaluate(({ BrowserWindow, screen }) => { const w = BrowserWindow.getAllWindows()[0]; const ds = screen.getAllDisplays(); const left = Math.min(...ds.map((d) => d.bounds.x)); const b = w.getBounds(); w.setPosition(left - b.width - 200, 40); }).catch(() => {});
  await sleep(2500);
  await page.emulateMedia({ reducedMotion: 'reduce' }).catch(() => {});
  await page.setViewportSize({ width: 1500, height: 1000 }).catch(() => {});
  await page.waitForFunction(() => !document.querySelector('[data-role=splash]'), null, { timeout: 30000 }).catch(() => log('splash 남음'));
  return { app, page };
}
const modalClip = (pg) => pg.$eval('[data-role="settings"]', (e) => { const b = e.getBoundingClientRect(); return { x: Math.max(0, b.x - 4), y: Math.max(0, b.y - 4), width: Math.min(innerWidth, b.width + 8), height: Math.min(innerHeight, b.height + 8) }; });
async function openTokens(pg) {
  if (!(await pg.$('[data-role="settings"]'))) await pg.click('[data-role="top-right"] [data-action="settings-open"]');
  await pg.waitForSelector('[data-role="settings-tabs"] [data-tab="tokens"]', { timeout: 10000 });
  await pg.click('[data-role="settings-tabs"] [data-tab="tokens"]');
  await pg.waitForSelector('[data-role="tokens-settings"]', { timeout: 10000 });
}
const closeSettings = async (pg) => { if (await pg.$('[data-role="settings"]')) { await pg.click('[data-action="settings-close"]').catch(() => {}); await sleep(400); } };
const setLang = async (pg, lang) => { call('settings.set', { key: 'language', value: lang }); await pg.waitForFunction((l) => document.documentElement.lang === l, lang, { timeout: 10000 }).catch(() => {}); await sleep(500); };

async function shots() {
  if (!fs.existsSync(STATS + '.keep')) fake();
  fs.copyFileSync(STATS + '.keep', STATS);
  fs.rmSync(path.join(ENV.ATRIUM_DATA_DIR, 'token-usage.json'), { force: true });
  try { log(atrium('backend', 'stop')); } catch {}
  await sleep(2000);
  log(atrium('backend', 'start').slice(0, 200));
  // 판이 뜰 때 요금제(claude auth status + 전역 설정 파일)와 /usage를 저절로 묻는다
  const plan = await waitFor(() => { const c = call('usage.get').providers.claude; return c && c.plan ? c : null; }, 150000, 2000);
  check('판이 뜨면 Claude 요금제 이름이 생긴다(전역 설정 파일의 planDisplayName)', plan && plan.plan, plan && { plan: plan.plan, source: plan.source });
  const { app, page } = await openWin();
  try {
    for (const lang of ['ko', 'en']) {
      await setLang(page, lang);
      await page.waitForSelector('[data-role=usage] [data-provider=claude]', { timeout: 60000 });
      await page.click('[data-role=usage]');
      await page.waitForSelector('[data-role=usage-list]');
      await page.waitForFunction(() => !document.querySelector('[data-role=usage-probing]'), null, { timeout: 120000 }).catch(() => log('묻는 중이 끝나지 않음'));
      await sleep(500);
      const p = await page.evaluate(() => { const e = document.querySelector('[data-role=usage-provider][data-provider=claude] .mt-usage-plan'); return e ? e.innerText : null; });
      check('[' + lang + '] 사용량 펼침의 Claude 요금제 이름이 판 값과 같고 planTier 이름(Max 20x)이 아니다', p && p === (plan && plan.plan) && !/^Max \d+x$/.test(p), p);
      const clip = await (async () => { const box = await page.locator('[data-role=usage-list]').boundingBox(); const tr = await page.locator('[data-role=top-right]').boundingBox(); return { x: Math.min(box.x, tr.x) - 10, y: tr.y - 10, width: Math.max(box.x + box.width, tr.x + tr.width) - Math.min(box.x, tr.x) + 20, height: box.y + box.height - tr.y + 20 }; })();
      await shot(page, 'plan-' + lang, { clip });
      await page.keyboard.press('Escape'); await sleep(300);
    }
    await setLang(page, 'ko');
    await openTokens(page);
    await page.click('[data-field=tokens-period] [data-period=all]').catch(() => {});
    const done = await waitFor(() => page.evaluate(() => document.querySelector('[data-role=tokens-settings]').dataset.scanning === '0' && !document.querySelector('[data-role=tokens-partial]') && !!document.querySelector('.mt-tok-kind[data-kind=claude]')), 120000, 300);
    check('토큰 사용량을 다 읽는다', !!done);
    await sleep(600);
    const note = () => page.evaluate(() => { const e = document.querySelector('[data-role=tokens-claude-stats]'); return e ? { text: e.innerText, stats: Number(e.dataset.stats), ratio: e.dataset.ratio, inClaude: !!e.closest('.mt-tok-kind[data-kind=claude]') } : null; });
    const st = call('tokens.get');
    const board = st.view.periods.all.kinds.find((k) => k.kind === 'claude').total.sum;
    const n1 = await note();
    check('[ko] Claude Code 표 아래에 /stats 안내 한 줄(두 수와 배수)', n1 && n1.inClaude && n1.stats === st.claudeStats.sum && Number(n1.ratio) > 1.5 && /줄마다/.test(n1.text) && /응답마다/.test(n1.text), { n1, board, stats: st.claudeStats });
    check('판 합에 stats-cache 값을 섞지 않는다(전체 합 < /stats 합)', board < st.claudeStats.sum && st.view.periods.all.total.sum === st.view.periods.all.kinds.reduce((a, k) => a + k.total.sum, 0), { board, stats: st.claudeStats.sum });
    await page.evaluate(() => { const e = document.querySelector('[data-role=tokens-claude-stats]'); if (e) e.scrollIntoView({ block: 'center' }); });
    await sleep(300);
    await shot(page, 'tokens-all-ko', { clip: await modalClip(page) });
    await setLang(page, 'en');
    await page.evaluate(() => { const e = document.querySelector('[data-role=tokens-claude-stats]'); if (e) e.scrollIntoView({ block: 'center' }); });
    await sleep(300);
    const n2 = await note();
    check('[en] the note says per transcript line vs each response once', n2 && /per transcript line/.test(n2.text) && /each response once/.test(n2.text), n2);
    await shot(page, 'tokens-all-en', { clip: await modalClip(page) });
    // stats-cache.json을 치우고 쪽을 다시 열면 안내가 사라진다
    await setLang(page, 'ko');
    await closeSettings(page);
    fs.rmSync(STATS, { force: true });
    await openTokens(page); await sleep(1500);
    const n3 = await note();
    check('stats-cache.json이 없으면 안내 줄이 없다', n3 === null && call('tokens.get').claudeStats === null, n3);
    await page.evaluate(() => { const e = document.querySelector('.mt-tok-kind[data-kind=claude]'); if (e) e.scrollIntoView({ block: 'center' }); });
    await shot(page, 'tokens-all-ko-nostats', { clip: await modalClip(page) });
    fs.copyFileSync(STATS + '.keep', STATS);
    await closeSettings(page);
  } catch (e) { check('shots 예외 없이 끝', false, e.stack); } finally { try { call('settings.set', { key: 'language', value: 'ko' }); } catch {} await closeApp(app); }
}

async function stop() {
  try { log(atrium('terminal', 'stop', '--yes')); } catch (e) { log(e.message.slice(0, 200)); }
  try { log(atrium('backend', 'stop')); } catch (e) { log(e.message.slice(0, 200)); }
}
try {
  if (WHAT === 'fake') fake(); else if (WHAT === 'shots') await shots(); else if (WHAT === 'stop') await stop();
} catch (e) { check('예외 없음', false, e.stack); }
fs.writeFileSync(path.join(OUT, 'results-' + WHAT + '.json'), JSON.stringify(results, null, 1));
const fails = results.filter((r) => !r.ok);
log(WHAT + ' 끝: ' + (results.length - fails.length) + '/' + results.length);
process.exit(fails.length ? 1 : 0);
