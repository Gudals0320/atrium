// 읽기 화면 창 시험(PC 카드와 휴대폰, 한국어·영어). 보는 것: 기본은 터미널, 스위치 하나로 모든 카드가 바뀌고 터미널을 붙이지 않는다, 맨 위 세션 정보와 아래 상태 칸(권한·폴더·브랜치·맥락·비용), 사람 글은 오른쪽·세션과 판 글은 왼쪽,
//   도구 줄과 실패, 대화 끝 줄(일함·오류)과 노란 줄(묻는 중), 끝났거나 빈 세션에는 줄이 없음, 잠든 카드는 잠든 화면, "터미널에서 답하기", 새로 쓰인 것이 붙는 것과 끝 따라가기, 멀리 간 카드에는 아무것도 없음, SDK 얼굴,
//   휴대폰은 기기마다 하나이고 다시 불러와도 남음, 고정·알림 단추는 이름 패널, 노란 줄이 질문 카드를 엶, 움직임 끔 설정
// live만 진짜 haiku 한 턴을 쓴다. 나머지에는 모델 턴이 없다: 셸 세션을 띄워 두고 페이지 안에서 Claude 세션처럼 꾸민다. 대화 기록은 지어낸 것이고, 읽기는 이 프로세스가 실제 ReadView(backend/src/read-view.mjs)로 답한다.
// 따로 띄운 개발용 판(atrium-dev-readview, 48141, backend/.dev/rv-*)과 휴대폰 흉내 프록시 48241만 쓴다. 그림·결과는 experiments/read-view-impl/(저장소 밖)
// 실행(앱 빌드 뒤): sh scripts/clean-env.sh node app/test/e2e/read-view.mjs <setup|pc|room|subs|heads|phone|mem|live|echo|pend|stop>  (room: PC 카드의 대화 끝 아래 빈 자리, subs: 아래에 붙은 서브에이전트 줄, heads: 답의 제목. 휴대폰 쪽은 phone 안에)
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { labDir } from './lib/lab.mjs';

const WHAT = process.argv[2] || 'pc', BOARD = 'atrium-dev-readview', PORT = '48141', SIM = 48241;
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev'), OUT = path.join(REPO, 'experiments', 'read-view-impl');
const CONVOS = labDir('mtask-readview-projects'), DIR = labDir('mtask-readview-a');
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_|MT_HERDR|CLAUDECODE|CLAUDE_CODE_|CLAUDE_EFFORT|CLAUDE_PID|CLAUDE_AGENT_SDK|ELECTRON_RUN_AS_NODE)/.test(k)) delete process.env[k];
process.env.MT_E2E_OUT = path.relative(path.join(REPO, 'experiments'), OUT);
const { NAME, LOGIN, LAPTOP_A } = await import('./p59-lib.mjs');
const ENV = {
  ATRIUM_TERMINAL_SESSION: BOARD, ATRIUM_HERDR_SESSION: BOARD, ATRIUM_PORT: PORT, ATRIUM_DATA_DIR: path.join(DEV, 'rv-data'), ATRIUM_APP_USERDATA: path.join(DEV, 'rv-app'),
  ATRIUM_CLAUDE_PROJECTS: CONVOS, ATRIUM_CLAUDE_DESKTOP: 'none', ATRIUM_TEST_PREFIX: 'readview-none-', ATRIUM_USAGE_PROBE: 'off',
  ATRIUM_TAILSCALE: path.join(REPO, 'app', 'test', 'e2e', 'p49-fake-tailscale.mjs'), P49_FAKE_TS_PORT: PORT, ATRIUM_WEB_HOSTS: NAME + ':' + SIM + ',localhost:' + SIM,
};
Object.assign(process.env, ENV);
for (const d of WHAT === 'stop' ? [OUT] : [OUT, CONVOS, DIR]) fs.mkdirSync(d, { recursive: true });
if (WHAT !== 'stop') fs.writeFileSync(path.join(DIR, 'README.md'), '# mtask-readview-a\n');
const { logger, sleep, launch, closeApp } = await import('./harness.mjs');
(await import('./p9-guard.mjs')).assertTestBoard(ENV, { root: DEV });
const { Backend } = await import('../../../backend/src/backend.mjs');
const { Store } = await import('../../../backend/src/store.mjs');
const { newRuntime } = await import('../../../backend/src/state.mjs');
const { ReadView } = await import('../../../backend/src/read-view.mjs');
const { claudeSubagentProgress } = await import('../../../backend/src/claude-subagents.mjs');

const log = logger('read-view-' + WHAT), results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); log((ok ? 'PASS ' : 'FAIL ') + name + (detail === '' ? '' : ' — ' + JSON.stringify(detail).slice(0, 1200))); };
const atrium = (...a) => execFileSync(process.execPath, [path.join(REPO, 'backend', 'bin', 'atrium.mjs'), '--dev', ...a], { encoding: 'utf8', env: process.env, timeout: 180000 });
const call = (m, p = {}) => JSON.parse(atrium('--json', 'call', m, JSON.stringify(p)));
const NAMES = ['rv-work', 'rv-done', 'rv-ask', 'rv-error', 'rv-sleep', 'rv-long', 'rv-empty', 'rv-sdk'];

// ---------- 지어낸 대화 ----------
const T0 = Date.now() - 600000, iso = (s) => new Date(T0 + s * 1000).toISOString();
let toolNo = 0;
const L = {
  user: (s, text) => ({ type: 'user', timestamp: iso(s), message: { role: 'user', content: text } }),
  text: (s, text) => ({ type: 'assistant', timestamp: iso(s), message: { role: 'assistant', content: [{ type: 'text', text }] } }),
  use: (s, id, name, input) => ({ type: 'assistant', timestamp: iso(s), message: { role: 'assistant', content: [{ type: 'tool_use', id, name, input }] } }),
  done: (s, id, bad, out = 'ok') => ({ type: 'user', timestamp: iso(s), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: out, ...(bad ? { is_error: true } : {}) }] } }),
};
const run = (s, name, input, bad) => { const id = 't' + (++toolNo); return [L.use(s, id, name, input), L.done(s, id, bad)]; };
const file = (n) => labDir('mtask-readview-a\\src\\' + n);
const TASK = '로그인 화면의 단추가 좁은 폭에서 두 줄로 꺾입니다. 한 줄로 나오게 고치고 시험도 돌려 주세요.';
const FROMHEAD = '단추 줄은 네가 맡고 표는 @rv-long이 맡는다. 겹치는 파일은 form.css 하나다. 고치기 전에 서로 알린다. 끝나면 바뀐 파일 이름과 시험 수만 보고한다. 설명은 짧게 적고, 화면 그림은 저장소 밖에 둔다. 모르는 것은 추측하지 말고 묻는다.\n\n1. 폭 320, 393에서 본다\n2. 두 언어로 본다\n3. 시험을 돌린다';
const base = () => [L.user(1, TASK), ...run(4, 'Read', { file_path: file('form.jsx') }), ...run(5, 'Read', { file_path: file('form.css') }), ...run(6, 'Grep', { pattern: 'btn-row' }), L.text(9, '단추 줄이 `flex-wrap: wrap`이라 꺾입니다. 글자 크기는 두고 **여백만** 줄이겠습니다.'),
  L.user(12, FROMHEAD), ...run(16, 'Edit', { file_path: file('form.css'), old_string: 'OLDSECRET', new_string: 'NEWSECRET' }), ...run(17, 'Bash', { command: 'npm test -- form' }, true), ...run(20, 'Edit', { file_path: file('form.css'), old_string: 'OLDSECRET', new_string: 'NEWSECRET' }), ...run(21, 'Bash', { command: 'npm test -- form' }),
  L.use(24, 's' + (++toolNo), 'Bash', { command: 'atrium prompt rv-long "form.css의 단추 줄을 고쳤다"' }), L.done(25, 's' + toolNo)];
const ANSWER = '고쳤습니다. 단추가 폭 320에서도 한 줄로 나옵니다.\n\n- `form.css`: 단추 줄 여백 12 → 6\n- 시험 24개 통과\n\n| 폭 | 전 | 후 |\n|---|---|---|\n| 320 | 두 줄 | 한 줄 |\n| 393 | 한 줄 | 한 줄 |';
const tasks = () => [['1', '원인 찾기'], ['2', '고치기'], ['3', '시험'], ['4', '보고']].flatMap(([n, s]) => { const id = 'k' + (++toolNo); return [L.use(3, id, 'TaskCreate', { subject: s }), L.done(3, id, false, 'Task #' + n + ' created successfully: ' + s)]; });
const CONVO = {
  'rv-work': () => [...base().slice(0, 1), ...tasks(), ...run(3, 'TaskUpdate', { taskId: '1', status: 'completed' }), ...run(3, 'TaskUpdate', { taskId: '2', status: 'in_progress' }), ...base().slice(1), L.use(30, 'open1', 'Bash', { command: 'npm test', description: '전체 시험 돌리기' })],
  'rv-done': () => [...base(), L.text(40, ANSWER), L.user(42, '[Atrium] @rv-long과의 연결을 끊었습니다')],
  'rv-ask': () => [...base(), L.use(30, 'ask1', 'Bash', { command: 'git push origin main' })],
  'rv-error': () => [...base(), L.text(30, '이어서 보고서를 쓰겠습니다.')],
  'rv-sleep': () => [...base(), L.text(40, ANSWER)],
  'rv-long': () => Array.from({ length: 60 }, (_, i) => [L.user(i * 5, '질문 ' + (i + 1)), ...run(i * 5 + 1, 'Read', { file_path: file('f' + i + '.js') }), L.text(i * 5 + 2, '답 ' + (i + 1) + '. ' + '이 줄은 길게 이어집니다. '.repeat(6))]).flat(),
  'rv-sdk': () => [...base(), L.text(40, ANSWER)],
};
const face = { idle: { state: 'ready', turn: { startedAt: T0, endedAt: T0 + 192000 }, lastAnswerAt: T0 + 192000 } };
const PATCH = () => { const now = Date.now(); return {
  'rv-work': { state: 'working', turn: { startedAt: now - 192000, endedAt: null } }, 'rv-done': face.idle,
  'rv-ask': { state: 'waiting', waitingSince: now - 60000, turn: { startedAt: now - 90000 }, ask: { kind: 'permission', tool: 'Bash', question: 'Do you want to proceed?', summary: 'Bash: git push origin main', since: now - 60000, choices: [{ n: 1, label: 'Yes' }, { n: 2, label: 'No' }] } },
  'rv-error': { state: 'error', error: { message: '사용 한도에 닿았습니다. 오후 3시에 풀립니다.' }, line: { kind: 'error', text: '사용 한도에 닿았습니다. 오후 3시에 풀립니다.' }, turn: { startedAt: T0, endedAt: T0 + 60000 } },
  'rv-sleep': { ...face.idle, state: 'sleeping', sleep: { at: now - 3600000, scope: 'session' } }, 'rv-long': face.idle, 'rv-empty': { state: 'ready' },
  'rv-sdk': { ...face.idle, billing: 'sdk', sdk: { alive: true }, sdkFace: { usage: { turns: 3, last: { input: 1200, output: 850, cacheRead: 42000, cost: 0.034 }, total: { cost: 0.21 } } } },
}; };
// 이 프로세스 안의 판 흉내: 실제 ReadView가 지어낸 기록 파일과 전달 기록을 읽는다
function reader(ids) {
  const dir = fs.mkdtempSync(path.join(DEV, 'rv-convo-'));
  const b = new Backend({ quietMs: 600000, port: 0, logDir: dir });
  b.store = new Store(path.join(dir, 'board.db')); b.sessions = new Map(); b.log = () => {};
  for (const n of [...NAMES, 'head']) {
    const s = { sessionId: ids[n] || 'x-' + n, name: n, cwd: DIR, kind: n === 'rv-sdk' ? 'claude' : 'claude', origin: 'board', agentName: n, workspaceKey: null, rt: newRuntime({ kind: 'claude', hooked: true }), createdAt: T0, permissionMode: 'default', settingsPath: '', hookToken: '' };
    s.rt.transcriptPath = path.join(dir, n + '.jsonl'); b.sessions.set(s.sessionId, s); b.store.insertSession({ ...s, runtime: s.rt });
    if (CONVO[n]) fs.writeFileSync(s.rt.transcriptPath, CONVO[n]().map((x) => JSON.stringify(x) + '\n').join(''));
    b.store.insertDelivery({ deliveryId: 'in-' + n, sessionId: s.sessionId, text: FROMHEAD, status: 'confirmed', createdAt: T0 + 11000, origin: 'agent', fromSession: 'x-head' });
  }
  for (const n of NAMES) if (n !== 'rv-long') b.store.insertDelivery({ deliveryId: 'out-' + n, sessionId: ids['rv-long'], text: 'form.css의 단추 줄을 고쳤다', status: 'confirmed', createdAt: T0 + 24500, origin: 'agent', fromSession: ids[n] });
  const info = b.sessions.get(ids['rv-done']); info.permissionMode = 'acceptEdits'; info.git = { isRepo: true, branch: 'worktree-form', isWorktree: true, changedFiles: 2 };
  b.sessions.get(ids['rv-work']).permissionMode = 'bypassPermissions';
  b.cfg = { ...b.cfg, dataDir: dir }; fs.mkdirSync(path.join(dir, 'tmp', 'statusline'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'tmp', 'statusline', ids['rv-done'] + '.json'), JSON.stringify({ key: 'k', at: 1, out: Buffer.from('Opus 5.6 (high) | Context 120k/1M \x1b[32m61%\x1b[0m | Usage 5h 7% | Cost $1.25').toString('base64') }));
  const rv = new ReadView(b), cache = new Map(), at = (n) => b.sessions.get(ids[n] || 'x-' + n);
  const progress = (s) => (s.rt.turn && s.rt.turn.startedAt ? claudeSubagentProgress({ transcript: s.rt.transcriptPath, turnStartedAt: s.subFrom || s.rt.turn.startedAt, now: Date.now(), cache }) : null);
  b.progress = { view: progress };
  // 지어낸 서브에이전트: [{ id, name, ago(초 전에 시작), end(초 전에 끝남), how: 'ok'|'bad'|'cut', step: [도구, 입력] | '글' }]
  const subs = (n, list, turn) => {
    const s = at(n), sub = path.join(dir, n, 'subagents'), t0 = Date.now(), T = (ago) => new Date(t0 - ago * 1000); fs.rmSync(sub, { recursive: true, force: true }); fs.mkdirSync(sub, { recursive: true }); cache.clear();
    s.rt.turn = turn; s.subFrom = turn.startedAt;
    for (const x of list) {
      const f = path.join(sub, 'agent-' + x.id + '.jsonl'), l = [{ ...L.user(0, '맡은 일'), isSidechain: true, timestamp: T(x.ago).toISOString() }];
      if (x.step) l.push(step(x.step));
      if (x.end != null) l.push({ type: 'assistant', isSidechain: true, timestamp: T(x.end).toISOString(), isApiErrorMessage: x.how === 'bad' || undefined, message: { role: 'assistant', content: [{ type: 'text', text: '끝' }], stop_reason: 'end_turn' } });
      fs.writeFileSync(f, l.map((o) => JSON.stringify(o) + '\n').join('')); if (x.end != null) fs.utimesSync(f, T(x.end), T(x.end));
      fs.writeFileSync(path.join(sub, 'agent-' + x.id + '.meta.json'), JSON.stringify({ description: x.name, spawnDepth: 1, ...(x.end != null && x.how !== 'cut' ? { finished: true } : {}), ...(x.how === 'cut' ? { stoppedByUser: true } : {}) }));
    }
    return progress(s);
  };
  const step = (x) => ({ type: 'assistant', isSidechain: true, timestamp: new Date().toISOString(), message: { role: 'assistant', stop_reason: 'tool_use', content: [typeof x === 'string' ? { type: 'text', text: x } : { type: 'tool_use', id: 'z' + (++toolNo), name: x[0], input: x[1] }] } });
  const subStep = (n, id, x) => fs.appendFileSync(path.join(dir, n, 'subagents', 'agent-' + id + '.jsonl'), JSON.stringify(step(x)) + '\n');
  // 지어낸 전달: [글, 상태, { origin, from, reason }]. 보낸 때는 지금
  const sends = (n, l) => l.forEach(([text, status, x = {}], i) => { const deliveryId = 'p-' + n + '-' + i, t = Date.now() - 2000 + i * 10; b.store.insertDelivery({ deliveryId, sessionId: at(n).sessionId, text, status: 'queued', createdAt: t, origin: x.origin || 'human', fromSession: x.from || null }); if (status !== 'queued') b.store.updateDelivery(deliveryId, { status, reason: x.reason || null, ...(status === 'cancelled' || status === 'failed' ? {} : { sentAt: t + 5 }), ...(status === 'confirmed' ? { confirmedAt: t + 6 } : {}) }); });
  return { read: (p) => rv.read(p), subs, subStep, sends, put: (n, list) => fs.writeFileSync(path.join(dir, n + '.jsonl'), list.map((x) => JSON.stringify(x) + '\n').join('')), add: (n, list) => fs.appendFileSync(path.join(dir, n + '.jsonl'), list.map((x) => JSON.stringify(x) + '\n').join('')) };
}
// 페이지 안: 셸 세션을 Claude 세션처럼 꾸미고, 읽기·바꾸기 요청을 가로챈다
const FAKE = ({ patch, phone }) => {
  const api = window.__mt.api, call0 = api.call.bind(api), emit0 = api.emit.bind(api);
  window.__patch = patch; window.__calls = [];
  const fix = (r) => (r && window.__patch[r.sessionId] ? { ...r, kind: 'claude', hooked: true, model: 'claude-opus-5-6', lastActivityAt: Date.now(), ...window.__patch[r.sessionId] } : r);
  const all = () => (phone ? [...window.__mtMobile.state().rows.values()] : [...window.__mt.getState().sessions.values()]);
  const push = () => { if (phone) { const s = window.__mtMobile.state(); emit0('$open', { phone: true, full: false, rows: all().map(fix), gone: [], rev: s.rev, boot: s.boot }); } else for (const s of all()) if (window.__patch[s.sessionId]) emit0('session.updated', fix(s)); };
  window.__set = (id, x) => { window.__patch[id] = { ...window.__patch[id], ...x }; push(); };
  api.call = async (m, p, o) => {
    window.__calls.push(m);
    const id = p && (p.session || p.sessionId);
    (window.__last = window.__last || {})[m] = p;
    if (m === 'session.read' && window.__patch[id]) return window.__read(p).then((r) => (window.__pen ? window.__pen(r, id) : r));
    if (m === 'session.editResend' && window.__patch[id]) { await new Promise((z) => setTimeout(z, 900)); return window.__editAnswer; }
    if (m === 'session.editCheck' && window.__patch[id]) { await new Promise((z) => setTimeout(z, 250)); return window.__checkAnswer; }
    if (!window.__real && ['session.wake', 'session.keys', 'session.send'].includes(m)) return {};
    if (m === 'session.stopTurn' && window.__patch[id]) return window.__stopAnswer || { sent: true };
    if (phone && window.__scheds && /^schedule\./.test(m)) { // 지어낸 예약
      const S = window.__scheds, v = S.find((x) => x.id === p.id);
      if (m === 'schedule.list') return { schedules: S.filter((x) => x.status === 'active' || x.status === 'failed') };
      if (m === 'schedule.get') return { ...v, fullText: v.text };
      v.status = m === 'schedule.cancel' ? 'cancelled' : 'active'; setTimeout(() => emit0('schedule.updated', v), 0); return { ...v };
    }
    const r = await call0(m, p, o);
    return m === 'phone.session' && window.__patch[id] ? { ...r, row: fix(r.row), ask: window.__patch[id].ask || null, error: window.__patch[id].error ? window.__patch[id].error.message : null } : r;
  };
  window.__emit = emit0;
  api.emit = (ev, d) => emit0(ev, ev === 'session.updated' ? fix(d) : ev === 'phone.row' ? { ...d, row: fix(d.row) } : ev === '$open' && d && d.rows ? { ...d, rows: d.rows.map(fix) } : d);
  push();
};
const idsOf = () => Object.fromEntries(call('session.list').map((s) => [s.name, s.sessionId]));
const patchBy = (ids, over = {}) => Object.fromEntries(Object.entries(PATCH()).map(([n, x]) => [ids[n], { ...x, ...(over[n] || {}) }]));

