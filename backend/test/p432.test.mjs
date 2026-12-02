// P432 단위 시험: Claude 요금제 이름은 Claude Code 배너와 같게(전역 설정 파일의 oauthAccount.planDisplayName 먼저, 없으면 planTier 이름),
//   그 파일에서 요금제 이름 한 칸만 꺼낸다(메일·조직·프로젝트 칸은 값에 없다), 설정 폴더(CLAUDE_CONFIG_DIR)를 따른다
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { claudePlanOf, claudeDisplayName, claudeGlobalConfigOf, readClaudeDisplayName, probeClaudePlan } from '../src/usage-probe.mjs';
import { loadConfig } from '../src/config.mjs';
import { readClaudeStats, TokenUsage, tokenHomesUnder, tokenHomesOf } from '../src/token-usage.mjs';
import { scanAll, viewOf } from '../src/token-usage-read.mjs';

// 실측 꼴(2026-12-02, Claude Code 2.1.333). 계정 칸은 가짜 값
const AUTH = { loggedIn: true, authMethod: 'claude.ai', apiProvider: 'firstParty', email: 'someone@example.invalid', orgId: 'org-p432-fake', orgName: 'P432 Fake Org', subscriptionType: 'max', planTier: 'max_20x' };
const GLOBAL = {
  numStartups: 3,
  projects: { 'C:/fake/p432': { hasTrustDialogAccepted: true } },
  oauthAccount: { accountUuid: '00000000-0000-4000-8000-p432fake0001', emailAddress: 'someone@example.invalid', organizationUuid: '00000000-0000-4000-8000-p432fake0002', organizationName: 'P432 Fake Org', displayName: 'Fake Person', fullName: 'Fake Person Name', billingType: 'stripe_subscription', planDisplayName: 'Ultra', seatTier: 'fake-tier' },
};
const SECRETS = ['someone@example.invalid', 'p432fake0001', 'p432fake0002', 'P432 Fake Org', 'Fake Person', 'stripe_subscription', 'C:/fake/p432', 'fake-tier'];

test('P432 요금제 이름: planDisplayName이 있으면 그것(대소문자 그대로), 없거나 이상한 글이면 planTier 이름(Max 20x)', () => {
  assert.deepEqual(claudePlanOf(JSON.stringify(AUTH), 'Ultra'), { plan: 'Ultra' });
  assert.deepEqual(claudePlanOf(JSON.stringify(AUTH), null), { plan: 'Max 20x' });
  assert.deepEqual(claudePlanOf(JSON.stringify(AUTH)), { plan: 'Max 20x' }, '옛 부르기(P414)는 그대로');
  for (const bad of ['', '   ', 'a@b.c', 'x'.repeat(33), 'Ultra\nevil', 42, {}, '---']) assert.deepEqual(claudePlanOf(JSON.stringify(AUTH), bad), { plan: 'Max 20x' }, String(bad));
  assert.equal(claudeDisplayName(' Max 20x '), 'Max 20x');
  // 구독 로그인이 아니면 표시 이름이 파일에 남아 있어도 보이지 않는다(옛 로그인의 찌꺼기)
  assert.deepEqual(claudePlanOf(JSON.stringify({ ...AUTH, authMethod: 'api_key' }), 'Ultra'), { plan: null });
  assert.deepEqual(claudePlanOf(JSON.stringify({ loggedIn: false }), 'Ultra'), { plan: null });
  assert.equal(claudePlanOf('not json', 'Ultra'), null);
});

