// P450: 원격 기계 워크트리 하위(atrium child --machine <기계> --worktree <이름>). 코드는 원격 자기 디스크의 클론·워크트리에서 일하고 git으로만 오간다.
// - 길(사람이 받아들인 리드 최종안, 2026-12-06): 연결은 늘 이 PC가 건다. 이 PC가 ssh로 원격 클론(bare)에 기준 커밋을 push하고(refs/atrium/base/<이름>),
//   원격 워커가 done ok로 닫으면 이 PC가 ssh로 결과 브랜치(worktree-<이름>)를 fetch한다(refs/atrium/remote/<기계>/<이름>). 원격은 이 PC에 아무것도 쓰지 않는다
// - 원격 클론은 bare 저장소라 push가 체크아웃된 브랜치에 닿지 않는다. 기본 자리 ~/.atrium-remote/<판 세션>/repos/<저장소 이름>.git, 워크트리는 같은 판 폴더 worktrees/<저장소>/<이름>
// - git 밖 데이터(데이터셋 등)는 원격 워크트리 안에 심볼릭 링크로 건다(예 data → /mnt/desk/<저장소>/data, SMB 읽기 전용 마운트). 링크 자리가 git이 추적하지 않고(.gitignore에 걸리고)
//   비어 있을 때만 만든다. 그렇지 않으면 만들지 않고 까닭을 띄우기 응답에 적는다
// - 원격 git 사용자 이름·메일은 이 PC 저장소 설정 값을 그 클론의 로컬 설정에만 쓴다(값은 표준 입력으로 보낸다. 코드·시험·커밋에 실제 값이 없다)
// - 결과 브랜치는 이 PC 저장소의 착지 워크트리(다른 하네스 --worktree 하위와 같은 자리 childWtDir)로 받아, merger가 지금 길(병합·시험·워크트리 지우기)을 그대로 쓴다.
//   merger가 합친 것을 판이 확인한 뒤에만 원격 워크트리·브랜치·임시 ref를 지운다
// - 원격 세션의 done --record·--brief 파일은 판이 ssh로 읽어 온다. 원격에서 실제 경로(readlink -f)가 세션 폴더 안의 보통 파일일 때만(링크로 ~/.ssh 등을 끌어오지 못하게)
import { execFile } from 'node:child_process';
import path from 'node:path';
import { SSH_OPTS, sshRun } from './ssh.mjs';
import { remoteLayout } from './hc-remote.mjs';
import { remotePath } from './machines.mjs';

const q = (s) => `'${String(s).replace(/'/g, "'\\''")}'`; // sh 작은따옴표
export const slash = (p) => (p == null ? p : String(p).split(path.sep).join('/').replace(/\\/g, '/'));
const lowKey = (p) => slash(p).replace(/\/+$/, '').toLowerCase();

