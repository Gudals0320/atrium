// 읽기 화면의 "보냈지만 아직 기록에 없는 글"(session.read의 pend)과 기록에 적힌 글에 붙는 전달 id(did). 표본은 모두 지어낸 것이다.
// 불변식: 전달 하나는 말풍선 하나다(pend에 있거나 메시지의 did로 있거나). 들어가지 않은 글을 들어갔다고 하지 않는다. 같은 글 둘은 말풍선 둘이다
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Store } from '../src/store.mjs';
import { newRuntime, applyHook, applyTermStatus } from '../src/state.mjs';
import { Backend } from '../src/backend.mjs';
import { packText } from '../src/text.mjs';
import { ReadView, splitUser } from '../src/read-view.mjs';

const now = () => Date.now();
function board(kind = 'claude') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'readpend-')), b = new Backend({ quietMs: 600000, port: 0, logDir: dir });
  b.store = new Store(path.join(dir, 'board.db')); b.sessions = new Map(); b.log = () => {}; b.features = null;
  const add = (name) => { const s = { sessionId: 'id-' + name, name, cwd: 'C:/t/a', kind, origin: 'board', agentName: name, workspaceKey: null, rt: newRuntime({ kind, hooked: true }), createdAt: 1, permissionMode: 'default', settingsPath: '', hookToken: '' }; s.rt.transcriptPath = path.join(dir, name + '.jsonl'); b.sessions.set(s.sessionId, s); b.store.insertSession({ ...s, runtime: s.rt }); return s; };
  const s = add('w'); add('head');
  // 전달 하나: at(보낸 때), status. 들어간 것은 sentAt·confirmedAt을 함께
  const send = (id, text, at, status = 'confirmed', x = {}) => { b.store.insertDelivery({ deliveryId: id, sessionId: 'id-w', text, status: 'queued', createdAt: at, origin: 'human', ...x }); if (status !== 'queued') move(id, status, at + 50); };
  const move = (id, status, at) => b.store.updateDelivery(id, { status, reason: null, ...(status === 'sent' || status === 'confirmed' || status === 'unconfirmed' ? { sentAt: at } : {}), ...(status === 'confirmed' ? { confirmedAt: at + 50 } : {}) });
  const line = (o) => fs.appendFileSync(s.rt.transcriptPath, JSON.stringify(o) + '\n');
  const user = (at, text) => line({ type: 'user', timestamp: new Date(at).toISOString(), message: { role: 'user', content: text } }), answer = (at, text) => line({ type: 'assistant', timestamp: new Date(at).toISOString(), message: { role: 'assistant', content: [{ type: 'text', text }] } });
  const rv = new ReadView(b); let c = null;
  const read = async (fresh) => { const r = await rv.read({ session: 'w', ...(c && !fresh ? { rec: c.rec, afterSeq: c.lastSeq } : {}) }); if (r.ok) c = r; return { pend: r.pend.map((p) => [p.id, p.st, p.text]), did: (r.messages || []).filter((m) => m.role === 'user').map((m) => m.did || null), r }; };
  return { b, s, send, move, user, answer, read, line, rv };
}

test('첫 글: 기록 파일이 없어도 보인다. 적히면 pend에서 빠지고 그 메시지에 did가 붙는다', async () => {
  const x = board(), t = now(); x.send('d1', '첫 글', t, 'queued');
  let r = await x.read(); assert.equal(r.r.ok, false); assert.deepEqual(r.pend, [['d1', 'queued', '첫 글']]); assert.deepEqual(r.r.pend[0].who, { k: 'human' });
  x.move('d1', 'sent', t + 100); assert.deepEqual((await x.read()).pend, [['d1', 'sent', '첫 글']], '넣는 중은 들어간 것이 아니다'); x.move('d1', 'confirmed', t + 100); assert.deepEqual((await x.read()).pend, [['d1', 'confirmed', '첫 글']]);
  x.user(t + 150, '첫 글'); r = await x.read(); assert.deepEqual(r.pend, []); assert.deepEqual(r.did, ['d1']);
  assert.deepEqual((await x.read()).pend, []); assert.deepEqual((await new ReadView(x.b).read({ session: 'w', rec: r.r.rec, afterSeq: r.r.lastSeq })).pend, [], '판을 다시 켜 담아 둔 것이 없어도 다시 뜨지 않는다');
});

