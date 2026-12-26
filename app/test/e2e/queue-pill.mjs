// 대기 단추 창 시험: 명령줄 위 단추 줄의 대기 단추(0·1·5·15개, 경고색), 펼친 목록(Esc, 바깥 누르기, 고치던 글 지키기), 사람이 보낸 글 줄, 세션 맵.
// 판: 터미널 세션 atrium-dev-qpill, 포트 48243, 이 워크트리의 backend/.dev(data, app). 창의 원격 디버깅 포트 9663.
// 장면(새 폴더 C:\\Workspace\\mtask-qpill-a, git 아님, 셸만 띄운다): 셸 셋. 모델 턴은 없다. 일하는 중인 Claude Code와 전달은 창 안에서만 흉내 낸다.
//   흉내 전달은 백엔드에 없으므로 고치기(delivery.hold·update·release)는 창의 api.call을 바꿔 받는다. 진짜 길은 p172-queue.mjs·p158-delivery-edit.mjs
// 단계: setup | shot [ko|en|all] | clean. 먼저 창을 빌드한다(cd app && npm run build). 결과는 experiments/queue-pill/(git 밖).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const [STAGE = 'shot', LANG = 'all'] = process.argv.slice(2);
if (!['setup', 'shot', 'clean'].includes(STAGE) || !['ko', 'en', 'all'].includes(LANG)) throw new Error('단계: setup | shot [ko|en|all] | clean');
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev');
const OUT = path.join(REPO, 'experiments', 'queue-pill');
const CONVOS = 'C:\\Workspace\\mtask-qpill-projects';
const BOARD = { session: 'atrium-dev-qpill', port: 48243, cdp: 9663 };
const ENV = {
  ATRIUM_TERMINAL_SESSION: BOARD.session, ATRIUM_HERDR_SESSION: BOARD.session, ATRIUM_PORT: String(BOARD.port),
  ATRIUM_DATA_DIR: path.join(DEV, 'data'), ATRIUM_APP_USERDATA: path.join(DEV, 'app'),
  ATRIUM_CLAUDE_PROJECTS: CONVOS, ATRIUM_CLAUDE_DESKTOP: 'none', MT_E2E_OUT: 'queue-pill',
};
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_|MT_HERDR)/.test(k)) delete process.env[k]; // 실제 판의 값을 물려받지 않는다
for (const k of Object.keys(process.env)) if (/^(CLAUDECODE|CLAUDE_CODE_|CLAUDE_EFFORT|CLAUDE_PID|CLAUDE_AGENT_SDK|ELECTRON_RUN_AS_NODE)/.test(k)) delete process.env[k];
Object.assign(process.env, ENV);
for (const d of [OUT, CONVOS]) fs.mkdirSync(d, { recursive: true });
const { logger, sleep, until, launch, closeApp, openQueue } = await import('./harness.mjs');
const { assertTestBoard } = await import('./p9-guard.mjs');
assertTestBoard(ENV, { root: DEV });

