// P45 요청 기록 스레드(Thread.jsx)의 판단. 순수 함수만 둔다(단위 시험 test/p45-lib.test.mjs).
// 줄(item) = 보낸 글 하나: { itemId, t, source, text, targets: ['@a', '@all'], results: [{ deliveryId, sessionId, name, status, reason, phase, report }], phase }

// 그 줄을 받은 세션 이름들. 결과가 있으면 결과의 이름(@all을 푼 것), 없으면 대상에서 @를 뗀 것
export function itemNames(it) {
  const rs = (it && it.results) || [];
  const names = rs.length ? rs.map((r) => r.name).filter(Boolean) : ((it && it.targets) || []).map((x) => String(x).replace(/^@/, '')).filter((x) => x && x !== 'all');
  return [...new Set(names)];
}

// 묶어 보기 단추: 받은 세션마다 줄 수와 진행 중 수. 가장 최근에 받은 세션이 앞
export function threadSessions(items) {
  const m = new Map();
  for (const it of items || []) {
    for (const r of it.results && it.results.length ? it.results : itemNames(it).map((name) => ({ name, phase: 'delivering' }))) {
      if (!r.name) continue;
      const e = m.get(r.name) || { name: r.name, count: 0, active: 0, last: 0 };
      e.count++;
      if (r.phase === 'delivering' || r.phase === 'running') e.active++;
      e.last = Math.max(e.last, it.t || 0);
      m.set(r.name, e);
    }
  }
  return [...m.values()].sort((a, b) => b.last - a.last || a.name.localeCompare(b.name));
}

// 한 세션으로 묶기(name이 비면 모두). 그 세션의 결과만 남긴다(같은 줄의 다른 세션 결과는 가린다)
export function filterThread(items, name) {
  if (!name) return items || [];
  const out = [];
  for (const it of items || []) {
    if (!itemNames(it).includes(name)) continue;
    out.push({ ...it, results: (it.results || []).filter((r) => r.name === name), hiddenResults: (it.results || []).filter((r) => r.name !== name).length });
  }
  return out;
}

// 긴 글인가(접어 보인다): 글자 수나 줄 수가 넘는다
export const LONG_CHARS = 240;
export const LONG_LINES = 3;
export function isLong(text, { chars = LONG_CHARS, lines = LONG_LINES } = {}) {
  const s = String(text || '');
  return s.length > chars || s.split('\n').length > lines;
}

// 한 줄 미리보기: 빈칸을 하나로 줄이고 n자에서 자른다(글자 단위, 이모지를 반으로 자르지 않는다)
export function oneLine(text, n = 160) {
  const chars = [...String(text || '').replace(/\s+/g, ' ').trim()];
  return chars.length > n ? chars.slice(0, n).join('') + '…' : chars.join('');
}

// 감사(PC 3): 대기 중에 고친 글. 결과(받는 이)마다 고친 글(r.text)이 있으면 그것이 그 받는 이에게 실제로 가는(간) 글이다
export const resultText = (it, r) => (r && typeof r.text === 'string' && r.text.trim() ? r.text : (it && it.text) || '');
// 줄의 글: 받는 이들의 실제 글이 모두 같으면 그 글(한 명에게 보낸 줄을 고쳤으면 고친 글), 일부만 고쳐 서로 다르면 원문
export function itemText(it) {
  const rs = (it && it.results) || [];
  const texts = [...new Set(rs.map((r) => resultText(it, r)))];
  return texts.length === 1 ? texts[0] : (it && it.text) || '';
}
// 일부 받는 이만 고쳐 받는 이마다 글이 다른가(그러면 고친 받는 이의 줄에 따로 고친 글과 고쳐 보내기를 둔다)
export const itemMixed = (it) => new Set(((it && it.results) || []).map((r) => resultText(it, r))).size > 1;

// 다시 보내기·고쳐 보내기의 명령 바 글: 처음의 대상(@all 그대로) + 글(받는 이 모두에게 같은 고친 글이면 그 글, 감사 PC 3)
export function resendLine(it) {
  const targets = ((it && it.targets) || []).map((x) => '@' + String(x).replace(/^@/, '')).filter((x) => x.length > 1);
  return `${targets.join(' ')} ${itemText(it)}`.trim();
}
// 받는 이 하나에게 고친 글로 다시 보낼 명령 바 글
export const resultLine = (it, r) => `@${(r && r.name) || ''} ${resultText(it, r)}`.trim();

// 결과 하나의 색 묶음: ok(보고 받음), run(가는 중·도는 중), bad(실패·시간 초과), dim(취소)
export function resultTone(r) {
  const p = r && r.phase;
  if (p === 'done') return r.report && (r.report.state === 'error' || r.report.state === 'exited' || r.report.state === 'closed') ? 'bad' : 'ok';
  if (p === 'delivering' || p === 'running') return 'run';
  if (p === 'failed' || p === 'abandoned') return 'bad';
  return 'dim';
}

// 머리줄 요약: 모두, 진행 중, 실패 섞인 줄
export function threadSummary(items) {
  let active = 0, failed = 0;
  for (const it of items || []) { if (it.phase === 'active') active++; else if (it.phase === 'failed' || it.phase === 'partial') failed++; }
  return { total: (items || []).length, active, failed };
}

// 같은 날인가(시각만 보일지, 날짜도 보일지)
export function sameDay(a, b) {
  const x = new Date(a), y = new Date(b);
  return x.getFullYear() === y.getFullYear() && x.getMonth() === y.getMonth() && x.getDate() === y.getDate();
}

// 감사 F 13: 창의 줄 목록에 받은 줄을 합친다(store.js putThread). 처음 창 상한은 THREAD_WINDOW이고, "이전 기록"으로 읽은 만큼은
// THREAD_WINDOW_MAX(서버 보관량 500보다 넉넉히)까지 키워 남긴다. 전에는 앞쪽을 읽어도 정렬 뒤 slice(-300)이 방금 읽은 줄을 버리고
// 커서만 앞으로 가서 300줄보다 앞선 글을 볼 수 없었다. 앞을 버렸으면 커서(before)를 남은 가장 앞 줄로 돌리고 more를 켠다(다시 읽을 수 있게).
// prev: 지금 Map(itemId → 줄), front: 이전 기록 응답이면 참, more·before: 서버 응답(이벤트로 온 줄이면 지금 값)
export const THREAD_WINDOW = 300;
export const THREAD_WINDOW_MAX = 600;
export function mergeThread(prev, items, { front = false, more = false, before = null } = {}) {
  const next = new Map(front ? [] : prev);
  for (const it of items) next.set(it.itemId, it);
  if (front) for (const [k, v] of prev) if (!next.has(k)) next.set(k, v);
  let list = [...next.values()].sort((a, b) => a.seq - b.seq);
  const cap = front ? THREAD_WINDOW_MAX : Math.min(THREAD_WINDOW_MAX, Math.max(THREAD_WINDOW, prev.size));
  if (list.length > cap) { list = list.slice(-cap); more = true; before = list[0].seq; }
  return { thread: new Map(list.map((x) => [x.itemId, x])), more, before };
}
