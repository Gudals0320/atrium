// P414 단위 시험: Claude 요금제(claude auth status --json의 요금제 칸만, 계정 정보는 버림), Claude /usage 주기 탐침(usage-rework: 새 값이 usageProbeMin 동안 없으면, 일해도 6시간),
// 모델별 주간(Fable) 창이 상태 줄 값 뒤에도 남음, atrium usage 글의 요금제, 휴대폰 페이지가 받는 사용량(phone.subscribe·usage.updated)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { UsageBook, usageLines, probeDue, CLAUDE_PROBE_MAX_MS, PLAN_PROBE_MS, PERIODIC_PROBES } from '../src/usage.mjs';
import { claudePlanLabel, claudePlanOf, probeClaudePlan, CLAUDE_PLAN_ARGS, claudeProbeUsageOf, claudeProjectDirName } from '../src/usage-probe.mjs';
import { phoneRoute, phoneUsageOf } from '../src/phone.mjs';

const NOW = Date.parse('2026-12-01T04:20:00Z');
const MIN = 60000;
const HOUR = 60 * MIN;
// 실측(2026-12-01, Claude Code 2.1.333) 꼴. 계정 칸은 가짜 값
const AUTH = { loggedIn: true, authMethod: 'claude.ai', apiProvider: 'firstParty', email: 'someone@example.invalid', orgId: 'org-p414-fake', orgName: 'P414 Fake Org', subscriptionType: 'max', planTier: 'max_20x', storedLoginOrganizationUuid: '00000000-0000-4000-8000-p414fake' };
// 실측 /usage 글: 이번에는 세션(5시간) 줄이 없었다
const USAGE_TEXT = ['You are currently using your subscription to power your Claude Code usage', '', 'Current week (all models): 87% used · resets Dec 3, 6am (Asia/Seoul)', 'Current week (Fable): 81% used · resets Dec 3, 5:59am (Asia/Seoul)', '', "What's contributing to your usage?"].join('\n');
const SECRETS = [AUTH.email, AUTH.orgId, AUTH.orgName, AUTH.storedLoginOrganizationUuid];

test('P414 요금제 이름: max_20x → Max 20x, max_5x → Max 5x, pro → Pro, team·enterprise, 모르는 것은 낱말로, 이상한 글은 버린다', () => {
  assert.equal(claudePlanLabel('max', 'max_20x'), 'Max 20x');
  assert.equal(claudePlanLabel('max', 'max_5x'), 'Max 5x');
  assert.equal(claudePlanLabel('max', null), 'Max');
  assert.equal(claudePlanLabel('pro', 'default_claude_ai'), 'Pro');
  assert.equal(claudePlanLabel('team', null), 'Team');
  assert.equal(claudePlanLabel('enterprise', undefined), 'Enterprise');
  assert.equal(claudePlanLabel('new_plan', null), 'New Plan');
  assert.equal(claudePlanLabel(null, 'max_20x'), 'Max 20x');
  assert.equal(claudePlanLabel('a@b.c', null), null, '메일 꼴 글은 요금제로 받지 않는다');
  assert.equal(claudePlanLabel(null, null), null);
});

test('P414 claude auth status 출력 → 요금제만(메일·조직은 값에 없다). API 키 로그인·로그아웃은 plan null, 읽지 못하면 null', () => {
  const r = claudePlanOf(JSON.stringify(AUTH));
  assert.deepEqual(r, { plan: 'Max 20x' });
  for (const s of SECRETS) assert.ok(!JSON.stringify(r).includes(s));
  assert.deepEqual(claudePlanOf(JSON.stringify({ ...AUTH, authMethod: 'api_key' })), { plan: null });
  assert.deepEqual(claudePlanOf(JSON.stringify({ loggedIn: false })), { plan: null });
  assert.equal(claudePlanOf('not json'), null);
  assert.equal(claudePlanOf('[1]'), null);
});

