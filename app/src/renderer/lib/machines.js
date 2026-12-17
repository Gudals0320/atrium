// P447: 원격 기계 화면 도우미(React 없는 순수 함수, 단위 시험 app/test/p447-lib.test.mjs)
export const MACHINE_NAME_RE = /^[a-z0-9][a-z0-9-]{1,23}$/;
export const machineNameOk = (n) => MACHINE_NAME_RE.test(String(n || '')) && !['local', 'this', 'pc', 'all', 'none'].includes(String(n));
// 행의 상태 낱말: connected | connecting | reconnecting | error | installing | upgrading | offline
export function machineStateWord(m) {
  if (!m) return 'offline';
  if (m.connected) return 'connected';
  if (m.state === 'installing' || m.state === 'upgrading' || m.state === 'error') return m.state;
  if (m.state === 'connected') return 'reconnecting'; // 이은 적이 있는데 지금 닿지 않는다(통로가 다시 잇는 중)
  if (m.state === 'connecting') return 'connecting';
  return 'offline';
}
// ssh가 실패한 까닭 가운데 사람이 터미널에서 한 번 붙어 풀 것(호스트 키·로그인)과 이름·연결 문제
const HELP = new Set(['hostKey', 'auth', 'resolve', 'unreachable', 'noSsh', 'notLinux', 'archUnsupported']);
export const sshHelpOf = (failure) => (failure && HELP.has(failure) ? failure : null);
// P449: 기계 행의 판 명령 줄(원격 atrium·앞문·원격 → 이 PC 통로) → null | { state: ready|installing|error, node, error, remotePort, localPort, link: up|down|off }
export function remoteCliView(m) {
  const c = m && m.cli;
  if (!c) return null;
  const back = m.back || null;
  return {
    state: c.state === 'ready' ? 'ready' : c.state === 'installing' ? 'installing' : 'error',
    node: c.node || null, error: c.error || null,
    remotePort: (back && back.remotePort) || c.port || null, localPort: (m.front && m.front.port) || null,
    link: back ? (back.state === 'up' ? 'up' : back.state === 'stopped' ? 'off' : 'down') : 'off',
  };
}
// 세션의 원격 기계 표시(노드·세션 맵·휴대폰): s.machine = { name, state, cwd } | null → { name, cwd, down }
export function machineBadge(s) {
  const m = s && s.machine;
  if (!m || !m.name) return null;
  return { name: m.name, cwd: m.cwd || null, down: m.state !== 'connected', state: m.state || 'offline', ...(m.branch ? { branch: m.branch } : {}) }; // P450: 원격 워크트리 하위의 브랜치
}

// remote-box: 위 세션을 따라 옮겨 온 원격 노드의 소속 출처(s.machine.follow = { up, folder, path: [{ name, via, machine? }] }) → null | { up, folder, path(판정 경로 한 줄) }
export function followLine(s, t) {
  const f = s && s.machine && s.machine.follow;
  if (!f || !f.up) return null;
  const step = (x) => `@${x.name} (${[x.machine ? t('remoteBox.remoteStep', { machine: x.machine }) : null, t(x.via === 'role' ? 'remoteBox.viaRole' : 'remoteBox.viaParent')].filter(Boolean).join(', ')})`;
  return { up: f.up, folder: f.folder || '', path: [`@${s.name}`, ...(f.path || []).map(step)].join(' → ') };
}

// ---------- P450: 저장소 대응(이 PC 저장소 ↔ 원격 클론 ↔ git 밖 데이터 링크) ----------
// 링크 칸의 글(한 줄에 하나, `상대 경로 -> 원격 경로`) → { links, bad: [줄] }. 백엔드(remote-wt.mjs normRepos)가 다시 거른다
const LINK_PATH_RE = /^[A-Za-z0-9._][A-Za-z0-9._/-]{0,199}$/;
export const linkPathOk = (p) => LINK_PATH_RE.test(String(p || '')) && !String(p).endsWith('/') && !String(p).split('/').some((x) => x === '' || x === '.' || x === '..' || x === '.git');
export const remotePathOk = (p) => { const s = String(p || ''); return !!s && !/[\0\r\n\\'"`$]/.test(s) && (s.startsWith('/') || s === '~' || s.startsWith('~/')) && !s.split('/').includes('..'); };
export function parseLinks(text) {
  const links = [], bad = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    const l = raw.trim();
    if (!l) continue;
    const m = /^(.+?)\s*(?:->|→)\s*(.+)$/.exec(l);
    if (!m || !linkPathOk(m[1].trim()) || !remotePathOk(m[2].trim()) || links.some((x) => x.path === m[1].trim())) { bad.push(l); continue; }
    links.push({ path: m[1].trim(), target: m[2].trim() });
  }
  return { links, bad };
}
export const linksText = (links) => (links || []).map((l) => `${l.path} -> ${l.target}`).join('\n');
export const localRootOk = (p) => /^[A-Za-z]:[\\/]/.test(String(p || '').trim()) && !String(p).split(/[\\/]/).includes('..');
// ---------- P454: 경로 대응(이 PC 폴더 ↔ 원격 폴더) ----------
// 원격 폴더는 절대 posix만(~는 기계마다 달라 받지 않는다). 백엔드(machines.mjs normPaths)가 다시 거른다
export const remoteAbsOk = (p) => { const s = String(p || '').trim(); return s.startsWith('/') && !/[\0\r\n\\]/.test(s) && !s.split('/').includes('..'); };
export const samePath = (a, b) => String(a || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase() === String(b || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
// 저장해 보낼 목록: 같은 이 PC 폴더면 바꾼다(없으면 더한다), drop이면 뺀다
export function nextPaths(list, row, { drop = false } = {}) {
  const rest = (list || []).filter((r) => !samePath(r.local, row.local)).map((r) => ({ local: r.local, remote: r.remote, ro: !!r.ro }));
  return drop ? rest : [...rest, { local: String(row.local).trim().replace(/\\/g, '/'), remote: String(row.remote || '').trim(), ro: !!row.ro }];
}
export const sameRoot = (a, b) => String(a || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase() === String(b || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
// 저장해 보낼 목록: 같은 이 PC 저장소면 바꾼다(없으면 더한다), drop이면 뺀다
export function nextRepos(list, row, { drop = false } = {}) {
  const rest = (list || []).filter((r) => !sameRoot(r.local, row.local));
  return drop ? rest : [...rest, { local: String(row.local).trim(), clone: String(row.clone || '').trim(), links: row.links || [] }];
}
