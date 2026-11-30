// P396(p390 설계 U1·U2): 판 예약(I8, schedules.mjs)을 판에 붙인다. 엔진의 ctx(대상 상태, 전달 대기열, 깨우기, Thread, 연결, 결정 카드),
// atrium schedule 동사(권한: 에이전트는 자기 자신과 일 하위(자손)에게만, 동료·독립·상위는 not_yours. 자체 오케스트레이션 세션은 자기 자신만),
// 창·휴대폰 API(schedule.create | cancel | list, P407 get | fire | pause | resume | restore | dismiss, 알림 schedule.updated). 사람(창·휴대폰)은 모든 에이전트 세션에 건다.
// 예약은 잠재우기를 막지 않는다(sleep.mjs sessionActivity를 건드리지 않는다). features.mjs가 attachSchedules를 부른다.
import { ScheduleEngine, SCHED, fmtFull, relText, durText } from './schedules.mjs';
import { deriveState } from './state.mjs';
import { userClosed } from './user-close.mjs';
import { checkAgentText } from './work-units.mjs';
import { shownName } from './session-label.mjs';
import { clip } from './text.mjs';

const err = (code, message, extra = {}) => Object.assign(new Error(message), { code }, extra);
const nameOf = (s) => (s ? shownName(s) || s.name : null);

// 만든 예약의 사람 글(atrium schedule 출력)
export function createdLines(v, { self = true, now = Date.now() } = {}) {
  const who = self ? '너에게' : `@${v.targetName}에게`;
  const rep = v.everyMs ? `, 그 뒤 ${durText(v.everyMs)}마다${v.times ? ` ${v.times}번까지` : ''}${v.until ? ` ${v.until}까지` : ''}` : '';
  return [
    `예약 #${v.id}: ${who} ${v.dueText}(${relText(v.dueAt - now)}) 보낸다${rep}. 지우기: atrium schedule --cancel ${v.id}`,
    self ? '판이 그때 너를 깨워 넣는다(잠들어도 된다). 기다리는 동안 턴을 끝내고 쉰다.' : '판이 그때 그 세션을 깨워 넣는다(새 일을 만들지 않는 이어지는 글이다).',
    `Atrium이나 PC가 꺼졌다 켜지면 Atrium을 연 때부터 이어 간다(꺼진 동안 지난 것은 ${v.missed === 'skip' ? '건너뛰고 알린다' : v.missed === 'ask' ? '사람에게 보낼지 묻는다' : '늦음 표시를 붙여 한 번 보낸다'}).`,
  ];
}

