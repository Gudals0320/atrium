#!/usr/bin/env node
// 워크트리 워커 독립 QA 번들 CLI 진입점.
//   node scripts/qa-bundle.mjs prepare --worktree <dir> --worker <name> --unit <id> [옵션]
//   node scripts/qa-bundle.mjs verify --bundle <dir> [--save-error]
//   node scripts/qa-bundle.mjs fix-prompt --bundle <dir> [--out <path>]
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { atomicWriteFile, compileFixPrompt, prepareBundle, verifyVerdict } from './qa/bundle.mjs';

const BOOL_FLAGS = new Set(['force-qa', 'no-qa', 'save-error', 'help']);

export function parseArgs(argv) {
  const cmd = argv[0];
  const flags = {};
  for (let i = 1; i < argv.length; i++) {
    const tok = argv[i];
    if (!tok.startsWith('--')) continue;
    const eq = tok.indexOf('=');
    if (eq > 0) {
      flags[tok.slice(2, eq)] = tok.slice(eq + 1);
      continue;
    }
    const key = tok.slice(2);
    if (BOOL_FLAGS.has(key)) {
      flags[key] = true;
    } else if (i + 1 < argv.length) {
      flags[key] = argv[++i];
    } else {
      flags[key] = true;
    }
  }
  return { cmd, flags };
}

function usage() {
  return [
    '쓰는 법:',
    '  node scripts/qa-bundle.mjs prepare --worktree <dir> --worker <name> --unit <id> [--target <branch>] [--brief <file>] [--round <n>] [--backend <name>] [--checks-json <file>] [--records-root <dir>] [--prior-bundle <dir>] [--force-qa] [--no-qa]',
    '  node scripts/qa-bundle.mjs verify --bundle <dir> [--save-error]',
    '  node scripts/qa-bundle.mjs fix-prompt --bundle <dir> [--out <file>]',
  ].join('\n') + '\n';
}

export function main(argv) {
  const { cmd, flags } = parseArgs(argv);
  if (!cmd || cmd === '--help' || cmd === '-h' || flags.help) {
    process.stdout.write(usage());
    return 0;
  }

  try {
    if (cmd === 'prepare') {
      if (!flags.worktree || !flags.worker || !flags.unit) {
        process.stderr.write('prepare에는 --worktree, --worker, --unit이 필요하다.\n');
        return 2;
      }
      const res = prepareBundle({
        worktreeDir: flags.worktree,
        targetBranch: flags.target || 'dev',
        worker: flags.worker,
        unit: flags.unit,
        round: flags.round ? Number(flags.round) : 1,
        briefPath: flags.brief || null,
        backendName: flags.backend || null,
        checks: flags['checks-json'] || null,
        recordsRoot: flags['records-root'] || null,
        priorBundleDir: flags['prior-bundle'] || null,
        forceQa: Boolean(flags['force-qa']),
        noQa: Boolean(flags['no-qa']),
      });
      process.stdout.write(JSON.stringify(res, null, 2) + '\n');
      return 0;
    }

    if (cmd === 'verify') {
      if (!flags.bundle) {
        process.stderr.write('verify에는 --bundle이 필요하다.\n');
        return 2;
      }
      const res = verifyVerdict(flags.bundle, { saveOnError: Boolean(flags['save-error']) });
      process.stdout.write(JSON.stringify(res, null, 2) + '\n');
      return res.ok ? 0 : 1;
    }

    if (cmd === 'fix-prompt') {
      if (!flags.bundle) {
        process.stderr.write('fix-prompt에는 --bundle이 필요하다.\n');
        return 2;
      }
      const text = compileFixPrompt(flags.bundle);
      if (flags.out) {
        atomicWriteFile(path.resolve(flags.out), text);
      }
      process.stdout.write(text);
      return 0;
    }

    process.stderr.write(`알 수 없는 서브커맨드: ${cmd}\n${usage()}`);
    return 2;
  } catch (err) {
    process.stderr.write(`${err.message}\n`);
    return 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(main(process.argv.slice(2)));
}
