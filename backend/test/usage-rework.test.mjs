// usage-rework 단위 시험(불변식): 구독 사용량 읽기 개편.
// 옛 버그: Claude /usage 탐침 값이 합치지 않고 통째로 덮었고, /usage 주간 줄을 못 읽던 때(a530d4cf 전 "· day 5 of 7") 탐침마다 주간 창이 지워졌다가
//   쉬는 세션의 옛 값으로 다시 차서 알약이 2%씩 오르내렸다. 세션이 없으면 Claude는 6시간마다만, AGY는 아예 읽지 않았다. 리셋이 지난 창은 0%로 보였다.
// 지금 규칙: 모든 출처는 ingest 한 길(같은 창 안에서 값이 줄지 않는다. 초기화권은 usage-reset.test.mjs), 탐침은 끝난 창만 닫고 지금 도는 아는 값을 지우지 않는다, 세션이 없어도 판이 직접 묻는다,
//   못 읽으면 값은 두고 까닭(why), 리셋 지난 창은 "모름"
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { UsageBook, usageLines } from '../src/usage.mjs';
import { claudeProbeUsageOf, agyProbeUsageOf, probeAgy, probeEnv, AGY_USAGE_ARGS, AGY_KEY_ENV, commandPlan, pruneAgyLogs } from '../src/usage-probe.mjs';

const NOW = Date.parse('2026-12-21T12:58:00Z');
const MIN = 60000;
const H = 60 * MIN;
const WEEK_RESET = Date.parse('2026-12-23T21:00:00Z'); // Dec 24, 6am (Asia/Seoul)
const MAIN = { dir: path.join(os.homedir(), '.claude'), base: null, oauth: null, api: false };
function memStore() { const m = new Map(); return { getMeta: (k) => (m.has(k) ? JSON.parse(m.get(k)) : null), setMeta: (k, v) => m.set(k, JSON.stringify(v)) }; }
const week = (pct, reset = WEEK_RESET) => ({ rate_limits: { seven_day: { used_percentage: pct, resets_at: reset / 1000 } } });
const flush = () => new Promise((r) => setTimeout(r, 5));
// 실측(2026-12-21, Claude Code, Ultra) /usage 글. 앞 줄 "You are currently using your subscription…"과 기여 줄은 줄인다
const USAGE_OLD_BUG = 'Current week (Fable): 0% used · resets Dec 24, 6am (Asia/Seoul)'; // a530d4cf 전 파서가 본 것(주간 줄을 못 읽음)
const USAGE_NOW = 'Current week (all models): 75% used · day 5 of 7 · resets Dec 24, 6am (Asia/Seoul)\nCurrent week (Fable): 0% used · resets Dec 24, 6am (Asia/Seoul)';
const pctOf = (b, id = 'week') => { const w = b.get().providers.claude.windows.find((x) => x.id === id); return w ? w.usedPct : null; };

function bookWith(probeText, o = {}) {
  let now = NOW;
  const calls = [];
  const b = new UsageBook({ store: memStore(), now: () => now, account: MAIN, settings: () => ({}), pollMs: 0, probe: { claude: async () => { calls.push('claude'); return claudeProbeUsageOf(probeText(), now); } }, ...o });
  return { b, calls, at: (t) => { now = t; }, get now() { return now; } };
}

test('usage-rework 옛 버그 불변식(2% 흔들림): 탐침이 주간 줄을 못 읽어도 주간 창이 지워지지 않고, 쉬는 세션의 옛 값으로 내려가지 않는다', async () => {
  const x = bookWith(() => USAGE_OLD_BUG);
  x.b.report('claude', week(74), MAIN, { live: true }); // 일하는 세션 A
  x.b.report('claude', week(72), MAIN, { live: false }); // 쉬는 세션 B(마지막 응답 때 값)
  assert.equal(pctOf(x.b), 74);
  await x.b.runProbe('claude', x.b.probe.claude);
  assert.equal(pctOf(x.b), 74, '탐침이 week를 못 읽어도 지우지 않는다(전: 사라짐)');
  x.at(NOW + 20000); x.b.report('claude', week(72), MAIN, { live: false });
  assert.equal(pctOf(x.b), 74, '쉬는 세션이 먼저 다시 알려도 내려가지 않는다(전: 72)');
  assert.equal(pctOf(x.b, 'week:Fable'), 0, '탐침이 준 모델별 주간은 남는다');
});

