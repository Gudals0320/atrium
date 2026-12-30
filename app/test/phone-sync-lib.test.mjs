// 감사 결함 묶음 E(휴대폰·원격 연결·대기열) 창 단위 시험. 감사 기록의 번호: 창 01·07·08·09·10·11·18, 원격 R2·R4·R6, PC 2.
// 불변식: 휴대폰 세션 화면의 대기 글은 그 세션의 지금 활성 목록(phone.session 답)과 그 뒤에 온 이벤트로만 보이고, 끝난 글은 짧게만 남는다.
//   판 연결의 구독 실패는 같은 연결에서 다시 해 보고, 재접속 중에 온 전달 이벤트는 두 목록 조회의 옛 답에 덮이지 않는다
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ko from '../src/renderer/locales/ko.js';
import en from '../src/renderer/locales/en.js';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const tick = () => new Promise((r) => setImmediate(r));
// 화면 모듈(api.js, perf.js)이 읽는 브라우저 값
globalThis.location = globalThis.location || { search: '' };
globalThis.requestAnimationFrame = globalThis.requestAnimationFrame || (() => 0);
class FakeWS { static OPEN = 1; constructor(url) { this.url = url; this.readyState = 0; this.sent = []; FakeWS.made.push(this); } send(m) { this.sent.push(JSON.parse(m)); } close() {} }
FakeWS.made = [];
globalThis.WebSocket = FakeWS;

const ms = await import('../src/renderer/mobile-store.js');
const { api } = await import('../src/renderer/api.js');
ms.startMobileStore();
const queueOf = (sid) => [...ms.getMobile().deliveries.values()].filter((d) => d.sessionId === sid && !['confirmed', 'unconfirmed', 'failed', 'cancelled'].includes(d.status)).map((d) => d.deliveryId);

test('창 10: 다른 세션을 보는 동안 끝난 전달은 다시 연 세션의 답(빈 목록)으로 사라진다', () => {
  api.emit('delivery', { deliveryId: 'a1', sessionId: 'A10', status: 'queued' });
  assert.deepEqual(queueOf('A10'), ['a1']);
  ms.putSessionDeliveries('B10', [], ms.deliveryMark()); // B를 연다
  // A의 전달은 B를 보는 동안 끝났고 이벤트는 오지 않았다. 다시 A를 열면 판은 빈 목록을 준다
  ms.putSessionDeliveries('A10', [], ms.deliveryMark());
  assert.deepEqual(queueOf('A10'), [], '서버에 없는 글이 대기로 남지 않는다');
});

test('원격 R2: 끊긴 동안 취소된 글도 빈 답으로 지우고, 요청 뒤에 온 이벤트와 다른 세션 대기열은 남긴다', () => {
  ms.putSessionDeliveries('S2', [{ deliveryId: 'r1', sessionId: 'S2', status: 'queued', text: 'hello-S' }], ms.deliveryMark());
  api.emit('delivery', { deliveryId: 'o1', sessionId: 'T2', status: 'queued' }); // 다른 세션
  const since = ms.deliveryMark(); // 다시 붙은 뒤 phone.session을 보낸다
  api.emit('delivery', { deliveryId: 'r2', sessionId: 'S2', status: 'queued' }); // 답보다 먼저 온 새 글
  ms.putSessionDeliveries('S2', [], since); // 답: 판 대기열은 비었다(r1은 PC에서 취소됨)
  assert.deepEqual(queueOf('S2'), ['r2'], '요청 뒤 이벤트는 남고 취소된 r1은 사라진다');
  assert.deepEqual(queueOf('T2'), ['o1'], '다른 세션 대기열은 그대로');
});

test('창 10: 끝난 전달은 기한·수량을 넘겨 쌓이지 않고, 새 boot의 전체 동기화는 대기 글을 비운다', () => {
  for (let i = 0; i < 1000; i++) api.emit('delivery', { deliveryId: 'f' + i, sessionId: 'F10', status: 'confirmed' });
  assert.ok(ms.getMobile().deliveries.size <= 60, `끝난 전달 ${ms.getMobile().deliveries.size}개가 남음`);
  api.emit('delivery', { deliveryId: 'q1', sessionId: 'F10', status: 'queued' });
  api.emit('$open', { phone: true, full: true, rows: [], gone: [], rev: 1, boot: 'new' });
  assert.equal(ms.getMobile().deliveries.size, 0, '전체 동기화 뒤에는 연 세션 화면이 다시 받는다');
});

test('원격 R6: 보낸 뒤(sent)나 처음 보내는 중인 글에는 취소 단추가 없다. 판이 알려 준 cancellable을 따른다', async () => {
  const { canCancel } = await import('../src/renderer/lib/mobile-deliveries.js');
  assert.equal(canCancel({ status: 'queued' }), true);
  assert.equal(canCancel({ status: 'sent' }), false);
  assert.equal(canCancel({ status: 'sending' }), false);
  assert.equal(canCancel({ status: 'sending', cancellable: true }), true, '막혀 다시 보내는 중은 판이 취소를 허락한다');
  assert.equal(canCancel({ status: 'queued', cancellable: false }), false);
  const src = read('../src/renderer/MobileSession.jsx');
  assert.match(src, /canCancel\(d\) && <button/, '세션 화면 대기 줄의 취소 단추는 canCancel일 때만');
  assert.ok(ko.errors.not_cancellable && en.errors.not_cancellable, '취소 거절(not_cancellable)은 한/영 사전 글');
  assert.doesNotMatch(ko.errors.not_cancellable, /cannot/);
});