async function setup() {
  log(atrium('backend', 'start').trim().slice(0, 300)); await sleep(1500);
  call('workspace.open', { path: DIR, select: true }); call('settings.set', { key: 'language', value: 'ko' });
  const have = new Set(call('session.list').map((s) => s.name));
  for (const n of NAMES) if (!have.has(n)) call('session.spawn', { cwd: DIR, kind: 'shell', name: n });
  await sleep(3000);
  check('셸 여덟이 떴다', NAMES.every((n) => idsOf()[n]), Object.keys(idsOf()));
}
const AWAKE = ['--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'];
async function openWin(size = [1600, 960]) {
  const { app, page } = await launch({ log, env: { ...ENV }, args: AWAKE });
  const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  await app.evaluate(({ BrowserWindow, screen }, [w, h]) => { const b = BrowserWindow.getAllWindows()[0]; b.setContentSize(w, h); b.setPosition(Math.min(...screen.getAllDisplays().map((d) => d.bounds.x)) - w - 200, 40); }, size);
  await sleep(1500);
  return { app, page, errs };
}
const fly = async (page, name, zoom = 1) => { await page.evaluate(([n, z]) => { const st = window.__mt.getState(); const s = [...st.sessions.values()].find((x) => x.name === n), r = st.nodes.get(s.sessionId); st.setViewport({ x: innerWidth / 2 - (r.x + r.w / 2) * z, y: innerHeight / 2 - (r.y + r.h / 2) * z, zoom: z }); }, [name, zoom]); await sleep(1500); };
const N = (n) => '.mt-node[data-name="' + n + '"]';
const LOOK = (sel) => { const e = document.querySelector(sel); if (!e) return null; const log = e.querySelector('[data-role=read-log]'), lb = log && log.getBoundingClientRect(), now = e.querySelector('[data-role=read-now]'); const side = (q) => [...e.querySelectorAll(q)].map((x) => { const b = x.getBoundingClientRect(); return { l: Math.round(b.left - lb.left), r: Math.round(lb.right - b.right), head: (x.querySelector('b') || {}).textContent || null, cut: x.classList.contains('cut') }; });
  return { read: !!e.querySelector('[data-role=read-view]'), term: !!e.querySelector('.xterm'), seg: (e.querySelector('[data-role=face-switch]') || { dataset: {} }).dataset.on || null, me: lb ? side('[data-role=read-me]') : [], peer: lb ? side('[data-role=read-peer]') : [], sent: lb ? side('[data-role=read-sent]') : [], n: log ? +log.dataset.n : 0,
    tools: [...e.querySelectorAll('[data-action=read-tools]')].map((x) => x.textContent), bad: e.querySelectorAll('[data-role=read-bad]').length, k: now && now.dataset.k, now: now && now.querySelector('.txt').textContent, time: ((now && now.querySelector('[data-role=read-time]')) || {}).textContent || null, steps: now ? now.querySelectorAll('.steps i').length : 0, atEnd: log ? log.scrollHeight - log.scrollTop - log.clientHeight < 3 : null, wide: log ? log.scrollWidth - log.clientWidth : 0, html: e.innerHTML.length, secret: /OLDSECRET|NEWSECRET/.test(e.innerHTML), empty: !!e.querySelector('[data-role=read-empty]'), intro: (e.querySelector('[data-role=read-intro]') || {}).textContent || null,
    perm: (e.querySelector('[data-role=read-perm]') || { dataset: {} }).dataset.perm || null, git: (e.querySelector('[data-role=read-git]') || {}).textContent || null, bar: (e.querySelector('[data-role=read-status]') || {}).textContent || null }; };

async function pc() {
  const ids = idsOf(), rd = reader(ids); call('settings.set', { key: 'cardFace', value: 'term' });
  const { app, page, errs } = await openWin();
  try {
    await page.exposeFunction('__read', (p) => rd.read(p));
    await page.evaluate(FAKE, { patch: patchBy(ids) }); await sleep(800);
    const look = (n) => page.evaluate(LOOK, N(n)), shot = (n, f) => page.locator(N(n)).screenshot({ path: path.join(OUT, f + '.png') }).catch((e) => log('그림 ' + f + ' ' + e.message.slice(0, 100)));
    await fly(page, 'rv-done'); let r = await look('rv-done');
    check('기본은 터미널이다', r.term && !r.read && r.seg === 'term', r);
    await page.click(N('rv-done') + ' [data-action=face-read]'); await sleep(1800); r = await look('rv-done');
    check('읽기로 바꾸면 대화가 보이고 터미널은 떨어진다', r.read && !r.term && r.seg === 'read' && !(await page.evaluate((id) => window.__mt.terms.has(id), ids['rv-done'])), { read: r.read, term: r.term });
    check('사람 글은 오른쪽, 세션 글·판 알림은 이름과 함께 왼쪽, 보낸 글은 받는 이름이 적힌 칸', r.me.length === 1 && r.me[0].r < r.me[0].l && r.peer.length === 2 && r.peer.every((x) => x.l < x.r) && r.peer[0].head === '@head' && r.peer[1].head === 'Atrium' && r.sent.length === 1 && /@rv-long에게 보냄/.test(r.sent[0].head), { me: r.me, peer: r.peer, sent: r.sent });
    check('긴 세션 글은 접혀 있다', r.peer[0].cut === true);
    check('도구 줄은 수로 보이고 실패는 펼치지 않아도 보인다', /파일 2개 읽음/.test(r.tools[0]) && /1개 고침/.test(r.tools[1]) && /명령 2번/.test(r.tools[1]) && r.bad === 1, r.tools);
    check('바뀐 글은 어디에도 없다', !r.secret); check('끝난 세션에는 지금 줄이 없다', r.k === null, { now: r.now });
    check('맨 위 세션 정보와 아래 상태 칸', /Claude Code/.test(r.intro || '') && r.perm === 'edits' && /worktree-form/.test(r.git || '') && /워크트리/.test(r.git) && /변경 2/.test(r.git) && /61%/.test(r.bar) && /120k\/1M/.test(r.bar) && /7%/.test(r.bar) && /\$1\.25/.test(r.bar), { intro: r.intro, perm: r.perm, git: r.git, bar: r.bar });
    check('끝에서 시작하고 옆으로 넘치지 않는다', r.atEnd && r.wide <= 0, { atEnd: r.atEnd, wide: r.wide }); await shot('rv-done', 'pc-done');
    await page.locator(N('rv-done') + ' [data-action=read-tools]').nth(1).click(); await sleep(400);
    const rows = await page.$$eval(N('rv-done') + ' [data-role=read-row]', (l) => l.map((x) => x.textContent)); check('누르면 파일 이름과 명령 목록이 열린다', rows.length === 4 && /form\.css/.test(rows[0]) && /npm test/.test(rows[1]) && /실패/.test(rows[1]), rows); await shot('rv-done', 'pc-tools-open');
    await page.click(N('rv-done') + ' [data-action=read-fold]'); await sleep(200); check('접힌 글이 펴진다', (await look('rv-done')).peer[0].cut === false);

    await fly(page, 'rv-work'); r = await look('rv-work'); check('한 카드에서 고르면 다른 카드도 읽기가 된다', r.read && !r.term && call('settings.get').settings.cardFace === 'read', { read: r.read, term: r.term }); check('일하는 중: 설명, 시간, 단계', r.k === 'work' && r.now === '명령 실행 중: 전체 시험 돌리기' && /^9분/.test(r.time) /* 턴이 아니라 그 명령의 시간 */ && r.steps === 4, { now: r.now, time: r.time, steps: r.steps }); await shot('rv-work', 'pc-work');
    rd.add('rv-work', [L.done(31, 'open1'), L.text(32, '시험이 **끝났습니다**.')]); await sleep(3200);
    let live = await page.locator(N('rv-work') + ' [data-role=read-answer]').last().textContent(); r = await look('rv-work'); check('새로 쓰인 답이 붙고 끝을 따라간다', /끝났습니다/.test(live) && r.atEnd, { live, now: r.now });
    await page.evaluate((s) => { document.querySelector(s + ' [data-role=read-log]').scrollTop = 0; }, N('rv-work')); await sleep(300); rd.add('rv-work', [L.text(33, '한 줄 더')]); await sleep(3000);
    check('위를 보고 있으면 끌려 내려가지 않는다', (await page.evaluate((s) => document.querySelector(s + ' [data-role=read-log]').scrollTop, N('rv-work'))) === 0);
    const anim = () => page.evaluate((s) => document.querySelector(s).getAnimations({ subtree: true }).filter((a) => a.effect.getTiming().iterations === Infinity).map((a) => a.effect.getTiming().easing + '|' + a.effect.getKeyframes()[0].easing), N('rv-work') + ' .rv');
    const a1 = await anim(); check('되풀이 움직임은 steps()뿐이다', a1.length >= 1 && a1.every((x) => /steps/.test(x)), a1);
    await page.evaluate(() => { document.documentElement.dataset.workLight = 'off'; }); const a2 = await anim(); check('작업 빛 설정이 끔이면 움직이지 않는다', a2.length === 0, a2); await page.evaluate(() => { document.documentElement.dataset.workLight = 'on'; });

    await fly(page, 'rv-error'); r = await look('rv-error'); check('오류 글이 아래 줄에 보인다', r.k === 'err' && /한도/.test(r.now), r.now); await shot('rv-error', 'pc-error');
    await fly(page, 'rv-empty'); r = await look('rv-empty'); check('빈 세션', r.empty && r.k === null, r.now); await shot('rv-empty', 'pc-empty');
    await fly(page, 'rv-sleep'); r = await look('rv-sleep'); const w0 = await page.evaluate(() => window.__calls.filter((x) => x === 'session.wake').length);
    const w1 = await page.evaluate(() => window.__calls.filter((x) => x === 'session.wake').length);
    check('잠든 세션은 읽기로 바꿔도 잠든 화면이고 깨우지 않는다', !r.read && !r.term && w0 === w1, { read: r.read, term: r.term, w0, w1 }); await shot('rv-sleep', 'pc-sleep');
    await fly(page, 'rv-long'); r = await look('rv-long'); check('긴 대화는 최근 것만 그린다', r.n <= 30 && r.atEnd, { n: r.n }); await shot('rv-long', 'pc-long');
    const first = () => page.evaluate((s) => { const g = document.querySelector(s + ' [data-role=read-log]'); g.scrollTop = 0; return g.dataset.n; }, N('rv-long'));
    await first(); await page.click(N('rv-long') + ' [data-action=read-older]'); await sleep(900); const m1 = await page.evaluate((s) => { const g = document.querySelector(s + ' [data-role=read-log]'); return { n: +g.dataset.n, top: g.scrollTop }; }, N('rv-long'));
    check('이전 대화 더 보기: 더 그리고 보던 자리에 남는다', m1.n > 30 && m1.top > 100, m1);
    await fly(page, 'rv-sdk'); r = await look('rv-sdk'); check('SDK 얼굴: 같은 모양, 입력 칸·멈추기·금액이 있고 스위치는 없다', r.read && r.seg === null && r.me.length === 1 && !!(await page.$(N('rv-sdk') + ' [data-role=sdk-text]')) && !!(await page.$(N('rv-sdk') + ' [data-action=sdk-stop]')) && !!(await page.$(N('rv-sdk') + ' [data-role=sdk-turn-cost]')), { now: r.now }); await shot('rv-sdk', 'pc-sdk');
    await fly(page, 'rv-ask'); r = await look('rv-ask'); check('묻는 중: 노란 줄과 단추', r.k === 'ask' && /명령을 실행해도/.test(r.now), r.now); await shot('rv-ask', 'pc-ask');
    call('settings.set', { key: 'language', value: 'en' }); await sleep(800); r = await look('rv-ask'); check('영어', r.now === 'Asking to run a command' && /2 files read/.test(r.tools[0]), { now: r.now, tools: r.tools }); await shot('rv-ask', 'pc-ask-en'); await fly(page, 'rv-work'); await shot('rv-work', 'pc-work-en');
    call('settings.set', { key: 'language', value: 'ko' }); await fly(page, 'rv-ask');
    await page.click(N('rv-ask') + ' [data-action=read-terminal]'); await sleep(2500);
    const foc = await page.evaluate((s) => { const e = document.querySelector(s); return { term: !!e.querySelector('.xterm'), read: !!e.querySelector('.rv'), focus: e.contains(document.activeElement) && document.activeElement.className }; }, N('rv-ask')); check('터미널에서 답하기: 그 카드가 터미널이 되고 초점이 간다', foc.term && !foc.read && /xterm/.test(foc.focus || ''), foc);
    await fly(page, 'rv-work'); check('그 카드만 터미널이고 나머지는 읽기 그대로다', (await look('rv-work')).read);
    await page.evaluate((id) => window.__set(id, { state: 'ready', ask: null, turn: { startedAt: Date.now() - 9000, endedAt: Date.now() } }), ids['rv-ask']); await fly(page, 'rv-ask'); await sleep(2500); r = await look('rv-ask'); check('질문이 풀리면 읽기로 돌아온다', r.read && !r.term, { read: r.read, term: r.term });
    await page.evaluate(() => { const st = window.__mt.getState(); st.setViewport({ x: -60000, y: -60000, zoom: 1 }); }); await sleep(2600);
    check('화면 밖 카드에는 아무것도 없다', (await page.evaluate(() => [document.querySelectorAll('.rv').length, window.__mt.getState().readers.length])).join() === '0,0');
    await fly(page, 'rv-done', 0.15); check('멀리 있는 카드도 그리지 않는다', (await page.$$('.rv')).length === 0);
    const box = await page.evaluate(() => { const st = window.__mt.getState(); const l = [...st.nodes.entries()].filter(([id]) => st.sessions.has(id)).map(([, r]) => r); return { x: Math.min(...l.map((r) => r.x)), y: Math.min(...l.map((r) => r.y)), r: Math.max(...l.map((r) => r.x + r.w)), b: Math.max(...l.map((r) => r.y + r.h)) }; });
    await page.evaluate((b) => { const st = window.__mt.getState(), z = Math.min(innerWidth / (b.r - b.x), innerHeight / (b.b - b.y)) * 0.94; st.setViewport({ x: innerWidth / 2 - ((b.x + b.r) / 2) * z, y: innerHeight / 2 - ((b.y + b.b) / 2) * z, zoom: z }); }, box); await sleep(2000); await page.screenshot({ path: path.join(OUT, 'pc-board.png') });
    check('페이지 오류 없음', !errs.length, errs);
  } finally { await closeApp(app); }
}
// PC 카드의 대화 끝 아래 빈 자리: 낮은·보통·높은 카드, 이어 쓰기, 빈 자리 안에서 올림, 위를 읽는 중, 이전 대화, 크기·배율, 짧은 대화, SDK 카드
async function room() {
  const ids = idsOf(), rd = reader(ids), tag = process.env.RV_SHOT || 'after'; call('settings.set', { key: 'cardFace', value: 'read' }); call('settings.set', { key: 'language', value: 'ko' });
  const { app, page, errs } = await openWin([1500, 1560]); let no = 0;
  try {
    await page.exposeFunction('__read', (p) => rd.read(p)); await page.evaluate(FAKE, { patch: patchBy(ids) }); await sleep(800);
    await page.evaluate((names) => { const st = window.__mt.getState(); names.forEach((n, i) => { const s = [...st.sessions.values()].find((x) => x.name === n); st.nodes.set(s.sessionId, { ...st.nodes.get(s.sessionId), x: i * 3000, y: 0 }); }); st.nodes = new Map(st.nodes); }, NAMES); // 그림에 다른 카드가 겹치지 않게
    const put = async (n, w, h, zoom = 1) => { await page.evaluate(([name, W, H]) => { const st = window.__mt.getState(), s = [...st.sessions.values()].find((x) => x.name === name), r = st.nodes.get(s.sessionId); st.nodes.set(s.sessionId, { ...r, w: W, h: H }); st.nodes = new Map(st.nodes); window.__mt.setFocus(null); }, [n, w, h]); await fly(page, n, zoom); };
    const see = (n) => page.evaluate((s) => { const c = document.querySelector(s), g = c && c.querySelector('[data-role=read-log]'); if (!g) return null; const z = g.getBoundingClientRect().width / g.offsetWidth, B = g.getBoundingClientRect(), all = [...g.querySelectorAll('[data-role=read-now], .rv-ans, .rv-tools, [data-role=read-me], [data-role=read-peer]')], last = all[all.length - 1], R = g.querySelector('.rv-room'), foot = c.querySelector('[data-role=read-foot]');
      return { h: g.clientHeight, left: Math.round(g.scrollHeight - g.scrollTop - g.clientHeight), scroll: g.scrollHeight - g.clientHeight, top: Math.round(g.scrollTop), under: last ? Math.round((B.bottom - last.getBoundingClientRect().bottom) / z) : null, last: last && (last.dataset.role || last.className), room: R ? R.offsetHeight : null, below: Math.round((foot.getBoundingClientRect().top - B.bottom) / z), text: R ? R.textContent : '' }; }, N(n));
    const to = (n, up) => page.evaluate(([s, u]) => { const g = document.querySelector(s + ' [data-role=read-log]'); g.scrollTop = g.scrollHeight - g.clientHeight - u; }, [N(n), up]).then(() => sleep(300));
    const shot = (n, f) => page.locator(N(n)).screenshot({ path: path.join(OUT, 'room-' + tag + '-' + f + '.png') }).catch((e) => log('그림 ' + f + ' ' + e.message.slice(0, 100)));
    const want = (h) => Math.min(200, Math.max(24, (h - 16) * 0.25)), near = (a, b, d = 2) => Math.abs(a - b) <= d, one = (n) => rd.add(n, [L.user(400 + ++no, '새 질문 ' + no), L.text(400 + no, '새 글 ' + no + '. ' + '한 줄 더 이어집니다. '.repeat(no * 4))]), has = (n) => page.evaluate(([s, k]) => document.querySelector(s + ' [data-role=read-log]').textContent.includes('새 글 ' + k + '.'), [N(n), no]);
    for (const [f, w, h, z] of [['small', 420, 260, 1], ['normal', 640, 500, 1], ['tall', 720, 1300, 1]]) for (const n of ['rv-long', 'rv-work']) {
      await put(n, w, h, z); const x = await see(n); await shot(n, f + (n === 'rv-work' ? '-work' : ''));
      check(f + ' ' + n + ': 끝에서 시작하고 마지막 줄 아래가 높이의 4분의 1쯤(24~200) 비어 있다', x.left <= 1 && (x.scroll > 0 ? near(x.under, want(x.h)) : x.under >= want(x.h)) && x.below === 0 && !x.text && (n === 'rv-long' || x.last === 'read-now'), { ...x, want: Math.round(want(x.h)) });
    }
    await put('rv-long', 640, 500); await page.evaluate((id) => window.__set(id, { state: 'working', turn: { startedAt: Date.now() - 5000, endedAt: null } }), ids['rv-long']); await sleep(600); let x = await see('rv-long'); const R = x.room || 0; // 일하는 동안만 기록을 이어 읽는다
    for (let i = 0; i < 3; i++) { one('rv-long'); await sleep(2600); x = await see('rv-long'); check('새 글이 붙어도 끝을 따라간다 ' + (i + 1), (await has('rv-long')) && x.left <= 1 && near(x.under, want(x.h)), x); }
    await to('rv-long', R - 5); one('rv-long'); await sleep(2600); x = await see('rv-long'); check('빈 자리 안에서만 올렸으면 끝으로 친다', R > 40 && (await has('rv-long')) && x.left <= 1, x);
    await to('rv-long', R + 60); const t0 = (await see('rv-long')).top; one('rv-long'); await sleep(2600); x = await see('rv-long'); check('마지막 글이 잘릴 만큼 올렸으면 그 자리에 머문다', (await has('rv-long')) && x.top === t0 && x.left > R + 60, { t0, ...x });
    await to('rv-long', 0); for (const [w, h] of [[640, 380], [640, 620], [500, 500]]) { await put('rv-long', w, h); x = await see('rv-long'); check('카드 크기를 바꿔도 끝에 머문다 ' + w + 'x' + h, x.left <= 1 && near(x.under, want(x.h)), x); }
    await put('rv-long', 640, 500); for (const z of [0.7, 1.3]) { await fly(page, 'rv-long', z); x = await see('rv-long'); check('판 배율 ' + z, x && x.left <= 1 && near(x.under, want(x.h)), x); } await fly(page, 'rv-long');
    const at = await page.evaluate((s) => { const g = document.querySelector(s + ' [data-role=read-log]'); g.scrollTop = 0; const e = g.querySelector('[data-role=read-me]'); window.__held = e; return e.getBoundingClientRect().top; }, N('rv-long')); await sleep(300);
    await page.click(N('rv-long') + ' [data-action=read-older]'); await sleep(900); const now = await page.evaluate(() => window.__held.isConnected && window.__held.getBoundingClientRect().top); check('이전 대화를 받아도 보던 글이 움직이지 않는다', near(now, at, 1), { at, now });
    // 짧은 대화: 카드에 다 들어가면 스크롤이 없다. 빈 자리는 남은 만큼만
    await put('rv-done', 640, 1300); x = await see('rv-done'); check('짧은 대화에는 스크롤이 없다', x.scroll <= 0, x);
    const H = 1300 - x.under + Math.round((x.room || 0) / 4); await put('rv-done', 640, H); x = await see('rv-done'); check('겨우 들어가는 대화에도 스크롤이 없다', x.scroll <= 0 && x.under < want(x.h), { H, ...x });
    const more = page.locator(N('rv-done') + ' [data-action=read-tools]').nth(1); await more.click(); await sleep(500); x = await see('rv-done'); check('도구 줄을 펼쳐 넘치면 빈 자리가 온전히 생기고, 누른 줄은 제자리에 있다', x.scroll > 0 && near(x.room, want(x.h)) && x.top === 0, x);
    await more.click(); await sleep(500); x = await see('rv-done'); check('접으면 스크롤이 다시 없어진다', x.scroll <= 0, x);
    await put('rv-empty', 420, 260); check('빈 세션에는 빈 자리도 스크롤도 없다', await page.evaluate((s) => { const g = document.querySelector(s + ' [data-role=read-log]'); return !g.querySelector('.rv-room'); }, N('rv-empty')));
    await put('rv-sdk', 640, 500); x = await see('rv-sdk'); check('SDK 카드(바로 아래 입력 칸)는 그대로', x.room === null && near(x.under, 10), x); await shot('rv-sdk', 'sdk');
    check('페이지 오류 없음', !errs.length, errs);
  } finally { await closeApp(app); }
}

