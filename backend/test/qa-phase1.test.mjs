import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  checkCleanWorktree,
  checkMergeTree,
  cleanGitEnv,
  computeDiffStats,
  evaluateTrigger,
  globMatch,
  runTier0,
  scanTestWeakening,
} from '../../scripts/qa/tier0.mjs';
import {
  compileFixPrompt,
  prepareBundle,
  verifyVerdict,
} from '../../scripts/qa/bundle.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, '..', '..');
const QA_JSON_PATH = path.join(REPO_ROOT, '.atrium', 'qa.json');
const QA_PROMPTS_DIR = path.join(REPO_ROOT, '.atrium', 'qa', 'prompts');
const QA_BUNDLE_CLI = path.join(REPO_ROOT, 'scripts', 'qa-bundle.mjs');
const ADAPTER_AGY = path.join(REPO_ROOT, 'scripts', 'qa-adapters', 'agy-keep.mjs');
const ADAPTER_CODEX = path.join(REPO_ROOT, 'scripts', 'qa-adapters', 'codex-ephemeral.mjs');
const ADAPTER_CLAUDE = path.join(REPO_ROOT, 'scripts', 'qa-adapters', 'claude-ephemeral.mjs');

function git(cwd, args) {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    windowsHide: true,
    env: cleanGitEnv(),
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function writeFileRel(root, rel, content) {
  const full = path.join(root, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content, 'utf8');
  return full;
}

// 임시 git 저장소 + dev 브랜치 + 워크트리(wt-worker)를 만든다.
function makeTempRepoWithWorktree(t) {
  const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'atrium-qa-p1-'));
  const mainRepo = path.join(baseDir, 'repo');
  const wtDir = path.join(baseDir, 'wt-worker');
  fs.mkdirSync(mainRepo, { recursive: true });

  t.after(() => {
    try { fs.rmSync(baseDir, { recursive: true, force: true }); } catch {}
  });

  git(mainRepo, ['init', '-b', 'dev']);
  git(mainRepo, ['config', 'user.name', 'QA Test']);
  git(mainRepo, ['config', 'user.email', 'qa-test@users.noreply.github.com']);

  // 실제 .atrium/qa.json 및 프롬프트 템플릿 복사
  writeFileRel(mainRepo, '.atrium/qa.json', fs.readFileSync(QA_JSON_PATH, 'utf8'));
  writeFileRel(mainRepo, '.atrium/qa/prompts/round-1.md', fs.readFileSync(path.join(QA_PROMPTS_DIR, 'round-1.md'), 'utf8'));
  writeFileRel(mainRepo, '.atrium/qa/prompts/round-2.md', fs.readFileSync(path.join(QA_PROMPTS_DIR, 'round-2.md'), 'utf8'));

  writeFileRel(mainRepo, 'src/app.mjs', 'export function greet(name) {\n  return `hi ${name}`;\n}\n');
  writeFileRel(mainRepo, 'backend/src/land.mjs', 'export const landVersion = 1;\n');
  writeFileRel(
    mainRepo,
    'backend/test/sample.test.mjs',
    [
      "import test from 'node:test';",
      "import assert from 'node:assert/strict';",
      "test('basic', () => {",
      '  assert.equal(1 + 1, 2);',
      '  assert.equal(2 + 2, 4);',
      '});',
      '',
    ].join('\n'),
  );
  git(mainRepo, ['add', '-A']);
  git(mainRepo, ['commit', '-m', 'init']);

  git(mainRepo, ['worktree', 'add', '-b', 'worktree-worker-1', wtDir, 'dev']);
  return { baseDir, mainRepo, wtDir };
}

