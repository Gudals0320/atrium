// u480f98: 할 일 카드 → "대화에서 보기"의 창 쪽 순수 함수(그리는 것은 ConvoJump.jsx, 판 쪽 backend/src/convo-jump.mjs session.convo).
// - jumpOf: 카드 머리 단추를 보일지(숨김 | 켬 | 흐림 + 까닭). 판이 카드 보기에 jump('ok' | shell | remote | kind | no_record | gone | null)를 싣는다.
// - convoItems: 판이 준 메시지(Claude Code·Codex·AGY가 같은 꼴) → 그릴 줄. 잇단 도구는 한 묶음(사이의 생각은 그 묶음에), 생각·판 알림은 접고,
//   닻 답에 표시, 닻 바로 뒤에 "이 카드 뒤에 메시지 n개" 줄, 가운데를 줄인 자리(gap)는 한 줄.
// - bestSpan: 카드 질문과 가장 닮은 문장(글자 두 개 묶음 Dice). 자동 카드는 답의 문장을 그대로, 손 카드는 말을 바꿔 쓰니 닮음으로 찾는다.
// - mergeTail·mergeHead: 이어 붙이기(afterSeq부터 포함)와 앞 페이지 싣기.
// - panelBox: PC 패널 자리. 할 일 목록 오른쪽에 넉넉하면 오른쪽, 아니면 왼쪽, 둘 다 좁으면 목록 위에 겹친다(화면 밖으로 나가지 않는다).
// 단위 시험 app/test/convo-jump-lib.test.mjs
import { taskNote, toolGist } from './sdk-face.js';
import { isPcCard, isLaneCard } from './guard.js';

export const JUMP_WHY = ['remote', 'kind', 'no_record', 'gone', 'unreadable', 'shell'];
// 카드 → null(단추 없음) | { ok: true } | { ok: false, why }
export function jumpOf(d) {
  if (!d || d.kind === 'guard' || isPcCard(d) || isLaneCard(d)) return null;
  const j = d.jump;
  if (j == null || j === 'shell') return null; // 셸 세션 카드, 판이 jump를 모르는 옛 판
  return j === 'ok' ? { ok: true } : { ok: false, why: JUMP_WHY.includes(j) ? j : 'kind' };
}

