// P420 U4: 판 예약·반복 작업 글의 언어. 예약 글 머리·건 쪽 알림은 받는(건) 세션의 언어, atrium schedule 응답·오류는 부르는 세션의 언어,
// 창 오류·놓침 결정 카드는 판 언어. 한국어 길은 옛 글 그대로(불변식), 영어 길은 한글이 없다. 카드 답 감지는 ko·en 보기를 모두 읽는다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Store } from '../src/store.mjs';
import { newRuntime, applyTermStatus } from '../src/state.mjs';
import { parseWhen, parseCron, normalizeMissed, fireText, durText, relText, ScheduleEngine } from '../src/schedules.mjs';
import { attachSchedules, createdLines } from '../src/schedule-board.mjs';
import { normalizeTrigger, normalizeStop, describeLoop, LoopEngine } from '../src/loops.mjs';
import { TEXTS } from '../src/texts/schedules.mjs';
import { textProblems } from '../src/texts/index.mjs';

const HANGUL = /[\uAC00-\uD7A3]/;
const L = (y, mo, d, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi, 0, 0).getTime();
const H = 3600_000, M = 60_000, DAY = 86400_000;
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mtask-p420s-'));
const errOf = (fn) => { try { fn(); } catch (e) { return e; } assert.fail('던지지 않았다'); };

test('P420 예약 사전: en은 ko의 열쇠를 다 갖고 한글이 없다', () => {
  assert.deepEqual(textProblems(TEXTS, 'schedules'), []);
  assert.deepEqual(Object.keys(TEXTS.en).sort(), Object.keys(TEXTS.ko).sort());
});

test('P420 시간 글: ko는 옛 글 그대로, en은 영어', () => {
  // 옛 durText·relText 글(불변식)
  assert.equal(durText(DAY), '1일'); assert.equal(durText(3 * H), '3시간'); assert.equal(durText(90 * M), '1시간 30분'); assert.equal(durText(10 * M), '10분');
  assert.equal(relText(10_000), '곧'); assert.equal(relText(2 * H), '2시간 뒤'); assert.equal(relText(3 * DAY), '3일 뒤');
  assert.equal(durText(DAY, 'en'), '1 day'); assert.equal(durText(2 * DAY, 'en'), '2 days'); assert.equal(durText(H, 'en'), '1 hour'); assert.equal(durText(90 * M, 'en'), '1 hour 30 minutes'); assert.equal(durText(10 * M, 'en'), '10 minutes');
  assert.equal(relText(10_000, 'en'), 'shortly'); assert.equal(relText(2 * H, 'en'), 'in 2 hours'); assert.equal(relText(3 * DAY, 'en'), 'in 3 days');
});

