// 내 채널 시험(백엔드): 사람이 손으로 고르는 세션 표시. 판 기록(sessions.channel)에 남고(다시 켜도), 요약·휴대폰 줄로 퍼지며,
// session.channel { on }은 켜고 끄기, on 없으면 뒤집기. 바뀐 것이 없으면 다시 알리지 않는다. 판이 저절로 켜지 않는다(새 세션은 꺼짐)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Store } from '../src/store.mjs';
import { newRuntime } from '../src/state.mjs';
import { Backend } from '../src/backend.mjs';
import { setChannel } from '../src/session-channel.mjs';
import { rowOf } from '../src/phone.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mych-'));
function board(dataDir = tmp()) {
  const b = new Backend({ quietMs: 600000, port: 0, logDir: tmp() });
  b.store = new Store(path.join(dataDir, 'board.db'));
  b.sessions = new Map();
  b.api = { broadcast: () => {} };
  b.log = () => {}; b.touch = () => {};
  const casts = [];
  b.broadcastSession = (s, o) => casts.push([s.name, o && o.cause]);
  b.queue = { enqueue: () => ({}), pending: () => 0 };
  b.features = null;
  const add = (name, extra = {}) => {
    const s = { sessionId: 'id-' + name, name, cwd: 'C:/t/a', kind: 'claude', origin: 'board', agentName: name, workspaceKey: null, rt: newRuntime({ kind: 'claude', hooked: true }), createdAt: Date.now(), permissionMode: 'manual', ...extra };
    b.sessions.set(s.sessionId, s);
    b.store.insertSession({ ...s, runtime: s.rt });
    return s;
  };
  return { b, add, casts, dataDir };
}

test('내 채널: 새 세션은 꺼짐(판이 저절로 켜지 않는다), 요약·휴대폰 줄에 칸 없음', () => {
  const { b, add } = board();
  const s = add('head');
  assert.equal(b.store.getSession('id-head').channel, false);
  assert.equal(b.summary(s).channel, false);
  assert.equal(rowOf(b.summary(s)).channel, undefined, '꺼져 있으면 휴대폰 줄 크기 그대로');
});

test('내 채널: 켜기·끄기·뒤집기, 판 기록과 이벤트, 바뀐 것만 다시 알림', () => {
  const { b, add, casts } = board();
  const s = add('head'); add('other');
  assert.deepEqual(setChannel(b, { session: '@head', on: true }), { sessionId: 'id-head', channel: true, changed: true });
  assert.equal(s.channel, true);
  assert.equal(b.store.getSession('id-head').channel, true);
  assert.equal(b.summary(s).channel, true);
  assert.equal(rowOf(b.summary(s)).channel, true, '휴대폰 줄(맵 카드 ★)');
  assert.deepEqual(casts, [['head', 'channel']], '판 카드·PC 맵·휴대폰이 session.updated로 따라온다');
  assert.equal(setChannel(b, { session: 'head', on: true }).changed, false, '같은 값');
  assert.equal(casts.length, 1, '같은 값이면 다시 알리지 않는다');
  assert.equal(setChannel(b, { sessionId: 'id-head' }).channel, false, 'on이 없으면 뒤집기(sessionId 별칭)');
  assert.equal(b.store.getSession('id-head').channel, false);
  const ev = b.store.events({ sessionId: 'id-head', limit: 10 }).filter((e) => e.kind === 'channel').map((e) => e.data.on);
  assert.deepEqual(ev, [true, false]);
  assert.equal(b.store.getSession('id-other').channel, false, '다른 세션은 그대로');
  assert.throws(() => setChannel(b, { session: 'nobody', on: true }));
});

test('내 채널: 판 API에 session.channel이 있다', () => {
  const { b, add } = board();
  add('head');
  const h = b.handlers();
  assert.equal(typeof h['session.channel'], 'function');
  assert.equal(h['session.channel']({ session: 'head', on: true }).channel, true);
});

test('내 채널: 판 기록을 다시 열어도(백엔드 다시 켬) 남는다', () => {
  const dataDir = tmp();
  const { b, add } = board(dataDir);
  add('head'); add('w1');
  setChannel(b, { session: 'head', on: true });
  b.store.close();
  const st = new Store(path.join(dataDir, 'board.db'));
  const rows = new Map(st.openSessions().map((r) => [r.name, r]));
  assert.equal(rows.get('head').channel, true);
  assert.equal(rows.get('w1').channel, false);
  st.close();
});
