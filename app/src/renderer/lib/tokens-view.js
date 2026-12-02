// P415: 토큰 사용량 쪽(설정 › 토큰 사용량)의 순수 함수. 값은 백엔드 tokens.get·tokens.updated(token-usage.mjs status())다.
// 위 막대의 구독 사용량(lib/usage.js: 한도 %)과 다른 것이다(쓴 양). 단위 시험 app/test/p415-lib.test.mjs
export const TOKEN_PERIODS = ['today', 'd7', 'd30', 'all'];
export const DEFAULT_PERIOD = 'all'; // P426: 사람 원문 "전체를 기본값"
export const REFRESH_MS = 60 * 1000; // 쪽이 열려 있는 동안 다시 묻는 간격(백엔드는 50초보다 새 값이면 다시 읽지 않는다)

// 하네스 이름(판 카드의 이름과 같게. opencode는 카드 종류에 없어 여기서만)
const LABEL = { claude: 'Claude Code', codex: 'Codex', agy: 'Antigravity', omo: 'OmO', pi: 'Pi', opencode: 'opencode', hermes: 'Hermes', dsh: 'DeepSeek (dsh)' };
// P435: 지워진 Codex 대화(Codex 자체 합계)의 일별 몫은 Codex 색의 빗금으로 따로 쌓는다(백엔드 DELETED_SERIES)
export const DELETED_SERIES = 'codex:deleted';
export const DELETED_MODEL = ':deleted';
const COLOR = { claude: 'var(--kind-claude)', codex: 'var(--kind-codex)', agy: 'var(--kind-agy)', omo: 'var(--kind-omo)', pi: 'var(--kind-pi)', opencode: 'var(--kind-other)', hermes: 'var(--kind-hermes)', dsh: 'var(--kind-deepseek)',
  [DELETED_SERIES]: 'repeating-linear-gradient(135deg, var(--kind-codex) 0 2px, color-mix(in srgb, var(--kind-codex) 35%, transparent) 2px 5px)' };
// 이름이 사전에 있는 것(창이 t로 바꾼다): 지워진 Codex 대화
export const kindLabelKey = (k) => (k === DELETED_SERIES ? 'p435.deletedSeries' : null);
export const kindLabel = (k) => LABEL[k] || String(k || '');
export const kindColor = (k) => COLOR[k] || 'var(--kind-other)';

// 1234 → 1.2K, 3456789 → 3.5M, 1.2e9 → 1.2B. 1000 아래는 그대로
export function fmtTok(n) {
  const v = Number(n) || 0;
  const a = Math.abs(v);
  if (a >= 1e12) return (v / 1e12).toFixed(a >= 1e13 ? 0 : 1) + 'T';
  if (a >= 1e9) return (v / 1e9).toFixed(a >= 1e10 ? 0 : 1) + 'B';
  if (a >= 1e6) return (v / 1e6).toFixed(a >= 1e7 ? 0 : 1) + 'M';
  if (a >= 1e3) return (v / 1e3).toFixed(a >= 1e4 ? 0 : 1) + 'K';
  return String(Math.round(v));
}
// 정확한 수(마우스를 올렸을 때)
export const fmtExact = (n, locale = 'en-US') => (Number(n) || 0).toLocaleString(locale);
// 캐시 히트율 = 캐시 읽기 / (입력 + 캐시 읽기 + 캐시 쓰기), 그 기간의 합으로(응답마다의 평균이 아니다). 입력은 캐시가 아닌 입력이다(백엔드가 맞춘다).
// 캐시 읽기·쓰기가 둘 다 0이면 null(캐시 칸이 없는 기록: 화면은 "—")
export function hitRate(r) {
  if (!r) return null;
  const cr = Number(r.cr) || 0, cw = Number(r.cw) || 0, inp = Number(r.in) || 0;
  if (!cr && !cw) return null;
  const d = inp + cr + cw;
  return d > 0 ? cr / d : null;
}
export const fmtRate = (x) => (x == null ? '—' : x >= 0.995 && x < 1 ? '99%' : x > 0 && x < 0.01 ? '<1%' : Math.round(x * 100) + '%');
// 응답당 평균 토큰(응답 수에 마우스를 올렸을 때)
// P435: 합계만 있는 몫(only, 응답 수 없음)은 빼고 나눈다
export const perResponse = (r) => (r && r.n > 0 ? Math.round(((Number(r.sum) || 0) - (Number(r.only) || 0)) / r.n) : null);