// ---------- 문장 맞추기 ----------
const norm = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
function grams(s) { const m = new Map(); for (let i = 0; i < s.length - 1; i++) { const g = s.slice(i, i + 2); m.set(g, (m.get(g) || 0) + 1); } return m; }
export function dice(a, b) {
  const x = norm(a), y = norm(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  if (x.length < 2 || y.length < 2) return 0;
  const gx = grams(x), gy = grams(y);
  let both = 0;
  for (const [g, n] of gx) both += Math.min(n, gy.get(g) || 0);
  return (2 * both) / (x.length - 1 + y.length - 1);
}
// 글 → 문장 자리 [{ start, end }](줄바꿈, 마침표·물음표·느낌표 뒤 빈칸). 앞뒤 빈칸은 뺀다
export function sentenceSpans(text) {
  const s = String(text || '');
  const out = [];
  const re = /[^\n.?!。？！]*(?:[.?!。？！]+(?=\s|$)|[.?!。？！]+|\n|$)/g;
  let m;
  while ((m = re.exec(s)) && m[0] !== '' ) {
    let a = m.index, b = m.index + m[0].length;
    while (a < b && /\s/.test(s[a])) a++;
    while (b > a && /\s/.test(s[b - 1])) b--;
    if (b > a) out.push({ start: a, end: b });
    if (re.lastIndex >= s.length) break;
  }
  return out;
}
// 글에서 질문과 가장 닮은 문장(질문이 한 문장 안에 다 있으면 그것). 닮음이 min 아래면 null
export function bestSpan(text, question, { min = 0.3 } = {}) {
  const q = norm(question);
  if (!q) return null;
  let best = null;
  for (const sp of sentenceSpans(text)) {
    const sent = String(text).slice(sp.start, sp.end);
    const ns = norm(sent);
    if (ns.length < 2) continue;
    let score = dice(sent, question);
    if (ns.includes(q) || (ns.length >= 8 && q.includes(ns))) score = Math.max(score, 0.95);
    if (!best || score > best.score) best = { ...sp, score };
  }
  return best && best.score >= min ? best : null;
}

// ---------- 그릴 줄 ----------
// 메시지 → [{ type, key, ... }]. type: user | assistant(anchor) | tools(calls, thinks) | thinking | note | notice | bgdone | gap | after
export function convoItems(messages, { anchorSeq = null, after = 0 } = {}) {
  const items = [];
  const byId = new Map();
  const seen = new Map();
  const key = (type, seq) => { const k = `${type}:${seq}`; const n = (seen.get(k) || 0) + 1; seen.set(k, n); return n > 1 ? `${k}:${n}` : k; };
  let group = null;
  let anchorAt = -1;
  for (const m of messages || []) {
    if (!m || typeof m !== 'object') continue;
    if (m.role === 'tool_use') {
      if (!group) { group = { type: 'tools', key: key('tools', m.seq), seq: m.seq, calls: [], thinks: [] }; items.push(group); }
      const call = { id: m.toolUseId || `${m.seq}-${group.calls.length}`, tool: m.tool, gist: toolGist(m.tool, m.input), input: m.input, result: null };
      group.calls.push(call);
      if (m.toolUseId) byId.set(m.toolUseId, call);
      continue;
    }
    if (m.role === 'tool_result') { const c = byId.get(m.toolUseId); if (c) c.result = { text: m.text || '', isError: !!m.isError }; continue; }
    if (m.role === 'thinking') {
      const text = String(m.text || '').trim();
      if (!text) continue;
      if (group) group.thinks.push(text); // 도구 사이의 생각은 그 묶음에(묶음을 끊지 않는다)
      else items.push({ type: 'thinking', key: key('thinking', m.seq), seq: m.seq, text });
      continue;
    }
    group = null;
    if (m.role === 'gap') { items.push({ type: 'gap', key: key('gap', m.seq), seq: m.seq, n: m.n || 0 }); continue; }
    if (m.role === 'note') { if (String(m.text || '').trim()) items.push({ type: 'note', key: key('note', m.seq), seq: m.seq, text: String(m.text).trim() }); continue; }
    if (m.role === 'user') {
      const text = String(m.text || '');
      if (!text.trim()) continue;
      const bg = taskNote(text);
      if (bg) { items.push({ type: 'bgdone', key: key('bgdone', m.seq), seq: m.seq, ...bg }); continue; }
      if (m.notice) { items.push({ type: 'notice', key: key('notice', m.seq), seq: m.seq, text: text.trim(), head: firstLine(text) }); continue; }
      items.push({ type: 'user', key: key('user', m.seq), seq: m.seq, text });
      continue;
    }
    if (m.role === 'assistant' && String(m.text || '').trim()) {
      const it = { type: 'assistant', key: key('assistant', m.seq), seq: m.seq, text: m.text, at: m.at ?? null };
      if (anchorSeq != null && m.seq === anchorSeq) anchorAt = items.length;
      items.push(it);
    }
  }
  if (anchorAt >= 0) {
    items[anchorAt] = { ...items[anchorAt], anchor: true };
    if (after > 0) items.splice(anchorAt + 1, 0, { type: 'after', key: 'after', n: after });
  }
  return items;
}
export const firstLine = (s, n = 120) => { const l = String(s || '').trim().split('\n')[0].replace(/\s+/g, ' '); return l.length > n ? `${l.slice(0, n)}…` : l; };

// ---------- 싣기 ----------
// 이어 붙이기: from(포함) 앞은 그대로, 그 뒤는 새로 받은 것으로(AGY 끝 단계는 쓰는 중에 채워진다)
export const mergeTail = (old, add, from) => [...(old || []).filter((m) => m.seq < from), ...(add || [])];
// 앞 페이지: 겹치는 seq는 뺀다
export function mergeHead(older, old) { const first = old && old.length ? old[0].seq : Infinity; return [...(older || []).filter((m) => m.seq < first), ...(old || [])]; }

// ---------- PC 패널 자리 ----------
// list: 할 일 목록(또는 세션 맵 미니 창)의 화면 상자 | null. → { mode: right | left | over, left, top, width, height }
export function panelBox({ list = null, vw, vh, margin = 12, gap = 10, minW = 520, maxW = 760, top = 52 }) {
  const t = Math.max(margin, Math.min(list ? list.top : top, vh - 240));
  const height = Math.max(200, vh - t - margin);
  const full = Math.max(280, Math.min(maxW, vw - 2 * margin));
  if (list) {
    const rs = vw - margin - (list.right + gap);
    if (rs >= minW) return { mode: 'right', left: list.right + gap, top: t, width: Math.min(maxW, rs), height };
    const ls = list.left - gap - margin;
    if (ls >= minW) { const w = Math.min(maxW, ls); return { mode: 'left', left: list.left - gap - w, top: t, width: w, height }; }
  }
  const want = list ? list.left : (vw - full) / 2;
  const left = Math.max(margin, Math.min(want, vw - margin - full));
  return { mode: 'over', left, top: t, width: full, height };
}
