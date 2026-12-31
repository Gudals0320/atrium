// 워크트리 워커 독립 QA — 번들 생성, 판정 검증(verifyVerdict), 수정 지시서 컴파일(compileFixPrompt).
// Context Firewall: done.md는 절대 번들에 복사하지 않는다.
import fs from 'node:fs';
import path from 'node:path';
import { checkCleanWorktree, gitExec, runTier0 } from './tier0.mjs';

export function atomicWriteFile(filePath, content) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${filePath}.tmp.${process.pid}.${Date.now()}`;
  try {
    fs.writeFileSync(tmpPath, content, 'utf8');
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    try { fs.unlinkSync(tmpPath); } catch {}
    throw err;
  }
}

export function atomicWriteJson(filePath, obj) {
  atomicWriteFile(filePath, JSON.stringify(obj, null, 2) + '\n');
}

function readJsonSafe(filePath) {
  try {
    const raw = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
    return { ok: true, data: JSON.parse(raw), error: null };
  } catch (err) {
    return { ok: false, data: null, error: err.message };
  }
}

// 경로 이탈 및 Windows 금지 문자 방지를 위한 안전한 이름 정규화
export function sanitizeSegment(value, label) {
  const s = String(value || '').trim();
  if (!s || /[/\\<>:"|?*]|\.\./.test(s)) {
    throw new Error(`유효하지 않은 ${label}: ${value}`);
  }
  return s;
}

// 워크트리에서 주 체크아웃(공통 .git의 부모 폴더) 경로를 찾는다.
export function resolveMainRepoRoot(worktreeDir) {
  const r = gitExec(worktreeDir, ['rev-parse', '--git-common-dir']);
  if (r.ok && r.stdout.trim()) {
    const commonDir = path.resolve(worktreeDir, r.stdout.trim());
    return path.dirname(commonDir);
  }
  return path.resolve(worktreeDir);
}

// .atrium/qa.json 읽기(워크트리 우선, 없으면 주 체크아웃)
export function loadQaConfig(worktreeDir) {
  const candidates = [
    path.join(worktreeDir, '.atrium', 'qa.json'),
    path.join(resolveMainRepoRoot(worktreeDir), '.atrium', 'qa.json'),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      const parsed = readJsonSafe(p);
      if (!parsed.ok) throw new Error(`qa.json 파싱 실패(${p}): ${parsed.error}`);
      return { config: parsed.data, path: p };
    }
  }
  throw new Error(`.atrium/qa.json을 찾을 수 없음(탐색: ${candidates.join(', ')})`);
}

function loadPromptTemplate(worktreeDir, round) {
  const fileName = round <= 1 ? 'round-1.md' : 'round-2.md';
  const candidates = [
    path.join(worktreeDir, '.atrium', 'qa', 'prompts', fileName),
    path.join(resolveMainRepoRoot(worktreeDir), '.atrium', 'qa', 'prompts', fileName),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return fs.readFileSync(p, 'utf8');
  }
  throw new Error(`QA 프롬프트 템플릿을 찾을 수 없음: ${fileName}`);
}

function buildOutputInstruction(executionMode, verdictPath) {
  const normVerdict = verdictPath.replace(/\\/g, '/');
  if (executionMode === 'keep') {
    return [
      `1. 위 스키마에 맞는 유효한 JSON을 \`${normVerdict}.tmp\`에 작성한 뒤 \`${normVerdict}\`로 원자적 이름 변경(rename)한다.`,
      `2. \`verdict.json\` 저장을 마친 뒤 \`atrium done ok "<verdict> <한 줄 요약>"\`으로 보고하고 턴을 마친다.`,
    ].join('\n');
  }
  return [
    '1. 다른 설명 문구 없이 위 스키마에 맞는 단일 JSON 객체만 stdout으로 출력한다.',
    `2. 어댑터가 출력 JSON을 검증해 \`${normVerdict}.tmp\` → \`${normVerdict}\`로 원자적 저장한다.`,
  ].join('\n');
}

