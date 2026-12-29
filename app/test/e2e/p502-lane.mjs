// P502 창 시험: 목표 판 항목의 일 칩(여섯 상태, 일 여럿, 다시 엶), 긴 글에서 칩 내려감(배율 셋), 영역 머리 레인 칩의 멈춤·관리자 없음 표(펼침·접힘),
//   목표 판 머리의 멈춤 표와 깨우기 스위치(plan.drive, drive 칸이 없으면 없음), 목표 레인 카드(why 셋: 자원 카드로 그리지 않고 "레인 열기"가 목표 판을 연다).
// 판: 따로 띄운 개발용 판(atrium-dev-p502, 48152, backend/.dev)만. 창의 원격 디버깅 포트 9652. 한 번에 한 창.
// 세션은 셸뿐(w1·w2는 일 칩이 가리키는 세션). 레인은 plan.import로 만든다(관리자 없음). P501(drive·stalled·plan.drive)이 아직 없을 수 있어
//   새 칸과 일 상태·레인 카드는 페이지 안 흉내로 넣는다: api.call의 plan.* 답에 흉내 칸을 덧붙이고 plan.drive는 부른 인자를 적고 답을 만든다, decision.changed emit.
// 실행(워크트리 뿌리): node app/test/e2e/p502-lane.mjs <setup|shots|plain|stop> [round]   결과는 experiments/p502/<round>/(저장소 밖).
//   plain: 흉내 없이 찍는다(고치기 전 빌드와 견줄 그림, P502_DIST=before면 backend/.dev/old-…/app/dist를 app/dist 대신 쓴다).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { labDir } from './lib/lab.mjs';

const WHAT = process.argv[2] || 'shots';
const TAG = process.argv[3] || 'r1';
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev');
const OUT = path.join(REPO, 'experiments', 'p502', TAG);
const BOARD = 'atrium-dev-p502', PORT = '48152', DEBUG = '9652';
const FOLDERS = [labDir('mtask-p502-a'), labDir('mtask-p502-b')];
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_|CLAUDECODE$|CLAUDE_CODE_)/.test(k)) delete process.env[k];
process.env.MT_E2E_OUT = path.relative(path.join(REPO, 'experiments'), OUT);
const ENV = {
  ATRIUM_TERMINAL_SESSION: BOARD, ATRIUM_HERDR_SESSION: BOARD, ATRIUM_PORT: PORT,
  ATRIUM_DATA_DIR: path.join(DEV, 'data'), ATRIUM_APP_USERDATA: path.join(DEV, 'app'),
  ATRIUM_CLAUDE_PROJECTS: path.join(DEV, 'p502', 'convos'), ATRIUM_CLAUDE_DESKTOP: 'none', ATRIUM_TEST_PREFIX: 'p502-none-',
  // 휴대폰 단계(phone): 가짜 tailscale과 휴대폰 흉내 프록시(48452)로 휴대폰 페이지를 연다(p402와 같은 길)
  ATRIUM_TAILSCALE: path.join(REPO, 'app', 'test', 'e2e', 'p49-fake-tailscale.mjs'), P49_FAKE_TS_PORT: PORT,
};
const SIM = 48452;
{ const { NAME } = await import('./p59-lib.mjs'); ENV.ATRIUM_WEB_HOSTS = `${NAME}:${SIM},localhost:${SIM}`; } // 판을 띄울 때(setup) 휴대폰 흉내 프록시의 주소를 받게
Object.assign(process.env, ENV);
fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(ENV.ATRIUM_CLAUDE_PROJECTS, { recursive: true });
const { logger, sleep, launch, closeApp } = await import('./harness.mjs');
const { assertTestBoard } = await import('./p9-guard.mjs');
assertTestBoard(ENV, { root: DEV });

const log = logger(`p502-${WHAT}-${TAG}`);
const atrium = (...a) => execFileSync(process.execPath, [path.join(REPO, 'backend', 'bin', 'atrium.mjs'), '--dev', ...a], { encoding: 'utf8', env: process.env, timeout: 180000 });
const call = (m, p = {}) => JSON.parse(atrium('--json', 'call', m, JSON.stringify(p)));
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 1600)}` : ''}`); };
const AWAKE = ['--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'];
const shot = (pg, name, opts = {}) => pg.screenshot({ path: path.join(OUT, `${name}.png`), ...opts }).then(() => log(`그림 ${name}.png`)).catch((e) => log(`스크린숏 실패 ${name} ${e.message.slice(0, 80)}`));
const sess = (n) => call('session.list').find((s) => s.name === n);
async function waitFor(fn, ms = 120000, every = 1500) { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) return null; await sleep(every); } }
const wsKey = (f) => { const wl = call('workspace.list'); return (wl.workspaces.find((w) => path.resolve(w.root || w.path || '').toLowerCase() === path.resolve(f).toLowerCase()) || {}).key; };
const lanes = () => call('plan.list', { all: true }).plans;
const LONG = '센서가 밤사이 보낸 값 가운데 빠진 시간대를 찾아 기록 표의 같은 줄에 "빠짐"으로 적고, 다음 날 아침 첫 값이 들어오면 그 칸을 저절로 채운 뒤 바뀐 칸 수를 하루 요약에 한 줄로 남긴다';
const item = (text, who = 'head', done = false) => ({ text, who, done: done ? { by: 'user', at: Date.now() - 3600e3, via: 'pc' } : null });
const docA = () => ({ version: 1, goal: '작은 온실의 물주기 기록을 손으로 적지 않게 한다', metrics: [], focus: 'M1', milestones: [{ code: 'M1', title: '기록 자동 채우기', purpose: null, doneWhen: null, state: 'open', items: [
  item('센서 값 받기'), item('기록 표에 매핑'), item('온실 PC에 수집기 설치', 'user'), item('빠진 값 알림 초안'), item('하루 요약 줄', 'head', true), item('기록 양식 내보내기'),
  item('옛 기록 옮기기'), item('수집기 다시 켜기 처리'), item('표 머리 고치기', 'head', true), item(LONG), item('일 없는 항목(지금과 같아야 함)'), item('사용자 확인', 'user')] }] });
