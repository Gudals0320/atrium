// P511 창 시험: 목표 판 줄이기(기준 한 줄과 펼침, 항목 메모 한 줄), 걷은 것(계약 덩이·합의·약해진 계약 카드·검증 봇)이 그려지지 않음, 병합 봇 저장소별 표의 보고 병합·모델·노력.
// 판: 따로 띄운 개발용 판(atrium-dev-p511, 48158, backend/.dev)만. 창의 원격 디버깅 포트 9658. 한 번에 한 창.
// P509·P510(백엔드)이 아직 dev에 없어 새 칸은 페이지 안 흉내로 넣는다(P508 방식): plan.* 답에 기준·일 칸(옛 판처럼 계약 칸도)을 덧붙이고,
//   merger.configs 줄에 review·model·effort를 더하고 merger.config.set은 적기만 한다.
// 실행(워크트리 뿌리): node app/test/e2e/p511-slim.mjs <setup|shots|check|sheet|phone|plain|cmp|real|stop> [round]   결과는 experiments/p511/<round>/(저장소 밖).
//   P511_DIST=before P511_OLD_DIST=<옛 빌드 app/dist>면 고치기 전 빌드로 같은 그림을 찍는다(이름 끝 -before).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const WHAT = process.argv[2] || 'shots';
const DIST = process.env.P511_DIST || 'after';
const TAG = process.argv[3] || 'r1';
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev');
const OUT = path.join(REPO, 'experiments', 'p511', TAG);
const BOARD = 'atrium-dev-p511', PORT = '48158', DEBUG = '9658';
const FOLDERS = ['C:\\Workspace\\mtask-p511-a', 'C:\\Workspace\\mtask-p511-b', 'C:\\Workspace\\mtask-p511-c'];
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_|CLAUDECODE$|CLAUDE_CODE_)/.test(k)) delete process.env[k];
process.env.MT_E2E_OUT = path.relative(path.join(REPO, 'experiments'), OUT);
const ENV = {
  ATRIUM_TERMINAL_SESSION: BOARD, ATRIUM_HERDR_SESSION: BOARD, ATRIUM_PORT: PORT,
  ATRIUM_DATA_DIR: path.join(DEV, 'data'), ATRIUM_APP_USERDATA: path.join(DEV, 'app'),
  ATRIUM_CLAUDE_PROJECTS: path.join(DEV, 'p511', 'convos'), ATRIUM_CLAUDE_DESKTOP: 'none', ATRIUM_TEST_PREFIX: 'p511-none-',
  ATRIUM_TAILSCALE: path.join(REPO, 'app', 'test', 'e2e', 'p49-fake-tailscale.mjs'), P49_FAKE_TS_PORT: PORT,
};
const SIM = 48459;
{ const { NAME } = await import('./p59-lib.mjs'); ENV.ATRIUM_WEB_HOSTS = `${NAME}:${SIM},localhost:${SIM}`; }
Object.assign(process.env, ENV);
fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(ENV.ATRIUM_CLAUDE_PROJECTS, { recursive: true });
const { logger, sleep, launch, closeApp } = await import('./harness.mjs');
const { assertTestBoard } = await import('./p9-guard.mjs');
assertTestBoard(ENV, { root: DEV });

const log = logger(`p511-${WHAT}-${TAG}`);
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

const NOTE_LONG = '판 설정 화면에서 병합 봇 카드의 저장소별 표를 열어 multitask 줄의 보고 병합을 켜고, 모델은 Sonnet 5.5·노력 xhigh로 고른 뒤 며칠 동안 돌려보낸 일과 결정 기다림의 수를 센다. 셈은 일주일 뒤 한 번만 한다';
const NOTE_2 = '지시서 기록은 주 체크아웃 .atrium/briefs 아래에 남고 워크트리를 지워도 사라지지 않는다. 맡긴 뒤 덧붙인 지시는 followups.md에 시각과 함께 쌓인다';
// 실제 판의 레인처럼: 마일스톤 넷(셋은 끝남), 지금 마일스톤의 기준 넷(통과·실패·사람 몫 요청 옴·사람 몫 요청 전), 긴 메모가 있는 항목
const docA = () => ({ version: 1, goal: '레인 개편: 관리자가 끝까지 끌고 가고 사람은 확인만 하는 레인', metrics: [], focus: 'M4', milestones: [
  { code: 'M1', title: '레인 기본 꼴', purpose: null, doneWhen: '레인이 판에 보인다', state: 'done', items: [item('레인 문서와 칩', 'head', true), item('목표 판', 'head', true)] },
  { code: 'M2', title: '계약과 기준', purpose: null, doneWhen: null, state: 'done', items: [item('기준 줄', 'head', true)] },
  { code: 'M3', title: '확인 요청', purpose: null, doneWhen: null, state: 'done', items: [item('사람 확인 요청', 'head', true)] },
  { code: 'M4', title: '병합 봇을 하나뿐인 문턱으로', purpose: '깊은 검증은 하네스에 맡기고 판은 가볍게 돈다. 문턱은 이미 모든 워크트리 일이 지나는 병합 봇 하나로 둔다', doneWhen: '보고 병합을 켠 저장소에서 일주일 동안 돌려보낸 일과 결정 기다림을 세어 본다', state: 'open',
    items: [Object.assign(item('지시서 기록(작업 지시서 log)'), { note: NOTE_2 }), Object.assign(item('병합 봇이 보고 병합'), { note: '병합 일 글에 지시서 경로와 변경을 뽑는 명령을 더한다' }), item('검증 봇 걷기와 옮기기'), Object.assign(item('창: 걷기와 목표 판 줄이기'), { note: '짧은 메모' }), Object.assign(item('multitask에서 보고 병합을 켜고 며칠 쓴다', 'user'), { note: NOTE_LONG })] }] });
const docB = () => ({ version: 1, goal: '결제 실패 알림을 하루 안에 본다', metrics: [], focus: 'M1', milestones: [{ code: 'M1', title: '알림 보내기', purpose: null, doneWhen: null, state: 'open', items: [item('알림 글'), item('보낼 곳 정하기', 'user')] }] });
// 기준·계약 없는 레인(고치기 전과 픽셀로 같아야 한다)
const docOld = () => ({ version: 1, goal: '배송 상태를 고객에게 알린다', metrics: [{ name: '알린 비율', now: '40', target: '90', unit: '%' }], focus: 'M1', milestones: [{ code: 'M1', title: '첫 단계', purpose: '배송 알림을 처음 보낸다', doneWhen: '알림이 한 번 나간다', state: 'open', items: [item('준비'), Object.assign(item('글 쓰기', 'user'), { note: '짧은 메모 한 줄' }), item('보내기 시험', 'head', true)] }] });

async function setup() {
  for (const f of FOLDERS) fs.mkdirSync(f, { recursive: true });
  fs.mkdirSync(path.join(FOLDERS[0], 'shots'), { recursive: true }); fs.writeFileSync(path.join(FOLDERS[0], 'shots', 'view.txt'), 'p511 근거 파일\n');
  log(atrium('backend', 'start'));
  for (const [n, f] of [['w1', 0], ['w2', 0], ['sh3', 1], ['sh4', 2]]) if (!sess(n)) log(atrium('spawn', FOLDERS[f], '--name', n, '--kind', 'shell'));
  await waitFor(() => wsKey(FOLDERS[0]) && wsKey(FOLDERS[1]) && wsKey(FOLDERS[2]), 60000);
  const ka = wsKey(FOLDERS[0]), kb = wsKey(FOLDERS[1]);
  for (const [n, d, k] of [['레인 개편', docA(), ka], ['결제', docB(), ka], ['배송', docOld(), kb]])
    if (!lanes().find((l) => l.name === n)) log(JSON.stringify(call('plan.import', { workspace: k, new: n, doc: JSON.stringify(d) })).slice(0, 200));
  log(lanes().map((l) => '#' + l.no + ' ' + l.name + ' ' + l.status + ' ' + l.wsKey).join('\n'));
}