function renderTemplate(template, slots) {
  return template.replace(/\{([a-z0-9_]+)\}/gi, (match, key) => {
    return Object.prototype.hasOwnProperty.call(slots, key) ? String(slots[key]) : match;
  });
}

// QA 번들(.atrium/records/{worker}-{unit}/qa/round-{n}/) 생성
export function prepareBundle({
  worktreeDir,
  targetBranch = 'dev',
  worker,
  unit,
  round = 1,
  briefPath = null,
  briefText = null,
  backendName = null,
  checks = null,
  recordsRoot = null,
  priorBundleDir = null,
  forceQa = false,
  noQa = false,
}) {
  if (!worktreeDir) throw new Error('worktreeDir가 필요하다');
  const absWorktree = path.resolve(worktreeDir);
  const safeWorker = sanitizeSegment(worker, 'worker');
  const safeUnit = sanitizeSegment(unit, 'unit');
  const roundNum = Number(round);
  if (!Number.isInteger(roundNum) || roundNum < 1) {
    throw new Error(`유효하지 않은 round: ${round}`);
  }

  const { config: qaConfig } = loadQaConfig(absWorktree);
  const selectedBackendName = backendName || qaConfig.default_backend;
  const backendCfg = qaConfig.backends?.[selectedBackendName];
  if (!backendCfg) {
    throw new Error(`qa.json에 정의되지 않은 백엔드: ${selectedBackendName}`);
  }

  const tier0 = runTier0({ worktreeDir: absWorktree, targetBranch, config: qaConfig, forceQa, noQa });
  const mainRepoRoot = resolveMainRepoRoot(absWorktree);
  const baseRecordsRoot = recordsRoot ? path.resolve(recordsRoot) : path.join(mainRepoRoot, '.atrium', 'records');
  const qaRootDir = path.join(baseRecordsRoot, `${safeWorker}-${safeUnit}`, 'qa');
  const bundleDir = path.join(qaRootDir, `round-${roundNum}`);
  fs.mkdirSync(bundleDir, { recursive: true });

  // Context Firewall: done.md는 절대 번들에 복사하지 않는다.
  let finalBrief = '';
  if (briefPath) {
    const base = path.basename(briefPath).toLowerCase();
    if (base === 'done.md') {
      throw new Error('Context Firewall 위반: done.md는 QA 번들의 brief.md로 복사할 수 없다');
    }
    finalBrief = fs.readFileSync(path.resolve(briefPath), 'utf8');
  } else if (typeof briefText === 'string') {
    finalBrief = briefText;
  } else {
    finalBrief = '(지시서 원문이 제공되지 않음)\n';
  }
  atomicWriteFile(path.join(bundleDir, 'brief.md'), finalBrief);

  // checks.json 기록
  let checksObj = { checks_provided: false };
  if (typeof checks === 'string') {
    const loaded = readJsonSafe(path.resolve(checks));
    if (!loaded.ok) throw new Error(`checks.json 파싱 실패: ${loaded.error}`);
    checksObj = loaded.data;
  } else if (checks && typeof checks === 'object') {
    checksObj = checks;
  }
  atomicWriteJson(path.join(bundleDir, 'checks.json'), checksObj);
  atomicWriteJson(path.join(bundleDir, 'diff_stats.json'), tier0.diff_stats);

  // changes.patch (base...head)
  let changesPatch = '';
  if (tier0.base_sha && tier0.head_sha) {
    const diffRes = gitExec(absWorktree, ['diff', '--no-color', '--no-ext-diff', `${tier0.base_sha}...${tier0.head_sha}`]);
    if (diffRes.ok) changesPatch = diffRes.stdout;
  }
  atomicWriteFile(path.join(bundleDir, 'changes.patch'), changesPatch);

  // 2라운드 이상: prior_findings.json + incremental.patch
  let priorCommitSha = null;
  if (roundNum >= 2) {
    const prevDir = priorBundleDir ? path.resolve(priorBundleDir) : path.join(qaRootDir, `round-${roundNum - 1}`);
    const prevMetaRes = readJsonSafe(path.join(prevDir, 'meta.json'));
    const prevVerdictRes = readJsonSafe(path.join(prevDir, 'verdict.json'));
    priorCommitSha = prevVerdictRes.data?.reviewed_commit_sha || prevMetaRes.data?.head_sha || null;

    const priorFindings = {
      prior_round: roundNum - 1,
      prior_commit_sha: priorCommitSha,
      prior_verdict: prevVerdictRes.data?.verdict || null,
      blocking_findings: Array.isArray(prevVerdictRes.data?.blocking_findings) ? prevVerdictRes.data.blocking_findings : [],
      spec_ambiguity: Array.isArray(prevVerdictRes.data?.spec_ambiguity) ? prevVerdictRes.data.spec_ambiguity : [],
    };
    atomicWriteJson(path.join(bundleDir, 'prior_findings.json'), priorFindings);

    let incrementalPatch = '';
    if (priorCommitSha && tier0.head_sha) {
      const incRes = gitExec(absWorktree, ['diff', '--no-color', '--no-ext-diff', `${priorCommitSha}..${tier0.head_sha}`]);
      if (incRes.ok) incrementalPatch = incRes.stdout;
    }
    atomicWriteFile(path.join(bundleDir, 'incremental.patch'), incrementalPatch);
  }

  const meta = {
    schema_version: '1.0',
    worker: safeWorker,
    unit: safeUnit,
    round: roundNum,
    backend: selectedBackendName,
    execution_mode: backendCfg.execution_mode || 'ephemeral',
    worktree_path: absWorktree,
    target_branch: targetBranch,
    target_sha: tier0.target_sha,
    base_sha: tier0.base_sha,
    head_sha: tier0.head_sha,
    prior_commit_sha: priorCommitSha,
    tier0: {
      ok: tier0.ok,
      worktree_clean: tier0.worktree_clean,
      merge_clean: tier0.merge_clean,
      decision: tier0.decision,
      reasons: tier0.reasons,
      test_weakening: tier0.test_weakening,
    },
    created_at: new Date().toISOString(),
  };
  atomicWriteJson(path.join(bundleDir, 'meta.json'), meta);

  const verdictPath = path.join(bundleDir, 'verdict.json');
  const template = loadPromptTemplate(absWorktree, roundNum);
  const promptText = renderTemplate(template, {
    bundle_dir: bundleDir.replace(/\\/g, '/'),
    readonly_worktree_path: absWorktree.replace(/\\/g, '/'),
    target_branch: targetBranch,
    reviewed_commit_sha: tier0.head_sha || '',
    round: roundNum,
    worker: safeWorker,
    unit: safeUnit,
    verdict_path: verdictPath.replace(/\\/g, '/'),
    output_instruction: buildOutputInstruction(meta.execution_mode, verdictPath),
  });
  const promptPath = path.join(bundleDir, 'prompt.md');
  atomicWriteFile(promptPath, promptText);

  return {
    bundle_dir: bundleDir,
    prompt_path: promptPath,
    verdict_path: verdictPath,
    backend_name: selectedBackendName,
    backend: backendCfg,
    decision: tier0.decision,
    reasons: tier0.reasons,
    tier0,
    meta,
  };
}