// 아래의 도는 일 덩어리(RunBlock.jsx) 가운데 서브에이전트. 셸·모더레이터·워커와 함께일 때는 run-block.mjs
const SUBS = {
  one: [{ id: 'a', name: '로그인 폼 조사', ago: 65, step: ['Read', { file_path: file('auth.js') }] }],
  three: [{ id: 'a', name: '로그인 폼 조사', ago: 65, step: ['Read', { file_path: file('auth.js') }] }, { id: 'b', name: '전체 시험 돌리기', ago: 60, step: ['Bash', { command: 'npm test' }] }, { id: 'c', name: '문서 찾기', ago: 58, end: 40, how: 'ok' }],
  eight: [...'abcde'].map((id, i) => ({ id, name: '갈래 ' + (i + 1), ago: 90 - i, step: ['Grep', { pattern: 'btn-row ' + i }] })).concat([{ id: 'f', name: '끝난 갈래', ago: 80, end: 30, how: 'ok' }, { id: 'g', name: '실패한 갈래', ago: 80, end: 20, how: 'bad' }, { id: 'h', name: '취소한 갈래', ago: 80, end: 10, how: 'cut' }]),
};
const SEE = (sel) => { const e = document.querySelector(sel), q = (s) => e.querySelector(s), box = (x) => { if (!x) return null; const b = x.getBoundingClientRect(); return { t: Math.round(b.top), b: Math.round(b.bottom), l: Math.round(b.left), r: Math.round(b.right) }; }, x = q('[data-role=read-runs]'), bar = x && x.classList.contains('bar'), k = x && (bar ? x : q('[data-role=read-subs]')), hd = k && k.querySelector(bar ? '.sum' : '.hd'), g = q('[data-role=read-log]'), ls = q('[data-role=read-runs-list]'), now = q('.rv-now.foot');
  const rows = [...e.querySelectorAll('[data-role=read-sub]')].filter((r) => r.offsetParent);
  const edge = (y) => { const a = y.querySelector('.ro > :first-child'), b = q('.rv-now.tail .rv-dot'), c = y.querySelector('.ro .t'), d = [...e.querySelectorAll('.rv-work .chev')].pop(), h = y.querySelector('.hd .up svg'); return { l: a && b ? box(a).l - box(b).l : 99, r: c && d ? box(c).r - box(d).r : 99, up: c && h ? box(c).r - box(h).r : 99 }; }; // 대화의 "생각하는 중" 표시·도구 줄 끝과 어긋난 만큼
  return { on: !!x, head: hd ? [...hd.querySelectorAll('.n, em, .cut')].filter((y) => y.offsetParent).map((y) => y.textContent).join(' ') : '', bad: ((q('[data-role=read-runs-error]') || {}).textContent) || null, badCut: hd && hd.querySelector('em, .at') ? hd.querySelector('em, .at').getBoundingClientRect().right > hd.querySelector('.up').getBoundingClientRect().left + 1 : false, title: hd && (hd.querySelector('.ti') || {}).textContent, isBar: !!bar, full: !!q('.ro.full'), plain: x && getComputedStyle(x).backgroundColor === 'rgba(0, 0, 0, 0)' && getComputedStyle(x).borderTopWidth === '0px', edge: x && edge(x), open: !!k && k.dataset.open === '1', rows: rows.map((r) => [r.querySelector('b').textContent, r.dataset.state, r.querySelector('.w').textContent, (r.querySelector('.t') || {}).textContent]),
    box: box(x), log: box(g), bar: box(q('[data-role=read-status]')), ask: box(now), btn: box(document.querySelector('.rv-float > .mt-ms-overbtn')), foot: box(q('[data-role=read-foot]')), wide: x ? x.scrollWidth - x.clientWidth : 0, logWide: g ? g.scrollWidth - g.clientWidth : 0, listH: ls ? ls.clientHeight : 0, listOver: ls ? ls.scrollHeight - ls.clientHeight : 0, cardH: e.querySelector('.rv').clientHeight, atEnd: g ? g.scrollHeight - g.scrollTop - g.clientHeight < 2 : null, chip: !!q('[data-role=progress-chip]'), secret: /맡은 일/.test(x ? x.textContent : '') }; };