test('P420 --in·--at·--every·--missed·cron 오류: ko는 옛 글, en은 한글 없는 영어', () => {
  const now = L(2026, 11, 29, 12);
  const cases = [
    [{ in: '1h', at: '13:00' }, '--in과 --at은 함께 쓰지 않는다(하나만 준다)', /--in and --at/],
    [{ in: '30s' }, '--in은 1분~30일이다(예: 10m, 2h, 1.5h, 1d): 30s', /--in must be 1 minute to 30 days/],
    [{ at: '2026-11-29 11:00' }, '이미 지난 시각이다: 2026-11-29 11:00', /already passed/],
    [{ at: '25:00' }, '시각이 틀렸다: 25:00', /Invalid time/],
    [{ at: 'tomorrow' }, '시각을 읽지 못했다: tomorrow. "YYYY-MM-DD HH:MM", "HH:MM" 또는 "YYYY-MM-DD"로 준다', /Could not read the time/],
    [{ in: '1h', every: '5m' }, '--every는 10분~7일이다(예: 30m, 6h, 1d): 5m', /--every must be 10 minutes to 7 days/],
    [{ in: '1h', times: 3 }, '--times와 --until은 --every와 함께 쓴다', /go with --every/],
    [{}, '언제 보낼지 준다: --in 2h 또는 --at "YYYY-MM-DD HH:MM"(되풀이는 --every 1d)', /Say when to send/],
    [{ in: '1h', every: '1h', times: 0 }, '--times는 1~1000이다: 0', /--times must be 1 to 1000/],
  ];
  for (const [w, ko, en] of cases) {
    assert.equal(errOf(() => parseWhen(w, now)).message, ko, JSON.stringify(w));
    assert.equal(errOf(() => parseWhen(w, now, 'ko')).message, ko);
    const e = errOf(() => parseWhen(w, now, 'en'));
    assert.equal(e.code, 'bad_request'); assert.match(e.message, en); assert.ok(!HANGUL.test(e.message), e.message);
  }
  assert.match(errOf(() => parseWhen({ in: '2h', every: '1h', until: '13:00' }, now, 'en')).message, /^--until \(13:00\) must be after the first run/);
  assert.equal(errOf(() => normalizeMissed('later')).message, '--missed는 send(늦게라도 한 번 보냄), skip(건너뛰고 알림), ask(사람에게 묻기) 가운데 하나다: later');
  assert.ok(!HANGUL.test(errOf(() => normalizeMissed('later', 'en')).message));
  assert.equal(errOf(() => parseCron('* * *')).message, 'cron은 5칸이다(분 시 일 월 요일): * * *');
  assert.equal(errOf(() => parseCron('99 * * * *')).message, 'cron의 분 칸을 읽지 못했다: 99');
  assert.equal(errOf(() => parseCron('* * * * 9', 'en')).message, 'Could not read the cron weekday field: 9');
});

test('P420 예약 글 머리: ko는 옛 글, en은 Scheduled #n (…)', () => {
  const due = L(2026, 11, 29, 14, 30), late = L(2026, 11, 29, 16, 5);
  const r = { id: 12, target: 'w', text: 'VPS 일 확인', by: { kind: 'agent', sessionId: 'h', name: 'head' }, createdAt: L(2026, 11, 29, 12, 30), dueAt: due, spec: {} };
  assert.equal(fireText(r, { now: due, lang: 'ko' }), '[Atrium] 예약 #12(@head가 12:30에 건 것, 14:30): VPS 일 확인');
  assert.equal(fireText({ ...r, spec: { everyMs: H } }, { now: late, lateMs: 95 * M, merged: 2, lang: 'ko' }), '[Atrium] 예약 #12(@head가 12:30에 건 것, 원래 14:30, 16:05에 늦게 보냄, 놓친 2번을 한 번으로, 1시간마다): VPS 일 확인');
  const e = { ...r, text: 'check VPS' };
  assert.equal(fireText(e, { now: due, lang: 'en' }), '[Atrium] Scheduled #12 (set by @head at 12:30, 14:30): check VPS');
  assert.equal(fireText({ ...e, by: { kind: 'agent', sessionId: 'w', name: 'w' } }, { now: due, lang: 'en' }), '[Atrium] Scheduled #12 (set by you at 12:30, 14:30): check VPS');
  assert.equal(fireText({ ...e, by: { kind: 'human' } }, { now: due, lang: 'en', manual: true }), '[Atrium] Scheduled #12 (set by the user at 12:30, 14:30, sent now by the user): check VPS');
  assert.equal(fireText({ ...e, source: 'carried', origin: { tool: 'ScheduleWakeup' } }, { now: due, lang: 'en' }), '[Atrium] Scheduled #12 (ScheduleWakeup, carried over before sleep, 14:30): check VPS');
  assert.equal(fireText({ ...e, spec: { everyMs: H } }, { now: late, lateMs: 95 * M, merged: 2, lang: 'en' }), '[Atrium] Scheduled #12 (set by @head at 12:30, due 14:30, sent late at 16:05, 2 missed runs sent as one, every 1 hour): check VPS');
  assert.equal(fireText({ ...e, spec: { cron: '*/20 * * * *' } }, { now: due, lang: 'en' }), '[Atrium] Scheduled #12 (set by @head at 12:30, 14:30, repeating): check VPS');
  assert.equal(fireText({ ...e, raw: true, text: '/loop' }, { now: due, lang: 'en' }), '/loop', '슬래시 명령은 그대로');
});

