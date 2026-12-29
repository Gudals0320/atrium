// P448 개발용 판 실시험: 셸 노드에서 띄운 에이전트가 상태(OSC 7501)를 지우지 않고 끝나도 노드가 셸로 돌아온다.
//   가짜 에이전트(backend/.dev/p448-exp/fake-agent.cjs: 7501 blocked를 말하고 지우지 않은 채 끝남 = ssh 너머 끊긴 원격 agy)를 셸 노드 sh1에서 띄운다.
// 판: atrium-dev-p448, 48145, backend/.dev. 셸 노드 sh1이 이미 있어야 한다(atrium --dev spawn <폴더> --kind shell --name sh1).
// 실행(워크트리 뿌리): node app/test/e2e/p448-shell.mjs   결과는 experiments/p448/(저장소 밖)
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { labDir } from './lib/lab.mjs';

for (const k of Object.keys(process.env)) if (/^(ATRIUM_|MTASK_|HERDR_|HC_|MT_HERDR|CLAUDECODE$|CLAUDE_CODE_|CLAUDE_EFFORT|CLAUDE_PID$|CLAUDE_AGENT_SDK|ELECTRON_RUN_AS_NODE$)/.test(k)) delete process.env[k];
process.env.MT_E2E_OUT = 'p448';
const { launch, closeApp, shot, logger, sleep, REPO } = await import('./harness.mjs');
const DEV = path.join(REPO, 'backend', '.dev');
const ENV = {
  ATRIUM_TERMINAL_SESSION: 'atrium-dev-p448', ATRIUM_HERDR_SESSION: 'atrium-dev-p448', ATRIUM_PORT: '48145',
  ATRIUM_DATA_DIR: path.join(DEV, 'data'), ATRIUM_APP_USERDATA: path.join(DEV, 'app'),
  ATRIUM_CLAUDE_PROJECTS: labDir('mtask-p448-projects'), ATRIUM_CLAUDE_DESKTOP: 'none', ATRIUM_USAGE_PROBE: 'off',
};
Object.assign(process.env, ENV);
const log = logger('p448-shell');
const atrium = (...a) => execFileSync(process.execPath, [path.join(REPO, 'backend', 'bin', 'atrium.mjs'), '--dev', ...a], { encoding: 'utf8', env: process.env, timeout: 60000 });
const get = () => JSON.parse(atrium('--json', 'get', 'sh1'));
const fake = path.join(DEV, 'p448-exp', 'fake-agent.cjs').replace(/\\/g, '/');
let ok = true;
const { app, page } = await launch({ log, env: ENV, args: ['--remote-debugging-port=9625'] });
try {
  await sleep(3000);
  atrium('input', 'sh1', `node ${fake} antigravity blocked 9000\\r`);
  const t0 = Date.now();
  let g;
  for (;;) { g = get(); if (g.kind === 'agy' && g.state === 'waiting') break; if (Date.now() - t0 > 30000) throw new Error('never waiting'); await sleep(300); }
  log('waiting', g.kind, g.state, ((Date.now() - t0) / 1000).toFixed(1) + 's');
  await sleep(1500);
  await shot(page, 'p448-1-agy-waiting', log);
  for (;;) { g = get(); if (g.kind === 'shell') break; if (Date.now() - t0 > 60000) { ok = false; break; } await sleep(300); }
  log('after exit', g.kind, g.state, 'ask', !!g.ask, ((Date.now() - t0) / 1000).toFixed(1) + 's (agent exits at ~9s)');
  ok = ok && g.kind === 'shell' && !g.ask && g.state !== 'waiting';
  await sleep(1500);
  await shot(page, 'p448-2-back-to-shell', log);
} catch (e) { ok = false; log('error', e.message); }
log(ok ? 'PASS' : 'FAIL');
await closeApp(app);
process.exit(ok ? 0 : 1);
