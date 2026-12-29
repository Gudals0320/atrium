// 읽기 화면 아래의 "도는 일" 덩어리(RunBlock.jsx): 서브에이전트, 백그라운드 셸, 모더레이터, 워커. 이 차례로 한 덩어리이고 높이도 함께 나눈다. 순수 함수(단위 시험 app/test/run-block-lib.test.mjs)
import { subStrip } from './read-view.js';
import { bgKindName } from './bg-work.js';

export const RUN_LINES = 6; // PC에서 접지 않고 쓰는 줄 수
export const LOW_EM = 20, LOW_CREW_EM = 28, NARROW_EM = 21; // 읽기 화면이 이보다 낮거나 좁으면(글자 크기의 배수) 휴대폰처럼 한 줄로. 하위 줄까지 서는 "내 대화"는 더 일찍(PC 창의 가장 낮은 높이가 여기 든다)

const NOT_ROWS = new Set(['agent', 'timer', 'cron']); // 하위 에이전트는 서브에이전트 줄에 있고, 타이머와 cron(AGY)은 도는 일이 아니라 예약이다
// 요약(휴대폰 줄)의 뒤 일 → 셸·감시의 줄 [{ key, name, tag, at }]. 하위 에이전트는 서브에이전트 줄에 있다. ended: 대화 기록에 이미 끝났다고 적힌 것(session.read의 bgEnded)
export function shellRows(s, ended, t) {
  const gone = new Set(ended || []), seen = new Map();
  return ((s && s.background && s.background.items) || []).filter((x) => !NOT_ROWS.has(x.kind) && !x.old && !x.sub && !(x.id && gone.has(x.id))).map((x) => {
    const base = x.id || `${x.kind}|${x.label || ''}`, n = seen.get(base) || 0; seen.set(base, n + 1);
    return { key: n ? `${base}#${n}` : base, name: x.label || bgKindName(x.kind, t), tag: x.kind === 'shell' || !x.label ? null : bgKindName(x.kind, t), at: x.startedAt || null };
  });
}
// 종류들 → [{ k, rows, n(도는 수), wait, error, head: [글], bad, cut }], 도는 것이 없는 종류는 뺀다. 줄의 hot은 접어도 늘 보이는 것(답을 기다림, 오류로 멈춤)
//   subs: session.read의 subs. 갈래가 모두 끝나도 그 턴이 답을 낼 때까지 남는다(subagent-now.mjs). crew: lib/crew-strip.js crewRows
export function runKinds({ subs = null, shells = [], crew = [] }, t, now = Date.now()) {
  const out = [], x = subStrip(subs, t, { open: true, now });
  if (x) out.push({ k: 'subs', rows: x.rows.map((r) => ({ ...r, hot: r.state === 'failed' })), n: subs.running, wait: 0, error: subs.failed || 0, head: x.head, bad: x.bad, cut: x.cut });
  if (shells.length) out.push({ k: 'shell', rows: shells, n: shells.length, wait: 0, error: 0, head: [t('read.run.running', { n: shells.length })], bad: null, cut: null });
  for (const k of ['mod', 'worker']) {
    const rows = crew.filter((r) => !!r.mod === (k === 'mod')).map((r) => ({ ...r, key: r.id, hot: r.k === 'wait' || r.k === 'error' })); if (!rows.length) continue;
    const c = (v) => rows.filter((r) => r.k === v).length, wait = c('wait'), error = c('error'), work = rows.length - wait - error;
    out.push({ k, rows, n: rows.length, wait, error, head: [work ? t('read.crew.running', { n: work }) : null, wait ? t('read.crew.wait', { n: wait }) : null].filter(Boolean), bad: error ? t('read.crew.error', { n: error }) : null, cut: null });
  }
  return out;
}
// 어느 종류를 접을까. 다 들어가면(max줄) 모두 보이고, 넘치면 줄이 많은 종류부터(같으면 아래 것부터) 머리줄로 접는다. 접어도 hot은 보인다.
//   pick: 사람이 머리줄을 눌러 정한 것 { 종류: true(폄) | false(접음) }. 하나뿐인 종류는 머리줄 없이 그 줄만 있다
//   → [{ ...종류, one, open, shown }]
export function layRuns(kinds, pick = {}, max = RUN_LINES) {
  const l = kinds.map((x) => ({ ...x, one: x.rows.length === 1, open: x.rows.length === 1 || pick[x.k] !== false }));
  const hot = (x) => x.rows.filter((r) => r.hot).length, lines = (x) => (x.one ? 1 : 1 + (x.open ? x.rows.length : hot(x))), sum = () => l.reduce((n, x) => n + lines(x), 0);
  while (sum() > max) {
    let best = null;
    for (const x of l) if (x.open && !x.one && pick[x.k] !== true && hot(x) < x.rows.length && (!best || x.rows.length >= best.rows.length)) best = x;
    if (!best) break;
    best.open = false;
  }
  return l.map((x) => ({ ...x, shown: x.open ? x.rows : x.rows.filter((r) => r.hot) }));
}
// 휴대폰과 낮은 카드의 한 줄: { parts: [{ k, n, text }], wait, error } | null. 도는 수가 0이면 그 종류를 뺀다(실패만 남았으면 그 수)
export function runLine(kinds, t) {
  if (!kinds.length) return null;
  const sum = (f) => kinds.reduce((n, x) => n + x[f], 0), parts = kinds.filter((x) => x.n > 0).map((x) => ({ k: x.k, n: x.n, text: t(`read.run.name.${x.k}`) }));
  return { parts: parts.length ? parts : kinds.map((x) => ({ k: x.k, n: x.rows.length, text: t(`read.run.name.${x.k}`) })), wait: sum('wait'), error: sum('error') };
}
