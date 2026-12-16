// 감사 F 17: 이 PC에서만 바꿀 수 있는 설정(원격 접속 규칙 remote*, 음성 다듬기 voiceFix)은 웹에서 스위치를 잠그고 그 까닭을 보인다.
// 창의 판단(lib/settings-nav.js pcOnlySetting)과 서버가 비로컬 요청을 거절하는 판단(backend settings.mjs)이 같아야 한다.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { pcOnlySetting } from '../src/renderer/lib/settings-nav.js';
import { SETTINGS, touchesRemoteRules, touchesVoiceFix } from '../../backend/src/settings.mjs';
import ko from '../src/renderer/locales/ko.js';
import en from '../src/renderer/locales/en.js';

test('17 웹 잠금 = 서버 거절: 판 설정 키마다 같다', () => {
  for (const k of Object.keys(SETTINGS)) {
    const server = touchesRemoteRules({ key: k, value: true }) || touchesVoiceFix({ key: k, value: true });
    assert.equal(pcOnlySetting(k), server, k);
  }
  assert.equal(pcOnlySetting('remoteMachines'), true);
});

test('17 원격 스위치: 웹에서는 잠기고 PC에서만 바꾼다는 풀이를 보인다', () => {
  const src = fs.readFileSync(new URL('../src/renderer/Settings.jsx', import.meta.url), 'utf8');
  const fn = src.slice(src.indexOf('function RemoteMachinesSetting'), src.indexOf('// P146'));
  assert.match(fn, /const locked = isWeb && pcOnlySetting\('remoteMachines'\)/);
  assert.match(fn, /hint=\{locked \? t\('p447\.switchPcOnly'\)/);
  assert.match(fn, /<Toggle [^>]*disabled=\{locked\}/);
  for (const d of [ko, en]) assert.ok(d.p447.switchPcOnly);
});
