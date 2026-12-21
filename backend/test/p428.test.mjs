// P428 단위 시험: 세션마다 다른 구독 사용량 맞추기.
// 판: 창마다 합치기(같은 리셋이면 큰 값, 나중 리셋이면 새 창, 이른 리셋은 버림), 쉬는 세션의 옛 값이 알약을 되돌리지 않음(옛 버그 불변식),
//   계정끼리 섞지 않음(판과 다른 설정 폴더·게이트웨이·OAuth 토큰은 따로, API 키 세션은 받지도 주지도 않음), 답의 line(Claude 입력 모양), 세션 설정의 refreshInterval.
// 상태 줄 명령(진짜 프로세스): 판의 line을 입력에 합쳐 사용자 명령에 넘김, 판이 없거나 늦으면 입력 그대로(700ms 안), 시계 칸만 다르면 사용자 명령을 다시 돌리지 않음.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { UsageBook, mergeWindow, mergeWindows, rateLimitsOf, accountKeyOf, RESET_TOL_MS, STATUSLINE_REFRESH_S } from '../src/usage.mjs';
import { mergeRateLimits, accountOf, cacheKeyOf, readCache, writeCache } from '../bin/atrium-statusline.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = path.join(HERE, '..', 'bin', 'atrium-statusline.mjs');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-p428-'));
const fwd = (p) => p.split(path.sep).join('/');
const cleanEnv = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(MTASK_|ATRIUM_|HERDR_|HC_|ANTHROPIC_|CLAUDE_CODE_OAUTH|CLAUDE_CONFIG_DIR)/.test(k)));
const H = 3600 * 1000;
const FAKE = ['dummy', 'SECRET'].join('-'); // 시험용 가짜 값(키 꼴이 아니다)
const NOW = Date.UTC(2026, 11, 2, 0, 0, 0);
const WEEK_RESET = NOW + 30 * H; // 초 단위로 떨어지는 시각
const win = (id, usedPct, resetsAt) => ({ id, minutes: id === '5h' ? 300 : id === 'week' ? 10080 : null, usedPct, resetsAt });
const claudeIn = (week, five = null, reset = WEEK_RESET) => ({ model: { id: 'claude-haiku', display_name: 'Haiku' }, rate_limits: { seven_day: { used_percentage: week, resets_at: reset / 1000 }, ...(five != null ? { five_hour: { used_percentage: five, resets_at: (NOW + 2 * H) / 1000 } } : {}) } });
function memStore() { const m = new Map(); return { getMeta: (k) => (m.has(k) ? JSON.parse(m.get(k)) : null), setMeta: (k, v) => m.set(k, JSON.stringify(v)) }; }
const MAIN = { dir: path.join(os.homedir(), '.claude'), base: null, oauth: null, api: false };
const bookAt = (now = () => NOW, o = {}) => new UsageBook({ store: memStore(), now, account: MAIN, ...o });