test('Tier 0: 클린/더티 검사 및 merge-tree 충돌 감지', (t) => {
  const { mainRepo, wtDir } = makeTempRepoWithWorktree(t);

  // 초기 클린 상태
  const clean1 = checkCleanWorktree(wtDir);
  assert.equal(clean1.clean, true);
  assert.deepEqual(clean1.entries, []);

  // 추적 안 된 파일 생성 → 더티
  const untracked = writeFileRel(wtDir, 'temp-note.txt', 'hello\n');
  const dirty = checkCleanWorktree(wtDir);
  assert.equal(dirty.clean, false);
  assert.equal(dirty.entries.some((e) => e.path === 'temp-note.txt'), true);
  fs.unlinkSync(untracked);
  assert.equal(checkCleanWorktree(wtDir).clean, true);

  // 워크트리와 dev가 같은 줄을 다르게 수정 → merge-tree 충돌
  writeFileRel(wtDir, 'src/app.mjs', 'export function greet(name) {\n  return `worker ${name}`;\n}\n');
  git(wtDir, ['add', 'src/app.mjs']);
  git(wtDir, ['commit', '-m', 'worker change']);

  const okMerge = checkMergeTree(wtDir, 'dev');
  assert.equal(okMerge.clean, true);
  assert.ok(okMerge.tree_sha);

  writeFileRel(mainRepo, 'src/app.mjs', 'export function greet(name) {\n  return `dev ${name}`;\n}\n');
  git(mainRepo, ['add', 'src/app.mjs']);
  git(mainRepo, ['commit', '-m', 'dev conflicting change']);

  const conflictMerge = checkMergeTree(wtDir, 'dev');
  assert.equal(conflictMerge.clean, false);
  assert.equal(conflictMerge.conflicts.length > 0, true);
});