const small = (n, user) => ({ version: 1, goal: n + ' 목표', metrics: [], focus: 'M1', milestones: [{ code: 'M1', title: n + ' 첫 단계', purpose: null, doneWhen: null, state: 'open', items: [item('준비'), ...Array.from({ length: user }, (_, i) => item(n + ' 확인 ' + (i + 1), 'user'))] }] });

async function setup() {
  for (const f of FOLDERS) fs.mkdirSync(f, { recursive: true });
  log(atrium('backend', 'start'));
  for (const [n, f] of [['w1', 0], ['w2', 0], ['sh3', 1]]) if (!sess(n)) log(atrium('spawn', FOLDERS[f], '--name', n, '--kind', 'shell'));
  await waitFor(() => wsKey(FOLDERS[0]) && wsKey(FOLDERS[1]), 60000);
  const ka = wsKey(FOLDERS[0]), kb = wsKey(FOLDERS[1]);
  for (const [n, d, k] of [['수집', docA(), ka], ['결제', small('결제', 1), ka], ['배송', small('배송', 0), ka], ['문서', small('문서', 1), kb], ['배포', small('배포', 0), kb], ['검색', small('검색', 0), kb], ['로그', small('로그', 0), kb]])
    if (!lanes().find((l) => l.name === n)) log(JSON.stringify(call('plan.import', { workspace: k, new: n, doc: JSON.stringify(d) })).slice(0, 200));
  log(lanes().map((l) => `#${l.no} ${l.name} ${l.status} ${l.wsKey}`).join('\n'));
}

// 흉내: 레인마다 덧붙일 칸(planId → { work?, reopened?, drive?, stalled? })
function fakesFor(L, owner) {
  const by = (n) => L.find((l) => l.name === n);
  const A = by('수집'), B = by('결제'), C = by('배송'), D = by('문서'), E = by('배포');
  const now = Date.now(), m = 60000;
  const u = (to, state, ago, extra = {}) => ({ unitId: 'u' + to + ago, to, state, at: now - ago * m, closedAt: null, ...extra });
  const w = (units) => { const last = [...units].sort((a, b) => a.at - b.at).pop(); return { state: last.state, unitId: last.unitId, to: last.to, at: last.at, units, reopened: units.filter((x) => x.reopen).length }; };
  const work = {
    'M1.1': w([u('w1', 'assigned', 5)]), 'M1.2': w([u('w2', 'reported', 12)]), 'M1.3': w([u('w1', 'reported', 20)]), 'M1.4': w([u('w2', 'merging', 3)]),
    'M1.5': w([u('w1', 'merged', 70)]), 'M1.6': w([u('w2', 'failed', 30)]), 'M1.7': w([u('p9', 'cancelled', 90)]),
    'M1.8': w([u('w1', 'failed', 120), u('p7', 'cancelled', 80), u('w2', 'assigned', 2)]), 'M1.9': w([u('w1', 'reported', 200), u('w2', 'assigned', 4, { reopen: true })]),
    'M1.10': w([u('w1', 'assigned', 1)]),
  };
  return {
    [A.planId]: { work, reopened: 1, drive: true, stalled: null, owner },
    [B.planId]: { work: {}, reopened: 0, drive: true, stalled: { since: now - 25 * m, why: 'no_progress' }, owner },
    [C.planId]: { work: {}, reopened: 0, drive: true, stalled: null }, // 관리자 없음(import 레인은 관리자가 없다)
    [D.planId]: { work: {}, reopened: 0, drive: false, stalled: { since: now - 70 * m, why: 'cap' } },
    [E.planId]: { work: {}, reopened: 0, drive: true, stalled: null, owner: { sessionId: 'gone-p502', name: 'old-lead', open: false } }, // 깨우기 켠 레인의 닫힌 관리자("@이름 (닫힘)")
  };
}
// 페이지에 흉내를 건다: plan.* 답에 칸 덧붙이기, plan.drive는 적고 답 만들기, 지금 레인을 다시 넣기(emit)
async function installFakes(page, fakes) {
  await page.evaluate((fk) => {
    const api = window.__mt.api;
    window.__p502 = { fakes: fk, calls: [], nav: [] };
    if (!api.__p502orig) api.__p502orig = api.call.bind(api);
    const add = (v) => { if (v && v.planId != null && window.__p502.fakes[v.planId]) Object.assign(v, window.__p502.fakes[v.planId]); return v; };
    api.call = async (m, p) => {
      if ((m === 'decision.ignore' || m === 'decision.raise') && p && p.id >= 95000) { window.__p502.calls.push({ m, p }); return { ok: true }; } // 흉내 레인 카드
      if (m === 'plan.drive') { window.__p502.calls.push({ m, p }); const v = await api.__p502orig('plan.get', { planId: p.planId, log: 0 }); window.__p502.fakes[p.planId] = { ...(window.__p502.fakes[p.planId] || {}), drive: !!p.on }; return add(v); }
      const r = await api.__p502orig(m, p);
      if (m === 'plan.get') add(r); else if (m === 'plan.list' && r && r.plans) r.plans.forEach(add); else if (r && r.plan) add(r.plan);
      return r;
    };
    const st = window.__mt.getState();
    const nav = st.navigateTo; st.navigateTo = (id, o) => { window.__p502.nav.push(id); return nav && nav(id, o); };
  }, fakes);
  // 지금 레인을 흉내 칸과 함께 다시 넣는다(같은 rev의 plan.changed 꼴)
  await page.evaluate(async () => { const api = window.__mt.api; const r = await api.call('plan.list', { all: true }); for (const l of r.plans) { const v = await api.call('plan.get', { planId: l.planId, log: 0 }); api.emit('plan.changed', v); } });
  await sleep(500);
}
const laneCards = (L) => { const by = (n) => L.find((l) => l.name === n); const now = Date.now(); const card = (id, l, why, q) => ({ id, sessionId: '@lane', name: '@lane', question: q, options: [], why: null, createdAt: now - 4 * 60000, state: 'open', auto: false, kind: 'guard', workspaceKey: l.wsKey, cmds: [], guard: { scope: 'lane', planId: l.planId, no: l.no, name: l.name, why, open: true, at: now - 4 * 60000 } });
  return [card(95001, by('결제'), 'no_progress', `레인 #${by('결제').no} 결제: 25분째 진행 없이 멈췄습니다. 열린 항목 2개`), card(95002, by('문서'), 'cap', ''), card(95003, by('배송'), 'orphan', `레인 #${by('배송').no} 배송: 관리자가 없습니다`),
    { ...card(95004, by('배송'), 'orphan', ''), deferred: true, wakeAt: now + 3600e3 }]; }; // 95004: 미룬 레인 카드(나중 묶음, 물음이 비어 창 사전)

