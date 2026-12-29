// 모더레이터 실시험: 실제 Claude Code(haiku) 세션으로 헤드 → 모더레이터 → 워커 둘 → 묶음 브랜치 → 대상 브랜치를 끝까지 돌리고, 헤드가 받은 글을 센다.
// 사람 말은 헤드에게 보내는 한 번뿐이다. 워커 둘이 떠 있을 때 카드·사이드바(PC 창)와 휴대폰 화면을 찍는다.
// 시험 저장소: 원격 기본 브랜치 main보다 dev가 앞서 있고(claude -w는 main에서 갈라진다) merge.json 대상은 dev, 올리기 켬. 원격은 옆의 빈 저장소.
// 판: atrium-dev-moderator, 48163, backend/.dev/mod-*. 결과는 experiments/moderator/(저장소 밖)
// 실행(앱 빌드 뒤, 워크트리 뿌리): node app/test/e2e/moderator-live.mjs <setup|run|stop>
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { labDir } from './lib/lab.mjs';

const WHAT = process.argv[2] || 'setup', BOARD = 'atrium-dev-moderator', PORT = '48163', SIM = 48263;
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev'), OUT = path.join(REPO, 'experiments', 'moderator');
// 신뢰 기록이 있는 경로를 다시 쓴다(git 저장소라 새 경로면 신뢰 질문이 뜬다). 끝에 지운다
const A = process.env.MT_MODERATOR_REPO || labDir('mtask-p229-a'), REMOTE = labDir('mtask-moderator-remote.git'), CONVOS = labDir('mtask-moderator-projects');
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_|MT_HERDR|CLAUDECODE$|CLAUDE_CODE_|CLAUDE_EFFORT|CLAUDE_PID$|CLAUDE_AGENT_SDK|ELECTRON_RUN_AS_NODE$)/.test(k)) delete process.env[k];
process.env.MT_E2E_OUT = 'moderator';
const L59 = await import('./p59-lib.mjs');
const ENV = {
  ATRIUM_TERMINAL_SESSION: BOARD, ATRIUM_HERDR_SESSION: BOARD, ATRIUM_PORT: PORT, ATRIUM_DATA_DIR: path.join(DEV, 'mod-data'), ATRIUM_APP_USERDATA: path.join(DEV, 'mod-app'),
  ATRIUM_CLAUDE_PROJECTS: CONVOS, ATRIUM_CLAUDE_DESKTOP: 'none', ATRIUM_TEST_PREFIX: 'moderator-none-', ATRIUM_USAGE_PROBE: 'off',
  ATRIUM_TAILSCALE: path.join(REPO, 'app', 'test', 'e2e', 'p49-fake-tailscale.mjs'), P49_FAKE_TS_PORT: PORT, ATRIUM_WEB_HOSTS: L59.NAME + ':' + SIM + ',localhost:' + SIM,
};
Object.assign(process.env, ENV);
fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(CONVOS, { recursive: true });
const { assertTestBoard } = await import('./p9-guard.mjs');
assertTestBoard(ENV, { root: DEV });
const LAUNCHER = 'hk', ALLOW = ['Bash(git *)', 'Bash(atrium *)', 'Bash(node *)', 'Bash(npm test*)', 'Bash(ls *)', 'Bash(cat *)', 'Bash(cd *)', 'Bash(mkdir *)', 'Edit', 'Write', 'Read'];
const { logger, sleep, launch, closeApp } = await import('./harness.mjs');
const { boardAgent } = await import('./lib/board-agent.mjs');
const log = logger('live-' + WHAT), results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); log((ok ? 'PASS ' : 'FAIL ') + name + (detail === '' ? '' : ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 1800))); };
const atrium = (...a) => execFileSync(process.execPath, [path.join(REPO, 'backend', 'bin', 'atrium.mjs'), '--dev', ...a], { encoding: 'utf8', env: process.env, timeout: 180000 });
const call = (m, p = {}) => JSON.parse(atrium('--json', 'call', m, JSON.stringify(p)));
const G = (dir, ...a) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...a], { encoding: 'utf8', windowsHide: true }).trim();
const put = (f, text) => { const p = path.join(A, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); };
async function until(fn, ms, gap = 3000) { const t0 = Date.now(); for (;;) { let v = null; try { v = await fn(); } catch (e) { if (/^신뢰 질문/.test(e.message)) throw e; log('until ' + e.message.slice(0, 160)); } if (v) return v; if (Date.now() - t0 > ms) return null; await sleep(gap); } }
const list = () => call('session.list'), upOf = (s) => (s.branch && s.branch.child ? s.branch.parentName : null);
const got = (name) => call('delivery.list', { session: name, limit: 100 });

