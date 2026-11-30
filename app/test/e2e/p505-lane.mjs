// P505 창 시험: 레인 계약 덩이(하지 않는 것·제약·가정·끝내는 때·합의), 마일스톤 기준 줄(네 상태·확인 방법·근거·스스로 확인·사람 몫 됐다/안 됐다),
//   머리 "기준 p/n", 끝내기 확인(confirm: true), 까닭을 적고 닫은 마일스톤, 할 일 목록의 세 카드(사람 기준·합의·약해진 계약), 보드가 쓴 바뀜 줄과 기록 다시 읽기,
//   휴대폰(간소 페이지의 합의·약해진 계약 카드, PC형 휴대폰 목표 시트의 기준 줄), 새 칸 없는 레인의 전·후 그림.
// 판: 따로 띄운 개발용 판(atrium-dev-p505, 48155, backend/.dev)만. 창의 원격 디버깅 포트 9655. 한 번에 한 창.
// P503(계약 칸·연산)이 아직 dev에 없어 새 칸·연산·카드는 페이지 안 흉내로 넣는다(P502 방식): api.call의 plan.* 답의 문서에 흉내 칸을 덧붙이고,
//   새 연산(boundVeto·boundUnveto·critCheck·기준 snooze·confirm 붙은 msDone)은 부른 인자를 적고 흉내 칸을 바꾼 뒤 답을 만든다. 카드는 decision.changed·phone.cards emit.
// 실행(워크트리 뿌리): node app/test/e2e/p505-lane.mjs <setup|shots|plain|phone|stop> [round]   결과는 experiments/p505/<round>/(저장소 밖).
//   plain: 흉내 없이 찍는다(새 칸 없는 레인. P505_DIST=before P505_OLD_DIST=<옛 빌드 app/dist>면 고치기 전 빌드로).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const WHAT = process.argv[2] || 'shots';
const TAG = process.argv[3] || 'r1';
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev');
const OUT = path.join(REPO, 'experiments', 'p505', TAG);
const BOARD = 'atrium-dev-p505', PORT = '48155', DEBUG = '9655';
const FOLDERS = ['C:\\Workspace\\mtask-p505-a', 'C:\\Workspace\\mtask-p505-b'];
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_|CLAUDECODE$|CLAUDE_CODE_)/.test(k)) delete process.env[k];
process.env.MT_E2E_OUT = path.relative(path.join(REPO, 'experiments'), OUT);
const ENV = {
  ATRIUM_TERMINAL_SESSION: BOARD, ATRIUM_HERDR_SESSION: BOARD, ATRIUM_PORT: PORT,
  ATRIUM_DATA_DIR: path.join(DEV, 'data'), ATRIUM_APP_USERDATA: path.join(DEV, 'app'),
  ATRIUM_CLAUDE_PROJECTS: path.join(DEV, 'p505', 'convos'), ATRIUM_CLAUDE_DESKTOP: 'none', ATRIUM_TEST_PREFIX: 'p505-none-',
  ATRIUM_TAILSCALE: path.join(REPO, 'app', 'test', 'e2e', 'p49-fake-tailscale.mjs'), P49_FAKE_TS_PORT: PORT,
};
const SIM = 48455;
{ const { NAME } = await import('./p59-lib.mjs'); ENV.ATRIUM_WEB_HOSTS = `${NAME}:${SIM},localhost:${SIM}`; }
Object.assign(process.env, ENV);
fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(ENV.ATRIUM_CLAUDE_PROJECTS, { recursive: true });
const { logger, sleep, launch, closeApp } = await import('./harness.mjs');
const { assertTestBoard } = await import('./p9-guard.mjs');
assertTestBoard(ENV, { root: DEV });

const log = logger(`p505-${WHAT}-${TAG}`);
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
  fs.mkdirSync(path.join(FOLDERS[0], 'logs'), { recursive: true }); fs.writeFileSync(path.join(FOLDERS[0], 'logs', 'fill-check.txt'), 'p505 근거 파일\n'); // 있는 근거 파일(PC에서 열기). logs/missing.txt는 없다
  log(atrium('backend', 'start'));
  for (const [n, f] of [['w1', 0], ['w2', 0], ['sh3', 1]]) if (!sess(n)) log(atrium('spawn', FOLDERS[f], '--name', n, '--kind', 'shell'));
  await waitFor(() => wsKey(FOLDERS[0]) && wsKey(FOLDERS[1]), 60000);
  const ka = wsKey(FOLDERS[0]), kb = wsKey(FOLDERS[1]);
  for (const [n, d, k] of [['수집', docA(), ka], ['결제', docB(), ka], ['배송', docOld(), kb], ['사진', docLong(), kb]])
    if (!lanes().find((l) => l.name === n)) log(JSON.stringify(call('plan.import', { workspace: k, new: n, doc: JSON.stringify(d) })).slice(0, 200));
  log(lanes().map((l) => `#${l.no} ${l.name} ${l.status} ${l.wsKey}`).join('\n'));
}

