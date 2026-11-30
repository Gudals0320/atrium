// P397: 판 예약 화면(lib/schedules.js)과 로그인 때 켜기(main/login-item.mjs)의 순수 함수.
//   불변식: (1) 예약 표시(배지·⏰14:30·건 쪽 글)는 세션 종류와 상관없이 같은 값에서 나온다. (2) 개발용 판·저장소 창은 로그인 항목 OS API를 부르지 않는다.
//   (3) 켜져 있으면 뜰 때마다 지금 경로로 다시 등록(지워진 옛 exe를 고친다), 끄면 지운다. (4) --tray-start는 창을 열지 않고, 두 번째 실행도 창을 열지 않는다
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { translate } from '../src/renderer/lib/i18n.js';
import { schedClock, schedIn, schedInText, durWords, byKey, byText, repeatText, missedText, badgeOf, metaOf, sortSchedules, ofSession, createParams } from '../src/renderer/lib/schedules.js';
import { installOf, availabilityOf, loginEntry, redirectOf, makeLoginItem, fakeApi, TRAY_START_ARG, LOGIN_NAME } from '../src/main/login-item.mjs';
import ko from '../src/renderer/locales/ko.js';
import en from '../src/renderer/locales/en.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const tk = (k, v) => translate('ko', k, v), te = (k, v) => translate('en', k, v);
const L = (y, mo, d, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();
const H = 3600_000, M = 60_000;

test('P397 다음 때 글: 오늘은 HH:MM, 다른 날은 M/D HH:MM. 남은 때 묶음', () => {
  const now = L(2026, 11, 29, 12, 0);
  assert.equal(schedClock(L(2026, 11, 29, 14, 30), now), '14:30');
  assert.equal(schedClock(L(2026, 11, 30, 9, 5), now), '11/30 09:05');
  assert.equal(schedClock(null, now), '');
  assert.deepEqual(schedIn(10_000), { key: 'sched.inDue', n: 0 });
  assert.deepEqual(schedIn(5 * M), { key: 'sched.inMin', n: 5 });
  assert.deepEqual(schedIn(2 * H), { key: 'sched.inHour', n: 2 });
  assert.deepEqual(schedIn(2.5 * H), { key: 'sched.inHour', n: 2.5 });
  assert.deepEqual(schedIn(26.4 * H), { key: 'sched.inHour', n: 26 }, '48시간 안은 시간');
  assert.deepEqual(schedIn(3 * 24 * H + H), { key: 'sched.inDay', n: 3 });
  assert.equal(schedInText(2 * H, tk), '2시간 뒤');
  assert.equal(schedInText(2 * H, te), 'in 2 h');
  assert.equal(durWords(24 * H, tk), '1일');
  assert.equal(durWords(90 * M, te), '90 min');
});

test('P397 건 쪽 네 가지와 옮겨 실은 예약: 두 사전 모두 글이 있다', () => {
  const cases = [
    [{ by: { kind: 'human', via: 'ui' }, source: 'human' }, 'human', '사람(창)'],
    [{ by: { kind: 'human', via: 'phone' }, source: 'human' }, 'phone', '사람(휴대폰)'],
    [{ by: { kind: 'agent', name: 'w1', sessionId: 's1' }, source: 'agent' }, 'agent', '@w1'],
    [{ by: { kind: 'board', reason: 'sleep_handover' }, source: 'carried' }, 'carried', '잠들기 전 세션 안 예약'],
    [{ by: { kind: 'board' }, source: 'board' }, 'board', '보드'],
  ];
  for (const [v, k, text] of cases) {
    assert.equal(byKey(v), k);
    assert.equal(byText(v, tk), text);
    assert.notEqual(byText(v, te), `sched.by.${k}`, 'en 사전에도 있다');
  }
  assert.equal(byKey({ by: { kind: 'agent' }, source: 'carried' }), 'carried', '옮겨 실은 것은 건 쪽보다 먼저');
});

test('P397 되풀이·놓침 글, 배지·메타(n + 아이콘, 14:30), 열린 예약 정렬', () => {
  assert.equal(repeatText({ everyMs: 24 * H, times: 3 }, tk), '매 1일 · 3번까지');
  assert.equal(repeatText({ cron: '0 9 * * 1' }, te), 'repeats (0 9 * * 1)');
  assert.equal(repeatText({}, tk), '한 번');
  assert.equal(missedText({ missed: 'ask' }, tk), '놓치면 물어봄');
  assert.equal(missedText({}, te), 'if missed: send late');
  const now = L(2026, 11, 29, 12, 0);
  assert.equal(badgeOf(null, now, tk), null);
  assert.equal(badgeOf({ n: 0 }, now, tk), null);
  const b = badgeOf({ n: 2, nextAt: L(2026, 11, 29, 14, 30) }, now, tk);
  assert.equal(b.text, '2'); // P407: ⏰ 이모지 대신 아이콘(icon)
  assert.equal(b.icon, 'clock');
  assert.equal(badgeOf({ n: 1, nextAt: L(2026, 11, 29, 14, 30), repeat: true }, now, tk).icon, 'repeat');
  assert.match(b.tip, /14:30/); assert.match(b.tip, /2\.5시간 뒤|2시간|3시간/);
  assert.equal(metaOf({ n: 1, nextAt: L(2026, 11, 29, 14, 30) }, now), '14:30'); // P407: 아이콘은 SchedMark.jsx
  assert.equal(metaOf({ n: 1, nextAt: L(2026, 11, 30, 7, 40) }, now, tk), '내일 07:40');
  assert.equal(metaOf(null, now), null);
  const list = [{ id: 3, status: 'active', dueAt: 300, target: 'a' }, { id: 1, status: 'done', dueAt: 100, target: 'a' }, { id: 2, status: 'active', dueAt: 200, target: 'b' }, { id: 4, status: 'active', dueAt: 200, target: 'a' }];
  assert.deepEqual(sortSchedules(list).map((v) => v.id), [2, 4, 3]);
  assert.deepEqual(ofSession(list, 'a').map((v) => v.id), [4, 3]);
});

test('P397 불변식: 예약 표시는 세션 종류와 상관없이 같은 값에서 나온다(Claude Code·Codex·AGY·dsh)', () => {
  const now = L(2026, 11, 29, 12, 0);
  const sched = { n: 1, nextAt: L(2026, 11, 29, 16, 0) };
  const outs = ['claude', 'codex', 'agy', 'dsh'].map((kind) => ({ kind, sched }));
  for (const s of outs) { assert.equal(metaOf(s.sched, now), '16:00'); assert.equal(badgeOf(s.sched, now, tk).text, '1'); assert.equal(badgeOf(s.sched, now, tk).icon, 'clock'); }
});

test('P397 대화상자 → schedule.create 인자', () => {
  assert.deepEqual(createParams({ session: 's', text: 'hi', mode: 'in', inText: ' 2h ', repeat: false, missed: 'skip' }), { session: 's', text: 'hi', missed: 'skip', in: '2h' });
  assert.deepEqual(createParams({ session: 's', text: 'hi', mode: 'at', atText: '09:00', repeat: true, every: '1d', times: '3' }), { session: 's', text: 'hi', missed: 'send', at: '09:00', every: '1d', times: 3 });
  assert.deepEqual(createParams({ session: 's', text: 'x', mode: 'in', inText: '1h', repeat: true, every: '1d', times: '' }), { session: 's', text: 'x', missed: 'send', in: '1h', every: '1d' });
});

test('P397 사전: sched·loginStart 열쇠가 두 사전에 같게 있다', () => {
  const keys = (o, p = '') => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? keys(v, p + k + '.') : [p + k]));
  for (const g of ['sched', 'loginStart']) assert.deepEqual(keys(ko[g]).sort(), keys(en[g]).sort(), g);
});

