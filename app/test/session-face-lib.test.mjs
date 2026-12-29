// 휴대폰 세션 줄·카드의 얼굴(lib/session-face.js): 등급, 모델 글, 지난 시간 글, 사실. 휴대폰 줄 → 요약 모양과 할 일 수(lib/phone-row.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ST, faceTier, faceFacts, modelText, ageText } from '../src/renderer/lib/session-face.js';
import { liveFromRow, todoCounts } from '../src/renderer/lib/phone-row.js';
import { TIERS } from '../src/renderer/lib/overview.js';
import { decisionsOf, activeCards, withDeferred } from '../src/renderer/lib/decisions.js';
import { rowOf } from '../../backend/src/phone.mjs';
import { setLanguage, translate, t } from '../src/renderer/lib/i18n.js';
import en from '../src/renderer/locales/en.js';
import ko from '../src/renderer/locales/ko.js';

const NOW = 2e12, MIN = 60e3, HOUR = 60 * MIN, DAY = 24 * HOUR;
const tKo = (k, v) => translate('ko', k, v), tEn = (k, v) => translate('en', k, v);
// 판 세션 요약 흉내
const sum = (o = {}) => ({ sessionId: 's1', name: 'head', workspaceKey: 'w', kind: 'claude', state: 'ready', createdAt: 1, lastActivityAt: NOW - 5 * MIN, ...o });
const live = (o) => liveFromRow(rowOf(sum(o)));
const facts = (o) => { const s = live(o), tier = faceTier(s); return { tier, ...faceFacts(s, tier, t, NOW) }; };
const inKo = (fn) => { setLanguage('ko'); try { fn(); } finally { setLanguage('en'); } };

test('등급: 상태에서 고르고, 명령이 도는 셸은 일함, 화면을 차지한 프로그램은 아니다', () => {
  for (const [s, tier] of [[{ state: 'working' }, 'work'], [{ state: 'waiting' }, 'turn'], [{ state: 'error' }, 'alert'], [{ state: 'ready', unseen: true }, 'review'], [{ state: 'ready' }, 'rest'], [{ state: 'sleeping' }, 'sleep'], [{ state: 'exited' }, 'done']]) assert.equal(faceTier(s), tier, tier);
  const sh = (o, state = 'ready') => ({ kind: 'shell', state, shell: { atPrompt: false, program: null, ...o } });
  assert.equal(faceTier(sh({})), 'work');
  assert.equal(faceTier(sh({}, 'shell_idle')), 'work');
  assert.equal(faceTier(sh({ atPrompt: true })), 'rest');
  assert.equal(faceTier(sh({ program: true })), 'rest', '셸에서 연 TUI는 일하는 중으로 세지 않는다');
  for (const [state, tier] of [['exited', 'done'], ['sleeping', 'sleep'], ['error', 'alert']]) assert.equal(faceTier(sh({}, state)), tier, state);
  assert.equal(faceTier({ kind: 'claude', state: 'ready', shell: { atPrompt: false } }), 'rest', '셸 세션만');
  for (const tier of TIERS) assert.ok(ST[tier], tier + ': 상태 색 이름');
});

test('모델 글: /model이 보인 이름도 답의 ID와 같은 글, 노력 수준은 가운뎃점 뒤', () => {
  assert.equal(modelText('claude-opus-5-5', 'high'), 'opus 5.5·high');
  assert.equal(modelText('claude-haiku-4-5', null), 'haiku 4.5');
  assert.equal(modelText('haiku', 'xhigh'), 'haiku·xhigh');
  assert.equal(modelText('claude-sonnet-5-5[1m]'), 'sonnet 5.5');
  assert.equal(modelText('Sonnet 5.5', null), 'sonnet 5.5', 'P137');
  assert.equal(modelText('gpt-6.1-sol', 'xhigh'), 'gpt-6.1-sol·xhigh');
  assert.equal(modelText(null, null), null);
});

test('지난 시간 글: 방금·분·시간(48시간까지)·일, ko와 en', () => {
  for (const [ms, k, e] of [[0, '방금', 'now'], [20e3, '방금', 'now'], [MIN, '1분', '1m'], [59 * MIN, '59분', '59m'], [2 * HOUR, '2시간', '2h'], [47 * HOUR, '47시간', '47h'], [48 * HOUR, '2일', '2d'], [3 * DAY, '3일', '3d']]) { assert.equal(ageText(ms, tKo), k); assert.equal(ageText(ms, tEn), e); }
  for (const bad of [NaN, undefined, -5]) assert.equal(ageText(bad, tKo), null);
  assert.deepEqual(Object.keys(ko.face).sort(), Object.keys(en.face).sort());
});