test('같은 글을 두 번 보내면 말풍선도 둘. 줄에 서 있는 것은 먼저 적힌 줄에 맞추지 않는다', async () => {
  const x = board(), t = now() - 5000; x.user(t - 100000, '앞 글'); await x.read(); x.send('d1', '계속', t); x.send('d2', '계속', t + 300, 'queued');
  assert.deepEqual((await x.read()).pend.map((p) => p.slice(0, 2)), [['d1', 'confirmed'], ['d2', 'queued']]);
  x.user(t + 80, '계속'); let r = await x.read(); assert.deepEqual(r.did, ['d1']); assert.deepEqual(r.pend, [['d2', 'queued', '계속']]);
  x.move('d2', 'confirmed', t + 3000); assert.deepEqual((await x.read()).pend, [['d2', 'confirmed', '계속']]); x.user(t + 3050, '계속'); r = await x.read(); assert.deepEqual(r.did, ['d2']); assert.deepEqual(r.pend, []);
  // 둘 다 들어간 뒤 한꺼번에 읽어도 제 짝을 찾는다
  const y = board(); y.send('d1', '아주 긴 글이라도 같은 글이면 넣은 때로 가른다. '.repeat(3), t); y.send('d2', '아주 긴 글이라도 같은 글이면 넣은 때로 가른다. '.repeat(3), t + 1500); for (const d of [80, 1580]) y.user(t + d, '아주 긴 글이라도 같은 글이면 넣은 때로 가른다. '.repeat(3)); r = await y.read(); assert.deepEqual(r.did, ['d1', 'd2']); assert.deepEqual(r.pend, []);
});

test('못 들어간 글은 그렇다고 하고 글이 남는다. 사람의 다음 글이 들어가면 치운다', async () => {
  const x = board(), t = now() - 60000; x.user(t - 5000, '앞 글'); x.send('d1', '실패한 글', t, 'failed'); x.send('d2', '취소한 글', t + 10, 'cancelled'); x.send('d3', '모르는 글', t + 20, 'unconfirmed'); x.send('d4', '세션이 보낸 실패', t + 30, 'failed', { origin: 'agent', fromSession: 'id-head' });
  assert.deepEqual((await x.read()).pend.map((p) => p.slice(0, 2)).sort(), [['d1', 'failed'], ['d2', 'cancelled'], ['d3', 'unconfirmed']]);
  x.user(t + 200, '모르는 글'); let r = await x.read(); assert.deepEqual(r.did, ['d3'], '늦게 적힌 것을 보면 들어간 글이다');
  const later = now() + 1000; x.send('d5', '다음 글', later); x.user(later + 60, '다음 글'); r = await x.read(); assert.deepEqual(r.pend, []); assert.deepEqual(r.did, ['d5']);
});

test('보낸 이: 다른 세션의 글은 이름과 함께, 판 알림은 없다. 묶어 넣은 글은 저마다 제 말풍선을 잇는다', async () => {
  const x = board(), t = now(), from = { origin: 'agent', fromSession: 'id-head' }; x.user(t - 5000, '앞 글'); await x.read();
  x.send('d1', '표를 맡아 줘', t, 'queued', from); x.send('d2', '[Atrium] 연결을 이었습니다', t + 1, 'queued', { origin: 'board' }); x.send('d3', '사람 글', t + 2, 'queued');
  let r = await x.read(); assert.deepEqual(r.r.pend.map((p) => [p.id, p.who.k, p.who.name || null]), [['d1', 'session', 'head'], ['d3', 'human', null]]);
  for (const d of ['d1', 'd2', 'd3']) x.move(d, 'confirmed', t + 100); x.user(t + 120, packText('[Atrium] 밀린 글 3개', ['표를 맡아 줘', '[Atrium] 연결을 이었습니다', '사람 글'])); r = await x.read(); assert.deepEqual(r.did, ['d1', 'd2', 'd3']); assert.deepEqual(r.pend, []);
});

