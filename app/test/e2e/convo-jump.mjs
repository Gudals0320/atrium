// u480f98 창 시험: 할 일 카드 → "대화에서 보기"(PC 목록 옆 패널, 세션 맵 미니 창, 휴대폰 화면 가득 시트).
// 판: 따로 띄운 개발용 판(atrium-dev-cjump, 48177, backend/.dev)만. 창 원격 디버깅 9657, 휴대폰 흉내 프록시 48277. 한 번에 창·브라우저 하나.
// 기록: 판이 띄운 haiku 리드에는 말을 걸지 않는다. 판은 띄운 세션의 기록을 hook이 알려 준 자리(transcript_path)에서 읽으니, 시험 판에만 그 세션의 hook 토큰으로
//   상태를 바꾸지 않는 hook(SubagentStop) 한 번을 보내 기록 자리를 시험 폴더(ATRIUM_CLAUDE_PROJECTS 아래)의 지어낸 Claude Code 기록으로 알려 준다(실제 ~/.claude는 건드리지 않는다).
// 실행: node app/test/e2e/convo-jump.mjs <setup|pc|map|phone|stop> [round]   결과는 워크트리의 experiments/convo-jump/<round>/(저장소 밖).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const WHAT = process.argv[2] || 'pc';
const TAG = process.argv[3] || 'round-1';
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev');
const OUT = path.join(REPO, 'experiments', 'convo-jump', TAG);
const BOARD = 'atrium-dev-cjump', PORT = '48177', DEBUG = '9657', SIM = 48277;
const FOLDER = 'C:\\Workspace\\mtask-cjump-a', CONVOS = 'C:\\Workspace\\mtask-cjump-projects';
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_|MT_HERDR|CLAUDECODE$|CLAUDE_CODE_|CLAUDE_EFFORT|CLAUDE_PID$|CLAUDE_AGENT_SDK|ELECTRON_RUN_AS_NODE)/.test(k)) delete process.env[k];
process.env.MT_E2E_OUT = path.relative(path.join(REPO, 'experiments'), OUT);
const L = await import('./p59-lib.mjs');
const { NAME, LOGIN, LAPTOP_A } = L;
const ENV = {
  ATRIUM_TERMINAL_SESSION: BOARD, ATRIUM_HERDR_SESSION: BOARD, ATRIUM_PORT: PORT,
  ATRIUM_DATA_DIR: path.join(DEV, 'cjump-data'), ATRIUM_APP_USERDATA: path.join(DEV, 'cjump-app'),
  ATRIUM_CLAUDE_PROJECTS: CONVOS, ATRIUM_CLAUDE_DESKTOP: 'none', ATRIUM_TEST_PREFIX: 'mtask-cjump-', ATRIUM_USAGE_PROBE: 'off',
  ATRIUM_TAILSCALE: path.join(REPO, 'app', 'test', 'e2e', 'p49-fake-tailscale.mjs'), P49_FAKE_TS_PORT: PORT,
  ATRIUM_WEB_HOSTS: NAME + ':' + SIM + ',localhost:' + SIM,
};
Object.assign(process.env, ENV);
fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(CONVOS, { recursive: true });
const { logger, sleep, launch, closeApp } = await import('./harness.mjs');
const { assertTestBoard } = await import('./p9-guard.mjs');
assertTestBoard(ENV, { root: DEV });
const { boardAgent } = await import('./lib/board-agent.mjs');
const toUrl = (p) => 'file:///' + p.replace(/\\/g, '/');
const { transcriptPathFor } = await import(toUrl(path.join(REPO, 'backend', 'src', 'launch.mjs')));

const log = logger('cjump-' + WHAT + '-' + TAG);
const atrium = (...a) => execFileSync(process.execPath, [path.join(REPO, 'backend', 'bin', 'atrium.mjs'), '--dev', ...a], { encoding: 'utf8', env: process.env, timeout: 180000 });
const call = (m, p = {}) => JSON.parse(atrium('--json', 'call', m, JSON.stringify(p)));
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); log((ok ? 'PASS ' : 'FAIL ') + name + (detail !== '' ? ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 1600)) : '')); };
const shot = (pg, name, opts = {}) => pg.screenshot({ path: path.join(OUT, name + '.png'), ...opts }).then(() => log('그림 ' + name + '.png')).catch((e) => log('스크린숏 실패 ' + name + ' ' + e.message.slice(0, 80)));
const AWAKE = ['--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'];
const LEAD = 'cjump-lead', LEAD2 = 'cjump-near';
const sess = (n) => call('session.list').find((s) => s.name === n);
const open = () => call('decision.list').cards || [];
async function waitFor(fn, ms = 30000, every = 300) { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) return null; await sleep(every); } }

