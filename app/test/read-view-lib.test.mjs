// 읽기 화면의 순수 함수(lib/read-view.js, lib/sdk-face.js buildItems 넓힌 칸)와 두 언어 문구. 창 시험은 e2e/read-view.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buildItems } from '../src/renderer/lib/sdk-face.js';
import { ansiLines, lineFacts, statusOf, modelText, modelLine, sentKey, modelTitle, compactStatusLabel } from '../src/renderer/lib/read-status.js';
import { READ_KINDS } from '../src/renderer/lib/read-view.js';
import { READ_KINDS as BOARD_KINDS } from '../../backend/src/read-kinds.mjs';
import { dropAsked, faceOf, canRead, isReading, paneTermActive, sleepPaneSwitch, canSwitchMobileTalk, sleepCardFaceAction, readPhoneFace, savePhoneFace, toolKind, toolLine, callRow, visibleItems, itemKey, itemSig, isLong, emptyRead, mergeRead, KEEP_MAX, KEEP_TO, nowRow, callNow, askText, stepMarks, rowPlace, durText, atEnd, subStrip, subNow, SUB_ROWS, canStop, stopView, stopPress, STOP_SLOW_MS, pendItems, joinPend } from '../src/renderer/lib/read-view.js';
import { translate } from '../src/renderer/lib/i18n.js';
import { parseMarkdown, boldHead, plainText } from '../src/renderer/lib/markdown.js';
import ko from '../src/renderer/locales/ko.js';
import en from '../src/renderer/locales/en.js';

const tk = (k, v) => translate('ko', k, v), te = (k, v) => translate('en', k, v);
const use = (id, tool, input = {}, x = {}) => ({ role: 'tool_use', tool, input, toolUseId: id, seq: 1, ...x });
const res = (id, isError = false) => ({ role: 'tool_result', toolUseId: id, isError, seq: 2 });
const S = (x = {}) => ({ sessionId: 'a', state: 'ready', billing: null, hooked: true, ...x });

test('읽기로 볼 수 있는 세션과 얼굴: 판 설정 하나로 모두, 잠든 카드·셸·원격은 그대로, 답하는 동안은 그 카드만 터미널', () => {
  assert.equal(canRead(S()), true); assert.equal(canRead(S({ kind: 'claude' })), true);
  for (const kind of READ_KINDS) assert.equal(canRead(S({ kind })), true, kind); assert.deepEqual(READ_KINDS, BOARD_KINDS, '판이 읽을 줄 아는 종류와 같다');
  for (const x of [{ kind: 'hermes' }, { kind: 'shell' }, { machine: { id: 'm' } }, { hooked: false }, { billing: 'sdk' }]) assert.equal(canRead(S(x)), false, JSON.stringify(x));
  const R = { cardFace: 'read' };
  assert.equal(faceOf(null), 'term'); assert.equal(isReading(S(), {}), false); assert.equal(isReading(S(), R), true); assert.equal(isReading(S({ kind: 'codex', hooked: false }), R), true);
  assert.equal(isReading(S({ kind: 'shell' }), R), false); assert.equal(isReading(S({ state: 'sleeping' }), R), false); assert.equal(isReading(S(), R, new Set(['a'])), false); assert.equal(isReading(S(), R, new Set(['b'])), true);
  const st = { v: {}, getItem(k) { return this.v[k] ?? null; }, setItem(k, v) { this.v[k] = v; } };
  assert.equal(readPhoneFace(st), 'term'); savePhoneFace(st, 'read'); assert.equal(readPhoneFace(st), 'read'); assert.equal(readPhoneFace(null), 'term');
});

test('항목: 보낸 쪽이 실리고, 보낸 글은 따로 한 항목, 보내기만 한 명령은 도구 줄에 세지 않는다', () => {
  const items = buildItems([
    { role: 'user', text: '고쳐 줘', seq: 0, who: { k: 'human' } }, { role: 'user', text: '둘째', seq: 0, i: 1, who: { k: 'session', name: 'head' } },
    use('r', 'Read', { file_path: 'a.js' }), res('r'), use('p', 'Bash', { command: 'atrium prompt qa x' }), { ...res('p'), sent: [{ to: 'qa', text: 'x' }], only: true }, use('b', 'Bash', { command: 'npm test' }), res('b', true),
  ], { max: Infinity });
  assert.deepEqual(items.map((x) => x.type), ['user', 'user', 'tools', 'sent', 'tools']);
  assert.equal(items[1].who.name, 'head'); assert.equal(items[3].to, 'qa');
  assert.equal(items[4].calls.length, 1); assert.equal(items[4].calls[0].result.isError, true);
  assert.equal(new Set(items.map(itemKey)).size, items.length, '한 줄에서 나온 글 둘의 열쇠도 다르다');
});