test('터미널에 친 글: hook이 알린 글로 바로 보이고 기록에 적히면 이어진다. 판이 보낸 글과 겹치지 않는다', async () => {
  const x = board(), t = now() - 500; x.user(t - 60000, '앞 글'); await x.read(); x.s.rt.lastPrompt = '터미널에 친 글'; x.s.rt.lastPromptAt = t;
  let r = await x.read(); assert.deepEqual(r.pend, [['p' + t, 'confirmed', '터미널에 친 글']]); x.user(t + 40, '터미널에 친 글'); r = await x.read(); assert.deepEqual(r.did, ['p' + t]); assert.deepEqual(r.pend, []); assert.deepEqual((await x.read()).pend, []);
  x.send('d1', '판이 보낸 글', t + 100, 'sent'); x.s.rt.lastPrompt = '판이 보낸 글'; x.s.rt.lastPromptAt = t + 160; assert.deepEqual((await x.read()).pend, [['d1', 'sent', '판이 보낸 글']]);
  for (const no of ['/compact', '<task-notification>끝</task-notification>', '[Atrium] 알림뿐인 글', packText('[Atrium] 밀린 글 2개', ['가', '나'])]) { x.s.rt.lastPrompt = no; x.s.rt.lastPromptAt = now(); assert.deepEqual((await x.read()).pend.map((p) => p[0]), ['d1'], no); }
});

test('명령: 기록에 글로 남지 않으니 다음 글까지 보이고, 새 대화를 여는 명령은 남기지 않는다. 하네스가 고쳐 적은 글도 잇는다', async () => {
  const x = board(), t = now() - 9000; x.user(t - 5000, '앞 글'); await x.read(); x.send('d1', '/compact', t); let r = await x.read(); assert.deepEqual(r.r.pend.map((p) => [p.id, p.cmd]), [['d1', true]]);
  x.send('d2', '/clear', t + 10); assert.deepEqual((await x.read()).pend.map((p) => p[0]), [], '사람의 다음 전달이 들어갔다');
  x.send('d3', '이 그림을 봐 줘 C:/t/a.png', t + 2000); assert.deepEqual((await x.read()).pend.map((p) => p[0]), ['d3']); x.user(t + 2100, '이 그림을 봐 줘 [Image #1]'); r = await x.read(); assert.deepEqual(r.did, ['d3']); assert.deepEqual(r.pend, []);
  x.send('d4', '! git status', t + 4000); x.user(t + 4060, '<bash-input>git status</bash-input>'); r = await x.read(); assert.deepEqual(r.did, ['d4']); assert.deepEqual(r.pend, []);
});

test('새 대화를 열면 앞 대화에 적힌 글이 돌아오지 않는다. 판을 다시 켠 뒤에도', async () => {
  const x = board(), t = now() - 9000; x.user(t - 100000, '앞 글'); for (let i = 0; i < 4; i++) { x.send('d' + i, '넷 중 ' + i, t + i * 100); x.user(t + i * 100 + 60, '넷 중 ' + i); } assert.deepEqual((await x.read()).pend, []);
  x.s.rt.transcriptPath = x.s.rt.transcriptPath.replace('w.jsonl', 'w2.jsonl'); assert.deepEqual((await x.read(true)).pend, [], '터미널에서 연 새 대화(전달 없음), 파일이 아직 없다');
  x.user(t + 5000, '새 대화의 첫 글'); assert.deepEqual((await x.read(true)).pend, []);
  x.s._inRec = null; assert.deepEqual((await new ReadView(x.b).read({ session: 'w' })).pend, [], '새 기록이 시작하기 전에 들어간 글');
  const y = board(); y.send('d1', '앞 대화의 글', t); y.send('d2', '/clear', t + 1000); assert.deepEqual((await y.read()).pend, [], '파일이 아직 없으면 새 대화를 연 전달로 안다');
});

