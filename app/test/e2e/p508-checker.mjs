// P508 창 시험: 사람 확인 요청(ready)·한 번 더 묻기·목표 판에서 합의·낱말(지킬 것)·항목 칩의 확인 상태·검증 봇(설정 › 봇 카드, 저장소별 표, 세션 꼬리표).
// 판: 따로 띄운 개발용 판(atrium-dev-p508, 48158, backend/.dev)만. 창의 원격 디버깅 포트 9658. 한 번에 한 창.
// P506·P507(검증 봇·확인 요청 백엔드)이 아직 dev에 없어 새 칸·API는 페이지 안 흉내로 넣는다(P505 방식): api.call의 plan.* 답에 계약·기준(ready)·일 칸(check)을 덧붙이고,
//   critCheck는 부른 인자를 적고 흉내 칸을 바꾼다(ready 없는 기준이면 not_ready로 거절: P507 약속). 합의 카드는 decision.changed emit, 답(decision.answer)은 적기만.
//   검증 봇: settings.get에 봇 표 줄(checker)과 checker* 키, checker.status·checker.configs·checker.config.set 흉내, settings.set(checker*)은 적고 settings.updated로 되돌린다.
// 실행(워크트리 뿌리): node app/test/e2e/p508-checker.mjs <setup|shots|sheet|plain|cmp|real|stop> [round]   결과는 experiments/p508/<round>/(저장소 밖).
//   plain: 흉내 없이 찍는다(새 칸 없는 레인·레인 없는 영역·옛 판 설정 › 봇). P508_DIST=before P508_OLD_DIST=<옛 빌드 app/dist>면 고치기 전 빌드로. cmp: before·after 그림을 픽셀로 견준다.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const WHAT = process.argv[2] || 'shots';
const TAG = process.argv[3] || 'r1';
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev');
const OUT = path.join(REPO, 'experiments', 'p508', TAG);
const BOARD = 'atrium-dev-p508', PORT = '48158', DEBUG = '9658';
const FOLDERS = ['C:\\Workspace\\mtask-p508-a', 'C:\\Workspace\\mtask-p508-b', 'C:\\Workspace\\mtask-p508-c'];
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_|CLAUDECODE$|CLAUDE_CODE_)/.test(k)) delete process.env[k];
process.env.MT_E2E_OUT = path.relative(path.join(REPO, 'experiments'), OUT);
const ENV = {
  ATRIUM_TERMINAL_SESSION: BOARD, ATRIUM_HERDR_SESSION: BOARD, ATRIUM_PORT: PORT,
  ATRIUM_DATA_DIR: path.join(DEV, 'data'), ATRIUM_APP_USERDATA: path.join(DEV, 'app'),
  ATRIUM_CLAUDE_PROJECTS: path.join(DEV, 'p508', 'convos'), ATRIUM_CLAUDE_DESKTOP: 'none', ATRIUM_TEST_PREFIX: 'p508-none-',
  ATRIUM_TAILSCALE: path.join(REPO, 'app', 'test', 'e2e', 'p49-fake-tailscale.mjs'), P49_FAKE_TS_PORT: PORT,
};
const SIM = 48458;
{ const { NAME } = await import('./p59-lib.mjs'); ENV.ATRIUM_WEB_HOSTS = `${NAME}:${SIM},localhost:${SIM}`; }
Object.assign(process.env, ENV);
fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(ENV.ATRIUM_CLAUDE_PROJECTS, { recursive: true });
const { logger, sleep, launch, closeApp } = await import('./harness.mjs');
const { assertTestBoard } = await import('./p9-guard.mjs');
assertTestBoard(ENV, { root: DEV });

const log = logger(`p508-${WHAT}-${TAG}`);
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
const item = (text, who = 'head', done = false) => ({ text, who, done: done ? { by: 'user', at: Date.now() - 3600e3, via: 'pc' } : null });
const LONG = '센서가 밤사이 보낸 값 가운데 빠진 시간대를 찾아 기록 표의 같은 줄에 "빠짐"으로 적고, 다음 날 아침 첫 값이 들어오면 그 칸을 저절로 채운 뒤 바뀐 칸 수를 하루 요약에 한 줄로 남긴다';
// 레인 문서(판이 아는 칸만: 새 칸은 흉내로 덧붙인다)
const docA = () => ({ version: 1, goal: '작은 온실의 물주기 기록을 손으로 적지 않게 한다', metrics: [], focus: 'M2', milestones: [
  { code: 'M1', title: '센서 받기', purpose: null, doneWhen: '센서 값이 표에 들어온다', state: 'done', items: [item('센서 값 받기', 'head', true)] },
  { code: 'M2', title: '기록 자동 채우기', purpose: '하루 기록을 사람이 적지 않는다', doneWhen: '일주일 동안 빈 칸 없이 채워진다', state: 'open', items: [item('기록 표에 매핑'), item('온실 PC에 수집기 설치', 'user'), item('빠진 값 알림 초안'), item('하루 요약 줄', 'head', true)] }] });
const docB = () => ({ version: 1, goal: '결제 실패 알림을 하루 안에 본다', metrics: [], focus: 'M1', milestones: [{ code: 'M1', title: '알림 보내기', purpose: null, doneWhen: null, state: 'open', items: [item('알림 글'), item('보낼 곳 정하기', 'user')] }] });
const docOld = () => ({ version: 1, goal: '배송 상태를 고객에게 알린다', metrics: [{ name: '알린 비율', now: '40', target: '90', unit: '%' }], focus: 'M1', milestones: [{ code: 'M1', title: '첫 단계', purpose: '배송 알림을 처음 보낸다', doneWhen: '알림이 한 번 나간다', state: 'open', items: [item('준비'), item('글 쓰기', 'user'), item('보내기 시험', 'head', true), item(LONG)] }] });
const docLong = () => ({ version: 1, goal: '사진 보관함을 옮긴다', metrics: [], focus: 'M1', milestones: [{ code: 'M1', title: '옮기기', purpose: null, doneWhen: null, state: 'open', items: [item('목록 뽑기'), item('옮기기')] }] });


async function setup() {
  for (const f of FOLDERS) fs.mkdirSync(f, { recursive: true });
  fs.mkdirSync(path.join(FOLDERS[0], 'shots'), { recursive: true }); fs.writeFileSync(path.join(FOLDERS[0], 'shots', 'view.txt'), 'p508 근거 파일\n');
  log(atrium('backend', 'start'));
  for (const [n, f] of [['w1', 0], ['w2', 0], ['sh3', 1], ['sh4', 2]]) if (!sess(n)) log(atrium('spawn', FOLDERS[f], '--name', n, '--kind', 'shell'));
  await waitFor(() => wsKey(FOLDERS[0]) && wsKey(FOLDERS[1]) && wsKey(FOLDERS[2]), 60000);
  const ka = wsKey(FOLDERS[0]), kb = wsKey(FOLDERS[1]);
  for (const [n, d, k] of [['수집', docA(), ka], ['결제', docB(), ka], ['배송', docOld(), kb]])
    if (!lanes().find((l) => l.name === n)) log(JSON.stringify(call('plan.import', { workspace: k, new: n, doc: JSON.stringify(d) })).slice(0, 200));
  log(lanes().map((l) => '#' + l.no + ' ' + l.name + ' ' + l.status + ' ' + l.wsKey).join('\n'));
}

