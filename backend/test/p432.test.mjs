// P432 단위 시험: Claude 요금제 이름은 Claude Code 배너와 같게(전역 설정 파일의 oauthAccount.planDisplayName 먼저, 없으면 planTier 이름),
//   그 파일에서 요금제 이름 한 칸만 꺼낸다(메일·조직·프로젝트 칸은 값에 없다), 설정 폴더(CLAUDE_CONFIG_DIR)를 따른다
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { claudePlanOf, claudeDisplayName, claudeGlobalConfigOf, readClaudeDisplayName, probeClaudePlan } from '../src/usage-probe.mjs';
import { loadConfig } from '../src/config.mjs';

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
