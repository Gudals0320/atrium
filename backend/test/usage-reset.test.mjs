// 초기화권(사용자가 쓰는 한도 초기화) 단위 시험: 사용률만 내려가고 정기 리셋 시각은 그대로인 때.
// 옛 버그(2026-12-26 실측): /usage는 주간 2%인데 판은 같은 창에서 줄지 않는 규칙 때문에 정기 리셋까지 78%를 보였고, 그 값을 세션 상태 줄에도 돌려줬다.
// 불변식: 직접 물은 값이 뚜렷이 낮으면 내린다, 반올림 차이로는 내리지 않는다, 쉬는·일하는 세션의 옛 값이 되돌리지 않는다, 새 응답은 올린다, 판을 다시 띄워도 같다
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { UsageBook, mergeWindow, probeDue, RESET_DROP_PCT } from '../src/usage.mjs';
import { claudeProbeUsageOf, codexProbeUsageOf } from '../src/usage-probe.mjs';
import { mergeRateLimits } from '../bin/atrium-statusline.mjs';

const NOW = Date.parse('2026-12-26T08:45:00Z');
const MIN = 60000, H = 60 * MIN;
const WEEK_RESET = Date.parse('2026-12-30T21:00:00Z'); // Dec 31, 6am (Asia/Seoul)
const FIVE_RESET = NOW + 2 * H;
const MAIN = { dir: path.join(os.homedir(), '.claude'), base: null, oauth: null, api: false };
const memStore = () => { const m = new Map(); return { getMeta: (k) => (m.has(k) ? JSON.parse(m.get(k)) : null), setMeta: (k, v) => m.set(k, JSON.stringify(v)) }; };
const flush = () => new Promise((r) => setTimeout(r, 5));
const line = (week, five = null) => ({ rate_limits: { seven_day: { used_percentage: week, resets_at: WEEK_RESET / 1000 }, ...(five != null ? { five_hour: { used_percentage: five, resets_at: FIVE_RESET / 1000 } } : {}) } });
const usageText = (week, five = null) => [...(five != null ? [`Current session: ${five}% used · resets 7:45pm (Asia/Seoul)`] : []), `Current week (all models): ${week}% used · day 2 of 7 · resets Dec 31, 6am (Asia/Seoul)`].join('\n');

function board({ store = memStore(), at = NOW, text = usageText(78), busy = true } = {}) {
  const x = { now: at, text, calls: 0, alerts: [], store };
  x.b = new UsageBook({ store, now: () => x.now, account: MAIN, settings: () => ({}), pollMs: 0, busy: () => busy,
    broadcast: (e, v) => { if (e === 'usage.alert') x.alerts.push([v.window, v.usedPct]); },
    probe: { claude: async () => { x.calls++; return x.text == null ? { why: 'fail' } : claudeProbeUsageOf(x.text, x.now); } } });
  x.say = (session, week, { live = true, five = null } = {}) => x.b.report('claude', line(week, five), MAIN, { live, session });
  x.ask = () => x.b.runProbe('claude', x.b.probe.claude);
  x.win = (id = 'week') => x.b.get().providers.claude.windows.find((w) => w.id === id);
  x.pct = (id) => x.win(id).usedPct;
  return x;
}
// 78%에서 초기화권을 쓰고 판이 /usage 2%를 받은 뒤
async function afterReset(o) { const x = board(o); x.say('work', 78); x.say('idle', 71, { live: false }); x.now += MIN; x.text = usageText(2); await x.ask(); return x; }

test('초기화권: 직접 물은 값이 뚜렷이 낮으면 주간·5시간 모두 내리고, 리셋 시각은 그대로다', async () => {
  const x = board();
  x.say('work', 78, { five: 64 });
  x.now += MIN; x.text = usageText(2, 1); await x.ask();
  assert.deepEqual([x.pct('week'), x.win('week').resetsAt, x.pct('5h'), x.win('5h').resetsAt], [2, WEEK_RESET, 1, FIVE_RESET]);
  // 0%로 되돌린 창의 줄에 리셋 글이 없어도 지금 도는 창의 값이다
  const y = board(); y.say('work', 78, { five: 64 });
  y.now += MIN; y.text = 'Current session: 0% used\n' + usageText(2); await y.ask();
  y.now += MIN; y.say('idle', 78, { five: 64, live: false });
  assert.deepEqual([y.pct('5h'), y.win('5h').resetsAt, y.pct('week')], [0, FIVE_RESET, 2]);
});

