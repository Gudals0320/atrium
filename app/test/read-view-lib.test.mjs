// 읽기 화면의 순수 함수(lib/read-view.js, lib/sdk-face.js buildItems 넓힌 칸)와 두 언어 문구. 창 시험은 e2e/read-view.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildItems } from '../src/renderer/lib/sdk-face.js';
import { canRead, isReading, readPhoneFace, savePhoneFace, toolKind, toolLine, callRow, visibleItems, itemKey, itemSig, isLong, emptyRead, mergeRead, KEEP_MAX, KEEP_TO, nowRow, callNow, askText, stepMarks, durText } from '../src/renderer/lib/read-view.js';
import { translate } from '../src/renderer/lib/i18n.js';
import ko from '../src/renderer/locales/ko.js';
import en from '../src/renderer/locales/en.js';

const tk = (k, v) => translate('ko', k, v), te = (k, v) => translate('en', k, v);
const use = (id, tool, input = {}, x = {}) => ({ role: 'tool_use', tool, input, toolUseId: id, seq: 1, ...x });
const res = (id, isError = false) => ({ role: 'tool_result', toolUseId: id, isError, seq: 2 });
const S = (x = {}) => ({ sessionId: 'a', state: 'ready', billing: null, hooked: true, ...x });

test('스위치가 있는 세션: 이 PC의 Claude Code 터미널 세션만. 기본은 터미널', () => {
  assert.equal(canRead(S()), true); assert.equal(canRead(S({ kind: 'claude' })), true);
  for (const x of [{ kind: 'codex' }, { kind: 'shell' }, { machine: { id: 'm' } }, { hooked: false }, { billing: 'sdk' }]) assert.equal(canRead(S(x)), false, JSON.stringify(x));
  assert.equal(isReading(S()), false); assert.equal(isReading(S({ readView: true })), true); assert.equal(isReading(S({ readView: true, kind: 'codex' })), false);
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
  assert.deepEqual([w.k, w.text, durText(w.ms, tk)], ['work', '단위 시험 돌리기', '3분 12초']); assert.equal(w.steps.total, 4);
  assert.equal(callNow({ tool: 'Bash', input: { command: 'npm test' } }, tk), 'npm test 실행 중'); assert.equal(callNow({ tool: 'Edit', input: { file_path: 'C:\\t\\mobile.css' } }, tk), 'mobile.css 고치는 중');
  assert.equal(nowRow(S({ state: 'working' }), { items: [], now }, tk).text, '생각하는 중');
  assert.equal(nowRow(S({ state: 'working' }), { items: [], running: { tool: 'Bash', input: { command: 'sleep 5', description: '5초 기다리기' } }, now }, tk).text, '5초 기다리기', '기록에 아직 없는 도구는 판이 알려 준 것으로');
  const d = nowRow(S({ turn: { startedAt: 1000, endedAt: 61000 } }), { items: [], now }, tk); assert.deepEqual([d.k, d.text, d.ms], ['done', '끝남', 60000]);
  assert.equal(nowRow(S(), {}, tk).k, 'idle');
  const q = nowRow(S({ state: 'waiting', ask: { kind: 'permission', tool: 'Bash' } }), {}, tk); assert.deepEqual([q.k, q.text, q.act], ['ask', '명령을 실행해도 되는지 묻고 있습니다', 'terminal']);
  assert.equal(askText(S({ ask: { kind: 'question', questions: [{ question: '어느 색?' }] } }), tk), '어느 색?'); assert.equal(askText(S({ state: 'trust_wait' }), tk), '이 폴더를 믿는지 묻고 있습니다');
  assert.deepEqual([nowRow(S({ state: 'error', error: { message: '한도' } }), {}, tk).text, nowRow(S({ state: 'error' }), {}, tk).text], ['한도', '오류로 멈췄습니다']);
  assert.deepEqual([nowRow(S({ state: 'sleeping' }), {}, tk).act, nowRow(S({ state: 'sleeping', waking: {} }), {}, tk).k, nowRow(S({ state: 'exited' }), {}, tk).k], ['wake', 'work', 'end']);
  assert.match(nowRow(S({ background: { n: 2 }, turn: { startedAt: 1, endedAt: 2 } }), {}, tk).text, /백그라운드 일 2개/);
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
