// 음성 받아쓰기 다듬기(voice.fix)를 입력칸에 반영하는 순수 함수(시험 test/voice-fix-lib.test.mjs).
// 들은 확정 토막마다 입력칸 속 자리를 따라간다(span). 다듬은 글은 그 토막이 넣은 그대로일 때만 바꾸고, 사람이 그 안을 고쳤으면 덮지 않는다.
// span = { id: 녹음 id, seq: 확정 토막 번호, a, b: 입력칸 자리 [a, b), text: 그 자리의 글, kind: 'seg'(들은 토막) | 'fix'(다듬은 낱말), from?: 다듬기 전 글, at: 만든 때 }
// - 고친 자리가 span 앞이면 민다, 뒤면 그대로, 안과 겹치면 그 span은 버린다(사람이 손댄 토막: 다듬지도 되돌리지도 않는다)
// - 녹음이 끝난 뒤에도 늦게 온 다듬기를 받으려고 토막을 SEG_KEEP_MS 동안 기억한다. 되돌리기용 fix는 FIX_KEEP_MS 동안
import { diffRange } from './voice-text.js';

export const SEG_KEEP_MS = 12 * 1000; // 백엔드가 끝난 뒤 10초까지 다듬기를 보낸다(voice.mjs FIX_LATE_MS) + 여유
export const FIX_KEEP_MS = 60 * 1000;

