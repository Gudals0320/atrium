// P435 창 시험: 토큰 사용량의 더 빠짐없는 출처(보관한 Codex 대화, 지워진 Codex 대화의 Codex 자체 합계, OmO 하위 작업 기록)와
//   ChatGPT 계정(모든 기기) 줄. p415-tokens.mjs를 바탕으로 했다.
// 판: 따로 띄운 개발용 판(atrium-dev-p435, 48127, backend/.dev)만. 창의 원격 디버깅 포트 9608. 한 번에 한 창.
// 실행(워크트리 뿌리): node app/test/e2e/p435-tokens.mjs <fake|shots|real|stop> [round]   결과는 experiments/p435/<round>/(저장소 밖).
//   fake: 가짜 홈(backend/.dev/p435/home: Codex sessions·archived_sessions·state_5.sqlite(지워진 스레드), OmO 세션·하위 작업, 그 밖 몇 종)과
//         가짜 codex app-server(계정 합계)를 만들고 그것을 읽는 판을 띄운다.
//   shots: 창으로 쪽을 열어 지워진 대화 줄(합계만)·출처 줄·일별 막대의 따로 쌓은 몫·계정 줄(합계에 더하지 않음)을 보고 ko·en 그림을 찍는다.
//   real: 판을 실제 기록(ATRIUM_TOKENS=real, 읽기만)과 실제 codex app-server(계정 합계, 모델 턴 없음)로 다시 띄워 첫 집계 시간·하네스별 합을 잰다(창 없음).
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';

const WHAT = process.argv[2] || 'shots';
const TAG = process.argv[3] || 'r1';
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev');
const OUT = path.join(REPO, 'experiments', 'p435', TAG);
const HOME = path.join(DEV, 'p435', 'home');
const FAKE_CODEX = path.join(DEV, 'p435', 'fake-codex.mjs');
const BOARD = 'atrium-dev-p435', PORT = '48127', DEBUG = '9608';
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_|CLAUDECODE$|CLAUDE_CODE_)/.test(k)) delete process.env[k];
process.env.MT_E2E_OUT = path.relative(path.join(REPO, 'experiments'), OUT);
const ENV = {
  ATRIUM_TERMINAL_SESSION: BOARD, ATRIUM_HERDR_SESSION: BOARD, ATRIUM_PORT: PORT,
  ATRIUM_DATA_DIR: path.join(DEV, 'data'), ATRIUM_APP_USERDATA: path.join(DEV, 'app'),
  ATRIUM_CLAUDE_PROJECTS: path.join(DEV, 'p435', 'convos'), ATRIUM_CLAUDE_DESKTOP: 'none', ATRIUM_TEST_PREFIX: 'p435-none-',
  ...(WHAT === 'real' ? { ATRIUM_TOKENS: 'real', ATRIUM_TOKENS_ACCOUNT: 'codex' } : { ATRIUM_TOKENS_ROOT: HOME, ATRIUM_TOKENS_ACCOUNT: '"' + process.execPath + '" "' + FAKE_CODEX + '"' }),
};
Object.assign(process.env, ENV);
fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(ENV.ATRIUM_CLAUDE_PROJECTS, { recursive: true });
const { logger, sleep, launch, closeApp } = await import('./harness.mjs');
const { assertTestBoard } = await import('./p9-guard.mjs');
assertTestBoard(ENV, { root: DEV });

