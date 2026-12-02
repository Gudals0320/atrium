// P433: 조건 예약(--when)을 창·휴대폰에 보이는 순수 함수(lib/repeat-panel.js·lib/schedules.js)와 두 사전.
//   불변식: (1) 조건 예약은 1분마다 확인해 다음 때가 늘 가까워도 "곧"·늦음 문제로 보이지 않는다. (2) 거르기에서 "한 번"(한 번 보낸다).
//   (3) 배지는 가장 이른 것이 조건 예약이면 눈 아이콘. (4) 두 사전 모두 p433 글이 있고 영어 글에 한국어가 없다. (5) 이모지 아이콘을 쓰지 않는다
import test from 'node:test';
import assert from 'node:assert/strict';
import { translate } from '../src/renderer/lib/i18n.js';
import { schedState, buildItems, passes, statusParts, historyRows, watchParts, checkResult, markOf } from '../src/renderer/lib/repeat-panel.js';
import { badgeOf, repeatText } from '../src/renderer/lib/schedules.js';

const tk = (k, v) => translate('ko', k, v), te = (k, v) => translate('en', k, v);
const L = (y, mo, d, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();
const M = 60_000;
const NOW = L(2026, 12, 2, 12, 0);
const EMOJI = /[⏰⟳⏸■⏱🔁👁]/u;
const base = { id: 9, target: 's1', targetName: 'w', status: 'active', text: '[ghub 켜짐] 진단', by: { kind: 'agent', sessionId: 's1', name: 'w' }, everyMs: M, every: '1m', dueAt: NOW + 20_000, createdAt: NOW - 10 * M, watch: { cmd: 'tailscale ping box', shell: 'bash', timeoutMs: 30000 }, untilAt: NOW + 86400_000, history: [] };

test('P433 조건 예약 줄: 곧·늦음이 아니고 "한 번", 마지막 확인 결과, 확인 중·아직 전, 끝 두 갈래', () => {
  assert.deepEqual(schedState(base, NOW), { tone: null, key: null, problem: false }, '다음 확인이 20초 뒤라도 "곧"이 아니다');
  assert.equal(schedState({ ...base, dueAt: NOW - 30 * M }, NOW).problem, false, '판이 꺼졌다 켜져 때가 지나도 늦음 문제가 아니다');
  const [it] = buildItems({ schedules: [base], now: NOW });
  assert.equal(it.watch, true); assert.ok(passes(it, 'once') && !passes(it, 'repeat'));
  assert.deepEqual(statusParts(it, NOW, tk), ['조건 · 1분마다 확인', '아직 확인 전']);
  const v2 = { ...base, check: { at: NOW - M, code: 1, n: 4, key: 'exit:1' } };
  assert.deepEqual(watchParts(v2, NOW, tk), ['조건 · 1분마다 확인', '마지막 확인 11:59: 종료 코드 1']);
  assert.deepEqual(watchParts({ ...v2, checking: true }, NOW, te), ['Condition · checks every 1 min', 'Checking…']);
  assert.equal(watchParts({ ...v2, status: 'done', reason: 'matched', check: { ...v2.check, code: 0 } }, NOW, tk).at(-1), '조건이 맞아 보냄');
  assert.equal(watchParts({ ...v2, status: 'done', reason: 'watch_until' }, NOW, tk).at(-1), '맞지 않은 채 끝남');
  assert.equal(checkResult({ timedOut: true }, tk), '시간 넘김'); assert.equal(checkResult({ error: 'x' }, te), 'could not run');
  assert.equal(watchParts({ ...v2, by: { kind: 'agent', sessionId: 'h', name: 'head' } }, NOW, tk).at(-1), '건 쪽 @head');
  assert.equal(repeatText(base, tk), '명령이 성공하면 한 번 보냄(1분마다 확인)');
  assert.equal(repeatText({ ...base, everyMs: 30000 }, tk), '명령이 성공하면 한 번 보냄(30초마다 확인)', '30초를 1분으로 반올림하지 않는다');
});

test('P433 기록: 결과가 바뀐 확인과 안 맞고 끝남(사전 p433.hist)', () => {
  const v = { ...base, history: [{ t: NOW - 3 * M, kind: 'created' }, { t: NOW - 2 * M, kind: 'checked', key: 'exit:1', code: 1 }, { t: NOW - M, kind: 'checked', key: 'timeout', code: null }, { t: NOW, kind: 'watch_end', n: 7 }] };
  const rows = historyRows(v, 5);
  assert.deepEqual(rows.map((r) => (r.tkey ? tk(r.tkey, r.vars) : tk('rp.hist.' + r.key, r.vars))), ['맞지 않은 채 끝남(7번 확인)', '확인: 시간 넘김', '확인: 종료 코드 1', '만듦']);
});

test('P433 배지: 가장 이른 것이 조건 예약이면 눈 아이콘과 다음 확인 풍선, 두 언어, 이모지 없음', () => {
  const b = badgeOf({ n: 2, nextAt: NOW + M, watch: true }, NOW, tk);
  assert.equal(b.icon, 'eye'); assert.match(b.tip, /다음 확인 12:01/);
  const e = badgeOf({ n: 1, nextAt: NOW + M, watch: true }, NOW, te);
  assert.match(e.tip, /next check 12:01/); assert.ok(!/[가-힣]/.test(e.tip));
  assert.equal(badgeOf({ n: 1, nextAt: NOW + M, repeat: true }, NOW, tk).icon, 'repeat', '옛 배지 그대로');
  assert.equal(markOf({ n: 1, nextAt: NOW + M, watch: true }, NOW, tk).watch, true);
  for (const s of [b.tip, e.tip, ...statusParts(buildItems({ schedules: [base], now: NOW })[0], NOW, tk)]) assert.ok(!EMOJI.test(s), s);
});

test('P433 두 사전: 같은 열쇠, 영어 글에 한국어 없음', async () => {
  const en = (await import('../src/renderer/locales/en.js')).default;
  const ko = (await import('../src/renderer/locales/ko.js')).default;
  const keys = (o, p = '') => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? keys(v, p + k + '.') : [p + k]));
  assert.deepEqual(keys(en.p433).sort(), keys(ko.p433).sort());
  assert.ok(!/[가-힣]/.test(JSON.stringify(en.p433)));
});