// 바뀐 범위(at에서 removed 지우고 added 넣음)를 지나 span을 옮긴다. 겹친 span은 뺀다.
// ins: 넣은 글(알면). 다듬은 낱말(fix) 끝에 빈칸·문장부호 없이 붙여 친 글은 그 낱말을 고친 것으로 본다(Electron → Electrons)
export function shiftSpans(spans, at, removed, added, ins = null) {
  const out = [];
  const d = added - removed;
  for (const s of spans || []) {
    if (removed === 0) {
      if (at <= s.a) out.push({ ...s, a: s.a + d, b: s.b + d });
      else if (at > s.b || (at === s.b && !(s.kind === 'fix' && ins != null && ins !== '' && !/^[\s.,!?;:)\]}'"…。、]/.test(ins)))) out.push(s);
      continue; // 토막 안에 끼워 넣음
    }
    if (at + removed <= s.a) out.push({ ...s, a: s.a + d, b: s.b + d });
    else if (at >= s.b) out.push(s);
  }
  return out;
}

// 손으로 고친 글(prev → next)에 맞춰 옮긴다
export function editSpans(spans, prev, next) {
  if (!spans || !spans.length || prev === next) return spans || [];
  const r = diffRange(prev, next);
  return shiftSpans(spans, r.at, r.removed, r.added, String(next).slice(r.at, r.at + r.added));
}

// 들은 토막을 기억한다. a: 입력칸에 들어간 자리, text: 들어간 글(앞 빈칸 포함일 수 있다)
export function addSeg(spans, { id, seq, a, text, now = Date.now() }) {
  if (!id || !seq || !text) return spans || [];
  return [...(spans || []).filter((s) => !(s.kind === 'seg' && s.id === id && s.seq === seq)), { id, seq, a, b: a + text.length, text, kind: 'seg', at: now }];
}

// 다듬기 반영 → null(손댔거나 모르는 토막) | { text, spans, at, removed, added, pair: { from, to } }
export function applyFix(text, spans, { id, seq, from, to }, now = Date.now()) {
  const s = String(text ?? '');
  const seg = (spans || []).find((x) => x.kind === 'seg' && x.id === id && x.seq === seq);
  if (!seg || !from || !to || from === to) return null;
  if (s.slice(seg.a, seg.b) !== seg.text) return null; // 손댄 토막
  const idx = seg.text.indexOf(from);
  if (idx < 0) return null;
  const at = seg.a + idx;
  const out = s.slice(0, at) + to + s.slice(at + from.length);
  const rest = shiftSpans(spans.filter((x) => x !== seg), at, from.length, to.length);
  const fix = { id, seq, a: at, b: at + to.length, text: to, from, kind: 'fix', at: now };
  return { text: out, spans: [...rest, fix], at, removed: from.length, added: to.length, pair: { from, to } };
}

// 되돌리기: 아직 그대로인 다듬은 낱말을 원문으로(뒤에서부터 바꿔 앞 자리가 흔들리지 않게). which: (span) => bool
//   → { text, spans, undone, edits: [{ at, removed, added }] }
export function undoFixes(text, spans, which = () => true) {
  let s = String(text ?? '');
  let list = [...(spans || [])];
  const targets = list.filter((x) => x.kind === 'fix' && which(x)).sort((p, q) => q.a - p.a);
  const edits = [];
  let undone = 0;
  for (const f of targets) {
    const cur = list.find((x) => x === f);
    if (!cur) continue;
    list = list.filter((x) => x !== cur);
    if (s.slice(cur.a, cur.b) !== cur.text) continue; // 손댄 낱말은 그대로 둔다
    s = s.slice(0, cur.a) + cur.from + s.slice(cur.b);
    list = shiftSpans(list, cur.a, cur.text.length, cur.from.length);
    edits.push({ at: cur.a, removed: cur.text.length, added: cur.from.length });
    undone++;
  }
  return { text: s, spans: list, undone, edits };
}

// 오래된 것 버리기: 녹음 중(liveId)의 토막은 두고, 끝난 녹음의 토막은 SEG_KEEP_MS, 다듬은 낱말은 FIX_KEEP_MS 뒤
export function pruneSpans(spans, { now = Date.now(), liveId = null, endedAt = {} } = {}) {
  return (spans || []).filter((x) => {
    if (x.kind === 'fix') return now - x.at < FIX_KEEP_MS;
    if (x.id === liveId) return true;
    const end = endedAt[x.id];
    return end == null ? now - x.at < FIX_KEEP_MS : now - end < SEG_KEEP_MS;
  });
}

// 들은 글 자리(voice-text.js reg)를 다듬기에 맞춘다: 바뀐 곳이 확정 글 안이면 길이만, 앞이면 민다
export function regAfterFix(reg, at, removed, added) {
  if (!reg) return reg;
  const d = added - removed;
  if (at + removed <= reg.start) return { ...reg, start: reg.start + d };
  if (at >= reg.start && at + removed <= reg.start + reg.fin) return { ...reg, fin: reg.fin + d };
  return reg;
}

// 알림 글: 바뀐 낱말 짝들 → "쿠더 → CUDA, 파이토워치 → PyTorch"(길면 줄인다)
export function fixPairs(from, to) {
  const a = String(from || '').split(/(\s+)/), b = String(to || '').split(/(\s+)/);
  if (a.length !== b.length) return [{ from: String(from), to: String(to) }];
  const out = [];
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i] && a[i].trim()) out.push({ from: a[i], to: b[i] });
  return out.length ? out : [{ from: String(from), to: String(to) }];
}
export function fixSummary(pairs, max = 80) {
  const s = (pairs || []).map((p) => p.from + ' → ' + p.to).join(', ');
  return s.length > max ? s.slice(0, max - 1) + '…' : s;
}

// 설정 › 음성의 맞는 이름 칸과 이번 달 비용 표시(VoiceSettings.jsx)
export const NAMES_MAX = 600; // 백엔드 settings.mjs voiceTerms max와 같다
// 칸 글 → 이름 수(백엔드 voice-fix.mjs parseNames처럼 줄·쉼표·쌍반점으로 나누고 같은 이름은 한 번)
export function namesCount(s) {
  const seen = new Set();
  for (const raw of String(s || '').split(/[\n,;]+/)) { const n = raw.replace(/\s+/g, ' ').trim().toLowerCase(); if (n && n.length <= 60) seen.add(n); }
  return seen.size;
}
// 추정 금액(달러): 1센트 아래는 네 자리까지, 그 위는 두 자리. 모르면 ?
export function fmtUsd(v) {
  if (v == null || !Number.isFinite(v)) return '$?';
  if (v === 0) return '$0';
  if (v < 0.01) return '$' + (v < 0.0001 ? '<0.0001' : v.toFixed(4));
  return '$' + v.toFixed(2);
}
