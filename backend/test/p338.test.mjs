// P338 단위 시험: 설정 › 봇 탭의 읽기 전용 요약(bots.status).
// 2026-12-10: 병합 봇(merger)을 걷었다. 병합 봇 요약·저장소별 병합 설정 읽기·쓰기(merger.configs, merger.config.set)와 merger 설정 칸이 없다는 것을 함께 본다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Store } from '../src/store.mjs';
import { resolveBotSettings, normalizePatch, agentsTable, DEFAULTS } from '../src/settings.mjs';
import * as bots from '../src/bots.mjs';

const { dayStart, tidyToday, botsHandlers } = bots;
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-p338-'));

test('dayStart는 그 날 0시', () => {
  const t = new Date(2026, 10, 23, 15, 30).getTime();
  assert.equal(dayStart(t), new Date(2026, 10, 23).getTime());
});

test('할 일 정리 오늘: 부른 수, 카드, 버린 수, 규칙으로 물러섬', () => {
  const r = tidyToday([{ data: { cards: 2 } }, { data: { cards: 0, dropped: 1 } }, { data: { cards: null, fallback: 'timeout' } }]);
  assert.deepEqual(r, { calls: 3, cards: 2, dropped: 1, fallback: 1 });
});

test('bots.status: 할 일 정리만 요약한다. 옛 합치기 일이 남은 판도 병합 봇 칸·merger API가 없다', async () => {
  const dir = tmp();
  const store = new Store(path.join(dir, 'board.db'));
  const now = Date.now();
  // 걷은 병합 봇의 옛 기록(오늘 닫힌 합치기 일)
  store.insertUnit({ id: 'u1', from: 'a', to: 'm', origin: 'merge', spec: 's', status: 'done', createdAt: now - 1000, closedAt: now - 500, meta: {} });
  store.addEvent('s1', 'decision_tidy', { cards: 2, dropped: 1 }, now - 100);
  store.addEvent('s1', 'decision_tidy', { cards: 1 }, now - 2 * 86400_000);
  const set = { todoTidyMode: 'on', todoTidyPerHour: 30, autoDecisions: true };
  const b = { store, features: { settings: { get: () => set } }, todoTidy: { conf: () => ({ on: true, perHour: 30 }), calls: [now - 10, now - 4000_000], busy: 0 } };
  const h = botsHandlers(b);
  assert.deepEqual(Object.keys(h), ['bots.status']);
  const s = h['bots.status']();
  assert.deepEqual(Object.keys(s).sort(), ['at', 'since', 'todoTidy']);
  assert.equal(s.todoTidy.hour, 1);
  assert.equal(s.todoTidy.state, 'idle');
  assert.equal(s.todoTidy.today.cards, 2);
  assert.equal(s.todoTidy.today.dropped, 1);
  b.todoTidy.conf = () => ({ on: false, perHour: 30 });
  assert.equal(h['bots.status']().todoTidy.state, 'off');
  for (const k of ['mergeToday', 'mergeState', 'patchMergeConfig', 'mergeConfigJson', 'writeMergeConfig']) assert.equal(bots[k], undefined, k);
  store.close();
});

test('봇 런처: 런처 ID가 있으면 하네스·모델·노력이 런처를 따르고 채운 모델·노력이 덮어쓴다(할 일 정리)', () => {
  const ls = { l1: { id: 'l1', harness: 'codex', model: 'gpt-6-astra', effort: 'high' }, l2: { id: 'l2', harness: 'claude', model: '', effort: '' }, pi: { id: 'pi', harness: 'pi', model: 'x', effort: 'low' } };
  const find = (id) => ls[id] || null;
  let r = resolveBotSettings({ ...DEFAULTS, todoTidyLauncher: 'pi', todoTidyModel: '', todoTidyEffort: '' }, find);
  assert.equal(r.todoTidyKind, 'claude', '할 일 정리는 claude·codex만');
  r = resolveBotSettings({ ...DEFAULTS, todoTidyLauncher: 'l2', todoTidyModel: '', todoTidyEffort: '' }, find);
  assert.deepEqual([r.todoTidyKind, r.todoTidyModel, r.todoTidyEffort], ['claude', '', '']);
  assert.deepEqual(resolveBotSettings({ ...DEFAULTS }, find), { ...DEFAULTS }, '런처 ID가 없으면 그대로');
});

test('봇 표와 설정: 할 일 정리 하나, merger 설정 칸은 없다(옛 키는 알 수 없는 설정)', () => {
  assert.deepEqual(normalizePatch({ todoTidyLauncher: '', todoTidyModel: '' }), { todoTidyLauncher: '', todoTidyModel: '' });
  const t = agentsTable();
  assert.deepEqual(t.map((a) => a.id), ['todoTidy']);
  for (const a of t) assert.ok(a.fields.some((f) => f.field === 'launcher'), a.id);
  assert.deepEqual(Object.keys(DEFAULTS).filter((k) => /merger/i.test(k)), []);
  for (const k of ['mergerMode', 'mergerKind', 'mergerModel', 'mergerEffort', 'mergerLauncher', 'mergerPermission']) assert.throws(() => normalizePatch({ [k]: 'x' }), /알 수 없는 설정|unknown/i, k);
});
