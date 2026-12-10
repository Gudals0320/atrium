// u50e611 단위 시험: OmO가 Claude 구독으로 쓴 토큰을 OmO로만 센다(가짜 기록, 실제 하네스 기록은 읽지 않는다).
// - OmO의 anthropic-subscription 제공자는 Claude Agent SDK로 Claude Code를 돌려 ~/.claude/projects에 기록(entrypoint sdk-ts)이 생긴다.
//   그 Claude 기록 세션은 응답 id가 OmO 기록의 responseId와 맞거나, sdk-ts이면서 첫 user 글이 OmO 전송 꼴이거나 cwd가 OmO 홈 아래면 omo로 센다.
// - 같은 응답(Anthropic 메시지 id)은 Claude·OmO 어느 쪽을 먼저 읽든 한 번만, OmO 기록의 값으로 센다(읽는 차례·나눠 읽기·멈췄다 잇기에 같은 값)
// - 판 SDK 워커(sdk-ts, 평범한 첫 글)·cli는 그대로 Claude. 옛 캐시(꼴 1)는 처음부터 다시 읽는다
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { scanAll, viewOf, emptyCache, isOmoClaude, claudeFirstOf, omoRootOf, CACHE_VERSION } from '../src/token-usage-read.mjs';
import { tokenHomesUnder } from '../src/token-usage.mjs';

const NOW = Date.now();
const T = NOW - 60 * 60 * 1000;
const iso = (ms) => new Date(ms).toISOString();
const put = (f, text) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); return f; };
const jl = (rows) => rows.map((r) => JSON.stringify(r)).join('\n') + '\n';
const OMO_FIRST = 'The above is the conversation history so far, provided as context. Respond as the assistant to the user message below only.';
const user = (text, o = {}) => ({ parentUuid: null, type: 'user', message: { role: 'user', content: [{ type: 'text', text }] }, uuid: 'u-' + text.length, timestamp: iso(T), entrypoint: o.ep || 'sdk-ts', cwd: o.cwd || 'C:\\work\\proj', sessionId: 's' });
// Claude 응답 줄. u = [입력, 출력, 캐시 읽기, 캐시 쓰기]
const cl = (id, u, o = {}) => ({ type: 'assistant', requestId: 'req_' + id, entrypoint: o.ep || 'sdk-ts', cwd: o.cwd || 'C:\\work\\proj', timestamp: iso(o.at || T), message: { id, model: o.model || 'claude-opus-5-5', role: 'assistant', usage: { input_tokens: u[0], output_tokens: u[1], cache_read_input_tokens: u[2], cache_creation_input_tokens: u[3] } } });
// OmO 응답 줄(api claude-sdk-oauth). responseId = Anthropic 메시지 id
const om = (n, rid, u, o = {}) => ({ type: 'message', id: 'l' + n, parentId: null, timestamp: iso(o.at || T), message: { role: 'assistant', api: o.api || 'claude-sdk-oauth', provider: 'anthropic-subscription', model: o.model || 'claude-opus-5-5', usage: { input: u[0], output: u[1], cacheRead: u[2], cacheWrite: u[3] }, timestamp: o.at || T, responseId: rid } });

