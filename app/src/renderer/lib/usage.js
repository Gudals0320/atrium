// P211: 구독 사용량(백엔드 usage.mjs의 usage.get·usage.updated 값)을 창에서 보이는 순수 함수. 위 막대 알약, 펼침, 호출자 옆 남은 양, 알림 글이 쓴다.
// 단위 시험 app/test/p211-lib.test.mjs
export const PROVIDERS = ['claude', 'codex', 'agy'];
export const PROVIDER_NAME = { claude: 'Claude', codex: 'Codex', agy: 'AGY', hermes: 'Hermes', deepseek: 'DeepSeek', openrouter: 'OpenRouter' };
// P314: 알약에 나오지 않고 펼침 아래쪽에만 나오는 것(키로 읽는 잔액). 백엔드 usage.mjs EXTRAS와 같다. P347: Hermes 계정 한도는 걷었다(옛 백엔드가 보내도 보이지 않는다)
export const EXTRAS = ['deepseek', 'openrouter'];
const num = (v) => typeof v === 'number' && Number.isFinite(v);

// 색 기준(사용자 상태 줄과 같다): 60% 미만 초록(ok), 60~84 노랑(warn), 85 이상 빨강(high). 모르면 none
export function levelOf(pct) {
  if (!num(pct)) return 'none';
  const r = Math.round(pct);
  return r >= 85 ? 'high' : r >= 60 ? 'warn' : 'ok';
}
const RANK = { none: 0, ok: 1, warn: 2, high: 3 };
// usage-rework: 리셋이 지난 창은 0%가 아니라 모름(null)이다(그 뒤 쓴 양을 모른다, 사람 결정 2026-12-21). 없는 창(state none)도 null
export const livePct = (w, now = Date.now()) => (!w || w.state === 'none' || !num(w.usedPct) ? null : w.resetsAt && w.resetsAt <= now ? null : w.usedPct);
// 값을 알던 창인데 리셋이 지났다("리셋됨 · 새 값 모름", 알약은 "—")
export const resetPassed = (w, now = Date.now()) => !!w && w.state !== 'none' && num(w.usedPct) && num(w.resetsAt) && w.resetsAt <= now;
// 받은 지 한 시간 넘은 값은 흐리게 보인다. 창의 받은 때(at)가 없으면 구독의 받은 때
export const STALE_MS = 60 * 60 * 1000;
export const staleWin = (w, e, now = Date.now()) => { const at = w && num(w.at) ? w.at : e && num(e.at) ? e.at : null; return at != null && now - at > STALE_MS; };
// 구독 머리에 적을 받은 때: 보이는 창 가운데 가장 나중(창의 받은 때가 없으면 구독의 받은 때)
export const shownAt = (wins, e) => { const ats = (wins || []).map((w) => w.at).filter(num); return ats.length ? Math.max(...ats) : e && num(e.at) ? e.at : null; };
// 직접 묻기가 못 읽은 까닭(usage.get why) → 사전 열쇠 | null
const WHYS = ['missing', 'login', 'fail', 'format', 'turn'];
export const whyKey = (why) => (WHYS.includes(why) ? `usageProbe.why.${why}` : null);
// P214: 보이는 창. AGY는 Gemini 모델 묶음의 5시간·주간만 보인다(3p·실험용·모델별 세부 묶음은 알약에도 펼침에도 없다, 2026-11-18 사용자 결정).
// 그 밖 구독은 받은 창 그대로(Claude는 요금제마다 오는 창만). → [{ ...창, kind: '5h'|'day'|'week'|창 이름 }] 5시간·하루·주간·그 밖 순
const AGY_SHOWN = { 'gemini-5h': '5h', 'gemini-weekly': 'week' };
const KIND_ORDER = { '5h': 0, day: 1, week: 2, month: 3 };
// P314: Claude 탐침의 모델별 주간 창(week:<모델>)은 펼침에만 보인다(all: true). 알약·남은 양은 5시간·주간·하루만(지금처럼)
export function shownWindows(provider, entry, { all = false } = {}) {
  const list = entry && Array.isArray(entry.windows) ? entry.windows : [];
  const p = provider || (entry && entry.provider);
  const out = [];
  for (const w of list) {
    if (!w) continue;
    if (/^week:/.test(String(w.id))) { if (all) out.push({ ...w, kind: w.id }); continue; }
    if (p === 'agy') { const k = AGY_SHOWN[w.id]; if (k) out.push({ ...w, kind: k }); continue; }
    out.push({ ...w, kind: w.id });
  }
  return out.sort((a, b) => (KIND_ORDER[a.kind] ?? 9) - (KIND_ORDER[b.kind] ?? 9)); // 정렬은 안정적이라 모델별 주간은 받은 차례대로 뒤에
}
// 구독 하나의 가장 높은 창(보이는 창 가운데) → { w, pct } | null
export function topOf(entry, now = Date.now(), provider = null) {
  if (!entry || !Array.isArray(entry.windows)) return null;
  let best = null;
  for (const w of shownWindows(provider, entry)) { const p = livePct(w, now); if (p != null && (!best || p > best.pct)) best = { w, pct: p }; }
  return best;
}
// 알약: 값을 아는 구독마다 { provider, name, pct(반올림), level }과 전체 색(가장 높은 값)
export function pillOf(view, now = Date.now()) {
  const p = (view && view.providers) || {};
  const parts = [];
  for (const k of PROVIDERS) { const top = topOf(p[k], now, k); if (top) parts.push({ provider: k, name: PROVIDER_NAME[k], pct: Math.round(top.pct), level: levelOf(top.pct), window: top.w.id }); }
  const level = parts.reduce((a, x) => (RANK[x.level] > RANK[a] ? x.level : a), 'none');
  return { parts, level, known: parts.length };
}
// 남은 양(%) = 100 − 가장 높은 창. 모르면 null
export function remainingOf(view, provider, now = Date.now()) {
  const top = topOf(view && view.providers && view.providers[provider], now, provider);
  return top ? { pct: Math.max(0, Math.round(100 - top.pct)), level: levelOf(top.pct), window: top.w.id } : null;
}
// P451: 원격 기계의 값(usage.get remote, 스위치를 켰을 때만). → [{ name, state, down, entry, wins(보이는 창: AGY는 Gemini 5시간·주간만) }]
export function remoteRows(view) {
  const list = view && Array.isArray(view.remote) ? view.remote : [];
  return list.filter((m) => m && m.name).map((m) => {
    const e = (m.providers && m.providers.agy) || null;
    return { name: m.name, state: m.state || 'offline', down: !m.connected, entry: e, wins: e ? shownWindows('agy', e) : [] };
  });
}
// P451: 남은 양을 볼 자리. machine이 없으면 이 PC 값, 있으면 그 기계 값(없으면 null)
export function remainingOn(view, provider, machine = null, now = Date.now()) {
  if (!machine) return remainingOf(view, provider, now);
  const m = view && Array.isArray(view.remote) ? view.remote.find((x) => x && x.name === machine) : null;
  return m ? remainingOf({ providers: m.providers || {} }, provider, now) : null;
}
// 호출자 → 그 호출자가 쓰는 구독 | null. API 주소·키 환경 변수를 주는 호출자는 구독이 아니다. P255: 옛 연결 참조(connection)는 보지 않는다
const API_ENV = /^(ANTHROPIC_(BASE_URL|API_KEY|AUTH_TOKEN)|OPENAI_(BASE_URL|API_KEY)|CODEX_HOME|GEMINI_API_KEY|GOOGLE_(API_KEY|APPLICATION_CREDENTIALS|GENAI_USE_VERTEXAI)|AGY_ADC_AUTH)$/i;
export function providerOfLauncher(l) {
  if (!l) return null;
  const names = [...Object.keys(l.env || {}), ...((l.preview && l.preview.env) || []), ...(Array.isArray(l.keys) ? l.keys : [])];
  if (names.some((n) => API_ENV.test(n))) return null;
  return PROVIDERS.includes(l.harness) ? l.harness : null;
}
// 시간 길이 → { key, vars }(사전 usage.span*). 분·시간·일
export function spanOf(ms) {
  const m = Math.max(0, Math.round((num(ms) ? ms : 0) / 60000));
  if (m < 60) return { key: 'usage.spanMin', vars: { m } };
  const h = Math.floor(m / 60);
  if (h < 48) return m % 60 ? { key: 'usage.spanHourMin', vars: { h, m: m % 60 } } : { key: 'usage.spanHour', vars: { h } };
  const d = Math.floor(h / 24);
  return h % 24 ? { key: 'usage.spanDayHour', vars: { d, h: h % 24 } } : { key: 'usage.spanDay', vars: { d } };
}
// 창 이름 → 사전 열쇠(5h·week·day·month는 사전, 그 밖은 이름 그대로)
export const windowKey = (id) => (id === '5h' || id === 'week' || id === 'day' || id === 'month' ? `usage.win.${id}` : null);
// 창 이름 글: 5h·week·day는 사전, AGY의 "<무리>-5h|weekly|daily"는 "<무리 이름> <창>"(gemini-5h → Gemini 5시간), 그 밖은 이름 그대로
const GROUP = { gemini: 'Gemini', '3p': '3p' };
export function windowLabel(id, t = (k) => k) {
  const k = windowKey(id);
  if (k) return t(k);
  const wm = /^week:(.+)$/.exec(String(id || '')); // P314: Claude 모델별 주간 → "주간 (Fable)"
  if (wm) return `${t('usage.win.week')} (${wm[1]})`;
  const m = /^(.+)-(5h|weekly|daily)$/.exec(String(id || ''));
  if (!m) return String(id || '');
  const g = GROUP[m[1]] || m[1].replace(/^gemini-/, 'Gemini ');
  return `${g} ${t(windowKey(m[2] === 'weekly' ? 'week' : m[2] === 'daily' ? 'day' : '5h'))}`;
}
// 크레딧 → { key, vars } | null
export function creditOf(c) {
  if (!c) return null;
  if (c.unlimited) return { key: 'usage.creditUnlimited', vars: {} };
  if (!c.hasCredits) return { key: 'usage.creditNone', vars: {} };
  const n = Number(c.balance);
  return { key: 'usage.credit', vars: { n: Number.isFinite(n) ? n.toLocaleString(undefined, { maximumFractionDigits: n >= 100 ? 0 : 2 }) : String(c.balance ?? '') } };
}
// 알림 글 열쇠와 값(usage.alert 사건). P452: 원격 기계 알림(a.machine)은 제목에 기계 이름("원격 <기계> · AGY 사용량 92%")
export function alertText(a, now = Date.now()) {
  const vars = { name: PROVIDER_NAME[a.provider] || a.provider, pct: Math.round(a.usedPct) };
  const title = a.machine ? { key: 'p452.alertTitleRemote', vars: { ...vars, machine: String(a.machine) } } : { key: 'usage.alertTitle', vars };
  return { title, window: a.window, reset: a.resetsAt && a.resetsAt > now ? spanOf(a.resetsAt - now) : null };
}