// ---------- 저장소 대응(기계마다, 설정 › 원격 기계 행) ----------
// repos: [{ local: '<이 PC 저장소 뿌리>', clone: '<원격 posix 경로, 비면 기본 자리>', links: [{ path: '<워크트리 안 상대 경로>', target: '<원격 posix 경로>' }] }]
export const LINK_PATH_RE = /^[A-Za-z0-9._][A-Za-z0-9._\/-]{0,199}$/;
export const LINKS_MAX = 20;
export const REPOS_MAX = 50;
export function linkPathOk(p) {
  const s = String(p || '');
  if (!LINK_PATH_RE.test(s) || s.endsWith('/')) return false;
  const parts = s.split('/');
  return !parts.some((x) => x === '' || x === '.' || x === '..' || x === '.git');
}
// 원격 경로 칸: posix 절대 경로나 ~/…(원격 홈은 띄울 때 푼다). 따옴표·줄바꿈·백슬래시 없이
export function remotePathFieldOk(p) {
  const s = String(p || '');
  if (!s || /[\0\r\n\\'"`$]/.test(s)) return false;
  if (!(s.startsWith('/') || s === '~' || s.startsWith('~/'))) return false;
  return !s.split('/').includes('..');
}
export function localRootOk(p) { const s = slash(p || ''); return /^[A-Za-z]:\//.test(s) && !s.split('/').includes('..'); }
export function normRepos(list) {
  const out = [];
  for (const r of Array.isArray(list) ? list : []) {
    if (!r || !localRootOk(r.local)) continue;
    const local = slash(r.local).replace(/\/+$/, '');
    if (out.some((x) => lowKey(x.local) === lowKey(local))) continue;
    const clone = r.clone && remotePathFieldOk(r.clone) ? String(r.clone).replace(/\/+$/, '') : '';
    const links = [];
    for (const l of Array.isArray(r.links) ? r.links : []) {
      if (!l || !linkPathOk(l.path) || !remotePathFieldOk(l.target) || links.some((x) => x.path === l.path)) continue;
      links.push({ path: String(l.path), target: String(l.target).replace(/\/+$/, '') });
      if (links.length >= LINKS_MAX) break;
    }
    out.push({ local, clone, links });
    if (out.length >= REPOS_MAX) break;
  }
  return out;
}
// 이 PC 저장소 뿌리에 맞는 대응(없으면 기본: 기본 클론 자리, 링크 없음)
export function repoMapOf(repos, localRoot) {
  const k = lowKey(localRoot);
  return (repos || []).find((r) => lowKey(r.local) === k) || { local: slash(localRoot).replace(/\/+$/, ''), clone: '', links: [], auto: true };
}
// 원격 이름 조각: 저장소 폴더 이름을 [A-Za-z0-9._-]로
export const repoSlug = (localRoot) => (slash(localRoot).replace(/\/+$/, '').split('/').pop() || 'repo').replace(/[^A-Za-z0-9._-]/g, '_').replace(/^\.+/, '_').slice(0, 64) || 'repo';
// 원격 자리(모두 posix 절대 경로) → { clone, wt, base: 기준 ref, branch }
export function remoteWtPlaces({ home, session, map, name }) {
  const { dir } = remoteLayout(home, session);
  const slug = repoSlug(map.local);
  const clone = map.clone ? remotePath(map.clone, home) : `${dir}/repos/${slug}.git`;
  if (!clone) return null;
  const links = (map.links || []).map((l) => ({ path: l.path, target: remotePath(l.target, home) })).filter((l) => l.target);
  return { clone, wt: `${clone.replace(/\.git$/, '')}-wt/${name}`, baseRef: `refs/atrium/base/${name}`, branch: `worktree-${name}`, links };
}
// git ssh 주소. ssh 대상은 Host 별칭이거나 user@host[:port](machines.mjs sshTargetError가 거른 값)
export const gitUrl = (target, p) => `ssh://${target}${p.startsWith('/') ? '' : '/'}${p}`;
// git이 쓸 ssh: 판의 ssh와 같은 BatchMode 등(호스트 키·비밀번호를 묻지 않는다)
export const gitSshEnv = (ssh = 'ssh') => ({ GIT_SSH_COMMAND: [ssh, ...SSH_OPTS].join(' '), GIT_SSH_VARIANT: 'ssh', GIT_TERMINAL_PROMPT: '0' });
export const fetchedRef = (machine, name) => `refs/atrium/remote/${machine}/${name}`;

// ---------- 원격 sh 스크립트(문자열만 만든다. 값은 모두 q()로 감싼다) ----------
// 클론이 없으면 bare로 만든다
export const ensureCloneLine = (clone) => `set -e; command -v git >/dev/null || { echo "atrium: no git" >&2; exit 41; }; C=${q(clone)}; if [ ! -d "$C" ]; then mkdir -p "$(dirname "$C")"; git init --bare -q "$C"; echo made; else git -C "$C" rev-parse --is-bare-repository >/dev/null || { echo "atrium: not a git repo: $C" >&2; exit 42; }; echo have; fi`;
// 워크트리를 만들고(있으면 같은 브랜치일 때 다시 쓴다), 신원(표준 입력 두 줄)을 클론 로컬 설정에 쓰고, 링크를 건다. 줄마다 결과를 찍는다
export function wtAddLine({ clone, wt, branch, baseRef, links = [] }) {
  const L = [
    'set -e', `C=${q(clone)}`, `W=${q(wt)}`, `B=${q(branch)}`,
    'IFS= read -r N || N=""; IFS= read -r E || E=""',
    '[ -n "$N" ] && git -C "$C" config user.name "$N"; [ -n "$E" ] && git -C "$C" config user.email "$E"',
    'if [ -d "$W" ]; then cur=$(git -C "$W" symbolic-ref --quiet --short HEAD || true); [ "$cur" = "$B" ] || { echo "atrium: $W is on another branch ($cur)" >&2; exit 43; }; echo "wt reused"',
    `elif git -C "$C" rev-parse --verify --quiet "refs/heads/$B" >/dev/null; then mkdir -p "$(dirname "$W")"; git -C "$C" worktree add -q "$W" "$B"; echo "wt add branch"`,
    `else mkdir -p "$(dirname "$W")"; git -C "$C" worktree add -q -b "$B" "$W" ${q(baseRef)}; echo "wt add new"; fi`,
    'cd "$W"',
  ];
  for (const l of links) {
    // 링크 자리: git이 추적하지 않고(ls-files) .gitignore에 걸리고(check-ignore, 폴더 꼴 data/도) 아무것도 없을 때만.
    // 링크(symlink)는 git에게 폴더가 아니라 data/ 꼴 규칙에 걸리지 않는다(커밋 안 한 변경으로 잡히고 git add .에 들어간다). 그러면 판의 클론 info/exclude에 /<경로>를 더한다
    L.push(`P=${q(l.path)}; T=${q(l.target)}; if [ -n "$(git ls-files -- "$P")" ]; then echo "link skip tracked $P"; elif ! git check-ignore -q --no-index -- "$P" && ! git check-ignore -q --no-index -- "$P/"; then echo "link skip notignored $P"; elif [ -e "$P" ] || [ -L "$P" ]; then echo "link skip exists $P"; else mkdir -p "$(dirname "$P")"; ln -s "$T" "$P"; git check-ignore -q -- "$P" || { X=$(git rev-parse --path-format=absolute --git-common-dir)/info/exclude; mkdir -p "$(dirname "$X")"; grep -qxF "/$P" "$X" 2>/dev/null || printf '/%s\n' "$P" >> "$X"; }; if [ -e "$P" ]; then echo "link ok $P"; else echo "link ok-dangling $P"; fi; fi`);
  }
  L.push('printf "tip=%s\\n" "$(git rev-parse HEAD)"');
  return L.join('\n');
}
// 결과 줄 → { reused, links: [{ path, ok, why }], tip }
export function parseWtAdd(out) {
  const links = []; let reused = false, tip = null, how = null;
  for (const l of String(out || '').split('\n').map((x) => x.trim())) {
    let m;
    if ((m = /^wt (reused|add branch|add new)$/.exec(l))) { reused = m[1] === 'reused'; how = m[1]; }
    else if ((m = /^link (ok|ok-dangling|skip) ?(tracked|notignored|exists)? (.+)$/.exec(l))) links.push({ path: m[3], ok: m[1] !== 'skip', dangling: m[1] === 'ok-dangling', why: m[2] || null });
    else if ((m = /^tip=([0-9a-f]{40})$/.exec(l))) tip = m[1];
  }
  return { reused, how, links, tip };
}
// 원격 워크트리 상태 → tip·branch·dirty
export const wtStatusLine = (wt) => `set -e; W=${q(wt)}; [ -d "$W" ] || { echo "atrium: no worktree $W" >&2; exit 44; }; printf "tip=%s\\n" "$(git -C "$W" rev-parse HEAD)"; printf "branch=%s\\n" "$(git -C "$W" symbolic-ref --quiet --short HEAD || true)"; printf "dirty=%s\\n" "$(git -C "$W" status --porcelain | wc -l | tr -d ' ')"`;
export function parseStatus(out) {
  const s = String(out || '');
  const tip = /tip=([0-9a-f]{40})/.exec(s), br = /branch=(\S*)/.exec(s), d = /dirty=(\d+)/.exec(s);
  return { tip: tip ? tip[1] : null, branch: br ? br[1] || null : null, dirty: d ? Number(d[1]) : null };
}
// 치우기: 워크트리(링크 포함, --force), 브랜치, 기준 ref
export const wtRemoveLine = ({ clone, wt, branch, baseRef }) => `C=${q(clone)}; W=${q(wt)}; r=0; if [ -d "$W" ]; then git -C "$C" worktree remove --force "$W" || r=1; fi; git -C "$C" worktree prune || true; git -C "$C" branch -D ${q(branch)} >/dev/null 2>&1 || true; git -C "$C" update-ref -d ${q(baseRef)} || true; [ -d "$W" ] && echo "left $W"; exit $r`;
// 원격 파일 하나 읽기(기록·지시서): 실제 경로가 세션 폴더 안의 보통 파일이고 max 바이트 아래일 때만. base64로 받는다
export const READ_REFUSE = { 3: 'outside', 4: 'notFile', 5: 'tooBig', 6: 'missing' };
export const readFileLine = ({ cwd, file, max }) => `F=${q(file)}; C=$(readlink -f -- ${q(cwd)}) || exit 6; [ -e "$F" ] || exit 6; R=$(readlink -f -- "$F") || exit 6; case "$R" in "$C"/*) ;; *) exit 3;; esac; [ -f "$R" ] || exit 4; n=$(stat -c %s -- "$R"); [ "$n" -le ${Number(max) | 0} ] || exit 5; printf "real=%s\\n" "$R"; base64 -w0 -- "$R"; echo`;

// ---------- 이 PC git ----------
export function gitLocal(args, { cwd = null, env = null, timeout = 120000 } = {}) {
  return new Promise((res) => execFile('git', args, { cwd: cwd || undefined, encoding: 'utf8', windowsHide: true, timeout, maxBuffer: 16 * 1024 * 1024, env: env ? { ...process.env, ...env } : process.env },
    (err, out, errOut) => res({ ok: !err, code: err ? (err.code ?? 1) : 0, out: String(out || ''), err: String(errOut || (err && err.message) || '') })));
}
const clip = (s, n = 300) => { const t = String(s || '').trim(); return t.length > n ? t.slice(-n) : t; };
const fail = (code, message, extra = {}) => Object.assign(new Error(message), { code, ...extra });

// 기준 커밋: 이 PC의 다른 하네스 --worktree 하위(P382 child-worktree.mjs)와 같이 부모 폴더의 HEAD 커밋(작업 트리의 커밋 안 한 변경은 가지 않는다)
export async function baseOf(cwd, git = gitLocal) {
  const r = await git(['-C', cwd, 'rev-parse', '--verify', 'HEAD^{commit}'], { timeout: 10000 });
  const sha = r.ok ? r.out.trim() : '';
  if (!/^[0-9a-f]{40}$/.test(sha)) throw fail('needs_commit', 'no commit to base the remote worktree on');
  const br = await git(['-C', cwd, 'symbolic-ref', '--quiet', '--short', 'HEAD'], { timeout: 10000 });
  return { sha, branch: br.ok ? br.out.trim() || null : null };
}
// 이 PC 저장소 설정의 신원(없으면 빈 값: 원격 git 전역 설정을 따른다)
export async function identityOf(root, git = gitLocal) {
  const [n, e] = await Promise.all([git(['-C', root, 'config', '--get', 'user.name'], { timeout: 10000 }), git(['-C', root, 'config', '--get', 'user.email'], { timeout: 10000 })]);
  const one = (r) => (r.ok ? r.out.split('\n')[0].trim().replace(/[\r\n]/g, '') : '');
  return { name: one(n), email: one(e) };
}

// 원격 워크트리를 판다: 클론 → 기준 push → 워크트리·신원·링크. → { places, base, pushMs, add }
export async function prepareRemoteWt({ target, machine, home, session, map, name, root, cwd, run = sshRun, git = gitLocal, ssh = 'ssh', now = Date.now }) {
  const places = remoteWtPlaces({ home, session, map, name });
  if (!places) throw fail('bad_request', `bad remote clone path: ${map.clone}`);
  const base = await baseOf(cwd, git);
  const c = await run(target, `sh -c ${q(ensureCloneLine(places.clone))}`, { timeoutMs: 60000 });
  if (c.code !== 0) throw fail(c.code === 41 ? 'remote_no_git' : c.failure === 'failed' ? 'remote_git_failed' : c.failure || 'remote_git_failed', `${machine}: remote clone failed: ${clip(c.err || c.out)}`);
  const t0 = now();
  const p = await git(['-C', root, 'push', '--quiet', '--no-verify', gitUrl(target, places.clone), `+${base.sha}:${places.baseRef}`], { env: gitSshEnv(ssh), timeout: 1800000 });
  if (!p.ok) throw fail('push_failed', `${machine}: push of the base to ${places.clone} failed: ${clip(p.err)}`);
  const pushMs = now() - t0;
  const id = await identityOf(root, git);
  const a = await run(target, `sh -c ${q(wtAddLine(places))}`, { input: Buffer.from(`${id.name}\n${id.email}\n`, 'utf8'), timeoutMs: 120000 });
  if (a.code !== 0) throw fail('remote_wt_failed', `${machine}: remote worktree failed: ${clip(a.err || a.out)}`);
  return { places, base, pushMs, add: parseWtAdd(a.out), identity: { name: !!id.name, email: !!id.email } };
}
export async function remoteWtStatus({ target, wt, run = sshRun }) {
  const r = await run(target, `sh -c ${q(wtStatusLine(wt))}`, { timeoutMs: 30000 });
  if (r.code !== 0) throw fail(r.code === 44 ? 'remote_wt_gone' : r.failure || 'remote_git_failed', clip(r.err || r.out));
  return parseStatus(r.out);
}
export async function removeRemoteWt({ target, places, run = sshRun }) {
  const r = await run(target, `sh -c ${q(wtRemoveLine(places))}`, { timeoutMs: 60000 });
  return { ok: r.code === 0, out: clip(r.out), err: clip(r.err) };
}
// 원격 파일 → Buffer. 거절이면 code 'bad_request'와 why
export async function readRemoteFile({ target, cwd, file, max, run = sshRun }) {
  const r = await run(target, `sh -c ${q(readFileLine({ cwd, file, max }))}`, { timeoutMs: 60000 });
  if (r.code !== 0) { const why = READ_REFUSE[r.code] || null; throw fail(why ? 'bad_request' : r.failure || 'failed', why ? `${file}: ${why}` : `${file}: ${clip(r.err)}`, { why: why || 'failed' }); }
  const m = /^real=(.*)\n([A-Za-z0-9+/=]*)\s*$/.exec(r.out);
  if (!m) throw fail('failed', `${file}: unreadable answer`, { why: 'failed' });
  return { real: m[1], data: Buffer.from(m[2], 'base64') };
}

// ---------- 착지(이 PC 저장소로 가져오기) ----------
// 원격 브랜치를 이 PC로 fetch하고 착지 워크트리를 맞춘다. last = 지난 착지({ tip }) | null
//   → { dir, branch, tip, made } | 던짐(code: fetch_failed, branch_taken, landing_dirty, landing_moved, git_failed)
export async function landRemoteWt({ target, machine, name, root, places, dir, last = null, git = gitLocal, ssh = 'ssh', list = null }) {
  const ref = fetchedRef(machine, name);
  const f = await git(['-C', root, 'fetch', '--quiet', '--no-tags', gitUrl(target, places.clone), `+refs/heads/${places.branch}:${ref}`], { env: gitSshEnv(ssh), timeout: 1800000 });
  if (!f.ok) throw fail('fetch_failed', `fetch of ${places.branch} from ${machine} failed: ${clip(f.err)}`);
  const sha = (await git(['-C', root, 'rev-parse', '--verify', ref + '^{commit}'])).out.trim();
  if (!/^[0-9a-f]{40}$/.test(sha)) throw fail('fetch_failed', `fetched ref ${ref} is missing`);
  const branch = places.branch;
  const wl = list || (await git(['-C', root, 'worktree', 'list', '--porcelain'])).out;
  const hit = parseWt(wl).find((w) => w.branch === branch);
  if (!hit) {
    const has = await git(['-C', root, 'rev-parse', '--verify', '--quiet', 'refs/heads/' + branch]);
    if (has.ok && has.out.trim()) {
      const cur = has.out.trim();
      if (!last || (cur !== last.tip && cur !== sha)) throw fail('branch_taken', `local branch ${branch} already exists and is not the board's landing`);
      const fr = await git(['-C', root, 'branch', '-f', branch, sha]);
      if (!fr.ok) throw fail('git_failed', clip(fr.err));
    } else {
      const nb = await git(['-C', root, 'branch', branch, sha]);
      if (!nb.ok) throw fail('git_failed', clip(nb.err));
    }
    const add = await git(['-C', root, 'worktree', 'add', dir, branch]);
    if (!add.ok) throw fail('git_failed', `worktree add ${dir}: ${clip(add.err)}`);
    return { dir: slash(dir), branch, tip: sha, made: true };
  }
  const st = await git(['-C', hit.path, 'status', '--porcelain']);
  if (!st.ok) throw fail('git_failed', clip(st.err));
  if (st.out.trim()) throw fail('landing_dirty', `landing worktree ${slash(hit.path)} has uncommitted changes`);
  const head = (await git(['-C', hit.path, 'rev-parse', 'HEAD'])).out.trim();
  if (head !== sha) {
    if (!last || head !== last.tip) throw fail('landing_moved', `landing worktree ${slash(hit.path)} moved (${head.slice(0, 8)}), not the last fetched tip`);
    const rs = await git(['-C', hit.path, 'reset', '--hard', '--quiet', sha]);
    if (!rs.ok) throw fail('git_failed', clip(rs.err));
  }
  return { dir: slash(hit.path), branch, tip: sha, made: false };
}
export function parseWt(out) {
  const list = []; let cur = null;
  for (const l of String(out || '').split('\n')) {
    if (l.startsWith('worktree ')) { cur = { path: l.slice(9).trim(), branch: null }; list.push(cur); }
    else if (cur && l.startsWith('branch ')) cur.branch = l.slice(7).trim().replace(/^refs\/heads\//, '');
  }
  return list;
}
// 이 PC 쪽 임시 ref를 지운다(merger가 착지 워크트리와 브랜치를 지운 뒤)
export async function dropFetchedRef({ root, machine, name, git = gitLocal }) {
  return (await git(['-C', root, 'update-ref', '-d', fetchedRef(machine, name)])).ok;
}
