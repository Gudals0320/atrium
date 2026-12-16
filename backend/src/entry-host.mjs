// 바깥 입구(entry-server.mjs)가 판 백엔드를 쓰는 얇은 겹. 판 API 처리기를 그대로 부르지 않고 입구가 할 일만 연다:
// 입구 글은 판 대기열을 그대로 타되 출처 entry(사람 글 아님)라 사람 손댐(touch)·결정 카드 닫기(decisions.onHuman)·모아 둔 결정 답·레인 알림 싣기를 하지 않고,
// Thread에는 source entry + 입구 이름으로 남는다. 답하기는 질문 창(AskUserQuestion)에만 하고 권한·계획·신뢰·워크트리 나가기는 not_question이다.
import fs from 'node:fs';
import { findSession, shownName } from './session-label.mjs';
import { workspaceNames } from './workspaces.mjs';
import { readMessages } from './transcript.mjs';
import { transcriptPathFor } from './launch.mjs';
import { promptTask, toLF } from './text.mjs';
import { steerBlock } from './delivery.mjs';
import { deriveState } from './state.mjs';
import { entryError } from './entry-contract.mjs';

const ANSWER_RETRIES = 12; // not_blocked일 때 다시 해 보는 수(250ms마다, 3초)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function entryHost(b, { entries, answerRetryMs = 250 }) {
  const transcriptOf = (s) => s.rt.transcriptPath || transcriptPathFor(b.cfg.claudeProjects, s.cwd, s.sessionId); // 판 API session.messages와 같은 파일
  const relIdx = () => (b.branch && b.branch.relIndex ? b.branch.relIndex() : null);
  const host = {
    all: () => [...b.sessions.values()],
    find: (ref) => findSession(b.sessions.values(), ref) || null,
    summary: (s) => b.summary(s),
    nameOf: (s) => shownName(s),
    nameOfId: (id) => { const s = b.sessions.get(id); return s ? shownName(s) : null; },
    workspaceOf: (id) => { const s = b.sessions.get(id); return s ? s.workspaceKey || null : null; },
    parentId: (id) => { const p = b.workParentOf(id); return p && p !== id ? p : null; },
    workspaceKey: (ref) => {
      const rows = b.store.workspaces();
      const names = workspaceNames(rows);
      const w = rows.find((x) => x.key === ref) || rows.find((x) => names.get(x.key) === ref) || rows.find((x) => x.root && String(x.root).toLowerCase() === String(ref).toLowerCase());
      return w ? w.key : null;
    },
    // 목록 한 번에 쓰는 색인: 일 부모 색인, 하위 목록, 워크스페이스 이름
    index: () => {
      const idx = relIdx();
      const kids = new Map();
      for (const s of b.sessions.values()) { const p = b.workParentOf(s.sessionId, idx); if (p && p !== s.sessionId && b.sessions.has(p)) { const xs = kids.get(p) || []; xs.push({ sessionId: s.sessionId, name: shownName(s) }); kids.set(p, xs); } }
      return { kids, names: workspaceNames(b.store.workspaces()) };
    },
    rowCtx: (ix) => ({
      workspaceName: (k) => (ix && ix.names.get(k)) || null,
      parentOf: (sum) => { const p = sum.parentSessionId && sum.parentSessionId !== sum.sessionId ? b.sessions.get(sum.parentSessionId) : null; return p ? { sessionId: p.sessionId, name: shownName(p) } : null; },
      children: (sum) => (ix && ix.kids.get(sum.sessionId)) || [],
    }),
    lastAnswer: (s) => ({ text: s.rt.lastAnswer ?? null, source: s.rt.answerSource || (s.rt.lastAnswer ? 'hook' : null), at: s.rt.lastAnswerAt || null }),
    lastPrompt: (s) => (s.rt.lastPrompt ? promptTask(s.rt.lastPrompt) : null),
    errorOf: (s) => { const e = deriveState(s.rt).error || s.rt.lastError; return e ? { type: e.type || 'unknown', message: e.message ? String(e.message).slice(0, 400) : null } : null; },
    isAgent: (s) => (s.kind || 'claude') !== 'shell',
    messages: (s, { afterSeq = -1 } = {}) => readMessages(transcriptOf(s), { afterSeq, limit: 1e9 }), // 감사 B18: 이어 읽기는 afterSeq 뒤만 읽는다(transcript.mjs 표지)
    messagesSize: (s) => { try { return fs.statSync(transcriptOf(s)).size; } catch { return null; } },

    // 판 대기열에 넣는다(판 send와 같은 길: 스티어링이면 typeNow + aside, 못 넣는 세션은 대기열과 steer.ok false)
    send: (s, body, { steer, via, entryId, ref, shown }) => {
      const why = steer ? steerBlock(s, b.hooked(s)) : null;
      const qopts = steer ? (why ? {} : { typeNow: true, aside: true }) : {};
      const d = b.queue.enqueue(s.sessionId, toLF(body), { ...qopts, origin: { kind: 'entry', via: entryId, ref } });
      const name = shownName(s);
      try { if (b.features) b.features.thread.add({ source: 'entry', via, text: toLF(shown), targets: ['@' + name], deliveries: [{ deliveryId: d.deliveryId, sessionId: s.sessionId, name, status: d.status }] }); } catch (e) { b.log('entry thread error', e.stack); }
      b.store.addEvent(s.sessionId, 'entry_send', { entry: via, deliveryId: d.deliveryId, steer: !!steer, chars: String(shown).length });
      return { deliveryId: d.deliveryId, status: d.status, steer: steer ? (why ? { ok: false, why } : { ok: true }) : null };
    },
    deliveryView: (id) => {
      const d = (b.queue.items && b.queue.items.get(id)) || b.store.getDelivery(id);
      return d ? { name: host.nameOfId(d.sessionId), status: d.status, reason: d.reason || null, createdAt: d.createdAt || null, sentAt: d.sentAt || null, confirmedAt: d.confirmedAt || null } : null;
    },
    // 다시 켠 뒤에도 자기 전달을 알아보게 판 기록에서 읽는다(via = 입구 ID)
    storedDelivery: (id) => {
      const d = b.store.getDelivery(id);
      if (!d || d.origin !== 'entry' || !d.via || !entries.get(d.via)) return null;
      return { entryId: entries.get(d.via).id, ref: d.viaRef ?? null, sessionId: d.sessionId, status: d.status, sentAt: d.sentAt || null, confirmedAt: d.confirmedAt || null };
    },
    cancel: async (id) => {
      try { const d = await b.queue.cancelWait(id); return { cancelled: d.status === 'cancelled', status: d.status }; }
      catch (e) { if (e.code === 'not_cancellable' || e.code === 'not_found') { const v = host.deliveryView(id); return { cancelled: false, status: v ? v.status : 'gone' }; } throw e; }
    },
    // 질문 창에만 답한다. 판 session.answer의 규칙(hook 없는 종류는 answer_in_terminal, 막힌 화면 다시 읽기, stale·no_pending_ask)을 그대로 쓴다
    answer: async (s, p, entry) => {
      if (!b.hooked(s)) throw entryError('answer_in_terminal', `${shownName(s)} (${s.kind || 'claude'}) has no board hook; answer in its terminal`);
      const st = deriveState(s.rt).state;
      if (st === 'trust_wait' || s.rt.trustScreen) throw entryError('not_question', 'the folder trust prompt is for a person to answer in the terminal');
      if (s.rt.worktreeExit && !s.rt.pendingAsk) throw entryError('not_question', 'the worktree exit prompt is for a person to answer');
      if (!s.rt.pendingAsk && s.rt.term.status === 'blocked' && (s.kind || 'claude') === 'claude') { try { await b.checkBlocked(s); } catch {} }
      const ask = s.rt.pendingAsk;
      if (!ask) return { sent: false, reason: 'no_pending_ask' };
      if (ask.kind !== 'question') throw entryError('not_question', `the session waits on a ${ask.kind === 'plan' ? 'plan approval' : 'permission'} prompt; entries answer only question prompts`);
      if (p.toolUseId && ask.toolUseId && p.toolUseId !== ask.toolUseId) return { sent: false, reason: 'stale' };
      const call = () => b.answer({ session: s.sessionId, toolUseId: ask.toolUseId || null, since: ask.toolUseId ? null : ask.since, choice: p.choice, picks: p.picks, text: p.text, by: 'entry', via: entry.name });
      // 질문 hook(PreToolUse)이 터미널의 막힘(blocked)보다 몇 ms 먼저 온다. waitingFor를 받자마자 답하면 not_blocked이니 잠깐 다시 해 본다(실측 10ms)
      let r = await call();
      for (let i = 0; r && r.sent === false && r.reason === 'not_blocked' && i < ANSWER_RETRIES && s.rt.pendingAsk === ask; i++) { await sleep(answerRetryMs); r = await call(); }
      return r && r.sent ? { sent: true, label: r.label } : { sent: false, reason: (r && r.reason) || 'not_sent' };
    },
    wake: async (s) => {
      if (!b.sleeper) return { awake: true, waking: false };
      const r = await b.sleeper.wakeOne({ session: s.sessionId, wait: false, why: 'entry' });
      return { awake: !!r.awake, waking: !!r.waking };
    },
  };
  return host;
}
