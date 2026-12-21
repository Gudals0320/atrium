#!/usr/bin/env node
// 시험 실행기(P205): `node --test`를 실행마다 만든 임시 뿌리 하나 아래에서 돌리고, 끝나면 그 뿌리를 지운다.
// 시험들은 os.tmpdir() 아래에 mtask-*·p1xx-* 폴더를 만들고 거의 지우지 않아, 전체 시험 한 번에 약 1만 개가 %TEMP%에 쌓였다.
// TEMP·TMP·TMPDIR을 이 뿌리로 바꿔 넘기면 시험 파일(과 그 자식 프로세스)의 os.tmpdir()이 모두 이 안을 가리킨다.
// 지우는 것은 이 실행이 방금 만든 뿌리 하나뿐이다(다른 경로는 건드리지 않는다).
// heavy: 워커 여럿이 전체 시험을 겹쳐 돌려 PC가 멈추듯 느려졌다(2026-12-21). 그래서
//   · 병렬: node --test 기본(코어 수) 대신 코어 절반(최소 1). ATRIUM_TEST_CONCURRENCY로 바꾸고, 인자에 --test-concurrency가 있으면 그것을 따른다
//   · 우선순위: Windows에서 이 실행기를 낮은 우선순위(BelowNormal)로 내린다. Windows는 BelowNormal 프로세스의 자식에게 그 우선순위를 물려준다.
//     ATRIUM_TEST_PRIORITY=normal이면 내리지 않는다
//   · 임시 뿌리 자리: ATRIUM_TEST_TMP(판 설정 testTmpDir이 판 세션에 넣는다)가 있으면 그 아래. %TEMP%는 Defender 실시간 검사 예외 밖이라
//     시험이 만든 수천 개 파일을 검사하느라 MsMpEng가 코어 4~5개를 먹었다. 그 폴더가 git 작업 트리 안이면(시험이 "git 아닌 폴더"를 전제한다)
//     한 줄 알리고 os.tmpdir()로 돌아간다
// 쓰기: node ../scripts/test-tmp.mjs [node --test 인자...]   (인자가 없으면 test/*.test.mjs)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const RUN_PREFIX = 'mtask-run-';

// 실행 하나의 임시 뿌리를 만든다. base는 원래 임시 폴더.
export function makeRunRoot(base = os.tmpdir()) {
  return fs.mkdtempSync(path.join(base, RUN_PREFIX));
}

// 뿌리를 지운다. 이 실행기가 만든 것(이름이 mtask-run-으로 시작하고 base 바로 아래)만 지운다.
// 남은 자식 프로세스가 파일을 잡고 있으면 몇 번 다시 해 보고, 그래도 남으면 false.
export function removeRunRoot(root, base = os.tmpdir()) {
  const abs = path.resolve(root);
  if (path.dirname(abs).toLowerCase() !== path.resolve(base).toLowerCase()) throw new Error(`시험 임시 뿌리가 아니다: ${abs}`);
  if (!path.basename(abs).startsWith(RUN_PREFIX)) throw new Error(`시험 임시 뿌리가 아니다: ${abs}`);
  try { fs.rmSync(abs, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch {}
  return !fs.existsSync(abs);
}

// 자식에게 줄 환경: 임시 폴더 변수 셋을 뿌리로
export function tmpEnv(root, env = process.env) {
  return { ...env, TEMP: root, TMP: root, TMPDIR: root };
}

// dir이나 그 위 폴더에 .git(폴더나 파일)이 있으면 그 자리, 없으면 null
export function gitAbove(dir, exists = fs.existsSync) {
  let d = path.resolve(dir);
  for (;;) {
    if (exists(path.join(d, '.git'))) return d;
    const up = path.dirname(d);
    if (up === d) return null;
    d = up;
  }
}

// 임시 뿌리를 둘 자리(순수에 가깝게: exists·mkdir를 바꿀 수 있다) → { base, note }
//   ATRIUM_TEST_TMP가 없으면 os.tmpdir(). 있으면 그 폴더(없으면 만든다). git 작업 트리 안이거나 만들지 못하면 note와 함께 os.tmpdir()
export function pickBase(env = process.env, { tmp = os.tmpdir(), exists = fs.existsSync, mkdir = (d) => fs.mkdirSync(d, { recursive: true }) } = {}) {
  const want = String(env.ATRIUM_TEST_TMP || '').trim();
  if (!want) return { base: tmp, note: null };
  const dir = path.resolve(want);
  const repo = gitAbove(dir, exists);
  if (repo) return { base: tmp, note: `[test-tmp] ATRIUM_TEST_TMP(${dir})가 git 작업 트리(${repo}) 안이라 쓰지 않는다(시험은 임시 폴더가 저장소 밖이라고 본다): ${tmp}` };
  try { mkdir(dir); } catch (e) { return { base: tmp, note: `[test-tmp] ATRIUM_TEST_TMP(${dir})를 만들지 못해 쓰지 않는다(${e.code || e.message}): ${tmp}` }; }
  return { base: dir, note: null };
}

// 병렬 수: ATRIUM_TEST_CONCURRENCY(1 이상 정수)가 있으면 그것, 아니면 코어 절반(최소 1)
export function concurrencyOf(env = process.env, cpus = (os.availableParallelism ? os.availableParallelism() : os.cpus().length)) {
  const n = Number(String(env.ATRIUM_TEST_CONCURRENCY || '').trim());
  if (Number.isInteger(n) && n >= 1) return n;
  return Math.max(1, Math.floor(cpus / 2));
}

// node에 넘길 인자: --test, 병렬 수(인자에 --test-concurrency가 없을 때만), 시험 파일들
export function testArgs(args = [], env = process.env, cpus) {
  const files = args.length ? args : ['test/*.test.mjs'];
  const has = files.some((a) => a === '--test-concurrency' || a.startsWith('--test-concurrency='));
  return ['--test', ...(has ? [] : [`--test-concurrency=${concurrencyOf(env, cpus)}`]), ...files];
}

// 낮은 우선순위로 내릴까: Windows이고 ATRIUM_TEST_PRIORITY가 normal이 아닐 때
export const lowersPriority = (env = process.env, platform = process.platform) => platform === 'win32' && String(env.ATRIUM_TEST_PRIORITY || '').trim().toLowerCase() !== 'normal';

async function main() {
  const args = process.argv.slice(2);
  const { base, note } = pickBase();
  if (note) console.error(note);
  if (lowersPriority()) { try { os.setPriority(process.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch {} }
  const root = makeRunRoot(base);
  const child = spawn(process.execPath, testArgs(args), { stdio: 'inherit', env: tmpEnv(root) });
  const fwd = (sig) => { try { child.kill(sig); } catch {} };
  process.on('SIGINT', fwd); process.on('SIGTERM', fwd);
  const code = await new Promise((resolve) => child.on('exit', (c, sig) => resolve(c ?? (sig ? 1 : 0))));
  if (!removeRunRoot(root, base)) console.error(`[test-tmp] 임시 뿌리를 다 지우지 못했다(남은 프로세스가 잡고 있을 수 있다): ${root}`);
  process.exit(code);
}

const self = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (self) main();