// P435: ChatGPT 계정 합계(백엔드 status().account: { at, lifetime, peakDaily, daily: [{ day, tokens }] })의 기간 합 | null(값 없음 → 줄을 숨긴다).
//   기간은 이 PC 날짜로 오늘부터 거꾸로 센다(전체 = lifetime). 하네스 합에 더하지 않는다
export function accountOf(st, period, now = Date.now()) {
  const a = st && st.account;
  if (!a || !Array.isArray(a.daily)) return null;
  const n = period === 'today' ? 1 : period === 'd7' ? 7 : period === 'd30' ? 30 : 0;
  let sum = 0;
  if (!n) sum = Number(a.lifetime) || a.daily.reduce((x, b) => x + (Number(b.tokens) || 0), 0);
  else {
    const want = new Set();
    const d = new Date(now); d.setHours(12, 0, 0, 0);
    for (let i = 0; i < n; i++) { want.add(d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')); d.setDate(d.getDate() - 1); }
    for (const b of a.daily) if (want.has(b.day)) sum += Number(b.tokens) || 0;
  }
  const first = a.daily.length ? a.daily[0].day : null;
  return { sum, lifetime: Number(a.lifetime) || 0, first, at: a.at || null };
}
// P435: 하네스 자료원 줄(Codex: 보관 대화 수·지워진 대화 수, OmO: 하위 작업 기록 수) → [{ key, n }](사전 열쇠 p435.src.<key>)
export function sourceNotes(st, kind) {
  const s = st && st.view && st.view.src && st.view.src[kind];
  if (!s) return [];
  const out = [];
  if (kind === 'codex' && s.archived) out.push({ key: 'archived', n: s.archived });
  if (kind === 'codex' && s.deleted) out.push({ key: 'deleted', n: s.deleted });
  if (kind === 'omo' && s.children) out.push({ key: 'children', n: s.children });
  return out;
}

// 고치는 중 진행: { done, total, pct } | null
export function progressOf(st) {
  if (!st || !st.scanning || !st.progress || !st.progress.total) return null;
  const { done, total } = st.progress;
  return { done, total, pct: Math.max(0, Math.min(100, Math.round((done / total) * 100))) };
}
// 기간 하나의 보기 | null
export const periodOf = (st, p) => (st && st.view && st.view.periods && st.view.periods[p]) || null;
// 기록이 없거나 읽지 못한 하네스: [{ kind, status: 'none'|'error', where, error }](이 기간에 수가 있는 하네스는 뺀다)
export function missingKinds(st, period) {
  const src = (st && st.view && st.view.src) || {};
  const shown = new Set(((periodOf(st, period) || {}).kinds || []).map((k) => k.kind));
  return Object.entries(src).filter(([k, s]) => s && (s.status === 'none' || s.status === 'error') && !shown.has(k)).map(([kind, s]) => ({ kind, status: s.status, where: s.where || null, error: s.error || null }));
}
// 기록은 있지만 이 기간에 쓴 것이 없는 하네스
export function idleKinds(st, period) {
  const src = (st && st.view && st.view.src) || {};
  const shown = new Set(((periodOf(st, period) || {}).kinds || []).map((k) => k.kind));
  return Object.entries(src).filter(([k, s]) => s && s.status === 'ok' && !shown.has(k)).map(([k]) => k);
}
// 일별 막대: 기간이 오늘이면 없음. 7일은 마지막 7칸, 30일은 마지막 30칸, 전체는 기록이 있는 첫날부터(적어도 7칸).
// → { days: [{ day, total, parts: [{ kind, v }] }], max }. 판이 30칸만 주던 옛 백엔드도 같은 셈(P426)
export function dailyBars(st, period) {
  const d = st && st.view && st.view.daily;
  if (!d || !Array.isArray(d.days) || period === 'today') return null;
  const kinds = Object.keys(d.kinds || {});
  const sumAt = (i) => kinds.reduce((a, k) => a + ((d.kinds[k] && d.kinds[k][i]) || 0), 0);
  let n = period === 'd7' ? 7 : period === 'd30' ? 30 : d.days.length;
  if (period === 'all') { let f = 0; while (f < d.days.length - 7 && !sumAt(f)) f++; n = d.days.length - f; }
  const from = Math.max(0, d.days.length - n);
  const days = d.days.slice(from).map((day, i) => {
    const parts = kinds.map((k) => ({ kind: k, v: (d.kinds[k] && d.kinds[k][from + i]) || 0 })).filter((x) => x.v > 0).sort((a, b) => b.v - a.v);
    return { day, total: parts.reduce((a, x) => a + x.v, 0), parts };
  });
  return { days, max: Math.max(0, ...days.map((x) => x.total)) };
}

// P426: 그래프 단위. 날이 31칸 이하면 날, 26주(182일) 이하면 주(월요일 시작), 그보다 길면 달
export const unitFor = (n) => (n <= 31 ? 'day' : n <= 182 ? 'week' : 'month');
const ymd = (s) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || '')); return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : null; };
const iso = (d) => d.toISOString().slice(0, 10);
// 그 날이 든 주의 월요일 'YYYY-MM-DD'
export function weekOf(day) { const d = ymd(day); if (!d) return String(day || ''); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return iso(d); }
// 날 칸들을 단위로 묶는다 → [{ key, from, to, days, total, parts }] (parts는 큰 것부터). 첫·끝 묶음은 기간 안의 날만 든다
export function bucketBars(days, unit) {
  const out = [];
  for (const x of days) {
    const key = unit === 'day' ? x.day : unit === 'week' ? weekOf(x.day) : String(x.day).slice(0, 7);
    let b = out[out.length - 1];
    if (!b || b.key !== key) { b = { key, from: x.day, to: x.day, days: 0, total: 0, by: {} }; out.push(b); }
    b.to = x.day; b.days++; b.total += x.total;
    for (const p of x.parts) b.by[p.kind] = (b.by[p.kind] || 0) + p.v;
  }
  return out.map(({ by, ...b }) => ({ ...b, parts: Object.entries(by).map(([kind, v]) => ({ kind, v })).sort((a, c) => c.v - a.v) }));
}
// 눈금: 0부터 깔끔한 수(1·2·2.5·5 × 10ⁿ)로 3~4칸, 맨 위 눈금이 가장 큰 막대 이상
export function niceTicks(max, want = 3) {
  if (!(max > 0)) return [0];
  const raw = max / want, p = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => s >= raw);
  const n = Math.ceil(max / step - 1e-9);
  return Array.from({ length: n + 1 }, (_, i) => Math.round(i * step * 1e6) / 1e6);
}
// 그래프 하나: { unit, bars, top, ticks, kinds(이 기간에 쓴 하네스, 합이 큰 차례), avg(칸당 평균, 오늘이 든 칸 제외 안 함), peak(가장 큰 칸) } | null
export function chartOf(st, period) {
  const b = dailyBars(st, period);
  if (!b || !b.max) return null;
  const unit = period === 'all' ? unitFor(b.days.length) : 'day';
  const bars = bucketBars(b.days, unit);
  const ticks = niceTicks(Math.max(...bars.map((x) => x.total)));
  const by = {};
  for (const x of bars) for (const p of x.parts) by[p.kind] = (by[p.kind] || 0) + p.v;
  const kinds = Object.keys(by).sort((a, c) => by[c] - by[a]);
  const total = bars.reduce((a, x) => a + x.total, 0);
  const peak = bars.reduce((a, x) => (x.total > a.total ? x : a), bars[0]);
  return { unit, bars, top: ticks[ticks.length - 1], ticks, kinds, avg: total / bars.length, peak };
}
// x축 이름을 몇 칸마다 붙일지: 날 7칸은 모두, 그 밖은 끝(오늘)에서 거꾸로 7칸·4칸·3칸마다처럼 8개 안팎
export const labelEvery = (n, unit) => (n <= 8 ? 1 : unit === 'day' ? 7 : unit === 'month' ? (n <= 12 ? 1 : Math.ceil(n / 8)) : Math.ceil(n / 8));
// 'YYYY-MM' → 달 이름(그 말의 짧은 꼴). 'YYYY-MM-DD'는 shortDay
export function monthLabel(key, locale = 'en-US', withYear = false) {
  const m = /^(\d{4})-(\d{2})/.exec(String(key || ''));
  if (!m) return String(key || '');
  return new Date(Date.UTC(+m[1], +m[2] - 1, 15)).toLocaleDateString(locale, { timeZone: 'UTC', month: 'short', ...(withYear ? { year: 'numeric' } : {}) });
}
// 요일 짧은 이름('YYYY-MM-DD' → 월·Mon)
export function weekdayOf(day, locale = 'en-US') { const d = ymd(day); return d ? d.toLocaleDateString(locale, { timeZone: 'UTC', weekday: 'short' }) : ''; }