// ---------- 지어낸 기록 ----------
const LONGWORD = 'src/renderer/components/really/deeply/nested/folder/structure/that/never/breaks/CacheLayerWithAVeryLongName.jsx';
const Q_TEXT = '캐시 계층을 그대로 두고 만료 시간만 줄일까요, 아니면 통째로 걷어 내고 저장소에서 바로 읽을까요?';
const CARD_Q = '캐시 계층: 만료 시간만 줄이기 vs 통째로 걷어 내고 바로 읽기, 어느 쪽으로 갈까요?'; // 말을 바꾼 손 카드 질문
const iso = (t) => new Date(t).toISOString();
let tu = 0;
const C = {
  user: (t, text, extra = {}) => ({ type: 'user', timestamp: iso(t), message: { role: 'user', content: text }, ...extra }),
  text: (t, text) => ({ type: 'assistant', timestamp: iso(t), message: { role: 'assistant', content: [{ type: 'text', text }] } }),
  think: (t, thinking) => ({ type: 'assistant', timestamp: iso(t), message: { role: 'assistant', content: [{ type: 'thinking', thinking }] } }),
  tool: (t, name, input) => { const id = 'toolu_' + (++tu); return [{ type: 'assistant', timestamp: iso(t), message: { role: 'assistant', content: [{ type: 'tool_use', id, name, input }] } }, { type: 'user', timestamp: iso(t + 400), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: name === 'Bash' ? 'ok\n' + 'line '.repeat(30) : 'file body…' }] } }]; },
};
// 앞 턴 n개(도구·생각·마크다운), 닻 턴(도구 여럿 + 끝 답에 질문), 사이에 중단 줄·판 알림
function before(t0) {
  const rows = [];
  let t = t0;
  for (let i = 1; i <= 7; i++) {
    rows.push(C.user(t += 4000, `${i}번째 지시: 읽기 길 ${i}을 살펴봐 줘`));
    if (i % 2) rows.push(C.think(t += 1000, `${i}번째 턴 생각: 먼저 파일을 본다`));
    rows.push(...C.tool(t += 1500, 'Read', { file_path: `C:/repo/${LONGWORD}` }));
    rows.push(...C.tool(t += 1500, 'Bash', { command: `rg -n cache src | head -${i * 10}` }));
    rows.push(C.text(t += 2000, `## ${i}번째 정리\n\n- 읽은 파일: \`${LONGWORD}\`\n- 찾은 것: 같은 자료를 ${i}번 읽음\n\n| 길 | 비용 |\n|---|---|\n| 캐시 | 낮음 |\n| 바로 | 높음 |\n\n다음 턴에 이어 봅니다.`));
    if (i === 4) rows.push(C.user(t += 500, '[Request interrupted by user]'));
    if (i === 5) rows.push(C.user(t += 500, '[Atrium] @helper 하위가 끝났습니다: 조사 보고가 왔습니다\n둘째 줄: 자세한 보고는 기록 파일에'));
  }
  // 닻 턴
  rows.push(C.user(t += 4000, '캐시 문제를 어떻게 풀지 정리해서 물어봐 줘'));
  rows.push(C.think(t += 800, '두 길을 비교한다'));
  for (const [n, inp] of [['Read', { file_path: 'C:/repo/src/cache.js' }], ['Grep', { pattern: 'expire', path: 'src' }], ['Bash', { command: 'npm test -- cache' }], ['Edit', { file_path: 'C:/repo/src/cache.js', old_string: 'a', new_string: 'b' }]]) rows.push(...C.tool(t += 1200, n, inp));
  rows.push(C.text(t += 2500, `두 길을 비교했습니다.\n\n1. **만료만 줄이기**: 고칠 곳이 적고 바로 됩니다. 다만 같은 자료를 여전히 여러 번 읽습니다.\n2. **통째로 걷어 내기**: \`${LONGWORD}\`까지 손봐야 하지만 읽기가 한 번으로 줍니다.\n\n\`\`\`js\nconst cache = new Map(); // 지금 꼴\n\`\`\`\n\n${Q_TEXT} 저는 1번을 권합니다.`));
  return { rows, t };
}
const AFTER_TURNS = 4; // 닻 뒤 턴(사람 글 + 답) → 뒤 메시지 8개
function afterRows(t0) {
  let t = t0;
  const out = [];
  for (let i = 1; i <= AFTER_TURNS; i++) {
    out.push(C.user(t += 3000, `뒤 ${i}번째 지시: 다른 일을 해 줘`), ...C.tool(t += 1000, 'Edit', { file_path: `C:/repo/doc${i}.md`, old_string: 'x', new_string: 'y' }));
    out.push(C.text(t += 2000, `뒤 ${i}번째 답입니다.\n\n` + Array.from({ length: 5 }, (_, k) => `- 고친 곳 ${k + 1}: 문단을 다듬고 예시를 보탰습니다.`).join('\n')));
  }
  return out;
}
const jsonl = (rows) => rows.map((o) => JSON.stringify(o)).join('\n') + '\n';
const fileOf = (s) => transcriptPathFor(CONVOS, s.cwd, s.sessionId);
async function pointRecord(s, file) {
  const raw = fs.readFileSync(path.join(ENV.ATRIUM_DATA_DIR, 'sessions', s.sessionId + '.json'), 'utf8');
  const tok = (raw.match(/Bearer ([0-9a-f]{20,})/) || [])[1];
  if (!tok) throw new Error('hook 토큰 없음 ' + s.name);
  const r = await fetch('http://127.0.0.1:' + PORT + '/hooks/claude', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + tok, 'x-mt-session': s.sessionId }, body: JSON.stringify({ hook_event_name: 'SubagentStop', transcript_path: file }) });
  if (!r.ok) throw new Error('hook ' + r.status);
  await sleep(300);
}