async function subs() {
  const ids = idsOf(), rd = reader(ids); call('settings.set', { key: 'cardFace', value: 'read' }); call('settings.set', { key: 'language', value: 'ko' });
  const { app, page, errs } = await openWin();
  try {
    await page.exposeFunction('__read', (p) => rd.read(p)); await page.evaluate(FAKE, { patch: patchBy(ids) }); await sleep(800);
    await page.evaluate((names) => { const st = window.__mt.getState(); names.forEach((n, i) => { const s = [...st.sessions.values()].find((x) => x.name === n); st.nodes.set(s.sessionId, { ...st.nodes.get(s.sessionId), x: i * 3000, y: 0 }); }); st.nodes = new Map(st.nodes); }, NAMES);
    const put = async (n, w, h) => { await page.evaluate(([name, W, H]) => { const st = window.__mt.getState(), s = [...st.sessions.values()].find((x) => x.name === name), r = st.nodes.get(s.sessionId); st.nodes.set(s.sessionId, { ...r, w: W, h: H }); st.nodes = new Map(st.nodes); window.__mt.setFocus(null); }, [n, w, h]); await fly(page, n); };
    const see = (n) => page.evaluate(SEE, N(n)), shot = (n, f) => page.locator(N(n)).screenshot({ path: path.join(OUT, 'subs-' + f + '.png') }).catch((e) => log('그림 ' + f + ' ' + e.message.slice(0, 100)));
    const give = async (n, list, { ended = false, state = 'working', orch = false } = {}) => { const turn = { startedAt: Date.now() - 100000, endedAt: ended ? Date.now() - 5000 : null }, p = rd.subs(n, list, turn); await page.evaluate(([id, x]) => window.__set(id, x), [ids[n], { state, turn, ...(orch ? { subs: null, orch: { on: true, progress: p } } : { subs: p }) }]); await sleep(2600); };
    const tap = async (n, a = 'read-subs') => { await page.click(N(n) + ' [data-action=' + a + ']'); await sleep(300); };
    const under = (x) => x.on && x.box.b === x.bar.t && x.log.b <= x.box.t + 1 && x.wide <= 0 && !x.secret; // 대화와 상태 칸 사이
    await put('rv-work', 640, 500); let x = await see('rv-work'); check('서브에이전트가 없으면 줄도 없다', !x.on);
    await give('rv-work', SUBS.one); x = await see('rv-work'); check('하나: 첫 갈래가 시작하면 나온다', under(x) && x.head === '' && x.rows.length === 1 && x.atEnd, x); await shot('rv-work', 'pc-1'); check('바탕과 선이 없고 양 끝이 "생각하는 중"·도구 줄과 같다', x.plain && Math.abs(x.edge.l) <= 1 && Math.abs(x.edge.r) <= 1, x.edge); await page.focus(N('rv-work') + ' [data-role=read-sub]'); await page.keyboard.press('Shift'); await give('rv-work', SUBS.three); check('하나에서 여럿이 되어도 포커스가 덩어리 안에 이어진다', await page.evaluate((s) => document.querySelector(s + ' .rv-runs').contains(document.activeElement), N('rv-work'))); await give('rv-work', SUBS.one);
    await tap('rv-work', 'read-run-text'); x = await see('rv-work'); check('줄을 누르면 잘린 글이 다 보인다', x.full && x.rows.length === 1 && under(x), x); await tap('rv-work', 'read-run-text'); check('다시 누르면 한 줄이다', !(await see('rv-work')).full);
    await give('rv-work', SUBS.three); x = await see('rv-work');
    check('셋: 머리줄과 줄마다 이름·지금 하는 일·시간, 도는 것 먼저', under(x) && x.title === '서브에이전트' && x.head === '2개 작업 중 · 1개 끝남' && Math.abs(x.edge.l) <= 1 && Math.abs(x.edge.r) <= 1 && Math.abs(x.edge.up) <= 1 && x.rows.map((r) => r.slice(0, 3).join('|')).join('/') === '로그인 폼 조사|running|파일 읽기: auth.js/전체 시험 돌리기|running|명령: npm test/문서 찾기|done|끝남' && x.rows[2][3] === '18초' && x.atEnd, x); await shot('rv-work', 'pc-3');
    check('읽기 화면에서는 머리의 칩을 빼고', !x.chip); const t1 = x.rows[0][3]; await sleep(2200); x = await see('rv-work'); check('시간이 흐르고 끝난 것은 그대로', x.rows[0][3] !== t1 && x.rows[2][3] === '18초', [t1, x.rows[0][3]]);
    rd.subStep('rv-work', 'a', ['Edit', { file_path: file('form.css'), old_string: 'OLDSECRET', new_string: 'NEWSECRET' }]); rd.subStep('rv-work', 'b', '정리합니다'); await sleep(2800); x = await see('rv-work'); check('하는 일이 바뀌면 따라 바뀐다', x.rows[0][2] === '파일 고치기: form.css' && x.rows[1][2] === '글 쓰는 중' && !/SECRET/.test(JSON.stringify(x)), x.rows);
    const anim = () => page.evaluate((s) => document.querySelector(s).getAnimations({ subtree: true }).filter((a) => a.effect.getTiming().iterations === Infinity).length, N('rv-work') + ' .rv-runs');
    const a1 = await anim(); await page.evaluate(() => { document.documentElement.dataset.workLight = 'off'; }); const a2 = await anim(); await page.evaluate(() => { document.documentElement.dataset.workLight = 'on'; }); check('도는 갈래만 움직이고 작업 빛을 끄면 멈춘다', a1 === 2 && a2 === 0, [a1, a2]);
    await page.evaluate((s) => { document.querySelector(s + ' [data-role=read-log]').scrollTop = 0; }, N('rv-work')); await sleep(300); const y = await see('rv-work'); check('대화를 올려도 제자리에 있다', y.box.t === x.box.t && y.box.b === x.box.b, [x.box, y.box]);
    await page.evaluate((s) => { const g = document.querySelector(s + ' [data-role=read-log]'); g.scrollTop = g.scrollHeight; }, N('rv-work'));
    await give('rv-work', SUBS.eight); x = await see('rv-work'); check('여덟: 여섯 줄이 넘어 머리줄로 접히고 실패한 줄은 남는다', under(x) && !x.open && x.rows.map((r) => r[1]).join() === 'failed' && x.head === '5개 작업 중 · 1개 끝남 · 실패 1 · 취소 1' && x.atEnd, x); await shot('rv-work', 'pc-8');
    await tap('rv-work'); x = await see('rv-work'); check('누르면 모두 보이고 높이는 카드의 40%까지, 대화는 끝에 머문다', under(x) && x.open && x.rows.length === 8 && x.listH <= x.cardH * 0.4 + 1 && x.atEnd && x.rows.slice(5).map((r) => r[1] + r[2]).join() === 'cancelled취소됨,failed실패,done끝남', x); await shot('rv-work', 'pc-8-open');
    await tap('rv-work'); x = await see('rv-work'); check('다시 누르면 접힌다', !x.open && x.rows.length === 1 && x.atEnd, x);
    await put('rv-work', 420, 260); await give('rv-work', SUBS.one); x = await see('rv-work'); check('낮은 카드는 수만 적은 한 줄(하나)', under(x) && x.isBar && x.head === '서브에이전트 1' && !x.rows.length && x.box.b - x.box.t < 40, x); await give('rv-work', SUBS.eight); x = await see('rv-work'); check('낮은 카드는 수만 적은 한 줄(여덟)', under(x) && x.isBar && x.head === '서브에이전트 5' && x.bad === '1' && !x.rows.length && x.box.b - x.box.t < 40, x); await shot('rv-work', 'pc-small'); await tap('rv-work', 'read-runs'); x = await see('rv-work'); check('낮은 카드도 누르면 목록이 열리고 안에서 스크롤한다', under(x) && x.rows.length === 8 && x.listOver > 0 && x.log.b - x.log.t > 30, x); await shot('rv-work', 'pc-small-open');
    await put('rv-done', 640, 500); await give('rv-done', SUBS.three, { ended: true, state: 'ready' }); x = await see('rv-done'); check('턴이 끝나도 백그라운드 갈래가 돌면 남는다', under(x) && x.rows.length === 3, x); await shot('rv-done', 'pc-background');
    rd.subStep('rv-done', 'a', ['Bash', { command: 'git status' }]); await sleep(2600); x = await see('rv-done'); check('턴이 끝난 뒤에도 하는 일이 바뀐다', x.rows[0][2] === '명령: git status', x.rows);
    const done = SUBS.three.map((s, i) => ({ ...s, end: 12 - i, how: 'ok' })); await give('rv-done', done, { ended: true, state: 'ready' }); check('다 끝나고 답을 냈으면 사라진다', !(await see('rv-done')).on);
    await give('rv-done', done); x = await see('rv-done'); check('다 끝났지만 아직 답을 쓰는 중이면 남는다', under(x) && x.head === '3개 끝남', x); await shot('rv-done', 'pc-finished');
    await put('rv-ask', 640, 500); await give('rv-ask', SUBS.three, { state: 'waiting' }); x = await see('rv-ask'); check('노란 답 줄도 함께 보인다', under(x) && x.ask && x.ask.b <= x.box.t + 1, { ask: x.ask, box: x.box }); await shot('rv-ask', 'pc-ask');
    call('settings.set', { key: 'language', value: 'en' }); await sleep(900); x = await see('rv-ask'); check('영어', x.title === 'Subagents' && x.head === '2 working · 1 done' && x.rows[0][2] === 'Reading: auth.js' && x.rows[2][2] === 'Done', x); await shot('rv-ask', 'pc-en'); call('settings.set', { key: 'language', value: 'ko' });
    await put('rv-sdk', 640, 500); await give('rv-sdk', SUBS.three); x = await see('rv-sdk'); check('SDK 카드도 같다', under(x) && x.rows.length === 3, x); await shot('rv-sdk', 'pc-sdk');
    await fly(page, 'rv-done'); await give('rv-done', SUBS.three, { orch: true }); x = await see('rv-done'); check('자체 오케스트레이션(OmO) 카드도 줄만 있고 머리의 칩은 없다', under(x) && x.rows.length === 3 && await page.evaluate((s) => !document.querySelector(s + ' [data-role=progress-chip]') && !!document.querySelector(s + ' [data-role=orch-tag]'), N('rv-done')), x); await page.evaluate((id) => window.__set(id, { orch: null }), ids['rv-done']);
    await fly(page, 'rv-done'); await give('rv-done', SUBS.three); await page.click(N('rv-done') + ' [data-action=face-term]'); await sleep(1800); check('터미널로 바꾸면 머리의 칩이 있다', await page.evaluate((s) => !!document.querySelector(s + ' [data-role=progress-chip]') && !document.querySelector(s + ' [data-role=read-runs]'), N('rv-done')));
    check('페이지 오류 없음', !errs.length, errs);
  } finally { await closeApp(app); }
}
async function phoneSubs({ pg, ids, go, rd }) {
  const size = async (w, h = 852) => { await pg.setViewportSize({ width: w, height: h }); await sleep(500); }, see = () => pg.evaluate(SEE, '[data-role=mp-session]'), shot = (f) => pg.screenshot({ path: path.join(OUT, 'subs-phone-' + f + '.png') }), hit = (a, b) => a && b && a.t < b.b && b.t < a.b;
  const tap = async () => { await pg.tap('[data-action=read-runs]'); await sleep(350); };
  const give = async (n, list, state = 'working') => { const turn = { startedAt: Date.now() - 100000, endedAt: state === 'ready' ? Date.now() - 5000 : null }; rd.subs(n, list, turn); await pg.evaluate(([id, x]) => window.__set(id, x), [ids[n], { state, turn }]); };
  for (const lang of ['ko', 'en']) {
    call('settings.set', { key: 'language', value: lang }); await sleep(900);
    for (const w of [320, 390]) for (const [n, k] of [[1, 'one'], [3, 'three'], [8, 'eight']]) {
      await size(w); await give('rv-done', SUBS[k], n === 1 ? 'ready' : 'working'); await go('rv-long'); await go('rv-done'); await sleep(900); const x = await see(), name = [lang, w, n + '개'].join(' ');
      check('휴대폰은 수만 적은 한 줄, 상태 칸도 한 줄: ' + name, x.on && !x.rows.length && x.head === (lang === 'ko' ? '서브에이전트 ' : 'Subagents ') + { 1: 1, 3: 2, 8: 5 }[n] && x.plain && x.box.b - x.box.t <= 48 && x.box.b === x.bar.t && x.bar.b - x.bar.t < 52 && x.wide <= 0 && x.logWide <= 0 && !hit(x.box, x.log) && !x.badCut && (x.bad || '') === (n < 8 ? '' : '1'), x);
      check('할 일 단추가 줄 위에 있다: ' + name, x.btn && x.btn.b <= x.box.t, { btn: x.btn, box: x.box }); await shot([lang, w, n].join('-'));
      await tap(); const o = await see(); check('누르면 목록이 열린다: ' + name, o.open && o.rows.length === n && o.wide <= 0 && o.listH <= o.cardH * 0.4 + 1 && o.btn.b <= o.box.t && o.box.b === x.box.b, o); await shot([lang, w, n, 'open'].join('-')); await tap(); const f = await see(); check('다시 누르면 접힌다: ' + name, !f.open && !f.rows.length);
    }
  }
  call('settings.set', { key: 'language', value: 'ko' }); await size(393); await give('rv-done', [], 'ready'); await go('rv-long'); await go('rv-done'); check('휴대폰: 서브에이전트가 없으면 줄도 없다', !(await see()).on);
}

// 답의 제목과 제목처럼 쓴 굵은 줄. RV_SHOT=before|after로 그림 이름을 가른다
const PARA = '로그인 화면의 단추 줄은 글자 크기를 그대로 두고 여백만 줄였습니다. **폭 320**에서도 한 줄로 나오고, 넓은 화면에서는 예전과 같습니다.';
const HEADS = {
  'rv-empty': ['## 무엇이 바뀌었나', PARA, '### 단추 줄', PARA, '- 여백 12 → 6\n- 글자 크기 그대로', '### 좁은 화면에서 긴 한국어 제목이 두 줄로 넘어갈 때도 잘 읽히는지 보는 제목', PARA, '## 남은 일', '표의 여백은 아직 그대로입니다.', '#### 작은 제목', PARA].join('\n\n'),
  'rv-error': ['고쳤습니다.', '**무엇이 바뀌었나**', PARA, '**단추 줄:**\n' + PARA, '- **여백** 12 → 6\n- **글자 크기**', '**남은 것:** 표의 여백은 그대로입니다.', '**이 문장은 제목이 아니라 강조한 문장입니다.**', PARA, '**확인한 것**', '| 폭 | 결과 |\n|---|---|\n| 320 | 한 줄 |', '**이렇게 고치겠습니다**', '- 하나\n- 둘', '**끝줄은 제목이 아님**'].join('\n\n'),
  'rv-done': ['## 확인한 결과', '단추 줄이 **좁은 폭에서만** 두 줄로 꺾였습니다. 원인은 글자 크기가 아니라 **여백**이었고, `form.css` 한 곳만 고치면 됩니다. 아래는 **무엇을 어떻게** 고칠지 정리한 것입니다.', '### 원인', '- **여백:** 단추마다 좌우 12px이라 **폭 320**에서 모자랍니다.\n- **줄 바꿈:** `flex-wrap: wrap`이라 **넘치는 순간** 다음 줄로 갑니다.\n- 글자 크기는 **그대로 두어도** 됩니다. 가장 긴 이름도 한 줄에 들어갑니다.', '**이렇게 고치겠습니다**', '1. 여백을 **12에서 6으로** 줄입니다.\n2. **가장 긴 이름**으로 폭 320, 390에서 봅니다.\n3. 시험을 **두 언어로** 돌립니다.', '### 폭마다 본 결과', '| 폭 | 전 | 후 |\n|---|---|---|\n| **320** | 두 줄 | **한 줄** |\n| 390 | 한 줄 | 한 줄 |', '## 남은 일', '**표의 여백:** 아직 그대로입니다. 단추와 **같은 값**으로 맞출지 정해 주세요. **급하지는 않습니다.** 지금도 표는 잘리지 않습니다.', '**영어 화면**: 이름이 길어 **따로 한 번** 더 봐야 합니다.'].join('\n\n'),
};
// 굵기 둘을 나란히: 긴 답 하나를 RV_BOLD(글/이름표)로
const BOLD = { a: [540, 620], b: [600, 680] };
async function heads() {
  const ids = idsOf(), rd = reader(ids), tag = process.env.RV_SHOT || 'after', name = (f) => path.join(OUT, 'heads-' + tag + '-' + f + '.png'); for (const [n, x] of Object.entries(HEADS)) rd.put(n, [L.user(1, '무엇을 고쳤는지 알려 주세요.'), L.text(9, x)]);
  const patch = patchBy(ids, { 'rv-error': { ...face.idle, error: null, line: null }, 'rv-empty': face.idle }), size = (sel) => { const q = document.querySelector(sel), px = (e) => parseFloat(getComputedStyle(e).fontSize), body = px(q.querySelector('.rv-ans p:not(:has(> .rv-bh))')); const of = (s) => [...q.querySelectorAll('.rv-ans ' + s)].map((e) => [e.textContent, +(px(e) / body).toFixed(2)]); return { h2: of('h2'), h3: of('h3'), h4: of('h4'), bh: of('.rv-bh'), b: of('strong:not(.rv-bh strong)'), w: [...q.querySelectorAll('.rv-ans strong:not(.rv-bh strong)')].map((e) => Number(getComputedStyle(e).fontWeight)), wide: q.querySelector('[data-role=read-log]').scrollWidth - q.querySelector('[data-role=read-log]').clientWidth, top: q.querySelector('.rv-ans').firstElementChild.firstElementChild.getBoundingClientRect().top - q.querySelector('.rv-ans').getBoundingClientRect().top }; };
  const judge = (where, n, x) => { if (tag !== 'after') return log(where + ' ' + JSON.stringify(x)); if (n === 'rv-empty') check(where + ': 제목은 단계마다 크기가 다르고 맨 앞 제목 위에는 빈 자리가 없다', x.h2.every((h) => h[1] >= 1.7) && x.h3.every((h) => h[1] > 1.4 && h[1] < x.h2[0][1]) && x.h4.every((h) => h[1] >= 1) && x.top <= 1 && x.wide <= 0, x); else check(where + ': 제목처럼 쓴 굵은 줄만 제목 모양이다', x.bh.map((h) => h[0]).join('/') === '무엇이 바뀌었나/단추 줄:/확인한 것/이렇게 고치겠습니다' && x.w.every((w) => w < 700) && x.bh.every((h) => h[1] > 1.4) && x.b.every((h) => h[1] === 1) && x.wide <= 0, x); };
  call('settings.set', { key: 'cardFace', value: 'read' }); const { app, page, errs } = await openWin([1500, 1300]);
  try {
    await page.exposeFunction('__read', (p) => rd.read(p)); await page.evaluate(FAKE, { patch }); await sleep(800);
    for (const [n, f] of [['rv-empty', 'h'], ['rv-error', 'bold']]) { await page.evaluate((name) => { const st = window.__mt.getState(), s = [...st.sessions.values()].find((x) => x.name === name), r = st.nodes.get(s.sessionId); st.nodes.set(s.sessionId, { ...r, w: 640, h: 900 }); st.nodes = new Map(st.nodes); }, n); await fly(page, n); await sleep(600); judge('PC', n, await page.evaluate(size, N(n))); await page.locator(N(n)).screenshot({ path: name('pc-' + f) }); }
    await page.evaluate((name) => { const st = window.__mt.getState(), s = [...st.sessions.values()].find((x) => x.name === name), r = st.nodes.get(s.sessionId); st.nodes.set(s.sessionId, { ...r, x: r.x - 6000, w: 640, h: 1080 }); st.nodes = new Map(st.nodes); }, 'rv-done'); await fly(page, 'rv-done');
    for (const [k, [b, l]] of Object.entries(tag === 'after' ? BOLD : { old: [700, 700] })) { await page.addStyleTag({ content: `.rv-ans strong { font-weight: ${b} !important; } .rv-ans strong.rv-lb, .rv-ans th strong { font-weight: ${l} !important; } :is(h1, h2, h3, h4, .rv-bh) > strong { font-weight: 700 !important; }` }); await sleep(500); await page.evaluate((s) => { document.querySelector(s + ' [data-role=read-log]').scrollTop = 9999; }, N('rv-done')); await sleep(200); await page.locator(N('rv-done')).screenshot({ path: name('pc-long-' + k) }); }
    check('페이지 오류 없음', !errs.length, errs);
  } finally { await closeApp(app); }
  await withPhone(ids, rd, async ({ pg, go }) => {
    await pg.evaluate((p) => { window.__patch = p; }, patch);
    for (const w of [390, 320]) { await pg.setViewportSize({ width: w, height: 1100 }); for (const [n, f] of [['rv-empty', 'h'], ['rv-error', 'bold']]) { await go(n); if (await pg.$('[data-action=face-read]:not(.on)')) await pg.tap('[data-action=face-read]'); await sleep(1200); judge('휴대폰 ' + w, n, await pg.evaluate(size, '[data-role=mp-session]')); await pg.evaluate(() => { document.querySelector('[data-role=read-log]').scrollTop = 0; }); await sleep(300); await pg.screenshot({ path: name('phone-' + w + '-' + f) }); } }
    await pg.setViewportSize({ width: 390, height: 1500 }); await go('rv-done'); await sleep(800);
    for (const [k, [b, l]] of Object.entries(tag === 'after' ? BOLD : { old: [700, 700] })) { await pg.addStyleTag({ content: `.rv-ans strong { font-weight: ${b} !important; } .rv-ans strong.rv-lb, .rv-ans th strong { font-weight: ${l} !important; } :is(h1, h2, h3, h4, .rv-bh) > strong { font-weight: 700 !important; }` }); await sleep(500); await pg.screenshot({ path: name('phone-long-' + k) }); }
  });
}

