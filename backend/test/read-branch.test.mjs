// 되돌려 버려진 갈래(read-branch.mjs)와 읽기 화면 읽개: 무엇이 빠지고 무엇은 절대 빠지지 않는가, 꼬리부터 읽기, 이어 받기
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Branches, lineNode } from '../src/read-branch.mjs';
import { ReadReader, ReadView } from '../src/read-view.mjs';
import { emptyRead, mergeRead } from '../../app/src/renderer/lib/read-view.js';

const at = '2026-12-20T01:00:00Z', J = (l) => l.map((x) => JSON.stringify(x) + '\n').join('');
const user = (u, p, text, more = {}) => ({ type: 'user', uuid: u, parentUuid: p, message: { role: 'user', content: text }, timestamp: at, ...more });
const say = (u, p, text) => ({ type: 'assistant', uuid: u, parentUuid: p, message: { role: 'assistant', content: [{ type: 'text', text }] }, timestamp: at });
const use = (u, p, id) => ({ type: 'assistant', uuid: u, parentUuid: p, message: { role: 'assistant', content: [{ type: 'tool_use', id, name: 'Read', input: { file_path: id } }] }, timestamp: at });
const res = (u, p, id) => ({ type: 'user', uuid: u, parentUuid: p, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: 'ok' }] }, timestamp: at });
const sys = (u, p, subtype, more = {}) => ({ type: 'system', subtype, uuid: u, parentUuid: p, timestamp: at, ...more });
const queued = (u, p, prompt) => ({ type: 'attachment', uuid: u, parentUuid: p, attachment: { type: 'queued_command', prompt }, timestamp: at });
const noise = { type: 'last-prompt', leafUuid: 'x', sessionId: 's' };

const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'readbranch-'));
async function all(list, chunk) {
  const f = path.join(dir(), 'a.jsonl'); fs.writeFileSync(f, J(list));
  const R = new ReadReader(chunk ? { chunk } : {}), e = R.entry({ k: 'claude', f }); await R.sync(e); R.until(e, () => false);
  return e.msgs.map((m) => m.text || m.role + ':' + m.toolUseId);
}
const A = [user('a', null, '가'), say('b', 'a', '답가'), user('c', 'b', '나'), say('d', 'c', '답나')];

test('되돌린 뒤 새 글: 옛 글과 그 뒤가 모두 빠지고 앞과 새 글은 남는다. 어떤 크기로 읽어도 같다', async () => {
  const l = [...A, user('e', 'd', '다'), use('f', 'e', 't1'), res('g', 'f', 't1'), queued('h', 'g', '끼어든 글'), say('i', 'h', '답다'), noise, user('j', 'b', '나 고침'), say('k', 'j', '새 답')];
  for (const chunk of [undefined, 64, 200, 700]) assert.deepEqual(await all(l, chunk), ['가', '답가', '나 고침', '새 답'], String(chunk));
});
test('보낸 직후 거둔 글(답 없음)과, 되돌리기를 거듭한 기록', async () => {
  assert.deepEqual(await all([...A, user('e', 'd', '틀림'), user('f', 'd', '고침'), say('g', 'f', '답')]), ['가', '답가', '나', '답나', '고침', '답']);
  assert.deepEqual(await all([...A, user('e', 'd', '1'), user('f', 'd', '2'), user('g', 'd', '3'), say('h', 'g', '답3'), user('i', 'b', '4')]), ['가', '답가', '4']);
});
test('되돌리지 않은 기록은 한 줄도 잃지 않는다: 나란한 도구 호출, 도는 턴에 끼어든 글, 하위 에이전트, 늦게 온 결과', async () => {
  const l = [user('a', null, '가'), use('b', 'a', 't1'), use('c', 'b', 't2'), use('d', 'c', 't3'), res('e', 'b', 't1'), res('f', 'c', 't2'), queued('q', 'f', '끼어든 글'), res('g', 'd', 't3'), say('h', 'g', '답'),
    { ...user('s1', 'a', '하위 글'), isSidechain: true }, { ...user('s2', 'a', '하위 글 2'), isSidechain: true }, user('i', 'h', '나')];
  assert.deepEqual(await all(l), ['가', 'tool_use:t1', 'tool_use:t2', 'tool_use:t3', 'tool_result:t1', 'tool_result:t2', '끼어든 글', 'tool_result:t3', '답', '나']);
  assert.deepEqual(await all([user('a', null, '가'), use('b', 'a', 't1'), user('n', 'b', '글로 된 결과 안내'), res('c', 'b', 't1'), say('d', 'c', '답')]), ['가', 'tool_use:t1', '글로 된 결과 안내', 'tool_result:t1', '답']);
});
test('압축: 부모가 빈 경계와 요약을 지나도 앞이 남고, 압축 앞으로 되돌리면 경계까지 빠진다. 없는 줄을 가리키는 경계는 모른 척한다', async () => {
  const cut = [sys('x', null, 'compact_boundary', { logicalParentUuid: 'd' }), user('y', 'x', '요약', { isCompactSummary: true }), user('z', 'y', '다'), say('w', 'z', '답다')];
  assert.deepEqual(await all([...A, ...cut]), ['가', '답가', '나', '답나', '다', '답다']);
  assert.deepEqual(await all([...A, ...cut, user('v', 'b', '나 고침')]), ['가', '답가', '나 고침']);
  assert.deepEqual(await all([...A, sys('x', null, 'compact_boundary', { logicalParentUuid: '없음' }), user('z', 'x', '다')], 200), ['가', '답가', '나', '답나', '다']);
});
test('거둔 글 뒤에 새 글보다 시스템 줄이 먼저 오면 그때 빠진다. 중단 표시만으로는 빠지지 않는다', async () => {
  assert.deepEqual(await all([...A, user('e', 'd', '틀림'), sys('f', 'd', 'away_summary'), user('g', 'f', '고침')]), ['가', '답가', '나', '답나', '고침']);
  assert.deepEqual(await all([...A, user('e', 'd', '[Request interrupted by user]'), user('f', 'd', '이어서')]), ['가', '답가', '나', '답나', '이어서']);
});
test('줄 꼴: uuid 없는 줄·하위 에이전트는 보지 않고 도구 결과·답은 갈래를 열지 않는다', () => {
  assert.equal(lineNode(noise, 0), null); assert.equal(lineNode(null, 0), null); assert.equal(lineNode({ ...user('a', 'b', 'x'), isSidechain: true }, 0), null);
  const f = (o) => { const n = lineNode(o, 0); return [n.pr, n.x]; };
  assert.deepEqual([user('a', 'b', '글'), res('a', 'b', 't'), say('a', 'b', '답'), sys('a', 'b', 'x'), user('a', 'b', '글', { isMeta: true }), queued('a', 'b', '글')].map(f), [[true, true], [false, false], [false, false], [false, true], [false, true], [false, false]]);
});
test('앞을 버린 뒤에도 정한 것이 남고 다시 읽을 것이 없다', () => {
  const b = new Branches(), n = (s, u, p, pr = true) => ({ s, u, p, pr, x: pr, wait: !!p });
  b.push([n(0, 'a', null), n(10, 'b', 'a', false), n(20, 'c', 'b'), n(30, 'd', 'c', false)]); b.cut(30); assert.ok(b.settled());
  b.push([n(40, 'e', 'b')]); assert.ok(b.settled()); assert.deepEqual(b.gone, [[20, 40]]); assert.ok(b.has(30) && !b.has(40) && !b.has(10));
});