// ---------- 로그인 때 켜기 ----------
const INST = path.join('C:\\inst');
const ROOT = path.join(INST, 'v1.0.0', 'app');
const EXE = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe');
const has = (list) => (f) => list.includes(f);

test('P397 켤 수 있나: real + 설치 꼴만. 개발용 판(dev)·저장소 창(repo)은 안 된다', () => {
  const inst = installOf({ appRoot: ROOT, exists: has([path.join(INST, 'Atrium.cmd'), path.join(INST, 'current.json')]), read: () => ({ current: 'v1.0.0' }) });
  assert.deepEqual({ installed: inst.installed, tag: inst.tag, current: inst.current }, { installed: true, tag: 'v1.0.0', current: 'v1.0.0' });
  const repo = installOf({ appRoot: path.join('C:\\repo', 'app'), exists: () => false });
  assert.equal(repo.installed, false);
  assert.deepEqual(availabilityOf({ profile: 'real', install: inst }), { available: true, reason: null });
  assert.deepEqual(availabilityOf({ profile: 'dev', install: inst }), { available: false, reason: 'dev' });
  assert.deepEqual(availabilityOf({ profile: 'real', install: repo }), { available: false, reason: 'repo' });
  assert.deepEqual(loginEntry({ execPath: EXE, appRoot: ROOT }), { path: EXE, args: [ROOT, TRAY_START_ARG] });
});

