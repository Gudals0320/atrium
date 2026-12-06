// P447: 원격 기계(Tailscale 등으로 ssh가 닿는 리눅스 PC) 모델. 순수 함수만 둔다(창도 일부를 그대로 묶어 쓸 수 있게 node 모듈을 부르지 않는다).
// - 기계 = { name, target }. name은 판 안의 이름이고 패널 ID·작업 공간 ID·워크스페이스 키에 들어가므로 짧은 [a-z0-9-]만 받는다(2~24자, 드라이브 문자와 겹치지 않게 2자 이상).
//   target은 ssh가 받는 대상(사용자 ~/.ssh/config의 Host 별칭 등)이다. 판은 ssh 키를 만들거나 옮기지 않는다
// - 패널 ID: 원격 hc의 터미널 주소 앞에 기계 이름과 /를 붙인다(`box/t7`). 작업 공간도 같다(`box/hw-…`). 이 PC의 패널(`t7`)과 옛 herdr 패널(`1:2`)은 /가 없다
// - 워크스페이스 키·뿌리: `<기계>:<posix 경로>`(`box:/home/u/x`). Windows 경로로 풀지 않는다(path.resolve는 /home/…을 E:/home/…으로 바꾼다)
// - 원격은 AGY만 띄운다(사람 결정: claude code 원격은 아직 지원하지 않는다)
export const MACHINE_NAME_RE = /^[a-z0-9][a-z0-9-]{1,23}$/;
export const RESERVED_NAMES = new Set(['local', 'this', 'pc', 'all', 'none']);
export const REMOTE_KINDS = new Set(['agy']);
// ssh 대상: 공백·따옴표·셸 글자 없이(ssh 인자 하나로 넘긴다). user@host, host:port 꼴과 Host 별칭
export const SSH_TARGET_RE = /^[A-Za-z0-9._@:[\]%+-]{1,200}$/;

export function machineNameError(name, taken = []) {
  const n = String(name || '');
  if (!MACHINE_NAME_RE.test(n)) return 'machineNameBad';
  if (RESERVED_NAMES.has(n)) return 'machineNameReserved';
  if (taken.some((t) => String(t).toLowerCase() === n)) return 'machineNameTaken';
  return null;
}
export function sshTargetError(target) {
  const t = String(target || '');
  if (!SSH_TARGET_RE.test(t) || t.startsWith('-')) return 'machineTargetBad'; // -로 시작하면 ssh가 옵션으로 읽는다
  return null;
}

// 패널 ID ↔ (기계, 원격 주소)
export const remotePaneId = (machine, address) => `${machine}/${address}`;
export function splitRemote(id) {
  const s = String(id || '');
  const i = s.indexOf('/');
  if (i <= 0) return null;
  const machine = s.slice(0, i);
  if (!MACHINE_NAME_RE.test(machine)) return null;
  return { machine, id: s.slice(i + 1) };
}
export const machineOfPane = (paneId) => { const r = splitRemote(paneId); return r ? r.machine : null; };
// 세션이 원격 기계의 것인가 → 기계 이름 | null. 패널 ID(깨어 있을 때) → 워크스페이스 키 → 띄울 때 값 → P455: 판 기록에 남긴 기계(harnessPlan.machine).
// 잠든 원격 세션은 패널이 없고 워크스페이스 키가 이 PC 것일 수 있어(원격 하위를 부모 상자에 넣을 때) 판 기록의 기계로 알아본다
export const sessionMachine = (s) => (s ? machineOfPane(s.paneId) || machineOfKey(s.workspaceKey) || s.machine || (s.harnessPlan && MACHINE_NAME_RE.test(String(s.harnessPlan.machine || '')) ? s.harnessPlan.machine : null) || null : null);