test('Tier 0: 트리거 판정(30줄 이하 스킵, doc_only 스킵, high_risk 강제, 테스트 약화 강제)', (t) => {
  const qaConfig = JSON.parse(fs.readFileSync(QA_JSON_PATH, 'utf8'));
  assert.equal(globMatch('**/*.md', 'README.md'), true);
  assert.equal(globMatch('**/*.md', 'a/b/guide.md'), true);
  assert.equal(globMatch('*-lock.*', 'package-lock.json'), true);
  assert.equal(globMatch('*-lock.*', 'app/package-lock.json'), true);

  // 1. 30줄 이하 & 2파일 이하 일반 변경 → SKIP_QA
  {
    const { wtDir } = makeTempRepoWithWorktree(t);
    writeFileRel(wtDir, 'src/app.mjs', 'export function greet(name) {\n  return `hello ${name}`;\n}\n');
    git(wtDir, ['add', '-A']);
    git(wtDir, ['commit', '-m', 'small change']);

    const t0 = runTier0({ worktreeDir: wtDir, targetBranch: 'dev', config: qaConfig });
    assert.equal(t0.ok, true);
    assert.equal(t0.decision, 'SKIP_QA');
    assert.equal(t0.reasons.includes('below_threshold'), true);

    // 명시적 forceQa 플래그로 강제 실행
    const forced = runTier0({ worktreeDir: wtDir, targetBranch: 'dev', config: qaConfig, forceQa: true });
    assert.equal(forced.decision, 'RUN_QA');
    assert.deepEqual(forced.reasons, ['force_qa']);
  }

  // 2. 문서 전용 변경(40줄 초과여도) → SKIP_QA (doc_only)
  {
    const { wtDir } = makeTempRepoWithWorktree(t);
    const longDoc = Array.from({ length: 45 }, (_, i) => `- line ${i + 1}`).join('\n') + '\n';
    writeFileRel(wtDir, 'README.md', longDoc);
    writeFileRel(wtDir, 'docs/notes.txt', longDoc);
    git(wtDir, ['add', '-A']);
    git(wtDir, ['commit', '-m', 'doc only']);

    const t0 = runTier0({ worktreeDir: wtDir, targetBranch: 'dev', config: qaConfig });
    assert.equal(t0.diff_stats.total_loc > 30, true);
    assert.equal(t0.decision, 'SKIP_QA');
    assert.deepEqual(t0.reasons, ['doc_only']);
  }

  // 3. 고위험 파일(backend/src/land.mjs) 1줄 수정 → RUN_QA (high_risk)
  {
    const { wtDir } = makeTempRepoWithWorktree(t);
    writeFileRel(wtDir, 'backend/src/land.mjs', 'export const landVersion = 2;\n');
    git(wtDir, ['add', '-A']);
    git(wtDir, ['commit', '-m', 'touch high risk']);

    const t0 = runTier0({ worktreeDir: wtDir, targetBranch: 'dev', config: qaConfig });
    assert.equal(t0.diff_stats.total_loc <= 30, true);
    assert.equal(t0.decision, 'RUN_QA');
    assert.equal(t0.reasons.some((r) => r.startsWith('high_risk:backend/src/land.mjs')), true);

    // 명시적 noQa 플래그
    const skipped = runTier0({ worktreeDir: wtDir, targetBranch: 'dev', config: qaConfig, noQa: true });
    assert.equal(skipped.decision, 'SKIP_QA');
    assert.deepEqual(skipped.reasons, ['no_qa']);
  }

  // 4. 테스트 약화(.skip 추가 + assert 순감소) → RUN_QA (test_weakening)
  {
    const { wtDir } = makeTempRepoWithWorktree(t);
    writeFileRel(
      wtDir,
      'backend/test/sample.test.mjs',
      [
        "import test from 'node:test';",
        "import assert from 'node:assert/strict';",
        "test.skip('basic', () => {",
        '  assert.equal(1 + 1, 2);',
        '});',
        '',
      ].join('\n'),
    );
    git(wtDir, ['add', '-A']);
    git(wtDir, ['commit', '-m', 'weaken test']);

    const weak = scanTestWeakening(wtDir, 'dev');
    assert.equal(weak.detected, true);
    assert.equal(weak.findings.some((f) => f.type === 'skip_or_only_added'), true);
    assert.equal(weak.findings.some((f) => f.type === 'assertion_decrease'), true);

    const t0 = runTier0({ worktreeDir: wtDir, targetBranch: 'dev', config: qaConfig });
    assert.equal(t0.decision, 'RUN_QA');
    assert.equal(t0.reasons.some((r) => r.startsWith('test_weakening:')), true);
  }

  // 5. 기존 테스트 파일 삭제 → RUN_QA (deleted_test_file)
  {
    const { wtDir } = makeTempRepoWithWorktree(t);
    fs.unlinkSync(path.join(wtDir, 'backend/test/sample.test.mjs'));
    git(wtDir, ['add', '-A']);
    git(wtDir, ['commit', '-m', 'delete test']);

    const weak = scanTestWeakening(wtDir, 'dev');
    assert.equal(weak.detected, true);
    assert.equal(weak.findings.some((f) => f.type === 'deleted_test_file'), true);
    const trig = evaluateTrigger({ diffStats: computeDiffStats(wtDir, 'dev'), testWeakening: weak, config: qaConfig });
    assert.equal(trig.decision, 'RUN_QA');
  }
});

