// 화면의 움직임(미끄러지기, 옅어지기)을 멈출 것인가. 판 설정 workLight를 따른다(work-light.js가 문서 뿌리 data-work-light에 적는다):
//   on(기본, 값이 없을 때도): 늘 움직인다 / system: 운영체제의 움직임 줄이기를 따른다 / off: 움직이지 않는다
// 사용자의 PC는 Windows "애니메이션 효과"가 꺼져 있어 창이 늘 prefers-reduced-motion: reduce다. 그것만 보면 그 PC에서는 어떤 움직임도 보이지 않는다.
// CSS 쪽은 같은 뜻을 html[data-work-light="off"]와 @media (prefers-reduced-motion: reduce) { html[data-work-light="system"] … }로 적는다
export function isStill(doc = typeof document !== 'undefined' ? document : null, media = typeof matchMedia === 'function' ? (q) => matchMedia(q) : null) {
  const root = doc && doc.documentElement, mode = root && root.dataset ? root.dataset.workLight : null;
  if (mode === 'off') return true;
  return mode === 'system' && !!media && !!media('(prefers-reduced-motion: reduce)').matches;
}
