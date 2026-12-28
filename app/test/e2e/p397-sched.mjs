// P397 창 시험: 판 예약 화면(노드 배지·목록·지우기, 레일 패널 "예약" 절, 노드 ⋯ "예약 보내기…" 대화상자, 세션 맵 카드 예약 표시, 휴대폰 줄·세션 화면 목록·지우기)과
//   P407: 패널·줄·아이콘이 바뀌어(RepeatPanel, ⏰ 대신 선 아이콘) 선택자와 기대 글을 고쳤다. 새 패널의 자세한 시험은 p407-panel.mjs
//   로그인 때 켜기(설정 › 일반 칸: 개발용 판은 흐림, 가짜 로그인 항목으로 켬·끔), --tray-start(창 없음·초점 없음·트레이에서 열기·두 번째 실행도 창 없음).
// 네 종류(Claude Code c1·Codex cx·AGY ag·dsh ds)에 사람 API schedule.create로 예약을 걸어 같은 배지·목록이 보이는지 본다(말을 걸지 않아 할당량을 쓰지 않는다).
// 에이전트가 건 것은 board-agent(말 걸지 않는 haiku c1 신원)로 atrium schedule을, 휴대폰이 건 것은 휴대폰 페이지 연결로 schedule.create를 부른다.
// 옮겨 실은 예약(source carried, p398이 만든다)은 아직 만들 길이 없어 그림용으로 창 store에 흉내 한 줄을 넣는다(백엔드에는 없다).
// 판: 따로 띄운 개발용 판(atrium-dev-p397, 48105, backend/.dev)만. 창 원격 디버깅 포트 9586, 휴대폰 흉내 프록시 48205. 실제 대화·실제 로그인 항목은 쓰지 않는다.
// 실행: node app/test/e2e/p397-sched.mjs <setup|pc|tray|phone|stop> [round]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';

const WHAT = process.argv[2] || 'setup';
const TAG = process.argv[3] || 'round-1';
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev');
const OUT = path.join(REPO, 'experiments', 'p397', TAG);
const CONVOS = 'C:\\Workspace\\mtask-p397-projects';
const F = 'C:\\Workspace\\mtask-p397-a';
const FA = 'C:\\Workspace\\mtask-p211-a'; // AGY 신뢰 기록이 있는 빈 경로(testing.md). 없으면 만들고 stop에서 지운다
const BOARD = 'atrium-dev-p397', PORT = '48105', DEBUG = '9586', SIM = 48205;
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_|MT_HERDR)/.test(k)) delete process.env[k];
for (const k of Object.keys(process.env)) if (/^(CLAUDECODE|CLAUDE_CODE_|CLAUDE_EFFORT|CLAUDE_PID|CLAUDE_AGENT_SDK|ELECTRON_RUN_AS_NODE)/.test(k)) delete process.env[k];
process.env.MT_E2E_OUT = path.relative(path.join(REPO, 'experiments'), OUT);
const L = await import('./p59-lib.mjs');
const { NAME, LOGIN, LAPTOP_A } = L;
const ENV = {
  ATRIUM_TERMINAL_SESSION: BOARD, ATRIUM_HERDR_SESSION: BOARD, ATRIUM_PORT: PORT,
  ATRIUM_DATA_DIR: path.join(DEV, 'data'), ATRIUM_APP_USERDATA: path.join(DEV, 'app'),
  ATRIUM_CLAUDE_PROJECTS: CONVOS, ATRIUM_CLAUDE_DESKTOP: 'none', ATRIUM_TEST_PREFIX: 'p397-none-',
  ATRIUM_TAILSCALE: path.join(REPO, 'app', 'test', 'e2e', 'p49-fake-tailscale.mjs'), P49_FAKE_TS_PORT: PORT,
  ATRIUM_WEB_HOSTS: NAME + ':' + SIM + ',localhost:' + SIM,
};
Object.assign(process.env, ENV);
fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(CONVOS, { recursive: true });
const { logger, sleep, until, launch, closeApp } = await import('./harness.mjs');
const { assertTestBoard } = await import('./p9-guard.mjs');
assertTestBoard(ENV, { root: DEV });

