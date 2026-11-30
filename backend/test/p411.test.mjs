// P411 시험: 판은 Branch를 전달 대기열보다 먼저 만든다(backend.mjs). 생성자에서만 대기열을 잇던 BriefNotices(P317·P375 판 명령·안내 알림)와
// DocWatch(P346 문서 시작 알림)는 실제 판에서 대기열의 전달 사건을 받지 못해, 알림을 실은 전달이 실패·취소되면 그 알림이 되살아나지 않고 사라졌다.
// 고친 뒤: 처음 쓸 때(알림을 실을 때) 한 번 대기열을 잇는다. 이 시험은 실제 차례(Branch 먼저, 대기열 나중, Decisions만 backend.mjs처럼 다시 잇기)로 만든다.
// 진짜 저장소·전달 대기열·Branch, 가짜 에이전트(p317·p346 시험의 틀). herdr·hc와 claude 없이 돈다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import { execFileSync } from 'node:child_process';
import { Store } from '../src/store.mjs';
import { newRuntime, applyHook, applyTermStatus, deriveState } from '../src/state.mjs';
import { workspaceOf } from '../src/git.mjs';
import { DeliveryQueue } from '../src/delivery.mjs';
import { Branch } from '../src/branch.mjs';
import { VERB_NAMES } from '../src/cli-contract.mjs';
import { NOTICE_HEAD, NEWS_IDS, BriefNotices } from '../src/verbs-notice.mjs';
import { DOC_START_LINE } from '../src/doc-check.mjs';
import { DocWatch } from '../src/doc-watch.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-p411-'));
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 5000) { const t0 = Date.now(); while (!fn()) { if (Date.now() - t0 > ms) throw new Error('until: 시간 초과'); await tick(10); } }
const g = (cwd, ...args) => execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', '-c', 'core.autocrlf=false', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
function repo() {
  const root = tmp();
  g(root, 'init', '-q');
  fs.writeFileSync(path.join(root, 'README.md'), '# 읽어 보기\n');
  g(root, 'add', '-A'); g(root, 'commit', '-q', '-m', 'x');
  return root;
}

