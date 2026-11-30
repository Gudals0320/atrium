// P407 창 시험: 반복·예약 패널(레일 "반복·예약" RepeatPanel)·노드 배지·세션 맵 카드·휴대폰 세션 화면 예약 줄.
//   목록(리포 → 세션 묶음 머리, 루프 + 예약 한 목록), 거르기 칩(전체·반복·한 번·문제), 펼침(전체 글·상세·동작), 지우기(마우스 올림 ×) + 되돌리기(예약 restore·끝난 줄 dismiss·루프 6초 미룸),
//   지금 보내기, 반복 멈춤·이어 가기, 아래 안내 설정 링크, 노드 배지·루프 배지·맵 카드 아이콘. 불변식: 화면 어디에도 ⏰·⟳·⏸·■ 글자가 없다.
// 가짜 예약(모두 실제 백엔드에): 리포 A(a1·a2·sh0), 리포 B(b1·b2). 한 번·되풀이·멈춘 되풀이·곧(8분 뒤)·사흘 뒤, 루프(돌고 있음·멈춤·세션 닫혀 멈춤),
//   늦게 보냄·묻는 중(1분 뒤 예약을 건 뒤 백엔드를 끄고 100초 뒤 다시 켬, ATRIUM_SCHEDULE_GRACE_MS=20초), 실패(b2를 닫은 뒤 때가 됨).
// 판: 따로 띄운 개발용 판(atrium-dev-p407, 48105, backend/.dev)만. 창 원격 디버깅 포트 9586, 휴대폰 흉내 프록시 48205. 실제 대화는 쓰지 않는다.
// 세션은 claude --model haiku(말을 거는 것은 늦게 보냄·지금 보내기 두 번뿐, 글은 "ok만 답해").
// 실행: node app/test/e2e/p407-panel.mjs <setup|pc|phone|restart|stop> [round]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const WHAT = process.argv[2] || 'setup';
const TAG = process.argv[3] || 'round-1';
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev');
const OUT = path.join(REPO, 'experiments', 'p407', TAG);
const CONVOS = 'C:\\Workspace\\mtask-p407-projects';
const FA = 'C:\\Workspace\\mtask-p407-a', FB = 'C:\\Workspace\\mtask-p407-b';
const BOARD = 'atrium-dev-p407', PORT = '48105', DEBUG = '9586', SIM = 48205;
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_|MT_HERDR)/.test(k)) delete process.env[k];
for (const k of Object.keys(process.env)) if (/^(CLAUDECODE|CLAUDE_CODE_|CLAUDE_EFFORT|CLAUDE_PID|CLAUDE_AGENT_SDK|ELECTRON_RUN_AS_NODE)/.test(k)) delete process.env[k];
process.env.MT_E2E_OUT = path.relative(path.join(REPO, 'experiments'), OUT);
const L = await import('./p59-lib.mjs');
const { NAME, LOGIN, LAPTOP_A } = L;
const ENV = {
  ATRIUM_TERMINAL_SESSION: BOARD, ATRIUM_HERDR_SESSION: BOARD, ATRIUM_PORT: PORT,
  ATRIUM_DATA_DIR: path.join(DEV, 'data'), ATRIUM_APP_USERDATA: path.join(DEV, 'app'),
  ATRIUM_CLAUDE_PROJECTS: CONVOS, ATRIUM_CLAUDE_DESKTOP: 'none', ATRIUM_TEST_PREFIX: 'p407-none-',
  ATRIUM_SCHEDULE_GRACE_MS: '20000',
  ATRIUM_TAILSCALE: path.join(REPO, 'app', 'test', 'e2e', 'p49-fake-tailscale.mjs'), P49_FAKE_TS_PORT: PORT,
  ATRIUM_WEB_HOSTS: NAME + ':' + SIM + ',localhost:' + SIM,
};
Object.assign(process.env, ENV);
fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(CONVOS, { recursive: true });
const { logger, sleep, until, launch, closeApp } = await import('./harness.mjs');
const { assertTestBoard } = await import('./p9-guard.mjs');
assertTestBoard(ENV, { root: DEV });

const log = logger('p407-' + WHAT + '-' + TAG);
const atrium = (...a) => execFileSync(process.execPath, [path.join(REPO, 'backend', 'bin', 'atrium.mjs'), '--dev', ...a], { encoding: 'utf8', env: process.env, timeout: 180000 });
const call = (m, p = {}) => JSON.parse(atrium('--json', 'call', m, JSON.stringify(p)));
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); log((ok ? 'PASS ' : 'FAIL ') + name + (detail !== '' ? ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 1600)) : '')); };
const shot = (pg, name, clip) => pg.screenshot({ path: path.join(OUT, name + '.png'), ...(clip ? { clip } : {}) }).then(() => log('그림 ' + name + '.png')).catch((e) => log('스크린숏 실패 ' + name + ' ' + e.message.slice(0, 80)));
const list = () => call('session.list');
const ids = () => Object.fromEntries(list().map((x) => [x.name, x.sessionId]));
const scheds = (all = false) => call('schedule.list', all ? { all: true } : { panel: true }).schedules;
const GLYPH = /[⏰⟳⏸■]/u;

