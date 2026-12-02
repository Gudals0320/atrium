// P435 단위 시험: 토큰 사용량의 더 빠짐없는 출처(가짜 기록, 실제 하네스 기록은 읽지 않는다).
// - Codex 보관 대화(archived_sessions)는 sessions와 같은 열쇠로 한 번만 센다
// - rollout이 지워진 Codex 스레드만 Codex 자체 합계(state_5.sqlite threads.tokens_used)로 채운다: rollout이 있는 스레드(sessions·보관, 옛 이름 꼴)와 겹치지 않는다.
//   그 몫은 합계·일별(따로 쌓는 이름)에만 들고 입력·출력·캐시 칸과 응답 수에는 들지 않는다. rollout이 다시 생기거나 지워지면 따라 바뀐다
// - OmO 하위 작업 기록(projects/*/senpi-task/children/*/sessions/*)은 한 번만 센다(세션 폴더에 같은 응답이 복사돼도)
// - Codex 옛 이름 <스레드>_<둘째>의 세션 ID는 앞 UUID(Codex와 같게)
// - ChatGPT 계정 합계(account/usage/read) 꼴 읽기, 10분 안에는 다시 묻지 않음, 실패는 조용히(값 없음)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import { scanAll, viewOf, codexSidOf, omoChildDirs, readCodexStateDb, DELETED_MODEL, DELETED_SERIES, emptyCache } from '../src/token-usage-read.mjs';
import { TokenUsage, tokenHomesUnder, tokenAccountOf } from '../src/token-usage.mjs';
import { codexAccountUsageOf, codexAppServerCall } from '../src/usage-probe.mjs';

const NOW = Date.now();
const DAY = 86400000;
const iso = (ms) => new Date(ms).toISOString();
const put = (f, text) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); return f; };
const jl = (rows) => rows.map((r) => JSON.stringify(r)).join('\n') + '\n';
const tc = (at, model) => ({ timestamp: iso(at), type: 'turn_context', payload: { model } });
const tok = (at, total) => ({ timestamp: iso(at), type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { input_tokens: total[0], cached_input_tokens: total[1], output_tokens: total[2], total_tokens: total[0] + total[2] } } } });
const piMsg = (id, at, model, u) => ({ type: 'message', id, parentId: null, timestamp: iso(at), message: { role: 'assistant', model, provider: 'p', usage: { input: u[0], output: u[1], cacheRead: u[2], cacheWrite: u[3] }, timestamp: at, responseId: 'r-' + id } });
const T1 = NOW - 60 * 1000, T5 = NOW - 5 * DAY;
const U = (n) => 'aaaaaaaa-0000-7000-8000-' + String(n).padStart(12, '0');

