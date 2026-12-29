// 멈추기(session.stopTurn)의 누름과 결과. 읽기 화면의 떠 있는 단추(ReadView.jsx StopButton)와 "내 대화" 입력칸의 단추·⋯ 메뉴(MyTalks.jsx)가 같이 쓴다.
// k: ready | busy(멈추는 중) | slow(5초가 지나도 그대로) | no(why: 까닭). 판단은 lib/read-view.js. 누른 것은 세션마다 하나라 메뉴에서 눌러도 입력칸 곁에 "멈추는 중"과 까닭이 보인다
import { useEffect, useState, useSyncExternalStore } from 'react';
import { api } from './api.js';
import { canStop, stopPress, stopView, STOP_WHY, STOP_SLOW_MS } from './lib/read-view.js';

const presses = new Map(), subs = new Set();
const put = (id, p) => { if (p) presses.set(id, p); else presses.delete(id); for (const f of [...subs]) f(); };
const sub = (f) => { subs.add(f); return () => subs.delete(f); };

export function stopTurn(s) {
  const id = s.sessionId; if (stopView(presses.get(id) || null, s).k === 'busy') return;
  const p = stopPress(s), no = (why) => { const c = presses.get(id); if (c && c.at === p.at) put(id, { ...c, no: why }); };
  put(id, p);
  api.call('session.stopTurn', { session: id }).then((r) => { if (r && !r.sent && STOP_WHY.includes(r.reason)) no(r.reason); }).catch(() => no('failed'));
}
// → { on(멈출 수 있음), k, note(보일 까닭의 열쇠: read.stop.*, 없으면 null), go }
export function useStop(s, turn = null) {
  const id = s.sessionId, press = useSyncExternalStore(sub, () => presses.get(id) || null), [, tick] = useState(0);
  const on = canStop(s, turn), x = on ? stopView(press, s) : { k: 'ready' };
  useEffect(() => { if (x.k !== 'busy') return undefined; const h = setTimeout(() => tick((n) => n + 1), STOP_SLOW_MS + 50); return () => clearTimeout(h); }, [x.k, press]);
  useEffect(() => { if (!on && presses.has(id)) put(id, null); }, [on, id]);
  return { on, k: x.k, note: x.k === 'slow' ? 'slow' : x.k === 'no' ? x.why : null, go: () => stopTurn(s) };
}