// ---------- 합치기 ----------
test('P428 창 합치기: 같은 리셋(허용 차 안)이면 큰 사용률, 리셋이 지난 옛 창 값은 버리고, 그 밖에 리셋이 다르면 새 값', () => {
  const a = win('week', 72, WEEK_RESET);
  assert.equal(mergeWindow(a, win('week', 71, WEEK_RESET), NOW).usedPct, 72, '쉬는 세션의 옛 값은 내리지 않는다');
  assert.equal(mergeWindow(a, win('week', 73, WEEK_RESET), NOW).usedPct, 73);
  assert.equal(mergeWindow(a, win('week', 70, WEEK_RESET + RESET_TOL_MS - 1000), NOW).usedPct, 72, '허용 차 안의 리셋은 같은 창');
  const next = win('week', 2, WEEK_RESET + 7 * 24 * H);
  assert.deepEqual(mergeWindow(a, next, WEEK_RESET + 1000), next, '리셋 뒤 새 창은 낮아도 받는다');
  assert.deepEqual(mergeWindow(next, a, WEEK_RESET + 1000), next, '리셋 전 마지막 응답을 든 세션의 지난 창 값은 버린다');
  assert.deepEqual(mergeWindow({ ...win('week', 55, WEEK_RESET + 3 * H), source: 'probe:claude' }, a, NOW), a, '둘 다 리셋 전인데 /usage 글의 리셋과 어긋나면 응답 머리 값');
  assert.equal(mergeWindow(win('week', 55, WEEK_RESET + 3 * H), a, NOW).usedPct, 55, 'usage-rework: 그 밖에는 더 늦은 리셋(새 창)이 이긴다(쉬는 세션의 옛 창이 되돌리지 않는다)');
  assert.equal(mergeWindow(a, win('week', 10, null), NOW).usedPct, 10, '리셋을 모르면 견줄 수 없어 새 값');
  assert.equal(mergeWindow(null, a), a); assert.equal(mergeWindow(a, null), a);
  // usage-rework: 새 알림에 없는 창은 지우지 않는다(리셋이 지난 창도 "리셋됨 · 새 값 모름"으로 남는다). 창 목록은 탐침(complete)만 정한다
  const prev = [win('5h', 40, NOW + H), win('week', 72, WEEK_RESET), win('week:Fable', 10, WEEK_RESET), win('5h-old', 9, NOW - H), win('x', 5, null)];
  const out = mergeWindows(prev, [win('week', 71, WEEK_RESET)], NOW);
  assert.deepEqual(out.map((w) => [w.id, w.usedPct]), [['week', 72], ['5h', 40], ['week:Fable', 10], ['5h-old', 9], ['x', 5]]);
  assert.deepEqual(mergeWindows(prev, [win('week', 71, WEEK_RESET)], NOW, { complete: true }).map((w) => [w.id, w.usedPct]), [['week', 72], ['5h', 40], ['week:Fable', 10], ['x', 5]], '탐침은 끝난 창만 닫고 지금 도는 아는 값은 지우지 않는다');
});

test('P428 옛 버그 불변식: 한 세션이 새 값을 알린 뒤 쉬던 세션이 옛 값을 알려도 알약은 내려가지 않는다(72 → 71 되돌아감)', () => {
  let now = NOW;
  const sent = [];
  const book = bookAt(() => now, { broadcast: (e, v) => sent.push([e, v]) });
  book.report('claude', claudeIn(71), MAIN);
  now += 1000; book.report('claude', claudeIn(72), MAIN);
  for (const pct of [71, 70, 71]) { now += 1000; book.report('claude', claudeIn(pct), MAIN); }
  assert.equal(book.get().providers.claude.windows.find((w) => w.id === 'week').usedPct, 72);
  assert.deepEqual(sent.filter(([e]) => e === 'usage.updated').map(([, v]) => v.providers.claude.windows[0].usedPct), [71, 72], '옛 값으로 알약을 다시 그리지 않는다');
  // 5시간 창을 받는 세션(opus)과 주간만 받는 세션(haiku): haiku 알림이 5시간 창을 지우지 않는다
  now += 1000; book.report('claude', claudeIn(72, 40), MAIN);
  now += 1000; book.report('claude', claudeIn(72), MAIN);
  assert.deepEqual(book.get().providers.claude.windows.map((w) => [w.id, w.usedPct]), [['week', 72], ['5h', 40]]);
  // 리셋 뒤 새 창은 낮은 값이라도 받는다
  now = WEEK_RESET + 1000; book.report('claude', claudeIn(1, null, WEEK_RESET + 7 * 24 * H), MAIN);
  assert.equal(book.get().providers.claude.windows.find((w) => w.id === 'week').usedPct, 1);
});

test('P428 판의 답 line: 같은 계정의 합친 값을 Claude 입력 모양으로(리셋 전 창만, week:* 빼고), rate_limits 없는 입력에도 준다', () => {
  const book = bookAt();
  book.report('claude', claudeIn(72, 40), MAIN);
  const r = book.report('claude', claudeIn(71), MAIN);
  assert.deepEqual(r.line, { seven_day: { used_percentage: 72, resets_at: WEEK_RESET / 1000 }, five_hour: { used_percentage: 40, resets_at: (NOW + 2 * H) / 1000 } });
  assert.deepEqual(book.report('claude', { model: { id: 'x' }, rate_limits: null }, MAIN).line, r.line);
  assert.equal(rateLimitsOf({ windows: [win('week:Fable', 10, WEEK_RESET), win('week', 5, NOW - 1)] }, NOW), null);
  assert.equal(rateLimitsOf(null), null);
  // 계정을 알리지 않은 옛 명령은 판 계정으로 본다
  assert.equal(book.report('claude', claudeIn(73)).line.seven_day.used_percentage, 73);
});

