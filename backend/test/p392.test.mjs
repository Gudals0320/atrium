// P392 단위 시험: 세션 CPU 알림을 걷고 PC 전체 CPU 100%만 판 카드 한 장으로 알린다(사용자 2026-11-29 "100% 일때만 보고").
// 가짜 표본·가짜 판만 쓴다(실제 CPU를 올리지 않는다).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ResourceGuard, pcStep, pcTopOf, pcCardText, prioWord, PC_RULE, PC_SID, PC_IDLE, MUTE_MS } from '../src/resource-guard.mjs';
import { pcTops, cpuKey } from '../src/resources.mjs';
import { Decisions, isPcCard } from '../src/decisions.mjs';
import { Store } from '../src/store.mjs';
import { Settings, DEFAULTS, normalizePatch } from '../src/settings.mjs';

const STEP = 5_000; // 도우미로 잴 때의 간격

function board() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-p392-'));
  const store = new Store(path.join(dir, 'board.db'));
  const sent = [];
  const b = { store, sessions: new Map([['s1', { sessionId: 's1', name: 'w1', kind: 'claude', paneId: 'p1' }]]), log: () => {}, api: { broadcast: (ev, data) => sent.push([ev, data]) }, adapter: { processInfo: async () => ({ shell_pid: 10 }) } };
  b.decisions = new Decisions(b, null, {});
  return { b, store, sent };
}
const top = [{ pid: 30, created: 3000, name: 'node.exe', cpuPct: 61.2, prio: 13 }, { pid: 77, created: 7000, name: 'other.exe', cpuPct: 20, prio: 8 }];
const trees = new Map([['s1', [{ pid: 10 }, { pid: 30 }]]]);
const snap = (at, pct) => ({ at, cpu: { cores: 8, spanMs: STEP, systemPct: pct, top }, sessions: [{ sessionId: 's1', name: 'w1', state: 'ready', cpuPct: 50, memMB: 200, shellPid: 10, claudePid: 10, kind: 'claude', topCpu: null, topMem: null }] });
const pcOpen = (store) => store.openDecisions(PC_SID).filter((d) => d.kind === 'guard');
function guardOf(b, o = {}) {
  let now = o.t0 || 10_000_000;
  const g = new ResourceGuard(b, { monitor: { trees, last: null }, proc: { available: () => false }, settings: () => o.settings || {}, now: () => now });
  const run = async (n, pct) => { let s = null; for (let i = 0; i < n; i++) { now += STEP; s = snap(now, pct); await g.step(s, { trees }); } return s; };
  return { g, run, at: () => now, set: (t) => { now = t; } };
}

test('기준은 한 곳(PC_RULE): 99% 이상, 60초·표본 3개, 30초 아래면 닫음, 30분 되풀이 안 함', () => {
  assert.deepEqual(PC_RULE, { pct: 99, holdMs: 60_000, minSamples: 3, easeMs: 30_000, quietMs: 30 * 60_000, top: 3 });
  assert.equal(PC_SID, '@pc');
});

test('pcStep: 이어진 100%만 열고, 한 번 튄 것·모르는 값은 끊고, 풀리면 닫고, 닫힌 뒤 조용함', () => {
  let st = PC_IDLE, act, t = 0;
  const go = (pct, span = STEP) => { t += span; ({ st, act } = pcStep(st, { at: t, pct, spanMs: span })); return act; };
  for (let i = 0; i < 11; i++) assert.equal(go(100), null, `hold ${i}`); // 55초는 아직
  assert.equal(go(99.2), 'open'); // 60초. 반올림 오차 정도는 100%
  assert.equal(st.open, true);
  for (let i = 0; i < 20; i++) assert.equal(go(100), null); // 다시 열지 않는다
  for (let i = 0; i < 5; i++) assert.equal(go(80), null); // 25초 아래는 닫지 않는다
  assert.equal(go(100), null); assert.equal(st.below, null); // 다시 100%면 아래 시간을 새로 센다
  for (let i = 0; i < 5; i++) assert.equal(go(80), null);
  assert.equal(go(80), 'close'); // 30초 아래
  assert.equal(st.open, false); assert.equal(st.quietUntil, t + PC_RULE.quietMs);
  for (let i = 0; i < 60; i++) assert.equal(go(100), null); // 30분 안에는 다시 열지 않는다
  t = st.quietUntil; assert.equal(go(100), 'open'); // 지나면(이어지는 중이면) 다시
  let s2 = PC_IDLE; for (let i = 0; i < 100; i++) s2 = pcStep(s2, { at: i * STEP, pct: 98.9, spanMs: STEP }).st;
  assert.equal(s2.open, false); assert.equal(s2.since, null); // 98.9%는 100%가 아니다
  let s4 = PC_IDLE; for (let i = 0; i < 12; i++) s4 = pcStep(s4, { at: i * STEP, pct: i === 6 ? null : 100, spanMs: STEP }).st;
  assert.equal(s4.open, false); // 모르는 값은 이어짐을 끊는다
  const a5 = []; let s5 = PC_IDLE; for (let i = 1; i <= 3; i++) { const r = pcStep(s5, { at: i * 30_000, pct: 100, spanMs: 30_000 }); s5 = r.st; a5.push(r.act); }
  assert.deepEqual(a5, [null, null, 'open']); // 30초 간격(PowerShell 길): 둘째에 60초지만 표본 2개라 아직
});

