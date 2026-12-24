// 지운 워크트리 폴더에 남는 것 치우기(2026-12-10 실제 판: 착지한 land-only 워크트리가 지워진 뒤 app/·backend/ 폴더가 남았다).
// - 사람·에이전트가 워크트리 안에 주 체크아웃 node_modules를 가리키는 디렉터리 연결(junction)·심볼릭 링크를 두곤 한다. git worktree remove는
//   그 링크를 지우지 못해(Windows) 링크와 그 위 폴더가 남고, 남은 폴더는 리포 스스로 찾기(recall discover)가 워크스페이스로 다시 열었다.
// - 링크는 링크만 지운다(unlink, 안 되면 rmdir). 링크 안으로는 절대 들어가지 않는다(재귀 삭제가 링크를 따라가면 주 체크아웃의 node_modules를 지운다).
// - 링크가 아닌 파일은 지우지 않는다. 빈 폴더만 rmdir로 지운다.
// - 판이 지운 워크트리 자리는 meta goneWorktrees에 남긴다: 무엇이 남았든 그 자리는 다시 git 워크트리가 되기 전에는 스스로 열지 않는다.
// 반쯤 지워진 워크트리(2026-12-12 실제 판 map-links, 2026-12-10 keys-ux): 워커가 띄운 개발용 판의 herdr-core.exe가 워크트리 안 exe로 계속 돌아
//   git worktree remove가 그 파일에서 멈췄다("failed to delete"). git은 작업 트리를 지우다 멈춰도 관리 폴더(.git/worktrees/<이름>)는 지워
//   다시 해 보면 "is not a working tree"였고, 판은 remove_failed로 끝내 goneWorktrees에 남기지 않았다. 남은 폴더는 리포 스스로 찾기가 독립 워크스페이스로 열었다.
// - git 목록에 없고 살아 있는 .git 표시가 없는 폴더는 git이 시작한 지우기가 멈춘 것이다: 판이 그 지우기를 마친다(finishRemove, 링크 안으로는 들어가지 않는다).
//   잠긴 파일이 남으면 goneWorktrees에 left로 남겨 나중에 다시 지운다(retryLeftovers). 프로세스는 끄지 않는다.
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';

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
// 판이 지운 워크트리 자리를 남긴다(meta goneWorktrees, 새것이 앞). extra: 다 못 지웠을 때 { left: true, root, parent, name }(다시 치우기·알리기에 쓴다)
export function markGoneWorktree(store, dir, extra = null) {
  if (!store || typeof store.getMeta !== 'function' || !dir) return;
  try {
    const k = key(dir);
    const list = (store.getMeta('goneWorktrees') || []).filter((x) => x && x.path !== k);
    store.setMeta('goneWorktrees', [{ path: k, at: Date.now(), ...(extra || {}) }, ...list].slice(0, GONE_MAX));
  } catch {}
}
// goneWorktrees의 한 자리를 고친다(patch가 null이면 남은 표시 left·tries·files·told를 지운다)
function patchGone(store, k, patch) {
  try {
    const list = store.getMeta('goneWorktrees') || [];
    store.setMeta('goneWorktrees', list.map((x) => {
      if (!x || x.path !== k) return x;
      if (patch) return { ...x, ...patch };
      const { left, tries, files, told, inv, ...rest } = x; // eslint-disable-line no-unused-vars
      return rest;
    }));
  } catch {}
}

// 이 폴더에 살아 있는 git 표시가 있는가: .git 폴더, 또는 있는 gitdir을 가리키는 .git 파일.
//   gitdir이 사라진 .git 파일은 아니다(git이 관리 폴더를 지운 뒤 작업 트리를 지우다 멈춘 자리)
export function liveGitMark(dir) {
  const g = path.join(dir, '.git');
  const s = lstat(g);
  if (!s) return false;
  if (s.isDirectory()) return true;
  try {
    const m = /^gitdir:\s*(.+?)\s*$/m.exec(fs.readFileSync(g, 'utf8'));
    if (!m) return true; // 읽을 수 없는 꼴이면 살아 있다고 보고 건드리지 않는다
    const to = path.isAbsolute(m[1]) ? m[1] : path.resolve(dir, m[1]);
    return !!lstat(to);
  } catch { return true; }
}
// git worktree remove가 실패한 뒤 반쯤 지워졌는가: 폴더는 있고, git 목록(listed)에 없고, 살아 있는 .git 표시가 없다
export const halfRemoved = (dir, listed) => !listed && !!dir && !!lstat(dir) && !liveGitMark(dir);

