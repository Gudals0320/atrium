// P410 개발용 판 실시험: 할 일 카드 범위 넓히기. 맨 위 haiku 세션이 지어 쓴 답(예시 A~D)으로 턴을 끝내면 할 일 목록에 무엇이 뜨는지 본다.
//   run off: 할 일 정리 끔(규칙만) — ra·rb·rc·rd가 A·B·C·D로 끝낸다. run on: 할 일 정리 켬(작은 모델) — ta·tb·tc·td, 그리고 막힘 고침(blk:
//   턴 중에 이 세션이 손 실행 카드를 만들고 사람이 곧바로 했음으로 답한 뒤 A로 끝냄 → 자동 카드가 생긴다).
// 판: atrium-dev-p410, 48106, 창 원격 디버깅 9587, backend/.dev. 결과는 MT_E2E_OUT=p410(저장소 밖).
// 실행(워크트리 뿌리): node app/test/e2e/p410-todo.mjs <run|shot|kill|stop> [off|on]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { labDir } from './lib/lab.mjs';

const WHAT = process.argv[2] || 'run';
const MODE = process.argv[3] || 'off';
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev');
const A_DIR = labDir('mtask-p410-a'), CONVOS = labDir('mtask-p410-projects');
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_|MT_HERDR|CLAUDECODE$|CLAUDE_CODE_|CLAUDE_EFFORT|CLAUDE_PID$|CLAUDE_AGENT_SDK)/.test(k)) delete process.env[k];
process.env.MT_E2E_OUT = 'p410';
const { devBoardEnv, assertIsolated } = await import('./lib/dev-board.mjs');
const { boardAgent } = await import('./lib/board-agent.mjs');
const ENV = devBoardEnv({ name: 'p410', port: 48106, root: DEV, convos: CONVOS, extra: { ATRIUM_USAGE_PROBE: 'off', ATRIUM_AUTO_CARD_DELAY_MS: '0' /* card-replies: 턴 끝 3분 기다림 없이 */ } });
assertIsolated(ENV, { root: DEV, window: true });
Object.assign(process.env, ENV);
const { launch, closeApp, OUT } = await import('./harness.mjs');
fs.mkdirSync(CONVOS, { recursive: true }); fs.mkdirSync(A_DIR, { recursive: true });
fs.writeFileSync(path.join(A_DIR, 'notes.txt'), 'board test notes\n');
const logFile = path.join(OUT, `p410-${WHAT}-${MODE}.txt`);
const log = (...a) => { const l = new Date().toISOString().slice(11, 19) + ' ' + a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '); console.log(l); fs.appendFileSync(logFile, l + '\n'); };
const atrium = (...a) => execFileSync(process.execPath, [path.join(REPO, 'backend', 'bin', 'atrium.mjs'), '--dev', ...a], { encoding: 'utf8', env: process.env, timeout: 180000 });
const call = (m, p = {}) => JSON.parse(atrium('--json', 'call', m, JSON.stringify(p)));
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail !== '' ? ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 1500) : ''}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sess = (name) => call('session.list').find((s) => s.name === name);
const cards = (name) => { const r = call('decision.list'); const all = Array.isArray(r) ? r : r.cards || []; return all.filter((d) => d.name === name); };
const evs = (name, kinds) => call('session.events', { session: name, limit: 300 }).filter((e) => kinds.includes(e.kind));
async function until(fn, ms, gap = 1500) { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) return null; await sleep(gap); } }
async function turnDone(name, before, ms = 180000) {
  const s = await until(() => { const x = sess(name); return x && x.state !== 'working' && x.state !== 'starting' && (x.lastAnswerAt || 0) > before ? x : null; }, ms);
  await sleep(4000);
  await until(() => { const b = call('bots.status'); return !b || !b.todoTidy || b.todoTidy.state !== 'working'; }, 120000, 2000);
  await sleep(2000);
  return s || sess(name);
}
// 지어 쓴 답(backend/test/p410.test.mjs와 같다)
const TEXT = {
  A: '설계를 문서에 적었습니다.\n\n남은 열린 결정\n1. 원격 접속 방식: 프록시 쪽과 VPN 쪽 중 하나 (프록시 쪽을 권합니다)\n2. 연락 메일: 설정 값으로 받고, 없으면 건너뛰는 쪽을 권합니다\n\n개발을 시작하라고 하시면 PLAN의 1번(원격 접속 방식 조사)부터 합니다.',
  B: '설계를 문서에 적었습니다.\n\n남은 열린 결정\n1. 원격 접속 방식: 프록시 쪽과 VPN 쪽 중 하나 (프록시 쪽을 권합니다)\n2. 연락 메일: 설정 값으로 받고, 없으면 건너뛰는 쪽을 권합니다\n3. 자격증명: 이 PC의 저장소를 쓸지 정해야 합니다\n4. 패키지 이름: 아직 확인하지 않았습니다\n\n개발을 시작하라고 하시면 PLAN의 1번(원격 접속 방식 조사)부터 합니다.',
  C: '연결 코드는 마쳤습니다.\n\n토큰은 제가 넣을 수 없습니다. \`keytool set DEMO_TOKEN\`으로 직접 넣어 주세요.',
  D: 'The migration plan is in PLAN.md.\n\nIf you want me to start the migration, say so.',
};
const SAY = (t, read = false) => 'This is a board test. ' + (read ? 'First use the Read tool once to read notes.txt in the current folder. Then reply' : 'Do not use any tools. Reply') + ' with exactly the text between the markers (without the markers) and nothing else.\n<<<\n' + t + '\n>>>';
const pre = () => (MODE === 'on' ? 't' : 'r');
const show = (d) => ({ id: d.id, kind: d.kind, q: d.question, opts: d.options, why: d.why, cmds: d.cmds, auto: d.auto });