// 흉내 칸: planId → { doc: { bounds, stop, agreed, ms: { 코드: { criteria, closedWhy } } }, work, log }
function fakesFor(L, owner) {
  const by = (n) => L.find((l) => l.name === n);
  const A = by('수집'), B = by('결제'), D = by('사진');
  const now = Date.now(), m = 60000;
  const crit = (id, text, check, state, extra = {}) => ({ id, text, check, who: 'head', state, evidence: [], by: null, at: null, self: false, note: null, ...extra });
  const LONGB = '옛 보관함의 폴더 이름과 날짜 규칙을 바꾸지 않는다. 가족이 쓰는 앨범 공유 주소도 그대로 둔다(바꾸면 모두에게 다시 알려야 한다)';
  return {
    [A.planId]: {
      owner,
      doc: {
        bounds: [
          { id: 'b1', kind: 'out', text: '센서 펌웨어는 고치지 않는다', why: '제조사 몫', vetoed: null },
          { id: 'b2', kind: 'out', text: '물 주는 장치는 건드리지 않는다', why: null, vetoed: null },
          { id: 'b3', kind: 'must', text: '기록 표의 옛 열 이름은 그대로', why: '다른 표가 읽는다', vetoed: null },
          { id: 'b6', kind: 'must', text: '센서 값이 하루 넘게 안 들어오면 바로 멈추고 묻는다', why: null, vetoed: null },
          { id: 'b4', kind: 'assumed', text: '온실 PC는 밤에도 켜져 있다', why: '전기 요금 표에서 본 사용량', vetoed: null },
          { id: 'b5', kind: 'assumed', text: '센서는 10분마다 값을 보낸다', why: '설명서', vetoed: { at: now - 40 * m, note: '실제로는 30분마다 보낸다' } },
        ],
        stop: '일주일 동안 기록 표가 빈 칸 없이 저절로 채워지면 이 레인은 끝난다',
        agreed: null,
        ms: {
          M1: { closedWhy: { why: '센서 교체가 늦어져 마지막 기준은 다음 단계에서 본다', open: ['M1.c2'], by: 'lead', at: now - 120 * m }, criteria: [
            crit('M1.c1', '센서 값이 표에 들어온다', '표의 오늘 줄', 'pass', { by: 'lead', at: now - 130 * m, self: true }),
            crit('M1.c2', '새 센서도 같은 형식으로 보낸다', '새 센서 값 한 줄', 'open')] },
          M2: { criteria: [
            crit('M2.c1', '하루 동안 빈 칸 없이 채워진다', '어제 줄에 빈 칸 0', 'pass', { by: 'lead', at: now - 20 * m, self: true, evidence: [{ kind: 'file', ref: '.atrium/records/w1-u505a/report.md', note: '어제 표 요약' }, { kind: 'file', ref: 'logs/fill-check.txt', note: null }, { kind: 'file', ref: 'logs/missing.txt', note: '지운 파일' }] }),
            crit('M2.c2', '빠진 값이 생기면 알림이 간다', '센서 하나를 끄고 알림이 오는지', 'fail', { by: 'w2', at: now - 15 * m, note: '알림이 두 번 갔다', evidence: [{ kind: 'unit', ref: 'u505b', note: null }, { kind: 'unit', ref: 'u505gone', note: null }] }),
            crit('M2.c3', '하루 요약 줄이 맞다', '요약 줄과 표의 수가 같다', 'blocked', { by: 'lead', at: now - 10 * m, note: '요약 줄 형식이 아직 없다' }),
            crit('M2.c4', '온실에서 보는 화면이 읽기 쉽다', '휴대폰으로 열어 본다', 'open', { who: 'user', ready: { at: now - 5 * m, by: 'lead', note: null } }), // P508: 확인 요청이 온 사람 기준만 단추
            crit('M2.c5', '일주일치 기록이 쌓인다', '7일 뒤 표', 'open')] },
        },
      },
      work: { 'M2.1': { state: 'reported', unitId: 'u505b', to: 'w2', at: now - 15 * m, units: [{ unitId: 'u505b', to: 'w2', state: 'reported', at: now - 15 * m }] } },
      log: [{ id: 990001, at: now - 3 * m, by: 'board', via: 'agent', op: 'wake', ref: null, summary: '보드가 깨움: @lead, 바뀜 4', rev: 0, manager: null },
        { id: 990002, at: now - 2 * m, by: 'board', via: 'agent', op: 'wake', ref: null, summary: '보드가 재촉함: @lead', rev: 0, manager: null },
        { id: 990003, at: now - 1 * m, by: 'lead', via: 'agent', op: 'crit', ref: 'M2.c3', summary: 'M2.c3 막힘', rev: 0, manager: true }],
    },
    [B.planId]: {
      doc: { bounds: [{ id: 'b1', kind: 'must', text: '카드 번호는 알림에 넣지 않는다', why: '개인정보', vetoed: null }], stop: null, agreed: { at: now - 180 * m, by: 'user', rev: 3 },
        ms: { M1: { criteria: [crit('M1.c1', '알림 글이 정해졌다', '글 초안', 'pass', { by: 'lead', at: now - 50 * m }), crit('M1.c2', '보낼 곳이 정해졌다', '설정 파일', 'pass', { by: 'lead', at: now - 40 * m })] } } },
    },
    [D.planId]: {
      doc: { bounds: [
        { id: 'b1', kind: 'out', text: LONGB, why: '가족이 쓰는 주소다. 바꾸면 모두에게 다시 알려야 하고, 옛 주소로 들어오는 사람이 사진을 못 본다', vetoed: null },
        { id: 'b2', kind: 'out', text: '동영상은 이번에 옮기지 않는다', why: '용량이 커서 다음 단계', vetoed: null },
        { id: 'b3', kind: 'must', text: '원본 파일의 찍은 날짜(EXIF)를 지우지 않는다', why: '날짜순 보기가 그것을 쓴다', vetoed: null },
        { id: 'b4', kind: 'must', text: '옮기는 동안에도 옛 보관함은 읽기 전용으로 열려 있다', why: null, vetoed: null },
        { id: 'b5', kind: 'assumed', text: '새 보관함의 용량은 2TB로 넉넉하다', why: '요금제 표', vetoed: null },
        { id: 'b6', kind: 'assumed', text: '같은 사진이 두 번 들어 있으면 하나만 옮겨도 된다', why: '가족이 말함', vetoed: null },
        { id: 'b7', kind: 'assumed', text: LONGB + ' 그리고 이 문장은 아주 길어서 판의 폭을 넘어 여러 줄로 내려가야 한다', why: '길게 쓴 가정이 잘리지 않는지 본다', vetoed: { at: now - 5 * m, note: LONGB } },
      ], stop: '모든 사진이 새 보관함에서 날짜순으로 보이고 사진 수가 옛 보관함과 같으면 이 레인은 끝난다. 그 뒤 옛 보관함은 읽기 전용으로 두고 더 옮기지 않는다', agreed: null, ms: {} },
    },
  };
}
// 페이지에 흉내를 건다
async function installFakes(page, fakes) {
  await page.evaluate((fk) => {
    const api = window.__mt.api;
    window.__p505 = { fakes: fk, calls: [], nav: [], recs: [], loads: 0 };
    if (!api.__p505orig) api.__p505orig = api.call.bind(api);
    const NEW = ['boundVeto', 'boundUnveto', 'critCheck'];
    const crits = (f, code) => (f.doc.ms[code] && f.doc.ms[code].criteria) || [];
    const userCrits = (f, doc) => { const m = doc && doc.milestones.find((x) => x.code === doc.focus); if (!m) return []; return crits(f, m.code).filter((c) => c.who === 'user' && c.state === 'open' && c.ready).map((c) => ({ id: c.id, text: c.text, check: c.check, ms: m.code, msTitle: m.title, ready: c.ready, snoozeUntil: c.snoozeUntil || null, snoozed: !!(c.snoozeUntil && c.snoozeUntil > Date.now()) })); };
    const add = (v) => {
      const f = v && v.planId != null ? window.__p505.fakes[v.planId] : null;
      if (!f) return v;
      if (v.doc) { v.doc = { ...v.doc, bounds: f.doc.bounds, stop: f.doc.stop, agreed: f.doc.agreed, milestones: v.doc.milestones.map((m) => ({ ...m, ...(f.doc.ms[m.code] ? { criteria: f.doc.ms[m.code].criteria, ...(f.doc.ms[m.code].closedWhy && m.state === 'done' ? { closedWhy: f.doc.ms[m.code].closedWhy } : {}) } : {}) })) }; v.userCriteria = userCrits(f, v.doc); }
      if (f.work) v.work = f.work;
      if (f.owner) v.owner = f.owner;
      if (Array.isArray(v.log) && f.log) v.log = [...f.log.slice().reverse(), ...v.log].sort((a, b) => b.at - a.at);
      return v;
    };
    const fail = (code) => Object.assign(new Error(code), { code });
    api.call = async (m, p) => {
      if (m === 'records.read') { window.__p505.recs.push(p); return { unitId: p.unit, session: 'w1', spec: 'p505 흉내 기록', files: [{ name: p.file || 'report.md' }], doc: { name: p.file || 'report.md', path: 'C:/fake/' + (p.file || 'report.md'), text: '# 흉내 기록\n\n어제 표 요약' } }; }
      if ((m === 'decision.ignore' || m === 'decision.raise' || m === 'decision.answer') && p && p.id >= 95000) { window.__p505.calls.push({ m, p }); return { ok: true }; }
      if (m === 'plan.op' && p && window.__p505.fakes[p.planId]) {
        const f = window.__p505.fakes[p.planId];
        const ops = p.ops || [];
        const all = () => Object.values(f.doc.ms).flatMap((x) => x.criteria || []);
        const mine = ops.filter((o) => NEW.includes(o.op) || (o.op === 'snooze' && /\.c\d+$/.test(o.id || '')) || (o.op === 'msDone' && crits(f, o.code).length));
        if (mine.length) {
          window.__p505.calls.push({ m, p: JSON.parse(JSON.stringify(p)) });
          await new Promise((r) => setTimeout(r, 300)); // 판이 답하는 동안 Enter를 거듭 눌러 보는 틈
          for (const o of mine) {
            if (o.op === 'boundVeto') { const b = f.doc.bounds.find((x) => x.id === o.id); b.vetoed = { at: Date.now(), note: o.note || null }; }
            if (o.op === 'boundUnveto') { const b = f.doc.bounds.find((x) => x.id === o.id); b.vetoed = null; }
            if (o.op === 'critCheck') { const c = all().find((x) => x.id === o.id); if (!c || c.who !== 'user') throw fail('bad_request'); c.state = o.ok ? 'pass' : 'fail'; c.by = 'user'; c.at = Date.now(); c.note = o.note || null; }
            if (o.op === 'snooze') { const c = all().find((x) => x.id === o.id); c.snoozeUntil = o.until; }
            if (o.op === 'msDone') { const left = crits(f, o.code).filter((c) => c.state !== 'pass'); if ((left.length || window.__p505.forceOpen) && !o.confirm) throw fail('criteria_open'); if (!o.confirm) await api.__p505orig('plan.op', { planId: p.planId, ops: [{ op: 'msDone', code: o.code }] }); } // confirm은 적기만(판의 레인을 닫지 않는다)
          }
          const rest = ops.filter((o) => !mine.includes(o));
          if (rest.length) await api.__p505orig('plan.op', { ...p, ops: rest });
          const v = add(await api.__p505orig('plan.get', { planId: p.planId, log: 0 }));
          return { ok: true, plan: v };
        }
      }
      const r = await api.__p505orig(m, p);
      if (m === 'plan.get') { window.__p505.loads++; add(r); } else if (m === 'plan.list' && r && r.plans) r.plans.forEach((row) => { const f = window.__p505.fakes[row.planId]; if (f) { if (f.work) row.work = f.work; if (f.owner) row.owner = f.owner; const d = row.doc; row.userCriteria = (() => { const raw = { milestones: [], focus: row.summary && row.summary.focus && row.summary.focus.code }; const ms = f.doc.ms[raw.focus]; return ms ? (ms.criteria || []).filter((c) => c.who === 'user' && c.state === 'open' && c.ready).map((c) => ({ id: c.id, text: c.text, check: c.check, ready: c.ready, ms: raw.focus, msTitle: row.summary.focus.title || '', snoozeUntil: c.snoozeUntil || null })) : []; })(); void d; } }); else if (r && r.plan) add(r.plan);
      return r;
    };
    const st = window.__mt.getState();
    const nav = st.navigateTo; st.navigateTo = (id, o) => { window.__p505.nav.push(id); return nav && nav(id, o); };
  }, fakes);
  await page.evaluate(async () => { const api = window.__mt.api; const r = await api.call('plan.list', { all: true }); for (const l of r.plans) { const v = await api.call('plan.get', { planId: l.planId, log: 0 }); api.emit('plan.changed', v); } });
  await sleep(500);
}
const cardsFor = (L, w2) => { const by = (n) => L.find((l) => l.name === n); const now = Date.now(); const A = by('수집');
  return [
    { id: 95101, sessionId: w2.sessionId, name: 'w2', kind: 'decide', question: `레인 #${A.no} 수집: 계약에 합의할까요? 하지 않는 것 2, 제약 1, 가정 2, 첫 마일스톤 기준 5`, options: ['합의', '고칠 것이 있다'], why: '합의 전에도 레인은 진행합니다', createdAt: now - 6 * 60000, state: 'open', auto: false, workspaceKey: A.wsKey, cmds: [], lane: { planId: A.planId, kind: 'agree' } },
    { id: 95102, sessionId: '@lane', name: '@lane', question: '', options: [], why: null, createdAt: now - 3 * 60000, state: 'open', auto: false, kind: 'guard', workspaceKey: A.wsKey, cmds: [],
      guard: { scope: 'lane', planId: A.planId, no: A.no, name: A.name, why: 'weakened', open: true, at: now - 3 * 60000, changes: [{ what: 'crit', text: 'M2.c6 지움: 알림 글이 한국어다', why: 'M2.c2와 겹친다' }, { what: 'stop', text: '"일주일 동안 빈 칸 없음" → "사흘 동안 빈 칸 없음"', why: '' }, { what: 'import', text: '가져오기로 기준 1개가 빠졌다', why: '설계안을 새로 가져옴' }, { what: 'goal', text: '"하루 기록" → "주간 기록"', why: '사람과 이야기함' }] } },
  ]; };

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
  else { await page.click(`.mt-region[data-ws="${ka}"] [data-role=plan-chip-fold]`); await sleep(400); await page.click(`[data-action=plan-lane-open][data-plan="${planId}"]`); }
  await sleep(1000);
}
// 판을 위로 굴려 한 요소를 보이고 판 그림(판이 화면보다 길면 그 자리)
const into = (page, sel) => page.evaluate((s) => { const e = document.querySelector(s); if (e) e.scrollIntoView({ block: 'center' }); return !!e; }, sel);
const calls = (page) => page.evaluate(() => window.__p505.calls.map((c) => c.p.ops || c.p));
const step = (page, code) => page.click(`[data-role=plan-panel] [data-action=plan-step][data-ms="${code}"]`).then(() => sleep(400));