test('번들 생성(1R/2R, Context Firewall), verifyVerdict(PASS/FAIL/SHA불일치/오염), compileFixPrompt', (t) => {
  const { baseDir, mainRepo, wtDir } = makeTempRepoWithWorktree(t);

  // 1R 커밋
  writeFileRel(wtDir, 'backend/src/land.mjs', 'export const landVersion = 2;\nexport const mode = "qa";\n');
  git(wtDir, ['add', '-A']);
  git(wtDir, ['commit', '-m', 'r1 commit']);
  const sha1 = git(wtDir, ['rev-parse', 'HEAD']);

  // 지시서와 done.md 준비
  const briefFile = writeFileRel(baseDir, 'brief.md', '# 작업 지시\nlandVersion을 2로 올린다.\n');
  const doneFile = writeFileRel(baseDir, 'done.md', '나는 다 잘 고쳤다.\n');

  // Context Firewall: done.md를 brief로 넘기면 거부
  assert.throws(() => {
    prepareBundle({ worktreeDir: wtDir, targetBranch: 'dev', worker: 'w1', unit: 'u100', briefPath: doneFile });
  }, /Context Firewall/);

  // 1R 번들 생성
  const r1 = prepareBundle({
    worktreeDir: wtDir,
    targetBranch: 'dev',
    worker: 'w1',
    unit: 'u100',
    round: 1,
    briefPath: briefFile,
    checks: { unit_tests: 'passed' },
  });

  // 주 체크아웃의 .atrium/records/w1-u100/qa/round-1/ 아래 생성됨
  const expectedR1Dir = path.join(mainRepo, '.atrium', 'records', 'w1-u100', 'qa', 'round-1');
  assert.equal(path.resolve(r1.bundle_dir), path.resolve(expectedR1Dir));
  for (const name of ['meta.json', 'brief.md', 'changes.patch', 'diff_stats.json', 'checks.json', 'prompt.md']) {
    assert.equal(fs.existsSync(path.join(r1.bundle_dir, name)), true, `${name} 존재`);
  }
  assert.equal(fs.existsSync(path.join(r1.bundle_dir, 'done.md')), false, 'done.md 미포함');
  const prompt1 = fs.readFileSync(r1.prompt_path, 'utf8');
  assert.equal(prompt1.includes('{bundle_dir}'), false, '슬롯 치환 완료');
  assert.equal(prompt1.includes('{readonly_worktree_path}'), false, '슬롯 치환 완료');
  assert.equal(prompt1.includes(sha1), true, '커밋 SHA 포함');

  // verifyVerdict: PASS
  const passVerdict = {
    schema_version: '1.0',
    round: 1,
    reviewed_commit_sha: sha1,
    verdict: 'PASS',
    summary: '모든 요구사항 충족',
    spec_checklist: [{ id: 'S1', requirement: 'landVersion=2', status: 'met', evidence: 'land.mjs' }],
    blast_radius_checked: [{ symbol: 'landVersion', caller_file: 'src/app.mjs', finding: '영향 없음' }],
    blocking_findings: [],
    non_blocking_notes: [{ file: 'backend/src/land.mjs', note: '주석 보강 여지' }],
  };
  fs.writeFileSync(r1.verdict_path, JSON.stringify(passVerdict, null, 2), 'utf8');
  const vPass = verifyVerdict(r1.bundle_dir);
  assert.equal(vPass.ok, true);
  assert.equal(vPass.verdict, 'PASS');

  // verifyVerdict: 워크트리 오염 시 PASS여도 WORKTREE_CONTAMINATED ERROR 합성
  const dirtyFile = writeFileRel(wtDir, 'oops.tmp', 'contaminated');
  const vDirty = verifyVerdict(r1.bundle_dir, { saveOnError: true });
  assert.equal(vDirty.ok, false);
  assert.equal(vDirty.verdict, 'ERROR');
  assert.equal(vDirty.error_code, 'WORKTREE_CONTAMINATED');
  const savedErr = JSON.parse(fs.readFileSync(r1.verdict_path, 'utf8'));
  assert.equal(savedErr.verdict, 'ERROR');
  assert.equal(savedErr.error_code, 'WORKTREE_CONTAMINATED');
  fs.unlinkSync(dirtyFile);

  // verifyVerdict: reviewed_commit_sha 불일치
  fs.writeFileSync(
    r1.verdict_path,
    JSON.stringify({ ...passVerdict, reviewed_commit_sha: '0000000000000000000000000000000000000000' }),
    'utf8',
  );
  const vMismatch = verifyVerdict(r1.bundle_dir);
  assert.equal(vMismatch.ok, false);
  assert.equal(vMismatch.error_code, 'COMMIT_SHA_MISMATCH');

  // verifyVerdict: 모순 판정(PASS인데 blocking_findings 존재) 거부
  fs.writeFileSync(
    r1.verdict_path,
    JSON.stringify({ ...passVerdict, blocking_findings: [{ id: 'F1', file: 'a.mjs', line_range: 'L1', evidence: 'e', required_fix: 'f' }] }),
    'utf8',
  );
  const vContradict = verifyVerdict(r1.bundle_dir);
  assert.equal(vContradict.ok, false);
  assert.equal(vContradict.error_code, 'SCHEMA_INVALID');

  // verifyVerdict: FAIL + compileFixPrompt
  const failVerdict = {
    schema_version: '1.0',
    round: 1,
    reviewed_commit_sha: sha1,
    verdict: 'FAIL',
    summary: '경계 조건 누락',
    blocking_findings: [
      {
        id: 'F1',
        severity: 'major',
        category: 'bug',
        file: 'backend/src/land.mjs',
        line_range: 'L1-L2',
        title: 'mode 상수 검증 누락',
        evidence: 'mode가 빈 값일 때 예외 처리가 없음',
        required_fix: 'mode 값을 검증하고 기본값을 둔다',
      },
    ],
    non_blocking_notes: [{ file: 'backend/src/land.mjs', note: '이 비차단 메모는 fix-prompt에 들어가면 안 된다' }],
  };
  fs.writeFileSync(r1.verdict_path, JSON.stringify(failVerdict, null, 2), 'utf8');
  const vFail = verifyVerdict(r1.bundle_dir);
  assert.equal(vFail.ok, true);
  assert.equal(vFail.verdict, 'FAIL');

  const fixPrompt = compileFixPrompt(r1.bundle_dir);
  assert.equal(fixPrompt.includes('mode 상수 검증 누락'), true);
  assert.equal(fixPrompt.includes('atrium done ok'), true);
  assert.equal(fixPrompt.includes('비차단 메모'), false, 'non_blocking_notes 제외');

  // 2R 커밋 및 번들 생성(incremental.patch + prior_findings.json)
  writeFileRel(wtDir, 'backend/src/land.mjs', 'export const landVersion = 2;\nexport const mode = "qa-checked";\n');
  git(wtDir, ['add', '-A']);
  git(wtDir, ['commit', '-m', 'r2 fix']);
  const sha2 = git(wtDir, ['rev-parse', 'HEAD']);

  const r2 = prepareBundle({
    worktreeDir: wtDir,
    targetBranch: 'dev',
    worker: 'w1',
    unit: 'u100',
    round: 2,
    briefPath: briefFile,
  });
  const incPatch = fs.readFileSync(path.join(r2.bundle_dir, 'incremental.patch'), 'utf8');
  assert.equal(incPatch.includes('qa-checked'), true);
  const priorFindings = JSON.parse(fs.readFileSync(path.join(r2.bundle_dir, 'prior_findings.json'), 'utf8'));
  assert.equal(priorFindings.prior_commit_sha, sha1);
  assert.equal(priorFindings.blocking_findings.length, 1);
  assert.equal(priorFindings.blocking_findings[0].id, 'F1');

  // 2R verdict 검증(prior_findings_resolution 필수)
  const r2Verdict = {
    schema_version: '1.0',
    round: 2,
    reviewed_commit_sha: sha2,
    verdict: 'PASS',
    summary: '직전 지적 해소 및 신규 회귀 없음',
    prior_findings_resolution: [{ id: 'F1', status: 'resolved', evidence: 'qa-checked 적용 확인' }],
    blocking_findings: [],
    spec_ambiguity: [],
    non_blocking_notes: [],
  };
  fs.writeFileSync(r2.verdict_path, JSON.stringify(r2Verdict, null, 2), 'utf8');
  const cliVerify = spawnSync(process.execPath, [QA_BUNDLE_CLI, 'verify', '--bundle', r2.bundle_dir], {
    encoding: 'utf8',
    windowsHide: true,
  });
  assert.equal(cliVerify.status, 0);
  const parsedCli = JSON.parse(cliVerify.stdout);
  assert.equal(parsedCli.ok, true);
  assert.equal(parsedCli.verdict, 'PASS');
});

