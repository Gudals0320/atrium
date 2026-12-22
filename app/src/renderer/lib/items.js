// P6c 창 쪽 순수 규칙: 메모·칸반 노드의 워크스페이스 소속(놓은 자리), Thread 결과 글. 단위 시험이 있다(test/p6c-lib.test.mjs).
import { t as tr } from './i18n.js';

// 열쇠 → 글(P16). 객체처럼 읽되 그때의 언어로 돌려준다(RESULT_PHASE[r.phase])
const labelMap = (ns, keys) => new Proxy({}, {
  get: (_, k) => (typeof k === 'string' && keys.includes(k) ? tr(`${ns}.${k}`) : undefined),
  has: (_, k) => keys.includes(k),
  ownKeys: () => keys,
  getOwnPropertyDescriptor: (_, k) => (keys.includes(k) ? { enumerable: true, configurable: true, value: tr(`${ns}.${k}`) } : undefined),
});

// 놓은 노드의 워크스페이스. regions: Map key → 영역(그 노드를 빼고 계산한 것).
// 가운데가 든 영역. 없으면 margin 안으로 가장 가까운 영역(영역은 안의 노드를 바짝 감싸 빈 안쪽이 거의 없으므로, 영역 바로 옆에 놓아도 그 소속으로 본다). 둘 다 없으면 null
export function wsAt(rect, regions, margin = 0) {
  const cx = rect.x + rect.w / 2, cy = rect.y + rect.h / 2;
  let best = null;
  for (const [key, r] of regions) {
    const inside = cx >= r.x && cx <= r.x + r.w && cy >= r.y && cy <= r.y + r.h;
    const gap = Math.max(0, r.x - (rect.x + rect.w), rect.x - (r.x + r.w), r.y - (rect.y + rect.h), rect.y - (r.y + r.h)); // 사각형 사이 거리(겹치면 0)
    if (!inside && gap > margin) continue;
    const score = inside ? -1 / (r.w * r.h) : gap; // 가운데가 든 영역이 먼저(겹치면 작은 영역), 그다음 가까운 영역
    if (!best || score < best.score) best = { key, score };
  }
  return best ? best.key : null;
}

// Thread 결과 단계 글(thread.mjs resultPhase)
export const RESULT_PHASE = labelMap('items.resultPhase', ['delivering', 'running', 'done', 'failed', 'abandoned', 'cancelled']);
export const ITEM_PHASE = labelMap('items.itemPhase', ['active', 'done', 'partial', 'failed']);
export const SOURCE_LABEL = labelMap('items.source', ['bar', 'output', 'loop', 'atrium', 'mtask', 'entry']); // loop: 걷은 루프가 남긴 옛 줄. entry: 바깥 입구가 보낸 글(줄의 via = 입구 이름)

