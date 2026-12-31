// 감사 P1 #3, #4, #5, #15 회귀 시험(원격 ssh·통로·기계 관리·원격 복구).
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { sshRun, PROBE_MARK } from '../src/remote/ssh.mjs';
import { Tunnel } from '../src/remote/tunnel.mjs';
import { RevTunnel } from '../src/remote/front.mjs';
import { RemoteMachines } from '../src/remote/manager.mjs';
import { MachineRouter } from '../src/remote/router.mjs';
import { HC_LINUX_PIN } from '../src/remote/hc-remote.mjs';
import { restoreRemote } from '../src/remote/board.mjs';

const HOME = '/home/u';
const PROBE_OUT = `os=Linux\narch=x86_64\ncpus=4\ncpu=x\nhome=${HOME}\nagy=${HOME}/.local/bin/agy\nhc=herdr-core ${HC_LINUX_PIN.version}\n${PROBE_MARK}\nPATH=/usr/bin\0HOME=${HOME}\0`;

const until = async (fn, ms = 2000) => {
  const t0 = Date.now();
  while (!fn()) {
    if (Date.now() - t0 > ms) throw new Error('timeout');
    await new Promise((r) => setTimeout(r, 10));
  }
};

const memStore = () => {
  const m = new Map();
  return { getMeta: (k) => m.get(k), setMeta: (k, v) => m.set(k, v) };
};

class FakeAdapter extends EventEmitter {
  constructor() { super(); this.connected = true; }
  startEvents() {}
  stopEvents() {}
  async snapshot() { return { workspaces: [], panes: [] }; }
  async listAgents() { return []; }
}

class FakeTunnel extends EventEmitter {
  constructor() { super(); this.state = 'idle'; this.started = 0; }
  start() { this.started++; this.state = 'up'; this.emit('state', this.view()); }
  stop() { this.state = 'stopped'; }
  kick() {}
  view() { return { state: this.state, port: 1, pid: 2 }; }
}

// ---------- P1 #3: sshRun stdin error ----------

test('P1 #3 sshRun: stdin에서 EPIPE 오류가 나도 처리되지 않은 예외 없이 닫힌다', async () => {
  const fakeSpawn = () => {
    const c = new EventEmitter();
    c.pid = 70001;
    c.stdout = new EventEmitter();
    c.stderr = new EventEmitter();
    c.stdin = new EventEmitter();
    c.stdin.end = () => {
      c.stdin.emit('error', Object.assign(new Error('write EPIPE'), { code: 'EPIPE' }));
      queueMicrotask(() => c.emit('close', 255));
    };
    c.kill = () => {};
    return c;
  };
  const r = await sshRun('box', 'echo hi', { input: 'hello', spawnImpl: fakeSpawn });
  assert.equal(r.code, 255);
  assert.equal(r.failure, 'failed');
});

// ---------- P1 #4: Tunnel / RevTunnel 세대·stop 가드 ----------

test('P1 #4 Tunnel._again: stopped 상태에서는 down으로 바꾸거나 재연결 타이머를 걸지 않는다', () => {
  const t = new Tunnel({
    target: 'box',
    socket: '/tmp/a.sock',
    spawnImpl: () => { throw new Error('should not spawn'); },
    backoff: [10],
  });
  const states = [];
  t.on('state', (v) => states.push(v.state));
  t.stop();
  assert.equal(t.state, 'stopped');
  states.length = 0;
  t._again('unreachable');
  assert.equal(t.state, 'stopped');
  assert.equal(t.timer, null);
  assert.equal(t.lastError, null);
  assert.deepEqual(states, []);
});

test('P1 #4 Tunnel: freePort 대기 중 stop하면 ssh를 띄우지 않고 stopped를 유지한다', async () => {
  let spawns = 0;
  const t = new Tunnel({
    target: 'box',
    socket: '/tmp/a.sock',
    spawnImpl: () => { spawns++; throw new Error('should not spawn'); },
    backoff: [10],
  });
  const p = t.start();
  t.stop();
  await p;
  assert.equal(spawns, 0);
  assert.equal(t.state, 'stopped');
  assert.equal(t.child, null);
  assert.equal(t.timer, null);
});

