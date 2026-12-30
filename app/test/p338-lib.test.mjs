// P338 단위 시험: 설정 창 왼쪽 목록(묶음)·설정 찾기·딸린 칸 흐려짐(lib/settings-nav.js), 봇 카드의 런처·하네스 계약 목록·상태 요약(lib/bots.js). 병합 봇과 그 저장소별 표는 걷었다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { navOf, pagesOf, pageOf, searchItems, rowState, parentOn, ITEMS, NAV, PAGE_ICON } from '../src/renderer/lib/settings-nav.js';
const ICONS_SRC = fs.readFileSync(new URL('../src/renderer/lib/icons.jsx', import.meta.url), 'utf8');
import { botsOf, allowedKinds, launcherPicks, harnessPicks, effectiveOf, botLauncher, pickValue, patchFromLauncher, patchFromHarness, modelChoices, effortChoices, permissionShown, statusOf } from '../src/renderer/lib/bots.js';
import ko from '../src/renderer/locales/ko.js';
import en from '../src/renderer/locales/en.js';

const lookup = (dict) => (k, v = {}) => { const s = k.split('.').reduce((o, p) => (o && typeof o === 'object' ? o[p] : undefined), dict); return typeof s === 'string' ? s.replace(/\{(\w+)\}/g, (m, n) => (n in v ? v[n] : m)) : k; };
const FULL = { sleepAfterMin: 30, archiveDays: 14, usageAlerts: true, usageProbe: true, usageProbeMin: 10, planNotify: 'next', perfTrace: false, todoTidyMode: 'on', updateCheck: true };

test('왼쪽 목록: 주제 묶음과 쪽, 옛 판이면 빠진다', () => {
  const nav = navOf(FULL, { launchers: [] }, true);
  assert.deepEqual(nav.map((g) => g.group), ['basics', 'session', 'automation', 'connect', 'advanced']);
  assert.deepEqual(pagesOf(nav), ['general', 'alerts', 'launchers', 'sleep', 'recall', 'bots', 'devices', 'terminal', 'dev']);
  const old = navOf({ sleepAfterMin: 30 }, null, false);
  assert.deepEqual(pagesOf(old), ['general', 'sleep', 'devices', 'terminal']);
  assert.deepEqual(navOf(null, null, false).map((g) => g.group), ['basics', 'connect']);
  // 모든 쪽이 묶음 머리 아래에 있고(맨 쪽 없음) 쪽마다 있는 아이콘
  for (const g of NAV) assert.ok(g.pages.length >= 1);
  for (const p of NAV.flatMap((g) => g.pages)) assert.ok(new RegExp('\\n  ' + PAGE_ICON[p] + ": '").test(ICONS_SRC), p);
});

test('옛 탭 이름(merger, agents)으로 열면 봇 쪽(병합 봇은 없다)', () => {
  assert.equal(pageOf('merger'), 'bots');
  assert.equal(pageOf('agents'), 'bots');
  assert.equal(pageOf('launchers'), 'launchers');
  assert.equal(pageOf(null), null);
});

test('찾기 칸의 사전 열쇠는 두 사전에 다 있다', () => {
  for (const [name, d] of [['ko', ko], ['en', en]]) {
    const t = lookup(d);
    for (const it of ITEMS) for (const k of [it.name, it.hint, it.note].filter(Boolean)) assert.notEqual(t(k), k, name + ' ' + k);
    for (const k of ['general', 'launchers', 'sleep', 'recall', 'alerts', 'bots', 'devices', 'terminal', 'dev']) { assert.notEqual(t('setNav.page.' + k), 'setNav.page.' + k); assert.notEqual(t('setNav.desc.' + k), 'setNav.desc.' + k); }
    for (const g of NAV) assert.notEqual(t('setNav.group.' + g.group), 'setNav.group.' + g.group);
  }
});

test('찾기: 이름에 든 것이 먼저, 풀이로도 찾고 없는 쪽은 뺀다', () => {
  const t = lookup(ko);
  const pages = pagesOf(navOf(FULL, { launchers: [] }, true));
  const r = searchItems('사용량', t, pages);
  assert.ok(r.length >= 3);
  assert.equal(r[0].at, 'name');
  assert.ok(r.some((x) => x.id === 'usageProbeMin'));
  assert.ok(r.every((x, i) => i === 0 || !(x.at === 'name' && r[i - 1].at === 'text')), '이름 먼저');
  const tray = searchItems('트레이', t, pages);
  assert.equal(tray[0].id, 'tray');
  assert.deepEqual(searchItems('', t, pages), []);
  assert.deepEqual(searchItems('없는낱말xyz', t, pages), []);
  assert.ok(!searchItems('성능', t, ['general']).some((x) => x.page === 'dev'), '보이지 않는 쪽은 뺀다');
  assert.deepEqual(searchItems('merge bot', lookup(en), pages), [], '병합 봇은 찾기에 없다');
  assert.equal(searchItems('to-do tidy', lookup(en), pages)[0].id, 'bot-todoTidy');
  assert.ok(!ITEMS.some((x) => /merge/.test(x.id)));
});

