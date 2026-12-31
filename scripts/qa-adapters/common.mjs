// QA 어댑터 공통 계약: 인자/환경 파싱, JSON 추출·검증, 원자적 저장, Windows 호환 실행기.
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export const EXIT_OK = 0;
export const EXIT_TIMEOUT = 10;
export const EXIT_UNAVAILABLE = 11;
export const EXIT_INVALID_JSON = 12;

export function parseAdapterContext(argv) {
  let bundleDir = process.env.ATRIUM_QA_BUNDLE_DIR || '';
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--bundle' && i + 1 < argv.length) {
      bundleDir = argv[++i];
    } else if (argv[i].startsWith('--bundle=')) {
      bundleDir = argv[i].slice('--bundle='.length);
    }
  }
  if (!bundleDir) {
    throw new Error('--bundle <dir> 또는 ATRIUM_QA_BUNDLE_DIR 환경 변수가 필요하다');
  }
  const absBundle = path.resolve(bundleDir);
  const metaPath = path.join(absBundle, 'meta.json');
  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8').replace(/^\uFEFF/, ''));

  let backend = {};
  if (process.env.ATRIUM_QA_BACKEND_JSON) {
    backend = JSON.parse(process.env.ATRIUM_QA_BACKEND_JSON);
  }
  const timeoutSec = Number(process.env.ATRIUM_QA_TIMEOUT_SEC) || Number(backend.timeout_sec) || 240;
  const worktreeRo = process.env.ATRIUM_QA_WORKTREE_RO || meta.worktree_path || process.cwd();

  return {
    bundleDir: absBundle,
    meta,
    backend,
    timeoutSec,
    worktreeRo: path.resolve(worktreeRo),
    promptPath: path.join(absBundle, 'prompt.md'),
    verdictPath: path.join(absBundle, 'verdict.json'),
  };
}

export function atomicWriteVerdict(verdictPath, obj) {
  const tmpPath = `${verdictPath}.tmp`;
  try {
    fs.writeFileSync(tmpPath, JSON.stringify(obj, null, 2) + '\n', 'utf8');
    fs.renameSync(tmpPath, verdictPath);
  } catch (err) {
    try { fs.unlinkSync(tmpPath); } catch {}
    throw err;
  }
}

// stdout 문자열 또는 코드펜스 안에서 단일 verdict JSON 객체를 추출한다.
export function extractJsonObject(text) {
  const raw = String(text || '').trim();
  if (!raw) return null;

  // 1. 전체 문자열이 바로 JSON 객체인 경우
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
  } catch {}

  // 2. 마크다운 코드펜스(```json ... ``` 또는 ``` ... ```) 내부 검색(뒤쪽 우선)
  const fenceMatches = [...raw.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)];
  for (let i = fenceMatches.length - 1; i >= 0; i--) {
    try {
      const parsed = JSON.parse(fenceMatches[i][1].trim());
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
    } catch {}
  }

  // 3. 문자열 내부에서 균형 잡힌 { ... } 후보 탐색(뒤쪽 우선)
  const candidates = [];
  let depth = 0;
  let start = -1;
  let inStr = false;
  let escaped = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (inStr) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') {
      inStr = true;
      continue;
    }
    if (ch === '{') {
      if (depth === 0) start = i;
      depth++;
    } else if (ch === '}') {
      if (depth > 0) {
        depth--;
        if (depth === 0 && start >= 0) {
          candidates.push(raw.slice(start, i + 1));
          start = -1;
        }
      }
    }
  }
  for (let i = candidates.length - 1; i >= 0; i--) {
    try {
      const parsed = JSON.parse(candidates[i]);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
    } catch {}
  }
  return null;
}

// 어댑터 단계 최소 필수 키 및 reviewed_commit_sha 검증
export function validateVerdictShape(obj, expectedSha) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return { ok: false, reason: 'JSON 객체가 아님' };
  for (const key of ['schema_version', 'reviewed_commit_sha', 'summary']) {
    if (typeof obj[key] !== 'string' || !obj[key].trim()) {
      return { ok: false, reason: `필수 문자열 키 누락: ${key}` };
    }
  }
  if (typeof obj.round !== 'number') return { ok: false, reason: '필수 숫자 키 누락: round' };
  if (obj.verdict !== 'PASS' && obj.verdict !== 'FAIL') {
    return { ok: false, reason: `verdict 값 오류: ${obj.verdict}` };
  }
  if (!Array.isArray(obj.blocking_findings)) return { ok: false, reason: 'blocking_findings 배열 누락' };
  if (expectedSha && obj.reviewed_commit_sha !== expectedSha) {
    return { ok: false, reason: `reviewed_commit_sha 불일치(${obj.reviewed_commit_sha} !== ${expectedSha})` };
  }
  return { ok: true, reason: null };
}