// state_5.sqlite(필요한 칸만)
function stateDb(file, rows) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('CREATE TABLE threads (id TEXT PRIMARY KEY, rollout_path TEXT NOT NULL, created_at INTEGER NOT NULL, tokens_used INTEGER NOT NULL DEFAULT 0, model TEXT)');
  const ins = db.prepare('INSERT INTO threads VALUES (?, ?, ?, ?, ?)');
  for (const r of rows) ins.run(r.id, r.path, Math.floor(r.at / 1000), r.tok, r.model ?? null);
  db.close();
}
function home() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-p435-'));
  const H = tokenHomesUnder(root);
  const day = path.join(H.codex, 'sessions', '2026', '11', '30');
  const arch = path.join(H.codex, 'archived_sessions');
  const e1 = tok(T1, [1000, 800, 50]);
  // c1: 살아 있는 rollout. c2: 보관한 rollout(앞부분은 c1 복사본: 같은 열쇠로 한 번만). c3: 보관한 옛 압축본만 있는 스레드
  const p1 = put(path.join(day, 'rollout-2026-11-30T00-00-00-' + U(1) + '.jsonl'), jl([tc(T1, 'gpt-a'), e1, tok(T1 + 1000, [3000, 2500, 120])]));
  const p2 = put(path.join(arch, 'rollout-2026-11-30T00-00-01-' + U(2) + '.jsonl'), jl([tc(T1, 'gpt-a'), e1, tok(T1 + 2000, [1500, 1000, 70])]));
  const p3 = put(path.join(arch, 'rollout-2026-08-01T00-00-00-' + U(3) + '.jsonl.zst'), zlib.zstdCompressSync(Buffer.from(jl([tc(T5, 'gpt-b'), tok(T5, [400, 100, 10])]))));
  // c4: 옛 이름 <스레드>_<둘째>(state는 앞 UUID를 스레드 ID로, rollout_path는 다른 폴더에 적혀 있다)
  const p4 = put(path.join(day, 'rollout-2026-11-30T00-00-02-' + U(4) + '_' + U(40) + '.jsonl'), jl([tc(T1, 'gpt-a'), tok(T1 + 3000, [200, 0, 20])]));
  stateDb(path.join(H.codex, 'state_5.sqlite'), [
    { id: U(1), path: p1, at: T1, tok: 3120, model: 'gpt-a' },
    { id: U(2), path: path.join(H.codex, 'sessions', '2026', '11', '30', path.basename(p2)), at: T1, tok: 1570, model: 'gpt-a' }, // 보관으로 옮겨져 rollout_path는 옛 자리
    { id: U(3), path: p3.replace(/\.zst$/, ''), at: T5, tok: 410, model: 'gpt-b' }, // 압축돼 이름 끝이 다르다
    { id: U(4), path: 'C:\\elsewhere\\' + path.basename(p4), at: T1, tok: 220 },
    { id: U(5), path: path.join(day, 'rollout-2026-11-30T09-00-00-' + U(5) + '.jsonl'), at: T5, tok: 9000, model: 'gpt-old' }, // 지워짐
    { id: U(6), path: path.join(day, 'rollout-2026-11-30T09-00-01-' + U(6) + '.jsonl'), at: T1, tok: 500 }, // 지워짐(모델 모름)
    { id: U(7), path: path.join(day, 'rollout-2026-11-30T09-00-02-' + U(7) + '.jsonl'), at: T1, tok: 0 }, // 지워졌지만 0
  ]);
  // OmO: 세션 하나, 하위 작업 둘(하나는 세션 폴더에도 같은 응답이 복사돼 있다), 하위 작업 폴더의 다른 파일(logs·dag)은 세지 않는다
  put(path.join(H.omo, '--C--x--', '2026-11-30T00-00-00-000Z_o1.jsonl'), jl([piMsg('m1', T1, 'opus', [2, 300, 4000, 10]), piMsg('k1', T1, 'opus', [1, 10, 100, 0])]));
  const proj = path.join(path.dirname(H.omo), 'projects', 'proj-1', 'senpi-task');
  put(path.join(proj, 'children', 'st_1', 'sessions', 'st_1', '2026-12-01T00-00-00-000Z_k1.jsonl'), jl([piMsg('k1', T1, 'opus', [1, 10, 100, 0]), piMsg('k2', T1, 'opus', [3, 30, 300, 0])]));
  put(path.join(proj, 'children', 'st_2', 'sessions', 'st_2', '2026-12-01T00-00-01-000Z_k2.jsonl'), jl([piMsg('k3', T5, 'sol', [5, 50, 500, 5])]));
  put(path.join(proj, 'logs', 'st_1.jsonl'), jl([piMsg('zz', T1, 'opus', [999, 999, 999, 999])]));
  put(path.join(proj, 'dag', 'events', 'dag_1.jsonl'), jl([piMsg('zy', T1, 'opus', [999, 999, 999, 999])]));
  return { root, H, p1, p2, p3, p4 };
}
const codexOf = (v, p = 'all') => v.periods[p].kinds.find((k) => k.kind === 'codex');
const omoOf = (v, p = 'all') => v.periods[p].kinds.find((k) => k.kind === 'omo');

