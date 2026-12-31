// Audit P1 #1·#2 회귀 단위 시험:
// - HcController._attach의 낡은 세대(gen) 실패 무시, attach 중 resize 반영, close 시 거짓 _retry 방지
// - hcSubscribe의 응답 제한 시간(timeout)과 미승인 종료 시 onClose 미호출
// - HcAdapter._subscribe의 초기 적재·_scanTrust 중 이벤트 버퍼링·순서 전달, stopEvents 정리
// - HcAdapter._scanTrust의 진행 중 상태 변경·종료 덮어쓰기 방지
import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import { HcController } from '../src/hc/stream.mjs';
import { hcSubscribe, HcError, FRAME, sizePayload } from '../src/hc/rpc.mjs';
import { HcAdapter } from '../src/hc/adapter.mjs';
import { LABEL } from '../src/hc/model.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 5000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const v = await fn();
    if (v) return v;
    await sleep(15);
  }
  throw new Error('timed out');
};

function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function uniquePipe(tag) {
  return `\\\\.\\pipe\\atrium-test-${tag}-${crypto.randomBytes(6).toString('hex')}`;
}

// HcController 단위 시험용 가짜 FramedConn
class FakeConn extends EventEmitter {
  constructor(onCall) {
    super();
    this.onCall = onCall;
    this.closed = false;
    this.writes = [];
    this.claimed = new Map();
  }
  async open() {}
  call(method, params) { return this.onCall(method, params, this); }
  claim(ch, handler) { this.claimed.set(ch, handler); }
  release(ch) { this.claimed.delete(ch); }
  write(ch, kind, payload) { this.writes.push({ ch, kind, payload }); }
  close() {
    if (this.closed) return;
    this.closed = true;
    this.emit('close');
  }
}

test('P1 #1 HcController._attach: retarget 뒤 낡은 세대(gen)의 not_found·unreachable 실패는 활성 스트림을 끝내거나 재시도하지 않는다', async () => {
  for (const makeErr of [
    () => new HcError('agent_not_found', 'old terminal gone', 'terminal.attach', { kind: 'not_found' }),
    () => new HcError('unreachable', 'old conn dropped', 'terminal.attach'),
  ]) {
    const d1 = deferred();
    const conns = [];
    const c = new HcController({
      pipe: 'fake-pipe',
      terminal: 't-old',
      cols: 80,
      rows: 24,
      connect: () => {
        const idx = conns.length;
        const conn = new FakeConn((method, params) => {
          assert.equal(method, 'terminal.attach');
          if (idx === 0) return d1.promise;
          return Promise.resolve({ channel: 2, automatic_input: true, terminal: { cols: params.cols, rows: params.rows } });
        });
        conns.push(conn);
        return conn;
      },
    });
    const errs = [];
    c.on('stderr', (m) => errs.push(m));
    try {
      await until(() => conns.length === 1);
      // 첫 attach가 진행 중인 상태에서 새 터미널로 retarget
      assert.equal(c.retarget('t-new'), true);
      await until(() => c.stats.attaches === 1 && c.conn === conns[1]);
      // 낡은 첫 attach가 뒤늦게 실패해도 활성 컨트롤러에 영향이 없어야 한다
      d1.reject(makeErr());
      await sleep(50);
      assert.equal(c.exited, null);
      assert.equal(c.conn, conns[1]);
      assert.equal(c.terminal, 't-new');
      assert.equal(c._retryTimer, null);
      assert.equal(conns[0].closed, true);
      assert.equal(conns[1].closed, false);
      assert.deepEqual(errs, []);
    } finally {
      c.close();
    }
  }
});