async function setup() {
  log(atrium('backend', 'start').trim().slice(0, 300));
  fs.mkdirSync(FOLDER, { recursive: true }); fs.writeFileSync(path.join(FOLDER, 'README.md'), '# mtask-cjump-a\n');
  call('workspace.open', { path: FOLDER, select: true });
  for (const [key, value] of [['language', 'ko'], ['autoDecisions', false], ['todoTidyMode', 'off'], ['sleepAfterMin', 0], ['sessionSleepAfterMin', 0]]) { try { call('settings.set', { key, value }); } catch (e) { log('set ' + key + ': ' + String(e.message).split('\n')[0]); } }
  const ag = boardAgent({ env: ENV });
  for (const n of [LEAD, LEAD2]) if (!sess(n)) await ag.lead(n, { cwd: FOLDER });
  check('판 세션 ready', [LEAD, LEAD2].every((n) => sess(n) && sess(n).state === 'ready'), call('session.list').map((s) => s.name + ':' + s.state));
}

// 카드를 새로: 리드 기록(앞 턴 + 닻 턴) → 손 카드 → 뒤 턴. near 리드는 기록 없이 카드 → (흐린 단추) → 끝이 사람 글인 기록
async function freshCards() {
  for (const c of open()) try { call('decision.ignore', { id: c.id }); } catch {}
  const s = sess(LEAD), s2 = sess(LEAD2);
  const f = fileOf(s), f2 = fileOf(s2);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  try { fs.rmSync(f2, { force: true }); } catch {}
  const now = Date.now();
  const b = before(now - 10 * 60000);
  fs.writeFileSync(f, jsonl(b.rows));
  await pointRecord(s, f); await pointRecord(s2, f2);
  const ag = boardAgent({ env: ENV });
  const a = await ag.ask(LEAD, CARD_Q, { options: ['만료만 줄이기 (권장)', '통째로 걷어 내기'], why: '같은 자료를 여러 번 읽어 화면이 늦습니다.' });
  fs.appendFileSync(f, jsonl(afterRows(Date.now() + 1000)));
  const n2 = await ag.ask(LEAD2, '배포 전에 무엇을 먼저 할까요?', { options: ['시험', '배포'] });
  return { ask: a.id, near: n2.id, file: f, file2: f2, near0: now };
}

