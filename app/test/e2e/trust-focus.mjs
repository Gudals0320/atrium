// 창 시험 둘. focus: 사이드바에서 세션을 누른 뒤 늦게 오는 터미널 초점이, 그사이 사람이 옮긴 초점을 뺏지 않는다(셸 세션만).
// trust: Claude Code 2.1.358의 새 신뢰 질문("Trust this repository?")에서 판이 신뢰를 기다리는 것으로 알고, 맡긴 글은 줄에 남고, 판이 키를 보내지 않는다.
//   설정(.claude/settings.json)을 커밋한 시험 저장소에 실제 claude를 새로 띄운다. 질문에 답하지 않으므로 모델 턴은 없다. 끝나면 그 세션을 닫는다
// 따로 띄운 개발용 판(atrium-dev-tfocus, 48149, backend/.dev/tf-*)만 쓴다. 그림·결과는 experiments/trust-focus/(저장소 밖)
// 실행(앱 빌드 뒤): sh scripts/clean-env.sh node app/test/e2e/trust-focus.mjs <focus|trust|stop>
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { labDir } from './lib/lab.mjs';

const WHAT = process.argv[2] || 'focus', BOARD = 'atrium-dev-tfocus', PORT = '48149';
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev'), OUT = path.join(REPO, 'experiments', 'trust-focus');
const DIR = labDir('mtask-tfocus'), TREPO = labDir('mtask-trustq'), CONVOS = labDir('mtask-tfocus-projects');
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_|MT_HERDR|CLAUDECODE|CLAUDE_CODE_|CLAUDE_EFFORT|CLAUDE_PID|CLAUDE_AGENT_SDK|ELECTRON_RUN_AS_NODE)/.test(k)) delete process.env[k];
process.env.MT_E2E_OUT = 'trust-focus';
const ENV = { ATRIUM_TERMINAL_SESSION: BOARD, ATRIUM_HERDR_SESSION: BOARD, ATRIUM_PORT: PORT, ATRIUM_DATA_DIR: path.join(DEV, 'tf-data'), ATRIUM_APP_USERDATA: path.join(DEV, 'tf-app'),
  ATRIUM_CLAUDE_PROJECTS: CONVOS, ATRIUM_CLAUDE_DESKTOP: 'none', ATRIUM_TEST_PREFIX: 'tfocus-none-', ATRIUM_USAGE_PROBE: 'off' };
Object.assign(process.env, ENV);
const { logger, sleep, launch, closeApp, until } = await import('./harness.mjs');
(await import('./p9-guard.mjs')).assertTestBoard(ENV, { root: DEV });
const { talkState } = await import('../../src/renderer/lib/my-talks.js');
const { rowOf } = await import('../../../backend/src/phone.mjs');
fs.mkdirSync(OUT, { recursive: true });

const log = logger('trust-focus-' + WHAT), results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); log((ok ? 'PASS ' : 'FAIL ') + name + (detail === '' ? '' : ' — ' + JSON.stringify(detail).slice(0, 900))); };
const atrium = (...a) => execFileSync(process.execPath, [path.join(REPO, 'backend', 'bin', 'atrium.mjs'), '--dev', ...a], { encoding: 'utf8', env: process.env, timeout: 180000 });
const call = (m, p = {}) => JSON.parse(atrium('--json', 'call', m, JSON.stringify(p)));
const get = (name) => call('session.list').find((s) => s.name === name);
const start = async () => { for (const d of [DIR, CONVOS]) fs.mkdirSync(d, { recursive: true }); log(atrium('backend', 'start').trim().slice(0, 160)); await sleep(1500); call('settings.set', { key: 'language', value: 'ko' }); call('settings.set', { key: 'cardFace', value: 'term' }); };

async function focus() {
  await start(); call('workspace.open', { path: DIR, select: true });
  for (const n of ['left', 'right']) if (!get(n)) call('session.spawn', { cwd: DIR, kind: 'shell', name: n });
  await sleep(3000);
  const { app, page } = await launch({ log, env: { ...ENV }, args: ['--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'] });
  try {
    await page.waitForFunction(() => window.__mt && window.__mt.getState().sessions.size >= 2, null, { timeout: 60000 }); await sleep(2500);
    if (!(await page.$('[data-role=sidebar] [data-sb=session]'))) { await page.click('[data-role=sessions-pill]'); await sleep(900); }
    const ROW = (n) => '[data-role=sidebar] [data-sb=session][data-name="' + n + '"]', BAR = 'textarea.mt-cmd-input';
    const at = () => page.evaluate(() => { const a = document.activeElement, n = a && a.closest('.react-flow__node'), s = n && window.__mt.getState().sessions.get(n.dataset.id); return { bar: !!(a && a.matches('textarea.mt-cmd-input')), term: a && a.closest('.xterm') ? s && s.name : null, tag: a && a.tagName, text: (document.querySelector('textarea.mt-cmd-input') || {}).value }; });
    const clear = async () => { await page.fill(BAR, ''); await page.evaluate(() => document.activeElement.blur()); await sleep(200); };
    // 줄 안의 글자는 요소마다 누른 뒤 곧 친다(사람이 사이드바를 누르고 바로 명령 바에 치는 꼴)
    const SAY = '바로 치는 글 하나 둘 셋', kept = (r) => r.bar && r.text.endsWith(SAY); const typeAfter = async (n, wait) => { await page.click(ROW(n)); await sleep(wait); await page.click(BAR); await page.keyboard.type(SAY, { delay: 70 }); await sleep(600); return at(); };
    await page.click(ROW('left')); await sleep(2500); let r = await at(); check('누르고 가만히 있으면 그 터미널이 초점을 갖는다', r.term === 'left', r); await clear();
    r = await typeAfter('left', 60); check('붙어 있는 터미널: 바로 명령 바에 친 글이 모두 명령 바에 남는다', kept(r), r); await page.screenshot({ path: path.join(OUT, 'typed.png') }).catch(() => {}); await clear();
    r = await typeAfter('right', 60); check('다른 세션: 터미널이 새로 붙는 동안에도 같다', kept(r), r); await clear();
    await page.reload(); await page.waitForFunction(() => window.__mt && window.__mt.getState().sessions.size >= 2, null, { timeout: 60000 }); await sleep(2500); r = await typeAfter('right', 30); check('창을 다시 읽은 뒤 첫 붙기에서도 같다', kept(r), r); await clear();
    await page.click(ROW('left')); await sleep(250); await page.click(ROW('right')); await sleep(1800); r = await at(); check('잇달아 누르면 나중 것이 초점을 갖는다', r.term === 'right', r); await clear();
    await page.reload(); await page.waitForFunction(() => window.__mt && window.__mt.getState().sessions.size >= 2, null, { timeout: 60000 }); await sleep(2500); await page.click(ROW('left')); await page.keyboard.type('echo hi', { delay: 30 }); await sleep(2200); r = await at(); const scr = atrium('screen', 'left', '--text'); check('누르고 바로 친 글은 지금처럼 그 터미널로 간다', r.term === 'left' && /echo hi/.test(scr), [r, scr.trim().slice(-120)]);
  } finally { await closeApp(app); }
}