// ---------- 실제 차례의 가짜 판: Branch 먼저(b.queue 없음), 그다음 대기열 ----------
async function board({ dir = tmp() } = {}) {
  const store = new Store(path.join(dir, 'board.db'));
  const ws = await workspaceOf(dir);
  if (!store.getWorkspace || !store.getWorkspace(ws.key)) try { store.insertWorkspace({ ...ws, createdAt: 1 }); } catch {}
  const cfg = { profile: 'dev', terminalSession: 'atrium-dev-p411test', port: 0, dataDir: dir, sessionsDir: path.join(dir, 'sessions'), inputQuietMs: 3000, submitConfirmMs: 3000, deliveryMaxWaitMs: 60000, submitRetries: 0 };
  const b = {
    cfg, apiToken: 'board-api-token', store, sessions: new Map(), bus: new EventEmitter(), killing: new Set(), sent: [], failNext: 0,
    api: { broadcast: () => {} }, log: () => {}, requireTerminal: () => {},
    adapter: { backend: 'hc', connected: true, readScreen: async () => '' },
    hooked: (s) => s.rt.hooked !== false,
    summary: (s) => { const d = deriveState(s.rt); return { state: d.state, ask: d.ask || null, error: d.error || null }; },
    ensureLink(from, to, patch = {}) {
      let l = store.linkByPair(from, to);
      if (!l) { l = { linkId: 'l' + crypto.randomBytes(4).toString('hex'), from, to, role: patch.role ?? null, spawned: !!patch.spawned, observed: !!patch.observed, createdAt: Date.now() }; store.insertLink(l); }
      return store.getLink(l.linkId);
    },
    linkEvent(l, kind, text = null, data = null) { return store.addLinkEvent(l.linkId, kind, text, data); },
    broadcastSession(s) { if (b.sessions.has(s.sessionId)) b.bus.emit('session', s, b.summary(s)); },
    pushTree() { return []; },
    closeSession(s, reason) { b.sessions.delete(s.sessionId); b.bus.emit('closed', s, reason); },
  };
  // backend.mjs의 차례: attachBranch(this)가 new DeliveryQueue보다 먼저다
  assert.equal(b.queue, undefined);
  b.branch = new Branch(b, { readyWaitMs: 30, submitWaitMs: 10, noticeBatchMs: 20, verbs: { pollMs: 15, settleMs: 800, turnGraceMs: 300, answerGraceMs: 200 }, decisions: { answerGraceMs: 150 } });
  b.decisions.autoSetting = () => false;
  b.queue = new DeliveryQueue({
    store, cfg,
    view: (sid) => { const s = b.sessions.get(sid); if (!s) return { closed: true }; return { state: deriveState(s.rt).state, agentPresent: s.rt.term.present, termConnected: true, lastUserInputAt: 0, closed: false, kind: s.kind, hooked: b.hooked(s) }; },
    inspect: async () => ({ box: 'empty', seen: false }),
    // failNext: 그만큼의 다음 보내기가 터미널 오류로 실패한다(전달 failed)
    send: async (sid, text) => { if (b.stopped) return; if (b.failNext > 0) { b.failNext--; throw Object.assign(new Error('pane gone'), { code: 'p411_fail' }); } b.sent.push({ sid, text }); const s = b.sessions.get(sid); if (s && s.agent) setTimeout(() => s.agent(text), 5); },
  });
  // backend.mjs와 같은 잇기(대기열을 만든 뒤): 문서 경고, 끝난 일 머리, Decisions 다시 잇기(P295). 다른 클래스는 다시 잇지 않는다
  b.queue.beforeDeliver = (d) => (b.docs ? b.docs.beforeDeliver(d) : undefined);
  b.queue.stale = (d) => (b.branch && b.branch.units ? b.branch.units.staleDelivery(d) : null);
  b.decisions.wireQueue(b.queue);
  b.queue.start();
  const add = (name, { workMs = 60, ...extra } = {}) => {
    const s = { sessionId: crypto.randomUUID(), name, cwd: dir, paneId: name + ':p1', agentName: name, permissionMode: 'manual', kind: 'claude', origin: 'board', parentSessionId: null, workspaceKey: ws.key, rt: newRuntime({ kind: 'claude', hooked: true }), createdAt: Date.now(), ...extra };
    s.rt.term.present = true; s.rt.phase = 'running'; applyTermStatus(s.rt, 'idle');
    store.insertSession({ ...s, settingsPath: '', hookToken: '', runtime: s.rt });
    b.sessions.set(s.sessionId, s);
    s.texts = [];
    s.agent = (text) => {
      s.texts.push(text);
      applyHook(s.rt, { hook_event_name: 'UserPromptSubmit', prompt: text }); b.queue.onUserPromptSubmit(s.sessionId, text); applyTermStatus(s.rt, 'working');
      b.broadcastSession(s);
      setTimeout(() => {
        if (b.stopped) return;
        applyHook(s.rt, { hook_event_name: 'Stop', last_assistant_message: '끝' }); applyTermStatus(s.rt, 'idle');
        b.broadcastSession(s);
      }, workMs);
    };
    b.broadcastSession(s);
    return s;
  };
  return { b, dir, ws, add, stop: async () => { b.stopped = true; b.queue.stop(); b.branch.notices.stop(); if (b.laneDrive && b.laneDrive.stop) b.laneDrive.stop(); await tick(300); store.close(); } };
}

const events = (b, kind) => b.store.db.prepare('SELECT * FROM events WHERE kind = ? ORDER BY id').all(kind).map((e) => ({ ...e, data: JSON.parse(e.data || 'null') }));
const send = (b, s, text) => b.queue.enqueue(s.sessionId, text, { origin: { kind: 'human' } });
const statusOf = (b, id) => { const d = b.queue.items.get(id) || b.store.getDelivery(id); return d && d.status; };
// 옛 판 흉내: 그 동사들을 모르는 판(p317 시험과 같은 꼴)
const OLD = (without, contract = 6) => ({ contract, verbs: VERB_NAMES.filter((v) => !without.includes(v)), hash: 'old000000000', at: 1, why: 'start', news: NEWS_IDS });

