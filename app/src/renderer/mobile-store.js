// P353: 휴대폰 전용 간소 페이지의 상태. 판 store.js(세션 요약 전부, 판 배치)를 받지 않고 phone.subscribe의 작은 줄만 둔다.
// - 처음: phone.subscribe {} → 줄 모두, 할 일 카드, 워크스페이스 이름. 다시 붙을 때: phone.subscribe { since: rev, boot } → 바뀐 줄만
// - 이벤트: phone.row · phone.gone(줄), phone.cards(할 일), phone.settings(말), delivery(연 세션의 대기 글), usage.updated(P414: 구독 사용량)
// - 실패(판 API, 보내기)는 noteFail로 모은다(P352 휴대폰 자동 기록이 dev에 들어오면 그쪽으로 보낸다)
import { useSyncExternalStore } from 'react';
import { api } from './api.js';
import { setLanguage } from './lib/i18n.js';
import { applyWorkLight } from './lib/work-light.js';
import { applySync, applyRow, applyGone } from './lib/mobile.js';
import { heldCardsOf, withDeferred } from './lib/decisions.js'; // P439. 감사 창 08: withDeferred
import { perfLog } from './perf.js';
import { teleSendFail } from './lib/phone-telemetry.js'; // P352: 보내기·키 보내기 실패는 상황과 함께(API 실패와 화면 오류는 api.js tap과 window가 저절로 남긴다)

import { putEvent, putSnapshot, onResync } from './lib/mobile-deliveries.js'; // 감사 창 10·원격 R2: 연 세션의 대기 글은 활성 목록 답과 그 뒤 이벤트로

const state = { phase: null, loaded: false, rows: new Map(), rev: null, boot: null, cards: [], held: null, heldCards: {}, workspaces: [], groups: [], current: null, me: null, usage: null, deliveries: new Map(), toasts: [], fails: [], v: 0 };
const subs = new Set();
const changed = () => { state.v++; for (const fn of [...subs]) fn(); };
export const getMobile = () => state;
export function useMobile(select) { return useSyncExternalStore((fn) => { subs.add(fn); return () => subs.delete(fn); }, () => select(state)); }

export function mtoast(text, kind = 'info') {
  const t = { id: Math.random().toString(36).slice(2), text, kind };
  state.toasts = [...state.toasts, t].slice(-3); changed();
  setTimeout(() => { state.toasts = state.toasts.filter((x) => x !== t); changed(); }, kind === 'error' ? 7000 : 3500);
}
// 실패 기록(메서드·코드만, 글 없음). 시험이 window.__mtMobile.fails로 읽는다
let failSink = null;
export function setFailSink(fn) { failSink = fn; }
export function noteFail(kind, method, e) {
  const x = { at: Date.now(), kind, method, code: (e && e.code) || 'error' };
  state.fails = [...state.fails, x].slice(-30);
  perfLog('mobile_fail', x);
  try { if (failSink) failSink(x, e); } catch {}
}
// 판 API 부르기(실패를 남긴다). 보내기·키·답(kind send|keys|todo|spawn)은 P352 기록의 send 줄로도
export function call(method, params = {}, { kind = 'api' } = {}) {
  return api.call(method, params).catch((e) => { noteFail(kind, method, e); if (kind !== 'api' && e && e.code !== 'disconnected') teleSendFail(method, e, { steer: !!params.steer }); throw e; });
}

