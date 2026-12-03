// P444: 설정 › 키와 런처 넣을 키 줄의 순수 함수(lib/vault-keys.js)와 설정 목록 자리
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keyChoices, toggleKey, keyState, hintFor, validKeyName } from '../src/renderer/lib/vault-keys.js';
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