test('사실: 등급마다 상태 글·지난 시간·줄 종류', () => inKo(() => {
  const w = facts({ state: 'working', turn: { startedAt: NOW - 12 * MIN }, lastPrompt: 'build' });
  assert.deepEqual([w.tier, w.stateText, w.age, w.lineKind], ['work', ko.state.working, '12분', 'now'], '작업 중은 이번 턴이 돈 시간');
  const a = facts({ state: 'waiting', ask: { kind: 'permission', tool: 'Bash', summary: 'Bash: mkdir x' } });
  assert.deepEqual([a.tier, a.stateText, a.age, a.lineKind], ['turn', ko.state.waiting, '5분', 'ask']);
  const f = facts({ state: 'error', error: { message: 'boom' } });
  assert.deepEqual([f.tier, f.stateText, f.lineKind], ['alert', ko.state.error, 'fail']);
  const d = facts({ unseen: true, lastActivityAt: NOW - 2 * HOUR });
  assert.deepEqual([d.tier, d.stateText, d.age, d.lineKind], ['review', '작업 완료', '2시간', 'did']);
  const r = facts({});
  assert.deepEqual([r.tier, r.stateText, r.age, r.lineKind], ['rest', ko.state.ready, '5분', 'last']);
  for (const [state, tier] of [['sleeping', 'sleep'], ['exited', 'done']]) { const x = facts({ state }); assert.deepEqual([x.tier, x.stateText, x.lineKind], [tier, ko.state[state], 'last']); }
  assert.equal(facts({ lastActivityAt: null }).age, null, '활동 시각을 모르면 비운다');
  assert.equal(facts({ state: 'working', lastActivityAt: NOW - 3 * MIN }).age, '3분', '턴 시작을 모르면 마지막 활동');
}));

test('사실: 셸은 셸 상태 글이고 모델이 없다', () => inKo(() => {
  const sh = (shell, o = {}) => facts({ kind: 'shell', state: 'ready', model: 'x', shell, ...o });
  const run = sh({ atPrompt: false, command: 'npm test' });
  assert.deepEqual([run.tier, run.shell, run.stateText, run.model, run.lineKind], ['work', true, ko.state.shell_running, null, 'now']);
  assert.equal(sh({ atPrompt: true }).stateText, ko.state.shell_idle);
  const tui = sh({ atPrompt: false, program: 'htop' });
  assert.deepEqual([tui.tier, tui.stateText], ['rest', ko.shellProgram.label]);
  assert.equal(sh({ atPrompt: true }, { state: 'sleeping' }).stateText, ko.state.sleeping);
}));

test('사실: 하네스 이름·모델, API·SDK 표시, 예약 시각과 되풀이', () => {
  const p = facts({ model: 'claude-haiku-5-5', effort: 'low' });
  assert.equal(p.model, 'haiku 5.5·low'); assert.equal(p.harness, p.k.label); assert.equal(p.k.id, 'claude');
  assert.equal(facts({ flavor: 'codex' }).k.id, 'codex', '런처 종류가 터미널이 알아낸 종류보다 먼저');
  assert.deepEqual([p.api, p.sdk, p.schedAt, p.schedRep], [false, false, null, false]);
  const api = facts({ billing: 'api' }), sdk = facts({ billing: 'sdk' });
  assert.deepEqual([api.api, api.sdk, sdk.api, sdk.sdk], [true, false, false, true]);
  const s = facts({ sched: { n: 1, nextAt: NOW + 30 * MIN, repeat: true } });
  assert.ok(typeof s.schedAt === 'string' && s.schedAt.length > 0); assert.equal(s.schedRep, true);
  assert.equal(facts({ sched: { n: 1, nextAt: NOW + 30 * MIN } }).schedRep, false);
});

test('휴대폰 줄로 셈한 얼굴 = 판 요약으로 셈한 얼굴(상태 글·시간·모델·줄 종류)', () => {
  const cases = [{}, { unseen: true }, { state: 'working', turn: { startedAt: NOW - MIN }, lastPrompt: 'p' }, { state: 'waiting', ask: { kind: 'permission', tool: 'Bash', summary: 'Bash: mkdir x' } }, { state: 'sleeping' }, { state: 'error', error: { message: 'x' } }, { kind: 'shell', shell: { atPrompt: true } }, { kind: 'shell', shell: { atPrompt: false, command: 'npm test' } }];
  for (const o of cases) {
    const full = sum({ model: 'claude-haiku-5-5', effort: 'low', ...o }), row = liveFromRow(rowOf(full));
    assert.equal(faceTier(row), faceTier(full), JSON.stringify(o));
    assert.deepEqual(faceFacts(row, faceTier(row), tEn, NOW), faceFacts(full, faceTier(full), tEn, NOW), JSON.stringify(o));
  }
});

