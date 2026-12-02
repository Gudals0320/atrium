// P431: README 데모 그림에 실제 계정 정보(요금제 이름, 실제 사용률, 메일, 사람 이름)가 남지 않게 하는 도구(app/test/e2e/readme-mask.mjs)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { accountSpans, demoStatusLine, demoStatusLineSource, demoUserSettings } from './e2e/readme-mask.mjs';

const cut = (lines) => {
  const out = lines.map((l) => l.split(''));
  for (const s of accountSpans(lines)) for (let x = s.start; x < s.end; x++) out[s.row][x] = ' ';
  return out.map((l) => l.join(''));
};

test('P431 배너: "Claude Code vX" 아래 "모델 · 요금제" 줄은 모델만 남고, 폴더 줄과 다른 글은 그대로', () => {
  const L = ['▐▛███▜▌   Claude Code v2.1.333', '▝▜█████▛▘  Haiku 5.5 · Claude Ultra', '  ▘▘ ▝▝    C:\\Workspace\\atrium-demo\\web-app', '', '> Read README.md · src/App.jsx'];
  const after = cut(L);
  assert.ok(!/Ultra/.test(after.join('\n')), after[1]);
  assert.match(after[1], /Haiku 5\.5\s*$/);
  assert.equal(after[0], L[0]);
  assert.equal(after[2], L[2], '경로 줄(· 없음)은 그대로');
  assert.equal(after[4], L[4], '배너 밖의 · 줄은 그대로');
  for (const plan of ['Claude Pro', 'Claude Max', 'Claude Team', 'Claude Enterprise', 'API Usage Billing']) {
    assert.ok(!cut(['Claude Code v3.0.0', 'Opus 5.5 · ' + plan + ' · Example Org']).join('').includes(plan), plan);
    assert.ok(!cut(['some text ' + plan + ' here'])[0].includes(plan), '배너 밖에서도 ' + plan);
  }
});

test('P431 상태 줄·메일·이름: 실제 사용률(5h·1W %)과 메일, 환영 인사의 이름을 지운다. 비용·문맥 %는 남긴다', () => {
  const sl = 'Haiku 5.5 (medium) | Context 40k/1M 4% | Usage 1W 71% | Cost $0.087';
  const a = cut([sl])[0];
  assert.ok(!/71%/.test(a) && /Context 40k\/1M 4%/.test(a) && /Cost \$0\.087/.test(a), a);
  assert.ok(!/72%|33%/.test(cut(['5h 33% · 1W 72%'])[0]));
  assert.ok(!cut(['signed in as someone@example.com'])[0].includes('@'));
  const w = cut(['Welcome back Someone!'])[0];
  assert.ok(!w.includes('Someone') && w.startsWith('Welcome back'), w);
  assert.deepEqual(accountSpans(['Added a ThemeToggle button', 'ok 2 - verifyState rejects mismatched state', 'pass 2 / fail 0 (48ms)']), []);
});

test('P431 데모 상태 줄: 판이 합쳐 넘긴 rate_limits가 있어도 모델 이름과 비용만 찍는다', () => {
  const j = { model: { id: 'claude-haiku-5-5', display_name: 'Haiku 5.5' }, cost: { total_cost_usd: 0.0871 }, rate_limits: { five_hour: { used_percentage: 33, resets_at: 1 }, seven_day: { used_percentage: 71, resets_at: 2 } } };
  const line = demoStatusLine(j);
  assert.equal(line, 'Haiku 5.5 | Cost $0.087');
  assert.deepEqual(accountSpans([line]), []);
  assert.equal(demoStatusLine(null), 'Claude');
  const src = demoStatusLineSource();
  assert.ok(!/require\(|import /.test(src.replace(/^\/\/.*$/m, '')), '내장 전역만 쓴다');
  const cmd = demoUserSettings('C:\\Program Files\\nodejs\\node.exe', 'C:\\x\\demo-statusline.cjs').statusLine;
  assert.equal(cmd.type, 'command');
  assert.equal(cmd.command, '"C:/Program Files/nodejs/node.exe" "C:/x/demo-statusline.cjs"');
  assert.ok(!cmd.command.includes('atrium-statusline'), '판의 명령으로 되돌아가지 않는다');
});

test('P431 촬영 스크립트: 데모 판에 데모 사용자 설정을 주고, 찍는 곳마다 계정 글을 덮는다', () => {
  const s = fs.readFileSync(new URL('./e2e/p273-readme-shots.mjs', import.meta.url), 'utf8');
  assert.match(s, /ATRIUM_CLAUDE_USER_SETTINGS: path\.join\(DEV,/);
  const shots = [...s.matchAll(/await (\w+)\.screenshot\(\{ path: (file|inner|rawPhone) \}\)/g)];
  assert.ok(shots.length >= 4, '찍는 곳: ' + shots.length);
  for (const m of shots) {
    const before = s.slice(0, m.index).split('\n').slice(-3).join('\n');
    assert.match(before, new RegExp('await mask\\(' + m[1] + ','), '찍기 직전에 덮는다: ' + m[0]);
  }
});