test('P428 계정 둘은 섞이지 않는다: 다른 설정 폴더·게이트웨이·OAuth 토큰은 따로 맞추고 알약에 세지 않는다, API 키 세션은 받지도 주지도 않는다', () => {
  const book = bookAt();
  const other = { ...MAIN, dir: path.join(os.tmpdir(), 'other-claude') };
  book.report('claude', claudeIn(30), MAIN);
  const o1 = book.report('claude', claudeIn(90), other);
  assert.equal(o1.line.seven_day.used_percentage, 90, '다른 계정은 자기 값');
  assert.equal(book.get().providers.claude.windows[0].usedPct, 30, '다른 계정 값은 알약에 들어가지 않는다');
  assert.equal(book.report('claude', claudeIn(31), MAIN).line.seven_day.used_percentage, 31, '판 계정 세션은 다른 계정 값을 받지 않는다');
  assert.equal(book.report('claude', claudeIn(85), other).line.seven_day.used_percentage, 90, '다른 계정끼리는 합친다');
  const gw = { ...MAIN, base: 'http://127.0.0.1:9999' };
  assert.equal(book.report('claude', claudeIn(5), gw).line.seven_day.used_percentage, 5, '게이트웨이 세션은 따로');
  const oa = { ...MAIN, oauth: 'abcd1234' };
  assert.equal(book.report('claude', claudeIn(6), oa).line.seven_day.used_percentage, 6, 'OAuth 토큰 세션은 따로');
  const api = book.report('claude', claudeIn(99), { ...MAIN, api: true });
  assert.deepEqual(api, { ok: false, changed: false, skipped: 'api' });
  assert.equal(book.get().providers.claude.windows[0].usedPct, 31);
  // 열쇠: 같은 폴더는 대소문자·구분자와 상관없이 같다(Windows)
  assert.equal(accountKeyOf(MAIN, MAIN), 'main'); assert.equal(accountKeyOf(null, MAIN), 'main');
  if (process.platform === 'win32') assert.equal(accountKeyOf({ ...MAIN, dir: MAIN.dir.toUpperCase().split(path.sep).join('/') }, MAIN), 'main');
  assert.notEqual(accountKeyOf(other, MAIN), 'main');
});

test('P428 세션 설정의 statusLine: refreshInterval 60초, 사용자 값이 있으면 그것', () => {
  const dir = tmp();
  const us = path.join(dir, 'settings.json');
  const book = new UsageBook({ script: path.join(dir, 'atrium-statusline.mjs'), node: process.execPath, claudeUserSettings: us });
  assert.equal(book.claudeStatusLine().refreshInterval, STATUSLINE_REFRESH_S); assert.equal(STATUSLINE_REFRESH_S, 60);
  fs.writeFileSync(us, JSON.stringify({ statusLine: { type: 'command', command: 'node a.js', refreshInterval: 15, padding: 1 } }));
  assert.deepEqual([book.claudeStatusLine().refreshInterval, book.claudeStatusLine().padding], [15, 1]);
  fs.writeFileSync(us, JSON.stringify({ statusLine: { type: 'command', command: 'node a.js', refreshInterval: 0 } }));
  assert.equal(book.claudeStatusLine().refreshInterval, 60, '1보다 작은 값은 Claude Code가 받지 않으니 판 값');
  fs.rmSync(dir, { recursive: true, force: true });
});