// 원격 경로: posix 절대 경로만(~는 원격 홈으로 푼다). 겹친·끝 /를 뺀다. 상대 경로·..·NUL은 받지 않는다
export function remotePath(p, home = null) {
  let s = String(p || '').trim();
  if (!s) return null;
  if (s === '~' || s.startsWith('~/')) { if (!home) return null; s = home.replace(/\/+$/, '') + s.slice(1); }
  if (!s.startsWith('/') || /\0|\\/.test(s)) return null;
  s = s.replace(/\/{2,}/g, '/');
  if (s.length > 1) s = s.replace(/\/+$/, '');
  if (s.split('/').includes('..')) return null;
  return s;
}
// 보이는 경로: 홈 아래면 ~로(`box:~/x`)
export function remoteDisplay(machine, p, home = null) {
  const s = String(p || '');
  const h = home ? home.replace(/\/+$/, '') : null;
  const short = h && (s === h || s.startsWith(h + '/')) ? '~' + s.slice(h.length) : s;
  return `${machine}:${short}`;
}
// 워크스페이스(판의 리포지토리 묶음): 원격은 폴더 하나 = 워크스페이스 하나. 키는 소문자로 맞추지 않는다(리눅스 경로는 대소문자를 가린다)
export const remoteWorkspaceKey = (machine, p) => `${machine}:${p}`;
export function remoteWorkspace(machine, p) { return { key: remoteWorkspaceKey(machine, p), kind: 'folder', root: remoteWorkspaceKey(machine, p), machine }; }
// 키·뿌리가 원격인가: `<기계 이름>:/`(드라이브 문자는 한 글자라 기계 이름 규칙(2자 이상)과 겹치지 않는다)
export function machineOfKey(key) {
  const m = /^([a-z0-9][a-z0-9-]{1,23}):\//.exec(String(key || ''));
  return m ? m[1] : null;
}
export const isRemoteKey = (key) => !!machineOfKey(key);

// 원격에 띄울 수 있는 종류인가 → null | 까닭 열쇠
export function remoteKindError(kind, { command = null, shell = false } = {}) {
  if (shell) return 'machineShellOnly';
  if (command) return 'machineNoCommand';
  if (!REMOTE_KINDS.has(String(kind || ''))) return 'machineAgyOnly';
  return null;
}

// 원격 hc 폴더(판마다 따로): ~/.atrium-remote/<판 터미널 세션 이름>. 세션 이름은 판이 정한 [A-Za-z0-9._-]
export const REMOTE_ROOT = '.atrium-remote';
export function remoteDirOf(session) {
  if (!/^[A-Za-z0-9._-]{1,64}$/.test(String(session || ''))) throw new Error(`bad terminal session name: ${session}`);
  return `${REMOTE_ROOT}/${session}`; // 홈 기준 상대(원격 셸이 홈에서 시작한다)
}

// 원격 터미널 env: 원격 로그인 셸의 env(판이 연결 시험 때 읽은 것)에서 판·hc가 쓰는 것만 뺀다. 판(Windows)의 env·PATH는 넣지 않는다.
// TERM은 판 화면에 맞게 둔다
const DROP_REMOTE = /^(HC_|ATRIUM_|HERDR_|MTASK_|SSH_|XDG_SESSION_ID$|_$|SHLVL$|OLDPWD$|PWD$)/;
export function remoteTermEnv(loginEnv = {}) {
  const out = {};
  for (const [k, v] of Object.entries(loginEnv || {})) if (!DROP_REMOTE.test(k) && typeof v === 'string') out[k] = v;
  out.TERM = 'xterm-256color';
  if (!out.LANG) out.LANG = 'C.UTF-8';
  return out;
}
// `env -0` 출력 → 객체
export function parseEnv0(text) {
  const out = {};
  for (const part of String(text || '').split('\0')) { const i = part.indexOf('='); if (i > 0) out[part.slice(0, i)] = part.slice(i + 1); }
  return out;
}