test('usage-rework 출처가 달라도 한 창은 한 값: 탐침이 상태 줄보다 낮아도 알약이 내려가지 않고, 높으면 올라가며 출처·받은 때는 이긴 값의 것', async () => {
  let text = USAGE_NOW.replace('75%', '73%');
  const sent = [];
  const x = bookWith(() => text, { broadcast: (e, v) => { if (e === 'usage.updated') sent.push(v.providers.claude && v.providers.claude.windows.find((w) => w.id === 'week')); } });
  x.b.report('claude', week(74), MAIN);
  await x.b.runProbe('claude', x.b.probe.claude);
  let w = x.b.get().providers.claude.windows.find((y) => y.id === 'week');
  assert.equal(w.usedPct, 74, '탐침 73은 상태 줄 74를 내리지 못한다(전: 덮어써 73)');
  assert.equal(w.source, 'statusline');
  text = USAGE_NOW; // 실측: /usage 75%, 판 세션 상태 줄 74%
  x.at(NOW + 11 * MIN); await x.b.runProbe('claude', x.b.probe.claude);
  w = x.b.get().providers.claude.windows.find((y) => y.id === 'week');
  assert.deepEqual([w.usedPct, w.source, w.at, w.resetsAt], [75, 'probe:claude', NOW + 11 * MIN, WEEK_RESET]);
  x.at(NOW + 12 * MIN); x.b.report('claude', week(74), MAIN, { live: true });
  w = x.b.get().providers.claude.windows.find((y) => y.id === 'week');
  assert.deepEqual([w.usedPct, w.source], [75, 'probe:claude'], '뒤따른 상태 줄 74가 내리지 않고 출처도 그대로');
  const seen = sent.filter(Boolean).map((y) => y.usedPct);
  for (let i = 1; i < seen.length; i++) assert.ok(seen[i] >= seen[i - 1], `알린 값이 줄지 않는다: ${seen.join(',')}`);
});

test('usage-rework Ultra: /usage에 5시간 줄이 없으면 5시간은 "없음", 알약에 오르지 않고, 세션이 준 지금 5시간 창은 지우지 않는다', async () => {
  const x = bookWith(() => USAGE_NOW);
  await x.b.runProbe('claude', x.b.probe.claude);
  const c = x.b.get().providers.claude;
  assert.deepEqual(c.windows.find((w) => w.id === '5h'), { id: '5h', minutes: 300, usedPct: null, resetsAt: null, state: 'none', source: 'probe:claude', at: NOW });
  assert.equal(usageLines(x.b.get(), NOW).join('\n').includes('5시간 없음(이 요금제에 없거나 시작 전)'), true);
  // Max: 세션이 5시간 값을 주는 동안 /usage가 그 줄을 빼먹어도(시작 전 등) 도는 창은 남는다
  const y = bookWith(() => USAGE_NOW);
  y.b.report('claude', { rate_limits: { five_hour: { used_percentage: 30, resets_at: (NOW + 2 * H) / 1000 }, seven_day: { used_percentage: 74, resets_at: WEEK_RESET / 1000 } } }, MAIN);
  await y.b.runProbe('claude', y.b.probe.claude);
  assert.equal(pctOf(y.b, '5h'), 30);
});