const log = logger('p397-' + WHAT + '-' + TAG);
const atrium = (...a) => execFileSync(process.execPath, [path.join(REPO, 'backend', 'bin', 'atrium.mjs'), '--dev', ...a], { encoding: 'utf8', env: process.env, timeout: 120000 });
const call = (m, p = {}) => JSON.parse(atrium('--json', 'call', m, JSON.stringify(p)));
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); log((ok ? 'PASS ' : 'FAIL ') + name + (detail !== '' ? ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 1600)) : '')); };
const shot = (pg, name, clip) => pg.screenshot({ path: path.join(OUT, name + '.png'), ...(clip ? { clip } : {}) }).then(() => log('그림 ' + name + '.png')).catch((e) => log('스크린숏 실패 ' + name + ' ' + e.message.slice(0, 80)));
const list = () => call('session.list');
const byName = (n) => list().find((x) => x.name === n);
const ids = () => Object.fromEntries(list().map((x) => [x.name, x.sessionId]));
const KINDS = [['c1', 'claude', F], ['cx', 'codex', F], ['ds', 'dsh', F], ['ag', 'agy', FA]];

async function setupBoard() {
  log(atrium('backend', 'start').trim().slice(0, 300));
  await sleep(1500);
  fs.mkdirSync(F, { recursive: true }); fs.writeFileSync(path.join(F, 'README.md'), '# mtask-p397-a\n');
  if (!fs.existsSync(FA)) { fs.mkdirSync(FA, { recursive: true }); fs.writeFileSync(path.join(DEV, 'p397-made-fa'), '1'); }
  call('workspace.open', { path: F, select: true });
  call('workspace.open', { path: FA });
  call('settings.set', { key: 'language', value: 'ko' });
  const have = new Set(list().map((x) => x.name));
  if (!have.has('sh0')) { call('session.spawn', { cwd: F, kind: 'shell', name: 'sh0' }); await sleep(600); }
  for (const [n, kind, cwd] of KINDS) if (!have.has(n)) { try { call('session.spawn', { cwd, name: n, ...(kind === 'claude' ? { model: 'haiku' } : { kind }) }); } catch (e) { log('띄우기 실패 ' + n + ' ' + e.message.slice(0, 200)); } await sleep(800); }
  await until(() => list().filter((x) => x.state !== 'starting').length >= 5, 150000, 2000).catch(() => log('준비 기다림 넘김'));
  const l = list();
  check('판: ' + l.map((x) => x.name + ':' + (x.flavor || x.kind) + ':' + x.state).join(' '), l.length >= 5);
  // 예약(사람 API): c1 둘(한 번 2시간 뒤, 매일 09:00 다섯 번), 다른 셋은 하나씩
  for (const v of call('schedule.list').schedules || []) { try { call('schedule.cancel', { id: v.id }); } catch {} }
  const I = ids();
  call('schedule.create', { session: I.c1, text: '원격 작업이 끝났는지 확인해 줘', in: '2h' });
  call('schedule.create', { session: I.c1, text: '아침 점검: 밤새 돈 시험 결과를 본다', at: '09:00', every: '1d', times: 5, missed: 'skip' });
  call('schedule.create', { session: I.cx, text: 'codex 세션 리마인드', in: '3h' });
  call('schedule.create', { session: I.ds, text: 'dsh 세션 리마인드', in: '4h' });
  call('schedule.create', { session: I.ag, text: 'AGY 세션 리마인드', in: '5h', missed: 'ask' });
  // 에이전트가 건 것: c1 자기 자신(board-agent, 말을 걸지 않음)
  const { boardAgent } = await import('./lib/board-agent.mjs');
  const ag = boardAgent({ env: ENV });
  try { await ag.lead('c1', { cwd: F }); const r = await ag.run('c1', 'schedule', 'VPS 학습이 끝났는지 로그를 본다', '--in', '6h'); log('agent schedule ' + r.code + ' ' + (r.stdout || r.stderr).slice(0, 300)); } catch (e) { log('agent schedule 실패 ' + e.message.slice(0, 300)); }
  const all = call('schedule.list').schedules;
  check('예약: 사람 5 + 에이전트 1', all.length === 6 && all.filter((v) => v.by.kind === 'agent').length === 1, all.map((v) => [v.id, v.targetName, v.by.kind, v.dueText]));
  const sums = list();
  check('세션 요약 sched: c1 3, cx·ds·ag 1, 셸 없음', ['c1', 'cx', 'ds', 'ag'].every((n) => { const s = sums.find((x) => x.name === n); return s && s.sched && s.sched.n === (n === 'c1' ? 3 : 1); }) && !(sums.find((x) => x.name === 'sh0') || {}).sched, sums.map((x) => [x.name, x.sched]));
}