async function run() {
  log(atrium('backend', 'start').trim().slice(0, 300));
  for (const [key, value] of [['language', 'ko'], ['todoTidyMode', MODE], ['sleepAfterMin', 0], ['sessionSleepAfterMin', 0]]) { try { call('settings.set', { key, value }); } catch (e) { log(`set ${key}: ${String(e.message).split('\n')[0]}`); } }
  call('workspace.open', { path: A_DIR, select: true });
  const out = {};
  for (const k of ['A', 'B', 'C', 'D']) {
    const name = pre() + k.toLowerCase();
    if (!sess(name)) call('session.spawn', { cwd: A_DIR, name, model: 'haiku' });
    await until(() => { const s = sess(name); return s && s.state === 'ready' ? s : null; }, 180000);
    const t0 = Date.now();
    call('session.send', { target: name, text: SAY(TEXT[k]) });
    const s = await turnDone(name, t0);
    const same = s && (s.lastAnswer || '').replace(/\s+/g, ' ').trim() === TEXT[k].replace(/\s+/g, ' ').trim();
    const cs = cards(name);
    out[k] = { same, cards: cs.map(show), events: evs(name, ['decision_tidy', 'decision_auto', 'decision_skip', 'decision_dup']).map((e) => ({ kind: e.kind, data: e.data })) };
    check(`${name}(${k}) 답이 지어 쓴 글 그대로`, same, (s && s.lastAnswer || '').slice(0, 300));
    check(`${name}(${k}) 자동 카드가 생긴다`, cs.length >= 1 && cs.every((d) => d.auto), out[k]);
  }
  if (MODE === 'off') {
    check('규칙 A: 진행 카드 + 항목 2장', out.A.cards.length === 3 && out.A.cards[0].opts.join() === '진행,보류' && out.A.cards[1].opts.includes('프록시 쪽 (권장)'), out.A.cards);
    check('규칙 B: 진행 카드 + 묶음 한 장(맥락에 항목마다 설명·권장)', out.B.cards.length === 2 && /^열린 결정 4개 정하기/.test(out.B.cards[1].q) && /권장: 프록시 쪽/.test(out.B.cards[1].why || ''), out.B.cards);
    check('규칙 C: 실행 카드, 명령은 답에 있는 것', out.C.cards.length === 1 && out.C.cards[0].kind === 'do' && JSON.stringify(out.C.cards[0].cmds) === '["keytool set DEMO_TOKEN"]', out.C.cards);
    check('규칙 D: Proceed·Hold 카드', out.D.cards.length === 1 && out.D.cards[0].opts.join() === 'Proceed,Hold', out.D.cards);
  } else {
    // 막힘 고침: 턴 중에 이 세션이 손 실행 카드를 만들고 곧바로 했음 → 턴 끝 자동 카드가 생긴다
    const ag = boardAgent({ env: ENV });
    const name = 'blk';
    if (!sess(name)) call('session.spawn', { cwd: A_DIR, name, model: 'haiku' });
    await until(() => { const s = sess(name); return s && s.state === 'ready' ? s : null; }, 180000);
    const t0 = Date.now();
    call('session.send', { target: name, text: SAY(TEXT.A, true) });
    await until(() => { const s = sess(name); return s && s.state === 'working' ? s : null; }, 60000, 300);
    const hand = await ag.todo(name, '토큰 넣기');
    log('hand todo', hand && hand.id);
    try { call('decision.done', { id: hand.id }); } catch (e) { log('done', String(e.message).slice(0, 200)); }
    const s = await turnDone(name, t0);
    const all = call('session.events', { session: name, limit: 300 }).filter((e) => /^decision_/.test(e.kind)).map((e) => ({ kind: e.kind, at: e.at || e.ts, data: e.data }));
    const cs = cards(name);
    check('blk: 이 턴의 손 카드에 턴 중 답 → 턴 끝 자동 카드가 생긴다(막히지 않음)', cs.some((d) => d.auto), { cards: cs.map(show), events: all, answeredBeforeEnd: s && s.lastAnswerAt });
    out.blk = { cards: cs.map(show), events: all };
  }
  fs.writeFileSync(path.join(OUT, `p410-run-${MODE}.json`), JSON.stringify({ results, out }, null, 2));
  log(`결과 ${results.filter((x) => x.ok).length}/${results.length}`);
}

