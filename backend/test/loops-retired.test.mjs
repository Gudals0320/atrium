// 걷은 루프: 돌고 있거나 멈춰 둔 루프가 있던 판을 새 버전으로 켜면 사람 할 일 카드로 한 번만 알린다(loops-retired.mjs).
// 불변식: loops 표의 줄은 지우거나 고치지 않고, 예약으로 저절로 바꾸지 않는다. 옛 숨은 설정 missionStyle의 저장값은 오류 없이 무시한다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { Store } from '../src/store.mjs';
import { Decisions } from '../src/decisions.mjs';
import { Settings } from '../src/settings.mjs';
import { parseDuration } from '../src/schedules.mjs';
import { ASK_QUESTION_MAX } from '../src/cli-contract.mjs';
import { noticeRetiredLoops, retiredQuestion, isLoopsCard, LOOPS_SID } from '../src/loops-retired.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-loops-'));
const every = (ms) => ({ type: 'interval', everyMs: ms, immediate: true });

// 옛 버전이 남긴 줄(그 버전의 INSERT와 같은 열)
function addLoop(file, id, target, { trigger = every(600_000), status = 'active', prompt = '시험을 돌려 본다', at = 1 } = {}) {
  const db = new DatabaseSync(file);
  db.prepare("INSERT INTO loops (loop_id, target_kind, target_id, prompt, trig, stop, status, next_at, per, history, created_at, updated_at) VALUES (?, 'session', ?, ?, ?, '{}', ?, 5, '{}', '[]', ?, ?)")
    .run(id, target, prompt, JSON.stringify(trigger), status, at, at);
  db.close();
}
const rowsOf = (file) => { const db = new DatabaseSync(file); try { return db.prepare('SELECT * FROM loops ORDER BY loop_id').all().map((r) => ({ ...r })); } finally { db.close(); } };
function newBoardFile() {
  const file = path.join(tmp(), 'board.db');
  const st = new Store(file);
  st.insertSession({ sessionId: 'S-open', name: 'fixer', cwd: 'C:/x', permissionMode: 'default', createdAt: 1, runtime: {} });
  st.insertSession({ sessionId: 'S-gone', name: 'closed-one', cwd: 'C:/x', permissionMode: 'default', createdAt: 1, runtime: {} });
  st.updateSession('S-gone', { closedAt: 2 });
  st.close();
  return file;
}
function boot(file, lang = 'ko') {
  const st = new Store(file);
  const sent = [], casts = [];
  const b = { store: st, sessions: new Map([['S-open', { sessionId: 'S-open', name: 'fixer', kind: 'claude' }]]), bus: new EventEmitter(), log: () => {}, hooked: () => true, boardLang: () => lang,
    api: { broadcast: (ev, d) => casts.push([ev, d]) }, queue: { enqueue: (sid, text) => { sent.push({ sid, text }); return { deliveryId: 'd' + sent.length }; } } };
  b.decisions = new Decisions(b, { relIndex: () => ({ workParentOf: () => null }) }, {});
  return { b, st, sent, casts, open: () => b.decisions.openAll().filter(isLoopsCard) };
}

test('돌던 루프가 있으면 카드 하나로 한 번 알린다: 멈춰 둔 것도 넣고 끝난 것은 뺀다. 줄은 그대로고 예약은 생기지 않는다', () => {
  const file = newBoardFile();
  addLoop(file, 'r1', 'S-open', { at: 1 });
  addLoop(file, 'r2', 'S-gone', { at: 2, status: 'paused', trigger: { type: 'idle' }, prompt: '문서를 본다' });
  addLoop(file, 'r3', 'S-open', { at: 3, status: 'done' });
  addLoop(file, 'r4', 'S-open', { at: 4, status: 'stopped' });
  const before = rowsOf(file);
  const x = boot(file);
  const card = noticeRetiredLoops(x.b);
  assert.ok(card);
  const [c, ...rest] = x.open();
  assert.equal(rest.length, 0);
  assert.equal(c.sessionId, LOOPS_SID); assert.equal(c.name, '반복 작업'); assert.equal(c.jump, null, '대화에서 보기 단추가 없다');
  assert.match(c.question, /2개가 더는 실행되지 않습니다/);
  assert.match(c.question, /@fixer 10분마다 "시험을 돌려 본다"/);
  assert.match(c.question, /@closed-one 쉴 때마다 "문서를 본다"/, '닫힌 세션도 이름으로 적는다');
  assert.match(c.question, /atrium schedule --every/);
  assert.match(c.why, /저절로 바꾸지 않았습니다/);
  assert.deepEqual(rowsOf(file), before, '표의 줄은 그대로');
  assert.equal(x.st.db.prepare('SELECT COUNT(*) AS n FROM schedules').get().n, 0);
  assert.ok(x.casts.some(([ev]) => ev === 'decision.changed'));
  assert.equal(noticeRetiredLoops(x.b), null, '같은 실행에서 다시 불러도 하나');
  x.st.close();
});

