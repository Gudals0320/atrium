// P172: 전달 대기열 보이기(명령줄 위 칩, 휴대폰 세션 화면). 같은 받는 세션의 대기 글은 한 상자로 묶고 보낼 차례(seq)대로 늘어놓는다.
// 묶음이 없는 전달(바로 들어간 것, 끝난 것)은 전처럼 칩 하나씩. 순서 바꾸기(moveOrder)와 바로 보내기 단추의 켜짐·까닭(steerOf)도 여기서 정한다

export const FINAL = new Set(['confirmed', 'unconfirmed', 'failed', 'cancelled']);
export const ord = (d) => d.seq ?? d.createdAt ?? 0;

// 감사 PC 2: 보일 글. 판이 알린 글(d.text: 목록·고친 뒤 이벤트)을 앞세우고, 아직 모르면 이 창이 보낸 글(texts)
export const textOf = (d, texts = {}) => (d && d.text != null ? d.text : (d && texts[d.deliveryId]) ?? null);

// 감사 창 11: 다시 붙을 때 두 목록(최근, 활성)을 받는 동안 온 전달 이벤트(events: deliveryId → 이벤트)를 목록 위에 다시 얹는다.
//   목록 답은 조회 때의 옛 상태라 그사이 받은 완료·취소를 덮으면 끝난 글이 다시 대기로 보인다. keep: 남길 전달(판에 있는 세션)
export function mergeLoaded(lists, events, keep = () => true) {
  const m = new Map();
  for (const list of lists) for (const d of list || []) m.set(d.deliveryId, d);
  for (const [id, ev] of events || []) m.set(id, { ...(m.get(id) || {}), ...ev });
  for (const [id, d] of m) if (!keep(d)) m.delete(id);
  return m;
}

// 보일 전달. 아직 가는 중인 것은 늘, 끝난 것은 잠깐만(doneMs, 실패는 failedMs).
// → { groups: [{ sessionId, name, items, queued }], chips: [전달] }. groups는 대기 중(queued) 전달이 있는 세션마다 하나(먼저 넣은 묶음이 위),
//   items는 그 세션의 끝나지 않은 전달(보내는 중·보낸 것이 앞, 그 뒤 대기 차례), queued는 그중 대기 중 수
export function queueView(list, { now = Date.now(), doneMs = 6000, failedMs = 30000, limit = 6 } = {}) {
  const all = [...list];
  const open = all.filter((d) => !FINAL.has(d.status));
  const bySession = new Map();
  for (const d of open) { if (!bySession.has(d.sessionId)) bySession.set(d.sessionId, []); bySession.get(d.sessionId).push(d); }
  const groups = [];
  for (const [sessionId, items] of bySession) {
    const queued = items.filter((d) => d.status === 'queued').length;
    if (!queued) continue;
    items.sort((a, b) => ord(a) - ord(b));
    groups.push({ sessionId, name: items.find((d) => d.name)?.name || null, items, queued, first: Math.min(...items.map((d) => d.createdAt ?? ord(d))) });
  }
  groups.sort((a, b) => a.first - b.first);
  const inGroup = new Set(groups.flatMap((g) => g.items.map((d) => d.deliveryId)));
  const chips = all.filter((d) => !inGroup.has(d.deliveryId) && (!FINAL.has(d.status) || (d._at && now - d._at < (d.status === 'failed' || d.status === 'unconfirmed' ? failedMs : doneMs)))).slice(-limit).reverse();
  return { groups, chips };
}

// 명령줄 위 대기 단추와 펼친 목록, 사람이 보낸 글 줄. 대기 글 대부분은 에이전트끼리 보낸 것이라 늘 펼쳐 두면 판을 가린다 → 수만 보이고 누르면 목록.
//   sessions: sessionId → 세션(막힌 전달은 전달이 아니라 세션의 deliveryStuck에 있다), texts: 이 창이 보낸 글, editingId: 줄에서 고치는 중인 전달
// → { groups, queued, stuck, failed, warn, pill, count, lines }. pill: 'queued' | 'failed'(대기 글은 없고 막힌·방금 실패한 글만) | null(단추 없음), count: 단추의 수
//   lines: 사람이 보낸 글 중 새것 maxLines개. 고치는 중인 글은 새 글에 밀려도 남긴다(사라지면 쓰던 글을 잃는다)
export function queueBar(list, { now = Date.now(), sessions = new Map(), texts = {}, editingId = null, maxLines = 2 } = {}) {
  const all = [...list];
  const { groups, chips } = queueView(all, { now, limit: all.length });
  const failed = chips.filter((d) => d.status === 'failed' || d.status === 'unconfirmed');
  const stuck = all.filter((d) => { const s = FINAL.has(d.status) ? null : sessions.get(d.sessionId); return !!(s && s.deliveryStuck && s.deliveryStuck.deliveryId === d.deliveryId); });
  const queued = groups.reduce((n, g) => n + g.queued, 0);
  const count = queued || failed.length + stuck.length;
  const seen = new Set([...groups.flatMap((g) => g.items), ...chips].map((d) => d.deliveryId));
  const human = (d) => d.origin === 'human' || (d.origin == null && d.deliveryId in texts); // 보낸 이를 알리지 않는 옛 백엔드면 이 창이 보낸 글만
  const at = (d) => d.createdAt ?? ord(d);
  const lines = all.filter((d) => d.deliveryId === editingId || (seen.has(d.deliveryId) && human(d))).sort((a, b) => at(b) - at(a)).filter((d, i) => i < maxLines || d.deliveryId === editingId);
  return { groups, queued, stuck, failed, warn: failed.length + stuck.length > 0, pill: queued ? 'queued' : count ? 'failed' : null, count, lines };
}

