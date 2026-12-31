// P447: 판이 원격 기계에 거는 ssh. 연결은 늘 이 PC가 건다. P449: 원격 → 이 PC 통로(-R)는 판 주 포트가 아니라 그 기계의 앞문(front.mjs)으로만 간다.
// - 사용자의 ssh(OpenSSH)와 ~/.ssh/config를 그대로 쓴다. 판은 키를 만들거나 옮기지 않고, 호스트 키·비밀번호를 대신 받지 않는다(BatchMode=yes:
//   묻는 것이 있으면 ssh가 실패하고, 판은 "터미널에서 ssh <대상>으로 한 번 붙어 확인하라"를 보인다)
// - 판이 띄운 ssh 프로세스는 PID로 쥐고 판이 꺼질 때 끈다(sshProcs)
import { spawn } from 'node:child_process';

export const SSH_OPTS = ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', '-o', 'ServerAliveInterval=15', '-o', 'ServerAliveCountMax=3'];
export const sshProcs = new Map(); // pid → { child, what }

// ssh 오류 글 → 까닭 열쇠
export function sshFailureOf(text = '', code = null) {
  const t = String(text);
  if (/Host key verification failed|REMOTE HOST IDENTIFICATION HAS CHANGED|No (?:ECDSA|ED25519|RSA)? ?host key is known/i.test(t)) return 'hostKey';
  if (/Permission denied|Too many authentication failures|password:|passphrase/i.test(t)) return 'auth';
  if (/Could not resolve hostname|Name or service not known|No such host/i.test(t)) return 'resolve';
  if (/timed out|Connection refused|No route to host|Network is unreachable|Connection reset|Connection closed by|kex_exchange/i.test(t)) return 'unreachable';
  if (code === 127 || /not recognized|ENOENT/i.test(t)) return 'noSsh';
  return 'failed';
}

// 명령 하나를 원격에서 돌린다(셸 줄 하나). input을 주면 stdin으로 넣는다 → { code, out, err, failure }
export function sshRun(target, line, { input = null, timeoutMs = 30000, ssh = 'ssh', spawnImpl = spawn } = {}) {
  return new Promise((resolve) => {
    let child;
    try { child = spawnImpl(ssh, [...SSH_OPTS, '--', target, line], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] }); }
    catch (e) { resolve({ code: null, out: '', err: e.message, failure: 'noSsh' }); return; }
    const out = [], err = [];
    let done = false;
    const finish = (code, extra = '') => {
      if (done) return; done = true; clearTimeout(timer); sshProcs.delete(child.pid);
      const o = Buffer.concat(out).toString('utf8'), e = Buffer.concat(err).toString('utf8') + extra;
      resolve({ code, out: o, err: e, failure: code === 0 ? null : sshFailureOf(e, code) });
    };
    const timer = setTimeout(() => { try { child.kill(); } catch {} finish(null, '\nssh timed out'); }, timeoutMs);
    if (child.pid) sshProcs.set(child.pid, { child, what: 'run' });
    child.stdout.on('data', (d) => out.push(d));
    child.stderr.on('data', (d) => err.push(d));
    child.on('error', (e) => finish(null, e.code === 'ENOENT' ? 'ENOENT ssh' : e.message));
    child.on('close', (code) => finish(code));
    // 일찍 끝남·ENOENT·EPIPE 시 stdin error 이벤트가 처리되지 않아 프로세스가 죽는 것을 막는다
    if (child.stdin) {
      child.stdin.on('error', () => {});
      if (input != null) child.stdin.end(input); else child.stdin.end();
    }
  });
}

// 판이 꺼질 때: 판이 띄운 ssh를 모두 끈다(PID로 쥔 것만)
export function stopAllSsh() {
  let n = 0;
  for (const [pid, p] of sshProcs) { try { p.child.kill(); n++; } catch {} sshProcs.delete(pid); }
  return n;
}

// 연결 시험 겸 원격 정보 읽기. 홈·OS·CPU·agy·hc 버전·로그인 셸 env를 한 번에 읽는다
export const PROBE_MARK = '--atrium-env--';
export function probeLine(dir) {
  // 로그인 셸(~/.profile 등)이 PATH를 늘린 뒤의 env와 agy 자리. 원격의 파일은 읽기만 한다
  const inner = [
    'printf "os=%s\\n" "$(uname -s)"', 'printf "arch=%s\\n" "$(uname -m)"', 'printf "cpus=%s\\n" "$(nproc 2>/dev/null)"',
    'printf "cpu=%s\\n" "$(sed -n \"s/^model name[[:space:]]*: //p\" /proc/cpuinfo 2>/dev/null | head -1)"',
    'printf "home=%s\\n" "$HOME"', 'a=$(command -v agy 2>/dev/null); printf "agy=%s\\n" "$a"', 'g=$(command -v git 2>/dev/null); printf "git=%s\\n" "$g"', // P450: 원격 워크트리는 원격 git이 있어야 한다
    `[ -x "$HOME/${dir}/bin/herdr-core" ] && printf "hc=%s\\n" "$("$HOME/${dir}/bin/herdr-core" --version 2>/dev/null)"`,
    // k11: 원격 AGY 사용자 설정(상태 줄을 쌓을지 정한다, 64KB까지 base64 한 줄). 없으면 줄이 없다
    'f="$HOME/.gemini/antigravity-cli/settings.json"; [ -f "$f" ] && printf "agyset=%s\\n" "$(head -c 65536 "$f" | base64 | tr -d "\\n")"',
    `printf "%s\\n" "${PROBE_MARK}"`, 'env -0',
  ].join('; ');
  return `exec "${'$'}{SHELL:-/bin/sh}" -lc '${inner.replace(/'/g, "'\\''")}'`;
}
export function parseProbe(text) {
  const s = String(text || '');
  const i = s.indexOf(PROBE_MARK);
  const head = i >= 0 ? s.slice(0, i) : s;
  const info = {};
  for (const l of head.split('\n')) { const m = /^([a-z]+)=(.*)$/.exec(l.trim()); if (m) info[m[1]] = m[2].trim(); }
  const env = {};
  if (i >= 0) for (const part of s.slice(i + PROBE_MARK.length).replace(/^\r?\n/, '').split('\0')) { const k = part.indexOf('='); if (k > 0) env[part.slice(0, k)] = part.slice(k + 1); }
  const hcv = /(\d+\.\d+\.\d+[0-9A-Za-z.+-]*)/.exec(info.hc || '');
  return { os: info.os || null, arch: info.arch || null, cpus: Number(info.cpus) || null, cpu: info.cpu || null, home: info.home || null, agy: info.agy || null, git: info.git || null, hcVersion: hcv ? hcv[1] : null, agySettings: info.agyset || null, env };
}
