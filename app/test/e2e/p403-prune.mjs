// P403 끝까지 시험(창 없음): 시험 설치 꼴 폴더에서 진짜 바꾸기 프로세스(update-swap.mjs)로 업데이트를 두 번 하고 옛 버전 폴더가 다 지워지는지 본다.
// 설치 판처럼 백엔드를 버전 폴더의 app을 작업 폴더로 띄우고(창이 real.mjs로 뜬 꼴) 그 백엔드가 터미널 서버(hc)를 띄운다. hc는 업데이트 뒤에도 돈다.
// 그다음 반쯤 남은 옛 버전 폴더를 만들어 두고 판을 다시 띄워 뜰 때 지우는지 본다.
// 판: 터미널 세션 atrium-dev-p403, 포트 48106, backend/.dev/data·app. 시험 설치 폴더 MT_E2E_DIR(기본 atrium-lab\mtask-p403-inst\versions).
// 사용: MT_E2E_OUT=p403 node test/e2e/p403-prune.mjs. MT_P403_BEFORE=1이면 복사본의 hc/core.mjs를 origin/dev 것(고치기 전)으로 바꿔 돌린다
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { REPO, OUT, logger, sleep, until } from './harness.mjs';
import { assertTestBoard } from './p9-guard.mjs';
import { writeLauncher, writeCurrent, readCurrent, readResult, pruneVersions, JOB_FILE, RESULT_FILE } from '../../../backend/src/update.mjs';
import { labDir } from './lib/lab.mjs';

if (process.env.MT_E2E_OUT !== 'p403') throw new Error('MT_E2E_OUT=p403를 명령줄에서 준다');
const BEFORE = process.env.MT_P403_BEFORE === '1';
const DEV = path.join(REPO, 'backend', '.dev');
const WS = process.env.MT_P403_WS || labDir('mtask-p403-ws');
const INST = process.env.MT_E2E_DIR || labDir('mtask-p403-inst\\versions');
const ENV = {
  ATRIUM_TERMINAL_SESSION: 'atrium-dev-p403', ATRIUM_HERDR_SESSION: 'atrium-dev-p403', ATRIUM_PORT: '48106',
  ATRIUM_DATA_DIR: path.join(DEV, 'data'), ATRIUM_APP_USERDATA: path.join(DEV, 'app'),
  ATRIUM_CLAUDE_PROJECTS: path.join(WS, 'projects'), ATRIUM_CLAUDE_DESKTOP: 'none', ATRIUM_INSTALL_DIR: INST,
  ATRIUM_UPDATE_API: 'http://127.0.0.1:9/repos/x/y/releases/latest', ATRIUM_UPDATE_FIRST_CHECK_MS: '3600000', ATRIUM_UPDATE_PRUNE_START_MS: '3000',
};
assertTestBoard(ENV, { root: DEV });
if (/[\\/]AppData[\\/]Local[\\/]atrium/i.test(INST)) throw new Error('실제 설치 폴더는 쓰지 않는다');
fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(ENV.ATRIUM_CLAUDE_PROJECTS, { recursive: true });
const log = logger(`p403-prune${BEFORE ? '-before' : ''}`);
const env = { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(ATRIUM_|MTASK_|HC_|HERDR_|XDG_|CLAUDECODE|CLAUDE_CODE_|CLAUDE_EFFORT|CLAUDE_PID|CLAUDE_AGENT_SDK|ELECTRON_RUN_AS_NODE)/.test(k))), ...ENV };