const READY_NOTE = { ko: '설정 › 봇에서 표를 열어 세 칸이 보이는지만 보면 됩니다', en: 'Open the table in Settings › Bots and just check the three cells show' };
function fakesFor(L, lang = 'ko', owner = null) {
  const by = (n) => L.find((l) => l.name === n);
  const A = by('레인 개편'), B = by('결제');
  const now = Date.now(), m = 60000;
  const crit = (id, text, check, state, extra = {}) => ({ id, text, check, who: 'head', state, evidence: [], by: null, at: null, self: false, note: null, ready: null, ...extra });
  return {
    [A.planId]: {
      owner,
      log: [{ id: 990001, at: now - 3 * m, by: 'board', via: 'agent', op: 'wake', ref: null, summary: '보드가 깨움: @lead, 바뀜 4', rev: 0, manager: null },
        { id: 990003, at: now - 1 * m, by: 'lead', via: 'agent', op: 'crit', ref: 'M4.c2', summary: 'M4.c2 실패', rev: 0, manager: true }],
      doc: {
        // 옛 판(dev.4)이 실어 보내는 계약 칸: 새 창은 그리지 않는다
        bounds: [{ id: 'b1', kind: 'out', text: '병합 봇의 병합·충돌·시험 동작은 바꾸지 않는다', why: null, vetoed: null }, { id: 'b2', kind: 'must', text: '끔인 저장소의 병합 길은 바이트까지 같다', why: null, vetoed: null }, { id: 'b3', kind: 'assumed', text: '병합 봇은 Sonnet 5.5로 충분하다', why: null, vetoed: null }],
        stop: '보고 병합을 켠 저장소에서 일주일 동안 센 뒤 끝난다', agreed: null,
        ms: { M3: { closedWhy: { why: '실제 판 확인을 하지 않고 검증 봇을 걷기로 함(사람 결정)', open: ['M3.c2'], by: 'lead', at: now - 120 * m }, criteria: [crit('M3.c1', '사람 확인 요청이 판에 보인다', '목표 판', 'pass', { by: 'lead', at: now - 130 * m }), crit('M3.c2', '검증 봇이 실제 판에서 한 번 돈다', '실제 판', 'open')] },
          M4: { criteria: [
          crit('M4.c1', '끔인 저장소의 병합 일 글·차례·닫는 값이 고치기 전과 바이트까지 같다', '고치기 전 사본과 견주는 단위 시험', 'pass', { by: 'p510', at: now - 40 * m, self: true, evidence: [{ kind: 'file', ref: '.atrium/records/w1-u511a/report.md', note: '요약' }, { kind: 'file', ref: 'shots/view.txt', note: null }, { kind: 'file', ref: 'logs/missing.txt', note: '지운 파일' }, { kind: 'unit', ref: 'u510b', note: null }, { kind: 'unit', ref: 'u404', note: null }] }),
          crit('M4.c2', '돌려보낸 일이 같은 워커에게 가고 다시 done ok면 같은 병합 봇 세션이 본다', '두 번 돌려보내는 실시험', 'fail', { by: 'lead', at: now - 25 * m, note: '두 번째 done ok가 새 병합 봇 세션으로 갔다: 세션을 잇는 칸이 판을 다시 켜면 사라진다' }),
          crit('M4.c3', '설정 › 봇 › 병합 봇 › 저장소별 표에 보고 병합·모델·노력 칸이 보이고 고치면 그 저장소의 merge.json에 들어간다', '설정을 열어 칸을 바꿔 본다', 'open', { who: 'user', ready: { at: now - 6 * m, by: 'lead', note: READY_NOTE[lang] }, evidence: [{ kind: 'file', ref: 'shots/view.txt', note: null }] }),
          crit('M4.c4', '목표 판이 한눈에 들어온다', '실제 레인을 열어 본다', 'open', { who: 'user' })] } },
      },
      work: {
        'M4.1': { state: 'merged', unitId: 'u510a', to: 'w2', at: now - 50 * m, units: [{ unitId: 'u510a', to: 'w2', state: 'merged', at: now - 50 * m }] },
        'M4.2': { state: 'fixing', unitId: 'u510b', to: 'w1', at: now - 5 * m, check: { round: 1, rounds: 1 }, units: [{ unitId: 'u510b', to: 'w1', state: 'fixing', at: now - 5 * m }] },
        'M4.3': { state: 'held', unitId: 'u510c', to: 'w2', at: now - 9 * m, check: { round: 1, rounds: 1 }, units: [{ unitId: 'u510c', to: 'w2', state: 'held', at: now - 9 * m }] },
        'M4.4': { state: 'assigned', unitId: 'u511a', to: 'w1', at: now - 30 * m, units: [{ unitId: 'u511a', to: 'w1', state: 'assigned', at: now - 30 * m }] },
      },
    },
    [B.planId]: { doc: { bounds: [], stop: null, agreed: { at: now - 180 * m, by: 'user', rev: 3 }, ms: { M1: { criteria: [crit('M1.c1', '알림 글이 정해졌다', '글 초안', 'pass', { by: 'lead', at: now - 50 * m }), crit('M4.c3', '같은 기준 ID(다른 레인)', '알림을 받아 본다', 'open', { who: 'user', ready: { at: now - 7 * m, by: 'lead', note: null } })] } } } }, // A1-T1: A의 M4.c3와 같은 ID
  };
}
// 페이지에 흉내를 건다(레인 칸·연산, 합의 답, 검증 봇 API·설정)
async function installFakes(page, fakes) {
  await page.evaluate(([fk]) => {
    const api = window.__mt.api;
    const prev = window.__p511 || {};
    window.__p511 = { fakes: fk, calls: [], answers: [], sets: [], cfgSets: [], nav: [], configs: prev.configs || null };
    if (!api.__p511orig) api.__p511orig = api.call.bind(api);
    const crits = (f, code) => (f.doc.ms[code] && f.doc.ms[code].criteria) || [];
    const readyRows = (f, doc) => { const m = doc && doc.milestones.find((x) => x.code === doc.focus); if (!m) return []; return crits(f, m.code).filter((c) => c.who === 'user' && c.state === 'open' && c.ready).map((c) => ({ id: c.id, text: c.text, check: c.check, ms: m.code, msTitle: m.title, ready: c.ready, note: c.ready.note || null, evidence: c.evidence || [], snoozeUntil: c.snoozeUntil || null, snoozed: !!(c.snoozeUntil && c.snoozeUntil > Date.now()) })); };
    const add = (v) => {
      const f = v && v.planId != null ? window.__p511.fakes[v.planId] : null;
      if (!f) return v;
      if (v.doc) { v.doc = { ...v.doc, bounds: f.doc.bounds, stop: f.doc.stop, agreed: f.doc.agreed, milestones: v.doc.milestones.map((m) => ({ ...m, ...(f.doc.ms[m.code] ? { criteria: f.doc.ms[m.code].criteria, ...(f.doc.ms[m.code].closedWhy && m.state === 'done' ? { closedWhy: f.doc.ms[m.code].closedWhy } : {}) } : {}) })) }; v.userCriteria = readyRows(f, v.doc); }
      if (f.work) v.work = f.work;
      if (f.owner) v.owner = f.owner;
      if (Array.isArray(v.log) && f.log) v.log = [...f.log.slice().reverse(), ...v.log].sort((a, b) => b.at - a.at);
      return v;
    };
    const fail = (code) => Object.assign(new Error(code), { code });
    api.call = async (m, p) => {
      const P = window.__p511;
      P.methods = P.methods || []; P.methods.push(m);
      if (/^checker\./.test(m)) return m === 'checker.status' ? { bots: [] } : []; // 옛 판(dev.4)처럼 답한다: 새 창은 부르지 않아야 한다
      if (m === 'records.read') { P.recs = P.recs || []; P.recs.push(p); return { unitId: p.unit, session: 'w1', spec: 'p511 흉내 기록', files: [{ name: p.file || 'report.md' }], doc: { name: p.file || 'report.md', path: 'C:/fake/' + (p.file || 'report.md'), text: '# 흉내 기록' } }; }
      if ((m === 'decision.answer' || m === 'decision.ignore') && p && p.id >= 95000) { P.answers.push({ m, p }); return { ok: true }; }
      if (m === 'merger.configs' && P.configs) return JSON.parse(JSON.stringify(P.configs));
      if (m === 'merger.config.set' && P.configs) { P.cfgSets.push(JSON.parse(JSON.stringify(p))); const c = P.configs.workspaces.find((x) => x.workspace === p.workspace); if (c) Object.assign(c, p.patch); return { ok: true }; }
      if (m === 'plan.op' && p && P.fakes[p.planId]) {
        const f = P.fakes[p.planId];
        const ops = p.ops || [];
        const all = () => Object.values(f.doc.ms).flatMap((x) => x.criteria || []);
        const mine = ops.filter((o) => o.op === 'critCheck' || (o.op === 'msDone' && crits(f, o.code).length));
        if (mine.length) {
          P.calls.push(JSON.parse(JSON.stringify(p)));
          await new Promise((r) => setTimeout(r, 300));
          for (const o of mine) {
            if (o.op === 'msDone') { const left = crits(f, o.code).filter((c) => c.state !== 'pass'); if (left.length && !o.confirm) throw fail('criteria_open'); continue; } // confirm은 적기만
            const c = all().find((x) => x.id === o.id); if (!c || c.who !== 'user') throw fail('bad_request'); if (!c.ready) throw fail('not_ready'); c.state = o.ok ? 'pass' : 'fail'; c.by = 'user'; c.at = Date.now(); c.note = o.note || null; c.ready = null; }
          return { ok: true, plan: add(await api.__p511orig('plan.get', { planId: p.planId, log: 0 })) };
        }
      }
      const r = await api.__p511orig(m, p);
      if (m === 'plan.get') add(r);
      else if (m === 'plan.list' && r && r.plans) r.plans.forEach((row) => { const f = P.fakes[row.planId]; if (!f) return; if (f.work) row.work = f.work; const code = row.summary && row.summary.focus && row.summary.focus.code; row.userCriteria = code ? readyRows(f, { focus: code, milestones: [{ code, title: row.summary.focus.title || '' }] }) : []; });
      else if (r && r.plan) add(r.plan);
      return r;
    };
    const st = window.__mt.getState();
    if (!st.__p511nav) { const nav = st.navigateTo; st.navigateTo = (id, o) => { window.__p511.nav.push(id); return nav && nav(id, o); }; st.__p511nav = true; }
  }, [fakes, null]);
  await page.evaluate(async () => { const api = window.__mt.api; const r = await api.call('plan.list', { all: true }); for (const l of r.plans) { const v = await api.call('plan.get', { planId: l.planId, log: 0 }); api.emit('plan.changed', v); } });
  await sleep(500);
}
const emitCards = (page, cards) => page.evaluate((cs) => window.__mt.api.emit('decision.changed', { cards: cs, held: {}, riding: {} }), cards);
const rectOf = (page, sel) => page.evaluate((s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, cx: r.x + r.width / 2, cy: r.y + r.height / 2 }; }, sel);
const overlap = (a, b) => !!a && !!b && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const p8 = (page) => page.evaluate(() => ({ calls: window.__p511.calls.map((c) => c.ops), via: window.__p511.calls.map((c) => c.via || null), answers: window.__p511.answers.slice(), sets: window.__p511.sets.slice(), cfgSets: window.__p511.cfgSets.slice() }));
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


