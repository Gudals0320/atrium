// P440: 판 대기열 글의 보낸 쪽·받는 쪽 손(사람 결정 2026-12-03 카드 #1040 "턴 끝 유지 + 15분 알림 + inbox", 리드 go).
// - 묵은 글 머리(staleFront): 판 대기열에서 cfg.staleHeaderMs(기본 10분) 넘게 기다린 에이전트 글은 넣을 때 "[Atrium] HH:MM(N분 전)에 보낸 @보낸이의 글…" 한 줄을 앞에(delivery.mjs _deliver).
//   실제 판 12-03: OmO goal 워커에게 간 head 승인(d6891c7e059)이 몇 시간 대기열에 있는 동안 같은 승인이 --wait 답으로 먼저 갔다. 늦게 들어갈 때 새 지시처럼 읽히지 않게 한다.
// - 오래 묶인 글 알림(stall): 보낸 에이전트 글이 판 대기열에서 cfg.stallNoticeMs(기본 15분) 넘게 받는 쪽 턴(working)·질문(waiting)·사람의 입력(user_typing·draft)
//   때문에 기다리거나, OmO가 받아 쥔 채(sent, P434 acceptedAt)·스티어링을 받은 채(P417 held) 대화에 넣지 않으면 보낸 세션에 글마다 한 번 판 알림을 보낸다
//   (까닭 코드·시도 수·받는 쪽이 몇 분째 일하는지·할 수 있는 것: --steer --replace, atrium cancel, 받는 쪽의 atrium inbox). 같은 때 걸린 글은 보낸 세션마다 한 알림으로 묶는다.
//   대기열을 스티어링으로 바꾸지 않는다(P248 "대기열은 턴이 끝난 뒤" 그대로, 사람 결정 카드 #1040). 단 OmO 긴 턴(생명 주기 running)에 묶인 글은
//   15분에 스티어링으로 한 번 올리고(omo-steer-late, 사람 결정 2026-12-12, delivery.mjs lateSteerDue) 알리지 않는다. 올렸지만 못 넣으면(steerWhy) 알린다. 보낸 세션이 그 받는 쪽을 --wait·atrium wait로 기다리면 알리지 않는다(기다림이 돌려준다).
//   알린 글은 메모리에만 적는다(판이 다시 뜨면 아직 묶인 글을 한 번 더 알릴 수 있다)
// - 덧붙인 지시의 끝(peer 결정 2026-12-03): 덧붙인 지시(unit_followup)를 거두거나(cancelled)·만료되거나(ttl)·못 넣었거나(failed)·고쳤으면(text_changed),
//   그 일의 지시서 폴더 followups.md에 "## <시각> · 취소됨|만료|못 들어감|바뀜: 전달 <ID>" 한 줄(고쳤으면 새 글)을 더한다.//   지시서 폴더가 없는 일은 병합 일 글이 판 기록(store-units unitFollowups)에서 모으고, 그쪽이 들어가지 않은 전달을 뺀다. work-units.mjs는 고치지 않는다(같은 파일 꼴로 더하기만)
import fs from 'node:fs';
import path from 'node:path';
import { BOARD_PREFIX } from './text.mjs';
import { langFor } from './notice-lang.mjs';
import { makeT } from './texts/index.mjs';
import { TEXTS } from './texts/notices.mjs';
import { shownName } from './session-label.mjs';

const t = makeT(TEXTS, 'notices');
export const STALL_NOTICE_MS = 15 * 60000;
export const STALL_CHECK_MS = 30000;
// 판 대기열에서 이 까닭으로 기다리면 받는 쪽 때문에 묶인 것이다(잠듦·시작 중은 판이 곧 풀고, 닫힘·터미널 없음은 상한이 끝낸다)
export const STALL_REASONS = new Set(['working', 'waiting', 'trust_wait', 'user_typing', 'draft', 'dialog_open']); // P442: dialog_open(터미널에 고르기·설정 창)
const pad = (n) => String(n).padStart(2, '0');
const firstLine = (s) => { const l = String(s || '').split('\n').find((x) => x.trim() && !x.startsWith(BOARD_PREFIX)) || ''; return l.length > 60 ? l.slice(0, 59) + '…' : l; };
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