export function attachSchedules(b, f, { timers = true } = {}) {
  const store = b.store;
  const sessionOf = (id) => (id ? b.sessions.get(id) || null : null);
  const targetOf = (id) => {
    const s = sessionOf(id);
    if (!s) { let row = null; try { row = store.getSession(id); } catch {} return { exists: false, name: row ? nameOf(row) : null }; }
    const st = deriveState(s.rt).state;
    return { exists: true, kind: s.kind || 'claude', userClosed: userClosed(s), sleeping: st === 'sleeping' || !!s.rt.sleep, state: st, name: nameOf(s) };
  };
  const decisions = () => (b.branch && b.branch.decisions) || null;
  // P397: 예약이 바뀌면 대상 세션의 요약(sched: 노드 배지·맵 카드·휴대폰 줄)을 다시 보낸다. 같은 틱의 여러 바뀜은 한 번에
  const bumped = new Set();
  const bump = (sid) => { if (!sid) return; if (!bumped.size) setImmediate(() => { const ids = [...bumped]; bumped.clear(); for (const id of ids) { const s = sessionOf(id); if (s && b.broadcastSession) try { b.broadcastSession(s); } catch (e) { b.log('schedule bump error', e.message); } } }); bumped.add(sid); };
  const engine = new ScheduleEngine({
    store, now: () => Date.now(), log: (m) => b.log(m), broadcast: (ev, d) => { if (b.api) b.api.broadcast(ev, d); if (ev === 'schedule.updated' && d) bump(d.target); },
    targetOf,
    enqueue: (sid, text, o = {}) => b.queue.enqueue(sid, text, { ...(o.raw ? { raw: true } : {}), origin: o.origin || { kind: 'board' } }),
    wake: (sid) => { const s = sessionOf(sid); if (s && b.sleeper && b.sleeper.wakeFor) b.sleeper.wakeFor(s, 'schedule').catch(() => {}); },
    notify: (sid, text) => { if (sessionOf(sid)) b.queue.enqueue(sid, text, { origin: { kind: 'board' } }); },
    thread: (x) => f.thread.add({ text: x.text, targets: x.targets, deliveries: x.deliveries, source: 'schedule' }),
    link: (fromId, toId, x) => {
      const from = sessionOf(fromId), t = sessionOf(toId);
      if (!from || !t || !b.branch || !b.branch.verbs) return;
      const l = b.branch.verbs.link(from, t);
      if (l) b.linkEvent(l, 'prompt', x.text, { via: 'schedule', deliveryId: x.deliveryId, tag: 'schedule', scheduleId: x.scheduleId });
    },
    askCard: (r, info) => {
      const D = decisions();
      if (!D || !sessionOf(r.target)) return null;
      const who = r.by.kind === 'human' ? '사람이 건 것' : r.source === 'carried' ? '잠들기 전 세션 안 예약' : `@${r.by.name || '?'}가 건 것`;
      const d = D.boardCard(r.target, { question: `예약 #${r.id}(${who})이 판이 꺼져 있는 동안 지났다(원래 ${fmtFull(info.dueAt)}). 지금 @${r.targetName || nameOf(sessionOf(r.target))}에게 보낼까요? 글: ${clip(r.text, 120)}`, options: ['지금 보냄', '버림'] });
      return d ? d.id : null;
    },
    cardOpen: (id) => { const D = decisions(); const d = D ? D.store().getDecision(id) : null; return !!d && d.state === 'open'; },
    closeCard: (id) => { const D = decisions(); if (!D) return; D.unclaim(id); D.store().endDecision(id, { state: 'closed', via: 'schedule' }); D.changed(); },
    claimCard: (id, fn) => { const D = decisions(); if (D) D.claim(id, fn); },
    canRun: () => !!(b.adapter && b.adapter.connected && b.termOk),
  }, { graceMs: (b.cfg && b.cfg.scheduleGraceMs) || SCHED.graceMs });
  if (b.queue && typeof b.queue.on === 'function') b.queue.on('delivery', (d) => { try { engine.onDelivery(d); } catch (e) { b.log('schedule delivery error', e.stack); } });
  engine.start({ timers });

  // atrium schedule. o: { text, in, at, to, every, times, until, missed } | { list, all } | { cancel }
  const verb = (caller, o = {}) => {
    if (o.list) return { schedules: engine.list({ sessionId: o.all ? null : caller.sessionId }), all: !!o.all, me: caller.sessionId, now: Date.now() };
    if (o.cancel != null && o.cancel !== true) {
      const r = engine.find(o.cancel);
      if (r.by.sessionId !== caller.sessionId && r.target !== caller.sessionId) throw err('not_yours', `예약 #${r.id}은 네가 건 것도 너에게 걸린 것도 아니다. 지울 수 없다(사람은 판에서 지운다). 너의 것: atrium schedule --list`);
      return { ...engine.cancel(r.id, { kind: 'agent', sessionId: caller.sessionId, name: nameOf(caller) }), cancelled: true };
    }
    const text = o.text == null ? '' : String(o.text);
    if (!text.trim()) throw err('bad_request', '보낼 글을 준다: atrium schedule "<글>" --in 2h (또는 --at "YYYY-MM-DD HH:MM")');
    checkAgentText(text, '예약 글');
    let t = caller;
    const ref = o.to == null || o.to === true ? '' : String(o.to).trim().replace(/^@/, '');
    if (o.to === true) throw err('bad_request', '--to 뒤에 받을 세션 이름을 준다(빼면 너 자신)');
    if (ref && ![caller.name, caller.agentName, nameOf(caller), caller.sessionId].filter(Boolean).includes(ref)) {
      t = b.branch.verbs.target(caller, ref); // 닫힘(closed)·없음(not_found, 비슷한 이름)·셸(not_agent)은 여기서 거절
      const perm = b.branch.permFor ? b.branch.permFor(caller) : null;
      if (perm && perm.orchestrates) throw err('not_yours', `이 세션은 자체 오케스트레이션 하네스라 예약은 너 자신에게만 건다(--to 없이). 지금 보낼 거면 atrium prompt ${t.name} "<글>"`);
      if (!b.branch.relIndex().isWorkDescendant(t.sessionId, caller.sessionId)) throw err('not_yours', `@${nameOf(t)}는 너의 일 하위가 아니다. 예약은 너 자신과 너의 일 하위(자손)에게만 건다(동료·독립·상위에게는 안 된다). 지금 보낼 거면 atrium prompt ${t.name} "<글>"`);
    }
    const v = engine.create({
      target: { sessionId: t.sessionId, name: nameOf(t), workspaceKey: t.workspaceKey || null }, text,
      when: { in: o.in, at: o.at, every: o.every, times: o.times, until: o.until }, missed: o.missed,
      by: { kind: 'agent', sessionId: caller.sessionId, name: nameOf(caller), via: 'cli' }, source: 'agent',
    });
    b.log(`atrium schedule ${caller.name} → ${t.name} #${v.id} at ${v.dueText}`);
    return { ...v, self: t === caller, lines: createdLines(v, { self: t === caller }) };
  };

  // 창·휴대폰(사람). 모든 에이전트 세션에 건다
  const handlers = {
    'schedule.create': (p = {}, c = null) => {
      if (!p.session) throw err('bad_request', 'session required');
      const s = b.resolve(p.session);
      if ((s.kind || 'claude') === 'shell') throw err('not_agent', `@${nameOf(s)} 세션은 일반 셸입니다. 예약은 에이전트 세션에만 걸 수 있습니다.`);
      return engine.create({
        target: { sessionId: s.sessionId, name: nameOf(s), workspaceKey: s.workspaceKey || null }, text: p.text,
        when: { in: p.in, at: p.at, every: p.every, times: p.times, until: p.until }, missed: p.missed,
        by: { kind: 'human', via: c && (c.remote || (c.auth && c.auth.device)) ? 'phone' : 'ui' }, source: 'human',
      });
    },
    'schedule.cancel': (p = {}) => engine.cancel(p.id, { kind: 'human' }),
    'schedule.list': (p = {}) => ({ schedules: engine.list({ sessionId: p.session ? b.resolve(p.session).sessionId : null, all: !!p.all, panel: !!p.panel }) }),
    // P407: 반복·예약 패널의 상세·동작(사람만. atrium schedule CLI에는 없다)
    'schedule.get': (p = {}) => engine.get(p.id),
    'schedule.fire': (p = {}) => engine.fireNow(p.id, { kind: 'human' }),
    'schedule.pause': (p = {}) => engine.pause(p.id),
    'schedule.resume': (p = {}) => engine.resume(p.id),
    'schedule.restore': (p = {}) => engine.restore(p.id),
    'schedule.dismiss': (p = {}) => engine.dismiss(p.id, { undo: !!p.undo }),
  };
  // P397: 세션 요약의 sched { n, nextAt }(열린 예약 수와 가장 이른 때). 없으면 null. P407: repeat = 가장 이른 것이 되풀이(배지 아이콘 순환 화살표). 멈춘 것은 세지 않는다
  const schedOf = (sid) => { let n = 0, nextAt = null, repeat = false; for (const r of engine.activeFor(sid)) { n++; if (r.dueAt != null && (nextAt == null || r.dueAt < nextAt)) { nextAt = r.dueAt; repeat = !!(r.spec && (r.spec.everyMs || r.spec.cron)); } } return n ? { n, nextAt, repeat } : null; };
  return { engine, verb, handlers, schedOf, stop: () => engine.stop() };
}