// verdict.json 검증 및 워크트리 무오염·HEAD 일치 확인
export function verifyVerdict(bundleDir, { saveOnError = false, writeErrorVerdict = false } = {}) {
  const shouldSave = Boolean(saveOnError || writeErrorVerdict);
  const absBundle = path.resolve(bundleDir);
  const metaRes = readJsonSafe(path.join(absBundle, 'meta.json'));
  if (!metaRes.ok || !metaRes.data) {
    return { ok: false, verdict: 'ERROR', error_code: 'META_MISSING', errors: [`meta.json 읽기 실패: ${metaRes.error}`], data: null };
  }
  const meta = metaRes.data;
  const verdictPath = path.join(absBundle, 'verdict.json');

  const fail = (errorCode, errors, extra = {}) => {
    const errPayload = {
      schema_version: '1.0',
      round: meta.round,
      reviewed_commit_sha: meta.head_sha || '',
      verdict: 'ERROR',
      error_code: errorCode,
      summary: errors.join('; '),
      errors,
      blocking_findings: [],
      ...extra,
    };
    if (shouldSave) {
      atomicWriteJson(verdictPath, errPayload);
    }
    return { ok: false, verdict: 'ERROR', error_code: errorCode, errors, data: errPayload };
  };

  // 1. 워크트리 오염 확인(읽기 전용 계약 위반 시 WORKTREE_CONTAMINATED ERROR 합성)
  if (meta.worktree_path) {
    const clean = checkCleanWorktree(meta.worktree_path);
    if (!clean.clean) {
      const dirtyList = clean.entries.map((e) => `${e.code} ${e.path}`).join(', ');
      return fail('WORKTREE_CONTAMINATED', [`QA 실행 중 워크트리가 오염됨: ${dirtyList || clean.error}`], {
        dirty_entries: clean.entries,
      });
    }
    // 2. 워크트리 HEAD 커밋 SHA 일치 확인
    const headRes = gitExec(meta.worktree_path, ['rev-parse', '--verify', 'HEAD']);
    const liveHead = headRes.ok ? headRes.stdout.trim() : null;
    if (!liveHead || (meta.head_sha && liveHead !== meta.head_sha)) {
      return fail('HEAD_MISMATCH', [`워크트리 HEAD(${liveHead || 'unknown'})가 번들 기준(${meta.head_sha})과 다름`]);
    }
  }

  // 3. verdict.json 존재 및 파싱
  if (!fs.existsSync(verdictPath)) {
    return fail('VERDICT_MISSING', ['verdict.json 파일이 존재하지 않음']);
  }
  const vRes = readJsonSafe(verdictPath);
  if (!vRes.ok || !vRes.data || typeof vRes.data !== 'object' || Array.isArray(vRes.data)) {
    return fail('INVALID_VERDICT_JSON', [`verdict.json 파싱 실패: ${vRes.error || '객체가 아님'}`]);
  }
  const v = vRes.data;

  // 4. 필수 필드 및 커밋 SHA 일치 검증
  const errors = [];
  if (typeof v.schema_version !== 'string' || !v.schema_version.trim()) errors.push('schema_version 누락');
  if (typeof v.round !== 'number' || v.round !== meta.round) errors.push(`round 불일치(기대 ${meta.round}, 실제 ${v.round})`);
  if (typeof v.reviewed_commit_sha !== 'string' || !v.reviewed_commit_sha.trim()) {
    errors.push('reviewed_commit_sha 누락');
  } else if (meta.head_sha && v.reviewed_commit_sha !== meta.head_sha) {
    return fail('COMMIT_SHA_MISMATCH', [`reviewed_commit_sha(${v.reviewed_commit_sha})가 대상 커밋(${meta.head_sha})과 불일치`]);
  }
  if (v.verdict === 'ERROR') {
    return { ok: false, verdict: 'ERROR', error_code: v.error_code || 'VERDICT_ERROR', errors: Array.isArray(v.errors) ? v.errors : [v.summary || 'ERROR 판정'], data: v };
  }
  if (v.verdict !== 'PASS' && v.verdict !== 'FAIL') {
    errors.push(`verdict 값이 PASS|FAIL이 아님: ${v.verdict}`);
  }
  if (typeof v.summary !== 'string' || !v.summary.trim()) errors.push('summary 누락');
  if (!Array.isArray(v.blocking_findings)) {
    errors.push('blocking_findings 배열 누락');
  } else if (v.verdict === 'PASS' && v.blocking_findings.length > 0) {
    errors.push('PASS 판정인데 blocking_findings가 비어 있지 않음');
  } else if (v.verdict === 'FAIL') {
    if (v.blocking_findings.length === 0) {
      errors.push('FAIL 판정인데 blocking_findings가 비어 있음');
    } else {
      v.blocking_findings.forEach((f, idx) => {
        for (const key of ['file', 'line_range', 'evidence', 'required_fix']) {
          if (typeof f?.[key] !== 'string' || !f[key].trim()) {
            errors.push(`blocking_findings[${idx}].${key} 누락`);
          }
        }
      });
    }
  }
  if (meta.round >= 2) {
    if (!Array.isArray(v.prior_findings_resolution)) {
      errors.push('2라운드 verdict에 prior_findings_resolution 배열 누락');
    } else {
      const validStatuses = new Set(['resolved', 'unresolved', 'regressed']);
      v.prior_findings_resolution.forEach((r, idx) => {
        if (!validStatuses.has(r?.status)) {
          errors.push(`prior_findings_resolution[${idx}].status 오류: ${r?.status}`);
        } else if (v.verdict === 'PASS' && r.status !== 'resolved') {
          errors.push(`PASS 판정인데 prior_findings_resolution[${idx}]가 미해소(${r.status})`);
        }
      });
    }
  }

  if (errors.length > 0) {
    return fail('SCHEMA_INVALID', errors);
  }
  return { ok: true, verdict: v.verdict, error_code: null, errors: [], data: v };
}