// P214: 위 막대 알약 한 줄 꼴. 구독마다 로고 하나 + 그 구독에 보이는 창만(5시간·주간 순, 예 [로고] 6% 3%), 값마다 색, 알약 테두리는 가장 높은 값의 색
// → { parts: [{ provider, name, wins: [{ id, kind, pct, level }] }], level }
export function pillLine(view, now = Date.now()) {
  const p = (view && view.providers) || {};
  const parts = [];
  let level = 'none';
  for (const k of PROVIDERS) {
    const wins = [];
    for (const w of shownWindows(k, p[k])) {
      const v = livePct(w, now);
      const stale = staleWin(w, p[k], now);
      if (v == null) { if (resetPassed(w, now)) wins.push({ id: w.id, kind: w.kind, pct: null, level: 'none', unknown: true, stale }); continue; } // usage-rework: 리셋 지난 창은 "—"
      const lv = levelOf(v);
      wins.push({ id: w.id, kind: w.kind, pct: Math.round(v), level: lv, stale });
      if (RANK[lv] > RANK[level]) level = lv;
    }
    if (wins.length) parts.push({ provider: k, name: PROVIDER_NAME[k], wins });
  }
  return { parts, level };
}
// 알약 안 짧은 창 이름(사전 usage.short.*: ko 5h·1W·하루, en 5h·1W·day). 모르는 창은 이름 그대로
export const shortKey = (kind) => (kind === '5h' || kind === 'week' || kind === 'day' || kind === 'month' ? `usage.short.${kind}` : null);