test('P432 전역 설정 파일에서는 요금제 이름 한 칸만 꺼낸다(다른 칸은 값에 없다). 파일이 없거나 깨졌으면 null', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-p432-'));
  try {
    const f = path.join(dir, '.claude.json');
    fs.writeFileSync(f, JSON.stringify(GLOBAL));
    const name = readClaudeDisplayName(f);
    assert.equal(name, 'Ultra');
    for (const s of SECRETS) assert.ok(!JSON.stringify(name).includes(s), s);
    fs.writeFileSync(f, JSON.stringify({ ...GLOBAL, oauthAccount: { ...GLOBAL.oauthAccount, planDisplayName: undefined } }));
    assert.equal(readClaudeDisplayName(f), null);
    fs.writeFileSync(f, '{broken');
    assert.equal(readClaudeDisplayName(f), null);
    assert.equal(readClaudeDisplayName(path.join(dir, 'none.json')), null);
    assert.equal(readClaudeDisplayName(null), null);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('P432 요금제 탐침: auth status 다음 전역 설정 파일의 이름을 쓰고, 값에는 plan 하나만 있다. 자격 증명 파일은 열지 않는다', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-p432-'));
  const projects = fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-p432-proj-'));
  try {
    const cfgDir = path.join(dir, 'cfg'); fs.mkdirSync(cfgDir);
    const cj = path.join(cfgDir, '.claude.json');
    fs.writeFileSync(cj, JSON.stringify(GLOBAL));
    fs.writeFileSync(path.join(cfgDir, '.credentials.json'), '{"claudeAiOauth":{"accessToken":"p432-fake-token"}}');
    const opened = [];
    const realRead = fs.readFileSync;
    fs.readFileSync = function (p, ...a) { opened.push(String(p)); return realRead.call(fs, p, ...a); };
    let r;
    try { r = await probeClaudePlan({ dir, projectsDir: projects, claudeJson: cj, run: async () => ({ code: 0, out: JSON.stringify(AUTH) }) }); }
    finally { fs.readFileSync = realRead; }
    assert.deepEqual(r, { plan: 'Ultra' });
    assert.deepEqual(Object.keys(r), ['plan']);
    for (const s of [...SECRETS, 'p432-fake-token']) assert.ok(!JSON.stringify(r).includes(s), s);
    assert.ok(!opened.some((p) => /credentials/i.test(p)), '자격 증명 파일을 열지 않는다');
    // 파일이 없으면 planTier 이름(P414와 같다)
    assert.deepEqual(await probeClaudePlan({ dir, projectsDir: projects, claudeJson: path.join(dir, 'none.json'), run: async () => ({ code: 0, out: JSON.stringify(AUTH) }) }), { plan: 'Max 20x' });
    assert.deepEqual(await probeClaudePlan({ dir, projectsDir: projects, run: async () => ({ code: 0, out: JSON.stringify(AUTH) }) }), { plan: 'Max 20x' });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); fs.rmSync(projects, { recursive: true, force: true }); }
});

test('P432 전역 설정 파일 자리는 Claude Code와 같다: CLAUDE_CONFIG_DIR/.claude.json, 없으면 홈/.claude.json. 판 설정 usageClaudeJson도 같다', () => {
  const home = path.join(os.tmpdir(), 'mtask-p432-home');
  assert.equal(claudeGlobalConfigOf({}, home), path.join(home, '.claude.json'));
  assert.equal(claudeGlobalConfigOf({ CLAUDE_CONFIG_DIR: path.join(home, 'alt') }, home), path.join(home, 'alt', '.claude.json'));
  assert.equal(claudeGlobalConfigOf({ CLAUDE_CONFIG_DIR: '  ' }, home), path.join(home, '.claude.json'));
  const alt = path.join(os.tmpdir(), 'mtask-p432-alt');
  assert.equal(loadConfig({ argv: [], env: { CLAUDE_CONFIG_DIR: alt } }).usageClaudeJson, path.join(alt, '.claude.json'));
  assert.equal(loadConfig({ argv: [], env: {} }).usageClaudeJson, path.join(os.homedir(), '.claude.json'));
  const fake = path.join(os.tmpdir(), 'mtask-p432-x.json');
  assert.equal(loadConfig({ argv: [], env: { ATRIUM_USAGE_CLAUDE_JSON: fake } }).usageClaudeJson, path.resolve(fake));
});

// stats-cache.json 꼴(Claude Code 2.1.333, version 5). 수는 가짜
const STATS = {
  version: 5, lastComputedDate: '2026-12-01', firstSessionDate: '2026-09-29T12:40:48.971Z',
  dailyActivity: [{ date: '2026-12-01', messageCount: 9, sessionCount: 1, toolCallCount: 2 }],
  dailyModelTokens: [{ date: '2026-12-01', tokensByModel: { 'claude-opus-5-5': 3300 } }],
  modelUsage: {
    'claude-opus-5-5': { inputTokens: 100, outputTokens: 200, cacheReadInputTokens: 2000, cacheCreationInputTokens: 700, webSearchRequests: 0, costUSD: 0 },
    'ocx-claude-native--fake': { inputTokens: 50, outputTokens: 50, cacheReadInputTokens: 200, cacheCreationInputTokens: 0 },
    constructor: { inputTokens: 999999 },
  },
  totalSessions: 4, totalMessages: 9, longestSession: { sessionId: 'p432-fake-session', duration: 1, messageCount: 9 }, hourCounts: { 3: 1 },
};

