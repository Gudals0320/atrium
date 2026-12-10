// u480f98: 할 일 카드 → "대화에서 보기"의 판 쪽. 판 API session.convo와 카드에 남기는 닻(어느 기록의 어느 답에서 나왔나).
// - 출처(convoSourceOf): 이 PC의 Claude Code 대화 기록(.jsonl), Codex rollout, AGY 대화 db(b.modelFileOf가 찾는 그 파일). 셸·원격 기계·그 밖의 종류는 까닭만.
// - 닻(convoAnchor): 카드를 만들 때 { k: 종류, f: 기록 파일, at: 만든 때 }를 카드에 남긴다(store-decisions.mjs anchor 열). 대화가 바뀌어도(/clear, 다시 띄움) 그 기록을 연다.
//   답의 자리(seq)는 처음 열 때 그 턴이 끝났으면(다음 사람 글이 있으면) 채워 둔다. 닻이 없는 옛 카드는 지금 세션의 기록과 만든 때로 찾는다.
// - session.convo { card | session, beforeTurns?, beforeSeq?, afterSeq? }
//   처음(둘 다 없음): 닻 앞 beforeTurns턴(기본 3)부터 끝까지. 닻 뒤가 길면 가운데를 { role: 'gap', n }으로 줄인다.
//   beforeSeq: 그 앞 beforeTurns턴(위로 올리면 더 싣기). afterSeq: 그 자리부터(포함) 끝까지(세션이 일하는 중 이어 붙이기. AGY는 끝 단계가 쓰는 중에 채워지니
//   창은 afterSeq 이상의 메시지를 받은 것으로 바꾼다).
//   → { ok: true, kind, messages, firstSeq, lastSeq, more, anchor: { seq, how, approx, after } | null, card: { state, answer } | null }
//   | { ok: false, why: shell | remote | kind | no_record | gone | unreadable, kind }
//   웹(휴대폰)도 같은 동사다(session.messages처럼 읽기만).
import fs from 'node:fs';
import { ConvoReader, CONVO_KINDS, anchorIn, turnsBack, cutAfter, afterCount } from './convo-read.mjs';
import { machineOf } from './remote/board.mjs';

const apiError = (code, message) => Object.assign(new Error(message), { code });
export const BEFORE_TURNS = 3; // 닻 앞에 먼저 싣는 사람 지시 턴 수(위로 올리면 더)
const TURNS_MAX = 20;

// 세션 → { src: { k, f } } | { why }
export function convoSourceOf(b, s) {
  if (!s) return { why: 'gone' };
  const kind = s.kind || 'claude';
  if (kind === 'shell') return { why: 'shell', kind };
  if (machineOf(s)) return { why: 'remote', kind };
  if (!CONVO_KINDS.includes(kind)) return { why: 'kind', kind };
  let f = null;
  try { f = b.modelFileOf(s); } catch { f = null; }
  if (!f || !fs.existsSync(f)) return { why: 'no_record', kind };
  return { src: { k: kind, f } };
}
// 카드에 남길 닻(만들 때) | null
export function convoAnchorOf(b, s, at) {
  try { const r = convoSourceOf(b, s); return r.src ? { ...r.src, at } : null; } catch { return null; }
}

const numOr = (v, d) => (v == null || v === '' || !Number.isFinite(Number(v)) ? d : Number(v));

export class ConvoJump {
  constructor(b, { reader = new ConvoReader() } = {}) { this.b = b; this.reader = reader; }
  handlers() { return { 'session.convo': (p) => this.window(p || {}) }; }

  // 카드나 세션 → { src, at, seq, stored, card, kind } | { why, kind }
  target(p) {
    const b = this.b;
    if (p.card != null) {
      const d = b.store.getDecision(p.card);
      if (!d) throw apiError('not_found', `no card #${p.card}`);
      const s = b.sessions.get(d.sessionId) || null;
      const card = { id: d.id, state: d.state, answer: d.answer ?? null, via: d.via ?? null };
      const a = d.anchor && d.anchor.f && CONVO_KINDS.includes(d.anchor.k) ? d.anchor : null;
      if (a) return { src: { k: a.k, f: a.f }, at: a.at ?? d.createdAt, seq: a.seq ?? null, stored: a, card, kind: a.k, id: d.id };
      const r = convoSourceOf(b, s);
      if (!r.src) return { why: r.why, kind: r.kind || (s && s.kind) || null, card };
      return { src: r.src, at: d.createdAt, seq: null, stored: null, card, kind: r.src.k, id: d.id };
    }
    const s = b.resolve(p.session ?? p.sessionId);
    const r = convoSourceOf(b, s);
    if (!r.src) return { why: r.why, kind: r.kind || null, card: null };
    return { src: r.src, at: null, seq: null, stored: null, card: null, kind: r.src.k };
  }

