// P444 개발용 판 그림·실측: 설정 › 키 탭과 런처 편집의 넣을 키 줄을 가짜 키(DEMO_…)로 띄워 찍는다.
// 판: atrium-dev-p444, 48136, backend/.dev. 키 값은 모두 가짜이고 화면·기록에 찍지 않는다(길이만).
// 실행(워크트리 뿌리): node app/test/e2e/p444-keys.mjs <setup|shot|stop> [round]   결과는 experiments/p444/(저장소 밖)
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

const WHAT = process.argv[2] || 'setup';
const TAG = process.argv[3] || 'round-1';
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev');
const OUT = path.join(REPO, 'experiments', 'p444', TAG);
const CONVOS = 'C:\\Workspace\\mtask-p444-projects';
const A = 'C:\\Workspace\\mtask-p444-a';
const BOARD = 'atrium-dev-p444', PORT = '48136', DEBUG = 9617;
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_|MT_HERDR|CLAUDECODE$|CLAUDE_CODE_|CLAUDE_EFFORT|CLAUDE_PID$|CLAUDE_AGENT_SDK|ELECTRON_RUN_AS_NODE$)/.test(k)) delete process.env[k];
const ENV = {
  ATRIUM_TERMINAL_SESSION: BOARD, ATRIUM_HERDR_SESSION: BOARD, ATRIUM_PORT: PORT,
  ATRIUM_DATA_DIR: path.join(DEV, 'data'), ATRIUM_APP_USERDATA: path.join(DEV, 'app'),
  ATRIUM_CLAUDE_PROJECTS: CONVOS, ATRIUM_CLAUDE_DESKTOP: 'none', ATRIUM_TEST_PREFIX: 'p444-none-', ATRIUM_USAGE_PROBE: 'off',
  // 가짜 바깥 서버(이 스크립트가 live·tui에서 띄운다): Soniox(ws), 잔액 두 곳과 Anthropic API(http)
  ATRIUM_SONIOX_URL: 'ws://127.0.0.1:48141', ATRIUM_BALANCE_DEEPSEEK_URL: 'http://127.0.0.1:48142/user/balance', ATRIUM_BALANCE_OPENROUTER_URL: 'http://127.0.0.1:48142/api/v1/credits', ATRIUM_AUTH_RELAY_UPSTREAM: 'http://127.0.0.1:48142',
};
Object.assign(process.env, ENV);
process.env.MT_E2E_OUT = path.join('p444', TAG);
fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(CONVOS, { recursive: true }); fs.mkdirSync(A, { recursive: true });
const { assertTestBoard } = await import('./p9-guard.mjs');
assertTestBoard(ENV, { root: DEV });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const LOG = path.join(OUT, WHAT + '.log');
const log = (...a) => { const l = new Date().toISOString().slice(11, 23) + ' ' + a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '); console.log(l); fs.appendFileSync(LOG, l + '\n'); };
const atrium = (...a) => execFileSync(process.execPath, [path.join(REPO, 'backend', 'bin', 'atrium.mjs'), '--dev', ...a], { encoding: 'utf8', env: process.env, timeout: 120000 });
const call = (m, p = {}) => JSON.parse(atrium('--json', 'call', m, JSON.stringify(p)));
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); log((ok ? 'PASS ' : 'FAIL ') + name + (detail !== '' ? ' — ' + JSON.stringify(detail).slice(0, 1200) : '')); };
// 가짜 키 값(길이만 기록)
const demo = (tag, ch, n) => ['DEMO', tag, ch.repeat(n)].join('_'); // 시험용 가짜 값(실제 키 꼴이 아니다)
const FAKE = Object.fromEntries([['SONIOX_API_KEY', 'soniox', 'x', 20], ['DEMO_SEARCH_KEY', 'search', 'y', 16], ['ANTHROPIC_API_KEY', 'anthropic', 'z', 24], ['OPENAI_API_KEY', 'openai', 'w', 18]].map(([k, t, c, n]) => [k, demo(t, c, n)]));
const FAKE2 = Object.fromEntries([['DEEPSEEK_API_KEY', 'deepseek', 'd', 20], ['OPENROUTER_API_KEY', 'openrouter', 'o', 20]].map(([k, t, c, n]) => [k, demo(t, c, n)]));
const ALLV = () => [...Object.values(FAKE), ...Object.values(FAKE2)];
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex').slice(0, 16);
const hasValue = (text) => ALLV().some((v) => String(text).includes(v));
async function until(fn, ms, gap = 1000) { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) return null; await sleep(gap); } }
const byName = (n) => call('session.list').find((x) => x.name === n);
const backendLog = () => { try { return fs.readFileSync(path.join(DEV, 'data', 'logs', 'backend.log'), 'utf8'); } catch { return ''; } };
const hcState = () => { const d = path.join(process.env.LOCALAPPDATA || '', 'herdr-core', BOARD); let t = ''; try { for (const f of fs.readdirSync(d)) { try { const p = path.join(d, f); if (fs.statSync(p).isFile() && fs.statSync(p).size < 20e6) t += fs.readFileSync(p, 'utf8'); } catch {} } } catch {} return t; };
// 가짜 http: 잔액 두 곳과 Anthropic API. 받은 키는 해시로만 남긴다
async function fakeHttp() {
  const http = await import('node:http');
  const seen = [];
  const srv = http.createServer((req, res) => {
    const auth = req.headers.authorization || '', xk = req.headers['x-api-key'] || '';
    seen.push({ path: req.url.split('?')[0], auth: auth ? sha(auth) : null, xkey: xk ? sha(xk) : null });
    res.setHeader('content-type', 'application/json');
    if (req.url.startsWith('/user/balance')) return res.end(JSON.stringify({ is_available: true, balance_infos: [{ currency: 'USD', total_balance: '7.25' }] }));
    if (req.url.startsWith('/api/v1/credits')) return res.end(JSON.stringify({ data: { total_credits: 20, total_usage: 4.5 } }));
    if (req.url.startsWith('/v1/')) { req.resume(); res.statusCode = 401; return res.end(JSON.stringify({ type: 'error', error: { type: 'authentication_error', message: 'p444 fake upstream' } })); }
    res.statusCode = 404; res.end('{}');
  });
  await new Promise((r) => srv.listen(48142, '127.0.0.1', r));
  return { seen, close: () => new Promise((r) => { srv.closeAllConnections?.(); srv.close(r); }) };
}
// 가짜 Soniox: 연결 머리의 키를 해시로 남기고, 시작 글 뒤 미확정 글을 보낸다
async function fakeSoniox() {
  const { WebSocketServer } = await import('file:///' + path.join(REPO, 'backend', 'node_modules', 'ws', 'wrapper.mjs').replace(/\\/g, '/'));
  const st = { conns: [], talking: true };
  const wss = new WebSocketServer({ port: 48141, host: '127.0.0.1' });
  wss.on('connection', (ws, req) => {
    st.conns.push({ auth: req.headers.authorization ? sha(req.headers.authorization) : null });
    let n = 0;
    const tick = setInterval(() => { if (st.talking && ws.readyState === 1) ws.send(JSON.stringify({ tokens: [{ text: 'p444 말 ' + ++n, is_final: false }] })); }, 300);
    ws.on('message', (d, bin) => { if (!bin && String(d) === '') { clearInterval(tick); ws.send(JSON.stringify({ tokens: [], finished: true })); setTimeout(() => ws.close(), 5); } });
    ws.on('close', () => clearInterval(tick));
  });
  await new Promise((r) => wss.on('listening', r));
  return { st, close: () => new Promise((r) => { for (const c of wss.clients) c.terminate(); wss.close(r); }) };
}

