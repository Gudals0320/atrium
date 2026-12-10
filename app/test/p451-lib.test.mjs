// P451: 사용량 펼침의 원격 묶음(remoteRows), 기계별 남은 양(remainingOn), 알약·휴대폰 알약·알림 글은 이 PC 값만, 설정 창 한국어 "원격"
import test from 'node:test';
import assert from 'node:assert/strict';
import { remoteRows, remainingOn, remainingOf, pillOf, pillLine, repPart, shownWindows } from '../src/renderer/lib/usage.js';
import en from '../src/renderer/locales/en.js';
import ko from '../src/renderer/locales/ko.js';

const NOW = Date.UTC(2026, 11, 6, 3, 0, 0);
const agy = (u5, uw) => ({ provider: 'agy', source: 'statusline', at: NOW - 60000, plan: 'Pro', windows: [
  { id: 'gemini-5h', minutes: 300, usedPct: u5, resetsAt: NOW + 3600000 }, { id: 'gemini-weekly', minutes: 10080, usedPct: uw, resetsAt: NOW + 86400000 },
  { id: '3p-5h', minutes: 300, usedPct: 99, resetsAt: NOW + 3600000 }, { id: 'gemini-argon-wtu-weekly', minutes: 10080, usedPct: 98, resetsAt: NOW + 86400000 } ] });
const view = (o = {}) => ({ providers: { claude: null, codex: null, agy: agy(20, 30) }, alertsOn: true, at: NOW,
  remote: [{ name: 'box-a', state: 'connected', connected: true, providers: { agy: agy(70, 95) } }, { name: 'box-b', state: 'offline', connected: false, providers: { agy: null } }], ...o });

test('P451 불변식: 알약·휴대폰 알약(대표)·남은 양은 원격 묶음이 있어도 이 PC 값만 본다', () => {
  const v = view();
  const local = { ...v }; delete local.remote;
  assert.deepEqual(pillOf(v, NOW), pillOf(local, NOW));
  assert.deepEqual(pillLine(v, NOW), pillLine(local, NOW));
  assert.deepEqual(repPart(v, 'agy', NOW), repPart(local, 'agy', NOW));
  assert.equal(pillOf(v, NOW).parts.find((p) => p.provider === 'agy').pct, 30);
  assert.equal(remainingOf(v, 'agy', NOW).pct, 70);
});

test('P451: 원격 묶음 줄은 기계마다 하나, 창은 이 PC AGY와 같은 거름(Gemini 5시간·주간만), 값 없음과 끊김', () => {
  const rows = remoteRows(view());
  assert.deepEqual(rows.map((r) => [r.name, r.down, !!r.entry]), [['box-a', false, true], ['box-b', true, false]]);
  assert.deepEqual(rows[0].wins.map((w) => [w.id, w.kind]), [['gemini-5h', '5h'], ['gemini-weekly', 'week']]);
  assert.deepEqual(rows[0].wins.map((w) => w.id), shownWindows('agy', agy(1, 1)).map((w) => w.id)); // P214 거름 그대로
  assert.deepEqual(rows[1].wins, []);
});

test('P451 불변식: 스위치 꺼짐(remote 칸 없음)이면 원격 묶음도 기계별 남은 양도 없다', () => {
  const v = view(); delete v.remote;
  assert.deepEqual(remoteRows(v), []);
  assert.deepEqual(remoteRows(null), []);
  assert.equal(remainingOn(v, 'agy', 'box-a', NOW), null);
});

test('P451: 새 세션 창의 남은 양은 기계를 고르면 그 기계 값, 이 PC면 이 PC 값', () => {
  const v = view();
  assert.equal(remainingOn(v, 'agy', null, NOW).pct, 70);
  assert.equal(remainingOn(v, 'agy', 'box-a', NOW).pct, 5);
  assert.equal(remainingOn(v, 'agy', 'box-b', NOW), null);
  assert.equal(remainingOn(v, 'agy', 'nope', NOW), null);
});

test('P451: 설정 창 한국어는 "원격"(영어 그대로), 새 세션 창 오류 글도 "원격"(P452), 두 사전에 p451 열쇠', () => {
  assert.equal(ko.p447.page, '원격'); assert.equal(ko.p447.switchName, '원격');
  for (const k of ['switchHint', 'switchNote', 'switchOn', 'switchOff', 'failed', 'noteAgy']) assert.ok(!ko.p447[k].includes('원격 기계'), k);
  assert.ok(!ko.p447.fail.notLinux.includes('원격 기계'));
  assert.ok(!ko.p447.err.machinesOff.includes('원격 기계'));
  assert.ok(ko.p447.switchHint.includes('설정 › 원격)'));
  assert.ok(ko.p447.err.machineAgyOnly.startsWith('원격에서는')); // P452: 새 세션 창 오류 글도 "원격"(2026-12-06 사람)
  assert.equal(en.p447.page, 'Remote machines'); assert.equal(en.p447.switchName, 'Remote machines');
  for (const L of [en, ko]) { assert.equal(typeof L.p451.remoteHead, 'string'); assert.equal(typeof L.p451.noValue, 'string'); }
  assert.equal(ko.p451.remoteHead, '원격'); assert.equal(ko.p451.noValue, '아직 값 없음');
});
