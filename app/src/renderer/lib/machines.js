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
// 세션의 원격 기계 표시(노드·세션 맵·휴대폰): s.machine = { name, state, cwd } | null → { name, cwd, down }
export function machineBadge(s) {
  const m = s && s.machine;
  if (!m || !m.name) return null;
  return { name: m.name, cwd: m.cwd || null, down: m.state !== 'connected', state: m.state || 'offline' };
}
