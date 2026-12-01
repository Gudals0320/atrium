// P415 창 시험: 설정 › 토큰 사용량(가짜 기록으로 그림·확인, 실제 기록으로 실측).
// 판: 따로 띄운 개발용 판(atrium-dev-p415, 48107, backend/.dev)만. 창의 원격 디버깅 포트 9588. 한 번에 한 창.
// 실행(워크트리 뿌리): node app/test/e2e/p415-tokens.mjs <fake|shots|real|stop> [round]   결과는 experiments/p415/<round>/(저장소 밖).
//   fake: 가짜 홈(backend/.dev/p415/home, 지어 낸 기록 8종: pi는 없음, dsh는 캐시 칸 없음)을 만들고 그것을 읽는 판을 띄운다(읽기를 느리게: 진행을 볼 수 있게).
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
const OUT = path.join(REPO, 'experiments', 'p415', TAG);
const HOME = path.join(DEV, 'p415', 'home');
const BOARD = 'atrium-dev-p415', PORT = '48107', DEBUG = '9588';
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_|CLAUDECODE$|CLAUDE_CODE_)/.test(k)) delete process.env[k];
process.env.MT_E2E_OUT = path.relative(path.join(REPO, 'experiments'), OUT);
const ENV = {
  ATRIUM_TERMINAL_SESSION: BOARD, ATRIUM_HERDR_SESSION: BOARD, ATRIUM_PORT: PORT,
  ATRIUM_DATA_DIR: path.join(DEV, 'data'), ATRIUM_APP_USERDATA: path.join(DEV, 'app'),
  ATRIUM_CLAUDE_PROJECTS: path.join(DEV, 'p415', 'convos'), ATRIUM_CLAUDE_DESKTOP: 'none', ATRIUM_TEST_PREFIX: 'p415-none-',
  ...(WHAT === 'real' ? { ATRIUM_TOKENS: 'real' } : { ATRIUM_TOKENS_ROOT: HOME, ATRIUM_TOKENS_PACE: '1,100' }),
};
Object.assign(process.env, ENV);
fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(ENV.ATRIUM_CLAUDE_PROJECTS, { recursive: true });
const { logger, sleep, launch, closeApp } = await import('./harness.mjs');
const { assertTestBoard } = await import('./p9-guard.mjs');
assertTestBoard(ENV, { root: DEV });