test('P411 실제 차례: 판 명령 알림을 실은 전달이 실패하면 다음 전달에 다시 실린다', async () => {
  const { b, add, stop } = await board();
  try {
    const s = add('w1');
    s.briefStamp = OLD(['todo']); b.store.updateSession(s.sessionId, { briefStamp: s.briefStamp });
    const old = s.briefStamp;
    b.failNext = 1;
    const d1 = send(b, s, '첫 글');
    await until(() => statusOf(b, d1.deliveryId) === 'failed');
    assert.equal(events(b, 'verbs_notice').length, 1, '첫 전달에 알림이 실렸다');
    assert.equal(s.briefStamp, old, '실패한 전달의 알림은 판을 되돌린다');
    assert.equal(events(b, 'verbs_notice_back').length, 1);
    send(b, s, '둘째 글');
    await until(() => s.texts.length === 1);
    assert.ok(s.texts[0].startsWith(NOTICE_HEAD + ' atrium todo('), s.texts[0]);
    assert.ok(s.texts[0].endsWith('둘째 글'), s.texts[0]);
  } finally { await stop(); }
});

test('P411 실제 차례: 문서 시작 알림을 실은 전달이 실패하면 다음 전달에 다시 실린다', async () => {
  const { b, add, stop } = await board({ dir: repo() });
  try {
    const s = add('lead');
    s.briefStamp = null; b.briefNotices.stamp(s, 'start'); // 판 명령 알림은 없게(지금 판)
    const root = b.docs.rootOf(s);
    assert.ok(root, '워크스페이스 뿌리');
    b.docs.isLead = () => true; // 지휘 세션 판정은 p346 시험이 본다
    assert.equal(b.docs.maybeStart(s, root), true);
    b.failNext = 1;
    const d1 = send(b, s, '첫 글');
    await until(() => statusOf(b, d1.deliveryId) === 'failed');
    assert.equal(events(b, 'doc_start_sent').length, 1, '첫 전달에 알림이 실렸다');
    send(b, s, '둘째 글');
    await until(() => s.texts.length === 1);
    assert.ok(s.texts[0].startsWith(DOC_START_LINE), s.texts[0]);
    assert.equal(events(b, 'doc_start_sent').length, 2);
    send(b, s, '셋째 글');
    await until(() => s.texts.length === 2);
    assert.ok(!s.texts[1].includes(DOC_START_LINE), '들어간 뒤에는 다시 싣지 않는다');
  } finally { await stop(); }
});

test('P411 불변식: 대기열 없이 만든 두 클래스도 처음 실을 때 그 판의 대기열을 한 번만 잇는다', () => {
  const q = new EventEmitter();
  const s = { sessionId: 's1', name: 'w', kind: 'claude', origin: 'board', briefStamp: OLD(['todo']) };
  const st = { updateSession: () => {}, addEvent: () => {}, getWorkspace: () => null };
  const b = { store: st, sessions: new Map([['s1', s]]), log: () => {} };
  const bn = new BriefNotices(b);
  const dw = new DocWatch(b, null);
  assert.equal(bn.wiredQueue, undefined); assert.equal(dw.wiredQueue, undefined);
  b.queue = q;
  assert.ok(bn.attach('s1', 'd1'));
  dw.startPending.set('s1', { root: tmp(), line: DOC_START_LINE }); // 문서 없는 폴더(git이 아니어도 needsDocStart가 볼 것은 문서 유무)
  dw.attachFront('s1', 'd1');
  assert.equal(bn.wiredQueue, q); assert.equal(dw.wiredQueue, q);
  bn.attach('s1', 'd2'); dw.attachFront('s1', 'd2');
  assert.equal(q.listenerCount('delivery'), 2, '두 번 걸지 않는다');
});