// 흉내 칸: planId → { doc: { bounds, stop, agreed, ms: { 코드: { criteria } } }, work }
const READY_NOTE = { ko: '휴대폰으로 온실 화면을 열어 글씨 크기만 보면 됩니다', en: 'Open the greenhouse page on a phone and just check the text size' };
function fakesFor(L, lang = 'ko') {
  const by = (n) => L.find((l) => l.name === n);
  const A = by('수집'), B = by('결제');
  const now = Date.now(), m = 60000;
  const crit = (id, text, check, state, extra = {}) => ({ id, text, check, who: 'head', state, evidence: [], by: null, at: null, self: false, note: null, ready: null, ...extra });
  return {
    [A.planId]: {
      doc: {
        bounds: [
          { id: 'b1', kind: 'out', text: '센서 펌웨어는 고치지 않는다', why: '제조사 몫', vetoed: null },
          { id: 'b2', kind: 'out', text: '물 주는 장치는 건드리지 않는다', why: null, vetoed: null },
          { id: 'b3', kind: 'must', text: '기록 표의 옛 열 이름은 그대로', why: '다른 표가 읽는다', vetoed: null },
          { id: 'b4', kind: 'must', text: '센서 값이 하루 넘게 안 들어오면 바로 멈추고 묻는다', why: null, vetoed: null },
          { id: 'b5', kind: 'assumed', text: '온실 PC는 밤에도 켜져 있다', why: '전기 요금 표', vetoed: null },
          { id: 'b6', kind: 'assumed', text: '센서는 10분마다 값을 보낸다', why: '설명서', vetoed: { at: now - 40 * m, note: '실제로는 30분마다 보낸다' } },
        ],
        stop: '일주일 동안 기록 표가 빈 칸 없이 저절로 채워지면 이 레인은 끝난다',
        agreed: null,
        ms: {
          M1: { criteria: [crit('M1.c1', '센서 값이 표에 들어온다', '표의 오늘 줄', 'pass', { by: 'lead', at: now - 130 * m, self: true }), crit('M1.c2', '센서 표가 읽기 쉽다', '표를 열어 본다', 'open', { who: 'user', ready: { at: now - 8 * m, by: 'lead', note: null } })] }, // A1-T1: B의 M1.c2와 같은 ID
          M2: { criteria: [
            crit('M2.c1', '하루 동안 빈 칸 없이 채워진다', '어제 줄에 빈 칸 0', 'pass', { by: 'lead', at: now - 20 * m }),
            crit('M2.c2', '빠진 값이 생기면 알림이 간다', '센서 하나를 끄고 알림이 오는지', 'fail', { by: 'w2', at: now - 15 * m, note: '알림이 두 번 갔다' }),
            crit('M2.c3', '온실에서 보는 화면이 읽기 쉽다', '휴대폰으로 열어 본다', 'open', { who: 'user', ready: { at: now - 4 * m, by: 'lead', note: READY_NOTE[lang] }, evidence: [{ kind: 'file', ref: 'shots/view.txt', note: null }] }),
            crit('M2.c4', '빠짐 표시가 눈에 띈다', '빠진 칸을 하나 만들어 본다', 'open', { who: 'user' }),
            crit('M2.c5', '일주일치 기록이 쌓인다', '7일 뒤 표', 'open')] },
        },
      },
      work: {
        'M2.1': { state: 'checking', unitId: 'u508a', to: 'w1', at: now - 6 * m, check: { round: 1, rounds: 2 }, units: [{ unitId: 'u508a', to: 'w1', state: 'checking', at: now - 6 * m }] },
        'M2.2': { state: 'held', unitId: 'u508b', to: 'w2', at: now - 9 * m, check: { round: 2, rounds: 2 }, units: [{ unitId: 'u508b', to: 'w2', state: 'held', at: now - 9 * m }] },
        'M2.3': { state: 'fixing', unitId: 'u508c', to: 'w1', at: now - 3 * m, check: { round: 2, rounds: 2 }, units: [{ unitId: 'u508c', to: 'w1', state: 'fixing', at: now - 3 * m }] },
        'M2.4': { state: 'merged', unitId: 'u508d', to: 'w2', at: now - 90 * m, units: [{ unitId: 'u508d', to: 'w2', state: 'merged', at: now - 90 * m }] },
      },
    },
    [B.planId]: {
      doc: { bounds: [{ id: 'b1', kind: 'must', text: '카드 번호는 알림에 넣지 않는다', why: '개인정보', vetoed: null }], stop: null, agreed: { at: now - 180 * m, by: 'user', rev: 3 },
        ms: { M1: { criteria: [crit('M1.c1', '알림 글이 정해졌다', '글 초안', 'pass', { by: 'lead', at: now - 50 * m }), crit('M1.c2', '알림 글이 읽기 쉽다', '알림을 받아 본다', 'open', { who: 'user', ready: { at: now - 7 * m, by: 'lead', note: null } })] } } },
    },
  };
}
// 페이지에 흉내를 건다(레인 칸·연산, 합의 답, 검증 봇 API·설정)
async function installFakes(page, fakes, { checker = true } = {}) {
  await page.evaluate(([fk, withChecker]) => {
    const api = window.__mt.api;
    const prev = window.__p508 || {};
    window.__p508 = { fakes: fk, calls: [], answers: [], sets: [], cfgSets: [], nav: [], checker: withChecker ? (prev.checker || { bots: [] }) : null, configs: prev.configs || null, settings: prev.settings || null };
    if (!api.__p508orig) api.__p508orig = api.call.bind(api);
    const crits = (f, code) => (f.doc.ms[code] && f.doc.ms[code].criteria) || [];
    const readyRows = (f, doc) => { const m = doc && doc.milestones.find((x) => x.code === doc.focus); if (!m) return []; return crits(f, m.code).filter((c) => c.who === 'user' && c.state === 'open' && c.ready).map((c) => ({ id: c.id, text: c.text, check: c.check, ms: m.code, msTitle: m.title, ready: c.ready, note: c.ready.note || null, evidence: c.evidence || [], snoozeUntil: c.snoozeUntil || null, snoozed: !!(c.snoozeUntil && c.snoozeUntil > Date.now()) })); };
    const add = (v) => {
      const f = v && v.planId != null ? window.__p508.fakes[v.planId] : null;
      if (!f) return v;
      if (v.doc) { v.doc = { ...v.doc, bounds: f.doc.bounds, stop: f.doc.stop, agreed: f.doc.agreed, milestones: v.doc.milestones.map((m) => ({ ...m, ...(f.doc.ms[m.code] ? { criteria: f.doc.ms[m.code].criteria } : {}) })) }; v.userCriteria = readyRows(f, v.doc); }
      if (f.work) v.work = f.work;
      return v;
    };
    const fail = (code) => Object.assign(new Error(code), { code });
    const CKEYS = { checkerLauncher: '', checkerKind: 'claude', checkerModel: 'claude-opus-5-5', checkerEffort: 'high', checkerPermission: '' };
    const ROW = { id: 'checker', dict: 'checker', ready: true, fields: [{ field: 'launcher', key: 'checkerLauncher', default: '' }, { field: 'kind', key: 'checkerKind', default: 'claude' }, { field: 'model', key: 'checkerModel', default: 'claude-opus-5-5' }, { field: 'effort', key: 'checkerEffort', default: 'high', options: ['', 'low', 'medium', 'high', 'xhigh', 'max'] }, { field: 'permission', key: 'checkerPermission', default: '', options: ['', 'inherit', 'default', 'acceptEdits', 'plan', 'auto', 'dontAsk', 'bypassPermissions'] }] };
    api.call = async (m, p) => {
      const P = window.__p508;
      if ((m === 'decision.answer' || m === 'decision.ignore') && p && p.id >= 95000) { P.answers.push({ m, p }); return { ok: true }; }
      if (P.checker) {
        if (m === 'checker.status') return JSON.parse(JSON.stringify(P.checker));
        if (m === 'checker.configs') return JSON.parse(JSON.stringify(P.configs || []));
        if (m === 'checker.config.set') { P.cfgSets.push(JSON.parse(JSON.stringify(p))); const c = (P.configs || []).find((x) => x.workspace === p.workspace); if (c) Object.assign(c.config, p.patch); return { ok: true }; }
        if (m === 'settings.get') { const r = await api.__p508orig(m, p); P.settings = { ...r.settings, ...CKEYS, ...(P.settings ? Object.fromEntries(Object.keys(CKEYS).map((k) => [k, P.settings[k]])) : {}) }; return { ...r, settings: P.settings, agents: [...(r.agents || []), ROW] }; }
        if (m === 'settings.set' && p && /^checker/.test(p.key)) { P.sets.push(JSON.parse(JSON.stringify(p))); P.settings = { ...(P.settings || {}), [p.key]: p.value }; setTimeout(() => api.emit('settings.updated', { settings: { ...window.__mt.getState().settings, [p.key]: p.value } }), 0); return { ok: true }; }
      } else if (/^checker\./.test(m)) throw fail('unknown_method'); // 옛 판
      if (m === 'plan.op' && p && P.fakes[p.planId]) {
        const f = P.fakes[p.planId];
        const ops = p.ops || [];
        const all = () => Object.values(f.doc.ms).flatMap((x) => x.criteria || []);
        const mine = ops.filter((o) => o.op === 'critCheck');
        if (mine.length) {
          P.calls.push(JSON.parse(JSON.stringify(p)));
          await new Promise((r) => setTimeout(r, 300));
          for (const o of mine) { const c = all().find((x) => x.id === o.id); if (!c || c.who !== 'user') throw fail('bad_request'); if (!c.ready) throw fail('not_ready'); c.state = o.ok ? 'pass' : 'fail'; c.by = 'user'; c.at = Date.now(); c.note = o.note || null; c.ready = null; }
          return { ok: true, plan: add(await api.__p508orig('plan.get', { planId: p.planId, log: 0 })) };
        }
      }
      const r = await api.__p508orig(m, p);
      if (m === 'plan.get') add(r);
      else if (m === 'plan.list' && r && r.plans) r.plans.forEach((row) => { const f = P.fakes[row.planId]; if (!f) return; if (f.work) row.work = f.work; const code = row.summary && row.summary.focus && row.summary.focus.code; row.userCriteria = code ? readyRows(f, { focus: code, milestones: [{ code, title: row.summary.focus.title || '' }] }) : []; });
      else if (r && r.plan) add(r.plan);
      return r;
    };
    const st = window.__mt.getState();
    if (!st.__p508nav) { const nav = st.navigateTo; st.navigateTo = (id, o) => { window.__p508.nav.push(id); return nav && nav(id, o); }; st.__p508nav = true; }
  }, [fakes, checker]);
  await page.evaluate(async () => { const api = window.__mt.api; const r = await api.call('plan.list', { all: true }); for (const l of r.plans) { const v = await api.call('plan.get', { planId: l.planId, log: 0 }); api.emit('plan.changed', v); } });
  await sleep(500);
}
const agreeCard = (A, w2) => ({ id: 95101, sessionId: w2.sessionId, name: 'w2', kind: 'decide', question: '레인 #' + A.no + ' 수집: 계약에 합의할까요?', options: ['합의', '고칠 것이 있다'], why: '합의 전에도 레인은 진행합니다', createdAt: Date.now() - 6 * 60000, state: 'open', auto: false, workspaceKey: A.wsKey, cmds: [], lane: { planId: A.planId, kind: 'agree', rev: A.rev } });
const emitCards = (page, cards) => page.evaluate((cs) => window.__mt.api.emit('decision.changed', { cards: cs, held: {}, riding: {} }), cards);
const rectOf = (page, sel) => page.evaluate((s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, cx: r.x + r.width / 2, cy: r.y + r.height / 2 }; }, sel);
const overlap = (a, b) => !!a && !!b && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const p8 = (page) => page.evaluate(() => ({ calls: window.__p508.calls.map((c) => c.ops), via: window.__p508.calls.map((c) => c.via || null), answers: window.__p508.answers.slice(), sets: window.__p508.sets.slice(), cfgSets: window.__p508.cfgSets.slice() }));
// 첫 단추를 두 번 누름(같은 자리) → 한 번 더 묻는 줄이 나타나도 확인이 불리지 않는다. 확인 단추는 첫 단추와 겹치지 않는다
async function dblFirst(page, firstSel, confirmSel, what) {
  const r0 = await rectOf(page, firstSel);
  const before = await p8(page);
  await page.mouse.dblclick(r0.cx, r0.cy); await sleep(700);
  const r1 = await rectOf(page, confirmSel);
  const after = await p8(page);
  check(what + ': 첫 단추를 두 번 눌러도(같은 자리) 부르지 않고 한 번 더 묻는 줄만 나타난다, 확인 단추는 첫 단추와 겹치지 않는다', r0 && r1 && !overlap(r0, r1) && after.calls.length === before.calls.length && after.answers.length === before.answers.length, { r0, r1, calls: after.calls.length - before.calls.length, answers: after.answers.length - before.answers.length });
  return r1;
}
// 확인 단추를 나타난 바로 뒤(가드 안)에 누르면 부르지 않는다
async function quickConfirm(page, firstSel, confirmSel, cancelSel, what) {
  await page.click(cancelSel); await sleep(200);
  const before = await p8(page);
  await page.click(firstSel);
  await page.click(confirmSel, { delay: 0 });
  await sleep(500);
  const after = await p8(page);
  check(what + ': 나타난 바로 뒤의 확인 누름은 받지 않는다(가드)', after.calls.length === before.calls.length && after.answers.length === before.answers.length, { calls: after.calls.length - before.calls.length });
  await sleep(300);
}

