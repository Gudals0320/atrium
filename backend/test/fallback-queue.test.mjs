// 판의 대신 닫기(P296 fallbackDone)는 맡긴 세션의 이어지는 글이 남았으면 기다린다.
// 경위: OmO 워커가 첫 턴을 끝낸 순간 판이 그 답으로 일을 닫아, 대기열에 있던 이어지는 지시의 결과가 부모에게 가지 않았다.
// 불변식: 글이 대기열에 있거나 들어가는 중이면 닫지 않고, 그 글의 턴 뒤(또는 취소·만료·실패 뒤)에 꼭 한 번 닫는다.
// 진짜 저장소·전달 대기열·Branch, 가짜 에이전트(p296 시험의 틀).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import { Store } from '../src/store.mjs';
import { newRuntime, applyHook, applyTermStatus, deriveState } from '../src/state.mjs';
import { workspaceOf } from '../src/git.mjs';
import { DeliveryQueue } from '../src/delivery.mjs';
import { Branch } from '../src/branch.mjs';
import { isFallbackText } from '../src/work-units.mjs';
import { until, flush } from './wait.mjs';
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const FALLBACK_MS = 600;

// 부모 lead와, atrium을 못 돌리는 하위 w(글에 '둘째'가 있으면 답2, 아니면 답1)
async function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-fbq-'));
  const store = new Store(path.join(dir, 'board.db'));
  const ws = await workspaceOf(dir);
  try { store.insertWorkspace({ ...ws, createdAt: 1 }); } catch {}
  const cfg = { profile: 'dev', terminalSession: 'atrium-dev-fbqtest', port: 0, dataDir: dir, sessionsDir: path.join(dir, 'sessions'), inputQuietMs: 3000, submitConfirmMs: 3000, deliveryMaxWaitMs: 60000, submitRetries: 0 };
  const x = { typing: false, failSend: null }; // typing: 사람이 w에 치는 중이라 글이 대기열에 머문다
  const b = {
    cfg, apiToken: 'board-api-token', store, sessions: new Map(), bus: new EventEmitter(), killing: new Set(),
    api: { broadcast: () => {} }, log: () => {}, requireTerminal: () => {},
    adapter: { backend: 'hc', connected: true, readScreen: async () => '' },
    hooked: (s) => s.rt.hooked !== false,
    summary: (s) => { const d = deriveState(s.rt); return { state: d.state, ask: d.ask || null, error: d.error || null, work: s.rt.lastWork || null }; },
    ensureLink(from, to, patch = {}) {
      let l = store.linkByPair(from, to);
      if (!l) { l = { linkId: 'l' + crypto.randomBytes(4).toString('hex'), from, to, role: patch.role ?? null, spawned: !!patch.spawned, observed: !!patch.observed, createdAt: Date.now() }; store.insertLink(l); }
      return store.getLink(l.linkId);
    },
    linkEvent(l, kind, text = null, data = null) { return store.addLinkEvent(l.linkId, kind, text, data); },
    broadcastSession(s) { if (b.sessions.has(s.sessionId)) b.bus.emit('session', s, b.summary(s)); },
  };
  b.queue = new DeliveryQueue({
    store, cfg,
    view: (sid) => { const s = b.sessions.get(sid); if (!s) return { closed: true }; return { state: deriveState(s.rt).state, agentPresent: true, termConnected: true, lastUserInputAt: x.typing && s === x.w ? Date.now() : 0, closed: false, kind: s.kind, hooked: b.hooked(s) }; },
    send: async (sid, text) => {
      if (b.stopped) return;
      if (x.failSend && text.includes(x.failSend)) throw Object.assign(new Error('보내지 못함'), { code: 'broken' });
      const s = b.sessions.get(sid); setTimeout(() => { if (!b.stopped) s.agent(text); }, 5);
    },
  });
  b.queue.start();
  b.branch = new Branch(b, { readyWaitMs: 30, submitWaitMs: 10, noticeBatchMs: 20, verbs: { pollMs: 15, settleMs: 800, turnGraceMs: 300, answerGraceMs: 200 } });
  b.queue.on('delivery', (d) => { if (['confirmed', 'unconfirmed', 'failed', 'cancelled'].includes(d.status)) b.branch.onDeliveryEnd(d); });
  const add = (name, { kind = 'claude', ...extra } = {}) => {
    const hooked = kind === 'claude';
    const s = { sessionId: crypto.randomUUID(), name, cwd: dir, paneId: name + ':p1', agentName: name, permissionMode: 'manual', kind, origin: 'board', parentSessionId: null, workspaceKey: ws.key, rt: newRuntime({ kind, hooked }), createdAt: Date.now(), ...extra };
    s.rt.term.present = true; s.rt.phase = 'running'; applyTermStatus(s.rt, 'idle');
    store.insertSession({ ...s, settingsPath: '', hookToken: '', runtime: s.rt });
    b.sessions.set(s.sessionId, s);
    s.agent = (text) => {
      if (hooked) { applyHook(s.rt, { hook_event_name: 'UserPromptSubmit', prompt: text }); b.queue.onUserPromptSubmit(s.sessionId, text); }
      applyTermStatus(s.rt, 'working');
      if (!hooked) b.queue.onAgentWorking(s.sessionId);
      b.broadcastSession(s);
      setTimeout(async () => {
        if (b.stopped) return;
        if (s.onText) await s.onText(text);
        if (hooked) applyHook(s.rt, { hook_event_name: 'Stop', last_assistant_message: '알겠다' });
        applyTermStatus(s.rt, 'idle');
        b.broadcastSession(s);
      }, 80);
    };
    b.broadcastSession(s);
    return s;
  };
  const U = b.branch.units; U.fallbackMs = FALLBACK_MS;
  const lead = add('lead');
  const w = add('w1', { kind: 'pi', parentSessionId: lead.sessionId, orch: { on: true, via: 'launcher', reportFallback: 'last_answer', busy: [] } });
  b.branch.noteChild(w.sessionId, { role: '워커', depth: 2, by: lead.sessionId, at: Date.now(), kind: w.kind });
  x.answer = (text) => { w.rt.lastAnswer = text; w.rt.lastAnswerAt = Date.now(); };
  // during: 첫 턴이 끝나기 직전에 한 번 부른다(이어지는 글을 그때 넣는다)
  w.onText = async (text) => {
    if (!x.mute) x.answer(text.includes('둘째') ? '답2' : '답1');
    const f = x.during; x.during = null; if (f) f();
  };
  const follow = (text = '둘째 지시', opts = {}) => b.queue.enqueue(w.sessionId, text, { origin: { kind: 'agent', session: lead.sessionId }, ...opts }).deliveryId;
  const evs = (kind) => store.db.prepare('SELECT * FROM events WHERE session_id = ? AND kind = ? ORDER BY id').all(w.sessionId, kind).map((e) => JSON.parse(e.data));
  const tr = () => store.db.prepare('SELECT * FROM unit_tries').all()[0];
  const status = () => store.db.prepare('SELECT * FROM work_units').all().map((u) => u.status);
  // 부모에게 간 done 알림과 멈춤 알림(보낸 글이 못 들어갔다는 알림은 뺀다)
  const toLead = () => store.db.prepare('SELECT * FROM deliveries WHERE session_id = ?').all(lead.sessionId).map((d) => d.text).filter((t) => t.includes('맡긴 일이 멈췄다') || t.split('\n').some(isFallbackText));
  return Object.assign(x, {
    b, U, lead, w, store, follow, evs, tr, status, toLead,
    assign: () => b.branch.dispatch('prompt', lead, { name: 'w1', text: '첫째 일' }),
    // 이어지는 글을 보고 닫기를 미뤘다(일은 열린 채, 부모에게 간 글 없음)
    deferred: async () => { await until(() => evs('unit_done_fallback_wait').length); assert.deepEqual(status(), ['open']); assert.deepEqual(toLead(), []); },
    // 그 답으로 꼭 한 번 닫혔고 부모에게 done 알림 하나만 갔다
    closedWith: async (answer) => {
      await until(() => status()[0] === 'done'); await flush();
      assert.ok(isFallbackText(tr().done_text)); assert.ok(tr().done_text.endsWith(answer), tr().done_text);
      assert.equal(evs('unit_done_fallback').length, 1); assert.equal(evs('unit_done_fallback_refused').length, 0);
      assert.equal(toLead().length, 1, toLead().join(' | ')); assert.ok(toLead()[0].includes(answer));
      assert.equal(U.stops.deferred.size, 0);
    },
    stop: async () => { b.stopped = true; b.queue.stop(); b.branch.notices.stop(); U.stops.stop(); await tick(400); store.close(); },
  });
}
const run = (name, fn) => test(name, async () => { const x = await setup(); try { await fn(x); } finally { await x.stop(); } });