test('휴대폰 줄 → 요약 모양: 지금 일·질문·셸 명령·★·가지·기계, 없는 칸은 싣지 않는다', () => {
  const w = live({ state: 'working', turn: { startedAt: 7 }, lastPrompt: 'prompt 4', model: 'claude-haiku-5-5' });
  assert.equal(w.state, 'working'); assert.equal(w.lastPrompt, 'prompt 4'); assert.deepEqual(w.turn, { startedAt: 7 }); assert.equal(w.model, 'haiku-5-5');
  const a = live({ state: 'waiting', ask: { kind: 'permission', tool: 'Bash', summary: 'Bash: mkdir x' } });
  assert.equal(a.ask.kind, 'permission'); assert.equal(a.ask.summary, 'mkdir x');
  const sh = live({ kind: 'shell', shell: { atPrompt: false, command: 'npm test', program: false } });
  assert.equal(sh.shell.command, 'npm test'); assert.equal(sh.shell.atPrompt, false);
  assert.equal(live({ unseen: true }).unseen, true);
  assert.equal(liveFromRow({ sessionId: 'a', name: 'a', state: 'ready', channel: true, doneAt: 7 }).doneAt, 7); assert.ok(!('doneAt' in live({})));
  assert.equal(live({ channel: true }).channel, true); assert.equal(live({}).channel, undefined, '내 대화 ★는 켜진 세션만');
  assert.deepEqual(liveFromRow({ sessionId: 'a', name: 'a', state: 'ready', branch: 'fix' }).git, { isWorktree: true, branch: 'fix' });
  assert.deepEqual(liveFromRow({ sessionId: 'a', name: 'a', state: 'ready', machine: { name: 'pc2' } }).machine, { name: 'pc2' });
  for (const k of ['flavor', 'billing', 'unseen', 'model', 'effort', 'turn', 'sched', 'shell', 'ask', 'error', 'git', 'machine']) assert.ok(!(k in live({})), k);
  assert.equal(liveFromRow(null), null);
});

test('할 일 수: 세션마다, 미룬 카드는 빼고(할 일 알약의 수와 합이 같다)', () => {
  assert.deepEqual([...todoCounts([{ sessionId: 'x' }, { sessionId: 'x' }, { sessionId: 'y', deferred: true }, { sessionId: 'z' }, null, { id: 1 }]).entries()], [['x', 2], ['z', 1]]);
  assert.equal(todoCounts(null).size, 0);
  const cards = decisionsOf([
    { id: 1, sessionId: 'a', question: '어느 안?', options: ['A', 'B'], createdAt: 10, kind: 'decide' }, { id: 2, sessionId: 'a', question: '됐나요?', createdAt: 20, kind: 'check' },
    { id: 3, sessionId: 'b', question: '명령 치기', createdAt: 5, kind: 'do', cmds: ['npm i'] }, { id: 4, sessionId: 'b', question: '미룬 것', createdAt: 1, kind: 'do', deferred: true, wakeAt: 9e12 }, { id: 5, sessionId: 'c', question: '나중에', createdAt: 2, kind: 'later', deferred: true },
  ]);
  const m = todoCounts(cards);
  assert.deepEqual([m.get('a'), m.get('b'), m.get('c')], [2, 1, undefined]);
  assert.equal([...m.values()].reduce((x, y) => x + y, 0), activeCards(cards).length);
  // 미루면 빠지고, 꺼내면 돌아온다
  const later = withDeferred(cards, 1, true, 9e12);
  assert.equal(todoCounts(later).get('a'), 1); assert.equal(todoCounts(withDeferred(later, 1, false)).get('a'), 2);
});

test('휴대폰 화면은 이 얼굴을 쓰고, 셈 파일은 판 store·화면에 기대지 않는다', () => {
  const read = (f) => fs.readFileSync(new URL('../src/renderer/' + f, import.meta.url), 'utf8');
  const ma = read('MobileApp.jsx');
  assert.match(ma, /from '\.\/lib\/session-face\.js'/); assert.match(ma, /from '\.\/lib\/phone-row\.js'/);
  assert.match(ma, /const live = liveFromRow\(s\);\s*const tier = tierNow\(faceTier\(live\), s, crew\);/);
  for (const f of ['lib/session-face.js', 'lib/phone-row.js', 'lib/bg-work.js', 'SessionMarks.jsx']) assert.ok(!/from '[^']*(store|api|Canvas|xterm)[^']*'/.test(read(f)), f);
});

test('두 사전: 없는 화면(맵)을 말하는 글과 열쇠가 없다', () => {
  const flat = (o, p = '') => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? flat(v, p + k + '.') : [[p + k, String(v)]]));
  for (const [d, re] of [[ko, /세션 맵|미션|관계도|(^|[^가-힣])맵/], [en, /\b(map|mission)\b/i]]) {
    assert.deepEqual(flat(d).filter(([, v]) => re.test(v)), []);
    assert.deepEqual(Object.keys(d).filter((k) => /^(mm[A-Z]|mission|mmap|map[A-Z]|phoneMap|phoneMission|phoneLite)/.test(k)), []);
  }
});