// 가짜 홈: OmO 세션 하나, Claude 세션 여럿(OmO 것·아닌 것)
function home(o = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-omo-usage-'));
  const H = tokenHomesUnder(root);
  const proj = path.join(H.claude[0], 'C--work-proj');
  const omoCwd = path.join(root, '.omo', 'agent', 'memory');
  const files = {
    omo: put(path.join(H.omo, '--C--work--', '2026-12-01T00-00-00-000Z_o1.jsonl'), jl([
      om(1, 'msg_a', [2, 100, 1000, 10]), om(2, 'msg_b', [3, 200, 2000, 20]), om(3, 'msg_c', [4, 300, 3000, 30]),
      om(4, 'resp_x', [5, 50, 0, 0], { api: 'openai-responses', model: 'gpt-x' }),
    ])),
    // 전부 맞음: 같은 응답의 내용 조각마다 줄이 있고 앞 줄의 출력은 덜 셌다(OmO 값이 이긴다)
    all: put(path.join(proj, '5e000001-0000-4000-8000-000000000001.jsonl'), jl([user(OMO_FIRST), cl('msg_a', [2, 1, 1000, 10]), cl('msg_a', [2, 100, 1000, 10]), cl('msg_b', [3, 7, 2000, 20])])),
    // 일부만 맞음(첫 글은 평범): 세션 전체가 omo
    part: put(path.join(proj, '5e000002-0000-4000-8000-000000000002.jsonl'), jl([user('plain task'), cl('msg_c', [4, 300, 3000, 30]), cl('msg_d', [6, 60, 600, 6])])),
    // 하나도 안 맞음, OmO 전송 꼴(<conversation_history>)
    none: put(path.join(proj, '5e000003-0000-4000-8000-000000000003.jsonl'), jl([user('\n<conversation_history>\n…'), cl('msg_e', [7, 70, 700, 7])])),
    // OmO memory 에이전트(cwd가 OmO 홈 아래)
    mem: put(path.join(H.claude[0], 'C--omo-mem', '5e000004-0000-4000-8000-000000000004.jsonl'), jl([user('remember this', { cwd: omoCwd }), cl('msg_f', [8, 80, 800, 8], { cwd: omoCwd })])),
    // 판 claude-sdk 워커(sdk-ts, 평범한 첫 글): Claude
    sdk: put(path.join(proj, '5e000005-0000-4000-8000-000000000005.jsonl'), jl([user('fix the bug'), cl('msg_g', [9, 90, 900, 9])])),
    // 사용자 CLI(첫 글이 OmO 꼴이어도 sdk-ts가 아니면 Claude)
    cli: put(path.join(proj, '5e000006-0000-4000-8000-000000000006.jsonl'), jl([user(OMO_FIRST, { ep: 'cli' }), cl('msg_h', [10, 100, 1000, 10], { ep: 'cli' })])),
  };
  // 읽는 차례: 최근에 바뀐 파일부터. first = 먼저 읽힐 쪽
  const base = Date.now() / 1000 - 3600;
  for (const [k, f] of Object.entries(files)) { const late = (o.first === 'omo') === (k === 'omo'); fs.utimesSync(f, base + (late ? 100 : 0), base + (late ? 100 : 0)); }
  return { root, H, files, homes: { claude: H.claude, omo: H.omo } };
}
const kindOf = (v, k, p = 'all') => v.periods[p].kinds.find((x) => x.kind === k);
// 시험이 비교할 값(세션 수 포함)
const shape = (v) => JSON.stringify({ p: v.periods, d: v.daily.kinds });
const S = (...u) => u.reduce((a, x) => a + x[0] + x[1] + x[2] + x[3], 0);
const OMO_SUM = S([2, 100, 1000, 10], [3, 200, 2000, 20], [4, 300, 3000, 30], [5, 50, 0, 0], [6, 60, 600, 6], [7, 70, 700, 7], [8, 80, 800, 8]);
const CLAUDE_SUM = S([9, 90, 900, 9], [10, 100, 1000, 10]);

test('OmO의 Claude 기록 세션은 omo로, 같은 응답은 한 번만(OmO 값), 판 SDK 워커·cli는 Claude', async () => {
  const { homes } = home({ first: 'claude' });
  const r = await scanAll(null, homes, { pauseMs: 0 });
  const v = viewOf(r.cache, NOW);
  const o = kindOf(v, 'omo'); const c = kindOf(v, 'claude');
  assert.equal(o.total.sum, OMO_SUM);
  assert.equal(o.total.n, 7);
  assert.equal(c.total.sum, CLAUDE_SUM);
  assert.equal(c.total.n, 2);
  assert.equal(v.periods.all.total.sum, OMO_SUM + CLAUDE_SUM, '두 번 세지 않는다');
  assert.deepEqual(o.models.map((m) => m.model).sort(), ['claude-opus-5-5', 'gpt-x'], '모델 이름은 그대로');
  assert.ok(!Object.values(r.cache.files).some((f) => f.st && f.st.redo), '다시 읽기는 같은 고침 안에서 끝난다');
});

test('읽는 차례(Claude 먼저·OmO 먼저)와 상관없이 같은 값', async () => {
  const a = home({ first: 'claude' }); const b = home({ first: 'omo' });
  const va = viewOf((await scanAll(null, a.homes, { pauseMs: 0 })).cache, NOW);
  const vb = viewOf((await scanAll(null, b.homes, { pauseMs: 0 })).cache, NOW);
  assert.equal(shape(va), shape(vb));
});

test('늘어난 만큼만 읽어도(Claude 기록이 먼저 자라고 OmO 기록이 뒤에 생김) 한 번에 읽은 것과 같다', async () => {
  const ref = home({ first: 'claude' });
  const want = shape(viewOf((await scanAll(null, ref.homes, { pauseMs: 0 })).cache, NOW));
  const h = home({ first: 'claude' });
  // 1단계: OmO 기록이 아직 없고 Claude 기록은 앞 절반만
  const omoText = fs.readFileSync(h.files.omo, 'utf8'); fs.rmSync(h.files.omo);
  const allText = fs.readFileSync(h.files.all, 'utf8'); const cut = allText.split('\n').slice(0, 2).join('\n') + '\n';
  fs.writeFileSync(h.files.all, cut);
  const r1 = await scanAll(null, h.homes, { pauseMs: 0 });
  assert.equal(kindOf(viewOf(r1.cache, NOW), 'omo').total.n, 3, 'OmO 꼴 세션(all·none·mem)은 OmO 기록 없이도 omo, 일부만 맞는 세션은 아직 Claude');
  // 2단계: 나머지가 붙고 OmO 기록이 생김(OmO가 Claude 파일이 먼저 센 응답을 가져간다), JSON을 한 번 오간다
  fs.appendFileSync(h.files.all, allText.slice(cut.length));
  put(h.files.omo, omoText);
  const later = Date.now() / 1000 + 5; fs.utimesSync(h.files.all, later, later); fs.utimesSync(h.files.omo, later - 1, later - 1);
  const r2 = await scanAll(JSON.parse(JSON.stringify(r1.cache)), h.homes, { pauseMs: 0 });
  assert.equal(shape(viewOf(r2.cache, NOW)), want);
});

