// P415 단위 시험: 토큰 사용량 대시보드의 기록 읽개(종류마다 가짜 기록). 실제 하네스 기록은 읽지 않는다.
// - 종류마다 응답·입력·출력·캐시 읽기·캐시 쓰기·세션 수, 겹친 응답(이어 가기 복사·같은 줄 거듭·하위 스레드 복사)은 한 번만
// - 늘어난 만큼만 읽기, 다시 쓴 파일은 그 몫을 지우고 다시, 지운 파일의 몫은 남김, 기간(오늘·7일·30일·전체)과 일별 합
// - 불변식(PLAN의 주 스레드 막힘): 판 쪽 모듈(token-usage.mjs)은 기록 읽개를 정적으로 부르지 않는다(읽기는 worker thread에서만)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import { scanAll, viewOf, dayOf, lastDays, hash53, readLines, pbFields, TOKEN_KINDS } from '../src/token-usage-read.mjs';
import { TokenUsage, tokenHomesOf, tokenHomesUnder } from '../src/token-usage.mjs';
import { until } from './wait.mjs';

const NOW = Date.now();
const DAY = 86400000;
const iso = (ms) => new Date(ms).toISOString();
const T0 = NOW - 2 * 60 * 1000; // 오늘(2분 전)
const T3 = NOW - 3 * DAY; // 7일 안
const T20 = NOW - 20 * DAY; // 30일 안
const T90 = NOW - 90 * DAY; // 전체에만
const put = (f, text) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); return f; };
const jl = (rows) => rows.map((r) => JSON.stringify(r)).join('\n') + '\n';

// protobuf 쓰개(시험 자료용)
const vint = (n) => { const b = []; do { let x = n % 128; n = Math.floor(n / 128); if (n) x |= 128; b.push(x); } while (n); return Buffer.from(b); };
const pv = (no, v) => Buffer.concat([vint(no * 8), vint(v)]);
const pb = (no, buf) => { const b = Buffer.isBuffer(buf) ? buf : Buffer.from(String(buf)); return Buffer.concat([vint(no * 8 + 2), vint(b.length), b]); };
const msg = (...parts) => Buffer.concat(parts);

const claudeLine = (o) => ({ type: 'assistant', timestamp: iso(o.at), requestId: o.req, uuid: o.uuid || o.req, isSidechain: false, message: { id: o.id, model: o.model, role: 'assistant', usage: { input_tokens: o.in, output_tokens: o.out, cache_read_input_tokens: o.cr || 0, cache_creation_input_tokens: o.cw || 0 } } });
const tc = (at, model) => ({ timestamp: iso(at), type: 'turn_context', payload: { model, cwd: 'C:\\x' } });
const tok = (at, total, last) => ({ timestamp: iso(at), type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { input_tokens: total[0], cached_input_tokens: total[1], output_tokens: total[2], cache_write_input_tokens: 0, total_tokens: total[0] + total[2] }, last_token_usage: last ? { input_tokens: last[0], cached_input_tokens: last[1], output_tokens: last[2] } : undefined } } });
const piMsg = (id, at, model, u) => ({ type: 'message', id, parentId: null, timestamp: iso(at), message: { role: 'assistant', model, provider: 'p', usage: { input: u[0], output: u[1], cacheRead: u[2], cacheWrite: u[3], totalTokens: u[0] + u[1] + u[2] + u[3] }, timestamp: at } });