async function openWin() {
  const { app, page } = await launch({ log, env: { ...ENV }, args: ['--remote-debugging-port=' + DEBUG, ...AWAKE] });
  await app.evaluate(({ BrowserWindow, screen }) => { const w = BrowserWindow.getAllWindows()[0]; const ds = screen.getAllDisplays(); const left = Math.min(...ds.map((d) => d.bounds.x)); const b = w.getBounds(); w.setPosition(left - b.width - 200, 40); }).catch(() => {});
  await sleep(2500);
  await page.setViewportSize({ width: 1600, height: 1000 }).catch(() => {});
  if (await page.evaluate(() => !!document.querySelector('[data-role=sidebar]'))) { await page.click('[data-role=top-left] [data-action=sidebar]').catch(() => {}); await sleep(600); }
  return { app, page };
}
const panelBox = (page) => page.evaluate(() => { const p = document.querySelector('[data-role=plan-panel]'); if (!p) return null; const r = p.getBoundingClientRect(); return { x: Math.max(0, r.x - 6), y: Math.max(0, r.y - 6), width: r.width + 12, height: Math.min(r.height + 12, window.innerHeight - r.y) }; });
const headBox = (page, k) => page.evaluate((kk) => { const e = document.querySelector('.mt-region[data-ws="' + kk + '"] .mt-region-head'); const r = e.getBoundingClientRect(); return { x: Math.max(0, r.x - 10), y: Math.max(0, r.y - 10), width: Math.min(1100, window.innerWidth - r.x), height: r.height + 20 }; }, k);
async function openPanel(page, ka, planId) {
  await page.evaluate(() => { const b = document.querySelector('[data-action=plan-close]'); if (b) b.click(); });
  await page.evaluate((k) => window.__mt.getState().fitWorkspace(k), ka); await sleep(900);
  if (await page.$('[data-role=plan-chip][data-plan="' + planId + '"]')) await page.click('[data-role=plan-chip][data-plan="' + planId + '"]');
  else { await page.click('.mt-region[data-ws="' + ka + '"] [data-role=plan-chip-fold]'); await sleep(400); await page.click('[data-action=plan-lane-open][data-plan="' + planId + '"]'); }
  await sleep(1000);
}
const into = (page, sel) => page.evaluate((s) => { const e = document.querySelector(s); if (e) e.scrollIntoView({ block: 'center' }); return !!e; }, sel);
const modalClip = (pg) => pg.$eval('[data-role="settings"]', (e) => { const b = e.getBoundingClientRect(); return { x: Math.max(0, b.x - 4), y: Math.max(0, b.y - 4), width: Math.min(innerWidth, b.width + 8), height: Math.min(innerHeight, b.height + 8) }; });
async function openSettings(pg, tab) {
  if (!(await pg.$('[data-role="settings"]'))) await pg.click('[data-role="top-right"] [data-action="settings-open"]');
  await pg.waitForSelector('[data-role="settings-tabs"]', { timeout: 8000 });
  if (tab) await pg.click('[data-role="settings-tabs"] [data-tab="' + tab + '"]');
  await sleep(700);
}
const closeSettings = async (pg) => { if (await pg.$('[data-role="settings"]')) { await pg.click('[data-action="settings-close"]').catch(() => {}); await sleep(300); } };

