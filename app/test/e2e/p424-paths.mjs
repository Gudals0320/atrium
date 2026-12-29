// P424 창 시험: 에이전트 답 속 경로가 링크가 안 되던 경우(빈칸 든 경로, 앞에서 말한 폴더에 기댄 상대 경로, 줄바꿈으로 나뉜 경로)를 PC 창에서 본다.
// - 셸 세션이 사람 원문(2026-12-02 이슈 노트) 글을 그대로 찍고, 그 밑에 Windows 꼴·줄바꿈·없는 경로·서로 다른 두 낱말 줄을 찍는다.
// - 링크마다 마우스를 올려 xterm이 고른 링크(절대 경로)를 보고, 하나는 Ctrl+누르기로 main의 shell.openPath(가로채 기록만)를 본다.
// - 창 main의 mt:pathStat 처리기를 감싸 화면 한 벌을 처음 훑을 때 물은 횟수·경로 수·걸린 시간을 잰다(xterm 링크 제공자를 줄마다 직접 부른다).
// - shot 단계는 phase(before|after) 이름으로 그림을 찍는다. before는 고치기 전 dist(scripts/old-build.mjs)를 app/dist에 넣고 돌린다.
// 판: 따로 띄운 개발용 판(atrium-dev-p424, 48116, backend/.dev)만. 창의 원격 디버깅 포트 9597. 한 번에 창 하나.
// 실행: node app/test/e2e/p424-paths.mjs <setup|check|stop> [before|after]   결과는 워크트리의 experiments/p424/(저장소 밖).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { labDir } from './lib/lab.mjs';

const WHAT = process.argv[2] || 'setup';
const PHASE = process.argv[3] || 'after';
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev');
const OUT = path.join(REPO, 'experiments', 'p424', PHASE);
const CONVOS = labDir('mtask-p424-projects');
const F = labDir('mtask-p424-a');
const BOARD = 'atrium-dev-p424', PORT = '48116', DEBUG = '9597';
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_|MT_HERDR)/.test(k)) delete process.env[k];
for (const k of Object.keys(process.env)) if (/^(CLAUDECODE|CLAUDE_CODE_|CLAUDE_EFFORT|CLAUDE_PID|CLAUDE_AGENT_SDK|ELECTRON_RUN_AS_NODE)/.test(k)) delete process.env[k];
process.env.MT_E2E_OUT = path.relative(path.join(REPO, 'experiments'), OUT);
const ENV = {
  ATRIUM_TERMINAL_SESSION: BOARD, ATRIUM_HERDR_SESSION: BOARD, ATRIUM_PORT: PORT,
  ATRIUM_DATA_DIR: path.join(DEV, 'data'), ATRIUM_APP_USERDATA: path.join(DEV, 'app'),
  ATRIUM_CLAUDE_PROJECTS: CONVOS, ATRIUM_CLAUDE_DESKTOP: 'none', ATRIUM_TEST_PREFIX: 'p424-none-',
};
Object.assign(process.env, ENV);
fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(CONVOS, { recursive: true });
const { logger, sleep, until, launch, closeApp } = await import('./harness.mjs');
const { assertTestBoard } = await import('./p9-guard.mjs');
assertTestBoard(ENV, { root: DEV });

