// P445: "!" 셸 명령 전달의 상태 글(창·명령 바·휴대폰이 같은 deliveryText를 쓴다)
import test from 'node:test';
import assert from 'node:assert/strict';
import { deliveryText, steerWhyText, STEER_WHYS } from '../src/renderer/lib/labels.js';
import ko from '../src/renderer/locales/ko.js';
import en from '../src/renderer/locales/en.js';

test('P445 기록으로 확인한 셸 명령(shell)과 턴 끝을 기다리는 셸 명령(steerWhy shell_command)은 사전 글로 보인다', () => {
  assert.ok(ko.p445.shell && en.p445.shell && ko.steerWhy.shell_command && en.steerWhy.shell_command);
  const ok = deliveryText({ status: 'confirmed', reason: 'shell' });
  assert.ok(ok.includes(en.p445.shell) || ok.includes(ko.p445.shell), ok);
  const wait = deliveryText({ status: 'queued', reason: 'working', steerWhy: 'shell_command' });
  assert.ok(wait.includes(en.steerWhy.shell_command) || wait.includes(ko.steerWhy.shell_command), `스티어링으로 넣었다고 하지 않고 기다린다고 보인다 (${wait})`);
  assert.ok(STEER_WHYS.includes('shell_command'));
  assert.notEqual(steerWhyText('shell_command'), 'shell_command');
});