test('판의 앞글이 붙은 글도 빠지지 않고, 실패해도 남는다', async () => {
  const x = board(), t = now(); x.user(t - 5000, '앞 글'); await x.read(); const full = '[Atrium] 모은 답 1개\n1) 예\n\n사람이 쓴 글';
  x.send('d1', '사람이 쓴 글', t, 'queued'); x.b.store.updateDeliveryText('d1', full); x.move('d1', 'sent', t + 50); assert.deepEqual((await x.read()).pend, [['d1', 'sent', full]]);
  x.move('d1', 'failed', t + 60); assert.deepEqual((await x.read()).pend.map((p) => p[1]), ['failed']); x.send('d2', '[Atrium] 12분 전에 보낸 글\n표를 맡아 줘', t + 70, 'sent', { origin: 'agent', fromSession: 'id-head' }); assert.ok((await x.read()).pend.some((p) => p[0] === 'd2'));
});

test('전달 하나는 한 줄에만 붙는다: 긴 글을 터미널에 또 붙여도, 한 묶음에 같은 글이 둘이어도', async () => {
  const long = '마흔 글자를 넘는 긴 글은 넣은 때가 멀어도 보낸 이를 알 수 있어 전달 기록과 맞춘다. 그래도 임자는 하나다.', x = board(), t = now() - 9000; x.send('d1', long, t); x.user(t + 60, long); x.user(t + 4000, long);
  let r = await x.read(); assert.deepEqual(r.did, ['d1', null]); const from = { origin: 'agent', fromSession: 'id-head' };
  x.send('d2', '끝났다', t + 5000, 'confirmed', from); x.send('d3', '끝났다', t + 5001, 'confirmed', from); x.user(t + 5100, packText('[Atrium] 밀린 글 2개', ['끝났다', '끝났다'])); r = await x.read(); assert.deepEqual([...r.did].sort(), ['d2', 'd3']); assert.deepEqual(r.pend, []);
});

test('그림이 든 글: hook과 기록이 고쳐 적어도 말풍선은 하나. 다른 글은 가로채지 않는다', async () => {
  const x = board(), t = now() - 9000; x.user(t - 5000, '앞 글'); await x.read(); x.send('d1', '이 화면을 봐 줘 C:/t/up/a.png', t, 'sent'); x.s.rt.lastPrompt = '이 화면을 봐 줘 [Image #1]'; x.s.rt.lastPromptAt = t + 60;
  assert.deepEqual((await x.read()).pend.map((p) => p[0]), ['d1']); x.move('d1', 'unconfirmed', t + 50); x.user(t + 100, '이 화면을 봐 줘 [Image #1]'); let r = await x.read(); assert.deepEqual(r.did, ['d1']); assert.deepEqual(r.pend, []);
  x.send('d2', '첫째 글', t + 2000); x.user(t + 2500, '터미널에 친 다른 글'); r = await x.read(); assert.deepEqual(r.did, [null]); assert.deepEqual(r.pend.map((p) => p[0]), ['d2']); x.user(t + 2600, '첫째 글'); r = await x.read(); assert.deepEqual(r.did, ['d2']); assert.deepEqual(r.pend, []);
});

test('되돌려 버린 글은 돌아오지 않고, 판 알림이 많이 밀려도 기다리는 글이 보인다. 오래된 실패가 있어도 거슬러 읽기는 한 번', async () => {
  const x = board(), t = now(); x.user(t - 90000, '앞 글'); x.send('d0', '오래 기다린 글', t - 80000, 'queued'); for (let i = 0; i < 80; i++) x.send('n' + i, '[Atrium] 알림 ' + i, t - 70000 + i, 'queued', { origin: 'board' }); assert.deepEqual((await x.read()).pend.map((p) => p[0]), ['d0']);
  x.move('d0', 'cancelled', t); x.b.store.updateDelivery('d0', { status: 'failed', reason: null }); await x.read(); let n = 0; const u = x.rv.reader.until.bind(x.rv.reader); x.rv.reader.until = (...a) => { n++; return u(...a); }; await x.read(); await x.read(); assert.equal(n, 0);
});