test('P414 요금제 탐침: claude auth status --json을 판 폴더에서 부르고, 빈 프로젝트 폴더는 치운다. 실패는 null', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-p414-'));
  const projects = fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-p414-proj-'));
  try {
    let seen = null;
    const run = async (file, args, o) => { seen = { file, args, cwd: o.cwd, shell: o.shell }; fs.mkdirSync(path.join(projects, claudeProjectDirName(o.cwd)), { recursive: true }); return { code: 0, out: JSON.stringify(AUTH) }; };
    const r = await probeClaudePlan({ command: 'claude', dir, projectsDir: projects, run });
    assert.deepEqual(r, { plan: 'Max 20x' });
    assert.deepEqual(seen.args, ['auth', 'status', '--json']); assert.deepEqual([...CLAUDE_PLAN_ARGS], seen.args);
    assert.equal(seen.cwd, path.join(dir, 'claude')); assert.equal(seen.shell, false);
    assert.equal(fs.existsSync(path.join(projects, claudeProjectDirName(seen.cwd))), false);
    assert.equal(await probeClaudePlan({ dir, projectsDir: projects, run: async () => ({ code: 1, out: '' }) }), null);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); fs.rmSync(projects, { recursive: true, force: true }); }
});

function book({ settings = {}, data = {}, metaInit = {}, plan = () => ({ plan: 'Max 20x' }), usage = (t) => claudeProbeUsageOf(USAGE_TEXT, t) } = {}) {
  var now = NOW;
  const calls = [];
  const logs = [];
  const meta = { usage: data, ...metaInit };
  const probe = { claude: async () => { calls.push('claude'); return usage(now); }, claudePlan: async () => { calls.push('plan'); return plan(); } };
  const b = new UsageBook({ store: { getMeta: (k) => meta[k] ?? null, setMeta: (k, v) => { meta[k] = v; } }, broadcast: () => {}, settings: () => settings, now: () => now, pollMs: 0, probe, busy: () => true, log: (m) => logs.push(m) });
  return { b, calls, meta, logs, setNow: (t) => { now = t; }, get now() { return now; } };
}
const flush = () => new Promise((r) => setTimeout(r, 5));
const line = (pct5, pctW, at = NOW) => ({ rate_limits: { five_hour: { used_percentage: pct5, resets_at: Math.round((at + 3 * HOUR) / 1000) }, seven_day: { used_percentage: pctW, resets_at: Math.round((at + 40 * HOUR) / 1000) } } });

test('P414 요금제: 뜰 때 한 번, 6시간 안에는 다시 묻지 않고, 실패하면 30분 뒤. 상태 줄 값이 와도 요금제가 남고 판 기록에 저장된다. 원문·계정은 로그에 없다', async () => {
  const x = book();
  x.b.tick(); await flush();
  assert.equal(x.calls.filter((k) => k === 'plan').length, 1);
  x.b.report('claude', line(10, 87));
  assert.equal(x.b.get().providers.claude.plan, 'Max 20x', '상태 줄 값에도 요금제');
  assert.deepEqual(x.meta.usagePlan.claude.plan, 'Max 20x');
  x.setNow(NOW + 5 * HOUR); x.b.tick(); await flush();
  assert.equal(x.calls.filter((k) => k === 'plan').length, 1, '6시간 안');
  x.setNow(NOW + PLAN_PROBE_MS + MIN); x.b.tick(); await flush();
  assert.equal(x.calls.filter((k) => k === 'plan').length, 2, '6시간 뒤');
  for (const s of SECRETS) assert.ok(!x.logs.join('\n').includes(s));
  // 실패(null) → 30분 쉼
  const y = book({ plan: () => null });
  y.b.tick(); await flush();
  y.setNow(NOW + 20 * MIN); y.b.tick(); await flush();
  assert.equal(y.calls.filter((k) => k === 'plan').length, 1);
  y.setNow(NOW + 31 * MIN); y.b.tick(); await flush();
  assert.equal(y.calls.filter((k) => k === 'plan').length, 2);
  // 판이 다시 떠도 저장된 요금제를 잇는다
  const z = book({ metaInit: { usagePlan: { claude: { plan: 'Pro', at: NOW } } }, plan: () => null });
  z.b.report('claude', line(1, 2));
  assert.equal(z.b.get().providers.claude.plan, 'Pro');
});

