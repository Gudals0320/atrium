// P440 개발용 판 실시험: 보낸 글 거두기·바꾸기(--replace)·--ttl·묵은 글 머리·오래 묶인 글 알림·atrium inbox를 실제 Claude Code(haiku) 세션 둘로 본다.
//   실제 판 12-03: OmO goal 워커(몇 시간 한 턴)에게 간 head 승인이 판 대기열에 몇 시간 묶였고 보낸 쪽은 까닭도 거둘 길도 몰랐다.
// 판: atrium-dev-p440, 48132, backend/.dev. 세션: 리드 ld(haiku, 말을 걸지 않는다), ld가 띄운 하위 w1(haiku, 긴 셸 명령 하나로 몇 분 한 턴).
//   묵은 글 머리·묶인 글 알림은 env(ATRIUM_STALE_HEADER_MS·ATRIUM_STALL_NOTICE_MS·ATRIUM_STALL_CHECK_MS)로 줄인 판에서 본다(setup이 판을 그 값으로 띄운다).
// 실행(워크트리 뿌리): node app/test/e2e/p440-live.mjs <setup|run|stop> [round]   결과는 experiments/p440/(저장소 밖)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { labDir } from './lib/lab.mjs';

const WHAT = process.argv[2] || 'setup';
const TAG = process.argv[3] || 'round-1';
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..', '..');
const DEV = path.join(REPO, 'backend', '.dev');
const OUT = path.join(REPO, 'experiments', 'p440', TAG);
const CONVOS = labDir('mtask-p440-projects');
const A = labDir('mtask-p440-a');
const BOARD = 'atrium-dev-p440', PORT = '48132';
for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_|MT_HERDR|CLAUDECODE$|CLAUDE_CODE_|CLAUDE_EFFORT|CLAUDE_PID$|CLAUDE_AGENT_SDK|ELECTRON_RUN_AS_NODE$)/.test(k)) delete process.env[k];
const ENV = {
  ATRIUM_TERMINAL_SESSION: BOARD, ATRIUM_HERDR_SESSION: BOARD, ATRIUM_PORT: PORT,
  ATRIUM_DATA_DIR: path.join(DEV, 'data'), ATRIUM_APP_USERDATA: path.join(DEV, 'app'),
  ATRIUM_CLAUDE_PROJECTS: CONVOS, ATRIUM_CLAUDE_DESKTOP: 'none', ATRIUM_TEST_PREFIX: 'p440-none-', ATRIUM_USAGE_PROBE: 'off',
  ATRIUM_STALE_HEADER_MS: '45000', ATRIUM_STALL_NOTICE_MS: '60000', ATRIUM_STALL_CHECK_MS: '5000',
};
Object.assign(process.env, ENV);
fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(CONVOS, { recursive: true });
const { assertTestBoard } = await import('./p9-guard.mjs');
assertTestBoard(ENV, { root: DEV });
const { boardAgent } = await import('./lib/board-agent.mjs');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const LOG = path.join(OUT, WHAT + '.log');
const log = (...a) => { const l = new Date().toISOString().slice(11, 23) + ' ' + a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '); console.log(l); fs.appendFileSync(LOG, l + '\n'); };
const atrium = (...a) => execFileSync(process.execPath, [path.join(REPO, 'backend', 'bin', 'atrium.mjs'), '--dev', ...a], { encoding: 'utf8', env: process.env, timeout: 180000 });
const call = (m, p = {}) => JSON.parse(atrium('--json', 'call', m, JSON.stringify(p)));
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: !!ok, detail }); log((ok ? 'PASS ' : 'FAIL ') + name + (detail !== '' ? ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 1500) : '')); };
const list = () => call('session.list');
const byName = (n) => list().find((x) => x.name === n);
async function until(fn, ms, gap = 1500) { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) return null; await sleep(gap); } }
const ag = () => boardAgent({ env: ENV });
const delivs = (name) => call('delivery.list', { session: name, limit: 60 });
const deliv = (name, id) => delivs(name).find((x) => x.deliveryId === id) || null;
const idOf = (r) => { const m = /\b(d[0-9a-f]{10})\b/.exec(r.stdout || ''); return m ? m[1] : null; };