test('딸린 칸: 들여쓰고 부모가 꺼지면 흐리다', () => {
  assert.deepEqual(rowState('usageProbeMin', { usageProbe: true }), { child: true, dim: false });
  assert.deepEqual(rowState('usageProbeMin', { usageProbe: false }), { child: true, dim: true });
  assert.deepEqual(rowState('tray', { tray: false }), { child: false, dim: false });
  assert.equal(parentOn('updateCheck', { updateCheck: false }), false);
  assert.equal(parentOn('bot-todoTidy', { todoTidyMode: 'off' }), false);
  assert.equal(parentOn('bot-todoTidy', { todoTidyMode: 'on' }), true);
  assert.equal(parentOn('nope', {}), true);
});

// ---- 봇 ----
const HARN = [
  { id: 'claude', fields: ['startCommand', 'model', 'effort', 'permissionMode', 'args', 'env'], models: ['haiku', 'sonnet', 'claude-sonnet-5-5'] },
  { id: 'codex', fields: ['startCommand', 'model', 'effort', 'permissionMode', 'args'], models: ['gpt-6-astra'], efforts: ['', 'none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra'] },
  { id: 'dsh', fields: ['startCommand', 'args'], models: [] },
  { id: 'hermes', fields: ['startCommand', 'model', 'effort', 'permissionMode', 'args'], models: [], efforts: ['', 'low', 'medium', 'high'] },
  { id: 'shell', fields: [], models: [] }, { id: 'command', fields: ['command', 'env'], models: [] },
];
const SET = { todoTidyLauncher: '', todoTidyMode: 'on', todoTidyKind: 'claude', todoTidyModel: 'haiku', todoTidyEffort: 'low' };
// 하네스를 정하지 않은 봇(받는 하네스 = 에이전트 하네스 모두)의 런처 규칙을 보는 시험용 표 줄
const GEN = { id: 'gen', dict: 'todoTidy', ready: true, fields: [{ field: 'mode', key: 'genMode', default: 'on', options: ['on', 'off'] }, { field: 'launcher', key: 'genLauncher', default: '' }, { field: 'kind', key: 'genKind', default: 'claude' }, { field: 'model', key: 'genModel', default: 'claude-sonnet-5-5' }, { field: 'effort', key: 'genEffort', default: 'medium' }] };
const GSET = { genMode: 'on', genLauncher: '', genKind: 'claude', genModel: 'claude-sonnet-5-5', genEffort: 'medium' };
const gen = (o = {}) => botsOf([GEN], { ...GSET, ...o })[0];
const LDATA = { favorites: ['l2', 'l1'], harnesses: HARN, launchers: [
  { id: 'l1', name: 'Opus high', harness: 'claude', model: 'claude-opus-5-5', effort: 'high', permissionMode: 'acceptEdits' },
  { id: 'l2', name: 'Sonnet', harness: 'claude', model: 'claude-sonnet-5-5', effort: 'medium', permissionMode: 'manual' },
  { id: 'l3', name: 'Codex', harness: 'codex', model: '', effort: 'ultra', permissionMode: 'auto' },
  { id: 'l4', name: 'sh', harness: 'shell' }, { id: 'l5', name: 'cmd', harness: 'command' }, { id: 'l6', name: 'dsh', harness: 'dsh' },
] };

test('봇 목록과 받는 하네스', () => {
  const bots = botsOf(null, SET);
  assert.deepEqual(bots.map((b) => b.id), ['todoTidy']);
  assert.equal(bots[0].f.launcher.key, 'todoTidyLauncher');
  assert.deepEqual(allowedKinds(bots[0]), ['claude', 'codex', 'agy']);
  assert.equal(allowedKinds(gen()), null);
  assert.deepEqual(botsOf([{ id: 'merge', dict: 'merger', ready: true, fields: [{ field: 'mode', key: 'mergerMode', default: 'ask' }] }], { mergerMode: 'on' }), [], '옛 판이 병합 봇 줄을 주어도 그리지 않는다');
});

test('런처 고르기: 에이전트 런처만, 봇이 받는 하네스만', () => {
  assert.deepEqual(launcherPicks(LDATA, null).map((l) => l.id), ['l2', 'l1', 'l3', 'l6']);
  assert.deepEqual(launcherPicks(LDATA, ['claude', 'codex']).map((l) => l.id), ['l2', 'l1', 'l3']);
  assert.deepEqual(harnessPicks(HARN, ['claude', 'codex']), ['claude', 'codex']);
  assert.ok(!harnessPicks(HARN, null).includes('shell'));
  assert.ok(harnessPicks(HARN, null, 'weird').includes('weird'));
});