test('PC 상위 프로세스: 쉬는 프로세스(PID 0)는 빼고 CPU 큰 순, 판 세션 이름을 붙인다', () => {
  const procs = new Map([[0, { pid: 0, name: 'Idle', cpu: 9e9, created: null }], [30, { pid: 30, name: 'node.exe', cpu: 5000, created: 1, prio: 13 }], [77, { pid: 77, name: 'other.exe', cpu: 2000, created: 2, prio: 8 }], [5, { pid: 5, name: 'quiet.exe', cpu: 10, created: 3, prio: 8 }]]);
  const prev = new Map([[cpuKey(procs.get(0)), 0], [cpuKey(procs.get(30)), 1000], [cpuKey(procs.get(77)), 1000], [cpuKey(procs.get(5)), 10]]);
  const t = pcTops(procs, prev, 0, 1, 1, 3);
  assert.deepEqual(t.map((x) => x.pid), [30, 77]);
  assert.equal(t[0].prio, 13);
  assert.deepEqual(pcTops(procs, null, 0, 1, 1), []);
  const tagged = pcTopOf(top, trees, (sid) => (sid === 's1' ? 'w1' : null));
  assert.equal(tagged[0].session, 'w1'); assert.equal(tagged[0].sessionId, 's1');
  assert.equal(tagged[1].session, null);
  assert.equal(prioWord(13), 'high'); assert.equal(prioWord(6, true), '보통 이하');
  const g = { pct: 100, ms: 3 * 60_000, top: tagged };
  assert.match(pcCardText(g, 'en'), /Whole-PC CPU at 100% for 3 min · top processes node\.exe \(PID 30, 61\.2%, high, @w1\), other\.exe \(PID 77, 20%, normal, outside the board\)\. One unit running many threads at a high priority can lower total throughput\./);
  assert.match(pcCardText(g, 'ko'), /PC 전체 CPU 100% · 3분째 .*판 밖.*처리량이 오히려 줄 수 있다/);
});

test('흐름: 세션 CPU만 높으면 배지·카드 없음, PC 100%가 이어지면 카드 한 장, 한 번 튄 것은 없음, 풀리면 닫힘, 되풀이 안 함', async () => {
  const { b, store, sent } = board();
  const { g, run } = guardOf(b);
  let s = await run(2, 100); s = await run(1, 40); // 한 번 튄 것
  assert.equal(pcOpen(store).length, 0); assert.equal(s.pcCpu, undefined);
  assert.equal(s.sessions[0].guard, undefined); // 세션 CPU 50%(코어 넷) → 배지 없음
  s = await run(11, 100); // 55초: 아직(지켜보는 중이면 측정을 당기고 창에 지금 값을 보낸다)
  assert.equal(pcOpen(store).length, 0); assert.ok(s.pcCpu && s.pcCpu.since != null); assert.equal(g.nextDelay(), 10_000);
  s = await run(1, 100);
  const open = pcOpen(store);
  assert.equal(open.length, 1);
  assert.equal(open[0].guard.scope, 'pc'); assert.equal(open[0].name, 'PC');
  assert.equal(open[0].guard.top[0].name, 'node.exe'); assert.equal(open[0].guard.top[0].session, 'w1'); assert.equal(open[0].guard.top[1].session, null);
  assert.equal(s.pcCpu.card, open[0].id);
  assert.equal(store.openDecisions('s1').length, 0); // 세션 카드는 없다
  // 창의 목록(openAll, 휴대폰 목록도 같은 것)에 보인다: '@pc'는 판 세션이 아니지만 빠지지 않는다
  assert.ok(b.decisions.openAll().some((d) => d.id === open[0].id && isPcCard(d)));
  assert.ok(sent.some(([ev, d]) => ev === 'decision.changed' && d.cards.some((c) => c.id === open[0].id)));
  await run(30, 100); assert.equal(pcOpen(store).length, 1); // 계속돼도 한 장
  await run(5, 60); assert.equal(pcOpen(store).length, 1); // 25초 아래 → 그대로
  await run(1, 60); assert.equal(pcOpen(store).length, 0); // 30초 아래 → 판이 닫는다
  assert.equal(store.getDecision(open[0].id).via, 'guard_resolved');
  await run(100, 100); assert.equal(pcOpen(store).length, 0); // 30분 안에는 다시 만들지 않는다
  await run(PC_RULE.quietMs / STEP - 100, 100); // 시계를 건너뛰면 PC 잠듦(SYSTEM_GAP_MS)으로 보이므로 표본을 이어 돈다
  assert.equal(pcOpen(store).length, 1);
  const ev = store.eventsAfter(0, ['resource_alert', 'resource_alert_end']).map((e) => `${e.kind}:${e.data.kind}`);
  assert.deepEqual(ev, ['resource_alert:pc', 'resource_alert_end:pc', 'resource_alert:pc']);
  const r = g.report({ days: 1 });
  assert.equal(r.byType.system_cpu, 2); assert.equal(r.pc.pct, 99);
});

