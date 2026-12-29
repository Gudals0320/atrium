// 읽기 화면 아래의 "도는 일" 덩어리: 셸 줄, 종류와 차례, 접는 차례, 휴대폰의 한 줄
import test from 'node:test';
import assert from 'node:assert/strict';
import { shellRows, runKinds, layRuns, runLine, RUN_LINES } from '../src/renderer/lib/run-block.js';
import { translate } from '../src/renderer/lib/i18n.js';
import '../src/renderer/locales/ko.js';

const t = (k, v) => translate('ko', k, v);
const sub = (name, state = 'running', i = 0) => ({ name, state, startedAt: 1000 + i, endedAt: state === 'running' ? null : 5000 });
const subsOf = (...l) => ({ total: l.length, running: l.filter((x) => x.state === 'running').length, failed: l.filter((x) => x.state === 'failed').length, cancelled: 0, items: l });
const crew = (id, mod, k = 'work') => ({ id, name: id, mod, role: 'r', k, text: '', at: null, s: {} });
const many = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const lines = (l) => l.reduce((n, x) => n + (x.one ? 1 : 1 + x.shown.length), 0);

test('셸 줄: 하위 에이전트와 이미 끝난 것은 빼고, 감시는 이름표를 단다', () => {
  const s = { background: { n: 6, items: [{ kind: 'shell', label: 'npm run dev', id: 'b1', startedAt: 5 }, { kind: 'agent', label: 'x', id: 'a1' }, { kind: 'monitor', label: '오류 줄', id: 'm1' }, { kind: 'shell', label: 'done', id: 'b2' }, { kind: 'shell', label: null }, { kind: 'shell', label: null }, { kind: 'shell', label: null, old: true }, { kind: 'shell', label: '갈래의 명령', id: 'x', sub: true }, { kind: 'cron', label: 'c' }] } };
  const r = shellRows(s, ['b2'], t);
  assert.deepEqual(r.map((x) => [x.name, x.tag, x.at]), [['npm run dev', null, 5], ['오류 줄', '모니터', null], ['셸', null, null], ['셸', null, null]]);
  assert.equal(new Set(r.map((x) => x.key)).size, 4); assert.deepEqual(shellRows({}, null, t), []); assert.deepEqual(shellRows({ background: null }, [], t), []);
});

test('종류: 차례는 늘 같고 도는 것이 없는 종류는 없다', () => {
  assert.deepEqual(runKinds({}, t), []);
  const k = runKinds({ subs: subsOf(sub('a'), sub('b', 'failed')), shells: [{ key: '1', name: 's' }], crew: [crew('w1', false), crew('m1', true, 'wait'), crew('w2', false, 'error')] }, t);
  assert.deepEqual(k.map((x) => [x.k, x.n, x.wait, x.error]), [['subs', 1, 0, 1], ['shell', 1, 0, 0], ['mod', 1, 1, 0], ['worker', 2, 0, 1]]);
  assert.deepEqual(k[3].rows.map((r) => r.hot), [false, true]); assert.equal(k[0].rows.find((r) => r.name === 'b').hot, true);
});

test('접기: 여섯 줄 안이면 모두, 넘치면 줄이 많은 종류부터. 기다림과 오류는 남고, 누른 종류는 그대로 펴 있다', () => {
  const of = (a, b, m, w) => runKinds({ subs: a ? subsOf(...many(a, (i) => sub('s' + i, 'running', i))) : null, shells: many(b, (i) => ({ key: 'b' + i, name: 'b' + i })), crew: [...many(m, (i) => crew('m' + i, true)), ...w] }, t);
  const few = layRuns(of(1, 1, 1, [crew('w', false)])); assert.ok(few.every((x) => x.one && x.open)); assert.equal(lines(few), 4);
  assert.ok(layRuns(of(5, 0, 0, [])).every((x) => x.open)); assert.equal(layRuns(of(6, 0, 0, []))[0].open, false);
  const x = layRuns(of(2, 1, 1, [crew('w1', false), crew('w2', false, 'wait'), crew('w3', false), crew('w4', false, 'error')]));
  assert.deepEqual(x.map((y) => [y.k, y.open]), [['subs', false], ['shell', true], ['mod', true], ['worker', false]]); assert.deepEqual(x[3].shown.map((r) => r.id), ['w2', 'w4']); assert.equal(lines(x), RUN_LINES);
  const y = layRuns(of(4, 0, 0, many(3, (i) => crew('w' + i, false)))); assert.deepEqual(y.map((z) => z.open), [false, true], '많은 것부터 하나만');
  const p = layRuns(of(4, 0, 0, many(3, (i) => crew('w' + i, false))), { subs: true }); assert.deepEqual(p.map((z) => z.open), [true, false], '편 것은 두고 다른 것을 접는다');
  assert.equal(layRuns(of(2, 0, 0, []), { subs: false })[0].open, false); assert.equal(layRuns(of(9, 9, 0, []), {}, Infinity).every((z) => z.open), true);
  const hot = layRuns(of(0, 0, 0, many(9, (i) => crew('w' + i, false, 'wait')))); assert.equal(hot[0].shown.length, 9, '모두 기다리면 접을 것이 없다');
});

test('한 줄: 종류와 수, 0은 빼고 기다림과 오류는 따로', () => {
  const l = runLine(runKinds({ subs: subsOf(sub('a'), sub('b', 'running', 1)), shells: [{ key: '1', name: 's' }], crew: [crew('m', true), crew('w1', false), crew('w2', false, 'wait'), crew('w3', false, 'error')] }, t), t);
  assert.equal(l.parts.map((p) => p.text + ' ' + p.n).join(' · '), '서브에이전트 2 · 셸 1 · 모더레이터 1 · 워커 3'); assert.deepEqual([l.wait, l.error], [1, 1]);
  assert.equal(runLine([], t), null); assert.equal(runLine(runKinds({ subs: subsOf(sub('a', 'done')), shells: [{ key: '1', name: 's' }] }, t), t).parts.map((p) => p.k).join(), 'shell');
});