// ---------- 상태 줄 명령 ----------
test('P428 입력 합치기(mergeRateLimits): 같은 리셋이면 큰 값, 리셋이 다르면 판 값(리셋 전만), 입력에 없는 창은 리셋 전이면 더한다', () => {
  const r = WEEK_RESET / 1000;
  const inp = { seven_day: { used_percentage: 71, resets_at: r, extra: 1 } };
  assert.deepEqual(mergeRateLimits(inp, { seven_day: { used_percentage: 72, resets_at: r } }, NOW), { seven_day: { used_percentage: 72, resets_at: r, extra: 1 } });
  assert.equal(mergeRateLimits(inp, { seven_day: { used_percentage: 70, resets_at: r } }, NOW), null, '판 값이 작으면 그대로');
  assert.equal(mergeRateLimits({ seven_day: { used_percentage: 3, resets_at: r + 7 * 86400 } }, { seven_day: { used_percentage: 90, resets_at: r } }, WEEK_RESET + 1000), null, '판 값의 리셋이 지났으면 넣지 않는다');
  assert.equal(mergeRateLimits({ seven_day: { used_percentage: 90, resets_at: r - 7 * 86400 } }, { seven_day: { used_percentage: 3, resets_at: r } }, NOW).seven_day.used_percentage, 3, '입력이 지난 창이면 판의 새 창');
  assert.deepEqual(mergeRateLimits(inp, { seven_day: { used_percentage: 2, resets_at: r + 7 * 86400 } }, NOW).seven_day.used_percentage, 2, '판이 새 창을 알면 그것');
  const five = { used_percentage: 40, resets_at: (NOW + H) / 1000 };
  assert.deepEqual(mergeRateLimits(inp, { five_hour: five }, NOW), { ...inp, five_hour: five });
  assert.equal(mergeRateLimits(inp, { five_hour: { used_percentage: 40, resets_at: (NOW - H) / 1000 } }, NOW), null, '리셋이 지난 창은 채우지 않는다');
  assert.deepEqual(mergeRateLimits(undefined, { seven_day: { used_percentage: 72, resets_at: r } }, NOW), { seven_day: { used_percentage: 72, resets_at: r } });
  assert.equal(mergeRateLimits(inp, null, NOW), null);
});

test('P428 계정 알리기(accountOf): 설정 폴더·게이트웨이 origin·OAuth 해시 앞 조각·API 키 여부만(키 값은 보내지 않는다)', () => {
  const home = path.join(os.tmpdir(), 'h');
  assert.deepEqual(accountOf({}, home), { dir: path.join(home, '.claude'), base: null, oauth: null, api: false });
  const a = accountOf({ CLAUDE_CONFIG_DIR: 'D:/c2', ANTHROPIC_BASE_URL: 'https://gw.example:8443/v1/secret-path?k=1', CLAUDE_CODE_OAUTH_TOKEN: FAKE, ANTHROPIC_API_KEY: FAKE }, home);
  assert.equal(a.dir, path.resolve('D:/c2')); assert.equal(a.base, 'https://gw.example:8443'); assert.equal(a.oauth.length, 8); assert.equal(a.api, true);
  assert.ok(!JSON.stringify(a).includes('SECRET') && !JSON.stringify(a).includes('secret-path'));
  assert.equal(accountOf({ ANTHROPIC_AUTH_TOKEN: FAKE }, home).api, true);
});

test('P428 출력 다시 쓰기 열쇠: 시계 칸(cost.total_duration_ms)만 다르면 같고, 다른 칸·명령이 다르면 다르다. 5분이 지나면 다시 돌린다', () => {
  const j = { model: { id: 'm' }, cost: { total_duration_ms: 1000, total_cost_usd: 0.1 }, rate_limits: { seven_day: { used_percentage: 71 } } };
  const k = cacheKeyOf('node a.js', j);
  assert.equal(cacheKeyOf('node a.js', { ...j, cost: { ...j.cost, total_duration_ms: 99999 } }), k);
  assert.notEqual(cacheKeyOf('node a.js', { ...j, cost: { ...j.cost, total_cost_usd: 0.2 } }), k);
  assert.notEqual(cacheKeyOf('node a.js', { ...j, rate_limits: { seven_day: { used_percentage: 72 } } }), k);
  assert.notEqual(cacheKeyOf('node b.js', j), k);
  assert.equal(j.cost.total_duration_ms, 1000, '입력을 바꾸지 않는다');
  const dir = tmp(); const f = path.join(dir, 'a', 's.json');
  writeCache(f, k, Buffer.from('line ✓'), NOW);
  assert.equal(readCache(f, k, NOW + 1000).toString('utf8'), 'line ✓');
  assert.equal(readCache(f, 'other', NOW + 1000), null);
  assert.equal(readCache(f, k, NOW + 5 * 60 * 1000), null);
  assert.equal(readCache(null, k), null);
  fs.rmSync(dir, { recursive: true, force: true });
});

function runLine(args, input, env = {}) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const c = execFile(process.execPath, [SCRIPT, ...args], { env: { ...cleanEnv(), ...env }, encoding: 'buffer', timeout: 20000 }, (err, stdout) => resolve({ code: err ? err.code : 0, stdout: stdout.toString('utf8'), ms: Date.now() - t0 }));
    c.stdin.end(Buffer.from(JSON.stringify(input)));
  });
}
// 판 흉내: 답을 늦출 수 있다
function fakeBoard(reply, delayMs = 0) {
  const got = [];
  const srv = http.createServer((req, res) => { let b = ''; req.on('data', (d) => (b += d)); req.on('end', () => { got.push(JSON.parse(b)); setTimeout(() => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ result: reply })); }, delayMs); }); });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r({ srv, got, port: String(srv.address().port), close: () => { srv.closeAllConnections?.(); srv.close(); } })));
}