test('원격 R4: 원격 받기를 끄면(연결 막힘) 어느 화면이든 바로 덮는다: store가 $conn을 받아 바뀜을 알린다', () => {
  const before = ms.getMobile().v;
  api.emit('$conn', { phase: 'blocked' });
  assert.equal(ms.getMobile().phase, 'blocked');
  assert.ok(ms.getMobile().v > before, '바뀜을 알린다(세션 화면에서도 다시 그린다)');
  api.emit('$conn', { phase: 'open' });
  assert.equal(ms.getMobile().phase, 'open', '다시 허용하면 덮개를 걷는다');
  const app = read('../src/renderer/MobileApp.jsx');
  assert.match(app, /useMobile\(\(m\) => m\.phase\)/, '뿌리가 연결 단계를 구독한다');
  assert.doesNotMatch(app, /api\.conn && api\.conn\.phase === 'blocked' &&/, '구독 없이 api.conn을 읽지 않는다');
});

test('창 08: 미루기 성공은 최신 카드 목록에서 그 카드를 미룸으로 바꾸고, 다른 동작도 동시 추가분을 지우지 않는다', () => {
  const c1 = { id: 81, kind: 'decide', sessionId: 's', name: 'n', question: 'q', options: [], deferred: false };
  const c2 = { id: 82, kind: 'decide', sessionId: 's', name: 'n', question: 'q2', options: [], deferred: false };
  api.emit('phone.cards', { cards: [c1, c2] });
  // 판은 changed()를 먼저 보낸 뒤 응답한다: 이벤트(미룬 카드) → 응답
  api.emit('phone.cards', { cards: [{ ...c1, deferred: true, wakeAt: 9 }, c2] });
  ms.cardActed(81, 'decision.snooze', { until: 9 });
  const after = ms.getMobile().cards;
  assert.equal(after.length, 2, '미룬 카드가 나중 목록에 남는다');
  assert.equal(after.find((d) => d.id === 81).deferred, true);
  const c3 = { id: 83, kind: 'do', sessionId: 's', name: 'n', question: 'q3', options: [] };
  api.emit('phone.cards', { cards: [...after, c3] }); // 누른 뒤 새 카드가 왔다
  ms.cardActed(82, 'decision.answer', {});
  assert.deepEqual(ms.getMobile().cards.map((d) => d.id), [81, 83]);
  assert.doesNotMatch(read('../src/renderer/MobileApp.jsx'), /setCardsLocal\(cards\.filter/, '누른 때의 배열로 덮지 않는다');
});

test('"내 대화"의 옆 대화는 떠나도 붙어 있다: 돌아와 start를 부르면 다시 읽는다(안 읽으면 터미널 질문의 보기와 칸이 뜨지 않는다)', async () => {
  const { detailFetcher } = await import('../src/renderer/lib/mobile-deliveries.js'); let n = 0; const f = detailFetcher(() => n++, { gap: 0 });
  f.now(); f.stop(); f.now(); assert.equal(n, 1); f.start(); f.now(); assert.equal(n, 2);
  assert.match(read('../src/renderer/MobileTalks.jsx'), /fetcher\.start\(\); say\(true\); fetcher\.now\(\)/);
});

test('창 09: 키 뒤에 건 지연 조회는 화면을 떠나면 모두 취소된다', async (t) => {
  const { detailFetcher } = await import('../src/renderer/lib/mobile-deliveries.js');
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 100000 });
  const runs = [];
  const f = detailFetcher(() => runs.push(Date.now()), { gap: 1200 });
  f.now(); assert.equal(runs.length, 1);
  f.after(700); // Esc 뒤 700ms
  f.stop(); // B로 바꿨다
  t.mock.timers.tick(5000);
  assert.equal(runs.length, 1, '떠난 화면이 phone.session을 다시 보내지 않는다');
  f.now(); assert.equal(runs.length, 1, '멈춘 뒤에는 시작하지 않는다');
  assert.doesNotMatch(read('../src/renderer/MobileSession.jsx'), /setTimeout\(fetchDetail/, '정리되지 않는 맨 setTimeout이 없다');
});