test('P1 #4 Tunnel: 동시에 두 번 start해도 ssh 프로세스는 하나만 띄운다', async () => {
  const kids = [];
  const t = new Tunnel({
    target: 'box',
    socket: '/tmp/a.sock',
    spawnImpl: () => {
      const c = new EventEmitter();
      c.pid = 70100 + kids.length;
      c.stderr = new EventEmitter();
      c.kill = () => {};
      kids.push(c);
      return c;
    },
    backoff: [10],
  });
  const p1 = t.start();
  const p2 = t.start();
  await p2; // _opening 가드로 즉시 반환
  await until(() => kids.length === 1);
  assert.equal(kids.length, 1);
  t.stop();
  await p1;
  assert.equal(kids.length, 1);
  assert.equal(t.state, 'stopped');
});

test('P1 #4 RevTunnel: pickPort 대기 중 stop하면 stopped 상태를 덮어쓰거나 재연결하지 않는다', async () => {
  const kids = [];
  const fakeSpawn = () => {
    const c = new EventEmitter();
    c.stderr = new EventEmitter();
    c.pid = 70200 + kids.length;
    c.kill = () => {};
    kids.push(c);
    return c;
  };
  let resolvePick;
  const pickPromise = new Promise((r) => { resolvePick = r; });
  let pickStarted = false;
  const t = new RevTunnel({
    target: 'box',
    remotePort: 41000,
    localPort: 50000,
    spawnImpl: fakeSpawn,
    backoff: [5],
    pickPort: async () => { pickStarted = true; return pickPromise; },
  });
  await t.start();
  kids[0].stderr.emit('data', Buffer.from('Error: remote port forwarding failed for listen port 41000\n'));
  kids[0].emit('exit', 255);
  await until(() => kids.length === 2);
  kids[1].stderr.emit('data', Buffer.from('Error: remote port forwarding failed for listen port 41000\n'));
  kids[1].emit('exit', 255);
  await until(() => pickStarted);
  t.stop();
  assert.equal(t.state, 'stopped');
  resolvePick(42000);
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(t.state, 'stopped');
  assert.equal(t.timer, null);
  assert.equal(t.remotePort, 41000);
  assert.equal(kids.length, 2);
});

// ---------- P1 #5: RemoteMachines 세대 가드 ----------

function deferredManager() {
  const probeWaiters = [];
  const tunnels = [];
  const added = [];
  const router = new MachineRouter(new FakeAdapter());
  const origAdd = router.addMachine.bind(router);
  router.addMachine = (...a) => { added.push(a[0]); return origAdd(...a); };
  const run = async (target, line) => {
    if (line.includes(PROBE_MARK)) {
      return new Promise((resolve) => { probeWaiters.push({ target, resolve }); });
    }
    return { code: 0, out: '{"running":true}\n', err: '' };
  };
  const mg = new RemoteMachines({
    store: memStore(),
    router,
    session: 'audit-remote-unit',
    dataDir: null,
    enabled: () => true,
    run,
    makeTunnel: () => { const t = new FakeTunnel(); tunnels.push(t); return t; },
    makeAdapter: () => new FakeAdapter(),
  });
  mg.store.setMeta('remoteMachines', [{ name: 'box-1', target: 'box', addedAt: 1 }]);
  return { mg, router, probeWaiters, tunnels, added };
}

test('P1 #5 RemoteMachines: connect 진행 중 remove하면 live·라우터·통로를 만들지 않는다', async () => {
  const { mg, router, probeWaiters, tunnels, added } = deferredManager();
  try {
    mg.start();
    await until(() => probeWaiters.length === 1);
    const job = mg.live.get('box-1').busy;
    await mg.remove('box-1');
    probeWaiters[0].resolve({ code: 0, out: PROBE_OUT, err: '' });
    await job;
    assert.equal(mg.live.has('box-1'), false);
    assert.deepEqual(added, []);
    assert.equal(tunnels.length, 0);
    assert.equal(router.machineConnected('box-1'), false);
  } finally { mg.stop(); }
});

test('P1 #5 RemoteMachines: connect 진행 중 setEnabled(false)하면 조용히 중단한다', async () => {
  const { mg, router, probeWaiters, tunnels, added } = deferredManager();
  try {
    mg.start();
    await until(() => probeWaiters.length === 1);
    const job = mg.live.get('box-1').busy;
    mg.setEnabled(false);
    probeWaiters[0].resolve({ code: 0, out: PROBE_OUT, err: '' });
    await job;
    assert.equal(mg.on_, false);
    assert.equal(mg.live.has('box-1'), false);
    assert.deepEqual(added, []);
    assert.equal(tunnels.length, 0);
    assert.equal(router.machineConnected('box-1'), false);
  } finally { mg.stop(); }
});