const log = logger(`queue-pill-${STAGE}`);
const atrium = (...a) => execFileSync(process.execPath, [path.join(REPO, 'backend', 'bin', 'atrium.mjs'), '--dev', ...a], { encoding: 'utf8', env: process.env, timeout: 180000 });
const call = (m, p = {}) => JSON.parse(atrium('--json', 'call', m, JSON.stringify(p)));
const sessions = () => call('session.list');
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail !== '' ? ` — ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 1600)}` : ''}`); };

const F = 'C:\\Workspace\\mtask-qpill-a';
if (!/^C:\\Workspace\\mtask-qpill-[a-z]+$/.test(F)) throw new Error('시험 폴더는 C:\\Workspace\\mtask-qpill-*만');
const LIVE = ['api-server', 'docs-writer', 'test-runner'];
const SIZES = [{ tag: 'wide', w: 1584, h: 921, sidebar: false }, { tag: 'narrow', w: 900, h: 600, sidebar: true }];

async function setup() {
  log('백엔드', atrium('backend', 'start').trim().slice(0, 200));
  for (const s of sessions()) { try { atrium('kill', s.sessionId, '--yes', '--delete'); } catch (e) { log('옛 세션 끄기 실패', s.name, e.message.slice(0, 120)); } }
  fs.mkdirSync(F, { recursive: true }); fs.writeFileSync(path.join(F, 'README.md'), '# mtask-qpill-a\n');
  call('workspace.open', { path: F, select: true });
  for (const name of LIVE) { const r = call('session.spawn', { cwd: F, kind: 'shell', name }); log('띄움', name, r.sessionId); }
  await until(() => { const s = sessions(); return LIVE.every((n) => s.some((x) => x.name === n && /shell_/.test(x.state))); }, 120000, 1500).catch(() => log('셸 준비 기다림 넘김'));
  check('장면: 셸 셋', sessions().length === LIVE.length, { sessions: sessions().length });
}

async function awayWin(app) { return app.evaluate(({ BrowserWindow, screen }) => { const w = BrowserWindow.getAllWindows()[0]; if (!w) return; const left = Math.min(...screen.getAllDisplays().map((d) => d.bounds.x)); w.setPosition(left - w.getBounds().width - 200, 40); }).catch(() => {}); }
async function winSize(app, page, width, height) {
  await app.evaluate(({ BrowserWindow }, [w, h]) => { BrowserWindow.getAllWindows()[0].setContentSize(w, h); }, [width, height]).catch(() => {});
  await page.setViewportSize({ width, height }).catch(() => {});
  await sleep(700);
}
async function setSidebar(page, on) {
  if ((await page.evaluate(() => !!document.querySelector('[data-role=sidebar]'))) === on) return;
  await page.evaluate(() => document.activeElement && document.activeElement.blur());
  await page.keyboard.press('Control+Shift+E'); await sleep(900);
}
const shotTo = (page, name) => page.screenshot({ path: path.join(OUT, `${name}.png`) }).then(() => log('그림', name), (e) => log('그림 실패', name, e.message.slice(0, 80)));

// 대기 글 n개를 새로 놓는다(앞의 흉내는 지운다). 셋 중 하나는 사람이, 나머지는 에이전트가 보낸 글. stuck이면 첫 글이 막힌 것으로, fail이면 에이전트 글 하나가 방금 실패
async function put(page, n, { stuck = false, fail = false } = {}) {
  await page.evaluate(({ n, stuck, fail, names }) => {
    const { api, getState } = window.__mt, st = getState();
    st.deliveries = new Map();
    const list = names.map((x) => [...st.sessions.values()].find((s) => s.name === x));
    const now = Date.now();
    list.forEach((s, i) => api.emit('session.updated', { ...s, kind: 'claude', hooked: true, state: 'working', deliveryStuck: stuck && i === 0 ? { deliveryId: 'dfake0', reason: 'refused', code: 'agent_busy', attempts: 4 } : null }));
    const emit = (id, s, extra) => api.emit('delivery', { deliveryId: id, sessionId: s.sessionId, name: s.name, kind: 'claude', status: 'queued', reason: 'working', cancellable: true, editing: false, steerWhy: null, ...extra });
    for (let i = 0; i < n; i++) { const text = `Sample message ${i + 1}: check the build output and write down what changed.`; emit(`dfake${i}`, list[i % 3], { origin: i % 3 ? 'agent' : 'human', text, chars: text.length, createdAt: now + i, seq: now + i }); }
    if (fail) { const text = 'Sample message that could not be delivered.'; emit('dfail', list[1], { origin: 'agent', status: 'failed', reason: 'session_closed', text, chars: text.length, createdAt: now - 1, seq: now - 1 }); }
  }, { n, stuck, fail, names: LIVE });
  await sleep(300);
}
// 고치기 요청을 창에서 받는다. 부른 것은 window.__qp에 남는다
const stubEdit = (page) => page.evaluate(() => {
  const { api, getState } = window.__mt;
  if (window.__qp) { window.__qp.length = 0; return; }
  window.__qp = [];
  const real = api.call.bind(api);
  api.call = (method, params = {}) => {
    if (!/^delivery\.(hold|update|release|now)$/.test(method) || !/^dfake/.test(params.deliveryId || '')) return real(method, params);
    window.__qp.push({ method, ...params });
    const d = getState().deliveries.get(params.deliveryId) || {};
    if (method === 'delivery.now') return Promise.resolve({ deliveryId: params.deliveryId, steerWhy: null });
    const text = method === 'delivery.update' ? params.text : d.text;
    if (d.status === 'queued') setTimeout(() => api.emit('delivery', { deliveryId: params.deliveryId, sessionId: d.sessionId, editing: method === 'delivery.hold', reason: method === 'delivery.hold' ? 'editing' : 'working', text }), 0);
    return Promise.resolve({ text });
  };
});
const edits = (page) => page.evaluate(() => window.__qp.map((x) => x.method.replace('delivery.', '') + ':' + x.deliveryId));

const look = (page) => page.evaluate(() => {
  const box = (e) => { if (!e) return null; const r = e.getBoundingClientRect(); return { l: Math.round(r.left), t: Math.round(r.top), r: Math.round(r.right), b: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height) }; };
  const pill = document.querySelector('[data-role=queue-pill]'), pop = document.querySelector('[data-role=queue-pop]');
  const at = (e) => { const r = e.getBoundingClientRect(); const x = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!x && (x === e || e.contains(x)); };
  const warn = document.createElement('i'); warn.style.color = 'var(--warn)'; document.body.append(warn); const warnColor = getComputedStyle(warn).color; warn.remove();
  return {
    pills: document.querySelectorAll('[data-role=queue-pill]').length,
    pill: pill && { text: pill.textContent, count: pill.dataset.count, sessions: pill.dataset.sessions, kind: pill.dataset.pill, warn: pill.dataset.warn === '1', warnColor: getComputedStyle(pill).color === warnColor, open: pill.getAttribute('aria-expanded'), box: box(pill), top: at(pill), inBar: !!pill.closest('.mt-bottom') },
    pop: pop && { box: box(pop), scroll: [pop.scrollHeight, pop.clientHeight], sideScroll: pop.scrollWidth > pop.clientWidth + 1, groups: pop.querySelectorAll('[data-role=delivery-group]').length, rows: pop.querySelectorAll('.mt-dq-item, .mt-dq-editrow').length, stuck: pop.querySelectorAll('[data-stuck]').length, failed: pop.querySelectorAll('.mt-delivery.ds-failed').length, textW: Math.min(...[...pop.querySelectorAll('.mt-dq-text')].map((e) => Math.round(e.getBoundingClientRect().width))) },
    lines: [...document.querySelectorAll('.mt-deliveries > .mt-delivery')].map((e) => ({ id: e.dataset.delivery, status: e.dataset.status, h: Math.round(e.getBoundingClientRect().height), acts: [...e.querySelectorAll('button')].map((b) => b.dataset.action), actsIn: [...e.querySelectorAll('button')].every((b) => { const x = b.getBoundingClientRect(), y = e.getBoundingClientRect(); return x.width > 20 && x.left >= y.left && x.right <= y.right && at(b); }), textW: Math.round((e.querySelector('.mt-delivery-text') || e).getBoundingClientRect().width), box: box(e) })),
    draft: (document.querySelector('[data-role=delivery-edit-input]') || {}).value ?? null,
    chips: [...document.querySelectorAll('[data-role=chips] button')].map(box), row: box(document.querySelector('[data-role=chips]')),
    zoom: box(document.querySelector('[data-role=zoom]')), bar: box(document.querySelector('.mt-bottom .mt-cmd')), stage: box(document.querySelector('.mt-stage')),
    map: !!document.querySelector('[data-role=mission]'), vh: window.innerHeight,
  };
});
const hit = (a, b) => !!a && !!b && a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
const within = (a, b) => !a || (a.l >= b.l && a.r <= b.r && a.t >= b.t && a.b <= b.b);
// 단추 줄이 줌 알약·명령줄·위 줄·펼친 목록과 겹치지 않고 판 안에 있다
function layout(g, label) {
  check(`${label}: 단추 줄과 줌 알약이 겹치지 않는다`, g.zoom && g.chips.length >= 4 && !g.chips.some((c) => hit(c, g.zoom)), { row: g.row, zoom: g.zoom });
  check(`${label}: 단추끼리·명령줄과 겹치지 않는다`, !g.chips.some((c, i) => hit(c, g.bar) || g.chips.some((o, j) => j > i && hit(c, o))), { chips: g.chips, bar: g.bar });
  const above = [...g.lines.map((l) => l.box), ...(g.pop ? [g.pop.box] : [])];
  check(`${label}: 위의 줄·목록이 단추 줄·줌 알약과 겹치지 않는다`, !above.some((x) => hit(x, g.row) || hit(x, g.zoom)), { above, row: g.row });
  check(`${label}: 줄·목록이 양옆 레일을 덮지 않는다`, above.every((x) => x.l >= g.stage.l + 74 && x.r <= g.stage.r - 74), { above, stage: g.stage });
  check(`${label}: 모두 판 안에 있다`, [...g.chips, ...above].every((x) => within(x, g.stage)), { stage: g.stage, row: g.row, above });
}

async function round(app, page, lang, size) {
  const L = `${lang}-${size.tag}`;
  const label = (n, s) => (lang === 'ko' ? `대기 ${n} · 세션 ${s}` : `Queued ${n} · sessions ${s}`);
  const reset = async (n, o) => { await page.evaluate(() => { const st = window.__mt.getState(); st.queueOpen = false; st.threadOpen = false; }); await put(page, n, o); };
  const outside = () => page.click('.mt-bottom .mt-cmd', { position: { x: 8, y: 30 } }); // 입력칸은 좁은 창(판 560px)에서 폭이 0이 될 수 있어 상자 왼쪽 끝을 누른다

  for (const n of [0, 1, 5, 15]) {
    await reset(n);
    const g = await look(page);
    if (!n) check(`${L} 0개: 단추가 없다`, g.pills === 0 && !g.lines.length, g.pill || '');
    else {
      check(`${L} ${n}개: 단추 하나에 글 수·세션 수, 경고색 아님`, g.pills === 1 && g.pill.text === label(n, Math.min(n, 3)) && !g.pill.warn && !g.pill.warnColor, g.pill);
      check(`${L} ${n}개: 목록은 저절로 펼쳐지지 않는다`, !g.pop && g.pill.open === 'false');
      check(`${L} ${n}개: 사람이 보낸 글은 한 줄씩 둘까지, 바로 보내기·수정·취소가 줄 안에 다 보인다`, g.lines.length === Math.min(2, Math.ceil(n / 3)) && g.lines.every((l) => l.h <= 30 && l.acts.join() === 'delivery-now,delivery-edit,delivery-cancel' && l.actsIn && l.textW >= 40), g.lines);
    }
    layout(g, `${L} ${n}개`);
    await shotTo(page, `${L}-${String(n).padStart(2, '0')}`);
  }

  // 15개에서 펼친다
  check(`${L} 단추를 누르면 목록이 펼쳐진다`, await openQueue(page));
  await sleep(250);
  const o = await look(page);
  check(`${L} 목록: 세션마다 묶음, 글 15개, 창의 1/3 안에서 안쪽만 스크롤`, o.pop && o.pop.groups === 3 && o.pop.rows === 15 && o.pop.box.h <= Math.ceil(o.vh / 3) + 1 && o.pop.scroll[0] > o.pop.scroll[1] && !o.pop.sideScroll, o.pop);
  check(`${L} 목록: 글이 보일 폭이 남는다`, o.pop && o.pop.textW >= 80, o.pop && o.pop.textW);
  layout(o, `${L} 펼침`);
  await shotTo(page, `${L}-open`);
  await page.keyboard.press('Escape'); await sleep(200);
  check(`${L} Esc로 접힌다`, !(await look(page)).pop);
  await openQueue(page); await outside(); await sleep(200);
  check(`${L} 바깥을 누르면 접힌다`, !(await look(page)).pop);
  await openQueue(page); await page.click('[data-role=queue-pill]'); await sleep(200);
  check(`${L} 단추를 다시 누르면 접힌다`, !(await look(page)).pop);

  // 막힘: 경고색, 저절로 펼치지 않음, 펼치면 까닭
  await reset(5, { stuck: true });
  const w = await look(page);
  check(`${L} 막힌 전달: 경고색, 저절로 펼쳐지지 않는다`, w.pill && w.pill.warn && w.pill.warnColor && w.pill.text === label(5, 3) && !w.pop, w.pill);
  await shotTo(page, `${L}-warn`);
  await openQueue(page); await sleep(200);
  const wo = await look(page);
  check(`${L} 막힌 전달: 목록 위에 까닭`, wo.pop && wo.pop.stuck === 1, wo.pop);
  await shotTo(page, `${L}-warn-open`);
  // 대기 글 없이 에이전트 글 하나가 방금 실패
  await reset(0, { fail: true });
  const f = await look(page);
  check(`${L} 실패만: 단추가 실패 수, 경고색, 에이전트 글은 줄로 안 보임`, f.pill && f.pill.kind === 'failed' && f.pill.text === (lang === 'ko' ? '전달 실패 1' : 'Failed 1') && f.pill.warnColor && !f.lines.length && !f.pop, f.pill);
  await openQueue(page); await sleep(200);
  check(`${L} 실패만: 목록에 실패한 글`, ((await look(page)).pop || {}).failed === 1);
  await shotTo(page, `${L}-failed-open`);

  // 목록에서 고치는 중: 바깥 누르기, 새 글, Thread, 단추로는 잃지 않는다
  await reset(5); await stubEdit(page); await openQueue(page);
  await page.click('[data-role=queue-pop] [data-delivery="dfake1"] [data-action="delivery-edit"]');
  await page.waitForSelector('[data-role=queue-pop] [data-role=delivery-edit-input]', { timeout: 5000 });
  await page.fill('[data-role=delivery-edit-input]', 'draft in the list');
  const kept = async (what, where) => { const g = await look(page); check(`${L} ${where}에서 고치던 글: ${what} 뒤에도 남는다`, g.draft === (where === '목록' ? 'draft in the list' : 'draft in the line') && (where !== '목록' || !!g.pop) && !(await edits(page)).some((x) => /^release/.test(x)), { draft: g.draft, pop: !!g.pop, calls: await edits(page) }); return g; };
  await outside(); await sleep(200); await kept('바깥 누르기', '목록');
  await shotTo(page, `${L}-edit-list`);
  await page.click('[data-role=queue-pill]'); await sleep(200); await kept('단추 누르기', '목록');
  const newer = (from, k) => page.evaluate(({ from, k, name }) => { const { api, getState } = window.__mt; const s = [...getState().sessions.values()].find((x) => x.name === name); const now = Date.now(); for (let i = from; i < from + k; i++) api.emit('delivery', { deliveryId: `dfake${i}`, sessionId: s.sessionId, name, status: 'queued', reason: 'working', origin: 'human', text: `Newer sample message ${i}`, chars: 22, createdAt: now + i, seq: now + i, editing: false }); }, { from, k, name: LIVE[2] });
  await newer(20, 3); await sleep(200); await kept('새 글 셋', '목록');
  await page.click('[data-action=thread-toggle]'); await sleep(300); await kept('Thread 펼침', '목록');
  await page.click('[data-action=thread-toggle]'); await sleep(200);
  await page.focus('[data-role=delivery-edit-input]'); await page.keyboard.press('Escape'); await sleep(200);
  const e1 = await look(page);
  check(`${L} 글 칸의 Esc는 고치기만 되돌린다`, e1.draft == null && !!e1.pop && (await edits(page)).includes('release:dfake1'), await edits(page));
  await page.keyboard.press('Escape'); await sleep(200);
  check(`${L} 다음 Esc가 목록을 접는다`, !(await look(page)).pop);

  // 붙잡기가 풀려 보내지면 묶음째 사라진다: 말없이 잃지 않고 알린다
  await reset(5); await stubEdit(page); await openQueue(page);
  await page.click('[data-role=queue-pop] [data-delivery="dfake2"] [data-action="delivery-edit"]');
  await page.waitForSelector('[data-role=queue-pop] [data-role=delivery-edit-input]', { timeout: 5000 });
  await page.evaluate((name) => { const { api, getState } = window.__mt; const s = [...getState().sessions.values()].find((x) => x.name === name); api.emit('delivery', { deliveryId: 'dfake2', sessionId: s.sessionId, name, status: 'sent', editing: false }); }, LIVE[2]);
  await sleep(300);
  const gone = await page.evaluate(() => document.body.innerText);
  check(`${L} 목록에서 고치던 글이 보내지면 알린다`, gone.includes(lang === 'ko' ? '이미 보냈습니다' : 'Already sent') && !(await edits(page)).some((x) => /^release/.test(x)));

  // 이름이 가장 긴(32자) 세션이어도 단추와 글이 남는다
  await reset(1);
  await page.evaluate(() => { const { api, getState } = window.__mt; const d = getState().deliveries.get('dfake0'); api.emit('delivery', { ...d, name: 'session-name-with-32-characters-' }); }); await sleep(200);
  const ln = (await look(page)).lines[0];
  check(`${L} 긴 이름: 단추가 줄 안에 다 보이고 글도 남는다`, ln && ln.acts.length === 3 && ln.actsIn && ln.textW >= 40 && ln.h <= 30, ln);
  await shotTo(page, `${L}-longname`);

  // 글이 하나뿐일 때도 사람 글 줄에서 바로 보낸다(목록을 펼치지 않고)
  await reset(1); await stubEdit(page);
  await page.click('.mt-deliveries [data-delivery="dfake0"] [data-action="delivery-now"]'); await sleep(200);
  check(`${L} 글 하나: 줄의 바로 보내기가 그 글을 보낸다`, (await edits(page)).join() === 'now:dfake0' && !(await look(page)).pop, await edits(page));

  // 사람 글 줄에서 고치는 중
  await reset(1); await stubEdit(page);
  await page.click('.mt-deliveries [data-delivery="dfake0"] [data-action="delivery-edit"]');
  await page.waitForSelector('.mt-deliveries [data-role=delivery-edit-input]', { timeout: 5000 });
  await page.fill('[data-role=delivery-edit-input]', 'draft in the line');
  await outside(); await sleep(200); await kept('바깥 누르기', '줄');
  await newer(20, 3); await sleep(200);
  const l3 = await kept('새 글 셋', '줄');
  check(`${L} 새 글 둘과 고치는 줄만`, l3.lines.length === 3 && l3.lines[2].id === 'dfake0', l3.lines.map((x) => x.id));
  await openQueue(page); await sleep(200); await kept('목록 펼침', '줄');
  await shotTo(page, `${L}-edit-line`);
  await outside(); await sleep(200);
  check(`${L} 고치는 동안 바깥 누르기는 목록도 접지 않는다`, !!(await look(page)).pop);
  await page.click('[data-action=thread-toggle]'); await sleep(300);
  const lt = await kept('Thread 펼침', '줄');
  check(`${L} Thread를 펼치면 고치는 줄만 남는다`, lt.lines.length === 1 && !lt.pop, lt.lines.map((x) => x.id));
  await page.focus('[data-role=delivery-edit-input]'); await page.keyboard.press('Enter'); await sleep(300);
  const saved = await page.evaluate(() => window.__qp.find((x) => x.method === 'delivery.update'));
  check(`${L} Enter로 저장`, saved && saved.deliveryId === 'dfake0' && saved.text === 'draft in the line' && (await look(page)).draft == null, saved);

  // 세션 맵: 단추 줄이 덮개 밑이라 명령줄 바로 위에서 누른다
  await reset(5);
  await page.evaluate(() => document.activeElement && document.activeElement.blur());
  await page.click('[data-action=mission-rail]');
  await page.waitForSelector('[data-role=mission]', { timeout: 20000 }); await sleep(1000);
  const m = await look(page);
  check(`${L} 맵: 단추 하나가 명령줄 위에서 눌린다`, m.pills === 1 && m.pill.inBar && m.pill.top && within(m.pill.box, m.stage) && m.lines.length === 2, m.pill);
  await shotTo(page, `${L}-map`);
  await openQueue(page); await sleep(250);
  const mo = await look(page);
  check(`${L} 맵: 목록이 판 안에 펼쳐지고 단추와 겹치지 않는다`, mo.pop && within(mo.pop.box, mo.stage) && !hit(mo.pop.box, mo.pill.box) && !hit(mo.pop.box, mo.bar), { pop: mo.pop, stage: mo.stage });
  await shotTo(page, `${L}-map-open`);
  await page.keyboard.press('Escape'); await sleep(250);
  const mc = await look(page);
  check(`${L} 맵: Esc는 목록부터 접고 맵은 남긴다`, !mc.pop && mc.map);
  await page.evaluate(() => document.activeElement && document.activeElement.blur());
  await page.keyboard.press('Escape'); await sleep(500);
  check(`${L} 맵을 닫으면 단추가 단추 줄로 돌아온다`, await page.evaluate(() => !document.querySelector('[data-role=mission]') && !!document.querySelector('[data-role=chips] [data-role=queue-pill]')));
}

async function shot() {
  const { app, page } = await launch({ log, args: [`--remote-debugging-port=${BOARD.cdp}`, '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'] });
  try {
    await awayWin(app);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.waitForFunction((n) => window.__mt.getState().sessions.size >= n, LIVE.length, { timeout: 30000 });
    await sleep(2500); // 처음 화면이 사라진 뒤
    for (const lang of LANG === 'all' ? ['ko', 'en'] : [LANG]) {
      call('settings.set', { key: 'language', value: lang });
      await page.waitForFunction((l) => document.documentElement.lang === l, lang, { timeout: 10000 });
      for (const size of SIZES) {
        await winSize(app, page, size.w, size.h);
        await setSidebar(page, size.sidebar);
        await round(app, page, lang, size);
      }
    }
  } finally { await closeApp(app); }
}

async function clean() {
  for (const s of sessions()) { try { atrium('kill', s.sessionId, '--yes', '--delete'); } catch (e) { log('끄기 실패', s.name, e.message.slice(0, 120)); } }
  try { log(atrium('terminal', 'stop', '--yes').trim().slice(0, 200)); } catch (e) { log('terminal stop', e.message.slice(0, 200)); }
  try { log(atrium('backend', 'stop').trim().slice(0, 200)); } catch (e) { log('backend stop', e.message.slice(0, 200)); }
}

try {
  if (STAGE === 'setup') await setup();
  else if (STAGE === 'shot') await shot();
  else await clean();
} catch (e) { check('시험이 끝까지 돌았다', false, e.stack || e.message); }
const fail = results.filter((x) => !x.ok);
log(`결과 ${results.length - fail.length}/${results.length}${fail.length ? ` 실패: ${fail.map((x) => x.name).join(' | ')}` : ''}`);
fs.writeFileSync(path.join(OUT, `results-${STAGE}-${LANG}.json`), JSON.stringify(results, null, 1));
process.exit(fail.length ? 1 : 0);