async function setup() {
  if (fs.existsSync(A) || fs.existsSync(REMOTE)) throw new Error('시험 폴더가 이미 있다: ' + A + ' 또는 ' + REMOTE + '. 누구의 것인지 보고 지운다');
  fs.mkdirSync(A, { recursive: true }); execFileSync('git', ['init', '-q', '--bare', '-b', 'main', REMOTE]);
  G(A, 'init', '-q', '-b', 'main'); G(A, 'config', 'user.name', 't'); G(A, 'config', 'user.email', 't@example.invalid');
  put('README.md', '# numbers\n\nTests: node --test\n'); put('package.json', '{ "name": "numbers", "type": "module", "scripts": { "test": "node --test" } }\n');
  put('.gitignore', '/.claude/worktrees/\n/.atrium/\n');
  G(A, 'add', '.'); G(A, 'commit', '-q', '-m', 'init'); G(A, 'remote', 'add', 'origin', REMOTE); G(A, 'push', '-q', '-u', 'origin', 'main'); G(A, 'remote', 'set-head', 'origin', 'main');
  G(A, 'checkout', '-q', '-b', 'dev'); put('test/base.test.js', "import test from 'node:test';\nimport assert from 'node:assert/strict';\ntest('base', () => assert.equal(1 + 1, 2));\n"); G(A, 'add', '.'); G(A, 'commit', '-q', '-m', 'dev is ahead of main'); G(A, 'push', '-q', '-u', 'origin', 'dev');
  put('.atrium/merge.json', JSON.stringify({ target: 'dev', push: true }) + '\n');
  log(atrium('backend', 'start').trim().slice(0, 200)); await sleep(1500);
  call('settings.set', { key: 'language', value: 'ko' }); call('settings.set', { key: 'tray', value: false });
  call('workspace.open', { path: A, select: true });
  // 허용 목록은 저장소의 .claude/settings.json이 아니라 런처 인자로 준다(저장소 파일이면 신뢰 질문이 새로 뜬다. 신뢰는 대신 답하지 않는다)
  call('launcher.create', { launcher: { name: LAUNCHER, harness: 'claude', icon: '', model: 'haiku', effort: '', permissionMode: 'dontAsk', args: '--allowedTools "' + ALLOW.join(',') + '"', env: '', command: '', connection: '', startCommand: '' } });
  call('session.spawn', { cwd: A, name: 'head', model: 'haiku', permissionMode: 'dontAsk', args: ['--allowedTools', ALLOW.join(',')] });
  const h = await until(() => { const s = list().find((x) => x.name === 'head'); return s && ['ready', 'trust_wait'].includes(s.state) ? s : null; }, 120000);
  check('헤드 haiku ready(신뢰 질문 없음)', h && h.state === 'ready', h && h.state);
  await boardAgent({ env: ENV }).caller('head');
}

const ASK = '모두 --launcher ' + LAUNCHER + '로 띄워(모더레이터에게도 워커를 그렇게 띄우라고 적어줘). 이 묶음은 모더레이터를 하나 두고 맡겨줘. 모더레이터가 워커 둘에게 나눠 시키게 해. 묶음: (1) src/add.js에 add(a, b)와 그 시험 test/add.test.js, (2) src/mul.js에 mul(a, b)와 그 시험 test/mul.test.js. 시험 명령은 node --test. 지시는 --prompt로 줘. 끝나면 결과를 두 줄로 알려줘.';