const SUF = DIST === 'before' ? '-before' : '';
// 판을 같은 자리에 고정(전·후 같은 크기)
async function pinPanel(page) {
  await page.evaluate(() => { const p = document.querySelector('[data-role=plan-panel]'); p.style.left = '40px'; p.style.top = '40px'; p.style.maxHeight = (window.innerHeight - 60) + 'px'; p.scrollTop = 0; const r = document.querySelector('[data-role=plan-rev]'); if (r) r.style.visibility = 'hidden'; });
  await sleep(300);
}
async function panelShots(page, name) {
  await shot(page, name + SUF, { clip: await panelBox(page) });
  const more = await page.evaluate(() => { const p = document.querySelector('[data-role=plan-panel]'); if (p.scrollHeight <= p.clientHeight + 2) return false; p.scrollTop = p.scrollHeight; return true; });
  if (more) { await sleep(250); await shot(page, name + '-end' + SUF, { clip: await panelBox(page) }); await page.evaluate(() => { document.querySelector('[data-role=plan-panel]').scrollTop = 0; }); }
}
const repoRows = (ka, kb) => ({ workspaces: [
  { workspace: ka, root: FOLDERS[0], target: '', where: 'worktree', push: false, guide: '', answer: 'on', source: 'file', problems: [], review: true, model: 'claude-sonnet-5-5', effort: 'xhigh' },
  { workspace: kb, root: FOLDERS[1], target: '', where: 'worktree', push: false, guide: '', answer: 'ask', source: 'default', problems: [], review: false, model: null, effort: null }] });

async function shots() {
  const appDist = path.join(REPO, 'app', 'dist'), kept = appDist + '-p511after';
  if (DIST === 'before') {
    const old = process.env.P511_OLD_DIST; if (!old || !fs.existsSync(path.join(old, 'index.html'))) throw new Error('P511_OLD_DIST=<옛 빌드 app/dist>');
    fs.renameSync(appDist, kept); fs.cpSync(old, appDist, { recursive: true });
  }
  const { app, page } = await openWin().catch((e) => { if (DIST === 'before') { fs.rmSync(appDist, { recursive: true, force: true }); fs.renameSync(kept, appDist); } throw e; });
  try {
    const L = lanes(); const by = (n) => L.find((l) => l.name === n);
    const ka = wsKey(FOLDERS[0]), kb = wsKey(FOLDERS[1]);
    const A = by('레인 개편');
    for (const lang of ['ko', 'en']) {
      call('settings.set', { key: 'language', value: lang }); await sleep(900);
      await installFakes(page, fakesFor(L, lang));
      await emitCards(page, []);
      await openPanel(page, ka, A.planId);
      await pinPanel(page);
      const v = await page.evaluate(() => { const p = document.querySelector('[data-role=plan-panel]'); return { contract: !!p.querySelector('[data-role=plan-contract]'), crits: [...p.querySelectorAll('[data-role=plan-crit]')].map((e) => ({ id: e.dataset.crit, h: Math.round(e.getBoundingClientRect().height), acts: [...e.querySelectorAll('button[data-action]')].map((b) => b.dataset.action) })), notes: [...p.querySelectorAll('[data-role=plan-item] .mt-plan-inote')].map((e) => Math.round(e.getBoundingClientRect().height)), h: p.scrollHeight }; });
      log(lang + ' ' + DIST + ' ' + JSON.stringify(v));
      if (DIST === 'after') {
        check('[' + lang + '] 옛 판이 계약 칸을 보내도 계약 덩이를 그리지 않는다', !v.contract, v.contract);
        const c3 = v.crits.find((c) => c.id === 'M4.c3'), oneRow = v.crits.filter((c) => c.id !== 'M4.c3');
        check('[' + lang + '] 묻지 않는 기준 줄은 한 줄(실패는 메모 한 줄 더), 묻는 기준(M4.c3)은 단추와 글 전부', oneRow.every((c) => c.h <= (c.id === 'M4.c2' ? 50 : 32)) && c3 && c3.acts.join() === 'crit-ok,crit-fail', v.crits);
      }
      await panelShots(page, 'panel-' + lang);
      if (DIST === 'after') {
        await page.click('[data-role=plan-panel] [data-crit="M4.c1"] .mt-plan-ct'); await sleep(400);
        await page.click('[data-role=plan-panel] [data-crit="M4.c2"] .mt-plan-ct'); await sleep(400);
        const ex = await page.evaluate(() => [...document.querySelectorAll('[data-role=plan-panel] [data-role=plan-crit][data-open]')].map((e) => ({ id: e.dataset.crit, more: [...e.querySelectorAll('[data-role=plan-crit-more] [data-role]')].map((x) => x.dataset.role) })));
        check('[' + lang + '] 줄을 누르면 그 아래에 확인 방법·근거·누가·언제가 펼쳐진다', ex.length === 2 && ex[0].more.includes('plan-crit-check') && ex[0].more.includes('plan-evidence') && ex[0].more.includes('plan-crit-by'), ex);
        await into(page, '[data-role=plan-panel] [data-role=plan-crits]'); await sleep(200);
        await shot(page, 'crit-open-' + lang, { clip: await panelBox(page) });
        await page.click('[data-role=plan-panel] [data-crit="M4.c1"] .mt-plan-ct'); await page.click('[data-role=plan-panel] [data-crit="M4.c2"] .mt-plan-ct'); await sleep(300);
        await page.click('[data-role=plan-panel] [data-item="M4.5"] [data-role=plan-item-note]'); await sleep(300);
        await into(page, '[data-role=plan-panel] [data-item="M4.5"]'); await sleep(200);
        await shot(page, 'note-open-' + lang, { clip: await panelBox(page) });
        await page.click('[data-role=plan-panel] [data-item="M4.5"] [data-role=plan-item-note]'); await sleep(200);
        // 할 일: 사람 기준 카드(글 전부)
        await page.evaluate(() => { const b = document.querySelector('[data-action=plan-close]'); if (b) b.click(); });
        await page.click('[data-role=decisions]'); await sleep(800);
        await shot(page, 'todo-' + lang);
        await page.keyboard.press('Escape'); await sleep(300);
      }
      // 기준·계약 없는 레인(배송)
      await openPanel(page, kb, by('배송').planId);
      await pinPanel(page);
      await page.evaluate(() => document.querySelectorAll('[data-role=plan-item-done]').forEach((e) => { e.style.visibility = 'hidden'; }));
      await shot(page, 'plain-' + lang + SUF, { clip: await panelBox(page) });
      await page.evaluate(() => { const b = document.querySelector('[data-action=plan-close]'); if (b) b.click(); });
      // 설정 › 봇 › 병합 봇 › 저장소별
      await page.evaluate((cfg) => { window.__p511.configs = cfg; }, repoRows(ka, kb));
      await openSettings(page, 'bots');
      await page.click('[data-bot=merge] [data-action=bot-repos]').catch(() => {}); await sleep(500);
      await page.evaluate(() => { const e = document.querySelector('[data-role=merge-repos]'); if (e) e.scrollIntoView({ block: 'center' }); document.querySelectorAll('[data-role=bot-status]').forEach((x) => { x.style.visibility = 'hidden'; }); }); await sleep(300);
      await page.screenshot({ path: path.join(OUT, 'bots-' + lang + SUF + '.png'), clip: await modalClip(page) }); log('그림 bots-' + lang + SUF + '.png');
      if (DIST === 'after') {
        const tb = await page.evaluate(() => { const e = document.querySelector('[data-role=merge-repos]'); return e ? { cols: [...e.querySelectorAll('thead th')].map((x) => x.textContent), note: (e.querySelector('[data-role=merge-review-note]') || {}).textContent || null, rows: [...e.querySelectorAll('[data-role=merge-review-row]')].map((r) => ({ ws: r.dataset.ws, fields: [...r.querySelectorAll('[data-field]')].map((x) => x.dataset.field + '=' + (x.type === 'checkbox' ? x.checked : x.value)) })), wide: e.scrollWidth > e.clientWidth + 1 } : null; });
        check('[' + lang + '] 저장소별 표: 저장소 줄마다 아래 한 줄에 보고 병합·모델·노력, 표 위 한 줄, 옛 여섯 칸 그대로', tb && tb.cols.length === 6 && !!tb.note && tb.rows.length === 2 && tb.rows[0].fields.join() === 'merge-review=true,merge-model=claude-sonnet-5-5,merge-effort=xhigh' && tb.rows[1].fields.join() === 'merge-review=false,merge-model=,merge-effort=' && !tb.wide, tb);
      }
      await closeSettings(page);
    }
  } finally { await closeApp(app); if (DIST === 'before') { await sleep(1500); fs.rmSync(appDist, { recursive: true, force: true }); fs.renameSync(kept, appDist); } }
}