const overflowIn = (pg, sel) => pg.evaluate((sel) => {
  const box = document.querySelector(sel); if (!box) return null;
  const b = box.getBoundingClientRect(); let worst = null;
  for (const el of box.querySelectorAll('*')) { const r = el.getBoundingClientRect(); if (!r.width) continue; if (el.closest('pre, .mt-md table, .mt-cj-think-text')) continue; const over = Math.round(r.right - b.right); if (over > 1 && (!worst || over > worst.over)) worst = { over, tag: el.tagName, cls: String(el.className).slice(0, 60), text: (el.textContent || '').slice(0, 40) }; }
  return { ok: !worst && box.scrollWidth <= box.clientWidth + 1, box: Math.round(b.width), worst, sw: box.scrollWidth, cw: box.clientWidth };
}, sel);
const P = '[data-role=convo-jump]';
const panelInfo = (pg) => pg.evaluate((P) => {
  const p = document.querySelector(P); if (!p) return null;
  const r = p.getBoundingClientRect(); const body = p.querySelector('[data-role=cj-body]');
  const a = p.querySelector('[data-cj-anchor="1"]');
  let center = null;
  if (a && body) { const ar = a.getBoundingClientRect(), br = body.getBoundingClientRect(); center = Math.round(((ar.top + ar.bottom) / 2 - br.top) / br.height * 100); }
  const hl = (() => { try { const h = CSS.highlights.get('mt-cj-flash') || CSS.highlights.get('mt-cj-mark'); if (!h) return null; const rg = [...h][0]; const rr = rg.getBoundingClientRect(), br = body.getBoundingClientRect(); return { text: rg.toString(), mid: Math.round(((rr.top + rr.bottom) / 2 - br.top) / br.height * 100) }; } catch { return null; } })();
  return { mode: p.dataset.mode, left: Math.round(r.left), right: Math.round(r.right), top: Math.round(r.top), bottom: Math.round(r.bottom), vw: innerWidth, vh: innerHeight, hl: body && body.dataset.hl, hlText: body && body.dataset.hlText, anchor: !!a, center, hlRange: hl, after: (p.querySelector('[data-role=cj-after]') || {}).textContent || null, afterN: Number((p.querySelector('[data-role=cj-after]') || { dataset: {} }).dataset.n || 0), tools: [...p.querySelectorAll('[data-role=cj-tools]')].map((x) => Number(x.dataset.n)), users: p.querySelectorAll('[data-role=cj-user]').length, answers: p.querySelectorAll('[data-role=cj-answer]').length, approx: !!p.querySelector('[data-role=cj-approx]'), older: !!p.querySelector('[data-role=cj-older]'), notice: p.querySelectorAll('[data-role=cj-notice]').length, notes: p.querySelectorAll('[data-role=cj-note]').length, think: p.querySelectorAll('[data-role=cj-think]').length, card: !!p.querySelector('[data-role=cj-card] [data-role=decision], [data-role=cj-card] [data-role=mp-todo]'), answered: !!p.querySelector('[data-role=cj-answered]'), floatA: !!p.querySelector('[data-action=cj-to-anchor]'), floatB: !!p.querySelector('[data-action=cj-to-bottom]') };
}, P);