// 묶음 안 대기 글 하나를 dir(-1 위, +1 아래)만큼 옮긴 대기 글 차례(ids). 옮길 수 없으면(맨 끝, 대기 글이 아님) null
export function moveOrder(items, id, dir) {
  const ids = items.filter((d) => d.status === 'queued').map((d) => d.deliveryId);
  const i = ids.indexOf(id), j = i + dir;
  if (i < 0 || j < 0 || j >= ids.length) return null;
  [ids[i], ids[j]] = [ids[j], ids[i]];
  return ids;
}

// 바로 보내기 단추. 받는 세션 상태와 종류로 → { ok, key }(key: 풀이 사전 열쇠 deliveryQueue.now_<key>).
//   steer: 일하는 판의 Claude Code(hook 있음) → 입력 칸에 넣어 대기 메시지(스티어링)로. P271: 일하는 Codex → 입력 칸에 넣고 Enter(지금 턴에 끼워 넣는다).
//   일하는 다른 종류(opencode 등, hook 없는 Claude Code)는 입력을 받지 못해 끈다(kindBusy).
//   wake: 잠든 세션은 깨운 뒤 맨 먼저. afterBlock: 질문·시작 화면 중이면 그것이 끝나면 맨 먼저. now: 쉬는 중이면 곧바로
export function steerOf(s) {
  if (!s) return { ok: false, key: 'gone' };
  if (s.state === 'working') {
    const kind = s.kind || 'claude';
    return (kind === 'claude' && s.hooked !== false) || kind === 'codex' ? { ok: true, key: 'steer' } : { ok: false, key: 'kindBusy' };
  }
  if (s.state === 'sleeping') return { ok: true, key: 'wake' };
  if (s.state === 'waiting' || s.state === 'trust_wait' || s.state === 'starting') return { ok: true, key: 'afterBlock' };
  return { ok: true, key: 'now' };
}

// P289: 바로 보내기를 거듭 눌러도 같은 까닭이면 알림은 하나(전달마다 마지막으로 알린 까닭). 알릴 때만 참
const toldWhy = new Map();
export function steerNotice(deliveryId, why) {
  if (!why || toldWhy.get(deliveryId) === why) return false;
  toldWhy.set(deliveryId, why);
  if (toldWhy.size > 50) toldWhy.delete(toldWhy.keys().next().value);
  return true;
}

// 감사 F P2: 명령 바의 보낸 글 사전(deliveryId → 글)을 판 전달 목록에 맞춘다. 판 목록(store, 끝난 전달은 12개 넘으면 뺀다)에 나타난 적 있는데
// 지금 없는 전달의 글은 버린다. 보낸 직후 아직 판에 오지 않은 전달의 글은 남기되, 그런 글도 최근 max개만 둔다.
// texts: 사전, live: 지금 판에 있는 deliveryId(Set), seen: 판에서 본 적 있는 deliveryId(Set). 바뀐 것이 없으면 같은 texts를 돌려준다
export function pruneSentTexts(texts, live, seen, { max = 200 } = {}) {
  const nextSeen = new Set();
  const keep = [];
  let changed = false;
  for (const id of Object.keys(texts || {})) {
    if (live.has(id)) { nextSeen.add(id); keep.push(id); continue; }
    if (seen.has(id)) { changed = true; continue; }
    keep.push(id);
  }
  const waiting = keep.filter((id) => !live.has(id));
  const over = new Set(waiting.length > max ? waiting.slice(0, waiting.length - max) : []);
  if (over.size) changed = true;
  if (!changed) return { texts, seen: nextSeen };
  const out = {};
  for (const id of keep) if (!over.has(id)) out[id] = texts[id];
  return { texts: out, seen: nextSeen };
}