test('도구 줄: 종류마다 수, 같은 파일은 한 번, 실패 수, 할 일·기다리기는 세지 않는다', () => {
  assert.equal(toolKind('REPL'), 'run'); assert.equal(toolKind('TaskUpdate'), null); assert.equal(toolKind('mcp__x__y'), 'other');
  const calls = buildItems([use('1', 'Read', { file_path: 'C:/t/a.js' }), res('1'), use('2', 'Read', { file_path: 'C:/t/a.js' }), res('2'), use('3', 'Edit', { file_path: 'C:/t/b.js' }), res('3'), use('4', 'Bash', { command: 'npm  test\n' }), res('4', true), use('5', 'TaskUpdate', {}), use('6', 'Bash', { command: 'ls' })], { max: Infinity })[0].calls;
  const l = toolLine(calls);
  assert.deepEqual(l.counts, [['read', 1], ['edit', 1], ['run', 2]]); assert.equal(l.bad, 1); assert.equal(l.rows.length, 5);
  assert.deepEqual([l.rows[2].name, l.rows[3].name, l.rows[3].bad, l.rows[4].wait], ['b.js', 'npm test', true, true]);
  assert.equal(callRow({ id: 'x', tool: 'Edit', input: { file_path: 'C:/t/b.js', old_string: 'OLD' } }).full, 'C:/t/b.js');
  assert.equal(toolLine([{ id: 'x', tool: 'TodoWrite', input: {} }]), null);
  const rp = (tool, id, bad) => ({ id, tool, input: { command: id }, result: { isError: !!bad } });
  assert.deepEqual(toolLine([rp('REPL', 'a'), rp('Bash', 'b')]).counts, [['run', 1]], 'REPL 안에서 돈 명령을 두 번 세지 않는다'); assert.deepEqual(toolLine([rp('REPL', 'a'), rp('REPL', 'b')]).counts, [['run', 2]]); assert.equal(toolLine([rp('REPL', 'a', true), rp('Bash', 'b')]).bad, 1);
  assert.equal(visibleItems([{ type: 'tools', calls: [{ id: 'x', tool: 'Poll', input: {} }] }, { type: 'assistant', text: 'a' }]).length, 1);
});

test('이어 받기: 새것만 붙고, 겹친 답은 한 번만, 기록이 바뀌면 처음부터, 위로 더 받기', () => {
  const m = (seq, role = 'assistant') => ({ role, seq, text: 't' + seq });
  let v = mergeRead(emptyRead(), { ok: true, rec: 'A', messages: [m(5), m(6)], firstSeq: 5, lastSeq: 6, more: true });
  assert.equal(v.loaded, true); assert.equal(v.more, true);
  const add = { ok: true, rec: 'A', messages: [m(7)], lastSeq: 7, steps: null };
  v = mergeRead(v, add); v = mergeRead(v, add);
  assert.deepEqual(v.msgs.map((x) => x.seq), [5, 6, 7]); assert.equal(v.firstSeq, 5);
  v = mergeRead(v, { ok: true, rec: 'A', messages: [m(1), m(2)], firstSeq: 1, more: false }, { how: 'older' });
  assert.deepEqual(v.msgs.map((x) => x.seq), [1, 2, 5, 6, 7]); assert.equal(v.more, false); assert.equal(v.lastSeq, 7);
  const n = mergeRead(v, { ok: true, reset: true, rec: 'B', messages: [m(0)], firstSeq: 0, lastSeq: 0, more: false });
  assert.deepEqual(n.msgs.map((x) => x.seq), [0]);
  assert.equal(mergeRead(emptyRead(), { ok: false, why: 'no_record' }).why, 'no_record');
});

test('창이 쥐는 메시지 수는 묶인다(끝을 볼 때만 앞을 버린다)', () => {
  const list = (a, n) => Array.from({ length: n }, (_, i) => ({ role: 'assistant', seq: a + i, text: 'x' }));
  const v = { ...emptyRead(), loaded: true, rec: 'A', msgs: list(0, KEEP_MAX), firstSeq: 0, lastSeq: KEEP_MAX - 1 };
  const r = { ok: true, rec: 'A', messages: list(KEEP_MAX, 5), lastSeq: KEEP_MAX + 4 };
  const a = mergeRead(v, r); assert.equal(a.msgs.length, KEEP_TO); assert.equal(a.firstSeq, a.msgs[0].seq); assert.equal(a.more, true);
  assert.equal(mergeRead(v, r, { follow: false }).msgs.length, KEEP_MAX + 5);
});

test('아래 줄: 상태마다', () => {
  const now = 1_000_000;
  const items = (c) => [{ type: 'tools', calls: [c] }];
  const w = nowRow(S({ state: 'working', turn: { startedAt: now - 192000 } }), { items: items({ id: '1', tool: 'Bash', input: { command: 'npm test', description: '단위 시험 돌리기' }, result: null }), steps: { total: 4, done: 1, doing: 1 }, now }, tk);
  assert.deepEqual([w.k, w.text, durText(w.ms, tk)], ['work', '명령 실행 중: 단위 시험 돌리기', '3분 12초']); assert.equal(w.steps.total, 4);
  assert.equal(callNow({ tool: 'Bash', input: { command: 'npm test' } }, tk), '명령 실행 중: npm test'); assert.equal(callNow({ tool: 'Edit', input: { file_path: 'C:\\t\\mobile.css' } }, tk), 'mobile.css 고치는 중');
  assert.equal(nowRow(S({ state: 'working' }), { items: [], now }, tk).text, '생각하는 중');
  assert.equal(nowRow(S({ state: 'working' }), { items: [], running: { tool: 'Bash', input: { command: 'sleep 5', description: '5초 기다리기' } }, now }, tk).text, '기다리는 중: 5초 기다리기', '기록에 아직 없는 도구는 판이 알려 준 것으로');
  const d = nowRow(S({ turn: { startedAt: 1000, endedAt: 61000 } }), { items: [], now }, tk); assert.deepEqual([d.k, d.text, d.ms], ['done', '끝남', 60000]);
  assert.equal(nowRow(S(), {}, tk).k, 'idle');
  const q = nowRow(S({ state: 'waiting', ask: { kind: 'permission', tool: 'Bash' } }), {}, tk); assert.deepEqual([q.k, q.text, q.act], ['ask', '명령을 실행해도 되는지 묻고 있습니다', 'terminal']);
  assert.equal(askText(S({ ask: { kind: 'question', questions: [{ question: '어느 색?' }] } }), tk), '어느 색?'); assert.equal(askText(S({ state: 'trust_wait' }), tk), '이 폴더를 믿는지 묻고 있습니다');
  assert.deepEqual([nowRow(S({ state: 'error', error: { message: '한도' } }), {}, tk).text, nowRow(S({ state: 'error' }), {}, tk).text], ['한도', '오류로 멈췄습니다']);
  const f = { fail: "The 'x' model is not supported.", now }, over = { turn: { startedAt: 1000, endedAt: 3000 } }; // Codex: 판은 끝난 턴으로 안다
  assert.deepEqual([nowRow(S(over), f, tk).k, nowRow(S(over), f, tk).text, nowRow(S({ ...over, state: 'working' }), f, tk).k, nowRow(S({ state: 'sleeping' }), f, tk).k], ['err', f.fail, 'work', 'sleep'], '기록에 적힌 까닭');
  assert.deepEqual([nowRow(S({ state: 'sleeping' }), {}, tk).k, nowRow(S({ state: 'sleeping', waking: {} }), {}, tk).k, nowRow(S({ state: 'exited' }), {}, tk).k], ['sleep', 'work', 'end']);
  // 뒤 일만 남은 세션은 끝난 턴이다: 상태가 working이어도(판이 rest로 말한다) 생각하는 중이 아니고 걸린 시간이 선다. 뒤 일은 아래 덩어리에만 있다
  const end = { startedAt: 1000, endedAt: 61000 }, bg = { background: { n: 2 } };
  for (const s of [S({ ...bg, turn: end }), S({ ...bg, state: 'working', rest: true, turn: end })]) { const r = nowRow(s, { now }, tk); assert.deepEqual([r.k, r.text, r.ms, rowPlace(r)], ['done', '끝남', 60000, 'tail']); }
  const ph = nowRow({ state: 'working', rest: true, turnAt: 1000 }, { turn: end, now }, tk); assert.deepEqual([ph.k, ph.ms], ['done', 60000], '휴대폰 줄');
  assert.equal(nowRow(S({ ...bg, state: 'working', turn: end }), { now }, tk).text, '생각하는 중', 'rest가 없으면 스스로 연 턴일 수 있다');
  assert.equal(nowRow(S({ background: { n: 0 } }), {}, tk).k, 'idle');
});