// 밀린 글 묶음 머리 한 줄(delivery.mjs _pack). lang: 받는 세션의 언어
export const packHeadText = (n, lang = 'ko') => `${BOARD_PREFIX} ${t(lang, 'queue.pack', { n })}`;

export class QueueNotice {
  constructor(b, opts = {}) { this.b = b; this.opts = opts; this.noticed = new Set(); this.timer = null; }
  wire(q, { start = true } = {}) {
    this.q = q;
    if (start) { this.timer = setInterval(() => { try { this.check(); } catch (e) { this.b.log && this.b.log('queue stall check error', e.stack); } }, this.b.cfg && this.b.cfg.stallCheckMs ? this.b.cfg.stallCheckMs : STALL_CHECK_MS); if (this.timer.unref) this.timer.unref(); }
    q.staleFront = (d, waitedMs) => this.staleFront(d, waitedMs);
    // 밀린 글 묶어 넣기: 일 머리(일마다 턴·보고가 따로다)·하위의 첫 요청·보낸 쪽이 그 답을 기다리는 글·셸에 보내는 글은 혼자 보낸다(packSolo)
    if (q.usePack) q.usePack({ solo: (d) => this.packSolo(d), head: (sid, n) => packHeadText(n, langFor(this.b, sid)) });
    q.on('packed', (r) => { try { this.b.store.addEvent(r.sessionId, 'delivery_packed', r); this.b.log && this.b.log(`delivery packed → ${this.nameOf(r.sessionId)} ${r.deliveryId}: ${r.n} waiting messages in one (${r.chars} chars)`); } catch {} });
    q.on('delivery', (d) => { try { this.onDelivery(d); } catch (e) { this.b.log && this.b.log('queue notice error', e.stack); } });
    q.on('text_changed', (r) => { try { this.followupNote(r.sessionId, r.deliveryId, 'replaced'); } catch (e) { this.b.log && this.b.log('queue notice error', e.stack); } });
    q.on('stale_front', (r) => { try { this.b.store.addEvent(r.sessionId, 'delivery_stale_front', r); } catch {} });
    q.on('late_steer', (r) => { try { this.b.store.addEvent(r.sessionId, 'delivery_late_steer', r); this.b.log && this.b.log(`delivery late steer → ${this.nameOf(r.sessionId)} ${r.deliveryId} after ${Math.round(r.waitedMs / 60000)}m`); } catch {} }); // omo-steer-late
    return this;
  }
  nameOf(sid) { const s = this.b.sessions.get(sid) || (this.b.store.getSession ? this.b.store.getSession(sid) : null); return s ? shownName(s) || s.name : String(sid || '').slice(0, 8); }
  packSolo(d) {
    const b = this.b, s = b.sessions.get(d.sessionId);
    return !!(b.store.tryByDelivery && b.store.tryByDelivery(d.deliveryId)) || !!(b.branch && b.branch.firstOf && b.branch.firstOf.has(d.deliveryId)) || !!(d.fromSession && this.waited(d.fromSession, d.sessionId)) || !!(s && s.kind === 'shell');
  }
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
  // ---------- 오래 묶인 글(stall) ----------
  stallMs() { return (this.b.cfg && this.b.cfg.stallNoticeMs) || STALL_NOTICE_MS; }
  waited(from, to) { const U = this.b.branch && this.b.branch.units; const ws = U && U.waiters ? U.waiters.get(`${from}>${to}`) : null; return !!(ws && ws.size); }
  // 알릴 글 → [{ d, kind: queued | held | steer, sinceMs }]
  stalls(now = Date.now()) {
    const q = this.q; if (!q) return [];
    const ms = this.stallMs(); const out = [];
    const ok = (d) => d.origin === 'agent' && d.fromSession && d.fromSession !== d.sessionId && this.b.sessions.has(d.fromSession) && this.b.sessions.has(d.sessionId) && !this.noticed.has(d.deliveryId) && !this.waited(d.fromSession, d.sessionId);
    for (const d of q.items.values()) {
      if (!ok(d)) continue;
      if (d.status === 'queued' && !d.editing && now - d.createdAt >= ms) {
        if (q.lateSteerPending && q.lateSteerPending(d, now)) continue; // omo-steer-late: OmO 긴 턴에 묶인 글은 스티어링으로 넣는다(알리지 않는다). 못 넣으면 알린다
        // 맨 앞이 아닌 글은 까닭이 비어 있다(앞 글 뒤에 줄 섬). 실제 판 12-03 d6891c7e059: OmO가 쥔 앞 글(sent) 뒤에서 몇 시간 기다렸다
        const head = q._head ? q._head(d.sessionId) : null;
        const behind = head && head !== d ? head : null;
        const reason = d.reason || (behind ? (behind.status === 'queued' ? behind.reason : behind.acceptedAt ? 'omo_held' : behind.status) : null);
        if (STALL_REASONS.has(reason) || (behind && (reason === 'omo_held' || reason === 'sent'))) out.push({ d, kind: 'queued', sinceMs: now - d.createdAt, reason, behind: behind ? behind.deliveryId : null });
      }
      else if (d.status === 'sent' && d.acceptedAt && now - (d.sentAt || d.createdAt) >= ms) out.push({ d, kind: 'held', sinceMs: now - (d.sentAt || d.createdAt) }); // P434: OmO가 받아 쥠
    }
    if (q.held) for (const h of q.held.values()) { const d = h.d; if (d && ok(d) && now - h.at >= ms) out.push({ d, kind: 'steer', sinceMs: now - h.at }); } // P417: 받은 스티어링이 아직 기록에 없다
    return out;
  }
  // 받는 쪽이 지금 턴을 몇 분째 도는가 | null
  busyMin(sid, now = Date.now()) { const s = this.b.sessions.get(sid); const st = s && s.rt && s.rt.turn && s.rt.turn.startedAt; return st && !(s.rt.turn.endedAt >= st) ? Math.max(1, Math.round((now - st) / 60000)) : null; }
  check(now = Date.now()) {
    const list = this.stalls(now);
    if (!list.length) return [];
    const by = new Map();
    for (const x of list) { this.noticed.add(x.d.deliveryId); if (!by.has(x.d.fromSession)) by.set(x.d.fromSession, []); by.get(x.d.fromSession).push(x); }
    const sent = [];
    for (const [from, xs] of by) {
      const lang = langFor(this.b, from);
      const lines = xs.map((x) => {
        const s = this.b.sessions.get(x.d.sessionId);
        const name = this.nameOf(x.d.sessionId); const kind = (s && s.kind) || 'claude';
        return t(lang, `queue.stall.${x.kind}`, { id: x.d.deliveryId, name, mins: Math.max(1, Math.round(x.sinceMs / 60000)), reason: x.reason || x.d.reason || '-', behind: x.behind || null, tries: x.d.attempts || 0, busy: (x.reason || x.d.reason) === 'working' || x.kind === 'steer' ? this.busyMin(x.d.sessionId, now) : null, omo: kind === 'omo', text: firstLine(x.d.text) });
      });
      const text = [`${BOARD_PREFIX} ${t(lang, xs.length === 1 ? 'queue.stall.headOne' : 'queue.stall.headMany', { n: xs.length })}`, ...lines.map((l) => `- ${l}`), t(lang, 'queue.stall.can')].join('\n');
      const n = this.b.queue.enqueue(from, text);
      this.b.store.addEvent(from, 'delivery_stall_notice', { items: xs.map((x) => ({ deliveryId: x.d.deliveryId, to: x.d.sessionId, kind: x.kind, reason: x.d.reason || null, sinceMs: x.sinceMs })), noticeDeliveryId: n.deliveryId });
      this.b.log && this.b.log(`queue stall notice → ${this.nameOf(from)}: ${xs.map((x) => `${x.d.deliveryId} ${x.kind}`).join(', ')}`);
      sent.push(n);
    }
    return sent;
  }
  stop() { if (this.timer) clearInterval(this.timer); this.timer = null; }
}