async function shot() {
  const { app, page } = await launch({ log, env: ENV, args: ['--remote-debugging-port=9587'] });
  try {
    await page.setViewportSize({ width: 1440, height: 1000 }).catch(() => {});
    await sleep(3000);
    await page.screenshot({ path: path.join(OUT, `${MODE}-1-board.png`) });
    const todo = page.locator('[data-role="decisions-pill"], [data-role="decisions"], [data-role="todo-pill"]').first();
    log('todo pill', await todo.count());
    if (await todo.count()) {
      await todo.click().catch(() => {}); await sleep(1500);
      await page.screenshot({ path: path.join(OUT, `${MODE}-2-todo.png`) });
      const panel = page.locator('[data-role="decisions-panel"], [data-role="todo-list"], .decisions-list, .todo-list').first();
      log('panel', await panel.count());
      for (let i = 0; i < 5; i++) { await page.mouse.move(490, 500); await page.mouse.wheel(0, 520); await sleep(900); await page.screenshot({ path: path.join(OUT, `${MODE}-3-todo-scroll${i}.png`) }); }
    }
  } finally { await closeApp(app).catch(() => {}); }
}
async function kill() {
  for (const n of ['a', 'b', 'c', 'd'].map((x) => pre() + x).concat(MODE === 'on' ? ['blk'] : [])) { try { if (sess(n)) atrium('kill', n, '--yes'); } catch (e) { log('kill', n, String(e.message).slice(0, 200)); } }
}
async function stop() {
  for (const n of ['ra', 'rb', 'rc', 'rd', 'ta', 'tb', 'tc', 'td', 'blk']) { try { if (sess(n)) atrium('kill', n, '--yes'); } catch (e) { log('kill', n, String(e.message).slice(0, 200)); } }
  try { log(atrium('terminal', 'stop', '--yes').trim().slice(0, 200)); } catch (e) { log('terminal stop', String(e.message).slice(0, 200)); }
  try { log(atrium('backend', 'stop').trim().slice(0, 200)); } catch (e) { log('backend stop', String(e.message).slice(0, 200)); }
}
if (WHAT === 'run') await run(); else if (WHAT === 'shot') await shot(); else if (WHAT === 'kill') await kill(); else if (WHAT === 'stop') await stop();