// 소스를 버전 폴더로 복사한다. backend는 node_modules까지(작다), app은 node_modules 없이(창을 띄우지 않는다). 연결(junction)은 쓰지 않는다(지우기가 저장소로 넘어가지 않게)
const SKIP = new Set(['node_modules', '.dev', 'test', 'experiments', 'design', 'dist']);
function makeVersion(tag) {
  const root = path.join(INST, tag);
  fs.rmSync(root, { recursive: true, force: true });
  for (const part of ['app', 'backend']) {
    const from = path.join(REPO, part), to = path.join(root, part);
    fs.cpSync(from, to, { recursive: true, filter: (s) => !(SKIP.has(path.basename(s)) && path.dirname(s) === from) || (part === 'backend' && path.basename(s) === 'node_modules') });
  }
  fs.mkdirSync(path.join(root, 'app', 'dist'), { recursive: true }); fs.writeFileSync(path.join(root, 'app', 'dist', 'index.html'), '<!doctype html>'); // 온전한 버전 꼴
  for (const part of ['app', 'backend']) { const pj = path.join(root, part, 'package.json'); const j = JSON.parse(fs.readFileSync(pj, 'utf8')); j.version = tag.slice(1); fs.writeFileSync(pj, JSON.stringify(j, null, 2)); }
  if (BEFORE) fs.writeFileSync(path.join(root, 'backend', 'src', 'hc', 'core.mjs'), execFileSync('git', ['show', 'origin/dev:backend/src/hc/core.mjs'], { cwd: REPO, encoding: 'utf8' }));
  return root;
}
const cliAt = (root, cwd, ...a) => spawnSync(process.execPath, [path.join(root, 'backend', 'bin', 'atrium.mjs'), '--dev', ...a], { env, cwd, encoding: 'utf8', timeout: 300000 });
const status = (root) => { const r = cliAt(root, INST, 'backend', 'status', '--json'); try { return JSON.parse(r.stdout); } catch { return null; } };
const tags = () => fs.readdirSync(INST).filter((n) => /^v\d/.test(n)).sort();
const exists = (...p) => fs.existsSync(path.join(INST, ...p));

// 진짜 바꾸기: 작업 파일을 쓰고 update-swap.mjs를 떼어 띄운 뒤 옛 백엔드를 끈다(업데이터가 하는 순서). 결과(last-update.json)를 기다린다
async function swap(fromTag, toTag) {
  const fromRoot = path.join(INST, fromTag), toRoot = path.join(INST, toTag);
  const st = status(fromRoot);
  const old = st && st.pid;
  try { fs.rmSync(path.join(INST, RESULT_FILE), { force: true }); } catch {}
  const job = {
    kind: 'update', installDir: INST, fromRoot, toRoot, toInstalled: true,
    from: { tag: fromTag, version: fromTag.slice(1) }, to: { tag: toTag, version: toTag.slice(1) },
    currentBefore: readCurrent(INST), currentAfter: { current: toTag, switchedAt: Date.now() },
    waitPids: old ? [old] : [], oldBackendPid: old || null, relaunch: false, relaunchArgs: [],
    healthMs: 240000, nodePath: process.execPath, profileArgv: ['--dev'], logFile: path.join(OUT, `p403-swap${BEFORE ? '-before' : ''}.log`),
  };
  const file = path.join(INST, JOB_FILE);
  fs.writeFileSync(file, JSON.stringify(job, null, 2));
  const p = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(fromRoot, 'backend', 'src', 'update-swap.mjs'), file], { cwd: INST, env, detached: true, stdio: 'ignore', windowsHide: true });
  p.unref();
  log('swap', fromTag, '→', toTag, 'old backend', old, 'swap pid', p.pid);
  cliAt(fromRoot, INST, 'backend', 'stop');
  const ok = await waitOk(() => !fs.existsSync(file) && readResult(INST), 300000, 500);
  const r = readResult(INST);
  log('swap result', r);
  return ok ? r : null;
}