test('초기화권: 반올림·지연 차이(5%p 미만)로는 내리지 않는다(옛 2% 흔들림), 상태 줄 값만으로도 내리지 않는다', async () => {
  const x = board(); x.say('work', 78);
  for (const p of [77, 76, 78 - RESET_DROP_PCT + 1]) { x.now += 11 * MIN; x.text = usageText(p); await x.ask(); assert.equal(x.pct(), 78); }
  x.now += 11 * MIN; x.text = usageText(78 - RESET_DROP_PCT); await x.ask();
  assert.equal(x.pct(), 73);
  const a = { id: 'week', usedPct: 78, resetsAt: WEEK_RESET, source: 'statusline', at: NOW };
  assert.equal(mergeWindow(a, { ...a, usedPct: 2, at: NOW + 1 }, NOW + 1, { changed: () => true }).usedPct, 78);
});

test('초기화권: 쉬는 세션과 일하는 세션이 되풀이하는 옛 값은 되돌리지 못하고, 새 응답으로 오른 값은 보인다', async () => {
  const x = await afterReset();
  for (let i = 0; i < 3; i++) { x.now += MIN; x.say('work', 78); x.say('idle', 71, { live: false }); assert.equal(x.pct(), 2); }
  x.now += MIN; x.say('work', 4);
  assert.equal(x.pct(), 4, '일하는 세션의 새 응답');
  x.now += MIN; x.say('idle', 6, { live: false });
  assert.equal(x.pct(), 6, '막 턴을 끝낸 세션의 새 응답');
  x.now += MIN; x.say('work', 4); assert.equal(x.pct(), 6, '그 뒤에도 줄지 않는다');
  x.now += 11 * MIN; x.text = usageText(9); await x.ask(); assert.equal(x.pct(), 9, '탐침이 올린 값');
  x.now += MIN; x.say('old', 78, { live: false }); assert.equal(x.pct(), 9, '처음 보는 쉬는 세션의 옛 값');
});

test('초기화권: 판을 다시 띄워도 옛 값이 돌아오지 않는다. 처음 본 일하는 세션의 높은 값은 받지 않고 한 번 묻는다', async () => {
  const x = await afterReset();
  const y = board({ store: x.store, at: x.now + 5 * MIN, text: usageText(3) });
  assert.equal(y.pct(), 2);
  y.say('idle', 71, { live: false }); await flush();
  assert.deepEqual([y.pct(), y.calls], [2, 0], '쉬는 세션은 물을 까닭이 아니다');
  y.say('work', 78); await flush();
  assert.deepEqual([y.pct(), y.calls], [3, 1], '물은 값으로');
  for (let i = 0; i < 5; i++) { y.now += MIN; y.say('work', 78); y.b.tick(); await flush(); }
  assert.deepEqual([y.pct(), y.calls], [3, 1], '같은 값을 되풀이해도 다시 묻지 않는다');
});

test('초기화권: 늦게 알려진 초기화 전 응답(95 → 96)은 받지 않고 알림도 울리지 않으며, 한 번 물어 가린다', async () => {
  const x = board({ text: usageText(2) });
  x.say('work', 95); x.now += MIN; await x.ask(); assert.equal(x.pct(), 2);
  x.now += 3 * MIN; x.say('work', 96); await flush();
  assert.deepEqual([x.pct(), x.calls, x.alerts], [2, 2, [['week', 95]]]);
  x.now += MIN; x.say('work', 3); assert.equal(x.pct(), 3, '초기화 뒤 응답은 받는다');
});

test('초기화권: 새 창(다음 정기 리셋)에서는 자국이 사라지고 여느 규칙으로 돌아간다', async () => {
  const x = await afterReset();
  assert.ok(x.win().drop);
  x.now = WEEK_RESET + H;
  const next = { rate_limits: { seven_day: { used_percentage: 5, resets_at: WEEK_RESET / 1000 + 7 * 86400 } } };
  x.b.report('claude', next, MAIN, { session: 'fresh' });
  assert.equal(x.pct(), 5); assert.equal(x.win().drop, undefined);
});