test('P397 --tray-start의 버전 고르기: current.json이 다른 버전이면 그 버전 창으로, 없으면 이 버전', () => {
  const inst = { installed: true, dir: INST, tag: 'v1.0.0', current: 'v1.1.0' };
  const nroot = path.join(INST, 'v1.1.0', 'app');
  const nexe = path.join(nroot, 'node_modules', 'electron', 'dist', 'electron.exe');
  assert.deepEqual(redirectOf({ install: inst, exists: has([nexe, path.join(nroot, 'dist', 'index.html')]) }), { exe: nexe, args: [nroot, TRAY_START_ARG], cwd: nroot });
  assert.equal(redirectOf({ install: inst, exists: () => false }), null, '그 버전이 없으면 이 버전으로 뜬다');
  assert.equal(redirectOf({ install: { ...inst, current: 'v1.0.0' }, exists: () => true }), null);
  assert.equal(redirectOf({ install: { installed: false }, exists: () => true }), null);
});

test('P397 불변식: 켤 수 없으면 OS API를 부르지 않는다(개발용 판·저장소 창)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-p397-'));
  let calls = 0;
  const api = { get: () => { calls++; return {}; }, set: () => { calls++; } };
  for (const reason of ['dev', 'repo']) {
    const li = makeLoginItem({ api, availability: { available: false, reason }, entry: loginEntry({ execPath: EXE, appRoot: ROOT }), prefsFile: path.join(dir, 'p.json') });
    assert.deepEqual(li.state(), { available: false, reason, on: false });
    assert.throws(() => li.set(true), (e) => e.code === 'unavailable');
    assert.deepEqual(li.refresh(), { skipped: reason });
  }
  assert.equal(calls, 0);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('P397 불변식: 켜 두면 뜰 때마다 지금 경로로 다시 등록(옛·지워진 exe를 고침), 끄면 항목을 지운다, 꺼져 있으면 건드리지 않는다', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-p397-'));
  const fake = { items: [] };
  const prefsFile = path.join(dir, 'login-item.json');
  const mk = (exe, root) => makeLoginItem({ api: fakeApi(fake), availability: { available: true, reason: null }, entry: loginEntry({ execPath: exe, appRoot: root }), prefsFile });
  // 꺼져 있으면(기본) 뜰 때 아무것도 하지 않는다
  assert.deepEqual(mk(EXE, ROOT).refresh(), { on: false });
  assert.equal(fake.calls || 0, 0);
  assert.equal(mk(EXE, ROOT).state().on, false, '기본 끔');
  // 켬
  const st = mk(EXE, ROOT).set(true);
  assert.equal(st.on, true); assert.equal(st.os.openAtLogin, true);
  assert.deepEqual(fake.items, [{ name: LOGIN_NAME, path: EXE, args: [ROOT, TRAY_START_ARG] }]);
  // 업데이트 뒤 새 버전이 뜸 → 새 경로로 다시 등록(항목은 하나)
  const nroot = path.join(INST, 'v1.1.0', 'app'), nexe = path.join(nroot, 'node_modules', 'electron', 'dist', 'electron.exe');
  assert.deepEqual(mk(nexe, nroot).refresh(), { on: true, registered: nexe });
  assert.deepEqual(fake.items, [{ name: LOGIN_NAME, path: nexe, args: [nroot, TRAY_START_ARG] }]);
  // 끔 → 지운다. 그 뒤 뜰 때 다시 만들지 않는다
  assert.equal(mk(nexe, nroot).set(false).on, false);
  assert.deepEqual(fake.items, []);
  const n = fake.calls; mk(nexe, nroot).refresh(); assert.equal(fake.calls, n);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('P397 불변식(main 소스): --tray-start는 창을 만들지 않고, 두 번째 실행도 창을 열지 않으며, OS API는 loginItem()으로만 닿는다', () => {
  const src = fs.readFileSync(path.join(HERE, '..', 'src', 'main', 'main.mjs'), 'utf8');
  assert.match(src, /if \(TRAY_START\) \{[^\n]*ensureBackend\(\)[^\n]*\}[^\n]*\n\s*else createWindow\(\);/, '트레이 시작이면 창 대신 백엔드');
  assert.match(src, /app\.on\('second-instance', \(_e, argv\) => \{ if \(updating\) return; if \(Array\.isArray\(argv\) && argv\.includes\(TRAY_START_ARG\)\)/);
  assert.equal(src.match(/app\.setLoginItemSettings/g).length, 1);
  assert.equal(src.match(/app\.getLoginItemSettings/g).length, 1);
  assert.match(src, /const gotLock = !redirected && app\.requestSingleInstanceLock\(\);/);
  assert.match(src, /if \(!gotLock\) return;/, '두 번째 실행은 ready에서 바로 돌아간다');
  assert.match(src, /availability: availabilityOf\(\{ profile: cfg\.profile, install: INSTALL, fake: !!fake \}\)/);
});