// 창까지: 판의 session.read ↔ 창의 mergeRead
function view(list, opts) {
  const f = path.join(dir(), 'conv.jsonl'); fs.writeFileSync(f, J(list));
  const s = { sessionId: 's', name: 's', kind: 'claude', cwd: path.dirname(f), rt: {} };
  const b = { sessions: new Map([['s', s]]), resolve: () => s, modelFileOf: () => f, cfg: {}, store: { deliveriesOpen: () => [], deliveriesBefore: () => [], deliveriesFrom: () => [], getDelivery: () => null, getSession: () => null } };
  const v = new ReadView(b, { reader: new ReadReader(opts) });
  return { f, add: (l) => fs.appendFileSync(f, J(l)), read: (p = {}) => v.read({ session: 's', ...p }) };
}
const texts = (c) => c.msgs.map((m) => m.text);
test('이어 받는 창: 되돌린 글이 오면 이미 그린 것을 빼고, 그 뒤로는 덧붙기만 한다', async () => {
  const x = view([...A, user('e', 'd', '틀림'), say('f', 'e', '틀린 답')]); let c = mergeRead(emptyRead(), await x.read());
  assert.deepEqual(texts(c), ['가', '답가', '나', '답나', '틀림', '틀린 답']);
  const next = async () => { const r = await x.read({ rec: c.rec, afterSeq: c.lastSeq }); c = mergeRead(c, r); return r; };
  x.add([user('g', 'd', '고침')]); let r = await next(); assert.ok(!r.reset && r.gone.length === 1); assert.deepEqual(texts(c), ['가', '답가', '나', '답나', '고침']);
  x.add([say('h', 'g', '새 답')]); r = await next(); assert.ok(!r.reset && !r.gone && r.messages.length === 1); assert.deepEqual(texts(c), ['가', '답가', '나', '답나', '고침', '새 답']);
  // 새 글보다 시스템 줄이 먼저 와도(보일 메시지는 아직 없다)
  x.add([user('i', 'h', '또 틀림')]); await next(); x.add([sys('j', 'h', 'away_summary')]); r = await next(); assert.ok(!r.reset); assert.deepEqual(texts(c), ['가', '답가', '나', '답나', '고침', '새 답']);
  assert.deepEqual(texts(mergeRead(emptyRead(), await x.read())), texts(c), '새로 연 창도 같다');
});
test('큰 기록: 버린 갈래 가운데서 창이 시작해도 버린 글을 주지 않고, 전체를 읽지는 않는다', async () => {
  const l = []; let p = null; const add = (o) => { l.push(o); p = o.uuid; };
  for (let i = 0; i < 400; i++) { add(user('u' + i, p, '글' + i)); add(say('v' + i, p, '답' + i + ' '.repeat(300))); }
  const keep = p; for (let i = 0; i < 40; i++) { add(user('d' + i, p, '버린 글' + i)); add(say('e' + i, p, '버린 답' + i + ' '.repeat(300))); }
  p = keep; add(user('n', p, '새 글')); add(say('m', p, '새 답'));
  const x = view(l, { chunk: 4096 }); let c = mergeRead(emptyRead(), await x.read({ blocks: 6 }));
  assert.deepEqual(texts(c).map((t) => t.trim()), ['글398', '답398', '글399', '답399', '새 글', '새 답']); assert.ok(c.more);
  for (let i = 0; i < 200 && c.more; i++) c = mergeRead(c, await x.read({ rec: c.rec, beforeSeq: c.firstSeq, blocks: 30 }), { how: 'older' });
  assert.equal(c.msgs.length, 802); assert.ok(!texts(c).some((t) => /버린/.test(t)));
  const R = new ReadReader({ chunk: 4096 }), e = R.entry({ k: 'claude', f: x.f }); await R.sync(e); R.until(e, (m) => m.length >= 6); assert.ok(e.end - e.from < 40000, String(e.end - e.from));
});
