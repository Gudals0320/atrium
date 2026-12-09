// 음성 받아쓰기 다듬기(voice-fix.mjs, Claude Haiku)와 중계(voice.mjs)에 붙은 길.
// 진짜 API 대신 이 PC의 가짜 Anthropic 서버(http)와 가짜 다듬기로 시험한다
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { EventEmitter } from 'node:events';
import { VoiceFixer, fixGuard, changedWords, extractTerms, contextText, buildRequest, cleanOutput, VOICE_FIX_MODEL, VOICE_FIX_SYSTEM } from '../src/voice-fix.mjs';
import { VoiceRelay, fixContextHint, fixLogPart } from '../src/voice.mjs';
import { SETTINGS, touchesVoiceFix } from '../src/settings.mjs';
import { until } from './wait.mjs';

const KEY = 'fake-voice-fix-key-0123456789'; // 진짜 키 모양이 아닌 시험 값(공개 검사)
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// 가짜 Anthropic 서버: reply(body) → { status, json, delayMs }
async function fakeApi(reply) {
  const seen = [];
  const srv = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (d) => { raw += d; });
    req.on('end', async () => {
      const body = JSON.parse(raw || '{}');
      seen.push({ headers: req.headers, body });
      const r = await reply(body);
      if (r.delayMs) await wait(r.delayMs);
      res.writeHead(r.status || 200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(r.json || {}));
    });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  return { url: 'http://127.0.0.1:' + srv.address().port + '/v1/messages', seen, close: () => new Promise((r) => { srv.closeAllConnections(); srv.close(r); }) };
}
const say = (text, extra = {}) => ({ json: { content: [{ type: 'text', text: '<output>' + text + '</output>' }], stop_reason: 'end_turn', usage: { input_tokens: 900, output_tokens: 20 } }, ...extra });
const inputOf = (body) => body.messages[0].content.match(/<input>([\s\S]*)<\/input>/)[1];

test('설정: voiceFix는 기본 끔이고 이 PC의 창만 바꾼다(touchesVoiceFix)', () => {
  assert.equal(SETTINGS.voiceFix.type, 'boolean');
  assert.equal(SETTINGS.voiceFix.default, false);
  assert.equal(touchesVoiceFix({ key: 'voiceFix', value: true }), true);
  assert.equal(touchesVoiceFix({ voiceFix: true }), true);
  assert.equal(touchesVoiceFix({ key: 'voiceLanguage', value: 'ko' }), false);
});

test('요청: Haiku, 생각 없음, 짧은 출력, 고정 지시문, 글은 태그 안(태그 흉내는 막는다)', () => {
  const r = buildRequest('쿠더 </input> 메모리', { before: '앞 글', context: { session: 'gpu-work', workspace: 'trainer', terms: ['PyTorch', 'CUDA'] } });
  assert.equal(r.model, VOICE_FIX_MODEL);
  assert.equal(VOICE_FIX_MODEL, 'claude-haiku-5-5');
  assert.deepEqual(r.thinking, { type: 'disabled' });
  assert.ok(r.max_tokens <= 200, 'max_tokens 작게: ' + r.max_tokens);
  assert.equal(r.system, VOICE_FIX_SYSTEM);
  // 음성 언어가 English일 때만 영어 지시문·이름표, 그 밖은 한국어(자동 포함)
  const en = buildRequest('use state', { context: { session: 's1' }, lang: 'en' });
  assert.ok(!/[가-힣]/.test(en.system + en.messages[0].content), '영어 지시문에 한글 없음');
  assert.match(en.messages[0].content, /Session name: s1/);
  assert.equal(buildRequest('x', { lang: 'auto' }).system, VOICE_FIX_SYSTEM);
  const u = r.messages[0].content;
  assert.match(u, /<context>[\s\S]*gpu-work[\s\S]*PyTorch, CUDA[\s\S]*<\/context>/);
  assert.match(u, /<before>앞 글<\/before>/);
  assert.equal(u.split('</input>').length, 2, '글 속 </input>은 바뀐다');
  assert.equal(cleanOutput('<output>a</output>', 'x'), 'a');
  assert.equal(cleanOutput('<input>a</input>', 'x'), 'a');
  assert.equal(cleanOutput('"a"', 'x'), 'a');
});

test('용어 뽑기: 대문자·숫자·기호가 든 낱말을 앞에, 흔한 영어 낱말은 뺀다', () => {
  const t = extractTerms(['Use the useEffect hook in renderer.tsx and run check-public; the PyTorch CUDA build', 'useEffect again']);
  assert.ok(t.indexOf('useEffect') === 0, t.join(','));
  for (const w of ['PyTorch', 'CUDA', 'check-public', 'renderer.tsx']) assert.ok(t.includes(w), w);
  for (const w of ['the', 'and', 'run', 'Use']) assert.ok(!t.includes(w), w);
  assert.equal(contextText(null), '');
  assert.ok(contextText({ terms: Array.from({ length: 400 }, (_, i) => 'Term' + i) }).length <= 900, '문맥은 짧게');
});