// 판 P510 꼴의 설정 › 봇(검증 봇 줄과 checker* 키가 없다). 개발용 판은 아직 dev.4 백엔드라 흉내로 거둔다
async function newBoardSettings(page) {
  await page.evaluate(() => {
    const api = window.__mt.api; const prev = api.call.bind(api);
    if (api.__p511set) return; api.__p511set = true;
    api.call = async (m, p) => { const r = await prev(m, p); if (m === 'settings.get' && r) { const s = { ...r.settings }; for (const k of Object.keys(s)) if (/^checker/.test(k)) delete s[k]; return { ...r, settings: s, agents: (r.agents || []).filter((a) => a.id !== 'checker') }; } return r; };
  });
}
const weakCard = (A) => ({ id: 95102, sessionId: '@lane', name: '@lane', question: '', options: [], why: null, createdAt: Date.now() - 3 * 60000, state: 'open', auto: false, kind: 'guard', workspaceKey: A.wsKey, cmds: [],
  guard: { scope: 'lane', planId: A.planId, no: A.no, name: A.name, why: 'weakened', open: true, at: Date.now() - 3 * 60000, changes: [{ what: 'crit', text: 'M4.c5 지움', why: '겹침' }] } });
const critInfo = (page) => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-role=plan-panel] [data-role=plan-crit]')].map((e) => { const t = e.querySelector('.mt-plan-ct'); const cs = getComputedStyle(t); return [e.dataset.crit, { h: Math.round(e.getBoundingClientRect().height), open: e.dataset.open || null, asking: e.classList.contains('asking'), ellipsis: cs.textOverflow === 'ellipsis' && cs.whiteSpace === 'nowrap', cut: t.scrollWidth > t.clientWidth + 1,
  acts: [...e.querySelectorAll('button[data-action]')].map((b) => b.dataset.action), roles: [...e.querySelectorAll('[data-role]')].map((x) => x.dataset.role), ev: [...e.querySelectorAll('[data-role=plan-evidence]')].map((x) => x.dataset.kind + ':' + x.dataset.act + (x.dataset.missing ? '!' : '')),
  mark: getComputedStyle(e.querySelector('[data-role=plan-crit-state]')).color, border: getComputedStyle(e).borderTopColor, bg: getComputedStyle(e).backgroundColor, note: (e.querySelector('[data-role=plan-crit-note]') || {}).textContent || null }]; })));

