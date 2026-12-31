// k15(이슈 #20 1번): atrium know·docs가 읽을 뿌리.
// - 원격 기계 워크스페이스(`<기계>:/posix/경로`, remote/machines.mjs remoteWorkspace)는 이 PC 폴더가 아니다. 경로 대응(meta remoteMachinePaths)에 걸리면
//   그 이 PC 폴더를 읽고, 없으면 조용히 빈 결과를 내지 않고 remote_unmapped로 거절한다(예전: path.resolve가 '<cwd>\\box:\\repo'로 풀려 빈 색인·topics 0).
// - 워크트리 워커의 s.workspaceKey는 주 체크아웃이다. 색인이 필요 없는 읽기(know --for, docs 점검)는 부른 세션의 작업 트리에
//   .atrium/이 있으면 그 체크아웃을 읽는다(워커가 브랜치에서 나누거나 고친 topics·새 파일이 보이게). 색인(search·open)과 쓰기(docs init|on|off)는 주 체크아웃 그대로.
// - k18(#22 M2c): 그 작업 트리의 git 공통 폴더가 워크스페이스 키와 같을 때만 쓴다(같은 저장소의 워크트리). .atrium/이 있는 다른 저장소로 옮겨 간 세션은 주 체크아웃.
//   공통 폴더는 git을 부르지 않고 .git(폴더, 또는 gitdir: 파일 → commondir)을 읽어 찾는다.
// - k18(#22 M2b): 가지가 다를 수 있는데 주 체크아웃이 답하는 세션(이 PC 부모의 워크스페이스에 선 원격 하위, .atrium/이 없는 같은 저장소 워크트리)은 mayDiffer.
import fs from 'node:fs';
import path from 'node:path';
import { machineOfKey, mapToLocal, sessionMachine } from './remote/machines.mjs';
import { pathKey } from './workspaces.mjs';

const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
const norm = (p) => path.resolve(String(p)).replace(/[\\/]+$/, '').toLowerCase();

// 워크스페이스 뿌리 → { root, remote } . remote: null(이 PC 폴더) | { machine, path, local }.
//   원격 뿌리면 root는 경로 대응으로 찾은 이 PC 폴더(있을 때만), 없으면 null. pathsOf(기계) → 경로 대응 행
export function localRootOf(root, pathsOf = null) {
  const machine = machineOfKey(root);
  if (!machine) return { root: root || null, remote: null };
  const p = String(root).slice(machine.length + 1);
  let hit = null; try { hit = mapToLocal(pathsOf ? pathsOf(machine) : [], p); } catch {}
  const local = hit && isDir(hit.local) ? hit.local : null;
  return { root: local, remote: { machine, path: p, local: hit ? hit.local : null } };
}

// 폴더에서 위로 올라가며 git 뿌리(.git 파일·폴더가 있는 곳) → 경로 | null
export function checkoutTopOf(dir) {
  if (!dir || typeof dir !== 'string' || !path.isAbsolute(dir)) return null;
  let d = path.resolve(dir);
  for (let i = 0; i < 64; i++) {
    if (fs.existsSync(path.join(d, '.git'))) return d;
    const up = path.dirname(d);
    if (up === d) return null;
    d = up;
  }
  return null;
}

// k18: git 뿌리 → git 공통 폴더 경로 | null(git을 부르지 않는다). .git 폴더면 그것, gitdir: 파일(워크트리)이면 그 폴더의 commondir을 따라간다
export function commonDirOf(top) {
  const dotGit = path.join(top, '.git');
  try {
    if (fs.statSync(dotGit).isDirectory()) return dotGit;
    const m = /^gitdir:\s*(.+?)\s*$/m.exec(fs.readFileSync(dotGit, 'utf8'));
    if (!m) return null;
    const gd = path.resolve(top, m[1]);
    try { return path.resolve(gd, fs.readFileSync(path.join(gd, 'commondir'), 'utf8').trim()); } catch { return gd; }
  } catch { return null; }
}
// 공통 폴더가 워크스페이스 키(pathKey(--git-common-dir))와 같은가. 글자로 다르면 실제 경로(짧은 이름 8.3 등)로 한 번 더 본다
function sameRepo(dir, key) {
  if (!dir || !key) return false;
  if (pathKey(dir) === pathKey(key)) return true;
  try { return pathKey(fs.realpathSync.native(dir)) === pathKey(fs.realpathSync.native(key)); } catch { return false; }
}

// 부른 세션이 읽을 트리 → { root, mayDiffer }.
//   root: 세션의 작업 트리(지금 폴더의 git 뿌리)가 워크스페이스 뿌리와 다르고, 같은 저장소(공통 폴더 = wsKey)이고, .atrium/이 있으면 그 뿌리 | null(주 체크아웃).
//   mayDiffer: root가 null인데 세션의 가지가 주 체크아웃과 다를 수 있다(원격 하위가 이 PC 워크스페이스에 섰거나, .atrium/이 없는 같은 저장소 워크트리)
//   원격 기계 세션의 cwd는 원격 posix 경로라 보지 않는다
export function sessionTreeOf(s, wsRoot, wsKey = s && s.workspaceKey) {
  if (!s) return { root: null, mayDiffer: false };
  if (sessionMachine(s)) return { root: null, mayDiffer: !machineOfKey(s.workspaceKey) };
  const h = s.rt && s.rt.home;
  const cwd = (h && h.path && !(s.git && s.git.isWorktree)) ? h.path : (s.git && (s.git.root || s.git.cwd)) || (s.rt && s.rt.cwd) || s.cwd || null;
  const top = checkoutTopOf(cwd);
  if (!top || (wsRoot && norm(top) === norm(wsRoot)) || !sameRepo(commonDirOf(top), wsKey)) return { root: null, mayDiffer: false };
  return isDir(path.join(top, '.atrium')) ? { root: top, mayDiffer: false } : { root: null, mayDiffer: true };
}
// 색인이 필요 없는 읽기(know --for, docs 점검)가 쓸 세션의 체크아웃 | null
export const sessionCheckoutOf = (s, wsRoot, wsKey) => sessionTreeOf(s, wsRoot, wsKey).root;

// 뿌리 아래 .atrium/topics/에 마크다운(.md) 정본 파일이 하나라도 있는가
export function hasTopicDocs(root) {
  if (!root) return false;
  const walk = (dir) => {
    const ents = fs.readdirSync(dir, { withFileTypes: true });
    for (const e of ents) {
      if (e.isFile() && /\.md$/i.test(e.name)) return true;
      if (e.isDirectory() && walk(path.join(dir, e.name))) return true;
    }
    return false;
  };
  try {
    const dir = path.join(root, '.atrium', 'topics');
    return isDir(dir) && walk(dir);
  } catch { return false; }
}

// 세션의 워크스페이스(또는 워크트리 체크아웃)에 .atrium/topics/*.md 정본이 있는가.
// 세션 정보가 없거나 이 PC에서 읽을 수 없는 미대응 원격 워크스페이스면 기존 동작대로 true를 돌려준다
export function sessionHasTopics(s, { wsRoot = null, wsKey = null, remote = null } = {}) {
  if (!s) return true;
  if (remote && !wsRoot) return true;
  if (wsRoot) {
    const tree = sessionCheckoutOf(s, wsRoot, wsKey || s.workspaceKey);
    return hasTopicDocs(tree) || hasTopicDocs(wsRoot);
  }
  if (s.cwd) {
    const top = checkoutTopOf(s.cwd);
    return hasTopicDocs(top || s.cwd);
  }
  return true;
}