async function shots() {
  const { app, page } = await launch({ log, env: { ...ENV }, args: ['--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding'] });
  try {
    await app.evaluate(({ BrowserWindow, screen }) => { const w = BrowserWindow.getAllWindows()[0]; w.setContentSize(1700, 1000); w.setPosition(Math.min(...screen.getAllDisplays().map((d) => d.bounds.x)) - 1900, 40); }).catch(() => {});
    await sleep(2500); if (!(await page.$('[data-action="sidebar-close"]'))) await page.click('[data-action="sidebar"]').catch((e) => log('사이드바 ' + e.message.slice(0, 160))); await sleep(1500);
    const side = await page.$$eval('.mt-sb2-role', (l) => l.map((e) => e.textContent)); check('사이드바에 역할이 보인다', side.includes('모더레이터') && side.includes('워커'), side);
    await page.evaluate(() => { const b = document.querySelector('[data-action="fit"], [data-action="zoom-fit"], [data-action="arrange"]'); if (b) b.click(); }); await sleep(1500);
    await page.screenshot({ path: path.join(OUT, 'canvas.png') });
    const heads = await page.evaluate(() => [...document.querySelectorAll('.mt-canvas [title]')].map((e) => e.textContent.trim()).filter((t) => /모더레이터|워커/.test(t)).slice(0, 12)); log('카드 머리줄', heads); check('카드 머리줄이 다르다', heads.some((t) => /@head의 모더레이터/.test(t)) && heads.some((t) => /@.+의 워커/.test(t)), heads);
    const sb = await page.evaluateHandle(() => { let e = document.querySelector('.mt-sb2-role'); while (e && e.parentElement && e.parentElement.getBoundingClientRect().height < innerHeight * 0.95 && e.parentElement !== document.body) e = e.parentElement; return e; }).then((h) => h.asElement()); if (sb) await sb.screenshot({ path: path.join(OUT, 'sidebar.png') });
  } finally { await closeApp(app); }
  const pw = await import('playwright'), { startTsSim } = await import('../../../backend/tools/ts-sim-proxy.mjs');
  const sim = startTsSim({ listen: SIM, target: Number(PORT), name: L59.NAME, login: L59.LOGIN, keepOrigin: true }); sim.cfg.ip = L59.LAPTOP_A; await sim.ready;
  const dir = path.join(process.env.LOCALAPPDATA || '', 'ms-playwright'), exe = fs.existsSync(dir) ? fs.readdirSync(dir).filter((x) => /^chromium-\d+$/.test(x)).sort().reverse().map((x) => path.join(dir, x, 'chrome-win64', 'chrome.exe')).find((f) => fs.existsSync(f)) : null;
  const browser = await pw.chromium.launch({ headless: true, ...(exe ? { executablePath: exe } : {}) });
  try {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ko-KR', userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' }), pg = await ctx.newPage();
    await pg.goto('http://localhost:' + SIM + '/'); await pg.waitForSelector('[data-role=pair]', { timeout: 30000 }); await pg.fill('[data-field=pair-name]', 'iPhone').catch(() => {}); await pg.fill('[data-field=pair-code]', call('device.code').code); await pg.click('[data-action=pair-submit]');
    await pg.waitForFunction(() => window.__mt && window.__mt.api && window.__mt.api.conn.phase === 'open' && window.__mtMobile && window.__mtMobile.state().loaded, null, { timeout: 60000 });
    await pg.click('[data-tab="sessions"], [data-action="mp-tab-sessions"], [data-action="mp-tab"][data-key="sessions"]', { timeout: 5000 }).catch((e) => log('세션 탭 ' + e.message.slice(0, 200)));
    await sleep(1500); const roles = await pg.$$eval('[data-role=mp-role]', (l) => l.map((e) => e.textContent)); check('휴대폰 목록에 역할이 보인다', roles.includes('모더레이터') && roles.includes('워커'), roles);
    await pg.screenshot({ path: path.join(OUT, 'phone.png') });
  } finally { await browser.close(); await (sim.close ? sim.close() : sim.stop && sim.stop()); }
}

