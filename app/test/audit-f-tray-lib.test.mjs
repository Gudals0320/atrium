// 감사 F(트레이): 06 부모가 처리 중인 하위 질문은 트레이도 세지도 알리지도 않고, 사람에게 올라오면(escalated) 그때 한 번 알린다(창 lib/attention.js와 같은 규칙).
// 12 연결 준비 중 끊겨도 다시 붙는 길은 하나다. P2 알린 대기 열쇠는 기한·상한 안에서만 남는다.
// Electron은 이 시험에서 대역(module.registerHooks)으로 바꾸고, 백엔드 클라이언트는 startTray의 api로 넣는다.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { registerHooks } from 'node:module';

const notes = [];
globalThis.__electronStub = {
  Tray: class { constructor() {} on() {} setImage() {} setToolTip() {} setContextMenu() {} destroy() {} },
  Menu: { buildFromTemplate: (t) => t },
  nativeImage: { createEmpty: () => ({ addRepresentation() {}, isEmpty: () => true }), createFromPath: () => ({ isEmpty: () => true }), createFromBuffer: () => ({ toPNG: () => Buffer.alloc(0) }) },
  Notification: class { static isSupported() { return true; } constructor(o) { this.o = o; } on() {} show() { notes.push(this.o); } },
};
const STUB = 'data:text/javascript,' + encodeURIComponent('const g = globalThis.__electronStub; export const Tray = g.Tray, Menu = g.Menu, nativeImage = g.nativeImage, Notification = g.Notification; export default g;');
registerHooks({ resolve: (spec, ctx, next) => (spec === 'electron' ? { url: STUB, shortCircuit: true } : next(spec, ctx)) });
const { startTray } = await import('../src/main/tray.mjs');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 2000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (fn()) return true; await sleep(5); } return false; }

// 가짜 백엔드: subscribe 전에 끊기(dropFirst), 세션 목록, 붙은 클라이언트 수
function fakeApi({ dropFirst = false, sessions = [] } = {}) {
  const srv = { clients: [], live: () => srv.clients.filter((c) => c.subscribed && !c.closed).length, dropped: 0 };
  class ApiClient {
    constructor() { this.ws = new EventEmitter(); this.handlers = []; this.wait = new Set(); srv.clients.push(this); }
    async open() {}
    on(h) { this.handlers.push(h); }
    emit(ev, d) { for (const h of this.handlers) h(ev, d); }
    call(method) {
      if (this.closed) return Promise.reject(new Error('connection closed'));
      if (method === 'events.subscribe' && dropFirst && !srv.dropped) {
        srv.dropped++;
        // 실제 ApiClient처럼: 소켓이 닫히면 close 이벤트가 오고 기다리던 요청은 거절된다
        return new Promise((_res, rej) => { setTimeout(() => { this.closed = true; this.ws.emit('close'); rej(new Error('connection closed')); }, 1); });
      }
      if (method === 'events.subscribe') { this.subscribed = true; return Promise.resolve({ sessions, clients: null }); }
      if (method === 'settings.get') return Promise.resolve({ settings: { tray: true, language: 'ko' } });
      return Promise.resolve(null);
    }
    close() { if (this.closed) return; this.closed = true; this.ws.emit('close'); }
  }
  return { srv, api: { ApiClient, backendInfo: () => ({ port: 1, token: 't' }), health: async () => ({ ok: true }) } };
}
const base = (api, extra = {}) => ({ cfg: { profile: 'dev' }, log: () => {}, hasWindow: () => false, showNode: () => {}, quit: () => {}, api, retryMs: 20, notifyDelayMs: 20, ...extra });
const child = (escalated) => ({ sessionId: 'c', name: 'kid', state: 'waiting', ask: { kind: 'question', toolUseId: 'q', since: 1 }, askRoute: { parent: 'p', escalated } });

test('06 트레이: 부모가 처리 중인 질문은 세지도 알리지도 않고, 사람에게 올라오면 한 번 알린다', async () => {
  notes.length = 0;
  const { srv, api } = fakeApi();
  const tray = startTray(base(api));
  try {
    assert.ok(await until(() => tray.state().connected));
    const c = srv.clients.at(-1);
    c.emit('session.updated', child(null));
    await sleep(80);
    assert.deepEqual(tray.state().needsYou, [], '부모 처리 중에는 내 차례 수에 넣지 않는다');
    assert.equal(tray.state().icon, 'idle');
    assert.equal(notes.length, 0, '부모 처리 중에는 OS 알림이 없다');
    c.emit('session.updated', child({ at: 2 }));
    assert.ok(await until(() => notes.length === 1), '올라오면 알림 한 번');
    assert.deepEqual(tray.state().needsYou, ['kid']);
    assert.equal(tray.state().icon, 'turn');
    c.emit('session.updated', child({ at: 2 }));
    await sleep(80);
    assert.equal(notes.length, 1, '같은 대기에는 한 번만');
  } finally { tray.stop(); }
});

test('06 트레이: 붙을 때·창을 닫을 때 부모 처리 중인 질문은 알린 것으로 치지 않는다', async () => {
  notes.length = 0;
  const { srv, api } = fakeApi({ sessions: [child(null)] });
  const tray = startTray(base(api));
  try {
    assert.ok(await until(() => tray.state().connected));
    tray.onWindowClosed();
    assert.deepEqual(tray.state().notified, []);
    srv.clients.at(-1).emit('session.updated', child({ at: 2 }));
    assert.ok(await until(() => notes.length === 1));
  } finally { tray.stop(); }
});

test('12 트레이: 구독 응답 전에 끊겨도 다시 붙는 연결은 하나다', async () => {
  const { srv, api } = fakeApi({ dropFirst: true });
  const tray = startTray(base(api));
  try {
    assert.ok(await until(() => tray.state().connected));
    await sleep(150); // 남은 재시도 타이머가 있으면 이 사이에 더 붙는다
    assert.equal(srv.live(), 1, '살아 있는 구독은 하나');
    assert.equal(srv.clients.length, 2, '실패 하나 + 성공 하나');
  } finally { tray.stop(); }
});

test('12 트레이: 멈춘 뒤에는 다시 붙지 않는다', async () => {
  const { srv, api } = fakeApi();
  const tray = startTray(base(api));
  assert.ok(await until(() => tray.state().connected));
  tray.stop();
  await sleep(100);
  assert.equal(srv.clients.length, 1);
  assert.equal(srv.live(), 0);
});

test('P2 트레이: 알린 대기 열쇠는 상한까지만 남는다', async () => {
  const { srv, api } = fakeApi();
  const tray = startTray(base(api));
  try {
    assert.ok(await until(() => tray.state().connected));
    const c = srv.clients.at(-1);
    for (let i = 0; i < 700; i++) c.emit('session.updated', { sessionId: 's' + i, name: 's' + i, state: 'waiting', ask: { toolUseId: 'u' + i } });
    tray.onWindowClosed();
    assert.ok(tray.state().notified.length <= 500, String(tray.state().notified.length));
    assert.ok(tray.notifiedKeys().length <= 500);
  } finally { tray.stop(); }
});
