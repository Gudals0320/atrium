// 읽기 화면의 고쳐 다시 보내기: 고치는 글을 쥐기, 판의 답에 따른 다음 값, 키
import test from 'node:test';
import assert from 'node:assert/strict';
import { editOf, setEdit, onEdit, sendEdit, afterEdit, loadEdits, editKey, editOver, whyKey, atKey, dropParts, wroteOf, setWrote } from '../src/renderer/lib/read-edit.js';
import ko from '../src/renderer/locales/ko.js';
import en from '../src/renderer/locales/en.js';

const S = { sessionId: 's', address: 'w' }, start = (more = {}) => setEdit('s', { rec: 'r', seq: 5, text: '고친 글', k: 'edit', ...more });
const api = (answer) => { const calls = []; return { calls, call: async (m, p) => { calls.push([m, p]); const a = typeof answer === 'function' ? answer(m) : answer; if (a instanceof Error) throw a; return a; } }; };

test('보내기: 기록 이름과 자리, 글을 넘기고 끝나면 done', async () => {
  start(); const a = api({ ok: true }); const p = sendEdit(a, S); assert.equal(editOf('s').k, 'busy'); await p; assert.equal(editOf('s').k, 'done');
  assert.deepEqual(a.calls, [['session.editResend', { session: 's', rec: 'r', seq: 5, text: '고친 글' }]]);
});
test('겹쳐 누르거나 빈 글이면 보내지 않는다', async () => {
  start(); const a = api({ ok: true }); await Promise.all([sendEdit(a, S), sendEdit(a, S)]); assert.equal(a.calls.length, 1);
  start({ text: ' \n' }); await sendEdit(a, S); assert.equal(a.calls.length, 1); assert.equal(editOf('s').k, 'edit');
});
test('실패하면 글을 쥐고 어디까지 갔는지 남긴다. 거둔 뒤에는 보통 보내기로', async () => {
  start(); await sendEdit(api({ ok: false, at: 'stopped', reason: 'other_row' }), S); assert.deepEqual([editOf('s').k, editOf('s').at, editOf('s').text], ['fail', 'stopped', '고친 글']);
  await sendEdit(api({ ok: false, at: 'taken', reason: 'not_sent' }), S); const a = api({}); await sendEdit(a, S);
  assert.deepEqual(a.calls, [['session.send', { target: ['w'], text: '고친 글' }]]); assert.equal(editOf('s').k, 'done');
  start({ k: 'fail', at: 'taken' }); await sendEdit(api(Object.assign(new Error('x'), { code: 'not_found' })), S); assert.deepEqual([editOf('s').k, editOf('s').at, editOf('s').reason, editOf('s').text], ['fail', 'taken', 'failed', '고친 글']);
});
test('거뒀지만 터미널에 옛 글이나 치워 둔 글이 남았으면 판이 치우고 보내게 한다', async () => {
  for (const x of [{ reason: 'box' }, { reason: 'not_sent', draft: 'stashed' }]) { start({ k: 'fail', at: 'taken', ...x }); const a = api({ ok: true }); await sendEdit(a, S); assert.equal(a.calls[0][0], 'session.editResend'); }
});
test('들어갔는지 모르면 다음에는 판이 기록을 보고 정하게 한다(두 번 들어가지 않게)', async () => {
  start({ k: 'fail', at: 'taken' }); await sendEdit(api(new Error('끊김')), S); assert.deepEqual([editOf('s').at, editOf('s').reason], ['maybe', 'unconfirmed']);
  const a = api({ ok: false, at: 'none', reason: 'changed' }); await sendEdit(a, S); assert.equal(a.calls[0][0], 'session.editResend'); assert.deepEqual([editOf('s').at, editOf('s').reason], ['maybe', 'changed'], '앞에서 간 자리는 그대로');
  await sendEdit(a, S); assert.deepEqual(a.calls.map((c) => c[0]), ['session.editResend', 'session.editResend'], '몇 번을 눌러도 보통 보내기로 두 번 넣지 않는다'); assert.equal(afterEdit({ text: 'a' }, { ok: false, at: 'taken', reason: 'unconfirmed' }).at, 'maybe');
  assert.deepEqual([afterEdit({ text: 'a', at: 'taken', wrote: 'restored' }, { ok: true, files: 'skipped' }).wrote, afterEdit({ text: 'a', at: 'taken' }, { ok: true, files: 'skipped' }).wrote, afterEdit({ text: 'a', wrote: 'skipped' }, { ok: true, files: 'restored' }).wrote], ['restored', 'skipped', 'restored'], '앞서 되돌린 것을 손대지 않았다로 덮지 않는다');
  assert.equal(afterEdit({ text: 'a', at: 'stopped' }, { ok: false, at: 'none', reason: 'busy' }).at, 'stopped'); assert.equal(afterEdit({ text: 'a', at: 'none' }, { ok: false, at: 'none', reason: 'busy', draft: 'stashed' }).draft, 'stashed');
});
test('창을 다시 불러와도 글이 남는다. 보내던 중이었으면 어디까지 됐는지 모른다', () => {
  const now = 1e12, st = (o) => { const l = Object.entries(o); return { length: l.length, key: (i) => 'atrium.readEdit.' + l[i][0], getItem: (k) => { const x = o[k.slice(16)]; return typeof x === 'string' ? x : JSON.stringify(x); } }; }, v = { rec: 'r', seq: 1, text: '글', t: now };
  const m = loadEdits(st({ a: { ...v, k: 'busy' }, b: { ...v, k: 'fail', at: 'taken', reason: 'not_sent' }, c: { ...v, k: 'done' }, d: { ...v, k: 'edit', t: now - 9 * 864e5 }, e: { ...v, k: 'busy', at: 'taken' } }), now);
  assert.deepEqual([...m].map(([k, x]) => [k, x.k, x.at, x.text]), [['a', 'fail', 'lost', '글'], ['b', 'fail', 'taken', '글'], ['e', 'fail', 'maybe', '글']]); assert.equal(m.get('e').reason, 'unconfirmed');
  assert.equal(loadEdits(st({ a: '깨진 값' })).size, 0); assert.equal(loadEdits(null).size, 0);
});
test('답을 못 받으면 모른다고 하고, 판이 거절했으면 바뀐 것이 없다', async () => {
  start(); await sendEdit(api(Object.assign(new Error('x'), { code: 'disconnected' })), S); assert.equal(editOf('s').at, 'lost'); assert.equal(editOf('s').text, '고친 글');
  start(); await sendEdit(api(Object.assign(new Error('x'), { code: 'not_found' })), S); assert.equal(editOf('s').at, 'none'); assert.equal(afterEdit({ text: 'a' }, null).at, 'lost');
});
test('바뀌면 알린다. 보내는 동안 취소되지 않은 값만 바꾼다', async () => {
  let n = 0; const off = onEdit(() => { n++; }); start(); setEdit('s', null); off(); start(); assert.equal(n, 2);
  let done; const p = sendEdit({ call: () => new Promise((r) => { done = r; }) }, S); setEdit('s', null); done({ ok: false, at: 'none', reason: 'busy' }); await p; assert.equal(editOf('s'), null);
});
test('키: Enter 보내기, Shift+Enter 줄바꿈, 조합 중의 Enter·Esc는 조합의 것, 휴대폰 Enter는 줄바꿈', () => {
  const k = (o, phone) => editKey({ key: 'Enter', ...o }, phone);
  assert.equal(k({}), 'send'); assert.equal(k({ shiftKey: true }), null); assert.equal(k({ isComposing: true }), null); assert.equal(k({ keyCode: 229 }), null); assert.equal(k({ key: 'Escape' }), 'cancel'); assert.equal(k({ key: 'Escape', isComposing: true }), null); assert.equal(k({}, true), null); assert.equal(k({ key: 'a' }), null); assert.equal(editKey({ key: 'Escape' }, false, true), null, '옛 글을 거둔 뒤에는 Esc로 버리지 않는다');
});
test('까닭과 자리의 글이 두 언어에 모두 있다(판의 까닭 전부)', () => {
  const at = (o, p) => p.split('.').reduce((x, y) => x && x[y], o), reasons = ['empty', 'unsupported', 'busy', 'asking', 'compacting', 'not_ready', 'delivering', 'typing', 'changed', 'vim', 'screen', 'queued', 'draft', 'still_running', 'box', 'no_list', 'other_row', 'small', 'compacted', 'far', 'no_actions', 'other_quote', 'not_seen', 'new_turn', 'gone', 'timeout', 'error', 'not_sent', 'unconfirmed'];
  for (const d of [ko, en]) { for (const r of reasons) assert.equal(typeof at(d, whyKey(r)), 'string', r); for (const a of ['none', 'stopped', 'unsure', 'taken', 'maybe', 'lost', '?']) assert.equal(typeof at(d, atKey(a)), 'string', a); }
});