test('봇이 런처를 따른다: 런처 ID → 하네스·모델·노력, 채운 모델·노력은 덮어쓰기, 없어진 런처는 옛 값', () => {
  const picks = launcherPicks(LDATA);
  let merge = gen({ genLauncher: 'l1', genModel: '', genEffort: '' });
  assert.equal(botLauncher(merge, picks).id, 'l1');
  assert.deepEqual(effectiveOf(merge, picks), { launcher: picks.find((l) => l.id === 'l1'), kind: 'claude', model: 'claude-opus-5-5', effort: 'high', over: { model: false, effort: false } });
  assert.equal(pickValue(merge, picks), 'l:l1');
  merge = gen({ genLauncher: 'l1', genModel: '', genEffort: 'low' });
  assert.deepEqual([effectiveOf(merge, picks).effort, effectiveOf(merge, picks).over.effort], ['low', true]);
  merge = gen({ genLauncher: 'gone' });
  assert.equal(effectiveOf(merge, picks).launcher, null);
  assert.equal(pickValue(merge, picks), 'h:claude');
  const tidy = botsOf(null, { ...SET, todoTidyLauncher: 'l6' })[0];
  assert.equal(effectiveOf(tidy, launcherPicks(LDATA, ['claude', 'codex'])).launcher, null, '할 일 정리는 dsh 런처를 쓰지 않는다');
});

test('런처를 고르면 ID와 하네스를 쓰고 덮어쓰기를 비운다, 하네스만 고르면 ID를 비운다', () => {
  const merge = gen(), [tidy] = botsOf(null, SET);
  assert.deepEqual(patchFromLauncher(merge, LDATA.launchers[0]), [['genLauncher', 'l1'], ['genKind', 'claude'], ['genModel', ''], ['genEffort', '']]);
  assert.deepEqual(patchFromLauncher(tidy, LDATA.launchers[2]), [['todoTidyLauncher', 'l3'], ['todoTidyKind', 'codex'], ['todoTidyModel', ''], ['todoTidyEffort', '']]);
  assert.deepEqual(patchFromHarness(tidy, 'codex', HARN), [['todoTidyLauncher', ''], ['todoTidyKind', 'codex'], ['todoTidyModel', 'gpt-6-astra']]);
  assert.deepEqual(patchFromHarness(merge, 'dsh', HARN), [['genLauncher', ''], ['genKind', 'dsh']]);
});

test('모델·노력 목록은 하네스 표(계약)가 주고, 받지 않는 칸은 숨긴다', () => {
  assert.deepEqual(modelChoices(HARN, 'claude', 'haiku'), { show: true, list: ['haiku', 'sonnet', 'claude-sonnet-5-5'], free: false });
  assert.deepEqual(modelChoices(HARN, 'claude', 'opus-x').list.slice(-1), ['opus-x']);
  assert.equal(modelChoices(HARN, 'dsh', '').show, false);
  assert.equal(modelChoices(HARN, 'hermes', '').free, true);
  assert.deepEqual(effortChoices(HARN, 'codex').list, ['', 'low', 'medium', 'high', 'xhigh', 'max']);
  assert.deepEqual(effortChoices(HARN, 'hermes').list, ['', 'low', 'medium', 'high']);
  assert.equal(effortChoices(HARN, 'dsh').show, false);
  assert.equal(permissionShown(HARN, 'claude'), true);
  assert.equal(permissionShown(HARN, 'dsh'), false);
});

test('상태 줄: 판 요약 → 상태·오늘 한 것·갈 세션, 요약이 없으면 설정만', () => {
  const st = { todoTidy: { state: 'idle', hour: 30, perHour: 30, today: { cards: 7, dropped: 2, fallback: 0 } } };
  assert.deepEqual(statusOf('merge', { ...st, merge: { state: 'working' } }), { state: 'idle', parts: [], go: null }, '병합 봇 요약은 읽지 않는다');
  const x = statusOf('todoTidy', st);
  assert.equal(x.capped, true);
  assert.deepEqual(x.parts.map((p) => p.vars.n), [30, 7, 2]);
  assert.equal(statusOf('todoTidy', null, {}).state, 'idle');
  const t = lookup(ko);
  for (const p of x.parts) assert.notEqual(t(p.key, p.vars), p.key);
});

test('설정 창: 옛 가로 탭이 아니라 왼쪽 목록과 찾기 칸, 자동 결정 카드는 봇 카드에', () => {
  const src = fs.readFileSync(new URL('../src/renderer/Settings.jsx', import.meta.url), 'utf8');
  assert.ok(src.includes('data-field="settings-search"'));
  assert.ok(src.includes('mt-set-nav'));
  assert.ok(!src.includes('autoDecisions.settingName'));
  const bots = fs.readFileSync(new URL('../src/renderer/Bots.jsx', import.meta.url), 'utf8');
  assert.ok(bots.includes('setting-autoDecisions'));
  assert.ok(!bots.includes('merger.') && !bots.includes('MergeRepos'), '병합 봇 저장소별 표는 걷었다');
});