async function checks() {
  const { app, page } = await openWin();
  try {
    const L = lanes(); const by = (n) => L.find((l) => l.name === n);
    const ka = wsKey(FOLDERS[0]), kb = wsKey(FOLDERS[1]);
    const A = by('레인 개편'), B = by('결제'); const w1 = sess('w1'), w2 = sess('w2');
    const owner = { sessionId: w2.sessionId, name: 'w2', open: true };
    await newBoardSettings(page);
    for (const lang of ['ko', 'en']) {
      call('settings.set', { key: 'language', value: lang }); await sleep(900);
      await installFakes(page, fakesFor(L, lang, owner));
      await emitCards(page, []);
      await openPanel(page, ka, A.planId);
      const C = await critInfo(page);
      check('[' + lang + '] C2 옛 판이 계약 칸(bounds·stop·agreed)을 보내도 계약 덩이·합의 단추 없음', await page.evaluate(() => !document.querySelector('[data-role=plan-panel] [data-role=plan-contract], [data-action=plan-agree], [data-role=plan-agreed]')));
      check('[' + lang + '] C3 묻지 않는 기준은 한 줄(글 말줄임), 실패는 메모 한 줄 더, 확인 방법·근거·누가는 접힘', C['M4.c1'].h <= 32 && C['M4.c1'].ellipsis && C['M4.c1'].cut && !C['M4.c1'].roles.some((r) => /plan-crit-(check|by)|plan-evidence/.test(r)) && C['M4.c2'].h <= 50 && /두 번째 done ok/.test(C['M4.c2'].note) && C['M4.c4'].h <= 32 && C['M4.c4'].roles.includes('plan-crit-before'), C);
      check('[' + lang + '] C3 묻는 기준(M4.c3, 요청 옴): 글 전부(말줄임 없음), 요청 글과 근거는 줄 안, 확인 방법·요청한 이는 접힘, 됐다/안 됐다', C['M4.c3'].asking && !C['M4.c3'].ellipsis && !C['M4.c3'].cut && C['M4.c3'].roles.includes('plan-crit-ready') && C['M4.c3'].ev.join() === 'file:path' && !C['M4.c3'].roles.includes('plan-crit-check') && !C['M4.c3'].roles.includes('plan-crit-ready-by') && C['M4.c3'].acts.join() === 'crit-ok,crit-fail', C['M4.c3']);
      check('[' + lang + '] C3 색 그대로: 통과 녹색·실패 문제 색·묻는 기준만 사람 차례 색(테두리)·바탕 채움 없음', C['M4.c1'].mark === 'rgb(103, 194, 122)' && C['M4.c2'].mark === 'rgb(224, 96, 122)' && C['M4.c3'].mark === 'rgb(255, 224, 61)' && /255, 224, 61/.test(C['M4.c3'].border) && Object.values(C).every((c) => c.bg === 'rgba(0, 0, 0, 0)') && Object.entries(C).filter(([, c]) => c.border !== 'rgba(0, 0, 0, 0)').map(([k]) => k).join() === 'M4.c3', Object.fromEntries(Object.entries(C).map(([k, c]) => [k, [c.mark, c.border, c.bg]])));
      // 펼침
      await page.click('[data-role=plan-panel] [data-crit="M4.c1"] .mt-plan-ct'); await sleep(300);
      const o1 = (await critInfo(page))['M4.c1'];
      check('[' + lang + '] C3 줄을 누르면 그 아래 확인 방법·근거(기록 보기·PC에서 열기·없는 파일 흐림·세션·모르는 일 흐림)·스스로 확인·누가·언제, 글 전부', o1.open === '1' && !o1.ellipsis && o1.roles.includes('plan-crit-check') && o1.roles.includes('plan-crit-self') && o1.roles.includes('plan-crit-by') && o1.ev.join() === 'file:record,file:path,file:none!,unit:session,unit:none', o1);
      if (lang === 'ko') {
        // C8: 펼친 줄이 다시 붙어도 그대로
        await page.evaluate(() => window.__mt.api.emit('$open', {})); await sleep(1500);
        check('C8 다시 붙어도($open) 펼친 줄이 그대로', (await critInfo(page))['M4.c1'].open === '1');
        // 근거: 기록 파일 → 기록 보기, 일 → 그 세션
        await page.click('[data-crit="M4.c1"] [data-role=plan-evidence][data-act=record]'); await sleep(900);
        const rv = await page.evaluate(() => ({ recs: (window.__p511.recs || []).slice(), view: !!document.querySelector('[data-role=record-view]') }));
        check('C3 근거(기록 파일)를 누르면 기록 보기(records.read { unit: u511a, file: report.md }), 줄은 접히지 않는다', rv.view && rv.recs.some((r) => r.unit === 'u511a' && r.file === 'report.md') && (await critInfo(page))['M4.c1'].open === '1', rv);
        await page.keyboard.press('Escape'); await sleep(400);
        await page.click('[data-crit="M4.c1"] [data-role=plan-evidence][data-act=session]'); await sleep(700);
        const gone = await page.evaluate(() => ({ panel: !!document.querySelector('[data-role=plan-panel]'), nav: window.__p511.nav.slice() }));
        check('C3 일 근거(u510b, w1이 맡음)를 누르면 판을 닫고 w1로', !gone.panel && gone.nav[gone.nav.length - 1] === w1.sessionId, gone);
        await openPanel(page, ka, A.planId);
      }
      await page.click('[data-role=plan-panel] [data-crit="M4.c1"] .mt-plan-ct').catch(() => {}); await sleep(200);
      const shut = (await critInfo(page))['M4.c1'];
      if (lang === 'en') check('[en] C3 다시 누르면 접힌다', shut.open === null && shut.ellipsis, shut);
      // 항목 메모
      const nm = await page.evaluate(() => { const e = document.querySelector('[data-role=plan-panel] [data-item="M4.5"] [data-role=plan-item-note]'); const cs = getComputedStyle(e); return { h: Math.round(e.getBoundingClientRect().height), ell: cs.textOverflow === 'ellipsis', title: e.title }; });
      await page.click('[data-role=plan-panel] [data-item="M4.5"] [data-role=plan-item-note]'); await sleep(250);
      const nm2 = await page.evaluate(() => { const e = document.querySelector('[data-role=plan-panel] [data-item="M4.5"] [data-role=plan-item-note]'); return { h: Math.round(e.getBoundingClientRect().height), open: e.dataset.open || null }; });
      check('[' + lang + '] C4 항목 메모: 한 줄 말줄임(title에 전부), 누르면 전부', nm.h <= 18 && nm.ell && nm.title.length > 50 && nm2.open === '1' && nm2.h > 30, { nm, nm2 });
      const why = await page.evaluate(() => { const e = document.querySelector('[data-role=plan-panel] [data-role=plan-why]'); return [...e.querySelectorAll('div > span:last-child')].map((s) => { const cs = getComputedStyle(s); return cs.whiteSpace + '/' + cs.textOverflow; }); });
      check('[' + lang + '] C4 목적·끝 기준은 한 줄씩 말줄임(P306 그대로)', why.length === 2 && why.every((x) => x === 'nowrap/ellipsis'), why);
      if (lang === 'ko') {
        await page.evaluate(() => window.__mt.api.emit('$open', {})); await sleep(1500);
        check('C8 다시 붙어도 펼친 메모가 그대로', await page.evaluate(() => document.querySelector('[data-role=plan-panel] [data-item="M4.5"] [data-role=plan-item-note]').dataset.open === '1'));
      }
      // 항목 칩 title
      const chips = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-role=plan-panel] [data-role=plan-work]')].map((e) => [e.closest('[data-role=plan-item]').dataset.item, { state: e.dataset.state, round: e.dataset.round || null, title: e.title, text: e.textContent }])));
      check('[' + lang + '] 칩: 고치는 중 1/1(병합 봇이 돌려보냄)·결정 기다림 1/1(맡긴 세션 차례), "확인 중" 없음', chips['M4.2'].state === 'fixing' && chips['M4.2'].round === '1/1' && /병합 봇이 돌려보냈|merge bot sent this back/.test(chips['M4.2'].title) && chips['M4.3'].state === 'held' && /맡긴 세션이 정할 차례|delegating session decides/.test(chips['M4.3'].title) && !Object.values(chips).some((c) => /확인 중|checking/.test(c.text)), chips);
      // 됐다: 두 번 누름 → 묻는 줄만, 가드, 확인 → 한 번
      await into(page, '[data-role=plan-panel] [data-crit="M4.c3"]');
      await dblFirst(page, '[data-role=plan-panel] [data-crit="M4.c3"] [data-action=crit-ok]', '[data-role=plan-panel] [data-crit="M4.c3"] [data-action=crit-ok-confirm]', '[' + lang + '] C3 기준 줄 됐다');
      if (lang === 'ko') {
        await page.evaluate(() => window.__mt.api.emit('$open', {})); await sleep(1500);
        check('C8 됐다를 묻는 줄이 다시 붙어도 그대로', await page.evaluate(() => !!document.querySelector('[data-role=plan-panel] [data-crit="M4.c3"] [data-action=crit-ok-confirm]')));
        await quickConfirm(page, '[data-role=plan-panel] [data-crit="M4.c3"] [data-action=crit-ok]', '[data-role=plan-panel] [data-crit="M4.c3"] [data-action=crit-ok-confirm]', '[data-role=plan-panel] [data-crit="M4.c3"] [data-action=crit-ok-confirm-cancel]', 'C3 기준 줄 됐다');
        // A1-T1: A의 M4.c3에서 됐다를 누른 채 B 탭 → B의 같은 ID는 됐다부터
        await page.click('[data-role=plan-panel] [data-action=plan-tab][data-plan="' + B.planId + '"]'); await sleep(900);
        const t1 = await page.evaluate(() => { const e = document.querySelector('[data-role=plan-panel] [data-crit="M4.c3"]'); return { row: !!e, confirm: !!(e && e.querySelector('[data-action=crit-ok-confirm]')), ok: !!(e && e.querySelector('[data-action=crit-ok]')) }; });
        check('A1-T1 A에서 됐다를 누른 채 B 탭으로 가면 B의 같은 기준 ID(M4.c3)는 묻는 줄 없이 됐다부터, 부름 없음', t1.row && !t1.confirm && t1.ok && (await p8(page)).calls.length === 0, t1);
        await page.click('[data-role=plan-panel] [data-action=plan-tab][data-plan="' + A.planId + '"]'); await sleep(900);
        await page.click('[data-role=plan-panel] [data-crit="M4.c3"] [data-action=crit-ok]'); await sleep(500);
      } else await sleep(450);
      const n0 = (await p8(page)).calls.length;
      await page.click('[data-role=plan-panel] [data-crit="M4.c3"] [data-action=crit-ok-confirm]'); await sleep(900);
      const k = await p8(page);
      const c3a = (await critInfo(page))['M4.c3'];
      check('[' + lang + '] C3 됐다로 확인 → critCheck { id: M4.c3, ok: true } 한 번, 줄은 통과 한 줄로', k.calls.length === n0 + 1 && JSON.stringify(k.calls[k.calls.length - 1]) === JSON.stringify([{ op: 'critCheck', id: 'M4.c3', ok: true }]) && c3a.h <= 32 && !c3a.asking && !c3a.open, { n0, calls: k.calls, c3a }); // 됐다를 두 번 누른 둘째 누름이 줄을 펼치지 않는다
      if (lang === 'ko') {
        // 안 됐다 + 메모: 다시 붙어도 입력 그대로, Enter 세 번 → 한 번
        await installFakes(page, fakesFor(L, lang, owner)); await sleep(300);
        await page.click('[data-role=plan-panel] [data-crit="M4.c3"] [data-action=crit-fail]'); await sleep(300);
        await page.fill('[data-crit="M4.c3"] [data-field=crit-fail-note]', '모델 칸이 비어 있다');
        await page.evaluate(() => window.__mt.api.emit('$open', {})); await sleep(1500);
        const kept = await page.evaluate(() => (document.querySelector('[data-crit="M4.c3"] [data-field=crit-fail-note]') || {}).value || null);
        check('C8 다시 붙어도 쓰던 메모가 그대로', kept === '모델 칸이 비어 있다', kept);
        const m0 = (await p8(page)).calls.length;
        for (let i = 0; i < 3; i++) await page.press('[data-crit="M4.c3"] [data-field=crit-fail-note]', 'Enter').catch(() => {});
        await sleep(900);
        const k2 = await p8(page);
        check('C3 메모 칸에서 Enter를 거듭 눌러도 critCheck { ok: false, note } 한 번, 줄은 실패 + 메모 한 줄', k2.calls.length === m0 + 1 && JSON.stringify(k2.calls[k2.calls.length - 1]) === JSON.stringify([{ op: 'critCheck', id: 'M4.c3', ok: false, note: '모델 칸이 비어 있다' }]) && /모델 칸/.test((await critInfo(page))['M4.c3'].note || ''), k2.calls);
        // 끝내기 확인, 까닭을 적고 닫은 M3, 보드가 쓴 기록 줄
        await page.click('[data-role=plan-panel] [data-action=plan-ms-done]'); await sleep(400);
        const cf = await page.evaluate(() => { const e = document.querySelector('[data-role=plan-finish-confirm]'); return e ? [...e.querySelectorAll('li')].map((x) => x.dataset.crit) : null; });
        await page.click('[data-action=plan-ms-done-confirm]'); await sleep(800);
        const k3 = await p8(page);
        check('끝내기: 통과 안 된 기준을 보이고 그래도 끝내기 → msDone { code: M4, confirm: true }', cf && cf.join() === 'M4.c2,M4.c3,M4.c4' && JSON.stringify(k3.calls[k3.calls.length - 1]) === JSON.stringify([{ op: 'msDone', code: 'M4', confirm: true }]), { cf, last: k3.calls[k3.calls.length - 1] });
        await page.click('[data-role=plan-panel] [data-action=plan-step][data-ms="M3"]'); await sleep(500);
        const cw = await page.evaluate(() => { const e = document.querySelector('[data-role=plan-panel] [data-role=plan-closed-why]'); return e ? { text: e.textContent, ids: [...e.querySelectorAll('li')].map((x) => x.dataset.crit) } : null; });
        check('까닭을 적고 닫은 M3: 까닭과 그때 열린 기준', cw && /검증 봇을 걷기로/.test(cw.text) && cw.ids.join() === 'M3.c2', cw);
        await page.click('[data-action=plan-log]'); await sleep(500);
        const lr = await page.evaluate(() => [...document.querySelectorAll('[data-role=plan-log] [data-role=plan-log-row]')].map((r) => r.dataset.who + ':' + r.textContent));
        check('바뀜 기록: 보드가 쓴 줄은 "보드"', lr.some((r) => /^board:.*보드/.test(r) && !/@board/.test(r)), lr);
      }
      // 할 일: 합의 카드는 보통 결정 카드, 약해진 계약 카드(옛 판)는 판 물음만(까닭 줄·바뀐 것 없음), 사람 기준 카드는 그대로
      await installFakes(page, fakesFor(L, lang, owner));
      await page.evaluate(() => { const b = document.querySelector('[data-action=plan-close]'); if (b) b.click(); });
      await emitCards(page, [agreeCard(A, w2), weakCard(A)]); await sleep(500);
      await page.click('[data-role=decisions]'); await sleep(800);
      const td = await page.evaluate(() => { const g = (id) => document.querySelector('[data-role=decision][data-id="' + id + '"]'); const a = g(95101), w = g(95102); const c = document.querySelector('[data-role=plan-card][data-source=crit][data-crit="M4.c3"]');
        return { agree: a && { lk: a.dataset.laneKind || null, open: !!a.querySelector('[data-role=agree-open], [data-action=lane-open]'), opts: [...a.querySelectorAll('button')].map((b) => b.textContent) },
          weak: w && { q: w.querySelector('[data-role=decision-question]').textContent, why: !!w.querySelector('[data-role=lane-why]'), changes: !!w.querySelector('[data-role=lane-changes]'), acts: [...w.querySelectorAll('button[data-action]')].map((b) => b.dataset.action), dw: (w.querySelector('[data-role=guard-body]') || {}).dataset?.why || null },
          crit: c && { q: c.querySelector('[data-role=decision-question]').textContent, ready: !!c.querySelector('[data-role=plan-card-ready]'), ev: c.querySelectorAll('[data-role=plan-evidence]').length } }; });
      check('[' + lang + '] C2 할 일: 합의 카드는 꾸밈 없는 결정 카드(레인 열기·표 없음)', td.agree && !td.agree.lk && !td.agree.open, td.agree);
      check('[' + lang + '] C2 약해진 계약 카드(옛 판): 판 물음이 없으면 레인 이름만, 까닭 줄·바뀐 것 없음, 레인 열기·무시', td.weak && /#\d+ 레인 개편/.test(td.weak.q) && !/약해|weaken/i.test(td.weak.q) && !td.weak.why && !td.weak.changes && !td.weak.dw && td.weak.acts.includes('lane-open') && td.weak.acts.includes('decision-ignore'), td.weak);
      check('[' + lang + '] 사람 기준 카드 그대로: 글 전부·요청 글·근거', td.crit && /merge\.json/.test(td.crit.q) && td.crit.ready && td.crit.ev === 1, td.crit);
      await page.keyboard.press('Escape'); await sleep(300);
      await emitCards(page, []);
      // 설정 › 봇: 병합 봇 저장소별 표
      await page.evaluate((cfg) => { window.__p511.configs = cfg; }, repoRows(ka, kb));
      await openSettings(page, 'bots');
      await page.click('[data-bot=merge] [data-action=bot-repos]').catch(() => {}); await sleep(500);
      const bots = await page.evaluate(() => [...document.querySelectorAll('[data-bot]')].map((b) => b.dataset.bot));
      check('[' + lang + '] C1 설정 › 봇: 검증 봇 카드 없음(판 P510 꼴)', bots.join() === 'merge,todoTidy', bots);
      if (lang === 'ko') {
        const s0 = (await p8(page)).cfgSets.length;
        await page.click('[data-role=merge-review-row][data-ws="' + kb + '"] [data-field=merge-review]'); await sleep(500);
        await page.selectOption('[data-role=merge-review-row][data-ws="' + ka + '"] [data-field=merge-model]', ''); await sleep(500);
        await page.selectOption('[data-role=merge-review-row][data-ws="' + kb + '"] [data-field=merge-effort]', 'high'); await sleep(500);
        const cs = (await p8(page)).cfgSets.slice(s0);
        check('C5 세 칸 → merger.config.set { workspace, patch }: 켬 true, 빈 모델 null, 노력 high', JSON.stringify(cs) === JSON.stringify([{ workspace: kb, patch: { review: true } }, { workspace: ka, patch: { model: null } }, { workspace: kb, patch: { effort: 'high' } }]), cs);
        const on = await page.evaluate((k) => document.querySelector('[data-role=merge-review-row][data-ws="' + k + '"]').dataset.review, kb);
        check('C5 고친 값은 표에 다시 그려진다(merger.configs 다시 읽음)', on === '1', on);
        await closeSettings(page);
        // 옛 판: review 칸 없는 줄 → 세 칸·안내 줄 없음
        await page.evaluate(() => { for (const w of window.__p511.configs.workspaces) { delete w.review; delete w.model; delete w.effort; } });
        await openSettings(page, 'bots');
        await page.click('[data-bot=merge] [data-action=bot-repos]').catch(() => {}); await sleep(500);
        const old = await page.evaluate(() => ({ rows: document.querySelectorAll('[data-role=merge-review-row]').length, note: !!document.querySelector('[data-role=merge-review-note]'), cols: document.querySelectorAll('[data-role=merge-repos] thead th').length, trs: document.querySelectorAll('[data-role=merge-repos] tbody tr').length }));
        check('C5 옛 판(줄에 review 칸 없음): 세 칸·안내 줄 없음, 표는 여섯 칸·저장소당 한 줄', old.rows === 0 && !old.note && old.cols === 6 && old.trs === 2, old);
      }
      await closeSettings(page);
    }
    // C1 검증 봇: 꼬리표 없음, 판 API checker.* 를 부르지 않음(옛 판이 답해도)
    await page.evaluate(() => window.__mt.api.emit('$open', {})); await sleep(1500);
    for (const ev of ['session.created', 'checker.updated']) await page.evaluate((e) => window.__mt.api.emit(e, {}), ev);
    await sleep(1200);
    const ck = await page.evaluate(() => ({ calls: (window.__p511.methods || []).filter((m) => /^checker\./.test(m)), tags: document.querySelectorAll('[data-role=checker-tag], [data-role=ta-checker-tag]').length }));
    check('C1 창은 판 API checker.*를 부르지 않고 검증 꼬리표가 없다', ck.calls.length === 0 && ck.tags === 0, ck);
  } finally { await closeApp(app); }
}