async function run() {
  const t0 = Date.now(), dev0 = G(A, 'rev-parse', 'dev'), n0 = got('head').length;
  call('session.send', { target: ['head'], text: ASK });
  const mod = await until(() => list().find((s) => s.branch && s.branch.role === 'moderator'), 240000); check('헤드가 모더레이터를 띄웠다', !!mod, mod && { name: mod.name, up: upOf(mod), model: mod.model });
  if (!mod) return finish(t0, n0);
  const seen = new Map(); let shot = null, modGot = []; // 모더레이터는 끝나면 목록에서 빠지므로 살아 있을 때 받은 글을 읽어 둔다
  const end = await until(() => {
    const now = list(); for (const s of now) { const u = upOf(s); if (u && !seen.has(s.sessionId)) { seen.set(s.sessionId, { name: s.name, up: u, role: s.branch.role, wt: s.branch.worktree }); log('떴다', seen.get(s.sessionId)); } if (['waiting', 'trust_wait'].includes(s.state)) { log('묻는 중 ' + s.name + ' ' + s.state + ' ' + JSON.stringify(s.ask || null).slice(0, 300)); if (s.state === 'trust_wait') throw new Error('신뢰 질문: 답하지 않고 멈춘다(' + s.name + ')'); } }
    if (!shot && now.filter((s) => upOf(s) === mod.name).length >= 2) { const h = now.find((s) => s.name === 'head'), m = now.find((s) => s.name === mod.name); log('워커 둘이 도는 동안', { head: h.state, headHold: h.hold, mod: m && m.state }); shot = shots().catch((e) => log('그림 ' + (e.stack || e.message).slice(0, 600))); }
    if (now.some((s) => s.name === mod.name)) { try { modGot = got(mod.name); } catch { /* 그사이 닫혔다 */ } return false; }
    return true;
  }, 1500000, 4000);
  if (shot) await shot; check('모더레이터가 끝나 닫혔다', end);
  await sleep(20000); // 헤드의 마지막 답
  check('모더레이터의 머리에 모더레이터 규칙이 있다', modGot.some((d) => /너는 이 묶음의 모더레이터다/.test(d.text || '')));
  const kids = [...seen.values()].filter((s) => s.up === mod.name); check('워커 둘이 모더레이터 아래에 떴다', kids.length >= 2 && kids.every((k) => k.wt), kids);
  check('워커가 헤드 아래에는 없다', [...seen.values()].filter((s) => s.up === 'head').length === 1);
  check('묶음이 dev에 착지했다', G(A, 'rev-parse', 'dev') !== dev0 && ['src/add.js', 'src/mul.js', 'test/add.test.js', 'test/mul.test.js'].every((f) => fs.existsSync(path.join(A, f))));
  const remote = G(REMOTE, 'branch', '--format=%(refname:short)').split('\n'); check('원격에는 main과 dev만 있다(묶음·워커 브랜치는 올리지 않는다)', remote.sort().join() === 'dev,main', remote); check('dev가 올라갔다', G(REMOTE, 'rev-parse', 'dev') === G(A, 'rev-parse', 'dev'));
  let t = ''; try { t = execFileSync(process.execPath, ['--test'], { cwd: A, encoding: 'utf8' }); } catch (e) { t = String(e.stdout || e.message); } check('착지한 dev에서 시험이 통과한다', /fail 0/.test(t), t.split('\n').slice(-9).join(' '));
  check('워크트리와 브랜치가 치워졌다', await until(() => G(A, 'worktree', 'list').split('\n').length === 1, 90000), G(A, 'worktree', 'list') + ' | ' + G(A, 'branch', '--format=%(refname:short)').split('\n').join(' '));
  finish(t0, n0, modGot);
}
function finish(t0, n0, m = []) {
  const h = got('head');
  const brief = (l) => l.map((d) => ({ from: d.fromName || d.from || null, origin: d.origin || null, status: d.status, text: String(d.text || '').slice(0, 700) }));
  log('헤드가 받은 글 ' + (h.length - n0) + '개(사람의 요청 포함)', brief(h)); log('모더레이터가 받은 글 ' + m.length + '개', brief(m));
  fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify({ ms: Date.now() - t0, results, head: brief(h), moderator: brief(m), graph: G(A, 'log', '--graph', '--oneline', '--all', '-30') }, null, 1));
  log(G(A, 'log', '--graph', '--oneline', '--all', '-30')); log('결과 ' + results.filter((x) => x.ok).length + '/' + results.length + ', ' + Math.round((Date.now() - t0) / 1000) + '초');
}

async function stop() {
  let l = []; try { l = list(); } catch (e) { log('list ' + e.message.slice(0, 160)); }
  for (const s of l.sort((a, b) => ((b.branch && b.branch.depth) || 0) - ((a.branch && a.branch.depth) || 0))) { try { log(atrium('kill', s.name, '--yes').trim().slice(0, 160)); } catch (e) { log('kill ' + s.name + ' ' + e.message.slice(0, 160)); } }
  await sleep(3000);
  let wts = []; try { wts = G(A, 'worktree', 'list', '--porcelain').split('\n').filter((x) => x.startsWith('worktree ')).slice(1).map((x) => x.slice(9)); } catch {}
  for (const a of [['terminal', 'stop', '--yes'], ['backend', 'stop']]) { try { log(atrium(...a).trim().slice(0, 160)); } catch (e) { log(a.join(' ') + ' ' + e.message.slice(0, 160)); } }
  await sleep(2000);
  for (const w of wts) { try { G(A, 'worktree', 'remove', '--force', w); log('워크트리 지움 ' + w); } catch (e) { log('워크트리 못 지움 ' + w + ' ' + e.message.slice(0, 160)); } }
  const hc = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'herdr-core', BOARD);
  for (const d of [hc, A, REMOTE, CONVOS]) { try { fs.rmSync(d, { recursive: true, force: true }); log('지움 ' + d); } catch (e) { log('못 지움 ' + d + ' ' + e.message); } }
}

if (WHAT === 'setup') await setup(); else if (WHAT === 'run') await run(); else if (WHAT === 'stop') await stop(); else { console.error('setup|run|stop'); process.exit(2); }
process.exit(results.some((x) => !x.ok) ? 1 : 0);
