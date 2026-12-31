#!/usr/bin/env node
// AGY --keep 전용 QA 워커 어댑터.
// Atrium --keep 워커는 done ok 뒤 다음 일에 보드가 자동으로 /clear하므로 수동 /clear를 넣지 않는다.
// atrium prompt <worker_name>으로 {bundle_dir}/prompt.md 수행을 지시하고,
// {bundle_dir}/verdict.json 출현 + reviewed_commit_sha 일치를 대기한다.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import {
  buildSpawnSpec,
  EXIT_INVALID_JSON,
  EXIT_OK,
  EXIT_TIMEOUT,
  EXIT_UNAVAILABLE,
  parseAdapterContext,
  resolveExecutable,
  validateVerdictShape,
} from './common.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function runAgyKeep(argv) {
  let ctx;
  try {
    ctx = parseAdapterContext(argv);
  } catch (err) {
    process.stderr.write(`${err.message}\n`);
    return EXIT_UNAVAILABLE;
  }

  const workerName = ctx.backend.worker_name || 'qa-guard';
  const atriumBin = ctx.backend.atrium_bin || process.env.ATRIUM_QA_ATRIUM_BIN || 'atrium';
  const resolved = resolveExecutable(atriumBin);
  if (!resolved) {
    process.stderr.write(`atrium CLI를 찾을 수 없음: ${atriumBin}\n`);
    return EXIT_UNAVAILABLE;
  }

  const normPrompt = ctx.promptPath.replace(/\\/g, '/');
  const normVerdict = ctx.verdictPath.replace(/\\/g, '/');
  const dispatchMsg = [
    `독립 QA 검토를 수행하라. 지시서: ${normPrompt}`,
    `검토 결과를 ${normVerdict}.tmp에 쓴 뒤 ${normVerdict}로 원자적 이름 변경(rename)하고, atrium done ok로 보고한다.`,
  ].join(' ');

  // 같은 번들 재실행 시 이전 verdict.json을 오인하지 않도록 먼저 정리한다.
  try { fs.unlinkSync(ctx.verdictPath); } catch {}

  const spec = buildSpawnSpec(resolved, ['prompt', workerName, dispatchMsg]);
  const promptRes = spawnSync(spec.command, spec.args, {
    cwd: ctx.worktreeRo,
    encoding: 'utf8',
    windowsHide: true,
    ...spec.options,
    timeout: Math.min(30000, Math.max(2000, ctx.timeoutSec * 1000)),
    env: {
      ...process.env,
      ATRIUM_QA_BUNDLE_DIR: ctx.bundleDir,
      ATRIUM_QA_WORKTREE_RO: ctx.worktreeRo,
    },
  });

  if (promptRes.error || promptRes.status !== 0) {
    const why = promptRes.error?.message || promptRes.stderr?.trim() || `status=${promptRes.status}`;
    process.stderr.write(`atrium prompt ${workerName} 실패: ${why}\n`);
    return EXIT_UNAVAILABLE;
  }

  const pollMs = Math.max(25, Number(process.env.ATRIUM_QA_POLL_MS) || 300);
  const deadline = Date.now() + Math.max(100, ctx.timeoutSec * 1000);
  let invalidAttempts = 0;

  while (Date.now() < deadline) {
    if (fs.existsSync(ctx.verdictPath)) {
      let parsed = null;
      try {
        const raw = fs.readFileSync(ctx.verdictPath, 'utf8').replace(/^\uFEFF/, '');
        parsed = JSON.parse(raw);
      } catch {
        // 비원자적 쓰기가 진행 중일 수 있어 1회만 짧게 재시도한다.
        invalidAttempts++;
        if (invalidAttempts >= 2) {
          process.stderr.write('verdict.json JSON 파싱 실패\n');
          return EXIT_INVALID_JSON;
        }
        await sleep(Math.min(150, pollMs));
        continue;
      }

      const check = validateVerdictShape(parsed, ctx.meta.head_sha);
      if (!check.ok) {
        process.stderr.write(`verdict.json 검증 실패: ${check.reason}\n`);
        return EXIT_INVALID_JSON;
      }
      return EXIT_OK;
    }
    await sleep(pollMs);
  }

  process.stderr.write(`verdict.json 대기 타임아웃(${ctx.timeoutSec}s)\n`);
  return EXIT_TIMEOUT;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runAgyKeep(process.argv.slice(2)).then((code) => process.exit(code));
}