// 'YYYY-MM-DD' → 'M/D'
export const shortDay = (day) => { const m = /^\d{4}-(\d{2})-(\d{2})$/.exec(String(day || '')); return m ? Number(m[1]) + '/' + Number(m[2]) : String(day || ''); };
// 하네스 합 안에서 그 모델의 몫(막대 너비 %)
export const shareOf = (row, total) => (total && total.sum > 0 ? Math.round((row.sum / total.sum) * 1000) / 10 : 0);
// 고친 때 → 몇 분 전(0이면 방금)
export const minutesAgo = (at, now = Date.now()) => (at ? Math.max(0, Math.floor((now - at) / 60000)) : null);

// P432: Claude Code /stats 합계 안내 한 줄. stats-cache.json(백엔드 status().claudeStats)이 있을 때만 { stats, board, ratio } | null.
//   /stats는 응답 하나를 대화 기록 줄마다(응답 하나가 2~3줄) 세고, 토큰 사용량 쪽은 응답마다 한 번 센다. board = 전체 기간 Claude Code 합.
//   ratio(stats ÷ board, 소수 한 자리)는 다 읽은 값일 때만(고치는 중의 중간 합이면 null)
export function claudeStatsNote(st) {
  const cs = st && st.claudeStats;
  if (!cs || !(Number(cs.sum) > 0)) return null;
  const all = periodOf(st, 'all');
  const k = all && (all.kinds || []).find((x) => x.kind === 'claude');
  const board = k && k.total && Number(k.total.sum) > 0 ? Number(k.total.sum) : null;
  const done = !st.scanning && !st.partial;
  const ratio = board && done ? Math.round((cs.sum / board) * 10) / 10 : null;
  return { stats: Number(cs.sum), board, ratio, first: cs.first || null };
}