test('초기화권 낌새: 세션의 새 응답이 뚜렷이 낮으면 일하는 중이라도 /usage를 묻고, 그 값만으로는 내리지 않는다', async () => {
  const x = board(); x.say('work', 78); await x.ask(); assert.equal(x.calls, 1);
  x.now += MIN; x.say('work', 77); x.say('idle', 40, { live: false }); await flush();
  assert.equal(x.calls, 1, '작은 차이나 쉬는 세션의 옛 값은 까닭이 아니다');
  x.text = usageText(2);
  x.say('work', 2); await flush();
  assert.deepEqual([x.pct(), x.calls], [78, 1], '지난 물음에서 2분이 안 됐다: 값은 그대로');
  x.now += 90000; x.b.tick(); await flush();
  assert.deepEqual([x.pct(), x.calls], [2, 2], '미뤄 둔 물음을 tick이 한다');
  x.now += 3 * MIN; x.say('work', 2); x.b.tick(); await flush();
  assert.equal(x.calls, 2, '풀린 뒤에는 다시 묻지 않는다');
});

test('초기화권 낌새: 판이 막 떠서 쉬는 알림이 먼저 와도, 그 세션이 일하며 같은 낮은 값을 알리면 한 번 묻는다', async () => {
  const x = board(); x.say('work', 78); await x.ask();
  const y = board({ store: x.store, at: NOW + 5 * MIN, text: usageText(2) });
  y.say('work', 2, { live: false }); y.now += MIN; y.say('work', 2, { live: false }); await flush();
  assert.deepEqual([y.pct(), y.calls], [78, 0], '쉬는 동안은 값도 물음도 그대로');
  y.now += MIN; y.say('work', 2); await flush();
  assert.deepEqual([y.pct(), y.calls], [2, 1], '옛 버그: 되풀이한 값이라 묻지 않고 78%에 머물렀다');
  for (let i = 0; i < 5; i++) { y.now += MIN; y.say('work', 2); y.b.tick(); await flush(); }
  assert.equal(y.calls, 1);
});

test('초기화권 낌새: 쉬던 세션의 낮은 값이 정말 옛 값이면 값은 그대로이고 한 번만 묻는다. 그 사이 /usage를 받았으면 묻지 않는다', async () => {
  const x = board(); x.say('work', 78); await x.ask();
  const y = board({ store: x.store, at: NOW + 5 * MIN, text: usageText(78) });
  for (const s of ['a', 'b', 'c']) y.say(s, 40, { live: false });
  y.now += MIN; y.say('a', 40); await flush();
  assert.deepEqual([y.pct(), y.calls], [78, 1]);
  for (let i = 0; i < 5; i++) { y.now += MIN; for (const s of ['a', 'b', 'c']) y.say(s, 40); y.b.tick(); await flush(); }
  assert.deepEqual([y.pct(), y.calls], [78, 1], '다른 세션의 같은 옛 값도 그 물음으로 가려졌다');
});

test('초기화권 낌새: 쉬는 알림이 먼저 온 때에도 2분 간격과 실패 물러섬을 지킨다', async () => {
  const x = board(); x.say('work', 78); await x.ask();
  const y = board({ store: x.store, at: NOW + 30000, text: null });
  y.say('work', 2, { live: false }); y.say('work', 2); await flush();
  assert.deepEqual([y.pct(), y.calls], [78, 0], '지난 물음에서 2분이 안 됐다');
  y.now += 2 * MIN; y.b.tick(); await flush(); assert.equal(y.calls, 1);
  y.text = usageText(2);
  y.now += 29 * MIN; y.b.tick(); await flush(); assert.equal(y.calls, 1, '실패 뒤 30분');
  y.now += 2 * MIN; y.b.tick(); await flush();
  assert.deepEqual([y.pct(), y.calls], [2, 2]);
});

test('초기화권 낌새: 물음이 실패하면 30분 물러섰다가 다시 묻는다', async () => {
  const x = board({ text: null }); x.b.okAt = { claude: NOW - 3 * MIN }; // 6시간 묻기와 섞이지 않게
  x.say('work', 78); x.say('work', 2); await flush();
  assert.equal(x.calls, 1);
  x.text = usageText(2);
  x.now += 29 * MIN; x.b.tick(); await flush(); assert.equal(x.calls, 1);
  x.now += 2 * MIN; x.b.tick(); await flush();
  assert.deepEqual([x.calls, x.pct()], [2, 2]);
  assert.equal(probeDue({ on: false, hint: true, now: NOW, staleMs: 10 * MIN }), false, '직접 묻기를 껐으면 묻지 않는다');
});

