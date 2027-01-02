// 읽기 화면의 세션 정보(순수 함수): 대화 맨 위의 머리말, 아래의 상태 칸. 그리는 것은 ReadView.jsx
// - 아래 상태 칸은 그 세션의 상태 줄 명령이 터미널에 낸 글(판이 session.read의 line으로 준다)에서 값을 골라 새로 그린다. 없는 값은 판이 아는 값으로 채우고, 그래도 모르면 뺀다
import { shownWindows, livePct, levelOf } from './usage.js';
import { tok } from './sdk-face.js';

// 모델 ID → 보이는 이름. claude-haiku-5-5 → Haiku 5.5, 그 밖은 그대로
export function modelText(raw) {
  const id = String(raw || '').split('/').pop(); // 제공자/모델 꼴이면 모델만
  const m = /^(?:claude-)?(fable|opus|sonnet|haiku)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?(\[[^\]]+\])?$/.exec(id);
  return m ? `${m[1][0].toUpperCase()}${m[1].slice(1)} ${m[2]}${m[3] ? '.' + m[3] : ''}${m[4] ? ' ' + m[4].slice(1, -1).toUpperCase() : ''}` : id;
}
// 모델과 노력. 이름 끝에 노력이 든 것(gemini-…-medium)은 또 적지 않는다
export const modelLine = (s) => { const m = modelText(s.model); return !m ? '' : s.effort && !m.toLowerCase().endsWith(`-${s.effort}`) ? `${m} (${s.effort})` : m; };