const BADGES = () => Object.fromEntries([...document.querySelectorAll('.mt-node[data-name]')].map((n) => [n.dataset.name, (n.querySelector('[data-role=sched-badge]') || {}).textContent || null]));
const CARRIED = ([sid, name]) => { const now = Date.now(); window.__mt.api.emit('schedule.updated', { id: 9001, target: sid, targetName: name, status: 'active', dueAt: now + 26 * 3600e3, dueText: '', text: '(흉내) 잠들기 전 세션 안 ScheduleWakeup: 배포 상태 확인', by: { kind: 'board', reason: 'sleep_handover' }, source: 'carried', missed: 'send', cron: '*/30 * * * *', runs: 0 }); };

async function pc() {
  const I = ids();
  for (const lang of ['ko', 'en']) {
    call('settings.set', { key: 'language', value: lang });
    const { app, page } = await launch({ log, env: { ...ENV }, args: ['--remote-debugging-port=' + DEBUG] });
    const errs = []; page.on('pageerror', (e) => errs.push(e.message));
    try {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.setViewportSize({ width: 1600, height: 960 }).catch(() => {});
      await until(() => page.evaluate(() => window.__mt.getState().schedules.size).then((n) => n >= 6), 20000, 300).catch(() => {});
      await page.evaluate(() => window.__mt.getState().navigateTo && 0);
      await sleep(2500);
      const b = await page.evaluate(BADGES);
      const want = {}; for (const v of call('schedule.list').schedules) want[v.targetName] = (want[v.targetName] || 0) + 1;
      check('[' + lang + '] 노드 배지: 백엔드의 열린 예약 수와 같다(c1·cx·ds·ag 네 종류 같은 꼴), 셸 없음', ['c1', 'cx', 'ds', 'ag'].every((n) => b[n] === String(want[n])) && !b.sh0, { b, want });
      const tip = await page.getAttribute('.mt-node[data-name=c1] [data-role=sched-badge]', 'title');
      check('[' + lang + '] 배지 풍선: 다음 때', /\d\d:\d\d/.test(tip || ''), tip);
      await shot(page, lang + '-1-board');
      // 목록(배지 누름)
      await page.evaluate((id) => window.__mt.getState().navigateTo(id, { focusTerminal: false }), I.c1); await sleep(1500); // 그 노드로 확대(목록 그림을 읽을 수 있게)
      await page.click('.mt-node[data-name=c1] [data-role=sched-badge]');
      await page.waitForSelector('.mt-node[data-name=c1] [data-role=sched-list]');
      await page.evaluate(CARRIED, [I.c1, 'c1']); await sleep(300);
      const rows = await page.$$eval('.mt-node[data-name=c1] [data-role=sched-list] [data-role=rp-row]', (rs) => rs.map((r) => ({ by: r.dataset.by, when: (r.querySelector('[data-role=rp-when]') || {}).textContent, meta: r.querySelector('[data-role=rp-status]').textContent }))); // P407: 줄 꼴(건 쪽은 data-by, 글은 상세에)
      check('[' + lang + '] 세션 목록: 사람·에이전트·옮겨 실음을 글로 가름, 다음 때 순', rows.length === want.c1 + 1 && ['human', 'agent', 'carried'].every((k) => rows.some((r) => r.by === k)), rows);
      const box = await page.$('.mt-node[data-name=c1]'); const bb = box && await box.boundingBox();
      await shot(page, lang + '-2-node-list', bb ? { x: Math.max(0, bb.x - 10), y: Math.max(0, bb.y - 10), width: Math.min(900, bb.width + 20), height: Math.min(700, bb.height + 20) } : undefined);
      if (lang === 'ko') {
        // 지우기: 사람이 건 2시간 뒤 것
        const first = await page.$$eval('.mt-node[data-name=c1] [data-role=rp-row]', (rs) => rs.map((r) => [r.dataset.sched, r.textContent]).find(([, t]) => /원격 작업/.test(t))) || ['none'];
        await page.$eval('.mt-node[data-name=c1] [data-role=rp-row][data-sched="' + first[0] + '"] [data-action=rp-delete]', (e) => e.click()); // P407: 마우스 올림 × 아이콘
        await until(() => page.evaluate(() => (document.querySelector('.mt-node[data-name=c1] [data-role=sched-badge]') || {}).textContent).then((t) => t === '2'), 8000, 200).catch(() => {});
        const after = await page.evaluate(BADGES);
        const gone = !call('schedule.list').schedules.some((v) => String(v.id) === first[0]);
        check('[ko] 지우기: 백엔드에서 지워지고 배지 3 → 2', after.c1 === '2' && gone, { after: after.c1, gone });
      }
      await page.evaluate(() => { const b = document.querySelector('.mt-node[data-name=c1] [data-role=sched-list] .mt-card-min'); if (b) b.click(); });
      // 레일 패널 절
      await page.click('[data-action=scheds-open]');
      await page.waitForSelector('[data-role=rp-panel]'); // P407: 루프 + 예약 한 목록(리포 → 세션 묶음, 받는 이는 세션 머리)
      const sec = await page.$$eval('[data-role=rp-panel] [data-role=rp-row][data-type=sched]', (rs) => rs.map((r) => ({ id: r.dataset.sched, target: r.closest('[data-role=rp-session]').querySelector('[data-role=rp-session-head]').textContent })));
      const due = call('schedule.list').schedules.map((v) => String(v.id));
      check('[' + lang + '] 레일 패널: 판 전체 예약이 모두 있고(+ 흉내 한 줄) 받는 이는 세션 머리', due.every((id) => sec.some((r) => r.id === id)) && sec.every((r) => r.target.startsWith('@')), { sec, due });
      const note = await page.$eval('[data-role=sched-boot-note]', (e) => e.textContent).catch(() => null);
      check('[' + lang + '] 자동 시작이 꺼져 있고(개발용 판) 예약이 있으면 "PC를 다시 켜면…" 한 줄', !!note, note);
      const loopsTitle = await page.$eval('[data-role=rp-panel] .mt-card-title', (e) => e.textContent).catch(() => null);
      const railTip = await page.$eval('[data-action=scheds-open]', (e) => e.getAttribute('title') || e.getAttribute('aria-label') || e.textContent).catch(() => null);
      check('[' + lang + '] 패널 이름(사람 결정): 반복·예약 / Repeat & schedule, 레일 풍선도', loopsTitle === (lang === 'ko' ? '반복 · 예약' : 'Repeat & schedule') && (railTip || '').startsWith(lang === 'ko' ? '반복 · 예약' : 'Repeat & schedule'), { loopsTitle, railTip });
      await shot(page, lang + '-3-panel');
      await page.click('[data-action=scheds-open]');
      // 대화상자: 한 번짜리(확인 없이) → 되풀이(확인 글 한 번)
      await page.$eval('.mt-node[data-name=cx] [data-action=node-menu]', (e) => e.click()); // 22% 배율에서는 머리줄 단추가 숨는다(z-small)
      await page.waitForSelector('[data-action=schedule-new]', { state: 'attached' }); await page.$eval('[data-action=schedule-new]', (e) => e.click());
      await page.waitForSelector('[data-role=sched-dialog]');
      await page.fill('[data-field=sched-text]', lang === 'ko' ? '30분 뒤 빌드 확인' : 'Check the build in 30 minutes');
      await page.fill('[data-field=sched-in]', '30m');
      await shot(page, lang + '-4-dialog');
      await page.click('[data-role=sched-dialog] button.primary');
      await until(() => page.evaluate(() => !document.querySelector('[data-role=sched-dialog]')), 8000, 200).catch(() => {});
      await sleep(600);
      const cxN = await page.evaluate(() => (document.querySelector('.mt-node[data-name=cx] [data-role=sched-badge]') || {}).textContent);
      check('[' + lang + '] 한 번짜리: 확인 없이 만들고 배지가 는다(Codex 세션)', cxN === (lang === 'ko' ? '2' : '3'), cxN);
      await page.$eval('.mt-node[data-name=ds] [data-action=node-menu]', (e) => e.click());
      await page.waitForSelector('[data-action=schedule-new]', { state: 'attached' }); await page.$eval('[data-action=schedule-new]', (e) => e.click());
      await page.fill('[data-field=sched-text]', lang === 'ko' ? '매일 아침 결과 정리' : 'Sum up the results every morning');
      await page.click('[data-field=sched-mode-at]');
      await page.fill('[data-field=sched-at]', '08:30');
      await page.click('[data-field=sched-repeat]');
      await page.fill('[data-field=sched-times]', '3');
      await page.click('[data-field=sched-missed-ask]');
      await page.click('[data-role=sched-dialog] button.primary');
      const confirm = await page.waitForSelector('[data-role=sched-confirm]', { timeout: 5000 }).then((e) => e.textContent()).catch(() => null);
      const stillOpen = await page.$('[data-role=sched-dialog]');
      await shot(page, lang + '-5-repeat-confirm');
      check('[' + lang + '] 되풀이: 먼저 확인 글(토큰), 아직 만들지 않음', !!confirm && !!stillOpen, confirm);
      await page.click('[data-role=sched-dialog] button.primary');
      await until(() => page.evaluate(() => !document.querySelector('[data-role=sched-dialog]')), 8000, 200).catch(() => {});
      const made = call('schedule.list').schedules.find((v) => v.targetName === 'ds' && v.everyMs);
      check('[' + lang + '] 되풀이 만듦: 매 1일, 3번, 놓치면 묻기(dsh 세션)', !!made && made.everyMs === 86400000 && made.times === 3 && made.missed === 'ask', made && { every: made.every, times: made.times, missed: made.missed, dueText: made.dueText });
      if (made) call('schedule.cancel', { id: made.id });
      // 세션 맵 카드 맨 아래 줄 예약(P407: 선 아이콘 + 시각)
      await page.click('[data-action=mission-rail]');
      await page.waitForSelector('[data-role=mm-node]', { timeout: 15000 }).catch(() => {});
      await sleep(1500);
      const more = await page.$$eval('[data-role=mm-node]', (ns) => Object.fromEntries(ns.map((n) => [n.dataset.name, (n.querySelector('[data-role=ta-sched]') || {}).textContent || ''])));
      check('[' + lang + '] 세션 맵 카드: 네 종류 모두 아이콘 + 시각, 셸 없음', ['c1', 'cx', 'ds', 'ag'].every((n) => /\d\d:\d\d/.test(more[n] || '')) && !more.sh0, more);
      await shot(page, lang + '-6-map');
      await page.evaluate(() => window.__mt.getState && 0); await page.keyboard.press('Escape'); await sleep(500);
      await page.$eval('[data-action=mission-rail]', (e) => { if (e.getAttribute('aria-pressed') === 'true' || e.classList.contains('on')) e.click(); }).catch(() => {}); await sleep(500);
      // 설정 › 일반: 로그인 때 켜기(개발용 판은 흐림)
      await page.$eval('[data-action=settings-rail]', (e) => e.click());
      await page.waitForSelector('[data-role=login-start-setting]', { timeout: 10000 });
      const dis = await page.$eval('[data-field=setting-loginStart]', (e) => e.disabled);
      const hint = await page.$eval('[data-role=login-start-setting]', (e) => e.textContent);
      check('[' + lang + '] 설정 칸: 개발용 판에서는 흐리고 꺼져 있음(OS를 부르지 않음), 까닭 글', dis === true && /개발용|development/.test(hint), hint.slice(0, 200));
      const sr = await page.$('[data-role=login-start-setting]'); const sb = sr && await sr.boundingBox();
      await shot(page, lang + '-7-setting-dev', sb ? { x: Math.max(0, sb.x - 20), y: Math.max(0, sb.y - 120), width: Math.min(1000, sb.width + 40), height: 260 } : undefined);
      if (lang === 'ko') {
        // 가짜 로그인 항목으로 켬·끔(실제 레지스트리 Run 키는 건드리지 않는다)
        await app.evaluate(() => { global.__mtLoginItemFake = { items: [] }; });
        await page.keyboard.press('Escape'); await sleep(400);
        await page.$eval('[data-action=settings-rail]', (e) => e.click());
        await page.waitForSelector('[data-role=login-start-setting]');
        await until(() => page.$eval('[data-field=setting-loginStart]', (e) => !e.disabled), 5000, 200).catch(() => {});
        const off0 = await page.$eval('[data-field=setting-loginStart]', (e) => ({ disabled: e.disabled, checked: e.checked }));
        await page.click('[data-field=setting-loginStart]'); await sleep(600);
        const on = await app.evaluate(({ app: a }) => ({ items: global.__mtLoginItemFake.items, exe: process.execPath, real: a.getLoginItemSettings === undefined }));
        const c1 = await page.$eval('[data-field=setting-loginStart]', (e) => e.checked);
        await shot(page, 'ko-8-setting-fake-on', sb ? { x: Math.max(0, sb.x - 20), y: Math.max(0, sb.y - 120), width: Math.min(1000, sb.width + 40), height: 260 } : undefined);
        check('[ko] 가짜 로그인 항목: 기본 끔 → 켜면 지금 electron.exe + [app 폴더, --tray-start] 하나', off0.checked === false && !off0.disabled && c1 && on.items.length === 1 && on.items[0].path === on.exe && on.items[0].args[1] === '--tray-start' && path.resolve(on.items[0].args[0]) === path.join(REPO, 'app'), { off0, on });
        await page.click('[data-field=setting-loginStart]'); await sleep(600);
        const offd = await app.evaluate(() => global.__mtLoginItemFake.items);
        check('[ko] 끄면 항목을 지운다', offd.length === 0, offd);
        await app.evaluate(() => { delete global.__mtLoginItemFake; });
        try { fs.rmSync(path.join(DEV, 'app', 'login-item.fake.json'), { force: true }); } catch {}
      }
      await page.keyboard.press('Escape');
      check('[' + lang + '] 페이지 오류 없음', errs.length === 0, errs.slice(0, 3));
    } finally { await closeApp(app); }
    await sleep(1500);
  }
}

