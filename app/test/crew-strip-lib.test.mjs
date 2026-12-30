// 읽기 화면 아래의 하위 줄(lib/crew-strip.js): 누가 서는가, 차례, 글(접기는 run-block-lib.test.mjs)
import test from 'node:test';
import assert from 'node:assert/strict';
import { setLanguage, t } from '../src/renderer/lib/i18n.js';
import { crewRows, crewState, roleOf } from '../src/renderer/lib/crew-strip.js';

const up = (p, role = 'worker', child = true) => ({ branch: { child, parentSessionId: p, role } });
const S = (id, x) => ({ sessionId: id, name: id, state: 'ready', createdAt: 1, ...x });
const rows = (l, id = 'head') => crewRows(l, id, t);
test.before(() => setLanguage('ko'));

test('일하거나 답을 기다리거나 오류로 멈춘 직접 하위만 선다', () => {
  const l = [S('head', { state: 'working' }), S('work', { ...up('head'), state: 'working' }), S('start', { ...up('head'), state: 'starting' }), S('ask', { ...up('head'), state: 'waiting' }), S('trust', { ...up('head'), state: 'trust_wait' }), S('err', { ...up('head'), state: 'error', error: { message: 'x' } }),
    S('rest', up('head')), S('seen', { ...up('head'), unseen: true }), S('nap', { ...up('head'), state: 'sleeping' }), S('gone', { ...up('head'), state: 'exited' }), S('peer', { ...up('head', 'peer', false), state: 'working' }), S('other', { ...up('x'), state: 'working' }), S('sh', { ...up('head'), kind: 'shell', state: 'shell_running' }), S('grand', { ...up('work'), state: 'working' })];
  assert.deepEqual(rows(l).map((r) => r.name).sort(), ['ask', 'err', 'start', 'trust', 'work']);
  assert.deepEqual(rows(l, 'nap'), []);
});
test('저는 쉬거나 잠들어도 제 하위가 일하면 일하는 것이다. 모더레이터는 한 줄이고 워커는 수로만', () => {
  const l = [S('head'), S('mod', { ...up('head', 'moderator'), lastPrompt: '묶음을 나눠라' }), S('w1', { ...up('mod'), state: 'working' }), S('w2', { ...up('mod'), state: 'working' }), S('w3', up('mod')), S('nap', { ...up('head'), state: 'sleeping' }), S('n1', { ...up('nap'), state: 'working' })];
  const r = rows(l); assert.deepEqual(r.map((x) => [x.name, x.k, x.mod, x.text]), [['mod', 'crew', true, '워커 2 작업 중'], ['nap', 'crew', false, '워커 1 작업 중']]); assert.equal(r[1].role, '워커');
  l[1].state = 'working'; assert.equal(rows(l)[0].text, '워커 2 작업 중 · 묶음을 나눠라');
  assert.deepEqual(rows(l, 'mod').map((x) => x.name), ['w1', 'w2'], '모더레이터의 칸에서는 그 워커가 줄이다');
  const star = S('star', { ...up('head'), channel: true, hold: { k: 'crew', n: 3 } }); assert.equal(rows([S('head'), star])[0].text, '워커 3 작업 중', '★인 하위는 판이 실은 hold로');
});
test('차례: 기다리는 것(오래된 것부터, 부모가 처리 중인 것은 뒤), 오류, 일하는 것은 만든 차례', () => {
  const l = [S('w2', { ...up('head'), state: 'working', createdAt: 9, turn: { startedAt: 1 } }), S('w1', { ...up('head'), state: 'working', createdAt: 5, turn: { startedAt: 8 } }), S('err', { ...up('head'), state: 'error' }), S('held', { ...up('head'), state: 'waiting', waitingSince: 1, askRoute: { parent: 'head', escalated: false } }), S('late', { ...up('head'), state: 'waiting', waitingSince: 7 }), S('old', { ...up('head'), state: 'waiting', waitingSince: 3 })];
  const r = rows(l); assert.deepEqual(r.map((x) => x.name), ['old', 'late', 'held', 'err', 'w1', 'w2']); assert.deepEqual(r.map((x) => x.held), [false, false, true, false, false, false]);
});
test('글: 묻는 말, 오류, 도는 도구, 모르면 마지막 지시의 첫 줄. 시간은 턴과 기다림의 시작부터', () => {
  const one = (x) => rows([S('a', { ...up('head'), ...x })])[0];
  assert.match(one({ state: 'waiting', ask: { kind: 'permission', summary: 'Bash: npm test' } }).text, /Bash: npm test/); assert.equal(one({ state: 'waiting' }).text, t('read.askOther'));
  assert.equal(one({ state: 'error', error: { message: '한도에 닿았습니다\n자세히' } }).text, '한도에 닿았습니다'); assert.equal(one({ state: 'error' }).text, t('read.error'));
  assert.equal(one({ state: 'working', lastPrompt: '\n## 단추를 고쳐라\n둘째 줄' }).text, '단추를 고쳐라'); assert.equal(one({ state: 'working' }).text, t('read.thinking')); assert.equal(one({ state: 'working', estimate: 'compacting', lastPrompt: 'x' }).text, t('read.compacting'));
  assert.equal(one({ state: 'working', channel: true, lastPrompt: 'x', doing: { tool: 'Read', input: { file_path: 'a/b.js' } } }).text, t('read.nowRead', { f: 'b.js' })); assert.equal(one({ state: 'starting' }).text, t('read.starting'));
  assert.equal(one({ state: 'working', turn: { startedAt: 5 } }).at, 5); assert.equal(one({ state: 'waiting', waitingSince: 6 }).at, 6); assert.equal(one({ state: 'error' }).at, null);
});
test('휴대폰 줄: 일 부모는 up, 역할은 role(branch는 git 브랜치다), 지시는 line', () => {
  const row = { sessionId: 'a', name: 'a', state: 'working', up: 'head', role: 'reviewer', branch: 'worktree-a', turnAt: 4, line: { kind: 'prompt', text: '검토해라' } };
  assert.match(rows([{ ...row, state: 'waiting', ask: { kind: 'permission', tool: 'Bash' }, line: { kind: 'ask', key: 'permission', tool: 'Bash', text: 'npm test' } }])[0].text, /Bash: npm test/);
  const r = rows([row])[0]; assert.deepEqual([r.role, r.text, r.at], ['reviewer', '검토해라', 4]); assert.equal(roleOf({ branch: 'worktree-a' }), 'worker'); assert.equal(rows([{ ...row, up: null }]).length, 0, '동료');
});
test('한도 대기는 오류가 아니고, 처리하지 않은 옛 오류는 쉬는 것이다', () => {
  assert.equal(crewState({ state: 'error', channel: true, hold: { k: 'limit', until: 9 } }), null); assert.equal(crewState({ state: 'sleeping', failedAt: 3, channel: true }), null); assert.equal(crewState({ state: 'working', channel: true, doneAt: 3 }), null, '뒤 셸만 남은 끝난 ★');
});
test('턴이 끝나고 백그라운드 셸만 도는 하위 워커도 줄에 서고, 예약(timer·cron)·old·sub는 뺀다', () => {
  const bg = (items) => ({ n: items.length, items });
  // Case A: working + rest(AGY 비데몬·Claude Code bgOnly)
  const wA = S('wA', { ...up('head'), state: 'working', rest: true, background: bg([{ kind: 'shell', label: 'npm test', id: 'task-1', startedAt: 100 }]) });
  // Case B: ready + background(AGY IsDaemon·일반 셸)
  const wB = S('wB', { ...up('head'), state: 'ready', background: bg([{ kind: 'shell', label: 'dev server', id: 'task-2', startedAt: 200 }, { kind: 'shell', label: 'watch', id: 'task-3', startedAt: 150 }]) });
  // ★ 워커의 hold.bg
  const wStar = S('wStar', { ...up('head'), channel: true, state: 'working', rest: true, hold: { k: 'bg', n: 1 }, background: bg([{ kind: 'shell', label: 'build', startedAt: 300 }]) });
  // timer·cron·old·sub·exited·sleeping은 제외
  const tOnly = S('tOnly', { ...up('head'), state: 'working', rest: true, background: bg([{ kind: 'timer', label: 'wait', startedAt: 10 }, { kind: 'cron', label: 'poll', startedAt: 20 }]) });
  const stale = S('stale', { ...up('head'), state: 'ready', background: bg([{ kind: 'shell', label: 'x', old: true }, { kind: 'shell', label: 'y', sub: true }]) });
  const gone = S('gone', { ...up('head'), state: 'exited', background: bg([{ kind: 'shell', label: 'z' }]) });
  const r = rows([S('head'), wA, wB, wStar, tOnly, stale, gone]);
  assert.deepEqual(r.map((x) => [x.name, x.k, x.text, x.at]), [
    ['wA', 'bg', 'npm test', 100],
    ['wB', 'bg', 'dev server (+1)', 150],
    ['wStar', 'bg', 'build', 300],
  ]);
  // 중첩 하위(head -> mod(ready) -> grandchild(ready + bg shell))도 모더레이터 줄에 반영, timer만 있는 rest 하위는 제외
  const mod = S('mod', { ...up('head', 'moderator'), state: 'ready' });
  const grand = S('grand', { ...up('mod'), state: 'ready', background: bg([{ kind: 'shell', label: 'vitest', startedAt: 50 }]) });
  const grandTimer = S('grandTimer', { ...up('mod'), state: 'working', rest: true, background: bg([{ kind: 'timer', label: 't', startedAt: 60 }]) });
  const nested = rows([S('head'), mod, grand, grandTimer]);
  assert.deepEqual(nested.map((x) => [x.name, x.k, x.text]), [['mod', 'crew', '워커 1 작업 중']]);
  // 비동기 서브에이전트(kind: 'agent')만 남은 비-★ 워커는 work로 표시
  const wAgent = S('wAgent', { ...up('head'), state: 'ready', background: bg([{ kind: 'agent', label: 'research', startedAt: 77 }]) });
  assert.equal(rows([S('head'), wAgent])[0].k, 'work');
  assert.equal(rows([S('head'), wAgent])[0].at, 77);
});
