// 읽기 화면의 세션 정보(순수 함수): 대화 맨 위의 머리말, 아래의 상태 줄. 그리는 것은 ReadView.jsx
// - 상태 줄은 그 세션의 상태 줄 명령이 터미널에 낸 글 그대로다(판이 session.read의 line으로 준다). 없으면(Codex·OmO·dsh, 상태 줄 명령이 없는 PC)
//   아는 값으로 같은 차례의 줄을 만든다: 모델 (노력) | 맥락 쓴 양/크기 % | 사용량 5h % 1W %. 모르는 칸은 뺀다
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

// ---------- 아는 값으로 만든 상태 줄 ----------
const ctxLevel = (p) => (p >= 70 ? 'high' : p >= 50 ? 'warn' : 'ok'); // 맥락은 일찍 알린다
// → [[{ text, level? }]](칸마다 조각들). 사용량은 구독 세션만(SDK는 월 크레딧이라 뺀다)
export function statusCells(s, info, usage, t, now = Date.now()) {
  const cells = [], i = info || {}, kind = s.kind || 'claude';
  if (s.model) cells.push([{ text: modelLine(s) }]);
  if (i.ctx && i.ctx.used) {
    const pct = i.ctx.size ? Math.round((i.ctx.used / i.ctx.size) * 100) : null;
    cells.push([{ text: `${t('read.context')} ` }, { text: tok(i.ctx.used) + (i.ctx.size ? `/${tok(i.ctx.size)} ${pct}%` : ''), level: pct == null ? null : ctxLevel(pct) }]);
  }
  const e = s.billing !== 'sdk' && usage && usage.providers ? usage.providers[kind] : null;
  const w = e ? shownWindows(kind, e).filter((x) => x.kind === '5h' || x.kind === 'week').map((x) => [x.kind === '5h' ? '5h' : '1W', livePct(x, now)]).filter((x) => x[1] != null) : [];
  if (w.length) cells.push([{ text: `${t('read.usage')} ` }, ...w.flatMap(([k, p], n) => [{ text: `${n ? ' ' : ''}${k} ` }, { text: `${Math.round(p)}%`, level: levelOf(p) }])]);
  return cells;
}

// 보낸 글이 받는 쪽에 들어갔는가 → 문구 열쇠 | null(모른다)
export const sentKey = (st) => (!st ? null : st === 'queued' ? 'read.sentQueued' : st === 'sending' ? 'read.sentSending' : st === 'sent' || st === 'confirmed' ? 'read.sentDone' : st === 'cancelled' ? 'read.sentCancelled' : st === 'failed' ? 'read.sentFailed' : null);