test('흐름: 사람이 30분 묻지 않기 → 닫고 30분 조용함, 다른 동작은 거절. 무시(decision.ignore)도 세션 없이 닫히고 조용함', async () => {
  const { b, store } = board();
  const { g, run, at } = guardOf(b);
  await run(13, 100);
  const c = pcOpen(store)[0];
  await assert.rejects(g.act({ id: c.id, action: 'kill', pid: 30 }), { code: 'bad_request' });
  const r = await g.act({ id: c.id, action: 'mute' });
  assert.equal(r.until, at() + MUTE_MS);
  assert.equal(store.getDecision(c.id).state, 'ignored');
  await run(60, 100); assert.equal(pcOpen(store).length, 0);
  await run(MUTE_MS / STEP - 60, 100); assert.equal(pcOpen(store).length, 1);
  const c2 = pcOpen(store)[0];
  b.decisions.ignore({ id: c2.id });
  await run(60, 100); assert.equal(pcOpen(store).length, 0);
});

test('흐름(고아 정리): 판이 다시 떠도 열린 PC 카드는 고아로 닫지 않고 이어 받다가 풀리면 닫는다. 세션 닫기에 걸리지 않음, 감지 끔이면 닫음', async () => {
  const { b, store } = board();
  const first = guardOf(b);
  await first.run(13, 100);
  const c = pcOpen(store)[0];
  const again = guardOf(b, { t0: first.at() }); // 새 판(같은 기록)
  await again.run(20, 100);
  assert.deepEqual(pcOpen(store).map((d) => d.id), [c.id]); // 그대로, 새 카드 없음
  b.decisions.onClosed({ sessionId: 's1' }); // 판 세션이 닫혀도 남는다
  assert.deepEqual(pcOpen(store).map((d) => d.id), [c.id]);
  await again.run(7, 50); // 풀리면 닫힌다
  assert.equal(pcOpen(store).length, 0);
  const { b: b2, store: st2 } = board();
  const o = { settings: {} };
  const h = guardOf(b2, o);
  await h.run(13, 100); assert.equal(pcOpen(st2).length, 1);
  o.settings.guardDetect = false; await h.run(1, 100);
  assert.equal(pcOpen(st2).length, 0);
});

test('흐름: PC가 잠들었다 깨어나면(측정 사이가 김) 이어짐을 새로 센다', async () => {
  const { b, store } = board();
  const { run, at, set } = guardOf(b);
  await run(10, 100);
  set(at() + 5 * 60_000); await run(1, 100);
  await run(10, 100);
  assert.equal(pcOpen(store).length, 0);
});

test('설정: 걷은 CPU 칸의 옛 저장 값은 오류 없이 보이지 않고, 새로 넣으면 거절한다', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-p392-set-'));
  const store = new Store(path.join(dir, 'board.db'));
  store.setMeta('settings', { guardCpuPct: 50, guardCpuMin: 1, guardBgCpuMin: 3, guardMemGB: 4 });
  const s = new Settings({ store, broadcast: () => {} });
  const v = s.get();
  for (const k of ['guardCpuPct', 'guardCpuMin', 'guardBgCpuMin']) { assert.equal(k in v, false, k); assert.equal(k in DEFAULTS, false, k); assert.equal(k in s.describe(), false, k); assert.throws(() => normalizePatch({ [k]: 5 }), { code: 'bad_request' }); }
  assert.equal(v.guardMemGB, 4);
  assert.equal(s.set({ key: 'guardGrowMin', value: 5 }).guardGrowMin, 5);
  assert.match(s.describe('ko').guardDetect.label, /PC 전체 CPU/);
  assert.doesNotMatch(s.describe('ko').guardInstantX.label, /CPU/);
  assert.match(s.describe().guardDetect.label, /whole PC's CPU/, 'P422: 영어 판은 영어 이름표');
  assert.doesNotMatch(s.describe('en').guardInstantX.label, /CPU/);
});

test('시험 판에서만 PC 기준을 낮출 수 있다(ATRIUM_TEST_PREFIX + ATRIUM_TEST_PC_PCT)', async () => {
  const { testPcRule } = await import('../src/resource-guard.mjs');
  assert.equal(testPcRule({}), PC_RULE);
  assert.equal(testPcRule({ ATRIUM_TEST_PC_PCT: '50' }), PC_RULE); // 실제 판은 낮추지 않는다
  assert.equal(testPcRule({ ATRIUM_TEST_PREFIX: 'x-', ATRIUM_TEST_PC_PCT: '50' }).pct, 50);
  assert.equal(testPcRule({ ATRIUM_TEST_PREFIX: 'x-', ATRIUM_TEST_PC_PCT: 'abc' }), PC_RULE);
});