run('이어지는 지시가 대기열에 있으면 첫 턴 끝에 닫지 않고, 그 턴의 답으로 한 번 닫는다', async (x) => {
  x.during = () => x.follow();
  await x.assign();
  await x.closedWith('답2');
  assert.equal(x.evs('unit_done_fallback_wait').length, 1);
});

run('대기 중이던 지시를 취소하면 첫 답으로 닫는다', async (x) => {
  let id; x.during = () => { x.typing = true; id = x.follow(); };
  await x.assign(); await x.deferred();
  x.b.queue.cancel(id);
  await x.closedWith('답1');
});

run('대기 중이던 지시가 기한(--ttl)을 넘기면 첫 답으로 닫는다', async (x) => {
  let id; x.during = () => { x.typing = true; id = x.follow(); };
  await x.assign(); await x.deferred();
  x.b.queue.setExpiry(id, Date.now());
  await until(() => x.store.getDelivery(id).reason === 'ttl');
  await x.closedWith('답1');
});

run('이어지는 지시를 보내지 못하면(failed) 첫 답으로 닫는다', async (x) => {
  x.failSend = '둘째'; let id; x.during = () => { id = x.follow(); };
  await x.assign();
  await x.closedWith('답1');
  assert.equal(x.store.getDelivery(id).status, 'failed'); assert.equal(x.evs('unit_done_fallback_wait').length, 1);
});