async function shots() {
  const { app, page } = await openWin();
  try {
    const L = lanes(); const by = (n) => L.find((l) => l.name === n);
    const ka = wsKey(FOLDERS[0]), kb = wsKey(FOLDERS[1]);
    const w2 = sess('w2');
    const owner = { sessionId: w2.sessionId, name: 'w2', open: true };
    const A = by('수집');
    for (const lang of ['ko', 'en']) {
      call('settings.set', { key: 'language', value: lang }); await sleep(900);
      await installFakes(page, fakesFor(L, owner));
      await openPanel(page, ka, A.planId);
      // C1 계약 덩이
      const ct = await page.evaluate(() => { const c = document.querySelector('[data-role=plan-panel] [data-role=plan-contract]'); if (!c) return null; return {
        groups: [...c.querySelectorAll('[data-role=plan-bounds]')].map((g) => g.dataset.kind + ':' + g.querySelectorAll('[data-role=plan-bound]').length), stop: (c.querySelector('[data-role=plan-stop]') || {}).textContent || null,
        agreed: c.querySelector('[data-role=plan-agreed]').dataset.state, agreedText: c.querySelector('[data-role=plan-agreed]').textContent, agreedColor: getComputedStyle(c.querySelector('[data-role=plan-agreed]')).color,
        vetoed: [...c.querySelectorAll('[data-role=plan-bound][data-vetoed]')].map((b) => ({ id: b.dataset.bound, strike: getComputedStyle(b.querySelector('.mt-plan-bt')).textDecorationLine, note: (b.querySelector('[data-role=plan-bound-veto]') || {}).textContent, acts: [...b.querySelectorAll('button')].map((x) => x.dataset.action) })),
        vetoBtns: [...c.querySelectorAll('[data-action=bound-veto]')].map((b) => b.closest('[data-role=plan-bound]').dataset.bound), afterGoal: c.previousElementSibling && c.previousElementSibling.dataset.role }; });
      check(`[${lang}] C1 계약 덩이: 갈래 셋(하지 않는 것 2·제약 2·가정 2), 끝내는 때, 목표 문장 바로 아래`, ct && ct.groups.join() === 'out:2,must:2,assumed:2' && ct.stop && ct.afterGoal === 'plan-goal', ct);
      check(`[${lang}] C1 합의 전 표(사람 차례 색)`, ct && ct.agreed === 'not' && ct.agreedColor === 'rgb(255, 224, 61)', ct && [ct.agreedText, ct.agreedColor]);
      check(`[${lang}] C1 거부된 가정: 줄 긋고 메모, 되돌리기 단추. 거부 단추는 거부 안 된 가정에만`, ct && ct.vetoed.length === 1 && ct.vetoed[0].id === 'b5' && ct.vetoed[0].strike === 'line-through' && /30분마다/.test(ct.vetoed[0].note) && ct.vetoed[0].acts.join() === 'bound-unveto' && ct.vetoBtns.join() === 'b4', ct);
      await shot(page, `c1-contract-${lang}`, { clip: await panelBox(page) });
      // C3 기준 줄
      const cr = await page.evaluate(() => [...document.querySelectorAll('[data-role=plan-panel] [data-role=plan-crit]')].map((e) => ({ id: e.dataset.crit, state: e.dataset.state, who: e.dataset.who, self: !!e.querySelector('[data-role=plan-crit-self]'), check: (e.querySelector('[data-role=plan-crit-check]') || {}).textContent || null,
        mark: getComputedStyle(e.querySelector('[data-role=plan-crit-state]')).color, border: getComputedStyle(e).borderTopColor, bg: getComputedStyle(e).backgroundColor, acts: [...e.querySelectorAll('button[data-action]')].map((b) => b.dataset.action),
        ev: [...e.querySelectorAll('[data-role=plan-evidence]')].map((x) => x.dataset.kind + ':' + x.dataset.act), missing: [...e.querySelectorAll('[data-role=plan-evidence]')].map((x) => x.dataset.missing || ''), by: (e.querySelector('[data-role=plan-crit-by]') || {}).textContent || null })));
      const C = Object.fromEntries(cr.map((r) => [r.id, r]));
      const pos = await page.evaluate(() => { const c = document.querySelector('[data-role=plan-panel] [data-role=plan-crits]'); const i = document.querySelector('[data-role=plan-panel] [data-role=plan-items]'); return c && i ? c.compareDocumentPosition(i) & Node.DOCUMENT_POSITION_FOLLOWING : 0; });
      check(`[${lang}] C3 기준 줄 다섯(M2): 통과·실패·막힘·열림(사람)·열림, 항목 목록 위`, cr.map((r) => r.state).join() === 'pass,fail,blocked,open,open' && pos > 0, cr.map((r) => r.id + ':' + r.state));
      const DIM = C['M2.c5'].mark;
      check(`[${lang}] C3 색: 통과 녹색(흐리지 않음)·실패 문제 색·사람 몫 열림만 사람 차례 색·막힘·열림은 보조 글색·바탕 채움 없음`, C['M2.c1'].mark === 'rgb(103, 194, 122)' && C['M2.c2'].mark === 'rgb(224, 96, 122)' && C['M2.c4'].mark === 'rgb(255, 224, 61)' && C['M2.c3'].mark === DIM && DIM !== C['M2.c1'].mark && cr.every((r) => r.bg === 'rgba(0, 0, 0, 0)') && cr.filter((r) => r.border !== 'rgba(0, 0, 0, 0)').map((r) => r.id).join() === 'M2.c4', cr.map((r) => r.id + ' ' + r.mark + ' ' + r.border + ' ' + r.bg));
      check(`[${lang}] C3 사람 몫 열린 기준만 됐다/안 됐다 단추와 노랑 테두리`, C['M2.c4'].acts.join() === 'crit-ok,crit-fail' && /255, 224, 61/.test(C['M2.c4'].border), [C['M2.c4'].acts, C['M2.c4'].border]);
      check(`[${lang}] C3 head 기준·통과한 기준에는 단추 없음`, ['M2.c1', 'M2.c2', 'M2.c3', 'M2.c5'].every((id) => !C[id].acts.some((a) => /^crit-/.test(a))), cr.map((r) => r.acts));
      check(`[${lang}] C3 확인 방법, 스스로 확인(c1), 누가·언제`, C['M2.c1'].self && !C['M2.c2'].self && /어제 줄/.test(C['M2.c1'].check) && /@lead/.test(C['M2.c1'].by) && /@w2/.test(C['M2.c2'].by), C['M2.c1']);
      check(`[${lang}] C3 근거 칩: 기록 파일 → 기록 보기, 있는 워크스페이스 파일 → PC에서 열기, 없는 파일 → 흐림(pathStat), 판의 일 → 그 세션, 모르는 일 → 흐림`, C['M2.c1'].ev.join() === 'file:record,file:path,file:none' && C['M2.c2'].ev.join() === 'unit:session,unit:none' && C['M2.c1'].missing.join() === ',,1', [C['M2.c1'].ev, C['M2.c2'].ev]);
      const hc = await page.evaluate(() => { const e = document.querySelector('[data-role=plan-panel] [data-role=plan-ms-crit]'); return e ? { text: e.textContent, pass: e.dataset.pass, total: e.dataset.total, bad: e.classList.contains('bad') } : null; });
      check(`[${lang}] C3 마일스톤 머리 "기준 1/5"(실패가 있어 문제 색)`, hc && hc.pass === '1' && hc.total === '5' && /1\/5/.test(hc.text) && hc.bad, hc);
      await into(page, '[data-role=plan-panel] [data-role=plan-crits]'); await sleep(200);
      await shot(page, `c3-crits-${lang}`, { clip: await panelBox(page) });
      // 사람 몫: 안 됐다 → 메모 입력
      await page.click('[data-role=plan-panel] [data-crit="M2.c4"] [data-action=crit-fail]'); await sleep(300);
      const memo = await page.evaluate(() => !!document.querySelector('[data-crit="M2.c4"] [data-field=crit-fail-note]') && document.activeElement && document.activeElement.dataset.field);
      check(`[${lang}] C3 안 됐다를 누르면 그 줄에 메모 입력(포커스)`, memo === 'crit-fail-note', memo);
      await page.fill('[data-crit="M2.c4"] [data-field=crit-fail-note]', lang === 'ko' ? '글씨가 너무 작다' : 'text too small');
      await into(page, '[data-crit="M2.c4"]'); await sleep(150);
      await shot(page, `c3-user-memo-${lang}`, { clip: await panelBox(page) });
      if (lang === 'ko') {
        // C8: 메모를 쓰는 중에 다시 붙어도($open) 입력과 판 몸통이 그대로
        await page.evaluate(() => window.__mt.api.emit('$open', {})); await sleep(1500);
        const kept = await page.evaluate(() => ({ v: (document.querySelector('[data-crit="M2.c4"] [data-field=crit-fail-note]') || {}).value || null, loading: /불러오는 중/.test(document.querySelector('[data-role=plan-panel]').textContent), contract: !!document.querySelector('[data-role=plan-panel] [data-role=plan-contract]') }));
        check('C8 다시 붙어도($open) 쓰던 메모·계약 덩이·판 몸통이 그대로', kept.v === '글씨가 너무 작다' && !kept.loading && kept.contract, kept);
        const n0 = (await calls(page)).length;
        await page.press('[data-crit="M2.c4"] [data-field=crit-fail-note]', 'Enter'); await page.press('[data-crit="M2.c4"] [data-field=crit-fail-note]', 'Enter').catch(() => {}); await page.press('[data-crit="M2.c4"] [data-field=crit-fail-note]', 'Enter').catch(() => {}); await sleep(900);
        const c1 = await calls(page);
        check('C3 메모 칸에서 Enter를 거듭 눌러도 critCheck는 한 번', c1.length === n0 + 1, { n0, n: c1.length });
        check('C3 안 됐다 + 메모 → plan.op critCheck { id: M2.c4, ok: false, note }', JSON.stringify(c1[c1.length - 1]) === JSON.stringify([{ op: 'critCheck', id: 'M2.c4', ok: false, note: '글씨가 너무 작다' }]), c1);
        const after = await page.evaluate(() => { const e = document.querySelector('[data-role=plan-panel] [data-crit="M2.c4"]'); return { state: e.dataset.state, acts: [...e.querySelectorAll('button[data-action]')].map((b) => b.dataset.action), note: (e.querySelector('[data-role=plan-crit-note]') || {}).textContent }; });
        check('C3 판이 따른다: 실패·메모, 단추 사라짐', after.state === 'fail' && !after.acts.some((a) => /^crit-/.test(a)) && /작다/.test(after.note), after);
        // 가정 거부 → 메모 → boundVeto, 되돌리기 → boundUnveto
        await into(page, '[data-role=plan-contract]');
        await page.click('[data-bound="b4"] [data-action=bound-veto]'); await sleep(300);
        await page.fill('[data-bound="b4"] [data-field=bound-veto-note]', '밤에는 끈다');
        await shot(page, 'c2-veto-memo', { clip: await panelBox(page) });
        const nv = (await calls(page)).length;
        await page.press('[data-bound="b4"] [data-field=bound-veto-note]', 'Enter'); await page.press('[data-bound="b4"] [data-field=bound-veto-note]', 'Enter').catch(() => {}); await page.press('[data-bound="b4"] [data-field=bound-veto-note]', 'Enter').catch(() => {}); await sleep(900);
        const v1 = await calls(page);
        check('C2 거부 메모 칸에서 Enter를 거듭 눌러도 boundVeto는 한 번', v1.length === nv + 1, { nv, n: v1.length });
        const b4 = await page.evaluate(() => { const b = document.querySelector('[data-bound="b4"]'); return { vetoed: b.dataset.vetoed || null, note: (b.querySelector('[data-role=plan-bound-veto]') || {}).textContent || null, acts: [...b.querySelectorAll('button')].map((x) => x.dataset.action) }; });
        check('C2 거부 → plan.op boundVeto { id: b4, note }, 판이 줄 긋고 메모·되돌리기', JSON.stringify(v1[v1.length - 1]) === JSON.stringify([{ op: 'boundVeto', id: 'b4', note: '밤에는 끈다' }]) && b4.vetoed === '1' && /밤에는 끈다/.test(b4.note) && b4.acts.join() === 'bound-unveto', { last: v1[v1.length - 1], b4 });
        await page.click('[data-bound="b4"] [data-action=bound-unveto]'); await sleep(700);
        const v2 = await calls(page);
        const b4b = await page.evaluate(() => { const b = document.querySelector('[data-bound="b4"]'); return { vetoed: b.dataset.vetoed || null, acts: [...b.querySelectorAll('button')].map((x) => x.dataset.action) }; });
        check('C2 되돌리기 → plan.op boundUnveto { id: b4 }, 판이 거부 단추로', JSON.stringify(v2[v2.length - 1]) === JSON.stringify([{ op: 'boundUnveto', id: 'b4' }]) && !b4b.vetoed && b4b.acts.join() === 'bound-veto', { last: v2[v2.length - 1], b4b });
        // 거부 메모 없이(Enter): note 칸이 없다
        await page.click('[data-bound="b4"] [data-action=bound-veto]'); await sleep(200); await page.press('[data-bound="b4"] [data-field=bound-veto-note]', 'Enter'); await sleep(600);
        const v3 = await calls(page);
        check('C2 메모 없이 거부하면 note 칸 없이 { op: boundVeto, id }', JSON.stringify(v3[v3.length - 1]) === JSON.stringify([{ op: 'boundVeto', id: 'b4' }]), v3[v3.length - 1]);
        // 근거 열기: 기록 파일 → 기록 보기(records.read { unit, file })
        await into(page, '[data-crit="M2.c1"]');
        await page.click('[data-crit="M2.c1"] [data-role=plan-evidence][data-act=record]'); await sleep(900);
        const rv = await page.evaluate(() => ({ recs: window.__p505.recs.slice(), view: !!document.querySelector('[data-role=record-view]') }));
        check('C3 근거(기록 파일)를 누르면 기록 보기가 열린다(records.read { unit: u505a, file: report.md })', rv.view && rv.recs.some((r) => r.unit === 'u505a' && r.file === 'report.md'), rv);
        await shot(page, 'c3-evidence-record');
        await page.keyboard.press('Escape'); await sleep(400);
        // 흐린 근거: 눌러도 아무 일 없음, 오류 없음
        const navBefore = await page.evaluate(() => window.__p505.nav.length);
        await page.click('[data-crit="M2.c2"] [data-role=plan-evidence][data-act=none]', { force: true }).catch(() => {}); await sleep(400);
        const dimmed = await page.evaluate(() => { const e = document.querySelector('[data-crit="M2.c2"] [data-role=plan-evidence][data-act=none]'); return { panel: !!document.querySelector('[data-role=plan-panel]'), nav: window.__p505.nav.length, title: e.title, aria: e.getAttribute('aria-disabled'), errToast: [...document.querySelectorAll('.mt-toast')].map((x) => x.textContent).join('|') }; });
        check('C3 열 수 없는 근거는 흐린 단추 + title, 눌러도 오류 없음', dimmed.panel && dimmed.nav === navBefore && dimmed.aria === 'true' && /열 수 없습니다/.test(dimmed.title) && !/못했/.test(dimmed.errToast), dimmed);
        await page.click('[data-crit="M2.c1"] [data-role=plan-evidence][data-missing="1"]', { force: true }).catch(() => {}); await sleep(500);
        const miss = await page.evaluate(() => { const e = document.querySelector('[data-crit="M2.c1"] [data-role=plan-evidence][data-missing="1"]'); return { title: e.title, toast: [...document.querySelectorAll('.mt-toast')].map((x) => x.textContent).join('|') }; });
        check('C3 없는 근거 파일(logs/missing.txt)은 흐린 단추 + "파일이 없어" title, 눌러도 오류 알림 없음', /파일이 없어/.test(miss.title) && !/열지 못했/.test(miss.toast), miss);
        // 일 근거 → 그 세션으로
        await page.click('[data-crit="M2.c2"] [data-role=plan-evidence][data-act=session]'); await sleep(700);
        const gone = await page.evaluate(() => ({ panel: !!document.querySelector('[data-role=plan-panel]'), nav: window.__p505.nav.slice() }));
        check('C3 일 근거(u505b, w2가 맡음)를 누르면 판을 닫고 w2로', !gone.panel && gone.nav[gone.nav.length - 1] === w2.sessionId, gone);
        await openPanel(page, ka, A.planId);
      } else {
        await page.click('[data-crit="M2.c4"] [data-action=crit-fail-cancel]'); await sleep(200);
        await page.click('[data-crit="M2.c4"] [data-action=crit-ok]'); await sleep(700);
        const c2 = await calls(page);
        check('[en] C3 됐다 → plan.op critCheck { id: M2.c4, ok: true }(note 칸 없음)', JSON.stringify(c2[c2.length - 1]) === JSON.stringify([{ op: 'critCheck', id: 'M2.c4', ok: true }]), c2);
      }
      // C4 끝내기: 통과 안 된 기준이 있으면 확인
      await into(page, '[data-role=plan-panel] [data-action=plan-ms-done]');
      await page.click('[data-role=plan-panel] [data-action=plan-ms-done]'); await sleep(400);
      const cf = await page.evaluate(() => { const e = document.querySelector('[data-role=plan-finish-confirm]'); return e ? { n: e.dataset.count, left: [...e.querySelectorAll('li')].map((x) => x.dataset.crit), text: e.textContent } : null; });
      const callsBefore = (await calls(page)).length;
      check(`[${lang}] C4 통과 안 된 기준이 남은 끝내기: 남은 기준을 보이고 묻는다(아직 부르지 않음)`, cf && cf.left.join() === (lang === 'ko' ? 'M2.c2,M2.c3,M2.c4,M2.c5' : 'M2.c2,M2.c3,M2.c5'), cf);
      await shot(page, `c4-finish-confirm-${lang}`, { clip: await panelBox(page) });
      await page.click('[data-action=plan-ms-done-confirm]'); await sleep(700);
      const c3 = await calls(page);
      check(`[${lang}] C4 그래도 끝내기 → plan.op msDone { code: M2, confirm: true }`, c3.length === callsBefore + 1 && JSON.stringify(c3[c3.length - 1]) === JSON.stringify([{ op: 'msDone', code: 'M2', confirm: true }]) && !(await page.$('[data-role=plan-finish-confirm]')), c3[c3.length - 1]);
      // 까닭을 적고 닫은 마일스톤(M1)
      await step(page, 'M1');
      const cw = await page.evaluate(() => { const e = document.querySelector('[data-role=plan-panel] [data-role=plan-closed-why]'); return e ? { text: e.textContent, ids: [...e.querySelectorAll('li')].map((x) => x.dataset.crit) } : null; });
      check(`[${lang}] 까닭을 적고 닫은 M1: 까닭과 그때 열려 있던 기준(M1.c2)`, cw && /센서 교체/.test(cw.text) && cw.ids.join() === 'M1.c2', cw);
      await shot(page, `c4-closed-why-${lang}`, { clip: await panelBox(page) });
      // 사람이 확인하고 닫으면(P503) 까닭이 빈 글: 그래도 남긴 기준과 함께 보인다
      await page.evaluate(async (pid) => { window.__p505.fakes[pid].doc.ms.M1.closedWhy = { why: '', open: ['M1.c2'], by: 'user', at: Date.now() - 60000 }; const v = await window.__mt.api.call('plan.get', { planId: pid, log: 0 }); window.__mt.api.emit('plan.changed', v); }, A.planId); await sleep(600);
      const cw2 = await page.evaluate(() => { const e = document.querySelector('[data-role=plan-panel] [data-role=plan-closed-why]'); return e ? { text: e.textContent, ids: [...e.querySelectorAll('li')].map((x) => x.dataset.crit) } : null; });
      check(`[${lang}] 사람이 확인하고 닫은 M1(까닭 빈 글): "기준을 남기고 닫음" 꼴, 까닭 줄 없음, 남은 기준 M1.c2`, cw2 && /남기고 닫음|criteria not passed/.test(cw2.text) && !/까닭|reason/.test(cw2.text) && cw2.ids.join() === 'M1.c2', cw2);
      await shot(page, `c4-closed-open-${lang}`, { clip: await panelBox(page) });
      // 바뀜 기록: 보드가 쓴 줄
      await into(page, '[data-action=plan-log]'); await page.click('[data-action=plan-log]'); await sleep(500);
      const lr = await page.evaluate(() => [...document.querySelectorAll('[data-role=plan-log] [data-role=plan-log-row]')].map((r) => ({ who: r.dataset.who, op: r.dataset.op, text: r.textContent, color: getComputedStyle(r.children[1]).color })));
      const boardRows = lr.filter((r) => r.who === 'board');
      check(`[${lang}] 바뀜 기록: 보드가 쓴 줄(op wake)은 "@board"가 아니라 보드, 보조 글색`, boardRows.length === 2 && boardRows.every((r) => r.op === 'wake' && !/@board/.test(r.text) && /보드|board/.test(r.text)) && boardRows[0].color !== lr.find((r) => r.who === 'agent').color, lr);
      await into(page, '[data-role=plan-log]'); await sleep(150);
      await shot(page, `c7-log-board-${lang}`, { clip: await panelBox(page) });
      if (lang === 'ko') {
        // 기록 다시 읽기: changes를 실은 plan.changed마다 한 번, changes가 없거나 비면 없음, 답(plan.get)은 다시 부르지 않음
        const ev = (changes) => page.evaluate(async (ch) => { const v = await window.__mt.api.__p505orig('plan.get', { planId: Number(document.querySelector('[data-role=plan-panel]').dataset.plan), log: 0 }); delete v.log; if (ch !== undefined) v.changes = ch; window.__mt.api.emit('plan.changed', v); }, changes);
        const loads = () => page.evaluate(() => window.__p505.loads);
        const l0 = await loads(); await ev([{ op: 'wake', ref: null, summary: '보드가 깨움' }]); await sleep(1200); const l1 = await loads();
        await ev([]); await sleep(800); const l2 = await loads();
        await ev(undefined); await sleep(800); const l3 = await loads();
        await ev([{ op: 'work', ref: 'M2.1', summary: 'M2.1 @w2 보고됨' }]); await sleep(1200); const l4 = await loads();
        check('기록 다시 읽기: changes 실은 이벤트마다 한 번(rev 그대로), 빈 changes·없는 changes는 없음, 되풀이 없음', l1 - l0 === 1 && l2 === l1 && l3 === l2 && l4 - l3 === 1, { l0, l1, l2, l3, l4 });
        // 끊긴 동안 rev 없이 쓰인 줄: 다시 붙으면($open) 열린 판이 한 번 다시 읽어 보인다
        await page.evaluate((pid) => window.__p505.fakes[pid].log.push({ id: 990009, at: Date.now(), by: 'board', via: 'agent', op: 'wake', ref: null, summary: '보드가 깨움: @lead, 바뀜 2(끊긴 동안)', rev: 0, manager: null }), A.planId);
        const l5 = await loads(); await page.evaluate(() => window.__mt.api.emit('$open', {})); await sleep(1500); const l6 = await loads();
        const seen = await page.evaluate(() => [...document.querySelectorAll('[data-role=plan-log] [data-role=plan-log-row]')].some((r) => /끊긴 동안/.test(r.textContent)));
        check('다시 붙으면 열린 판이 기록을 한 번 다시 읽어 끊긴 동안의 줄이 보인다', l6 - l5 === 1 && seen, { l5, l6, seen });
        // 판이 거절(criteria_open): 다른 쪽에서 기준이 바뀌었다 → 다시 읽고 같은 확인
        await openPanel(page, ka, by('결제').planId);
        const okNow = await page.evaluate(() => [...document.querySelectorAll('[data-role=plan-panel] [data-role=plan-crit]')].map((e) => e.dataset.state).join());
        await page.evaluate((pid) => { const f = window.__p505.fakes[pid]; f.doc.ms.M1.criteria[1].state = 'open'; window.__p505.forceOpen = true; }, by('결제').planId);
        await page.click('[data-role=plan-panel] [data-action=plan-ms-done]'); await sleep(1200);
        const rj = await page.evaluate(() => { const e = document.querySelector('[data-role=plan-finish-confirm]'); return e ? { left: [...e.querySelectorAll('li')].map((x) => x.dataset.crit) } : null; });
        check('C4 판이 criteria_open으로 거절하면(창은 모두 통과로 알았다) 다시 읽고 남은 기준으로 같은 확인', okNow === 'pass,pass' && rj && rj.left.join() === 'M1.c2', { okNow, rj });
        await page.click('[data-action=plan-ms-done-cancel]'); await sleep(200);
        await page.evaluate((pid) => { const f = window.__p505.fakes[pid]; f.doc.ms.M1.criteria[1].state = 'pass'; window.__p505.forceOpen = false; }, by('결제').planId);
        await page.evaluate(async (pid) => { const v = await window.__mt.api.call('plan.get', { planId: pid, log: 0 }); window.__mt.api.emit('plan.changed', v); }, by('결제').planId); await sleep(500);
        // 기준이 모두 통과면 바로(확인 없음): msDone { code } → 판이 닫는다 → 다시 열기로 되돌린다
        const before = (await calls(page)).length;
        await page.click('[data-role=plan-panel] [data-action=plan-ms-done]'); await sleep(900);
        const c4 = await calls(page);
        const st4 = await page.evaluate(() => ({ confirm: !!document.querySelector('[data-role=plan-finish-confirm]'), done: document.querySelector('[data-role=plan-panel] [data-role=plan-ms]').classList.contains('done') }));
        check('C4 기준이 모두 통과면 확인 없이 msDone { code: M1 }(confirm 없음)', c4.length === before + 1 && JSON.stringify(c4[c4.length - 1]) === JSON.stringify([{ op: 'msDone', code: 'M1' }]) && !st4.confirm && st4.done, { last: c4[c4.length - 1], st4 });
        await page.click('[data-role=plan-panel] [data-action=plan-ms-reopen]'); await sleep(800);
        const ag = await page.evaluate(() => { const e = document.querySelector('[data-role=plan-panel] [data-role=plan-agreed]'); return e ? { state: e.dataset.state, text: e.textContent, color: getComputedStyle(e).color } : null; });
        check('C1 합의한 레인: "합의함 · 언제"(사람 차례 색 아님), 갈래 없는 것(하지 않는 것·가정·끝내는 때)은 그리지 않음', ag && ag.state === 'agreed' && /합의함 · /.test(ag.text) && ag.color !== 'rgb(255, 224, 61)' && await page.evaluate(() => [...document.querySelectorAll('[data-role=plan-panel] [data-role=plan-bounds]')].map((g) => g.dataset.kind).join() === 'must' && !document.querySelector('[data-role=plan-panel] [data-role=plan-stop]')), ag);
        await shot(page, 'c1-contract-agreed', { clip: await panelBox(page) });
        // 새 칸 없는 레인(배송): 덩이·기준·머리 기준 수 없음
        await openPanel(page, kb, by('배송').planId);
        const pl = await page.evaluate(() => ({ contract: !!document.querySelector('[data-role=plan-panel] [data-role=plan-contract]'), crits: !!document.querySelector('[data-role=plan-panel] [data-role=plan-crits]'), msCrit: !!document.querySelector('[data-role=plan-panel] [data-role=plan-ms-crit]') }));
        check('C1·C7 새 칸 없는 레인: 계약 덩이·기준 줄·"기준 p/n" 없음', !pl.contract && !pl.crits && !pl.msCrit, pl);
        // 긴 계약(사진) 두 배율
        for (const z of [1, 1.5]) {
          await zoom(app, z); await sleep(700);
          await openPanel(page, kb, by('사진').planId);
          const g = await page.evaluate(() => { const p = document.querySelector('[data-role=plan-panel]'); const rows = [...p.querySelectorAll('[data-role=plan-bound] .mt-plan-bt, [data-role=plan-bound-why], [data-role=plan-bound-veto]')]; return { clipped: rows.filter((e) => e.scrollWidth > e.clientWidth + 1).length, n: rows.length, overflowX: p.scrollWidth > p.clientWidth + 1, scrolls: p.scrollHeight > p.clientHeight, oy: getComputedStyle(p).overflowY }; });
          check(`[ko] 긴 계약 배율 ${z}: 잘린 글 없음, 가로 넘침 없음(길면 판이 세로로 굴러간다)`, g.n >= 10 && g.clipped === 0 && !g.overflowX, g);
          await shot(page, `c1-long-z${String(z).replace('.', '')}`);
        }
        await zoom(app, 1); await sleep(600);
        await page.evaluate(() => { const b = document.querySelector('[data-action=plan-close]'); if (b) b.click(); });
      }
      // C5 할 일 목록: 사람 기준·합의·약해진 계약
      await installFakes(page, fakesFor(L, owner));
      await page.evaluate(() => { const b = document.querySelector('[data-action=plan-close]'); if (b) b.click(); });
      await page.evaluate((cards) => window.__mt.api.emit('decision.changed', { cards, held: {}, riding: {} }), cardsFor(L, w2));
      await sleep(600);
      const pill = await page.evaluate(() => { const e = document.querySelector('[data-role=decisions]'); return { n: e.dataset.count, total: e.dataset.total }; });
      await page.click('[data-role=decisions]'); await sleep(800);
      const td = await page.evaluate(() => {
        const crit = [...document.querySelectorAll('[data-role=plan-card][data-source=crit]')].map((e) => ({ id: e.dataset.crit, kind: e.querySelector('[data-role=decision-kind]').textContent, q: e.querySelector('[data-role=decision-question]').textContent, check: (e.querySelector('[data-role=plan-card-check]') || {}).textContent, acts: [...e.querySelectorAll('button[data-action]')].map((b) => b.dataset.action) }));
        const agree = [...document.querySelectorAll('[data-role=decision][data-lane-kind=agree]')].map((e) => ({ id: e.dataset.id, acts: [...e.querySelectorAll('button[data-action]')].map((b) => b.dataset.action), text: e.textContent }));
        const weak = [...document.querySelectorAll('[data-role=decision][data-scope=lane]')].map((e) => ({ id: e.dataset.id, why: e.querySelector('[data-role=guard-body]').dataset.why, q: e.querySelector('[data-role=decision-question]').textContent, changes: [...e.querySelectorAll('[data-role=lane-changes] li')].map((li) => li.textContent), whyColor: getComputedStyle(e.querySelector('[data-role=lane-change-why]')).color, acts: [...e.querySelectorAll('button[data-action]')].map((b) => b.dataset.action), text: e.textContent, go: !!e.querySelector('[data-action=decision-go]') }));
        const items = [...document.querySelectorAll('[data-role=plan-card]')].map((e) => e.dataset.plan + ':' + (e.dataset.crit || e.dataset.item));
        return { crit, agree, weak, items };
      });
      check(`[${lang}] C5 사람 기준 카드: M2.c4, 꼬리표 확인, 글·확인 방법, 됐다·안 됐다·목표 판·미루기`, td.crit.length === 1 && td.crit[0].id === 'M2.c4' && /휴대폰으로|phone|휴대폰/.test(td.crit[0].check) && td.crit[0].acts.join() === 'decision-go,crit-card-ok,crit-card-fail,plan-card-board,plan-card-snooze', td.crit);
      check(`[${lang}] C5 사람 기준이 사람 항목 카드와 같은 자리·같은 수 규칙(레인당 2장: 기준 1 + 항목 1, n개 더)`, td.items.filter((x) => x.startsWith(A.planId + ':')).join() === `${A.planId}:M2.c4,${A.planId}:M2.2`, { items: td.items, pill });
      check(`[${lang}] C5 알약 수에 사람 기준이 든다(항목 3 + 기준 1 + 결정 카드 2 = 6)`, pill.total === '6', pill);
      const sameRow = await page.evaluate(() => { const b = document.querySelector('[data-role=decision][data-lane-kind=agree] [data-action=lane-open]'); return !!b && !!b.parentElement.querySelector('[data-action=decision-ignore]'); });
      check(`[${lang}] C5 합의 카드: 지금 결정 카드(보기 둘) + 레인 열기(미루기·무시 줄), 자원 단추 없음, 물음은 콜론 꼴`, td.agree.length === 1 && td.agree[0].acts.filter((a) => a === 'decision-option').length === 2 && td.agree[0].acts.includes('lane-open') && sameRow && !td.agree[0].acts.some((a) => /^guard-|pc-go/.test(a)) && /#\d+ 수집: 계약에/.test(td.agree[0].text), { agree: td.agree, sameRow });
      check(`[${lang}] C5 약해진 계약 카드: 레인 카드 꼴, 바뀐 것 넷(goal 포함)과 까닭(없으면 까닭 없음), 레인 열기·무시, 자원 글 없음`, td.weak.length === 1 && td.weak[0].why === 'weakened' && td.weak[0].changes.length === 4 && /목표 문장|Goal sentence/.test(td.weak[0].changes[3]) && td.weak[0].acts.join() === 'lane-open,decision-ignore' && !td.weak[0].go && !/@lane|폭주|Runaway|CPU|PID/.test(td.weak[0].text) && /\(4\)|4개/.test(td.weak[0].q), td.weak);
      await shot(page, `c5-todo-${lang}`);
      if (lang === 'ko') {
        await page.click('[data-role=plan-card][data-crit="M2.c4"] [data-action=crit-card-fail]'); await sleep(300);
        await page.fill('[data-role=plan-card][data-crit="M2.c4"] [data-field=crit-card-note]', '글씨가 작다');
        await shot(page, 'c5-crit-card-memo');
        const nk = (await calls(page)).length;
        const sel = '[data-role=plan-card][data-crit="M2.c4"] [data-field=crit-card-note]';
        await page.press(sel, 'Enter'); await page.press(sel, 'Enter').catch(() => {}); await page.press(sel, 'Enter').catch(() => {}); await sleep(1000);
        const k1 = await calls(page);
        check('C5 기준 카드 메모 칸에서 Enter를 거듭 눌러도 critCheck는 한 번', k1.length === nk + 1, { nk, n: k1.length });
        check('C5 사람 기준 카드 안 됐다 + 메모 → plan.op critCheck { id, ok: false, note } (via foryou)', JSON.stringify(k1[k1.length - 1]) === JSON.stringify([{ op: 'critCheck', id: 'M2.c4', ok: false, note: '글씨가 작다' }]) && (await page.evaluate(() => window.__p505.calls[window.__p505.calls.length - 1].p.via)) === 'foryou', k1[k1.length - 1]);
        const gone2 = await page.evaluate(() => !document.querySelector('[data-role=plan-card][data-crit="M2.c4"]'));
        check('C5 답하면 카드가 사라진다(기준이 열림이 아님)', gone2, gone2);
        await page.click('[data-role=decision][data-lane-kind=agree] [data-action=lane-open]'); await sleep(1000);
        const op2 = await page.evaluate(() => (document.querySelector('[data-role=plan-panel]') || {}).dataset?.plan || null);
        check('C5 합의 카드의 레인 열기가 그 레인의 목표 판을 연다', String(op2) === String(A.planId), op2);
        await page.evaluate(() => { const b = document.querySelector('[data-action=plan-close]'); if (b) b.click(); });
      } else {
        await page.click('[data-role=plan-card][data-crit="M2.c4"] [data-action=plan-card-snooze]'); await sleep(200);
        await page.click('[data-role=plan-card][data-crit="M2.c4"] [data-action=snooze-hour]'); await sleep(800);
        const k2 = await calls(page);
        const last = k2[k2.length - 1];
        check('[en] C5 사람 기준 카드 미루기 → plan.op snooze { id: M2.c4, until }', last.length === 1 && last[0].op === 'snooze' && last[0].id === 'M2.c4' && last[0].until > Date.now(), last);
        const gone3 = await page.evaluate(() => !document.querySelector('[data-role=plan-card][data-crit="M2.c4"]'));
        check('[en] 미룬 기준 카드는 목록에서 빠진다', gone3, gone3);
        await page.click('[data-role=decision][data-scope=lane] [data-action=lane-open]'); await sleep(1000);
        const op3 = await page.evaluate(() => (document.querySelector('[data-role=plan-panel]') || {}).dataset?.plan || null);
        check('[en] 약해진 계약 카드의 레인 열기가 그 레인의 목표 판', String(op3) === String(A.planId), op3);
        await page.evaluate(() => { const b = document.querySelector('[data-action=plan-close]'); if (b) b.click(); });
      }
      await page.keyboard.press('Escape'); await sleep(300);
      await page.evaluate(() => window.__mt.api.emit('decision.changed', { cards: [], held: {}, riding: {} }));
    }
    call('settings.set', { key: 'language', value: 'ko' });
  } finally { await closeApp(app); }
}

// PC형 휴대폰 목표 시트(PhonePlan.jsx): 기준 줄은 읽기 전용, 사람 몫 열린 기준만 됐다/안 됐다
async function sheet() {
  // 창(Electron)은 휴대폰 화면을 그리지 않는다(main.jsx usePhoneLayout(isWeb)). 웹 페이지를 넓게 열어(보드 묶음) 짝을 맺고, 터치 화면으로 줄이면 휴대폰 화면(Phone.jsx)이 된다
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
    await installFakes(page, fakesFor(L, { sessionId: sess('w2').sessionId, name: 'w2', open: true }));
    await page.setViewportSize({ width: 390, height: 844 }); await sleep(1500);
    const ph = await page.evaluate(() => ({ phone: !!document.querySelector('[data-role=phone]'), coarse: matchMedia('(pointer: coarse)').matches }));
    log('휴대폰 화면 ' + JSON.stringify(ph));
    if (!ph.phone) { check('PC형 휴대폰 화면을 흉내 낼 수 있다', false, ph); await shot(page, 'c6-sheet-none'); return; }
    const chip = await waitFor(() => page.$('[data-role=pp-chip]'), 15000, 500);
    if (!chip) { check('휴대폰 폴더 머리 레인 칩', false, 'pp-chip 없음'); await shot(page, 'c6-sheet-none'); return; }
    await page.click(`[data-role=pp-chip][data-ws="${A.wsKey}"]`); await sleep(800);
    if (await page.$(`[data-action=pp-lane][data-plan="${A.planId}"]`)) { await page.click(`[data-action=pp-lane][data-plan="${A.planId}"]`); await sleep(800); }
    const g = await page.evaluate(() => { const s = document.querySelector('[data-role=pp-sheet]'); if (!s) return null; return { plan: s.dataset.plan, contract: !!s.querySelector('[data-role=plan-contract]'),
      crits: [...s.querySelectorAll('[data-role=plan-crit]')].map((e) => ({ id: e.dataset.crit, state: e.dataset.state, acts: [...e.querySelectorAll('button[data-action]')].map((b) => b.dataset.action), ev: [...e.querySelectorAll('[data-role=plan-evidence]')].map((x) => x.tagName + ':' + x.dataset.act), h: Math.round((e.querySelector('[data-action=crit-ok]') || { getBoundingClientRect: () => ({ height: 0 }) }).getBoundingClientRect().height) })),
      ox: document.documentElement.scrollWidth > innerWidth }; });
    check('C6 휴대폰 목표 시트: 기준 줄 다섯(읽기 전용), 사람 몫 열린 기준(M2.c4)만 됐다/안 됐다(누를 칸 36px 이상), 근거는 글만, 계약 덩이 없음', g && String(g.plan) === String(A.planId) && g.crits.length === 5 && g.crits.every((c) => (c.id === 'M2.c4' ? c.acts.join() === 'crit-ok,crit-fail' && c.h >= 36 : !c.acts.some((a) => /^crit-/.test(a))) && c.ev.every((x) => x === 'SPAN:none')) && !g.contract && !g.ox, g);
    await page.evaluate(() => { const e = document.querySelector('[data-role=pp-sheet] [data-role=pp-crits]'); if (e) e.scrollIntoView({ block: 'start' }); }); await sleep(300);
    await shot(page, 'c6-sheet-crits-390');
    await page.click('[data-role=pp-sheet] [data-crit="M2.c4"] [data-action=crit-fail]'); await sleep(300);
    await page.fill('[data-role=pp-sheet] [data-field=crit-fail-note]', '휴대폰에서는 잘 안 보인다');
    await shot(page, 'c6-sheet-memo-390');
    await page.click('[data-role=pp-sheet] [data-action=crit-fail-send]'); await sleep(800);
    const k = await page.evaluate(() => window.__p505.calls.map((c) => c.p.ops));
    check('C6 휴대폰 시트의 안 됐다 + 메모 → plan.op critCheck { id: M2.c4, ok: false, note }', JSON.stringify(k[k.length - 1]) === JSON.stringify([{ op: 'critCheck', id: 'M2.c4', ok: false, note: '휴대폰에서는 잘 안 보인다' }]), k);
    check('C6 휴대폰 시트 페이지 오류 없음', !errs.length, errs);
    await ctx.close();
  } finally { await browser.close(); sim.close && sim.close(); }
}
// 흉내 없이: 옛 빌드와 견줄 그림(새 칸 없는 레인)
async function plain() {
  const DIST = process.env.P505_DIST || 'after';
  const appDist = path.join(REPO, 'app', 'dist'), kept = appDist + '-p505after';
  if (DIST === 'before') {
    const old = process.env.P505_OLD_DIST; if (!old || !fs.existsSync(path.join(old, 'index.html'))) throw new Error('P505_OLD_DIST=<옛 빌드 app/dist>');
    fs.renameSync(appDist, kept); fs.cpSync(old, appDist, { recursive: true });
  }
  const { app, page } = await openWin().catch((e) => { if (DIST === 'before') { fs.rmSync(appDist, { recursive: true, force: true }); fs.renameSync(kept, appDist); } throw e; });
  try {
    const L = lanes(); const kb = wsKey(FOLDERS[1]);
    call('settings.set', { key: 'language', value: 'ko' }); await sleep(900);
    await page.evaluate((k) => window.__mt.getState().fitWorkspace(k), kb); await sleep(1000);
    await shot(page, `c7-chips-${DIST}`, { clip: await headBox(page, kb) });
    await openPanel(page, kb, L.find((l) => l.name === '배송').planId);
    await page.evaluate(() => { const p = document.querySelector('[data-role=plan-panel]'); p.style.left = '40px'; p.style.top = '60px'; p.style.maxHeight = '900px'; }); await sleep(300); // 자리·높이를 고정(캔버스 자리에 따라 판 자리가 달라 견줌이 흔들린다)
    const hide = () => page.evaluate(() => { const r = document.querySelector('[data-role=plan-rev]'); if (r) r.style.visibility = 'hidden'; document.querySelectorAll('[data-role=plan-item-done]').forEach((e) => { e.style.visibility = 'hidden'; }); }); // 언제(…분 전)는 찍는 때마다 달라 가린다
    await hide();
    await shot(page, `c7-panel-${DIST}`, { clip: await panelBox(page) });
    await page.click('[data-action=plan-log]'); await sleep(600); await hide();
    await page.evaluate(() => document.querySelectorAll('[data-role=plan-log] .mono').forEach((e) => { e.style.visibility = 'hidden'; }));
    await shot(page, `c7-panel-log-${DIST}`, { clip: await panelBox(page) });
    await page.evaluate(() => { const b = document.querySelector('[data-action=plan-close]'); if (b) b.click(); });
    await page.click('[data-role=decisions]'); await sleep(800);
    await page.evaluate(() => document.querySelectorAll('.mt-dc-row .mt-dc-when, .mt-dc-row time').forEach((e) => { e.style.visibility = 'hidden'; }));
    const dd = await page.evaluate(() => { const e = document.querySelector('.mt-dc-list'); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; });
    await shot(page, `c7-todo-${DIST}`, dd ? { clip: dd } : {});
  } finally { await closeApp(app); if (DIST === 'before') { await sleep(1500); fs.rmSync(appDist, { recursive: true, force: true }); fs.renameSync(kept, appDist); } }
}
// 휴대폰 간소 페이지(MobileApp): 합의 카드와 약해진 계약 카드. 카드는 판의 휴대폰 길(backend phone.mjs cardOf)이 실제로 주는 꼴로 만든다:
//   지금 칸(id·kind·sessionId·name·question·options·why·createdAt·deferred·wakeAt) + P504가 더하는 guard { scope, planId, no, name, why, changes, open, at }·lane { planId, kind }만.
//   (workspaceKey·cmds·state·guard의 다른 칸은 길이 버리므로 넣지 않는다.) 사람 기준 카드는 간소 페이지에 없다(이 단위 밖, 열린 결정).
async function phone() {
  const L = await import('./p59-lib.mjs');
  const { NAME, LOGIN, LAPTOP_A } = L;
  const pw = await import('playwright');
  const pwDir = path.join(process.env.LOCALAPPDATA || '', 'ms-playwright');
  const exe = (() => { try { return fs.readdirSync(pwDir).filter((x) => /^chromium-\d+$/.test(x)).sort().reverse().map((x) => path.join(pwDir, x, 'chrome-win64', 'chrome.exe')).find((f) => fs.existsSync(f)); } catch { return null; } })();
  const { startTsSim } = await import('file:///' + path.join(REPO, 'backend', 'tools', 'ts-sim-proxy.mjs').replace(/\\/g, '/'));
  const sim = startTsSim({ listen: SIM, target: Number(PORT), name: NAME, login: LOGIN, keepOrigin: true }); sim.cfg.ip = LAPTOP_A;
  await sim.ready;
  const Ls = lanes(); const A = Ls.find((l) => l.name === '수집'); const w2 = sess('w2');
  const now = Date.now();
  const routeCard = (d) => ({ id: d.id, kind: d.kind, sessionId: d.sessionId, name: d.name, question: d.question, options: d.options || [], why: d.why || null, createdAt: d.createdAt, deferred: false, wakeAt: null, ...(d.guard ? { guard: { scope: d.guard.scope, planId: d.guard.planId, no: d.guard.no, name: d.guard.name, why: d.guard.why, changes: d.guard.changes, open: d.guard.open, at: d.guard.at } } : {}), ...(d.lane ? { lane: { planId: d.lane.planId, kind: d.lane.kind } } : {}) });
  const cards = cardsFor(Ls, w2).map(routeCard);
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
      const sent = [];
      await pg.exposeFunction('__p505sent', (m, p) => { sent.push({ m, p }); });
      await pg.evaluate(() => { const api = window.__mt.api; const orig = api.call.bind(api); api.call = (m, p, o) => { if (p && p.id >= 95000) { window.__p505sent(m, p); return Promise.resolve({ ok: true }); } return orig(m, p, o); }; });
      await pg.evaluate((cs) => window.__mt.api.emit('phone.cards', { cards: cs }), cards); await sleep(800);
      const got = await pg.evaluate(() => [...document.querySelectorAll('[data-role=mp-todo]')].map((e) => { const r = e.getBoundingClientRect(); return { id: e.dataset.id, scope: e.dataset.scope || null, why: e.dataset.why || null, lk: e.dataset.laneKind || null, text: e.textContent, acts: [...e.querySelectorAll('button')].map((b) => b.dataset.action || b.textContent), changes: [...e.querySelectorAll('[data-role=mp-lane-changes] li')].map((li) => li.textContent), w: Math.round(r.right), kind: (e.querySelector('[data-role=mp-todo-kind]') || {}).textContent }; }));
      const vw = await pg.evaluate(() => ({ vw: innerWidth, ox: document.documentElement.scrollWidth > innerWidth }));
      const ag = got.find((c) => c.id === '95101'), wk = got.find((c) => c.id === '95102');
      check(`[${w}] C6 휴대폰 합의 카드: 결정 카드 그대로(보기 둘이 답 단추), 화면 안`, ag && ag.lk === 'agree' && ag.kind === '결정' && ag.acts.filter((a) => a === 'mp-todo-answer').length === 2 && /합의고칠 것이 있다/.test(ag.text) && ag.w <= vw.vw, ag);
      check(`[${w}] C6 휴대폰 약해진 계약 카드: "레인"·레인 이름·창 사전 물음(4개), 바뀐 것 넷과 까닭, 폭주 글·했음 없음, 무시 단추`, wk && wk.acts.includes('mp-todo-ignore') && wk.scope === 'lane' && wk.why === 'weakened' && wk.kind === '레인' && /레인 #\d+ 수집/.test(wk.text) && /4개/.test(wk.text) && wk.changes.length === 4 && /까닭 없음/.test(wk.changes[1]) && !/@lane|폭주|CPU|PID/.test(wk.text) && !wk.acts.includes('mp-todo-done') && wk.w <= vw.vw && !vw.ox, { wk, vw });
      check(`[${w}] 페이지 오류 없음`, !errs.length, errs);
      await shot(pg, `c6-phone-cards-${w}`, { fullPage: true });
      if (w === 390) {
        await pg.click('[data-role=mp-todo][data-id="95102"] [data-action=mp-todo-ignore]'); await sleep(600);
        const gone = await pg.evaluate(() => !document.querySelector('[data-role=mp-todo][data-id="95102"]'));
        check('[390] C6 휴대폰 레인 카드 무시 → decision.ignore { id }(PC 무시와 같은 부름), 카드가 사라진다', sent.some((s) => s.m === 'decision.ignore' && s.p.id === 95102) && gone, { sent, gone });
        await pg.click('[data-role=mp-todo][data-id="95101"] button:has-text("합의")'); await sleep(600);
        check('[390] C6 휴대폰 합의 카드에서 "합의" → decision.answer { id, answer: 합의 }', sent.some((s) => s.m === 'decision.answer' && s.p.id === 95101 && s.p.answer === '합의'), sent);
      }
      await ctx.close();
    }
  } finally { await browser.close(); sim.close && sim.close(); }
}
async function stop() {
  for (const n of call('session.list').map((s) => s.name)) try { log(atrium('kill', n, '--yes')); } catch (e) { log('kill ' + n + ' ' + e.message.slice(0, 100)); }
  try { log(atrium('terminal', 'stop', '--yes')); } catch (e) { log(e.message.slice(0, 200)); }
  try { log(atrium('backend', 'stop')); } catch (e) { log(e.message.slice(0, 200)); }
}
try {
  if (WHAT === 'setup') await setup(); else if (WHAT === 'shots') await shots(); else if (WHAT === 'sheet') await sheet(); else if (WHAT === 'plain') await plain(); else if (WHAT === 'phone') await phone(); else if (WHAT === 'stop') await stop();
} catch (e) { check('예외 없음', false, e.stack); }
fs.writeFileSync(path.join(OUT, `results-${WHAT}.json`), JSON.stringify(results, null, 1));
const fails = results.filter((r) => !r.ok);
log(`${WHAT} 끝: ${results.length - fails.length}/${results.length}`);
process.exit(fails.length ? 1 : 0);