// --tray-start: 창·초점 없이 트레이와 백엔드. 트레이 "열기"로 창이 뜨고, 두 번째 --tray-start 실행도 창을 열지 않는다
async function tray() {
  const { _electron: electron } = await import('playwright');
  const env = Object.fromEntries(Object.entries({ ...process.env, ...ENV }).filter(([k]) => !/^(CLAUDECODE|CLAUDE_CODE_|CLAUDE_EFFORT|CLAUDE_PID|CLAUDE_AGENT_SDK|ELECTRON_RUN_AS_NODE)/.test(k)));
  const app = await electron.launch({ args: ['.', '--dev', '--tray-start', '--remote-debugging-port=' + DEBUG], cwd: path.join(REPO, 'app'), env, timeout: 60000 });
  try {
    await sleep(6000);
    const st = await app.evaluate(({ BrowserWindow }) => ({ wins: BrowserWindow.getAllWindows().length, focused: !!BrowserWindow.getFocusedWindow(), tray: global.__mtTray ? global.__mtTray.state().hasTray : null }));
    check('--tray-start: 창 없음·초점 없음·트레이 있음', st.wins === 0 && !st.focused && st.tray === true, st);
    const health = call('session.list').length;
    check('--tray-start: 백엔드에 붙음(세션 목록)', health >= 5, health);
    // 두 번째 실행(로그인 항목이 한 번 더 떠도)
    const exe = path.join(REPO, 'app', 'node_modules', 'electron', 'dist', 'electron.exe');
    const second = spawn(exe, ['.', '--dev', '--tray-start'], { cwd: path.join(REPO, 'app'), env, stdio: 'ignore' });
    const code = await new Promise((r) => { const t = setTimeout(() => { try { second.kill(); } catch {} r('timeout'); }, 20000); second.on('exit', (c) => { clearTimeout(t); r(c); }); });
    await sleep(1500);
    const st2 = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length);
    check('두 번째 --tray-start 실행: 곧 끝나고 창을 열지 않음', code !== 'timeout' && st2 === 0, { code, wins: st2 });
    const logText = fs.readFileSync(path.join(DEV, 'data', 'logs', 'app-main.log'), 'utf8').split('\n').slice(-80).join('\n');
    const tail = logText.slice(logText.lastIndexOf('second instance with --tray-start'));
    check('main 기록: tray start·second instance 줄, 두 번째 실행은 ready 뒤 아무것도 하지 않음', /tray start: no window/.test(logText) && /second instance with --tray-start/.test(logText) && !/tray start: no window/.test(tail), logText.split('\n').filter((l) => /tray start|second instance|login item|app start/.test(l)).slice(-5));
    // 트레이에서 열기
    const winP = app.waitForEvent('window', { timeout: 30000 });
    await app.evaluate(() => global.__mtTray.run('open'));
    const page = await winP;
    await page.waitForFunction(() => window.__mt && window.__mt.getState().boardLoaded, null, { timeout: 90000 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await sleep(2500);
    const b = await page.evaluate(BADGES);
    check('트레이 "열기": 창이 뜨고 판·예약 배지가 보임', !!b.c1, b);
    await shot(page, 'tray-open');
  } finally { await closeApp(app); }
}

async function pair(pg) {
  await pg.goto('http://localhost:' + SIM + '/');
  await pg.waitForSelector('[data-role=pair]', { timeout: 30000 });
  await pg.fill('[data-field=pair-code]', call('device.code').code);
  await pg.click('[data-action=pair-submit]');
  await pg.waitForFunction(() => window.__mt && window.__mt.api && window.__mt.api.conn.phase === 'open', null, { timeout: 60000 });
  await sleep(1500);
}
const toUrl = (p) => 'file:///' + p.replace(/\\/g, '/');
const pwDir = path.join(process.env.LOCALAPPDATA || '', 'ms-playwright');
const chromeExe = (() => { try { return fs.readdirSync(pwDir).filter((x) => /^chromium-\d+$/.test(x)).sort().reverse().map((x) => path.join(pwDir, x, 'chrome-win64', 'chrome.exe')).find((f) => fs.existsSync(f)); } catch { return null; } })();
const SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

async function phone() {
  const pw = await import('playwright');
  const { startTsSim } = await import(toUrl(path.join(REPO, 'backend', 'tools', 'ts-sim-proxy.mjs')));
  const sim = startTsSim({ listen: SIM, target: Number(PORT), name: NAME, login: LOGIN, keepOrigin: true }); sim.cfg.ip = LAPTOP_A;
  await sim.ready;
  const browser = await pw.chromium.launch({ headless: true, ...(chromeExe ? { executablePath: chromeExe } : {}) });
  try {
    const I = ids();
    for (const lang of ['ko', 'en']) {
      call('settings.set', { key: 'language', value: lang });
      const ctx = await browser.newContext({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: SAFARI, locale: lang === 'ko' ? 'ko-KR' : 'en-US', reducedMotion: 'reduce' });
      const p0 = await ctx.newPage(); await pair(p0); await p0.close();
      const pg = await ctx.newPage();
      const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
      await pg.addInitScript(() => { try { if (!sessionStorage.getItem('p397-init')) { sessionStorage.setItem('p397-init', '1'); localStorage.setItem('mt.mobileTab', 'sessions'); } } catch {} });
      await pg.goto('http://localhost:' + SIM + '/');
      await pg.waitForSelector('[data-role=mp-ready]', { state: 'attached', timeout: 60000 });
      await sleep(2000);
      const metas = await pg.$$eval('[data-role=mp-sched]', (es) => es.map((e) => e.textContent));
      check('[' + lang + '] 휴대폰 줄 메타: 아이콘 + 시각(네 종류)', metas.length >= 4 && metas.every((t) => /\d\d:\d\d/.test(t)), metas); // P407
      await pg.screenshot({ path: path.join(OUT, 'phone-' + lang + '-1-list.png') });
      // 휴대폰에서 건 것(사람(휴대폰))
      if (lang === 'ko') await pg.evaluate((id) => window.__mt.api.call('schedule.create', { session: id, text: '휴대폰에서 건 리마인드', in: '90m' }), I.c1);
      await pg.evaluate((id) => window.__mtMobile.open(id), I.c1);
      await pg.click('[data-role=mp-mark-sched]'); // 예약은 이름 패널 안
      await pg.waitForSelector('[data-role=mp-scheds]', { timeout: 20000 });
      await sleep(800);
      const rows = await pg.$$eval('[data-role=mp-sched-row]', (rs) => rs.map((r) => ({ id: r.dataset.sched, by: r.dataset.by, text: r.textContent })));
      check('[' + lang + '] 휴대폰 세션 화면: 예약 목록(사람(휴대폰)·사람·에이전트 가름)', rows.length >= 3 && rows.some((r) => r.by === 'phone') && rows.some((r) => r.by === 'agent'), rows);
      await pg.screenshot({ path: path.join(OUT, 'phone-' + lang + '-2-session.png') });
      if (lang === 'en') {
        const tgt = rows.find((r) => r.by === 'phone');
        await pg.click('[data-role=mp-sched-row][data-sched="' + tgt.id + '"] [data-action=mp-sched-cancel]');
        await sleep(1200);
        const left = await pg.$$eval('[data-role=mp-sched-row]', (rs) => rs.map((r) => r.dataset.sched));
        check('[en] 휴대폰 ✕: 지우고 목록에서 빠짐(백엔드에서도)', !left.includes(tgt.id) && !call('schedule.list').schedules.some((v) => String(v.id) === tgt.id), left);
        const looks = await pg.evaluate(() => ['[data-role=toast] [data-action=toast-action]', '[data-role=mp-info] .mt-mp-btn'].map((q) => { const e = document.querySelector(q); if (!e) return null; const c = getComputedStyle(e); return { look: [c.backgroundColor, c.color, c.borderTopColor, c.borderTopWidth, c.borderTopLeftRadius, c.fontSize, c.fontWeight].join(' '), h: Math.round(e.getBoundingClientRect().height) }; }));
        check('[en] 휴대폰 알림의 되돌리기 단추: 다른 휴대폰 단추와 같은 모양, 높이 40 이상', looks[0] && looks[1] && looks[0].look === looks[1].look && looks[0].h >= 40, looks);
        await pg.screenshot({ path: path.join(OUT, 'phone-en-3-after-delete.png') });
      }
      check('[' + lang + '] 휴대폰 페이지 오류 없음', errs.length === 0, errs.slice(0, 3));
      await ctx.close();
    }
  } finally { await browser.close(); sim.close && sim.close(); }
}

async function stopBoard() {
  for (const v of (() => { try { return call('schedule.list').schedules; } catch { return []; } })()) { try { call('schedule.cancel', { id: v.id }); } catch {} }
  for (const n of ['c1', 'cx', 'ds', 'ag', 'sh0']) { try { log(atrium('kill', n, '--yes').trim().slice(0, 200)); } catch (e) { log('kill ' + n + ' ' + e.message.slice(0, 160)); } }
  await sleep(3000);
  try { log(atrium('terminal', 'stop', '--yes').trim().slice(0, 200)); } catch (e) { log('terminal stop ' + e.message.slice(0, 160)); }
  try { log(atrium('backend', 'stop').trim().slice(0, 200)); } catch (e) { log('backend stop ' + e.message.slice(0, 160)); }
}

if (WHAT === 'setup') await setupBoard();
else if (WHAT === 'pc') await pc().catch((e) => check('pc 단계가 던짐', false, e.stack.slice(0, 1200)));
else if (WHAT === 'tray') await tray();
else if (WHAT === 'phone') await phone();
else if (WHAT === 'stop') await stopBoard();
const fail = results.filter((r) => !r.ok);
fs.writeFileSync(path.join(OUT, WHAT + '-results.json'), JSON.stringify(results, null, 1));
log('결과 ' + (results.length - fail.length) + '/' + results.length);
process.exit(fail.length ? 1 : 0);