test('도는 명령은 제 시간으로, 뒤 일을 기다리는 도구는 기다림으로. 압축은 판이 말할 때만', () => {
  const now = 1_000_000, turn = { startedAt: now - 600000 }, s = (x) => S({ state: 'working', turn, ...x }), row = (c, x) => { const r = nowRow(s(x), { running: c, now }, tk); return [r.text, r.ms]; };
  assert.deepEqual(row({ tool: 'Bash', input: { command: 'pytest -q' }, at: now - 496000 }), ['명령 실행 중: pytest -q', 496000]);
  assert.deepEqual(row({ tool: 'Agent', input: { description: '조사' }, at: now - 5000 }), ['조사', 600000], '명령이 아니면 턴의 시간');
  const bg = { background: { n: 1, items: [{ kind: 'shell', label: '전체 시험', id: 'b1' }] } };
  assert.deepEqual(row({ tool: 'TaskOutput', input: { task_id: 'b1' }, at: now - 3000 }, bg), ['기다리는 중: 전체 시험', 3000]);
  assert.equal(row({ tool: 'BashOutput', input: { bash_id: 'zz' } }, bg)[0], '백그라운드 일을 기다리는 중'); assert.equal(row({ tool: 'REPL', input: { description: '착지 기다리기' }, wait: true })[0], '기다리는 중: 착지 기다리기');
  for (const command of ['sleep 60; cat log', 'until grep -q OK log; do sleep 5; done', 'Start-Sleep 9']) assert.match(row({ tool: 'Bash', input: { command } })[0], /^기다리는 중: /);
  assert.match(row({ tool: 'Bash', input: { command: 'node sleepy.mjs' } })[0], /^명령 실행 중: /);
  assert.equal(row(null)[0], '생각하는 중'); assert.equal(row({ tool: 'Bash', input: { command: 'x' } }, { estimate: 'compacting' })[0], '대화를 압축하는 중');
});

test('단계 표시: 할 일이 있을 때만, 많으면 칸을 줄이고 수를 보인다', () => {
  assert.equal(stepMarks(null), null);
  assert.deepEqual(stepMarks({ total: 4, done: 2 }), { marks: ['d', 'd', 'n', ''], label: '2/4', many: false });
  const x = stepMarks({ total: 25, done: 24 }); assert.equal(x.marks.length, 10); assert.equal(x.marks[9], 'n'); assert.equal(x.many, true);
});

test('접기와 다시 그리기 표시', () => {
  assert.equal(isLong('짧은 글'), false); assert.equal(isLong('a\nb\nc\nd\ne'), true); assert.equal(isLong('가'.repeat(300)), true);
  const a = { type: 'tools', calls: [{ id: '1', tool: 'Bash', result: null }] };
  assert.notEqual(itemSig(a), itemSig({ ...a, calls: [{ id: '1', tool: 'Bash', result: { isError: false } }] }));
});

test('문구는 두 언어에 같은 열쇠로 있고, 영어 수는 하나·여럿을 가른다', () => {
  const keys = (o, p = '') => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' && !('other' in v && 'one' in v) ? keys(v, p + k + '.') : [p + k]));
  assert.deepEqual(keys(en.read).sort(), keys(ko.read).sort());
  assert.equal(te('read.count.read', { n: 1 }), '1 file read'); assert.equal(te('read.count.read', { n: 3 }), '3 files read'); assert.equal(tk('read.count.read', { n: 3 }), '파일 3개 읽음');
});