test('P414 설정 usageProbe를 끄면 요금제도 /usage도 묻지 않는다', async () => {
  const x = book({ settings: { usageProbe: false } });
  x.b.tick(); x.b.refresh(); await flush();
  assert.deepEqual(x.calls, []);
});

test('usage-rework 탐침 일정(probeDue): 처음은 묻는다, 새 값이 간격 안에 왔으면 아니, 일하는 세션이 있으면 6시간까지 아니, 펼치면 2분, 실패하면 30분', () => {
  const staleMs = 10 * MIN;
  const base = { on: true, now: NOW, staleMs };
  assert.equal(probeDue({ ...base }), true, '물은 적도 값도 없음');
  assert.equal(probeDue({ ...base, on: false }), false);
  assert.equal(probeDue({ ...base, inflight: true }), false);
  assert.equal(probeDue({ ...base, fresh: NOW - 5 * MIN, okAt: NOW - 3 * HOUR }), false, '세션 알림으로 5분 전 새 값');
  assert.equal(probeDue({ ...base, fresh: NOW - 11 * MIN, okAt: NOW - 11 * MIN, lastTry: NOW - 11 * MIN }), true, '세션이 없거나 쉬면 간격마다');
  assert.equal(probeDue({ ...base, fresh: NOW - 11 * MIN, okAt: NOW - 11 * MIN, busy: true }), false, '일하는 세션이 곧 값을 준다');
  assert.equal(probeDue({ ...base, okAt: NOW - CLAUDE_PROBE_MAX_MS, busy: true, maxAgeMs: CLAUDE_PROBE_MAX_MS }), true, 'Claude는 일해도 6시간(모델별 주간)');
  assert.equal(probeDue({ ...base, fresh: NOW - 3 * MIN, okAt: NOW - 3 * MIN, lastTry: NOW - 3 * MIN, open: true, busy: true }), true, '펼치면 2분 넘게 새 값이 없을 때');
  assert.equal(probeDue({ ...base, fresh: NOW - 1 * MIN, open: true }), false);
  assert.equal(probeDue({ ...base, lastTry: NOW - 20 * MIN, lastOk: false }), false, '실패 뒤 30분');
  assert.equal(probeDue({ ...base, lastTry: NOW - 31 * MIN, lastOk: false }), true);
  assert.equal(probeDue({ ...base, lastTry: NOW - 20 * MIN, lastOk: false, force: true }), false, '실패 물러섬은 강제로도 넘지 않는다');
  assert.ok(PERIODIC_PROBES.includes('claude') && PERIODIC_PROBES.includes('agy') && PERIODIC_PROBES.includes('codex'));
});

test('usage-rework 주기 /usage: 세션이 없으면 10분마다, 일하는 세션이 값을 주면 묻지 않고, 쉬는 세션의 같은 값은 새 값이 아니다, 6시간이면 일해도 묻는다', async () => {
  let busy = false;
  const x = book();
  x.b.o.busy = () => busy;
  const n = () => x.calls.filter((k) => k === 'claude').length;
  x.b.tick(); await flush();
  assert.equal(n(), 1, '세션이 하나도 없어도 판이 직접 묻는다');
  x.setNow(NOW + 9 * MIN); x.b.tick(); await flush();
  assert.equal(n(), 1, '간격 안');
  x.setNow(NOW + 11 * MIN); x.b.tick(); await flush();
  assert.equal(n(), 2, '10분 뒤 다시');
  // 쉬는 세션이 60초마다 같은 옛 값을 다시 알려도 새 값이 아니다(live false) → 간격 뒤 묻는다
  x.setNow(NOW + 15 * MIN); x.b.report('claude', line(10, 87, NOW), null, { live: false }); // 처음 받은 5시간 값(새 값)
  x.setNow(NOW + 24 * MIN); x.b.report('claude', line(10, 87, NOW), null, { live: false }); x.b.tick(); await flush();
  assert.equal(n(), 2, '15분에 받은 새 값에서 아직 10분이 안 됐다');
  x.setNow(NOW + 26 * MIN); x.b.report('claude', line(10, 87, NOW), null, { live: false }); x.b.tick(); await flush();
  assert.equal(n(), 3, '쉬는 세션의 같은 값으로는 미루지 않는다');
  // 일하는 세션이 값을 올리면 묻지 않는다
  busy = true;
  x.setNow(NOW + 40 * MIN); x.b.report('claude', line(12, 88, NOW)); x.b.tick(); await flush();
  assert.equal(n(), 3, '일하는 세션이 값을 준다');
  x.setNow(NOW + 26 * MIN + CLAUDE_PROBE_MAX_MS); x.b.tick(); await flush();
  assert.equal(n(), 4, '6시간이면 일해도(모델별 주간)');
  assert.equal(x.meta.usageProbeOk.claude, x.now, '마지막 성공을 판 기록에 남긴다');
});

