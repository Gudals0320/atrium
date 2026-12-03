// P58(원격 강화 S4): 원격 기기가 새로 붙거나 짝을 맺으면(백엔드 remote.connected, PC 창에만 온다) 토스트를 띄우고,
// 창이 숨었거나 초점이 없으면 OS 알림도 띄운다. 창의 실제 상태(보임, 내려 둠, 초점)는 main이 보고 정한다(mt:notify의 ifHidden, lib/remote.js noticeWay).
// 다시 연결을 다시 알리지 않는 판단은 백엔드(remote-log.mjs ConnectWatch)가 한다. 창이 없으면 트레이가 OS 알림을 띄운다(main/tray.mjs).
import { api } from './api.js';
import { toast } from './store.js';
import { t } from './lib/i18n.js';
import { noticeOf } from './lib/remote.js';

export const remoteNotices = []; // 시험이 읽는다

export function startRemoteNotice() {
  // P359: 판 중계기가 멈췄다(다시 켬 | 멈춤). 토스트 한 줄
  api.on('relay.notice', (ev) => { toast(t(ev && ev.kind === 'restarted' ? 'authRelay.noticeRestarted' : 'authRelay.noticeDown'), ev && ev.kind === 'restarted' ? undefined : 'error'); });
  // P444: 고른 키가 보관함에 없어 그 변수 없이 세션을 띄웠다(세션·빠진 이름마다 판이 한 번 보낸다)
  api.on('keys.missing', (ev) => { if (ev && ev.names && ev.names.length) toast(t('p444.keysMissing', { name: ev.name || '', names: ev.names.join(', ') }), 'error'); });
  // P352: 휴대폰 화면에서 처음 보는 오류 종류가 오면 조용한 토스트 한 줄(같은 종류는 백엔드가 다시 보내지 않는다). OS 알림은 띄우지 않는다
  api.on('remote.errorKind', (ev) => {
    const kind = t(`phoneErrors.kind_${ev && ev.k}`);
    const text = t('phoneErrors.newKind', { kind: [kind, ev && ev.m, ev && ev.code].filter(Boolean).join(' ') });
    remoteNotices.push({ at: Date.now(), kind: 'errorKind', text }); if (remoteNotices.length > 50) remoteNotices.shift();
    toast(text);
  });
  api.on('remote.connected', (ev) => {
    const n = noticeOf(ev);
    if (!n) return;
    const text = t(n.key, n.vars);
    const rec = { at: Date.now(), kind: ev.kind, device: ev.device && ev.device.id, text, os: null };
    remoteNotices.push(rec); if (remoteNotices.length > 50) remoteNotices.shift();
    toast(n.detail ? `${text} (${n.detail})` : text);
    if (!window.mt || !window.mt.notify) return;
    window.mt.notify({ sessionId: null, key: `remote|${ev.device && ev.device.id}|${ev.at}`, title: text, body: n.detail || t('remoteNotice.body'), ifHidden: true })
      .then((x) => { rec.os = !!(x && x.shown); rec.result = x; }).catch((e) => { rec.os = false; rec.result = { shown: false, reason: e.message }; });
  });
}
