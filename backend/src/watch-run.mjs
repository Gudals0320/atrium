// P433 조건 예약(schedules.mjs spec.when)의 확인 명령 실행기. 판 백엔드의 자식 프로세스로 한 번 돌리고 종료 코드·출력 끝을 돌려준다.
// - 환경: cleanEnv(판·Claude Code 세션 변수 ATRIUM_*·CLAUDE_CODE_* 등과 proc-env.mjs envDenyList 비밀을 뺀 것). 판 토큰·열쇠가 없다.
//   에이전트가 자기 셸로 할 수 있는 것 이상을 주지 않는다(같은 사용자, 같은 폴더).
// - 폴더: 받은 cwd(대상 세션의 지금 폴더). 없거나 사라졌으면 홈 폴더.
// - 셸: bash(기본. Windows는 Git Bash를 찾고, 못 찾으면 powershell로 돌리고 결과에 shell을 적는다), powershell, cmd.
//   powershell은 종료 코드 0이어도 마지막 결과가 $false면 안 맞음이다(powershellCheck).
// - 시간 상한을 넘으면 프로세스 트리를 끈다(Windows taskkill /T /F, 그 밖 프로세스 묶음 SIGKILL). 출력은 stdout·stderr를 합쳐 끝 maxOut바이트만 둔다.
// - 창을 띄우지 않는다(windowsHide). 실행기는 makeRunner로 만들어 schedule-board.mjs가 엔진 ctx.runCheck로 넘긴다(시험·다른 실행 자리로 갈아 끼울 수 있다).
import { spawn, execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cleanEnv } from './proc-env.mjs';

// Windows에서 Git Bash(bash.exe)를 찾는다. System32·WindowsApps의 bash.exe(WSL 실행기)는 고르지 않는다. 못 찾으면 null
export function findBash(env = process.env, { exists = fs.existsSync, platform = process.platform } = {}) {
  if (platform !== 'win32') return 'bash';
  const cands = [];
  if (env.CLAUDE_CODE_GIT_BASH_PATH) cands.push(env.CLAUDE_CODE_GIT_BASH_PATH);
  for (const dir of String(env.PATH || env.Path || '').split(';').filter(Boolean)) {
    if (/\\(system32|windowsapps)(\\|$)/i.test(dir)) continue;
    cands.push(path.join(dir, 'bash.exe'));
  }
  for (const root of [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'Programs')].filter(Boolean)) cands.push(path.join(root, 'Git', 'bin', 'bash.exe'));
  for (const c of cands) { try { if (c && exists(c)) return c; } catch {} }
  return null;
}