test('usage-rework 리셋이 지난 창: 판은 지우지 않고 "리셋됨 · 새 값 모름"으로 둔다(0%가 아니다), 새 창 값이 오면 바뀐다', () => {
  const x = bookWith(() => USAGE_NOW);
  x.b.report('claude', week(74), MAIN);
  x.at(WEEK_RESET + H); x.b.report('claude', week(74), MAIN, { live: false }); // 리셋 전 마지막 응답을 든 쉬는 세션
  assert.equal(pctOf(x.b), 74, '창은 남는다(화면이 "모름"으로 그린다)');
  const t = usageLines(x.b.get(), WEEK_RESET + H).join('\n');
  assert.match(t, /주간 —\(리셋됨, 새 값 모름\)/);
  assert.ok(!/주간 0%/.test(t) && !/주간 74%/.test(t), '0%도 옛 74%도 보이지 않는다');
  x.b.report('claude', week(3, WEEK_RESET + 7 * 24 * H), MAIN);
  assert.equal(pctOf(x.b), 3, '새 창은 낮아도 받는다');
});

test('usage-rework 세션이 하나도 없어도 판이 직접 묻는다(Claude·Codex·AGY 10분), 못 읽으면 값은 두고 까닭만, 다시 읽으면 까닭을 지운다', async () => {
  let now = NOW;
  const calls = [];
  let agyOk = true;
  const agyEntry = () => agyProbeUsageOf(JSON.stringify(AGY_OUT), now).entry;
  const probe = {
    claude: async () => { calls.push('claude'); return claudeProbeUsageOf(USAGE_NOW, now); },
    codex: async () => { calls.push('codex'); return { why: 'missing' }; },
    agy: async () => { calls.push('agy'); return agyOk ? agyEntry() : { why: 'login' }; },
  };
  const store = memStore();
  const b = new UsageBook({ store, now: () => now, account: MAIN, settings: () => ({}), pollMs: 0, probe, busy: () => false });
  b.tick(); await flush();
  assert.deepEqual(calls.sort(), ['agy', 'claude', 'codex']);
  const v = b.get();
  assert.equal(v.providers.agy.windows.find((w) => w.id === 'gemini-5h').usedPct, 30.4);
  assert.deepEqual(v.why, { codex: 'missing' });
  assert.match(usageLines(v, now).join('\n'), /Codex: 모름\(직접 묻기: 명령을 찾지 못함\)/);
  now += 9 * MIN; calls.length = 0; b.tick(); await flush();
  assert.deepEqual(calls, [], '간격 안');
  now += 2 * MIN; agyOk = false; b.tick(); await flush();
  assert.deepEqual(calls.sort(), ['agy', 'claude'], '10분 뒤 다시(실패한 Codex는 30분 물러섬)');
  assert.equal(b.get().why.agy, 'login');
  assert.equal(b.get().providers.agy.windows.find((w) => w.id === 'gemini-5h').usedPct, 30.4, '못 읽어도 마지막 값은 남는다');
  now += 31 * MIN; agyOk = true; calls.length = 0; b.tick(); await flush();
  assert.ok(calls.includes('agy') && calls.includes('codex'));
  assert.equal(b.get().why.agy, undefined, '다시 읽으면 까닭을 지운다');
  assert.equal(typeof JSON.parse(JSON.stringify(store.getMeta('usageProbeOk'))).agy, 'number', '탐침 성공 시각은 판 기록에');
});

// 실측(2026-12-21, agy 1.6.1, Google AI Pro) 꼴. conversation_id·usage 칸은 뺐다
const AGY_OUT = { status: 'SUCCESS', num_turns: 0, command: { name: 'usage', data: { description: 'Within each group, models share a weekly limit and a 5-hour limit.', groups: [
  { name: 'Gemini Models', buckets: [{ id: 'gemini-weekly', window: 'weekly', remaining_fraction: 0.9116164445877075, reset_time: '2026-12-27T01:12:50Z' }, { id: 'gemini-5h', window: '5h', remaining_fraction: 0.6964967250823975, reset_time: '2026-12-21T14:42:51Z' }] },
  { name: 'Claude and GPT models', buckets: [{ id: '3p-weekly', window: 'weekly', remaining_fraction: 0.8650225400924683, reset_time: '2026-12-26T03:24:06Z' }, { id: '3p-5h', window: '5h', remaining_fraction: 1 }] },
] } } };