test('초기화권: 알약을 펼치면 일하는 세션이 받은 때를 새로 해도 지난 물음 2분 뒤 묻고, 새 값을 보인다', async () => {
  const x = board(); x.say('work', 78); await x.ask();
  x.text = usageText(2);
  x.now += MIN; x.say('work', 78); x.b.refresh(); await flush(); assert.equal(x.calls, 1);
  x.now += 90000; x.say('work', 78); x.b.refresh(); await flush();
  assert.deepEqual([x.calls, x.pct()], [2, 2]);
});

test('초기화권: 90% 알림은 한 창에 한 번이고, 초기화 뒤 다시 넘으면 또 울린다(다시 띄워도 되풀이하지 않는다)', async () => {
  const x = board({ text: usageText(92) });
  x.say('work', 91); x.now += MIN; x.say('work', 92);
  assert.deepEqual(x.alerts, [['week', 91]]);
  x.now += MIN; x.text = usageText(2); await x.ask();
  x.now += MIN; x.say('work', 50); x.say('work', 93); x.say('work', 94);
  assert.deepEqual(x.alerts, [['week', 91], ['week', 93]]);
  const y = board({ store: x.store, at: x.now + MIN, text: usageText(95) }); await y.ask();
  assert.deepEqual([y.pct(), y.alerts], [95, []]);
});

test('초기화권: 세션 상태 줄도 판 값으로 내린다(내린 창만), 여느 창은 세션의 큰 값을 둔다', async () => {
  const x = await afterReset();
  const r = x.say('idle', 71, { live: false });
  assert.deepEqual(r.line.seven_day, { used_percentage: 2, resets_at: WEEK_RESET / 1000, dropped: true });
  const own = line(71).rate_limits;
  assert.deepEqual(mergeRateLimits(own, r.line, x.now), { seven_day: { used_percentage: 2, resets_at: WEEK_RESET / 1000 } });
  assert.equal(mergeRateLimits(own, { seven_day: { used_percentage: 2, resets_at: WEEK_RESET / 1000 } }, x.now), null);
});

// ---------- Codex ----------
const codexAnswer = (o = {}) => ({ rateLimits: { limitId: 'codex', primary: { usedPercent: 0, windowDurationMins: 43200, resetsAt: (NOW + 700 * H) / 1000 }, secondary: null, credits: null, planType: 'free', ...o } });
test('Codex: app-server 답에 없는 창은 빼고(요금제가 바뀐 뒤의 옛 주간 100%), 그보다 먼저 적힌 rollout 줄이 되살리지 못한다', () => {
  let now = NOW;
  const b = new UsageBook({ store: memStore(), now: () => now, account: MAIN, settings: () => ({}), pollMs: 0 });
  const ids = () => b.get().providers.codex.windows.map((w) => [w.id, w.usedPct]);
  const rollout = (at, used) => ({ provider: 'codex', source: 'rollout', at, windows: [{ id: 'week', minutes: 10080, usedPct: used, resetsAt: NOW + 90 * H }], credits: null, plan: 'plus', model: null });
  const put = (r) => { const e = codexProbeUsageOf(r, now); return b.ingest(e, { complete: true, full: e.full === true, force: true }); };
  b.ingest(rollout(NOW - 60 * H, 100));
  put({ rateLimits: { ...codexAnswer().rateLimits, secondary: undefined } });
  assert.deepEqual(ids(), [['month', 0], ['week', 100]], '칸이 빠진 답은 빠짐없는 답이 아니다');
  now += MIN; put(codexAnswer());
  assert.deepEqual(ids(), [['month', 0]]);
  b.ingest(rollout(NOW - 60 * H, 100));
  assert.deepEqual([ids(), b.get().providers.codex.plan], [[['month', 0]], 'free']);
  now += MIN; b.ingest(rollout(now, 1));
  assert.ok(ids().some(([id, p]) => id === 'week' && p === 1), '그 뒤에 적힌 줄의 새 창은 받는다');
  assert.equal(codexProbeUsageOf(codexAnswer({ limitId: 'other' }), NOW).full, undefined);
});