test('허락을 기다리는 명령은 도구 줄에 세지 않는다', () => {
  const c = (id, tool, result = null) => ({ id, tool, input: {}, result }), it = (calls) => [{ type: 'tools', seq: 1, calls }];
  const W = S({ state: 'waiting', ask: { kind: 'permission', tool: 'Bash' } });
  assert.deepEqual(dropAsked(it([c('1', 'Bash', {}), c('2', 'Bash')]), W)[0].calls.map((x) => x.id), ['1']);
  assert.equal(visibleItems(dropAsked(it([c('2', 'Bash')]), W)).length, 0);
  assert.deepEqual(dropAsked(it([c('1', 'Read'), c('2', 'REPL')]), W)[0].calls.map((x) => x.id), ['1'], 'REPL 안의 명령이 묻는다');
  assert.equal(visibleItems(dropAsked(it([c('2', 'Edit')]), S({ state: 'waiting', kind: 'agy', ask: { kind: 'screen' } }))).length, 0);
  const same = it([c('2', 'Bash')]); assert.equal(dropAsked(same, S({ state: 'working' })), same); assert.equal(dropAsked(same, S({ state: 'waiting', ask: { kind: 'question' } })), same);
});

test('AGY처럼 끝을 다시 주는 기록: 달라졌을 때만 갈아 끼운다', () => {
  const m = (seq, text) => ({ role: 'assistant', seq, text });
  const v = mergeRead(emptyRead(), { ok: true, rec: 'A', messages: [m(1, 'a'), m(5, 'b')], firstSeq: 1, lastSeq: 5, more: false });
  const same = mergeRead(v, { ok: true, rec: 'A', from: 2, messages: [m(5, 'b')], lastSeq: 5 }); assert.equal(same.msgs, v.msgs);
  const n = mergeRead(v, { ok: true, rec: 'A', from: 2, messages: [m(5, 'b더'), m(6, 'c')], lastSeq: 6 }); assert.deepEqual(n.msgs.map((x) => x.text), ['a', 'b더', 'c']);
});

test('아래 상태 칸: 상태 줄 글에서 값을 고르고, 없으면 아는 값으로', () => {
  assert.deepEqual(ansiLines('\x1b[32mModel\x1b[0m | \x1b[1;38;5;196m90%\x1b[22m x\x1b[39m\n\n\x1b[38;2;1;2;3mz\x1b[K'), [
    [{ text: 'Model', color: 'var(--term-green)' }, { text: ' | ' }, { text: '90%', bold: true, color: 'rgb(255, 0, 0)' }, { text: ' x', color: 'rgb(255, 0, 0)' }], [{ text: 'z', color: 'rgb(1, 2, 3)' }]]);
  assert.deepEqual(ansiLines('\x1b]8;;https://a.b\x07링크\x1b]8;;\x07'), [[{ text: '링크' }]]); assert.deepEqual(ansiLines(' \n'), []);
  assert.equal(modelText('claude-haiku-5-5'), 'Haiku 5.5'); assert.equal(modelText('claude-opus-5-6[1m]'), 'Opus 5.6 1M'); assert.equal(modelText('gpt-6-luna'), 'gpt-6-luna'); assert.equal(modelText('some-gate/claude-haiku-5-5'), 'Haiku 5.5');
  assert.equal(modelLine({ model: 'gemini-4-neon-medium', effort: 'medium' }), 'gemini-4-neon-medium'); assert.equal(modelLine({}), '');
  const usage = { providers: { codex: { provider: 'codex', windows: [{ id: '5h', usedPct: 12 }, { id: 'week', usedPct: 88 }] } } };
  const codex = S({ kind: 'codex', model: 'gpt-6-luna', effort: 'low' }), c = statusOf(codex, { ctx: { used: 60000, size: 100000, pct: 60 } }, null, usage);
  assert.deepEqual([c.model, c.effort, c.cost], ['gpt-6-luna', 'low', null]);
  assert.deepEqual(c.meters, [{ k: 'ctx', pct: 60, level: 'warn', text: '60k/100k' }, { k: '5h', pct: 12, level: 'ok', text: null }, { k: '1W', pct: 88, level: 'high', text: null }]);
  assert.deepEqual(statusOf(S({ kind: 'omo' }), { ctx: { used: 1200, size: null, pct: null }, cost: 0.0342 }, null, null).meters.map((x) => [x.k, x.pct]), [['ctx', null]]);
  assert.equal(statusOf(S({ kind: 'omo' }), { cost: 0.0342 }, null, null).cost, '$0.034'); assert.deepEqual([undefined, null, 'api', 'sdk'].map((billing) => statusOf(S({ billing }), { cost: 1 }, null, null).billed), [false, false, true, true]);
  assert.deepEqual(statusOf(S({ kind: 'omo' }), null, null, null).meters, []);
  // 사람의 상태 줄이 먼저이고, 모르는 칸은 글 그대로 남는다
  const l = statusOf(S({ model: 'claude-haiku-5-5' }), { ctx: { used: 1, size: 2, pct: 50 }, cost: 9 }, 'Haiku 5.5 (medium) | Context 46.4k/1M \x1b[32m12%\x1b[0m | Usage 5h 3% 1W \x1b[32m28%\x1b[0m | Cost ~$0.013 | 내 메모', null);
  assert.deepEqual([l.model, l.effort, l.cost, l.extra], ['Haiku 5.5', 'medium', '~$0.013', ['내 메모']]);
  assert.deepEqual(l.meters.map((x) => [x.k, x.pct, x.text]), [['ctx', 12, '46.4k/1M'], ['5h', 3, null], ['1W', 28, null]]);
  // 구독 사용량(5h·1W)은 계정 전체 공유 값이므로 판의 usage.providers[kind]에 창이 있으면 낡은 세션 상태 줄 스냅샷보다 최신 값을 우선하고, 리셋이 지났으면 옛 숫자로 폴백하지 않는다(ctx·cost·model은 세션별이라 상태 줄 우선 유지)
  const now = Date.parse('2027-01-02T01:45:00Z');
  const agyUsage = { providers: { agy: { provider: 'agy', windows: [
    { id: 'gemini-5h', usedPct: 7.7, resetsAt: now + 3600000 },
    { id: 'gemini-weekly', usedPct: 12, resetsAt: now + 86400000 },
  ] } } };
  const agyLine = 'Gemini Neon (Medium) | Context 40k/1M 4% | Usage 5h 34% 1W 41% | Cost ~$0.12';
  const fresh = statusOf(S({ kind: 'agy', model: 'gemini-4-neon-medium', effort: 'medium' }), { ctx: { used: 1000, size: 10000, pct: 10 }, cost: 9 }, agyLine, agyUsage, now);
  assert.deepEqual([fresh.model, fresh.cost], ['Gemini Neon', '~$0.120'], 'model·cost는 세션 상태 줄 우선 유지');
  assert.deepEqual(fresh.meters.map((x) => [x.k, x.pct, x.text]), [['ctx', 4, '40k/1M'], ['5h', 7.7, null], ['1W', 12, null]], '판에 해당 창이 있으면 낡은 세션 5h 34%·1W 41% 대신 최신 usage 값 사용');
  // 리셋이 지난 창은 livePct === null이며 낡은 세션 스냅샷(34%·41%)이 부활하지 않는다
  const expiredUsage = { providers: { agy: { provider: 'agy', windows: [
    { id: 'gemini-5h', usedPct: 34, resetsAt: now - 1000 },
    { id: 'gemini-weekly', usedPct: 41, resetsAt: now - 1000 },
  ] } } };
  const expired = statusOf(S({ kind: 'agy', model: 'gemini-4-neon-medium' }), null, agyLine, expiredUsage, now);
  assert.deepEqual(expired.meters.map((x) => [x.k, x.pct]), [['ctx', 4]], '리셋 지난 창은 옛 스냅샷으로 폴백하지 않는다');
  // 판이 해당 창을 아직 모를 때(!w)만 세션 상태 줄 스냅샷으로 폴백한다
  const partialUsage = { providers: { agy: { provider: 'agy', windows: [{ id: 'gemini-5h', usedPct: 5, resetsAt: now + 3600000 }] } } };
  const partial = statusOf(S({ kind: 'agy', model: 'gemini-4-neon-medium' }), null, agyLine, partialUsage, now);
  assert.deepEqual(partial.meters.map((x) => [x.k, x.pct]), [['ctx', 4], ['5h', 5], ['1W', 41]], '판이 모르는 창(1W)만 상태 줄 스냅샷으로 폴백');
  // 0% 최신값과 state:'none'(없는 창)도 낡은 세션 스냅샷으로 폴백하지 않는다
  const zeroAndNone = statusOf(S({ kind: 'agy', model: 'gemini-4-neon-medium' }), null, agyLine, { providers: { agy: { provider: 'agy', windows: [
    { id: 'gemini-5h', usedPct: 0, resetsAt: now + 3600000 },
    { id: 'gemini-weekly', usedPct: null, resetsAt: null, state: 'none' },
  ] } } }, now);
  assert.deepEqual(zeroAndNone.meters.map((x) => [x.k, x.pct]), [['ctx', 4], ['5h', 0]], '0%는 그대로 보이고 state:none 창은 옛 스냅샷으로 폴백하지 않는다');
  assert.equal(lineFacts('Gemini Neon (Medium) | x', { model: 'gemini-4-neon-medium', effort: 'medium' }).model, 'Gemini Neon (Medium)');
  assert.equal(sentKey('queued'), 'read.sentQueued'); assert.equal(sentKey('confirmed'), 'read.sentDone'); assert.equal(sentKey('unconfirmed'), null);
});

