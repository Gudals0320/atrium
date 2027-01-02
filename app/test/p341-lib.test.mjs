// P341 창 단위 시험: 폭주 배지 글, 카드 보기 고르기(에이전트 본체면 끄기 대신 재우기 권함), 지금 값, 설정 쪽 자리.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { badgeParts, guardActions, whyParts, liveTop, guardOf, fmtMem, fmtMin } from '../src/renderer/lib/guard.js';
import { navOf, pagesOf, searchItems, rowState, itemOf, PAGE_ICON } from '../src/renderer/lib/settings-nav.js';
import ko from '../src/renderer/locales/ko.js';
import en from '../src/renderer/locales/en.js';

const lookup = (dict) => (k, v = {}) => { const s = k.split('.').reduce((o, p) => (o && typeof o === 'object' ? o[p] : undefined), dict); return typeof s === 'string' ? s.replace(/\{(\w+)\}/g, (m, n) => (n in v ? v[n] : m)) : k; };

test('배지 글: 메모리·증가, 증가가 있으면 메모리는 증가로, 멈춘 세션은 일시정지 하나. P392: 옛 cpu 까닭은 배지에 넣지 않는다', () => {
  assert.deepEqual(badgeParts({ reasons: [{ type: 'cpu', pct: 97, ms: 4 * 60000 }] }), []);
  assert.deepEqual(badgeParts({ reasons: [{ type: 'mem', memMB: 3500 }, { type: 'grow', fromMB: 1000, toMB: 3500, ms: 1 }] }).map((p) => p.key), ['guard.badge.grow']);
  assert.deepEqual(badgeParts({ reasons: [{ type: 'mem', memMB: 3500 }] })[0].vars, { mem: '3.4GB' });
  assert.deepEqual(badgeParts({ paused: { at: 1 }, reasons: [{ type: 'cpu', pct: 1, ms: 1 }] }), [{ key: 'guard.badge.paused', vars: {} }]);
  assert.deepEqual(badgeParts(null), []);
  const t = lookup(ko);
  assert.equal(t('guard.badge.mem', { mem: '3.4GB' }), '메모리 3.4GB');
  assert.equal(lookup(en)('guard.badge.grow', { mem: '3.4GB' }), 'Mem 3.4GB ↑');
});

test('카드 보기: 끄기는 에이전트 본체가 아닐 때만, 일시정지는 도우미가 있을 때만, 멈췄으면 다시 돌리기', () => {
  const card = { guard: { top: { pid: 30, name: 'node.exe', agent: false } } };
  assert.deepEqual(guardActions(card, { canPause: true }), { acts: ['kill', 'pause', 'sleep', 'mute'], recommend: null, bgBlock: false });
  assert.deepEqual(guardActions(card, { canPause: false }).acts, ['kill', 'sleep', 'mute']);
  const agent = { guard: { top: { pid: 10, name: 'claude.exe', agent: true } } };
  assert.deepEqual(guardActions(agent, { canPause: true }), { acts: ['pause', 'sleep', 'mute'], recommend: 'sleep', bgBlock: false });
  assert.deepEqual(guardActions({ guard: { ...card.guard, paused: { at: 1 } } }, { canPause: true }).acts, ['resume', 'sleep']);
  assert.deepEqual(guardActions(card, { canPause: true, sleepable: false }).acts, ['kill', 'pause', 'mute']);
  // 뒤 일만 도는 세션: 재우기 없이 끄기 권함
  assert.deepEqual(guardActions({ guard: { ...card.guard, bgOnly: true } }, { canPause: true }), { acts: ['kill', 'pause', 'mute'], recommend: 'kill', bgBlock: true });
});

test('지금 값: 같은 PID면 표본의 CPU·메모리로', () => {
  const card = { guard: { top: { pid: 30, name: 'node.exe', cpuPct: 10, memMB: 50 } } };
  assert.deepEqual(liveTop(card, { topCpu: { pid: 30, cpuPct: 12, memMB: 60 } }), { pid: 30, name: 'node.exe', cpuPct: 12, memMB: 60 });
  assert.equal(liveTop(card, { topCpu: { pid: 31, cpuPct: 99 } }).cpuPct, 10);
  assert.equal(guardOf({ sessions: [{ sessionId: 'a', guard: { kind: 'heavy' } }] }, 'a').kind, 'heavy');
  assert.equal(guardOf(null, 'a'), null);
});

