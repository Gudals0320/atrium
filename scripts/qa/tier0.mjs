// 워크트리 워커 독립 QA — Tier 0 결정적 사전 검사 및 트리거 판정.
// 외부 의존성 없이 Node 내장 모듈과 git CLI만 사용한다(Windows 호환).
import { execFileSync } from 'node:child_process';
import path from 'node:path';

// 훅 등에서 넘어온 GIT_* 환경 변수가 다른 저장소를 가리키지 않도록 제거한다.
export function cleanGitEnv(env = process.env) {
  return Object.fromEntries(Object.entries(env).filter(([k]) => !k.startsWith('GIT_')));
}

export function gitExec(cwd, args, { maxBuffer = 64 * 1024 * 1024, timeout = 30000 } = {}) {
  try {
    const stdout = execFileSync(
      'git',
      ['-c', 'core.quotePath=false', '--no-optional-locks', ...args],
      { cwd, encoding: 'utf8', windowsHide: true, maxBuffer, timeout, env: cleanGitEnv(), stdio: ['ignore', 'pipe', 'pipe'] },
    );
    return { ok: true, status: 0, stdout, stderr: '' };
  } catch (err) {
    return {
      ok: false,
      status: typeof err.status === 'number' ? err.status : 1,
      stdout: typeof err.stdout === 'string' ? err.stdout : (err.stdout ? err.stdout.toString('utf8') : ''),
      stderr: typeof err.stderr === 'string' ? err.stderr : (err.stderr ? err.stderr.toString('utf8') : String(err.message || '')),
    };
  }
}