let evN = 0; // 대기 글 이벤트의 차례(세션 상세 답보다 늦게 온 이벤트를 가린다)
function putSync(r) {
  state.deliveries = onResync(state.deliveries, !state.loaded || r.full === true); // 감사 창 10: 전체 동기화면 비우고, 차이만이면 끝난 글만 버린다
  const n = applySync(state.loaded ? { rows: state.rows } : null, r);
  state.rows = n.rows; state.rev = n.rev; state.boot = n.boot;
  if (r.cards) state.cards = r.cards;
  if (r.held !== undefined) state.held = r.held || {}; // P438: 세션별 붙잡힌 답 수
  if (r.held !== undefined || r.heldCards !== undefined) state.heldCards = heldCardsOf(r.heldCards); // P439: 붙잡힌 답 하나하나(홈 위 붙잡힌 답 줄의 되돌리기)
  if (r.workspaces) state.workspaces = r.workspaces;
  if (r.groups) state.groups = r.groups;
  if (r.current !== undefined) state.current = r.current;
  if (r.me) state.me = r.me;
  if (r.usage !== undefined) state.usage = r.usage || null; // P414: 구독 사용량(위쪽 줄 알약)
  if (r.settings && r.settings.language) setLanguage(r.settings.language);
  state.loaded = true;
  changed();
}
// 구독: 처음이면 모두, 다시 붙으면 since 뒤의 차이만
export const phoneSubscribe = () => api.call('phone.subscribe', state.loaded && state.boot ? { since: state.rev, boot: state.boot } : {});
// 움직임(판 설정 workLight, lib/motion.js): 휴대폰 줄에는 없어 열 때 한 번만 읽는다. 읽기 전과 읽지 못할 때는 이 기기의 움직임 줄이기를 따른다
let lit = false;
function readLight() { if (lit) return; lit = true; api.call('settings.get').then((r) => { if (r && r.settings) applyWorkLight(r.settings); else lit = false; }).catch(() => { lit = false; }); }
export function startMobileStore() {
  api.subscribe = phoneSubscribe; applyWorkLight({ workLight: 'system' });
  api.on('$open', (r) => { if (r && r.phone) { putSync(r); readLight(); } });
  api.on('phone.row', (ev) => { const n = applyRow(state, ev); if (n !== state) { state.rows = n.rows; state.rev = n.rev; changed(); } });
  api.on('phone.gone', (ev) => { const n = applyGone(state, ev); state.rows = n.rows; state.rev = n.rev; changed(); });
  api.on('phone.cards', (v) => { state.cards = (v && v.cards) || []; if (v && v.held !== undefined) state.held = v.held || {}; if (v && (v.held !== undefined || v.heldCards !== undefined)) state.heldCards = heldCardsOf(v.heldCards); changed(); }); // P438: held. P439: heldCards
  api.on('phone.workspaces', (v) => { if (!v) return; state.workspaces = v.workspaces || []; state.groups = v.groups || []; changed(); }); // 이름과 그룹("내 대화"의 차례)
  api.on('phone.settings', (v) => { if (v && v.language) setLanguage(v.language); });
  api.on('delivery', (d) => { if (!d || !d.deliveryId) return; state.deliveries = putEvent(state.deliveries, d, ++evN); changed(); });
  api.on('$status', () => changed());
  api.on('$conn', (c) => { const p = (c && c.phase) || null; if (p !== state.phase) { state.phase = p; changed(); } }); // 감사 원격 R4: 원격 받기를 끄면(blocked) 어느 화면이든 바로 덮는다
  api.on('usage.updated', (v) => { if (v && v.providers) { state.usage = v; changed(); } }); // P414
}
// 연 세션의 대기 글: phone.session 답(그 세션의 활성 목록 전부)으로 바꾸고 delivery 이벤트로 고친다. since는 요청을 보낼 때의 deliveryMark()
export const deliveryMark = () => evN;
// 보낸 답의 전달(session.send). 이벤트가 먼저 왔으면 그것이 더 새것이라 그대로 둔다
export function noteSent(d) { if (!d || !d.deliveryId || state.deliveries.has(d.deliveryId)) return; state.deliveries = putEvent(state.deliveries, d, ++evN); changed(); }
export function putSessionDeliveries(sessionId, list, since) { state.deliveries = putSnapshot(state.deliveries, sessionId, list, since, ++evN); changed(); }
// 감사 창 08: 할 일 카드 동작이 성공했다. 누른 때의 배열이 아니라 지금 목록에서 그 카드만 바꾼다(미루기는 나중 목록으로, 나머지는 뺀다)
export function cardActed(id, method, params = {}) {
  state.cards = method === 'decision.snooze' ? withDeferred(state.cards, id, true, params.until ?? null) : state.cards.filter((x) => x.id !== id);
  changed();
}
