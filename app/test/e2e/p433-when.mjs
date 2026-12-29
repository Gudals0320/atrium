// P433 창·판 실시험: 조건 예약(atrium schedule --when). 에이전트(말을 걸지 않는 haiku w1 신원, board-agent)가 자기에게
//   (A) "ready.txt가 생기면" 조건 예약(30초마다 확인)과 (B) 끝내 맞지 않을 조건 예약(출력이 있는 명령)을 건다.
//   맞기 전에는 판이 확인만 돌리고 w1에 아무것도 넣지 않는다(전달 0, 턴 0 = 토큰 0). ready.txt를 만들면 한 번만 넣고(전달 1, 턴 1) A는 끝나며 그 뒤로 더 넣지 않는다.
//   그림: 노드 배지(눈 아이콘), 반복·예약 패널 줄과 상세(확인 명령·마지막 확인·출력 끝·지금 확인), ko·en.
// 판: 따로 띄운 개발용 판(atrium-dev-p433, 48125, backend/.dev)만. 창 원격 디버깅 포트 9606. 실제 대화는 쓰지 않는다(시험 폴더 atrium-lab\\mtask-p433-*).
// 실행: node app/test/e2e/p433-when.mjs <setup|run|pc|stop> [round]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { labDir } from './lib/lab.mjs';

const WHAT = process.argv[2] || 'setup';
const TAG = process.argv[3] || 'round-1';
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev');
const OUT = path.join(REPO, 'backend', '.dev', 'p433-exp', TAG);
const CONVOS = labDir('mtask-p433-projects');
const F = labDir('mtask-p433-a');
const BOARD = 'atrium-dev-p433', PORT = '48125', DEBUG = '9606';
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_|MT_HERDR)/.test(k)) delete process.env[k];
for (const k of Object.keys(process.env)) if (/^(CLAUDECODE|CLAUDE_CODE_|CLAUDE_EFFORT|CLAUDE_PID|CLAUDE_AGENT_SDK|ELECTRON_RUN_AS_NODE)/.test(k)) delete process.env[k];
const ENV = {
  ATRIUM_TERMINAL_SESSION: BOARD, ATRIUM_HERDR_SESSION: BOARD, ATRIUM_PORT: PORT,
  ATRIUM_DATA_DIR: path.join(DEV, 'data'), ATRIUM_APP_USERDATA: path.join(DEV, 'app'),
  ATRIUM_CLAUDE_PROJECTS: CONVOS, ATRIUM_CLAUDE_DESKTOP: 'none', ATRIUM_TEST_PREFIX: 'p433-none-',
};
Object.assign(process.env, ENV);
fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(CONVOS, { recursive: true });
const { logger, sleep, until, launch, closeApp } = await import('./harness.mjs');
const { assertTestBoard } = await import('./p9-guard.mjs');
assertTestBoard(ENV, { root: DEV });

const log = logger('p433-' + WHAT + '-' + TAG);
const atrium = (...a) => execFileSync(process.execPath, [path.join(REPO, 'backend', 'bin', 'atrium.mjs'), '--dev', ...a], { encoding: 'utf8', env: process.env, timeout: 180000 });
const call = (m, p = {}) => JSON.parse(atrium('--json', 'call', m, JSON.stringify(p)));
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); log((ok ? 'PASS ' : 'FAIL ') + name + (detail !== '' ? ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 1600)) : '')); };
const shot = (pg, name, clip) => pg.screenshot({ path: path.join(OUT, name + '.png'), ...(clip ? { clip } : {}) }).then(() => log('그림 ' + name + '.png')).catch((e) => log('스크린숏 실패 ' + name + ' ' + e.message.slice(0, 80)));
const list = () => call('session.list');
const byName = (n) => list().find((x) => x.name === n);
const scheds = (o = { panel: true }) => call('schedule.list', o).schedules;
const deliveriesTo = (n) => call('delivery.list', { session: n, limit: 50 });
const READY = path.join(F, 'ready.txt');
const fwd = (p) => p.split(path.sep).join('/');

