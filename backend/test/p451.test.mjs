// P451: 원격 기계 AGY 사용량은 이 PC 값과 따로(알약·휴대폰 알약·90% 알림은 이 PC 값만), 펼침의 원격 묶음(usage.get remote), atrium usage 원격 줄
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { UsageBook, remoteViewOf } from '../src/usage.mjs';
import { usageLines } from '../src/usage-text.mjs';
import { phoneUsageOf } from '../src/phone.mjs';
import { Branch } from '../src/branch.mjs';

const NOW = Date.UTC(2026, 11, 6, 3, 0, 0);
function memStore() { const m = new Map(); return { getMeta: (k) => (m.has(k) ? JSON.parse(m.get(k)) : null), setMeta: (k, v) => m.set(k, JSON.stringify(v)) }; }
const MAIN = { dir: path.join(os.homedir(), '.claude'), base: null, oauth: null, api: false };
// 가짜 AGY 상태 줄 입력(1.5.10 꼴): Gemini 5시간·주간과 3p·모델별 세부 묶음
const agyInput = (used5, usedW) => ({ plan_tier: 'Pro', quota: { 'gemini-5h': { remaining_fraction: 1 - used5 / 100, reset_in_seconds: 3600 }, 'gemini-weekly': { remaining_fraction: 1 - usedW / 100, reset_in_seconds: 86400 }, '3p-5h': { remaining_fraction: 0.01, reset_in_seconds: 3600 }, 'gemini-argon-wtu-weekly': { remaining_fraction: 0.02, reset_in_seconds: 86400 } } });
function bookWith({ machines = () => [{ name: 'box-a', state: 'connected', connected: true }, { name: 'box-b', state: 'offline', connected: false }], store = memStore() } = {}) {
  const sent = [];
  const book = new UsageBook({ store, now: () => NOW, account: MAIN, broadcast: (e, v) => sent.push([e, v]), settings: () => ({ usageAlerts: true }), machines });
  return { book, sent, store };
}

test('P451 불변식: 원격 보고는 이 PC AGY 값(알약·휴대폰 알약이 보는 providers.agy)과 섞이지 않는다', () => {
  const { book } = bookWith();
  book.report('agy', agyInput(20, 30));
  const before = JSON.stringify(book.get().providers.agy);
  const r = book.report('agy', agyInput(70, 80), null, { machine: 'box-a' });
  assert.equal(r.ok, true); assert.equal(r.remote, true);
  assert.equal(JSON.stringify(book.get().providers.agy), before);
  assert.deepEqual(book.get().providers.agy.windows.find((w) => w.id === 'gemini-5h').usedPct, 20);
  // 이 PC 값이 없을 때도 원격 값은 providers.agy가 되지 않는다
  const b2 = bookWith().book;
  b2.report('agy', agyInput(70, 80), null, { machine: 'box-a' });
  assert.equal(b2.get().providers.agy, null);
});

test('P451 불변식: 같은 계정(판 계정과 같은 account)이어도 원격 값은 섞이지 않는다', () => {
  const { book } = bookWith();
  book.report('agy', agyInput(10, 10), MAIN);
  book.report('agy', agyInput(50, 60), MAIN, { machine: 'box-a' });
  assert.equal(book.get().providers.agy.windows.find((w) => w.id === 'gemini-weekly').usedPct, 10);
  const box = book.get().remote.find((m) => m.name === 'box-a');
  assert.equal(box.providers.agy.windows.find((w) => w.id === 'gemini-weekly').usedPct, 60);
});

test('P451 불변식: 원격 값이 90%를 넘어도 이 PC 알림은 울리지 않는다(P452부터 원격 알림은 machine을 실어 따로 울린다)', () => {
  const { book, sent } = bookWith();
  book.report('agy', agyInput(95, 97), null, { machine: 'box-a' });
  const al = () => sent.filter(([e]) => e === 'usage.alert').map(([, a]) => a);
  assert.ok(al().length >= 1 && al().every((a) => a.machine === 'box-a'));
  assert.ok(sent.some(([e]) => e === 'usage.updated'));
  book.report('agy', agyInput(95, 97));
  assert.ok(al().filter((a) => !a.machine).length >= 1); // 이 PC 값은 지금처럼 알린다
});