// FAIL 판정에서 blocking_findings만 뽑아 짧은 수정 지시서를 생성한다.
export function compileFixPrompt(bundleDir) {
  const absBundle = path.resolve(bundleDir);
  const metaRes = readJsonSafe(path.join(absBundle, 'meta.json'));
  const vRes = readJsonSafe(path.join(absBundle, 'verdict.json'));
  if (!vRes.ok || !vRes.data) {
    throw new Error(`verdict.json을 읽을 수 없음: ${vRes.error}`);
  }
  const v = vRes.data;
  const findings = Array.isArray(v.blocking_findings) ? v.blocking_findings : [];
  if (findings.length === 0) {
    throw new Error('blocking_findings가 없어 수정 지시서를 생성할 수 없음');
  }

  const round = metaRes.data?.round ?? v.round ?? 1;
  const commit = (v.reviewed_commit_sha || metaRes.data?.head_sha || '').slice(0, 8);
  const lines = [
    `[QA ${round}라운드 수정 요청 — 커밋 ${commit}]`,
    '',
    '독립 QA 검토에서 확인된 차단 결함만 최소 범위로 수정한다(지적 밖 코드 불필요한 변경 금지).',
    '',
  ];

  findings.forEach((f, idx) => {
    const id = f.id || `F${idx + 1}`;
    const sev = f.severity ? `[${f.severity}] ` : '';
    const cat = f.category ? `(${f.category}) ` : '';
    lines.push(`${idx + 1}. ${id} ${sev}${cat}${f.title || '차단 결함'}`);
    lines.push(`   - 위치: ${f.file} ${f.line_range}`);
    lines.push(`   - 근거: ${f.evidence}`);
    lines.push(`   - 필수 수정: ${f.required_fix}`);
  });

  lines.push('');
  lines.push('수정 완료 후 절차:');
  lines.push('1. 관련 시험을 실행해 통과를 확인한다.');
  lines.push('2. 변경 사항을 커밋하고 작업 트리가 깨끗한지 확인한다.');
  lines.push('3. `atrium done ok "<수정 요약 및 돌린 시험 결과>"`로 다시 보고한다.');
  return lines.join('\n') + '\n';
}