// ---------- PC ----------
async function pcOpen(page, ids, id = ids.ask) {
  if (!(await page.$('[data-role=decisions-list]'))) { await page.click('[data-role=decisions]'); await sleep(800); }
  const btn = '[data-role=decisions-list] [data-role=decision][data-id="' + id + '"] [data-action=convo-jump]';
  await page.waitForSelector(btn, { timeout: 15000 });
  await page.click(btn);
  await page.waitForSelector(P + ' [data-role=cj-body][data-count]', { timeout: 15000 });
}
async function pc() {
  const { app, page } = await launch({ log, env: { ...ENV }, args: ['--remote-debugging-port=' + DEBUG, ...AWAKE] });
  try {
    await page.setViewportSize({ width: 1440, height: 960 }).catch(() => {});
    await sleep(2500);
    call('settings.set', { key: 'language', value: 'ko' }); await sleep(800);
    const ids = await freshCards();
    log('cards ' + JSON.stringify(ids));
    await page.click('[data-role=decisions]'); await sleep(900);
    const btns = await page.evaluate(() => [...document.querySelectorAll('[data-role=decisions-list] [data-role=decision]')].map((d) => { const b = d.querySelector('[data-action=convo-jump]'); return { id: d.dataset.id, btn: !!b, why: b ? b.dataset.why || null : null, title: b ? b.title : null }; }));
    check('[pc] 카드 머리 단추: 리드 카드 켬, 기록 없는 카드는 흐림(까닭 글)', btns.some((x) => Number(x.id) === ids.ask && x.btn && !x.why) && btns.some((x) => Number(x.id) === ids.near && x.why === 'no_record' && /기록/.test(x.title || '')), btns);
    await shot(page, 'pc-list-buttons');
    await pcOpen(page, ids);
    await sleep(350);
    const p1 = await panelInfo(page);
    await shot(page, 'pc-panel-flash');
    check('[pc] 패널: 목록 오른쪽, 목록은 열린 채', p1 && p1.mode === 'right' && !!(await page.$('[data-role=decisions-list]')), p1);
    check('[pc] 닻 답에 띠, 질문과 닮은 문장을 밝힘(말을 바꾼 카드 질문)', p1.anchor && p1.hl === 'flash' && String(p1.hlText || '').includes('만료 시간만 줄일까요'), { hl: p1.hl, text: p1.hlText });
    check('[pc] 밝힌 문장이 화면 가운데쯤', p1.hlRange && p1.hlRange.mid > 25 && p1.hlRange.mid < 75, p1.hlRange);
    const expectAfter = AFTER_TURNS * 2;
    check('[pc] 닻 뒤 줄 "이 카드 뒤에 메시지 n개"', p1.afterN === expectAfter && (p1.after || '').includes('이 카드 뒤에 메시지 ' + expectAfter + '개'), p1.after);
    check('[pc] 도구 묶음(닻 턴의 도구 4개가 한 줄)', p1.tools.includes(4), p1.tools);
    check('[pc] 앞 턴 몇 개만 먼저(위로 더 싣기 남음)', p1.older && p1.users < 7 + 1 + AFTER_TURNS, { users: p1.users, older: p1.older });
    check('[pc] 아래에 카드 몸통', p1.card, null);
    await sleep(2200);
    const p2 = await panelInfo(page);
    check('[pc] 1.8초 뒤 옅은 표시로', p2.hl === 'mark' && p2.hlRange && String(p2.hlRange.text).includes('만료 시간만'), { hl: p2.hl, r: p2.hlRange });
    await shot(page, 'pc-panel-mark');
    const ov = await overflowIn(page, P + ' [data-role=cj-body]');
    check('[pc] 넘침 없음(긴 경로·표·코드가 패널 폭 안)', ov && ov.ok, ov);
    const squashed = await page.evaluate((P) => [...document.querySelectorAll(P + ' [data-role=cj-user]')].filter((e) => e.scrollHeight > e.clientHeight + 1 && e.textContent.length < 200).map((e) => e.textContent.slice(0, 30)), P);
    check('[pc] 짧은 사람 말풍선이 눌려 잘리지 않는다', squashed.length === 0, squashed);
    // 맨 아래 → 카드 자리로
    await page.evaluate((P) => { const b = document.querySelector(P + ' [data-role=cj-body]'); b.scrollTop = b.scrollHeight; }, P); await sleep(400);
    const p3 = await panelInfo(page);
    check('[pc] 아래로 가면 "카드 자리로" 단추', p3.floatA && !p3.floatB, { a: p3.floatA, b: p3.floatB });
    await page.click(P + ' [data-action=cj-to-anchor]'); await sleep(450);
    const p4 = await panelInfo(page);
    check('[pc] "카드 자리로" → 닻이 가운데로 다시', p4.hlRange && p4.hlRange.mid > 25 && p4.hlRange.mid < 75 && p4.hl === 'flash', p4.hlRange);
    // 위로 → 앞 턴 더
    for (let i = 0; i < 4; i++) { await page.evaluate((P) => { document.querySelector(P + ' [data-role=cj-body]').scrollTop = 0; }, P); await sleep(700); }
    const p5 = await panelInfo(page);
    check('[pc] 위로 올리면 앞 턴을 더 싣는다(끝까지)', p5.users === 7 + 1 + AFTER_TURNS && !p5.older && p5.anchor, { users: p5.users, older: p5.older });
    check('[pc] 판 알림은 접힌 한 줄, 중단 줄은 흐린 한 줄, 생각은 접힘', p5.notice === 1 && p5.notes >= 1 && p5.think >= 1, { notice: p5.notice, notes: p5.notes, think: p5.think });
    await shot(page, 'pc-panel-older');
    // 이어 붙이기
    await page.click(P + ' [data-action=cj-to-bottom]').catch(() => {}); await sleep(300);
    const t1 = Date.now();
    fs.appendFileSync(ids.file, jsonl([C.user(t1, '이어 붙이기 지시'), C.text(t1 + 500, '이어 붙인 답입니다.')]));
    const live = await waitFor(() => page.evaluate((P) => (document.querySelector(P) || { textContent: '' }).textContent.includes('이어 붙인 답입니다.'), P), 10000, 400);
    const p6 = await panelInfo(page);
    check('[pc] 세션이 일하는 동안 새 메시지를 이어 붙인다(맨 아래에 붙어 있음)', live && p6.floatB === false, { live, floatB: p6.floatB, after: p6.after });
    check('[pc] 닻 뒤 수도 늘어남', p6.afterN === expectAfter + 2, p6.after);
    // 패널 안에서 답 → 카드는 목록에서 빠지고 패널은 그대로 + "답함"
    await page.click(P + ' [data-role=cj-card] [data-action=decision-option]');
    const gone = await waitFor(() => !open().some((c) => c.id === ids.ask), 10000);
    await sleep(800);
    const p7 = await panelInfo(page);
    check('[pc] 패널에서 답 → 카드는 목록에서 빠지고 패널은 열린 채 "답함"', gone && p7 && p7.answered && !(await page.$('[data-role=decisions-list] [data-role=decision][data-id="' + ids.ask + '"]')), { gone: !!gone, answered: p7 && p7.answered });
    await shot(page, 'pc-panel-answered');
    // Esc: 패널만 닫힘
    await page.keyboard.press('Escape'); await sleep(300);
    check('[pc] Esc는 패널만 닫는다(목록은 그대로)', !(await page.$(P)) && !!(await page.$('[data-role=decisions-list]')));
    // 닻을 못 찾은 카드(근사)
    const s2 = sess(LEAD2);
    const tN = ids.near0;
    fs.mkdirSync(path.dirname(ids.file2), { recursive: true });
    fs.writeFileSync(ids.file2, jsonl([C.user(tN - 60000, '첫 지시'), C.text(tN - 55000, '첫 답: 배포 준비를 살펴봤습니다.'), C.user(tN - 20000, '둘째 지시(아직 답 없음)')]));
    await sleep(1500); void s2;
    // jump가 바뀌려면 카드 보기가 다시 와야 한다(판 방송). 목록을 다시 열어 단추를 본다
    await page.keyboard.press('Escape'); await sleep(300);
    call('decision.raise', { id: ids.near }).toString && null;
    await waitFor(async () => { await page.click('[data-role=decisions]').catch(() => {}); await sleep(500); const ok = await page.$('[data-role=decisions-list] [data-role=decision][data-id="' + ids.near + '"] [data-action=convo-jump]:not([data-why])'); if (!ok) { await page.keyboard.press('Escape'); await sleep(300); } return !!ok; }, 12000, 200);
    await pcOpen(page, ids, ids.near); await sleep(500);
    const p8 = await panelInfo(page);
    check('[pc] 정확한 자리를 못 찾으면 가장 가까운 답 + 한 줄', p8 && p8.approx && p8.anchor, p8);
    await shot(page, 'pc-panel-approx');
    // 바깥 누르기로 닫힘
    const pb = await panelInfo(page); await page.mouse.click(Math.min(pb.vw - 8, pb.right + 12), 500); await sleep(300);
    check('[pc] 바깥 누르기로 닫힘', !(await page.$(P)));
    // 좁은 창 900: 패널이 화면 안(목록 위에 겹침)
    await page.setViewportSize({ width: 900, height: 820 }).catch(() => {}); await sleep(700);
    await pcOpen(page, ids, ids.near); await sleep(400);
    const p9 = await panelInfo(page);
    const ov9 = await overflowIn(page, P + ' [data-role=cj-body]');
    check('[pc] 좁은 창(900): 패널이 화면 안(겹침)', p9 && p9.left >= 0 && p9.right <= p9.vw && p9.bottom <= p9.vh && p9.mode === 'over', p9 && { mode: p9.mode, left: p9.left, right: p9.right, vw: p9.vw });
    check('[pc] 좁은 창(900): 넘침 없음', ov9 && ov9.ok, ov9);
    await shot(page, 'pc-narrow-900');
    await page.keyboard.press('Escape'); await sleep(200); await page.keyboard.press('Escape'); await sleep(200);
    // en
    await page.setViewportSize({ width: 1440, height: 960 }).catch(() => {});
    call('settings.set', { key: 'language', value: 'en' }); await sleep(1200);
    await pcOpen(page, ids, ids.near); await sleep(500);
    const en = await page.evaluate((P) => document.querySelector(P).textContent, P);
    check('[pc en] 영어 글', /Open on board/.test(en) && /nearest reply/.test(en), en.slice(0, 160));
    await shot(page, 'pc-en');
    await page.keyboard.press('Escape'); await sleep(200);
  } finally { await closeApp(app); call('settings.set', { key: 'language', value: 'ko' }); }
}

