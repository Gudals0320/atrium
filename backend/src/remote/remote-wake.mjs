// P455: 원격 기계 세션의 깨우기·다시 열기·되살리기가 함께 쓰는 것. 판(backend.mjs)·잠재우기(sleep.mjs)·다시 열기(user-close.mjs, recall.mjs)가 부른다.
// - 같은 기계(sessionMachine: 패널·키·판 기록의 harnessPlan.machine), 같은 원격 폴더(s.cwd)에 새 작업 공간을 만든다. 대화는 startHarness(resume)가 --conversation <ID>로 잇는다
// - 기계에 닿지 않으면(통로·원격 hc가 끊김, 개발자 스위치 꺼짐) 실패(code machine_offline)한다. 저절로 깨우기는 보낼 글을 남기고, 부모에게 한 번 알리고,
//   그 기계가 다시 연결되면(machineBack) 까닭을 지워 대기열이 다시 깨운다
import { sessionMachine } from './machines.mjs';
import { keyed } from '../msg.mjs';
import { boardLang, langFor } from '../notice-lang.mjs';
import { BOARD_PREFIX } from '../text.mjs';
import { makeT } from '../texts/index.mjs';
import { TEXTS } from '../texts/sessions.mjs';

const T = makeT(TEXTS, 'sessions');
const apiError = (code, message) => Object.assign(new Error(message), { code });

// 지금 그 기계에 닿는가
export const machineReachable = (b, name) => !!(name && b.machines && typeof b.machines.reachable === 'function' && b.machines.reachable(name));
// 닿지 않을 때의 오류(판 언어 글). 스위치가 꺼졌으면 그 까닭
export function machineOfflineError(b, name) {
  const off = !(b.machines && b.machines.on_);
  const msg = T(boardLang(b), off ? 'wake.machinesOff' : 'wake.machineOffline', { machine: name }); // 창 열쇠와 섞이지 않게 글을 먼저 짓는다(p16-i18n)
  const err = apiError('machine_offline', msg);
  return off ? keyed(err, 'p447.err.machinesOff', {}) : keyed(err, 'p447.err.machineOffline', { name });
}
// 원격 기계에 새 작업 공간(패널). 폴더가 없으면 hc가 셸을 못 띄운다(ENOENT) → 알아볼 말로
export async function createRemotePane(b, machine, cwd, label) {
  if (!machineReachable(b, machine)) throw machineOfflineError(b, machine);
  return b.adapter.createWorkspace({ machine, cwd, label }).catch((e) => {
    if (/No such file or directory|os error 2/.test(String(e && e.message))) { const msg = T(boardLang(b), 'wake.machineNoFolder', { machine, path: cwd }); throw keyed(apiError('no_folder', msg), 'p447.err.machineNoFolder', { name: machine, path: cwd }); }
    throw e;
  });
}
// 저절로 깨우지 못한 세션의 부모에게 한 번(잠든 동안 한 번) 알린다 → 보냈는가
export function tellParentOffline(b, s, machine) {
  const z = s.rt && s.rt.sleep;
  if (z && z.offlineTold) return false;
  if (z) { z.offlineTold = Date.now(); try { b.store.saveRuntime(s.sessionId, s.rt); } catch {} }
  const p = s.parentSessionId && b.sessions ? b.sessions.get(s.parentSessionId) : null;
  const d = p && !p.closedAt && b.queue && typeof b.queue.enqueue === 'function' ? b.queue.enqueue(p.sessionId, `${BOARD_PREFIX} ${T(langFor(b, p), 'wake.offlineParent', { name: s.name, machine })}`) : null;
  if (d) try { b.store.addEvent(s.sessionId, 'wake_offline_told', { parent: p.name, machine, deliveryId: d.deliveryId }); } catch {} // 부모가 없으면 알릴 곳이 없다(까닭은 노드에 보인다)
  return !!d;
}
// 기계가 다시 연결됐다: 그 기계에서 "닿지 않아" 깨우지 못한 잠든 세션의 까닭을 지운다(보낼 글이 남았으면 잠재우기 tick이 깨운다) → 지운 수
export function machineBack(b, name) {
  if (!machineReachable(b, name)) return 0; // 통로가 잠깐 섰다 다시 끊긴 것(연결 이벤트만 오고 라우터는 아직 못 닿음)이면 까닭을 두어 깨우기를 되풀이하지 않는다
  let n = 0;
  for (const s of b.sessions.values()) {
    const z = s.rt && s.rt.sleep;
    if (!z || !z.error || z.error.code !== 'machine_offline' || sessionMachine(s) !== name) continue;
    s.rt.sleep = { ...z, error: undefined }; // offlineTold는 둔다: 연결이 깜빡여도 부모에게는 잠든 동안 한 번(깨면 rt.sleep째 지워진다)
    try { b.store.saveRuntime(s.sessionId, s.rt); } catch {}
    try { b.store.addEvent(s.sessionId, 'wake_retry_ready', { machine: name }); } catch {}
    if (b.broadcastSession) b.broadcastSession(s, { cause: 'machine:back' });
    n++;
  }
  return n;
}
