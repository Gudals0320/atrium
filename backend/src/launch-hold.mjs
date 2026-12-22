// 막 띄운(깨우는 중인) 세션을 다시 맞추기(backend.mjs resync)가 끝난 것으로 적지 않게 한다.
// claude는 뜨고 몇 초 뒤에야 터미널 목록에 에이전트로 나타난다. 그 사이의 다시 맞추기(원격 기계가 붙음, 터미널이 다시 붙음)가 "목록에 없다"를 끝남으로 적으면
// 깨우기가 살아 있는 claude를 끄고 보낼 글을 취소했다(2026-12-14·15·18 PC가 켜진 직후).
// - 목록은 낡을 수 있다(원격 기계의 답까지 기다린다). 막 띄운 세션이 목록에 없으면 그 패널만 새로 묻는다(freshPane, freshAgent)
// - 그래도 없으면 두고(hold), 유예가 지나면 그 세션만 다시 맞춘다. 정말 끝난 것은 보통 끝 이벤트(agent_released)가 곧바로 알리고, 그것을 놓쳤으면 여기서 잡힌다
export const LAUNCH_GRACE_MS = 90000; // 깨우기 상한(sleep.mjs WAKE_READY_MS)과 같다
const RECHECK_MIN_MS = 5000;

const graceOf = (b) => (b.cfg && b.cfg.launchGraceMs) || LAUNCH_GRACE_MS;
// 깨우는 중이거나 막 띄운 세션인가(끝남으로 적힌 것은 아니다)
export function launching(b, s, now = Date.now()) {
  const rt = s.rt;
  if (!s.paneId || rt.exit || rt.sleep) return false;
  return !!s.waking || now - (rt.launchedAt || 0) < graceOf(b);
}
// 그 패널이 지금도 있는가. 묻는 사이 다른 패널로 옮겨 갔거나(에이전트를 띄우면 hc가 자리를 바꾼다) 확인하지 못했으면 있는 것으로 본다
export async function freshPane(b, s) {
  const id = s.paneId;
  if (typeof b.adapter.getPane !== 'function') return false; // 물을 수 없으면 목록을 믿는다
  try { await b.adapter.getPane(id); return true; } catch (e) { return s.paneId !== id || !(e && e.code === 'pane_not_found'); }
}
export async function freshAgent(b, s) {
  try { return (await b.adapter.getAgent(s.paneId)) || null; } catch { return null; }
}
// 끝남으로 적지 않고 둔다. 유예가 지나면 그 세션만 다시 맞춘다(세션마다 하나)
export function holdLaunch(b, s, now = Date.now()) {
  const checks = (b._launchChecks ||= new Map());
  if (checks.has(s.sessionId)) return;
  const left = (s.rt.launchedAt || 0) + graceOf(b) - now;
  const t = setTimeout(() => {
    checks.delete(s.sessionId);
    if (!b.sessions.has(s.sessionId) || !s.paneId || s.rt.exit || s.rt.term.present || !b.adapter.connected) return; // 끊겼으면 다시 붙을 때 맞춘다
    b.resync('launch check', { sessionId: s.sessionId }).catch((e) => b.log('launch check error', e.stack));
  }, left > 0 ? left + 50 : RECHECK_MIN_MS);
  if (t.unref) t.unref();
  checks.set(s.sessionId, t);
}