async function openWin() {
  const { app, page } = await launch({ log, env: { ...ENV }, args: [`--remote-debugging-port=${DEBUG}`, ...AWAKE] });
  await app.evaluate(({ BrowserWindow, screen }) => { const w = BrowserWindow.getAllWindows()[0]; const ds = screen.getAllDisplays(); const left = Math.min(...ds.map((d) => d.bounds.x)); const b = w.getBounds(); w.setPosition(left - b.width - 200, 40); }).catch(() => {});
  await sleep(2500);
  await page.setViewportSize({ width: 1600, height: 1000 }).catch(() => {});
  if (await page.evaluate(() => !!document.querySelector('[data-role=sidebar]'))) { await page.click('[data-role=top-left] [data-action=sidebar]').catch(() => {}); await sleep(600); }
  return { app, page };
}
const zoom = (app, z) => app.evaluate(({ BrowserWindow }, zz) => BrowserWindow.getAllWindows()[0].webContents.setZoomFactor(zz), z);
const panelBox = (page) => page.evaluate(() => { const p = document.querySelector('[data-role=plan-panel]'); if (!p) return null; const r = p.getBoundingClientRect(); return { x: Math.max(0, r.x - 6), y: Math.max(0, r.y - 6), width: r.width + 12, height: Math.min(r.height + 12, window.innerHeight - r.y) }; });
const headBox = (page, k) => page.evaluate((kk) => { const e = document.querySelector(`.mt-region[data-ws="${kk}"] .mt-region-head`); const r = e.getBoundingClientRect(); return { x: Math.max(0, r.x - 10), y: Math.max(0, r.y - 10), width: Math.min(1100, window.innerWidth - r.x), height: r.height + 20 }; }, k);
async function openPanel(page, ka, planId) {
  await page.evaluate(() => { const b = document.querySelector('[data-action=plan-close]'); if (b) b.click(); });
  await page.evaluate((k) => window.__mt.getState().fitWorkspace(k), ka); await sleep(900);
  if (await page.$(`[data-role=plan-chip][data-plan="${planId}"]`)) await page.click(`[data-role=plan-chip][data-plan="${planId}"]`);
  else { await page.click(`.mt-region[data-ws="${ka}"] [data-role=plan-chip-fold]`); await sleep(400); await page.click(`[data-action=plan-lane-open][data-plan="${planId}"]`); } // 접힌 칩이면 목록에서
  await sleep(1000);
}