test('어댑터 종료 코드 계약(codex/claude/agy-keep: 0, 10, 11, 12)', (t) => {
  const { baseDir, wtDir } = makeTempRepoWithWorktree(t);
  writeFileRel(wtDir, 'backend/src/land.mjs', 'export const landVersion = 3;\n');
  git(wtDir, ['add', '-A']);
  git(wtDir, ['commit', '-m', 'adapter commit']);
  const headSha = git(wtDir, ['rev-parse', 'HEAD']);

  const bundle = prepareBundle({
    worktreeDir: wtDir,
    targetBranch: 'dev',
    worker: 'w2',
    unit: 'u200',
    round: 1,
    backendName: 'codex-high',
    briefText: '# 지시\n테스트',
  });

  // 모킹 ephemeral CLI 스크립트 작성
  const mockEphemeral = writeFileRel(
    baseDir,
    'mock-ephemeral.mjs',
    `
const mode = process.env.MOCK_MODE || 'pass';
const sha = process.env.MOCK_SHA || '';
if (mode === 'timeout') {
  setTimeout(() => {}, 10000);
} else if (mode === 'invalid') {
  process.stdout.write('not json at all');
} else if (mode === 'missing_keys') {
  process.stdout.write(JSON.stringify({ verdict: 'PASS' }));
} else if (mode === 'fenced_fail') {
  const payload = {
    schema_version: '1.0',
    round: 1,
    reviewed_commit_sha: sha,
    verdict: 'FAIL',
    summary: '실패 예시',
    blocking_findings: [{ id: 'F1', file: 'a.mjs', line_range: 'L1', evidence: 'e', required_fix: 'f' }],
  };
  process.stdout.write('검토 결과입니다.\\n\`\`\`json\\n' + JSON.stringify(payload) + '\\n\`\`\`\\n');
} else {
  const payload = {
    schema_version: '1.0',
    round: 1,
    reviewed_commit_sha: sha,
    verdict: 'PASS',
    summary: '통과 예시',
    blocking_findings: [],
  };
  process.stdout.write(JSON.stringify(payload));
}
`,
  );

  // 1. codex-ephemeral: PASS -> 0
  const cPass = spawnSync(process.execPath, [ADAPTER_CODEX, '--bundle', bundle.bundle_dir], {
    encoding: 'utf8',
    windowsHide: true,
    env: {
      ...process.env,
      ATRIUM_QA_BACKEND_JSON: JSON.stringify({ command: mockEphemeral, cli_args: [] }),
      ATRIUM_QA_TIMEOUT_SEC: '5',
      MOCK_MODE: 'pass',
      MOCK_SHA: headSha,
    },
  });
  assert.equal(cPass.status, 0, cPass.stderr);
  assert.equal(JSON.parse(fs.readFileSync(bundle.verdict_path, 'utf8')).verdict, 'PASS');

  // 2. claude-ephemeral: fenced FAIL -> 0 (PASS/FAIL 무관)
  fs.unlinkSync(bundle.verdict_path);
  const clFail = spawnSync(process.execPath, [ADAPTER_CLAUDE, '--bundle', bundle.bundle_dir], {
    encoding: 'utf8',
    windowsHide: true,
    env: {
      ...process.env,
      ATRIUM_QA_BACKEND_JSON: JSON.stringify({ command: mockEphemeral, cli_args: [] }),
      ATRIUM_QA_TIMEOUT_SEC: '5',
      MOCK_MODE: 'fenced_fail',
      MOCK_SHA: headSha,
    },
  });
  assert.equal(clFail.status, 0, clFail.stderr);
  assert.equal(JSON.parse(fs.readFileSync(bundle.verdict_path, 'utf8')).verdict, 'FAIL');

  // 3. ephemeral: 타임아웃 -> 10
  const cTimeout = spawnSync(process.execPath, [ADAPTER_CODEX, '--bundle', bundle.bundle_dir], {
    encoding: 'utf8',
    windowsHide: true,
    env: {
      ...process.env,
      ATRIUM_QA_BACKEND_JSON: JSON.stringify({ command: mockEphemeral, cli_args: [] }),
      ATRIUM_QA_TIMEOUT_SEC: '0.3',
      MOCK_MODE: 'timeout',
    },
  });
  assert.equal(cTimeout.status, 10);

  // 4. ephemeral: 백엔드 없음 -> 11
  const cUnavail = spawnSync(process.execPath, [ADAPTER_CODEX, '--bundle', bundle.bundle_dir], {
    encoding: 'utf8',
    windowsHide: true,
    env: {
      ...process.env,
      ATRIUM_QA_BACKEND_JSON: JSON.stringify({ command: path.join(baseDir, 'no-such-bin.mjs'), cli_args: [] }),
      ATRIUM_QA_TIMEOUT_SEC: '5',
    },
  });
  assert.equal(cUnavail.status, 11);

  // 5. ephemeral: JSON 파싱 실패 / 필수 키 누락 -> 12
  for (const mode of ['invalid', 'missing_keys']) {
    const cBad = spawnSync(process.execPath, [ADAPTER_CLAUDE, '--bundle', bundle.bundle_dir], {
      encoding: 'utf8',
      windowsHide: true,
      env: {
        ...process.env,
        ATRIUM_QA_BACKEND_JSON: JSON.stringify({ command: mockEphemeral, cli_args: [] }),
        ATRIUM_QA_TIMEOUT_SEC: '5',
        MOCK_MODE: mode,
      },
    });
    assert.equal(cBad.status, 12, `mode=${mode}`);
  }

  // 6. agy-keep: 모킹 atrium CLI로 0 / 10 / 11 / 12 검증
  const mockAtrium = writeFileRel(
    baseDir,
    'mock-atrium.mjs',
    `
import fs from 'node:fs';
import path from 'node:path';
const mode = process.env.MOCK_AGY_MODE || 'ok';
const bundleDir = process.env.ATRIUM_QA_BUNDLE_DIR;
const sha = process.env.MOCK_SHA || '';
if (mode === 'fail_prompt') {
  process.stderr.write('worker not found');
  process.exit(1);
}
if (mode === 'ok') {
  const tmp = path.join(bundleDir, 'verdict.json.tmp');
  const dst = path.join(bundleDir, 'verdict.json');
  fs.writeFileSync(tmp, JSON.stringify({
    schema_version: '1.0',
    round: 1,
    reviewed_commit_sha: sha,
    verdict: 'PASS',
    summary: 'agy keep 통과',
    blocking_findings: [],
  }));
  fs.renameSync(tmp, dst);
} else if (mode === 'bad_json') {
  fs.writeFileSync(path.join(bundleDir, 'verdict.json'), '{broken');
}
// mode === 'timeout'이면 verdict.json을 쓰지 않고 종료
`,
  );

  // agy-keep 성공(0)
  fs.rmSync(bundle.verdict_path, { force: true });
  const aOk = spawnSync(process.execPath, [ADAPTER_AGY, '--bundle', bundle.bundle_dir], {
    encoding: 'utf8',
    windowsHide: true,
    env: {
      ...process.env,
      ATRIUM_QA_BACKEND_JSON: JSON.stringify({ worker_name: 'qa-guard', atrium_bin: mockAtrium }),
      ATRIUM_QA_TIMEOUT_SEC: '3',
      ATRIUM_QA_POLL_MS: '30',
      MOCK_AGY_MODE: 'ok',
      MOCK_SHA: headSha,
    },
  });
  assert.equal(aOk.status, 0, aOk.stderr);

  // agy-keep 타임아웃(10)
  fs.rmSync(bundle.verdict_path, { force: true });
  const aTimeout = spawnSync(process.execPath, [ADAPTER_AGY, '--bundle', bundle.bundle_dir], {
    encoding: 'utf8',
    windowsHide: true,
    env: {
      ...process.env,
      ATRIUM_QA_BACKEND_JSON: JSON.stringify({ worker_name: 'qa-guard', atrium_bin: mockAtrium }),
      ATRIUM_QA_TIMEOUT_SEC: '0.25',
      ATRIUM_QA_POLL_MS: '30',
      MOCK_AGY_MODE: 'timeout',
    },
  });
  assert.equal(aTimeout.status, 10);

  // agy-keep prompt 실패(11)
  const aUnavail = spawnSync(process.execPath, [ADAPTER_AGY, '--bundle', bundle.bundle_dir], {
    encoding: 'utf8',
    windowsHide: true,
    env: {
      ...process.env,
      ATRIUM_QA_BACKEND_JSON: JSON.stringify({ worker_name: 'qa-guard', atrium_bin: mockAtrium }),
      ATRIUM_QA_TIMEOUT_SEC: '2',
      MOCK_AGY_MODE: 'fail_prompt',
    },
  });
  assert.equal(aUnavail.status, 11);

  // agy-keep 깨진 JSON(12)
  fs.rmSync(bundle.verdict_path, { force: true });
  const aBad = spawnSync(process.execPath, [ADAPTER_AGY, '--bundle', bundle.bundle_dir], {
    encoding: 'utf8',
    windowsHide: true,
    env: {
      ...process.env,
      ATRIUM_QA_BACKEND_JSON: JSON.stringify({ worker_name: 'qa-guard', atrium_bin: mockAtrium }),
      ATRIUM_QA_TIMEOUT_SEC: '2',
      ATRIUM_QA_POLL_MS: '30',
      MOCK_AGY_MODE: 'bad_json',
    },
  });
  assert.equal(aBad.status, 12);

  // 7. Windows .cmd 래퍼에서 공백·쉼표·괄호 인자가 쪼개지지 않는지 검증
  if (process.platform === 'win32') {
    const argCapturePath = path.join(baseDir, 'captured-args.json');
    const captureScript = writeFileRel(
      baseDir,
      'capture-args.mjs',
      `
import fs from 'node:fs';
fs.writeFileSync(${JSON.stringify(argCapturePath)}, JSON.stringify(process.argv.slice(2)));
process.stdout.write(JSON.stringify({
  schema_version: '1.0',
  round: 1,
  reviewed_commit_sha: process.env.MOCK_SHA,
  verdict: 'PASS',
  summary: 'cmd wrapper ok',
  blocking_findings: [],
}));
`,
    );
    const cmdWrapper = writeFileRel(
      baseDir,
      'mock-cli.cmd',
      `@echo off\r\n"${process.execPath}" "${captureScript}" %*\r\n`,
    );
    fs.rmSync(bundle.verdict_path, { force: true });
    const cCmd = spawnSync(process.execPath, [ADAPTER_CLAUDE, '--bundle', bundle.bundle_dir], {
      encoding: 'utf8',
      windowsHide: true,
      env: {
        ...process.env,
        ATRIUM_QA_BACKEND_JSON: JSON.stringify({
          command: cmdWrapper,
          cli_args: ['-p', '--allowedTools', 'Read,Grep,Glob', '공백 및 (rename) 테스트'],
        }),
        ATRIUM_QA_TIMEOUT_SEC: '5',
        MOCK_SHA: headSha,
      },
    });
    assert.equal(cCmd.status, 0, cCmd.stderr);
    const captured = JSON.parse(fs.readFileSync(argCapturePath, 'utf8'));
    assert.deepEqual(captured, ['-p', '--allowedTools', 'Read,Grep,Glob', '공백 및 (rename) 테스트']);
  }
});