test('usage-rework agy usage 출력 → 창(사용률 = (1 − 남은 몫)×100, 절대 리셋 시각), 턴이 돌면 버리고, 꼴을 모르면 null', () => {
  const p = agyProbeUsageOf(JSON.stringify(AGY_OUT), NOW);
  assert.equal(p.turns, 0);
  assert.deepEqual(p.entry.windows.map((w) => [w.id, w.minutes, w.usedPct, w.resetsAt && new Date(w.resetsAt).toISOString()]), [
    ['gemini-weekly', 10080, 8.8, '2026-12-27T01:12:50.000Z'], ['gemini-5h', 300, 30.4, '2026-12-21T14:42:51.000Z'],
    ['3p-weekly', 10080, 13.5, '2026-12-26T03:24:06.000Z'], ['3p-5h', 300, 0, null]]);
  assert.equal(p.entry.source, 'probe:agy');
  assert.equal(agyProbeUsageOf('log line\n' + JSON.stringify(AGY_OUT), NOW).entry.windows.length, 4, '여러 줄 가운데 usage 줄');
  assert.equal(agyProbeUsageOf('{"command":{"name":"other"}}', NOW), null);
  assert.equal(agyProbeUsageOf(JSON.stringify({ ...AGY_OUT, num_turns: 2 }), NOW).turns, 2);
});

test('usage-rework AGY 탐침: 격리 HOME, 키 변수 뺌, 공식 명령 인자, 셸 없이. PATH에 없으면 띄우지 않고, 턴이 돌면 버린다', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'atrium-usage-rework-'));
  try {
    let seen = null;
    const run = async (file, args, o) => { seen = { file, args, o }; return { code: 0, out: JSON.stringify(AGY_OUT), err: '' }; };
    const env = probeEnv({ PATH: 'p', GEMINI_API_KEY: 'k', GOOGLE_API_KEY: 'k', GOOGLE_APPLICATION_CREDENTIALS: 'f', AGY_ADC_AUTH: '1', OPENAI_API_KEY: 'k', CODEX_API_KEY: 'k', ATRIUM_PORT: '1', HOME: 'real', USERPROFILE: 'real' });
    for (const k of [...AGY_KEY_ENV, 'OPENAI_API_KEY', 'CODEX_API_KEY', 'ATRIUM_PORT']) assert.ok(!(k in env), k);
    const e = await probeAgy({ home, env, run, which: () => '/x/agy.exe', now: () => NOW });
    assert.equal(e.windows.length, 4);
    assert.deepEqual(seen.args, [...AGY_USAGE_ARGS]); assert.deepEqual([...AGY_USAGE_ARGS], ['usage', '--output-format', 'json']);
    assert.equal(seen.o.env.HOME, home); assert.equal(seen.o.env.USERPROFILE, home); assert.equal(seen.o.cwd, home); assert.equal(seen.o.shell, false);
    assert.deepEqual(await probeAgy({ home, env, run, which: () => null }), { why: 'missing' });
    assert.deepEqual(await probeAgy({ home, env, which: () => 'agy', run: async () => ({ code: 0, out: JSON.stringify({ ...AGY_OUT, num_turns: 1 }) }) }), { why: 'turn' });
    assert.deepEqual(await probeAgy({ home, env, which: () => 'agy', run: async () => ({ code: 1, out: 'Please log in first', err: '' }) }), { why: 'login' });
    // .cmd 감싸개는 셸로(인자는 고정 글뿐), 경로·인자가 붙은 명령은 찾지 않고 그대로
    assert.deepEqual(commandPlan('agy', {}, () => 'C:/npm/agy.cmd'), { file: '"C:/npm/agy.cmd"', shell: true });
    assert.deepEqual(commandPlan('node fake.mjs', {}, () => assert.fail('찾지 않는다')), { file: 'node fake.mjs', shell: false });
    // 격리 HOME의 하루 넘은 로그는 지운다
    const logs = path.join(home, '.gemini', 'antigravity-cli', 'log'); fs.mkdirSync(logs, { recursive: true });
    fs.writeFileSync(path.join(logs, 'old.log'), 'x'); fs.utimesSync(path.join(logs, 'old.log'), new Date(NOW - 2 * 24 * H), new Date(NOW - 2 * 24 * H));
    fs.writeFileSync(path.join(logs, 'new.log'), 'x');
    const crashes = path.join(home, '.gemini', 'antigravity-cli', 'crashes'); fs.mkdirSync(crashes, { recursive: true });
    fs.writeFileSync(path.join(crashes, 'crash_1.log'), ''); fs.utimesSync(path.join(crashes, 'crash_1.log'), new Date(NOW - 2 * 24 * H), new Date(NOW - 2 * 24 * H));
    assert.equal(pruneAgyLogs(home, Date.now()), 2);
    assert.deepEqual(fs.readdirSync(logs), ['new.log']);
    assert.deepEqual(fs.readdirSync(crashes), []);
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});