async function shots() {
  const { app, page } = await openWin();
  try {
    const L = lanes(); const by = (n) => L.find((l) => l.name === n);
    const ka = wsKey(FOLDERS[0]), kb = wsKey(FOLDERS[1]), kc = wsKey(FOLDERS[2]);
    const w1 = sess('w1'), w2 = sess('w2');
    const A = by('수집');
    for (const lang of ['ko', 'en']) {
      call('settings.set', { key: 'language', value: lang }); await sleep(900);
      await installFakes(page, fakesFor(L, lang));
      await emitCards(page, []);
      await openPanel(page, ka, A.planId);
      // C1 사람 몫 열린 기준: ready 있는 M2.c3는 단추·요청 글·근거, ready 없는 M2.c4는 요청 전
      const cr = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-role=plan-panel] [data-role=plan-crit]')].map((e) => [e.dataset.crit, { ask: e.dataset.ask || null, acts: [...e.querySelectorAll('button[data-action]')].map((b) => b.dataset.action), ready: (e.querySelector('[data-role=plan-crit-ready]') || {}).textContent || null, readyBy: (e.querySelector('[data-role=plan-crit-ready-by]') || {}).textContent || null, before: (e.querySelector('[data-role=plan-crit-before]') || {}).textContent || null, beforeTitle: (e.querySelector('[data-role=plan-crit-before]') || {}).title || null, ev: [...e.querySelectorAll('[data-role=plan-evidence]')].map((x) => x.dataset.act), border: getComputedStyle(e).borderTopColor, mark: getComputedStyle(e.querySelector('[data-role=plan-crit-state]')).color, beforeColor: e.querySelector('[data-role=plan-crit-before]') ? getComputedStyle(e.querySelector('[data-role=plan-crit-before]')).color : null }])));
      const c3 = cr['M2.c3'], c4 = cr['M2.c4'];
      check('[' + lang + '] C1 확인 요청 온 사람 기준(M2.c3): 됐다/안 됐다, 요청 글, 요청한 이·때, 근거 칩, 사람 차례 테두리', c3 && c3.ask === 'ready' && c3.acts.join() === 'crit-ok,crit-fail' && c3.ready && c3.ready.includes(READY_NOTE[lang]) && /@lead/.test(c3.readyBy) && c3.ev.join() === 'path' && /255, 224, 61/.test(c3.border), c3);
      check('[' + lang + '] C1 요청 전 사람 기준(M2.c4): "요청 전" 흐린 글, 단추 없음, 사람 차례 색(테두리·표) 없음', c4 && c4.ask === 'before' && !c4.acts.some((a) => /^crit-/.test(a)) && /요청 전|Not asked yet/.test(c4.before) && /준비되면 확인을 요청|once there is something to look at/.test(c4.beforeTitle) && c4.border === 'rgba(0, 0, 0, 0)' && c4.mark !== 'rgb(255, 224, 61)' && c4.beforeColor !== 'rgb(255, 224, 61)', c4);
      await into(page, '[data-role=plan-panel] [data-role=plan-crits]'); await sleep(200);
      await shot(page, 'c1-crits-' + lang, { clip: await panelBox(page) });
      // C4 낱말
      const words = await page.evaluate(() => { const p = document.querySelector('[data-role=plan-panel]'); return { must: (p.querySelector('[data-role=plan-bounds][data-kind=must] .mt-plan-ct-label') || {}).textContent, stop: (p.querySelector('[data-role=plan-stop] .mt-plan-ct-label') || {}).textContent, text: p.textContent }; });
      check('[' + lang + '] C4 낱말: 지킬 것(명령 --kind must)·끝내는 때, "제약"·"멈춤 줄" 없음', (lang === 'ko' ? words.must === '지킬 것' && words.stop === '끝내는 때' : words.must === 'Must hold' && words.stop === 'Ends when') && !/제약|멈춤 줄|Constraint/.test(words.text), words.must + ' / ' + words.stop);
      // C3 합의: 카드 없으면 글만
      const noCard = await page.evaluate(() => { const c = document.querySelector('[data-role=plan-panel] [data-role=plan-contract]'); return { btn: !!c.querySelector('[data-action=plan-agree]'), wait: (c.querySelector('[data-role=plan-agree-wait]') || {}).textContent || null, state: c.querySelector('[data-role=plan-agreed]').dataset.state }; });
      check('[' + lang + '] C3 열린 합의 카드가 없으면 "합의 전" + 흐린 글만(단추 없음)', !noCard.btn && noCard.state === 'not' && /관리자가 물으면|When the manager asks/.test(noCard.wait), noCard);
      await into(page, '[data-role=plan-contract]'); await sleep(150);
      await shot(page, 'c3-agree-wait-' + lang, { clip: await panelBox(page) });
      await emitCards(page, [agreeCard(A, w2)]); await sleep(600);
      const withCard = await page.evaluate(() => { const c = document.querySelector('[data-role=plan-panel] [data-role=plan-contract]'); return { btn: (c.querySelector('[data-action=plan-agree]') || {}).dataset?.card || null, wait: !!c.querySelector('[data-role=plan-agree-wait]') }; });
      check('[' + lang + '] C3 열린 합의 카드가 있으면 "합의 전" 옆에 합의 단추(그 카드)', withCard.btn === '95101' && !withCard.wait, withCard);
      // 다른 레인의 합의 카드는 이 레인에 단추를 만들지 않는다
      await shot(page, 'c3-agree-btn-' + lang, { clip: await panelBox(page) });
      await dblFirst(page, '[data-role=plan-panel] [data-action=plan-agree]', '[data-action=plan-agree-confirm]', '[' + lang + '] C3 합의');
      const what = await page.evaluate(() => (document.querySelector('[data-role=plan-agree-what]') || {}).textContent || '');
      check('[' + lang + '] C3 한 번 더 묻는 줄이 무엇에 합의하는지 보인다(하지 않는 것 2·지킬 것 2·가정 2(거부 1)·끝내는 때·M2 기준 5)', lang === 'ko' ? /하지 않는 것 2 · 지킬 것 2 · 가정 2 \(거부 1\) · 끝내는 때 · M2 기준 5/.test(what) : /out of scope 2 · must hold 2 · assumed 2 \(rejected 1\) · ends when · M2 criteria 5/.test(what), what);
      await shot(page, 'c3-agree-confirm-' + lang, { clip: await panelBox(page) });
      if (lang === 'ko') {
        // C9: 묻는 중에 다시 붙어도 그대로
        await page.evaluate(() => window.__mt.api.emit('$open', {})); await sleep(1500);
        const kept = await page.evaluate(() => !!document.querySelector('[data-action=plan-agree-confirm]'));
        check('C9 합의를 묻는 줄이 다시 붙어도($open) 그대로', kept, kept);
        await quickConfirm(page, '[data-role=plan-panel] [data-action=plan-agree]', '[data-action=plan-agree-confirm]', '[data-action=plan-agree-confirm-cancel], [data-action=plan-agree-cancel]', 'C3 합의');
      } else await sleep(450);
      await page.click('[data-action=plan-agree-confirm]'); await sleep(800);
      const ans = await p8(page);
      const afterAns = await page.evaluate(() => { const c = document.querySelector('[data-role=plan-panel] [data-role=plan-contract]'); return { btn: !!c.querySelector('[data-action=plan-agree]'), confirm: !!document.querySelector('[data-action=plan-agree-confirm]'), card: [...window.__mt.getState().decisions].some((d) => d.id === 95101) }; });
      check('[' + lang + '] C3 확인 → 그 합의 카드에 "합의"로 답(decision.answer { id: 95101, answer: 합의 }, 할 일 카드의 보기 단추와 같은 길), 카드가 닫혀 단추도 사라진다', ans.answers.length === 1 && ans.answers[0].m === 'decision.answer' && ans.answers[0].p.id === 95101 && ans.answers[0].p.answer === '합의' && !afterAns.btn && !afterAns.confirm && !afterAns.card, { ans: ans.answers, afterAns });
      // A1-T3: 합의를 묻는 중에 카드가 닫히고 관리자가 다시 물으면(다른 카드) 묻는 줄은 열려 있지 않다
      await emitCards(page, [{ ...agreeCard(A, w2), id: 95103 }]); await sleep(500);
      await page.click('[data-role=plan-panel] [data-action=plan-agree]'); await sleep(500);
      const t3a = await page.evaluate(() => !!document.querySelector('[data-action=plan-agree-confirm]'));
      await emitCards(page, []); await sleep(400);
      await emitCards(page, [{ ...agreeCard(A, w2), id: 95104 }]); await sleep(600);
      const t3 = await page.evaluate(() => ({ confirm: !!document.querySelector('[data-action=plan-agree-confirm]'), btn: (document.querySelector('[data-role=plan-panel] [data-action=plan-agree]') || {}).dataset?.card || null }));
      const t3n = (await p8(page)).answers.length;
      check('[' + lang + '] A1-T3 합의를 묻는 중 카드가 닫히고 다시 물은 카드(95104)가 오면 묻는 줄은 닫혀 있고 합의 단추부터 다시', t3a && !t3.confirm && t3.btn === '95104' && t3n === 1, { t3a, t3, answers: t3n });
      await emitCards(page, []); await sleep(300);
      // A1-T1: A의 M1.c2에서 됐다를 누른 채 B 탭으로 가면 B의 같은 ID(M1.c2)에 묻는 줄이 없다
      await page.click('[data-role=plan-panel] [data-action=plan-step][data-ms="M1"]').catch(() => {}); await sleep(500);
      await into(page, '[data-role=plan-panel] [data-crit="M1.c2"]');
      await page.click('[data-role=plan-panel] [data-crit="M1.c2"] [data-action=crit-ok]'); await sleep(300);
      const t1a = await page.evaluate(() => !!document.querySelector('[data-role=plan-panel] [data-crit="M1.c2"] [data-action=crit-ok-confirm]'));
      await page.click('[data-role=plan-panel] [data-action=plan-tab][data-plan="' + by('결제').planId + '"]'); await sleep(900);
      const t1 = await page.evaluate(() => { const p = document.querySelector('[data-role=plan-panel]'); const e = p.querySelector('[data-crit="M1.c2"]'); return { plan: p.dataset.plan, row: !!e, confirm: !!(e && e.querySelector('[data-action=crit-ok-confirm]')), ok: !!(e && e.querySelector('[data-action=crit-ok]')) }; });
      const t1n = (await p8(page)).calls.length;
      check('[' + lang + '] A1-T1 A에서 됐다를 누른 채 B 탭으로 가면 B의 같은 기준 ID(M1.c2)는 묻는 줄 없이 됐다 단추부터, 부름 없음', t1a && t1.plan === String(by('결제').planId) && t1.row && !t1.confirm && t1.ok && t1n === 0, { t1a, t1, calls: t1n });
      await page.click('[data-role=plan-panel] [data-action=plan-tab][data-plan="' + A.planId + '"]'); await sleep(900);
      await page.click('[data-role=plan-panel] [data-action=plan-step][data-ms="M2"]').catch(() => {}); await sleep(500);
      // C2 됐다: 한 번 더 묻기
      await into(page, '[data-role=plan-panel] [data-crit="M2.c3"]');
      await dblFirst(page, '[data-role=plan-panel] [data-crit="M2.c3"] [data-action=crit-ok]', '[data-role=plan-panel] [data-crit="M2.c3"] [data-action=crit-ok-confirm]', '[' + lang + '] C2 기준 줄 됐다');
      const q = await page.evaluate(() => { const e = document.querySelector('[data-role=plan-panel] [data-crit="M2.c3"] [data-role=crit-ok-confirm]'); return e ? e.textContent : null; });
      check('[' + lang + '] C2 기준 줄의 한 번 더 묻는 줄: 기준 글 한 줄 + 됐다로 확인', q && /온실에서 보는 화면이 읽기 쉽다/.test(q) && /됐다로 확인|Confirm it works/.test(q), q);
      await shot(page, 'c2-ok-confirm-' + lang, { clip: await panelBox(page) });
      if (lang === 'ko') {
        await page.evaluate(() => window.__mt.api.emit('$open', {})); await sleep(1500);
        const kept = await page.evaluate(() => !!document.querySelector('[data-role=plan-panel] [data-crit="M2.c3"] [data-action=crit-ok-confirm]'));
        check('C9 됐다를 묻는 줄이 다시 붙어도($open) 그대로', kept, kept);
        await quickConfirm(page, '[data-role=plan-panel] [data-crit="M2.c3"] [data-action=crit-ok]', '[data-role=plan-panel] [data-crit="M2.c3"] [data-action=crit-ok-confirm]', '[data-role=plan-panel] [data-crit="M2.c3"] [data-action=crit-ok-confirm-cancel]', 'C2 기준 줄 됐다');
      } else await sleep(450);
      const n0 = (await p8(page)).calls.length;
      await page.click('[data-role=plan-panel] [data-crit="M2.c3"] [data-action=crit-ok-confirm]'); await sleep(900);
      const k = await p8(page);
      check('[' + lang + '] C2 됐다로 확인 → plan.op critCheck { id: M2.c3, ok: true } 한 번', k.calls.length === n0 + 1 && JSON.stringify(k.calls[k.calls.length - 1]) === JSON.stringify([{ op: 'critCheck', id: 'M2.c3', ok: true }]), k.calls);
      // C5 항목 칩
      const chips = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-role=plan-panel] [data-role=plan-work]')].map((e) => [e.closest('[data-role=plan-item]').dataset.item, { state: e.dataset.state, tone: e.dataset.tone, round: e.dataset.round || null, text: e.textContent, color: getComputedStyle(e).color, border: getComputedStyle(e).borderTopStyle + ' ' + getComputedStyle(e).borderTopColor, title: e.title }])));
      const merging = await page.evaluate(() => { const b = document.createElement('button'); b.className = 'mt-plan-work t-run'; document.querySelector('[data-role=plan-panel]').appendChild(b); const c = getComputedStyle(b).color; b.remove(); return c; });
      check('[' + lang + '] C5 칩: 확인 중 1/2·고치는 중 2/2(병합 중과 같은 색), 결정 기다림(사람 차례 노랑 아님, 문제 색 점선 테두리), 횟수 title', chips['M2.1'] && chips['M2.1'].state === 'checking' && chips['M2.1'].round === '1/2' && /1\/2/.test(chips['M2.1'].text) && chips['M2.1'].color === merging
        && chips['M2.3'].state === 'fixing' && chips['M2.3'].round === '2/2' && chips['M2.3'].color === merging
        && chips['M2.2'].state === 'held' && chips['M2.2'].tone === 'held' && chips['M2.2'].color !== 'rgb(255, 224, 61)' && /dashed/.test(chips['M2.2'].border) && /2\/2|2 of up to 2|2번째/.test(chips['M2.2'].title) && /레인 관리자가 정할 차례|lane manager decides/.test(chips['M2.2'].title), chips);
      check('[' + lang + '] C5 칩 글: 확인 중·고치는 중·결정 기다림', lang === 'ko' ? /확인 중/.test(chips['M2.1'].text) && /고치는 중/.test(chips['M2.3'].text) && /결정 기다림/.test(chips['M2.2'].text) : /checking/.test(chips['M2.1'].text) && /fixing/.test(chips['M2.3'].text) && /awaiting decision/.test(chips['M2.2'].text), Object.values(chips).map((c) => c.text));
      await into(page, '[data-role=plan-panel] [data-role=plan-items]'); await sleep(150);
      await shot(page, 'c5-chips-' + lang, { clip: await panelBox(page) });
      // C1·C2 할 일: ready 온 기준만 카드, 수에 셈
      await installFakes(page, fakesFor(L, lang)); // 기준을 처음 상태로
      await page.evaluate(() => { const b = document.querySelector('[data-action=plan-close]'); if (b) b.click(); });
      await emitCards(page, []); await sleep(400);
      const pill0 = await page.evaluate(() => document.querySelector('[data-role=decisions]').dataset.total);
      await page.click('[data-role=decisions]'); await sleep(800);
      const td = await page.evaluate((pid) => [...document.querySelectorAll('[data-role=plan-card][data-source=crit][data-plan="' + pid + '"]')].map((e) => ({ id: e.dataset.crit, ready: (e.querySelector('[data-role=plan-card-ready]') || {}).textContent || null, ev: [...e.querySelectorAll('[data-role=plan-evidence]')].map((x) => x.dataset.act), acts: [...e.querySelectorAll('button[data-action]')].map((b) => b.dataset.action) })), A.planId);
      check('[' + lang + '] C1 할 일: 확인 요청 온 기준(M2.c3)만 카드, 요청 글·근거 칩, 요청 전 M2.c4는 카드 없음', td.length === 1 && td[0].id === 'M2.c3' && td[0].ready && td[0].ready.includes(READY_NOTE[lang]) && td[0].ev.join() === 'path' && td[0].acts.includes('crit-card-ok'), td);
      // 수: M2.c4에 ready를 주면 하나 는다
      await page.evaluate(async (pid) => { const c = window.__p508.fakes[pid].doc.ms.M2.criteria.find((x) => x.id === 'M2.c4'); c.ready = { at: Date.now(), by: 'lead', note: null }; const v = await window.__mt.api.call('plan.get', { planId: pid, log: 0 }); window.__mt.api.emit('plan.changed', v); }, A.planId); await sleep(600);
      const pill1 = await page.evaluate(() => document.querySelector('[data-role=decisions]').dataset.total);
      await page.evaluate(async (pid) => { const c = window.__p508.fakes[pid].doc.ms.M2.criteria.find((x) => x.id === 'M2.c4'); c.ready = null; const v = await window.__mt.api.call('plan.get', { planId: pid, log: 0 }); window.__mt.api.emit('plan.changed', v); }, A.planId); await sleep(600);
      const pill2 = await page.evaluate(() => document.querySelector('[data-role=decisions]').dataset.total);
      check('[' + lang + '] C1 수: 요청 전 기준은 알약에 세지 않고, 요청이 오면 하나 는다', Number(pill1) === Number(pill0) + 1 && pill2 === pill0, { pill0, pill1, pill2 });
      await shot(page, 'c1-todo-' + lang);
      await dblFirst(page, '[data-role=plan-card][data-crit="M2.c3"] [data-action=crit-card-ok]', '[data-role=plan-card][data-crit="M2.c3"] [data-action=crit-card-ok-confirm]', '[' + lang + '] C2 할 일 카드 됐다');
      await shot(page, 'c2-card-confirm-' + lang);
      if (lang === 'ko') await quickConfirm(page, '[data-role=plan-card][data-crit="M2.c3"] [data-action=crit-card-ok]', '[data-role=plan-card][data-crit="M2.c3"] [data-action=crit-card-ok-confirm]', '[data-role=plan-card][data-crit="M2.c3"] [data-action=crit-card-ok-confirm-cancel]', 'C2 할 일 카드 됐다');
      else await sleep(450);
      const n1 = (await p8(page)).calls.length;
      await page.click('[data-role=plan-card][data-crit="M2.c3"] [data-action=crit-card-ok-confirm]'); await sleep(900);
      const k2 = await p8(page);
      check('[' + lang + '] C2 카드 됐다로 확인 → critCheck { id: M2.c3, ok: true } 한 번(via foryou), 카드가 사라진다', k2.calls.length === n1 + 1 && JSON.stringify(k2.calls[k2.calls.length - 1]) === JSON.stringify([{ op: 'critCheck', id: 'M2.c3', ok: true }]) && k2.via[k2.via.length - 1] === 'foryou' && !(await page.$('[data-role=plan-card][data-crit="M2.c3"]')), k2.calls);
      await page.keyboard.press('Escape'); await sleep(300);
      // C8 봇 세션 꼬리표(노드·사이드바·세션 맵)
      await page.evaluate((sid) => { window.__p508.checker = { bots: [{ workspace: 'x', name: 'checker-mtask-p508-a', sessionId: sid, jobs: [{ unitId: 'u508a', child: 'w1', round: 1, state: 'checking' }, { unitId: 'u508e', child: 'w2', round: 1, state: 'queued' }], closed: 2, problem: null }] }; window.__mt.api.emit('checker.updated', {}); }, w2.sessionId); await sleep(1200);
      await page.evaluate((k) => window.__mt.getState().fitWorkspace(k), ka); await sleep(900);
      const tagNode = await page.evaluate((sid) => { const n = document.querySelector('.react-flow__node[data-id="' + sid + '"]') || [...document.querySelectorAll('[data-role=session-node]')].find((e) => e.dataset.session === sid); const all = [...document.querySelectorAll('[data-role=checker-tag]')]; return { n: all.length, text: all.map((e) => e.textContent), title: all[0] ? all[0].title : null, inNode: !!(n && n.querySelector('[data-role=checker-tag]')) }; }, w2.sessionId);
      check('[' + lang + '] C8 검증 봇 세션(w2) 노드 머리 꼬리표 "' + (lang === 'ko' ? '검증' : 'check') + '"(하나), title에 확인 중·줄 선 수', tagNode.n === 1 && tagNode.text[0] === (lang === 'ko' ? '검증' : 'check') && /1/.test(tagNode.title) && tagNode.inNode, tagNode);
      await shot(page, 'c8-node-tag-' + lang, { clip: await headBox(page, ka).then((b) => ({ ...b, height: 420 })) });
      await page.click('[data-role=top-left] [data-action=sidebar]').catch(() => {}); await sleep(700);
      const sb = await page.evaluate(() => [...document.querySelectorAll('[data-role=sidebar] [data-role=checker-tag]')].map((e) => e.closest('[data-session], [data-id]') ? (e.closest('[data-session], [data-id]').dataset.session || e.closest('[data-session], [data-id]').dataset.id) : '?'));
      check('[' + lang + '] C8 사이드바 줄에도 꼬리표(w2만)', sb.length === 1, sb);
      await shot(page, 'c8-sidebar-' + lang);
      await page.click('[data-role=top-left] [data-action=sidebar]').catch(() => {}); await sleep(500);
      await page.click('[data-action="mission-rail"]').catch(() => {});
      await page.waitForSelector('[data-role="mission"] .mt-ta-card', { timeout: 20000 }).catch(() => {}); await sleep(1500);
      const mp = await page.evaluate(() => [...document.querySelectorAll('[data-role="mission"] [data-role=ta-checker-tag]')].map((e) => e.closest('[data-role=mm-node]').dataset.name));
      check('[' + lang + '] C8 세션 맵 카드 꼬리표(w2만), 워커 → 봇 선 없음', mp.join() === 'w2' && !(await page.$('[data-role="mission"] [data-rel=check]')), mp);
      await shot(page, 'c8-map-' + lang);
      for (let i = 0; i < 3 && (await page.$('[data-role="mission"]')); i++) { await page.keyboard.press('Escape'); await sleep(400); }
      // C6 설정 › 봇
      await page.evaluate((cfg) => { window.__p508.configs = cfg; }, [{ workspace: ka, name: 'mtask-p508-a', root: FOLDERS[0], config: { on: false, rounds: 2, guide: null }, source: 'default', problems: [] }, { workspace: kb, name: 'mtask-p508-b', root: FOLDERS[1], config: { on: false, rounds: 2, guide: null }, source: 'default', problems: [] }]);
      await page.evaluate(async () => { const r = await window.__mt.api.call('settings.get'); window.__mt.api.emit('settings.updated', { settings: r.settings }); }); await sleep(500);
      await openSettings(page, 'bots');
      const card = await page.evaluate(() => { const c = document.querySelector('[data-bot=checker]'); if (!c) return null; return { name: c.querySelector('.mt-bot-name').textContent, mode: !!c.querySelector('.mt-bot-mode'), launcher: !!c.querySelector('[data-field=bot-launcher-checker]'), status: (c.querySelector('[data-role=bot-status]') || {}).textContent || null, folds: [...c.querySelectorAll('.mt-bot-fold')].map((b) => b.dataset.action) }; });
      check('[' + lang + '] C6 검증 봇 카드: 이름, 런처 한 줄, 상태 줄(켠 저장소 0·확인 중 1·줄 선 1·세션), 켬/물어봄/끔 없음, ▸ 고급·▸ 저장소별', card && /검증 봇|Checker bot/.test(card.name) && !card.mode && card.launcher && /0/.test(card.status) && /w|checker-mtask-p508-a/.test(card.status) && card.folds.join() === 'bot-advanced,bot-repos', card);
      await page.click('[data-bot=checker] [data-action=bot-advanced]'); await sleep(300);
      await page.click('[data-bot=checker] [data-action=bot-repos]'); await sleep(400);
      const adv = await page.evaluate(() => { const c = document.querySelector('[data-bot=checker]'); return { fields: [...c.querySelectorAll('[data-role=bot-advanced] [data-field]')].map((e) => e.dataset.field), itemOnly: (c.querySelector('[data-role=check-item-only]') || {}).textContent || null, rows: [...c.querySelectorAll('[data-role=check-repos] tbody tr')].map((r) => ({ ws: r.dataset.ws, on: r.dataset.on, rounds: r.querySelector('[data-field=check-rounds]').value })) }; });
      check('[' + lang + '] C6 ▸ 고급에 모델·노력·승인 방식(checker* 키), ▸ 저장소별 위에 "--item만" 한 줄, 저장소마다 끔·2번이 기본', adv.fields.includes('setting-checkerModel') && adv.fields.includes('setting-checkerEffort') && adv.fields.includes('setting-checkerPermission') && /--item/.test(adv.itemOnly) && adv.rows.length === 2 && adv.rows.every((r) => r.on === '0' && r.rounds === '2'), adv);
      await page.evaluate(() => document.querySelector('[data-bot=checker]').scrollIntoView({ block: 'start' })); await sleep(200);
      await page.screenshot({ path: path.join(OUT, 'c6-bots-' + lang + '.png'), clip: await modalClip(page) }); log('그림 c6-bots-' + lang + '.png');
      const s0 = await p8(page);
      await page.click('[data-role=check-repos] tr[data-ws="' + ka + '"] [data-field=check-on]'); await sleep(600);
      await page.selectOption('[data-role=check-repos] tr[data-ws="' + ka + '"] [data-field=check-rounds]', '3'); await sleep(600);
      await page.fill('[data-role=check-repos] tr[data-ws="' + ka + '"] [data-field=check-guide]', 'docs\\log\\checker.md'); await page.press('[data-role=check-repos] tr[data-ws="' + ka + '"] [data-field=check-guide]', 'Enter'); await sleep(600);
      await page.fill('[data-role=check-repos] tr[data-ws="' + kb + '"] [data-field=check-guide]', '../x.md'); await page.press('[data-role=check-repos] tr[data-ws="' + kb + '"] [data-field=check-guide]', 'Enter'); await sleep(600);
      await page.selectOption('[data-bot=checker] [data-field=setting-checkerModel]', { index: 1 }).catch(() => {}); await sleep(600);
      await page.selectOption('[data-bot=checker] [data-field=setting-checkerEffort]', 'medium').catch(() => {}); await sleep(600);
      const s1 = await p8(page);
      const cs = s1.cfgSets.slice(s0.cfgSets.length), ss = s1.sets.slice(s0.sets.length);
      check('[' + lang + '] C6 저장소별 칸 → checker.config.set { workspace, patch } (켬 true, 횟수 3, 안내 파일 /로), 저장소 밖 경로는 부르지 않음', JSON.stringify(cs) === JSON.stringify([{ workspace: ka, patch: { on: true } }, { workspace: ka, patch: { rounds: 3 } }, { workspace: ka, patch: { guide: 'docs/log/checker.md' } }]), cs);
      check('[' + lang + '] C6 ▸ 고급 칸 → settings.set checkerModel·checkerEffort', ss.some((x) => x.key === 'checkerModel' && x.value) && ss.some((x) => x.key === 'checkerEffort' && x.value === 'medium'), ss);
      const onNow = await page.evaluate((k) => document.querySelector('[data-role=check-repos] tr[data-ws="' + k + '"]').dataset.on, ka);
      check('[' + lang + '] C6 켠 저장소는 표에 켬으로 다시 그려진다(checker.configs 다시 읽음)', onNow === '1', onNow);
      await page.screenshot({ path: path.join(OUT, 'c6-bots-repos-' + lang + '.png'), clip: await modalClip(page) }); log('그림 c6-bots-repos-' + lang + '.png');
      await closeSettings(page);
      // 옛 판: checker.status에 답하지 않으면 표 줄이 있어도 카드 없음
      await page.evaluate(() => { window.__p508.checker = null; window.__mt.api.emit('checker.updated', {}); }); await sleep(800);
      await openSettings(page, 'bots');
      const old = await page.evaluate(() => ({ card: !!document.querySelector('[data-bot=checker]'), others: [...document.querySelectorAll('[data-bot]')].map((e) => e.dataset.bot), tags: document.querySelectorAll('[data-role=checker-tag]').length }));
      check('[' + lang + '] C6 옛 판(checker.status 답 없음): 검증 봇 카드·꼬리표 없음, 다른 봇 카드는 그대로', !old.card && old.others.join() === 'merge,todoTidy' && old.tags === 0, old);
      await closeSettings(page);
      // 옛 판: ready 칸이 없는 기준은 요청 전으로(단추 없음)
      await page.evaluate(async (pid) => { for (const c of window.__p508.fakes[pid].doc.ms.M2.criteria) { delete c.ready; if (c.who === 'user') { c.state = 'open'; c.by = null; c.at = null; } } const v = await window.__mt.api.call('plan.get', { planId: pid, log: 0 }); window.__mt.api.emit('plan.changed', v); }, A.planId); await sleep(500);
      await openPanel(page, ka, A.planId);
      const oldAsk = await page.evaluate(() => [...document.querySelectorAll('[data-role=plan-panel] [data-role=plan-crit][data-who=user]')].map((e) => e.dataset.ask + ':' + [...e.querySelectorAll('button[data-action^=crit-]')].length));
      check('[' + lang + '] C1 옛 판(ready 칸 없음): 사람 몫 열린 기준은 모두 요청 전, 단추 없음', oldAsk.join() === 'before:0,before:0', oldAsk);
      await page.evaluate(() => { const b = document.querySelector('[data-action=plan-close]'); if (b) b.click(); });
    }
    call('settings.set', { key: 'language', value: 'ko' });
  } finally { await closeApp(app); }
}

