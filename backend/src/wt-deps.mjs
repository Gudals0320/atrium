// heavy: 워크트리 node_modules 잇기. 판이 워커 워크트리(atrium child --worktree의 claude -w·판이 만든 워크트리, 빠른 워크트리 세션)를 보면,
//   주 체크아웃에서 node_modules와 잠금 파일이 함께 있는 폴더(뿌리와 바로 아래 폴더)마다 워크트리 같은 폴더의 node_modules를 주 체크아웃 것에
//   디렉터리 연결(junction)로 잇는다. 워크트리마다 npm ci를 돌려 CPU·디스크를 썼고(2026-12-21), 워커가 손으로 junction을 걸기도 했다(canon-drift).
// - 잇는 때: 워크트리에 같은 폴더가 있고, 거기 node_modules가 없고(링크든 폴더든 있으면 건드리지 않는다), 잠금 파일이 같을 때.
//   package-lock.json·npm-shrinkwrap.json은 JSON으로 읽어 맨 위 version과 packages[""].version을 빼고 견준다(dev 버전 올림마다 바뀐다).
//   다른 잠금 파일은 줄 끝(CRLF·LF)만 맞춰 견준다. 체크아웃마다 core.autocrlf가 달라 바이트로는 늘 달랐다(이 워크트리 CRLF, 주 체크아웃 LF).
// - 잠금 파일이 다르면 잇지 않고 워커에게 그 폴더에서 npm ci 하라는 한 줄. node_modules가 없는 폴더는 보지 않는다(다른 언어 저장소에 해가 없다).
// - 정리: 착지·치우기는 워크트리 안의 링크를 링크만 먼저 지운다(wt-leftovers.mjs dropLinks, 대상은 건드리지 않는다).
// - 링크 안에서 npm ci·install을 돌리면 주 체크아웃의 node_modules가 바뀌거나 지워지므로 알림이 그러지 말라고 한다.
import fs from 'node:fs';
import path from 'node:path';

export const LOCK_FILES = ['package-lock.json', 'npm-shrinkwrap.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lock', 'bun.lockb'];
const NPM_LOCKS = new Set(['package-lock.json', 'npm-shrinkwrap.json']);

// 잠금 파일 두 글이 같은 의존성인가(순수)
export function sameLock(name, a, b) {
  if (a == null || b == null) return false;
  if (NPM_LOCKS.has(name)) {
    const norm = (s) => { const j = JSON.parse(String(s)); delete j.version; if (j.packages && j.packages['']) delete j.packages[''].version; return JSON.stringify(j); };
    try { return norm(a) === norm(b); } catch { return false; }
  }
  if (Buffer.isBuffer(a) || Buffer.isBuffer(b)) { if (name.endsWith('b')) return Buffer.compare(Buffer.from(a), Buffer.from(b)) === 0; }
  return String(a).replace(/\r\n/g, '\n') === String(b).replace(/\r\n/g, '\n');
}
const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
const there = (p) => { try { fs.lstatSync(p); return true; } catch { return false; } };
const read = (p, bin) => { try { return bin ? fs.readFileSync(p) : fs.readFileSync(p, 'utf8'); } catch { return null; } };

// 주 체크아웃에서 볼 폴더(상대 경로, 뿌리는 ''): node_modules와 잠금 파일이 함께 있는 뿌리·바로 아래 폴더
export function depDirs(mainRoot) {
  const out = [];
  const lockOf = (dir) => LOCK_FILES.find((f) => there(path.join(dir, f))) || null;
  const look = (rel) => { const dir = path.join(mainRoot, rel); const lock = isDir(path.join(dir, 'node_modules')) ? lockOf(dir) : null; if (lock) out.push({ rel, lock }); };
  look('');
  let names = [];
  try { names = fs.readdirSync(mainRoot, { withFileTypes: true }).filter((d) => d.isDirectory() && !d.name.startsWith('.') && d.name !== 'node_modules').map((d) => d.name); } catch {}
  for (const n of names.sort()) look(n);
  return out;
}

// 무엇을 할지(파일을 읽기만) → [{ rel, lock, action: 'link' | 'differ' | 'skip', why }]
export function depsPlan(mainRoot, wtRoot) {
  if (!mainRoot || !wtRoot || path.resolve(mainRoot).toLowerCase() === path.resolve(wtRoot).toLowerCase()) return [];
  return depDirs(mainRoot).map(({ rel, lock }) => {
    const wdir = path.join(wtRoot, rel);
    if (!isDir(wdir)) return { rel, lock, action: 'skip', why: 'no_dir' };
    if (there(path.join(wdir, 'node_modules'))) return { rel, lock, action: 'skip', why: 'exists' };
    const bin = lock.endsWith('b');
    const same = sameLock(lock, read(path.join(mainRoot, rel, lock), bin), read(path.join(wdir, lock), bin));
    return { rel, lock, action: same ? 'link' : 'differ', why: same ? null : there(path.join(wdir, lock)) ? 'lock_differs' : 'no_lock' };
  });
}

// 잇는다 → { linked: [rel], differ: [rel], failed: [{ rel, error }] }
export function linkDeps(mainRoot, wtRoot, { plan = depsPlan(mainRoot, wtRoot), symlink = fs.symlinkSync } = {}) {
  const out = { linked: [], differ: [], failed: [] };
  for (const p of plan) {
    if (p.action === 'differ') { out.differ.push(p.rel); continue; }
    if (p.action !== 'link') continue;
    const target = path.resolve(mainRoot, p.rel, 'node_modules');
    try { symlink(target, path.join(wtRoot, p.rel, 'node_modules'), 'junction'); out.linked.push(p.rel); }
    catch (e) { out.failed.push({ rel: p.rel, error: e.code || e.message }); }
  }
  return out;
}
