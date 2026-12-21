// P211: atrium usage의 사람이 읽는 글(usage.get 값 → 줄들). 하네스 bin의 atrium 명령 묶음(childBundle)에 들어가므로 상대 경로 모듈만 부른다(fs 없이)
// P419: 글은 texts/usage.mjs 사전(en·ko). lang을 주지 않으면 ko(옛 호출자가 받던 글 그대로)
import { makeT } from './texts/index.mjs';
import { TEXTS } from './texts/usage.mjs';

const t = makeT(TEXTS, 'usage');
const has = (key) => Object.prototype.hasOwnProperty.call(TEXTS.en, key);
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const PROVIDERS = ['claude', 'codex', 'agy'];
const NAME = { claude: 'Claude', codex: 'Codex', agy: 'AGY' };
// P314: 알약 밖(펼침 아래쪽) 줄
const EXTRAS = ['deepseek', 'openrouter'];
const winText = (id, lang) => { const m = /^week:(.+)$/.exec(String(id)); return m ? t(lang, 'winWeekOf', { m: m[1] }) : has(`win:${id}`) ? t(lang, `win:${id}`) : id; };
const srcText = (s, lang) => (has(`src:${s}`) ? t(lang, `src:${s}`) : s);
// usage-rework: 창 한 칸 글. 없는 창은 "없음", 리셋이 지난 창은 0%가 아니라 "—(리셋됨, 새 값 모름)"
function winLine(w, now, lang, span, resetMark = true) {
  const name = winText(w.id, lang);
  if (w.state === 'none') return `${name} ${t(lang, 'noneInPlan')}`;
  if (!num(w.usedPct)) return `${name} ?`;
  if (num(w.resetsAt) && w.resetsAt <= now) return `${name} —${t(lang, 'resetUnknown')}`;
  return `${name} ${Math.round(w.usedPct)}%${resetMark && w.resetsAt ? t(lang, 'resetIn', { span: span(w.resetsAt - now) }) : ''}`;
}
const whyText = (why, lang) => (why && has(`why:${why}`) ? t(lang, `why:${why}`) : null);
export function spanText(ms, lang = 'ko') {
  if (!num(ms)) return '?';
  const m = Math.max(0, Math.round(ms / 60000));
  if (m < 60) return t(lang, 'spanMin', { m });
  const h = Math.floor(m / 60);
  if (h < 48) return t(lang, 'spanHours', { h, m: m % 60 });
  return t(lang, 'spanDays', { d: Math.floor(h / 24), h: h % 24 });
}
// usage.get 값 → 사람이 읽는 줄들(atrium usage)
export function usageLines(view, now = Date.now(), lang = 'ko') {
  const p = (view && view.providers) || {};
  const span = (ms) => spanText(ms, lang);
  const out = [t(lang, 'head')];
  for (const k of PROVIDERS) {
    const e = p[k];
    const why = whyText(view && view.why ? view.why[k] : null, lang);
    if (!e || !Array.isArray(e.windows) || !e.windows.length) { out.push(t(lang, 'unknown', { name: NAME[k], why: why || (k === 'codex' ? t(lang, 'whyCodex') : t(lang, 'whyStatus', { name: NAME[k] })) })); continue; }
    const wins = e.windows.map((w) => winLine(w, now, lang, span)).join(' · ');
    const c = e.credits ? (e.credits.unlimited ? t(lang, 'creditsUnlimited') : e.credits.hasCredits ? t(lang, 'credits', { v: Number.isFinite(Number(e.credits.balance)) ? Math.round(Number(e.credits.balance) * 100) / 100 : e.credits.balance ?? t(lang, 'creditsSome') }) : t(lang, 'creditsNone')) : '';
    out.push(t(lang, 'provider', { name: NAME[k], plan: e.plan, wins, credits: c, ago: span(now - e.at), src: srcText(e.source, lang) }) + (why ? t(lang, 'lastAsk', { why }) : ''));
  }
  for (const k of EXTRAS) {
    const e = p[k];
    if (!e) continue;
    const name = t(lang, `extra:${k}`);
    if (e.balance) { out.push(t(lang, 'balance', { name, total: e.balance.total, currency: e.balance.currency, ago: span(now - e.at) })); continue; }
    const wins = (e.windows || []).map((w) => winLine(w, now, lang, span)).join(' · ');
    out.push(t(lang, 'extra', { name, wins, ago: span(now - e.at) }));
  }
  // P451: 원격 기계의 AGY(스위치를 켰을 때만 view.remote가 있다). 이 PC 값과 따로. 90% 알림은 P452부터 원격도 울린다(기계·창·리셋마다 한 번)
  for (const m of Array.isArray(view && view.remote) ? view.remote : []) {
    const e = m && m.providers ? m.providers.agy : null;
    const down = m && !m.connected ? t(lang, 'remoteDown') : '';
    if (!e || !Array.isArray(e.windows)) { out.push(t(lang, 'remoteNone', { machine: m.name, down })); continue; }
    const wins = e.windows.map((w) => winLine(w, now, lang, span)).join(' · ');
    out.push(t(lang, 'remote', { machine: m.name, plan: e.plan, wins, ago: span(now - e.at), down }));
  }
  out.push(view && view.alertsOn === false ? t(lang, 'alertsOff') : t(lang, 'alertsOn'));
  return out;
}