test('다시 켜도 되풀이하지 않는다: 열린 카드는 하나로 남고, 닫은 뒤에도 다시 뜨지 않는다. 옛 버전에서 새로 만든 루프만 한 번 더 알린다', () => {
  const file = newBoardFile(); addLoop(file, 'r1', 'S-open');
  const a = boot(file); noticeRetiredLoops(a.b); a.st.close();
  const c = boot(file);
  assert.equal(noticeRetiredLoops(c.b), null);
  assert.equal(c.open().length, 1, '답하지 않은 카드는 다시 켠 뒤에도 보인다');
  c.b.decisions.answer({ id: c.open()[0].id, answer: '확인' });
  assert.equal(c.open().length, 0);
  assert.equal(c.sent.length, 0, '답을 보낼 세션이 없다');
  c.st.close();
  const e = boot(file);
  assert.equal(noticeRetiredLoops(e.b), null); assert.equal(e.open().length, 0);
  e.st.close();
  addLoop(file, 'r9', 'S-open', { trigger: every(3_600_000), at: 9 });
  const g = boot(file); noticeRetiredLoops(g.b);
  assert.equal(g.open().length, 1); assert.match(g.open()[0].question, /1개가.*1시간마다/);
  g.st.close();
});

test('루프가 없던 판에는 아무것도 뜨지 않는다', () => {
  const x = boot(newBoardFile());
  assert.equal(noticeRetiredLoops(x.b), null);
  assert.equal(x.open().length, 0); assert.equal(x.st.getMeta('loopsRetired') ?? null, null);
  x.st.close();
});

test('카드 글: 영어 판에는 한글이 없고, 많아도 결정 질문 상한 안이다', () => {
  const many = Array.from({ length: 12 }, (_, i) => ({ loopId: 'r' + i, target: { kind: 'session', id: 'x' + i }, prompt: 'run the whole test suite and fix what fails '.repeat(3), trigger: i % 3 ? every(1_800_000) : { type: 'text', text: 'DONE' }, status: 'active' }));
  const name = () => 'a-rather-long-session-name-for-a-worker-here';
  for (const lang of ['en', 'ko']) for (const n of [1, 2, 5, 12]) {
    const q = retiredQuestion(many.slice(0, n), name, lang);
    assert.ok(q.length > 0 && q.length <= ASK_QUESTION_MAX, lang + ' ' + n + ': ' + q.length);
    assert.match(q, /atrium schedule --every/);
    if (lang === 'en') assert.doesNotMatch(q, /[\uAC00-\uD7A3]/);
  }
  assert.match(retiredQuestion(many, name, 'en'), /these 12 loops.*\+\d+ more/);
  assert.match(retiredQuestion(many.slice(1, 2), name, 'en'), /this loop no longer runs.*every 30 minutes/);
});

test('시간 글(parseDuration)은 예약이 이어 쓴다', () => {
  assert.equal(parseDuration('90s'), 90000); assert.equal(parseDuration('1m'), 60000); assert.equal(parseDuration('1.5h'), 5400000);
  assert.equal(parseDuration(1234), 1234); assert.equal(parseDuration('soon'), null);
});

test('저장된 옛 숨은 설정 missionStyle은 오류 없이 무시한다', () => {
  const st = new Store(path.join(tmp(), 'board.db'));
  st.setMeta('settings', { missionStyle: 'classic', tray: false });
  const s = new Settings({ store: st, broadcast: () => {} });
  assert.equal(s.get().missionStyle, undefined); assert.equal(s.get().tray, false);
  assert.equal(s.describe().missionStyle, undefined);
  assert.equal(s.set({ tray: true }).tray, true, '다른 설정을 바꿔도 된다');
  st.close();
});