// ---------- 세션 맵 미니 창 ----------
async function map() {
  const { app, page } = await launch({ log, env: { ...ENV }, args: ['--remote-debugging-port=' + DEBUG, ...AWAKE] });
  try {
    await page.setViewportSize({ width: 1440, height: 960 }).catch(() => {});
    await sleep(2500);
    const ids = await freshCards();
    if (!(await page.evaluate(() => !!window.__mt.getState().missionOpen))) { await page.click('[data-role=sessions-pill]'); await sleep(1500); }
    const node = '[data-role="mission"] .mt-ta-card[data-name="' + LEAD + '"]';
    await page.waitForSelector(node, { timeout: 20000 }); await sleep(800);
    await page.evaluate((n) => { const L = window.__mtTa.lay(); const hit = [...L.cards.entries()].find(([, b]) => b.node.name === n); window.__mtTa.flyTo(hit[0], 1); }, LEAD);
    await sleep(900);
    const pop = '[data-role=map-todo-pop]';
    for (let i = 0; i < 2 && !(await page.$(pop)); i++) { await page.click(node); await sleep(700); }
    await page.waitForSelector(pop + ' [data-action=convo-jump]', { timeout: 10000 });
    await page.click(pop + ' [data-action=convo-jump]');
    await page.waitForSelector(P + ' [data-role=cj-body][data-count]', { timeout: 15000 }); await sleep(500);
    const p = await panelInfo(page);
    check('[map] 미니 창에서 열림, 미니 창은 그대로, 패널은 화면 안', p && p.anchor && !!(await page.$(pop)) && p.left >= 0 && p.right <= p.vw, p);
    await shot(page, 'map-panel');
    await page.click(P + ' [data-role=cj-body]'); await sleep(300);
    check('[map] 패널 안 누르기는 미니 창을 닫지 않는다', !!(await page.$(pop)) && !!(await page.$(P)));
    await page.keyboard.press('Escape'); await sleep(300);
    check('[map] Esc는 패널 먼저(미니 창과 세션 맵은 그대로)', !(await page.$(P)) && !!(await page.$(pop)) && (await page.evaluate(() => !!window.__mt.getState().missionOpen)));
    void ids;
    await page.keyboard.press('Escape'); await sleep(300);
  } finally { await closeApp(app); }
}