// 멈추기 단추와 비용 표시. 키는 판 흉내가 받는다(실제로 멈추는 것은 해 본 기록으로)
const HALT = (sel) => {
  const q = document.querySelector(sel), g = (s) => q.querySelector(s), box = (e) => { if (!e) return null; const r = e.getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right), t: Math.round(r.top), b: Math.round(r.bottom) }; };
  const st = g('[data-role=read-stop]'), btn = g('[data-action=read-stop]'), log = g('[data-role=read-log]'), now = g('.rv-now.tail'), c = g('[data-role=read-cost]'), at = btn && btn.getBoundingClientRect();
  const nowKids = now ? [...now.children].map((e) => e.getBoundingClientRect().right) : [];
  return { on: !!st, k: st && st.dataset.k, text: btn && btn.textContent, why: g('[data-role=read-stop-why]') ? g('[data-role=read-stop-why]').textContent : null, btn: box(btn), log: box(log), foot: box(g('[data-role=read-foot]')), now: box(now), nowRight: nowKids.length ? Math.round(Math.max(...nowKids)) : null, over: box(g('[data-action=mp-over-show]')),
    top: at ? btn.contains(document.elementFromPoint((at.left + at.right) / 2, (at.top + at.bottom) / 2)) : null, scroll: log && Math.round(log.scrollTop), wide: document.documentElement.scrollWidth - innerWidth, cost: c ? { text: c.innerText.replace(/\s+/g, ' '), title: c.title, billed: c.dataset.billed } : null, calls: window.__calls.filter((m) => m === 'session.stopTurn').length };
};
async function halt() {
  const ids = idsOf(), rd = reader(ids), pic = (f) => path.join(OUT, 'halt-' + f + '.png'); call('settings.set', { key: 'cardFace', value: 'read' }); call('settings.set', { key: 'language', value: 'ko' });
  const inside = (x) => x.on && x.top && x.btn.l >= x.log.l && x.btn.r <= x.log.r && x.btn.t >= x.log.t && x.btn.b <= x.foot.t; // 대화 칸 안, 상태 칸 위, 가려지지 않음
  const clear = (x) => !x.now || x.now.b <= x.btn.t || x.now.t >= x.btn.b || x.nowRight <= x.btn.l; // 지금 하는 일 줄과 겹치지 않는다
  const run = async (where, see, set, press, shot) => {
    const turn = () => ({ startedAt: Date.now() - 65000, endedAt: null }); let x;
    await set('rv-work', { state: 'working', turn: turn() }); x = await see(); check(where + ': 일하는 동안 멈추기가 보이고 지금 하는 일을 가리지 않는다', inside(x) && x.k === 'ready' && x.text === '멈추기' && clear(x) && x.wide <= 0, x); await shot('work');
    const n0 = x.calls; await press(); await sleep(250); x = await see(); check(where + ': 누르면 한 번 보내고 멈추는 중', x.k === 'busy' && x.text === '멈추는 중' && x.calls === n0 + 1, x); await shot('busy');
    await press(); await sleep(250); check(where + ': 멈추는 중에는 다시 보내지 않는다', (await see()).calls === n0 + 1);
    await sleep(5200); x = await see(); check(where + ': 5초 뒤에도 그대로면 말하고 다시 누를 수 있다', x.k === 'slow' && /아직 멈추지 않았습니다/.test(x.why) && x.text === '멈추기' && inside(x) && clear(x) && x.wide <= 0, x); await shot('slow');
    await press(); await sleep(250); check(where + ': 다시 누르면 다시 보낸다', (await see()).calls === n0 + 2);
    await set('rv-work', { state: 'ready', turn: { startedAt: Date.now() - 65000, endedAt: Date.now() } }); check(where + ': 멈추면 사라진다', !(await see()).on);
    await set('rv-work', { state: 'working', turn: turn() }); x = await see(); check(where + ': 새 턴에서는 처음으로 돌아온다', x.k === 'ready' && !x.why, x);
    await set.answer({ sent: false, reason: 'screen' }); await press(); await sleep(300); x = await see(); check(where + ': 보내지 못했으면 까닭을 보인다', x.k === 'no' && /다른 창이 열려 있어/.test(x.why) && inside(x) && x.wide <= 0, x); await shot('no'); await set.answer(null);
    await set('rv-work', { state: 'working', turn: turn() }); await set.scroll(0); x = await see(); check(where + ': 위로 올려 보는 동안에도 같은 자리에 보인다', inside(x) && x.scroll === 0, x); await shot('scrolled');
    await set('rv-work', { state: 'waiting', ask: { kind: 'permission', tool: 'Bash', question: 'Do you want to proceed?', summary: 'x', since: Date.now(), choices: [{ n: 1, label: 'Yes' }] } }); check(where + ': 질문이 떠 있으면 없다', !(await see()).on);
    for (const kind of ['codex', 'agy', 'omo', 'pi', 'dsh']) { await set('rv-work', { state: 'working', turn: turn(), ask: null, kind }); check(where + ': ' + kind, (await see()).on === (kind !== 'dsh')); }
    await set('rv-work', { state: 'working', kind: 'claude', turn: turn() });
  };
  const { app, page, errs } = await openWin();
  try {
    await page.exposeFunction('__read', (p) => rd.read(p)); await page.evaluate(FAKE, { patch: patchBy(ids) }); await sleep(800); await fly(page, 'rv-work');
    const set = async (n, x) => { await page.evaluate(([id, v]) => window.__set(id, v), [ids[n], x]); await sleep(700); }; set.answer = (a) => page.evaluate((v) => { window.__stopAnswer = v; }, a); set.scroll = async (y) => { await page.evaluate(([s, v]) => { document.querySelector(s + ' [data-role=read-log]').scrollTop = v; }, [N('rv-work'), y]); await sleep(300); };
    await run('PC', () => page.evaluate(HALT, N('rv-work')), set, () => page.click(N('rv-work') + ' [data-action=read-stop]', { force: true }), (f) => page.locator(N('rv-work')).screenshot({ path: pic('pc-' + f) }));
    await fly(page, 'rv-done'); let x = await page.evaluate(HALT, N('rv-done')); check('PC 비용: 구독 세션은 API 환산이고 청구가 아니라고 말한다', x.cost.text === 'API 환산 $1.25' && /청구되는 금액이 아닙니다/.test(x.cost.title) && x.cost.billed === '0', x.cost); check('쉬는 세션에는 멈추기가 없다', !x.on); await page.locator(N('rv-done')).screenshot({ path: pic('pc-cost') });
    await set('rv-done', { billing: 'api' }); x = await page.evaluate(HALT, N('rv-done')); check('PC 비용: 쓴 만큼 내는 세션은 금액만', x.cost.text === '$1.25' && x.cost.billed === '1' && /청구되는 비용/.test(x.cost.title), x.cost);
    await fly(page, 'rv-sdk'); await set('rv-sdk', { state: 'working', turn: { startedAt: Date.now() - 5000, endedAt: null } }); x = await page.evaluate(HALT, N('rv-sdk')); check('SDK 카드는 제 멈추기만 있다', !x.on);
    check('페이지 오류 없음', !errs.length, errs);
  } finally { await closeApp(app); }
  await withPhone(ids, rd, async ({ pg, go, errs: pe }) => {
    const S = '[data-role=mp-session]', set = async (n, x) => { await pg.evaluate(([id, v]) => window.__set(id, v), [ids[n], x]); await sleep(700); }; set.answer = (a) => pg.evaluate((v) => { window.__stopAnswer = v; }, a); set.scroll = async (y) => { await pg.evaluate((v) => { document.querySelector('[data-role=read-log]').scrollTop = v; }, y); await sleep(300); };
    for (const w of [390, 320]) {
      await pg.setViewportSize({ width: w, height: 780 }); await go('rv-work'); if (await pg.$('[data-action=face-read]:not(.on)')) await pg.tap('[data-action=face-read]'); await sleep(900);
      await run('휴대폰 ' + w, () => pg.evaluate(HALT, S), set, () => pg.tap('[data-action=read-stop]', { force: true }), (f) => pg.screenshot({ path: pic('phone-' + w + '-' + f) }));
      await go('rv-done'); await sleep(600); await pg.tap('[data-action=read-bar]'); await sleep(300); const x = await pg.evaluate(HALT, S); check('휴대폰 ' + w + ' 비용: 펼친 칸', x.cost && x.cost.text === 'API 환산 $1.25' && x.wide <= 0, x.cost); await pg.screenshot({ path: pic('phone-' + w + '-cost') });
    }
    check('휴대폰 페이지 오류 없음', !pe.length, pe);
  });
}

// 고쳐 다시 보내기의 창 쪽: 연필, 글 칸, 키, 실패했을 때의 글과 말. 판의 답은 지어낸다(실제 되돌리기는 backend/test/take-back.test.mjs와 실제 세션으로 본다)
const PEN = () => { window.__cut = null; window.__pen = async (r, id) => {
  const S = (window.__penAt = window.__penAt || {}); if (S[id] == null) { const a = await window.__read({ session: id }), m = (a.messages || []).filter((x) => x.role === 'user' && x.who && x.who.k === 'human').pop(); if (m) S[id] = m.seq; }
  const c = window.__cut; if (c && c.id === id && r.ok) { const fresh = { seq: c.at + 0.5, role: 'user', who: { k: 'human' }, at: Date.now(), text: c.text }; return { ...r, gone: [[S[id], c.at]], messages: r.firstSeq !== undefined ? r.messages.filter((x) => x.seq < S[id]).concat(fresh) : [fresh], lastSeq: c.at + 0.5, edit: c.at + 0.5 }; }
  return { ...r, edit: S[id] ?? null, ...(window.__older && r.messages ? { messages: r.messages.map((x) => (x.role === 'user' && x.who && x.who.k === 'human' ? { ...x, ed: true } : x)) } : {}) };
}; };
const FIX = (sel) => {
  const q = document.querySelector(sel), g = (s) => q.querySelector(s), R = (e) => { if (!e) return null; const r = e.getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right), t: Math.round(r.top), b: Math.round(r.bottom) }; };
  const pens = [...q.querySelectorAll('[data-action=read-edit]')], pen = pens[0], me = pen && pen.previousElementSibling, box = g('[data-role=read-editbox]'), ta = g('[data-field=read-edit]'), log = g('[data-role=read-log]');
  return { pens: pens.length, seen: pen ? getComputedStyle(pen).opacity === '1' : false, pen: R(pen), me: R(me), box: R(box), log: R(log), text: ta && ta.value, h: ta && [ta.clientHeight, ta.scrollHeight], focus: !!ta && document.activeElement === ta, k: box && box.dataset.k, why: g('[data-role=read-edit-why]') ? g('[data-role=read-edit-why]').textContent : null, note: g('[data-role=read-edit-note]') ? g('[data-role=read-edit-note]').textContent : null,
    n: (window.__calls || []).filter((m) => m === 'session.editResend').length, sends: (window.__calls || []).filter((m) => m === 'session.send').length, last: (window.__last || {})['session.editResend'], lastSend: (window.__last || {})['session.send'], mine: [...q.querySelectorAll('[data-role=read-me]')].map((e) => e.textContent), wide: document.documentElement.scrollWidth - innerWidth };
};
async function fix() {
  const ids = idsOf(), rd = reader(ids), pic = (f) => path.join(OUT, 'fix-' + f + '.png'); call('settings.set', { key: 'cardFace', value: 'read' }); call('settings.set', { key: 'language', value: 'ko' });
  const run = async (where, { page, sel, name, touch, set, flip }) => {
    const see = () => page.evaluate(FIX, sel), P = (a) => sel + ' [data-action=' + a + ']', hit = (a) => (touch ? page.tap(P(a)) : page.click(P(a))), shot = (f) => (touch ? page.screenshot({ path: pic(f) }) : page.locator(sel).screenshot({ path: pic(f) }));
    const show = () => (touch ? page.tap(sel + ' [data-role=read-mine] .rv-text') : page.hover(sel + ' [data-role=read-mine] .rv-text')), F = sel + ' [data-field=read-edit]', idle = { state: 'ready', turn: { startedAt: Date.now() - 9000, endedAt: Date.now() - 1000 }, ask: null };
    const answer = (a) => page.evaluate((v) => { window.__editAnswer = v; }, a), tag = where.replace(/ /g, '-');
    await page.evaluate(PEN); await set(name, idle); await sleep(600); await page.evaluate((s) => { const e = document.querySelector(s + ' [data-role=read-mine]'); if (e) e.scrollIntoView({ block: 'center' }); }, sel); if (!touch) await page.mouse.move(2, 2); await sleep(300);
    const a = await see(); check(where + ': 연필은 내 마지막 글 하나에만 있고 평소에는 보이지 않는다', a.pens === 1 && !a.seen, a); const old = a.mine[a.mine.length - 1];
    await show(); await sleep(300); let x = await see(); check(where + ': ' + (touch ? '누르면' : '올리면') + ' 말풍선 밑에 보이고 대화는 움직이지 않는다', x.seen && x.pen.t >= x.me.b && x.pen.r <= x.log.r && x.me.t === a.me.t && x.wide <= 0, x); await shot(tag + '-pen');
    await hit('read-edit'); await sleep(300); x = await see(); check(where + ': 누르면 그 자리에 온 글이 든 글 칸이 열린다', x.k === 'edit' && x.text === old && x.focus && x.pens === 0 && x.h[1] - x.h[0] <= 2 && x.box.l >= x.log.l && x.box.r <= x.log.r && x.wide <= 0, x); await shot(tag + '-box');
    await page.press(F, 'Escape'); await sleep(200); x = await see(); check(where + ': Esc는 취소', !x.box && x.n === 0 && x.mine[x.mine.length - 1] === old);
    await show(); await sleep(150); await hit('read-edit'); await sleep(200); await page.fill(F, '고친 글'); await page.evaluate((s) => document.querySelector(s).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, isComposing: true, keyCode: 229 })), F); await sleep(200);
    x = await see(); check(where + ': 한글을 조합하는 중의 Enter는 보내지 않는다', x.k === 'edit' && x.n === 0);
    if (touch) { await page.press(F, 'Enter'); x = await see(); check(where + ': 휴대폰의 Enter는 줄바꿈이고 단추로만 보낸다', x.n === 0 && x.text === '고친 글\n', x.text); await page.fill(F, '고친 글'); }
    else { await page.press(F, 'Shift+Enter'); x = await see(); check(where + ': Shift+Enter는 줄바꿈', x.n === 0 && x.text === '고친 글\n', x.text); await page.fill(F, '고친 글'); }
    await answer({ ok: false, at: 'none', reason: 'other_row' }); if (touch) await hit('read-edit-send'); else await page.press(F, 'Enter'); await sleep(250); x = await see(); check(where + ': 보내는 동안 잠기고 그렇게 적는다', x.k === 'busy' && x.n === 1 && /거두고 다시 보내는 중/.test(x.note) && x.last.text === '고친 글' && x.last.rec && x.last.seq != null, x); await shot(tag + '-busy');
    await sleep(1000); x = await see(); check(where + ': 실패하면 글을 쥔 채 바뀐 것이 없다고 말한다', x.k === 'fail' && x.text === '고친 글' && /바뀐 것은 없습니다/.test(x.why) && /터미널에서 확인/.test(x.why) && x.wide <= 0, x); await shot(tag + '-none');
    await flip('term'); await sleep(900); await flip('read'); await sleep(1500); x = await see(); check(where + ': 터미널을 보고 와도 글이 그대로다', x.text === '고친 글' && x.k === 'fail', x);
    await answer({ ok: false, at: 'stopped', reason: 'changed' }); await hit('read-edit-send'); await sleep(1300); x = await see(); check(where + ': 멈췄지만 거두지 못함', /멈췄지만/.test(x.why) && x.n === 2 && x.text === '고친 글', x.why);
    await answer({ ok: false, at: 'taken', reason: 'not_sent' }); await hit('read-edit-send'); await sleep(1300); x = await see(); check(where + ': 거뒀지만 보내지 못함', /거뒀지만/.test(x.why) && x.n === 3 && x.text === '고친 글', x.why); await shot(tag + '-taken');
    const n0 = x.sends; await hit('read-edit-send'); await sleep(500); x = await see(); check(where + ': 그 뒤로는 단추 하나로 보통 보내기', x.n === 3 && x.sends === n0 + 1 && x.lastSend.text === '고친 글', [x.sends, x.lastSend]);
    await page.evaluate(([id, t]) => { window.__cut = { id, at: 9e9, text: t }; }, [ids[name], '고친 글']); await set(name, { ...idle, lastActivityAt: Date.now() + 5 }); await sleep(900); x = await see(); check(where + ': 새 글이 오면 글 칸이 사라지고 옛 글도 없다', !x.box && x.mine[x.mine.length - 1] === '고친 글' && !x.mine.includes(old), x.mine);
    await set(name, { state: 'waiting', ask: { kind: 'permission', tool: 'Bash', question: 'q', summary: 'x', since: Date.now(), choices: [{ n: 1, label: 'Yes' }] } }); x = await see(); check(where + ': 질문이 떠 있으면 연필이 없다', x.pens === 0); await set(name, idle);
  };
  // 앞 메시지: 연필, 확인 한 줄, 파일 체크칸, 결과 한 줄
  const OLDER = (sel) => {
    const q = document.querySelector(sel), g = (s) => q.querySelector(s), T = (e) => (e ? Math.round(e.getBoundingClientRect().top - g('[data-role=read-log]').getBoundingClientRect().top + g('[data-role=read-log]').scrollTop) : null), b = g('[data-role=read-editbox]'), f = g('[data-field=read-edit-files]'), R = (e) => { const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right)]; };
    const pen = g('.rv-mine.old .rv-pen'), tops = [...q.querySelectorAll('[data-role=read-me]')].map(T), drop = g('[data-role=read-edit-drop]');
    return { olds: q.querySelectorAll('.rv-mine.old').length, pens: q.querySelectorAll('[data-action=read-edit]').length, tops, seen: pen ? getComputedStyle(pen).opacity === '1' : false, k: b && b.dataset.k, text: b && g('[data-field=read-edit]').value, drop: drop && drop.textContent, rows: drop ? Math.round(drop.clientHeight / parseFloat(getComputedStyle(drop).lineHeight)) : 0, files: f ? f.checked : null, small: b && b.querySelector('.files small') ? b.querySelector('.files small').textContent : null, btn: b && g('[data-action=read-edit-send]').textContent, why: g('[data-role=read-edit-why]') ? g('[data-role=read-edit-why]').textContent : null, wrote: g('[data-role=read-edit-wrote]') ? g('[data-role=read-edit-wrote]').textContent : null,
      out: b ? [...b.querySelectorAll('*')].filter((e) => R(e)[1] > R(b)[1] + 1 || R(e)[0] < R(b)[0] - 1).length : 0, wide: document.documentElement.scrollWidth - innerWidth, n: window.__calls.filter((m) => m === 'session.editResend').length, c: window.__calls.filter((m) => m === 'session.editCheck').length, last: (window.__last || {})['session.editResend'] };
  };
  const oldRun = async (where, { page, sel, name, touch, set }) => {
    const see = () => page.evaluate(OLDER, sel), P = (a) => sel + ' [data-action=' + a + ']', hit = (s) => (touch ? page.tap(s) : page.click(s)), F = sel + ' [data-field=read-edit]', tag = 'fix-old-' + where.replace(/ /g, '-'), shot = (f) => (touch ? page.screenshot({ path: path.join(OUT, tag + '-' + f + '.png') }) : page.locator(sel).screenshot({ path: path.join(OUT, tag + '-' + f + '.png') }));
    const idle = { state: 'ready', turn: { startedAt: Date.now() - 9000, endedAt: Date.now() - 1000 }, ask: null }, tell = (c, e) => page.evaluate(([x, y]) => { window.__checkAnswer = x; if (y) window.__editAnswer = y; }, [c, e || null]), full = { ok: true, n: 7, sessions: 2, boards: 1, last: 123, files: true };
    await page.evaluate(() => { window.__cut = null; window.__older = false; window.__calls = []; }); await set(name, { ...idle, lastActivityAt: Date.now() + 9 }); await sleep(500); const was = await see();
    await page.evaluate(() => { window.__older = true; }); await flipRead(page, sel, touch); await page.waitForSelector(sel + ' .rv-mine.old', { state: 'attached', timeout: 10000 }).catch(() => {}); await sleep(400); let x = await see();
    check(where + ': 앞에 보낸 글에도 연필이 있고, 그것 때문에 대화의 자리가 바뀌지 않는다', x.olds >= 1 && x.pens === x.olds + 1 && !x.seen && JSON.stringify(x.tops) === JSON.stringify(was.tops), { was: was.tops, now: x });
    const O = sel + ' .rv-mine.old', open = async () => { await page.evaluate((s) => document.querySelector(s).scrollIntoView({ block: 'center' }), O); await sleep(200); if (touch) await page.tap(O + ' .rv-text'); else await page.hover(O + ' .rv-text'); await sleep(250); };
    await open(); check(where + ': 앞 글도 ' + (touch ? '누르면' : '올리면') + ' 연필이 보인다', (await see()).seen); await shot('pen'); await hit(O + ' [data-action=read-edit]'); await sleep(250); await page.fill(F, '고친 앞 글');
    await tell(full, { ok: false, at: 'none', reason: 'compacted' }); if (touch) await hit(P('read-edit-send')); else await page.press(F, 'Enter'); await sleep(80); x = await see(); check(where + ': 먼저 무엇이 빠지는지 묻는다', x.k === 'check' && x.c === 1 && x.n === 0, x); await sleep(500); x = await see();
    check(where + ': 확인 한 줄에 빠지는 수와 섞인 세션 글·알림을 적고, 파일 칸은 꺼져 있다', x.k === 'ask' && /이 뒤의 대화 7개가 빠집니다/.test(x.drop) && /세션이 보낸 글 2개/.test(x.drop) && /알림 1개/.test(x.drop) && x.files === false && /통째로/.test(x.small) && x.btn === '빼고 보내기' && x.n === 0 && !x.out && x.wide <= 0, x); await shot('ask');
    if (!touch) { check(where + ': 넓은 카드에서는 한 줄이다', x.rows === 1, x.rows); await page.press(F, 'Enter'); await page.press(F, 'Enter'); await sleep(300); x = await see(); check(where + ': 확인에서는 Enter로 넘어가지 않는다', x.k === 'ask' && x.n === 0, x); }
    await hit(P('read-edit-cancel')); await sleep(200); x = await see(); check(where + ': 확인을 취소하면 고치던 글로 돌아간다', x.k === 'edit' && x.text === '고친 앞 글' && x.drop === null, x);
    if (!touch) { await page.dblclick(P('read-edit-send')); await sleep(700); x = await see(); check(where + ': 두 번 눌러도 확인을 건너뛰지 않는다', x.k === 'ask' && x.n === 0, x); } else { await hit(P('read-edit-send')); await sleep(900); }
    await hit(sel + ' [data-field=read-edit-files]'); await sleep(500); await hit(P('read-edit-send')); await sleep(1400); x = await see(); check(where + ': 파일을 켠 것과 확인한 끝자리를 함께 넘기고, 못 하면 까닭과 글이 남는다', x.k === 'fail' && x.n === 1 && x.last.older === true && x.last.files === true && x.last.last === 123 && /압축하기 전/.test(x.why) && x.text === '고친 앞 글', x); await shot('fail');
    await tell({ ok: true, n: 0, sessions: 0, boards: 0, last: 5, files: false }, { ok: true, files: 'failed' }); await hit(P('read-edit-send')); await sleep(900); x = await see(); check(where + ': 다시 보내면 다시 묻는다. 파일을 고친 흔적이 없으면 파일 칸이 없다', x.k === 'ask' && /이 메시지의 답이 빠집니다/.test(x.drop) && x.files === null, x);
    await hit(P('read-edit-send')); await sleep(1500); x = await see(); check(where + ': 파일을 되돌리지 못했으면 그렇게 적는다', x.n === 2 && x.last.files === false && /되돌리지 못한 파일이 있습니다/.test(x.wrote), x);
    await page.evaluate((s) => document.querySelector(s + ' [data-role=read-edit-wrote]').scrollIntoView({ block: 'center' }), sel); await shot('wrote'); await hit(sel + ' [data-role=read-edit-wrote]'); await sleep(200); check(where + ': 누르면 사라진다', !(await see()).wrote);
    await page.evaluate(() => { window.__older = false; }); await sleep(8200);
  };
  const flipRead = async (page, sel, touch) => { for (const k of ['term', 'read']) { const s = sel + ' [data-action=face-' + k + ']'; if (touch) await page.tap(s); else await page.click(s); await sleep(k === 'term' ? 900 : 1500); } };
  const { app, page, errs } = await openWin();
  try {
    await page.exposeFunction('__read', (p) => rd.read(p)); await page.evaluate(FAKE, { patch: patchBy(ids) }); await sleep(800); await fly(page, 'rv-long');
    const set = async (n, x) => { await page.evaluate(([id, v]) => window.__set(id, v), [ids[n], x]); await sleep(700); }, sel = N('rv-long');
    await run('PC', { page, sel, name: 'rv-long', touch: false, set, flip: (k) => page.click(sel + ' [data-action=face-' + k + ']') });
    await oldRun('PC', { page, sel, name: 'rv-long', touch: false, set });
    check('PC 페이지 오류 없음', !errs.length, errs);
  } finally { await closeApp(app); call('settings.set', { key: 'cardFace', value: 'read' }); }
  await withPhone(ids, rd, async ({ pg, go, errs: pe }) => {
    const set = async (n, x) => { await pg.evaluate(([id, v]) => window.__set(id, v), [ids[n], x]); await sleep(700); }, sel = '[data-role=mp-session]';
    for (const w of [390, 320]) { await pg.setViewportSize({ width: w, height: 780 }); await pg.evaluate(() => { window.__cut = null; window.__calls = []; }); await go(w === 390 ? 'rv-long' : 'rv-work'); if (await pg.$('[data-action=face-read]:not(.on)')) await pg.tap('[data-action=face-read]'); await sleep(900); await run('휴대폰 ' + w, { page: pg, sel, name: w === 390 ? 'rv-long' : 'rv-work', touch: true, set, flip: (k) => pg.tap('[data-action=face-' + k + ']') }); await go('rv-long'); await oldRun('휴대폰 ' + w, { page: pg, sel, name: 'rv-long', touch: true, set }); }
    check('휴대폰 페이지 오류 없음', !pe.length, pe);
  });
}