async function setup() {
  log(atrium('backend', 'start').trim().slice(0, 300));
  await sleep(1500);
  call('workspace.open', { path: A, select: true });
  for (const [name, value] of Object.entries(FAKE)) { const r = call('keys.set', { name, value }); check('keys.set ' + name, r && !JSON.stringify(r).includes(value), { len: value.length }); }
  const lst = call('keys.list');
  check('keys.list에 값이 없다', !Object.values(FAKE).some((v) => JSON.stringify(lst).includes(v)), lst.keys.map((k) => [k.name, k.present, k.env]));
  const have = call('launcher.list');
  const items = have.items || have.launchers || have;
  if (!(Array.isArray(items) && items.some((l) => l.name === 'p444-keyed'))) {
    const r = call('launcher.create', { name: 'p444-keyed', harness: 'claude', model: 'haiku', keys: ['DEMO_SEARCH_KEY', 'GONE_KEY'] });
    check('키 넣는 런처를 만든다', r && r.launcher && JSON.stringify(r.launcher.keys) === JSON.stringify(['DEMO_SEARCH_KEY', 'GONE_KEY']), r && r.launcher);
  }
}

// 판 기능(잔액·중계기)과 런처 넣을 키를 가짜 서버·가짜 값으로 잰다(창 없이)
async function live() {
  try { log(atrium('backend', 'stop').trim().slice(0, 120)); } catch {}
  await sleep(1000);
  log(atrium('backend', 'start').trim().slice(0, 200)); // 가짜 서버 주소를 env로 받는다
  await sleep(1500);
  const fh = await fakeHttp();
  try {
    for (const [name, value] of Object.entries(FAKE2)) call('keys.set', { name, value });
    // 1 잔액: 판의 사용량 탐침은 dev 판에서 꺼 둔다(켜면 실제 Claude·Codex 계정을 묻는다). backend.mjs와 같은 길(보관함 → boardKeyValue → probeBalance, 키는 읽개 자식 env에만)을
    //   dev 데이터 폴더의 보관함(DPAPI 가짜 값)으로 부른다
    const { KeyVault } = await import('file:///' + path.join(REPO, 'backend', 'src', 'key-vault.mjs').replace(/\\/g, '/'));
    const { boardKeyValue } = await import('file:///' + path.join(REPO, 'backend', 'src', 'keys-api.mjs').replace(/\\/g, '/'));
    const { probeBalance } = await import('file:///' + path.join(REPO, 'backend', 'src', 'usage-probe.mjs').replace(/\\/g, '/'));
    const vault = new KeyVault({ dataDir: path.join(DEV, 'data') });
    const bkeys = {}; for (const n of ['DEEPSEEK_API_KEY', 'OPENROUTER_API_KEY']) { const v = await boardKeyValue(vault, n, {}); if (v) bkeys[n] = v; }
    const got = await probeBalance({ keys: bkeys, testUrls: { ATRIUM_BALANCE_DEEPSEEK_URL: ENV.ATRIUM_BALANCE_DEEPSEEK_URL, ATRIUM_BALANCE_OPENROUTER_URL: ENV.ATRIUM_BALANCE_OPENROUTER_URL } });
    check('잔액: 가짜 DeepSeek·OpenRouter 숫자(판과 같은 길)', got.some((e) => e.provider === 'deepseek' && e.balance.total === 7.25) && got.some((e) => e.provider === 'openrouter' && e.balance.total === 15.5) && !hasValue(JSON.stringify(got)), got.map((e) => [e.provider, e.balance && e.balance.total]));
    check('잔액: 가짜 서버가 받은 키 = 보관함 값(해시)', fh.seen.some((s) => s.path === '/user/balance' && s.auth === sha('Bearer ' + FAKE2.DEEPSEEK_API_KEY)) && fh.seen.some((s) => s.path === '/api/v1/credits' && s.auth === sha('Bearer ' + FAKE2.OPENROUTER_API_KEY)), fh.seen);
    // 2 런처 넣을 키: 명령 한 줄 런처 둘(고른 쪽·안 고른 쪽). probe.mjs가 받은 env를 길이·해시로만 적는다
    fs.writeFileSync(path.join(A, 'probe.mjs'), "import fs from 'node:fs'; import crypto from 'node:crypto'; const e = process.env; const v = e.DEMO_SEARCH_KEY || ''; const h = (x) => (x ? crypto.createHash('sha256').update(x).digest('hex').slice(0, 16) : null); fs.writeFileSync('probe-' + process.argv[2] + '.json', JSON.stringify({ len: v.length, sha: h(v), gone: !!e.GONE_KEY, sonioxLen: (e.SONIOX_API_KEY || '').length, sonioxSha: h(e.SONIOX_API_KEY), openai: !!e.OPENAI_API_KEY, anthropic: Object.keys(e).filter((k) => /^ANTHROPIC_/.test(k) && e[k]) }));\n");
    for (const f of ['probe-keyed.json', 'probe-plain.json']) fs.rmSync(path.join(A, f), { force: true });
    for (const s of call('session.list').filter((x) => /^p444-c[kp]-/.test(x.name) || /^p444-cmd-/.test(x.name))) { try { call('session.kill', { session: s.name }); } catch (e) { log('kill', s.name, e.message.slice(0, 120)); } }
    await sleep(800);
    const run = Date.now().toString(36).slice(-5);
    const SN = { 'p444-cmd-keyed': 'p444-ck-' + run, 'p444-cmd-plain': 'p444-cp-' + run };
    const ls = call('launcher.list'); const items = ls.items || ls.launchers || ls;
    for (const [name, keys] of [['p444-cmd-keyed', ['DEMO_SEARCH_KEY', 'SONIOX_API_KEY', 'GONE_KEY']], ['p444-cmd-plain', []]]) { const have = items.find((l) => l.name === name); if (have) call('launcher.update', { id: have.id, patch: { keys } }); else call('launcher.create', { name, harness: 'command', command: 'node probe.mjs ' + name.split('-').pop(), keys }); }
    const logAt = backendLog().length;
    const lid = (n) => { const x = call('launcher.list'); return (x.items || x.launchers || x).find((l) => l.name === n).id; };
    for (const n of ['p444-cmd-keyed', 'p444-cmd-plain']) call('session.spawn', { cwd: A, launcher: lid(n), name: SN[n] });
    const pk = await until(() => { try { return JSON.parse(fs.readFileSync(path.join(A, 'probe-keyed.json'), 'utf8')); } catch { return null; } }, 30000, 500);
    const pp = await until(() => { try { return JSON.parse(fs.readFileSync(path.join(A, 'probe-plain.json'), 'utf8')); } catch { return null; } }, 30000, 500);
    check('고른 런처 세션: 고른 키 값이 env에 있다(해시 일치), 판이 터미널에서 비우는 SONIOX_API_KEY도 고르면 들어간다, 보관함에 없는 GONE_KEY와 고르지 않은 키는 없다', pk && pk.len === FAKE.DEMO_SEARCH_KEY.length && pk.sha === sha(FAKE.DEMO_SEARCH_KEY) && pk.sonioxSha === sha(FAKE.SONIOX_API_KEY) && !pk.gone && !pk.openai && pk.anthropic.length === 0, pk);
    check('고르지 않은 런처 세션: 키가 없다(SONIOX_API_KEY는 판이 비운 빈 값)', pp && pp.len === 0 && pp.sonioxLen === 0 && !pp.openai && pp.anthropic.length === 0, pp);
    await sleep(1200);
    check('보관함에 없는 고른 키는 판 로그에 이름으로 한 번', (backendLog().slice(logAt).match(new RegExp('keys missing at launch ' + SN['p444-cmd-keyed'] + ': GONE_KEY', 'g')) || []).length === 1, backendLog().slice(logAt).split('\n').filter((l) => /keys missing/.test(l)));
    // 3 중계기: SDK 세션 한 번(가짜 Anthropic API가 받은 x-api-key = 보관함 ANTHROPIC_API_KEY)
    if (!byName('p444-sdk')) call('session.spawn', { cwd: A, launcher: 'claude-sdk', name: 'p444-sdk', model: 'haiku' });
    try { call('session.send', { target: 'p444-sdk', text: 'Reply with exactly one word: PONG' }); } catch (e) { log('sdk send', e.message.slice(0, 200)); }
    const up = await until(() => fh.seen.find((s) => s.path.startsWith('/v1/')), 90000, 1000);
    check('중계기: 가짜 Anthropic API가 받은 키 = 보관함 ANTHROPIC_API_KEY(해시)', up && (up.xkey === sha(FAKE.ANTHROPIC_API_KEY) || up.auth === sha('Bearer ' + FAKE.ANTHROPIC_API_KEY)), fh.seen.filter((s) => s.path.startsWith('/v1/')).slice(0, 3));
    try { call('session.sdkStop', { session: 'p444-sdk' }); } catch {}
    // 4 값이 판 기록·로그·hc 상태 파일에 없다
    const db = (() => { let t = ''; for (const f of fs.readdirSync(path.join(DEV, 'data'))) { const p = path.join(DEV, 'data', f); try { if (fs.statSync(p).isFile()) t += fs.readFileSync(p, 'latin1'); } catch {} } return t; })();
    check('키 값이 판 데이터 파일(board.db 등)·백엔드 로그·hc 상태 파일에 없다', !hasValue(db) && !hasValue(backendLog()) && !hasValue(hcState()), { db: db.length, hc: hcState().length });
    check('세션 목록·이벤트 답에 값이 없다', !hasValue(JSON.stringify(call('session.list'))) && !hasValue(JSON.stringify(call('keys.list'))));
  } finally { await fh.close(); }
}