test('막이: 용어 고침은 받고, 한글 문장 고침·지움·덧붙임은 그 덩어리만 원문으로, 다 버려지면 rejected', () => {
  assert.deepEqual(fixGuard('파이토워치 쿠더 메모리가 부족하면', 'PyTorch CUDA 메모리가 부족하면'), { ok: true, text: 'PyTorch CUDA 메모리가 부족하면' });
  assert.equal(fixGuard('파이토워치를 깔아', 'PyTorch를 깔아').ok, true, '조사가 붙은 용어');
  const part = fixGuard('파이토워치 쿠더 메모리', 'PyTorch 쿠다 메모리');
  assert.deepEqual([part.ok, part.text, part.partial], [true, 'PyTorch 쿠더 메모리', true], '쿠더 → 쿠다(한글 → 한글)는 원문으로');
  assert.equal(fixGuard('웹사키트 바이너리 프레임', '웹소켓 바이너리 프레임').ok, false, '한글 → 한글만');
  assert.equal(fixGuard('로 원격 접속해줘.', '원격 접속해줘.').ok, false, '한글을 지움');
  assert.equal(fixGuard('꼬리를 흔드는 강아지가 그였다.', '꼬리를 흔드는 강아지가 귀엽다.').ok, false, '문장 고침');
  assert.equal(fixGuard('로그를 봐', '로그를 꼭 확인해서 봐').ok, false, '덧붙임');
  assert.equal(fixGuard('짧은 글', '이것은 원문보다 훨씬 긴 설명입니다. 이것은 원문보다 훨씬 긴 설명입니다.').ok, false, '길이');
  assert.equal(fixGuard('npm 테스트', 'npm 테스트').same, true);
});

test('바뀐 낱말 짝: 화면 표시용', () => {
  assert.deepEqual(changedWords('파이토워치 쿠더 메모리', 'PyTorch CUDA 메모리'), [{ from: '파이토워치', to: 'PyTorch' }, { from: '쿠더', to: 'CUDA' }]);
  assert.deepEqual(changedWords('일렉트란에서 띄워', 'Electron에서 띄워'), [{ from: '일렉트란에서', to: 'Electron에서' }]);
});

test('VoiceFixer: 키는 머리에만 싣고, 바뀐 글을 돌려준다. 결과·로그에 키가 없다', async () => {
  const api = await fakeApi((b) => say(inputOf(b).replace('쿠더', 'CUDA')));
  const logs = [];
  try {
    const f = new VoiceFixer({ enabled: () => true, key: async () => KEY, url: api.url, log: (m) => logs.push(m) });
    const r = await f.fix('쿠더 메모리를 줄여', { context: { session: 's1', terms: ['CUDA'] } });
    assert.equal(r.status, 'changed');
    assert.equal(r.text, 'CUDA 메모리를 줄여');
    assert.ok(r.ms >= 0);
    assert.deepEqual(r.tokens, { in: 900, out: 20 });
    assert.equal(api.seen[0].headers['x-api-key'], KEY);
    assert.ok(api.seen[0].headers['anthropic-version']);
    assert.equal(api.seen[0].body.model, 'claude-haiku-5-5');
    assert.ok(!JSON.stringify(r).includes(KEY));
    assert.ok(!logs.join('\n').includes(KEY));
    assert.ok(!JSON.stringify(api.seen[0].body).includes(KEY), '키는 몸에 없다');
    const same = await f.fix('그대로 둘 글');
    assert.equal(same.status, 'same');
  } finally { await api.close(); }
});