// P256: 휴대폰 위쪽 줄 알약(compact)의 대표 구독. 기본은 Claude. 펼침에서 구독을 누르면 그것이 대표가 되고 기기(브라우저 저장소)에 기억한다.
// 대표의 자료가 없으면 PROVIDERS 차례로 그 다음 것(끝이면 처음으로 돌아간다). 아무 자료도 없으면 null
export const REP_KEY = 'atrium.usage.rep';
export const REP_DEFAULT = 'claude';
export const validRep = (k) => (PROVIDERS.includes(k) ? k : REP_DEFAULT);
export function loadRep(store) { try { return validRep(store && store.getItem(REP_KEY)); } catch { return REP_DEFAULT; } }
export function saveRep(store, k) { if (!store || !PROVIDERS.includes(k)) return false; try { store.setItem(REP_KEY, k); return true; } catch { return false; } }
// 대표부터 시작하는 차례(claude → codex → agy → claude …)
export const repOrder = (rep) => { const i = PROVIDERS.indexOf(validRep(rep)); return [...PROVIDERS.slice(i), ...PROVIDERS.slice(0, i)]; };
// 알약에 보일 구독 하나 → pillOf의 part({ provider, name, pct, level, window }) + picked(고른 대표 그대로인가) + wins(보이는 창 차례) | null
export function repPart(view, rep = REP_DEFAULT, now = Date.now()) {
  const parts = pillOf(view, now).parts;
  const lines = pillLine(view, now).parts;
  for (const k of repOrder(rep)) {
    const x = parts.find((p) => p.provider === k);
    if (x) {
      const ln = lines.find((p) => p.provider === k);
      return { ...x, picked: k === validRep(rep), wins: ln ? ln.wins : [] };
    }
  }
  return null;
}