const waitOk = (f, ms, every) => until(f, ms, every).then(() => true, () => false);
const results = [];
const step = (name, ok, detail) => { results.push({ name, ok: !!ok, detail }); log(`${ok ? '통과' : '실패'} ${name}`, detail ?? ''); };
let lastRoot = null;
try {
  // 이 판(atrium-dev-p403)의 터미널 서버가 남아 있으면 끈다(시험이 처음 띄운 버전에서 hc가 뜨게)
  if (fs.existsSync(INST)) for (const t of tags()) { const r = cliAt(path.join(INST, t), INST, 'terminal', 'stop', '--yes'); log('terminal stop', r.status, (r.stdout || '').trim().slice(0, 200)); break; }
  fs.rmSync(INST, { recursive: true, force: true });
  fs.mkdirSync(INST, { recursive: true });
  const a = makeVersion('v9.9.1');
  writeLauncher(INST, a); writeCurrent(INST, { current: 'v9.9.1', switchedAt: Date.now() });
  // 설치 판의 백엔드: 창이 <태그>\app을 작업 폴더로 띄운다(real.mjs). 여기서는 CLI를 그 폴더에서 부른다
  const s1 = cliAt(a, path.join(a, 'app'), 'backend', 'start');
  log('backend start A', s1.status, (s1.stdout || '').trim().slice(-300), (s1.stderr || '').trim().slice(-300));
  const st = status(a);
  step('A의 백엔드가 터미널 서버에 붙었다', st && st.terminal && st.terminal.connected, st && st.terminal && { connected: st.terminal.connected, pid: st.terminal.pid });
  lastRoot = a;
  makeVersion('v9.9.2');
  const r1 = await swap('v9.9.1', 'v9.9.2');
  lastRoot = path.join(INST, 'v9.9.2');
  step('업데이트 1(A→B) 성공', r1 && r1.ok, r1 && { ok: r1.ok, pruned: r1.pruned, error: r1.error });
  step('업데이트 1 뒤 옛 버전 A 폴더가 다 지워졌다', !exists('v9.9.1'), { tags: tags(), aApp: exists('v9.9.1', 'app'), aBackend: exists('v9.9.1', 'backend') });
  makeVersion('v9.9.3');
  const r2 = await swap('v9.9.2', 'v9.9.3');
  lastRoot = path.join(INST, 'v9.9.3');
  step('업데이트 2(B→C) 성공', r2 && r2.ok, r2 && { ok: r2.ok, pruned: r2.pruned, error: r2.error });
  step('업데이트 2 뒤 옛 버전 폴더가 다 지워졌다(C만 남음)', JSON.stringify(tags()) === JSON.stringify(['v9.9.3']), tags());
  // 반쯤 남은 옛 버전 폴더: 작업 폴더로 쥔 프로세스 때문에 지우다 만다. 그 프로세스가 끝난 뒤 판을 다시 띄우면 뜰 때 지운다
  cliAt(lastRoot, INST, 'backend', 'stop'); // 판을 끈 채 반쯤 남은 폴더를 만든다(뜬 판이 먼저 지우지 않게)
  const z = makeVersion('v9.9.0');
  const holder = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { cwd: path.join(z, 'app'), stdio: 'ignore', windowsHide: true });
  await sleep(500);
  const pz = pruneVersions(INST);
  step('작업 폴더를 쥔 프로세스가 있으면 반만 지워진다(재현)', pz.failed.some((f) => f.name === 'v9.9.0' && f.partial) && !exists('v9.9.0', 'app', 'assets') && exists('v9.9.0', 'backend'), pz);
  holder.kill(); await sleep(800);
  step('판이 꺼진 동안 반쯤 남은 폴더가 그대로 있다', exists('v9.9.0', 'backend') && !exists('v9.9.0', 'app', 'assets'), tags());
  const s3 = cliAt(lastRoot, INST, 'backend', 'start');
  log('backend restart C', s3.status, (s3.stdout || '').trim().slice(-200));
  const gone = await waitOk(() => !exists('v9.9.0'), 30000, 500);
  const ulog = (() => { try { return fs.readFileSync(path.join(DEV, 'data', 'logs', 'update.log'), 'utf8').split(/\r?\n/).filter((l) => /prune on start/.test(l)).slice(-2); } catch { return []; } })();
  step('판이 다시 뜰 때 반쯤 남은 옛 버전 폴더를 지웠다', gone, { tags: tags(), log: ulog });
  step('지금 버전 C와 current.json은 남는다', exists('v9.9.3', 'backend', 'package.json') && readCurrent(INST)?.current === 'v9.9.3', readCurrent(INST));
} catch (e) { step('시험 중 오류', false, String(e.stack || e).slice(0, 800)); }
finally {
  try {
    const root = lastRoot && fs.existsSync(path.join(lastRoot, 'backend')) ? lastRoot : path.join(REPO);
    log('terminal stop', cliAt(root, INST, 'terminal', 'stop', '--yes').stdout?.trim().slice(0, 200));
    log('backend stop', cliAt(root, INST, 'backend', 'stop').stdout?.trim().slice(0, 200));
  } catch (e) { log('cleanup error', e.message); }
}
fs.writeFileSync(path.join(OUT, `p403-prune${BEFORE ? '-before' : ''}.json`), JSON.stringify(results, null, 2));
const bad = results.filter((r) => !r.ok);
log(`결과 ${results.length - bad.length}/${results.length}`);
process.exit(bad.length ? 1 : 0);
