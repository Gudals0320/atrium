// 바깥 입구가 글을 넣은 세션은 할 일 정리 봇·규칙의 "자동" 카드 대상에서 뺀다(그 바깥 프로그램이 일 상위 노릇을 한다).
// 입구 기록은 판 DB meta entryVia라 백엔드를 다시 켜도 잇고, 입구를 지우면 다시 대상이다(끄기만 하면 그대로 뺀다).
// 세션이 스스로 남긴 카드(atrium ask·todo)는 그대로다. 틀은 p410 시험(진짜 저장소). 표본은 모두 지어낸 글이다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import { Store } from '../src/store.mjs';
import { newRuntime } from '../src/state.mjs';
import { Decisions } from '../src/decisions.mjs';
import { Entries } from '../src/entries.mjs';

const ASK = '설계를 문서에 적었습니다.\n\n개발을 시작하라고 하시면 PLAN의 1번부터 합니다.';
const fakeTidy = () => ({ asked: [], on: () => true, ask(sid, text) { this.asked.push(text); return Promise.resolve({ cards: [{ kind: 'decide', question: '개발 시작하기', options: ['진행', '보류'], context: '', cmds: [], timing: 'now' }] }); } });

function board({ dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-entry-todo-')), tidy = null, parentOf = () => null } = {}) {
  const store = new Store(path.join(dir, 'board.db'));
  const entries = new Entries({ store, dataDir: dir });
  const b = { store, entries, sessions: new Map(), bus: new EventEmitter(), api: { broadcast: () => {} }, log: () => {}, hooked: () => true, todoTidy: tidy, boardLang: () => 'ko' };
  const decisions = new Decisions(b, { relIndex: () => ({ workParentOf: parentOf }) }, {});
  decisions.autoSetting = () => true;
  const add = (name, sessionId = crypto.randomUUID()) => { const s = { sessionId, name, kind: 'claude', cwd: dir, rt: newRuntime({ kind: 'claude', hooked: true }) }; b.sessions.set(sessionId, s); return s; };
  const end = async (s, text = ASK) => { s.rt.turn.startedAt = Date.now() - 1000; s.rt.lastAnswer = text; s.rt.lastAnswerAt = Date.now(); decisions.turnEnded(s); await new Promise((r) => setTimeout(r, 20)); };
  const autos = (s) => store.openDecisions(s.sessionId).filter((d) => d.auto);
  const skips = (s) => store.db.prepare("SELECT data FROM events WHERE kind = 'decision_skip' AND session_id = ? ORDER BY id").all(s.sessionId).map((e) => JSON.parse(e.data || '{}'));
  return { dir, b, store, entries, decisions, add, end, autos, skips, close: () => { try { store.close(); } catch {} }, done: () => { try { store.close(); } catch {} try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} } };
}

test('입구 글을 받은 맨 위 세션: 사람에게 묻는 턴 끝이어도 자동 카드 없음 + decision_skip entry, 받지 않은 세션은 그대로 카드', async () => {
  for (const tidy of [null, fakeTidy()]) {
    const t = board({ tidy });
    try {
      const { entry } = t.entries.create({ name: 'bot' });
      const a = t.add('outer'); const plain = t.add('lead');
      t.entries.markVia(a.sessionId, t.entries.get(entry.id));
      assert.equal(t.decisions.autoSkipWhy(a), 'entry');
      await t.end(a); await t.end(plain);
      assert.equal(t.autos(a).length, 0, tidy ? '할 일 정리' : '규칙');
      assert.deepEqual(t.skips(a), [{ why: 'entry', via: 'rules' }]);
      assert.ok(t.autos(plain).length >= 1, '입구 글을 받지 않은 세션은 그대로');
      if (tidy) assert.equal(tidy.asked.length, 1, '할 일 정리 봇에는 입구 세션 답을 보내지 않는다');
    } finally { t.done(); }
  }
});