// 휴대폰 흉내(등록까지 마친 페이지)를 열고 fn에 준다
async function withPhone(ids, rd, fn) {
  const { startTsSim } = await import('../../../backend/tools/ts-sim-proxy.mjs'); const pw = await import('playwright');
  const pwDir = path.join(process.env.LOCALAPPDATA || '', 'ms-playwright');
  const exe = fs.readdirSync(pwDir).filter((x) => /^chromium-\d+$/.test(x)).sort().reverse().map((x) => path.join(pwDir, x, 'chrome-win64', 'chrome.exe')).find((f) => fs.existsSync(f));
  call('settings.set', { key: 'language', value: 'ko' });
  const sim = startTsSim({ listen: SIM, target: Number(PORT), name: NAME, login: LOGIN, keepOrigin: true }); sim.cfg.ip = LAPTOP_A; await sim.ready;
  const browser = await pw.chromium.launch({ headless: true, ...(exe ? { executablePath: exe } : {}) });
  try {
    const ctx = await browser.newContext({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'ko-KR', serviceWorkers: 'block' });
    const pg = await ctx.newPage(), errs = []; pg.on('pageerror', (e) => errs.push(e.message)); await pg.exposeFunction('__read', (p) => rd.read(p));
    await pg.goto('http://localhost:' + SIM + '/'); await pg.waitForSelector('[data-role=pair]', { timeout: 30000 }); await pg.fill('[data-field=pair-code]', call('device.code').code); await pg.click('[data-action=pair-submit]');
    const ready = async () => { await pg.waitForSelector('[data-role=mp-ready], [data-role=mp-session]', { state: 'attached', timeout: 60000 }); await sleep(1000); await pg.evaluate(FAKE, { patch: patchBy(ids), phone: true }); };
    await ready();
    const go = async (n) => { await pg.evaluate((i) => window.__mtMobile.open(i), ids[n]); await pg.waitForSelector('[data-role=mp-session][data-session="' + ids[n] + '"]', { timeout: 20000 }); await sleep(1500); };
    await fn({ pg, ids, rd, go, ready, errs });
    await ctx.close();
  } finally { await browser.close().catch(() => {}); if (sim.close) sim.close(); }
}
async function phone() {
  const ids = idsOf();
  await withPhone(ids, reader(ids), async ({ pg, rd, go, ready, errs }) => {
    const look = () => pg.evaluate(LOOK, '[data-role=mp-session]'), shot = (f) => pg.screenshot({ path: path.join(OUT, f + '.png') });
    await go('rv-done'); let r = await look(); check('휴대폰 기본은 터미널, 키 줄과 바로 치기가 있다', r.seg === 'term' && !r.read && !!(await pg.$('[data-role=mp-keys]')) && !!(await pg.$('[data-action=mp-type-direct]')), r); await shot('phone-term');
    await pg.tap('[data-action=face-read]'); await sleep(1500); r = await look();
    check('읽기로 바꾸면 터미널·키 줄·바로 치기가 없고 입력 줄은 남는다', r.read && !r.term && !(await pg.$('[data-role=mp-keys]')) && !(await pg.$('[data-action=mp-type-direct]')) && !!(await pg.$('[data-role=mp-input]')), { read: r.read, term: r.term });
    check('휴대폰에는 대화 끝 아래 빈 자리가 없다', !(await pg.$('.rv-room'))); check('휴대폰도 사람 글은 오른쪽, 나머지는 왼쪽', r.me[0].r < r.me[0].l && r.peer.every((x) => x.l < x.r) && r.wide <= 0, { me: r.me, peer: r.peer, wide: r.wide }); await shot('phone-done');
    await pg.locator('[data-action=read-tools]').nth(1).tap(); await sleep(400); check('휴대폰 도구 목록', (await pg.$$('[data-role=read-row]')).length === 4); await shot('phone-tools-open');
    await pg.evaluate(() => { window.__calls.length = 0; });
    for (const [n, f, k] of [['rv-work', 'phone-work', 'work'], ['rv-error', 'phone-error', 'err'], ['rv-empty', 'phone-empty', null], ['rv-long', 'phone-long', null], ['rv-sdk', 'phone-sdk', null], ['rv-ask', 'phone-ask', 'ask']]) { await go(n); r = await look(); check('휴대폰 ' + n, r.read && r.k === k && r.wide <= 0, { k: r.k, now: r.now, n: r.n }); await shot(f); }
    await go('rv-sleep'); r = await look(); check('휴대폰 잠든 세션은 잠든 화면이다', !r.read && !!(await pg.$('[data-role=mp-asleep]')), { read: r.read }); await shot('phone-sleep'); await go('rv-ask');
    const tc = await pg.evaluate(() => window.__calls.filter((x) => /^terminal\./.test(x))); check('읽기에서는 터미널을 붙이지 않는다(다른 세션으로 옮겨도 읽기 그대로)', tc.length === 0, tc);
    await pg.tap('[data-action=read-ask]'); await sleep(500); check('노란 줄을 누르면 질문 카드가 열린다', !!(await pg.$('[data-role=mp-over][data-kind=ask]')) && (await pg.$$('[data-role=mp-over] [data-mp-choice]')).length >= 3); await shot('phone-ask-open'); await pg.tap('[data-action=mp-over-hide]');
    await pg.tap('[data-action=mp-info]'); await sleep(700); await pg.tap('[data-action=mp-info-star]'); await sleep(900); check('★(내 대화에 두기)는 이름 패널의 글 단추이고 이름 옆에 표시가 남는다', !!(await pg.$('[data-role=mp-mark-star]')) && !(await pg.$('header [data-action=mp-star-session]'))); await shot('phone-info'); await pg.tap('[data-action=mp-info-star]'); await pg.tap('[data-action=mp-info-close]');
    const head = () => pg.evaluate(() => { const h = document.querySelector('.mt-mp-shead'), w = h.clientWidth; return { over: h.scrollWidth - w, name: Math.round(h.querySelector('.mt-mp-title .nm').getBoundingClientRect().width), out: [...h.children].filter((c) => c.getBoundingClientRect().right > w + 0.5).length }; });
    for (const [w, h] of [[393, 852], [320, 568], [852, 393]]) { await pg.setViewportSize({ width: w, height: h }); await sleep(500); const x = await head(), y = await look(); check('머리줄과 목록이 폭 ' + w + '에 들어온다', x.over <= 0 && !x.out && x.name >= 30 && y.wide <= 0, { ...x, wide: y.wide }); await shot('phone-ask-' + w); }
    await pg.setViewportSize({ width: 393, height: 852 });
    await pg.tap('[data-action=read-terminal]'); await sleep(1500); r = await look(); check('휴대폰 터미널에서 답하기', r.seg === 'term' && !r.read && !!(await pg.$('[data-role=mp-keys]')));
    await pg.tap('[data-action=face-read]'); await sleep(300); await pg.reload(); await ready(); await go('rv-done'); check('다시 불러와도 이 기기의 선택이 남는다', (await look()).read);
    call('settings.set', { key: 'language', value: 'en' }); await sleep(900); await go('rv-ask'); r = await look(); check('휴대폰 영어', r.now === 'Asking to run a command', r.now); await shot('phone-ask-en'); call('settings.set', { key: 'language', value: 'ko' });
    await phoneBar({ pg, ids, go });
    await phoneSubs({ pg, ids, go, rd });
    check('휴대폰 페이지 오류 없음', !errs.length, errs);
  });
}

