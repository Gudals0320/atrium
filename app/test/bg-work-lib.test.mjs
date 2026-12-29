// 뒤 일 표시(lib/bg-work.js): 보일 때(쉬는 세션 + 뒤 일), 표시 글과 종류별 수(ko·en)
import test from 'node:test';
import assert from 'node:assert/strict';
import { bgShow, bgText, bgKindsText } from '../src/renderer/lib/bg-work.js';
import { translate } from '../src/renderer/lib/i18n.js';
import en from '../src/renderer/locales/en.js';
import ko from '../src/renderer/locales/ko.js';

const BG = { n: 2, kinds: ['shell', 'agent'], items: [{ kind: 'shell', label: 'sleep 60' }, { kind: 'agent', label: null }], at: 1 };
const tKo = (k, v) => translate('ko', k, v), tEn = (k, v) => translate('en', k, v);

test('쉬는 세션 + 뒤 일 = 표시. 작업 중은 도는 빛과 겹치지 않고, 잠듦·끝남은 없다', () => {
  for (const s of [{ state: 'ready' }, { state: 'ready', unseen: true }, { state: 'waiting' }, { state: 'trust_wait' }, { state: 'error' }, { state: 'shell_idle' }]) assert.equal(bgShow({ ...s, background: BG }), BG, JSON.stringify(s));
  for (const s of [{ state: 'working' }, { state: 'starting' }, { state: 'shell_running' }, { state: 'sleeping' }, { state: 'exited' }, { state: 'ready', waking: { at: 1 } }]) assert.equal(bgShow({ ...s, background: BG }), null, JSON.stringify(s));
});

test('뒤 일이 없으면 표시도 없다(요약의 background가 비면 바로 꺼진다)', () => {
  assert.equal(bgShow({ state: 'ready', background: null }), null);
  assert.equal(bgShow({ state: 'ready' }), null, '필드가 없는 옛 판');
  assert.equal(bgShow({ state: 'ready', background: { n: 0, kinds: [], items: [] } }), null);
  assert.equal(bgShow(null), null);
});

test('글: "백그라운드 2"와 종류별 수', () => {
  assert.equal(bgText(BG, tKo), '백그라운드 2'); assert.equal(bgText(BG, tEn), 'Background 2');
  assert.equal(bgKindsText(BG, tKo), '셸 1 · 에이전트 1'); assert.equal(bgKindsText(BG, tEn), 'Shell 1 · Agent 1');
  assert.equal(bgKindsText({ n: 3, kinds: ['shell'], items: [{ kind: 'shell' }, { kind: 'shell' }, { kind: 'workflow' }] }, tEn), 'Shell 2 · Other 1', '모르는 종류는 기타');
  assert.equal(bgKindsText({ n: 2, kinds: ['shell', 'monitor'], items: [{ kind: 'shell' }, { kind: 'monitor' }] }, tKo), '셸 1 · 모니터 1', 'P395: Monitor 감시');
  assert.equal(bgKindsText({ n: 2, kinds: ['shell', 'agent'] }, tKo), '셸 1 · 에이전트 1', '항목을 모르면 종류로');
  assert.equal(bgText(null, tKo), ''); assert.equal(bgKindsText(null, tKo), '');
});

test('두 사전: 같은 열쇠, 수 자리({n})', () => {
  assert.deepEqual(Object.keys(ko.bgWork).sort(), Object.keys(en.bgWork).sort());
  assert.deepEqual(Object.keys(ko.bgWork.kind).sort(), Object.keys(en.bgWork.kind).sort());
  for (const d of [ko, en]) { assert.ok(d.bgWork.badge.includes('{n}')); for (const k of ['shell', 'agent', 'monitor', 'other']) assert.ok(d.bgWork.kind[k], k); }
});