test('터미널에 /clear를 친 뒤 처음 열어도 앞 대화의 글을 들어간 글로 보이지 않는다', async () => {
  const x = board(), t = now() - 9000; x.send('d1', '앞 대화의 글', t); x.s.rt.sessionEnd = { reason: 'clear', at: t + 1000 }; assert.deepEqual((await x.read()).pend, []);
  applyHook(x.s.rt, { hook_event_name: 'UserPromptSubmit', prompt: '새 글' }); assert.equal(x.s.rt.sessionEnd, null); assert.deepEqual((await x.read()).pend.map((p) => p[2]), ['새 글'], '새 대화의 기록 파일이 생기기 전');
});

test('도는 턴에 끼워 넣은 글은 그 턴이 도는 동안 남는다. 전달의 까닭이 달리 적혔어도', async () => {
  const x = board(), t = now() - 15 * 60000; x.user(t - 5000, '앞 글'); applyTermStatus(x.s.rt, 'working'); x.s.rt.term.present = true; x.s.rt.turn = { startedAt: t - 4000, endedAt: null };
  x.send('d1', '끼워 넣은 글', t); x.b.store.updateDelivery('d1', { status: 'confirmed', reason: 'draft_moved' }); assert.deepEqual((await x.read()).pend.map((p) => p[0]), ['d1']);
  applyTermStatus(x.s.rt, 'idle'); x.s.rt.turn.endedAt = now(); x.b.sessions.get('id-w'); assert.deepEqual((await x.read()).pend, [], '턴이 끝났는데 기록에 없으면 치운다');
});

test('되돌려 버린 갈래에 적힌 글은 판을 다시 켠 뒤에도 돌아오지 않는다', async () => {
  const x = board(), t = now() - 9000, L = (u, p, at, text) => x.line({ type: 'user', uuid: u, parentUuid: p, timestamp: new Date(at).toISOString(), message: { role: 'user', content: text } });
  L('a', null, t - 5000, '앞 글'); x.send('d1', '버린 글', t); L('b', 'a', t + 60, '버린 글'); x.send('d2', '고친 글', t + 2000); L('c', 'a', t + 2060, '고친 글');
  const r = await x.read(); assert.deepEqual(r.did, [null, 'd2']); assert.deepEqual(r.pend, []);
});

test('짧은 같은 글의 임자: 더 가까운 줄이 있거나 앞을 아직 안 읽었으면 붙이지 않는다. 누가 보냈는지 모르면 고치게 하지 않는다', async () => {
  const x = board(), t = now() - 20 * 60000, from = { origin: 'agent', fromSession: 'id-head' }, rows = (...l) => l.map(([deliveryId, at, o = {}]) => ({ deliveryId, text: '계속', status: 'confirmed', origin: 'agent', createdAt: at, sentAt: at, confirmedAt: at + 50, ...o }));
  const L = (u, p, at, text) => x.line({ type: 'user', uuid: u, parentUuid: p, timestamp: new Date(at).toISOString(), message: { role: 'user', content: text } });
  L('a', null, t - 5000, '앞 글'); x.send('d1', '계속', t, 'confirmed', from); L('b', 'a', t + 60, '계속'); L('c', 'b', t + 600000, '계속'); L('d', 'c', t + 610000, '사람만 쓴 글');
  x.s.paneId = 'p1'; x.s.hooked = true; const us = (await x.read()).r.messages.filter((m) => m.role === 'user'); assert.deepEqual(us.map((m) => [m.who.k, m.did || null, !!m.ed]), [['human', null, true], ['session', 'd1', false], ['human', null, false], ['human', null, true]]);
  assert.equal(splitUser('계속', rows(['d1', t]), new Map(), 1, t + 600000, () => false)[0].did, undefined, '넣은 때까지 읽지 않았다');
  assert.equal(splitUser('계속', rows(['d1', t + 60000]), new Map(), 1, t)[0].who.k, 'human', '줄보다 늦게 넣은 전달'); assert.equal(splitUser('계속', rows(['d1', t, { status: 'queued', sentAt: null }]), new Map(), 1, t)[0].who.k, 'human', '아직 줄에 서 있다');
});