test('P1 #1 HcController.resize: terminal.attach 진행 중 바뀐 크기는 attach 완료 즉시 FRAME.RESIZE로 보낸다', async () => {
  const attachDef = deferred();
  const conns = [];
  let attachParams = null;
  const c = new HcController({
    pipe: 'fake-pipe',
    terminal: 't1',
    cols: 80,
    rows: 24,
    connect: () => {
      const conn = new FakeConn((method, params) => {
        if (method === 'terminal.attach') {
          attachParams = params;
          return attachDef.promise;
        }
        return Promise.resolve({});
      });
      conns.push(conn);
      return conn;
    },
  });
  try {
    await until(() => attachParams !== null);
    assert.deepEqual([attachParams.cols, attachParams.rows], [80, 24]);
    // attach 응답이 오기 전에 크기 변경
    c.resize(132, 42);
    assert.equal(conns[0].writes.length, 0);
    const attached = new Promise((r) => c.once('attached', r));
    attachDef.resolve({ channel: 5, automatic_input: true, terminal: { cols: 80, rows: 24 } });
    const ev = await attached;
    assert.deepEqual([ev.cols, ev.rows], [132, 42]);
    assert.deepEqual(c.size, { cols: 132, rows: 42 });
    const resizeWrites = conns[0].writes.filter((w) => w.ch === 5 && w.kind === FRAME.RESIZE);
    assert.equal(resizeWrites.length, 1);
    assert.deepEqual(resizeWrites[0].payload, sizePayload(132, 42));
  } finally {
    c.close();
  }
});

test('P1 #2 hcSubscribe: 응답이 없으면 timeout으로 실패하고, 오류·시간 초과 시 onClose를 부르지 않는다', async () => {
  // 1) 응답 없는 서버 → timeout
  const pipeTimeout = uniquePipe('sub-timeout');
  const socks1 = new Set();
  const srv1 = net.createServer((sock) => {
    socks1.add(sock);
    sock.on('error', () => {});
    sock.on('close', () => socks1.delete(sock));
  });
  await new Promise((res) => srv1.listen(pipeTimeout, res));
  try {
    let onCloseCount = 0;
    const sub = hcSubscribe(pipeTimeout, {}, { onMessage: () => {}, onClose: () => { onCloseCount++; }, timeoutMs: 80 });
    await assert.rejects(sub.ready, (e) => e.code === 'timeout' && e.method === 'events.subscribe');
    await sleep(50);
    assert.equal(onCloseCount, 0);
  } finally {
    for (const s of socks1) s.destroy();
    await new Promise((res) => srv1.close(() => res()));
  }

  // 2) id === 1이 error를 돌려준 경우 → rpcError로 실패하고 onClose 미호출
  const pipeErr = uniquePipe('sub-err');
  const socks2 = new Set();
  const srv2 = net.createServer((sock) => {
    socks2.add(sock);
    sock.on('error', () => {});
    sock.on('close', () => socks2.delete(sock));
    sock.on('data', () => {
      sock.write(JSON.stringify({ jsonrpc: '2.0', id: 1, error: { code: -32000, message: 'denied', data: { kind: 'refused' } } }) + '\n');
    });
  });
  await new Promise((res) => srv2.listen(pipeErr, res));
  try {
    let onCloseCount = 0;
    const sub = hcSubscribe(pipeErr, {}, { onMessage: () => {}, onClose: () => { onCloseCount++; }, timeoutMs: 2000 });
    await assert.rejects(sub.ready, (e) => e.code === 'refused' && e.method === 'events.subscribe');
    await sleep(50);
    assert.equal(onCloseCount, 0);
  } finally {
    for (const s of socks2) s.destroy();
    await new Promise((res) => srv2.close(() => res()));
  }
});