async function setup() {
  log(atrium('backend', 'start').trim().slice(0, 300));
  await sleep(1500);
  fs.mkdirSync(A, { recursive: true }); fs.writeFileSync(path.join(A, 'README.md'), '# mtask-p440-a\n');
  call('workspace.open', { path: A, select: true });
  call('settings.set', { key: 'language', value: 'ko' });
  const ld = await ag().lead('ld', { cwd: A });
  check('리드 haiku ready', ld && ld.state === 'ready');
}

const LONG = 'Run this exact shell command once, as a single tool call, and wait for it to finish: node -e "setTimeout(()=>{},' + Number(process.env.P440_SEC || 240) * 1000 + ')" . Then reply with one line DONE and end your turn. If a later message asks you to note a word, reply with one line NOTED <word>.';
async function run() {
  const a = ag();
  if (!byName('w1')) { const r = await a.child('ld', 'w1', '--model', 'haiku', '--prompt', LONG); log('child', r.code, (r.stdout || r.stderr).slice(0, 300)); }
  const w = await until(() => { const s = byName('w1'); return s && (s.state === 'working' || s.state === 'waiting') ? s : null; }, 180000, 1000);
  check('w1 긴 턴(working·waiting)', !!w, w ? w.state : byName('w1'));
  if (!w) return;
  // 1. 보통 보내기 둘 → 둘째 응답이 앞 글을 알린다
  const p1 = await a.prompt('ld', 'w1', 'Note this word: ALPHA-OLD'); log('p1', p1.code, p1.stdout.trim()); const id1 = idOf(p1);
  const p2 = await a.prompt('ld', 'w1', 'Note this word: BRAVO'); log('p2', p2.code, p2.stdout.trim()); const id2 = idOf(p2);
  check('앞서 보낸 대기 글을 알린다', /앞서 보낸 글 1개가 아직 판 대기열에 있다/.test(p2.stdout) && p2.stdout.includes(id1), p2.stdout);
  // 2. --replace: 글만 바뀌고 대기 그대로
  const p3 = await a.run('ld', 'prompt', 'w1', 'Note this word: ALPHA-NEW', '--replace', id1); log('replace', p3.code, p3.stdout.trim());
  const d1 = deliv('w1', id1);
  check('--replace로 글이 바뀜(대기 그대로)', p3.code === 0 && d1 && d1.status === 'queued' && /ALPHA-NEW/.test(d1.text || '') && !/ALPHA-OLD/.test(d1.text || ''), d1);
  // 3. cancel
  const c2 = await a.run('ld', 'cancel', id2); log('cancel', c2.code, c2.stdout.trim());
  check('atrium cancel → cancelled(user)', c2.code === 0 && (deliv('w1', id2) || {}).status === 'cancelled', deliv('w1', id2));
  // 4. 남의 글·판 글은 거절
  const bad = await a.run('ld', 'cancel', 'd0000000000'); check('없는 ID는 거절(종료 1)', bad.code === 1, (bad.stderr || bad.stdout).trim());
  // 5. --ttl 1m
  const p4 = await a.run('ld', 'prompt', 'w1', 'Note this word: TTLWORD', '--ttl', '1m'); const id4 = idOf(p4); log('ttl', p4.code, p4.stdout.trim());
  // 6. w1이 me·inbox --peek·inbox
  const me = await a.run('w1', 'me'); log('w1 me', me.stdout.slice(-400));
  check('atrium me가 대기 글 수를 보인다', /판 대기열에서 너를 기다리는 글: \d+개/.test(me.stdout), me.stdout.slice(-300));
  // 7. 묶인 글 알림(60초) · ttl(1분) 기다림
  const stall = await until(() => delivs('ld').find((x) => /오래 묶여 있다/.test(x.text || '')), 120000, 3000);
  check('보낸 세션에 오래 묶인 글 알림', !!stall, stall ? stall.text : null);
  if (stall) fs.writeFileSync(path.join(OUT, 'stall-notice.txt'), stall.text);
  const ttlEnd = await until(() => { const d = deliv('w1', id4); return d && d.status === 'cancelled' ? d : null; }, 90000, 3000);
  check('--ttl이 지나 cancelled(ttl)', ttlEnd && ttlEnd.reason === 'ttl', ttlEnd);
  const lost = await until(() => delivs('ld').find((x) => /cancelled: ttl/.test(x.text || '')), 30000, 2000);
  check('보낸 세션에 ttl 알림', !!lost, lost ? lost.text : null);
  // 8. inbox: ALPHA-NEW를 꺼낸다
  const ib = await a.run('w1', 'inbox'); log('w1 inbox', ib.code, ib.stdout.trim());
  fs.writeFileSync(path.join(OUT, 'inbox.txt'), ib.stdout);
  check('atrium inbox가 전문을 꺼낸다', ib.code === 0 && /ALPHA-NEW/.test(ib.stdout), ib.stdout);
  check('꺼낸 글은 confirmed(inbox)', (deliv('w1', id1) || {}).reason === 'inbox', deliv('w1', id1));
  // 9. 묵은 글 머리: 지금 보낸 글은 턴이 끝난 뒤 들어간다(45초 넘게 기다리면 머리)
  const p5 = await a.prompt('ld', 'w1', 'Note this word: CHARLIE'); const id5 = idOf(p5); log('p5', p5.code, p5.stdout.trim());
  const in5 = await until(() => { const d = deliv('w1', id5); return d && ['confirmed', 'unconfirmed', 'failed'].includes(d.status) ? d : null; }, Number(process.env.P440_SEC || 240) * 1000 + 120000, 4000);
  check('턴이 끝난 뒤 늦게 들어간 글에 머리', in5 && /^\[Atrium\] 늦게 들어간 글: @ld의 /.test(in5.text || '') && /CHARLIE$/.test(in5.text || ''), in5);
  if (in5) fs.writeFileSync(path.join(OUT, 'stale-delivery.txt'), in5.text || '');
  await sleep(8000);
  check('꺼낸 글(ALPHA-NEW)은 다시 넣지 않았다', !delivs('w1').some((x) => x.deliveryId !== id1 && /ALPHA-NEW/.test(x.text || '')) && (deliv('w1', id1) || {}).reason === 'inbox');
  try { fs.writeFileSync(path.join(OUT, 'screen-w1.txt'), call('terminal.snapshot', { session: 'w1' }).text || ''); } catch {}
  fs.writeFileSync(path.join(OUT, 'deliveries.json'), JSON.stringify({ w1: delivs('w1'), ld: delivs('ld') }, null, 1));
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 1));
  log('결과', results.filter((r) => r.ok).length + '/' + results.length);
}

async function stop() {
  for (const n of ['w1', 'ld']) { try { log(atrium('kill', n, '--yes').trim().slice(0, 200)); } catch (e) { log('kill ' + n + ' ' + e.message.slice(0, 160)); } }
  await sleep(3000);
  try { log(atrium('terminal', 'stop', '--yes').trim().slice(0, 200)); } catch (e) { log('terminal stop ' + e.message.slice(0, 160)); }
  try { log(atrium('backend', 'stop').trim().slice(0, 200)); } catch (e) { log('backend stop ' + e.message.slice(0, 160)); }
  const hc = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'herdr-core', BOARD);
  for (const d of [hc, A, CONVOS]) { try { fs.rmSync(d, { recursive: true, force: true }); log('지움 ' + d); } catch (e) { log('못 지움 ' + d + ' ' + e.message); } }
}

if (WHAT === 'setup') await setup();
else if (WHAT === 'run') await run();
else if (WHAT === 'stop') await stop();
else { console.error('setup|run|stop'); process.exit(2); }
