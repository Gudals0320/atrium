// 창 시험: 사람 글이 질문 카드의 답일 때만 카드가 닫힌다(backend/src/card-answer.mjs). 진짜 haiku 리드 하나와 진짜 할 일 정리 봇(haiku)을 쓴다.
// 되물은 글(명령줄) → 두 카드가 턴 뒤에도 남음, "내 대화" 글 → 답한 카드만, 터미널에 친 글 → 확인 카드, 명령줄 글 → 손 카드도(직접 답함 줄의 꼬리표), 다시 열기.
// 판: 따로 띄운 개발용 판(atrium-dev-cards, 48161, backend/.dev/cards)만. 창의 원격 디버깅 포트 48261. 실행 전에 app을 빌드한다.
// 실행: node app/test/e2e/card-answer.mjs (판을 띄우고 끝에 스스로 치운다). 결과는 experiments/card-answer/window/(저장소 밖)
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { labDir } from './lib/lab.mjs';

const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev', 'cards');
const OUT = path.join(REPO, 'experiments', 'card-answer', 'window');
const BOARD = 'atrium-dev-cards', PORT = '48161', DEBUG = '48261';
const F = labDir('mtask-cards-a');
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_|MT_HERDR|CLAUDECODE|CLAUDE_CODE_|CLAUDE_EFFORT|CLAUDE_PID|CLAUDE_AGENT_SDK|ELECTRON_RUN_AS_NODE)/.test(k)) delete process.env[k];
process.env.MT_E2E_OUT = path.relative(path.join(REPO, 'experiments'), OUT);
const ENV = {
  ATRIUM_TERMINAL_SESSION: BOARD, ATRIUM_HERDR_SESSION: BOARD, ATRIUM_PORT: PORT,
  ATRIUM_DATA_DIR: path.join(DEV, 'data'), ATRIUM_APP_USERDATA: path.join(DEV, 'app'),
  ATRIUM_CLAUDE_PROJECTS: path.join(DEV, 'convos'), ATRIUM_CLAUDE_DESKTOP: 'none', ATRIUM_TEST_PREFIX: 'cards-none-',
};
Object.assign(process.env, ENV);
for (const d of [OUT, F, ENV.ATRIUM_CLAUDE_PROJECTS]) fs.mkdirSync(d, { recursive: true });
const { logger, sleep, launch, closeApp } = await import('./harness.mjs');
const { assertTestBoard } = await import('./p9-guard.mjs');
assertTestBoard(ENV, { root: path.join(REPO, 'backend', '.dev') });
const { boardAgent } = await import('./lib/board-agent.mjs');
const ag = boardAgent({ env: ENV });
const log = logger('card-answer');
const atrium = (...a) => execFileSync(process.execPath, [path.join(REPO, 'backend', 'bin', 'atrium.mjs'), '--dev', ...a], { encoding: 'utf8', env: process.env, timeout: 120000 });
const call = (m, p = {}) => JSON.parse(atrium('--json', 'call', m, JSON.stringify(p)));
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail === '' ? '' : ' — ' + JSON.stringify(detail).slice(0, 900)}`); };
const lead = () => call('session.list').find((s) => s.name === 'lead');
const open = () => call('decision.list').cards.map((c) => c.id);
const events = () => { const db = new DatabaseSync(path.join(ENV.ATRIUM_DATA_DIR, 'board.db'), { readOnly: true }); try { return db.prepare("SELECT kind, data FROM events WHERE kind LIKE 'decision%' ORDER BY id").all().map((e) => ({ kind: e.kind, ...JSON.parse(e.data || '{}') })); } finally { db.close(); } };
const judges = (stage) => events().filter((e) => e.kind === 'decision_judge' && e.stage === stage).length;
async function wait(name, fn, ms = 90000) { const t0 = Date.now(); while (!(await fn())) { if (Date.now() - t0 > ms) { check(name + ' (시간 초과)', false); return false; } await sleep(700); } return true; }

let app = null;
try {
  log(atrium('backend', 'start').trim().slice(0, 200)); await sleep(1500);
  fs.writeFileSync(path.join(F, 'README.md'), '# mtask-cards-a\n');
  call('workspace.open', { path: F, select: true }); call('settings.set', { key: 'language', value: 'ko' });
  await ag.lead('lead', { cwd: F });
  const a = await ag.ask('lead', '설정 화면을 두 칸으로 나눌까요?', { options: ['두 칸으로 나눈다', '지금 그대로 둔다'], why: '왼쪽은 목록, 오른쪽은 내용' });
  const c = await ag.todo('lead', '휴대폰에서 목록이 보이는지 확인', { check: true });
  const l = await launch({ log, env: { ...ENV }, args: [`--remote-debugging-port=${DEBUG}`, '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'] });
  app = l.app; const page = l.page;
  await page.waitForFunction(() => window.__mt && window.__mt.getState().boardLoaded, null, { timeout: 60000 }); await sleep(11000); // 갓 만든 카드(10초)가 아니게
  const pill = () => page.$eval('[data-role=decisions]', (e) => Number(e.dataset.count)).catch(() => 0);
  const [A, C] = [a.id, c.id];
  check('열린 카드 둘', open().length === 2 && (await pill()) === 2, { open: open(), pill: await pill() });
  // 1) 되물음(앞서 돌린 시험의 이벤트가 판 DB에 남아 있을 수 있어 지금 수부터 센다)
  const n0 = { text: judges('text'), after: judges('after') };
  call('session.send', { target: ['lead'], text: '근데 두 칸이 무슨 뜻이야? 파일은 건드리지 말고 한 줄로만 설명해줘.' });
  await wait('되물음: 글을 봄', () => judges('text') > n0.text); await wait('되물음: 턴 끝에 한 번 더 봄', () => judges('after') > n0.after); await sleep(1500);
  check('되물은 글 → 두 카드가 그대로', open().includes(A) && open().includes(C) && (await pill()) >= 2, { open: open(), kept: events().filter((e) => e.kind === 'decision_kept') });
  await page.screenshot({ path: path.join(OUT, '1-asked-back.png') });
  // 2) "내 대화" 입력칸 글: 답한 카드만
  await wait('쉼', () => lead().state === 'ready');
  call('session.send', { target: ['lead'], from: 'pane', text: '그럼 두 칸으로 나누자. 지금은 만들지 말고 알겠다고만 답해.' });
  await wait('답한 카드가 닫힘', () => !open().includes(A)); await sleep(800);
  check('내 대화 글 → 답한 카드만 닫힘', !open().includes(A) && open().includes(C), events().filter((e) => e.kind === 'decision_end').at(-1));
  // 3) 터미널에 직접 친 글(진짜 UserPromptSubmit)
  await wait('쉼', () => lead().state === 'ready'); await sleep(1500);
  await page.evaluate((id) => window.__mt.getState().navigateTo(id, { focusTerminal: true }), lead().sessionId); await sleep(2000);
  await page.keyboard.type('휴대폰으로 봤는데 목록 잘 보여. 알겠다고만 답해.', { delay: 20 }); await sleep(800); await page.screenshot({ path: path.join(OUT, '3-typed.png') }); await page.keyboard.press('Enter');
  await wait('확인 카드가 닫힘', () => !open().includes(C));
  // 4) 명령줄 글로도 손 카드가 닫힌다
  await wait('쉼', () => lead().state === 'ready');
  const b = await ag.ask('lead', '로그 파일을 지울까요?', { options: ['지운다', '둔다'] }); await sleep(11000);
  call('session.send', { target: ['lead'], text: '로그는 지우지 말고 둬. 알겠다고만 답해.' });
  await wait('명령줄 답으로 닫힘', () => !open().includes(b.id)); await sleep(1500);
  const via = Object.fromEntries(call('decision.list').recent.map((d) => [d.id, d.via]));
  check('직접 답함 줄: 자리마다', via[A] === 'pane' && via[C] === 'terminal' && via[b.id] === 'bar', via);
  // 5) 목록의 꼬리표와 다시 열기
  const extra = await ag.todo('lead', '목록을 열어 두려는 카드', {}); await sleep(1200); // 할 일이 0이면 목록이 숨는다
  await page.click('[data-role=decisions]'); await sleep(600); await page.click('[data-action=term-toggle]'); await sleep(400);
  const tags = await page.$$eval('[data-role=term-card]', (xs) => Object.fromEntries(xs.map((x) => [x.dataset.id, x.querySelector('[data-role=term-tag]').textContent])));
  check('꼬리표', tags[A] === '내 대화에서 답함' && tags[C] === '터미널에서 답함' && tags[b.id] === '메시지로 답함', tags);
  await page.screenshot({ path: path.join(OUT, '2-answered.png') });
  await page.click(`[data-role=term-card][data-id="${b.id}"] [data-action=term-reopen]`); await sleep(1200);
  check('다시 열기', open().includes(b.id) && open().includes(extra.id), open());
  const text = JSON.stringify(events()); check('이벤트에 사람 글이 없다', !/두 칸이 무슨|나누자|잘 보여|지우지 말고/.test(text));
  log('판정', events().filter((e) => e.judged || e.kind === 'decision_judge'));
} catch (e) { check('시험이 끝까지 돌았다', false, e.stack || e.message); }
finally {
  try { for (const s of call('session.list')) atrium('kill', s.sessionId, '--yes', '--delete'); } catch (e) { log('kill ' + e.message.slice(0, 160)); }
  if (app) await closeApp(app).catch(() => {});
  try { log(atrium('terminal', 'stop', '--yes').slice(0, 160)); } catch (e) { log('terminal stop ' + e.message.slice(0, 160)); }
  try { log(atrium('backend', 'stop').slice(0, 160)); } catch (e) { log('backend stop ' + e.message.slice(0, 160)); }
  fs.writeFileSync(path.join(OUT, 'result.json'), JSON.stringify(results, null, 2));
  const bad = results.filter((r) => !r.ok);
  log(`결과 ${results.length - bad.length}/${results.length} 통과${bad.length ? ' 실패: ' + bad.map((x) => x.name).join(', ') : ''}`);
  process.exit(bad.length ? 1 : 0);
}