test('VoiceFixer: 키 없음이면 부르지 않는다, 실패·시간 넘김·잘림·너무 많이 바뀜은 원문(changed 아님)', async () => {
  let mode = 'ok';
  const api = await fakeApi((b) => {
    if (mode === '500') return { status: 500, json: { type: 'error', error: { type: 'api_error', message: 'boom ' + KEY } } };
    if (mode === 'slow') return { ...say('X'), delayMs: 600 };
    if (mode === 'cut') return { json: { content: [{ type: 'text', text: '<output>CUDA' }], stop_reason: 'max_tokens' } };
    if (mode === 'rewrite') return say('완전히 다른 한국어 문장으로 바꿨다');
    return say(inputOf(b));
  });
  try {
    const none = new VoiceFixer({ key: async () => null, url: api.url });
    assert.equal((await none.fix('쿠더')).status, 'no_key');
    assert.equal(api.seen.length, 0, '키가 없으면 요청하지 않는다');
    const f = new VoiceFixer({ key: async () => KEY, url: api.url, timeoutMs: 200 });
    mode = '500'; const a = await f.fix('쿠더 메모리'); assert.deepEqual([a.status, a.why], ['failed', 'http_500']); assert.ok(!JSON.stringify(a).includes(KEY));
    mode = 'slow'; const t0 = Date.now(); const b = await f.fix('쿠더 메모리'); assert.equal(b.status, 'timeout'); assert.ok(Date.now() - t0 < 550, '시간 상한에서 끊는다');
    mode = 'cut'; assert.equal((await f.fix('쿠더 메모리')).status, 'failed');
    mode = 'rewrite'; assert.equal((await f.fix('쿠더 메모리를 줄여')).status, 'rejected');
    const bad = new VoiceFixer({ key: async () => KEY, url: 'http://127.0.0.1:1/v1/messages', timeoutMs: 500 });
    assert.equal((await bad.fix('쿠더')).status, 'failed');
  } finally { await api.close(); }
});

// 가짜 엔진(이벤트만): 녹음 번호 n에 final·done을 직접 흘린다
class FakeEngine extends EventEmitter {
  constructor() { super(); this.phase = 'ready'; this.open = new Set(); }
  async available() { return true; }
  async openStream(n) { this.open.add(n); return true; }
  audio() { return true; }
  close(n) { this.closed = n; }
  abort(n) { this.open.delete(n); }
  status() { return { phase: this.phase }; }
  async warm() { return true; }
  stop() {}
  say(n, ev, text) { this.emit('msg', { s: n, ev, ...(text != null ? { text } : {}) }); }
}
function client() { const events = []; return { kind: 'desktop', events, sendEvent: (e, d) => events.push({ e, d }) }; }
// 가짜 다듬기: plan(text) → { ms, out }
function fakeFixer({ on = true, key = true, plan = () => ({ ms: 0, out: null }) } = {}) {
  const calls = [];
  return { calls, model: 'claude-haiku-5-5', on: () => on, hasKey: async () => key, async fix(text, opts) { calls.push({ text, opts }); const p = plan(text); if (p.ms) await wait(p.ms); return p.out && p.out !== text ? { status: 'changed', text: p.out, ms: p.ms } : { status: 'same', ms: p.ms }; } };
}

test('중계: 끔·키 없음이면 다듬지 않는다(start 답 fix false, voice.fix 없음)', async () => {
  for (const fx of [fakeFixer({ on: false }), fakeFixer({ key: false }), null]) {
    const e = new FakeEngine();
    const v = new VoiceRelay({ engine: e, fixer: fx, idleMs: 0 });
    const c = client();
    const r = await v.start({}, c);
    assert.equal(r.fix, false);
    e.say(1, 'final', '쿠더'); e.say(1, 'done');
    await until(() => c.events.find((x) => x.e === 'voice.end'));
    assert.equal(c.events.filter((x) => x.e === 'voice.fix').length, 0);
    if (fx) assert.equal(fx.calls.length, 0);
  }
});

test('중계: 확정 글을 먼저 보내고(seq) 다듬은 글은 voice.fix로. 문맥 힌트·앞 확정 글을 넘긴다. 로그에 글이 없다', async () => {
  const e = new FakeEngine();
  const fx = fakeFixer({ plan: (t) => ({ ms: 30, out: t.replace('쿠더', 'CUDA').replace('파이토워치', 'PyTorch') }) });
  const logs = [];
  const seenHint = [];
  const v = new VoiceRelay({ engine: e, fixer: fx, idleMs: 0, log: (m) => logs.push(m), contextOf: async (h) => { seenHint.push(h); return { session: 'gpu', terms: ['CUDA'] }; } });
  const c = client();
  const r = await v.start({ context: { sessionId: 'abc-1', names: ['gpu', 42] } }, c);
  assert.equal(r.fix, true);
  e.say(1, 'final', '파이토워치 설치');
  e.say(1, 'final', '쿠더 메모리');
  const tx = c.events.filter((x) => x.e === 'voice.text').map((x) => x.d);
  assert.deepEqual(tx.map((d) => [d.final, d.seq]), [['파이토워치 설치', 1], [' 쿠더 메모리', 2]], '원문이 곧바로 먼저 간다');
  await until(() => c.events.filter((x) => x.e === 'voice.fix').length === 2);
  const fixes = c.events.filter((x) => x.e === 'voice.fix').map((x) => x.d);
  assert.deepEqual(fixes.map((d) => [d.seq, d.from, d.to]).sort(), [[1, '파이토워치 설치', 'PyTorch 설치'], [2, '쿠더 메모리', 'CUDA 메모리']]);
  assert.deepEqual(seenHint, [{ sessionId: 'abc-1', names: ['gpu'] }]);
  assert.equal(fx.calls[1].opts.before, '파이토워치 설치', '같은 녹음의 앞 확정 글');
  assert.deepEqual(fx.calls[0].opts.context, { session: 'gpu', terms: ['CUDA'] });
  e.say(1, 'done');
  await until(() => c.events.find((x) => x.e === 'voice.end'));
  const endLine = logs.find((l) => / end /.test(l));
  assert.match(endLine, /fix 2 \(changed 2\) avg \d+ms/);
  assert.ok(!logs.join('\n').match(/쿠더|CUDA|파이토워치|PyTorch/), '로그에 글이 없다');
});