test('usage-rework AGY: 상태 줄 값(받은 때 + 남은 초, 흔들림)과 탐침(절대 시각)이 같은 창이면 리셋은 탐침 것, 값은 줄지 않는다', async () => {
  let now = NOW;
  const b = new UsageBook({ store: memStore(), now: () => now, account: MAIN, settings: () => ({}), pollMs: 0, probe: { agy: async () => agyProbeUsageOf(JSON.stringify(AGY_OUT), now).entry } });
  await b.runProbe('agy', b.probe.agy);
  const exact = Date.parse('2026-12-21T14:42:51Z');
  now += 30000;
  b.report('agy', { quota: { 'gemini-5h': { remaining_fraction: 0.71, reset_in_seconds: Math.round((exact - now) / 1000) + 7 } } }, null, { live: false });
  const w = b.get().providers.agy.windows.find((x) => x.id === 'gemini-5h');
  assert.deepEqual([w.usedPct, w.resetsAt], [30.4, exact]);
});

test('usage-rework AGY는 같은 창에서 값이 조금 내려가도 탐침 값을 받고(전: 옛 값·옛 받은 때에 멈춤), 쉬는 세션의 옛 값이 다시 올리지 않는다', async () => {
  let now = NOW, week = 0.782, five = 0.766;
  const out = () => ({ num_turns: 0, command: { name: 'usage', data: { groups: [{ buckets: [
    { id: 'gemini-weekly', window: 'weekly', remaining_fraction: week, reset_time: '2026-12-27T01:12:50Z' }, { id: 'gemini-5h', window: '5h', remaining_fraction: five, reset_time: '2026-12-21T14:42:51Z' }] }] } } });
  const b = new UsageBook({ store: memStore(), now: () => now, account: MAIN, settings: () => ({}), pollMs: 0, probe: { agy: async () => agyProbeUsageOf(JSON.stringify(out()), now).entry } });
  const wins = () => b.get().providers.agy.windows.map((w) => [w.id, w.usedPct, w.at]);
  const line = (rf) => ({ quota: { 'gemini-weekly': { remaining_fraction: rf, reset_time: '2026-12-27T01:12:50Z' } } });
  await b.runProbe('agy', b.probe.agy);
  now += 10 * MIN; week = 0.789; five = 0.77;
  await b.runProbe('agy', b.probe.agy);
  assert.deepEqual(wins(), [['gemini-weekly', 21.1, now], ['gemini-5h', 23, now]]);
  const at = now; now += MIN;
  b.report('agy', line(0.782), null, { live: false });
  assert.deepEqual(wins()[0], ['gemini-weekly', 21.1, at], '쉬는 세션의 옛 값');
  b.report('agy', line(0.77), null, { live: true });
  assert.deepEqual(wins()[0], ['gemini-weekly', 23, now], '일하는 세션이 쓴 만큼은 오른다');
});