// PC형 휴대폰 목표 시트(PhonePlan.jsx): 확인 요청 온 사람 기준만 됐다/안 됐다, 됐다는 한 번 더 묻는다
async function sheet() {
  const Lp = await import('./p59-lib.mjs');
  const pw = await import('playwright');
  const pwDir = path.join(process.env.LOCALAPPDATA || '', 'ms-playwright');
  const exe = (() => { try { return fs.readdirSync(pwDir).filter((x) => /^chromium-\d+$/.test(x)).sort().reverse().map((x) => path.join(pwDir, x, 'chrome-win64', 'chrome.exe')).find((f) => fs.existsSync(f)); } catch { return null; } })();
  const { startTsSim } = await import('file:///' + path.join(REPO, 'backend', 'tools', 'ts-sim-proxy.mjs').replace(/\\/g, '/'));
  const sim = startTsSim({ listen: SIM, target: Number(PORT), name: Lp.NAME, login: Lp.LOGIN, keepOrigin: true }); sim.cfg.ip = Lp.LAPTOP_A;
  await sim.ready;
  const browser = await pw.chromium.launch({ headless: true, ...(exe ? { executablePath: exe } : {}) });
  try {
    const L = lanes(); const A = L.find((l) => l.name === '수집');
    call('settings.set', { key: 'language', value: 'ko' });
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2, hasTouch: true, locale: 'ko-KR', reducedMotion: 'reduce' });
    const page = await ctx.newPage(); const errs = []; page.on('pageerror', (e) => errs.push(e.message));
    await page.goto('http://localhost:' + SIM + '/');
    await page.waitForSelector('[data-role=pair]', { timeout: 30000 });
    await page.fill('[data-field=pair-code]', call('device.code').code);
    await page.click('[data-action=pair-submit]');
    await page.waitForFunction(() => window.__mt && window.__mt.getState && window.__mt.api && window.__mt.api.conn.phase === 'open', null, { timeout: 60000 });
    await sleep(2000);
    await installFakes(page, fakesFor(L, 'ko'));
    await page.setViewportSize({ width: 390, height: 844 }); await sleep(1500);
    const ph = await page.evaluate(() => ({ phone: !!document.querySelector('[data-role=phone]') }));
    if (!ph.phone) { check('PC형 휴대폰 화면을 흉내 낼 수 있다', false, ph); await shot(page, 'c7-sheet-none'); return; }
    const chip = await waitFor(() => page.$('[data-role=pp-chip]'), 15000, 500);
    if (!chip) { check('휴대폰 폴더 머리 레인 칩', false, 'pp-chip 없음'); await shot(page, 'c7-sheet-none'); return; }
    await page.click('[data-role=pp-chip][data-ws="' + A.wsKey + '"]'); await sleep(800);
    if (await page.$('[data-action=pp-lane][data-plan="' + A.planId + '"]')) { await page.click('[data-action=pp-lane][data-plan="' + A.planId + '"]'); await sleep(800); }
    const g = await page.evaluate(() => { const s = document.querySelector('[data-role=pp-sheet]'); if (!s) return null; return Object.fromEntries([...s.querySelectorAll('[data-role=plan-crit]')].map((e) => [e.dataset.crit, { ask: e.dataset.ask || null, acts: [...e.querySelectorAll('button[data-action]')].map((b) => b.dataset.action), h: Math.round((e.querySelector('[data-action=crit-ok]') || { getBoundingClientRect: () => ({ height: 0 }) }).getBoundingClientRect().height) }])); });
    check('C7 휴대폰 목표 시트: 확인 요청 온 M2.c3만 됐다/안 됐다(36px), 요청 전 M2.c4는 단추 없음', g && g['M2.c3'].acts.join() === 'crit-ok,crit-fail' && g['M2.c3'].h >= 36 && g['M2.c4'].ask === 'before' && !g['M2.c4'].acts.some((a) => /^crit-/.test(a)), g);
    await page.evaluate(() => { const e = document.querySelector('[data-role=pp-sheet] [data-role=pp-crits]'); if (e) e.scrollIntoView({ block: 'start' }); }); await sleep(300);
    await shot(page, 'c7-sheet-crits-390');
    const r0 = await rectOf(page, '[data-role=pp-sheet] [data-crit="M2.c3"] [data-action=crit-ok]');
    await page.tap('[data-role=pp-sheet] [data-crit="M2.c3"] [data-action=crit-ok]'); await sleep(80);
    await page.touchscreen.tap(r0.cx, r0.cy); await sleep(700);
    const r1 = await rectOf(page, '[data-role=pp-sheet] [data-crit="M2.c3"] [data-action=crit-ok-confirm]');
    const k0 = await p8(page);
    check('C7 휴대폰: 됐다를 두 번 두드려도 부르지 않고 묻는 줄만, 확인 단추는 첫 단추와 겹치지 않는다', r1 && !overlap(r0, r1) && k0.calls.length === 0, { r0, r1, calls: k0.calls });
    await shot(page, 'c7-sheet-confirm-390');
    await page.tap('[data-role=pp-sheet] [data-crit="M2.c3"] [data-action=crit-ok-confirm]'); await sleep(900);
    const k1 = await p8(page);
    check('C7 휴대폰: 됐다로 확인 → critCheck { id: M2.c3, ok: true }', JSON.stringify(k1.calls[k1.calls.length - 1]) === JSON.stringify([{ op: 'critCheck', id: 'M2.c3', ok: true }]), k1.calls);
    // 할 일 목록(휴대폰): 확인 요청 온 기준만
    await page.evaluate(async (pid) => { const c = window.__p508.fakes[pid].doc.ms.M2.criteria.find((x) => x.id === 'M2.c3'); c.state = 'open'; c.ready = { at: Date.now(), by: 'lead', note: '휴대폰으로 열어 보면 됩니다' }; const v = await window.__mt.api.call('plan.get', { planId: pid, log: 0 }); window.__mt.api.emit('plan.changed', v); }, A.planId); await sleep(600);
    check('C7 휴대폰 시트 페이지 오류 없음', !errs.length, errs);
    await ctx.close();
  } finally { await browser.close(); sim.close && sim.close(); }
}