test('P1 #2 HcAdapter._subscribe: 구독 ack와 같은 덩어리·_scanTrust 중 도착한 이벤트를 버퍼링해 순서대로 흘린다', async () => {
  const pipe = uniquePipe('sub-buf');
  const socks = new Set();
  let subSock = null;
  const term = {
    address: 't1',
    name: 'w1',
    argv: ['claude'],
    cwd: 'C:/w',
    labels: { [LABEL.agent]: 'claude', [LABEL.board]: '1' },
    parent: null,
    pid: 1001,
    state: 'live',
    status: null,
    reported: false,
    cols: 80,
    rows: 24,
  };
  const srv = net.createServer((sock) => {
    socks.add(sock);
    sock.on('error', () => {});
    sock.on('close', () => socks.delete(sock));
    let buf = '';
    sock.on('data', (d) => {
      buf += d.toString('utf8');
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 1);
        if (!line.trim()) continue;
        const m = JSON.parse(line);
        if (m.method === 'hello') {
          sock.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { version: '0.1.20', generation: 1, features: ['framed', 'attach', 'events', 'status'] } }) + '\n');
        } else if (m.method === 'server.status') {
          sock.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { pid: 4242, version: '0.1.20', live: 1, holders: [{ pid: 4343, terminals: 1, current: true }] } }) + '\n');
        } else if (m.method === 'events.subscribe') {
          subSock = sock;
          // ack 줄과 첫 상태 이벤트를 한 덩어리로 보낸다
          const ack = JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { seq: 1, terminals: [term] } });
          const ev1 = JSON.stringify({ jsonrpc: '2.0', method: 'event', params: { seq: 2, type: 'status', terminal: 't1', data: { status: { app: 'claude-code', state: 'idle' }, reported: true } } });
          sock.write(`${ack}\n${ev1}\n`);
        } else if (m.method === 'terminal.read') {
          // _scanTrust가 terminal.read를 기다리는 동안 두 번째 이벤트를 구독 소켓으로 보낸다
          setTimeout(() => {
            if (subSock && !subSock.destroyed) {
              subSock.write(JSON.stringify({ jsonrpc: '2.0', method: 'event', params: { seq: 3, type: 'status', terminal: 't1', data: { status: { app: 'claude-code', state: 'working' }, reported: true } } }) + '\n');
            }
          }, 15);
          setTimeout(() => {
            if (!sock.destroyed) sock.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { complete: true, how: 'screen', text: '' } }) + '\n');
          }, 50);
        } else if (m.method === 'terminal.list') {
          sock.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { terminals: [term], hidden_finished: 0 } }) + '\n');
        } else {
          sock.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: {} }) + '\n');
        }
      }
    });
  });
  await new Promise((res) => srv.listen(pipe, res));

  const a = new HcAdapter({ session: 'audit-hc-buf', dataDir: null, pipe, env: {} });
  const events = [];
  a.on('event', (e) => events.push(e));
  try {
    a.startEvents();
    await until(() => a.connected);
    await until(() => events.filter((e) => e.type === 'status').length >= 2);
    const seq = events.map((e) => (e.type === 'status' ? `status:${e.status}` : e.type));
    assert.deepEqual(seq, ['agent_detected', 'status:idle', 'status:working']);
    assert.equal(a.model.terms.get('t1').status.state, 'working');
  } finally {
    a.stopEvents();
    for (const s of socks) s.destroy();
    await new Promise((res) => srv.close(() => res()));
  }
});

test('P1 #2 HcAdapter._scanTrust: terminal.read 진행 중 7501 상태가 오거나 끝난 터미널을 덮어쓰지 않는다', async () => {
  const a = new HcAdapter({ session: 'audit-hc-scan', dataDir: null, pipe: uniquePipe('unused'), env: {} });
  a._watching = true;
  const trustScreen = 'Trust this folder?\nYes, I trust this folder\nNo, exit\n';
  a.model.load([
    { address: 't1', state: 'live', labels: { [LABEL.agent]: 'claude' }, status: null, pid: 1 },
    { address: 't2', state: 'live', labels: { [LABEL.agent]: 'claude' }, status: null, pid: 2 },
  ]);
  a.call = async (method, params) => {
    assert.equal(method, 'terminal.read');
    if (params.terminal === 't1') {
      // terminal.read 응답 전에 진짜 7501 상태가 도착
      a.model.apply({ seq: 2, type: 'status', terminal: 't1', data: { status: { app: 'claude-code', state: 'idle' }, reported: true } });
    } else if (params.terminal === 't2') {
      // terminal.read 응답 전에 터미널이 종료
      a.model.apply({ seq: 3, type: 'finished', terminal: 't2', data: { reason: 'exited', exit_code: 0 } });
    }
    return { text: trustScreen };
  };
  try {
    await a._scanTrust();
    const m1 = a.model.terms.get('t1');
    assert.deepEqual(m1.status, { app: 'claude-code', state: 'idle' });
    assert.equal(a._trustWatch.has('t1'), false);
    const m2 = a.model.terms.get('t2');
    assert.equal(m2.state, 'finished');
    assert.equal(m2.status, null);
    assert.equal(a._trustWatch.has('t2'), false);
  } finally {
    a.stopEvents();
  }
});

