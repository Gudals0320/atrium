// P449: 원격 기계 행의 판 명령 줄(원격 atrium·앞문·원격 → 이 PC 통로)과 두 사전의 열쇠
import test from 'node:test';
import assert from 'node:assert/strict';
import { remoteCliView } from '../src/renderer/lib/machines.js';
import en from '../src/renderer/locales/en.js';
import ko from '../src/renderer/locales/ko.js';

test('P449 판 명령 줄: 없으면 null, 준비·올리는 중·오류와 돌아오는 통로 상태', () => {
  assert.equal(remoteCliView({ name: 'box-1' }), null);
  assert.equal(remoteCliView(null), null);
  const ready = remoteCliView({ cli: { state: 'ready', node: '24.19.0', port: 41234 }, front: { state: 'listening', port: 50555 }, back: { state: 'up', remotePort: 41234 } });
  assert.deepEqual(ready, { state: 'ready', node: '24.19.0', error: null, remotePort: 41234, localPort: 50555, link: 'up' });
  assert.equal(remoteCliView({ cli: { state: 'ready', port: 1 }, back: { state: 'down' } }).link, 'down');
  assert.equal(remoteCliView({ cli: { state: 'ready', port: 1 } }).link, 'off');
  assert.equal(remoteCliView({ cli: { state: 'installing' } }).state, 'installing');
  assert.deepEqual(remoteCliView({ cli: { state: 'error', error: 'node_install_failed' } }).error, 'node_install_failed');
});

test('P449 두 사전에 같은 열쇠', () => {
  for (const d of [en, ko]) {
    assert.ok(d.p449 && d.p449.cli && d.p449.cliError);
    assert.deepEqual(Object.keys(d.p449.st).sort(), ['installing', 'ready']);
    assert.deepEqual(Object.keys(d.p449.link).sort(), ['down', 'off', 'up']);
  }
  assert.ok(!/[\uAC00-\uD7A3]/.test(JSON.stringify(en.p449)));
});