// git이 시작한 지우기를 마친다(반쯤 지워진 워크트리 자리만): 링크는 링크만, 파일은 지우고(읽기 전용이면 풀고), 폴더는 아래부터.
//   링크 안으로는 들어가지 않는다. 살아 있는 .git 표시가 있으면 손대지 않는다 → { gone, left: [{ path, code }](최대 limit개), refused? }
export function finishRemove(dir, limit = 5) {
  if (!dir || !lstat(dir)) return { gone: true, left: [] };
  if (liveGitMark(dir)) return { gone: false, left: [], refused: 'git' };
  const left = [];
  wipe(dir, left, limit);
  try { fs.rmdirSync(dir); } catch {}
  return { gone: !lstat(dir), left };
}
function wipe(dir, left, limit) {
  let names = [];
  try { names = fs.readdirSync(dir); } catch (e) { if (left.length < limit) left.push({ path: slashOf(dir), code: e.code || 'read' }); return; }
  for (const name of names) {
    const p = path.join(dir, name);
    const s = lstat(p); if (!s) continue;
    if (s.isSymbolicLink()) { if (!dropLink(p) && left.length < limit) left.push({ path: slashOf(p), code: 'link' }); continue; }
    if (s.isDirectory()) { wipe(p, left, limit); try { fs.rmdirSync(p); } catch {} continue; }
    try { fs.unlinkSync(p); }
    catch (e) {
      let gone = false;
      if (e.code === 'EPERM' || e.code === 'EACCES') { try { fs.chmodSync(p, 0o666); fs.unlinkSync(p); gone = true; } catch {} }
      if (!gone && left.length < limit) left.push({ path: slashOf(p), code: e.code || 'unlink' });
    }
  }
}
const slashOf = (p) => String(p).split(path.sep).join('/');

// ---------- 남은 자리의 파일 목록(감사 B03) ----------
// 다시 치우기는 처음 남았던 것만 지운다: 남길 때 폴더 식별자(ino·만든 때)와 파일마다 크기·고친 때를 적어 두고,
//   다시 치울 때 새 파일·바뀐 파일·다시 만든 폴더가 보이면 아무것도 지우지 않고 자리째 남긴다(사람·다른 세션이 그 자리에 쓴 일).
//   진단 표본(files, 최대 5개)은 목록이 아니다. 목록이 없는 옛 자리(이 고침 전에 남긴 것)는 확인할 수 없으니 지우지 않는다.
export const INV_MAX = 2000; // 넘으면 more: 목록 밖의 파일은 새 파일로 본다(지우지 않는다)
// → { ino, birth, files: { 상대 경로: [크기, 고친 때] | ['link'] }, more } | null(폴더 없음). 링크는 따라가지 않는다
//   seen: 치우기 전에 옮긴 무시 파일의 그때 [크기, 고친 때](wt-ignored.mjs). 옮긴 뒤 바뀐 파일은 옛 값을 적어, 다시 치울 때 바뀐 파일로 보고 남기게 한다
export function leftoverInventory(dir, max = INV_MAX, seen = null) {
  const st = dir ? lstat(dir) : null;
  if (!st) return null;
  const files = {}; let n = 0, more = false;
  const walk = (d, rel) => {
    let names = []; try { names = fs.readdirSync(d); } catch { return; }
    for (const name of names) {
      if (more) return;
      const p = path.join(d, name); const s = lstat(p); if (!s) continue;
      const r = rel ? rel + '/' + name : name;
      if (s.isDirectory() && !s.isSymbolicLink()) { walk(p, r); continue; }
      if (n >= max) { more = true; return; }
      files[r] = s.isSymbolicLink() ? ['link'] : [s.size, s.mtimeMs]; n++;
    }
  };
  walk(dir, '');
  for (const [r, v] of Object.entries(seen || {})) if (files[r]) files[r] = v;
  return { ino: String(st.ino), birth: st.birthtimeMs, files, more };
}
// 지금 자리가 남길 때 목록과 같은가 → { same, changed: [상대 경로] }. 없어진 파일은 바뀐 것이 아니다
export function inventoryChanges(dir, inv) {
  if (!inv || !inv.files) return { same: false, changed: [] };
  const now = leftoverInventory(dir, INV_MAX);
  if (!now) return { same: true, changed: [] };
  if (now.ino !== String(inv.ino) || now.birth !== inv.birth) return { same: false, changed: ['.'] }; // 폴더를 지우고 다시 만들었다
  const changed = Object.keys(now.files).filter((k) => { const a = now.files[k], b = inv.files[k]; return !b || a.length !== b.length || a.some((v, i) => v !== b[i]); });
  if (now.more) changed.push('…');
  return { same: !changed.length, changed };
}

