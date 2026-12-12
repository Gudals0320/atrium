// 휴대폰 할 일 카드 단추를 PC와 같게(2026-12-13 사람: "핸드폰에서 할일 보드에 무시기능이 없는데? … 미루기 버튼만 보인다. 컴퓨터랑 통일해").
// 불변식: 휴대폰 할 일 카드는 어느 종류(결정·실행·확인·나중에·폭주·PC·레인)든 무시가 있다. 지금 카드는 미루기(1시간·내일 아침·날짜 고르기)·무시, 나중 카드는 꺼내기·무시(PC Decisions.jsx와 같은 짝).
//   옛 버그: 휴대폰은 레인 카드(P505)에만 무시를 두어 결정·확인·실행 카드를 치울 길이 미루기뿐이었다. 실행 카드의 명령은 phone.cards에 실리지 않아 복사할 수 없었다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { cardActs } from '../src/renderer/lib/decisions.js';
import { cardOf } from '../../backend/src/phone.mjs';
import { TODO_CMDS_MAX } from '../../backend/src/cli-contract.mjs';
import ko from '../src/renderer/locales/ko.js';
import en from '../src/renderer/locales/en.js';

const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const KINDS = [
  { kind: 'decide', options: ['a', 'b'] }, { kind: 'do', cmds: ['npm test'] }, { kind: 'check' }, { kind: 'later', later: 'x' },
  { kind: 'guard', guard: { kind: 'cpu' } }, { kind: 'guard', sessionId: '@pc', guard: { scope: 'pc' } }, { kind: 'guard', sessionId: '@lane', guard: { scope: 'lane', planId: 1, no: 1, name: 'L', why: 'stuck' } },
];

test('cardActs: 모든 종류에 무시, 지금 카드는 미루기·무시, 나중 카드는 꺼내기·무시', () => {
  for (const d of KINDS) {
    assert.deepEqual(cardActs({ id: 1, ...d }), ['snooze', 'ignore'], d.kind);
    assert.deepEqual(cardActs({ id: 1, ...d, deferred: true }, { later: true }), ['raise', 'ignore'], d.kind + ' later');
  }
  assert.deepEqual(cardActs(null), []);
});

test('휴대폰 TodoCard: 지금·나중 두 갈래 모두 무시 단추, 미루기 메뉴는 PC와 같은 세 때와 같은 사전 키', () => {
  const src = read('../src/renderer/MobileApp.jsx');
  const body = src.slice(src.indexOf('export function TodoCard'), src.indexOf('// 세션 줄 하나. P356'));
  assert.ok(body.length > 1000, 'TodoCard 몸통을 찾는다');
  const nowAt = body.indexOf('mt-mp-todo k-${kindClass(d.kind)}');
  assert.ok(body.indexOf('if (later) return') > 0 && nowAt > body.indexOf('if (later) return'));
  const laterPart = body.slice(body.indexOf('if (later) return'), nowAt);
  const nowPart = body.slice(nowAt);
  assert.match(laterPart, /mp-later-raise/); assert.match(laterPart, /acts\.includes\('ignore'\) \? ignoreBtn/, '나중 카드에 무시');
  assert.match(nowPart, /mp-todo-snooze/); assert.match(nowPart, /acts\.includes\('ignore'\) \? ignoreBtn/, '지금 카드에 무시(종류 조건 없이, cardActs가 정한다)');
  assert.match(body, /const acts = cardActs\(d, \{ later \}\)/);
  assert.doesNotMatch(nowPart, /isLaneCard\(d\) \? <button[^>]*mp-todo-ignore/, '레인 카드에만 무시를 두던 옛 조건이 돌아오지 않는다');
  assert.match(body, /data-action="mp-todo-ignore"[^>]*onClick=\{\(\) => run\('decision\.ignore'/);
  for (const a of ['mp-snooze-hour', 'mp-snooze-morning', 'mp-snooze-pick', 'mp-snooze-set', 'mp-snooze-cancel']) assert.ok(body.includes(`data-action="${a}"`), a);
  for (const k of ['userTasks.snooze', 'userTasks.snoozeHour', 'userTasks.snoozeMorning', 'userTasks.snoozePick', 'userTasks.snoozeSet', 'decisions.ignore', 'userTasks.raise']) assert.ok(body.includes(`t('${k}')`), k);
  assert.doesNotMatch(body, /mobile\.snooze/, '휴대폰만의 미루기 말(1시간 뒤·내일 오전 9시)은 쓰지 않는다');
  assert.match(body, /<MpCmds d=\{d\}/, '실행 카드의 명령과 복사');
});

test('PC 짝: AnswerBody·LaneBody·LaterRow에 무시(이 짝이 바뀌면 휴대폰도 함께 본다)', () => {
  const src = read('../src/renderer/Decisions.jsx');
  for (const fn of ['function AnswerBody', 'function LaneBody', 'function LaterRow']) {
    const i = src.indexOf(fn); const j = src.indexOf('\n}\n', i);
    assert.ok(i > 0 && /<IgnoreBtn /.test(src.slice(i, j)), fn);
  }
  assert.match(src, /import \{ copyText \} from '\.\/lib\/copy-text\.js'/, '복사 함수는 휴대폰과 같은 것');
});

test('사전: 휴대폰 카드가 쓰는 PC 키가 두 언어에 있다', () => {
  for (const L of [ko, en]) {
    for (const k of ['snooze', 'snoozeTitle', 'snoozeHour', 'snoozeMorning', 'snoozePick', 'snoozeSet', 'raise', 'raiseTitle', 'copy', 'copiedShort', 'copied', 'copyFail', 'did', 'ok', 'fail']) assert.equal(typeof L.userTasks[k], 'string', k);
    for (const k of ['snoozed', 'ignored', 'raised']) assert.equal(typeof L.userTasks.s[k], 'string', 's.' + k);
    assert.equal(typeof L.decisions.ignore, 'string'); assert.equal(typeof L.decisions.ignoreTitle, 'string');
  }
});

test('phone.cards cardOf: 실행 카드의 명령을 싣고, 명령 없는 카드는 꼴 그대로', () => {
  const base = { id: 7, kind: 'decide', sessionId: 's', name: 'n', question: 'q', options: ['a'], createdAt: 1 };
  const plain = cardOf({ ...base, cmds: [] });
  assert.deepEqual(Object.keys(plain), ['id', 'kind', 'sessionId', 'name', 'question', 'options', 'why', 'createdAt', 'deferred', 'wakeAt']);
  assert.equal('cmds' in cardOf(base), false);
  const withCmds = cardOf({ ...base, kind: 'do', cmds: ['npm test', 'git status'] });
  assert.deepEqual(withCmds.cmds, ['npm test', 'git status']);
  assert.equal(cardOf({ ...base, kind: 'do', cmds: Array.from({ length: 20 }, (_, i) => 'c' + i) }).cmds.length, TODO_CMDS_MAX);
});