test('usage-rework AGY: 상태 줄이 0% + 21시간 늦은 리셋 시각을 먼저 또는 나중에 보내도 probe:agy 값이 유지·복구되고, 실제 리셋 뒤에는 새 창으로 전환된다', async () => {
  const realReset = Date.parse('2027-01-06T07:49:32Z');
  const bogusReset = realReset + 21 * H;
  let now = Date.parse('2026-12-31T07:49:32Z');
  const probeOut = () => ({ num_turns: 0, command: { name: 'usage', data: { groups: [{ buckets: [
    { id: 'gemini-weekly', window: 'weekly', remaining_fraction: 0.8924, reset_time: '2027-01-06T07:49:32Z' },
  ] }] } } });
  const bogusLine = (rf = 1) => ({ quota: { 'gemini-weekly': { remaining_fraction: rf, reset_time: new Date(bogusReset).toISOString() } } });
  const makeBook = () => new UsageBook({ store: memStore(), now: () => now, account: MAIN, settings: () => ({}), pollMs: 0, probe: { agy: async () => agyProbeUsageOf(JSON.stringify(probeOut()), now).entry } });
  const winOf = (b) => b.get().providers.agy.windows.find((w) => w.id === 'gemini-weekly');

  // 1) 상태 줄이 0% + 21시간 늦은 리셋을 먼저 보낸 뒤 probe:agy가 도착 → probe:agy로 복구
  const b1 = makeBook();
  b1.report('agy', bogusLine(1), null, { live: true });
  assert.deepEqual([winOf(b1).usedPct, winOf(b1).resetsAt, winOf(b1).source], [0, bogusReset, 'statusline']);
  now += 10 * MIN;
  await b1.runProbe('agy', b1.probe.agy);
  assert.deepEqual([winOf(b1).usedPct, winOf(b1).resetsAt, winOf(b1).source], [10.8, realReset, 'probe:agy'], 'probe:agy가 어긋난 상태 줄 값을 복구한다');

  // 2) probe:agy가 먼저 들어온 뒤 상태 줄이 0% + 21시간 늦은 리셋을 보내도 덮어쓰지 못한다(live·idle 모두)
  now += MIN;
  b1.report('agy', bogusLine(1), null, { live: true });
  assert.deepEqual([winOf(b1).usedPct, winOf(b1).resetsAt, winOf(b1).source], [10.8, realReset, 'probe:agy'], '일하는 세션의 어긋난 상태 줄이 덮지 못한다');
  now += MIN;
  b1.report('agy', bogusLine(0.5), null, { live: false });
  assert.deepEqual([winOf(b1).usedPct, winOf(b1).resetsAt, winOf(b1).source], [10.8, realReset, 'probe:agy'], '쉬는 세션의 어긋난 상태 줄이 덮지 못한다');

  // 2b) probe:agy 뒤 같은 창에서 정상 live 상태 줄로 값이 올라 source가 statusline이 돼도, 어긋난 상태 줄이 다시 덮지 못한다
  now += MIN;
  b1.report('agy', { quota: { 'gemini-weekly': { remaining_fraction: 0.88, reset_time: '2027-01-06T07:49:32Z' } } }, null, { live: true });
  assert.deepEqual([winOf(b1).usedPct, winOf(b1).resetsAt, winOf(b1).source], [12, realReset, 'statusline']);
  now += MIN;
  b1.report('agy', bogusLine(1), null, { live: true });
  assert.deepEqual([winOf(b1).usedPct, winOf(b1).resetsAt, winOf(b1).source], [12, realReset, 'statusline'], '탐침 기준 창은 정상 상태 줄 뒤에도 어긋난 상태 줄에 덮이지 않는다');

  // 3) 실제 리셋 시각이 지난 뒤(prev.resetsAt <= now)에는 새 창으로 정상 전환된다
  now = realReset + MIN;
  const nextReset = realReset + 7 * 24 * H;
  b1.report('agy', { quota: { 'gemini-weekly': { remaining_fraction: 0.98, reset_time: new Date(nextReset).toISOString() } } }, null, { live: true });
  assert.deepEqual([winOf(b1).usedPct, winOf(b1).resetsAt, winOf(b1).source], [2, nextReset, 'statusline'], '실제 리셋 뒤에는 새 창으로 전환된다');
});