// 흉내 시계·대기열의 엔진. langs: 세션 ID → 언어, board: 판 언어
function rig({ langs = {}, board } = {}) {
  const dir = tmp();
  const store = new Store(path.join(dir, 'board.db'));
  const clock = { t: L(2026, 11, 29, 12, 0) };
  const targets = new Map([['w', { exists: true, kind: 'claude', name: 'w' }], ['h', { exists: true, kind: 'claude', name: 'head' }]]);
  const sent = [], notes = [], cards = new Map(), claims = new Map();
  const ctx = {
    store, now: () => clock.t, log() {}, broadcast() {},
    targetOf: (id) => targets.get(id) || null,
    enqueue: (sid, text, o) => { const d = { deliveryId: 'd' + (sent.length + 1), status: 'queued' }; sent.push({ sid, text, ...o, ...d }); return d; },
    wake() {}, notify: (sid, text) => notes.push({ sid, text }), thread() {}, link() {},
    askCard: (r, info) => { const id = cards.size + 1; cards.set(id, { open: true, r: r.id, info }); return id; },
    cardOpen: (id) => !!(cards.get(id) || {}).open, closeCard: (id) => { cards.get(id).open = false; }, claimCard: (id, fn) => claims.set(id, fn), canRun: () => true,
    langOf: (sid) => langs[sid] || 'ko', ...(board ? { boardLang: () => board } : {}),
  };
  const engine = () => { const e = new ScheduleEngine(ctx, {}); e.start({ timers: false }); return e; };
  return { store, clock, targets, sent, notes, cards, claims, engine, stop: () => { store.close(); fs.rmSync(dir, { recursive: true, force: true }); } };
}
const AGENT = { kind: 'agent', sessionId: 'h', name: 'head', via: 'cli' };