test('P432 stats-cache.json → 네 토큰 칸 합과 날짜만(세션 id·시간 분포 등은 값에 없다). 없거나 깨졌거나 합이 0이면 null', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-p432-'));
  try {
    const f = path.join(dir, 'stats-cache.json');
    fs.writeFileSync(f, JSON.stringify(STATS));
    const r = readClaudeStats(f);
    assert.deepEqual(r, { sum: 3300, in: 150, out: 250, cr: 2200, cw: 700, first: '2026-09-29', upTo: '2026-12-01' });
    assert.ok(!JSON.stringify(r).includes('p432-fake-session'));
    fs.writeFileSync(f, '{nope'); assert.equal(readClaudeStats(f), null);
    fs.writeFileSync(f, JSON.stringify({ ...STATS, modelUsage: {} })); assert.equal(readClaudeStats(f), null);
    fs.writeFileSync(f, JSON.stringify({ ...STATS, modelUsage: [1] })); assert.equal(readClaudeStats(f), null);
    assert.equal(readClaudeStats(path.join(dir, 'none.json')), null);
    assert.equal(readClaudeStats(null), null);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('P432 stats-cache.json 자리: 가짜 홈은 .claude/stats-cache.json, 실제는 CLAUDE_CONFIG_DIR 또는 ~/.claude. 대화 기록 읽기에는 들어가지 않는다', () => {
  const root = path.join(os.tmpdir(), 'mtask-p432-root');
  assert.equal(tokenHomesUnder(root).claudeStats, path.join(root, '.claude', 'stats-cache.json'));
  const alt = path.join(os.tmpdir(), 'mtask-p432-alt');
  assert.equal(tokenHomesOf({}, { CLAUDE_CONFIG_DIR: alt }).claudeStats, path.join(alt, 'stats-cache.json'));
  assert.equal(tokenHomesOf({}, {}).claudeStats, path.join(os.homedir(), '.claude', 'stats-cache.json'));
});

test('P432 쪽을 열 때(tokens.get) stats-cache.json을 읽어 claudeStats를 주고, 파일이 없어지면 null. 판 합(view)에는 섞이지 않는다', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-p432-home-'));
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-p432-data-'));
  try {
    const H = tokenHomesUnder(root);
    const proj = path.join(root, '.claude', 'projects', 'C--fake-p432'); fs.mkdirSync(proj, { recursive: true });
    // 응답 하나를 Claude Code처럼 세 줄(thinking·text·tool_use)로, 줄마다 같은 usage로 쓴다
    const u = { input_tokens: 10, output_tokens: 20, cache_read_input_tokens: 300, cache_creation_input_tokens: 0 };
    const line = (type) => JSON.stringify({ type: 'assistant', timestamp: '2026-12-01T03:00:00Z', requestId: 'req_p432', message: { id: 'msg_p432', model: 'claude-opus-5-5', content: [{ type }], usage: u } });
    fs.writeFileSync(path.join(proj, 's1.jsonl'), ['thinking', 'text', 'tool_use'].map(line).join('\n') + '\n');
    const tu = new TokenUsage({ dataDir: data, homes: H, worker: false, minAgeMs: 60000 });
    let s = tu.get();
    assert.equal(s.claudeStats, null, '파일이 없으면 null');
    await tu.scanning;
    fs.writeFileSync(H.claudeStats, JSON.stringify(STATS));
    s = tu.get();
    assert.equal(s.claudeStats.sum, 3300);
    const claude = s.view.periods.all.kinds.find((k) => k.kind === 'claude');
    assert.equal(claude.total.sum, 330, '판은 세 줄을 응답 하나로 센다(stats-cache 값을 더하지 않는다)');
    assert.equal(claude.total.n, 1);
    assert.equal(s.view.periods.all.total.sum, 330, '전체 합에도 섞이지 않는다');
    fs.rmSync(H.claudeStats);
    assert.equal(tu.get().claudeStats, null, '파일이 없어지면 안내가 사라진다');
    // 판 기록 읽개는 stats-cache를 자료원으로 보지 않는다(날마다 칸에도 없다)
    const r = await scanAll(null, H, { sliceMs: 1e9, pauseMs: 0 });
    assert.equal(viewOf(r.cache).daily.kinds.claude.reduce((a, b) => a + b, 0), 330);
    assert.ok(!Object.keys(r.cache.src).includes('claudeStats'));
  } finally { fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(data, { recursive: true, force: true }); }
});
