// 감사 결함 묶음 E(휴대폰·원격 연결·대기열) 백엔드 단위 시험. 감사 기록 번호: 원격 R3·R5·R6, PC 2.
// 불변식: 휴대폰에서 연 세션의 대기 이벤트는 판에 저장한 글을 싣고, 전달 이벤트는 취소 가능 여부를 싣는다.
//   고친 대기 글은 모든 클라이언트에 글과 함께 알린다. 세션에 터미널을 붙인 기기가 키 줄·셸 보내기로 입력하면 그 기기가 터미널 크기를 가져간다
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { DeliveryQueue, cancellable } from '../src/delivery.mjs';
import { PhoneFeed, phoneRoute, phoneHandlers } from '../src/phone.mjs';
import { TerminalRelay } from '../src/relay.mjs';
import { Backend } from '../src/backend.mjs';

const cfg = { submitConfirmMs: 30000, deliveryMaxWaitMs: 900000, inputQuietMs: 3000, submitRetryMs: 6000, submitRetries: 2 };
const tick = async (n = 3) => { for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)); };
const fakeStore = () => ({
  rows: new Map(), activeDeliveries: () => [],
  insertDelivery(d) { this.rows.set(d.deliveryId, { ...d }); },
  updateDelivery(id, p) { const r = this.rows.get(id) || {}; Object.assign(r, { status: p.status, reason: p.reason ?? null }); },
  updateDeliveryText(id, text) { const r = this.rows.get(id); if (r) r.text = text; },
  getDelivery(id) { return this.rows.get(id) || null; },
});
function rig(t, view = {}) {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  const v = { state: 'working', agentPresent: true, termConnected: true, closed: false, lastUserInputAt: 0, ...view };
  const events = [];
  const store = fakeStore();
  const q = new DeliveryQueue({ store, cfg, view: () => v, send: async () => {} });
  q.on('delivery', (d) => events.push(d));
  const step = async (ms = 500) => { t.mock.timers.tick(ms); q.pump(); await tick(); };
  return { q, v, events, store, step };
}

test('원격 R3: 휴대폰에서 연 세션의 대기 이벤트에 글이 없으면 판에 저장한 글(앞 120자)을 싣는다. 열지 않은 연결에는 찾지 않는다', () => {
  const f = new PhoneFeed({ boot: 'b' });
  let looks = 0;
  const b = { sessions: new Map(), store: { getDelivery: (id) => { looks++; return id === 'd1' ? { text: '[held answer] Red ' + 'x'.repeat(300) } : null; } } };
  const r = phoneRoute(f, b, 'delivery', { deliveryId: 'd1', sessionId: 'S', status: 'queued', cancellable: true });
  assert.equal(r({ phoneOpen: 'T' }), null);
  assert.equal(looks, 0, '연 휴대폰이 없으면 저장소를 읽지 않는다');
  const [ev, v] = r({ phoneOpen: 'S' });
  assert.equal(ev, 'delivery');
  assert.ok(v.text.startsWith('[held answer] Red'), '붙잡은 답이 앞에 붙은 실제 저장 글');
  assert.ok(v.text.length <= 121);
  r({ phoneOpen: 'S' });
  assert.equal(looks, 1, '연결이 여럿이어도 한 번만 읽는다');
  assert.equal(v.cancellable, true, '취소 가능 여부도 싣는다');
  assert.equal(phoneRoute(f, b, 'delivery', { deliveryId: 'd1', sessionId: 'S', status: 'queued', text: 'x', textAt: 9 })({ phoneOpen: 'S' })[1].textAt, 9, '고친 때: 펼친 온 글을 다시 받게');
  const done = phoneRoute(f, b, 'delivery', { deliveryId: 'd1', sessionId: 'S', status: 'confirmed' });
  assert.equal(done({ phoneOpen: 'S' })[1].text, undefined, '끝난 전달은 글을 다시 찾지 않는다');
  assert.equal(looks, 1);
});

test('원격 R6: 전달 이벤트와 휴대폰 세션 답은 취소 가능 여부를 싣는다(대기 중·막혀 다시 보내는 중만)', async (t) => {
  assert.equal(cancellable({ status: 'queued' }), true);
  assert.equal(cancellable({ status: 'sending' }), false);
  assert.equal(cancellable({ status: 'sending', refusals: 1 }), true);
  assert.equal(cancellable({ status: 'sent' }), false);
  const { q, events, v, step } = rig(t);
  const a = q.enqueue('s', 'hello');
  await step();
  assert.equal(events.at(-1).cancellable, true);
  v.state = 'ready';
  for (let i = 0; i < 4 && a.status === 'queued'; i++) await step(4000);
  const sent = events.filter((e) => e.status === 'sent' || e.status === 'sending');
  assert.ok(sent.length, '보냈다');
  assert.ok(sent.every((e) => e.cancellable === false), '보내는 중·보낸 글은 취소할 수 없다고 알린다');
  assert.throws(() => q.cancel(a.deliveryId), (e) => e.code === 'not_cancellable');
  // 휴대폰 세션 답
  const s = { sessionId: 's', name: 'n', rt: {}, kind: 'claude' };
  const b = { phoneFeed: new PhoneFeed({ boot: 'b' }), resolve: () => s, summary: () => ({ sessionId: 's', name: 'n', state: 'working' }), queue: { list: () => [{ deliveryId: 'q1', status: 'queued' }, { deliveryId: 'q2', status: 'sent' }] }, store: { getDelivery: () => ({ text: 't' }), workspaces: () => [] }, workspaceList: () => [] };
  const r = await phoneHandlers(b)['phone.session']({ session: 's', brief: true }, {});
  assert.deepEqual(r.deliveries.map((d) => d.cancellable), [true, false]);
});

