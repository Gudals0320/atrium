// 정적검토 2/3 P1-05~P1-10 회귀 단위 시험: 종료 정리·결정 카드 누수·SQLite 안전 파싱·중첩 tx·다중 표 원자성·unhandled rejection 방지
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { Store } from '../src/store.mjs';
import { KnowIndex } from '../src/store-know.mjs';
import { Decisions } from '../src/decisions.mjs';
import { Backend } from '../src/backend.mjs';

const tmp = (p = 'mtask-p1-core-') => fs.mkdtempSync(path.join(os.tmpdir(), p));

function makeDecisionsEnv() {
  const dir = tmp();
  const store = new Store(path.join(dir, 'board.db'));
  const bus = new EventEmitter();
  const s = { sessionId: 's1', name: 'w1', cwd: dir, kind: 'claude', rt: { term: { present: true } } };
  store.insertSession({ ...s, permissionMode: 'manual', createdAt: 1 });
  const b = {
    store,
    bus,
    sessions: new Map([['s1', s]]),
    log: () => {},
    api: { broadcast: () => {} },
    features: { settings: { get: () => ({ language: 'ko', autoDecisions: false }) } },
    summary: () => ({ state: 'ready' }),
    queue: { on: () => {}, enqueue: () => ({ deliveryId: 'd1' }) },
  };
  const d = new Decisions(b);
  return { dir, store, bus, s, b, d };
}