const log = logger('p424-' + WHAT + '-' + PHASE);
const atrium = (...a) => execFileSync(process.execPath, [path.join(REPO, 'backend', 'bin', 'atrium.mjs'), '--dev', ...a], { encoding: 'utf8', env: process.env, timeout: 120000 });
const call = (m, p = {}) => JSON.parse(atrium('--json', 'call', m, JSON.stringify(p)));
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); log((ok ? 'PASS' : 'FAIL') + ' ' + name + (detail !== '' ? ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 1600)) : '')); };
const shot = (pg, name, clip) => pg.screenshot({ path: path.join(OUT, name + '.png'), ...(clip ? { clip } : {}) }).then(() => log('그림 ' + name + '.png')).catch((e) => log('스크린숏 실패 ' + name + ' ' + e.message.slice(0, 80)));
const LIVE = 'answer';
const W = (...p) => path.win32.join(F, ...p);
const D = W('실습자료', '2차 실습');
// 사람 원문 글 그대로(앞 두 칸은 Claude Code 답 본문의 들여쓰기)
const HUMAN = [
  '  파일 (실습자료/2차 실습/)',
  '  - 2차_실습_결과보고서.pptx, 2차_실습_결과보고서.pdf: 원래 실습지 양식에 답을 채운 것입니다.',
  '  - fig/: 그래프 5종과 측정 화면 사진을 잘라 돌린 것입니다.',
  '  - code/figs.py, code/build_report.py: 다시 돌리면 그림과 보고서가 새로 만들어집니다.',
  '  - 녹취 정리본과 사진 23장도 이 폴더에 복사했고, docs/ARCH.md 폴더 표에 한 줄 추가했습니다. 커밋은 하지 않았습니다.',
];
const MORE = [
  '● WIN ' + D + '\\code\\figs.py 와 ' + F.replaceAll('\\', '/') + '/실습자료/2차 실습/fig/ 를 보세요',
  '  BREAK 만든 곳 (실습자료/2차',
  '  실습/code/) 입니다',
  '  NONE 없는/폴더 이름/ 과 missing.txt, code/none.py',
  '  SPLIT src/ b.txt 끝',
];
// [줄 표시 글(그 줄에서 유일), 올릴 글, 기대 절대 경로(null = 링크 없음)]
const TARGETS = [
  ['파일 (실습자료', '2차 실', D],
  ['파일 (실습자료', '실습/)', D],
  ['결과보고서.pptx, ', '결과보고서.pptx', D + '\\2차_실습_결과보고서.pptx'],
  ['결과보고서.pdf:', '결과보고서.pdf', D + '\\2차_실습_결과보고서.pdf'],
  ['- fig/', 'fig/', D + '\\fig'],
  ['code/figs.py, code', 'figs.py', D + '\\code\\figs.py'],
  ['code/figs.py, code', 'build_report', D + '\\code\\build_report.py'],
  ['docs/ARCH.md', 'ARCH.md', W('docs', 'ARCH.md')],
  ['● WIN', 'code\\figs', D + '\\code\\figs.py'],
  ['● WIN', '차 실습/fig', D + '\\fig'],
  ['BREAK', '(실습자료', D + '\\code'],
  ['실습/code/) 입니다', 'code/)', D + '\\code'],
  ['NONE', '폴더 이름', null],
  ['NONE', 'missing', null],
  ['NONE', 'none.py', null],
  ['SPLIT', 'src/', W('src')],
  ['SPLIT', 'b.txt', W('b.txt')],
];

async function setupBoard() {
  log(atrium('backend', 'start').trim().slice(0, 300));
  await sleep(1500);
  for (const s of call('session.list')) { try { atrium('kill', s.sessionId, '--yes', '--delete'); } catch (e) { log('옛 세션 끄기 실패', e.message.slice(0, 120)); } }
  for (const d of [path.join(D, 'fig'), path.join(D, 'code'), W('docs'), W('src')]) fs.mkdirSync(d, { recursive: true });
  for (const f of ['2차_실습_결과보고서.pptx', '2차_실습_결과보고서.pdf', 'code\\figs.py', 'code\\build_report.py']) fs.writeFileSync(path.join(D, f), 'p424\n');
  fs.writeFileSync(W('docs', 'ARCH.md'), '# p424\n');
  fs.writeFileSync(W('b.txt'), 'b\n');
  fs.writeFileSync(W('show.js'), 'process.stdout.write(' + JSON.stringify([...HUMAN, ...MORE].join('\n') + '\n') + ');\n');
  call('workspace.open', { path: F, select: true });
  const r = call('session.spawn', { cwd: F, kind: 'shell', name: LIVE }); log('띄움', r.sessionId);
  await until(() => call('session.list').some((x) => x.name === LIVE && /shell_/.test(x.state)), 60000, 1500).catch(() => log('셸 준비 기다림 넘김'));
  check('장면: 셸 하나', call('session.list').length === 1);
}

