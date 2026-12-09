// k16: 워커 착지(atrium land)의 git 일. 판이 아니라 그 명령을 친 셸(워커 또는 검토한 부모)에서 돈다.
// 판은 git을 읽기만 하고 git 일은 에이전트가 한다(BRIEF "합치기"): 이 파일은 bin/atrium-child.mjs가 부른다.
// 하는 일(landGit):
//   1. 브랜치의 작업 트리가 깨끗한가(커밋 안 한 변경이 있으면 거절 dirty).
//   2. 대상 브랜치 끝이 브랜치 끝의 조상인가(아니면 거절 behind: 대상이 앞서 갔다. 다시 합치고 시험한다).
//   3. 대상 브랜치를 쥔 체크아웃(holder)에서 git merge --ff-only <끝 커밋>. 어디에도 체크아웃돼 있지 않으면 ref만 옮긴다(update-ref, 옛 값 확인).
//      ff-only라서 합친 뒤의 트리가 곧 워커가 시험한 트리다.
//   4. push를 켰으면 대상 브랜치를 올린다(pre-push hook이 돈다). 실패해도 로컬 착지는 된 상태로 돌려준다.
// 실패 코드: dirty, no_branch, no_target, behind, holder_dirty(쥔 체크아웃에 겹치는 미커밋 파일), locked(index.lock 등: 동시에 둘이 착지), ff_failed, ref_failed
import { spawnSync } from 'node:child_process';

export const LAND_GIT_TIMEOUT_MS = 120_000; // push는 pre-push hook(공개 검사)을 돌린다

export function runGit(cwd, args, { timeout = LAND_GIT_TIMEOUT_MS } = {}) {
  const r = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8', windowsHide: true, timeout, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
  return { ok: r.status === 0, code: r.status, out: String(r.stdout || '').trim(), err: String(r.stderr || '').trim() || (r.error ? String(r.error.message) : '') };
}

// git 오류 글 → 실패 코드
export function landErrorCode(err, fallback) {
  const s = String(err || '');
  if (/index\.lock|\.lock'?: File exists|Unable to create .*\.lock|cannot lock ref/i.test(s)) return 'locked';
  if (/would be overwritten by merge|untracked working tree files would be overwritten|Please commit your changes or stash them/i.test(s)) return 'holder_dirty';
  return fallback;
}
// 판이 워크트리에 쓰는 런타임(.atrium/.gitignore, 진행 메모 .atrium/progress/)은 추적하지 않은 채 남는다: 깨끗한지 볼 때 빼고 본다(k16 실시험).
//   .atrium/ 밖의 추적 안 한 파일은 그대로 막는다(git add를 잊은 새 파일이 착지에서 빠지지 않게).
export const BOARD_RUNTIME = /^\?\? "?\.atrium\//;
export const dirtyLines = (out) => String(out || '').split(/\r?\n/).filter((l) => l.trim() && !BOARD_RUNTIME.test(l));
// 실패 글에서 겹치는 파일 이름(탭으로 들여 쓴 줄)
export const overlapFiles = (err) => String(err || '').split(/\r?\n/).filter((l) => /^\t/.test(l)).map((l) => l.trim()).slice(0, 20);

// → { ok, code?, tip, from, moved, holder, pushed, pushError, err, files }
export function landGit({ cwd, branch, target, holder = null, push = false, git = runGit }) {
  const fail = (code, extra = {}) => ({ ok: false, code, branch, target, holder, ...extra });
  const st = git(cwd, ['status', '--porcelain']);
  if (!st.ok) return fail('no_branch', { err: st.err });
  const dirty = dirtyLines(st.out);
  if (dirty.length) return fail('dirty', { files: dirty.slice(0, 20).map((l) => l.slice(3)) });
  const tipR = git(cwd, ['rev-parse', '--verify', '--quiet', 'refs/heads/' + branch + '^{commit}']);
  if (!tipR.ok || !tipR.out) return fail('no_branch', { err: tipR.err });
  const tip = tipR.out;
  const fromR = git(cwd, ['rev-parse', '--verify', '--quiet', 'refs/heads/' + target + '^{commit}']);
  if (!fromR.ok || !fromR.out) return fail('no_target', { tip });
  const from = fromR.out;
  if (from !== tip) {
    const anc = git(cwd, ['merge-base', '--is-ancestor', from, tip]);
    if (!anc.ok) return fail('behind', { tip, from });
  }
  let moved = false;
  if (from !== tip) {
    if (holder) {
      const m = git(holder, ['merge', '--ff-only', tip]);
      if (!m.ok) { const code = landErrorCode(m.err + '\n' + m.out, 'ff_failed'); return fail(code, { tip, from, err: m.err || m.out, files: overlapFiles(m.err) }); }
    } else {
      const u = git(cwd, ['update-ref', '-m', 'atrium land ' + branch, 'refs/heads/' + target, tip, from]);
      if (!u.ok) return fail(landErrorCode(u.err, 'ref_failed'), { tip, from, err: u.err });
    }
    moved = true;
  }
  const now = git(cwd, ['rev-parse', '--verify', '--quiet', 'refs/heads/' + target + '^{commit}']);
  if (!now.ok || now.out !== tip) return fail('ff_failed', { tip, from, err: 'target is ' + (now.out || '?') + ' after the merge, not ' + tip });
  const out = { ok: true, branch, target, holder, tip, from, moved, pushed: false, pushError: null };
  if (push) {
    const up = git(cwd, ['rev-parse', '--abbrev-ref', target + '@{upstream}']);
    const remote = up.ok && up.out.includes('/') ? up.out.split('/')[0] : 'origin';
    const p = git(holder || cwd, ['push', remote, 'refs/heads/' + target + ':refs/heads/' + target]);
    if (p.ok) out.pushed = remote; else out.pushError = (p.err || p.out || 'push failed').split(/\r?\n/).slice(-6).join('\n');
  }
  return out;
}
