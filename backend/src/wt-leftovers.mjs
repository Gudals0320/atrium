// 지운 워크트리 폴더에 남는 것 치우기(2026-12-10 실제 판: 착지한 land-only 워크트리가 지워진 뒤 app/·backend/ 폴더가 남았다).
// - 사람·에이전트가 워크트리 안에 주 체크아웃 node_modules를 가리키는 디렉터리 연결(junction)·심볼릭 링크를 두곤 한다. git worktree remove는
//   그 링크를 지우지 못해(Windows) 링크와 그 위 폴더가 남고, 남은 폴더는 리포 스스로 찾기(recall discover)가 워크스페이스로 다시 열었다.
// - 링크는 링크만 지운다(unlink, 안 되면 rmdir). 링크 안으로는 절대 들어가지 않는다(재귀 삭제가 링크를 따라가면 주 체크아웃의 node_modules를 지운다).
// - 링크가 아닌 파일은 지우지 않는다. 빈 폴더만 rmdir로 지운다.
// - 판이 지운 워크트리 자리는 meta goneWorktrees에 남긴다: 무엇이 남았든 그 자리는 다시 git 워크트리가 되기 전에는 스스로 열지 않는다.
import fs from 'node:fs';
import path from 'node:path';

const lstat = (p) => { try { return fs.lstatSync(p); } catch { return null; } };
function dropLink(p) {
  try { fs.unlinkSync(p); return true; } catch {}
  try { fs.rmdirSync(p); return true; } catch { return false; } // 디렉터리 junction은 rmdir로(대상은 건드리지 않는다)
}
// dir 아래의 링크를 지운다(링크 안·.git·진짜 node_modules 안으로는 내려가지 않는다) → 지운 수
export function dropLinks(dir, depth = 4) {
  let n = 0, names = [];
  try { names = fs.readdirSync(dir); } catch { return 0; }
  for (const name of names) {
    const p = path.join(dir, name);
    const s = lstat(p); if (!s) continue;
    if (s.isSymbolicLink()) { if (dropLink(p)) n++; continue; }
    if (s.isDirectory() && depth > 0 && name !== '.git' && name !== 'node_modules') n += dropLinks(p, depth - 1);
  }
  return n;
}
// 링크를 지우고 빈 폴더를 아래부터 지운다 → 남은 것(지우지 못한 파일·폴더, 최대 limit개)
function sweep(dir, left, limit) {
  let names = [];
  try { names = fs.readdirSync(dir); } catch { return; }
  for (const name of names) {
    const p = path.join(dir, name);
    const s = lstat(p); if (!s) continue;
    if (s.isSymbolicLink()) { if (!dropLink(p) && left.length < limit) left.push(p); continue; }
    if (s.isDirectory()) { sweep(p, left, limit); try { fs.rmdirSync(p); } catch { if (left.length < limit) left.push(p); } continue; }
    if (left.length < limit) left.push(p); // 링크가 아닌 파일은 남긴다
  }
}
// git worktree remove 뒤에 그 폴더가 남았으면 치운다 → { gone, links, left }
export function removeLeftover(dir, limit = 5) {
  if (!dir || !lstat(dir)) return { gone: true, links: 0, left: [] };
  const links = dropLinks(dir);
  const left = [];
  sweep(dir, left, limit);
  try { fs.rmdirSync(dir); } catch {}
  return { gone: !lstat(dir), links, left: left.map((p) => p.split(path.sep).join('/')) };
}

const key = (p) => String(p || '').split('\\').join('/').replace(/\/+$/, '').toLowerCase();
export const GONE_MAX = 200;
// 판이 지운 워크트리 자리를 남긴다(meta goneWorktrees, 새것이 앞)
export function markGoneWorktree(store, dir) {
  if (!store || typeof store.getMeta !== 'function' || !dir) return;
  try {
    const k = key(dir);
    const list = (store.getMeta('goneWorktrees') || []).filter((x) => x && x.path !== k);
    store.setMeta('goneWorktrees', [{ path: k, at: Date.now() }, ...list].slice(0, GONE_MAX));
  } catch {}
}
// 이 폴더가 판이 지운 워크트리 자리(또는 그 아래)이고 지금 git 워크트리가 아닌가(.git이 없다)
export function inGoneWorktree(store, dir) {
  if (!store || typeof store.getMeta !== 'function' || !dir) return false;
  let list = [];
  try { list = store.getMeta('goneWorktrees') || []; } catch { return false; }
  const k = key(dir);
  const hit = list.find((x) => x && x.path && (k === x.path || k.startsWith(x.path + '/')));
  return !!hit && !lstat(path.join(hit.path, '.git'));
}
