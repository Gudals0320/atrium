// P452: 원격 기계 AGY에도 90% 알림(이 PC와 같은 길 usage.alert, 설정 usageAlerts). 기계·창·리셋마다 한 번, 판을 다시 켜도 같은 리셋에 두 번 울리지 않는다
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { UsageBook, remoteAlertsOf, remoteAlertKeyOf, alertKeyOf } from '../src/usage.mjs';

const NOW = Date.UTC(2026, 11, 6, 3, 0, 0);
function memStore() { const m = new Map(); return { getMeta: (k) => (m.has(k) ? JSON.parse(m.get(k)) : null), setMeta: (k, v) => m.set(k, JSON.stringify(v)) }; }
const MAIN = { dir: path.join(os.homedir(), '.claude'), base: null, oauth: null, api: false };
// 가짜 AGY 상태 줄 입력: Gemini 5시간·주간과 3p·모델별 세부 묶음(이것들은 늘 99%·98%)
const agyInput = (used5, usedW, r5 = 3600, rW = 86400) => ({ plan_tier: 'Pro', quota: { 'gemini-5h': { remaining_fraction: 1 - used5 / 100, reset_in_seconds: r5 }, 'gemini-weekly': { remaining_fraction: 1 - usedW / 100, reset_in_seconds: rW }, '3p-5h': { remaining_fraction: 0.01, reset_in_seconds: 3600 }, 'gemini-argon-wtu-weekly': { remaining_fraction: 0.02, reset_in_seconds: 86400 } } });
const MACHINES = () => [{ name: 'box-a', state: 'connected', connected: true }, { name: 'box-b', state: 'connected', connected: true }];
function bookWith({ machines = MACHINES, store = memStore(), settings = { usageAlerts: true }, now = () => NOW } = {}) {
  const sent = [];
  const book = new UsageBook({ store, now, account: MAIN, broadcast: (e, v) => sent.push([e, v]), settings: () => settings, machines });
  const alerts = () => sent.filter(([e]) => e === 'usage.alert').map(([, a]) => a);
  return { book, sent, store, alerts };
}

test('P452: 원격 기계 AGY가 90%를 넘으면 그 기계 이름을 실은 usage.alert(Gemini 5시간·주간만)', () => {
  const { book, alerts } = bookWith();
  book.report('agy', agyInput(92, 95), null, { machine: 'box-a' });
  const a = alerts();
  assert.deepEqual(a.map((x) => [x.machine, x.provider, x.window]).sort(), [['box-a', 'agy', 'gemini-5h'], ['box-a', 'agy', 'gemini-weekly']]);
  assert.ok(a.every((x) => x.key.startsWith('remote|box-a|agy|')));
  assert.equal(a.find((x) => x.window === 'gemini-5h').usedPct, 92);
  // 3p·모델별 세부 묶음(99%·98%)은 펼침에 보이지 않으므로 알리지 않는다
  assert.equal(a.some((x) => /3p|argon/.test(x.window)), false);
});

test('P452 불변식: 원격 알림은 기계·창·리셋마다 한 번', () => {
  const { book, alerts } = bookWith();
  book.report('agy', agyInput(92, 50), null, { machine: 'box-a' });
  book.report('agy', agyInput(96, 60), null, { machine: 'box-a' }); // 같은 리셋, 값만 오름
  assert.equal(alerts().length, 1);
  book.report('agy', agyInput(96, 91), null, { machine: 'box-a' }); // 다른 창
  assert.equal(alerts().length, 2);
  book.report('agy', agyInput(93, 40), null, { machine: 'box-b' }); // 다른 기계(같은 Google 계정일 수 있어도 따로)
  assert.equal(alerts().length, 3);
  assert.equal(alerts()[2].machine, 'box-b');
  book.report('agy', agyInput(95, 40, 4 * 3600), null, { machine: 'box-a' }); // 5시간 창이 리셋된 뒤의 새 창
  assert.equal(alerts().length, 4);
  // 같은 기계·창이라도 리셋이 10분 안에서 흔들리면 같은 열쇠(이 PC와 같은 묶음)
  const w = { id: 'gemini-5h', usedPct: 95, resetsAt: NOW + 3600000 };
  assert.equal(remoteAlertKeyOf('box-a', 'agy', w), remoteAlertKeyOf('box-a', 'agy', { ...w, resetsAt: w.resetsAt + 60000 }));
  assert.equal(remoteAlertKeyOf('box-a', 'agy', w), `remote|box-a|${alertKeyOf('agy', w)}`);
});

