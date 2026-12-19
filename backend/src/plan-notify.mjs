// P306: 사람이 레인을 바꾸면(체크·풀기·focus·항목·측정값 지금·마일스톤 끝내기·관리자·상태) 그 레인의 관리자에게 알린다(설계 experiments/p301/p301-design.md 5절, v2 7절).
// - 꼴: "[목표] <레인> <바뀜, 바뀜…>(사용자) · <focus> <체크>/<전체>". 레인마다 한 줄, 여러 레인이면 여러 줄을 한 덩어리로.
// - 보내는 때(판 설정 planNotify): next(기본, 다음 메시지와 = P295 실어 보내기), now(곧바로, 2초 안의 바뀜은 한 글로), off(알리지 않음).
//   next일 때도 마일스톤의 모든 항목이 이번에 체크되면(끝 기준 확인 차례) 그 관리자에게 모인 줄을 곧바로 한 번 보낸다.
// - 실어 보내기: 전달 대기열이 관리자에게 어떤 글이든 처음 보낼 때(decisions.mjs attachFront), 명령 바 글 앞(backend.mjs send)에 모인 줄을 붙인다.
//   실어 보낸 전달이 실패·취소되면 줄을 다시 붙잡는다.
// - 관리자가 없거나 닫혔으면 알리지 않는다(모인 줄도 버린다). 미루기(snooze)는 사람 자기 몫이라 알리지 않는다.
// - 한 번만: 모인 줄은 꺼내면 비우므로 한 바뀜은 한 번만 간다(실린 전달이 실패·취소될 때만 되돌린다). 같은 레인에 이어진 바뀜은 한 줄로 묶고,
//   같은 대상(항목 체크·풀기, focus, 측정값, 마일스톤 상태, 관리자, 상태)의 바뀜은 가장 나중 것만 남긴다. 진행 수는 보낼 때의 지금 값.
// - "모두 체크됨 → 곧바로"는 마일스톤마다 한 번(판 기록 meta planAllNotified, 다시 켜도 같다). 그 뒤 다시 풀고 체크해도 다음 메시지와 간다.
// - 모인 줄은 백엔드 메모리에만 둔다(백엔드를 다시 켜면 버린다. 레인의 바뀜 기록 plan_log와 atrium plan show의 "남이 바꾼 것"은 그대로).
// - P501: 깨우기를 켠 레인(drive)은 이 메모리 길을 쓰지 않고 lane-drive.mjs가 판 기록에 모은다(때는 drive가 정한다: now·next와 "모두 체크됨 → 곧바로"는
//   보지 않고, off면 사람의 바뀜을 모으지 않는다). 실어 보내기는 같은 자리(take)에서 켠 레인의 모인 줄도 함께 꺼내고, 실패·취소되면 둘 다 되돌린다.
//   끈 레인은 아래 그대로다.
// - P504: 대기열 손(실패·취소 되돌리기)은 처음 줄을 꺼낼 때(take) 단다. 판은 PlanNotes를 대기열보다 먼저 만들어 생성자에서는 달지 못했다(실제 판에서 되돌리기가 돌지 않았다).
import { planSummary } from './plan.mjs';
import { sessionLangOf, boardLangOfBackend } from './lang.mjs';
import { t as tl } from './texts/lane.mjs'; // P513: [목표] 줄은 관리자 세션의 언어(en [Goal])

export const PLAN_NOTIFY = ['next', 'now', 'off'];
export const PLAN_NOTE_HEAD = tl('ko', 'goalHead'); // P513: ko 머리(옛 이름). 언어별은 tl(lang, 'goalHead')
export const NOW_DEBOUNCE_MS = 2000;
const QUIET_OPS = new Set(['snooze']); // 알리지 않는 사람 연산

