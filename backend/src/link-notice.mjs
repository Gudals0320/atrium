// 연결이 바뀔 때 알림(P81, ARCH 4절 K): 받는 쪽의 행동이 바뀌는 때만 짧게 알린다. 내용은 atrium me가 주고 알림은 신호다.
// - 사람이 독립으로 뒀을 때(옛 "떼기", P159): 옛 일 부모와 그 세션에게. 하위 세션이 부모의 child-kill이 아닌 까닭으로 닫혔을 때: 일 부모에게(P159, 없으면 계보 부모).
// - 같은 세션에 짧은 사이(batchMs, 10초)에 생긴 알림은 하나로 묶는다. 하위 세션 여럿을 한꺼번에 닫아도 부모의 턴은 하나다.
// - 잠든 세션은 이 알림 때문에 깨우지 않는다(넣을 때와 보낼 때 모두 본다. 깨면 atrium me로 본다).
// - P420: 글은 받는 세션의 언어(notice-lang langFor)로 짓는다. 줄은 넣을 때 그 세션의 언어로, 묶음 머리·끝 줄은 보낼 때 format(lines, sessionId)이 짓는다.
//   lang을 주지 않으면 ko(P420 전 글 그대로, 옛 시험과 옛 호출)
import { makeT } from './texts/index.mjs';
import { TEXTS } from './texts/notices.mjs';
import { BOARD_PREFIX } from './text.mjs';

const t = makeT(TEXTS, 'notices');
export const NOTICE_BATCH_MS = 10000;
export const meLine = (lang = 'ko') => t(lang, 'link.me');
export const ME_LINE = meLine('ko');

// 닫힌 까닭(backend.closeSession의 reason) → 부모에게 보일 말. killed는 판에서 사람이 닫은 것(부모의 child-kill은 알리지 않는다)
export function closeWhy(reason, lang = 'ko') {
  if (reason === 'killed') return t(lang, 'link.why.killed');
  if (reason === 'pane exited') return t(lang, 'link.why.exited');
  return t(lang, 'link.why.gone');
}
// P159: 사람의 떼기는 독립으로 두기다(계보는 남는다)
export const detachedParentLine = (child, lang = 'ko') => t(lang, 'link.detachedParent', { child });
export const detachedChildLine = (parent, lang = 'ko') => t(lang, 'link.detachedChild', { parent });
export const childClosedLine = (child, why, lang = 'ko') => t(lang, 'link.childClosed', { child, why });

export function noticeText(lines, lang = 'ko') {
  const body = lines.length === 1 ? [`${BOARD_PREFIX} ${lines[0]}`] : [`${BOARD_PREFIX} ${t(lang, 'link.many')}`, ...lines.map((l) => `- ${l}`)];
  return [...body, meLine(lang)].join('\n'); // P263: 알겠다고만 답하라던 줄을 뺐다(받는 쪽이 할 일을 바꾸는 알림이다)
}

// add(sessionId, line): 그 세션의 묶음에 더한다. 첫 줄에서 batchMs 뒤 한 번 보낸다.
// canSend(sessionId) → false면 버린다(닫힘, 닫는 중, 잠듦). send(sessionId, text, lines)
// P181: format(lines, sessionId) → 보낼 글(기본 noticeText, P420: sessionId로 받는 세션의 언어를 고른다). keep(sessionId, line) → 보낼 때 아직 알릴 것인가(false면 그 줄을 뺀다. 다 빠지면 보내지 않는다).
//   줄은 글자이거나 { key, … }(같은 key는 한 번)
const keyOf = (l) => (l && typeof l === 'object' ? l.key : l);
export class NoticeBatcher {
  constructor({ batchMs = NOTICE_BATCH_MS, canSend, send, onDrop = () => {}, format = noticeText, keep = null }) {
    this.batchMs = batchMs; this.canSend = canSend; this.send = send; this.onDrop = onDrop; this.format = format; this.keep = keep;
    this.pending = new Map(); // 세션 ID → { lines, timer }
  }
  add(sessionId, line) {
    if (!this.canSend(sessionId)) { this.onDrop(sessionId, [line]); return false; }
    let p = this.pending.get(sessionId);
    if (!p) {
      p = { lines: [], timer: setTimeout(() => this.flush(sessionId), this.batchMs) };
      if (p.timer.unref) p.timer.unref();
      this.pending.set(sessionId, p);
    }
    if (!p.lines.some((l) => keyOf(l) === keyOf(line))) p.lines.push(line);
    return true;
  }
  flush(sessionId) {
    const p = this.pending.get(sessionId);
    if (!p) return null;
    clearTimeout(p.timer); this.pending.delete(sessionId);
    if (!this.canSend(sessionId)) { this.onDrop(sessionId, p.lines); return null; }
    const lines = this.keep ? p.lines.filter((l) => this.keep(sessionId, l)) : p.lines;
    if (!lines.length) return null;
    return this.send(sessionId, this.format(lines, sessionId), lines);
  }
  // 묶음에서 줄을 뺀다(보내기 전에 까닭이 사라졌을 때)
  drop(sessionId, pred) { const p = this.pending.get(sessionId); if (p) p.lines = p.lines.filter((l) => !pred(l)); }
  flushAll() { for (const id of [...this.pending.keys()]) this.flush(id); }
  stop() { for (const p of this.pending.values()) clearTimeout(p.timer); this.pending.clear(); }
}
