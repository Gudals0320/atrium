// k15(이슈 #20 1번): atrium know·docs가 읽을 뿌리.
// - 원격 기계 워크스페이스(`<기계>:/posix/경로`, remote/machines.mjs remoteWorkspace)는 이 PC 폴더가 아니다. 경로 대응(meta remoteMachinePaths)에 걸리면
//   그 이 PC 폴더를 읽고, 없으면 조용히 빈 결과를 내지 않고 remote_unmapped로 거절한다(예전: path.resolve가 '<cwd>\\box:\\repo'로 풀려 빈 색인·topics 0).
// - 워크트리 워커의 s.workspaceKey는 주 체크아웃이다. 색인이 필요 없는 읽기(know --for, docs 점검)는 부른 세션의 작업 트리에
//   .atrium/이 있으면 그 체크아웃을 읽는다(워커가 브랜치에서 나누거나 고친 topics·새 파일이 보이게). 색인(search·open)과 쓰기(docs init|on|off)는 주 체크아웃 그대로.
import fs from 'node:fs';
import path from 'node:path';
import { machineOfKey, mapToLocal, sessionMachine } from './remote/machines.mjs';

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

// 부른 세션의 작업 트리(지금 폴더의 git 뿌리)가 워크스페이스 뿌리와 다르고 .atrium/이 있으면 그 뿌리 | null.
//   원격 기계 세션은 보지 않는다(cwd가 원격 posix 경로)
export function sessionCheckoutOf(s, wsRoot) {
  if (!s || sessionMachine(s)) return null;
  const h = s.rt && s.rt.home;
  const cwd = (h && h.path && !(s.git && s.git.isWorktree)) ? h.path : (s.git && (s.git.root || s.git.cwd)) || (s.rt && s.rt.cwd) || s.cwd || null;
  const top = checkoutTopOf(cwd);
  if (!top || (wsRoot && norm(top) === norm(wsRoot))) return null;
  return isDir(path.join(top, '.atrium')) ? top : null;
}