test('지금 하는 일의 자리: 답이 필요하면 아래, 일하는 중·오류는 대화 끝, 끝났거나 쉬면 없다', () => {
  const at = (s) => rowPlace(nowRow(S(s), {}, tk));
  assert.deepEqual([{ state: 'waiting', ask: { kind: 'permission', tool: 'Bash' } }, { state: 'working' }, { state: 'error' }, { state: 'exited' }, { background: { n: 1 }, turn: { startedAt: 1, endedAt: 2 } }, { turn: { startedAt: 1, endedAt: 2 } }, {}].map(at), ['foot', 'tail', 'tail', 'tail', 'tail', null, null]);
});

test('끝을 보고 있는가: 빈 자리 안에서만 올렸으면 끝, 마지막 글이 잘리면 아니다. 빈 자리가 없거나 낮으면 40px', () => {
  assert.deepEqual([[0, 0], [39, 0], [40, 0], [100, 100], [102, 100], [39, 24], [41, 24]].map(([l, r]) => atEnd(l, r)), [true, true, false, true, false, true, false]);
});

test('서브에이전트 줄: 도는 것 먼저 세 줄, 나머지는 외 n개, 펼치면 모두. 끝·실패·취소와 걸린 시간', () => {
  const it = (name, state, startedAt, endedAt = null, now) => ({ name, state, startedAt, endedAt, ...(now ? { now } : {}) });
  const v = { total: 5, running: 2, failed: 1, cancelled: 0, items: [it('느린 일', 'running', 3000, null, { k: 'tool', tool: 'Bash', input: { command: 'npm test' } }), it('첫 일', 'running', 1000, null, { k: 'tool', tool: 'Read', input: { file_path: 'C:\\x\\auth.js' } }), it('a', 'done', 1000, 5000), it('b', 'failed', 1000, 9000), it('c', 'done', 1000, 7000)] };
  const K = (k, p) => translate('ko', k, p), x = subStrip(v, K, { now: 63000 });
  assert.equal(x.head.join(' · '), '2개 작업 중 · 2개 끝남'); assert.deepEqual([x.bad, x.cut], ['실패 1', null]);
  assert.deepEqual(x.rows.map((r) => [r.name, r.state, r.text, r.ms]), [['첫 일', 'running', '파일 읽기: auth.js', 62000], ['느린 일', 'running', '명령: npm test', 60000], ['b', 'failed', '실패', 8000]]);
  assert.equal(x.more, 2); assert.equal(x.rows.length, SUB_ROWS);
  const all = subStrip(v, K, { now: 63000, open: true }); assert.deepEqual(all.rows.slice(2).map((r) => r.name), ['b', 'c', 'a']); assert.equal(all.more, 0);
  const end = subStrip({ total: 2, running: 0, failed: 0, cancelled: 1, items: [it('a', 'done', 1, 2), it('b', 'cancelled', 1, 3)] }, K); assert.deepEqual([end.head, end.bad, end.cut, end.rows[0].text], [['1개 끝남'], null, '취소 1', '취소됨']);
  assert.equal(end.one, false); assert.deepEqual(subStrip({ total: 1, running: 0, failed: 1, cancelled: 0, items: [it('a', 'failed', 1, 2)] }, K).head, [], '끝난 것이 실패뿐이면 끝남 수가 없다'); assert.equal(subStrip({ total: 1, running: 1, items: [it('a', 'running', 1)] }, K).one, true);
  assert.equal(subStrip(null, K), null); assert.equal(subStrip({ total: 0, items: [] }, K), null);
  assert.equal(subStrip({ total: 1, running: 1, items: [it('a', 'running', 9000)] }, K, { now: 1000 }).rows[0].ms, 0, '시계가 어긋나도 음수가 아니다');
});
test('서브에이전트가 지금 하는 일: 도구 줄과 같은 이름, 모르면 빈 글', () => {
  const K = (k, p) => translate('ko', k, p), E = (k, p) => translate('en', k, p), T = (tool, input) => ({ k: 'tool', tool, input });
  assert.equal(subNow(null, K), ''); assert.equal(subNow({ k: 'write' }, K), '글 쓰는 중'); assert.equal(subNow({ k: 'think' }, E), 'Thinking'); assert.equal(subNow(T('TodoWrite', {}), K), '생각하는 중');
  assert.equal(subNow(T('Edit', { file_path: 'a/b.css' }), K), '파일 고치기: b.css'); assert.equal(subNow(T('Grep', { pattern: 'x y' }), E), 'Searching: x y'); assert.equal(subNow(T('Agent', { description: 'z' }), K), '서브에이전트에 맡김');
  for (const k of ['read', 'edit', 'run', 'search', 'web', 'other']) for (const l of [ko, en]) assert.match(l.read.sub.now[k], /\{f\}/);
});