function fakeHome() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-p415-'));
  const H = tokenHomesUnder(root);
  // Claude: 세션 s1(같은 응답이 두 줄, <synthetic> 하나), s1의 하위 에이전트, s2(이어 가기: s1의 첫 응답을 복사해 가진다), 옛날 세션 s3
  const p = path.join(H.claude[0], 'C--proj');
  put(path.join(p, 's1.jsonl'), jl([
    { type: 'user', timestamp: iso(T0), message: { role: 'user', content: 'hi' } },
    claudeLine({ at: T0, id: 'm1', req: 'r1', model: 'claude-opus-5-5', in: 10, out: 100, cr: 1000, cw: 50 }),
    claudeLine({ at: T0, id: 'm1', req: 'r1', model: 'claude-opus-5-5', in: 10, out: 100, cr: 1000, cw: 50 }),
    claudeLine({ at: T0, id: 'm2', req: 'r2', model: '<synthetic>', in: 0, out: 0 }),
    claudeLine({ at: T3, id: 'm3', req: 'r3', model: 'claude-haiku-5-5', in: 5, out: 20, cr: 200 }),
  ]));
  put(path.join(p, 's1', 'subagents', 'agent-a1.jsonl'), jl([claudeLine({ at: T0, id: 'm4', req: 'r4', model: 'claude-haiku-5-5', in: 1, out: 2, cr: 3, cw: 4 })]));
  put(path.join(p, 's2.jsonl'), jl([claudeLine({ at: T0, id: 'm1', req: 'r1', model: 'claude-opus-5-5', in: 10, out: 100, cr: 1000, cw: 50 }), claudeLine({ at: T20, id: 'm5', req: 'r5', model: 'claude-opus-5-5', in: 7, out: 70, cr: 700 })]));
  put(path.join(p, 's3.jsonl'), jl([claudeLine({ at: T90, id: 'm6', req: 'r6', model: 'claude-sonnet-5-5', in: 1, out: 1 })]));
  // Codex: 세션 c1(.jsonl, 같은 사건이 거듭 옴), 하위 스레드 c2(앞부분이 c1 복사본), 옛 세션 c3(.jsonl.zst)
  const day = path.join(H.codex, 'sessions', '2026', '11', '30');
  const c1 = 'aaaaaaaa-0000-7000-8000-000000000001', c2 = 'aaaaaaaa-0000-7000-8000-000000000002', c3 = 'aaaaaaaa-0000-7000-8000-000000000003';
  const e1 = tok(T0, [1000, 800, 50]);
  put(path.join(day, 'rollout-2026-11-30T00-00-00-' + c1 + '.jsonl'), jl([tc(T0, 'gpt-6.2-sol'), e1, e1, tok(T0 + 1000, [3000, 2500, 120])]));
  put(path.join(day, 'rollout-2026-11-30T00-00-01-' + c2 + '.jsonl'), jl([tc(T0, 'gpt-6.2-sol'), e1, tc(T0 + 2000, 'gpt-6.2-astra'), tok(T0 + 3000, [1500, 1000, 70])]));
  put(path.join(day, 'rollout-2026-08-01T00-00-00-' + c3 + '.jsonl.zst'), zlib.zstdCompressSync(Buffer.from(jl([tc(T90, 'gpt-6-astra'), tok(T90, [400, 100, 10])]))));
  // AGY: 대화 하나(생성 둘, 단계 시각)
  fs.mkdirSync(path.join(H.agy, 'conversations'), { recursive: true });
  const adb = new DatabaseSync(path.join(H.agy, 'conversations', 'g1.db'));
  adb.exec('CREATE TABLE steps (idx integer PRIMARY KEY, metadata blob); CREATE TABLE gen_metadata (idx integer PRIMARY KEY, data blob, size integer)');
  const stepMeta = (sec) => msg(pb(1, msg(pv(1, sec), pv(2, 5))));
  adb.prepare('INSERT INTO steps VALUES (?, ?)').run(0, stepMeta(Math.floor(T3 / 1000)));
  adb.prepare('INSERT INTO steps VALUES (?, ?)').run(2, stepMeta(Math.floor(T0 / 1000)));
  const gen = (step, inp, out, cr, name) => msg(pb(4, 'exec'), pb(1, msg(pv(3, 1320), pb(4, msg(pv(1, 1320), pv(2, inp), pv(3, out), ...(cr ? [pv(5, cr)] : []), pv(6, 24))), pb(19, 'gemini-x-n'), pb(20, msg(pb(1, 'last_step_index'), pb(2, String(step)))), pb(21, name))));
  adb.prepare('INSERT INTO gen_metadata VALUES (?, ?, 0)').run(0, gen(0, 12000, 100, 0, 'Gemini Test (Low)'));
  adb.prepare('INSERT INTO gen_metadata VALUES (?, ?, 0)').run(1, gen(2, 2000, 50, 10000, 'Gemini Test (Low)'));
  adb.close();
  // omo: 세션 o1, 갈라 연 세션 o2(o1의 응답을 복사), pi: p1
  put(path.join(H.omo, '--C--x--', '2026-11-30T00-00-00-000Z_o1.jsonl'), jl([{ type: 'session', id: 'o1', timestamp: iso(T0) }, piMsg('e1', T0, 'claude-opus-5-5', [2, 300, 0, 4000]), piMsg('e2', T3, 'gpt-5.6-sol', [100, 10, 20, 0])]));
  put(path.join(H.omo, '--C--x--', '2026-11-30T01-00-00-000Z_o2.jsonl'), jl([{ type: 'session', id: 'o2', timestamp: iso(T0) }, piMsg('e1', T0, 'claude-opus-5-5', [2, 300, 0, 4000])]));
  put(path.join(H.pi, '--C--y--', '2026-11-30T00-00-00-000Z_p1.jsonl'), jl([piMsg('q1', T0, 'deepseek-flash', [9, 9, 9, 0])]));
  // opencode: 세션 둘
  fs.mkdirSync(path.dirname(H.opencode), { recursive: true });
  const odb = new DatabaseSync(H.opencode);
  odb.exec('CREATE TABLE session_message (id text, session_id text, type text, seq integer, time_created integer, time_updated integer, data text)');
  const om = odb.prepare('INSERT INTO session_message VALUES (?, ?, ?, 0, ?, ?, ?)');
  om.run('a', 'ses_1', 'assistant', T0, T0, JSON.stringify({ model: { id: 'deepseek/v4-flash', providerID: 'og' }, tokens: { input: 900, output: 10, reasoning: 5, cache: { read: 100, write: 0 } } }));
  om.run('b', 'ses_1', 'user', T0, T0, JSON.stringify({ text: 'x' }));
  om.run('c', 'ses_2', 'assistant', T20, T20, JSON.stringify({ model: { id: 'deepseek/v4-flash' }, tokens: { input: 100, output: 1, reasoning: 0, cache: { read: 0, write: 7 } } }));
  odb.close();
  // Hermes: 세션 둘, 한 세션은 모델 둘
  fs.mkdirSync(H.hermes, { recursive: true });
  const hdb = new DatabaseSync(path.join(H.hermes, 'state.db'));
  hdb.exec('CREATE TABLE sessions (id text PRIMARY KEY, started_at real); CREATE TABLE session_model_usage (session_id text, model text, api_call_count integer, input_tokens integer, output_tokens integer, cache_read_tokens integer, cache_write_tokens integer, first_seen real, last_seen real)');
  hdb.prepare('INSERT INTO sessions VALUES (?, ?)').run('h1', T0 / 1000);
  hdb.prepare('INSERT INTO sessions VALUES (?, ?)').run('h2', T3 / 1000);
  const hu = hdb.prepare('INSERT INTO session_model_usage VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
  hu.run('h1', 'gpt-6.2-sol', 3, 300, 30, 3000, 0, T0 / 1000, T0 / 1000);
  hu.run('h1', 'claude-opus-5-5', 1, 10, 1, 0, 100, T0 / 1000, T0 / 1000);
  hu.run('h2', 'gpt-6.2-sol', 2, 200, 20, 0, 0, T3 / 1000, T3 / 1000);
  hdb.close();
  // dsh: 세션 하나(zstd 프레임)
  put(path.join(H.dsh, 'sessions', '--C--x--', 'd1', 'session.v4.jsonl.zstd'), zlib.zstdCompressSync(Buffer.from(jl([
    { type: 'session', id: 'd1', time: T0 },
    { type: 'model/selection', time: T0, data: { provider: 'og', model: 'deepseek/v4-flash' } },
    { type: 'assistant/message', time: T0, data: { message: { role: 'assistant', source: { kind: 'model', model: 'deepseek/v4-flash' } }, usage: { inputTokens: 8000, outputTokens: 60, totalTokens: 8060 } } },
  ]))));
  // 파일 시각을 고정한다(읽기는 최근 파일부터라 겹친 응답은 더 최근 파일 = 이어 간·갈라 연 세션 몫이 된다)
  const at = (f, ms) => fs.utimesSync(f, new Date(ms), new Date(ms));
  at(path.join(p, 's3.jsonl'), NOW - 120000); at(path.join(p, 's1', 'subagents', 'agent-a1.jsonl'), NOW - 90000); at(path.join(p, 's1.jsonl'), NOW - 60000); at(path.join(p, 's2.jsonl'), NOW - 30000);
  at(path.join(day, 'rollout-2026-11-30T00-00-00-' + c1 + '.jsonl'), NOW - 60000); at(path.join(day, 'rollout-2026-11-30T00-00-01-' + c2 + '.jsonl'), NOW - 30000);
  at(path.join(H.omo, '--C--x--', '2026-11-30T00-00-00-000Z_o1.jsonl'), NOW - 60000); at(path.join(H.omo, '--C--x--', '2026-11-30T01-00-00-000Z_o2.jsonl'), NOW - 30000);
  return { root, H, p, day, c1 };
}

