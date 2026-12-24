// P396(p390 설계 U1·U2): 판 예약(I8, schedules.mjs)을 판에 붙인다. 엔진의 ctx(대상 상태, 전달 대기열, 깨우기, Thread, 연결, 결정 카드),
// atrium schedule 동사(권한: 에이전트는 자기 자신과 일 하위(자손)에게만, 동료·독립·상위는 not_yours. 자체 오케스트레이션 세션은 자기 자신만),
// 창·휴대폰 API(schedule.create | cancel | list, P407 get | fire | pause | resume | restore | dismiss, 알림 schedule.updated). 사람(창·휴대폰)은 모든 에이전트 세션에 건다.
// 예약은 잠재우기를 막지 않는다(sleep.mjs sessionActivity를 건드리지 않는다). features.mjs가 attachSchedules를 부른다.
import { ScheduleEngine, SCHED, fmtFull, relText, durText } from './schedules.mjs';
import { makeRunner } from './watch-run.mjs';
import { deriveState } from './state.mjs';
import { userClosed } from './user-close.mjs';
import { checkAgentText } from './work-units.mjs';
import { shownName } from './session-label.mjs';
import { clip } from './text.mjs';
import { boardLang, langFor } from './notice-lang.mjs';
import { isSdk } from './sdk-session.mjs';
import { argOverlaps } from './harness-contract.mjs';
import { makeT } from './texts/index.mjs';
import { TEXTS } from './texts/schedules.mjs';

// P420: atrium schedule의 출력·오류는 부르는 세션의 언어, 창 오류·놓침 결정 카드는 판 언어, 예약 글 머리·건 쪽 알림은 받는 세션의 언어(엔진 ctx.langOf)
const T = makeT(TEXTS, 'schedules');

const err = (code, message, extra = {}) => Object.assign(new Error(message), { code }, extra);
const nameOf = (s) => (s ? shownName(s) || s.name : null);

// send-when 3: 승인을 묻지 않고 셸 명령을 돌리는 세션인가(bypassPermissions). 이런 세션의 --when만 카드 없이 돈다. 판은 확인 명령을 하네스 밖에서 돌리므로,
// 그 밖의 세션이 atrium schedule 허용(ATRIUM_ALLOW)만으로 임의 명령을 돌리지 못하게 판이 막는다. 모르면 묻는다
// - Claude Code: hook이 알려 준 지금 방식(rt.permissionMode). 이 명령 자체의 PreToolUse가 먼저 와서 도중에 바꾼 것도 맞다. 띄운 뒤 hook이 오지 않았으면 모른다.
//   dontAsk는 허용 목록 밖의 명령을 거절하는 방식이라 묻지 않는 세션이 아니다. SDK 세션은 늘 bypassPermissions다
// - 그 밖: 지금 방식을 알리는 신호가 없다. 띄운 인자가 승인을 끄는 것이거나 승인 체계가 없는 하네스(omo·pi)만
const NO_APPROVAL_KINDS = new Set(['omo', 'pi']);
export function runsUnasked(s) {
  if (!s) return false;
  if (isSdk(s)) return true;
  const kind = s.kind || 'claude';
  if (kind === 'claude') return !!s.rt && s.rt.hooksSinceLaunch > 0 && s.rt.permissionMode === 'bypassPermissions';
  if (NO_APPROVAL_KINDS.has(kind)) return true;
  return argOverlaps(kind, (s.harnessPlan && s.harnessPlan.args) || [], s.startCommand || '').items.some((x) => x.field === 'permissionMode' && x.value === 'bypassPermissions');
}

// 만든 예약의 사람 글(atrium schedule 출력). lang: 부르는 세션의 언어
export function createdLines(v, { self = true, now = Date.now(), lang = 'ko' } = {}) {
  if (v.watch && v.ask && v.ask.approve) return [ // send-when 3
    T(lang, 'created.watchHeld', { id: v.id, who: self ? T(lang, 'created.whoSelf') : T(lang, 'created.whoOther', { name: v.targetName }), every: durText(v.everyMs, lang) }),
    T(lang, 'created.watchHow', { shell: v.watch.shell, timeout: Math.round(v.watch.timeoutMs / 1000) }),
    T(lang, self ? 'created.watchWaitSelf' : 'created.watchWaitOther'),
  ];
  if (v.watch) { // P433 조건 예약
    const end = [v.times ? T(lang, 'created.watchTimes', { n: v.times }) : null, v.untilAt ? T(lang, 'created.watchUntil', { at: fmtFull(v.untilAt), rel: relText(v.untilAt - now, lang) }) : null].filter(Boolean).join(', ');
    return [
      T(lang, 'created.watchLine', { id: v.id, who: self ? T(lang, 'created.whoSelf') : T(lang, 'created.whoOther', { name: v.targetName }), every: durText(v.everyMs, lang), first: v.dueAt - now > 30_000 ? relText(v.dueAt - now, lang) : null, end }),
      T(lang, 'created.watchHow', { shell: v.watch.shell, timeout: Math.round(v.watch.timeoutMs / 1000) }),
      T(lang, self ? 'created.watchWaitSelf' : 'created.watchWaitOther'),
    ];
  }
  const who = self ? T(lang, 'created.whoSelf') : T(lang, 'created.whoOther', { name: v.targetName });
  const rep = v.everyMs ? T(lang, 'created.rep', { dur: durText(v.everyMs, lang), times: v.times, until: v.until }) : '';
  return [
    T(lang, 'created.line', { id: v.id, who, due: v.dueText, rel: relText(v.dueAt - now, lang), rep }),
    T(lang, self ? 'created.wakeSelf' : 'created.wakeOther'),
    T(lang, 'created.restart', { missed: T(lang, v.missed === 'skip' ? 'created.missed.skip' : v.missed === 'ask' ? 'created.missed.ask' : 'created.missed.send') }),
  ];
}