test('Codex: 보관 대화는 sessions와 같은 열쇠로 한 번만, 지워진 스레드만 Codex 자체 합계(합계만)로', async () => {
  const { H } = home();
  const r = await scanAll(null, { codex: H.codex }, { pauseMs: 0 });
  const v = viewOf(r.cache, NOW);
  const k = codexOf(v);
  // rollout 몫: c1(1000+800 입력 중 캐시 아님 200 → 차 2000·1700·70 …) 입력 = 입력 − 캐시
  // c1: 3000/2500/120, c2(복사 e1 빼고): 1500−1000=500/1000−800=200/70−50=20, c3: 400/100/10, c4: 200/0/20
  const roll = k.models.filter((m) => !m.deleted);
  const sum = (f) => roll.reduce((a, m) => a + m[f], 0);
  assert.equal(sum('n'), 2 + 1 + 1 + 1, '응답: c1 둘, c2 하나(복사본 빼고), c3 하나, c4 하나');
  assert.equal(sum('in'), (3000 - 2500) + (500 - 200) + (400 - 100) + 200);
  assert.equal(sum('cr'), 2500 + 200 + 100 + 0);
  assert.equal(sum('out'), 120 + 20 + 10 + 20);
  // 지워진 스레드: U5(9000) + U6(500). U1~U4(rollout 있음)·U7(0)은 빼고
  const del = k.models.find((m) => m.deleted);
  assert.ok(del, '지워진 대화 줄');
  assert.equal(del.model, DELETED_MODEL);
  assert.equal(del.sum, 9500); assert.equal(del.only, 9500);
  assert.deepEqual([del.n, del.in, del.out, del.cr, del.cw], [0, 0, 0, 0, 0], '입력·출력·캐시 칸과 응답 수에는 들지 않는다');
  assert.equal(k.models[k.models.length - 1].deleted, true, '모델 표 맨 아래');
  assert.equal(k.total.sum, sum('in') + sum('out') + sum('cr') + sum('cw') + 9500, '하네스 합계에는 든다');
  assert.equal(k.total.in, sum('in')); assert.equal(k.total.cr, sum('cr'));
  assert.equal(v.periods.all.total.sum, k.total.sum, '모든 하네스 합계에도 든다');
  // 기간: U6(오늘) 500만 오늘, U5(5일 전)는 7일
  assert.equal(codexOf(v, 'today').models.find((m) => m.deleted).sum, 500);
  assert.equal(codexOf(v, 'd7').models.find((m) => m.deleted).sum, 9500);
  // 일별: 따로 쌓는 이름
  const d = v.daily;
  const sumArr = (a) => (a || []).reduce((x, y) => x + y, 0);
  assert.equal(sumArr(d.kinds[DELETED_SERIES]), 9500);
  assert.equal(sumArr(d.kinds.codex), k.total.sum - 9500);
  // 자료원: 보관 수·지워진 수, 파일 수에는 state DB를 넣지 않는다
  assert.equal(v.src.codex.archived, 2); assert.equal(v.src.codex.files, 4); assert.equal(v.src.codex.deleted, 2);
});

test('Codex 자체 합계: rollout이 있는 스레드와 겹치지 않는다(이름·옛 이름 앞 UUID·압축 끝), 목록이 바뀌면 따라 바뀐다', async () => {
  const { H, p1 } = home();
  const names = [p1].map((p) => path.basename(p).toLowerCase());
  const rows = readCodexStateDb(path.join(H.codex, 'state_5.sqlite'), names);
  assert.deepEqual(rows.map((r) => r.sid).sort(), [U(2), U(3), U(4), U(5), U(6)].sort(), 'p1만 있다고 하면 나머지(0 빼고)가 지워진 것');
  let r = await scanAll(null, { codex: H.codex }, { pauseMs: 0 });
  assert.equal(codexOf(viewOf(r.cache, NOW)).models.find((m) => m.deleted).sum, 9500);
  // c1 rollout을 지우면 c1(3120)이 지워진 몫으로 옮겨 가고, rollout 몫에서는 빠진다(겹치지 않음)
  fs.rmSync(p1);
  r = await scanAll(r.cache, { codex: H.codex }, { pauseMs: 0 });
  const k = codexOf(viewOf(r.cache, NOW));
  assert.equal(k.models.find((m) => m.deleted).sum, 9500 + 3120);
  // 다시 읽어도 늘지 않는다(바뀐 것 없음)
  r = await scanAll(r.cache, { codex: H.codex }, { pauseMs: 0 });
  assert.equal(codexOf(viewOf(r.cache, NOW)).models.find((m) => m.deleted).sum, 9500 + 3120);
  assert.equal(r.changed, false);
  // state DB가 없어지면 그 몫도 빠진다
  fs.rmSync(path.join(H.codex, 'state_5.sqlite'));
  r = await scanAll(r.cache, { codex: H.codex }, { pauseMs: 0 });
  assert.equal(codexOf(viewOf(r.cache, NOW)).models.find((m) => m.deleted), undefined);
});