const agreeCard = (A, w2) => ({ id: 95101, sessionId: w2.sessionId, name: 'w2', kind: 'decide', question: '레인 #' + A.no + ' ' + A.name + ': 계약에 합의할까요?', options: ['합의', '고칠 것이 있다'], why: null, createdAt: Date.now() - 6 * 60000, state: 'open', auto: false, workspaceKey: A.wsKey, cmds: [], lane: { planId: A.planId, kind: 'agree', rev: A.rev } });
const pwBrowser = async () => {
  const pw = await import('playwright');
  const pwDir = path.join(process.env.LOCALAPPDATA || '', 'ms-playwright');
  const exe = (() => { try { return fs.readdirSync(pwDir).filter((x) => /^chromium-\d+$/.test(x)).sort().reverse().map((x) => path.join(pwDir, x, 'chrome-win64', 'chrome.exe')).find((f) => fs.existsSync(f)); } catch { return null; } })();
  return pw.chromium.launch({ headless: true, ...(exe ? { executablePath: exe } : {}) });
};
const startSim = async () => {
  const Lp = await import('./p59-lib.mjs');
  const { startTsSim } = await import('file:///' + path.join(REPO, 'backend', 'tools', 'ts-sim-proxy.mjs').replace(/\\/g, '/'));
  const sim = startTsSim({ listen: SIM, target: Number(PORT), name: Lp.NAME, login: Lp.LOGIN, keepOrigin: true }); sim.cfg.ip = Lp.LAPTOP_A;
  await sim.ready; return sim;
};
// C7 PC형 휴대폰 목표 시트: 같은 한 줄 + 두드려 펼침, 묻는 기준의 단추 36px
async function sheet() {
  const sim = await startSim(); const browser = await pwBrowser();
  try {
    const L = lanes(); const A = L.find((l) => l.name === '레인 개편');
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
    const chip = await waitFor(() => page.$('[data-role=pp-chip]'), 15000, 500);
    if (!chip) { check('휴대폰 폴더 머리 레인 칩', false, 'pp-chip 없음'); return; }
    await page.click('[data-role=pp-chip][data-ws="' + A.wsKey + '"]'); await sleep(800);
    if (await page.$('[data-action=pp-lane][data-plan="' + A.planId + '"]')) { await page.click('[data-action=pp-lane][data-plan="' + A.planId + '"]'); await sleep(800); }
    const info = () => page.evaluate(() => { const s = document.querySelector('[data-role=pp-sheet]'); if (!s) return null; return Object.fromEntries([...s.querySelectorAll('[data-role=plan-crit]')].map((e) => [e.dataset.crit, { h: Math.round(e.getBoundingClientRect().height), open: e.dataset.open || null, acts: [...e.querySelectorAll('button[data-action]')].map((b) => b.dataset.action), btn: Math.round((e.querySelector('[data-action=crit-ok]') || { getBoundingClientRect: () => ({ height: 0 }) }).getBoundingClientRect().height), roles: [...e.querySelectorAll('[data-role]')].map((x) => x.dataset.role) }])); });
    const g = await info();
    check('C7 휴대폰 시트: 계약 덩이 없음, 묻지 않는 기준은 한 줄(확인 방법 접힘), 묻는 M4.c3만 됐다/안 됐다(36px)·요청 글 줄 안', g && !(await page.$('[data-role=pp-sheet] [data-role=plan-contract]')) && g['M4.c1'].h <= 40 && !g['M4.c1'].roles.includes('plan-crit-check') && g['M4.c3'].acts.join() === 'crit-ok,crit-fail' && g['M4.c3'].btn >= 36 && g['M4.c3'].roles.includes('plan-crit-ready') && !g['M4.c4'].acts.some((a) => /^crit-/.test(a)), g);
    await page.evaluate(() => { const e = document.querySelector('[data-role=pp-sheet] [data-role=pp-crits]'); if (e) e.scrollIntoView({ block: 'start' }); }); await sleep(300);
    await shot(page, 'sheet-crits-390');
    await page.tap('[data-role=pp-sheet] [data-crit="M4.c1"] .mt-plan-ct'); await sleep(400);
    const g2 = await info();
    check('C7 휴대폰: 기준 줄을 두드리면 펼친다(확인 방법·근거 글)', g2['M4.c1'].open === '1' && g2['M4.c1'].roles.includes('plan-crit-check') && g2['M4.c1'].roles.includes('plan-evidence'), g2['M4.c1']);
    await shot(page, 'sheet-open-390');
    const r0 = await rectOf(page, '[data-role=pp-sheet] [data-crit="M4.c3"] [data-action=crit-ok]');
    await page.tap('[data-role=pp-sheet] [data-crit="M4.c3"] [data-action=crit-ok]'); await sleep(80);
    await page.touchscreen.tap(r0.cx, r0.cy); await sleep(700);
    const r1 = await rectOf(page, '[data-role=pp-sheet] [data-crit="M4.c3"] [data-action=crit-ok-confirm]');
    const k0 = await p8(page);
    check('C7 휴대폰: 됐다를 두 번 두드려도 부르지 않고 묻는 줄만, 확인 단추는 첫 단추와 겹치지 않는다, 단추 누름은 줄을 펼치지 않는다', r1 && !overlap(r0, r1) && k0.calls.length === 0 && (await info())['M4.c3'].open === null, { r0, r1, calls: k0.calls });
    await page.tap('[data-role=pp-sheet] [data-crit="M4.c3"] [data-action=crit-ok-confirm]'); await sleep(900);
    const k1 = await p8(page);
    check('C7 휴대폰: 됐다로 확인 → critCheck { id: M4.c3, ok: true }', JSON.stringify(k1.calls[k1.calls.length - 1]) === JSON.stringify([{ op: 'critCheck', id: 'M4.c3', ok: true }]), k1.calls);
    check('C7 휴대폰 시트 페이지 오류 없음', !errs.length, errs);
    await ctx.close();
  } finally { await browser.close(); sim.close && sim.close(); }
}
// C7 휴대폰 간소 페이지: 합의 카드는 보통 결정 카드, 약해진 계약 카드(옛 판)는 바뀐 것·까닭 줄 없이, 레인 카드 무시
async function phone() {
  const sim = await startSim(); const browser = await pwBrowser();
  const Ls = lanes(); const A = Ls.find((l) => l.name === '레인 개편'); const w2 = sess('w2');
  const routeCard = (d) => ({ id: d.id, kind: d.kind, sessionId: d.sessionId, name: d.name, question: d.question, options: d.options || [], why: d.why || null, createdAt: d.createdAt, deferred: false, wakeAt: null, ...(d.guard ? { guard: { scope: d.guard.scope, planId: d.guard.planId, no: d.guard.no, name: d.guard.name, why: d.guard.why, changes: d.guard.changes, open: d.guard.open, at: d.guard.at } } : {}), ...(d.lane ? { lane: { planId: d.lane.planId, kind: d.lane.kind } } : {}) });
  const cards = [agreeCard(A, w2), weakCard(A), { ...weakCard(A), id: 95103, guard: { ...weakCard(A).guard, why: 'orphan', changes: undefined } }].map(routeCard);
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
      const sent = [];
      await pg.exposeFunction('__p511sent', (m, p) => { sent.push({ m, p }); });
      await pg.evaluate(() => { const api = window.__mt.api; const orig = api.call.bind(api); api.call = (m, p, o) => { if (p && p.id >= 95000) { window.__p511sent(m, p); return Promise.resolve({ ok: true }); } return orig(m, p, o); }; });
      await pg.evaluate((cs) => window.__mt.api.emit('phone.cards', { cards: cs }), cards); await sleep(800);
      const got = await pg.evaluate(() => [...document.querySelectorAll('[data-role=mp-todo]')].map((e) => ({ id: e.dataset.id, why: e.dataset.why || null, lk: e.dataset.laneKind || null, q: (e.querySelector('.mt-mp-q') || {}).textContent, text: e.textContent, acts: [...e.querySelectorAll('button')].map((b) => b.dataset.action || b.textContent), changes: !!e.querySelector('[data-role=mp-lane-changes]'), w: Math.round(e.getBoundingClientRect().right) })));
      const vw = await pg.evaluate(() => innerWidth);
      const ag = got.find((c) => c.id === '95101'), wk = got.find((c) => c.id === '95102'), orp = got.find((c) => c.id === '95103');
      check('[' + w + '] C7 휴대폰 합의 카드: 꾸밈 없는 결정 카드(보기 둘이 답 단추)', ag && !ag.lk && ag.acts.filter((a) => a === 'mp-todo-answer').length === 2 && ag.w <= vw, ag);
      check('[' + w + '] C7 휴대폰 약해진 계약 카드(옛 판): 레인 이름만, 바뀐 것·"계약" 글 없음, 무시 단추', wk && /레인 #\d+ 레인 개편/.test(wk.q) && !/계약|약해/.test(wk.text) && !wk.changes && !wk.why && wk.acts.includes('mp-todo-ignore') && wk.w <= vw, wk);
      check('[' + w + '] 아는 까닭(관리자 없음) 레인 카드는 그대로 창 사전 물음', orp && orp.why === 'orphan' && /관리자가 없습니다/.test(orp.q), orp);
      check('[' + w + '] 페이지 오류 없음', !errs.length, errs);
      await shot(pg, 'phone-cards-' + w, { fullPage: true });
      if (w === 390) {
        await pg.click('[data-role=mp-todo][data-id="95102"] [data-action=mp-todo-ignore]'); await sleep(600);
        check('[390] 레인 카드 무시 → decision.ignore { id }', sent.some((s) => s.m === 'decision.ignore' && s.p.id === 95102), sent);
      }
      await ctx.close();
    }
  } finally { await browser.close(); sim.close && sim.close(); }
}
// C6 흉내 없이(옛 판 꼴의 병합 표만 흉내): 고치기 전 빌드와 견줄 그림. 언제 글(rev·체크한 때)은 둘 다 감춘다
async function plain() {
  const appDist = path.join(REPO, 'app', 'dist'), kept = appDist + '-p511after';
  if (DIST === 'before') {
    const old = process.env.P511_OLD_DIST; if (!old || !fs.existsSync(path.join(old, 'index.html'))) throw new Error('P511_OLD_DIST=<옛 빌드 app/dist>');
    fs.renameSync(appDist, kept); fs.cpSync(old, appDist, { recursive: true });
  }
  const { app, page } = await openWin().catch((e) => { if (DIST === 'before') { fs.rmSync(appDist, { recursive: true, force: true }); fs.renameSync(kept, appDist); } throw e; });
  try {
    const L = lanes(); const kb = wsKey(FOLDERS[1]), kc = wsKey(FOLDERS[2]), ka = wsKey(FOLDERS[0]);
    call('settings.set', { key: 'language', value: 'ko' }); await sleep(900);
    await page.evaluate((k) => window.__mt.getState().fitWorkspace(k), kb); await sleep(1000);
    await shot(page, 'c6-chips-' + DIST, { clip: await headBox(page, kb) });
    await page.evaluate((k) => window.__mt.getState().fitWorkspace(k), kc); await sleep(1000);
    await shot(page, 'c6-nolane-' + DIST, { clip: await headBox(page, kc) });
    await openPanel(page, kb, L.find((l) => l.name === '배송').planId);
    await page.evaluate(() => { const p = document.querySelector('[data-role=plan-panel]'); p.style.left = '40px'; p.style.top = '60px'; p.style.maxHeight = '900px'; const r = document.querySelector('[data-role=plan-rev]'); if (r) r.style.display = 'none'; document.querySelectorAll('[data-role=plan-item-done]').forEach((e) => { e.style.visibility = 'hidden'; }); }); await sleep(300);
    await shot(page, 'c6-panel-' + DIST, { clip: await panelBox(page) });
    await page.evaluate(() => { const b = document.querySelector('[data-action=plan-close]'); if (b) b.click(); });
    await page.click('[data-role=decisions]'); await sleep(800);
    await page.evaluate(() => document.querySelectorAll('.mt-dc-row .mt-dc-when, .mt-dc-row time').forEach((e) => { e.style.visibility = 'hidden'; }));
    const dd = await page.evaluate(() => { const e = document.querySelector('.mt-dc-list'); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; });
    await shot(page, 'c6-todo-' + DIST, dd ? { clip: dd } : {});
    await page.keyboard.press('Escape'); await sleep(300);
    // 옛 판 꼴의 병합 표(review 칸 없음): 흉내 configs만
    await page.evaluate((cfg) => { const api = window.__mt.api; const o = api.call.bind(api); api.call = async (m, p) => (m === 'merger.configs' ? JSON.parse(JSON.stringify(cfg)) : o(m, p)); }, { workspaces: repoRows(ka, kb).workspaces.map(({ review, model, effort, ...r }) => r) });
    await openSettings(page, 'bots');
    await page.click('[data-bot=merge] [data-action=bot-repos]').catch(() => {}); await sleep(500);
    await page.evaluate(() => { document.querySelectorAll('[data-role=bot-status]').forEach((e) => { e.style.visibility = 'hidden'; }); const e = document.querySelector('[data-role=merge-repos]'); e.scrollIntoView({ block: 'start' }); }); await sleep(300);
    const box = await page.evaluate(() => { const r = document.querySelector('[data-role=merge-repos]').getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; });
    await page.screenshot({ path: path.join(OUT, 'c6-repos-' + DIST + '.png'), clip: box }); log('그림 c6-repos-' + DIST + '.png');
    await closeSettings(page);
  } finally { await closeApp(app); if (DIST === 'before') { await sleep(1500); fs.rmSync(appDist, { recursive: true, force: true }); fs.renameSync(kept, appDist); } }
}
async function cmp() {
  const browser = await pwBrowser();
  try {
    const page = await browser.newPage();
    const out = {};
    for (const n of ['c6-chips', 'c6-nolane', 'c6-panel', 'c6-todo', 'c6-repos']) {
      const a = path.join(OUT, n + '-before.png'), b = path.join(OUT, n + '-after.png');
      if (!fs.existsSync(a) || !fs.existsSync(b)) { out[n] = 'missing'; check('C6 ' + n + ' 전·후 그림이 있다', false, n); continue; }
      const r = await page.evaluate(async ([da, db]) => {
        const load = (src) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });
        const [ia, ib] = await Promise.all([load(da), load(db)]);
        if (ia.width !== ib.width || ia.height !== ib.height) return { size: [ia.width, ia.height, ib.width, ib.height] };
        const c = (i) => { const cv = document.createElement('canvas'); cv.width = i.width; cv.height = i.height; const x = cv.getContext('2d'); x.drawImage(i, 0, 0); return x.getImageData(0, 0, i.width, i.height).data; };
        const pa = c(ia), pb = c(ib); let d = 0, inner = 0; const W = ia.width, Hh = ia.height;
        for (let i = 0; i < pa.length; i += 4) if (pa[i] !== pb[i] || pa[i + 1] !== pb[i + 1] || pa[i + 2] !== pb[i + 2]) { d++; const x = (i / 4) % W, y = Math.floor(i / 4 / W); if (x >= 8 && y >= 8 && x < W - 8 && y < Hh - 8) inner++; }
        return { diff: d, inner, w: W, h: Hh };
      }, ['data:image/png;base64,' + fs.readFileSync(a).toString('base64'), 'data:image/png;base64,' + fs.readFileSync(b).toString('base64')]);
      out[n] = r;
      check('C6 ' + n + ': 고치기 전 빌드(7f5e33e4)와 픽셀이 같다' + (n === 'c6-panel' ? '(판 안쪽: 가장자리 8px 밖은 캔버스)' : ''), n === 'c6-panel' ? r.inner === 0 : r.diff === 0, r);
    }
    fs.writeFileSync(path.join(OUT, 'c6-compare.json'), JSON.stringify(out, null, 1));
  } finally { await browser.close(); }
}
// 실시험(P509·P510이 dev에 들어간 뒤): 흉내 없이 판의 merger.configs·merger.config.set·설정 표로
async function real() {
  const ka = wsKey(FOLDERS[0]);
  const rows = call('merger.configs').workspaces;
  const was = !!(rows.find((r) => r.workspace === ka) || {}).review; // 앞 돌림이 남긴 값에서 뒤집는다
  check('실시험 merger.configs 줄에 review·model·effort(P510 약속)', rows.length && rows.every((r) => 'review' in r && 'model' in r && 'effort' in r), rows.map((r) => ({ ws: r.workspace, review: r.review, model: r.model, effort: r.effort })));
  const { app, page } = await openWin();
  try {
    call('settings.set', { key: 'language', value: 'ko' }); await sleep(900);
    await openSettings(page, 'bots');
    const bots = await page.evaluate(() => [...document.querySelectorAll('[data-bot]')].map((b) => b.dataset.bot));
    check('실시험 설정 › 봇: 병합 봇·할 일 정리 봇만(판 표에 검증 봇 줄 없음)', bots.join() === 'merge,todoTidy', bots);
    await page.click('[data-bot=merge] [data-action=bot-repos]'); await sleep(600);
    const sel = '[data-role=merge-review-row][data-ws="' + ka + '"]';
    check('실시험 저장소 줄 아래 병합 전 확인·모델·노력과 안내 줄', !!(await page.$(sel + ' [data-field=merge-review]')) && !!(await page.$('[data-role=merge-review-note]')));
    await page.click(sel + ' [data-field=merge-review]'); await sleep(900);
    const opts = await page.$$eval(sel + ' [data-field=merge-effort] option', (o) => o.map((x) => x.value));
    await page.selectOption(sel + ' [data-field=merge-effort]', opts.includes('xhigh') ? 'xhigh' : opts[1]); await sleep(900);
    const mj = JSON.parse(fs.readFileSync(path.join(FOLDERS[0], '.atrium', 'merge.json'), 'utf8'));
    check('실시험 병합 전 확인 뒤집기·노력 → 그 저장소의 .atrium/merge.json(빈 칸·기본값은 쓰지 않는다)', !!mj.review === !was && mj.effort === (opts.includes('xhigh') ? 'xhigh' : opts[1]), mj);
    await page.screenshot({ path: path.join(OUT, 'real-bots.png'), clip: await modalClip(page) }); log('그림 real-bots.png');
    await page.click(sel + ' [data-field=merge-review]'); await sleep(600);
    await page.selectOption(sel + ' [data-field=merge-effort]', ''); await sleep(600);
    const mj2 = JSON.parse(fs.readFileSync(path.join(FOLDERS[0], '.atrium', 'merge.json'), 'utf8'));
    check('실시험 다시 뒤집기·빈 노력 → 처음 값·effort 없음(병합 봇 설정 따름)', !!mj2.review === was && (mj2.effort == null), { was, mj2 });
    await closeSettings(page);
  } finally { await closeApp(app); }
}
async function stop() {
  for (const n of call('session.list').map((s) => s.name)) try { log(atrium('kill', n, '--yes')); } catch (e) { log('kill ' + n + ' ' + e.message.slice(0, 100)); }
  try { log(atrium('terminal', 'stop', '--yes')); } catch (e) { log(e.message.slice(0, 200)); }
  try { log(atrium('backend', 'stop')); } catch (e) { log(e.message.slice(0, 200)); }
}
try {
  if (WHAT === 'setup') await setup(); else if (WHAT === 'shots') await shots(); else if (WHAT === 'check') await checks(); else if (WHAT === 'sheet') await sheet(); else if (WHAT === 'phone') await phone(); else if (WHAT === 'plain') await plain(); else if (WHAT === 'cmp') await cmp(); else if (WHAT === 'real') await real(); else if (WHAT === 'stop') await stop();
} catch (e) { check('예외 없음', false, e.stack); }
fs.writeFileSync(path.join(OUT, 'results-' + WHAT + (DIST === 'before' ? '-before' : '') + '.json'), JSON.stringify(results, null, 1));
const fails = results.filter((r) => !r.ok);
log(WHAT + ' 끝: ' + (results.length - fails.length) + '/' + results.length);
process.exit(fails.length ? 1 : 0);