// 터미널 화면에서 marker가 든 줄을 찾고 그 줄의 target 글 가운데 칸의 화면 자리(넓은 글자는 두 칸)
const FIND = ([sid, marker, target]) => {
  const tm = window.__mt.terms.get(sid); if (!tm) return { err: 'no term' };
  const b = tm.buffer.active, cell = b.getNullCell(), screen = tm.element.querySelector('.xterm-screen').getBoundingClientRect();
  const cw = screen.width / tm.cols, chh = screen.height / tm.rows;
  for (let r = 0; r < tm.rows; r++) {
    const line = b.getLine(b.viewportY + r); if (!line) continue;
    let s = ''; const xs = [];
    for (let x = 0; x < tm.cols; x++) { const c = line.getCell(x, cell); if (!c || c.getWidth() === 0) continue; const ch = c.getChars() || ' '; for (const k of ch) { s += k; xs.push(x); } }
    if (!s.includes(marker) || s.includes('node show.js')) continue;
    const i = s.indexOf(target, s.indexOf(marker) >= 0 && target !== marker ? 0 : 0);
    if (i < 0) continue;
    const mid = i + Math.floor(target.length / 2), x = xs[mid];
    return { x: screen.left + (x + 0.5) * cw, y: screen.top + (r + 0.5) * chh, row: r, line: s.trimEnd(),
      rect: { x: Math.max(0, screen.left - 8), y: Math.max(0, screen.top + (r - 3) * chh), width: Math.min(screen.width + 16, 1400), height: chh * 8 } };
  }
  return { err: 'not found', lines: Array.from({ length: tm.rows }, (_, r) => b.getLine(b.viewportY + r)?.translateToString(true)).filter(Boolean).slice(-16) };
};
const CUR = (sid) => { const tm = window.__mt.terms.get(sid); const lk = tm._core._linkifier; const l = lk && ('currentLink' in lk ? lk : lk.value); const c = l && l.currentLink; return c ? { text: c.link.text, path: !!c.link.mtPath, range: c.link.range } : null; };

// 화면 한 벌의 줄마다 링크 제공자를 직접 불러(처음, 캐시 없음) 걸린 시간을 잰다(xterm 6 내부 _linkProviderService)
const SWEEP = async (sid) => {
  const tm = window.__mt.terms.get(sid);
  const svc = tm._core._linkProviderService || (tm._core._linkifier && tm._core._linkifier.value && tm._core._linkifier.value._linkProviderService);
  const provs = svc && (svc.linkProviders || svc._linkProviders);
  if (!provs || !provs.length) return { err: 'no providers' };
  const b = tm.buffer.active, rows = [];
  for (let r = 0; r < tm.rows; r++) {
    const y = b.viewportY + r + 1;
    const t0 = performance.now();
    const links = await new Promise((res) => { let n = provs.length, all = []; for (const p of provs) p.provideLinks(y, (ls) => { all = all.concat(ls || []); if (--n === 0) res(all); }); });
    rows.push({ y, ms: +(performance.now() - t0).toFixed(1), paths: links.filter((l) => l.mtPath).map((l) => l.text) });
  }
  return { rows };
};

