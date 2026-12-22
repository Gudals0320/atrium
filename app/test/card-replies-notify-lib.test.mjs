// card-replies 단위 시험: 에이전트가 남긴 할 일 카드의 Windows 알림과 트레이 표시(lib/attention.js cardKey·cardShown, main/tray.mjs).
// 카드마다 한 번, 자동·판·나중에 카드 없음, 창이 있으면 창이 정함, 먼저 답하면 없음, 다시 붙어도 되풀이 없음, 설정으로 끔, 누르면 그 카드.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { registerHooks } from 'node:module';

const notes = [];
globalThis.__electronStub = {
  Tray: class { constructor() {} on() {} setImage() {} setToolTip() {} setContextMenu() {} destroy() {} },
  Menu: { buildFromTemplate: (t) => t },
  nativeImage: { createEmpty: () => ({ addRepresentation() {}, isEmpty: () => true }), createFromPath: () => ({ isEmpty: () => true }), createFromBuffer: () => ({ toPNG: () => Buffer.alloc(0) }) },
  Notification: class { static isSupported() { return true; } constructor(o) { this.o = o; } on(ev, fn) { (this.h ||= {})[ev] = fn; } show() { notes.push(this); } },
};
const STUB = 'data:text/javascript,' + encodeURIComponent('const g = globalThis.__electronStub; export const Tray = g.Tray, Menu = g.Menu, nativeImage = g.nativeImage, Notification = g.Notification; export default g;');
registerHooks({ resolve: (spec, ctx, next) => (spec === 'electron' ? { url: STUB, shortCircuit: true } : next(spec, ctx)) });
const { startTray } = await import('../src/main/tray.mjs');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 2000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (fn()) return true; await sleep(5); } return false; }

// 가짜 백엔드: subscribe 전에 끊기(dropFirst), 세션 목록, 붙은 클라이언트 수
function fakeApi({ dropFirst = false, sessions = [], cards = [], settings = {} } = {}) {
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
      if (method === 'settings.get') return Promise.resolve({ settings: { tray: true, language: 'ko', ...settings } });
      if (method === 'decision.list') return Promise.resolve({ cards });
      return Promise.resolve(null);
    }
    close() { if (this.closed) return; this.closed = true; this.ws.emit('close'); }
  }
  return { srv, api: { ApiClient, backendInfo: () => ({ port: 1, token: 't' }), health: async () => ({ ok: true }) } };
}
const base = (api, extra = {}) => ({ cfg: { profile: 'dev' }, log: () => {}, hasWindow: () => false, showNode: () => {}, quit: () => {}, api, retryMs: 20, notifyDelayMs: 20, ...extra });

import { cardKey, cardWaits, cardShown, CARD_FRESH_MS } from '../src/renderer/lib/attention.js';
import { decisionsOf } from '../src/renderer/lib/decisions.js';
import ko from '../src/renderer/locales/ko.js';
import en from '../src/renderer/locales/en.js';
const card = (id, o = {}) => ({ id, sessionId: 's' + id, name: 'lead', question: '이대로 갈까요?', kind: 'decide', auto: false, deferred: false, ringAt: Date.now(), ...o });
const changed = (c, cards) => c.emit('decision.changed', { cards });

test('규칙: 알릴 카드의 열쇠와 창을 보는 중', () => {
  const now = 1e12;
  assert.equal(cardKey(card(3, { ringAt: now }), now), `card|3|${now}`);
  for (const o of [{ auto: true }, { deferred: true }, { ringAt: null }, { kind: 'guard' }]) { assert.equal(cardKey(card(3, { ringAt: now, ...o }), now), null, JSON.stringify(o)); assert.equal(cardWaits(card(3, { ringAt: now, ...o })), false); }
  assert.equal(cardKey(card(3, { ringAt: now - CARD_FRESH_MS }), now), null, '오래된 카드는 알리지 않는다(표시는 남는다)');
  assert.equal(cardWaits(card(3, { ringAt: 1 })), true);
  assert.equal(cardShown({ focused: true, pageVisible: true }), true); assert.equal(cardShown({ focused: false }), false); assert.equal(cardShown({ focused: true, pageVisible: false }), false);
  assert.equal(decisionsOf([card(1, { ringAt: 7 })])[0].ringAt, 7); assert.equal(decisionsOf([card(1, { ringAt: undefined })])[0].ringAt, null);
  for (const L of [ko, en]) { assert.match(L.cardNotice.title, /\{name\}/); assert.match(L.tray.cards, /\{n\}/); for (const k of ['gone', 'name', 'hint', 'setOn', 'setOff']) assert.ok(L.cardNotice[k], k); assert.ok(L.setNav.sub.todo); }
});

