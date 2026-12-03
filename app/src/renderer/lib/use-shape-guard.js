// P439: 누름 보호. 할 일 목록(PC 알약 목록·휴대폰 시트·휴대폰 홈·세션 맵 미니 창)의 모양(보이는 줄 차례, lib/decisions.js shapeKey)이 바뀐 뒤
// GUARD_MS 안의 포인터 누름은 카드 단추에 닿지 않는다(#964: 답한 카드가 빠지며 아래 카드가 올라와 다음 누름이 다른 카드에 갔다).
// 처음 그릴 때는 걸지 않는다(목록을 연 직후의 누름은 사람이 본 자리다). 키보드(Enter·Space로 누른 단추, click.detail 0)는 막지 않는다.
// 막는 동안 settling = true(목록을 살짝 흐리게, 움직임 없음). 쓰는 곳: 목록 상자에 { onPointerDownCapture, onClickCapture }와 data-settling.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { GUARD_MS, guardBlocks } from './decisions.js';

const pressable = (el) => !!(el && el.closest && el.closest('button, input, select, textarea, a, [role="button"]'));

export function useShapeGuard(key, ms = GUARD_MS) {
  const at = useRef(null); // 모양이 바뀐 때
  const prev = useRef(key);
  const blockedDown = useRef(false);
  const [settling, setSettling] = useState(false);
  useLayoutEffect(() => {
    if (prev.current === key) return;
    prev.current = key;
    at.current = Date.now();
    setSettling(true);
  }, [key]);
  useEffect(() => {
    if (!settling) return undefined;
    const left = Math.max(0, (at.current || 0) + ms - Date.now());
    const id = setTimeout(() => setSettling(false), left);
    return () => clearTimeout(id);
  }, [settling, key, ms]);
  const onPointerDownCapture = useCallback((e) => {
    blockedDown.current = guardBlocks(Date.now(), at.current, ms) && pressable(e.target);
    if (blockedDown.current) { e.preventDefault(); e.stopPropagation(); }
  }, [ms]);
  const onClickCapture = useCallback((e) => {
    if (e.detail === 0) return; // 키보드로 누른 단추
    if (blockedDown.current) { blockedDown.current = false; e.preventDefault(); e.stopPropagation(); }
  }, [ms]);
  return { settling, onPointerDownCapture, onClickCapture };
}