test('제목 대신 쓴 굵은 줄: 문단 전체나 첫 줄이 통째로 굵고 뒤에 글이 있을 때만', () => {
  const heads = (src) => parseMarkdown(src).map((b, i, l) => boldHead(b, i < l.length - 1, l[i + 1])).filter(Boolean).map((h) => [plainText([{ c: h.head }]), plainText([{ c: h.rest }])]);
  assert.deepEqual(heads('**무엇이 바뀌었나**\n\n글'), [['무엇이 바뀌었나', '']]);
  assert.deepEqual(heads('**단추 줄:**\n글 **굵게** 더'), [['단추 줄:', '글 굵게 더']]);
  assert.deepEqual(heads('**단추 줄**:\n- 하나'), [['단추 줄:', '']]);
  assert.deepEqual(heads('**1. `form.css` 고치기**\n\n글'), [['1. form.css 고치기', '']]);
  assert.deepEqual(heads('**v2에서 필요**\n\n글'), [['v2에서 필요', '']]);
  for (const no of ['**남은 것:** 표\n\n글', '앞 **굵게**\n\n글', '**가** **나**\n\n글', '**끝줄**', '글\n\n**끝줄**', '**끝줄:**', '**다 고쳤습니다.**\n\n글', '**Is it done?**\n\n글', '**다 고쳤습니다**\n\n글', '**이렇게 하세요:**\n\n글', '**' + '가'.repeat(61) + '**\n\n글', '- **항목**\n- 둘', '> **인용**\n>\n> 글', '| **칸** | b |\n|---|---|\n| 1 | 2 |\n\n글', '**두\n줄**\n\n글', '**---**\n\n글']) assert.deepEqual(heads(no), [], no);
  // 문장: 홀로 한 문단이고 바로 뒤가 목록·표·코드일 때만
  for (const [next, yes] of [['- 하나', 1], ['1. 하나', 1], ['|가|나|\n|---|---|\n|1|2|', 1], ['```\nx\n```', 1], ['보통 문단', 0], ['> 인용', 0], ['---', 0], ['## 제목', 0]]) assert.equal(heads('**이렇게 고치겠습니다**\n\n' + next).length, yes, next);
  assert.deepEqual(heads('**이렇게 고치겠습니다**\n- 하나'), [['이렇게 고치겠습니다', '']]); assert.equal(heads('**이렇게 고치겠습니다**\n보통 글\n\n- 하나').length, 0); assert.equal(heads('**' + '아주 긴 문장입니다 '.repeat(5) + '고치겠습니다**\n\n- 하나').length, 0); assert.equal(heads('**이렇게 고치겠습니다**').length, 0);
  // 쓰는 중: 한 번 제목이 되면 뒤에 글이 더 와도 그대로다
  const full = '앞 글\n\n**확인한 것**\n\n글이 이어진다\n\n**남은 것:** 표\n\n**다음 일**\n- 하나'; let was = 0;
  for (let i = 1; i <= full.length; i++) { const n = heads(full.slice(0, i)).length; assert.ok(n >= was, full.slice(0, i)); was = n; } assert.equal(was, 2);
});