const find = (v, period, kind, model) => { const k = v.periods[period].kinds.find((x) => x.kind === kind); if (!k) return null; return model ? k.models.find((m) => m.model === model) || null : k.total; };
const pick = (x) => (x ? [x.n, x.in, x.out, x.cr, x.cw, x.s] : null);

test('P415 종류마다 응답·토큰·세션을 세고 겹친 응답은 한 번만 센다', async () => {
  const { root, H } = fakeHome();
  try {
    const r = await scanAll(null, H, { now: NOW });
    assert.deepEqual(Object.keys(r.cache.src).sort(), [...TOKEN_KINDS].sort());
    for (const k of TOKEN_KINDS) assert.equal(r.cache.src[k].status, 'ok', k);
    const v = viewOf(r.cache, NOW);
    // Claude: m1(s1에 두 줄·s2 복사 → 한 번, 더 최근인 s2 몫), <synthetic> 뺌, 하위 에이전트는 s1 세션 몫
    assert.deepEqual(pick(find(v, 'all', 'claude', 'claude-opus-5-5')), [2, 17, 170, 1700, 50, 1]);
    assert.deepEqual(pick(find(v, 'all', 'claude', 'claude-haiku-5-5')), [2, 6, 22, 203, 4, 1]);
    assert.deepEqual(pick(find(v, 'all', 'claude')), [5, 24, 193, 1903, 54, 3]);
    assert.equal(find(v, 'all', 'claude', '<synthetic>'), null);
    // Codex: 누적 합 차. c1: 1000/800/50 → +2000/1700/70. 거듭 온 사건은 한 번. c2: 복사된 첫 사건은 건너뛰고 1500/1000/70의 차(500/200/20)를 새 모델로
    assert.deepEqual(pick(find(v, 'all', 'codex', 'gpt-6.2-sol')), [2, 500, 120, 2500, 0, 2], '복사된 첫 사건은 최근 파일(c2)이 한 번 센다');
    assert.deepEqual(pick(find(v, 'all', 'codex', 'gpt-6.2-astra')), [1, 300, 20, 200, 0, 1]);
    assert.deepEqual(pick(find(v, 'all', 'codex', 'gpt-6-astra')), [1, 300, 10, 100, 0, 1], '.jsonl.zst도 읽는다');
    // AGY: 입력(캐시 아님)·출력·캐시 읽기, 모델 이름, 단계 시각
    assert.deepEqual(pick(find(v, 'all', 'agy', 'Gemini Test (Low)')), [2, 14000, 150, 10000, 0, 1]);
    assert.deepEqual(pick(find(v, 'today', 'agy')), [1, 2000, 50, 10000, 0, 1], '생성의 시각은 그 단계의 시각');
    // omo: 갈라 연 o2의 복사 응답은 한 번(최근 파일 o2 몫). pi
    assert.deepEqual(pick(find(v, 'all', 'omo')), [2, 102, 310, 20, 4000, 2]);
    assert.deepEqual(pick(find(v, 'all', 'pi', 'deepseek-flash')), [1, 9, 9, 9, 0, 1]);
    // opencode: assistant만, 출력 = output + reasoning
    assert.deepEqual(pick(find(v, 'all', 'opencode', 'deepseek/v4-flash')), [2, 1000, 16, 100, 7, 2]);
    // Hermes: 세션×모델 표, 응답 = api_call_count
    assert.deepEqual(pick(find(v, 'all', 'hermes', 'gpt-6.2-sol')), [5, 500, 50, 3000, 0, 2]);
    assert.deepEqual(pick(find(v, 'all', 'hermes')), [6, 510, 51, 3000, 100, 2]);
    // dsh
    assert.deepEqual(pick(find(v, 'all', 'dsh', 'deepseek/v4-flash')), [1, 8000, 60, 0, 0, 1]);
    // 합 = 네 값의 합, 전체 합은 종류 합
    const all = v.periods.all.total;
    assert.equal(all.sum, all.in + all.out + all.cr + all.cw);
    assert.equal(all.n, v.periods.all.kinds.reduce((a, k) => a + k.total.n, 0));
    assert.equal(all.s, v.periods.all.kinds.reduce((a, k) => a + k.total.s, 0), '세션은 종류마다 따로 센다');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('P415 기간(오늘·7일·30일·전체)과 일별 합', async () => {
  const { root, H } = fakeHome();
  try {
    const v = viewOf((await scanAll(null, H, { now: NOW })).cache, NOW);
    assert.deepEqual(pick(find(v, 'today', 'claude')), [2, 11, 102, 1003, 54, 2], '오늘: m1(s2)과 하위 에이전트 m4(s1)');
    assert.deepEqual(pick(find(v, 'd7', 'claude')), [3, 16, 122, 1203, 54, 2]);
    assert.deepEqual(pick(find(v, 'd30', 'claude')), [4, 23, 192, 1903, 54, 2]);
    assert.deepEqual(pick(find(v, 'all', 'claude')), [5, 24, 193, 1903, 54, 3]);
    assert.equal(find(v, 'today', 'codex', 'gpt-6-astra'), null, '90일 전 것은 전체에만');
    const L = v.daily.days.length;
    assert.equal(L, 91, 'P426: 90일 전 기록이 있어 일별은 그날부터 오늘까지');
    assert.equal(v.daily.days[L - 1], dayOf(NOW), '일별은 옛날부터 오늘까지');
    const todaySum = v.periods.today.total.sum;
    assert.equal(Object.values(v.daily.kinds).reduce((a, arr) => a + arr[L - 1], 0), todaySum, '일별 마지막 칸 = 오늘 합');
    assert.deepEqual(lastDays(NOW, 3).length, 3);
    // 종류는 합이 큰 차례, 모델도 합이 큰 차례
    const ks = v.periods.all.kinds.map((k) => k.total.sum);
    assert.deepEqual(ks, [...ks].sort((a, b) => b - a));
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('P415 늘어난 만큼만 읽고, 다시 쓴 파일은 그 몫만 다시, 없어진 파일의 몫은 뺀다', async () => {
  const { root, H, p } = fakeHome();
  try {
    const r1 = await scanAll(null, H, { now: NOW });
    const f1 = path.join(p, 's1.jsonl');
    const pos1 = r1.cache.files['claude:' + f1].pos;
    assert.equal(pos1, fs.statSync(f1).size, '완성된 줄 끝까지 읽음');
    const again = await scanAll(r1.cache, H, { now: NOW });
    assert.equal(again.changed, false, '바뀐 것이 없으면 읽지 않는다');
    // 덧붙임(마지막 줄은 아직 쓰는 중: 줄바꿈 없음)
    fs.appendFileSync(f1, JSON.stringify(claudeLine({ at: T0, id: 'm7', req: 'r7', model: 'claude-opus-5-5', in: 1, out: 1 })) + '\n' + '{"type":"assistant","partial');
    const r2 = await scanAll(again.cache, H, { now: NOW });
    assert.equal(r2.changed, true);
    assert.equal(r2.cache.files['claude:' + f1].pos, fs.statSync(f1).size - '{"type":"assistant","partial'.length, '찢긴 끝 줄은 다음에');
    assert.deepEqual(pick(find(viewOf(r2.cache, NOW), 'all', 'claude', 'claude-opus-5-5')), [3, 18, 171, 1700, 50, 2]);
    // 다시 씀(줄어듦): 그 파일 몫만 지우고 다시 읽는다. 겹침 해시도 놓아 m1을 다시 센다
    fs.writeFileSync(f1, jl([claudeLine({ at: T0, id: 'm1', req: 'r1', model: 'claude-opus-5-5', in: 10, out: 100, cr: 1000, cw: 50 })]));
    const r3 = await scanAll(r2.cache, H, { now: NOW });
    const v3 = viewOf(r3.cache, NOW);
    assert.deepEqual(pick(find(v3, 'all', 'claude', 'claude-opus-5-5')), [2, 17, 170, 1700, 50, 1], 's1을 다시 써도 m1은 한 번(s2 몫)');
    // 없어진 파일: 그 몫을 뺀다(리드 결정)
    fs.rmSync(path.join(p, 's3.jsonl'));
    const r4 = await scanAll(r3.cache, H, { now: NOW });
    assert.equal(r4.changed, true);
    assert.equal(find(viewOf(r4.cache, NOW), 'all', 'claude', 'claude-sonnet-5-5'), null, '지운 대화 기록의 몫은 빠진다');
    assert.equal(r4.cache.files['claude:' + path.join(p, 's3.jsonl')], undefined);
    // 다른 파일로 바뀜(크기는 같거나 크고 시각이 옛날): 처음부터 다시
    const f2 = path.join(p, 's2.jsonl');
    const old = r4.cache.files['claude:' + f2];
    fs.writeFileSync(f2, jl([claudeLine({ at: T20, id: 'm9', req: 'r9', model: 'claude-opus-5-5', in: 1000, out: 1, cr: 0 }), claudeLine({ at: T20, id: 'm10', req: 'r10', model: 'claude-opus-5-5', in: 1000, out: 1, cr: 0 }), { type: 'user', message: { content: 'x'.repeat(2000) } }]));
    const back = new Date(old.mtime - 60000); fs.utimesSync(f2, back, back);
    assert.ok(fs.statSync(f2).size >= old.pos);
    const r4b = await scanAll(r4.cache, H, { now: NOW });
    // 알려진 한계: s2가 처음 센 m1의 해시도 놓이는데, 같은 응답을 가진 s1은 이미 그 줄을 지나 읽어 m1은 빠진다(다시 쓴 파일은 드물다)
    assert.deepEqual(pick(find(viewOf(r4b.cache, NOW), 'd30', 'claude', 'claude-opus-5-5')), [2, 2000, 2, 0, 0, 1], 's2의 옛 몫(m1·m5) 대신 새 내용(m9·m10)');
    assert.equal(r4b.cache.files['claude:' + f2].h.length, 2);
    const r4c = { cache: r4b.cache };
    // SQLite(opencode)가 바뀌면 그 종류를 다시 읽는다(겹쳐 쌓지 않음)
    const odb = new DatabaseSync(H.opencode);
    odb.prepare('INSERT INTO session_message VALUES (?, ?, ?, 0, ?, ?, ?)').run('d', 'ses_2', 'assistant', T0, T0, JSON.stringify({ model: { id: 'deepseek/v4-flash' }, tokens: { input: 1, output: 1, reasoning: 0, cache: { read: 0, write: 0 } } }));
    odb.close();
    const r5 = await scanAll(r4c.cache, H, { now: NOW });
    assert.deepEqual(pick(find(viewOf(r5.cache, NOW), 'all', 'opencode')), [3, 1001, 17, 100, 7, 2]);
    // opencode 저장소째 없어지면 그 종류 몫이 모두 빠지고 기록 없음
    fs.rmSync(H.opencode);
    const r6 = await scanAll(r5.cache, H, { now: NOW });
    assert.equal(find(viewOf(r6.cache, NOW), 'all', 'opencode'), null);
    assert.equal(r6.cache.src.opencode.status, 'none');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('P415 없는 기록·깨진 기록', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-p415-'));
  try {
    const H = tokenHomesUnder(root);
    fs.mkdirSync(path.join(H.claude[0], 'x'), { recursive: true });
    put(path.join(H.claude[0], 'x', 'a.jsonl'), 'not json\n{"type":"assistant"}\n' + JSON.stringify(claudeLine({ at: T0, id: 'm', req: 'r', model: 'm', in: 1, out: 1 })) + '\n');
    put(H.opencode, 'not a sqlite file');
    const r = await scanAll(null, H, { now: NOW });
    assert.equal(r.cache.src.claude.status, 'ok');
    assert.equal(r.cache.src.codex.status, 'none', '폴더가 없으면 기록 없음');
    assert.equal(r.cache.src.opencode.status, 'error');
    assert.ok(r.cache.src.opencode.error);
    assert.deepEqual(pick(find(viewOf(r.cache, NOW), 'all', 'claude')), [1, 1, 1, 0, 0, 1]);
    // 홈을 주지 않은 종류는 off
    assert.equal((await scanAll(null, { claude: H.claude }, { now: NOW })).cache.src.codex.status, 'off');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('P415 작은 도구: 줄 읽기·해시·protobuf', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-p415-'));
  try {
    const f = put(path.join(root, 'a.jsonl'), 'a\nbb\n가나\nccc');
    const got = [];
    const end = readLines(f, 0, fs.statSync(f).size, (l) => got.push(l));
    assert.deepEqual(got, ['a', 'bb', '가나']);
    assert.equal(end, Buffer.byteLength('a\nbb\n가나\n'));
    // 버퍼(4MB)보다 긴 줄과 버퍼 경계에 걸친 줄
    const big = 'x'.repeat(5 * 1024 * 1024);
    const g = put(path.join(root, 'b.jsonl'), 'one\n' + big + '\n' + 'y'.repeat(4 * 1024 * 1024 - 10) + '\ntwo\nhalf');
    const lens = [];
    const end2 = readLines(g, 0, fs.statSync(g).size, (l) => lens.push(l.length));
    assert.deepEqual(lens, [3, big.length, 4 * 1024 * 1024 - 10, 3]);
    assert.equal(end2, fs.statSync(g).size - 4, '끝의 덜 쓴 줄은 남긴다');
    const again = []; readLines(f, 2, fs.statSync(f).size, (l) => again.push(l));
    assert.deepEqual(again, ['bb', '가나'], '같은 공유 버퍼로 다른 파일도');
    assert.notEqual(hash53('m1:r1'), hash53('m1:r2'));
    assert.ok(Number.isSafeInteger(hash53('x'.repeat(500))));
    assert.deepEqual(pbFields(msg(pv(1, 300), pb(2, 'hi'))).map(([n, v]) => [n, Buffer.isBuffer(v) ? v.toString() : v]), [[1, 300], [2, 'hi']]);
    assert.throws(() => pbFields(Buffer.from([0x0a, 0x09, 1])), /pb/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('P415 읽을 자리: 시험 판은 실제 기록을 읽지 않는다', async () => {
  assert.equal(tokenHomesOf({}, { ATRIUM_CLAUDE_PROJECTS: 'C:\\t' }), null, '대화 기록을 따로 준 시험 판');
  assert.equal(tokenHomesOf({}, { NODE_TEST_CONTEXT: 'child' }), null, '단위 시험');
  assert.equal(tokenHomesOf({}, { ATRIUM_TOKENS: 'none' }), null);
  const h = tokenHomesOf({}, { ATRIUM_TOKENS_ROOT: 'C:\\fake', ATRIUM_CLAUDE_PROJECTS: 'C:\\t' });
  assert.deepEqual(h, tokenHomesUnder(path.resolve('C:\\fake')), '가짜 홈이 먼저');
  const real = tokenHomesOf({ agyHome: 'D:\\agy' }, { USERPROFILE: os.homedir() });
  assert.equal(real.agy, 'D:\\agy');
  assert.ok(real.claude[0].endsWith(path.join('.claude', 'projects')));
});

test('P415 불변식: 판 쪽 모듈은 기록 읽개를 정적으로 부르지 않는다(읽기는 worker thread에서만)', async () => {
  const src = fs.readFileSync(new URL('../src/token-usage.mjs', import.meta.url), 'utf8');
  const staticImports = src.split('\n').filter((l) => /^import /.test(l)).join('\n');
  assert.doesNotMatch(staticImports, /token-usage-read/);
  assert.match(src, /new Worker\(new URL\('\.\/token-usage-worker\.mjs'/);
  const be = fs.readFileSync(new URL('../src/backend.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(be, /token-usage-read/, 'backend.mjs도 읽개를 부르지 않는다');
});

test('P415 판 서비스: 낡았을 때만 worker로 고치고 tokens.updated를 보낸다', async () => {
  const { root, H } = fakeHome();
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-p415-data-'));
  try {
    const events = [];
    const tu = new TokenUsage({ dataDir: data, homes: H, broadcast: (e, v) => events.push([e, v]), minAgeMs: 60000 });
    const s0 = tu.get();
    assert.equal(s0.on, true);
    assert.equal(s0.scanning, true, '처음 열면 곧바로 고치기를 시작하고 지금 값(없음)을 준다');
    assert.equal(s0.view, null);
    await until(() => events.some(([e]) => e === 'tokens.updated'), { timeoutMs: 30000 });
    const st = events.find(([e]) => e === 'tokens.updated')[1];
    assert.equal(st.error, null);
    assert.ok(st.view.periods.all.kinds.length >= 8);
    assert.ok(fs.existsSync(path.join(data, 'token-usage.json')), '캐시 파일');
    const s1 = tu.get();
    assert.equal(s1.scanning, false, '새 값이면 다시 읽지 않는다');
    assert.equal(tu.get({ refresh: true }).scanning, true, 'refresh면 다시');
    await tu.scanning;
    const off = new TokenUsage({ dataDir: data, homes: null });
    assert.deepEqual([off.get().on, off.get().scanning], [false, false], '읽지 않는 판');
  } finally { fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(data, { recursive: true, force: true }); }
});

test('P415 깨졌거나 옛 꼴인 캐시는 처음부터 다시 짓는다(판을 넘어뜨리지 않는다)', async () => {
  const { root, H } = fakeHome();
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-p415-data-'));
  try {
    const good = viewOf((await scanAll(null, H, { now: NOW })).cache, NOW).periods.all.total;
    for (const bad of [{ v: 0, files: { x: 1 } }, { v: 1, files: [] }, { v: 1, files: { a: null, b: { k: 'nope', d: {} }, c: { k: 'claude', d: 5 }, d: { k: 'claude', d: {}, h: 'x' } } }, 'str', 42, null]) {
      const r = await scanAll(bad, H, { now: NOW });
      assert.deepEqual(viewOf(r.cache, NOW).periods.all.total, good, JSON.stringify(bad));
    }
    // 판 서비스: 캐시 파일이 JSON이 아니어도 다시 짓는다
    fs.writeFileSync(path.join(data, 'token-usage.json'), '{"v":1,"files":{"a":');
    const tu = new TokenUsage({ dataDir: data, homes: H });
    const st = await tu.scan();
    assert.equal(st.error, null);
    assert.deepEqual(st.view.periods.all.total, good);
    assert.doesNotThrow(() => JSON.parse(fs.readFileSync(path.join(data, 'token-usage.json'), 'utf8')));
  } finally { fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(data, { recursive: true, force: true }); }
});

test('P415 최근 파일부터 읽고, 중간 합을 보이고, 멈추면 읽은 데까지 남겨 다음에 이어 읽는다', async () => {
  const { root, H, p } = fakeHome();
  try {
    // 파일 시각: s3(옛날) < s2 < s1(최근)
    const set = (f, ms) => fs.utimesSync(f, new Date(ms), new Date(ms));
    set(path.join(p, 's3.jsonl'), T90); set(path.join(p, 's2.jsonl'), T20); set(path.join(p, 's1.jsonl'), T0);
    const order = [];
    let n = 0;
    const r = await scanAll(null, { claude: H.claude }, { now: NOW, sliceMs: 0, pauseMs: 0, onProgress: () => {}, shouldStop: () => n++ >= 2 });
    assert.equal(r.stopped, true);
    assert.equal(r.done, 2);
    for (const [k, f] of Object.entries(r.cache.files)) if (f.size) order.push(path.basename(k));
    assert.ok(order.includes('s1.jsonl') && !order.includes('s3.jsonl'), '최근 파일부터: ' + order.join(','));
    const r2 = await scanAll(r.cache, { claude: H.claude }, { now: NOW });
    assert.equal(r2.stopped, false);
    const full = viewOf((await scanAll(null, { claude: H.claude }, { now: NOW })).cache, NOW).periods.all.total;
    assert.deepEqual(viewOf(r2.cache, NOW).periods.all.total, full, '멈췄다 이어 읽어도 같은 합');
    // 중간 합: partialEveryMs마다 그때까지의 캐시
    const parts = [];
    await scanAll(null, H, { now: NOW, sliceMs: 0, pauseMs: 0, partialEveryMs: -1, onPartial: (c, pr) => parts.push([viewOf(c, NOW).periods.all.total.n, pr.done, pr.total]) });
    assert.ok(parts.length >= 2, '중간 합을 여러 번');
    assert.ok(parts.every(([, d, t]) => d < t));
    for (let i = 1; i < parts.length; i++) assert.ok(parts[i][0] >= parts[i - 1][0], '중간 합은 줄지 않는다');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('P415 쪽을 닫거나 창이 사라지거나 판이 끝나면 worker를 깔끔하게 멈춘다', async () => {
  const { root, H, p } = fakeHome();
  // 파일을 많이 만들어 고치기가 길게(파일마다 쉬기)
  for (let i = 0; i < 60; i++) put(path.join(p, 'many', 'x' + i + '.jsonl'), jl([claudeLine({ at: T0, id: 'k' + i, req: 'q' + i, model: 'claude-haiku-5-5', in: 1, out: 1 })]));
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-p415-data-'));
  try {
    const events = [];
    const tu = new TokenUsage({ dataDir: data, homes: H, broadcast: (e, v) => events.push([e, v]), sliceMs: 0, pauseMs: 30 });
    tu.get();
    await until(() => events.some(([e]) => e === 'tokens.progress'), { timeoutMs: 20000 });
    const st = await tu.close();
    assert.equal(st.scanning, false, '쪽을 닫으면 멈춘다');
    assert.equal(st.partial, true, '다 읽지 않은 값은 중간 합');
    assert.ok(tu.stats.stopped && tu.stats.done < tu.stats.files, JSON.stringify(tu.stats));
    assert.ok(fs.existsSync(path.join(data, 'token-usage.json')), '멈출 때 읽은 데까지 캐시를 쓴다');
    assert.equal(tu.worker, null);
    // 다시 열면(중간 합이라 낡음) 이어서 끝까지
    tu.get();
    const done = await tu.scanning;
    assert.equal(done.partial, false);
    assert.equal(find(done.view, 'all', 'claude', 'claude-haiku-5-5').n, 2 + 60);
    // 쪽을 연 창이 사라짐: tokens.get이 leaseMs 동안 없으면 멈춘다
    // 창이 사라졌는지 보는 검사는 최소 1초 간격이다(token-usage.mjs). 읽기가 그보다 확실히 길도록 쉼을 늘린다(30ms면 빠른 PC에서 1초 전에 끝나 흔들렸다)
    const tu2 = new TokenUsage({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-p415-data-')), homes: H, sliceMs: 0, pauseMs: 150, leaseMs: 300 });
    tu2.get();
    const s2 = await tu2.scanning;
    assert.equal(s2.partial, true, '보는 창이 없으면 끝까지 읽지 않는다');
    fs.rmSync(tu2.cacheFile, { force: true });
    // 판이 끝남
    const tu3 = new TokenUsage({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-p415-data-')), homes: H, sliceMs: 0, pauseMs: 30 });
    tu3.get();
    await new Promise((r) => setTimeout(r, 100));
    const s3 = await tu3.stop();
    assert.equal(s3.scanning, false);
    assert.equal(tu3.worker, null);
  } finally { fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(data, { recursive: true, force: true }); }
});

test('P415 readAgyDb도 SQLITE_BUSY 방지를 위해 PRAGMA busy_timeout을 둔다', () => {
  const src = fs.readFileSync(new URL('../src/token-usage-read.mjs', import.meta.url), 'utf8');
  const fn = src.slice(src.indexOf('export function readAgyDb('), src.indexOf('export function readOpencodeDb('));
  assert.match(fn, /PRAGMA busy_timeout = 500/);
});
