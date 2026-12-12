// 세션 맵 연결 표지의 휴대폰 쪽 고르기(MobileMap.jsx 휴대폰 맵 탭, PhoneMap.jsx 좁은 창 맵). PC 세션 맵(MissionLineage.jsx)은 고른 카드(@태그)와 마우스 올리기를 쓴다.
// 휴대폰에는 마우스 올리기가 없고 카드 누르기는 세션을 연다. 그래서 표지를 누르면 그 카드를 고른다(숨은 선을 그리고 상대 카드를 빛낸다):
//   연결이 하나면 상대 카드로 옮겨 가고, 여럿이면 표지 아래 목록을 펼친다(줄을 누르면 그 카드로). 맵의 빈 곳을 누르면 고르기를 푼다(clear).
import { useCallback, useMemo, useState } from 'react';
import { linkBadges, linkHot } from './mission-lineage.js';

export function useTapLinks(lay, t, wsNameOf, goTo) {
  const [sel, setSel] = useState(null);
  const [open, setOpen] = useState(null);
  const badges = useMemo(() => linkBadges(lay, t, wsNameOf), [lay, t]); // eslint-disable-line react-hooks/exhaustive-deps
  const hot = useMemo(() => linkHot(lay, sel && lay && lay.cards.has(sel) ? [sel] : []), [lay, sel]);
  const onLink = useCallback((id, target) => {
    setSel(id);
    if (target) { setOpen(null); goTo(target); return; }
    const b = badges.get(id);
    if (b && b.one) { setOpen(null); goTo(b.one.id); return; }
    setOpen((cur) => (cur === id ? null : id));
  }, [badges, goTo]);
  const clear = useCallback(() => { setSel(null); setOpen(null); }, []);
  return { badges, hot, sel, open, onLink, clear };
}