test('창 07: 열린 연결에서 구독이 실패하면 같은 연결에서 다시 구독하고, 성공할 때 $open을 알린다', async (t) => {
  const API_URL = new URL('../src/renderer/api.js', import.meta.url).href;
  const { Api } = await import(API_URL + '?sub' + Math.random());
  globalThis.window = { mt: { backend: async () => ({ port: 1, token: 'x' }) } };
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const a = new Api();
  let calls = 0;
  a.subscribe = async () => { calls++; if (calls === 1) throw Object.assign(new Error('boom'), { code: 'internal' }); return { phone: true, ok: calls }; };
  const opened = []; const fails = [];
  a.on('$open', (r) => opened.push(r)); a.on('$subfail', (e) => fails.push(e));
  FakeWS.made = [];
  await a.connect();
  const ws = FakeWS.made.at(-1); ws.readyState = 1; await ws.onopen(); await tick();
  assert.equal(calls, 1); assert.equal(opened.length, 0); assert.equal(fails.length, 1, '실패를 알린다');
  assert.notEqual(a.status, 'open', '구독이 실패한 연결을 연결됨으로 두지 않는다');
  for (let i = 0; i < 20 && !opened.length; i++) { t.mock.timers.tick(1000); await tick(); await tick(); }
  assert.equal(calls, 2, '다시 구독했다');
  assert.equal(opened.length, 1); assert.equal(a.status, 'open');
  for (let i = 0; i < 30; i++) { t.mock.timers.tick(1000); await tick(); }
  assert.equal(calls, 2, '성공한 뒤에는 더 구독하지 않는다');
  a.gen++; clearInterval(a.pingTimer); clearTimeout(a.openTimer); clearTimeout(a.retryTimer); clearTimeout(a.subTimer);
});

test('창 11: PC 재접속 중(두 목록 조회 사이)에 온 전달 이벤트는 조회 결과 위에 다시 얹는다', async () => {
  const { mergeLoaded } = await import('../src/renderer/lib/delivery-queue.js');
  const recent = [{ deliveryId: 'Q', sessionId: 's', status: 'queued', text: 'hi' }];
  const live = [];
  const events = new Map([['Q', { deliveryId: 'Q', sessionId: 's', status: 'confirmed', _at: 5 }], ['N', { deliveryId: 'N', sessionId: 's', status: 'queued', _at: 6 }], ['X', { deliveryId: 'X', sessionId: 'gone', status: 'queued' }]]);
  const m = mergeLoaded([recent, live], events, (d) => d.sessionId === 's');
  assert.equal(m.get('Q').status, 'confirmed', '이미 받은 완료가 대기로 돌아가지 않는다');
  assert.equal(m.get('Q').text, 'hi', '목록의 글은 남는다');
  assert.equal(m.get('N').status, 'queued', '조회 사이 새로 생긴 전달도 보인다');
  assert.ok(!m.has('X'), '판에 없는 세션 것은 뺀다');
  const store = read('../src/renderer/store.js');
  assert.match(store, /mergeLoaded\(/, 'loadAux가 조회 중 이벤트를 다시 얹는다');
});

test('PC 2: 다른 클라이언트에서 고친 대기 글은 판이 알린 글(d.text)을 이 창의 보낸 글보다 앞세운다', async () => {
  const { textOf } = await import('../src/renderer/lib/delivery-queue.js');
  assert.equal(textOf({ deliveryId: 'd', text: 'PC-revised' }, { d: 'PC-original' }), 'PC-revised');
  assert.equal(textOf({ deliveryId: 'd' }, { d: 'PC-original' }), 'PC-original', '판 글을 아직 모르면 보낸 글');
  assert.equal(textOf({ deliveryId: 'd' }, {}), null);
  for (const f of ['../src/renderer/CommandBar.jsx', '../src/renderer/DeliveryQueue.jsx']) assert.doesNotMatch(read(f), /(sentTexts|texts)\[d\.deliveryId\] \?\? d\.text/, f + ': 보낸 창의 옛 글을 앞세우지 않는다');
});

test('창 01: 빠른 종료 뒤(가볍게 연 부팅)에는 세션 화면을 저절로 열지 않고, 저장한 탭은 그대로 연다', async () => {
  const { startTab, restoreOpen } = await import('../src/renderer/lib/mobile.js');
  for (const k of ['home', 'sessions', 'talks']) assert.equal(startTab(k), k);
  assert.equal(startTab('map'), 'talks', '옛 판이 남긴 맵 탭은 내 대화로');
  for (const k of [null, undefined, '', 'nope']) assert.equal(startTab(k), 'home');
  assert.equal(restoreOpen({ mtMobile: 'S' }, { lite: false }), 'S');
  assert.equal(restoreOpen({ mtMobile: 'S' }, { lite: true }), null);
  assert.equal(restoreOpen(null, {}), null);
  for (const k of ['home', 'sessions', 'talks']) assert.ok(ko.mobile['tab_' + k] && en.mobile['tab_' + k], k);
});

test('창 18: 휴대폰 묶음은 판 store 모듈을 공용 부품(토스트 등) 때문에 읽지만 판 자료는 받지 않는다', () => {
  const store = read('../src/renderer/store.js');
  assert.match(store, /api\.on\('\$open', async \(r\) => \{\r?\n  if \(r && r\.phone\) return;/, '휴대폰 구독 답에는 board.get·전달 목록을 부르지 않는다');
  assert.match(store, /api\.on\('\$open', \(r\) => \{ if \(r && r\.phone\) return; loadPlans\(\); \}\)/);
});
