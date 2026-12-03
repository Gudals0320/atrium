// P440: 판 대기열 글의 보낸 쪽·받는 쪽 손(사람 결정 2026-12-03 카드 #1040 "턴 끝 유지 + 15분 알림 + inbox", 리드 go).
// - 묵은 글 머리(staleFront): 판 대기열에서 cfg.staleHeaderMs(기본 10분) 넘게 기다린 에이전트 글은 넣을 때 "[Atrium] HH:MM(N분 전)에 보낸 @보낸이의 글…" 한 줄을 앞에(delivery.mjs _deliver).
//   실제 판 12-03: OmO goal 워커에게 간 head 승인(d6891c7e059)이 몇 시간 대기열에 있는 동안 같은 승인이 --wait 답으로 먼저 갔다. 늦게 들어갈 때 새 지시처럼 읽히지 않게 한다.
// - 덧붙인 지시의 끝(peer 결정 2026-12-03): 덧붙인 지시(unit_followup)를 거두거나(cancelled)·만료되거나(ttl)·못 넣었거나(failed)·고쳤으면(text_changed),
//   그 일의 지시서 폴더 followups.md에 "## <시각> · 취소됨|만료|못 들어감|바뀜: 전달 <ID>" 한 줄(고쳤으면 새 글)을 더한다. merger는 그 파일을 워커가 받은 지시로 읽는다.
//   지시서 폴더가 없는 일은 병합 일 글이 판 기록(store-units unitFollowups)에서 모으고, 그쪽이 들어가지 않은 전달을 뺀다. work-units.mjs는 고치지 않는다(같은 파일 꼴로 더하기만)
import fs from 'node:fs';
import path from 'node:path';
import { BOARD_PREFIX } from './text.mjs';
import { langFor } from './notice-lang.mjs';
import { makeT } from './texts/index.mjs';
import { TEXTS } from './texts/notices.mjs';
import { shownName } from './session-label.mjs';

const t = makeT(TEXTS, 'notices');
const pad = (n) => String(n).padStart(2, '0');
export const hmOf = (at) => { const d = new Date(at); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
// 묵은 글 머리 한 줄. lang: 받는 세션의 언어
export function staleHeadText({ at, waitedMs, from, lang = 'ko' }) {
  return `${BOARD_PREFIX} ${t(lang, 'queue.stale', { hm: hmOf(at), mins: Math.max(1, Math.round(waitedMs / 60000)), from })}`;
}
// followups.md에 더할 한 덩이. what: cancelled | ttl | failed | replaced
export function followupNoteText({ what, deliveryId, at = Date.now(), text = null, lang = 'ko' }) {
  const head = `## ${new Date(at).toISOString().slice(0, 19).replace('T', ' ')} · ${t(lang, `queue.fu.${what}`)}: ${t(lang, 'queue.fu.delivery', { id: deliveryId })}`;
  return text != null ? `${head}\n\n${String(text).replace(/\s+$/, '')}\n\n` : `${head}\n\n`;
}

export class QueueNotice {
  constructor(b, opts = {}) { this.b = b; this.opts = opts; }
  wire(q) {
    this.q = q;
    q.staleFront = (d, waitedMs) => this.staleFront(d, waitedMs);
    q.on('delivery', (d) => { try { this.onDelivery(d); } catch (e) { this.b.log && this.b.log('queue notice error', e.stack); } });
    q.on('text_changed', (r) => { try { this.followupNote(r.sessionId, r.deliveryId, 'replaced'); } catch (e) { this.b.log && this.b.log('queue notice error', e.stack); } });
    q.on('stale_front', (r) => { try { this.b.store.addEvent(r.sessionId, 'delivery_stale_front', r); } catch {} });
    return this;
  }
  nameOf(sid) { const s = this.b.sessions.get(sid) || (this.b.store.getSession ? this.b.store.getSession(sid) : null); return s ? shownName(s) || s.name : String(sid || '').slice(0, 8); }
  staleFront(d, waitedMs) {
    if (!d.fromSession || String(d.text || '').startsWith(`${BOARD_PREFIX} ${t(langFor(this.b, d.sessionId), 'queue.staleMark')}`)) return null; // 다시 뜬 뒤 다시 붙이지 않는다
    return staleHeadText({ at: d.textAt || d.createdAt, waitedMs, from: this.nameOf(d.fromSession), lang: langFor(this.b, d.sessionId) });
  }
  onDelivery(d) {
    if (d.status === 'cancelled') this.followupNote(d.sessionId, d.deliveryId, d.reason === 'ttl' ? 'ttl' : 'cancelled');
    else if (d.status === 'failed') this.followupNote(d.sessionId, d.deliveryId, 'failed');
  }
  // 덧붙인 지시의 끝·고침을 그 일의 followups.md에(지시서 폴더가 있는 일만) → true | false
  followupNote(sessionId, deliveryId, what) {
    const st = this.b.store;
    const fu = st.followupOfDelivery ? st.followupOfDelivery(sessionId, deliveryId) : null;
    if (!fu) return false;
    const u = st.getUnit(fu.unitId);
    const dir = u && u.meta && u.meta.brief && u.meta.brief.dir;
    if (!dir) return false;
    const row = what === 'replaced' ? st.getDelivery(deliveryId) : null;
    try { fs.mkdirSync(dir, { recursive: true }); fs.appendFileSync(path.join(dir, 'followups.md'), followupNoteText({ what, deliveryId, text: row ? row.text : null, lang: langFor(this.b, u.to) })); }
    catch (e) { this.b.log && this.b.log(`unit ${fu.unitId} followup ${what} note failed: ${e.message}`); return false; }
    st.addEvent(sessionId, 'unit_followup_end', { unitId: fu.unitId, deliveryId, what });
    return true;
  }
  stop() {}
}
