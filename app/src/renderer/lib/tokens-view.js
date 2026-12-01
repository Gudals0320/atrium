// P415: 토큰 사용량 쪽(설정 › 토큰 사용량)의 순수 함수. 값은 백엔드 tokens.get·tokens.updated(token-usage.mjs status())다.
// 위 막대의 구독 사용량(lib/usage.js: 한도 %)과 다른 것이다(쓴 양). 단위 시험 app/test/p415-lib.test.mjs
export const TOKEN_PERIODS = ['today', 'd7', 'd30', 'all'];
export const DEFAULT_PERIOD = 'd7';
export const REFRESH_MS = 60 * 1000; // 쪽이 열려 있는 동안 다시 묻는 간격(백엔드는 50초보다 새 값이면 다시 읽지 않는다)

// 하네스 이름(판 카드의 이름과 같게. opencode는 카드 종류에 없어 여기서만)
const LABEL = { claude: 'Claude Code', codex: 'Codex', agy: 'Antigravity', omo: 'OmO', pi: 'Pi', opencode: 'opencode', hermes: 'Hermes', dsh: 'DeepSeek (dsh)' };
const COLOR = { claude: 'var(--kind-claude)', codex: 'var(--kind-codex)', agy: 'var(--kind-agy)', omo: 'var(--kind-omo)', pi: 'var(--kind-pi)', opencode: 'var(--kind-other)', hermes: 'var(--kind-hermes)', dsh: 'var(--kind-deepseek)' };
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
export const perResponse = (r) => (r && r.n > 0 ? Math.round((Number(r.sum) || 0) / r.n) : null);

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
// 일별 막대: 기간이 오늘이면 없음. 7일은 마지막 7칸, 30일·전체는 30칸. → { days: [{ day, total, parts: [{ kind, v }] }], max }
export function dailyBars(st, period) {
  const d = st && st.view && st.view.daily;
  if (!d || !Array.isArray(d.days) || period === 'today') return null;
  const n = period === 'd7' ? 7 : d.days.length;
  const from = Math.max(0, d.days.length - n);
  const kinds = Object.keys(d.kinds || {});
  const days = d.days.slice(from).map((day, i) => {
    const parts = kinds.map((k) => ({ kind: k, v: (d.kinds[k] && d.kinds[k][from + i]) || 0 })).filter((x) => x.v > 0).sort((a, b) => b.v - a.v);
    return { day, total: parts.reduce((a, x) => a + x.v, 0), parts };
  });
  return { days, max: Math.max(0, ...days.map((x) => x.total)) };
}
// 'YYYY-MM-DD' → 'M/D'
export const shortDay = (day) => { const m = /^\d{4}-(\d{2})-(\d{2})$/.exec(String(day || '')); return m ? Number(m[1]) + '/' + Number(m[2]) : String(day || ''); };
// 하네스 합 안에서 그 모델의 몫(막대 너비 %)
export const shareOf = (row, total) => (total && total.sum > 0 ? Math.round((row.sum / total.sum) * 1000) / 10 : 0);
// 고친 때 → 몇 분 전(0이면 방금)
export const minutesAgo = (at, now = Date.now()) => (at ? Math.max(0, Math.floor((now - at) / 60000)) : null);