test('Codex: 보관과 살아 있는 rollout의 같은 응답은 한 번만(어느 쪽을 먼저 읽어도)', async () => {
  const { H, p1, p2 } = home();
  for (const newer of [p1, p2]) {
    const t = new Date(NOW + (newer === p1 ? 5000 : 9000));
    fs.utimesSync(newer, t, t);
    const r = await scanAll(null, { codex: H.codex }, { pauseMs: 0 });
    const roll = codexOf(viewOf(r.cache, NOW)).models.filter((m) => !m.deleted);
    assert.equal(roll.reduce((a, m) => a + m.n, 0), 5);
    assert.equal(roll.reduce((a, m) => a + m.cr, 0), 2800);
  }
});

test('Codex 옛 이름 <스레드>_<둘째>의 세션 ID는 앞 UUID, 옛 캐시의 세션 ID도 고친다', async () => {
  assert.equal(codexSidOf('x/rollout-2026-10-05T22-52-10-' + U(4) + '_' + U(40) + '.jsonl'), U(4));
  assert.equal(codexSidOf('x/rollout-2026-10-05T22-52-10-' + U(4) + '_' + U(40) + '.jsonl.zst'), U(4));
  assert.equal(codexSidOf('x/rollout-2026-10-05T22-52-10-' + U(9) + '.jsonl'), U(9));
  const { H, p4 } = home();
  const r = await scanAll(null, { codex: H.codex }, { pauseMs: 0 });
  r.cache.files['codex:' + p4].sid = U(40); // 옛 규칙으로 쓴 캐시
  const r2 = await scanAll(JSON.parse(JSON.stringify(r.cache)), { codex: H.codex }, { pauseMs: 0 });
  assert.equal(r2.cache.files['codex:' + p4].sid, U(4));
});

test('OmO 하위 작업 기록은 한 번만 센다(세션 폴더의 복사본과 겹치지 않고, logs·dag는 세지 않음)', async () => {
  const { H } = home();
  const dirs = omoChildDirs(path.join(path.dirname(H.omo), 'projects'));
  assert.equal(dirs.length, 2);
  const r = await scanAll(null, { omo: H.omo }, { pauseMs: 0 });
  const v = viewOf(r.cache, NOW);
  const k = omoOf(v);
  // m1, k1(세션과 하위 둘 다에 있음 → 한 번), k2, k3
  assert.equal(k.total.n, 4);
  assert.equal(k.total.in, 2 + 1 + 3 + 5);
  assert.equal(k.total.cr, 4000 + 100 + 300 + 500);
  assert.equal(v.src.omo.children, 2);
  assert.equal(v.src.omo.files, 3);
  // 다시 읽어도 같다
  const r2 = await scanAll(r.cache, { omo: H.omo }, { pauseMs: 0 });
  assert.equal(omoOf(viewOf(r2.cache, NOW)).total.n, 4);
});

test('ChatGPT 계정 합계: account/usage/read 꼴 읽기(숫자·날짜만)', () => {
  const v = codexAccountUsageOf({ summary: { lifetimeTokens: 12345, peakDailyTokens: 900, accountId: 'x' }, dailyUsageBuckets: [{ startDate: '2026-12-01', tokens: 10 }, { startDate: 'bad', tokens: 1 }, { startDate: '2026-11-30', tokens: -1 }, { startDate: '2026-11-29', tokens: 20 }], threadUsage: null }, 5);
  assert.deepEqual(v, { at: 5, lifetime: 12345, peakDaily: 900, daily: [{ day: '2026-11-29', tokens: 20 }, { day: '2026-12-01', tokens: 10 }] });
  assert.equal(codexAccountUsageOf(null), null);
  assert.equal(codexAccountUsageOf({ summary: {}, dailyUsageBuckets: [] }), null);
  assert.equal(codexAccountUsageOf({ dailyUsageBuckets: [{ startDate: '2026-12-01', tokens: 7 }] }).lifetime, 7);
});