test('PC 2: 대기 글을 고치면(붙잡았든 아니든) 고친 글을 실은 전달 이벤트를 낸다', async (t) => {
  const { q, events, step } = rig(t);
  const a = q.enqueue('s', 'PC-original');
  await step();
  events.length = 0;
  q.update(a.deliveryId, 'PC-revised'); // 붙잡지 않은 대기 글(다른 클라이언트의 delivery.update)
  const withText = events.filter((e) => e.deliveryId === a.deliveryId && e.text === 'PC-revised');
  assert.equal(withText.length, 1, `고친 글 이벤트 ${JSON.stringify(events)}`);
  events.length = 0;
  await q.holdWait(a.deliveryId);
  q.update(a.deliveryId, 'PC-revised-2');
  assert.equal(events.filter((e) => e.text === 'PC-revised-2').length, 1, '붙잡았다 놓아도 글은 한 번');
  assert.ok(events.filter((e) => e.text !== undefined).every((e) => e.text === 'PC-revised-2'));
  events.length = 0;
  await step();
  assert.ok(events.every((e) => e.text === undefined), '평소 상태 이벤트에는 글을 싣지 않는다');
});

// 가짜 hc 제어기(p47.test.mjs와 같은 꼴)
class FakeCtl extends EventEmitter {
  constructor(pid, cols, rows) { super(); this.pid = pid; this.exited = null; this.cols = cols; this.rows = rows; this.resizes = []; this.seq = 0; }
  frame(full) { this.emit('frame', { seq: ++this.seq, full, width: this.cols, height: this.rows, bytes: '' }); }
  input() {}
  resize(c, r) { this.cols = c; this.rows = r; this.resizes.push([c, r]); }
  close() { this.exited = 0; this.emit('exit', 0); }
}
const fakeClient = (clientId, name) => { const ev = []; return { clientId, name, kind: 'web', ev, sendEvent: (e, d) => ev.push([e, d]) }; };

test('원격 R5: 터미널을 붙인 휴대폰이 키 줄(session.keys)·셸 보내기(phone.type)로 입력하면 그 휴대폰이 크기를 가져간다. 붙이지 않은 기기의 키는 그대로 보낸다', async () => {
  let now = 1000;
  const relay = new TerminalRelay({ adapter: { openController: (p, c, r) => new FakeCtl(1, c, r) }, onInput: () => {}, now: () => now });
  const web = fakeClient('web', 'Web'), phone = fakeClient('phone', 'Phone'), home = fakeClient('home', 'Home');
  const s = { sessionId: 's5', paneId: 'w:p5', name: 'sh', kind: 'shell', rt: {} };
  relay.attach(s, 175, 34, web); now += 10;
  relay.attach(s, 53, 36, phone); now += 10;
  relay.input('s5', 'echo WEB\r', web); now += 10;
  const size = () => relay.attached.get('s5').size;
  assert.deepEqual(size(), { cols: 175, rows: 34 }, '웹이 크기를 가졌다');
  const keys = []; const typed = [];
  const b = {
    relay, resolve: () => s, requireTerminal() {}, keyChain: async (id, fn) => fn(), touch() {}, peers: { touch() {} }, store: { addEvent() {} },
    adapter: { paneKeys: async (p, k) => keys.push(k), sendText: async (p, x) => typed.push(x) },
  };
  await Backend.prototype.sendKeysTo.call(b, { session: 's5', keys: ['1'] }, phone);
  assert.deepEqual(size(), { cols: 53, rows: 36 }, '키 줄을 누른 휴대폰이 크기를 가져간다');
  relay.input('s5', 'x', web); now += 10;
  assert.deepEqual(size(), { cols: 175, rows: 34 });
  await phoneHandlers({ ...b, phoneFeed: new PhoneFeed({ boot: 'b' }) })['phone.type']({ session: 's5', text: 'echo MOBILE' }, phone);
  assert.deepEqual(size(), { cols: 53, rows: 36 }, '셸 보내기도 크기를 가져간다');
  await Backend.prototype.sendKeysTo.call(b, { session: 's5', keys: ['enter'] }, home);
  assert.deepEqual(size(), { cols: 53, rows: 36 }, '터미널을 붙이지 않은 화면(홈)의 키는 크기를 바꾸지 않는다');
  assert.equal(keys.length, 3, '키는 모두 보냈다'); assert.deepEqual(typed, ['echo MOBILE']);
});