  async window(p) {
    const t = this.target(p);
    if (!t.src) return { ok: false, why: t.why, kind: t.kind, card: t.card };
    const e = this.reader.entry(t.src);
    let ok;
    try { ok = await this.reader.sync(e); } catch (err) { this.b.log && this.b.log('convo read error', err && err.message); return { ok: false, why: 'unreadable', kind: t.kind, card: t.card }; }
    if (!ok.exists) return { ok: false, why: 'no_record', kind: t.kind, card: t.card };
    const n = Math.min(Math.max(1, Math.floor(numOr(p.beforeTurns, BEFORE_TURNS))), TURNS_MAX);
    const R = this.reader;
    const lastSeqOf = (list) => (list.length ? list[list.length - 1].seq : null);
    const anchorView = (a, msgs) => (a ? { seq: a.seq, how: a.how, approx: a.how === 'near', after: afterCount(msgs, a.i) } : null);
    const wantsAnchor = t.at != null || t.seq != null;

    // 이어 붙이기: afterSeq부터(포함) 끝까지(닻은 턴이 이어지면 움직일 수 있어 다시 알린다)
    if (p.afterSeq != null) {
      const after = numOr(p.afterSeq, -1);
      const list = e.msgs.filter((m) => m.seq >= after);
      const a = wantsAnchor ? anchorIn(e.msgs, { seq: t.seq, at: t.at }) : null;
      return { ok: true, kind: t.kind, messages: list, lastSeq: lastSeqOf(list) ?? after, anchor: anchorView(a, e.msgs), card: t.card };
    }
    // 더 앞 페이지: beforeSeq 앞의 n턴
    if (p.beforeSeq != null) {
      const before = numOr(p.beforeSeq, 0);
      const idxOf = (msgs) => { let i = msgs.findIndex((m) => m.seq >= before); return i < 0 ? msgs.length : i; };
      R.until(e, (msgs) => { const i = idxOf(msgs); return i > 0 && turnsBack(msgs, i - 1, n - 1) >= 0; });
      const i = idxOf(e.msgs);
      let s = i > 0 ? turnsBack(e.msgs, i - 1, n - 1) : 0;
      if (s < 0) s = 0;
      const list = e.msgs.slice(s, i);
      return { ok: true, kind: t.kind, messages: list, firstSeq: list.length ? list[0].seq : before, more: s > 0 || !e.complete, card: t.card };
    }
    // 처음: 닻을 찾고 그 앞 n턴부터 끝까지
    let a = null;
    R.until(e, (msgs) => {
      if (!msgs.length) return false;
      if (t.seq != null ? msgs[0].seq > t.seq : wantsAnchor && !(msgs[0].at != null && msgs[0].at <= t.at - 2000)) return false;
      a = wantsAnchor ? anchorIn(msgs, { seq: t.seq, at: t.at }) : null;
      return turnsBack(msgs, a ? a.i : msgs.length - 1, n) >= 0;
    });
    const msgs = e.msgs;
    a = wantsAnchor ? anchorIn(msgs, { seq: t.seq, at: t.at }) : null;
    let s = msgs.length ? turnsBack(msgs, a ? a.i : msgs.length - 1, n) : 0;
    if (s < 0) s = 0;
    const list = cutAfter(msgs.slice(s), a ? a.i - s + 1 : msgs.length - s);
    // 턴이 끝난 닻은 자리를 카드에 남긴다(다음에 열 때 시각으로 다시 찾지 않는다)
    if (a && t.stored && t.stored.seq == null && a.how === 'turn' && a.closed && t.id != null && typeof this.b.store.setDecisionAnchor === 'function') {
      try { this.b.store.setDecisionAnchor(t.id, { ...t.stored, seq: a.seq }); } catch {}
    }
    return { ok: true, kind: t.kind, messages: list, firstSeq: list.length ? list[0].seq : null, lastSeq: lastSeqOf(msgs), more: s > 0 || !e.complete, anchor: anchorView(a, msgs), card: t.card };
  }
}