async function setupBoard() {
  log(atrium('backend', 'start').trim().slice(0, 300));
  await sleep(1500);
  for (const f of [FA, FB]) { fs.mkdirSync(f, { recursive: true }); fs.writeFileSync(path.join(f, 'README.md'), '# ' + path.basename(f) + '\n'); }
  call('workspace.open', { path: FA, select: true });
  call('workspace.open', { path: FB });
  call('settings.set', { key: 'language', value: 'ko' });
  const have = new Set(list().map((x) => x.name));
  if (!have.has('sh0')) { call('session.spawn', { cwd: FA, kind: 'shell', name: 'sh0' }); await sleep(600); }
  for (const [n, cwd] of [['a1', FA], ['a2', FA], ['b1', FB], ['b2', FB]]) if (!have.has(n)) { call('session.spawn', { cwd, name: n, model: 'haiku' }); await sleep(900); }
  await until(() => list().filter((x) => x.state !== 'starting').length >= 5, 150000, 2000).catch(() => log('준비 기다림 넘김'));
  check('판: ' + list().map((x) => x.name + ':' + x.state).join(' '), list().length >= 5);
  for (const v of scheds(true)) { try { call('schedule.cancel', { id: v.id }); } catch {} }
  for (const l of call('loop.list').loops || call('loop.list') || []) { try { call('loop.delete', { loop: l.loopId }); } catch {} }
  const I = ids();
  const S = (session, text, o) => call('schedule.create', { session, text, ...o });
  S(I.a1, '[배포 확인] 원격 작업이 끝났는지 확인해 줘. 끝났으면 로그 경로를 알려 줘.', { in: '2h' });
  S(I.a1, '[아침 점검] 밤새 돈 시험 결과를 본다\n실패한 것만 추려 줘.', { at: '09:00', every: '1d', times: 5, missed: 'skip' });
  const rep = S(I.a2, '30분마다 빌드 상태를 본다', { in: '30m', every: '30m', times: 3 });
  call('schedule.pause', { id: rep.id });
  S(I.b1, '[곧] ok만 답해', { in: '8m' });
  S(I.b1, '주간 정리 초안을 쓴다', { in: '3d' });
  // 루프: a1 돌고 있음(10분마다, 3번), b1 멈춤, b2 세션 닫혀 멈춤
  const loop = (session, prompt, every) => call('loop.create', { session, prompt, trigger: { type: 'interval', every, immediate: false }, stop: { maxRuns: 3 }, confirm: true });
  loop(I.a1, '[테스트] 실패한 테스트를 하나 고쳐', '15m');
  const lb = loop(I.b1, '문서 링크가 깨졌는지 본다', '20m'); call('loop.pause', { loop: lb.loopId });
  loop(I.b2, '닫힐 세션의 루프', '20m');
  // 늦음·실패: 1분 뒤 예약을 걸고 b2를 닫은 뒤 백엔드를 끈다
  S(I.a2, '[늦게 보냄 시험] ok만 답해', { in: '1m' });
  S(I.b1, '[물어볼 것] ok만 답해', { in: '1m', missed: 'ask' });
  S(I.b2, '[닫힌 세션] ok만 답해', { in: '1m' });
  try { log(atrium('kill', 'b2', '--yes').trim().slice(0, 200)); } catch (e) { log('kill b2 ' + e.message.slice(0, 160)); }
  await sleep(3000);
  log(atrium('backend', 'stop').trim().slice(0, 200));
  log('백엔드를 끄고 100초 기다린다(1분 뒤 예약이 꺼진 동안 지나게)');
  await sleep(100000);
  log(atrium('backend', 'start').trim().slice(0, 300));
  await until(() => { try { return scheds().some((v) => v.status === 'failed'); } catch { return false; } }, 60000, 2000).catch(() => log('실패 줄 기다림 넘김'));
  await sleep(4000);
  const v = scheds();
  log('패널 예약: ' + v.map((x) => '#' + x.id + ' ' + x.targetName + ' ' + x.status + (x.ask ? ' ask' : '') + (x.lateFiredAt ? ' late' : '') + ' ' + x.text.slice(0, 20)).join(' | '));
  check('늦게 보냄 하나(a2), 묻는 중 하나(b1), 실패 하나(b2 닫힘)', v.some((x) => x.targetName === 'a2' && x.lateFiredAt) && v.some((x) => x.ask) && v.some((x) => x.status === 'failed' && x.reason === 'target_closed'), v.map((x) => [x.id, x.targetName, x.status, x.reason, !!x.ask, x.lateFiredAt]));
  const loops = call('loop.list');
  log('루프: ' + JSON.stringify((loops.loops || loops).map((l) => [l.targetName, l.status, l.stopReason])));
}