// 다 못 지운 자리(goneWorktrees left)를 다시 지운다 → [{ path, gone, left, entry, kept?, changed? }]
//   폴더가 없어졌거나 다시 git 워크트리가 된 자리는 표시만 지운다. 프로세스는 끄지 않는다.
//   감사 B03: 남길 때 목록(inv)과 다르거나(kept 'changed') 목록이 없으면(kept 'unverified') 지우지 않고 다시 치우기에서 뺀다.
//     그 자리는 goneWorktrees에 남아 스스로 열리지 않고, 판 워크트리 자리 아래면 끊긴 폴더 카드(wt-orphans)가 사람에게 묻는다
export function retryLeftovers(store) {
  if (!store || typeof store.getMeta !== 'function') return [];
  let list = [];
  try { list = store.getMeta('goneWorktrees') || []; } catch { return []; }
  const out = [];
  for (const x of list) {
    if (!x || !x.left || !x.path) continue;
    if (!lstat(x.path) || liveGitMark(x.path)) { patchGone(store, x.path, null); out.push({ path: x.path, gone: !lstat(x.path), left: [], entry: x, revived: !!lstat(x.path) }); continue; }
    const chk = inventoryChanges(x.path, x.inv);
    if (!chk.same) {
      const kept = x.inv ? 'changed' : 'unverified';
      patchGone(store, x.path, null); patchGone(store, x.path, { kept, keptAt: Date.now(), changed: chk.changed.slice(0, 20) });
      out.push({ path: x.path, gone: false, left: [], kept, changed: chk.changed.slice(0, 20), entry: x });
      continue;
    }
    const r = finishRemove(x.path);
    if (r.gone) { patchGone(store, x.path, null); out.push({ path: x.path, gone: true, left: [], entry: x }); continue; }
    const tries = (x.tries || 0) + 1;
    const inv = { ...x.inv, files: Object.fromEntries(Object.entries(x.inv.files).filter(([k]) => !!lstat(path.join(x.path, k)))) }; // 남은 것만(새 파일을 목록에 들이지 않는다)
    patchGone(store, x.path, { tries, files: r.left, inv });
    out.push({ path: x.path, gone: false, left: r.left, entry: { ...x, tries, files: r.left, inv } });
  }
  return out;
}
// 남은 자리를 알렸다고 적는다(한 번만 알린다)
export function markLeftoverTold(store, dir) { patchGone(store, key(dir), { told: Date.now() }); }

// 그 폴더 안의 실행 파일로 도는 프로세스(잠금의 까닭을 알리려고 읽기만 한다. 끄지 않는다) → [{ pid, name }]
export function procsUnder(dir, { timeout = 15000 } = {}) {
  if (process.platform !== 'win32' || !dir) return Promise.resolve([]);
  const root = String(dir).split('/').join('\\').replace(/\\+$/, '') + '\\';
  const ps = `$ErrorActionPreference = 'SilentlyContinue'; $d = '${root.replace(/'/g, "''")}'; @(Get-CimInstance Win32_Process -Property ProcessId,Name,ExecutablePath | Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith($d, [System.StringComparison]::OrdinalIgnoreCase) } | ForEach-Object { [pscustomobject]@{ i = $_.ProcessId; n = $_.Name } }) | ConvertTo-Json -Compress`;
  return new Promise((res) => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { encoding: 'utf8', windowsHide: true, timeout }, (err, out) => {
    if (err) return res([]);
    try { const v = JSON.parse(String(out || '').trim() || '[]'); res((Array.isArray(v) ? v : [v]).filter((p) => p && p.i).map((p) => ({ pid: p.i, name: p.n }))); } catch { res([]); }
  }));
}

// 판이 지운 워크트리 자리에 열린 워크스페이스를 닫는다: 리포 스스로 찾기가 연 것(auto)이고 세션(열린 것·닫힌 기록)이 없을 때만 → 닫은 키
export function closeGoneWorkspaces(b) {
  const st = b && b.store;
  if (!st || typeof st.workspaces !== 'function' || typeof b.removeWorkspace !== 'function') return [];
  const busy = new Set([...(b.sessions ? b.sessions.values() : [])].map((s) => s.workspaceKey).filter(Boolean));
  try { if (st.closedWorkspaceKeys) for (const k of st.closedWorkspaceKeys()) busy.add(k); } catch {}
  const out = [];
  for (const w of st.workspaces()) {
    if (!w || !w.auto || !w.root || busy.has(w.key) || !inGoneWorktree(st, w.root)) continue;
    try { b.removeWorkspace(w.key, { why: 'gone' }); out.push(w.key); if (b.log) b.log('closed workspace ' + w.root + ' (worktree removed by the board)'); } catch (e) { if (b.log) b.log('close gone workspace ' + w.root + ' ' + e.message); }
  }
  return out;
}
// 이 폴더가 판이 지운 워크트리 자리(또는 그 아래)이고 지금 git 워크트리가 아닌가(.git이 없다)
export function inGoneWorktree(store, dir) {
  if (!store || typeof store.getMeta !== 'function' || !dir) return false;
  let list = [];
  try { list = store.getMeta('goneWorktrees') || []; } catch { return false; }
  const k = key(dir);
  const hit = list.find((x) => x && x.path && (k === x.path || k.startsWith(x.path + '/')));
  return !!hit && !liveGitMark(hit.path);
}