test('P1 #5 RemoteMachines: remove 뒤 다시 add했을 때 묵은 connect가 새 busy를 지우지 않는다', async () => {
  const { mg, router, probeWaiters } = deferredManager();
  try {
    mg.start();
    await until(() => probeWaiters.length === 1);
    const job1 = mg.live.get('box-1').busy;
    await mg.remove('box-1');
    await mg.add({ name: 'box-1', target: 'box' });
    await until(() => probeWaiters.length === 2);
    const job2 = mg.live.get('box-1').busy;
    assert.ok(job2 && job2 !== job1);
    // 묵은 connect가 끝나도 새 connect의 busy는 그대로 남아야 한다
    probeWaiters[0].resolve({ code: 0, out: PROBE_OUT, err: '' });
    await job1;
    assert.equal(mg.live.get('box-1').busy, job2);
    // 새 connect가 끝나면 정상 연결되고 busy가 비워진다
    probeWaiters[1].resolve({ code: 0, out: PROBE_OUT, err: '' });
    await job2;
    assert.equal(mg.live.get('box-1').busy, null);
    assert.equal(router.machineConnected('box-1'), true);
  } finally { mg.stop(); }
});

// ---------- P1 #15: restoreRemote 연결 끊김 오류 처리 ----------

function boardForRestore({ reachable = true, createErr = null, startErr = null } = {}) {
  let isReachable = reachable;
  const closed = [];
  const events = [];
  const s = {
    sessionId: 's-remote-1',
    name: 'ra',
    cwd: '/home/u/proj',
    paneId: 'box-1/t1',
    workspaceKey: 'box-1:/home/u/proj',
    harnessPlan: { machine: 'box-1', harnessSessionId: 'conv-1' },
  };
  const b = {
    sessions: new Map([[s.sessionId, s]]),
    machines: { on_: true, reachable: () => isReachable },
    adapter: {
      createWorkspace: async () => {
        if (createErr) throw createErr;
        return { paneId: 'box-1/t2', workspaceId: 'box-1/hw-2' };
      },
    },
    withNewPane: async (make, onDone) => { const x = await make(); onDone(x); return x; },
    setPane: (sess, paneId, wsId) => { sess.paneId = paneId; sess.termWorkspaceId = wsId; },
    startHarness: async () => {
      if (startErr) throw startErr;
      return { resumed: true };
    },
    store: { addEvent: (...a) => events.push(a), updateSession: () => {} },
    closeSession: (sess, reason) => closed.push({ id: sess.sessionId, reason }),
    log: () => {},
    broadcastSession: () => {},
    setReachable: (v) => { isReachable = v; },
  };
  return { b, s, closed, events };
}

test('P1 #15 restoreRemote: createRemotePane이 unreachable로 실패하면 세션을 닫지 않는다', async () => {
  const { b, s, closed, events } = boardForRestore({
    reachable: true,
    createErr: Object.assign(new Error('link down'), { code: 'unreachable' }),
  });
  await restoreRemote(b, [s]);
  assert.deepEqual(closed, []);
  assert.equal(events.length, 1);
  assert.equal(events[0][1], 'recover_failed');
});

test('P1 #15 restoreRemote: startHarness가 unreachable로 실패하면 세션을 닫지 않는다', async () => {
  const { b, s, closed, events } = boardForRestore({
    reachable: true,
    startErr: Object.assign(new Error('link down'), { code: 'unreachable' }),
  });
  await restoreRemote(b, [s]);
  assert.deepEqual(closed, []);
  assert.equal(events.length, 1);
  assert.equal(events[0][1], 'recover_failed');
});

test('P1 #15 restoreRemote: 기계가 닿는데 연결 끊김 외 오류가 나면 세션을 닫는다', async () => {
  const { b, s, closed } = boardForRestore({
    reachable: true,
    createErr: Object.assign(new Error('no such folder'), { code: 'no_folder' }),
  });
  await restoreRemote(b, [s]);
  assert.deepEqual(closed, [{ id: s.sessionId, reason: 'pane gone' }]);
});
