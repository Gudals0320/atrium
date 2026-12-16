// k16: 워커 착지(atrium land)의 git 일. 판이 아니라 그 명령을 친 셸(워커 또는 검토한 부모)에서 돈다.
// 판은 git을 읽기만 하고 git 일은 에이전트가 한다(BRIEF "합치기"): 이 파일은 bin/atrium-child.mjs가 부른다.
// 하는 일(landGit):
//   1. 브랜치의 작업 트리가 깨끗한가(커밋 안 한 변경이 있으면 거절 dirty).
//   2. 대상 브랜치 끝이 브랜치 끝의 조상인가(아니면 거절 behind: 대상이 앞서 갔다. 다시 합치고 시험한다).
//   3. 대상 브랜치를 쥔 체크아웃(holder)에서 git merge --ff-only <끝 커밋>. 어디에도 체크아웃돼 있지 않으면 ref만 옮긴다(update-ref, 옛 값 확인).
//      ff-only라서 합친 뒤의 트리가 곧 워커가 시험한 트리다.
//   4. push를 켰으면 대상 브랜치를 올린다(pre-push hook이 돈다). 실패해도 로컬 착지는 된 상태로 돌려준다.
// 실패 코드: dirty, no_branch, no_target, behind, holder_dirty(쥔 체크아웃에 겹치는 미커밋 파일), locked(index.lock 등: 동시에 둘이 착지),
//   holder_moved(계획 뒤 쥔 체크아웃이 대상 브랜치·그 끝 커밋에 있지 않다: 아무것도 옮기지 않는다, 감사 B08), ff_failed, ref_failed
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

export const LAND_GIT_TIMEOUT_MS = 120_000; // push는 pre-push hook(공개 검사)을 돌린다

// raw: 출력을 다듬지 않는다(status --porcelain의 첫 칸 공백이 trim에 먹히면 경로가 한 글자 밀린다)
export function runGit(cwd, args, { timeout = LAND_GIT_TIMEOUT_MS, raw = false } = {}) {
  const r = spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8', windowsHide: true, timeout, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
  const out = String(r.stdout || '');
  return { ok: r.status === 0, code: r.status, out: raw ? out : out.trim(), err: String(r.stderr || '').trim() || (r.error ? String(r.error.message) : '') };
}

// git 오류 글 → 실패 코드
export function landErrorCode(err, fallback) {
  const s = String(err || '');
  if (/index\.lock|\.lock'?: File exists|Unable to create .*\.lock|cannot lock ref/i.test(s)) return 'locked';
  if (/would be overwritten by merge|untracked working tree files would be overwritten|Please commit your changes or stash them/i.test(s)) return 'holder_dirty';
  return fallback;
}
// 깨끗한지는 파일마다 본다(감사 B01): 사용자 설정(status.showUntrackedFiles=no)이 추적 안 한 파일을 숨겨도 -uall이 이긴다.
//   -z라 경로는 따옴표·이스케이프 없이 그대로 온다. 착지(land-git)·치우기(land.mjs clean)·주인 없는 워크트리(wt-orphans) 모두 이 인자로 본다
export const STATUS_ARGS = ['-c', 'core.quotepath=false', 'status', '--porcelain', '-uall', '-z'];
// status --porcelain -z 출력 → [{ xy, path, orig }](이름 바꾸기·복사는 다음 칸이 옛 경로)
export function parseStatusZ(out) {
  const parts = String(out || '').split('\0'), list = [];
  for (let i = 0; i < parts.length; i++) {
    const e = parts[i]; if (!e || e.length < 4) continue;
    const x = { xy: e.slice(0, 2), path: e.slice(3), orig: null };
    if (/^[RC]/.test(x.xy)) x.orig = parts[++i] || null;
    list.push(x);
  }
  return list;
}
// 판이 워크트리에 쓰는 런타임은 추적하지 않은 채 남는다: 깨끗한지 볼 때 빼고 본다(k16 실시험).
//   런타임은 판이 쓴 꼴의 .atrium/.gitignore(주석과 /<런타임 폴더>/ 줄만, doc-check.mjs ensureAtriumDir)와 진행 메모(.atrium/progress/*.md)뿐이다(감사 B02).
//   그 밖의 추적 안 한 파일은 .atrium/ 안이든 밖이든 막는다(git add를 잊은 새 파일·새 정본이 착지에서 빠지거나 치우기에 지워지지 않게).
//   런타임 폴더 이름은 doc-check.mjs RUNTIME_DIRS와 같다(이 파일은 하네스 bin이 부르므로 doc-check를 끌어오지 않는다)
const RUNTIME_DIRS = ['records', 'briefs', 'progress', 'merge', 'private'];
export const MEMO_RE = /^\.atrium\/progress\/[^/]+\.md$/;
export function boardIgnoreText(text) {
  return String(text || '').replace(/\r\n/g, '\n').split('\n').map((l) => l.trim()).filter(Boolean).every((l) => l.startsWith('#') || RUNTIME_DIRS.some((d) => l === '/' + d + '/'));
}
// 이 status 항목이 판 런타임인가. cwd: 그 작업 트리(.gitignore 내용을 읽는다)
export function isBoardRuntime(e, cwd) {
  if (!e || e.xy !== '??') return false;
  if (MEMO_RE.test(e.path)) return true;
  if (e.path !== '.atrium/.gitignore') return false;
  try { return boardIgnoreText(fs.readFileSync(path.join(cwd, e.path), 'utf8')); } catch { return false; }
}
export const dirtyEntries = (entries, cwd) => (entries || []).filter((e) => !isBoardRuntime(e, cwd));
// 실패 글에서 겹치는 파일 이름(탭으로 들여 쓴 줄)
export const overlapFiles = (err) => String(err || '').split(/\r?\n/).filter((l) => /^\t/.test(l)).map((l) => l.trim()).slice(0, 20);

// → { ok, code?, tip, from, moved, holder, pushed, pushError, err, files }
export function landGit({ cwd, branch, target, holder = null, push = false, git = runGit }) {
  const fail = (code, extra = {}) => ({ ok: false, code, branch, target, holder, ...extra });
  const st = git(cwd, STATUS_ARGS, { raw: true });
  if (!st.ok) return fail('no_branch', { err: st.err });
  const dirty = dirtyEntries(parseStatusZ(st.out), cwd);
  if (dirty.length) return fail('dirty', { files: dirty.slice(0, 20).map((e) => e.path) });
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
      // 감사 B08: 계획을 받은 뒤 쥔 체크아웃이 다른 브랜치로 옮겼으면 거기서 ff 하면 엉뚱한 브랜치가 전진한다. 바로 앞에서 다시 본다
      const hb = git(holder, ['symbolic-ref', '-q', 'HEAD']);
      const hh = git(holder, ['rev-parse', '--verify', '--quiet', 'HEAD']);
      if (!hb.ok || hb.out !== 'refs/heads/' + target || !hh.ok || hh.out !== from) return fail('holder_moved', { tip, from, err: 'holder HEAD is ' + (hb.out || 'detached') + ' at ' + (hh.out || '?') });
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