test('P420 엔진: 예약 글 머리는 대상 세션 언어, 건 쪽 알림은 건 세션 언어', () => {
  const x = rig({ langs: { w: 'en', h: 'en' } });
  try {
    const e = x.engine();
    e.create({ target: { sessionId: 'w', name: 'w' }, text: 'look at logs', when: { in: '1h' }, by: AGENT, source: 'agent' });
    x.clock.t += H; e.tick();
    assert.match(x.sent[0].text, /^\[Atrium\] Scheduled #1 \(set by @head at 12:00, 13:00\): look at logs$/);
    // 꺼진 동안 지나 건너뜀(skip) → 건 쪽(h, en)에 영어 알림
    e.create({ target: { sessionId: 'w', name: 'w' }, text: 'skip me', when: { in: '1h' }, missed: 'skip', by: AGENT, source: 'agent' });
    x.clock.t += 3 * H; e.tick();
    assert.equal(x.notes.length, 1);
    assert.match(x.notes[0].text, /^\[Atrium\] Scheduled #2 \(to @w\): skipped: it was due 14:00 but passed while the board was off \(--missed skip\)\. Text starts: skip me$/);
    assert.ok(!HANGUL.test(x.notes[0].text));
    // 닫힌 대상
    e.create({ target: { sessionId: 'w', name: 'w' }, text: 'gone', when: { in: '1h' }, by: AGENT, source: 'agent' });
    x.targets.delete('w'); x.clock.t += H; e.tick();
    assert.match(x.notes[1].text, /^\[Atrium\] Scheduled #3 \(to @w\): not sent: @w is closed\. Text starts: gone$/);
  } finally { x.stop(); }
  // 한국어 세션(값 없는 옛 판 세션)은 옛 글 그대로
  const k = rig();
  try {
    const e = k.engine();
    e.create({ target: { sessionId: 'w', name: 'w' }, text: '로그', when: { in: '1h' }, missed: 'skip', by: AGENT, source: 'agent' });
    k.clock.t += 3 * H; e.tick();
    assert.equal(k.notes[0].text, '[Atrium] 예약 #1(@w에게): 원래 13:00였는데 판이 꺼져 있는 동안 지나 건너뛰었다(--missed skip). 글 앞부분: 로그');
  } finally { k.stop(); }
});

test('P420 엔진 오류: lang을 주면 그 언어, 주지 않으면 판 언어(ctx.boardLang), 판을 모르면 ko. 코드는 그대로', () => {
  const x = rig({ board: 'en' });
  try {
    const e = x.engine();
    const once = e.create({ target: { sessionId: 'w', name: 'w' }, text: 'a', when: { in: '1h' }, by: { kind: 'human' }, source: 'human' });
    const checks = [
      [() => e.find(99), 'not_found', /^No such schedule: 99\. List: atrium schedule --list$/],
      [() => e.pause(once.id), 'bad_request', /Only repeating schedules can be paused/],
      [() => e.resume(once.id), 'not_paused', /Schedule is not paused/],
      [() => e.restore(once.id), 'not_cancelled', /Only cancelled schedules can be restored/],
      [() => e.dismiss(once.id), 'not_ended', /cancelled, not dismissed/],
      [() => e.create({ target: { sessionId: 'w' }, text: ' ', when: { in: '1h' } }), 'bad_request', /Give the text to send/],
      [() => e.create({ target: { sessionId: 'w' }, text: 'a', when: { in: '5s' } }), 'bad_request', /--in must be/],
    ];
    for (const [fn, code, re] of checks) { const er = errOf(fn); assert.equal(er.code, code); assert.match(er.message, re); assert.ok(!HANGUL.test(er.message), er.message); }
    e.cancel(once.id, { kind: 'human' });
    const er = errOf(() => e.cancel(once.id, { kind: 'human' }));
    assert.equal(er.code, 'not_active'); assert.equal(er.message, `Schedule already ended (#${once.id}, cancelled)`);
    assert.equal(errOf(() => e.cancel(once.id, { kind: 'agent', lang: 'ko' })).message, `이미 끝난 예약이다(#${once.id}, cancelled)`);
    assert.equal(errOf(() => e.find(99, 'ko')).message, '예약을 찾을 수 없다: 99. 목록: atrium schedule --list');
    x.targets.set('w', { exists: false });
    const v = e.create({ target: { sessionId: 'w', name: 'w' }, text: 'b', when: { in: '1h' }, by: { kind: 'human' }, source: 'human' });
    assert.equal(errOf(() => e.fireNow(v.id)).message, '@w is closed, so it cannot be sent');
    assert.equal(errOf(() => e.fireNow(v.id, { kind: 'human', lang: 'ko' })).message, '@w이 닫혀 있어 보내지 못한다');
  } finally { x.stop(); }
  const k = rig();
  try { assert.equal(errOf(() => k.engine().find(7)).message, '예약을 찾을 수 없다: 7. 목록: atrium schedule --list', '판 언어를 모르는 엔진은 옛 한국어'); } finally { k.stop(); }
});

test('P420 놓침 카드 답 감지: ko 보기(지금 보냄·버림)와 en 보기(Send now·Discard), 지금 보내기(fireNow)', () => {
  for (const [answer, send] of [['지금 보냄', true], ['버림', false], ['Send now', true], ['Discard', false], ['send', true], ['no', false], [null, false]]) {
    const x = rig();
    try {
      const e = x.engine();
      e.create({ target: { sessionId: 'w', name: 'w' }, text: 'q', when: { in: '1h' }, missed: 'ask', by: AGENT, source: 'agent' });
      x.clock.t += 3 * H; e.tick();
      assert.equal(x.sent.length, 0);
      x.claims.get(1)(answer);
      assert.equal(x.sent.length, send ? 1 : 0, String(answer));
    } finally { x.stop(); }
  }
  const x = rig();
  try {
    const e = x.engine();
    const v = e.create({ target: { sessionId: 'w', name: 'w' }, text: 'q', when: { in: '1h', every: '1h' }, missed: 'ask', by: AGENT, source: 'agent' });
    x.clock.t += 3 * H; e.tick();
    e.fireNow(v.id);
    assert.equal(x.sent.length, 1, '묻는 카드가 떠 있으면 지금 보내기는 보냄 답과 같다');
  } finally { x.stop(); }
});

test('P420 atrium schedule 출력(createdLines): ko는 옛 글, en은 영어', () => {
  const now = L(2026, 11, 29, 12);
  const v = { id: 1, targetName: 'w2', dueText: '2026-11-29 14:00', dueAt: now + 2 * H, everyMs: DAY, times: 3, until: null, missed: 'send' };
  assert.deepEqual(createdLines(v, { self: true, now }), [
    '예약 #1: 너에게 2026-11-29 14:00(2시간 뒤) 보낸다, 그 뒤 1일마다 3번까지. 지우기: atrium schedule --cancel 1',
    '판이 그때 너를 깨워 넣는다(잠들어도 된다). 기다리는 동안 턴을 끝내고 쉰다.',
    'Atrium이나 PC가 꺼졌다 켜지면 Atrium을 연 때부터 이어 간다(꺼진 동안 지난 것은 늦음 표시를 붙여 한 번 보낸다).',
  ]);
  const en = createdLines({ ...v, missed: 'ask' }, { self: false, now, lang: 'en' });
  assert.equal(en[0], 'Scheduled #1: sends to @w2 at 2026-11-29 14:00 (in 2 hours), then every 1 day, up to 3 times. Cancel: atrium schedule --cancel 1');
  assert.match(en[1], /wake that session/); assert.match(en[2], /put to the user as a question first/);
  for (const l of en) assert.ok(!HANGUL.test(l), l);
});

// 판에 붙인 예약(schedule-board): 부르는 세션 언어, 판 언어 카드·창 오류
function boardRig(language) {
  const dir = tmp();
  const store = new Store(path.join(dir, 'board.db'));
  const sessions = new Map(), cards = [], queued = [];
  const add = (name, extra = {}) => { const s = { sessionId: 'id-' + name, name, agentName: name, kind: 'claude', origin: 'board', rt: newRuntime({ kind: 'claude', hooked: true }), ...extra }; s.rt.term.present = true; s.rt.phase = 'running'; applyTermStatus(s.rt, 'idle'); sessions.set(s.sessionId, s); return s; };
  const b = {
    store, sessions, cfg: {}, log() {}, api: { broadcast() {} }, adapter: { connected: true }, termOk: true,
    features: { settings: { get: () => ({ language }) } },
    queue: { enqueue: (sid, text) => { queued.push({ sid, text }); return { deliveryId: 'd' + queued.length, status: 'queued' }; }, on() {} },
    resolve: (ref) => { const s = [...sessions.values()].find((x) => x.name === ref || x.sessionId === ref); if (!s) throw Object.assign(new Error('nf'), { code: 'not_found' }); return s; },
    branch: { decisions: { boardCard: (sid, x) => { cards.push(x); return { id: cards.length }; }, store: () => ({ getDecision: () => ({ state: 'open' }), endDecision() {} }), claim() {}, unclaim() {}, changed() {} } },
  };
  const sch = attachSchedules(b, { thread: { add: (x) => x } }, { timers: false });
  return { b, sch, add, cards, queued, stop: () => { sch.stop(); store.close(); fs.rmSync(dir, { recursive: true, force: true }); } };
}

test('P420 판 예약: atrium schedule은 부르는 세션 언어, 창 오류·놓침 카드는 판 언어', () => {
  const x = boardRig('en');
  try {
    const en = x.add('en1', { lang: 'en' }), ko = x.add('ko1'); x.add('sh', { kind: 'shell' });
    const a = x.sch.verb(en, { text: 'check', in: '2h' });
    assert.match(a.lines[0], /^Scheduled #\d+: sends to you at .* \(in 2 hours\)\. Cancel: atrium schedule --cancel \d+$/);
    for (const l of a.lines) assert.ok(!HANGUL.test(l), l);
    const k = x.sch.verb(ko, { text: '확인', in: '2h' });
    assert.match(k.lines[0], /^예약 #\d+: 너에게 .*\(2시간 뒤\) 보낸다\. 지우기/);
    assert.equal(errOf(() => x.sch.verb(en, { text: ' ' })).message, 'Give the text to send: atrium schedule "<text>" --in 2h (or --at "YYYY-MM-DD HH:MM")');
    assert.equal(errOf(() => x.sch.verb(ko, { text: ' ' })).message, '보낼 글을 준다: atrium schedule "<글>" --in 2h (또는 --at "YYYY-MM-DD HH:MM")');
    assert.match(errOf(() => x.sch.verb(en, { text: 'x', in: '5s' })).message, /^--in must be/);
    assert.match(errOf(() => x.sch.verb(ko, { text: 'x', in: '5s' })).message, /^--in은 1분~30일이다/);
    assert.match(errOf(() => x.sch.verb(en, { cancel: 999 })).message, /^No such schedule/);
    assert.match(errOf(() => x.sch.verb(ko, { cancel: k.id + 1000 })).message, /^예약을 찾을 수 없다/);
    // 창(사람): 판 언어
    const se = errOf(() => x.sch.handlers['schedule.create']({ session: 'sh', text: 'x', in: '1h' }));
    assert.equal(se.code, 'not_agent'); assert.equal(se.message, '@sh is a plain shell. Schedules can only be set on agent sessions.');
    assert.match(errOf(() => x.sch.handlers['schedule.create']({ session: 'ko1', text: 'x', in: '5s' })).message, /^--in must be/);
    assert.match(errOf(() => x.sch.handlers['schedule.pause']({ id: k.id })).message, /^Only repeating schedules/);
    // 놓침 카드(사람): 판 언어 질문·보기
    const card = x.sch.engine.ctx.askCard({ id: 5, target: ko.sessionId, targetName: 'ko1', by: { kind: 'agent', name: 'en1' }, text: 'hello' }, { dueAt: L(2026, 11, 29, 14, 30) });
    assert.equal(card, 1);
    assert.deepEqual(x.cards[0], { question: 'Scheduled #5 (set by @en1) came due while the board was off (due 2026-11-29 14:30). Send it to @ko1 now? Text: hello', options: ['Send now', 'Discard'] });
  } finally { x.stop(); }
  const y = boardRig('ko');
  try {
    const ko = y.add('ko1'); y.add('sh', { kind: 'shell' });
    assert.equal(errOf(() => y.sch.handlers['schedule.create']({ session: 'sh', text: 'x', in: '1h' })).message, '@sh 세션은 일반 셸입니다. 예약은 에이전트 세션에만 걸 수 있습니다.');
    y.sch.engine.ctx.askCard({ id: 5, target: ko.sessionId, targetName: 'ko1', by: { kind: 'human' }, text: '안녕' }, { dueAt: L(2026, 11, 29, 14, 30) });
    assert.deepEqual(y.cards[0], { question: '예약 #5(사람이 건 것)이 판이 꺼져 있는 동안 지났다(원래 2026-11-29 14:30). 지금 @ko1에게 보낼까요? 글: 안녕', options: ['지금 보냄', '버림'] });
  } finally { y.stop(); }
});

test('P420 반복 작업: 조건 오류·확인 글은 lang(판 언어)대로, 주지 않으면 옛 한국어', () => {
  assert.equal(errOf(() => normalizeTrigger({ type: 'interval', every: '59s' })).message, '반복 주기는 1분~24시간으로 설정하세요.');
  for (const [fn, re] of [
    [() => normalizeTrigger({ type: 'interval', every: '59s' }, 'en'), /between 1 minute and 24 hours/],
    [() => normalizeTrigger(null, 'en'), /trigger/],
    [() => normalizeTrigger({ type: 'text', text: '' }, 'en'), /Search text must be 1-200/],
    [() => normalizeTrigger({ type: 'text', text: 'x', source: 'log' }, 'en'), /source/],
    [() => normalizeTrigger({ type: 'nope' }, 'en'), /Unknown trigger: nope/],
    [() => normalizeStop({ maxRuns: 0 }, 'en'), /maxRuns/],
    [() => normalizeStop({ maxMs: '1s0' }, 'en'), /maxMs/],
  ]) { const e = errOf(fn); assert.equal(e.code, 'bad_request'); assert.match(e.message, re); assert.ok(!HANGUL.test(e.message), e.message); }
  const trigger = normalizeTrigger({ type: 'interval', every: '1m' }), stop = { maxRuns: 2, maxMs: 2 * H };
  // 옛 describeLoop 글(불변식)
  assert.equal(describeLoop({ targetLabel: '@s1', prompt: '테스트  돌려', trigger, stop }), '@s1에 "테스트 돌려"를 1분마다(지금 한 번 전송한 뒤) 전송합니다. 중지 조건: 2회 전송 후, 2시간 지나면(언제든 직접 중지할 수 있습니다). 요청을 보낼 때마다 토큰을 사용합니다. 사용자 응답이 필요한 세션은 해당 회차를 건너뜁니다.');
  assert.equal(describeLoop({ targetLabel: '@s1', prompt: 'go', trigger: { type: 'idle' }, stop: {} }), '@s1에 "go"를 에이전트가 대기 상태(ready)가 될 때마다 전송합니다. 중지 조건: 직접 중지할 때까지(언제든 직접 중지할 수 있습니다). 요청을 보낼 때마다 토큰을 사용합니다. 사용자 응답이 필요한 세션은 해당 회차를 건너뜁니다.');
  assert.equal(describeLoop({ targetLabel: '@s1', prompt: 'run tests', trigger, stop, lang: 'en' }), 'Sends "run tests" to @s1 every 1 minute (once now first). Stops: after 2 sends, after 2 hours (you can stop it any time). Every send uses tokens. Sessions that need you are skipped that round.');
  const t2 = describeLoop({ targetLabel: '@s1', prompt: 'go', trigger: { type: 'text', text: 'NEXT', source: 'any' }, stop: { untilText: 'DONE' }, lang: 'en' });
  assert.equal(t2, 'Sends "go" to @s1 whenever "NEXT" appears in the last answer or the screen. Stops: when "DONE" appears in the last answer (you can stop it any time). Every send uses tokens. Sessions that need you are skipped that round.');
});

test('P420 반복 작업 엔진 오류: ctx.lang(판 언어), 없으면 옛 한국어', () => {
  const mk = (lang) => {
    const dir = tmp();
    const store = new Store(path.join(dir, 'board.db'));
    const e = new LoopEngine({ store, broadcast() {}, log() {}, targetsOf: () => [], enqueue() {}, deliveryOf() {}, cancel() {}, readScreen: async () => null, thread() {}, ...(lang ? { lang: () => lang } : {}) });
    return { e, stop: () => { store.close(); fs.rmSync(dir, { recursive: true, force: true }); } };
  };
  const x = mk('en');
  try {
    assert.equal(errOf(() => x.e.find('nope')).message, 'Loop not found: nope');
    assert.equal(errOf(() => x.e.pause('nope')).code, 'not_found');
    const er = errOf(() => x.e.create({ target: { kind: 'session', id: 'A', name: 'a' }, prompt: ' ', trigger: { type: 'idle' } }));
    assert.equal(er.message, 'The prompt must be 1-20000 characters');
    assert.equal(errOf(() => x.e.find('nope', 'ko')).message, '반복 작업을 찾을 수 없습니다: nope');
  } finally { x.stop(); }
  const k = mk(null);
  try { assert.equal(errOf(() => k.e.find('nope')).message, '반복 작업을 찾을 수 없습니다: nope'); } finally { k.stop(); }
});