test('usage-rework AGY 리셋 직후 probe:agy 0% 뒤 리셋이 5분 넘게 이동한 정상 live 상태 줄(7.7%)은 채택하고, 어긋난 +21h 0%·쉬는 세션은 계속 차단한다', async () => {
  const probeReset = Date.parse('2027-01-02T06:21:52Z');
  const liveReset = Date.parse('2027-01-02T06:27:29Z'); // +5분 37초 > RESET_TOL_MS(5분)
  let now = Date.parse('2027-01-02T01:22:00Z');
  const probeOut = () => ({ num_turns: 0, command: { name: 'usage', data: { groups: [{ buckets: [
    { id: 'gemini-5h', window: '5h', remaining_fraction: 1, reset_time: new Date(probeReset).toISOString() },
  ] }] } } });
  const b = new UsageBook({ store: memStore(), now: () => now, account: MAIN, settings: () => ({}), pollMs: 0, probe: { agy: async () => agyProbeUsageOf(JSON.stringify(probeOut()), now).entry } });
  const win5h = () => b.get().providers.agy.windows.find((w) => w.id === 'gemini-5h');

  // 1) 리셋 직후 probe:agy가 0% 기록
  await b.runProbe('agy', b.probe.agy);
  assert.deepEqual([win5h().usedPct, win5h().resetsAt, win5h().source], [0, probeReset, 'probe:agy']);

  // 2) 쉬는 세션(live: false)의 리셋 이동 값은 채택하지 않는다
  now += 24 * MIN;
  b.report('agy', { quota: { 'gemini-5h': { remaining_fraction: 0.923, reset_time: new Date(liveReset).toISOString() } } }, null, { live: false });
  assert.deepEqual([win5h().usedPct, win5h().resetsAt, win5h().source], [0, probeReset, 'probe:agy'], '쉬는 세션은 probe:agy 창을 덮지 못한다');

  // 3) 일하는 세션(live: true)이 7.7% + 5분 37초 늦은 리셋을 보내면 채택하고 probed: true를 유지한다
  b.report('agy', { quota: { 'gemini-5h': { remaining_fraction: 0.923, reset_time: new Date(liveReset).toISOString() } } }, null, { live: true });
  assert.deepEqual([win5h().usedPct, win5h().resetsAt, win5h().source, win5h().probed], [7.7, liveReset, 'statusline', true], '실제 사용 시작 live 상태 줄 7.7% 채택');

  // 4) 그 뒤 같은 구간 내 합리적 드리프트(+10분) + 사용량 증가(11%)도 채택한다
  now += 5 * MIN;
  const driftReset = liveReset + 10 * MIN;
  b.report('agy', { quota: { 'gemini-5h': { remaining_fraction: 0.89, reset_time: new Date(driftReset).toISOString() } } }, null, { live: true });
  assert.deepEqual([win5h().usedPct, win5h().resetsAt, win5h().probed], [11, driftReset, true], '합리적 리셋 드리프트 내 사용량 증가 채택');

  // 5) 반대로 +21시간 늦은 어긋난 상태 줄(0% 또는 과도한 드리프트 높은 값)은 probed: true 유지 덕분에 계속 차단한다
  now += MIN;
  b.report('agy', { quota: { 'gemini-5h': { remaining_fraction: 1, reset_time: new Date(driftReset + 21 * H).toISOString() } } }, null, { live: true });
  assert.deepEqual([win5h().usedPct, win5h().resetsAt], [11, driftReset], '어긋난 +21h 0% 상태 줄은 계속 차단');
  now += MIN;
  b.report('agy', { quota: { 'gemini-5h': { remaining_fraction: 0.5, reset_time: new Date(driftReset + 21 * H).toISOString() } } }, null, { live: true });
  assert.deepEqual([win5h().usedPct, win5h().resetsAt], [11, driftReset], '30분 초과 드리프트의 비정상 상태 줄은 계속 차단');
});