test('가져간 뒤 다시 읽기 전에 멈춰도 다음 고침에서 같은 값', async () => {
  const ref = home({ first: 'claude' });
  const want = shape(viewOf((await scanAll(null, ref.homes, { pauseMs: 0 })).cache, NOW));
  const h = home({ first: 'claude' });
  // 차례: Claude 'all' → OmO(가져감) → 나머지. OmO 다음에 멈춘다(다시 읽기를 건너뜀)
  const base = Date.now() / 1000;
  fs.utimesSync(h.files.all, base + 200, base + 200); fs.utimesSync(h.files.omo, base + 150, base + 150);
  let n = 0;
  const r1 = await scanAll(null, h.homes, { pauseMs: 0, shouldStop: () => n++ >= 2 });
  assert.ok(r1.stopped);
  assert.ok(Object.values(r1.cache.files).some((f) => f.st && f.st.redo), 'redo가 캐시에 남는다');
  const r2 = await scanAll(JSON.parse(JSON.stringify(r1.cache)), h.homes, { pauseMs: 0 });
  assert.equal(shape(viewOf(r2.cache, NOW)), want);
});

test('OmO 기록이 지워져도 OmO 꼴 세션은 omo로 남는다, 판단 재료', async () => {
  const h = home({ first: 'omo' });
  const r = await scanAll(null, h.homes, { pauseMs: 0 });
  const st = (k) => r.cache.files['claude:' + h.files[k]].st;
  assert.equal(st('all').first, 'omo'); assert.equal(st('none').first, 'omo'); assert.equal(st('part').first, 'other');
  assert.equal(st('part').hit, 1, '일부만 맞는 세션은 맞음 표시');
  assert.equal(st('mem').home, 1); assert.equal(st('sdk').home, 0);
  assert.ok(['all', 'part', 'none', 'mem'].every((k) => isOmoClaude({ st: st(k) })));
  assert.ok(!isOmoClaude({ st: st('sdk') }) && !isOmoClaude({ st: st('cli') }));
  assert.equal(omoRootOf(h.H.omo), path.join(h.root, '.omo'));
  fs.rmSync(h.files.omo);
  const v = viewOf((await scanAll(r.cache, h.homes, { pauseMs: 0 })).cache, NOW);
  assert.equal(kindOf(v, 'claude').total.sum, CLAUDE_SUM, 'Claude로 돌아가지 않는다');
});

test('첫 user 글 머리 읽기: 아직 없으면 null, OmO 꼴 둘, 평범한 글', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-omo-first-'));
  const f = (name, rows) => put(path.join(dir, name), jl(rows));
  assert.equal(claudeFirstOf(f('a.jsonl', [{ type: 'summary' }]), 20), null);
  const p = f('b.jsonl', [user(OMO_FIRST)]); assert.equal(claudeFirstOf(p, fs.statSync(p).size), 'omo');
  const q = f('c.jsonl', [{ type: 'user', message: { role: 'user', content: '<conversation_history>\n' } }]); assert.equal(claudeFirstOf(q, fs.statSync(q).size), 'omo');
  const s = f('d.jsonl', [user('hello <conversation_history>')]); assert.equal(claudeFirstOf(s, fs.statSync(s).size), 'other');
});

test('옛 캐시(꼴 1)는 버리고 처음부터 다시 읽는다', async () => {
  assert.equal(CACHE_VERSION, 2);
  const h = home({ first: 'claude' });
  const want = shape(viewOf((await scanAll(null, h.homes, { pauseMs: 0 })).cache, NOW));
  // 옛 판이 남긴 캐시: Claude·OmO 양쪽에 같은 응답이 세어져 있다
  const old = (await scanAll(null, h.homes, { pauseMs: 0 })).cache; old.v = 1;
  for (const f of Object.values(old.files)) { f.st = {}; }
  const r = await scanAll(old, h.homes, { pauseMs: 0 });
  assert.equal(r.cache.v, 2);
  assert.equal(shape(viewOf(r.cache, NOW)), want);
  assert.deepEqual(emptyCache().v, 2);
});