// ---------- P314: 펼침 아래쪽 줄(알약 밖) ----------
// 표시 규칙: 위 알약에는 Claude·Codex·AGY만(PROVIDERS). 그 밖(키로 읽는 잔액)은 펼침 아래쪽.
// → [{ provider, name, type: 'windows'|'balance', entry }]
export function extraRows(view) {
  const p = (view && view.providers) || {};
  const out = [];
  for (const k of EXTRAS) {
    const e = p[k];
    if (!e) continue;
    if (e.balance && Number.isFinite(Number(e.balance.total))) { out.push({ provider: k, name: PROVIDER_NAME[k], type: 'balance', entry: e }); continue; }
    if (shownWindows(k, e).length) out.push({ provider: k, name: PROVIDER_NAME[k], type: 'windows', entry: e });
  }
  return out;
}
// 잔액 글 → { key, vars }(사전 usageProbe.balance)
export function balanceOf(b) {
  if (!b || !Number.isFinite(Number(b.total))) return null;
  const n = Number(b.total);
  return { key: 'usageProbe.balance', vars: { n: n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }), cur: b.currency || '' } };
}
// 출처 열쇠(사전 usage.source.*). 모르는 출처는 null
const SOURCES = ['statusline', 'rollout', 'probe:codex', 'probe:claude', 'probe:balance', 'probe:agy'];
export const sourceKey = (s) => (!SOURCES.includes(s) ? null : s.startsWith('probe:') ? `usageProbe.source.${s}` : `usage.source.${s}`);
// 묻는 중인가(백엔드 usage.get probing). 잔액 탐침(balance)은 DeepSeek·OpenRouter 칸에 보인다
export function probingOf(view, provider) {
  const list = (view && Array.isArray(view.probing)) ? view.probing : [];
  return list.includes(provider) || (list.includes('balance') && (provider === 'deepseek' || provider === 'openrouter'));
}