test('P452 불변식: 판을 다시 켜도(같은 판 기록으로 새 UsageBook) 같은 리셋에 두 번 울리지 않는다', () => {
  const store = memStore();
  const one = bookWith({ store });
  one.book.report('agy', agyInput(92, 95), null, { machine: 'box-a' });
  assert.equal(one.alerts().length, 2);
  assert.ok(Object.keys(store.getMeta('usageAlerted')).some((k) => k.startsWith('remote|box-a|agy|gemini-5h|')));
  const two = bookWith({ store, now: () => NOW + 5 * 60000 });
  two.book.report('agy', agyInput(97, 99, 3600 - 300, 86400 - 300), null, { machine: 'box-a' }); // 5분 뒤, 같은 리셋
  assert.equal(two.alerts().length, 0);
});

test('P452 불변식: usageAlerts를 끄거나 개발자 스위치가 꺼지면(machines() null) 원격 알림이 없다. 등록되지 않은 기계도 없다', () => {
  const off = bookWith({ settings: { usageAlerts: false } });
  off.book.report('agy', agyInput(95, 97), null, { machine: 'box-a' });
  assert.equal(off.alerts().length, 0);
  const sw = bookWith({ machines: () => null });
  sw.book.report('agy', agyInput(95, 97), null, { machine: 'box-a' });
  assert.equal(sw.alerts().length, 0);
  const old = new UsageBook({ store: memStore(), now: () => NOW, account: MAIN, broadcast: () => assert.fail('no machines option → no remote alert'), settings: () => ({}) });
  assert.equal(old.checkAlerts({ provider: 'agy', windows: [{ id: 'gemini-5h', usedPct: 99, resetsAt: NOW + 3600000 }] }, 'box-a').length, 0);
  const gone = bookWith();
  gone.book.report('agy', agyInput(95, 97), null, { machine: 'box-zz' });
  assert.equal(gone.alerts().length, 0);
  // 끈 동안 알린 것으로 적지 않는다(켜고 값이 바뀌면 울린다)
  const later = bookWith({ settings: { usageAlerts: false } });
  later.book.report('agy', agyInput(95, 50), null, { machine: 'box-a' });
  assert.equal(Object.keys(later.store.getMeta('usageAlerted') || {}).length, 0);
});

test('P452 불변식(P451): 이 PC 알림·알약 값은 원격 값과 따로. 같은 계정이어도 둘 다 울린다', () => {
  const { book, alerts } = bookWith();
  book.report('agy', agyInput(20, 30), MAIN); // (이 PC 알림은 받은 창 모두를 본다: 3p·모델별 묶음 99%·98%가 여기서 울린다, P211 그대로)
  const pcBefore = alerts().filter((a) => !a.machine).length;
  book.report('agy', agyInput(95, 97), MAIN, { machine: 'box-a' });
  assert.equal(book.get().providers.agy.windows.find((w) => w.id === 'gemini-5h').usedPct, 20); // 알약이 보는 값 그대로
  assert.equal(alerts().filter((a) => !a.machine).length, pcBefore); // 원격 값으로 이 PC 알림이 울리지 않는다
  book.report('agy', agyInput(95, 97), MAIN); // 이 PC도 같은 값(같은 계정)
  const pc = alerts().filter((a) => !a.machine);
  assert.ok(pc.some((a) => a.window === 'gemini-5h' && a.key === alertKeyOf('agy', { id: 'gemini-5h', resetsAt: NOW + 3600000 })));
  assert.equal(alerts().filter((a) => a.machine === 'box-a').length, 2); // 원격 알림이 이 PC 열쇠를 막지 않았고 그 반대도 아니다
});

test('P452: remoteAlertsOf는 이 PC 열쇠(done)를 보지 않는다', () => {
  const e = { provider: 'agy', windows: [{ id: 'gemini-5h', usedPct: 95, resetsAt: NOW + 3600000 }] };
  const pcKey = alertKeyOf('agy', e.windows[0]);
  assert.equal(remoteAlertsOf('box-a', e, new Set([pcKey]), NOW).length, 1);
  assert.equal(remoteAlertsOf('box-a', e, new Set([`remote|box-a|${pcKey}`]), NOW).length, 0);
  assert.equal(remoteAlertsOf('box-a', e, new Set([`remote|box-b|${pcKey}`]), NOW).length, 1);
  assert.equal(remoteAlertsOf('', e, new Set(), NOW).length, 0);
});
