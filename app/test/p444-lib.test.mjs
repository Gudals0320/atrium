// P444: 설정 › 키와 런처 넣을 키 줄의 순수 함수(lib/vault-keys.js)와 설정 목록 자리
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keyChoices, toggleKey, keyState, hintFor, validKeyName, vaultEmpty, injectFold } from '../src/renderer/lib/vault-keys.js';
import { NAV, navOf, pageLabel, pageDesc, PAGE_ICON } from '../src/renderer/lib/settings-nav.js';
import ko from '../src/renderer/locales/ko.js';
import en from '../src/renderer/locales/en.js';

const HINTS = [
  { name: 'ANTHROPIC_API_KEY', harness: ['claude'], why: 'claudeBilling' },
  { name: 'ANTHROPIC_AUTH_TOKEN', harness: ['claude'], why: 'claudeBilling' },
];
const KEYS = [
  { name: 'SONIOX_API_KEY', present: true },
  { name: 'ANTHROPIC_API_KEY', present: true },
  { name: 'OPENAI_API_KEY', present: true },
  { name: 'DEEPSEEK_API_KEY', present: false, env: true },
];

test('P444 키 쪽은 연결 묶음 첫째, 판이 키 보관함을 알 때만', () => {
  assert.deepEqual(NAV.find((g) => g.group === 'connect').pages[0], 'keys');
  assert.ok(PAGE_ICON.keys);
  assert.equal(pageLabel('keys'), 'p444.page');
  assert.equal(pageDesc('keys'), 'p444.desc');
  assert.ok(!navOf({}, null, false, {}).flatMap((g) => g.pages).includes('keys'));
  assert.ok(navOf({}, null, false, { keys: true }).flatMap((g) => g.pages).includes('keys'));
});

test('P444 줄 상태와 이름 꼴', () => {
  assert.equal(keyState({ present: true }), 'saved');
  assert.equal(keyState({ present: false, env: true }), 'env');
  assert.equal(keyState({ present: false }), 'none');
  assert.ok(validKeyName('SONIOX_API_KEY'));
  for (const n of ['', 'lower', '1ABC', 'A-B', 'A B']) assert.ok(!validKeyName(n), n);
});

test('P444 넣을 키 목록: 보관함에 있는 이름 + 고른 이름, Claude Code 런처에서 고르면 안내가 붙는 이름', () => {
  const c = keyChoices(KEYS, ['GONE_KEY'], HINTS, 'claude');
  assert.deepEqual(c.map((r) => r.name), ['ANTHROPIC_API_KEY', 'GONE_KEY', 'OPENAI_API_KEY', 'SONIOX_API_KEY']);
  assert.equal(c.find((r) => r.name === 'ANTHROPIC_API_KEY').why, 'claudeBilling');
  assert.equal(c.find((r) => r.name === 'GONE_KEY').present, false);
  assert.equal(c.find((r) => r.name === 'OPENAI_API_KEY').why, null);
  assert.equal(keyChoices(KEYS, [], HINTS, 'claude-sdk').find((r) => r.name === 'ANTHROPIC_API_KEY').why, null);
  assert.ok(!keyChoices(KEYS, [], HINTS, 'claude').some((r) => r.name === 'DEEPSEEK_API_KEY')); // 판 환경에만 있는 키는 넣을 수 없다
  assert.equal(hintFor(HINTS, 'shell', 'ANTHROPIC_API_KEY'), null);
});

test('P444 #1070: 어떤 이름도 막지 않는다(안내가 붙는 이름도 고르고 풀 수 있다)', () => {
  assert.deepEqual(toggleKey([], 'ANTHROPIC_API_KEY', true), ['ANTHROPIC_API_KEY']);
  assert.deepEqual(toggleKey(['ANTHROPIC_API_KEY'], 'ANTHROPIC_API_KEY', false), []);
  assert.deepEqual(toggleKey(['SONIOX_API_KEY'], 'ANTHROPIC_AUTH_TOKEN', true), ['ANTHROPIC_AUTH_TOKEN', 'SONIOX_API_KEY']);
});

test('P444 사전: ko·en에 같은 열쇠, 판 기능·까닭 이름이 모두 있다', () => {
  const keys = (o, p = '') => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? keys(v, p + k + '.') : [p + k]));
  assert.deepEqual(keys(ko.p444).sort(), keys(en.p444).sort());
  for (const u of ['voice', 'balance', 'relay']) assert.ok(ko.p444['use_' + u] && en.p444['use_' + u], u);
  for (const w of ['claudeBilling']) assert.ok(ko.p444['why_' + w] && en.p444['why_' + w], w);
  for (const e of ['badName', 'keyName', 'keyReserved', 'keysMany', 'badValue']) assert.ok(ko.p444.err[e] && en.p444.err[e], e);
});

test('keys-ux 빈 보관함: 판 기능 이름 줄만 비어 있으면 빈 것, 보관함이나 판 환경에 값이 하나라도 있으면 표', () => {
  assert.equal(vaultEmpty([]), true);
  assert.equal(vaultEmpty([{ name: 'DEEPSEEK_API_KEY', present: false, env: false }, { name: 'ANTHROPIC_API_KEY', present: false }]), true);
  assert.equal(vaultEmpty([{ name: 'DEEPSEEK_API_KEY', present: false, env: true }]), false);
  assert.equal(vaultEmpty([{ name: 'X_KEY', present: true }]), false);
});

test('keys-ux 런처 넣을 키 칸: 고를 키도 고른 키도 없으면 숨김, 고른 키가 있으면 펼침(보관함에서 빠진 이름도 풀 수 있게), 그 밖엔 접힘', () => {
  assert.equal(injectFold([{ name: 'DEEPSEEK_API_KEY', present: false, env: true }], []), 'hidden'); // 판 환경에만 있는 키는 넣을 수 없다
  assert.equal(injectFold([], []), 'hidden');
  assert.equal(injectFold(KEYS, []), 'closed');
  assert.equal(injectFold(KEYS, ['OPENAI_API_KEY']), 'open');
  assert.equal(injectFold([], ['GONE_KEY']), 'open');
});

test('keys-ux 문구: 바꾸기는 덮어쓰기, 이름은 못 바꾼다, 런처 칸은 고른 키만 넣는다', () => {
  for (const L of [ko, en]) for (const k of ['replaceTip', 'replacePh', 'replaceSave', 'replaceNote', 'renameNote', 'empty', 'emptyWeb', 'launcherKeysNote', 'launcherKeysSafe', 'launcherKeysPicked', 'launcherKeysNoPick', 'use_voiceFix']) assert.ok(L.p444[k], k);
  assert.match(ko.p444.launcherKeysNote, /고른 키만/);
  assert.match(ko.p444.launcherKeysNote, /고르지 않으면 넣지 않습니다/);
  assert.match(ko.p444.replaceTip, /덮어/);
  assert.equal(ko.p444.launcherKeysNone, undefined);
});