const panelRows = () => [...document.querySelectorAll('[data-role=rp-panel] [data-role=rp-row]')].map((r) => ({ key: r.dataset.key, type: r.dataset.type, problem: r.dataset.problem === '1', tone: r.dataset.tone || null, when: (r.querySelector('[data-role=rp-when]') || {}).textContent || '', title: r.querySelector('[data-role=rp-title]').textContent, status: r.querySelector('[data-role=rp-status]').textContent, icon: r.querySelector('[data-role=rp-icon]').dataset.icon, session: r.closest('[data-role=rp-session]').dataset.session, ws: r.closest('[data-role=rp-ws]').dataset.ws }));
const panelBox = async (page) => { const b = await (await page.$('.mt-loops-panel')).boundingBox(); return { x: Math.max(0, b.x - 8), y: Math.max(0, b.y - 8), width: b.width + 16, height: Math.min(940, b.height + 16) }; };

async function pc() {
  const I = ids();
  if (!scheds().some((v) => v.status === 'active' && /^\[곧\]/.test(v.text))) call('schedule.create', { session: I.b1, text: '[곧] ok만 답해', in: '8m' }); // 다시 돌릴 때(앞 판이 지금 보냄)
  const wsKeys = Object.fromEntries(list().map((x) => [x.name, x.workspaceKey]));
  for (const lang of ['ko', 'en']) {
    call('settings.set', { key: 'language', value: lang });
    const { app, page } = await launch({ log, env: { ...ENV }, args: ['--remote-debugging-port=' + DEBUG] });
    const errs = []; page.on('pageerror', (e) => errs.push(e.message));
    try {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.setViewportSize({ width: 1600, height: 960 }).catch(() => {});
      await until(() => page.evaluate(() => window.__mt.getState().schedules.size).then((n) => n >= 6), 20000, 300).catch(() => {});
      await sleep(2500);
      // 노드 배지: 아이콘 + 수, 글자 없음
      const badges = await page.$$eval('.mt-node[data-name]', (ns) => ns.map((n) => { const s = n.querySelector('[data-role=sched-badge]'), l = n.querySelector('[data-role=loop-badge]'); return { name: n.dataset.name, s: s ? { t: s.textContent, icon: s.dataset.icon, svg: !!s.querySelector('svg') } : null, l: l ? { t: l.textContent, icon: l.dataset.icon, svg: !!l.querySelector('svg') } : null }; }));
      const bn = Object.fromEntries(badges.map((b) => [b.name, b]));
      check('[' + lang + '] 노드 예약 배지: 선 아이콘(svg) + 수, a1 2·b1 3(열린 것만, 멈춘 a2 되풀이는 세지 않음), 글자 아이콘 없음', bn.a1 && bn.a1.s && bn.a1.s.svg && bn.a1.s.t === '2' && bn.b1 && bn.b1.s && /^\d$/.test(bn.b1.s.t) && badges.every((b) => !GLYPH.test((b.s && b.s.t) || '') && !GLYPH.test((b.l && b.l.t) || '')), badges);
      check('[' + lang + '] 루프 배지: 돌고 있음 repeat, 멈춤 pause 아이콘', bn.a1 && bn.a1.l && bn.a1.l.icon === 'repeat' && bn.a1.l.svg && bn.b1 && bn.b1.l && bn.b1.l.icon === 'pause', { a1: bn.a1 && bn.a1.l, b1: bn.b1 && bn.b1.l });
      await shot(page, lang + '-1-board');
      // 패널
      await page.click('[data-action=loops-open]');
      await page.waitForSelector('[data-role=rp-panel]');
      await sleep(500);
      const rows = await page.evaluate(panelRows);
      const wsOrder = await page.$$eval('[data-role=rp-ws]', (ws) => ws.map((w) => [w.dataset.ws, w.querySelector('[data-role=rp-ws-head]').textContent]));
      const heads = await page.$$eval('[data-role=rp-session-head]', (hs) => hs.map((h) => h.textContent));
      check('[' + lang + '] 묶음: 리포 A → B(판 순서), 리포 이름은 워크스페이스 이름, 세션 머리 @이름(닫힌 b2의 루프도 이름·리포가 있다)', wsOrder.length === 2 && !heads.some((h) => h.startsWith('@?')) && wsOrder[0][0] === wsKeys.a1 && wsOrder[1][0] === wsKeys.b1 && /mtask-p407-a/.test(wsOrder[0][1]) && heads.every((h) => h.startsWith('@')), { wsOrder, heads });
      const types = rows.reduce((a, r) => { a[r.type] = (a[r.type] || 0) + 1; return a; }, {});
      check('[' + lang + '] 한 목록: 예약과 루프가 같은 줄 꼴(루프 3, 예약 ≥ 7: ko 단계가 "곧"을 지금 보냄)', types.loop === 3 && types.sched >= 7, types);
      const t1 = rows.find((r) => r.title === '배포 확인');
      check('[' + lang + '] 제목: 글 맨 앞 [..] 안, 첫 줄 시각·남은 때, 둘째 줄 종류, #번호·"놓치면" 없음', !!t1 && /^\d\d:\d\d$/.test(t1.when) && rows.every((r) => !/#\d|놓치면|if missed/.test(r.status)), t1);
      const morning = rows.find((r) => r.title === '아침 점검');
      check('[' + lang + '] 시각 표기: 내일 09:00 / Tomorrow 09:00, 되풀이 아이콘', !!morning && morning.when === (lang === 'ko' ? '내일 09:00' : 'Tomorrow 09:00') && morning.icon === 'repeat', morning);
      const far = rows.find((r) => r.title === '주간 정리 초안을 쓴다');
      check('[' + lang + '] 시각 표기: 그 밖은 M/D(요일)', !!far && (lang === 'ko' ? /^\d+\/\d+\(.\) \d\d:\d\d$/ : /^\w{3} \d+\/\d+ \d\d:\d\d$/).test(far.when), far);
      const soon = rows.find((r) => r.title === '곧');
      if (lang === 'ko' || soon) check('[' + lang + '] 곧(10분 안): 둘째 줄 "곧", 강조', !!soon && soon.tone === 'soon' && /곧|Soon/.test(soon.status), soon);
      const paused = rows.find((r) => r.title === '30분마다 빌드 상태를 본다');
      check('[' + lang + '] 멈춘 되풀이 예약: pause 아이콘, "멈춤", 3번 남음', !!paused && paused.icon === 'pause' && /멈춤|Paused/.test(paused.status) && /3/.test(paused.status), paused);
      const probs = rows.filter((r) => r.problem);
      check('[' + lang + '] 문제 줄: 늦게 보냄·묻는 중·실패·세션 닫힌 루프', probs.some((r) => r.title === '늦게 보냄 시험' && r.tone === 'late') && probs.some((r) => r.title === '물어볼 것' && r.tone === 'late') && probs.some((r) => r.title === '닫힌 세션' && r.tone === 'fail') && probs.some((r) => r.type === 'loop' && r.tone === 'fail'), probs);
      const chips = await page.$$eval('[data-role=rp-chips] button', (bs) => bs.map((b) => [b.dataset.action, Number(b.dataset.n)]));
      const cn = Object.fromEntries(chips);
      check('[' + lang + '] 칩 수: 전체 = 반복 + 한 번, 문제 = 문제 줄 수', cn['rp-filter-all'] === rows.length && cn['rp-filter-repeat'] + cn['rp-filter-once'] === rows.length && cn['rp-filter-problem'] === probs.length, cn);
      const body = await page.evaluate(() => document.body.innerText);
      check('[' + lang + '] 불변식: 화면 어디에도 ⏰·⟳·⏸·■ 글자 없음', !GLYPH.test(body), (body.match(GLYPH) || []).join(''));
      // 패널 제목: 이름(사람 결정) 사이 구분이 보인다(옛 그림: 굵은 제목 글꼴에서 붙인 "·"가 한글 사이에 묻혀 "반복예약"으로 보였다)
      const ttl = await page.$eval('[data-role=rp-panel] .mt-card-title', (e) => { const txt = e.textContent; const node = e.firstChild; const i = txt.search(/[·&]/); const r = document.createRange(); r.setStart(node, Math.max(0, i - 1)); r.setEnd(node, i + 2); const w3 = r.getBoundingClientRect().width; r.setStart(node, i); r.setEnd(node, i + 1); return { txt, sepW: r.getBoundingClientRect().width, w3 }; });
      check('[' + lang + '] 패널 제목: 반복 · 예약 / Repeat & schedule, 구분 글자가 보이는 폭(띄어 씀)', ttl.txt === (lang === 'ko' ? '반복 · 예약' : 'Repeat & schedule') && ttl.sepW >= 3 && ttl.w3 >= ttl.sepW + 4, ttl);
      const note = await page.$('[data-role=sched-boot-note] [data-action=rp-boot-settings]');
      check('[' + lang + '] 아래 안내: 로그인 때 켜기가 꺼져 있어(개발용 판) 짧은 한 줄 + 설정 링크', !!note);
      await shot(page, lang + '-2-panel', await panelBox(page));
      // 거르기
      for (const f of ['problem', 'repeat', 'once']) {
        await page.click('[data-action=rp-filter-' + f + ']'); await sleep(250);
        const r = await page.evaluate(panelRows);
        const ok = f === 'problem' ? r.length === probs.length && r.every((x) => x.problem) : f === 'repeat' ? r.length === cn['rp-filter-repeat'] && r.every((x) => x.type === 'loop' || ['repeat', 'pause'].includes(x.icon)) : r.length === cn['rp-filter-once'] && r.every((x) => x.type === 'sched');
        check('[' + lang + '] 거르기 ' + f, ok, r.map((x) => x.title));
        if (f === 'problem') await shot(page, lang + '-3-filter-problem', await panelBox(page));
      }
      await page.click('[data-action=rp-filter-all]'); await sleep(250);
      // 지우기 ×: 마우스를 올릴 때만
      const key = rows.find((r) => r.title === '배포 확인').key;
      const sel = '[data-role=rp-panel] [data-role=rp-row][data-key="' + key + '"]';
      await page.mouse.move(5, 5); await sleep(200);
      const op0 = await page.$eval(sel + ' [data-action=rp-delete]', (e) => getComputedStyle(e).opacity);
      await page.hover(sel); await sleep(200);
      const op1 = await page.$eval(sel + ' [data-action=rp-delete]', (e) => getComputedStyle(e).opacity);
      check('[' + lang + '] 지우기 ×: 평소 숨김, 마우스를 올리면 보임', op0 === '0' && op1 === '1', { op0, op1 });
      await shot(page, lang + '-4-hover', await panelBox(page));
      // 펼침(되풀이 아침 점검)
      const mk = rows.find((r) => r.title === '아침 점검').key;
      await page.click('[data-role=rp-panel] [data-role=rp-row][data-key="' + mk + '"] [data-action=rp-toggle]');
      await page.waitForSelector('[data-role=rp-panel] [data-role=rp-row][data-key="' + mk + '"] [data-role=rp-detail]');
      await sleep(600);
      const det = await page.$eval('[data-role=rp-panel] [data-role=rp-row][data-key="' + mk + '"] [data-role=rp-detail]', (d) => ({ text: d.querySelector('[data-role=rp-fulltext]').textContent, id: (d.querySelector('[data-role=rp-d-id] dd') || {}).textContent, missed: (d.querySelector('[data-role=rp-d-missed] dd') || {}).textContent, acts: [...d.querySelectorAll('button')].map((b) => b.dataset.action) }));
      check('[' + lang + '] 상세: 전체 글(줄바꿈 그대로)·번호·놓쳤을 때·동작(지금 보내기·반복 멈춤·세션으로·지우기)', det.text.includes('\n') && /실패한 것만/.test(det.text) && /^#\d+$/.test(det.id || '') && !!det.missed && ['rp-fire', 'rp-pause', 'rp-go', 'rp-detail-delete'].every((a) => det.acts.includes(a)), det);
      await shot(page, lang + '-5-detail', await panelBox(page));
      if (lang === 'ko') {
        // 반복 멈춤 → 이어 가기
        const mid = Number(mk.slice(1));
        await page.click('[data-role=rp-row][data-key="' + mk + '"] [data-action=rp-pause]');
        await until(() => scheds().find((v) => v.id === mid).status === 'paused', 8000, 300).catch(() => {});
        const st1 = scheds().find((v) => v.id === mid).status;
        await page.waitForSelector('[data-role=rp-row][data-key="' + mk + '"] [data-action=rp-resume]', { timeout: 5000 }).catch(() => {});
        await page.click('[data-role=rp-row][data-key="' + mk + '"] [data-action=rp-resume]').catch(() => {});
        await until(() => scheds().find((v) => v.id === mid).status === 'active', 8000, 300).catch(() => {});
        check('[ko] 반복 멈춤 → 이어 가기(백엔드 상태)', st1 === 'paused' && scheds().find((v) => v.id === mid).status === 'active', st1);
        // 지금 보내기(b1 "곧", haiku에 ok만)
        const sk = soon.key;
        await page.click('[data-role=rp-row][data-key="' + sk + '"] [data-action=rp-toggle]');
        await page.waitForSelector('[data-role=rp-row][data-key="' + sk + '"] [data-action=rp-fire]');
        await page.click('[data-role=rp-row][data-key="' + sk + '"] [data-action=rp-fire]');
        const sid = Number(sk.slice(1));
        await until(() => scheds(true).find((v) => v.id === sid).status === 'done', 8000, 300).catch(() => {});
        const fired = scheds(true).find((v) => v.id === sid);
        check('[ko] 지금 보내기: 한 번짜리는 보내고 끝(기록 manual), 목록에서 빠짐', fired.status === 'done' && fired.history.some((h) => h.kind === 'fired' && h.manual), { status: fired.status, h: fired.history.map((h) => h.kind) });
        await sleep(800);
        check('[ko] 지금 보낸 줄은 패널에서 빠짐', !(await page.$('[data-role=rp-row][data-key="' + sk + '"]')));
        // 지우기 + 되돌리기(예약)
        await page.hover(sel); await page.click(sel + ' [data-action=rp-delete]');
        await page.waitForSelector('[data-role=toast] [data-action=toast-action]', { timeout: 5000 });
        await shot(page, 'ko-6-undo-toast');
        const gone = !(await page.$(sel));
        await page.click('[data-role=toast] [data-action=toast-action]');
        await sleep(1500);
        const back = scheds().find((v) => v.restoredFrom === Number(key.slice(1)));
        check('[ko] 지우기 → 줄 빠짐 → 되돌리기: 같은 글로 새 번호(restoredFrom)', gone && !!back && /배포 확인/.test(back.text), back && { id: back.id, from: back.restoredFrom });
        // 루프 지우기 + 되돌리기(6초 미룸)
        const lk = rows.find((r) => r.type === 'loop' && r.session === I.a1).key;
        const lsel = '[data-role=rp-row][data-key="' + lk + '"]';
        await page.hover(lsel); await page.click(lsel + ' [data-action=rp-delete]');
        await sleep(400);
        const hidden = !(await page.$(lsel));
        await page.click('[data-role=toast] [data-action=toast-action]');
        await sleep(7500);
        const lp = (call('loop.list').loops || call('loop.list')).find((l) => 'l' + l.loopId === lk);
        check('[ko] 루프 지우기 → 숨김 → 되돌리기: 6초 뒤에도 백엔드에 남음', hidden && !!lp && !!(await page.$(lsel)), { hidden, lp: !!lp });
        // 끝난 실패 줄 치우기 + 되돌리기
        const fk = rows.find((r) => r.title === '닫힌 세션').key;
        const fsel = '[data-role=rp-row][data-key="' + fk + '"]';
        await page.hover(fsel); await page.click(fsel + ' [data-action=rp-delete]');
        await sleep(800);
        const fgone = !(await page.$(fsel)) && !scheds().some((v) => 's' + v.id === fk);
        await page.click('[data-role=toast] [data-action=toast-action]');
        await sleep(1200);
        check('[ko] 실패 줄 치우기(dismiss) → 되돌리기로 다시 보임', fgone && scheds().some((v) => 's' + v.id === fk) && !!(await page.$(fsel)), { fgone });
        // 세션 머리 → 세션으로 가기
        await page.click('[data-role=rp-session-head]');
        await sleep(800);
      }
      // 아래 안내 설정 링크 → 설정 › 일반
      await page.click('[data-action=rp-boot-settings]');
      const gen = await page.waitForSelector('[data-role=general-settings]', { timeout: 8000 }).then(() => true).catch(() => false);
      check('[' + lang + '] 설정 링크: 설정 › 일반을 연다', gen);
      await page.keyboard.press('Escape'); await sleep(500);
      // 노드 배지 → 그 세션 목록(같은 줄 꼴)
      await page.evaluate((id) => window.__mt.getState().navigateTo(id, { focusTerminal: false }), I.b1); await sleep(1500);
      await page.$eval('.mt-node[data-name=b1] [data-role=sched-badge]', (e) => e.click());
      await page.waitForSelector('.mt-node[data-name=b1] [data-role=sched-list] [data-role=rp-row]', { timeout: 5000 }).catch(() => {});
      const nrows = await page.$$eval('.mt-node[data-name=b1] [data-role=sched-list] [data-role=rp-row]', (rs) => rs.map((r) => r.querySelector('[data-role=rp-title]').textContent));
      check('[' + lang + '] 노드 배지 목록: 패널과 같은 줄(제목)', nrows.length >= 2, nrows);
      const askLine = await page.$$eval('.mt-node[data-name=b1] [data-role=sched-list] [data-role=rp-row]', (rs) => rs.map((r) => r.querySelector('[data-role=rp-status]').textContent).find((s) => /묻는|asking/.test(s)) || null);
      check('[' + lang + '] 노드 목록 묻는 중 글: 사전 그대로(보낼지)', askLine === (lang === 'ko' ? '한 번 · 늦음 · 보낼지 묻는 중' : 'Once · Late · asking whether to send'), askLine);
      // 글을 읽을 수 있게 목록만 2배로 키운 그림 하나(그림 뒤 되돌림)
      const lb = await page.$eval('.mt-node[data-name=b1] [data-role=sched-list]', (e) => { e.style.transformOrigin = 'top left'; e.style.transform = 'scale(2)'; e.style.zIndex = '50'; const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; }).catch(() => null);
      if (lb) await shot(page, lang + '-7b-node-list-2x', { x: Math.max(0, lb.x - 6), y: Math.max(0, lb.y - 6), width: Math.min(1590, lb.width + 12), height: Math.min(950, lb.height + 12) });
      await page.$eval('.mt-node[data-name=b1] [data-role=sched-list]', (e) => { e.style.transform = ''; e.style.zIndex = ''; }).catch(() => {});
      const nb = await page.$('.mt-node[data-name=b1]'); const bb = nb && await nb.boundingBox();
      await shot(page, lang + '-7-node-list', bb ? { x: Math.max(0, bb.x - 10), y: Math.max(0, bb.y - 10), width: Math.min(900, bb.width + 20), height: Math.min(760, bb.height + 20) } : undefined);
      // 세션 맵 카드
      await page.click('[data-action=mission-rail]');
      await page.waitForSelector('[data-role=mm-node]', { timeout: 15000 }).catch(() => {});
      await sleep(1500);
      const cards = await page.$$eval('[data-role=mm-node]', (ns) => Object.fromEntries(ns.map((n) => { const s = n.querySelector('[data-role=ta-sched]'), l = n.querySelector('[data-role=ta-loops]'); return [n.dataset.name, { sched: s ? { icon: s.dataset.icon, t: s.textContent, svg: !!s.querySelector('svg') } : null, loops: l ? l.textContent : null, more: (n.querySelector('[data-role=ta-more]') || {}).textContent || '' }]; })));
      check('[' + lang + '] 세션 맵 카드: 예약 아이콘(svg) + 시각, 루프 아이콘 + 수, 글자 없음, 셸 없음', cards.a1 && cards.a1.sched && cards.a1.sched.svg && /\d\d:\d\d/.test(cards.a1.sched.t) && cards.a1.loops === '1' && Object.values(cards).every((c) => !GLYPH.test(c.more)) && !(cards.sh0 && cards.sh0.sched), cards);
      await shot(page, lang + '-8-map');
      await page.keyboard.press('Escape'); await sleep(500);
      check('[' + lang + '] 페이지 오류 없음', errs.length === 0, errs.slice(0, 3));
    } finally { await closeApp(app); }
    await sleep(1500);
  }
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
      await pg.addInitScript(() => { try { if (!sessionStorage.getItem('p407-init')) { sessionStorage.setItem('p407-init', '1'); localStorage.setItem('mt.mobileTab', 'sessions'); } } catch {} });
      await pg.goto('http://localhost:' + SIM + '/');
      await pg.waitForSelector('[data-role=mp-ready]', { state: 'attached', timeout: 60000 });
      await sleep(2000);
      const metas = await pg.$$eval('[data-role=mp-sched]', (es) => es.map((e) => { const s = e.querySelector('svg'); const r = s && s.getBoundingClientRect(); return { t: e.textContent, svg: !!s, w: r ? Math.round(r.width) : 0, fill: s ? getComputedStyle(s).fill : '', icon: (e.querySelector('[data-icon]') || {}).dataset?.icon }; }));
      // 옛 버그(P407 첫 그림): 휴대폰 페이지에 .mt-i 꼴이 없어 아이콘이 크고 검게 채워진 원이 됐다 → 글 크기 안의 선 아이콘
      check('[' + lang + '] 휴대폰 줄 메타: 선 아이콘(svg, 글 크기·채움 없음) + 시각, 글자 없음', metas.length >= 2 && metas.every((m) => m.svg && m.w > 0 && m.w <= 24 && /none/.test(m.fill) && /\d\d:\d\d/.test(m.t) && !GLYPH.test(m.t)), metas);
      await pg.screenshot({ path: path.join(OUT, 'phone-' + lang + '-1-list.png') });
      await pg.evaluate((id) => window.__mtMobile.open(id), I.b1);
      await pg.waitForSelector('[data-role=mp-scheds]', { timeout: 20000 });
      await sleep(800);
      const rows = await pg.$$eval('[data-role=mp-sched-row]', (rs) => rs.map((r) => ({ id: r.dataset.sched, tone: r.dataset.tone || null, when: (r.querySelector('[data-role=mp-sched-when]') || {}).textContent || '', title: r.querySelector('[data-role=mp-sched-title]').textContent, status: r.querySelector('[data-role=mp-sched-status]').textContent, icon: r.querySelector('[data-role=mp-sched-icon]').dataset.icon })));
      check('[' + lang + '] 휴대폰 세션 화면: 제목·둘째 줄 상태·아이콘(PC와 같은 규칙), 묻는 중은 늦음', rows.length >= 2 && rows.some((r) => r.title === '물어볼 것' && r.tone === 'late') && rows.some((r) => r.title === '주간 정리 초안을 쓴다' && (lang === 'ko' ? /\(.\)/ : /^\w{3} /).test(r.when)) && rows.every((r) => ['clock', 'repeat', 'pause'].includes(r.icon)), rows);
      // 터미널(xterm) 안은 하네스 화면 글(예: Claude Code의 "⏸ manual mode on")이라 뺀다
      const body = await pg.evaluate(() => { const c = document.body.cloneNode(true); c.querySelectorAll('.xterm, [data-role=mp-term]').forEach((e) => e.remove()); document.body.appendChild(c); c.style.position = 'absolute'; c.style.left = '-99999px'; const t = c.innerText; c.remove(); return t; });
      check('[' + lang + '] 휴대폰 불변식: 앱 글(터미널 밖)에 ⏰·⟳·⏸·■ 글자 없음', !GLYPH.test(body), (body.match(GLYPH) || []).join(''));
      await pg.screenshot({ path: path.join(OUT, 'phone-' + lang + '-2-session.png') });
      if (lang === 'en') {
        const tgt = rows.find((r) => r.title === '주간 정리 초안을 쓴다');
        await pg.click('[data-role=mp-sched-row][data-sched="' + tgt.id + '"] [data-action=mp-sched-cancel]');
        await pg.waitForSelector('[data-role=toast] [data-action=toast-action]', { timeout: 5000 }).catch(() => {});
        await pg.screenshot({ path: path.join(OUT, 'phone-en-3-undo-toast.png') });
        const left = await pg.$$eval('[data-role=mp-sched-row]', (rs) => rs.map((r) => r.dataset.sched));
        await pg.click('[data-role=toast] [data-action=toast-action]').catch(() => {});
        await sleep(2000);
        const back = scheds().find((v) => v.restoredFrom === Number(tgt.id));
        const now = await pg.$$eval('[data-role=mp-sched-row]', (rs) => rs.map((r) => r.querySelector('[data-role=mp-sched-title]').textContent));
        check('[en] 휴대폰 ✕ → 빠짐 → 되돌리기: 새 번호로 다시 보임', !left.includes(tgt.id) && !!back && now.includes('주간 정리 초안을 쓴다'), { left, back: back && back.id, now });
      }
      check('[' + lang + '] 휴대폰 페이지 오류 없음', errs.length === 0, errs.slice(0, 3));
      await ctx.close();
    }
  } finally { await browser.close(); sim.close && sim.close(); }
}

async function stopBoard() {
  for (const v of (() => { try { return scheds(true); } catch { return []; } })()) { try { call('schedule.cancel', { id: v.id }); } catch {} }
  for (const n of ['a1', 'a2', 'b1', 'b2', 'sh0']) { try { log(atrium('kill', n, '--yes').trim().slice(0, 200)); } catch (e) { log('kill ' + n + ' ' + e.message.slice(0, 160)); } }
  await sleep(3000);
  try { log(atrium('terminal', 'stop', '--yes').trim().slice(0, 200)); } catch (e) { log('terminal stop ' + e.message.slice(0, 160)); }
  try { log(atrium('backend', 'stop').trim().slice(0, 200)); } catch (e) { log('backend stop ' + e.message.slice(0, 160)); }
}

if (WHAT === 'setup') await setupBoard().catch((e) => check('setup 단계가 던짐', false, e.stack.slice(0, 1200)));
else if (WHAT === 'pc') await pc().catch((e) => check('pc 단계가 던짐', false, e.stack.slice(0, 1200)));
else if (WHAT === 'phone') await phone().catch((e) => check('phone 단계가 던짐', false, e.stack.slice(0, 1200)));
else if (WHAT === 'stop') await stopBoard();
else if (WHAT === 'restart') { log(atrium('backend', 'stop').trim().slice(0, 200)); log(atrium('backend', 'start').trim().slice(0, 200)); } // 백엔드 코드를 고친 뒤(판 값 그대로)
const fail = results.filter((r) => !r.ok);
fs.writeFileSync(path.join(OUT, WHAT + '-results.json'), JSON.stringify(results, null, 1));
log('결과 ' + (results.length - fail.length) + '/' + results.length);
process.exit(fail.length ? 1 : 0);
