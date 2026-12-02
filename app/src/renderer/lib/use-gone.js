// P429: 끝낸 카드의 자리표 상태(PC 할 일 목록 Decisions.jsx DecisionList·휴대폰 페이지 MobileApp.jsx Home이 같이 쓴다. 셈은 lib/decisions.js withGone)
// 자리표는 포인터가 목록(앵커의 부모 요소) 밖에 GONE_MS 머물면 함께 접는다(P438: 단추가 있는 자리표 keepsStub는 남긴다. held = 판의 세션별 붙잡힌 답 수). 누르면(pointerdown) 안으로 친다. 터치는 손을 떼면 pointerleave가 와서 GONE_MS 뒤 접힌다.
import { useCallback, useEffect, useRef, useState } from 'react';
import { GONE_MS, addGone, keepsStub } from './decisions.js';

export function useGone(held = null, ms = GONE_MS) {
  const [gone, setGone] = useState([]);
  const [inside, setInside] = useState(false);
  const anchor = useRef(null);
  useEffect(() => {
    const el = anchor.current && anchor.current.parentElement;
    if (!el) return undefined;
    const on = () => setInside(true);
    const off = () => setInside(false);
    el.addEventListener('pointerenter', on); el.addEventListener('pointerdown', on); el.addEventListener('pointerleave', off);
    return () => { el.removeEventListener('pointerenter', on); el.removeEventListener('pointerdown', on); el.removeEventListener('pointerleave', off); };
  }, []);
  useEffect(() => {
    if (!gone.length || inside) return undefined;
    const id = setTimeout(() => setGone((x) => { const k = x.filter((g) => keepsStub(g, held)); return k.length === x.length ? x : k; }), ms);
    return () => clearTimeout(id);
  }, [gone, inside, ms, held]);
  const add = useCallback((g) => setGone((x) => addGone(x, g)), []);
  const patch = useCallback((id, p) => setGone((x) => x.map((g) => (g.d.id === id ? { ...g, ...p } : g))), []);
  const patchSession = useCallback((sid, p) => setGone((x) => x.map((g) => (g.d.sessionId === sid ? { ...g, ...p } : g))), []); // P438: 지금 보내기는 그 세션의 붙잡힌 답을 모두 보낸다
  return { gone, add, patch, patchSession, anchor };
}
