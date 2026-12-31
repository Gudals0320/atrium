// 휴대폰 세션 화면의 대기 글과 세션 상세 조회(감사 결함 묶음 E: 창 09·10, 원격 R2·R6).
// - 대기 글: 이벤트(delivery)는 덮어쓰고 받은 차례(_n)와 시각(_at)을 단다. 세션 상세(phone.session) 답은 그 세션의 지금 활성 목록 전부라,
//   그 세션의 항목을 답으로 바꾼다(답에 없으면 지운다). 요청을 보낸 뒤(_n > since)에 이벤트로 바뀐 항목과 다른 세션 항목은 그대로 둔다.
//   끝난 글은 짧은 알림용으로 기한(DONE_KEEP_MS)·수량(DONE_MAX)까지만 남긴다
// - 취소: 판이 알려 준 cancellable(backend delivery.mjs cancellable)을 따르고, 모르면 대기 중(queued)만
// - 상세 조회: 너무 잦지 않게(gap) 모으고, 키 뒤 지연 조회(after)까지 화면을 떠날 때(stop) 모두 취소한다
import { FINAL } from './delivery-queue.js';

export const DONE_KEEP_MS = 60000;
export const DONE_MAX = 30;

// 끝난 글 정리(기한이 지났거나 수량을 넘은 것부터). 바꾼 Map을 돌려준다
export function pruneDone(m, now = Date.now()) {
  const done = [...m.values()].filter((d) => FINAL.has(d.status));
  if (!done.length) return m;
  const out = new Map(m);
  done.sort((a, b) => (a._at || 0) - (b._at || 0));
  done.forEach((d, i) => { if (now - (d._at || 0) > DONE_KEEP_MS || done.length - i > DONE_MAX) out.delete(d.deliveryId); });
  return out;
}
// 이벤트 하나
export function putEvent(m, d, n, now = Date.now()) {
  if (!d || !d.deliveryId) return m;
  const out = new Map(m);
  out.set(d.deliveryId, { ...(out.get(d.deliveryId) || {}), ...d, _n: n, _at: now });
  return FINAL.has(d.status) ? pruneDone(out, now) : out;
}
// 세션 상세 답(그 세션의 활성 목록 전부). since: 요청을 보낼 때의 차례(deliveryMark)
export function putSnapshot(m, sessionId, list, since, n, now = Date.now()) {
  const out = new Map();
  for (const [id, d] of m) if (d.sessionId !== sessionId || (d._n || 0) > since) out.set(id, d);
  for (const d of list || []) {
    if (!d || !d.deliveryId) continue;
    const cur = out.get(d.deliveryId);
    out.set(d.deliveryId, cur && (cur._n || 0) > since ? { ...d, ...cur } : { ...(m.get(d.deliveryId) || {}), ...d, _n: n, _at: now });
  }
  return pruneDone(out, now);
}
// 다시 붙음: 끝난 글은 버리고, 전체 동기화(새 boot·처음)면 모두 비운다(연 세션 화면이 phone.session으로 다시 받는다)
export function onResync(m, full) {
  if (full) return new Map();
  const out = new Map();
  for (const [id, d] of m) if (!FINAL.has(d.status)) out.set(id, d);
  return out;
}
export const canCancel = (d) => (d && typeof d.cancellable === 'boolean' ? d.cancellable : !!d && d.status === 'queued');

// run: 조회 하나를 보낸다(fresh: 응답 시점에 이 요청이 여전히 최신·살아 있는지). gap 안에 다시 부르면 남은 때에 한 번
export function detailFetcher(run, { gap = 1200 } = {}) {
  let last = 0, timer = 0, dead = false, gen = 0;
  const later = new Set();
  const fire = () => { timer = 0; if (dead) return; last = Date.now(); const myGen = ++gen; run(() => !dead && myGen === gen); };
  const f = {
    now() { if (dead) return; clearTimeout(timer); const wait = gap - (Date.now() - last); if (wait > 0) timer = setTimeout(fire, wait); else fire(); },
    after(ms) { if (dead) return; const id = setTimeout(() => { later.delete(id); f.now(); }, ms); later.add(id); },
    start() { dead = false; last = 0; }, // 떠났다 돌아온 쪽("내 대화"의 옆 대화는 떠나도 붙어 있다): stop·재연결 뒤에는 쿨다운을 비워 즉시 읽는다
    stop() { dead = true; gen++; clearTimeout(timer); for (const id of later) clearTimeout(id); later.clear(); },
  };
  return f;
}
