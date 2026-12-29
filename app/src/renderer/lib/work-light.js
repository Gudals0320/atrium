// P107: 작업 중 테두리 빛. 판(캔버스)의 일하는 노드 둘레(.mt-node-run, styles.css P107 덩어리)
// - 판 설정 workLight(on: 늘 돈다, 기본 / system: 운영체제의 움직임 줄이기를 따른다 / off: 멈춘 상태 색 테두리)를 문서 뿌리 data-work-light로 옮긴다.
//   도는지는 CSS가 정한다(값이 없을 때도 켬으로 본다, system은 @media prefers-reduced-motion, 가벼운 판 html.mt-lite는 늘 멈춤 또는 숨김).
//   사용자의 PC는 Windows "애니메이션 효과"가 꺼져 있어 창이 늘 prefers-reduced-motion: reduce다. 운영체제 설정만 따르면 그 PC에서는 영원히 보이지 않아 기본을 켬으로 했다.
// - 내 대화가 판을 덮는 동안은 문서 뿌리 data-board-covered="1": 뒤의 판 노드 둘레를 멈춘다(보이지 않는데 합성이 매 프레임 돈다)
export const LIGHT_MODES = ['on', 'system', 'off'];
export const workLightOf = (settings) => (settings && LIGHT_MODES.includes(settings.workLight) ? settings.workLight : 'on');

const rootOf = (doc) => { const root = doc && doc.documentElement; return root && root.dataset ? root : null; };
const defDoc = () => (typeof document !== 'undefined' ? document : null);

// 설정 값을 문서 뿌리에 적는다(PC 창·웹·휴대폰이 같은 판 설정을 따른다). 문서가 없어도 던지지 않는다
export function applyWorkLight(settings, doc = defDoc()) {
  const root = rootOf(doc);
  if (!root) return null;
  const mode = workLightOf(settings);
  if (root.dataset.workLight !== mode) root.dataset.workLight = mode;
  return mode;
}

// 판을 덮는 화면이 열렸는지를 문서 뿌리에(뒤의 판 노드 둘레를 멈춘다). 닫으면 지운다
export function applyCover(open, doc = defDoc()) {
  const root = rootOf(doc);
  if (!root) return null;
  if (open) root.dataset.boardCovered = '1'; else delete root.dataset.boardCovered;
  return !!open;
}

// P127: 판을 움직이는 동안(휠 확대·축소, 끌기, 코드·손가락 이동) 판 노드의 작업 중 둘레(.mt-node-run)를 멈춘다.
//   P124 측정에서 일하는 노드 여섯의 도는 둘레가 끌기 바쁨의 약 18%(스타일·프리페인트·layerize)였다. 움직이는 동안에는 둘레가 돌아도 눈에 잘 들지 않는다.
//   문서 뿌리 data-board-moving="1"을 달면 CSS가 회전판을 animation-play-state: paused로 둔다(회전판의 모양·색은 그대로라 작업 중 테두리는 보인다).
//   마지막 움직임 뒤 MOTION_REST_MS가 지나면 떼어 멈춘 자리에서 이어서 돌린다(화면 밖 둘레도 따로 멈춘다, SessionNode RunRing).
//   workLight 끔·Windows 설정 따름(움직임 줄이기)·가벼운 판은 원래 돌지 않으므로 바뀌는 것이 없다.
// 다시 돌기까지 기다림. 휠은 칸 사이가 50~150ms라 그 사이에 돌았다 멈췄다 하지 않게 넉넉히 둔다
export const MOTION_REST_MS = 400;
export function motionPauser({ doc = defDoc(), rest = MOTION_REST_MS, now = () => performance.now(), setT = setTimeout, clearT = clearTimeout } = {}) {
  const root = rootOf(doc);
  let moving = false;
  let last = 0; // 마지막 움직임 시각
  let timer = 0;
  const resume = () => {
    if (timer) { clearT(timer); timer = 0; }
    if (!moving) return;
    moving = false;
    if (root) delete root.dataset.boardMoving;
  };
  const tick = () => {
    timer = 0;
    const wait = last + rest - now();
    if (wait > 1) { timer = setT(tick, wait); return; }
    resume();
  };
  return {
    // 판 화면 변환이 바뀔 때마다 부른다(매 프레임일 수 있어 타이머는 하나만 두고 시각만 적는다)
    moved() {
      if (!root) return;
      last = now();
      if (!moving) { moving = true; root.dataset.boardMoving = '1'; }
      if (!timer) timer = setT(tick, rest);
    },
    get moving() { return moving; },
    dispose: resume,
  };
}