test('답이 없는 턴 끝은 decision_skip도 없다(지금처럼)', async () => {
  const t = board();
  try {
    const { entry } = t.entries.create({ name: 'bot' });
    const a = t.add('outer');
    t.entries.markVia(a.sessionId, t.entries.get(entry.id));
    a.rt.turn.startedAt = Date.now(); a.rt.lastAnswerAt = 0;
    t.decisions.turnEnded(a); await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(t.skips(a), []);
  } finally { t.done(); }
});

test('입구를 끄기만 하면 그대로 빼고, 지우면 다시 자동 카드 대상', async () => {
  const t = board();
  try {
    const { entry } = t.entries.create({ name: 'bot' });
    const a = t.add('outer');
    t.entries.markVia(a.sessionId, t.entries.get(entry.id));
    t.entries.update(entry.id, { enabled: false });
    await t.end(a);
    assert.equal(t.autos(a).length, 0, '끈 입구');
    t.entries.remove(entry.id);
    assert.equal(t.entries.viaOf(a.sessionId), null);
    assert.equal(t.decisions.autoSkipWhy(a), null);
    await t.end(a);
    assert.ok(t.autos(a).length >= 1, '지운 입구의 세션은 다시 카드');
  } finally { t.done(); }
});

test('백엔드를 다시 켠 뒤에도 빠진다(판 DB meta entryVia), 카드 표식 이름도 잇는다', async () => {
  const t1 = board();
  const sid = crypto.randomUUID();
  t1.entries.create({ name: 'bot' });
  t1.entries.markVia(sid, t1.entries.get('bot'));
  t1.close();
  const t2 = board({ dir: t1.dir });
  try {
    const a = t2.add('outer', sid);
    assert.equal(t2.entries.viaOf(sid).name, 'bot');
    assert.ok(t2.entries.viaOf(sid).at > 0);
    await t2.end(a);
    assert.equal(t2.autos(a).length, 0);
    assert.deepEqual(t2.skips(a), [{ why: 'entry', via: 'rules' }]);
  } finally { t2.done(); }
});

test('스스로 남긴 atrium ask 카드는 그대로 열려 있다', async () => {
  const t = board();
  try {
    const { entry } = t.entries.create({ name: 'bot' });
    const a = t.add('outer');
    t.entries.markVia(a.sessionId, t.entries.get(entry.id));
    const h = t.store.addDecision({ sessionId: a.sessionId, name: a.name, question: '배포 창 고르기', options: ['오늘', '내일'], createdAt: Date.now() - 5000, kind: 'decide' });
    await t.end(a);
    const open = t.store.openDecisions(a.sessionId);
    assert.deepEqual(open.map((d) => [d.id, d.auto]), [[h.id, false]]);
  } finally { t.done(); }
});

test('하위 세션은 지금처럼 대상이 아니고 decision_skip도 남기지 않는다', async () => {
  const lead = crypto.randomUUID();
  const t = board({ parentOf: (sid) => (sid === lead ? null : lead) });
  try {
    const { entry } = t.entries.create({ name: 'bot' });
    const top = t.add('outer', lead); const kid = t.add('w1');
    t.entries.markVia(top.sessionId, t.entries.get(entry.id));
    assert.equal(t.decisions.autoSkipWhy(kid), 'sub');
    await t.end(kid);
    assert.equal(t.autos(kid).length, 0);
    assert.deepEqual(t.skips(kid), []);
  } finally { t.done(); }
});

test('입구 기록은 상한을 넘으면 오래된 것부터 버린다', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-entry-todo-'));
  const store = new Store(path.join(dir, 'board.db'));
  try {
    const en = new Entries({ store, dataDir: dir });
    en.create({ name: 'bot' });
    const e = en.get('bot');
    for (let i = 0; i < 2005; i++) en.markVia('s' + i, e);
    assert.equal(en.via.size, 2000);
    assert.equal(en.viaOf('s0'), null);
    assert.equal(en.viaOf('s2004').name, 'bot');
  } finally { try { store.close(); } catch {} fs.rmSync(dir, { recursive: true, force: true }); }
});
