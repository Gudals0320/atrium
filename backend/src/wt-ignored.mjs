// 워크트리를 지우기 전에 git이 무시하는 파일을 옮겨 둔다(land.mjs clean이 부른다).
// 경위(2026-12-24): 깨끗함은 git status로 보는데 무시 파일은 거기 나오지 않고, git worktree remove는 --force 없이도 그것을 함께 지운다.
//   워커가 experiments/·backend/.dev/·.env에 남긴 것이 말없이 사라졌다(옮기던 것은 진행 메모 keepMemos뿐).
// - 자리: 주 체크아웃의 .atrium/records/wt-<워크트리 폴더>/<원래 상대 경로>. records/는 git 밖이고(판이 .atrium/.gitignore에 둔다) know가 글을 찾는 곳이다.
//   .env 같은 비밀이 추적되는 자리에 놓이지 않게 git check-ignore로 확인하고, 무시되지 않으면 옮기지 않는다(not_ignored).
//   같은 이름에 다른 내용이 있으면 덮지 않고 wt-<폴더>-2, -3 …에 둔다. 다시 불러도 같은 내용이면 늘지 않는다.
// - 옮기지 않는 것: 다시 만들 수 있는 것, 주 체크아웃 같은 자리에 같은 내용이 있는 파일, 판 런타임(진행 메모, 판이 쓴 .atrium/.gitignore), 링크.
//   링크·정션은 따라가지 않는다. git(Windows)은 정션을 폴더로 보고 그 안의 파일까지 대므로 경로의 마디마다 링크인지 본다.
// - 상한(파일 수·크기)을 넘거나 하나라도 옮기지 못하면 ok: false. 부르는 쪽은 워크트리를 지우지 않는다.
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { ensureAtriumDir } from './doc-check.mjs';
import { mainCheckoutOf, RECORDS_DIR } from './records.mjs';
import { isBoardRuntime } from './land-git.mjs';

export const IGNORED_MAX_BYTES = 200 * 1024 * 1024; // 판이 도는 중에 복사하는 양. 넘으면 사람·부모가 정한다
export const IGNORED_MAX_FILES = 5000;
// 다시 만들 수 있는 것. 어디에 있든: 의존성과 도구 캐시
const REMADE_DIRS = new Set(['node_modules', '.vite', '.turbo', '.cache', '.parcel-cache', '.next', '.nuxt', '.svelte-kit', '.gradle', '__pycache__', '.pytest_cache', '.mypy_cache', '.ruff_cache', '.tox', '.venv', 'venv']);
// git이 그 폴더 자체를 무시할 때만: 빌드 산출물. 무시 폴더 안의 out/·build/(experiments/run1/out/ 등)는 결과일 수 있어 옮긴다
const BUILD_DIRS = new Set(['dist', 'out', 'build', 'release', 'target', 'obj', 'coverage']);
const REMADE_FILE = /(\.tsbuildinfo|\.pyc|^\.eslintcache|^\.DS_Store|^Thumbs\.db|^desktop\.ini)$/i;

const slash = (p) => String(p).split(path.sep).join('/');
const lstat = (p) => fs.promises.lstat(p).catch(() => null);
const git = (cwd, args) => new Promise((res) => execFile('git', ['-C', cwd, ...args], { encoding: 'utf8', windowsHide: true, timeout: 60_000, maxBuffer: 64 * 1024 * 1024 }, (err, out) => res({ ok: !err, code: err ? err.code : 0, out: String(out || '') })));

// 두 파일의 내용이 같은가(없거나 보통 파일이 아니면 false)
async function sameFile(a, b) {
  const [x, y] = await Promise.all([lstat(a), lstat(b)]);
  if (!x || !y || !x.isFile() || !y.isFile() || x.size !== y.size) return false;
  let fa = null, fb = null;
  try {
    fa = await fs.promises.open(a, 'r'); fb = await fs.promises.open(b, 'r');
    const ba = Buffer.alloc(1 << 20), bb = Buffer.alloc(1 << 20);
    for (let at = 0; ;) {
      const { bytesRead: n } = await fa.read(ba, 0, ba.length, at);
      let m = 0; while (m < n) { const { bytesRead: k } = await fb.read(bb, m, n - m, at + m); if (!k) return false; m += k; }
      if (!n) return true;
      if (ba.compare(bb, 0, n, 0, n) !== 0) return false;
      at += n;
    }
  } catch { return false; } finally { if (fa) await fa.close().catch(() => {}); if (fb) await fb.close().catch(() => {}); }
}
class TooMuch extends Error {}