test('P1 #2 HcAdapter.stopEvents: _subscribe 대기 중 호출하면 구독 소켓을 닫고 _beatTimer·connected를 시작하지 않는다', async () => {
  // 1) sub.ready 대기 중 stopEvents()
  const pipe1 = uniquePipe('stop-ready');
  const socks1 = new Set();
  let subOpened1 = false;
  let subClosed1 = false;
  const srv1 = net.createServer((sock) => {
    socks1.add(sock);
    sock.on('error', () => {});
    sock.on('close', () => socks1.delete(sock));
    let buf = '';
    sock.on('data', (d) => {
      buf += d.toString('utf8');
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 1);
        if (!line.trim()) continue;
        const m = JSON.parse(line);
        if (m.method === 'hello') {
          sock.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { version: '0.1.20', generation: 1, features: ['framed', 'attach', 'events', 'status'] } }) + '\n');
        } else if (m.method === 'server.status') {
          sock.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { pid: 4242, version: '0.1.20', live: 0, holders: [{ pid: 4343, terminals: 0, current: true }] } }) + '\n');
        } else if (m.method === 'events.subscribe') {
          subOpened1 = true;
          sock.once('close', () => { subClosed1 = true; });
          // 응답을 보류해 sub.ready 대기 상태를 만든다
        }
      }
    });
  });
  await new Promise((res) => srv1.listen(pipe1, res));

  const a1 = new HcAdapter({ session: 'audit-hc-stop1', dataDir: null, pipe: pipe1, env: {} });
  let connected1 = 0;
  a1.on('connected', () => { connected1++; });
  try {
    a1.startEvents();
    await until(() => subOpened1);
    a1.stopEvents();
    await until(() => subClosed1);
    await until(() => !a1._looping);
    assert.equal(connected1, 0);
    assert.equal(a1.connected, false);
    assert.equal(a1._sub, null);
    assert.equal(a1._beatTimer, undefined);
  } finally {
    a1.stopEvents();
    for (const s of socks1) s.destroy();
    await new Promise((res) => srv1.close(() => res()));
  }

  // 2) _scanTrust(terminal.read) 대기 중 stopEvents()
  const pipe2 = uniquePipe('stop-scan');
  const socks2 = new Set();
  let readStarted = false;
  let subClosed2 = false;
  let releaseRead = null;
  const term = {
    address: 't1',
    name: 'w1',
    argv: ['claude'],
    cwd: 'C:/w',
    labels: { [LABEL.agent]: 'claude', [LABEL.board]: '1' },
    parent: null,
    pid: 1001,
    state: 'live',
    status: null,
    reported: false,
    cols: 80,
    rows: 24,
  };
  const srv2 = net.createServer((sock) => {
    socks2.add(sock);
    sock.on('error', () => {});
    sock.on('close', () => socks2.delete(sock));
    let buf = '';
    sock.on('data', (d) => {
      buf += d.toString('utf8');
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 1);
        if (!line.trim()) continue;
        const m = JSON.parse(line);
        if (m.method === 'hello') {
          sock.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { version: '0.1.20', generation: 1, features: ['framed', 'attach', 'events', 'status'] } }) + '\n');
        } else if (m.method === 'server.status') {
          sock.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { pid: 4242, version: '0.1.20', live: 1, holders: [{ pid: 4343, terminals: 1, current: true }] } }) + '\n');
        } else if (m.method === 'events.subscribe') {
          sock.once('close', () => { subClosed2 = true; });
          sock.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { seq: 1, terminals: [term] } }) + '\n');
        } else if (m.method === 'terminal.read') {
          readStarted = true;
          releaseRead = () => {
            if (!sock.destroyed) sock.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { complete: true, how: 'screen', text: '' } }) + '\n');
          };
        } else {
          sock.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { terminals: [term], hidden_finished: 0 } }) + '\n');
        }
      }
    });
  });
  await new Promise((res) => srv2.listen(pipe2, res));

  const a2 = new HcAdapter({ session: 'audit-hc-stop2', dataDir: null, pipe: pipe2, env: {} });
  let connected2 = 0;
  a2.on('connected', () => { connected2++; });
  try {
    a2.startEvents();
    await until(() => readStarted);
    a2.stopEvents();
    await until(() => subClosed2);
    releaseRead();
    await until(() => !a2._looping);
    assert.equal(connected2, 0);
    assert.equal(a2.connected, false);
    assert.equal(a2._sub, null);
    assert.equal(a2._beatTimer, undefined);
    assert.equal(a2._trustWatch.size, 0);
  } finally {
    a2.stopEvents();
    for (const s of socks2) s.destroy();
    await new Promise((res) => srv2.close(() => res()));
  }
});
