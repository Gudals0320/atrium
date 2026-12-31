#!/usr/bin/env node
// Codex 단발(ephemeral) QA 어댑터.
// spawn으로 read-only 단발 실행 후 stdout(또는 코드펜스 내 JSON)에서 verdict를 추출해 원자적 저장한다.
import { pathToFileURL } from 'node:url';
import { EXIT_UNAVAILABLE, parseAdapterContext, runEphemeralAdapter } from './common.mjs';

const DEFAULT_ARGS = ['exec', '--sandbox', 'read-only', '-m', 'gpt-5-codex'];

export async function runCodexEphemeral(argv) {
  let ctx;
  try {
    ctx = parseAdapterContext(argv);
  } catch (err) {
    process.stderr.write(`${err.message}\n`);
    return EXIT_UNAVAILABLE;
  }
  const bin = ctx.backend.command || process.env.ATRIUM_QA_CODEX_BIN || 'codex';
  const cliArgs = Array.isArray(ctx.backend.cli_args) ? ctx.backend.cli_args : DEFAULT_ARGS;
  return runEphemeralAdapter({ bin, cliArgs, ctx });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runCodexEphemeral(process.argv.slice(2)).then((code) => process.exit(code));
}