const normRel = (p) => String(p || '').replace(/\\/g, '/').replace(/^\.\//, '');

// 간단한 글로브 일치 검사(**, *, ? 지원). 슬래시가 없는 패턴은 경로 끝 파일 이름에도 맞춘다.
export function globMatch(pattern, relPath) {
  const pat = normRel(pattern).replace(/\/+$/, '');
  const rel = normRel(relPath);
  if (!pat || !rel) return false;
  const rx = globToRegExp(pat);
  if (rx.test(rel)) return true;
  if (!pat.includes('/')) {
    const base = path.posix.basename(rel);
    return rx.test(base);
  }
  return false;
}

function globToRegExp(pat) {
  let out = '^';
  let i = 0;
  while (i < pat.length) {
    if (pat[i] === '*' && pat[i + 1] === '*') {
      if (pat[i + 2] === '/') {
        out += '(?:.*/)?';
        i += 3;
      } else {
        out += '.*';
        i += 2;
      }
      continue;
    }
    const ch = pat[i++];
    if (ch === '*') out += '[^/]*';
    else if (ch === '?') out += '[^/]';
    else out += ch.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  out += '$';
  return new RegExp(out);
}

// 작업 트리 클린 검사: git status --porcelain -uall -z
export function checkCleanWorktree(worktreeDir) {
  const r = gitExec(worktreeDir, ['status', '--porcelain', '-uall', '-z']);
  if (!r.ok) {
    return { clean: false, entries: [], error: r.stderr.trim() || 'git status 실패' };
  }
  const tokens = r.stdout.split('\0').filter((s) => s.length > 0);
  const entries = [];
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    const code = tok.slice(0, 2);
    const filePath = tok.slice(3);
    entries.push({ code, path: normRel(filePath) });
    // -z 출력에서 R/C 항목은 원래 경로 토큰이 하나 더 이어진다.
    if (code.includes('R') || code.includes('C')) i++;
  }
  return { clean: entries.length === 0, entries, error: null };
}

// 대상 브랜치 최신 HEAD와 git merge-tree --write-tree 무충돌 검사
export function checkMergeTree(worktreeDir, targetBranch = 'dev') {
  const targetRes = gitExec(worktreeDir, ['rev-parse', '--verify', targetBranch]);
  if (!targetRes.ok) {
    return { clean: false, tree_sha: null, target_sha: null, head_sha: null, conflicts: [], error: `대상 브랜치를 찾을 수 없음: ${targetBranch}` };
  }
  const headRes = gitExec(worktreeDir, ['rev-parse', '--verify', 'HEAD']);
  if (!headRes.ok) {
    return { clean: false, tree_sha: null, target_sha: targetRes.stdout.trim(), head_sha: null, conflicts: [], error: 'HEAD 커밋을 확인할 수 없음' };
  }
  const targetSha = targetRes.stdout.trim();
  const headSha = headRes.stdout.trim();
  const mt = gitExec(worktreeDir, ['merge-tree', '--write-tree', targetSha, headSha]);
  if (mt.ok) {
    const treeSha = mt.stdout.trim().split(/\r?\n/)[0] || null;
    return { clean: true, tree_sha: treeSha, target_sha: targetSha, head_sha: headSha, conflicts: [], error: null };
  }
  const combined = `${mt.stdout}\n${mt.stderr}`;
  const conflicts = combined
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => /^CONFLICT\s*\(/i.test(l));
  return {
    clean: false,
    tree_sha: null,
    target_sha: targetSha,
    head_sha: headSha,
    conflicts,
    error: conflicts.length ? `병합 충돌 ${conflicts.length}건` : (mt.stderr.trim() || mt.stdout.trim() || 'merge-tree 실패'),
  };
}

export function resolveBaseSha(worktreeDir, targetBranch = 'dev') {
  const mb = gitExec(worktreeDir, ['merge-base', targetBranch, 'HEAD']);
  if (mb.ok && mb.stdout.trim()) return mb.stdout.trim();
  const fallback = gitExec(worktreeDir, ['rev-parse', '--verify', targetBranch]);
  return fallback.ok ? fallback.stdout.trim() : null;
}

// base...HEAD diff 통계 계산(변경 파일 수, 추가/삭제 줄 수)
export function computeDiffStats(worktreeDir, targetBranch = 'dev') {
  const baseSha = resolveBaseSha(worktreeDir, targetBranch);
  const headRes = gitExec(worktreeDir, ['rev-parse', '--verify', 'HEAD']);
  const headSha = headRes.ok ? headRes.stdout.trim() : null;
  if (!baseSha || !headSha) {
    return { base_sha: baseSha, head_sha: headSha, file_count: 0, added_loc: 0, deleted_loc: 0, total_loc: 0, files: [] };
  }
  const range = `${baseSha}...${headSha}`;
  const statusMap = new Map();
  const ns = gitExec(worktreeDir, ['diff', '--name-status', '-z', range]);
  if (ns.ok) {
    const toks = ns.stdout.split('\0').filter((s) => s.length > 0);
    for (let i = 0; i < toks.length; i++) {
      const code = toks[i];
      if (/^[RC]/.test(code)) {
        const oldPath = normRel(toks[i + 1] || '');
        const newPath = normRel(toks[i + 2] || '');
        i += 2;
        if (newPath) statusMap.set(newPath, { status: code[0], old_path: oldPath });
      } else {
        const filePath = normRel(toks[i + 1] || '');
        i += 1;
        if (filePath) statusMap.set(filePath, { status: code[0] });
      }
    }
  }

  const files = [];
  let addedLoc = 0;
  let deletedLoc = 0;
  const num = gitExec(worktreeDir, ['diff', '--numstat', '-z', range]);
  if (num.ok) {
    const toks = num.stdout.split('\0');
    let i = 0;
    while (i < toks.length) {
      const tok = toks[i++];
      if (!tok) continue;
      const tab1 = tok.indexOf('\t');
      const tab2 = tab1 >= 0 ? tok.indexOf('\t', tab1 + 1) : -1;
      if (tab1 < 0 || tab2 < 0) continue;
      const addStr = tok.slice(0, tab1);
      const delStr = tok.slice(tab1 + 1, tab2);
      let filePath = tok.slice(tab2 + 1);
      // -z numstat에서 이름 변경/복사 항목은 경로 자리가 비고 다음 두 토큰이 oldPath, newPath다.
      if (filePath === '') {
        i += 1; // oldPath 건너뜀
        filePath = toks[i++] || '';
      }
      filePath = normRel(filePath);
      if (!filePath) continue;
      const binary = addStr === '-' || delStr === '-';
      const added = binary ? 0 : Number(addStr) || 0;
      const deleted = binary ? 0 : Number(delStr) || 0;
      addedLoc += added;
      deletedLoc += deleted;
      const st = statusMap.get(filePath);
      files.push({
        path: filePath,
        status: st ? st.status : 'M',
        ...(st?.old_path ? { old_path: st.old_path } : {}),
        added,
        deleted,
        binary,
      });
    }
  }

  return {
    base_sha: baseSha,
    head_sha: headSha,
    file_count: files.length,
    added_loc: addedLoc,
    deleted_loc: deletedLoc,
    total_loc: addedLoc + deletedLoc,
    files,
  };
}

const TEST_FILE_RE = /(?:^|\/)(?:test|tests|__tests__)\/|\.(?:test|spec)\.[cm]?[jt]sx?$/i;
const SKIP_ONLY_RE = /\b(?:it|test|describe|suite|context)\s*\.\s*(?:skip|only)\b|\{\s*(?:skip|only)\s*:\s*true\b/;
const ASSERTION_RE = /\b(?:assert(?:\.[A-Za-z0-9_]+|\s*\()|expect\s*\()/;

export const isTestFile = (relPath) => TEST_FILE_RE.test(normRel(relPath));

// 테스트 약화 정적 스캔: 기존 테스트 파일 삭제, .skip/.only 추가, expect/assert 단언 줄 순감소
export function scanTestWeakening(worktreeDir, targetBranch = 'dev', baseShaArg = null) {
  const baseSha = baseShaArg || resolveBaseSha(worktreeDir, targetBranch);
  const headRes = gitExec(worktreeDir, ['rev-parse', '--verify', 'HEAD']);
  const headSha = headRes.ok ? headRes.stdout.trim() : null;
  if (!baseSha || !headSha) return { detected: false, findings: [] };

  const range = `${baseSha}...${headSha}`;
  const findings = [];

  // 1. 기존 테스트 파일 삭제
  const ns = gitExec(worktreeDir, ['diff', '--name-status', '-z', range]);
  if (ns.ok) {
    const toks = ns.stdout.split('\0').filter((s) => s.length > 0);
    for (let i = 0; i < toks.length; i++) {
      const code = toks[i];
      if (/^[RC]/.test(code)) {
        i += 2;
        continue;
      }
      const filePath = normRel(toks[i + 1] || '');
      i += 1;
      if (code === 'D' && isTestFile(filePath)) {
        findings.push({ type: 'deleted_test_file', file: filePath });
      }
    }
  }

  // 2. .skip/.only 추가 및 3. expect/assert 단언 줄 순감소
  const diff = gitExec(worktreeDir, ['diff', '-U0', '--no-color', '--no-ext-diff', range]);
  if (diff.ok) {
    let curFile = null;
    const assertCounts = new Map();
    const skipHits = new Map();
    for (const line of diff.stdout.split(/\r?\n/)) {
      if (line.startsWith('diff --git ')) {
        const m = line.match(/^diff --git a\/(.+?) b\/(.+)$/);
        curFile = m ? normRel(m[2]) : null;
        continue;
      }
      if (!curFile || !isTestFile(curFile)) continue;
      if (line.startsWith('+++') || line.startsWith('---')) continue;
      if (line.startsWith('+')) {
        const body = line.slice(1);
        if (SKIP_ONLY_RE.test(body)) {
          skipHits.set(curFile, (skipHits.get(curFile) || 0) + 1);
        }
        if (ASSERTION_RE.test(body)) {
          const c = assertCounts.get(curFile) || { added: 0, removed: 0 };
          c.added += 1;
          assertCounts.set(curFile, c);
        }
      } else if (line.startsWith('-')) {
        const body = line.slice(1);
        if (ASSERTION_RE.test(body)) {
          const c = assertCounts.get(curFile) || { added: 0, removed: 0 };
          c.removed += 1;
          assertCounts.set(curFile, c);
        }
      }
    }
    for (const [file, count] of skipHits.entries()) {
      findings.push({ type: 'skip_or_only_added', file, count });
    }
    for (const [file, { added, removed }] of assertCounts.entries()) {
      if (removed > added) {
        findings.push({ type: 'assertion_decrease', file, added, removed, net: added - removed });
      }
    }
  }

  return { detected: findings.length > 0, findings };
}

const DEFAULT_TRIGGERS = {
  max_skip_loc: 30,
  max_skip_files: 2,
  doc_only_globs: ['**/*.md', 'docs/**'],
  high_risk_globs: [],
  force_on_test_weakening: true,
};

// 트리거 판정: SKIP_QA vs RUN_QA + 사유 목록
export function evaluateTrigger({ diffStats, testWeakening, config = null, forceQa = false, noQa = false }) {
  if (forceQa) return { decision: 'RUN_QA', reasons: ['force_qa'] };
  if (noQa) return { decision: 'SKIP_QA', reasons: ['no_qa'] };
  if (config && config.enabled === false) return { decision: 'SKIP_QA', reasons: ['qa_disabled'] };

  const triggers = { ...DEFAULT_TRIGGERS, ...(config?.triggers || {}) };
  const files = diffStats?.files || [];
  const forceReasons = [];

  for (const f of files) {
    const matched = triggers.high_risk_globs.some((g) => globMatch(g, f.path) || (f.old_path && globMatch(g, f.old_path)));
    if (matched) {
      forceReasons.push(`high_risk:${f.path}`);
    }
  }
  if (triggers.force_on_test_weakening !== false && testWeakening?.detected) {
    const types = [...new Set(testWeakening.findings.map((x) => x.type))];
    forceReasons.push(`test_weakening:${types.join(',')}`);
  }
  if (forceReasons.length > 0) {
    return { decision: 'RUN_QA', reasons: forceReasons };
  }

  if (files.length === 0) {
    return { decision: 'SKIP_QA', reasons: ['no_changes'] };
  }
  if (triggers.doc_only_globs.length > 0 && files.every((f) => triggers.doc_only_globs.some((g) => globMatch(g, f.path)))) {
    return { decision: 'SKIP_QA', reasons: ['doc_only'] };
  }
  if (diffStats.file_count <= triggers.max_skip_files && diffStats.total_loc <= triggers.max_skip_loc) {
    return { decision: 'SKIP_QA', reasons: ['below_threshold'] };
  }
  return { decision: 'RUN_QA', reasons: ['normal_change'] };
}

export function runTier0({ worktreeDir, targetBranch = 'dev', config = null, forceQa = false, noQa = false }) {
  const clean = checkCleanWorktree(worktreeDir);
  const mergeTree = checkMergeTree(worktreeDir, targetBranch);
  const diffStats = computeDiffStats(worktreeDir, targetBranch);
  const testWeakening = scanTestWeakening(worktreeDir, targetBranch, diffStats.base_sha);
  const trigger = evaluateTrigger({ diffStats, testWeakening, config, forceQa, noQa });

  return {
    ok: clean.clean && mergeTree.clean,
    worktree_clean: clean.clean,
    dirty_entries: clean.entries,
    dirty_error: clean.error,
    merge_clean: mergeTree.clean,
    merge_conflicts: mergeTree.conflicts,
    merge_error: mergeTree.error,
    target_branch: targetBranch,
    target_sha: mergeTree.target_sha,
    base_sha: diffStats.base_sha,
    head_sha: diffStats.head_sha || mergeTree.head_sha,
    diff_stats: diffStats,
    test_weakening: testWeakening,
    decision: trigger.decision,
    reasons: trigger.reasons,
  };
}