async function setup() {
  log(atrium('backend', 'start').trim().slice(0, 300));
  await sleep(1500);
  fs.mkdirSync(F, { recursive: true }); fs.writeFileSync(path.join(F, 'README.md'), '# mtask-p433-a\n');
  try { fs.unlinkSync(READY); } catch {}
  call('workspace.open', { path: F, select: true });
  call('settings.set', { key: 'language', value: 'ko' });
  const { boardAgent } = await import('./lib/board-agent.mjs');
  const ag = boardAgent({ env: ENV });
  await ag.lead('w1', { cwd: F });
  check('판: ' + list().map((x) => x.name + ':' + x.state).join(' '), !!byName('w1'));
  for (const v of scheds({ all: true })) { try { call('schedule.cancel', { id: v.id }); } catch {} }
  const before = deliveriesTo('w1').length;
  const a = await ag.run('w1', 'schedule', '[ready 확인] ready.txt가 생겼다. ok만 답해', '--when', 'test -f ready.txt && cat ready.txt', '--every', '30s');
  log('A: ' + a.code + ' ' + (a.stdout || a.stderr));
  const b = await ag.run('w1', 'schedule', '[빌드 끝] never.txt가 생겼다. ok만 답해', '--when', 'ls -1; echo checking never.txt; test -f never.txt', '--every', '1m', '--until', new Date(Date.now() + 40 * 60_000).toTimeString().slice(0, 5));
  log('B: ' + b.code + ' ' + (b.stdout || b.stderr));
  const en = await ag.run('w1', 'schedule', 'x', '--when', 'true', '--every', '10s');
  check('CLI: --every 10초는 거절(30초~1시간)', en.code !== 0 && /30/.test(en.stdout + en.stderr), (en.stdout + en.stderr).slice(0, 200));
  check('CLI: 조건 예약 둘을 걸었다(종료 0, 만든 글)', a.code === 0 && b.code === 0 && /예약 #\d+: 판이 30초마다/.test(a.stdout), { a: a.stdout, b: b.stdout });
  fs.writeFileSync(path.join(DEV, 'p433-baseline.json'), JSON.stringify({ before, at: Date.now() }));
}

async function run() {
  const base = JSON.parse(fs.readFileSync(path.join(DEV, 'p433-baseline.json'), 'utf8'));
  log('조건이 맞기 전 75초 기다린다');
  await sleep(75000);
  let v = scheds();
  const A = v.find((x) => /ready 확인/.test(x.text)), B = v.find((x) => /빌드 끝/.test(x.text));
  check('맞기 전: A는 여러 번 확인(30초마다, 결과 종료 코드 1), B도 확인(출력 있음)', A && A.check && A.check.n >= 3 && A.check.code === 1 && B && B.check && /checking never.txt/.test(B.check.tail || ''), { A: A && A.check, B: B && B.check });
  const mid = deliveriesTo('w1').length;
  check('불변식: 맞기 전에는 w1에 넣은 전달 0(턴 0, 토큰 0)', mid === base.before, { before: base.before, mid });
  const s1 = byName('w1');
  check('w1은 그동안 쉼(ready·idle·sleeping)', /ready|idle|sleeping/.test(s1.state), s1.state);
  fs.writeFileSync(READY, 'ready at ' + new Date().toISOString() + '\n');
  log('ready.txt를 만들었다. 맞을 때까지 기다린다');
  await until(() => { const x = scheds({ all: true }).find((y) => y.id === A.id); return x && x.status === 'done'; }, 60000, 1000);
  const Ad = scheds({ all: true }).find((y) => y.id === A.id);
  check('맞음: A done(matched), 확인 횟수', Ad.status === 'done' && Ad.reason === 'matched', { reason: Ad.reason, n: Ad.check && Ad.check.n, ms: Ad.check && Ad.check.ms });
  await until(() => deliveriesTo('w1').length === base.before + 1, 30000, 1000).catch(() => {});
  const ds = deliveriesTo('w1');
  check('맞은 뒤 전달 정확히 1(턴 1)', ds.length === base.before + 1, ds.map((d) => [d.status, String(d.text || '').slice(0, 120)]));
  const sent = ds[0] && String(ds[0].text || '');
  check('넣은 글: 판 머리 + 조건이 맞음 + 확인 명령 + 출력 끝(ready at …)', /조건이 맞음/.test(sent) && /확인 명령: test -f ready.txt/.test(sent) && /ready at /.test(sent), sent);
  await until(() => /ready|idle/.test(byName('w1').state), 120000, 2000).catch(() => {});
  log('w1 답 뒤 70초 더 본다(더 넣지 않는가)');
  await sleep(70000);
  check('불변식: 그 뒤 더 넣지 않는다(전달 그대로 1)', deliveriesTo('w1').length === base.before + 1, deliveriesTo('w1').length - base.before);
  const Bv = scheds().find((y) => y.id === B.id);
  check('B는 계속 확인 중(active)', Bv && Bv.status === 'active' && Bv.check.n >= 2, Bv && Bv.check);
  const ev = call('schedule.get', { id: A.id });
  check('A 기록: 결과가 바뀔 때만(exit:1 한 번, ok 한 번)', (ev.history || []).filter((h) => h.kind === 'checked').length === 2, (ev.history || []).map((h) => h.kind + ':' + (h.key || '')));
}

const panelBox = async (page) => { const b = await (await page.$('.mt-scheds-panel')).boundingBox(); return { x: Math.max(0, b.x - 8), y: Math.max(0, b.y - 8), width: b.width + 16, height: Math.min(940, b.height + 16) }; };
async function pc() {
  for (const lang of ['ko', 'en']) {
    call('settings.set', { key: 'language', value: lang });
    const { app, page } = await launch({ log, env: { ...ENV }, args: ['--remote-debugging-port=' + DEBUG] });
    const errs = []; page.on('pageerror', (e) => errs.push(e.message));
    try {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.setViewportSize({ width: 1600, height: 960 }).catch(() => {});
      await until(() => page.evaluate(() => window.__mt.getState().schedules.size).then((n) => n >= 1), 20000, 300).catch(() => {});
      await sleep(2500);
      const badge = await page.$eval('.mt-node[data-name="w1"] [data-role=sched-badge]', (b) => ({ icon: b.dataset.icon, t: b.textContent, tip: b.title, svg: !!b.querySelector('svg') })).catch(() => null);
      check('[' + lang + '] 노드 배지: 눈 아이콘(가장 이른 것이 조건 예약), 풍선 "다음 확인"', badge && badge.icon === 'eye' && badge.svg && (lang === 'ko' ? /다음 확인/ : /next check/).test(badge.tip), badge);
      await shot(page, lang + '-1-board');
      await page.click('[data-action=scheds-open]');
      await page.waitForSelector('[data-role=rp-panel]');
      await sleep(500);
      const rows = await page.$$eval('[data-role=rp-panel] [data-role=rp-row]', (rs) => rs.map((r) => ({ icon: r.querySelector('[data-role=rp-icon]').dataset.icon, title: r.querySelector('[data-role=rp-title]').textContent, status: r.querySelector('[data-role=rp-status]').textContent })));
      const w = rows.find((r) => r.title === '빌드 끝');
      check('[' + lang + '] 패널 줄: 눈 아이콘, "조건 · 1분마다 확인 · 마지막 확인 …: 종료 코드 1"', w && w.icon === 'eye' && (lang === 'ko' ? /조건 · 1분마다 확인 · 마지막 확인 \d\d:\d\d: 종료 코드 1/ : /Condition · checks every 1 min · Last check \d\d:\d\d: exit code 1/).test(w.status), rows);
      await shot(page, lang + '-2-panel', await panelBox(page));
      await page.click('[data-role=rp-row][data-type=sched] [data-action=rp-toggle] >> nth=0');
      await page.waitForSelector('[data-role=rp-detail]');
      await sleep(800);
      const det = await page.$eval('[data-role=rp-detail]', (d) => ({ cmd: (d.querySelector('[data-role=rp-d-cmd] dd') || {}).textContent, last: (d.querySelector('[data-role=rp-d-last] dd') || {}).textContent, out: (d.querySelector('[data-role=rp-d-out] pre') || {}).textContent, check: !!d.querySelector('[data-action=rp-check]'), fire: !!d.querySelector('[data-action=rp-fire]'), missed: !!d.querySelector('[data-role=rp-d-missed]') }));
      check('[' + lang + '] 상세: 확인 명령·마지막 확인·출력 끝, "지금 확인"(지금 보내기·놓쳤을 때 없음)', det.cmd && /test -f never.txt/.test(det.cmd) && /checking never.txt/.test(det.out || '') && det.check && !det.fire && !det.missed, det);
      await shot(page, lang + '-3-detail', await panelBox(page));
      if (lang === 'ko') {
        const before = (await page.$eval('[data-role=rp-d-last] dd', (e) => e.textContent));
        await page.click('[data-action=rp-check]');
        await sleep(4000);
        const after = (await page.$eval('[data-role=rp-d-last] dd', (e) => e.textContent));
        check('[ko] 지금 확인: 확인 횟수가 늘고 보내지 않는다', before !== after && deliveriesTo('w1').length === JSON.parse(fs.readFileSync(path.join(DEV, 'p433-baseline.json'), 'utf8')).before + 1, { before, after });
      }
      const body = await page.evaluate(() => document.body.innerText);
      check('[' + lang + '] 영어 판에 한국어 없음(패널)', lang === 'ko' || !/[가-힣]/.test(await page.$eval('[data-role=rp-panel]', (e) => e.innerText.replace(/ready 확인|빌드 끝|never\.txt가 생겼다\. ok만 답해|ready\.txt가 생겼다\. ok만 답해/g, ''))), '');
      check('[' + lang + '] 창 오류 없음', errs.length === 0, errs);
    } finally { await closeApp(app); }
  }
  call('settings.set', { key: 'language', value: 'ko' });
}

async function stop() {
  for (const v of scheds({ all: true })) { try { call('schedule.cancel', { id: v.id }); } catch {} }
  for (const s of list()) { try { log(atrium('kill', s.name, '--yes').trim().slice(0, 120)); } catch (e) { log('kill ' + s.name + ' ' + e.message.slice(0, 120)); } }
  await sleep(2000);
  try { log(atrium('terminal', 'stop', '--yes').trim().slice(0, 200)); } catch (e) { log('terminal stop ' + e.message.slice(0, 200)); }
  try { log(atrium('backend', 'stop').trim().slice(0, 200)); } catch (e) { log('backend stop ' + e.message.slice(0, 200)); }
}

try {
  if (WHAT === 'setup') await setup();
  else if (WHAT === 'run') await run();
  else if (WHAT === 'pc') await pc();
  else if (WHAT === 'stop') await stop();
} catch (e) { check('예외 ' + WHAT, false, e.stack); }
fs.writeFileSync(path.join(OUT, WHAT + '-results.json'), JSON.stringify(results, null, 2));
const fails = results.filter((r) => !r.ok);
log(`${WHAT}: ${results.length - fails.length}/${results.length} 통과`);
process.exit(fails.length ? 1 : 0);
