// P426 창 시험: 설정 › 토큰 사용량 그래프(기본 기간 전체, 날·주·달 막대, 눈금·범례·칸마다 값). p415-tokens.mjs의 가짜 기록을 길게(P426_DAYS일, 기본 120) 늘렸다.
// 판: 따로 띄운 개발용 판(atrium-dev-p426, 48118, backend/.dev)만. 창의 원격 디버깅 포트 9599. 한 번에 한 창.
// 실행(워크트리 뿌리): node app/test/e2e/p426-chart.mjs <fake|shots|stop> [round]   결과는 experiments/p426/<round>/(저장소 밖).
//   shots: 기본 기간이 전체인지, 7일·30일·전체의 칸 수와 단위, 막대 높이가 합에 비례하는지, 붙은 기둥(각진 끝, 칸을 거의 채움)·평균선, ←→ 키·마우스로 칸 값이 뜨는지 보고 ko·en 그림을 찍는다.
//   fake: 가짜 홈(backend/.dev/p426/home, 지어 낸 기록 8종: pi는 없음, dsh는 캐시 칸 없음)을 만들고 그것을 읽는 판을 띄운다.
//   shots: 창으로 쪽을 열어 진행·중간 합·표·기간·히트율 "—"·쪽 닫기(tokens.close·60초 고침 멈춤)를 보고 ko·en 그림을 찍는다.
//   real: 판을 실제 기록(ATRIUM_TOKENS=real, 읽기만)으로 다시 띄워 첫 집계·다음 고침 시간, 그동안 판 API 답 지연(주 스레드), worker CPU·힙 정점을 잰다(창 없음).
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';

const WHAT = process.argv[2] || 'shots';
const TAG = process.argv[3] || 'r1';
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev');
const OUT = path.join(REPO, 'experiments', 'p426', TAG);
const HOME = path.join(DEV, 'p426', 'home');
const BOARD = 'atrium-dev-p426', PORT = '48118', DEBUG = '9599';
const SPAN = Number(process.env.P426_DAYS || 120);
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_|CLAUDECODE$|CLAUDE_CODE_)/.test(k)) delete process.env[k];
process.env.MT_E2E_OUT = path.relative(path.join(REPO, 'experiments'), OUT);
const ENV = {
  ATRIUM_TERMINAL_SESSION: BOARD, ATRIUM_HERDR_SESSION: BOARD, ATRIUM_PORT: PORT,
  ATRIUM_DATA_DIR: path.join(DEV, 'data'), ATRIUM_APP_USERDATA: path.join(DEV, 'app'),
  ATRIUM_CLAUDE_PROJECTS: path.join(DEV, 'p426', 'convos'), ATRIUM_CLAUDE_DESKTOP: 'none', ATRIUM_TEST_PREFIX: 'p426-none-',
  ATRIUM_TOKENS_ROOT: HOME,
};
Object.assign(process.env, ENV);
fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(ENV.ATRIUM_CLAUDE_PROJECTS, { recursive: true });
const { logger, sleep, launch, closeApp } = await import('./harness.mjs');
const { assertTestBoard } = await import('./p9-guard.mjs');
assertTestBoard(ENV, { root: DEV });

const log = logger('p426-' + WHAT + '-' + TAG);
const atrium = (...a) => execFileSync(process.execPath, [path.join(REPO, 'backend', 'bin', 'atrium.mjs'), '--dev', ...a], { encoding: 'utf8', env: process.env, timeout: 180000 });
const call = (m, p = {}) => JSON.parse(atrium('--json', 'call', m, JSON.stringify(p)));
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); log((ok ? 'PASS ' : 'FAIL ') + name + (detail ? ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 1600)) : '')); };
const AWAKE = ['--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'];
const shot = (pg, name, opts = {}) => pg.screenshot({ path: path.join(OUT, name + '.png'), ...opts }).then(() => log('그림 ' + name + '.png')).catch((e) => log('스크린숏 실패 ' + name + ' ' + e.message.slice(0, 80)));
async function waitFor(fn, ms = 120000, every = 500) { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) return null; await sleep(every); } }
// 판을 다시 띄운다(env가 바뀌었을 수 있다). 끈 직후에는 판 DB가 잠겨 있을 수 있어 몇 번 다시
const backendUp = () => {
  try { log(atrium('backend', 'stop')); } catch {}
  for (let i = 0; ; i++) {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 3000);
    try { log(atrium('backend', 'start').slice(0, 200)); return; } catch (e) { if (i >= 4) throw e; log('다시 띄우기 ' + (i + 1) + ': ' + String(e.message).split(String.fromCharCode(10))[1]); }
  }
};