// Windows(.exe/.com/.cmd/.bat) 및 .mjs 모킹 스크립트를 모두 안전하게 실행할 수 있도록 명령을 해석한다.
export function resolveExecutable(bin) {
  if (!bin) return null;
  const lower = bin.toLowerCase();
  if (lower.endsWith('.mjs') || lower.endsWith('.js') || lower.endsWith('.cjs')) {
    const abs = path.resolve(bin);
    if (!fs.existsSync(abs)) return null;
    return { command: process.execPath, prefixArgs: [abs], kind: 'direct' };
  }
  if (path.isAbsolute(bin) || bin.includes('/') || bin.includes('\\')) {
    const abs = path.resolve(bin);
    if (!fs.existsSync(abs)) return null;
    const isCmd = process.platform === 'win32' && /\.(?:cmd|bat)$/i.test(abs);
    return { command: abs, prefixArgs: [], kind: isCmd ? 'cmd' : 'direct' };
  }
  try {
    const lookup = process.platform === 'win32' ? 'where.exe' : 'which';
    const out = execFileSync(lookup, [bin], { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    const lines = out.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (lines.length === 0) return null;
    if (process.platform === 'win32') {
      // 확장자 없는 POSIX 심이나 .ps1을 건너뛰고 .exe/.com → .cmd/.bat 순으로 고른다.
      const direct = lines.find((p) => /\.(?:exe|com)$/i.test(p));
      if (direct) return { command: direct, prefixArgs: [], kind: 'direct' };
      const cmd = lines.find((p) => /\.(?:cmd|bat)$/i.test(p));
      if (cmd) return { command: cmd, prefixArgs: [], kind: 'cmd' };
      return null;
    }
    return { command: lines[0], prefixArgs: [], kind: 'direct' };
  } catch {
    return null;
  }
}

// cmd.exe /d /s /c 실행 시 공백·쉼표·괄호가 인자로 쪼개지지 않도록 따옴표 이스케이프한다.
function quoteCmdArg(arg) {
  const s = String(arg).replace(/\r?\n/g, ' ');
  return `"${s.replace(/"/g, '\\"')}"`;
}

export function buildSpawnSpec(resolved, args = []) {
  const fullArgs = [...(resolved.prefixArgs || []), ...args];
  if (resolved.kind === 'cmd' && process.platform === 'win32') {
    const comspec = process.env.ComSpec || 'cmd.exe';
    const cmdLine = [quoteCmdArg(resolved.command), ...fullArgs.map(quoteCmdArg)].join(' ');
    return {
      command: comspec,
      args: ['/d', '/s', '/c', `"${cmdLine}"`],
      options: { shell: false, windowsVerbatimArguments: true },
    };
  }
  return {
    command: resolved.command,
    args: fullArgs,
    options: { shell: false },
  };
}

function killProcessTree(child) {
  if (!child || child.exitCode !== null) return;
  try {
    if (process.platform === 'win32' && child.pid) {
      execFileSync('taskkill', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true, stdio: 'ignore' });
    } else {
      child.kill('SIGKILL');
    }
  } catch {
    try { child.kill(); } catch {}
  }
}

// 단발 CLI 실행 후 stdout에서 verdict JSON을 추출해 원자적 저장한다.
export function runEphemeralAdapter({ bin, cliArgs, ctx }) {
  const resolved = resolveExecutable(bin);
  if (!resolved) {
    process.stderr.write(`백엔드 실행 파일을 찾을 수 없음: ${bin}\n`);
    return Promise.resolve(EXIT_UNAVAILABLE);
  }
  const promptText = fs.readFileSync(ctx.promptPath, 'utf8');

  return new Promise((resolve) => {
    let settled = false;
    let timedOut = false;
    let stdout = '';
    let stderr = '';

    const spec = buildSpawnSpec(resolved, cliArgs);
    const child = spawn(spec.command, spec.args, {
      cwd: ctx.worktreeRo,
      windowsHide: true,
      ...spec.options,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: {
        ...process.env,
        ATRIUM_QA_BUNDLE_DIR: ctx.bundleDir,
        ATRIUM_QA_WORKTREE_RO: ctx.worktreeRo,
      },
    });

    const finish = (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(code);
    };

    const timer = setTimeout(() => {
      timedOut = true;
      killProcessTree(child);
      process.stderr.write(`QA 어댑터 타임아웃(${ctx.timeoutSec}s)\n`);
      finish(EXIT_TIMEOUT);
    }, Math.max(100, ctx.timeoutSec * 1000));

    child.stdout.on('data', (chunk) => { stdout += chunk.toString('utf8'); });
    child.stderr.on('data', (chunk) => { stderr += chunk.toString('utf8'); });

    child.on('error', (err) => {
      process.stderr.write(`백엔드 실행 오류: ${err.message}\n`);
      finish(EXIT_UNAVAILABLE);
    });

    child.on('close', (code) => {
      if (timedOut) return finish(EXIT_TIMEOUT);
      const parsed = extractJsonObject(stdout);
      if (!parsed) {
        if (code !== 0 && !stdout.trim()) {
          process.stderr.write(`백엔드 비정상 종료(code=${code}): ${stderr.trim()}\n`);
          return finish(EXIT_UNAVAILABLE);
        }
        process.stderr.write(`stdout에서 verdict JSON을 파싱할 수 없음(exit=${code})\n`);
        return finish(EXIT_INVALID_JSON);
      }
      const check = validateVerdictShape(parsed, ctx.meta.head_sha);
      if (!check.ok) {
        process.stderr.write(`verdict JSON 검증 실패: ${check.reason}\n`);
        return finish(EXIT_INVALID_JSON);
      }
      atomicWriteVerdict(ctx.verdictPath, parsed);
      return finish(EXIT_OK);
    });

    child.stdin.on('error', () => {});
    child.stdin.write(promptText);
    child.stdin.end();
  });
}