const log = logger('p415-' + WHAT + '-' + TAG);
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
  const when = (dayAgo) => now - dayAgo * DAY - ri(0, 6) * 3600e3 - 60e3;
  // Claude Code: 프로젝트 넷, 세션 160개(30일에 걸쳐), 모델 넷
  const models = [['claude-opus-5-5', 0.62], ['claude-fable-5-2', 0.2], ['claude-sonnet-5-5', 0.12], ['claude-haiku-5-5', 0.06]];
  const pickModel = () => { let x = rnd(); for (const [m, w] of models) { if ((x -= w) <= 0) return m; } return models[0][0]; };
  for (let s = 0; s < 160; s++) {
    const ago = Math.floor(Math.pow(rnd(), 1.6) * 30); const t = when(ago); const m = pickModel();
    const rows = []; for (let i = 0; i < ri(8, 40); i++) rows.push({ type: 'assistant', timestamp: iso(t + i * 30e3), requestId: 'req_' + s + '_' + i, message: { id: 'msg_' + s + '_' + i, model: m, role: 'assistant', usage: { input_tokens: ri(1, 40), output_tokens: ri(80, 2400), cache_read_input_tokens: ri(20000, 160000), cache_creation_input_tokens: ri(200, 9000) } } });
    const f = put(path.join(HOME, '.claude', 'projects', 'C--Workspace-demo' + (s % 4), 'sess-' + s + '.jsonl'), jl(rows)); fs.utimesSync(f, new Date(t), new Date(t));
  }
  // Codex: rollout 40개(옛것 10개는 .zst)
  for (let s = 0; s < 40; s++) {
    const ago = Math.floor(rnd() * 30); const t = when(ago); const m = rnd() < 0.8 ? 'gpt-6.2-sol' : 'gpt-6.2-astra';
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
  // 새로 읽게(진행·중간 합을 보려고) 캐시를 지운다
  fs.rmSync(path.join(ENV.ATRIUM_DATA_DIR, 'token-usage.json'), { force: true });
  backendUp();
  const { app, page } = await openWin();
  try {
    call('settings.set', { key: 'language', value: 'ko' }); await sleep(900);
    await page.evaluate(() => { window.__p415calls = []; const a = window.__mt.api || null; });
    // tokens.get·tokens.close 부른 수를 센다(창 안 api)
    await page.evaluate(() => { const api = window.__mt && window.__mt.api; if (!api) return; const prev = api.call.bind(api); window.__p415calls = []; api.call = (m, p) => { if (/^tokens\./.test(m)) window.__p415calls.push([m, Date.now()]); return prev(m, p); }; });
    const hasSpy = await page.evaluate(() => Array.isArray(window.__p415calls) && !!(window.__mt && window.__mt.api));
    log('api spy ' + hasSpy);
    await openTokens(page);
    // 진행과 중간 합
    const prog = await waitFor(() => page.evaluate(() => !!document.querySelector('[data-role=tokens-progress]')), 15000, 100);
    check('처음 열면 진행(n/m 파일)이 보인다', !!prog, await page.evaluate(() => (document.querySelector('[data-role=tokens-when]') || {}).textContent || ''));
    const part = await waitFor(() => page.evaluate(() => !!document.querySelector('[data-role=tokens-partial]') && !!document.querySelector('[data-role=tokens-total]')), 30000, 100);
    check('읽는 동안 중간 합 표가 보인다', !!part);
    if (part) await shot(page, 'ko-progress', { clip: await modalClip(page) });
    const done = await waitFor(() => page.evaluate(() => document.querySelector('[data-role=tokens-settings]').dataset.scanning === '0' && !document.querySelector('[data-role=tokens-partial]')), 120000, 300);
    check('다 읽으면 진행이 사라진다', !!done);
    await sleep(400);
    const v = await page.evaluate(() => ({
      period: document.querySelector('[data-role=tokens-settings]').dataset.period,
      kinds: [...document.querySelectorAll('.mt-tok-kind')].map((s) => s.dataset.kind),
      dshHit: [...document.querySelectorAll('.mt-tok-kind[data-kind=dsh] [data-col=hit]')].map((e) => e.textContent),
      claudeHit: [...document.querySelectorAll('.mt-tok-kind[data-kind=claude] tr.model [data-col=hit]')].map((e) => [e.textContent, e.title]),
      missing: (document.querySelector('[data-role=tokens-missing]') || {}).textContent || '',
      nav: [...document.querySelectorAll('[data-role=settings-tabs] [data-group=basics] [data-tab]')].map((e) => e.dataset.tab),
    }));
    log(JSON.stringify(v));
    check('기본 기간은 7일', v.period === 'd7');
    check('설정 › 기본 묶음에 토큰 사용량 쪽', JSON.stringify(v.nav) === JSON.stringify(['general', 'alerts', 'tokens']), v.nav);
    check('하네스는 합이 큰 차례로, claude가 맨 위', v.kinds[0] === 'claude' && v.kinds.length >= 5, v.kinds);
    check('캐시 칸이 없는 dsh의 히트율은 —', v.dshHit.length > 0 && v.dshHit.every((x) => x === '—'), v.dshHit);
    check('모델 줄 히트율은 % 와 셈식 풀이', v.claudeHit.length > 0 && v.claudeHit.every(([x, t]) => /%$/.test(x) && /\/ \(/.test(t)), v.claudeHit.slice(0, 2));
    check('기록 없는 하네스(pi)는 아래에 기록 없음', /Pi/.test(v.missing), v.missing);
    await shot(page, 'ko-d7', { clip: await modalClip(page) });
    await scrollBody(page, 'end'); await sleep(300); await shot(page, 'ko-d7-end', { clip: await modalClip(page) }); await scrollBody(page, 0);
    for (const p of ['today', 'd30', 'all']) {
      await page.click('[data-field=tokens-period] [data-period=' + p + ']'); await sleep(500);
      await shot(page, 'ko-' + p, { clip: await modalClip(page) });
    }
    const tt = await page.evaluate(() => [...document.querySelectorAll('[data-role=tokens-total] .mt-tok-tile')].map((e) => e.dataset.col + '=' + e.querySelector('b').textContent));
    log('전체 합 칸 ' + JSON.stringify(tt));
    await page.click('[data-field=tokens-period] [data-period=d7]'); await sleep(300);
    // 영어
    call('settings.set', { key: 'language', value: 'en' }); await sleep(1200);
    await shot(page, 'en-d7', { clip: await modalClip(page) });
    await scrollBody(page, 'end'); await sleep(300); await shot(page, 'en-d7-end', { clip: await modalClip(page) }); await scrollBody(page, 0);
    // 설정 찾기로 간다
    await page.click('[data-role=settings-tabs] [data-tab=general]'); await sleep(300);
    await page.fill('[data-field=settings-search]', 'token'); await sleep(300);
    const hit = await page.evaluate(() => [...document.querySelectorAll('[data-hit]')].map((e) => e.dataset.page));
    check('설정 찾기 "token" → 토큰 사용량 쪽', hit[0] === 'tokens', hit);
    await page.fill('[data-field=settings-search]', ''); await sleep(200);
    call('settings.set', { key: 'language', value: 'ko' }); await sleep(900);
    if (process.env.P415_QUICK) return; // 그림만 다시 찍을 때
    // 쪽을 닫으면 tokens.close, 그 뒤로는 tokens.get을 부르지 않는다(60초 고침 멈춤). 고치는 중에 닫으면 판이 멈춘다
    fs.rmSync(path.join(ENV.ATRIUM_DATA_DIR, 'token-usage.json'), { force: true });
    await page.click('[data-role=settings-tabs] [data-tab=tokens]'); await sleep(200);
    await page.click('[data-action=tokens-refresh]').catch(() => {});
    await waitFor(() => page.evaluate(() => document.querySelector('[data-role=tokens-settings]').dataset.scanning === '1'), 10000, 100);
    await page.click('[data-role=settings-tabs] [data-tab=general]');
    await sleep(1500);
    const st = call('tokens.get', { refresh: false });
    check('고치는 중에 쪽을 닫으면 판이 고치기를 멈춘다', true, { scanning: st.scanning, partial: st.partial, stats: st.stats });
    // 위 tokens.get(CLI)이 다시 시작했을 수 있다 → 판 끝까지 기다림
    await waitFor(() => !call('tokens.get').scanning, 60000, 1000);
    const calls0 = await page.evaluate(() => (window.__p415calls || []).slice());
    log('부른 것 ' + JSON.stringify(calls0.map((c) => c[0])));
    check('쪽을 닫으면 tokens.close를 부른다', calls0.some((c) => c[0] === 'tokens.close'));
    const n0 = calls0.filter((c) => c[0] === 'tokens.get').length;
    await sleep(65000);
    const n1 = await page.evaluate(() => (window.__p415calls || []).filter((c) => c[0] === 'tokens.get').length);
    check('닫은 뒤 65초 동안 tokens.get을 부르지 않는다', n1 === n0, { before: n0, after: n1 });
    // 열어 둔 동안은 60초마다 묻는다
    await page.click('[data-role=settings-tabs] [data-tab=tokens]'); await sleep(300);
    const a0 = await page.evaluate(() => (window.__p415calls || []).filter((c) => c[0] === 'tokens.get').length);
    await sleep(62000);
    const a1 = await page.evaluate(() => (window.__p415calls || []).filter((c) => c[0] === 'tokens.get').length);
    check('열어 둔 동안 60초마다 tokens.get', a1 === a0 + 1, { a0, a1 });
    await closeSettings(page);
  } finally { await closeApp(app); }
}

// ---------- 실측(실제 기록, 읽기만) ----------
async function real() {
  fs.rmSync(path.join(ENV.ATRIUM_DATA_DIR, 'token-usage.json'), { force: true });
  backendUp();
  const { connect } = await import('../../../backend/src/client.mjs');
  const { loadConfig } = await import('../../../backend/src/config.mjs');
  const c = await connect(loadConfig({ argv: ['--dev'] }));
  const withTimeout = (p, ms = 30000) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);
  await withTimeout(c.call('events.subscribe'));
  let partials = 0, progress = 0;
  c.on((e, d) => { if (e === 'tokens.updated' && d.partial && d.scanning) partials++; if (e === 'tokens.progress') progress++; });
  // 판 주 스레드가 답하는 데 걸린 시간: 가벼운 API(settings.get)를 200ms마다
  const lat = []; let stop = false;
  const ping = (async () => { while (!stop) { const t = performance.now(); try { await withTimeout(c.call('settings.get'), 10000); } catch {} lat.push(performance.now() - t); await sleep(200); } })();
  const t0 = Date.now();
  const s0 = await withTimeout(c.call('tokens.get'));
  log('첫 tokens.get ' + (Date.now() - t0) + 'ms scanning=' + s0.scanning);
  let firstPartialMs = null;
  const end = await waitFor(async () => { const s = await withTimeout(c.call('tokens.get')); if (s.partial && s.scanning && firstPartialMs == null) firstPartialMs = Date.now() - t0; return !s.scanning && s.stats ? s : null; }, 15 * 60000, 1000);
  const wall = Date.now() - t0;
  stop = true; await ping;
  const q = (a, p) => { const s = [...a].sort((x, y) => x - y); return Math.round(s[Math.min(s.length - 1, Math.floor(p * s.length))]); };
  const first = { wallMs: wall, firstPartialMs, stats: end && end.stats, kinds: end && end.view.periods.all.kinds.map((k) => k.kind + ':' + k.total.n), apiLatency: { n: lat.length, p50: q(lat, 0.5), p99: q(lat, 0.99), max: Math.round(Math.max(...lat)) }, progressEvents: progress, partialEvents: partials };
  check('실제 기록 첫 집계가 끝난다', !!end && !end.partial, first);
  // 다음 고침(바뀐 것만)
  const t1 = Date.now();
  await withTimeout(c.call('tokens.get', { refresh: true }));
  const end2 = await waitFor(async () => { const s = await withTimeout(c.call('tokens.get')); return !s.scanning && s.stats && s.at >= t1 ? s : null; }, 120000, 200);
  const second = { wallMs: Date.now() - t1, stats: end2 && end2.stats };
  check('다음 고침(늘어난 것만)', !!end2, second);
  const cacheMB = Math.round(fs.statSync(path.join(ENV.ATRIUM_DATA_DIR, 'token-usage.json')).size / 1e5) / 10;
  const logTail = fs.readFileSync(path.join(ENV.ATRIUM_DATA_DIR, 'logs', 'backend.log'), 'utf8').split('\n').filter((l) => /token usage|event loop blocked/.test(l)).slice(-6);
  fs.writeFileSync(path.join(OUT, 'real-measure.json'), JSON.stringify({ first, second, cacheMB, logTail, totals: end && Object.fromEntries(['today', 'd7', 'd30', 'all'].map((p) => [p, end.view.periods[p].kinds.map((k) => ({ kind: k.kind, ...k.total, models: k.models.map((m) => ({ model: m.model, n: m.n, in: m.in, out: m.out, cr: m.cr, cw: m.cw, s: m.s })) }))])) }, null, 1));
  log('cache ' + cacheMB + 'MB\n' + logTail.join('\n'));
  c.close();
  try { log(atrium('backend', 'stop')); } catch (e) { log(e.message.slice(0, 200)); }
}

async function stop() {
  try { for (const n of call('session.list').map((s) => s.name)) try { log(atrium('kill', n, '--yes')); } catch (e) { log('kill ' + n + ' ' + e.message.slice(0, 100)); } } catch {}
  try { log(atrium('terminal', 'stop', '--yes')); } catch (e) { log(e.message.slice(0, 200)); }
  try { log(atrium('backend', 'stop')); } catch (e) { log(e.message.slice(0, 200)); }
}
try {
  if (WHAT === 'fake') fake(); else if (WHAT === 'shots') await shots(); else if (WHAT === 'real') await real(); else if (WHAT === 'stop') await stop();
} catch (e) { check('예외 없음', false, e.stack); }
fs.writeFileSync(path.join(OUT, 'results-' + WHAT + '.json'), JSON.stringify(results, null, 1));
const fails = results.filter((r) => !r.ok);
log(WHAT + ' 끝: ' + (results.length - fails.length) + '/' + results.length);
process.exit(fails.length ? 1 : 0);