// 흉내 없이: 옛 빌드와 견줄 그림(새 칸 없는 레인·레인 없는 영역·할 일·옛 판 설정 › 봇)
async function plain() {
  const DIST = process.env.P508_DIST || 'after';
  const appDist = path.join(REPO, 'app', 'dist'), kept = appDist + '-p508after';
  if (DIST === 'before') {
    const old = process.env.P508_OLD_DIST; if (!old || !fs.existsSync(path.join(old, 'index.html'))) throw new Error('P508_OLD_DIST=<옛 빌드 app/dist>');
    fs.renameSync(appDist, kept); fs.cpSync(old, appDist, { recursive: true });
  }
  const { app, page } = await openWin().catch((e) => { if (DIST === 'before') { fs.rmSync(appDist, { recursive: true, force: true }); fs.renameSync(kept, appDist); } throw e; });
  try {
    const L = lanes(); const kb = wsKey(FOLDERS[1]), kc = wsKey(FOLDERS[2]);
    call('settings.set', { key: 'language', value: 'ko' }); await sleep(900);
    await page.evaluate((k) => window.__mt.getState().fitWorkspace(k), kb); await sleep(1000);
    await shot(page, 'c8-chips-' + DIST, { clip: await headBox(page, kb) });
    await page.evaluate((k) => window.__mt.getState().fitWorkspace(k), kc); await sleep(1000);
    await shot(page, 'c8-nolane-' + DIST, { clip: await headBox(page, kc) });
    await openPanel(page, kb, L.find((l) => l.name === '배송').planId);
    await page.evaluate(() => { const p = document.querySelector('[data-role=plan-panel]'); p.style.left = '40px'; p.style.top = '60px'; p.style.maxHeight = '900px'; }); await sleep(300);
    await page.evaluate(() => { const r = document.querySelector('[data-role=plan-rev]'); if (r) r.style.visibility = 'hidden'; document.querySelectorAll('[data-role=plan-item-done]').forEach((e) => { e.style.visibility = 'hidden'; }); });
    await shot(page, 'c8-panel-' + DIST, { clip: await panelBox(page) });
    await page.evaluate(() => { const b = document.querySelector('[data-action=plan-close]'); if (b) b.click(); });
    await page.click('[data-role=decisions]'); await sleep(800);
    await page.evaluate(() => document.querySelectorAll('.mt-dc-row .mt-dc-when, .mt-dc-row time').forEach((e) => { e.style.visibility = 'hidden'; }));
    const dd = await page.evaluate(() => { const e = document.querySelector('.mt-dc-list'); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; });
    await shot(page, 'c8-todo-' + DIST, dd ? { clip: dd } : {});
    await page.keyboard.press('Escape'); await sleep(300);
    await openSettings(page, 'bots');
    await page.evaluate(() => document.querySelectorAll('[data-role=bot-status]').forEach((e) => { e.style.visibility = 'hidden'; })); // 상태 줄(오늘 한 것)은 찍는 때마다 다를 수 있다
    await page.screenshot({ path: path.join(OUT, 'c8-bots-' + DIST + '.png'), clip: await modalClip(page) }); log('그림 c8-bots-' + DIST + '.png');
    const card = await page.evaluate(() => !!document.querySelector('[data-bot=checker]'));
    if (DIST === 'after') check('C6 검증 봇 API가 없는 판(지금 dev 판): 설정 › 봇에 검증 봇 카드 없음', !card, card);
    await closeSettings(page);
  } finally { await closeApp(app); if (DIST === 'before') { await sleep(1500); fs.rmSync(appDist, { recursive: true, force: true }); fs.renameSync(kept, appDist); } }
}
// before·after 그림을 픽셀로 견준다(같은 크기여야 한다). 창 없이 브라우저 캔버스로
async function cmp() {
  const pw = await import('playwright');
  const pwDir = path.join(process.env.LOCALAPPDATA || '', 'ms-playwright');
  const exe = (() => { try { return fs.readdirSync(pwDir).filter((x) => /^chromium-\d+$/.test(x)).sort().reverse().map((x) => path.join(pwDir, x, 'chrome-win64', 'chrome.exe')).find((f) => fs.existsSync(f)); } catch { return null; } })();
  const browser = await pw.chromium.launch({ headless: true, ...(exe ? { executablePath: exe } : {}) });
  try {
    const page = await browser.newPage();
    const out = {};
    for (const n of ['c8-chips', 'c8-nolane', 'c8-panel', 'c8-todo', 'c8-bots']) {
      const a = path.join(OUT, n + '-before.png'), b = path.join(OUT, n + '-after.png');
      if (!fs.existsSync(a) || !fs.existsSync(b)) { out[n] = 'missing'; check('C8 ' + n + ' 전·후 그림이 있다', false, n); continue; }
      const r = await page.evaluate(async ([da, db]) => {
        const load = (src) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });
        const [ia, ib] = await Promise.all([load(da), load(db)]);
        if (ia.width !== ib.width || ia.height !== ib.height) return { size: [ia.width, ia.height, ib.width, ib.height] };
        const c = (i) => { const cv = document.createElement('canvas'); cv.width = i.width; cv.height = i.height; const x = cv.getContext('2d'); x.drawImage(i, 0, 0); return x.getImageData(0, 0, i.width, i.height).data; };
        const pa = c(ia), pb = c(ib); let d = 0, inner = 0; const W = ia.width, Hh = ia.height; const box = [W, Hh, -1, -1];
        for (let i = 0; i < pa.length; i += 4) if (pa[i] !== pb[i] || pa[i + 1] !== pb[i + 1] || pa[i + 2] !== pb[i + 2]) { d++; const x = (i / 4) % W, y = Math.floor(i / 4 / W); box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y); if (x >= 8 && y >= 8 && x < W - 8 && y < Hh - 8) inner++; }
        return { diff: d, inner, box: d ? box : null, w: ia.width, h: ia.height };
      }, ['data:image/png;base64,' + fs.readFileSync(a).toString('base64'), 'data:image/png;base64,' + fs.readFileSync(b).toString('base64')]);
      out[n] = r;
      check('C8 ' + n + ': 고치기 전 빌드와 픽셀이 같다' + (n === 'c8-panel' ? '(판 안쪽: 판 가장자리 8px 밖은 캔버스)' : ''), n === 'c8-panel' ? r.inner === 0 : r.diff === 0, r);
    }
    fs.writeFileSync(path.join(OUT, 'c8-compare.json'), JSON.stringify(out, null, 1));
  } finally { await browser.close(); }
}

