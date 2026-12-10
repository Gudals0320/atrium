// k7: atrium know --for 인자를 판에 보낼 꼴로 바꾼다(에이전트 CLI atrium-child.mjs와 사람 CLI atrium.mjs가 같이 쓴다).
// 지금 폴더 기준으로 있는 경로는 이 기계의 git 뿌리(git rev-parse --show-toplevel) 기준 상대 경로(슬래시)로 보낸다.
//   예전에는 이 기계의 절대 경로로 부풀려 보냈는데, 원격 리눅스 워커(--machine)의 /home/... 경로는 Windows 판이 저장소 상대로 바꾸지 못해
//   모든 글로브 대조가 빗나갔다(검수 결함 2). 상대 경로는 판이 그대로 쓴다(know-core.mjs relTarget은 절대 경로만 바꾼다).
// 없는 경로·주제어, git 뿌리 밖, git이 아닌 폴더면 원문 그대로 보낸다. 여러 --for는 하나의 배열로 평탄화한다.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

// 이 폴더의 git 뿌리(없으면 null)
export function gitTopOf(cwd) {
  try { return String(execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd, encoding: 'utf8', windowsHide: true, timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] })).trim() || null; } catch { return null; }
}
// list: 인자들(배열·문자열이 섞여도 된다). o: { cwd, pathMod, exists, gitTop } — 시험이 리눅스 경로를 흉내 낼 때만 바꾼다
export function forTargets(list, o = {}) {
  const pm = o.pathMod || path;
  const cwd = o.cwd || process.cwd();
  const exists = o.exists || ((p) => fs.existsSync(p));
  let top;
  const topOf = () => (top === undefined ? (top = (o.gitTop || gitTopOf)(cwd)) : top);
  return [].concat(...[].concat(list ?? []).map((x) => [].concat(x))).filter((t) => t != null && typeof t !== 'boolean' && String(t).trim()).map((t) => {
    const s = String(t);
    try {
      if (!/[\\/.]/.test(s)) return s;
      const abs = pm.resolve(cwd, s);
      if (!exists(abs)) return s;
      const root = topOf();
      if (!root) return s;
      const rel = pm.relative(pm.resolve(root), abs);
      if (rel.startsWith('..') || pm.isAbsolute(rel)) return s;
      const out = rel.split(pm.sep).join('/');
      return (out || '.') + (/[\\/]$/.test(s) && out ? '/' : '');
    } catch { return s; }
  });
}