async function trust() {
  await start(); const git = (...a) => execFileSync('git', ['-C', TREPO, '-c', 'user.name=test', '-c', 'user.email=test@example.com', ...a], { encoding: 'utf8' });
  if (!fs.existsSync(path.join(TREPO, '.git'))) { fs.mkdirSync(path.join(TREPO, '.claude'), { recursive: true }); git('init', '-q'); fs.writeFileSync(path.join(TREPO, 'README.md'), '# 시험 저장소\n'); fs.writeFileSync(path.join(TREPO, '.claude', 'settings.json'), JSON.stringify({ permissions: { allow: ['Bash(git status)'] } }, null, 2) + '\n'); git('add', '.'); git('commit', '-q', '-m', 'test'); }
  call('workspace.open', { path: TREPO, select: true }); const old = get('tq'); if (old) atrium('kill', old.sessionId, '--yes', '--delete');
  log('claude ' + execFileSync('claude', ['--version'], { encoding: 'utf8', shell: true }).trim());
  const made = call('session.spawn', { cwd: TREPO, name: 'tq', kind: 'claude', model: 'haiku', prompt: 'README.md를 읽고 한 줄로 말해줘' }), id = made.sessionId;
  try {
    const s = await until(() => { const x = get('tq'); return x && ['trust_wait', 'waiting', 'ready', 'working', 'exited'].includes(x.state) ? x : null; }, 60000, 500); await sleep(2500);
    const scr = atrium('screen', 'tq', '--text'); fs.writeFileSync(path.join(OUT, 'screen.txt'), scr); const x = get('tq'), row = rowOf({ ...x, channel: true });
    check('실제 화면이 새 신뢰 질문이다', /Trust this (repository|folder)/.test(scr) && /Yes, I trust this/.test(scr), scr.trim().split('\n').map((l) => l.trim()).filter(Boolean).slice(-9));
    check('신뢰를 기다리는 세션으로 보인다', x.state === 'trust_wait' && x.trust.seenOnScreen, { first: s.state, state: x.state, trust: x.trust });
    check('휴대폰 줄과 내 대화에서도 내 차례다', row.line && row.line.key === 'trust' && talkState(x).k === 'turn' && talkState(row).k === 'turn', row.line);
    const q = JSON.parse(atrium('--json', 'call', 'delivery.list', JSON.stringify({ session: id }))), d = (q.deliveries || q).filter((y) => y.sessionId === id)[0]; check('맡긴 글은 답을 기다리며 줄에 있다', d && d.status === 'queued' && d.reason === 'trust_wait', d && { status: d.status, reason: d.reason });
    await sleep(6000); const later = atrium('screen', 'tq', '--text'); check('판은 키를 보내지 않는다(화면과 고른 줄이 그대로)', later.trim() === scr.trim() && get('tq').state === 'trust_wait', get('tq').state);
    const { app, page } = await launch({ log, env: { ...ENV } }); try { await page.waitForFunction((i) => window.__mt && window.__mt.getState().sessions.has(i), id, { timeout: 60000 }); await sleep(2500); await page.evaluate((i) => window.__mt.getState().navigateTo(i, { viewOnly: true }), id); await sleep(2000); await page.screenshot({ path: path.join(OUT, 'trust.png') }); } finally { await closeApp(app); }
  } finally { atrium('kill', id, '--yes', '--delete'); }
}

try {
  if (WHAT === 'focus') await focus(); else if (WHAT === 'trust') await trust();
  else if (WHAT === 'stop') { for (const c of [['terminal', 'stop', '--yes'], ['backend', 'stop']]) { try { log(atrium(...c).trim().slice(0, 200)); } catch (e) { log('stop ' + e.message.slice(0, 160)); } } await sleep(2000); for (const d of [DIR, TREPO, CONVOS]) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 }); }
} catch (e) { check('끝까지 돈다', false, String(e.stack || e).slice(0, 700)); }
fs.writeFileSync(path.join(OUT, WHAT + '.json'), JSON.stringify(results, null, 1));
const bad = results.filter((x) => !x.ok).length; log((bad ? 'FAIL ' : 'OK ') + (results.length - bad) + '/' + results.length); process.exit(bad ? 1 : 0);