test('멈추기 단추: 일하는 동안만, Esc 한 번이 턴을 멈추는 종류만', () => {
  const w = { state: 'working', kind: 'claude', turn: { startedAt: 5 } };
  assert.ok(canStop(w)); assert.ok(canStop({ ...w, kind: 'codex' })); assert.ok(!canStop({ ...w, kind: 'dsh' })); assert.ok(!canStop({ ...w, billing: 'sdk' }));
  for (const state of ['ready', 'waiting', 'trust_wait', 'sleeping', 'starting', 'exited', 'error']) assert.ok(!canStop({ ...w, state }), state);
  // 턴은 끝났고 뒤 일만 돈다. 휴대폰 줄(turnAt)은 같은 턴일 때만 읽은 턴을 믿는다
  assert.ok(!canStop({ ...w, turn: { startedAt: 5, endedAt: 9 } })); const p = { state: 'working', turnAt: 5 }; assert.ok(!canStop(p, { startedAt: 5, endedAt: 9 })); assert.ok(canStop(p, { startedAt: 1, endedAt: 3 })); assert.ok(canStop(p)); assert.ok(!canStop({ ...p, rest: true }));
});
test('멈추기 단추: 누르면 멈추는 중, 오래 그대로면 말하고, 보내지 못한 까닭을 보이고, 새 턴이면 처음으로', () => {
  const s = { turn: { startedAt: 5 } }, p = stopPress(s, 1000);
  assert.deepEqual(stopView(null, s, 1000), { k: 'ready' });
  assert.deepEqual(stopView(p, s, 1000 + STOP_SLOW_MS - 1), { k: 'busy' }); assert.deepEqual(stopView(p, s, 1000 + STOP_SLOW_MS), { k: 'slow' });
  assert.deepEqual(stopView({ ...p, no: 'asking' }, s, 1001), { k: 'no', why: 'asking' });
  assert.deepEqual(stopView(p, { turn: { startedAt: 9 } }, 1001), { k: 'ready' });
  assert.deepEqual(stopView(stopPress({ turnAt: 5 }, 1000), { turnAt: 9 }, 1001), { k: 'ready' }, '휴대폰 줄');
});

test('보낸 글: 기록보다 먼저 대화 끝에 서고, 기록에 적히면 같은 열쇠로 이어진다. 두 번 보이지 않는다', () => {
  const who = { k: 'human' }, msgs = [{ seq: 1, at: 10, role: 'user', text: '앞 글', who }, { seq: 5, at: 20, role: 'assistant', text: '답' }], P = (id, st, x = {}) => ({ id, st, text: '새 글', who, at: 30, ...x });
  const see = (m, pend, ed) => { const l = pendItems(pend, m, ed); return joinPend(buildItems(m, { max: Infinity }), l, m); };
  let l = see(msgs, [P('d1', 'sent')]); assert.deepEqual(l.map(itemKey), ['user:1:0', 'assistant:5:0', 'user:d1']); assert.equal(l[2].st, 'go');
  const rec = [...msgs, { seq: 9, at: 31, role: 'user', text: '새 글', who, did: 'd1' }]; l = see(rec, [P('d1', 'confirmed')]); assert.deepEqual(l.map(itemKey), ['user:1:0', 'assistant:5:0', 'user:d1']); assert.equal(l[2].st, undefined, '늦게 온 pend는 적힌 글을 겹치지 않는다');
  assert.deepEqual(see(msgs, [P('d1', 'confirmed'), P('d2', 'queued')]).map((x) => x.st).filter(Boolean), ['in', 'wait'], '같은 글 둘은 말풍선 둘');
  assert.deepEqual(['queued', 'sending', 'sent', 'confirmed', 'unconfirmed', 'failed', 'cancelled'].map((st) => pendItems([P('d', st)], [])[0].st), ['wait', 'go', 'go', 'in', 'maybe', 'no', 'off']);
  assert.deepEqual(see(msgs, [P('d1', 'sent')], ' 새  글').length, 2, '고치는 칸에 든 글');
  // 상태나 글이 바뀌면 다시 그린다
  const sig = (p) => itemSig(pendItems([p], [])[0]); assert.notEqual(sig(P('d', 'queued')), sig(P('d', 'sent'))); assert.notEqual(sig(P('d', 'queued')), sig(P('d', 'queued', { text: '헌 글' })));
  // 들어간 명령은 그 뒤에 온 답보다 앞
  const cmd = P('d3', 'confirmed', { text: '/review', cmd: true, at: 15 }); assert.deepEqual(see(msgs, [cmd]).map(itemKey), ['user:1:0', 'user:d3', 'assistant:5:0']);
  // 받기: 기록이 없어도 실려 오고, 답마다 새것으로 바뀐다
  const none = mergeRead(emptyRead(), { ok: false, why: 'no_record', pend: [P('d1', 'queued')] }); assert.equal(none.pend.length, 1); assert.equal(none.why, 'no_record');
  const got = mergeRead(none, { ok: true, rec: 'r', messages: rec, firstSeq: 1, lastSeq: 9, pend: [] }); assert.deepEqual(got.pend, []); assert.equal(mergeRead(got, { ok: true, rec: 'r', messages: [], lastSeq: 9, pend: [P('d2', 'queued')] }).pend.length, 1);
});