run('들어갔지만 턴을 열지 않은 글이면 잠깐 기다렸다 닫는다', async (x) => {
  let id; x.during = () => { x.w.agent = () => x.b.queue.onAgentWorking(x.w.sessionId); id = x.follow('/둘째'); };
  await x.assign();
  await x.closedWith('답1');
  const d = x.store.getDelivery(id);
  assert.equal(d.status, 'confirmed');
  assert.ok(x.tr().ended_at - d.confirmedAt >= FALLBACK_MS - 50, '확인된 순간에 닫지 않는다(턴이 곧 보일 수 있다)');
});

run('들어간 글이 압축처럼 턴이 아닌 일만 하고 끝나도 닫는다', async (x) => {
  const { b, w } = x;
  x.during = () => {
    w.agent = () => {
      applyTermStatus(w.rt, 'working'); b.queue.onAgentWorking(w.sessionId); b.broadcastSession(w);
      applyTermStatus(w.rt, 'idle'); w.rt.lastWork = { since: w.rt.term.at, endedAt: w.rt.term.at, turnless: true }; b.broadcastSession(w);
    };
    x.follow('/둘째');
  };
  await x.assign();
  await x.closedWith('답1');
});

run('판이 넣은 글(예약 글·알림)은 닫기를 미루지 않는다', async (x) => {
  let id; x.during = () => { x.typing = true; id = x.follow('둘째 예약 글', { origin: { kind: 'board', session: x.lead.sessionId } }); };
  await x.assign();
  await x.closedWith('답1');
  assert.equal(x.evs('unit_done_fallback_wait').length, 0); assert.equal(x.store.getDelivery(id).status, 'queued');
});

run('글이 취소될 때 안에서 일하는 중이면, 잠잠해진 것을 아무도 알려 주지 않아도 스스로 다시 보고 닫는다', async (x) => {
  let id, busy = true; x.during = () => { x.typing = true; id = x.follow(); };
  await x.assign(); await x.deferred();
  let asked = 0; x.U.stops.innerNow = () => { asked++; return busy; };
  x.b.queue.cancel(id);
  await until(() => asked > 0); await flush();
  assert.deepEqual(x.status(), ['open']);
  busy = false;
  await x.closedWith('답1');
});

run('판이 다시 떠 미룬 표시를 잊어도, 남은 글이 취소되면 닫는다', async (x) => {
  let id; x.during = () => { x.typing = true; id = x.follow(); };
  await x.assign(); await x.deferred();
  x.U.stops.undefer(x.w.sessionId); x.U.stops.turnAt.clear();
  x.b.queue.cancel(id);
  await x.closedWith('답1');
});

run('답을 기다리는 동안 대기열에 들어온 글도 본다', async (x) => {
  x.U.fallbackMs = 20000; x.mute = true;
  await x.assign(); await until(() => x.U.closing.size);
  x.typing = true; x.follow(); x.mute = false; x.answer('답1');
  await x.deferred();
  x.typing = false;
  await x.closedWith('답2');
});

run('답을 기다리는 동안 이어지는 턴이 통째로 지나가도 두 번 닫지 않는다', async (x) => {
  x.U.fallbackMs = 20000; x.mute = true;
  await x.assign(); await until(() => x.U.closing.size);
  x.mute = false; x.follow();
  await x.closedWith('답2');
  await tick(400); // 앞 턴의 기다림(300ms마다 봄)이 깨어나도 더 닫지 않는다
  assert.equal(x.evs('unit_done_fallback').length, 1); assert.equal(x.toLead().length, 1);
});

for (const refuse of [false, true]) run('착지 판정을 기다리는 동안 들어온 글도 본다' + (refuse ? '(판정이 거절이어도 멈춤 알림을 보내지 않는다)' : ''), async (x) => {
  let n = 0;
  x.b.lander.doneCheck = async () => {
    if (n++) return null;
    x.typing = true; x.follow(); await flush();
    if (refuse) throw Object.assign(new Error('착지 전'), { code: 'not_landed', branch: 'b1', target: 'dev', ahead: 1 });
    return null;
  };
  await x.assign(); await x.deferred();
  x.typing = false;
  await x.closedWith('답2');
  assert.equal(n, 2);
});

run('OmO가 받아 쥔 스티어링도 기다리고, 이벤트 없이 풀려도 닫는다', async (x) => {
  const { b, w } = x; let seen = 'accepted';
  x.during = () => {
    b.queue.recordSeen = (sid) => (sid === w.sessionId ? seen : null);
    b.queue.held.set('d-steer', { d: { deliveryId: 'd-steer', sessionId: w.sessionId, text: '둘째 스티어링', status: 'confirmed', origin: 'agent', fromSession: x.lead.sessionId, sentAt: Date.now() }, at: Date.now(), idleAt: 0 });
  };
  await x.assign(); await x.deferred();
  seen = true;
  await x.closedWith('답1');
});