test('P414 불변식(P314 옛 버그): 상태 줄 값이 계속 와도 Fable 주간 창이 판에 생기고, 상태 줄 값 뒤에도 리셋 전까지 남는다', async () => {
  const x = book();
  for (let i = 0; i < 5; i++) x.b.report('claude', line(10, 87)); // 판 Claude 세션들이 몇 초마다 알린다
  x.b.tick(); await flush();
  x.b.report('claude', line(11, 87));
  const c = x.b.get().providers.claude;
  assert.equal(c.source, 'statusline');
  assert.deepEqual(c.windows.map((w) => [w.id, w.usedPct]), [['5h', 11], ['week', 87], ['week:Fable', 81]]);
  assert.equal(c.plan, 'Max 20x');
});

test('P414 펼칠 때(refresh): 마지막 /usage가 간격보다 오래면 상태 줄이 그대로여도 묻는다', async () => {
  const x = book({ metaInit: { usageClaudeProbe: { okAt: NOW - 20 * MIN, sig: null } } });
  x.b.refresh(); await flush();
  assert.deepEqual(x.calls, ['claude']);
  x.b.refresh(); await flush();
  assert.deepEqual(x.calls, ['claude']);
});

test('P414 atrium usage 글: Claude(Max 20x)와 주간(Fable)', () => {
  const e = { ...claudeProbeUsageOf(USAGE_TEXT, NOW), plan: 'Max 20x' };
  const t = usageLines({ providers: { claude: e, codex: null, agy: null }, alertsOn: true }, NOW).join('\n');
  assert.match(t, /Claude\(Max 20x\): 5시간 없음\(이 요금제에 없거나 시작 전\) · 주간 87%\(리셋 [^)]+\) · 주간\(Fable\) 81%/); // usage-rework: 5시간 줄이 없으면 없음
});

test('P414 휴대폰 페이지: usage.updated를 받고(sdkCosts는 뺌), phone.subscribe 답에 사용량이 있다', () => {
  const v = { providers: { claude: { provider: 'claude', windows: [{ id: 'week', usedPct: 87 }], plan: 'Max 20x' }, codex: null, agy: null }, alertsOn: true, probeOn: true, probing: [], at: NOW, sdkCosts: { big: 1 } };
  const r = phoneRoute({}, {}, 'usage.updated', v);
  assert.ok(r, '휴대폰 연결로 보낸다');
  const [ev, data] = r({});
  assert.equal(ev, 'usage.updated');
  assert.equal(data.providers.claude.plan, 'Max 20x');
  assert.equal('sdkCosts' in data, false);
  assert.equal(phoneUsageOf(null), null);
  const src = fs.readFileSync(new URL('../src/phone.mjs', import.meta.url), 'utf8');
  assert.match(src, /usage: b\.usage \? phoneUsageOf\(b\.usage\.get\(\)\) : null/, 'phone.subscribe 답에 사용량');
});