// 옮길 무시 파일 → [{ rel, size, mtimeMs }]. add가 상한을 넘으면 TooMuch를 던져 훑기를 멈춘다
async function listIgnored(worktree, main, skip, add) {
  const r = await git(worktree, ['ls-files', '-o', '-i', '--exclude-standard', '--directory', '-z']);
  if (!r.ok) throw new Error('git ls-files failed');
  const seen = new Set(), links = new Map();
  const isLink = async (rel) => { if (!links.has(rel)) { const s = await lstat(path.join(worktree, rel)); links.set(rel, !s || s.isSymbolicLink()); } return links.get(rel); };
  const file = async (rel, s) => {
    if (seen.has(rel) || REMADE_FILE.test(path.basename(rel)) || isBoardRuntime({ xy: '??', path: rel }, worktree) || (skip && skip(rel))) return;
    seen.add(rel);
    if (await sameFile(path.join(worktree, rel), path.join(main, rel))) return;
    add({ rel, size: s.size, mtimeMs: s.mtimeMs });
  };
  const walk = async (rel) => {
    for (const e of await fs.promises.readdir(path.join(worktree, rel), { withFileTypes: true })) { // 읽지 못한 폴더는 던진다(모르면 지우지 않는다)
      const p = rel + '/' + e.name, s = await lstat(path.join(worktree, p));
      if (!s || s.isSymbolicLink()) continue;
      if (s.isDirectory()) { if (!REMADE_DIRS.has(e.name)) await walk(p); } else if (s.isFile() && e.name !== '.git') await file(p, s); // .git 파일은 다른 워크트리를 가리키는 표시일 뿐이다
    }
  };
  for (const raw of r.out.split('\0').filter(Boolean)) {
    const dir = raw.endsWith('/'), rel = raw.replace(/\/+$/, ''), parts = rel.split('/');
    if (parts.some((d, i) => REMADE_DIRS.has(d) && (dir || i < parts.length - 1)) || (dir && BUILD_DIRS.has(parts[parts.length - 1]))) continue;
    let link = false; for (let i = 1; i <= parts.length && !link; i++) link = await isLink(parts.slice(0, i).join('/'));
    if (link) continue;
    if (dir) await walk(rel); else { const s = await lstat(path.join(worktree, rel)); if (s && s.isFile()) await file(rel, s); }
  }
}

// → { ok: true, files, bytes, dir?, seen } | { ok: false, why: 'too_big' | 'not_ignored' | 'copy_failed' | 'scan_failed', files, bytes, sample, error? }
//   seen: 옮긴 파일의 그때 크기·고친 때(leftoverInventory가 그 뒤 바뀐 것을 가린다). skip(rel): 이미 다른 곳에 사본이 있는 파일
export async function keepIgnored(worktree, root, { skip = null, maxBytes = IGNORED_MAX_BYTES, maxFiles = IGNORED_MAX_FILES } = {}) {
  const main = mainCheckoutOf(root) || root;
  const list = []; let bytes = 0;
  const out = (x) => ({ files: list.length, bytes, ...x });
  const fail = (why, error = null) => out({ ok: false, why, sample: list.slice(0, 5).map((f) => f.rel), ...(error ? { error: String(error).slice(0, 200) } : {}) });
  try { await listIgnored(worktree, main, skip, (f) => { list.push(f); bytes += f.size; if (bytes > maxBytes || list.length > maxFiles) throw new TooMuch(); }); }
  catch (e) { return e instanceof TooMuch ? fail('too_big') : fail('scan_failed', e.code || e.message); }
  if (!list.length) return out({ ok: true, seen: {} });
  try {
    ensureAtriumDir(main);
    const base = path.join(main, RECORDS_DIR, 'wt-' + (path.basename(worktree).replace(/[^\p{L}\p{N}._-]+/gu, '_') || 'worktree'));
    let dir = null;
    for (let i = 1; i <= 50 && !dir; i++) { // 덮을 것이 없는 자리(비었거나 같은 내용뿐)
      const d = i === 1 ? base : base + '-' + i; let free = true;
      for (const f of list) { const to = path.join(d, f.rel); if ((await lstat(to)) && !(await sameFile(path.join(worktree, f.rel), to))) { free = false; break; } }
      if (free) dir = d;
    }
    if (!dir) return fail('copy_failed', 'no free name');
    if (!(await git(main, ['check-ignore', '-q', '--', slash(path.relative(main, dir)) + '/x'])).ok) return fail('not_ignored');
    for (const f of list) {
      const from = path.join(worktree, f.rel), to = path.join(dir, f.rel);
      if (await lstat(to)) continue; // 위에서 같은 내용임을 봤다
      await fs.promises.mkdir(path.dirname(to), { recursive: true });
      await fs.promises.copyFile(from, to, fs.constants.COPYFILE_EXCL);
      if (!(await sameFile(from, to))) { await fs.promises.unlink(to).catch(() => {}); return fail('copy_failed', 'copy differs: ' + f.rel); }
    }
    return out({ ok: true, dir: slash(dir), seen: Object.fromEntries(list.map((f) => [f.rel, [f.size, f.mtimeMs]])) });
  } catch (e) { return fail('copy_failed', e.code || e.message); }
}