// P433: runCheck(조건 예약 확인 실행기)를 주지 않으면 판 백엔드 자식 프로세스(watch-run.mjs). 시험·다른 실행 자리가 갈아 끼운다
export function attachSchedules(b, f, { timers = true, runCheck = null } = {}) {
  const store = b.store;
  const BL = () => boardLang(b);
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
      // 사람 카드: 판 언어. 보기는 엔진 answerAsk의 감지(보냄·send / 버림·discard)와 짝이다
      const lang = BL();
      const who = r.by.kind === 'human' ? T(lang, 'card.whoHuman') : r.source === 'carried' ? T(lang, 'card.whoCarried') : T(lang, 'card.whoAgent', { name: r.by.name || '?' });
      const d = D.boardCard(r.target, { question: T(lang, 'card.question', { id: r.id, who, due: fmtFull(info.dueAt), name: r.targetName || nameOf(sessionOf(r.target)), text: clip(r.text, 120) }), options: [T(lang, 'card.send'), T(lang, 'card.skip')] });
      return d ? d.id : null;
    },
    // send-when 3: 확인 명령 승인 카드(건 세션의 카드 목록에). 명령은 카드의 명령 칸에 글 그대로 → 카드 번호 | null
    approveCard: (r) => {
      const D = decisions(), s = sessionOf(r.by.sessionId);
      if (!D || !s) return null;
      const lang = BL(), t = sessionOf(r.target), w = r.spec.when;
      return D.boardCard(s.sessionId, {
        question: T(lang, 'watch.card.question', { id: r.id, name: nameOf(s), shell: w.shell, every: durText(r.spec.everyMs, lang) }),
        why: T(lang, 'watch.card.why', { name: r.targetName || nameOf(t), cwd: (t && ((t.rt && t.rt.cwd) || t.cwd)) || '?', text: clip(r.text, 120) }),
        options: [T(lang, 'watch.card.yes'), T(lang, 'watch.card.no')], cmds: [w.cmd],
      }).id;
    },
    cardOpen: (id) => { const D = decisions(); const d = D ? D.store().getDecision(id) : null; return !!d && d.state === 'open'; },
    closeCard: (id) => { const D = decisions(); if (!D) return; D.unclaim(id); D.store().endDecision(id, { state: 'closed', via: 'schedule' }); D.changed(); },
    claimCard: (id, fn) => { const D = decisions(); if (D) D.claim(id, fn); },
    canRun: () => !!(b.adapter && b.adapter.connected && b.termOk),
    // P433 조건 예약: 확인 명령 실행기와 세션의 지금 폴더(닫힌 세션은 기록의 폴더)
    runCheck: runCheck || b.scheduleRunCheck || makeRunner({ log: (m) => b.log(m) }),
    cwdOf: (sid) => { const s = sessionOf(sid); if (s) return (s.rt && s.rt.cwd) || s.cwd || null; try { const row = store.getSession(sid); return row ? row.cwd || null : null; } catch { return null; } },
    langOf: (sid) => langFor(b, sid), boardLang: BL, // P420
  }, { graceMs: (b.cfg && b.cfg.scheduleGraceMs) || SCHED.graceMs });
  if (b.queue && typeof b.queue.on === 'function') b.queue.on('delivery', (d) => { try { engine.onDelivery(d); } catch (e) { b.log('schedule delivery error', e.stack); } });
  engine.start({ timers });

  // atrium schedule. o: { text, in, at, to, every, times, until, missed } | { list, all } | { cancel }
  const verb = (caller, o = {}) => {
    const lang = langFor(b, caller);
    if (o.list) return { schedules: engine.list({ sessionId: o.all ? null : caller.sessionId }), all: !!o.all, me: caller.sessionId, now: Date.now() };
    if (o.cancel != null && o.cancel !== true) {
      const r = engine.find(o.cancel, lang);
      if (r.by.sessionId !== caller.sessionId && r.target !== caller.sessionId) throw err('not_yours', T(lang, 'verb.notYoursCancel', { id: r.id }));
      return { ...engine.cancel(r.id, { kind: 'agent', sessionId: caller.sessionId, name: nameOf(caller), lang }), cancelled: true };
    }
    const text = o.text == null ? '' : String(o.text);
    if (!text.trim()) throw err('bad_request', T(lang, 'verb.noText'));
    checkAgentText(text, 'schedule', lang); // P423: 열쇠와 부른 세션의 언어
    if (o.when === true) throw err('bad_request', T(lang, 'watch.noCmd'));
    let t = caller;
    const ref = o.to == null || o.to === true ? '' : String(o.to).trim().replace(/^@/, '');
    if (o.to === true) throw err('bad_request', T(lang, 'verb.toEmpty'));
    if (ref && ![caller.name, caller.agentName, nameOf(caller), caller.sessionId].filter(Boolean).includes(ref)) {
      t = b.branch.verbs.target(caller, ref); // 닫힘(closed)·없음(not_found, 비슷한 이름)·셸(not_agent)은 여기서 거절
      const perm = b.branch.permFor ? b.branch.permFor(caller) : null;
      if (perm && perm.orchestrates) throw err('not_yours', T(lang, 'verb.orchSelf', { name: t.name }));
      if (!b.branch.relIndex().isWorkDescendant(t.sessionId, caller.sessionId)) throw err('not_yours', T(lang, 'verb.notDescendant', { shown: nameOf(t), name: t.name }));
    }
    const v = engine.create({
      target: { sessionId: t.sessionId, name: nameOf(t), workspaceKey: t.workspaceKey || null }, text,
      when: { in: o.in, at: o.at, every: o.every, times: o.times, until: o.until, cmd: o.when, shell: o.shell, timeout: o.timeout }, missed: o.missed, needOk: !runsUnasked(caller),
      by: { kind: 'agent', sessionId: caller.sessionId, name: nameOf(caller), via: 'cli' }, source: 'agent', lang,
    });
    b.log(`atrium schedule ${caller.name} → ${t.name} #${v.id} at ${v.dueText}${v.watch ? (v.ask ? ' (when, needs approval)' : ' (when)') : ''}`);
    return { ...v, self: t === caller, lines: createdLines(v, { self: t === caller, lang }) };
  };

  // 창·휴대폰(사람). 모든 에이전트 세션에 건다. P433: 조건 예약(확인 명령)은 여기서 만들지 않는다(when·cmd를 넘기지 않는다. 휴대폰에서 임의 명령 = 원격 실행)
  const handlers = {
    'schedule.create': (p = {}, c = null) => {
      if (!p.session) throw err('bad_request', 'session required');
      const s = b.resolve(p.session);
      if ((s.kind || 'claude') === 'shell') throw err('not_agent', T(BL(), 'win.shell', { name: nameOf(s) }));
      return engine.create({
        target: { sessionId: s.sessionId, name: nameOf(s), workspaceKey: s.workspaceKey || null }, text: p.text,
        when: { in: p.in, at: p.at, every: p.every, times: p.times, until: p.until }, missed: p.missed,
        by: { kind: 'human', via: c && (c.remote || (c.auth && c.auth.device)) ? 'phone' : 'ui' }, source: 'human', lang: BL(),
      });
    },
    'schedule.cancel': (p = {}) => engine.cancel(p.id, { kind: 'human', lang: BL() }),
    'schedule.list': (p = {}) => ({ schedules: engine.list({ sessionId: p.session ? b.resolve(p.session).sessionId : null, all: !!p.all, panel: !!p.panel }) }),
    // P407: 반복·예약 패널의 상세·동작(사람만. atrium schedule CLI에는 없다)
    'schedule.get': (p = {}) => engine.get(p.id, { lang: BL() }),
    'schedule.fire': (p = {}) => engine.fireNow(p.id, { kind: 'human', lang: BL() }),
    'schedule.pause': (p = {}) => engine.pause(p.id, { lang: BL() }),
    'schedule.resume': (p = {}) => engine.resume(p.id, { lang: BL() }),
    'schedule.restore': (p = {}) => engine.restore(p.id, { lang: BL() }),
    'schedule.dismiss': (p = {}) => engine.dismiss(p.id, { undo: !!p.undo, lang: BL() }),
  };
  // P397: 세션 요약의 sched { n, nextAt }(열린 예약 수와 가장 이른 때). 없으면 null. P407: repeat = 가장 이른 것이 되풀이(배지 아이콘 순환 화살표). 멈춘 것은 세지 않는다
  // P433: watch = 가장 이른 것이 조건 예약(배지 아이콘 눈)
  const schedOf = (sid) => { let n = 0, nextAt = null, repeat = false, watch = false; for (const r of engine.activeFor(sid)) { n++; if (r.dueAt != null && (nextAt == null || r.dueAt < nextAt)) { nextAt = r.dueAt; watch = !!(r.spec && r.spec.when); repeat = !watch && !!(r.spec && (r.spec.everyMs || r.spec.cron)); } } return n ? { n, nextAt, repeat, ...(watch ? { watch } : {}) } : null; };
  return { engine, verb, handlers, schedOf, stop: () => engine.stop() };
}