test('트레이: 창이 없으면 카드마다 한 번 띄우고 노란 점과 메뉴 줄, 누르면 그 카드', async () => {
  notes.length = 0; const shown = [];
  const { srv, api } = fakeApi();
  const tray = startTray(base(api, { showCard: (id) => shown.push(id) }));
  try {
    assert.ok(await until(() => tray.state().connected));
    const c = srv.clients.at(-1); const a = card(11);
    changed(c, [a]); changed(c, [a]);
    assert.ok(await until(() => notes.length === 1));
    assert.equal(notes[0].o.title, '@lead 할 일'); assert.equal(notes[0].o.body, '이대로 갈까요?');
    assert.equal(tray.state().icon, 'turn'); assert.deepEqual(tray.state().cards, [11]);
    assert.ok(tray.state().menu.some((x) => x.startsWith('할 일 카드 1개'))); assert.match(tray.state().tooltip, /할 일 카드 1개/);
    notes[0].h.click(); assert.deepEqual(shown, [11]);
    changed(c, [a, card(12, { auto: true, ringAt: null }), card(13, { deferred: true, ringAt: null, kind: 'later' })]);
    await sleep(80); assert.equal(notes.length, 1, '자동·나중에 카드와 이미 알린 카드는 없다');
    changed(c, []); assert.equal(tray.state().icon, 'idle');
  } finally { tray.stop(); }
});

test('트레이: 먼저 답한 카드, 창이 있는 동안의 카드, 설정을 끈 카드는 띄우지 않는다', async () => {
  notes.length = 0;
  const { srv, api } = fakeApi(); let win = false;
  const tray = startTray(base(api, { hasWindow: () => win }));
  try {
    assert.ok(await until(() => tray.state().connected));
    const c = srv.clients.at(-1);
    changed(c, [card(1)]); changed(c, []); await sleep(80); assert.equal(notes.length, 0, '1.2초 안에 답함');
    const two = card(2), three = card(3);
    win = true; changed(c, [two]); await sleep(60);
    assert.deepEqual(tray.state().cards, [2], '점은 창이 있어도 보인다');
    win = false; tray.onWindowClosed(); changed(c, [two]); await sleep(60); assert.equal(notes.length, 0, '창이 정한 카드는 창을 닫아도 다시 띄우지 않는다');
    c.emit('settings.updated', { tray: true, language: 'ko', cardNotify: false });
    changed(c, [three]); await sleep(80); assert.equal(notes.length, 0); assert.equal(tray.state().icon, 'idle');
    c.emit('settings.updated', { tray: true, language: 'ko', cardNotify: true }); changed(c, [three]); await sleep(80); assert.equal(notes.length, 0, '끈 동안 온 카드는 켜도 뒤늦게 띄우지 않는다');
  } finally { tray.stop(); }
});

test('트레이: 다시 붙을 때 이미 있던 카드는 알린 것으로 친다(판이 다시 떠도 되풀이 없음)', async () => {
  notes.length = 0;
  const { srv, api } = fakeApi({ cards: [card(5)] });
  const tray = startTray(base(api));
  try {
    assert.ok(await until(() => tray.state().connected));
    assert.deepEqual(tray.state().cards, [5]); await sleep(60); assert.equal(notes.length, 0);
    srv.clients.at(-1).close(); assert.ok(await until(() => srv.clients.length === 2 && tray.state().connected));
    await sleep(60); assert.equal(notes.length, 0);
    assert.ok(tray.notifiedKeys().some(([k]) => k.startsWith('card|5|')), '창을 열면 창의 기록에도 합친다');
  } finally { tray.stop(); }
});