async function shots() {
  const { app, page } = await openWin();
  try {
    const L = lanes(); const by = (n) => L.find((l) => l.name === n);
    const ka = wsKey(FOLDERS[0]), kb = wsKey(FOLDERS[1]);
    const w2 = sess('w2'); // 관리자 흉내(수집·결제): 판에 열린 세션 w2. import한 레인은 관리자가 없다
    await installFakes(page, fakesFor(L, { sessionId: w2.sessionId, name: 'w2', open: true }));
    for (const lang of ['ko', 'en']) {
      call('settings.set', { key: 'language', value: lang }); await sleep(900);
      // 1. 항목 줄
      await openPanel(page, ka, by('수집').planId);
      const rows = await page.evaluate(() => [...document.querySelectorAll('[data-role=plan-panel] [data-role=plan-item]')].map((e) => { const c = e.querySelector('[data-role=plan-work]'); return { id: e.dataset.item, chip: c ? c.textContent : null, state: c && c.dataset.state, tone: c && c.dataset.tone, more: c && c.dataset.more, go: c && c.dataset.go, reopen: (e.querySelector('[data-role=plan-reopen]') || {}).dataset?.count || null, title: c ? c.title : null }; }));
      const st = Object.fromEntries(rows.map((r) => [r.id, r]));
      const six = ['M1.1', 'M1.2', 'M1.4', 'M1.5', 'M1.6', 'M1.7'].map((id) => st[id] && st[id].state);
      check(`[${lang}] C1 여섯 상태 칩`, six.join() === 'assigned,reported,merging,merged,failed,cancelled', rows);
      check(`[${lang}] C1 색 갈래(맡김 주황·보고됨 보통·사용자 항목 보고됨 노랑·병합 중 주황·체크된 합침 흐림·실패 문제·끊김 흐림)`, ['M1.1:run', 'M1.2:plain', 'M1.3:turn', 'M1.4:run', 'M1.5:dim', 'M1.6:bad', 'M1.7:dim'].every((s) => { const [id, tone] = s.split(':'); return st[id] && st[id].tone === tone; }), rows.map((r) => r.id + ':' + r.tone));
      check(`[${lang}] C1 일 여럿이면 +2, title에 셋 모두(최근 것부터)`, st['M1.8'] && st['M1.8'].more === '2' && /\+2/.test(st['M1.8'].chip) && st['M1.8'].title.split('\n').length >= 5 && st['M1.8'].title.indexOf('w2') < st['M1.8'].title.indexOf('p7') && st['M1.8'].title.indexOf('p7') < st['M1.8'].title.lastIndexOf('w1'), st['M1.8']);
      check(`[${lang}] 다시 연 항목 표`, st['M1.9'] && st['M1.9'].reopen === '1', st['M1.9']);
      check(`[${lang}] C5 일 없는 항목은 칩·줄 감쌈 없음`, st['M1.11'] && st['M1.11'].chip === null && await page.evaluate(() => !document.querySelector('[data-item="M1.11"] .mt-plan-iline')), st['M1.11']);
      check(`[${lang}] 끊긴 세션(p9)의 칩은 가지 않음, 판에 있는 w1은 감`, st['M1.7'].go === '0' && st['M1.1'].go === '1', [st['M1.7'].go, st['M1.1'].go]);
      const pb = await panelBox(page); await shot(page, `c1-items-${lang}`, { clip: pb });
      // 3. 머리: 수집은 깨우기 켬·멈춤 아님
      const head = await page.evaluate(() => ({ drive: (document.querySelector('[data-role=plan-drive]') || {}).dataset?.on || null, stall: !!document.querySelector('[data-role=plan-head-stall]') }));
      check(`[${lang}] 머리: drive 칸이 있으면 스위치(켬), 멈춤 아니면 표 없음`, head.drive === '1' && !head.stall, head);
      if (lang === 'ko') {
        // C6: 긴 글(배율 셋)
        for (const z of [1, 1.25, 1.5]) {
          await zoom(app, z); await sleep(700);
          await openPanel(page, ka, by('수집').planId);
          const g = await page.evaluate(() => { const e = document.querySelector('[data-item="M1.10"]'); if (!e) return null; const t = e.querySelector('.mt-plan-it'), c = e.querySelector('[data-role=plan-work]'); const tr = t.getBoundingClientRect(), cr = c.getBoundingClientRect(); return { textClipped: t.scrollWidth > t.clientWidth + 1 || getComputedStyle(t).textOverflow === 'ellipsis' && t.scrollWidth > t.clientWidth, chipBelow: cr.top >= tr.bottom - 2, chipRight: Math.round(cr.right), lineRight: Math.round(e.querySelector('.mt-plan-iline').getBoundingClientRect().right), textH: Math.round(tr.height) }; });
          check(`[ko] C6 배율 ${z}: 긴 글은 잘리지 않고 칩이 다음 줄 오른쪽`, g && !g.textClipped && g.chipBelow && Math.abs(g.chipRight - g.lineRight) <= 2, g);
          await page.evaluate(() => { const e = document.querySelector('[data-item="M1.10"]'); e.scrollIntoView({ block: 'center' }); });
          await sleep(300);
          // 배율을 바꾸면 getBoundingClientRect(CSS px)와 찍는 자리(화면 px)가 달라 자르지 않고 창 전체를 찍는다
          await shot(page, `c6-long-z${String(z).replace('.', '')}`);
        }
        await zoom(app, 1); await sleep(600);
        // C2: 칩 누름 → 그 세션으로, 판에 없으면 아무 일 없음
        await openPanel(page, ka, by('수집').planId);
        await page.click('[data-item="M1.7"] [data-role=plan-work]', { force: true }); await sleep(500); // aria-disabled라 Playwright가 기다린다
        const stay = await page.evaluate(() => ({ panel: !!document.querySelector('[data-role=plan-panel]'), nav: window.__p502.nav.slice() }));
        check('C2 판에 없는 세션(p9) 칩을 누르면 아무 일 없음(판 그대로)', stay.panel && stay.nav.length === 0, stay);
        await page.click('[data-item="M1.1"] [data-role=plan-work]'); await sleep(900);
        const w1 = sess('w1');
        const went = await page.evaluate(() => ({ panel: !!document.querySelector('[data-role=plan-panel]'), nav: window.__p502.nav.slice() }));
        check('C2 w1 칩을 누르면 판을 닫고 w1으로(navigateTo)', !went.panel && went.nav.length === 1 && went.nav[0] === w1.sessionId, { went, w1: w1.sessionId });
        await shot(page, 'c2-went-w1');
        // 머리: 멈춤(결제) 켬 → 끔, drive 칸 없음(검색)
        await openPanel(page, ka, by('결제').planId);
        const hb = await panelBox(page);
        await shot(page, 'c3-head-stalled-on', { clip: { ...hb, height: 120 } });
        const hs = await page.evaluate(() => ({ stall: (document.querySelector('[data-role=plan-head-stall]') || {}).textContent, why: (document.querySelector('[data-role=plan-head-stall]') || {}).dataset?.why }));
        check('C3 목표 판 머리에 멈춤 · 진행 없음', hs.why === 'no_progress' && /멈춤/.test(hs.stall || ''), hs);
        await page.click('[data-role=plan-drive] input'); await sleep(900);
        const dc = await page.evaluate(() => ({ calls: window.__p502.calls.slice(), on: document.querySelector('[data-role=plan-drive]').dataset.on, checked: document.querySelector('[data-role=plan-drive] input').checked }));
        check('C4 스위치가 plan.drive { planId, on: false }를 부르고 상태를 따른다', dc.calls.length === 1 && dc.calls[0].p.planId === by('결제').planId && dc.calls[0].p.on === false && dc.on === '0' && !dc.checked, dc);
        await shot(page, 'c4-head-switch-off', { clip: { ...hb, height: 120 } });
        await page.click('[data-role=plan-drive] input'); await sleep(900);
        const dc2 = await page.evaluate(() => ({ calls: window.__p502.calls.map((c) => c.p.on), on: document.querySelector('[data-role=plan-drive]').dataset.on }));
        check('C4 다시 켜면 on: true', dc2.calls.join() === 'false,true' && dc2.on === '1', dc2);
        await openPanel(page, kb, by('검색').planId);
        const nd = await page.evaluate(() => ({ sw: !!document.querySelector('[data-role=plan-drive]'), stall: !!document.querySelector('[data-role=plan-head-stall]') }));
        const wrapNo = await page.evaluate(() => document.querySelector('[data-role=plan-panel] .mt-plan-head').classList.contains('wrap'));
        check('C4 drive 칸이 없는 레인은 스위치 없음, 머리 줄바꿈도 없음(옛 머리처럼 줄어든다)', !nd.sw && !nd.stall && !wrapNo, { nd, wrapNo });
        await shot(page, 'c4-head-no-drive', { clip: { ...(await panelBox(page)), height: 120 } });
        // 관리자 없음(배송, 켬)
        await openPanel(page, ka, by('배송').planId);
        const ow = await page.evaluate(() => { const o = document.querySelector('[data-role=plan-owner]'); return { text: o.textContent, need: o.dataset.need || null, color: getComputedStyle(o).color }; });
        check('C3 깨우기 켠 레인의 관리자 없음은 같은 자리에 눈에 띄게(need)', ow.need === '1' && /관리자 없음/.test(ow.text), ow);
        await shot(page, 'c3-head-no-manager', { clip: { ...(await panelBox(page)), height: 150 } });
        // 깨우기 켠 레인의 닫힌 관리자("@이름 (닫힘)")도 같은 자리에 눈에 띄게
        await openPanel(page, kb, by('배포').planId);
        const oc = await page.evaluate(() => { const o = document.querySelector('[data-role=plan-owner]'); return { text: o.textContent, need: o.dataset.need || null, closed: o.classList.contains('closed'), disabled: o.disabled }; });
        check('C3 깨우기 켠 레인의 닫힌 관리자: "@old-lead (닫힘)"이 need 꼴(누를 수 없음)', oc.need === '1' && oc.closed && oc.disabled && /@old-lead/.test(oc.text), oc);
        await shot(page, 'c3-head-closed-manager', { clip: { ...(await panelBox(page)), height: 150 } });
        await page.evaluate(() => document.querySelector('[data-action=plan-close]').click());
      }
      // 2. 영역 머리 칩
      await page.evaluate(() => window.__mt.getState().fitAll(0)); await sleep(1000);
      const chips = await page.evaluate(() => [...document.querySelectorAll('[data-role=plan-chips]')].map((e) => ({ ws: e.dataset.ws, folded: e.dataset.folded || null, chips: [...e.querySelectorAll('[data-role=plan-chip],[data-role=plan-chip-fold]')].map((c) => ({ text: c.textContent, stall: c.dataset.stall || null, gone: c.dataset.gone || null, marks: [...c.querySelectorAll('.mt-plan-mark')].map((m) => m.dataset.role + ':' + (m.dataset.count || 1)) })) })));
      const ca = chips.find((c) => c.ws === ka), cb = chips.find((c) => c.ws === kb);
      check(`[${lang}] C3 영역 칩: 수집 표 없음, 결제 멈춤, 배송 관리자 없음`, ca && ca.chips.length === 3 && ca.chips.find((c) => /수집/.test(c.text)).marks.length === 0 && ca.chips.find((c) => /결제/.test(c.text)).stall === 'no_progress' && ca.chips.find((c) => /배송/.test(c.text)).gone === '1', ca);
      check(`[${lang}] C3 접힌 칩: 멈춤 1, 관리자 없음 1 따로`, cb && cb.folded === '1' && cb.chips[0].marks.join() === 'plan-stall-mark:1,plan-gone-mark:1', cb);
      await page.evaluate((k) => window.__mt.getState().fitWorkspace(k), ka); await sleep(900);
      await shot(page, `c3-chips-${lang}`, { clip: await headBox(page, ka) });
      await page.evaluate(() => window.__mt.getState().fitAll(0)); await sleep(900);
      await page.click('[data-role=plan-chip-fold]'); await sleep(500);
      await shot(page, `c3-fold-menu-${lang}`);
      const menu = await page.evaluate(() => [...document.querySelectorAll('[data-role=plan-lane-menu] [data-action=plan-lane-open]')].map((e) => e.textContent));
      check(`[${lang}] 접힌 목록 줄에도 멈춤·관리자 없음`, menu.some((x) => /문서/.test(x) && (/멈춤|stalled/.test(x))) && menu.some((x) => /배포/.test(x) && /관리자 없음|no manager/.test(x)), menu);
      await page.keyboard.press('Escape'); await sleep(300);
      // 4. 레인 카드(why 셋)
      await page.evaluate((cards) => window.__mt.api.emit('decision.changed', { cards, held: {}, riding: {} }), laneCards(L));
      await sleep(600);
      await page.click('[data-role=decisions]'); await sleep(800);
      const lc = await page.evaluate(() => [...document.querySelectorAll('[data-role=decision][data-scope=lane]')].map((e) => ({ id: e.dataset.id, head: (e.querySelector('[data-role=decision-lane]') || {}).textContent || null, goBtn: !!e.querySelector('[data-action=decision-go]'), kind: e.querySelector('[data-role=decision-kind]').textContent, q: e.querySelector('[data-role=decision-question]').textContent, why: (e.querySelector('[data-role=lane-why]') || {}).textContent, whyColor: getComputedStyle(e.querySelector('[data-role=lane-why]')).color, edge: getComputedStyle(e).borderLeftColor, acts: [...e.querySelectorAll('button[data-action]')].map((b) => b.dataset.action), text: e.textContent })));
      const bad = lc.filter((c) => c.goBtn || /@lane|폭주|Runaway|CPU|PID/.test(c.text) || c.acts.some((a) => /^guard-|pc-go/.test(a)));
      check(`[${lang}] 레인 카드 셋: 레인 이름 머리(가기 단추 없음), 자원 글·단추 없음, 단추는 레인 열기·무시`, lc.length === 3 && !bad.length && lc.every((c) => c.acts.join() === 'lane-open,decision-ignore' && /#\d/.test(c.head)), lc);
      check(`[${lang}] 까닭 줄은 보조 글색(노랑 아님), 카드 가장자리는 노랑`, lc.every((c) => c.whyColor !== 'rgb(255, 224, 61)' && c.edge === 'rgb(255, 224, 61)'), lc.map((c) => [c.whyColor, c.edge]));
      check(`[${lang}] 물음은 판이 쓴 글, 비었으면 창 사전(cap, 레인 이름 뒤 콜론)`, /: /.test(lc.find((c) => c.id === '95002').q), lc.find((c) => c.id === '95002').q);
      check(`[${lang}] 물음은 판이 쓴 글, 비었으면 창 사전(cap)`, lc.find((c) => c.id === '95001').q.includes('25분째') && lc.find((c) => c.id === '95002').q.length > 5, lc.map((c) => c.q));
      await shot(page, `c3-lane-cards-${lang}`);
      // 미룬 레인 카드(나중 묶음): 레인 꼴(노랑 가장자리), 물음이 비면 창 사전, 자원 글 없음
      await page.click('[data-action=later-toggle]'); await sleep(400);
      const lt = await page.evaluate(() => { const e = document.querySelector('[data-role=later-card][data-id="95004"]'); if (!e) return null; return { scope: e.dataset.scope || null, lane: e.classList.contains('lane'), edge: getComputedStyle(e).borderLeftColor, q: e.querySelector('[data-role=decision-question]').textContent, head: (e.querySelector('[data-role=decision-lane]') || {}).textContent || null, go: !!e.querySelector('[data-action=decision-go]'), text: e.textContent }; });
      check(`[${lang}] 미룬 레인 카드: lane 꼴·노랑 가장자리, 물음은 창 사전(콜론), 가기 단추·자원 글 없음`, lt && lt.scope === 'lane' && lt.lane && lt.edge === 'rgb(255, 224, 61)' && /#\d+ .+: /.test(lt.q) && !lt.go && !/@lane|폭주|Runaway/.test(lt.text), lt);
      await page.evaluate(() => document.querySelector('[data-role=later-card][data-id="95004"]').scrollIntoView({ block: 'center' })); await sleep(200);
      await shot(page, `c3-lane-card-later-${lang}`);
      // 무시: 알림 글에 "@"가 없다(레인 이름)
      await page.click('[data-role=decision][data-id="95002"] [data-action=decision-ignore]'); await sleep(500);
      const toastText = await page.evaluate(() => [...document.querySelectorAll('.mt-toast')].map((e) => e.textContent).join(' | '));
      check(`[${lang}] 레인 카드 무시 알림: "@" 없이 레인 이름`, /#\d+ 문서/.test(toastText) && !/@/.test(toastText), toastText);
      if (lang === 'ko') {
        await page.click('[data-role=decision][data-id="95003"] [data-action=lane-open]'); await sleep(1000);
        const op = await page.evaluate(() => (document.querySelector('[data-role=plan-panel]') || {}).dataset?.plan || null);
        check('레인 카드의 레인 열기가 그 레인의 목표 판을 연다', String(op) === String(by('배송').planId), op);
        await shot(page, 'c3-lane-card-opened');
        await page.evaluate(() => { const b = document.querySelector('[data-action=plan-close]'); if (b) b.click(); });
      }
      await page.keyboard.press('Escape'); await sleep(300);
      await page.evaluate(() => window.__mt.api.emit('decision.changed', { cards: [], held: {}, riding: {} }));
    }
    call('settings.set', { key: 'language', value: 'ko' });
  } finally { await closeApp(app); }
}
// 흉내 없이: 옛 빌드와 견줄 그림(새 칸 없는 레인, 일 없는 항목)
async function plain() {
  const DIST = process.env.P502_DIST || 'after';
  const appDist = path.join(REPO, 'app', 'dist'), kept = appDist + '-p502after';
  if (DIST === 'before') { // 고치기 전 빌드(node scripts/old-build.mjs <커밋>의 app/dist)를 잠깐 app/dist 자리에
    const old = process.env.P502_OLD_DIST; if (!old || !fs.existsSync(path.join(old, 'index.html'))) throw new Error('P502_OLD_DIST=<옛 빌드 app/dist>');
    fs.renameSync(appDist, kept); fs.cpSync(old, appDist, { recursive: true });
  }
  const { app, page } = await openWin().catch((e) => { if (DIST === 'before') { fs.rmSync(appDist, { recursive: true, force: true }); fs.renameSync(kept, appDist); } throw e; });
  try {
    const L = lanes(); const ka = wsKey(FOLDERS[0]);
    call('settings.set', { key: 'language', value: 'ko' }); await sleep(900);
    await page.evaluate(() => window.__mt.getState().fitWorkspace(window.__mt.getState().workspaces[0].key)); await sleep(300);
    await page.evaluate((k) => window.__mt.getState().fitWorkspace(k), ka); await sleep(1000);
    await shot(page, `c5-chips-${DIST}`, { clip: await headBox(page, ka) });
    await openPanel(page, ka, L.find((l) => l.name === '수집').planId);
    await page.evaluate(() => { const r = document.querySelector('[data-role=plan-rev]'); if (r) r.style.visibility = 'hidden'; }); // 언제(…분 전)는 찍는 때마다 달라 가린다
    await shot(page, `c5-panel-${DIST}`, { clip: await panelBox(page) });
  } finally { await closeApp(app); if (DIST === 'before') { await sleep(1500); fs.rmSync(appDist, { recursive: true, force: true }); fs.renameSync(kept, appDist); } }
}
// 휴대폰 간소 페이지(MobileApp, P353)의 할 일: 판이 만든 목표 레인 카드(why 셋)가 자원 카드로 떨어지지 않고 읽히는가(단추는 미루기뿐), 세로 390·320
async function phone() {
  const L = await import('./p59-lib.mjs');
  const { NAME, LOGIN, LAPTOP_A } = L;
  const pw = await import('playwright');
  const pwDir = path.join(process.env.LOCALAPPDATA || '', 'ms-playwright');
  const exe = (() => { try { return fs.readdirSync(pwDir).filter((x) => /^chromium-\d+$/.test(x)).sort().reverse().map((x) => path.join(pwDir, x, 'chrome-win64', 'chrome.exe')).find((f) => fs.existsSync(f)); } catch { return null; } })();
  const { startTsSim } = await import('file:///' + path.join(REPO, 'backend', 'tools', 'ts-sim-proxy.mjs').replace(/\\/g, '/'));
  const sim = startTsSim({ listen: SIM, target: Number(PORT), name: NAME, login: LOGIN, keepOrigin: true }); sim.cfg.ip = LAPTOP_A;
  await sim.ready;
  const Ls = lanes(); const l0 = Ls[0];
  const now = Date.now();
  const card = (id, why, q) => ({ id, sessionId: '@lane', name: '@lane', question: q, options: [], why: null, createdAt: now - 60000, state: 'open', auto: false, kind: 'guard', workspaceKey: l0.wsKey, cmds: [], guard: { scope: 'lane', planId: l0.planId, no: l0.no, name: l0.name, why, open: true, at: now } });
  const cards = [card(95021, 'no_progress', `레인 #${l0.no} ${l0.name}: 진행 없이 멈췄습니다`), card(95022, 'cap', ''), card(95023, 'orphan', `레인 #${l0.no} ${l0.name}: 관리자가 없습니다`)];
  const browser = await pw.chromium.launch({ headless: true, ...(exe ? { executablePath: exe } : {}) });
  try {
    for (const [w, h] of [[390, 844], [320, 568]]) {
      const ctx = await browser.newContext({ viewport: { width: w, height: h }, screen: { width: w, height: h }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1', locale: 'ko-KR', reducedMotion: 'reduce' });
      const pg = await ctx.newPage(); const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
      await pg.goto('http://localhost:' + SIM + '/');
      await pg.waitForSelector('[data-role=pair]', { timeout: 30000 });
      await pg.fill('[data-field=pair-code]', call('device.code').code);
      await pg.click('[data-action=pair-submit]');
      await pg.waitForFunction(() => window.__mt && window.__mt.api && window.__mt.api.conn.phase === 'open' && window.__mtMobile, null, { timeout: 60000 });
      await sleep(1500);
      await pg.evaluate(() => window.__mtMobile.tab('home')); await sleep(300);
      await pg.evaluate((cs) => window.__mt.api.emit('phone.cards', { cards: cs }), cards); await sleep(800);
      const got = await pg.evaluate(() => [...document.querySelectorAll('[data-role=mp-todo][data-scope=lane]')].map((e) => { const r = e.getBoundingClientRect(); return { id: e.dataset.id, text: e.textContent, acts: [...e.querySelectorAll('button')].map((b) => b.dataset.action || b.textContent), w: Math.round(r.right), kind: (e.querySelector('[data-role=mp-todo-kind]') || {}).textContent }; }));
      const vw = await pg.evaluate(() => ({ vw: innerWidth, ox: document.documentElement.scrollWidth > innerWidth }));
      check(`[${w}] 휴대폰 레인 카드 셋: 레인 이름·"레인"·판 글(비면 사전), 폭주 문구·@lane 없음, 했음 단추 없음, 화면 안`, got.length === 3 && got.every((c) => c.kind === '레인' && /레인 #/.test(c.text) && !/@lane|폭주|CPU|PID/.test(c.text) && !c.acts.includes('mp-todo-done') && c.w <= vw.vw) && !vw.ox && /깨우기 상한/.test(got.find((c) => c.id === '95022').text), { got, vw });
      check(`[${w}] 페이지 오류 없음`, !errs.length, errs);
      await pg.evaluate(() => { const e = document.querySelector('[data-role=mp-todo][data-scope=lane]'); if (e) e.scrollIntoView({ block: 'start' }); }); await sleep(300);
      await shot(pg, `c7-phone-lane-cards-${w}`);
      await ctx.close();
    }
  } finally { await browser.close(); sim.close && sim.close(); }
}
// 진짜 P500 백엔드로 맡김 → 보고됨: 말을 걸지 않는 haiku 리드(lead)의 신원으로 레인을 만들고 child --item으로 haiku 워커 w9에게 맡긴다.
//   w9는 atrium done ok만 친다. 창은 목표 판을 연 채 plan.changed로 칩이 맡김 → 보고됨으로 바뀌는지, 바뀜 기록 줄("M1.1 @w9 보고됨")이 어떻게 보이는지 본다.
async function real() {
  const F = labDir('mtask-p502-c'); fs.mkdirSync(F, { recursive: true }); // git도 .claude도 없는 새 폴더(신뢰 질문 없음)
  const { boardAgent } = await import('./lib/board-agent.mjs');
  const ag = boardAgent({ env: ENV });
  if (!sess('lead')) await ag.lead('lead', { cwd: F });
  const kc = await waitFor(() => wsKey(F), 60000);
  if (!lanes().find((l) => l.name === '실행')) for (const a of [['plan', 'new', '실행'], ['plan', 'goal', '맡긴 일의 진행이 레인에 보인다'], ['plan', 'ms', 'M1', '첫 단계'], ['plan', 'item', 'M1', '첫 일'], ['plan', 'item', 'M1', '둘째 일'], ['plan', 'focus', 'M1']]) { const r = await ag.run('lead', ...a); log(a.join(' ') + ' → ' + r.code + ' ' + (r.stdout + r.stderr).slice(0, 200)); }
  const lane = lanes().find((l) => l.name === '실행');
  check('리드가 레인을 만들었다(관리자 lead)', lane && lane.owner && lane.owner.name === 'lead', lane && lane.owner);
  const { app, page } = await openWin();
  try {
    call('settings.set', { key: 'language', value: 'ko' }); await sleep(800);
    await openPanel(page, kc, lane.planId);
    // 다시 돌릴 때: 일이 없고 체크 안 된 항목을 새 이름의 워커에게(앞 돌림의 항목은 리드가 보고를 받고 체크했을 수 있다)
    if (!lanes().find((l) => l.name === '실행').summary) {}
    const g0 = call('plan.get', { planId: lane.planId, log: 0 });
    let IT = g0.doc.milestones[0].items.find((x) => !x.done && !(g0.work && g0.work[x.id]));
    if (!IT) { const r = await ag.run('lead', 'plan', 'item', 'M1', '다시 돌린 일 ' + TAG); log('item → ' + r.stdout.slice(0, 100)); IT = call('plan.get', { planId: lane.planId, log: 0 }).doc.milestones[0].items.find((x) => !x.done && !(g0.work && g0.work[x.id])); await sleep(800); }
    const ID = IT.id, WN = 'w' + (9 + Object.keys(g0.work || {}).length);
    log(`맡길 항목 ${ID}, 워커 ${WN}`);
    const T0 = Date.now();
    const child = ag.run('lead', 'child', WN, '--model', 'haiku', '--item', ID, '--prompt', `This is a board test. Do nothing else: run exactly this one shell command now and then stop: atrium done ok "${ID} test done"`);
    const st = (s) => page.evaluate(([ss, id]) => { const c = document.querySelector(`[data-role=plan-panel] [data-item="${id}"] [data-role=plan-work]`); return c && c.dataset.state === ss ? c.textContent : null; }, [s, ID]);
    const a = await waitFor(() => st('assigned'), 180000, 300);
    check(`C1(실제) 맡기면 목표 판을 연 채 칩이 "@${WN} · 맡김"이 된다(plan.changed)`, a && a.includes('@' + WN), { text: a, ms: Date.now() - T0 });
    const pb = await panelBox(page); await shot(page, 'c1-real-assigned', { clip: pb });
    const cr = await child; log('child → ' + cr.code + ' ' + (cr.stdout + cr.stderr).slice(0, 300));
    const b = await waitFor(() => st('reported'), 300000, 1000);
    const g = call('plan.get', { planId: lane.planId, log: 10 });
    check(`C1(실제) ${WN}가 done ok를 치면 칩이 "@${WN} · 보고됨"(판의 work도 reported)`, b && g.work && g.work[ID] && g.work[ID].state === 'reported', { text: b, work: g.work, ms: Date.now() - T0 });
    await shot(page, 'c1-real-reported', { clip: await panelBox(page) });
    // 바뀜 기록: 일 줄이 지금 그리는 대로 자연스러운가
    await page.evaluate(() => { const b = document.querySelector('[data-action=plan-log]'); b.scrollIntoView({ block: 'center' }); }); await sleep(200);
    await page.click('[data-action=plan-log]'); await sleep(800);
    const rows = await page.evaluate(() => [...document.querySelectorAll('[data-role=plan-log] .mt-plan-log-row')].map((r) => r.textContent));
    check(`바뀜 기록의 일 줄(목표 판을 연 채로): "${ID} @${WN} 보고됨 … @${WN}", 맡김 줄은 리드(@lead)`, rows.some((r) => r.includes(`${ID} @${WN} 보고됨`) && r.replace(`${ID} @${WN}`, '').includes('@' + WN)) && rows.some((r) => r.includes(`${ID} @${WN} 맡김(@lead)`)), rows);
    await page.evaluate(() => { const l = document.querySelector('[data-role=plan-log]'); if (l) l.scrollIntoView({ block: 'end' }); }); await sleep(200);
    await shot(page, 'c1-real-log', { clip: await panelBox(page) });
    fs.writeFileSync(path.join(OUT, 'c1-real-plan.json'), JSON.stringify({ work: g.work, log: g.log }, null, 1));
  } finally { await closeApp(app); }
}
async function stop() {
  // 이 개발용 판의 세션은 모두 이 시험이 띄운 것(p502 장면, 휴대폰 장면)
  for (const n of call('session.list').map((s) => s.name)) try { log(atrium('kill', n, '--yes')); } catch (e) { log('kill ' + n + ' ' + e.message.slice(0, 100)); }
  try { log(atrium('terminal', 'stop', '--yes')); } catch (e) { log(e.message.slice(0, 200)); }
  try { log(atrium('backend', 'stop')); } catch (e) { log(e.message.slice(0, 200)); }
}
try {
  if (WHAT === 'setup') await setup(); else if (WHAT === 'shots') await shots(); else if (WHAT === 'plain') await plain(); else if (WHAT === 'real') await real(); else if (WHAT === 'phone') await phone(); else if (WHAT === 'stop') await stop();
} catch (e) { check('예외 없음', false, e.stack); }
fs.writeFileSync(path.join(OUT, `results-${WHAT}.json`), JSON.stringify(results, null, 1));
const fails = results.filter((r) => !r.ok);
log(`${WHAT} 끝: ${results.length - fails.length}/${results.length}`);
process.exit(fails.length ? 1 : 0);