// 휴대폰 아래 상태 칸 한 줄, 이름 패널로 옮긴 예약, 할 일 단추 자리
const BAR = () => {
  const q = (s) => document.querySelector(s), box = (e) => { if (!e) return null; const b = e.getBoundingClientRect(); return { t: Math.round(b.top), b: Math.round(b.bottom), l: Math.round(b.left), r: Math.round(b.right) }; };
  const one = q('[data-action=read-bar]'), kids = one ? [...one.children] : [], log = q('[data-role=read-log]'), last = log && (log.querySelector('.rv-body') || log).lastElementChild;
  return { w: innerWidth, bar: box(q('[data-role=read-status]')), one: box(one), over: one ? one.scrollWidth - one.clientWidth : null, line: one ? parseFloat(getComputedStyle(one).fontSize) : 0,
    mids: kids.map((k) => { const b = box(k); return (b.t + b.b) / 2; }), cut: [...document.querySelectorAll('[data-action=read-bar] b')].filter((x) => x.scrollWidth > x.clientWidth + 1).map((x) => x.textContent), out: kids.filter((k) => box(k).r > innerWidth).length,
    text: one && one.textContent, more: (q('[data-role=read-bar-more]') || {}).textContent || null, btn: box(q('[data-action=mp-over-show]')), foot: box(q('[data-role=read-foot]')), log: box(log), last: box(last), wide: document.documentElement.scrollWidth - innerWidth,
    seen: (() => { const m = box(q('[data-role=mp-mark-sched]')), h = box(q('.mt-mp-title')); return m ? m.l >= h.l && m.r <= h.r + 1 && m.r - m.l >= 10 : null; })(), headOver: (() => { const h = q('.mt-mp-shead'); return [...h.children].filter((c) => c.getBoundingClientRect().right > h.clientWidth + 0.5).length; })(), next: !!q('[data-action=mp-next]'),
    tint: (() => { const m = q('[data-role=mp-mark-sched] svg'); if (!m) return null; const p = document.createElement('i'), c = getComputedStyle(m).color, of = (v) => { p.style.color = 'var(' + v + ')'; return getComputedStyle(p).color; }; document.body.append(p); const r = c === of('--warn') ? 'late' : c === of('--bad') ? 'fail' : c === of('--dim') ? 'plain' : c; p.remove(); return r; })(),
    mark: (q('[data-role=mp-mark-sched]') || { dataset: {} }).dataset.tone || (q('[data-role=mp-mark-sched]') ? 'plain' : null), rows: document.querySelectorAll('[data-role=mp-sched-row]').length, fixed: !!q('[data-role=mp-session] > [data-role=mp-scheds]'), input: box(q('[data-role=mp-input]')) };
};
const hit = (a, b) => !!(a && b && a.t < b.b && b.t < a.b && a.l < b.r && b.l < a.r);
async function phoneBar({ pg, ids, go }) {
  const tag = process.env.RV_SHOT || 'after', shot = (f) => pg.screenshot({ path: path.join(OUT, 'bar-' + tag + '-' + f + '.png') }), bar = () => pg.evaluate(BAR);
  const tap = async (s) => { const e = await pg.$(s); if (e) await e.tap(); else check('단추 있음 ' + s, false); await sleep(450); };
  const size = async (width, height = 844) => { await pg.setViewportSize({ width, height }); await sleep(450); };
  const now = Date.now(), S = (id, target, text, x = {}) => ({ id, target, text, status: 'active', dueAt: now + 43 * 3600000, by: { kind: 'human' }, ...x });
  await pg.evaluate(([list, card]) => { window.__scheds = list; window.__emit('phone.cards', { cards: card }); }, [
    [S(1, ids['rv-done'], '[단추 다시 보기] 내일 폭 320에서 한 번 더 보고, 두 줄로 꺾이면 여백을 더 줄인다.'), S(2, ids['rv-done'], '30분마다 빌드 상태를 본다', { everyMs: 1800000, dueAt: now + 1500000 }), S(3, ids['rv-work'], '늦은 예약', { dueAt: now - 3600000 }), S(4, ids['rv-error'], '실패한 예약', { status: 'failed', reason: 'target_closed', endedAt: now - 60000 })],
    [1, 2].map((n) => ({ id: 9000 + n, sessionId: ids['rv-done'], sessionName: 'rv-done', kind: 'decision', question: '표도 같은 여백으로 줄일까요?', options: ['예', '아니요'], createdAt: now }))]);
  for (const lang of ['ko', 'en']) {
    call('settings.set', { key: 'language', value: lang }); await sleep(900);
    for (const w of [320, 390, 430]) for (const fs of [1, 1.4]) {
      await size(w); await pg.evaluate((v) => document.documentElement.style.setProperty('--mp-fs', v), String(fs));
      for (const n of ['rv-done', 'rv-work', 'rv-long']) {
        await go(n); const x = await bar(), name = lang + ' ' + w + (fs > 1 ? ' 큰 글자 ' : ' ') + n;
        const oneRow = !!x.one && x.mids.every((m) => Math.abs(m - x.mids[0]) <= 2) && x.one.b - x.one.t < x.line * 3.6 && x.bar.b - x.bar.t <= x.one.b - x.one.t + 2;
        check('상태 칸이 한 줄이고 넘치지 않는다: ' + name, oneRow && x.over <= 1 && !x.out && x.wide <= 0 && !x.more && (fs > 1 || !x.cut.length), x);
        if (n === 'rv-done') check('할 일 단추가 상태 칸을 가리지 않고 마지막 줄도 비켜난다: ' + name, x.btn && !hit(x.btn, x.foot) && !hit(x.btn, x.last), { btn: x.btn, foot: x.foot, last: x.last });
        check('맥락, 모르면 폴더: ' + name, n === 'rv-done' ? /61%/.test(x.text) : /mtask-readview-a/.test(x.text), x.text);
        if (n === 'rv-done' && fs === 1) {
          await shot(lang + '-' + w + '-read'); await tap('[data-action=read-bar]'); const o = await bar();
          check('누르면 나머지가 위로 펼쳐진다: ' + name, /worktree-form/.test(o.more) && /mtask-readview-a/.test(o.more) && /5h/.test(o.more) && /\$1\.25/.test(o.more) && o.one.b === x.one.b && o.wide <= 0 && !hit(o.btn, o.foot) && !hit(o.btn, o.last), o);
          await shot(lang + '-' + w + '-read-open'); await tap('[data-action=read-bar]'); check('다시 누르면 접힌다: ' + name, !(await bar()).more);
        }
      }
    }
    await pg.evaluate(() => document.documentElement.style.setProperty('--mp-fs', '1')); await size(390);
    for (const face of ['read', 'term']) {
      await tap('[data-action=face-' + face + ']');
      for (const [n, mark, rows] of [['rv-done', 'plain', 2], ['rv-work', 'late', 1], ['rv-error', 'fail', 1], ['rv-long', null, 0]]) {
        await go(n); const x = await bar(); check([lang, face, n].join(' ') + ': 예약 줄은 아래에 없고 이름 옆 표시만', !x.fixed && x.rows === 0 && x.mark === mark && x.tint === mark, { fixed: x.fixed, rows: x.rows, mark: x.mark, tint: x.tint });
        if (n === 'rv-done') await shot(lang + '-390-' + face + '-closed');
        if (!rows) continue;
        await tap('[data-role=mp-mark-sched]'); const o = await bar(); check([lang, face, n].join(' ') + ': 표시를 누르면 이름 패널에 예약이 있다', o.rows === rows && !!(await pg.$('[data-role=mp-info] [data-role=mp-scheds]')), o.rows);
        if (n === 'rv-done') await shot(lang + '-390-' + face + '-panel');
        if (n === 'rv-done' && face === 'read') {
          await tap('[data-sched="1"] [data-role=mp-sched-main]'); await sleep(400); check(lang + ' 예약을 누르면 온 글', /여백을 더 줄인다/.test(await pg.textContent('[data-role=mp-info] [data-role=mp-scheds]')));
          await tap('[data-sched="1"] [data-action=mp-sched-cancel]'); const c = (await bar()).rows; await tap('[data-role=toast] [data-action=toast-action]'); await sleep(500); check(lang + ' 지우기와 되돌리기', c === 1 && (await bar()).rows === 2, c);
        }
        await tap('[data-action=mp-info-close]');
      }
    }
    // 가장 좁은 폭에 "다음" 단추까지 있어도 늦은 예약 표시가 보인다
    await size(320); for (const face of ['read', 'term']) { await tap('[data-action=face-' + face + ']'); await go('rv-work'); const x = await bar(); await shot(lang + '-320-head-' + face); check(lang + ' 폭 320 머리줄(' + face + '): 늦은 예약 표시가 보인다', x.next && x.seen && x.tint === 'late' && !x.headOver, { next: x.next, seen: x.seen, tint: x.tint, over: x.headOver }); }
    await size(390); await tap('[data-action=face-read]'); await go('rv-done');
    // 키보드가 열린 높이. 펼쳐도 대화가 남고 입력 줄이 화면 안에 있다
    await size(390, 430); let x = await bar(); await shot(lang + '-390-keyboard'); await tap('[data-action=read-bar]'); const o = await bar(); await shot(lang + '-390-keyboard-open');
    check(lang + ' 키보드가 열린 높이에서도 겹치지 않는다', [x, o].every((v) => v.log.b - v.log.t >= 40 && !hit(v.btn, v.foot) && v.input.b <= 431 && v.foot.b <= v.input.t + 1), [x.log, x.foot, o.log, o.foot, o.input]);
    await tap('[data-action=read-bar]'); await size(390); await go('rv-work'); check(lang + ' 다른 세션에서는 접힌 채', !(await bar()).more); await go('rv-ask'); await pg.evaluate((id) => window.__emit('phone.cards', { cards: [{ id: 9003, sessionId: id, sessionName: 'rv-ask', kind: 'decision', question: '올릴까요?', options: ['예', '아니요'], createdAt: Date.now() }] }), ids['rv-ask']); await sleep(400);
    x = await bar(); check(lang + ' 노란 줄도 가리지 않는다', x.btn && !hit(x.btn, x.foot) && !hit(x.btn, x.last), { btn: x.btn, foot: x.foot }); await shot(lang + '-390-ask');
    await pg.evaluate((id) => window.__emit('phone.cards', { cards: [1, 2].map((n) => ({ id: 9000 + n, sessionId: id, sessionName: 'rv-done', kind: 'decision', question: '표도 같은 여백으로 줄일까요?', options: ['예', '아니요'], createdAt: Date.now() })) }), ids['rv-done']);
  }
  await size(820, 1100); await go('rv-work'); const wide = await bar(); await shot('wide'); check('넓은 휴대폰 폭에서도 표시가 있고 ★·알림은 머리줄', wide.mark === 'late' && !!(await pg.$('header [data-action=mp-star-session]')), wide.mark);
  await tap('[data-role=mp-mark-sched]'); check('넓은 폭의 이름 패널에도 예약', (await bar()).rows === 1); await tap('[data-action=mp-info-close]'); await size(393, 852); call('settings.set', { key: 'language', value: 'ko' });
}

// 카드 여덟을 한 화면에 두고 창 프로세스들의 메모리·CPU를 잰다. 일함: 터미널 여덟(셸에서 글 400줄과 초당 10번 바뀌는 줄) / 읽기 여덟(3초마다 새 항목). 쉼: termstill / still(같은 글, 바뀌지 않음)
async function mem() {
  const ids = idsOf(), rd = reader(ids);
  fs.writeFileSync(path.join(DIR, 'spin.mjs'), "for (let i = 0; i < 400; i++) console.log('\\x1b[3' + (i % 7 + 1) + 'mline ' + i + '\\x1b[0m the quick brown fox jumps over the lazy dog 다람쥐 헌 쳇바퀴에 타고파'); let n = 0; setInterval(() => process.stdout.write('\\r\\x1b[33m' + '|/-\\\\'[n++ % 4] + '\\x1b[0m working ' + (n / 10).toFixed(1) + 's'), 100);\n");
  const spin = (on) => { for (const n of NAMES) if (on) call('phone.type', { session: ids[n], text: 'node ' + path.join(DIR, 'spin.mjs').replace(/\\/g, '/') }); else call('session.keys', { session: ids[n], keys: ['ctrl+c'] }); };
  const out = [];
  const ROUNDS = Number(process.argv[3] || 3);
  for (const pair of [['term', 'read'], ['termstill', 'still']]) { spin(pair[0] === 'term'); for (let round = 0; round < ROUNDS; round++) for (const mode of pair) { // 번갈아 재고, 세션 상태는 두 얼굴에 똑같이 준다(작업 중 테두리 빛도 같다)
    const busy = pair[0] === 'term';
    call('settings.set', { key: 'cardFace', value: mode === 'read' || mode === 'still' ? 'read' : 'term' });
    const { app, page } = await openWin([2400, 1240]);
    try {
      await page.exposeFunction('__read', (p) => rd.read(p));
      const patch = Object.fromEntries(NAMES.map((n) => [ids[n], { state: busy ? 'working' : 'ready', turn: { startedAt: Date.now() - 60000, endedAt: busy ? null : Date.now() } }]));
      await page.evaluate(FAKE, { patch });
      await page.evaluate(({ names, away }) => { const st = window.__mt.getState(); names.forEach((n, i) => { const s = [...st.sessions.values()].find((x) => x.name === n), r = st.nodes.get(s.sessionId); st.nodes.set(s.sessionId, { ...r, x: (i % 4) * 660, y: Math.floor(i / 4) * 520, w: 640, h: 500 }); }); st.nodes = new Map(st.nodes); window.__mt.setFocus(null); st.setViewport(away ? { x: -90000, y: -90000, zoom: 0.88 } : { x: 40, y: 90, zoom: 0.88 }); }, { names: NAMES, away: false });
      const feed = mode === 'read' ? setInterval(() => { for (const n of NAMES) rd.add(n, [...run(50, 'Read', { file_path: file('z' + toolNo + '.js') }), ...(toolNo % 5 ? [] : [L.text(51, '다음 파일을 봅니다.')])]); }, 3000) : null;
      await sleep(14000);
      const got = await page.evaluate(() => ({ terms: document.querySelectorAll('.mt-node .xterm').length, reads: document.querySelectorAll('.rv').length }));
      if (round === 0) await page.screenshot({ path: path.join(OUT, 'mem-' + mode + '.png') });
      const m = () => app.evaluate(({ app: a }) => a.getAppMetrics().map((x) => ({ type: x.type, name: x.name, mb: x.memory.privateBytes / 1024, cpu: x.cpu.percentCPUUsage })));
      await m(); await sleep(10000); const z = await m();
      const cdp = await page.context().newCDPSession(page); await cdp.send('HeapProfiler.collectGarbage'); const heapMB = +((await cdp.send('Runtime.getHeapUsage')).usedSize / 1048576).toFixed(1), afterGC = +(await m()).filter((x) => x.type === 'Tab').reduce((n, x) => n + x.mb, 0).toFixed(1); if (feed) clearInterval(feed);
      const sum = (t, k) => +z.filter((x) => x.type === t).reduce((n, x) => n + x[k], 0).toFixed(1);
      const row = { round, mode, ...got, rendererMB: sum('Tab', 'mb'), gpuMB: sum('GPU', 'mb'), rendererCPU: sum('Tab', 'cpu'), gpuCPU: sum('GPU', 'cpu'), heapMB, afterGC }; out.push(row); log(JSON.stringify(row));
    } finally { await closeApp(app); }
  } }
  fs.writeFileSync(path.join(OUT, 'mem.json'), JSON.stringify(out, null, 1));
  const med = (mode, k) => out.filter((x) => x.mode === mode).map((x) => x[k]).sort((a, b) => a - b)[Math.floor(ROUNDS / 2)], both = (mode) => +(med(mode, 'rendererMB') + med(mode, 'gpuMB')).toFixed(1);
  check('카드 여덟이 모두 그 얼굴이다', out.every((x) => (/^term/.test(x.mode) ? x.terms === 8 && !x.reads : x.reads === 8 && !x.terms)), out.map((x) => [x.mode, x.terms, x.reads]));
  // 창을 새로 띄울 때마다 GPU 프로세스 값이 수십 MB씩 달라 합격선은 두지 않고 적기만 한다
  log('가운데값(렌더러+GPU MB) ' + JSON.stringify(Object.fromEntries(['term', 'read', 'termstill', 'still'].map((x) => [x, both(x)]))));
}