test('P451: usage.get remote는 등록 기계 순, 값 없는 기계와 끊김을 싣는다. 판 기록(meta usageRemote)에 남는다', () => {
  const { book, store } = bookWith();
  book.report('agy', agyInput(40, 50), null, { machine: 'box-a' });
  const rv = book.get().remote;
  assert.deepEqual(rv.map((m) => [m.name, m.connected, !!m.providers.agy]), [['box-a', true, true], ['box-b', false, false]]);
  assert.equal(rv[0].providers.agy.plan, 'Pro');
  const again = new UsageBook({ store, now: () => NOW, account: MAIN, machines: () => [{ name: 'box-a', state: 'connected', connected: true }] });
  assert.equal(again.get().remote[0].providers.agy.windows.find((w) => w.id === 'gemini-5h').usedPct, 40);
});

test('P451 불변식: 스위치 꺼짐(machines() → null)이면 usage.get에 remote 칸이 없다', () => {
  const { book } = bookWith({ machines: () => null });
  book.report('agy', agyInput(40, 50), null, { machine: 'box-a' });
  assert.equal('remote' in book.get(), false);
  assert.equal('remote' in new UsageBook({ store: memStore(), now: () => NOW }).get(), false); // machines를 주지 않은 옛 호출
  assert.equal(remoteViewOf(null, { 'box-a': {} }), null);
  assert.equal(phoneUsageOf(book.get()).remote, undefined);
  assert.equal(usageLines(book.get(), NOW, 'ko').some((l) => l.includes('원격')), false);
});

test('P451 불변식: 이 PC AGY 값의 꼴은 그대로(받은 창 모두 보관, 3p·모델별 묶음도 값에 남고 거름은 창이 한다)', () => {
  const { book } = bookWith();
  book.report('agy', agyInput(42, 88));
  const e = book.get().providers.agy;
  assert.equal(e.provider, 'agy'); assert.equal(e.source, 'statusline'); assert.equal(e.plan, 'Pro');
  assert.deepEqual(e.windows.map((w) => w.id).sort(), ['3p-5h', 'gemini-5h', 'gemini-argon-wtu-weekly', 'gemini-weekly']);
});

test('P451: 휴대폰 값과 atrium usage 글에 원격 기계가 따로 실린다', () => {
  const { book } = bookWith();
  book.report('agy', agyInput(42, 88), null, { machine: 'box-a' });
  const v = book.get();
  assert.equal(phoneUsageOf(v).remote.length, 2);
  const ko = usageLines(v, NOW, 'ko');
  assert.ok(ko.some((l) => /^ {2}원격 box-a AGY\(Pro\): .*42%.*88%/.test(l)), ko.join('\n'));
  assert.ok(ko.some((l) => l === '  원격 box-b AGY: 아직 값 없음 · 연결 끊김'), ko.join('\n'));
  const en = usageLines(v, NOW, 'en');
  assert.ok(en.some((l) => l.startsWith('  Remote box-a AGY (Pro): ')));
  assert.ok(ko.indexOf(ko.find((l) => l.includes('box-a'))) < ko.findIndex((l) => l.includes('90% 알림'))); // 알림 줄 앞
});

test('P451: 원격 앞문으로 온 usage-report는 그 세션의 기계를 report에 넘긴다(이 PC 세션은 machine null)', () => {
  const calls = [];
  const fake = { units: { stops: { noteCommand() {} } }, b: { sessions: new Map(), usage: { report: (...a) => { calls.push(a); return { ok: true }; } } } };
  const body = { kind: 'agy', input: agyInput(1, 2) };
  Branch.prototype.dispatch.call(fake, 'usage-report', { sessionId: 's1', paneId: 'box-a/7' }, body);
  Branch.prototype.dispatch.call(fake, 'usage-report', { sessionId: 's2', paneId: 'p-12' }, body);
  assert.equal(calls[0][3].machine, 'box-a');
  assert.equal(calls[1][3].machine, null);
});