test('축소 상태바(phone/slim): 모델·노력 표기와 aria-label, 펼친 칸과 CSS 말줄임 규칙', () => {
  assert.equal(modelTitle({ model: 'Opus 5.6', effort: 'high' }), 'Opus 5.6 (high)');
  assert.equal(modelTitle({ model: 'gemini-4-neon-medium', effort: null }), 'gemini-4-neon-medium');
  assert.equal(modelTitle({ model: null }), '');
  const lbl = compactStatusLabel({ perm: { id: 'auto' }, model: 'Opus 5.6', effort: 'high', ctx: { pct: 42.4 }, dir: 'atrium', open: false }, tk);
  assert.equal(lbl, '자동 판단, Opus 5.6 high, 컨텍스트 42%, 펼치기');
  const lblDir = compactStatusLabel({ perm: null, model: 'gpt-6-luna', effort: null, ctx: null, dir: 'atrium', open: true }, te);
  assert.equal(lblDir, 'gpt-6-luna, atrium, show less');
  // ReadView.jsx 축소(phone/slim) 분기: button.line과 div.more 모두에 data-role="read-model"을 그리고, read.css에서 말줄임·펼침 small 표시를 보장한다
  const rv = fs.readFileSync(new URL('../src/renderer/ReadView.jsx', import.meta.url), 'utf8');
  const phoneBranch = rv.slice(rv.indexOf('if (phone) {'), rv.indexOf('<div className="rv-bar nodrag"'));
  assert.match(phoneBranch, /data-role="read-model"/);
  assert.match(phoneBranch, /data-role="read-bar-more"[\s\S]*\{model \?/);
  assert.match(phoneBranch, /className="line"[\s\S]*\{perm\}\{model\}/);
  const css = fs.readFileSync(new URL('../src/renderer/read.css', import.meta.url), 'utf8');
  assert.match(css, /\.rv-bar\.one \.line \.mdl\s*\{[^}]*min-width:\s*0[^}]*text-overflow:\s*ellipsis/);
  assert.match(css, /\.rv-bar\.one \.more \.mdl small\s*\{\s*display:\s*inline;\s*\}/);
  assert.match(css, /\.rv-bar:not\(\.one\) \.g > \.mdl/, '좁은 폭 숨김 규칙은 펼친 .one .more 모델을 가리지 않는다');
});

test('잠든 세션 깨우기 & 읽기·터미널 전환: 개별 전환은 깨우고, 전역 스위치는 잠든 세션을 깨우지 않는다', () => {
  const sleep = S({ state: 'sleeping' }), waking = S({ state: 'sleeping', waking: { at: 1 } }), ready = S({ state: 'ready' });
  // 불변식: 전역 cardFace='read'에서도 잠든 캔버스 카드는 isReading === false(그대로 잠든 얼굴)
  assert.equal(isReading(sleep, { cardFace: 'read' }), false);
  // PC 내 대화: 전역 터미널 스위치('all')는 잠든 세션을 터미널로 치지 않고, 개별 메뉴로 터미널을 누를 때만 keep + 깨우기
  assert.equal(paneTermActive(sleep, null), false);
  assert.equal(paneTermActive(sleep, 'all'), false);
  assert.equal(paneTermActive(sleep, 'keep'), true);
  assert.equal(paneTermActive(ready, 'all'), true);
  assert.deepEqual(sleepPaneSwitch(sleep, null), { toTerm: true, mode: 'keep', shouldWake: true });
  assert.deepEqual(sleepPaneSwitch(sleep, 'all'), { toTerm: true, mode: 'keep', shouldWake: true });
  assert.deepEqual(sleepPaneSwitch(waking, null), { toTerm: true, mode: 'keep', shouldWake: false });
  assert.deepEqual(sleepPaneSwitch(sleep, 'keep'), { toTerm: false, mode: 'read', shouldWake: false });
  assert.deepEqual(sleepPaneSwitch(ready, null), { toTerm: true, mode: 'flip', shouldWake: false });
  assert.deepEqual(sleepPaneSwitch(ready, 'keep'), { toTerm: false, mode: 'flip', shouldWake: false });
  // 휴대폰 내 대화: 잠든 canRead 세션도 전환 가능(종료·셸·원격·SDK는 제외)
  assert.equal(canSwitchMobileTalk(sleep), true);
  assert.equal(canSwitchMobileTalk(ready), true);
  assert.equal(canSwitchMobileTalk(S({ state: 'exited' })), false);
  assert.equal(canSwitchMobileTalk(S({ kind: 'shell', state: 'sleeping' })), false);
  assert.equal(canSwitchMobileTalk(S({ billing: 'sdk', state: 'sleeping' })), false);
  // 캔버스 잠든 카드 개별 스위치: 읽기는 깨우지 않고 이 카드만 읽기 화면, 터미널은 이 카드만 깨우기
  assert.deepEqual(sleepCardFaceAction(sleep, true, false), { sleepRead: true, switchGlobalTerm: false, shouldWake: false });
  assert.deepEqual(sleepCardFaceAction(sleep, true, true), { sleepRead: true, switchGlobalTerm: false, shouldWake: false });
  assert.deepEqual(sleepCardFaceAction(sleep, false, false), { sleepRead: false, switchGlobalTerm: false, shouldWake: true });
  assert.deepEqual(sleepCardFaceAction(sleep, false, true), { sleepRead: false, switchGlobalTerm: true, shouldWake: true });
  assert.deepEqual(sleepCardFaceAction(waking, false, true), { sleepRead: false, switchGlobalTerm: true, shouldWake: false });
  assert.equal(sleepCardFaceAction(ready, true, false), null);
  // 화면 구조: PC·휴대폰 내 대화의 잠든 읽기 가능 세션에 원클릭 깨우기 단추 노출 + 번역 열쇠 쌍 존재
  const pc = fs.readFileSync(new URL('../src/renderer/MyTalks.jsx', import.meta.url), 'utf8');
  assert.match(pc, /s\.state === 'sleeping' && reads\(s\)[\s\S]*data-action="talk-wake"/);
  const mob = fs.readFileSync(new URL('../src/renderer/MobileTalks.jsx', import.meta.url), 'utf8');
  assert.match(mob, /data-role="mp-sleep-bar"[\s\S]*data-action="mp-wake"/);
  assert.ok(ko.talks.wakeTitle && en.talks.wakeTitle);
});