// ---------- 앞 메시지 ----------
const OK = { ok: true, n: 3, sessions: 1, boards: 0, last: 77, files: true }, both = (check, send) => api((m) => (m === 'session.editCheck' ? check : send));
test('앞 메시지: 먼저 무엇이 빠지는지 묻고, 확인 단추를 눌러야 보낸다. 겹쳐 누른 것과 Enter는 아니다', async () => {
  start({ older: true }); const a = both(OK, { ok: true, files: 'restored' }); const p = sendEdit(a, S); assert.equal(editOf('s').k, 'check'); await sendEdit(a, S); await p; let e = editOf('s');
  assert.deepEqual([e.k, e.ask.n, e.ask.files, e.files, e.text], ['ask', 3, true, false, '고친 글']); assert.deepEqual(a.calls, [['session.editCheck', { session: 's', rec: 'r', seq: 5 }]]);
  await sendEdit(a, S); await sendEdit(a, S, { yes: true }); assert.equal(a.calls.length, 1, 'Enter와 바로 이어 누른 것'); setEdit('s', { ...e, files: true });
  await sendEdit(a, S, { yes: true, now: Date.now() + 900 }); assert.deepEqual(a.calls[1], ['session.editResend', { session: 's', rec: 'r', seq: 5, text: '고친 글', older: true, last: 77, files: true }]); assert.equal(editOf('s').k, 'done'); assert.equal(wroteOf('s'), 'restored'); setWrote('s', null); assert.equal(wroteOf('s'), null);
});
test('앞 메시지: 못 하면 다시 물어보고, 이미 거뒀으면 다시 묻지 않는다', async () => {
  const later = { yes: true, now: Date.now() + 9000 };
  start({ older: true }); await sendEdit(both({ ok: false, reason: 'far' }), S); assert.deepEqual([editOf('s').k, editOf('s').at, editOf('s').reason], ['fail', 'none', 'far']);
  let a = both(OK, { ok: false, at: 'stopped', reason: 'other_row' }); await sendEdit(a, S); await sendEdit(a, S, later); assert.deepEqual([editOf('s').k, editOf('s').at], ['fail', 'stopped']); await sendEdit(a, S); assert.deepEqual([editOf('s').k, editOf('s').at], ['ask', 'stopped']);
  a = both(OK, { ok: false, at: 'taken', reason: 'box', files: 'failed' }); await sendEdit(a, S, later); assert.equal(editOf('s').wrote, 'failed'); a.calls.length = 0; await sendEdit(a, S); assert.deepEqual(a.calls.map((c) => c[0]), ['session.editResend']); assert.equal(a.calls[0][1].last, 77);
  start({ older: true }); await sendEdit(both(new Error('끊김')), S); assert.deepEqual([editOf('s').k, editOf('s').at], ['fail', 'none'], '묻기만 했으니 바뀐 것이 없다');
});
test('앞 메시지: 확인 한 줄의 글과, 창을 다시 불러온 뒤', () => {
  const at = (o, p) => p.split('.').reduce((x, y) => x && x[y], o), keys = (a) => dropParts(a).map((x) => x[0].split('.').pop());
  assert.deepEqual([keys({ n: 3 }), keys({ n: 1, sessions: 1 }), keys({ n: 4, sessions: 1, boards: 2 }), keys({ n: 0 }), keys({ n: 2, boards: 1 })], [['n'], ['one', 'sessions'], ['n', 'both'], ['none'], ['n', 'boards']]);
  for (const d of [ko, en]) for (const k of ['drop.n', 'drop.one', 'drop.none', 'drop.sessions', 'drop.boards', 'drop.both', 'check', 'sendDrop', 'files', 'filesNote', 'hide', 'wrote.restored', 'wrote.none', 'wrote.failed']) assert.equal(typeof at(d, 'read.edit.' + k), 'string', k);
  const o = { a: { rec: 'r', seq: 1, text: '글', t: 1e12, older: true, k: 'ask', ask: OK, files: true }, b: { rec: 'r', seq: 1, text: '글', t: 1e12, older: true, k: 'busy', ask: OK } }, l = Object.keys(o), m = loadEdits({ length: 2, key: (i) => 'atrium.readEdit.' + l[i], getItem: (k) => JSON.stringify(o[k.slice(16)]) }, 1e12);
  assert.deepEqual([m.get('a').k, m.get('a').ask, m.get('a').older], ['edit', undefined, true], '다시 묻는다'); assert.deepEqual([m.get('b').at, m.get('b').ask.last], ['lost', 77]);
});
test('editOver: 완료 후 Claude Code(자리 사라짐)와 AGY(같은 seq에 고친 글 반영) 모두 즉시 칸을 닫는다', () => {
  const ed = { rec: 'c.db', seq: 2, text: '고친 글', k: 'done' };
  const v = { loaded: true, rec: 'c.db' };
  assert.equal(editOver({ ...ed, k: 'busy' }, v, []), false);
  assert.equal(editOver(ed, { loaded: false, rec: 'c.db' }, []), false);
  assert.equal(editOver(ed, v, [{ type: 'user', seq: 2, text: '옛 글' }]), false, '아직 옛 글이 남아 있으면 기다린다');
  assert.equal(editOver(ed, v, [{ type: 'user', seq: 2, text: '고친 글' }]), true, 'AGY: 같은 seq에 고친 글이 들어오면 즉시 닫는다');
  assert.equal(editOver(ed, v, [{ type: 'user', seq: 2, text: ' 고친 글 \n' }]), true, '앞뒤 공백 차이도 같은 글로 본다');
  assert.equal(editOver(ed, { loaded: true, rec: 'other.db' }, [{ type: 'user', seq: 2, text: '옛 글' }]), true, '다른 기록으로 바뀌면 닫는다');
  assert.equal(editOver(ed, v, [{ type: 'user', seq: 100, text: '고친 글' }]), true, 'Claude Code: 옛 seq가 빠지면 즉시 닫는다');
});