const log = logger('p435-' + WHAT + '-' + TAG);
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
  // Claude Code: 세션 30개(이 시험의 주인공이 아니라 크기 비교용)
  for (let s = 0; s < 30; s++) {
    const ago = Math.floor(rnd() * 30); const t = when(ago);
    const rows = []; for (let i = 0; i < ri(8, 30); i++) rows.push({ type: 'assistant', timestamp: iso(t + i * 30e3), requestId: 'req_' + s + '_' + i, message: { id: 'msg_' + s + '_' + i, model: 'claude-opus-5-5', role: 'assistant', usage: { input_tokens: ri(1, 40), output_tokens: ri(80, 2400), cache_read_input_tokens: ri(20000, 120000), cache_creation_input_tokens: ri(200, 9000) } } });
    put(path.join(HOME, '.claude', 'projects', 'C--Workspace-demo', 'sess-' + s + '.jsonl'), jl(rows));
  }
  // Codex: 살아 있는 rollout 24개, 보관한 rollout 8개(archived_sessions), state_5.sqlite(모든 스레드 + rollout이 지워진 스레드 6개)
  const threads = [];
  const rollout = (s, archived) => {
    const ago = archived ? ri(12, 29) : Math.floor(rnd() * 30); const t = when(ago); const m = rnd() < 0.7 ? 'gpt-6.2-sol' : 'gpt-6.2-astra';
    const id = '019d0000-0000-7000-8000-' + String(s).padStart(12, '0');
    const rows = [{ timestamp: iso(t), type: 'turn_context', payload: { model: m } }]; let tot = [0, 0, 0];
    for (let i = 0; i < ri(5, 30); i++) { const inp = ri(8000, 60000), cached = Math.round(inp * (0.6 + rnd() * 0.35)), out = ri(100, 3000); tot = [tot[0] + inp, tot[1] + cached, tot[2] + out]; rows.push({ timestamp: iso(t + i * 20e3), type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { input_tokens: tot[0], cached_input_tokens: tot[1], output_tokens: tot[2] }, last_token_usage: { input_tokens: inp, cached_input_tokens: cached, output_tokens: out } } } }); }
    const d = new Date(t); const dir = archived ? path.join(HOME, '.codex', 'archived_sessions') : path.join(HOME, '.codex', 'sessions', String(d.getFullYear()), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0'));
    const name = 'rollout-' + iso(t).slice(0, 19).replace(/:/g, '-') + '-' + id + '.jsonl';
    const f = put(path.join(dir, name), jl(rows)); fs.utimesSync(f, d, d);
    threads.push({ id, path: f, at: t, tok: tot[0] + tot[2], model: m });
  };
  for (let s = 0; s < 24; s++) rollout(s, false);
  for (let s = 24; s < 32; s++) rollout(s, true);
  const deleted = [];
  for (let s = 40; s < 46; s++) { const t = when(ri(3, 29)); deleted.push({ id: '019d0000-0000-7000-8000-' + String(s).padStart(12, '0'), path: path.join(HOME, '.codex', 'sessions', 'gone', 'rollout-x-' + s + '.jsonl'), at: t, tok: ri(2e6, 9e6), model: 'gpt-6.1-sol' }); }
  const sdb = new DatabaseSync(path.join(HOME, '.codex', 'state_5.sqlite'));
  sdb.exec('CREATE TABLE threads (id TEXT PRIMARY KEY, rollout_path TEXT NOT NULL, created_at INTEGER NOT NULL, tokens_used INTEGER NOT NULL DEFAULT 0, model TEXT)');
  for (const r of [...threads, ...deleted]) sdb.prepare('INSERT INTO threads VALUES (?, ?, ?, ?, ?)').run(r.id, r.path, Math.floor(r.at / 1000), r.tok, r.model);
  sdb.close();
  fs.writeFileSync(path.join(DEV, 'p435', 'expect.json'), JSON.stringify({ deletedSum: deleted.reduce((a, r) => a + r.tok, 0), deleted: deleted.length, archived: 8 }));
  // OmO: 세션 넷, 하위 작업 다섯(하나는 세션에 같은 응답이 복사돼 있다)
  const omoRows = (t, pre, n, m) => { const rows = []; for (let i = 0; i < n; i++) rows.push({ type: 'message', id: pre + '_' + i, timestamp: iso(t + i * 15e3), message: { role: 'assistant', model: m, responseId: 'r_' + pre + '_' + i, usage: { input: ri(1, 30), output: ri(100, 1500), cacheRead: ri(10000, 90000), cacheWrite: ri(100, 4000) }, timestamp: t + i * 15e3 } }); return rows; };
  for (let s = 0; s < 4; s++) { const t = when(ri(0, 12)); put(path.join(HOME, '.omo', 'agent', 'sessions', '--C--Workspace-demo--', iso(t).replace(/[:.]/g, '-') + '_omo' + s + '.jsonl'), jl([{ type: 'session', id: 'omo' + s, timestamp: iso(t) }, ...omoRows(t, 'e' + s, ri(10, 30), 'claude-opus-5-5')])); }
  for (let s = 0; s < 5; s++) { const t = when(ri(0, 6)); const rows = omoRows(t, 'k' + s, ri(6, 20), 'gpt-5.6-sol'); put(path.join(HOME, '.omo', 'agent', 'projects', 'demo-1', 'senpi-task', 'children', 'st_' + s, 'sessions', 'st_' + s, iso(t).replace(/[:.]/g, '-') + '_k' + s + '.jsonl'), jl(rows)); if (s === 0) put(path.join(HOME, '.omo', 'agent', 'sessions', '--C--Workspace-demo--', iso(t).replace(/[:.]/g, '-') + '_copy.jsonl'), jl(rows.slice(0, 3))); }
  // Hermes(작게)
  fs.mkdirSync(path.join(HOME, '.hermes'), { recursive: true });
  const hdb = new DatabaseSync(path.join(HOME, '.hermes', 'state.db'));
  hdb.exec('CREATE TABLE sessions (id text PRIMARY KEY, started_at real); CREATE TABLE session_model_usage (session_id text, model text, api_call_count integer, input_tokens integer, output_tokens integer, cache_read_tokens integer, cache_write_tokens integer, first_seen real, last_seen real)');
  for (let s = 0; s < 4; s++) { const t = when(ri(0, 20)) / 1000; hdb.prepare('INSERT INTO sessions VALUES (?, ?)').run('h' + s, t); hdb.prepare('INSERT INTO session_model_usage VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run('h' + s, 'gpt-6.2-sol', ri(5, 60), ri(50000, 300000), ri(1000, 40000), ri(200000, 3000000), 0, t, t); }
  hdb.close();
  // 가짜 codex app-server: account/usage/read에 지난 60일 일별 값(평생은 그보다 크다: 다른 기기)
  const daily = []; for (let i = 59; i >= 0; i--) { const d = new Date(now - i * DAY); daily.push({ startDate: d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'), tokens: ri(5e6, 6e7) }); }
  const life = daily.reduce((a, b) => a + b.tokens, 0) + 9e9;
  put(FAKE_CODEX, `// P435 시험용 가짜 codex app-server(account/usage/read만)
process.stdin.setEncoding('utf8'); let b = '';
process.stdin.on('data', (d) => { b += d; let i; while ((i = b.indexOf('\\n')) >= 0) { const l = b.slice(0, i); b = b.slice(i + 1); let o; try { o = JSON.parse(l); } catch { continue; }
  if (o.id === 1) process.stdout.write(JSON.stringify({ id: 1, result: {} }) + '\\n');
  if (o.id === 2) process.stdout.write(JSON.stringify({ id: 2, result: o.method === 'account/usage/read' ? ${JSON.stringify({ summary: { lifetimeTokens: life, peakDailyTokens: 6e7 }, dailyUsageBuckets: daily, threadUsage: null })} : {} }) + '\\n'); } });
`);
  fs.writeFileSync(path.join(DEV, 'p435', 'expect-account.json'), JSON.stringify({ lifetime: life, d7: daily.slice(-7).reduce((a, b) => a + b.tokens, 0) }));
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
  fs.rmSync(path.join(ENV.ATRIUM_DATA_DIR, 'token-usage.json'), { force: true });
  backendUp();
  const expect = JSON.parse(fs.readFileSync(path.join(DEV, 'p435', 'expect.json'), 'utf8'));
  const expAcc = JSON.parse(fs.readFileSync(path.join(DEV, 'p435', 'expect-account.json'), 'utf8'));
  const { app, page } = await openWin();
  try {
    call('settings.set', { key: 'language', value: 'ko' }); await sleep(900);
    await openTokens(page);
    const done = await waitFor(() => page.evaluate(() => document.querySelector('[data-role=tokens-settings]').dataset.scanning === '0' && !!document.querySelector('[data-role=tokens-total]')), 120000, 300);
    check('다 읽는다', !!done);
    const acc = await waitFor(() => page.evaluate(() => !!document.querySelector('[data-role=tokens-account]')), 20000, 300);
    check('계정 줄이 보인다(가짜 앱 서버)', !!acc);
    await sleep(400);
    const read = () => page.evaluate(() => {
      const num = (e) => (e ? Number(e.title.replace(/[^0-9]/g, '')) : null);
      const codex = document.querySelector('.mt-tok-kind[data-kind=codex]');
      const del = codex && codex.querySelector('tr.deleted');
      const kinds = [...document.querySelectorAll('.mt-tok-kind')].map((s) => ({ kind: s.dataset.kind, sum: num(s.querySelector('tr.sum [data-col=sum]') || s.querySelector('tr.model [data-col=sum]')) }));
      return {
        period: document.querySelector('[data-role=tokens-settings]').dataset.period,
        delRow: del ? { name: del.querySelector('.mt-tok-name').textContent, cells: [...del.querySelectorAll('td .mt-tok-num')].map((e) => e.dataset.col + '=' + e.textContent), sum: num(del.querySelector('[data-col=sum]')) } : null,
        codexSrc: codex && (codex.querySelector('[data-role=tokens-src]') || {}).textContent,
        omoSrc: (document.querySelector('.mt-tok-kind[data-kind=omo] [data-role=tokens-src]') || {}).textContent,
        codexHit: codex && (codex.querySelector('tr.sum [data-col=hit]') || {}).textContent,
        codexSumRow: codex ? { in: num(codex.querySelector('tr.sum [data-col=in]')), cr: num(codex.querySelector('tr.sum [data-col=cr]')), sum: num(codex.querySelector('tr.sum [data-col=sum]')) } : null,
        tileSum: num(document.querySelector('[data-role=tokens-total] [data-col=sum] b')),
        kinds,
        legend: [...document.querySelectorAll('[data-role=tokens-legend] span')].map((e) => e.dataset.kind + ':' + e.textContent),
        account: (() => { const a = document.querySelector('[data-role=tokens-account]'); return a ? { text: a.textContent, sum: Number(a.dataset.sum), lifetime: Number(a.dataset.lifetime) } : null; })(),
      };
    });
    const v = await read();
    log(JSON.stringify(v).slice(0, 3000));
    check('기본 기간은 전체', v.period === 'all');
    check('Codex 표에 지워진 대화 줄 하나(합계만, 나머지 —)', !!v.delRow && /지워진 대화/.test(v.delRow.name) && v.delRow.cells.filter((c) => !c.startsWith('sum=')).every((c) => /=—$/.test(c)), v.delRow);
    check('지워진 대화 합계 = state_5의 지워진 스레드 합', v.delRow && v.delRow.sum === expect.deletedSum, { got: v.delRow && v.delRow.sum, want: expect.deletedSum });
    check('Codex 출처 줄: 보관 8개·지워진 6개', /보관한 대화 8개/.test(v.codexSrc || '') && /지워진 대화 6개/.test(v.codexSrc || ''), v.codexSrc);
    check('OmO 출처 줄: 하위 작업 기록 5개', /하위 작업 기록 5개/.test(v.omoSrc || ''), v.omoSrc);
    check('합계 칸 = 하네스 합의 합(계정 값은 더하지 않음)', v.tileSum === v.kinds.reduce((a, k) => a + (k.sum || 0), 0), { tile: v.tileSum, kinds: v.kinds });
    check('일별 범례에 Codex · 지워진 대화', v.legend.some((x) => x.startsWith('codex:deleted:') && /지워진 대화/.test(x)), v.legend);
    check('계정 줄: 전체 = 평생 값, 다른 기기·OmO·Hermes 풀이', v.account && v.account.sum === expAcc.lifetime && /OmO, Hermes/.test(v.account.text), v.account);
    await shot(page, 'ko-all', { clip: await modalClip(page) });
    await page.evaluate(() => { const c = document.querySelector('.mt-tok-kind[data-kind=codex]'); const b = document.querySelector('.mt-set-body'); b.scrollTop = c.offsetTop - 20; }); await sleep(300);
    await shot(page, 'ko-all-codex', { clip: await modalClip(page) });
    await scrollBody(page, 'end'); await sleep(300); await shot(page, 'ko-all-end', { clip: await modalClip(page) }); await scrollBody(page, 0);
    // 툴팁: 지워진 대화 몫이 든 막대
    await page.click('[data-field=tokens-period] [data-period=d30]'); await sleep(500);
    const slot = await page.evaluate(() => { const ss = [...document.querySelectorAll('.mt-tok-slot')]; const i = ss.findIndex((s) => s.querySelector('[data-kind="codex:deleted"]')); return i; });
    if (slot >= 0) { await page.hover('.mt-tok-slot >> nth=' + slot); await sleep(300); }
    const tip = await page.evaluate(() => (document.querySelector('[data-role=tokens-tip]') || {}).textContent || '');
    check('30일 막대 값 상자에 Codex · 지워진 대화 몫', /지워진 대화/.test(tip), tip);
    const v30 = await read();
    check('30일 계정 줄: 30일 합(평생 아님)', v30.account && v30.account.sum < expAcc.lifetime && /전체/.test(v30.account.text), v30.account);
    await shot(page, 'ko-d30', { clip: await modalClip(page) });
    await page.click('[data-field=tokens-period] [data-period=d7]'); await sleep(500);
    const v7 = await read();
    check('7일 계정 줄 = 가짜 마지막 7일 합', v7.account && v7.account.sum === expAcc.d7, { got: v7.account && v7.account.sum, want: expAcc.d7 });
    await shot(page, 'ko-d7', { clip: await modalClip(page) });
    await page.click('[data-field=tokens-period] [data-period=all]'); await sleep(300);
    // 영어
    call('settings.set', { key: 'language', value: 'en' }); await sleep(1200);
    const ve = await read();
    check('영어: 지워진 대화 줄·계정 줄', ve.delRow && /Deleted conversations/.test(ve.delRow.name) && ve.account && /ChatGPT account/.test(ve.account.text), { del: ve.delRow && ve.delRow.name, acc: ve.account && ve.account.text });
    await shot(page, 'en-all', { clip: await modalClip(page) });
    await page.evaluate(() => { const c = document.querySelector('.mt-tok-kind[data-kind=codex]'); const b = document.querySelector('.mt-set-body'); b.scrollTop = c.offsetTop - 20; }); await sleep(300);
    await shot(page, 'en-all-codex', { clip: await modalClip(page) });
    await scrollBody(page, 'end'); await sleep(300); await shot(page, 'en-all-end', { clip: await modalClip(page) }); await scrollBody(page, 0);
    call('settings.set', { key: 'language', value: 'ko' }); await sleep(600);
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
  const acc = end2 && end2.account ? { lifetime: end2.account.lifetime, days: end2.account.daily.length, first: end2.account.daily[0] && end2.account.daily[0].day } : null;
  log('account ' + JSON.stringify(acc));
  fs.writeFileSync(path.join(OUT, 'real-measure.json'), JSON.stringify({ first, second, cacheMB, logTail, account: acc, src: end && end.view.src, totals: end && Object.fromEntries(['today', 'd7', 'd30', 'all'].map((p) => [p, end.view.periods[p].kinds.map((k) => ({ kind: k.kind, ...k.total, models: k.models.map((m) => ({ model: m.model, n: m.n, in: m.in, out: m.out, cr: m.cr, cw: m.cw, only: m.only, s: m.s })) }))])) }, null, 1));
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