// 판 설정에 저장하는 꼴로 다듬는다(모르는 칸은 버린다)
export function normMachines(list) {
  const out = [];
  for (const m of Array.isArray(list) ? list : []) {
    if (!m || machineNameError(m.name, out.map((x) => x.name)) || sshTargetError(m.target)) continue;
    out.push({ name: m.name, target: m.target, addedAt: Number(m.addedAt) || 0 });
  }
  return out;
}

// P453: ssh 대상과 ~/.ssh/config의 Host 별칭이 대소문자만 다른가(Windows OpenSSH는 Host를 대소문자 구분으로 맞춘다).
//   실제 판 12-06: 대상 'BOX', 설정 'Host box' → 설정을 못 써 Windows 사용자·기본 키로 붙다가 비밀번호 없이 로그인 실패.
//   판은 대상을 바꾸지 않고(소문자로 고치지 않는다) 안내 한 줄만 낸다. 와일드카드(*, ?)·부정(!) 패턴은 보지 않는다
export function sshHostAliases(configText) {
  const out = [];
  for (const line of String(configText || '').split(/\r?\n/)) {
    const m = /^\s*host(?:\s*=\s*|\s+)(.+)$/i.exec(line);
    if (!m) continue;
    for (const w of m[1].replace(/#.*$/, '').trim().split(/\s+/)) {
      const a = w.replace(/^"(.*)"$/, '$1');
      if (a && !/[*?!]/.test(a)) out.push(a);
    }
  }
  return out;
}
// → { alias, target(별칭으로 바꾼 대상) } | null. 대상 꼴: [user@]host[:port]
export function sshCaseHint(target, configText) {
  const t = /^(?:([^@]+)@)?([^:@]+)(?::(\d+))?$/.exec(String(target || ''));
  if (!t) return null;
  const host = t[2];
  const aliases = sshHostAliases(configText);
  if (aliases.includes(host)) return null;
  const alias = aliases.find((a) => a.toLowerCase() === host.toLowerCase());
  if (!alias) return null;
  return { alias, target: `${t[1] ? t[1] + '@' : ''}${alias}${t[3] ? ':' + t[3] : ''}` };
}

// ---------- P454: 세션의 기계, 경로 대응(이 PC 폴더 ↔ 원격 폴더), 찾은 대응 ----------
// 세션의 기계는 위 sessionMachine(P455가 판 기록의 기계까지 보게 넓혔다)을 쓴다

const winSlash = (p) => String(p || '').trim().replace(/\\/g, '/').replace(/\/{2,}/g, '/');
const winKey = (p) => winSlash(p).replace(/\/+$/, '').toLowerCase();
// 이 PC 폴더: 드라이브 절대 경로(`X:/…`)만, ..·줄바꿈 없음 → '/'로 맞춘 꼴 | null
export function localPathOf(p) {
  let s = winSlash(p);
  if (!/^[A-Za-z]:\//.test(s) || /[\0\r\n]/.test(s) || s.split('/').includes('..')) return null;
  if (s.length > 3) s = s.replace(/\/+$/, '');
  return s[0].toUpperCase() + s.slice(1);
}
export const PATHS_MAX = 50;
// 판 기록(meta remoteMachinePaths)에 두는 꼴: [{ local: 'X:/…', remote: '/…', ro }]. 원격은 절대 posix 경로만(~는 기계마다 다르므로 받지 않는다). 같은 이 PC 폴더는 뒤의 것이 이긴다
export function normPaths(list) {
  const out = new Map();
  for (const r of Array.isArray(list) ? list : []) {
    const local = r ? localPathOf(r.local) : null;
    const remote = r && String(r.remote || '').startsWith('/') ? remotePath(r.remote) : null;
    if (!local || !remote) continue;
    out.set(local.toLowerCase(), { local, remote, ro: !!r.ro });
  }
  return [...out.values()].slice(0, PATHS_MAX);
}
const under = (key, rootKey) => key === rootKey || key.startsWith(rootKey.endsWith('/') ? rootKey : rootKey + '/');
// 이 PC 폴더 → { row, remote(그 안의 같은 아래 경로) } | null. 가장 긴 뿌리가 이긴다(이 PC 쪽은 대소문자를 가리지 않는다)
export function mapToRemote(paths, local) {
  const s = localPathOf(local);
  if (!s) return null;
  const k = s.toLowerCase();
  let best = null;
  for (const r of normPaths(paths)) { const rk = r.local.toLowerCase(); if (under(k, rk) && (!best || rk.length > best.row.local.length)) best = { row: r }; }
  if (!best) return null;
  const sub = s.slice(best.row.local.replace(/\/+$/, '').length).replace(/^\/+/, '');
  return { row: best.row, remote: sub ? `${best.row.remote.replace(/\/+$/, '')}/${sub}` : best.row.remote, ro: best.row.ro };
}
// 원격 폴더 → { row, local } | null(리눅스 쪽은 대소문자를 가린다)
export function mapToLocal(paths, remote) {
  const s = remotePath(remote);
  if (!s) return null;
  let best = null;
  for (const r of normPaths(paths)) if (under(s, r.remote) && (!best || r.remote.length > best.row.remote.length)) best = { row: r };
  if (!best) return null;
  const sub = s.slice(best.row.remote.replace(/\/+$/, '').length).replace(/^\/+/, '');
  return { row: best.row, local: sub ? `${best.row.local.replace(/\/+$/, '')}/${sub}` : best.row.local, ro: best.row.ro };
}
// 원격 /proc/mounts → SMB 마운트 [{ server, addr, share, sub, mount, ro }]. 마운트 자리의 \040 꼴(공백 등)은 푼다
const unOctal = (s) => String(s).replace(/\\([0-7]{3})/g, (_, o) => String.fromCharCode(parseInt(o, 8)));
export function parseMounts(text) {
  const out = [];
  for (const line of String(text || '').split('\n')) {
    const f = line.trim().split(/\s+/);
    if (f.length < 4 || !/^(cifs|smb3)$/.test(f[2])) continue;
    const m = /^\/\/([^/]+)\/([^/]+)(?:\/(.*))?$/.exec(unOctal(f[0]));
    if (!m) continue;
    const opts = f[3].split(',');
    const addr = (opts.find((o) => o.startsWith('addr=')) || '').slice(5) || null;
    out.push({ server: m[1], addr, share: m[2], sub: (m[3] || '').replace(/\/+$/, ''), mount: unOctal(f[1]), ro: opts.includes('ro') });
  }
  return out;
}
// 찾은 대응: 원격 SMB 마운트 가운데 서버가 이 PC(주소·이름)이고 공유 이름이 이 PC 공유와 같은 것 → [{ local, remote, ro, share, server }]
//   shares: [{ name, path }](이 PC 공유, $로 끝나는 관리 공유는 뺀다), hosts: 이 PC 주소·이름(소문자로 비교)
export function matchShares({ mounts = [], shares = [], hosts = [] } = {}) {
  const hs = new Set(hosts.map((h) => String(h).toLowerCase()).filter(Boolean));
  const mine = (m) => hs.has(String(m.server).toLowerCase()) || hs.has(String(m.server).toLowerCase().split('.')[0]) || (m.addr && hs.has(String(m.addr).toLowerCase()));
  const out = [];
  for (const m of mounts) {
    if (!mine(m)) continue;
    const sh = shares.find((x) => x && x.name && !String(x.name).endsWith('$') && String(x.name).toLowerCase() === String(m.share).toLowerCase());
    const base = sh ? localPathOf(sh.path) : null;
    const remote = remotePath(m.mount);
    if (!base || !remote) continue;
    const local = m.sub ? localPathOf(`${base.replace(/\/+$/, '')}/${m.sub}`) : base;
    if (local) out.push({ local, remote, ro: !!m.ro, share: sh.name, server: m.server });
  }
  return out;
}