async function checkPhase() {
  const sid = call('session.list').find((x) => x.name === LIVE).sessionId;
  call('settings.set', { key: 'language', value: 'ko' });
  const { app, page } = await launch({ log, env: { ...ENV }, args: ['--remote-debugging-port=' + DEBUG] });
  try {
    const hooked = await app.evaluate(({ shell, ipcMain }) => {
      globalThis.__p424 = { calls: [], stat: { n: 0, paths: 0, ms: 0 } };
      const put = (name, f) => { try { shell[name] = f; } catch {} if (shell[name] !== f) Object.defineProperty(shell, name, { configurable: true, writable: true, value: f }); return shell[name] === f; };
      const m = ipcMain._invokeHandlers, orig = m && m.get('mt:pathStat');
      if (orig) m.set('mt:pathStat', async (e, list) => { const t0 = performance.now(); const r = await orig(e, list); const s = globalThis.__p424.stat; s.n++; s.paths += Array.isArray(list) ? list.length : 0; s.ms += performance.now() - t0; return r; });
      return { shell: put('openPath', async (p) => { globalThis.__p424.calls.push(['openPath', String(p)]); return ''; }) && put('showItemInFolder', (p) => { globalThis.__p424.calls.push(['showItem', String(p)]); }), stat: !!orig };
    });
    check('shell·pathStat 가로챔', hooked.shell && hooked.stat, hooked);
    const stats = () => app.evaluate(() => ({ ...globalThis.__p424.stat, ms: +globalThis.__p424.stat.ms.toFixed(1) }));
    await page.setViewportSize({ width: 1500, height: 950 }).catch(() => {});
    await page.waitForFunction((id) => window.__mt.terms.get(id), sid, { timeout: 30000 });
    await page.evaluate((id) => window.__mt.getState().navigateTo(id, { focusTerminal: true }), sid);
    await sleep(2500);
    let p = await page.evaluate(FIND, [sid, '파일 (실습자료', '파일']);
    if (p.err) { await page.evaluate((id) => window.__mt.api.call('terminal.input', { session: id, data: 'cls; node show.js\r' }), sid); await sleep(3500); p = await page.evaluate(FIND, [sid, '파일 (실습자료', '파일']); }
    check('셸 화면에 예 글', !p.err, p.err ? p : p.line);
    if (p.err) { await shot(page, 'noterm'); return; }
    await shot(page, 'screen', { ...p.rect, height: p.rect.height * 2.2 });
    // 화면 한 벌 처음 훑기(캐시 없음): 줄마다 링크 제공자 시간, main에 물은 횟수·경로 수·시간
    const s0 = await stats();
    const sw = await page.evaluate(SWEEP, sid);
    const s1 = await stats();
    const sweep = sw.err ? sw : { rows: sw.rows.filter((r) => r.paths.length || r.ms > 1), maxMs: Math.max(...sw.rows.map((r) => r.ms)), sumMs: +sw.rows.reduce((a, r) => a + r.ms, 0).toFixed(1), lines: sw.rows.length, statCalls: s1.n - s0.n, statPaths: s1.paths - s0.paths, statMs: +(s1.ms - s0.ms).toFixed(1) };
    fs.writeFileSync(path.join(OUT, 'stat-sweep.json'), JSON.stringify(sweep, null, 2));
    log('훑기: ' + JSON.stringify({ lines: sweep.lines, statCalls: sweep.statCalls, statPaths: sweep.statPaths, statMs: sweep.statMs, sumMs: sweep.sumMs, maxMs: sweep.maxMs }));
    const hover = async (q) => { await page.mouse.move(q.x, q.y + 60); await sleep(250); await page.mouse.move(q.x, q.y); await sleep(1000); return page.evaluate(CUR, sid); };
    const seen = [];
    for (const [marker, target, want] of TARGETS) {
      const q = await page.evaluate(FIND, [sid, marker, target]);
      if (q.err) { check(PHASE + ' 찾기 ' + target, false, q); continue; }
      const cur = await hover(q);
      const got = cur && cur.path ? cur.text : null;
      seen.push({ target, want, got });
      if (PHASE === 'after') check('링크 ' + JSON.stringify(target) + ' → ' + (want || '없음'), got === want, { got, line: q.line });
      if (['2차 실', '결과보고서.pptx', 'fig/', 'code\\figs', '(실습자료', 'code/)', 'none.py', 'src/'].includes(target)) await shot(page, 'hover-' + target.replace(/[^\w가-힣]+/g, '_'), q.rect);
    }
    fs.writeFileSync(path.join(OUT, 'hover.json'), JSON.stringify(seen, null, 2));
    log('링크 수(기대 ' + TARGETS.filter((t) => t[2]).length + '): ' + seen.filter((s) => s.got).length);
    if (PHASE === 'after') {
      const q = await page.evaluate(FIND, [sid, '결과보고서.pptx, ', '결과보고서.pptx']);
      await hover(q);
      await page.keyboard.down('Control'); await page.mouse.click(q.x, q.y); await page.keyboard.up('Control'); await sleep(800);
      const calls = await app.evaluate(() => globalThis.__p424.calls.slice());
      check('Ctrl+누르기 → openPath(맥락 폴더로 푼 파일)', JSON.stringify(calls) === JSON.stringify([['openPath', D + '\\2차_실습_결과보고서.pptx']]), calls);
      check('훑기 상한: 줄마다 main에 한 번 48개·맥락 64개×2 안', !sweep.err && sweep.statPaths <= sweep.lines * (48 * 2 + 64 * 2), sweep.err || { statCalls: sweep.statCalls, statPaths: sweep.statPaths });
    }
  } finally { await closeApp(app); }
}

async function stopBoard() {
  try { for (const s of call('session.list')) atrium('kill', s.sessionId, '--yes', '--delete'); } catch (e) { log('kill ' + e.message.slice(0, 120)); }
  try { log(atrium('terminal', 'stop', '--yes').slice(0, 200)); } catch (e) { log('terminal stop ' + e.message.slice(0, 120)); }
  try { log(atrium('backend', 'stop').slice(0, 200)); } catch (e) { log('backend stop ' + e.message.slice(0, 120)); }
}

try {
  if (WHAT === 'setup') await setupBoard();
  else if (WHAT === 'check') await checkPhase();
  else if (WHAT === 'stop') await stopBoard();
} catch (e) {
  check('시험이 끝까지 돌았다', false, e.stack || e.message);
} finally {
  fs.writeFileSync(path.join(OUT, 'p424-' + WHAT + '.json'), JSON.stringify({ results }, null, 2));
  const bad = results.filter((r) => !r.ok);
  log('결과 ' + (results.length - bad.length) + '/' + results.length + ' 통과' + (bad.length ? ' 실패: ' + bad.map((b) => b.name).join(', ') : ''));
  process.exit(bad.length ? 1 : 0);
}
