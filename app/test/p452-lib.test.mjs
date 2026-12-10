// P452: 원격 기계 90% 알림 글(기계 이름), 펼침 꼬리 글(원격 포함, 설정 › 알림·사용량), 새 세션 창 오류 글 "원격에서는"
import test from 'node:test';
import assert from 'node:assert/strict';
import { alertText, pillOf, remainingOf } from '../src/renderer/lib/usage.js';
import { notifyAllowed } from '../src/renderer/lib/multiclient.js';
import en from '../src/renderer/locales/en.js';
import ko from '../src/renderer/locales/ko.js';

const NOW = Date.UTC(2026, 11, 6, 3, 0, 0);
const get = (L, key) => key.split('.').reduce((o, k) => (o ? o[k] : undefined), L);
const fill = (s, v) => s.replace(/\{(\w+)\}/g, (_, k) => String(v[k]));
const say = (L, x) => fill(get(L, x.key), x.vars);

test('P452: 원격 알림 제목에 기계 이름, 이 PC 알림 제목은 그대로', () => {
  const remote = { key: 'remote|box-a|agy|gemini-5h|1', provider: 'agy', window: 'gemini-5h', usedPct: 92.4, resetsAt: NOW + 3600000, machine: 'box-a' };
  const pc = { ...remote, key: 'agy|gemini-5h|1' }; delete pc.machine;
  assert.equal(say(ko, alertText(remote, NOW).title), '원격 box-a · AGY 사용량 92%');
  assert.equal(say(en, alertText(remote, NOW).title), 'Remote box-a · AGY usage 92%');
  assert.equal(say(ko, alertText(pc, NOW).title), 'AGY 사용량 92%');
  assert.deepEqual(alertText(remote, NOW).window, alertText(pc, NOW).window);
  assert.deepEqual(alertText(remote, NOW).reset, alertText(pc, NOW).reset);
});

test('P452 불변식(P47): 알림은 백엔드가 고른 한 클라이언트만 띄운다', () => {
  assert.equal(notifyAllowed({ me: 'c1', notify: 'c1' }).allowed, true);
  assert.equal(notifyAllowed({ me: 'c2', notify: 'c1' }).allowed, false);
  assert.equal(notifyAllowed(null).allowed, true);
});

test('P452 불변식(P451): 원격 값은 알약·남은 양에 섞이지 않는다', () => {
  const e = (u) => ({ provider: 'agy', at: NOW, windows: [{ id: 'gemini-5h', usedPct: u, resetsAt: NOW + 3600000 }] });
  const v = { providers: { claude: null, codex: null, agy: e(20) }, remote: [{ name: 'box-a', connected: true, providers: { agy: e(97) } }] };
  assert.equal(pillOf(v, NOW).parts[0].pct, 20);
  assert.equal(remainingOf(v, 'agy', NOW).pct, 80);
});

test('P452: 펼침 꼬리 글은 설정 › 알림·사용량을 가리키고, 원격 묶음이 있으면 "원격 포함"', () => {
  assert.ok(ko.usage.alertsOn.includes('설정 › 알림·사용량'));
  assert.ok(ko.usage.alertsOff.includes('설정 › 알림·사용량'));
  assert.ok(en.usage.alertsOn.includes('Settings › Alerts & usage'));
  assert.ok(en.usage.alertsOff.includes('Settings › Alerts & usage'));
  assert.ok(ko.p452.alertsOnRemote.includes('원격 포함') && ko.p452.alertsOnRemote.includes('설정 › 알림·사용량'));
  assert.ok(en.p452.alertsOnRemote.includes('remote included'));
  // 가리키는 이름이 설정 창 쪽 이름과 같다
  assert.ok(ko.usage.alertsOn.includes(`› ${ko.setNav.page.alerts}`) && ko.p452.alertsOnRemote.includes(`› ${ko.setNav.page.alerts}`));
  assert.ok(en.usage.alertsOn.includes(`› ${en.setNav.page.alerts}`) && en.p452.alertsOnRemote.includes(`› ${en.setNav.page.alerts}`));
  for (const L of [en, ko]) for (const k of ['alertTitleRemote', 'alertsOnRemote']) assert.equal(typeof L.p452[k], 'string', k);
  for (const L of [en, ko]) for (const v of ['machine', 'name', 'pct']) assert.ok(L.p452.alertTitleRemote.includes(`{${v}}`));
});

test('P452: 새 세션 창 오류 글 한국어는 "원격에서는", 영어는 그대로', () => {
  for (const k of ['machineAgyOnly', 'machineShellOnly', 'machineNoCommand']) {
    assert.ok(ko.p447.err[k].startsWith('원격에서는 '), k);
    assert.ok(!ko.p447.err[k].includes('원격 기계'), k);
  }
  assert.equal(en.p447.err.machineAgyOnly, 'Only Antigravity sessions run on remote machines');
  assert.equal(en.p447.err.machineShellOnly, 'Shell panes do not run on remote machines');
  assert.equal(en.p447.err.machineNoCommand, 'Command sessions do not run on remote machines');
});