// ---------- 휴대폰 ----------
const SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const pwDir = path.join(process.env.LOCALAPPDATA || '', 'ms-playwright');
const chromeExe = (() => { try { return fs.readdirSync(pwDir).filter((x) => /^chromium-\d+$/.test(x)).sort().reverse().map((x) => path.join(pwDir, x, 'chrome-win64', 'chrome.exe')).find((f) => fs.existsSync(f)); } catch { return null; } })();
async function phone() {
  const pw = await import('playwright');
  const { startTsSim } = await import(toUrl(path.join(REPO, 'backend', 'tools', 'ts-sim-proxy.mjs')));
  const sim = startTsSim({ listen: SIM, target: Number(PORT), name: NAME, login: LOGIN, keepOrigin: true }); sim.cfg.ip = LAPTOP_A;
  await sim.ready;
  const browser = await pw.chromium.launch({ headless: true, ...(chromeExe ? { executablePath: chromeExe } : {}) });
  try {
    call('settings.set', { key: 'language', value: 'ko' });
    const ids = await freshCards();
    const ctx = await browser.newContext({ viewport: { width: 393, height: 852 }, screen: { width: 393, height: 852 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: SAFARI, locale: 'ko-KR', reducedMotion: 'reduce' });
    const pg = await ctx.newPage();
    const errs = []; pg.on('pageerror', (e) => errs.push(e.message));
    await pg.goto('http://localhost:' + SIM + '/');
    await pg.waitForSelector('[data-role=pair]', { timeout: 30000 });
    await pg.fill('[data-field=pair-code]', call('device.code').code);
    await pg.click('[data-action=pair-submit]');
    await pg.waitForSelector('[data-role=mp-ready]', { state: 'attached', timeout: 60000 });
    const cardSel = (id) => '[data-role=mp-todo][data-id="' + id + '"]';
    await pg.waitForSelector(cardSel(ids.ask) + ' [data-action=convo-jump]', { timeout: 20000 });
    await pg.evaluate((s) => document.querySelector(s).scrollIntoView({ block: 'start' }), cardSel(ids.ask)); await sleep(500);
    await shot(pg, 'phone-home-button');
    const hist0 = await pg.evaluate(() => history.length);
    await pg.click(cardSel(ids.ask) + ' [data-action=convo-jump]');
    await pg.waitForSelector(P + ' [data-role=cj-body][data-count]', { timeout: 15000 }); await sleep(600);
    const p = await panelInfo(pg);
    check('[phone] 화면 가득 시트, 닻·밝힘, 아래 카드 몸통', p && p.mode === 'sheet' && p.left === 0 && p.right === 393 && p.anchor && p.card && (p.hl === 'flash' || p.hl === 'mark'), p);
    const ov = await overflowIn(pg, P + ' [data-role=cj-body]');
    const doc = await pg.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: innerWidth }));
    check('[phone] 넘침 없음(시트 안, 페이지 가로 스크롤 없음)', ov && ov.ok && doc.sw <= doc.iw + 1, { ov, doc });
    const squashed = await pg.evaluate((P) => [...document.querySelectorAll(P + ' [data-role=cj-user]')].filter((e) => e.scrollHeight > e.clientHeight + 1 && e.textContent.length < 200).length, P);
    check('[phone] 짧은 사람 말풍선이 눌려 잘리지 않는다', squashed === 0, squashed);
    await shot(pg, 'phone-sheet');
    await pg.evaluate((P) => { const b = document.querySelector(P + ' [data-role=cj-body]'); b.scrollTop = b.scrollHeight; }, P); await sleep(400);
    await shot(pg, 'phone-sheet-after');
    await pg.goBack(); await sleep(600);
    check('[phone] 뒤로 가기로 시트만 닫힘(홈 그대로)', !(await pg.$(P)) && !!(await pg.$(cardSel(ids.ask))), { hist0 });
    // 판에서 열기 → 그 세션 화면
    await pg.click(cardSel(ids.ask) + ' [data-action=convo-jump]');
    await pg.waitForSelector(P + ' [data-action=cj-open-board]', { timeout: 15000 });
    await pg.click(P + ' [data-action=cj-open-board]'); await sleep(900);
    const view = await pg.evaluate(() => (document.querySelector('[data-role=mp]') || { dataset: {} }).dataset.view);
    check('[phone] "판에서 열기" → 시트가 닫히고 그 세션 화면', !(await pg.$(P)) && view === 'session', view);
    check('[phone] 페이지 오류 없음', errs.length === 0, errs.slice(0, 3));
    await ctx.close();
  } finally { await browser.close(); sim.close && sim.close(); }
}

async function stop() {
  try { for (const c of open()) call('decision.ignore', { id: c.id }); } catch {}
  for (const n of [LEAD, LEAD2]) { try { if (sess(n)) log(atrium('kill', n, '--yes').trim().slice(0, 200)); } catch (e) { log('kill ' + String(e.message).slice(0, 160)); } }
  await sleep(2000);
  try { log(atrium('terminal', 'stop', '--yes').trim().slice(0, 200)); } catch (e) { log('terminal stop ' + String(e.message).slice(0, 160)); }
  try { log(atrium('backend', 'stop').trim().slice(0, 200)); } catch (e) { log('backend stop ' + String(e.message).slice(0, 160)); }
}

if (WHAT === 'setup') await setup();
else if (WHAT === 'pc') await pc();
else if (WHAT === 'map') await map();
else if (WHAT === 'phone') await phone();
else if (WHAT === 'stop') await stop();
const fail = results.filter((r) => !r.ok);
fs.writeFileSync(path.join(OUT, WHAT + '-results.json'), JSON.stringify(results, null, 1));
log('결과 ' + (results.length - fail.length) + '/' + results.length);
process.exit(fail.length ? 1 : 0);