// 실시험(P507이 dev에 들어간 뒤): 흉내 없이 판의 ready 칸·plan.list userCriteria·critCheck(not_ready)로. 새 레인 "확인<수>"(사람이 가져온 문서: M1.c1 ready, M1.c2 요청 전)
async function real() {
  const ka = wsKey(FOLDERS[0]);
  const NAME = '확인' + (Date.now() % 100000); // 매번 새 레인(앞 돌림의 판정이 남지 않게)
  {
    const d = { version: 1, goal: '실시험: 확인 요청', metrics: [], focus: 'M1', milestones: [{ code: 'M1', title: '첫 단계', purpose: null, doneWhen: null, state: 'open', items: [{ text: '준비', who: 'head', done: null }],
      criteria: [{ id: 'M1.c1', text: '화면 글씨가 읽기 쉽다', check: '휴대폰으로 연다', who: 'user', state: 'open', ready: { at: Date.now() - 60000, by: 'lead', note: '휴대폰으로 열어 글씨만 보면 됩니다' } },
        { id: 'M1.c2', text: '빠짐 표시가 보인다', check: '빈 칸 하나', who: 'user', state: 'open' }] }] };
    call('plan.import', { workspace: ka, new: NAME, doc: JSON.stringify(d) });
  }
  const R = lanes().find((l) => l.name === NAME);
  const row = call('plan.list', { all: true }).plans.find((l) => l.planId === R.planId);
  check('실시험 plan.list 줄의 userCriteria: 요청 온 M1.c1만, ready{at,by,note}·note·evidence(Q1 약속)', row && Array.isArray(row.userCriteria) && row.userCriteria.map((c) => c.id).join() === 'M1.c1' && row.userCriteria[0].ready && row.userCriteria[0].ready.by === 'lead' && /글씨만/.test(row.userCriteria[0].note) && Array.isArray(row.userCriteria[0].evidence), row && row.userCriteria);
  let nr = null; try { call('plan.op', { planId: R.planId, ops: [{ op: 'critCheck', id: 'M1.c2', ok: true }] }); } catch (e) { nr = String(e.message || e); }
  check('실시험 요청 전 기준에 사람 critCheck → 판이 not_ready로 거절', nr && /not_ready|요청하지 않은/.test(nr), nr && nr.slice(0, 300));
  const { app, page } = await openWin();
  try {
    call('settings.set', { key: 'language', value: 'ko' }); await sleep(900);
    await openPanel(page, ka, R.planId);
    const cr = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-role=plan-panel] [data-role=plan-crit]')].map((e) => [e.dataset.crit, { ask: e.dataset.ask || null, acts: [...e.querySelectorAll('button[data-action]')].map((b) => b.dataset.action), ready: (e.querySelector('[data-role=plan-crit-ready]') || {}).textContent || null }])));
    check('실시험 목표 판: M1.c1 됐다/안 됐다 + 요청 글, M1.c2 요청 전(단추 없음)', cr['M1.c1'] && cr['M1.c1'].ask === 'ready' && cr['M1.c1'].acts.join() === 'crit-ok,crit-fail' && /글씨만/.test(cr['M1.c1'].ready) && cr['M1.c2'].ask === 'before' && !cr['M1.c2'].acts.length, cr);
    await shot(page, 'real-crits', { clip: await panelBox(page) });
    await page.evaluate(() => { const b = document.querySelector('[data-action=plan-close]'); if (b) b.click(); });
    await page.click('[data-role=decisions]'); await sleep(800);
    const td = await page.evaluate((pid) => [...document.querySelectorAll('[data-role=plan-card][data-source=crit][data-plan="' + pid + '"]')].map((e) => e.dataset.crit), R.planId);
    check('실시험 할 일: 이 레인의 사람 기준 카드는 M1.c1만', td.join() === 'M1.c1', td);
    await shot(page, 'real-todo');
    await page.keyboard.press('Escape'); await sleep(300);
    await openPanel(page, ka, R.planId);
    await page.click('[data-role=plan-panel] [data-crit="M1.c1"] [data-action=crit-ok]'); await sleep(600);
    await page.click('[data-role=plan-panel] [data-crit="M1.c1"] [data-action=crit-ok-confirm]'); await sleep(1500);
    const doc = call('plan.get', { planId: R.planId, log: 0 }).doc;
    const c1 = doc.milestones[0].criteria.find((c) => c.id === 'M1.c1');
    check('실시험 됐다 → 됐다로 확인 → 판의 M1.c1이 통과(by user), ready는 지워짐', c1.state === 'pass' && c1.by === 'user' && !c1.ready, { state: c1.state, by: c1.by, ready: c1.ready });
    const after = await page.evaluate(() => { const e = document.querySelector('[data-role=plan-panel] [data-crit="M1.c1"]'); return e ? { state: e.dataset.state, acts: [...e.querySelectorAll('button[data-action^=crit-]')].length } : null; });
    check('실시험 판이 따른다: 통과, 단추 없음', after && after.state === 'pass' && after.acts === 0, after);
    await shot(page, 'real-after', { clip: await panelBox(page) });
  } finally { await closeApp(app); }
}
async function stop() {
  for (const n of call('session.list').map((s) => s.name)) try { log(atrium('kill', n, '--yes')); } catch (e) { log('kill ' + n + ' ' + e.message.slice(0, 100)); }
  try { log(atrium('terminal', 'stop', '--yes')); } catch (e) { log(e.message.slice(0, 200)); }
  try { log(atrium('backend', 'stop')); } catch (e) { log(e.message.slice(0, 200)); }
}
try {
  if (WHAT === 'setup') await setup(); else if (WHAT === 'shots') await shots(); else if (WHAT === 'sheet') await sheet(); else if (WHAT === 'plain') await plain(); else if (WHAT === 'cmp') await cmp(); else if (WHAT === 'real') await real(); else if (WHAT === 'stop') await stop();
} catch (e) { check('예외 없음', false, e.stack); }
fs.writeFileSync(path.join(OUT, 'results-' + WHAT + '.json'), JSON.stringify(results, null, 1));
const fails = results.filter((r) => !r.ok);
log(WHAT + ' 끝: ' + (results.length - fails.length) + '/' + results.length);
process.exit(fails.length ? 1 : 0);