// send-when 2: PowerShell은 명령이 $false를 돌려줘도 0으로 끝난다(Test-Path 없는파일, Test-Connection -Quiet). 그대로 두면 조건이 안 맞아도 세션을 깨운다.
// 그래서 명령의 마지막 문장이 내놓은 마지막 값이 참거짓 $false면 1로 끝나게 감싼다. 그 밖은 전과 같다: exit N, 오류로 끝난 명령 1, 네이티브 명령의 성공·실패, 값이 없는 명령과 True 0, 글 "False" 0.
// - 명령을 작은따옴표 글로 넘겨 PowerShell이 스스로 문장을 가르고(AST), 마지막 문장만 값을 보며 흘려보낸다. 앞 문장이 흘린 $false와 그 안의 return·exit는 전과 같다
// - 마지막이 네이티브 명령이면 값을 보지 않는다(파이프로 받으면 PowerShell이 UTF-8 출력을 다시 읽어 한글이 깨진다)
export function powershellCheck(cmd) {
  const lit = "'" + String(cmd).replace(/['\u2018\u2019\u201a\u201b]/g, (c) => c + c) + "'"; // PowerShell은 둥근 작은따옴표도 따옴표로 읽는다
  return [
    '$__c=' + lit,
    '$__a=[scriptblock]::Create($__c).Ast',
    '$__l=if($__a.EndBlock){@($__a.EndBlock.Statements)[-1]}',
    '$__p=if($__l -is [System.Management.Automation.Language.PipelineAst]){$__l.PipelineElements[-1]}',
    '$__n=if($__p -is [System.Management.Automation.Language.CommandAst]){$__p.GetCommandName()}',
    "$__t=if($__n -and (Get-Command $__n -ErrorAction SilentlyContinue).CommandType -eq 'Application'){''}else{' | ForEach-Object { $__v=$_; $_ }'}",
    "if($__l){$__c=$__c.Substring(0,$__l.Extent.StartOffset)+'. {'+$__l.Extent.Text+[char]10+'$__k=$? }'+$__t+$__c.Substring($__l.Extent.EndOffset)}",
    '$__k=$true;$__v=$null',
    '. ([scriptblock]::Create($__c))',
    'exit [int]$(if($__l){-not $__k -or ($__v -is [bool] -and -not $__v)}else{-not $?})',
  ].join(';');
}

// 셸과 명령 → { file, args, shell, verbatim }. bash를 못 찾으면 powershell로
export function shellCommand(shell, cmd, { env = process.env, platform = process.platform, exists } = {}) {
  const win = platform === 'win32';
  if (shell === 'cmd' && win) return { file: env.ComSpec || 'cmd.exe', args: ['/d', '/s', '/c', '"' + cmd + '"'], shell: 'cmd', verbatim: true };
  if (shell === 'powershell' || (shell === 'cmd' && !win)) return win ? { file: 'powershell.exe', args: ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', powershellCheck(cmd)], shell: 'powershell' } : { file: 'pwsh', args: ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', powershellCheck(cmd)], shell: 'powershell' };
  const bash = findBash(env, { exists, platform });
  if (bash) return { file: bash, args: ['-c', cmd], shell: 'bash' };
  return shellCommand('powershell', cmd, { env, platform, exists });
}

function killTree(child, platform = process.platform) {
  if (!child || child.pid == null) return;
  if (platform === 'win32') { try { execFile('taskkill', ['/T', '/F', '/PID', String(child.pid)], { windowsHide: true }, () => {}); } catch {} return; }
  try { process.kill(-child.pid, 'SIGKILL'); } catch { try { child.kill('SIGKILL'); } catch {} }
}

// 실행기 하나. o: { env(부모 env, 기본 process.env), maxOut(64KB), platform }. → run({ cmd, shell, timeoutMs, cwd }) → { code, timedOut, error, out, ms, shell }
export function makeRunner({ env = process.env, maxOut = 65536, platform = process.platform, log = null } = {}) {
  return function runCheck({ cmd, shell = 'bash', timeoutMs = 30000, cwd = null } = {}) {
    const t0 = Date.now();
    const sc = shellCommand(shell, cmd, { env, platform });
    let dir = cwd;
    try { if (!dir || !fs.statSync(dir).isDirectory()) dir = os.homedir(); } catch { dir = os.homedir(); }
    return new Promise((resolve) => {
      let out = '', done = false, timedOut = false, child, timer = null, grace = null;
      const finish = (x) => { if (done) return; done = true; clearTimeout(timer); clearTimeout(grace); resolve({ out, ms: Date.now() - t0, shell: sc.shell, timedOut, ...x }); };
      try {
        child = spawn(sc.file, sc.args, { cwd: dir, env: cleanEnv(env), windowsHide: true, windowsVerbatimArguments: !!sc.verbatim, stdio: ['ignore', 'pipe', 'pipe'], detached: platform !== 'win32' });
      } catch (e) { return finish({ code: null, error: e.message }); }
      const take = (b) => { out += b.toString('utf8'); if (out.length > maxOut) out = out.slice(-maxOut); };
      child.stdout.on('data', take); child.stderr.on('data', take);
      child.on('error', (e) => finish({ code: null, error: e.message }));
      child.on('close', (code) => finish({ code: timedOut ? null : code }));
      timer = setTimeout(() => {
        timedOut = true; killTree(child, platform);
        grace = setTimeout(() => finish({ code: null }), 5000); // 끈 뒤에도 close가 오지 않으면(손주가 파이프를 쥔 채) 그냥 끝
      }, Math.max(1, Number(timeoutMs) || 30000));
      if (log) log(`schedule check ${sc.shell} pid ${child.pid}`);
    });
  };
}