test('P1-05: Decisions.stop()은 pending 타이머와 screenAnswer 리스너를 모두 정리한다', () => {
  const { dir, store, bus, d } = makeDecisionsEnv();
  try {
    const on = () => {};
    bus.on('screenAnswer', on);
    const timer = setTimeout(() => {}, 60_000).unref();
    d.pending.set('s1', { timer, off: () => bus.off('screenAnswer', on) });
    assert.equal(bus.listenerCount('screenAnswer'), 1);

    d.stop();

    assert.equal(d.pending.size, 0);
    assert.equal(bus.listenerCount('screenAnswer'), 0);
  } finally {
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('P1-05: Backend.stop()은 decisions·planNotes·lander leftovers·voiceStatusTimer를 정리한다', async () => {
  const dir = tmp();
  const store = new Store(path.join(dir, 'board.db'));
  try {
    const stopped = [];
    const fake = Object.create(Backend.prototype);
    let timerFired = false;
    fake.log = () => {};
    fake.cfg = { dataDir: dir, port: 0, backendFile: path.join(dir, 'backend.json') };
    fake.sessions = new Map();
    fake.store = store;
    fake.resources = { stop: () => {} };
    fake.queue = { stop: () => {} };
    fake.relay = { closeAll: () => {} };
    fake.peers = { stop: () => {} };
    fake.adapter = { stopEvents: () => {} };
    fake.api = { close: () => {}, broadcast: () => {} };
    fake.http = { close: (cb) => cb && cb(), closeIdleConnections: () => {}, closeAllConnections: () => {} };
    fake.decisions = { stop: () => stopped.push('decisions') };
    fake.planNotes = { stop: () => stopped.push('planNotes') };
    fake.lander = { stopLeftovers: () => stopped.push('lander') };
    fake.voiceStatusTimer = setTimeout(() => { timerFired = true; }, 30);

    await fake.stop('test');
    assert.deepEqual(stopped, ['decisions', 'planNotes', 'lander']);
    assert.equal(fake.voiceStatusTimer, null);
    await new Promise((r) => setTimeout(r, 60));
    assert.equal(timerFired, false, '정리된 voiceStatusTimer는 발화하지 않아야 한다');
  } finally {
    try { store.close(); } catch {}
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('P1-06: Decisions.onClosed()는 claims 콜백을 (null, closed)로 호출·삭제하고 pending·prev·askSeen을 비운다', () => {
  const { dir, store, bus, s, d } = makeDecisionsEnv();
  try {
    const card = store.addDecision({ sessionId: 's1', question: 'q', options: ['예'], createdAt: 1 });
    const calls = [];
    d.claim(card.id, (ans, via) => calls.push([ans, via]));
    const on = () => {};
    bus.on('screenAnswer', on);
    d.pending.set('s1', { timer: setTimeout(() => {}, 60_000).unref(), off: () => bus.off('screenAnswer', on) });
    d.prev.set('s1', 'working');
    d.askSeen.set('s1', 'k1');

    const n = d.onClosed(s);
    assert.equal(n, 1);
    assert.deepEqual(calls, [[null, 'closed']]);
    assert.equal(d.claims.has(card.id), false);
    assert.equal(d.pending.size, 0);
    assert.equal(bus.listenerCount('screenAnswer'), 0);
    assert.equal(d.prev.has('s1'), false);
    assert.equal(d.askSeen.has('s1'), false);
  } finally {
    d.stop();
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('P1-07: SQLite 행에 손상된 JSON이 있어도 조회가 크래시하지 않고 안전하게 폴백한다', () => {
  const dir = tmp();
  const store = new Store(path.join(dir, 'board.db'));
  try {
    store.insertSession({ sessionId: 's1', name: 'w1', cwd: dir, permissionMode: 'manual', createdAt: 1 });
    store.db.prepare("UPDATE sessions SET runtime = '{bad', extra_args = '{bad', resume_argv = '{bad', worker = '{bad' WHERE session_id = 's1'").run();
    const sessions = store.openSessions();
    assert.equal(sessions.length, 1);
    assert.equal(sessions[0].runtime, null);
    assert.deepEqual(sessions[0].extraArgs, []);
    assert.equal(sessions[0].resumeArgv, null);
    assert.equal(sessions[0].worker, null);

    store.insertWorkspace({ key: 'ws1', kind: 'repo', root: dir, createdAt: 1 });
    store.db.prepare("UPDATE workspaces SET viewport = '{bad' WHERE workspace_key = 'ws1'").run();
    assert.equal(store.getWorkspace('ws1').viewport, null);

    store.db.prepare("INSERT INTO docks (dock_id, workspace_key, dir, members, tree, created_at, updated_at) VALUES ('d1', 'ws1', 'row', '{bad', '{bad', 1, 1)").run();
    const docks = store.docks();
    assert.equal(docks.length, 1);
    assert.deepEqual(docks[0].members, []);

    store.db.prepare("INSERT INTO events (t, session_id, kind, data) VALUES (1, 's1', 'test', '{bad')").run();
    assert.equal(store.events({ sessionId: 's1' })[0].data, null);

    store.db.prepare("INSERT INTO meta (key, value) VALUES ('broken', '{bad')").run();
    assert.equal(store.getMeta('broken'), null);

    store.insertLink({ linkId: 'l1', from: 's1', to: 's2', createdAt: 1 });
    store.db.prepare("INSERT INTO link_events (link_id, t, kind, data) VALUES ('l1', 1, 'prompt', '{bad')").run();
    assert.equal(store.linkEvents('l1')[0].data, null);

    store.db.prepare("INSERT INTO plans (ws_key, no, name, status, doc, rev, created_at, updated_at) VALUES ('ws1', 1, 'p1', 'active', '{bad', 1, 1, 1)").run();
    const plans = store.plans();
    assert.equal(plans.length, 1);
    assert.deepEqual(plans[0].doc, {});
  } finally {
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('P1-08: Store.tx는 중첩 SAVEPOINT를 지원하고 ROLLBACK 예외가 원래 오류를 덮어쓰지 않는다', () => {
  const dir = tmp();
  const store = new Store(path.join(dir, 'board.db'));
  try {
    // 중첩 트랜잭션: 내부 실패는 내부만 롤백, 외부 커밋 유지
    store.tx(() => {
      store.setMeta('outer', 1);
      assert.throws(() => {
        store.tx(() => {
          store.setMeta('inner', 2);
          throw new Error('inner_boom');
        });
      }, /inner_boom/);
    });
    assert.equal(store.getMeta('outer'), 1);
    assert.equal(store.getMeta('inner'), null);

    // SQLite가 이미 롤백한 상태에서 원래 오류 보존
    assert.throws(() => {
      store.tx(() => {
        store.db.exec('ROLLBACK');
        throw new Error('original_disk_error');
      });
    }, /original_disk_error/);
    assert.equal(store.txDepth, 0);
  } finally {
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('P1-09: prunePlans가 unit_lanes 고아 행을 정리하고 KnowIndex·recall 다중 표 쓰기가 원자적으로 롤백된다', () => {
  const dir = tmp();
  const store = new Store(path.join(dir, 'board.db'));
  const know = new KnowIndex(path.join(dir, 'know.db'));
  try {
    // prunePlans → unit_lanes 정리
    const plan = store.createPlan({ wsKey: 'ws1', name: 'lane1', doc: { goal: 'g', milestones: [] }, at: 100 });
    store.db.prepare("INSERT INTO unit_lanes (unit_id, plan_id, item, at) VALUES ('u1', ?, 'M1.1', 100)").run(plan.planId);
    store.markPlansDeleted('ws1', 100);
    const gone = store.prunePlans(100 + 40 * 24 * 3600 * 1000);
    assert.deepEqual(gone, [plan.planId]);
    assert.equal(store.db.prepare('SELECT COUNT(*) AS n FROM unit_lanes WHERE plan_id = ?').get(plan.planId).n, 0);

    // KnowIndex.putSource: 중간 실패 시 이전 removeSource까지 롤백
    know.putSource({ path: 'a.md', origin: 'doc', kind: 'topic', hash: 'h1', born: 1, changed: 1, size: 10 }, [{ a: 1, b: 2, heading: 'H', body: 'hello world' }], []);
    assert.throws(() => {
      know.putSource({ path: 'a.md', origin: 'doc', kind: 'topic', hash: 'h2', born: 1, changed: 2, size: 10 }, [{ a: null, b: 2, heading: 'H', body: 'bad' }], []);
    });
    assert.equal(know.source('a.md').hash, 'h1', '중간 실패 시 기존 source가 롤백되어 유지되어야 한다');

    // deleteClosedSession: 중간 실패 시 이전 DELETE가 롤백
    store.insertSession({ sessionId: 's1', name: 'w1', cwd: dir, permissionMode: 'manual', createdAt: 1 });
    store.updateSession('s1', { closedAt: 10 });
    store.db.prepare("INSERT INTO nodes (session_id, x, y, w, h) VALUES ('s1', 1, 2, 100, 100)").run();
    const origSt = store.st.bind(store);
    store.st = (sql) => {
      if (sql.includes('DELETE FROM sessions')) throw new Error('forced_fail');
      return origSt(sql);
    };
    assert.throws(() => store.deleteClosedSession('s1'), /forced_fail/);
    store.st = origSt;
    assert.ok(store.nodeOf('s1'), '트랜잭션 롤백으로 nodes 행이 보존되어야 한다');
  } finally {
    know.close();
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('P1-10: onTermEvent의 비동기 fire-and-forget 호출이 reject되어도 unhandledRejection을 내지 않고 로그한다', async () => {
  const logged = [];
  const unhandled = [];
  const onUnhandled = (e) => unhandled.push(e);
  process.on('unhandledRejection', onUnhandled);
  try {
    const fake = Object.create(Backend.prototype);
    const s = { sessionId: 's1', name: 'w1', paneId: 'p1', kind: 'claude', origin: 'board', rt: { term: { present: true }, exit: null }, resumingAfterRestart: Date.now() };
    fake.log = (...a) => logged.push(a.join(' '));
    fake.sessions = new Map([['s1', s]]);
    fake.killing = new Set();
    fake.termStopping = false;
    fake.store = { addEvent: () => {}, saveRuntime: () => {} };
    fake.queue = { poke: () => {} };
    fake.hooked = () => true;
    fake.sessionByPane = () => s;
    fake.broadcastSession = () => {};
    fake.setPane = async () => { throw new Error('pane_boom'); };
    fake.relaunchIfEmpty = async () => { throw new Error('relaunch_boom'); };

    await fake.onTermEvent({ type: 'pane_moved', previousPaneId: 'p1', paneId: 'p2', workspaceId: 'ws1' });
    await fake.onTermEvent({ type: 'agent_released', paneId: 'p1', finalStatus: 'idle' });
    await new Promise((r) => setTimeout(r, 30));

    assert.equal(unhandled.length, 0, 'unhandledRejection이 발생하면 안 된다');
    assert.ok(logged.some((l) => l.includes('setPane error') && l.includes('pane_boom')));
    assert.ok(logged.some((l) => l.includes('relaunchIfEmpty error') && l.includes('relaunch_boom')));
  } finally {
    process.off('unhandledRejection', onUnhandled);
  }
});