test('이유 글과 숫자', () => {
  assert.equal(fmtMem(512), '512MB'); assert.equal(fmtMem(2048), '2.0GB'); assert.equal(fmtMem(null), '?');
  assert.equal(fmtMin(10), 1); assert.equal(fmtMin(185000), 3);
  const p = whyParts({ reasons: [{ type: 'grow', fromMB: 1000, toMB: 1500, ms: 600000 }] });
  assert.equal(lookup(ko)(p[0].key, p[0].vars), '메모리가 10분 동안 계속 늘어남 1000MB → 1.5GB');
});

test('설정: 세션 묶음에 자원 쪽(설정 키가 있을 때), 기준값은 폭주 감지의 딸린 칸, 찾기', () => {
  const st = { sleepAfterMin: 30, archiveDays: 14, guardDetect: true, guardLowerPriority: true };
  assert.deepEqual(navOf(st, { launchers: [] }, false).find((g) => g.group === 'session').pages, ['launchers', 'sleep', 'resources', 'recall']);
  assert.equal(pagesOf(navOf({ sleepAfterMin: 30 }, null, false)).includes('resources'), false); // 옛 판
  assert.equal(PAGE_ICON.resources, 'gauge');
  assert.deepEqual(rowState('guardMemGB', { guardDetect: false }), { child: true, dim: true });
  assert.deepEqual(rowState('guardMemGB', { guardDetect: true }), { child: true, dim: false });
  assert.deepEqual(rowState('guardGrowMin', { guardDetect: false }), { child: true, dim: true }); // P392: CPU 칸(guardCpuPct·guardCpuMin·guardBgCpuMin)은 걷었다
  const pages = pagesOf(navOf(st, { launchers: [] }, false));
  assert.equal(searchItems('폭주', lookup(ko), pages)[0].id, 'guardDetect');
  assert.equal(searchItems('priority', lookup(en), pages)[0].id, 'guardLowerPriority');
});

test('사전: en·ko가 같은 열쇠', () => {
  const keys = (o, p = '') => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? keys(v, p + k + '.') : [p + k]));
  assert.deepEqual(keys(ko.guard).sort(), keys(en.guard).sort());
  assert.equal(ko.userTasks.kind.guard, '폭주');
  assert.equal(en.setNav.page.resources, 'Resources');
});

test('heavySlots: 설정 › 자원(resources) 등재·검색·독립 행·입력 계약', () => {
  const item = itemOf('heavySlots');
  assert.deepEqual(item, {
    id: 'heavySlots',
    page: 'resources',
    name: 'guard.set.heavySlotsName',
    hint: 'guard.set.heavySlotsHint',
    note: 'guard.set.heavySlotsNote',
  });
  assert.deepEqual(rowState('heavySlots', { guardDetect: false }), { child: false, dim: false });
  assert.equal(pagesOf(navOf({ heavySlots: 2 }, null, false)).includes('resources'), true);
  const pages = pagesOf(navOf({ guardDetect: true, heavySlots: 2 }, null, false));
  assert.ok(searchItems('무거운', lookup(ko), pages).some((x) => x.id === 'heavySlots'));
  assert.ok(searchItems('슬롯', lookup(ko), pages).some((x) => x.id === 'heavySlots'));
  assert.ok(searchItems('heavy', lookup(ko), pages).some((x) => x.id === 'heavySlots'));
  assert.equal(searchItems('heavy', lookup(en), pages)[0].id, 'heavySlots');
  assert.equal(searchItems('slots', lookup(en), pages)[0].id, 'heavySlots');
  const src = fs.readFileSync(new URL('../src/renderer/Guard.jsx', import.meta.url), 'utf8');
  assert.ok(src.includes('data-field="setting-heavySlots"'));
  assert.ok(src.includes("key: 'heavySlots'"));
  assert.ok(src.includes("e.key === 'Escape'"));
});