test('P428 상태 줄 명령: 판의 가장 새 값을 입력에 합쳐 사용자 명령에 넘기고, 판이 없거나 늦으면 입력 그대로(700ms 안)', async () => {
  const dir = tmp();
  const count = path.join(dir, 'count.txt');
  const u = path.join(dir, 'u.cjs');
  fs.writeFileSync(u, "const fs=require('fs');let r='';process.stdin.on('data',d=>r+=d);process.stdin.on('end',()=>{fs.appendFileSync(" + JSON.stringify(count) + ",'x');const j=JSON.parse(r);const rl=j.rate_limits||{};process.stdout.write('W'+(rl.seven_day?rl.seven_day.used_percentage:'-')+' F'+(rl.five_hour?rl.five_hour.used_percentage:'-'));});");
  const us = path.join(dir, 's.json'); fs.writeFileSync(us, JSON.stringify({ statusLine: { type: 'command', command: '"' + fwd(process.execPath) + '" "' + fwd(u) + '"' } }));
  const reset = Math.round(Date.now() / 1000) + 86400;
  const line = { seven_day: { used_percentage: 72, resets_at: reset }, five_hour: { used_percentage: 40, resets_at: reset - 3600 } };
  const b = await fakeBoard({ ok: true, changed: false, line });
  const base = { ATRIUM_PORT: b.port, ATRIUM_SESSION_ID: 's1', ATRIUM_SESSION_TOKEN: 't', ATRIUM_DATA_DIR: dir };
  const input = { model: { id: 'claude-haiku', display_name: 'Haiku' }, cost: { total_duration_ms: 1000 }, rate_limits: { seven_day: { used_percentage: 71, resets_at: reset } } };
  let r = await runLine(['claude', '--user-settings', us], input, base);
  assert.equal(r.stdout, 'W72 F40', '판 값으로 맞춘다(입력에 없던 5시간 창도)');
  assert.equal(b.got[0].input.rate_limits.seven_day.used_percentage, 71, '판에는 자기 값을 알린다');
  assert.equal(b.got[0].account.api, false);
  // 같은 입력에서 시계 칸만 바뀐 다시 부름(refreshInterval): 사용자 명령을 다시 돌리지 않는다
  r = await runLine(['claude', '--user-settings', us], { ...input, cost: { total_duration_ms: 61000 } }, base);
  assert.equal(r.stdout, 'W72 F40'); assert.equal(fs.readFileSync(count, 'utf8'), 'x', '지난 출력을 낸다');
  // 다른 칸이 바뀌면 다시 돌린다
  r = await runLine(['claude', '--user-settings', us], { ...input, cost: { total_duration_ms: 62000, total_cost_usd: 1 } }, base);
  assert.equal(fs.readFileSync(count, 'utf8'), 'xx');
  // API 키 세션은 판 값을 받지 않는다
  r = await runLine(['claude', '--user-settings', us], input, { ...base, ATRIUM_SESSION_ID: 's2', ANTHROPIC_API_KEY: FAKE });
  assert.equal(r.stdout, 'W71 F-');
  b.close();
  // 판이 늦으면(2초) 700ms에서 끊고 입력 그대로
  const slow = await fakeBoard({ ok: true, line }, 2000);
  r = await runLine(['claude', '--user-settings', us], input, { ...base, ATRIUM_SESSION_ID: 's3', ATRIUM_PORT: slow.port });
  assert.equal(r.stdout, 'W71 F-'); assert.ok(r.ms < 2000, `늦은 판을 기다리지 않는다(${r.ms}ms)`);
  slow.close();
  // 판이 없으면(포트 닫힘) 입력 그대로
  r = await runLine(['claude', '--user-settings', us], input, { ...base, ATRIUM_SESSION_ID: 's4', ATRIUM_PORT: slow.port });
  assert.equal(r.stdout, 'W71 F-'); assert.equal(r.code, 0);
  fs.rmSync(dir, { recursive: true, force: true });
});