// 기록 한 줄(plan_log summary) → 알림 조각. 사람 표시는 줄 끝에 한 번
export function changeBit(l) { return String((l && l.summary) || '').replace(/\s+/g, ' ').trim(); }
// 같은 대상이면 나중 것이 앞 것을 갈음하는 열쇠(항목 체크·풀기는 한 열쇠, 더하기·고치기·지우기는 따로)
export function bitKey(l) {
  const op = l && l.op, ref = (l && l.ref) || '';
  if (op === 'check' || op === 'uncheck') return 'chk:' + ref;
  if (op === 'msDone' || op === 'msReopen') return 'ms:' + ref;
  if (op === 'focus' || op === 'owner' || op === 'status') return op;
  if (op === 'metricNow') return 'metric:' + ref;
  return op + ':' + ref;
}
// 모인 조각(Map 열쇠 → 글)에 더한다. 같은 열쇠는 지우고 끝에 다시(나중 것, 나중 차례)
export function mergeBits(m, logs) {
  for (const l of logs || []) { const b = changeBit(l); if (!b) continue; const k = bitKey(l); m.delete(k); m.set(k, b); }
  return m;
}
// 이번 바뀜에서 새로 "모두 체크됨"이 된 마일스톤 코드들(전에는 아니었고 지금은 모두 체크)
export function newlyAllChecked(beforeDoc, afterDoc, now = Date.now()) {
  const b = planSummary(beforeDoc, now), a = planSummary(afterDoc, now);
  if (!a) return [];
  const was = new Map((b ? b.milestones : []).map((m) => [m.code, m.allChecked]));
  return a.milestones.filter((m) => m.allChecked && !was.get(m.code)).map((m) => m.code);
}
// 레인 한 줄: { name, bits: [...], focus: { code, done, total } | null } → "[목표] 수집 M2.4 체크, M2.6 체크(사용자) · M2 4/7"
// P513: lang = 받는 관리자의 언어(빼면 ko). bits는 저장된 바뀜 기록 글 그대로
export function noteLine({ name, bits, focus, lang = 'ko' }) {
  const uniq = [...new Set((bits || []).filter(Boolean))];
  const tail = focus ? ' · ' + focus.code + ' ' + focus.done + '/' + focus.total : '';
  return tl(lang, 'goalHead') + ' ' + name + ' ' + (uniq.length ? uniq.join(', ') : tl(lang, 'changed')) + tl(lang, 'byUser') + tail;
}

// delivery-fu 1: 실은 몫을 판 DB에 쓰는 꼴(pend Map → [planId, [[열쇠, 글]…]] 목록)과 되읽기
const rideOut = (r) => ({ sessionId: r.sessionId, pend: [...r.pend].map(([planId, p]) => [planId, [...p.bits]]), ...(r.drive ? { drive: r.drive } : {}) });
const rideIn = (v) => ({ sessionId: v.sessionId, pend: new Map((v.pend || []).map(([planId, bits]) => [planId, { bits: new Map(bits || []) }])), ...(v.drive ? { drive: v.drive } : {}) });