// 진짜 haiku 한 턴(짧다): 판의 실제 session.read로 도는 동안 붙는지, 백엔드를 다시 켜도 카드 얼굴이 남는지. 신뢰 대화상자가 뜨면 답하지 않고 멈춘다
async function live() {
  if (!idsOf()['rv-live']) call('session.spawn', { cwd: DIR, name: 'rv-live', model: 'haiku', permissionMode: 'bypassPermissions' });
  const st = () => call('session.list').find((s) => s.name === 'rv-live');
  for (let i = 0; i < 40 && st().state === 'starting'; i++) await sleep(1000);
  if (st().state !== 'ready') { check('세션이 준비됐다', false, st().state); return; }
  call('settings.set', { key: 'cardFace', value: 'read' });
  const { app, page, errs } = await openWin();
  try {
    await fly(page, 'rv-live'); let r = await page.evaluate(LOOK, N('rv-live')); check('빈 세션을 읽기로 열었다(터미널 없음)', r.read && !r.term && r.empty, r.now);
    atrium('send', '@rv-live', 'README.md를 Read 도구로 읽고, 그다음 Bash로 "sleep 5"를 한 번 실행하고, 끝나면 읽은 제목을 한 문장으로만 답해 줘.');
    const seen = [], t0 = Date.now(); let last = '';
    while (Date.now() - t0 < 90000) { r = await page.evaluate(LOOK, N('rv-live')); const k = JSON.stringify([r.me.length, r.tools, r.k, r.now, (await page.$$(N('rv-live') + ' [data-role=read-answer]')).length]); if (k !== last) { seen.push(((Date.now() - t0) / 1000).toFixed(1) + 's ' + k); last = k; if (r.k === 'work' && r.tools.length) await page.locator(N('rv-live')).screenshot({ path: path.join(OUT, 'live-work.png') }); } if (r.k === 'done') break; await sleep(300); }
    log(seen.join('\n')); await sleep(1500); r = await page.evaluate(LOOK, N('rv-live')); await page.locator(N('rv-live')).screenshot({ path: path.join(OUT, 'live-done.png') });
    check('도는 동안 사람 글과 도구 줄이 먼저 붙고 끝나면 답이 붙는다', seen.some((x) => /\[1,\["[^"]/.test(x) && /"work"/.test(x)) && r.k === null && r.atEnd, r.tools);
    check('sleep이 도는 동안 아래 줄이 그 명령을 말한다', seen.some((x) => /"work"/.test(x) && !/생각하는 중/.test(x)), seen);
    check('사람이 명령줄로 보낸 글은 오른쪽', r.me.length === 1 && r.me[0].r < r.me[0].l, r.me); check('페이지 오류 없음', !errs.length, errs);
  } finally { await closeApp(app); }
  atrium('backend', 'stop'); await sleep(2000); atrium('backend', 'start'); await sleep(4000); check('백엔드를 다시 켜도 읽기로 남는다', call('settings.get').settings.cardFace === 'read');
  atrium('kill', 'rv-live', '--yes');
}

// 실제 haiku 세션 하나를 카드와 휴대폰 화면에서 고쳐 다시 보낸다
async function fixlive() {
  atrium('backend', 'stop'); await sleep(2000); atrium('backend', 'start'); await sleep(5000); // 지금 코드로
  if (!idsOf()['rv-live']) call('session.spawn', { cwd: DIR, name: 'rv-live', model: 'haiku', permissionMode: 'bypassPermissions' });
  const st = () => call('session.list').find((s) => s.name === 'rv-live'), until = async (k, ms = 60000) => { for (const t = Date.now(); Date.now() - t < ms && st().state !== k;) await sleep(250); };
  await until('ready'); if (st().state !== 'ready') { check('세션이 준비됐다', false, st().state); return; } call('settings.set', { key: 'cardFace', value: 'read' }); call('settings.set', { key: 'language', value: 'ko' });
  const ids = idsOf(), rd = reader(ids), texts = () => call('session.read', { session: ids['rv-live'] }).messages.filter((m) => m.role === 'user').map((m) => m.text);
  const once = async (where, page, sel, touch, busy) => {
    const u = Date.now().toString(36), old = busy ? '처음 글 ' + u + ': Bash 도구로 sleep 40 을 실행해 줘.' : '처음 글 ' + u + ': 숫자 1만 답해 줘.', next = '고친 글 ' + u + ': 숫자 7만 답해 줘.', P = (a) => sel + ' [data-action=' + a + ']';
    atrium('send', '@rv-live', old); await until('working', 15000); if (busy) await sleep(5000); else { await until('ready'); await sleep(1500); }
    await page.waitForFunction(([s, t]) => [...document.querySelectorAll(s + ' [data-role=read-mine] [data-role=read-me]')].some((e) => !e.closest('.old') && e.textContent.includes(t)), [sel, u], { timeout: 15000 });
    const M = sel + ' [data-role=read-mine]:not(.old) '; if (touch) await page.tap(M + '.rv-text'); else await page.hover(M + '.rv-text'); await sleep(200); if (touch) await page.tap(M + '[data-action=read-edit]'); else await page.click(M + '[data-action=read-edit]');
    await page.fill(sel + ' [data-field=read-edit]', next); if (touch) await page.tap(P('read-edit-send')); else await page.press(sel + ' [data-field=read-edit]', 'Enter');
    await page.waitForFunction((s) => !document.querySelector(s + ' [data-role=read-editbox]'), sel, { timeout: 40000 }); await until('ready'); await sleep(2500);
    const seen = (await page.evaluate(FIX, sel)).mine, rec = texts(); check(where + ': 옛 글은 없고 새 글이 한 번 있다(화면과 기록)', [seen, rec].every((l) => !l.some((t) => t.includes(old)) && l.filter((t) => t.includes(next)).length === 1), { seen: seen.slice(-2), rec: rec.slice(-2) });
  };
  // 앞 메시지: 글 셋을 쌓고 첫 글을 고친다. 둘째 글이 파일을 바꾼다
  const older = async (where, page, sel, touch, files) => {
    const u = Date.now().toString(36), f = 'o' + u + '.txt', full = path.join(DIR, f), say = async (t) => { atrium('send', '@rv-live', t); await until('working', 15000); await until('ready', 90000); await sleep(1500); }, next = '고친 앞 글 ' + u + ': 숫자 7만 답해 줘.', hit = (s) => (touch ? page.tap(s) : page.click(s)), P = (a) => sel + ' [data-action=' + a + ']';
    await say('앞 글 ' + u + ': 숫자 1만 답해 줘.'); await say('둘째 ' + u + ': Write 도구로 ' + f + ' 에 "one" 을 써 줘. 짧게 답해.'); await say('셋째 ' + u + ': 숫자 3만 답해 줘.'); const had = fs.existsSync(full);
    const M = sel + ' .rv-mine.old:has-text("앞 글 ' + u + '")'; await page.waitForSelector(M, { timeout: 15000 }); await page.locator(M).scrollIntoViewIfNeeded(); if (touch) await page.tap(M + ' .rv-text'); else await page.hover(M + ' .rv-text'); await sleep(250); await hit(M + ' [data-action=read-edit]');
    await page.fill(sel + ' [data-field=read-edit]', next); await hit(P('read-edit-send')); await page.waitForSelector(sel + ' [data-role=read-edit-drop]', { timeout: 10000 }); const drop = await page.textContent(sel + ' [data-role=read-edit-drop]'); await sleep(700); if (files) await hit(sel + ' [data-field=read-edit-files]'); await sleep(200);
    await page.screenshot({ path: path.join(OUT, 'fixlive-old-' + (touch ? 'phone' : 'pc') + (files ? '-files' : '') + '.png') }); await hit(P('read-edit-send')); await page.waitForFunction((s) => !document.querySelector(s + ' [data-role=read-editbox]'), sel, { timeout: 60000 }).catch(() => {});
    const wrote = await page.evaluate((s) => { const e = document.querySelector(s + ' [data-role=read-edit-wrote]'), w = document.querySelector(s + ' [data-role=read-edit-why]'); return [e && e.dataset.k, w && w.textContent]; }, sel); await until('ready'); await sleep(2500);
    const seen = (await page.evaluate(FIX, sel)).mine, rec = texts(), left = fs.existsSync(full); check(where + ': 뒤의 대화 둘이 빠지고 새 글이 한 번 있다. 파일은 ' + (files ? '되돌아간다' : '그대로다'), /대화 2개가 빠집니다/.test(drop) && had && left === !files && wrote[0] === (files ? 'restored' : null) && [seen, rec].every((l) => l.filter((t) => t.includes(u)).length === 1 && l.some((t) => t.includes(next))), { drop, had, left, wrote, seen: seen.slice(-3), rec: rec.slice(-3) }); fs.rmSync(full, { force: true });
  };
  const { app, page, errs } = await openWin();
  try { await fly(page, 'rv-live'); await sleep(1000); await once('PC, 답이 끝난 뒤', page, N('rv-live'), false, false); await once('PC, 도구가 도는 중', page, N('rv-live'), false, true); await older('PC, 앞 메시지', page, N('rv-live'), false, false); await older('PC, 앞 메시지와 파일', page, N('rv-live'), false, true); check('페이지 오류 없음', !errs.length, errs); } finally { await closeApp(app); }
  await withPhone(ids, rd, async ({ pg, go, errs: pe }) => {
    await go('rv-live'); if (await pg.$('[data-action=face-read]:not(.on)')) await pg.tap('[data-action=face-read]'); await sleep(900);
    const S = '[data-role=mp-session]'; await once('휴대폰, 답이 끝난 뒤', pg, S, true, false); await once('휴대폰, 도구가 도는 중', pg, S, true, true); await older('휴대폰, 앞 메시지와 파일', pg, S, true, true);
    // 휴대폰이 터미널을 열어 크기를 가져간 뒤(글판을 연 높이까지), 목록에 다 보이지 않을 만큼 글이 쌓였을 때
    for (let i = 1; i <= 5; i++) { atrium('send', '@rv-live', '쌓는 글 ' + i + ': 숫자 ' + i + '만 답해 줘.'); await until('working', 15000); await until('ready'); await sleep(900); }
    for (const [name, h] of [['', 852], ['(글판을 연 높이)', 516]]) {
      await pg.setViewportSize({ width: 393, height: h }); await pg.tap('[data-action=face-term]'); await sleep(2500); await pg.tap(S + ' .xterm').catch(() => {}); await sleep(1500);
      const z = call('terminal.snapshot', { session: ids['rv-live'], format: 'text' }), size = (z.cols || Math.max(...z.text.split('\n').map((l) => (/^[─▔]+/.exec(l) || [''])[0].length))) + 'x' + (z.rows || z.text.split('\n').length); await pg.screenshot({ path: path.join(OUT, 'fixlive-size-' + h + '.png') });
      await pg.tap('[data-action=face-read]'); await sleep(900); await pg.setViewportSize({ width: 393, height: 852 }); await sleep(500);
      const n = call('terminal.snapshot', { session: ids['rv-live'], format: 'text' }).text.split('\n').length; log('휴대폰이 가져간 터미널 ' + size + ', 읽기로 돌아온 뒤 줄 ' + n);
      await once('휴대폰이 가져간 크기 ' + size + name + ', 답이 끝난 뒤', pg, S, true, false); await once('휴대폰이 가져간 크기 ' + size + name + ', 도구가 도는 중', pg, S, true, true); await older('휴대폰이 가져간 크기 ' + size + name + ', 앞 메시지와 파일', pg, S, true, true);
    } check('휴대폰 페이지 오류 없음', !pe.length, pe);
  });
  atrium('kill', 'rv-live', '--yes');
}

// 보냈지만 기록에 없는 글의 모양: 상태마다 말풍선 옆에 짧게, 좁은 카드와 휴대폰 320에서도 겹치거나 넘치지 않는다
const PENDS = (sel) => { const q = document.querySelector(sel), log = q.querySelector('[data-role=read-log]').getBoundingClientRect(); return { l: [...q.querySelectorAll('[data-pend]')].map((e) => { const s = e.querySelector('[data-role=read-pend]'), a = s.getBoundingClientRect(), b = e.querySelector('[data-role=read-me], [data-role=read-peer]').getBoundingClientRect(); return { st: e.dataset.pend, text: s.textContent, title: s.title, clear: a.right <= b.left || a.left >= b.right, in: a.left >= log.left && a.right <= log.right, mine: !!e.querySelector('[data-role=read-me]') }; }), pens: q.querySelectorAll('[data-action=read-edit]').length, wide: q.querySelector('[data-role=read-log]').scrollWidth - q.querySelector('[data-role=read-log]').clientWidth }; };
async function pend() {
  const ids = idsOf(), rd = reader(ids), long = '이 글은 말풍선이 가장 넓어질 만큼 길어서 옆에 남는 자리가 가장 좁습니다. 그래도 상태가 말풍선과 겹치지 않아야 합니다.';
  rd.sends('rv-work', [['도는 턴에 끼워 넣은 글', 'confirmed', { reason: 'typed' }], ['바로 앞에 보낸 글', 'sent'], ['표는 내가 맡을게', 'queued', { origin: 'agent', from: 'x-head' }], [long, 'queued']]); rd.sends('rv-done', [[long, 'failed'], ['취소한 글', 'cancelled'], ['확인하지 못한 글입니다. ' + long, 'unconfirmed']]); rd.sends('rv-empty', [['첫 메시지입니다', 'sent']]);
  const want = { 'rv-work': 'in,go,wait,wait', 'rv-done': 'no,off,maybe', 'rv-empty': 'go' }, judge = (where, n, x) => check(where + ' ' + n, [...x.l.map((y) => y.st)].sort().join() === want[n].split(',').sort().join() && x.l.every((y) => y.clear && y.in && y.text && y.title && !/read\./.test(y.text + y.title)) && x.l.filter((y) => !y.mine).length === (n === 'rv-work' ? 1 : 0) && x.wide <= 0, x);
  call('settings.set', { key: 'cardFace', value: 'read' }); const patch = patchBy(ids);
  for (const lang of ['ko', 'en']) {
    call('settings.set', { key: 'language', value: lang }); const { app, page, errs } = await openWin([1500, 1100]);
    try {
      await page.exposeFunction('__read', (p) => rd.read(p)); await page.evaluate(FAKE, { patch }); await sleep(800);
      for (const n of Object.keys(want)) for (const w of [360, 760]) { await page.evaluate(([name, W]) => { const st = window.__mt.getState(), s = [...st.sessions.values()].find((x) => x.name === name), r = st.nodes.get(s.sessionId); st.nodes.set(s.sessionId, { ...r, w: W, h: 700 }); st.nodes = new Map(st.nodes); }, [n, w]); await fly(page, n); await sleep(700); judge('PC ' + lang + ' ' + w, n, await page.evaluate(PENDS, N(n))); await page.locator(N(n)).screenshot({ path: path.join(OUT, 'pend-pc-' + lang + '-' + w + '-' + n + '.png') }); }
      check('페이지 오류 없음 ' + lang, !errs.length, errs);
    } finally { await closeApp(app); }
  }
  await withPhone(ids, rd, async ({ pg, go, errs }) => {
    for (const lang of ['ko', 'en']) { call('settings.set', { key: 'language', value: lang }); await sleep(500); for (const w of [390, 320]) { await pg.setViewportSize({ width: w, height: 800 }); for (const n of Object.keys(want)) { await go(n); if (await pg.$('[data-action=face-read]:not(.on)')) await pg.tap('[data-action=face-read]'); await sleep(1000); judge('휴대폰 ' + lang + ' ' + w, n, await pg.evaluate(PENDS, '[data-role=mp-session]')); await pg.screenshot({ path: path.join(OUT, 'pend-phone-' + lang + '-' + w + '-' + n + '.png') }); } } }
    check('휴대폰 페이지 오류 없음', !errs.length, errs);
  });
  call('settings.set', { key: 'language', value: 'ko' });
}

// 보낸 글이 언제 어떻게 보이는가: Enter부터 말풍선까지의 시간과 그 사이 화면. 실제 하네스 하나씩(RV_KINDS=claude,codex). 바뀔 때마다 한 줄씩 적는다
const WATCH = ([sel, u]) => {
  const q = () => document.querySelector(sel), rows = (window.__seen = []); let last = '', shots = 0; window.__t0 = null;
  addEventListener('keydown', (e) => { if (e.key === 'Enter' && window.__t0 == null) window.__t0 = performance.now(); }, { capture: true, once: true }); addEventListener('pointerdown', (e) => { if (window.__t0 == null && e.target.closest && e.target.closest('[data-action=mp-send]')) window.__t0 = performance.now(); }, true);
  const look = () => {
    const el = q(); if (!el) return; const me = [...el.querySelectorAll('[data-role=read-me]')].filter((e) => e.textContent.includes(u)), st = me.map((e) => { const w = e.closest('[data-pend]'); return w ? w.dataset.pend : 'rec'; }), now = el.querySelector('[data-role=read-now]'), r = me[0] && me[0].getBoundingClientRect(), log = el.querySelector('[data-role=read-log]');
    for (const e of me) if (!e.__t) e.__t = me.length && window.__t0 != null ? 'a' + performance.now().toFixed(0) : 'old';
    const x = { n: me.length, el: me[0] ? me[0].__t : null, more: el.querySelectorAll('[data-role=read-answer], [data-role=read-tools]').length, st: st.join('+'), now: now ? now.dataset.k + ':' + now.textContent.replace(/\d+/g, '#').slice(0, 24) : null, in: me.filter((e) => e.closest('.in')).length, above: r && now ? r.bottom <= now.getBoundingClientRect().top + 1 : null }, k = JSON.stringify(x);
    if (k !== last) { last = k; rows.push([window.__t0 == null ? null : Math.round(performance.now() - window.__t0), x, r ? Math.round(r.top - log.getBoundingClientRect().top) : null, [log.clientHeight, log.scrollHeight, Math.round(log.scrollTop)]]); }
  };
  const loop = () => { look(); if (!window.__stopWatch) requestAnimationFrame(loop); }; window.__stopWatch = false; loop();
};
async function echo() {
  atrium('backend', 'stop'); await sleep(2000); atrium('backend', 'start'); await sleep(5000); call('settings.set', { key: 'cardFace', value: 'read' }); call('settings.set', { key: 'language', value: 'ko' });
  const tag = process.env.RV_SHOT || 'after', all = {};
  for (const kind of (process.env.RV_KINDS || 'claude').split(',')) {
    const name = 'rv-echo-' + kind; if (!idsOf()[name]) call('session.spawn', { cwd: DIR, name, ...(kind === 'claude' ? { model: 'haiku', permissionMode: 'bypassPermissions' } : { kind, flavor: kind, ...(kind === 'codex' ? { model: process.env.RV_CODEX || 'gpt-6-luna', effort: 'low' } : {}) }) });
    const st = () => call('session.list').find((s) => s.name === name), until = async (k, ms = 60000) => { for (const t = Date.now(); Date.now() - t < ms && st().state !== k;) await sleep(200); }; await until('ready'); if (st().state !== 'ready') { check(kind + ': 세션이 준비됐다', false, st().state); continue; }
    const ids = idsOf(), one = async (where, page, sel, send, busy) => {
      const u = Date.now().toString(36); if (busy) { atrium('send', '@' + name, '먼저 ' + u.slice(-3) + 'x: 셸에서 sleep 12 를 실행한 뒤 숫자 1만 답해 줘.'); await until('working', 15000); await sleep(5000); }
      await page.evaluate(WATCH, [sel, u]); await send('보냄 ' + u + ': 숫자 3만 답해 줘.'); const file = (f) => path.join(OUT, 'echo-' + tag + '-' + kind + '-' + where.replace(/[ ,]+/g, '-') + '-' + f + '.png'); for (const [f, ms] of [['a', 60], ['b', 240], ['c', 700]]) { await sleep(ms); await page.screenshot({ path: file(f) }); }
      await until('working', 8000); if (busy) { await until('ready', 60000); await sleep(1500); await until('working', 5000); } await until('ready', 60000); for (const t = Date.now(); Date.now() - t < 25000 && !(await page.evaluate(() => window.__seen.at(-1)[1].st === 'rec'));) await sleep(300); await sleep(3500); await page.screenshot({ path: file('d') }); /* Codex의 첫 턴은 판이 기록 파일을 찾는 데 10초 남짓 걸린다 */ const rows = await page.evaluate(() => { window.__stopWatch = true; return window.__seen; }); all[kind + ' ' + where] = rows; log(kind + ' ' + where + '\n  ' + rows.map((r) => JSON.stringify(r)).join('\n  '));
      const first = rows.find((r) => r[1].n), work = rows.find((r) => r[0] != null && r[1].now && /^work/.test(r[1].now)), rec = rows.find((r) => r[1].st === 'rec'), end = rows[rows.length - 1]; log(kind + ' ' + where + ' 말풍선 ' + (first && first[0]) + 'ms, 일하는 줄 ' + (work && work[0]) + 'ms, 기록 ' + (rec && rec[0]) + 'ms');
      if (tag !== 'after') return; check(kind + ' ' + where + ': 보낸 글이 먼저 보이고 하나뿐이며 일하는 줄보다 위에 있다', first && first[0] < (busy ? 600 : 500) && (busy || !work || first[0] <= work[0]) && rows.every((r) => r[1].n <= 1 && r[1].above !== false) && rows.slice(rows.indexOf(first)).every((r) => r[1].n === 1) && end[1].st === 'rec', { first, work, rec });
      const i = rows.indexOf(rec), was = rows[i - 1]; check(kind + ' ' + where + ': 기록으로 바뀔 때 다시 들어오거나 튀지 않는다', !rec || !was || !was[1].n || ((rec[1].el === was[1].el || !rec[1].in) && (rec[1].more !== was[1].more || Math.abs(rec[2] - was[2]) <= 1)), { was, rec });
    };
    const { app, page, errs } = await openWin();
    try { await fly(page, name); await sleep(1500); const send = async (t) => { await page.fill('.mt-cmd-input', '@' + name + ' ' + t); await page.press('.mt-cmd-input', 'Enter'); }; await one('PC, 쉬는 중', page, N(name), send, false); await one('PC, 일하는 중', page, N(name), send, true); check('페이지 오류 없음', !errs.length, errs); } finally { await closeApp(app); }
    await withPhone(ids, reader(ids), async ({ pg, go, errs: pe }) => {
      await pg.evaluate(() => { window.__real = true; }); await go(name); if (await pg.$('[data-action=face-read]:not(.on)')) await pg.tap('[data-action=face-read]'); await sleep(1500); const S = '[data-role=mp-session]', send = async (t) => { await pg.fill(S + ' [data-role=mp-input] textarea', t); await pg.tap('[data-action=mp-send]'); };
      await one('휴대폰, 쉬는 중', pg, S, send, false); await one('휴대폰, 일하는 중', pg, S, send, true); check('휴대폰 페이지 오류 없음', !pe.length, pe);
    });
    if (process.env.RV_KEEP !== '1') atrium('kill', name, '--yes');
  }
  fs.writeFileSync(path.join(OUT, 'echo-' + tag + '.json'), JSON.stringify(all, null, 1));
}

async function stop() {
  for (const n of NAMES) { try { if (idsOf()[n]) atrium('kill', n, '--yes'); } catch (e) { log('kill ' + n + ' ' + e.message.slice(0, 120)); } }
  for (const a of [['terminal', 'stop', '--yes'], ['backend', 'stop']]) { try { log(atrium(...a).trim().slice(0, 200)); } catch (e) { log(a.join(' ') + ' ' + e.message.slice(0, 200)); } }
}

try { await { setup, pc, room, subs, heads, halt, fix, fixlive, echo, pend, phone, mem, live, stop }[WHAT](); } catch (e) { check('실행', false, e.stack || e.message); }
const fail = results.filter((x) => !x.ok);
fs.writeFileSync(path.join(OUT, WHAT + '-results.json'), JSON.stringify(results, null, 1));
log((fail.length ? 'FAIL ' : 'OK ') + (results.length - fail.length) + '/' + results.length);
process.exit(fail.length ? 1 : 0);