// ---------- 터미널 색 글(ANSI) → 조각 ----------
const NAMES = ['black', 'red', 'green', 'yellow', 'blue', 'violet', 'teal', 'white'];
const base = (n) => (n < 8 ? `var(--term-${NAMES[n]})` : `var(--term-bright-${NAMES[n - 8]})`);
function indexed(n) {
  if (!(n >= 0 && n < 256)) return null;
  if (n < 16) return base(n);
  if (n >= 232) { const g = 8 + (n - 232) * 10; return `rgb(${g}, ${g}, ${g})`; }
  const c = (k) => (k ? 55 + k * 40 : 0), x = n - 16;
  return `rgb(${c(Math.floor(x / 36))}, ${c(Math.floor(x / 6) % 6)}, ${c(x % 6)})`;
}
// 글 → 줄마다 [{ text, color?, bold?, dim? }]. 색·굵기 밖의 제어 글자는 버린다. 빈 줄은 뺀다
export function ansiLines(text, maxLines = 3) {
  const s = String(text || '').replace(/\x1b\][\s\S]*?(?:\x07|\x1b\\)/g, '').replace(/\x1b\[[0-9;?]*[A-Za-ln-z]/g, '').replace(/\r/g, '');
  const out = [[]]; let st = {};
  const put = (t) => t.split('\n').forEach((x, i) => { if (i) out.push([]); const v = x.replace(/[\x00-\x08\x0b-\x1f\x7f]/g, ''); if (v) out[out.length - 1].push({ text: v, ...st }); });
  let at = 0;
  for (const m of s.matchAll(/\x1b\[([0-9;:]*)m/g)) {
    put(s.slice(at, m.index)); at = m.index + m[0].length;
    const p = m[1].split(/[;:]/).map(Number);
    for (let i = 0; i < p.length; i++) {
      const c = p[i];
      if (!c) st = {};
      else if (c === 1) st = { ...st, bold: true };
      else if (c === 2) st = { ...st, dim: true };
      else if (c === 22) { const { bold, dim, ...r } = st; st = r; }
      else if (c === 39) { const { color, ...r } = st; st = r; }
      else if (c >= 30 && c <= 37) st = { ...st, color: base(c - 30) };
      else if (c >= 90 && c <= 97) st = { ...st, color: base(c - 82) };
      else if (c === 38 || c === 48) {
        const five = p[i + 1] === 5, v = five ? indexed(p[i + 2]) : p[i + 1] === 2 ? `rgb(${p.slice(i + 2, i + 5).map((x) => Math.min(255, Math.max(0, x || 0))).join(', ')})` : null;
        if (c === 38 && v) st = { ...st, color: v };
        i += five ? 2 : 4;
      }
    }
  }
  put(s.slice(at));
  const lines = out.filter((l) => l.some((x) => x.text.trim())).slice(0, maxLines);
  for (const l of lines) { while (!l[0].text.trim()) l.shift(); l[0].text = l[0].text.trimStart(); } // 터미널 들여쓰기는 뗀다
  return lines;
}

// ---------- 아래 상태 칸 ----------
const CTX = /(?:context|ctx)/i, COST = /(~?)\s*\$\s?(\d+(?:\.\d+)?)/, WIN = /\b(5h|1w|7d|week)\b\D{0,3}(\d+(?:\.\d+)?)\s*%/gi;
const words = (x) => String(x || '').toLowerCase().split(/[^\p{L}]+/u).filter((w) => w.length > 1);
// 사람의 상태 줄 글 → { model, ctx: { text, pct }, h5, w1, cost, approx, extra: [글] }. 아는 칸은 값으로 고르고 나머지 칸은 글 그대로 extra에 둔다
export function lineFacts(line, s = {}) {
  const f = { model: null, ctx: null, h5: null, w1: null, cost: null, approx: false, extra: [] };
  const cells = ansiLines(line).flatMap((l) => l.map((x) => x.text).join('').split(/\s*[|│·•]\s*/)).map((x) => x.trim()).filter(Boolean);
  const mine = new Set([...words(s.model), ...words(modelText(s.model)), ...words(s.effort), 'claude', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']); // 상태 줄은 모델 옆에 노력을 적곤 한다
  for (const c of cells) {
    const wins = [...c.matchAll(WIN)], cost = COST.exec(c), w = words(c);
    if (wins.length) for (const m of wins) f[/5h/i.test(m[1]) ? 'h5' : 'w1'] = Number(m[2]);
    else if (CTX.test(c)) { const p = /(\d+(?:\.\d+)?)\s*%/.exec(c), n = /[\d.]+[kKmM]?\s*\/\s*[\d.]+[kKmM]?/.exec(c); f.ctx = { text: n ? n[0].replace(/\s+/g, '') : null, pct: p ? Number(p[1]) : null }; }
    else if (cost) { f.cost = Number(cost[2]); f.approx = !!cost[1]; }
    else if (!f.model && s.model && w.length && w.every((x) => mine.has(x))) f.model = c;
    else if (f.extra.length < 4) f.extra.push(c.slice(0, 60));
  }
  return f;
}
const ctxLevel = (p) => (p >= 70 ? 'high' : p >= 50 ? 'warn' : 'ok'); // 맥락은 일찍 알린다
export const costText = (n, approx) => `${approx ? '~' : ''}$${n.toFixed(n < 1 ? 3 : 2)}`;
// 아래 칸이 그릴 값: { model, effort, meters: [{ k, pct, level, text }], cost, billed(쓴 만큼 내는 세션인가. 아니면 cost는 API 요금으로 환산한 값이다), extra }. 모델·맥락·비용은 상태 줄이 먼저이고, 계정 공유 구독 사용량(5h·1W)은 판의 최신 값(usage.providers)을 먼저 쓰며 창이 없을 때만 상태 줄로 폴백한다. 모르는 칸은 뺀다
export function statusOf(s, info, line, usage, now = Date.now()) {
  const i = info || {}, kind = s.kind || 'claude', f = lineFacts(line, s), meters = [];
  const c = i.ctx && i.ctx.used ? i.ctx : null, pct = f.ctx && f.ctx.pct != null ? f.ctx.pct : c ? c.pct : null;
  const text = (f.ctx && f.ctx.text) || (c ? tok(c.used) + (c.size ? `/${tok(c.size)}` : '') : null);
  if (pct != null || text) meters.push({ k: 'ctx', pct, level: pct == null ? null : ctxLevel(pct), text });
  // 사용량은 구독 세션만(SDK는 월 크레딧이라 뺀다). 판이 해당 창을 알면 리셋 반영 최신값(livePct)을 우선 쓰고, 리셋이 지나 null이면 낡은 세션 스냅샷(own)으로 되돌리지 않는다
  const e = s.billing !== 'sdk' && usage && usage.providers ? usage.providers[kind] : null, live = e ? shownWindows(kind, e) : [];
  for (const [k, own, id] of [['5h', f.h5, '5h'], ['1W', f.w1, 'week']]) {
    const w = live.find((x) => x.kind === id), p = w ? livePct(w, now) : own != null ? own : null;
    if (p != null) meters.push({ k, pct: p, level: levelOf(p), text: null });
  }
  const own = f.model && /^(.*?)\s*\(([^)]+)\)$/.exec(f.model), m = modelText(s.model);
  return { model: own ? own[1] : f.model || m || null, effort: own ? own[2].toLowerCase() : s.effort && !m.toLowerCase().endsWith(`-${s.effort}`) ? s.effort : null,
    meters, cost: f.cost != null ? costText(f.cost, f.approx) : i.cost != null ? costText(i.cost) : null, billed: s.billing === 'sdk' || s.billing === 'api', extra: f.extra };
}

// 보낸 글이 받는 쪽에 들어갔는가 → 문구 열쇠 | null(모른다)
export const sentKey = (st) => (!st ? null : st === 'queued' ? 'read.sentQueued' : st === 'sending' ? 'read.sentSending' : st === 'sent' || st === 'confirmed' ? 'read.sentDone' : st === 'cancelled' ? 'read.sentCancelled' : st === 'failed' ? 'read.sentFailed' : null);

// 축소 상태바(phone/slim)의 모델 도움말과 접근성 이름
export const modelTitle = (x) => (!x || !x.model ? '' : x.effort ? `${x.model} (${x.effort})` : x.model);
export function compactStatusLabel({ perm, model, effort, ctx, dir, open }, t) {
  const m = model ? (effort ? `${model} ${effort}` : model) : null;
  return [perm ? t(`read.perm.${perm.id}`) : null, m, ctx ? `${t('read.context')} ${Math.round(ctx.pct)}%` : dir || null, t(open ? 'read.barLess' : 'read.barMore')].filter(Boolean).join(', ');
}