test('ChatGPT 계정 합계: 가짜 앱 서버로 부르기, 10분 안에는 다시 묻지 않음, 실패는 조용히', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-p435-'));
  const fake = put(path.join(dir, 'fake-codex.mjs'), `
process.stdin.setEncoding('utf8'); let b = '';
process.stdin.on('data', (d) => { b += d; let i; while ((i = b.indexOf('\\n')) >= 0) { const l = b.slice(0, i); b = b.slice(i + 1); const o = JSON.parse(l);
  if (o.id === 1) process.stdout.write(JSON.stringify({ id: 1, result: {} }) + '\\n');
  if (o.id === 2) process.stdout.write(JSON.stringify({ id: 2, result: o.method === 'account/usage/read' ? { summary: { lifetimeTokens: 77 }, dailyUsageBuckets: [{ startDate: '2026-12-01', tokens: 77 }] } : {} }) + '\\n'); } });
`);
  const cmd = '"' + process.execPath + '" "' + fake + '"';
  const v = await codexAppServerCall({ command: cmd, method: 'account/usage/read', parse: (x) => codexAccountUsageOf(x, 1), timeoutMs: 15000 });
  assert.deepEqual(v, { at: 1, lifetime: 77, peakDaily: null, daily: [{ day: '2026-12-01', tokens: 77 }] });
  // TokenUsage: 쪽을 열 때만, 10분 안에는 한 번
  let calls = 0; let fail = true;
  const seen = [];
  const t = new TokenUsage({ dataDir: dir, homes: null, account: async () => { calls++; if (fail) throw new Error('no'); return { at: 1, lifetime: 5, daily: [] }; }, broadcast: (e, x) => seen.push([e, x]) });
  assert.equal(t.get().account, null);
  await t.accountBusy;
  assert.equal(calls, 1); assert.equal(t.status().account, null, '실패하면 값 없음(창이 숨긴다)');
  fail = false;
  t.get(); await t.accountBusy; assert.equal(calls, 1, '10분 안에는 다시 묻지 않음');
  t.accountTriedAt = Date.now() - 11 * 60 * 1000;
  t.get(); await t.accountBusy;
  assert.equal(calls, 2); assert.equal(t.status().account.lifetime, 5);
  assert.ok(seen.some(([e, x]) => e === 'tokens.updated' && x.account), '값이 오면 tokens.updated');
  // 계정 함수가 없으면 묻지 않음
  const t2 = new TokenUsage({ dataDir: dir, homes: null });
  assert.equal(t2.get().account, null);
});

test('계정 합계를 물을 명령: 시험 판·가짜 홈·끔은 묻지 않음', () => {
  assert.equal(tokenAccountOf({}, { ATRIUM_TOKENS_ACCOUNT: 'none' }), null);
  assert.equal(tokenAccountOf({}, { ATRIUM_TOKENS_ACCOUNT: 'node fake.mjs' }), 'node fake.mjs');
  assert.equal(tokenAccountOf({}, { ATRIUM_TOKENS_ROOT: 'x' }), null);
  assert.equal(tokenAccountOf({}, { ATRIUM_CLAUDE_PROJECTS: 'x' }), null);
  assert.equal(tokenAccountOf({}, { NODE_TEST_CONTEXT: '1' }), null);
  assert.equal(tokenAccountOf({ usageProbe: false }, {}, { codex: 'x' }), null);
  assert.equal(tokenAccountOf({ usageCodexCommand: 'mycodex' }, {}, { codex: 'x' }), 'mycodex');
  assert.equal(tokenAccountOf({}, {}, { codex: 'x' }), 'codex');
});

test('캐시는 그대로 이어 읽는다(지워진 몫의 여섯째 칸이 JSON을 오가도 같은 값)', async () => {
  const { H } = home();
  const r = await scanAll(emptyCache(), { codex: H.codex }, { pauseMs: 0 });
  const again = viewOf(JSON.parse(JSON.stringify(r.cache)), NOW);
  assert.equal(codexOf(again).models.find((m) => m.deleted).sum, 9500);
});