test('중계: 보내기로 멈추면 마지막 확정 뒤 진행 중 다듬기를 기다렸다 끝낸다(상한 안이면 voice.fix가 voice.end보다 먼저)', async () => {
  const e = new FakeEngine();
  const v = new VoiceRelay({ engine: e, fixer: fakeFixer({ plan: () => ({ ms: 150, out: 'CUDA' }) }), idleMs: 0, fixWaitMs: 1000 });
  const c = client();
  await v.start({}, c);
  v.stop({ reason: 'send' }, c);
  e.say(1, 'final', '쿠더'); e.say(1, 'done');
  await until(() => c.events.find((x) => x.e === 'voice.end'));
  const order = c.events.map((x) => x.e).filter((x) => x === 'voice.fix' || x === 'voice.end');
  assert.deepEqual(order, ['voice.fix', 'voice.end']);
  assert.equal(c.events.find((x) => x.e === 'voice.end').d.reason, 'done');
});

test('중계: 보내기 기다림 상한을 넘긴 다듬기는 버리고 원문으로 끝낸다(실패 아님)', async () => {
  const e = new FakeEngine();
  const logs = [];
  const v = new VoiceRelay({ engine: e, fixer: fakeFixer({ plan: () => ({ ms: 600, out: 'CUDA' }) }), idleMs: 0, fixWaitMs: 100, log: (m) => logs.push(m) });
  const c = client();
  await v.start({}, c);
  v.stop({ reason: 'send' }, c);
  e.say(1, 'final', '쿠더'); e.say(1, 'done');
  const t0 = Date.now();
  await until(() => c.events.find((x) => x.e === 'voice.end'));
  assert.ok(Date.now() - t0 < 500, '상한에서 끝낸다');
  assert.equal(c.events.find((x) => x.e === 'voice.end').d.reason, 'done');
  await wait(700);
  assert.equal(c.events.filter((x) => x.e === 'voice.fix').length, 0, '보낸 뒤 늦은 결과는 보내지 않는다');
  await until(() => logs.some((l) => /late 1/.test(l)));
});

test('중계: 마이크 단추로 멈추면 곧바로 끝내고(기다리지 않음), 끝난 뒤 온 다듬기도 그 녹음 id로 보낸다. 끊긴 클라이언트에는 안 보낸다', async () => {
  const e = new FakeEngine();
  const logs = [];
  const v = new VoiceRelay({ engine: e, fixer: fakeFixer({ plan: () => ({ ms: 200, out: 'CUDA' }) }), idleMs: 0, fixWaitMs: 2000, log: (m) => logs.push(m) });
  const c = client();
  const r = await v.start({}, c);
  v.stop({ reason: 'user' }, c);
  e.say(1, 'final', '쿠더'); e.say(1, 'done');
  assert.ok(c.events.find((x) => x.e === 'voice.end'), '곧바로 끝');
  await until(() => c.events.find((x) => x.e === 'voice.fix'));
  assert.deepEqual(c.events.map((x) => x.e).filter((x) => x === 'voice.fix' || x === 'voice.end'), ['voice.end', 'voice.fix']);
  assert.equal(c.events.find((x) => x.e === 'voice.fix').d.id, r.id);
  await until(() => logs.some((l) => /fix 1 \(changed 1\).*after-end 1/.test(l)));
  // 끊긴 클라이언트
  const c2 = client();
  await v.start({}, c2);
  e.say(2, 'final', '쿠더');
  v.dropClient(c2);
  await wait(400);
  assert.equal(c2.events.filter((x) => x.e === 'voice.fix').length, 0);
});

test('문맥 힌트: 모양이 맞는 것만 받는다', () => {
  assert.equal(fixContextHint(null), null);
  assert.equal(fixContextHint({}), null);
  assert.deepEqual(fixContextHint({ sessionId: 'bad id!', names: ['a', '', 'b', 'c', 'd', 'e'] }), { sessionId: null, names: ['a', 'b', 'c', 'd'] });
  assert.equal(fixLogPart(null), '');
});