// ---------- 지어 낸 기록 ----------
const DAY = 86400000;
let seed = 7; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const ri = (a, b) => Math.round(a + rnd() * (b - a));
const iso = (ms) => new Date(ms).toISOString();
const put = (f, text) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); return f; };
const jl = (rows) => rows.map((r) => JSON.stringify(r)).join('\n') + '\n';
const vint = (n) => { const b = []; do { let x = n % 128; n = Math.floor(n / 128); if (n) x |= 128; b.push(x); } while (n); return Buffer.from(b); };
const pv = (no, v) => Buffer.concat([vint(no * 8), vint(v)]);
const pb = (no, buf) => { const b = Buffer.isBuffer(buf) ? buf : Buffer.from(String(buf)); return Buffer.concat([vint(no * 8 + 2), vint(b.length), b]); };
function fake() {
  fs.rmSync(HOME, { recursive: true, force: true });
  const now = Date.now();
  // 그날 9~15시(그날을 넘지 않게). 이틀 전은 비운다(빈 날 바닥 표시를 보려고)
  const when = (dayAgo) => { if (dayAgo === 2) dayAgo = 3; const d = new Date(now - dayAgo * DAY); d.setHours(9 + ri(0, 6), 0, 0, 0); return Math.min(d.getTime(), now - 60e3); };
  // Claude Code: 프로젝트 넷, 세션 160개(30일에 걸쳐), 모델 넷
  const models = [['claude-opus-5-5', 0.62], ['claude-fable-5-2', 0.2], ['claude-sonnet-5-5', 0.12], ['claude-haiku-5-5', 0.06]];
  const pickModel = () => { let x = rnd(); for (const [m, w] of models) { if ((x -= w) <= 0) return m; } return models[0][0]; };
  for (let s = 0; s < Math.round(160 * SPAN / 30); s++) {
    let ago = Math.floor(Math.pow(rnd(), 1.6) * SPAN); if (ago === 2) ago = 3; const t = when(ago); const m = pickModel();
    const rows = []; for (let i = 0; i < ri(8, 40); i++) rows.push({ type: 'assistant', timestamp: iso(t + i * 30e3), requestId: 'req_' + s + '_' + i, message: { id: 'msg_' + s + '_' + i, model: m, role: 'assistant', usage: { input_tokens: ri(1, 40), output_tokens: ri(80, 2400), cache_read_input_tokens: ri(20000, 160000), cache_creation_input_tokens: ri(200, 9000) } } });
    const f = put(path.join(HOME, '.claude', 'projects', 'C--Workspace-demo' + (s % 4), 'sess-' + s + '.jsonl'), jl(rows)); fs.utimesSync(f, new Date(t), new Date(t));
  }
  // Codex: rollout 40개(옛것 10개는 .zst)
  for (let s = 0; s < Math.round(40 * SPAN / 30); s++) {
    let ago = Math.floor(rnd() * SPAN); if (ago === 2) ago = 4; const t = when(ago); const m = rnd() < 0.8 ? 'gpt-6.2-sol' : 'gpt-6.2-astra';
    const id = '019d0000-0000-7000-8000-' + String(s).padStart(12, '0');
    const rows = [{ timestamp: iso(t), type: 'turn_context', payload: { model: m } }]; let tot = [0, 0, 0];
    for (let i = 0; i < ri(5, 30); i++) { const inp = ri(8000, 60000), cached = Math.round(inp * (0.6 + rnd() * 0.35)), out = ri(100, 3000); tot = [tot[0] + inp, tot[1] + cached, tot[2] + out]; rows.push({ timestamp: iso(t + i * 20e3), type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { input_tokens: tot[0], cached_input_tokens: tot[1], output_tokens: tot[2] }, last_token_usage: { input_tokens: inp, cached_input_tokens: cached, output_tokens: out } } } }); }
    const d = new Date(t); const dir = path.join(HOME, '.codex', 'sessions', String(d.getFullYear()), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0'));
    const name = 'rollout-' + iso(t).slice(0, 19).replace(/:/g, '-') + '-' + id + '.jsonl';
    const f = s < 10 ? put(path.join(dir, name + '.zst'), zlib.zstdCompressSync(Buffer.from(jl(rows)))) : put(path.join(dir, name), jl(rows)); fs.utimesSync(f, d, d);
  }
  // Antigravity: 대화 셋
  fs.mkdirSync(path.join(HOME, '.gemini', 'antigravity-cli', 'conversations'), { recursive: true });
  for (let c = 0; c < 3; c++) {
    const db = new DatabaseSync(path.join(HOME, '.gemini', 'antigravity-cli', 'conversations', 'conv-' + c + '.db'));
    db.exec('CREATE TABLE steps (idx integer PRIMARY KEY, metadata blob); CREATE TABLE gen_metadata (idx integer PRIMARY KEY, data blob, size integer)');
    const t = when(c * 3);
    for (let i = 0; i < 12; i++) {
      db.prepare('INSERT INTO steps VALUES (?, ?)').run(i * 2, pb(1, Buffer.concat([pv(1, Math.floor((t + i * 60e3) / 1000))])));
      const name = c === 2 ? 'Gemini Flash (Low)' : 'Gemini Pro (High)';
      db.prepare('INSERT INTO gen_metadata VALUES (?, ?, 0)').run(i, Buffer.concat([pb(1, Buffer.concat([pb(4, Buffer.concat([pv(2, ri(1500, 12000)), pv(3, ri(50, 900)), pv(5, ri(0, 40000))])), pb(19, 'gemini-demo'), pb(20, Buffer.concat([pb(1, 'last_step_index'), pb(2, String(i * 2))])), pb(21, name)]))]));
    }
    db.close();
  }
  // OmO: 세션 여섯
  for (let s = 0; s < 6; s++) {
    const t = when(ri(0, 12)); const m = s < 4 ? 'claude-opus-5-5' : 'gpt-5.6-sol';
    const rows = [{ type: 'session', id: 'omo' + s, timestamp: iso(t) }];
    for (let i = 0; i < ri(10, 40); i++) rows.push({ type: 'message', id: 'e' + s + '_' + i, timestamp: iso(t + i * 15e3), message: { role: 'assistant', model: m, usage: { input: ri(1, 30), output: ri(100, 1500), cacheRead: ri(10000, 90000), cacheWrite: ri(100, 4000) }, timestamp: t + i * 15e3 } });
    put(path.join(HOME, '.omo', 'agent', 'sessions', '--C--Workspace-demo--', iso(t).replace(/[:.]/g, '-') + '_omo' + s + '.jsonl'), jl(rows));
  }
  // opencode
  fs.mkdirSync(path.join(HOME, '.local', 'share', 'opencode'), { recursive: true });
  const odb = new DatabaseSync(path.join(HOME, '.local', 'share', 'opencode', 'opencode.db'));
  odb.exec('CREATE TABLE session_message (id text, session_id text, type text, seq integer, time_created integer, time_updated integer, data text)');
  for (let i = 0; i < 40; i++) { const t = when(ri(0, 25)); odb.prepare('INSERT INTO session_message VALUES (?, ?, ?, 0, ?, ?, ?)').run('m' + i, 'ses_' + (i % 5), 'assistant', t, t, JSON.stringify({ model: { id: 'deepseek/v4-flash' }, tokens: { input: ri(2000, 9000), output: ri(10, 400), reasoning: ri(0, 200), cache: { read: ri(0, 4000), write: 0 } } })); }
  odb.close();
  // Hermes
  fs.mkdirSync(path.join(HOME, '.hermes'), { recursive: true });
  const hdb = new DatabaseSync(path.join(HOME, '.hermes', 'state.db'));
  hdb.exec('CREATE TABLE sessions (id text PRIMARY KEY, started_at real); CREATE TABLE session_model_usage (session_id text, model text, api_call_count integer, input_tokens integer, output_tokens integer, cache_read_tokens integer, cache_write_tokens integer, first_seen real, last_seen real)');
  for (let s = 0; s < 8; s++) { const t = when(ri(0, 20)) / 1000; hdb.prepare('INSERT INTO sessions VALUES (?, ?)').run('h' + s, t); hdb.prepare('INSERT INTO session_model_usage VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run('h' + s, 'gpt-6.2-sol', ri(5, 60), ri(50000, 300000), ri(1000, 40000), ri(200000, 3000000), 0, t, t); }
  hdb.close();
  // dsh: 캐시 칸 없음
  for (let s = 0; s < 3; s++) {
    const t = when(ri(0, 6)); const rows = [{ type: 'session', id: 'd' + s, time: t }];
    for (let i = 0; i < 12; i++) rows.push({ type: 'assistant/message', time: t + i * 10e3, data: { message: { source: { model: 'deepseek/v4-flash' } }, usage: { inputTokens: ri(6000, 20000), outputTokens: ri(30, 600) } } });
    put(path.join(HOME, '.dsh', 'sessions', '--C--Workspace-demo--', 'd' + s, 'session.v4.jsonl.zstd'), zlib.zstdCompressSync(Buffer.from(jl(rows))));
  }
  fs.rmSync(path.join(ENV.ATRIUM_DATA_DIR, 'token-usage.json'), { force: true });
  log('가짜 홈 ' + HOME);
  backendUp();
}

// ---------- 창 ----------
async function openWin() {
  const { app, page } = await launch({ log, env: { ...ENV }, args: ['--remote-debugging-port=' + DEBUG, ...AWAKE] });
  await app.evaluate(({ BrowserWindow, screen }) => { const w = BrowserWindow.getAllWindows()[0]; const ds = screen.getAllDisplays(); const left = Math.min(...ds.map((d) => d.bounds.x)); const b = w.getBounds(); w.setPosition(left - b.width - 200, 40); }).catch(() => {});
  await sleep(2500);
  await page.setViewportSize({ width: 1500, height: 1000 }).catch(() => {});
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
const scrollBody = (pg, to) => pg.evaluate((y) => { const b = document.querySelector('.mt-set-body'); b.scrollTop = y === 'end' ? b.scrollHeight : y; }, to);

async function shots() {
  backendUp();
  const { app, page } = await openWin();
  try {
    for (const lang of ['ko', 'en']) {
      call('settings.set', { key: 'language', value: lang }); await sleep(900);
      {
        await closeSettings(page);
        await openTokens(page);
        await waitFor(() => page.evaluate(() => document.querySelector('[data-role=tokens-settings]').dataset.scanning === '0' && !!document.querySelector('[data-role=tokens-daily]')), 120000, 300);
        await sleep(300);
        if (lang === 'ko') {
          const p0 = await page.evaluate(() => document.querySelector('[data-role=tokens-settings]').dataset.period);
          check('기본 기간은 전체', p0 === 'all', p0);
        }
        for (const p of ['d7', 'd30', 'all']) {
          await page.click('[data-field=tokens-period] [data-period=' + p + ']'); await sleep(400);
          const g = await page.evaluate(() => { const f = document.querySelector('[data-role=tokens-daily]'); if (!f) return null; const top = f.querySelector('.mt-tok-area').getBoundingClientRect().height; return { unit: f.dataset.unit, n: Number(f.dataset.bars), plotH: Math.round(f.querySelector('.mt-tok-plot').getBoundingClientRect().height), bars: [...f.querySelectorAll('.mt-tok-slot')].map((x) => [Number(x.dataset.total), x.querySelector('.mt-tok-col').getBoundingClientRect().height, x.querySelector('.mt-tok-col').getBoundingClientRect().width, x.getBoundingClientRect().width, getComputedStyle(x.querySelector('.mt-tok-stack')).borderTopLeftRadius]), avg: !!f.querySelector('[data-role=tokens-avg]'), top, labels: [...f.querySelectorAll('.mt-tok-xaxis > span:not(.hide)')].map((x) => x.textContent) }; });
          if (lang === 'ko') {
            check(p + ': 칸 수와 단위', g && (p === 'd7' ? g.n === 7 && g.unit === 'day' : p === 'd30' ? g.n === 30 && g.unit === 'day' : g.unit === (SPAN <= 31 ? 'day' : SPAN <= 182 ? 'week' : 'month')), g && { unit: g.unit, n: g.n, labels: g.labels });
            const nz = g ? g.bars.filter((x) => x[0] > 0) : [];
            const ratio = nz.map((x) => x[1] / x[0]); const okProp = nz.length > 1 && ratio.every((r) => Math.abs(r / ratio[0] - 1) < 0.08 || false);
            check(p + ': 막대 높이가 합에 비례(3px 바닥 밖)', okProp || nz.filter((x) => x[1] > 6).every((x, i, arr) => Math.abs((x[1] / x[0]) / (arr[0][1] / arr[0][0]) - 1) < 0.08), nz.slice(0, 4));
            check(p + ': 붙은 기둥(칸 폭 - 기둥 폭이 1px·8칸 이하 10px 안팎)', g && g.bars.every((x) => x[3] - x[2] <= (g.n <= 8 ? 10.5 : 2.5) && x[3] - x[2] >= 1.5), g && g.bars.slice(0, 2).map((x) => [x[2], x[3]]));
            check(p + ': 각진 끝(둥글리지 않음)', g && g.bars.every((x) => x[4] === '0px'), g && g.bars[0][4]);
            check(p + ': 그래프 높이 208px, 평균선', g && g.plotH === 208 && g.avg, g && [g.plotH, g.avg]);
            if (p === 'd7') check('7일: 빈 날(이틀 전)은 바닥 표시', g.bars.some((x) => x[0] === 0 && x[1] > 0 && x[1] <= 2.5), g.bars.map((x) => x[0]));
          }
          await shot(page, lang + '-' + p, { clip: await modalClip(page) });
        }
        // 키보드: 그래프에 초점 → ← 두 번 → 끝에서 셋째 칸 값
        await page.click('[data-field=tokens-period] [data-period=d7]'); await sleep(300);
        await page.focus('.mt-tok-plot'); await page.keyboard.press('ArrowLeft'); await page.keyboard.press('ArrowLeft'); await sleep(200);
        const tip = await page.evaluate(() => { const tp = document.querySelector('[data-role=tokens-tip]'); const on = document.querySelector('.mt-tok-slot.on'); return tp && on ? { text: tp.textContent, key: on.dataset.key, idx: [...on.parentNode.children].indexOf(on) } : null; });
        if (lang === 'ko') check('←← 키: 끝에서 둘째 칸 앞(5번) 값이 뜬다', tip && tip.idx === 5, tip);
        await shot(page, lang + '-d7-key', { clip: await modalClip(page) });
        // 마우스: 전체에서 가장 큰 칸 위
        await page.click('[data-field=tokens-period] [data-period=all]'); await sleep(300);
        const box = await page.evaluate(() => { const s = [...document.querySelectorAll('.mt-tok-slot')]; const m = s.reduce((a, x) => (Number(x.dataset.total) > Number(a.dataset.total) ? x : a), s[0]); const r = m.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height - 20 }; });
        await page.mouse.move(box.x, box.y); await sleep(250);
        const tip2 = await page.evaluate(() => (document.querySelector('[data-role=tokens-tip]') || {}).textContent || '');
        if (lang === 'ko') check('마우스: 전체 가장 큰 칸의 값', !!tip2, tip2);
        await shot(page, lang + '-all-hover', { clip: await modalClip(page) });
        await page.mouse.move(5, 5);
      }
    }
    call('settings.set', { key: 'language', value: 'ko' }); await sleep(500);
  } finally { await closeApp(app); }
}



async function stop() {
  try { for (const n of call('session.list').map((s) => s.name)) try { log(atrium('kill', n, '--yes')); } catch (e) { log('kill ' + n + ' ' + e.message.slice(0, 100)); } } catch {}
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