// 감싸개 아래 Claude Code(haiku, 가짜 DEMO_ 키): 그려짐·크기 바꾸기·Esc·Ctrl+C·/exit·되살리기, claude 자식 env는 이름·참거짓·해시만. 그리고 음성 입력(가짜 Soniox, 가짜 마이크)
async function tui() {
  const run = Date.now().toString(36).slice(-5);
  const NAME = 'p444-tui-' + run;
  const snap = (n = NAME) => { try { return call('terminal.snapshot', { session: n, format: 'text' }).text || ''; } catch (e) { return 'ERR ' + e.message.slice(0, 80); } };
  const tail = (t, k = 8) => t.split('\n').map((l) => l.trimEnd()).filter(Boolean).slice(-k).join(' | ');
  const ls = call('launcher.list'); const items = ls.items || ls.launchers || ls;
  const kl = items.find((l) => l.name === 'p444-keyed');
  call('launcher.update', { id: kl.id, patch: { keys: ['DEMO_SEARCH_KEY', 'GONE_KEY'] } });
  for (const f of ['probe-claude.json']) fs.rmSync(path.join(A, f), { force: true });
  for (const s of call('session.list').filter((x) => /^p444-tui-/.test(x.name))) { try { call('session.kill', { session: s.name }); } catch {} }
  const t0 = Date.now();
  call('session.spawn', { cwd: A, launcher: kl.id, name: NAME });
  const ready = await until(() => { const s = byName(NAME); return s && s.state === 'ready' ? s : null; }, 120000, 1000);
  const scr0 = snap();
  if (/trust|신뢰/i.test(scr0) && !ready) { check('신뢰 대화상자가 떠서 멈춘다(대신 수락하지 않는다)', false, tail(scr0)); return; }
  check('감싸개 아래 claude가 뜨고 판이 claude로 읽는다(ready, kind claude)', ready && ready.kind === 'claude', ready && { state: ready.state, kind: ready.kind, ms: Date.now() - t0 });
  const term = (() => { try { const j = JSON.parse(fs.readFileSync(path.join(process.env.LOCALAPPDATA, 'herdr-core', BOARD, 'terminals.json'), 'utf8')); return Object.values(j.terminals || {}).filter((t) => JSON.stringify(t.argv || []).includes('atrium-keys-run') && JSON.stringify(t.argv).includes('claude')).map((t) => ({ addr: t.address, state: t.state, argv0: path.basename(t.argv[0]), inner: t.argv.slice(t.argv.indexOf('--') + 1, t.argv.indexOf('--') + 2) })); } catch (e) { return String(e).slice(0, 100); } })();
  check('hc 터미널 argv = node 감싸개 -- claude …(값 없음)', Array.isArray(term) && term.length >= 1 && !hasValue(JSON.stringify(term)), term);
  const { launch, closeApp } = await import('./harness.mjs');
  const fs2 = await fakeSoniox();
  const { app, page } = await launch({ log, env: { ...ENV }, args: ['--remote-debugging-port=' + DEBUG, '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
  const shotTo = (name) => page.screenshot({ path: path.join(OUT, name + '.png') });
  try {
    await page.setViewportSize({ width: 1584, height: 921 }).catch(() => {});
    await sleep(2500);
    // 1 그려짐: 판 화면에서 그 세션 터미널을 연다
    try { call('terminal.focus', { session: NAME }); } catch {}
    await page.evaluate((n) => { const el = [...document.querySelectorAll('[data-session-name], [data-name]')].find((e) => (e.dataset.sessionName || e.dataset.name) === n); if (el) el.scrollIntoView(); }, NAME).catch(() => {});
    await sleep(1500);
    const s1 = snap();
    check('TUI가 그려진다(입력 칸)', /[│╭╰>❯]/.test(s1) && !/ERR/.test(s1), tail(s1, 6));
    await shotTo('tui-1-ready');
    // 2 크기 바꾸기
    try { call('terminal.resize', { session: NAME, cols: 90, rows: 28 }); } catch (e) { log('resize', e.message.slice(0, 120)); }
    await page.setViewportSize({ width: 1200, height: 800 }).catch(() => {}); await sleep(1500);
    const s2 = snap();
    check('크기를 바꿔도 TUI가 다시 그려진다', /[│╭╰>❯]/.test(s2), tail(s2, 4));
    await shotTo('tui-2-resized');
    await page.setViewportSize({ width: 1584, height: 921 }).catch(() => {});
    // 3 claude 자식 env: ! 셸 모드로 probe.mjs(이름·참거짓·해시만)
    call('session.send', { target: NAME, text: '!node probe.mjs claude' });
    const pc = await until(() => { try { return JSON.parse(fs.readFileSync(path.join(A, 'probe-claude.json'), 'utf8')); } catch { return null; } }, 45000, 1000);
    check('claude 자식 env: 고른 DEMO_SEARCH_KEY만 있다(해시 일치), ANTHROPIC_* 없음, 보관함에 없는 GONE_KEY 없음', pc && pc.sha === sha(FAKE.DEMO_SEARCH_KEY) && pc.anthropic.length === 0 && !pc.gone && !pc.openai, pc);
    await until(() => { const s = byName(NAME); return s && s.state === 'ready'; }, 30000, 1000);
    // 4 Esc로 턴 끊기
    call('session.send', { target: NAME, text: 'Count from 1 to 300, one number per line, no tools.' });
    await until(() => { const s = byName(NAME); return s && s.state === 'working'; }, 30000, 300);
    await sleep(1500);
    call('session.keys', { session: NAME, keys: ['esc'] });
    const esc = await until(() => /Interrupted/i.test(snap()), 15000, 500);
    check('Esc가 claude 턴을 끊는다(Interrupted)', !!esc, tail(snap(), 5));
    await shotTo('tui-3-esc');
    // 5 Ctrl+C: 감싸개는 무시하고 claude가 받는다(한 번이면 다시 누르라는 안내, 세션은 산다)
    await sleep(1500);
    call('session.keys', { session: NAME, keys: ['ctrl+c'] });
    let cc = '';
    for (let i = 0; i < 30 && !/again/i.test(cc); i++) { await sleep(100); cc = snap(); }
    await sleep(2500);
    const alive = byName(NAME);
    check('Ctrl+C 한 번: claude가 받고(다시 누르면 끝난다는 안내) 감싸개·claude는 산다', /again/i.test(cc) && alive && alive.kind === 'claude' && !/closed|exited/.test(alive.state), { line: tail(cc, 3), state: alive && alive.state });
    // 6 Ctrl+C 두 번: claude가 끝나면 감싸개도 같은 종료 코드로 끝난다
    call('session.keys', { session: NAME, keys: ['ctrl+c', 'ctrl+c'] });
    const ended = await until(() => { const s = byName(NAME); return s && !['ready', 'working'].includes(s.state) ? s : null; }, 30000, 1000);
    const fin = (() => { try { const j = JSON.parse(fs.readFileSync(path.join(process.env.LOCALAPPDATA, 'herdr-core', BOARD, 'terminals.json'), 'utf8')); return Object.values(j.terminals || {}).filter((t) => JSON.stringify(t.argv || []).includes('atrium-keys-run') && JSON.stringify(t.argv).includes('claude') && t.state === 'finished').map((t) => ({ addr: t.address, exit: t.exit_code, reason: t.reason })); } catch (e) { return String(e).slice(0, 100); } })();
    check('Ctrl+C 두 번으로 claude가 끝나면 세션이 끝난 상태, 감싸개는 claude의 종료 코드로', !!ended, { state: ended && ended.state, fin, screen: tail(snap(), 3) });
    await shotTo('tui-4-exited');
    // 7 되살리기: 같은 대화, 다시 감싸개로(argv에 값 없음)
    try { call('session.revive', { session: NAME }); } catch (e) { log('revive', e.message.slice(0, 200)); }
    const back = await until(() => { const s = byName(NAME); return s && s.state === 'ready' ? s : null; }, 120000, 1000);
    const term2 = (() => { try { const j = JSON.parse(fs.readFileSync(path.join(process.env.LOCALAPPDATA, 'herdr-core', BOARD, 'terminals.json'), 'utf8')); return Object.values(j.terminals || {}).filter((t) => t.state !== 'finished' && JSON.stringify(t.argv || []).includes('atrium-keys-run') && JSON.stringify(t.argv).includes('claude')).map((t) => ({ addr: t.address, resume: t.argv.includes('--resume') })); } catch (e) { return String(e).slice(0, 100); } })();
    check('되살리기: 다시 ready, 감싸개로 떠 있고 --resume', back && Array.isArray(term2) && term2.some((t) => t.resume), { state: back && back.state, term2 });
    await shotTo('tui-5-revived');
    // 8 음성: 보관함 SONIOX_API_KEY가 가짜 Soniox 연결 머리로
    const btn = '.mt-cmd [data-action="voice"]';
    await page.mouse.move(792, 900); await sleep(600);
    await page.click(btn);
    const conn = await until(() => fs2.st.conns.length ? fs2.st.conns[0] : null, 10000, 200);
    check('음성: 가짜 Soniox가 받은 키 = 보관함 SONIOX_API_KEY(해시)', conn && conn.auth === sha('Bearer ' + FAKE.SONIOX_API_KEY), conn);
    await sleep(1200);
    await shotTo('voice-1-listening');
    await page.click(btn).catch(() => {}); await sleep(1000);
    // 보관함에서 지우면(판 환경에도 없음) 설정 › 키를 가리키는 알림
    call('keys.remove', { name: 'SONIOX_API_KEY' });
    await page.mouse.move(792, 900); await sleep(600);
    await page.click(btn); await sleep(1500);
    const toasts = await page.$$eval('.mt-toast', (els) => els.map((e) => e.textContent));
    check('음성: 키가 없으면 설정 › 키에 SONIOX_API_KEY를 넣으라는 알림', toasts.some((x) => /SONIOX_API_KEY/.test(x) && /(설정|Settings)/.test(x)), toasts);
    await shotTo('voice-2-no-key');
    call('keys.set', { name: 'SONIOX_API_KEY', value: FAKE.SONIOX_API_KEY });
  } finally { await closeApp(app).catch(() => {}); await fs2.close(); }
  check('세션 목록·판 로그에 값이 없다', !hasValue(JSON.stringify(call('session.list'))) && !hasValue(backendLog()) && !hasValue(hcState()));
}

async function shot() {
  const { launch, closeApp } = await import('./harness.mjs');
  const { app, page } = await launch({ log, env: { ...ENV }, args: ['--remote-debugging-port=' + DEBUG] });
  const shotTo = (name, sel) => page.$eval(sel, (e) => { const b = e.getBoundingClientRect(); return { x: Math.max(0, b.x - 4), y: Math.max(0, b.y - 4), width: Math.min(innerWidth, b.width + 8), height: Math.min(innerHeight, b.height + 8) }; }).then((clip) => page.screenshot({ path: path.join(OUT, name + '.png'), clip }));
  try {
    await page.setViewportSize({ width: 1584, height: 921 }).catch(() => {});
    await sleep(2000);
    for (const lang of ['ko', 'en']) {
      call('settings.set', { key: 'language', value: lang }); await sleep(800);
      if (!(await page.$('[data-role="settings"]'))) await page.click('[data-action="settings-open"]');
      await page.waitForSelector('[data-role="settings-tabs"]', { timeout: 10000 });
      const tabs = await page.$$eval('[data-role="settings-tabs"] [data-tab]', (els) => els.map((e) => e.dataset.tab));
      const ki = tabs.indexOf('keys'), di = tabs.indexOf('devices');
      check('[' + lang + '] 키 쪽이 연결 묶음 첫째(기기 앞)', ki >= 0 && (di < 0 || ki < di), tabs);
      await page.click('[data-role="settings-tabs"] [data-tab="keys"]');
      await page.waitForSelector('[data-role="keys-list"]', { timeout: 8000 }); await sleep(500);
      const kv = await page.evaluate(() => ({ rows: [...document.querySelectorAll('[data-role=keys-list] tbody tr')].map((r) => [r.dataset.key, r.dataset.state]), html: document.querySelector('[data-role=keys-tab]').innerHTML }));
      check('[' + lang + '] 키 목록 줄', kv.rows.length >= 4, kv.rows);
      check('[' + lang + '] 창 DOM에 키 값이 없다', !Object.values(FAKE).some((v) => kv.html.includes(v)));
      await shotTo('settings-keys-' + lang, '[data-role="settings"]');
      // 런처 편집
      await page.click('[data-role="settings-tabs"] [data-tab="launchers"]'); await sleep(500);
      await page.click('[data-role="launcher-row"][data-name="p444-keyed"] [data-action="launcher-edit"]');
      await page.waitForSelector('[data-role="launcher-keys"]', { timeout: 8000 }); await sleep(600);
      await page.$eval('[data-role="launcher-keys"]', (e) => e.scrollIntoView({ block: 'center' })); await sleep(300);
      const lk = await page.evaluate(() => [...document.querySelectorAll('[data-role=launcher-keys] label[data-key]')].map((l) => { const c = l.querySelector('[data-field=launcher-key]'); const b = l.getBoundingClientRect(); return { key: l.dataset.key, hint: l.dataset.hint || null, checked: c.checked, disabled: c.disabled, h: Math.round(b.height) }; }));
      check('[' + lang + '] 넣을 키 줄: 고른 키 체크, 막힌 칸 없음(#1070), 줄마다 한 줄', lk.some((x) => x.key === 'DEMO_SEARCH_KEY' && x.checked) && lk.every((x) => !x.disabled) && lk.some((x) => x.key === 'ANTHROPIC_API_KEY' && x.hint === 'claudeBilling') && lk.every((x) => x.h <= 24), lk); // 한 줄(체크 칸과 이름이 나란히)
      // ANTHROPIC_API_KEY를 고르면 안내 한 줄이 붙는다(막지 않는다). 저장하지 않고 되돌린다
      await page.click('[data-role=launcher-keys] label[data-key=ANTHROPIC_API_KEY] input'); await sleep(300);
      const hint = await page.$eval('[data-role=launcher-key-hint][data-key=ANTHROPIC_API_KEY]', (e) => e.textContent).catch(() => null);
      check('[' + lang + '] ANTHROPIC_API_KEY를 고르면 체크되고 과금 안내 한 줄', !!hint && (await page.$eval('[data-role=launcher-keys] label[data-key=ANTHROPIC_API_KEY] input', (e) => e.checked)), hint);
      await shotTo('launcher-keys-hint-' + lang, '[data-role="settings"]');
      await page.click('[data-role=launcher-keys] label[data-key=ANTHROPIC_API_KEY] input'); await sleep(200);
      await shotTo('launcher-keys-' + lang, '[data-role="settings"]');
      await page.keyboard.press('Escape'); await sleep(300);
      await page.click('[data-action="settings-close"]').catch(() => {}); await sleep(400);
    }
  } finally { await closeApp(app).catch(() => {}); }
}

if (WHAT === 'setup') await setup();
else if (WHAT === 'shot') await shot();
else if (WHAT === 'live') await live();
else if (WHAT === 'tui') await tui();
else if (WHAT === 'stop') log(atrium('backend', 'stop').trim().slice(0, 200));
const fails = results.filter((r) => !r.ok);
log('RESULT', results.length - fails.length + '/' + results.length);
process.exit(fails.length ? 1 : 0);