export class PlanNotes {
  // b: 백엔드(sessions, store, queue, features?, log). opts: { mode?: () => 'next'|'now'|'off', now? }
  constructor(b, { mode = null, now = null, debounceMs = NOW_DEBOUNCE_MS } = {}) {
    this.b = b; this.modeFn = mode; this.now = now || (() => Date.now()); this.debounceMs = debounceMs;
    this.pending = new Map(); // 관리자 세션 ID → Map(planId → { bits: Map(열쇠 → 글) })
    this.timers = new Map(); // 관리자 세션 ID → 곧바로 보내기 타이머
    this.rides = new Map(); // 전달 ID → { sessionId, pend: Map }(실패·취소되면 되돌린다)
    // delivery-fu 1: 이 관계는 판 DB(deliveries.ride_notes.plan)에도 둔다. 다시 뜬 판이 끝나지 않은 전달의 몫을 읽어, 그 전달이 취소·실패하면 줄을 되돌린다
    try { for (const r of b.store && b.store.activeRideNotes ? b.store.activeRideNotes('plan') : []) this.rides.set(r.deliveryId, rideIn(r.value)); } catch (e) { b.log && b.log('plan note rides load error', e && e.stack); }
    this.wireQueue(b.queue);
  }
  wireQueue(q) {
    if (!q || typeof q.on !== 'function' || this.wiredQueue === q) return;
    this.wiredQueue = q;
    q.on('delivery', (e) => { try { this.onDelivery(e); } catch (err) { this.b.log && this.b.log('plan note ride error', err && err.stack); } });
  }
  mode() {
    if (this.modeFn) return this.modeFn();
    try { const f = this.b.features; const v = f && f.settings ? f.settings.get().planNotify : null; if (PLAN_NOTIFY.includes(v)) return v; } catch {}
    return 'next';
  }
  ownerOpen(id) { return !!(id && this.b.sessions && this.b.sessions.has(id)); }
  // Plans.commit이 사람의 바뀜마다 부른다. before·after: 레인 줄(plans 표), logs: [{ op, ref, summary }]
  onHuman(before, after, logs) {
    const mode = this.mode();
    if (after && after.drive && this.b.laneDrive) { // P501: 켠 레인은 lane-drive가 모은다
      const bits = mode === 'off' ? [] : (logs || []).filter((l) => !QUIET_OPS.has(l.op) && changeBit(l)).map((l) => [bitKey(l), changeBit(l)]);
      this.b.laneDrive.gatherHuman(after, bits);
      return { sent: false, queued: bits.length > 0, why: 'drive' };
    }
    if (mode === 'off') return { sent: false, why: 'off' };
    const loud = (logs || []).filter((l) => !QUIET_OPS.has(l.op) && changeBit(l));
    if (!loud.length) return { sent: false, why: 'quiet' };
    const owner = after.owner;
    if (!this.ownerOpen(owner)) { if (before && before.owner) this.drop(before.owner, after.planId); return { sent: false, why: 'no_owner' }; }
    // 관리자가 바뀌었으면 옛 관리자에게 모인 이 레인의 줄은 새 관리자에게 옮긴다
    const moved = before && before.owner && before.owner !== owner ? this.drop(before.owner, after.planId) : null;
    const m = this.pending.get(owner) || new Map();
    const p = m.get(after.planId) || moved || { bits: new Map() };
    if (moved && p !== moved) for (const [k, v] of moved.bits) if (!p.bits.has(k)) p.bits.set(k, v);
    mergeBits(p.bits, loud);
    m.set(after.planId, p); this.pending.set(owner, m);
    const done = this.firstAllChecked(after.planId, newlyAllChecked(before && before.doc, after.doc, this.now()));
    if (mode === 'now') { this.later(owner); return { sent: false, queued: true, why: 'now', ...(done.length ? { allChecked: done } : {}) }; }
    if (done.length) { const f = this.flush(owner, 'all_checked'); return { sent: !!f, why: 'all_checked', allChecked: done, deliveryId: f ? f.deliveryId : null }; }
    return { sent: false, queued: true, why: 'next' };
  }
  // 처음 모두 체크된 마일스톤만 남기고 표시한다(마일스톤마다 한 번, 판 기록 meta에 남겨 다시 켜도 같다)
  firstAllChecked(planId, codes) {
    if (!codes.length) return [];
    let seen = {}; try { seen = this.b.store.getMeta('planAllNotified') || {}; } catch {}
    const had = new Set(seen[planId] || []);
    const fresh = codes.filter((c) => !had.has(c));
    if (fresh.length) { try { this.b.store.setMeta('planAllNotified', { ...seen, [planId]: [...had, ...fresh] }); } catch {} }
    return fresh;
  }
  drop(owner, planId) {
    const m = this.pending.get(owner); if (!m) return null;
    const p = m.get(planId) || null; m.delete(planId); if (!m.size) this.pending.delete(owner);
    return p;
  }
  later(owner) {
    if (this.timers.has(owner)) return;
    const t = setTimeout(() => { this.timers.delete(owner); try { this.flush(owner, 'now'); } catch (e) { this.b.log && this.b.log('plan note flush error', e && e.stack); } }, this.debounceMs);
    if (t.unref) t.unref();
    this.timers.set(owner, t);
  }
  // 모인 줄 글(레인마다 지금 focus 진행을 붙인다) → { text, pend } | null. 꺼내면 모인 줄은 비운다
  take(owner) {
    this.wireQueue(this.b.queue); // P504: 판은 Branch(곧 PlanNotes)를 대기열보다 먼저 만든다(backend.mjs). 생성자에서 못 단 대기열 손을 처음 꺼낼 때 단다(없으면 실패·취소 되돌리기가 돌지 않는다)
    let dv = null; try { dv = this.b.laneDrive ? this.b.laneDrive.takeFor(owner) : null; } catch (e) { this.b.log && this.b.log('lane drive take error', e && e.stack); } // P501: 켠 레인의 모인 줄
    const m = this.pending.get(owner);
    if (!m || !m.size) return dv ? { text: dv.lines.join('\n'), pend: new Map(), lanes: dv.lines.length, drive: dv.back } : null;
    this.pending.delete(owner);
    if (this.timers.has(owner)) { clearTimeout(this.timers.get(owner)); this.timers.delete(owner); }
    if (!this.ownerOpen(owner)) return null;
    const lines = [];
    let lang = 'ko'; try { lang = sessionLangOf(this.b.sessions.get(owner), boardLangOfBackend(this.b)); } catch {} // P513
    for (const [planId, p] of m) {
      let r = null; try { r = this.b.store.getPlan(planId); } catch {}
      if (!r || r.deletedAt || r.owner !== owner) continue; // 지운 레인, 그새 관리자가 바뀐 레인은 뺀다
      const s = planSummary(r.doc, this.now());
      lines.push(noteLine({ name: r.name, bits: [...p.bits.values()], focus: s && s.focus ? { code: s.focus.code, done: s.focus.done, total: s.focus.total } : null, lang }));
    }
    if (dv) lines.push(...dv.lines);
    if (!lines.length) return null;
    return { text: lines.join('\n'), pend: m, lanes: lines.length, ...(dv ? { drive: dv.back } : {}) };
  }
  // 실은 몫을 적는다(메모리 + 판 DB). backend.mjs 사람 글 앞(human_front)도 이 길
  keepRide(deliveryId, h, owner) {
    const r = { sessionId: owner, pend: h.pend, ...(h.drive ? { drive: h.drive } : {}) };
    this.rides.set(deliveryId, r);
    try { if (this.b.store && this.b.store.setDeliveryRideNote) this.b.store.setDeliveryRideNote(deliveryId, 'plan', rideOut(r)); } catch (e) { this.b.log && this.b.log('plan note rides save error', e && e.stack); }
  }
  // 전달에 실어 보냄(attachFront·명령 바 글 앞) → 글 | null
  attach(owner, deliveryId, why = 'ride') {
    const h = this.take(owner);
    if (!h) return null;
    if (deliveryId) this.keepRide(deliveryId, h, owner);
    try { this.b.store.addEvent(owner, 'plan_note', { why, deliveryId: deliveryId || null, lanes: h.lanes }); } catch {}
    return h.text;
  }
  // 곧바로 보통 메시지(대기열)로 → { deliveryId } | null
  flush(owner, why = 'now') {
    const h = this.take(owner);
    if (!h || !this.b.queue) return null;
    const d = this.b.queue.enqueue(owner, h.text, { origin: { kind: 'human' } });
    this.keepRide(d.deliveryId, h, owner);
    try { this.b.store.addEvent(owner, 'plan_note', { why, deliveryId: d.deliveryId, lanes: h.lanes }); } catch {}
    return { deliveryId: d.deliveryId };
  }
  onDelivery(e) {
    if (!e || !this.rides.has(e.deliveryId)) return;
    if (e.status === 'confirmed' || e.status === 'unconfirmed') { this.rides.delete(e.deliveryId); return; }
    if (e.status !== 'failed' && e.status !== 'cancelled') return;
    const r = this.rides.get(e.deliveryId); this.rides.delete(e.deliveryId);
    if (r.drive && this.b.laneDrive) try { this.b.laneDrive.restore(r.drive); } catch {} // P501: 켠 레인의 줄은 레인 기록으로 되돌린다
    if (!this.ownerOpen(r.sessionId)) return;
    const m = this.pending.get(r.sessionId) || new Map();
    // 되돌린 줄 뒤에 그새 모인 줄(같은 열쇠면 그새 것이 나중이라 이긴다)
    for (const [planId, p] of r.pend) { const cur = m.get(planId); const bits = new Map(p.bits); if (cur) for (const [k, v] of cur.bits) { bits.delete(k); bits.set(k, v); } m.set(planId, { bits }); }
    this.pending.set(r.sessionId, m);
    try { this.b.store.addEvent(r.sessionId, 'plan_note_back', { deliveryId: e.deliveryId, status: e.status }); } catch {}
  }
  // 세션이 닫혔다: 모인 줄을 버린다
  onClosed(s) { const id = s && (s.sessionId || s); this.pending.delete(id); if (this.timers.has(id)) { clearTimeout(this.timers.get(id)); this.timers.delete(id); } }
  pendingCount(owner) { const m = this.pending.get(owner); return m ? m.size : 0; }
  stop() { for (const t of this.timers.values()) clearTimeout(t); this.timers.clear(); }
}
